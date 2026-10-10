/**
 * Budge — the Updates format (v1). Owned by Budge; every source (the user's
 * own schedule now, agents through the relay and peers later) speaks this.
 */

export type Urgency = 'today' | 'soon' | 'fyi';

export interface Update {
  v: 1;
  id: string;
  source: {
    kind: 'agent' | 'schedule' | 'peer' | 'system';
    name: string;
    detail?: string;
  };
  title: string;
  description: string;
  urgency: Urgency;
  createdAt: string;
  actions: Array<{ id: string; label: string }>;
  status: 'open' | 'resolved';
}
