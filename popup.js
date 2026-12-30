const STORAGE_KEY = "hupuDarkConfig";
const DEFAULT_CONFIG = {
  mode: "dark",
  theme: "charcoal",
  dimImages: true,
  showFab: true
};

const modeButtons = document.querySelectorAll("#modeControl button");
const themeButtons = document.querySelectorAll("#themeControl button");
const themeGroup = document.getElementById("themeGroup");
const statusBadge = document.getElementById("statusBadge");
const dimImagesToggle = document.getElementById("dimImagesToggle");
const showFabToggle = document.getElementById("showFabToggle");

let config = { ...DEFAULT_CONFIG };

function render() {
  modeButtons.forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.mode === config.mode);
  });

  themeButtons.forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.theme === config.theme);
  });

  dimImagesToggle.checked = Boolean(config.dimImages);
  showFabToggle.checked = Boolean(config.showFab);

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

modeButtons.forEach((btn) => {
  btn.addEventListener("click", () => save({ mode: btn.dataset.mode }));
});

themeButtons.forEach((btn) => {
  btn.addEventListener("click", () => save({ theme: btn.dataset.theme }));
});

dimImagesToggle.addEventListener("change", (e) => {
  save({ dimImages: e.target.checked });
});

showFabToggle.addEventListener("change", (e) => {
  save({ showFab: e.target.checked });
});

chrome.storage.sync.get(STORAGE_KEY, (res) => {
  if (res && res[STORAGE_KEY]) {
    config = { ...DEFAULT_CONFIG, ...res[STORAGE_KEY] };
  }
  render();
});
