'use client';
import { createContext, useContext, useMemo } from 'react';
import { CATALOG, type MsgKey } from '@/lib/i18n/catalog';
import { formatMessage, safeLocale, type Vars } from '@/lib/i18n/format';
import { fmtDay, fmtWhen, PLATFORM_TZ } from '@/lib/time';

/** ADR 0037: 브라우저 쪽 화면 문구. 서버가 고른 언어의 문구 묶음을 받아 t() 로 꺼낸다 */
type Ctx = { lang: string; dir: 'ltr' | 'rtl'; dict: Record<string, string>; languages: { code: string; native_name: string }[];
  /** 156차: 화면 시각의 시간대(학교 시간대, 학교 밖은 플랫폼 시간대) */ timeZone?: string };
const I18nContext = createContext<Ctx>({ lang: 'ko', dir: 'ltr', dict: {}, languages: [] });

export function I18nProvider({ value, children }: { value: Ctx; children: React.ReactNode }) {
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n() {
  const ctx = useContext(I18nContext);
  return useMemo(() => ({
    ...ctx,
    /** 날짜·숫자 형식용 언어(문법이 틀린 코드면 한국어) */
    locale: safeLocale(ctx.lang),
    t: (key: MsgKey, vars?: Vars) => formatMessage(ctx.dict[key] ?? CATALOG[key] ?? key, vars, ctx.lang),
    timeZone: ctx.timeZone ?? PLATFORM_TZ,
    /** 156차: 학교 시간대로 날짜·시각 */
    when: (d: string | number | Date, opts?: Intl.DateTimeFormatOptions) => fmtWhen(d, safeLocale(ctx.lang), ctx.timeZone, opts),
    day: (d: string | number | Date, opts?: Intl.DateTimeFormatOptions) => fmtDay(d, safeLocale(ctx.lang), ctx.timeZone, opts),
  }), [ctx]);
}
