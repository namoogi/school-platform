// 146차(2026-11-29 사용자 지시 '템플릿에 자동으로 더미 정보가 들어가는 길'): 손으로 쓴 예시가 없는 안내 자리 `[ … ]`를
// 규칙으로 채운다. 새 템플릿·학교 제작 템플릿(ADR 0053)도 미리보기에서 완성 모습으로 보이게 한다.
// 미리보기 전용이다 — 템플릿 적용(학교 쪽 만들기)에는 쓰지 않는다. 무료 규칙 기반(ADR 0032), 가상 값만 쓴다.

export type AutoLang = 'ko' | 'en' | 'th';
/** 안내 자리가 놓인 곳: 언어 칸, 가까운 내용 칸 이름, 구역 꼴(variant) */
export type AutoCtx = { lang: AutoLang; field?: string; variant?: string };

type Kind = 'number' | 'question' | 'answer' | 'date' | 'phone' | 'email' | 'address' | 'school' | 'title' | 'two' | 'text';

const WORDS: Record<Kind, Record<AutoLang, string[]>> = {
  number: { ko: ['120명', '1:8', '25년'], en: ['120', '1:8', '25 yrs'], th: ['120 คน', '1:8', '25 ปี'] },
  question: {
    ko: ['처음 오는 날에는 무엇을 준비하나요?', '방과 후에도 학교에 머물 수 있나요?', '상담은 어떻게 신청하나요?'],
    en: ['What should we bring on the first day?', 'Can students stay after school?', 'How do we book a meeting?'],
    th: ['วันแรกต้องเตรียมอะไรบ้าง', 'นักเรียนอยู่หลังเลิกเรียนได้ไหม', 'นัดพบครูได้อย่างไร'],
  },
  answer: {
    ko: ['실내화와 물병이면 충분합니다. 나머지는 학교에서 함께 준비합니다.', '돌봄 교실이 오후 6시까지 열려 있습니다.', '담임 선생님께 연락하시면 가능한 시간을 안내해 드립니다.'],
    en: ['Indoor shoes and a water bottle are enough. We prepare the rest together.', 'Our after-school club runs until 6 pm.', 'Contact the class teacher and we will suggest a time.'],
    th: ['รองเท้าในอาคารและขวดน้ำก็พอ ที่เหลือโรงเรียนเตรียมให้', 'มีกิจกรรมหลังเลิกเรียนถึง 18.00 น.', 'ติดต่อครูประจำชั้นเพื่อนัดเวลา'],
  },
  date: { ko: ['3.02', '5.15', '10.09'], en: ['2 Mar', '15 May', '9 Oct'], th: ['2 มี.ค.', '15 พ.ค.', '9 ต.ค.'] },
  phone: { ko: ['000-000-0000'], en: ['000-000-0000'], th: ['000-000-0000'] },
  email: { ko: ['office@example.org'], en: ['office@example.org'], th: ['office@example.org'] },
  address: { ko: ['가상시 배움로 1'], en: ['1 Example Road, Sample City'], th: ['1 ถนนตัวอย่าง เมืองสมมติ'] },
  school: { ko: ['예시학교'], en: ['Example School'], th: ['โรงเรียนตัวอย่าง'] },
  title: {
    ko: ['함께 배우는 시간', '작은 교실 이야기', '마을과 이어진 배움', '스스로 묻는 아이들', '손으로 만드는 수업', '서로 돌보는 공동체', '자연 속 하루', '한 해의 발자취'],
    en: ['Learning together', 'Small class stories', 'Learning with our town', 'Curious minds', 'Hands-on lessons', 'A caring community', 'A day outdoors', 'Our year in review'],
    th: ['เรียนรู้ไปด้วยกัน', 'เรื่องเล่าห้องเรียนเล็ก', 'เรียนรู้กับชุมชน', 'เด็กที่ชอบตั้งคำถาม', 'บทเรียนลงมือทำ', 'ชุมชนที่ดูแลกัน', 'หนึ่งวันกลางธรรมชาติ', 'ก้าวเดินตลอดปี'],
  },
  two: {
    ko: ['이 쪽은 자동으로 채운 예시 글입니다. 학교의 실제 이야기로 바꾸어 주세요.'],
    en: ['This page is filled with automatic sample text. Replace it with your school’s own story.'],
    th: ['หน้านี้ใส่ข้อความตัวอย่างอัตโนมัติ โปรดแทนที่ด้วยเรื่องราวจริงของโรงเรียน'],
  },
  text: {
    ko: ['학생과 교사가 함께 계획하고 돌아보며 배웁니다.', '작은 규모라 한 사람 한 사람의 속도를 살핍니다.', '가정과 자주 소식을 나누며 함께 키웁니다.', '배운 것을 마을과 나누는 발표로 한 학기를 마칩니다.',
      '정해진 시간표 안에서도 스스로 고른 탐구 시간을 둡니다.', '선생님은 답을 주기보다 좋은 질문을 함께 찾습니다.', '날마다 바깥에서 몸을 움직이는 시간을 지킵니다.', '처음 오는 가정도 편하게 물어볼 수 있게 안내합니다.'],
    en: ['Students and teachers plan and reflect together.', 'Small groups let us follow each learner’s pace.', 'We share news with families often and grow together.', 'Each term ends with students sharing their work with the town.',
      'Even within the timetable, students choose their own inquiry time.', 'Teachers look for good questions with students rather than giving answers.', 'We keep time for moving outdoors every day.', 'New families can ask us anything along the way.'],
    th: ['นักเรียนและครูวางแผนและทบทวนร่วมกัน', 'กลุ่มเล็กช่วยให้ดูแลจังหวะของแต่ละคน', 'สื่อสารกับครอบครัวสม่ำเสมอและเติบโตไปด้วยกัน', 'ปิดภาคเรียนด้วยการนำเสนอผลงานให้ชุมชน',
      'มีเวลาสืบค้นที่นักเรียนเลือกเองในตารางเรียน', 'ครูช่วยหาคำถามดี ๆ มากกว่าให้คำตอบ', 'มีเวลาออกไปเคลื่อนไหวกลางแจ้งทุกวัน', 'ครอบครัวใหม่สอบถามได้ทุกเรื่อง'],
  },
};

const TITLE_FIELDS = new Set(['title', 'eyebrow', 'label', 'tag', 'name']);

/** 안내 자리 글과 놓인 곳으로 종류를 정한다(설명·답·질문 같은 말이 칸 이름보다 앞선다) */
export function autoKind(token: string, ctx: AutoCtx): Kind {
  const s = token.toLowerCase();
  const has = (...w: string[]) => w.some((x) => s.includes(x));
  if (has('이메일', 'email', 'อีเมล')) return 'email';
  if (has('전화', 'phone', 'โทร')) return 'phone';
  if (has('주소', 'address', 'ที่อยู่')) return 'address';
  if (has('학교 이름', 'school name', 'ชื่อโรงเรียน')) return 'school';
  if (has('두 문장', 'two sentences')) return 'two';
  if (has('날짜', 'date', 'วันที่')) return 'date';
  if (has('질문', 'question', 'คำถาม')) return 'question';
  if (has('답', 'answer', 'คำตอบ')) return 'answer';
  const label = has('설명', 'note', 'label', 'story', '이야기', '글', '안내', 'คำอธิบาย', 'รายละเอียด');
  if (!label && (has('숫자', 'number', 'ตัวเลข') || (ctx.variant === 'stats' && ctx.field === 'title'))) return 'number';
  if (ctx.variant === 'faq') return ctx.field === 'title' ? 'question' : 'answer';
  if (!label && (has('제목', 'title', '이름', 'name', 'หัวข้อ') || TITLE_FIELDS.has(ctx.field ?? ''))) return 'title';
  return 'text';
}

/** 같은 종류가 여러 번 나오면 차례대로 다른 값을 쓴다(한 미리보기 안에서 결정적) */
export function autoFiller() {
  const used = new Map<string, number>();
  return (token: string, ctx: AutoCtx): string => {
    const kind = autoKind(token, ctx);
    const list = WORDS[kind][ctx.lang];
    const k = `${kind}:${ctx.lang}`;
    const i = used.get(k) ?? 0;
    used.set(k, i + 1);
    return list[i % list.length];
  };
}

/** 자동 예시의 가상 학교 이름(미리보기 언어를 따른다) */
export function autoSchoolName(lang: string): string {
  return WORDS.school[(lang === 'en' || lang === 'th' ? lang : 'ko') as AutoLang][0];
}
