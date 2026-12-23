/** "Something's off", on any screen: a tap, the one that fits, and a person looks at it. */
import type { App } from "../app.js";
import { button, choose, el, tell } from "../ui.js";
import { form } from "./account/parts.js";

/** The ids are the server's, in its order (server/src/services/feedback.ts). */
const WRONG = [
  { value: "not_working", label: "It isn't working" }, { value: "confusing", label: "I don't get this" }, { value: "wrong_info", label: "Something here is wrong" },
  { value: "bad_match", label: "Not a good match for me" }, { value: "didnt_understand", label: "Rally didn't understand me" }, { value: "other", label: "Something else" },
];
export type FeedbackScreen = "/" | "/welcome" | "/me" | "/times" | "/hold" | "/offer" | "/matches" | "/match" | "/messages" | "/invite" | "/operator" | "other";

export function feedback(app: App, screen: FeedbackScreen): HTMLButtonElement {
  const open = button("Something's off", () => {
    // Taken now: sending this is a request too.
    const aboutReqId = app.api.lastRequest(), d = el("dialog", "sheet"), h = el("h2", "", "What's off?");
    let picked = "";
    h.id = "off-title"; h.tabIndex = -1; d.setAttribute("aria-labelledby", h.id);
    d.append(h, form("Send", async () => {
      if (!picked) throw new Error("Pick the one that fits best.");
      const { say } = await app.api.post<{ say: string }>("/v1/feedback", { category: picked, screen, aboutReqId });
      d.close(); tell(say);
    }, choose("Pick the one that fits best", "off", WRONG, null, (v) => { picked = v; }, "chips")), button("Never mind", () => d.close()));
    d.onclose = () => { d.remove(); open.focus(); };
    d.onclick = (e) => { if (e.target === d) d.close(); };
    document.body.append(d); d.showModal(); h.focus();
  }, { kind: "plain" });
  open.classList.add("off");
  return open;
}
