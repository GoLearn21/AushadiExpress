/** Help, and inviting a friend. */
import type { Screen } from "../../app.js";
import { inviteCard } from "../../talk/cards.js";
import { choose, el, link, page, section } from "../../ui.js";
import { form, joined } from "./parts.js";

export const invite: Screen = joined((root, { app }) => {
  page(root, { title: "Know someone who plays?", back: "/me", lead: "The more people nearby, the sooner you both get a match." },
    inviteCard(async () => location.origin + (await app.api.post<{ path: string }>("/v1/invite")).path));
});

/** The ids are the server's, in its order (server/src/services/feedback.ts). */
const WRONG = [
  { value: "not_working", label: "It isn't working" }, { value: "confusing", label: "I don't get this" }, { value: "wrong_info", label: "Something here is wrong" },
  { value: "bad_match", label: "Not a good match for me" }, { value: "didnt_understand", label: "Rally didn't understand me" }, { value: "other", label: "Something else" },
];
export const help: Screen = joined((root, { app, query }) => {
  const from = query.get("from") === "hold" ? "/hold" : "/me", call = link("tel:911", "Call 911", "quiet");
  let picked = "";
  const tellUs = el("div", "stack", form("Send", async () => {
    if (!picked) throw new Error("Pick the one that fits best.");
    const { say } = await app.api.post<{ say: string }>("/v1/feedback", { category: picked, screen: from, aboutReqId: null });
    const thanks = el("p", "lead", say); thanks.tabIndex = -1; tellUs.replaceChildren(thanks); thanks.focus();
  }, choose("What's off?", "off", WRONG, null, (v) => { picked = v; }, "chips")));
  page(root, { title: "Help", back: from },
    section("Tell a person at Rally", tellUs),
    section("About someone you played", el("p", "", "Open the match, then say what went wrong. You won't be matched with them again."), link("/matches", "See my matches", "quiet")),
    section("In danger?", el("p", "", "Call 911 first. Tell us after."), call));
});
