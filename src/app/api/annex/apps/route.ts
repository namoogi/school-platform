import { handle } from '@/lib/api';
import { createAnnexApp, listAnnexApps } from '@/lib/annex-oidc';

/** 148차(ADR 0057): 별관 앱 등록(학교 관리자). 앱 비밀값 원문은 등록 응답에서 한 번만 */
export async function GET(req: Request) {
  return handle(req, ({ db, school }) => listAnnexApps(db, school.id), { admin: true });
}
export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  return handle(req, ({ db, school }) => createAnnexApp(db, school.id, body ?? {}), { admin: true });
}
