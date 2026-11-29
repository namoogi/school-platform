import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { currentUserId } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { issuerFor, normalizeScope, PKCE_CHALLENGE, sha256hex } from '@/lib/annex-oidc';

/**
 * 148차(ADR 0057): 별관 앱 로그인 — 인가 코드 + PKCE(S256).
 *  · 로그인하지 않았으면 로그인 화면으로 보냈다가 이 주소로 돌아온다.
 *  · 앱·돌아갈 주소가 등록과 다르면 앱으로 돌려보내지 않고 이 사이트의 안내 화면을 보인다(열린 넘겨주기 방지).
 *  · 그 학교 사람이 아니면(구성원·열람 계정 모두 아님) 앱에 access_denied 를 돌려준다.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const q = url.searchParams;
  const deny = (reason: string) => NextResponse.redirect(new URL(`/annex/denied?reason=${reason}`, req.url), 303);
  const clientId = q.get('client_id') ?? '';
  const redirectUri = q.get('redirect_uri') ?? '';
  const state = q.get('state');
  const nonce = q.get('nonce');
  const challenge = q.get('code_challenge') ?? '';
  const scope = normalizeScope(q.get('scope'));
  if (!/^anx_[0-9a-f]{24}$/.test(clientId) || !redirectUri || redirectUri.length > 300) return deny('client');
  if (q.get('response_type') !== 'code' || q.get('code_challenge_method') !== 'S256' || !PKCE_CHALLENGE.test(challenge)
      || !scope || (state && state.length > 500) || (nonce && nonce.length > 200)) return deny('request');

  const userId = await currentUserId();
  if (!userId) return NextResponse.redirect(new URL(`/login?next=${encodeURIComponent(url.pathname + url.search)}`, req.url), 303);

  const code = crypto.randomBytes(32).toString('base64url');
  const r = await asUser(userId, async (db) => {
    const { rows: [row] } = await db.query('select * from app.annex_authorize($1, $2, $3, $4, $5, $6)',
      [clientId, redirectUri, sha256hex(code), challenge, nonce ?? '', scope]);
    return row as { ok: boolean; reason: string | null };
  });
  if (!r.ok && (r.reason === 'client' || r.reason === 'redirect' || r.reason === 'login')) return deny(r.reason === 'login' ? 'request' : r.reason);
  const back = new URL(redirectUri);
  if (r.ok) back.searchParams.set('code', code);
  else back.searchParams.set('error', 'access_denied');
  if (state) back.searchParams.set('state', state);
  back.searchParams.set('iss', issuerFor(req)); // RFC 9207: 앱이 발급자를 확인하게
  return NextResponse.redirect(back, 303);
}
