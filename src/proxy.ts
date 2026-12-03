import { NextResponse, type NextRequest } from 'next/server';
import { routeSchoolHost, SCHOOL_HOST_HEADER, slugForHost } from './lib/site-hosts';
import { refreshSession, SESSION_COOKIE, sessionCookieOptions } from './lib/session-token';

/**
 * 47차(ADR 0023): 학교 자체 주소로 온 요청을 그 학교 공개 홈페이지로 다시 쓴다(주소창은 그대로).
 * 다른 주소(플랫폼)로 온 요청은 그대로 두되, 바깥에서 붙여 보낸 학교 주소 머리는 지운다(링크 모양을 속이지 못하게).
 */
function route(req: NextRequest) {
  const slug = slugForHost(req.headers.get('host'));
  const headers = new Headers(req.headers);
  headers.delete(SCHOOL_HOST_HEADER);
  if (!slug) return NextResponse.next({ request: { headers } });
  const r = routeSchoolHost(slug, req.nextUrl.pathname);
  if (r.kind === 'pass') return NextResponse.next({ request: { headers } });
  if (r.kind === 'platform') return NextResponse.redirect(new URL(r.to + req.nextUrl.search), 307);
  const to = new URL(r.to, req.url);
  req.nextUrl.searchParams.forEach((v, k) => to.searchParams.set(k, v));
  if (r.defaultLang && !to.searchParams.get('lang')) to.searchParams.set('lang', r.defaultLang);
  headers.set(SCHOOL_HOST_HEADER, slug);
  return NextResponse.rewrite(to, { request: { headers } });
}

/**
 * 143차: 로그인 쿠키를 쓰는 동안 연장한다(session-token.ts). 로그아웃 요청은 건드리지 않는다.
 * 연장에 실패해도(DB 순간 끊김 등) 요청은 그대로 보낸다. 지금 토큰은 아직 유효하다.
 */
export async function proxy(req: NextRequest) {
  const res = route(req);
  const token = req.cookies.get(SESSION_COOKIE)?.value;
  if (token && !req.nextUrl.pathname.startsWith('/api/logout')) {
    try {
      const next = await refreshSession(token);
      if (next) res.cookies.set(SESSION_COOKIE, next, sessionCookieOptions());
    } catch { /* 연장만 건너뛴다 */ }
  }
  return res;
}

export const config = {
  // 정적 파일·이미지 최적화는 건너뛴다
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
