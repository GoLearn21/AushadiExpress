/** Everything Rally told them lately, so nobody depends on a phone buzzing. */
import { upper } from "@rally/domain/voice/speech";
import type { Screen } from "../../app.js";
import { el, link } from "../../ui.js";
import { filled, joined } from "./parts.js";

type Message = { id: string; title: string; body: string; link: string; when: string };
export const messages: Screen = joined((root, at) => filled<{ messages: Message[] }>(root, at, { title: "Messages", back: "/me", lead: "The last 30 days." }, "/v1/messages", ({ messages }) => messages.length
  ? [el("ul", "rows", ...messages.map((m) => { const a = link(m.link, "", "go"); a.append(el("span", "", m.title, el("small", "", m.body), el("small", "", upper(m.when)))); return el("li", "", a); }))]
  : [el("p", "empty", "Nothing yet. When someone asks you to play, it shows up here."), link("/hold", "See who's around", "quiet")]));
