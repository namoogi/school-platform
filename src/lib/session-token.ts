import crypto from 'node:crypto';
import { asSystem } from './db';

/**
 * 로그인 쿠키(서명한 토큰). auth.ts 와 proxy.ts 가 함께 쓴다(proxy 는 next/headers 를 쓸 수 없어 따로 둔다).
 *
 * 143차: 쓰는 동안 저절로 연장한다(선생님 "사이트 배포할 때마다 로그아웃이 되는데 각 계정이 유지되도록").
 *  - 원인은 배포가 아니라 8시간 고정 만료였다(서명 키는 DB에 고정 보관이라 배포로 바뀌지 않는다).
 *  - 쉬는 기간 IDLE(7일) 동안 한 번도 안 쓰면 끊긴다. 쓰면 proxy 가 새 만료로 다시 서명한다.
 *  - 처음 로그인(iat)에서 ABSOLUTE(30일)가 지나면 연장해도 끊긴다(한 번 다시 로그인).
 */
export const SESSION_COOKIE = 'sp_session';
export const SESSION_IDLE_SECONDS = 60 * 60 * 24 * 7;
export const SESSION_ABSOLUTE_SECONDS = 60 * 60 * 24 * 30;
/** 마지막 서명에서 이만큼 지나면 다시 서명한다(매 요청마다 쿠키를 바꾸지 않게) */
export const SESSION_REFRESH_AFTER_SECONDS = 60 * 60 * 12;
/** 이 판 이전 토큰(iat 없음)의 로그인 시각 추정: 옛 만료 8시간 */
const LEGACY_TTL_SECONDS = 60 * 60 * 8;

// 서명 키: SESSION_SECRET 환경 변수가 있으면 그 값을, 없으면 DB(private.app_secrets)가 만든 키를 쓴다.
let cachedSecret: string | null = null;
export async function sessionSecret(): Promise<string> {
  const env = process.env.SESSION_SECRET;
  if (env) {
    if (env.length < 32) throw new Error('SESSION_SECRET 은 32자 이상이어야 합니다.');
    return env;
  }
  if (!cachedSecret) {
    const value = await asSystem(async (db) => {
      const { rows } = await db.query("select value from private.app_secrets where name = 'session_secret'");
      return rows[0]?.value as string | undefined;
    });
    if (!value || value.length < 32) throw new Error('세션 서명 키가 없습니다. 마이그레이션을 적용하세요.');
    cachedSecret = value;
  }
  return cachedSecret;
}

type Claims = { sub: string; iat: number; nbf: number; exp: number };

async function sign(c: Claims) {
  const payload = Buffer.from(JSON.stringify(c)).toString('base64url');
  const sig = crypto.createHmac('sha256', await sessionSecret()).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

/** 새 로그인. iat = 처음 로그인 시각, nbf = 이 토큰을 서명한 시각 */
export async function signSession(userId: string, now = Date.now()) {
  const t = Math.floor(now / 1000);
  return sign({ sub: userId, iat: t, nbf: t, exp: t + SESSION_IDLE_SECONDS });
}

async function readClaims(token: string | undefined, now: number): Promise<Claims | null> {
  if (!token) return null;
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return null;
  const expected = crypto.createHmac('sha256', await sessionSecret()).update(payload).digest();
  const given = Buffer.from(sig, 'base64url');
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return null;
  try {
    const raw = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    const { sub, exp } = raw;
    if (typeof sub !== 'string' || typeof exp !== 'number') return null;
    const iat = typeof raw.iat === 'number' ? raw.iat : exp - LEGACY_TTL_SECONDS;
    // 이 판 이전 토큰은 마지막 서명 시각이 없다 → 0으로 두어 다음 요청에서 바로 새 방식으로 바꾼다(8시간에 끊기지 않게)
    const nbf = typeof raw.nbf === 'number' ? raw.nbf : 0;
    const t = now / 1000;
    if (exp < t || iat + SESSION_ABSOLUTE_SECONDS < t) return null;
    return { sub, iat, nbf, exp };
  } catch {
    return null;
  }
}

export async function verifySession(token: string | undefined, now = Date.now()): Promise<string | null> {
  return (await readClaims(token, now))?.sub ?? null;
}

/**
 * 쓰는 동안 연장: 유효한 토큰이고 마지막 서명에서 REFRESH_AFTER 가 지났으면 새 만료로 다시 서명한 토큰을 돌려준다.
 * 처음 로그인 시각(iat)은 그대로 두어 30일 상한을 지킨다. 연장할 필요가 없거나 토큰이 무효면 null.
 */
export async function refreshSession(token: string | undefined, now = Date.now()): Promise<string | null> {
  const c = await readClaims(token, now);
  if (!c) return null;
  const t = Math.floor(now / 1000);
  if (t - c.nbf < SESSION_REFRESH_AFTER_SECONDS) return null;
  const exp = Math.min(t + SESSION_IDLE_SECONDS, c.iat + SESSION_ABSOLUTE_SECONDS);
  if (exp <= c.exp) return null;
  return sign({ sub: c.sub, iat: c.iat, nbf: t, exp });
}

export function sessionCookieOptions(maxAgeSeconds = SESSION_IDLE_SECONDS) {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: maxAgeSeconds,
  };
}
