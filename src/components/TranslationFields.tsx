'use client';
/**
 * 언어별 글 칸 묶음 + 번역 상태 표시 (PLATFORM-PATTERNS 3: 35차 화면 편집의 점선·물결을 공통 부품으로).
 * - 빈 언어(다른 언어 글은 있음): 칸 테두리를 점선으로, 다른 언어 글(기본 언어 먼저)을 흐린 안내 글로 보여 주고 '번역 없음' 꼬리표.
 * - 원문 바뀜(기본 언어 글이 기준 판과 다른데 이 언어 글은 기준 판 그대로): 물결 밑줄 + '원문 바뀜' 꼬리표.
 * 상태는 색만이 아니라 꼬리표 글과 설명(aria-describedby)으로도 알린다.
 * base 를 주지 않으면 '원문 바뀜'은 판정하지 않는다(새로 만드는 글 등).
 */
import { useId } from 'react';
import { useI18n } from '@/components/I18nProvider';
import { translationState } from '@/lib/translation-state';

type Texts = Partial<Record<string, string>>;

export function TranslationFields<L extends string>({ value, base, onChange, langs, def, label, langLabel, multiline, rows = 3 }: {
  value: Partial<Record<L, string>> | undefined;
  /** 비교할 기준 판의 같은 칸(보통 공개 중인 판, 없으면 최신 판) */
  base?: Partial<Record<L, string>>;
  onChange: (v: Partial<Record<L, string>>) => void;
  langs: L[];
  /** 기본 언어(원문). 없으면 langs[0] */
  def?: L;
  label: string;
  langLabel: (l: L) => string;
  multiline?: boolean;
  rows?: number;
}) {
  const { t } = useI18n();
  const id = useId();
  const main = def ?? langs[0];
  const v = (value ?? {}) as Texts;
  return (
    <div className="lang-fields">
      <p id={`${id}-missing`} hidden>{t('tr.note.missing')}</p>
      <p id={`${id}-stale`} hidden>{t('tr.note.stale')}</p>
      {langs.map((l) => {
        const state = translationState(v, base as Texts | undefined, l, main);
        const other = state === 'missing' ? (v[main] || Object.values(v).find(Boolean) || '') : '';
        const common = {
          value: v[l] ?? '', lang: l,
          placeholder: other || undefined,
          'aria-describedby': state ? `${id}-${state}` : undefined,
          'data-translation': state ?? undefined,
        };
        return (
          <label key={l} data-translation={state ?? undefined}>
            <span className="lang-field-head">{label} <span className="fine">{langLabel(l)}</span>
              {state && <span className="badge" data-tone={state === 'stale' ? 'warning' : undefined} data-testid={`tr-flag-${state}`}>{t(`tr.flag.${state}`)}</span>}
            </span>
            {multiline
              ? <textarea rows={rows} {...common} onChange={(e) => onChange({ ...value, [l]: e.target.value } as Partial<Record<L, string>>)} />
              : <input {...common} onChange={(e) => onChange({ ...value, [l]: e.target.value } as Partial<Record<L, string>>)} />}
          </label>
        );
      })}
    </div>
  );
}
