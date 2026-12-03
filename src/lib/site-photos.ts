/**
 * 122차: 판(Content) 안의 사진 id 모으기 (DB·브라우저 의존 없음).
 * 공개 창의 '사진 공개 허가 확인'에 쓴다. PDF 내려받기(download) 블록은 사진이 아니므로 뺀다.
 * 형식(그림인지)은 서버가 site_assets.mime 으로 다시 거른다.
 */
import type { Block, Content } from './site-shared';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * 159차: 내용 어디든(언어별 그림 images, 카드·사진 묶음 항목 등) 있는 id 모양 글자를 모은다. 새 블록 칸이 생겨도 빠지지 않게.
 * DB의 app.agent_unconfirmed_photos 와 같은 규칙(그림 자산인지는 서버가 site_assets 로 거른다).
 */
export function photoAssetIds(content: Content | null | undefined): string[] {
  if (!content) return [];
  const out: string[] = [];
  const walk = (v: unknown) => {
    if (typeof v === 'string') { if (UUID.test(v) && !out.includes(v)) out.push(v); return; }
    if (Array.isArray(v)) { v.forEach(walk); return; }
    if (v && typeof v === 'object') for (const x of Object.values(v)) walk(x);
  };
  walk({ ...content, blocks: (content.blocks ?? []).filter((b) => (b as Block).type !== 'download') });
  return out;
}
