# T277-74 main754655d 로컬 병합 준비

T277-74-work-read-contract@tom783/T277-74-work-read-contract:733a65012522bc77b51e14dd731634be1e3c7c37(검증 source clean) · 이번 빌드 미실행 · 기준 원격9c30253/main754655d · 관찰 2026-12-17 00:36 KST

**미게시 준비 결과다.** 계정 결제 확인 질문이 열려 있으므로 이 준비 커밋을 푸시하지 않았고, 원격 CI 재실행·계정/지출/원격 설정 변경·PR 내용 변경도 하지 않았다. 원격 브랜치와 PR83의 head는9c30253으로 둔다. 아래 검증 뒤 추가한 자체 변경은 이 근거 문서뿐이다.

## 입력과 충돌 처리

- 기존 로컬/원격 head: `9c30253a6e7b796ba0fba6f81833b419483a06fa`.
- fetch한 main: `754655d40b889f00b8a067f1d9b3436e44041ae4`, PR88의 실제 병합판이다. PR88은 contract 잡에 웹 API 생성 타입 재현 검사 `pnpm api:web-types:check`를 추가했다.
- main38cbcba 대비 새 변경은 CI 워크플로3줄·CI_PLAN·wiki/log뿐이다. 상품/연결 정책·SERVICE_SPEC·planning/index는 이번 main 변경에 포함되지 않았다.
- 로컬 병합 source: `733a65012522bc77b51e14dd731634be1e3c7c37`. 이전 head와 main이 모두 이 커밋의 조상이다. 리베이스/강제 push 없이 이력을 보존했다.
- 충돌은 wiki/log.md 한 곳이었다. Git의 base/ours/theirs 원본에 `git merge-file --union`을 적용하고 양쪽 모든 날짜 기록이 정확히 한 번씩 남는지 검사했다. 기존 기록과 main의 T277-78/T277-76 기록을 보존했다.
- API 세 파일의 Git blob이 이전9c30253과 동일하다. 한국어 설명2곳·410/공백 q400 호환 조건·재생성 타입을 포함한 이전 검수 수정이 그대로다.
- CI 워크플로와 CI_PLAN은 main754655d의 blob을 그대로 인수했으며 별도 CI 동작을 작성하지 않았다.

## 실제 로컬 확인

| 확인 | 결과 |
| --- | --- |
| 지정 생성 타입 삭제→pnpm api:web-types→api:web-types:check | 성공·재생성 바이트 차이0 |
| git diff --exit-code(재생성 직후) | clean·차이0 |
| pnpm ci:contract | 5파일·329성공·실패0·건너뜀0 |
| 기획 원장·투영 읽기 대조 | 일치·파일 변경0 |
| CI 변경 범위 회귀 | 11건 성공 |
| actionlint1.7.12, shellcheck 비활성(기존 CI와 같음) | 종료0 |
| git diff --check | 오류0 |

이번 변경은 CI/문서/기록의 main 인수다. API/타입/앱 코드가 그대로임을 바이트로 확인해 전체 빌드·단위·실제 DB·브라우저/원격7잡은 다시 실행하지 않았다. 이전 head의 성공이나 차단 run을 이 미게시 head의 원격 판정으로 사용하지 않는다.

## 제한 해소 뒤 이어갈 일

제한 해소 회신 뒤 최신 main을 다시 fetch·대조하고 새 충돌/정책 영향을 확인한다. 그때 준비 내용을 푸시하고 최종 PR head와 같은 원격 run에서 새 생성 타입 검사 단계·7잡 실제 결과/건수와 mergeable/CLEAN을 검증한다. 병합·원장/항목 종료는 조정자가 맡는다. 현재는 원격 브랜치/PR을 그대로 보존한다.

## 보존·실행 지문

```json
{
  "validatedMergeCommit": "733a65012522bc77b51e14dd731634be1e3c7c37",
  "remoteHeadKept": "9c30253a6e7b796ba0fba6f81833b419483a06fa",
  "mainInput": "754655d40b889f00b8a067f1d9b3436e44041ae4",
  "preservedFiles": [
    {
      "gitBlob": "ef672cb7e2a7aa53e1da441aeb6bf3d4bd205184",
      "file": "docs/contracts/openapi.yaml"
    },
    {
      "gitBlob": "467372c73ed2bb6c3390f901f70a58157baadae4",
      "file": "docs/contracts/API.md"
    },
    {
      "gitBlob": "f95e2d7cf54bb29f1f234aa8f459ee94aa88a4ac",
      "file": "apps/web/app/_shell/api.generated.ts"
    }
  ],
  "commands": [
    {
      "name": "contract",
      "startedAt": "2026-12-16T15:34:26.387199+00:00",
      "finishedAt": "2026-12-16T15:34:28.405915+00:00",
      "exitCode": 0,
      "logSha256": "3ca7a9dd09bb88a4cb2471865417d26a0c8e37a54040524044292cbfca7f92d7"
    },
    {
      "name": "planning-scope",
      "startedAt": "2026-12-16T15:34:26.387190+00:00",
      "finishedAt": "2026-12-16T15:34:27.622237+00:00",
      "exitCode": 0,
      "logSha256": "1b4332407fe83988611bbe5428bf674b378067326f810a5402d055473ee870ef"
    }
  ]
}
```
