import { loadForPage } from '@/lib/page';
import { annexUsage, listAnnexApps } from '@/lib/annex-oidc';
import { PageHeader } from '@/components/ui';
import { getI18n, userLang } from '@/lib/i18n/server';
import { PLATFORM_ORIGIN } from '@/lib/site-hosts';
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
  return (
    <>
      <PageHeader title={t('nav.apps.title')} crumbs={[{ label: t('settings.crumb') }, { label: t('nav.apps.title') }]}
        description={t('apps.lead')} meta={<span>{school.name}</span>} />
      <AnnexAppsClient apps={apps} usage={usage} school={{ name: school.name }} issuer={PLATFORM_ORIGIN} />
    </>
  );
}
