import { args, type Host, type Source } from "../source.ts";

const X = "x", DAY = 24 * 3_600_000;

/** X won't be shown inside another page, and gives the hidden browser nothing. So its card only opens it, where the person is signed in. */
export function x(h: Host) {
  const card = async () => {
    h.pending(X, "𝕏");
    await h.note({ cardId: X, text: "It's time for your daily scroll of 𝕏", detail: "The timeline won't scroll itself" });
    await h.show(X, { title: "Time for your daily scroll", once: true, blocks: [{ type: "Buttons", buttons: [{ text: "Start scrolling", action: "open", params: { url: "https://x.com/home" } }] }] });
  };
  return {
    id: "x", name: "𝕏", colour: "sky", can: "open X",
    tools: [{
      name: "open_x", description: "Put up a card with a button to scroll X (Twitter).", parameters: args(),
      rule: (t) => (/\b(twitter|tweets?|scroll|timeline)\b|\bopen x\b/i.test(t) ? {} : null),
      // A browser only lets a press open a window, so asking for X brings up its button.
      run: async () => { await card(); return { data: { opened: true }, done: true }; },
    }],
    start: card,
    // The daily scroll comes back the next day. Half a day apart works in any time zone.
    async opened() { const last = h.finished(X); if (last && !h.card(X) && h.deps.now() - last.at > DAY / 2) await card(); },
  } satisfies Source;
}
