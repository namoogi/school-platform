import { handle } from '@/lib/api';
import { updateAnnexApp } from '@/lib/annex-oidc';

/** 148차: 이름·돌아갈 주소 고치기, 보관({ archive: true }). 지우지 않는다 */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  return handle(req, ({ db, school }) => updateAnnexApp(db, school.id, id, body ?? {}), { admin: true });
}
