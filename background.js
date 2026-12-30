const STORAGE_KEY = "hupuDarkConfig";

const SYSTEM_PROMPT = `你是虎扑社区帖子总结助手。请结合帖子文字与附带的主楼图片内容，用简洁、客观、接地气的中文总结帖子，按以下结构输出：
- **核心主题**：一句话概括楼主在讨论什么
- **主要内容**：2~4 条要点提炼主楼文字和图片中的关键信息
- **评论风向**：1~2 句话总结亮评/回复的主要观点或争议点（若无回复则省略）`;

function normalizeBaseUrl(baseUrl) {
  return (baseUrl || "https://api.openai.com/v1")
    .trim()
    .replace(/\/+$/, "")
    .replace(/\/chat\/completions$/, "")
    .replace(/\/models$/, "");
}

function normalizeEndpoint(baseUrl) {
  return `${normalizeBaseUrl(baseUrl)}/chat/completions`;
}

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

async function fetchImageAsDataUrl(url) {
  try {
    // Prefer jpg over webp for broader vision model compatibility
    const normalizedUrl = url.replace(/\/format,webp\b/i, "/format,jpg");
    let resp = await fetch(normalizedUrl, { credentials: "omit" });
    if (!resp.ok && normalizedUrl !== url) {
      resp = await fetch(url, { credentials: "omit" });
    }
    if (!resp.ok) return null;
    const contentType = (resp.headers.get("content-type") || "image/jpeg").split(";")[0].trim();
    if (!contentType.startsWith("image/")) return null;
    const buf = await resp.arrayBuffer();
    // Skip overly large images (> 4MB)
    if (buf.byteLength === 0 || buf.byteLength > 4 * 1024 * 1024) return null;
    return `data:${contentType};base64,${arrayBufferToBase64(buf)}`;
  } catch (_) {
    return null;
  }
}

async function callChatCompletion({ endpoint, apiKey, model, userContent }) {
  const resp = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model,
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: userContent }
      ]
    })
  });

  const data = await resp.json().catch(() => ({}));
  return { ok: resp.ok, status: resp.status, data };
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message) return false;

  if (message.type === "HUPU_AI_FETCH_MODELS") {
    (async () => {
      try {
        const stored = await chrome.storage.sync.get(STORAGE_KEY);
        const cfg = (stored && stored[STORAGE_KEY]) || {};
        const apiKey = ((message.payload && message.payload.apiKey) ?? cfg.aiApiKey ?? "").trim();
        const baseUrl = (
          (message.payload && message.payload.baseUrl) ??
          cfg.aiBaseUrl ??
          "https://api.openai.com/v1"
        ).trim();

        if (!apiKey) {
          sendResponse({ ok: false, error: "请先填写 API Key" });
          return;
        }

        const endpoint = `${normalizeBaseUrl(baseUrl)}/models`;
        const resp = await fetch(endpoint, {
          method: "GET",
          headers: {
            Authorization: `Bearer ${apiKey}`
          }
        });

        const data = await resp.json().catch(() => ({}));
        if (!resp.ok) {
          const errMsg = (data && data.error && data.error.message) || `HTTP ${resp.status}`;
          sendResponse({ ok: false, error: `获取失败：${errMsg}` });
          return;
        }

        const list = Array.isArray(data?.data)
          ? data.data
              .map((item) => (typeof item === "string" ? item : item && item.id))
              .filter(Boolean)
          : [];

        const uniqueSorted = Array.from(new Set(list)).sort((a, b) => a.localeCompare(b));
        if (uniqueSorted.length === 0) {
          sendResponse({ ok: false, error: "未返回任何模型" });
          return;
        }

        await chrome.storage.local.set({ hupuAiModelsCache: uniqueSorted });
        sendResponse({ ok: true, models: uniqueSorted });
      } catch (err) {
        sendResponse({ ok: false, error: `网络错误：${err.message || String(err)}` });
      }
    })();

    return true;
  }

  if (message.type !== "HUPU_AI_SUMMARIZE") {
    return false;
  }

  (async () => {
    try {
      const stored = await chrome.storage.sync.get(STORAGE_KEY);
      const cfg = (stored && stored[STORAGE_KEY]) || {};
      const apiKey = (cfg.aiApiKey || "").trim();
      const baseUrl = (cfg.aiBaseUrl || "https://api.openai.com/v1").trim();
      const model = (cfg.aiModel || "gpt-4o-mini").trim();

      if (!apiKey) {
        sendResponse({ ok: false, error: "请先在 Hupu Helper 扩展弹窗中填写 API Key" });
        return;
      }

      const { title, content, images, replies } = message.payload || {};
      const parts = [];
      if (title) parts.push(`【标题】\n${title}`);
      if (content) parts.push(`【主楼内容】\n${content}`);
      if (replies && replies.length > 0) {
        parts.push(`【热门/部分回复】\n${replies.map((r, i) => `${i + 1}. ${r}`).join("\n")}`);
      }
      const textPrompt = parts.join("\n\n") || "请总结附带的主楼图片内容。";

      const endpoint = normalizeEndpoint(baseUrl);

      // Convert up to 6 post images to base64 data URLs locally to avoid CDN hotlink issues
      const imageUrls = Array.isArray(images) ? images.slice(0, 6) : [];
      let imageParts = [];
      if (imageUrls.length > 0) {
        const dataUrls = await Promise.all(imageUrls.map(fetchImageAsDataUrl));
        imageParts = dataUrls
          .filter(Boolean)
          .map((dataUrl) => ({
            type: "image_url",
            image_url: { url: dataUrl, detail: "auto" }
          }));
      }

      let result;
      if (imageParts.length > 0) {
        const multiContent = [{ type: "text", text: textPrompt }, ...imageParts];
        result = await callChatCompletion({
          endpoint,
          apiKey,
          model,
          userContent: multiContent
        });

        // Auto-fallback to text-only if the chosen model does not support vision
        if (!result.ok) {
          const errText = String(result.data?.error?.message || "");
          if (/image|vision|multimodal|content.*string|invalid.*type/i.test(errText)) {
            result = await callChatCompletion({
              endpoint,
              apiKey,
              model,
              userContent: textPrompt
            });
          }
        }
      } else {
        result = await callChatCompletion({
          endpoint,
          apiKey,
          model,
          userContent: textPrompt
        });
      }

      if (!result.ok) {
        const errMsg = (result.data && result.data.error && result.data.error.message) || `HTTP ${result.status}`;
        sendResponse({ ok: false, error: `请求失败：${errMsg}` });
        return;
      }

      const summary = result.data?.choices?.[0]?.message?.content?.trim();
      if (!summary) {
        sendResponse({ ok: false, error: "模型未返回有效内容" });
        return;
      }

      sendResponse({ ok: true, summary, model });
    } catch (err) {
      sendResponse({ ok: false, error: `网络错误：${err.message || String(err)}` });
    }
  })();

  return true;
});
