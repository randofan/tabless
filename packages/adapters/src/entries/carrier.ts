import { expose, until } from "../runtime.ts";
import { readCarrier } from "../carrier.ts";
export const carrier = () => expose([{ name: "track_package", description: "Status, delivery date and scans for a parcel.", inputSchema: { type: "object", properties: { number: { type: "string" } }, required: ["number"] },
  handler: () => until(() => document.querySelector("[data-status],[data-error]") && readCarrier(document), 5000, "The tracking page didn't load") }]);
