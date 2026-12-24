import { registerTools } from "@tabless/webmcp";

async function api(path: string, body?: unknown) {
  const res = await fetch(path, body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : undefined);
  const data: any = await res.json();
  if (!res.ok) throw new Error(data.error ?? "The site didn't answer");
  return data;
}
const tableId = { type: "object", properties: { tableId: { type: "string" } }, required: ["tableId"] };

registerTools([
  { name: "find_tables", description: "Tables this week, or on one day, for a number of people.", readOnly: true, inputSchema: { type: "object", properties: { day: { type: "string" }, people: { type: "number" } } }, handler: ({ day, people }) => api(`/api/tables?day=${encodeURIComponent(day ?? "")}&people=${Number(people) || ""}`) },
  { name: "table_status", description: "Whether one table is free.", readOnly: true, inputSchema: tableId, handler: ({ tableId }) => api(`/api/status?id=${encodeURIComponent(tableId)}`) },
  { name: "book_table", description: "Book a table.", consequential: true, inputSchema: tableId, handler: ({ tableId }) => api("/api/book", { tableId }) },
]);
