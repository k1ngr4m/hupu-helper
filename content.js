(() => {
  const STORAGE_KEY = "hupuDarkConfig";
  const CACHE_KEY = "__hupu_dark_cache_v1__";

  const DEFAULT_CONFIG = {
    mode: "dark", // "dark" | "light" | "auto"
    theme: "charcoal", // "charcoal" | "oled"
    dimImages: true,
    showFab: true
  };

  const root = document.documentElement;
  const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");

  let currentConfig = readCachedConfig();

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

    updateFabState();
  }

  // Apply synchronously at document_start to prevent white flash
  applyConfig(currentConfig);

  // Sync from chrome.storage
  if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.sync) {
    chrome.storage.sync.get(STORAGE_KEY, (res) => {
      if (res && res[STORAGE_KEY]) {
        applyConfig(res[STORAGE_KEY]);
      } else {
        chrome.storage.sync.set({ [STORAGE_KEY]: currentConfig });
      }
    });

    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === "sync" && changes[STORAGE_KEY]) {
        applyConfig(changes[STORAGE_KEY].newValue || DEFAULT_CONFIG);
      }
    });
  }

  mediaQuery.addEventListener("change", () => {
    if (currentConfig.mode === "auto") {
      applyConfig(currentConfig);
    }
  });

  // Floating quick toggle button
  let fabEl = null;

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
      if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.sync) {
        chrome.storage.sync.set({ [STORAGE_KEY]: nextConfig });
      }
    });
    document.body.appendChild(fabEl);
    updateFabState();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", mountFab, { once: true });
  } else {
    mountFab();
  }
})();
