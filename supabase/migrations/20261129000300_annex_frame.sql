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

-- 저장 때 확인(Codex 검토, ADR 0057 '등록 안 된 주소 블록 거부'): 쪽에 넣은 앱 번호 중 그 학교의 사용 중 앱이 아닌 것을 돌려준다.
-- 사람(authenticated)은 그 학교 구성원일 때, 학교 AI(agent_request)는 작업 토큰의 학교로 본다. 앱 번호만 대조하고 다른 칸은 내주지 않는다.
create or replace function app.annex_unknown_apps(p_school uuid, p_token text, p_ids text[]) returns text[]
language plpgsql stable security definer set search_path = pg_catalog, public, pg_temp as $$
declare sid uuid;
begin
  if p_token is not null then
    select t.school_id into sid from public.agent_tokens t
     where p_token ~ '^agt_[0-9a-f]{64}$' and t.token_sha256 = encode(sha256(convert_to(p_token, 'UTF8')), 'hex')
       and t.revoked_at is null and (t.expires_at is null or t.expires_at > now());
  elsif p_school is not null and app.is_member(p_school) then
    sid := p_school;
  end if;
  if sid is null then raise exception 'annex: 학교를 확인할 수 없습니다.' using errcode = '42501'; end if;
  return array(select x from unnest(coalesce(p_ids, '{}')) x
                where not exists (select 1 from public.annex_apps a where a.school_id = sid and a.client_id = x and a.status = 'active'));
end $$;
revoke all on function app.annex_unknown_apps(uuid, text, text[]) from public;
grant execute on function app.annex_unknown_apps(uuid, text, text[]) to authenticated, agent_request;
