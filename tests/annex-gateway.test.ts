/** 149차(ADR 0057 단계 3): 별관 학사 창구 — 명단·수업. 앱 창구 ∩ 그 사람 권한, 앱이 적은 신분은 안 믿음, 토큰 묶음·비밀값·창구 허용, 다른 학교 0건, 민감 칸 없음, 사용 기록 */
import crypto from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { lookupIds, resetTestDb, TEST_URL } from './helpers';

process.env.DATABASE_URL = TEST_URL;
process.env.SESSION_SECRET = 'annex-gateway-test-secret-0123456789abcdef';
process.env.ANNEX_OIDC_ISSUER = 'https://platform.example.test';
const { asUser, getPool } = await import('@/lib/db');
const ax = await import('@/lib/annex-oidc');
const pp = await import('@/lib/people');
const cs = await import('@/lib/courses');
const tokenRoute = await import('@/app/api/annex/oauth/token/route');
const rosterRoute = await import('@/app/api/annex/v1/roster/route');
const coursesRoute = await import('@/app/api/annex/v1/courses/route');

type S = { schoolId: string; userId: string };
let A: S; let B: S;
let su: pg.Client;
let teacher: string; let studentUser: string; let guardianUser: string;
let s1: string; let s2: string; let s3: string; let gp: string; let offering: string; let offeringB: string;
let app: { id: string; clientId: string }; let secret: string;
let appB: { id: string; clientId: string }; let secretB: string;
const ISS = 'https://platform.example.test';
const REDIRECT = 'https://club.example.test/cb';

async function user(email: string) {
  const { rows: [u] } = await su.query(`insert into private.app_users(email, display_name) values ($1, $1) returning id`, [email]);
  return u.id as string;
}

/** 로그인 공유를 끝까지 걸어 접근 토큰을 받는다 */
async function login(userId: string, a = app, sec = secret, redirect = REDIRECT) {
  const code = crypto.randomBytes(32).toString('base64url');
  const v = crypto.randomBytes(32).toString('base64url');
  const r = await asUser(userId, async (db) => (await db.query('select * from app.annex_authorize($1, $2, $3, $4, $5, $6)',
    [a.clientId, redirect, ax.sha256hex(code), ax.pkceChallenge(v), '', 'openid'])).rows[0]);
  expect(r.ok).toBe(true);
  const res = await tokenRoute.POST(new Request(`${ISS}/api/annex/oauth/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', authorization: `Basic ${Buffer.from(`${a.clientId}:${sec}`).toString('base64')}` },
    body: new URLSearchParams({ grant_type: 'authorization_code', code, code_verifier: v, redirect_uri: redirect }).toString(),
  }));
  expect(res.status).toBe(200);
  return (await res.json()).access_token as string;
}

async function call(route: typeof rosterRoute, token: string, sec = secret) {
  const res = await route.GET(new Request(`${ISS}/api/annex/v1/x`, { headers: { authorization: `Bearer ${token}`, 'x-annex-secret': sec } }));
  return { status: res.status, body: await res.json() };
}

beforeAll(async () => {
  (globalThis as { __schoolPlatformPool?: unknown }).__schoolPlatformPool = undefined;
  await resetTestDb();
  ({ A, B } = await lookupIds());
  su = new pg.Client({ connectionString: TEST_URL });
  await su.connect();
  teacher = await user('gw-teacher@school-a.test');
  await su.query(`insert into public.memberships(user_id, school_id, role) values ($1, $2, 'teacher')`, [teacher, A.schoolId]);
  studentUser = await user('gw-student@family.test');
  guardianUser = await user('gw-guardian@family.test');
  const { rows: [rule] } = await su.query(
    `insert into public.school_rules(school_id, topic, version, value, decision, evidence, confirmed_by)
     values ($1, 'period_structure', 1, '{"periods":[{"id":"s1","label":"1학기","assessments":[]}]}', 'accepted', '[]', $2) returning id`,
    [A.schoolId, A.userId]);
  const setup = await asUser(A.userId, async (db) => {
    const level = await pp.addSchoolLevel(db, A.schoolId, { code: 'mid', name: '중등' });
    const y = await pp.addAcademicYear(db, A.schoolId, { label: '2026', startsOn: '2026-03-01', endsOn: '2027-03-01' });
    await pp.createTermsFromRule(db, A.schoolId, y, rule.id);
    const term = (await pp.listTerms(db, A.schoolId, y))[0].id;
    const type = await cs.addCourseType(db, A.schoolId, { code: 'club', name: '동아리' });
    await cs.setCourseTypeRule(db, A.schoolId, type, { trigger: 'term_start', publishable: false, passFailAllowed: false });
    const subj = await cs.addSubject(db, A.schoolId, { code: 'ROBOT', name: '로봇 동아리', levelId: level });
    const off = await cs.createOffering(db, A.schoolId, { termId: term, subjectId: subj, typeId: type, levelId: level, credits: 1 });
    const off2 = await cs.createOffering(db, A.schoolId, { termId: term, subjectId: subj, typeId: type, levelId: level, credits: 1, section: 'B' });
    const a = await pp.addPerson(db, A.schoolId, { name: '창구 학생 가' });
    const b = await pp.addPerson(db, A.schoolId, { name: '창구 학생 나' });
    const c = await pp.addPerson(db, A.schoolId, { name: '창구 학생 다(졸업 아님, 미등록)' });
    const g = await pp.addPerson(db, A.schoolId, { name: '창구 보호자' });
    for (const p of [a, b]) await pp.enroll(db, A.schoolId, { personId: p, levelId: level, startsOn: '2026-03-02' });
    return { a, b, c, g, off, off2 };
  });
  ({ a: s1, b: s2, c: s3, g: gp, off: offering, off2: offeringB } = setup);
  await su.query(`update public.course_offerings set status = 'active' where id = any($1)`, [[offering, offeringB]]);
  for (const p of [s1, s2]) {
    await su.query(`insert into public.offering_enrollments(school_id, offering_id, person_id, status, source, created_by, updated_by)
                    values ($1, $2, $3, 'enrolled', 'staff', $4, $4)`, [A.schoolId, p === s1 ? offering : offeringB, p, A.userId]);
  }
  await su.query(`insert into public.guardian_links(school_id, guardian_person_id, student_person_id, relation_code, legal_guardian, starts_on, created_by)
                  values ($1, $2, $3, 'parent', true, '2026-01-01', $4)`, [A.schoolId, gp, s2, A.userId]);
  await su.query(`insert into public.directory_optouts(school_id, person_id, scope, starts_on, created_by) values ($1, $2, 'all', '2026-01-01', $3)`, [A.schoolId, s2, A.userId]);
  for (const [email, kind, person, uid] of [['gw-student@family.test', 'student', s1, studentUser], ['gw-guardian@family.test', 'guardian', gp, guardianUser]] as const) {
    await su.query(`insert into public.portal_accounts(school_id, kind, person_id, email, user_id, claimed_at, created_by) values ($1, $2, $3, $4, $5, now(), $6)`,
      [A.schoolId, kind, person, email, uid, A.userId]);
  }
  const r = await asUser(A.userId, (db) => ax.createAnnexApp(db, A.schoolId, { name: '동아리 앱', origin: 'https://club.example.test', redirectUris: [REDIRECT], scopes: ['read:roster', 'read:courses'] }));
  app = r.app; secret = r.clientSecret;
  const rb = await asUser(B.userId, (db) => ax.createAnnexApp(db, B.schoolId, { name: 'B 앱', origin: 'https://b.example.test', redirectUris: ['https://b.example.test/cb'] }));
  appB = rb.app; secretB = rb.clientSecret;
});
afterAll(async () => { await su.end(); await getPool().end(); });

describe('명단 창구', () => {
  it('관리자·교사: 지금 재학생 전체(미등록 제외), 공개 거부 표시, 민감 칸 없음', async () => {
    for (const who of [A.userId, teacher]) {
      const { status, body } = await call(rosterRoute, await login(who));
      expect(status).toBe(200);
      const ids = body.items.map((x: { personId: string }) => x.personId).sort();
      expect(ids).toEqual([s1, s2].sort());
      expect(ids).not.toContain(s3);
      expect(body.items.find((x: { personId: string }) => x.personId === s2)).toMatchObject({ relation: 'student', directoryOptout: true, level: { code: 'mid', name: '중등' } });
      expect(Object.keys(body.items[0]).sort()).toEqual(['directoryOptout', 'level', 'name', 'nameLatin', 'personId', 'relation']);
    }
  });

  it('학생은 본인만, 보호자는 법정 보호 자녀만', async () => {
    const st = await call(rosterRoute, await login(studentUser));
    expect(st.body.items).toEqual([expect.objectContaining({ personId: s1, relation: 'self', name: '창구 학생 가' })]);
    const gd = await call(rosterRoute, await login(guardianUser));
    expect(gd.body.items).toEqual([expect.objectContaining({ personId: s2, relation: 'child' })]);
  });

  it('허용하지 않은 창구 403, 비밀값 틀림·없음 401, 남의 앱 토큰 401, 위조 서명 401', async () => {
    const t = await login(A.userId);
    await asUser(A.userId, (db) => ax.updateAnnexApp(db, A.schoolId, app.id, { scopes: ['read:courses'] }));
    expect((await call(rosterRoute, t)).status).toBe(403);
    expect((await call(coursesRoute, t)).status).toBe(200);
    await asUser(A.userId, (db) => ax.updateAnnexApp(db, A.schoolId, app.id, { scopes: ['read:roster', 'read:courses'] }));
    expect((await call(rosterRoute, t, `anxs_${'0'.repeat(64)}`)).status).toBe(401);
    expect((await call(rosterRoute, t, 'nope')).status).toBe(401);
    // B 학교 앱의 비밀값으로 A 앱 토큰을 쓰면 거부(토큰 aud 는 A 앱)
    expect((await call(rosterRoute, t, secretB)).status).toBe(401);
    // 서명은 맞지만 DB 토큰 묶음에 없는 jti(앱이 신분을 지어낸 경우) → 거부
    const claims = JSON.parse(Buffer.from(t.split('.')[1], 'base64url').toString());
    const forged = await ax.signJwt({ ...claims, sub: teacher, jti: crypto.randomBytes(32).toString('base64url') });
    expect((await call(rosterRoute, forged)).status).toBe(401);
    // 다른 키로 서명한 토큰
    const other = ax.signJwtWith(ax.deriveSigningKey('x'.repeat(40)), claims);
    expect((await call(rosterRoute, other)).status).toBe(401);
  });

  it('다른 학교 앱은 A 학교 사람을 0건(로그인부터 막힘), 자기 학교 학생만', async () => {
    await expect(login(A.userId, appB, secretB, 'https://b.example.test/cb')).rejects.toThrow();
    await asUser(B.userId, (db) => ax.updateAnnexApp(db, B.schoolId, appB.id, { scopes: ['read:roster'] }));
    const { body } = await call(rosterRoute, await login(B.userId, appB, secretB, 'https://b.example.test/cb'), secretB);
    expect(body.items.map((x: { personId: string }) => x.personId)).not.toEqual(expect.arrayContaining([s1]));
    expect(body.items.every((x: { personId: string }) => ![s1, s2, s3].includes(x.personId))).toBe(true);
  });

  it('토큰을 받은 뒤 소속이 끝나거나 앱을 보관하면 거부, 기한 지난 토큰 묶음도 거부', async () => {
    const t = await login(studentUser);
    await su.query(`update public.portal_accounts set ends_on = current_date where user_id = $1`, [studentUser]);
    expect((await call(rosterRoute, t)).status).toBe(401);
    const t2 = await login(teacher);
    await su.query(`update private.annex_access_grants set expires_at = now() - interval '1 second' where user_id = $1`, [teacher]);
    expect((await call(rosterRoute, t2)).status).toBe(401);
  });
});

describe('수업 창구', () => {
  it('교사: 진행 중 수업 전체 / 보호자: 자녀 수업만(personId)', async () => {
    const t = await call(coursesRoute, await login(teacher));
    expect(t.body.items.map((x: { offeringId: string }) => x.offeringId).sort()).toEqual([offering, offeringB].sort());
    expect(t.body.items[0]).toMatchObject({ subject: { code: 'ROBOT', name: '로봇 동아리' }, status: 'active', personId: null });
    const g = await call(coursesRoute, await login(guardianUser));
    expect(g.body.items).toEqual([expect.objectContaining({ offeringId: offeringB, personId: s2 })]);
  });
});

describe('152차: 비밀값 다시 만들기', () => {
  it('같은 앱 번호로 비밀값만 바뀌고, 옛 비밀값은 바로 거부, 새 값은 통한다. 직접 해시를 바꾸는 것은 막힌다', async () => {
    const t = await login(teacher);
    expect((await call(rosterRoute, t)).status).toBe(200);
    const r = await asUser(A.userId, (db) => ax.updateAnnexApp(db, A.schoolId, app.id, { rotateSecret: true })) as { app: { clientId: string; secretRotatedAt: string | null }; clientSecret: string };
    expect(r.app.clientId).toBe(app.clientId);
    expect(r.app.secretRotatedAt).toBeTruthy();
    expect(r.clientSecret).toMatch(/^anxs_[0-9a-f]{64}$/);
    expect((await call(rosterRoute, t)).status).toBe(401);
    expect((await call(rosterRoute, t, r.clientSecret)).status).toBe(200);
    const old = secret;
    secret = r.clientSecret;
    // 새 비밀값으로 로그인 공유도 된다, 옛 값은 코드 교환에서 거부
    expect((await call(rosterRoute, await login(teacher))).status).toBe(200);
    await expect(login(teacher, app, old)).rejects.toThrow();
    // 다른 학교 관리자는 못 바꾸고, 열 권한이 있어도 '다시 만들기' 없이 해시만 바꾸는 것은 트리거가 막는다
    await expect(asUser(B.userId, (db) => ax.updateAnnexApp(db, A.schoolId, app.id, { rotateSecret: true }))).rejects.toThrow();
    await expect(asUser(A.userId, (db) => db.query(`update public.annex_apps set client_secret_sha256 = $2 where id = $1`, [app.id, 'f'.repeat(64)])))
      .rejects.toThrow('다시 만들기로만');
  });
});

describe('사용 기록', () => {
  it('부를 때마다 창구·건수가 남고, 학교 관리자만 읽고, 고치거나 지울 수 없다', async () => {
    const { rows } = await su.query(`select scope, row_count from public.annex_app_uses where app_id = $1 order by created_at`, [app.id]);
    expect(rows.length).toBeGreaterThan(3);
    expect(rows.some((r) => r.scope === 'read:roster' && r.row_count === 2)).toBe(true);
    const seen = await asUser(A.userId, (db) => db.query('select count(*)::int n from public.annex_app_uses where app_id = $1', [app.id]));
    expect(seen.rows[0].n).toBe(rows.length);
    const tseen = await asUser(teacher, (db) => db.query('select count(*)::int n from public.annex_app_uses'));
    expect(tseen.rows[0].n).toBe(0);
    await expect(su.query(`delete from public.annex_app_uses where app_id = $1`, [app.id])).rejects.toThrow();
  });

  it('150차 관리 화면 요약: 앱·창구별 건수(관리자), 교사는 0건', async () => {
    const sum = await asUser(A.userId, (db) => ax.annexUsage(db, A.schoolId));
    const roster = sum.find((u) => u.appId === app.id && u.scope === 'read:roster')!;
    expect(roster.calls).toBeGreaterThan(1);
    expect(roster.rows).toBeGreaterThan(1);
    expect(await asUser(teacher, (db) => ax.annexUsage(db, A.schoolId))).toEqual([]);
  });
});
