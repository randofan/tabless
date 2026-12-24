import { defineCatalog } from "@json-render/core";
import { schema } from "@json-render/react/schema";
import { z } from "zod";

export const tone = z.enum(["good", "warning", "critical"]);

/** What pressing something does. The source that made the card runs it, except "open", which the shell does. */
const press = { action: z.string(), params: z.record(z.string(), z.unknown()) };
const button = z.object({
  text: z.string(),
  /** What a screen reader says, when the text alone doesn't tell it from the others. */
  label: z.string().optional(),
  ...press,
  /** Can't be pressed, such as a class that's full. */
  off: z.boolean().optional(),
});
export type Button = z.infer<typeof button>;

const row = z.object({
  id: z.string(),
  main: z.string(),
  detail: z.string().optional(),
  /** Set large in front, such as a time. */
  figure: z.string().optional(),
  /** Set small after the figure, such as "pm". */
  unit: z.string().optional(),
  /** A square for each place, open ones outlined. The note says the same in words. */
  places: z.object({ open: z.number(), of: z.number() }).optional(),
  note: z.string().optional(),
  /** The note is worth noticing, such as "1 left". */
  strong: z.boolean().optional(),
  /** At the end of the row, such as a price. */
  end: z.string().optional(),
  button: button.optional(),
  /** The one to press first. Its button is the solid one. */
  picked: z.boolean().optional(),
});
export type Row = z.infer<typeof row>;

/** What a card can be made of. A source uses these as they are; Video and Papers are small apps of their own. */
export const blocks = {
  Prose: z.object({ parts: z.array(z.union([z.object({ text: z.string() }), z.object({ chip: z.string(), label: z.string(), ...press })])).min(1) }),
  Stat: z.object({ value: z.string(), caption: z.string().optional() }),
  Facts: z.object({ facts: z.array(z.object({ label: z.string(), value: z.string() })).min(1) }),
  Rows: z.object({ rows: z.array(row).min(1) }),
  Timeline: z.object({ events: z.array(z.object({ label: z.string(), time: z.string(), place: z.string().nullable() })).min(1) }),
  Image: z.object({ src: z.url({ protocol: /^https$/ }), alt: z.string() }),
  Buttons: z.object({ buttons: z.array(button).min(1).max(3) }),
  /** A box to write in, such as a reply. What's written goes to the action as "text". */
  Field: z.object({ label: z.string(), hint: z.string().optional(), button: z.string(), ...press }),
  Video: z.object({
    videoId: z.string(),
    title: z.string(),
    start: z.number(),
    playing: z.boolean(),
    duration: z.number().nullable(),
    chapters: z.array(z.object({ title: z.string(), seconds: z.number() })),
  }),
  Papers: z.object({ papers: z.array(z.object({ id: z.string(), title: z.string(), source: z.string(), url: z.string(), started: z.boolean() })).min(1) }),
} as const;
export type BlockType = keyof typeof blocks;
export type Block = { [K in BlockType]: { type: K } & z.infer<(typeof blocks)[K]> }[BlockType];

/** What each one is for. Jev reads these to pick what goes first. */
export const uses: Record<BlockType, string> = {
  Prose: "A written answer.",
  Stat: "One big value.",
  Facts: "A few named details.",
  Rows: "Several similar things, to read or pick from.",
  Timeline: "Dated events, newest first, such as where a package has been.",
  Image: "A picture.",
  Buttons: "Things to press.",
  Field: "A box to write in.",
  Video: "A video to watch.",
  Papers: "Papers to read beside notes.",
};

export const card = z.object({ label: z.string(), title: z.string(), status: z.object({ tone, word: z.string() }).nullable() });
const shapes = { Card: card, ...blocks };

export const catalog = defineCatalog(schema, {
  components: {
    Card: { props: card, slots: ["default"], description: "Holds every result: where it's from, the headline and maybe a status." },
    Prose: { props: blocks.Prose, slots: [], description: uses.Prose },
    Stat: { props: blocks.Stat, slots: [], description: uses.Stat },
    Facts: { props: blocks.Facts, slots: [], description: uses.Facts },
    Rows: { props: blocks.Rows, slots: [], description: uses.Rows },
    Timeline: { props: blocks.Timeline, slots: [], description: uses.Timeline },
    Image: { props: blocks.Image, slots: [], description: uses.Image },
    Buttons: { props: blocks.Buttons, slots: [], description: uses.Buttons },
    Field: { props: blocks.Field, slots: [], description: uses.Field },
    Video: { props: blocks.Video, slots: [], description: uses.Video },
    Papers: { props: blocks.Papers, slots: [], description: uses.Papers },
  },
  actions: { press: { params: z.object(press), description: "Something in the card was pressed." } },
});

/** Every element must exist in the catalog with valid props. Returns the problems found. */
export function checkSpec(spec: { root: string; elements: Record<string, { type: string; props: unknown; children?: string[] }> }): string[] {
  const problems: string[] = [];
  if (!spec.elements[spec.root]) problems.push(`root "${spec.root}" is missing`);
  for (const [id, el] of Object.entries(spec.elements)) {
    const shape = Object.hasOwn(shapes, el.type) ? shapes[el.type as keyof typeof shapes] : undefined;
    if (!shape) { problems.push(`${id}: unknown block ${el.type}`); continue; }
    const r = shape.safeParse(el.props);
    if (!r.success) problems.push(`${id}: ${r.error.issues.map((i) => `${i.path.join(".")} ${i.message}`).join("; ")}`);
    for (const c of el.children ?? []) if (!spec.elements[c]) problems.push(`${id}: missing child ${c}`);
  }
  return problems;
}
