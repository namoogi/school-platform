import { handle } from '@/lib/api';
import { revokeAgentToken, tokenModules } from '@/lib/agent';

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return handle(req, ({ db, school }) => { tokenModules(school); return revokeAgentToken(db, school.id, id); }, { admin: true });
}
