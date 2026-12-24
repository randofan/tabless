import { expose, until } from "../runtime.ts";
import { readUps } from "../ups.ts";
export const ups = () => expose([{ name: "track_package", description: "Status, delivery date and scans for a UPS package.", inputSchema: { type: "object", properties: { number: { type: "string" } }, required: ["number"] },
  handler: () => until(() => readUps(document), 25000, "UPS didn't show a tracking status") }]);
