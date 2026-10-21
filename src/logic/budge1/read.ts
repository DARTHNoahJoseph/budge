import { S } from '../../strings';

// Reads a Budge 1 "Export my board" file. Only the shape is checked here; every
// field stays `unknown` and plan.ts narrows each one.
export type B1Schedule = { id?: unknown; recur?: unknown; days?: unknown; date?: unknown; time?: unknown; endTime?: unknown };
export type B1Idea = {
  title?: unknown; kind?: unknown; notes?: unknown; color?: unknown; schedules?: unknown; dayLog?: unknown;
  completed?: unknown; completedAt?: unknown; createdAt?: unknown; updatedAt?: unknown; spaces?: unknown;
};
export type B1Board = {
  ideas: Record<string, B1Idea>;
  daylogs: Record<string, { text?: unknown; updatedAt?: unknown }>;
  spaces: Record<string, { name?: unknown; color?: unknown; order?: unknown }>;
};
export type ReadResult = { ok: true; board: B1Board } | { ok: false; message: string };

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const allObjects = (v: Obj) => Object.values(v).every(isObj);
/** Only the entries that are objects (a stray day log or space entry is dropped; ideas stay strict). */
const objectsOnly = (v: Obj): Record<string, Obj> => Object.fromEntries(Object.entries(v).filter(([, e]) => isObj(e))) as Record<string, Obj>;
const fail = (message: string): ReadResult => ({ ok: false, message });

export function readBudge1(text: string): ReadResult {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return fail(S.budge1.unreadable);
  }
  if (!isObj(data)) return fail(S.budge1.notBudge1);
  if (data.app === 'budge-2') return fail(S.budge1.isBudge2);
  if (data.kind !== 'budge-board') return fail(S.budge1.notBudge1);
  const v = data.version;
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 1) return fail(S.budge1.notBudge1);
  if (v > 1) return fail(S.budge1.newer);

  const board = data.board;
  if (!isObj(board)) return fail(S.budge1.damaged);
  const { ideas, daylogs } = board;
  const spaces = board.spaces === undefined ? {} : board.spaces;
  if (!isObj(ideas) || !isObj(daylogs) || !isObj(spaces)) return fail(S.budge1.damaged);
  if (!allObjects(ideas)) return fail(S.budge1.damaged);
  return { ok: true, board: { ideas: ideas as B1Board['ideas'], daylogs: objectsOnly(daylogs), spaces: objectsOnly(spaces) } };
}
