import { afterEach, beforeEach, expect, it } from 'vitest';
import { createServer, type Server } from 'node:http';
import { scryptSync } from 'node:crypto';
import { createClient, type Client } from '@libsql/client';
import { createAccountHandler } from '../server/account';
import { pushChanges, pullChanges } from '../server/accountDatabase';
import { syncId, type SyncChange } from '../src/lib/syncTypes';

// Registration is closed by default (owner-only accounts, 2026-11-16);
// the suite enables it so the login/sync/recover tests can seed users.
process.env.ALLOW_ACCOUNT_REGISTRATION = '1';

let client: Client; let server: Server; let origin: string;
beforeEach(async () => {
  client = createClient({ url: 'file::memory:' });
  server = createServer(createAccountHandler(client));
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
afterEach(async () => { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); client.close(); });
async function call(action: string, input?: unknown, cookie = '', id?: string, externalOrigin?: string) {
  const response = await fetch(origin + '/api/account?action=' + action, { method: input === undefined ? 'GET' : 'POST', headers: {
    'X-Mihon-Request': '1', 'X-Mihon-Sync-Version': '2', 'Content-Type': 'application/json', Origin: externalOrigin ?? origin, Cookie: cookie, ...(id ? { 'X-Mihon-Account': id } : {}),
  }, ...(input !== undefined ? { body: JSON.stringify(input) } : {}) });
  return { status: response.status, data: await response.json(), cookie: response.headers.get('set-cookie')?.split(';')[0] ?? '', cookieHeader: response.headers.get('set-cookie') ?? '' };
}
const register = (email = 'reader@example.com') => call('register', { email, password: 'correct horse battery staple' });
const library = (clock = 100, deleted = false): SyncChange => ({ id: syncId('library', 'mangadex::hero'), store: 'library', key: 'mangadex::hero', clock, deviceId: 'device-a', deleted, data: deleted ? null : { key: 'mangadex::hero', category: 'Reading', categories: ['Reading'], addedAt: 10 } });

it('deduplicates guest visits and restricts aggregate stats to the sole owner', async () => {
  const owner = await register();
  const previous = process.env.STATS_OWNER_LOGIN;
  delete process.env.STATS_OWNER_LOGIN;
  try {
    expect((await call('stats', undefined, owner.cookie)).status).toBe(403);
    delete process.env.ALLOW_ACCOUNT_REGISTRATION;
    expect((await call('stats')).status).toBe(403);
    const totals = { goal: 25000, raised: 1299 };
    expect((await call('status')).data.donations).toEqual({ goal: 20000, raised: 0 });
    expect((await call('donations', totals)).status).toBe(403);
    expect((await call('donations', { ...totals, goal: 0 }, owner.cookie, owner.data.user.id)).status).toBe(400);
    expect((await call('donations', totals, owner.cookie, owner.data.user.id)).status).toBe(200);
    expect((await call('status')).data.donations).toEqual(totals);
    expect((await call('status', undefined, owner.cookie)).data.user.canViewStats).toBe(true);
    expect((await call('visit', { browser: 'invalid', standalone: false })).status).toBe(400);
    const visit = { browser: 'a'.repeat(32), standalone: true };
    expect((await call('visit', visit)).status).toBe(200);
    await call('visit', { ...visit, standalone: false });
    await client.execute("INSERT INTO mihon_usage VALUES ('old',date('now','-40 days'),date('now','-8 days'),NULL)");
    const stats = await call('stats', undefined, owner.cookie);
    expect(stats.data).toMatchObject({ total: 2, today: 1, week: 1, month: 2, standalone: 1, newWeek: 1, accounts: 1 });
    process.env.ALLOW_ACCOUNT_REGISTRATION = '1';
    const other = await register('other@example.com');
    delete process.env.ALLOW_ACCOUNT_REGISTRATION;
    expect((await call('stats', undefined, other.cookie)).status).toBe(403);
    process.env.STATS_OWNER_LOGIN = owner.data.user.email;
    const login = await call('login', { email: owner.data.user.email, password: 'correct horse battery staple' });
    expect(login.data.user.canViewStats).toBe(true);
    expect(login.data.donations).toEqual(totals);
    expect((await call('status', undefined, login.cookie)).data.user.canViewStats).toBe(true);
    expect((await call('status', undefined, other.cookie)).data.user.canViewStats).toBe(false);
    expect((await call('donations', totals, other.cookie, other.data.user.id)).status).toBe(403);
    expect((await call('stats', undefined, owner.cookie)).status).toBe(200);
    expect((await call('stats', undefined, other.cookie)).status).toBe(403);
  } finally {
    process.env.ALLOW_ACCOUNT_REGISTRATION = '1';
    if (previous === undefined) delete process.env.STATS_OWNER_LOGIN;
    else process.env.STATS_OWNER_LOGIN = previous;
  }
});

it('rejects registration while account creation is closed', async () => {
  const previous = process.env.ALLOW_ACCOUNT_REGISTRATION;
  delete process.env.ALLOW_ACCOUNT_REGISTRATION;
  try {
    const blocked = await register();
    expect(blocked.status).toBe(403); expect(blocked.data.error).toBe('Account creation is disabled.');
    expect((await client.execute('SELECT COUNT(*) AS n FROM mihon_users')).rows[0]!.n).toBe(0);
  } finally { if (previous === undefined) delete process.env.ALLOW_ACCOUNT_REGISTRATION; else process.env.ALLOW_ACCOUNT_REGISTRATION = previous; }
});
it('creates hashed-password accounts, uses an HttpOnly session, and revokes it on sign-out', async () => {
  const created = await register(); expect(created.status).toBe(200); expect(created.cookieHeader).toContain('HttpOnly'); expect(created.cookieHeader).toContain('SameSite=Lax');
  const rows = (await client.execute('SELECT * FROM mihon_users')).rows;
  expect(rows[0]?.password_hash).toMatch(/^\$argon2id\$v=19\$m=65536,t=3,p=1\$/);
  expect(rows[0]?.password_hash).not.toContain('correct horse'); expect(rows[0]?.recovery_hash).not.toBe(created.data.recoveryCode);
  expect((await call('status', undefined, created.cookie)).data.user.email).toBe('reader@example.com');
  expect((await call('login', { email: 'reader@example.com', password: 'wrong password' })).status).toBe(401);
  expect((await call('login', { email: 'READER@example.com', password: 'correct horse battery staple' })).status).toBe(200);
  expect((await call('logout', {}, created.cookie, created.data.user.id)).status).toBe(200);
  expect((await call('status', undefined, created.cookie)).data.user).toBeNull();
});
it('uses unique Argon2id salts and upgrades existing scrypt accounts only after a valid login', async () => {
  const a = await register('a@example.com'); const b = await register('b@example.com');
  const rows = (await client.execute('SELECT password_hash FROM mihon_users ORDER BY email')).rows;
  expect(rows[0]!.password_hash).not.toBe(rows[1]!.password_hash);
  const salt = '0123456789abcdef0123456789abcdef';
  const legacy = salt + ':' + scryptSync('correct horse battery staple', salt, 64).toString('hex');
  await client.execute({ sql: 'UPDATE mihon_users SET password_hash=? WHERE id=?', args: [legacy, a.data.user.id] });
  expect((await call('login', { email: 'a@example.com', password: 'wrong password' })).status).toBe(401);
  expect((await client.execute({ sql: 'SELECT password_hash FROM mihon_users WHERE id=?', args: [a.data.user.id] })).rows[0]!.password_hash).toBe(legacy);
  expect((await call('login', { email: 'a@example.com', password: 'correct horse battery staple' })).status).toBe(200);
  expect((await client.execute({ sql: 'SELECT password_hash FROM mihon_users WHERE id=?', args: [a.data.user.id] })).rows[0]!.password_hash).toMatch(/^\$argon2id\$/);
  expect((await call('status', undefined, b.cookie)).data.user.id).toBe(b.data.user.id);
});
it('supports usernames and keeps sessions valid until explicit revocation', async () => {
  const created = await call('register', { username: 'reader_fixture', password: 'fixture01' });
  expect(created.status).toBe(200); expect(created.data.hasSyncedData).toBe(false);
  expect(created.cookieHeader).toContain('Max-Age=34560000');
  await client.execute('UPDATE mihon_sessions SET expires_at=1');
  const resumed = await call('status', undefined, created.cookie);
  expect(resumed.data.user.email).toBe('reader_fixture'); expect(resumed.cookie).toBe(created.cookie);
  expect((await call('login', { username: 'READER_FIXTURE', password: 'fixture01' })).status).toBe(200);
  expect((await call('status', undefined, created.cookie)).data.user).not.toBeNull();
  await call('logout', {}, created.cookie, created.data.user.id);
  expect((await call('status', undefined, created.cookie)).data.user).toBeNull();
});
it('syncs arrangement to supported clients while older clients can still read their library', async () => {
  const created = await register(); const id = created.data.user.id;
  const preferences: SyncChange = { id: syncId('libraryPreferences', 'arrangement'), store: 'libraryPreferences', key: 'arrangement', clock: 101,
    deviceId: 'device-a', deleted: false, data: { key: 'arrangement', librarySort: 'title', librarySortDirection: 'ascending', libraryView: 'list', libraryRandomSeed: 10 } };
  expect((await call('push', { changes: [library(), preferences] }, created.cookie, id)).status).toBe(200);
  expect((await call('pull&cursor=0', undefined, created.cookie, id)).data.changes).toHaveLength(2);
  const old = await pullChanges(client, id, 0, false);
  expect(old.changes).toHaveLength(1); expect(old.changes[0]!.store).toBe('library');
  expect((await pullChanges(client, id, old.cursor, false)).hasMore).toBe(false);
  expect((await call('login', { email: 'reader@example.com', password: 'correct horse battery staple' })).data.hasSyncedData).toBe(true);
});
it('rejects cross-origin writes, invalid data, cross-account headers and unauthenticated sync', async () => {
  const created = await register();
  expect((await call('push', { changes: [library()] }, created.cookie, created.data.user.id, 'https://other.example')).status).toBe(403);
  expect((await call('push', { changes: [{ ...library(), store: 'users' }] }, created.cookie, created.data.user.id)).status).toBe(400);
  expect((await call('push', { changes: [library()] }, created.cookie, 'another-user')).status).toBe(409);
  expect((await call('pull&cursor=0')).status).toBe(401);
});
it('keeps users isolated and prevents stale devices from resurrecting removed titles', async () => {
  const a = await register('a@example.com'); const b = await register('b@example.com');
  await call('push', { changes: [library()] }, a.cookie, a.data.user.id);
  expect((await call('pull&cursor=0', undefined, b.cookie, b.data.user.id)).data.changes).toEqual([]);
  const first = (await call('pull&cursor=0', undefined, a.cookie, a.data.user.id)).data;
  expect(first.changes).toHaveLength(1);
  await call('push', { changes: [library(200, true), library(150)] }, a.cookie, a.data.user.id);
  const second = (await call('pull&cursor=' + first.cursor, undefined, a.cookie, a.data.user.id)).data;
  expect(second.changes).toHaveLength(1); expect(second.changes[0].deleted).toBe(true);
});
it('paginates a large library without skipping records and resolves equal clocks deterministically', async () => {
  const a = await register(); const id = a.data.user.id;
  const changes = Array.from({ length: 5005 }, (_, i) => ({ ...library(i), key: 'mangadex::hero-' + i, id: syncId('library', 'mangadex::hero-' + i), data: { key: 'mangadex::hero-' + i, category: 'Default', addedAt: 0 } }));
  await pushChanges(client, id, changes);
  const one = await pullChanges(client, id, 0); expect(one.changes).toHaveLength(5000); expect(one.hasMore).toBe(true);
  const two = await pullChanges(client, id, one.cursor); expect(two.changes).toHaveLength(5); expect(two.hasMore).toBe(false);
  await pushChanges(client, id, [{ ...library(5000), deviceId: 'device-z' }, { ...library(5000, true), deviceId: 'device-a' }]);
  expect((await pullChanges(client, id, two.cursor)).changes[0]?.deleted).toBe(false);
});
it('recovers an account with its one-time code, rotates the code, and revokes older sessions', async () => {
  const created = await register();
  const recovered = await call('recover', { email: 'reader@example.com', password: 'my replacement password', recoveryCode: created.data.recoveryCode });
  expect(recovered.status).toBe(200); expect(recovered.data.recoveryCode).not.toBe(created.data.recoveryCode);
  expect((await client.execute('SELECT password_hash FROM mihon_users')).rows[0]!.password_hash).toMatch(/^\$argon2id\$/);
  expect((await call('status', undefined, created.cookie)).data.user).toBeNull();
  expect((await call('recover', { email: 'reader@example.com', password: 'yet another password', recoveryCode: created.data.recoveryCode })).status).toBe(401);
  expect((await call('login', { email: 'reader@example.com', password: 'my replacement password' })).status).toBe(200);
});
it('bounds pull pages by bytes and keeps every large record available on the next page', async () => {
  const created = await register(); const id = created.data.user.id;
  const changes = Array.from({ length: 48 }, (_, i): SyncChange => {
    const key = 'mangadex::large-' + i;
    return { ...library(i), store: 'manga', key, id: syncId('manga', key), data: { key, manga: {
      id: 'large-' + i, sourceId: 'mangadex', title: 'Large record', coverUrl: '', genres: [], description: 'x'.repeat(100000),
    } } };
  });
  await pushChanges(client, id, changes);
  const one = await pullChanges(client, id, 0);
  expect(one.changes.length).toBeGreaterThan(0); expect(one.changes.length).toBeLessThan(changes.length);
  expect(Buffer.byteLength(JSON.stringify(one))).toBeLessThan(3800000); expect(one.hasMore).toBe(true);
  const two = await pullChanges(client, id, one.cursor);
  expect(two.hasMore).toBe(false);
  expect(new Set([...one.changes, ...two.changes].map(change => change.id)).size).toBe(changes.length);
});
