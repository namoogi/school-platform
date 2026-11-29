import { annexCall } from '@/lib/annex-gateway';

/** 149차: 명단 v1 (read:roster). 민감 칸 없음. directoryOptout 이면 다른 사람에게 이름을 보이지 않는다 */
export async function GET(req: Request) {
  return annexCall(req, 'annex_roster_v1', (r) => ({
    personId: r.person_id, relation: r.relation, name: r.name, nameLatin: r.name_latin,
    level: r.level_code ? { code: r.level_code, name: r.level_name } : null, directoryOptout: r.directory_optout,
  }));
}
