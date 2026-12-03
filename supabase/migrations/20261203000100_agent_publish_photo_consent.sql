-- 159차 (결정 카드 #35, 2026-12-03 선생님 결정 '확인 요구' — 추천안 A): 작업 토큰으로 공개할 때도 사진 공개 허가 확인을 요구한다.
-- 사람은 공개 창(122차)에서 사진마다 허가를 확인하고, 그 사진 목록이 공개 기록(site_publications.photo_consent_assets)에 남는다.
-- 토큰 공개(publish·자동 공개)는 그 판의 사진이 모두 '사람이 한 번 이상 허가 확인한 사진'일 때만 된다.
-- 아니면 공개를 거부하고(판은 시안으로 남음), 학교 관리자가 공개 창에서 확인해 공개한다.
-- 사진 = 이 학교 그림 자산(mime image/*) 가운데 판 내용 어디든 가리키는 것(PDF 내려받기 블록 제외). 앱의 src/lib/site-photos.ts 와 같은 규칙.
select set_config('request.jwt.claims', '{}', true);

grant create on schema app to agent_writer;
grant create on schema agent to agent_writer;
set local role agent_writer;

-- 판 내용의 사진 중 아직 사람이 허가 확인하지 않은 것 (토큰 함수 안에서만 부른다: 학교는 토큰에서 정함)
create or replace function app.agent_unconfirmed_photos(p_school uuid, p_content jsonb) returns uuid[]
language sql stable security definer set search_path = pg_catalog, public, pg_temp as $$
  with c as (
    select jsonb_set(coalesce(p_content, '{}'::jsonb), '{blocks}', coalesce((
      select jsonb_agg(b) from jsonb_array_elements(case when jsonb_typeof(p_content -> 'blocks') = 'array' then p_content -> 'blocks' else '[]'::jsonb end) b
      where b ->> 'type' is distinct from 'download'), '[]'::jsonb)) as j
  ), s as (
    select distinct v #>> '{}' as v from c, jsonb_path_query(c.j, 'strict $.**') v where jsonb_typeof(v) = 'string'
  )
  select coalesce(array_agg(a.id order by a.id), '{}'::uuid[])
  from public.site_assets a join s on s.v ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' and a.id = s.v::uuid
  where a.school_id = p_school and a.mime like 'image/%'
    and not exists (select 1 from public.site_publications p where p.school_id = p_school and p.photo_consent_assets @> array[a.id])
$$;

-- 자동 공개 전에 미리 본다(공개가 실패하면 저장까지 되돌리지 않고, 시안으로 남기기 위해). 사람이 확인하지 않은 사진 수
create or replace function agent.unconfirmed_photos(p_token text, p_kind text, p_key text, p_version integer) returns integer
language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare c record; eid uuid; body jsonb;
begin
  select * into c from app.agent_enter(p_token);
  perform app.agent_need(c.t_perms, 'publish');
  eid := case when p_kind = any(c.t_kinds) then app.agent_entry_id(c.t_school, p_kind, p_key) end;
  if eid is null then raise exception '이 토큰으로 공개할 수 있는 항목이 아닙니다.' using errcode = '42501'; end if;
  select x.content into body from public.site_entry_versions x
   where x.entry_id = eid and (p_version is null or x.version = p_version) order by x.version desc limit 1;
  return cardinality(app.agent_unconfirmed_photos(c.t_school, body));
end $$;

-- 공개: 40차 정의 + 사진 공개 허가 확인
create or replace function agent.publish_entry(p_token text, p_kind text, p_key text, p_version integer) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare c record; eid uuid; vid uuid; ver integer; body jsonb; pending uuid[];
begin
  select * into c from app.agent_enter(p_token);
  perform app.agent_need(c.t_perms, 'publish');
  eid := case when p_kind = any(c.t_kinds) then app.agent_entry_id(c.t_school, p_kind, p_key) end;
  if eid is null then raise exception '이 토큰으로 공개할 수 있는 항목이 아닙니다.' using errcode = '42501'; end if;
  select x.id, x.version, x.content into vid, ver, body from public.site_entry_versions x
   where x.entry_id = eid and (p_version is null or x.version = p_version) order by x.version desc limit 1;
  if vid is null then raise exception '그 판(%판)이 없습니다.', p_version using errcode = 'P0002'; end if;
  pending := app.agent_unconfirmed_photos(c.t_school, body);
  if cardinality(pending) > 0 then
    raise exception '사람이 공개 허가를 확인하지 않은 사진이 %장 있습니다. 학교 관리자가 공개 창에서 확인하면 공개됩니다.', cardinality(pending)
      using errcode = 'P0001';
  end if;
  insert into public.site_publications(school_id, entry_id, version_id, published_by) values (c.t_school, eid, vid, c.t_by);
  insert into public.agent_token_uses(school_id, token_id, action, target_id, detail)
    values (c.t_school, c.t_id, p_kind || '.publish', vid, jsonb_build_object('kind', p_kind, 'key', p_key, 'version', ver));
  return jsonb_build_object('key', p_key, 'version', ver, 'published', true);
end $$;

revoke all on function app.agent_unconfirmed_photos(uuid, jsonb) from public;
revoke all on function agent.unconfirmed_photos(text, text, text, integer) from public;
grant execute on function agent.unconfirmed_photos(text, text, text, integer) to agent_request;
revoke all on function agent.publish_entry(text, text, text, integer) from public;
grant execute on function agent.publish_entry(text, text, text, integer) to agent_request;

reset role;
revoke create on schema app from agent_writer;
revoke create on schema agent from agent_writer;
