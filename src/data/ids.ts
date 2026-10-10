/** Time-sortable ids: base-36 milliseconds + 8 random base-36 characters. */
export function newId(now: number = Date.now()): string {
  let r = '';
  for (let i = 0; i < 8; i++) r += Math.floor(Math.random() * 36).toString(36);
  return now.toString(36) + r;
}
