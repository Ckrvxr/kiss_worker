// Keep existing component fixtures deterministic while the product defaults
// to the system locale in the real browser.
Object.defineProperty(window.navigator, "language", {
  configurable: true,
  value: "zh-CN",
});
