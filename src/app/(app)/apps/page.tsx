import { loadForPage } from '@/lib/page';
import { headers } from 'next/headers';
import { annexUsage, issuerForOrigin, listAnnexApps } from '@/lib/annex-oidc';
import { PageHeader } from '@/components/ui';
import { getI18n, userLang } from '@/lib/i18n/server';
import { AnnexAppsClient } from './AppsClient';

export const dynamic = 'force-dynamic';

/**
 * 150차(ADR 0057 단계 4): 학교 앱 — 학교가 자기 AI로 만든 별관 앱을 등록하고, 로그인 공유·학사 창구를 허용하고, 사용을 본다.
 * 학교 관리자만. 앱 비밀값은 등록 직후 한 번만 보인다.
 */
export default async function AppsPage() {
  const { school, apps, usage, uiLang } = await loadForPage(async ({ db, school }) => ({
    uiLang: await userLang(db),
    apps: await listAnnexApps(db, school.id),
    usage: await annexUsage(db, school.id),
  }), { admin: true });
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
      <AnnexAppsClient apps={apps} usage={usage} school={{ name: school.name }} issuer={issuer} />
    </>
  );
}
