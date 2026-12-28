import Link from 'next/link';
import { MonitorSmartphone } from 'lucide-react';
import { loadForPage } from '@/lib/page';
import { getEntry, getSettings, listAssets, listEntries, pick, type EntryKind, type EntryStatus } from '@/lib/site';
import { EmptyState, StatusBadge } from '@/components/ui';
import { TriageKeys } from '../review/TriageKeys';
import { EntryEditor, EntryPublishControl, NewEntryForm, SiteSettingsForm } from './SiteClient';
import { BulkPublishControl } from './BulkPublishControl';
import { ImportPanel } from './ImportClient';
import { AgentTokenPanel, ArchiveControl, TokenAlerts } from './AgentTokenClient';
import { listAgentTokens } from '@/lib/agent';
import { getI18n, userLang } from '@/lib/i18n/server';
import type { MsgKey } from '@/lib/i18n/catalog';
import { loadHub, SiteHub } from './SiteHub';
import { hostForSlug } from '@/lib/site-hosts';

export const dynamic = 'force-dynamic';

type Box = 'settings' | 'ai' | EntryKind;
// 상태 이름은 site.status.<값> 이름표로 보인다
const STATUS_TONE: Record<EntryStatus, 'neutral' | 'success' | 'warning' | 'info'> = {
  draft: 'neutral', live: 'success', changed: 'warning', hidden: 'info',
};

/**
 * 27차 학교 홈페이지 관리 (ADR 0008). 155차: 위쪽 탭(쪽·소식·성품 동화·방문·상담·템플릿·설정·AI 연결)으로 바꿨다.
 * 쪽·소식·동화 탭은 목록 + 편집 두 칸, 설정은 묶음별 카드, AI 연결(작업 토큰 + 지시문)은 따로 탭.
 * 편집은 새 판으로 쌓이고, 공개는 학교 관리자가 판을 골라 한다. 방문자에게는 공개한 판만 보인다.
 */
export default async function SiteAdminPage({ searchParams }: { searchParams: Promise<{ box?: string; id?: string; new?: string; saved?: string }> }) {
  const sp = await searchParams;
  const { school, settings, entries, assets, detail, tokens, hub, uiLang } = await loadForPage(async ({ db, school }) => {
    const entries = await listEntries(db, school.id);
    const settings = await getSettings(db, school.id);
    const pickId = sp.id && entries.some((e) => e.id === sp.id) ? sp.id : undefined;
    return {
      uiLang: await userLang(db),
      settings,
      entries,
      assets: await listAssets(db, school.id),
      detail: pickId ? await getEntry(db, school.id, pickId) : null,
      // 34·35차: AI 작업 공간(작업 토큰)은 학교 관리자만 본다(RLS도 관리자만)
      tokens: school.isAdmin && sp.box === 'ai' ? await listAgentTokens(db, school.id) : null,
      hub: await loadHub(db, school, settings, entries),
    };
  }, { module: 'homepage' });
  const { t } = await getI18n(uiLang, school.locale);

  const boxes: Box[] = ['page', 'news', ...(school.modules.includes('stories') ? ['story' as const] : []), ...(school.isAdmin ? ['settings' as const, 'ai' as const] : [])];
  const box: Box = boxes.includes(sp.box as Box) ? (sp.box as Box) : settings || !school.isAdmin ? 'page' : 'settings';
  const lang = settings?.default_lang ?? 'ko';
  const ownHost = settings ? hostForSlug(settings.public_slug) : null;
  const publicUrl = settings ? (ownHost ? `https://${ownHost}` : `/s/${settings.public_slug}`) : null;
  const hubHead = <SiteHub data={hub} current={box} t={t} />;

  if (box === 'settings') {
    return (
      <div className="site-hub" data-testid="site-admin">
        {hubHead}
        {/* 가져오기 등으로 설정이 바뀌면 양식을 새 값으로 다시 연다(예전 값으로 덮어쓰지 않게) */}
        <SiteSettingsForm key={settings?.updated_at ?? 'new'} initial={settings ? JSON.parse(JSON.stringify(settings)) : null} schoolName={school.name} saved={sp.saved === '1'} />
        {settings && <ImportPanel settings={JSON.parse(JSON.stringify(settings))} existing={entries.map((e) => ({ id: e.id, kind: e.kind, key: e.key }))} />}
      </div>
    );
  }
  if (box === 'ai') {
    return (
      <div className="site-hub" data-testid="site-admin">
        {hubHead}
        {tokens && <TokenAlerts tokens={JSON.parse(JSON.stringify(tokens))} />}
        {tokens && <AgentTokenPanel tokens={JSON.parse(JSON.stringify(tokens))}
          stories={school.modules.includes('stories')} records={school.modules.includes('records')}
          school={{ name: school.name, slug: settings?.public_slug ?? null }}
          entries={entries.map((e) => ({ kind: e.kind, key: e.key, title: pick(e.latest_title, lang, lang) || e.key }))} />}
      </div>
    );
  }

  // 38차: 보관한 항목은 목록 아래 '보관함'으로
  const list = entries.filter((e) => e.kind === box && !e.archived_at);
  const archivedList = entries.filter((e) => e.kind === box && e.archived_at);
  const selected = detail && detail.entry.kind === box ? detail : null;
  const href = (b: Box, id?: string) => `/site?box=${b}${id ? `&id=${id}` : ''}`;
  return (
    <div className="site-hub" data-testid="site-admin">
      {hubHead}
      <div className="site-hub-split">
        <section className="site-hub-list" aria-label={t('site.home.listAria')}>
          <NewEntryForm kind={box} disabled={!settings} initialOpen={sp.new === '1'} />
          {school.isAdmin && box === 'story' && <BulkPublishControl candidates={list
            .filter((e) => e.status === 'draft' || e.status === 'changed')
            .map((e) => ({ id: e.id, title: pick(e.latest_title, lang, lang) || e.key, base_version: e.latest_version, live_version: e.live_version }))} />}
          <ul>
            {list.map((e) => (
              <li key={e.id} className="site-entry-card" data-selected={e.id === selected?.entry.id ? 'true' : undefined} data-child={e.latest_parent ? 'true' : undefined}>
                <Link href={href(box, e.id)} className="triage-item" aria-current={e.id === selected?.entry.id ? 'true' : undefined}>
                  <span className="triage-item-top"><StatusBadge tone={STATUS_TONE[e.status]}>{t(`site.status.${e.status}` as MsgKey)}</StatusBadge><span className="triage-time">{t('common.version', { v: e.latest_version })}</span></span>
                  <span className="triage-item-title">{pick(e.latest_title, lang, lang) || e.key}</span>
                  <span className="triage-item-sub">/{e.key}{e.visibility === 'unlisted' ? ` · ${t('site.home.unlisted')}` : ''}{typeof e.meta.virtue === 'string' && e.meta.virtue ? ` · ${e.meta.virtue}` : ''}</span>
                </Link>
                <Link href={`/site/edit/${e.id}`} className="site-row-live" data-testid="row-live-edit">
                  <MonitorSmartphone size={16} aria-hidden="true" />{t('site.home.rowLiveEdit')}<span className="sr-only">{t('site.home.rowLiveEditSr', { title: pick(e.latest_title, lang, lang) || e.key })}</span></Link>
                {school.isAdmin && box === 'story' && <EntryPublishControl id={e.id}
                  title={pick(e.latest_title, lang, lang) || e.key} latestVersion={e.latest_version} liveVersion={e.live_version} />}
              </li>
            ))}
          </ul>
          {list.length === 0 && <p className="triage-empty">{settings ? t('site.home.emptyList') : t('site.home.needSettings')}</p>}
          {archivedList.length > 0 && (
            <details className="triage-archive" data-testid="archive-box" open={!!selected?.entry.archived_at}>
              <summary>{t('site.home.archiveBox', { n: archivedList.length })}</summary>
              <ul>{archivedList.map((e) => (
                <li key={e.id}><Link href={href(box, e.id)} className="triage-item" aria-current={e.id === selected?.entry.id ? 'true' : undefined}>
                  <span className="triage-item-title">{pick(e.latest_title, lang, lang) || e.key}</span><span className="triage-item-sub">/{e.key} · {t('site.home.archived')}</span>
                </Link></li>))}</ul>
            </details>
          )}
        </section>
        <section className="site-hub-detail" aria-label={t('site.home.editAria')}>
          {selected
            ? <>
              <nav className="site-view-switch" aria-label={t('site.home.viewSwitch')} data-testid="view-switch">
                <span aria-current="page">{t('site.home.editByField')}</span>
                <Link href={`/site/edit/${selected.entry.id}`} data-testid="live-edit-link"><MonitorSmartphone size={16} aria-hidden="true" />{t('site.home.editOnScreen')}</Link>
              </nav>
              {school.isAdmin && <ArchiveControl id={selected.entry.id} archived={!!selected.entry.archived_at} live={!!selected.liveVersionId} />}
              <EntryEditor key={selected.entry.id} detail={JSON.parse(JSON.stringify(selected))}
                langs={settings?.langs ?? ['ko']} defaultLang={settings?.default_lang ?? 'ko'} canPublish={school.isAdmin} assets={JSON.parse(JSON.stringify(assets))}
                menuParents={entries.filter((e) => e.kind === 'page' && e.visibility === 'public' && e.key !== 'home' && e.key !== 'news' && e.id !== selected.entry.id && !e.archived_at).map((e) => ({ key: e.key, title: e.latest_title[settings?.default_lang ?? 'ko'] || Object.values(e.latest_title)[0] || e.key }))}
                publicHref={settings?.is_open ? `${publicUrl}${box === 'page' ? (selected.entry.key === 'home' ? '' : `/p/${selected.entry.key}`) : box === 'news' ? `/news/${selected.entry.key}` : `/stories/${selected.entry.key}`}` : null} /></>
            : box === 'page' && hub.homeId
              // 155차: 쪽 내용은 '홈페이지 수정'(화면 편집)에서 고친다. 이 탭은 쪽 만들기·주소·메뉴 위치·보관을 맡는다
              ? <EmptyState title={t('site.home.pagePickTitle')} action={<Link className="btn btn-primary btn-sm" href={`/site/edit/${hub.homeId}`}>{t('site.hub.edit')}</Link>}>{t('site.home.pagePickBody')}</EmptyState>
              : <EmptyState title={t('site.home.pickTitle')}>{t('site.home.pickBody')}</EmptyState>}
        </section>
      </div>
      <TriageKeys hrefs={list.map((e) => href(box, e.id))} current={selected ? href(box, selected.entry.id) : null} />
    </div>
  );
}
