/**
 * 번역 상태 판정 (PLATFORM-PATTERNS 3, 35차 화면 편집에서 공통으로 옮김).
 * 언어별 글 한 칸(value)을 기준 판의 같은 칸(base)과 비교한다. 기준 판은 보통 '공개 중인 판(없으면 최신 판)'.
 * - 'missing' 이 언어 글이 비어 있는데 다른 언어 글은 있다 → 편집 화면은 다른 언어 글(기본 언어 먼저)을 흐리게 대신 보여 준다(점선)
 * - 'stale'   원문(기본 언어 글)이 기준 판과 달라졌는데 이 언어 글은 기준 판 그대로다 → 번역을 확인해야 한다(물결)
 * - null      표시할 것 없음(기본 언어 칸, 번역도 고쳤음, 모든 언어가 비었음)
 */
export type TranslationState = 'missing' | 'stale';
type Texts = Partial<Record<string, string>>;

export function translationState(cur: Texts | undefined, base: Texts | undefined, lang: string, def: string): TranslationState | null {
  const c = cur ?? {};
  const b = base ?? {};
  const own = c[lang] ?? '';
  if (!own) return Object.values(c).some(Boolean) ? 'missing' : null;
  if (lang === def) return null;
  if ((c[def] ?? '') !== (b[def] ?? '') && own === (b[lang] ?? '')) return 'stale';
  return null;
}
