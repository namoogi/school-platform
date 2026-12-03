# 159차: 작업 토큰 공개도 사람이 허가 확인한 사진만 (ADR 0059)

> **요약** AI 작업 토큰이 사진 든 판을 공개(자동 공개 포함)할 때, 그 사진이 사람이 공개 창에서 허가 확인한 사진이 아니면 공개되지 않고 시안으로 남는다. 관리자가 공개 창에서 한 번 확인한 사진은 그 뒤 AI가 공개할 수 있다.

## 결정
- 2026-12-03 선생님이 통합 관리 세션 선택창에서 '확인 요구 (추천)'를 고르심. 전달 문구('…AI 토큰을 발급하지 않음')가 두 뜻으로 읽혀 결정 카드 #35(기한 진행, 추천 A)로 뜻을 적었다. A = 사람이 확인한 사진만 토큰 공개.

## 한 일
- 마이그레이션 `20261203000100_agent_publish_photo_consent.sql`: `app.agent_unconfirmed_photos`(판 내용의 이 학교 그림 자산 중 사람 확인 기록이 없는 것), `agent.unconfirmed_photos`(자동 공개 전 미리 보기), `agent.publish_entry`에 검사 추가.
- `src/lib/agent.ts` 자동 공개: 확인 안 된 사진이 있으면 공개하지 않고 `published: false, photo_consent_needed: n`(저장은 그대로).
- `src/lib/site-photos.ts`: 내용 어디든 id를 모으도록 바꿔 언어별 그림(`images`)도 사람 공개 창에 나오게(122차의 빠진 곳).
- 문구 `db.v.agentPhotoConsent`(한·영·태). AGENTS.md, `docs/agents/README.md`, ADR 0059.

## 검증
- `npm run test:unit` 301, `npm test` 756(새 `round159` 6: 미확인 사진 공개 거부, 자동 공개는 시안으로, 사진 없는 판은 그대로, 관리자 확인 뒤 통과·토큰 기록 칸은 비움, 새 사진은 다시 막힘, 다른 학교 확인 미사용·범위 밖 거부), `npm run build`, `npm run test:e2e` 57/57.

## 남은 것
- 운영 배포 뒤 점검 계정으로 토큰 공개는 시험하지 않는다(쓰기 금지). 함수 적용은 배포 로그로 확인.
