// 135차: 여러 쪽 템플릿의 하위 메뉴는 별도 쪽이다(구역으로 내려가지 않는다). 한 쪽 구조만 구역 차례를 쓴다
import { describe, expect, it } from 'vitest';
import { SITE_TEMPLATES } from '@/lib/site-templates';
import { samplePages } from '@/lib/site-template-samples';
import { splitSubmenuPages } from '@/lib/site-template-split';
<<<<<<< HEAD
import { TEMPLATE_EXTRAS } from '@/lib/site-template-extras';
=======
>>>>>>> origin/main
import { effectiveLayout, subpagesOf } from '@/lib/site-shared';
import { validateContent, type Block } from '@/lib/site';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { SiteBlocks } from '@/components/site/SiteRenderer';

const anchorsOf = (blocks: Block[]) => blocks.filter((b) => (b as { anchor?: string }).anchor);
const hrefs = (v: unknown, out: string[] = []): string[] => {
  if (Array.isArray(v)) v.forEach((x) => hrefs(x, out));
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { if (k === 'href' && typeof x === 'string') out.push(x); else hrefs(x, out); }
  return out;
};

describe('하위 메뉴 = 별도 쪽', () => {
  it('여러 쪽 템플릿에는 메뉴 주소(구역 하위 메뉴)가 남지 않고, 하위 쪽마다 상위 쪽이 있다', () => {
    for (const t of SITE_TEMPLATES.filter((x) => x.nav !== 'onepage')) {
      const keys = new Set(t.pages.map((p) => p.key));
      expect(keys.size, t.key).toBe(t.pages.length);
      for (const p of t.pages) {
        expect(anchorsOf(p.content.blocks), `${t.key}/${p.key}`).toEqual([]);
        validateContent(p.content as never);
        const parent = p.content.menu?.parent;
        if (parent && parent !== 'news') {
          const up = t.pages.find((x) => x.key === parent);
          expect(up, `${t.key}/${p.key} → ${parent}`).toBeTruthy();
          expect(up!.content.menu?.parent, '한 단계만').toBeFalsy();
        }
      }
      expect(t.pages.some((p) => p.content.menu?.parent && p.content.menu.parent !== 'news'), t.key).toBe(true);
    }
  });
  it('상위 쪽 맨 앞에 하위 쪽 바로 가기가 있고, 옛 "쪽#구역" 링크는 새 쪽 주소로 바뀐다', () => {
    for (const t of SITE_TEMPLATES.filter((x) => x.nav !== 'onepage')) {
      // 원본에서 메뉴 주소 구역이 있던 상위 쪽(나눈 쪽)
      const src = t.source ?? [];
      const split = new Set(src.filter((x) => x.key !== 'home' && !x.content.menu?.parent
        && (anchorsOf(x.content.blocks).length || src.some((c) => c.content.menu?.parent === x.key))).map((x) => x.key));
      expect(split.size, t.key).toBeGreaterThan(0);
      for (const p of t.pages.filter((x) => split.has(x.key))) {
        // 링크를 박지 않은 '하위 쪽 바로 가기' 블록 — 그릴 때 공개된 하위 쪽을 찾는다.
        // 140차: 남는 구역이 없던 상위 쪽은 그 앞에 여는 글(안내 자리)이 하나 온다
        const b = p.content.blocks;
        const at = b[0].type === 'subpages' ? 0 : 1;
        if (at === 1) expect(b[0], `${t.key}/${p.key}`).toMatchObject({ type: 'section', template: 'text' });
        expect(b[at], `${t.key}/${p.key}`).toEqual({ type: 'subpages' });
      }
      // 140차: 하위 쪽 = 본 구역 → '함께 보기'(형제 쪽) → 문의 안내(홈의 주요 단추)
      const visit = t.pages.find((p) => p.key === 'home')!.content.site?.visit;
      for (const p of t.pages.filter((x) => x.content.menu?.parent)) {
        const [more, ask] = p.content.blocks.slice(-2);
        expect(more, `${t.key}/${p.key}`).toMatchObject({ type: 'subpages', title: { ko: '함께 보기' } });
        expect(ask, `${t.key}/${p.key}`).toMatchObject({ type: 'section', template: 'cta', ...(visit ? { button: { href: visit.href } } : {}) });
      }
      for (const pages of [t.pages.map((p) => p.content), Object.values(samplePages(t))]) {
        expect(hrefs(pages).filter((h) => /^\/p\/[a-z0-9-]+#/.test(h)), t.key).toEqual([]);
      }
    }
    const story = SITE_TEMPLATES.find((t) => t.key === 'story')!;
    expect(hrefs(story.pages.find((p) => p.key === 'home')!.content)).toContain('/p/community-day');
  });
  it('하위 쪽의 구역 제목은 남기고(표 설명·제목 구조), 화면에서 쪽 제목과 겹치는 제목만 감춘다', () => {
    const story = SITE_TEMPLATES.find((t) => t.key === 'story')!;
    const grades = story.pages.find((p) => p.key === 'learning-grades')!.content;
    expect((grades.blocks[0] as { title?: { ko?: string } }).title?.ko).toBe('학년별 배움');
    const html = renderToStaticMarkup(createElement(SiteBlocks, { content: grades, lang: 'ko', fallback: 'ko', assetUrl: () => '' }));
    expect(html).toContain('<h2 class="site-h2 sr-only">학년별 배움</h2>');
    expect(html).toContain('<caption class="sr-only">학년별 배움</caption>');
    const other = renderToStaticMarkup(createElement(SiteBlocks, { content: { ...grades, title: { ko: '다른 제목' } }, lang: 'ko', fallback: 'ko', assetUrl: () => '' }));
    expect(other).toContain('<h2 class="site-h2">학년별 배움</h2>');
    // 상위 쪽·직접 만든 쪽(상위 메뉴 없음)은 제목이 같아도 그대로 보인다
    const top = renderToStaticMarkup(createElement(SiteBlocks, { content: { ...grades, menu: undefined }, lang: 'ko', fallback: 'ko', assetUrl: () => '' }));
    expect(top).toContain('<h2 class="site-h2">학년별 배움</h2>');
    // 신청 칸은 제목을 떼어 기본 제목을 쓴다
    const apply = story.pages.find((p) => p.key === 'admission-apply')!.content.blocks[0] as { type: string; title?: unknown };
    expect(apply.type).toBe('inquiry');
    expect(apply.title).toBeUndefined();
  });
  it('프로젝트형: 원래 하위 쪽(학생 작품)만 있는 상위 쪽에도 바로 가기가 붙는다', () => {
    const project = SITE_TEMPLATES.find((t) => t.key === 'project')!;
    expect(project.pages.find((p) => p.key === 'projects')!.content.blocks[0]).toEqual({ type: 'subpages' });
  });
  it('하위 쪽 바로 가기는 공개된 하위 쪽(메뉴 재료)만 그리고, 없으면 그리지 않는다. 이미 하위인 쪽은 하위 쪽이 없다', () => {
    const nav = [{ key: 'about', title: { ko: '학교 소개' } }, { key: 'about-way', title: { ko: '오시는 길' }, parent: 'about' },
      { key: 'other', title: { ko: '다른 쪽' } }, { key: 'kid', title: { ko: '손주' }, parent: 'about-way' }];
    expect(subpagesOf(nav, 'about')).toEqual([{ href: '/p/about-way', title: { ko: '오시는 길' } }]);
    expect(subpagesOf(nav, 'about-way')).toEqual([]);
    const content = { title: { ko: '학교 소개' }, blocks: [{ type: 'subpages' } as Block] };
    const html = renderToStaticMarkup(createElement(SiteBlocks, { content, lang: 'ko', fallback: 'ko', assetUrl: () => '', subpages: subpagesOf(nav, 'about') }));
    expect(html).toContain('data-variant="quicklinks"');
    expect(html).toContain('href="/p/about-way"');
    expect(html).not.toContain('/p/other');
    expect(renderToStaticMarkup(createElement(SiteBlocks, { content, lang: 'ko', fallback: 'ko', assetUrl: () => '' }))).not.toContain('<section');
    expect(validateContent(content as never).blocks[0]).toEqual({ type: 'subpages' });
  });
  it('140차: 하위 쪽의 바로 가기는 같은 묶음의 다른 쪽(자기 쪽·상위 쪽 빼고), 상위 쪽은 하위 쪽을 보인다', () => {
    const nav = [{ key: 'about', title: { ko: '소개' } }, { key: 'about-a', title: { ko: 'A' }, parent: 'about' }, { key: 'about-b', title: { ko: 'B' }, parent: 'about' }, { key: 'news', title: { ko: '소식' } }];
    expect(subpagesOf(nav, 'about').map((x) => x.href)).toEqual(['/p/about-a', '/p/about-b']);
    expect(subpagesOf(nav, 'about-a').map((x) => x.href)).toEqual(['/p/about-b']);
    expect(subpagesOf(nav, 'news')).toEqual([]);
    expect(subpagesOf(nav, 'about-a', { layout: 'side' })).toEqual([]); // 옆 메뉴형은 왼쪽 메뉴가 같은 일을 한다
    expect(subpagesOf(nav, 'about', { layout: 'side' }).length).toBe(2);
    // 학사 기본·새벽빛은 옆 메뉴를 그리지 않으므로 저장된 값이 'side'여도 '함께 보기'를 남긴다
    expect(effectiveLayout('campus', 'side')).toBeUndefined();
    expect(effectiveLayout('clear', 'side')).toBe('side');
    expect(effectiveLayout('clear', 'side', true)).toBeUndefined();
    expect(subpagesOf(nav, 'about-a', { layout: effectiveLayout('dawn', 'side') }).length).toBe(1);
    // 소식 아래 하위 쪽: 소식이 있으면 옆 메뉴 묶음(소식)이 그려지므로 빼고, 소식이 없으면 맨 위로 올라가므로 남긴다
    const withNews = [...nav, { key: 'letters', title: { ko: '가정통신문' }, parent: 'news' }, { key: 'prayer', title: { ko: '기도' }, parent: 'news' }];
    expect(subpagesOf(withNews, 'letters', { layout: 'side', hasNews: true })).toEqual([]);
    expect(subpagesOf(withNews, 'letters', { layout: 'side', hasNews: false }).map((x) => x.href)).toEqual(['/p/prayer']);
    // 상위 쪽이 공개되지 않으면 옆 메뉴 묶음이 없으므로 '함께 보기'를 남긴다
    expect(subpagesOf(nav.filter((n) => n.key !== 'about'), 'about-a', { layout: 'side' }).map((x) => x.href)).toEqual(['/p/about-b']);
    const html = renderToStaticMarkup(createElement(SiteBlocks, { content: { title: { ko: 'A' }, blocks: [{ type: 'subpages', title: { ko: '함께 보기' } }] }, lang: 'ko', fallback: 'ko', assetUrl: () => '', subpages: subpagesOf(nav, 'about-a') }));
    expect(html).toContain('함께 보기');
    expect(html).toContain('/p/about-b');
  });
<<<<<<< HEAD
  it('142차: 같은 메뉴 주소의 구역은 한 하위 쪽에 차례대로 모이고, 더한 구역(핵심 쪽 보강)이 그 하위 쪽에 들어간다', () => {
    const sec = (anchor: string, ko: string): Block => ({ type: 'section', template: 'text', title: { ko }, anchor } as Block);
    const { pages, moves } = splitSubmenuPages([
      { kind: 'page', key: 'home', sort: 0, content: { title: { ko: '홈' }, blocks: [] } },
      { kind: 'page', key: 'about', sort: 1, content: { title: { ko: '소개' }, blocks: [sec('a', '가'), sec('b', '나'), sec('a', '가 더')] } },
    ]);
    const a = pages.find((p) => p.key === 'about-a')!;
    expect(a.content.blocks.slice(0, 2).map((b) => (b as { title?: { ko?: string } }).title?.ko)).toEqual(['가', '가 더']);
    expect(a.content.title).toEqual({ ko: '가' });
    expect(moves.get('about:2')).toEqual(['about-a', 1]);
    let added = 0;
    for (const [key, byPage] of Object.entries(TEMPLATE_EXTRAS)) {
      const t = SITE_TEMPLATES.find((x) => x.key === key)!;
      for (const [page, blocks] of Object.entries(byPage)) for (const b of blocks) {
        const child = t.pages.find((p) => p.key === `${page}-${(b as { anchor: string }).anchor}`);
        expect(child, `${key}/${page}#${(b as { anchor: string }).anchor}`).toBeTruthy();
        const title = (b as { title?: { ko?: string } }).title?.ko;
        expect(child!.content.blocks.some((x) => (x as { title?: { ko?: string } }).title?.ko === title), `${key}/${child!.key}`).toBe(true);
        added++;
      }
    }
    expect(added).toBeGreaterThanOrEqual(25);
  });
=======
>>>>>>> origin/main
  it('한 쪽 구조(single·138차 kinder-one·mission-one)는 구역 차례를 그대로 쓴다', () => {
    const ones = SITE_TEMPLATES.filter((t) => t.nav === 'onepage');
    expect(ones.map((t) => t.key)).toEqual(['single', 'kinder-one', 'mission-one']);
    for (const t of ones) {
      expect(t.source, t.key).toBeUndefined();
      expect(t.pages.map((p) => p.key), t.key).toEqual(['home']);
      expect(anchorsOf(t.pages[0].content.blocks).length, t.key).toBeGreaterThan(0);
    }
  });
  it('하위 쪽 주소는 늘 상위-메뉴주소이고(여러 템플릿을 써도 다른 묶음과 겹치지 않음), 홈·하위 쪽은 나누지 않는다', () => {
    const sec = (anchor: string): Block => ({ type: 'section', template: 'text', title: { ko: anchor }, anchor } as Block);
    const { pages } = splitSubmenuPages([
      { kind: 'page', key: 'home', sort: 0, content: { title: { ko: '홈' }, blocks: [sec('top')] } },
      { kind: 'page', key: 'about', sort: 1, content: { title: { ko: '소개' }, blocks: [sec('about'), sec('way')] } },
      { kind: 'page', key: 'note', sort: 2, content: { title: { ko: '알림' }, blocks: [sec('x')], menu: { parent: 'news' } } },
    ]);
    expect(pages.map((p) => [p.key, p.content.menu?.parent ?? null])).toEqual([['home', null], ['about', null], ['about-about', 'about'], ['about-way', 'about'], ['note', 'news']]);
    expect(pages.flatMap((p) => anchorsOf(p.content.blocks))).toEqual([]);
  });
});
