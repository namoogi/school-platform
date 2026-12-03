import { loadForPage } from '@/lib/page';
import { headers } from 'next/headers';
import { annexUsage, issuerForOrigin, listAnnexApps } from '@/lib/annex-oidc';
import { PageHeader } from '@/components/ui';
import { getI18n, userLang } from '@/lib/i18n/server';
import { AnnexAppsClient } from './AppsClient';
import { AgentTokenPanel, TokenAlerts } from '../site/AgentTokenClient';
import { listAgentTokens } from '@/lib/agent';
import { getSettings, listEntries, pick } from '@/lib/site';

export const dynamic = 'force-dynamic';

/**
 * 150차(ADR 0057 단계 4): 학교 앱 — 학교가 자기 AI로 만든 별관 앱을 등록하고, 로그인 공유·학사 창구를 허용하고, 사용을 본다.
 * 학교 관리자만. 앱 비밀값은 등록 직후 한 번만 보인다.
 * 157차(2026-11-29 사용자 지시): 위에 AI 연결 — 전체(홈페이지 + 학사) 토큰과 앱별(홈페이지·학사) 토큰을 한곳에서 발급. 별관 앱은 앱마다 자격(앱 비밀값).
 */
export default async function AppsPage() {
  const { school, apps, usage, tokens, entries, settings, uiLang } = await loadForPage(async ({ db, school }) => {
    const homepage = school.modules.includes('homepage');
    return {
      uiLang: await userLang(db),
      apps: await listAnnexApps(db, school.id),
      usage: await annexUsage(db, school.id),
      // 157차: 학교에서 쓰는 앱(홈페이지·학사·별관 앱)의 AI 연결을 한곳에서 — 작업 토큰(RLS도 관리자만)
      tokens: await listAgentTokens(db, school.id),
      entries: homepage ? await listEntries(db, school.id) : [],
      settings: homepage ? await getSettings(db, school.id) : null,
    };
  }, { admin: true });
  const homepage = school.modules.includes('homepage');
  const records = school.modules.includes('records');
  const lang = settings?.default_lang ?? 'ko';
  const { t } = await getI18n(uiLang, school.locale);
  // 연결 글의 로그인 주소는 OAuth 경로(issuerFor)와 같은 규칙: 운영은 고정 주소, 미리보기·개발은 지금 주소
  const h = await headers();
  const host = h.get('x-forwarded-host') ?? h.get('host') ?? 'localhost:3000';
  const proto = h.get('x-forwarded-proto') ?? (host.startsWith('localhost') || host.startsWith('127.') ? 'http' : 'https');
  const issuer = issuerForOrigin(`${proto}://${host}`);
  return (
    <>
      <PageHeader title={t('nav.apps.title')} crumbs={[{ label: t('settings.crumb') }, { label: t('nav.apps.title') }]}
        description={t('apps.lead')} meta={<span>{school.name}</span>} />
      {(homepage || records) && <>
        <h2 className="section-title">{t('apps.ai.title')}</h2>
        <p className="fine muted">{t('apps.ai.lead')}</p>
        <TokenAlerts tokens={JSON.parse(JSON.stringify(tokens))} />
        <AgentTokenPanel tokens={JSON.parse(JSON.stringify(tokens))} presets homepage={homepage} records={records}
          stories={school.modules.includes('stories')} school={{ name: school.name, slug: settings?.public_slug ?? null }}
          entries={entries.filter((e) => !e.archived_at).map((e) => ({ kind: e.kind, key: e.key, title: pick(e.latest_title, lang, lang) || e.key }))} />
      </>}
      <h2 className="section-title">{t('apps.annex.title')}</h2>
      <p className="fine muted">{t('apps.annex.lead')}</p>
      <AnnexAppsClient apps={apps} usage={usage} school={{ name: school.name }} issuer={issuer} />
    </>
  );
}
