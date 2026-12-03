# 별관 앱 로그인 공유 (OIDC) — 학교 AI가 앱을 만들 때 보는 안내

148차, ADR 0057 단계 2. 별관 앱은 자체 회원 가입·비밀번호를 두지 않는다. 플랫폼 로그인을 그대로 쓴다.

## 1. 등록(학교 관리자)
- `POST /api/annex/apps`에 다음을 보낸다(로그인한 학교 관리자, 같은 출처).
  - `{ name, origin, redirectUris }`
  - `origin`은 `https://…`이다. 개발 중에는 `http://localhost:포트`도 된다.
  - `redirectUris`는 `origin` 아래 주소 1~10개다.
- 응답에는 `clientId`(`anx_…`)와 `clientSecret`(`anxs_…`)가 있다.
  - **비밀값은 이 응답에서 한 번만 보인다.** 앱 서버의 비밀 설정(예: Vercel Sensitive 환경 변수)에 넣고 따로 보관한다.
  - 잃어버리면 앱을 보관하고 새로 등록한다.
- 고치기·보관: `PATCH /api/annex/apps/<id>`
  - 고치기: `{ name?, redirectUris? }`
  - 보관: `{ archive: true }`
  - 보관한 앱은 되살리지 않는다.
- 관리 화면의 '학교 앱' 묶음은 단계 4에서 붙는다.

## 2. 로그인 흐름(인가 코드 + PKCE S256)
1. 안내 문서를 읽는다: `https://onschools.vercel.app/.well-known/openid-configuration`
   - 대부분의 OIDC 라이브러리는 이 주소 하나로 설정된다(예: `openid-client`, Auth.js의 OIDC 제공자).
2. 브라우저를 `authorization_endpoint`로 보낸다. 붙이는 값:
   - `response_type=code`
   - `client_id`
   - `redirect_uri`: 등록한 주소와 글자까지 같아야 한다
   - `scope=openid profile`
   - `state`, `nonce`
   - `code_challenge`, `code_challenge_method=S256`
3. 로그인하지 않은 사람은 플랫폼 로그인 화면을 거쳐 돌아온다.
   - 돌아올 때 `?code=…&state=…&iss=…`를 받는다.
   - 그 학교 사람이 아니면 `?error=access_denied`를 받는다.
4. 앱 **서버**가 `token_endpoint`로 코드를 바꾼다.
   - 형식: `application/x-www-form-urlencoded`
   - 앱 인증: Basic 또는 `client_id`·`client_secret` 본문
   - 본문: `grant_type=authorization_code`, `code`, `redirect_uri`, `code_verifier`
   - 코드는 10분 안에 한 번만 쓴다.
5. 응답의 `id_token`(ES256)을 `jwks_uri` 키로 확인한다. `iss`·`aud`(=client_id)·`exp`·`nonce`를 본다.

## 3. 받는 신분
| 칸 | 뜻 |
| --- | --- |
| `sub` | 플랫폼 사람 id(바뀌지 않음). 앱 DB에서는 이 id로만 사람을 가리킨다 |
| `school_id` | 앱을 등록한 학교 |
| `school_role` | 구성원은 `admin`·`teacher`, 열람 계정은 `student`·`guardian` |
| `person_id` | 열람 계정일 때 그 사람의 학적 person id |
| `name` | `profile` 범위일 때 표시 이름 |

- 메일·학생 기록은 오지 않는다.
- 학생 기록이 필요하면 단계 3 창구(`annex` 계약)로 그때그때 읽는다. 앱 DB에 복사해 쌓지 않는다.
- `access_token`(10분)은 `userinfo_endpoint`에 쓴다.
- 학사 창구(`docs/annex/GATEWAY.md`)도 이 접근 토큰을 받는다. DB가 토큰 묶음으로 다시 확인하므로, 앱이 적어 보낸 신분은 쓰지 않는다.

## 4. 하지 않는 것
- 암묵 흐름, 새로 고침 토큰, 브라우저에 앱 비밀값 두기, 등록하지 않은 돌아갈 주소, 다른 학교 사람 로그인.
