import { NextResponse } from 'next/server';
import { asVisitor } from '@/lib/db';
import { getI18n } from '@/lib/i18n/server';
import { baseT } from '@/lib/i18n/base';

/**
 * 151차(ADR 0057 단계 4): 홈페이지 '학교 앱' 블록이 여는 주소. 그 학교에 등록되어 있고 보관하지 않은 앱일 때만
 * 앱 주소(등록한 origin + 경로)로 넘긴다. 경로는 origin 을 벗어날 수 없다(// · \ 거부, 넘긴 뒤 origin 다시 확인).
 * 학교 주소(자체 도메인)에서도 /api 는 그대로 이 경로로 온다.
 */
export async function GET(req: Request, { params }: { params: Promise<{ slug: string; clientId: string }> }) {
  const { slug, clientId } = await params;
  const raw = new URL(req.url).searchParams.get('path') ?? '/';
  const pathOk = raw.startsWith('/') && !raw.startsWith('//') && !raw.includes('\\') && !/\s/.test(raw) && raw.length <= 200;
  const origin = pathOk && /^anx_[0-9a-f]{24}$/.test(clientId) && /^[a-z0-9][a-z0-9-]{0,59}$/.test(slug)
    ? await asVisitor(async (db) => (await db.query('select app.public_annex_frame($1, $2) as origin', [slug, clientId])).rows[0]?.origin as string | null)
    : null;
  if (origin) {
    const to = new URL(raw, origin);
    if (to.origin === origin) return NextResponse.redirect(to, { status: 302, headers: { 'cache-control': 'no-store' } });
  }
  // 방문자 언어로(쿠키·브라우저). 요청 밖(시험)에서는 기준 문구
  const { t, lang } = await getI18n().catch(() => ({ t: baseT, lang: 'ko' }));
  // 번역 문구는 관리자가 바꿀 수 있으므로 HTML 자리에 넣기 전에 모두 이스케이프한다(Codex 검토)
  const esc = (v: string) => v.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
  const html = `<!doctype html><html lang="${esc(lang)}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">`
    + `<title>${esc(t('annex.frame.title'))}</title><body style="font:1rem/1.6 system-ui,sans-serif;margin:0;display:grid;place-items:center;min-height:100vh">`
    + `<p>${esc(t('annex.frame.unavailable'))}</p></body></html>`;
  return new NextResponse(html, { status: 404, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
}
