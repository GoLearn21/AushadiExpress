/** Addresses to screens. A screen gets a signal that aborts when they leave it, so nothing late can paint over the next one. */
export type Params = Record<string, string>;
export type Route<A> = { path: string; title: string; show: Screen<A> };
export type Screen<A> = (root: HTMLElement, at: { app: A; params: Params; query: URLSearchParams; signal: AbortSignal; go: Go }) => void | (() => void) | Promise<void | (() => void)>;
export type Go = (path: string, how?: { replace?: boolean }) => void;

export function match(pattern: string, path: string): Params | null {
  const a = pattern.split("/"), b = path.replace(/\/$/, "").split("/"), out: Params = {};
  if (pattern === "/") return path === "/" ? out : null;
  if (a.length !== b.length) return null;
  for (let i = 0; i < a.length; i++) {
    if (a[i]!.startsWith(":")) { try { out[a[i]!.slice(1)] = decodeURIComponent(b[i]!); } catch { return null; } }
    else if (a[i] !== b[i]) return null;
  }
  return out;
}

export function router<A>(root: HTMLElement, o: { app: (go: Go) => A; routes: Route<A>[]; missing: Screen<A>; failed: (root: HTMLElement, e: unknown, again: () => void) => void }) {
  let leaving = new AbortController(), down: (() => void) | void, showing = 0;
  const go: Go = (path, how) => {
    if (how?.replace) history.replaceState(null, "", path); else if (path !== location.pathname + location.search) history.pushState(null, "", path);
    void show();
  };
  const app = o.app(go);
  async function show() {
    leaving.abort(); leaving = new AbortController();
    const { signal } = leaving, mine = ++showing;
    down?.(); down = undefined;
    const found = o.routes.map((r) => ({ r, params: match(r.path, location.pathname) })).find((x) => x.params);
    document.title = found ? `${found.r.title} · Rally` : "Rally";
    root.replaceChildren(); scrollTo(0, 0);
    try {
      const end = await (found?.r.show ?? o.missing)(root, { app, params: found?.params ?? {}, query: new URLSearchParams(location.search), signal, go });
      if (mine === showing) down = end; else end?.();
    } catch (e) { if (mine === showing && !signal.aborted) o.failed(root, e, () => void show()); }
  }
  addEventListener("popstate", () => void show());
  document.addEventListener("click", (e) => {
    const a = (e.target as Element).closest?.("a");
    if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || a.target || a.hasAttribute("download") || a.origin !== location.origin || a.pathname.startsWith("/api/")) return;
    e.preventDefault(); go(a.pathname + a.search);
  });
  return { app, go, show };
}
