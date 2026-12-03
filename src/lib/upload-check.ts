import { ValidationError } from './errors';
import { checkPdf, sniffMime } from './pdf-check';

/**
 * 자료 올리기(15차 판독기) 파일 형식 판정 — PLATFORM-PATTERNS 2 '파일 형식은 앞부분(매직 바이트)으로 판정'.
 * 판독기는 확장자로 고르므로, 확장자와 내용 앞부분이 맞는지 먼저 본다. 브라우저가 준 형식(type)은 믿지 않는다.
 * - .xlsx·.docx: ZIP 머리(PK\x03\x04)여야 한다.
 * - .pdf: %PDF- 머리여야 하고, 실행·외부 동작 기능(34차 pdf-check)이나 검사할 수 없는 압축이 있으면 받지 않는다.
 *   끝이 잘린 PDF처럼 '읽기만 못하는' 파일은 지금처럼 원본만 보관하고 읽기 대기로 둔다(판독기가 판단).
 * - .csv·.tsv·.txt: 글자 파일이어야 한다(PDF·그림·ZIP 머리면 위장).
 * - 그 밖의 확장자는 판독기가 없어 원본만 보관한다(여기서 막지 않음).
 */
const ZIP = Buffer.from('504b0304', 'hex');

function headKind(bytes: Buffer): 'zip' | 'pdf' | 'image' | null {
  if (bytes.subarray(0, 4).equals(ZIP)) return 'zip';
  const m = sniffMime(bytes);
  if (m === 'application/pdf') return 'pdf';
  if (m) return 'image';
  return null;
}

const PDF_REJECT = new Set(['err.pdf.active']);
const PDF_UNCHECKED = new Set(['err.pdf.compression', 'err.pdf.inflate']);

export function checkUploadKind(name: string, bytes: Buffer): void {
  const ext = (name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? '');
  const head = headKind(bytes);
  const disguised = () => new ValidationError('err.upload.disguised', { name, ext: ext.toUpperCase() });
  if (ext === 'xlsx' || ext === 'docx') {
    if (head !== 'zip') throw disguised();
    return;
  }
  if (ext === 'pdf') {
    if (head !== 'pdf') throw disguised();
    try { checkPdf(bytes); } catch (e) {
      const key = (e as ValidationError).key as string | undefined;
      if (key && PDF_REJECT.has(key)) throw new ValidationError('err.upload.pdfActive', { name, feature: String((e as ValidationError).vars?.feature ?? '') });
      if (key && PDF_UNCHECKED.has(key)) throw new ValidationError('err.upload.pdfUnchecked', { name });
      // 잘림·구조·크기 등은 판독기에 맡긴다(읽기 대기로 보관)
    }
    return;
  }
  if (ext === 'csv' || ext === 'tsv' || ext === 'txt') {
    if (head) throw disguised();
  }
}
