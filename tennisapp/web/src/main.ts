import "./talk/talk.css";
import "./page.css";
import tokens from "./tokens.json";
import { api, Refused } from "./api.js";
import type { App, Me, Route } from "./app.js";
import { forget, keep, kept } from "./cache.js";
import { Unreachable } from "./api.js";
import { oops } from "./oops.js";
import { onThisPhone, outbox, sendWhenever } from "./outbox.js";
import { router } from "./router.js";
import { accountRoutes } from "./screens/account.js";
import { demo } from "./screens/demo.js";
import { home } from "./screens/home.js";
import { matchRoutes } from "./screens/matches.js";
import { operatorRoutes } from "./screens/operator.js";
import { supabaseSession, type Provider } from "./session.js";
import { paintTheme } from "./theme.js";
import { ask, button, el, link, page, tell, trouble } from "./ui.js";

/** Set at build time from SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY and SIGN_IN_WITH. All three are public. */
declare const __AUTH__: { url: string; key: string; providers: string };

paintTheme(tokens);
const root = document.getElementById("app")!;
const routes: Route[] = [{ path: "/demo", title: "Demo", show: demo }];

// Until sign-in is set up there is nothing to sign in to, so the only thing here is the demo.
if (!__AUTH__.url || !__AUTH__.key) router(root, { app: (go) => ({ go }) as App, routes: [{ path: "/", title: "Demo", show: demo }, ...routes], missing: demo, failed: trouble }).show();
else {
  const session = supabaseSession(__AUTH__.url, __AUTH__.key);
  const r = router<App>(root, {
    routes: [{ path: "/", title: "Talk", show: home }, ...accountRoutes, ...matchRoutes, ...operatorRoutes, ...routes],
    missing: (at) => { page(at, { title: "There's nothing here" }, link("/", "Talk to Rally", "main")); },
    failed: trouble,
    app(go) {
      let who: Promise<Me | "new" | null> | null = null;
      const leave = async () => { box.stop(); await session.signOut(); forget(); who = null; };
      const signOut = async () => {
        const [waiting] = await box.list();
        if (waiting && !(await ask({ title: "You have a score to send", body: [el("p", "", `Your score against ${waiting.name} hasn't been sent yet. If you sign out, it stays on this phone and goes when you sign back in.`)], yes: "Sign out", no: "Stay signed in" }))) throw new DOMException("They stayed.", "AbortError");
        await leave();
      };
      const a = api({
        token: (fresh) => session.token(fresh),
        onSignedOut: () => { void leave().then(() => { tell("Please sign in again."); go("/welcome", { replace: true }); }); },
        onTooOld: tooOld,
      });
      oops(a);
      const box = outbox({ api: a, who: () => session.who(), store: onThisPhone() });
      sendWhenever(box);
      // They may be anywhere in the app when a score that waited for signal is turned down.
      const told = new Set<number>();
      box.watch(() => void box.list().then((all) => {
        const no = all.find((e) => e.refused && !told.has(e.n));
        if (no && !location.pathname.startsWith("/match")) tell(`Your score against ${no.name} didn't go through. Open Matches to fix it.`);
        for (const e of all) if (e.refused) told.add(e.n);
      }), new AbortController().signal);
      const find = async (): Promise<Me | "new" | null> => {
        if (!(await session.signedIn())) return null;
        try { const me = await a.get<Me>("/v1/me"); keep("/v1/me", me); return me; }
        catch (e) {
          if (e instanceof Refused && e.code === "not_joined") return "new";
          const was = e instanceof Unreachable ? kept<Me>("/v1/me") : null;
          if (was) return was.value;
          throw e;
        }
      };
      return { api: a, session, go, signOut, outbox: box, providers: __AUTH__.providers.split(",").map((p) => p.trim()).filter((p): p is Provider => p === "apple" || p === "google"),
        me: (fresh) => { if (fresh || !who) { who = find(); who.catch(() => { who = null; }); } return who; } };
    },
  });
  void r.show();
}

let old = false;
/** A build the server no longer speaks to. Nothing else works, so nothing else is shown. */
function tooOld() {
  if (old) return; old = true;
  const d = el("dialog", "sheet"), h = el("h2", "", "Time for the new Rally"); h.id = "old"; d.setAttribute("aria-labelledby", "old");
  d.append(h, el("p", "", "This version is too old to work properly. Updating takes a second, and keeps everything."), el("div", "choices", button("Update now", async () => {
    for (const w of await navigator.serviceWorker?.getRegistrations() ?? []) await w.update().catch(() => {});
    location.reload();
  }, { kind: "main" })));
  d.oncancel = (e) => e.preventDefault();
  document.body.append(d); d.showModal();
}
