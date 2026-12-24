import { registerTools } from "@tabless/webmcp";

async function api(path: string, body?: unknown) {
  const res = await fetch(path, body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : undefined);
  const data: any = await res.json();
  if (!res.ok) throw new Error(data.error ?? "The studio didn't answer");
  return data;
}
const classId = { type: "object", properties: { classId: { type: "string" } }, required: ["classId"] };

registerTools([
  { name: "list_classes", description: "List this week's classes, or one day's.", readOnly: true, inputSchema: { type: "object", properties: { day: { type: "string", description: "Weekday name" } } }, handler: ({ day }) => api(`/api/classes?day=${encodeURIComponent(day ?? "")}`) },
  { name: "class_status", description: "Spots left in one class.", readOnly: true, inputSchema: classId, handler: ({ classId }) => api(`/api/status?id=${encodeURIComponent(classId)}`) },
  { name: "book_class", description: "Book one spot in a class.", consequential: true, inputSchema: classId, handler: async ({ classId }) => { const r = await api("/api/book", { classId }); setTimeout(() => location.reload(), 50); return r; } },
]);
