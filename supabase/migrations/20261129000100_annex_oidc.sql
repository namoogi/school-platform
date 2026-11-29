-- 148차(ADR 0057 단계 2): 학교 별관 앱 로그인 공유 — 플랫폼이 OIDC 제공자가 된다.
--  · 학교 관리자가 별관 앱을 등록한다(이름·주소·돌아갈 주소 허용 목록). 앱 비밀값은 해시만 둔다. 행은 지우지 않고 보관한다.
--  · 인가 코드는 비공개 표에 해시로만 둔다. 사람 요청(authenticated)은 app.annex_authorize 로만 코드를 만들고,
--    앱 서버의 코드 교환은 표 권한이 없는 anon 역할에서 app.annex_redeem 으로만 한다(한 번만 쓰임, PKCE S256, 10분).
--  · 넘기는 신분: 사람 id, 학교 id, 학교 역할(admin·teacher) 또는 열람 계정 종류(student·guardian), person id, 이름.
--    메일·학생 기록은 넘기지 않는다.

create table public.annex_apps (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id),
  name text not null check (length(trim(name)) between 1 and 80),
  origin text not null check (origin ~ '^(https://[a-z0-9.-]+(:[0-9]{2,5})?|http://(localhost|127\.0\.0\.1)(:[0-9]{2,5})?)$'),
  redirect_uris text[] not null check (cardinality(redirect_uris) between 1 and 10),
  client_id text not null unique check (client_id ~ '^anx_[0-9a-f]{24}$'),
  client_secret_sha256 text not null check (client_secret_sha256 ~ '^[0-9a-f]{64}$'),
  status text not null default 'active' check (status in ('active', 'archived')),
  created_by uuid not null default app.uid() references private.app_users(id),
  created_at timestamptz not null default now(),
  archived_at timestamptz,
  check ((status = 'archived') = (archived_at is not null)),
  unique (id, school_id)
);
create index annex_apps_school on public.annex_apps (school_id, created_at desc);

create trigger annex_apps_no_delete before delete on public.annex_apps for each row execute function private.reject_delete();
-- 등록한 뒤 바꿀 수 있는 것: 이름·돌아갈 주소·보관. 학교·주소·앱 번호·비밀값·만든 사람은 그대로
-- 돌아갈 주소는 모두 등록한 주소(origin) 아래여야 한다. 조각(#)·공백은 받지 않는다(트리거 안에서 검사해 권한 문제가 없게)
create or replace function private.annex_apps_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' then
    if new.school_id <> old.school_id or new.origin <> old.origin or new.client_id <> old.client_id
       or new.client_secret_sha256 <> old.client_secret_sha256 or new.created_by <> old.created_by or new.created_at <> old.created_at then
      raise exception 'annex_apps: 학교·주소·앱 번호·비밀값은 바꿀 수 없습니다. 새로 등록하세요.' using errcode = 'P0001';
    end if;
    if old.status = 'archived' and new.status <> 'archived' then
      raise exception 'annex_apps: 보관한 앱은 되살리지 않습니다. 새로 등록하세요.' using errcode = 'P0001';
    end if;
  end if;
  if exists (select 1 from unnest(new.redirect_uris) u
             where u is null or length(u) > 300 or u ~ '[#\s]' or not (u = new.origin or starts_with(u, new.origin || '/'))) then
    raise exception 'annex_apps: 돌아갈 주소는 등록한 앱 주소 아래여야 합니다.' using errcode = '22023';
  end if;
  return new;
end $$;
create trigger annex_apps_guard before insert or update on public.annex_apps for each row execute function private.annex_apps_guard();

alter table public.annex_apps enable row level security;
revoke all on public.annex_apps from public, anon, authenticated;
grant select (id, school_id, name, origin, redirect_uris, client_id, status, created_by, created_at, archived_at) on public.annex_apps to authenticated;
grant insert (school_id, name, origin, redirect_uris, client_id, client_secret_sha256) on public.annex_apps to authenticated;
grant update (name, redirect_uris, status, archived_at) on public.annex_apps to authenticated;
create policy annex_apps_read on public.annex_apps for select to authenticated
  using (app.is_member(school_id) and app.is_school_admin(school_id));
create policy annex_apps_insert on public.annex_apps for insert to authenticated
  with check (app.is_member(school_id) and app.is_school_admin(school_id) and created_by = app.uid());
create policy annex_apps_update on public.annex_apps for update to authenticated
  using (app.is_member(school_id) and app.is_school_admin(school_id))
  with check (app.is_member(school_id) and app.is_school_admin(school_id));

-- ── 인가 코드 (비공개) ────────────────────────────────────
create table private.annex_auth_codes (
  code_sha256 text primary key check (code_sha256 ~ '^[0-9a-f]{64}$'),
  app_id uuid not null,
  school_id uuid not null,
  user_id uuid not null references private.app_users(id),
  redirect_uri text not null,
  code_challenge text not null check (code_challenge ~ '^[A-Za-z0-9_-]{43}$'),
  nonce text check (nonce is null or length(nonce) <= 200),
  scope text not null check (scope ~ '^[a-z ]{1,100}$'),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '10 minutes',
  used_at timestamptz,
  foreign key (app_id, school_id) references public.annex_apps(id, school_id)
);
create index annex_auth_codes_expires on private.annex_auth_codes (expires_at);
revoke all on private.annex_auth_codes from public, anon, authenticated;

-- 이 사람이 그 학교에서 무엇인가: 구성원 역할 → 열람 계정 종류. 둘 다 아니면 null
create or replace function private.annex_identity(p_user uuid, p_school uuid)
returns table (kind text, person_id uuid)
language sql stable security definer set search_path = pg_catalog, public, pg_temp as $$
  (select m.role, null::uuid from public.memberships m where m.user_id = p_user and m.school_id = p_school)
  union all
  (select a.kind, a.person_id from public.portal_accounts a
    where a.user_id = p_user and a.school_id = p_school and a.starts_on <= current_date
      and (a.ends_on is null or a.ends_on > current_date) -- 열람 계약(private.portal_people)과 같이 끝낸 날부터 막는다
      -- 보호자는 지금 법정 보호 관계가 있는 자녀가 있을 때만(열람 계약과 같은 조건)
      and (a.kind = 'student' or exists (select 1 from public.guardian_links g
            where g.school_id = a.school_id and g.guardian_person_id = a.person_id and g.legal_guardian
              and g.starts_on <= current_date and (g.ends_on is null or g.ends_on > current_date)))
      and not exists (select 1 from public.memberships m where m.user_id = p_user and m.school_id = p_school)
    order by a.kind desc limit 1)
  limit 1
$$;
revoke all on function private.annex_identity(uuid, uuid) from public;

-- 사람이 로그인한 채로 부른다(authenticated). 앱·돌아갈 주소·소속을 확인하고 코드 해시를 남긴다.
-- 오류는 이유 이름만 돌려준다(앱이 돌아갈 주소로 넘길지 화면에 보일지는 서버가 정한다)
create or replace function app.annex_authorize(p_client_id text, p_redirect_uri text, p_code_sha256 text,
  p_code_challenge text, p_nonce text, p_scope text)
returns table (ok boolean, reason text, app_name text, school_id uuid)
language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare a public.annex_apps; who record;
begin
  if app.uid() is null then return query select false, 'login', null::text, null::uuid; return; end if;
  select * into a from public.annex_apps x where x.client_id = p_client_id;
  if not found or a.status <> 'active' then return query select false, 'client', null::text, null::uuid; return; end if;
  if p_redirect_uri is null or not (p_redirect_uri = any (a.redirect_uris)) then
    return query select false, 'redirect', a.name, a.school_id; return;
  end if;
  if exists (select 1 from public.schools c where c.id = a.school_id and c.status = 'suspended') then
    return query select false, 'school', a.name, a.school_id; return;
  end if;
  select * into who from private.annex_identity(app.uid(), a.school_id);
  if who.kind is null then return query select false, 'member', a.name, a.school_id; return; end if;
  insert into private.annex_auth_codes (code_sha256, app_id, school_id, user_id, redirect_uri, code_challenge, nonce, scope)
  values (p_code_sha256, a.id, a.school_id, app.uid(), p_redirect_uri, p_code_challenge, nullif(p_nonce, ''), p_scope);
  delete from private.annex_auth_codes where expires_at < now() - interval '1 day';
  return query select true, null::text, a.name, a.school_id;
end $$;
revoke all on function app.annex_authorize(text, text, text, text, text, text) from public;
grant execute on function app.annex_authorize(text, text, text, text, text, text) to authenticated;

-- 앱 서버가 부른다(anon, 표 권한 없음). 앱 비밀값·코드·돌아갈 주소·PKCE를 모두 맞춰야 신분을 돌려준다. 코드는 한 번만
create or replace function app.annex_redeem(p_client_id text, p_secret_sha256 text, p_code_sha256 text,
  p_redirect_uri text, p_verifier_challenge text)
returns table (ok boolean, reason text, user_id uuid, school_id uuid, kind text, person_id uuid, name text, nonce text, scope text)
language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare a public.annex_apps; c private.annex_auth_codes; who record;
begin
  select * into a from public.annex_apps x where x.client_id = p_client_id;
  if not found or a.status <> 'active' or a.client_secret_sha256 <> coalesce(p_secret_sha256, '') then
    return query select false, 'invalid_client', null::uuid, null::uuid, null::text, null::uuid, null::text, null::text, null::text; return;
  end if;
  select * into c from private.annex_auth_codes x where x.code_sha256 = p_code_sha256 for update;
  if not found or c.app_id <> a.id then
    return query select false, 'invalid_grant', null::uuid, null::uuid, null::text, null::uuid, null::text, null::text, null::text; return;
  end if;
  if c.used_at is not null or c.expires_at < now() or c.redirect_uri <> coalesce(p_redirect_uri, '')
     or c.code_challenge <> coalesce(p_verifier_challenge, '') then
    update private.annex_auth_codes set used_at = coalesce(used_at, now()) where code_sha256 = c.code_sha256;
    return query select false, 'invalid_grant', null::uuid, null::uuid, null::text, null::uuid, null::text, null::text, null::text; return;
  end if;
  update private.annex_auth_codes set used_at = now() where code_sha256 = c.code_sha256;
  -- 코드를 받은 뒤 소속이 끝났으면 내주지 않는다
  select * into who from private.annex_identity(c.user_id, c.school_id);
  if who.kind is null then
    return query select false, 'invalid_grant', null::uuid, null::uuid, null::text, null::uuid, null::text, null::text, null::text; return;
  end if;
  return query select true, null::text, c.user_id, c.school_id, who.kind, who.person_id,
    (select u.display_name from private.app_users u where u.id = c.user_id), c.nonce, c.scope;
end $$;
revoke all on function app.annex_redeem(text, text, text, text, text) from public;
grant execute on function app.annex_redeem(text, text, text, text, text) to anon;
