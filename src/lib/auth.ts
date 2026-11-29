import crypto from 'node:crypto';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { asSystem, INSPECTOR_ID } from './db';
export { INSPECTOR_ID };

/**
 * 14차 최소 인증: 이 프로젝트 DB의 private.app_users 와 서명된 세션 쿠키.
 * Supabase Auth로 옮길 때는 세션의 sub(사용자 ID)만 같은 방식으로 RLS에 넘기면 된다.
 */
// 로그인 쿠키 토큰(서명·확인·연장)은 session-token.ts 에 있다(proxy 도 쓴다)
export { SESSION_COOKIE, signSession, verifySession, sessionCookieOptions } from './session-token';
import { SESSION_COOKIE, verifySession } from './session-token';

function verifyPassword(password: string, stored: string) {
  const [scheme, n, saltB64, hashB64] = stored.split('$');
  if (scheme !== 'scrypt') return false;
  const expected = Buffer.from(hashB64, 'base64');
  const actual = crypto.scryptSync(password, Buffer.from(saltB64, 'base64'), expected.length, { N: Number(n), r: 8, p: 1 });
  return crypto.timingSafeEqual(actual, expected);
}

// 계정이 없을 때도 같은 시간이 걸리도록 쓰는 더미 해시
const DUMMY_HASH = `scrypt$16384$${Buffer.alloc(16).toString('base64')}$${Buffer.alloc(32).toString('base64')}`;

export async function checkCredentials(email: string, password: string): Promise<string | null> {
  const normalized = email.trim().toLowerCase();
  if (!normalized || !password) return null;
  const user = await asSystem(async (db) => {
    const { rows } = await db.query('select id, password_hash from private.app_users where lower(email) = $1', [normalized]);
    return rows[0] as { id: string; password_hash: string } | undefined;
  });
  const ok = verifyPassword(password, user?.password_hash ?? DUMMY_HASH);
  return ok && user ? user.id : null;
}

export async function currentUserId(): Promise<string | null> {
  const store = await cookies();
  const fromSession = await verifySession(store.get(SESSION_COOKIE)?.value);
  if (fromSession) return fromSession;
  // 30차: Claude 점검 토큰 (요청 머리). 토큰 원문은 저장하지 않고 DB가 해시로 확인한다.
  const token = (await headers()).get('x-inspector-token');
  if (token && /^insp_[0-9a-f]{64}$/.test(token)) return verifyInspector(token);
  return null;
}

async function verifyInspector(token: string): Promise<string | null> {
  return asSystem(async (db) => {
    const { rows: [r] } = await db.query('select private.inspector_user_for($1) as id', [token]);
    return (r?.id as string | null) ?? null;
  });
}

export function isInspector(userId: string | null) {
  return userId === INSPECTOR_ID;
}

/** 페이지용: 로그인하지 않았으면 로그인 화면으로 보낸다. */
export async function requireUser(): Promise<string> {
  const id = await currentUserId();
  if (!id) redirect('/login');
  return id;
}
