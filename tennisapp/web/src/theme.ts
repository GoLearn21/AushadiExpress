import type tokensFile from "./tokens.json";
/** Copies the tokens onto the page as CSS variables and follows the phone's light or dark setting. */
export function paintTheme(tokens: typeof tokensFile) {
  const light = matchMedia("(prefers-color-scheme: light)");
  const paint = () => {
    const forced = document.documentElement.dataset.theme;
    const t = (forced ? forced === "light" : light.matches) ? tokens.light : tokens.dark;
    for (const [k, v] of Object.entries(t)) document.documentElement.style.setProperty(`--${k}`, v);
  };
  light.addEventListener("change", paint);
  new MutationObserver(paint).observe(document.documentElement, { attributeFilter: ["data-theme"] });
  paint();
}
