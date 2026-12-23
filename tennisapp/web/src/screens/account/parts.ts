/** Small parts the account screens share. */
import { load, type App, type Me, type Screen } from "../../app.js";
import { busy, button, el, page, words } from "../../ui.js";

type At = Parameters<Screen>[1];
/** For people who have joined. Anyone else starts at the front door. */
export const joined = (show: (root: HTMLElement, at: At, me: Me) => ReturnType<Screen>): Screen => async (root, at) => {
  const me = await at.app.me();
  if (me === null || me === "new") return at.go("/welcome", { replace: true });
  if (!at.signal.aborted) return show(root, at, me);
};

/** The page at once, then what is on it. Drawn again it keeps its heading, so focus stays where it was. */
export async function filled<T>(root: HTMLElement, { app, signal }: { app: App; signal: AbortSignal }, o: Parameters<typeof page>[1], path: string, draw: (value: T) => Array<Node | string>): Promise<void> {
  const body = el("div", "stack", waiting());
  page(root, o, body);
  await load<T>(app, path, signal, (value, stale) => body.replaceChildren(...(stale ? [el("p", "stale", stale)] : []), ...draw(value)));
}
export function waiting(): HTMLElement {
  const p = el("p", "waiting", el("span", "unseen", "One moment."));
  p.setAttribute("role", "status");
  return p;
}

/** Fields and the one button that sends them. What went wrong is said above the button and read aloud. */
export function form(send: string | HTMLButtonElement, act: () => unknown, ...fields: Node[]): HTMLFormElement {
  const go = typeof send === "string" ? button(send, () => {}, { kind: "main", type: "submit" }) : send, wrong = el("p", "wrong");
  wrong.setAttribute("role", "alert");
  const f = el("form", "stack", ...fields, wrong, go);
  f.noValidate = true;
  f.onsubmit = (e) => {
    e.preventDefault(); wrong.textContent = "";
    void busy(go, async () => {
      try { await act(); }
      catch (e) {
        if (e instanceof DOMException && e.name === "AbortError") return;
        wrong.textContent = words(e);
        f.querySelector<HTMLElement>("[aria-invalid=true], input:checked, input, select")?.focus();
      }
    });
  };
  return f;
}
/** A plain tick box. Never ticked for them. */
export function tick(text: string, on = false): { box: HTMLInputElement; row: HTMLElement } {
  const box = el("input"); box.type = "checkbox"; box.checked = on;
  return { box, row: el("label", "tick", box, el("span", "", text)) };
}

/** The same ball as the Talk screen, at rest on the baseline. */
export function atRest(): HTMLElement {
  const d = el("div", "atrest"); d.setAttribute("aria-hidden", "true");
  // A constant. The seam is the curve in talk/ball.ts, which is exactly this parabola.
  d.innerHTML = `<svg viewBox="-130 -130 260 260"><defs><radialGradient id="rest" cx="36%" cy="30%" r="78%"><stop offset="0" stop-color="var(--ballLight)"/><stop offset=".55" stop-color="var(--ball)"/><stop offset="1" stop-color="var(--ballShade)"/></radialGradient><clipPath id="edge"><circle r="100"/></clipPath></defs>
    <ellipse cx="26" cy="34" rx="104" ry="98" fill="#1c0803" opacity=".45"/><g transform="rotate(-24)"><circle r="100" fill="url(#rest)"/><path clip-path="url(#edge)" d="M94-100Q-38 0 94 100M-94-100Q38 0-94 100" fill="none" stroke="#fffdf2" stroke-width="7.5" stroke-linecap="round"/></g></svg>`;
  return d;
}

/** What this phone remembers between visits. Under "rally:", so signing out forgets it. */
export function remembered<T extends object>(key: string): { get(): T | null; set(value: T | null): void } {
  return {
    get() { try { return JSON.parse(localStorage.getItem(`rally:${key}`) ?? "null") as T | null; } catch { return null; } },
    set(value) { try { if (value) localStorage.setItem(`rally:${key}`, JSON.stringify(value)); else localStorage.removeItem(`rally:${key}`); } catch { /* full or blocked */ } },
  };
}
