/** 148차(ADR 0057 단계 2): 별관 앱 로그인 공유(OIDC) — 앱 등록 권한, 돌아갈 주소, 코드 한 번만·PKCE·비밀값, 소속, 서명 확인 */
import crypto from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { lookupIds, resetTestDb, TEST_URL } from './helpers';

process.env.DATABASE_URL = TEST_URL;
process.env.SESSION_SECRET = 'annex-oidc-test-secret-0123456789abcdef';
process.env.ANNEX_OIDC_ISSUER = 'https://platform.example.test';
const { asUser, asVisitor, getPool } = await import('@/lib/db');
const ax = await import('@/lib/annex-oidc');
const pp = await import('@/lib/people');
const tokenRoute = await import('@/app/api/annex/oauth/token/route');
const userinfoRoute = await import('@/app/api/annex/oauth/userinfo/route');
const jwksRoute = await import('@/app/api/annex/oauth/jwks/route');
const discoveryRoute = await import('@/app/.well-known/openid-configuration/route');

type S = { schoolId: string; userId: string };
let A: S; let B: S;
let su: pg.Client;
let teacher: string; let student: string; let stranger: string; let studentPerson: string;
let app: { clientId: string; id: string }; let secret: string;
const ISS = 'https://platform.example.test';
const REDIRECT = 'https://club.example.test/auth/callback';

async function user(email: string) {
  const { rows: [u] } = await su.query(`insert into private.app_users(email, display_name) values ($1, $2) returning id`, [email, `이름 ${email.split('@')[0]}`]);
  return u.id as string;
}
const verifier = () => crypto.randomBytes(32).toString('base64url');

async function authorize(userId: string, opts: { redirect?: string; clientId?: string; v?: string; nonce?: string; scope?: string } = {}) {
  const code = crypto.randomBytes(32).toString('base64url');
  const v = opts.v ?? verifier();
  const r = await asUser(userId, async (db) => (await db.query('select * from app.annex_authorize($1, $2, $3, $4, $5, $6)',
    [opts.clientId ?? app.clientId, opts.redirect ?? REDIRECT, ax.sha256hex(code), ax.pkceChallenge(v), opts.nonce ?? 'n-1', opts.scope ?? 'openid profile'])).rows[0]);
  return { ...r, code, v } as { ok: boolean; reason: string | null; code: string; v: string };
}

function tokenReq(form: Record<string, string>, basic?: [string, string]) {
  const headers: Record<string, string> = { 'content-type': 'application/x-www-form-urlencoded' };
  if (basic) headers.authorization = `Basic ${Buffer.from(`${encodeURIComponent(basic[0])}:${encodeURIComponent(basic[1])}`).toString('base64')}`;
  return tokenRoute.POST(new Request(`${ISS}/api/annex/oauth/token`, { method: 'POST', headers, body: new URLSearchParams(form).toString() }));
}
const exchange = (code: string, v: string, extra: Record<string, string> = {}) =>
  tokenReq({ grant_type: 'authorization_code', code, code_verifier: v, redirect_uri: REDIRECT, ...extra }, [app.clientId, secret]);

function decode(jwt: string) {
  return JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString('utf8'));
}

beforeAll(async () => {
  (globalThis as { __schoolPlatformPool?: unknown }).__schoolPlatformPool = undefined;
  await resetTestDb();
  ({ A, B } = await lookupIds());
  su = new pg.Client({ connectionString: TEST_URL });
  await su.connect();
  teacher = await user('annex-teacher@school-a.test');
  student = await user('annex-student@family.test');
  stranger = await user('annex-stranger@family.test');
  await su.query(`insert into public.memberships(user_id, school_id, role) values ($1, $2, 'teacher')`, [teacher, A.schoolId]);
  studentPerson = await asUser(A.userId, (db) => pp.addPerson(db, A.schoolId, { name: '별관 학생' }));
  await su.query(`insert into public.portal_accounts(school_id, kind, person_id, email, user_id, claimed_at, created_by)
                  values ($1, 'student', $2, 'annex-student@family.test', $3, now(), $4)`, [A.schoolId, studentPerson, student, A.userId]);
});
afterAll(async () => { await su.end(); await getPool().end(); });

describe('별관 앱 등록', () => {
  it('학교 관리자만 등록하고, 비밀값은 해시만 남는다. 다른 학교·교사는 못 보고 못 만든다', async () => {
    const r = await asUser(A.userId, (db) => ax.createAnnexApp(db, A.schoolId, { name: '동아리 신청', origin: 'https://Club.example.test', redirectUris: `${REDIRECT}\n${REDIRECT}` }));
    expect(r.app).toMatchObject({ name: '동아리 신청', origin: 'https://club.example.test', redirectUris: [REDIRECT], status: 'active' });
    expect(r.clientSecret).toMatch(/^anxs_[0-9a-f]{64}$/);
    app = r.app; secret = r.clientSecret;
    const { rows: [h] } = await su.query('select client_secret_sha256 from public.annex_apps where id = $1', [app.id]);
    expect(h.client_secret_sha256).toBe(ax.sha256hex(secret));
    expect(await asUser(B.userId, (db) => ax.listAnnexApps(db, A.schoolId))).toEqual([]);
    expect(await asUser(teacher, (db) => ax.listAnnexApps(db, A.schoolId))).toEqual([]);
    await expect(asUser(B.userId, (db) => ax.createAnnexApp(db, A.schoolId, { name: 'x', origin: 'https://x.example.test', redirectUris: ['https://x.example.test/cb'] })))
      .rejects.toMatchObject({ code: '42501' });
    await expect(asUser(teacher, (db) => ax.createAnnexApp(db, A.schoolId, { name: 'x', origin: 'https://x.example.test', redirectUris: ['https://x.example.test/cb'] })))
      .rejects.toMatchObject({ code: '42501' });
    // 사람 역할은 비밀값 해시 칸을 읽지 못한다
    await expect(asUser(A.userId, (db) => db.query('select client_secret_sha256 from public.annex_apps'))).rejects.toMatchObject({ code: '42501' });
  });

  it('돌아갈 주소는 앱 주소 아래만, http 는 localhost 만. DB도 같은 규칙을 지킨다', async () => {
    const mk = (origin: string, redirectUris: unknown) => asUser(A.userId, (db) => ax.createAnnexApp(db, A.schoolId, { name: 'x', origin, redirectUris }));
    await expect(mk('http://club.example.test', ['http://club.example.test/cb'])).rejects.toThrow();
    await expect(mk('https://club.example.test', ['https://evil.example.test/cb'])).rejects.toThrow();
    await expect(mk('https://club.example.test', ['https://club.example.test/cb#x'])).rejects.toThrow();
    await expect(mk('https://club.example.test', [])).rejects.toThrow();
    expect((await mk('http://localhost:3001', ['http://localhost:3001/cb'])).app.origin).toBe('http://localhost:3001');
    await expect(asUser(A.userId, (db) => db.query(`update public.annex_apps set redirect_uris = '{https://evil.example.test/cb}' where id = $1`, [app.id])))
      .rejects.toThrow('돌아갈 주소');
    await expect(su.query(`update public.annex_apps set origin = 'https://evil.example.test' where id = $1`, [app.id])).rejects.toThrow('바꿀 수 없');
    await expect(su.query(`delete from public.annex_apps where id = $1`, [app.id])).rejects.toThrow('지울 수 없');
  });
});

describe('로그인 공유', () => {
  it('구성원: 코드 → 신분 토큰(서명 확인), 학교·역할·이름. 메일은 없다', async () => {
    const a = await authorize(A.userId, { nonce: 'nonce-abc' });
    expect(a.ok).toBe(true);
    const res = await exchange(a.code, a.v);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const body = await res.json();
    const claims = decode(body.id_token);
    expect(claims).toMatchObject({ iss: ISS, aud: app.clientId, sub: A.userId, school_id: A.schoolId, school_role: 'admin', nonce: 'nonce-abc' });
    expect(claims.exp - claims.iat).toBe(600);
    expect(JSON.stringify(claims)).not.toMatch(/@/);
    // 공개 키로 서명 확인
    const { keys: [jwk] } = await (await jwksRoute.GET()).json();
    const key = crypto.createPublicKey({ key: jwk, format: 'jwk' });
    const [h, p, s] = body.id_token.split('.');
    expect(crypto.verify('sha256', Buffer.from(`${h}.${p}`), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url'))).toBe(true);
    expect(JSON.parse(Buffer.from(h, 'base64url').toString())).toMatchObject({ alg: 'ES256', kid: jwk.kid });
    // 접근 토큰으로 신분 읽기, 신분 토큰은 접근 토큰으로 못 쓴다
    const info = await userinfoRoute.GET(new Request(`${ISS}/api/annex/oauth/userinfo`, { headers: { authorization: `Bearer ${body.access_token}` } }));
    expect(await info.json()).toMatchObject({ sub: A.userId, school_id: A.schoolId, school_role: 'admin' });
    const bad = await userinfoRoute.GET(new Request(`${ISS}/api/annex/oauth/userinfo`, { headers: { authorization: `Bearer ${body.id_token}` } }));
    expect(bad.status).toBe(401);
  });

  it('열람 계정 학생: school_role student + person id. 범위에 profile 이 없으면 이름도 없다', async () => {
    const a = await authorize(student, { scope: 'openid' });
    expect(a.ok).toBe(true);
    const claims = decode((await (await exchange(a.code, a.v)).json()).id_token);
    expect(claims).toMatchObject({ sub: student, school_id: A.schoolId, school_role: 'student', person_id: studentPerson });
    expect(claims.name).toBeUndefined();
  });

  it('끝낸 열람 계정은 끝낸 날부터 거부(코드를 받은 뒤 끝내도 교환 거부), 보호 관계 없는 보호자도 거부', async () => {
    const ended = await user('annex-ended@family.test');
    const person = await asUser(A.userId, (db) => pp.addPerson(db, A.schoolId, { name: '별관 끝난 학생' }));
    const { rows: [acc] } = await su.query(`insert into public.portal_accounts(school_id, kind, person_id, email, user_id, claimed_at, created_by)
      values ($1, 'student', $2, 'annex-ended@family.test', $3, now(), $4) returning id`, [A.schoolId, person, ended, A.userId]);
    const a = await authorize(ended);
    expect(a.ok).toBe(true);
    await su.query(`update public.portal_accounts set ends_on = current_date where id = $1`, [acc.id]);
    expect((await exchange(a.code, a.v)).status).toBe(400);
    expect(await authorize(ended)).toMatchObject({ ok: false, reason: 'member' });
    const guard = await user('annex-guardian@family.test');
    const gp = await asUser(A.userId, (db) => pp.addPerson(db, A.schoolId, { name: '별관 보호자' }));
    await su.query(`insert into public.portal_accounts(school_id, kind, person_id, email, user_id, claimed_at, created_by)
      values ($1, 'guardian', $2, 'annex-guardian@family.test', $3, now(), $4)`, [A.schoolId, gp, guard, A.userId]);
    expect(await authorize(guard)).toMatchObject({ ok: false, reason: 'member' });
  });

  it('그 학교 사람이 아니면 거부: 다른 학교 관리자, 소속 없는 사람', async () => {
    expect(await authorize(B.userId)).toMatchObject({ ok: false, reason: 'member' });
    expect(await authorize(stranger)).toMatchObject({ ok: false, reason: 'member' });
  });

  it('등록하지 않은 돌아갈 주소·모르는 앱은 거부', async () => {
    expect(await authorize(A.userId, { redirect: 'https://club.example.test/other' })).toMatchObject({ ok: false, reason: 'redirect' });
    expect(await authorize(A.userId, { clientId: 'anx_000000000000000000000000' })).toMatchObject({ ok: false, reason: 'client' });
  });

  it('코드는 한 번만, 검증값·돌아갈 주소·비밀값이 맞아야 한다', async () => {
    const a = await authorize(A.userId);
    expect((await exchange(a.code, verifier())).status).toBe(400); // 검증값 틀림 → 코드도 버려진다
    expect((await exchange(a.code, a.v)).status).toBe(400);
    const b = await authorize(A.userId);
    expect((await exchange(b.code, b.v, { redirect_uri: 'https://club.example.test/other' })).status).toBe(400);
    const c = await authorize(A.userId);
    const wrong = await tokenReq({ grant_type: 'authorization_code', code: c.code, code_verifier: c.v, redirect_uri: REDIRECT }, [app.clientId, `anxs_${'0'.repeat(64)}`]);
    expect(wrong.status).toBe(401);
    expect((await exchange(c.code, c.v)).status).toBe(200);
    expect((await exchange(c.code, c.v)).status).toBe(400);
    // 기한 지난 코드
    const d = await authorize(A.userId);
    await su.query(`update private.annex_auth_codes set expires_at = now() - interval '1 second' where code_sha256 = $1`, [ax.sha256hex(d.code)]);
    expect((await exchange(d.code, d.v)).status).toBe(400);
  });

  it('코드를 받은 뒤 앱을 보관하면 교환도 거부된다. 표는 사람·방문자에게 닫혀 있다', async () => {
    const a = await authorize(A.userId);
    await asUser(A.userId, (db) => ax.updateAnnexApp(db, A.schoolId, app.id, { archive: true }));
    expect((await exchange(a.code, a.v)).status).toBe(401);
    expect(await authorize(A.userId)).toMatchObject({ ok: false, reason: 'client' });
    await expect(asUser(A.userId, (db) => ax.updateAnnexApp(db, A.schoolId, app.id, { name: '다시' }))).rejects.toThrow();
    await expect(asUser(A.userId, (db) => db.query('select * from private.annex_auth_codes'))).rejects.toMatchObject({ code: '42501' });
    await expect(asVisitor((db) => db.query('select id from public.annex_apps'))).rejects.toMatchObject({ code: '42501' });
  });

  it('안내 문서: 코드 흐름·S256·ES256만', async () => {
    const d = await (await discoveryRoute.GET(new Request(`${ISS}/.well-known/openid-configuration`))).json();
    expect(d).toMatchObject({ issuer: ISS, response_types_supported: ['code'], code_challenge_methods_supported: ['S256'], id_token_signing_alg_values_supported: ['ES256'] });
    expect(d.jwks_uri).toBe(`${ISS}/api/annex/oauth/jwks`);
  });
});

describe('발급자 주소', () => {
  it('150차: 화면용 issuerForOrigin 도 같은 규칙(설정값 우선, 없으면 지금 주소)', () => {
    expect(ax.issuerForOrigin('http://localhost:3000')).toBe(ISS);
    const saved = process.env.ANNEX_OIDC_ISSUER;
    delete process.env.ANNEX_OIDC_ISSUER;
    try { expect(ax.issuerForOrigin('https://preview.example.test')).toBe('https://preview.example.test'); }
    finally { process.env.ANNEX_OIDC_ISSUER = saved; }
  });
});

describe('서명 키', () => {
  it('같은 비밀값이면 같은 키, 다르면 다른 키. 남의 키로 서명한 토큰은 거부', () => {
    const k1 = ax.deriveSigningKey('a'.repeat(40));
    expect(ax.deriveSigningKey('a'.repeat(40)).kid).toBe(k1.kid);
    const k2 = ax.deriveSigningKey('b'.repeat(40));
    expect(k2.kid).not.toBe(k1.kid);
    const now = Math.floor(Date.now() / 1000);
    const t = ax.signJwtWith(k2, { iss: ISS, exp: now + 60 });
    expect(ax.verifyJwtWith(k2, t, ISS)).toMatchObject({ iss: ISS });
    expect(ax.verifyJwtWith(k1, t, ISS)).toBeNull();
    expect(ax.verifyJwtWith(k2, ax.signJwtWith(k2, { iss: ISS, exp: now - 1 }), ISS)).toBeNull();
    expect(ax.verifyJwtWith(k2, t, 'https://other.example.test')).toBeNull();
  });
});
