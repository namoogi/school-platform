/** ADR 0042 마감 연결: 계산식 판으로 마감, DB 가 원장에서 입력을 다시 조립해 대조, 보충 이수 사건, 학교 간 거부 양방향 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { lookupIds, resetTestDb, TEST_URL } from './helpers';

process.env.DATABASE_URL = TEST_URL;
const { asUser, getPool } = await import('@/lib/db');
const pp = await import('@/lib/people');
const cs = await import('@/lib/courses');
const g = await import('@/lib/grading');
const cr = await import('@/lib/calc-rules');
const { PRESETS, evaluate } = await import('@/lib/calc/expr');

type S = { schoolId: string; userId: string };
let A: S; let B: S;
let su: pg.Client;
let teacherA: string; let otherTeacherA: string;
let offering: string; let exam: string; let task: string;
let second: { off: string; exam: string };
const st: string[] = [];

async function account(email: string, s: S, role: 'admin' | 'teacher') {
  const { rows: [u] } = await su.query(`insert into private.app_users(email, display_name) values ($1, $1) returning id`, [email]);
  await su.query('insert into public.memberships(user_id, school_id, role) values ($1, $2, $3)', [u.id, s.schoolId, role]);
  return u.id as string;
}
const period = (person: string, day: string, kind: string) => su.query(
  `insert into public.attendance_events(school_id, person_id, day, scope, period, offering_id, kind_code, recorded_by) values ($1, $2, $3, 'period', 1, $4, $5, $6)`,
  [A.schoolId, person, day, offering, kind, A.userId]);

beforeAll(async () => {
  (globalThis as { __schoolPlatformPool?: unknown }).__schoolPlatformPool = undefined;
  await resetTestDb();
  ({ A, B } = await lookupIds());
  su = new pg.Client({ connectionString: TEST_URL });
  await su.connect();
  teacherA = await account('calc-lead@school-a.test', A, 'teacher');
  otherTeacherA = await account('calc-other@school-a.test', A, 'teacher');
  const { rows: [rule] } = await su.query(
    `insert into public.school_rules(school_id, topic, version, value, decision, evidence, confirmed_by)
     values ($1, 'period_structure', 1, '{"periods":[{"id":"s1","label":"1학기","assessments":[]}]}', 'accepted', '[]', $2) returning id`,
    [A.schoolId, A.userId]);
  const setup = await asUser(A.userId, async (db) => {
    const level = await pp.addSchoolLevel(db, A.schoolId, { code: 'high', name: '고등' });
    const y = await pp.addAcademicYear(db, A.schoolId, { label: '2026', startsOn: '2026-03-01', endsOn: '2027-03-01' });
    await pp.createTermsFromRule(db, A.schoolId, y, rule.id);
    const terms = await pp.listTerms(db, A.schoolId, y);
    const type = await cs.addCourseType(db, A.schoolId, { code: 'common', name: '공통' });
    await cs.setCourseTypeRule(db, A.schoolId, type, { trigger: 'term_start', publishable: false, passFailAllowed: false });
    const subj = await cs.addSubject(db, A.schoolId, { code: 'KOR1', name: '공통국어1', levelId: level });
    const off = await cs.createOffering(db, A.schoolId, { termId: terms[0]?.id, subjectId: subj, typeId: type, levelId: level, credits: 4 });
    const lead = await pp.addPerson(db, A.schoolId, { name: '마감 연결 담당 교사' });
    await pp.linkAccount(db, A.schoolId, lead, teacherA);
    await cs.assignStaff(db, A.schoolId, off, lead, 'lead');
    const ids: string[] = [];
    for (let i = 1; i <= 4; i++) ids.push(await pp.addPerson(db, A.schoolId, { name: `가명 학생 ${i}` }));
    const ex = await g.addAssessment(db, A.schoolId, off, { code: 'exam', title: { ko: '정기시험' }, kind: 'exam', axis: 'course', weight: 60, maxScore: 100 });
    const tk = await g.addAssessment(db, A.schoolId, off, { code: 'task', title: { ko: '수행평가' }, kind: 'task', axis: 'course', weight: 40, maxScore: 100 });
    // 줄 세우기 시험용 두 번째 수업(아직 마감 전)
    const off2 = await cs.createOffering(db, A.schoolId, { termId: terms[0]?.id, subjectId: subj, typeId: type, levelId: level, credits: 2, section: '2' });
    await cs.assignStaff(db, A.schoolId, off2, lead, 'lead');
    const ex2 = await g.addAssessment(db, A.schoolId, off2, { code: 'exam', title: { ko: '시험' }, kind: 'exam', axis: 'course', weight: 100, maxScore: 100 });
    return { off, ids, ex, tk, off2, ex2 };
  });
  second = { off: setup.off2, exam: setup.ex2 };
  offering = setup.off; exam = setup.ex; task = setup.tk; st.push(...setup.ids);
  // 합성 수강: 4번째 학생은 철회
  await su.query(`insert into public.offering_enrollments(school_id, offering_id, person_id, status, source, created_by, updated_by)
                  values ($1, $2, $3, 'enrolled', 'staff', $4, $4)`, [A.schoolId, second.off, setup.ids[0], A.userId]);
  for (const [i, p] of st.entries()) {
    await su.query(`insert into public.offering_enrollments(school_id, offering_id, person_id, status, source, created_by, updated_by)
                    values ($1, $2, $3, $4, 'staff', $5, $5)`, [A.schoolId, offering, p, i === 3 ? 'withdrawn' : 'enrolled', A.userId]);
  }
  await asUser(teacherA, async (db) => {
    // 1번 95점(A), 2번 39점(40% 미도달), 3번 수행평가 없음
    for (const [p, e, t] of [[st[0], 95, 95], [st[1], 39, 39], [st[2], 80, null]] as const) {
      await g.recordResult(db, A.schoolId, exam, p, { score: e });
      if (t != null) await g.recordResult(db, A.schoolId, task, p, { score: t });
    }
  });
  // 과목 출석: 1번 3/3, 2번 2/3(정확히 2/3 은 이수), 3번 기록 없음
  for (const d of ['2026-03-02', '2026-03-03', '2026-03-04']) await period(st[0], d, 'present');
  await period(st[1], '2026-03-02', 'present'); await period(st[1], '2026-03-03', 'present'); await period(st[1], '2026-03-04', 'absent');
  await asUser(A.userId, (db) => cr.saveCalcRule(db, A.schoolId, { code: 'kr_common', title: { ko: '공통과목' }, spec: PRESETS.kr_high_common.spec, base_version: 0 }));
}, 60_000);
afterAll(async () => { await su.end(); await getPool().end(); });

describe('계산 입력 조립', () => {
  it('수강 중인 학생만, 평가 항목·과목 출석률·P/F·학점. 담당 교사는 보고 다른 교사는 못 본다', async () => {
    const inputs = await asUser(teacherA, (db) => g.offeringCalcInputs(db, A.schoolId, offering));
    expect(Object.keys(inputs).sort()).toEqual([st[0], st[1], st[2]].sort());
    expect(inputs[st[0]]).toMatchObject({ items: { exam: { score: 95, max: 100, weight: 60 }, task: { score: 95 } }, attendance: { rate: 1 }, course: { pass_fail: false }, credits: 4, support: {} });
    expect((inputs[st[1]].attendance as { rate: number }).rate).toBeCloseTo(2 / 3, 5);
    expect(inputs[st[2]]).toMatchObject({ items: { task: { score: null } }, attendance: { rate: null } });
    await expect(asUser(otherTeacherA, (db) => g.offeringCalcInputs(db, A.schoolId, offering))).rejects.toThrow('맡은 교사');
  });
  it('학교 간 거부 양방향: B 관리자는 A 수업을 못 보고, A 관리자는 B 이름으로 못 본다', async () => {
    await expect(asUser(B.userId, (db) => g.offeringCalcInputs(db, A.schoolId, offering))).rejects.toThrow();
    await expect(asUser(B.userId, (db) => g.offeringCalcInputs(db, B.schoolId, offering))).rejects.toThrow();
    await expect(asUser(A.userId, (db) => g.offeringCalcInputs(db, B.schoolId, offering))).rejects.toThrow();
  });
});

describe('보충 이수 사건', () => {
  it('담당 교사가 기록, 최근 사건이 현재 값. 다른 교사·수강하지 않는 학생·다른 학교는 거부', async () => {
    await asUser(teacherA, (db) => g.recordRemediation(db, A.schoolId, { offeringId: offering, personId: st[1], kind: 'achievement', completed: false }));
    await asUser(teacherA, (db) => g.recordRemediation(db, A.schoolId, { offeringId: offering, personId: st[1], kind: 'achievement', completed: true, note: '보장지도 6차시' }));
    const inputs = await asUser(teacherA, (db) => g.offeringCalcInputs(db, A.schoolId, offering));
    expect(inputs[st[1]].support).toEqual({ achievement: true });
    await expect(asUser(otherTeacherA, (db) => g.recordRemediation(db, A.schoolId, { offeringId: offering, personId: st[1], kind: 'achievement', completed: true }))).rejects.toThrow('맡은 교사');
    await expect(asUser(teacherA, (db) => g.recordRemediation(db, A.schoolId, { offeringId: offering, personId: st[3], kind: 'attendance', completed: true }))).rejects.toThrow('수강 중인 학생');
    await expect(asUser(B.userId, (db) => g.recordRemediation(db, B.schoolId, { offeringId: offering, personId: st[1], kind: 'achievement', completed: true }))).rejects.toThrow();
    await expect(asUser(teacherA, (db) => g.recordRemediation(db, A.schoolId, { offeringId: offering, personId: st[1], kind: 'other', completed: true }))).rejects.toThrow();
    const { rows } = await su.query('select count(*)::int as n from public.remediation_events where offering_id = $1', [offering]);
    expect(rows[0].n).toBe(2);
  });
});

describe('계산식으로 마감', () => {
  it('앱이 바꾼 입력·없는 학생·틀린 등급은 DB 가 거부한다', async () => {
    const calc = await asUser(A.userId, (db) => g.calcForClosure(db, A.schoolId, offering, 'kr_common'));
    const close = (c: unknown, rk: string) => asUser(A.userId, (db) => db.query('select app.close_offering($1, $2, $3)', [A.schoolId, offering,
      JSON.stringify({ base_version: 0, request_key: rk, calc: c })]));
    const tampered = structuredClone(calc);
    (tampered.results[st[1]].input as { items: { exam: { score: number } } }).items.exam.score = 90;
    await expect(close(tampered, 'calc-tamper-1')).rejects.toMatchObject({ code: 'P0409' });
    const missing = structuredClone(calc); delete missing.results[st[2]];
    await expect(close(missing, 'calc-missing-1')).rejects.toMatchObject({ code: 'P0409' });
    const extra = structuredClone(calc); extra.results[st[3]] = { ...calc.results[st[0]] };
    await expect(close(extra, 'calc-extra-1')).rejects.toThrow('수강 중이 아닌');
    const badLevel = structuredClone(calc); badLevel.results[st[0]].level = '<script>';
    await expect(close(badLevel, 'calc-badlevel-1')).rejects.toThrow('등급');
    await expect(close({ ...calc, version: 99 }, 'calc-nover-1')).rejects.toThrow('계산식 판을 찾을 수 없습니다');
    // 부분 실패(ADR 0004 단계 3): 'missing'·'badLevel'은 마감 판 머리를 넣은 뒤 학생 줄에서 실패한다.
    // 한 트랜잭션이라 판·결과·통계가 하나도 남지 않고, 쓴 요청 키도 남지 않는다(같은 키로 다시 마감할 수 있다)
    const left = await su.query(
      `select (select count(*) from public.offering_closures where offering_id = $1)::int as closures,
              (select count(*) from public.closure_results r join public.offering_closures c on c.id = r.closure_id where c.offering_id = $1)::int as results,
              (select count(*) from public.closure_stats s join public.offering_closures c on c.id = s.closure_id where c.offering_id = $1)::int as stats,
              (select count(*) from public.offering_closures where request_key like 'calc-%-1')::int as keys`, [offering]);
    expect(left.rows[0]).toEqual({ closures: 0, results: 0, stats: 0, keys: 0 });
  });

  it('보장지도를 마친 40% 미도달 학생은 E·이수, 출석 자료가 없는 학생은 미완료. 식·입력·결과가 마감 판에 얼고 다시 계산하면 같다', async () => {
    const r = await asUser(A.userId, (db) => g.closeOffering(db, A.schoolId, offering, { base_version: 0, requestKey: 'calc-close-0001', calcCode: 'kr_common' }));
    expect(r).toMatchObject({ version: 1, calc: true });
    const c = await asUser(A.userId, (db) => g.offeringClosure(db, A.schoolId, offering));
    expect(c).toMatchObject({ calc_code: 'kr_common', calc_version: 1 });
    const by = Object.fromEntries(c!.results.map((x) => [x.person_id, x]));
    expect(by[st[0]]).toMatchObject({ final_score: 95, level_code: 'A', attempt_status: 'completed', credits_earned: 4, in_stats: true });
    expect(by[st[1]]).toMatchObject({ final_score: 39, level_code: 'E', attempt_status: 'completed', credits_earned: 4 });
    // 수행평가가 비면 한국식 합계(정규화 없음)는 그만큼 낮아진다(48 → E). 과목 출석 기록이 없어 이수 여부는 자료 없음 → 미완료
    expect(by[st[2]]).toMatchObject({ final_score: 48, level_code: 'E', attempt_status: 'incomplete', credits_earned: 0, in_stats: false });
    expect(by[st[3]]).toMatchObject({ attempt_status: 'withdrawn', credits_attempted: 0 });
    // 재현: 얼린 식 + 얼린 입력 → 같은 결과
    const { rows: [cl] } = await su.query('select id, calc_spec from public.offering_closures where offering_id = $1 and version = 1', [offering]);
    const { rows } = await su.query('select person_id, calc_input, final_score::float, level_code from public.closure_results where closure_id = $1 and calc_input is not null', [cl.id]);
    expect(rows).toHaveLength(3);
    for (const row of rows) {
      const out = evaluate(cl.calc_spec, row.calc_input);
      expect([out.score, out.level]).toEqual([row.final_score, row.level_code]);
    }
    const { rows: [stats] } = await su.query('select n, mean::float from public.closure_stats where closure_id = $1', [cl.id]);
    expect(stats).toEqual({ n: 2, mean: 67 });
  });

  it('계산한 뒤 점수가 바뀌면 그 계산 결과로는 마감하지 못한다(정정 판도 같음)', async () => {
    const calc = await asUser(A.userId, (db) => g.calcForClosure(db, A.schoolId, offering, 'kr_common'));
    await asUser(A.userId, (db) => g.recordResult(db, A.schoolId, task, st[2], { score: 70, reason: '수행평가 늦게 제출' }));
    await expect(asUser(A.userId, (db) => db.query('select app.close_offering($1, $2, $3)', [A.schoolId, offering,
      JSON.stringify({ base_version: 1, reason: '수행평가 반영', request_key: 'calc-stale-0001', calc })]))).rejects.toMatchObject({ code: 'P0409' });
    const r = await asUser(A.userId, (db) => g.closeOffering(db, A.schoolId, offering, { base_version: 1, reason: '수행평가 반영', requestKey: 'calc-close-0002', calcCode: 'kr_common' }));
    expect(r.version).toBe(2);
    const c = await asUser(A.userId, (db) => g.offeringClosure(db, A.schoolId, offering));
    // 과목 출석 기록이 없으면 이수 여부는 자료 없음 → 미완료(통과로 접지 않음)
    expect(c!.results.find((x) => x.person_id === st[2])).toMatchObject({ final_score: 76, level_code: 'C', attempt_status: 'incomplete', credits_earned: 0 });
  });

  it('없는 계산식 이름은 거부, 계산식 없이 마감하면 이전 동작(척도)', async () => {
    await expect(asUser(A.userId, (db) => g.closeOffering(db, A.schoolId, offering, { base_version: 2, reason: 'x', requestKey: 'calc-none-0001', calcCode: 'nope_rule' }))).rejects.toThrow();
    await asUser(A.userId, (db) => g.closeOffering(db, A.schoolId, offering, { base_version: 2, reason: '척도로 다시', requestKey: 'calc-plain-0001' }));
    const c = await asUser(A.userId, (db) => g.offeringClosure(db, A.schoolId, offering));
    expect(c).toMatchObject({ version: 3, calc_code: null, calc_version: null });
  });

  it('이수 판정 칸이 없는 식(중학교)은 점수·등급이 있으면 이수, 소수 셋째 자리 이하 점수는 거부(Codex #169)', async () => {
    await asUser(A.userId, (db) => cr.saveCalcRule(db, A.schoolId, { code: 'kr_mid', spec: PRESETS.kr_middle.spec, base_version: 0 }));
    const r = await asUser(A.userId, (db) => g.closeOffering(db, A.schoolId, offering, { base_version: 3, reason: '중학교 식', requestKey: 'calc-mid-0001', calcCode: 'kr_mid' }));
    expect(r.version).toBe(4);
    const c = await asUser(A.userId, (db) => g.offeringClosure(db, A.schoolId, offering));
    const by = Object.fromEntries(c!.results.map((x) => [x.person_id, x]));
    expect(by[st[0]]).toMatchObject({ level_code: 'A', attempt_status: 'completed', credits_earned: 4, in_stats: true });
    expect(by[st[2]]).toMatchObject({ final_score: 76, level_code: 'C', attempt_status: 'completed' });
    expect(c!.stats.n).toBe(3);
    await asUser(A.userId, (db) => cr.saveCalcRule(db, A.schoolId, { code: 'third', spec: { outputs: { score: { op: '/', args: [1, 3] } } }, base_version: 0 }));
    await expect(asUser(A.userId, (db) => g.closeOffering(db, A.schoolId, offering, { base_version: 4, reason: 'x', requestKey: 'calc-third-0001', calcCode: 'third' }))).rejects.toThrow('소수 둘째 자리');
  });

  it('마감과 쓰기는 줄 선다: 쓰는 중이면 마감이 기다렸다가 바뀐 입력을 보고 409, 마감 중이면 쓰기가 기다렸다가 마감 뒤 규칙으로 거부(Codex #169 P1)', async () => {
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
    await asUser(A.userId, (db) => cr.saveCalcRule(db, A.schoolId, { code: 'plain', spec: PRESETS.weighted_average.spec, base_version: 0 }));
    await asUser(teacherA, (db) => g.recordResult(db, A.schoolId, second.exam, st[0], { score: 80 }));
    // 1) 교사가 점수를 쓰고 아직 확정하지 않은 사이 관리자가 계산·마감 → 마감은 쓰기가 끝날 때까지 기다리고, 앱 입력이 낡았으니 409
    const writer = asUser(teacherA, async (db) => { await g.recordResult(db, A.schoolId, second.exam, st[0], { score: 88 }); await sleep(600); });
    await sleep(150);
    const closer = asUser(A.userId, (db) => g.closeOffering(db, A.schoolId, second.off, { base_version: 0, requestKey: 'calc-race-0001', calcCode: 'plain' })).then(() => null, (e) => e);
    await writer;
    expect(await closer).toMatchObject({ code: 'P0409' });
    // 2) 관리자가 마감하고 아직 확정하지 않은 사이 교사가 점수를 씀 → 교사의 앞 검사는 '마감 전'으로 통과하지만,
    //    쓰기가 마감이 끝날 때까지 기다린 뒤 다시 확인해 '마감 뒤 정정' 규칙으로 거부된다
    const closing = asUser(A.userId, async (db) => {
      const r = await g.closeOffering(db, A.schoolId, second.off, { base_version: 0, requestKey: 'calc-race-0002', calcCode: 'plain' });
      await sleep(600); return r;
    });
    await sleep(150);
    const late = asUser(teacherA, (db) => g.recordResult(db, A.schoolId, second.exam, st[0], { score: 70 })).then(() => null, (e) => e);
    expect((await closing).version).toBe(1);
    expect(String(await late)).toMatch('마감한 수업의 결과는');
    const c = await asUser(A.userId, (db) => g.offeringClosure(db, A.schoolId, second.off));
    expect(c!.results[0].final_score).toBe(88);
  });

  it('과목 출석률은 잘라내지 않는다: 1/3 출석은 식의 1/3 과 같다(Codex #169 P2)', async () => {
    await su.query(`delete from public.attendance_events where person_id = $1`, [st[2]]).catch(() => undefined);
    const inputs = await asUser(A.userId, (db) => g.offeringCalcInputs(db, A.schoolId, offering));
    expect((inputs[st[1]].attendance as { rate: number }).rate).toBe(2 / 3);
  });

  it('보충 이수 사건은 고치거나 지울 수 없고, 출석인정 사유는 그 날짜에 유효한 판으로 본다(Codex #169)', async () => {
    await expect(su.query('update public.remediation_events set completed = false')).rejects.toThrow('바꿀 수 없는');
    await expect(su.query('delete from public.remediation_events')).rejects.toThrow('삭제하지 않습니다');
    // 3월 3일까지는 '현장학습' 이 출석인정, 그 뒤 판은 아님. 2번 학생의 3월 4일 결석에 이 사유를 붙인다
    await su.query(`insert into public.code_lists(school_id, list_key, code, label, attrs, effective_from, effective_to)
                    values ($1, 'attendance_reason', 'field_trip', '{"ko":"현장학습"}', '{"counts_present": true}', '2026-03-01', '2026-03-04'),
                           ($1, 'attendance_reason', 'field_trip', '{"ko":"현장학습"}', '{"counts_present": false}', '2026-03-04', null)`, [A.schoolId]);
    await su.query(`insert into public.attendance_events(school_id, person_id, day, scope, period, offering_id, kind_code, reason_code, recorded_by)
                    values ($1, $2, '2026-03-04', 'period', 1, $3, 'absent', 'field_trip', $4)`, [A.schoolId, st[1], offering, A.userId]);
    const inputs = await asUser(A.userId, (db) => g.offeringCalcInputs(db, A.schoolId, offering));
    expect((inputs[st[1]].attendance as { rate: number }).rate).toBe(2 / 3);
  });
});
