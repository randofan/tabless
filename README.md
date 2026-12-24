# Tabless

A browser with no tabs. You see one page of widgets and say what you want. The sites themselves run hidden, in a local copy of [Kitesurf](https://github.com/cloudflare/kitesurf), and an agent uses them through [WebMCP](https://github.com/webmachinelearning/webmcp) tools.

It's a proof of concept that runs on your own computer. Try "is there room in any class on Thursday?", "find a table for 2 on Friday", "did my headphones arrive?" or "play the new video and skip to the review".

## Start it

You need Node 22 or newer, Git and Chrome. It has only been run on macOS.

```bash
npm run setup
```

Needed once. It installs dependencies, fetches Kitesurf at a fixed commit, and compiles it (the slow part; later runs are cached). Everything stays in this folder, apart from the download caches of npm and Bazel.

```bash
npm run dev
```

Then open http://localhost:5173 in Chrome. Ctrl+C stops everything.

## Connect things

Press **Set up connections** beside the inbox. You sign in on each site's own page, so there is nothing to paste, and no app of your own to register.

| Connection | What it's for | Without it |
| --- | --- | --- |
| OpenRouter | Requests in your own words, written answers and Jev. It makes a key with a $5 limit, which you can change while signing in | Only plain requests work, such as the ones above |
| Notion | Your reading list, and Save to Notion | The papers card shows a few samples |
| YouTube | The channel whose newest video is offered. Paste a link or an @name | It follows Marques Brownlee |

### Your reading list in Notion

After signing in, pick one page. On it, each paper is a heading with its link on the next line, and your notes are bullets under it:

```
# Attention Is All You Need
https://arxiv.org/abs/1706.03762
- a note
```

A paper whose last bullet is empty counts as in progress, and comes first. If a post is linked before the paper, the paper is what opens. The list is read when Tabless opens, at most every five minutes, and when you press Read it again.

### Settings in `.dev.vars`

All optional. Git ignores the file. Restart `npm run dev` after changing it.

| Name | What it does |
| --- | --- |
| `OPENROUTER_API_KEY` | A key to use instead of signing in to OpenRouter |
| `DEMO_TRACKING_NUMBER` | A UPS package of yours. Empty means the mock carrier, Parcelway; see Known limits |
| `CARRIER=mock` | Uses Parcelway even with a UPS number set |
| `DEMO_VIDEO_ID` | Always offers this one video |
| `PLANNER_MODEL` | Any OpenRouter model with tools and structured outputs |

## How it works

1. **A source** says what one site can be asked, what to watch there, and what needs your approval. Pilates, restaurants, the package, YouTube, papers and X are each one file in `services/agent-svc/src/sources`.
2. **A request** goes to the planner, which picks from the tools the sources bring. Without a model, each tool has a rule for plain requests.
3. **The page** opens in Kitesurf. If it has WebMCP tools, those are used. If not, Tabless adds some from `packages/adapters` as the page loads.
4. **The widget** is made of blocks: text, a big value, details, rows, a timeline, a picture, buttons or a box to write in. The source copies values from the page into them, and [json-render](https://github.com/vercel-labs/json-render) draws them after checking them against `packages/catalog`.
5. **Jev**, a small decision model, only comes in for something you asked. It can put the value you asked for on top, and when a source brings data without a layout, it picks which blocks to keep. It never writes a value. If it isn't sure, the plain layout is used.

Anything that commits you, such as a booking, waits for you to press Approve.

### Add a source

Write a file in `services/agent-svc/src/sources` and add it to the list in `index.ts` there. Nothing else in the agent or the page has to change. This is a whole one:

```ts
import { args, type Host, type Source } from "../source.ts";

export function library(h: Host) {
  return {
    id: "library", name: "Library", colour: "gray", can: "check your loans",
    tools: [{
      name: "list_loans", description: "List the books the person has borrowed.", parameters: args(),
      rule: (t) => (/\b(loans?|library)\b/i.test(t) ? {} : null),
      async run(_, { text }) {
        const data = await h.task(text, async (b) => b.call<Record<string, unknown>>(await b.open("https://library.example/loans"), "list_loans", {}, "Reading your loans"));
        return { data, show: (title) => h.show("loans", { title: title ?? "Your loans", data }, { request: text }) };
      },
    }],
  } satisfies Source;
}
```

- **Layout**: `data` alone gets one made for it. For a fixed one, pass `blocks`.
- **Booking sites** need less: `booking.ts` already lists, watches, asks for approval and books. `sources/tables.ts` is the example, at about 30 lines.
- **Watching**: call `h.watch` and add `check`, which compares what it reads with last time and calls `h.arrive` when there's news.
- **Sites without WebMCP tools** also need an adapter in `packages/adapters`.
- **Colour** is one of the palette in `packages/ui/src/tokens.css`.

`source.ts` describes everything a source can have and use.

### Kitesurf

`npm run setup` clones Cloudflare's Kitesurf, unmodified, at a fixed commit into `vendor/kitesurf`, and builds it there. It isn't part of this repo. Tabless talks to it over the DevTools protocol, which is also how it adds tools to pages.

## Commands

| Command | Does |
| --- | --- |
| `npm run reset` | Puts the demo back to its start, and keeps your connections; a class spot opens about 40 seconds later |
| `npm run reset open-spot` | Opens the class spot now |
| `npm run reset fill-spot` | Has someone else take it, so its widget goes |
| http://localhost:5173/?dev | Adds a panel of buttons that set off each notification, with a delay so you can scroll away or open a paper first. It uses no models. The class and restaurant ones reset those sample sites, bookings included |
| `npm run reset -- --no-models` | Resets, and uses no models until the next plain reset or restart |
| `npm run doctor` | Checks setup and keys |
| `npm test` | Unit tests |
| `npm run test:live` | Checks Kitesurf against real pages; add `-- ups` for one UPS lookup |
| `npm run test:e2e` | The demo script in Chrome, against a running `npm run dev`. It resets the demo and uses no models; `MODELS=on npm run test:e2e` includes them |

http://localhost:5173/design shows every card in every state.

## Where to change things

| To change | Look in |
| --- | --- |
| Colours, sizes, radii | `packages/ui/src/tokens.css` (from the design system), `components.css` |
| The inbox | `apps/shell/src/Inbox.tsx`; when it's out of sight, `Peek.tsx` shows its top line. Sources write lines with `note` and `arrive` |
| The paper and its notes | `apps/shell/src/views/`; the reading list and saving are `services/agent-svc/src/notion.ts` |
| Connections | `apps/shell/src/views/Connections.tsx`; signing in is `services/agent-svc/src/oauth.ts` |
| The side tabs | `apps/shell/src/side` |
| What it can do | `services/agent-svc/src/sources`, one file each |
| How it understands requests, and its tone | `services/agent-svc/src/planner.ts` |
| Widgets | The blocks are defined in `packages/catalog` and drawn in `apps/shell/src/cards/registry.tsx`. How data becomes blocks, and what Jev is asked, is `packages/compose` |
| Inbox, approvals, watching | `services/agent-svc/src/core.ts`, the same for every source |
| Classes, prices, the mock parcel | `packages/fixtures`; the restaurants are in `sites/tables/src/store.ts` |
| Tools added to UPS and YouTube | `packages/adapters`; which page gets which is `src/match.ts` there |
| The Kitesurf version | `COMMIT` in `scripts/setup.mjs`, then `npm run setup` |
| How often it watches, frame rate | `watchMs` and `frameMs` in `services/agent-svc/src/index.ts` |

## Known limits

- **Sample sites**: the pilates studio, the restaurants and Parcelway are made up and run on this computer. Nothing you book there is real.
- **UPS**: its server answers the hidden browser with a 194-byte blank file instead of the tracking page (last checked December 21, 2026), most likely bot protection. We don't work around that, so the package scene uses Parcelway, a mock carrier. Parcelway has no WebMCP of its own; its tool is injected the same way UPS's would be. The UPS adapter is written, but has never read a real UPS page.
- **Side tabs**: one per page Tabless opened. Point at one to see the page and the steps. While it works, that tab sticks out with a pulsing dot.
- **The inbox** is a summary. Each line leads to its widget below, and that is where you do things. A line fades once you've opened or read the thing. Once it's booked, or you close its widget, the line is crossed out and both leave. **Finished** lists everything that's over, by day; it keeps the last 200, until `npm run reset`.
- **Notifications** are inbox lines. A class spot, a new video from the channel you follow, or your package being delivered or held up opens a line at the top. If the inbox is scrolled away or covered, that line shows at the top of the window for a few seconds. If it could replace a booking you were about to make on the same site, it asks, and stays until you answer. By default the class is checked every 20 seconds, the channel every 15 minutes and the package every 30, all without a model.
- **X** can't be shown inside another page, and gives the hidden browser a blank one. So Start scrolling opens x.com in its own window, where you're signed in.
- **Papers**: search covers titles as you wrote them, and sites. Some sites won't show inside another page (ACM and USENIX mostly), so those open in a window. Notes stay in this browser until you save them; `npm run reset` leaves them alone.
- **Save to Notion** adds your bullets under the entry with that paper's link, or else its title, above a bullet left empty. With no such entry it adds one at the end. Saved bullets are changed in Notion from then on.
- **What Notion lets Tabless do**: signing in gives it the same reach you have in that workspace; Notion offers nothing narrower for this. Tabless only calls its search, fetch and insert tools, and only your press of Save to Notion inserts.
- **Videos**: the newest from the channel you follow, then the ones in `PICKED_VIDEOS` in `packages/fixtures/src/index.ts`; put a link's ID there to change them. Ask for one by name, such as "play the xQc video". Each is one row until you play it. Then it fills the window until you press Close video or Escape, and goes back to being a row.
- **Video answers** come from the title, description and chapters, not from what is said. When those don't settle a question, Tabless points to the likeliest chapter.
- **Chapters**: YouTube leaves its automatic ones out of some page loads, so skipping to a topic can sometimes fail; asking again helps.
- **Voice** needs Chrome and a connection.

## What leaves this computer

Sign-ins and keys are kept in `.wrangler/` in this folder, unencrypted; Disconnect removes them. Your reading list and notes go only to Notion, never to a model.

Your requests, the package's status, scan places and dates, lists of classes and tables, and video descriptions go to OpenRouter. The tracking number goes only to UPS. The page loads its font from Google Fonts, and video stills from YouTube. Papers load from their own sites, and PDFs kept on GitHub through jsDelivr. Voice audio goes to Google through Chrome. Kitesurf runs page scripts without a hardened sandbox when local, so Tabless only opens the sites listed here.

## License

Apache 2.0, like Kitesurf. See [LICENSE](LICENSE) and [NOTICE](NOTICE).
