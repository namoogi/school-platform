import { handle } from '@/lib/api';
import { setSchoolTimeZone } from '@/lib/admin';

/** 156차: 학교 시간대 바꾸기(학교 관리자). 화면의 날짜·시각·'오늘'이 이 시간대를 따른다 */
export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  return handle(req, ({ db, school }) => setSchoolTimeZone(db, school.id, body?.timeZone), { admin: true });
}
