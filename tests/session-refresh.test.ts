/** 143차: 로그인 쿠키를 쓰는 동안 연장(쉬는 기간 7일, 처음 로그인에서 30일 상한). 서명 키는 배포로 바뀌지 않는다 */
import { describe, expect, it } from 'vitest';

process.env.SESSION_SECRET = 'test-secret-'.padEnd(40, 'x');
const s = await import('@/lib/session-token');
const H = 3600 * 1000, D = 24 * H;
const T0 = Date.UTC(2026, 10, 1, 0, 0, 0);

describe('로그인 쿠키 연장', () => {
  it('새 로그인은 7일 동안 유효하고, 7일 넘게 안 쓰면 끊긴다', async () => {
    const tok = await s.signSession('u1', T0);
    expect(await s.verifySession(tok, T0 + 6 * D)).toBe('u1');
    expect(await s.verifySession(tok, T0 + 7 * D + 1000)).toBeNull();
  });

  it('12시간 안에는 다시 서명하지 않고, 지나면 새 만료로 다시 서명한다', async () => {
    const tok = await s.signSession('u1', T0);
    expect(await s.refreshSession(tok, T0 + 2 * H)).toBeNull();
    const next = await s.refreshSession(tok, T0 + 13 * H);
    expect(next).toBeTruthy();
    // 연장한 토큰은 처음 만료(7일) 뒤에도 유효하다
    expect(await s.verifySession(next!, T0 + 7 * D + 2 * H)).toBe('u1');
  });

  it('날마다 써도 처음 로그인에서 30일이 지나면 끊긴다', async () => {
    let tok = await s.signSession('u1', T0);
    for (let day = 1; day <= 31; day++) {
      const now = T0 + day * D;
      const next = await s.refreshSession(tok, now);
      if (next) tok = next;
    }
    expect(await s.verifySession(tok, T0 + 29 * D)).toBe('u1');
    expect(await s.verifySession(tok, T0 + 30 * D + 1000)).toBeNull();
    expect(await s.refreshSession(tok, T0 + 30 * D + 1000)).toBeNull();
  });

  it('서명이 틀리거나 다른 키로 만든 토큰은 받지 않고 연장도 하지 않는다', async () => {
    const tok = await s.signSession('u1', T0);
    const [p] = tok.split('.');
    const forged = `${p}.${Buffer.from('x'.repeat(32)).toString('base64url')}`;
    expect(await s.verifySession(forged, T0 + H)).toBeNull();
    expect(await s.refreshSession(forged, T0 + 13 * H)).toBeNull();
    // 사용자 바꿔치기
    const other = Buffer.from(JSON.stringify({ sub: 'admin', iat: T0 / 1000, nbf: T0 / 1000, exp: T0 / 1000 + 7 * 86400 })).toString('base64url');
    expect(await s.verifySession(`${other}.${tok.split('.')[1]}`, T0 + H)).toBeNull();
  });

  it('이 판 이전 토큰(8시간 만료, iat 없음)도 만료 전이면 받아서 연장한다', async () => {
    const crypto = await import('node:crypto');
    const payload = Buffer.from(JSON.stringify({ sub: 'u1', exp: T0 / 1000 + 8 * 3600 })).toString('base64url');
    const sig = crypto.createHmac('sha256', process.env.SESSION_SECRET!).update(payload).digest('base64url');
    const legacy = `${payload}.${sig}`;
    expect(await s.verifySession(legacy, T0 + 7 * H)).toBe('u1');
    // 옛 토큰은 바로 새 방식으로 바꾼다. 로그인 시각은 만료 - 8시간(T0)으로 보아 30일 상한을 지킨다
    const next = await s.refreshSession(legacy, T0 + 7 * H);
    expect(next).toBeTruthy();
    expect(await s.verifySession(next!, T0 + 5 * D)).toBe('u1');
    expect(await s.verifySession(next!, T0 + 7 * H + 7 * D + 1000)).toBeNull();
  });
});
