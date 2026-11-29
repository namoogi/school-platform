-- ADR 0058 후속(2026-11-29 사용자 결정 '기존 토큰도 전체로 넓힘'): 쓰는 중인 홈페이지 작업 토큰을 홈페이지 전체 범위로 한 번 넓힌다.
-- 대상: 폐기·만료되지 않았고, 홈페이지 종류(동화·쪽·소식)를 하나라도 가진 토큰, 홈페이지 기능이 켜진 학교.
-- 넓힌 범위: 종류 = 기존 + 쪽·소식(+ 동화 꾸러미가 켜진 학교면 동화), 주소 제한 없음, 권한 = 기존 + 읽기·올리기·만들기·고치기·보관·공개.
-- 자동 공개는 켜지 않는다(기존에 켜져 있던 것만 그대로). 학사 꾸러미(package) 종류는 건드리지 않는다.
-- 되돌리기: 넓히기 전 범위를 학교별 접근 기록(access_log, action 'agent.token_widen')에 남긴다.

with targets as (
  select t.id, t.school_id, t.kinds, t.keys, t.perms, t.entry_key
  from public.agent_tokens t
  where t.revoked_at is null
    and (t.expires_at is null or t.expires_at > now())
    and t.kinds && array['story', 'page', 'news']
    and 'homepage' = any(private.school_modules(t.school_id))  -- 마이그레이션에는 로그인한 사람이 없어 app.has_module(소속 검사 포함) 대신 private 판독기를 쓴다
), logged as (
  insert into public.access_log(school_id, actor, actor_label, action, detail)
  select school_id, '00000000-0000-0000-0000-000000000000'::uuid, '시스템(ADR 0058 토큰 넓히기)', 'agent.token_widen',
         jsonb_build_object('token', id, 'before', jsonb_build_object('kinds', kinds, 'keys', keys, 'perms', perms, 'entry_key', entry_key))
  from targets
  returning 1
)
update public.agent_tokens t set
  kinds = array(select distinct k from unnest(t.kinds || array['page', 'news']
            || case when 'stories' = any(private.school_modules(t.school_id)) then array['story'] else array[]::text[] end) k order by k),
  keys = null,
  entry_key = null,
  perms = array(select distinct p from unnest(t.perms || array['read', 'upload', 'create', 'edit', 'archive', 'publish']) p order by p)
from targets x
where t.id = x.id;
