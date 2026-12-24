import { text } from "./runtime.ts";
import type { Tracking } from "./carrier.ts";

const STATUS = /\b(Delivered|Out for Delivery|On the Way|In Transit|We Have Your Package|Label Created|Shipment Ready for UPS|Delayed|Delivery Attempted|Held|Exception|Returned to Sender)\b/i;
const DATE = /\b(\d{1,2}\/\d{1,2}\/\d{4})\b/;
const TIME = /\b(\d{1,2}:\d{2}\s*[AP]\.?M\.?)/i;

/** Null while the app is still loading; throws when the page itself reports a problem. */
export function readUps(doc: Document): Tracking | null {
  const main = doc.querySelector("main, #ups-main, #main, app-root") ?? doc.body;
  const all = text(main);
  if (/could not locate the shipment|not (a )?valid tracking number|tracking number .{0,40}(invalid|incorrect)/i.test(all)) throw new Error("UPS doesn't recognise this tracking number");
  if (/access denied|unusual (traffic|activity)/i.test(text(doc.body))) throw new Error("UPS blocked this page");
  if (/unable to (track|process)|temporarily unavailable|try again later/i.test(all)) throw new Error("UPS couldn't load the tracking details");

  const named = text(doc.querySelector('[id*="PackageStatus" i], [id*="txtPackageStatus" i], [class*="package-status" i]'));
  const heading = [named, ...[...main.querySelectorAll("h1,h2,h3,strong,b")].map(text)].find((t) => STATUS.test(t));
  const status = heading?.match(STATUS)?.[1];
  if (!status) return null;

  const events: Tracking["events"] = [];
  for (const row of main.querySelectorAll('tr, [role="row"], li[class*="milestone" i]')) {
    const t = text(row);
    const date = t.match(DATE)?.[1], time = t.match(TIME)?.[1];
    if (!date) continue;
    const cells = [...row.querySelectorAll('td, [role="cell"], span, div')].filter((c) => !c.children.length).map(text).filter(Boolean);
    const rest = (cells.length > 1 ? cells : [t]).map((c) => c.replace(DATE, "").replace(TIME, "").replace(/^[\s,|]+|[\s,|]+$/g, "")).filter(Boolean);
    const place = rest.find((c) => /^[A-Z][\w .'-]+, (?:[A-Z]{2}\b|[A-Z][a-z]+)/i.test(c)) ?? null;
    const label = rest.find((c) => c !== place && c.length > 2) ?? status;
    events.push({ label, time: [date, time].filter(Boolean).join(", "), place });
  }
  const when = all.match(/(?:Delivered On|Delivery Date|Estimated Delivery|Scheduled Delivery)\s*:?\s*((?:\w+day,?\s*)?(?:\w+ \d{1,2}|\d{1,2}\/\d{1,2}\/\d{4})(?:,? \d{4})?(?:\s*(?:at|,)\s*\d{1,2}:\d{2}\s*[AP]\.?M\.?)?)/i)?.[1] ?? events[0]?.time ?? null;
  const location = all.match(/(?:Left At|Delivered To|Location)\s*:?\s*([A-Z][A-Za-z ]{2,24}?)(?=\s+(?:Received|Proof|Signed|Track|Get|View)|$)/)?.[1]?.trim() ?? null;
  return { status, deliveredAt: when, location, events };
}
