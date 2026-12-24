import type { Make } from "../source.ts";
import { papers } from "./papers.ts";
import { parcel } from "./parcel.ts";
import { pilates } from "./pilates.ts";
import { tables } from "./tables.ts";
import { x } from "./x.ts";
import { youtube } from "./youtube.ts";

/** Everything Tabless knows how to use. The first is first on a new page, and first to read a plain request. */
export const SOURCES: Make[] = [youtube, parcel, papers, x, tables, pilates];
