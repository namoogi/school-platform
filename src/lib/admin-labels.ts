import { CATALOG, type MsgKey } from './i18n/catalog';

/**
 * 관리 기록·기능 목록의 표시 문구를 화면 언어로 (ADR 0037).
 * 기록·기능 목록은 DB에 한국어로 저장돼 있다. 저장값은 그대로 두고 화면에서만 바꾼다.
 */
type T = (key: MsgKey, vars?: Record<string, string | number>) => string;

const has = (k: string): k is MsgKey => Object.prototype.hasOwnProperty.call(CATALOG, k);

/** 기록 종류(member.add 등) → log.action.<종류>. 이름표가 없는 종류는 코드 그대로 */
export function logAction(action: string, t: T): string {
  const k = `log.action.${action}`;
  return has(k) ? t(k) : action;
}

/** 기록한 사람 표시: DB 함수(private.actor_label)가 붙인 역할 꼬리 ' (전체 관리자)'와 '알 수 없음'을 옮긴다. 이름은 그대로 */
const ADMIN_SUFFIX = ` (${CATALOG['role.platformAdmin']})`;
export function actorText(label: string, t: T): string {
  if (label === CATALOG['log.actorUnknown']) return t('log.actorUnknown');
  if (label.endsWith(ADMIN_SUFFIX)) return `${label.slice(0, -ADMIN_SUFFIX.length)} (${t('role.platformAdmin')})`;
  return label;
}

/**
 * 기능 목록(module_catalog)의 이름·설명. DB 문구가 기준 문구와 같을 때만 번역한다
 * (전체 관리자가 DB 문구를 고쳤으면 고친 문구를 그대로 보인다).
 */
export function localModule<M extends { key: string; name: string; description?: string | null }>(m: M, t: T): M {
  const pick = (k: string, v: string) => (has(k) && CATALOG[k] === v ? t(k) : v);
  return { ...m, name: pick(`module.${m.key}.name`, m.name), ...(m.description != null ? { description: pick(`module.${m.key}.desc`, m.description) } : {}) };
}
