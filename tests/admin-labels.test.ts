import fs from 'node:fs';
import path from 'node:path';
/** 관리 기록·기능 목록 문구를 화면 언어로 (ADR 0037, DB 없이) */
import { describe, expect, it } from 'vitest';
import { actorText, localModule, logAction } from '@/lib/admin-labels';
import { CATALOG, type MsgKey } from '@/lib/i18n/catalog';
import en from '../i18n/en.json';

const t = (k: MsgKey) => (en as Record<string, string>)[k] ?? CATALOG[k];

function files(dir: string, ext: RegExp): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? files(p, ext) : ext.test(e.name) ? [p] : [];
  });
}

describe('관리 기록 종류', () => {
  it('코드·마이그레이션이 남기는 기록 종류마다 log.action 이름표가 있다', () => {
    const root = path.resolve(__dirname, '..');
    const src = [...files(path.join(root, 'src'), /\.tsx?$/), ...files(path.join(root, 'supabase', 'migrations'), /\.sql$/)]
      .map((f) => fs.readFileSync(f, 'utf8')).join('\n');
    const acts = new Set([
      ...[...src.matchAll(/log_access\([^,]+,\s*'([a-z_]+\.[a-z_]+)'/g)].map((m) => m[1]),
      ...[...src.matchAll(/insert into public\.access_log\([^)]*\)\s*values\s*\([^)]*'([a-z_]+\.[a-z_]+)'/g)].map((m) => m[1]),
    ]);
    expect(acts.size).toBeGreaterThan(20);
    expect([...acts].filter((a) => !(`log.action.${a}` in CATALOG)), '새 기록 종류는 log.action.<종류> 이름표를 더한다(node scripts/i18n-add.mjs)').toEqual([]);
  });

  it('이름표가 없는 종류는 코드 그대로', () => {
    expect(logAction('member.add', t)).toBe('Member added');
    expect(logAction('zzz.unknown', t)).toBe('zzz.unknown');
  });
});

describe('기록한 사람', () => {
  it('전체 관리자 꼬리와 알 수 없음만 옮기고 이름은 그대로', () => {
    expect(actorText('홍길동 (전체 관리자)', t)).toBe(`홍길동 (${t('role.platformAdmin')})`);
    expect(actorText('알 수 없음', t)).toBe('Unknown');
    expect(actorText('홍길동', t)).toBe('홍길동');
  });
});

describe('기능 목록', () => {
  it('DB 문구가 기준 문구와 같을 때만 번역한다', () => {
    const m = { key: 'homepage', name: '학교 홈페이지', description: '다국어 공개 홈페이지를 만들고 화면 단위로 시안을 쌓아 공개합니다.' };
    expect(localModule(m, t)).toMatchObject({ name: 'School homepage', description: expect.stringMatching(/^Builds/) });
    expect(localModule({ ...m, name: '우리 홈페이지' }, t).name).toBe('우리 홈페이지');
    expect(localModule({ key: 'new_mod', name: '새 기능', description: null }, t)).toMatchObject({ name: '새 기능', description: null });
  });
});
