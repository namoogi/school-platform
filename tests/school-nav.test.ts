/** 145차: 학교 메뉴는 켜진 기능마다 묶음 하나(홈 · 학사 · 홈페이지 · 학교). 홈페이지만 쓰는 학교에 '학사'가 보이지 않는다 */
import { describe, expect, it } from 'vitest';
import { schoolNav } from '@/components/Shell';
import { baseT } from '@/lib/i18n/base';

const nav = (modules: string[], isAdmin = true) =>
  schoolNav(baseT, { modules, isAdmin, isPlatformAdmin: false }).map((g) => [g.label, g.items.map((i) => i.href)] as const);

describe('학교 메뉴 묶음', () => {
  it('홈페이지만: 홈 · 홈페이지 · 학교(3개), 학사 묶음·학사 업무 이름 없음', () => {
    expect(nav(['homepage'])).toEqual([['홈', ['/home']], ['홈페이지', ['/site']], ['학교', ['/settings', '/apps']]]);
    const home = schoolNav(baseT, { modules: ['homepage'], isAdmin: true, isPlatformAdmin: false })[0].items[0];
    expect(home.title).toBe('홈 · 오늘의 업무');
  });

  it('홈페이지 + 자료: 자료 첨부·관리자 확인은 홈 묶음에', () => {
    expect(nav(['homepage', 'intake'])).toEqual([['홈', ['/home', '/intake', '/review']], ['홈페이지', ['/site']], ['학교', ['/settings', '/apps']]]);
  });

  it('학사만: 홈 · 학사(관리자 9개) · 학교, 첫 메뉴는 오늘의 학사 업무', () => {
    const g = nav(['records']);
    expect(g.map(([l]) => l)).toEqual(['홈', '학사', '학교']);
    expect(g[1][1]).toEqual(['/academics', '/people', '/courses', '/grades', '/attendance', '/documents', '/packages', '/records', '/requests']);
    expect(schoolNav(baseT, { modules: ['records'], isAdmin: true, isPlatformAdmin: false })[0].items[0].title).toBe('홈 · 오늘의 학사 업무');
  });

  it('둘 다: 홈 · 학사 · 홈페이지 · 학교 순서', () => {
    expect(nav(['intake', 'records', 'homepage']).map(([l]) => l)).toEqual(['홈', '학사', '홈페이지', '학교']);
  });

  it('교사: 기록 마감·기록 요청·학교 설정·학교 앱이 없다', () => {
    const g = nav(['records', 'homepage'], false);
    expect(g.map(([l]) => l)).toEqual(['홈', '학사', '홈페이지']);
    expect(g[1][1]).not.toContain('/records');
    expect(g[1][1]).not.toContain('/requests');
  });
});
