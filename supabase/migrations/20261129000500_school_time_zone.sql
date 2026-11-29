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
