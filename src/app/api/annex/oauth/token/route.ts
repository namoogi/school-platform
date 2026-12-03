import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { asVisitor } from '@/lib/db';
import { idClaims, issuerFor, pkceChallenge, PKCE_VERIFIER, sha256hex, signJwt, ANNEX_TOKEN_SECONDS, type Identity } from '@/lib/annex-oidc';

/**
 * 148차(ADR 0057): 앱 서버가 인가 코드를 신분 토큰으로 바꾼다.
 * 로그인 쿠키와 무관한 서버 사이 요청이다. 표 권한이 없는 anon 역할에서 app.annex_redeem 만 부른다.
 */
const err = (error: string, status = 400) =>
  NextResponse.json({ error }, { status, headers: { 'cache-control': 'no-store', pragma: 'no-cache' } });

function clientAuth(req: Request, form: URLSearchParams): { id: string; secret: string } | null {
  const h = req.headers.get('authorization');
  if (h?.startsWith('Basic ')) {
    try {
      const raw = Buffer.from(h.slice(6), 'base64').toString('utf8');
      const i = raw.indexOf(':');
      if (i > 0) return { id: decodeURIComponent(raw.slice(0, i)), secret: decodeURIComponent(raw.slice(i + 1)) };
    } catch { return null; }
    return null;
  }
  const id = form.get('client_id');
  const secret = form.get('client_secret');
  return id && secret ? { id, secret } : null;
}

export async function POST(req: Request) {
  if (!(req.headers.get('content-type') ?? '').includes('application/x-www-form-urlencoded')) return err('invalid_request');
  const form = new URLSearchParams(await req.text());
  if (form.get('grant_type') !== 'authorization_code') return err('unsupported_grant_type');
  const client = clientAuth(req, form);
  if (!client || !/^anx_[0-9a-f]{24}$/.test(client.id) || !/^anxs_[0-9a-f]{64}$/.test(client.secret)) return err('invalid_client', 401);
  const code = form.get('code') ?? '';
  const verifier = form.get('code_verifier') ?? '';
  const redirectUri = form.get('redirect_uri') ?? '';
  if (!/^[A-Za-z0-9_-]{43}$/.test(code) || !PKCE_VERIFIER.test(verifier) || !redirectUri) return err('invalid_grant');

  // 149차: 접근 토큰의 jti 해시를 DB에 남겨, 학사 창구가 '이 앱이 이 사람에게서 받은 토큰'인지 확인하게 한다
  const jti = crypto.randomBytes(32).toString('base64url');
  const row = await asVisitor(async (db) => {
    const { rows: [r] } = await db.query('select * from app.annex_redeem($1, $2, $3, $4, $5, $6, $7)',
      [client.id, sha256hex(client.secret), sha256hex(code), redirectUri, pkceChallenge(verifier), sha256hex(jti), ANNEX_TOKEN_SECONDS]);
    return r as { ok: boolean; reason: string | null; user_id: string; school_id: string; kind: string; person_id: string | null; name: string | null; nonce: string | null; scope: string };
  });
  if (!row.ok) return err(row.reason ?? 'invalid_grant', row.reason === 'invalid_client' ? 401 : 400);

  const issuer = issuerFor(req);
  const who: Identity = { userId: row.user_id, schoolId: row.school_id, kind: row.kind, personId: row.person_id, name: row.name, nonce: row.nonce, scope: row.scope };
  const base = idClaims(issuer, client.id, who);
  const idToken = await signJwt(base);
  const { nonce: _n, ...rest } = base;
  void _n;
  const accessToken = await signJwt({ ...rest, token_use: 'access', scope: row.scope, jti });
  return NextResponse.json(
    { access_token: accessToken, token_type: 'Bearer', expires_in: ANNEX_TOKEN_SECONDS, id_token: idToken, scope: row.scope },
    { headers: { 'cache-control': 'no-store', pragma: 'no-cache' } });
}
