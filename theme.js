// Runs before the page paints, so the chosen look (light, dark or match the device) shows without a flash.
// The choice is saved on this device only, with the rest of Settings.
(function () {
  const media = matchMedia("(prefers-color-scheme: dark)");
  function choice() {
    try { return JSON.parse(localStorage.getItem("mydash.settings.v1") || "{}").theme || "auto"; } catch { return "auto"; }
  }
  function apply(pick) {
    const dark = pick === "dark" || (pick !== "light" && media.matches);
    const root = document.documentElement;
    root.dataset.theme = dark ? "dark" : "light";
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = dark ? "#0b1120" : "#f1f5f9";
  }
  window.applyTheme = apply;
  apply(choice());
  media.addEventListener("change", () => apply(choice()));
})();
