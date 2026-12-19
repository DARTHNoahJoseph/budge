/**
 * Budge 2's own Supabase project (`budge-2`, never Budge's) as the sync engine's Remote, and the account behind it:
 * Sign in with Apple, one tap, only when someone shares or joins a Space (Q7: no account for anything else).
 *
 * The session lives in the iOS Keychain (expo-secure-store). The key below is the project's publishable key — made to
 * ship inside apps; row-level security on the server is what guards the data (supabase/migrations).
 */
import 'react-native-url-polyfill/auto';
import * as AppleAuthentication from 'expo-apple-authentication';
import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Row } from '../data/rows';
import type { Pulled } from '../logic/sync/incoming';
import type { Remote } from './engine';

const URL = 'https://cjqqpokymxlrwvbjlllr.supabase.co';
const KEY = 'sb_publishable_Yan9nJQQZQ_YPS54uvikbQ_6P_7_k6a';

const keychain = {
  getItem: (k: string) => SecureStore.getItemAsync(k),
  setItem: (k: string, v: string) => SecureStore.setItemAsync(k, v),
  removeItem: (k: string) => SecureStore.deleteItemAsync(k),
};

let client: SupabaseClient | null = null;
export function supabase(): SupabaseClient {
  client ??= createClient(URL, KEY, {
    auth: { storage: keychain, autoRefreshToken: true, persistSession: true, detectSessionInUrl: false },
  });
  return client;
}

let me: string | null = null;
let restored: Promise<string | null> | null = null;
/** Loads the saved session (if any), once; the account stays signed in across launches. */
export function restore(): Promise<string | null> {
  restored ??= (async () => {
    const { data } = await supabase().auth.getSession();
    me = data.session?.user.id ?? null;
    supabase().auth.onAuthStateChange((_e, session) => (me = session?.user.id ?? null));
    return me;
  })();
  return restored;
}

/** Whether someone's signed in (waits for the saved session, so a link opened at launch doesn't ask again). */
export async function signedIn(): Promise<boolean> {
  await restore().catch(() => null);
  return me !== null;
}

export async function canSignIn(): Promise<boolean> {
  try {
    return await AppleAuthentication.isAvailableAsync();
  } catch {
    return false;
  }
}

/** Sign in with Apple → Supabase. Returns the person's first name if Apple gave it (only on the very first sign-in). */
export async function signInWithApple(): Promise<{ ok: true; name: string } | { ok: false; cancelled: boolean }> {
  try {
    const nonce = Crypto.randomUUID();
    const hashed = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, nonce);
    const cred = await AppleAuthentication.signInAsync({
      requestedScopes: [AppleAuthentication.AppleAuthenticationScope.FULL_NAME],
      nonce: hashed,
    });
    if (!cred.identityToken) return { ok: false, cancelled: false };
    const { data, error } = await supabase().auth.signInWithIdToken({ provider: 'apple', token: cred.identityToken, nonce });
    if (error || !data.user) return { ok: false, cancelled: false };
    me = data.user.id;
    return { ok: true, name: cred.fullName?.givenName ?? '' };
  } catch (e) {
    return { ok: false, cancelled: (e as { code?: string }).code === 'ERR_REQUEST_CANCELED' };
  }
}

/** Signs out on this phone at once (sync stops before the network answers; nothing comes back down). */
export async function signOut(): Promise<void> {
  me = null;
  await supabase().auth.signOut({ scope: 'local' });
}

function check<T>(r: { data: T; error: unknown }): T {
  if (r.error) throw r.error;
  return r.data;
}

export const remote: Remote = {
  me: () => me,
  async pull(cursor) {
    // pull_whole: every Space you're in, your own too (pull leaves those out, for builds from before them).
    return check(await supabase().rpc('pull_whole', { since: cursor })) as Pulled;
  },
  async upsert(table, rows: Row[]) {
    check(await supabase().from(table).upsert(rows, { onConflict: 'space_id,id' }));
  },
  async patch(table, spaceId, id, fields) {
    // Only a live row: a change for one deleted meanwhile comes back as 0, and the engine sends the row whole.
    return (check(await supabase().from(table).update(fields).eq('space_id', spaceId).eq('id', id).is('deleted_at', null).select('id')) as unknown[]).length;
  },
  async tombstone(table, spaceId, ids) {
    check(await supabase().from(table).update({ deleted_at: new Date().toISOString() }).eq('space_id', spaceId).in('id', ids));
  },
  async createSpace(fields) {
    return (check(await supabase().from('spaces').insert(fields).select('id').single()) as { id: string }).id;
  },
  async updateSpace(id, fields) {
    check(await supabase().from('spaces').update(fields).eq('id', id));
  },
  async sharePersonal(id) {
    check(await supabase().rpc('share_personal', { sid: id }));
  },
  async deleteSpace(id) {
    check(await supabase().from('spaces').delete().eq('id', id));
  },
  async removeOthers(spaceId) {
    if (!me) throw new Error('not signed in');
    // Row-level security lets the owner delete others' member rows; their placements there go with them (a trigger).
    check(await supabase().from('members').delete().eq('space_id', spaceId).neq('user_id', me));
  },
  async place(rows) {
    // Owner is the signed-in person (the column's default); an existing one comes back from a tombstone.
    check(await supabase().from('placements').upsert(rows.map((r) => ({ ...r, deleted_at: null })), { onConflict: 'owner_id,space_id,folder_id' }));
  },
  async unplace(spaceIds, folderIds) {
    check(await supabase().from('placements').update({ deleted_at: new Date().toISOString() }).in('space_id', spaceIds).in('folder_id', folderIds));
  },
  async disableWhole() {
    check(await supabase().rpc('disable_whole'));
  },
  async invite(spaceId) {
    return (check(await supabase().from('invites').insert({ space_id: spaceId }).select('code').single()) as { code: string }).code;
  },
  async join(code, name) {
    return check(await supabase().rpc('join_space', { invite_code: code, name })) as string;
  },
  async leave(spaceId) {
    if (!me) return;
    check(await supabase().from('members').delete().eq('space_id', spaceId).eq('user_id', me));
  },
};
