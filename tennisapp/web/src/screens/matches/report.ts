/** Something's wrong with a person. Danger first; then a report, or simply never being matched again. */
import type { Ticket } from "@rally/domain/wire";
import { load, type Screen } from "../../app.js";
import { ask, button, el, link, page, section, tell } from "../../ui.js";
import { waiting } from "../account/parts.js";
import { alone, pathOf, rows } from "./parts.js";

const CATEGORIES = [["threatened", "They threatened me"], ["harassed", "They harassed me"], ["unsafe_play", "They played dangerously"], ["not_who_they_said", "They weren't who they said"], ["other", "Something else"]] as const;
type StillOn = { stillOn: { matchId: string; words: string } | null };
type After = StillOn & { say: string; call: "911" | null };
const call911 = () => link("tel:911", "Call 911", "danger");

export const report: Screen = async (root, { app, params, signal, go }) => {
  const matchId = params.id!, back = `/match/${matchId}`;
  page(root, { title: "What's wrong?", back }, waiting());
  await load<Ticket>(app, pathOf(matchId), signal, (t) => {
    const them = t.opponent.firstName;
    const send = async (category: string) => done(await app.api.post<After>("/v1/people/report", { matchId, category }));
    page(root, { title: "What's wrong?", back, lead: `${them} is never told that you said anything.` },
      el("article", "card", el("h2", "", "I'm in danger"), el("p", "", "Call 911 first. Then tell us here, and a person at Rally will look into it."), el("div", "choices", call911(), button("Tell Rally", () => send("in_danger")))),
      section("Or tell us what happened", rows(...CATEGORIES.map(([id, text]) => button(text, async () => {
        if (await ask({ title: text, body: [el("p", "", `I'll send this to a person at Rally, and stop matching you with ${them} for good.`)], yes: "Send report", no: "Go back" })) await send(id);
      }, { kind: "plain" })))),
      section("Not that serious?", el("p", "hint", `I can stop matching you with ${them}, with nothing to explain.`), button("Don't match us again", async () => {
        if (!(await ask({ title: `Never match you with ${them}?`, body: [el("p", "", `It's for good, and ${them} is never told.`)], yes: "Stop matching us", no: "Go back" }))) return;
        const { stillOn } = await app.api.post<StillOn>("/v1/people/block", { matchId });
        done({ say: `You won't be matched with ${them} again.`, call: null, stillOn });
      })));

    /** What happens next, and the one thing left to decide: a match they had already agreed. */
    function done({ say, call, stillOn }: After) {
      const off = async () => { await app.api.post(`${pathOf(stillOn!.matchId)}/cancel`, { reason: "felt_unsafe" }); tell("It's off. It doesn't count against you."); go("/matches", { replace: true }); };
      page(root, { title: "It's done", back: "/matches", lead: say }, ...(call ? [call911()] : []),
        ...(stillOn ? [el("article", "card", el("h2", "", "You still have a match"), el("p", "when", alone(stillOn.words)), el("p", "note", `With ${them}. Calling it off is free, and I won't say why.`),
          el("div", "choices", button("Call it off", off, { kind: "main" }), link(`/match/${stillOn.matchId}`, "Keep it", "quiet")))] : [link("/", "Talk to Rally", "main wide")]));
      scrollTo(0, 0);
    }
  });
};
