-- 151차(ADR 0057 단계 4): 홈페이지의 '학교 앱' 블록. 공개 쪽은 앱 주소를 직접 싣지 않고 플랫폼 주소(/api/annex/frame/<학교>/<앱 번호>)를 거친다.
-- 그 학교에 등록되어 있고 보관하지 않은 앱일 때만 앱 주소를 돌려준다(앱을 보관하면 끼운 블록도 바로 막힌다). 방문자(anon)가 부른다.
create or replace function app.public_annex_frame(p_slug text, p_client_id text) returns text
language plpgsql stable security definer set search_path = pg_catalog, public, pg_temp as $$
declare sid uuid;
begin
  if p_client_id is null or p_client_id !~ '^anx_[0-9a-f]{24}$' then return null; end if;
  sid := private.open_site(p_slug);
  if sid is null then return null; end if;
  return (select a.origin from public.annex_apps a where a.school_id = sid and a.client_id = p_client_id and a.status = 'active');
end $$;
revoke all on function app.public_annex_frame(text, text) from public;
grant execute on function app.public_annex_frame(text, text) to anon;
