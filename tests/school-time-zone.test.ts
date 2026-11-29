/** 156차: 학교 시간대 — 화면 시각·'오늘'은 학교 시간대로(서버 UTC 아님), 학교 관리자만 바꾸고 이름은 DB가 확인 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { fmtWhen, todayIn, PLATFORM_TZ } from '@/lib/time';
import { lookupIds, resetTestDb, TEST_URL } from './helpers';

process.env.DATABASE_URL = TEST_URL;
const { asUser, getPool } = await import('@/lib/db');
const svc = await import('@/lib/services');
const admin = await import('@/lib/admin');

// 사용자가 본 상황: 한국 아침 7:35 = UTC 전날 22:35
const AT = new Date('2026-11-29T22:35:00Z');

describe('시각 형식', () => {
  it('학교 시간대로: 서울 07:35·다음 날, 방콕 05:35, UTC 22:35(고치기 전 모습)', () => {
    expect(fmtWhen(AT, 'en-GB', 'Asia/Seoul', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })).toBe('07:35');
    expect(fmtWhen(AT, 'en-GB', 'Asia/Bangkok', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })).toBe('05:35');
    expect(fmtWhen(AT, 'en-GB', 'UTC', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })).toBe('22:35');
    expect(todayIn('Asia/Seoul', AT)).toBe('2026-11-30');
    expect(todayIn('UTC', AT)).toBe('2026-11-29');
    // 시간대가 없거나 틀리면 플랫폼 시간대(서울)
    expect(todayIn(null, AT)).toBe('2026-11-30');
    expect(todayIn('Not/AZone', AT)).toBe(todayIn(PLATFORM_TZ, AT));
  });
});

type S = { schoolId: string; userId: string };
let A: S; let B: S;
let su: pg.Client;
beforeAll(async () => {
  (globalThis as { __schoolPlatformPool?: unknown }).__schoolPlatformPool = undefined;
  await resetTestDb();
  ({ A, B } = await lookupIds());
  su = new pg.Client({ connectionString: TEST_URL });
  await su.connect();
});
afterAll(async () => { await su.end(); await getPool().end(); });

describe('학교 시간대 설정', () => {
  it('기본 서울, 관리자가 바꾸면 currentSchool 이 그 값을 준다. 기록이 남는다', async () => {
    expect((await asUser(A.userId, (db) => svc.currentSchool(db, A.schoolId))).timeZone).toBe('Asia/Seoul');
    await asUser(A.userId, (db) => admin.setSchoolTimeZone(db, A.schoolId, 'Asia/Bangkok'));
    expect((await asUser(A.userId, (db) => svc.currentSchool(db, A.schoolId))).timeZone).toBe('Asia/Bangkok');
    const { rows } = await su.query(`select detail from public.access_log where school_id = $1 and action = 'school.time_zone' order by id desc limit 1`, [A.schoolId]);
    expect(rows[0]?.detail).toMatchObject({ time_zone: 'Asia/Bangkok' });
  });

  it('학교 요청 동안 DB의 오늘(current_date)도 학교 시간대를 따른다', async () => {
    const { tz, today } = await asUser(A.userId, async (db) => {
      await svc.currentSchool(db, A.schoolId);
      const { rows: [r] } = await db.query(`select current_setting('timezone') as tz, current_date::text as today`);
      return r as { tz: string; today: string };
    });
    expect(tz).toBe('Asia/Bangkok');
    expect(today).toBe(todayIn('Asia/Bangkok'));
  });

  it('다른 학교 관리자·교사는 못 바꾸고, 없는 이름은 거부된다', async () => {
    await expect(asUser(B.userId, (db) => admin.setSchoolTimeZone(db, A.schoolId, 'UTC'))).rejects.toMatchObject({ code: '42501' });
    const { rows: [u] } = await su.query(`insert into private.app_users(email, display_name) values ('tz-teacher@school-a.test', 'tz') returning id`);
    await su.query(`insert into public.memberships(user_id, school_id, role) values ($1, $2, 'teacher')`, [u.id, A.schoolId]);
    await expect(asUser(u.id, (db) => admin.setSchoolTimeZone(db, A.schoolId, 'UTC'))).rejects.toMatchObject({ code: '42501' });
    await expect(asUser(A.userId, (db) => admin.setSchoolTimeZone(db, A.schoolId, 'Mars/Olympus'))).rejects.toThrow('시간대 이름');
    await expect(asUser(A.userId, (db) => admin.setSchoolTimeZone(db, A.schoolId, "x'; drop"))).rejects.toThrow();
    await expect(su.query(`update public.schools set time_zone = 'Nowhere/City' where id = $1`, [A.schoolId])).rejects.toThrow('시간대 이름');
  });
});
