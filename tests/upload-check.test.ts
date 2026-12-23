/** 자료 올리기 형식 판정 (DB 없이) — PLATFORM-PATTERNS 2: 확장자 위장·실행 PDF 거부, 읽기만 못하는 파일은 통과(읽기 대기) */
import { describe, expect, it } from 'vitest';
import { checkUploadKind } from '@/lib/upload-check';
import { makePdf, PNG } from './fixture-pdf';
import { schoolAAssessmentsXlsx, schoolACalendarDocx } from './fixture-files';

const csv = Buffer.from('period_id,period_label\nS1,1학기\n');

describe('자료 올리기 형식 판정', () => {
  it('제 형식인 파일은 통과한다', async () => {
    await expect(schoolAAssessmentsXlsx().then((b) => checkUploadKind('평가.XLSX', b))).resolves.toBeUndefined();
    await expect(schoolACalendarDocx().then((b) => checkUploadKind('학사력.docx', b))).resolves.toBeUndefined();
    expect(() => checkUploadKind('학사력.pdf', makePdf())).not.toThrow();
    expect(() => checkUploadKind('일정.csv', csv)).not.toThrow();
    expect(() => checkUploadKind('메모.hwp', PNG)).not.toThrow(); // 판독기 없는 형식은 원본만 보관(여기서 막지 않음)
  });
  it('확장자를 바꾼 파일(위장)은 이름과 함께 거부한다', async () => {
    expect(() => checkUploadKind('평가.xlsx', Buffer.from([]))).toThrow('XLSX');
    expect(() => checkUploadKind('평가.xlsx', makePdf())).toThrow('평가.xlsx: 이름은 XLSX 파일인데');
    expect(() => checkUploadKind('학사력.docx', csv)).toThrow('DOCX');
    expect(() => checkUploadKind('학칙.pdf', PNG)).toThrow('PDF 파일인데');
    expect(() => checkUploadKind('일정.csv', makePdf())).toThrow('CSV');
    await expect(schoolAAssessmentsXlsx().then((b) => checkUploadKind('일정.txt', b))).rejects.toThrow('TXT');
  });
  it('실행 기능·검사할 수 없는 압축이 든 PDF는 거부한다', () => {
    expect(() => checkUploadKind('학칙.pdf', makePdf({ extra: '/OpenAction << /S /JavaScript /JS (app.alert(1)) >> ' }))).toThrow('학칙.pdf: 실행 기능(JavaScript)');
    expect(() => checkUploadKind('학칙.pdf', makePdf({ objStm: '6 0 << /S /Launch /F (calc.exe) >>' }))).toThrow('Launch');
  });
  it('끝이 잘린 PDF는 막지 않는다(판독기가 읽기 대기로 보관)', () => {
    expect(() => checkUploadKind('학칙.pdf', Buffer.from('%PDF-1.4 synthetic'))).not.toThrow();
  });
});
