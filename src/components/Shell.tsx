import Link from 'next/link';
import { Theme } from '@radix-ui/themes';
import { Bell, LogOut } from 'lucide-react';
import { Nav, type NavGroup } from './Nav';
import { LeaveSchoolButton, SchoolSwitcher } from './SchoolSwitcher';
import { UiControls } from './UiControls';
import { ChatDock } from './ChatDock';
import { LanguageSwitcher } from './LanguageSwitcher';
import { I18nProvider } from './I18nProvider';
import type { UiChoice, UiScope } from '@/lib/ui-shared';
import type { I18n } from '@/lib/i18n/server';
import type { MsgKey } from '@/lib/i18n/catalog';

type T = I18n['t'];

export type ShellAccount = { name: string; isPlatformAdmin: boolean };
export type ShellSchool = { id: string; name: string; status: string };

/**
 * 앱 셸: 왼쪽 메뉴 + 상단 막대(학교 전환 · 화면 선택 · 알림 · 계정) + 본문.
 * 25차(ADR 0006) 학사 업무형이 학교 기본, 26차(ADR 0007) 분석 대시보드형이 전체 관리 기본.
 * 형식은 data-ui, 명암은 data-mode로 바꾸며 같은 마크업을 CSS 토큰·배치로 다르게 그린다.
 */
export function Shell({ i18n, account, current, schools, groups, roleLabel, inSchoolAsPlatform, inspector = false, alerts, ui, chat, timeZone, children }: {
  /** ADR 0037: 화면 언어. 셸 글자는 여기서, 안쪽 브라우저 부품은 I18nProvider 로 같은 사전을 쓴다 */
  i18n: I18n;
  account: ShellAccount; current: ShellSchool | null; schools: ShellSchool[]; groups: NavGroup[];
  roleLabel: string; inSchoolAsPlatform?: boolean;
  /** 관제 세션 계정(전체 관리자, ADR 0024) */
  inspector?: boolean; alerts?: { count: number; href: string } | null;
  /** 26차(ADR 0007): 사용자가 고른 화면 형식·명암. 데이터와 무관하게 셸과 토큰만 바꾼다 */
  ui: { scope: UiScope; choice: UiChoice };
  /** 41차(ADR 0017): 어디서나 여는 대화창. platform = 모든 대화, school = 그 학교 대화(학교 관리자) */
  chat?: 'platform' | 'school' | null; children: React.ReactNode;
  /** 156차: 지금 학교의 시간대(학교 밖이면 비움 → 플랫폼 시간대) */ timeZone?: string;
}) {
  const { t } = i18n;
  return (
    <I18nProvider value={{ lang: i18n.lang, dir: i18n.dir, dict: i18n.dict, languages: i18n.languages.filter((l) => l.active).map((l) => ({ code: l.code, native_name: l.native_name })), timeZone }}>
    {/* ADR 0045: Radix Themes. 명암은 화면 선택을 따르고, 색·서체·높이는 globals.css 가 우리 토큰으로 덮는다(.app 안에서 다시 정의) */}
    <Theme appearance={ui.choice.mode === 'dark' ? 'dark' : 'light'} accentColor={ui.choice.ui === 'analytics' ? 'blue' : 'teal'}
      grayColor={ui.choice.ui === 'analytics' ? 'slate' : 'sand'} radius="medium" scaling="100%" panelBackground="solid" hasBackground={false}>
    <div className="app" data-ui={ui.choice.ui} data-mode={ui.choice.mode} data-scope={ui.scope} lang={i18n.lang} dir={i18n.dir}>
      <a className="skip-link" href="#content">{t('shell.skipToContent')}</a>
      <aside className="sidebar" aria-label={t('shell.menu')}>
        <Link className="brand" href="/" aria-label={t('shell.homeLink')}><span className="brand-mark" aria-hidden="true">學</span></Link>
        <Nav groups={groups} />
      </aside>
      <header className="topbar top">
        <SchoolSwitcher current={current} schools={schools} platform={account.isPlatformAdmin} />
        {inSchoolAsPlatform && (inspector
          ? <span className="impersonation" data-testid="inspector-banner">{t('shell.inspectorBanner')} <LeaveSchoolButton /></span>
          : <span className="impersonation">{t('shell.platformViewBanner')} <LeaveSchoolButton /></span>)}
        <div className="topbar-spacer" />
        <div className="topbar-right">
          {chat && <ChatDock scope={chat} />}
          <LanguageSwitcher />
          <UiControls scope={ui.scope} initial={ui.choice} />
          {alerts && (
            <Link className="bell" href={alerts.href}>
              <Bell size={20} aria-hidden="true" />
              {/* 보이는 숫자가 접근 이름에 그대로 들어가게 한다 (WCAG 2.5.3) */}
              {alerts.count > 0
                ? <><span className="sr-only">{t('shell.alertsPending')}</span><span className="bell-count">{alerts.count}</span><span className="sr-only">{t('shell.alertsUnit')}</span></>
                : <span className="sr-only">{t('shell.alertsNone')}</span>}
            </Link>
          )}
          <span className="account"><span className="avatar" aria-hidden="true">{account.name.slice(0, 1)}</span>
            <span className="account-name"><b>{account.name}</b>{roleLabel}</span></span>
          <form method="post" action="/api/logout"><button type="submit" className="btn btn-ghost btn-sm logout-btn" title={t('shell.logout')}><LogOut size={16} aria-hidden="true" /><span className="logout-text">{t('shell.logout')}</span></button></form>
        </div>
      </header>
      <div className="content" id="content">
        <main className="content-inner">{children}</main>
      </div>
    </div>
    </Theme>
    </I18nProvider>
  );
}

/** 메뉴 한 줄: 짧은 이름·화면 이름 모두 사전에서(nav.<이름>, nav.<이름>.title) */
const item = (t: T, href: string, name: string, count?: number) =>
  ({ href, label: t(`nav.${name}` as MsgKey), title: t(`nav.${name}.title` as MsgKey), ...(count !== undefined ? { count } : {}) });

/**
 * 학교 메뉴. 켜진 기능(라이선스 modules)마다 묶음 하나: 홈 · 학사 · 홈페이지 · 학교(145차, 선생님 "개선안대로 진행하자").
 * 홈페이지만 쓰는 학교에 '학사' 묶음·'오늘의 학사 업무'가 보이지 않게, 첫 메뉴 이름도 학사가 켜졌을 때만 '학사 업무'로 쓴다.
 */
export function schoolNav(t: T, school: { modules: string[]; isAdmin: boolean; isPlatformAdmin: boolean }, counts: { openQuestions?: number } = {}): NavGroup[] {
  const records = school.modules.includes('records');
  const home: NavGroup['items'] = [{ ...item(t, '/home', 'home'), title: t(records ? 'nav.home.title' : 'nav.home.titleGeneral') }];
  // 자료 첨부·관리자 확인은 학사·홈페이지 어디에나 쓰는 자료 정리라 홈 묶음에 둔다
  if (school.modules.includes('intake')) home.push(item(t, '/intake', 'intake'), item(t, '/review', 'review', counts.openQuestions));
  const groups: NavGroup[] = [{ label: t('nav.group.home'), items: home }];
  if (records) {
    const academic = [item(t, '/academics', 'academics'), item(t, '/people', 'people'), item(t, '/courses', 'courses'), item(t, '/grades', 'grades'), item(t, '/attendance', 'attendance'), item(t, '/documents', 'documents'), item(t, '/packages', 'packages')];
    if (school.isAdmin) academic.push(item(t, '/records', 'records'), item(t, '/requests', 'requests'));
    groups.push({ label: t('nav.group.work'), items: academic });
  }
  if (school.modules.includes('homepage')) groups.push({ label: t('nav.group.site'), items: [item(t, '/site', 'site')] });
  // 150차(ADR 0057): 학교가 만든 별관 앱 등록은 학교 묶음에(학사·홈페이지 어느 쪽과도 잇는다)
  if (school.isAdmin) groups.push({ label: t('nav.group.school'), items: [item(t, '/settings', 'settings'), item(t, '/apps', 'apps')] });
  if (school.isPlatformAdmin) groups.push(platformGroup(t));
  return groups;
}

export function platformGroup(t: T): NavGroup {
  return {
    label: t('nav.group.platform'), items: [
      item(t, '/admin', 'admin'), item(t, '/admin/integrations', 'integrations'), item(t, '/admin/control', 'control'),
      item(t, '/admin/usage', 'usage'), item(t, '/admin/baseline', 'baseline'), item(t, '/admin/lab', 'lab'),
      item(t, '/admin/placements', 'placements'), item(t, '/admin/languages', 'languages'), item(t, '/admin/design', 'design'),
    ],
  };
}

export function roleTag(t: T, school: { role: string | null; isPlatformAdmin: boolean }) {
  return school.role === 'admin' ? t('role.admin') : school.role === 'teacher' ? t('role.teacher') : school.isPlatformAdmin ? t('role.platformAdmin') : '';
}
