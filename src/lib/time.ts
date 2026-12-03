/**
 * 156차: 화면 시각은 그 학교 시간대로. 서버(Vercel)는 UTC라서 시간대를 주지 않으면 9시간 어긋난다.
 * 학교 밖 화면(전체 관리·관제)은 플랫폼 시간대(서울)로 보인다.
 */
export const PLATFORM_TZ = 'Asia/Seoul';
/** 학교 관리자가 고르는 시간대(설정 화면). 목록 밖 값도 DB가 IANA 이름이면 받는다 */
export const TIME_ZONES = ['Asia/Seoul', 'Asia/Bangkok', 'Asia/Tokyo', 'Asia/Shanghai', 'Asia/Singapore', 'Asia/Ho_Chi_Minh', 'Asia/Manila',
  'Asia/Kolkata', 'Europe/London', 'America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles', 'Pacific/Auckland', 'UTC'] as const;

type D = string | number | Date;
const toDate = (d: D) => (d instanceof Date ? d : new Date(d));
const zoneOk = (tz: string | null | undefined) => {
  if (!tz) return PLATFORM_TZ;
  try { new Intl.DateTimeFormat('en', { timeZone: tz }); return tz; } catch { return PLATFORM_TZ; }
};

/** 날짜·시각(기본: 년월일 시분) */
export function fmtWhen(d: D, locale: string, tz: string | null | undefined, opts: Intl.DateTimeFormatOptions = {}) {
  return toDate(d).toLocaleString(locale, { ...opts, timeZone: zoneOk(tz) });
}
/** 날짜만 */
export function fmtDay(d: D, locale: string, tz: string | null | undefined, opts: Intl.DateTimeFormatOptions = {}) {
  return toDate(d).toLocaleDateString(locale, { ...opts, timeZone: zoneOk(tz) });
}

/** 156차: 그 시간대의 오늘 날짜(YYYY-MM-DD). toISOString().slice(0, 10)은 UTC라 한국 아침 9시 전에는 어제가 된다 */
export function todayIn(tz: string | null | undefined, now: Date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: zoneOk(tz), year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}
