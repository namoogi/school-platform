// 135차: 여러 쪽 템플릿의 하위 메뉴는 '쪽 안의 구역'이 아니라 별도 쪽으로 간다(2026-11-28 선생님 결정).
// 템플릿 원본은 구역에 메뉴 주소(anchor)를 단 채로 쓰고, 이 함수가 메뉴 주소가 있는 구역마다
// 상위 쪽(menu.parent)을 가리키는 하위 쪽을 만든다. 상위 쪽에는 메뉴 주소 없는 구역과 '하위 쪽 바로 가기'가 남는다.
// 홈·이미 하위인 쪽(한 단계만)은 쪽을 나누지 않고 메뉴 주소만 뗀다. 한 쪽 구조 템플릿(single)은 이 함수를 쓰지 않는다.
import type { Block, Content, LText } from './site-shared';

export type SplitPage = { kind: 'page'; key: string; sort: number; content: Content };
/** 옛 위치 `쪽:구역 번호` → 새 위치 [쪽, 구역 번호] (빈 칸·예시 사진 경로를 옮길 때 쓴다) */
export type Moves = Map<string, [string, number]>;

const titleOf = (b: Block): LText | undefined =>
  b.type === 'heading' ? b.text : 'title' in b ? (b.title as LText | undefined) : undefined;
const withoutAnchor = (b: Block): Block => { const { anchor: _drop, ...rest } = b as Block & { anchor?: string }; void _drop; return rest as Block; };

// 140차(2026-11-28 사용자 지시 '쪽 내용과 구성을 더 채우자', 선택 A): 나눈 쪽에 공통 구성을 붙인다.
// 하위 쪽 = 본 구역 → '함께 보기'(같은 묶음의 다른 쪽, 그릴 때 찾음) → 문의 안내. 구역이 없던 상위 쪽 = 소개 글 → 하위 쪽 바로 가기.
// 글은 템플릿 언어(쪽 제목에 있는 언어)마다 둔다. 문의 단추는 홈의 주요 행동 단추(site.visit)를 그대로 쓴다.
type Lng = 'ko' | 'en' | 'th';
const WORDS: Record<'more' | 'askTitle' | 'ask', Record<Lng, string>> = {
  more: { ko: '함께 보기', en: 'See also', th: 'ดูเพิ่มเติม' },
  askTitle: { ko: '더 궁금한 점이 있으신가요?', en: 'Still have questions?', th: 'มีคำถามเพิ่มเติมไหม' },
  ask: { ko: '[하위 쪽 문의 안내 한 줄]', en: '[One line on how to ask us]', th: '[ช่องทางสอบถามหนึ่งบรรทัด]' },
};
const langsOf = (t: LText): Lng[] => (['ko', 'en', 'th'] as Lng[]).filter((l) => typeof (t as Record<string, unknown>)[l] === 'string');
const say = (k: keyof typeof WORDS, langs: Lng[]): LText => Object.fromEntries(langs.map((l) => [l, WORDS[k][l]])) as LText;
const introOf = (title: LText, langs: Lng[]): LText =>
  Object.fromEntries(langs.map((l) => {
    const name = (title as Record<string, string>)[l] ?? '';
    return [l, l === 'ko' ? `[${name}: 여는 글 두 문장]` : l === 'en' ? `[${name}: two opening sentences]` : `[${name}: สองประโยคเปิด]`];
  })) as LText;

export function splitSubmenuPages(pages: SplitPage[]): { pages: SplitPage[]; moves: Moves } {
  const taken = new Set(pages.map((p) => p.key));
  const visit = pages.find((p) => p.key === 'home')?.content.site?.visit;
  // 하위 쪽 끝: '함께 보기' + 문의 안내
  const tailOf = (title: LText): Block[] => {
    const langs = langsOf(title);
    return [
      { type: 'subpages', title: say('more', langs) },
      { type: 'section', template: 'cta', title: say('askTitle', langs), body: say('ask', langs), ...(visit ? { button: { label: visit.label, href: visit.href } } : {}) },
    ];
  };
  const moves: Moves = new Map();
  const hrefOf = new Map<string, string>(); // '/p/쪽#주소' → '/p/새 쪽'
  const out: SplitPage[] = [];
  let sort = 0;
  for (const p of pages) {
    const blocks = p.content.blocks;
    const anchored = blocks.map((b, i) => ({ b, i })).filter(({ b }) => (b as { anchor?: string }).anchor);
    const nested = p.key === 'home' || Boolean(p.content.menu?.parent);
    const existingKids = pages.filter((x) => x.content.menu?.parent === p.key);
    if (nested || (!anchored.length && !existingKids.length)) {
      blocks.forEach((_, i) => moves.set(`${p.key}:${i}`, [p.key, i]));
      // 원래부터 하위인 쪽(템플릿이 menu.parent로 둔 쪽)도 나눈 하위 쪽과 같은 끝 구성을 붙인다
      const tail = p.content.menu?.parent ? tailOf(p.content.title) : [];
      out.push({ ...p, sort: (sort += 10), content: { ...p.content, blocks: [...blocks.map(withoutAnchor), ...tail] } });
      continue;
    }
    // 142차: 같은 메뉴 주소를 단 구역들은 한 하위 쪽에 차례대로 모인다(첫 구역이 쪽 제목을 정한다)
    const groups = new Map<string, { b: Block; i: number }[]>();
    for (const x of anchored) {
      const a = (x.b as { anchor: string }).anchor;
      groups.set(a, [...(groups.get(a) ?? []), x]);
    }
    const children = [...groups].map(([anchor, members]) => {
      // 하위 쪽 주소는 늘 '상위-메뉴주소'다. 여러 템플릿을 한 학교에 쓰면 메뉴 주소(history 등)가 겹치는데, 상위를 붙이면
      // 다른 묶음의 쪽을 잘못 가리키지 않는다(같은 상위·같은 주소면 같은 자리라서 이미 있는 쪽을 그대로 쓴다)
      const base = `${p.key}-${anchor}`.slice(0, 60);
      let key = base;
      for (let n = 2; taken.has(key); n++) key = `${base.slice(0, 57)}-${n}`;
      taken.add(key);
      hrefOf.set(`/p/${p.key}#${anchor}`, `/p/${key}`);
      // 구역 제목은 쪽 제목이 된다. 구역 제목은 그대로 두고(표 설명·제목 구조), 쪽 제목과 같으면 화면이 보이는 제목만 감춘다(SiteRenderer).
      // 신청 칸은 제목이 없으면 기본 제목을 쓰므로 뗀다
      const body = members.map(({ b, i }, k) => {
        moves.set(`${p.key}:${i}`, [key, k]);
        const moved = withoutAnchor(b) as Block & { title?: LText };
        return b.type === 'inquiry' ? (({ title: _t, ...r }) => { void _t; return r as Block; })(moved) : moved;
      });
      return { kind: 'page' as const, key, sort: 0, content: { title: titleOf(members[0].b) ?? p.content.title, blocks: [...body, ...tailOf(p.content.title)], menu: { parent: p.key } } as Content };
    });
    // 상위 쪽: 메뉴 주소 없는 구역은 그대로 두고, 맨 앞에 하위 쪽 바로 가기를 둔다(상위 메뉴를 누른 사람이 길을 잃지 않게)
    const rest = blocks.map((b, i) => ({ b, i })).filter(({ b }) => !(b as { anchor?: string }).anchor);
    // 바로 가기는 링크를 박지 않고 그릴 때 공개된 하위 쪽을 찾는다(공개 안 된 하위 쪽·같은 주소의 다른 쪽을 가리키지 않게)
    const links: Block = { type: 'subpages' };
    // 140차: 남는 구역이 없는 상위 쪽은 소개 글을 맨 앞에 둔다(바로 가기 카드만 있는 빈 쪽이 되지 않게)
    const intro: Block[] = rest.length ? [] : [{ type: 'section', template: 'text', body: introOf(p.content.title, langsOf(p.content.title)) }];
    rest.forEach(({ i }, k) => moves.set(`${p.key}:${i}`, [p.key, k + 1]));
    out.push({ ...p, sort: (sort += 10), content: { ...p.content, blocks: [...intro, links, ...rest.map(({ b }) => b)] } });
    for (const c of children) out.push({ ...c, sort: (sort += 10) });
  }
  // 옛 '쪽#구역' 링크를 새 쪽 주소로
  const fix = (v: unknown, key?: string): unknown => {
    if (typeof v === 'string') return key === 'href' ? (hrefOf.get(v) ?? v) : v;
    if (Array.isArray(v)) return v.map((x) => fix(x));
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fix(x, k)]));
    return v;
  };
  return { pages: out.map((p) => ({ ...p, content: fix(p.content) as Content })), moves };
}

/** ['쪽', 'blocks', 번호, ...] 경로를 나눈 뒤 위치로 옮긴다(나누지 않은 경로는 그대로) */
export function movePath(moves: Moves, page: string, path: (string | number)[]): [string, (string | number)[]] {
  if (path[0] !== 'blocks' || typeof path[1] !== 'number') return [page, path];
  const to = moves.get(`${page}:${path[1]}`);
  return to ? [to[0], ['blocks', to[1], ...path.slice(2)]] : [page, path];
}
