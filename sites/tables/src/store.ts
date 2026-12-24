/** A made-up site that takes bookings for a few made-up restaurants. */
export const TABLES_NAME = "Tableside";
export interface Table { id: string; name: string; kitchen: string; area: string; day: string; time: string; seats: number; taken: boolean; mine?: boolean }
export interface TableState { tables: Table[] }

const PLACES = [["lume", "Osteria Lume", "Italian", "Rockridge"], ["kiku", "Kiku Counter", "Japanese", "Temescal"], ["saffron", "Saffron Yard", "Persian", "Uptown"]] as const;
const TIMES = [["Thursday", "6:30 pm", 2, "kiku"], ["Thursday", "8:00 pm", 4, "saffron"], ["Friday", "6:00 pm", 2, "saffron"], ["Friday", "7:30 pm", 2, "lume"], ["Friday", "8:15 pm", 4, "kiku"], ["Saturday", "7:00 pm", 2, "kiku"], ["Saturday", "7:45 pm", 6, "lume"], ["Sunday", "6:30 pm", 4, "lume"]] as const;
/** Taken after a reset, so there's something to wait for. */
export const WANTED = "fri-1930-lume";

export const freshState = (): TableState => ({
  tables: TIMES.map(([day, time, seats, place]) => {
    const [, name, kitchen, area] = PLACES.find((p) => p[0] === place)!, [h, m] = time.split(" ")[0]!.split(":");
    const id = `${day.slice(0, 3).toLowerCase()}-${Number(h) + 12}${m}-${place}`;
    return { id, name, kitchen, area, day, time, seats, taken: id === WANTED };
  }),
});
export const setTaken = (s: TableState, taken: boolean): TableState => ({ tables: s.tables.map((t) => (t.id === WANTED && !t.mine ? { ...t, taken } : t)) });
const view = ({ taken, mine, ...t }: Table) => ({ ...t, spotsLeft: taken ? 0 : 1, booked: !!mine });
export function findTables(s: TableState, day?: string, people?: number) {
  const d = day?.trim().toLowerCase().slice(0, 3);
  return { tables: s.tables.filter((t) => (!d || t.day.toLowerCase().startsWith(d)) && (!people || t.seats >= people)).map(view) };
}
const one = (s: TableState, id: string) => { const t = s.tables.find((x) => x.id === id); if (!t) throw new Error(`No table with the id "${id}"`); return t; };
export const tableStatus = (s: TableState, id: string) => view(one(s, id));
export function bookTable(s: TableState, id: string) {
  const t = one(s, id);
  if (t.mine) throw new Error("You already booked this table");
  if (t.taken) throw new Error("This table is taken");
  const next = { ...t, taken: true, mine: true };
  return { state: { tables: s.tables.map((x) => (x === t ? next : x)) }, result: { ...view(next), confirmation: `TS-${1000 + s.tables.indexOf(t) * 137}` } };
}
