'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { AppWindow, Archive, ClipboardCopy, KeyRound, Plus, RefreshCw } from 'lucide-react';
import { Banner, EmptyState, StatusBadge } from '@/components/ui';
import { Field } from '@/components/Field';
import { useI18n } from '@/components/I18nProvider';
import { copyText } from '@/lib/clipboard';
import type { MsgKey } from '@/lib/i18n/catalog';
import type { AnnexApp, AnnexUse } from '@/lib/annex-oidc';

const SCOPES = ['read:roster', 'read:courses'] as const;
const SCOPE_KEY: Record<string, MsgKey> = { 'read:roster': 'apps.scope.roster', 'read:courses': 'apps.scope.courses' };
const SCOPE_HINT: Record<string, MsgKey> = { 'read:roster': 'apps.scope.rosterHint', 'read:courses': 'apps.scope.coursesHint' };
const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

async function send(url: string, method: 'POST' | 'PATCH', body: unknown, fallback: string) {
  const res = await fetch(url, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? fallback);
  return data;
}

/** 학교 AI(Claude Code·Codex 등)에게 붙여 넣을 연결 글. 비밀값은 등록 직후에만 들어간다 */
function connectText(t: (k: MsgKey, v?: Record<string, string | number>) => string, issuer: string, app: AnnexApp, secret: string | null) {
  return [
    t('apps.connect.head', { app: app.name }),
    '',
    `OIDC discovery: ${issuer}/.well-known/openid-configuration`,
    `client_id: ${app.clientId}`,
    `client_secret: ${secret ?? t('apps.connect.secretHidden')}`,
    `redirect_uri: ${app.redirectUris.join(', ')}`,
    'OIDC scope: openid profile',
    `gateway permissions (x-annex-secret + Bearer): ${app.scopes.length ? app.scopes.join(', ') : '-'}`,
    '',
    t('apps.connect.rules'),
    `- ${issuer}/api/annex/v1/roster · ${issuer}/api/annex/v1/courses`,
    t('apps.connect.docs'),
  ].join('\n');
}

export function AnnexAppsClient({ apps, usage, school, issuer }: { apps: AnnexApp[]; usage: AnnexUse[]; school: { name: string }; issuer: string }) {
  const { t, locale, timeZone } = useI18n();
  const router = useRouter();
  const [open, setOpen] = useState(apps.length === 0);
  const [form, setForm] = useState({ name: '', origin: '', redirects: '', scopes: ['read:roster', 'read:courses'] as string[] });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [created, setCreated] = useState<{ app: AnnexApp; secret: string; rotated?: boolean } | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const active = apps.filter((a) => a.status === 'active');
  const archived = apps.filter((a) => a.status === 'archived');
  const when = (s: string) => new Date(s).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone });

  async function register(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setErr(null);
    try {
      const r = await send('/api/annex/apps', 'POST', { name: form.name, origin: form.origin, redirectUris: form.redirects, scopes: form.scopes }, t('common.failed'));
      setCreated({ app: r.app, secret: r.clientSecret });
      setForm({ name: '', origin: '', redirects: '', scopes: ['read:roster', 'read:courses'] });
      setOpen(false);
      router.refresh();
    } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  }
  async function copy(key: string, text: string) {
    if (await copyText(text)) { setCopied(key); setTimeout(() => setCopied(null), 2000); }
  }

  return (
    <div className="stack" data-testid="annex-apps">
      <Banner tone="info"><p>{t('apps.intro', { school: school.name })}</p></Banner>

      {created && (
        <section className="card" data-testid="annex-created" aria-live="polite">
          <div className="card-header"><div><h2><KeyRound size={16} aria-hidden="true" /> {t(created.rotated ? 'apps.rotated.title' : 'apps.created.title', { app: created.app.name })}</h2><p>{t('apps.created.once')}</p></div></div>
          <dl className="kv">
            <dt>{t('apps.clientId')}</dt><dd><code>{created.app.clientId}</code></dd>
            <dt>{t('apps.secret')}</dt><dd><code data-testid="annex-secret">{created.secret}</code></dd>
          </dl>
          <div className="form-actions">
            <button type="button" className="btn btn-primary btn-sm" onClick={() => copy('created', connectText(t, issuer, created.app, created.secret))} data-testid="annex-copy-connect">
              <ClipboardCopy size={14} aria-hidden="true" />{copied === 'created' ? t('apps.copied') : t('apps.copyConnect')}
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setCreated(null)}>{t('apps.created.done')}</button>
          </div>
        </section>
      )}

      <section className="card" data-testid="annex-register">
        <div className="card-header">
          <div><h2>{t('apps.register.title')}</h2><p>{t('apps.register.sub')}</p></div>
          {!open && <button type="button" className="btn btn-secondary btn-sm" onClick={() => setOpen(true)}><Plus size={14} aria-hidden="true" />{t('apps.register.open')}</button>}
        </div>
        {open && (
          <form className="stack" onSubmit={register}>
            <Field label={t('apps.field.name')} required hint={t('apps.field.nameHint')}>
              <input value={form.name} maxLength={80} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </Field>
            <Field label={t('apps.field.origin')} required hint={t('apps.field.originHint')}>
              <input type="url" inputMode="url" placeholder="https://club.example.test" value={form.origin} onChange={(e) => setForm({ ...form, origin: e.target.value })} />
            </Field>
            <Field label={t('apps.field.redirects')} required hint={t('apps.field.redirectsHint')}>
              <textarea rows={3} placeholder="https://club.example.test/auth/callback" value={form.redirects} onChange={(e) => setForm({ ...form, redirects: e.target.value })} />
            </Field>
            <fieldset className="stack" style={{ gap: 8 }}>
              <legend>{t('apps.field.scopes')}</legend>
              {SCOPES.map((s) => (
                <label key={s} className="check">
                  <input type="checkbox" checked={form.scopes.includes(s)} onChange={() => setForm({ ...form, scopes: toggle(form.scopes, s) })} />
                  <span><b>{t(SCOPE_KEY[s])}</b> <span className="fine">{t(SCOPE_HINT[s])}</span></span>
                </label>
              ))}
              <p className="fine">{t('apps.field.scopesNote')}</p>
            </fieldset>
            {err && <p className="ui-error" role="alert">{err}</p>}
            <div className="form-actions">
              <button type="submit" className="btn btn-primary" disabled={busy} data-testid="annex-register-submit">{busy ? t('apps.registering') : t('apps.register.submit')}</button>
              {apps.length > 0 && <button type="button" className="btn btn-ghost" onClick={() => setOpen(false)}>{t('common.cancel')}</button>}
            </div>
          </form>
        )}
      </section>

      {active.length === 0 && !open
        ? <EmptyState title={t('apps.empty.title')}>{t('apps.empty.body')}</EmptyState>
        : active.map((a) => <AppCard key={a.id} app={a} uses={usage.filter((u) => u.appId === a.id)} issuer={issuer} when={when} copy={copy} copied={copied}
            onRotated={(app, secret) => { setCreated({ app, secret, rotated: true }); window.scrollTo({ top: 0, behavior: 'smooth' }); }} />)}

      {archived.length > 0 && (
        <details className="card" data-testid="annex-archived">
          <summary>{t('apps.archived.title', { n: archived.length })}</summary>
          <ul className="plain-list">
            {archived.map((a) => <li key={a.id}><b>{a.name}</b> <span className="fine">{a.origin} · {t('apps.archivedAt', { at: when(a.archivedAt ?? a.createdAt) })}</span></li>)}
          </ul>
        </details>
      )}
    </div>
  );
}

function AppCard({ app, uses, issuer, when, copy, copied, onRotated }: {
  app: AnnexApp; uses: AnnexUse[]; issuer: string; when: (s: string) => string;
  copy: (key: string, text: string) => void; copied: string | null;
  /** 152차: 비밀값을 다시 만들면 새 원문을 위쪽 카드에 한 번만 보인다 */
  onRotated: (app: AnnexApp, secret: string) => void;
}) {
  const { t } = useI18n();
  const router = useRouter();
  const [scopes, setScopes] = useState<string[]>(app.scopes);
  const [redirects, setRedirects] = useState(app.redirectUris.join('\n'));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const dirty = scopes.slice().sort().join() !== app.scopes.slice().sort().join() || redirects.trim() !== app.redirectUris.join('\n');

  async function save() {
    setBusy(true); setErr(null); setSaved(false);
    try { await send(`/api/annex/apps/${app.id}`, 'PATCH', { scopes, redirectUris: redirects }, t('common.failed')); setSaved(true); router.refresh(); }
    catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  }
  async function rotate() {
    if (!window.confirm(t('apps.rotate.confirm', { app: app.name }))) return;
    setBusy(true); setErr(null);
    try { const r = await send(`/api/annex/apps/${app.id}`, 'PATCH', { rotateSecret: true }, t('common.failed')); onRotated(r.app, r.clientSecret); router.refresh(); }
    catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  }
  async function archive() {
    if (!window.confirm(t('apps.archive.confirm', { app: app.name }))) return;
    setBusy(true); setErr(null);
    try { await send(`/api/annex/apps/${app.id}`, 'PATCH', { archive: true }, t('common.failed')); router.refresh(); }
    catch (x) { setErr((x as Error).message); setBusy(false); }
  }

  return (
    <section className="card" data-testid="annex-app">
      <div className="card-header">
        <div>
          <h2><AppWindow size={16} aria-hidden="true" /> {app.name} <StatusBadge tone="success" dot>{t('apps.status.active')}</StatusBadge></h2>
          <p><a href={app.origin} target="_blank" rel="noreferrer">{app.origin}</a> · {t('apps.createdAt', { at: when(app.createdAt) })}</p>
        </div>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => copy(app.id, connectText(t, issuer, app, null))}>
          <ClipboardCopy size={14} aria-hidden="true" />{copied === app.id ? t('apps.copied') : t('apps.copyConnect')}
        </button>
      </div>
      <dl className="kv">
        <dt>{t('apps.clientId')}</dt><dd><code>{app.clientId}</code></dd>
        <dt>{t('apps.secret')}</dt><dd className="fine">{app.secretRotatedAt ? t('apps.secretRotatedAt', { at: when(app.secretRotatedAt) }) : t('apps.secretHidden')}</dd>
      </dl>
      <div className="stack">
        <fieldset className="stack" style={{ gap: 8 }}>
          <legend>{t('apps.field.scopes')}</legend>
          {SCOPES.map((s) => (
            <label key={s} className="check">
              <input type="checkbox" checked={scopes.includes(s)} onChange={() => setScopes(toggle(scopes, s))} />
              <span><b>{t(SCOPE_KEY[s])}</b> <span className="fine">{t(SCOPE_HINT[s])}</span></span>
            </label>
          ))}
        </fieldset>
        <Field label={t('apps.field.redirects')} required hint={t('apps.field.redirectsHint')}>
          <textarea rows={2} value={redirects} onChange={(e) => setRedirects(e.target.value)} />
        </Field>
        <div>
          <h3 className="small-heading">{t('apps.usage.title')}</h3>
          {uses.length === 0
            ? <p className="fine">{t('apps.usage.none')}</p>
            : <ul className="plain-list" data-testid="annex-usage">
                {uses.map((u) => <li key={u.scope}>{t(SCOPE_KEY[u.scope])} · {t('apps.usage.line', { calls: u.calls, rows: u.rows, at: when(u.last) })}</li>)}
              </ul>}
        </div>
        {err && <p className="ui-error" role="alert">{err}</p>}
        {saved && !dirty && <p className="fine" role="status">{t('common.saved')}</p>}
        <div className="form-actions">
          <button type="button" className="btn btn-primary btn-sm" disabled={busy || !dirty} onClick={save}>{t('apps.save')}</button>
          <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={rotate} data-testid="annex-rotate"><RefreshCw size={14} aria-hidden="true" />{t('apps.rotate')}</button>
          <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={archive}><Archive size={14} aria-hidden="true" />{t('apps.archive')}</button>
        </div>
      </div>
    </section>
  );
}
