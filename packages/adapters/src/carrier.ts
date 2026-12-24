import { text } from "./runtime.ts";
export interface Tracking { status: string; deliveredAt: string | null; location: string | null; events: { time: string; label: string; place: string | null }[] }

export function readCarrier(doc: Document): Tracking {
  const error = doc.querySelector("[data-error]");
  if (error) throw new Error(text(error));
  const status = doc.querySelector("[data-status]");
  if (!status) throw new Error("The tracking page has no status on it");
  return {
    status: status.getAttribute("data-status")!,
    deliveredAt: text(doc.querySelector("[data-when]")) || null,
    location: text(doc.querySelector("[data-where]")) || null,
    events: [...doc.querySelectorAll(".scan")].map((r) => ({ time: text(r.querySelector("time")), label: text(r.querySelector(".what")), place: text(r.querySelector("em")) || null })),
  };
}
