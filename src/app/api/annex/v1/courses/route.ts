import { annexCall } from '@/lib/annex-gateway';

/** 149차: 수업 v1 (read:courses). 학생·보호자는 본인·자녀가 듣는 수업만(personId 로 누구 수업인지) */
export async function GET(req: Request) {
  return annexCall(req, 'annex_courses_v1', (r) => ({
    offeringId: r.offering_id, personId: r.person_id, subject: { code: r.subject_code, name: r.subject_name },
    section: r.section, term: r.term_label, status: r.status,
  }));
}
