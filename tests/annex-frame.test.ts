/** 151차(ADR 0057 단계 4): 홈페이지 '학교 앱' 블록 — 저장 검사(앱 번호·경로·높이), 플랫폼 주소의 등록·보관·학교 확인, 경로가 앱 주소를 벗어나지 않음 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { lookupIds, resetTestDb, TEST_URL } from './helpers';

process.env.DATABASE_URL = TEST_URL;
const { asUser, getPool } = await import('@/lib/db');
const ax = await import('@/lib/annex-oidc');
const site = await import('@/lib/site');
const frame = await import('@/app/api/annex/frame/[slug]/[clientId]/route');

type S = { schoolId: string; userId: string };
let A: S; let B: S;
let appA: string; let appAId: string; let appB: string;
const SLUG = 'school-a-annex';
const open = (slug: string, client: string, path?: string) => frame.GET(
  new Request(`http://localhost/api/annex/frame/${slug}/${client}${path !== undefined ? `?path=${encodeURIComponent(path)}` : ''}`),
  { params: Promise.resolve({ slug, clientId: client }) });

beforeAll(async () => {
  (globalThis as { __schoolPlatformPool?: unknown }).__schoolPlatformPool = undefined;
  await resetTestDb();
  ({ A, B } = await lookupIds());
  await asUser(A.userId, (db) => db.query(`select app.set_license($1, 5, array['intake','records','homepage'])`, [A.schoolId]));
  await asUser(A.userId, (db) => site.saveSettings(db, A.schoolId, { public_slug: SLUG, langs: ['ko'], default_lang: 'ko', site_title: { ko: '예시' }, is_open: true }));
  const a = await asUser(A.userId, (db) => ax.createAnnexApp(db, A.schoolId, { name: '동아리', origin: 'https://club.example.test', redirectUris: ['https://club.example.test/cb'] }));
  appA = a.app.clientId; appAId = a.app.id;
  appB = (await asUser(B.userId, (db) => ax.createAnnexApp(db, B.schoolId, { name: 'B', origin: 'https://b.example.test', redirectUris: ['https://b.example.test/cb'] }))).app.clientId;
});
afterAll(async () => { await getPool().end(); });

describe('블록 저장 검사', () => {
  it('앱 번호 형식·경로·높이', () => {
    const v = (b: Record<string, unknown>) => site.validateContent({ title: { ko: '쪽' }, blocks: [{ type: 'app', ...b }] }).blocks[0];
    expect(v({ app: appA, path: '/apply', size: 'l' })).toMatchObject({ type: 'app', app: appA, path: '/apply', size: 'l' });
    expect(v({ app: appA })).toMatchObject({ size: 'm', path: undefined });
    expect(v({ app: '' })).toMatchObject({ app: '' }); // 아직 고르지 않음(그리지 않음)
    expect(() => v({ app: 'https://evil.example.test' })).toThrow('학교 앱');
    for (const path of ['//evil.example.test/x', 'apply', '/a b', '/\\evil']) expect(() => v({ app: appA, path })).toThrow('경로');
  });
});

describe('저장 때 확인(Codex 검토)', () => {
  const page = (app: string) => ({ title: { ko: '앱 쪽' }, blocks: [{ type: 'app', app }] });
  it('이 학교의 사용 중 앱만 저장된다. 다른 학교 앱·없는 앱은 거부, 빈 값은 통과', async () => {
    await expect(asUser(A.userId, (db) => site.createEntry(db, A.schoolId, { kind: 'page', key: 'app-b', content: page(appB) }))).rejects.toThrow('등록돼 있지 않거나');
    await expect(asUser(A.userId, (db) => site.createEntry(db, A.schoolId, { kind: 'page', key: 'app-x', content: page('anx_000000000000000000000000') }))).rejects.toThrow('등록돼 있지 않거나');
    expect((await asUser(A.userId, (db) => site.createEntry(db, A.schoolId, { kind: 'page', key: 'app-a', content: page(appA) }))).id).toBeTruthy();
    expect((await asUser(A.userId, (db) => site.createEntry(db, A.schoolId, { kind: 'page', key: 'app-empty', content: page('') }))).id).toBeTruthy();
  });
  it('확인 함수: 다른 학교 id 로는 물을 수 없고, 맞지 않는 토큰도 거부', async () => {
    await expect(asUser(B.userId, (db) => db.query('select app.annex_unknown_apps($1, null, $2)', [A.schoolId, [appA]]))).rejects.toMatchObject({ code: '42501' });
    await expect(asUser(A.userId, (db) => db.query('select app.annex_unknown_apps(null, $1, $2)', [`agt_${'0'.repeat(64)}`, [appA]]))).rejects.toMatchObject({ code: '42501' });
  });
});

describe('플랫폼 주소(/api/annex/frame)', () => {
  it('그 학교의 사용 중 앱이면 등록 주소 + 경로로 넘긴다', async () => {
    const r = await open(SLUG, appA, '/apply?club=robot');
    expect(r.status).toBe(302);
    expect(r.headers.get('location')).toBe('https://club.example.test/apply?club=robot');
    expect((await open(SLUG, appA)).headers.get('location')).toBe('https://club.example.test/');
  });

  it('다른 학교 앱·모르는 앱·주소를 벗어나는 경로·닫힌 학교 주소는 넘기지 않는다', async () => {
    expect((await open(SLUG, appB)).status).toBe(404);
    expect((await open(SLUG, 'anx_000000000000000000000000')).status).toBe(404);
    expect((await open(SLUG, appA, '//evil.example.test/x')).status).toBe(404);
    expect((await open(SLUG, appA, 'https://evil.example.test/')).status).toBe(404);
    expect((await open('no-such-school', appA)).status).toBe(404);
  });

  it('앱을 보관하면 끼운 블록도 바로 막힌다', async () => {
    await asUser(A.userId, (db) => ax.updateAnnexApp(db, A.schoolId, appAId, { archive: true }));
    const r = await open(SLUG, appA);
    expect(r.status).toBe(404);
    expect(await r.text()).toContain('쓸 수 없습니다');
  });
});
