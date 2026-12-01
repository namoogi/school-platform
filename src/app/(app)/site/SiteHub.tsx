import Link from 'next/link';
import { BookHeart, Bot, ExternalLink, FileText, Inbox, LayoutTemplate, Megaphone, PencilRuler, Settings2, type LucideIcon } from 'lucide-react';
import { PageHeader, StatusBadge } from '@/components/ui';
import { hostForSlug } from '@/lib/site-hosts';
import { listEntries, type SiteSettings } from '@/lib/site';
import { listAgentTokens, tokenAlerts } from '@/lib/agent';
import type { I18n } from '@/lib/i18n/server';

/**
 * 155차(2026-11-29 사용자 지시 '홈페이지 관리 구조·디자인이 낡고 공간이 비효율'): 학교 홈페이지 관리의 공통 머리.
 * 제목 + 주요 단추(홈페이지 수정 · 공개 홈페이지) + 위쪽 탭(쪽 · 소식 · 성품 동화 · 방문·상담 · 템플릿 · 설정 · AI 연결).
 * /site, /site/inquiries, /site/templates 가 같은 머리를 쓴다.
 */
export type HubTab = 'page' | 'news' | 'story' | 'inquiries' | 'templates' | 'settings' | 'ai';

type Db = Parameters<typeof listEntries>[0];
type School = { id: string; isAdmin: boolean; modules: string[] };

export type HubData = {
  settings: SiteSettings | null;
  counts: { page: number; news: number; story: number };
  homeId: string | null;
  newInquiries: number;
  tokenAlerts: number;
  stories: boolean;
  isAdmin: boolean;
};

/** 머리에 필요한 값(쪽·소식·동화 수, 새 신청 수, 작업 토큰 알림 수). 신청·토큰은 학교 관리자만(RLS도 관리자만) */
export async function loadHub(db: Db, school: School, settings: SiteSettings | null, entries?: Awaited<ReturnType<typeof listEntries>>): Promise<HubData> {
  const list = (entries ?? await listEntries(db, school.id)).filter((e) => !e.archived_at);
  const count = (k: string) => list.filter((e) => e.kind === k).length;
  let newInquiries = 0;
  let alerts = 0;
  if (school.isAdmin) {
    newInquiries = Number((await db.query(`select count(*) as n from public.site_inquiries where school_id = $1 and status = 'new'`, [school.id])).rows[0].n);
    const a = tokenAlerts(await listAgentTokens(db, school.id));
    alerts = a.soon.length + a.stale.length;
  }
  return {
    settings, counts: { page: count('page'), news: count('news'), story: count('story') },
    homeId: list.find((e) => e.kind === 'page' && e.key === 'home')?.id ?? null,
    newInquiries, tokenAlerts: alerts, stories: school.modules.includes('stories'), isAdmin: school.isAdmin,
  };
}

export function SiteHub({ data, current, t }: { data: HubData; current: HubTab; t: I18n['t'] }) {
  const { settings } = data;
  // 47차: 학교 자체 주소가 연결돼 있으면 그 주소를 보인다
  const ownHost = settings ? hostForSlug(settings.public_slug) : null;
  const publicUrl = settings ? (ownHost ? `https://${ownHost}` : `/s/${settings.public_slug}`) : null;
  const tabs: { key: HubTab; href: string; icon: LucideIcon; label: string; count?: number; tone?: 'warn'; testid?: string }[] = [
    { key: 'page', href: '/site?box=page', icon: FileText, label: t('site.kind.page'), count: data.counts.page },
    { key: 'news', href: '/site?box=news', icon: Megaphone, label: t('site.kind.news'), count: data.counts.news },
    ...(data.stories ? [{ key: 'story' as const, href: '/site?box=story', icon: BookHeart, label: t('site.kind.story'), count: data.counts.story }] : []),
    ...(data.isAdmin ? [{ key: 'inquiries' as const, href: '/site/inquiries', icon: Inbox, label: t('site.home.inquiries'), count: data.newInquiries || undefined, tone: 'warn' as const, testid: 'site-inquiries-link' }] : []),
    { key: 'templates', href: '/site/templates', icon: LayoutTemplate, label: t('site.hub.templates'), testid: 'site-templates-link' },
    ...(data.isAdmin ? [
      { key: 'settings' as const, href: '/site?box=settings', icon: Settings2, label: t('site.home.settings') },
      { key: 'ai' as const, href: '/site?box=ai', icon: Bot, label: t('site.hub.ai'), count: data.tokenAlerts || undefined, tone: 'warn' as const },
    ] : []),
  ];
  return (
    <PageHeader title={t('site.home.title')} description={t('site.home.lead')}
      status={settings ? <StatusBadge tone={settings.is_open ? 'success' : 'neutral'}>{settings.is_open ? t('site.home.open') : t('site.home.closed')}</StatusBadge> : undefined}
      actions={<>
        {publicUrl && settings!.is_open && <Link className="btn btn-sm" href={publicUrl} target="_blank" data-testid="public-link">
          <ExternalLink size={16} aria-hidden="true" />{t('site.home.openPublic')}{ownHost ? ` · ${ownHost}` : ''}</Link>}
        {data.homeId && <Link className="btn btn-primary btn-sm" href={`/site/edit/${data.homeId}`} data-testid="site-home-live-edit">
          <PencilRuler size={16} aria-hidden="true" />{t('site.hub.edit')}</Link>}
      </>}>
      <nav className="tabs site-hub-tabs" aria-label={t('site.home.boxesNav')} data-testid="site-tabs">
        {tabs.map((x) => {
          const Icon = x.icon;
          return (
            <Link key={x.key} href={x.href} aria-current={x.key === current ? 'page' : undefined} data-testid={x.testid}>
              <Icon size={16} aria-hidden="true" />{x.label}
              {x.count !== undefined && <span className="count" data-tone={x.tone}>{x.count}</span>}
            </Link>
          );
        })}
      </nav>
    </PageHeader>
  );
}
