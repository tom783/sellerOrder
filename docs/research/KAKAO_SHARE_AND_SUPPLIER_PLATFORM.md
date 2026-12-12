# 카카오톡 공유 경로(Mac·Windows)와 외부 공급처 플랫폼 업로드 — 개발 확인

> 작성: 개발 총괄 쪽 작업자 · 확인일 2026-12-12 · 요청: 서비스 기획 총괄(티켓 #236)
> 입력: [KAKAO_PERSONAL_TOOL](KAKAO_PERSONAL_TOOL.md) 1·5절 · [CHANNEL_INTEGRATION](CHANNEL_INTEGRATION.md) 4절 · [ADR-0003](../adr/ADR-0003-runtime-ai-revision.md) 3·4절(DEC-020 Mac 먼저, Electron 실행기)
> 근거 표시: **공식**(Apple·Electron·Microsoft·해당 업체 원문) · **직접 확인**(이 Mac에서 2026-12-12에 조회) · **2차**(연동 업체 안내·블로그) · **[미확인]**

## 기획용 요약

1. **Mac: 된다, 단 지금 이 Mac에서는 카카오톡 공유가 꺼져 있다.** Electron `ShareMenu`(macOS 전용)로 xlsx 파일과 문구를 한 번에 공유 창에 넘길 수 있고, 카톡 공유 확장은 파일 30개·글을 받는다. 그러나 이 Mac 조회 결과 카톡 확장이 "사용" 선택이 안 된 상태라 공유 목록에 안 뜬다 → 오너가 시스템 설정에서 한 번 켜야 한다.
2. **보낸 결과: 성공·실패(취소 포함)는 네이티브 경로로만 받고, 어느 방에 보냈는지는 어느 경로로도 못 받는다.** Electron `ShareMenu`는 "창이 닫힘"만 알려 준다. 방 확인은 화면에 "이번에 보낼 방"을 크게 보여 주는 것과 오너 눈으로 한다.
3. **Windows: 카톡이 Windows 공유 창 대상인지 [미확인] — 근거 없음.** 대체로 "폴더에서 보기 + 앱 창에서 카톡 대화창으로 파일 끌어 놓기 + 문구 복사 버튼"을 제안한다.
4. **외부 공급처 플랫폼(이지어드민·사방넷·플레이오토 등)은 대부분 공급처 자신이 쓰는 주문관리 솔루션이라, 판매자가 그 안에 올리는 공개 API는 찾지 못했다.** 플레이오토만 승인제 API가 공식 안내돼 있고, 도매꾹·도매매는 2026-03-26부터 Private API 권한 승인제다. 오너 실제 공급처의 플랫폼 이름은 [미확인].
5. **공급처 플랫폼 업로드는 기획 순서(SERVICE_SPEC BEH-PO·SCR-04)대로 API가 있으면 API → 없으면 실행기 브라우저 자동 업로드(T3, BR-016 속도 예산 안) → 그것도 안 되면 공급처 양식 파일 만들기 + 판매자 직접 업로드.** DEC-006은 오너 확정(약관 법률 자문 없음, API가 아닌 방식은 BR-016 안에서 운영)이라 T3를 미룰 조건은 없다. 착수는 파일 만들기를 먼저 한다(T3도 같은 파일을 올리므로 공통 부품, 개발 총괄 판단). 캡챠·2단계 인증은 TRN-PO-09대로 사람이 푼다. 자동 풀이·탐지 회피는 하지 않는다.

---

## 1. Mac 카카오톡 공유 확장

### 1-1. 이 Mac에서 확인한 것 (직접 확인, 2026-12-12)

| 항목 | 결과 | 수준 |
|---|---|---|
| 확장 파일 | `/Applications/KakaoTalk.app/Contents/PlugIns/MacTalk Share.appex`, 번들 ID `com.kakao.KakaoTalkMac.ShareExt`, 버전 26.2.0 | 직접 확인 |
| 확장이 받는 것(Info.plist `NSExtensionActivationRule`) | 파일 최대 30, 이미지 최대 30, 글(Text) 예, 웹 주소 1, 웹 페이지 1. 확장 지점 `com.apple.share-services` | 직접 확인 |
| 시스템 등록 | `pluginkit -m -p com.apple.share-services`에 등록돼 있음. 단 앞 표시가 없음 = 사용자 선택 "기본"(Apple Mail·메시지 등은 `+` = 사용). `man pluginkit`: "+ indicates that the user has elected to use the plug-in" | 직접 확인 |
| `NSSharingService.sharingServices(forItems:)` 조회 — [xlsx 파일 URL, 문구] | AirDrop · Messages · Notes · Freeform (4개). **카카오톡 없음** | 직접 확인 |
| 같은 조회 — [xlsx만] / [문구만] | 파일만: 위와 같음 / 문구만: Messages · Notes · Freeform · Journal · Reminders. **둘 다 카카오톡 없음** | 직접 확인 |

- 조회 방법: 저장소 밖 임시 폴더(`mktemp -d`)에 내용 없는 시험 xlsx와 Swift 조회 코드를 두고 `sharingServices(forItems:)`만 불렀다. 공유 창을 띄우거나 무엇을 보내지 않았고, 카톡 앱·카톡 데이터 폴더는 건드리지 않았으며, 권한 요청도 없었다. 끝난 뒤 임시 폴더를 지웠다.
- 해석: 확장은 설치·등록돼 있지만 **사용자가 켜지 않은 제3자 공유 확장이라 목록에서 빠진 것**으로 본다 [추정 — 켠 뒤 같은 조회로 확인, 3절 시험 0번]. 받는 규칙상 파일 1개 + 글 1개 묶음은 조건(파일 ≤30, 글 허용)을 만족한다.
- 판매자 Mac에서도 같은 일이 생길 수 있다 → 실행기 첫 실행 안내에 "공유 확장에서 카카오톡 켜기" 한 단계를 넣어야 한다 [제안]. 메뉴 위치: macOS 15 이후 "시스템 설정 › 일반 › 로그인 항목 및 확장 프로그램 › 공유" [미확인 — 오너 Mac 26.6에서 이름 확인], 또는 공유 메뉴의 "확장 프로그램 편집…/더 보기…".

### 1-2. Electron 실행기에서 넘기는 두 경로

| 경로 | 무엇을 넘기나 | 결과를 받나 | 수준 |
|---|---|---|---|
| **Electron `ShareMenu`** (macOS 전용, Electron 12부터) | `new ShareMenu({ filePaths: [xlsx 경로], texts: [안내 문구] })` → `shareMenu.popup({ browserWindow, callback })`. `SharingItem`은 `texts`·`filePaths`·`urls` 세 배열(모두 선택) | **못 받음.** `callback`은 "Called when menu is closed" 뿐, 인자 없음. 고른 서비스·성공 여부 이벤트 없음. 공유 대상 목록 조회 API도 없음 | 공식 |
| `shell` 모듈 | 공유 기능 없음(`showItemInFolder`·`openPath`·`openExternal`·`trashItem` 등) | — | 공식 |
| **네이티브 `NSSharingServicePicker`** (Electron 네이티브 애드온 필요: Node-API + Objective-C/Swift) | `[NSURL(xlsx), NSString(문구)]`를 picker에 넘겨 표시 | picker 대리자 `sharingServicePicker(_:didChoose:)`로 **고른 서비스**(카카오톡인지)를 안다. 그 서비스의 대리자를 `sharingServicePicker(_:delegateFor:)`로 붙여 아래 결과를 받는다 | 공식 |
| 네이티브 `NSSharingService` 직접 | `sharingServices(forItems:)`로 카카오톡 서비스를 찾아 `perform(withItems:)` — 공유 창 목록을 건너뛰고 바로 카톡 확장 화면(방 고르기)을 연다 | `NSSharingServiceDelegate` — `sharingService(_:didShareItems:)` 성공, `sharingService(_:didFailToShareItems:error:)` 실패(오류가 `NSUserCancelledError`면 사용자가 취소). **매개변수는 서비스·항목·오류뿐, 받는 사람·방 정보 없음** | 공식 |

- `sharingServices(forItems:)`는 macOS 13부터 사용 중단(deprecated) 표시, 대체로 `NSSharingServicePicker.standardShareMenuItem`을 권한다(공식). 지금도 동작은 한다(직접 확인). 카톡을 콕 집어 여는 직접 경로를 쓸 때는 이 점을 위험으로 기록한다.
- `NSSharingService`에 `recipients`·`attachmentFileURLs` 같은 속성이 있지만, 문서 예시는 Apple 메시지·메일 쪽이고 제3자 확장(카카오톡)이 채운다는 문서는 없다 → **보낸 방은 알 수 없다**로 본다(공식 문서에 근거 없음, [미확인]).
- 확장이 "성공"을 앱에 돌려주는 시점은 카톡 확장 화면에서 보내기를 눌러 확장이 끝났을 때다. 카톡 서버 전송 완료·상대 수신까지 보장하는지는 [미확인].

**판단**

- **파일과 문구는 한 번에 같이 넘길 수 있다**(Electron `SharingItem`도, 네이티브 항목 배열도 둘을 함께 받음 — 공식. 카톡 확장도 둘 다 받음 — 직접 확인). 다만 카톡 쪽에서 문구가 파일 설명으로 붙는지, 별도 말풍선으로 가는지, 버려지는지는 [미확인] → 3절 시험.
- 1단계(오너 개인 도구, [KAKAO_PERSONAL_TOOL](KAKAO_PERSONAL_TOOL.md) 1단계)는 **Electron `ShareMenu`로 충분**하다. 결과 기록이 필요하면(예: "보냄/취소" 표시) 네이티브 애드온으로 바꾼다. 어느 쪽이든 방 확인은 앱 화면의 "이번에 보낼 방" 표시 + 오너 눈이다.
- DEC-023 경계: 이 경로는 macOS 표준 공유 기능만 쓰고 카톡 앱을 조작하지 않는다. 서비스 실행기에 넣을지는 기획 결정 사항이다(지금 문서상 카톡 제어는 서비스 밖, 공유 창 사용은 조작이 아님).

## 2. Windows 카카오톡

| 항목 | 내용 | 수준 |
|---|---|---|
| 카톡 PC(Windows)가 Windows 공유 창 대상으로 등록되는가 | 카카오 공지·도움말·2차 자료 어디에서도 근거를 찾지 못함. 실기 없음 | **[미확인]** |
| Windows 공유 대상이 되는 조건 | 데스크톱(Win32) 앱이 공유 대상이 되려면 **패키지 ID**가 있어야 한다(MSIX 패키지 또는 외부 위치 sparse 패키지 + 매니페스트의 share target 확장). 카톡 PC가 그런 패키지를 쓰는지는 [미확인] | 공식(Microsoft Learn) |
| 카톡 PC 배포 | 2013년 정식 출시 때 카카오 홈페이지 내려받기. 지금 Microsoft Store 배포 여부 [미확인] | 공식(카카오 보도자료, 2013) |
| Electron에서 Windows 공유 창 띄우기 | `ShareMenu`는 macOS 전용이라 Windows에서는 못 쓴다. 데스크톱 앱은 `IDataTransferManagerInterop::ShowShareUIForWindow(HWND)`로 띄워야 하므로 네이티브 애드온이 필요 | 공식(Electron·Microsoft Learn) |

**대체 제안 (카톡이 공유 대상이 아닐 때 — 기본값으로 가정)**

1. **문구 복사 버튼**: Electron `clipboard.writeText`로 안내 문구를 복사(공식 API).
2. **파일 끌어 놓기**: 실행기 창의 발주서 파일 카드를 끌어 카톡 대화창에 놓는다. Electron `webContents.startDrag({ file, icon })`가 앱 밖으로 파일을 끄는 공식 API다. 카톡 PC가 끌어 놓은 파일을 받는지 [미확인 — Windows 시작 때 확인].
3. **폴더에서 보기**: `shell.showItemInFolder(경로)`로 탐색기에 파일을 선택해 연다(공식). 탐색기에서 카톡으로 끌어 놓거나 카톡의 파일 보내기로 고른다.
4. 화면 순서: "① 문구 복사 → ② 카톡에서 OO상사 방 열기(오너·판매자 손) → ③ 붙여넣기 → ④ 파일 끌어 놓기". Mac과 같은 "이번에 보낼 방" 표시를 둔다.

Windows는 DEC-020에 따라 외부 판매자 모집 2개월 전에 시작하므로, 그때 실기로 ① 공유 창에 카톡이 뜨는지 ② 끌어 놓기가 되는지 두 가지를 확인한다.

## 3. 오너 1분 시험 (나와의 채팅으로만)

> 실제 공급처 방으로 보내지 않는다. 시험 파일에는 실제 수취인 정보를 넣지 않는다.

0. **카톡 공유 켜기(한 번만)**: 시스템 설정 › 일반 › 로그인 항목 및 확장 프로그램 › 공유(또는 Finder 공유 메뉴의 "확장 프로그램 편집…")에서 **KakaoTalk** 체크.
1. 바탕화면에 빈 엑셀 하나를 `발주서_시험.xlsx`로 저장(내용: "시험" 한 칸).
2. Finder에서 그 파일 우클릭 › 공유 › **카카오톡**이 보이는지 확인. (안 보이면 0번이 안 된 것 — 여기서 멈추고 알려 주기)
3. 카카오톡을 누르면 카톡의 방 고르기 화면이 뜬다 → **나와의 채팅** 선택. 글 입력칸이 있으면 "시험 문구 12/12" 입력 → 보내기.
4. 카톡 나와의 채팅에서 확인: ① 파일이 왔나 ② 문구가 같이 왔나(파일 설명으로/따로 말풍선으로/안 옴) ③ 방 고르기 화면에 단체방·1:1방이 모두 보이나.
5. 결과 세 줄을 기획 총괄에게 전달. 이후 개발 쪽이 같은 조회 코드로 "카카오톡이 목록에 뜨는지"만 다시 확인한다(보내기 없음).

> Finder 공유는 파일만 넘긴다. "파일 + 문구를 프로그램이 한 번에 넘기는" 시험은 실행기 시험판이 생기면 같은 절차(나와의 채팅)로 한 번 더 한다.


### 3-1. 개발 총괄 확인 (2026-12-12 오후, 이 Mac)

- 오너가 설정 화면을 열었을 때 KakaoTalk은 목록에 "보이기만" 하고 켜져 있지 않았다(pluginkit에 `+` 표시 없음). 개발 총괄이 `pluginkit -e use -i com.kakao.KakaoTalkMac.ShareExt`로 켰다(되돌리기: `-e ignore`).
- 켠 뒤 [xlsx 파일 + 문구]를 넘겨 공유 대상 목록을 조회했더니 **KakaoTalk이 나온다**(AirDrop·메시지·메모·Freeform과 함께) — **직접 확인**. 보내기는 하지 않았다.
- 남은 것: 실제로 파일과 문구가 함께 도착하는지, 방 고르기 화면에 단체방이 보이는지는 오너 손 시험(위 1~4번)으로만 확인된다.
- **오너 손 시험(2026-12-12): "카톡에 공유로 보내는 거 잘 된다."** Finder 공유 › KakaoTalk › 나와의 채팅으로 파일 전송 성공. 문구가 파일과 같이 붙는 모양·단체방 표시는 오너가 따로 적지 않음 → 실행기 구현 첫 시험에서 다시 본다.

## 4. 외부 공급처 플랫폼에 발주 엑셀 업로드

**전제**: 여기서 "공급처 지정 외부 플랫폼"은 공급처가 "발주는 우리 시스템에 올려 달라"고 지정한 곳이다. 오너 실제 공급처가 쓰는 플랫폼 이름은 **[미확인]** — 오너에게 물을 것.

### 4-1. 플랫폼별 확인 결과

| 플랫폼 | 성격 | 공개 API | 발주(주문) 업로드 양식 | 로그인 방식(캡챠·2단계) | 송장 받기 | 수준 |
|---|---|---|---|---|---|---|
| 이지어드민 | 공급처·판매자가 쓰는 주문·재고 관리 솔루션. 판매처(쿠팡·스마트스토어 등)와는 각 판매처 API로 연결(쿠팡 키 발급 때 연동업체 "이지어드민" 선택) | **외부가 이지어드민에 주문을 넣는 공개 개발자 API 문서 못 찾음** — 고도몰·메이크샵 쪽에 "외부 서비스(이지어드민 등) 연동" 안내는 있으나 판매처 쪽 연결 | [미확인] — 공급처가 거래처별 엑셀 양식을 정해 직접 올리는 방식으로 추정 | 헬프 목차에 "이지로그인" 매뉴얼 항목만 확인, 캡챠·OTP·IP 제한 여부 [미확인] | [미확인] — 공급처가 송장 파일을 보내 주거나 판매처로 직접 전송하는 구조로 추정 | 공식(이지어드민 헬프: 쿠팡 키·스마트스토어 연동), 나머지 [미확인] |
| 사방넷 | 쇼핑몰 통합관리(주문 수집·송장 전송) + 풀필먼트 | 공개 개발자 문서 못 찾음. 연동 업체 안내상 사방넷 로그인 뒤 마이페이지 "연동 키 관리"에서 API 키 확인, 사방넷과 "연동 설정된 고객사"만 주문 수집 | [미확인] | [미확인] | 연동 업체 흐름: 주문 수집 → 송장 전송(사방넷이 쇼핑몰로 보냄) | 2차 |
| 플레이오토(PLTO 2.0) | 쇼핑몰 통합관리 | **있음(승인제)**: "API연동 부가서비스 구매 후 개발자센터에서 사용신청", 승인 2~5일, 인증키는 마스터 계정 설정 › 환경설정 › API 사용 설정. 주문 조회와 택배사·운송장 등록(쇼핑몰 전송) | API 문서는 승인 뒤 개발자센터에서 열람 | [미확인] | API로 운송장 등록·조회 [세부 미확인]. 송장 전송 최대 100건 묶음(2차, 개발자 블로그) | 공식(플레이오토 도움말 검색 요약 — 본문은 이번에 열리지 않음), 일부 2차 |
| 도매꾹·도매매(도매 플랫폼) | 공급처가 상품을 올리고 판매자가 구매(발주)하는 도매 사이트 | **Private API(주문/판매·구매 관리) 권한 승인제, 2026-03-26 시행.** 신청: API 발급/관리 › Private API › 권한신청, 심사 영업일 1~3일. 미승인 호출은 "로그인 불가·주문 수집 및 배송 상태 업데이트 중단·주문서 생성 불가" | [미확인] | [미확인] | 배송 상태 업데이트가 API 범위에 있음 [세부 미확인] | 공식(도매꾹 API 채널 문서, 2026-02-26 작성) |

- 이지어드민·사방넷·플레이오토 공식 누리집 본문은 자바스크립트로 그려져 이번 수집에서 내용이 나오지 않았다. **세 곳 모두 고객센터에 "거래처(판매자)가 발주를 넣는 경로·양식·송장 회신 방법"을 직접 묻는 것이 가장 빠르다**(오너 공급처를 알게 된 뒤).

### 4-2. sellerOrder 처리 제안 (supplier.upload / supplier.tracking, TRN-PO-09)

| 순서 | 방식 | 조건 | 처리 |
|---|---|---|---|
| 1 | 공급처 플랫폼의 공식 API(T1) | 그 플랫폼이 거래처용 API를 열고, 판매자·공급처가 승인받음(예: 도매꾹 Private API) | 발주 전송 → 재조회 확인(BR-003), 송장은 API 조회 |
| 2 | **공급처 양식 파일 + 판매자 직접 업로드(T2, 기본)** | 항상 가능 | 공급처별 열 매핑으로 발주 엑셀 생성 → "플랫폼 열기" 바로가기 → 판매자가 올리고 "올림" 표시. 송장은 판매자가 플랫폼에서 받은 엑셀을 올리면 2-2 해석기로 읽음 |
| 3 | 브라우저 자동 업로드(T3, 실행기) | 판매자 동의 + 공급처별 설정 + BR-016 속도 예산(DEC-006 확정) | 전용 크롬 창에서 업로드·송장 엑셀 내려받기. 캡챠·2단계 인증이 나오면 TRN-PO-09(사람확인대기, 세션 유지) → 끝내 안 되면 TRN-PO-16·17(파일 내려받아 직접 전달). 비밀번호는 저장하지 않음(ADR-0003 4-2) |

- 캡챠 자동 풀이, 봇 탐지 회피, 비공개 API 호출은 하지 않는다(BR-002).
- 업로드 양식: 플랫폼마다, 공급처마다 열 구성이 달라 **공급처 설정에 "업로드 양식(열 이름·순서·필수값)"을 두고, 양식이 바뀌면 전체를 멈추는** CHANNEL_INTEGRATION 2-2 규칙을 그대로 쓴다 [제안].

### 4-3. 오너 답 (2026-12-12)

- 오너 실제 공급처 1곳의 플랫폼은 **이지어드민 V3**. 공급처가 만들어 준 오너 계정으로 로그인해 그 안의 발주 기능으로 발주를 넣는다.
- 송장: 발주 내역 화면에서 직접 보거나, 대부분은 엑셀로 내려받아 토스쇼핑 양식으로 바꿔 올린다.
- 따라서 이 공급처는 `supplier.upload`(발주 넣기)·`supplier.tracking`(송장 엑셀 내려받기 → 2-2 해석 → 판매처 송장 양식) 둘 다 필요하다. 로그인 방식(캡챠·2단계 인증)과 발주 화면이 엑셀 업로드인지 한 건씩 입력인지는 [미확인] — 시범 때 오너 화면으로 확인.

### 4-4. (옛) 오너에게 물을 것

1. 발주를 "올려 달라"고 한 공급처가 있나요? 있으면 그 사이트 이름(또는 주소)과, 판매자용 로그인 계정을 받았는지.
2. 지금은 그 사이트에 손으로 엑셀을 올리나요, 아니면 공급처에 파일을 보내면 공급처가 올리나요?
3. 송장은 어떻게 받나요? (사이트에서 엑셀 내려받기 / 공급처가 카톡·메일로 보냄)

## 5. 출처 (확인일 2026-12-12)

**Mac·Electron**
- Electron ShareMenu: https://www.electronjs.org/docs/latest/api/share-menu (공식)
- Electron SharingItem: https://www.electronjs.org/docs/latest/api/structures/sharing-item (공식)
- Electron shell: https://www.electronjs.org/docs/latest/api/shell (공식)
- Electron clipboard·startDrag(Windows 대체): https://www.electronjs.org/docs/latest/api/clipboard , https://www.electronjs.org/docs/latest/api/web-contents#contentsstartdragitem (공식)
- Apple NSSharingService: https://developer.apple.com/documentation/appkit/nssharingservice (공식)
- Apple sharingServices(forItems:) — macOS 13 deprecated, 대체 standardShareMenuItem: https://developer.apple.com/documentation/appkit/nssharingservice/sharingservices(foritems:) (공식)
- Apple NSSharingServiceDelegate didShareItems / didFailToShareItems: https://developer.apple.com/documentation/appkit/nssharingservicedelegate (공식)
- Apple NSSharingServicePicker·Delegate didChoose: https://developer.apple.com/documentation/appkit/nssharingservicepicker , https://developer.apple.com/documentation/appkit/nssharingservicepickerdelegate (공식)
- `man pluginkit`(macOS 내장 설명서, 선택 상태 표시) — 이 Mac에서 읽음 (공식·직접 확인)

**Windows**
- 패키지 없는 앱의 공유 대상 등록(패키지 ID 필요): https://learn.microsoft.com/ko-kr/windows/apps/develop/windows-integration/integrate-sharesheet-unpackaged (공식)
- 패키지 ID 부여(sparse 패키지): https://learn.microsoft.com/windows/apps/desktop/modernize/grant-identity-to-nonpackaged-apps (공식)
- 데스크톱 앱에서 공유 창 띄우기: https://learn.microsoft.com/en-us/windows/apps/develop/windows-integration/integrate-sharesheet-send , https://learn.microsoft.com/en-us/windows/win32/api/shobjidl_core/nf-shobjidl_core-idatatransfermanagerinterop-showshareuiforwindow (공식)
- 카카오톡 PC 정식 출시(배포 경로): https://www.kakaocorp.com/page/detail/7937 (공식, 2013)

**공급처 플랫폼**
- 이지어드민 헬프 — 쿠팡 판매처 API 인증키: https://help.ezadmin.co.kr/index.php?title=%EC%BF%A0%ED%8C%A1_%ED%8C%90%EB%A7%A4%EC%B2%98_API_%EC%9D%B8%EC%A6%9D%ED%82%A4_%ED%99%95%EC%9D%B8_%EB%B0%8F_%EC%84%B8%ED%8C%85%EC%9D%80_%EC%96%B4%EB%96%BB%EA%B2%8C_%ED%95%98%EB%82%98%EC%9A%94%3F , 스마트스토어 신API: https://help.ezadmin.co.kr/index.php?title=%EC%8A%A4%EB%A7%88%ED%8A%B8%EC%8A%A4%ED%86%A0%EC%96%B4_%EC%8B%A0API_%EC%97%B0%EB%8F%99%EB%B0%A9%EB%B2%95 (공식)
- 메이크샵 — 외부서비스(이지어드민 등) 연동: https://help.makeshop.co.kr/faq/undefined-5/undefined-3/api-api3 (공식, 메이크샵)
- 사방넷 연동 매뉴얼(연동 업체): https://guide.poomgo.com/491e2bab-982e-4938-9985-540618a4b654 , https://www.sbfulfillment.co.kr/manual/connect , https://support.cafe24.com/hc/ko/articles/16629442106265 (2차)
- 플레이오토 API 사용 설정·사용신청: https://www.plto.com/customer/HelpDesc/gmp/13304/ , https://www.plto.com/customer/HelpDesc/gmp/13711/ (공식, 검색 요약으로 확인 — 본문 수집 실패) · 송장 묶음 전송: https://velog.io/@cine/%ED%94%8C%EB%A0%88%EC%9D%B4%EC%98%A4%ED%86%A0-%EC%B9%B4%EC%B9%B4%EC%98%A4%ED%86%A1%EC%8A%A4%ED%86%A0%EC%96%B4-%EC%86%A1%EC%9E%A5%EC%A0%84%EC%86%A1-%EC%9E%91%EC%97%85-%EB%A1%9C%EC%A7%81-%EA%B0%9C%ED%8E%B8%EA%B3%BC-%EC%95%84%EC%9E%84%EC%9B%B9-api-v2%EC%98%A4%ED%94%88%EC%9C%BC%EB%A1%9C-%EC%9D%B8%ED%95%9C-%EC%95%84%EC%9E%84%EC%9B%B9-%EB%A1%9C%EC%A7%81-%EA%B0%9C%ED%8E%B8 (2차)
- 도매꾹 Private API 권한 승인제: https://docs.channel.io/domeggook_api/ko/articles/1f097ec2 (공식)
