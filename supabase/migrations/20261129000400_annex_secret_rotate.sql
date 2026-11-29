-- 152차(토큰 점검): 학교 앱 비밀값 다시 만들기. 지금까지는 잃어버리거나 샜을 때 '보관 후 새로 등록'뿐이라
-- 앱 번호(client_id)가 바뀌어 앱 설정·홈페이지 블록을 모두 고쳐야 했다. 이제 같은 앱 번호로 비밀값만 바꾼다.
--  · 바꾸는 즉시 옛 비밀값은 통하지 않는다(코드 교환·학사 창구 모두 비밀값 해시를 요청마다 본다).
--  · 바꾼 시각을 남긴다. 사용 중인 앱만, 학교 관리자만(기존 RLS·열 권한).
alter table public.annex_apps add column secret_rotated_at timestamptz;
grant select (secret_rotated_at) on public.annex_apps to authenticated;
grant update (client_secret_sha256, secret_rotated_at) on public.annex_apps to authenticated;

create or replace function private.annex_apps_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' then
    -- 비밀값은 '다시 만들기'(바꾼 시각을 지금으로 함께 남김)로만, 사용 중인 앱에서만 바뀐다
    if new.client_secret_sha256 <> old.client_secret_sha256 and not (
         old.status = 'active' and new.status = 'active'
         and new.secret_rotated_at is distinct from old.secret_rotated_at
         and new.secret_rotated_at between now() - interval '1 minute' and now() + interval '1 minute') then
      raise exception 'annex_apps: 비밀값은 다시 만들기로만 바꿉니다.' using errcode = 'P0001';
    end if;
    if new.school_id <> old.school_id or new.origin <> old.origin or new.client_id <> old.client_id
       or new.created_by <> old.created_by or new.created_at <> old.created_at then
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
