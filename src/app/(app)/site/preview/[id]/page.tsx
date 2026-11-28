import Link from 'next/link';
import { notFound } from 'next/navigation';
import { loadForPage } from '@/lib/page';
import { NotFoundError } from '@/lib/services';
import { getEntry, getSettings, LANG_LABEL, listEntries, subpagesOf, type Lang } from '@/lib/site';
import { SiteBlocks } from '@/components/site/SiteRenderer';
import { ReadingNav } from '@/components/site/ReadingNav';
import { PageHead } from '@/components/site/load';
import { getI18n, userLang } from '@/lib/i18n/server';

export const dynamic = 'force-dynamic';

/** 시안 미리보기 (학교 구성원만). 방문자 화면과 같은 그리기 코드에 시안 판을 넣는다. */
export default async function SitePreview({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ v?: string; lang?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const data = await loadForPage(async ({ db, school }) => {
    const uiLang = await userLang(db);
    try { return { school, uiLang, detail: await getEntry(db, school.id, id), settings: await getSettings(db, school.id), entries: await listEntries(db, school.id) }; }
    catch (e) { if (e instanceof NotFoundError) return null; throw e; }
  }, { module: 'homepage' });
  if (!data?.detail) notFound();
  const { detail, settings } = data;
  const { t } = await getI18n(data.uiLang, data.school.locale);
  const v = detail.versions.find((x) => String(x.version) === sp.v) ?? detail.versions[0];
  const langs = (settings?.langs ?? ['ko']) as Lang[];
  const fallback = (settings?.default_lang ?? 'ko') as Lang;
  const lang = langs.includes(sp.lang as Lang) ? (sp.lang as Lang) : fallback;
  const listHref = `/site?box=${detail.entry.kind}`;
  // 140차: 시안의 '하위 쪽 바로 가기·함께 보기'는 공개 여부와 상관없이 지금 있는 쪽(최신 판)으로 채운다 — 공개 전에 확인할 수 있게(틀이 없어 옆 메뉴로 대신하지 않음)
  // 보고 있는 판(?v=)의 제목·상위 메뉴로 이 쪽을 바꿔 끼운다(옛 판이면 그때의 묶음)
  // 메뉴에 싣지 않는 쪽(unlisted)은 공개 메뉴처럼 빼고, 지금 쪽이 그런 쪽이면 카드를 만들지 않는다
  const nav = data.entries.filter((e) => e.kind === 'page' && e.key !== 'home' && !e.archived_at && e.visibility === 'public' && e.key !== detail.entry.key)
    .map((e) => ({ key: e.key, title: e.latest_title, parent: e.latest_parent }))
    .concat(detail.entry.kind === 'page' ? [{ key: detail.entry.key, title: v.content.title, parent: v.content.menu?.parent ?? null }] : []);
  return (
    <>
      <p className="banner" data-tone="warning" role="note" data-testid="preview-banner">
        {t('site.preview.banner', { v: v.version })}{v.id === detail.liveVersionId ? t('site.preview.isLive') : t('site.preview.hidden')}
        {' · '}{langs.map((l) => <Link key={l} href={`/site/preview/${id}?v=${v.version}&lang=${l}`} aria-current={l === lang ? 'true' : undefined} style={{ marginRight: 8 }}>{LANG_LABEL[l]}</Link>)}
      </p>
      <div className="site site-preview" data-theme={settings?.theme ?? 'campus'} lang={lang}>
        <main className="site-wrap site-main">
          <ReadingNav listHref={listHref} listLabel={t('site.preview.backToList')} editHref={`${listHref}&id=${id}`} />
          <PageHead content={v.content} lang={lang} fallback={fallback} asset={(a) => `/site/assets/${a}`} />
          {/* 시안에서는 사이트 안 링크를 따라가지 않는다(공개 주소가 아직 없을 수 있음) */}
          <SiteBlocks content={v.content} lang={lang} fallback={fallback} assetUrl={(a) => `/site/assets/${a}`} link={() => '#'}
            textInImage={String(detail.entry.meta.text_in_image) === 'true'}
            inquiry={{ slug: null, open: !!settings?.inquiry_open, page: detail.entry.key === 'home' ? '/' : `/p/${detail.entry.key}` }}
            subpages={detail.entry.kind === 'page' && detail.entry.visibility === 'public' ? subpagesOf(nav, detail.entry.key) : []} />
          <ReadingNav listHref={listHref} listLabel={t('site.preview.backToList')} editHref={`${listHref}&id=${id}`} />
        </main>
      </div>
    </>
  );
}
