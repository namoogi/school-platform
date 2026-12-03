import crypto from 'node:crypto';
import type { Db } from './db';
import { NotFoundError, ValidationError } from './errors';
import { isUuid } from './services';
import { sessionSecret } from './session-token';
import { PLATFORM_ORIGIN } from './site-hosts';

/**
 * 148차(ADR 0057 단계 2): 별관 앱 로그인 공유 — 플랫폼이 OIDC 제공자가 된다.
 *  · 인가 코드 + PKCE(S256)만 받는다. 암묵 흐름·새로 고침 토큰은 없다(신분 토큰·접근 토큰 10분).
 *  · 서명 키(ES256)는 로그인 서명 키(sessionSecret)에서 HKDF로 끌어낸다. 따로 보관할 비밀값이 없고,
 *    로그인 서명 키를 바꾸면 이 키도 바뀐다(그때 모든 로그인도 끊기므로 같은 때 바뀌는 것이 맞다).
 *  · 넘기는 신분: 사람 id, 학교 id, 학교 역할 또는 열람 계정 종류, person id, (profile 범위면) 이름. 메일·학생 기록은 넘기지 않는다.
 */

export const ANNEX_TOKEN_SECONDS = 600;
export const ANNEX_SCOPES = ['openid', 'profile'] as const;
/** 149차: 학교 관리자가 앱마다 허용하는 학사 창구 */
export const ANNEX_GATEWAY_SCOPES = ['read:roster', 'read:courses'] as const;
export type AnnexGatewayScope = (typeof ANNEX_GATEWAY_SCOPES)[number];

const b64url = (b: Buffer) => b.toString('base64url');

// ── 서명 키 ────────────────────────────────────────────────
type SigningKey = { kid: string; privateKey: crypto.KeyObject; publicKey: crypto.KeyObject; jwk: Record<string, string> };
let cached: { secret: string; key: SigningKey } | null = null;

export function deriveSigningKey(secret: string): SigningKey {
  // P-256 비밀 수는 1..n-1 이어야 한다. HKDF 출력이 범위 밖이면(확률 2^-32 수준) 다음 번호로 다시 끌어낸다
  for (let i = 0; i < 16; i++) {
    const d = Buffer.from(crypto.hkdfSync('sha256', secret, 'school-platform', `annex-oidc-es256-v1:${i}`, 32));
    try {
      const ecdh = crypto.createECDH('prime256v1');
      ecdh.setPrivateKey(d);
      const pub = ecdh.getPublicKey(); // 0x04 | x | y
      const x = b64url(pub.subarray(1, 33));
      const y = b64url(pub.subarray(33, 65));
      const kid = b64url(crypto.createHash('sha256').update(pub).digest()).slice(0, 16);
      const privateKey = crypto.createPrivateKey({ key: { kty: 'EC', crv: 'P-256', x, y, d: b64url(d) }, format: 'jwk' });
      const publicKey = crypto.createPublicKey({ key: { kty: 'EC', crv: 'P-256', x, y }, format: 'jwk' });
      return { kid, privateKey, publicKey, jwk: { kty: 'EC', crv: 'P-256', x, y, kid, use: 'sig', alg: 'ES256' } };
    } catch { /* 다음 번호 */ }
  }
  throw new Error('서명 키를 만들지 못했습니다.');
}

async function signingKey(): Promise<SigningKey> {
  const secret = await sessionSecret();
  if (!cached || cached.secret !== secret) cached = { secret, key: deriveSigningKey(secret) };
  return cached.key;
}

export async function jwks() {
  return { keys: [(await signingKey()).jwk] };
}

export function signJwtWith(key: SigningKey, claims: Record<string, unknown>): string {
  const head = b64url(Buffer.from(JSON.stringify({ alg: 'ES256', typ: 'JWT', kid: key.kid })));
  const body = b64url(Buffer.from(JSON.stringify(claims)));
  const sig = crypto.sign('sha256', Buffer.from(`${head}.${body}`), { key: key.privateKey, dsaEncoding: 'ieee-p1363' });
  return `${head}.${body}.${b64url(sig)}`;
}

/** 서명·기한·발급자를 확인한 클레임. 맞지 않으면 null */
export function verifyJwtWith(key: SigningKey, token: string, issuer: string): Record<string, unknown> | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const head = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    if (head.alg !== 'ES256' || head.kid !== key.kid) return null;
    const ok = crypto.verify('sha256', Buffer.from(`${parts[0]}.${parts[1]}`), { key: key.publicKey, dsaEncoding: 'ieee-p1363' },
      Buffer.from(parts[2], 'base64url'));
    if (!ok) return null;
    const claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    const now = Math.floor(Date.now() / 1000);
    if (claims.iss !== issuer || typeof claims.exp !== 'number' || claims.exp <= now) return null;
    return claims;
  } catch {
    return null;
  }
}

export async function signJwt(claims: Record<string, unknown>) {
  return signJwtWith(await signingKey(), claims);
}
export async function verifyJwt(token: string, issuer: string) {
  return verifyJwtWith(await signingKey(), token, issuer);
}

// ── 발급자 주소 ────────────────────────────────────────────
/** 운영은 고정 주소. 미리보기·개발은 요청이 온 주소(그 배포의 문서를 그대로 쓰게) */
export function issuerFor(req: Request): string {
  return issuerForOrigin(new URL(req.url).origin);
}
/** 150차: 요청 객체가 없는 화면(관리 화면의 연결 글)도 OAuth 경로와 같은 발급자를 쓴다 */
export function issuerForOrigin(origin: string): string {
  const env = process.env.ANNEX_OIDC_ISSUER?.replace(/\/+$/, '');
  if (env) return env;
  if (process.env.VERCEL_ENV === 'production') return PLATFORM_ORIGIN;
  return origin;
}

export function discovery(issuer: string) {
  const base = `${issuer}/api/annex/oauth`;
  return {
    issuer,
    authorization_endpoint: `${base}/authorize`,
    token_endpoint: `${base}/token`,
    userinfo_endpoint: `${base}/userinfo`,
    jwks_uri: `${base}/jwks`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code'],
    subject_types_supported: ['public'],
    id_token_signing_alg_values_supported: ['ES256'],
    token_endpoint_auth_methods_supported: ['client_secret_basic', 'client_secret_post'],
    code_challenge_methods_supported: ['S256'],
    scopes_supported: [...ANNEX_SCOPES],
    claims_supported: ['sub', 'iss', 'aud', 'exp', 'iat', 'nonce', 'name', 'school_id', 'school_role', 'person_id'],
  };
}

// ── 코드·비밀값 ────────────────────────────────────────────
export const sha256hex = (s: string) => crypto.createHash('sha256').update(s, 'utf8').digest('hex');
/** PKCE S256: BASE64URL(SHA256(검증값)) */
export const pkceChallenge = (verifier: string) => b64url(crypto.createHash('sha256').update(verifier, 'ascii').digest());
export const PKCE_VERIFIER = /^[A-Za-z0-9._~-]{43,128}$/;
export const PKCE_CHALLENGE = /^[A-Za-z0-9_-]{43}$/;

/** 요청한 범위 정리: openid 는 반드시. 모르는 범위는 버린다(OIDC 관례) */
export function normalizeScope(raw: string | null): string | null {
  const asked = new Set((raw ?? '').split(/\s+/).filter(Boolean));
  if (!asked.has('openid')) return null;
  return ANNEX_SCOPES.filter((s) => asked.has(s)).join(' ');
}

export type Identity = { userId: string; schoolId: string; kind: string; personId: string | null; name: string | null; nonce: string | null; scope: string };

export function idClaims(issuer: string, clientId: string, who: Identity) {
  const now = Math.floor(Date.now() / 1000);
  const claims: Record<string, unknown> = {
    iss: issuer, aud: clientId, sub: who.userId, iat: now, exp: now + ANNEX_TOKEN_SECONDS,
    school_id: who.schoolId, school_role: who.kind,
  };
  if (who.personId) claims.person_id = who.personId;
  if (who.nonce) claims.nonce = who.nonce;
  if (who.scope.split(' ').includes('profile') && who.name) claims.name = who.name;
  return claims;
}

// ── 앱 등록 (학교 관리자, asUser 안) ─────────────────────────
export type AnnexApp = {
  id: string; name: string; origin: string; redirectUris: string[]; clientId: string;
  scopes: AnnexGatewayScope[]; status: 'active' | 'archived'; createdAt: string; archivedAt: string | null;
  /** 152차: 비밀값을 마지막으로 다시 만든 시각 */ secretRotatedAt: string | null;
};

const ROW = 'id, name, origin, redirect_uris, client_id, scopes, status, created_at, archived_at, secret_rotated_at';
const toApp = (r: Record<string, unknown>): AnnexApp => ({
  id: r.id as string, name: r.name as string, origin: r.origin as string, redirectUris: r.redirect_uris as string[],
  clientId: r.client_id as string, scopes: (r.scopes as AnnexGatewayScope[]) ?? [], status: r.status as AnnexApp['status'],
  createdAt: (r.created_at as Date).toISOString(), archivedAt: r.archived_at ? (r.archived_at as Date).toISOString() : null,
  secretRotatedAt: r.secret_rotated_at ? (r.secret_rotated_at as Date).toISOString() : null,
});

/** 앱 주소: https(또는 개발용 http://localhost) 의 출처만 */
export function normalizeOrigin(v: unknown): string {
  const s = typeof v === 'string' ? v.trim() : '';
  let u: URL;
  try { u = new URL(s); } catch { throw new ValidationError('err.annexOrigin'); }
  const local = u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1');
  if (!(u.protocol === 'https:' || local) || u.username || u.password) throw new ValidationError('err.annexOrigin');
  return u.origin.toLowerCase();
}

export function normalizeRedirects(origin: string, v: unknown): string[] {
  const list = (Array.isArray(v) ? v : String(v ?? '').split(/\r?\n/)).map((x) => String(x).trim()).filter(Boolean);
  const uniq = [...new Set(list)];
  if (uniq.length < 1 || uniq.length > 10) throw new ValidationError('err.annexRedirects');
  for (const r of uniq) {
    let u: URL;
    try { u = new URL(r); } catch { throw new ValidationError('err.annexRedirects'); }
    if (u.origin.toLowerCase() !== origin || u.hash || r.includes('#') || /\s/.test(r) || r.length > 300) throw new ValidationError('err.annexRedirects');
  }
  return uniq;
}

export function normalizeScopes(v: unknown): AnnexGatewayScope[] {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || v.some((x) => !(ANNEX_GATEWAY_SCOPES as readonly unknown[]).includes(x))) throw new ValidationError('err.annexScopes');
  return ANNEX_GATEWAY_SCOPES.filter((s) => v.includes(s));
}

export async function listAnnexApps(db: Db, schoolId: string): Promise<AnnexApp[]> {
  const { rows } = await db.query(`select ${ROW} from public.annex_apps where school_id = $1 order by created_at desc`, [schoolId]);
  return rows.map(toApp);
}

/** 등록. 앱 비밀값 원문은 이 응답에서 한 번만 돌려준다(저장은 해시) */
export async function createAnnexApp(db: Db, schoolId: string, input: Record<string, unknown>) {
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  if (!name || name.length > 80) throw new ValidationError('err.annexName');
  const origin = normalizeOrigin(input.origin);
  const redirectUris = normalizeRedirects(origin, input.redirectUris);
  const scopes = normalizeScopes(input.scopes);
  const clientId = `anx_${crypto.randomBytes(12).toString('hex')}`;
  const clientSecret = `anxs_${crypto.randomBytes(32).toString('hex')}`;
  const { rows: [r] } = await db.query(
    `insert into public.annex_apps (school_id, name, origin, redirect_uris, client_id, client_secret_sha256, scopes)
     values ($1, $2, $3, $4, $5, $6, $7) returning ${ROW}`,
    [schoolId, name, origin, redirectUris, clientId, sha256hex(clientSecret), scopes]);
  return { app: toApp(r), clientSecret };
}

export async function updateAnnexApp(db: Db, schoolId: string, id: string, input: Record<string, unknown>) {
  if (!isUuid(id)) throw new NotFoundError('err.annexAppNotFound');
  const { rows: [cur] } = await db.query(`select ${ROW} from public.annex_apps where school_id = $1 and id = $2`, [schoolId, id]);
  if (!cur) throw new NotFoundError('err.annexAppNotFound');
  if (input.archive === true) {
    const { rows: [r] } = await db.query(
      `update public.annex_apps set status = 'archived', archived_at = coalesce(archived_at, now())
        where school_id = $1 and id = $2 returning ${ROW}`, [schoolId, id]);
    return toApp(r);
  }
  if (cur.status !== 'active') throw new ValidationError('err.annexAppArchived');
  // 152차: 비밀값 다시 만들기 — 같은 앱 번호, 옛 비밀값은 바로 무효. 새 원문은 이 응답에서 한 번만
  if (input.rotateSecret === true) {
    const clientSecret = `anxs_${crypto.randomBytes(32).toString('hex')}`;
    const { rows: [r] } = await db.query(
      `update public.annex_apps set client_secret_sha256 = $3, secret_rotated_at = now()
        where school_id = $1 and id = $2 returning ${ROW}`, [schoolId, id, sha256hex(clientSecret)]);
    return { app: toApp(r), clientSecret };
  }
  const name = input.name === undefined ? cur.name : (typeof input.name === 'string' ? input.name.trim() : '');
  if (!name || name.length > 80) throw new ValidationError('err.annexName');
  const redirectUris = input.redirectUris === undefined ? cur.redirect_uris : normalizeRedirects(cur.origin, input.redirectUris);
  const scopes = input.scopes === undefined ? cur.scopes : normalizeScopes(input.scopes);
  const { rows: [r] } = await db.query(
    `update public.annex_apps set name = $3, redirect_uris = $4, scopes = $5 where school_id = $1 and id = $2 returning ${ROW}`,
    [schoolId, id, name, redirectUris, scopes]);
  return toApp(r);
}

/** 150차: 앱별 최근 30일 창구 사용(건수·마지막 시각). 사람 이름은 싣지 않는다 */
export type AnnexUse = { appId: string; scope: AnnexGatewayScope; calls: number; rows: number; last: string };
export async function annexUsage(db: Db, schoolId: string): Promise<AnnexUse[]> {
  const { rows } = await db.query(
    `select app_id, scope, count(*)::int calls, coalesce(sum(row_count), 0)::int rows_total, max(created_at) last
       from public.annex_app_uses where school_id = $1 and created_at > now() - interval '30 days'
      group by app_id, scope order by max(created_at) desc`, [schoolId]);
  return rows.map((r) => ({ appId: r.app_id, scope: r.scope, calls: r.calls, rows: r.rows_total, last: (r.last as Date).toISOString() }));
}
