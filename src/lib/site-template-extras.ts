// 142차(2026-11-28 사용자 지시 '쪽 내용과 구성을 더 채우자', 선택 A의 둘째 단계): 템플릿마다 핵심 하위 쪽에 구역을 더한다.
// 더하는 구역은 원본 쪽 맨 끝에 붙이고(빈 칸 경로가 가리키는 기존 구역 번호를 바꾸지 않게), 같은 메뉴 주소(anchor)를 달아
// 나눌 때 그 하위 쪽에 모이게 한다(site-template-split.ts: 같은 메뉴 주소의 구역은 한 하위 쪽에 차례대로).
// 글은 안내 자리 `[ … ]`로 두고, 미리보기 예시 글은 site-template-samples.ts에 있다.
import type { Block, LText } from './site-shared';

type Item = { title?: LText; body?: LText; tag?: LText };
/** 한·영·태 글. 템플릿 언어에 맞춰 필요한 것만 쓴다 */
const T = (ko: string, en?: string, th?: string): LText => ({ ko, ...(en ? { en } : {}), ...(th ? { th } : {}) }) as LText;
const sec = (anchor: string, b: Omit<Extract<Block, { type: 'section' }>, 'type' | 'anchor'>): Block => ({ type: 'section', anchor, ...b });
/** 같은 꼴의 항목 n개: 제목·글 안내 자리 */
const items = (n: number, title: (i: number) => LText, body: (i: number) => LText): Item[] =>
  Array.from({ length: n }, (_, k) => ({ title: title(k + 1), body: body(k + 1) }));

/** 템플릿 → 쪽 → 더할 구역(메뉴 주소를 달아 둔다) */
export const TEMPLATE_EXTRAS: Record<string, Record<string, Block[]>> = {
  notice: {
    about: [
      sec('greeting', { template: 'facts', variant: 'stats', eyebrow: T('숫자로 보는 학교'), title: T('[알림 학교 숫자 제목]'), items: items(3, (i) => T(`[알림 학교 숫자 ${i}]`), (i) => T(`[알림 학교 숫자 ${i} 설명]`)) }),
      sec('way', { template: 'facts', title: T('오는 방법'), items: [
        { title: T('버스'), body: T('[알림 버스 안내]') }, { title: T('걸어서'), body: T('[알림 도보 안내]') }, { title: T('자동차·주차'), body: T('[알림 주차 안내]') }] }),
    ],
    'school-life': [
      sec('lunch', { template: 'facts', variant: 'faq', title: T('급식 자주 묻는 질문'), items: items(2, (i) => T(`[알림 급식 질문 ${i}]`), (i) => T(`[알림 급식 답 ${i}]`)) }),
      sec('counsel', { template: 'steps', title: T('상담 신청 순서'), items: [
        { title: T('신청'), body: T('[알림 상담 신청 방법]') }, { title: T('일정 확인'), body: T('[알림 상담 일정 확인]') }, { title: T('상담'), body: T('[알림 상담 진행]') }] }),
    ],
  },
  story: {
    philosophy: [
      sec('values', { template: 'media-right', eyebrow: T('가치가 드러나는 장면'), title: T('[이야기 가치 장면 제목]'), body: T('[이야기 가치 장면 글]') }),
    ],
    learning: [
      sec('grades', { template: 'facts', variant: 'faq', title: T('배움에 대해 자주 묻는 질문'), items: items(2, (i) => T(`[이야기 배움 질문 ${i}]`), (i) => T(`[이야기 배움 답 ${i}]`)) }),
      sec('method', { template: 'steps', title: T('한 주제를 배우는 흐름'), items: items(3, (i) => T(`[이야기 배움 흐름 ${i}]`), (i) => T(`[이야기 배움 흐름 ${i} 설명]`)) }),
    ],
    community: [
      sec('day', { template: 'media-left', eyebrow: T('하루 중 한 장면'), title: T('[이야기 하루 장면 제목]'), body: T('[이야기 하루 장면 글]') }),
    ],
  },
  admissions: {
    curriculum: [
      sec('courses', { template: 'facts', variant: 'curriculum', title: T('과정 한눈에', 'Programme at a glance'), items: items(2, (i) => T(`[입학형 과정 ${i}]`, `[Programme ${i}]`), (i) => T(`[입학형 과정 ${i} 설명]`, `[Programme ${i} note]`)) }),
    ],
    why: [
      sec('graduates', { template: 'cards', variant: 'voices', title: T('졸업생 이야기', 'Graduate voices'), items: items(2, (i) => T(`[입학형 졸업생 ${i}]`, `[Graduate ${i}]`), (i) => T(`[입학형 졸업생 이야기 ${i}]`, `[Graduate story ${i}]`)) }),
    ],
    admissions: [
      sec('fees', { template: 'facts', variant: 'faq', title: T('학비 지원', 'Financial support'), items: items(2, (i) => T(`[입학형 지원 질문 ${i}]`, `[Support question ${i}]`), (i) => T(`[입학형 지원 답 ${i}]`, `[Support answer ${i}]`)) }),
    ],
  },
  project: {
    'how-we-learn': [
      sec('why', { template: 'facts', title: T('프로젝트 배움의 세 가지 원칙'), items: items(3, (i) => T(`[프로젝트 원칙 ${i}]`), (i) => T(`[프로젝트 원칙 ${i} 설명]`)) }),
      sec('semester', { template: 'media-right', eyebrow: T('학기 끝의 발표회'), title: T('[프로젝트 발표회 장면 제목]'), body: T('[프로젝트 발표회 장면 글]') }),
      sec('mentors', { template: 'cta', title: T('멘토가 되어 주세요'), body: T('[프로젝트 멘토 모집 안내]') }),
    ],
  },
  mission: {
    mission: [
      sec('beliefs', { template: 'media-right', eyebrow: T('믿음이 사는 모습', 'Faith in practice'), title: T('[사명 믿음 장면 제목]', '[Faith scene title]'), body: T('[사명 믿음 장면 글]', '[Faith scene story]') }),
    ],
    partner: [
      sec('ways', { template: 'steps', title: T('정기 후원 시작하기', 'Start monthly giving'), items: items(3, (i) => T(`[사명 후원 단계 ${i}]`, `[Giving step ${i}]`), (i) => T(`[사명 후원 단계 ${i} 설명]`, `[Giving step ${i} note]`)) }),
      sec('funds', { template: 'facts', variant: 'stats', title: T('지난해 숫자', 'Last year in numbers'), items: items(3, (i) => T(`[사명 지난해 숫자 ${i}]`, `[Last year number ${i}]`), (i) => T(`[사명 지난해 숫자 ${i} 설명]`, `[Last year number ${i} label]`)) }),
    ],
  },
  international: {
    about: [
      sec('welcome', { template: 'facts', variant: 'stats', title: T('숫자로 보는 학교', 'At a glance', 'โรงเรียนในตัวเลข'),
        items: items(3, (i) => T(`[국제 숫자 ${i}]`, `[Intl number ${i}]`, `[ตัวเลข ${i}]`), (i) => T(`[국제 숫자 ${i} 설명]`, `[Intl number ${i} label]`, `[คำอธิบายตัวเลข ${i}]`)) }),
    ],
    curriculum: [
      sec('pathway', { template: 'facts', variant: 'faq', title: T('교육과정 자주 묻는 질문', 'Curriculum FAQ', 'คำถามเกี่ยวกับหลักสูตร'),
        items: items(2, (i) => T(`[국제 과정 질문 ${i}]`, `[Curriculum question ${i}]`, `[คำถามหลักสูตร ${i}]`), (i) => T(`[국제 과정 답 ${i}]`, `[Curriculum answer ${i}]`, `[คำตอบหลักสูตร ${i}]`)) }),
    ],
    'student-life': [
      sec('care', { template: 'steps', title: T('도움이 필요할 때', 'Who to talk to', 'เมื่อต้องการความช่วยเหลือ'),
        items: items(3, (i) => T(`[국제 돌봄 ${i}]`, `[Care contact ${i}]`, `[ผู้ดูแล ${i}]`), (i) => T(`[국제 돌봄 ${i} 설명]`, `[Care contact ${i} note]`, `[รายละเอียดผู้ดูแล ${i}]`)) }),
    ],
  },
  kinder: {
    about: [
      sec('facilities', { template: 'cards', title: T('공간마다 하는 일'), items: items(3, (i) => T(`[유치원 공간 ${i}]`), (i) => T(`[유치원 공간 ${i} 설명]`)) }),
    ],
    classes: [
      sec('ages', { template: 'facts', variant: 'faq', title: T('반 배정에 대해 묻는 질문'), items: items(2, (i) => T(`[유치원 반 질문 ${i}]`), (i) => T(`[유치원 반 답 ${i}]`)) }),
    ],
    daily: [
      sec('meals', { template: 'facts', title: T('식단 예시'), items: [
        { title: T('월'), body: T('[유치원 월요일 식단]') }, { title: T('수'), body: T('[유치원 수요일 식단]') }, { title: T('금'), body: T('[유치원 금요일 식단]') }] }),
    ],
  },
  portal: {
    'school-life': [
      sec('calendar', { template: 'facts', variant: 'faq', title: T('일정 자주 묻는 질문'), items: items(2, (i) => T(`[포털 일정 질문 ${i}]`), (i) => T(`[포털 일정 답 ${i}]`)) }),
    ],
    parents: [
      sec('counsel', { template: 'steps', title: T('상담 순서'), items: [
        { title: T('신청'), body: T('[포털 상담 신청]') }, { title: T('연락'), body: T('[포털 상담 연락]') }, { title: T('상담'), body: T('[포털 상담 진행]') }] }),
    ],
    about: [
      sec('way', { template: 'facts', title: T('오는 방법'), items: [
        { title: T('버스'), body: T('[포털 버스 안내]') }, { title: T('걸어서'), body: T('[포털 도보 안내]') }, { title: T('자동차·주차'), body: T('[포털 주차 안내]') }] }),
    ],
  },
  guide: {
    curriculum: [
      sec('stages', { template: 'media-right', eyebrow: T('단계를 오르는 모습'), title: T('[배움 단계 장면 제목]'), body: T('[배움 단계 장면 글]') }),
      sec('assessment', { template: 'steps', title: T('학기 말 돌아보기'), items: items(3, (i) => T(`[배움 돌아보기 ${i}]`), (i) => T(`[배움 돌아보기 ${i} 설명]`)) }),
    ],
    about: [
      sec('philosophy', { template: 'cards', variant: 'voices', title: T('학생 이야기'), items: items(2, (i) => T(`[배움 학생 ${i}]`), (i) => T(`[배움 학생 이야기 ${i}]`)) }),
    ],
  },
};

/** 원본 쪽 맨 끝에 더할 구역을 붙인다(기존 구역 번호는 그대로) */
export function withExtras<P extends { key: string; content: { blocks: Block[] } }>(templateKey: string, pages: P[]): P[] {
  const extra = TEMPLATE_EXTRAS[templateKey];
  if (!extra) return pages;
  return pages.map((p) => (extra[p.key] ? { ...p, content: { ...p.content, blocks: [...p.content.blocks, ...extra[p.key]] } } : p));
}
