import { NextResponse } from 'next/server';
import { asVisitor } from './db';
import { issuerFor, sha256hex, verifyJwt } from './annex-oidc';

/**
 * 149차(ADR 0057 단계 3): 별관 앱 학사 창구의 공통 문.
 *  · 앱 서버가 보낸다: `Authorization: Bearer <로그인 공유 접근 토큰>` + `x-annex-secret: <앱 비밀값>`.
 *  · 여기서 토큰 서명·발급자·기한·용도를 확인하고, DB(annex_gate)가 다시 토큰 묶음·앱 비밀값·창구 허용·지금 소속을 확인한다.
 *  · 앱이 적어 보낸 사람 id는 받지 않는다. 표 권한이 없는 anon 역할에서 계약 함수(`app.annex_*_v1`)만 부른다.
 */
const STATUS: Record<string, number> = { invalid_client: 401, invalid_token: 401, insufficient_scope: 403 };

function fail(error: string) {
  const status = STATUS[error] ?? 400;
  const headers: Record<string, string> = { 'cache-control': 'no-store' };
  if (status === 401 || status === 403) headers['www-authenticate'] = `Bearer error="${error}"`;
  return NextResponse.json({ error }, { status, headers });
}

export async function annexCall(req: Request, fn: 'annex_roster_v1' | 'annex_courses_v1', toItem: (r: Record<string, unknown>) => unknown) {
  const h = req.headers.get('authorization') ?? '';
  const token = h.startsWith('Bearer ') ? h.slice(7).trim() : '';
  const secret = req.headers.get('x-annex-secret') ?? '';
  if (!token) return fail('invalid_token');
  if (!/^anxs_[0-9a-f]{64}$/.test(secret)) return fail('invalid_client');
  const claims = await verifyJwt(token, issuerFor(req));
  if (!claims || claims.token_use !== 'access' || typeof claims.aud !== 'string' || typeof claims.jti !== 'string') return fail('invalid_token');
  const rows = await asVisitor(async (db) =>
    (await db.query(`select * from app.${fn}($1, $2, $3)`, [claims.aud, sha256hex(secret), sha256hex(claims.jti as string)])).rows);
  const reason = rows[0]?.reason as string | null | undefined;
  if (reason) return fail(reason);
  return NextResponse.json({ items: rows.map(toItem) }, { headers: { 'cache-control': 'no-store' } });
}
