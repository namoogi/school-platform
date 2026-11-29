# 별관 앱 학사 창구 — 명단·수업 (149차, ADR 0057 단계 3)

로그인 공유(`docs/annex/LOGIN.md`)로 받은 **접근 토큰**과 **앱 비밀값**을 함께 보내 학사 자료를 읽는다. 앱 서버에서만 부른다(브라우저에서 부르지 않는다).

## 1. 허용(학교 관리자)
- 창구를 앱마다 켠다: `PATCH /api/annex/apps/<id>` `{ scopes: ["read:roster", "read:courses"] }`
- 켜지 않은 창구는 403(`insufficient_scope`)이다.
- 관리 화면의 '학교 앱' 묶음은 단계 4에서 붙는다.

## 2. 부르는 법
```
GET https://onschools.vercel.app/api/annex/v1/roster
Authorization: Bearer <접근 토큰(로그인 공유 응답의 access_token)>
x-annex-secret: <앱 비밀값 anxs_…>
```
- 응답: `{ items: [...] }`
- 오류
  - 401 `invalid_token`: 토큰이 없음·기한 지남·다른 앱 토큰·그 사람 소속이 끝남
  - 401 `invalid_client`: 앱 비밀값이 틀림, 또는 앱을 보관함
  - 403 `insufficient_scope`: 창구를 허용하지 않음
- 접근 토큰은 10분 동안 쓴다. 지나면 사람을 다시 로그인 공유로 보낸다(조용히 다시 받는 흐름은 학교 로그인이 살아 있으면 화면 없이 지나간다).
- 앱이 사람 id를 적어 보내는 칸은 없다. 누구의 요청인지는 토큰이 정한다.

## 3. 창구별 내용
| 창구 | 주소 | 관리자·교사 | 학생 | 보호자 |
| --- | --- | --- | --- | --- |
| `read:roster` | `/api/annex/v1/roster` | 지금 재학생 전체 | 본인 | 법정 보호 자녀 |
| `read:courses` | `/api/annex/v1/courses` | 열린·진행 중 수업 전체 | 듣는 수업 | 자녀가 듣는 수업(`personId`) |

- 명단 한 줄: `personId`, `relation`(student·self·child), `name`, `nameLatin`, `level { code, name }`, `directoryOptout`
- 수업 한 줄: `offeringId`, `personId`(학생·보호자일 때 누구 수업인지), `subject { code, name }`, `section`, `term`, `status`

## 4. 지킬 것
- **`directoryOptout: true`인 학생 이름은 다른 사람에게 보이지 않는다.** 예: 동아리 신청 현황판에는 "학생 1명"으로만 쓴다. 교직원 화면은 괜찮다.
- 받은 명단을 앱 DB에 쌓지 않는다. 앱 DB에는 `personId`만 남기고, 이름은 그때그때 읽는다.
- 성적·출결·건강·상담·가족 사정은 이 창구에 없다. 필요하면 학교 관리자가 결정 카드로 범위를 정한다(D-30).
- 모든 호출은 사용 기록(`annex_app_uses`: 앱·사람·창구·건수)에 남는다. 학교 관리자가 본다.

## 5. 홈페이지에 끼우기 (151차)
- 홈페이지 편집 화면의 기능 칸 '학교 앱' 블록으로 앱 화면을 쪽 안에 넣는다.
- 구역 설정에서 정한다.
  - 앱
  - 앱 안 경로(`/`로 시작)
  - 높이(작게·보통·크게)
- 공개 쪽은 앱 주소를 직접 싣지 않는다. 플랫폼 주소 `/api/annex/frame/<학교 주소>/<앱 번호>?path=…`를 거친다.
  - 그 학교에 등록되어 있고 보관하지 않은 앱일 때만 앱으로 넘긴다.
  - 앱을 보관하면 끼운 자리는 바로 '쓸 수 없음'으로 바뀐다.
- 앱이 지킬 것
  - 다른 사이트 안에 보이도록 허용한다. 예: `Content-Security-Policy: frame-ancestors https://onschools.vercel.app https://<학교 주소>`
  - 로그인은 끼운 칸 안이 아니라 새 창(맨 위 창)으로 연다. 학교 자체 주소에서는 칸 안의 플랫폼 로그인 쿠키가 막힐 수 있다.
  - 칸 아래에 '새 창에서 열기' 링크가 함께 보인다.
