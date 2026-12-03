/**
 * 159차 (결정 카드 #35, 추천안 A): 작업 토큰 공개에도 사진 공개 허가 확인.
 * - 토큰이 올린 새 사진이 든 판은 토큰으로 공개되지 않는다(공개 권한·자동 공개 모두). 자동 공개는 저장을 되돌리지 않고 시안으로 남긴다.
 * - 학교 관리자가 공개 창에서 그 사진을 한 번 확인하면(photo_consent_assets), 그 뒤로는 토큰이 그 사진이 든 판을 공개할 수 있다.
 * - 사진이 없는 판, PDF만 있는 판은 지금처럼 토큰으로 공개된다. 다른 학교의 확인 기록은 쓰지 않는다.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { lookupIds, resetTestDb, TEST_URL } from './helpers';

process.env.DATABASE_URL = TEST_URL;
const { asUser, asAgent, getPool } = await import('@/lib/db');
const site = await import('@/lib/site');
const agent = await import('@/lib/agent');

let A: { schoolId: string; userId: string };
let B: { schoolId: string; userId: string };
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082', 'hex');
const PNG2 = Buffer.concat([PNG, Buffer.from([0])]); // 다른 해시(같은 그림이면 이미 있는 것을 돌려주므로)
async function sql(q: string, params: unknown[] = []) {
  const c = new pg.Client({ connectionString: TEST_URL });
  await c.connect();
  try { return (await c.query(q, params)).rows; } finally { await c.end(); }
}
const issue = (u: string, s: string, input: Record<string, unknown>) => asUser(u, (db) => agent.createAgentToken(db, s, input)).then((r) => r.token);
const as = <T,>(fn: Parameters<typeof asAgent<T>>[0]) => asAgent(fn);
const withPhoto = (t: string, asset: string) => ({ title: { ko: t }, blocks: [{ type: 'story_page', asset, text: { ko: `${t} 첫 쪽` } }] });
const textOnly = (t: string) => ({ title: { ko: t }, blocks: [{ type: 'story_page', text: { ko: `${t} 글만` } }] });

let tok: string;
let auto: string;
let photo: string;

beforeAll(async () => {
  (globalThis as { __schoolPlatformPool?: unknown }).__schoolPlatformPool = undefined;
  await resetTestDb();
  ({ A, B } = await lookupIds());
  for (const X of [A, B]) {
    await asUser(X.userId, (db) => db.query(`select app.set_license($1, 5, array['intake','records','homepage','stories'])`, [X.schoolId]));
    await asUser(X.userId, (db) => site.saveSettings(db, X.schoolId, { public_slug: X === A ? 'consent-agent-a' : 'consent-agent-b', langs: ['ko'], default_lang: 'ko', is_open: true }));
  }
  tok = await issue(A.userId, A.schoolId, { kinds: ['story'], perms: ['read', 'upload', 'create', 'edit', 'publish'], days: 7 });
  auto = await issue(A.userId, A.schoolId, { kinds: ['story'], perms: ['read', 'upload', 'create', 'edit', 'publish', 'autopublish'], days: 7 });
  photo = (await as((db) => agent.agentUpload(db, tok, { name: 'new-photo.png', type: 'image/png', bytes: PNG })) as { id: string }).id;
});
afterAll(async () => { await getPool().end(); });

describe('토큰 공개 + 사진 공개 허가 확인', () => {
  it('사람이 확인하지 않은 사진이 든 판은 토큰으로 공개되지 않는다', async () => {
    await as((db) => agent.agentCreateEntry(db, tok, 'story', { key: 'photo-story', content: withPhoto('사진 동화', photo) }));
    await expect(as((db) => agent.agentPublish(db, tok, 'story', 'photo-story', {}))).rejects.toThrow('공개 허가를 확인하지 않은 사진이 1장');
    expect(await site.publicEntry('consent-agent-a', 'story', 'photo-story')).toBeNull();
  });

  it('자동 공개 토큰은 저장은 하고 공개는 하지 않는다(시안으로 남김, 이유를 돌려줌)', async () => {
    const c = await as((db) => agent.agentCreateEntry(db, auto, 'story', { key: 'auto-photo', content: withPhoto('자동 사진 동화', photo) }));
    expect(c).toMatchObject({ version: 1, published: false, auto_published: false, photo_consent_needed: 1 });
    expect(await site.publicEntry('consent-agent-a', 'story', 'auto-photo')).toBeNull();
    expect((await sql(`select count(*)::int as n from public.site_entries where key = 'auto-photo'`))[0].n).toBe(1);
  });

  it('사진 없는 판은 지금처럼 토큰으로 공개된다(자동 공개 포함)', async () => {
    await as((db) => agent.agentCreateEntry(db, tok, 'story', { key: 'text-story', content: textOnly('글 동화') }));
    await as((db) => agent.agentPublish(db, tok, 'story', 'text-story', {}));
    expect((await site.publicEntry('consent-agent-a', 'story', 'text-story'))!.version).toBe(1);
    const c = await as((db) => agent.agentCreateEntry(db, auto, 'story', { key: 'auto-text', content: textOnly('자동 글 동화') }));
    expect(c).toMatchObject({ published: true, auto_published: true });
  });

  it('관리자가 공개 창에서 그 사진을 확인하면, 그 뒤로는 토큰이 그 사진이 든 판을 공개할 수 있다', async () => {
    const e = await asUser(A.userId, (db) => site.listEntries(db, A.schoolId)).then((l) => l.find((x) => x.key === 'photo-story')!);
    await asUser(A.userId, (db) => site.publish(db, A.schoolId, e.id, undefined, { photoConsent: true }));
    const v = await as((db) => agent.agentSaveEntry(db, auto, 'story', 'auto-photo', { content: withPhoto('자동 사진 동화 2판', photo), base_version: 1 }));
    expect(v).toMatchObject({ version: 2, published: true, auto_published: true });
    expect((await site.publicEntry('consent-agent-a', 'story', 'auto-photo'))!.version).toBe(2);
    // 토큰 공개 기록에는 사람 확인 칸이 비어 있다(사람 확인과 구분)
    const [p] = await sql(`select p.photo_consent_at from public.site_publications p join public.site_entries e on e.id = p.entry_id where e.key = 'auto-photo' order by p.id desc limit 1`);
    expect(p.photo_consent_at).toBeNull();
  });

  it('새 사진을 더한 판은 다시 막힌다(확인한 사진만 통과)', async () => {
    const second = (await as((db) => agent.agentUpload(db, tok, { name: 'second.png', type: 'image/png', bytes: PNG2 })) as { id: string }).id;
    const content = { title: { ko: '두 사진' }, blocks: [{ type: 'story_page', asset: photo, text: {} }, { type: 'story_page', asset: second, text: {} }] };
    await expect(as((db) => agent.agentSaveEntry(db, tok, 'story', 'photo-story', { content, base_version: 1 })).then(() =>
      as((db) => agent.agentPublish(db, tok, 'story', 'photo-story', {})))).rejects.toThrow('1장');
  });

  it('다른 학교에서 확인한 사진 기록은 쓰지 않는다(B 토큰은 B 학교 확인만, 양방향)', async () => {
    const tb = await issue(B.userId, B.schoolId, { kinds: ['story'], perms: ['read', 'upload', 'create', 'edit', 'publish'], days: 7 });
    // B 학교 자산은 B 것(같은 바이트라도 학교별로 따로 저장됨) → A의 확인 기록이 있어도 B 사진은 미확인
    const bPhoto = (await as((db) => agent.agentUpload(db, tb, { name: 'b.png', type: 'image/png', bytes: PNG })) as { id: string }).id;
    expect(bPhoto).not.toBe(photo);
    await as((db) => agent.agentCreateEntry(db, tb, 'story', { key: 'b-photo', content: withPhoto('B 사진 동화', bPhoto) }));
    await expect(as((db) => agent.agentPublish(db, tb, 'story', 'b-photo', {}))).rejects.toThrow('공개 허가');
    // A 토큰은 B 항목을 공개할 수 없다(범위 밖)
    await expect(as((db) => agent.agentPublish(db, tok, 'story', 'b-photo', {}))).rejects.toThrow();
  });
});
