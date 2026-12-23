/**
 * The terms and the privacy policy, in plain words. They say what the code does, no more: check
 * server/src/data-classes.ts, services/messages.ts and services/listen.ts before changing either.
 */
import type { Screen } from "../../app.js";
import { el, link, page, section } from "../../ui.js";

type Part = [title: string, ...lines: string[]];
const read = (title: string, lead: string, parts: Part[], other: [string, string]): Screen => (root, { query }) => {
  const from = query.get("from"), back = from === "me" ? "/me/privacy" : from === "joining" ? "/welcome?q=ready" : "/";
  page(root, { title, back, lead }, el("p", "stale", el("strong", "", "Draft. "), "A lawyer hasn't reviewed this yet. It will change before Rally opens to everyone."),
    ...parts.map(([t, ...lines]) => section(t, el("ul", "plainly", ...lines.map((l) => el("li", "", l))))),
    el("p", "small", link(from ? `${other[0]}?from=${from}` : other[0], other[1]))).classList.add("legal");
};

export const privacyPolicy = read("Privacy policy", "What Rally keeps about you, who sees it, and how to take it back.", [
  ["What we keep",
    "Who you are: your first name, your email from signing in, that you said you're 18 or over, and a photo and phone number if you add them.",
    "Your tennis: your town and home court, how far you'll travel, how you play, and when you're free.",
    "Your matches: who, when, where, scores, whether you confirmed and showed up, and anything you reported or anyone you blocked.",
    "What passed between you and Rally: the messages we sent, what you agreed to, and what Rally last said to you so it can carry on from there.",
    "How the app is working: errors, and what was done and when, so we can fix things."],
  ["What we use it for", "Finding you a match, and helping both of you turn up. We don't sell it, and there are no ads."],
  ["What other players see",
    "Your first name, how you compare with them, and either \"Reliable\", how many matches you've played, or that you're new.",
    "Your photo, while there's an offer, an ask or a match between you, and for 30 days after you play.",
    "Your phone number, only once you've both confirmed a match and while it's on.",
    "Never your email, your exact level, your week, or a match you missed. If you block someone, we don't tell them."],
  ["When you talk to Rally",
    "You choose where your words are worked out. On your phone, the sound never leaves it.",
    "Online, the sound goes to a listening service, named when we ask you, and comes back as words. We send it the names of courts in your town and the first names of people you have an ask or a match with, so it spells them right. We don't keep the sound.",
    "Your phone's or browser's own voice does the speaking. You can always type or tap instead."],
  ["Who else handles it",
    "The companies that run our database and sign-in, serve the app, and carry our emails, texts and phone messages. They get only what that job needs.",
    "If you sign in with Apple or Google, they know you did.",
    "The US weather service gets the place of a court, never who is playing."],
  ["The people who run Rally", "The person who runs your town can see your matches and any reports, so they can put things right."],
  ["Taking it with you, or deleting it",
    "You, then Privacy and your data, has a button for each.",
    "Deleting removes your name, email, phone number, photo, free times, messages and settings at once. Your sign-in goes shortly after.",
    "We keep the matches you played under \"Former player\", because they're also someone else's, and reports, to keep people safe. We also keep the date you said you're an adult."],
  ["On your phone", "Rally keeps your sign-in and the last things you looked at, so it works at a court with no signal. Signing out clears them. A score that hasn't been sent yet stays until you sign back in."],
  ["Still being settled", "How long we keep old records while you're with us, how long backups last, who to write to, and what your state's law adds. A lawyer will help us write those."],
], ["/terms", "Read the terms"]);

export const terms = read("Terms", "What you can expect from Rally, and what we ask of you.", [
  ["What Rally does", "It suggests someone to play, a time and a court, and helps you both agree and turn up. You decide who you play.", "It doesn't book or pay for courts. Whoever gets there first finds one."],
  ["Who can use it", "Adults, 18 and over. One account each, with your own first name and your own face in the photo."],
  ["Showing up",
    "Confirm the evening before. If you can't make it, cancel as early as you can. We show what cancelling counts as before you do it.",
    "Rain, a closed court, an injury or feeling unsafe never counts against you.",
    "Two missed matches in 12 months pauses your matching until we've talked. You have 72 hours to say if a miss is wrong, and a person looks at it."],
  ["Meeting people",
    "We don't check who people are, and there are no background checks. Meet at the court, tell someone where you'll be, and leave if it feels wrong.",
    "You can block or report anyone you were matched with. A person reads every report. If you're in danger, call 911.",
    "Tennis is hard on the body. You play at your own risk."],
  ["Scores and levels", "Both players agree the score. If you don't, a person looks. Levels are our best guess, not an official rating."],
  ["Being decent", "Be kind, be on time, and be honest about scores. We can pause the matching of anyone who makes it unsafe or miserable for others."],
  ["Talking to Rally", "Rally is an automated voice, not a person. It can mishear, so check the time and place on the screen."],
  ["What it costs", "Nothing right now."],
  ["Leaving", "Delete your account whenever you like, from You, then Privacy and your data."],
  ["Still being settled", "Who the company behind Rally is, which state's law applies, and how disagreements are handled. A lawyer will help us write those."],
], ["/privacy", "Read the privacy policy"]);
