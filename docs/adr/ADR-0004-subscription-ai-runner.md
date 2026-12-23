# ADR-0004 판매자 구독 AI를 로컬 실행기로 쓰기 — 실행기가 통제하고, 판매자 PC의 공식 AI 프로그램이 칸만 채운다

> 작성: 개발 총괄 · 2026-12-12 · 개발 총괄 항목 244 · 요청: 오너 되물음(2026-12-12)
> 상태: **채택**(2026-12-12 오너 결정 DEC-025: 실행기 통제 + 판매자 PC 공식 AI, 보조로 로컬 MCP · 버튼과 판매자가 켠 예약 모두 · AI 회사에 허가·서면 확인 요청 안 함 → 부록 질문 2는 오너가 기각)
> 입력: [ADR-0003](ADR-0003-runtime-ai-revision.md) 2절·3절 · [SERVICE_SPEC](../SERVICE_SPEC.md) BR-015·BEH-AI·SCR-12 · [오너 결정 원문 12/12](../decisions/OWNER_2026-12-12.md) DEC-022·025
> 대체: ADR-0003의 **2-2 (1)행 판정, 2-3 추천 구조, 3-3 표의 "AI CLI 자동 호출: 하지 않음" 행**. 나머지(3절 작업 계약, 4·5절)는 그대로 유효하다.
> 근거 표시: **공식**(제공사 원문 인용) · **2차**(보도) · **[해석]**(개발 총괄이 원문에서 읽어 낸 것) · **[미확인]**(확인 못 함). 약관 문구는 모두 2026-12-12에 다시 읽었다(9절).

> **현행 표시(2026-12-24, T277-139).** 이 ADR의 채택(DEC-025)은 유효하지만 오너가 "AI로 채우기"와 Mac 실행기를 다음 버전으로 미뤘다([DEC-045](../SERVICE_SPEC.md#5-결정-목록), [SERVICE_SPEC 0절](../SERVICE_SPEC.md#0-범위와-확정-상태)). 아래 본문은 2026-12-12의 결정 이력이라 고치지 않았다. 지금은 이렇게 나눠 읽는다.
>
> | 구분 | 해당하는 부분 |
> |---|---|
> | **1단계에 적용** | 서버는 AI 회사를 부르지 않고 서비스가 AI 비용을 내지 않음(DEC-022). 판매자의 AI 로그인 정보와 API 키를 받지 않음. AI가 없어도 주문 처리가 끝까지 감: 규칙으로 못 푼 칸은 비워 강조하고 판매자가 직접 채움(SCN-INT-05) |
> | **다음 버전의 기준** | 나머지 전부: 약관 조건 C1~C11(2-3), 구조안과 설계(4·5절), 기획 개정안(6절), 착수 전 확인(7절). 1단계 구현·시험·화면의 근거로 쓰지 않는다. 약관은 2026-12-12에 읽은 내용이므로 다음 버전을 시작할 때 다시 확인한다 |

---

## 0. 오너용 요약 (쉬운 말)

1. 오너 말이 맞다. AI 앱에 일을 통째로 맡기면 AI가 순서와 범위를 마음대로 정해 매번 결과가 다르다. 그래서 **일의 순서·입력·결과 모양·검사·기록은 실행기가 정하고, AI는 실행기가 내준 빈 칸 하나만 채운다.**
2. AI는 **판매자 PC에 판매자가 직접 설치하고 직접 로그인한 공식 AI 프로그램(Claude Code·Antigravity)**을 실행기가 띄워서 쓴다. 비용은 판매자 구독에서 나가고, 우리 서버는 AI 회사를 부르지 않는다(서비스 AI 비용 0).
3. 다시 읽어 보니 Anthropic 문서에 **"제품 안에서 Claude Code를 실행하되, 고친 적 없는 원본 프로그램이고, 이용자 각자가 자기 구독으로 로그인하면 된다"**는 조건이 적혀 있다. ADR-0003은 이 줄을 놓쳐 "회색"으로 봤다. 조건을 지키면 **허용 쪽**으로 고친다.
4. Google도 12월 1일경 약관을 고쳐 **"다른 프로그램이 원본 Antigravity를 도구로 부르는 것"을 명시적으로 허용**했다. 어기면 Antigravity만 정지되고 Google 계정은 무사하다.
5. OpenAI(ChatGPT·Codex)는 여전히 **"상업 서비스가 ChatGPT 로그인을 쓰는 것은 허용한 적 없다"**고 적어 둔다. Codex는 실행기가 직접 부르지 않고, 판매자가 Codex를 열어 쓰는 길(보조안 B)만 둔다.
6. 안전선: AI는 **판매자가 버튼을 누를 때, 또는 판매자가 직접 켜 둔 예약 시각에만** 돈다. **우리 서버가 원격으로 아무 때나 AI를 깨우는 것은 하지 않는다**(이러면 "사업자가 이용자 구독으로 대신 요청"이 된다).
7. AI는 판매처·공급사에 아무것도 쓰지 않는다. AI 결과는 "제안"이고 판매자가 확인해야 반영되며, 발주·송장은 지금처럼 정해진 절차가 한다.
8. PC가 꺼져 있거나, AI 프로그램이 없거나, 구독 한도가 다 됐으면 AI 칸만 비고 **주문 처리는 끝까지 간다.**
9. Orca와 같은 자리지만 다른 점도 있다: Orca는 사용자가 자기 일을 자기 도구로 시키고, sellerOrder는 **돈을 받는 회사가 만든 작업 내용**을 판매자 구독으로 돌린다. 그래서 하루 사용량 상한·화면 표시·원격 실행 금지를 더 엄격하게 둔다.
10. 오너가 고를 것 2개(맨 끝 질문 카드): 예약 실행까지 허용할지, 외부 판매자 시범 전에 Anthropic에 서면 확인을 받을지.

---

## 1. 무엇을 다시 정하나

| 오너 되물음(12/12) | ADR-0003의 답 | 이 ADR |
|---|---|---|
| AI 앱이 MCP로 발주·송장까지 직접 할 수 있는데 실행기가 왜 필요한가 | 원격 MCP 기본: 판매자 AI 앱이 일감을 가져가 처리 | 맞는 지적. 원격 MCP는 **AI가 순서·범위를 정한다** → 일관성·업무 제어가 약하다(3절 비교) |
| 실행기는 작업 일관성·명확한 업무 제어를 보완해야 한다 | 실행기는 브라우저 절차만, AI 없음 | **실행기 = AI 일감의 통제층**. AI는 정해진 칸만 채움(4절) |
| 서비스가 AI 비용을 내면 안 된다 | 같음(DEC-022) | 같음. 서버는 AI 제공사를 부르지 않는다 |
| 사용자 구독·본인 계정으로, Orca처럼 | CLI 호출은 "회색~금지"라 하지 않음 | 약관 재확인 결과 **조건부 허용(Claude·Antigravity)**, OpenAI만 불가 유지(2절). 조건 목록(2-3절) |

## 2. 약관 재확인 (확인일 2026-12-12)

### 2-1. 묻는 경우 하나

**"판매자 PC에서, 판매자 본인 로그인으로, 고치지 않은 공식 실행 파일을, 판매자가 시작한 작업에, 유료 제3자 제품(sellerOrder 실행기)이 하위 프로세스로 띄워 쓴다."** 이것이 허용인가.

### 2-2. 제공사별 판정

| 제공사·실행 파일 | 허용 쪽 원문 (공식) | 제한 쪽 원문 (공식) | 판정 [해석] | ADR-0003 2-2 대비 |
|---|---|---|---|---|
| **Anthropic** Claude Code CLI(`claude -p`) — Pro·Max 로그인 | ① "preinstalling or running Claude Code in your products or services … requires agreeing to our Commercial Terms of Service and complying with the conditions below" ② "The Claude Code binary must not be modified." ③ "Customers may not pay for, resell, or intermediate Claude usage on their end users' behalf. Each end user must authenticate with their own Anthropic API key, **Claude subscription plan credentials**, or 3P inference provider credential" ④ "Nor does it prevent an end user from signing in to the unmodified Claude Code binary with their own Claude subscription, including where a platform hosts Claude Code" | ⑤ "Anthropic does not permit third-party developers to offer Claude.ai login into their own applications, or to route requests through Free, Pro, Max, or Ultra plan credentials on behalf of their users" ⑥ "developers may not collect, store, or intermediate Claude.ai credentials or session tokens — sign-in to a Claude account must complete through Anthropic's own flow" ⑦ "Advertised usage limits … assume ordinary, individual usage of Claude Code and the Agent SDK" ⑧ "may do so without prior notice" ⑨ Agent SDK: "Unless previously approved, Anthropic does not allow third party developers to offer claude.ai login or rate limits for their products, including agents built on the Claude Agent SDK" | **조건부 허용.** ①~④가 "제품 안에서 원본 Claude Code를 돌리고 이용자가 자기 구독으로 로그인"을 명시적으로 그린다. ⑤의 "대신 요청"은 **사업자가 요청 시점·내용을 정해 이용자 구독으로 보내는 것**으로 읽힌다 → 판매자가 시작한 작업·판매자 PC·판매자 화면에 보이는 실행이면 ③④ 쪽. Agent SDK 라이브러리로 만들면 ⑨에 걸리므로 **SDK를 쓰지 않고 CLI를 직접 띄운다.** 위험: ⑦ 사용량, ⑧ 예고 없는 제재 | **[변경] 회색 → 조건부 허용.** ADR-0003은 ⑤만 보고 ①~④의 제품 조항을 판정에 넣지 않았다 |
| **OpenAI** Codex CLI(`codex exec`)·Codex SDK·app-server — ChatGPT Plus·Pro 로그인 | "If you've built a local or open-source application using Codex app-server authentication, you can continue using it" / 상업 앱은 Sign in with ChatGPT: "available to selected commercial partners through a limited trial" | "App-server authentication has never been permitted for commercial or hosted services." / "Use API key authentication for programmatic Codex CLI workflows, such as CI/CD jobs." / "API keys are still the recommended default for automation." | **유료 제3자 제품이 부르는 것은 불가.** `codex exec`를 직접 이름 짚은 금지 문구는 없다 [미확인]. 그러나 Codex SDK는 app-server를 쓰고, 자동화는 API 키 권장이며, 상업 앱의 공식 길은 Sign in with ChatGPT 파트너뿐이다 → 실행기가 Codex를 부르지 않는다 | 변경 없음. `codex exec` 명시 금지가 없다는 점만 [미확인]으로 보탬 |
| **Google** Antigravity CLI(`agy -p`) — Google AI Pro·Ultra 로그인 (Gemini CLI는 2026-06-18 Antigravity CLI로 대체) | 약관 6조: "running the unmodified Antigravity harness through its supported interfaces", "calling it as a tool or subagent from another harness", "using the Antigravity CLI in headless mode" / FAQ: "running the unmodified Antigravity CLI in headless mode (agy -p) … is permitted under our Terms of Service" | "using entitlements or credentials (such as OAuth tokens) directly within third-party software, tools, or services outside the official Antigravity runtime" / "repurposing the Antigravity harness to act as a raw model proxy for an external agent loop or inference backend" / "sharing, pooling, or reselling individual entitlements across multiple users" / 벌칙 "suspension of your Antigravity access with an appeal path" · "no impact on your broader Google account" | **조건부 허용.** 원본 `agy -p`를 하위 실행으로 부르는 것은 명시 허용. 단 "추론 백엔드용 원시 모델 프록시" 금지에 걸리지 않게 **실행기가 많은 판매자 요청을 모아 돌리는 통로가 아니라 판매자 한 명의 작업 단위로만** 쓴다. 상업 이용 조항은 없다 [미확인] | **[변경] 회색 → 조건부 허용.** 2026-12-01경 약관 개정(2차: Sulat 2026-12-01), 벌칙이 Google 계정이 아닌 Antigravity 접근 정지로 좁아짐 |

**기타 확인**

- Anthropic 소비자 약관(2025-10-08 시행): API 키 또는 **Anthropic이 명시적으로 허락한 경우**를 빼고 봇·스크립트 같은 자동 수단 접근 금지 (공식, 번역). 위 Claude Code 법률 문서 ③④가 그 "명시적 허락"에 해당한다고 읽는다 [해석].
- Anthropic 과금: "when you're signed in with your Claude plan, the Claude Agent SDK and `claude -p` still draw from your subscription limits" (공식, 2026-10-30 페이지) — 과금 설명이지 허용 근거는 아니다.
- **기술 위험 (공식):** "`--bare` is the recommended mode for scripted and SDK calls … and will become the default for `-p` in a future release." 그리고 bare 모드는 "doesn't use your claude.ai login". 즉 **언젠가 `claude -p`의 기본값이 구독 로그인을 쓰지 않게 바뀔 수 있다.** 그때 구독으로 계속 돌릴 공식 플래그가 있을지 [미확인] → 4-6절 대응.
- 제재 보도(2차): Anthropic 2026-02 "제3자 하네스의 구독 토큰 사용 금지" 명확화, 2026-04 외부 도구 차단·과금 변경(2026-06-15 보류). 대상은 **구독 토큰을 꺼내 다른 프로그램에서 쓴 경우·Claude Code로 위장한 경우**였다. 원본 바이너리를 띄운 경우의 제재 보도는 찾지 못했다. 2026-11~12 새 제재 보도도 찾지 못했다.

### 2-3. 실행기가 "허용 쪽"에 서기 위한 조건 (전부 지킨다)

| # | 조건 | 근거 |
|---|---|---|
| C1 | 판매자가 **공식 경로로 직접 설치**한다. 실행기는 AI 프로그램을 내려받거나 묶어 배포하지 않는다(설치 안내 링크만) | ① "preinstalling" 조항을 피하고 판매자 소유를 분명히 [해석] |
| C2 | 판매자가 **공식 로그인 흐름**(`claude` 첫 실행 로그인, `agy` 로그인)으로 직접 로그인한다. 실행기는 토큰 파일·키체인 항목을 **읽지도, 복사하지도, 서버로 보내지도 않는다.** 설정 폴더도 바꾸지 않는다(기본 위치 그대로) | ⑥, Antigravity "credentials … outside the official runtime" |
| C3 | **고치지 않은 실행 파일**을 그대로 띄운다. 인증 방식 끄기·요청 머리글 위장·다른 프로그램 이름 사칭 없음 | ②, Antigravity "unmodified" |
| C4 | **판매자가 시작한 작업만.** 판매자가 누른 버튼, 또는 판매자가 실행기 화면에서 직접 켠 예약(시각·하루 상한이 보임). 서버가 실행을 즉시 깨우거나 시각을 정하지 않는다 | ⑤ "on behalf of their users" 회피 [해석] |
| C5 | **작업 지시문(프롬프트)은 실행기 배포본 안에 고정**한다(서명된 버전, 판매자가 열람 가능). 서버는 데이터(가린 입력·후보 목록·출력 스키마)만 준다. 서버가 원격으로 지시문을 바꾸거나 새 종류의 일을 넣지 못한다 | ⑤ — 원격에서 요청 내용을 정하면 "사업자가 대신 요청" [해석] |
| C6 | **보통의 개인 사용량 안.** 판매자 한 명의 그날 일감만, 하루 호출 상한(기본 40회 [추정]), 한 번에 묶음 하나 | ⑦ |
| C7 | 우리가 AI 사용료를 **받거나 내거나 중개하지 않는다.** 요금표·안내에 "AI 포함" 표기 금지 | ③ |
| C8 | 판매자 **화면에 보인다**: 실행기 아이콘 "내 Claude로 처리 중(3/12)", 호출 기록(시각·건수·소요) 열람, 언제든 끄기 | ⑤ 판매자가 통제하는 사용임을 드러냄 [해석] |
| C9 | **Agent SDK 라이브러리·Codex SDK·app-server를 쓰지 않는다.** CLI 실행 파일만 | ⑨, OpenAI app-server 문구 |
| C10 | 이름에 "Claude Code"·로고를 쓰지 않는다. "판매자 PC의 Claude Code를 사용" 같은 평문 설명만 | Claude Code 이름 사용 조항 (공식) |
| C11 | 사업자 쪽은 Anthropic Commercial Terms 동의 상태를 갖춘다(API 콘솔 계정 개설 = 동의) [미확인: 실행만 하는 제품에도 별도 절차가 필요한지] | ① |

## 3. Orca는 실제로 어떻게 하나 (이 PC에서 2026-12-12 확인)

이 문서를 쓰는 작업자 자체가 Orca가 띄운 Claude Code다. 프로세스를 직접 확인했다.

| 항목 | 확인한 것 |
|---|---|
| 실행 파일 | `/Users/hellground/.local/bin/claude` (Claude Code 2.1.345, 사용자가 설치한 공식 배포본). Codex도 `codex-cli 0.166.0` 사용자 설치본 |
| 띄우는 방식 | `orca-provider-exec`가 하위 프로세스로 `claude --output-format stream-json --input-format stream-json --permission-prompt-tool=stdio --setting-sources=user,project,local --session-id=… --dangerously-skip-permissions …` 실행. 환경 변수 `CLAUDE_CODE_ENTRYPOINT=orca`, `CLAUDE_AGENT_SDK_VERSION=0.3.330` |
| 로그인 | `orca account add`가 **사용자 터미널에서 `claude login`/`codex login`을 그대로 실행**하고, 계정마다 별도 설정 폴더(`CLAUDE_CONFIG_DIR=…/orca/claude-profiles/<id>/home`)를 지정. 로그인 자체는 제공사 공식 흐름 |
| 누가 시키나 | 사용자, 또는 **사용자가 만든 총괄 봇**이 같은 PC의 작업자에게 일을 나눠 줌(이번 작업도 총괄 봇이 보냄) |
| 정체를 숨기나 | 아니다. 진입점을 `orca`로 밝힌다 |

**sellerOrder 실행기가 같은 자리에 서는 점:** 사용자 PC · 사용자 설치 · 사용자 로그인 · 원본 실행 파일 · 하위 프로세스 · 작업 결과를 프로그램이 받아 씀.

**솔직하게 다른 점:**

| | Orca | sellerOrder 실행기 |
|---|---|---|
| 누가 무슨 일을 시키나 | 사용자 자신의 일(코딩·문서). 작업 내용을 사용자가 정함 | **우리가 정한 업무**(주문 대화 해석·상품 묶기). 작업 지시문은 우리가 씀 |
| 돈 | 사용자가 도구를 씀 | **판매자는 우리 고객**이고 우리 서비스에 돈을 낸다. AI 결과가 우리 상품 가치의 일부 |
| 규모 | 사용자 한 명 | 판매자 수백 명이 같은 지시문을 돌림 → "제품이 구독을 이용한다"로 보이기 쉬움 |
| 서버 | Orca 서버가 작업을 원격으로 넣지 않음(로컬 런타임) | 일감 데이터는 우리 서버에서 옴 → C4·C5로 "실행 시점과 지시문은 로컬·판매자 쪽"을 지켜야 함 |
| 약관상 확인 | Orca가 제재받지 않는 것은 **관찰**일 뿐, Anthropic·OpenAI가 Orca를 허용한다고 밝힌 문서는 찾지 못함 [미확인] | Anthropic 제품 조항(2-2 ①~④)을 근거로 삼고, 외부 판매자 전에 서면 확인(질문 2) |
| Agent SDK 표기 | `CLAUDE_AGENT_SDK_VERSION` 사용 — SDK 계열 프로토콜 | ⑨ 때문에 **SDK를 쓰지 않고 `claude -p` 한 번 실행**으로 더 보수적으로 |

결론 [해석]: Orca와 같은 기술 자리에 설 수 있지만, sellerOrder는 "유료 제3자 상품"이라 약관 문구 ⑤에 더 가깝다. 그래서 Orca보다 **좁게**(판매자 시작·고정 지시문·하루 상한·도구 0개) 쓴다.

## 4. 구조안 비교

### 4-1. 후보

- **A. 실행기 = 통제층 + 공식 CLI 하위 실행.** 실행기가 판매자 PC의 `claude`·`agy`를 판매자 로그인 그대로 띄운다. 작업 정의·입력·허용 도구(0개)·출력 스키마·검증·재시도·상태 기록은 실행기가 결정적으로 쥔다. AI는 JSON 칸 하나만 채운다.
  - A1 판매자가 버튼 누름 · A2 판매자가 켜 둔 예약 · A3 서버가 원격으로 일감을 밀어 넣어 즉시 실행
- **B. 실행기 = 로컬 MCP + 업무 절차 묶음.** 판매자가 자기 Claude Code·Codex·Antigravity를 열고 "/sellerorder 처리"를 실행. 실행기 MCP가 `다음_일감`→`결과_제출` 두 도구만 내주고 상태 기계로 순서를 강제한다.
- **C. ADR-0003 원격 MCP**(비교 기준). 판매자 AI 앱(웹·데스크톱·휴대폰)이 우리 서버 MCP에서 일감을 가져감.
- **D. 판매자 API 키**(참고). 서버가 판매자 키로 호출. 오너 조건("무조건 구독")에 어긋나 기본 후보에서 뺀다.

### 4-2. 트리거별 약관 위치 (A)

| 트리거 | Anthropic | Google Antigravity | OpenAI | 판단 |
|---|---|---|---|---|
| A1 판매자 버튼 | 조건부 허용(가장 강함): 판매자가 그 순간 시킨 일 | 허용 | 불가(앞 2-2) | **함** |
| A2 판매자가 켠 예약(실행기 로컬 시계, 하루 상한, 화면 표시) | 조건부 허용 [해석]: 판매자가 정한 시각·범위. ⑦ 사용량 위험이 A1보다 큼 | 허용 | 불가 | **함(상한 엄격)** — 질문 1 |
| A3 서버가 원격으로 실행 시점·지시문 결정 | **금지 쪽**: ⑤ "사업자가 이용자 구독으로 대신 요청" 그대로 | "추론 백엔드" 금지에 가까움 | 불가 | **하지 않음** |

### 4-3. 비교표

| 축 | A (A1+A2) | B 로컬 MCP+절차 | C 원격 MCP (ADR-0003) | D 판매자 API 키 |
|---|---|---|---|---|
| 약관 위험(정지가 판매자 계정에 떨어지나) | Claude·Antigravity 조건부 허용, Codex 제외. 남은 위험: 사용량·해석 차이(중) | 가장 낮음 — 판매자가 자기 앱에서 직접 시킴(셋 다, Codex 포함) | 낮음. ChatGPT 웹 Plus·Pro 커스텀 MCP [미확인] | 없음 |
| **일관성·업무 제어**(오너 핵심) | **높음** — 순서·입력·도구 0개·스키마·재시도·기록을 코드가 고정. 매번 같은 절차 | 중 — 도구가 순서를 강제하지만 AI가 도구를 건너뛰거나 말로 끝낼 수 있음. 판매자 대화가 끼어듦 | **낮음** — AI 앱이 순서·범위를 정함. 앱·모델·판매자 말투마다 다름 | 높음(A와 같음) |
| 서비스 AI 비용 0 | 예 | 예 | 예 | 예(판매자가 냄) |
| 판매자 수고 | 버튼 한 번 또는 예약 켜기 | 매번 AI 앱 열고 명령 | 매번 AI 앱에서 요청 | 키 발급(어려움) |
| PC 꺼짐·설치 부담 | PC 켜져 있어야 함, CLI 설치·로그인 필요 | 같음 | PC 무관, 설치 없음 | 무관 |
| 개인정보(가린 입력) | 서버+실행기 이중 가림, 실행기가 보내는 내용을 정확히 앎 | 가린 입력이지만 AI 앱 대화에 섞임 | 같음 | 서버가 제공사로 직접 보냄 |
| 구현 난이도 | 중 — CLI 탐지·호출·오류 분류·버전 대응 | 중 — MCP+절차 문서, 앱별 시험 | 중 — 원격 MCP+OAuth 인가 서버 | 낮음 |
| 제공사 변경에 약함 | `--bare` 기본값 변경(2-2), CLI 출력 형식 변경 | 앱별 MCP 지원 변경 | 같음 | 거의 없음 |

### 4-4. 추천

**A(A1 + 판매자가 켠 A2) 기본, B를 같은 일감 계약으로 보조. C는 1단계에서 만들지 않는다. D는 오너 조건상 제외(나중에 원하면 같은 일감 계약에 붙일 수 있음).**

- 이유: 오너의 핵심 요구인 일관성·업무 제어를 만족하는 구독 방식은 A뿐이다. 약관도 재확인 결과 Claude·Antigravity에서 조건부 허용 쪽이다.
- B를 두는 이유: Codex만 쓰는 판매자, 또는 판매자가 자기 AI 앱에서 직접 처리하고 싶을 때. **B는 A와 같은 일감·스키마·검증 코드를 쓰므로** 추가 비용이 작다. 결과 품질 검사도 같다.
- C를 빼는 이유: 일관성이 가장 낮고, 원격 MCP 서버·OAuth 인가 서버라는 새 인프라가 든다. "PC 꺼져도 AI"라는 장점은 AI가 제안일 뿐이라 크지 않다(일감은 7일 유지).
- 약점: 판매자 PC가 켜져 있고 Claude Code나 Antigravity가 깔려 있어야 한다. 판매처 대부분이 API인 판매자는 실행기를 안 깔 수도 있다 → 그 판매자에게 AI는 B 또는 "없음"이다.

## 5. 추천안 설계 — 실행기 안에서 AI 일감 1건이 도는 순서

### 5-1. 전체 그림

```text
 [판매자: 실행기 "AI로 채우기" 버튼]  또는  [판매자가 켠 예약: 실행기 로컬 시계 09:30·15:30]
        │ (서버는 실행을 깨우지 않는다 — C4)
        ▼
 ┌──────────── 실행기 (판매자 Mac) — AI 통제층 ────────────────────────────────┐
 │ 1 수신   GET /ai-tasks?limit=10  → [{id, kind, kind_version, input(가림),     │
 │          candidates, output_schema}]   ※ 지시문은 안 옴                      │
 │ 2 가림   로컬 재검사(전화·주소·이메일 정규식). 걸리면 그 일감 거부·서버 보고  │
 │ 3 준비   임시 작업 폴더 /tmp/so-ai/<id>/ (빈 폴더) 에 input.json            │
 │          지시문 = 실행기 배포본의 templates/<kind>@<kind_version>.md (고정 C5)│
 │ 4 호출   claude -p … (5-2) 또는 agy -p … — 판매자 로그인 그대로, 도구 0개     │
 │ 5 검증   출력 JSON → 스키마 + 값 범위(후보 ID 안에 있나, 수량 양수, 확신도 0~1)│
 │ 6 재시도 실패면 1회만: 검증 오류 문장을 붙여 다시 호출. 또 실패면 "AI 실패"   │
 │ 7 기록   로컬 기록(시각·kind·소요·성공/실패·CLI 버전) — 판매자가 열람        │
 │ 8 제출   POST /ai-tasks/<id>/result {output, provider, cli_version, model,    │
 │          template_version} → 서버가 같은 스키마로 한 번 더 검증(TRN-AI-02)  │
 └────────────────────────────────────────────────────────────────────────────┘
        ▼
 웹 SCR-05·SCR-10에 "AI 제안(내 Claude, 09:31)" + 확신도 → 판매자가 확인해야 반영(TRN-AI-03)
```

### 5-2. CLI 호출과 권한 제한

**Claude Code** (2.1.345 `--help`로 플래그 존재 확인, 동작은 착수 때 시험 [미확인]):

```text
cd /tmp/so-ai/<id>   # 빈 작업 폴더
claude -p "<templates/<kind>@<v>.md 내용 + input.json 내용>" \
  --output-format json \
  --json-schema '<output_schema>' \
  --tools "" \                       # 내장 도구 0개: 파일 읽기·쓰기·명령 실행·웹 없음
  --strict-mcp-config --mcp-config '{"mcpServers":{}}' \   # 판매자 MCP 서버 차단
  --setting-sources "" \             # 판매자 개인 설정·훅·CLAUDE.md 안 읽음 [동작 미확인]
  --no-session-persistence \         # 대화 기록 남기지 않음
  --model <판매자 설정, 기본은 CLI 기본값>
```

- `--bare`는 쓰지 않는다(구독 로그인을 안 씀, 2-2).
- `--dangerously-skip-permissions`·`--permission-mode bypassPermissions`는 쓰지 않는다. 도구가 0개라 권한 질문이 생길 일이 없다.
- 시간 제한 120초, 넘으면 프로세스 종료 → 실패 처리.
- 환경 변수는 PATH·HOME·LANG만 넘긴다. `ANTHROPIC_API_KEY`가 판매자 환경에 있으면 **지우고** 띄운다(판매자 API 과금으로 새지 않게, 구독만).

**Antigravity**: `agy -p` 머리 없는 실행 + 출력 JSON 지시. 도구 제한·스키마 강제 플래그는 [미확인] → 착수 때 확인, 없으면 실행기 쪽 검증(5단계)에 맡긴다. "원시 모델 프록시" 금지에 맞춰 **판매자 한 명의 그날 일감 묶음 단위**로만 부른다.

**Codex**: 실행기가 부르지 않는다. 판매자가 Codex를 열어 B 경로로.

### 5-3. 쓰지 않는 것

- AI가 판매처·공급사에 직접 쓰기(발주·송장·클레임·상품 수정). 쓰기는 ADR-0003 3절 Job 절차가 결정적으로 한다. AI 결과는 판매자가 확인한 **제안**일 뿐이다.
- AI에게 브라우저·파일·명령 실행 도구 주기. AI가 판매처 화면을 보는 일(ADR-0003 AI-1)도 1단계에 없다.
- 서버가 지시문을 원격으로 바꾸기, 서버가 실행 시점을 정하기(A3).
- 판매자 AI 토큰·설정 폴더 읽기, 판매자 PC의 다른 대화 기록 읽기.
- 한도 소진 시 다른 길로 몰래 넘어가기(API 키·다른 제공사로 자동 전환).

### 5-4. 판매자 화면에서 켜는 법

| 곳 | 내용 |
|---|---|
| 웹 SCR-12 "AI 연결" | ① "PC의 AI 프로그램으로 채우기(추천)" — 실행기 연결 상태, 실행기가 찾은 AI 프로그램(예: "Claude Code 2.1 — 로그인됨"), 켜기 스위치, 예약 시각(기본 꺼짐), 하루 상한 ② "내 AI 앱에서 직접 처리"(B) — 설치 안내 ③ 고지: "가린 주문 정보가 판매자님의 AI 구독(제공사 서버)으로 갑니다. sellerOrder는 AI 비용을 받지도 내지도 않습니다. 사용량은 판매자님 구독 한도에서 나갑니다." + 학습 사용 끄기 안내 |
| 실행기 창 | "AI로 채우기 (대기 12건)" 버튼, 처리 중 표시 "내 Claude로 처리 중 3/12", 오늘 사용 n/40, 호출 기록 보기, 끄기 |
| 첫 켜기 | 실행기가 `claude --version`·`agy --version`으로 찾음 → 판매자가 고름 → **시험 1건**(가짜 예시 대화)으로 로그인·출력 확인 → 성공하면 켜짐 |

### 5-5. 실패·없음일 때

| 상황 | 감지 | 동작 |
|---|---|---|
| CLI 미설치 | 실행 파일 못 찾음 | AI 꺼짐. SCR-12에 "Claude Code 또는 Antigravity를 설치하고 로그인해 주세요"(공식 설치 페이지 링크). 주문 흐름은 규칙 결과로 계속 |
| 로그인 안 됨·만료 | 호출 결과의 인증 오류 [오류 문구 형식 미확인 — 착수 때 수집] | 그 묶음 중단, Mac 알림 "터미널에서 claude를 열어 로그인해 주세요". **실행기가 로그인을 대신하지 않는다** |
| 구독 한도 소진 | 사용량 한도 오류 [형식 미확인] | 그 묶음 즉시 중단, 다음 예약까지 재시도 없음, "AI 한도가 다 돼서 멈췄어요 — 남은 일감은 그대로 있어요". 다른 길로 자동 전환 없음 |
| 스키마 실패 2번 | 5-1 6단계 | 그 일감 "AI 실패"(서버 대기 유지), 칸은 규칙 결과 + 빈 칸 강조 |
| PC 꺼짐·실행기 꺼짐 | — | 일감 대기, 7일 뒤 만료(TRN-AI-05). 흐름은 막지 않음 |
| 우리 하루 상한 도달 | 실행기 카운터 | 그날 멈춤, 버튼은 "내일 이어서" |

### 5-6. 제공사 변경 대비

- CLI 버전·출력 형식을 매 호출 기록하고, 알려지지 않은 새 주 버전이면 **시험 1건 통과 뒤**에만 일감을 돌린다.
- `-p` 기본값이 bare로 바뀌어 구독 로그인을 안 쓰게 되면(2-2 기술 위험): 그 버전에서 구독으로 돌릴 공식 방법이 있을 때만 따르고, 없으면 A를 멈추고 B로 안내한다. 인증 우회는 하지 않는다.
- 약관 문구 재확인을 분기마다(개발 총괄 원장에 반복 항목).

## 6. 기획 개정안 (서비스 기획 총괄이 반영 — 이 ADR은 SERVICE_SPEC·index.json을 고치지 않았다)

- **DEC-025(대기)**: 질문을 "AI 연결 기본은 판매자 PC 실행기가 판매자가 설치·로그인한 공식 AI 프로그램(Claude Code·Antigravity)을 판매자가 시작한 작업에만 띄우는 방식(ADR-0004 A). 판매자 AI 앱에서 직접 처리(B)는 보조. 원격 MCP(C)는 1단계 제외. 판매자 API 키 없음"으로 바꿔 다시 묻는다.
- **BR-015 허용 칸**: "AI 처리는 ① 판매자가 켠 실행기가 판매자 PC의 공식 AI 프로그램(판매자 설치·판매자 로그인·원본)을 판매자 버튼 또는 판매자가 켠 예약 시각에만 띄워 수행하거나 ② 판매자가 자기 AI 프로그램에서 실행기 도구로 수행한다. 작업 지시문은 실행기 배포본에 고정되고 AI에게 도구를 주지 않는다. 하루 호출 상한."
- **BR-015 금지 칸**: "실행기가 판매자 요청 없이 판매자 AI 프로그램을 예약·자동으로 호출하는 것"을 → "**서버가 실행 시점이나 작업 지시문을 원격으로 정해** 판매자 AI 프로그램을 부르는 것, 판매자가 켜지 않은 예약, Codex를 실행기가 부르는 것(OpenAI 약관), AI 프로그램을 실행기가 설치·로그인 대행하는 것, AI 토큰·설정 폴더 접근, 한도 소진 시 다른 과금 경로로 자동 전환"으로 교체. 나머지 금지(서버의 AI 호출, AI 결과로 판매처 쓰기, 자동 확정, 가리지 않은 전화·주소)는 유지.
- **BR-015 예외 칸**: "판매자 API 키 선택 옵션" 문장 삭제(오너 조건: 구독만). "제공사 약관이 허용하지 않는 연결 방식은 쓰지 않는다"는 유지.
- **BEH-AI**: 행위자에 "실행기" 추가. TRN-AI-01을 "실행기 또는 판매자 AI 프로그램: 판매자 버튼·판매자가 켠 예약·판매자가 자기 AI 프로그램에서 요청으로 일감을 처리해 제출"로. 화면 문구 "AI 제안(내 Claude, 시각)". 새 전이 후보: "대기 → 대기(AI 실패 표시)" — 실행기가 2번 실패를 보고.
- **SCR-12**: 5-4절 표로 바꿈. "연결 주소 복사·제공사별 추가 방법"은 B 안내로 축소. 고지 문구에 "sellerOrder는 AI 비용을 받지도 내지도 않습니다" 추가.
- **SCR-11(실행기)**: "AI로 채우기" 버튼·오늘 사용량·호출 기록 추가. 실행기 꺼짐 영향 목록에 "AI 제안이 채워지지 않음(흐름은 계속)" 추가.
- **비범위 목록**: "실행기의 AI CLI 자동 호출" → "서버가 원격으로 실행하는 AI 호출, 실행기의 Codex 호출, AI에게 도구 주기"로 교체.
- **ADR-0003 3-3 표**: 9행 "로컬 MCP(선택)"는 B로 유지, "AI CLI 자동 호출: 하지 않음" 행을 "AI 일감 처리(판매자 시작·판매자 예약만): 포함 / PC 꺼짐이면 대기·7일 만료"로.

## 7. 착수 전 확인 (개발 총괄)

1. 판매자 역할 새 Mac 계정에서 `claude -p --tools "" --json-schema … --setting-sources ""` 조합이 구독 로그인으로 돌고, 판매자 개인 MCP·훅·CLAUDE.md를 안 읽는지 시험.
2. 인증 오류·한도 소진 오류의 출력 형식 수집(claude·agy).
3. `agy -p`의 도구 제한·구조화 출력 옵션 확인.
4. 하루 상한 기본값(40회 [추정])을 오너 본인 사용 4주 실측으로 조정 — 판매자 하루 SNS 주문·새 상품 수 기준.
5. Commercial Terms 동의 절차(C11) 확인, 질문 2 결과에 따라 Anthropic 영업 문의.

## 8. 남은 미확인

- `codex exec`를 직접 이름 짚은 상업 이용 문구(없음을 확인했을 뿐, 허용 근거도 없음).
- Antigravity 약관의 상업 이용 조항(없음), 개정 정확한 날짜(2차 보도 2026-12-01).
- Anthropic 제품 조항이 "판매자 PC 로컬 실행"까지 포함하는지(예시는 호스팅만), "on behalf of their users"와의 경계 — 서면 확인이 가장 확실(질문 2).
- `-p` 기본 bare 전환 시기와 그 뒤 구독 사용 방법.
- Orca가 제공사와 별도 합의가 있는지.
- 인증 오류·한도 오류 출력 형식, `--setting-sources ""`의 실제 동작.

## 9. 출처 (모두 2026-12-12 확인)

- Anthropic Claude Code 법률·준수 — https://code.claude.com/docs/en/legal-and-compliance — "Authentication and credential use"·"Can customers offer Claude Code in their products?" 절 원문(2-2 ①~⑧). 개정일 표기 없음 (공식)
- Anthropic Agent SDK 개요 — https://code.claude.com/docs/en/agent-sdk/overview — "Unless previously approved…"(⑨) (공식)
- Anthropic 머리 없는 실행 — https://code.claude.com/docs/en/headless — `--bare` 기본값 예정, bare는 구독 로그인 안 씀 (공식)
- Anthropic 요금제와 Agent SDK — https://support.claude.com/en/articles/15036540-use-the-claude-agent-sdk-with-your-claude-plan — 2026-10-30 페이지, 2026-06-15 변경 보류·2026-10-07 API 크레딧 (공식)
- Anthropic 소비자 약관 — https://www.anthropic.com/legal/consumer-terms — 2025-10-08 시행, 자동 접근·자격 공유 금지 (공식, 한국어 화면을 번역 인용)
- OpenAI Codex app-server — https://developers.openai.com/codex/app-server (현재 learn.chatgpt.com/docs/app-server로 이동) — "never been permitted for commercial or hosted services", 로컬·오픈소스는 계속 사용 가능 (공식)
- OpenAI Codex 인증 — https://developers.openai.com/codex/auth — 자동화는 API 키 권장, 접근 토큰은 Enterprise 관리자 승인 (공식)
- OpenAI Codex 비대화 실행 — https://developers.openai.com/codex/noninteractive — `codex exec`는 저장된 CLI 인증 재사용 (공식, 일부 요약 인용)
- OpenAI 다른 앱에서 ChatGPT 요금제 — https://help.openai.com/en/articles/20001542-using-your-chatgpt-plan-in-other-apps-and-sites · Sign in with ChatGPT — https://developers.openai.com/siwc/quickstart — "selected commercial partners through a limited trial" (공식)
- Google Antigravity 약관 — https://antigravity.google/terms — 6조 허용·금지, 벌칙 (공식, 개정일 표기 없음)
- Google Antigravity FAQ — https://antigravity.google/docs/faq/ — `agy -p` 허용, 원시 모델 프록시 금지 (공식)
- Gemini CLI 약관 — https://geminicli.com/docs/resources/tos-privacy/ — 2026-04-10 갱신, 2026-06-18 Antigravity CLI로 대체 (공식)
- 2차: Sulat 2026-12-01(Antigravity 약관 개정) https://news.sulat.com/2026/12/01/antigravity-terms-update/ · The Register 2026-02-20 https://www.theregister.com/2026/02/20/anthropic_clarifies_ban_third_party_claude_access · TechCrunch 2026-04-10 https://techcrunch.com/2026/04/10/anthropic-temporarily-banned-openclaws-creator-from-accessing-claude/ · VentureBeat(제3자 하네스 단속) https://venturebeat.com/technology/anthropic-cracks-down-on-unauthorized-claude-usage-by-third-party-harnesses
- Orca 동작: 이 PC의 프로세스 목록·`orca account add --help`·`claude --help`(2.1.345)·`codex exec --help`(0.166.0) 직접 확인

---

## 부록. 오너 질문 카드 초안 (work-protocol owner-card 양식)

### 질문 1

```text
[정할 것] AI가 주문 대화를 읽어 주는 일을, 판매자가 버튼을 누를 때만 할까요, 판매자가 켜 둔 시각에도 자동으로 할까요?
[상황] 예시: 판매자 김 대표가 인스타 DM 주문 12건을 오전에 붙여 넣었다. 대화 속 상품·옵션 칸이 비어 있다. 김 대표 PC에는 본인 Claude 구독으로 로그인한 Claude Code가 깔려 있다.
[그림] 없음 — Figma 스케치는 디자인 총괄에 요청 예정. ADR-0004 5-1절 순서도로 대신
[안 1 · 누를 때만 채움] 이 상황에서는: 김 대표가 실행기의 "AI로 채우기"를 누르면 1~2분 뒤 12건 칸이 "AI 제안"으로 채워진다. 안 누르면 빈 칸 그대로. / 불편해지는 때: 바쁜 날 버튼을 잊으면 오후 발주 전까지 빈 칸을 손으로 채워야 한다.
[안 2 · 켜 둔 시각에도 채움] 이 상황에서는: 김 대표가 "09:30·15:30 자동"을 켜 두면 그 시각에 PC가 알아서 채운다(하루 40회 상한, 화면에 "내 Claude로 처리 중" 표시). / 불편해지는 때: AI 회사가 "사람 없이 도는 사용"을 더 엄하게 보게 되면 판매자 계정이 경고받을 수 있다. 판매자 구독 한도가 예약에서 먼저 쓰인다.
[추천] 안 2 — 판매자가 직접 켜고 끌 수 있고 시각·상한이 보이므로 약관 문구("이용자 본인 구독으로 원본 프로그램 실행")에 맞는다. 버튼만 두면 쓰는 판매자가 적을 것이다. 이 추천의 약점: Anthropic의 "보통의 개인 사용" 기준이 숫자로 없어서, 예약이 그 안인지 확인할 방법이 서면 문의뿐이다.
[낯선 말] 실행기: 판매자 PC에 까는 sellerOrder 작은 프로그램 / Claude Code: Anthropic이 만든 공식 AI 프로그램, 판매자가 직접 설치·로그인 / 구독 한도: 판매자가 내는 월 요금 안에서 쓸 수 있는 AI 사용량
참고 ID: DEC-025, BR-015, BEH-AI, ADR-0004 4-2
```

### 질문 2

```text
[정할 것] 외부 판매자에게 이 AI 기능을 열기 전에 Anthropic에 "이 방식이 괜찮은지" 글로 확인을 받을까요?
[상황] 예시: 시범 판매자 20명이 각자 Claude 구독으로 실행기 AI를 쓴다. Anthropic 문서는 "원본 Claude Code를 제품 안에서 돌리고 이용자가 자기 구독으로 로그인하면 된다"고 쓰면서, 같은 문서에서 "사업자가 이용자 구독으로 대신 요청하면 안 된다", "예고 없이 제재할 수 있다"고도 쓴다.
[그림] 없음
[안 1 · 확인 받고 연다] 이 상황에서는: 시범 4주 전 Anthropic 영업 창구에 구조(판매자 설치·판매자 로그인·판매자가 켠 실행만)를 보내고 답을 받은 뒤 연다. 답이 "안 된다"면 Claude는 판매자가 자기 앱에서 직접 처리하는 길(B)만 연다. / 불편해지는 때: 답이 늦거나 안 오면 시범에서 AI 기능이 빠진다.
[안 2 · 문서 해석으로 연다] 이 상황에서는: 지금 문서 해석대로 바로 연다. 문제가 생기면 그때 끈다. / 불편해지는 때: 제재가 오면 판매자 Claude 계정이 먼저 막히고, 우리 서비스 탓이 된다.
[추천] 안 1 — 비용은 메일 한 통이고, 판매자 계정 정지는 되돌리기 어렵다. 오너 본인 사용 단계는 확인 없이 진행한다. 이 추천의 약점: Anthropic이 답을 주지 않을 수 있고, 그동안 Claude 판매자는 B 경로(직접 AI 앱 열기)만 쓴다.
[낯선 말] 서면 확인: 이메일 등 기록이 남는 답 / B 경로: 판매자가 Claude Code를 직접 열고 "sellerOrder 처리"를 시키는 방식
참고 ID: DEC-025, BR-015, ADR-0004 2-2·8
```
