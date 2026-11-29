import { getI18n } from '@/lib/i18n/server';
import type { MsgKey } from '@/lib/i18n/catalog';

export const dynamic = 'force-dynamic';

/** 148차(ADR 0057): 별관 앱 로그인을 이어 갈 수 없을 때. 앱으로 돌려보내지 않고 이유만 보인다 */
const REASONS: Record<string, MsgKey> = {
  client: 'annex.denied.client',
  redirect: 'annex.denied.redirect',
  request: 'annex.denied.request',
};

export default async function AnnexDenied({ searchParams }: { searchParams: Promise<{ reason?: string }> }) {
  const { reason } = await searchParams;
  const { t, lang, dir } = await getI18n();
  return (
    <main className="login" lang={lang} dir={dir}>
      <div className="login-card" data-testid="annex-denied">
        <h1>{t('annex.denied.title')}</h1>
        <p role="alert">{t(REASONS[reason ?? ''] ?? 'annex.denied.request')}</p>
        <p className="muted">{t('annex.denied.help')}</p>
        <a className="btn" href="/">{t('annex.denied.home')}</a>
      </div>
    </main>
  );
}
