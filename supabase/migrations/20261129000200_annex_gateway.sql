-- 149차(ADR 0057 단계 3): 별관 앱 학사 읽기 창구 — 명단·수업(결정 카드 D-30 추천안 '명단·수업만 기본').
--  · 학교 관리자가 앱마다 창구(scopes)를 허용한다. 지금 창구: read:roster, read:courses.
--  · 창구는 사람 요청만 받는다. 앱이 적어 보낸 사람 id는 믿지 않는다. 로그인 공유(148차) 때 발급한 접근 토큰의 jti 해시를
--    DB에 남겨 두고, 창구는 그 해시로 '이 앱이 이 사람에게서 받은 토큰'인지 확인한다(앱 비밀값도 함께 맞춘다).
--  · 내주는 범위 = 앱 창구 ∩ 그 사람의 지금 권한(관리자·교사: 재학생 전체 / 학생: 본인 / 보호자: 법정 보호 자녀).
--  · 민감 칸(건강·상담·가족 사정·성적·출결)은 이 창구에 없다. 학생 기록을 별관에 복사해 쌓지 않는다(id로만 참조).
--  · 쓴 것은 사용 기록(추가만)에 남는다.

alter table public.annex_apps add column scopes text[] not null default '{}'
  check (scopes <@ array['read:roster', 'read:courses']::text[]);
grant select (scopes) on public.annex_apps to authenticated;
grant insert (scopes), update (scopes) on public.annex_apps to authenticated;

-- ── 접근 토큰 묶음 (비공개): 로그인 공유가 발급한 접근 토큰 하나 = 한 줄 ──
create table private.annex_access_grants (
  jti_sha256 text primary key check (jti_sha256 ~ '^[0-9a-f]{64}$'),
  app_id uuid not null,
  school_id uuid not null,
  user_id uuid not null references private.app_users(id),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  foreign key (app_id, school_id) references public.annex_apps(id, school_id)
);
create index annex_access_grants_expires on private.annex_access_grants (expires_at);
revoke all on private.annex_access_grants from public, anon, authenticated;

-- ── 사용 기록 (추가만) ──
create table public.annex_app_uses (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null,
  app_id uuid not null,
  user_id uuid references private.app_users(id),
  scope text not null check (scope in ('read:roster', 'read:courses')),
  row_count integer not null check (row_count >= 0),
  created_at timestamptz not null default now(),
  foreign key (app_id, school_id) references public.annex_apps(id, school_id)
);
create index annex_app_uses_app on public.annex_app_uses (app_id, created_at desc);
create trigger annex_app_uses_immutable before update or delete on public.annex_app_uses
  for each row execute function private.reject_change();
alter table public.annex_app_uses enable row level security;
revoke all on public.annex_app_uses from public, anon, authenticated;
grant select on public.annex_app_uses to authenticated;
create policy annex_app_uses_read on public.annex_app_uses for select to authenticated
  using (app.is_member(school_id) and app.is_school_admin(school_id));

-- ── 코드 교환: 접근 토큰의 jti 해시를 함께 남긴다(148차 함수를 바꾼다) ──
drop function app.annex_redeem(text, text, text, text, text);
create function app.annex_redeem(p_client_id text, p_secret_sha256 text, p_code_sha256 text,
  p_redirect_uri text, p_verifier_challenge text, p_jti_sha256 text, p_seconds integer)
returns table (ok boolean, reason text, user_id uuid, school_id uuid, kind text, person_id uuid, name text, nonce text, scope text)
language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare a public.annex_apps; c private.annex_auth_codes; who record;
begin
  select * into a from public.annex_apps x where x.client_id = p_client_id;
  if not found or a.status <> 'active' or a.client_secret_sha256 <> coalesce(p_secret_sha256, '') then
    return query select false, 'invalid_client', null::uuid, null::uuid, null::text, null::uuid, null::text, null::text, null::text; return;
  end if;
  if p_jti_sha256 is null or p_jti_sha256 !~ '^[0-9a-f]{64}$' or p_seconds is null or p_seconds not between 60 and 3600 then
    return query select false, 'invalid_request', null::uuid, null::uuid, null::text, null::uuid, null::text, null::text, null::text; return;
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
  select * into who from private.annex_identity(c.user_id, c.school_id);
  if who.kind is null then
    return query select false, 'invalid_grant', null::uuid, null::uuid, null::text, null::uuid, null::text, null::text, null::text; return;
  end if;
  insert into private.annex_access_grants (jti_sha256, app_id, school_id, user_id, expires_at)
  values (p_jti_sha256, a.id, c.school_id, c.user_id, now() + make_interval(secs => p_seconds));
  delete from private.annex_access_grants where expires_at < now() - interval '1 day';
  return query select true, null::text, c.user_id, c.school_id, who.kind, who.person_id,
    (select u.display_name from private.app_users u where u.id = c.user_id), c.nonce, c.scope;
end $$;
revoke all on function app.annex_redeem(text, text, text, text, text, text, integer) from public;
grant execute on function app.annex_redeem(text, text, text, text, text, text, integer) to anon;

-- ── 창구 문: 앱 비밀값 · 토큰 묶음(이 앱에서 발급, 기한 안) · 창구 허용 · 학교 상태 · 그 사람의 지금 소속 ──
create or replace function private.annex_gate(p_client_id text, p_secret_sha256 text, p_jti_sha256 text, p_scope text)
returns table (reason text, app_id uuid, school_id uuid, user_id uuid, kind text, person_id uuid)
language plpgsql stable security definer set search_path = pg_catalog, public, pg_temp as $$
declare a public.annex_apps; g private.annex_access_grants; who record;
begin
  select * into a from public.annex_apps x where x.client_id = p_client_id;
  if not found or a.status <> 'active' or a.client_secret_sha256 <> coalesce(p_secret_sha256, '') then
    return query select 'invalid_client'::text, null::uuid, null::uuid, null::uuid, null::text, null::uuid; return;
  end if;
  select * into g from private.annex_access_grants x where x.jti_sha256 = p_jti_sha256 and x.app_id = a.id and x.expires_at > now();
  if not found then return query select 'invalid_token'::text, null::uuid, null::uuid, null::uuid, null::text, null::uuid; return; end if;
  if not (p_scope = any (a.scopes)) then
    return query select 'insufficient_scope'::text, null::uuid, null::uuid, null::uuid, null::text, null::uuid; return;
  end if;
  if exists (select 1 from public.schools c where c.id = a.school_id and c.status = 'suspended') then
    return query select 'invalid_token'::text, null::uuid, null::uuid, null::uuid, null::text, null::uuid; return;
  end if;
  select * into who from private.annex_identity(g.user_id, g.school_id);
  if who.kind is null then return query select 'invalid_token'::text, null::uuid, null::uuid, null::uuid, null::text, null::uuid; return; end if;
  return query select null::text, a.id, a.school_id, g.user_id, who.kind, who.person_id;
end $$;
revoke all on function private.annex_gate(text, text, text, text) from public;

-- 이 사람이 볼 수 있는 학생(person id): 관리자·교사는 지금 재학생 전체, 학생은 본인, 보호자는 지금 법정 보호 자녀
create or replace function private.annex_visible_students(p_school uuid, p_kind text, p_person uuid)
returns table (person_id uuid, relation text)
language sql stable security definer set search_path = pg_catalog, public, pg_temp as $$
  select e.person_id, 'student'::text from public.enrollments_school e
   where p_kind in ('admin', 'teacher') and e.school_id = p_school and e.status = 'enrolled' and e.starts_on <= current_date
  union
  select p_person, 'self' where p_kind = 'student' and p_person is not null
  union
  select g.student_person_id, 'child' from public.guardian_links g
   where p_kind = 'guardian' and g.school_id = p_school and g.guardian_person_id = p_person and g.legal_guardian
     and g.starts_on <= current_date and (g.ends_on is null or g.ends_on > current_date)
$$;
revoke all on function private.annex_visible_students(uuid, text, uuid) from public;

-- ── 명단 v1 ──
create or replace function app.annex_roster_v1(p_client_id text, p_secret_sha256 text, p_jti_sha256 text)
returns table (reason text, person_id uuid, relation text, name text, name_latin text, level_code text, level_name text, directory_optout boolean)
language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare gate record; n integer;
begin
  select * into gate from private.annex_gate(p_client_id, p_secret_sha256, p_jti_sha256, 'read:roster');
  if gate.reason is not null then
    return query select gate.reason, null::uuid, null::text, null::text, null::text, null::text, null::text, null::boolean; return;
  end if;
  return query
    select null::text, v.person_id, v.relation, nm.name, nm.name_latin, l.code, l.name,
           exists (select 1 from public.directory_optouts o where o.school_id = gate.school_id and o.person_id = v.person_id
                    and o.scope in ('all', 'name') and o.starts_on <= current_date and (o.ends_on is null or o.ends_on > current_date))
      from private.annex_visible_students(gate.school_id, gate.kind, gate.person_id) v
      left join lateral (select pn.name, pn.name_latin from public.person_names pn
                          where pn.school_id = gate.school_id and pn.person_id = v.person_id order by pn.version desc limit 1) nm on true
      left join lateral (select e.school_level_id from public.enrollments_school e
                          where e.school_id = gate.school_id and e.person_id = v.person_id and e.status = 'enrolled'
                          order by e.starts_on desc limit 1) en on true
      left join public.school_levels l on l.id = en.school_level_id and l.school_id = gate.school_id
     order by l.sort_order nulls last, nm.name;
  get diagnostics n = row_count;
  insert into public.annex_app_uses (school_id, app_id, user_id, scope, row_count) values (gate.school_id, gate.app_id, gate.user_id, 'read:roster', n);
end $$;
revoke all on function app.annex_roster_v1(text, text, text) from public;
grant execute on function app.annex_roster_v1(text, text, text) to anon;

-- ── 수업 v1: 관리자·교사는 열린·진행 중 수업 전체, 학생·보호자는 본인·자녀가 듣는 수업 ──
create or replace function app.annex_courses_v1(p_client_id text, p_secret_sha256 text, p_jti_sha256 text)
returns table (reason text, offering_id uuid, person_id uuid, subject_code text, subject_name text, section text, term_label text, status text)
language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare gate record; n integer;
begin
  select * into gate from private.annex_gate(p_client_id, p_secret_sha256, p_jti_sha256, 'read:courses');
  if gate.reason is not null then
    return query select gate.reason, null::uuid, null::uuid, null::text, null::text, null::text, null::text, null::text; return;
  end if;
  if gate.kind in ('admin', 'teacher') then
    return query
      select null::text, o.id, null::uuid, s.code, s.name, o.section, t.label, o.status
        from public.course_offerings o
        join public.subjects s on s.id = o.subject_id and s.school_id = o.school_id
        join public.terms t on t.id = o.term_id and t.school_id = o.school_id
       where o.school_id = gate.school_id and o.status in ('open', 'active')
       order by t.label, s.name, o.section;
  else
    return query
      select null::text, o.id, v.person_id, s.code, s.name, o.section, t.label, o.status
        from private.annex_visible_students(gate.school_id, gate.kind, gate.person_id) v
        join public.offering_enrollments oe on oe.school_id = gate.school_id and oe.person_id = v.person_id and oe.status = 'enrolled'
        join public.course_offerings o on o.id = oe.offering_id and o.school_id = gate.school_id and o.status in ('open', 'active')
        join public.subjects s on s.id = o.subject_id and s.school_id = o.school_id
        join public.terms t on t.id = o.term_id and t.school_id = o.school_id
       order by t.label, s.name, o.section;
  end if;
  get diagnostics n = row_count;
  insert into public.annex_app_uses (school_id, app_id, user_id, scope, row_count) values (gate.school_id, gate.app_id, gate.user_id, 'read:courses', n);
end $$;
revoke all on function app.annex_courses_v1(text, text, text) from public;
grant execute on function app.annex_courses_v1(text, text, text) to anon;
