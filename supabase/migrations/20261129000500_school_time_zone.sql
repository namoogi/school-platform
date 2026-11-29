-- 156차: 학교 시간대. 화면의 시각은 서버(UTC)나 서울 고정이 아니라 그 학교 시간대로 보인다.
--  · 기본 Asia/Seoul. 태국어 학교는 Asia/Bangkok 으로 시작한다(학교 관리자가 설정에서 바꾼다).
--  · 값은 PostgreSQL 이 아는 IANA 이름만(Asia/Seoul, Asia/Bangkok, America/New_York …).
alter table public.schools add column time_zone text not null default 'Asia/Seoul';
update public.schools set time_zone = 'Asia/Bangkok' where locale = 'th';

create or replace function private.schools_time_zone_check() returns trigger language plpgsql as $$
begin
  if not exists (select 1 from pg_timezone_names where name = new.time_zone) or new.time_zone !~ '^[A-Za-z]+(/[A-Za-z0-9_+-]+){0,2}$' then
    raise exception 'schools: 시간대 이름이 올바르지 않습니다.' using errcode = '22023';
  end if;
  return new;
end $$;
create trigger schools_time_zone_check before insert or update of time_zone on public.schools
  for each row execute function private.schools_time_zone_check();

-- 학교 관리자가 바꾼다(전체 관리자 포함). 바꾼 일은 접근 기록에 남는다
create or replace function app.set_school_time_zone(target uuid, tz text) returns text
language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
begin
  if not app.is_school_admin(target) then
    raise exception '학교 관리자만 시간대를 바꿀 수 있습니다.' using errcode = '42501';
  end if;
  update public.schools set time_zone = tz where id = target;
  perform app.log_access(target, 'school.time_zone', jsonb_build_object('time_zone', tz));
  return tz;
end $$;
revoke all on function app.set_school_time_zone(uuid, text) from public;
grant execute on function app.set_school_time_zone(uuid, text) to authenticated;

-- 학교를 거치지 않는 요청(학생·보호자 '내 기록', 개인 요청)의 시간대: 내 소속 학교 → 내 열람 계정 학교 → 서울
create or replace function app.my_time_zone() returns text
language sql stable security definer set search_path = pg_catalog, public, pg_temp as $$
  select coalesce(
    (select s.time_zone from public.memberships m join public.schools s on s.id = m.school_id where m.user_id = app.uid() order by s.slug limit 1),
    (select s.time_zone from public.portal_accounts a join public.schools s on s.id = a.school_id
      where a.user_id = app.uid() and a.ends_on is null order by a.created_at limit 1),
    'Asia/Seoul')
$$;
revoke all on function app.my_time_zone() from public;
grant execute on function app.my_time_zone() to authenticated;

-- 별관 로그인 신분(148차): 세션 시간대(익명 요청은 UTC)가 아니라 그 학교의 오늘로 계정·보호 관계 기간을 본다
create or replace function private.annex_identity(p_user uuid, p_school uuid)
returns table (kind text, person_id uuid)
language sql stable security definer set search_path = pg_catalog, public, pg_temp as $$
  with d as (select (now() at time zone s.time_zone)::date as today from public.schools s where s.id = p_school)
  (select m.role, null::uuid from public.memberships m where m.user_id = p_user and m.school_id = p_school)
  union all
  (select a.kind, a.person_id from public.portal_accounts a, d
    where a.user_id = p_user and a.school_id = p_school and a.starts_on <= d.today
      and (a.ends_on is null or a.ends_on > d.today)
      and (a.kind = 'student' or exists (select 1 from public.guardian_links g
            where g.school_id = a.school_id and g.guardian_person_id = a.person_id and g.legal_guardian
              and g.starts_on <= d.today and (g.ends_on is null or g.ends_on > d.today)))
      and not exists (select 1 from public.memberships m where m.user_id = p_user and m.school_id = p_school)
    order by a.kind desc limit 1)
  limit 1
$$;
