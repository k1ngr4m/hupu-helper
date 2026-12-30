(() => {
  const STORAGE_KEY = "hupuDarkConfig";
  const CACHE_KEY = "__hupu_dark_cache_v1__";

  const DEFAULT_CONFIG = {
    mode: "dark", // "dark" | "light" | "auto"
    theme: "charcoal", // "charcoal" | "oled"
    dimImages: true,
    autoLoadImages: true,
    nestedQuotes: true,
    showFab: true,
    aiSummaryEnabled: true,
    aiProvider: "openai",
    aiBaseUrl: "https://api.openai.com/v1",
    aiApiKey: "",
    aiModel: "gpt-4o-mini"
  };

  const CONTENT_IMG_SELECTOR = [
    ".thread-content-detail img",
    ".bbs-thread-comp img",
    "[class*='bbs-post-web-main-content'] img",
    ".post-reply-list-content img",
    "[class*='reply-detail-wrapper'] .thread-content-detail img",
    ".test-img-list-model img",
    ".bbs-sl-web-post-body img"
  ].join(", ");

  const EXCLUDED_IMG_SELECTOR = [
    ".hupu-custom-emoji",
    ".bannerlogonew img",
    "[class*='avatar'] img",
    ".topic-item-icon img",
    ".bbs-sl-web-intro-avatar img"
  ].join(", ");

  const BLANK_IMG = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

  const root = document.documentElement;
  const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");

  let currentConfig = readCachedConfig();
  let imgObserver = null;
  let aiSyncTimer = null;
  let nestedSyncTimer = null;
  let fabEl = null;
  let aiSummarizing = false;
  const nestedOriginMap = new WeakMap();

  function isExtensionAlive() {
    try {
      return Boolean(typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.id);
    } catch (_) {
      return false;
    }
  }

  function safeStorageGet(key, cb) {
    if (!isExtensionAlive() || !chrome.storage || !chrome.storage.sync) return;
    try {
      chrome.storage.sync.get(key, (res) => {
        if (!isExtensionAlive() || chrome.runtime.lastError) return;
        cb(res);
      });
    } catch (_) {}
  }

  function safeStorageSet(obj) {
    if (!isExtensionAlive() || !chrome.storage || !chrome.storage.sync) return;
    try {
      chrome.storage.sync.set(obj, () => {
        void chrome.runtime?.lastError;
      });
    } catch (_) {}
  }

  function readCachedConfig() {
    try {
      const raw = localStorage.getItem(CACHE_KEY);
      if (raw) {
        return { ...DEFAULT_CONFIG, ...JSON.parse(raw) };
      }
    } catch (_) {}
    return { ...DEFAULT_CONFIG };
  }

  function writeCachedConfig(config) {
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify(config));
    } catch (_) {}
  }

  function isDarkActive(config) {
    if (config.mode === "dark") return true;
    if (config.mode === "light") return false;
    return mediaQuery.matches;
  }

  function isPlaceholderUrl(url) {
    if (!url || url === BLANK_IMG) return true;
    return /emoji|def_man|favicon|logo|placeholder|loading\.(gif|png|jpg)|w1\.hoopchina\.com\.cn\/games\/images\//i.test(url);
  }

  function isExcludedImage(img) {
    if (!img || img.tagName !== "IMG") return true;
    try {
      if (img.matches(EXCLUDED_IMG_SELECTOR)) return true;
    } catch (_) {}
    const src =
      img.getAttribute("data-origin") ||
      img.getAttribute("data-original") ||
      img.getAttribute("data-src") ||
      img.dataset.hupuOrigSrc ||
      img.getAttribute("src") ||
      "";
    if (src && isPlaceholderUrl(src)) return true;
    if (img.width > 0 && img.width <= 32 && img.height > 0 && img.height <= 32) return true;
    return false;
  }

  function getRealImageUrl(img) {
    const nextPh =
      img.nextElementSibling && img.nextElementSibling.classList.contains("hupu-img-placeholder")
        ? img.nextElementSibling
        : null;
    const candidates = [
      img.getAttribute("data-origin"),
      img.getAttribute("data-original"),
      img.getAttribute("data-src"),
      img.dataset.hupuOrigSrc,
      nextPh && nextPh.dataset.hupuOrigSrc,
      img.getAttribute("src")
    ];
    for (const c of candidates) {
      if (c && !isPlaceholderUrl(c)) return c;
    }
    return "";
  }

  function blockImage(img) {
    if (isExcludedImage(img)) return;
    if (img.dataset.hupuImgLoaded === "true") return;

    const existingPh =
      img.nextElementSibling && img.nextElementSibling.classList.contains("hupu-img-placeholder")
        ? img.nextElementSibling
        : null;

    const realSrc = getRealImageUrl(img) || (existingPh && existingPh.dataset.hupuOrigSrc) || "";
    if (!realSrc || realSrc === BLANK_IMG) return;

    img.dataset.hupuOrigSrc = realSrc;
    if (img.getAttribute("srcset")) {
      img.dataset.hupuOrigSrcset = img.getAttribute("srcset");
      img.removeAttribute("srcset");
    }
    if (img.getAttribute("src")) {
      img.removeAttribute("src");
    }
    img.dataset.hupuImgBlocked = "true";

    if (existingPh) {
      existingPh.dataset.hupuOrigSrc = realSrc;
      return;
    }

    const placeholder = document.createElement("button");
    placeholder.type = "button";
    placeholder.className = "hupu-img-placeholder";
    placeholder.dataset.hupuOrigSrc = realSrc;
    if (img.dataset.hupuOrigSrcset) {
      placeholder.dataset.hupuOrigSrcset = img.dataset.hupuOrigSrcset;
    }
    placeholder.innerHTML = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg><span>点击加载图片</span>`;
    placeholder.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      const targetImg =
        img && img.isConnected
          ? img
          : placeholder.previousElementSibling && placeholder.previousElementSibling.tagName === "IMG"
            ? placeholder.previousElementSibling
            : null;
      restoreImage(targetImg, placeholder);
    });

    img.insertAdjacentElement("afterend", placeholder);
  }

  function restoreImage(img, placeholder) {
    const ph =
      placeholder ||
      (img && img.nextElementSibling && img.nextElementSibling.classList.contains("hupu-img-placeholder")
        ? img.nextElementSibling
        : null);

    const origSrc =
      (ph && ph.dataset.hupuOrigSrc) ||
      (img && (img.dataset.hupuOrigSrc || getRealImageUrl(img))) ||
      "";
    const origSrcset = (ph && ph.dataset.hupuOrigSrcset) || (img && img.dataset.hupuOrigSrcset) || "";

    if (!origSrc || origSrc === BLANK_IMG) {
      if (ph) ph.remove();
      return;
    }

    let targetImg = img;
    if (!targetImg && ph) {
      targetImg = document.createElement("img");
      ph.insertAdjacentElement("beforebegin", targetImg);
    }

    if (ph) {
      const label = ph.querySelector("span");
      if (label) label.textContent = "加载中…";
      ph.disabled = true;
    }

    const onLoaded = () => {
      targetImg.removeEventListener("load", onLoaded);
      targetImg.removeEventListener("error", onError);
      if (ph) ph.remove();
    };

    const onError = () => {
      targetImg.removeEventListener("load", onLoaded);
      targetImg.removeEventListener("error", onError);
      if (ph) {
        ph.disabled = false;
        const label = ph.querySelector("span");
        if (label) label.textContent = "加载失败，点击重试";
      }
    };

    targetImg.addEventListener("load", onLoaded);
    targetImg.addEventListener("error", onError);

    targetImg.dataset.hupuOrigSrc = origSrc;
    targetImg.dataset.hupuImgLoaded = "true";
    delete targetImg.dataset.hupuImgBlocked;
    targetImg.setAttribute("loading", "eager");
    if (origSrcset) {
      targetImg.setAttribute("srcset", origSrcset);
    }
    targetImg.setAttribute("src", origSrc);

    if (targetImg.complete && targetImg.naturalWidth > 0) {
      onLoaded();
    }
  }

  function eagerLoadImage(img) {
    if (isExcludedImage(img)) return;
    if (img.dataset.hupuImgBlocked === "true") {
      restoreImage(img);
      return;
    }
    const lazySrc =
      img.getAttribute("data-origin") ||
      img.getAttribute("data-original") ||
      img.getAttribute("data-src");
    const curSrc = img.getAttribute("src") || "";
    if (lazySrc && (!curSrc || curSrc === BLANK_IMG || curSrc.startsWith("data:image/"))) {
      img.setAttribute("src", lazySrc);
    }
    if (img.getAttribute("loading") === "lazy") {
      img.setAttribute("loading", "eager");
    }
  }

  function processImages(container = document) {
    if (!container || !container.querySelectorAll) return;
    const imgs = container.querySelectorAll(CONTENT_IMG_SELECTOR);
    if (currentConfig.autoLoadImages) {
      imgs.forEach(eagerLoadImage);
    } else {
      imgs.forEach(blockImage);
    }
  }

  function scheduleAiSync(delay = 250) {
    clearTimeout(aiSyncTimer);
    aiSyncTimer = setTimeout(() => {
      if (document.body) {
        syncAiSummaryButton();
      }
    }, delay);
  }

  function scheduleNestedSync(delay = 300) {
    clearTimeout(nestedSyncTimer);
    nestedSyncTimer = setTimeout(() => {
      if (document.body) {
        syncNestedQuotes();
      }
    }, delay);
  }

  function ensureImageObserver() {
    if (imgObserver || !document.documentElement) return;
    imgObserver = new MutationObserver((mutations) => {
      let hasElementAdded = false;
      for (const m of mutations) {
        for (const node of m.addedNodes) {
          if (node.nodeType !== 1) continue;
          if (
            node.id === "hupu-ai-summary-btn" ||
            node.id === "hupu-ai-summary-card" ||
            node.classList?.contains("hupu-nested-replies") ||
            node.classList?.contains("hupu-nested-quote-toggle") ||
            node.classList?.contains("hupu-img-placeholder")
          ) {
            continue;
          }
          hasElementAdded = true;
          if (node.tagName === "IMG") {
            try {
              if (node.matches(CONTENT_IMG_SELECTOR)) {
                if (currentConfig.autoLoadImages) {
                  eagerLoadImage(node);
                } else {
                  blockImage(node);
                }
              }
            } catch (_) {}
          } else if (node.querySelectorAll) {
            processImages(node);
          }
        }
      }
      if (hasElementAdded && document.readyState === "complete") {
        scheduleAiSync(300);
        scheduleNestedSync(350);
      }
    });
    imgObserver.observe(document.documentElement, { childList: true, subtree: true });
  }

  function applyConfig(config) {
    currentConfig = { ...DEFAULT_CONFIG, ...config };
    writeCachedConfig(currentConfig);

    const active = isDarkActive(currentConfig);
    if (active) {
      root.setAttribute("data-hupu-dark", "true");
      root.setAttribute("data-hupu-theme", currentConfig.theme);
      root.setAttribute("data-hupu-dim-images", currentConfig.dimImages ? "true" : "false");
      root.style.colorScheme = "dark";
    } else {
      root.removeAttribute("data-hupu-dark");
      root.removeAttribute("data-hupu-theme");
      root.removeAttribute("data-hupu-dim-images");
      root.style.colorScheme = "";
    }

    root.setAttribute("data-hupu-autoload-images", currentConfig.autoLoadImages ? "true" : "false");
    if (document.body) {
      processImages(document);
      if (document.readyState === "complete") {
        scheduleAiSync(50);
        scheduleNestedSync(80);
      }
    }

    updateFabState();
  }

  // Apply synchronously at document_start to prevent white flash & early image flash
  applyConfig(currentConfig);
  ensureImageObserver();

  // Sync from chrome.storage
  safeStorageGet(STORAGE_KEY, (res) => {
    if (res && res[STORAGE_KEY]) {
      applyConfig(res[STORAGE_KEY]);
    } else {
      safeStorageSet({ [STORAGE_KEY]: currentConfig });
    }
  });

  if (isExtensionAlive() && chrome.storage && chrome.storage.onChanged) {
    try {
      chrome.storage.onChanged.addListener((changes, area) => {
        if (!isExtensionAlive()) return;
        if (area === "sync" && changes[STORAGE_KEY]) {
          applyConfig(changes[STORAGE_KEY].newValue || DEFAULT_CONFIG);
        }
      });
    } catch (_) {}
  }

  mediaQuery.addEventListener("change", () => {
    if (currentConfig.mode === "auto") {
      applyConfig(currentConfig);
    }
  });

  // Floating quick toggle button

  function getIconSvg(isDark) {
    if (isDark) {
      return `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>`;
    }
    return `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>`;
  }

  function updateFabState() {
    if (!fabEl) return;
    if (!currentConfig.showFab) {
      fabEl.style.display = "none";
      return;
    }
    fabEl.style.display = "flex";
    const active = isDarkActive(currentConfig);
    fabEl.innerHTML = getIconSvg(active);
    fabEl.title = active ? "切换浅色模式" : "切换深色模式";
    fabEl.setAttribute("aria-label", fabEl.title);
  }

  function mountFab() {
    if (fabEl || !document.body) return;
    fabEl = document.createElement("button");
    fabEl.id = "hupu-dark-fab";
    fabEl.type = "button";
    fabEl.addEventListener("click", () => {
      const nextMode = isDarkActive(currentConfig) ? "light" : "dark";
      const nextConfig = { ...currentConfig, mode: nextMode };
      applyConfig(nextConfig);
      safeStorageSet({ [STORAGE_KEY]: nextConfig });
    });
    document.body.appendChild(fabEl);
    updateFabState();
  }

  // ========================================================================
  // AI Summary Button & Card (First Post Operate Bar)
  // ========================================================================

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function renderSimpleMarkdown(md) {
    const lines = escapeHtml(md).split(/\r?\n/);
    const html = [];
    let inList = false;

    const formatInline = (text) =>
      text
        .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
        .replace(/`([^`]+)`/g, "<code>$1</code>");

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) {
        if (inList) {
          html.push("</ul>");
          inList = false;
        }
        continue;
      }

      const listMatch = line.match(/^[-*•]\s+(.*)$/) || line.match(/^\d+\.\s+(.*)$/);
      if (listMatch) {
        if (!inList) {
          html.push("<ul>");
          inList = true;
        }
        html.push(`<li>${formatInline(listMatch[1])}</li>`);
      } else {
        if (inList) {
          html.push("</ul>");
          inList = false;
        }
        html.push(`<p>${formatInline(line)}</p>`);
      }
    }

    if (inList) html.push("</ul>");
    return html.join("");
  }

  function extractPostData() {
    const titleEl =
      document.querySelector('[class*="bbs-post-web-main-title"] h1') ||
      document.querySelector('[class*="bbs-post-web-main-title"] .name') ||
      document.querySelector("h1");
    const title = (titleEl ? titleEl.textContent : document.title || "").trim();

    const mainContentEl =
      document.querySelector('[class*="bbs-post-web-main-content"] .thread-content-detail') ||
      document.querySelector('[class*="bbs-post-web-main-content"]') ||
      document.querySelector(".thread-content-detail");

    let content = "";
    if (mainContentEl) {
      const clone = mainContentEl.cloneNode(true);
      clone.querySelectorAll(".hupu-img-placeholder").forEach((el) => el.remove());
      content = (clone.textContent || "")
        .replace(/[ \t]+\n/g, "\n")
        .replace(/\n{3,}/g, "\n\n")
        .trim()
        .slice(0, 6000);
    }

    const images = [];
    const seenImgs = new Set();
    const pushImageUrl = (url) => {
      if (!url || !/^https?:\/\//i.test(url) || isPlaceholderUrl(url)) return;
      if (seenImgs.has(url) || images.length >= 6) return;
      seenImgs.add(url);
      images.push(url);
    };

    if (mainContentEl) {
      mainContentEl.querySelectorAll("img").forEach((img) => {
        if (isExcludedImage(img)) return;
        pushImageUrl(getRealImageUrl(img));
      });
      mainContentEl.querySelectorAll(".hupu-img-placeholder[data-hupu-orig-src]").forEach((ph) => {
        pushImageUrl(ph.dataset.hupuOrigSrc);
      });
    }

    const replies = [];
    const seen = new Set();
    const replyEls = document.querySelectorAll(
      '[class*="post-wrapper_light"] .thread-content-detail, .reply-list-content .thread-content-detail'
    );
    for (const el of replyEls) {
      if (mainContentEl && mainContentEl.contains(el)) continue;
      const clone = el.cloneNode(true);
      clone.querySelectorAll(".hupu-img-placeholder").forEach((ph) => ph.remove());
      const text = (clone.textContent || "").replace(/\s+/g, " ").trim();
      if (text.length < 4 || seen.has(text)) continue;
      seen.add(text);
      replies.push(text.slice(0, 260));
      if (replies.length >= 12) break;
    }

    return { title, content, images, replies };
  }

  function getFirstOperateBar() {
    const onlyMain = document.querySelector(".post-operate-comp-other-only-main");
    if (onlyMain && onlyMain.parentElement) return onlyMain.parentElement;
    return (
      document.querySelector(".post-operate-comp-other") ||
      document.querySelector('[class*="post-operate_post-operate-comp-wrapper"] .post-operate-comp') ||
      document.querySelector(".post-operate-comp")
    );
  }

  function ensureSummaryCard(operateBar) {
    let card = document.getElementById("hupu-ai-summary-card");
    if (card) return card;

    const anchor =
      operateBar.closest('[class*="post-operate_post-operate-comp-wrapper"]') ||
      operateBar.closest(".post-operate-comp") ||
      operateBar.parentElement ||
      operateBar;

    card = document.createElement("div");
    card.id = "hupu-ai-summary-card";
    card.className = "hupu-ai-summary-card";
    anchor.insertAdjacentElement("afterend", card);
    return card;
  }

  function runAiSummary(operateBar) {
    if (aiSummarizing) return;
    aiSummarizing = true;

    const payload = extractPostData();
    const imgCount = payload.images ? payload.images.length : 0;
    const loadingText = imgCount > 0 ? `正在总结帖子内容（含 ${imgCount} 张主楼图片）…` : "正在总结帖子内容…";

    const card = ensureSummaryCard(operateBar);
    card.style.display = "block";
    card.innerHTML = `
      <div class="hupu-ai-summary-header">
        <div class="hupu-ai-summary-title">
          <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.9 5.8L20 11l-6.1 2.2L12 19l-1.9-5.8L4 11l6.1-2.2L12 3z"/></svg>
          <span>AI 总结</span>
        </div>
        <div class="hupu-ai-summary-actions">
          <button type="button" class="hupu-ai-action-btn" data-action="close">收起</button>
        </div>
      </div>
      <div class="hupu-ai-summary-body hupu-ai-loading">${loadingText}</div>
    `;

    card.querySelector('[data-action="close"]').addEventListener("click", () => {
      card.style.display = "none";
    });

    if (!payload.title && !payload.content && imgCount === 0) {
      aiSummarizing = false;
      const body = card.querySelector(".hupu-ai-summary-body");
      if (body) {
        body.className = "hupu-ai-summary-body hupu-ai-error";
        body.textContent = "未能提取到帖子正文内容。";
      }
      return;
    }

    if (!isExtensionAlive()) {
      aiSummarizing = false;
      const body = card.querySelector(".hupu-ai-summary-body");
      if (body) {
        body.className = "hupu-ai-summary-body hupu-ai-error";
        body.textContent = "扩展已更新，请刷新当前页面后再试。";
      }
      return;
    }

    try {
      chrome.runtime.sendMessage({ type: "HUPU_AI_SUMMARIZE", payload }, (res) => {
        aiSummarizing = false;
        const body = card.querySelector(".hupu-ai-summary-body");
        const actions = card.querySelector(".hupu-ai-summary-actions");
        if (!body) return;

        if (!isExtensionAlive() || chrome.runtime.lastError) {
          body.className = "hupu-ai-summary-body hupu-ai-error";
          body.textContent = `扩展通信失败：${chrome.runtime?.lastError?.message || "请刷新页面后重试"}`;
          return;
        }

        if (!res || !res.ok) {
          body.className = "hupu-ai-summary-body hupu-ai-error";
          body.textContent = (res && res.error) || "总结失败，请稍后重试。";
        } else {
          body.className = "hupu-ai-summary-body";
          body.innerHTML = renderSimpleMarkdown(res.summary);
        }

        if (actions && !actions.querySelector('[data-action="retry"]')) {
          const retryBtn = document.createElement("button");
          retryBtn.type = "button";
          retryBtn.className = "hupu-ai-action-btn";
          retryBtn.dataset.action = "retry";
          retryBtn.textContent = "重新生成";
          retryBtn.addEventListener("click", () => runAiSummary(operateBar));
          actions.prepend(retryBtn);
        }
      });
    } catch (err) {
      aiSummarizing = false;
      const body = card.querySelector(".hupu-ai-summary-body");
      if (body) {
        body.className = "hupu-ai-summary-body hupu-ai-error";
        body.textContent = `请求异常：${err.message || "请刷新页面后重试"}`;
      }
    }
  }

  function syncAiSummaryButton() {
    const existingBtn = document.getElementById("hupu-ai-summary-btn");
    const existingCard = document.getElementById("hupu-ai-summary-card");

    if (!currentConfig.aiSummaryEnabled) {
      if (existingBtn) existingBtn.remove();
      if (existingCard) existingCard.remove();
      return;
    }

    const operateBar = getFirstOperateBar();
    if (!operateBar) return;
    if (existingBtn && operateBar.contains(existingBtn)) return;
    if (existingBtn) existingBtn.remove();

    const btn = document.createElement("div");
    btn.id = "hupu-ai-summary-btn";
    btn.className = "todo-list hupu-ai-summary-btn";
    btn.setAttribute("role", "button");
    btn.setAttribute("tabindex", "0");
    btn.innerHTML = `<svg class="todo-list-icon hupu-ai-icon" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.9 5.8L20 11l-6.1 2.2L12 19l-1.9-5.8L4 11l6.1-2.2L12 3z"/></svg><span class="todo-list-text">AI 总结</span>`;

    btn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      runAiSummary(operateBar);
    });
    btn.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        runAiSummary(operateBar);
      }
    });

    operateBar.appendChild(btn);
  }

  // ========================================================================
  // Nested Quote Replies (楼中楼)
  // ========================================================================

  function normalizeTextForMatch(str) {
    return (str || "").replace(/\s+/g, "").trim();
  }

  function extractReplyMeta(wrapper) {
    const authorLink = wrapper.querySelector(".post-reply-list-user-info-top-name");
    const authorHref = authorLink ? (authorLink.getAttribute("href") || "").trim() : "";
    const authorName = authorLink ? (authorLink.textContent || "").trim() : "";

    const mainDetail = wrapper.querySelector(".main-thread .thread-content-detail");
    const bodyText = normalizeTextForMatch(mainDetail ? mainDetail.innerText : "");

    const quoteEl = wrapper.querySelector(".bbs-thread-comp.quote-thread");
    let quoteHref = "";
    let quoteName = "";
    let quoteText = "";
    if (quoteEl) {
      const qLink = quoteEl.querySelector('[class*="quote-text"] a');
      quoteHref = qLink ? (qLink.getAttribute("href") || "").trim() : "";
      quoteName = qLink ? (qLink.textContent || "").trim() : "";
      const qDetail = quoteEl.querySelector(".thread-content-detail");
      quoteText = normalizeTextForMatch(qDetail ? qDetail.innerText : "");
    }

    return {
      el: wrapper,
      authorHref,
      authorName,
      bodyText,
      hasQuote: Boolean(quoteEl),
      quoteEl,
      quoteHref,
      quoteName,
      quoteText
    };
  }

  function findQuoteParent(item, candidates) {
    if (!item.hasQuote || (!item.quoteHref && !item.quoteName)) return null;

    const sameAuthor = candidates.filter((c) => {
      if (c.el === item.el) return false;
      if (item.el.contains(c.el)) return false;
      if (item.quoteHref && c.authorHref) {
        return item.quoteHref === c.authorHref;
      }
      return Boolean(item.quoteName && c.authorName && item.quoteName === c.authorName);
    });

    if (sameAuthor.length === 0) return null;

    if (item.quoteText) {
      const qHead = item.quoteText.slice(0, 40);
      // Prefer exact or strong prefix/substring match
      for (const c of sameAuthor) {
        if (!c.bodyText) continue;
        const bHead = c.bodyText.slice(0, 40);
        if (
          c.bodyText === item.quoteText ||
          c.bodyText.includes(qHead) ||
          item.quoteText.includes(bHead)
        ) {
          return c;
        }
      }
    }

    // Fallback: if quote is image-only/empty and there is a unique reply by that author
    if (!item.quoteText && sameAuthor.length === 1) {
      return sameAuthor[0];
    }

    return null;
  }

  function restoreNestedQuotes() {
    let movedAny = false;
    const sections = document.querySelectorAll('[class*="post-wrapper_bbs-post-wrapper"]');
    sections.forEach((section) => {
      const allWrappers = Array.from(section.querySelectorAll(".post-reply-list-wrapper"));
      const moved = allWrappers.filter((w) => nestedOriginMap.has(w));
      if (moved.length === 0) return;

      // Group by original parent container
      const byParent = new Map();
      for (const w of moved) {
        const origin = nestedOriginMap.get(w);
        if (!origin || !origin.parent || !origin.parent.isConnected) continue;
        if (!byParent.has(origin.parent)) byParent.set(origin.parent, []);
        byParent.get(origin.parent).push({ el: w, index: origin.index });
      }

      for (const [parent, list] of byParent.entries()) {
        list.sort((a, b) => a.index - b.index);
        for (const entry of list) {
          entry.el.classList.remove("hupu-nested-child");
          delete entry.el.dataset.hupuNestedDepth;
          const toggle = entry.el.querySelector(":scope .hupu-nested-quote-toggle");
          if (toggle) toggle.remove();
          const quoteEl = entry.el.querySelector(".bbs-thread-comp.quote-thread");
          if (quoteEl) quoteEl.classList.remove("hupu-quote-collapsed", "hupu-quote-expanded");
          parent.appendChild(entry.el);
        }
      }

      section.querySelectorAll(".hupu-nested-replies").forEach((box) => box.remove());
    });
  }

  function getNestingDepth(el) {
    let depth = 0;
    let cur = el.parentElement;
    while (cur) {
      if (cur.classList && cur.classList.contains("hupu-nested-replies")) depth++;
      cur = cur.parentElement;
    }
    return depth;
  }

  function syncNestedQuotes() {
    if (!currentConfig.nestedQuotes) {
      restoreNestedQuotes();
      return;
    }

    let movedAny = false;
    const sections = document.querySelectorAll('[class*="post-wrapper_bbs-post-wrapper"]');
    sections.forEach((section) => {
      const wrappers = Array.from(section.querySelectorAll(".post-reply-list-wrapper"));
      if (wrappers.length < 2) return;

      // Record original parent & order once per wrapper
      wrappers.forEach((w, idx) => {
        if (!nestedOriginMap.has(w) && !w.closest(".hupu-nested-replies")) {
          nestedOriginMap.set(w, { parent: w.parentElement, index: idx });
        }
      });

      const metas = wrappers.map(extractReplyMeta);

      for (let i = 0; i < metas.length; i++) {
        const item = metas[i];
        if (!item.hasQuote) continue;
        if (item.el.classList.contains("hupu-nested-child")) continue;

        // Prefer matching earlier replies first, then fallback to any in section
        const parentMeta =
          findQuoteParent(item, metas.slice(0, i)) || findQuoteParent(item, metas);
        if (!parentMeta) continue;

        // Guard against cycles
        if (item.el.contains(parentMeta.el)) continue;

        const targetHost =
          parentMeta.el.querySelector(":scope > .post-reply-list > .post-reply-list-container > .reply-list-content") ||
          parentMeta.el.querySelector(".reply-list-content") ||
          parentMeta.el;

        let nestedBox = targetHost.querySelector(":scope > .hupu-nested-replies");
        if (!nestedBox) {
          nestedBox = document.createElement("div");
          nestedBox.className = "hupu-nested-replies";
          targetHost.appendChild(nestedBox);
        }

        const depth = Math.min(getNestingDepth(nestedBox) + 1, 3);
        item.el.classList.add("hupu-nested-child");
        item.el.dataset.hupuNestedDepth = String(depth);

        // Collapse redundant quote block cleanly (layout conveys nesting)
        if (item.quoteEl) {
          item.quoteEl.classList.add("hupu-quote-collapsed");
        }

        nestedBox.appendChild(item.el);
        movedAny = true;
      }
    });

    if (movedAny) {
      // Trigger react-lazyload to load avatars moved into viewport
      setTimeout(() => {
        window.dispatchEvent(new Event("scroll"));
      }, 60);
    }
  }

  function onDomReady() {
    mountFab();
    processImages(document);
    scheduleAiSync(350);
    scheduleNestedSync(450);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", onDomReady, { once: true });
  } else {
    onDomReady();
  }

  window.addEventListener(
    "load",
    () => {
      scheduleAiSync(150);
      scheduleNestedSync(250);
    },
    { once: true }
  );
})();
