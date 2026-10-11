/** A Reminders list read into a folder (Things imports Reminders): open reminders as checklist lines, notes under them. Pure. */
export function remindersToLines(rs: { title?: string | null; notes?: string | null; completed?: boolean | null }[]): { kind: 'check' | 'text'; body: string }[] {
  return rs.flatMap((r) => {
    const title = (r.title ?? '').trim();
    if (!title || r.completed) return [];
    const notes = (r.notes ?? '').trim();
    return notes ? [{ kind: 'check' as const, body: title }, { kind: 'text' as const, body: notes }] : [{ kind: 'check' as const, body: title }];
  });
}
