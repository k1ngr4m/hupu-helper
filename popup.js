const STORAGE_KEY = "hupuDarkConfig";
const MODELS_CACHE_KEY = "hupuAiModelsCache";
const DEFAULT_MODELS = [
  "gpt-4o-mini",
  "gpt-4o",
  "gpt-4.1-mini",
  "gpt-4.1",
  "o4-mini",
  "o3-mini"
];

const DEFAULT_CONFIG = {
  mode: "dark",
  theme: "charcoal",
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

const modeButtons = document.querySelectorAll("#modeControl button");
const themeButtons = document.querySelectorAll("#themeControl button");
const themeGroup = document.getElementById("themeGroup");
const statusBadge = document.getElementById("statusBadge");
const nestedQuotesToggle = document.getElementById("nestedQuotesToggle");
const autoLoadImagesToggle = document.getElementById("autoLoadImagesToggle");
const dimImagesToggle = document.getElementById("dimImagesToggle");
const showFabToggle = document.getElementById("showFabToggle");
const aiSummaryToggle = document.getElementById("aiSummaryToggle");
const aiConfigGroup = document.getElementById("aiConfigGroup");
const aiBaseUrlInput = document.getElementById("aiBaseUrl");
const aiApiKeyInput = document.getElementById("aiApiKey");
const aiModelSelect = document.getElementById("aiModelSelect");
const aiModelCustomInput = document.getElementById("aiModelCustom");
const fetchModelsBtn = document.getElementById("fetchModelsBtn");
const modelStatus = document.getElementById("modelStatus");

let config = { ...DEFAULT_CONFIG };
let availableModels = [...DEFAULT_MODELS];

function setModelStatus(text, isError = false) {
  if (!text) {
    modelStatus.textContent = "";
    modelStatus.className = "field-status hidden";
    return;
  }
  modelStatus.textContent = text;
  modelStatus.className = isError ? "field-status error" : "field-status";
}

function renderModelOptions() {
  const currentModel = config.aiModel || "gpt-4o-mini";
  const modelSet = new Set(availableModels);

  aiModelSelect.innerHTML = "";
  for (const id of availableModels) {
    const opt = document.createElement("option");
    opt.value = id;
    opt.textContent = id;
    aiModelSelect.appendChild(opt);
  }

  const customOpt = document.createElement("option");
  customOpt.value = "__custom__";
  customOpt.textContent = "自定义…";
  aiModelSelect.appendChild(customOpt);

  if (modelSet.has(currentModel)) {
    aiModelSelect.value = currentModel;
    aiModelCustomInput.classList.add("hidden");
  } else {
    aiModelSelect.value = "__custom__";
    aiModelCustomInput.classList.remove("hidden");
    if (document.activeElement !== aiModelCustomInput) {
      aiModelCustomInput.value = currentModel;
    }
  }
}

function render() {
  modeButtons.forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.mode === config.mode);
  });

  themeButtons.forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.theme === config.theme);
  });

  nestedQuotesToggle.checked = Boolean(config.nestedQuotes);
  autoLoadImagesToggle.checked = Boolean(config.autoLoadImages);
  dimImagesToggle.checked = Boolean(config.dimImages);
  showFabToggle.checked = Boolean(config.showFab);
  aiSummaryToggle.checked = Boolean(config.aiSummaryEnabled);
  aiConfigGroup.classList.toggle("hidden", !config.aiSummaryEnabled);

  if (document.activeElement !== aiBaseUrlInput) {
    aiBaseUrlInput.value = config.aiBaseUrl || "";
  }
  if (document.activeElement !== aiApiKeyInput) {
    aiApiKeyInput.value = config.aiApiKey || "";
  }

  renderModelOptions();

  const isOff = config.mode === "light";
  themeGroup.classList.toggle("disabled", isOff);

  if (config.mode === "dark") {
    statusBadge.textContent = "已开启";
    statusBadge.classList.remove("off");
  } else if (config.mode === "auto") {
    statusBadge.textContent = "跟随系统";
    statusBadge.classList.remove("off");
  } else {
    statusBadge.textContent = "已关闭";
    statusBadge.classList.add("off");
  }
}

function save(patch) {
  config = { ...config, ...patch };
  render();
  chrome.storage.sync.set({ [STORAGE_KEY]: config });
}

function fetchModels() {
  const baseUrl = aiBaseUrlInput.value.trim() || config.aiBaseUrl || "https://api.openai.com/v1";
  const apiKey = aiApiKeyInput.value.trim() || config.aiApiKey || "";

  save({ aiBaseUrl: baseUrl, aiApiKey: apiKey });

  if (!apiKey) {
    setModelStatus("请先填写 API Key", true);
    return;
  }

  fetchModelsBtn.disabled = true;
  fetchModelsBtn.textContent = "获取中…";
  setModelStatus("");

  chrome.runtime.sendMessage(
    { type: "HUPU_AI_FETCH_MODELS", payload: { baseUrl, apiKey } },
    (res) => {
      fetchModelsBtn.disabled = false;
      fetchModelsBtn.textContent = "获取模型";

      if (chrome.runtime.lastError) {
        setModelStatus(`通信失败：${chrome.runtime.lastError.message}`, true);
        return;
      }

      if (!res || !res.ok) {
        setModelStatus((res && res.error) || "获取模型失败", true);
        return;
      }

      availableModels = res.models;
      if (!availableModels.includes(config.aiModel) && availableModels.length > 0) {
        const preferred = availableModels.find((m) => m === "gpt-4o-mini") || availableModels[0];
        save({ aiModel: preferred });
      } else {
        renderModelOptions();
      }
      setModelStatus(`已加载 ${availableModels.length} 个模型`);
    }
  );
}

modeButtons.forEach((btn) => {
  btn.addEventListener("click", () => save({ mode: btn.dataset.mode }));
});

themeButtons.forEach((btn) => {
  btn.addEventListener("click", () => save({ theme: btn.dataset.theme }));
});

nestedQuotesToggle.addEventListener("change", (e) => {
  save({ nestedQuotes: e.target.checked });
});

autoLoadImagesToggle.addEventListener("change", (e) => {
  save({ autoLoadImages: e.target.checked });
});

dimImagesToggle.addEventListener("change", (e) => {
  save({ dimImages: e.target.checked });
});

showFabToggle.addEventListener("change", (e) => {
  save({ showFab: e.target.checked });
});

aiSummaryToggle.addEventListener("change", (e) => {
  save({ aiSummaryEnabled: e.target.checked });
});

fetchModelsBtn.addEventListener("click", fetchModels);

let inputTimer = null;
function bindTextInput(el, key) {
  el.addEventListener("input", () => {
    clearTimeout(inputTimer);
    inputTimer = setTimeout(() => {
      save({ [key]: el.value.trim() });
    }, 250);
  });
  el.addEventListener("blur", () => {
    clearTimeout(inputTimer);
    save({ [key]: el.value.trim() });
  });
}

bindTextInput(aiBaseUrlInput, "aiBaseUrl");
bindTextInput(aiApiKeyInput, "aiApiKey");
bindTextInput(aiModelCustomInput, "aiModel");

aiModelSelect.addEventListener("change", () => {
  const val = aiModelSelect.value;
  if (val === "__custom__") {
    aiModelCustomInput.classList.remove("hidden");
    aiModelCustomInput.value = availableModels.includes(config.aiModel) ? "" : (config.aiModel || "");
    aiModelCustomInput.focus();
  } else {
    aiModelCustomInput.classList.add("hidden");
    save({ aiModel: val });
  }
});

chrome.storage.local.get(MODELS_CACHE_KEY, (localRes) => {
  if (localRes && Array.isArray(localRes[MODELS_CACHE_KEY]) && localRes[MODELS_CACHE_KEY].length > 0) {
    availableModels = localRes[MODELS_CACHE_KEY];
  }
  chrome.storage.sync.get(STORAGE_KEY, (res) => {
    if (res && res[STORAGE_KEY]) {
      config = { ...DEFAULT_CONFIG, ...res[STORAGE_KEY] };
    }
    render();
    if (
      config.aiSummaryEnabled &&
      config.aiApiKey &&
      (!localRes || !Array.isArray(localRes[MODELS_CACHE_KEY]) || localRes[MODELS_CACHE_KEY].length === 0)
    ) {
      fetchModels();
    }
  });
});
