import { handlePlatform } from '@/lib/api';
import { ValidationError } from '@/lib/services';
import { collectSchoolReports, publishBaseline } from '@/lib/baseline';

/** 76차: 관제 기본판 새 판 내기·보고 모으기(ADR 0027). 전체 관리자만(handlePlatform + DB 함수) */
export async function POST(req: Request) {
  return handlePlatform(req, async ({ db }) => {
    const b = await req.json().catch(() => { throw new ValidationError('err.badRequest'); });
    switch (b?.action) {
      case 'publish': {
        let manifest: unknown;
        // 화면(json 칸)은 값으로, 다른 호출은 JSON 글로 보낼 수 있다. 둘 다 받고 객체만 통과시킨다
        try { manifest = typeof b.manifest === 'string' ? JSON.parse(b.manifest) : b.manifest; } catch { throw new ValidationError('err.base.json'); }
        if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) throw new ValidationError('err.base.json');
        return { version: await publishBaseline(db, { title: b.title, manifest, why: b.why, base_version: b.base_version }) };
      }
      case 'collect': return { collected: await collectSchoolReports(db) };
      default: throw new ValidationError('err.unknownAction');
    }
  });
}
