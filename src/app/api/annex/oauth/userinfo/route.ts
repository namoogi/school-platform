import { NextResponse } from 'next/server';
import { issuerFor, verifyJwt } from '@/lib/annex-oidc';

/** 148차: 접근 토큰으로 신분 읽기(토큰에 담긴 것만 돌려준다. 학생 기록은 단계 3 창구로) */
async function info(req: Request) {
  const h = req.headers.get('authorization') ?? '';
  const token = h.startsWith('Bearer ') ? h.slice(7).trim() : '';
  const claims = token ? await verifyJwt(token, issuerFor(req)) : null;
  if (!claims || claims.token_use !== 'access') {
    return NextResponse.json({ error: 'invalid_token' }, { status: 401, headers: { 'www-authenticate': 'Bearer error="invalid_token"', 'cache-control': 'no-store' } });
  }
  const out: Record<string, unknown> = { sub: claims.sub, school_id: claims.school_id, school_role: claims.school_role };
  if (claims.person_id) out.person_id = claims.person_id;
  if (claims.name) out.name = claims.name;
  return NextResponse.json(out, { headers: { 'cache-control': 'no-store' } });
}
export const GET = info;
export const POST = info;
