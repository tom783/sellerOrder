# sellerOrder DB 계약 — 0.1.0-draft.59 판매처에서 이미 발송된 주문을 끝냄

> T277-242는 판매처에서 이미 발송된 주문을 `발송처리완료`로 끝내는 전이(TRN-ORD-49~59)와 "공급처가 보낸 것이 아니에요"(60·62), 받은 발주 파일의 물음(61)을 더했다. 판매처가 준 발송 시각과 끝낸 근거, 마지막으로 발송 전이라고 확인한 시각, 받는 사람 정보를 가져오지 않았다는 표시를 저장하고, 판매처에서 읽은 송장은 넣은 사람 없이 지금 송장이 된다. 규칙, 재고가 읽을 사실, 서버의 의무, 적용과 되돌리기, 저장 시간은 **§36**이다. §16.3.1·§19.29·§30·§31·§34의 어긋난 문장은 그 자리에서 고쳤다. "발송 확인"(TRN-ORD-66~69)은 T277-376, 받은 파일의 그 물음(70)은 T277-310이다. 격리 PG17 시험까지이며 서버(T277-243)와 운영 실행은 포함하지 않는다.

> T277-375는 홈 스냅샷의 교환 재발송 상태(`read_snapshot_tasks.replacement_state`)가 `self_ship_shipped`(직접 출고, 송장을 넣음)와 `self_ship_tracking_pending`(직접 출고, 송장 입력 전)을 받게 했다. 두 값은 교환의 `claim_check`에만 있고 공급처(`detail_supplier_id`)와 함께 둘 수 없다. 짝의 근거, 값을 적은 곳, 시험은 **§30.13**, 적용과 되돌리기는 **§30.8**이다. 되돌리면 두 값이 든 홈 스냅샷만 토큰까지 지운다. 새 표·열·색인은 없고 기존 행은 고치지 않는다. 값을 내는 서버(T277-370)와 운영 실행은 포함하지 않는다.

> T277-355는 홈 스냅샷의 이번 발주에서 빠진 주문(`read_snapshot_excluded_orders`)이 까닭 `quantity_unknown`을 받게 했다. 상품이 있어야 하고 할 일이 `none`일 수 없다. 짝의 근거, 까닭을 늘어놓은 곳, 적용과 되돌리기는 **§30.12**다. 되돌리면 이 까닭이 든 홈 스냅샷만 토큰까지 지운다. 새 표·열·색인은 없다. `ship_check`와 `recipient_unavailable`은 아직 받지 않는다(T277-376). 까닭을 내는 서버(T277-339)와 운영 실행은 포함하지 않는다.
>
> 같은 판에서 T277-371은 §27.6.1의 "API가 아직 옛 기준"이라는 안내를 병합된 API.md §25와 openapi(PR #417)에 맞췄다.

> T277-317은 로그인한 요청의 인증이 `users`를 `FOR UPDATE` 대신 `FOR NO KEY UPDATE`로 잠그게 했다. 대표 인증 없이 송장을 넣는 저장이 commit 때 외래 키로 `users`를 확인하며 인증과 서로 기다리던 교착(`40P01`)이 없어진다. 계정 종료가 commit에서 잠금을 올리며 새 교착을 만들지 않게 가입 검사(`so_signup_guard`)도 같은 세기로 낮췄다. 두 함수의 잠금 한 줄씩만 바뀌고 표·열·색인·권한은 그대로다. 호출하는 곳, `users`를 가리키는 외래 키 25개, 계정 종료와 가입에서 달라진 것과 서버가 지킬 순서는 **§35**다. §13.5·§21.7·§23.7·§23.13의 잠금 글도 맞췄다. 격리 PG17 시험까지이며 운영 실행은 포함하지 않는다.

> T277-174는 상품 연결을 바꾸거나 해제할 때 남아 있던 네 전이(TRN-MAP-08·09, TRN-ORD-48, TRN-RET-27)를 더하고, 연결되지 않은 주문과 반품·교환이 들어온 원 주문이 발주대기로 가는 것, 줄에 옛 연결을 따르는 보내지 않은 주문을 두고 가는 것을 DB가 거부하게 했다. 그 주문만 다른 공급처로 정한 주문의 처리도 상품의 공급처만 바꿀 때와 연결을 바꿀 때로 나눴다(§27.6.1). 규칙, 두 세션의 결과와 잠금 순서, 적용과 되돌리기는 **§34**다. 새 표·열·색인은 없다. 격리 PG17 시험까지이며 서버(T277-203)와 운영 실행은 포함하지 않는다.

> T277-352는 `po_exclusions.reason`에 서버가 적을 값을 한 표로 닫고 공개 `BatchLine.exclusionReason`과 하나씩 맞췄다(R503·R506). 취소로 끝난 줄을 세지 않는 조건과 홈이 까닭이 풀린 것을 아는 조건도 정했다. 표와 규칙은 **§16.3.1**이다. DB-INVARIANT-04의 옛 이름은 서버가 읽는 `재조회 실패`로 통일했다. 문서만 고쳤고 migration, 서버, API 계약은 바꾸지 않았다.
>
> 같은 판에서 T277-353은 §11.2.2-a 대응표의 `Claim`과 `ClaimSnapshot` 두 행과 §11.2.2-d의 G09-D를 `occurredAt`이 null일 수 있는 계약(T277-337)에 맞췄다. 당시 기록인 §11.2의 `Claim` 행에는 새 행을 가리키는 말만 더했다.

> T277-304는 받은 파일의 전달 확인, 교환 재발송 중 취소의 종결, 같은 판매처 번호로 다시 온 반품·교환의 회차를 저장한다(R444·R497). 규칙과 PG17 시험은 **§33**이다.

> T277-321은 상품 연결의 수량 배수를 발주 양식의 주문 수량과 낱개 수량에 곱하고, 발주할 때의 배수를 발주 줄에 남긴다(R466·R474). 주문 수량이 판매처가 센 것인지 내 판매 옵션을 센 것인지를 `order_items.quantity_unit`에 적고 곱할지는 이 열로만 가른다. 발주 줄의 배수 `po_lines.mapping_multiplier`는 발송을 확정할 때 DB가 적고 그 뒤 바뀌지 않는다. 식, 접수별 표, 서버의 의무, 적용과 되돌리기, 다른 카드가 쓸 식은 **§16.5**다. 거래 연결의 `buyer_quantity`(§19.6), 재고(§19.18·§19.26.5), 송금할 금액(§19.27.5)의 식도 그 자리에서 고쳤다. 격리 PG17 시험까지이며 서버와 운영 실행은 포함하지 않는다.

> T277-301은 "정상 자동 처리 중" 상품 수(나머지 N, **§22.7**)에서 발주 준비가 안 된 상품을 뺀다(R437). 판매 중이고 네 칸을 모두 갖춘 상품 가운데 할 일이 없는 상품만 센다. 준비됐는지를 홈 스냅샷의 상품 행에 고정하는 `read_snapshot_products.dispatch_ready`와 CHECK 하나를 더하고(**§22.2**), 상품으로 모으는 식을 **§22.6**에 적었다. 이 열이 없던 판에서 만든 스냅샷은 판매 중 상품이 있으면 N이 모름(NULL)이다. 적용과 되돌리기는 **§22.9**, 시험과 잰 시간은 §22.10이다. §18.2·§22.1·§22.5·§24.10·§27.14의 어긋난 문장은 그 자리에서 고쳤다. 격리 PG17 시험까지이며, 숫자를 실제로 여는 것(T277-291·126)과 운영 실행은 포함하지 않는다.

> T277-253은 회수와 교환을 끝내는 전이(TRN-RET-21·23·24·25)와 교환 재발송 건을 끝내는 전이(TRN-ORD-42·45)를 더하고, 교환과 재발송 건이 한쪽만 끝나지 못하게 했다. 교환을 승인한 뒤 판매처가 다른 결과를 알리면 `claims.exchange_outcome`에 남기고 아직 보내지 않은 재발송 건을 멈추며, 그때부터 원 주문의 받는 사람 정보 30일과 기록 5년을 센다. "회수한 물건을 고객에게 돌려보내기"를 열 수 있는 때도 검사한다. 규칙, 조합 표, 두 세션의 결과, 이미 있는 자료의 조회, 서버의 의무, 적용과 되돌리기는 **§32**다. §19.29·§23·§26.3·§29·§30·§31의 어긋난 문장은 그 자리에서 고쳤다. 격리 PG17 시험까지이며 서버와 운영 실행은 포함하지 않는다.

> T277-286은 클레임이 끝난 뒤의 할 일 두 종류(다시 보내 달라고 알리기, 돌려보내기)를 홈 스냅샷이 받게 하고, 받는 사람 정보를 가렸는지, 앱으로 알릴 수 없는 발주인지, 앞 반품·교환의 물건이 남아 있을 수 있는지, 돌려보낼 물건을 판매자가 갖고 있는지를 함께 고정한다(**§30.11**). "전달함" 없이 기한이 지난 취소에서 뒤늦게 전한 것을 한 번 받는 TRN-CAN-47도 더했다(**§23.13**). 새 표와 색인은 없다. 격리 PG17 시험까지이며 이 값을 쓰고 읽는 서버와 운영 실행은 포함하지 않는다.

> T277-255는 "발주 시각이 없어 기다리는 주문"의 할 일이 열려 있을 때 "발주 준비 안 됨"에서 무엇을 빼는지 바꿨다(R373·R429·R430). 공급처의 시각을 모두 껐을 때만 공급처 단위로 빼고, 켜져 있거나 정한 적이 없으면 기다리는 주문과 같은 시각으로 풀리는 상품만 뺀다. 식은 **§22.6**의 `schedule_counted_elsewhere`이고 인자 `:waiting_items`가 늘었다. 규칙과 경우의 표는 **§27.14**, 시험과 잰 시간은 §22.10이다. 이 값은 저장하지 않고 서버가 조회문으로 구하므로 DB 객체가 바뀌지 않으며 migration이 없다. 이미 만든 스냅샷은 그대로 읽힌다. 격리 PG17 시험까지이며 식을 쓰는 서버(T277-228)는 포함하지 않는다.

> T277-256은 발주서를 보내는 중에 알게 된 취소를 저장만 하게 했다(TRN-CAN-46). 보내기의 결과가 나오기 전에는 그 주문을 보류하거나, 발주서에서 빼거나, 취소를 진행하는 저장을 DB가 거부한다. 보류됐거나 연결되지 않은 주문이 남은 발주서의 보내기 시작도 거부한다. 규칙, 조합 표, 두 세션의 결과, 할 일 "취소 확인"에 쓸 값, 이미 있는 자료의 조회, 적용과 되돌리기는 **§31**이다. §23·§24.4·§27.6.1·§29의 어긋난 문장은 그 자리에서 고쳤다. 새 표·열·색인·전이는 없다. 격리 PG17 시험까지이며 서버와 운영 실행은 포함하지 않는다.

> T277-259는 새 홈 조회(API.md §21)의 값 가운데 쪽을 넘기는 사이 달라질 수 있는 것을 홈 스냅샷에 고정한다. 할 일에 열 24개와 연결되지 않은 클레임(`unlinked_claim`), 이번 발주에서 빠진 주문의 표와 그 수, 클레임 처리 기한이 날짜만인지(`claims.deadline_date_only`)를 더하고 `claims.created_at`을 앱이 정하지 못하게 했다. 값마다의 나눔, NULL의 뜻, 서버의 의무, 적용과 되돌리기, 잰 시간은 **§30**이다. 격리 PG17 시험까지이며 값을 넣고 읽는 서버(T277-228)와 운영 실행은 포함하지 않는다.

> T277-171은 취소가 온 주문을 끝내는 전이(TRN-CAN-38·39·40·42·43·44, TRN-ORD-43·44)와 그 짝의 검사, 이행중단 뒤에 읽힌 새 취소를 뺀 가림 기한, 같은 번호의 다음 취소를 가르는 `claims.claim_round`, 대체 공급처를 정할 때의 품절 이력 검사를 더하고, 확인한 시각 없이 수집 시각으로 끝내던 길(§26.3)을 없앴다. 규칙, 조합 표, 이미 있는 자료의 조회, 두 세션의 결과, 서버의 의무, 적용과 되돌리기는 **§29**다. 격리 PG17 시험까지이며 서버와 운영 실행은 포함하지 않는다.

> T277-245는 상태를 바꾼 행마다 같은 transaction의 사건을 찾는 검사(`so_state_event_required`)가 있는 색인 `state_event_version_once`를 타게 했다. **막고 받는 규칙은 하나도 바뀌지 않는다.** 바꾼 조건, 적용과 되돌리기, 잰 시간은 **§27.11**이고, 사건의 대상 열을 늘릴 때 함께 고칠 것은 **§19.27.3**이다. 새 표·열·색인은 없다. 격리 PG17 시험까지이며 운영 실행은 포함하지 않는다.

> T277-206은 상품의 공급처나 연결을 바꿀 때 보내지 않은 주문을 새 공급처로 옮기는 저장을 DB가 지키게 했다. 옮긴 기록(TRN-ORD-46·47)과 그때의 이름, 비운 차수를 닫는 TRN-PO-42, 연결 해제의 TRN-ORD-35·36, 보내는 중이거나 파일을 받은 차수에서 빼는 것의 거부, 35·36의 배정 0건 검사를 더했다. 보내기를 시작한 차수의 줄을 그보다 이른 시각으로 끝내는 것도 거부한다(§24.12). 규칙과 서버가 쓸 차례는 **§27.6.1**이고 §5·§12.1·§16.2·§19.7·§19.28.1·§23·§24.4·§24.11·§24.12·§27.5~27.14의 어긋난 문장은 그 자리에서 고쳤다. `state_events`에 열 하나(`switch_snapshot`)가 늘었다. migration 파일과 격리 PG17 시험까지이며, 옮기는 서버(T277-203)와 운영 실행은 포함하지 않는다.

> T277-226은 발주 줄과 배정이 바뀔 때 상품주문과 차수의 판(`mutation_revision`)을 줄마다가 아니라 **문장마다 한 번** 올리게 했다. 판이 오르는 조건과 잠금 순서는 그대로이고, 한 문장에서 여러 줄을 바꾸면 오르는 **값**만 작아진다. 바꾼 표와 까닭, 판을 견주는 곳마다의 영향, 적용과 되돌리기는 **§12.1**, 잰 시간은 **§27.11**이다. 격리 PG17 시험까지이며 서버와 운영 실행은 포함하지 않는다.

> T277-184는 §27의 저장을 만들었다: 일정의 주인 셋과 요일 줄, 쉬는 날의 표 둘과 쓰는 값의 view 둘, 09:00 하루 수집, 차수의 `slot_released`·`advanced_from_at`과 부분 UNIQUE, TRN-PO-41, "기다리기"를 고른 때, 두 할 일의 저장 조건, 홈 스냅샷의 `urgent_again_at`(§24.10). 발주 준비의 발주 시각 칸(§22.6)과 "사업자명 먼저"(§20.5)의 질의를 공급처의 일정까지 보게 바꿨다. 적용과 되돌리기, 잰 시간은 **§27.10·§27.11**이다. 격리 PG17 시험까지이며 서버(T277-196~199)와 운영 실행은 포함하지 않는다.

> T277-194는 홈 스냅샷의 차수별 상품주문에 남은 주문인지 적는 `remaining`을 더하고, 한 번 끝난 발주 줄의 종료 시각(`po_lines.ended_at`)을 모든 차수에서 고치거나 비우지 못하게 하고, 처음 끝내는 시각이 지금보다 뒤이거나 마지막 전달과 같거나 앞이면 거부한다(차수의 첫 사건보다 앞인 것은 T277-206이 더함). 발주서의 전달 시각(`purchase_orders.delivered_at`)도 지금보다 뒤일 수 없다. 저장할 줄, 두 수를 세는 법, 스냅샷만 읽는 조회, 적용·되돌리기는 **§24.12**다. §18.2·§18.4·§22.7·§23.6·§23.10·§24.4·§24.11의 어긋난 문장은 그 자리에서 고쳤다. 격리 PG17 시험까지이며 새 열을 읽고 쓰는 서버(T277-188)와 운영 실행은 포함하지 않는다.

> T277-205는 발주 양식 저장이 줄의 공급처를 이행과 견주고 끝난 줄을 싣지 않게 했다. 제외 기록은 줄마다, 양식 누락 예외와 홈의 품목명 할 일은 공급처와 판매 옵션의 짝마다 둔다. 규칙과 상품의 공급처를 바꿀 때 구성 SKU를 고치는 문장은 **§16.2**, 공급처를 읽는 길은 **§22.4**, 발주 준비의 식은 **§22.6**, 되돌리기는 §16.4다. R321·R331·R346의 답을 반영했다. 격리 PG17 시험까지이며 서버·API와 운영 실행은 포함하지 않는다.

> T277-216은 §19의 재고 규칙을 기획 확정(R242)에 맞췄다. 목표 재고의 CHECK와 거부 코드는 **§19.17·§19.22**, "나가지 않았어요"의 직접 출고와 직배송, 확인 순서, 거부 코드, 접수는 **§19.25.3**, 상대의 취소 확정을 읽는 내부 함수는 §19.26.2, 재고 관리를 다시 켜는 `resume`과 method마다 받는 상태는 **§19.25.8**, 접수의 기한은 §19.24, 시험은 §19.28.8이다. 재고 복원은 이제 T277-114를 기다리지 않는다(§19.27.5). §19.28.9에는 답이 없는 기획 물음 둘만 남겼다. 문서만 바꿨고 schema.sql·migration·API·코드는 바꾸지 않았다.

> T277-176은 발송 확정(`frozen_at`) 없는 `전송중`, 확정한 차수의 발주 줄을 다른 차수로 옮기기, 취소된 차수에 남는 주문을 DB가 거부하게 했다. 규칙과 적용·되돌리기는 **§24.11**, 경합은 **§23.7**, 다시 보내기의 업무 키는 **§6.7**이다. 표와 열은 늘지 않았다. 격리 PG17 시험까지이며 서버와 운영 실행은 포함하지 않는다.

> T277-157은 직접 전달 발주 파일의 판, 받은 기록, 전달함 기록, 취소를 묻는 두 답, "빼기", 확인완료의 셈과 확인 기한을 migration으로 만들었다. 허용 전이 열넷(TRN-PO-33~40, TRN-CAN-32~37)을 더했다. 규칙은 **§23**, 셈은 §19.29.1, 확인 기한은 §27.7이다. R237·R243·R255·R263의 답을 반영하고 어긋난 문장은 그 자리에서 고쳤다. 격리 PG17 시험까지이며 서버·API와 운영 실행은 포함하지 않는다.

> T277-209의 홈 스냅샷 발주서별 가장 이른 발송 기한과 기한을 넘기는 주문 수는 **§24.10**이다. `read_snapshot_dispatches`에 열 두 개와 CHECK 하나를 더한다. 판매처 발송 기한의 저장 규칙과 `order_items.dispatch_due_at`의 CHECK는 **§27.8**이다(R340). 전이의 행위자를 적은 §28.4의 마지막 문단은 PR #244의 코드에 맞게 고쳤다. 홈 표시줄 cursor의 17칸 요청 배열은 **§18.6**에 더했다(R341·R342, 문서만). migration 파일과 격리 PG17 시험까지이며, 값을 세어 넣는 서버(T277-132)와 운영 실행은 포함하지 않는다.

> T277-200의 검사 목록 `file-inspection-v2`(아홉 번째 코드 `INSPECTION_IMAGE_TOO_LARGE`)와 검수 사진 JPEG 미리보기의 객체 참조·삭제 확인은 **§25.9·§25.10**이다. §19.26.1·§19.29.3·§19.29.8~10과 §25의 어긋난 문장은 그 자리에서 고쳤다. migration 파일과 격리 PG17 시험까지이며, 서버(T277-202)와 운영 실행은 포함하지 않는다.

> T277-191은 거래 검수 사진의 화소 상한을 20MP에서 **25,000,000화소**로 바꿨다(R294). 세는 법, 보조 사진의 처리(R295), 한도를 넘은 사진의 거부와 JPEG 미리보기(R302)를 **§19.29.2·§19.29.3·§19.29.8**에 적고 작업과 시험을 §19.29.9에 더했다. 새 오류 코드와 미리보기의 자리는 T277-200이 만들었다(§25.9·§25.10). 장수, 용량, 형식의 값과 다른 이미지의 한도는 그대로다. 문서만 바꿨고 schema.sql·migration·API·코드는 바꾸지 않았다. draft.30은 PR #211, draft.31은 PR #220이 쓴다.

> T277-186의 마지막으로 홈을 연 때와 "자리를 비운 동안" 안내의 기간·숫자·확인은 **§28**이다. migration 파일과 격리 PG17 시험까지이며, 조회·확인 API와 서버(T277-187), 운영 실행은 포함하지 않는다.

> T277-178의 공급처 발주 시각과 쉬는 날(BR-025)은 **§27**이다: 일정과 쉬는 날의 표, 주인과 정한 사람, 어느 값을 쓰는지, 준비 상태, 09:00 수집, 차수의 예정 시각과 TRN-PO-41, 확인 기한, 발송 기한을 넘기는 발주의 할 일, 발주 시각이 없어 기다리는 주문의 할 일. §3.2·§3.3·§3.4·§4·§5.4·§7·§11의 표와 §12.1·§12.3·§19.8·§19.19·§19.26.3·§19.27.2·§19.28.7·§19.29.4·§20.5·§22.6·§24.2·§24.4·§24.6의 어긋난 문장은 그 자리에서 고쳤다. 저장은 T277-184가 만들었다.

> T277-165의 거래 회신 개정은 **§19.29**다: 정정과 늦은 답, 사유 종류, 교환 재발송 줄의 품절, 자기 초대, 탈퇴로 닫힌 초대, 상대에게 주는 판, 재발송 건의 받는 사람 정보, 만드는 작업 나누기. §3.3·§5·§9·§12.1·§19·§20.5·§21·§23.12·§26.3의 어긋난 문장은 그 자리에서 고쳤다. 계약만 정했고 migration·API·코드는 없다.

> T277-159의 자체 출고 구분 고정, 자체 출고 차수·이행·취소·배정의 거부 규칙은 **§24**이다. §24의 T277-140 문장 가운데 어긋난 것은 그 자리에서 고쳤다. migration 파일과 격리 PG17 시험까지이며, 서버·API와 운영 실행은 포함하지 않는다.

> T277-163의 클레임 종결 상태 한곳, 판매처 시각이 없는 취소의 이행중단, `order_items.cancel_confirmed_at`의 뜻과 덮어쓰기 금지는 **§26**이다. §12.6·§12.7과 §19의 어긋난 문장은 그 자리에서 고쳤다. migration 파일과 격리 PG17 시험까지이며, 서버·API와 운영 실행은 포함하지 않는다.

> T277-142의 파일 최초 검사 결과 저장(G09-E), 등록·완료 함수 두 개, `file_assets`에 대한 앱의 직접 쓰기 회수는 **§25**다. migration 파일과 격리 PG17 시험까지이며, API 개정(T277-164)·서버·운영 실행은 포함하지 않는다. T277-164가 병합되기 전에는 `file_assets`에 쓰거나 `File` 응답을 내는 제품 코드를 합치지 않는다.

> T277-161의 거래 상대 회신(품절·출고 불가, 출고 중지, 도착·검수), 검수 사진의 주인과 기한, 초대의 상태와 거절은 **§19.29**다. T277-165가 고쳤다. §12.1과 §19.1~19.27의 어긋난 문장은 그 자리에서 고쳤다. `shipments.submitted_by`는 거래 연결 송장에서도 비운다(판매처에서 읽은 송장은 T277-242가 이미 비웠다, §36.6). 계약만 정했고 migration·API·코드는 없다. 만드는 작업은 T277-144·155·157·170·171로 나눴고(§19.29.9) T277-163이 먼저다.

> T277-140의 차수 전송 방식·전달 경로 고정, 자체 출고 전이 일곱 개, 예외가 없는 발주서 할 일, 할 일 저장 속도는 **§24**이다. 나머지 N개의 식(§22.7)과 오늘 차수의 모집단(§18.4)도 보낼 발주에 맞춰 고쳤다. migration 파일과 격리 PG17 시험까지이며, 서버·API 반영과 운영 실행은 포함하지 않는다.

> T277-143의 재고 예외 원인 저장, 보충 발주 기록, 재고 기록의 보존과 접기, TRN-STOCK-01~30·TRN-SUPPLY-01~22의 저장 자리는 **§19.28**이다. §19.7~19.26과 §22.4의 어긋난 문장은 그 자리에서 고쳤다. 계약만 정했고 migration·API·코드는 없다. 재고 migration은 T277-126이 만든다.

> T277-156의 직접 전달 발주 파일 판, 받은 기록, 취소를 묻는 두 답은 **§23**이다. 계약만 정했고 구현은 T277-157이 했다. 같은 판에서 자동 전환의 평가 대상과 전송 실패 조건(§19.27.2)을 고쳤다.

> T277-125의 홈 할 일 상품·판매 옵션 대상, 판매 중 고정, 발주 준비 네 칸과 나머지 N개의 식은 **§22**다. §18의 홈 snapshot 표 두 개에 열을 더하고 할 일 표의 제약과 guard를 바꾼다. migration 파일과 격리 PG17 시험까지이며, 서버·API 반영과 운영 실행은 포함하지 않는다.

> T277-123의 웹 푸시 구독별 VAPID 공개키, 구독 값 암호화, 발송 전 시도 기록은 **§21**이다. 계약만 정했고 migration·코드는 없다. 휴대폰 구독의 API 개방, 자동 재시도, 운영 발송은 닫힌 그대로다. 푸시 전용 KMS 키는 설계 입력이며 오너 승인 전이라 만들지 않았다.

> 같은 draft.21에서 §20.5에 자체 출고 공급처를 외부로 바꿀 때의 사업자명 확인과 새 행의 잠금 제외를 더하고, §12.1의 잠금 순서를 §20.5와 맞췄다(T277-117 후속, 개발 총괄 지시). 문서만 바꿨다.

> T277-117의 판매자 사업자명 저장과 기존 닉네임 분리는 **§20**이다. `sellers.business_name`을 더하고 `sellers.name`의 NOT NULL만 푼다. 상대에게 보이는 판매자 이름의 원본은 이제 `sellers.name`이 아니라 `sellers.business_name`이다. migration 파일과 격리 PG17 시험까지이며, 서버·API 반영과 운영 실행은 포함하지 않는다.

> T277-106·T277-107(DEC-043)의 판매자↔판매자 거래 연결·양방향 이행·웹 푸시·송금 집계·자동 발주 전환·기초 수불/재고 계약 제안은 **§19**다. 기존 판매자 표·정책·migration 바이트는 바꾸지 않고 추가만 한다. 단 등급 2 반려 반영(R179)으로 기존 함수 본문 5개(`so_batch_facts`·`so_retention_refresh_trigger`·`so_retention_source_evidence`·`so_refresh_order_retention`·`so_mutation_targets`)는 새 migration의 `CREATE OR REPLACE`로 바꾼다. 재고 migration은 2개(`so_relational_guard`·`so_transition_rules`)를 더 바꾼다(T277-143, §19.28.1). T277-111(R187)의 자동 발주 전환·송금 보강은 **§19.27**이며, 기존 표 `suppliers`에 `send_mode` CHECK·DEFAULT를 더하는 것(허용 값 추가가 아니라 **값 제한 추가**)이 포함된다(§19.27.1). 이것은 "추가만"이 아니라 **기존 함수 본문 변경**이며, 기존 migration 바이트는 그대로이고 기존 경로의 판정은 바뀌지 않는다(§19.26.1). 거래 회신과 초대(§19.29)도 "추가만"의 예외다: 기존 표 `shipments`(`submitted_by`의 NOT NULL 해제와 CHECK)와 `state_events`(새 열과 CHECK), 기존 함수 `so_asset_membership_guard`·`so_purge_pii`·`so_stop_collection_basis`를 더 바꾼다. 기획 BEH 추가·T277-108 API 교차 확인·개발 총괄 등급 2 검토가 남았으며 migration·운영 실행 완료가 아니다.

> T277-94/R154의 솔트·함수·이관 작성 제안은 **§18.6**이며 개발 총괄 독립 DB 검수 전이다. 기존12판 SQL·공개 보존/오류 의미는 보존한다. [구현 검증·BE 인계](../db/T277-94-snapshot-salt.md).

> T277-89/R146·R147·R152·R153의 현재 조회 저장 계약은 **§18**이다. SCR-05의900초·24시간은 R153의 **새 독립 규칙**이며 기존값 재사용이 아니다. B안·생성 재시도·범위 검사 교정과 실제 DB/CI·독립 검수·운영 적용은 [검증 기록](../db/T277-89-snapshot-verification.md)에서 구분한다. 기존 §1~17의 정책·저장 원본을 소급 변경하지 않는다.

> T277-79의 §17은 **제안 7·최종 수렴 전**이다. 기존 C안/FK·필수4건을 유지하고 남은 잠금 순서 충돌은 R130 정본을 따르는 안으로 수정했다. #90은 main20e70fdb로 병합됐으며 관련 정책/전이/사례는 이전 지정df2157c8와 같다. 새 수정 head CI7잡 실제 성공·개발 총괄 재검수가 남았다. 작업 base는 #81 병합 ac2efdb, 지정 schema1810f11과 base/작업 schema.sql은 동일하다. [검토 기록](../db/T277-79-mapping-verification.md)과 [변경안](../db/T277-79-mapping-approval-draft.md)에 근거를 둔다. DDL·데이터·API/BE 변경과 기능 개방은 없다.

> T277-75/R110(2026-12-16)은 draft.13 기준 main `1810f1103fc046dedfe3054a8aa3c711717239b8`에서 §3.2·Q03의 연결 필요 표시줄 조회 의미를 보강했다. 기획 입력은 [PR #77 고정판 SERVICE_SPEC](https://github.com/tom783/sellerOrder/blob/e35fbd4f1cc63f3c91a637bc51e8b9c46f8a2256/docs/SERVICE_SPEC.md)의 공통 뼈대 “연결 필요 n개”·BR-007과 R110 답이다. #77·#81의 main 병합은 [R112 검수](https://github.com/tom783/sellerOrder/pull/81#issuecomment-7774590987)로 확인했다. 기존 `Listing.id`·저장 UNIQUE·스키마·migration·데이터는 유지된다. 조회 문서 검수는 연결 writer·실제 DB/앱 시험 완료를 뜻하지 않는다.

> T277-46/R79·R87 공급처 양식판 저장 구현판이다. 지정 main91f236a(PR52·기획 PR49 병합 포함)의 기존 SQL10개를 보존하고 `20261214160000_supplier_templates.sql` 하나를 추가한다. 현재 저장 계약은 §16, SQL 전 codec 원본은 [판1 명세](../db/T277-46-template-codec-v1.md), 실제 검증과 미실행은 [검증 기록](../db/T277-46-verification.md), 실행/BE 인수는 [runbook](../db/T277-46-runbook.md)을 따른다. DR-016은 별도 T277-54이며 이번 구현에 없다. 운영 실행·실제 xlsx writer·API/BE 통합 완료를 뜻하지 않는다.

> T277-44/R74 시험용 신원 발급 근거 구현판이다. 지정 조사 `756171b` §1~8의 A안을 승인받아 기존9개 migration을 보존하고 한 revision을 추가한다. 현재 추가 의미는 §15, 실제 시험/미실행·소비 순서는 [인계](../db/T277-44-local-identity-handoff.md)와 [검증 기록](../db/T277-44-local-identity-verification.md)이다. R78로 선행 T277-37 병합을 인수했고 이름 배제 책임은 R80을 따른다. 운영 DB·앱 HTTP·현재 PR head CI/병합의 완료를 뜻하지 않는다. 기존 §1~14의 비시험용 의미는 유지한다.

> T277-36 R67 공급가 저장·조회 개발판이다. 지정 main `06089f3`의 기존 migration 7개 및 승인 API draft.6 `8047184`를 소비한다. 현재 공급가 계약은 §14, 승인·실행/미실행은 [R67](../db/evidence/T277-36-r67-approved.md)·[검증 기록](../db/T277-36-supply-cost-verification.md)이다. 아래 draft.9와 이전 기록은 역사 기준이다. BE AUTH-1/공급가 HTTP 및 운영 적용 완료를 뜻하지 않는다.

> T277-34 G11/R61 구현 개발판이다. 지정 main f55ea11(migration6개)와 승인 설계 d151726을 소비한다. 현재 의미/저장·DB/BE 책임은 §13이다. 로컬 최종 V2는 a8abc3f에서 완료했고 실제/미실행은 별도 기록으로 구분한다. 원격 CI·독립 검수·main 반영은 별도이며 AUTH-1 준비 완료가 아니다. 아래 draft.8 및 이전 판은 역사 기준으로 보존한다.

> 이전 draft.8(T277-17 R58 후속) 및 PR36의 R59/R60 근거 보강: R58의 매칭 전 취소·전역 preflight/실행 경계는 §12.7, 고정 main99aa982 이후의 모든 run·CAN01 원 시각 보강은 §12.8을 따른다. draft.7의 1차 A/B/C/H·R49/R51과 과거 입력/증거는 보존한다. 이 역사적 작은 후속에는 G11 저장 모델이 없었다.

> 이전 물리 구현 경계(T277-26): 아래 draft.6의 정책/역사 기록은 유지한다. R35 승인에 따른 저장 시계·단일 대상/명시 FK 제한 primitive 및 **실제 개방 차단**은 §10.5에 기록했다. 공유 참조 분리·증거 종료는 T277-27, 탈퇴 효력/재가입은 GAP-11 관문이며 운영 실행 완료가 아니다.

> draft.6 당시 출처: 이 작업 공간 `/Users/hellground/orca/workspaces/sellerOrder/T277-19-DB-retention` · 기획 PR [#4](https://github.com/tom783/sellerOrder/pull/4) 병합 `0776dbd003daa893ecd7e5cfa9039e180c916485` + 기존 기획/로그인/업무 시간 입력 · planning `r7-draft-2026-12-12` · 작성 데이터베이스 설계 · 작업 T277-02·07·13·19(항목 289) · 2026-12-13
> 이전 계약 판 `0.1.0-draft.6`. T277-19는 BR-009·DEC-035·TRN-INT-10의 보관·파기 **다음 계약판**이다. 정책은 확정됐으나 물리 구현/실제 DB 시험은 미완료다. 첫 스키마 T277-16의 draft.5 경계와 초기 migration을 소급 수정하지 않으며, 확정 revision 뒤 별도 후속 migration으로 적용한다(§10.4). draft.5의 API `0.1.0-draft.3` 134 schema 대조와 역사적 입력/검토 증거는 §11.1~11.2.2·11.4~11.6에 보존한다. 현재 보존 계약 입력/검증/인계는 §11.7, 잔여는 §11.3을 본다. 계약 수렴·개발 총괄 검수·구현/운영 실행 통과를 뜻하지 않는다.

기준 갱신: 개발 총괄 지정 `a3f702f`→보존 교정 `4a34b82`, 이어 서비스 기획 총괄의 R25 답으로 전달된 커밋 `0e01ff7`(세트 공급처·TRN-DEV-11)을 원문 대조해 반영했다. R13·R15·R20 답은 최초 공개판 draft.1·4a34b82에서 기록했고, draft.2의 수용 변경은 R25·R26 및 11절에 남겼다.

## 1. 기준·범위·읽는 법

기획 원본은 지정 커밋의 [FUNCTIONAL](../FUNCTIONAL.md), [SERVICE_SPEC](../SERVICE_SPEC.md) 0~6절·부록 A~D, [planning 원장](../planning/index.json), [CORE_VALUE](../CORE_VALUE.md)다. 관계·열·제약 이름은 DB 설계 제안이며 제품 정책을 추가하지 않는다. 아래 `DB-*`는 이 문서 내부의 저장 결정 식별자다. 물리 타입은 PostgreSQL 17 후보를 기준으로 하되 버전·운영 용량의 최종 선택은 인프라 계약과 수렴한다.

| 근거 ID | 이번 계약에 적용하는 의미 | 출처·한계 |
| --- | --- | --- |
| DEC-001·BR-001 | 통합 판매처 연결은 토스쇼핑만. 직접·SNS는 판매 경로, 엑셀·붙여넣기는 접수 방식 | FUNCTIONAL FR-001·015. 엑셀을 판매처 계정으로 만들지 않음 |
| DEC-031·032·034·BR-017 | 상품 → 판매 옵션 → 판매처별 판매, 왼쪽 상품 색인·상품별 업무 조회 | CORE_VALUE, SERVICE_SPEC 공통 뼈대·BEH-PRODUCT |
| BR-003~010·012 | 원 상태·이행·클레임·차수·실행 축 분리, 쓰기 뒤 재조회·취소 보류·중복 억제 | SERVICE_SPEC 1절·정책 본문·부록 A |
| DEC-004·005·025·BR-011·015 | 판매처 비밀번호·쿠키·판매자 AI 자격 비저장. AI 결과는 제안 | [ADR-0003](../adr/ADR-0003-runtime-ai-revision.md) 3·4절, [ADR-0004](../adr/ADR-0004-subscription-ai-runner.md) 5절이 ADR-0001의 상충 부분을 대체 |
| DEC-008·024·029·035·BR-009 | 운영 원본 가림·사본/증거 정리 유지, 미확인 초안 생성+7일 자동 폐기, 폐기+30일 PII 파기, 가린 기록 5년·탈퇴+30일 전체 파기, 각 백업+7일 | PR #4의 BR-009·DEC-035·TRN-INT-05/10·SCN-INT-10·JRN-005. 기간/기준/미정 경계는 §9·10.4 |
| DEC-017·BR-014 | 판매자 알림은 PC만. 공급사 전달 채널은 별도 | FR-011·014, BEH-EXC |
| DB-SOURCE | Figma는 조회 슬롯 근거이며 정책 상태의 원본은 아님 | [22 확정 페이지](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1-11) 메타데이터 관찰: 흐름 01 `212:8983`, 02 `228:6579`, 03 `269:4718`, 04 `296:11718`, 05 `324:14395`. 06 섹션 존재를 봤으나 담당의 확정 링크 전달은 별도 대기 |

draft.3은 TECH_REVIEW `1.0-p2`(지정 커밋 `59b7ce7`) C-01~05·C-09와 TECH_SPEC `0.2.0-p2` §1-5·1-7·2-1을 소비했다. 최초 관찰 때 원본 TECH_REVIEW는 미커밋 변경이었으므로 파일을 직접 읽어 SHA를 고정했고, 추가 지정 `59b7ce7`의 파일과 같은 내용임을 확인했다(11.1). 원본 체크아웃은 수정하지 않았다. r6에서 보였던 DEC-034·TRN-CAN-06·기기 생애·회수 링크의 공백은 지정 r7에서 해소됐다. 대표 로그인·동의의 최소 저장은 이번 범위이며, 요금 결제·구독·재고·마진 분석·직원 초대는 범위 밖이다.

draft.4는 개발 총괄 R27 정정 검토(`msg_8fe83e5ea1eb`, C-01/02/03/05/09 유지·C-04 부분 충족)의 B1/B2·M1~M4를 반영한다. e72ddc7의 API draft.3 로그인 operation 관찰은 보존하되 앞선 C-04 유지 판정은 철회됐다. 추가 입력은 API draft.3 main `84f88f4`의 고정 파일과 R28 답(2026-12-13 18:57 KST, 코디네이터 전달 `msg_0affe80528d1`)이다. 운영 실행이나 API draft.3 전체 재대조가 아니며 두 번째 계약 검토 대상 고정판이다.

draft.5(T277-13)는 베이스 main `6ba3ec9`의 DB draft.4·API draft.3·TECH_REVIEW 고정 입력을 재대조한 문서 판이다. 현재 입력 SHA·134행·14개 변경/inline 의미·GAP-09~11 잔여/담당·시한 제안은 §11.2.2·11.3, 이번 V1 결과는 §11.6에 둔다. 위 draft.3/4 문단과 §11.4~11.5의 당시 실행 기록은 현재 검증으로 바꾸지 않는다.

draft.6(T277-19)는 main `fd17d3488fb35343fae0e5958083f46d9e7e3b20`의 draft.5에서 보존 절·관련 모델/전이/검증 사례만 개정한다. 개발 총괄 R31의 등급 2 사전 검토(2026-12-13, `msg_008c9bdc1ca0`)는 병합된 기획 PR #4와 DB draft.5에 대한 범위 승인이다. 승인된 기간을 구현 완료나 운영 삭제 승인으로 확대하지 않는다. 신규 클라우드 인프라(T277-20 재설계 중)의 백업 보존 설정으로 각 파기+7일 상한을 충족해야 하며 특정 공급자 기능을 전제하지 않는다.

## 2. 공통 저장 규약과 경계

| 결정 ID·근거 | 저장 규약 | DB 보장 / 앱 책임 |
| --- | --- | --- |
| DB-KEY · ACT-01~04·DR-001~015 | 주요 행 `id uuid`, 판매자 소유 행 `seller_id uuid NOT NULL`. 모든 참조에 `UNIQUE(seller_id,id)`와 복합 FK 사용 | 타 판매자 부모 참조 거부. `id`가 전역 고유하다는 이유로 tenant 검사를 생략하지 않음 |
| DB-OWNER · ACT-02·BEH-DEVICE | `sellers.owner_user_id` 필수·고유. 1단계 대표 한 계정, 역할 값은 `owner`만 | 직원·세부 역할 테이블을 미리 열지 않음. 연결 해제·자격 변경·기기 등록/회수는 대표 검사 |
| DB-TYPE · BR-010·018·DR-001 | 원 식별자·전화·우편번호·송장번호는 text. 수량은 양수 정수. 금액은 `bigint` 원 단위·통화 KRW, 음수 불가. 모르는 금액은 NULL | 비정상·오버플로 거부. 토스 가격/할인 단가 여부는 PoC 뒤 변환. NULL을 0으로 바꾸지 않음 |
| DB-TIME · BR-006·014·016·018 | 사건 시각 `timestamptz` UTC, 표시/날짜 경계 `Asia/Seoul`. 업무 시각은 `time`+시간대+익일 종료 여부 | `occurred_at`과 `recorded_at` 분리. 날짜 구간은 시작 포함·끝 미포함 |
| DB-STATE · 부록 A | 독립 축마다 `state text`+허용 값 CHECK, `version bigint >=0`, `state_changed_at`. 원 상태는 별도 `external_status_raw` | 허용 값과 허용 전이는 다름. 전이 함수/제약 트리거와 CAS로 5절의 from→to를 검증. 상태 ordinal로 전이 판단 금지 |
| DB-HISTORY · DR-010·FR-012·DEC-035 | 상태 변경과 `state_events` 삽입을 같은 트랜잭션에. 사건 ID·전이 ID·전후 상태·actor·reason·correlation·기획 판 보존 | 일반 앱은 추가만. PII 제거와 보존 기한 뒤 업무 기록 파기는 제한된 별도 경로(§9·10.4). 불변 이력은 무기한 보관 허용이 아님 |
| DB-SCHEMA · DR-001·007·013 | 핵심 키·상태·기한·금액·검색값은 관계형 열. JSONB는 가변 제안/검증 오류/가린 부가정보에만 | schema_version·허용 키·크기 한도는 API와 수렴. 원 API payload 전체·PII를 JSON 로그로 복사하지 않음 |
| DB-DELETE · BR-009·FR-012 | 업무 참조는 기본 RESTRICT. 상품·연결 해제는 retired_at/revoked_at으로 비활성 | 과거 주문·차수의 명칭·SKU·양식 판 snapshot 유지. 판매자 탈퇴 일괄 CASCADE 금지 |
| DB-RLS · ACT-03·FR-014 | 앱의 tenant 행에 RLS, 테이블 소유자와 앱 역할 분리. 신뢰한 인증 결과로 트랜잭션 범위 seller context 설정 | 클라이언트 seller_id를 신뢰하지 않음. 공급사 접근은 tenant뿐 아니라 supplier+차수/클레임 권한 재검사. P3 실제 우회·음성 시험 필요 |
| DB-ACTOR · C-04·05 | 로그인 주체 `users.id`와 업무 actor `(actor_type,actor_id)`를 분리. 카카오 sub·기기 ID·grant ID·공개 form ID를 서로 치환하지 않음 | 접수 actor는 인증된 owner/user, portal_grant, runner_device, public_form 중 하나. 시스템 이력 actor는 별도 system 문맥. 3.5·6절 참조 |
| DB-EPOCH · M3·R28 | platform_control 및 발급 snapshot의 recovery_epoch는 PostgreSQL **bigint, 양수(1~9223372036854775807)**. DB 밖 원장의 단조 증가 값만 적용 | API는 정규 10진 문자열. BigInt/정수 전용 파서로 범위 검사, JS Number·부동소수 변환 금지. 발급값과 현재 적용값 구분(6.2) |
| DB-CLOCK · C-01~03 | 허가/임대/명령/AI 인수 만료는 검사 시점의 **DB 시각**으로 `now < expires_at`(정각 만료). 클라이언트 발생 시각으로 유효기간을 연장하지 않음 | 여러 행 잠금 뒤 실제 검사 시각을 읽는다. 긴 transaction의 시작 시각을 만료 판정으로 재사용하지 않음. 복구 epoch와 세대도 동시 검사 |
| DB-RETENTION · BR-009·DEC-035 | 보관 기준 사건/정책판·산정 기한과 실제 실행 시각을 분리. `DB 검사 시각 >= due_at`이면 기한 도래 | 수정·재실행·백필·복원 시각으로 기한 연장 금지. 상세 시계·전이·복구는 §9.1~9.4. 후속 migration 전까지 논리 계약 |

시스템 스케줄러의 tenant 선택은 통제된 작업 선점 경로로 제한하고, 일반 요청 역할에 BYPASSRLS를 주지 않는다. FK는 `(seller_id, id)`와 함께 부모-자식의 소속도 포함한다. 예: 차수 회신의 `(seller_id,batch_id,line_id)`와 클레임의 `(seller_id,order_item_id,claim_id)`를 같은 소속 키로 묶는다.

## 3. 엔티티·관계·주요 열

모든 표의 열은 논리 최소 목록이다. 주요 행에는 `created_at,updated_at`, 상태 행에는 2절의 `version,state_changed_at`이 공통으로 붙는다. `?`는 NULL 허용이며 NULL의 의미를 행에 적었다. 불변 버전 행은 수정 대신 새 판을 추가한다. draft.6의 intake 폐기 기준/PII 파기·주문별5년 기한·접수 자산 소속·제한 정리 증거의 추가 열/관계는 §9.2, 기존 첫 스키마와의 차이/적용 순서는 §10.4를 함께 읽는다.

```mermaid
erDiagram
  USERS ||--o| SELLERS : owns
  USERS ||--o{ USER_CONSENT_EVENTS : records
  USERS ||--o{ SELLER_SESSIONS : authenticates
  USERS ||--o{ SIGNUP_COMMAND_RECEIPTS : submits
  USERS ||--o{ KAKAO_CONNECTIONS : links
  USERS ||--o{ ACCOUNT_CLOSURE_REQUESTS : closes
  OIDC_LOGIN_TRANSACTIONS |o--o| SELLER_SESSIONS : issues
  SIGNUP_COMMAND_RECEIPTS |o--o{ USER_CONSENT_EVENTS : records
  SIGNUP_COMMAND_RECEIPTS |o--o| SELLER_SESSIONS : replaces
  KAKAO_CONNECTIONS ||--o| ACCOUNT_CLOSURE_REQUESTS : revokes
  ACCOUNT_CLOSURE_REQUESTS ||--o{ ACCOUNT_CLOSURE_ATTEMPTS : retries
  USERS ||--o{ KAKAO_UNLINK_INBOX : receives
  ACCOUNT_CLOSURE_REQUESTS |o--o{ KAKAO_UNLINK_INBOX : correlates
  SELLERS ||--o{ PRODUCTS : has
  PRODUCTS ||--|{ SALE_OPTIONS : groups
  SALE_OPTIONS ||--|{ OPTION_COMPONENTS : contains
  SKUS ||--o{ OPTION_COMPONENTS : used_by
  SALES_SOURCES ||--o| CHANNEL_CONNECTIONS : connects
  SALES_SOURCES ||--o{ SALES_LISTINGS : lists
  SALE_OPTIONS ||--o{ MAPPING_RULES : maps_to
  SALES_LISTINGS ||--o{ MAPPING_RULES : approved_versions
  SALES_SOURCES ||--o{ ORDERS : receives
  ORDERS ||--|{ ORDER_ITEMS : includes
  ORDER_ITEMS ||--o{ FULFILLMENT_RUNS : fulfills
  FULFILLMENT_RUNS ||--o{ PO_LINES : history
  SUPPLIERS ||--o{ PURCHASE_ORDERS : receives
  PURCHASE_ORDERS ||--|{ PO_LINES : freezes
  ORDER_ITEMS ||--o{ CLAIMS : claimed
  FULFILLMENT_RUNS ||--o{ SHIPMENTS : revisions
  PURCHASE_ORDERS ||--o{ PORTAL_GRANTS : authorizes
  CLAIMS ||--o{ SUPPLIER_REPLIES : receives
  SELLERS ||--o{ JOBS : schedules
  JOBS ||--o{ JOB_ATTEMPTS : executes
  JOB_ATTEMPTS ||--o| JOB_WRITE_PERMITS : authorizes_once
  JOB_ATTEMPTS ||--o{ HUMAN_CHECKS : pauses
  SELLERS ||--o{ RUNNER_DEVICES : registers
  SELLERS ||--o{ AI_TASKS : proposes
  RUNNER_DEVICES ||--o{ RUNNER_COMMANDS : receives
  RUNNER_DEVICES ||--o{ AI_CLAIMS : claims
  AI_TASKS ||--o{ AI_CLAIMS : attempts
  AI_CLAIMS ||--o{ AI_SUBMISSIONS : submits
  PURCHASE_ORDERS |o--o{ SHARE_ATTEMPTS : shares
  CLAIMS |o--o{ SHARE_ATTEMPTS : shares
  SHARE_ATTEMPTS ||--o{ DELIVERY_ATTEMPTS : observes
  SHARE_ATTEMPTS ||--o{ RUNNER_COMMANDS : opens
  USERS ||--o{ DESKTOP_PUSH_SUBSCRIPTIONS : subscribes
  NOTIFICATIONS ||--o{ NOTIFICATION_DELIVERIES : delivers
  DESKTOP_PUSH_SUBSCRIPTIONS |o--o{ NOTIFICATION_DELIVERIES : targets
  SELLERS ||--o{ ORDER_FORMS : publishes
  ORDER_FORMS ||--|{ ORDER_FORM_LINES : selects
  ORDER_FORMS |o--o{ INTAKES : receives
  SELLERS ||--o{ EXCEPTIONS : resolves
  SELLERS ||--o{ NOTIFICATIONS : notifies
```

ERD의 사용자–판매자 1:1은 가입 완료 뒤의 1단계 경계다. 필수 동의 전 사용자는 seller 없이 로그인·동의만 할 수 있다. 사용자·동의·세션·OIDC 거래·가입 전 receipt·카카오 연결/종료 접수/시도/콜백 inbox와 플랫폼 단일 `platform_control`은 user/플랫폼 경계다. 종료 접수의 seller_id는 가입 완료 사용자일 때만 연결한다. 나머지는 SELLERS 소속 FK를 가진다. `share_attempts`의 batch/claim 부모는 XOR이며 두 부모를 동시에 가지지 않는다. 상품주문에 이행 이력을 분리한 것은 교환 재발송과 대체 공급처의 이전 이행 기록을 보존하기 위해서다.

### 3.1 대표·판매 경로·인증·기기

| 테이블 | 주요 저장 열 | 키·불변식·NULL 의미 | 근거 ID |
| --- | --- | --- | --- |
| `users` | id, auth_subject, display_name, current_kakao_connection_id?, signup_completed_at?, kakao_disconnected_at?, withdrawn_at?, disabled_at? | auth_subject는 카카오 OIDC sub 원문 text·NOT NULL·UNIQUE, 대소문자/앞자리 보존. 닉네임은 표시용. 카카오 이메일/전화/사진·비밀번호·AI 로그인 정보 수집 없음. current connection은 같은 user FK, 두 종료 시각은 과거 사실이며 처리 단계/현재 권한을 대신하지 않음 | ACT-01·SCR-11·C-04·M1 |
| `user_consent_events` | id, user_id, sequence, source_signup_receipt_id?, consent_kind, policy_version, action(agree/decline/withdraw), occurred_at, recorded_at | FK users 및 receipt의 같은 user, UNIQUE(user_id,sequence)·UNIQUE(user_id,source_signup_receipt_id,consent_kind) 부분 제약. terms/privacy_processing/feature_news 세 항목의 판·동의/미동의 명시, withdraw는 과거 agree 철회. occurred_at은 서버가 검증·수용한 사건 시각, recorded_at은 DB 삽입 시각(동일 transaction에서는 같은 사건 시각 사용 가능), 클라이언트 시각 비수용. 6.5 참조 | B2·SCR-11·DB-INVARIANT-16 |
| `seller_sessions` | id, user_id, seller_id?, session_kind(signup/owner), token_hash, csrf_secret_hash, issued_at, expires_at, revoked_at?, replaced_at?, replaced_by_session_id?, login_transaction_id?, signup_receipt_id? | token_hash UNIQUE·user FK. signup은 seller_id NULL·가입 미완료/연결 유효, 동의 제출 전용 so_signup+X-Signup-CSRF. owner는 같은 user의 완료 seller FK·필수 동의/연결/종료 차단 검사, so_session+SellerCsrf. login_transaction_id/signup_receipt_id 발급 원인 XOR, 각 source별 결과 session 하나 UNIQUE. 교체/회수 후 일반 권한 없음. 제한된 동일 receipt 재생은 6.5. TTL 신규 수치 없음 | M4·B1·TECH_SPEC §1-7 |
| `sellers` | id, owner_user_id, business_name?, name?, timezone, role=owner, registered_at | owner_user_id UNIQUE·FK, 역할 CHECK owner. business_name은 거래 상대에게 보이는 사업자명이고 NULL은 아직 안 넣음. name은 가입 때 닉네임이 들어간 옛 열이라 화면·상대에게 쓰지 않음(§20). 가입/결제 계약은 별도 | ACT-02·BEH-DEVICE·DB-OWNER·T277-117 |
| `seller_home_visits` | seller_id, last_opened_at, period_start_at?, period_end_at?, sent_day_counts?, shipped_day_counts?, confirmed_at? | PK seller_id. 마지막으로 홈을 연 때와 이번 안내 하나. 기간 NULL은 안내가 생긴 적 없음, 숫자 NULL은 세지 못함. 지난 안내와 연 기록은 쌓지 않음(§28) | BR-026·DEC-048·BEH-AWAY |
| `sales_sources` | id, seller_id, kind(toss/manual), label, retired_at? | API 없는 인스타그램·전화 등의 판매 경로도 여기. intake_method와 분리 | DEC-001·FR-015·DR-015 |
| `channel_connections` | id, sales_source_id, provider=toss, external_account_id, state, credential_ref?, credential_generation, expires_at?, last_success_at?, next_collect_at?, revoked_at? | `(seller_id,provider,external_account_id)` UNIQUE, source UNIQUE. 방식 변경·재인증에도 같은 내부 계정 ID. 비밀 원문 없음 | DR-009·BR-001·011·ADR-0003 §3 |
| `connection_operations` | connection_id, operation_kind, method, execution_location, auto_ack_enabled, enabled, config_version | `(seller_id,connection_id,operation_kind)` UNIQUE. 읽기/쓰기·방식·위치는 독립. 클레임 승인/거부 operation 없음 | BR-001·012·ADR-0003 §3 |
| `credential_secrets` | id(credential_ref), seller_id, connection_id?, supplier_connection_id?, generation, ciphertext, wrapped_dek, kms_key_ref, nonce, algorithm_version, rotated_at?, revoked_at? | 비즈니스 열은 참조만. 암호문은 격리된 이 테이블에 보관하는 인프라 R13 조건부 안. 두 소유 FK 중 정확히 하나. 키/토큰뿐, 비밀번호·쿠키·판매자 AI 키 금지 | BR-011·DEC-004·005·025·DB-SECRET |
| `runner_registrations` | id, seller_id, state, code_hash?, issued_at?, expires_at?, consumed_at?, replacement_confirmed_by? | 판매자당 미사용 등록 코드 하나. 원 코드 비저장·10분·1회용. 새 코드 발급은 이전 미사용 코드 무효화 | TRN-DEV-01~03·ACT-02 |
| `runner_devices` | id, seller_id, state, public_key, key_generation, device_name, os, app_version, min_version_seen, heartbeat_at?, revoked_at?, revoke_requested_at? | 판매자당 미회수 기기 최대 1개 부분 UNIQUE. 꺼짐·업데이트필요도 미회수에 포함. 개인키는 Mac 키체인에만 | BEH-DEVICE·TRN-DEV-02·07~10·BR-011 |

### 3.2 상품·판매 옵션·연결·공급처·스케줄

| 테이블 | 주요 저장 열 | 키·불변식·NULL 의미 | 근거 ID |
| --- | --- | --- | --- |
| `products` | id, name, default_supplier_id?, default_schedule_id?, representative_image_id?, retired_at? | 상품은 최상위 묶음. 공급처가 NULL이면 준비 미완료. 스케줄이 NULL이면 "공급처와 같게"다(§27.2) | DEC-031·BR-017·DR-003·015 |
| `sale_options` | id, product_id, name, supplier_override_id?, schedule_override_id?, retired_at? | 옵션은 상품 하나 소속. NULL override는 상품 기본값 상속, 미상과 구별. 상품의 스케줄도 NULL이면 공급처를 따른다(§27.2) | CORE_VALUE 세 층·DEC-010·DR-003 |
| `skus`, `option_components` | skus(id,code,name,supplier_id?,supplier_item_code?); components(sale_option_id,sku_id,units) | SKU code 판매자별 UNIQUE, `(seller_id,sale_option_id,sku_id)` UNIQUE, units>0. 내 판매 옵션 수량(§16.5)×구성 수량으로 발주. 구성 SKU끼리 공급처가 서로 다르면 준비되지 않음(NULL은 견주지 않고, 서로 같으면 옵션의 공급처와 달라도 됨. DB-INVARIANT-10·§16.2). 서로 갈리면 매칭필요·분할 발주 없음 | DR-003·BR-007 세트 예외·BR-008 R25 보강 |
| `sales_listings` | id, sales_source_id, source_listing_key, external_product_id?, external_option_id?, product_name_raw, option_text_raw, price_krw?, sale_status_raw?, observed_at?, missing_since?, mapping_state, retired_at? | `(seller_id,sales_source_id,source_listing_key)` UNIQUE는 저장행 식별이며 SCR-05 표시줄의 유일성을 보장하지 않음. 외부 옵션 ID는 탐지 보조키. 표시줄의 원문 정확값 대응은 아래 R110 계약을 따름. 직접/SNS의 자체 listing key와 표시줄 키가 같다고 가정하지 않음 | DR-004·015·BR-007·017·R110 |
| `mapping_rules`, `mapping_proposals` | rule(listing_id,sales_source_id,external_product_id,option_text_exact,sale_option_id,quantity_multiplier,revision,approved_by,approved_at,retired_at?); proposal(listing_id,candidate_option_id,input_revision,status,origin,confidence?,rejected_at?) | 활성 규칙 `(seller_id,sales_source_id,external_product_id,option_text_exact)` 부분 UNIQUE·정확 비교. 저장행/표시줄 단일성을 대신하지 않음. 수량 배수>0. 제안 거절 identity 보존, 같은 후보 반복 제안 금지. R110과 현재 저장 모델의 차이는 아래에 명시 | BR-007·TRN-MAP-01~07·DR-004·R110 |
| `option_cost_versions` | id, sale_option_id, amount_krw?, recorded_at, effective_from?, initial_backfill, approved_by, value_state, cost_contract_revision? | value는 amount>=0·비NULL, cleared는 amount=NULL·후속판만. 미입력 0행, 최초 숫자만 한 번 소급. R67 동일 숫자/반복 비움 무변경. 기존 판·참조·최초 UNIQUE 보존, 상세 §14 | TRN-PRD-11·12·BR-018·API6·R67 |
| `suppliers` | id, name, kind(supplier/self/3pl), contact_ref, delivery_channel, send_mode, mode_enabled_at?, confirmed_batch_count, confirmation_due_rule, template_asset_id?, last_room_fingerprint? | 공급처도 seller 소속. 기본 검토 후 전송, 판매자가 자동 전환. 카톡 파일 공유는 방 식별값 NULL(시스템이 모름) | DR-005·DEC-007·011·029·030 |
| `supplier_connections` | id, supplier_id, platform_name, external_account_id, credential_ref?, state, browser_profile_ref? | 비밀번호·쿠키 값 없음. 실행기 프로필의 로컬 참조는 비밀 값 아님. 공급사 플랫폼도 계정별 실행 범위 | BEH-PO·ADR-0003 supplier.upload/tracking·BR-011 |
| `product_schedules`, `schedule_slots`, `schedule_occurrences` | schedule(id,product_id?,supplier_id?,workplace,set_by,timezone,enabled,revision); slot(id,schedule_id,local_time,weekdays,enabled,retired_at?); occurrence(id,kind,schedule_id?,slot_id?,scheduled_at,collect_at,revision) | 일정의 주인은 상품, 공급처, 내 사업장 가운데 하나다(§27.2). 일정 한 개에 하루 여러 시각 slot. `(seller_id,schedule_id,scheduled_at)` UNIQUE. collect_at=scheduled_at−45분, 하루 수집은 둘 다 KST 09:00(§27.4). 옵션 override도 같은 상품 소속. 차수는 공급처+실제 발생 시각으로 묶음. 쉬는 날의 표 `supplier_closed_days`·`supplier_closed_day_targets`와 쓰는 값의 view 둘도 §27.2다 | DEC-010·BR-006·008 |
| `execution_scopes` | id, connection_id?, supplier_connection_id? | 두 소유 FK 중 정확히 하나·각 소유자별 UNIQUE. 같은 계정의 lease·checkpoint·업무 시간/속도 예산을 연결하는 FK 대상 | BR-006·016·ADR-0003 §3 |
| `execution_windows`, `browser_budget_windows` | window(scope_id,start_local,end_local,ends_next_day,timezone,revision,effective_from); budget(scope_id,window_started_at,window_ends_at,page_count,minute_count,hour_count,blocked_until?,signal_count) | start_local<>end_local CHECK, ends_next_day=(end_local<start_local), timezone=Asia/Seoul. 반열림·자정 넘김·넓히기/좁히기 허용. 새 설정은 다음 창부터, 진행 창의 시작/끝 snapshot·사용량 유지. 하루=창 한 번이며 자정/재시작에 초기화 안 함. API는 창 제한 제외 | BR-016 1dfd8ea·C-01·TECH_SPEC §3 |

대표 이미지는 `image_assets`의 썸네일 저장 참조와 원본 주소를 함께 쓴다(8절). 상품이나 옵션을 보관 처리해도 이미 발주한 주문의 연결·구성 snapshot은 바꾸지 않는다. 옵션명·상품명·판매상태 변경 시 규칙을 ID만 보고 자동 승계하지 않고 `mapping_state=재확인필요`로 만든다. 토스 `productItemId`가 유지돼도 P-14 뒤 별도 정책 변경 없이 원문 일치 조건을 완화하지 않는다.

#### SCR-05 표시줄과 저장행의 대응 — T277-75/R110

표시줄은 조회에서 묶은 단위이며 `sales_listings` 저장행 하나와 같지 않을 수 있다. 기획의 판매처는 인증 계정 UUID나 표시 이름이 아니라 해당 판매자의 `sales_source_id`로 대응한다(§3.1). 직접 입력·SNS도 판매 경로이고, 엑셀은 접수 방식이므로 엑셀이라는 이유로 별도 판매처를 만들거나 다른 판매처의 줄을 합치지 않는다.

| 식별 영역 | 한 표시줄을 정하는 저장 열의 정확값 | 제외되는 식별 근거 |
| --- | --- | --- |
| 외부 상품 ID 있음 (`external_product_id IS NOT NULL`) | `(seller_id, sales_source_id, external_product_id, option_text_raw)` | `product_name_raw`는 표시/변경 탐지 원문이며 이 영역의 표시줄 키가 아님. `external_option_id`, `source_listing_key`, 저장행 `id`가 달라도 위 값이 같으면 한 줄 |
| 외부 상품 ID 없음 (`external_product_id IS NULL`: 직접 입력·SNS·엑셀 등의 경로) | `(seller_id, sales_source_id, product_name_raw, option_text_raw)` | 상품명 원문·옵션 원문이 모두 같으면 저장행/`source_listing_key`가 달라도 한 줄. 유사 상품명이나 정규화한 문자열로 묶지 않음 |

두 영역은 구분하여 비교한다. 예컨대 외부 ID `감귤`과 외부 ID 없는 상품명 `감귤`은 같은 옵션이어도 다른 줄이다. 이 구분은 논리적 비교 영역이며 새 저장 열이나 합성 ID를 정의하지 않는다. ID 없음은 NULL을 뜻하며 임의의 빈 문자열·상품명으로 외부 ID를 채우지 않는다.

기획의 상품명 원문은 `sales_listings.product_name_raw text NOT NULL`, 옵션 문자열은 `option_text_raw text NOT NULL`에 대응한다. 원문 정확 비교는 띄어쓰기·대소문자를 포함한 차이를 보존하고 trim·대소문자 변환·유사도 비교로 같게 만들지 않는다. 외부 ID도 원 식별자 그대로 비교하며, 빈 옵션 문자열은 그대로 하나의 정확값이다. 기본 collation이 정확값 동치를 넓히지 않도록 조회 비교 의미를 지켜야 한다. 현재 `source_listing_key` 생성 규약이 이 원문 동치와 같다는 근거는 없으므로 저장 UNIQUE만으로 표시줄 중복 제거를 대체하지 않는다.

한 표시줄을 연결하면 그 키에 속한 대상 저장행 **전부**에 적용해야 한다(상태/대상 집합은 Q03). 대표 저장행 한 개만 연결하고 나머지를 남기는 의미가 아니다. 같은 정확값으로 이후에 들어오는 주문에도 승인 규칙을 자동 적용한다(BR-007). 기존 API `Listing.id`는 계속 `sales_listings.id`인 저장행 UUID이며, 표시줄 키나 그룹 ID로 의미를 바꾸지 않는다. 표시줄 식별·구성행의 API 표현, DTO/경로와 연결 트랜잭션 구현은 API/BE 담당과의 후속 대조 대상이다.

**현 저장 모델의 미충족 사항·별도 후속:** 조회 키의 원문 열은 있지만, `mapping_rules.external_product_id`는 현재 NOT NULL이고 상품명 원문 기반 식별 영역/정확값을 저장하는 계약이 없다. 따라서 외부 ID 없는 줄의 이후 자동 연결이 이미 보장된다고 할 수 없다. 외부 ID가 있는 경우도 `mapping_exact_active`는 같은 정확키의 활성 규칙 하나만 허용하고 각 규칙은 `listing_id` 하나를 참조한다. `order_items`의 `fk_277`은 `(seller_id,mapping_rule_id,listing_id,sale_option_id)`를 그 규칙에 맞추므로 다른 listing의 주문이 같은 규칙을 그대로 참조할 수 없고, listing마다 같은 정확키의 활성 규칙을 복제할 수도 없다. 이는 [현 스키마 고정판](https://github.com/tom783/sellerOrder/blob/1810f1103fc046dedfe3054a8aa3c711717239b8/packages/db/schema.sql)의 열·UNIQUE·FK 정적 대조 결과다. R110의 두 식별 영역에 대한 승인 규칙 저장과 복수 listing 적용/주문 참조를 DB·API/BE가 별도 계약 작업에서 수렴해야 한다. 이번 조회 보강은 이 차이를 해결한 것으로 판정하지 않으며 새 UNIQUE·병합·DDL·migration을 추가하지 않는다.

현재 미충족을 해결할 T277-79의 **저장 제안·검토 대기**는 §17을 따른다. 위 표는 현 물리 기준이며, §17의 parent/child 구분을 실제 schema에 이미 적용한 것으로 읽지 않는다.

### 3.3 주문·이행·발주·송장·클레임

| 테이블 | 주요 저장 열 | 키·불변식·NULL 의미 | 근거 ID |
| --- | --- | --- | --- |
| `orders` | id, sales_source_id, connection_id?, external_order_id, origin, ordered_at, paid_at?, seller_confirmed_at?, payment_confirmed_by?, intake_id? | `(seller_id,sales_source_id,external_order_id)` UNIQUE. 연결 FK는 같은 source 소속. manual은 연결 NULL, 결제 미확인은 paid_at NULL | DR-001·012·BR-013·018 |
| `order_items` | id, order_id, sales_source_id, external_order_item_id, listing_id?, sale_option_id?, mapping_rule_id?, quantity, quantity_unit, name/option_snapshot, external_status_raw, external_order_type, external_observed_at, dispatch_due_at?, gross_line_krw?, discount_line_krw?, price_basis?, cost_version_id?, cancel_confirmed_at?, return_confirmed_at?, dispatch_wait_chosen_at? | `(seller_id,sales_source_id,external_order_item_id)` UNIQUE; 주문 소속 복합 FK. 수집으로 확정된 원 상태만 갱신. `cancel_confirmed_at`은 상품주문 전체의 취소 완료를 처음 확인한 수집의 시각이며 덮지 않는다(§26.2). `dispatch_wait_chosen_at`은 "기다리기"를 고른 때로 한 번만 넣는다(§27.8). `quantity`는 접수된 수 그대로이고 `quantity_unit`(`listing`/`sale_option`)이 무엇을 센 것인지 말한다. 등록할 때 정하고 바꾸지 못한다(§16.5). 미연결 listing/option은 NULL로 드러냄 | DR-001·BR-006·007·018·SCR-02 |
| `order_recipients` | order_item_id, encrypted_name?, encrypted_phone?, phone_kind?, encrypted_address?, encrypted_postcode?, encrypted_memo?, privacy_state, masked_at?, mask_due_at?, restore_reapplied_at? | 상품주문 1:1. 배송 메모 등도 PII 검사. 가림 후 해당 값/복호화 가능한 별도 원본 남기지 않음. 주소 변경은 최신 값·시각만, 장기 PII 이력 금지 | DR-002·BR-009·TRN-ORD-32·33 |
| `fulfillment_runs` | id, order_item_id, kind(primary/replacement), state, supplier_id?, option_snapshot, components_snapshot, mapping_revision?, replacement_claim_id?, prior_run_id?, dispatched_confirmed_at?, stopped_at?, ended_at?, terminal_outcome?, current_shipment_id?, portal_locked_at?, confirmation_wait_until? | 원 판매와 재발송 분리. `confirmation_wait_until`은 기다리기 시작한 때의 다음 발주 시각이고 `발주전송됨`인 동안만 있다(§27.7). `created_at`은 다음 발주를 셀 때 "주문이 온 때"다(§27.3). 같은 상품주문 활성 이행 하나. 교환 claim당 유효 replacement 하나 부분 UNIQUE. source EXCHANGE_REPLACEMENT는 신규 매출 아님. 수취인가림 뒤에도 terminal_outcome에 발송/중단 결과 유지 | BEH-ORDER·BR-008·018·TRN-RET-06·TRN-ORD-32·33 |
| `purchase_orders` | id, supplier_id, scheduled_at, state, channel_snapshot, mode_snapshot, template_revision, frozen_at?, completed_at?, confirmation_due_at?, locked_at?, expires_at?, send_idempotency_key, slot_released, advanced_from_at? | `(seller_id,supplier_id,scheduled_at)` UNIQUE(TRN-PO-41로 비운 차수만 뺀다. 미리 보낸 차수는 확정 전에 예정 시각을 지금으로 바꾼다, §27.5). 예정 차수의 동일 발생은 재생성하지 않음. 수동 지금 발주는 별도 실제 발생 instant·명령키. `mode_snapshot`(§19.27.2)과 `channel_snapshot`이 `self`인지 아닌지는 차수를 만들 때부터 고정하고, supplier_id·scheduled_at·template_revision과 `channel_snapshot`의 나머지 값은 발송 확정(frozen_at) 뒤 고정한다. `channel_snapshot`의 값과 뜻은 §24.2 | DR-006·BR-008·TRN-PO-* |
| `po_lines`, `po_assignments`, `po_exclusions` | line(id,batch_id,fulfillment_id,order_item_id,product/option/sku_snapshot,quantity,mapping_multiplier?,supplier_id,ended_at?); assignment(order_item_id,fulfillment_id,batch_id,line_id); exclusion(batch_id,order_item_id,line_id?,reason,checked_at,override_by?,override_at?). `line_id`는 옛 행에만 비어 있을 수 있다(§16.2) | assignment PK `(seller_id,order_item_id)`로 활성 차수 1개. line의 차수·상품주문·공급처 소속 복합 FK. 이전 발주 종료 뒤에만 새 assignment로 이동. 전송 후 포함 행 불변. `quantity`는 배수를 곱하기 전의 주문 수량이고 `mapping_multiplier`는 확정할 때 DB가 적은 연결 배수다(§16.5) | BR-004·005·008·DR-006 |
| `shipments`, `tracking_reservations` | shipment(id,fulfillment_id,revision,carrier_code,tracking_number_raw,tracking_number_key,validation_result,submitted_by,source,observed_at,superseded_at?); reservation(order_item_id,shipment_id,tracking_number_key) | 잘못된/중복 입력도 검증 기록으로 보관. `submitted_by`는 필수다. 거래 연결 송장(`source='trade_link'`)에서만 비고 제출자는 사건에 남는다(§19.29.2, migration 예정). 유효 reservation은 판매자별 송장번호 UNIQUE; 택배사쌍 검색 색인은 별도. carrier가 달라도 같은 번호면 먼저 멈춤 | BR-010·DEC-016·DR-007 |
| `claims` | id, order_item_id, sales_source_id, connection_id?, external_claim_group_id?, external_claim_key, claim_round, origin, kind, external_status_raw, return_observed_state?, cancel_replacement_run_id?, replacement_cancel_confirmed_at?, external_created_at?, observed_at, cancel_state? / return_state?, deadline_at?, deadline_date_only?, supplier_reply_due_at?, closed_at?, replacement_run_id?, original_item_ref? | `(seller_id,sales_source_id,external_claim_key,order_item_id,kind,claim_round)` UNIQUE. 철회나 거부로 끝난 취소의 번호로 다시 오면 다음 회차의 새 줄이고 이 열들은 만든 뒤 바꿀 수 없다(§29.7). `created_at`은 DB가 정하고 고칠 수 없으며, 기한이 날짜만인지는 `deadline_at`과 함께 쓴다(§30.6). 판매처 클레임 없는 취소는 `order-state-cancel:<원 상품주문ID>` 합성 key와 origin 기록. kind별 상태 열 XOR. 환불은 판매처 원 금액/상태 snapshot만 | DR-008·BR-004·012·TRN-CAN-*·TRN-RET-* |
| `supplier_replies` | id, batch_id?, line_id?, claim_id?, order_item_id, grant_id?, receipt_id, reply_kind, reply_source, actor_user_id?, client_request_uuid, request_digest, occurred_at, recorded_at, result, reason?, shipment_id?, photo_asset_id? | 포털 client_request_uuid는 **HTTP Idempotency-Key와 같은 UUID**. 여러 행 요청은 receipt+대상별 fact를 남기며 `(seller_id,grant_id,client_request_uuid,reply_kind,line_id 또는 claim+item)` 업무 UNIQUE. 요청 전체 중복은 receipts의 actor+operation+UUID로 보장(6.1). 대표 수동 입력은 owner actor·receipt로 구분. 이미 출고면 송장 필수, 검수 이상이면 사진 필수 | EVT-005·C-05·TRN-CAN-05·08·26·TRN-RET-03·19 |
| `delivery_attempts` | id, batch_id?/claim_id?, share_attempt_id?, channel, provider_app_ref?, provider_event_id?, room_fingerprint?, confirmation_kind, confirmed_by?, confirmed_at?, file_downloaded_at?, failure_code? | share FK는 같은 batch/claim 소속. 서버 확인/웹훅/판매자 표시 구별. 카카오 이벤트는 앱+provider_event_id 부분 UNIQUE로 중복 접수 억제, 지난 시도 콜백은 감사만. 카톡 파일 “보냈어요”를 웹훅/방 확인으로 과장하지 않음. file_downloaded_at은 쓰지 않는다: 직접 전달의 파일 판·받은 기록과 전달함 열(handoff_file_id, mark_event_id)은 §23.2(계약만) | TRN-PO-17~29·DEC-023·029·030·C-04 |
| `portal_grants` | id, supplier_id, batch_id?, claim_id?, order_item_id?, purpose(order/return), token_hash, verified_phone_ref, verified_at?, locked_at?, expires_at?, revoked_at? | 원 토큰 비저장. 발주 grant는 차수, 회수 grant는 한 claim+item·수취인 없음. 발주 링크 재개 없음. 회수용은 종결+7일 | BR-009·DEC-024·BEH-PO r7 |

발송처리 시작부터 해당 상품주문 `portal_locked_at`을 세워 공급사가 그 행을 수정할 수 없게 한다. 나머지 미완료 행은 수정 가능하다. 차수 마지막 행이 끝난 시각에 링크 전체 잠금과 +7일 만료 시계를 시작한다. 차수 상태만으로 부분 잠금을 대신하지 않는다.

### 3.4 접수·AI·예외·실행·알림

| 테이블 | 주요 저장 열 | 키·불변식·NULL 의미 | 근거 ID |
| --- | --- | --- | --- |
| `intakes`, `intake_lines`, `intake_batches` | intake(id,sales_source_id,order_form_id?,submission_receipt_id?,intake_method,state,received_at,seller_confirmed_at?,payment_confirmed_at?,payment_due_at?,discard_reason?,encrypted_original_text?,original_asset_id?,registered_order_id?); line(id,intake_id,batch_id?,source_row_number?,row_number,sale_option_id?,quantity?,encrypted_recipient?,field_errors,field_confidence); batch(id,file_hash,form_version,original_asset_id) | source는 판매 경로, method는 direct/excel/form/paste. form 접수는 form+receipt 소속 FK·submission_receipt_id 부분 UNIQUE, 공개 제출로 seller_confirmed/payment_confirmed 설정 금지. `(seller_id,intake_id,row_number)` UNIQUE. 같은 파일 digest·행 결과 재사용, 등록 order는 intake당 하나. 외부번호가 있으면 source+주문번호+줄번호 업무키 유지. 확인·결제 둘 다 있어야 주문 생성. PII는 등록 주문 가림/폐기 정책 연결 | BR-013·DR-012·TRN-INT-*·C-04 |
| `ai_tasks` | id, intake_id?/listing_id?, kind,kind_version,state,redacted_input?,input_revision,candidate_snapshot,output_schema_version,current_claim_id?,claimed_runner_id?,claim_attempt_id?,claim_generation,claim_expires_at?,claim_device_key_generation?,claim_recovery_epoch?,validated_proposal?,confidence?,provider?,cli_version?,template_version?,rejection_code?,proposal_arrived_at?,expires_at,applied_by?,applied_at? | current claim의 nullable 필드 묶음은 모두 NULL 또는 모두 유효(claim_generation counter 제외). 기기/시도/세대/만료는 ai_claims의 같은 task를 복합 FK로 참조, 원자 변경. 후보 snapshot은 승인된 상품/옵션 ID·가린 표시값과 입력 판만. 대기=생성+7일, 제안도착=도착+7일. 인수는 업무 상태를 바꾸지 않음. 제안만, 서버 프롬프트·AI 비밀 없음 | DR-013·014·BR-015·C-03·TRN-AI-* |
| `ai_claims` | id(lease_id), task_id, runner_device_id, attempt_id, generation, device_key_generation, recovery_epoch, local_run_id, trigger, input_revision, claimed_at, expires_at, lease_token_hash, ended_at?, end_reason? | `(seller_id,task_id,generation)`·attempt_id UNIQUE, 유효 인수는 task의 current_claim 한 개. localRunId와 seller_button/local_schedule/local_ai_tool은 인수 요청의 귀속 근거이며 서버 예약 아님. 토큰 원문 비저장. 만료는 task 만료 이하, 정확 TTL은 API 수렴·P3 실측. 6.4 참조 | TECH_SPEC §2-1·C-03·AILease |
| `ai_submissions` | id,task_id,claim_id,runner_device_id,client_submission_id,request_digest,validation_result,rejection_code?,provider,cli_version,model,template_version,recorded_at | client_submission_id=submitAIResult의 Idempotency-Key, `(seller_id,task_id,client_submission_id)` UNIQUE·claim/task/기기 복합 FK. 거절 output 원문 비저장. 최초 유효 제안 하나는 task CAS로 확정. 스키마 실패 1회 재호출은 같은 유효 인수 안에서 별도 제출 UUID, 실패 후 새 서버 자동 실행 없음 | ADR-0004 §5·C-03·TRN-AI-02·07 |
| `exceptions`, `exception_targets` | exception(id,kind,cause_domain,cause_id,state,category,due_at?,urgent_at?,immediate_action,assignee_id?,snoozed_until?,resolved_at?,validation_result?); targets(exception_id,order_item_id?/connection_id?/runner_id?) | 열린 원인 `(seller_id,kind,cause_domain,cause_id)` 부분 UNIQUE. cause는 등록된 typed FK 중 하나. 영향 수는 targets에서 계산한다. `dispatch_after_due`는 발주서의 지금 주문에서(§27.8), `dispatch_time_missing`은 기다리는 주문에서(§27.14) 센다. 종료 사건 재발은 새 이력 | DR-011·BR-014·BEH-EXC |
| `jobs`, `job_targets` | job(id,kind,read_write,method,execution_location,state,connection_id?/supplier_connection_id?,runner_id?,scheduled_at,available_at,deadline_at?,not_after?,recovery_epoch?,idempotency_key,policy_revision,lease_owner?,lease_generation,lease_expires_at?,attempt_count,confirmed_absent_retry_count,procedure_version?,finished_at?); targets(job_id,order_item_id?/batch_id?/claim_id?,target_revision,result,observed_at?) | UNIQUE(seller_id,kind,idempotency_key). 예약은 필요한 deadline만, not_after/recovery_epoch는 현재 유효 인수 transaction의 snapshot(인수 전 NULL). 과거값은 attempt/permit에 고정, 갱신으로 상한 확대 금지. 현재 confirmation_until은 permit에서 투영. R28 조회/임대 표현 분리(6.2·11.2.1) | DR-010·C-02·R28 |
| `job_attempts`, `job_attempt_events`, `account_leases` | attempt(id,job_id,sequence,lease_id,runner_device_id?,lease_generation,device_key_generation?,recovery_epoch,not_after,started_at); attempt_event(id,attempt_id,event_kind,progress_sequence?,request_digest?,occurred_at,result_code?,masked_evidence_asset_id?); lease(id,connection_id?/supplier_connection_id?,job_id,generation,recovery_epoch,lease_token_hash?,expires_at,external_write_uncertain) | attempt UNIQUE(seller_id,job_id,sequence), 발급 recovery_epoch bigint>0·not_after 필수. account/attempt/job 현재 인수 세대 일치. progress_sequence>=1, attempt+sequence 부분 UNIQUE·같은 digest만 재생, 새 sequence는 마지막 수용값보다 커야 함(갭은 업무 완료 근거 아님). 계정 XOR/UNIQUE·기기 슬롯 하나. 원 token 비저장 | DR-010·M3·R28·JobProgress |
| `collection_checkpoints` | scope_id,operation_kind,last_complete_until?,page_cursor?,window_from?,window_to?,last_success_at?,last_observed_at? | `(seller_id,scope_id,operation_kind)` UNIQUE. 주문/클레임/상품 cursor 독립. 성공한 범위만 이동. 열린 주문 재조회는 별도 대상 유지 | BR-006·TOSS_AND_PRODUCT_SYNC §1 |
| `command_receipts` | id,seller_id,actor_type,actor_id,operation_kind,idempotency_key,request_digest,status,response_ref?,received_at,completed_at?,expires_at? | `(seller_id,actor_type,actor_id,operation_kind,idempotency_key)` UNIQUE, 둘 다 NOT NULL. actor_type은 owner/portal_grant/runner_device/public_form. operation_kind=operationId. actor 존재·tenant·대상 범위는 typed 검사(6.1). 동일 key 다른 digest 거부, PII 응답 본문 복제 금지 | C-05·BR-003·013·DB-TX |
| `state_events`, `outbox_events` | event(id,domain,connection_id?/job_id?/fulfillment_id?/batch_id?/claim_id?/exception_id?/intake_id?/listing_id?/ai_task_id?/device_id?/registration_id?/sale_option_id?,transition_id,from_state,to_state,actor_type,actor_id?,reason_code?,switch_snapshot?,occurred_at,recorded_at,policy_revision,correlation_id); outbox(id,event_id,topic,payload_version,payload_redacted,published_at?,attempts) | domain에 맞는 대상 FK 정확히 하나 CHECK+복합 FK. `switch_snapshot`은 TRN-ORD-46·47에만 있는 옮긴 기록이다(§27.6.1). event_id/topic UNIQUE로 동일 발행 의도 억제. 정책/현재값과 동일 transaction. outbox 발행·소비는 at-least-once | FR-012·DR-010·EVT-001~009·DB-TX |
| `notifications`, `notification_deliveries` | notification(id,event_id,recipient_user_id,kind,product_id?,order_item_id?,exception_id?,created_at,read_at?); delivery(notification_id,channel,subscription_id?,runner_device_id?,client_event_id,delivered_at?,failure_code?). 발송 시도 열과 알림의 `trade_link_id?`는 §21.7(migration 예정) | 알림 UNIQUE(seller_id,event_id,recipient_user_id,kind). 전달은 notification+채널+대상+client_event_id UNIQUE, 구독/기기 소유자도 일치. 새 발송 행의 channel은 `web_push` 하나이고(현재 CHECK 없음), SSE는 화면 동기화라 발송 행을 만들지 않는다. 화면과 푸시는 같은 notification ID를 쓴다. delivered_at은 푸시 서비스 접수 시각이며 기기 표시가 아니다. occurredAt는 원 state_events.occurred_at, created_at는 저장 시각. 읽음·해결·전달 분리 | DEC-017·C-04·EVT-007·008 |
| `image_assets`, `file_assets`, `asset_order_items` | image(id,thumbnail_object_key?,original_url,source_listing_id?,fetched_at?,content_hash?,status); file(id,purpose,object_key?,local_temp_ref?,contains_pii,created_at,delete_due_at?,deleted_at?,content_hash,inspection_state,verified_media_type?,verified_byte_size?,checked_at?,inspection_error_catalog_ref?); 거절 오류는 file_inspection_errors(position,code,path); membership(asset_id,order_item_id) | 썸네일·사진·양식·발주서·증거의 객체 참조만. 검사를 마친 객체만 업무 참조에 연결. 앱은 등록·완료 함수로만 쓴다(§25). 실제 형식·바이트 크기와 검사 상태 보관. 원본 주소 인증 query는 제거. 자산 안의 주문 목록으로 정리 기한 계산 | DR-002·003·010·BR-009·DEC-029·DB-IMAGE·R26 |

### 3.5 복구·쓰기 허가·로컬 명령·공유·사람 확인·공개 입구

아래는 DTO 복제가 아니라 실행/권한/접수 사실의 저장 모델이다. tenant 행에는 DB-KEY의 복합 FK를 적용하고, 다른 tenant·다른 scope·다른 시도를 연결하지 못하게 한다.

| 테이블 | 주요 저장 열 | 키·관계·수명주기·조회 근거 | 근거 ID |
| --- | --- | --- | --- |
| `platform_control` | singleton_key=platform, recovery_epoch bigint, recovery_state, applied_ledger_revision, updated_at | 플랫폼 한 행 PK/CHECK, recovery_epoch>0. DB 밖 제어 원장의 단조 증가 정수 snapshot, 복구된 옛 행만으로 개방 금지. 최대 bigint에서 증가가 필요하면 차단·운영 판단, 순환/재사용 금지. 일반 tenant 역할 접근 없음 | M3·R28·6.2 |
| `job_write_permits` | id(permitId), job_id, attempt_id, lease_id, lease_generation, runner_device_id?, device_key_generation?, recovery_epoch bigint, receipt_id, guard_revision, shipment_revision?, pre_observation_refs, write_started_at, expires_at, not_after, confirmation_until | UNIQUE(seller_id,attempt_id)·receipt_id UNIQUE. attempt/lease/job/기기/epoch의 같은 발급값 참조. not_after는 attempt의 고정 상한. 한 행 CHECK로 write_started_at < expires_at <= not_after 및 confirmation_until=not_after+5분(현재 기술 기준), 타 행 snapshot 일치는 복합 FK/전이 함수. 허가 재생은 외부 재송신 승인 아님 | C-02·M3·R28·선택 개선 |
| `runner_commands` | id, runner_device_id, device_key_generation, recovery_epoch bigint, kind, scope_id?, job_id?, share_attempt_id?, human_check_id?, issued_receipt_id?, issuance_key, state, issued_at, not_after, received_at?, completed_at?, result_code?, retired_at?, retire_reason?, effect_uncertain | kind/state는 기존 4종/pending·received·completed·failed 유지. UNIQUE(seller_id,issuance_key)는 세대 독립 stable identity. 공유는 share_attempt당 활성 한 개 부분 UNIQUE(seller_id,share_attempt_id) WHERE kind가 공유 2종 AND state IN(pending,received) AND retired_at IS NULL. 원 기기/세대/epoch UNIQUE도 조회 보조로 유지. 만료 자체는 index를 해제하지 않음(6.3) | M2·M3·C-02 |
| `human_checks` | id, job_id, attempt_id, lease_id, runner_device_id, scope_id, lease_generation, device_key_generation, recovery_epoch, gate, state, expires_at, evidence_asset_id?, requested_at, resume_requested_at?, rechecked_at?, resolved_at?, failure_code? | gate=captcha/authentication/login/unexpected_screen, state=waiting/resume_requested/rechecking/resolved/failed. 같은 attempt+gate의 미종료 한 개 부분 UNIQUE. job/attempt/lease/기기/scope 소속 FK, 가린 file만. 웹 resume는 요청이며 같은 유효 세션 재검증 뒤에만 resolved+Job 실행중. impact는 업무 대상/예외에서 파생 | BR-002·C-04·TRN-JOB-12~14 |
| `share_attempts` | id, batch_id?, claim_id?, kind, created_by_user_id, issued_receipt_id, message_template_version, message_args_redacted, file_asset_id?, portal_grant_id?, expires_at, superseded_at?, closed_at? | batch/claim XOR·같은 공급처/tenant, kind=kakao_link/kakao_excel/claim_message. 대상+kind별 미종료·미대체 시도 하나 부분 UNIQUE, 새 시도는 이전을 supersede. callbackArgs.share_attempt=id, runnerCommandId는 역관계 조회. URL/원 토큰·수취인 문구를 보관하지 않고 현재 권한으로 조립. 기존 파일/링크 만료보다 늦은 권한 부여 불가 | BR-003·009·DEC-023·029·030·C-04 |
| `desktop_push_subscriptions` | id, seller_id, user_id, endpoint_hash, encrypted_endpoint, encrypted_p256dh, encrypted_auth, device_type=pc, consented_at, updated_at, revoked_at?, provider_invalidated_at?. VAPID 공개키·암호화 키 참조·서버 종료 이유는 §21.2(migration 예정) | 현재 UNIQUE(seller_id,user_id,endpoint_hash), §21.2에서 유효한 endpoint를 전체에서 하나로 제한하는 부분 UNIQUE(endpoint_hash)로 바꿀 예정. user=대표 owner FK. 로그인한 대표의 동의 후 등록, endpoint는 HTTPS/허용 서비스 검증 후 저장. 비밀 열은 전달 역할만 읽고 로그/일반 DTO 노출 금지. 자기 구독 삭제·권한 철회·공급자 무효 응답은 전달 중지+민감 구독값 제거. 알림/업무 원본은 유지 | DEC-017·register/removeDesktopSubscription·C-04 |
| `order_forms`, `order_form_lines` | form(id,created_by_user_id,title,token_hash,expires_at?,revoked_at?); line(form_id,listing_id,sale_option_id,position) | token_hash UNIQUE, `(seller_id,form_id,listing_id)` UNIQUE·상품/옵션/listing 같은 소속 FK. seller가 선택한 판매 목록만, product는 option에서 JOIN. publicUrl은 최초 capability 발급 응답이며 원 토큰/URL 비저장. 제목·선택 목록 조회는 인증된 seller, 공개 조회는 유효 capability+선택 목록만 | FR-015·BR-013·C-04 |

공개 form의 NULL 만료는 미정 정책을 표현하며 임의 기본 TTL을 두지 않는다. 공개 제출은 `intakes.order_form_id/submission_receipt_id`로 연결하고 submissionId는 intake ID를 공개용 접수 ID로 투영한다. 링크 폐기/만료는 새 조회·제출 차단이며 이미 접수한 주문 삭제가 아니다(9절).

#### T277-35/R69 공개 선택 원본 저장 후속

고정 입력은 [PR39 병합판](https://github.com/tom783/sellerOrder/pull/39)(기존 SQL 8개), API draft.4 공개 선택 절과 바이트가 같은 현재 공개 계약이다. [승인 조건](../db/evidence/T277-35-r69-approved.md)·[입력/checksum](../db/evidence/T277-35-inputs.json)·[검증 기록](../db/T277-35-public-selection-verification.md)·[실행/BE 인계](../db/T277-35-public-selection-handoff.md)를 함께 소비한다. 9번째 `20261214103000_public_order_selection.sql`은 개방 전에만 적용한다. 기존 form 접수 또는 이 operation receipt가 있으면 출처를 추정하지 않고55000으로 DDL 전체를 중단한다. 기존 선택 행은 원 값을 보존하고 새 snapshot 네 값은NULL로 남긴다.

| 저장 사실 | 물리 보장·경계 |
| --- | --- |
| 선택 생성 당시 원본 | `order_form_lines.selected_mapping_rule_id/selected_mapping_revision/selected_quantity_multiplier/selected_product_id`를 DB가 발급한다. seller 포함 mapping/product FK는 ID의 소속만 고정하며 현재 매핑 retirement/새 판 생성·옵션의 상품 이동을 막지 않는다. 선택 ID/seller/form/listing/option 및 네 snapshot은 UPDATE 불변이다. 기존 매핑 승인 판 자체의 불변 guard도 유지한다. |
| 접수의 구매 선택 | `intake_lines.order_form_id/source_form_line_id`와 `(seller,intake,form)→intakes`, `(seller,form,source_form_line,option)→order_form_lines` 복합 FK. `(seller,intake,source_form_line)` UNIQUE로 같은 제출의 동일 선택 중복을 막는다. 같은 옵션의 다른 listing은 다른 선택 ID로 함께 저장한다. |
| 서버 표시가 | `intake_lines.form_display_price_krw`는 제출 때 해당 listing의 서버 표시가와 NULL-safe 대조한 불변 snapshot이다. NULL은 미상,0은 실제0이다. 수량을 곱해 실구매액/입금으로 만들지 않는다. G09-G의 일반 행별 실구매액/source 정책·저장은 별도다. |
| 최초 원자 접수 | `command_receipts/intakes/intake_lines.submission_transaction_id`는 DB가 발급하는 xid8다. deferred guard가 같은 xid·public_form/form/submitPublicOrderForm·성공 receipt의 intake 결과 참조·최소1행·최초 확인필요와 판매자/입금 확인 모두NULL을 검사한다. 기존 접수됨 INSERT→TRN-INT-01/같은 transaction 사건→확인필요 전이를 보존한다. processing receipt만 commit하거나 행·완료가 빠지면 실패한다. |
| 원본 수명 | 접수/form/선택/option/receipt 참조와 최초 표시가는 불변이며 참조 FK는 RESTRICT다. 공개 접수/행/receipt의 원본 DELETE는55000으로 실제 파기 후속을 요구한다. PII 가림 및 이후 대표 확인/입금은 기존 전이/보관 guard 아래 가능하며 원 선택을 바꾸지 않는다. T277-27/29·전체파기55000·실제 전체 파기 전 재가입 차단을 유지한다. |

DB 행 guard는 새 행 INSERT 시 현재 활성 mapping의 **ID·revision·quantity_multiplier·product ID 전부**와 선택 snapshot을 비교하고 listing/option/product retirement 및 서버 표시가를 검사한다. snapshot NULL인 옛 선택도 거부한다. 이 저장 오류와 현재 선택 변경은 BE가 기존409 `ORDER_FORM_SELECTION_CHANGED`로 투영하며 새 HTTP 오류를 만들지 않는다. form에서 얻은 seller 문맥만 사용하고 공개 actor에 G11 user/로그인 문맥·`so_auth_lock_user`를 요구하지 않는다.

이 비교 자체가 동시 writer와의 직렬화를 대신하지 않는다. BE는 동일 제출 transaction에서 현재 capability/form 만료·회수, 현재 선택·매핑/상품/옵션 소속·판매 가능성·서버 표시가를 재검사한다. 영향 root 집합을 구해 기존 G09 순서(상품→옵션→listing, 같은 순위는UUID 정렬)로 잠그고 집합/현재값을 다시 읽어 변경 시 전체 rollback한다. raw 판매 상태 해석·capability 인증·재생 권한·복호화·HTTP는 BE 인수다. 접수 당시 값은 재생 시 최신값으로 바꾸지 않는다. DB 시험의 잠금 재현은 실제 BE transaction 인수 완료가 아니다.

로그인한 `users.id`는 owner actor의 ID이며, `sellers.owner_user_id`가 해당 업무 tenant로 연결한다. `auth_subject`는 인증 제공자의 식별자라 actor_id·seller_id·external_account_id·카카오 공유 방 ID로 쓰지 않는다. 세션의 principalId는 users.id다. 필수 동의 전 제한 세션은 동의/로그아웃에만 쓰며 seller 업무 접근을 주지 않는다. 연결 끊기/탈퇴는 가입 완료의 과거 사실을 지우는 대신 현재 접근을 차단하고 세션·기기 회수와 연결한다(6.5). 닉네임·동의 이력의 별도 보존 기간은 정하지 않는다.

### 3.6 가입 전 인증·멱등 접수·계정 종료

이 절의 user 소유 모델에는 seller_id를 억지로 채우지 않는다. `command_receipts.seller_id NOT NULL`과 기존 tenant FK/RLS는 유지하고, 권한 역할도 user 인증 경로와 tenant 업무 경로로 나눈다. user 소유 부모에는 UNIQUE(user_id,id), sellers에는 UNIQUE(owner_user_id,id)를 두고 단일 DB의 user/connection/session/receipt 소속을 복합 FK로 검사하며 현재 동의/연결/단계 조건은 잠금·전이 함수/CAS로 검사한다.

| 테이블 | 주요 저장 열 | 키·관계·상태·수명 경계 | 근거 |
| --- | --- | --- | --- |
| `signup_command_receipts` | id, user_id, operation_kind=submitSignupConsents, idempotency_key uuid, request_digest, source_signup_session_id, terms_version, terms_accepted, privacy_policy_version, privacy_policy_accepted, product_updates_notice_version, product_updates_accepted, state, http_status?, result_code?, result_seller_id?, result_session_id?, received_at, completed_at? | UNIQUE(user_id,operation_kind,idempotency_key), 같은 user의 session/seller/result 소속 복합 FK. state=processing/succeeded/rejected. 선택 항목 생략은 false로 정규화해 digest/세 판·값 보관. 쿠키·CSRF·원 요청/응답 PII 저장 없음. seller 생성 후에도 namespace 불변. 미완료 접수 TTL 삭제 금지 | B1·B2·6.5 |
| `oidc_login_transactions` | id, provider_app_ref, state_hash, nonce_hash, login_cookie_hash, issued_at, expires_at, consumed_at?, state(pending/exchanging/completed/failed), verified_user_id?, result_session_id?, failure_code? | state_hash UNIQUE·거래 쿠키 hash와 한 거래 귀속, nonce hash도 거래별 고정. DB 시각 만료 전 pending→exchanging CAS+consumed_at 1회, 같은/동시 callback 재소비 거부. user/session은 검증 성공 뒤 같은 소속으로 연결. 원 state/nonce/code/ID token·카카오 자격 비저장. TTL 새 수치 없음 | M4·completeKakaoLogin |
| `kakao_connections` | id, user_id, provider_app_ref, generation bigint, state(linked/unlink_pending/unlinked), linked_at, unlink_confirmed_at? | UNIQUE(user_id,provider_app_ref,generation), generation>0·단조 증가, 같은 user/app의 linked 또는 unlink_pending 한 개 부분 UNIQUE. user.current_kakao_connection_id는 같은 user의 현재 판을 참조. sub는 users.auth_subject에서 JOIN하며 provider_app_ref와 함께 검증. 단순 로그인마다 연결 판을 올리지 않고 실제 새 연결이 확인된 경우에만 새 판. 재연결 허용 정책 자체는 미확정 | M1·M4 |
| `account_closure_requests` | id, user_id, kakao_connection_id, connection_generation, seller_id?, source(owner/webhook), reason?, state(accepted/running/retry_wait/completed), device_revoke_state(not_required/pending/draining/completed), provider_unlink_state(pending/uncertain/confirmed), ledger_apply_state(pending/applied), owner_receipt_id?, requested_at, device_revoked_at?, provider_confirmed_at?, ledger_entry_ref?, applied_ledger_revision?, completed_at?, attempt_sequence, next_retry_at?, last_error_code? | UNIQUE(user_id,kakao_connection_id)로 같은 연결의 웹 요청/콜백/재시도를 한 처리에 합침. 연결 판·user·seller 소속 FK. owner는 기존 tenant receipt 참조·reason 필수(kakaoDisconnect/withdrawal), webhook은 inbox의 referrer_type을 원인으로 참조하고 없는 owner reason을 지어내지 않음. actor/원 요청 사유는 감사에 남김. 완료는 세 하위 단계와 현재 차단/원장 근거를 모두 검사하는 함수/CAS(6.6) | M1·AccountClosureReceipt |
| `account_closure_attempts` | id, closure_request_id, sequence, stage, started_at, finished_at?, outcome(running/succeeded/failed/uncertain), provider_result_code?, external_confirmed_at?, ledger_entry_ref?, ledger_revision?, error_code?, retry_at? | UNIQUE(closure_request_id,sequence). 외부 요청·확인 조회·기기 drain·원장 적용의 실패/응답 불명/재처리 근거를 추가 이력으로 보관. 같은 현재 sequence만 request 단계 갱신, 늦은 attempt 응답 거부. 외부 호출 중 DB 잠금 유지 금지, 원 토큰/응답 전문 비저장 | M1·BR-003·6.6 |
| `kakao_unlink_inbox` | id, provider_app_ref, user_id, observed_connection_id?, observed_generation, referrer_type, first_received_at, last_received_at, duplicate_count, assignment_state(assigned/ambiguous/ignored), assigned_connection_id?, closure_request_id?, processed_at?, last_error_code?, next_retry_at? | UNIQUE(provider_app_ref,user_id,observed_generation,referrer_type). observed_generation=0은 연결 판 없음, 그 외는 조회 시점 판이며 공급자 사건 판이라고 주장하지 않음. user_id는 API의 user_id(sub)를 조회한 내부 users.id. user/연결/closure 같은 소속 FK, 유효 referrer_type만. notice에는 **provider event ID가 없음**; 이것은 우리 수신 중복 억제 key다. group_user_token·알 수 없는 payload는 저장 안 함 | M1·KakaoUnlinkNotice |

user 경계의 조회/쓰기는 검증된 인증 결과로 설정한 user context 또는 제한된 worker 역할만 허용하고, 클라이언트 user_id를 신뢰하지 않는다. 가입 receipt/세션의 다른 user 접근은 금지하며, 신원 확정 전 OIDC 거래는 해당 state+거래 쿠키의 hash 귀속으로만 조회한다.

user_consent_events의 종류 대응은 API terms→terms, privacyPolicy→privacy_processing, productUpdates→feature_news다. 실제 요청 필드는 11.2.1에서 세 판/값 모두 열거한다. 인증 경로에서 기록하는 동의의 occurred_at은 서버가 검증·수용한 사건 시각이며 recorded_at은 그 사실을 DB에 넣은 시각이다. 동의 요청은 같은 transaction에서 기록하므로 둘을 같은 서버 사건 시각으로 설정해도 되며, 기록 시각을 따로 채울 때는 `recorded_at>=occurred_at`를 보장한다. 브라우저가 준 시각·서버 transaction 시작 시각을 사용자 동의의 증거로 바꾸지 않는다.

## 4. 주요 불변식과 금액·기한 계산

draft.6의 보존 추가 저장 요구(아래 DB-INVARIANT-19~21)는 **후속 migration의 논리 계약**이다. §3의 기존 최소 열이 이미 이 기능을 구현한다는 뜻이 아니다.

| ID | 저장 불변식·산식 | 강제 지점·소비자 | 근거 ID |
| --- | --- | --- | --- |
| DB-INVARIANT-01 | 원 주문/상품주문 key와 연결 ID는 방식 전환에도 유지. 계정 A·B의 동일 번호는 별개 | 업무 UNIQUE+source 소속 FK. API 수집·수동 접수 모두 적용 | BR-006·ADR-0003 §3 |
| DB-INVARIANT-02 | 상품주문 활성 차수 0..1, 이미 보낸 목록 불변 | po_assignments PK·차수 freeze 제약. 대체 발주 전에 기존 assignment 해제+종료 기록. 앱은 DELETE 권한이 없어 §23.3의 함수로 해제(계약만) | BR-008·DR-006 |
| DB-INVARIANT-03 | 열린 클레임/취소 원 상태면 자동 발주·송장 쓰기 불가, 모르는 외부 상태도 자동 진행 중지 | BE가 대상 행 잠금 후 상태/최신 관측을 검사하고 업무 상태·작업 생성 원자 확정. DB 전이 함수에서 자동/수동 구분·근거 기록 | BR-004·005·SCR-02 |
| DB-INVARIANT-04 | 재조회 실패 기본 다음 차수. 오늘 기한 건은 재조회·위험 확인 후 전송·다음 차수 중 판매자 선택 | po_exclusions.reason=`재조회 실패`(§16.3.1), override actor/time. 취소가 확인된 건을 이 예외로 우회하는 허용은 없음 | BR-005 r7 보강 |
| DB-INVARIANT-05 | 같은 송장번호가 다른 상품주문이면 정지. 판매자 간에는 조회·노출·유일성 공유 금지 | 원 입력은 shipments, 승인 가능 값은 tracking_reservations UNIQUE(seller,tracking_number_key). carrier+number 비유일 검색 인덱스 추가 | BR-010·DEC-016 |
| DB-INVARIANT-06 | 교환 claim 하나당 재발송 하나. 외부 replacement가 먼저면 그것을 사용. 자체 발주 뒤 외부 건 도착은 자동 재발주 금지 | replacement_claim_id 부분 UNIQUE+원 claim 잠금. 자체 발주 전 교체는 종료/재연결을 한 transaction. 부모 연결이 없으면 추측 병합 금지 | BR-008 r7·BR-018 |
| DB-INVARIANT-07 | 판매 금액=결제 확인 원 주문의 line 가격−line 할인. 취소/반품 확인 건은 원 결제일 기간에서 제외, replacement 제외 | 조회식이며 일별 장부를 새로 만들지 않음. 미상 금액·미연결·수집 지연 건수/시각 함께 반환 | BR-018·DR-015 |
| DB-INVARIANT-08 | 같은 판매 부분집합의 차액=판매 금액−유효 수치 공급가×수량. 최초 숫자는 과거 전체에 한 번, 후속 값/비움은 [서버 시각,다음 경계) | §14의 value/cleared·결제 resolver·옵션 CAS. 0원은 유효, 미입력/비움은 모름·제외 건수. 과거 판·핀 덮기 금지, 같은 숫자/반복 비움은 판·시각 유지 | BR-018·TRN-PRD-11·API6·R67 |
| DB-INVARIANT-09 | 최근30일=[한국 날짜 29일 전00시, 내일00시). 직접/SNS paid_at=결제 확인 표시 시각 | UTC로 변환해 경계 저장/조회. 토스 paid_at은 외부 결제 시각 | BR-018 r7 |
| DB-INVARIANT-10 | 준비 N=판매 중 상품 수(직접/SNS 포함, 판정은 §22.5), M=그중 판매 중 옵션의 SKU·공급처·발주 시각과 필수일 때의 공급처 품목명이 모두 있는 상품 수(식은 §22.6, 발주 시각의 뜻은 §27.3). 세트의 구성SKU 공급처는 서로 같아야 함(옵션의 공급처와 달라도 서로 같으면 됨, §16.2) | 파생 조회. 대량 수정은 옵션 줄별 원자 저장·독립 성공, 한 줄의 세 칸은 같이 저장. 세트 공급처가 갈리면 매칭필요·“공급처를 하나로 정하기” | SCR-05 r7 보강·BR-008·R25 |
| DB-INVARIANT-11 | 예외 category는 원인 도메인으로 판정. 취소 유래 공급사 무응답은 클레임, 발주 확인 무응답은 송장 | cause_domain+kind로 category 결정, 같은 문구를 category key로 쓰지 않음 | BEH-EXC r7 |
| DB-INVARIANT-12 | 발주 urgent_at=스케줄−30분, 발송=한국 발송기한 당일15시, 클레임=기한−4시간. 즉시 취소 무응답은 발송 기준 | due_at과 urgent_at 별개. TRN-ORD-31은 immediate_action=true, due_at NULL·처음부터 긴급 | DEC-017·TRN-CAN-06·BEH-EXC r7 |
| DB-INVARIANT-13 | 클레임 “지금 확인”은 상품주문 한 건·1분 1회. 정기 클레임 확인15분, 발주 수집45분 전 | 계정 lease 외 대상별 last_requested_at/CAS로 중복 접수 제한. 조회 실패를 성공 checkpoint로 기록하지 않음 | BEH-CANCEL·SCR-04·BR-006 r7 |
| DB-INVARIANT-14 | 업무 시간 시작=끝은 저장 거부, 0/24시간 해석 금지. end<start만 익일 종료, 넓히기/좁히기 허용 | execution_windows CHECK·저장 함수, API updateScheduleSettings는 **422 BUSINESS_WINDOW_START_EQUALS_END**. 창 밖 예정 작업은 저장을 막지 않는 BUSINESS_WINDOW_OUTSIDE_SCHEDULE 경고. 진행 창 예산 유지 | BR-016·C-01·API draft.3 |
| DB-INVARIANT-15 | 옛 recovery_epoch·기기 키 세대·임대/인수 세대·만료 명령/허가/결과는 현재 업무에 반영 불가 | platform_control 대조+부모 소속 FK+현재 상태/세대/DB 시각 CAS를 함께 사용. 복구 원장과 DB 미동기 시 차단. 외부 효과 취소 보장은 아님 | C-02·03·DB-TX-03·6.2~6.4 |
| DB-INVARIANT-16 | 가입 완료는 terms/privacy_processing 각각의 검증한 현재 판 최신 action=agree일 때만. decline/withdraw는 불충족, feature_news 미동의는 비차단 | user 잠금→세 판/값·현재 활성 판 검사→세 동의 사건+seller 생성/완료+signup→owner 세션 교체+user 기준 receipt 결과를 원자 commit. 필수 false는 사건/422 receipt만 저장·가입 미완료. 타 행 guard는 전이 함수/지연 제약 트리거(P3), CHECK 하나로 보장하지 않음 | B1·B2·M4·6.5 |

| DB-INVARIANT-17 | 같은 user의 가입 동의 요청은 seller 생성 뒤에도 동일 user/operation/UUID receipt로 조회. 같은 논리 공유 issuance는 세대 교체/복구로 복제 불가 | signup_command_receipts 업무 UNIQUE·현재 인증/동의/완료 상태 재검사; runner_commands stable UNIQUE와 share 활성 partial UNIQUE. TTL/세대 변화가 멱등 범위를 초기화하지 않음 | B1·M2 |
| DB-INVARIANT-18 | 계정 종료 접수와 기기회수/외부 연결해제/DB 밖 원장 적용 완료를 분리. 현재 연결 판 불명확한 콜백은 새 판에 자동 반영 금지 | account_closure_requests의 단계/attempt/inbox·동일 연결 UNIQUE·완료 guard, 가입 미완료는 seller/기기 없음 정상. 서버 202/200은 완료 보증 아님 | M1·6.6 |
| DB-INVARIANT-19 | 확인필요·미확인 초안은 불변 생성 시각+7일에 TRN-INT-10으로 폐기. 폐기된 직접/SNS 접수는 폐기 기준+30일에 PII 제거, 확인/결제/주문 생성 불가 | 상태/version·기준 사건·정책판·기한의 원자 확정, 확인과 자동 폐기의 단일 승자. §9.1~9.3 | BR-009·DEC-035·SCN-INT-10 |
| DB-INVARIANT-20 | 가린 비민감 주문/접수 사실·금액·단계 기록은 가림 기준+5년, 확정된 탈퇴 효력 기준이 있으면 그+30일과 비교해 먼저 도래한 기한에 파기 | PII·기록·판매자 범위의 서로 다른 기한, 참조 자식/불변 이력도 제한된 경로로 정리. 탈퇴 기준 식별은 GAP-11, 임의 CASCADE/무기한 감사 예외 금지 | BR-009·DEC-035·§10.4 |
| DB-INVARIANT-21 | 복구/재실행은 원래 기한·기획판을 유지하며 현재 시각까지 도래한 가림/파기를 재적용. 백업 잔존은 각 원래 기한+7일 이내 | DB 밖 원장·객체 실제 정리와 새 백업/PITR의 잔존 여부까지 확인 전 개방 금지. 삭제 표시만으로 성공 처리 불가 | BR-009·DEC-035·§9.4 |

토스 API의 실제 시간 필터 의미·단가/합계·원 교환 주문 참조값은 PoC 미확인이다. `price_basis`가 확인되지 않으면 line 가격을 추측 계산하지 않고 금액 NULL+사유로 둔다. 판매 상태/가격의 마지막 관측 시각을 값과 함께 노출한다.

## 5. 부록 A 전이 → 저장 칼럼 대조

아래 전이 표의 역사 기준은 PR #4 병합 기획 r7의 **187개 전이**다(draft.5의186개+TRN-INT-10). 이후 draft.7의 JOB20/21·EXC12는 §12.4~5, draft.8의 ORD34는 아래 추가행/§12.7에 대조한다. 화면 상태인 BEH-PRODUCT는 업무 status를 만들지 않고 선택 맥락으로 다룬다. 전이의 사건·조건·부작용은 원장 그대로이며, 각 표의 `저장 열/부수 저장`이 DB 계약이다. 전이 ID마다 `state_events.transition_id`를 기록한다. 화면 이동/거부 입력처럼 저장이 없는 전이는 예외를 명시한다.

상태가 같은 전이(TRN-AI-02·07 등)도 자기 전이로 허용하되 제출 결과/오류 metadata만 남긴다. 전이 함수는 from_state와 version을 함께 검사한다. 화면 상태를 제외한 API 일반 역할의 직접 상태 UPDATE를 제한하고, P3에서 함수/제약 트리거·음성 시험을 구현한다. 여러 축이 동시에 바뀌는 사건은 하나의 transaction에 포함한다.

### 5.1 BEH-CONNECT

허용 상태: 미연결 · 확인중 · 연결됨 · 만료임박 · 재인증필요 · 연결실패 · 해제됨. 근거: planning `BEH-CONNECT`.

| 전이 ID·근거 | 저장 열 | 허용 from → to | 사건·전제(원장) | 부수 저장·DB guard |
| --- | --- | --- | --- | --- |
| TRN-CON-01 | channel_connections.state | 미연결 → 확인중 | 연결 정보 제출(판매처, 작업별 연동 방식, 필요한 인증 수단). BR-001 판매처×작업별로 사용 가능한 방식만 선택 가능(브라우저 방식은 지원 OS의 로컬 실행기 등록 필요), BR-011 자격증명 보관 원칙 안내에 동의 | 2절 CAS/허용전이·tenant + credential_generation/expires_at·실패 code·last_success_at(비밀 원문 없음) |
| TRN-CON-02 | channel_connections.state | 확인중 → 연결됨 | 시험 호출 성공. 선택한 작업(수집·발주확인·송장·클레임)에 필요한 권한이 모두 확인됨 | 2절 CAS/허용전이·tenant + credential_generation/expires_at·실패 code·last_success_at(비밀 원문 없음) |
| TRN-CON-03 | channel_connections.state | 확인중 → 연결실패 | 시험 호출 실패. 인증 오류·권한 부족·IP 미등록·다른 연동업체 지정 중 하나 | 2절 CAS/허용전이·tenant + 실패 credential 영구 저장 금지·오류 code만 |
| TRN-CON-04 | channel_connections.state | 연결실패 → 확인중 | 정보 수정 후 다시 시도. 수정된 값이 있음 | 2절 CAS/허용전이·tenant + credential_generation/expires_at·실패 code·last_success_at(비밀 원문 없음) |
| TRN-CON-05 | channel_connections.state | 연결됨 → 만료임박 | 자격 만료 14일 전 도래. 만료일을 아는 연결만(예: 주기적 재발급이 필요한 API 키) | 2절 CAS/허용전이·tenant + credential_generation/expires_at·실패 code·last_success_at(비밀 원문 없음) |
| TRN-CON-06 | channel_connections.state | 만료임박 → 연결됨 | 새 키·토큰으로 갱신, 시험 호출 성공. 시험 호출 성공 | 2절 CAS/허용전이·tenant + credential_generation 교체·새 expires_at·만료 예외 해소 |
| TRN-CON-07 | channel_connections.state | 만료임박 → 재인증필요 | 만료일 도래. 갱신되지 않음 | 2절 CAS/허용전이·tenant + credential_generation/expires_at·실패 code·last_success_at(비밀 원문 없음) |
| TRN-CON-08 | channel_connections.state | 연결됨 → 재인증필요 | 인증 오류 감지(토큰 폐기·비밀번호 변경·세션 만료·솔루션 해지), 또는 브라우저 방식 예약 60분 전 사전 점검에서 로그인 풀림 확인. 같은 인증 오류가 연속 확인됨(일시 오류와 구분). 브라우저 방식의 로그인 화면은 한 번 확인되면 바로 인정 | 2절 CAS/허용전이·tenant + credential_generation/expires_at·실패 code·last_success_at(비밀 원문 없음) |
| TRN-CON-09 | channel_connections.state | 재인증필요 → 확인중 | 재인증(재로그인·새 키 입력). 판매자 본인 인증 완료 | 2절 CAS/허용전이·tenant + credential_generation/expires_at·실패 code·last_success_at(비밀 원문 없음) |
| TRN-CON-10 | channel_connections.state | 연결됨 → 해제됨 | 연결 해제. 진행 중인 쓰기 작업이 없음(있으면 끝난 뒤 해제) | 2절 CAS/허용전이·tenant + 진행 쓰기/확인 조회 종료 확인·credential 회수·예약 취소 |
| TRN-CON-11 | channel_connections.state | 재인증필요 → 해제됨 | 연결 해제. 진행 중인 쓰기 작업이 없음 | 2절 CAS/허용전이·tenant + credential 회수·대기 쓰기 취소/미처리 목록, 기록 보존 |

부작용의 원문은 [SERVICE_SPEC 부록 A](../SERVICE_SPEC.md)와 원장 해당 전이 ID다. 3·4·6절의 관계/불변식과 같은 transaction으로 반영한다.

### 5.2 BEH-JOB

허용 상태: 예약됨 · 에이전트대기 · 실행중 · 재시도대기 · 사람확인대기 · 결과확인필요 · 성공 · 부분성공 · 실패 · 건너뜀. 근거: planning `BEH-JOB`.

| 전이 ID·근거 | 저장 열 | 허용 from → to | 사건·전제(원장) | 부수 저장·DB guard |
| --- | --- | --- | --- | --- |
| TRN-JOB-01 | jobs.state | 예약됨 → 실행중 | 상품 스케줄 시각 직전의 수집 예약 도래, 판매자 “지금 수집”, 또는 판매자가 켠 선택 주기. BR-006 연결 상태가 연결됨·만료임박이고 같은 판매처 계정에 실행 중인 작업이 없음 | 2절 CAS/허용전이·tenant + job_targets 결과·job_attempts·lease_generation·기한/재시도 시각 |
| TRN-JOB-02 | jobs.state | 예약됨 → 건너뜀 | 실행 조건 불충족. BR-006 연결이 재인증필요·해제됨이거나 같은 계정 작업 실행 중(읽기 작업만 건너뜀) | 2절 CAS/허용전이·tenant + checkpoint 미전진 |
| TRN-JOB-03 | jobs.state | 예약됨 → 에이전트대기 | [1단계에서 쓰지 않음, DEC-045] 로컬 실행 방식인데 로컬 실행기 오프라인. BR-001 해당 작업의 방식이 로컬 브라우저 실행 | 2절 CAS/허용전이·tenant + job_targets 결과·job_attempts·lease_generation·기한/재시도 시각 |
| TRN-JOB-04 | jobs.state | 에이전트대기 → 실행중 | [1단계에서 쓰지 않음, DEC-045] 실행기 온라인 복귀. 대기 중 기한을 넘지 않음 | 2절 CAS/허용전이·tenant + job_targets 결과·job_attempts·lease_generation·기한/재시도 시각 |
| TRN-JOB-05 | jobs.state | 에이전트대기 → 건너뜀 | [1단계에서 쓰지 않음, DEC-045] 읽기 작업의 다음 예약 시각 도래. BR-006 읽기 작업만 | 2절 CAS/허용전이·tenant + checkpoint 미전진·다음 읽기 window 확장 |
| TRN-JOB-06 | jobs.state | 에이전트대기 → 실패 | [1단계에서 쓰지 않음, DEC-045] 쓰기 작업의 처리 기한 도달. BR-014 발송 기한·발주 마감·클레임 처리 기한 중 가장 이른 것 | 2절 CAS/허용전이·tenant + job_targets 결과·job_attempts·lease_generation·기한/재시도 시각 |
| TRN-JOB-07 | jobs.state | 실행중 → 성공 | 모든 단계 성공. BR-003 쓰기 작업은 판매처 재조회로 반영이 확인됨 | 2절 CAS/허용전이·tenant + 쓰기 target별 verification 관측·확인된 범위 checkpoint만 전진 |
| TRN-JOB-08 | jobs.state | 실행중 → 부분성공 | 일부 대상만 성공. 실패 대상이 식별됨(예: 주문은 수집·클레임 조회는 실패, 10건 중 2건 반영 실패) | 2절 CAS/허용전이·tenant + job_targets별 성공/실패·operation별 checkpoint 분리 |
| TRN-JOB-09 | jobs.state | 실행중 → 재시도대기 | 일시 오류(시간 초과·요청 한도). BR-003 쓰기 작업은 요청이 판매처에 도달하지 않았음이 확실한 경우만 | 2절 CAS/허용전이·tenant + job_targets 결과·job_attempts·lease_generation·기한/재시도 시각 |
| TRN-JOB-10 | jobs.state | 재시도대기 → 실행중 | 재시도 시각 도래. 재시도 한도 안 | 2절 CAS/허용전이·tenant + job_targets 결과·job_attempts·lease_generation·기한/재시도 시각 |
| TRN-JOB-11 | jobs.state | 재시도대기 → 실패 | 재시도 한도 초과. 한도 초과 | 2절 CAS/허용전이·tenant + job_targets 결과·job_attempts·lease_generation·기한/재시도 시각 |
| TRN-JOB-12 | jobs.state | 실행중 → 사람확인대기 | [1단계에서 쓰지 않음, DEC-045] 캡챠·2단계 인증·예상과 다른 화면 감지. BR-002 자동으로 풀거나 우회하지 않음 | 2절 CAS/허용전이·tenant + human_checks 현재 attempt/lease/기기/epoch·만료·가린 evidence + Job 대기/알림 outbox 원자 |
| TRN-JOB-13 | jobs.state | 사람확인대기 → 실행중 | [1단계에서 쓰지 않음, DEC-045] 본인이 직접 해결 후 “계속”. BR-002 판매자 본인이 전용 브라우저 창에서 로그인·캡챠·인증을 직접 해결 | 2절 CAS/허용전이·tenant + 웹 resume_requested만으로 재개 금지·human_checks 동일 세션 재검증 성공/유효 임대 뒤 resolved와 원자 반영 |
| TRN-JOB-14 | jobs.state | 사람확인대기 → 실패 | [1단계에서 쓰지 않음, DEC-045] 대기 시간 초과. 판매자 미응답(기본값은 DEC-010) | 2절 CAS/허용전이·tenant + human_checks 실패/만료·Job 실패/수동 경로, 미확인 쓰기 계정 격리 유지 |
| TRN-JOB-15 | jobs.state | 실행중 → 결과확인필요 | 쓰기 요청 후 응답 없음·모호. BR-003 쓰기 작업 | 2절 CAS/허용전이·tenant + external_write_uncertain=true·확인용 읽기 Job/outbox |
| TRN-JOB-16 | jobs.state | 결과확인필요 → 성공 | 재조회 결과 이미 반영됨. BR-003 판매처 상태가 요청한 결과와 일치 | 2절 CAS/허용전이·tenant + 확인 관측·uncertain 해소, 재쓰기 없음 |
| TRN-JOB-17 | jobs.state | 결과확인필요 → 실행중 | 재조회 결과 미반영 확인. BR-003 미반영이 확실하고 이 작업의 재실행이 처음 | 2절 CAS/허용전이·tenant + 미반영 관측·confirmed_absent_retry_count 증가<=1, 같은 업무 key |
| TRN-JOB-18 | jobs.state | 결과확인필요 → 실패 | 재조회 불가 또는 여전히 모호. BR-003 | 2절 CAS/허용전이·tenant + job_targets 결과·job_attempts·lease_generation·기한/재시도 시각 |
| TRN-JOB-19 | jobs.state | 실행중 → 재시도대기 | 판매처가 요청 한도·차단 신호(요청 제한 응답·차단 화면)를 보냄. BR-016 즉시 중단하고 이 계정의 간격을 늘려 재시도한다. 쓰기 작업은 BR-003 재조회를 먼저 한다 | 2절 CAS/허용전이·tenant + browser_budget_windows 간격/blocked_until·차단 신호, 쓰기면 재조회 우선 |

부작용의 원문은 [SERVICE_SPEC 부록 A](../SERVICE_SPEC.md)와 원장 해당 전이 ID다. 3·4·6절의 관계/불변식과 같은 transaction으로 반영한다.

### 5.3 BEH-ORDER

허용 상태: 신규 · 매칭필요 · 발주대기 · 발주보류 · 발주전송됨 · 공급사확인 · 공급사불가 · 출고중지요청 · 출고중지됨 · 송장수령 · 송장오류 · 송장반영중 · 반영확인필요 · 발송처리완료 · 이행중단 · 수취인가림. 근거: planning `BEH-ORDER`.

| 전이 ID·근거 | 저장 열 | 허용 from → to | 사건·전제(원장) | 부수 저장·DB guard |
| --- | --- | --- | --- | --- |
| TRN-ORD-01 | fulfillment_runs.state | 신규 → 발주대기 | 수집 직후 매칭·클레임 확인. BR-007 매칭 규칙 있음 AND BR-004 열린 클레임 없음 | 2절 CAS/허용전이·tenant + order_items 원 상태·관측 시각, 현재 연결/차수/송장 참조 |
| TRN-ORD-02 | fulfillment_runs.state | 신규 → 매칭필요 | 매칭 규칙 없음(새 상품·옵션명 변경). BR-007 판매처 상품 ID와 옵션 문자열이 일치하는 규칙 없음 | 2절 CAS/허용전이·tenant + order_items 원 상태·관측 시각, 현재 연결/차수/송장 참조 |
| TRN-ORD-03 | fulfillment_runs.state | 매칭필요 → 발주대기 | 상품 연결에서 내 상품(SKU)·수량·공급처 지정. BR-007 지정 완료 AND BR-004 열린 클레임 없음(취소가 열려 있으면 TRN-ORD-48. 판매처가 새로 만든 교환 재발송 주문의 반품·교환은 뺌). 반품·교환이 들어온 원 주문은 클레임이 끝난 뒤에도 발주대기로 가지 않음 | 2절 CAS/허용전이·tenant + 매칭 규칙 승인 판 snapshot·활성 assignment 추가 + 연결·공급처·열린 클레임 검사(§34.3) |
| TRN-ORD-04 | fulfillment_runs.state | 신규 → 발주보류 | 수집 시점에 클레임이 이미 있음. BR-004 열린 클레임 있음 AND BR-007 매칭 규칙 있음(없으면 TRN-ORD-02로 매칭필요). 이미 발송됐으면 TRN-ORD-49(§36) | 2절 CAS/허용전이·tenant + order_items 원 상태·관측 시각, 현재 연결/차수/송장 참조 + 연결 검사(§34.3) |
| TRN-ORD-05 | fulfillment_runs.state | 발주대기 → 발주보류 | 클레임 감지(정기 수집 또는 전송 직전 재확인). BR-004 열린 클레임 있음, BR-005 전송 직전 재확인 결과 포함. 재발송 건은 자기 교환 클레임이 열려 있는 것만으로는 보류하지 않고 그 교환이 "클레임 확인 필요"일 때 보류(§19.29.7) | 2절 CAS/허용전이·tenant + po_exclusions 사유·미전송 assignment 해제 |
| TRN-ORD-06 | fulfillment_runs.state | 발주보류 → 발주대기 | 클레임 종료(고객 철회·거부 확정). BR-004 열린 클레임 없음. 반품·교환이 들어온 원 주문은 받지 않는다(§34.3). 재발송 건은 그 교환의 "클레임 확인 필요"가 교환 승인으로 돌아와 닫힌 때만(§19.29.7) | 2절 CAS/허용전이·tenant + order_items 원 상태·관측 시각, 현재 연결/차수/송장 참조 |
| TRN-ORD-07 | fulfillment_runs.state | 발주보류 → 이행중단 | 판매처에서 취소 완료 확인. 판매처 상태가 취소 완료 | 2절 CAS/허용전이·tenant + order_items 원 상태·관측 시각, 현재 연결/차수/송장 참조 |
| TRN-ORD-08 | fulfillment_runs.state | 발주대기 → 발주전송됨 | 발주 차수 전달됨(BEH-PO). BR-005 전송 직전 재확인 통과, BR-008 이번 차수 포함 | 2절 CAS/허용전이·tenant + **자체 출고 차수 금지(§24.4)**·차수 freeze·전달 증거가 확정된 포함 행만 |
| TRN-ORD-09 | fulfillment_runs.state | 발주전송됨 → 공급사확인 | 포털에서 발주 확인(또는 판매자가 “공급사 확인 받음” 표시). 확인 주체와 시각 기록 | 2절 CAS/허용전이·tenant + order_items 원 상태·관측 시각, 현재 연결/차수/송장 참조 |
| TRN-ORD-10 | fulfillment_runs.state | 발주전송됨 → 송장수령 | 확인 없이 송장 회신(포털 입력·회신 파일·메일). 상품주문과 송장 연결 성공 | 2절 CAS/허용전이·tenant + order_items 원 상태·관측 시각, 현재 연결/차수/송장 참조 |
| TRN-ORD-11 | fulfillment_runs.state | 공급사확인 → 송장수령 | 송장 입력. 상품주문과 송장 연결 성공 | 2절 CAS/허용전이·tenant + order_items 원 상태·관측 시각, 현재 연결/차수/송장 참조 |
| TRN-ORD-12 | fulfillment_runs.state | 발주전송됨 → 출고중지요청 | 클레임 감지. BR-004 열린 클레임 있음 | 2절 CAS/허용전이·tenant + order_items 원 상태·관측 시각, 현재 연결/차수/송장 참조 |
| TRN-ORD-13 | fulfillment_runs.state | 공급사확인 → 출고중지요청 | 클레임 감지. BR-004 열린 클레임 있음 | 2절 CAS/허용전이·tenant + order_items 원 상태·관측 시각, 현재 연결/차수/송장 참조 |
| TRN-ORD-14 | fulfillment_runs.state | 출고중지요청 → 출고중지됨 | 출고 중지 확인. 공급사가 “출고 안 함” 회신 | 2절 CAS/허용전이·tenant + order_items 원 상태·관측 시각, 현재 연결/차수/송장 참조 |
| TRN-ORD-15 | fulfillment_runs.state | 출고중지요청 → 송장수령 | 이미 출고 — 송장 회신. BR-004 송장을 받아도 자동 반영하지 않음 | 2절 CAS/허용전이·tenant + 송장 입력 보존하되 claim guard로 자동 반영 차단 |
| TRN-ORD-16 | fulfillment_runs.state | 발주전송됨 → 공급사불가 | 품절·출고 불가 회신(사유). 사유 입력 필수 | 2절 CAS/허용전이·tenant + order_items 원 상태·관측 시각, 현재 연결/차수/송장 참조 |
| TRN-ORD-17 | fulfillment_runs.state | 공급사확인 → 공급사불가 | 확인 뒤 품절 회신(사유). 사유 입력 필수 | 2절 CAS/허용전이·tenant + order_items 원 상태·관측 시각, 현재 연결/차수/송장 참조 |
| TRN-ORD-18 | fulfillment_runs.state | 공급사불가 → 발주대기 | 대체 공급처 지정. BR-008 대체 공급처의 다음 차수로 이월 | 2절 CAS/허용전이·tenant + 원 po_line 종료·assignment 교체를 원자 수행·열린 취소와 품절로 답한 공급처 거부(§29.1, §29.4) |
| TRN-ORD-19 | fulfillment_runs.state | 공급사불가 → 이행중단 | 판매자가 판매처에서 품절 판매취소를 처리한 것을 조회로 확인. BR-012 sellerOrder는 판매취소를 쓰지 않고 판매처 값을 조회로만 확인 | 2절 CAS/허용전이·tenant + order_items 원 상태·관측 시각, 현재 연결/차수/송장 참조·취소와 함께 끝나면 TRN-CAN-09·40과 같은 transaction(§29.3) |
| TRN-ORD-20 | fulfillment_runs.state | 송장수령 → 송장반영중 | 자동 반영 시작. BR-010 송장 검증 통과 AND BR-004 열린 클레임 없음 AND 판매처 상태가 취소 완료가 아님(BR-005 송장 반영 직전 재조회 결과). 우리가 만든 교환 재발송 이행이 아님(TRN-ORD-45로 끝남, §19.29.1) | 2절 CAS/허용전이·tenant + 검증/최신 관측·portal_locked_at·송장 write Job/outbox |
| TRN-ORD-21 | fulfillment_runs.state | 송장수령 → 송장반영중 | 열린 클레임이 있는 건에서 판매자가 판매처에서 거부 처리한 뒤 “지금 확인”을 누름. BR-004 즉시 조회로 클레임이 거부·종결로 확인됨(확인되지 않으면 보류 유지). BR-012 sellerOrder는 거부를 쓰지 않음 | 2절 CAS/허용전이·tenant + 판매처에서 거부/종결한 조회 증거·portal_locked_at·송장 Job |
| TRN-ORD-22 | fulfillment_runs.state | 송장수령 → 송장오류 | 송장 검증 실패. BR-010 형식·택배사 불일치·다른 상품주문과 중복(합포장은 1단계에서 지원하지 않음, DEC-016) | 2절 CAS/허용전이·tenant + shipment.validation_result·중복 대상, reservation 충돌이면 반영 Job 없음 |
| TRN-ORD-23 | fulfillment_runs.state | 송장오류 → 송장수령 | 송장 수정 입력(또는 판매자 수정). 새 값 입력 | 2절 CAS/허용전이·tenant + 새 shipment revision·예약 교체/재검증 |
| TRN-ORD-24 | fulfillment_runs.state | 송장반영중 → 발송처리완료 | 판매처 재조회로 발송 상태 확인. BR-003 | 2절 CAS/허용전이·tenant + dispatched_confirmed_at·mask_due_at·차수 종료 집계 |
| TRN-ORD-25 | fulfillment_runs.state | 송장반영중 → 반영확인필요 | 쓰기 결과 불명·실패. BR-003 BEH-JOB 결과확인필요 후 실패 | 2절 CAS/허용전이·tenant + order_items 원 상태·관측 시각, 현재 연결/차수/송장 참조 |
| TRN-ORD-26 | fulfillment_runs.state | 반영확인필요 → 송장반영중 | 판매처 화면 확인 뒤 “다시 반영”. 판매처에 미반영 확인 | 2절 CAS/허용전이·tenant + 새 write 업무 key가 아닌 같은 효과 확인/attempt 원칙, BR-003 재실행 한도 |
| TRN-ORD-27 | fulfillment_runs.state | 반영확인필요 → 발송처리완료 | 재조회 또는 판매자 확인으로 이미 반영됨 확인. BR-003 판매처 상태가 발송 | 2절 CAS/허용전이·tenant + 원 상태=발송 증거·확인 시각·중복 쓰기 없음 |
| TRN-ORD-28 | fulfillment_runs.state | 출고중지됨 → 이행중단 | 판매처에서 취소 완료 확인. 판매처 상태=취소 완료 | 2절 CAS/허용전이·tenant + order_items 원 상태·관측 시각, 현재 연결/차수/송장 참조 |
| TRN-ORD-29 | fulfillment_runs.state | 출고중지됨 → 발주전송됨 | 고객이 취소 요청 철회하거나 판매처의 거부가 확정됨. BR-004 열린 클레임 없음 | 2절 CAS/허용전이·tenant + **자체 출고 차수 금지(§24.4)**·같은 po_line/assignment 유지·출고 재개 전달 사건, 새 발주 금지 |
| TRN-ORD-30 | fulfillment_runs.state | 출고중지요청 → 발주전송됨 | 공급사 회신 전 고객이 취소 요청 철회 또는 판매처의 거부 확정. BR-004 열린 클레임 없음 | 2절 CAS/허용전이·tenant + **자체 출고 차수 금지(§24.4)**·같은 po_line 유지·출고 중지 요청 철회 전달 사건 |
| TRN-ORD-31 | fulfillment_runs.state | 송장수령 → 이행중단 | 판매처에서 이미 취소 완료된 상품주문의 송장 수령. 판매처 상태=취소 완료(판매처 직접·자동 취소 뒤 출고된 경우) | 2절 CAS/허용전이·tenant + loss_risk 사유·immediate_action 긴급 예외, shipment.write 없음·`출고됨`인 취소 필요(§29.3) |
| TRN-ORD-32 | fulfillment_runs.state | 발송처리완료 → 수취인가림 | 발송처리 뒤 가림 기간 경과(30일, DEC-024 확정). BR-009 열린 클레임이 없음. 열린 클레임이 있으면 종결 뒤 같은 기간 경과 후 | 2절 CAS/허용전이·tenant + order_recipients PII 제거·masked_at·자산 정리. 직전 이행 상태는 비민감 이력 보존 |
| TRN-ORD-33 | fulfillment_runs.state | 이행중단 → 수취인가림 | 이행중단 뒤 가림 기간 경과(30일, DEC-024 확정). BR-009 열린 클레임이 없음 | 2절 CAS/허용전이·tenant + order_recipients PII 제거·masked_at·자산 정리 |
| TRN-ORD-34 | fulfillment_runs.state | 매칭필요 → 이행중단 | 시스템: 상품 연결 전 판매처 취소 완료 확인(고객 즉시 취소, 또는 판매자가 판매처에서 승인한 취소). 판매처 상태=취소 완료 AND 발주 전송 전 | §12.8·TRN-CAN-01 또는 TRN-CAN-09와 동일 transaction/원 시각·현재 유효 run, 같은 seller/item의 어느 run에도 전송/전달/발송 이력 없음(자체 출고 목록에 오른 이력 포함, §24.5). 매칭필요 잔여0의 EXC04/07/11/12 자동 해소 실행은 BE |
| TRN-ORD-35 | fulfillment_runs.state | 발주대기 → 매칭필요 | 판매자의 상품 연결 해제(TRN-MAP-07), 또는 시스템이 새 차수에서 연결 배수 미상을 확인함(R478·SCN-MAP-11, §16.5.1). BR-007 아직 보내지 않은 주문 | 2절 CAS/허용전이·tenant + `supplier_id`를 비움·남은 줄과 배정 0건·보내는 중이거나 파일을 받은 차수에서 빼는 것 금지(§27.6.1). 판매자가 풀어 확정 전 차수에서 빠지면 제외 사유 "매칭 필요"(§34.3) |
| TRN-ORD-36 | fulfillment_runs.state | 발주보류 → 매칭필요 | 판매자의 상품 연결 해제(TRN-MAP-07·09). 보류 중인 주문. 클레임이 끝나도 다시 연결하기 전에는 발주대기로 가지 않음 | 위와 같음 |
| TRN-ORD-37 | fulfillment_runs.state | 발주대기 → 공급사확인 | 자체 출고 차수가 출고할 목록이 됨(TRN-PO-30). BR-005 재확인 통과, BR-008 이번 차수 포함 | 2절 CAS/허용전이·tenant + 지금 배정된 차수가 출고할 목록이 된(TRN-PO-30) `self`이고 확정할 때 남은 줄(§24.4). 줄이 지금도 끝나지 않음 |
| TRN-ORD-38 | fulfillment_runs.state | 출고중지요청 → 공급사확인 | 자체 출고 주문에서 판매자가 답하기 전에 고객이 취소 요청 철회 또는 판매처의 거부 확정. BR-004 열린 클레임 없음 | 2절 CAS/허용전이·tenant + 지금 배정된 차수가 출고할 목록이 된(TRN-PO-30) `self`이고 확정할 때 남은 줄(§24.4) |
| TRN-ORD-39 | fulfillment_runs.state | 출고중지됨 → 공급사확인 | 자체 출고 주문에서 “아직 안 보냈어요” 뒤 고객이 취소 요청 철회 또는 판매처의 거부 확정. BR-004 열린 클레임 없음 | 2절 CAS/허용전이·tenant + 지금 배정된 차수가 출고할 목록이 된(TRN-PO-30) `self`이고 확정할 때 남은 줄(§24.4) |
| TRN-ORD-43 | fulfillment_runs.state | 반영확인필요 → 이행중단 | 판매처에서 취소 완료를 확인. 송장이 판매처에 반영되지 않음 | TRN-ORD-31과 같음. 클레임은 TRN-CAN-42(§29.3) |
| TRN-ORD-44 | fulfillment_runs.state | 송장오류 → 이행중단 | 판매처에서 취소 완료를 확인 | 위와 같음 |
| TRN-ORD-46 | fulfillment_runs.state | 발주대기 → 발주대기 | 상품의 공급처를 바꾸거나 상품을 다른 상품·옵션에 연결함(TRN-MAP-08). BR-025 아직 보내지 않은 주문 | 2절 CAS/허용전이·tenant + `owner`·까닭 둘·옮긴 기록(`switch_snapshot`)과 이행의 실제 변경이 같음·§27.6.1의 검사 |
| TRN-ORD-47 | fulfillment_runs.state | 발주보류 → 발주보류 | 위와 같음. 보류는 그대로 | 위와 같음 |
| TRN-ORD-48 | fulfillment_runs.state | 매칭필요 → 발주보류 | 취소가 열려 있는 주문의 상품을 연결함. BR-007 지정 완료 AND BR-004 열린 취소 있음 | 2절 CAS/허용전이·tenant + `owner`·연결과 공급처·열린 취소(§34.3) |

부작용의 원문은 [SERVICE_SPEC 부록 A](../SERVICE_SPEC.md)와 원장 해당 전이 ID다. 3·4·6절의 관계/불변식과 같은 transaction으로 반영한다.

### 5.4 BEH-PO

허용 상태: 차수열림 · 전송전확인 · 검토대기 · 전송중 · 사람확인대기 · 전달실패 · 전달됨 · 무응답 · 확인완료 · 취소됨 · 판매자발송대기 · 방확인대기 · 링크잠김 · 링크만료. 근거: planning `BEH-PO`.

| 전이 ID·근거 | 저장 열 | 허용 from → to | 사건·전제(원장) | 부수 저장·DB guard |
| --- | --- | --- | --- | --- |
| TRN-PO-01 | purchase_orders.state | 차수열림 → 전송전확인 | 공급처 마감 시각 도래 또는 판매자 “지금 발주”. BR-008 이번 차수에 발주대기 상품주문 1건 이상 | 2절 CAS/허용전이·tenant + po_lines/assignments/exclusions와 delivery_attempts. 예정 날짜가 뒤면 지금 시각의 발주로 바꿔 보낸다(§27.5, 계약만) |
| TRN-PO-02 | purchase_orders.state | 전송전확인 → 검토대기 | 재확인 완료, 공급처 전송 모드=검토 후 전송. BR-005 재조회 완료 AND BR-008 전송 모드 AND 자체 출고가 아님(§24.4) | 2절 CAS/허용전이·tenant + po_lines/assignments/exclusions와 delivery_attempts |
| TRN-PO-03 | purchase_orders.state | 전송전확인 → 전송중 | 재확인 완료, 공급처 전송 모드=자동. BR-005 재조회 완료 AND BR-008 전송 모드 AND 자체 출고가 아님(§24.4) | 2절 CAS/허용전이·tenant + po_lines/assignments/exclusions와 delivery_attempts. `frozen_at` 필수(§24.11) |
| TRN-PO-04 | purchase_orders.state | 검토대기 → 전송중 | 미리보기 확인 후 “전송”. 같은 차수 전송 요청이 처음(중복 클릭 무시) | 2절 CAS/허용전이·tenant + receipt/send key 유일·freeze 포함 snapshot·전송 Job. `frozen_at` 필수(§24.11) |
| TRN-PO-05 | purchase_orders.state | 검토대기 → 취소됨 | 이번 차수 전송 취소. 취소 사유 선택 | 2절 CAS/허용전이·tenant + cancel reason·assignment 해제·차수 이력 보존. commit 때 남은 발주 줄과 배정 0건(§24.11) |
| TRN-PO-06 | purchase_orders.state | 전송중 → 전달됨 | 채널 접수 확인. BR-009 연결된 거래 상대의 받은 발주에 게시됨. 웹 푸시 성공은 조건이 아님 | 2절 CAS/허용전이·tenant + delivery confirmation kind/시각·포함 이행 축 동시 변경 |
| TRN-PO-07 | purchase_orders.state | 전송중 → 전달실패 | 연결이 활성이 아님(미가입 공급처 포함) 또는 게시 실패. 실패 이유 식별 | 2절 CAS/허용전이·tenant + 사건 reason_code는 §23.8의 세 값 |
| TRN-PO-08 | purchase_orders.state | 전달실패 → 전송중 | 대체 채널 선택 또는 재전송. BR-009 공급처에 등록된 다른 채널 | 2절 CAS/허용전이·tenant + po_lines/assignments/exclusions와 delivery_attempts. 취소를 묻는 중에는 거부(§23.5). `frozen_at` 필수(§24.11) |
| TRN-PO-09 | purchase_orders.state | 전송중 → 사람확인대기 | [1단계에서 쓰지 않음, DEC-044] 공급사 플랫폼 업로드 중 캡챠·인증. BR-002 | 2절 CAS/허용전이·tenant + po_lines/assignments/exclusions와 delivery_attempts |
| TRN-PO-10 | purchase_orders.state | 사람확인대기 → 전송중 | 본인이 해결 후 “계속”. BR-002 | 2절 CAS/허용전이·tenant + po_lines/assignments/exclusions와 delivery_attempts. `frozen_at` 필수(§24.11) |
| TRN-PO-11 | purchase_orders.state | 전달됨 → 확인완료 | 포털에서 “발주 확인”(또는 판매자 수동 표시). 확인 주체·시각 기록 | 2절 CAS/허용전이·tenant + po_lines/assignments/exclusions와 delivery_attempts |
| TRN-PO-12 | purchase_orders.state | 전달됨 → 무응답 | 확인 기한 경과. BR-014 기본값은 DEC-010 | 2절 CAS/허용전이·tenant + 기다리는 줄의 확인 기한(§27.7)·공급사 재알림1회·원인 도메인=발주 |
| TRN-PO-13 | purchase_orders.state | 무응답 → 확인완료 | 늦은 확인. 확인 주체·시각 기록 | 2절 CAS/허용전이·tenant + po_lines/assignments/exclusions와 delivery_attempts |
| TRN-PO-14 | purchase_orders.state | 무응답 → 전송중 | 다른 채널로 재전송. BR-009 등록된 다른 채널 | 2절 CAS/허용전이·tenant + po_lines/assignments/exclusions와 delivery_attempts. `frozen_at` 필수(§24.11) |
| TRN-PO-15 | purchase_orders.state | 전송전확인 → 취소됨 | 재확인 결과 보낼 상품주문 0건. 연결 배수 미상으로 전부 제외된 차수에도 적용(R478·§16.5.1) | 2절 CAS/허용전이·tenant + po_lines/assignments/exclusions와 delivery_attempts |
| TRN-PO-16 | purchase_orders.state | 사람확인대기 → 전달실패 | 사람 확인 대기 초과. BR-002 | 2절 CAS/허용전이·tenant + po_lines/assignments/exclusions와 delivery_attempts |
| TRN-PO-17 | purchase_orders.state | 전달실패 → 전달됨 | 발주서 파일을 내려받아 직접 전달 후 “전달함” 표시. 파일 내려받기 기록 존재 | 2절 CAS/허용전이·tenant + 현재 파일 판과 그 받은 기록(`batch_handoff_files`·`batch_handoff_downloads`)·`delivery_attempts` 전달함 기록 필수(§23, 계약만) |
| TRN-PO-18 | purchase_orders.state | 전송중 → 판매자발송대기 | 포털 게시 완료. DEC-023 공급처 채널이 카카오톡 공유(판매자 발송) | 2절 CAS/허용전이·tenant + po_lines/assignments/exclusions와 delivery_attempts |
| TRN-PO-19 | purchase_orders.state | 판매자발송대기 → 전달됨 | 카카오 웹훅 수신. 웹훅이 알려 준 방이 기억한 방과 같거나 이 공급처의 첫 발송 — BR-003 예외(웹훅을 전달 확인으로 봄) | 2절 CAS/허용전이·tenant + provider_event_id 멱등·room_fingerprint 비교/최초 기억 |
| TRN-PO-20 | purchase_orders.state | 판매자발송대기 → 방확인대기 | 카카오 웹훅 수신. 웹훅이 알려 준 방이 이 공급처에 기억한 방과 다름 | 2절 CAS/허용전이·tenant + 관측 방 fingerprint·기억 방 불일치 증거 |
| TRN-PO-21 | purchase_orders.state | 방확인대기 → 전달됨 | “이 방이 맞아요” 선택. 판매자 확정 | 2절 CAS/허용전이·tenant + 대표 승인·기억 방 교체·포함 이행 축 변경 |
| TRN-PO-22 | purchase_orders.state | 방확인대기 → 판매자발송대기 | “다시 보낼게요” 선택. 판매자 선택 | 2절 CAS/허용전이·tenant + 다른 방 기록 감사 보존·재전송 대기 |
| TRN-PO-23 | purchase_orders.state | 판매자발송대기 → 전달실패 | 발주 마감 기준 시각 도달. BR-014 기준 시각까지 웹훅 미수신 — 전달 미확인 (카톡 파일 공유 채널은 “보냈어요” 미표시) | 2절 CAS/허용전이·tenant + po_lines/assignments/exclusions와 delivery_attempts |
| TRN-PO-24 | purchase_orders.state | 방확인대기 → 전달실패 | 발주 마감 기준 시각 도달. BR-014 기준 시각까지 방 확정 없음 | 2절 CAS/허용전이·tenant + po_lines/assignments/exclusions와 delivery_attempts |
| TRN-PO-25 | purchase_orders.state | 전달실패 → 전달됨 | “카톡으로 보냈어요” 직접 표시. 웹훅 미수신(전달 미확인) 상태에서 판매자가 직접 표시 | 2절 CAS/허용전이·tenant + confirmation_kind=seller_unverified·confirmed_by/at |
| TRN-PO-26 | purchase_orders.state | 확인완료 → 링크잠김 | 이 차수의 모든 상품주문이 발송처리완료·이행중단으로 끝남. BR-009 발송처리 뒤에는 링크에서 수정할 수 없다 | 2절 CAS/허용전이·tenant + 마지막 행 종료 computed completed_at·전체 grant.locked_at/expires_at. 행별 잠금은 ORD-20부터 |
| TRN-PO-27 | purchase_orders.state | 링크잠김 → 링크만료 | 링크 만료 기한 도래(발송처리 뒤 7일, DEC-024 확정). BR-009 만료 뒤에는 열람할 수 없다. 클레임 건은 새 링크 | 2절 CAS/허용전이·tenant + grant 만료·접근 거부. 회수 grant는 별도로 claim 종결+7일 |
| TRN-PO-28 | purchase_orders.state | 전송중 → 판매자발송대기 | 공급처 양식 엑셀 생성 완료(실행기). DEC-029 공급처 채널이 카카오톡 파일 공유이고 Mac 실행기가 켜져 있음. 파일은 공급처가 준 양식 그대로 그 공급처 발주분만 | 2절 CAS/허용전이·tenant + 공급처 양식 revision·local_temp_ref·file membership, 서버 PII 파일 자동 복제 안 함 |
| TRN-PO-29 | purchase_orders.state | 판매자발송대기 → 전달됨 | 공유 창에서 보낸 뒤 “보냈어요” 누름. 카카오톡 파일 공유 채널은 보낸 방을 알 수 없어 판매자 표시를 전달 확인으로 봄(BR-003 예외) | 2절 CAS/허용전이·tenant + confirmation_kind=seller_file_share·confirmed_by/at·임시 파일 deleted_at |
| TRN-PO-30 | purchase_orders.state | 전송전확인 → 확인완료 | 재확인 완료, 공급처가 판매자 본인(자체 출고). BR-005 재조회 완료 AND BR-008 차수에 고정한 구분이 자체 출고. 전송 방식은 보지 않음 | 2절 CAS/허용전이·tenant + `channel_snapshot='self'`이고 frozen_at이 있음(§24.4). 전달·확인 시각은 NULL 그대로(§24.5) |
| TRN-PO-33 | purchase_orders.state | 전달실패 → 전달실패 | “아직 안 전했어요”. 취소된 주문을 빼도 1건 이상 남음 | 2절 CAS/허용전이·tenant + 현재 판 대체·빠진 주문의 취소와 줄 종료·배정 해제(§23.4·§23.6) |
| TRN-PO-34 | purchase_orders.state | 전달실패 → 취소됨 | “아직 안 전했어요”. 남는 주문이 없음 | 2절 CAS/허용전이·tenant + PO-33과 같고 새 판은 없음(§23.4) |
| TRN-PO-35 | purchase_orders.state | 검토대기 → 취소됨 | 보낼 상품주문이 하나도 남지 않음(시스템) | 2절 CAS/허용전이·tenant + system·남은 발주 줄 0건(§23.2)·배정 0건(§24.11) |
| TRN-PO-36 | purchase_orders.state | 전달실패 → 취소됨 | 보낼 상품주문이 하나도 남지 않음(시스템). 받은 파일을 전했는지 묻는 중에는 하지 않음 | 2절 CAS/허용전이·tenant + system·남은 발주 줄 0건·전달된 적 없는 차수의 살아 있는 판 없음(§23.2)·배정 0건(§24.11) |
| TRN-PO-37 | purchase_orders.state | 무응답 → 전달됨 | 기다리는 줄이 없고 확인·송장도 없음(시스템) | 2절 CAS/허용전이·tenant + system·§19.29.1의 셈·실제 시각. 처음 전달 시각은 그대로(§23.12) |
| TRN-PO-38 | purchase_orders.state | 차수열림 → 취소됨 | 홈에서 빼기 | 2절 CAS/허용전이·tenant + 대표·자동 발주와 자체 출고가 아님(§23.2·§23.3). commit 때 남은 발주 줄과 배정 0건(§24.11) |
| TRN-PO-39 | purchase_orders.state | 전달실패 → 취소됨 | 홈에서 빼기. 파일을 받기 전 | 2절 CAS/허용전이·tenant + 대표·확정한 외부 차수·전달과 받은 기록 없음(§23.2·§23.3). commit 때 남은 발주 줄과 배정 0건(§24.11) |
| TRN-PO-40 | purchase_orders.state | 확인완료 → 전달됨 | 철회나 거부로 기다리는 줄이 다시 생김(시스템) | 2절 CAS/허용전이·tenant + system·기다리는 줄 1건 이상·실제 시각. 처음 확인 시각은 그대로(§23.12) |
| TRN-PO-41 | purchase_orders.state | 차수열림 → 취소됨 | 발주 시각이나 쉬는 날을 바꿔 그 예정 시각에 더는 발주하지 않음. 발주 시각 전이고 파일을 받지 않음 | 허용 전이. `slot_released`와 지난 시각은 사건을 넣을 때, 남은 줄과 배정은 commit 때 본다. 자체 출고도 된다(§27.6) |
| TRN-PO-42 | purchase_orders.state | 차수열림 → 취소됨 | 상품의 공급처를 바꾸거나 상품 연결을 바꾸거나 해제해 그 발주서에 상품주문이 하나도 남지 않음. 파일을 받지 않음. 발주 시각이 지났어도 같음 | `owner`·까닭 셋(`supplier_changed`·`mapping_changed`·`mapping_required`)·`slot_released`. 남은 줄과 배정은 commit 때 본다. 시각은 보지 않는다(§27.5·§27.6.1) |

부작용의 원문은 [SERVICE_SPEC 부록 A](../SERVICE_SPEC.md)와 원장 해당 전이 ID다. 3·4·6절의 관계/불변식과 같은 transaction으로 반영한다.

### 5.5 BEH-CANCEL

허용 상태: 감지됨 · 판매자전달대기 · 출고확인중 · 판매자확인필요 · 판매처처리가능 · 출고됨 · 취소완료 · 취소거부됨 · 고객철회됨 · 출고후취소확인. 근거: planning `BEH-CANCEL`.

| 전이 ID·근거 | 저장 열 | 허용 from → to | 사건·전제(원장) | 부수 저장·DB guard |
| --- | --- | --- | --- | --- |
| TRN-CAN-01 | claims.cancel_state | 감지됨 → 취소완료 | 판매처 상태가 이미 취소 완료(고객 즉시 취소). 판매처 상태=취소 완료 AND 발주 전송 전 | 2절 CAS/허용전이·tenant + 판매처 취소 원 상태·closed_at·이행중단(매칭필요는 ORD34, 발주보류는 ORD07)·assignment 제외 |
| TRN-CAN-02 | claims.cancel_state | 감지됨 → 판매처처리가능 | 아직 발주 전송 전. BR-004 이행 축을 발주보류로(상품이 연결되지 않은 주문은 매칭필요 그대로 두고 클레임 보류만 함께 표시) | 2절 CAS/허용전이·tenant + external_status_raw·observed_at·공급사 회신/전달 사실 |
| TRN-CAN-03 | claims.cancel_state | 감지됨 → 출고확인중 | 이미 발주 전송됨. BR-004 이행 축을 출고중지요청으로 AND 공급처 채널이 카톡 엑셀 공유가 아님(카톡 공급처는 TRN-CAN-23) | 2절 CAS/허용전이·tenant + **자체 출고 차수 금지(§24.4)**·보내기 전, 품절, 송장을 받은 뒤의 주문 금지(§29.1)·external_status_raw·observed_at·공급사 회신/전달 사실 |
| TRN-CAN-04 | claims.cancel_state | 출고확인중 → 판매처처리가능 | 출고 중지 확인. 공급사 회신 기록 | 2절 CAS/허용전이·tenant + external_status_raw·observed_at·공급사 회신/전달 사실 |
| TRN-CAN-05 | claims.cancel_state | 출고확인중 → 출고됨 | 이미 출고(송장 함께 회신). 송장 입력 필수 | 2절 CAS/허용전이·tenant + external_status_raw·observed_at·공급사 회신/전달 사실 |
| TRN-CAN-06 | claims.cancel_state | 출고확인중 → 판매자확인필요 | 공급사 응답 기한 초과. BR-014 판매처 클레임 처리 기한을 고려한 기한. 판매처에서 이미 취소 완료된 건(토스쇼핑 상품준비중 즉시 취소)은 클레임 처리 기한이 없으므로 DEC-017의 판매처 발송 기한 당일 15시를 긴급 기준으로 쓴다(공급처가 당일 출고하기 전 확인) | 2절 CAS/허용전이·tenant + 응답 기한, 취소완료로 claim 기한 없으면 발송기한 당일15시 urgent_at |
| TRN-CAN-07 | claims.cancel_state | 판매자확인필요 → 판매처처리가능 | 공급사와 직접 확인 — “출고 중지됨” 표시. 확인 방법 메모 | 2절 CAS/허용전이·tenant + external_status_raw·observed_at·공급사 회신/전달 사실 |
| TRN-CAN-08 | claims.cancel_state | 판매자확인필요 → 출고됨 | “이미 출고” 표시와 송장 입력. 송장 입력 필수 | 2절 CAS/허용전이·tenant + external_status_raw·observed_at·공급사 회신/전달 사실 |
| TRN-CAN-09 | claims.cancel_state | 판매처처리가능 → 취소완료 | 판매자가 판매처에서 취소를 승인한 것을 조회로 확인. BR-012 sellerOrder는 승인을 쓰지 않고 판매처 값을 조회로만 확인. 판매처 상태=취소 완료 | 2절 CAS/허용전이·tenant + external 관측·closed_at·이행중단 |
| TRN-CAN-10 | claims.cancel_state | 출고됨 → 취소거부됨 | 판매자가 판매처에서 취소를 거부한 것을 조회로 확인. BR-012 sellerOrder는 거부를 쓰지 않고 판매처 값을 조회로만 확인. 판매처에서 클레임이 거부·종결됨 | 2절 CAS/허용전이·tenant + external 관측·closed_at·이행/송장 보류 재검사·이행중단인 주문은 거부(§29.1) |
| TRN-CAN-17 | claims.cancel_state | 감지됨 → 고객철회됨 | 판매처에서 고객 철회 감지. 판매처 상태=철회 | 2절 CAS/허용전이·tenant + external_status_raw·observed_at·공급사 회신/전달 사실 |
| TRN-CAN-18 | claims.cancel_state | 판매처처리가능 → 고객철회됨 | 판매처에서 고객 철회 감지. 판매처 상태=철회 | 2절 CAS/허용전이·tenant + closed_at·assignment 다음 차수, 전송 뒤 재출고 경로는 별도 |
| TRN-CAN-19 | claims.cancel_state | 출고확인중 → 고객철회됨 | 판매처에서 고객 철회 감지. 판매처 상태=철회 | 2절 CAS/허용전이·tenant + external_status_raw·observed_at·공급사 회신/전달 사실 |
| TRN-CAN-20 | claims.cancel_state | 감지됨 → 출고확인중 | 판매처에서 이미 취소 완료됐으나 발주는 전송됨(판매처 직접·자동 취소). BR-004 판매처 상태=취소 완료 AND 발주 전송됨 | 2절 CAS/허용전이·tenant + **자체 출고 차수 금지(§24.4)**·보내기 전, 품절, 송장을 받은 뒤의 주문 금지(§29.1)·external_status_raw·observed_at·공급사 회신/전달 사실 |
| TRN-CAN-21 | claims.cancel_state | 출고확인중 → 취소완료 | 출고 중지 확인. 판매처 상태가 이미 취소 완료(판매처 쓰기 불필요) | 2절 CAS/허용전이·tenant + external_status_raw·observed_at·공급사 회신/전달 사실 |
| TRN-CAN-22 | claims.cancel_state | 출고됨 → 출고후취소확인 | 반송·회수를 직접 처리했다고 표시. BR-012 판매처 상태가 이미 취소 완료라 거부 불가, 판매자만 표시 | 2절 CAS/허용전이·tenant + 대표의 반송/회수 처리 사실·loss_risk 기록, 판매처 쓰기 없음·이행이 끝나 있어야 함(§29.3) |
| TRN-CAN-23 | claims.cancel_state | 감지됨 → 판매자전달대기 | 이미 발주 전송됨, 공급처 채널이 카톡 엑셀 공유. DEC-030 BR-004 이행 축을 출고중지요청으로. 요청 문구에는 수취인 정보 없음(BR-009) | 2절 CAS/허용전이·tenant + **자체 출고 차수 금지(§24.4)**·보내기 전, 품절, 송장을 받은 뒤의 주문 금지(§29.1)·PII 없는 요청 문구·전달대기 exception, 이행 출고중지요청 |
| TRN-CAN-24 | claims.cancel_state | 판매자전달대기 → 출고확인중 | 공유 창으로 보낸 뒤 “보냈어요”. DEC-030 보낸 방은 시스템이 알 수 없어 판매자 표시로 기록 | 2절 CAS/허용전이·tenant + seller 표시 actor/시각·delivery_attempt, 방 자동 관측 없음 |
| TRN-CAN-25 | claims.cancel_state | 출고확인중 → 판매처처리가능 | 공급처가 카톡으로 “중지함” 답 — 판매자가 기록. DEC-030 카톡 엑셀 공유 공급처. 공급처 답은 카톡으로 와 판매자만 볼 수 있음 | 2절 CAS/허용전이·tenant + supplier_replies.source=seller_recorded·표시 주체 |
| TRN-CAN-26 | claims.cancel_state | 출고확인중 → 출고됨 | 공급처가 카톡으로 “이미 출고” 답 — 판매자가 기록하고 송장 입력. DEC-030 송장 입력 필수 | 2절 CAS/허용전이·tenant + seller_recorded reply·shipment 필수·이행 송장수령 |
| TRN-CAN-27 | claims.cancel_state | 판매자전달대기 → 판매자확인필요 | “보냈어요” 없이 기한 초과. BR-014 판매처 클레임 처리 기한을 고려한 기한(긴급 기준 값은 DEC-017) | 2절 CAS/허용전이·tenant + 원인 도메인=취소, category=클레임 |
| TRN-CAN-28 | claims.cancel_state | 감지됨 → 판매자확인필요 | 출고할 목록에 오른 자체 출고 주문의 취소 요청(판매처에서 이미 취소 완료된 것도 같음). BR-004 송장을 넣기 전 | 2절 CAS/허용전이·tenant + 지금 이행이 `공급사확인`이나 `출고중지요청`이고, 지금 배정된 차수가 출고할 목록이 된(TRN-PO-30) `self`이고 확정할 때 남은 줄(§24.4) |
| TRN-CAN-29 | claims.cancel_state | 판매자확인필요 → 취소완료 | 판매처에서 이미 취소 완료된 주문에 판매자가 “아직 안 보냈어요” | 2절 CAS/허용전이·tenant + 이행중단 사건과 stopped_at 필요(TRN-CAN-21과 같은 종결 검사) |
| TRN-CAN-30 | claims.cancel_state | 판매자확인필요 → 고객철회됨 | 판매처에서 고객 철회 감지. 판매처 상태=철회 | 2절 CAS/허용전이·tenant + 자체 출고는 이행 축 TRN-ORD-38, 공급사가 있으면 TRN-ORD-30 |
| TRN-CAN-32 | claims.cancel_state | 감지됨 → 취소거부됨 | 받은 발주 파일을 전했는지 묻던 중 판매처의 거부 확정을 조회로 확인 | 2절 CAS/허용전이·tenant + 물음이 사라지고 판은 그대로(§23.5) |
| TRN-CAN-33 | claims.cancel_state | 판매처처리가능 → 취소거부됨 | 판매처의 거부 확정을 조회로 확인 | 2절 CAS/허용전이·tenant + 이행은 발주 전이면 TRN-ORD-06, 출고를 중지한 뒤면 TRN-ORD-29(자체 출고는 TRN-ORD-39) |
| TRN-CAN-34 | claims.cancel_state | 출고확인중 → 취소거부됨 | 공급처가 답하기 전 판매처의 거부 확정을 조회로 확인 | 2절 CAS/허용전이·tenant + 이행은 TRN-ORD-30 |
| TRN-CAN-35 | claims.cancel_state | 판매자전달대기 → 취소거부됨 | 미가입 공급처에 전했다고 표시하기 전 판매처의 거부 확정을 조회로 확인 | 2절 CAS/허용전이·tenant + 이행은 TRN-ORD-30 |
| TRN-CAN-36 | claims.cancel_state | 판매자확인필요 → 취소거부됨 | 판매자나 공급처가 답하기 전 판매처의 거부 확정을 조회로 확인 | 2절 CAS/허용전이·tenant + 이행은 TRN-ORD-30, 자체 출고는 TRN-ORD-38 |
| TRN-CAN-37 | claims.cancel_state | 판매자전달대기 → 고객철회됨 | 미가입 공급처에 전했다고 표시하기 전 고객 철회 감지 | 2절 CAS/허용전이·tenant + 이행은 TRN-ORD-30 |
| TRN-CAN-38 | claims.cancel_state | 출고됨 → 고객철회됨 | 송장을 받은 뒤 고객이 취소를 철회 | 2절 CAS/허용전이·tenant + §29.1의 검사 |
| TRN-CAN-39 | claims.cancel_state | 감지됨 → 판매처처리가능 | 공급사가 품절로 답한 주문에 취소 요청이 감지됨 | 2절 CAS/허용전이·tenant + §29.1의 검사 |
| TRN-CAN-40 | claims.cancel_state | 감지됨 → 취소완료 | 공급사가 품절로 답한 주문의 취소 완료를 확인 | 2절 CAS/허용전이·tenant + §29.1의 검사 |
| TRN-CAN-42 | claims.cancel_state | 감지됨 → 출고됨 | 송장을 받은 주문에 취소 요청이나 취소 완료가 감지됨 | 2절 CAS/허용전이·tenant + §29.1의 검사 |
| TRN-CAN-43 | claims.cancel_state | 감지됨 → 취소완료 | 이행중단으로 끝난 주문에 새 취소가 취소 완료로 읽힘 | 2절 CAS/허용전이·tenant + §29.1의 검사 |
| TRN-CAN-44 | claims.cancel_state | 감지됨 → 감지됨 | 이행중단으로 끝난 주문에 새 취소가 취소 완료가 아닌 값으로 읽힘 | 2절 CAS/허용전이·tenant + §29.1의 검사 |
| TRN-CAN-47 | claims.cancel_state | 판매자확인필요 → 판매자확인필요 | "전달함" 없이 기한이 지난 뒤(TRN-CAN-27) 판매자가 공급처에 직접 전하고 "전달함"을 누름. 한 번만 | 2절 CAS/허용전이·tenant + §23.13의 검사 |

미가입 공급처에 전할 파일을 받은 뒤 감지된 취소(TRN-CAN-31)는 사건으로 저장하지 않는다. 판매자가 답하기 전에는 고객 철회(TRN-CAN-17)와 판매처 거부 확정(TRN-CAN-32) 말고는 `감지됨`에서 나가지 못한다. 답에 따른 TRN-CAN-01·02·23의 순서와 TRN-CAN-24의 전달함 기록은 §23이 원본이다.

부작용의 원문은 [SERVICE_SPEC 부록 A](../SERVICE_SPEC.md)와 원장 해당 전이 ID다. 3·4·6절의 관계/불변식과 같은 transaction으로 반영한다.

### 5.6 BEH-RETURN

허용 상태: 접수감지 · 판매자회수안내대기 · 회수진행 · 검수대기 · 판매처처리대기 · 재발송대기 · 처리완료 · 거부완료 · 고객철회됨. 근거: planning `BEH-RETURN`.

| 전이 ID·근거 | 저장 열 | 허용 from → to | 사건·전제(원장) | 부수 저장·DB guard |
| --- | --- | --- | --- | --- |
| TRN-RET-01 | claims.return_state | 접수감지 → 회수진행 | 판매처 회수 접수 확인(자동 수거 또는 판매자 수거 지시). BR-009 공급사에 회수 예정 알림(상품·수량·사유·회수 송장) AND 공급처 채널이 카톡 엑셀 공유가 아님(카톡 공급처는 TRN-RET-17) | 2절 CAS/허용전이·tenant + 회수·검수 회신·사진 참조·external_status_raw/closed_at |
| TRN-RET-02 | claims.return_state | 회수진행 → 검수대기 | 회수 도착 표시(또는 회수 송장 배송완료 감지). 도착 기록 | 2절 CAS/허용전이·tenant + 회수·검수 회신·사진 참조·external_status_raw/closed_at |
| TRN-RET-03 | claims.return_state | 검수대기 → 판매처처리대기 | 검수 결과 회신(정상·이상, 사진). 결과 필수, 이상이면 사진 필수 | 2절 CAS/허용전이·tenant + 검수 결과·이상이면 photo_asset_id 필수·PC 알림 사건 |
| TRN-RET-04 | claims.return_state | 회수진행 → 판매처처리대기 | 회수 기한 초과. BR-014 판매처 클레임 처리 기한 고려 | 2절 CAS/허용전이·tenant + 회수·검수 회신·사진 참조·external_status_raw/closed_at |
| TRN-RET-05 | claims.return_state | 판매처처리대기 → 처리완료 | 판매자가 판매처에서 반품을 승인·완료한 것을 조회로 확인. BR-012 sellerOrder는 승인을 쓰지 않고 판매처 값을 조회로만 확인 | 2절 CAS/허용전이·tenant + external 관측·closed_at·PII/회수링크 정리 시각 재산정 |
| TRN-RET-06 | claims.return_state | 판매처처리대기 → 재발송대기 | 판매자가 판매처에서 교환을 승인한 것을 조회로 확인. BR-012 sellerOrder는 승인을 쓰지 않고 판매처 값을 조회로만 확인 | 2절 CAS/허용전이·tenant + claim 잠금·replacement 유일성·외부 원본 연결 대조 후 새 이행/발주 하나 |
| TRN-RET-07 | claims.return_state | 재발송대기 → 처리완료 | 재발송 송장 수령·검증을 통과하고 판매자가 판매처에서 재배송 송장을 입력한 것을 조회로 확인. BR-010 송장 검증 통과(재배송 송장은 판매자가 판매처에 입력하도록 화면에 보여 줌), BR-012 판매처 값으로만 확인 | 2절 CAS/허용전이·tenant + 재배송 송장 검증·판매자의 판매처 입력을 조회 확인·closed_at, 자동 교환 송장 쓰기 없음. 우리가 만든 재발송 이행은 같은 transaction에서 TRN-ORD-45(§19.29.1) |
| TRN-RET-08 | claims.return_state | 재발송대기 → 판매처처리대기 | 교환 재고 없음 회신(재발송 줄의 품절 한 번, §19.29.1). 사유 필수 | 2절 CAS/허용전이·tenant + 회수·검수 회신·사진 참조·external_status_raw/closed_at |
| TRN-RET-09 | claims.return_state | 판매처처리대기 → 거부완료 | 판매자가 판매처에서 반품·교환을 거부한 것을 조회로 확인. BR-012 sellerOrder는 거부를 쓰지 않고 판매처 값을 조회로만 확인. 거부 사유·증빙은 판매자가 판매처에 직접 첨부 | 2절 CAS/허용전이·tenant + 외부 거부 관측·closed_at·공급사 통지 |
| TRN-RET-15 | claims.return_state | 접수감지 → 고객철회됨 | 판매처에서 고객 철회 감지. 판매처 상태=철회 | 2절 CAS/허용전이·tenant + 회수·검수 회신·사진 참조·external_status_raw/closed_at |
| TRN-RET-16 | claims.return_state | 회수진행 → 고객철회됨 | 판매처에서 고객 철회 감지. 판매처 상태=철회 | 2절 CAS/허용전이·tenant + 회수·검수 회신·사진 참조·external_status_raw/closed_at |
| TRN-RET-17 | claims.return_state | 접수감지 → 판매자회수안내대기 | 판매처 회수 접수 확인, 공급처 채널이 카톡 엑셀 공유. DEC-030 범위 확장. 회수 안내 문구(상점명·주문번호·상품·수량·사유·회수 송장)에 수취인 정보 없음(BR-009) | 2절 CAS/허용전이·tenant + PII 없는 안내·대표 전달대기·별도 회수 grant |
| TRN-RET-18 | claims.return_state | 판매자회수안내대기 → 회수진행 | 공유 창으로 보낸 뒤 “보냈어요”. DEC-030 보낸 방은 시스템이 알 수 없어 판매자 표시로 기록 | 2절 CAS/허용전이·tenant + seller 표시 actor/시각·delivery_attempt |
| TRN-RET-19 | claims.return_state | 회수진행 → 판매처처리대기 | 공급처가 카톡으로 도착·검수 결과(정상·이상, 사진)를 답함 — 판매자가 기록. DEC-030 공급처 답은 카톡으로 와 판매자만 볼 수 있음. 이상이면 사진 첨부 필수 | 2절 CAS/허용전이·tenant + seller_recorded 검수 결과·이상 사진 필수 |
| TRN-RET-27 | claims.return_state | 접수감지 → 판매처처리대기 | 공급처가 보내지 않은 주문의 반품·교환 접수 확인. BR-007 상품이 연결되지 않음, 발주한 적이 없음, 공급처가 품절로 답했거나 출고를 중지한 뒤 판매자가 직접 보냄, 또는 "공급처가 보낸 것이 아니에요". 자체 출고는 제외 | 2절 CAS/허용전이·tenant + `system`·공급처가 보냈을 수 있는 이행이 없음(§34.4). 회수 예정을 공급처에 알리지 않음 |

TRN-RET-18의 전달함 기록은 TRN-PO-17·TRN-CAN-24와 같은 방식으로 사건 하나당 한 줄이다(§23.2, 계약만).

부작용의 원문은 [SERVICE_SPEC 부록 A](../SERVICE_SPEC.md)와 원장 해당 전이 ID다. 3·4·6절의 관계/불변식과 같은 transaction으로 반영한다.

### 5.7 BEH-EXC

허용 상태: 열림 · 긴급 · 담당중 · 미룸 · 해결됨 · 자동해소됨. 근거: planning `BEH-EXC`.

| 전이 ID·근거 | 저장 열 | 허용 from → to | 사건·전제(원장) | 부수 저장·DB guard |
| --- | --- | --- | --- | --- |
| TRN-EXC-01 | exceptions.state | 열림 → 담당중 | 예외를 열어 처리 시작. 열람자 기록 | 2절 CAS/허용전이·tenant + cause_domain·category·due_at·urgent_at·담당/재검증 |
| TRN-EXC-02 | exceptions.state | 담당중 → 해결됨 | 조치 완료. BR-014 원인 상태가 실제로 해소됨을 시스템이 재검증 | 2절 CAS/허용전이·tenant + 원인 재검증 결과·resolved_at·재개 Job/이력 원자 |
| TRN-EXC-03 | exceptions.state | 담당중 → 열림 | 재검증 실패. BR-014 원인 미해소 | 2절 CAS/허용전이·tenant + 재검증 거절 사유·자동 해결 기록 없음 |
| TRN-EXC-04 | exceptions.state | 열림 → 자동해소됨 | 원인 해소 감지(다음 수집 성공·공급사 확인 도착 등). 원인 상태 해소 | 2절 CAS/허용전이·tenant + cause_domain·category·due_at·urgent_at·담당/재검증 |
| TRN-EXC-05 | exceptions.state | 열림 → 긴급 | 처리 기한 임박. BR-014 기한 전 기준 시간 도달 | 2절 CAS/허용전이·tenant + cause_domain·category·due_at·urgent_at·담당/재검증 |
| TRN-EXC-06 | exceptions.state | 긴급 → 담당중 | 예외를 열어 처리 시작. 열람자 기록 | 2절 CAS/허용전이·tenant + cause_domain·category·due_at·urgent_at·담당/재검증 |
| TRN-EXC-07 | exceptions.state | 긴급 → 자동해소됨 | 원인 해소 감지. 원인 상태 해소 | 2절 CAS/허용전이·tenant + cause_domain·category·due_at·urgent_at·담당/재검증 |
| TRN-EXC-08 | exceptions.state | 열림 → 미룸 | 지정 시각까지 미루기. BR-014 긴급 기준 시각 이전으로만 미룰 수 있음 | 2절 CAS/허용전이·tenant + snoozed_until<urgent_at 강제 |
| TRN-EXC-09 | exceptions.state | 미룸 → 열림 | 지정 시각 도래. 원인 미해소 | 2절 CAS/허용전이·tenant + cause_domain·category·due_at·urgent_at·담당/재검증 |
| TRN-EXC-10 | exceptions.state | 미룸 → 긴급 | 미룬 사이 처리 기한 임박. BR-014 | 2절 CAS/허용전이·tenant + cause_domain·category·due_at·urgent_at·담당/재검증 |
| TRN-EXC-11 | exceptions.state | 미룸 → 자동해소됨 | 원인 해소 감지. 원인 상태 해소 | 2절 CAS/허용전이·tenant + cause_domain·category·due_at·urgent_at·담당/재검증 |

부작용의 원문은 [SERVICE_SPEC 부록 A](../SERVICE_SPEC.md)와 원장 해당 전이 ID다. 3·4·6절의 관계/불변식과 같은 transaction으로 반영한다.

### 5.8 BEH-INTAKE

허용 상태: 접수됨 · 확인필요 · 결제대기 · 등록됨 · 폐기됨. 근거: planning `BEH-INTAKE`.

| 전이 ID·근거 | 저장 열 | 허용 from → to | 사건·전제(원장) | 부수 저장·DB guard |
| --- | --- | --- | --- | --- |
| TRN-INT-01 | intakes.state | 접수됨 → 확인필요 | 주문서 링크 제출 또는 대화 붙여넣기 해석 초안 생성. BR-013 해석 결과는 초안이며 필드별로 확인 필요 표시. 규칙이 먼저 풀고 AI 보조는 판매자 구독 AI가 연결된 경우 BR-015 범위에서만. AI 미연결·구독 한도 소진·AI 실패면 규칙 결과만 두고 빈 칸 강조 | 2절 CAS/허용전이·tenant + intake_lines 오류/확신도·판매자 확인·결제 확인 |
| TRN-INT-02 | intakes.state | 확인필요 → 결제대기 | 항목 확인 후 저장(결제 미확인). 상품·옵션·수량·수취인 필수 항목 확인 | 2절 CAS/허용전이·tenant + intake_lines 오류/확신도·판매자 확인·결제 확인 |
| TRN-INT-03 | intakes.state | 결제대기 → 등록됨 | 결제 확인 표시. BR-013 판매자 확인 후에만 등록 | 2절 CAS/허용전이·tenant + 결제/확인·orders/items/이행 생성·registered_order_id·outbox 원자 |
| TRN-INT-04 | intakes.state | 확인필요 → 등록됨 | 항목과 결제를 함께 확인. BR-013 | 2절 CAS/허용전이·tenant + 확인/결제·등록 주문 유일성·orders/items/이행 원자 |
| TRN-INT-05 | intakes.state | 확인필요 → 폐기됨 | 중복·장난 주문 폐기. 폐기 사유 선택 | CAS/tenant·최초 폐기 기준/정책판·PII 파기기한=폐기+30일을 사건과 원자 기록. 주문 생성 없음, 사실·금액 유지(DEC-035·§9) |
| TRN-INT-06 | intakes.state | 결제대기 → 폐기됨 | 판매자가 정한 입금 기한 초과. 판매자 설정 기한 | CAS/tenant·입금 기한 초과 폐기와 목록 알림을 원자 기록. 폐기된 직접/SNS PII는 같은 폐기+30일 상한, 납부/등록 경합은 재검사(§9) |
| TRN-INT-07 | intakes.state | 접수됨 → 결제대기 | 판매자가 상품 줄의 “주문 추가”(기본 입구, 상품·판매 옵션·판매처 가격이 미리 채워짐) 또는 웹 직접 입력·범용 엑셀로 넣은 주문이 필수 항목 검증을 통과(결제 확인 안 됨). BR-013 입력자가 판매자이므로 판매자 확인으로 본다. 결제는 확인 전 | 2절 CAS/허용전이·tenant + intake_lines 오류/확신도·판매자 확인·결제 확인 |
| TRN-INT-08 | intakes.state | 접수됨 → 등록됨 | 상품 줄 “주문 추가”·직접 입력·엑셀 주문이 필수 항목 검증을 통과하고 “결제 확인됨”으로 표시됨. BR-013 판매자 확인(입력)과 결제 확인이 모두 있음 | 2절 CAS/허용전이·tenant + 행별 필수 검증·확인/결제·orders/items/이행 원자 |
| TRN-INT-09 | intakes.state | 접수됨 → 확인필요 | 직접 입력·엑셀 행에 필수 항목 누락·형식 오류. BR-013 오류 행은 등록하지 않고 행별 이유를 표시, 통과한 행만 위 경로로 진행 | 2절 CAS/허용전이·tenant + row/field별 오류·해당 행 주문 생성 금지·통과 행 독립 처리 |
| TRN-INT-10 | intakes.state | 확인필요 → 폐기됨 | 초안이 만들어진 뒤 7일 동안 판매자가 확인하지 않음. DEC-035 확인필요 상태로 7일 경과(그동안 홈 할 일에 계속 보임) | fresh DB 시각·state/version·미확인 검사, system 사건·최초 폐기 기준=생성+7일·PII 파기기한=폐기+30일·목록 알림 outbox를 원자 확정. 중복 전이/주문 생성0, 확인 경합·지연은 §9.3 |

부작용의 원문은 [SERVICE_SPEC 부록 A](../SERVICE_SPEC.md)와 원장 해당 전이 ID다. 3·4·6절의 관계/불변식과 같은 transaction으로 반영한다.

### 5.9 BEH-MAP

허용 상태: 발견됨 · 제안있음 · 연결됨 · 재확인필요. 근거: planning `BEH-MAP`.

| 전이 ID·근거 | 저장 열 | 허용 from → to | 사건·전제(원장) | 부수 저장·DB guard |
| --- | --- | --- | --- | --- |
| TRN-MAP-01 | sales_listings.mapping_state | 발견됨 → 제안있음 | 새 판매처 상품·옵션이 목록에 올라온 뒤 비슷한 후보를 찾음. BR-007 이름·옵션·가격이 비슷한 연결된 항목이나 내 상품 후보가 있음. 제안만 하고 자동 연결하지 않음. 후보 찾기에 AI를 쓰면 BR-015를 따름 | 2절 CAS/허용전이·tenant + mapping_rules 승인 판/원문키·mapping_proposals 거절 기록 |
| TRN-MAP-02 | sales_listings.mapping_state | 발견됨 → 연결됨 | 묶기 화면에서 내 상품(SKU)·수량·공급처를 지정(새 내 상품 만들기 포함). BR-007 지정 완료. 같은 (판매처·상품 ID·옵션)만 앞으로 자동 적용 | 2절 CAS/허용전이·tenant + 규칙 승인 판·원문 키·옵션 SKU/공급처/스케줄 줄 단위 원자 저장 |
| TRN-MAP-03 | sales_listings.mapping_state | 제안있음 → 연결됨 | 제안 수락(수정해서 수락 가능). BR-007 판매자 확인 뒤에만 연결 | 2절 CAS/허용전이·tenant + proposal.accepted·규칙 승인 판·동일 원문 대기 주문 재평가 |
| TRN-MAP-04 | sales_listings.mapping_state | 제안있음 → 발견됨 | 제안 거절. BR-007 거절한 제안은 같은 후보로 다시 제안하지 않음 | 2절 CAS/허용전이·tenant + proposal.rejected_at·동일 후보 identity 보존 |
| TRN-MAP-05 | sales_listings.mapping_state | 연결됨 → 재확인필요 | 판매처에서 같은 상품 ID의 상품명·옵션 문자열이 바뀌거나 상품이 삭제·판매중지됨, 또는 연결된 내 상품이 삭제됨. BR-007 바뀐 문자열은 자동 적용하지 않음 | 2절 CAS/허용전이·tenant + 관측 원문·외부 option ID·규칙 invalidation, 이미 발주한 snapshot 불변 |
| TRN-MAP-06 | sales_listings.mapping_state | 재확인필요 → 연결됨 | 그대로 유지하거나 수정해 확인. BR-007 판매자 확인 | 2절 CAS/허용전이·tenant + 새 원문 exact rule 승인 판 |
| TRN-MAP-07 | sales_listings.mapping_state | 연결됨 → 발견됨 | 연결 해제. BR-007 해제 이력 보존. 줄 전체를 함께 풂 | 2절 CAS/허용전이·tenant + `owner`·규칙 retired_at·해제 이력·이미 발주한 주문의 연결 유지·보내지 않은 주문은 TRN-ORD-35·36(§34.2) |
| TRN-MAP-08 | sales_listings.mapping_state | 연결됨 → 연결됨 | 다른 상품·옵션에 연결. 재확인필요가 없는 줄에서 배수만 바꾸는 것은 받지 않음(해제하고 다시 연결) | 2절 CAS/허용전이·tenant + `owner`·새 규칙과 옛 규칙의 retired_at·보내지 않은 주문은 TRN-ORD-46·47(§34.2) |
| TRN-MAP-09 | sales_listings.mapping_state | 재확인필요 → 발견됨 | 연결됨이 섞인 줄의 해제. 재확인필요만 있는 줄에는 해제가 없음 | 2절 CAS/허용전이·tenant + `owner`·같은 transaction에 그 줄의 TRN-MAP-07(§34.2) |

부작용의 원문은 [SERVICE_SPEC 부록 A](../SERVICE_SPEC.md)와 원장 해당 전이 ID다. 3·4·6절의 관계/불변식과 같은 transaction으로 반영한다.

### 5.10 BEH-AI

허용 상태: 대기 · 제안도착 · 반영됨 · 폐기됨 · 만료. 근거: planning `BEH-AI`.

| 전이 ID·근거 | 저장 열 | 허용 from → to | 사건·전제(원장) | 부수 저장·DB guard |
| --- | --- | --- | --- | --- |
| TRN-AI-01 | ai_tasks.state | 대기 → 제안도착 | [1단계에서 쓰지 않음, DEC-045] 판매자가 누른 "AI로 채우기" 또는 판매자가 실행기에서 켠 예약 시각에 실행기가 일감(전화·주소를 가린 입력)을 받아 판매자 PC의 공식 AI 프로그램을 도구 없이 띄워 칸을 채우고(또는 판매자가 자기 AI 프로그램에서 실행기 도구로 처리), 결과를 제출해 서버의 스키마·값 범위 검증을 통과. BR-015 판매자가 시작하거나 켠 실행에서만 일어나고 결과는 제안. 서버는 AI 제공사를 호출하지 않고 실행 시점·지시문을 정하지 않음(DEC-025) | 2절 CAS/허용전이·tenant + 현재 ai_claims 기기/시도/세대/epoch/만료·입력 판 검사, 최초 검증 통과 제안만·업무 자동 확정 없음 |
| TRN-AI-02 | ai_tasks.state | 대기 → 대기 | [1단계에서 쓰지 않음, DEC-045] 제출된 결과가 스키마·값 범위(존재하는 상품·옵션 ID, 양수 수량) 검증에 실패. BR-015 검증 실패는 반영하지 않는다. 실행기가 검증 오류를 붙여 1회만 다시 부르고, 서버 검증 실패는 거절 사유를 돌려준다 | 2절 CAS/허용전이·tenant + 같은 유효 인수의 실패 기록·원문 미보관·최대 1회 로컬 재호출, 제출 UUID 멱등과 인수는 별개 |
| TRN-AI-03 | ai_tasks.state | 제안도착 → 반영됨 | [1단계에서 쓰지 않음, DEC-045] 판매자가 제안을 확인·수정해 받아들임. BR-015 사람이 확인해야 반영. BR-013·BR-007의 판매자 확인 규칙을 그대로 따름 | 2절 CAS/허용전이·tenant + applied_by/at·연결 또는 초안 확인 transaction, 실제 주문은 BR-013 검사 |
| TRN-AI-04 | ai_tasks.state | 제안도착 → 폐기됨 | [1단계에서 쓰지 않음, DEC-045] 판매자가 제안을 버림. BR-015 제안은 언제든 버릴 수 있음 | 2절 CAS/허용전이·tenant + ai_submissions 검증 결과·제안·출처·만료 |
| TRN-AI-05 | ai_tasks.state | 대기 → 만료 | [1단계에서 쓰지 않음, DEC-045] 일감이 7일 안에 처리되지 않음(판매자가 AI로 채우기를 누르지 않음·예약 꺼짐·PC 꺼짐·AI 실패 지속). BR-015 AI가 없어도 흐름은 막지 않는다 | 2절 CAS/허용전이·tenant + 본문/결과 제거·만료 tombstone·outbox에는 비민감 ID만 |
| TRN-AI-06 | ai_tasks.state | 제안도착 → 만료 | [1단계에서 쓰지 않음, DEC-045] 제안이 7일 안에 확인되지 않음. BR-015 AI가 없어도 흐름은 막지 않는다 | 2절 CAS/허용전이·tenant + 제안 본문 제거·만료 tombstone |
| TRN-AI-07 | ai_tasks.state | 대기 → 대기 | [1단계에서 쓰지 않음, DEC-045] AI 프로그램 없음·로그인 만료·판매자 구독 한도 소진·하루 상한 도달·스키마 검증 2번 실패를 실행기가 보고. BR-015 실행기는 로그인을 대신하거나 다른 과금 경로로 넘어가지 않는다. 그 묶음은 멈추고 다음 판매자 실행(버튼·예약)까지 재시도하지 않는다(DEC-025) | 2절 CAS/허용전이·tenant + 현재 기기/localRunId의 인수 확인·가린 실패 code, 다음 판매자 시작 전 서버 자동 AI 실행 없음 |

부작용의 원문은 [SERVICE_SPEC 부록 A](../SERVICE_SPEC.md)와 원장 해당 전이 ID다. 3·4·6절의 관계/불변식과 같은 transaction으로 반영한다.

### 5.11 BEH-PRODUCT

허용 상태: 상품목록 · 상품상세 · 판매옵션상세 · 연결필요목록. 근거: planning `BEH-PRODUCT`.

| 전이 ID·근거 | 저장 열 | 허용 from → to | 사건·전제(원장) | 부수 저장·DB guard |
| --- | --- | --- | --- | --- |
| TRN-PRD-01 | 클라이언트 view_context | 상품목록 → 상품상세 | 판매 옵션이 둘 이상인 상품을 누름. BR-017 상품에 속한 판매 옵션이 둘 이상 | 선택 상품/옵션·기간·필터·목록 cursor/위치. 업무 상태 DB 쓰기 없음 |
| TRN-PRD-02 | 클라이언트 view_context | 상품목록 → 판매옵션상세 | 판매 옵션이 하나인 상품을 누름. BR-017 판매 옵션이 하나 | 선택 상품/옵션·기간·필터·목록 cursor/위치. 업무 상태 DB 쓰기 없음 |
| TRN-PRD-03 | 클라이언트 view_context | 상품상세 → 판매옵션상세 | 판매 옵션을 누름. BR-017 | 선택 상품/옵션·기간·필터·목록 cursor/위치. 업무 상태 DB 쓰기 없음 |
| TRN-PRD-04 | 클라이언트 view_context | 판매옵션상세 → 상품상세 | 뒤로. BR-017 판매 옵션이 둘 이상 | 선택 상품/옵션·기간·필터·목록 cursor/위치. 업무 상태 DB 쓰기 없음 |
| TRN-PRD-05 | 클라이언트 view_context | 상품상세 → 상품목록 | 뒤로. BR-017 | 선택 상품/옵션·기간·필터·목록 cursor/위치. 업무 상태 DB 쓰기 없음 |
| TRN-PRD-06 | 클라이언트 view_context | 판매옵션상세 → 상품목록 | 뒤로. BR-017 판매 옵션이 하나 | 선택 상품/옵션·기간·필터·목록 cursor/위치. 업무 상태 DB 쓰기 없음 |
| TRN-PRD-07 | 클라이언트 view_context | 상품목록 → 상품목록 | 기간·판매처 거르기·공급처로 묶어 보기를 바꿈. BR-017 바꿔도 줄의 단위는 상품 | 선택 상품/옵션·기간·필터·목록 cursor/위치. 업무 상태 DB 쓰기 없음 |
| TRN-PRD-08 | 클라이언트 view_context | 상품목록 → 연결필요목록 | “연결 필요”를 누름. BR-017 상품에 연결 안 된 판매처 상품·주문이 있음(BR-007) | 선택 상품/옵션·기간·필터·목록 cursor/위치. 업무 상태 DB 쓰기 없음 |
| TRN-PRD-09 | 클라이언트 view_context | 연결필요목록 → 상품목록 | 연결(BEH-MAP)을 마치거나 뒤로. BR-017 연결은 판매자가 확인한 것만(BR-007) | 선택 상품/옵션·기간·필터·목록 cursor/위치. 업무 상태 DB 쓰기 없음 |
| TRN-PRD-10 | 클라이언트 view_context | 상품목록 → 판매옵션상세 | 할 일 줄(취소 요청·발송 기한 등)을 누름. BR-017 할 일은 상품·판매 옵션 이름으로 시작 | 선택 상품/옵션·기간·필터·목록 cursor/위치. 업무 상태 DB 쓰기 없음 |
| TRN-PRD-11 | option_cost_versions (화면 state는 그대로) | 판매옵션상세 → 판매옵션상세 | 공급가를 적거나 고침/비움. 0 이상의 안전 원 정수 또는 NULL | §14: CAS 뒤 실질 변경만 새 판·의존 root 전파. 같은 숫자/반복 비움에는 사건·판·시각 변화 없음(R67) |
| TRN-PRD-12 | 클라이언트 view_context | 판매옵션상세 → 판매옵션상세 | 음수·글자 등 잘못된 공급가를 저장. BR-018 저장할 수 없는 값 | DB 변경 없음. 음수/비숫자 입력은 오류 응답·UI 입력값 유지 |
| TRN-PRD-13 | 클라이언트 view_context | 상품상세 → 상품상세 | 왼쪽 목록에서 다른 상품을 누름. BR-017 판매 옵션이 둘 이상인 상품 | 선택 상품/옵션·기간·필터·목록 cursor/위치. 업무 상태 DB 쓰기 없음 |
| TRN-PRD-14 | 클라이언트 view_context | 판매옵션상세 → 상품상세 | 왼쪽 목록에서 다른 상품을 누름. BR-017 판매 옵션이 둘 이상인 상품 | 선택 상품/옵션·기간·필터·목록 cursor/위치. 업무 상태 DB 쓰기 없음 |

부작용의 원문은 [SERVICE_SPEC 부록 A](../SERVICE_SPEC.md)와 원장 해당 전이 ID다. 3·4·6절의 관계/불변식과 같은 transaction으로 반영한다.

거래 연결의 초대(BEH-LINK, TRN-LINK-01~08·12)의 저장 대조는 §19.29.5다. 거래 상대의 회신이 남기는 전이의 조건과 그때 함께 남는 전이는 §19.29.1이고, 상대가 행위자로 남길 수 있는 전이의 목록은 §19.29.4다.

### 5.12 BEH-DEVICE

허용 상태: 미등록 · 등록대기 · 연결됨 · 꺼짐 · 업데이트필요 · 회수됨. 근거: planning `BEH-DEVICE`.

| 전이 ID·근거 | 저장 열 | 허용 from → to | 사건·전제(원장) | 부수 저장·DB guard |
| --- | --- | --- | --- | --- |
| TRN-DEV-01 | runner_registrations.state | 미등록 → 등록대기 | [1단계에서 쓰지 않음, DEC-045] 웹 “실행기 연결”에서 등록 코드 받기. 대표(소유자)만. 코드는 1회용·10분 유효 | 2절 CAS/허용전이·tenant + 등록대기·code_hash/issued/expires(10분), 기존 미사용 코드 무효 |
| TRN-DEV-02 | runner_registrations.state + runner_devices.state | 등록대기 → 연결됨 | [1단계에서 쓰지 않음, DEC-045] 실행기에 등록 코드 입력. 코드가 유효하고 아직 쓰이지 않음. 1단계는 판매자당 실행기 한 대 — 이미 연결된 기기가 있으면 대표가 “이전 기기 연결을 끊어요”를 확인 | 2절 CAS/허용전이·tenant + 코드 소모/공개키·이전 기기 drain/회수 완료 후 새 기기 유효화·미회수 최대1·6.5 가입/연결 상태 검사 |
| TRN-DEV-03 | runner_registrations.state | 등록대기 → 미등록 | [1단계에서 쓰지 않음, DEC-045] 등록 코드 10분 경과. 코드 미사용 | 2절 CAS/허용전이·tenant + 만료 code_hash 폐기·등록미완료 상태, 기기 행 생성 없음 |
| TRN-DEV-04 | runner_devices.state | 연결됨 → 꺼짐 | [1단계에서 쓰지 않음, DEC-045] 하트비트가 기술 설계의 기준 시간 동안 없음. — | 2절 CAS/허용전이·tenant + heartbeat_at으로 꺼짐 판정·PC 작업 영향 수/에이전트대기 |
| TRN-DEV-05 | runner_devices.state | 꺼짐 → 연결됨 | [1단계에서 쓰지 않음, DEC-045] 하트비트 재개. 기기 키 유효·최소 버전 이상 | 2절 CAS/허용전이·tenant + 유효 key generation·최소버전 검사·대기 작업 재개 |
| TRN-DEV-06 | runner_devices.state | 연결됨 → 업데이트필요 | [1단계에서 쓰지 않음, DEC-045] 실행기 버전이 서버가 정한 최소 버전보다 낮음(접속 때 또는 최소 버전 상향 때). 진행 중인 한 건은 마침 | 2절 CAS/허용전이·tenant + min_version_seen·새 lease 금지, 현재 한 건과 확인 조회까지 종료 |
| TRN-DEV-07 | runner_devices.state | 연결됨 → 회수됨 | [1단계에서 쓰지 않음, DEC-045] 기기 목록 “연결 끊기” 또는 새 기기 등록. 대표만. 진행 중 쓰기 작업이 있으면 확인 조회(BR-003)까지 마친 뒤 | 2절 CAS/허용전이·tenant + 새 인수 차단→유효한 진행 쓰기 확인 drain→기기 키 세대/명령/허가/AI 회수, 제어 원장 내구 확인 전 완료 금지 |
| TRN-DEV-08 | runner_devices.state | 업데이트필요 → 연결됨 | [1단계에서 쓰지 않음, DEC-045] 업데이트 뒤 접속. 최소 버전 이상 | 2절 CAS/허용전이·tenant + app_version 갱신·새 lease 허용 |
| TRN-DEV-09 | runner_devices.state | 꺼짐 → 회수됨 | [1단계에서 쓰지 않음, DEC-045] 기기 목록 “연결 끊기” 또는 새 기기 등록. 대표만 | 2절 CAS/허용전이·tenant + revoked_at/key_generation 회수·다음 접속 거부 |
| TRN-DEV-10 | runner_devices.state | 업데이트필요 → 회수됨 | [1단계에서 쓰지 않음, DEC-045] 기기 목록 “연결 끊기” 또는 새 기기 등록. 대표만 | 2절 CAS/허용전이·tenant + revoked_at/key_generation 회수·새 등록코드 필요 |
| TRN-DEV-11 | runner_devices.state | 꺼짐 → 업데이트필요 | [1단계에서 쓰지 않음, DEC-045] 꺼져 있던 실행기가 다시 접속했는데 버전이 최소 버전보다 낮음. — | 2절 CAS/허용전이·tenant + runner_registrations 코드 상태·기기 키 세대·하트비트·버전·회수 |

시스템 회수 소비 경로(기획 전이 표의 ID/from/to·대표 수동 조건은 그대로 보존):

| 시작 사건·actor | 기존 기기 상태별 소비 경로 | 저장/검사 |
| --- | --- | --- |
| requestAccountClosure 또는 인증·배정된 KakaoUnlinkNotice, system actor·closure_request_id | 연결됨은 TRN-DEV-07의 drain/회수 효과, 꺼짐은 TRN-DEV-09, 업데이트필요는 TRN-DEV-10의 회수 효과를 시스템 종료 처리에서 소비 | 대표 버튼 조건을 웹훅 권한으로 바꾸지 않고 SCR-11 계정 종료 근거를 별도 기록. request의 device 단계/attempt·키/epoch/DB 밖 원장 적용으로 완료 판정 |
| 가입 미완료 user의 연결 해제 | seller/기기 없음은 정상, 기기 전이를 만들지 않음 | signup 세션/거래 신규 처리 차단·device_revoke_state=not_required. 가상 tenant/기기 생성 금지 |
| 같은 연결의 중복/늦은 콜백·재시도 | 같은 closure 처리 재생, 이미 회수된 기기에 새 전이 없음 | 새 연결 판 불명확 시 inbox ambiguous·자동 세대 이동 금지(6.6) |

부작용의 원문은 [SERVICE_SPEC 부록 A](../SERVICE_SPEC.md)와 원장 해당 전이 ID다. 3·4·6절의 관계/불변식과 같은 transaction으로 반영한다.


## 6. 경합·멱등·외부 쓰기와 복구

| ID | DB 구조·트랜잭션 경계 | BE/API·실행기의 책임 | 근거 ID |
| --- | --- | --- | --- |
| DB-TX-01 | command_receipts UNIQUE → 현재 상태/버전 검사 → 업무 변경+state_events+jobs+outbox_events+접수 결과를 같은 transaction으로 commit | 같은 멱등키 재요청은 기존 결과, digest가 다르면 충돌. PII 응답은 복제 저장하지 않고 결과 참조 | BR-003·013·TRN-PO-04·EVT-* |
| DB-TX-02 | 동일 Postgres 영속 jobs를 짧은 `FOR UPDATE SKIP LOCKED`로 선점, account_leases generation과 기기 실행 슬롯을 함께 획득 | 외부 API/브라우저 실행 중 DB transaction·행 잠금을 계속 잡지 않음. dequeue만 SKIP LOCKED, 업무 조회에는 사용하지 않음 | BR-006·016·ADR-0003 §3·R13·R20 |
| DB-TX-03 | 결과 반영은 `(seller,job,attempt,lease_owner,lease_generation,recovery_epoch,lease_expires_at>DB 검사 시각,state)`와 현재 기기 키 세대·회수 상태를 함께 검사 후 CAS | 만료·회수·옛 세대 결과 거부. 이미 시작한 쓰기의 확인 조회도 유효 임대/epoch와 confirmation_until 안에서만(6.2). 성공/부분성공은 대상별 기록 | BR-003·C-02·TRN-JOB-15~18 |
| DB-TX-04 | lease 만료가 외부 작업 종료 증거는 아님. `external_write_uncertain=true`인 계정에는 새 쓰기를 주지 않음 | 늦은 실행기의 외부 요청을 DB fencing만으로 취소할 수 없음. 정지/회수 확인·외부 재조회 후 재개. 외부 시스템의 exactly-once를 보장한다고 쓰지 않음 | BR-003·DEC-012·R13·R15 |
| DB-TX-05 | 송장 업무 key=`fulfillment_id+shipment_revision+operation_kind`. 동일 효과의 자동 미반영 재실행도 같은 key에 attempt 추가 | 미반영 확실할 때 confirmed_absent_retry_count<=1. 새 key로 예산 초기화 금지. 새 송장 수정은 새 revision이며 재조회 필요 | BR-003·010·TRN-JOB-17·TRN-ORD-26 |
| DB-TX-06 | 차수 전송 시 assignment·line·주문/클레임 최신 상태·버전을 잠금/검사, freeze+delivery job+이력을 원자 확정 | 외부 전달 전 재조회와 freeze 후 외부 전송 사이 취소 경합은 완전히 없앨 수 없음. 뒤늦은 취소는 출고 중지/긴급 경로로 처리 | BR-004·005·008 |
| DB-TX-07 | 포털 회신 grant+line 소속·locked_at·expires_at·client UUID 검사와 회신/이행 변경/outbox를 원자 처리 | 동일 UUID 다른 payload 거부. 사진 업로드는 완료 참조만, 미완료 객체는 정리 대상. 완료한 상품주문은 공급사 수정 거부 | BR-009·BEH-PO r7·FR-014 |
| DB-TX-08 | outbox는 commit된 event만 발행, event/topic 유일. notification 수신자별 유일성과 전달 cursor로 재연결 복구 | 중복 발행/소비를 허용하고 event ID로 중복 효과 억제. 판매자 read_at은 전달 성공과 다름 | DEC-017·FR-011·EVT-007·008 |
| DB-TX-09 | 수집 checkpoint는 operation별. 전체 페이지와 해당 범위 저장 성공 후 last_complete_until 이동 | 토스 날짜 필터 미확인 때문에 watermark만으로 변경 감지를 완료 처리하지 않음. 열린 주문 재조회·31일 창 분할·부분 실패 이어받기 | BR-006·TOSS_AND_PRODUCT_SYNC §1 |
| DB-TX-10 | 초안 확인/등록·자동 폐기·PII 파기는 같은 접수의 상태/version·기한을 직렬 검사. 전이/기준/파기 예정/이력/목록 알림 의도 원자 확정 | BE가 §9.3의 잠금 뒤 fresh DB 시각·경합/재시작/중복 처리 구현. 정리 배치 지연은 확인 유예나 파기기한 연장이 아님 | BR-013·DEC-035·TRN-INT-10 |

송장번호 key는 앞자리 0을 보존하고 허용한 구분기호만 정규화한다. 같은 번호를 carrier 차이로 우회하지 않는다. 확정 송장의 중복 방지 예약은 발송이 끝났다는 이유로 자동 삭제하지 않으며, 잘못된 송장 교체/무효화는 검사 사실과 actor를 남긴다. 과거 번호 재사용의 허용 기간은 아직 정의되지 않았으므로 임의 TTL을 만들지 않는다.

정상 상태의 UNIQUE/FK/CHECK/RLS 보장은 DB 소유다. 행 잠금 순서·deadlock/serialization retry·업무 idempotency·외부 호출·재조회·outbox 발행 코드는 풀스택 소유다. 전이 제약이 있어도 서비스가 서로 다른 transaction으로 나누면 원자성이 깨지므로, 통합 시험은 DB author와 풀스택이 함께 검증한다.

### 6.1 행위자와 멱등 범위

`command_receipts`의 UNIQUE는 `(seller_id,actor_type,actor_id,operation_kind,idempotency_key)`다. 같은 UUID라도 서로 다른 actor 종류/ID·operation은 다른 요청이며, 같은 범위에서만 digest가 같으면 기존 commandId·결과 참조를 반환한다. 경로 대상·의미 입력·최초 버전이 다른데 같은 키면 409다. 키 재생 때도 현재 권한·가림·epoch/세대를 먼저 검사하며 과거 권한/permit/token을 되살리지 않는다.

| actor_type | actor_id의 원본과 검사 | 적용 범위 |
| --- | --- | --- |
| owner | users.id, 해당 seller.owner_user_id와 일치·가입/현재 로그인 유효 | 대표 웹 업무 명령. sub나 세션 토큰이 actor ID가 아님 |
| portal_grant | portal_grants.id, seller/supplier/차수 또는 claim+item·본인 확인·잠금·만료 검사 | 공급사 회신/오프라인 재전송. grant가 다른 요청은 같은 actor로 합치지 않음 |
| runner_device | runner_devices.id, seller·키 세대·epoch·scope·회수 검사 | HTTPS Job/로컬 명령/AI 결과. actor ID가 같아도 옛 세대 재생은 권한 검사에서 거절 |
| public_form | order_forms.id, capability hash·선택 상품·만료/회수 검사 | 익명 구매자 form 제출. 구매자 계정/owner 권한을 만들지 않음 |

actor_type별 존재·tenant 관계는 하나의 다형 FK로 보장할 수 없다. P3는 저장 함수/제약 트리거로 실제 users+seller 소유/portal_grants/runner_devices/order_forms를 검사하고 일반 역할의 직접 receipt 삽입을 막는다. 독립 UUID FK 두 개가 소속을 보장한다고 보지 않는다. system 작업은 업무 key+jobs/outbox로 중복을 막고 공개 Idempotency-Key의 actor로 위장하지 않는다.

공개 form receipt의 actor scope는 **form ID + 제출 Idempotency-Key**이며 anonymous 구매자 계정을 가정하지 않는다. UNIQUE(seller_id,public_form,form_id,operationId,제출 키)는 동일 form의 같은 제출 재전송만 합친다. 다른 form은 같은 키라도 별개, 다른 제출은 새 키다. receipt를 안다고 다른 제출이나 PII를 조회할 권한은 없다.

T277-35/R69에서 `public_form + submitPublicOrderForm` receipt는 DB 발급 xid8·같은 form의 성공 접수·최소1행과 원자 완료해야 한다(§3.5). 공개 processing receipt 단독 commit·원 결과/지문/키/actor 변경·다음 transaction에서 행 추가는 거부한다. 실패는 receipt까지 rollback한다. 동일 key의 UNIQUE 경쟁자는 승자 commit 뒤 기존 결과를 재조회하고 digest 충돌을 BE가409로 처리한다. 승자 rollback이면 다음 요청이 같은 key를 새로 접수한다. 현재 capability/조회 범위 재인가 후 기존 참조만 재생하며 최신 매핑/표시가로 원 결과를 덮지 않는다. 인증/namespace 잠금/지문 비교·실제 HTTP 응답은 BE 책임이다.

포털 HTTP `Idempotency-Key = supplier_replies.client_request_uuid`는 요청 전체의 같은 UUID다. 여러 행 회신은 receipt 하나에 각 대상의 supplier_reply를 연결하며, 기존 draft.2의 `(seller,grant,UUID)` 한 행 UNIQUE를 그대로 쓰면 두 번째 정상 행이 막히므로 대상까지 포함한다. 구체적으로 발주 회신은 `(seller_id,grant_id,client_request_uuid,reply_kind,line_id)`, 회수 회신은 `(seller_id,grant_id,client_request_uuid,reply_kind,claim_id,order_item_id)`의 부분 UNIQUE·NOT NULL/XOR를 둔다. 다른 operation에서 UUID가 겹쳐도 업무 fact가 같은 경우는 중복 효과를 만들지 않는다. 검증 실패·성공 행 참조/현재 판은 receipt의 비민감 결과 참조에 남기고 성공 행 재전송은 다시 반영하지 않는다. 정확 RowReceipt 재생 저장 형식은 11.3의 API-KG-06 수렴 대상이다.

### 6.2 복구 세대와 쓰기 시작 허가

platform_control.recovery_epoch는 DB 밖 제어 원장의 **양수 bigint 적용 snapshot**이다. 같은 물리 타입/범위를 jobs.recovery_epoch(인수 전 NULL), job_attempts/account_leases/job_write_permits/runner_commands/human_checks/ai_claims.recovery_epoch 및 ai_tasks.claim_recovery_epoch(인수 전 NULL)에 적용한다. 기기 token의 epoch도 이 정수 발급값의 전달 표현이다. API 문자열은 정규식 `^[1-9][0-9]{0,18}$`와 값<=9223372036854775807을 함께 검증하고 선행0·부호·소수·지수·범위 초과를 거부한다. 문자열↔정수는 BigInt/정수 전용 codec만 사용하며 JS Number 경유·JSON 숫자 변환으로 정밀도를 잃지 않는다. API draft.3 YAML의 일반 ID 문자열 제약은 이 범위를 아직 표현하지 않는다(11.2.1).

복구 전 서버/스케줄러/outbox/외부 쓰기를 멈추고 DB 밖 원장에서 기존보다 큰 epoch를 내구 기록한다. 복구 DB의 적용값/원장 판과 회수·가림 재적용을 확인한 뒤에만 개방한다. 값 재사용/순환·옛 snapshot만으로 개방 금지, 최대값에서 증가 불가는 차단한다. 원장 불가·복구 중·DB 적용 불일치는 차단하며 위치/장애 보상/원자화는 기존 INFRA·API-KG-02/P3·P4 과제다. 새 저장 서비스를 선정하지 않는다.

R28(12/13 18:57 KST) 합의: 예약 단계에는 필요한 deadline_at만 저장한다. 인수 transaction은 DB 검사 시각·현재 정책/예산/기기/epoch를 재검사해 **현재 시도의 유한 not_after**를 jobs와 새 job_attempts에 저장하고 account lease의 같은 epoch와 연결한다. 브라우저는 유효 창 끝과 처리 기한 중 이른 값이며, 기한 없는 브라우저 읽기는 창 끝을 사용한다. 서버 API에는 창을 적용하지 않는다. 기한 없는 서버 읽기는 종류별 유한 상한을 KG-02에서 정해 인수 DB 시각에 더하되 **수치 확정 전 해당 읽기 인수/실행 금지**다. 쓰기는 실제 처리 기한 필수이며 상한이 없거나 이미 지났으면 실행 권한을 발급하지 않는다. lease 갱신은 not_after 증가/시도 변경을 허용하지 않는다. 새 인수/재시도는 새 attempt snapshot을 만들며 옛 attempt/permit을 덮지 않는다.

조회용 Job.notAfter는 키 필수·값 nullable(인수 전 null), 실행 권한인 JobLease.job.notAfter는 키 필수·비NULL UTC 시각이다. Job.confirmationUntil은 현재 attempt의 job_write_permits.confirmation_until이며 허가 전/읽기는 null이다. 이 의미는 R28 합의이나 지정 draft.3 YAML의 Job.notAfter는 아직 공통 required·비NULL이므로 조회/임대 schema 분리는 API 후속 수정 대상이다. 현재 YAML이 이미 일치한다고 보고하지 않는다.

쓰기 시작은 현재 receipt→job/attempt/lease·target 버전/관측·계정 격리/취소/송장 중복/업무 창/기한 검사→permit와 write_started_at·not_after snapshot 및 계정 불명 쓰기 방지 상태를 같은 transaction으로 확정한다. permit.id는 시도당 하나이며 별도 수동 승인이 아니다. 응답 유실은 같은 키로 같은 permit 접수를 확인한다. 재수신/lease 갱신은 두 번째 외부 호출 권한이 아니다. permit는 attempt의 동일 not_after/epoch를 복합 참조·전이 함수로 확인하고, `write_started_at < expires_at <= not_after`를 한 행 CHECK로 보장한다. 다른 행의 현재 권한까지 CHECK 하나로 보장하지 않는다.

startJobWrite 영속 접수 때 `confirmation_until = not_after + 5분`(현재 기술 기준·P3 실측 대상)을 저장해 한 행의 확인기한 상한도 강제한다. WritePermit.confirmationUntil은 발급 시 필수이며 현재 세대/유효 임대의 **이미 시작한 한 건 확인 조회만** 허용한다. 새 쓰기는 DB 시각<expires_at 및 <not_after·유효 임대·현재 epoch/기기를 모두 만족해야 한다. 확인 조회도 DB 시각<confirmation_until와 유효 임대를 검사하고, 갱신은 만료 전에만 가능하며 만료 임대를 되살리지 않는다.

임대/명령/사람 확인/AI 결과·멱등 재생 요청마다 현재 적용 epoch와 발급 epoch/기기·임대 세대를 검사한다. 옛 값은 RECOVERY_EPOCH_MISMATCH로 거부한다. WritePermit DTO에 epoch를 추가하지 않아도 permit→attempt/lease 귀속으로 검사한다. 확인기한/임대 만료 또는 모호한 외부 결과는 결과확인필요+external_write_uncertain으로 계정 새 쓰기를 차단하며 자동 재쓰기/재할당/재개하지 않는다. 실행 정지 확인·외부 재조회 뒤 BR-003의 동일 업무 key/최대1회 미반영 재실행 또는 판매자 확인 경로다. DB fencing은 이미 나간 외부 요청을 취소하거나 외부 exactly-once를 보장하지 않는다.

### 6.3 RunnerCommand와 사람 확인

로컬 명령은 `runner_commands`를 **먼저 commit**하고 기기 인증 HTTPS `listRunnerCommands`로 같은 ID를 조회·`completeRunnerCommand`로 보고한다. GET이나 WSS 수신 자체는 received/완료가 아니다. 결과 operation의 `outcome=received/completed/failed`만 서버 검증 뒤 기록한다. pending→received→completed/failed와 수신 보고 생략 시 pending→completed/failed를 허용하고, terminal 결과의 같은 내용은 재생·다른 내용은 충돌, received 재전송으로 상태를 되돌리지 않는다. 조회 중복·재접속은 새 ID를 발급하지 않는다.

`not_after` 정각부터 실행/진행 반영 불가이고 별도의 expired 상태 enum은 만들지 않는다. 상태가 pending/received여도 만료/대체/기기 회수·키 세대·epoch가 다르면 실행 불가다. 같은 유효 ID의 전송 재시도와 로컬 실행 재시도는 다르며, received 이후 실행 여부가 불명확한 공유 창을 자동으로 다시 띄우지 않는다. 늦은 완료를 새 명령/새 세대로 붙이지 않는다. 공유 창 완료는 UI 동작 결과일 뿐 전달 완료가 아니고, “보냈어요”·검증된 카카오 콜백은 별도 업무 사건이다. 허용 kind 밖 코드/URL/AI 지시문을 보관하거나 실행하지 않는다.

stable issuance_key는 공유이면 `share:<share_attempt_id>`, 세션 점검이면 scope+예약 발생분, focus이면 원 사용자 receipt/대상에서 정한다. UNIQUE(seller_id,issuance_key)는 기기 키/epoch가 바뀌어도 같은 논리 명령 행 하나를 가리킨다. 공유 명령의 추가 부분 UNIQUE는 share_attempt당 pending/received·미retire 한 개를 세대와 독립해 보장한다. 만료/복구/기기 교체만으로 이 index가 풀리지 않으며 옛 명령을 새 epoch로 복제/승격하거나 새 issuance key로 재포장하지 않는다.

기존 pending/received 명령이 만료/회수되면 실행 권한을 먼저 차단하고 감사 state/원 발급값은 보존한다. received 보고가 없다는 것만으로 미실행을 확정하지 않으며 pending도 실행 여부가 확인되지 않으면 effect_uncertain=true다. 불명확하면 실행 정지·실제 공유 창 결과/판매자 확인 등 근거를 수집하기 전 새 창을 열지 않는다. 정리 transaction이 retire_reason/retired_at을 기록해야 부분 index에서 해제되지만, 같은 stable key의 UNIQUE는 남는다. 새 명시적 사용자 공유 행동이 필요한 경우 새 share_attempt를 발급하고 이전 시도를 대체하는 업무 경로로만 진행한다. completed/failed를 사실 없이 덮거나 새 expired enum을 만들지 않는다.

session_check는 TECH_SPEC §3-4의 업무 창 안 작업 전 한 번 규칙으로 issuance_key를 잡고, 계정/작업 발생분을 같은 키로 중복 억제한다. focus 명령은 해당 human_check/Job/scope, 공유 명령은 해당 share_attempt/자산에만 귀속한다. 기기당 유효 실행 슬롯·계정 속도 예산을 로컬 명령이라는 이유로 우회하지 않는다. WSS는 TECH_REVIEW C-07대로 **연결 상태와 브라우저 Job 도착 신호만**이며 로컬 명령·PC 알림·AI 시작 신호를 추가하지 않는다. API draft.2 RunnerHint의 commands_available/notifications_available는 상대 계약 수정 대기다.

human_checks 요청과 Job 사람확인대기+state_event+PC 알림 outbox는 한 transaction이다. 웹 resume는 resume_requested만 기록하고, 동일 attempt/lease/기기/scope/epoch·DB 만료를 검사한 실행기 재검증 성공 후 resolved+TRN-JOB-13을 원자 반영한다. 실패/포기는 failed+수동 경로, 시간 초과는 TRN-JOB-14다. 사람확인 대기 상한은 미확정이며 30분을 규범값으로 고정하지 않는다. OTP·비밀번호·세션 쿠키·원문 화면은 저장하지 않는다.

카카오 콜백은 공식 인증+앱별 provider_event_id 중복 검사 뒤 현재 share_attempt의 tenant/대상·미대체·미종료·DB 시각<expires_at를 확인한다. delivery_attempts 영속 접수와 해당 업무 전이/이력/outbox는 같은 transaction이다. 중복/지난 시도/만료 콜백은 현재 차수를 바꾸지 않으며, 웹훅 접수 사실과 판매자 “보냈어요”를 confirmation_kind로 구별한다. batch 대상과 claim 대상의 활성 시도 UNIQUE는 NULL을 섞은 한 인덱스 대신 각각 `(seller_id,batch_id,kind)`와 `(seller_id,claim_id,kind)`에 `superseded_at IS NULL AND closed_at IS NULL`인 부분 인덱스로 둔다. 만료만으로 부분 인덱스에서 사라진다고 가정하지 않고 새 시도 발급 transaction이 이전 행을 supersede한다.

### 6.4 AI 원자 인수·재인수·예전 응답 차단

`claimAITask`는 등록 기기의 AI scope와 seller/localRunId/trigger를 확인한 뒤 task를 잠근다. state=대기·task 만료 전·현재 유효 인수 없음일 때만 generation을 올려 ai_claims 생성과 ai_tasks의 기기/시도/세대/만료/epoch snapshot·current_claim을 한 transaction으로 갱신한다. claim_generation은 0부터 단조 증가하는 비NULL counter이며 current_claim 관련 nullable 필드와 구분한다. 같은 접수 키는 같은 인수, 다른 요청의 유효 인수 경합은 거부한다. 인수와 ai_submissions UUID 멱등은 다른 보장이다.

인수 만료 전에는 다른 기기/시도가 재인수할 수 없다. 만료/종료 뒤에도 task=대기·task 미만료이고 **새 판매자 로컬 시작 요청**이 있을 때만 새 시도/세대로 재인수하며, 서버 timer/WSS가 AI를 깨우지 않는다. AI 임대는 Job/account lease와 독립이다. 기기 회수/복구로 무효인 옛 인수의 만료를 연장하지 않고 새 인증 뒤에도 다시 인수한다.

제출은 task·claim·attempt·기기·키 세대·claim generation·recovery_epoch·토큰 hash·DB 시각<claim/task 만료·현재 입력 판/후보를 함께 검사한다. 최초 스키마/값/가림 검증 통과 하나만 task CAS로 제안도착에 저장하고, 제안 도착+7일로 task 만료를 바꾼다. 다른 결과는 AI_PROPOSAL_CONFLICT, 옛 세대/재인수 전 응답은 거부한다. 서버는 후보 ID·양수 수량·토큰을 재검증하며 업무를 자동 확정하지 않는다.

검증 실패는 대기 유지+가린 오류 기록, 같은 유효 인수/localRunId의 1회 재호출만 실행기가 수행한다. 실패 횟수는 ai_submissions에서 확인하고 새 제출 UUID로 제한을 초기화하지 않는다. 실패 보고도 현재 기기/localRunId에 연결된 claim을 검사해 오래된 보고가 새 인수를 종료하지 못하게 한다. 프로그램 없음/한도/스키마 2회 실패 등 TRN-AI-07 뒤에는 다음 판매자 시작 전 자동 재호출이 없다. 정확 claim TTL·토큰 재수신 방식·로컬 IPC는 API 담당과 수렴하고 여기서 새 수치를 정하지 않는다.

### 6.5 가입 전 인증·동의·멱등·세션 교체

OIDC 거래는 state/nonce·거래 쿠키의 **hash**와 발급/만료/소비 상태를 oidc_login_transactions에 먼저 저장한다. callback은 거래 쿠키·state hash·DB 만료를 검사하고 pending→exchanging CAS와 consumed_at 기록으로 한 번만 소비한다. 동시/반복 callback은 KAKAO_CALLBACK_INVALID이며 token 교환을 두 번 시작하지 않는다. worker의 code 교환/서명·iss/aud/exp/nonce 검증은 DB 잠금 밖에서 수행한다. nonce는 ID token의 값 hash와 거래 hash를 비교한다. 교환 실패/응답 유실 후 같은 거래를 되살리지 않고 새 로그인 거래가 필요하다. 성공 시 검증된 sub/닉네임·연결 판·user/session 연결을 기록한다. 원 code/state/nonce/ID token·카카오 자격은 DB/로그/응답 본문에 저장하지 않는다. 거래/쿠키 TTL은 기존 API의 짧은 기간 요구를 따르며 새 숫자를 정하지 않는다.

seller_sessions는 signup/owner 두 종류다. signup은 가입 미완료 user·유효 연결·seller 없음이며 so_signup+X-Signup-CSRF-Token/Origin 검사 뒤 동의 제출만 허용한다. owner는 필수 동의·가입 완료·소유 seller/유효 연결이 모두 확인되고 종료 접수가 없는 경우에만 발급/사용하며 so_session+SellerCsrf/Origin으로 일반 업무를 한다. session_kind와 seller_id NULL/XOR는 row CHECK, 소유/현재 가입·연결은 FK+전이 함수/요청 검사로 보장한다. signup을 tenant seller로 위장하거나 owner 권한으로 암묵 승격하지 않는다.

`submitSignupConsents`는 seller 기준 command_receipts 대신 **signup_command_receipts(user_id,operation_kind,Idempotency-Key)**를 사용한다. user는 인증된 signup 세션에서만 결정한다. 선택 productUpdatesAccepted 생략을 false로 정규화하고 세 판/세 boolean·의미 입력을 digest에 묶는다. 같은 user/operation/키와 다른 digest는 IDEMPOTENCY_KEY_REUSED, 같은 요청은 동일 결과 참조다. seller가 commit 도중 생성돼도 receipt namespace/조회 key는 user로 고정된다. 기존 command_receipts의 seller_id NOT NULL/FK/RLS를 느슨하게 하지 않는다.

신규 요청은 user와 현재 연결/세션을 잠근 뒤 현재 서버 문서 판·요청의 세 판/값을 검증한다. 판이 다르면 CONSENT_VERSION_CONFLICT의 rejected receipt와 요청 판/값만 저장하고 유효 동의 사건/가입 완료를 만들지 않는다. 올바른 판이면 terms/privacy_processing/feature_news 세 항목 각각 action=agree 또는 **decline**을 사건으로 기록한다. 필수 false는 SIGNUP_CONSENT_REQUIRED(422)이며 세 사건+rejected receipt만 commit하고 seller/완료/owner session은 생성하지 않는다. 필수 true/선택 false 또는 생략은 feature_news=decline까지 기록하고 가입을 허용한다. withdraw는 이전 유효 agree를 철회하는 별도 사건이라 최초 미동의와 바꾸어 쓰지 않는다.

성공 transaction은 세 consent 사건·최신 필수 agree/현재 판 guard·seller 생성/소유 연결·signup_completed_at·새 owner session hash/참조·기존 signup의 replaced_at/replaced_by·succeeded receipt의 결과 참조를 **모두 한 번에 commit**한다. 성공 경로의 중간 저장/제약 오류는 전부 rollback하며, 앞 문단의 검증 거절은 사건/거절 receipt만 commit하는 별도 분기다. 동의·세션·seller의 참조가 순환하면 같은 transaction의 지연 FK로 마지막에 검증하며 무제약 상태로 개방하지 않는다. occurred_at은 서버의 검증 수용 시각이고 클라이언트 입력을 받지 않는다. recorded_at은 저장 시각이며 같은 transaction의 같은 사건 시각 또는 그 이후다. 필수 항목의 지정 판 최신 agree만 가입 guard를 만족하고 decline/withdraw는 불충족이다. 선택 미동의/철회는 가입을 막지 않는다.

commit/응답 유실 뒤에도 같은 user namespace를 사용한다. 매 재생에 현재 user/연결/가입/필수 동의·종료 차단과 인증 proof·Origin/CSRF를 재검사한다. 이미 교체된 signup 세션은 일반 동의/업무 권한을 잃지만, **원 만료 전·명시 회수 전**에는 원 source_signup_session_id에 묶인 동일 UUID/digest의 기존 receipt 확인만 허용한다. 새로운 키/다른 내용/신규 가입 전이는 금지한다. 현재 유효 owner 인증도 같은 user의 기존 receipt 확인에만 사용할 수 있다. 이 제한 조회가 새 owner 권한을 발급하지 않으며, owner 쿠키 응답을 받지 못했다면 새 카카오 로그인으로 검증된 완료 user의 새 owner session을 발급한다. 원 쿠키/CSRF를 receipt에서 복원하거나 저장된 평문 결과로 재생하지 않는다. 이 재생 경로의 HTTP 인증 문구/오류 투영은 API/BE 인계 사항이지 새 범용 조회 권한이 아니다.

로그아웃은 현재 owner 세션만 회수하며 카카오 연결/기기 등록을 유지한다. 가입 성공은 signup 일반 권한을 폐기하고, 연결 끊기/탈퇴는 해당 user의 signup/owner와 제한 receipt 확인까지 모두 차단한다. 현재 완료 시각만으로 폐기 세션이나 철회된 동의를 되살리지 않는다. 약관 본문/활성 판·재동의/재가입 허용 정책과 정확 TTL은 이번 계약에서 새로 확정하지 않는다.

### 6.6 계정 종료·카카오 콜백·기기 회수의 영속 처리

대표의 requestAccountClosure는 기존 tenant command_receipts(actor_type=owner)로 멱등 접수한다. user/현재 kakao_connection을 잠그고 UNIQUE(user,connection)의 account_closure_requests를 만들거나 기존 처리를 재사용하며, owner receipt 결과는 그 참조/accepted만 저장한다. 같은 연결의 연결 끊기/탈퇴/콜백이 병합돼도 최초 요청은 closure, 추가 owner 접수는 receipt 참조, 콜백 원인은 inbox, 실행 실패는 attempts에 남긴다. 접수 transaction에서 모든 user 세션·가입 재생 proof·이미 user 귀속이 확인된 OIDC 거래·새 Job/명령/AI 인수·기기 등록을 차단하고 runner.revoke_requested_at을 기록한다. 신원 미확정 OIDC 거래는 callback에서 user를 확인한 뒤 이 종료 차단을 재검사해 새 세션을 발급하지 않는다. API 202 AccountClosureReceipt는 accepted 사실이며 새 일반 명령 조회 권한이나 회수 완료가 아니다.

접수와 함께 해당 kakao_connections.state를 unlink_pending으로 두고, 외부 해제 사실을 확인한 단계에서만 unlinked/unlink_confirmed_at을 기록한다. 같은 연결의 중복 통지는 상태를 되돌리지 않는다. 이 연결 단계와 현재 연결 판 검사를 종료 완료 guard에도 포함한다.

worker는 request의 attempt_sequence를 CAS로 올려 단계별 account_closure_attempts를 추가한 뒤 잠금을 풀고 외부 호출/조회·drain·원장 적용을 수행한다. 같은 현재 sequence와 지정 user/연결 ID·판이 일치할 때만 결과를 반영한다. 과거 연결 처리 결과는 그 처리 감사에만 남기며 새 current 연결의 접근/세션 상태를 덮지 않는다. 실패/응답 불명은 request=retry_wait, 단계별 상태/가린 error code·next_retry_at 및 attempt 결과를 저장한다. provider 응답 불명은 provider_unlink_state=uncertain이며 현재 외부 사실을 먼저 확인한 뒤 필요한 같은 종료 절차만 재처리한다. 이미 해제됨 확인도 confirmed 근거다. DB 밖 원장 실패는 ledger pending을 유지해 재적용하며, 실패/재시작이 접근/새 선점을 재개하지 않는다. 재시도 간격/상한의 새 수치는 정하지 않는다.

기기 단계는 not_required/pending/draining/completed로 분리한다. 유효한 진행 쓰기가 있으면 기존 확인 조회만 drain하고, 확인 기한 초과/불명은 계정 격리를 유지한 채 실행 중지·키/임대/명령/AI 회수 근거를 남긴다. 기기 키 세대 회수와 늦은 결과 거부가 적용돼야 device_revoked_at/completed를 기록한다. 계정 종료는 provider_unlink_state=confirmed, device_revoke_state=completed 또는 not_required, ledger_apply_state=applied와 ledger_entry_ref/applied_ledger_revision 및 DB의 접근 차단·키 회수를 **모두 확인한 뒤에만** completed_at을 기록한다. user의 두 종료 시각이나 단일 provider 응답만으로 완료하지 않는다. 외부 원장과 DB를 하나의 CHECK/transaction으로 원자화했다고 주장하지 않는다.

KakaoUnlinkNotice에는 app_id/user_id/referrer_type만 필수이며 provider event ID·발생 시각·연결 판이 없다. group_user_token과 미지 필드는 업무 저장에 쓰지 않는다. 인증된 app_id와 문자열 user_id를 users.auth_subject로 대조한 뒤 알려진 user의 현재/종료 중 연결을 찾고 kakao_unlink_inbox에 수신 서버 시각·observed 연결 판·referrer_type를 기록한다. 수신 중복 key `(provider_app_ref,user_id,observed_generation,referrer_type)`는 우리 DB의 정규화 key이고 공급자 고유 사건 ID가 아니다. 배정 가능한 callback의 inbox 접수·동일 closure 참조/생성·현재 접근 차단은 한 DB transaction이다. 같은 연결에 배정된 inbox는 같은 account_closure_request를 참조하며 반복 콜백은 카운트/마지막 수신만 갱신하고 업무 효과를 다시 만들지 않는다. 알려지지 않은 user/다른 앱 요청은 대상 업무를 생성하지 않는다.

이전 연결 종료 뒤 새 연결이 확인된 user는 늦은 콜백과 현재 연결의 새 해제를 payload만으로 구별할 수 없다. 그 경우 assignment_state=ambiguous로 보존하고, 재확인 전 새 연결 판에 자동 배정/회수 완료·새 탈퇴로 확정하지 않는다. 기존 배정된 inbox/closure를 새 판으로 옮기지 않는다. 현재 연결 사실 재확인·운영 대조가 필요하며 불확실한 동안 인증/새 선점은 차단한다. 재연결 정책/확인 방법은 API/BE/기획과 후속 수렴하고, 없는 event ID/시각으로 순서를 추정하지 않는다. 이는 저장 모델만으로 제거할 수 없는 공급자 상관관계 한계다.

가입 미완료 user의 연결 해제는 signup 세션/거래/가입 receipt 신규 처리만 차단하고 seller/기기가 없음을 정상 취급한다. device_revoke_state=not_required로 저장하며 가상 seller/기기/tenant receipt를 만들지 않는다. 기존 완료·요청 중 연결의 콜백도 같은 처리로 재생한다. callback 200(내부 오류도 200)·3초 응답은 API 계약이며 업무 완료 증빙이 아니다. 영속 inbox 접수 뒤의 실패는 retry_wait/attempt로 재처리한다. DB 완전 불가로 영속 접수 자체가 실패한 경우에도 200일 수 있어 전달 보장을 주장할 수 없으며 운영 실패 관측·복구 후 외부 상태 대조가 필요하다. 새 큐/인프라나 공급자 재전송 보장을 발명하지 않는다.

계정 종료/웹훅은 원장의 기존 TRN-DEV-07/09/10을 소비하는 시스템 회수 경로로 연결하되 기획 전이 ID/from/to·대표의 수동 등록/회수 조건을 수정하지 않는다(5.12 별도 경로 표). 과거 감사·동의·업무 기록은 현재 접근과 분리하며 BR-009 가림/보관을 유지한다. 종료 요청을 전량 즉시 삭제나 새로운 보존 기간으로 해석하지 않는다.

### 6.7 차수를 보내는 시도의 업무 키와 결과 (T277-176)

한 차수를 두 번 이상 보낼 수 있다(TRN-PO-08·14). 시도마다 키가 달라야 하고, 결과를 다른 시도에 붙이면 안 된다.

1. **업무 키.** `purchase_orders.send_idempotency_key`는 차수에 고정하고 다시 보낼 때도 바꾸지 않는다. 실제 전송 Job의 업무 키(`jobs.idempotency_key`)는 그 키와 **전송중 진입 version**의 조합이다(예: `send_idempotency_key:전송중이 된 version`). 고정 키만 쓰면 두 번째 시도가 `jobs_seller_id_kind_idempotency_key_key`의 23505로 막힌다. 같은 시도를 두 번 넣는 것은 이 제약이 막는다.
2. **시도의 결과.** 전송중이 된 version을 `sendVersion`이라 하면, 바로 다음 판(`state_events.aggregate_version = sendVersion + 1`)에 기록된 TRN-PO-06이 그 시도의 전달 성공, TRN-PO-07이 그 시도의 실패다. 다음 판의 사건이 없고 차수가 `전송중`이면 **결과 미확정**이다. 뒤의 다른 시도 결과를 앞 시도에 붙이지 않는다.

| 전제 | 누가 지키나 |
| --- | --- |
| `send_idempotency_key`를 차수를 만든 뒤 바꾸지 않는다 | 서버. DB는 막지 않는다. 바꾸는 코드를 만들지 않는다 |
| 차수의 version은 전이마다 1씩 오르고 그 판의 사건이 반드시 있다 | DB(`batch_state`·`batch_event`). 1보다 크게 올리거나 사건 없이 올리면 23514다 |
| 1단계에서 전송중을 벗어나는 전이는 TRN-PO-06과 07뿐이다 | 서버. 전이 표에는 TRN-PO-09·18·28도 있어 DB는 막지 않는다. 1단계에서 쓰지 않는 전이다(DEC-041·044). 쓰기 시작하면 이 절을 먼저 고친다 |

`verify-dispatch-freeze.ts`의 DF06이 전송중 → 07 → 08 → 전송중 → 06에서 두 키가 다른 것, 같은 키의 23505, 각 시도의 결과를 확인한다. 두 규칙은 API 계약의 전송 시도 규칙과 뜻이 같다.

## 7. 조회 패턴과 인덱스 제안

아래는 실제 query shape를 위한 **후보**이며 성능 통과 판정이 아니다. tenant를 첫 경계로 하고 동순위에는 id로 안정 정렬한다. 상태 정렬의 순위는 코드/명시 식이며 상태 문자열 사전순에 기대지 않는다. 순위가 바뀌면 keyset cursor의 판을 바꾼다.

| 조회 ID·사용처 | 조건·정렬·페이지 | 후보 인덱스 / 원천 | 근거 ID |
| --- | --- | --- | --- |
| Q01 왼쪽 상품 색인·상품 홈 | seller, 활성상품, 검색/판매처/공급처, 긴급 먼저·상품명·id, keyset | products(seller_id,retired_at,name,id), sale_options(seller_id,product_id,id), exception_targets의 item→product JOIN. 임의 부분검색은 측정 뒤 별도 결정 | SCR-13·DEC-034·BR-017 |
| Q02 상품→옵션→판매처 판매 | seller+product/option, source, 마지막 관측 | sale_options(seller_id,product_id,id), mapping_rules(seller_id,sale_option_id) 활성 부분, listings(seller_id,sales_source_id,id) | FR-016·DR-015 |
| Q03 연결 필요·옵션명 변경 | 동일 권한·활성 조건·조회 snapshot → §3.2의 두 식별 영역별 표시줄 → 발견됨/제안있음 존재 판정 → 표시줄 정렬·페이지/전체 수 | 기존 listings(seller_id,mapping_state,observed_at,id)는 저장행 탐색용이며 표시줄 집계 보장 아님. 활성 rule exact UNIQUE와 raw 유사검색도 구분. 상세·정적 사례는 아래 Q03 보강 | BR-007·SCR-05·R110 |
| Q04 기간 판매 금액·취소/반품 | seller+paid_at 범위, product/option/source JOIN | orders(seller_id,paid_at,id), items(seller_id,order_id,id), items(seller_id,sale_option_id,order_id). 교환제외·미상 개수 파생 | BR-018·SCR-01·13 |
| Q05 통합 주문함·오늘 기한 | seller,source,이행상태/클레임,dispatch_due_at,id | items(seller_id,dispatch_due_at,id), fulfillment(seller_id,state,order_item_id), claims(seller_id,order_item_id,closed_at). 조합별 실행계획 비교 | SCR-02·FR-003 |
| Q06 차수 준비·상세 | seller,supplier,scheduled_at,state / batch별 lines·exclusions | batch(seller_id,supplier_id,scheduled_at) 부분 UNIQUE(§27.5), lines(seller_id,batch_id,id), exclusions(seller_id,batch_id,reason) | SCR-06·BR-008 |
| Q07 취소·반품 진행/할 일/종료 | seller,kind,closed_at,deadline_at,id | claims(seller_id,kind,closed_at,deadline_at,id), replies(seller_id,claim_id,recorded_at,id) | SCR-08·BEH-CANCEL·RETURN |
| Q08 예외 종류 칸·긴급 띠 | seller,열린 상태/category,urgent_at/due_at,id | exceptions(seller_id,category,urgent_at,due_at,id) 열린 부분, exceptions(seller_id,urgent_at,id) 긴급 부분. 원인 UNIQUE 별도 | BR-014·BEH-EXC |
| Q09 송장 중복 검증 | seller+tracking_number_key, carrier 보조 | shipments(seller_id,tracking_number_key), shipments(seller_id,carrier_code,tracking_number_key), reservation UNIQUE | BR-010·DEC-016 |
| Q10 Job 선점·기한·실행 이력 | available_at<=now,예약/재시도, 실행 scope, id keyset | jobs(available_at,id) 대기 부분, jobs(seller_id,deadline_at,id) 미완료 부분; attempts(seller_id,job_id,sequence) | DR-010·BR-006·016 |
| Q11 AI 대기·만료 / 접수 대기 | seller,state,expires/payment_due_at,id | ai_tasks(seller_id,state,expires_at,id), intakes(seller_id,state,payment_due_at,id) | BR-013·015 |
| Q12 포털 인증·회신 재전송 | token_hash, scope, 회신 UUID | grants(token_hash) UNIQUE; grants(seller_id,supplier_id,batch_id); replies 멱등 UNIQUE | BR-009·FR-014 |
| Q13 PC 알림 재연결·읽음 | seller,recipient,event cursor/read_at | notifications(seller_id,recipient_user_id,created_at,id), event 수신 UNIQUE; outbox(id) 미발행 부분 | DEC-017·FR-011 |
| Q14 가림·파일 정리·링크 만료 | mask_due_at/delete_due_at/expires_at<=now | recipients(mask_due_at,order_item_id) 미가림 부분; assets(delete_due_at,id) 미삭제 부분; grants(expires_at,id) 미회수 부분 | BR-009·DEC-024 |
| Q15 로컬 명령 재접속·사람 확인 | seller+device+key generation+epoch, pending/received·미retire, not_after>DB now / 미종료 관문 | runner_commands 기기/epoch/상태 조회 + 세대 독립 issuance UNIQUE·share_attempt 활성 부분 UNIQUE, human_checks(seller_id,runner_device_id,state,expires_at,id) | M2·C-02·04 |
| Q16 AI 인수·허가·복구 세대 | task 현재 인수 CAS / attempt별 permit / singleton epoch | ai_tasks PK·current_claim 복합 FK, ai_claims(task_id,generation) UNIQUE·기기별 만료 조회, job_write_permits(attempt_id) UNIQUE, platform_control PK | C-02·03 |
| Q17 PC Push·공유 시도·공개 접수 | 대표 활성 구독 / batch 또는 claim의 현재 시도 / capability hash·선택 목록·접수 | push(seller_id,user_id,revoked_at), 유효 구독 부분 UNIQUE와 발송 선점 부분 인덱스는 §21.2·21.7(예정), share의 대상+kind 활성 UNIQUE·expires_at, form token_hash UNIQUE, form_lines(form_id,position), intakes(seller_id,order_form_id,received_at,id) | C-04·FR-015 |
| Q18 동의와 로그인 | auth_subject 정확 일치 / user별 최신 종류·판·sequence / token hash | users(auth_subject) UNIQUE, consent(user_id,consent_kind,sequence DESC), seller_sessions(token_hash) UNIQUE·(user_id,revoked_at,expires_at) | SCR-11·C-04 |
| Q19 가입 전 멱등·세션/OIDC | user+operation+UUID / token·state hash / 거래 만료·미소비 | signup_command_receipts 업무 UNIQUE·(user_id,received_at,id), seller_sessions(token_hash) UNIQUE·(user_id,session_kind,expires_at), oidc state_hash UNIQUE·(expires_at,id) 미소비 부분 | B1·B2·M4 |
| Q20 계정 종료·콜백 재처리 | user+연결 판 / state·next_retry_at / inbox 배정·중복 key | closure(user_id,kakao_connection_id) UNIQUE·(state,next_retry_at,id), attempts(request_id,sequence) UNIQUE, inbox 수신 key UNIQUE·(assignment_state,next_retry_at,id), kakao_connections(user_id,generation) | M1 |
| Q21 미확인 자동 폐기·폐기 PII·비민감 기록 파기 | 통제된 tenant 선점, state/완료 여부, auto_discard_due_at/pii_purge_due_at/record_purge_due_at<=검사 시각, due_at+id의 안정 순서 | 후속 migration에서 각 기한+id 미완료 부분 index와 seller별 추적 index 비교. 여러 기한을 한 updated_at 시계로 대체하지 않음. 실제 분포/lock/정리량은 미측정 | DEC-035·§9·10.4 |

#### Q03 연결 필요 집합·페이지·전체 수 — T277-75/R110

1. 같은 판매자 권한·판매 경로/저장행의 기존 활성 조건(`retired_at` 등)과 조회 snapshot을 적용한 대상 저장행 집합을 정한다. 판매처 표시 이름이 같아도 다른 `sales_source_id`의 행을 섞지 않는다.
2. 그 집합을 §3.2의 외부 ID 있음/없음 영역과 정확값 키로 묶는다. `mapping_state`로 먼저 잘라 구성행을 잃거나 `source_listing_key`별로 페이지를 나누지 않는다.
3. 구성행 중 `mapping_state IN ('발견됨','제안있음')`인 행이 **하나라도 있는 표시줄**을 연결 필요 집합으로 정한다. 연결됨·재확인필요 행이 함께 있어도 그 줄은 한 번 센다. 재확인필요만 있는 줄, 연결됨만 있는 줄, 둘만 섞인 줄은 제외한다. 재확인필요의 기존 상품 아래 노출·매칭 필요 주문의 할 일은 유지한다.
4. SCR-05 연결 필요 목록·그 목록의 페이지·공통 뼈대의 “연결 필요 n개”는 이 동일한 표시줄 집합을 사용한다. 전체 수는 페이지를 자르기 **전**의 표시줄 개수다. 저장행 수·주문 수·현재 페이지 길이·활성 규칙 수로 대신하지 않는다. 주문 수는 표시줄의 영향 주문 수로 별도 표시한다.
5. 페이지는 표시줄 단위로 정렬·분할하며 같은 줄의 저장행이 여러 페이지로 갈라져 중복되거나 빠지면 안 된다. 목록·cursor·전체 수의 권한/활성 조건·필터·정렬·snapshot 기준은 같아야 한다. 연결 처리는 발견됨/제안있음 행이나 페이지에 표시한 대표 행만이 아니라 해당 기준에서 그 키에 속한 대상 저장행 전부를 의미한다. snapshot 유지·동시 갱신 검증·API 표현·연결 트랜잭션의 구체 구현은 API/BE 담당이 수렴한다.

아래는 지정 기획·저장 열·키·상태를 **문서로 정적 대조한 수용 사례**다. 실제 SQL 실행, DDL 변경, DB 시험이나 실행계획/성능 측정 결과가 아니다. 별도 표기가 없으면 같은 권한·활성 조건·snapshot이며 `발견됨`인 저장행을 전제한다.

| 대조 사례 | 기대되는 표시줄·전체 수/연결 의미 | 정적 대조 근거 |
| --- | --- | --- |
| 같은 seller/source·외부 상품 ID·옵션, `source_listing_key`만 다른 저장행 2개 | 1줄·전체 수 1, 연결 대상은 2행 모두 | 저장행 UNIQUE가 허용하는 복수 행을 §3.2 정확키로 묶음. 활성 규칙 UNIQUE가 저장행을 하나로 만들지 않음 |
| 외부 ID NULL인 직접/SNS/엑셀, 상품명 원문·옵션 정확값이 같은 저장행 2개와 다른 listing key | 1줄·전체 수 1, 이후 같은 정확값도 승인 연결 적용 대상 | 원문 두 열은 보존됨. 자동 재적용의 저장 모델 미충족은 §3.2 별도 후속 |
| 외부 ID NULL, 상품명 `감귤`/`감 귤` 또는 `ABC`/`abc`, 같은 옵션 | 각각 2줄·전체 수 2 | 상품명 원문 정확값을 정규화하지 않음 |
| 같은 식별 영역·상품 식별값, 옵션 `블랙/L`/`블랙 / L` 또는 `L`/`l` | 각각 2줄·전체 수 2 | 옵션 문자열 정확값 차이. 빈 옵션 `''`끼리는 같은 정확값 |
| 같은 키의 발견됨·제안있음·연결됨·재확인필요 4행 | 1줄·전체 수 1, 연결 대상은 4행 모두 | 구성행을 보존한 뒤 발견됨/제안있음 존재로 판정. 실제 연결 가능 여부는 저장 후속과 구분 |
| 같은 키의 재확인필요 행들만 있음; 또는 연결됨과 재확인필요만 있음 | 각 집합 0줄·전체 수 0 | 연결 필요 상태의 존재 조건 불충족. 기존 상품의 할 일 의미 유지 |
| 같은 상품 식별값·옵션이지만 seller가 다르거나 같은 seller의 source가 다름 | 서로 다른 줄. 다른 seller는 현재 권한 집합에 들어오지 않으며, 권한 내 다른 source는 각각 1줄 | seller/source 경계가 키와 조회 집합 모두에 있음. 같은 label로 합치지 않음 |
| 외부 ID `감귤`인 행과 외부 ID NULL·상품명 `감귤`인 행, 같은 seller/source·옵션 | 2줄·전체 수 2 | 외부 ID 영역과 상품명 원문 영역의 문자열 충돌을 분리 |
| 연결 필요 키 A/B/C에 각각 저장행 3/2/1개, 페이지 크기 2줄 | 첫 페이지 2줄·다음 페이지 1줄, 전체 수는 두 페이지 모두 3 | 6행을 세거나 페이지를 먼저 자르지 않음. 한 키의 구성행이 다른 페이지로 갈라지지 않음 |
| 같은 키의 발견됨 행은 권한/활성 조건 밖이고 대상 집합 안에는 재확인필요만 있음 | 0줄·전체 수 0 | 대상 저장행 집합을 먼저 정한 뒤 그룹·상태 존재 판정. 목록/전체 수가 같은 조건·snapshot 사용 |

표시줄 조회는 기존 원문 열을 소비할 수 있지만 원문 그룹화 인덱스 적합성·실제 부하와 전체 연결 저장은 미검증이다. 새 인덱스·제약·데이터 이관 필요성은 별도 작업에서 판단한다. 핵심 가치 끝 점검: 상품에 연결되지 않은 판매를 “연결 필요”로 보이고 그 자리에서 연결하는 P7을 따른다. 상품/판매 옵션/판매처별 판매의 구조와 금액 정책은 바꾸지 않는다.

FK 자식의 조회·삭제 검사 인덱스도 P3 DDL에서 확인한다. 초기에는 파티션·샤딩·별도 Redis·영구 집계 테이블을 넣지 않는다. DR-010 보존량·실제 일별 행 증가·VACUUM/삭제 부하를 확인한 뒤 분할 여부를 판단한다. 파티션을 도입할 때 전역 유일성과 FK가 깨지는지 별도로 검토한다.

## 8. 비밀·대표 이미지·파일

| 결정 ID | 저장 경계와 접근 | 복구·삭제 영향 | 근거 ID |
| --- | --- | --- | --- |
| DB-SECRET | connection/supplier 업무 행은 credential_ref만. 비밀 본문은 격리 credential_secrets의 KMS envelope 암호문. 앱 일반 조회 역할은 암호문도 읽지 못하고 커넥터 역할만 접근 | 해제/갱신은 ref generation 회수·이전 세대 거부. 서버 토큰 발급·refresh 정책은 API 담당. failed credential은 영구 저장 안 함 | DR-009·BR-011·R13 |
| DB-NO-SECRET | 판매처 비밀번호·OTP·브라우저 쿠키·AI API 키/구독 토큰·AI 설정 폴더는 DB/객체/로그에 저장하지 않음 | 전용 Chrome 세션과 Mac 기기 개인키는 서버 백업 대상 아님. 기기 회수가 Chrome 세션 삭제를 뜻하지 않음 | DEC-004·005·025·BEH-DEVICE |
| DB-SECRET-RESTORE | 암호문 DB 백업에는 wrapped DEK도 있으므로 행 삭제만으로 과거 백업의 암호학적 파기가 되지 않음 | DB 밖 회수/가림 원장을 복원보다 먼저 대조하고 이전 credential generation을 차단. 공급자 토큰 폐기·키 회전 여부는 DevOps 확인. 7일 넘는 수동 snapshot/export 금지 또는 동일 파기 정책 | BR-009·011·R13 |
| DB-IMAGE | image_assets에 thumbnail_object_key(비공개 객체 key)와 original_url(외부 원 주소) 모두 보관. products.representative_image_id로 대표 지정 | 원본 링크 만료와 썸네일 실패는 독립. thumbnail 미생성은 NULL+상태/기본 이미지, 성공한 기존 썸네일을 0/빈 값으로 덮지 않음. 서명 URL 자체를 영구 저장하지 않음 | 작업 카드 ⑤·DR-015·BR-017 |
| DB-FILE | 사진·양식·업로드·발주서·가린 증거는 file_assets 참조. DB에 base64·원본 바이너리 저장 안 함. 자산별 seller·purpose·PII 여부·관련 order_item 목록 | 민감 파일은 매번 권한 검사하는 서버 경유 다운로드, 짧은 서명 URL은 썸네일만. 만료/가림 때 객체 버전·미완료 업로드·로컬 임시본·캐시도 같은 정리 경계 | BR-009·DEC-029·DR-010·R26 |
| DB-CAPABILITY | seller_sessions/OIDC 거래/AI·Job lease/form/grant/등록 코드는 hash 또는 안전한 검증 참조만. signup receipt는 세 판/값·digest·비민감 결과 참조, 종료/inbox는 단계·연결 판·가린 결과만. Push endpoint·p256dh·auth는 worker만 암호화·복호화하고 전달 역할만 암호문을 읽는다. 푸시 전용 KMS 키와 행마다 키 참조를 쓴다(§21.5, 구현·키 생성 전) | 원 state/nonce/code/쿠키/CSRF/카카오 token/group_user_token·종료 응답 전문을 receipt/event에 복제하지 않음. 현재 인증/동의/연결/세대/만료 재검사. 세션 원 토큰 유실은 새 OIDC 로그인, 기타 일회 자격 재수신은 API-KG-02 | B1·M1·M4·BR-011 |

썸네일 저장소 공급자·버킷·CDN·TTL은 인프라가 정한다. URL의 query에 자격값이 있으면 original_url에는 안전한 주소만 저장하고 필요 credential은 별도 참조한다. 원 주소만으로 재수집할 수 없으면 실패 상태를 보이며 URL 안에 비밀을 보존하지 않는다.

## 9. 보존 기간·가림·삭제

이 절은 PR #4의 BR-009·DEC-024·DEC-035를 저장 계약으로 구체화한다. 정책 결정은 확정이며 법률 자문·실제 법령/판매처 의무 확인이나 DB 구현 완료를 뜻하지 않는다. 가림/파기는 화면 표시나 soft delete만이 아니라 운영 원본과 복호화 가능한 사본의 실제 제거다. 보존 주기와 권한 만료·AI TTL·업무 시간/속도 예산은 서로 다른 시계다.

| 대상 | 기준 시점·보존/정리 규칙 | 저장 열·구현 경계 | 근거 ID |
| --- | --- | --- | --- |
| 수취인 이름·연락처·주소·PII 메모 | 발송처리완료+30일, 열린 클레임이면 최종 종결+30일. 이행중단+30일도 적용 | dispatched_confirmed_at/stopped_at·claims.closed_at 근거로 mask_due_at 재산정. masked_at은 실제 완료 증거. **가린 주문의 이름·연락처·주소는 클레임이 새로 와도 다시 받지도 보이지도 않는다(TRN-ORD-32).** 교환 재발송의 주소는 새 재발송 건이 받아 자기 기한을 따른다. 그 기한의 시작은 §19.29.11. 기존 기록 보존 시계 초기화 금지 | DEC-008·024·BR-009·TRN-ORD-32·33 |
| 발주 포털 | 상품주문 송장반영중부터 그 행 수정 금지, 마지막 행 종료 즉시 전체 읽기 전용·종료+7일 만료 | fulfillment.portal_locked_at, batch.completed_at, grant.locked_at/expires_at. 미완료 행만 쓰기 | BEH-PO r7·TRN-PO-26·27 |
| 회수 전용 포털 | 해당 claim 종결+7일까지, 한 상품주문·회수/도착/검수/사진만. 수취인 정보 없음 | purpose=return,claim_id,order_item_id,expires_at. 기존 발주 grant 재개 금지. 종결 전에는 종결 기준 만료시각 NULL | DEC-024 r7 |
| 업로드 원본·사진·진단·PII 로그 사본 | 그 주문의 가림 시각보다 오래 보관 안 함. 일반 로그에는 처음부터 PII 없음 | asset_order_items로 대상 추적, delete_due_at. 민감 원본을 감사 JSON으로 복사하지 않음 | BR-009 r7 |
| 여러 주문이 든 발주서·화면 증거 | 파일 내 주문 중 가장 이른 가림 시각에 파일 전체 삭제, 이후 내려받기 사실만 유지 | shared asset delete_due_at=min(대상 mask_due_at). 가린 사본 재생성·접근만 차단한 보관 없음. 지운 뒤 내려받음/보냄 감사 사실만 유지 | BR-009 r7 기술 설계 질문 보강 |
| 거래 상대의 회신 글·검수 사진 가운데 이미 가려진 주문에 뒤늦게 온 것 | 열린 클레임이 모두 끝난 뒤 마지막 종결+30일. 그때까지 A만 봄 | §19.29.3. 주문의 가림 시각과 5년 기한은 바꾸지 않음 | BR-009·DEC-024·R255 3번 |
| 거래 상대가 올렸지만 회신에 붙지 않은 검수 사진 | §19.29.3의 `unused_delete_due_at`. 클레임이 열려 있어도 지움 | §19.29.3. A에게 보이지 않음 | R251 |
| 카톡 파일 공유 임시 발주서 | 판매자 “보냈어요” 뒤 실행기 임시 파일 삭제 | local_temp_ref,deleted_at. 전송 취소/실행기 종료·재부팅 잔여 파일 정리 기준은 인프라와 수렴. 공급처가 받은 사본은 우리 삭제 범위 밖 | DEC-029·TRN-PO-28·29 |
| AI 일감·제안 | 미처리 대기는 일감 생성+7일, 도착 제안은 제안 도착+7일. 만료 시 입력/제안 본문 미보관 | expires_at,state=만료,redacted_input/validated_proposal=NULL. proposal_arrived_at으로 상태별 기산점 구분, 만료 사실·비민감 ID만 감사 | TRN-AI-05·06·BR-015·R25 |
| 확인필요 미확인 초안 | 생성+7일에 자동 폐기와 판매자 목록 알림. 직접 입력/엑셀 오류행·공개 제출/붙여넣기 모두 현재 확인필요인 초안에 적용 | created_at 불변·auto_discard_due_at, state/version·seller_confirmed_at 검사. TRN-INT-10, 확인/결제/주문 생성은 §9.3의 경합 규칙 | DEC-035·TRN-INT-10·SCN-INT-10·JRN-005 |
| 폐기된 직접/SNS 접수의 구매자 PII | 수동 폐기·미입금 폐기·7일 자동 폐기 모두 폐기 기준+30일에 이름·연락처·주소 파기. 폐기 시 발주대상 제외, 주문 사실·금액은 남김 | 최초 폐기 사건/시각·정책판 고정. intake_lines.encrypted_recipient, intakes.encrypted_original_text, PII 메모·파일/사진 등 같은 PII 복사 경로 제거. 미상 금액은 NULL 유지, 등록 주문을 새로 만들지 않음 | BR-009·DEC-035·TRN-INT-05·06·10 |
| 결제대기 직접/SNS 접수 | 입금 기한 기본48시간·판매자 설정 기한 초과 폐기 유지. 이미 확인된 결제대기는 미확인7일 규칙으로 폐기하지 않음 | payment_due_at·seller_confirmed_at·discard_reason. TRN-INT-06의 기한 초과(`DB 시각 > payment_due_at`)와 TRN-INT-10의 7일 도래(`>=`)를 구별 | DEC-013·BR-013·TRN-INT-06 |
| 기기 등록 코드·인증 참조 | 등록 코드10분·1회용. 연결 해제/기기 회수 시 해당 자격 즉시 사용 금지 | code_hash 만료·소모; revoked_at·generation. 실제 과거 감사 이력의 보존 기간은 별도 | TRN-DEV-01~03·07~10·BR-011 |
| 가림 뒤 남은 주문 기록 | 상품·금액·날짜·처리 내역(송장·이행·클레임·단계/공유 사실 포함)은 가림 기준+5년 뒤 파기. 폐기 접수의 남은 사실·금액도 해당 | 상품 마스터를 주문 기록과 함께 삭제하지 않음. 주문별 snapshot·참조 자식·state_events 등은 §9.2·10.4의 제한 파기 경로. 불변 기록/기술 TTL은 새 면책·무기한 예외가 아님 | FR-012·DR-010·BR-009·DEC-035 |
| 판매자 탈퇴 시 전체 데이터 | 탈퇴 효력 기준+30일에 전체 파기, 개별 PII/5년 기한보다 빠르면 이를 상한으로 사용. 백업은 그+7일 | users.withdrawn_at·탈퇴 요청·계정 종료 완료는 서로 다름. 효력 사건의 식별/재가입 귀속·user 인증/동의 기록과 seller 범위 연결은 GAP-11 미정으로 분리(§9.1·10.4). 기간 자체는 확정 | BR-009·DEC-035·GAP-11 |
| 마지막으로 홈을 연 때와 이번 안내 | 판매자마다 하나만 두고 덮어씀. 탈퇴 효력+30일 전체 파기에서 삭제 | `seller_home_visits`. 연 기록을 쌓지 않으므로 따로 지울 기한이 없음. `sellers`보다 먼저 지움(§28.7) | BR-026·DEC-035 |
| 알림·전달 기록(웹 푸시 발송 기록 포함) | 생성+30일(확정, SERVICE_SPEC "웹 푸시가 끊겼을 때와 발송 기록", PR #153). 업무 예외/단계 기록은 이 TTL로 지우지 않음 | notification_deliveries를 먼저 지우고 notifications를 지움. 끝난 구독 행은 그것을 가리키는 발송 기록이 지워진 뒤 정리(§21.9). event 재생·클라이언트 재접속 창은 API와 수렴 전 | DEC-017·R25·R26 |
| outbox·접수 멱등키·실패 상세 | 정확한 기술 TTL 미정. 미완료/미확인 외부 쓰기 멱등키를 단순 TTL로 제거하지 않되, 이번 주문/탈퇴 파기 상한을 넘겨 보관하는 예외로 쓰지 않음 | 업무 파기 전 활성/불명 효과와 receipt 재생·재수집 차단의 참조 정리를 수렴(§10.4). expires_at을 새 정책으로 정하지 않음 | DB-TX·BR-003·DEC-035 |
| 허가·임대·RunnerCommand·human_checks | 실행/확인 권한 만료와 감사 행 정리는 다름. permit의 expires_at/confirmation_until·command.not_after·human_check.expires_at을 DB 시각으로 검사 | 만료 후 권한 재생 금지. 미확인 외부 효과/명령 dedup 기록은 TTL만으로 제거하지 않음. 사람 확인 evidence는 원 주문 가림 시계, 비민감 사건은 DR-010 정책과 연결 | C-02·04·BR-003·009 |
| AI 인수·제출 metadata | task의 대기/제안 7일 본문 정리를 연장하지 않음. claim은 task보다 늦게 유효할 수 없음 | 만료 시 redacted_input/후보 표시 snapshot/validated_proposal 제거, 토큰 hash 사용 중지. 비민감 task/세대/거절 사실만 감사, 거절 AI 원문 미보관 | C-03·TRN-AI-05·06 |
| share_attempt·공유 관련 파일 | 발급 유효기간은 파일/portal grant의 현재 권한 안에서 서버가 제한하며 정확 시도 TTL은 API 수렴 대상 | 만료·대체 시 현재 업무 반영 금지. 메시지/링크에 PII·원 capability 비저장, 파일은 다중 주문 최솟값 가림/카톡 임시본 즉시 삭제. 내려받음/보냄 사실은 비민감 감사로 유지 | C-04·BR-009·DEC-029 |
| Web Push 구독 | 동의 후 사용, 삭제/회수/공급자 무효 응답/서버 종료(키 종료·유출·소실, 복원, 로그아웃, 계정 종료) 후 전달 중지·민감 구독값 제거. 401·403과 일시적인 KMS 오류는 값을 보존(§21.4). 끝난 행은 그것을 가리키는 발송 기록이 지워진 뒤 정리. 유효 구독의 정기 정리 기준은 없음(§21.10) | 구독을 지워도 notifications/업무 예외를 지우지 않음. notification_deliveries에는 비민감 대상 참조만 남기고 비밀값을 복제하지 않음. PC 알림 30일은 구독 수명이 아님 | C-04·DEC-017 |
| 공개 주문서·공개 제출 | form의 명시 만료/회수 시 접근 차단, 기본 만료는 정책 미정. 접수 이후는 이번 intakes/주문 보존 시계 | 선택 상품 목록·제목·capability hash와 수취인 입력을 분리. form 만료가 접수/PII 삭제를 뜻하지 않고, 생성+7일 자동 폐기가 form의 기본 TTL을 정하지 않음 | C-04·BR-013·FR-015·DEC-035 |
| 카카오 식별자·닉네임·동의·세션·OIDC 거래 | 종료 접수 시 모든 세션/거래/제한 receipt 재생 차단. OIDC state/nonce·쿠키 hash는 발급/만료/소비 lifecycle, 정확 TTL은 새로 정하지 않음 | 동의 agree/decline/withdraw·세 판/값·서버 시각 이력과 비민감 거래 실패만. source session/receipt FK의 replay/감사 필요 기간을 확인한 후 정리, 평문 자격 미보관. BR-009/기존 정책 외 보존 확대 없음 | B1·B2·M4 |
| 백업/PITR·객체 버전·수동 snapshot | PII 가림/폐기 PII 파기·5년 기록 파기·탈퇴 전체 파기의 **각 원래 기준 기한+7일 이내** 잔존 종료. 새 백업/복원/복사로 재기산 금지 | 구글 클라우드로 재설계 중인 인프라(T277-20)의 백업 보존 설정으로 충족, 특정 기능명에 종속하지 않음. DB·PITR 로그·객체 모든 버전/복제·snapshot/export/임시본 포함, 실제 복원 뒤 §9.4 수행 | BR-009·DEC-035·R31·GAP-07 |
| 가입 전 receipt·계정 종료/inbox/attempt | 미완료/외부 결과 불명/원장 미적용·가입 결과 접수 기록은 단순 TTL 삭제 금지. 탈퇴+30일 전체 파기와 필요한 참조 정리는 G11-C로 수렴 | user·연결 판·동의/요청 키·가린 code·원장 적용 참조만, 원 자격/PII 응답 전문 없음. 종료 처리 완료가 즉시 전량 삭제를 뜻하지 않으며 불변 감사를 무기한 보존하는 예외도 아님 | B1·M1·BR-009·DEC-035 |

탈퇴+30일 전체 파기는 DEC-035로 결정됐다. 아직 정해지지 않은 탈퇴 효력 사건·재가입 귀속(GAP-11)과 운영 실행 승인/실행 계획을 구별한다. 법령·판매처 약관 우선순위는 기존 BR-009 그대로이며, 법적 보존 목적의 별도 사본·유예·클레임을 이유로 한 전체 파기 자동 연장은 이번 정책에 없다.

### 9.1 기준 시각·대상·기한 계산

저장은 UTC `timestamptz`, 업무 달력/사례 표시는 `Asia/Seoul`이다. 7일·30일은 기준 instant에서 각각 7×24시간·30×24시간이며 자정/업무 시간 창으로 반올림하지 않는다. 5년은 한국 달력의 5주년 같은 시각(2월29일은 대상 연도의 2월 말일)로 계산해 UTC로 저장하며 365×5일로 바꾸지 않는다. 스케줄러 실행 창·간격은 BE/인프라 소유이고 기간을 늘리는 근거가 아니다.

| 시계 | 기준 사건·산식 | 금지되는 치환/미정 |
| --- | --- | --- |
| 미확인 자동 폐기 | 초안 최초 생성 `intakes.created_at + 7일 = auto_discard_due_at`. 현재 확인필요·seller_confirmed_at NULL 대상 | received_at·updated_at·AI 제안 도착·오류 수정/재시작으로 재기산 금지. 자동 폐기와 AI 만료는 각기 수행 |
| 폐기 PII | `discarded_at + 30일 = pii_purge_due_at`. 수동 TRN-INT-05는 DB가 수용한 실제 사건 시각, 시간 조건 TRN-INT-10은 생성+7일, TRN-INT-06은 초과 판정의 기준 payment_due_at | 최초 폐기 event/정책판을 고정. TRN-INT-06의 실제 판정은 `DB 시각 > payment_due_at` 유지. 자동 폐기 유효 기준과 늦은 처리 recorded_at 분리, 재실행/지연으로 새30일 부여 금지 |
| 등록 주문 가림 | 발송처리완료의 dispatched_confirmed_at 또는 이행중단 stopped_at +30일. 열린 클레임이면 가림 보류·최종 claims.closed_at+30일 | 열린 클레임 생성/종결은 기존 재산정 규칙 유지. 링크 만료+7일이나 포털 재발급을 가림 기준으로 삼지 않음 |
| 비민감 기록5년 | 위 **정책상 가림/PII 파기 기준 기한**을 retention_base_at으로 고정하고 +5년=record_purge_due_at. masked_at/pii_purged_at은 실제 처리 증거 | 늦은 가림 실행·파일 재시도·복구로 5년 종료를 늦추지 않음. 후속 claim으로 기존 PII 가림 기준이 적법하게 바뀌면 그 근거/판을 함께 추적, 단순 수정으로 초기화 금지 |
| 탈퇴 전체30일 | 확정된 탈퇴 효력 사건 T가 있으면 `T+30일=account_purge_due_at`. 각 대상의 유효 파기 기한은 기존 기한과 이 값의 최솟값 | T가 요청 requested_at인지 users.withdrawn_at인지 종료 completed_at인지 아직 수렴 안 됨. 카카오 연결 끊기/disabled_at을 탈퇴로 간주하거나 재가입으로 원 기한을 지우지 않음(G11-C) |
| 백업 잔존7일 | 각 대상의 유효 가림/파기 기한 D에 대해 `D+7일`까지 모든 복원 가능한 사본에서 잔존 종료 | 실제 작업 성공 시각+7일, 백업 생성/복원 시각+7일로 연장 금지. +7일은 운영 원본의 추가 보관 허용이 아님 |

기준 자료가 NULL/누락이면 이관 시각을 기준으로 채우지 않는다. 기획판/전이 ID가 붙은 최초 사건과 원 데이터를 대조해 복원하고, 유일한 근거를 정할 수 없는 행은 건수/원인과 함께 검토 대상으로 남겨 후속 구현 개방을 막는다. 미정인 탈퇴 효력만 독립 보류하며, 이미 결정된 자동 폐기/PII/5년 시계를 함께 중지하지 않는다.

### 9.2 저장·소유 경계와 파기 증거

아래 이름은 후속 migration의 **논리 열/관계 후보**다. 첫 스키마의 실제 열/제약·migration checksum과 대조해 정확한 물리 배치를 정하되 의미는 유지한다.

retention_policy_revision은 변경되지 않은 문자열 `r7-draft-2026-12-12`만으로 구분하지 않는다. BR-009 판2·DEC-035와 승인 기획 merge commit `0776dbd003daa893ecd7e5cfa9039e180c916485`를 추적 가능하게 고정한다. DB 계약 draft.6 판과 실행한 migration revision도 파기 증거에 연결한다.

| 대상 | 추가/연결할 저장 요구 | 정리 범위·완료 증거 |
| --- | --- | --- |
| intakes/lines | auto_discard_due_at, 최초 discarded_at/discard_event_id, pii_purge_due_at/pii_purged_at, retention_base_at/record_purge_due_at, retention_policy_revision | encrypted_recipient·원 대화/메모와 원본 자산의 연결. 등록된 intake 사본은 연결 주문의 더 이른 PII 시계를 따르며 접수 사본을 우회 보관처로 쓰지 않음 |
| order_items/recipients·이행/claims | 기존 mask_due_at/masked_at에 근거 이행/claim/event와 기획판 연결, retention_base_at/record_purge_due_at | 가림 후 복호화 값 NULL 제약 유지. 주문 사실/금액/단계 참조까지 파기 범위에 포함, 불변 event/receipt/시도/회신이라고 면제하지 않음 |
| file_assets·membership | asset_order_items 외 접수 전용/엑셀 공용 원본도 소속 추적 가능하게 연결, delete_due_at 근거/정책판·객체/로컬별 정리 결과 | 파일에 든 모든 대상의 PII 기한 중 최솟값에 **전체 파일 삭제**. 사본 재생성 없음. object_key/local_temp_ref NULL만으로 성공 표시 금지, 객체 모든 버전·미완료 업로드·캐시·임시본 삭제 확인 |
| 직접 전달 파일 판·받은 기록(§23, 계약만) | 새 기간 없음. 원본은 위 file_assets 규칙, 판·받은 기록은 차수의 5년 규칙 | 원본 파기 뒤 판 번호·받은 시각과 사람·든 주문 ID·내용 hash만 남음(§23.10) |
| 제한 정리 실행 기록 | 대상 종류/비민감 ID·정책판·기준 사건/기한·단계·시도 결과/오류 code·실제 완료/재적용 시각, 중복을 억제할 안정 identity | 같은 대상+파기 종류+기준 사건의 완료 사실 재사용. 원문/이름/주소/원 요청 payload 복제 금지. 부분 실패도 남기며 DB 처리와 객체/원장 처리 완료 구별 |
| 판매자/user 연결 | 확정 후 탈퇴 효력 사건 참조와 account_purge_due_at, 기존 user/연결 판/종료 요청 관계 | seller 소속 데이터와 user 인증/동의·DB 밖 원장의 파기 범위 및 재가입 귀속은 G11-C 수렴 후 확정. 정책의 ‘전부’를 상품/업무 데이터만으로 축소하지 않음 |

운영용 파기 증거는 원래 주문 사실을 계속 보관하는 별도 장부가 아니다. 복구 차단에 필요한 최소 비민감 대상/기한/판만 DB 밖 원장과 연결하고, 원장 자체의 종료/정리·백업 잔존 창도 인프라/API/DB가 수렴해야 한다(GAP-07·11). 새 무기한 감사 보존을 만들지 않는다.

### 9.3 확인·폐기 경합과 반복/지연 작업

1. 확인·결제·등록 경로와 자동 폐기는 같은 intake와 필요한 부모/자식을 일정한 순서로 잠그고, 잠금 뒤 fresh DB 시각으로 현재 state/version·확인 여부·기한을 검사한다. 긴 transaction의 시작 시각이나 UI를 열어 둔 시각을 쓰지 않는다.
2. 7일 직전 확인이 먼저 원자 확정되면 결제대기/등록됨으로 진행하고 TRN-INT-10은 더 이상 적용하지 않는다. 정각부터 여전히 확인필요·미확인이면 자동 폐기가 우선이며, 배치가 늦어도 확인/등록을 허용해 유예를 만들지 않는다. 폐기된 행에 늦은 AI/결제 응답이 와도 등록 주문을 만들지 않는다.
3. 자동 폐기는 state/version CAS와 TRN-INT-10 event, discarded_at=auto_discard_due_at, 정책판·PII 파기 예정, 목록 알림 outbox를 한 transaction으로 확정한다. occurred_at/state_changed_at은 그 유효 기한, recorded_at은 실제 반영 시각으로 구별한다. 한 번 확정한 전이/event·알림 의도는 재시도 때 복제하지 않는다. outbox 전달 재시도는 기존 event identity를 재사용한다.
4. PII 파기는 해당 접수/주문의 현재 정책·클레임·탈퇴 상한을 잠금 뒤 재검사한다. DB 민감 값 제거와 파기 상태/제한 이력을 원자 반영하고, 외부 객체/DB 밖 원장 단계는 내구 진행 상태로 연결한다. 외부 작업 중 DB 잠금을 유지하지 않으며, 부분 성공 뒤 재시도는 미완료 단계만 수행한다. 가림과 claim 생성의 경합도 같은 부모 잠금 규칙을 소비한다.
5. 재시작/지연은 안정된 due_at+id 순서/단계별 checkpoint로 누락 없이 재개하며, 선점 실패를 완료로 기록하지 않는다. 이미 기한을 넘겼다면 즉시 미완료 파기를 재개하고 원래 기한 위반/지연을 기록한다. 접근 차단은 실패 중 보호 수단일 뿐 실제 파기 완료가 아니며, 실패·지연은 기한 연장 사유가 아니다.

### 9.4 실제 복원 뒤 재파기·객체·백업 잔존

DevOps는 DB/PITR/객체를 격리 복원하고 웹·다운로드·스케줄러·outbox·외부 쓰기를 개방하지 않는다. DB 밖 최신 회수/가림/파기 원장과 복구 epoch를 먼저 대조한 뒤, 복원된 DB의 원래 기준 사건/정책판·현재 DB 시각으로 기한을 다시 계산한다. 복원 지점 이후 발생한 폐기/파기와 판매자 전체 파기 대상도 원장에서 재적용하며, 원장을 검증할 수 없으면 개방하지 않는다.

`restore_reapplied_at` 같은 표시만 쓰고 끝내지 않는다. 복원된 PII·이미 5년이 지난 주문/자식/단계 기록·확정된 탈퇴 전체 대상과 객체 버전/복제/로컬 임시본을 **실제로 다시 제거**하고, 재적용 시각·대상 건수/누락0·객체 삭제 결과·정책판·원장 적용 판을 남긴다. 새로 생긴 백업/PITR/export에도 삭제 전 데이터가 남아 원래 D+7일을 넘지 않는지 확인한다. 원장에 없는 미확인 초안도 원 created_at+7일에 도달했다면 자동 폐기/후속 PII 파기를 계산하며, 복원 시각부터 7일/30일을 새로 주지 않는다.

검증된 재파기·객체/백업 잔존 상한·현재 자격/외부 효과 대조가 끝난 뒤에만 §10.2의 읽기 검증/승인된 쓰기 재개로 넘어간다. 신규 클라우드의 백업 보존 설정 값과 실제 복원 시험 증거는 인프라/DevOps 산출물이며, 이 문서가 그 구축/시험을 대신하지 않는다.

## 10. 첫 마이그레이션 순서·되돌리기·엔진 인계

### 10.1 P3 첫 PR의 적용 순서

기획 BR의 적용 대상은 첫 출시 이후 계정이며 기존 운영 데이터가 있다고 가정하지 않는다. 시범/기존 DB가 발견되면 P3에서 revision·중복·NULL·고아·현재 소비자를 먼저 조사하고 자동 reset/복사하지 않는다.

| 순서·식별자 | P3에서 만들 파일/적용 내용 | 확인·중단·복구 | 근거 ID |
| --- | --- | --- | --- |
| M01 기반 | migration history, users/동의 이력/종류별 세션/OIDC 거래/가입 receipt/카카오 연결/종료 요청·attempt·inbox/sellers, platform_control, 권한 역할, 공통 키·기획 판 | 빈 DB만 적용, 기존 DB revision이 다르면 중단. epoch bigint 초기값은 제어 원장과 맞춤·user 경계 FK/회수 완료 guard 함께 검증, 앱/worker 아직 미연결 | DB-KEY·DB-OWNER·C-04 |
| M02 참조·상품 | sources/connections/격리 secrets/기기, suppliers, 제품·옵션·SKU·구성·일정·목록·규칙·이미지 | source·tenant·부모 소속 UNIQUE/FK·원문 비교 검증. 비밀·기기 키는 fixture 값만 | DR-003~005·009·015 |
| M03 업무 | 주문/PII 분리·이행·발주·송장·claim·포털·접수·공개 form/선택목록·AI task/claim/submission·예외 | 최초 상태/허용값·교환 유일성·부분잠금·가림 일시 검증. 실제 외부 연동은 꺼짐 | 부록 A·BR-003~015·C-03·04 |
| M04 원자 처리 기반 | jobs/targets/attempts/lease/write_permits/human_checks/runner_commands/share_attempts/checkpoint/typed receipts/events/outbox/알림/Push 구독·자산 membership | 상태 함수·허용전이·CAS·복합 FK·유일성·RLS·최소권한을 함께 구현. 순환 참조는 후속 FK 추가 뒤 이 단계 안에서 검증. 운영 payload/seed 없음 | DB-TX·C-02~05·FR-012 |
| M05 검증·앱 연결 | 대표 분포 fixture로 clean install, 이전 revision upgrade, schema diff, 동시성·정리·복구 리허설 | 실패면 새 writer/스케줄러 개방 금지. ORM push/reset로 migration 대체 금지 | db-schema·BR-003·009 |
| M06 운영 적용 | 승인된 runbook·복구 지점·앱 호환표·migration checksum을 DevOps에 인계 | 오너 승인 후 DevOps 실행. 새 코드 읽기 확인→읽기 수집→명시적 허용 후 외부 쓰기. DB author는 운영 실행 안 함 | 역할 경계·DEC-003 |

DDL 파일은 이 작업에서 만들지 않았다. `products↔schedule`, `fulfillment↔shipment`, `claim↔replacement`처럼 서로 참조하는 테이블은 선행 테이블을 만든 뒤 참조 열/FK를 추가하고 M04 완료 전에 검증한다. 임시로 FK 없는 채 앱을 연결하지 않는다. P3에서는 선택 migration 도구·정확한 엔진 마이너·실행 명령·시간/lock 예상·중단 기준을 실제 프로젝트 구조에 맞춰 기록한다. 이미 적용한 migration은 편집하지 않고 후속 migration으로 고친다.

### 10.2 되돌리기·복구

| 상황 | 처리와 안전 경계 | 실행자·근거 ID |
| --- | --- | --- |
| 빈 격리 DB의 최초 구축 실패 | 실제 적용 이력 확인 후 transaction rollback 또는 새 격리 DB 재생성. 운영 데이터가 없음을 확인한 환경만 | DB author 로컬 · M01~05 |
| 운영 최초 적용 뒤 아직 쓰기 없음 | 이전 앱이 새 열/상태를 해석하는지 확인. 호환되면 앱 되돌림+확장 구조 유지, 파괴적 down은 기본 경로 아님 | DevOps · DB-STATE·M06 |
| 신규 주문/회신이 이미 저장됨 | 데이터가 있는 테이블 drop/down 금지. writer 정지 후 roll-forward 교정, 데이터 손실이 있는 restore는 오너 결정 | DevOps·개발 총괄 · BR-003·009 |
| PITR restore | 새 DB 인스턴스를 네트워크 격리 상태로 복구. 스케줄러·outbox·외부 쓰기 정지, 옛 lease/기기 session/접수 상태를 그대로 재개하지 않음 | DevOps · R13·DB-TX |
| restore 뒤 다시 열기 | DB 밖 epoch 증가·복구 차단→회수/가림/파기 원장과 platform_control 적용 판 대조→§9.4의 PII/5년 기록/확정 탈퇴 대상·객체 실제 재파기 및 각 백업 잔존 상한 검증→현재 외부 상태·불명확 작업 대조→옛 명령/permit/AI claim 폐기·새 임대/기기 세대→읽기 검증→승인된 쓰기 재개. 자동 재할당 없음 | DevOps 실행·풀스택 reconciliation · C-02·BR-003·009·011·DEC-035 |
| 이미 외부에 보낸 발주/송장 | DB restore나 schema down은 외부 발송을 취소하지 않음. 외부 사실과 비교하고 같은 업무 key 재사용·판매자 판단 경로로 | 풀스택/판매자 · BR-003·004·012 |

자동백업7일·PITR, RPO5분·RTO2시간은 **인프라 제안·미실측**이다. DB 계약은 이 목표를 성능/복구 보장으로 승인하지 않는다. 데이터뿐 아니라 KMS 접근·회수 원장·객체 수명·외부 상태 reconciliation까지 포함한 복구 시험에서 실측한다.

### 10.3 인프라에 넘기는 DB 요구

이 표의 RDS/인스턴스/AZ 수치는 **이전 인프라 후보의 관찰 기록**이다. T277-20이 구글 클라우드 기준으로 재설계 중이므로 현재 구축 사양으로 소비하지 않는다. 엔진 능력·데이터 수명·복구 차단 요구만 유지하며 새 배치/지원 버전/용량은 인프라가 재수렴한다.

| ID | 필수 능력·초기 추천의 수용 범위 | 확인할 점 | 근거 ID |
| --- | --- | --- | --- |
| DB-ENGINE-01 | RDS PostgreSQL17 계열 후보 수용. exact minor는 구축 시 지원 버전으로 핀. transaction·FK·UNIQUE·CHECK·부분 index·RLS·JSONB·timestamptz 필요 | ORM·migration 도구 선택은 TECH_SPEC 수렴, 앱 superuser/owner 금지 | DB-KEY·STATE·RLS·R13·R20 |
| DB-ENGINE-02 | 같은 Postgres의 영속 Job·짧은 SKIP LOCKED·CAS·lease, 별도 Redis 없는 초기안 수용 | 큐 선점·가림 배치가 업무 조회를 막지 않게 batch/transaction/연결 수 제한. 외부 호출 동안 잠금 유지 금지 | BR-006·016·DB-TX-02 |
| DB-ENGINE-03 | 서울 단일AZ db.t4g.small 2GiB·gp3 20GiB는 PoC 시작 용량 후보 | 생산 처리량·가용성 보장 아님. 행 증가/인덱스/WAL/백업 여유·CPU credit·메모리/연결 수·VACUUM 지연 측정 필요. MultiAZ/증설 선택은 인프라·오너 | R13·Q01~20 |
| DB-ENGINE-04 | 전송/저장 암호화, 분리 키 권한, DB 비공개 네트워크·접속 제한·격리 restore. 새 인프라의 백업 보존 설정으로 각 유효 가림/파기 기한+7일 잔존 상한 충족 | credential/PII 열 접근, 객체 모든 version·snapshot/export/PITR 로그의 잔존 종료, restore 이전 회수/가림/파기 원장 위치·가용성·실제 재파기 증거 필수 | BR-009·011·DEC-035·R31 |
| DB-ENGINE-05 | 관측: 가장 오래된 대기 Job·lease 초과·쓰기 결과불명·outbox 지연·가림 backlog·보존 위반·DB 연결/lock·저장량 | 로깅에 수취인/토큰 제외. 장애 알림은 운영용, 판매자 알림 PC 채널과 구분 | DR-010·BR-003·009·DEC-017 |

draft.2의 엔진 기술 참고 링크는 [PostgreSQL17 SELECT](https://www.postgresql.org/docs/17/sql-select.html), [제약조건](https://www.postgresql.org/docs/17/ddl-constraints.html), [RDS PITR](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_PIT.html)다. T277-07에서는 지정 계약 입력의 문서 대조만 수행했으며 엔진 동작/현재 인프라 사양을 새로 검증하지 않았다. 다른 행/외부 시스템 상태를 CHECK 하나로 보장하지 않으며 실제 복구 시간은 P3/P4 실측 대상이다.

### 10.4 draft.5 첫 스키마 뒤 보관·파기 후속 migration 인계

이번 PR은 DB.md만 바꾸며 초기 migration·packages/db·scheduler/repository/query/transaction·API·INFRA·워크플로·seed/fixture를 작성하지 않는다. 첫 스키마 T277-16은 **draft.5 경계를 유지**한다. 카드로 받은 후보는 `packages/db/migrations/20261213133000_initial.sql`, 전용 PG17.12 M05 진행 중이라는 조사 답이며, 병합/공유 DB 적용/구현 검증 증거로 단정하지 않는다. 시작 시점에 열린 첫 스키마 PR은 없었다. **확정 PR/커밋·migration revision/checksum·검증 기록을 받은 뒤** 아래 차이를 다시 대조하는 것이 후속 물리 작업의 선행조건이다.

| 순서 | 후속 migration의 구체적 변경·선행조건 | 검증·복구·담당 |
| --- | --- | --- |
| R01 기준 고정/조사 | 첫 스키마 확정 revision·배포 환경별 적용 이력/checksum 고정. intakes.created_at/state_changed_at·최초 폐기 state_events의 occurred_at/recorded_at/transition_id/policy_revision, recipients/이행/claim 시각, 파일 소속/객체 잔존·건수·NULL·고아 조사 | 기준 drift/중복 폐기 사건/근거 누락이면 중단. 카드 조사 답을 그대로 backfill 근거로 쓰지 않음. DB 작성자 조사·개발 총괄 배정 |
| R02 호환 확장 | §9.2의 폐기 기준/event·각 기한·정책판·실제 PII 파기/복구 재적용·단계별 정리 결과를 추가. order_items/폐기 intake의 5년 기한과 접수 원본/공용 파일의 소속 관계 보강. TRN-INT-10 허용 전이/guard·시스템 actor·원자 event/outbox 경로 수용 | 기존 PII NULL 제약·tenant/FK·상태 version 불변식 보존. 초기 migration 편집 금지. 한 행 CHECK로 타 행 claim/확인 경합을 보장하지 않음. rollback은 새 소비자 연결 전 확장 구조 유지 |
| R03 backfill/색인 | 최초 사건→불변 기준/판→기한 산출 순서로 안정 PK·작은 배치/checkpoint 이관. Q21 기한별 미완료 부분 index와 seller별 index, 참조 자식 정리 index를 실제 분포로 평가. 기준 없는 행은 별도 대조 | 중단/재개/재실행·동시 신규 쓰기에서 기준 덮어쓰기0, 누락0. 기존/신규 writer 호환과 lock/WAL/시간/용량 측정 후 기한 NOT NULL/제약 검증 범위 결정. 이관 시각으로 기한을 채우지 않음 |
| R04 제한 파기 경로 | 일반 앱은 업무 행 직접 DELETE·이력 수정 불가 유지. cleanup의 기존 제한 UPDATE만으로는 5년/전체 파기를 못 하므로, 검증된 대상/정책판/도래 기한에만 작동하는 제한 함수/역할과 실행 증거를 설계. 아래 참조 정리 순서 및 순환 FK 해소를 명시 | 임의 seller 입력·미도래/타 tenant 삭제·일반 앱 DELETE·불변 event 임의 수정 거부 시험. 포괄 DELETE/BYPASSRLS/무조건 CASCADE로 우회하지 않음 |
| R05 BE/API·인프라 수렴/전환 | BE가 새 기준 열을 기록하고 §9.3의 확인/자동 폐기·가림/claim 경합, 지연/재시작/외부 객체 단계 처리 구현. API는 폐기 사유/목록 알림·가린/삭제된 결과·재전송 receipt 동작 수렴. 인프라/DevOps는 원장/객체·백업 상한/복구 runbook 소비 | 이 계약의 7잡 녹색을 실제 DB 실행 통과로 쓰지 않음. DB+BE의 아래 인수 사례와 소비 revision 확인 후 기능 개방. 새 스케줄러/쿼리/트랜잭션 코드는 별도 담당 PR |
| R06 탈퇴 범위/기준 수렴 | 기간은30일 확정, 효력 사건과 user↔seller↔연결 판·재가입 귀속 및 원장 정리(G11-C)를 먼저 결정. 그 결과로 account_purge_due_at·전체 참조 범위를 제한 경로에 연결 | requested_at/withdrawn_at/completed_at/disabled_at 자동 치환 금지. 탈퇴 경로 미정은 R02~05의 독립 보존 구현을 막는 이유가 아니며, 미정 탈퇴 파기 실행은 차단 |
| R07 실행 인수/운영 | 빈 DB+첫 확정 revision upgrade·checksum/drift, 신구 writer, 강제 중간 실패·기한 정각·윤일/UTC, 참조/권한, 객체 부분 실패, 격리 실제 restore 후 재파기·백업 잔존을 시험한 파일/runbook 고정 | 물리 작업 후 별도 오너 승인으로 DevOps 운영 실행. 파기 전에는 writer 전환 복귀/확장 유지, 파기 뒤에는 roll-forward만 기본. 삭제 데이터 복원을 정상 rollback이라 부르지 않고, 승인 restore도 §9.4 재파기 전 개방 금지 |

**참조 정리 순서의 설계 요건:** 대상별로 (1) 현재 접근/신규 쓰기와 원천 재수집을 차단하고 해당 범위의 미확인 외부 효과/활성 Job을 담당자와 대조 → (2) 대상별 파일/객체 정리를 내구 진행 상태로 연결 → (3) outbox/알림·receipt 결과/공유/명령·시도/허가/lease·회신·상태 이력 등 참조 자식 → (4) shipment/reservation·claim/replacement·po_lines/assignment·이행·recipient·intake_lines/등록 연결 → (5) 도래한 order_item/intake·비어 있는 order/차수·자산 참조를 정리한다. 이는 물리 SQL 실행 순서의 확정본이 아니며 R01의 실제 FK graph로 위상 순서/순환 참조를 검증해 명시한다. 열린 외부 효과가 있음을 자동 보존 연장 사유로 삼지 않고, 기한을 충족할 처리/차단 경로를 개방 전에 수렴한다.

차수·공용 파일·공유 event/receipt가 다른 미도래 주문을 참조하면 다른 주문의 사실을 조기 파기하지 않으면서 도래한 주문의 사실/금액/연결이 남지 않도록 관계를 분리한다. PII 공용 파일의 전체 삭제 최솟값 규칙은 계속 우선한다. 불변/순환 FK 때문에 가능한 제한 UPDATE/관계 분리와 필요한 DELETE를 별도 검토하고, 삭제 후 고아·도래 대상 잔존0을 검증한다. 5년 기록 파기는 현행 catalog 상품/옵션을 삭제하는 작업이 아니며, 탈퇴 전체 파기에서만 확정 범위의 catalog/user/인증/비밀/원장까지 마지막 부모 순서로 포함한다. 재수집이 이미 파기한 기록을 되살리지 않게 할 대상 식별과 최소 제어 근거의 종료도 BE/API/인프라가 함께 수렴한다.

**인프라 KG-08 전달 문장:** “기획 PR #4의 BR-009·DEC-035와 DB draft.6 §9·10.4로 폐기+30일 PII·미확인 생성+7일 자동 폐기·가린 기록5년·탈퇴+30일 전체 파기·각 백업+7일의 정책/저장 계약이 명시됐으며, KG-08의 정책 미정은 해소 대상이고 후속 migration·백업 설정/실제 복원 재파기 시험과 GAP-11은 미완료다.” 인프라 파일/항목을 이 PR에서 변경하지 않으며, main 병합 후 코디네이터가 근거를 전달한다.

### 10.5 T277-26 물리 후속·R35 제한 인수

개발 총괄 R35(`msg_9d8575041403`, 조정자 전달 `msg_4d9e07b14173`)는 **단일 대상·명시 FK로 완전히 분리되는 경로의 구현/검증과 불명 경로의 `55000` 차단**을 T277-26 DB PR 인수 경계로 승인했다. 아래 제한과 T277-27 후속 관문을 남기는 조건이며, 정책 기한·R31의 기존 승인이나 과거 검증/운영 이력을 바꾸지 않는다. 공유 JSON/등록 접수 행의 분리 계약·최소 증거/DB 밖 원장 종료를 이번 구현에서 대신 확정하지 않는다.

후속 파일은 `packages/db/migrations/20261213143000_order_retention.sql`이다. 최초 `20261213133000` 및 보안 `20261213140000`을 보존하며 실제 revision/checksum·R01~07 대조·명령/시험/미실행은 [T277-26 검증 기록](../db/T277-26-verification.md), 승인 대상·실행/중단·복구는 [DevOps 메모](../db/T277-26-runbook.md)에 둔다. source migration→실제 catalog의 schema/security snapshot·Kysely 타입으로 투영한다.

| 대상 | 현재 구현과 제한 |
| --- | --- |
| 저장 시계/전이 | 최초 생성+168시간, 최초 폐기 사건/유효 기한+720시간, 정책상 가림/PII 기한의 한국 달력5년. 원 사건 근거·정책판을 보존하고 지연/복원으로 재기산하지 않음. PII의 현재 가림 시계와 최초 기록5년 시계를 분리. 가린 주문의 PII는 다시 받지 않음(TRN-ORD-32, §9 표) |
| 7일·30일 경로 | 부모 잠금 뒤 fresh DB 시각·상태/확인 재검사, TRN-INT-10/event/outbox 원자성·구 writer/기한 후 확인/결제/등록 차단. 기한 뒤 수동 폐기 요청도 원래 자동 폐기 시각을 우선 적용해 PII 기한을 늦추지 않음. DB PII 제거와 객체 진행 단계는 별도이며 전체 객체 파기 완료를 DB 값 NULL로 추정하지 않음 |
| 파일·단계 identity | 파일은 현재 원 사건의 기한을 재검사하고 DB PII 제거 transaction에서 기준을 고정한 뒤에만 cleanup의 객체 준비/완료를 허용. 열린 claim의 미완료 세대에 과거 저장 기한을 적용하지 않음. 고정 뒤 원본 교체/새 대상 연결을 차단. 같은 기한의 다른 종결 사건은 정렬 원 사건 ID 해시로 PII 단계 identity를 구분하고 등록 접수 원본의 첫 PII 기한은 주문의 기한과 분리 |
| 제한 기록 primitive | owner 전용 `so_purge_record_primitive`: 도래 대상·정책/명시 FK 집합·객체/외부 효과를 검사하고 자식/빈 부모를 원자 정리. 미도래 공유 자식/현재 상품 마스터는 보존. 불변 이력/동결 line DELETE 예외는 owner의 현재 transaction 삭제 집합에만 허용 |
| 공개 전체 기록 파기 | cleanup의 `so_purge_record`는 **항상 `55000`**. private primitive의 실행 권한을 앱/cleanup에 주지 않음. 증거 종료 계약이 없는 상태에서 5년/전체 파기 기능을 개방하지 않음. primitive 시험 통과와 기능 개방을 같은 판정으로 쓰지 않음 |
| 공유/귀속 불명 | 미도래 자식 흡수, 공유 등록 intake 행의 주문별 귀속, 집합 밖 비어 있지 않은 receipt 응답/outbox/share 본문(같은 tenant의 다른 업무 본문도 보수적으로 포함), 미분류 PII 자산, 객체 삭제 미확인, 활성/불명 외부 효과·열린 claim·공유 활성 Job은 `55000`. 가림 완료 뒤 추가된 주문 자산의 세대 귀속이 불명인 경우에도 `55000`(이미 파기한 접수 원본 사본은 고정 원 기한 사용). 추정 분리·임의 JSON 절단/금액 복제 없이 중단 |
| 증거 종료·탈퇴 | 최소 단계 증거에는 원 주문 사실/금액/PII를 복제하지 않고 새 TTL/무기한 보존을 정하지 않음. 공유 분리/최소 증거 및 외부 원장 종료는 **T277-27**(T277-26 뒤, 운영 배포 준비 전 보류 작업). `so_purge_account`는 GAP-11 효력/재가입 미정으로 `55000` |

위 `55000`은 **도래 대상 누락/기한 위반 차단**이며 정상 파기 성공/보존 연장으로 기록하지 않는다. 실패 시 중간 삭제 rollback·미도래 공유 자식 보존·성공한 제한 집합의 고아/도래 대상 잔존0을 구분해 검증한다. T277-27 관문을 이유로 독립적인 7일 자동 폐기·30일 PII 경로를 함께 멈추지 않는다.

DB 직접 SQL/경합·격리 합성 dump/restore와 API/BE/객체/백업의 실제 통합은 구분한다. 최신 외부 원장·실제 객체 모든 버전/실행기·PITR/백업 잔존 상한·운영 실행은 미실행이다. 신규 writer 소비 revision과 실제 통합 검수, T277-27/GAP-11, 운영 승인을 이 DB PR의 제한 인수로 해소했다고 처리하지 않는다.

draft.7/R49 교정: 보관 migration의 명시107개 FK는 지연 **NO ACTION**이다. 같은 transaction에서 부모를 삭제한 뒤 같은 키를 재삽입해 최종 FK가 유효하면 통과할 수 있으며 즉시 RESTRICT와 다르다. 과거 파일을 수정하거나 FK를 재생성하지 않고 후속 catalog COMMENT로 설명을 교정했다. 계정 종료 owner receipt는 집합에 이미 포함돼도55000으로 보호한다. 신규 권한/시각/소비자 인계는 §12.6을 따른다.

## 11. 계약 대조·Known Gaps·검증

§11.1~11.2.1은 **T277-07 당시의 입력/대조·검토 증거**다. T277-13의 API draft.3 전체 대조는 §11.2.2, 당시 미정/검증은 §11.6에 보존한다. 보존 정책의 현재 입력/검증은 §11.7, 현재 잔여는 §11.3이다. 옛 판의 GAP-02 미정 문구·186개 전이 수는 당시 기록이며 이번 DEC-035/187개 전이 판정을 대체하지 않는다.

### 11.1 지정 입력 판과 추적 근거

전체 API 대조는 **API.md·OpenAPI `0.1.0-draft.2`의 components/schemas 127개**로 고정한다. 원본과 지정 API 전용 작업 공간의 두 파일을 각각 읽고 SHA가 같음을 확인했다. 이후 T277-08 판을 이번 전체 대조에 섞지 않는다. TECH_REVIEW의 새 결정은 draft.2가 이미 반영한 것으로 취급하지 않고 아래 조치/수렴 조건으로 남긴다. 원본 checkout의 git 상태/파일은 변경하지 않았다. 작업 공간 분기는 `1dfd8ea`이며 로컬 상대 링크의 기획보다 새 로그인 입력은 아래 원본 `ef00bb7` 파일을 소비했다. 따라서 새 기획 근거는 이 입력 경로/커밋/SHA로 재현한다.

| 실제 읽은 입력 경로 | 판·역할 | SHA-256 |
| --- | --- | --- |
| `/Users/hellground/dev/sellerOrder/docs/tech/TECH_REVIEW.md` | 1.0-p2, 최초 미커밋 관찰→추가 지정 main `59b7ce774097e75869d05d0dd81ce145a4f5840c` 파일과 동일. §2·3 C-01~05·09 | `b56fcb40e4b0a0da023f4c95a841f6bfc8782e2fe6e32e1a990d6d5bc4b2f2b4` |
| `/Users/hellground/dev/sellerOrder/docs/tech/TECH_SPEC.md` | 0.2.0-p2, §1-5·1-7·2-1·3. 추가 지정 59b7ce7의 로그인/업무 시간 보강 | `9b0f8356a46036103fbe0d32521708af2103e7992bf5814e8a8e386e9fde5cd7` |
| `/Users/hellground/dev/sellerOrder/docs/contracts/DB.md` | 0.1.0-draft.2, 작성 전 작업 공간 DB.md와 같은 원본 | `53e69f7b77ade276a3fe03b36dd25cd28619ce805fdd9d1e2acca9bd7edd1985` |
| `/Users/hellground/dev/sellerOrder/docs/contracts/API.md` | 0.1.0-draft.2, §2·3·5~9·11·12 | `c5119c65284e3701b3eea3c5142f003801dd243f53bd99faaf85fbdea5d65c3f` |
| `/Users/hellground/dev/sellerOrder/docs/contracts/openapi.yaml` | 0.1.0-draft.2, schema 127개·관련 operation 입력/권한/전이 | `5bbb5e9b10287df95cca66a53e2b32980b438917a06245e2001a171eb418c6be` |
| `/Users/hellground/orca/workspaces/sellerOrder/sellerOrder-P2-API-계약/docs/contracts/API.md` | 지정 후보를 직접 확인, 실제 draft.2이며 원본과 동일 | `c5119c65284e3701b3eea3c5142f003801dd243f53bd99faaf85fbdea5d65c3f` |
| `/Users/hellground/orca/workspaces/sellerOrder/sellerOrder-P2-API-계약/docs/contracts/openapi.yaml` | 지정 후보를 직접 확인, 실제 draft.2이며 원본과 동일 | `5bbb5e9b10287df95cca66a53e2b32980b438917a06245e2001a171eb418c6be` |
| `/Users/hellground/dev/sellerOrder/docs/SERVICE_SPEC.md` | r7, 실제 읽은 파일은 `ef00bb7`(앞선 `1dfd8ea` 포함)과 같은 SHA. SCR-11·BR-016 원문/커밋 대조. 로그인은 sub/닉네임만·필수2/선택1·기기 회수, 시간 좁히기 허용/동일 시작끝 거부 | `922282e0a965c7e43c0c226edb04978056da146bd17a8734b628aabe617eeef6` |
| `/Users/hellground/dev/sellerOrder/docs/planning/index.json` | schema_version=2, r7-draft-2026-12-12, 행동12·전이186 기준(추가 기획은 본문 보강) | `fc4b99a4e253a0a82f22c47dcf51b63c108fa9cd2ef5ffd159a659f973786175` |
| `/Users/hellground/dev/sellerOrder/docs/FUNCTIONAL.md` | r7 기획에서 참조한 FR-015·ACT-10·BR-016·범위 | `eeb117742bbfac0627d04a007ae3d02e8328e2ae3d1bd7818696767f94f3b958` |
| `/Users/hellground/dev/sellerOrder/docs/CORE_VALUE.md` | DEC-031 상품 기준·점검 목록 | `1ca43f3ca778011d1edf65fa571323d06d132ebb125c8211e869d7df0ab75e1c` |

착수 경로 입력은 작업 공간의 `AGENTS.md`(SHA `88a2284c89cc712c7944c92f827cbd9c5f236b048d448164bea050b83d9e4833`), `PROJECT.md`(SHA `9d99fc3ce9c03c0262be005e1521490615482a712cd984f0f9319dc79dd98aff`), `wiki/index.md`와 지정 `/Users/hellground/dev/sellerOrder/wiki/index.md`(둘 다 SHA `2054f25ef7e5e1556707cf0bc77e3f6ecbabc3240f18d63b8e962bf3877fb40e`)다. 경로의 기준 작업 공간은 `/Users/hellground/orca/workspaces/sellerOrder/T277-07-DB-계약-보강`이다.

| 결정·대조 대상 | draft.3 반영과 상대 계약에 남는 것 |
| --- | --- |
| C-01·기획 1dfd8ea | 3.2·4·6절: 시작=끝 저장 거부 CHECK, 넓히기/좁히기 허용, 자정 넘김·반열림·다음 창 적용. API draft.2 KG-09의 미정 문구/정확 422 코드 갱신은 API 담당 |
| C-02 | 3.4·3.5·6.2·6.3: singleton epoch, permit/시작/확인 기한, 영속 로컬 명령. API draft.2의 WSS 로컬 명령/알림 신호는 C-07대로 축소 필요. 신호 수신을 인수/승인으로 확장하지 않음 |
| C-03 | 3.4·6.4: AI 기기/시도/세대/만료 저장, 인수 경합·재인수·옛 결과 거부. API draft.2 claimAITask/KG-07의 ‘미채택’ 문구는 TECH_REVIEW X-4로 해소, TTL/실행 검증은 남음 |
| C-04·기획 ef00bb7 | 3.1·3.5·4·6.5·9절: 카카오 sub 유일성·닉네임만, 동의 종류/판/동의·철회 이력, 필수2의 가입 완료 guard·선택 미동의 허용, 연결 끊기/탈퇴의 세션 차단·기기 drain/회수. Push/share/human/form 저장처 추가. API draft.2에 로그인/동의 DTO가 없으므로 C-06의 신규 호출/가입 전 제한 세션 수렴 별도 |
| C-05 | 3.3·3.4·6.1: typed actor 범위, portal Idempotency-Key=client_request_uuid, 여러 행 회신 대상별 유일성. API 다음 판에 실제 키·RowReceipt 재생 형식 반영 필요 |
| C-09 | 11.2에 **127 schema 각각 한 행**, 모두 영속/파생/일회성/전달 전용 분류·저장처/비저장 이유·차이·조치/남은 조건 명시. 전체 DTO 대조 수행은 전체 계약 수렴/DB 실행 통과와 다름 |

### 11.2 API draft.2 전체 DTO 고정 대조·draft.3 지정 차이 제한 대조

분류는 복수 가능하다. ‘영속’은 이 **설계**의 저장 근거이며 구현 완료가 아니다. 파생은 관계/집계/현재 권한으로 계산, 일회성은 원 토큰/서명 URL 등 응답만, 전달 전용은 검증 후 도메인으로 분해하거나 저장 없이 처리한다. scalar enum·union·페이지 envelope도 components/schemas 집합의 일부라 각각 열거했다. 공개 DTO를 내부 행으로 그대로 복제하지 않는다.

`API-KG-xx`는 **고정한 API draft.2 §11의 KG-xx**를 가리킨다. 아래 미수렴은 입력이 없는데 저장 열이 있다고 주장하지 않은 항목이며, 11.3에서 담당/조건을 묶는다. 관련 inline 입력(동의는 draft.2 미존재, Web Push 등록, 공개 form 생성/제출, 명령 결과, AI claim)의 저장 의미는 3·6절에 별도 대조했다.

| OpenAPI schema(정확한 이름) | 분류 | 저장처 또는 비저장 근거 | 불일치·조치·남은 조건 |
| --- | --- | --- | --- |
| `ConnectState` | 영속 값 정의 | `channel_connections.state`의 허용값. 상태 전이는 5절 원장 참조 | 대응. P3 구현·실행 검증은 별도. |
| `JobState` | 영속 값 정의 | `jobs.state`의 허용값. 상태 전이는 5절 원장 참조 | 대응. P3 구현·실행 검증은 별도. |
| `OrderState` | 영속 값 정의 | `fulfillment_runs.state`의 허용값. 상태 전이는 5절 원장 참조 | 대응. P3 구현·실행 검증은 별도. |
| `PoState` | 영속 값 정의 | `purchase_orders.state`의 허용값. 상태 전이는 5절 원장 참조 | 대응. P3 구현·실행 검증은 별도. |
| `CancelState` | 영속 값 정의 | `claims.cancel_state`의 허용값. 상태 전이는 5절 원장 참조 | 대응. P3 구현·실행 검증은 별도. |
| `ReturnState` | 영속 값 정의 | `claims.return_state`의 허용값. 상태 전이는 5절 원장 참조 | 대응. P3 구현·실행 검증은 별도. |
| `ExcState` | 영속 값 정의 | `exceptions.state`의 허용값. 상태 전이는 5절 원장 참조 | 대응. P3 구현·실행 검증은 별도. |
| `IntakeState` | 영속 값 정의 | `intakes.state`의 허용값. 상태 전이는 5절 원장 참조 | 대응. P3 구현·실행 검증은 별도. |
| `MapState` | 영속 값 정의 | `sales_listings.mapping_state`의 허용값. 상태 전이는 5절 원장 참조 | 대응. P3 구현·실행 검증은 별도. |
| `AiState` | 영속 값 정의 | `ai_tasks.state`의 허용값. 상태 전이는 5절 원장 참조 | 대응. P3 구현·실행 검증은 별도. |
| `ProductState` | 전달 전용 | 상품목록/상세/판매옵션/연결필요의 화면 선택 상태. 업무 status로 저장하지 않음 | 5.11의 표시 전이와 일치. |
| `DeviceState` | 영속 값 정의 | `runner_registrations/runner_devices.state(미등록은 행 없음)`의 허용값. 상태 전이는 5절 원장 참조 | 대응. P3 구현·실행 검증은 별도. |
| `Money` | 영속/파생 값 | order_items의 line 금액·option_cost_versions·listing 가격의 원 단위 정수 또는 집계, currency=KRW | 음수 금지·미상 NULL. 외부 단가/합계는 GAP-01. |
| `SignedMoney` | 파생 값 | DB-INVARIANT-08 판매 금액−유효 공급가의 signed 결과 | 음수 차액 허용, 원 금액의 음수 금지와 구분. |
| `Period` | 전달 전용 | 조회 from/to를 UTC 반열림 구간으로 해석, timezone/basis는 BR-018 | 선택 조회 기간을 주문행에 복제하지 않음. |
| `Revenue` | 파생 | orders.paid_at·order_items 금액/취소/반품·이행 replacement·option_cost_versions JOIN. 집계/미상 수/관측 시각 | 4절 07~09. 확정 장부/수익 테이블을 추가하지 않음. |
| `Recipient` | 영속 입력 | 검증 후 order_recipients 또는 intake_lines.encrypted_recipient. 이름/전화/우편번호/주소·상세주소는 암호화 | 한 주소 열 안 구조의 address1/2 구분은 P3 타입 계약. PII 이중 원문 보관 금지. |
| `RecipientView` | 파생/영속 참조 | Recipient 저장값+privacy_state/mask_due_at에서 권한·가림에 맞춰 투영 | masked/maskAt는 현재 가림 상태. 응답 전문 저장 안 함. |
| `FieldError` | 전달/선택 영속 | intake_lines.field_errors·shipment.validation_result 등 검증 code/path; 표시 message는 렌더 | 파일/상품·송장 import 오류의 세부 저장은 API-KG-06. 원 입력/PII는 message에 복제 금지. |
| `Problem` | 전달 전용 | HTTP 오류 envelope·traceId·재시도 안내. 업무 상태/오류 code만 해당 receipt/event에 기록 | 오류 응답 전체·detail PII 저장 안 함. |
| `Session` | 파생/일회성 | seller_sessions→users.id(principalId)→sellers.id, role=owner. CSRF/serverTime은 요청 시 제공 | draft.2는 로그인 발급/동의 미포함. C-06 신규 DTO·가입 전 제한 세션은 API와 수렴. |
| `CommandReceipt` | 영속/파생 | command_receipts.id/status/received_at와 response_ref→resource/job IDs | 응답 전문 대신 참조. actor 종류·키 범위는 6.1로 보강. |
| `Command` | 영속/파생 | command_receipts의 완료 시각/상태+결과 참조+jobs 관계 | errors/RowReceipt 재생의 비민감 형식은 API-KG-06. 명령 실행 권한과 receipt 조회 구분. |
| `FulfillmentSettings` | 영속/파생 | product/option의 supplier·schedule override와 schedule_slots JOIN, inherit는 NULL override에서 파생. 상품까지 NULL이면 그 공급처가 쓰는 일정이다(§27.2) | 상품/옵션/공급처 같은 소속, API 표시 묶음을 테이블 하나로 복제하지 않음. |
| `Product` | 영속/파생 | products id/version/name/image 참조+옵션/판매처/예외 수·revenue·기본 fulfillment·최종 관측 JOIN | revision의 자식 변경 포함 범위는 API-KG-06(CAS). URL은 image_assets에서 일시 생성. |
| `SupplyCost` | 영속 | option_cost_versions.amount_krw/recorded_at/effective_from | 값 비우기(NULL clear) 이력 표현은 API-KG-09 미수렴, 0원으로 대체 금지. |
| `SalesOption` | 영속/파생 | sale_options·option_components/skus·override·유효 option_cost_versions·Revenue·예외 수 | 자식 포함 합성 revision은 API-KG-06. 세트 SKU끼리는 공급처가 갈리지 않음(§16.2). |
| `MappingSuggestion` | 영속/파생 | mapping_proposals의 후보/출처/confidence/생성 시각, reason은 가린 제안 metadata | reason/provider 상세 metadata 형식은 P3 API 수렴. 거절 identity 유지. |
| `Listing` | 영속/파생 | sales_listings 원문/가격/상태/관측+활성 mapping_rules·제안·상품/옵션·대기 주문/다음 일정 | externalUrl은 커넥터 안전 URL 생성. 외부 URL 저장 칼럼을 가정하지 않음. GAP-01. |
| `Preparation` | 파생 | DB-INVARIANT-10의 활성/준비 상품 COUNT와 조회 시각 | 상품·SKU·공급처·일정 원자성, 별도 준비 수 원장 없음. |
| `Capability` | 전달 전용 | 배포 커넥터 registry의 kind/method/지원 상태·PoC 근거 | 지원 가능성과 connection_operations의 선택/활성 설정을 구분. |
| `Connection` | 영속/파생 | channel_connections·connection_operations·credential_ref 존재/만료, 기기 상태·안전 도움말 | loginState 점검 저장·failureCode 상세는 API-KG-06. 토스는 서버 API, 브라우저 세션과 혼동 금지. |
| `ConnectionCapabilities` | 전달 전용 | 배포 커넥터 registry+인프라 outbound IP 설정·안내 | 공식 IP/지원표를 tenant 테이블로 복제하지 않음. |
| `ScheduleSettings` | 영속/파생 | schedule_slots·execution_windows·connection_operations·sellers.timezone, collectLead=45 | 시작=끝 422/DB 거부·좁히기 허용을 반영. 전역 defaultTimes/optionalCollection 설정·revision 범위는 API-KG-06. |
| `Supplier` | 영속/파생 | suppliers의 이름/kind/채널/모드/양식/방 비교값+supplier_connections | contact_ref의 contactName/phone/email 저장 상세·confirmationDueMinutes 표현·platformMethod는 API-KG-06. 카카오 로그인 수집값과 별개. |
| `Tracking` | 영속/파생 | shipments 원 번호/택배사/검증/수령시각+job 관측으로 confirmedAt, tracking_reservations | 회수 송장은 claims 세부 모델 API-KG-06. 택배사 달라도 번호 충돌 차단. |
| `OrderItem` | 영속/파생 | orders/order_items·활성 fulfillment_runs·mapping·order_recipients·shipment·claims·po_assignments | revision 합성 CAS·배송 주소 구조는 API-KG-06/P3. isExchangeReplacement는 이행/외부 원 유형에서 파생, 새 매출 아님. |
| `BatchLine` | 영속/파생 | po_lines snapshot·po_exclusions·fulfillment_runs의 상품/수량/포함/제외 | revision 투영·행 CAS는 API-KG-06. freeze 후 포함 목록 불변. |
| `Batch` | 영속/파생 | purchase_orders·po_lines/exclusions·suppliers·delivery_attempts·portal_grants | previewFileId의 차수-자산 연결 및 deliveredAt/confirmedAt 선택 규칙은 API-KG-06. share 저장은 3.5로 보강. |
| `Claim` | 영속/파생 | claims의 독립 취소/반품 상태·기한·외부 원 상태+supplier_replies/사진/재발송 | reason·회수 송장·refundRawState/Amount·occurredAt 외부값 부재 표시 규칙은 API-KG-06. 환불 계산 금지. (occurredAt은 그 뒤 정해졌다. §11.2.2-a의 `Claim` 행을 따른다.) |
| `Exception` | 영속/파생 | exceptions·exception_targets·원인 도메인·상품 연결, actions/영향 수는 현재 상태에서 계산 | 고정 action 문자열을 저장 권한으로 사용하지 않음. 즉시긴급 dueAt NULL 유지. |
| `Activity` | 영속/파생 | state_events+job_attempt_events·typed actor·검증/증거 참조 | operation/method/traceId·verificationAt의 통합 투영 및 추가 metadata 형식은 API-KG-06. events 전문 DTO 복제 안 함. |
| `Notification` | 영속/파생 | notifications·state_events.occurred_at·업무 대상/예외 JOIN, 읽음은 read_at | occurredAt를 생성 시각과 분리(3.4). 해결/만료는 원 업무에서 파생. 재생 cursor는 API-KG-05. |
| `Dashboard` | 파생 | 상품 기준 Connection/Preparation/Batch/Exception/Revenue 조합 | 독립 dashboard 저장 모델 없음. 일관된 조회 snapshot 범위는 BE/API 수렴. |
| `File` | 영속/파생 | file_assets 검사 상태/실제 형식/크기/content_hash/삭제 기한 | name은 purpose에서 정하고 errors는 file_inspection_errors에 저장(§25). 원 파일명 PII와 object_key를 공개 응답에 복사 금지. |
| `ImportRow` | 영속/미수렴 | 주문 접수는 intake_lines.id/row_number/errors/값, 등록 후 intake 연결 | 상품·송장 오류행 ID/수정 revision/state/값의 전용 저장은 API-KG-06. intake_lines로 억지 통합 안 함. |
| `Import` | 파생/미수렴 | intake_batches/file_assets와 검증 receipt의 접수/오류 집계 | 전체 kind별 import ID·revision·ignoredColumns·성공행 재사용의 모델은 API-KG-06. draft.2에 가상 열을 확정하지 않음. |
| `IntakeLine` | 영속 입력 | intake_lines.sale_option_id/quantity+상품·source JOIN, 등록 시 order_items로 전환 | saleAmount·행별 salesChannel의 초안 저장 상세는 API-KG-06. form 선택과 구매 수량을 분리. |
| `IntakeDraftLine` | 영속 입력 | intake_lines의 nullable 후보/quantity+source, 검증 전 결손 보존 | saleAmount 저장·line별 source는 API-KG-06. 미상 값을 임의 보충하지 않음. |
| `Intake` | 영속/파생 | intakes·intake_lines·암호화 수취인·오류/확신도·등록 orders/items JOIN | 중복 의심 후보/recipient 헤더 투영·가격 세부는 API-KG-06, 공개 form FK는 이번 보강. |
| `IntakeConfirmed` | 전달 입력/영속 결과 | 확인한 행/수취인/메모·판매자 확인/결제 시각은 intake와 주문으로 원자 반영 | duplicateDisposition 선택 감사의 정확 metadata는 API-KG-06. 확인과 결제를 구분. |
| `SupplierFact` | 영속 입력 | supplier_replies.result/reason·shipment/photo FK·occurred_at, 현재 이행/claim에 사실 반영 | note/inspection/stopResult의 상세 typed 저장은 API-KG-06, free text PII 금지. 포털 UUID 대응은 6.1. |
| `PortalAccess` | 파생/일회성 | portal_grants의 범위/만료+seller/supplier 표시, readOnly는 잠금에서 파생 | CSRF는 세션 응답, capability 원문 비저장. OTP/세션 TTL은 API-KG-01. |
| `PortalLine` | 파생 | grant가 허용한 po_lines/fulfillment/order_recipients/tracking, writeLocked는 해당 item 잠금 | revision 합성·배송 주소 투영은 API-KG-06. 다른 차수/잠긴 행 반영 금지. |
| `PortalBatch` | 파생 | portal_grants→purchase_orders/lines·표시명·행별 잠금. 확인 기한은 `so_confirmation_due_at`의 결과이고 `purchase_orders.confirmation_due_at`이 아니다(§27.7) | 최종 행 종료+7일 만료. DTO 전문 PII cache 저장 안 함. |
| `PortalReturn` | 파생 | grant의 claim+item→claims/supplier_replies/사진·회수 사실 | 수취인 필드 없음. reason/collectionTracking 상세는 API-KG-06, 종결+7일. |
| `ReplyRow` | 전달 입력/영속 사실 | line/claim+item·expectedRevision 확인 후 supplier_replies에 fact 저장 | expectedRevision 자체는 현재 상태가 아니며 접수 지문/검증 근거. 6.1의 다행 키 보강. |
| `RowResult` | 파생/선택 영속 | receipt의 대상별 결과 참조+현재 revision·가린 오류에서 투영 | 성공행 재생의 정확 비민감 저장 형식은 API-KG-06. rows를 독립 업무 상태로 복제 안 함. |
| `RowReceipt` | 영속 참조/파생 | command_receipts.id/received_at+대상별 결과 참조 | request UUID는 supplier_replies.client_request_uuid와 같음. result 배열 저장 형식은 API-KG-06. |
| `ShareAttempt` | 영속/파생/일회성 | share_attempts→batch XOR claim·만료·kind·template·file/grant, runner_commands 역조회 | 3.5·6.3·9절로 저장 공백 보강. message/linkUrl은 권한별 조립·원 토큰 비저장, 정확 TTL/일회 URL 재수신은 API-KG-02/04/06. |
| `Runner` | 영속/파생 | runner_devices·registrations·jobs 영향 수·최소 버전 config·회수 시각 | loginStates 점검 보고/aiStatus 읽기 보관 형식은 API-KG-06. 로컬 AI 설정 원격 편집 금지. |
| `PairingCode` | 일회성/영속 참조 | runner_registrations id/code_hash/만료/교체 확인 | 원 code는 10분 1회 응답, 원문 DB 저장 없음. 일회 자격 재생 방식 API-KG-02. |
| `RunnerCredential` | 일회성/파생 | runner_devices 및 platform_control 현재 epoch로 token/scopes 발급 | 토큰 원문 비저장·요청마다 기기 세대/epoch 검사. 발급 TTL은 기술 시작값, API-KG-02. |
| `RunnerBudget` | 영속/파생 | execution_scopes/windows·browser_budget_windows 사용량/차단으로 잔여 계산 | 창 단위 snapshot·자정 리셋 없음, 계정/기기 합산 검사. 정확 분/시간 rolling 집계 P3 수렴. |
| `SignedProcedure` | 전달 전용/배포 자산 | 서명된 배포 registry에서 절차 본문, jobs.procedure_version에는 판 참조만 | 키/직렬화·신뢰 경로는 API-KG-02. steps를 DB 실행 코드로 저장하지 않음. |
| `QueryWindow` | 전달/영속 checkpoint | collection_checkpoints.window_from/window_to와 마지막 성공 범위로 작업 입력 구성 | 이번 실행의 고정 입력 snapshot 세부는 API-KG-06. 조회 범위와 완료 watermark를 구분. |
| `TaskOrderCollect` | 전달 전용/영속 참조 | jobs.kind·collection_checkpoints와 조회창/대상 상태 필터에서 제한된 입력 조립. DTO 본문 통째 저장 없음 | statuses와 이번 query window snapshot 저장은 API-KG-06; P3 의미 고정 후 구현. |
| `TaskOrderAck` | 전달 전용/영속 참조 | jobs.kind·job_targets.order_item_id와 target_revision에서 제한된 입력 조립. DTO 본문 통째 저장 없음 | 대상 집합을 인수 후 임의 확장하지 않음; P3 의미 고정 후 구현. |
| `TaskShipmentWrite` | 전달 전용/영속 참조 | jobs.kind·job_targets→fulfillment/shipment revision의 택배사·번호에서 제한된 입력 조립. DTO 본문 통째 저장 없음 | 송장 snapshot/permit·동일 업무 key를 사용; P3 의미 고정 후 구현. |
| `TaskShipmentUpdate` | 전달 전용/영속 참조 | jobs.kind·job_targets→수정 shipment revision의 택배사·번호에서 제한된 입력 조립. DTO 본문 통째 저장 없음 | 새 revision과 같은 시도의 재시도를 구분; P3 의미 고정 후 구현. |
| `TaskClaimRead` | 전달 전용/영속 참조 | jobs.kind·collection_checkpoints 조회창·선택 order_item targets에서 제한된 입력 조립. DTO 본문 통째 저장 없음 | 이번 조회창 snapshot 저장은 API-KG-06; P3 의미 고정 후 구현. |
| `TaskProductList` | 전달 전용/영속 참조 | jobs.kind와 product.list 실행 대상에서 제한된 입력 조립. DTO 본문 통째 저장 없음 | fullScan의 시도별 입력 snapshot 저장은 API-KG-06; P3 의미 고정 후 구현. |
| `TaskSupplierUpload` | 전달 전용/영속 참조 | job_targets.batch_id→purchase_orders.template_revision·file_assets에서 제한된 입력 조립. DTO 본문 통째 저장 없음 | templateFileId/차수 자산 연결 세부는 API-KG-06; P3 의미 고정 후 구현. |
| `TaskSupplierTracking` | 전달 전용/영속 참조 | jobs.kind·job_targets.batch_id→공급사 계정에서 제한된 입력 조립. DTO 본문 통째 저장 없음 | 같은 공급사/차수 범위 검증; P3 의미 고정 후 구현. |
| `JobTask` | 전달 union | 8종 Task discriminator. jobs.kind/read_write/method/location와 targets에서 조립 | 각 Task 행의 남은 저장 수렴을 따른다. 새로운 kind 없음. |
| `Job` | 영속/파생 | jobs/targets·현재 attempt/account lease·permit의 confirmation_until·상태 이력·시간 판정 | not_after/확인 허가는 보강. 필드 명명 C-08, deadline 없는 읽기 API-KG-02·supplier_cutoff 저장/추가 일정·사유 투영 API-KG-06. |
| `JobLease` | 영속/일회성/전달 | account_leases.id/generation/epoch/token_hash·job_attempts·기기 세대+Job/절차/예산 조립 | runtime proof는 응답 서명·원 token 비저장. 만료/재생/직렬화 세부 API-KG-02, 저장 경계 6.2. |
| `LeaseContext` | 전달 검증값 | account_leases/job_attempts의 현재 lease/attempt/generation/epoch와 대조 | 이 값만으로 새 임대 생성/갱신 불가. |
| `JobProgress` | 영속 사건/전달 | job_attempt_events.progress_sequence/request_digest·단계·가린 건수/관측 시각 | 같은 attempt+sequence 중복 억제. stage를 업무 완료로 사용하지 않음. 건수 metadata 형식 P3 수렴. |
| `WritePermit` | 영속/전달 | job_write_permits.id/lease_id/attempt_id/guard_revision/expires_at/confirmation_until | 시도당 하나·쓰기 시작 시각 함께 저장(3.5·6.2). 새 승인/재송신 의미 없음. C-08 이름 정리 API 담당. |
| `Observation` | 영속 검증 근거/전달 | job_targets의 관측/결과·shipments/외부 원 상태·job_attempt_events의 evidence 참조 | targetId와 실제 대상 소속·직전/직후 조회 순서 검증. 관측 snapshot 세부 타입은 P3, 원 payload 전체 저장 금지. |
| `NormalizedOrder` | 영속 입력 | 검증 후 orders/order_items·order_recipients·fulfillment_runs·교환 claim 참조로 분해 | 원 식별자 seller/source 유일·PII 분리. 외부 교환 참조와 가격 의미는 GAP-01. |
| `ClaimSnapshot` | 영속 입력 | claims 외부 ID/원 상태/시각/기한과 order_item 연결 | reason/isRefunded snapshot 세부는 API-KG-06, 외부값 부재와 FALSE를 혼동하지 않음. |
| `ProductItem` | 영속 입력 | sales_listings의 상품/옵션 ID·원문·가격/판매상태/관측 시각 | 원문 3값 승인 mapping 유지. option ID/가격은 GAP-01. |
| `ResultOrderCollect` | 전달 전용/영속 결과 | NormalizedOrder→orders/items/recipients로 검증 후 분해. hasMore/nextCursor는 성공한 collection_checkpoints 범위만 반영 | result envelope/PII 전체 보관 없음. 개별 item의 미수렴·부분 성공을 계승. |
| `ResultClaimRead` | 전달 전용/영속 결과 | ClaimSnapshot→claims로 검증 후 분해. hasMore/nextCursor는 성공한 collection_checkpoints 범위만 반영 | result envelope/PII 전체 보관 없음. 개별 item의 미수렴·부분 성공을 계승. |
| `ResultProductList` | 전달 전용/영속 결과 | ProductItem→sales_listings로 검증 후 분해. hasMore/nextCursor는 성공한 collection_checkpoints 범위만 반영 | result envelope/PII 전체 보관 없음. 개별 item의 미수렴·부분 성공을 계승. |
| `ResultOrderAck` | 전달 전용/영속 결과 | Observation→job_targets/외부 원 상태로 검증 후 분해. hasMore/nextCursor는 성공한 collection_checkpoints 범위만 반영 | result envelope/PII 전체 보관 없음. 개별 item의 미수렴·부분 성공을 계승. |
| `ResultShipmentWrite` | 전달 전용/영속 결과 | Observation→shipments/fulfillment/job_targets로 검증 후 분해. hasMore/nextCursor는 성공한 collection_checkpoints 범위만 반영 | result envelope/PII 전체 보관 없음. 개별 item의 미수렴·부분 성공을 계승. |
| `ResultShipmentUpdate` | 전달 전용/영속 결과 | Observation→수정 shipment/fulfillment/job_targets로 검증 후 분해. hasMore/nextCursor는 성공한 collection_checkpoints 범위만 반영 | result envelope/PII 전체 보관 없음. 개별 item의 미수렴·부분 성공을 계승. |
| `ResultSupplierUpload` | 전달 전용/영속 결과 | Observation→차수 delivery/행별 job_targets로 검증 후 분해. hasMore/nextCursor는 성공한 collection_checkpoints 범위만 반영 | result envelope/PII 전체 보관 없음. 개별 item의 미수렴·부분 성공을 계승. |
| `ResultSupplierTracking` | 전달 전용/영속 결과 | Tracking→shipments·검증 결과로 검증 후 분해. hasMore/nextCursor는 성공한 collection_checkpoints 범위만 반영 | result envelope/PII 전체 보관 없음. 개별 item의 미수렴·부분 성공을 계승. |
| `NormalizedResult` | 전달 union | 8종 Result discriminator, 검증 뒤 도메인별 저장 | 다른 kind의 결과를 현재 Job에 반영하지 않음. union 자체 테이블 없음. |
| `JobResultSubmission` | 전달 입력/영속 결과 | 현재 lease/attempt/epoch 확인→NormalizedResult 도메인 저장+observations/증거+접수 결과 | completedAt는 실행기 발생 시각, 서버 만료 판정은 DB 시각. C-08 이름/관측 metadata는 API/P3 수렴. |
| `HumanCheck` | 영속/파생 | human_checks의 Job/기기/scope/gate/state/만료/가린 evidence, impact는 대상에서 파생 | 3.5·6.3로 공백 보강. 웹 resume 요청과 재검증 성공 분리. 대기 TTL은 API-KG-02/06. |
| `RunnerCommand` | 영속/파생 | runner_commands id/kind/state/not_after+scope→connection XOR supplierConnection, Job/share 참조 | 3.5·6.3. HTTPS received/completed/failed 기록, 세대/만료 검사. C-07 신호 축소와 함께 API 다음 판 수렴. |
| `RunnerHint` | 전달 전용 | WSS 연결 상태/브라우저 Job 도착 알림, 영속 업무 원본은 HTTPS 조회 | draft.2의 commands_available/notifications_available는 TECH_REVIEW C-07과 불일치. API 담당 삭제 예정, AI 신호 추가 금지. |
| `AIStatus` | 파생/로컬 읽기 | 로컬 enabled/programs/schedule/limit/usage 보고+ai_tasks의 pendingCount/oldestExpiresAt·submissions 최종 처리 | 서버 저장 상세/신선도 API-KG-06. 원격 설정·AI 시작 명령/서버 예약 저장으로 복제 안 함. |
| `AITask` | 영속/파생 | ai_tasks kind/상태/가린 입력/입력 판/candidate_snapshot/제안, output_schema_version→배포 registry | C-03로 인수·후보 snapshot 보강. 서버 지시문 없음, 후보/입력 변경 시 옛 결과 거부. |
| `AILease` | 영속/일회성/전달 | ai_claims.id/attempt/generation/만료/token_hash/epoch+ai_tasks의 현재 claim·기기 귀속 | 6.4 원자 인수 채택. draft.2 KG-07의 미채택 설명 갱신 필요. 정확 TTL/토큰 재생은 API-KG-02/07. |
| `AIResult` | 전달 입력/영속 제안 | 유효 ai_claims와 대조 후 ai_submissions의 provider/cli/model/template/검증·ai_tasks 제안 | 최초 유효 결과만, 원문 거절 payload 미저장. C-08 이름·API KG-07 상태 갱신 대기. |
| `OrderForm` | 영속/파생/일회성 | order_forms·order_form_lines 선택 목록+listing/option JOIN, 최초 publicUrl token | 3.5로 저장 보강. createOrderForm은 listingIds만 받아 응답 lines.quantity/saleAmount 결정 근거가 부족(API-KG-06); 임의 1/0원 저장 안 함. 기본 만료 API-KG-08. |
| `PublicForm` | 파생 | 유효 form capability가 허용한 선택 listing/option의 현재 이름/가격+form 만료 | 판매자 전체 목록/다른 제출 노출 없음. 기본 만료 API-KG-08, 가격 미상 NULL. |
| `PublicSubmission` | 영속 참조/전달 | intakes.id를 submissionId, state=확인필요·received_at만 반환. form+receipt FK | 구매자에게 등록/결제완료 권한 없음. 제출 recipient는 기존 초안 보존 정책, GAP-02. |
| `ProductPage` | 파생/전달 전용 | `products→옵션/판매 연결` 권한 범위의 Product 배열+cursor/hasMore/asOf. 목록 envelope 저장 안 함 | Product 행의 수렴 조건 계승. cursor는 권한/필터/정렬에 결합, PC 알림 재생은 API-KG-05. |
| `OptionPage` | 파생/전달 전용 | `sale_options` 권한 범위의 SalesOption 배열+cursor/hasMore/asOf. 목록 envelope 저장 안 함 | SalesOption 행의 수렴 조건 계승. cursor는 권한/필터/정렬에 결합, PC 알림 재생은 API-KG-05. |
| `ListingPage` | 파생/전달 전용 | `sales_listings/mapping_rules` 권한 범위의 Listing 배열+cursor/hasMore/asOf. 목록 envelope 저장 안 함 | Listing 행의 수렴 조건 계승. cursor는 권한/필터/정렬에 결합, PC 알림 재생은 API-KG-05. |
| `ConnectionPage` | 파생/전달 전용 | `channel_connections` 권한 범위의 Connection 배열+cursor/hasMore/asOf. 목록 envelope 저장 안 함 | Connection 행의 수렴 조건 계승. cursor는 권한/필터/정렬에 결합, PC 알림 재생은 API-KG-05. |
| `SupplierPage` | 파생/전달 전용 | `suppliers` 권한 범위의 Supplier 배열+cursor/hasMore/asOf. 목록 envelope 저장 안 함 | Supplier 행의 수렴 조건 계승. cursor는 권한/필터/정렬에 결합, PC 알림 재생은 API-KG-05. |
| `OrderPage` | 파생/전달 전용 | `orders/items/fulfillment_runs` 권한 범위의 OrderItem 배열+cursor/hasMore/asOf. 목록 envelope 저장 안 함 | OrderItem 행의 수렴 조건 계승. cursor는 권한/필터/정렬에 결합, PC 알림 재생은 API-KG-05. |
| `BatchPage` | 파생/전달 전용 | `purchase_orders` 권한 범위의 Batch 배열+cursor/hasMore/asOf. 목록 envelope 저장 안 함 | Batch 행의 수렴 조건 계승. cursor는 권한/필터/정렬에 결합, PC 알림 재생은 API-KG-05. |
| `ClaimPage` | 파생/전달 전용 | `claims` 권한 범위의 Claim 배열+cursor/hasMore/asOf. 목록 envelope 저장 안 함 | Claim 행의 수렴 조건 계승. cursor는 권한/필터/정렬에 결합, PC 알림 재생은 API-KG-05. |
| `ExceptionPage` | 파생/전달 전용 | `exceptions/exception_targets` 권한 범위의 Exception 배열+cursor/hasMore/asOf. 목록 envelope 저장 안 함 | Exception 행의 수렴 조건 계승. cursor는 권한/필터/정렬에 결합, PC 알림 재생은 API-KG-05. |
| `ActivityPage` | 파생/전달 전용 | `state_events/job_attempt_events` 권한 범위의 Activity 배열+cursor/hasMore/asOf. 목록 envelope 저장 안 함 | Activity 행의 수렴 조건 계승. cursor는 권한/필터/정렬에 결합, PC 알림 재생은 API-KG-05. |
| `NotificationPage` | 파생/전달 전용 | `notifications` 권한 범위의 Notification 배열+cursor/hasMore/asOf. 목록 envelope 저장 안 함 | Notification 행의 수렴 조건 계승. cursor는 권한/필터/정렬에 결합, PC 알림 재생은 API-KG-05. |
| `IntakePage` | 파생/전달 전용 | `intakes` 권한 범위의 Intake 배열+cursor/hasMore/asOf. 목록 envelope 저장 안 함 | Intake 행의 수렴 조건 계승. cursor는 권한/필터/정렬에 결합, PC 알림 재생은 API-KG-05. |
| `RunnerPage` | 파생/전달 전용 | `runner_devices/registrations` 권한 범위의 Runner 배열+cursor/hasMore/asOf. 목록 envelope 저장 안 함 | Runner 행의 수렴 조건 계승. cursor는 권한/필터/정렬에 결합, PC 알림 재생은 API-KG-05. |
| `JobPage` | 파생/전달 전용 | `jobs` 권한 범위의 Job 배열+cursor/hasMore/asOf. 목록 envelope 저장 안 함 | Job 행의 수렴 조건 계승. cursor는 권한/필터/정렬에 결합, PC 알림 재생은 API-KG-05. |
| `HumanCheckPage` | 파생/전달 전용 | `human_checks` 권한 범위의 HumanCheck 배열+cursor/hasMore/asOf. 목록 envelope 저장 안 함 | HumanCheck 행의 수렴 조건 계승. cursor는 권한/필터/정렬에 결합, PC 알림 재생은 API-KG-05. |
| `AITaskPage` | 파생/전달 전용 | `ai_tasks` 권한 범위의 AITask 배열+cursor/hasMore/asOf. 목록 envelope 저장 안 함 | AITask 행의 수렴 조건 계승. cursor는 권한/필터/정렬에 결합, PC 알림 재생은 API-KG-05. |
| `RunnerCommandPage` | 파생/전달 전용 | `runner_commands` 권한 범위의 RunnerCommand 배열+cursor/hasMore/asOf. 목록 envelope 저장 안 함 | RunnerCommand 행의 수렴 조건 계승. cursor는 권한/필터/정렬에 결합, PC 알림 재생은 API-KG-05. |
| `RuntimeProof` | 전달 전용 | worker 런타임 서명 keyId/알고리즘/직렬화판/hash/signature | 업무 테이블/비밀키로 복제 안 함. API-KG-02 구현 검증. |
| `RecipientDraft` | 영속 초안 입력 | intake_lines.encrypted_recipient의 미확인/누락 이름·전화·우편번호·주소 | 검증 전 결손 보존, 등록 시 Recipient 검증. BR-009·GAP-02. JSON 원문 로그 금지. |
| `ImportRowValues` | 영속 초안/전달 입력 | 주문 행은 intake_lines 및 source·shipment 후보에서 검증, 성공 시 도메인 모델로 분해 | 상품·송장 오류행과 가격·외부번호·원문 입력의 전용 저장은 API-KG-06. DB 정상행 제약을 초안에 적용해 누락을 소거하지 않음. |
| `ManualAction` | 파생/전달 전용 | jobs/예외/커넥터 안전 URL·현재 허용 복사값·file_assets/기한으로 조립 | reason/copyValues 세부 저장 근거는 API-KG-06. PII 응답 전문 보관 금지·조회 때 권한/가림 적용. |
| `SupplierPlatformConnection` | 영속/파생 | supplier_connections/suppliers·execution_scopes·supplier.tracking/upload jobs의 최종/다음 일정 | method/실제 loginState/안전 externalUrl·일정 사유 세부는 API-KG-06. 토스 계정과 별개. |
| `RunnerLoginState` | 파생/미수렴 | 현재 기기·계정 scope의 session_check 결과로 로그인됨/필요/확인못함·checkedAt 표시 | 쿠키·비밀번호 저장 없음. 실제 점검 보고 열/관측 수명은 API-KG-06, 토스는 서버 API 상태. |

#### 11.2.1 API draft.3 지정 차이·R27 정정·R28 합의

입력은 main `84f88f4`의 `/Users/hellground/dev/sellerOrder/docs/contracts/API.md`(0.1.0-draft.3, SHA-256 `8df6965f258bb6773fded384c8d25986cdc875aab4a6b44036b38a84e5f153bd`)와 같은 폴더 `openapi.yaml`(SHA-256 `413502a4b1404d22c96ae938c265dab5a4eb913a2c515bc3ba1a0140535b526b`)다. 정확한 커밋의 파일을 읽었고 원본 checkout을 변경하지 않았다. R27 정정 검토 `msg_8fe83e5ea1eb`에서 C-01/02/03/05/09는 유지·C-04는 부분 충족으로 철회/수정됐으며, 아래 B1/B2·M1~M4 보강은 **두 번째 검토 대기인 DB draft.4 설계**다. 앞선 유지 판정을 현재 승인으로 쓰지 않는다.

§11.1의 고정 입력/SHA와 위 API draft.2 baseline 127행 원문은 보존했다. 11.2.1은 그 baseline과 구분되는 새 delta다. 아래는 **새 schema 7개와 지정 변경 필드만** 다룬 제한 대조이며 API draft.3 전체 DTO 재대조 완료가 아니다. 그 밖의 전체 대조와 GAP-09/10은 T277-13 후속 범위다.

| 새 schema(7개 전부) | 저장/파생/일회성 경계 | 확인·남은 조건 |
| --- | --- | --- |
| `AccountClosureRequest` | 입력 reason=kakaoDisconnect/withdrawal을 검증해 account_closure_requests.reason/source와 owner command_receipt에 연결. 일반 요청은 tenant receipt, 연결 판별 한 종료 처리 | 같은 연결의 재요청/콜백은 closure UNIQUE로 병합. 요청은 완료/전량 삭제가 아님 |
| `AccountClosureReceipt` | state=accepted는 영속 closure 접수에서 파생하는 일회성 202 응답. 공개 commandId/새 조회권한 없음 | 회수·외부 연결해제·원장 적용 완료와 분리, 원 세션/PII 응답을 저장하지 않음 |
| `KakaoUnlinkNotice` | app_id는 서버 설정 대조, user_id는 문자열 users.auth_subject 조회, referrer_type은 inbox에 저장. group_user_token은 미사용·비저장, 추가 필드 전체 payload 미보관 | provider event ID/시각/연결 판 없음. observed/assigned 연결 판·우리 수신 key로 재생 억제, 재연결 뒤 ambiguous 한계와 재처리(6.6) |
| `KakaoUnlinkReason` | ACCOUNT_DELETE/FORCED_ACCOUNT_DELETE/UNLINK_FROM_ADMIN/UNLINK_FROM_APPS/INCOMPLETE_SIGN_UP을 검증해 kakao_unlink_inbox.referrer_type에 저장 | enum을 내부 종료 완료 상태나 존재하지 않는 event ID로 바꾸지 않음. 가입 미완료 seller/기기 없음은 정상 |
| `SignupConsentSubmission` | user 기준 signup_command_receipts에 세 판/세 값·digest, 유효 판이면 user_consent_events에 세 agree/decline 사건. productUpdatesAccepted 생략=false | 필수 false=422 사건/거절 접수만, 선택 false=가입 허용. 서버 시각·현재 판 검사, seller/session/receipt 성공 원자성(6.5) |
| `ScheduleSettingsResult` | settings는 기존 일정/창 설정의 투영, warnings는 저장된 창과 예정 작업 비교에서 파생. envelope 별도 테이블 없음 | 경고가 설정 저장을 막지 않음. 합성 revision 등 기존 GAP-09 전체 수렴은 범위 밖 |
| `BusinessWindowWarning` | code=BUSINESS_WINDOW_OUTSIDE_SCHEDULE, phase=sessionCheck/collection/dispatch, scheduledAt은 해당 예정 시각의 파생 경고. 별도 영속 업무 상태 없음 | KST 반열림·자정 넘김·넓히기/좁히기 같은 기준. 시작=끝 오류와 구분 |

| 실제 SignupConsentSubmission 필드 | signup_command_receipts | user_consent_events |
| --- | --- | --- |
| `termsVersion` + `termsAccepted` | terms_version·terms_accepted | consent_kind=terms, policy_version=termsVersion, agree/decline |
| `privacyPolicyVersion` + `privacyPolicyAccepted` | privacy_policy_version·privacy_policy_accepted | consent_kind=privacy_processing(구매자 정보 처리 위탁 포함), 해당 판·agree/decline |
| `productUpdatesNoticeVersion` + `productUpdatesAccepted`(선택, 생략=false) | product_updates_notice_version·product_updates_accepted | consent_kind=feature_news, 해당 판·agree/decline. optional false도 명시 사건 |

| 지정 변경 필드·불변식 | draft.4 저장/검사 대응 |
| --- | --- |
| `JobProgress.sequence`(기존 snake/camel 변경과 구별) | job_attempt_events.progress_sequence>=1, UNIQUE(seller_id,attempt_id,progress_sequence). 같은 seq+digest 재생, 같은 seq 다른 내용409. 알려진 중복을 먼저 확인한 뒤 새로운 seq는 마지막 수용값보다 커야 하며 뒤늦은 낮은 seq로 상태를 되돌리지 않음. sequence 갭/도착순은 업무 완료 증거가 아니고 external_write_started는 기존 permit 접수 뒤에만 허용 |
| C-01 정확 오류 | updateScheduleSettings 시작=끝은 **422 BUSINESS_WINDOW_START_EQUALS_END**. DB-INVARIANT-14·CHECK와 일치. 창 밖 일정은 BUSINESS_WINDOW_OUTSIDE_SCHEDULE 경고 |
| `AILease.task` | ai_tasks 현재 claim·입력 판/후보·출력 schema 판을 AITask로 투영, DTO 본문 복제 없음 |
| `AILease.leaseId` | ai_claims.id, ai_tasks.current_claim_id의 같은 task/user/tenant 참조 |
| `AILease.attemptId` | ai_claims.attempt_id = ai_tasks.claim_attempt_id 발급 snapshot |
| `AILease.leaseExpiresAt` | ai_claims.expires_at = ai_tasks.claim_expires_at, task 만료 이하·DB 시각 검사 |
| `AILease.leaseToken` | 원 capability는 발급 응답만, DB는 ai_claims.lease_token_hash. 원 token/자격을 receipt·로그에 저장하지 않음, 일회 자격 재수신은 기존 KG-02 |
| `AILease.leaseGeneration` | ai_claims.generation = ai_tasks.claim_generation, 재인수마다 증가·옛 응답 거부 |
| `AILease.recoveryEpoch` | ai_claims.recovery_epoch bigint>0 = ai_tasks.claim_recovery_epoch의 발급 고정값, 정밀도 손실 없는 10진 문자열로 전달·현재 적용 epoch 대조 |

R28 합의 근거: 풀스택이 2026-12-13 **18:57 KST**에 API draft.3 main `84f88f4`, DB draft.3 `e72ddc7`(SHA `5100aa9952a3b2c4ac9b0a8222b8e92fe72206fddef3af5dbd098304af99d553`), TECH_SPEC §1-5·TECH_REVIEW C-11을 대조해 답했고 코디네이터가 `msg_0affe80528d1`로 수용·전달했다. 의미 합의와 지정 YAML의 현재 표현/후속 수정을 구분한다.

| 필드·경계 | 지정 API draft.3 YAML의 현재 표현 | R28 합의·DB draft.4 반영 | API 후속(T277-13) |
| --- | --- | --- | --- |
| 조회 `Job.notAfter` / 임대 `JobLease.job.notAfter` | 공통 Job에서 notAfter required·비NULL date-time, JobLease는 그 Job 참조 | 조회 키 필수·인수 전 null, 임대 키 필수·비NULL. jobs.not_after는 인수 transaction의 현재 snapshot, attempt.not_after는 불변. reservation에는 필요한 deadline만 | 조회/실행 권한 schema 분리 또는 동등 제약과 null·source 수정. 현 YAML이 이미 합의와 맞다고 판정하지 않음 |
| 유한 상한 계산/시점 | Job.notAfter source는 브라우저 min(창 끝,deadline), API deadline이며 deadline NULL fallback KG-02 | 브라우저 읽기 deadline 없으면 유효 창 끝. 서버 읽기 deadline 없으면 종류별 유한 상한을 인수 DB 시각에 적용하되 미정 수치 경로 실행 금지. 쓰기 실제 기한 필수. 갱신 상한 확대 금지 | source·fallback·미확정 경로 차단 설명 갱신. 수치 새 결정 없음 |
| `Job.confirmationUntil` / `WritePermit.confirmationUntil` | Job은 required·nullable이나 source가 계산/저장 KG-02로 남고, WritePermit은 필수 date-time | 현재 attempt의 job_write_permits.confirmation_until, 허가 전/읽기 null. 발급 시 not_after+5분 저장·유효 epoch/lease의 이미 시작한 한 건 확인 조회만. 새 쓰기/재송신 권한 아님 | 실제 source/시점 설명 갱신, DTO epoch 필드 추가 의무 없음 |
| `recoveryEpoch`와 발급 계보 | JobLease source는 ‘DB 밖 원장, DB 저장 상세 아님’, AILease 등은 일반 ID 문자열(길이1~100) | 원장은 원본, platform_control bigint는 적용 snapshot. 현재 인수 jobs·attempt/account lease/permit·AI claim·기기 token은 같은 발급 고정값. 정규 10진 문자열/BigInt 범위 검사, 현재 적용값 불일치 RECOVERY_EPOCH_MISMATCH | source·정규 표현/정수 범위·정밀도 무손실 전달을 명시. 단순 opaque ID나 JS Number로 소비하지 않도록 반영 |

B1/B2·M1~M4의 저장 모델은 3.1·3.6/4/6절에 이번 판으로 반영했고 GAP-11로 단순 이월하지 않았다. 가입 receipt의 교체된 signup proof/현재 owner에 의한 **기존 동일 요청 확인만** 허용하는 재생 경로·쿠키 유실 시 새 OIDC 로그인과, 늦은 unlink callback의 새 연결 판 확인/차단 경로는 API/BE가 이 DB 경계를 소비해 인증·오류 투영을 맞출 부분이다. 원장 위치/장애 보상·정확 TTL·재가입/재동의 정책·실제 시험은 기존 소유자 후속이며 새 보존/정책을 결정하지 않는다.

#### 11.2.2 API draft.3 전체 DTO 현재 대조 — T277-13 / DB draft.5

**현재 문서 대조 기준**은 API `0.1.0-draft.3`의 schema 134개와 inline DTO이며, DB 입력은 `0.1.0-draft.4`다. 이번 draft.5는 §11과 상단 현재판 설명만 갱신한다. §2~10의 저장 모델·불변식·정책은 그대로이고, §11.1·11.2의 draft.2/127행·입력 SHA와 §11.2.1의 R27/R28 증거는 당시 기록으로 보존한다. 그곳의 ‘후속 T277-13’은 당시 미착수 범위이며, 현재 대조 결과는 이 절과 §11.3·11.6이다. 전체 대조 완료는 저장 공백 해소·API 수정 완료·2회차 R27 승인·실행 검증 완료를 뜻하지 않는다.

입력은 작업 공간 베이스 `6ba3ec921b3278c7db1b25a6066f199999cf82cd`의 아래 파일이며, 읽기 전용 snapshot `/var/folders/xz/8r25pmfx777b50z2z36_3wx00000gn/T/t277-13-5g7py2dh/manifest.json`과 실제 바이트를 대조했다. 원본 checkout·snapshot은 수정하지 않았다. snapshot 경로가 없어져도 커밋의 각 경로와 SHA로 재현한다.

| 고정 입력(베이스 커밋의 경로) | 판·사용 범위 | SHA-256 |
| --- | --- | --- |
| `docs/contracts/DB.md` | 0.1.0-draft.4, 저장 모델 §2~10·역사적 대조 §11 | `821d8ae3f923de5b802d5f884a62ec945c0775142efa482b001a6e2a865547c4` |
| [API.md](API.md) | 0.1.0-draft.3, §2·3·5~12의 필드·인증·inline 의미 | `8df6965f258bb6773fded384c8d25986cdc875aab4a6b44036b38a84e5f153bd` |
| [openapi.yaml](openapi.yaml) | 0.1.0-draft.3, components/schemas·paths 원문 | `413502a4b1404d22c96ae938c265dab5a4eb913a2c515bc3ba1a0140535b526b` |
| [TECH_REVIEW](../tech/TECH_REVIEW.md) | 1.0-p2, 특히 §3 C-01~09의 역할·시한 | `b56fcb40e4b0a0da023f4c95a841f6bfc8782e2fe6e32e1a990d6d5bc4b2f2b4` |
| [TECH_SPEC](../tech/TECH_SPEC.md) | 0.2.0-p2, §1-5·1-7·2-1 보조 대조 | `9b0f8356a46036103fbe0d32521708af2103e7992bf5814e8a8e386e9fde5cd7` |

이전 YAML은 `git show 59b7ce7:docs/contracts/openapi.yaml`의 draft.2, SHA `5bbb5e9b10287df95cca66a53e2b32980b438917a06245e2001a171eb418c6be`다. 구조·설명·x 메타데이터까지 비교하면 삭제0·신규7·기존 수정14·완전 동일113이다. 신규7은 ScheduleSettingsResult, BusinessWindowWarning, SignupConsentSubmission, AccountClosureRequest, AccountClosureReceipt, KakaoUnlinkReason, KakaoUnlinkNotice다. 변경14의 실제 필드 근거는 아래 D01~14로 분리한다.

**의미 검토 방법:** 모든 schema의 required/선택·null/type/enum/범위와 중첩 properties/items/oneOf/anyOf를 읽고, §3의 실제 열·관계, §4의 불변식, §6의 쓰기/조회/CAS 및 §9의 수명과 대조했다. 다음 표의 ‘저장’은 설계상 근거이며 구현 여부가 아니다. 특히 API의 x-db-source/x-db-status를 저장 열 존재의 증거로 삼지 않고 DB 원문과 맞췄다. 113개 동일 schema는 과거 분류/저장 의미를 유지하되 낡은 조건을 현재 사실로 교정했다. 이름 집합·개수 검사는 이 의미 검토와 별개다.

##### 11.2.2-a 현재 schema 134행

분류는 복수 가능하다. 영속은 저장할 사실, 파생은 관계/집계/현재 권한의 투영, 일회성은 원 토큰·서명 URL 응답, 전달 전용은 검증 후 도메인으로 분해하거나 저장하지 않는 봉투다. 공개 DTO·내부 저장행의 필수/NULL은 일대일이 아니며, 공개 필드 required를 이유로 미상값을 0·빈 문자열·가상 행으로 채우지 않는다. G09-*·G11-*는 아래 잔여 묶음이며 담당·시한 제안은 §11.3의 공통 배정과 함께 읽는다.

| 현재 schema | 분류 | required·null·type·중첩 경계 | 저장처 또는 비저장 이유 | 남은 차이·조치 |
| --- | --- | --- | --- | --- |
| `ScheduleSettingsResult` | 파생/전달 전용 | settings와 warnings 모두 필수 비NULL; warnings 빈 배열 정상. | 설정 저장 결과를 ScheduleSettings로 투영하고 창과 예정 일정 비교로 warnings 생성; envelope 비저장 | D03·I04. 저장 성공 경고와 422를 구분; 설정 저장/CAS 잔여는 G09-B. |
| `BusinessWindowWarning` | 파생/전달 전용 | code const·phase 3종·scheduledAt UTC 모두 필수; 성공 응답 경고. | 저장된 execution_windows와 예정 schedule_occurrences/jobs 비교; 경고 자체는 별도 상태로 저장 안 함 | D03·I04. 창 밖 경고가 저장을 막지 않으며 start=end 오류와 구별. |
| `SignupConsentSubmission` | 전달 입력/영속 사실 | 세 version와 필수 boolean2개는 required; productUpdatesAccepted만 선택 default=false, 전부 비NULL. | signup_command_receipts의 세 판/값·digest + user_consent_events agree/decline, seller/session 결과 참조(3.6·6.5) | B1/B2 저장 보강됨. 인증 재생·활성 판 제공 경로는 G11-A/B; 신규 열 공백으로 재분류하지 않음. |
| `AccountClosureRequest` | 전달 입력/영속 사실 | reason 필수 비NULL·kakaoDisconnect/withdrawal 2종. | owner command_receipts→account_closure_requests.reason; 요청/연결 판·attempt/inbox 저장(3.6·6.6) | G11-D. accepted/하위 단계/완료를 구분하며 종료 정책을 새로 정하지 않음. |
| `AccountClosureReceipt` | 영속 참조/파생 | state 필수 비NULL const accepted, commandId/종료 완료 필드 없음. | account_closure_requests 접수 및 owner receipt 참조에서 accepted 투영; DTO 자체 비저장 | 202 접수이며 기기/공급자/원장 완료 아님. 단독 commandId/조회 권한을 발명하지 않음. |
| `KakaoUnlinkReason` | 전달 검증값/영속 값 | 비NULL 문자열 enum5종; 공급자 사유를 그대로 검증. | kakao_unlink_inbox.referrer_type에 검증된 공급자 사유 저장 | G11-D. 내부 종료 상태와 구별; 다섯 enum 외 값을 업무 전이로 쓰지 않음. |
| `KakaoUnlinkNotice` | 전달 입력/영속 접수 | app_id/user_id/referrer_type 필수 비NULL, group_user_token 선택; additionalProperties=true. | app/sub 검증→users·현재 연결 판→kakao_unlink_inbox/closure; group_user_token·미지 필드는 비저장 | G11-D. event ID/공급자 발생 시각/연결 판 없음; observed_generation은 수신 관찰값이며 재연결 상관 한계 유지. |
| `ConnectState` | 영속 값 정의 | 비NULL 문자열 enum(7값) 불변; 순서/이름으로 다른 상태 축을 합치지 않음. | `channel_connections.state`의 허용값. 상태 전이는 5절 원장 참조 | 대응. P3 구현·실행 검증은 별도. |
| `JobState` | 영속 값 정의 | 비NULL 문자열 enum(10값) 불변; 순서/이름으로 다른 상태 축을 합치지 않음. | `jobs.state`의 허용값. 상태 전이는 5절 원장 참조 | 대응. P3 구현·실행 검증은 별도. |
| `OrderState` | 영속 값 정의 | 비NULL 문자열 enum(16값) 불변; 순서/이름으로 다른 상태 축을 합치지 않음. | `fulfillment_runs.state`의 허용값. 상태 전이는 5절 원장 참조 | 대응. P3 구현·실행 검증은 별도. |
| `PoState` | 영속 값 정의 | 비NULL 문자열 enum(14값) 불변; 순서/이름으로 다른 상태 축을 합치지 않음. | `purchase_orders.state`의 허용값. 상태 전이는 5절 원장 참조 | 대응. P3 구현·실행 검증은 별도. |
| `CancelState` | 영속 값 정의 | 비NULL 문자열 enum(10값) 불변; 순서/이름으로 다른 상태 축을 합치지 않음. | `claims.cancel_state`의 허용값. 상태 전이는 5절 원장 참조 | 대응. P3 구현·실행 검증은 별도. |
| `ReturnState` | 영속 값 정의 | 비NULL 문자열 enum(9값) 불변; 순서/이름으로 다른 상태 축을 합치지 않음. | `claims.return_state`의 허용값. 상태 전이는 5절 원장 참조 | 대응. P3 구현·실행 검증은 별도. |
| `ExcState` | 영속 값 정의 | 비NULL 문자열 enum(6값) 불변; 순서/이름으로 다른 상태 축을 합치지 않음. | `exceptions.state`의 허용값. 상태 전이는 5절 원장 참조 | 대응. P3 구현·실행 검증은 별도. |
| `IntakeState` | 영속 값 정의 | 비NULL 문자열 enum(5값) 불변; 순서/이름으로 다른 상태 축을 합치지 않음. | `intakes.state`의 허용값. 상태 전이는 5절 원장 참조 | 대응. P3 구현·실행 검증은 별도. |
| `MapState` | 영속 값 정의 | 비NULL 문자열 enum(4값) 불변; 순서/이름으로 다른 상태 축을 합치지 않음. | `sales_listings.mapping_state`의 허용값. 상태 전이는 5절 원장 참조 | 대응. P3 구현·실행 검증은 별도. |
| `AiState` | 영속 값 정의 | 비NULL 문자열 enum(5값) 불변; 순서/이름으로 다른 상태 축을 합치지 않음. | `ai_tasks.state`의 허용값. 상태 전이는 5절 원장 참조 | 대응. P3 구현·실행 검증은 별도. |
| `ProductState` | 전달 전용 | 비NULL 문자열 enum(4값) 불변; 순서/이름으로 다른 상태 축을 합치지 않음. | 상품목록/상세/판매옵션/연결필요의 화면 선택 상태. 업무 status로 저장하지 않음 | 5.11의 표시 전이와 일치. |
| `DeviceState` | 영속 값 정의 | 비NULL 문자열 enum(6값) 불변; 순서/이름으로 다른 상태 축을 합치지 않음. | `runner_registrations/runner_devices.state(미등록은 행 없음)`의 허용값. 상태 전이는 5절 원장 참조 | 대응. P3 구현·실행 검증은 별도. |
| `Money` | 영속/파생 값 | KRW·0 이상 안전 정수; 값 미상은 참조측 null, 객체 안 amount는 필수 비NULL. | order_items의 line 금액·option_cost_versions·listing 가격의 원 단위 정수 또는 집계, currency=KRW | 음수 금지·미상 NULL. 외부 단가/합계는 GAP-01. |
| `SignedMoney` | 파생 값 | KRW·±9007199254740991 정수, 차액 음수 허용; 수익과 구분. | DB-INVARIANT-08 판매 금액−유효 공급가의 signed 결과 | 음수 차액 허용, 원 금액의 음수 금지와 구분. |
| `Period` | 전달 전용 | from/to UTC·timezone=Asia/Seoul·basis=payment_confirmed_at 모두 필수; 반열림. | 조회 from/to를 UTC 반열림 구간으로 해석, timezone/basis는 BR-018 | 선택 조회 기간을 주문행에 복제하지 않음. |
| `Revenue` | 파생 | 10필드 필수; 금액 3개 nullable, 미상 건수/누락 공급가·stale로 설명. | orders.paid_at·order_items 금액/취소/반품·이행 replacement·option_cost_versions JOIN. 집계/미상 수/관측 시각 | 4절 07~09. 확정 장부/수익 테이블을 추가하지 않음. |
| `Recipient` | 영속 입력 | name/phone/address1 필수; phoneKind 선택 비NULL, postalCode/address2 선택 nullable. | 검증 후 order_recipients 또는 intake_lines.encrypted_recipient. 이름/전화/우편번호/주소·상세주소는 암호화 | 한 주소 열 안 구조의 address1/2 구분은 P3 타입 계약. PII 이중 원문 보관 금지. |
| `RecipientView` | 파생/영속 참조 | 가림 플래그와 모든 키 필수; 가림이면 원 수취인 값 null, maskAt nullable. | Recipient 저장값+privacy_state/mask_due_at에서 권한·가림에 맞춰 투영 | masked/maskAt는 현재 가림 상태. 응답 전문 저장 안 함. |
| `FieldError` | 전달/선택 영속 | path/code/message 필수 문자열; 원 입력/PII 비복제, 오류도 유한 배열 제한. | intake_lines.field_errors·shipment.validation_result 등 검증 code/path; 표시 message는 렌더 | 파일/상품·송장 import 오류의 세부 저장은 GAP-09. 원 입력/PII는 message에 복제 금지. |
| `Problem` | 전달 전용 | 6필드 필수, detail/currentRevision/retryAfterSeconds/errors 선택 비NULL; code enum D01. | 오류 envelope 자체 비저장; 필요한 code/status는 해당 signup receipt·closure attempt·업무 event에만 저장 | D01. 로그인/동의/동일시간 오류 7개 추가; detail/FieldError에 PII 복제 금지. |
| `Session` | 파생/일회성 | 5필드 필수 비NULL, role=대표; 활성 동의판/가입 대기 필드 없음. | seller_sessions(owner)→users.id(principalId)→sellers.id, 역할 대표; CSRF/serverTime은 응답 생성 | D02·I01. 가입 완료 대표 전용이며 신규 필드 없음. 가입 전 판 제공은 G11-B. |
| `CommandReceipt` | 영속/파생 | 5필드 필수, state=accepted·resourceId만 nullable, jobIds 빈 배열 가능. | command_receipts.id/status/received_at와 response_ref→resource/job IDs | 응답 전문 대신 참조. actor 종류·키 범위는 6.1로 보강. |
| `Command` | 영속/파생 | 상태6종·모든 키 필수, resourceId/completedAt nullable·errors 배열. | command_receipts의 완료 시각/상태+결과 참조+jobs 관계 | errors/RowReceipt 재생의 비민감 형식은 GAP-09. 명령 실행 권한과 receipt 조회 구분. |
| `FulfillmentSettings` | 영속/파생 | 4키 필수; supplierId nullable, scheduleTimes 빈 배열 가능, inherit 의미는 NULL override. | product/option의 supplier·schedule override와 schedule_slots JOIN, inherit는 NULL override에서 파생. 상품까지 NULL이면 그 공급처가 쓰는 일정이다(§27.2) | 상품/옵션/공급처 같은 소속, API 표시 묶음을 테이블 하나로 복제하지 않음. |
| `Product` | 영속/파생 | 12키 필수; thumbnailUrl/lastCheckedAt nullable, revenue/fulfillment 중첩. | products id/version/name/image 참조+옵션/판매처/예외 수·revenue·기본 fulfillment·최종 관측 JOIN | revision의 자식 변경 포함 범위는 GAP-09(CAS). URL은 image_assets에서 일시 생성. |
| `SupplyCost` | 영속 | amount/recordedAt/effectiveFrom 모두 키 필수 nullable; clear 쓰기는 GAP-12. | option_cost_versions.amount_krw/recorded_at/effective_from | 값 비우기(NULL clear) 이력 표현은 GAP-12 미수렴, 0원으로 대체 금지. |
| `SalesOption` | 영속/파생 | components[].sku/quantity 필수·quantity>=1; sku nullable, fulfillment/supplyCost/revenue 중첩. | sale_options·option_components/skus·override·유효 option_cost_versions·Revenue·예외 수 | 자식 포함 합성 revision은 GAP-09. 세트 SKU끼리는 공급처가 갈리지 않음(§16.2). |
| `MappingSuggestion` | 영속/파생 | 모든 키 필수, provider만 nullable·confidence 0~1; 후보 ID와 표시 사유 분리. | mapping_proposals의 후보/출처/confidence/생성 시각, reason은 가린 제안 metadata | reason/provider 상세 metadata 형식은 P3 API 수렴. 거절 identity 유지. |
| `Listing` | 영속/파생 | 미연결 product/option/connection·외부 ID/가격/관측/URL nullable; quantityMultiplier>=1. | sales_listings 원문/가격/상태/관측+활성 mapping_rules·제안·상품/옵션·대기 주문/다음 일정 | externalUrl은 커넥터 안전 URL 생성. 외부 URL 저장 칼럼을 가정하지 않음. GAP-01. |
| `Preparation` | 파생 | 두 count>=0와 asOf 모두 필수; snapshot 집계이며 영속 수치 원장 아님. | DB-INVARIANT-10의 활성/준비 상품 COUNT와 조회 시각 | 상품·SKU·공급처·일정 원자성, 별도 준비 수 원장 없음. |
| `Capability` | 전달 전용 | kind8종/method4종/availability3종 enum, reason·pocRefs 필수. | 배포 커넥터 registry의 kind/method/지원 상태·PoC 근거 | 지원 가능성과 connection_operations의 선택/활성 설정을 구분. |
| `Connection` | 영속/파생 | toss_shopping만, credentialExpiresAt/lastSuccessAt/nextCollectionAt/failureCode/helpUrl nullable; loginState4종. | channel_connections·connection_operations·credential_ref 존재/만료, 기기 상태·안전 도움말 | loginState 점검 저장·failureCode 상세는 GAP-09. 토스는 서버 API, 브라우저 세션과 혼동 금지. |
| `ConnectionCapabilities` | 전달 전용 | provider/outboundIps/capabilities/notice 필수; 설정/배포 정보. | 배포 커넥터 registry+인프라 outbound IP 설정·안내 | 공식 IP/지원표를 tenant 테이블로 복제하지 않음. |
| `ScheduleSettings` | 영속/파생 | 8키 필수; defaultTimes 1~24·collectLeadMinutes=45·optionalCollectionMinutes>=15, browserWindow 3키. | schedule_slots·execution_windows·connection_operations·sellers.timezone, collectLead=45 | D03. 시작=끝 422 코드·좁히기/경고는 해소; defaultTimes/선택 수집·autoOrderAck 범위/합성 revision은 G09-B/A. |
| `Supplier` | 영속/파생 | contactName/phone 필수, email/확인분/플랫폼/양식/방 nullable; type3·channel6·mode2종. | suppliers의 이름/kind/채널/모드/양식/방 비교값+supplier_connections | contact_ref의 contactName/phone/email 저장 상세·confirmationDueMinutes 표현·platformMethod는 GAP-09. 카카오 로그인 수집값과 별개. |
| `Tracking` | 영속/파생 | 7키 필수, confirmedAt만 nullable; 번호 문자열·validationErrors[]·source4종. | shipments 원 번호/택배사/검증/수령시각+job 관측으로 confirmedAt, tracking_reservations | 회수 송장은 claims 세부 모델 GAP-09. 택배사 달라도 번호 충돌 차단. |
| `OrderItem` | 영속/파생 | quantity>=1·recipient 필수, 연결/기한/관측 nullable; tracking·claimIds·교환 참조 중첩. | orders/order_items·활성 fulfillment_runs·mapping·order_recipients·shipment·claims·po_assignments | revision 합성 CAS·배송 주소 구조는 GAP-09/P3. isExchangeReplacement는 이행/외부 원 유형에서 파생, 새 매출 아님. |
| `BatchLine` | 영속/파생 | 9키 필수; product/option/exclusionReason nullable, included boolean·행 revision>=0. | po_lines snapshot·po_exclusions·fulfillment_runs의 상품/수량/포함/제외 | revision 투영·행 CAS는 GAP-09. freeze 후 포함 목록 불변. |
| `Batch` | 영속/파생 | lines[]/count 필수; 확인/전달/잠금/만료/preview/evidence nullable·channel6종. | purchase_orders·po_lines/exclusions·suppliers·delivery_attempts·portal_grants | previewFileId의 차수-자산 연결 및 deliveredAt/confirmedAt 선택 규칙은 GAP-09. share 저장은 3.5로 보강. |
| `Claim` | 영속/파생 | reason 비NULL 필수. occurredAt 키는 필수이고 occurredAt = external_created_at이며 없으면 null, observedAt은 별도이고 대신 채우지 않음; kind4종, 상태/회수/환불 nullable. | claims의 독립 취소/반품 상태·기한·외부 원 상태+supplier_replies/사진/재발송 | reason·회수 송장·refundRawState/Amount 외부값 부재 표시 규칙은 GAP-09. 환불 계산 금지. |
| `Exception` | 영속/파생 | category4종·state enum; due/urgent/deferred nullable, immediate 별도·actions는 현재 권한 투영. | exceptions·exception_targets·원인 도메인·상품 연결, actions/영향 수는 현재 상태에서 계산 | 고정 action 문자열을 저장 권한으로 사용하지 않음. 즉시긴급 dueAt NULL 유지. |
| `Activity` | 영속/파생 | actorType4종·actorId nullable, operationId/method/traceId 필수, verificationAt nullable. | state_events.actor_type/actor_id/occurred_at와 job_attempt_events·증거 참조; actorType은 저장된 타입을 공개 enum으로 투영 | actor_id로 타입을 추측하는 API §9 source는 정정 필요. operationId/method/traceId/verificationAt 통합 투영은 G09-J. |
| `Notification` | 영속/파생 | eventId/occurredAt 필수, due/read/resolved nullable; 알림 생성·읽음·해결 구분. | notifications·state_events.occurred_at·업무 대상/예외 JOIN, 읽음은 read_at | occurredAt=state_events.occurred_at로 DB 저장 의미 해소; API §9의 created_at 병기/KG-05는 낡은 표현. cursor·전달 확인은 GAP-06. |
| `Dashboard` | 파생 | connections/openBatches/exceptionGroups/urgentItems 중첩, preparation/revenue/asOf 필수. | 상품 기준 Connection/Preparation/Batch/Exception/Revenue 조합 | 독립 dashboard 저장 모델 없음. 일관된 조회 snapshot 범위는 BE/API 수렴. |
| `File` | 영속/파생 | purpose7종/state4종; name/sha256/errors 필수, mediaType/sizeBytes/expiresAt nullable. | file_assets 검사 상태/실제 형식/크기/content_hash/삭제 기한 | name은 purpose에서 정하고 errors는 file_inspection_errors에 저장(§25). errors의 null은 API 개정 T277-164. 원 파일명 PII와 object_key를 공개 응답에 복사 금지. |
| `ImportRow` | 영속/미수렴 | rowId/rowNumber/revision/state/errors/values 필수; intakeId만 nullable, 값은 ImportRowValues. | 주문 접수는 intake_lines.id/row_number/errors/값, 등록 후 intake 연결 | G09-F. 세 kind의 rowId/수정 CAS/state/values/errors·성공행 재생 미수렴; 정상 상품/송장 테이블로 오류 초안 흡수 금지. |
| `Import` | 파생/미수렴 | kind3종/state6종·9키 필수; rows/ignoredColumns와 유효/오류 집계, revision>=0. | intake_batches/file_assets와 검증 receipt의 접수/오류 집계 | G09-F. orders/products/tracking 모두 ID·revision·집계·행 재생 저장 미수렴; receipt ID와 import ID 동일성도 확정 아님. |
| `IntakeLine` | 영속 입력 | 5키 필수·product/option/channel 비NULL·quantity>=1, saleAmount nullable. | intake_lines.sale_option_id/quantity+상품·source JOIN, 등록 시 order_items로 전환 | saleAmount·행별 salesChannel의 초안 저장 상세는 GAP-09. form 선택과 구매 수량을 분리. |
| `IntakeDraftLine` | 영속 입력 | 5키 필수 nullable, quantity에 >=1 없음; 불완전 초안 결손 보존. | intake_lines의 nullable 후보/quantity+source, 검증 전 결손 보존 | saleAmount 저장·line별 source는 GAP-09. 미상 값을 임의 보충하지 않음. |
| `Intake` | 영속/파생 | source4종 필수, lines=IntakeDraftLine[]; recipient/결제시각/기한 nullable, 오류·확신도 중첩. | intakes·intake_lines·암호화 수취인·오류/확신도·등록 orders/items JOIN | 중복 의심 후보/recipient 헤더 투영·가격 세부는 GAP-09, 공개 form FK는 이번 보강. |
| `IntakeConfirmed` | 전달 입력/영속 결과 | lines=IntakeLine[]·Recipient·memo·paymentConfirmed 필수, duplicateDisposition 필수 nullable. | 확인한 행/수취인/메모·판매자 확인/결제 시각은 intake와 주문으로 원자 반영 | duplicateDisposition 선택 감사의 정확 metadata는 GAP-09. 확인과 결제를 구분. |
| `SupplierFact` | 영속 입력 | kind/observedAt/note 필수; reason/tracking/stopResult/inspection/photo 선택·종류별 업무 guard. | supplier_replies.result/reason·shipment/photo FK·occurred_at, 현재 이행/claim에 사실 반영 | note/inspection/stopResult의 상세 typed 저장은 GAP-09, free text PII 금지. 포털 UUID 대응은 6.1. |
| `PortalAccess` | 파생/일회성 | grant/이름/kind/readOnly/csrf 필수; batch/claim/item/expiresAt 키 필수 nullable. | portal_grants의 범위/만료+seller/supplier 표시, readOnly는 잠금에서 파생 | CSRF는 세션 응답, capability 원문 비저장. OTP/세션 TTL은 API-KG-01. |
| `PortalLine` | 파생 | recipient 필수; dueAt/memo/tracking nullable, writeLocked·revision은 현재 item 기준. | grant가 허용한 po_lines/fulfillment/order_recipients/tracking, writeLocked는 해당 item 잠금 | revision 합성·배송 주소 투영은 GAP-09. 다른 차수/잠긴 행 반영 금지. |
| `PortalBatch` | 파생 | lines[] 필수·confirmationDueAt/expiresAt nullable; readOnly와 행 잠금 구분. | portal_grants→purchase_orders/lines·표시명·행별 잠금. 확인 기한은 `so_confirmation_due_at`의 결과이고 `purchase_orders.confirmation_due_at`이 아니다(§27.7) | 최종 행 종료+7일 만료. DTO 전문 PII cache 저장 안 함. |
| `PortalReturn` | 파생 | 수취인 없음; reason/returnState 필수·tracking/inspection/expiresAt nullable·사진 배열. | grant의 claim+item→claims/supplier_replies/사진·회수 사실 | 수취인 필드 없음. reason/collectionTracking 상세는 GAP-09, 종결+7일. |
| `ReplyRow` | 전달 입력/영속 사실 | orderItemId/expectedRevision>=0/fact 필수, fact의 종류별 입력은 SupplierFact. | line/claim+item·expectedRevision 확인 후 supplier_replies에 fact 저장 | expectedRevision 자체는 현재 상태가 아니며 접수 지문/검증 근거. 6.1의 다행 키 보강. |
| `RowResult` | 파생/선택 영속 | rowId/outcome/errors 필수, revision/code 필수 nullable; outcome accepted/duplicate/rejected. | receipt의 대상별 결과 참조+현재 revision·가린 오류에서 투영 | 성공행 재생의 정확 비민감 저장 형식은 GAP-09. rows를 독립 업무 상태로 복제 안 함. |
| `RowReceipt` | 영속 참조/파생 | receiptId/acceptedAt/results[] 필수·행 단위 부분 성공, receipt는 업무 완료 아님. | command_receipts.id/received_at+대상별 결과 참조 | request UUID는 supplier_replies.client_request_uuid와 같음. result 배열 저장 형식은 GAP-09. |
| `ShareAttempt` | 영속/파생/일회성 | batchId/claimId/fileId/commandId/linkUrl nullable; callbackArgs.share_attempt 필수, message는 현재 조립. | share_attempts→batch XOR claim·만료·kind·template·file/grant, runner_commands 역조회 | 3.5·6.3 저장 보강됨. message/callbackArgs·file/command 역관계 검토; 정확 TTL/일회 URL 재수신은 GAP-06/API-KG-04. |
| `Runner` | 영속/파생 | loginStates=RunnerLoginState[]·aiStatus nullable, waitingJobsByKind는 공급사2종 집계. | runner_devices·registrations·jobs 영향 수·최소 버전 config·회수 시각 | loginStates 점검 보고/aiStatus 읽기 보관 형식은 GAP-09. 로컬 AI 설정 원격 편집 금지. |
| `PairingCode` | 일회성/영속 참조 | 4키 필수·replacesRunnerId nullable, code 원문은 일회 응답. | runner_registrations id/code_hash/만료/교체 확인 | 원 code는 10분 1회 응답, 원문 DB 저장 없음. 일회 자격 재생 방식 API-KG-02. |
| `RunnerCredential` | 일회성/파생 | 5키 필수 비NULL; accessToken은 일회 자격, scopes3종·epoch는 현 YAML 일반 문자열. | runner_devices 및 platform_control 현재 epoch로 token/scopes 발급 | 토큰 원문 비저장·요청마다 기기 세대/epoch 검사. 발급 TTL은 기술 시작값, API-KG-02. |
| `RunnerBudget` | 영속/파생 | windowStart/end와 잔여3종 필수, blockedUntil/retryAt nullable; 자정 초기화 아님. | execution_scopes/windows·browser_budget_windows 사용량/차단으로 잔여 계산 | 창 단위 snapshot·자정 리셋 없음, 계정/기기 합산 검사. 정확 분/시간 rolling 집계 P3 수렴. |
| `SignedProcedure` | 전달 전용/배포 자산 | 8키 필수·algorithm=Ed25519; steps[].action7종·selector/valueRef 필수 nullable. | 서명된 배포 registry에서 절차 본문, jobs.procedure_version에는 판 참조만 | 키/직렬화·신뢰 경로는 API-KG-02. steps를 DB 실행 코드로 저장하지 않음. |
| `QueryWindow` | 전달/영속 checkpoint | start/end UTC 필수; checkpoint의 가변 완료 범위와 실행 고정 입력 구별. | collection_checkpoints.window_from/window_to와 마지막 성공 범위로 작업 입력 구성 | 이번 실행의 고정 입력 snapshot 세부는 GAP-09. 조회 범위와 완료 watermark를 구분. |
| `TaskOrderCollect` | 전달 전용/영속 참조 | input.window(start/end)·statuses[] 필수, 이번 실행의 조회창/필터 고정은 G09-H. | jobs.kind·collection_checkpoints와 조회창/대상 상태 필터에서 제한된 입력 조립. DTO 본문 통째 저장 없음 | statuses와 이번 query window snapshot 저장은 GAP-09; P3 의미 고정 후 구현. |
| `TaskOrderAck` | 전달 전용/영속 참조 | input.orderItemIds[] 필수, 대상은 job_targets에 묶고 인수 뒤 확장 금지. | jobs.kind·job_targets.order_item_id와 target_revision에서 제한된 입력 조립. DTO 본문 통째 저장 없음 | 대상 집합을 인수 후 임의 확장하지 않음; P3 의미 고정 후 구현. |
| `TaskShipmentWrite` | 전달 전용/영속 참조 | input.orderItemId/carrierCode/trackingNumber 필수, shipment revision 고정은 G09-H. | jobs.kind·job_targets→fulfillment/shipment revision의 택배사·번호에서 제한된 입력 조립. DTO 본문 통째 저장 없음 | 송장 snapshot/permit·동일 업무 key를 사용; P3 의미 고정 후 구현. |
| `TaskShipmentUpdate` | 전달 전용/영속 참조 | 필수 입력은 shipment.write와 같으나 별도 kind/새 shipment revision. | jobs.kind·job_targets→수정 shipment revision의 택배사·번호에서 제한된 입력 조립. DTO 본문 통째 저장 없음 | 새 revision과 같은 시도의 재시도를 구분; P3 의미 고정 후 구현. |
| `TaskClaimRead` | 전달 전용/영속 참조 | input.window·orderItemIds[] 필수, checkpoint/이번 입력 구분 G09-H. | jobs.kind·collection_checkpoints 조회창·선택 order_item targets에서 제한된 입력 조립. DTO 본문 통째 저장 없음 | 이번 조회창 snapshot 저장은 GAP-09; P3 의미 고정 후 구현. |
| `TaskProductList` | 전달 전용/영속 참조 | input.fullScan 필수 boolean, 실행 시도별 고정 저장은 G09-H. | jobs.kind와 product.list 실행 대상에서 제한된 입력 조립. DTO 본문 통째 저장 없음 | fullScan의 시도별 입력 snapshot 저장은 GAP-09; P3 의미 고정 후 구현. |
| `TaskSupplierUpload` | 전달 전용/영속 참조 | input.batchId/templateFileId 필수, 차수-파일 연결 보존은 G09-H. | job_targets.batch_id→purchase_orders.template_revision·file_assets에서 제한된 입력 조립. DTO 본문 통째 저장 없음 | templateFileId/차수 자산 연결 세부는 GAP-09; P3 의미 고정 후 구현. |
| `TaskSupplierTracking` | 전달 전용/영속 참조 | input.batchId 필수, 현재 공급사 scope/차수 소속 검증. | jobs.kind·job_targets.batch_id→공급사 계정에서 제한된 입력 조립. DTO 본문 통째 저장 없음 | 같은 공급사/차수 범위 검증; P3 의미 고정 후 구현. |
| `JobTask` | 전달 union | kind discriminator로 Task8종 oneOf; 모든 input의 필수/nullable은 아래 개별 행. | 8종 Task discriminator. jobs.kind/read_write/method/location와 targets에서 조립 | 각 Task 행의 남은 저장 수렴을 따른다. 새로운 kind 없음. |
| `Job` | 영속/파생 | 25키 필수; notAfter 현 YAML 비NULL, confirmationUntil/attemptId 등 nullable. R28 차이는 G09-I. | jobs/targets·현재 attempt/account lease·permit의 confirmation_until·상태 이력·시간 판정 | D04·G09-H/I. camelCase C-08 해소; 조회 notAfter null·confirmationUntil/epoch source는 R28 API 미반영. 고정 입력/추가 일정·사유 잔여. |
| `JobLease` | 영속/일회성/전달 | 13키 필수·procedure/budget nullable, mode2종·세대>=1·job은 현 공통 Job 참조. | account_leases.id/generation/epoch/token_hash·job_attempts·기기 세대+Job/절차/예산 조립 | D05·G09-I. camelCase 해소; token 원문 비저장, 현재 발급 계보 검사. R28 임대 비NULL notAfter·epoch 정규 범위/API source 수정 남음. |
| `LeaseContext` | 전달 검증값 | 4키 필수 비NULL·leaseGeneration>=1; recoveryEpoch 현 YAML 일반 ID 문자열. | account_leases/job_attempts의 현재 lease/attempt/generation/epoch와 대조 | D06·G09-I. 현재 시도/세대/epoch 검증값이며 새 임대 생성 권한 아님. epoch 정규 표현/API source 수정 남음. |
| `JobProgress` | 영속 사건/전달 | 9키 필수; sequence>=1, stage7종·completedItems/totalItems>=0; 원래 존재한 sequence. | job_attempt_events.progress_sequence/request_digest·단계·가린 건수/관측 시각 | D07. sequence는 draft.2부터 존재, draft.4 progress_sequence+digest 보강됨. 건수 metadata 저장은 G09-H; 완료 증거와 구별. |
| `WritePermit` | 영속/전달 | 6키 필수 비NULL; guardRevision>=0, expiresAt/confirmationUntil UTC. | job_write_permits.id/lease_id/attempt_id/guard_revision/expires_at/confirmation_until | D08·G09-I. C-08 이름 해소; attempt당 하나/시작·만료·확인기한은 3.5·6.2 보강. 재생을 외부 재송신 권한으로 쓰지 않음. |
| `Observation` | 영속 검증 근거/전달 | 7키 필수; carrier/번호/증거 nullable, result=applied/not_applied/unknown. | job_targets의 관측/결과·shipments/외부 원 상태·job_attempt_events의 evidence 참조 | targetId와 실제 대상 소속·직전/직후 조회 순서 검증. 관측 snapshot 세부 타입은 P3, 원 payload 전체 저장 금지. |
| `NormalizedOrder` | 영속 입력 | 수량>=1·Recipient 필수; 금액/외부옵션/교환 참조/기한 nullable, orderType2종. | 검증 후 orders/order_items·order_recipients·fulfillment_runs·교환 claim 참조로 분해 | 원 식별자 seller/source 유일·PII 분리. 외부 교환 참조와 가격 의미는 GAP-01. |
| `ClaimSnapshot` | 영속 입력 | reason/observedAt 비NULL 필수. occurredAt 키는 필수이고 occurredAt = external_created_at이며 없으면 null, observedAt으로 대신 채우지 않음; group/dueAt/isRefunded nullable; isRefunded null≠false. | claims 외부 ID/원 상태/시각/기한과 order_item 연결 | reason/isRefunded snapshot 세부는 GAP-09, 외부값 부재와 FALSE를 혼동하지 않음. |
| `ProductItem` | 영속 입력 | product/option 원문·상태/관측 필수; externalOptionId/price nullable. | sales_listings의 상품/옵션 ID·원문·가격/판매상태/관측 시각 | 원문 3값 승인 mapping 유지. option ID/가격은 GAP-01. |
| `ResultOrderCollect` | 전달 전용/영속 결과 | kind const·items=NormalizedOrder[]·hasMore·nextCursor 모두 필수; nextCursor만 nullable, 성공 범위만 checkpoint 반영. | NormalizedOrder→orders/items/recipients로 검증 후 분해. hasMore/nextCursor는 성공한 collection_checkpoints 범위만 반영 | result envelope/PII 전체 보관 없음. 개별 item의 미수렴·부분 성공을 계승. |
| `ResultClaimRead` | 전달 전용/영속 결과 | kind const·items=ClaimSnapshot[]·hasMore·nextCursor 모두 필수; nextCursor만 nullable, 성공 범위만 checkpoint 반영. | ClaimSnapshot→claims로 검증 후 분해. hasMore/nextCursor는 성공한 collection_checkpoints 범위만 반영 | result envelope/PII 전체 보관 없음. 개별 item의 미수렴·부분 성공을 계승. |
| `ResultProductList` | 전달 전용/영속 결과 | kind const·items=ProductItem[]·hasMore·nextCursor 모두 필수; nextCursor만 nullable, 성공 범위만 checkpoint 반영. | ProductItem→sales_listings로 검증 후 분해. hasMore/nextCursor는 성공한 collection_checkpoints 범위만 반영 | result envelope/PII 전체 보관 없음. 개별 item의 미수렴·부분 성공을 계승. |
| `ResultOrderAck` | 전달 전용/영속 결과 | kind const·items=Observation[]·hasMore·nextCursor 모두 필수; nextCursor만 nullable, 성공 범위만 checkpoint 반영. | Observation→job_targets/외부 원 상태로 검증 후 분해. hasMore/nextCursor는 성공한 collection_checkpoints 범위만 반영 | result envelope/PII 전체 보관 없음. 개별 item의 미수렴·부분 성공을 계승. |
| `ResultShipmentWrite` | 전달 전용/영속 결과 | kind const·items=Observation[]·hasMore·nextCursor 모두 필수; nextCursor만 nullable, 성공 범위만 checkpoint 반영. | Observation→shipments/fulfillment/job_targets로 검증 후 분해. hasMore/nextCursor는 성공한 collection_checkpoints 범위만 반영 | result envelope/PII 전체 보관 없음. 개별 item의 미수렴·부분 성공을 계승. |
| `ResultShipmentUpdate` | 전달 전용/영속 결과 | kind const·items=Observation[]·hasMore·nextCursor 모두 필수; nextCursor만 nullable, 성공 범위만 checkpoint 반영. | Observation→수정 shipment/fulfillment/job_targets로 검증 후 분해. hasMore/nextCursor는 성공한 collection_checkpoints 범위만 반영 | result envelope/PII 전체 보관 없음. 개별 item의 미수렴·부분 성공을 계승. |
| `ResultSupplierUpload` | 전달 전용/영속 결과 | kind const·items=Observation[]·hasMore·nextCursor 모두 필수; nextCursor만 nullable, 성공 범위만 checkpoint 반영. | Observation→차수 delivery/행별 job_targets로 검증 후 분해. hasMore/nextCursor는 성공한 collection_checkpoints 범위만 반영 | result envelope/PII 전체 보관 없음. 개별 item의 미수렴·부분 성공을 계승. |
| `ResultSupplierTracking` | 전달 전용/영속 결과 | kind const·items=Tracking[]·hasMore·nextCursor 모두 필수; nextCursor만 nullable, 성공 범위만 checkpoint 반영. | Tracking→shipments·검증 결과로 검증 후 분해. hasMore/nextCursor는 성공한 collection_checkpoints 범위만 반영 | result envelope/PII 전체 보관 없음. 개별 item의 미수렴·부분 성공을 계승. |
| `NormalizedResult` | 전달 union | kind discriminator로 Result8종 oneOf; 현재 task kind와 동일해야 함. | 8종 Result discriminator, 검증 뒤 도메인별 저장 | 다른 kind의 결과를 현재 Job에 반영하지 않음. union 자체 테이블 없음. |
| `JobResultSubmission` | 전달 입력/영속 결과 | 9키 필수; result=NormalizedResult/null·관측/증거 배열, outcome5종·세대>=1. | 현재 lease/attempt/epoch 확인→NormalizedResult 도메인 저장+observations/증거+접수 결과 | D09·G09-H/I. C-08 이름 해소; completedAt는 실행기 시각, 만료는 DB 시각. 중첩 결과/관측 metadata 잔여. |
| `HumanCheck` | 영속/파생 | 11키 필수·gate4종/state5종, connection/supplierConnection/evidence nullable. | human_checks의 Job/기기/scope/gate/state/만료/가린 evidence, impact는 대상에서 파생 | 3.5·6.3 저장 보강됨. 웹 resume_requested와 실행기 재검증 resolved 분리; 대기 TTL·실행 시험은 GAP-06. |
| `RunnerCommand` | 영속/파생 | 8키 필수·kind4종/state4종, connection/job/share/supplierConnection nullable; expired enum 없음. | runner_commands id/kind/state/not_after+scope→connection XOR supplierConnection, Job/share 참조 | I02. HTTPS 결과만 수신/완료 반영, stable identity/세대/불명 효과 저장 보강됨. C-07 신호 축소는 D10에서 해소. |
| `RunnerHint` | 전달 전용 | eventId/type/occurredAt 필수, type는 현재 3종·명령/알림 enum 삭제. | WSS 연결 상태/브라우저 Job 도착 알림, 영속 업무 원본은 HTTPS 조회 | D10. 세 enum만 남아 C-07 해소; HTTPS로 상태 복구. 로컬 명령·PC 알림·AI 원격 시작 신호 없음. |
| `AIStatus` | 파생/로컬 읽기 | 10키 필수·runnerId/oldestExpiresAt/lastProcessedAt/failureCode nullable; programs[].state5종. | 로컬 enabled/programs/schedule/limit/usage 보고+ai_tasks의 pendingCount/oldestExpiresAt·submissions 최종 처리 | G09-K. 로컬 프로그램/예약/한도/사용량·실패 보고의 저장/신선도 미수렴; 서버 원격 설정·AI 시작으로 확대 금지. |
| `AITask` | 영속/파생 | kind2종·candidates[].4필드·출력 schema 필수; proposal nullable, 후보/입력 판 고정. | ai_tasks kind/상태/가린 입력/입력 판/candidate_snapshot/제안, output_schema_version→배포 registry | 3.4·6.4의 claim·candidate_snapshot·input_revision 저장 보강됨. API §9/KG-07의 저장 대기는 낡음; IPC/TTL/실제 시험은 GAP-06. |
| `AILease` | 영속/일회성/전달 | 7키 필수 비NULL·leaseGeneration>=1; task는 AITask, token 원문 비저장. | ai_claims.id/attempt/generation/만료/token_hash/epoch+ai_tasks의 현재 claim·기기 귀속 | D11·I03. 원자 인수/7필드 저장 대응은 draft.4 보강됨; 이름 해소. epoch 표현은 G09-I, TTL/일회 자격 재수신은 GAP-06. |
| `AIResult` | 전달 입력/영속 제안 | 9키 필수·output5키 필수·후보 ID/quantity/recipientNameToken nullable, confidence 0~1. | 유효 ai_claims와 대조 후 ai_submissions의 provider/cli/model/template/검증·ai_tasks 제안 | D12·I03. 이름 해소·ai_submissions 및 제안 저장 있음; output의 null은 미제안. 최초 유효 CAS·후보/가림 재검증, 실제 시험 남음. |
| `OrderForm` | 영속/파생/일회성 | 5키 필수·lines=IntakeLine[]·publicUrl 비NULL·expiresAt nullable. 선택 목록과 구매행 혼동. | order_forms·order_form_lines 선택 목록+listing/option JOIN, 최초 publicUrl token | GAP-10·I06. listingIds만으로 IntakeLine의 구매 quantity/saleAmount를 만들 근거 없음. 수량1/금액0 금지; form/선택목록/접수 FK는 있음. |
| `PublicForm` | 파생 | title/options/expiresAt 필수; option ID/이름 필수·price nullable, 구매 수량 필드 없음. | 유효 form capability가 허용한 선택 listing/option의 현재 이름/가격+form 만료 | I06·GAP-10. 선택 목록의 현재 가격 nullable 유지, 전체 판매 목록/다른 제출 노출 금지. 기본 만료는 GAP-02. |
| `PublicSubmission` | 영속 참조/전달 | submissionId/state=확인필요/receivedAt 모두 필수; 수취인 응답 없음. | intakes.id를 submissionId, state=확인필요·received_at만 반환. form+receipt FK | I06. state=확인필요는 접수 사실; 공개 결제/등록/다른 제출 조회 불가. 초안 PII 정리는 GAP-02. |
| `ProductPage` | 파생/전달 전용 | items[]/nextCursor/hasMore/asOf 모두 필수; nextCursor만 nullable, item은 해당 DTO 검증/잔여 계승. | `products→옵션/판매 연결` 권한 범위의 Product 배열+cursor/hasMore/asOf. 목록 envelope 저장 안 함 | 해당 item DTO 행의 수렴 조건 계승. cursor는 권한/필터/정렬/snapshot에 결합. |
| `OptionPage` | 파생/전달 전용 | items[]/nextCursor/hasMore/asOf 모두 필수; nextCursor만 nullable, item은 해당 DTO 검증/잔여 계승. | `sale_options` 권한 범위의 SalesOption 배열+cursor/hasMore/asOf. 목록 envelope 저장 안 함 | 해당 item DTO 행의 수렴 조건 계승. cursor는 권한/필터/정렬/snapshot에 결합. |
| `ListingPage` | 파생/전달 전용 | items[]/nextCursor/hasMore/asOf 모두 필수; nextCursor만 nullable, item은 해당 DTO 검증/잔여 계승. | `sales_listings/mapping_rules` 권한 범위의 Listing 배열+cursor/hasMore/asOf. 목록 envelope 저장 안 함 | 해당 item DTO 행의 수렴 조건 계승. cursor는 권한/필터/정렬/snapshot에 결합. |
| `ConnectionPage` | 파생/전달 전용 | items[]/nextCursor/hasMore/asOf 모두 필수; nextCursor만 nullable, item은 해당 DTO 검증/잔여 계승. | `channel_connections` 권한 범위의 Connection 배열+cursor/hasMore/asOf. 목록 envelope 저장 안 함 | 해당 item DTO 행의 수렴 조건 계승. cursor는 권한/필터/정렬/snapshot에 결합. |
| `SupplierPage` | 파생/전달 전용 | items[]/nextCursor/hasMore/asOf 모두 필수; nextCursor만 nullable, item은 해당 DTO 검증/잔여 계승. | `suppliers` 권한 범위의 Supplier 배열+cursor/hasMore/asOf. 목록 envelope 저장 안 함 | 해당 item DTO 행의 수렴 조건 계승. cursor는 권한/필터/정렬/snapshot에 결합. |
| `OrderPage` | 파생/전달 전용 | items[]/nextCursor/hasMore/asOf 모두 필수; nextCursor만 nullable, item은 해당 DTO 검증/잔여 계승. | `orders/items/fulfillment_runs` 권한 범위의 OrderItem 배열+cursor/hasMore/asOf. 목록 envelope 저장 안 함 | 해당 item DTO 행의 수렴 조건 계승. cursor는 권한/필터/정렬/snapshot에 결합. |
| `BatchPage` | 파생/전달 전용 | items[]/nextCursor/hasMore/asOf 모두 필수; nextCursor만 nullable, item은 해당 DTO 검증/잔여 계승. | `purchase_orders` 권한 범위의 Batch 배열+cursor/hasMore/asOf. 목록 envelope 저장 안 함 | 해당 item DTO 행의 수렴 조건 계승. cursor는 권한/필터/정렬/snapshot에 결합. |
| `ClaimPage` | 파생/전달 전용 | items[]/nextCursor/hasMore/asOf 모두 필수; nextCursor만 nullable, item은 해당 DTO 검증/잔여 계승. | `claims` 권한 범위의 Claim 배열+cursor/hasMore/asOf. 목록 envelope 저장 안 함 | 해당 item DTO 행의 수렴 조건 계승. cursor는 권한/필터/정렬/snapshot에 결합. |
| `ExceptionPage` | 파생/전달 전용 | items[]/nextCursor/hasMore/asOf 모두 필수; nextCursor만 nullable, item은 해당 DTO 검증/잔여 계승. | `exceptions/exception_targets` 권한 범위의 Exception 배열+cursor/hasMore/asOf. 목록 envelope 저장 안 함 | 해당 item DTO 행의 수렴 조건 계승. cursor는 권한/필터/정렬/snapshot에 결합. |
| `ActivityPage` | 파생/전달 전용 | items[]/nextCursor/hasMore/asOf 모두 필수; nextCursor만 nullable, item은 해당 DTO 검증/잔여 계승. | `state_events/job_attempt_events` 권한 범위의 Activity 배열+cursor/hasMore/asOf. 목록 envelope 저장 안 함 | 해당 item DTO 행의 수렴 조건 계승. cursor는 권한/필터/정렬/snapshot에 결합. |
| `NotificationPage` | 파생/전달 전용 | items[]/nextCursor/hasMore/asOf 모두 필수; nextCursor만 nullable, item은 해당 DTO 검증/잔여 계승. | `notifications` 권한 범위의 Notification 배열+cursor/hasMore/asOf. 목록 envelope 저장 안 함 | 해당 item DTO 행의 수렴 조건 계승. cursor는 권한/필터/정렬/snapshot에 결합. 정확 PC 알림 재생 수명은 GAP-06. |
| `IntakePage` | 파생/전달 전용 | items[]/nextCursor/hasMore/asOf 모두 필수; nextCursor만 nullable, item은 해당 DTO 검증/잔여 계승. | `intakes` 권한 범위의 Intake 배열+cursor/hasMore/asOf. 목록 envelope 저장 안 함 | 해당 item DTO 행의 수렴 조건 계승. cursor는 권한/필터/정렬/snapshot에 결합. |
| `RunnerPage` | 파생/전달 전용 | items[]/nextCursor/hasMore/asOf 모두 필수; nextCursor만 nullable, item은 해당 DTO 검증/잔여 계승. | `runner_devices/registrations` 권한 범위의 Runner 배열+cursor/hasMore/asOf. 목록 envelope 저장 안 함 | 해당 item DTO 행의 수렴 조건 계승. cursor는 권한/필터/정렬/snapshot에 결합. |
| `JobPage` | 파생/전달 전용 | items[]/nextCursor/hasMore/asOf 모두 필수; nextCursor만 nullable, item은 해당 DTO 검증/잔여 계승. | `jobs` 권한 범위의 Job 배열+cursor/hasMore/asOf. 목록 envelope 저장 안 함 | 해당 item DTO 행의 수렴 조건 계승. cursor는 권한/필터/정렬/snapshot에 결합. |
| `HumanCheckPage` | 파생/전달 전용 | items[]/nextCursor/hasMore/asOf 모두 필수; nextCursor만 nullable, item은 해당 DTO 검증/잔여 계승. | `human_checks` 권한 범위의 HumanCheck 배열+cursor/hasMore/asOf. 목록 envelope 저장 안 함 | 해당 item DTO 행의 수렴 조건 계승. cursor는 권한/필터/정렬/snapshot에 결합. |
| `AITaskPage` | 파생/전달 전용 | items[]/nextCursor/hasMore/asOf 모두 필수; nextCursor만 nullable, item은 해당 DTO 검증/잔여 계승. | `ai_tasks` 권한 범위의 AITask 배열+cursor/hasMore/asOf. 목록 envelope 저장 안 함 | 해당 item DTO 행의 수렴 조건 계승. cursor는 권한/필터/정렬/snapshot에 결합. |
| `RunnerCommandPage` | 파생/전달 전용 | items[]/nextCursor/hasMore/asOf 모두 필수; nextCursor만 nullable, item은 해당 DTO 검증/잔여 계승. | `runner_commands` 권한 범위의 RunnerCommand 배열+cursor/hasMore/asOf. 목록 envelope 저장 안 함 | 해당 item DTO 행의 수렴 조건 계승. cursor는 권한/필터/정렬/snapshot에 결합. |
| `RuntimeProof` | 전달 전용 | keyId/algorithm/serializationVersion/sha256/signature 필수 문자열, 설명만 변경. | worker 런타임 서명 keyId/알고리즘/직렬화판/hash/signature | D13. 필드·required/type 불변, 설명만 camelCase. 서명·직렬화·신뢰 키/회전은 GAP-06, DB 비밀키 열을 만들지 않음. |
| `RecipientDraft` | 영속 초안 입력 | 5필드 모두 선택 nullable·길이0 허용; 등록용 Recipient의 필수 검증과 다름. | intake_lines.encrypted_recipient의 미확인/누락 이름·전화·우편번호·주소 | 검증 전 결손 보존, 등록 시 Recipient 검증. BR-009·GAP-02. JSON 원문 로그 금지. |
| `ImportRowValues` | 영속 초안/전달 입력 | 14필드 모두 선택 nullable; quantity에 정상행 >=1 제약 없음, recipient는 RecipientDraft. | 주문 행은 intake_lines 및 source·shipment 후보에서 검증, 성공 시 도메인 모델로 분해 | 상품·송장 오류행과 가격·외부번호·원문 입력의 전용 저장은 GAP-09. DB 정상행 제약을 초안에 적용해 누락을 소거하지 않음. |
| `ManualAction` | 파생/전달 전용 | 7키 필수·platformUrl/fileId/dueAt nullable; copyValues[].label/value 필수, 가림 적용. | jobs/예외/커넥터 안전 URL·현재 허용 복사값·file_assets/기한으로 조립 | reason/copyValues 세부 저장 근거는 GAP-09. PII 응답 전문 보관 금지·조회 때 권한/가림 적용. |
| `SupplierPlatformConnection` | 영속/파생 | 15키 필수; ID/플랫폼/방식/loginState 외 조회값 nullable; 예정과 성공 시각 구분. | supplier_connections/suppliers·execution_scopes·supplier.tracking/upload jobs의 최종/다음 일정 | D14. 실제 예정 jobs.scheduled_at/실제 성공 jobs.finished_at·없으면 null로 source 교정. 방식/점검/skipReason은 G09-C/H. |
| `RunnerLoginState` | 파생/미수렴 | scope별 oneOf 2종; connectionId 또는 supplierConnectionId 정확히 한 쪽, state3종·checkedAt nullable. | 현재 기기·계정 scope의 session_check 결과로 로그인됨/필요/확인못함·checkedAt 표시 | G09-C. 실제 scope별 상태/checkedAt 보고 저장·관측 수명 미수렴. oneOf의 connection/supplierConnection을 같은 ID로 합치지 않음. |

##### 11.2.2-b 기존 수정14개의 재현 근거 D01~14

아래 이름 목록은 YAML `components/schemas/<이름>`에서 직접 대조한다. D04~09·D11~12의 이름 변경은 **top-level snake_case 키와 required의 같은 키를 camelCase로 바꾼 것**이다. 해당 8개는 키를 역정규화하고 설명을 제외하면 필드 type/null/enum·중첩 구조/메타데이터가 기존 판과 같다. 필드명 변경만으로 DB 열을 추가하지 않으며, C-08의 JSON 이름 정리 대기를 현재 표에 남기지 않는다. 이는 R28의 의미/표현 불일치 해소와는 별개다.

| ID·schema | draft.2 → draft.3의 실제 차이 | 저장·현재 판정 |
| --- | --- | --- |
| D01 `Problem` | code enum에 KAKAO_CALLBACK_INVALID, KAKAO_LOGIN_CANCELED, KAKAO_ID_TOKEN_INVALID, SIGNUP_SESSION_INVALID, CONSENT_VERSION_CONFLICT, SIGNUP_CONSENT_REQUIRED, BUSINESS_WINDOW_START_EQUALS_END 추가; 그 밖의 필드/required 불변 | 가입 거절 receipt/동의 사건은 §6.5, 동일시간 422는 CHECK와 대응. 오류 전문 DB 복제 없음 |
| D02 `Session` | 설명을 ‘가입을 마친 대표 계정’으로 교정. 5필드·required/type 전부 불변 | owner 세션 투영 전용; signup 세션이나 현재 동의판 응답이 새로 생긴 것이 아님 |
| D03 `ScheduleSettings` | browserWindow 설명에 start≠end 및 end<start일 때 endsNextDay=true 검증 추가; 구조는 불변 | C-01 정확 오류와 성공 ScheduleSettingsResult/BusinessWindowWarning은 반영됨. 전역 저장/CAS는 G09-A/B |
| D04 `Job` | connectionId, supplierId, executionLocation, idempotencyKey, notAfter, confirmationUntil, attemptId, scheduledAt, startedAt, completedAt, retryAt, replayCount, resultCode, supplierConnectionId, resumeScheduledAt, urgentAt, supplierCutoffAt의 17키와 required 이름 변경; 설명 정리 | DB snake_case 열은 유지. notAfter는 현 YAML required·비NULL로 R28 조회 nullable 합의와 다름(G09-I) |
| D05 `JobLease` | leaseId, attemptId, leaseExpiresAt, leaseToken, runnerId, leaseGeneration, deviceKeyGeneration, recoveryEpoch, runtimeProof의 9키/required 이름 변경 | job/procedure/budget/mode는 그대로, procedure/budget nullable. 현재 발급 snapshot·일회 token 경계 유지 |
| D06 `LeaseContext` | leaseId, attemptId, leaseGeneration, recoveryEpoch의 4키/required 이름 변경 | 현재 시도 검증 입력이며 새 임대 권한 아님 |
| D07 `JobProgress` | leaseId, attemptId, leaseGeneration, recoveryEpoch의 4키/required 이름 변경 | sequence>=1은 draft.2부터 있던 필드. draft.4의 progress_sequence/같은 digest 재생·증가 검사 보강을 새 DTO 필드로 오인하지 않음 |
| D08 `WritePermit` | leaseId, attemptId의 2키/required 이름 변경; permitId/guardRevision/expiresAt/confirmationUntil 불변 | 6필드 비NULL·attempt당 한 허가 및 이미 시작한 쓰기 확인만. 저장됨은 실제 실행 검증과 다름 |
| D09 `JobResultSubmission` | leaseId, attemptId, leaseGeneration, recoveryEpoch의 4키/required 이름 변경 | result nullable 및 NormalizedResult 8종·outcome5종 불변. 현재 임대 검사 후 도메인별 분해 |
| D10 `RunnerHint` | type에서 commands_available/notifications_available 삭제. jobs_available/credential_revoked/minimum_version_changed만 유지, 설명도 축소 | C-07 신호 축소 해소. 업무·명령·PC 알림 원본은 HTTPS/SSE 등 각 경로, AI 원격 시작 신호 아님 |
| D11 `AILease` | leaseId, attemptId, leaseExpiresAt, leaseToken, leaseGeneration, recoveryEpoch의 6키/required 이름 변경 | task 포함 7필드 저장 대응은 §11.2.1. ai_claims/현재 task CAS 보강됨; 정확 TTL/자격 재수신은 잔여 |
| D12 `AIResult` | leaseId, attemptId, leaseGeneration, recoveryEpoch의 4키/required 이름 변경 | 중첩 output5키·nullable 후보/수량/이름 token·confidence 불변. ai_submissions와 validated_proposal에만 반영 |
| D13 `RuntimeProof` | 설명의 recovery_epoch/not_after를 recoveryEpoch/notAfter와 임대 용어로 정리 | 5필드·required/type 불변. 서명 직렬화/알고리즘/신뢰키는 여전히 KG-02 |
| D14 `SupplierPlatformConnection` | lastTrackingScheduledAt source의 Job.scheduled_at→Job.scheduledAt, lastTrackingSuccessAt·nextTrackingScheduledAt·nextUploadScheduledAt는 Job.*→jobs.* 메타데이터 교정 | 실저장은 그 계정의 실제 jobs.scheduled_at, 성공 jobs.finished_at MAX, 미래 등록 예정 MIN이며 없으면 null. 예정 시각을 성공으로 추정하지 않음. 필드/required/null/type는 불변 |

##### 11.2.2-c 공용 schema 밖 inline DTO·인증·쓰기 대조

paths의 requestBody 및 성공 response의 inline object/allOf/중첩 입력과 query/header·security를 함께 읽었다. 아래는 저장 의미별 묶음이며 전체 operation 목록은 복제하지 않는다. I01은 로그인 6개를 각각 남겨 인증과 저장 경계를 구별한다. inline 배열/응답 봉투는 독립 테이블이 아니다.

| 추적 | 실제 입력·응답 경계 | DB 저장/조회·잔여 |
| --- | --- | --- |
| I01-a `startKakaoLogin` | 인증 없는 GET→302 Location/거래 쿠키, JSON DTO 없음 | oidc_login_transactions의 state/nonce/거래 쿠키 hash·만료 저장. 원 자격 비저장, 허용 리다이렉트만 사용 |
| I01-b `completeKakaoLogin` | KakaoLoginFlow 쿠키와 query code/state/error/error_description→303·쿠키/동일 출처 이동, JSON body 없음 | §6.5의 pending→exchanging 단일 소비 CAS·nonce/ID token 검증 뒤 users/연결·signup XOR owner 세션. OIDC 저장 없음이라는 API의 낡은 KG와 구별; TTL/재가입 정책은 G11-C |
| I01-c `submitSignupConsents` | SignupSession+SignupCsrf·Origin/멱등키, SignupConsentSubmission→204·owner 쿠키, 기존 signup 폐기 | user namespace receipt·세 판/값·agree/decline/서버 시각·seller/세션 교체가 원자적. 교체 signup proof/현재 owner의 기존 동일 receipt 확인은 API security/문구에 없음(G11-A) |
| I01-d `logoutSeller` | SellerSession+SellerCsrf·Origin/멱등키, body 없음→204 | API와 DB §6.5의 구체 규칙은 현재 owner 세션만 회수. DB §3.5 뒤 일반 설명은 ‘필수 동의 전 제한 세션은 동의/로그아웃’이라고 넓게 써 내부 문구 차이 존재; 가입 전 로그아웃을 구현 허용으로 확정하지 않음(G11-A) |
| I01-e `requestAccountClosure` | owner+CSRF·Origin/멱등키, reason2종→202 accepted·세션 만료 | owner receipt→현재 연결 판 closure·attempt/하위 단계 저장, 즉시 모든 인증·새 선점 차단. accepted를 최종 완료/일반 getCommand 권한으로 읽지 않음 |
| I01-f `receiveKakaoUnlinkCallback` | KakaoAdminKey, form-urlencoded app_id/user_id/referrer_type 필수, group_user_token 선택·미지 필드 허용→항상200·3초 | app/sub 검증·inbox/연결 판/closure 단계는 §6.6 보강됨. API의 단순 ‘현재 연결’ 문구는 늦은 callback/새 연결 ambiguity·DB 불가 때 영속 실패 한계를 표현 못 함(G11-D) |
| I01-g `getSession`·현재 동의판 | SellerSession만, 응답 Session은 sellerId/principalId/role/csrfToken/serverTime뿐 | API §3은 가입 화면에 현재 문서 판 제공을 약속하나 signup 호출 가능 경로·서버 렌더/별도 endpoint·schema가 미명시. owner 전용 getSession으로 전달된다고 주장하지 않음(G11-B) |
| I02 실행기 등록·회수·명령/쓰기 | pairing 교체 ID nullable+확인 boolean; 등록 code/publicKey/deviceName/os=macos/version/proof; challenge runnerId→challengeId/nonce/expiresAt; token challengeId/signature. revoke는 body 없음, completeRunnerCommand는 outcome3종+nullable code | 등록 code hash/기기 공개키·세대·회수/runner_commands 결과는 §3.1·3.5·6.3 있음. **실행기 challenge 발급/만료/1회 소비 저장·재생 구조는 DB에 미명시**(G09-L, API-KG-02); OIDC nonce 거래로 대체하지 않음. startJobWrite의 targetRevision/observations/shipmentRevision+현재 lease/epoch는 permit에 검사·고정; claimJob의 지원 kind/절차판/mode는 인수 필터이며 새 정책 저장 아님 |
| I03 AI 인수·실패·채택 | claimAITask의 expectedRevision/trigger3종/localRunId 필수, failure의 code6종/localRunId, 채택의 proposalRevision | ai_claims에 trigger/local_run_id·기기/입력 판/후보/임대 저장, 최초 유효 제안만 task CAS. 실패 보고는 같은 localRunId의 현재 claim 확인(§6.4), 실패 상태 읽기 신선도는 G09-K. failure 입력에 leaseId/generation을 새로 요구하는 정책을 만들지 않음. AI scope 인증·로컬 시작이며 Job/WSS 원격 시작 아님 |
| I04 전역 일정 설정 | ScheduleSettings 자체 입력(8키 필수), 성공은 settings+warnings, 시작=끝만 422 BUSINESS_WINDOW_START_EQUALS_END | execution_windows의 CHECK·새 창 적용/진행 창 snapshot 있음. defaultTimes·선택수집·합성 revision/원자 갱신은 G09-A/B. warnings.phase3종·scheduledAt은 파생이며 경고 때문에 저장을 거절하지 않음 |
| I05 Web Push | endpoint/p256dh/auth/deviceType=pc 모두 필수→subscriptionId, 삭제는 자기 subscriptionId | desktop_push_subscriptions의 owner FK·endpoint hash 유일·암호화 전달값·회수/공급자 무효 처리 있음. endpoint/키를 일반 로그/DTO/알림 원본으로 복제하지 않음. OS 전달/동의 UI·실행 검증은 미실행 |
| I06 form 생성·조회·공개 제출 | createOrderForm의 title/listingIds/expiresAt 키 필수(만료 nullable)→OrderForm; getPublicOrderForm은 form capability→PublicForm. 공개 제출은 lines=IntakeLine[]·Recipient·deliveryMemo, 결제 입력 없음 | order_forms/order_form_lines 및 intakes.order_form_id/submission_receipt_id·공개 actor 멱등 저장 있음. 생성 선택 목록과 구매 수량/금액 응답은 GAP-10. 독립적인 인증 seller용 getOrderForm operation은 현 YAML에 없으므로 있는 것으로 적지 않음. 제출 시 현재 선택/소속/가격 검증·다른 제출 조회 금지, 미상금액0 금지 |
| I07 import 전체 kind·부분 성공 | createImport의 kind=orders/products/tracking+fileId; correctImportRow는 선택 nullable ImportRowValues+If-Match. commit은 rows[].rowId/expectedRevision. 포털은 kind=tracking, 수정 carrierCode/trackingNumber(빈 문자열 허용)+If-Match, commit은 같은 행 버전 배열 | order 초안 일부는 intake_batches/lines, 모든 kind의 별도 import/행 ID·수정값·오류·집계/성공행 재생 저장은 G09-F. 포털은 grant의 차수/잠금 행만, 실패 값 보존·성공행 중복 반영0·수정 revision과 업무 효과 key 구분. templateKind별 파일은 배포 자산/현재 권한 스트림이며 등록 원장 아님 |
| I08 직접/붙여넣기 접수·확정 | create/update의 source=direct/paste, selectedLines=IntakeDraftLine[], recipient 선택 nullable·conversation 선택, paymentConfirmed/orderedAt 필수; 확정은 IntakeConfirmed, 결제확인은 const true, 폐기는 reason | intakes.intake_method·암호화 원문/행 후보/수취인·확인/결제·폐기/등록 연결 있음. 행별 saleAmount/salesChannel·입력 orderedAt의 초안 고정 및 recipient 헤더 선택·중복 확인 감사는 G09-G. source는 응답의 order_form/excel 표현과 저장 form/method 명칭을 투영하며 판매 경로와 구별 |
| I09 상품·준비·연결·공급처 | 상품 name, 옵션 components(sku/양수 quantity), 공급가 amountKrw(필수 nullable·null clear는 GAP-12 수렴 전 POLICY_UNRESOLVED), listing 판매경로/원문/nullable priceKrw; mapping의 saleOptionId/sku/supplierId/scheduleTimes/quantityMultiplier/applyFuture 및 bulk 행 expectedRevision. 연결은 provider=toss_shopping/외부계정/표시명/키/consent=true; 공급처/플랫폼 입력은 연락처/확인분/방식·expectedSupplierRevision | products/options/components/listings/mapping_rules·connection_operations/credential_secrets로 검증 후 분해. 키는 격리 암호화·비밀번호/쿠키 없음. 옵션/규칙/스케줄 원자 저장·CAS는 G09-A, 연락처/플랫폼은 G09-C. createSupplier mode=review, update는 automatic도 허용하되 기존 전이 guard 유지 |
| I10 발주·클레임·공급사 회신·공유 | 차수 대상 ID/일괄 expectedRevision·취소 reason·재시도 channel6종·직전조회 실패 action/risk, 수동전달 method/share/file, 방확인 share/action, 메시지 purpose/share, 반품처리 handledAt/note. 포털 rows=ReplyRow[], 회수는 expectedRevision+fact(allOf SupplierFact·반품 kind 제한) | po_assignments/freeze·delivery_attempts·supplier_replies/claims·share_attempts/runner_commands/portal_grants 및 receipt 대상별 키 있음. 송장 sync의 shipmentRevision/action은 동일 업무 key 유지. 성공행 재생/회신 상세·반품처리 사건 metadata는 G09-D/F/J. 포털 fact 한 행 원자·다른 행 부분 성공, 검수 이상 사진 필수 |
| I11 파일·사람 확인·예외·보고/조회 | 업로드 purpose/targetId/binary→File, 권한별 content는 binary. human 요청은 lease/attempt/세대/epoch+gate/evidence, 해결은 resume/give_up. 미룸 until; heartbeat version/loginStates/nullable AIStatus; 예산은 items=RunnerBudget[]. SSE/알림·WSS 및 택배사 목록도 확인 | 자산 검사/가림·human 상태/예외 snoozed_until·기기 heartbeat·예산은 기존 모델, 정제명/거절오류는 §25, 실제 세션점검/로컬 AI 읽기는 G09-C/K. 알림 시각 source 해소와 cursor TTL 미정 분리. 택배사 목록은 커넥터 registry·lastCheckedAt nullable; 원문/서명 URL/전송 봉투 비저장. 포털 OTP/갱신 요청의 challengeId/만료/등록폰 귀속 저장 세부는 기존 API-KG-01/GAP-06의 별도 인증 관문으로 유지 |

##### 11.2.2-d GAP-09 잔여를 필드·쓰기·조회·CAS로 분리

**아래는 미수렴 목록이며 새 열·테이블 제안/승인이 아니다.** 공통 담당 제안은 DB 저장/CAS는 **DB 설계 주관+API author·BE 협업**, 시한은 **각 해당 모듈의 첫 스키마 PR 전**이다. 표현·security 수정은 API author(풀스택), query/transaction·재생은 BE가 맡고 DB 설계가 저장 근거를 검토한다. TECH_REVIEW §3 C-02~05·08~09의 역할 경계를 따른 추가 배정 제안이며 개발 총괄 확인 전 확정 일정/동료 수락으로 쓰지 않는다.

| 묶음·영향 모듈 | 실제 저장 근거 | 남은 필드·쓰기/조회/CAS 및 해소 산출물 |
| --- | --- | --- |
| G09-A 합성 revision | draft.7 §12.1의 독립 mutation_revision·명시 source/root 경로·정렬 잠금 | 1차 root 저장/직접 대입 거부·coarse batch CAS를 구현. HTTP validator/BE 멱등·인가·잠금/codec 실제 통합은 별도. 다른 revision DTO 첫 소비자 전 대조 유지 |
| G09-B 일정/선택수집 | §12.2 schedule_settings/default slots·connection별 설정/기존 autoAck 원본 | API draft.5/R53/R54의 순서·공통 단일 증분/no-op·포함 연결 CAS 원자성을 소비. 기존 진행 창/예산/확정 입력은 보존. 실제 HTTP412/스케줄러는 BE |
| G09-C 공급처/세션 점검 | §12.3 worker 제한 supplier_contacts·확인분·현재 플랫폼1개·서버 발급 typed 점검 | DB의1:1/tenant/ACL·현재 기기/세대/epoch·순서/결과와 최신 보고를 구현. legacy 참조/방식 추정 변환 없음. 복호화/서비스 인증/재인가/no-store/503은 PO-1 통합 |
| G09-D claim/회신 snapshot | claims의 원 상태/external_created_at?/observed_at·supplier_replies.result/reason/shipment/photo·replacement_run | Claim/ClaimSnapshot.reason, Claim.collectionTracking·refundRawState/refundAmount 및 ClaimSnapshot.isRefunded의 snapshot 구조·수집/회신 쓰기·조회·행 CAS 미수렴. occurredAt은 해소됨: 키는 필수이고 occurredAt = external_created_at이며 없으면 null, observedAt으로 대신 채우지 않음(T277-337, §11.2.2-a). SupplierFact.note/inspection/stopResult·복수 photoFileIds와 반품 handledAt/note의 typed 저장/투영을 정해야 함. 회수 송장을 기존 출고 current_shipment_id에 억지로 붙이거나 환불 계산하지 않음 |
| G09-E 파일 검사 결과 | file_assets의 inspection_state/verified_media_type/verified_byte_size/content_hash/delete_due_at | **DB 저장 해소(T277-142, §25).** File.name은 purpose에서 정하고 errors의 code/path는 `file_inspection_errors`, 문구는 행에 적힌 목록 이름(v1이나 v2, §25.9)에서 읽는다. API 개정은 T277-164. object_key·원 파일명·원 입력 PII로 응답을 채우지 않음. 검증된 파일만 도메인 참조 |
| G09-F import/행 수정/재생 | 주문 접수 일부 intake_batches/lines·file_assets, command_receipts/supplier_replies 대상별 결과 참조 | orders/products/tracking 모두 Import.id/revision/kind/state/fileId/ignoredColumns/집계와 ImportRow.rowId/rowNumber/revision/state/intakeId/values/errors 저장 미수렴. 수정 input의 누락/null 의미·If-Match와 commit expectedRevision을 연결하고 실패 입력/오류를 보존. 성공행은 최초 receipt/도메인 참조로 재생해 중복 상품/주문/송장 효과0, 파일 hash만으로 수정 revision을 동일 처리하지 않음. 조회 집계는 같은 반영 snapshot 기준, 포털 grant/행 잠금 포함 |
| G09-G 접수 행/헤더 | intakes.intake_method/sales_source_id·intake_lines.sale_option_id/quantity/encrypted_recipient·등록 orders/items | IntakeLine/IntakeDraftLine.saleAmount/salesChannel, create/updateIntake.orderedAt의 초안 저장, Intake.recipient 헤더의 다행 수취인 선택·가림 투영 및 duplicateIntakeIds/duplicateDisposition 감사의 실제 원본 미수렴. saleAmount는 행 합계인지 등록 금액과 함께 고정, 미상 null 유지. 헤더 DTO를 별도 PII 복제본으로 만들지 않음 |
| G09-H Job 입력/추가시각/관측 | §12.4~12.6의8종 불변 입력/대상/attempt·관측/미리보기/전달·전체 확인/읽기 한계·JOB20/21·예외 근거 | targetId 없는 결과 결합 금지. legacy 입력 미상 Job 인수/추정 보강 차단. 연속 판단/스케줄러/전체 페이지 checkpoint·실제 결과 수용은 F-2. DB/BE 실증을 구분 |
| G09-I R28 API 표현 | 기존 not_after/epoch/permit·draft.4/5 표현 수렴·§12.4 읽기 한계 | 공개 조회 nullable/lease nonNULL·현재 permit·bigint 문자열 입력은 읽었고 H 저장으로 연결. 실제 API codec/실제 인수·갱신/복구 통합은 F-2 전 미해소이며 완료/제외하지 않음 |
| G09-J Activity/ManualAction | state_events.actor_type/actor_id/occurred_at/reason_code/correlation_id·job_attempt_events/evidence·jobs/도메인·안전 URL/파일 | Activity.actorType은 **state_events.actor_type**에서 공개 대표/공급사/서버/실행기로 투영(API §9의 actor_id 추정 source 정정). operationId/method/verificationAt/traceId와 ManualAction.reasonCode/reason/copyValues/dueAt의 생성·저장/가린 조회 원본·보존 범위 미수렴. 없는 metadata 열을 가정하거나 현재 actor ID 모양으로 타입을 추측하지 않음 |
| G09-K 로컬 AI 상태 읽기 | runner_devices heartbeat·ai_tasks의 대기/만료·ai_submissions.recorded_at/provider/model 등 제출 사실 | heartbeat.aiStatus, Runner.aiStatus·AIStatus.enabledLocally/programs/scheduledLocally/dailyLimit/usedToday/failureCode 등 보고의 저장·최신 관측/만료/미보고 표시가 미수렴. lastProcessedAt도 어느 제출/성공 사실 기준인지 정의 필요. task 집계·claim/candidate 저장은 이미 있으므로 미보강으로 적지 않음. 원격 설정/서버 AI 예약 금지 |
| G09-L 실행기 인증 challenge | runner_registrations의 code_hash/단일 소비·runner_devices.public_key/세대는 있음 | createRunnerChallenge/issueRunnerToken의 challengeId/nonce/만료·기기 귀속·1회 소비 CAS/응답 유실 재생의 저장 상세 없음(API-KG-02). nonce를 평문 로그/receipt로 보관하거나 oidc_login_transactions를 실행기 challenge 저장처라고 발명하지 않음. 인증 모듈 첫 스키마 PR 전 DB+API/BE, 형식/TTL은 기존 KG-02 관문 유지 |

Notification.occurredAt는 이미 `notifications.event_id→state_events.occurred_at`로 해소됐고 `notifications.created_at`와 다르다. AI claim/candidate snapshot·share/human/form의 **저장 모델**도 draft.4에 있다. API §9/KG-06/07이 옛 DB draft.2를 입력으로 적은 ‘저장 미명시’는 API source/문구 갱신 대상으로 분리하며, G09의 잔여나 GAP-10/11의 표현·정책·실제 시험을 해소한 것으로 확대하지 않는다.

##### 11.2.2-e GAP-10·11의 저장 보강/표현 차이/후속 관문

**GAP-10 현재 경계(T277-35/R69):** API draft.4의 `OrderFormListing`으로 선택 목록과 구매 입력이 분리됐다. 지정 공개 절은 현재 API draft.6과 바이트가 같다. 구매 없는 목록에 수량1/금액0을 만들지 않는다. §3.5의 후속 migration은 선택 생성 당시 매핑/상품 snapshot, 접수 행의 seller/form/선택/option 복합 FK·UNIQUE·참조/표시가 불변·원자 receipt/intake/lines·최초 두확인NULL을 구현한다. 옛 snapshot NULL/현재 매핑 네 항목 중 차이·판매 가능성 변화는 기존409 `ORDER_FORM_SELECTION_CHANGED`로 BE가 투영한다. 공개 제출을 열기 전 실제 BE 인증·G09 root 잠금 뒤 현재 소속/판매 가능성/서버 가격 재검사·재생/현재 권한·실패 transaction을 인수해야 한다. 저장 제약의 로컬 검증과 HTTP/공개 개방 완료를 구분한다. 기본 만료·공개 노출·T277-27/29는 기존 관문을 유지한다.

**GAP-11 저장 설계 보강됨:** B1의 user 기준 가입 receipt와 동일키/digest/결과참조, B2의 세 판·세 boolean/명시 decline·서버 사건 시각, M4의 OIDC 단일 거래·signup/owner 발급/교체, M1의 연결 판·inbox·종료 하위 단계/attempt·재처리는 draft.4 §3.1·3.6·4·6.5·6.6에 있다. M2의 명령 stable identity·M3의 bigint 복구 세대도 유지한다. 이 저장 설계를 다시 미구현 계약 공백으로 쓰지 않으며, **2회차 R27 검토와 실제 DB/HTTP/OIDC/카카오·응답 유실/경합 시험은 아직 미통과**다.

| 묶음 | 실제 원문 차이·남은 조건 | 담당·시한 제안 |
| --- | --- | --- |
| G11-A 인증 재생·로그아웃 | API security는 submitSignupConsents에 SignupSession+SignupCsrf만 선언하고 성공 시 대기 세션 폐기를 명시. DB §6.5는 원 만료/명시 회수 전 **교체된 source signup proof로 동일 UUID/digest의 기존 receipt만 확인**하며, 현재 owner도 같은 user의 기존 receipt 확인만 허용한다. 새 키/신규 가입·원 쿠키 복원·권한 재발급은 금지하고 owner 응답 유실은 새 OIDC 로그인. API의 단순 ‘signup-only’와 이 제한 재생은 아직 수렴 안 됨. logoutSeller는 API/DB §6.5 모두 owner-only인데 DB §3.5 뒤 일반 문구만 signup 동의/로그아웃을 허용하는 듯해 내부 차이도 정리 필요 | API·BE 주관 인증/security/오류·재생 계약 정리, DB 설계가 proof/receipt·로그아웃 설명 검토. **인증·동의·종료 모듈 구현 전**, 승인된 의미로 다음 계약판에 반영. 이번은 기존 문구 차이 기록만 하며 signup 로그아웃 허용 정책을 선택하지 않음 |
| G11-B 활성 동의판 제공 | API §3은 가입 화면에 서버 현재 판을 제공한다고 하나 getSession은 owner-only이고 Session에 판 필드가 없다. signup이 읽을 서버 렌더/별도 경로·현재 판 원본/교체 시점이 명시되지 않아 요청의 세 version을 어떤 경로로 얻는지 재현 불가. DB receipt/consent는 **제출 당시 판** 저장이며 활성 문서 registry라고 가정하지 않음 | API·BE 주관 제공 경로/검증 판 계약, DB 설계가 활성 판 원본과 이력 경계 검토. **동의 모듈 타입 생성/구현 전**. 약관/처리방침 본문과 오너 확인은 기존 **출시 전** 별도 관문 유지 |
| G11-C TTL·재가입/재동의 | OIDC 거래/쿠키·signup/owner·제한 receipt 확인 proof의 정확 TTL과 FK/감사 정리, 종료 후 재가입/재연결·문서 갱신 재동의 정책은 미정. user 과거 완료 시각만으로 폐기 권한/철회 동의를 되살릴 수 없음. 정책을 임의 TTL/새 seller로 확정하지 않음 | API·BE는 기술 TTL/재생·정리 경계, DB 설계 검토; 정책은 **기획/오너 경유 개발 총괄**이 확인. **인증·동의·종료 모듈 구현 전** 해당 경로 조건을 확정하고 미정 재가입/재연결은 구현 권한으로 소비하지 않음. 약관 본문·운영 원장/보존 관문은 기존 일정 유지 |
| G11-D callback 상관·종료 시험 | API는 현재 연결 찾아 중복 처리한다고만 하나 payload에 provider event ID/발생시각/연결 판이 없어 늦은 옛 callback과 새 연결 해제를 구별 못 한다. DB는 observed 연결 판/inbox·ambiguous 차단/재확인·attempt·원장 상태를 보강했지만 상관 한계 자체는 사라지지 않음. callback 200/3초는 영속/업무 완료 보장이 아니며 DB 불가 접수 실패는 운영 대조 필요 | API·BE 주관 현재/옛 연결 판·ambiguous 및 오류/재처리 설명, DB 설계 검토. **인증·동의·종료 모듈 구현 전** 계약 정리, 재연결 정책은 기획/오너 경유 개발 총괄. P3 실제 동시 callback/응답 유실/재시작·기기 drain/DB 밖 원장 시험과 2회차 R27 검토 후에만 통과 판정; 원장 위치/장애 보상은 인프라·DevOps 기존 관문 유지 |

이 절의 담당·시한은 TECH_REVIEW C-02~09·역할 분담에 근거한 **인계 제안**이다. 코디네이터가 남은 배정·계약 검토를 개발 총괄에게 한 번에 질문하며, 이 문서 작성자가 다른 봇 수락·오너 승인·기술 수렴을 대신 선언하지 않는다.


### 11.3 Known Gaps·카드 밖 후속

현재 T277-17 1차 상태는 §12가 지정 범위의 옛 미수렴 표현을 대체한다. GAP-10~12/34·36·35와 주문 파기 T277-27의 GAP-11 gate는 의미/소유가 다르며 흡수하지 않는다.

| ID | 현재 사실·영향 | 담당·남은 수렴/실행 조건 |
| --- | --- | --- |
| GAP-01 | 토스 실호출0. 가격/할인 단가·합계, 날짜 필터, option ID 변경, 교환 원본 참조·재조회 확인 미완료 | 개발 총괄/커넥터 P-00~17. 미확인 금액/연결 추측 금지 |
| GAP-02 보존 정책 결정 해소·물리 구현 남음 | PR #4/DEC-035로 폐기+30일 PII·생성+7일 미확인 자동 폐기·가린 기록5년·탈퇴+30일 전체 파기·각 백업+7일 확정. §9·10.4에 저장 계약 반영, 현재 첫 스키마 구현 완료 아님. 공개 form 기본 만료는 계속 미정 | DB 후속 migration·BE 자동 처리·API 표현·인프라/DevOps 백업/객체/복구 검증 별도. 탈퇴 효력/재가입 귀속은 GAP-11. form TTL을 초안7일/AI7일/알림 제안30일로 채우지 않음 |
| GAP-03 해소 | 세트는 구성 SKU끼리 공급처가 서로 다르지 않으면 준비됨(NULL은 견주지 않음, §16.2), 분할 발주 제외 | R25·0e01ff7, 기존 3·4절 유지 |
| GAP-04 해소 | 꺼짐→업데이트필요 TRN-DEV-11 | 0e01ff7, 5절 원장 대조 유지 |
| GAP-05 | BR-018·SCR-05 등 이전 요약 표현은 구체 기획 본문/확정 DEC와 구분 필요 | 기획 담당 표현 정리. 시간 좁히기/시작=끝은 1dfd8ea로 해소, TECH_SPEC §3-2 마지막 ‘넓히기’ 표현을 제한으로 소비하지 않음 |
| GAP-06 일부 해소·구현 수렴 남음 | AI 인수 미채택·시작=끝 미정·복구/명령/permit 저장 공백은 C-01~03으로 해소. 명령/허가/AI의 실제 동작, hash-only 일회 자격 재수신, 임대/인수 TTL, deadline 없는 읽기 상한·human 대기 상한·PC cursor TTL/순서는 미검증/미수렴 | API/BE/인프라/DB. heartbeat30초·lease2분·token5분·confirmation +5분은 기술 시작값/실측 대상. API-KG-02/05/07 갱신·음성/경합/복구 시험 전 실제 보장 판정 금지 |
| GAP-07 저장/운영 구현 남음 | DB 밖 회수/가림/파기 원장·epoch의 위치/가용성/장애 보상·각 파기+7일 백업/객체 상한·키 권한·카톡 임시본 실패 정리·실제 복원 재파기 미구현 | T277-20 새 인프라/DevOps/BE 수렴. R31에 따라 백업 보존 설정으로 상한 충족, 기능명 고정 없음. 원장/재파기/현재 세대 확인 전 개방 금지, KG-08 정책 해소와 실행 완료 구별 |
| GAP-08 기존 디자인 전달 사실 | draft.2 작성 시 흐름06 확정 링크 대기였으며 API draft.2는 T236-63 r4까지 해소했다고 기록 | 이번은 DB 저장 보강만. 새 시각 검수/원본 Figma 관찰을 수행한 것으로 보고하지 않음 |
| GAP-09 전체 대조·1차 저장 보강, 나머지/통합 잔여 | §11.2.2의 134 schema·inline DTO를 대조했고 G09-A~L에 실제 필드/쓰기·조회/CAS 잔여를 분리. Notification.occurredAt·AI claim/candidate·share/human/form·B1/B2/M1~M4 저장 보강은 잔여와 구별. R28의 현 YAML null/required·source/epoch 표현과 실행기 challenge도 추적 | **제안:** DB 저장/CAS는 DB 설계 주관+API author·BE 협업, **각 해당 모듈 첫 스키마 PR 전**. API 표현/신호·타입은 풀스택 주관, 관련 타입 생성/모듈 구현 전. 개발 총괄 확인/수렴 대기, 가상 열로 해소하지 않음 |
| GAP-10 공개 form 표현 미수렴 | DB form/선택 목록/접수 FK는 있음. createOrderForm의 listingIds와 OrderForm.lines=IntakeLine의 구매 quantity/saleAmount가 모순이며 임의 수량1/금액0 금지(§11.2.2-e) | **제안:** API author(풀스택) 주관 선택 목록 DTO 또는 응답 의미 교정, DB 조회/FK 검토·BE 제출 경계 협업. **공개 form 모듈 타입 생성/구현 전**, API/YAML required/null·공개 제출 연결 재대조. 기본 만료는 GAP-02 유지 |
| GAP-11 저장 보강됨·API/인증·정책/실행 잔여 | draft.4의 가입 전 receipt/세 판·decline·서버 시각/OIDC·두 세션/종료 단계·연결 판/inbox·재처리는 유지. G11-A~D에 signup-only 대비 제한 기존 receipt 재생·로그아웃 문구 차이, 활성 동의판 제공 경로, TTL/재가입 정책, callback 재연결 상관 한계와 실제 시험을 분리 | **제안:** API·BE 주관+DB 설계 검토, 정책은 기획/오너 경유 개발 총괄. **인증·동의·종료 모듈 구현 전** 계약/기술 TTL·경계 수렴, 활성 판 경로는 동의 타입 생성 전. 약관 본문 출시 전·운영 원장/보존 별도 관문 유지. 2회차 R27 검토 및 P3 실제 시험은 미통과 |
| GAP-12 공급가 비우기 | R67/§14에서 value/cleared·제한 쓰기·결제 시점 조회 저장 계약 구현. 과거 draft.6의 미수렴 이력은 보존 | 공급가 HTTP/MAP-3·모든 reader 전환·원 접수 결과 참조 인수 후 개방. DB 구현이 소비자 완료/운영 적용을 대신하지 않음 |

R27 최초 후속 관찰 이력(e72ddc7): 당시 C-01~05 유지 판정과 함께, main `84f88f4`의 `/Users/hellground/dev/sellerOrder/docs/contracts/API.md`(API `0.1.0-draft.3`, SHA-256 `8df6965f258bb6773fded384c8d25986cdc875aab4a6b44036b38a84e5f153bd`)·같은 폴더 `openapi.yaml`(SHA-256 `413502a4b1404d22c96ae938c265dab5a4eb913a2c515bc3ba1a0140535b526b`)의 로그인 관련 6개 operation만 문서 대조해 GAP-11의 현재 사실을 교정했다. §11.1 고정 입력/SHA와 §11.2의 역사적 API draft.2 baseline 127행은 그대로 보존하며, 이번 교정은 API draft.3 전체 DTO 대조 완료를 뜻하지 않는다. 이는 e72ddc7 당시의 사실이며, 뒤이은 정정 검토(msg_8fe83e5ea1eb)가 C-04 유지 판정을 철회해 이번 draft.4에서 B1/B2·M1~M4를 보강했다. 당시에는 T277-13을 착수하지 않았다. **현재는 §11.2.2의 draft.3 전체 대조를 수행했으며**, 이 이력 문단의 제한 대조/판정과 구별한다.

API-KG-01(OTP/업체/오프라인 보관), KG-03(토스), KG-04(카카오 PC 콜백·외부 발송/멱등)도 그대로 후속이다. 범위 밖 계약/기획/코드/위키는 고치지 않고 코디네이터가 각 소유자에게 수렴 요청한다. 원장 start/done/block·항목 종료·동료 봇 메시지·main 통합은 코디네이터 몫이다.

### 11.4 T277-07 당시 V1 정적 검증과 P3 시험 인수

V1은 바뀐 DB.md와 지정 입력에 한정한다. 검증 명령은 `/tmp/so-t27703-tools/bin/python /tmp/t277-07-db-contract/verify.py`, `git diff --check`, `git diff --name-only`, `shasum -a 256 docs/contracts/DB.md`이며 프로젝트에 검증 코드/의존성을 추가하지 않는다. 입력 snapshot은 위 SHA로 고정하고, API schema 이름 집합과 11.2 대조행의 일대일/누락/초과/중복, 5절의 행동12/전이186 from/to 보존, 판/필수 저장처·절/모델/ERD/참조 일관성·로컬 링크·문서 공백을 검사한다. 사람 검토로 명령/확인/승인의 의미와 만료·보존/후속 조건을 대조한다.

실행 기록(2026-12-13 18:48 KST): **V1 로컬 문서 정적 대조 24개 검사에서 실패 0개**. 고정 API schema127/대조행127·누락/초과/중복0, planning 행동12/전이186의 ID·from/to·원 사건/전제 보존, ERD 노드40개 전부 저장 모델 존재, 카드 저장처/동의/시간/actor 경계·표 열수·로컬 링크·공백·변경 파일 범위를 확인했다. 기존 전이 표의 구분행 열수 오류(내용5열/구분6열)는 바로잡고 guard만 새 저장처에 연결했다. `git diff --check` 종료0. 실제 DB 제약·동시성·HTTP·외부 연동·부하·복구 시험은 **미실행**이며 전체 API 계약 수렴 완료 판정도 아니다.

프로젝트 변경 파일은 `docs/contracts/DB.md` 하나이며 작업 브랜치 `hellground/T277-07-DB-계약-보강`에 한국어 커밋한다. 원본/다른 계약/기획/위키를 변경하지 않고 main 통합·push·PR·배포는 하지 않는다. 아래는 **아직 실행하지 않은** P3/P4 인수 시험이며 이 문서 검증으로 통과 처리하지 않는다.

| 시험 ID | P3/P4 재현 사례·합격 기준 | 소유 | 근거 |
| --- | --- | --- | --- |
| V01 | 빈DB 구축/이전 revision upgrade·schema diff/checksum, tenant/FK/음수/중복/서로 다른 부모 소속 거부 | DB author | DB-KEY·M01~05 |
| V02 | 동시 수집·동일 접수·차수 클릭·교환 지연 도착에서 주문/활성 차수/replacement 하나 | DB+BE | BR-006·008·013 |
| V03 | 같은 번호·다른 택배사/주문·판매자, 같은 값 재입력/수정 revision 구별 | DB+BE | BR-010 |
| V04 | 만료/회수/옛 epoch·기기/임대 세대 결과와 permit 재생 거부, 쓰기 후 crash/응답 유실→재조회 전 재송신0, 확인기한 초과 격리·자동재개0 | DB+BE·실행기 | 6.2·DB-TX-03~05 |
| V05 | receipt/업무/Job/event/outbox 중간 실패 rollback·commit 뒤 중복 발행의 효과 하나. actor 종류/ID/operation/키별 분리·동일키 다른 digest409 | DB+BE | 6.1·DB-TX-01·08 |
| V06 | 포털 여러 행 요청 같은 UUID 재전송 성공/오류 행 재생, item 부분잠금·다른 grant/주문 사진/만료 접근 거부 | DB+BE | 6.1·BR-009 |
| V07 | 기존 가림30일·클레임 연장·다중 주문 파일 최솟값 전체 삭제·AI7일 유지. draft.6의 생성7일 자동 폐기/폐기30일 PII/5년 기록/확정 탈퇴30일·각 백업7일과 실제 복원 재파기, 원본/사본 미잔존(§11.7 인수 사례) | DB+BE+DevOps | BR-009·DEC-035·9절 |
| V08 | 현재 원장187 전이(기존186+TRN-INT-10) 허용/거부·CAS, 금액 NULL/기간/공급가·재발송 매출 제외 | DB+BE | 5절·BR-018·DEC-035 |
| V09 | Q01~20 대표 분포 EXPLAIN/시간/lock/WAL/큐 지연·RPO/RTO·외부 정합성 실측 | BE+DevOps·DB 검토 | DB-ENGINE |
| V10 | 동시 AI claim 승자1·만료/새 로컬 시작 재인수·옛 응답/실패 보고 거부·첫 유효 제안1·검증 실패 최대1회 로컬 재호출·원격 AI 시작0 | DB+BE·실행기 | 6.4·C-03 |
| V11 | HTTPS 명령 중복/유실/terminal 충돌·세대 교체/복구 후 stable issuance 복제 거부·share 활성 한 개·만료만으로 index 해제0, 불명 효과 재조회 전 새 공유창0·human 재검증 전 실행0 | DB+BE·실행기 | M2·6.3 |
| V12 | user 기준 가입 receipt의 seller 생성/응답 유실 후 재생·동일키 다른 내용409·세 판/값/agree·decline·withdraw/서버 시각, 필수false422 사건만/선택false 가입허용·원자 rollback·세션 종류/거래 callback 동시 소비1 | DB+BE | B1·B2·M4·6.5 |
| V13 | Push 다른 owner 접근/중복 endpoint/회수·유효하지 않은 endpoint 전달 중지, form 범위 외 옵션/가격/결제 지정 거부·재전송 접수1·다른 제출 열람0·만료/가림 | DB+BE | 3.5·6.1·9절 |
| V14 | 업무 시간 시작=끝을 다른 writer도 거부·좁히기 허용·창 밖 경고·자정 넘김·경계 정각 거부·진행 창 예산 변경/자정/재시작 리셋0 | DB+BE·실행기 | DB-INVARIANT-14·BR-016 |
| V15 | 종료 요청/콜백 동시 접수 처리1·단계 실패/응답 불명/원장 실패 재처리·거짓 완료 거부·늦은 attempt/콜백·새 연결 판 불명확 차단·가입 미완료 seller/기기 없음 정상 | DB+BE·DevOps | M1·6.6 |
| V16 | epoch 1/2^53 인접/최대 bigint의 정규 문자열 왕복·0/부호/선행0/지수/초과 거부·복구 원장 단조 증가/현재·발급값 mismatch 거부 | DB+BE·실행기 | M3·R28 |
| V17 | 조회 Job.notAfter null/임대 비NULL·인수 시 snapshot·갱신 상한 불변·기한 없는 읽기 미정 상한 실행0·permit 한 행 경계·confirmation 현재 attempt 투영 | DB+BE·실행기 | R28·6.2 |

### 11.5 T277-07 당시 draft.4 변경 V1·검토 인계

의미 보강 때의 V1은 B1/B2·M1~M4, 지정 새 schema7개/변경 필드/AILease7필드·R28 합의/현재 YAML 구분, 역사적 §11.1과 §11.2의 API draft.2 baseline 127행/입력 SHA 불변(11.2.1 delta 제외), 원장 전이186의 ID/from/to/사건·전제 보존 및 시스템 소비 경로 추가, ERD/모델/키/표/로컬 링크/비밀·보존·범위를 정적 대조한다. 프로젝트 검증 코드를 추가하지 않으며 검증 보조 도구는 `/tmp/t277-07-db-contract/draft4/`에만 둔다.

의미 보강 실행 기록(2026-12-13 19:12 KST, 위치 정리 전 5ba8923 기준): `/tmp/so-t27703-tools/bin/python /tmp/t277-07-db-contract/draft4/verify.py` 종료0, **변경 V1 정적 대조 33개 실패0**. B1/B2·M1~M4·선택 개선/정확 오류/새7schema/AILease7필드/R28 의미와 현 YAML 차이, 역사적 고정127행·입력 SHA 불변, 전이186 원문 보존/시스템 소비 경로·ERD46노드 모델 존재·표/링크/비밀·보존/변경 파일 범위를 확인했다. 새 delta(11.2.1)와 변경한 11.2 대제목을 제외한 기존 고정 baseline(11.1 원문+11.2의 API draft.2 본문) SHA-256은 `ed5ecc43f908f2c397db420e4fc3a07cbee7eeb44c3b031324ac57d457dda129`로 이동 전 5ba8923과 동일하다. 이전 `0c8c70a33ff3576130136f7bdd8921bc6f2cef08783014c984948d38775b61d7`은 이동 전의 옛 11.2 대제목을 포함한 범위의 역사적 해시이며, 새 delta를 포함한 11.2 전체의 불변 해시가 아니다. `git diff --check` 종료0이며 프로젝트 변경은 DB.md 하나다. 이는 문서 대조 결과이며 실제 제약/경합/복구 시험을 통과 처리하지 않는다.

위치 정리 V1은 이동 블록/새7schema·필드·R28 내용, 기존 baseline127행/입력 SHA 보존·내부 참조·표·변경 범위와 `git diff --check`만 확인하며 의미 변경이 없어 이전 33개 검사는 반복하지 않는다. 검증 도구는 `/tmp/t277-07-db-contract/relocation/verify.py`이며 위치 변경 V1 8개 확인·종료0, `git diff --check` 종료0을 기록했다.

실제 DB 제약/동시성·HTTP·OIDC/카카오·복구·부하·CI는 미실행이다. 문서 정적 대조는 구현 완료·API draft.3 전체 수렴·개발 총괄 두 번째 검토 통과가 아니다. 고정 커밋/DB SHA/정확 변경 근거는 코디네이터에게 보고하고, 코디네이터가 `msg_8fe83e5ea1eb`에 답장해 2회차 검토를 받는다. 원장/항목 종료·동료 메시지·main 통합/push/PR/위키 수정은 이 작업자가 하지 않는다.

### 11.6 T277-13 draft.5 변경 V1·현재 인계

검증 등급은 **V1(문서 변경 영향 범위)**이다. 2026-12-13 19:37 KST 로컬에서 `/tmp/so-t27703-tools/bin/python`(PyYAML 6.0.3)으로 작업 전용 `/tmp/t277-13-dto-tX63Fw/verify.py`를 실행했다. 초기 39검사 중 37개 통과·2개 보정 대상은 역사적 행 추출 범위(입력 SHA 표까지 세던 도구 오류)와 현 표의 필수 필드수 표기였다. 추출을 §11.2 본문으로 한정하고 SignedProcedure=8·JobProgress=9로 표기만 교정한 뒤 `verify_corrections.py`로 해당 2검사만 재확인해 **누적 최종 39검사 실패0**이다. 동일 의미의 전수 검증을 반복하지 않았다. 도구/로그는 홈·프로젝트 밖 위 임시 폴더에만 두었으며, 아래 입력/범위/판정이 남는 재현 기준이다.

| 검증 종류 | 실제 본 범위·결과 | 한계 |
| --- | --- | --- |
| 고정 입력·역사 보존(형식/바이트) | §11.2.2의 베이스 커밋·5개 SHA/판 대조, 이전 YAML은 59b7ce7/SHA 고정. §11.1~11.2의 당시 원문/127행·SHA 보존, §11.2.1의 R27/R28 원문 보존, §2~10 저장 모델 바이트 동일 | 작업 중 다른 계약/기획의 새 판을 섞지 않음. 과거 실행 기록은 현재 승인으로 갱신하지 않음 |
| 현재 집합/변경(형식/구조) | schema134↔현재 표134, 이름 누락0·초과0·중복0. 삭제0/신규7/수정14/불변113. D04~09·11~12의 top-level 키/required 역정규화 후 설명 외 구조 동일. Problem 오류7개 추가·RunnerHint enum3종·JobProgress 기존 sequence 확인 | schema 개수 일치는 저장 의미 통과의 근거가 아님 |
| 필드/inline(의미 검토) | §11.2.2-a의 type/required/null/enum·중첩 input/result를 §3·4·6·9 원문과 대조, D01~14에 변경 근거 연결. I01~11로 로그인6개/getSession·등록/회수/명령 완료·claimAI·Push·form·import 전 kind/행수정/부분 성공 등 추적 | R28 YAML 차이·G09-A~L·GAP-10·G11-A~D의 미수렴을 유지. 문서 검토이며 실제 CAS/인증/결과 재생 검증 아님 |
| 책임/시한(인계 검토) | GAP-09는 DB 저장/CAS 주관+API/BE·해당 모듈 첫 스키마 PR 전, GAP-10은 API author·공개 form 타입 생성/구현 전, GAP-11은 API/BE+DB 검토·인증/동의/종료 구현 전을 **제안**으로 명시 | 개발 총괄의 배정 확정·계약 검토 답·오너 정책 승인을 발명하지 않음. 약관 본문·운영 원장/보존 등 기존 관문 유지 |
| 문서 형식/범위 | 전체 표 열수·로컬 링크·`git diff --check` 실패0. `git diff --name-only 6ba3ec9`는 `docs/contracts/DB.md` 한 파일 | 제품 코드·DDL·fixture·기획·위키·API/YAML 미변경, main 통합/push/PR/배포 없음 |

임시 도구 없이도 재현하려면 ① `git show 6ba3ec921b3278c7db1b25a6066f199999cf82cd:<경로>`와 §11.2.2 SHA를 대조하고, ② 이전 YAML `git show 59b7ce7:docs/contracts/openapi.yaml`과 고정 현재 YAML의 schema dict를 이름/전체 값으로 비교해 127→134·7/14/113을 확인하며, ③ 현재 표 범위를 `11.2.2-a` 다음부터 `11.2.2-b` 전까지로 잘라 이름 집합/중복과 열수를 검사한다. 역사적 표는 `### 11.2` 다음부터 `#### 11.2.1` 전까지이며 127행이다. ④ 베이스의 `### 11.1`부터 `#### 11.2.1` 전 원문과 `#### 11.2.1`부터 다음 `### 11.3` 전 원문을, 새 문서의 같은 범위(새 §11.2.2는 제외)와 바이트 비교한다. ⑤ D01~14·I01~11·G09/G11 묶음의 필드/인증/쓰기/조회/CAS를 고정 YAML/API·DB 저장 원문으로 직접 대조하고, ⑥ 표/로컬 링크·`git diff --check`·변경 파일 제한을 확인한다. 문서 전체 SHA는 자기 자신에 삽입해 순환시키지 않고 커밋 뒤 `shasum -a 256 docs/contracts/DB.md` 결과로 인계한다.

CORE_VALUE 끝 점검: 상품→판매 옵션→판매처별 판매의 저장 계층과 상품 기준 조회를 유지했고 공급처/판매처를 상품의 상위로 올리지 않았다. 현재 DTO의 상품/옵션 nullable 연결을 숨기지 않으며, 미상 금액은 null·사유로 남기고 선택 목록에 구매 수량/금액을 발명하지 않았다. 환불 계산/판매 정책/원격 AI 시작을 추가하지 않았다.

**미실행:** 실제 DB/DDL·제약/경합/CAS·HTTP/OIDC/카카오·응답 유실 재생·Push·AI CLI/실행기·부하/복구·CI 모두 실행하지 않았다. API draft.3 전체 **문서 대조**는 끝났으나 GAP-09~11 수렴 및 2회차 R27 검토는 남는다. 코디네이터는 이번 고정 DB 판과 §11.2.2-e·11.3의 담당/시한 제안을 개발 총괄에게 한 묶음으로 전달해 계약 검토를 받는다. 이 작업자는 DB.md만 한국어 로컬 커밋하고 원장/항목/동료 메일·main 통합/push/PR/배포는 하지 않는다.

핵심 가치 끝 점검: 상품→판매 옵션→판매처 판매 관계·상품 맥락의 업무 JOIN을 유지했고, 공급처는 전송 묶음/권한 경계다. 공개 form도 판매자가 고른 상품/옵션만 허용하며 그 자리의 접수로 이어진다. 미연결 판매/미상 금액 NULL·마지막 관측을 숨기지 않고 차액을 이익으로 바꾸지 않았다. 새 저장처가 판매처/공급처 중심의 최상위 업무 구조나 새 제품 정책을 만들지 않았음을 문서에서 점검했다.

### 11.7 T277-19 draft.6 보관·파기 입력·V1·인계

입력 기준은 main `fd17d3488fb35343fae0e5958083f46d9e7e3b20`이다. 착수 직전 `gh pr view 4 --repo tom783/sellerOrder --json state,mergedAt,mergeCommit`으로 MERGED·2026-12-13T13:37:43Z·`0776dbd003daa893ecd7e5cfa9039e180c916485`를 확인했고, origin/main이 이 커밋을 포함하며 작업 브랜치가 같은 기준임을 확인했다. 사전 검토는 카드로 전달된 R31/`msg_008c9bdc1ca0`의 **범위 승인**이며, 기획 승인/DB 계약 검수/물리 실행을 혼동하지 않는다.

| 고정 입력 | 실제 판/해시와 소비 범위 |
| --- | --- |
| docs/SERVICE_SPEC.md | r7·PR #4 BR-009/DEC-035, SHA-256 `cb8eefb69e4af784dc957df43b0141be6fa9e7d834c07f3812fcc9900e296fc8` |
| docs/planning/index.json | revision r7-draft-2026-12-12 유지·전이187, TRN-INT-05/06/10·SCN-INT-10·JRN-005, SHA-256 `2a465c1775569024804d36d24daf5cce7b0b842bae27bdca4c301361bc29aaa6` |
| docs/contracts/DB.md 변경 전 | 0.1.0-draft.5, SHA-256 `fab1cc2cf28844091eb42d7c2e948ae9367a72b835f416706f83b5c2491b723a`. 변경 후0.1.0-draft.6의 해시는 PR 검증 댓글/인계에 별도 기록 |
| docs/contracts/INFRA.md | KG-08 정책 미정·기존 백업/원장/객체 경계, SHA-256 `89e51d056fc21ce003b2cf0e1f43fd26d892a961c97c99d900bab29bae9bfc8d`. 현재 새 클라우드 구축 사양으로 승인하지 않으며 파일 수정 없음 |
| 첫 스키마 | T277-16의 카드 조사 답만 수신. 확정 PR/head/migration checksum·실제 시험 결과는 아직 입력 미수신이며 §10.4 R01에서 재대조 |

아래는 **이번 V1에서 원문·계산·설계 충돌을 검토하는 인수 사례**다. 실제 DB/BE/객체/복구 시험의 통과 기록이 아니다. 시각은 별도 표기가 없으면 Asia/Seoul이며 경계 직전/정각/직후를 후속 DB+BE 시험에서 모두 확인한다.

| 사례 | 원문/계산 대조와 후속 구현 합격 조건 |
| --- | --- |
| C01 SCN-INT-10 | 2026-12-01 10:00 생성→12-08 10:00 자동 폐기→2027-01-07 10:00 PII 파기→01-14 10:00 백업 잔존 종료. UTC는 각각 01:00Z. 폐기 시 등록 주문0, 사실/금액 유지 |
| C02 확인 경합 | 12-08 09:59:59 확인이 먼저 확정되면 TRN-INT-10 적용0. 10:00에 여전히 미확인이면 폐기만1, 확인/결제/늦은 AI로 주문 생성0. CAS 실패 뒤 현재 상태 재조회 |
| C03 반복·중간 실패 | 자동 폐기 transaction 실패면 event/PII 예정/알림 의도까지 rollback. commit 후 crash·outbox 재발행·중복 배치에도 최초 기준/event/알림 의도1, 대상+단계 완료 사실 재사용 |
| C04 작업 지연/재시작 | C01 자동 폐기를12-10에 처리해도 폐기 유효 기준12-08·PII 기한01-07 유지. PII 정리를01-10에 처리해도 백업 기한01-14 유지, 지연 위반은 별도 기록. 복구로 새로운7일/30일 부여0 |
| C05 수동 폐기·입금 기한 | 수동 폐기12-08 10:00도 PII01-07. 이미 확인된 결제대기는 생성7일로 폐기0. TRN-INT-06은 payment_due_at 초과 때만 실행하되 기한 초과의 유효 기준+30일 고정, 늦은 처리로 재기산0. 폐기+30일은 세 폐기 경로에 공통 |
| C06 기존 가림·클레임 | 발송처리/중단12-01 10:00→12-31 가림. 가림 전 열린 클레임이12-20 10:00 최종 종결되면01-19 가림. 포털 마지막 행 종료+7일·회수 링크 종결+7일은 별도이고 수취인 없는 회수 범위 유지 |
| C07 5년·달력 | C01의 PII 파기 기준2027-01-07 10:00→2032-01-07 10:00 기록 파기→01-14 백업 종료. 윤일 기준2028-02-29 10:00→2033-02-28 10:00. 실제 정리 지연/주소 수정/복원으로 새5년 시작0 |
| C08 공용 파일·사본 | 대상 PII 기한01-07/01-19인 파일은01-07에 전체 삭제, 가린 사본 재생성0. 접수 엑셀 공용 원본·사진·진단·미완료 업로드/객체 모든 버전·로컬 임시본 포함. 카톡 보낸 임시본 즉시 삭제 규칙 유지 |
| C09 탈퇴 상한·미정 | 가정상 확정된 탈퇴 효력 T=12-20이면 전체01-19·백업01-26. 기존 PII01-07은 연장0, 기록5년 기한은01-19로 단축. 실제 T의 필드/요청/완료 판정·재가입 귀속은 GAP-11, 이 계산 예시가 정책 답이 아님 |
| C10 복원 재파기 | C01의 파기 전 시점으로01-10 격리 restore→최신 원장·원 시계 적용→PII/객체 실제 재파기·새 백업 잔존01-14 상한 확인 전 개방0. 이미 지난5년/탈퇴 대상도 자식/이력까지 실제 삭제, 재적용 표시만으로 성공0 |
| C11 권한·참조 | 일반 앱/타 tenant/미도래 삭제 거부. RESTRICT/불변 이력을 포괄 CASCADE/DELETE로 우회0. 공동 차수의 미도래 다른 주문 보존, 도래 주문의 snapshot/금액/단계 잔존0. 참조 고아0 |
| C12 독립 TTL·값 보존 | AI 대기생성+7일/제안도착+7일, form 기본 TTL 미정, 알림 기술 제안30일·권한 시계 분리. 미상 금액NULL·상품 기준 계층 유지, 주문5년 파기가 상품 마스터 삭제로 번지지 않음 |

2026-12-13 22:50 KST 로컬 V1 결과: `python3 /tmp/t277-19-retention/verify_contract.py`의 **8개 정적 검사 실패0**. 고정 입력4개 SHA·역사적 §11.1~11.2.2 바이트 보존·원장/표187 전이 일치·기존186 전이 ID/열/방향/사건·전제 불변·신규 TRN-INT-10 원문 일치·표 열수·로컬 링크·C01/04/07/09의 UTC/윤일/기한 최솟값 계산·DB.md 단독 변경/공백을 확인했다. C02/03/05/06/08/10~12는 원문과 §9·10.4의 경합/참조/복구/독립 TTL 요구를 문서로 검토했으며 실행 성공을 뜻하지 않는다. 보조 도구는 임시 폴더에만 두고 저장소 테스트/의존성을 추가하지 않았다. 재현 기준은 위 고정 입력, §5 전이 표와 planning.behaviors[].transitions의 ID/from/to/신규 event·condition 대조, §11.1~11.2.2의 베이스 바이트 비교 및 C01/04/07/09의 명시 시각이다.

프로젝트 문서 CI 명령 `python3 scripts/ci/check-planning.py` 종료0(원장/투영/원본 hash 일치), `npx --yes @redocly/cli@2.91.0 lint docs/contracts/openapi.yaml --extends minimal` 종료0·오류0·기존 YAML 경고14개(경로 모호1·2XX 응답3·조건부 required8·미사용2), `git diff --check` 종료0이다. YAML은 변경하지 않았다. 로컬 Node v24.13.0은 프로젝트 요구 Node26과 다르며, `pnpm --version`은 설정된12.29.0 실행 파일의 spawn 오류로 실패했다. 의존성/도구 설정을 수정하지 않았고 로컬 lint/typecheck/unit/build·구현 통합 검사를 실행하지 않았다.

PR의 동일 head 필수 CI 7잡은 run 링크와 headSha를 PR 댓글에 남긴다. 필수 잡은 setup/static/unit/integration/contract/build/e2e-smoke이며 진행 중·skipped를 success로 세지 않는다. 문서 전용 CI는 job 자체가 success여도 내부 무거운 구현 검사는 범위에 따라 실행되지 않으므로 DB 구현 검증으로 보고하지 않는다.

**미실행/남은 일:** 실제 DB·DDL·마이그레이션·제약/경합·scheduler/repository/query/transaction·운영 삭제·API·외부 객체·백업 설정/restore 시험은 하지 않았다. §10.4 후속 구현과 GAP-11 수렴이 남으며, 이 PR을 병합하지 않는다. 원장 완료·검수/병합 요청·main 병합·인프라 KG-08 알림은 코디네이터가 담당한다. 계약 기준이 바뀌는 소비자는 API/BE/인프라/DevOps이며 각자의 계약/구현 revision을 맞춰야 한다.

CORE_VALUE 끝 점검: 상품→판매 옵션→판매처별 판매 구조·상품별 주문 사실을 유지했다. 폐기 접수에 임의 주문/금액을 만들지 않았고, 미상 금액은 NULL이며 공급처 묶음을 상품 상위로 올리지 않았다. 새 화면/동선/환불 계산·임의 정책은 추가하지 않았다.

## 12. draft.7 — T277-17 1차 G09-A·B·C·H와 R49/R51

입력은 main `f45d5d62a0105583c4fa93aabc37bb8c6fb49008`의 DB draft.6·API draft.4·SERVICE_SPEC/planning과 R42~48·PR24·R49·R51/PR27이다. B/C는 지정 승인 merge `e98b253d1a7473da973f60f2aeb9c08e7357ab33`의 API/OpenAPI **draft.5**·R53/R54를 추가 소비한다. API SHA-256은 `f135560cf646e96285ce109f70b7c76377a673e5de0045e5c49f39f0182ff58f`, YAML은 `267c30f0048dfe97331c7128d294d808d81fd0ce669e175e5ed7e7b60d49f278`이다. 더 최신 main을 자동 승인 입력으로 쓰지 않는다.

물리 원본은 `packages/db/migrations/20261214021000_g09_core.sql`, 적용 catalog 투영은 `schema.sql`·`schema-security.json`·`src/database.ts`다. [설계/승인 이력](../db/T277-17-g09-convergence.md), [R49 근거](../db/T277-17-r49-followup-plan.md), [실행/복구](../db/T277-17-core-runbook.md), [검증/미실행](../db/T277-17-core-verification.md)을 함께 소비한다. 기존3개 migration의 바이트를 보존하며 공개 API/repository·업무 transaction·키 서비스·CI/인프라는 이 DB 변경에 포함하지 않는다.

### 12.1 A: 상태 version과 쓰기 전제 root

`mutation_revision bigint NOT NULL DEFAULT 0 CHECK(0..9007199254740991)`는 schedule_settings/channel_connections/supplier_connections/suppliers/products/sale_options/sales_listings/order_items/purchase_orders에 있다. 새 root는0, 기존 상태 version은 그대로다. 직접 대입/감소/재초기화는 거부하고 범위 끝의 실제 증분 함수도 넘침을 거부한다. 상태 전이가 없는 상품 이름 변경에 허위 상태 사건을 만들지 않는다. DB bigint codec은 string이며 API 안전 정수 변환의 범위 검사/실패는 BE 소유다. recoveryEpoch의 양수 bigint 문자열과 다르다.

| 명시 source 변경 | 증가시키는 root 집합 |
| --- | --- |
| 상품 이름/대표 그림/기본 공급처·일정/활성 | 상품, 기본값·활성 변경이면 실제 상속하는 활성 옵션과 그 활성 mapping 판매 |
| 옵션 이름/공급처·일정 override/활성, SKU 구성/수량·SKU 공급처, 비용 판, 일정/slot, 활성 mapping 승인·변경·해제 | 해당 옵션·상품·관련 활성 판매, mapping 자체의 이전/새 판매 |
| 판매의 실질 원문/판매 상태/가격/매핑 상태 | 해당 판매·활성 mapping 판단의 옵션/상품. observed_at만은 제외 |
| 주문 수량/금액/상태/기한/매핑, orders 결제·주문시각·판매경로, 수취인 수정/가림, 이행/송장/claim/배정·줄 포함/제외/회신 | 같은 item root와 관련 차수. active fulfillment를 바꿔도 item root를 다시 만들지 않음 |
| 차수 설정/상태/freeze/줄·유효 전달/확인/잠금 | 공통 batch root. PortalLine 행 회신은 item CAS+현재 grant/소속/잠금, 전체 전송/변경은 batch CAS |
| 공급처 이름/종류/연락처/방식/확인분/양식/구성·확인 실적, 플랫폼 현재 연결/자격 변경 | supplier 및 해당 supplier_connection root |
| 판매처 연결 계정/자격 세대·권한/상태, operation 구성·order.ack·선택 수집 설정, 판매 경로 이름, 자격 비밀 변경 | 같은 channel_connections root. ConnectionScheduleSettings와 Connection이 이를 공유 |

source의 명시 변경 열→의존 root 집합→한 번 정렬한 counter UPDATE의 3단계다. counter-only UPDATE는 다시 source 전파하지 않아 순환 증분을 만들지 않는다. 변경 열/경로는 migration의 고정 목록이며 임의 테이블/GUC를 전파 규칙으로 삼지 않는다. 한 판매자 안의 잠금 순서는 **인증 문맥→(사업자명을 확인하는 동작만) 자기 `sellers` 행 `FOR SHARE`(§20.5)→(내 발주 시각과 쉬는 날, 직접 정하는 모든 공급처의 쉬는 날, 새 공급처, 공급처 종류 변경만) 발주 달력 잠금(§27.6)→공통 일정→판매처 연결→공급처 연결→공급처→상품→옵션→판매→상품주문→차수→재고 현재고→보충 발주 기록→그 옵션의 재고 예외**, 같은 종류는 UUID 오름차순이다(발주 일정을 바꾸는 저장은 옮길 주문과 배정이 없는 발주대기 주문을 상품주문 단계에서 한 번에 잠근다, §27.6. 재고 현재고는 draft.19 T277-107 추가, 옵션 UUID 오름차순, §19.19. 보충 발주 기록은 T277-143 추가, 같은 옵션 안에서 `created_at`·id 순, §19.28.3). 두 판매자 테넌트를 함께 바꾸는 거래 연결 transaction(draft.19 R178, R179 개정)은 호출자와 무관한 공통 순서 **호출자 인증 문맥(§19.25.11) → (사업자명을 확인하는 동작만) 자기 `sellers` 행 `FOR SHARE`(§20.5) → (초대를 만들거나 바꾸는 동작만) 초대 행(id 오름차순) → 거래 연결 행(id 오름차순) → 공급 상품 연결 행(id 오름차순) → (공급처가 등록한 발주 시각과 쉬는 날을 받아 쓰는 동작만) 판매자의 발주 달력(공유, §27.13, T277-195부터) → 관련 판매자 root(seller_id 오름차순; 현재 seller의 root는 `so_lock_mutation_roots`, 상대 seller의 root는 내부 도우미 `so_trade_internal_lock_roots`) → 테넌트 자료(seller_id 오름차순, 각 테넌트 안에서는 위 종류 순서에서 재고 현재고를 뺀 순서) → 재고 현재고(전체를 seller_id·옵션 id 오름차순)**를 따른다. 거래 상대의 회신과 검수 사진은 테넌트 자료를 **상품주문 → 차수 → 이행·클레임 → `file_assets` → `trade_link_files`** 순서로 잠근다(T277-161, §19.29.7). 재고 transaction은 연결 행을 잡지 않고 공유 상태 변화를 outbox로 넘긴다(§19.26.3). `so_lock_mutation_roots(text[],uuid[])`/`so_assert_mutation_revisions(text[],uuid[],bigint[])`는 현재 seller의 허용 root만 같은 순서로 잠그고 후자는 전제 집합을 검사한다(본문 변경 없음). CAS 불일치는 SQLSTATE40001/constraint `so_mutation_cas`이며 HTTP412 변환은 BE가 한다.

BE는 재인가→기존 receipt 재생 확인→**관련 전체 root 선잠금/CAS**→업무 쓰기/event/outbox를 같은 transaction으로 처리한다. 여러 source 행을 바꾸는 일반 A root는 여러 번 증가할 수 있고 요청 횟수/연속 번호가 아니다. 직접 DML의 PostgreSQL 선행 행 잠금과 충돌해 deadlock이 나면 전체 rollback/retry한다. trigger만으로 모든 앱 transaction의 잠금/인가/멱등이 구현됐다고 하지 않는다. 순수 읽기 집계·시간 경과·서명 URL·heartbeat/관측 시각은 제외하되 현재 권한/가림/진입 조건은 매 요청 재검사한다. 동적 GET의 약한 ETag/생략은 이 쓰기 CAS와 별개다.

**공통 batch CAS를 1단계에 수용**한다. 줄 하나가 바뀌어도 차수 전체를 다시 읽는 비용을 받으며 줄별 CAS는 실사용 충돌 측정 뒤 별도 재검토한다. **예외:** 거래 상대의 줄 회신과 송장은 그 줄의 이행 판을 기대 판으로 쓴다(§19.29.10). 미리보기 생성·asset 연결은 batch 판을 올리지 않는다. 직접 전달 파일을 만들거나 다시 받는 것도 올리지 않는다(§23.4, 계약만). 다른 revision DTO의 첫 소비자 전 대조는 계속 필요하다.

#### 판을 올리는 때: 줄마다와 문장마다 (T277-226)

많은 주문을 한 번에 옮기는 저장(§27.6)에서 판을 올리는 trigger가 시간의 절반을 넘게 썼다. 그래서 그 저장이 많이 바꾸는 표만 고쳤다. 어느 열이 바뀌면 어느 root가 오르는지는 모든 표에서 `so_mutation_targets` 하나가 정하고, 이 판은 그 함수를 고치지 않았다.

| 표 | 도는 때 | 까닭(공급처 50곳, 주문 1,500건을 옮기는 저장에서 고치기 전의 값) |
| --- | --- | --- |
| `po_lines` | 잠금은 줄마다(`z_mutation_lock`), 판은 문장마다(`z_mutation_propagate_insert`·`_update`·`_delete`) | 3,000번, 1.8초 |
| `po_assignments` | 위와 같음 | 3,000번, 1.8초 |
| `purchase_orders` | 줄마다. 고정한 열이 바뀐 UPDATE에서만 부른다(`z_mutation_propagate_update`의 WHEN) | 9,200번, 0.6초. 9,100번은 판만 바뀐 UPDATE라 하는 일 없이 돌아왔다 |
| `order_items` | 위와 같음 | 7,500번, 0.2초. 모두 판만 바뀐 UPDATE였다 |
| 나머지 표 | 줄마다(`z_mutation_propagate` 하나). 고치지 않음 | 이 저장에서 많아야 표마다 몇 줄이 바뀐다 |

- **그대로인 것.** 고정한 열이 실제로 바뀐 줄만 센다. 옛 대상과 새 대상을 모두 올린다. 판만 바꾸는 UPDATE는 다시 퍼지지 않는다. 대상은 그 줄의 판매자 안에서만 찾는다. 9007199254740991을 넘으면 22003이다.
- **달라진 것은 오르는 값이다.** 한 문장이 같은 root에 걸린 줄을 여러 개 바꾸면 줄 수만큼 오르던 판이 한 번 오른다. 문장이 여럿이면 문장마다 오른다. 판은 "그 뒤로 바뀌었는가"를 견주는 값이고 바뀐 줄의 수가 아니다.
- **`id`를 바꾼 UPDATE는 옛 줄과 새 줄을 짝지을 수 없다.** 그래서 고정한 열이 그대로여도 한 번 오른다. 빠지지 않고 더 오르는 쪽이다. 제품에 이 두 표의 `id`를 바꾸는 문장은 없다.
- **잠금을 문장 trigger로 옮기지 않은 까닭.** 문장 trigger는 줄마다의 AFTER trigger가 모두 돈 뒤에 돈다. 줄마다의 검사(`z_self_dispatch`, `zz_po_line_end_time`)는 상품주문과 차수가 이미 잠긴 것을 전제로 상태를 읽는다. 잠금까지 옮기면 그 검사가 잠그기 전의 값을 읽어, 취소된 차수에 배정이 저장된다(시험의 변이로 봄). `z_mutation_lock`은 전과 같은 순서(상품주문 → 차수, 종류 안에서는 UUID 순서)로 잠근다.
- **transition table에서 확인한 것(PG17 문서와 시험).** 표를 받는 trigger는 사건 하나에만 걸 수 있고 `UPDATE OF 열`을 쓸 수 없어 사건마다 trigger를 두고 바뀐 열은 함수가 견준다. `ON CONFLICT DO UPDATE`는 넣은 줄과 고친 줄이 INSERT와 UPDATE의 trigger로 나뉘어 둘 다 돈다. 바뀐 줄이 없어도 trigger는 돌며 그때는 아무것도 올리지 않는다. FK의 `CASCADE`·`SET NULL`로 바뀐 줄도 그 표의 문장 trigger가 받는다. 지금 두 표에는 그런 FK가 없다.
- 새 표를 문장마다로 옮길 때는 그 표의 줄마다 trigger가 잠금을 전제로 하는지부터 본다. `so_mutation_propagate_rows`는 root가 상품주문과 차수뿐인 표만 받고 아니면 23514다.

**판을 견주는 곳과 이번 변경의 영향.** 오르는 값에 기대는 곳은 없다. 아래는 모두 같은지, 다른지, 크거나 같은지만 본다.

| 곳 | 견주는 법 | 영향 |
| --- | --- | --- |
| `so_assert_mutation_revisions` | 받은 판과 지금 판이 같은가 | 없음. 한 문장이라도 바꿨으면 다르다 |
| 차수 양식 저장(`so_create_batch_template_snapshot`) | 받은 차수 판과 같은가. 그때의 판을 `batch_revision`에 적음 | 없음 |
| 저장한 양식의 검사(`so_template_snapshot_complete`, 줄 snapshot의 guard) | 적은 판과 지금 판이 같은가 | 없음 |
| 확정과 미리보기(`so_template_binding_guard`) | 적은 판과 지금 판이 같은가. 다르면 40001 "오래된 생성 snapshot 동결 금지" | 없음. 여러 줄을 한 문장으로 끝낸 뒤 옛 양식으로 확정하면 거부되는 것을 두 세션 시험이 본다 |
| 발주 미리보기 파일(`so_preview_valid`, `batch_preview_assets.batch_revision`) | 파일의 판이 지금 판보다 크지 않은가 | 없음. 판은 줄지 않는다 |
| 작업 입력(`job_input_snapshots.batch_revision`) | 적은 판과 지금 판이 같은가 | 없음 |
| 공급처 양식, 품목명, 옵션 원가, 공통 일정의 저장 | 공급처·옵션·공통 일정의 판이 같은가 | 없음. 이 root들은 두 표에서 오르지 않는다 |
| 서버 `owner-api.ts` | 옵션과 공급처의 판이 받은 값과 같은가 | 없음. 위와 같은 까닭 |
| 서버 `read-source.ts`·`read-product.ts`(상품), `read-dashboard.ts`(판매처 연결, 차수, 줄) | 견주지 않고 그때의 판을 응답에 담음 | 차수와 줄의 `revision`이 전보다 작게 오른다. 쓰는 쪽은 되돌려 보낼 뿐이다 |
| 홈과 목록의 스냅샷(`read_snapshots` 이하) | 판을 저장하지 않음 | 없음 |
| 직접 전달 발주 파일의 판(`batch_handoff_files.file_no`) | 파일마다 1씩 늘리는 따로 둔 번호 | 없음 |
| 상태 사건의 `aggregate_version` | 행의 `version`. `supplier_send_mode`만 공급처의 판 | 없음. 공급처의 판은 두 표에서 오르지 않는다 |

**적용과 되돌리기.** 파일은 `20261225010000_mutation_propagate_statement.sql` 하나이고 transaction 하나, `lock_timeout` 5초, `statement_timeout` 60초다. trigger를 지우고 만들므로 `order_items`, `purchase_orders`, `po_lines`, `po_assignments`에 AccessExclusive 잠금을 commit까지 잡아 **네 표의 읽기와 쓰기가 모두 막힌다.** 행을 훑거나 표를 다시 쓰지 않아 짧다. 처음에 네 표를 앱이 쓰는 순서(상품주문 → 차수 → 줄 → 배정)로 한꺼번에 잠가 **같은 순서로 잠그는 저장과는** 교착이 나지 않게 한다. 거꾸로 잠그는 transaction, 예를 들어 `po_assignments`를 먼저 읽고 `order_items`를 읽는 것과 겹치면 `40P01`이 날 수 있다. 그때도 바뀐 것이 없으므로 다시 돌린다. 오래 도는 조회나 저장이 있으면 5초 뒤 실패하고 아무것도 바뀌지 않으므로 다시 돌린다. 기다리는 동안 뒤에 온 조회도 함께 기다리므로 주문을 옮기는 저장과 보내기가 적은 때에 적용한다. 서버보다 먼저든 나중이든 된다. down은 자료를 묻지 않고 언제나 되돌리며, 이미 오른 판은 그대로 둔다.

**시험.** `verify-mutation-propagate.ts`(`db:verify`)는 같은 문장을 고치기 전의 trigger와 새 trigger에서 돌려 오른 root를 손으로 센 답과 견준다. 문장 49가지에서 빠진 root 0건이다. 잠금을 전제로 하는 검사 넷(`so_line_end_time`, `so_freeze_guard`, `so_closed_batch_guard`, `so_template_binding_guard`)을 두 세션에서 순서를 바꿔 돌리고 교착이 없는 것을 본다. `verify-mutation-propagate-upgrade.ts`(`db:verify:migrations`)는 자료가 있는 직전 판에서 올리기, 잡는 잠금, 되돌리기와 다시 올리기를 본다.

### 12.2 B: 공통 일정의 단일 증분과 연결별 원본

| 관계 | 저장/제약·소비 |
| --- | --- |
| schedule_settings | seller당1개, KST·분 단위 start/end/익일 flag·독립 mutation_revision. 시작=끝 금지 |
| schedule_default_slots | 같은 seller/settings FK, position1..24 연속·local_time 분 단위·중복 없음. 요청 위치를 그대로 저장하고 position순 HH:MM 배열로 투영. 첫 상품 스케줄 제안이며 기존 상품/옵션/발생분을 재작성하지 않음 |
| connection_collection_settings | 같은 seller/connection 1:1 FK, enabled=false 신규 기본값, minutes nullable/15..안전정수. 켬이면 minutes 필수, 꺼짐 미설정은 NULL. 연결 root 판을 사용하며 전역 덮어쓰기 없음 |
| connection_operations | 기존 연결별 order.ack.auto_ack_enabled 재사용. 새 연결의 켬 시작값/토스 P-11·12 개방 조건을 BE가 명시 초기화. 기존 불명 값을 추정 이관하지 않음 |

app의 공통 설정/slot 직접 DML은 회수한다. `so_write_schedule_settings(settingsId?,expected,start,end,endsNextDay,times[])`가 공통 필드와 배열을 원자 교체하고 **실질 변경이면 호출당 공통 판을 정확히1회**, 동일 창/배열이면0회 증가시킨다. 신규 root는 NULL ID/expected0으로 명시 생성한다. `so_set_schedule_defaults`는 같은 제한 경로를 쓰는 배열 전용 helper다. 엄격한5-byte HH:MM(후행 개행 포함 거부),1~24개·중복/position을 검사하며 시각순으로 재정렬/중복 제거하지 않는다. 내부 단일 증분 권한은 owner 소유 transaction 임시 문맥으로만 주고 사용자 GUC로 부여하지 않는다.

일정 PUT 한 번은 위 공통 쓰기 **한 번**과 포함한 연결들의 변경을 같은 BE transaction에서 수행한다. 공통 헤더와 **포함된 연결만** 각각 CAS하고 어느 하나라도 충돌하면 설정·slot·공통/연결 판을 전부 rollback한다. 연결 행만의 변경은 공통 판을 올리지 않는다. 실제 전제가 바뀐 시험/해제 뒤 옛 연결 판은412이고 순수 시험 관측 시각만이면 무증분이다. API HTTP/receipt 동작은 DB 직접 시험과 별도다. 업무 창은 다음 창부터, 진행 execution_windows/browser_budget_windows 예산과 이미 enqueue/인수한 입력은 유지한다.

### 12.3 C: 공급처 연락처·플랫폼·서버 점검 결과

`supplier_contacts`는 seller+supplier 1:1·복합 FK로 이름/등록 휴대폰/선택 email의 bytea와 key_reference만 보존한다. 키는 worker 전용 비밀 경계이며 이 테이블의 tenant RLS/SELECT·INSERT·UPDATE는 **sellerorder_connector**에만 준다. app/web에는 SELECT도 없다. 기존 contact_ref/confirmation_due_rule은 불투명 원 값 그대로며 자동 UUID/암호문 변환·기본값 이관을 하지 않는다. 연락처 미보강/필수 투영 불가는 BE가503으로 표현하고 빈 성공/가짜 값을 만들지 않는다. 기존 NOT NULL contact_ref를 소비할 신규 writer의 명시 원본/호환 입력도 BE 인계 대상이다.

연락처 조회는 API draft.5의 기존 비공개 worker resolve와 현재 대표/세션·seller/supplier 재검증을 거쳐 기존 Supplier DTO를 조립한다. DB는 route/서비스 인증/복호화/no-store/재생 시 재인가를 구현하지 않는다. event/receipt/outbox를 생성하는 연락처 trigger는 없고 평문을 저장 열/부가 JSON에 복제하지 않는다. SQL 합성 bytea의 ACL/무복제 검증은 실제 암호화/로그 서비스 통합 증거가 아니다.

confirmation_due_minutes는 NULL 또는 정수30..1440, NULL은 **유효 전달 시각+120분**으로 해석한다. 쉬는 날에 보낸 줄과 다시 기다리는 줄을 넣은 전체 식은 §27.7이다. 기존 text를 NULL/120으로 추정 치환하지 않는다. 기한은 저장하지 않고 읽을 때 지금의 분으로 계산하므로(§27.7) 분을 바꿔도 다시 써 넣는 일이 없다. 무응답으로 바꾸는 실행·원자 CAS는 BE 소유다. 이미 기한 지난 차수/원 전달 시각을 현재 시각으로 늦추지 않는다.

supplier_connections는 browser/manual의 external_account_id nullable, 신규 method 필수, seller+supplier 현재1개 부분 UNIQUE(retired_at IS NULL)다. 같은 계정/방식 수정은 ID 유지, 알려진 계정/방식 변경은 옛 scope를 보존한 새 연결이다. 미확인 NULL에서 실제 외부 ID 확인은 어댑터 PoC/BE 검증이며 가짜 ID/권한을 주지 않는다. legacy method는 추정 보강하지 않아 NULL 가능하지만 manual/NULL/과거 연결에는 자동 임대를 주지 않는다.

session_check의 check_sequence는 DB sequence(안전 정수·NO CYCLE)가 신규 명령에 발급하고 직접 지정/재대입을 거부한다. legacy 명령의 발급 순서를 추정 backfill하지 않는다. 완료 명령에는 session_check_state typed 결과가 필요하고 완료 뒤 변경 불가다. runner_scope_login_reports는 seller/scope/device/key_generation/epoch에 귀속하며 완료 command의 같은 순서·상태·scope와 현재 미회수 기기/세대·epoch만 수용한다. 더 높은 순서만 최신에 반영하고 checkedAt은 그 서버 완료 시각이다. heartbeat/client checkedAt를 순서/권한 원본으로 쓰지 않고 새 TTL도 없다. 현재 기기/세대의 수용 보고가 없으면 확인못함/checkedAt:null이며 꺼짐/미보고/옛 보고를 현재 값으로 합치지 않는다.

### 12.4 H: 8종 enqueue snapshot·typed 대상/관측

job_input_snapshots는 seller/job/input_revision·kind·정책판·최초 scheduled_at·enqueue transaction을 한 번 고정한다. parent Job과 같은 enqueue transaction임을 xid8로 확인하고 계정/종류/read-write/방식/실행 위치/명시 기한도 입력 귀속과 함께 고정한다. 알려진8종의 읽기/쓰기 분류를 CHECK한다. 이후 child 추가·UPDATE/DELETE를 막는다. savepoint의 subtransaction xmin을 원 transaction 증거로 오인하지 않는다. 신규8종 Job은 enqueue 끝까지 입력이 필수이고 attempt는 같은 입력판 FK를 참조한다. legacy Job에 현재 설정으로 입력을 붙이거나 입력 미상인 Job을 인수하지 않는다.

| kind | 불변 typed 입력/제약 |
| --- | --- |
| order.collect | query_start<query_end·상태 정책판·position을 갖는 job_input_statuses. 빈 배열은 고정 정책의 승인 상태 전체, 결과0과 다름 |
| claim.read | 같은 query window·accountWindow/selectedItems·신뢰된 enqueue 원인. accountWindow는 대상0, selectedItems는1..100 item FK. 빈 선택을 전체로 확대하지 않음 |
| product.list | full_scan 필수 boolean |
| order.ack | 같은 연결의 고정 item1..100과 item_revision |
| shipment.write/update | item1개·같은 item/fulfillment/shipment 복합 FK. 참조 shipment의 carrier/번호/판은 입력이 남아 있는 동안 변경 금지. 새 송장 판으로 처리 |
| supplier.upload | 같은 supplier connection의 batch/freeze/batch_revision·template_file_id/template_revision. 사용 가능 양식 내용 identity 고정 |
| supplier.tracking | 같은 batch의 고정 item1..5000·안정 target UUID·item_revision. 결과는 같은 inputRevision/attempt/target FK로만 결합. 배열 순서/번호로 매칭하지 않음 |

R45/R48의 기한 없는 **서버 API 읽기** order.collect30분/claim.read15분/product.list60분은 **최초 scheduled_at+enqueue 당시 서버 상수**를 read_deadline_at에 저장한다. 수치의 런타임 원본은 API/BE 한 곳이며 DB 숫자표/설정/중복 deadline 열을 만들지 않는다. DB는 해당 종류의 유한 절대값·최초 시각/정책/판 불변을 검사한다. 서버의 숫자 선택·외부 업무 창 계산을 DB가 재구현한 것은 아니다. 인수 전 jobs.not_after/recovery_epoch NULL 쌍 유지, 실제 인수 때 min(read_deadline_at,적용 창 끝)·attempt 비NULL/시작<기한을 유지하고 재시도/갱신으로 확대하지 않는다.

TRN-JOB-20 예약됨→건너뜀·21 재시도대기→건너뜀은 해당 서버 읽기와 고정 입력·fresh DB now≥한계·reason read_deadline_passed·system·같은 정책판에서만 수용한다. 쓰기/실행중/에이전트대기05는 이 전이가 아니다. 실제 SKIP LOCKED 인수/정리·연속 판단·성공 cursor/checkpoint 미전진·다음 기존 예약은 F-2 업무 transaction이다.

job_target_observations는 같은 seller/job/input/attempt/target·단계·관측/수신 시각·외부 상태·nullable carrier/번호 쌍·applied/not_applied/unknown·검사된 증거를 보존한다. replay key/digest로 같은 결과 중복을 막으며 unknown을 not_applied로 바꾸지 않는다. job_attempt_events에 stage/completed_items/total_items를 추가하고 각 count>=0만 보장한다. 승인하지 않은 completed<=total 정책은 넣지 않는다. page cursor는 범위/필터/입력판에 한정하고 전체 페이지 검증/저장 완료 전 checkpoint 전진은 금지한다(BE 구현/시험 별도).

batch_preview_assets는 생성 기준 batch_revision·asset를 보존하며 생성/연결로 batch 판을 올리지 않는다. 현재 판보다 낮으면 stale이고 현재 미리보기 응답은 사용 가능·현재 판 파일만 선택한다. 내용 identity를 바꾸지 않고 새 asset를 만든다. purchase_orders.delivered_at/delivery_evidence_event_id/delivery_attempt_id는 같은 seller/batch의 유효 전달 시도·성공 사건·동일 시각에 결합한다. confirmed_at은 처음 온 TRN-PO-11/13 사건의 시각을 한 번 기록한다. 확인완료의 조건은 §19.29.1의 셈이고 그 사건이 있는 transaction에서만 본다(§23.12). 답을 기다리는 줄이 남아 있으면 부분 회신/송장/최근 callback만으로 확인완료를 만들지 않는다. 새 전달/처음 확인 사건만 기록하고 대응 시각/시도를 빼먹는 역방향 누락도 지연 검사로 거부한다. 되돌아온 전달(TRN-PO-37·40)과 두 번째 확인은 처음 시각을 바꾸지 않는다(§23.12).

### 12.5 수집 지연과 일반 자동 해소

collection_delayed에서만 read_operation_kind 승인3종 필수·cause_domain=connection·category=연결·실행기다. 지정 API draft.5 e98b253의 Exception enum/const와 저장 리터럴을 일치시키며, 조정자 msg_5ff8ad3db3b8에서 누적 메모의 슬래시는 표기 오차로 교정 승인했다. 별도 응답 투영은 없다. 열린4상태의 seller+connection+read kind 부분 UNIQUE와 그 외 기존 열린 원인 UNIQUE를 분리한다. 다른 예외 종류 전체를 닫힌 enum으로 바꾸지 않는다. wire collectionScope는 같은 connectionId/readKind에서 조립하며 가짜 상품에 귀속하지 않는다.

exception_job_evidence는 같은 seller/exception/job/state_event·role의 typed 관계다. opening_skip 정확히2행(서로 다른 같은 연결/kind Job·JOB20/21·해당 reason/system), 자동 해소 시 resolving_success1행(같은 범위 성공 사건)을 요구한다. 두 번째 skip+예외+opening 근거와 이후 성공+해소 근거+자동 해소는 각 같은 transaction이다. DB counter/자유 JSON/원문은 두지 않는다. ‘최근 서로 다른 종결 Job2개가 연속 skip’ 계산과 원인 재검증은 F-2가 한다.

TRN-EXC-12 담당중→자동해소됨은 **일반 전이**이며 system·BR-014 원인 재검증·사건과 같은 resolved_at/이유가 필요하다. 담당중 진입 차단/수동 해결 우회를 만들지 않는다. 알림 없음·열린 조치 화면의 이미 해소됐어요/SCN-EXC-07은 BE/UI 통합이다.

### 12.6 R49/R51과 남는 개방 관문

cleanup의 so_discard_intake는 auto/payment만 허용하고 manual은 상태/기한/재요청과 무관하게42501이다. 수동은 app 전용 so_discard_intake_manual이고 원 owner primitive에 app/cleanup/PUBLIC EXECUTE가 없다. 실행 역할 capability는 ACL/membership이며 사용자 GUC를 owner 권한으로 승격하지 않는다. 실제 최소 cleanup 로그인·SET ROLE 거부를 검사한다. 운영 로그인에 app/owner capability를 함께 주지 않는 것은 DevOps 인수 조건이다.

receipt가 owner closure에서 참조되면 closure가 이미 후보에 들어왔어도55000이다. 계정 종료 부모/attempt를 주문 자식으로 재귀 흡수하지 않고 집합 밖 typed receipt 소비자도 차단한다. 고정 Job 입력 일부만 삭제하는 경우도 관계 분리 전55000이다. 이는 T277-27 공유 분리/최소 증거 종료를 대신 구현한 것이 아니다.

PR27/R51에 따라 처음 수집 때 이미 취소된 주문도 CAN01/현재 유효 이행의 중단 사건을 같은 transaction에 기록한다. 취소 완료를 확인한 수집과 이행중단이 다른 transaction이어도 된다(§26.3). 종결 원 사건 occurred_at과 dispatched_confirmed_at/stopped_at은 양방향으로 일치해야 한다. 취소완료 claim commit에는 현재 active run의 이행중단이 필요하고 과거 run으로 대체할 수 없다. typed terminal_time_source는 channel/collection_confirmation/shipment_confirmation이다. 판매처 취소 완료 시각을 우선 선택하고 없으면 취소 완료를 처음 확인한 수집 시각을 선택하는 BE가 그 출처를 기록한다. 수집 시각은 `order_items.cancel_confirmed_at`과 일치해야 한다. 그 값이 없을 때만 같은 transaction의 CAN01과 claim.observed_at을 근거로 받는다(§26.3, T277-163). DB는 외부 시각의 진위나 BE의 외부 응답 해석을 증명하지 않는다.

기존 위반은 적용 전55000으로 중단하며 now/가짜 사건/새 기간으로 backfill하지 않는다. 기존 정상 종결의 원 사건/시각은 보존하고 새 typed 출처가 없는 과거 이력은 추정 분류하지 않는다. **신규 최초 취소 수집의 시계를 NULL 보류하거나 확인 필요 목록을 만들지 않는다.** 발송/중단 없는 별도 이행 종결은 없고 ended_at으로 우회할 수도 없다. 가림30일/가린 기록5년/열린 claim 보류·연장은 기존 정책 그대로다.

G09-A/B/C/H는 이1차 DB 변경 범위이며 실제 DB/CI 판정은 검증 기록의 고정 head를 따른다. D/E/F/G/I/J/K/L·다른 revision DTO는 미해소/첫 소비자 전 후속 대조를 유지한다. I는 draft.4/5 표현 수렴을 읽었지만 실제 F-2/codec 소비 완료가 아니다. 별도34→36→35, T277-39 공급가 의미, T277-27/29 물리 파기·공유/백업 잔존 실증과 **공개 전체 기록/계정 파기 항상55000·실제 전체 파기 증거 전 재가입 차단**은 그대로다. 새 TTL/삭제 기간/공유 참조 분리/운영 파기를 이번 판으로 확정하지 않는다.


### 12.7 R58: 매칭 전 취소·전역 사전점검·실행 경계

입력은 main a8fedb385ca0f2ea2cd443748bdeff350e6fd97d의 기획 PR34 merge55086b6724147516b72cd249d58047aa91e6fc6b·TRN-ORD-34/SCN-ORD-17과 CI_PLAN draft-6이다. 추가 migration20261214043600_unmatched_cancel은 기존4개 파일/체크섬·카탈로그의 모든 기존 행/함수 OID/ACL을 보존하며 fulfillment/매칭필요→이행중단(fulfillment_runs.state/fulfillment_id)1행을 추가한다. 새 EXC/기간/삭제 정책은 없다.

| 승인 전제/저장 | DB 보장과 소비자 책임 |
| --- | --- |
| system·현재 유효 run·판매처 취소 완료 | 신규 deferred guard는 ORD34의 actor=system·ended_at=NULL과 같은 seller/orderItem의 channel cancel/취소완료·system CAN01/동일 transaction을 대조한다. 기존 상태/version/event/tenant FK guard는 그대로다 |
| 발주 전송 전 | DB는 같은 run의 저장된 발주전송됨 사건 또는 같은 po_line 차수의 delivered_at 사실이 있으면 거부한다. 외부 판매처의 최신 취소 완료·불명 외부 효과·직전 재조회 및 발주 경쟁 차단은 BE가 확인한다 |
| typed 원 시각/교차축 | R51의 사건 occurred_at=stopped_at·현재 run·취소완료 교차축과 channel/collection_confirmation 출처를 재사용한다. 판매처 제공 시각 우선, 없으면 취소 확인 수집 시각(근거는 §26.3). NULL을 migration now로 채우지 않음 |
| 상품 매칭 필요 예외 | 같은 판매처·상품ID·옵션의 매칭필요 잔여0 판단과 EXC04/07/11/12 자동 해소 실행은 BE 책임. DB가 새 EXC/카운터/가짜 상품을 만들지 않음 |
| 원자성/경합 | CAN01·ORD34·원 시각을 같은 transaction에 기록한다. 관련 root를 so_lock_mutation_roots로 변경 전 선잠금하고 동결 batch판도 잠금 뒤 대조하는 BE 소비자 검수가 필수다. DB의 내부 후행 잠금/무잠금 비교를 완결된 업무 경합 증거로 쓰지 않음 |

preflight-g09.sql은 READ ONLY + SET LOCAL row_security=off로 실행해 정책이 적용될 신원의 쿼리를 오류로 닫고, 전역 위반>0도55000으로 중단한다. 이는 BYPASSRLS를 부여하지 않는다. owner를 포함한6개 NOLOGIN 그룹은 NOBYPASSRLS이고89테이블은 FORCE RLS다. 현재 owner의 migration_owner USING(true) 정책과 외부 실행 신원의 실제 능력을 구분하며 단순 READ ONLY/SET ROLE만으로 전역0을 보장하지 않는다. 운영 LOGIN/secret/권한은 DevOps bootstrap이 소유하고 이 migration은 운영 LOGIN을 만들지 않는다.

실행은 [runbook](../db/T277-17-core-runbook.md)의 same-SHA migrate 이미지/변경 불가 snapshot·Node/pg/PG17 dump/상대경로 계약을 따른다. 운영 --record/isolated/fixture/reset/verify suite는 금지하고 types 검사는 같은 배포 SHA CI의 실제 실행 성공으로 대신한다. 운영 이미지/신원·LOGIN 명명과 checker 역할집계 정합·연락처 KEK는 소유자 후속이며 현재 운영 가능/실행 성공으로 판정하지 않는다. [별도 R58 검증](../db/T277-17-r58-verification.md)에 새 source·이전796d163 CI와 분리한 결과를 고정한다.

G09 D/E/F/G/I/J/K/L·다른 revision DTO·27/29·공유 분리/증거 종료/전체 파기55000·전체 파기 증거 전 재가입 차단은 유지한다. 이 후속은 계정 T277-34 구현이나 전체 T277-17 완료가 아니다.

### 12.8 T277-34 작은 후속: R59/R60의 취소 근거 보강

입력은 고정 main `99aa982a496d1758a3ce2b0c4bfd7fb9b076bebb`의 draft.8·기획과 [R59 원문](https://github.com/tom783/sellerOrder/pull/35#issuecomment-7679942232), R60 개발 총괄/기획 확인이다. 이전 run 전송 뒤 같은 item이 매칭필요로 돌아오는 승인 경로는 없다. 매칭필요 진입은 ORD02뿐이며 ORD18은 발주대기, ORD29/30은 같은 발주 재사용, MAP07은 이미 발주된 주문에 영향 없음이다. 이 확인은 새 정책/기획 전이를 추가하지 않는다.

새 `20261214060000_unmatched_cancel_evidence.sql`은 기존5개 migration을 보존하고 `so_unmatched_cancel_event()` 본문만 교체한다. 기존 함수 OID/owner/ACL/search_path·SECURITY DEFINER·deferred trigger·전이 카탈로그와 업무 행을 유지한다. §12.7의 “같은 run” 검사는 이 절의 **같은 seller/order item 전체 run** 검사로 보강된다.

| 경계 | DB 보장 / BE 책임 |
| --- | --- |
| 현재 취소 근거 | ORD34는 system·현재 유효 run, 같은 seller/item의 channel cancel·system CAN01·같은 transaction을 요구한다 |
| 원 시각 | channel을 포함해 CAN01.occurred_at=ORD34.occurred_at을 검사하고 R51의 ORD34.occurred_at=stopped_at을 함께 적용한다. 같은 transaction이라는 이유로 서로 다른 과거 시각을 허용하지 않음 |
| 상품주문 전체 과거 이력 | 같은 seller/item의 **모든 run**에 발주전송됨/발송처리완료 사건, po_line 차수 delivered_at, dispatched_confirmed_at 중 하나라도 있으면 ORD34를23514로 거부. 메시지에 so_unmatched_cancel_event 이름/사유 명시. 다른 item/seller의 이력은 영향 없음 |
| 신뢰·경합 | actor_type=system은 앱이 기록하는 문자열이며 DB 인증 증거가 아니다. 실제 시스템 요청/권한·직전 판매처 취소/외부 효과 판정·root 선잠금·동결 batch 판 잠금은 BE 책임이다. BE가 같은 전송 이력 검사를 중복 구현하지 않고 DB 거부를 데이터 오류로 처리한다 |
| 부정 자료/시험 | 정상 그래프로 만들 수 없는 과거 이력은 R60이 허용한 격리 DB 직접 fixture다. CHECK/UNIQUE/FK는 유지하고 과거 자료 구성 중에만 user trigger를 잠시 중지·복원한 뒤 실제 app 역할로 목표 guard의23514/이름/메시지를 검사한다. 런타임 우회/운영 fixture가 아님 |

실제 source/정상·부정·upgrade·down 메시지·checksum/CI는 [별도 검증 기록](../db/T277-34-r59-verification.md), 적용·중단/소비자 책임은 [runbook](../db/T277-34-r59-runbook.md)에 연결한다. 이 기록의 준비/부분검증/최종 V2/CI 상태를 구별한다. G11은 R61의 별도 계정 계약/후속 PR이며 전체 파기55000·T277-27/29·실제 전체 파기 증거 전 재가입 차단과 다른 G09는 유지한다.


## 13. T277-34 G11/R61 계정 저장 — 개발 구현판

### 13.1 고정 입력과 보장 범위

지정 main은 [PR36 병합 f55ea11](https://github.com/tom783/sellerOrder/commit/f55ea11f0f5e6fde0c8b4c1789e66b52ac0c90e8)이며 기존 migration6개를 수정하지 않는다. 설계 입력은 d151726의 [사전 검토판](../db/T277-34-account-lifecycle-draft.md), [R61 조건 원문](../db/evidence/T277-34-r61-approved.md), 이전 main99aa982·API draft.5 e98b253/draft.6 8047184다. 기획 PR19 merge는 b4ed7ae이고 f45d5d6은 API PR26 merge인 계보 차이를 유지한다. 객체·파일 SHA와 R62 원문은 [입력 증거](../db/evidence/T277-34-g11-inputs.json)에 고정한다. 최신 main을 승인 입력으로 삼지 않는다.

새 물리 revision은 `20261214063000_auth_lifecycle.sql`이다. 아래는 구현 중인 저장 계약이며 최종 V2/CI/검수/main 반영과 구별한다. §6.5/6.6·G11-A~D의 미해소 항목은 이 절의 현재 구조와 [실행 기록](../db/T277-34-g11-verification.md)으로 대조한다. API DTO/HTTP·repository/service·외부 연결의 구현 완료를 뜻하지 않는다.

| 요구 | 기존6개 모델 | G11의 추가 저장/강화 |
| --- | --- | --- |
| G11-A 제한 접수 재확인 | signup receipt의 user namespace·원인/결과 FK·교체 | 요청/최종 결과 snapshot 불변, 같은 key/digest/source만 제한 재확인. 현재 owner와 교체 proof를 구별하고 새 쿠키/권한을 만들지 않음 |
| G11-B 판 교체 | 제출 당시 동의 사건/receipt만 존재 | 배포 문서에 종속된 본문 없는 수용 fence·공유 잠금·owner-only 활성화. 현재 두 필수판 최신 agree만 새 owner/현재 owner 재확인에서 인정 |
| G11-C 발급/재동의 | OIDC 소비 상태·signup/owner | 새 발급 TTL 상한/불변 snapshot, reconsent 전용 종류·receipt·source XOR·기존 seller 유지. 현재 자격과 가입 이력을 분리 |
| G11-D 첫 종료/콜백/재가입 | 연결별 종료 UNIQUE·inbox·attempt/완료 guard | 첫 accepted_at/due 단일 참조·접수/회수 원자성·연결 판/시도 CAS, 근거 없는 배정과 실제 전체 파기 전 재가입 차단 |

### 13.2 배포 문서 fence와 권한

문서 본문·version·required의 유일 원본은 배포 snapshot이다. `auth_consent_snapshots`는 deployment_revision/manifest_digest와 세 문서 version/content digest만 보관하며 본문 seed/편집을 하지 않는다. 동일 version의 다른 본문 digest, 동일 manifest의 다른 의미는 거부한다. `auth_consent_head`는 활성 snapshot 하나만 가리킨다.

활성화는 migration owner의 `so_activate_consent_snapshot(text,text,text,text,text,text,text,text)` SECURITY DEFINER 한 함수다. 함수는 head만 배타 잠그며 user를 잠그지 않는다. 직접 head 변경은 전용 guard가 거부하고 auth/app은 head/snapshot SELECT 및 `so_lock_consent_fence(text)`의 공유 잠금만 갖는다. PUBLIC EXECUTE·auth/app 활성화/DML 권한이 없다. owner가 가진 DDL/역할 관리 능력까지 비신뢰 실행 주체의 권한으로 취급하지 않는다. 임시 활성화 근거도 owner 소유만 수용한다.

BE의 잠금 순서는 **user→현재 연결→세션/제한 문맥→fence 공유**이며 receipt는 해당 문맥 뒤 잠근다. 신규 동의/owner 발급·제한 재확인에서 DB는 전달 manifest와 활성 fence를 대조한다. 부재·불일치·조회 실패는 닫힌 상태다. 현재 문서 읽기와 웹/worker 기동 전 digest 대조는 [DevOps runbook의 SQL](../db/T277-34-auth-runbook.md)을 인수한다. A06의 두 실제 PG 세션 직렬화 증거 전에는 판 경합 검증 완료라고 쓰지 않는다.

### 13.3 OIDC·세션·제한 재확인

| 저장/진입점 | 불변식과 허용 범위 |
| --- | --- |
| OIDC 거래 | 새 pending의 issued_at/expires_at은 DB 현재 시각과 **10분 이내** 상한. state/nonce/login-cookie hash·앱·발급/만료 snapshot 불변. 기존 단일 소비 guard와 최종 결과 귀속을 함께 사용. 외부 토큰 진위·쿠키/CSRF는 BE 책임 |
| seller_sessions | 새 signup/reconsent는15분, owner는12시간 이내. 기존 시각을 활동으로 연장하지 않음. user/seller/kind·hash·원인·발급/만료·연결/generation·policy snapshot 불변. 회수/교체 해제 금지 |
| 원인 XOR | login_transaction_id/signup_receipt_id/reconsent_receipt_id 중 정확히 하나. 같은 user/seller 복합 FK로 결합. login 결과는 verified user·completed·result_session과 양방향 원인 거래에 결합 |
| signup | seller 없음·가입 미완료만. 문서 읽기/첫 가입 제출만. owner/로그아웃 권한 없음 |
| reconsent | 같은 기존 user/seller·가입 완료 유지. 문서 읽기/필수 재동의 제출만. 상품/주문/실행기·첫 가입·owner 로그아웃 권한 없음 |
| owner | 현재 연결·종료/불명 아님·현재 필수판 최신 action=agree를 발급 시 검사. 과거 signup_completed_at은 현재 인증 자격의 대체 근거가 아님 |
| so_assert_auth_access | purpose owner/documents/logout에 맞는 유효 미교체 문맥, 마지막 fence 잠금 대기 뒤 fresh DB 시각·회수/연결/판 확인. 일반 HTTP 인증/인가를 DB 함수 호출만으로 구현했다고 보지 않음 |
| so_confirm_consent_receipt | 같은 user/operation/key/digest 기존 접수만. 교체 proof는 원15분 상한과 같은 source, owner는 현재 필수판/같은 seller 재확인. 새 key·다른 digest/source·회수/종료·불명·만료는 거부. 정제 참조만 반환하며 새 세션/쿠키/CSRF 원문 복원0 |
| so_logout_owner_session | 유효 owner만 해당 세션 회수. signup/reconsent/교체 proof 사용 불가. 카카오 연결/기기 등록을 로그아웃 때문에 변경하지 않음 |

거래를 선점하는 CAS의 조건·fresh DB 시각은 잠금 대기 뒤에도 BE가 최종 확인해야 한다. DB의 발급/제약 거부와 BE의 실제 토큰 검증·현재 principal/Origin·재시도/오류 투영을 분리한다. 세션 만료 정각/대기 후 만료·실제 경합의 현재 실행 상태는 검증표를 따른다.

### 13.4 최초 가입과 재동의의 receipt/사건

기존 `signup_command_receipts`는 user+submitSignupConsents+key namespace와 세 판/세 값(선택 생략=false)을 유지한다. 새 `reconsent_command_receipts`는 user+submitReconsents+key의 별도 namespace·기존 seller·원 reconsent 세션·두 필수판/boolean·digest·결과 snapshot을 갖는다. source와 결과는 같은 user/seller FK를 따른다. processing과 완료 결과·요청 판/값·digest를 후속 재시도로 바꾸지 않는다. 부모 receipt 변경뿐 아니라 source 사건 INSERT도 deferred 결과 guard를 실행하므로, 이전 transaction의 processing 접수에 사건만 추가해 부분 효과를 남길 수 없다. auth의 최초 가입 완료 사실은 전용 signup 접수/세 제출 사건을 요구하고 INSERT로 가입 완료를 합성할 수 없다. 고정 search_path와 public 명시로 임시 표의 동명 위장을 거부한다.

`user_consent_events.source_reconsent_receipt_id`는 기존 signup source와 XOR이며 terms/privacy_processing만 허용한다. receipt/kind당 한 사건이고 최신 action은 user/kind sequence로 판정한다. 성공은 현재 두 필수 agree+receipt+같은 seller의 owner+원 제한 문맥 교체를 한 transaction에 commit한다. 중간 실패는 rollback한다. 재동의로 기존 seller/user·signup_completed_at·선택 feature_news 이력/현재 의사를 변경하지 않는다.

R63(msg_e84bb49e3910)은 R61의 뜻을 실제 제출값별 true=agree/false=decline으로 확정했다. 혼합 true/false·false/true는 같은 receipt source의 agree 하나/decline 하나와 rejected422를 commit하며 owner 발급/문맥 교체0이다. 이전 판 agree·선택 동의·가입 시각·기존 seller는 유지한다. 현재 두 필수판의 최신 agree가 모두 있어야 하므로 혼합 뒤 owner 발급/재확인은 실패하고, 다른 새 receipt의 true/true는 성공할 수 있다. 이 실제 두 경로/후속 성공은 R63 V1으로 확인했다. 낡은 판 제출은 유효 동의 사건0의 rejected409만, 필수 false는 권한 발급0의 rejected422만 허용한다. 기존 API 오류를 저장 대조하는 것이며 새 HTTP 오류를 추가하지 않는다.

### 13.5 첫 유효 종료·재시도·불명 callback

`users.first_effective_closure_request_id`는 같은 user의 최초 유효 종료를 가리키는 단일 복합 FK다. closure의 accepted_at은 서버가 잠금 아래 처음 유효 접수한 T이며 purge_due_at=T+720시간, closure_policy_revision=SCR11-R61이다. requested_at/completed_at/회수 완료·이관 현재 시각에서 합성하지 않는다. 첫 참조·연결 판·source/reason·T/due는 불변이다. 기존 연결별 UNIQUE는 유지한다. 다른 key/동일 종료의 재시도는 BE가 기존 접수를 재조회하며 충돌을 새 효력으로 만들지 않는다.

owner 접수는 같은 user/seller의 requestAccountClosure typed receipt를 요구한다. user/연결 잠금 아래 첫 참조·withdrawn/disabled·모든 세션 회수·귀속된 pending/exchanging OIDC 무효화·unlink_pending·기기 회수 의도를 한 transaction에 저장하며 deferred guard가 부분 상태를 거부한다. R64(msg_079c6a2f0383)에 따라 새 job/등록/명령/AI·lease/attempt/쓰기 허가 인수는 seller 문맥(app.seller_id=행 seller_id/RLS)에서 owner users 행을 **내부 FOR SHARE**로 잠근 뒤 종료/ambiguous 상태를23514로 거부한다. user 문맥 없는 정상 seller worker를 허용하며 user를 owner로 주입하지 않는다. SHARE끼리는 호환되고 종료가 users를 잡는 FOR NO KEY UPDATE(T277-317, §35)와 충돌한다. 사용자 요청의 so_auth_lock_user 검사는 세션·동의·종료·시도에서 유지한다. 첫 접수는 기존 account_leases의 만료 상한과 활성 AI 인수를 회수하고 같은 generation의 lease 연장/종료 AI 인수 부활도 admission에서 거부하며 기기의 회수 의도를 남긴다. 업무 상태 전이를 새로 만들거나 외부 진행 효과를 DB 갱신만으로 취소했다고 보지 않는다. 종료 전에 미귀속이던 OIDC도 이후 발급 시 같은 user의 자격을 다시 검사한다. 실제 시스템 요청/owner 세션·외부 카카오/기기/원장 내구성은 BE 검증 대상이다.

`so_claim_closure_attempt`·`so_finish_closure_attempt`·`so_complete_account_closure`는 user/연결 generation/현재 attempt_sequence에 묶인 CAS만 수용한다. 낡은 결과는 반영하지 않고 불명은 retry_wait에 남긴다. auth의 closure/attempt 직접 UPDATE·attempt INSERT 권한은 회수한다. 완료 guard는 provider·기기 회수·원장 근거를 요구하며 completed는 **회수 절차 완료**이지 전체 파기 증거가 아니다.

inbox에는 association_evidence_ref/verified_at/verification_revision을 추가한다. observed user/app/연결/generation/최초 수신 사실과 한 번 assigned된 결합은 이동할 수 없다. 허용 revision 목록은 현재 **synthetic_fixture_v1 하나**이며 migration owner의 격리 verify DB 합성 검증에만 배정을 허용한다. auth는 assignment/증거 열 DML 권한이 없고 runtime webhook 종료도55000으로 닫는다. 실제 카카오 대조 검증 전 실행 배정 경로는 없다. payload/sub/관찰 행 수/조회 오류·timeout은 증거가 아니며 ambiguous의 잠정 차단만 남긴다. 가상 user/seller/closure·첫 T를 만들지 않는다. DB는 소속/판/증거 형식을 검사하고 외부 진위/현재 연결 사실을 판정하지 않는다.

T277-26의7일·30일 제한 정리 primitive를 전체 계정 파기로 취급하지 않는다. T277-27의 공유 참조·최소 증거·DB 밖 원장 종료와 T277-29의 실제 물리 잔존 검증은 보류다. 전체 파기55000·실제 전체 파기 증거 전 재가입 차단·auth_subject UNIQUE를 유지한다. 기한 경과/행 삭제/closure completed만으로 새 계정을 발급하거나 영구 식별자 장부로 해제하지 않는다.

### 13.6 적용·호환·인수와 검증

기존6개 SQL/checksum/history를 보존한 채7번째 revision에서 expand·FK/제약·함수/권한을 추가한다. 현재 운영 종료 데이터가 없다는 승인 전제에 따라 backfill은 빈 집합 확인이며 account_closure_requests에 기존 행 또는 첫 효력 근거 없는 withdrawn/disabled/kakao_disconnected 표식이 있으면 migration 전체를55000으로 중단한다. 과거 인증 행은 과거 snapshot으로 유지하고 새 발급부터 G11-R61을 고정한다. 과거 TTL/동의/최초 T를 재작성하지 않는다. 구 writer를 drain한 뒤 같은 SHA DB·소비자·fence digest 인수로 전환한다. 실패 시 history/사실 보존 후 roll-forward하며 새 down도55000/지정 메시지로 차단한다.

현재 타입·schema/권한 snapshot은 실제 PG17 catalog에서 투영한다. 기존 함수 중 so_session_guard는 새 발급 의미로 본문을 교체하고 OID/ACL은 보존하는 대상이며, 나머지 기존 보장/함수/trigger는 별도 upgrade 대조 대상이다. 모든 테이블 FORCE RLS·역할은 NOBYPASSRLS를 유지한다. 새 테이블3개를 포함한92개다. 영구 로그인/운영 secret·연락처 키는 만들지 않는다.

V1 부분 결과·실패 로그, R61 각 조건/R62 추가3건과 향후 A01~12/V2 실행표는 [G11 검증 기록](../db/T277-34-g11-verification.md)에 연결한다. AUTH-1/T277-37의 [한 장 변경 목록](../db/T277-34-auth-handoff.md)과 [DevOps runbook](../db/T277-34-auth-runbook.md)을 소비자가 인수해야 한다. BE fixture는 R57 방식의 담당자 독립 commit만 받아 통합한다. 계약 파일/DB 로컬/BE 소비자/CI/독립 검수/main 병합을 각각 보고한다. 실제 외부/운영/파기/백업·브라우저 시각 검증은 미실행이다.

PR37 후속 인수: 운영 로그인은 LOGIN NOINHERIT·NOSUPERUSER/NOBYPASSRLS·owner 비구성원이며 매 transaction에 SET LOCAL ROLE로 auth/app 등 최소 역할을 명시한다. 역할 membership만으로 실행하면 current_setting('role') 기반 검사가 적용되지 않을 수 있다. “활성화 함수 하나”는 auth/app 경계이며 owner는 DDL/직접 변경 능력이 있는 배포 신원 예외다. 기존 schema-security의 migrationChecksums는 `{file,sha256}[]` 배열이며 현재/향후 checker도 이 형식으로 검증 후 소비한다. 부정시험 세 범주·네 표적 변이는 §14와 검증 기록에 연결한다. auth.ts→so_assert_auth_access 및 사용자 요청 principal은 T277-37/AUTH-1에 유지한다.

## 14. T277-36 R67 공급가 저장·결제 시점 조회

### 14.1 입력·보존·제약

지정 입력은 main `06089f3f15c24c6141c4a9de1c85f7f1525fdf39`의 7개 migration이다.
승인 API draft.6 `8047184`의 §11·x-supply-cost-contract와 R38/R39의 최초 소급/비움 의미를 소비했다.
개발 총괄 [R67 승인 원문](../db/evidence/T277-36-r67-approved.md)의 입력은 검토판 `90a37de`/proposal SHA `df7b6c6`다.
새 SQL은 `20261214090000_supply_cost_intervals.sql`이며 기존 7개 바이트·PK/tenant 및 대표 FK·최초판 부분 UNIQUE·UPDATE/DELETE 불변을 보존한다.

| 저장 상태 | amount_krw | 기록/효력·자격 |
| --- | --- | --- |
| 미입력 | 행 0개 | recorded/effective 모두 없음. 최초 NULL clear는 행을 만들지 않음 |
| value | 비NULL·0 이상 | 최초 실제 수치(0원 포함)만 initial_backfill=true·effective_from=NULL. 이후는 서버 T에 recorded=effective |
| cleared | NULL | 과거 수치가 있는 옵션의 후속판만. initial_backfill=false·recorded=effective=T |

value_state 분기 CHECK는 IS NULL/IS NOT NULL을 명시한다. 기존 행은 상수 DEFAULT로 value가 되며 행별 UPDATE나 timestamp/revision 재기록을 하지 않는다.
cost_contract_revision은 기존 행 NULL, 새 행은 guard가 SUPPLY-COST-1로 고정한다. legacy 기록/효력 시각 차이를 보존하고 신규 판에만 안전 정수 범위·유한 시각·후속 recorded=effective를 강제한다.
비유한 시각·최초판 부재/모호한 첫 경계는 migration이 55000으로 전체 중단한다. 불명 사실의 보정/최초판 합성은 하지 않는다.
과거 API 안전 정수 범위 밖 bigint는 자르지 않으며 소비 전환 전 별도 대조·차단한다.

### 14.2 쓰기·CAS·시각·역할

`so_write_option_cost(option,expected,amount)`만 app 공급가 INSERT를 수행한다. app 직접 INSERT는 회수한다.
함수는 trusted app.seller_id로 옵션을 좁히고 해당 seller.owner_user_id를 승인 대표로 기록한다.
**G11 so_auth_lock_user 호출·app.user_id owner 주입은 하지 않는다(R67).** 현재 owner 세션/user/CSRF·필수판·종료 검사는 BE AUTH-1의 책임이다.

1. 기존 receipt는 현재 권한 확인 뒤 BE가 검사한다. 동일 지문 재생에는 함수를 다시 호출하지 않는다.
2. 함수는 G09의 상품50→옵션60→연결 판매70 영향 집합을 순위·UUID 순으로 선잠금하고 다시 계산한다. 집합이 변하면 명명된40001·효과0으로 중단한다.
3. 잠금 뒤 **옵션 mutation_revision**을 expected와 대조한다. 형식/범위23514, 현재 판 불일치40001(DETAIL=현재 판). 상태 version/이력 ID/행 수/ETag를 CAS로 쓰지 않는다.
4. 동일 숫자(0원 포함)·미입력/이미 비움의 NULL은 정상 무변경이다. 판·recorded/effective·이력·TRN-PRD-11 사건을 유지한다. 무변경도 CAS 뒤 판정하며 새 키 receipt는 BE가 남긴다.
5. 실제 변경은 모든 잠금 뒤 clock_timestamp()를 얻고 기존 모든 recorded/effective보다 큰 경계만 추가한다. 동률/역행은 별도 메시지의40001로 효과 없이 중단한다. +1µs 합성·과거 경계 덮기는 없다.
6. 새 판 INSERT 한 번의 기존 G09 전파가 옵션과 의존 root를 한 번 올린다. 승인 대표·서버 사건 tuple은 owner 소유 transaction-local 임시 문맥으로 결합하며 app의 동명 임시표 위장은42501로 거부한다.

40001의 CAS 불일치·영향 집합 변화·서버 시각 재시도는 메시지로 구분한다. BE는 승인된 전체 transaction을 bounded retry하고, 원 사용자 판 불일치는412로 투영한다. 지속 시각 역행은 writer를 열지 않고 운영 판단으로 넘긴다.
반환은 공급가판 ID(nullable)·당시 옵션 판·changed·상태/금액·원 정밀도의 UTC Z 시각 문자열이다.
신규 SD 함수는 고정 search_path·명시 public 참조·PUBLIC EXECUTE 회수·최소 app EXECUTE를 가진다. private 경계 함수/trigger는 app이 직접 호출할 수 없다.

### 14.3 결제 시점 조회·집계·접수 결과

`so_option_cost_at(option,paid_at)`는 seller/RLS 범위에서 `initial_backfill OR effective_from<=paid_at`, `effective_from DESC NULLS LAST LIMIT 1`을 고른다.
paid_at=NULL은 결과0행·모름이다. 이력 없음도0행, 명시 비움은 ID/시각이 있는 cleared 행, 0원은 value 행이다.
최초판만 음의 무한대부터 첫 후속 경계 전까지이며 이후 구간은 `[T,next_T)`다. cleared를 필터로 제거하거나 최신 숫자로 대체하지 않는다.
모든 비교는 PG µs 정밀도다. 함수의 UTC Z 문자열을 JS Date로 절삭·재직렬화해 서로 다른 경계를 합치지 않는다.

늦게 입력한 첫 수치와 늦게 수집한 과거 결제는 같은 resolver로 최초 소급한다. 기존 order_items.cost_version_id NULL도 resolver로 조회한다.
기존 non-NULL pin과 FK/숫자/시각은 보존하고 최신값으로 일괄 바꾸지 않는다. 전환 전에 결제 구간 적합성까지 검사하며 불일치 자료는 개방을 중단하고 보고한다.
missingCostSaleCount는 행 없음/cleared를 포함하고 유효0원은 제외한다. 비용·차액은 같은 유효 수치 판매 부분집합으로 계산한다. 취소/반품/replacement 제외와 제외 건수 표시를 유지한다.

원 접수 결과에는 당시 옵션 판+공급가판 ID(무기록은NULL)를 보존해야 한다. command_receipts 정제 참조의 실제 BE 확장은 MAP-3 후속이며 최신 SalesOption 조회로 재생을 대체하지 않는다.
같은 키의 원 clear/무기록 결과는 이후 재입력·최신 판이 있어도 원 결과다. owner-api의 If-Match→X-Expected-Revision 지문 전환은 T277-37 소유다.

### 14.4 전환·검증·남은 개방 관문

[전환/runbook](../db/T277-36-supply-cost-handoff.md) 순서로 구 writer drain→8번째 적용→모든 nullable/구간 reader 전환·기존 pin 대조→새 제한 writer 개방한다. dual-write를 하지 않는다.
새 SQL down은55000/roll-forward다. migration 실패는 전체 transaction rollback이고 성공 후 구 writer는 직접 INSERT 권한이 없어 그대로 재개할 수 없다. 비움 발생 후 구 numeric reader 복귀는 금지한다.
timeout 제안값/lock·CHECK scan·writer 차단·backup/restore의 운영 실행은 오너 승인 후 DevOps 소유다.
PR37 후속은 G11-INBOX-GENERATION-CAS, G11-LOCK-OTHER-USER, G11-CLOSURE-USER-IMMUTABLE(NULL 복귀/현재 연결 변경)로 명명하고 각 표적 변이를 격리 PG에서 확인한다.
checksum 배열 형식·기존7개 hash·빈 DB/7→8 upgrade·최초 소급/값0/비움/재입력·경합·same-head CI의 실제 상태는 [검증 기록](../db/T277-36-supply-cost-verification.md)이다.
DB PR이 공급가 HTTP/웹·AUTH-1·실제 카카오·운영·전체 파기 검증을 대신하지 않는다. T277-27/29·전체 파기55000·실제 전체 파기 전 재가입 차단을 유지한다.

## 15. T277-44/R74 시험용 신원 확인 사건

R74는 `756171b` [조사 §1~8](../tech/T277-44-local-identity-db-review.md)의 A안을 승인했다. 물리 revision은 `20261214140000_local_identity.sql` 하나다. 기존9개 SQL/checksum, 일반 OIDC·signup/reconsent receipt·공급가/공개 주문 함수의 본문은 보존한다. 기존 `so_auth_current_connection`에는 아래 local 분기만 추가한다. [PG17 검증/미실행](../db/T277-44-local-identity-verification.md)·[소비/이관 runbook](../db/T277-44-local-identity-handoff.md)을 함께 인수한다.

| 객체 | 추가 저장 계약 |
| --- | --- |
| users/연결 namespace | provider는 정확히 `local-test:auth-1`, subject는 `local-test:auth-1:<users.id 정규 UUID>`다. 예약 접두의 대소문자·공백·밑줄/구분자 생략 등 비정규 변형도 예약으로 판정해 정규형 외에는 거부한다. subject 불변·UNIQUE를 유지하며 같은 user의 subject/provider 시험용 여부가 양방향 일치해야 한다. 실제 카카오 sub를 시험용으로 재표현하지 않는다. |
| `local_identity_verifications` | id PK·user FK·고정 provider/subject snapshot·현재 connection/generation 복합 FK·DB verified_at=consumed_at·현재 xid8·고정 LOCAL-TEST-1·단일 result_session. 같은 user/result 복합 지연 FK와 결과 세션의 역참조를 요구하고 UPDATE/DELETE 불변이다. 독립 pending proof·새 TTL/보존 기간은 없다. |
| seller_sessions | nullable UNIQUE `local_identity_verification_id`, 같은 user의 사건 복합 지연 FK. 기존 세 원인과 새 원인 네 개 중 정확히 하나다. 새로운 source는 같은 xid/user/현재 연결/정확한 결과 UUID 및 issued_at=verified_at에 결합하며 source 이동은 금지한다. 회수/교체 조기 반환 전 독립 BEFORE guard가 이 검사를 보장한다. |
| 공통 가입/재동의 | local 첫 신원 확인만 새 원인이다. 뒤의 signup/reconsent receipt·동의 사건·seller/owner·교체·제한 재생은 기존 경로이며 결과 owner는 기존 receipt 원인만 갖는다. signup/reconsent15분·owner12시간·현재판 agree·종료/불명·연결/generation·fresh 시각을 유지한다. |
| OIDC 분리 | 예약 app의 OIDC 생성과 local verified_user로의 전환/완료를 추가 guard가 거부한다. 일반 OIDC 거래·CAS/TTL·완료 결과의 기존 코드와 검증은 그대로다. |
| `auth_local_test_gate` | owner 관리 singleton의 DB 이름/OID·등록 시각/신원·고정 revision. migration에는 행0, auth/app/PUBLIC/다른 runtime에는 DML/등록 권한0이다. 이름 `^sellerorder_verify[a-z_]*$`와 실제 DB 이름/OID가 같은 별도 로컬 owner 등록만 허용한다. 조회 부재/실패·잘못된 복사·이름/OID 불일치는42501이다. |

두 새 표는 owner 소유·ENABLE/FORCE RLS다. auth는 자기 user의 확인 사건 SELECT와 입력 열 INSERT만 갖고 DB 생성 시각/xid/revision 쓰기·UPDATE/DELETE·gate 권한은 없다. 고정 search_path와 public 명시 테이블을 사용해 임시표 위장을 거부하고 PUBLIC EXECUTE를 열지 않는다. 런타임 LOGIN은 NOINHERIT/비owner이며 transaction마다 최소 역할을 명시한다.

local user/연결 생성과 local 현재 연결 확인에서만 gate를 검사한다. local gate 공유 잠금은 user→연결 뒤에 추가되며 세션→fence의 기존 상대 순서를 바꾸지 않는다. 해제는 gate만 배타 잠그고 다른 자원을 잠그지 않는다. 해제 commit 뒤 local 세션/receipt 사용과 새 발급은 차단되지만 실제 카카오 분기는 gate 없이 동일하게 동작한다. DB gate는 앱 loopback·production/cloud404·Origin/CSRF·외부 진위 검증을 대체하지 않는다.

운영 허용 행은 만들지 않는다. 운영 기동 전 gate0·예약 local user0·연결0·확인 사건0·runtime 등록/owner 권한0을 검사한다. R80에 따라 **운영 이름 미정, 배제 규칙은 T277-53**이다. 운영·임시 staging·복구에서 `^sellerorder_verify[a-z_]*$` 사용을 배제하는 규칙은 INFRA가 원본이고 CI_PLAN은 실행 위치만 참조한다. DevOps가 적용 전에 실제 이름·실제 연결 대상을 대조하며 T277-55가 실행 문서 후속을 맡는다. R74②는 이 배제 계약으로 충족하도록 조정됐고 T277-44는 T277-53 병합을 기다리지 않는다. 실제 이름을 지어내거나 실제 환경 비중복 대조를 실행했다고 하지 않는다. 선행 T277-37은 R78/[PR45](https://github.com/tom783/sellerOrder/pull/45)의70e8801 병합으로 해소됐다.

새 표는 빈 상태·기존 source 열은NULL 확장이다. 예약 namespace 오염은 전역 preflight55000/새 DDL·history 전체 rollback이며 보정/backfill하지 않는다. 확인 사건은 기존 user 인증/동의/세션 근거의 보존·계정 종료/전체 파기 관문(§9·13.5)을 따르고 TTL 삭제나 독립 cleanup 기간/권한을 추가하지 않는다. 전체 계정 파기55000은 유지한다. 새 down은55000·roll-forward만 허용한다. 실제 PG17 catalog로 schema-security·DDL·Kysely 타입을 생성한다.

## 16. 공급처 양식판·품목명·생성/freeze 저장(T277-46/R79·R87)

### 16.1 입력과 불변 단위

[구현 입력](../db/evidence/T277-46-implementation-inputs.json)은 main91f236a의 SQL10개와 기획 PR49 최종 head8af5477/병합78619ca의 날짜 의미를 고정한다. R79는 c1051c0 §2~6, R87은 dce4f4a의 닫힌 서식 codec 판1과 실제 PG17/변이 검증을 소비한다. 두 초안의 당시 미구현/미병합 문구는 역사 입력이다. 후속 R97·R100과 [PR68 정책 입력](../db/evidence/T277-46-r100-inputs.json)의 head5e526fc를 소비한다. 정책 답은 확정됐고 입력 고정 시 PR68은 OPEN·미병합이다. 이번 절이 현재 계약이며 종전55000 경계는 아래 새 정책으로 대체됐다.

| 모델 | 실제 저장·제약 |
| --- | --- |
| `supplier_template_versions` | seller/supplier/id·공급처별 양수 revision UNIQUE, 직전판 FK, rule_format_version=codec 판1, layout_spec/column_specs의 닫힌 CHECK, 대표 복합 FK·DB 시각/xid. 완성행 INSERT 뒤 UPDATE/DELETE 불가. 지연 완료 검사가 현재 참조의 판 계보에 없는 단독 INSERT를 거부 |
| `suppliers.current_template_version_id` | `(seller,id,current)→versions(seller,supplier,id)` 복합 FK. 같은 저장 xid에서 직전 현재판을 잇는 새 판만 지목. NULL 제거·과거판 재지정·다른 공급처 판 거부. 기존 template_asset_id/과거 자료는 그대로 보존 |
| `sale_option_supplier_items` | seller+option+supplier UNIQUE·각 FK, 공백 아닌 text 품목명·확인 대표·시각. `skus.supplier_item_code`와 독립. 공급처는 같은 판매자의 어느 공급처든 된다. 지금 상품의 공급처가 아니어도 저장하고(대체 공급처, R321), 상품의 공급처를 바꿔도 옛 짝의 이름은 남아, 이미 보냈거나 파일을 받아 옮기지 않은 주문(§27.6.1)과 그 공급처를 다시 고를 때 쓴다. 한 공급처의 이름을 다른 공급처에 쓰지 않음 |
| `batch_template_snapshots` | seller/batch/supplier·생성 기준 batch_revision·선택 version/revision/rule format의 복합 FK·차수 KST batch_date·DB 시각/xid. 판 NULL 묶음은 새 양식 없음의 기본 열 경로다. 예전 파일 자산만 있어도 기본 열 생성이 가능하며 자산을 판으로 추정하거나 출력으로 재사용하지 않음. 원 양식 JSON을 새로 복제하지 않고 불변판을 참조 |
| `batch_template_line_snapshots` | 같은 seller/batch/snapshot/po_line/order_item FK, 당시 옵션/판·공급처 품목명 text·주문/낱개 수량 text. 같은 생성 xid의 원 사실만 INSERT. 이후 UPDATE/DELETE·늦은 자식 추가 거부. 수취인/배송 메모 사본 없음 |
| `po_exclusion_template_columns` | 같은 seller/batch/supplier의 **불변 양식판과 column_position 직접 참조**, exclusion·exception FK. 생성 snapshot을 선행으로 요구하지 않아 필수 품목명이 없어도 먼저 제외 가능. required이며 blank/delivery_memo가 아닌 칸만. 제외 최초 xid와 같은 transaction에서 저장하고 칸 근거·해당 item 예외/target 누락 commit 거부 |

`layout_spec`은 정적 행 높이, `column_specs`는 원 위치·머리글·숨김·폭·header/body 서식·BR-019의 우리 값10종/constant/blank·필수·문자 고정값·날짜 표시다. 모든 깊이의 추가 key/타입/enum·자유 수식/스크립트·원 XML/payload를 거부한다. 머리글·binding 중복은 허용하고 열 위치는 연속이다. `delivery_memo`는 필수 표시가 가능하지만 미입력 제외 근거가 될 수 없다. 원본 업로드/다른 시트/자료 줄은 저장 입력이 아니다. 원본 파서와 실제 xlsx 재현 검증은 T277-47 인수다.

### 16.2 제한 쓰기·판과 잠금

app은 새 양식판/품목명/생성 snapshot의 직접 DML 권한이 없고 tenant RLS SELECT만 갖는다. 세 primitive는 고정 search_path의 owner 정의자로 실행하며 현재 seller 범위를 먼저 검사한다. 다른 역할/PUBLIC에는 실행·고정값 SELECT를 부여하지 않는다. 양식 저장/품목명 저장은 현재 대표 FK와 G11 `so_auth_current_connection`으로 user/연결/종료/local gate를 검사·잠근다. 세션·현재 필수 동의판/Origin/CSRF는 기존 공통 BE 인증 transaction의 책임이며 별도 owner 세션을 합성하지 않는다.

| primitive | 의미 |
| --- | --- |
| `so_publish_supplier_template(supplier,expected,layout,columns,format=1)→uuid` | supplier root를 잠근 뒤 expected mutation_revision CAS, 새 불변판+현재 참조 원자 저장. 실제 supplier root 정확히1 증가. 저장 실패/충돌 전체 rollback. 편집 후보/취소는 호출하지 않음 |
| `so_set_supplier_item_name(option,supplier,expected,name?)` | supplier→product→option root 정렬 잠금·소속 다시 읽기·option CAS. 공급처가 다른 판매자의 것이면 42501이고, 지금 상품의 공급처인지는 보지 않음. NULL은 해당 관계 삭제, 같은 문자값은 무변경. 실제 변경은 기존 option→product/listing root 전파 |
| `so_create_batch_template_snapshot(batch,expected)→uuid` | supplier/product/option/item/batch의 정렬 root 집합 잠금 후 집합·batch CAS 재확인. 생성 때의 현재 양식판과 비수취인 행 사실을 고정. 끝난 줄(`ended_at`)과 제외된 줄은 출력 snapshot에 넣지 않음. 생성 자체는 batch 판을 올리지 않음 |
| `so_template_date_text(date,format)→text` | 승인된 날짜 네 형식만 고정 분기로 반환. 사용자 format을 SQL formatter로 실행하지 않음 |

전제 불일치는40001, 잘못된 codec/소속/불변식은23514/FK23503/중복23505, 권한은42501이다. 업무 상태 version·저장판 revision·규칙 형식판·root mutation_revision은 별개다. DB bigint/numeric codec의 문자열과 안전 정수 범위를 유지한다. 주문 수량은 내 판매 옵션 수량(주문 수량 × 연결 배수, §16.5)이고 단일 구성의 낱개 수량은 내 판매 옵션 수량×units다. 둘 다 text로 고정한다. 구성2개 이상에서 낱개 수량은 임의 합산하지 않고 선택 칸이면 NULL로 고정하며 writer가 문자 빈칸으로 출력한다. 필수 칸이면 BE가 해당 주문만 `양식 필수 칸 비어 있음`으로 제외하고 칸/예외/target을 원자 저장한 뒤 나머지 정상 행을 생성한다. 구성0개는 칸 필수 여부와 무관하게 저장 사유 `매칭 필요`(공개 `MAPPING_INCOMPLETE`, §16.3.1)로 제외하고 매칭 필요로 돌리며 빈칸으로 전송하지 않는다(R100). 단일 구성은 내 판매 옵션 수량×units다. 미제외 행이 남아 있으면 DB는23514로 잘못된 writer를 거부하며, 이는 차수 전체의 업무409나55000 분기가 아니다. 제외·매칭 전이는 기존 BE transaction이 소유한다.

**줄의 공급처(T277-205).** 어느 공급처에 보낼지는 그 주문의 이행이 정한다. `so_create_batch_template_snapshot`은 줄의 `po_lines.supplier_id`와 이행의 `fulfillment_runs.supplier_id`를 차수의 공급처와 견주고, 하나라도 다르면 23514("생성 행의 이행 공급처 불일치")로 차수 전체를 거부한다. 상품과 옵션의 공급처는 다음 주문의 기본값이라 견주지 않는다. 그래서 대체 공급처로 정한 주문(TRN-ORD-18)과, 상품의 공급처를 바꿨지만 이미 보냈거나 파일을 받아 옮기지 않은 주문(§27.6.1)이 저장된다.

**구성 SKU의 공급처(BR-008).** 한 옵션의 구성 SKU 공급처가 **서로** 갈렸을 때만 23514다("구성 SKU의 다른 공급처로 분할 발주 불가"). `skus.supplier_id`가 NULL인 SKU는 견주지 않는다. SKU의 공급처가 서로 같으면 차수의 공급처와 달라도 저장한다. 주문 하나의 대체 공급처나, 공급처를 바꿀 때 옮기지 않은 주문(§27.6.1)은 상품 전체의 SKU를 바꿀 일이 아니기 때문이다. 발주 준비의 "공급처 빠짐"(§22.6)도 같은 기준이다.

| 구성 SKU의 공급처 | 차수의 공급처가 새 곳일 때 |
| --- | --- |
| 하나, 옛 공급처 | 저장 |
| 여럿, 모두 옛 공급처 | 저장 |
| 옛 공급처와 NULL | 저장 |
| NULL과, 차수·상품과 다른 한 곳 | 저장(서로 다른 값이 하나뿐이라 갈리지 않음) |
| 옛 공급처와 새 공급처, 또는 서로 다른 두 곳 | 23514 |

**상품의 공급처를 바꿀 때 SKU의 공급처(R331).** 상품이나 옵션의 공급처를 바꾸는 서버(T277-203)가 **같은 transaction에서** 아래 문장으로 함께 바꾼다. DB는 저절로 바꾸지 않는다. `:options`는 실제로 공급처가 바뀐 옵션, `:old`와 `:new`는 바꾸기 전과 뒤의 공급처다. 상품과 옵션을 먼저 바꾼 다음 실행한다. 대체 공급처를 정하는 것(TRN-ORD-18)으로는 SKU를 바꾸지 않는다.

<!-- sql:sku-supplier-change -->
```sql
WITH RECURSIVE linked AS (
  -- 옛 공급처의 SKU를 함께 쓰는 옵션을 끝까지 잇는다. 보관한 옵션도 든다
  SELECT x.option_id AS start_id, x.option_id FROM unnest(:options::uuid[]) x(option_id)
  UNION
  SELECT l.start_id, other.sale_option_id
  FROM linked l
  JOIN option_components mine ON mine.seller_id = :seller AND mine.sale_option_id = l.option_id
  JOIN skus k ON k.seller_id = mine.seller_id AND k.id = mine.sku_id AND k.supplier_id = :old
  JOIN option_components other ON other.seller_id = k.seller_id AND other.sku_id = k.id
), staying AS (
  -- 묶음에 새 공급처가 아닌 옵션이 하나라도 있으면 그 묶음의 SKU는 모두 그대로 둔다
  SELECT DISTINCT l.start_id
  FROM linked l
  JOIN sale_options o ON o.seller_id = :seller AND o.id = l.option_id
  JOIN products p ON p.seller_id = o.seller_id AND p.id = o.product_id
  WHERE coalesce(o.supplier_override_id, p.default_supplier_id) IS DISTINCT FROM :new::uuid
)
UPDATE skus k SET supplier_id = :new, updated_at = clock_timestamp()
WHERE k.seller_id = :seller AND k.supplier_id = :old
  AND EXISTS (SELECT 1 FROM option_components c JOIN linked l ON l.option_id = c.sale_option_id
              WHERE c.seller_id = :seller AND c.sku_id = k.id
                AND NOT EXISTS (SELECT 1 FROM staying s WHERE s.start_id = l.start_id))
RETURNING k.id
```

- 한 SKU만 보고 바꾸면 안 된다. 세트의 한 SKU를 다른 상품이 함께 쓰면 나머지만 바뀌어 멀쩡한 세트가 갈린다. 그래서 묶음 전체를 바꾸거나 전체를 그대로 둔다. 그대로 두어도 SKU끼리는 같으므로 발주가 막히지 않는다.
- 새 공급처도 옛 공급처도 아닌 SKU와 NULL인 SKU는 건드리지 않는다. 원래 갈려 있던 세트는 갈린 채 남고 판매자가 고친다.
- SKU를 바꾸면 그 SKU를 쓰는 모든 옵션과 상품의 판이 오른다. 서버는 묶음에 든 옵션과 상품을 `so_lock_mutation_roots`의 정렬 순서로 먼저 잠근 뒤 묶음을 다시 읽는다.

**제외는 줄마다다(T277-205).** `po_exclusions.line_id`가 그 제외로 빠진 `po_lines` 행이다. 유일 조건은 `(차수, 상품주문, 줄)`이다. 다른 공급처로 옮겼다가 같은 차수로 돌아온 주문은 새 줄이므로, 떠나기 전 줄의 제외가 새 줄을 빼지 않고 새 줄을 다시 제외할 수도 있다.

- 서버가 `line_id`를 비우면 DB가 상품주문을 잠그고 그 차수의 끝나지 않은 줄로 채운다. 끝난 줄만 있으면 가장 늦게 끝난 줄이다(줄을 먼저 끝내고 제외를 적는 TRN-ORD-35의 순서). 줄이 하나도 없으면 23514다. 그래서 줄을 먼저 넣는다.
- 적은 뒤에는 바꿀 수 없다(23514).
- 옛 행은 migration이 마지막으로 제외를 적은 때 있던 마지막 줄로 채웠다. 앞 판은 다시 빼면 같은 행의 `checked_at`만 새로 적었으므로 그때는 `created_at`과 `checked_at` 가운데 늦은 쪽이다. `updated_at`은 되살리기만 해도 바뀌어 쓰지 않는다. 줄이 없던 행은 NULL이고 아무 줄도 빼지 않는다.
- 남은 발주 줄(§23.1)을 읽는 식은 모두 `x.order_item_id = l.order_item_id AND x.line_id = l.id`로 견준다. 양식 저장과 그 완료 검사, 파일 판(`so_handoff_open_items`), 확인완료의 셈(`so_batch_answer_counts`), 자체 출고 목록(`so_self_line_kept`), 홈의 보낼 발주 검사(`so_read_snapshot_guard`)를 같은 migration에서 바꿨다. `so_batch_facts`, `so_template_binding_guard`, `so_freeze_guard`는 제외 기록을 직접 읽지 않아 그대로다.

**품목명을 적으면 다른 발주서에 생기는 일.** 이름은 옵션의 판에 든다. 대체 공급처의 이름을 적어도 그 옵션의 `mutation_revision`이 오르고, 같은 옵션이 든 **아직 파일을 연결하지 않은** 양식 snapshot은 미리보기 연결(`batch_preview_assets`)에서 40001이 된다. 다른 공급처의 발주서도 같다. 서버는 그 차수의 양식을 다시 저장해 연결하면 된다. 확정은 차수의 판만 보므로 막히지 않고, 이미 저장한 snapshot과 연결한 파일의 내용은 바뀌지 않는다.

**줄을 끝내거나 옮기는 순서.** 방법은 §24.11 "주문을 다른 차수로 옮기는 방법은 하나다"의 여섯 단계 하나다. 줄만 끝낼 때도 그 1번대로 먼저 잠근다. 줄부터 고치면 양식 저장과 교착해 한쪽이 40P01로 끊긴다(T277-205 앞의 판도 같다). 양식 저장이 뒤면 차수의 판이 달라 40001이고 다시 저장한다.

### 16.3 생성 파일·freeze·Job과 제외

양식판은 **파일 생성 시각**에 선택한다. 출력 날짜는 그 시각의 now()가 아니라 `purchase_orders.scheduled_at`의 Asia/Seoul 날짜다. DB가 batch_date를 발급하며 시각은 출력하지 않는다. date_display는 정확히 `yyyy-MM-dd`, `yyyy.MM.dd`, `yyyyMMdd`, `yyyy/MM/dd`이고 날짜 binding에서 필수·다른 binding에서는NULL이다. 업로드 칸과 일치하는 형식/기본 yyyy-MM-dd는 후보이며 판매자가 저장해야 적용한다. 전화·우편번호·수량·날짜·`=`로 시작하는 글도 모두 문자 셀로 쓰는 것은 writer 인수다.

`batch_preview_assets.template_snapshot_id`는 같은 batch/생성 판을 참조하고 snapshot당 파일 한 개다. 생성 전제의 batch/option 판이 바뀌면 새 파일 연결을40001로 거부한다. 이미 만든 파일과 snapshot은 현재 양식/품목명을 바꿔도 유지한다. freeze의 `purchase_orders.template_snapshot_id`는 실제 선택한 생성판이며 기존 template_revision과도 일치해야 한다. freeze 뒤 선택 FK 변경은 거부한다. 양식 없이 freeze한 차수가 뒤에 등록한 양식 때문에 막히는 지금 guard는 §23.9대로 고친다(계약만). 판매자에게 내려준 직접 전달 파일은 `batch_preview_assets`가 아니라 §23.2의 파일 판에 둔다. 전량 제외 snapshot은 파일 연결·freeze를23514로 거부하고 BE가 TRN-PO-15로 취소한다.

`job_input_snapshots.template_snapshot_id`는 동결 차수와 같아야 하고 `template_file_id`는 그 snapshot에 연결된 실제 file_assets ID다. 기존 파일ID를 양식판 UUID로 바꾸지 않는다. 기존 batch/freeze/template_revision 검사를 유지하며 시각은 INSERT SELECT 등으로 DB 마이크로초까지 보존한다. JS Date 왕복으로 frozen_at을 절삭해 재조립하지 않는다. Job 재시도/재인수는 원 snapshot을 유지한다.

새 제외 reason은 `양식 필수 칸 비어 있음`, 예외 kind는 `template_required_missing`·cause_domain=order_item·같은 item target이다. 다른 reason은 §16.3.1의 표를 따르고, 기존 다른 kind는 닫힌 enum으로 바꾸지 않는다. `po_exclusions.template_transaction_id`를 DB가 발급하고 같은 transaction의 칸 근거·예외/target을 지연 검사한다. 누락 값 자체는 저장하지 않는다. 필수 누락 강제 포함·최초 사실 변경·늦은 근거 추가는 거부한다. 예외의 공급처(`exceptions.supplier_id`)와 칸 근거의 공급처가 다르면 23514다(§22.4). 일부 제외 뒤 정상 행은 새 snapshot에 포함하고 전부 제외면 파일/전송을 만들지 않는다. 수취인 공백·배송 메모 부재 구분/기한·알림·전이 실행은 BE가 검증한다. 묶음 필수 칸의 표시 문구는 PR68 COPY.md의 `묶음 상품 제외 사유`를 소비하며 DB reason/kind는 기존 필수 누락과 동일하다. 구성0개는 묶음 필수 누락 reason/exception으로 바꾸지 않고 저장 사유 `매칭 필요`(공개 `MAPPING_INCOMPLETE`)로 제외한다.

freeze writer도 기존 순서대로 supplier 등 전제 root를 먼저 잠그고 다시 읽은 뒤 batch를 갱신한다. 단순 BEFORE trigger의 SELECT만으로 서비스 전체 잠금 순서를 보장했다고 하지 않는다. 실제 제한 연결 경합은 DB 시험으로 재현하고 HTTP/파일 I/O transaction 인수는 T277-47이 소유한다.

### 16.3.1 제외의 저장 사유와 공개 까닭(T277-352)

`po_exclusions.reason`에 서버가 적는 값은 아래 열세 개뿐이다. **표에 없는 값은 적지 않는다.** 새 까닭이 필요하면 값을 쓰는 서버보다 먼저 이 표에 줄을 더한다. 글자는 띄어쓰기까지 같아야 한다.

공개 까닭은 API.md §15의 닫힌 enum이다. 표의 **서버가 지금 내는 값**이 `null`이면 "이 차수에서 빠졌지만 공개 까닭을 아직 내지 않음"이고 포함이 아니다. **읽는 쪽이 검증된 뒤에 낼 값** 다섯은 T277-357(PR #422)이 API.md §15와 openapi enum에 더했다. enum에 들어갔어도 읽는 쪽이 새 값을 처리하는지 검증을 마칠 때까지 서버는 이 다섯 저장값을 `included=false`, `exclusionReason=null`, `templateMissingColumns=[]`로 낸다. "—"는 바뀌지 않는다는 뜻이다. "적는 때"는 확정 전에 차수에서 뺄 때다. 확정한 뒤와 보내기를 시작한 뒤에 제외를 적을지 줄을 끝낼지는 §31.8의 표를 따른다.

| 저장값 | 공개 `exclusionReason`: 서버가 지금 내는 값 | 읽는 쪽이 검증된 뒤에 낼 값(T277-357) | 적는 때와 적는 쪽 | 판매자가 되살림 | 근거 |
| --- | --- | --- | --- | --- | --- |
| `재조회 실패` | `null` | `RECHECK_FAILED` | 보내기 직전에 판매처를 다시 읽지 못함. 보내는 서버(T277-215) | **됨.** 발송 기한이 오늘인 주문의 "확인 없이 보내기"만. `override_by`·`override_at`을 적는다 | SERVICE_SPEC BR-005·DEC-015, DB-INVARIANT-04, §30.5, API.md의 `decidePreflightFailure` |
| `클레임 보류` | `CLAIM_OPEN` | — | 열린 클레임으로 TRN-ORD-05를 적으며 뺌. "클레임 확인 필요"로 멈춘 교환 재발송도 같다(그 교환은 열려 있다, §32.3). 클레임을 읽는 서버(T277-218), 보내는 서버(T277-215) | 안 됨. 클레임이 끝나면 다음 차수의 새 줄 | SERVICE_SPEC BR-004, TRN-ORD-05 |
| `ORDER_CANCELED` | `ORDER_CANCELED` | — | 판매처의 취소 완료를 확인해 **처음** 뺌(TRN-CAN-01). 다른 까닭으로 먼저 빠진 줄에는 적지 않는다(아래 "취소로 끝난 줄"). T277-218, T277-215 | 안 됨 | SERVICE_SPEC BR-004·SCR-06의 "판매처 취소", TRN-CAN-01, API.md §15 |
| `매칭 필요` | `MAPPING_INCOMPLETE` | — | 판매자가 상품 연결을 해제함(TRN-ORD-35, T277-203). 구성 SKU가 0개임(§16.2, 발주 양식을 만드는 서버) | 안 됨. 다시 연결하면 다음 차수의 새 줄 | SERVICE_SPEC BR-007·TRN-MAP-07·SCN-ORD-18, §17.4, §27.6.1, API.md §15 |
| `quantity_unknown` | `QUANTITY_UNKNOWN` | — | 연결 배수를 읽지 못함. DB 함수 `so_exclude_unknown_order_quantities`가 적고 서버는 직접 적지 않는다 | 안 됨. 다시 연결하면 다음 차수의 새 줄 | SCN-MAP-11, §16.5.1, API.md §26 |
| `양식 필수 칸 비어 있음` | `TEMPLATE_REQUIRED_EMPTY`. 칸 근거가 0개면 `null` | — | 양식의 필수 칸에 넣을 값이 없음. 발주 양식을 만드는 서버. 대체 공급처의 품목명이 빈 것도 같다(T277-211) | 안 됨. DB가 23514로 거부한다 | SERVICE_SPEC BR-019, §16.3, §23.1, API.md §14·§15 |
| `발송 확인` | `SHIP_CHECK_REQUIRED` | — | 이미 보냈는지 판매자에게 물어야 함. 저장은 T277-376, 적는 것은 그 뒤의 수집·보내기 서버(T277-243·215) | 안 됨. "아직 안 보냈어요"면 다음 차수의 새 줄(TRN-ORD-68) | SERVICE_SPEC BEH-ORDER "발송 확인", TRN-ORD-66~70, API.md §15·§24 |
| `받는 사람 없음` | `RECIPIENT_UNAVAILABLE` | — | 받는 사람 정보를 가져오지 못했거나 가져오는 중. 판매처가 답했는데 이름이나 주소가 빈 것은 `양식 필수 칸 비어 있음`이다. 저장은 T277-376 | 안 됨. 가져오면 다음 차수의 새 줄 | SERVICE_SPEC BEH-ORDER의 "받는 사람 정보가 없으면", API.md §15·§24 |
| `판매처에서 이미 발송됨` | `null` | `MARKETPLACE_SHIPPED` | 판매처에서 이미 발송된 것을 확인해 끝냄(TRN-ORD-51). 저장은 §36, 적는 것은 T277-243·215 | 안 됨. 이행이 끝난다 | SERVICE_SPEC BR-005, TRN-ORD-51, TRN-PO-15 |
| `거래처 상품 연결 끊김` | `null` | `SUPPLY_CONNECTION_REMOVED` | 공급 상품 연결이 해제됨(TRN-SUPPLY-10~13). 저장은 T277-155, 적는 것은 차수를 만들고 보내는 서버 | 안 됨. 새로 연결하거나 공급처를 바꾼 뒤 다음 차수 | SERVICE_SPEC BR-021·SCR-01의 까닭 순서, P3_PLAN 4-13 |
| `거래처 상품 바뀜` | `null` | `SUPPLY_PRODUCT_CHANGED` | 공급 상품이 재확인필요가 됨(TRN-SUPPLY-08). 위와 같음 | 안 됨. "맞아요"(TRN-SUPPLY-09) 뒤 다음 차수 | 위와 같음 |
| `거래처 품절` | `null` | `SUPPLY_OUT_OF_STOCK` | 공유한 재고 상태가 품절임(TRN-SUPPLY-21). 위와 같음 | 안 됨. 품절이 풀리면(TRN-SUPPLY-22) 다음 차수 | 위와 같음 |
| `교환 중복 의심` | `EXCHANGE_DUPLICATE_SUSPECTED` | — | **지금 적는 서버도 맡은 작업도 없다.** 기획은 이것을 빠진 까닭으로 두지 않는다. 공개 값과 시험 자료가 남아 있어 짝만 정한다 | 안 됨 | SERVICE_SPEC BR-008·SCR-01 "세지 않는 것", API.md §15·§21 |

"안 됨"은 업무 규칙이다. DB가 까닭만 보고 되살리기를 거부하는 것은 `양식 필수 칸 비어 있음` 하나이고, 나머지는 서버가 `override_by`를 적지 않아야 한다. 확정할 때 배수 없이 빠진 줄은 까닭과 관계없이 거부한다(§16.5).

**이름을 고른 기준.** 이 표를 정할 때 main의 서버가 이미 읽던 글자를 그대로 썼다. 그때 읽는 곳이 없던 여섯 값은 SERVICE_SPEC SCR-01의 까닭 이름을 따르고, `받는 사람 없음`만 짧게 줄였다.

- 판매처 취소만 영어 코드인 것은 차수를 세는 서버가 이미 이 글자를 읽어 줄을 셈에서 빼기 때문이다(`read-batch-lines.ts`). 할 일 "취소 확인"(§31.6)은 다른 일이므로 제외 사유의 이름으로 쓰지 않는다.
- `CLAIM_OPEN`, `MAPPING_INCOMPLETE`, `EXCHANGE_DUPLICATE_SUSPECTED`, `TEMPLATE_REQUIRED_EMPTY`, `QUANTITY_UNKNOWN`, `SHIP_CHECK_REQUIRED`, `RECIPIENT_UNAVAILABLE`, `PREFLIGHT_FAILED`와 표의 "읽는 쪽이 검증된 뒤에 낼 값" 다섯은 공개 값이다. 저장값으로 적지 않는다. 홈은 앞의 세 까닭이 풀렸는지를 한국어 글자로 알기 때문에 영어로 적으면 풀려서 다음 발주를 기다리는 주문 하나 때문에 빠진 주문 전체를 확인하지 못한 것으로 낼 수 있다(`home-excluded-orders.ts`).
- `재조회 실패`를 `PREFLIGHT_FAILED`로 내지 않는다. 그 값의 설명은 "사전 조건 실패"이고, 공급처가 다르거나 양식이 없는 것까지 뜻해 판매자에게 판매처를 다시 읽지 못했다고 말해 주지 못한다.

**한 줄에 제외는 하나다(R506).** `po_exclusions_line_once`가 판매자·차수·상품주문·줄마다 한 행만 받는다.

- 유효한 제외가 이미 있으면 덮어쓰지 않는다. 먼저 빠진 까닭이 남는다.
- 판매자가 되살린 줄을 다시 뺄 때만 같은 행을 새 까닭으로 바꾸고 `override_by`·`override_at`을 비운다.
- 한꺼번에 까닭이 여럿이면 API.md §21의 까닭 순서에서 앞선 것을 적는다.

배수 미상을 적는 `so_exclude_unknown_order_quantities`는 이 규칙과 맞는다. `so_self_line_kept`가 참인 줄, 곧 유효한 제외가 없는 줄에만 적으므로 `ON CONFLICT`에는 되살린 줄만 걸리고, 그때 까닭을 바꾸고 두 열을 비운다. 순서가 앞선 까닭도 있는 줄이면 서버가 그 까닭을 이 함수보다 먼저 적어야 한다. 되살린 줄의 옛 까닭은 `양식 필수 칸 비어 있음`일 수 없다. 그 까닭에 `override_by`를 채우는 INSERT와 UPDATE를 모두 23514로 거부한다.

**예외: 되살린 줄은 아직 `양식 필수 칸 비어 있음`으로 다시 뺄 수 없다.** "확인 없이 보내기"로 되살린 주문의 필수 칸이 빈 것을 양식을 만들 때 알면 생긴다. DB가 두 길을 모두 거부한다. 같은 행의 UPDATE는 `so_template_exclusion_identity`가 23514로, 새 행의 INSERT는 `po_exclusions_line_once`가 23505로 거부한다. T277-359가 되살린 줄에 한해 연 뒤에 쓰며, 되살리기를 여는 서버(T277-215)보다 먼저여야 한다.

되살린 행의 `override_by`·`override_at`을 비우면 누가 언제 되살렸는지가 이 표에서 사라진다. 다른 곳에 그 기록이 남는지는 확인하지 않았고 T277-359가 확인한다.

**취소로 끝난 줄(R506).** 저장 사유는 그 줄이 처음 빠진 까닭이고, 나중에 취소가 끝나도 바꾸지 않는다. `ORDER_CANCELED`는 취소 완료 때문에 처음 빠질 때만 적는다. 뒤에 바꿔 적는 방법은 쓸 수 없다. 칸 근거가 있는 `양식 필수 칸 비어 있음`은 `so_template_exclusion_identity`가, 확정한 자체 출고 차수의 제외는 `so_self_list_guard`가 변경을 23514로 거부한다.

대신 읽는 쪽이 전달 전에 취소로 끝난 줄을 가려 포함 수와 제외 수에서 모두 뺀다. 저장 사유가 `ORDER_CANCELED`이거나, 아래 세 조건에 모두 맞는 줄이다.

1. 제외 기록이 있고 전달 전에 끝난 줄이다.
2. 그 이행의 마지막 줄이다. 다른 차수의 줄까지 본다.
3. 취소 완료 시각이 이 차수의 첫 전달 성공보다 앞이다. 전달된 적이 없으면 취소 완료만 있으면 된다.

| 이행 | 취소 완료 시각 |
| --- | --- |
| 원 이행 | `order_items.cancel_confirmed_at` |
| 교환 재발송 이행 | 위의 값, 또는 `cancel_replacement_run_id`가 그 이행인 클레임의 `claims.replacement_cancel_confirmed_at` |

전달된 뒤에 취소가 끝난 주문과 끝나지 않은 줄은 제외 수에 남는다. 세 조건으로 뺀 줄은 `order_items.cancel_confirmed_at`을 NULL로 바로잡으면(§26.2) 다시 센다. `claims.replacement_cancel_confirmed_at`은 한 번 적으면 DB가 바꾸지 못하게 한다. 서버는 이 조건대로 읽는다(`read-batch-lines.ts`, T277-356).

**홈이 까닭이 풀린 것을 아는 조건(R506).** 홈은 옛 제외 행이 남은 채 다음 발주를 기다리는 주문을 만나면 그 까닭이 풀렸는지 알아야 한다. 모르면 빠진 주문 전체가 모름이다. 저장값을 모두 "이행 상태로 풀린 것을 아는 까닭"(`home-excluded-orders.ts`의 `resolvedByState`)에 넣으면 안 된다. 아직 막힌 주문이 빠진 주문에서 말없이 사라진다.

| 저장값 | 이행 상태만으로 풀린 것을 아나 | 홈의 판정 |
| --- | --- | --- |
| `매칭 필요`, `클레임 보류`, `교환 중복 의심` | 안다 | 지금 서버가 이렇게 읽는다 |
| `quantity_unknown` | 안다. 단, 주문이 `quantity_unit='listing'`이고 `sale_option_id`는 있는데 `mapping_rule_id`가 비었으면 모름으로 둔다. 다른 차수가 준비 중이면 배수를 모르는 채 이행이 `발주대기`로 남는다(§16.5.1) | 지금 서버가 이렇게 읽는다(T277-356) |
| `발송 확인`, `받는 사람 없음`, `거래처 상품 연결 끊김`, `거래처 상품 바뀜`, `거래처 품절` | 모른다. 까닭이 풀리지 않아도 이행이 `발주대기`나 `매칭필요`에 남는다. 거래처 셋이 `발주대기`에 남는 근거는 §27.6의 "실을 수 있는 주문의 조건" 4번이다 | 저장을 여는 서버가 값을 적기 전에, 그 까닭을 내는 판정과 풀렸을 때 옛 행을 무시하는 판정을 함께 넣는다. 그 전까지는 모름이 맞다 |
| `판매처에서 이미 발송됨` | 해당 없음. 이행이 끝나 홈의 기다리는 주문에 걸리지 않는다 | 이 값을 적는 서버가 `marketplace_shipped` 판정을 함께 넣는다. 넣지 않으면 모름도 되지 않고 조용히 빠진다 |

`재조회 실패`와 `양식 필수 칸 비어 있음`은 홈이 이행 상태가 아닌 근거로 따로 판정한다(§30.5). 홈이 까닭 `quantity_unknown`을 내려면 스냅샷이 먼저 그 값을 받아야 하며 T277-355가 열었다(§30.12). 남은 것은 까닭을 내는 서버(T277-339)다. 이 migration을 적용하기 전에 서버가 이 까닭을 내면 홈 저장 전체가 23514로 실패한다.

**제외 사유가 아닌 것.** 홈의 "빼기"로 차수를 통째로 옮긴 것(TRN-PO-05·38·39)과 상품의 공급처나 연결을 바꿔 다른 차수로 옮긴 것(TRN-ORD-46·47)은 제외 사유를 두지 않는다. 공급처가 없는 주문은 발주서에 든 적이 없어 가리킬 줄이 없다.

**서버가 적을 값이 아닌 글자.** `합성`, `합성 제외`, `새 까닭`, `다른 사유`, `연결 확인 필요`, `확인하지 못함`, `template_required_missing`은 시험이 지어낸 글자다. `template_required_missing`은 예외의 종류(`exceptions.kind`)로는 맞는 값이고 제외 사유로는 아니다. 시험이 저장값으로 쓴 `CLAIM_OPEN`과 `MAPPING_INCOMPLETE`도 서버가 적을 값이 아니다. 모르는 글자를 읽으면 `included=false`, `exclusionReason=null`, `templateMissingColumns=[]`로 낸다.

**CHECK로 닫는다(migration은 T277-358).** 지금은 자유 문자열이고 DB가 막지 않는다. 표의 열세 값만 받는 CHECK를 값을 적는 첫 서버보다 먼저 더한다. 서버 시험이 넣는 글자는 T277-356이 표의 값으로 바꿨다. DB 시험(`packages/db/scripts`)에는 `합성`, `합성 제외`, `연결 확인 필요`, `확인하지 못함`, `MAPPING_INCOMPLETE`를 넣는 곳이 남아 있어 CHECK를 더하는 변경이 함께 바꾼다. 바꾸지 않으면 그 시험이 23514로 실패한다.

| 견준 것 | 자유 문자열로 둠 | CHECK로 닫음(고름) |
| --- | --- | --- |
| 오타 | 저장되고 까닭이 말없이 `null`이 된다. 기다리는 주문이면 홈의 빠진 주문 전체가 모름이 될 수 있다. 뒤에 고치려면 저장된 행을 찾아야 한다 | 쓰는 순간 23514로 드러난다 |
| 값을 더할 때 | 문서만 고친다 | CHECK를 바꾸는 migration이 하나 든다. 아직 저장이 없는 여섯 까닭은 T277-376·155가 어차피 migration을 만들고, 값은 표에 미리 넣어 둔다 |
| 시험 자료 | 그대로 | 지어낸 글자와 공개 값을 표의 값으로 바꾼다. 모르는 글자의 시험은 DB를 거치지 않는 단위 시험으로 옮긴다 |
| 기존 행 | 그대로 | 값을 적는 제품 코드는 DB 함수의 `quantity_unknown`뿐이라 다른 값은 없어야 한다. 적용 전에 센다 |

서버 상수로만 닫는 안은 DB 함수와 직접 쓰는 SQL을 막지 못해 버렸다. 참조 표로 두는 안은 판매자마다 다르지 않은 열세 값에 표, 권한, FK가 더 들어 버렸다.

### 16.4 보존·기존판·개방

기존10개 SQL은 수정하지 않고 새5개 테이블·nullable FK를 확장한다. 과거 양식 asset/판 숫자를 현재판으로 backfill하지 않는다. 기존 NULL snapshot은 미상으로 남고 새 default snapshot의 NULL 판과 구별한다. 새 판이 없는 공급처는 예전 asset 존재와 무관하게 기본 열 내려받기만 허용하며 예전 자산을 읽어 출력하지 않는다. 카카오 엑셀 공유 차단과 COPY.md의 예전 양식 안내는 API/BE 인수다. 원본 파일을 다시 열어 변환하지 않는다. 정제 고정값에 보내는 사람 개인정보가 있을 수 있어 PII 없음으로 일괄 선언하지 않는다. 생성 파일은 BR-009의 기존 membership/가림 시계, 설정/역사판은 기존 참조·계정 전체 파기 관문을 따르며 임의 독립 보관 기간은 추가하지 않는다. 전체파기55000·T277-27/29 경계를 유지한다. DR-016은 별도 T277-54다.

실제 PG17 catalog에서 schema/security/types를 생성하고 기존 역사 upgrade는 당시10개 범위에 고정해 보존한다. 이 절을 처음 만든 migration의 down은55000·roll-forward만 허용한다. T277-205의 down은 앞 판에서 담을 수 없는 행이 있으면 55000이다: 같은 주문의 열린 양식 예외 둘, 같은 차수·주문의 제외 둘, 제외한 줄 말고 다른 끝나지 않은 줄이나 차수를 확정한 뒤에 끝난 줄, 한 snapshot에 같은 옵션의 품목명 할 일 둘. 대체 공급처의 품목명은 앞 판의 표에도 있을 수 있는 모양이라 남긴 채 되돌린다. 확정하지 않은 차수의 끝난 줄은 막지 않는다. `so_self_line_kept`의 답은 달라지지만 그 답은 확정한 자체 출고 차수에서만 읽는다. API/BE의 원본 미보관·미지원 서식 거부·정적 속성 출력·문자 셀·재인가·제외 원자 저장을 인수하기 전 새 writer를 개방하지 않는다. 운영 실행/독립 검수/병합은 별도다.

**T277-205를 적용할 때.**

1. `exceptions`와 `suppliers`를 쓰는 세션이 없을 때 적용한다. migration은 `exceptions`를 먼저 잠그고 `suppliers`를 가리키는 FK를 더한다. 공급처를 먼저 잠그고 예외를 쓰는 세션과 겹치면 서로 기다려 한쪽이 40P01로 끊긴다.
2. 그 상태에서 아래 조회를 먼저 돌리고, 쓰는 세션을 다시 열지 않은 채 이어서 적용한다. 사이에 쓰기를 열면 조회 뒤에 새 행이 생길 수 있다.
3. 조회는 `sellerorder_owner`로 역할을 바꿀 수 있는 연결에서 글 그대로 돌린다. 두 표는 FORCE RLS라 판매자를 정하지 않은 앱 역할은 행이 있어도 0을 본다. `sellerorder_owner`는 `migration_owner` 정책으로 모든 판매자의 행을 본다. 바꿀 수 없는 역할이면 42501로 멈춘다.
4. 0이면 적용한다. 0이 아니면 적용하지 않고 멈춘 뒤 개발 총괄에게 알린다.

<!-- sql:template-supplier-precheck -->
```sql
BEGIN TRANSACTION READ ONLY;
SET LOCAL ROLE sellerorder_owner;
-- 한 제외의 (판매자, 차수, 상품주문)에 발주 줄이 둘 이상인 제외 행의 수
SELECT count(*)::int AS ambiguous
FROM po_exclusions x
WHERE (SELECT count(*) FROM po_lines l
       WHERE l.seller_id = x.seller_id AND l.batch_id = x.batch_id AND l.order_item_id = x.order_item_id) > 1;
ROLLBACK;
```

이 수는 옛 제외가 어느 줄의 것인지 시각으로만 고를 수 있는 행이다. 확정하고 파일까지 받은 차수에 이런 제외와 돌아온 줄이 함께 있으면, 올린 뒤 파일에 없던 줄이 남은 발주 줄로 세어져 TRN-PO-17·33·39가 23514로 막힌다. 그래서 자동으로 고르지 않고 멈춘다.

R97 시험 연결: `db:verify`가 양식 정상/정책/경합/실제 변이를 실행한다. root 집합 재확인·오래된 snapshot 직접 동결·날짜 다섯 번째 값·묶음 빈칸/필수 제외·구성0개·다른 snapshot 미리보기 Job 연결(M08)·INSERT override(M17)를 실제 PG17에서 정상→변이→복원 정상으로 확인한다. 새5표의 불변 trigger를 우회하는 제한 파기 경로는 T277-27 선행이며 이번 migration에서 개방하지 않는다.

T277-205의 시험은 `verify-template-supplier.ts`와 `verify-template-supplier-concurrency.ts`(`db:verify`), `verify-template-supplier-upgrade.ts`(`db:verify:migrations`)다. 앞 판에서 막히던 일을 SQLSTATE와 거부한 함수·제약까지 먼저 고정하고, 같은 자료를 올려 통과하는지 본다. 닫기와 옮기기(§24.11)는 TS09~TS12가 보고, TU05가 `20261224090000`까지 차례로 되돌리고 다시 올린다. §16.2의 SKU 문장, §22.6의 문장, 위의 적용 전 확인 조회는 이 문서에서 읽어 그대로 실행한다. 확인 조회는 `line_id`가 없는 앞 판에서 돌린다.

줄 5,000개 차수의 양식 저장은 격리 PG 17.12에서 앱 역할로 번갈아 7번씩 재어 앞 판 중앙값 1,102ms(1,033~1,661), 이 판 1,105ms(1,040~1,419)였다. 표 통계가 있는 자료이고 다른 작업이 함께 도는 컴퓨터에서 쟀다(부하 평균 16~21).

### 16.5 연결 배수와 발주할 때의 배수(T277-321)

기획은 SERVICE_SPEC의 "상품 연결의 수량 배수"(R466)이고 접수별로 무엇을 센 수인지는 R468·R474로 정했다. 연결 배수(`mapping_rules.quantity_multiplier`)는 판매처 상품 1개가 내 판매 옵션 몇 개인지다.

```text
내 판매 옵션 수량 = order_items.quantity × 배수
배수              = 1                                  (quantity_unit = 'sale_option')
                  = 주문이 따르는 연결의 quantity_multiplier (quantity_unit = 'listing')
양식의 주문 수량  = 내 판매 옵션 수량
양식의 낱개 수량  = 내 판매 옵션 수량 × option_components.units (구성 하나일 때)
```

판매 금액(`gross_line_krw` 등)과 주문 건수에는 곱하지 않는다. 판매처의 값 그대로다.

**무엇을 센 수인가.** `order_items.quantity_unit`이 말한다. NOT NULL이고 기본값이 없어 등록하는 서버가 반드시 적는다. `mapping_rule_id`가 찼는지로 가르지 않는다. 엑셀은 한 파일에 두 길이 섞이고, 연결이 아직 없는 수집 주문과 내 옵션을 바로 고른 주문은 둘 다 연결이 비어 있어 가를 수 없다.

| 접수 | 받는 값 | 까닭 |
| --- | --- | --- |
| 판매처 수집(`orders.intake_id` NULL) | `listing` | 판매처가 자기 상품을 센 수 |
| 주문서 링크(`form`) | `listing` | 고객이 본 판매 목록을 센 수 |
| 직접 입력(`direct`), 문구(`paste`) | `sale_option` | 판매자가 내 판매 옵션을 골라 적은 수 |
| 엑셀(`excel`) | 둘 다 | 판매처 상품으로 찾은 줄은 `listing`, 내 판매 옵션으로 고른 줄은 `sale_option` |

`so_quantity_unit_guard`가 표 밖의 값을 23514(`order_items_quantity_unit_intake`)로 거부한다. 등록한 뒤 단위나 소속 주문을 바꾸는 것(`order_items_quantity_unit_fixed`), 상품주문이 있는 주문의 접수를 바꾸는 것, 주문을 등록한 접수의 방법을 바꾸는 것도 거부한다. 뒤의 둘을 열어 두면 표를 지난 값이 뒤에서 어긋난다. 주문은 상품주문보다 먼저 넣는다(없으면 23503).

**주문서 링크는 산 연결로만 등록한다.** 상품주문을 넣을 때 `mapping_rule_id`는 그 접수의 줄이 가리키는 `order_form_lines.selected_mapping_rule_id` 가운데 하나여야 한다(`order_items_form_mapping`). 견주는 것은 살 때의 값이라, 산 뒤에 연결이 퇴역하거나 해제되거나 다른 배수로 다시 연결돼도 등록을 막지 않고 살 때의 배수로 발주한다. 살아 있는 연결로 견주면 산 것과 다른 수를 보낸다. 판매 옵션만으로 짝짓지 않는 것은 한 접수에 같은 옵션의 2개 묶음과 3개 묶음이 함께 있을 수 있기 때문이다. 고른 네 값은 바뀌지 않고(`so_form_selection_guard`) 접수가 가리키는 줄은 지울 수 없다(FK RESTRICT). 이 검사는 INSERT에만 있다. 등록한 뒤 연결을 옮기는 것은 막지 않는다. 해제하고 다시 연결하면 아직 나가지 않은 주문서 주문도 판매처에서 수집한 주문과 똑같이 새 배수로 나가기 때문이다(R475). 재확인필요인 줄에서 배수만 고쳐 확인하면 이미 연결을 따르던 주문은 주문서 링크로 들어온 것도 전 배수 그대로다(R475). 그 주문의 `mapping_rule_id`를 옮기지 않으면 그렇게 된다. 어느 주문을 옮길지는 T277-174가 정한 대로 서버가 하고, 저장은 두 경우에 같다. 등록하기 전에 다시 연결된 접수는 살 때의 연결로 넣은 다음 같은 transaction에서 새 연결로 옮겨야 그 답이 지켜진다. 옮기지 않으면 살 때의 배수로 나간다(T277-323·T277-174).

**배수를 읽는 곳.** `so_order_item_multiplier(판매자, 상품주문)` 하나다. 주문이 가리키는 `mapping_rules` 행을 퇴역했어도 그대로 읽는다. 지금 살아 있는 연결을 찾지 않으므로 한 발주서에 같은 옵션의 배수 1과 2가 함께 있을 수 있다. `listing`인데 연결이 없으면 23514(`order_item_multiplier_known`), 곱이 2,147,483,647을 넘으면 22003(`order_item_multiplier_range`)이고 `DETAIL`에 상품주문 ID를 적는다. 1로 보고 보내지 않는다. 양식 고정(`so_create_batch_template_snapshot`), 양식 줄을 넣을 때의 재검사(`so_template_snapshot_guard`), 확정이 모두 이것을 부른다. 앱 역할은 부르지 못한다.

**연결은 세 열이 함께 찬다.** `mapping_rule_id`가 차 있으면 `listing_id`와 `sale_option_id`도 차 있어야 한다(23514, `order_items_mapping_complete`). 연결과 판매 목록·판매 옵션이 맞는지 보는 FK(`fk_277`)는 하나라도 비면 검사하지 않아, 판매 목록만 비운 주문이 다른 옵션의 배수로 나갈 수 있었다. CHECK는 commit까지 미룰 수 없으므로 연결을 풀거나 옮길 때는 세 열을 **한 문장에서 함께** 바꾼다. 연결 없이 판매 목록이나 판매 옵션만 찬 주문은 그대로 저장된다.

**발주할 때의 배수.** `po_lines.mapping_multiplier`다. `frozen_at`이 처음 채워지는 문장에서 `so_freeze_multiplier`가 보낼 줄마다 위 함수로 적는다. 양식의 유무, 직접 전달, 거래 연결, 포털, 자체 출고가 모두 `frozen_at`을 거치므로(§24.11) 양식 고정 함수가 아니라 확정에 두었다. 교환 재발송도 새 줄에 같은 규칙으로 적는다. 앱이 적거나 고치면 23514(`po_lines_mapping_multiplier_owner`)이고, 확정한 뒤에는 `so_freeze_guard`도 막는다. 그 뒤 연결을 바꾸거나 해제해도 바뀌지 않는다. 양식을 만든 뒤 확정하기 전에 연결을 바꾸면 차수의 판이 올라 확정이 40001로 멈춘다(§16.3). 양식에 적힌 주문 수량이 `quantity × 배수`와 다르면 확정을 40001(`order_item_multiplier_form`)로 거부한다. 이 판을 올리기 전에 배수를 곱하지 않고 만들어 둔 양식이 그렇고, 양식을 다시 만들면 된다. 배수가 1인 주문만 든 양식은 그대로 확정된다.

**확정할 때 줄의 수량도 주문과 같아야 한다.** 보낸 수는 뒤에 `po_lines.quantity × mapping_multiplier`로 읽는데 양식은 `order_items.quantity`로 만든다. 보낼 줄 하나라도 `po_lines.quantity`가 `order_items.quantity`와 다르면 확정을 40001(`po_lines_order_quantity`)로 거부하고 `DETAIL`에 상품주문 ID를 적는다. 양식이 없거나 직접 전달, 거래 연결, 자체 출고, 교환 재발송이어도 같다. 제외된 줄과 이미 끝난 줄은 보지 않는다. **같은 요청을 그대로 다시 보내면 또 실패한다.** 서버가 줄의 수량을 고치고, 양식이 있으면 다시 만든 뒤 확정한다.

**확정할 때 빠진 줄은 확정한 뒤에 되살리지 못한다.** 양식 고정본이 없는 차수는 남은 줄을 제외 기록으로 정하므로(§23.1), 확정한 뒤에 되살리면 배수를 모르는 줄이 다시 보낼 줄이 된다. 그 줄의 배수가 NULL이면 제외가 더는 적용되지 않게 하는 UPDATE를 23514(`po_exclusions_revive_frozen`)로 거부한다. 보내려면 줄을 끝내고 다른 차수에 새 줄로 넣는다.

| 확정한 차수에서 제외를 푸는 때 | 결과 |
| --- | --- |
| 고정본 없음, 확정할 때 빠진 줄 | 거부 |
| 고정본 없음, 확정한 뒤에 적은 제외 | 저장된다. 줄에 배수가 있다 |
| 고정본 있음 | 저장된다. 남은 줄은 고정본이 정하므로 그 줄은 여전히 보내지 않는다 |
| 이 판 전에 고정본 없이 확정한 차수 | 모두 거부. 배수가 모두 NULL이라 확정한 뒤에 적은 제외인지 가릴 수 없다 |

`zz_exclusion_revive`는 `z_mutation_propagate`가 차수를 잠근 다음에 돈다. 확정이 먼저면 되살리기가 기다린 뒤 거부되고, 되살리기가 먼저면 확정이 기다린 뒤 그 줄에도 배수를 적는다.

| `mapping_multiplier` | 뜻 | 읽는 쪽 |
| --- | --- | --- |
| 1 이상 | 이 수를 곱해 발주했다 | `po_lines.quantity × mapping_multiplier` |
| NULL, 차수가 확정 전 | 아직 발주하지 않았다 | 미리 보기는 위 함수와 같은 식으로 계산한다 |
| NULL, 제외된 줄 | 이 발주서로 보내지 않았다 | 보낸 수에는 세지 않고, 화면에 보일 때는 주문의 연결로 읽는다(API.md §26) |
| NULL, 확정하기 전에 끝난 줄(`ended_at`이 `frozen_at`과 같거나 앞) | 이 발주서로 보내지 않았다 | 제외된 줄과 같다 |
| 1 이상, 확정한 뒤에 제외를 적은 줄(고정본 없는 차수) | 배수가 남아 있어도 보내지 않은 줄이다 | 제외를 먼저 보고 보낸 수에 세지 않는다 |
| NULL, 확정했고 제외되지 않은 줄 | 이 열이 생기기 전에 확정해 모른다 | 1로 보지 않는다. 양식이 있으면 `batch_template_line_snapshots.order_quantity_text`가 실제로 보낸 수다. 없으면 사람이 확인한다 |

확정은 그 순간 `ended_at`이 비어 있는 줄에 배수를 적고, 읽는 쪽은 `ended_at`과 `frozen_at`을 견준다. 자체 출고는 둘이 어긋나면 DB가 거부한다(§24.4). **외부 차수는 거부하지 않는다.** 서버가 `frozen_at`에 쓸 시각을 잠그기 전에 읽어 두면 그 사이에 끝난 줄의 `ended_at`이 `frozen_at`보다 뒤가 되고, 배수가 NULL이라 확정하고 보낸 줄의 모름으로 읽힌다. 서버는 §23.7의 차례로 잠근 뒤에 읽은 시각을 `frozen_at`에 적는다.

이미 확정한 줄은 채우지 않았다. 앞 판의 양식은 배수를 곱하지 않았으므로 지금 배수로 채우면 틀린다. 1로 채우지도 않았다. 양식 없이 확정한 줄은 무엇을 보냈는지 DB에 남아 있지 않고, 되돌렸다가 다시 올리면 배수를 곱해 보낸 줄까지 1이 되기 때문이다.

**서버가 지킬 것.**

- 등록할 때 `quantity_unit`을 위 표대로 적는다. 엑셀은 줄마다 정한다(T277-323).
- 직접 입력의 `mapping_rule_id`는 비운다(R468). DB는 거부하지 않고, 차 있어도 곱하지 않는다.
- 주문서 링크는 산 줄의 `selected_mapping_rule_id`와 그 `listing_id`를 상품주문에 넣는다.
- 연결을 풀거나 옮길 때 `listing_id`·`sale_option_id`·`mapping_rule_id`를 한 문장에서 함께 바꾼다. 나눠 쓰면 앞 문장이 `order_items_mapping_complete`로 실패한다.
- 접수에서 온 주문은 `orders`에 `intake_id`를 넣은 다음 상품주문을 넣는다. 상품주문을 넣은 뒤에는 접수를 붙이거나 바꿀 수 없다.
- 확정 전에 줄의 수량을 고칠 때도 공급처 → 상품주문 → 발주서를 먼저 잠근다(§23.7). `po_lines`부터 잠그면 확정과 서로 물려 40P01이 난다.
- `mapping_rule_id`가 있는지로 곱할지를 정하지 않는다. 확정 전에는 `quantity_unit`, 확정한 뒤에는 `mapping_multiplier`를 읽는다(T277-322).
- 판매 옵션을 정하지 못한 `listing` 주문은 `MAPPING_INCOMPLETE`로 먼저 제외한다. 판매 옵션은 정했지만 연결 배수를 모르는 주문은 전송전확인에 들어가기 전에 §16.5.1의 DB 함수로 뺀다. 제외한 줄은 배수를 묻지 않는다.

**남은 것.** 카드마다 쓸 식과 읽을 열이다. 이 판은 글만 고쳤고 거래 연결·송금·재고의 저장은 만들지 않았다.

| 카드 | 쓸 식 | 읽을 열 |
| --- | --- | --- |
| T277-155 거래 연결 게시·받은 발주 줄 | `buyer_quantity = quantity × mapping_multiplier`, 받은 수량은 `buyer_quantity × k` 한 번 | A의 `po_lines`(§19.6·§19.26.5) |
| T277-115 송금할 금액 | 단가 × `quantity × mapping_multiplier`. 취소·반품 조정은 판매처가 센 수면 같은 배수를 곱함 | `po_lines`, `po_line_cost_snapshots`(§19.27.5) |
| T277-126 재고 빼기·취소 복원 | 빼기는 `quantity × mapping_multiplier`. 복원은 원장의 수를 그대로 쓰고 다시 곱하지 않음 | 나간 이행의 `po_lines`, 원 `dispatch` 원장 줄(§19.18·§19.25.3) |
| T277-144 반품·교환 | 반품 복원은 내 판매 옵션 단위로 확인한 수. 재발송은 원 주문과 같은 연결의 배수 | 원장 줄, 재발송 이행의 `po_lines` |
| T277-174 상품 연결 바꾸기(저장 규칙 구현됨, §34) | `quantity_unit`이 `sale_option`인 주문은 옮기지도 멈추지도 않음(R478). `listing`이고 보내지 않은 주문의 `listing_id`·`sale_option_id`·`mapping_rule_id`를 한 문장에서 함께 옮기고(나눠 쓰면 `order_items_mapping_complete`가 거부) `quantity_unit`은 두며, 새 연결의 배수를 따름. 주문서 링크로 산 주문도 같다. 배수만 고쳐 확인할 때는 이미 연결을 따르던 주문을 옮기지 않아 전 배수로 나가고, 연결을 기다리던 주문은 새 배수를 쓴다(R475) | `order_items` |
| T277-322 이미 만든 서버 | 확정 전은 `quantity_unit`으로 가르고 확정한 뒤는 `mapping_multiplier` | 문구의 개수, 홈과 발주 내역의 수량, 공급가를 곱하는 수량 |
| T277-323 주문 등록 서버 | 접수마다 `quantity_unit`과 연결을 정함 | `intakes`, `intake_lines`, `order_form_lines` |

**적용할 때.** `20261228050000_quantity_multiplier.sql` 하나다.

1. 먼저 아래 조회로 엑셀 주문이 없는지 본다. 엑셀 주문은 어느 쪽을 센 수인지 남은 값으로 알 수 없어, 한 건이라도 있으면 migration이 건수를 적고 55000으로 전체를 멈춘다. 연결만 차고 판매 목록이나 판매 옵션이 빈 주문(`partial_mappings`)도 한 건이라도 있으면 `order_items_mapping_complete` 위반(23514)으로 전체가 멈춘다. 둘 가운데 하나라도 0이 아니면 멈추고 개발 총괄에게 알린다.
2. 주문을 넣거나 발주를 확정하는 세션이 없을 때 적용한다. `intakes`, `orders`, `order_items`, `purchase_orders`, `po_lines`, `po_exclusions`를 이 차례로 잠근다. 세고 채우는 사이에 새 주문이 끼지 못한다. `order_items`와 `po_lines`에는 읽기도 막는 잠금(ACCESS EXCLUSIVE)을 건다. **적용하는 동안 홈과 주문 읽기가 최대 약 10초 기다릴 수 있다**(검수에서 3.6초를 재현했다). `lock_timeout`은 5초이고 잠금마다 따로 센다. `order_items`를 5초 가까이 기다린 뒤 `po_lines`를 또 5초 가까이 기다리면 약 10초다. 서로 다른 세션이 나머지 표까지 잇달아 붙들면 더 길어질 수 있으니 한가한 때 적용한다. 실패하면 적용된 것 없이 통째로 되돌아가므로 다시 실행한다.
   - 55P03: 5초 안에 잠금을 얻지 못했다.
   - 40P01: 이 표들을 다른 차례로 쓰거나 읽는 요청과 서로 물렸다. migration 대신 그 요청이 실패하고 migration은 적용될 수도 있다.
3. 옛 주문은 표대로 채운다. 수집과 주문서 링크는 행을 다시 쓰지 않는다. 직접 입력과 문구는 행 trigger 없이 고쳐 주문의 판, `updated_at`, 이미 만든 양식이 그대로다. 확정하지 않은 양식 가운데 배수가 2 이상인 주문이 든 것만 다시 만든다(확정할 때 40001).
4. 적용한 뒤에는 `quantity_unit`을 적지 않는 서버의 주문 등록이 23502로 실패한다. 서버를 함께 올린다.

```sql
BEGIN TRANSACTION READ ONLY;
SET LOCAL ROLE sellerorder_owner;
SELECT count(*) AS excel_orders FROM public.orders o JOIN public.intakes i ON i.seller_id=o.seller_id AND i.id=o.intake_id
WHERE i.intake_method='excel' AND EXISTS(SELECT 1 FROM public.order_items x WHERE x.seller_id=o.seller_id AND x.order_id=o.id);
SELECT count(*) AS partial_mappings FROM public.order_items WHERE mapping_rule_id IS NOT NULL AND (listing_id IS NULL OR sale_option_id IS NULL);
ROLLBACK;
```

**되돌릴 때.** `quantity_unit`과 `mapping_multiplier`를 쓰는 서버를 먼저 되돌린 다음 down을 한다. 서버가 남아 있으면 주문 등록과 조회가 없는 열(42703)로 실패한다. down을 막는 데이터는 없고, 잠금과 기다림은 적용할 때와 같다. 주문의 단위와 발주할 때의 배수를 잃고, 양식은 다시 배수를 곱하지 않으며, 줄의 수량·되살리기·세 열의 검사도 없어진다. 이미 만든 양식의 수량은 그대로 남는다. 다시 올리면 옛 주문은 표대로 채워지고 이미 확정한 줄의 배수는 NULL(모름)이다. 그 사이나 앞서 엑셀 주문이 생겼으면 다시 올리지 못한다.

### 16.5.1 배수를 읽지 못한 주문의 발주 제외(T277-336)

[R478 기획 답](https://github.com/tom783/sellerOrder/pull/357)과 SCN-MAP-11에 따라 판매 옵션은 정했지만 배수를 읽을 수 없는 주문만 뺀다. 현재 제약 아래 이 조건은 `order_items.quantity_unit='listing' AND sale_option_id IS NOT NULL AND mapping_rule_id IS NULL`이다. 같은 판매자의 연결을 가리키는 행은 복합 FK와 양수 배수 제약을 통과하므로 퇴역했어도 배수를 읽는다. 직접 입력·대화 붙여넣기·엑셀에서 옵션을 직접 고른 `sale_option` 주문에는 배수 1을 적용한다. 곱셈 범위 초과는 §16.5의 `order_item_multiplier_range`로 거부한다.

**쓰기 계약.** 발주 서버는 같은 transaction에서 아래 순서로 쓴다.

1. `차수열림`에서 `so_exclude_unknown_order_quantities(batch_id, 예상 mutation_revision, 정책판, 요청 correlation_id)`를 한 번 부른다. 서버는 이 호출 전에 차수 행을 먼저 잠그지 않는다. 함수가 공급처·상품·옵션·상품주문·관련 차수 순으로 잠근다. 관련 차수에는 같은 주문의 줄이 있는 다른 차수도 들며, 줄을 추가하거나 옮기는 쓰기도 같은 상품주문과 관련 차수의 판을 올린다. 예상 판이나 열린 상태가 바뀌면 40001로 전체를 다시 읽는다. 다른 판매자의 차수는 42501이다.
2. 해당 차수의 보낼 목록에서 배수 미상인 발주대기 이행을 한 번씩 찾는다. 배정은 상품주문당 하나이고 이행의 활성 줄은 같은 차수나 여러 차수에 있을 수 있다(R495). 배수 미상은 그 이행이 따르는 주문의 사실이므로 그 이행의 열린 미전송 차수에 있는 줄과 배정을 함께 끝낸다. 새로 제외한 줄마다 `po_exclusions.reason='quantity_unknown'`을 적으며 먼저 제외된 줄의 사유는 보존한다. 모든 줄과 배정이 정리되면 이행의 공급처를 비우면서 `TRN-ORD-35`로 매칭필요에 둔다. 이번에 끝낸 줄과 한 시스템 사건은 같은 시각을 쓰며 사건의 `reason_code`는 `quantity_unknown`이다. 다른 주문의 줄과 배정, 이행이 가리키던 판매 옵션·판매처 줄·원 수량은 보존한다. 다른 차수가 이미 전송 준비를 시작해 그 이행의 줄이나 배정이 남으면 그 차수와 이행 상태를 보존하고 요청한 열린 차수의 제외 사실을 남긴다. 이미 나갔을 수 있는 이행은 기존 보호 조건이 적용된다.
3. 결과는 요청한 차수에서 뺀 고유 상품주문의 `excluded_order_item_ids`, `remaining_count`, 변경 뒤 해당 차수의 `mutation_revision`이다. 함께 줄을 뺀 다른 차수의 판도 올라가므로 그 차수를 준비하는 요청은 최신 판을 읽는다. `remaining_count`는 요청한 차수에 지금 남은 상품주문 수다. 하나라도 남으면 기존 TRN-PO-01과 클레임 재조회·양식 고정·확정 순서를 따른다. 전부 빠졌으면 같은 transaction에서 TRN-PO-01 다음 TRN-PO-15로 `취소됨`을 기록한다. 결과는 “이번 차수 보낼 주문 없음”이며 양식과 전송 시도를 만들지 않는다. TRN-PO-01의 사건 시각은 함수를 부른 뒤에 기록한다.

양식 고정 함수와 양식 줄 검사, 양식 없는 차수의 배수 확정은 §16.5의 엄격한 수량 검사를 계속 쓴다. `so_line_left_out`은 유효한 줄별 제외와 같은 시각의 줄 종료·배수 미상 시스템 TRN-ORD-35, 첫 TRN-PO-01의 기록 순서를 함께 확인해 같은 transaction에서 먼저 빼고 전송전확인으로 들어갈 수 있게 한다. 실패하면 관련 차수의 줄, 배정, 제외, 이행, 사건이 함께 되돌아간다. 결과가 이미 저장됐다면 옛 판으로 재호출한 요청은 40001을 받는다. 차수가 아직 열려 있고 최신 판으로 다시 호출하면 끝난 줄은 제외나 사건을 더 만들지 않는다.

**읽기 계약.** 발주 이력은 `po_exclusions`를 같은 `line_id`로 읽어 `QUANTITY_UNKNOWN`으로, 홈은 현재 제외와 할 일 조건을 대조해 `quantity_unknown`으로 바꾼다. 할 일은 활성 이행이 `매칭필요`이고 해당 시스템 사건과 현재 주문의 미상 조건이 맞을 때에만 `detail.connectionIssue='quantity_unknown'`을 사용한다. 재확인필요인 연결 줄은 API.md §26의 우선순위를 따른다. 연결 해제에서 `sale_option_id`와 `mapping_rule_id`를 함께 비우면 일반 매칭 필요가 된다. 재연결은 `listing_id`, `sale_option_id`, `mapping_rule_id`를 새 연결에 맞춰 함께 적고 TRN-ORD-03으로 발주대기에 돌린다. 다음 차수의 새 줄이 새 배수를 사용하며 옛 제외는 옛 줄에 남는다. 이미 발주한 주문의 고정 배수 미상은 수량 표시에만 쓴다.

**적용·되돌리기.** 직전 판 `20261228060000`에 `20261228070000_exclude_unknown_order_quantities.sql`을 적용한다. 기존 주문·발주 데이터를 이관하거나 다시 쓰지 않는다. 신규 함수 호출은 제외와 할 일 표시를 이해하는 서버·화면을 준비한 뒤 시작한다. down 전에는 먼저 호출을 중지한다. down은 새 함수를 제거하고 이전 `so_line_left_out`을 복원한다. 이미 적은 제외·이행·사건은 기존 열에 있으므로 남는다. 격리 PG17에서 `verify-unknown-order-quantities.ts`와 `verify-unknown-order-quantities-upgrade.ts`로 동작과 이관을 대조한다.

## 17. T277-79 표시줄 승인과 listing별 적용 — 제안·검토 대기

### 17.1 입력·상태

이번 판은 §3.2·Q03의 승인된 조회 동치를 저장 모델에 대응하는 **계약 제안**이다. 확정 의미는 기획 #77 head `e35fbd4f1cc63f3c91a637bc51e8b9c46f8a2256`의 BR-007/공통 뼈대와 T277-75 R110이다. R111은 기존 Listing.id와 그룹 읽기 표현 분리, R112는 저장 후속·collation·혼합 재확인 상태 확인을 지정했다. 작업 base `ac2efdbad3a214260686272da5108018274114d1`과 지정 schema `1810f1103fc046dedfe3054a8aa3c711717239b8`의 동일 여부·승인 증거는 [V1 기록](../db/T277-79-mapping-verification.md)에 고정한다. 현재 schema는 그대로이며 §3.2의 저장 미충족은 아직 해소되지 않았다.

추가 정책 #87은 main38cbcbaffc4b1b189488aa7fc7a3f75ecbce9668로 병합됐고 SERVICE_SPEC.md/planning/index.json은 지정 head08dd634와 같은 blob이다. R116은 DB head2a0e81e에 대한 V1 조건부 동의이며 [원문·병합판 증거](../db/evidence/T277-79-r116-inputs.json)로 연결한다. R114/R116의 당시 지정 draft.8 main0dfacb5·a1fd715는 역사 증거로 보존한다. **현재 비교 API는 PR #83 병합 main288d6a72c26f12711eb656fae9173e4d6443e566의 API/OpenAPI draft.10**이다. #83 headb0057d46와 병합판 파일을 직접 대조했으며 신규 그룹 쓰기는 다음 API 개정판이 필요하다.

현재 기획 입력은 [#90 병합 main20e70fdb](https://github.com/tom783/sellerOrder/blob/20e70fdba420c5b8edbd7857becee149d55f9278/docs/SERVICE_SPEC.md)다. #90 최종 head938ec319와 main의 SERVICE_SPEC/planning은 같은 blob이다. 이전 지정df2157c8와 전체 파일은 다르지만 연결 BR-007·TRN-MAP-02/05/06/07·TRN-ORD-35/36·SCN-MAP-09/10·SCN-ORD-18/19와 원장 투영은 같다. 차이는 발주 양식의 누락값/고정값 설명 두 문단 및 source hash이며 이번 연결 잠금 수정의 새 의미로 소비하지 않는다. 이전 지정판/이름·해제 답은 역사 증거로 보존한다. [R130/병합판 대조 증거](../db/evidence/T277-79-lock-canonical-inputs.json)에 원장 소속·답한 판·선택안과 blob/hash를 둔다.

### 17.2 모델·DB 불변식 제안

최소 대안 A/B/C/D와 선택 이유의 원본은 [변경안 §2~4](../db/T277-79-mapping-approval-draft.md)다. C안은 R114·R115에서 방향 유지로 답했으나 최종 수렴 전이다. 표시줄의 불변 승인 `mapping_approvals`와 listing별 적용인 기존 `mapping_rules`를 1:N으로 연결한다. parent는 두 식별 영역의 활성 정확키별 하나, child는 listing별 활성 적용 하나다. parent는 같은 seller의 source와 판매 옵션을 각각 참조하며 source 없는 sale_options에 가상의 복합 관계를 만들지 않는다. child는 parent의 seller/source/옵션/배수를 함께 대조한다. 새 표 없는 EXCLUDE D안은 공통 승인 수명주기를 담지 못해 기각했고 btree_gist/SQL 도입은 없다.

주문은 **자신의 listing에 적용된 child rule UUID**를 참조한다. 기존 `fk_273/276/277`의 seller/source/listing/옵션 일치를 유지한다. rule 비NULL일 때 listing/option 비NULL CHECK는 **NOT VALID 설치→기존 데이터 검증/승인된 보정→VALIDATE** 순서로 제안한다. 새/변경 쓰기는 설치 때부터 검사한다. 재승인은 retire+새 판이며 퇴역 parent의 활성 여부를 과거 주문 FK 조건으로 삼지 않는다. 과거 UUID/기발주 이행 snapshot을 보존한다.

`mapping_exact_active`는 새 parent UNIQUE와 전환 검증 뒤에만 대체한다. PG17의 DB 기본 text `=`/UNIQUE는 deterministic한 바이트 정확값 동치다. listing 원문 열의 명시 C 부재를 동치 결함으로 설명한 제안 1을 정정했다. **cursor·정렬·범위·tie-break에는 명시 C 필수**, listing 열 collation 변경은 선택이다. 공식 PG17 근거·리뷰어 임시 시험과 이 워커 미실행의 구분은 변경안 §5에 있다.

**확인한 이름 목록:** 부모의 키/출력/원 승인 사실은 불변이고 `mapping_approval_names`가 parent별 확인한 이름의 유일 원본과 불변 최초 추가 이력을 겸한다. (seller,parent,name_exact/C) UNIQUE·추가 sequence·승인 actor/시각·receipt/출처·기록 시각·같은 tenant 귀속을 보장한다. child는 확인 이름 ID/원문을 같은 parent의 정확값 복합 FK로 참조한다. JSON 배열 덮기나 child에서 현재 이름을 자동 수집하는 안은 쓰지 않는다. child의 confirmed_name_id/product_name_snapshot은 **모두 값인 known 또는 모두 NULL인 legacy_unknown만** 허용하고 근거 출처 비NULL/허용값과 별도 shape CHECK로 결합한다. MATCH SIMPLE만으로 부분 NULL을 막지 못하므로 id만NULL·snapshot만NULL·known둘다NULL은 거부한다. 진리표·기존 데이터 검사/NOT VALID→VALIDATE·유일 방어 표적 변이는 변경안 §3.1을 따른다. raw_name membership.name_exact=parent.product_name_exact는 테이블 간 비교이므로 독립 CHECK/FK가 아닌 생성/추가 제한 경로 및 부모 잠금 아래 trigger로 강제한다. 확인 목록은 raw_name 부모 원문 하나뿐이며 external_id의 명시 복수 이름과 구분한다. 부모/기존 이름 불변·퇴역 추가 거부·정상/음성/trigger 변이도 후속 인수다.

연결 화면은 줄의 모든 상품명 원문을 표시/확인하고 그 집합을 정확값 저장한다. 새 listing은 활성 parent 목록 중 하나와 이름이 같으면 자동 적용, 처음 본 이름은 재확인필요다. TRN-MAP-06 명시 확인만 이름 append를 허용하며 기존 행의 actor/시각을 덮지 않는다. 같은 이름 재확인은 원 멤버십 재사용+event/receipt 기록, 부모 출력 변경은 새 parent로 처리한다. 자동 child/현재 이름/옛 목록의 새 판 자동 승계는 승인 근거가 아니며 legacy_unknown은 입증 전 차단한다. 퇴역 parent는 역사 참조만 남고 이름 추가/자동 적용을 거부한다. P2-NEW 미정은 SCN-MAP-09로 해소됐다.

지정df2157c8 TRN-MAP-05는 확인 이름 목록 비교를 같은 줄에 처음 들어오는 판매로 한정한다. 기존 listing A→B는 다른 구성원의 확인 이름 B와 같아도 중지·재확인필요이며 기존 연결을 유지한다. 신규 unknown-name은 저장행만 재확인필요로 시작하고 새 주문은 TRN-ORD-02로 매칭필요다. 줄의 연결됨/현재 parent 규칙을 퇴역시키지 않는다. 별도 초기 전이는 필요하지 않고 후속 DB의 listing_initial·제한 생성/상태 사건 경로에서 TRN-MAP-05를 소비한다. Q03의 재확인필요만 또는 연결됨+재확인필요만 있는 줄은 연결 필요 수에서 제외한다. 이전 신규/기존 범위 충돌 메모는 해소됐으며 실제 guard 인수는 [인계](../db/T277-79-mapping-handoff.md)를 따른다.

### 17.3 전체 적용·후속 자동 적용·경합

P1/P3 서버 쓰기 전제는 seller/권한·K·옵션/배수·전체 구성원/원문/상태/현재 적용판·영향 주문 ID 집합/관련 판·차수/전송 상태·표시/확인 이름 집합과 목록 판을 묶는다. 같은 수라도 ID/전송 상태가 바뀌면 전체 무변경·재확인이다. P1 현재/새 연결, P3 미발주 복귀 n건/기발주 유지 영향을 먼저 보이고 취소는 업무 변경 없음이다. 누락428/불일치412/새 확인 응답은 API author 소유다.

**선택안: 정본을 따르는 안.** §12.1의 기존 rank/UUID·전체 root 선잠금 규약은 바꾸지 않고 T277-17 R130(기준 main754655d)의 도메인 DAG를 소비한다. 단일 순서는 **seller 범위 잠금(필요 시 root 단계 첫 잠금)→영향 root 전체(rank/UUID, 기존 order_items 포함)→Intake→line/source→아직 잡지 않은 종속 행**이다. seller 직렬화가 필요한 모든 관련 writer는 같은 seller 범위 잠금을 root 단계 첫 잠금으로 같은 방식으로 취득해야 한다. 구체 수단/모드는 BE·DB 인수와 실제 PG17 검증 대상이며 현재 코드가 이미 참여한다고 쓰지 않는다. 승인·재확인/이름 추가·해제·자동 적용·수집·주문 연결·수기/엑셀·공개/발주/취소의 참여 필요·현재 미참여/역진입 미해소는 [writer 인수표](../db/T277-79-writer-handoff.md)에 구분한다.

권한/fence→접수별 멱등 잠금/digest·원 결과 재생이라는 논리 경계는 보존한다. 최초 업무 실행에서는 위 도메인 순서를 따른다. seller 범위 잠금을 기다렸다면 별도 문장의 최신 집합에서 영향 root를 열거하고, 기존 order_items UUID를 포함한 전체 root를 정본 rank/UUID로 선잠근 뒤 Intake·line/source·아직 안 잡은 종속 행으로 간다. seller의 모든 source가 필요해도 **line/source 단계**에서 정본 순으로 잡는다. root 앞 source FOR UPDATE/NO KEY UPDATE 제안은 철회했고 FK KEY SHARE보다 약하다는 경로별 대안 증명은 선택하지 않는다.

재대조에서 미선점 root가 생기면 정본 재열거/재시도로 돌아가며 뒤에서 추가하지 않는다. 기존 order_items는 root80이고 같은 행 재잠금은 새 단계가 아니다. 신규 order_items/종속 행 INSERT는 R130의 미공개 행 구분을 따르며 기존 행을 신규로 취급하지 않는다. 접수 INSERT의 FK/guard 등 물리적 부모 잠금은 호출/모드 인수표에 포함하고 논리 접수 순서로 도메인 DAG를 뒤집지 않는다. direct UPDATE→AFTER root 전파·Intake 뒤 기존 item 최초 잠금 같은 경로는 제한 진입점/권한·root 선잠금으로 전환하기 전 개방하지 않는다.

R114/R116의 source→root 제안은 역사 회신으로 보존하되 현재 계약을 정하지 않는다. writer 목록/정본 순서로 옮길 계획/기존 NFR·lock 예산 성능 관문 정의를 인수하기 전 후속 schema PR에 착수하지 않는다. seller 단위 직렬화의 실제 참여·lock/race·성능은 후속 V2이며 현재 보장하지 않는다.

읽기 snapshot ID를 쓰기 capability로 사용하지 않는다. 같은 접수 재생은 현재 인가 뒤 구성/CAS/확인 만료보다 먼저 원 결과판을 복원하고 다른 지문 동일키409다. parent/child/이름 append·대상 주문/차수 제외·사건/outbox/결과는 같은 transaction, 공유 root는 그룹 실질 변경당 한 번 증분한다. 직접 DML·자동 이름 승인/추가·모든 수집/수기/엑셀/해제/자동 적용의 공통 경계 우회를 차단한다. 현재 모델의 실제 race/DB/성능 검증은 후속이다.

### 17.4 정책·호환·후속 관문

최신 P3는 SCN-MAP-10이다. 확인 뒤 parent+전체 현재 child를 퇴역하고 그 연결의 대상 미발주 주문은 매칭 필요로 돌려 열린 차수에서 제외(사유 매칭 필요)한다. 전송 시작 차수/기발주는 보호하며 단순 미발주로 취급하지 않는다. R116의 기존 미발주 유지 제안을 확정으로 쓴 부분과 R117 직후 미정 상태는 이 최신 답으로 대체했다. 개별 제외/별도 미래 적용 여부 열은 두지 않는다.

해제 대상은 현 rule/판매 옵션을 함께 NULL·listing/source/원 주문 식별은 유지하는 저장안을 제안한다. 이행 매칭 필요·열린 po_lines 종료/po_assignments 해제·po_exclusions 기록과 상태 사건/receipt를 원자 처리한다. 이전 연결은 fulfillment state_events의 새 nullable typed detail/FK로 보존할 안이며 현 스키마에 있다고 주장하지 않는다. 보호 주문의 rule/옵션 FK·차수/이행 snapshot은 그대로이고 퇴역 child 참조는 기존 fk_277이 허용한다. NULL shape·이력 귀속 guard·새 FK의 파기 순서는 후속 구현/V2 인수다.

지정df2157c8는 TRN-ORD-35(발주대기→매칭필요)·TRN-ORD-36(발주보류→매칭필요)과 SCN-ORD-18/19를 등록해 이전 주문 전이 부재 메모를 해소했다. 열린 차수 제외·사유 매칭 필요와 전송 시작 차수/기발주 보호를 같은 해제 경계로 소비한다. 클레임 보류는 함께 표시하고 클레임 종료만으로 발주대기에 보내지 않는다. 재연결은 TRN-ORD-03을 소비하되 열린 클레임이 있으면 발주보류로 돌아간다. TRN-ORD-35/36의 등록과 DB 검사, 클레임/차수 보호는 T277-206이 만들었다(§27.6.1). 다시 연결할 때 취소가 열려 있으면 TRN-ORD-48로 발주보류가 된다. 반품·교환이 들어온 원 주문은 연결해도 발주하지 않는다(R376). 남은 전이와 해제의 두 세션 시험은 T277-174가 만들었다(§34). 해제하는 서버는 아직이다.

현재 API와 필요한 개정의 공백은 다음과 같다. 정책의 요구가 main API에 구현된 것으로 읽지 않는다.

| 비교 항목 | 병합 main288d6a72 API/OpenAPI draft.10 | 별도 API author 개정/개방 선행 |
| --- | --- | --- |
| updateMapping | PUT 단일 listing·applyFuture 필수 boolean·200 Listing | 새 그룹 연결은 applyFuture 필드 제거, 최초 false422·그룹 결과/원자성·확인 전제/이름 전체 표시 정의 |
| unlinkMapping | DELETE 단일 listing·200 Listing, API 효과 문구는 새 주문만 매칭 필요 | 줄 전체 parent/현재 child 퇴역·미발주 복귀/차수 제외·보호 확인과 새 결과. 이전 접수 원 응답 재생만 보존 |
| savePreparationRows·구 client | applyFuture를 담는 listing별 RowReceipt 경계 | 그룹 단위 일괄 결과·API/OpenAPI/생성 타입/웹·가져오기 client 동시 전환, 신규 구 writer 명시 오류 차단 |
| listListingConnectionRows | snapshot 안의 불투명 표시줄 ID인 읽기 전용 가산 계약 | 읽기 ID를 쓰기 capability로 쓰지 않고 인가된 전체 구성/판 복원 및 별도 그룹 쓰기 계약 필요 |

새 그룹 applyFuture 제거/최초 false422·연결 완료 상세의 인가된 대상 확인·과거 접수만 구 응답 재생/새 구 경로 차단·그룹 결과/원자성은 그 별도 API 개정판에 요구한다. API author는 이름 전체/목록 판 표시·TRN-MAP-06 명시 이름 추가·해제 영향 n건/전송 보호 전제를 API/OpenAPI/타입/웹·가져오기 client에 개정해야 한다. 기획 main 반영만으로 개방하지 않고 최종 검수·새 API/실제 DB 준비 전 해제/자동 적용/이름 추가 writer는 닫는다.

신구 소비자·보존 backfill·공개 주문서 선택판·mutation 전파·중단/전진 복구는 변경안 §7, 별도 구현 카드의 제목·입력·산출·완료 기준·선행은 [협의 인계](../db/T277-79-mapping-handoff.md)에 둔다. 과거 rule UUID/승인 사실을 보존하며 당시 상품명 근거가 없으면 미상으로 남긴다. 구 writer 차단 및 신규 parent를 우회하는 쓰기 방지 전에는 ID 없는 적용·복수 listing 기능을 열지 않는다.

이 계약의 검증 등급은 지정 문서/제약 V1이다. head2a0e81e CI의 기존 PG17 baseline 회귀 실제 실행 성공은 별도로 기록하되 DDL 없는 제안 모델/새 잠금 검증으로 확대하지 않는다. DDL·데이터·API/BE·seed/fixture·CI를 수정하지 않았고 최종 검수/계약 병합 전 의존 구현에 착수하지 않는다. 신규 모델의 실제 DB 구현·PG17 시험·운영 실행은 별도다.

### 17.5 회신 반영·끝 점검

제안7은 검수89e5ba9e의 필수4건/C안/FK를 유지하고 남은 잠금 순서 한 건을 R130 정본으로 일원화했다. #90 main20e70fdb와 지정df2157c8의 관련 정책 동치도 대조했다. 남은 선행은 새 수정 head 필수CI7잡 실제 성공·개발 총괄 같은 head 재검수·후속 DB/BE 소비 인수다. 직전89e5ba9e run50309062731의 실제7잡 성공은 새 head에 승계하지 않는다. 실제 PG17 신규 모델/잠금·seller 직렬화 성능은 후속 V2 대상이며 정본/공유 helper·계정/workflow/예산/결제는 바꾸지 않는다. 같은 브랜치에서 회신을 반영하고 원장 완료·병합·DDL·개방은 하지 않는다.

핵심 가치 점검: 상품→판매 옵션→판매처별 판매 구조 유지(P1/P2), 승인 대상은 판매자 상품의 옵션(P3), 연결 필요에서 전체 연결과 다음 동일값 적용으로 반복 작업을 줄임(P4/P7), 권한 없는 기존 연결 변경 정책은 기획에 반환, 금액/손익 정책 변경 없음(P6), 기발주 묶음 내역·snapshot 보존(P8).

<a id="18-t277-89-홈목록-snapshot-저장--r146r147"></a>

## 18. 홈·목록 snapshot 저장 — T277-89/R146·R147·R152·R153 및 T277-94/R154

일반 목록의 후속 저장/보존은 §18.8의 R163/T277-99가 추가한다. 아래 T277-89 당시의 일반 cursor 제외는 §18.8 적용 후 일반 목록의 보존 근거로 재사용하지 않는다.

### 18.1 입력·승인·소비 선행

지정 API [#83](https://github.com/tom783/sellerOrder/pull/83)·[#95](https://github.com/tom783/sellerOrder/pull/95)의 §16·17과 Q01/Q03/Q04/Q06/Q08, G09 H행/§12.4~5를 소비한다. R144 처리 대상은 [#97](https://github.com/tom783/sellerOrder/pull/97) 병합 `d7b4b75`와 직접 대조했다. R146은 B안·최초900초 비연장·서명키 없음·기존 cleanup·읽기 종류/Job 원천 및 fileKind 분리를 승인했다. R147은 만료+24시간까지410, 그 뒤 확인 불가 UUID400을 승인했다. 이 기술 승인은 오너의 정책/운영 DB 실행 승인으로 확대하지 않는다.

R152 검수 입력은 PR101 `2562656`이며 해당 head CI7잡은 성공했지만 조건부 승인이다. [API #98](https://github.com/tom783/sellerOrder/pull/98) 병합 `a9aed1dd995363e8c2081285a4533387159f54f6`는900초·24시간을 home/sales에만 적용했다. [SCR-05 조사](../db/T277-89-r152-scr05-retention-findings.md)에서 별도 승인값/기존 저장이 없음을 확인했고, **R153이 SCR-05 최초 DB asOf+900초 비연장·만료 이력+24시간 안410/뒤 확인 불가400을 새 독립 규칙으로 승인했다.** API에서 home과 공유하는 것은 최초 DB asOf 시각뿐이고 payload/token/cursor의 root·물리 수명·판별 근거·정리는 분리한다. 이 DB 구현의 단일 RR transaction/build_xid/MVCC 진단은 같은 최초 자료를 만들기 위한 내부 경계이며 새 공개 식별자/공통 MVCC API 조건이 아니다. 일반 cursor는 이번 대상이 아니다. API author의 [R153 API102](https://github.com/tom783/sellerOrder/pull/102) head `0c169c0d89449b0c35676c9043c88b6617b24f01`·병합 `f664be4698f27263828ce212fac05f92f10e2168`을 인수했다. §16/17·OpenAPI snapshotRetention·검증 기록을 직접 대조했으며 해당 head의 원격7잡 [50348490374](https://github.com/tom783/sellerOrder/actions/runs/50348490374)은 성공했다. API 선병합 조건은 충족했고 이 PR의 새 head 독립 변경분 재검수는 별도다.

**공유 경계:** homeSnapshot은 전체 처리 줄·오늘 차수·상품 구성원과 정렬 순서를 고정한다. 그 token을 들고 임의 from/to로 `listProducts`를 호출할 때 **표시 매출은 그 요청 transaction의 현재 읽기**이고 응답 asOf는 그 시각이다. 최초 home MVCC로 소급하지 않고, 새 매출 읽기로 원 snapshot의 만료를 연장하지 않는다. work_priority의 고정30일 정렬 근거·순서는 최초판을 유지한다. **salesSnapshot은 첫 요청의 표시 기간·전체 상품 행과 합계**를 같은 별도 읽기 경계에 고정한다. API.md의 이 구분과24시간 끝단 명시는 T277-90/API author 소유이며 그 개정판과 저장판을 대조한 뒤 T277-88 공급자가 소비한다. 이번 PR은 API·repository·HTTP·seed/fixture·CI를 구현하지 않는다.

### 18.2 최소 저장과 원본 경계

최초 물리 원본은 `20261219010000_read_snapshots.sql`이고 T277-94의 현재 솔트/정리는 `20261219030000_read_snapshot_fingerprint_salt.sql`이 교정한다(§18.6). 기존11개 migration을 보존하고 새8개 표를 확장한다. A안의 전체 결제 fact·원 주문 본문·수취인·암호문·q·임의 예외 JSON은 저장하지 않는다. 필요한 상품 카탈로그 표시/검색·정렬 근거와 UUID 구성원, 닫힌 숫자 집계만 보존한다. 새 키/서명·큐·cron·외부 저장소는 없다.

| 저장 | 고정 값과 불변식 | 소비/보장 경계 |
| --- | --- | --- |
| `read_snapshots` | seller/actor·visibility digest·home/sales/connection_rows의 독립 root·DB as_of/expires_at·KST 정렬30일·sales 표시기간·build_xid/MVCC 표식 | REPEATABLE READ 또는 SERIALIZABLE에서 생성. DB가 각 root의900초를 발급, 후속 UPDATE 금지. home은 최초 동일 asOf/xid/actor의 SCR token UUID와 확인된 전체 수 요약만 복사하고 FK로 연결하지 않음. source가 불완전하면 요약 수는NULL·필수 응답 조립은 기존503. as_of는 transaction 기준시각이며 MVCC 표식은 재사용 가능한 exported snapshot이 아님 |
| `read_snapshot_tokens` | 독립 home/SCR-05/product_sales UUID, cursor operation/원 token 참조·요청 지문·최초 기간/정렬·순번·scope_digest | 같은 최초 경계의 **서로 다른 root**에 발급하고 자기 root의 만료 비연장. payload 정리 뒤 root FK를 유지하고 순번만 제거(기존 분리 판1 tombstone은 예외). actor/visibility/요청의 비가역 검증값, 원 token UUID 복사·요청 digest·비민감 기간/정렬은24시간 안 범위 검사/생략 복원을 위해 보존. 원 token 참조에도 FK를 두지 않아 정리 순서를 결박하지 않음 |
| `read_snapshot_products` | 전체 product ID·카탈로그 이름/검색 키·세 정렬의 전역 순번·고정30일 work_revenue·sales 전용 display_revenue·판매 중 여부 `on_sale`, 발주 준비가 됐는지 `dispatch_ready`, 보관 여부 `archived`(NULL은 모름, §22.2) | 동일 seller product FK·각 순번 UNIQUE. home에 display_revenue를 저장하면 거부. sales 행 집계를 페이지 전에 합쳐 동일 전체 totals를 산출하고 현재 페이지 합으로 대체하지 않음 |
| `read_snapshot_tasks` | action+typed target·원천 exception/listing/job ID 전체·관련 product ID 전체·긴급/배타 category/relation·순번. 상품·판매 옵션 대상, 읽기에서 판정한 할 일의 표시, 연결 줄의 판매처·상품명·옵션 원문과 옵션 이름(§22). 배지·기한의 종류·클레임·답·송장 같은 새 홈의 값(§30.3) | 짧은 수명의 구성원 배열은 중복/NULL/다른 seller/없는 원천을 거부하며 product는 같은 snapshot에 있어야 함. 배열은 domain 관계의 원본이 아님. 다중 target→상품의 완전성/action registry는 BE가 실증 |
| `read_snapshot_dispatches/items` | 차수의 당시 상태/일시·유효 전달 fact3값·차수별 고유 item→option/product·그 차수에 남은 주문인지(`remaining`, §24.12). 넣는 상품주문은 남은 줄과, 스냅샷 기준일(한국 시간)에 전달된 줄이다 | FK·(snapshot,batch,item) UNIQUE, SKU 수/quantity 중복 가산 방지. 전달은 당시 원본과 일치해야 함. 이미 보낸 차수 포함 내역을 현재 assignment 존재만으로 자르지 않음 |
| `read_snapshot_excluded_orders` | 이번 발주에서 빠진 주문과 까닭, 들었던 차수, 할 일(§30.4) | 수는 root의 `excluded_order_count`. NULL은 확인하지 못함이며 확인된 0건이 아님 |
| `read_snapshot_connection_rows` | source/두 식별영역·정확키 digest·표시/옵션 원문·external_id 영역의 최초 external_product_id 원문(§18.7)·순번·영향 주문 수·전체 listing ID/당시 mapping_state | members는 허용 두 키만 갖는 닫힌 JSON. source/정확값/상태·중복·연결 필요 존재를 DB 대조. 원문 key를 token에 넣지 않음. 전체 대상 누락 여부·대표 최종 ID 선택·실제 검색/정렬 codec은 BE 인수 |
| `read_snapshot_coverage` | dataset별 complete/partial/uncollected·실제 기준시각/stale·선택 checkpoint/scope/operation/완료범위/성공시각 | 같은 seller FK·당시 checkpoint 값 일치. 현재 조회시각을 수집 성공시각으로 복사하지 않음. 근거 없는 complete/known0을 자동 생성하지 않으며 모든 source의 완전성 판정은 BE 책임 |

집계 JSON은 `sales_amount/supply_cost_amount/sales_less_supply_cost/unknown_amount_count/missing_cost_sale_count/cancel_count/return_count/stale`만 허용한다. 금액은 KRW 안전 정수·차액만 음수 허용, NULL은 미상이고0은 수치다. 공급가/차액의 nullable 쌍은 일치한다. 차액을 전체 매출−일부 공급가로 재계산하지 않으며 §14의 결제시점 resolver로 같은 판매 부분집합의 차액을 먼저 계산해 저장한다. 기간/asOf는 root를 재사용한다. 행과 전체 합계의 안전정수 초과 처리·null 합산·coverage는 기존 API 의미대로 공급자가 검증한다.

root와 모든 고정 자식은 **같은 build_xid**에서만 삽입하고 commit 시 해당 root의 namespace/coverage가 없으면 전체 거부한다. SCR root/payload/coverage/token을 먼저 완성한 뒤 home이 동일 최초 경계의 token/전체 수만 복사한다. 복사 뒤 집합이 달라져 전체 수가 바뀌면 commit을 거부한다. home↔SCR에는 FK/CASCADE가 없고 각 root의 삭제는 자기 payload/token만 처리한다. 이는 원천 전체를 빠짐없이 읽었다는 증명과 다르다. 기존 domain root/mutation_revision·사건/outbox를 변경하지 않는 임시 read model이며 읽기 UUID는 쓰기 capability가 아니다. 모든 표 FORCE RLS·app은 현재 seller/actor의 SELECT/INSERT만, UPDATE/DELETE는 없다. 현재 인증/필수 동의/종료/fence·활성/가림 digest의 원천 계산은 BE 공통 경계다. T277-94의 payload 제거 뒤 최소 root/가시성/솔트 및 앱 token hash SELECT 회수는 §18.6이 현재 계약이다. GUC는 그 신뢰된 서버 문맥을 전달할 뿐 인증이 아니다.

**R152 생성 경합/재시도 인수:** §12.1 정본의 writer rank/UUID 순서(상품→옵션→판매→상품주문→차수 등)는 유지한다. 생성 INSERT의 FK 검사 KEY SHARE는 상품·item 등 여러 원천을 그 반대 순서로 잡을 수 있어 writer FOR UPDATE와40P01이 나고, 고정 RR에서 참조 root가 갱신되면40001이 날 수 있다. 읽기 생성의 전체 구간에 한해 두 코드는 실패로 rollback 후 **최초 포함 최대3회(자동 재시도2회)** 새 transaction/새 MVCC에서 현재 인가부터 home/SCR 또는 sales 전체를 다시 구축한다. 같은 깨진 transaction/savepoint에 INSERT를 이어가거나 부분 집합을 재사용하지 않는다. 실패 attempt의 root·payload·token은 모두 rollback되고 commit 전 UUID/부분 응답을 발급하지 않는다. 기존 statement10초·idle5초 제한 및 HTTP 요청의 총 시간 예산을 넓히지 않으며 먼저 소진된 예산/횟수에서 기존503 TEMPORARILY_UNAVAILABLE(retryable=true)로 끝낸다. 이 상한은 snapshot 생성 전용 인수 계약이고 Job의1/2/4분·3회 제안과 다르다. 다른 제약/인가/만료 오류나 원 사용자 CAS40001→412를 이 자동 재시도로 삼지 않는다. BE 구현은 T277-88 소유이며 DB 검증은 두 코드의 실제 root 갱신 경합·전체 rollback·새 MVCC 재구축을 증명한다.

### 18.3 보존·오류·정리 결정표

| 대상/시점 | 확정 기준 | DB/BE 경계 |
| --- | --- | --- |
| 최초 집합·날짜 | DB transaction as_of·그 KST 날짜, 같은 MVCC 자료 | KST 자정/매출/할 일 갱신으로 후속 membership·순번·work30일을 다시 만들지 않음 |
| 유효 창 | home/sales는 R146, 독립 SCR-05는 **새 R153**의 `expires_at=각 최초 as_of+900초`, 연장 없음 | 현재 인가 먼저, 같은 seller/actor/namespace·visibility 및 cursor 요청지문 대조. 만료 전후 모두 범위 변경/위변조/잘못된 UUID는400 INVALID_CURSOR |
| 만료 | fresh DB clock `>=expires_at`이고 `<expires_at+86400초` | 알고 있는 같은 seller/종류의 발급 UUID는410 CURSOR_EXPIRED. cursor/snapshot 모두 전체 재조회. 임의 미발급 UUID를410으로 만들지 않음 |
| tombstone 끝 | fresh DB clock `>=expires_at+86400초` | row가 아직 남아 있어도400 INVALID_CURSOR. 유한 기록 제거 뒤 과거 발급과 미발급을 구별하지 못하는24시간 재동기화 한계이며 무기한410 보장이 아님 |
| payload 정리 | 현재 seller·만료 parent만, `(seller_id,expires_at,id)` 색인·FOR UPDATE SKIP LOCKED·호출당 parent1..1000 | home/SCR/sales의 자기 고정 자식·root의 actor/표시/생성 자료와 token 순번을 원자 제거하고 솔트가 있는 최소 root·검증 기록은 forget_at까지 유지(§18.6). scope 검증/생략 복원의 비민감 binding만 남기고 domain 자료/backfill/예외는 삭제하지 않음 |
| tombstone 정리 | 정리된 root와 기존 parent 없는 판1 token의 forget_at 도래분, seller 선두 부분 색인·별도 보존 단위1..1000 상한 | root salt와 요청/scope/binding 이력을 같은 transaction에서 CASCADE 삭제. 늦은 정리가24시간 계약을 늘리지 않음. app/일반 공개 호출에는 정리 EXECUTE 없음 |
| 읽기/정리 경합 | `so_lock_read_snapshot`이 parent FOR SHARE 후 fresh clock 재검사, 전체 페이지를 같은 transaction에서 조립 | parent 먼저 잠그는 순서를 공유. 읽기 우선이면 정리가 skip, 정리 우선의40001은 전체 읽기 rollback/retry 후410/400 재판정. 부분 목록/합계 반환 금지 |

`so_lock_read_snapshot(uuid,kind,visibilityDigest,requestDigest?)`는 저장 경계 primitive다. SQLSTATE22023은 token/범위 불일치, P0002는 올바른 범위의 기록 창 안 만료이며 HTTP 투영은 BE가 한다. 현재 세션401/403과 요청 문법을 먼저 적용한다. cursor의 request_digest에는 operation·정규화 q·from/to·salesChannel·groupBy·sort·homeFilter/task filter/scope/category·원 snapshot을 canonical하게 묶고 limit는 제외한다. 홈 표시줄(`listHomeTasks`의 `view=rows`)은 `view`·`expandDispatch`·`selectedBatchId`까지 묶은 17칸 배열을 쓴다(§18.6). sales token 자체도 첫 표시기간/정렬 지문에 결박한다. 발급 때 actor UUID/visibility/요청지문의 고정32byte SHA-256 검증값을 scope_digest로 만들며 payload 삭제 뒤에도 **범위 검증→fresh clock/만료 판정** 순서다. 새 서명키는 없고 tombstone에 원 actor UUID·visibility·q 원문을 복제하지 않는다. 요청 지문은 원문이 아닌32byte hash다.

기간/snapshot query 생략을 최초 값으로 복원해야 하므로 `so_read_cursor_binding(uuid,kind,currentVisibility)`가 현재 actor/visibility를 검증한 뒤 원 token UUID·첫 기간·정렬만 내부 BE에 제공한다. 이것은 payload/목록/성공 응답이나 새 HTTP operation이 아니다. caller는 생략된 binding을 복원하고 명시 query를 반영해 현재 지문을 다시 계산한 뒤 `so_lock_read_snapshot`을 호출한다. 바뀐 q/기간/정렬/snapshot은 만료 후에도400, 원 binding은410이며24시간 도달 후에는 binding helper 자체도400이다. 명시 query를 저장값으로 덮어쓰거나 저장된 원 요청 hash를 그대로 재전달해 범위 검사를 우회하지 않는다. 함께 보낸 token도 원 scope와 대조한다. 비민감 binding은 같은 forget_at에 삭제하므로 보존 창/수명 연장은 없다. q/token/PII를 일반 로그/이력/Referer/오류에 남기지 않는 조건과 일반 목록 cursor의 범위 제외는 유지한다.

### 18.4 Q01/Q03/Q04/Q06/Q08 조회 키 대응

| 원천/키 | 조회 조립 | 동치/결손 경계 |
| --- | --- | --- |
| Q01 `products→sale_options`, seller/현재 인가·활성 | 전체 상품 ID와 urgent/registered/work 순번 고정→검색/필터·home task/dispatch product membership→페이지 | 상품명 정규화·NFC/Unicode scalar와 최종ID 정렬은 API §16. DB locale로 대체하지 않음. "활성"은 일반 상품 목록·나머지 N·판매 현황의 조건이다. 먼저·남은 할 일은 활성 상품에 더해 보관한 상품의 주문이 걸린 할 일도 센다(§22.3). today_dispatch의 모집단은 아래 Q06의 차수에 포함된 상품주문(R203·R216, DEC-046)이라 보관한 상품도 나온다(§22.5). 새로운 from/to의 표시 매출은 요청시점 현재 읽기이며 고정순서와 별도 |
| Q03 `sales_listings`의 seller/source·외부ID 유무별 원문 정확키 | 전체 구성원→발견됨/제안있음 존재→전체 표시줄/수·순번, 최초 경계만 home과 같은 독립 SCR-05 root/token | 재확인필요-only는 SCR-05 수에서 제외하되 홈 처리 줄은 현재 처리 근거에 따라 포함. 저장행수/페이지길이를 전체 줄수로 쓰지 않음 |
| Q04 `orders.paid_at/ordered_at`, item의 원 매출/확정취소·반품·재발송·§14 공급가 resolver | home listProducts 표시기간은 현재 읽기. sales root는 최초 기간 전체 상품별 Revenue와 전체 totals 고정 | 미연결/현재 목록 밖 거래는 Dashboard seller 합계와 sales totals 범위가 다를 수 있음. 원 거래 사본·최신 공급가 소급 없음 |
| Q06 `purchase_orders→po_lines/po_assignments/po_exclusions`, seller/batch/item | 취소/이월/제외 predicate·freeze를 함께 적용→차수별 고유 item·관련 전체 product/option→**차수 모집단**(한국 시간): ① 아직 안 보낸 차수(`delivered_at`이 없거나, 다시 보내다 실패해 `전달실패`인 차수)는 예정일이 오늘이거나 지났고 상품주문이 하나 이상인 것. 며칠 밀려도 예정일 그대로 넣는다 ② 보낸 차수는 예정일이 아니라 `delivered_at`이 오늘인 것(다시 보내다 `전달실패`가 된 차수도 앞선 전달이 유효하면 보냄을 유지한다. ①과 겹치면 한 번만 읽는다) ③ 예정일이 내일 이후인 안 보낸 차수는 수에 넣지 않고 날짜와 함께 보일 때만 읽는다 ④ 자체 출고(`channel_snapshot='self'`)는 언제나 뺀다. 취소한 차수는 ①과 ③에서 빼고, 오늘 전달된 사건이 있으면 ②에는 넣는다(R303). 판정은 닫은 전이의 번호가 아니라 전달된 사건이 있는지로 한다. 두 수를 세는 법은 §24.12다 | 현재 배정이 종료/변경돼도 오늘 보낸 내역을 잃지 않음. 넣는 상품주문은 남은 줄(§23.1)과 스냅샷 기준일에 전달된 줄이다. 어제까지 전달됐고 지금 `전달실패`인 차수에는 남은 줄만 넣는다. 상태명 대신 delivered_at/delivery_attempt_id/delivery_evidence_event_id의 현재 유효 성공을 사용. 재전송 대기 중 이전 유효 성공 유지. 자체 출고는 `delivered_at`이 없어 확인완료 뒤에도 안 보낸 차수처럼 보이므로 ④를 상태가 아니라 전달 경로로 가른다. 경로를 모르는 차수는 보낼 발주로 세지 않고 저절로 나간다고도 하지 않는다(§24.3). 지금 서버는 오늘 예정인 차수만 읽으므로 이 줄에 맞추는 일이 남았다 |
| Q08 typed cause+모든 `exception_targets`→item→option→product | R144 차수(무응답·카톡 전달·업로드 사람확인초과), item(품절·필수칸·송장·반영·취소출고), claim의 현재 행동 한 줄 | 같은 action+target 하나, 전체 근거의 상품 합집합·긴급 하나라도 그 줄 전체 긴급. 기존 getDashboard는 예외ID 수를 그대로 사용하며 Home 처리줄 수로 덮어쓰지 않음 |
| 수집지연 `exceptions.cause_domain=connection/cause_id/read_operation_kind` | 정확 enum `order.collect/claim.read/product.list`; 열린 UNIQUE(seller,connection,readKind), Job opening2/resolving1 근거, execution_scopes.connection_id→checkpoint(scope,operation) | 기존 §12.5 저장을 재사용. 상품에 가짜 귀속 없음·connection×readKind마다 한 줄. Job 성공 한 건/현재시각만으로 전체 수집 complete를 주장하지 않음 |
| 연결×작업 종류 | 해당 예외의 typed Job 원천→jobs.connection_id/kind. 저장 task는 source job/예외의 결박을 대조 | 원천 없는 기존 예외의 종류를 최근 Job/설정 첫 값으로 추정하거나 backfill/삭제하지 않음. 근거 부족은 coverage 결손으로 기록. 업로드 차수 대상과 판매처 작업 종류 대상을 혼동하지 않음 |
| 파일 양식 변경 | **R146의 임시 한계: 연결 단위 한 줄**. 기존 예외 연결 원천만 사용 | R144 목표는 연결×fileKind이나 정본 enum/parser 매핑 없음. file_assets.purpose/Import.kind/파일UUID로 대신하지 않음. 새 fileKind DDL은 없고 T277-91(본 PR 병합 뒤)에서 정책/정본/저장 수렴 |

### 18.5 비용·호환·이관·검증

저장량은 전체 거래 이력 수에 비례하지 않고 상품·처리 줄·그 전체 근거 ID·차수 포함 item·SCR-05 구성원·요청한 sales 상품 수에 비례한다. 작은 배열은 별도 source/product link 표 세 개와 단독 cursor/tombstone 표를 줄인 비민감 불변 projection이며, mutable 도메인의 원본 관계를 대체하지 않는다. 요청별 재사용·cursor 발급 수에 따른 tombstone24시간 증가와 인덱스/WAL·VACUUM 비용은 여전히 있다. 실측은 [검증](../db/T277-89-snapshot-verification.md), 대안/가정은 [설계](../db/T277-89-snapshot-design.md)에서 분리한다. 전체 도메인 쿼리/운영 분포 성능은 T277-88 인수다.

이전11판 데이터·함수 OID/ACL·schema history를 보존하는 expand다. 과거 cursor/예외/Job/fileKind를 추정 이관하지 않고 새 기능의 첫 발급부터 적용한다. 신구 앱 공존은 구 reader가 새 표를 사용하지 않는 범위에서 가능하다. 같은 SHA migration/schema/type·DB 검증 후 API author 개정판 대조→T277-88 공급자/기존 cleanup 소비→현재 권한/가림/경합/HTTP 검증→기능 개방 순서다. guard만 먼저 병합하고 실제 저장을 후속에 미루지 않는다. down은55000으로 거부하며 소비 중지/구 reader 복귀와 forward 교정으로 복구한다. 운영 credential·배포·DB 실행은 별도 승인 뒤 DevOps 소유이며 이번 작업에서 하지 않는다.

### 18.6 T277-94 솔트·요청 재해시 고정 계약 — R154

기준은 [PR101 최종 승인/R154](https://github.com/tom783/sellerOrder/pull/101#issuecomment-7848772658), 병합 `6946765a20c040e533083a799685237d3c819174`다. 솔트의 정확한 저장·생성·함수판은 이번 DB 작성 제안이며 **공동 PR의 개발 총괄 독립 DB 검수 전**이다. 공개 API DTO·900초·만료+24시간·400/410·SCR 독립 보존은 유지한다. 기존12개 SQL은 [고정 입력/checksum](../db/evidence/T277-94-inputs.json)과 동일하고 새13판 `20261219030000_read_snapshot_fingerprint_salt.sql`만 적용한다.

#### 저장·발급·함수판

| 위치 | 정확한 타입·책임 |
| --- | --- |
| `read_snapshots.request_fingerprint_salt` | PostgreSQL `bytea`, **판2 정확히32바이트**, pg/Kysely 반환 `Buffer`; hex/base64 문자열을 저장하지 않음. BE writer가 각 root INSERT 전에 Node `randomBytes(32)`로 생성. home/SCR/sales root마다 별도 호출. root 재사용·후속 cursor에서는 원 솔트를 사용하고 재발급하지 않음. 환경변수·키·pgcrypto 추가 없음 |
| `request_fingerprint_version` | root와 token의 PostgreSQL `integer`, pg `number`. 기존 행=1, 신규 root=2. root 기본2·INSERT guard가2와32바이트 필수 검증; token은 guard가 root 판을 복사. caller의 임의 token 판은 신뢰하지 않음 |
| `read_snapshots.forget_at` | `timestamptz NOT NULL`, pg `Date`. DB INSERT guard가 `expires_at+86400초` 발급. `payload_purged_at`은 내부 nullable `timestamptz`/`Date|null`; 둘 다 writer 직접 지정/변경 대상 아님 |
| 불변/재사용 거부 | root salt·판·만료·forget UPDATE 금지, 새 NULL/누락/0·31·33바이트 거부. salt 부분 UNIQUE로 같은32바이트의 다른 root 재사용 거부. DB는 CSPRNG 호출 사실/통계적 무작위성을 판별하지 못하므로 생성 책임은 BE에 있음 |

솔트 발급용 새 SQL 함수는 없다. BE의 `import { randomBytes } from 'node:crypto'; const salt = randomBytes(32);`를 기존 RR 생성 transaction의 `INSERT INTO read_snapshots(seller_id,actor_user_id,kind,visibility_digest,request_fingerprint_salt,display_from,display_to,connection_token_id) ... RETURNING id,as_of,expires_at,forget_at,work_from,work_to,request_fingerprint_salt,request_fingerprint_version`에 전달한다. home의 connection token·sales 기간 등 기존 조건은 그대로다. salt 생성 실패/잘못된 쓰기는 전체 생성 실패로 처리하고 임의 고정값·UUID·시간·일반 PRNG로 대체하지 않는다. root·자식 commit/생성 재시도 계약은 §18.2를 따른다.

고정13판의 DB 서명은 다음과 같다. **binding에는 저장 request/scope hash가 없다.**

```sql
so_read_cursor_binding(
 p_token_id uuid, p_kind text, p_visibility_digest bytea
) RETURNS TABLE(
 scope_token_id uuid, period_from timestamptz, period_to timestamptz, sort text,
 request_fingerprint_salt bytea, request_fingerprint_version integer
);
so_lock_read_snapshot(
 p_token_id uuid, p_kind text, p_visibility_digest bytea,
 p_request_digest bytea DEFAULT NULL
) RETURNS TABLE(snapshot_id uuid, as_of timestamptz, expires_at timestamptz, after_position bigint);
so_cleanup_read_snapshots(p_limit integer) RETURNS integer;
```

binding 인자는 요청으로 받은 불투명 UUID·그 endpoint의 고정 token kind·**현재** 인가/활성/가림에서 만든32바이트 visibility다. 현재 seller/user는 신뢰된 transaction GUC다. `p_kind`는 token의 kind이며 HTTP operation과 구분한다(`product_sales` namespace의 HTTP operation은 `listHomeProductSales`). binding은 현재 actor/visibility·종류·seller·forget을 검사한다. root namespace도 호출 가능하며 `scope_token_id`는 cursor의 원 namespace UUID 또는 namespace 자신의 UUID다. 기간/정렬은 대상이 없으면 NULL, salt는 판2 Buffer32/판1 NULL, 판은 number1/2다. NULL 처리와 namespace의 요청 지문 부재를 혼동하지 않는다. `home`/`listing_connection_rows` namespace 자체는 기존대로 lock의 request=NULL이다.

#### 판2 요청 바이트·검사 순서

요청 지문은 홈 표시줄(`view=rows`, 아래 17칸)을 빼고 모두 아래 **14칸 고정 배열**의 `JSON.stringify` 결과를 UTF-8로 인코딩한다. 배열은 문자열/정수2/JSON null만 포함하며 undefined·객체·임의 속성 순서·공백 삽입은 없다.

```text
["sellerOrder.read-request",2,operation,scopeToken,q,from,to,salesChannel,groupBy,sort,homeFilter,filter,scope,category]
request_digest = SHA256(
 UTF8("sellerOrder.read-request.v2") || 0x00 || salt의 원시32바이트 || UTF8(배열 JSON)
)  // 반환/저장 Buffer32; hex 문자열을 hash에 넣지 않음
```

- `operation`은 현재 HTTP operationId다. `scopeToken`은 해당 cursor가 결박된 원 namespace UUID의 소문자 표기다. 최초 `product_sales` namespace 지문만 null로 두어 자기 UUID 발급 전 순환을 피한다. `listHomeProductSales` 후속 cursor에는 sales namespace UUID를 넣는다. home/SCR namespace의 지문은 NULL이며 그 후속 cursor는 각각 home/SCR UUID를 넣는다.
- `q`는 해당 endpoint가 허용할 때 현재 요청에서 기존 API의 앞뒤 공백 제거→NFC→Unicode 기본 소문자 변환을 적용한 값이다. 생략은 null, 명시 후 정규화된 빈 값은 기존400 BAD_REQUEST다. 현재 q를 저장하지 않으며 q 생략을 과거 검색어로 복원하지 않는다.
- `from/to`는 해당 endpoint에 적용되는 실제 기간을 UTC `Date.toISOString()`의 밀리초 포함 Z 형식으로 통일한다. 기존 API parser/기간 검증·timestamp 정밀도 경계를 먼저 소비하고 유효하지 않은 구간을 잘라 맞추지 않는다. 최초 기본 기간은 DB root 값, 후속에서 생략된 쌍만 binding의 최초 기간을 복원한다. 명시 기간을 저장 기간으로 덮어쓰지 않는다.
- `sort`는 상품/sales 읽기의 실효 정렬(`urgent_first` 기본 포함), 그 밖은 null이다. `salesChannel/groupBy/homeFilter/filter/category`는 현재 endpoint의 허용·검증된 값을 넣고 미지정/비대상은 null이다. task `scope`는 실효 기본 `all` 또는 `unrelated`, 그 밖은 null이다. 이 배열이 새 필터/기본값을 승인하는 것은 아니다. 함께 보낸 snapshot은 binding UUID와 대조하고, 명시한 sort는 저장 sort보다 우선해 지문 불일치를 드러낸다. sort 생략 시 기존 연속 페이지의 최초 sort만 복원한다.
- seller/actor/현재 visibility는 기존 scope_digest와 GUC 검사에 별도 결박되어 있다. cursor 자신·limit·after_position·현재 시각은 요청 배열에서 제외한다. 다른 limit는 같은 모집단의 페이지 크기만 바꾼다.

**홈 표시줄의 17칸 배열(R341·R342).** `listHomeTasks`의 `view=rows`에만 쓴다. 바깥의 SHA-256 식은 위와 같고 배열만 다르다. 표시줄의 cursor가 `view`, `expandDispatch`, `selectedBatchId`에도 묶이게 하기 위해서다. 14칸을 그대로 쓰면 펼침이나 선택한 발주서를 바꿔도 cursor가 통과해 줄이 빠지거나 겹친다.

```text
["sellerOrder.home-task-rows",1,operation,scopeToken,q,from,to,salesChannel,groupBy,sort,homeFilter,filter,scope,category,view,expandDispatch,selectedBatchId]
```

| 칸 | 값 |
| --- | --- |
| 1 | `"sellerOrder.home-task-rows"` |
| 2 | 정수 1. 이 배열의 판 |
| 3~14 | 14칸 배열의 3~14번째와 순서와 정규화가 같다. `filter`를 생략하면 `"all"`이다. 13번째 `scope`만 다르다: 표시줄은 `scope`를 받지 않으므로 null이고 `"all"`로 채우지 않는다 |
| 15 `view` | `"rows"` |
| 16 `expandDispatch` | 문자열 `"true"` 또는 `"false"`. 생략은 `"false"` |
| 17 `selectedBatchId` | 소문자 UUID. 생략은 null |

- **기존 14칸은 바이트까지 그대로다.** `view=tasks`를 적은 것과 생략한 것은 같은 14칸이다. 이미 내준 14칸 cursor는 원래 목록에서 계속 쓰인다.
- **판이 둘이다.** 배열 안의 1은 표시줄 배열의 판이고, `request_fingerprint_version` 2는 salt 방식의 판이다. 뒤에 칸이 늘면 배열의 판만 올린다. DB는 32바이트를 비교만 하므로 표, 함수, token의 kind(`listHomeTasks`)는 바뀌지 않는다.
- 고정값. salt는 `00`부터 `1f`까지의 32바이트, `scopeToken`은 `11111111-1111-1111-1111-111111111111`이고 표에 없는 칸은 null이다.

| 입력 | 지문 |
| --- | --- |
| `filter` 생략, `q` 없음, 펼침 생략, 선택 없음 | `dacfa8e2a89f527c3011533a331343a4d9a46e43b19aa5b1ef04bbed4b66cdcb` |
| `filter=urgent`, `q=상품`, 펼침 `true`, 선택 `22222222-2222-4222-8222-222222222222` | `be1cfb319e8b8da06d547943e94c3aa38fb5b0f18630d7e8e74308610f8c2ca0` |

이 배열을 만드는 서버와 시험은 T277-132의 몫이다.

BE는 같은 transaction에서 **현재 인증/동의/종료·인가와 요청 문법 → binding 조회 → 생략만 복원·명시 snapshot 일치 검사 → 현재 q/필터를 포함한 배열 정규화 → 반환 salt/판으로 새 SHA-256 계산 → 그 새 Buffer를 so_lock_read_snapshot에 전달 → 잠긴 payload로 페이지 조립** 순서를 고정한다. SQLSTATE22023은400 INVALID_CURSOR, 정당한 범위의 P0002는410 CURSOR_EXPIRED이며 HTTP 투영은 BE 소유다. lock은 scope를 먼저 검사하고 parent FOR SHARE 뒤 fresh clock을 재검사하므로 정리와 경합한 뒤에도 정당 만료는410이다. RR40001 전체 재시도와 생성40P01/40001 상한은 §18.2를 따른다.

`read_snapshot_tokens`의 앱 table SELECT는 회수하고 허용 열만 column SELECT한다. request_digest/scope_digest와 `SELECT *`는42501이다. binding/lock은 owner 고정 search_path의 SECURITY DEFINER이며 앱은 EXECUTE만 갖는다. **DB는 전달 hash가 현재 HTTP 요청에서 계산됐는지 증명할 수 없다.** 따라서 저장 hash 재전달을 금지하는 BE 코드와 실제 HTTP 회귀가 필수이며 이 DB 시험으로 인수 완료 처리하지 않는다. salt는 비밀 키가 아니며 snapshot 간 같은 검색어 지문/사전 계산 재사용을 분리한다. salt와 hash를 모두 얻은 공격자의 개별 짧은 문자열 대입까지 막는 암호화 보장으로 주장하지 않는다.

#### payload·가시성·forget 경계

만료 정리에서는 각 독립 root의 모든 payload 자식(차수 item 포함)을 지우고 token.after_position을 NULL로 만든다. root의 actor_user_id/visibility_digest·work/display 기간·home↔SCR 복사 참조/수·build_xid/MVCC도 NULL로 지운다. 최소 root에는 **id/seller/kind/as_of/expires_at/forget_at·salt/판·payload_purged_at**만 남는다. token은 같은 root FK와 요청/scope 검증 hash·원 namespace UUID·비민감 기간/정렬을 같은 forget_at까지 유지한다. 새 salt 사본 표/열·원 q·원 actor/가림 복제는 없다.

가림 원천을 지운 root와 그 token은 기존 actor RLS에서 앱 직접 SELECT로 보이지 않는다. binding은 현재 actor/visibility의 scope_digest를 검증한 뒤 salt·비민감 binding만 내부 반환하므로 정리 후에도 **현재 요청으로 재해시→변경 범위400/정당 범위410**을 유지한다. payload/성공 페이지는 반환하지 않고 HTTP·로그·응답 DTO에 salt/hash/내부 판을 노출하지 않는다. fresh DB clock이 `>=forget_at`이면 정리 지연 여부와 무관하게 helper/lock 모두22023이다.

`so_cleanup_read_snapshots(1..1000)`은 seller별 expiry 색인에서 parent FOR UPDATE SKIP LOCKED로 최대 limit개의 미정리 payload를 처리한다. 별도 forget 단계는 정리된 root와 **기존 parent 없는 판1 token** 후보를 SKIP LOCKED로 고르고 합계 최대 limit개의 보존 단위를 지운다(두 후보별 잠금은 최대2×limit). root 삭제는 FK CASCADE로 같은 root의 모든 token·요청 hash·scope/binding 기록을 **같은 transaction**에서 삭제하므로 salt와 판별 이력이 함께 사라진다. 반환 정수는 각 단계 처리 단위 합이며 token 개수/공개 업무 집계가 아니다. home/SCR root 사이 FK는 없고 한쪽 정리가 다른 쪽 salt/payload를 지우지 않는다. 정리 실행 주체/권한과 기존 cleanup 운영 접점은 유지한다.

#### 이관·혼합판·적용/중단/복구

기존12판의 live root·token과 이미 분리된 tombstone에는 판1을 표시하고 원 hash·발급 시각·forget_at을 그대로 보존한다. 기존 root salt는 NULL이다. 원 q가 없으므로 솔트를 임의 backfill해 기존 unsalted hash가 보호됐다고 주장하거나 hash를 재작성하지 않는다. 판1 root의 유효 창 안 새 cursor도 원 판1 codec으로만 발급하며 guard가1을 복사한다. **신규 root의 판1/NULL 솔트 INSERT는 거부**한다. 판1 helper는 salt=NULL/판1이며 기존 writer의 canonical codec으로 현재 요청을 다시 계산해야 한다. 그 codec을 소비하지 못하는 새 reader를 혼합 개방하지 않는다. 실제 기존 provider가 없고 행0인 환경도 반드시 사전 집계로 확인하며, 과거 root/분리 token이0이라는 추정을 배포 조건으로 쓰지 않는다. 기존 수명 후 남는 판1 기록도 똑같은24시간 판별·정리 규칙이다.

적용은 승인 history12/checksum·backup/실행 신원/PG17.12 대조 → 조회 발급 writer/cleanup drain → 같은 SHA13판 migrate → schema/security/type 대조 → 새 writer32바이트·판별 reader/binding6열·현재 요청 재해시/ACL 소비와 실제 HTTP 회귀 → 조회 개방/cleanup 재개 순서다. 구 reader는 새 판2 지문을 만들지 못하고 구 writer는 salt를 주지 않으므로 **구/new 공급자의 무조율 동시 발급은 지원하지 않는다**. 새 공급자 개방 전 reader/writer/cleanup을 한 묶음으로 전환한다. 기존 domain writer·API DTO는 변경하지 않는다.

13판은 같은 transaction의 열 추가/기존 root forget_at 계산·제약 validation·색인/FK/함수/ACL 교정이다. ALTER TABLE lock과 root UPDATE/색인 비용이 있고 무잠금 이관이 아니다. lock5초/statement60초, timeout/잘못된 기존 행/checksum·history/ACL drift면 전체 rollback·발급 중단 유지·조사한다. 실패한13판을 부분 적용으로 기록하거나 병합된 SQL을 고치지 않는다. down은55000으로 거부한다. 개방 뒤 오류는 조회 공급자 닫기→확장 schema 유지→새 versioned 교정으로 복구하며 솔트·기록 수동 삭제/재생성으로 우회하지 않는다. 운영 실행은 오너 승인 후 DevOps 소유다.

구현·명령·실패 이력·DB/HTTP 경계는 [T277-94 검증 및 BE 인계](../db/T277-94-snapshot-salt.md)에 기록한다. 공동 PR의 같은 head CI7잡과 개발 총괄 독립 DB 검수는 별도 최종 관문이다.

### 18.7 T277-96 SCR-05 identity 원문 고정 — R159

승인 입력은 PR101 병합 `6946765a20c040e533083a799685237d3c819174`의 API §16 `ListingConnectionIdentity`와 R159 다섯 조건이다. 선행 작성판은 T277-94 `4635a2c451cd2f6d76bebbd8efb487cf50d53794`이고, 원본13판을 보존한 별도14판 `20261219040000_read_snapshot_connection_identity.sql`로 확장한다. 정책·응답 필드·두 식별 영역·최초900초와 만료+24시간을 바꾸지 않는다. 저장·DB 시험 결과와 BE 인수 경계는 [T277-96 검증 및 인계](../db/T277-96-snapshot-identity.md)에 둔다.

| 값 | 신규 producer 입력·저장 | 동일 snapshot reader |
| --- | --- | --- |
| `key_domain=external_id` | `read_snapshot_connection_rows.external_product_id text COLLATE "C"`에 최초 transaction의 대표 listing 원문을 그대로 명시 입력. NULL/누락·가짜 값·trim/NFC/대소문자 변경을 guard가 거부 | `identity.kind=external_product_id`, `externalProductId`는 이 payload 열, `productNameRaw=null`. 현재 listing을 JOIN해 원문을 복원하지 않음 |
| `key_domain=raw_name` | 같은 새 열에 NULL. 기존 `display_product_name`에 대표 listing 상품명 원문을 보존 | `identity.kind=product_name`, `externalProductId=null`, `productNameRaw=display_product_name` |
| 옵션 | 기존 `option_text text NOT NULL` 그대로. 최초 원천 대조와 구성원 정확키 검사를 유지하며 새 열은 만들지 않음 | `optionText=option_text`. 현재 `option_text_raw`를 읽지 않음 |

새 열의 SELECT는 `string|null`이다. 기존 external_id 행은 원문이 없고 raw_name은 정상적으로 NULL이므로 nullability를 숨기지 않는다. INSERT persistence 타입은 `string|null` 명시 입력, UPDATE는 `never`이며 DB guard도 변경/늦은 추가를 거부한다. 신규 external_id에는 빈 문자열·공백도 원천에 실제 있으면 유효한 원문이다. 외부 ID NULL과 빈 문자열을 합치지 않는다. 옵션 NULL은 거부하고 빈 문자열·공백·대소문자·NFC/NFD를 분리한다. raw_name 상품명과 external_id 원문이 같아도 별개 영역이며 source도 분리한다. 바이트 정확 대조를 위해 SCR-05 원천/구성원 문자열 비교에 C collation을 명시한다. API에 새 정규화 규칙을 만들지 않는다.

최초 root와 payload는 기존 build_xid/RR 또는 SERIALIZABLE 경계에서 생성한다. producer는 같은 transaction에서 인가된 전체 구성원·최종 대표 listing을 읽고 원문을 입력하며, guard가 대표/모든 구성원의 source·domain·원문·옵션·mapping_state를 대조하고 key_digest를 직접 계산한다. 원천 external_product_id/option_text_raw/product_name_raw가 나중에 바뀌어도 payload와 snapshot 순서는 수정하지 않는다. 대표 FK는 원문 고정의 대체물이 아니다.

원문은 이 payload의 external_id 영역에만 추가한다. root·token·scope/request digest·tombstone·members에 원문 사본을 추가하지 않는다. 기존 RLS/현재 seller·actor 및 lock의 현재 visibility 검사와 SELECT/INSERT 권한을 유지한다. 만료 cleanup의 기존 payload DELETE가 새 원문 열도 제거하며 최소 root의 salt/판과 비민감 token 이력만 forget_at까지 남는다. binding6열·lock4열 서명/잠금/신선한 시각 판정·salt 발급/판·scrub 허용 UPDATE·forget CASCADE는13판과 같다.

SCR-05의 잘못된 INSERT에서 PostgreSQL CHECK/NOT NULL의 실패 tuple 상세가 새 원문을 복제하지 않도록 id/domain/position/waiting count·구성 JSON 형태를 BEFORE guard에서 먼저 거부한다. 구성원 UUID cast 등 그 분기의 예외는 SQLSTATE를 유지한 일반 메시지로 다시 던져 원 입력 상세를 제거한다. 기존 PK/UNIQUE/FK에는 외부 원문 열을 넣지 않는다. 이 조치는 arbitrary SQL 구문/typed parameter 변환 이전 오류나 애플리케이션의 SQL/parameter 로깅을 가려 주지 않는다. BE는 parameterized query를 사용하고 원문/DB error 객체/detail/parameter를 일반 로그나 HTTP 오류에 복사하지 않는다.

기존 행은 **backfill하지 않는다**. 기존 external_id payload의 NULL을 현재 원천값으로 채우거나 빈값·raw_name으로 해석하지 않는다. 신규 producer는 이 열을 반드시 채운다. 운영 순서는 SCR-05 발급 drain·중단 → 14판 적용 → 새 writer/reader 배포 → 살아 있는 snapshot 중 key_domain='external_id' AND external_product_id IS NULL이0건인지 승인된 전역 읽기 신원·개방 scope로 확인(남으면 최초900초 자연 만료와 기존 cleanup 뒤 다시 확인) → reader 개방이다. 14판 적용 뒤 원문 없는 구 writer INSERT는23514로 실패하므로 구 writer 발급을 다시 열지 않고0건 관문 전 신규 reader도 개방하지 않는다. 실제 원문 미조회 SQL·RLS/신원·scope·출력 해석·운영 미실행 증거는 [운영0건 관문](../db/T277-96-snapshot-identity.md#c1-운영0건-관문--실제-운영-미실행)에 둔다. 만료/forget 시각을 당기거나 연장하지 않고, 만료 token의 기존410/그 뒤400을 유지한다. raw_name 기존 payload의 NULL은 정상이나 전체 snapshot에 원문 없는 external_id 행이 있으면 새 reader에 부분 인수하지 않는다. 이 전환 조건과 HTTP 회귀는 BE/DevOps 인수이며 DB가 새 공개 오류 응답을 정하지 않는다.

공동 PR 인수는 T277-94 네 작성 커밋 → 이14판/같은 schema·security·type → 후속050000의040000 SCR-05/UPDATE 사슬·생성 타입/identity 검증 보존 → 같은 최종 head의 BE C2/C3 HTTP·원격7잡 성공 → 독립 DB 판정 최종 인수 순서이며 실제 운영 실행과 구별한다. 승인된 운영 적용/개방은 위 R167의 drain·중단 → 14판 적용 → 새 writer/reader 배포 → 살아 있는 원문 누락0건 확인 → reader 개방 순서로 한다. 별도 guard 선병합·독립 DB PR 병합은 하지 않는다. 후속 T277-99는 이 최종 고정판 다음 `20261219050000`에서 이어받으며14판을 재작성하지 않는다. 열 추가는 nullable/default 없음·무보충이지만 ALTER TABLE 잠금은 필요하다. lock5초/statement60초와 transaction 원자성을 유지하며 history/checksum/원천/ACL drift 또는 timeout이면 rollback 후 발급 중단 상태로 원인을 조사한다. down은55000으로 거부하고 확장 schema 유지·공급자 중단·새 versioned forward 교정으로 복구한다. 운영 실행/backup restore/병합/배포는 이번 작성 범위가 아니다.


### 18.8 T277-99 일반 상품 목록 최초판 고정 — R163

입력은 승인 main6946765·API §16 f664be4, R146/R153/R163, T277-94 최종4635a2c 및 T277-96 최종 원격f3262ba다. 조정자가 정한 순서대로 기존14개 migration을 보존하고 `20261219050000_product_list_snapshots.sql`을 추가한다. API §16 일반 cursor의 “기존 보존 창 재사용/새 TTL 없음” 교정과 실제 reader/HTTP는 풀스택 소유이며 같은 공동 PR103에서 인수한다.

일반 `listProducts`는 `read_snapshots.kind=products`의 별도 root를 쓴다. 최초 같은 REPEATABLE READ/SERIALIZABLE에서 상품 집합·세 sort의 전역 순번·이름·work30일 매출·긴급/할 일 수·요청 from/to 표시 매출을 `read_snapshot_product_list_items`에 고정한다. `todo_count/urgent_count`는 bigint NOT NULL·비음수, pg/TS SELECT는 string이고 Kysely는 ColumnType<string,string,never>다. 두 수를 현재 예외 집계로 보충하지 않는다. `work_revenue/display_revenue`는 NOT NULL·기존 닫힌8키 집계 JSON이며 미상null·unknown_amount_count와 부분 금액 의미를 유지한다. 모든 고정 자식은 root와 같은 build_xid에서만 추가되고 UPDATE/늦은 추가를 거부한다. 같은 seller product FK·root FK CASCADE·상품/각 순번 UNIQUE·FORCE RLS·app SELECT/INSERT만 허용한다. 기존 home/sales의 payload에0을 추정 보충하지 않는다.

products root도 home과 같은 최초 SCR 검증 분기를 사용한다. 먼저 완성한 독립 connection_rows root/token의 seller·actor·visibility·as_of·build_xid와 종류를 대조하고, connection_rows coverage가 모두 complete일 때 전체 줄 수를 복사한다. 불완전 근거는 NULL이며0을 만들지 않고 BE는 기존503으로 조립 실패를 처리한다. commit에서 원천 token/coverage/전체 수를 재대조한다. `connection_token_id uuid`와 `connection_row_count bigint`는 같은 최초판 요약만 복사하고 SCR/home과 FK를 두지 않는다. 일반 root의 payload scrub 때 두 열도 삭제한다. 후속 일반 cursor는 root의 이 요약 token/asOf/수를 그대로 사용한다. 홈은 기존 현재 요청 표시 매출 계약을 유지한다.

namespace는 내부 `product_list`, cursor operation은 기존 `listProducts`다. namespace UUID를 먼저 만들고 canonical scope에 그 UUID를 넣은 최초 salted 요청 digest를 namespace와 cursor에 결합한다. DB는 일반 cursor의 원 namespace/root·최초 기간·sort·digest를 대조하고 다른 operation/범위 변경을 거부한다. home cursor의 기존 home namespace와 요청시점 표시 매출은 바꾸지 않는다. 생략 query는 기존 binding6열로 복원한 뒤 현재 명시 query를 유지해 재해시하고 lock4열 primitive를 호출한다. 전용 payload의 허용 sort별 position>after ORDER BY position LIMIT limit+1을 같은 transaction에서 선택하며 새 stored page 함수는 없다. 자세한 서명/순서는 [인계](../db/T277-99-product-list-snapshot.md)에 있다.

일반 root/token/cursor의 수명은 최초 DB as_of+정확히900초·무연장이다. expires_at부터 forget_at=expires_at+86400초 미만의 올바른 범위는410(P0002), 범위 변경은400(22023), forget_at 이상은 row 잔존 여부와 무관하게400이다. 기존 salt32/판2·현재 actor/visibility·binding·범위 먼저/parent FOR SHARE/fresh clock·cleanup SKIP LOCKED/상한·scrub/forget CASCADE를 유지하고 전용 payload만 purge에 추가한다. home root 삭제/정리·새 매출 읽기·페이지/lock으로 일반 root 수명이나 payload를 바꾸지 않는다.

신규15판/업무108표의 빈 DB·직전040000판 이관·실제 PG 불변식/권한·수명/정리·home 독립·두 count/표시 매출/요약 안정성을 검증하고 schema/security/type을 PG17 catalog에서 생성한다. 구14판 source/guard의 SCR 원문 정확 비교·오류 정제와 type generator 특례는 보존한다. API/BE 실제 주문/예외 변경 사이 페이지·summary 회귀, 독립 DB/API 검수·동일 head 원격7잡은 별도 인수다. guard만 먼저 병합하지 않는다. 적용/실패 중단/되돌리기 및 실제 실행 결과는 같은 인계 문서의 최종 기록을 따른다. 운영 DB 실행·병합·배포는 하지 않는다.

## 19. 판매자↔판매자 거래 연결·양방향 이행·기초 수불/재고 계약판 (T277-106·T277-107, DEC-043)

> 변경 이력: 2026-12-21 · 데이터베이스 설계 · 기준 main `5809c5c`(기획 PR #112·#116·#117 병합판: DEC-043·DEC-039 개정·DEC-017·042·011·027, BR-020·BR-021) · draft.19 제안. §19.1~19.15는 T277-106(거래 연결), §19.16~19.24는 T277-107(수불·재고)이다. 2026-12-21 교차 검토 1회차 반영(R176)은 §19.25, 교차 검토 2회차 반영(R178, API PR #119 `ad456b4`)은 §19.25.1·19.25.4·19.25.10~19.25.12와 §12.1·§19.6·§19.18·§19.19 해당 문장이다. 등급 2 반려 반영(R179, 기준판 main `45a3d80` 기획 PR #120의 BR-020·BR-021 R180 보강)은 §19.26과 §12.1·§19.1·§19.4·§19.6·§19.7·§19.18·§19.19·§19.25.1·§19.25.6·§19.25.9·§19.25.11·§19.25.12 해당 문장이다. 아래 새 이름은 모두 **신규(migration 예정)** 논리 명칭이며 실제 DB 객체가 아니다. schema.sql·migration·ORM·API.md·openapi.yaml은 이 판에서 바꾸지 않는다. T277-108 API 교차 확인과 개발 총괄 등급 2 검토 전이며 migration·운영 실행 완료를 뜻하지 않는다. 폐기된 PR #113(별도 공급사 테넌트 전제)에서 행위자·감사·열람 기록, 회신 고유키 분리, 열 고정 함수 원칙, 가시성 행렬 틀, 교차 테넌트 음성 시험 의무만 판매자↔판매자 기준으로 다시 써서 옮겼고, 공급사 조직·구성원·공급사 DB 역할·포털 세션·두 문맥 동시 금지 guard는 버렸다.

### 19.1 입력·기준과 이번 판에서 바뀌지 않는 것

| 근거 | 이 절에 적용하는 의미 |
| --- | --- |
| DEC-043 ①·FUNCTIONAL ACT-03 | 로그인한 사업자는 항상 판매자(같은 `sellers` 테넌트). 별도 공급사 포털·테넌트 없음. 상대가 나를 볼 때만 공급사, 나에게 발주하는 쪽은 내 화면의 B2B 판매채널 |
| DEC-043 ②·ACT-04 | 3PL·택배사는 물류사로 분리하고 자동화 대상이 아님 |
| DEC-043 ③·DEC-041 ①② | 주문·송장(건별+엑셀 일괄)·취소/반품 양방향, 공급 상품 연결·품절/재고 가능 상태 공유(타 거래처·원가 격리). 미가입 거래처는 기본 발주 파일 내려받기만 |
| DEC-043 ⑤·R172·DEC-041 ③ | 같은 계정 체계, 대표 1인 수락, 일회용 만료 초대 토큰+확인 코드, 활성 연결 성립 뒤 그 연결로 게시된 발주만 공개, 회수 뒤 재연결은 새 연결(지난 연결 비공개, 판매자 이력만 보존), 연결 전 과거 수취인 비공개 |
| DEC-043 ④ | 기초 수불·재고 원장 + 안전재고 부족 시 추천 발주 수량 표시(단일 창고). 다중 창고·자동 발주 실행·바코드·FIFO는 2단계, LOT 전체 제외 |
| BR-020(R175, PR #117) | 옵션별 원장 세부: 기초 재고 미입력=null, 정수만, 음수 허용+불일치 알림, 끔/다시 켬 재확인, 출고 차감 시점, 취소·반품 복원(부분 포함)·원인 사건 멱등·복원 상한, 안전재고 판정, 추천 발주 수량 산식 |
| BR-021(R175, PR #117) | 공급 상품 연결 제안·양측 승인·재확인 필요·해제, 공급가 비소급, 재고 가능 상태 4종(`available`·`low_stock`·`out_of_stock`·`unknown`)과 구매 측 동작 |
| DEC-017·042·011·027(2026-12-20 개정·보강) | 웹 푸시만, 송금 집계·완료 표시까지, 초기 2주 또는 무오류 20차수 뒤 자동 발주 전환, API·시스템 24시간 무인·브라우저 방식만 기본 08~22시 |

바뀌지 않는 것: `sellers` 테넌트 키, 기존 표의 `seller_id NOT NULL`·`UNIQUE(seller_id,id)` 복합 FK·FORCE RLS·`so_seller_id()` 정책, 기존 함수·트리거 본문(예외: R179 §19.26.1의 `CREATE OR REPLACE` 5개, T277-143 §19.28.1의 2개, T277-161 §19.29의 `so_asset_membership_guard`·`so_purge_pii` 2개 — 기존 경로 판정 불변), 기존 migration 바이트(R70), `portal_grants`·`share_attempts`·`delivery_attempts`의 기존 행과 제약. 기존 표에 대한 변경은 **허용 값 추가(CHECK 값 목록 확장)와 NULL 허용 새 열 추가**로만 제한하고, 아래 각 줄에 "기존 표 추가"로 표시한다. 예외는 둘이다. `suppliers.send_mode`의 CHECK와 DEFAULT(§19.27.1), 그리고 거래 연결 송장에서만 비우려고 NOT NULL을 풀고 CHECK로 묶는 `shipments.submitted_by`(§19.29.2)다. 기존 표의 `seller_id`를 nullable·일반화하지 않는다.

기획 원장 `docs/planning/index.json`에 내 재고(BEH-STOCK, TRN-STOCK-01~30)와 공급 상품 연결(BEH-SUPPLY, TRN-SUPPLY-01~22)의 상태·전이·사례가 있다(기획 PR #171). 전이마다의 저장 자리는 §19.28.6·19.28.7이다. 거래 연결(BEH-LINK)의 초대 상태와 TRN-LINK-01~08·12의 저장 자리는 §19.29.5에서 맞췄다. 연결의 상태 이름과 TRN-LINK-09~11을 맞추는 일은 T277-144가 한다.

### 19.2 모델 개요와 방향

연결은 **방향이 있다**: 초대한 판매자가 발주하는 쪽(이하 발주자 A), 수락한 판매자가 공급하는 쪽(이하 공급자 B)이다. 근거는 DEC-041 ③ "판매자 초대 → 공급사 수락만 허용"과 DEC-043 ① "나에게 발주를 보내는 하위 거래처는 내 B2B 판매채널"이다. 두 판매자가 서로 발주하면 방향마다 연결이 하나씩, 즉 두 개다. A 화면에서 연결은 기존 거래처 카드(`suppliers`)에 붙고, B 화면에서는 B2B 판매채널(`sales_sources`의 새 종류)에 붙는다.

```mermaid
erDiagram
  SELLERS ||--o{ TRADE_LINK_INVITES : "A issues"
  SUPPLIERS ||--o{ TRADE_LINK_INVITES : "A card"
  TRADE_LINK_INVITES |o--o| TRADE_LINKS : "accepted into"
  SELLERS ||--o{ TRADE_LINKS : "A buyer / B supplier"
  TRADE_LINKS ||--|{ TRADE_LINK_ENDS : "one end per seller"
  SUPPLIERS |o--o{ TRADE_LINK_ENDS : "A end"
  SALES_SOURCES |o--o{ TRADE_LINK_ENDS : "B end (b2b channel)"
  TRADE_LINKS ||--o{ TRADE_LINK_BATCHES : "posted batches"
  PURCHASE_ORDERS ||--o| TRADE_LINK_BATCHES : "A batch"
  TRADE_LINK_BATCHES ||--|{ TRADE_INBOUND_LINES : "B receives"
  PO_LINES ||--o| TRADE_INBOUND_LINES : "A line"
  TRADE_LINKS ||--o{ TRADE_PRODUCT_LINKS : "supplied products"
  TRADE_PRODUCT_LINKS }o--|| SALE_OPTIONS : "A option / B option"
  TRADE_LINK_ENDS ||--o{ TRADE_REPLIES : "replies kept by A"
  TRADE_REPLIES ||--o{ TRADE_REPLY_FILES : "inspection photos"
  TRADE_LINKS ||--o{ TRADE_ACCESS_LOGS : scopes
  SALE_OPTIONS ||--o| INVENTORY_BALANCES : "B on hand"
  INVENTORY_BALANCES ||--o{ INVENTORY_LEDGER : "append only"
```

공유 사실과 테넌트 소유의 구분:

- `trade_links`는 두 판매자에 걸친 **공유 사실 표**다. `seller_id` 대신 `buyer_seller_id`·`supplier_seller_id`(둘 다 NOT NULL, `sellers` FK, `buyer_seller_id<>supplier_seller_id` CHECK로 스스로 연결 금지)를 갖는다. FORCE RLS이고 일반 앱 역할의 직접 SELECT/DML은 주지 않는다. 읽기·쓰기는 아래 보안 정의자 함수로만 한다.
- 그 밖의 새 표는 모두 한 판매자가 소유하며 `seller_id NOT NULL`·`UNIQUE(seller_id,id)`·복합 FK·FORCE RLS·`seller_id = so_seller_id()` 정책의 기존 관례를 그대로 따른다. 각 판매자는 RLS로 자기 쪽 행만 보고, 상대 판매자 자료는 열 고정 함수로만 본다.

### 19.3 연결·초대·수락 (T277-106 ①②)

| 신규(migration 예정) | 열·제약 |
| --- | --- |
| `trade_link_invites` | A의 거래처 카드에서 만든 초대. 원문 토큰·코드는 저장하지 않고 해시만 둔다. 상태는 `state` 하나로 적고, 열린 초대는 카드마다 하나다. 열·제약·전이는 §19.29.5 |
| `trade_links` | id, buyer_seller_id, supplier_seller_id, state(`활성`/`회수됨`), version bigint, invite_id UNIQUE, activated_at, accepted_by_user_id, revoked_at?, revoked_by_seller_id?, revoked_by_user_id?, revoke_reason?. 활성 부분 UNIQUE `(buyer_seller_id,supplier_seller_id)` — 같은 방향 쌍 활성 1개 |
| `trade_link_ends` | id, seller_id, trade_link_id, side(`buyer`/`supplier`), supplier_id?, sales_source_id?. `UNIQUE(seller_id,trade_link_id)`. side=buyer ⇔ supplier_id NOT NULL·sales_source_id NULL, side=supplier ⇔ 반대(CHECK). seller_id는 연결의 해당 쪽 판매자와 같아야 함(함수·제약 트리거). 활성 연결 끝은 거래처 카드당 1개, B2B 판매채널당 1개 부분 UNIQUE(활성 여부는 끝 행의 `ended_at IS NULL`로 표시, 회수와 같은 transaction에서 채움) |
| `sales_sources.kind` (기존 표 추가) | 허용 값에 `trade_link` 추가(기존 `toss`·`manual` 보존, `sales_sources_kind_check` schema.sql:6598). B2B 판매채널 1개 = 활성 또는 과거 연결 1개 |

초대: A의 대표만 발급한다(현행 `sellers.owner_user_id` 대표 판정, ACT-01). 수락과 거절: 로그인한 사용자가 **이미 가입을 마친 판매자의 대표**이고 유효 토큰과 확인 코드가 모두 맞을 때만 성립한다(R172 ①, DEC-043 ⑤, BR-024). 초대 수신자에게 판매자가 아직 없으면 기존 가입 흐름(§13)으로 판매자가 된 뒤 수락한다. 연락처 일치로 연결을 만들지 않는다. 수락 함수는 초대 행을 잠그고 §19.29.6의 순서로 확인한 뒤 초대 `연결됨`·`trade_links` 생성·두 끝 행·B의 `sales_sources` 행 생성·양쪽 연결 사건·A의 초대 사건을 한 transaction으로 확정한다. **유효 기간은 7×24시간, 확인 코드는 숫자 6자리, 5번째로 틀리면 닫힌다(BR-024 확정).** 틀린 코드는 예외가 아니라 결과로 돌려주고 commit한다. 초대 발급과 수락 함수는 호출자 쪽 사업자명이 없으면 연결과 초대를 만들지 않고 거부한다(§20.5). 거절은 사업자명이 없어도 된다.

초대의 전이(TRN-LINK-01~08·12)는 §19.29.5다. 연결의 전이는 다음과 같다.

| 대상 | from → to | 행위자 | 조건 |
| --- | --- | --- | --- |
| 연결 | 활성 → 회수됨 | A 대표 또는 B 대표 | 연결 행 잠금·version CAS. 종결 상태 |

**중지·재활성화는 두지 않는다.** R172는 회수 즉시 효력 종료·재연결은 새 연결 ID를 정했고, 중지→재활성 경로는 지난 연결 자료를 다시 여는 우회가 되기 때문이다. 재거래는 새 초대→새 `trade_links` 행이다. 모든 전이는 대상 행을 잠그고 기대 `version`과 현재 상태를 조건으로 갱신하며 같은 transaction에 사건을 남긴다. 같은 초대의 수락·거절·거두기·새 초대·잠김·만료는 하나만 성공한다(§19.29.7). 회수 transaction은 연결과 두 끝 행을 닫고, 회수 시각 이후의 상대 함수 호출은 모두 거부한다. 판매자가 탈퇴를 접수하면 그 판매자의 활성 연결과 그가 보낸 열린 초대를 같은 transaction에서 닫는다(BR-024, TRN-LINK-11, §19.29.5).

### 19.4 공개 범위: 연결 귀속·과거 수취인·재연결 (T277-106 ③④)

| 신규(migration 예정) | 열·제약 |
| --- | --- |
| `trade_link_batches` | seller_id(=A), batch_id, trade_link_id, posted_at. PK `(seller_id,batch_id)` — 차수 하나는 최대 한 연결에 귀속. `(seller_id,batch_id)` → `purchase_orders` 복합 FK. 삽입 시 연결이 `활성`이고 `posted_at >= trade_links.activated_at`이며 차수의 거래처 카드가 그 연결의 A 끝 카드와 같아야 함(제약 트리거). 삽입 후 UPDATE/DELETE 금지 |

가시성 규칙(R172 ②③을 저장 불변식으로):

1. B에게 보이는 A의 자료는 **현재 `활성`인 연결 ID로 `trade_link_batches`에 귀속된 차수, 그 차수의 줄, 그 줄의 클레임·반품 회수 건**뿐이다. 주문 접수 시각·차수 생성 시각으로 자르지 않는다. 연결 수락 전에 수집된 주문도 수락 뒤 그 연결로 게시되면 보인다.
2. 연결 수락 전에 기본 파일 내려받기로 처리됐거나 이미 생성·종료된 차수는 연결에 귀속하지 않는다(귀속 행이 없으면 보이지 않음). 귀속은 게시 때 한 번만 만들고 소급 귀속 함수를 두지 않는다. 이것이 "연결 전 과거 수취인 비공개"(DEC-041 ③)의 저장 근거다.
3. 연결이 `회수됨`이면 그 연결 ID로 귀속된 모든 자료가 B에게 닫힌다. 재연결의 새 연결 ID는 이전 연결의 귀속 행과 무관하므로 지난 연결 자료는 다시 열리지 않는다. 연결 회차 키는 별도 열 없이 `trade_link_id` 자체다.
4. A의 화면·감사 이력은 회수 뒤에도 지난 연결의 발주·송장·회신 기록을 그대로 보존한다. 회수 때 열린 클레임·반품은 A가 직접 처리한다(R172 ③).

B 쪽 수신 행(§19.6)의 회수 뒤 처리(R179 확정): B 소유 `trade_inbound_lines`의 앱 RLS 정책은 `USING (seller_id = so_seller_id() AND so_trade_link_active_for(trade_link_id, seller_id))`다. `trade_links`는 함수로만 접근하는 공유 사실 표이므로 정책이 표를 직접 읽지 않고 신규(migration 예정) 보안 정의자 도우미 `so_trade_link_active_for(p_link uuid, p_seller uuid) RETURNS boolean`(STABLE)을 부른다. 도우미는 `p_seller = so_seller_id()`이고 그 연결이 `활성`이며 `p_seller`가 그 연결의 끝일 때만 true를 돌려주고, 다른 판매자 값을 넣으면 항상 false라 다른 연결의 상태를 떠보는 데 쓸 수 없다. 회수 뒤 B에 남는 것은 B 자기 재고 원장의 수량 사실(§19.18·§19.26.6)뿐이다. DEC-043 본문 "판매자 이력만 보존"이 발주자 A만을 뜻하는지, B의 B2B 판매 이력도 포함하는지는 **기획 확인 필요**이며 확정 전에는 닫는 쪽으로 둔다.

### 19.5 물류사 분리·미가입 거래처 (T277-106 ⑧⑨)

- 물류사: 현행 `suppliers.kind`(supplier/self/3pl, schema.sql:6999)의 `3pl`을 물류사로 읽는다. 택배사는 거래처 행이 아니며 `shipments.carrier_code`의 값으로만 남는다. 불변식(신규 제약 트리거): `kind='3pl'` 카드에는 `trade_link_invites`·`trade_link_ends`를 만들 수 없고, §19.11의 자동 발주 전환 평가 대상이 아니다. `kind='self'`(판매자 본인 보유)도 연결 대상이 아니다. 기존 `3pl` 행의 현재 설정은 바꾸지 않으며(backfill 없음), 그 행의 기존 자동 전송 설정을 1단계에서 어떻게 다룰지는 **기획 확인 필요**다.
- 미가입 거래처: 활성 연결이 없는 `supplier` 카드의 1단계 전달 경로는 발주 파일 내려받기(TRN-PO-17의 판매자 직접 전달 표시)뿐이다. 파일은 공급처 양식이 있으면 그 양식으로, 없으면 기본 발주 파일로 만든다(BR-019). 단발 포털 링크(`portal_grants`)·카톡 공유(`share_attempts`, `delivery_attempts`의 카카오 경로)는 1단계에서 새로 진입하지 않는다(DEC-041 ②). 표·행·migration 바이트는 보존한다(R70). 물리적으로 닫는 시점은 미정(오너).

### 19.6 양방향 주문·송장·취소/반품 저장 방식 (T277-106 ⑥)

선택안: **A 원본은 그대로 두고, B 테넌트에 비개인정보 수신 행을 만든다.**

| 안 | 장점 | 단점 |
| --- | --- | --- |
| 공유 행을 양쪽 함수로만 보기 | 복제 없음, 회수 즉시 닫힘 | B의 상품 기준 화면·재고 차감·B 쪽 상태를 B 소유 행으로 만들 수 없음(DEC-031 상품 기준과 B2B 판매채널 의미가 약해짐) |
| B의 기존 `orders`/`order_items`/`order_recipients`에 사본 | B의 기존 파이프라인 그대로 | 수취인 PII 복제, 회수 뒤 비공개(R172) 위반, 가림 원본이 둘이 됨 |
| **선택: B 소유 수신 행 + 수취인은 A 원본 함수 열람** | B 상품·옵션 연결·재고 차감 근거를 B 소유로 가짐, 수취인 원본·가림은 A 한 곳, 회수 즉시 닫힘 | 수신 행 전용 표와 함수가 늘어남, B의 하위 발주(다단계)는 1단계에서 자동으로 이어지지 않음 |

| 신규(migration 예정) | 열·제약 |
| --- | --- |
| `trade_inbound_lines` | id, seller_id(=B), trade_link_id, sales_source_id(B2B 채널), origin_batch_id, origin_line_id(A의 `po_lines.id`, 불투명 참조), sale_option_id(B의 옵션, 게시 때 `연결됨` 공급 상품 연결에서 채움, NOT NULL), trade_product_link_id, buyer_quantity int≥1(A의 내 판매 옵션 수량 = A 줄의 `quantity × mapping_multiplier`, §16.5), quantity_multiplier_snapshot int≥1(게시 때 적용한 배수 k), quantity int≥1(**B 단위**, CHECK `quantity = buyer_quantity * quantity_multiplier_snapshot`, 게시 때 1회 계산하고 세 열 모두 UPDATE 금지, §19.26.5), unit_price_krw_snapshot?(게시 시점 합의 공급가, 없으면 NULL), product/option 이름 snapshot(A가 공개한 공급사 품목명), state, version, received_at, tracking_submitted_at?(송장 접수), dispatched_at?(출고 확정), dispatch_event_key?, cancelled_at?. `UNIQUE(seller_id,trade_link_id,origin_line_id)` — 같은 줄 두 번 수신 금지. 수취인·판매 금액·원가 열 없음. `cancelled_at`은 누가 언제 채우는지 정해지지 않았으므로 취소의 근거로 읽지 않는다. A의 취소 확정은 필요할 때 A의 값을 읽는다(§19.25.3) |

수신 행은 A가 연결로 차수를 게시(§19.9 `전달됨`)하는 transaction 안에서 만든다. B는 자기 화면에서 수신 행을 B2B 판매채널 주문으로 본다. 수취인이 필요한 B의 작업(송장 출력 등)은 §19.8의 `so_trade_recipient`로 A 원본을 열람하고 열람 기록을 남긴다. B가 받은 줄을 자기 하위 거래처에 다시 발주하는 다단계 전달(A→B→C)은 1단계 저장에 넣지 않으며 **기획 확인 필요**다.

쓰기 함수(모두 신규(migration 예정) 보안 정의자). 공통 검사: 호출자는 현재 판매자의 대표 세션(`so_seller_id()`), 연결 `활성`과 호출자가 그 연결의 해당 끝, 대상 차수가 그 연결에 귀속, 대상 줄·클레임이 그 차수 소속, DB 현재 시각 기준 기한. 연결 행을 `FOR SHARE`로 잠가 회수와 직렬화한다(회수는 `FOR UPDATE`). 그보다 먼저 호출자 인증 문맥을 §19.25.11대로 확인하고, 이후 잠금은 §12.1의 공통 순서를 따른다.

| 함수(API 대응은 §19.25.10) | 방향 | 효과 |
| --- | --- | --- |
| `so_trade_invite_issue` / `so_trade_invite_revoke` / `so_trade_link_revoke` | A / A / A·B | §19.3 |
| `so_trade_invite_check` / `so_trade_invite_accept` / `so_trade_invite_decline` | 초대를 받은 사용자 | 코드 확인, 수락, 거절. 같은 순서와 같은 틀린 횟수를 쓴다(§19.29.6) |
| `so_trade_invite_expire` | 시스템 | 기한이 지난 `초대대기`를 `초대만료`로 닫음(TRN-LINK-05) |
| `so_trade_post_batch` | A(시스템 전송 경로) | 귀속 행·B 수신 행 생성, A 차수 `전달됨` |
| `so_trade_confirm_batch` | B | A 차수 `확인완료`(TRN-PO-11 행위자 = 연결 상대) |
| `so_trade_submit_tracking` | B | 줄 하나의 송장 **접수**: 송장 검증 → A의 `shipments` 새 판(source=`trade_link`, `submitted_by`는 NULL, 제출자는 사건에 남김, §19.29.2) + B 수신 행 `tracking_submitted_at`. 출고 확정이 아니며 재고를 차감하지 않는다. B 수신 행 `dispatched_at`은 A 쪽 출고 확정 사실(§19.18)이 채운다 |
| `so_trade_submit_tracking_file` | B | B 소유 `file_assets`의 엑셀 일괄, 행별 소속·중복·송장 검증 결과 저장 후 행별로 위 함수와 같은 효과. 부분 성공·원자성은 **API 교차 확인 필요** |
| `so_trade_reply_line` | B | 줄 회신 `out_of_stock`(품절과 출고 불가를 함께 담음)과 `can_ship`(보낼 수 있어요) → A `trade_replies` 행과 §19.29.1의 전이·예외. 교환 재발송 줄이면 교환 클레임도 함께 옮김 |
| `so_trade_reply_claim` | B | 클레임 회신 `stop`·`arrival`·`inspection`(늦은 답과 정정 포함) → A `trade_replies` 행과 §19.29.1의 전이 |

상대 판매자 상태 경계(R179 개정): B의 함수는 B의 사실(회신·송장·수신 행)을 남기고, A의 상태 변경은 같은 transaction 안에서 A쪽 전용 내부 함수(`so_trade_internal_*`, §19.26.2)가 수행한다. `so_seller_id()` 문맥은 바꾸지 않으며, 대상 A 판매자와 차수는 호출 입력이 아니라 활성 `trade_links` 행과 귀속 행에서 얻는다. 보안 정의자 소유자는 RLS를 건너뛸 수 있으므로 RLS를 인가 근거로 삼지 않는다. **migration 단계 필수 시험: 함수마다 판매자 A/B/C × 연결 L1(A→B)/L2(C→B)/회수된 L0에 대해 교차 테넌트, 같은 판매자 다른 연결, 다른 줄·클레임·파일, 만료·회수·재생 음성 시험.**

멱등과 회신 고유키(PR #113에서 옮김): 거래 명령의 receipt는 호출한 판매자 테넌트의 `trade_command_receipts`에 남는다(연결 범위 UNIQUE, R178 개정 §19.25.1). 기존 `command_receipts`는 바꾸지 않는다. 상대 테넌트에 남는 업무 사실은 연결 범위 고유키로 막는다. 현행 `supplier_replies`는 `receipt_id NOT NULL`이 같은 판매자의 `command_receipts`를 가리키므로(fk_118, schema.sql:14687) 상대 테넌트의 receipt로 채울 수 없다. 그래서 `supplier_replies`와 `reply_batch_once`·`reply_claim_once`(grant 기반 부분 UNIQUE, schema.sql:11785·11792)는 그대로 두고, A 소유 신규(migration 예정) `trade_replies`와 회신 사진 표 `trade_reply_files`를 둔다. 열, 종류별 필수 값, FK는 §19.29.2다. 고유키는 `(seller_id,trade_link_id,client_request_uuid,reply_kind,line_id) WHERE line_id IS NOT NULL`와 `(seller_id,trade_link_id,client_request_uuid,reply_kind,claim_id,order_item_id) WHERE claim_id IS NOT NULL` 부분 UNIQUE이며 line/claim XOR CHECK는 `supplier_replies_check`와 같다. 두 경로(옛 grant, 새 연결)에서 같은 업무 효과(같은 줄 확인·같은 송장 판)의 중복은 기존 상태 전이·송장 예약(`tracking_reservations`) 검사로 막으며 인덱스만으로 보장한다고 쓰지 않는다.

### 19.7 공급 상품 연결과 재고 가능 상태 공유 (T277-106 ⑤, BR-021)

BR-021 원문(main `5809c5c`)을 저장 규칙으로 옮긴다. 공급 상품 연결은 활성 거래 연결 안에서 B의 판매 옵션 하나와 A의 판매 옵션 하나를 잇는 행이다. 각 판매자는 자기 옵션 쪽 행만 소유한다.

| 신규(migration 예정) | 열·제약 |
| --- | --- |
| `trade_product_links` | id, trade_link_id, state(`제안됨`/`연결됨`/`재확인필요`/`해제됨`), version, proposed_by_side(`buyer`/`supplier`), supplier_approved_at?, buyer_approved_at?, released_at?, released_by_side?, release_reason?(`declined` 거절/`withdrawn` 거두기/`unlinked` 끊기·공급 그만하기/`connection_ended` 거래 연결 끊김), recheck_reason?. 두 판매자에 걸친 공유 사실 표(§19.2와 같이 함수로만 접근). CHECK: `연결됨`·`재확인필요`는 두 승인 시각 NOT NULL, `제안됨`은 둘 중 하나 이상 NULL. `해제됨` ⇔ `released_at`·`release_reason` NOT NULL. `released_by_side`는 `connection_ended`일 때만 NULL(T277-143, §19.28.5) |
| `trade_product_link_supply_ends` | seller_id(=B), trade_product_link_id, supplier_sale_option_id. 이름 사본 열을 두지 않는다(R179: 공급 품목명은 매 호출 B 옵션의 현재 값, BR-021 "즉시 반영"). `(seller_id,sale_option_id)` 복합 FK. 연결·B 옵션당 미해제 1개 부분 UNIQUE |
| `trade_product_link_buy_ends` | seller_id(=A), trade_product_link_id, buyer_sale_option_id, quantity_multiplier integer NOT NULL DEFAULT 1 CHECK(≥1)(BR-021 R180: A 옵션 1개 = B 공급 옵션 k개, 정수만, 소수·복합 BOM 없음). 바꿔도 게시된 줄은 바뀌지 않는다(§19.26.5). 배수는 이 구매 측 끝 행에만 있으므로 구매 측 끝이 아직 없는 공급 측 단독 제안에는 값이 없다(API `SupplyProductLink.quantityMultiplier` null, R181). A 옵션당 미해제 1개 부분 UNIQUE |
| `trade_supply_price_versions` | id, trade_product_link_id, proposal_id(승인된 제안, UNIQUE), unit_price_krw bigint≥0, agreed_at, effective_from. 추가 전용. 두 판매자가 모두 아는 합의 공급가이며 B의 원가·다른 거래처 단가와 다른 값. 행이 없으면 합의한 공급가가 없는 것이고 A가 자기 옵션에 적은 공급가를 쓴다(BR-021·BR-023) |
| `trade_supply_price_proposals`(T277-143) | 공급가 제안. 열과 제약은 §19.28.5 |

전이(BEH-SUPPLY. 전이마다의 저장은 §19.28.7):

| from → to | 전이 ID | 행위자 | 조건·효과 |
| --- | --- | --- | --- |
| (없음) → 제안됨 | TRN-SUPPLY-01·02 | B(공급 상품 공개) 또는 A(공급 연결 요청) | 거래 연결 `활성` |
| 제안됨 → 제안됨 | TRN-SUPPLY-05 | B | A의 요청에 자기 옵션과 공급가를 적음. A가 승인할 때까지 연결되지 않음 |
| 제안됨 → 연결됨 | TRN-SUPPLY-03·04 | 03은 A, 04는 B(공급가를 비운 수락) | 거래 연결 `활성`. 이때부터만 발주 게시·재고 가능 상태 공유 |
| 연결됨 → 재확인필요 | TRN-SUPPLY-08 | 시스템 | B 옵션의 규격·구성(`option_components`) 변경 등 오발주 위험 변경(BR-007). 아직 올리지 않은 그 옵션의 주문을 차수에서 뺌(자동과 검토 후 전송 모두). 조건 C: B의 구성 변경 transaction은 B root 안에서 outbox 행만 남기고, 이 전이·공유 표 변경·A 사건은 commit 뒤 공통 순서로 한다. 발주는 읽는 시점 판정으로 즉시 멈춘다(§19.26.3) |
| 재확인필요 → 연결됨 | TRN-SUPPLY-09 | A 확인 | 확인 사건 기록. 배수를 함께 고칠 수 있음 |
| 연결됨 → 연결됨 | TRN-SUPPLY-17~22 | 17은 B, 18~20은 A, 21·22는 시스템 | 공급가 제안·승인·거절, 배수 변경, 거래처 품절과 풀림 |
| 제안됨 → 해제됨 | TRN-SUPPLY-06·07 | A 또는 B | 거절·거두기. 상대에게 앱 안 알림. 할 일을 만들지 않음 |
| 연결됨·재확인필요 → 해제됨 | TRN-SUPPLY-10~13 | A 또는 B | 언제든. 상대에게 해제 사실·시각 알림, A 예외 "공급 상품 연결 해제됨"(옵션당 하나), 아직 올리지 않은 주문은 자동과 검토 모두 이 연결로 나가지 않음. 종결 상태이고 재개는 새 제안·승인으로 새 행 |
| 모든 미해제 → 해제됨 | TRN-SUPPLY-14~16 | 시스템 | 거래 연결 `회수됨`과 같은 transaction. `release_reason='connection_ended'`이고 해제 예외를 만들지 않음. 열려 있던 그 옵션의 거래처 상품 예외(재확인·품절, 앞서 생긴 끊김)는 닫음(§19.28.1). 발주는 파일로 직접 전함 |

불변식: `so_trade_post_batch`는 차수의 **남은 발주 줄(§23.1)**이 모두 `연결됨` 공급 상품 연결을 통해 B 옵션으로 이어질 때만 연결로 게시한다. 공급처를 바꿔 끝난 줄은 세지 않는다. 이어지지 않는 줄은 게시하지 않고 기존 매칭필요·예외 경로로 남는다(BR-007·BR-021 "양측 승인 + 활성 연결에서만"). 공급 품목명 변경은 함수가 매 호출 B 옵션의 현재 값을 읽으므로 즉시 반영된다(공급 상품 연결 표에는 이름 사본이 없다). 게시된 발주 줄의 품목·옵션 이름 snapshot(`trade_inbound_lines`)은 게시 당시 주문 기록이며 공급 상품 연결의 표시 이름과 다른 사실이다. 공급가 변경은 새 `trade_supply_price_versions` 행만 추가하고, 게시된 차수의 줄은 게시 시점 단가를 `trade_inbound_lines.unit_price_krw_snapshot`에 고정해 소급하지 않는다. 공급가는 B가 적어 제안하고 A가 승인한다(BR-021, 저장은 §19.28.5). 해제 전에 게시된 발주·송장·클레임은 각자 소유 기록으로 남는다.

재고 가능 상태(BR-021 표 그대로, 수량 숫자 비노출):

| 코드 | 표시 이름 | 판정(공급 측 B 옵션 기준) |
| --- | --- | --- |
| `available` | 주문 가능 | 재고 관리 켬: 수동 품절 아님 + `현재고 > 안전재고`(안전재고 미설정·0이면 `현재고 > 0`). 재고 관리 끔(위탁): 수동 품절 아님 |
| `low_stock` | 재고 적음 | 재고 관리 켬 + 수동 품절 아님 + `0 < 현재고 ≤ 안전재고`(안전재고 > 0) |
| `out_of_stock` | 품절 | 재고 관리 켬: `현재고 ≤ 0` 또는 수동 품절. 재고 관리 끔: 수동 품절 |
| `unknown` | 확인 불가 | 재고 관리 켬 + 기초 재고 미입력(`null`), 재고 관리 재개 뒤 실사 재확인 전, 또는 공급 상품 연결 `재확인필요` |

판정 입력의 원천은 §19.17~19.21(BR-020)이다: `inventory_settings.tracking_enabled`·`safety_stock`·`manual_sold_out`, `inventory_balances.on_hand`·`balance_state`, 그리고 이 절의 연결 상태. 상태 값은 저장된 원천에서 함수가 매 읽기마다 계산한다(읽기 시점 계산은 그대로). 변화 감지를 위해 `trade_product_links.last_shared_state`·`last_shared_state_at`·`last_applied_outbox_seq`(NULL 허용)를 둔다. **R179 개정**: B의 재고·설정을 바꾸는 transaction은 A 쪽 사건·품절 예외와 공유 사실 표를 직접 쓰지 않고, 공유 상태 코드가 바뀌었을 때 같은 transaction에 B 소유 outbox 행만 남긴다. commit 뒤 별도 transaction의 전파가 공통 잠금 순서로 `last_shared_state`를 갱신하고 A 테넌트에 사건과 품절 예외를 만든다(§19.26.3). 발주 게시(자동 전송과 검토 후 전송 모두)와 전환 판정은 outbox를 기다리지 않고 그 시점에 B 원천에서 계산한 값으로 막으므로, 품절이면 해당 A 옵션의 주문은 아직 올리지 않은 차수에서 즉시 빠진다. 같은 차수의 다른 상품은 그대로 보낸다. `unknown`만으로는 발주를 끊지 않지만 연결이 `재확인필요`·`해제됨`이면 뺀다(BR-021 구매 측 동작). A에게는 코드·표시 이름·변경 시각만 보이고 B의 현재고·안전재고·원가·타 거래처 목록·타 거래처 판매가는 보이지 않는다.

RLS는 행을 거를 뿐 허용된 행의 열을 숨기지 못한다. 그래서 상대 자료는 반환 열을 고정한 함수로만 준다. `SELECT *`·원본 JSON·파일 메타 전체 반환 금지, 매 호출 거래 연결 `활성`·끝·귀속 재검사.

### 19.8 열 고정 읽기 함수 (PR #113 원칙 이전)

| 신규 함수(API 대응은 §19.25.10, DTO 원천 열은 §19.25.4) | 호출자 | 고정 반환 열 | 반환하지 않는 것 |
| --- | --- | --- | --- |
| `so_trade_link_overview` | A·B | 연결 ID·상태·수락/회수 시각, 상대 판매자 사업자명(`sellers.business_name`, §20.4) | 상대의 다른 연결·카드 설정·연락처 |
| `so_trade_supplied_products` | A | 공급 상품 연결 ID, 공급 품목명, BR-021 재고 가능 상태 코드·표시 이름(§19.7), 상태 변경 시각, 공급 상품 연결 상태, 현재 합의 공급가 | B의 수량·원가·판매 금액·다른 거래처·판매처 |
| `so_trade_inbound_batches` | B | 연결 ID·공개 차수 참조(`trade_link_batches.id`, A 내부 차수 ID 아님), A 차수 상태 중 공개 값(`전달됨`/`확인완료`/`취소됨`), 확인 기한(§27.7의 DB 함수 결과), 줄 수, 발주서의 판(`purchase_orders.version`) | A의 판매처·판매 금액·`price_basis`·공급가·마진·다른 거래처 줄·내부 사유 |
| `so_trade_inbound_lines` | B | 수신 행 ID·상품/옵션 snapshot·수량·줄 상태·줄의 판(그 줄 이행의 `version`, NULL 규칙은 §19.29.10), `can_confirm_not_shipped`("나가지 않았어요"를 지금 누를 수 있는지, §19.25.3) | 위와 같음. 끝난 줄이면 대체 공급처 쪽 상태와 판 |
| `so_trade_recipient` | B | 자기 수신 행의 배송용 수취인 이름·전화·주소·우편번호·배송 메모 | 구매자, 회수용 주소, 가림 후 값. 성공 시 열람 기록을 같은 transaction에 추가 |
| `so_trade_shipments` | A·B | 줄 ID·송장 판·택배사·송장번호·검증 결과 | 판매처 반영 자격·작업 내역 |
| `so_trade_claims` | B | 줄·클레임 ID·종류(취소·반품·교환)·회신 상태(A의 클레임 상태에서 계산, §19.29.10)·회신 기한·클레임의 판(회신할 수 있을 때만) | 환불 금액·판매처 원 상태·A 내부 사유. 재발송이 다른 공급처로 간 뒤의 교환 진행 |
| `so_trade_file` | B | 허용된 발주 파일 ID·이름·크기·제한 참조. 제공 직전 재인가, 내려받기 기록 추가 | 과거 연결·가림 후 PII 포함 파일 |
| `so_trade_payables_view` | B | **미정**(DEC-042 상대 열람 범위 미정, §19.12) | — |

### 19.9 발주 상태기계 개정 (T277-106 ⑩)

현행 `purchase_orders_state_check`(schema.sql:6068)와 BEH-PO 14개 상태를 지금 그대로 둔다. 1단계 연결 경로에 새 상태를 만들지 않고 기존 상태에 다음과 같이 대응한다(DB 제안, 기획 부록 A 개정 필요):

| 기존 상태/전이 | 연결 경로 의미 |
| --- | --- |
| 전송전확인→검토대기/전송중(TRN-PO-02·03) | 그대로. 자동 여부는 §19.11 전환 결과 |
| 전송중→전달됨(TRN-PO-06) | 채널=`trade_link`, `so_trade_post_batch` commit이 접수 확인. 외부 호출이 없으므로 같은 transaction |
| 전송중→전달실패(TRN-PO-07) | 게시 시점에 연결이 `활성`이 아니면(회수 경합) 이유는 `link_inactive`이고 대체 경로는 발주 파일 내려받기(TRN-PO-17, §23)다. 연결이 `활성`인데 게시하지 못하면 `post_failed`다(§23.8) |
| 전달됨→확인완료·무응답→확인완료(TRN-PO-11·13) | 행위자 = 연결 상대 B(`so_trade_confirm_batch`) |
| 전달됨→무응답(TRN-PO-12) | 그대로. 재알림은 웹 푸시(§19.10) |
| 판매자발송대기·방확인대기·링크잠김·링크만료 | 카톡·단발 링크 전제. 1단계 새 행은 진입하지 않음. 기존 행은 원래 의미로 읽고 CHECK 값은 남김(backfill 없음) |

`suppliers.delivery_channel`·`purchase_orders.channel_snapshot`(값 CHECK 없음)에 값 `trade_link`를 쓴다. 1단계 `channel_snapshot`의 세 값과 뜻은 §24.2가 원본이다. 기존 행 값은 바꾸지 않는다. 차수 확정·전송 원자성은 DB-TX-06 그대로다. CHECK에서 카톡·링크 값을 빼는 일은 기획 상태기계 확정과 기존 행 처리 규칙이 나온 뒤 별도 migration에서 한다. **구현 차단: 기획 부록 A의 BEH-PO 개정(연결 채널 전이)과 거래 연결 BEH 신설.** 상대의 품절·출고 불가 회신은 취소가 아니라 `공급사불가` 전이다(§19.29.1).

### 19.10 웹 푸시 구독·발송 원장 (T277-106 ⑪, DEC-017 개정)

기존 `desktop_push_subscriptions`와 `notification_deliveries`를 그대로 쓰고 열만 더한다. 받는 사람은 연결 상대도 판매자 대표이므로 공급사 전용 표를 만들지 않고 `seller_id NOT NULL`을 유지한다. 열·제약·권한·상태·이관의 상세는 **§21**이 원본이다. 아직 migration은 없다.

- **구독:** 기기마다 한 행이고 구독을 만든 VAPID 공개키를 함께 저장한다. 끝난 이유는 사용자 해제(`revoked_at`), 푸시 서비스의 무효 응답(`provider_invalidated_at`), 서버 종료(`server_ended_at`)로 나눈다. 끝나면 암호 값을 지우고 되살리지 않는다. 같은 endpoint를 다시 등록하면 새 행이다. 유효한 endpoint는 전체에서 하나뿐이다. 표 이름의 `desktop_`은 바꾸지 않는다(기존 참조 영향이 커서 별도 판단).
- **휴대폰:** DB의 `device_type`은 `mobile`까지 넓힐 예정이지만 지금은 `pc`만 받는다. API 개방은 별도 PR이다.
- **무효 구독:** 404 또는 공급자가 구독 만료로 명시한 410만 무효로 보고, 결과를 쓰는 transaction에서 바로 끝낸다. 401·403은 값을 지우지 않고 그 구독의 발송만 멈춘다(§21.4). 오래 쓰이지 않은 구독의 정기 정리 기준은 **미정(서비스 기획 총괄)**.
- **발송 원장:** 한 행 = 알림×채널×구독. `channel`은 PC·휴대폰 모두 `web_push`이고 기기 구분은 구독의 `device_type`이다. `client_event_id`는 알림 ID로 고정한다(§21.8). 발송 전에 시도를 기록하고 결과 불명을 성공으로 보지 않는다. 자동 재시도는 꺼져 있다.
- **본문:** 원장에는 알림 종류·대상 ID만 남고 푸시 본문 문자열을 저장하지 않는다. 본문은 전달 시 사실+화면 링크로만 조립하며 수취인 개인정보를 넣지 않는다(DEC-017). 앱 예외함(`exceptions`)이 원본이다.
- **보존:** 발송 원장은 알림과 같은 30일이다(확정, PR #153). 끝난 구독 행은 그것을 가리키는 발송 기록이 지워진 뒤 정리한다.

### 19.11 자동 발주 전환 기록 (T277-106 ⑬, DEC-011 개정)

병합판 문구: "시스템에 연결된 공급사 상품은 처음 2주 또는 무오류 20차수 확인 뒤 저절로 자동 발주로 전환". 현행 `suppliers.send_mode`·`mode_enabled_at`·`confirmed_batch_count`는 거래처 단위 수동 전환을 저장한다. 연결 거래처의 자동 전환 근거는 추가 표로 둔다.

| 신규(migration 예정) | 열·제약 |
| --- | --- |
| `auto_send_evaluations` | seller_id(=A), supplier_id, trade_link_id, batch_id, had_error bool, error_reason?, evaluated_at. PK `(seller_id,batch_id)` — 차수당 한 번 판정. 연결 거래처 카드만(§19.5) |
| `auto_send_conversions` | id, seller_id, supplier_id, trade_link_id, converted_at, basis(`period`/`clean_batches`), clean_batch_count, first_evaluated_at, actor_type=`system`, reverted_at?, reverted_by_user_id?. 연결당 미되돌림 전환 1개 부분 UNIQUE. **T277-111에서 §19.27.2로 대체**(actor_type `owner` 재전환, 회수 종료 열, 자격 표 `auto_send_eligibilities`) |

전환은 시스템이 차수 판정 transaction에서 조건 충족을 확인하면 `auto_send_conversions` 행·`suppliers.send_mode` 갱신·`state_events`(domain 신규 `supplier_send_mode`, 대상 FK로 NULL 허용 새 열 `supplier_id` 추가, 정확히 한 대상 CHECK `state_events_check`(schema.sql:6864)와 유일 인덱스 `state_event_version_once`(schema.sql:11848)를 **함께** 확장 — §19.27.3, 전이 ID 기획 미정)를 한 번에 남긴다. 이후 차수는 TRN-PO-03(자동)으로 간다. 판매자가 다시 검토 후 전송으로 돌리면 `reverted_at`과 사건을 남긴다(연결 카드의 automatic→review는 항상 허용, BR-022). `send_mode` 값 집합·기본값, 자격 판정, 근거 없는 automatic의 읽기 해석, 근거 행 필수 트리거, 연결 수락·회수 때 처리, 자격 뒤 수동 재전환은 §19.27.1·19.27.2(BR-022)가 정한다. ~~미정: 2주의 기산점, "또는" 해석, 오류 정의, 계수 초기화, 되돌린 뒤 재전환~~ → BR-022(main `da5c61c`)로 정해졌고 저장 계약은 §19.27.2다. 남은 미정(오류 해소 사건·오류 원인의 저장 대응·"완료" 상태·14일 단위)이 정해지기 전에는 평가 행을 만드는 함수가 열리지 않아 판정 함수가 전환하지 않는다. 공급 상품 연결이 `재확인필요`·`해제됨`이거나 공유 상태가 `out_of_stock`인 A 옵션의 주문은 전환 여부와 무관하게 아직 올리지 않은 차수에서 빠진다. 자동 전송과 검토 후 전송이 같다(BR-021, TRN-SUPPLY-08·10~13·21). 뺀 주문은 기존 `po_exclusions`에 까닭과 함께 남긴다.

### 19.12 공급대금 송금 집계·완료 고정 (T277-106 ⑫, DEC-042)

> T277-111(R187·BR-023) 개정: 아래 표의 계좌·정산·정산 행·지급 완료 행·조정 정의는 **§19.27.4~19.27.8이 대체한다**(계좌 추가 전용 판 행·`key_reference`·마스킹 열·원문 열람 감사, 미상 금액·합계, 완료·완료 취소 receipt·사건, 정산 줄 부분 UNIQUE 재설계와 `payout_paid_lines` 폐기·version 계기·잠금 순서, 복합 FK·RLS). 아래 표와 문단은 draft.19 원안으로 남긴다.

| 신규(migration 예정) | 열·제약 |
| --- | --- |
| `supplier_payout_accounts` | id, seller_id(=A), supplier_id, bank_code, encrypted_account_number, holder_name, revision, retired_at?. 카드당 활성 1개. 계좌 원문은 암호문만, 일반 DTO·로그 노출 금지 |
| `payout_settlements` | id, seller_id, supplier_id, trade_link_id?, state(`집계중`/`송금완료`), version, total_krw bigint≥0?, account_snapshot_id?, completed_at?, completed_by_user_id?. 완료 뒤 금액·계좌 snapshot·포함 행 변경 금지(제약 트리거) |
| `payout_settlement_lines` | seller_id, settlement_id, po_line_id, amount_krw bigint, cost_version_id?, included_at. 집계중 정산 사이에서는 `(seller_id,po_line_id)` 부분 UNIQUE로 한 줄이 동시에 두 집계에 들어가지 않게 함 |
| `payout_paid_lines` | seller_id, po_line_id, settlement_id, paid_marked_at. PK `(seller_id,po_line_id)` — 완료 처리 transaction에서 포함 줄마다 삽입, 추가 전용. 이미 행이 있는 줄은 새 집계 후보에서 빠지고 두 번째 완료는 PK 충돌로 거부 |
| `payout_adjustments` | id, seller_id, settlement_id?, supplier_id, po_line_id?, amount_krw(음수 허용), reason, created_at. 추가 전용 |

불변식: 같은 발주 줄은 한 번 `송금완료` 정산에 들어가면 다시 지급 대상으로 뜨지 않는다. "송금 완료"는 판매자 표시일 뿐 은행 이체 성공이 아니다(실제 이체 연동 없음). 금액 근거는 §14 공급가 판(`option_cost_versions`) 참조를 제안하며 **기획 확인 필요**. ~~미정: 지급 대상 기준 시각, 취소·반품 조정 규칙, 완료 취소 허용 여부, B 열람 범위~~ → BR-023(main `da5c61c`)으로 정해졌고 저장 계약은 §19.27.4~19.27.8이다. 남은 미정은 §19.27.9.

### 19.13 24시간 무인 범위 (T277-106 ⑭, DEC-027 보강)

저장 영향 없음: 현행 `execution_windows`는 브라우저 방식 scope에만 업무 시간을 걸고 API는 창 제한에서 제외한다(§3.2). 거래 연결 게시·확인·송장·회신은 외부 호출 없는 DB 함수라 업무 시간 창을 참조하지 않으며, 토스쇼핑 API 수집도 지금처럼 창 밖이다. 브라우저 방식만 기본 08~22시 창을 유지한다.

### 19.14 행위자·감사·열람 기록 (T277-106 ⑦, PR #113에서 옮김)

- 행위자: 상대 판매자의 대표가 내 자료에 영향을 준 경우, 내 테넌트의 `state_events`에 `actor_type='trade_counterparty'`(허용 값 추가, `state_events_check2` schema.sql:6866 확장), `actor_id`=상대 대표 `users.id`, NULL 허용 새 열 `actor_trade_link_id`로 남긴다. 초대에 대한 상대의 사건은 아직 연결이 없으므로 이 열 대신 `trade_link_invite_id`로 묶는다. 둘 가운데 정확히 하나가 있어야 하며, 상대가 남길 수 있는 이행·취소·반품·발주서 전이도 CHECK로 24개만 받는다(§19.29.4). `command_receipts`는 호출자 자기 테넌트에 `owner`로 남으므로 `command_receipts_actor_type_check`(schema.sql:4748)는 바꾸지 않는다.
- 초대 사건: 발급·수락·거절·거둠(탈퇴로 닫힘 포함)·잠김·만료는 **초대한 판매자 A의 `state_events`에만** 남긴다(domain 신규 `trade_link_invite`, 대상 새 열 `trade_link_invite_id`, §19.29.5). 수락 전에는 상대 판매자도 연결도 없기 때문이다.
- 연결 수명 사건: 수락으로 생긴 연결과 연결 회수는 두 판매자 테넌트 각각의 `state_events`(domain 신규 `trade_link`, 대상 FK로 NULL 허용 새 열 `trade_link_end_id`, 정확히 한 대상 CHECK `state_events_check`(schema.sql:6864) 확장)에 같은 transaction으로 남긴다.

| 신규(migration 예정) | 열·제약 |
| --- | --- |
| `trade_access_logs` | id, seller_id(=자료 소유자 A), trade_link_id, viewer_seller_id(B), viewer_user_id, action(`recipient_view`/`file_download`), batch_ref?, line_ref?, claim_ref?, file_ref?, occurred_at, recorded_at. 대상 정확히 하나 CHECK, 추가 전용(UPDATE/DELETE 권한 없음). 개인정보 원문·파일 내용 비저장. 조건 A: 대상 열은 A 주문·차수·줄·클레임·파일에 FK를 걸지 않는 **불투명 참조**(공개 참조 ID)이므로 A 주문 기록 파기에 흡수되지 않고 이 표 자기 보존 기간(제안 5년)을 따른다 |

열람 기록은 A가 자기 거래 감사 범위로 본다. B에게는 개인정보 없는 자기 행위 확인만 준다(API 교차 확인 필요). 보존: 제안 5년(DEC-035 가린 기록 5년과 같게) — **서비스 기획 총괄 확인 필요**.

### 19.15 가시성 행렬 (T277-106 ⑮)

각 칸은 쓰기 / 보기 / 못 보는 것. A=발주하는 판매자, B=공급하는 판매자, 미가입=연결 없는 거래처.

| 대상 | A | B | 시스템 | 미가입 거래처 |
| --- | --- | --- | --- | --- |
| 연결·초대 | 초대 발급·거두기, 연결 회수 / 자기 연결, 초대의 상태와 기한 / 상대의 다른 연결, 거절한 사람·판매자·시각 | 코드 확인·수락·거절·연결 회수 / 자기 연결, 코드가 맞을 때만 초대한 사업자명 / A의 카드 설정, 코드가 틀렸을 때 초대한 사업자명 | 만료·잠김 / 전체 | 없음 / 없음 / 전부 |
| 발주 차수·줄 | 생성·전송 / 전부 / 없음 | 확인·품절과 출고 불가·보낼 수 있어요 회신 / 활성 연결 귀속 차수·줄 / 회수·과거 연결·미귀속 차수, 판매처·금액·원가·다른 거래처 줄 | 전이 / 업무 범위 / — | 쓰기 없음 / A가 전달한 기본 파일만 / 시스템 화면 전부 |
| 수취인 | 가림·관리 / 자기 / — | 없음 / 활성 연결 귀속 줄의 배송값(열람 기록) / 구매자·회수 주소·가림 후 값·미귀속 | 가림·파기 / 필요 값 / — | 파일에 담긴 값만 |
| 송장 | 수동 입력 / 전부 / — | 건별·엑셀 제출 / 자기 줄 판 / 판매처 반영 자격 | 검증·반영 / 필요 판 / — | 없음 |
| 클레임 | 관리 / 전부(회신 글은 가림 전까지) / — | 회신(출고 중지·도착·검수, 늦은 답과 정정) / 활성 연결 귀속 줄의 회신 범위와 자기 회신 / 환불 금액·판매처 원 상태·구매자·회수 주소, 끊긴 연결의 회신 | 수집·전이 / 업무 범위 / — | 없음(판매자가 직접 연락) |
| 검수 사진(주인 A) | 없음 / 회신에 붙은 것 / 회신에 붙지 않은 것 | 올리기·붙이기(§19.29.3의 조건) / 활성 연결에서 자기가 올린 것 / 끊긴 연결의 것 | 기한 뒤 지움 / 전부 / — | 없음 |
| 발주 파일 | 생성·내려받기 / 자기 / — | 없음 / 귀속 차수의 허용 파일(기록) / 과거 연결 파일 | 생성·보존 / 허용 범위 / — | 판매자가 전달한 파일 |
| 공급 상품·재고 가능 상태 | 자기 옵션 대응 / 공유 상태 값 / B 수량·원가·다른 거래처, B가 "나가지 않았어요"를 눌렀는지 | 공급 상품 공개·상태 원천·"나가지 않았어요"(§19.25.3) / 자기 전부 / A의 판매처·판매 금액 | 상태 산출 / 전부 / — | 없음 |
| 송금 집계 | 집계·완료 표시·완료 취소 / 전부 / — | 없음 / 없음(BR-023 비공개) / 전부 | 집계 / 전부 / — | 없음 |
| 송금 계좌 판(T277-111) | 등록·교체(대표) / 은행명·끝 4자리·판 이력, 원문은 대표 본인 명시 요청 때 전용 경로(열람 감사) / 일반 경로의 원문 | 없음 / 없음 / 전부 | 없음 / 암호문은 복호화 함수만 / — | 없음 |
| 자동 전환 기록(T277-111) | 되돌림(automatic→review)·자격 충족 뒤 재전환 / 자기 거래처의 평가·자격·전환·되돌림·종료 기록 / — | 없음 / 없음 / 평가·전환·되돌림·종료 전부 | 평가·전환·회수 때 종료 / 전부 / — | 없음 |
| 열람 기록 | 없음 / 자기 거래 감사 / — | 직접 쓰기 없음 / 개인정보 없는 자기 행위 / A 내부 감사 | 추가 / 감사 범위 / — | 없음 |
| 푸시 구독 | 자기 기기 / 자기 / 남의 구독 | 자기 기기 / 자기 / 남의 구독 | 전달 / 암호값(전달 역할만) / — | 없음 |

### 19.16 수불·재고 범위와 단위 (T277-107, BR-020)

승인 원문은 main `5809c5c`의 [BR-020](../SERVICE_SPEC.md#BR-020)이다. 범위: 판매 옵션별 현재고, 입고·출고·조정·취소 복원·반품 복원 원장(추가 전용), 위탁 재고 관리 끔/다시 켬, 품절·안전재고 부족·음수 재고 불일치 알림, 추천 발주 수량(표시 전용), 단일 창고. 다중 창고·자동 발주 실행·바코드·FIFO는 2단계, LOT은 없음(DEC-043 ④). 단위는 **판매자·판매 옵션(`sale_options`)당 한 줄**, 수량은 정수(개)만이다.

### 19.17 현재고와 원장 (T277-107)

| 신규(migration 예정) | 열·제약 |
| --- | --- |
| `inventory_settings` | seller_id, sale_option_id, tracking_enabled bool, safety_stock int≥0?(NULL=미설정 → 안전재고 부족 알림 꺼짐, 0 → 품절 알림만), target_stock int?(NULL=미설정. 아래 목표 재고 CHECK), manual_sold_out bool(공급 측 수동 품절, BR-021), revision, updated_at. PK `(seller_id,sale_option_id)`, 옵션 복합 FK |
| `inventory_balances` | seller_id, sale_option_id, on_hand bigint?(NULL=기초 재고 미입력), balance_state(`미입력`/`확인됨`/`재확인대기`), stock_level(`정상`/`안전재고부족`/`품절`/`불일치`)?, version bigint, level_changed_at?, updated_at. PK `(seller_id,sale_option_id)`. `id`는 `sale_option_id`와 같은 생성 열이다(`so_event_guard`가 `seller_id`·`id`·`version`으로 대상을 읽음, §19.28.1). `on_hand IS NULL ⇔ balance_state='미입력'`(CHECK). 음수 허용 |
| `inventory_ledger` | id, seller_id, sale_option_id, balance_version bigint(이 줄을 만든 UPDATE 뒤의 `inventory_balances.version`), kind(`opening`/`receipt`/`dispatch`/`cancel_restoration`/`return_restoration`/`adjustment`/`reversal`), delta bigint, balance_after bigint, source_kind(`order_item`/`manual`/`tracking_resume`/`carried_balance`, 거래 표가 생길 때 `trade_inbound_line` 추가), order_item_id?, fulfillment_run_id?, trade_inbound_line_id?(SPL-1 migration에서 추가, §19.28.2), source_event_key text?, replenishment_unrelated bool(기본 false, `receipt`만 true 가능), restores_ledger_id?, reverses_ledger_id?, reason?, actor_type, actor_id?, occurred_at, recorded_at. 추가 전용: 앱 역할 UPDATE/DELETE 권한 없음 + 거부 트리거. 수정은 `reversal`·`adjustment` 행 추가로만(BR-020 rollback). UNIQUE `(seller_id,sale_option_id,balance_version)`이 줄의 순서다. `recorded_at`은 잔액 행을 잠근 뒤의 `clock_timestamp()`다. transaction 시작 시각인 `now()`를 쓰지 않는다(§19.28.4). 옵션당 `opening` 하나(부분 UNIQUE). 주문·원장 참조의 FK 여부는 §19.28.2, 5년 접기는 §19.28.4 |

목표 재고 CHECK(BR-020, `inventory_settings_target_above_safety`): `target_stock IS NULL OR target_stock > COALESCE(safety_stock, 0)`. 안전재고가 없거나 0이면 목표는 1 이상이다. `safety_stock >= 0` CHECK가 따로 있으므로 이 식을 지난 목표는 언제나 1 이상이다. 그래서 `target_stock`에 0 이상 CHECK를 따로 두지 않고, 목표 0은 저장되지 않는다. 안전재고의 0 이상 CHECK는 이 식이 기대므로 뺄 수 없다. 거부하는 순서와 결과 코드는 §19.22다.

kind별 CHECK(BR-020 수량 규칙): `receipt`는 delta≥1, `dispatch`는 delta≤−1, `cancel_restoration`·`return_restoration`는 delta≥1이고 `restores_ledger_id` 필수, `opening`은 delta≥0(이전 잔액 NULL에서 시작, `carried_balance`인 이월 줄만 음수 가능), `adjustment`는 delta≠0, `reversal`은 `reverses_ledger_id` 필수·delta=원 행의 반대값·원 행당 하나(부분 UNIQUE). 판매자가 넣는 값으로 음수가 되지 않게 `adjustment`·`reversal`은 delta>0이거나 balance_after≥0이어야 한다(BR-020, §19.19).

원인 사건 멱등(BR-020 "주문줄/출고 ID + 사건 유형 + 외부/클레임 사건 ID"): `(seller_id,source_kind,COALESCE(order_item_id,trade_inbound_line_id),kind,source_event_key) WHERE source_event_key IS NOT NULL` 부분 UNIQUE. 같은 사건 재수신은 UNIQUE 충돌로 기존 행을 유지한다(BE는 충돌을 성공 재생으로 처리). 복원 상한: 같은 `restores_ledger_id`를 가리키는 복원 delta 합은 원 출고 delta의 절댓값을 넘을 수 없다 — 제약 트리거가 원 출고 행 기준으로 합을 검사하며, 같은 옵션의 모든 복원은 현재고 줄 UPDATE(§19.19)로 먼저 직렬화되므로 동시 복원도 상한을 넘지 못한다.

불변식: **현재고 = 원장 증감 합**(기초 재고 미입력 옵션은 원장 행 0개·현재고 NULL). 대조 쿼리(정합 점검·migration 시험에 사용):

```sql
SELECT b.seller_id, b.sale_option_id, b.on_hand, SUM(l.delta) AS ledger_sum, COUNT(l.id) AS rows
FROM inventory_balances b
LEFT JOIN inventory_ledger l ON l.seller_id=b.seller_id AND l.sale_option_id=b.sale_option_id
GROUP BY b.seller_id, b.sale_option_id, b.on_hand
HAVING (b.on_hand IS NULL AND COUNT(l.id) > 0)
    OR (b.on_hand IS NOT NULL AND b.on_hand IS DISTINCT FROM SUM(l.delta));
-- 결과 0행이어야 한다. 각 원장 행의 balance_after도 같은 옵션의 balance_version 순 누적합과 같아야 한다.
```

### 19.18 차감·복원 시점 (T277-107, BR-020)

- 기초 재고: 재고 관리를 켜도 판매자가 기초 재고(정수 ≥0)를 넣기 전에는 `미입력`이다. 입력 시 `opening` 행 1건과 `확인됨` 전환을 한 transaction으로 남기고, 이때부터 차감·판정이 동작한다. 미입력 옵션을 0으로 채우지 않는다(BR-018).
- 출고 차감: 송장 확정·발송 처리 완료 시점(거래 연결 상대의 송장 반영으로 출고가 확정된 시점 포함)에 1회. 수량은 판매자 자기 주문이면 그 이행이 나간 발주 줄의 `quantity × mapping_multiplier`(내 판매 옵션 수량, §16.5. `mapping_rules`를 다시 읽지 않으며 직접 입력처럼 내 판매 옵션을 센 주문은 배수가 1이다), B2B 수신 행이면 이미 B 단위로 고정된 `trade_inbound_lines.quantity` 그대로다(거래 연결 배수를 다시 곱하지 않음, R179 §19.26.5). **거래 연결 직배송 줄은 출고 주체 B만 차감하고 A는 자기 옵션 재고를 차감하지 않는다**(BR-020 R180). 송장 **접수**(`submitTradeTracking`·일괄 가져오기 행 성공)는 송장 정보만 기록하고 차감하지 않는다(BR-020·API ad456b4 "공급자 송장 접수만으로 차감하지 않음"). 차감의 원인 사건은 **출고 확정 사실**뿐이다: 판매자 출고 경로는 `fulfillment_runs.dispatched_confirmed_at`이 처음 채워지는 transaction(원인 사건 키 = 그 이행 ID + `dispatch` + 확정 사건 ID), B2B 수신은 연결된 A 줄의 이행이 출고 확정되는 같은 transaction에서 B 수신 행 `dispatched_at`·`dispatch_event_key`를 채우고 차감한다(원인 사건 키 = 수신 행 ID + `dispatch` + 그 확정 사건 ID). 송장 접수와 출고 확정은 다른 사실·다른 명령이다. 거래 연결 배수(`trade_product_link_buy_ends.quantity_multiplier`)는 게시 때 수신 행에 한 번만 반영된다. 연결이 회수된 뒤에도 회수 전에 게시된 줄의 B 차감은 시스템 사실로 수행한다(§19.26.6). 주문 접수·발주 단계에서는 미리 빼지 않는다. 재고 관리 끔·`미입력`·`재확인대기` 옵션은 차감하지 않는다. **우리가 만든 교환 재발송 이행**의 TRN-ORD-45도 `dispatched_confirmed_at`을 처음 채우므로 같은 규칙으로 내보낸 쪽을 한 번 뺀다(BR-020). 키에 이행 ID가 있어 원 출고와 겹치지 않으며, 전이 번호로 가르지 않는다. 받은 발주 줄이면 TRN-ORD-24와 같은 함수(`so_trade_confirm_dispatch`)를 거친다.
- 취소 복원: 차감 전 취소는 원장 변동 없음. 차감 뒤에는 출고 확정 뒤 취소된 상품주문에서 **실제로 내보내는 쪽**이 "나가지 않았어요"를 누른 때에만 `cancel_restoration`을 남긴다(BR-020, SCN-STOCK-07). 직접 출고는 판매자, 거래 연결 직배송은 공급하는 B다. 되돌리는 수는 그 출고에서 아직 되돌리지 않은 전부다. 누른 사람에게 수량을 묻지 않는다. 취소 완료나 BEH-CANCEL의 전이만으로는 복원하지 않는다. 저장, 확인 순서, 거부 코드는 §19.25.3이다.
- 반품 복원: 반품 요청·회수 완료만으로는 복원하지 않는다. 회수 완료 뒤 판매자(또는 출고 주체)가 재판매 가능 양품 수량(0~원 출고 수량, 내 판매 옵션 단위라 배수를 다시 곱하지 않음)을 확인해 "재고 복원"을 확정한 명령에서만 그 수량만큼 `return_restoration`. 0이면 행을 만들지 않는다. 불량·폐기 수량은 복원하지 않는다.
- 입고·조정: 판매자 수동 입력. `receipt`는 양의 정수, 실사 조정은 0이 아닌 변화량 또는 목표 잔액(≥0) 입력 시 잠근 현재 값과의 차이를 `adjustment`로 남긴다. 입고는 열린 보충 발주 기록을 먼저 적은 것부터 줄인다(§19.28.3).

### 19.19 동시 차감 정합·음수 재고 (T277-107, BR-020)

- 차감·복원·입고는 **현재고 줄의 단일 조건부 UPDATE**로 한다: `UPDATE inventory_balances SET on_hand=on_hand+$delta, version=version+1 ... WHERE seller_id=$s AND sale_option_id=$o AND balance_state='확인됨' RETURNING on_hand, version` 뒤 같은 transaction에서 원장 행(`balance_after`=반환값)을 넣는다. 읽고-계산-쓰기가 없으므로 행 잠금만으로 동시 차감이 직렬화된다. 출고·복원에서 0행은 언제나 **차감 대상 아님**이다(행 없음·미입력·재확인대기·재고 관리 끔). 출고는 원장 줄 없이 원인 결과를 `no_effect`로 남기고, 출고한 쪽이 누르는 "나가지 않았어요"는 거부한다(§19.25.3).
- **끈 옵션이 빠지지 않는 까닭**: 끌 때 `확인됨`을 `재확인대기`로 바꾸므로(§19.20) 위 조건만으로 걸러진다. 끔·켬은 설정을 바꾸기 전에 같은 잔액 행을 먼저 잠근다. 끄기가 먼저면 기다리던 출고는 바뀐 `balance_state`를 다시 읽어 0행이고, 출고가 먼저면 켜져 있던 때의 출고로 한 번 빠진 뒤 꺼진다. 조건에 `inventory_settings.tracking_enabled`를 조인하는 안은 버렸다. READ COMMITTED에서 잠금을 기다린 UPDATE는 잔액 행만 다시 읽고 조인한 설정 행은 옛 값을 써서, 끈 뒤에도 차감된다(§19.28.8에서 확인).
- 판매자가 화면에서 보던 값으로 조정하는 요청은 **version CAS**(`WHERE version=$expected`)로 오래된 화면의 덮어쓰기를 거부한다(SQLSTATE 40001, HTTP 변환은 BE).
- 잠금 순서: 여러 옵션의 현재고를 한 transaction에서 바꾸면 옵션 UUID 오름차순. §12.1 잠금 종류 순서의 맨 끝(차수 다음)에 `재고 현재고`를 두었다. 거래 연결 함수는 호출자와 무관한 공통 순서 **인증 문맥 → (사업자명을 확인하는 동작만) 자기 `sellers` 행 `FOR SHARE`(§20.5) → (초대를 만들거나 바꾸는 동작만) 초대 행(id 오름차순) → 거래 연결 행(id 오름차순) → 공급 상품 연결 행(id 오름차순) → (공급처가 등록한 발주 시각과 쉬는 날을 받아 쓰는 동작만) 판매자의 발주 달력(공유, §27.13, T277-195부터) → 관련 판매자 root(seller_id 오름차순) → 테넌트 자료(seller_id 오름차순) → 재고 현재고(seller_id·옵션 id 오름차순)**로 잠근다(§12.1, R179 §19.26.3). 호출자 기준(자기 → 상대) 순서는 두 방향 연결에서 뒤집혀 교착이 나므로 쓰지 않는다(R178). R179: 판매자 한 명의 재고 transaction(입고·조정·설정·재고 관리 켬/끔·반품 복원 확인)은 거래 연결·공급 상품 연결 행과 상대 테넌트를 잠그지도 쓰지도 않고, 공유 상태 변화는 같은 transaction의 B 소유 outbox 행으로만 남긴다. 그래서 "재고 현재고 먼저, 연결 행 나중"의 역전이 생기지 않는다.
- 음수 재고(BR-020 원문): 실제 출고 차감은 거부하거나 0으로 자르지 않고 **음수 잔액을 그대로 기록**한다. 현재고가 0 미만이 되는 transaction에서 `stock_level='불일치'`와 예외 "재고 불일치(음수 재고 · 실사 확인 필요)"를 만들고, 0 이상이 되면 자동 해소한다. **음수는 실제 출고에서만 생긴다**(BR-020, SCN-STOCK-11). 판매자가 넣는 값은 목표 잔액 ≥0이고, 줄이는 변화량은 결과가 0보다 작아지면 저장하지 않는다. 판매자가 넣는 값은 먼저 잔액 행을 `FOR UPDATE`로 잠그고 `balance_state`를 본다. `확인됨`이 아니면 재고 관리가 꺼졌거나 확인 전이라는 거부이고 UPDATE를 하지 않는다. `확인됨`이면 위 UPDATE에 `AND ($delta >= 0 OR on_hand + $delta >= 0)`를 더해 실행한다. 행을 이미 잠갔으므로 이때의 0행은 음수가 되는 경우뿐이고, 결과 코드 `below_zero`와 줄일 수 있는 수 `greatest(on_hand,0)`를 돌려준다. 출고 차감에는 이 조건을 붙이지 않으므로 `below_zero`가 나오지 않는다. §19.17의 CHECK가 같은 규칙을 한 번 더 막는다. 이미 음수인 옵션에 입고나 늘리는 조정을 넣어 결과가 아직 음수인 것은 받는다.

### 19.20 위탁(재고 관리 끔)·다시 켬 (T277-107, BR-020)

- 끔: 잔액 행을 잠근 뒤 `tracking_enabled=false`, `stock_level` NULL로 하고 `balance_state`가 `확인됨`이면 `재확인대기`로 바꾼다(`미입력`은 그대로). 꺼진 옵션에는 `확인됨`이 없으므로 차감 UPDATE(§19.19)에 걸리지 않는다. 화면의 상태는 `tracking_enabled`를 먼저 읽으므로 "재고 관리 끔"이다. 기존 원장·현재고는 삭제하지 않고 보존한다. 꺼진 동안 자동 차감·복원·품절/안전재고 판정과 알림을 하지 않는다(원장 행 없음). 공유 상태는 수동 품절 여부로만 `available`/`out_of_stock`(§19.7).
- 다시 켬: 켜기와 수량 확인은 다른 명령이다(§19.25.8의 표). 예전 잔액이 있는 옵션은 `resume`으로 켠다. 잔액 행을 잠근 뒤 `tracking_enabled=true`로만 바꾸고 `balance_state`는 끌 때 정한 `재확인대기` 그대로다(TRN-STOCK-02). 기초 재고를 넣은 적이 없는 옵션은 `미입력` 그대로 `initial`로 켠다(TRN-STOCK-01). 재확인 전에는 차감하지 않고 공유 상태는 `unknown`. `재확인대기`로 켜진 뒤 판매자가 "기존 잔액 유지"(`retain`)를 확인하면 원장 행 없이 `확인됨`으로(예전 잔액이 음수면 받지 않고 센 수량만 받는다, BR-020·SCN-STOCK-04), 새 실사 수량(`count`, ≥0)을 넣으면 차이를 `adjustment`(source `tracking_resume`) 1건으로 남기고 `확인됨`으로 바꾼다(차이가 0이면 줄 없음). 꺼진 채로는 `retain`과 `count`를 받지 않는다. 꺼진 동안의 출고는 소급 차감하지 않는다.

### 19.21 품절·안전재고 판정과 알림 (T277-107, BR-020)

판정(재고 관리 켬 + `확인됨`): `현재고 < 0` → `불일치`(최우선), `현재고 = 0` → `품절`, `0 < 현재고 ≤ 안전재고`(안전재고 > 0) → `안전재고부족`, 그 밖 → `정상`. 안전재고 NULL이면 부족 판정을 하지 않고 품절만 판정한다. 끔·`미입력`·`재확인대기`이면 `stock_level`은 NULL이며 알림과 추천 계산에서 빠진다. BR-020과 BEH-STOCK이 같은 판정이다(R242). 상대에게 보이는 공유 상태는 BR-021대로 0과 음수가 모두 품절이다(§19.7).

- `stock_level`은 현재고·설정을 바꾸는 같은 transaction에서 다시 계산한다. **값이 바뀔 때만** `level_changed_at`·`state_events`(domain 신규 `inventory`, 기존 대상 열 `sale_option_id` 사용)·예외를 만든다. 같은 상태 반복은 사건·알림을 만들지 않는다. 보충 발주를 적은 사건(TRN-STOCK-21·28~30)만 같은 상태로 남긴다.
- 예외는 기존 `exceptions`에 `cause_domain='sale_option'`, `cause_id`=판매 옵션 ID로 남긴다. kind는 `stock_negative`·`stock_out`·`stock_low`이고 셋 가운데 **옵션당 하나만** 열린다. 지금 `so_relational_guard`는 `sale_option`을 모르는 도메인으로 거부하므로 재고 migration이 한 갈래를 더한다. 고른 까닭과 여닫는 순서는 §19.28.1이다. `정상`으로 돌아오면 자동 해소한다.
- `stock_low`는 `안전재고부족`이면서 추천 발주 수량이 1 이상이거나 추천을 계산하지 못할 때만 연다(§19.28.1). 보충 발주를 적어 추천이 0이 되면 닫고, 기록을 닫거나 줄여 다시 1 이상이면 연다(TRN-STOCK-09·21). `stock_out`과 `stock_negative`는 보충 발주로 닫지 않는다(TRN-STOCK-29·30).
- 실제 웹 푸시 발송은 §19.10 발송 원장이 맡는다. 수불 쪽은 상태 사건과 예외까지만 만든다.
- 거래 연결 상대에게 보이는 상태는 이 내부 판정과 별개인 BR-021 4종 코드이며 §19.7이 이 절의 저장 값을 읽어 계산한다.

### 19.22 추천 발주 수량 계산 입력 (T277-107, BR-020)

산식은 BR-020 원문을 따른다. `기준 목표`는 목표 재고가 `COALESCE(안전재고, 0)`보다 크면 목표 재고, 목표 재고가 없거나 그 이하이면 `안전재고 × 2`(bigint로 계산), 안전재고도 없으면 없음이다. `추천 발주 수량 = max(기준 목표 − 현재고 − 미입고 진행 발주 수량, 0)`. 표시 전용이며 자동 발주를 실행하지 않는다. DB는 결과를 저장하지 않고 입력만 둔다: `inventory_settings.target_stock`·`safety_stock`, `inventory_balances.on_hand`. 계산 대상은 재고 관리 켬 + `확인됨` 옵션이다. 미입고 진행 발주 수량은 그 옵션의 열린 보충 발주 기록의 남은 수량 합이다(§19.28.3). 열린 기록이 없으면 0이고, 읽지 못했을 때만 모르는 값(null)이다. 모르면 추천도 null이고 안전재고 부족은 할 일로 센다(BR-020). 안전재고와 목표 재고가 둘 다 없으면 기준 목표가 없어 추천을 보이지 않는다(TRN-STOCK-28). 목표 재고가 안전재고 이하인 갈래는 §19.17의 CHECK 때문에 저장된 행에서는 나오지 않지만 계산식에 남긴다(BR-020). 시험은 계산식에 값을 직접 넣어 한다: 안전 20, 목표 20, 현재고 20, 미입고 0이면 추천 20이다.

**목표 재고의 저장과 거부(BR-020, R242).** `so_inventory_update_settings`는 안전재고, 목표 재고, 품절 표시 셋을 한 번에 받아 셋 다 바꾼다. 그래서 저장된 값과 섞지 않고 **이번에 보낸 두 값만** 비교한다.

- 순서는 권한 → 같은 키의 재생 → 목표 재고 비교 → 잔액 행 잠금 → 기대 판(§19.25.2)이다. 목표가 틀리고 판도 다르면 `target_not_above_safety`를 준다.
- 보낸 목표가 null이 아니고 `COALESCE(보낸 안전재고, 0)` 이하이면 아무것도 저장하지 않고 결과 코드 `target_not_above_safety`와 `safety_stock`을 돌려준다. 접수도 남기지 않는다. 안전재고를 목표 이상으로 올리면서 목표를 그대로 보낸 요청도 같다. 서버가 목표를 대신 고치거나 비우지 않는다.
- 돌려주는 `safety_stock`은 저장된 값이 아니라 **이번에 보낸 안전재고**다. 보낸 값이 null이면 null을 준다. 0으로 바꾸지 않는다(정하지 않은 값은 0이 아님, BR-018). 이때 목표는 1 이상이면 된다. 요청의 세 값은 모두 필수라 칸을 빼고 보낸 요청은 DB를 부르기 전에 API가 거부한다. DB 함수의 인자에도 기본값을 두지 않는다.
- 서버가 같은 식으로 먼저 걸러도 된다. 함수를 거치지 않은 쓰기는 CHECK가 23514로 거부한다.

### 19.23 단일 창고와 2단계 이관 메모 (T277-107)

지금은 창고 열을 두지 않는다. 2단계 다중 창고 때: `warehouses(seller_id,id,...)` 추가 → 판매자마다 기본 창고 1행 backfill → `inventory_balances`·`inventory_ledger`·`inventory_settings`에 `warehouse_id`를 기본 창고로 채워 추가 → PK/UNIQUE를 `(seller_id,warehouse_id,sale_option_id)`로 바꾼다. 원장은 추가 전용이라 backfill은 새 열 채우기만이며 증감 값은 바꾸지 않는다. LOT은 계획하지 않는다.

### 19.24 보존·이관·되돌리기·미정 (T277-106·107 공통)

| 대상 | 보존 | 상태 |
| --- | --- | --- |
| `inventory_ledger`·보충 발주 기록과 줄임 근거 | 기록한 시각부터 5년. 오래된 원장 줄은 그때까지의 잔액을 시작 줄 하나로 접는다. 판매자 탈퇴 30일 뒤 전부, 백업은 각 기한 +7일(§19.28.4) | 확정(BR-020·DEC-035, R214) |
| `inventory_cause_results`·재고 상태 사건·닫힌 `sale_option` 예외 | 기록한 시각부터 5년(예외는 닫힌 시각부터). 탈퇴와 백업은 위와 같음(§19.28.4) | 확정(BR-020·DEC-035, R242). 원인 결과는 원장 줄과 같은 사실이라 같은 기한을 쓴다 |
| `inventory_balances`·`inventory_settings` | 지금 값이라 5년으로 지우지 않는다. 판매자 탈퇴 30일 뒤 삭제 | 확정(BR-020·DEC-035) |
| `trade_access_logs` | 제안 5년 | 서비스 기획 총괄 확인 필요 |
| 회신·회신 사진 행(`trade_replies`·`trade_reply_files`) | A의 주문 기록과 함께 5년 | 확정(DEC-035) |
| 회신의 사유·이상 내용 글, 회신에 붙은 검수 사진 | 그 주문을 가릴 때 지움. 이미 가려진 주문에 뒤늦게 온 것은 열린 클레임이 없을 때 마지막 종결 + 30일(§19.29.3) | 확정(BR-009·DEC-024, R245·R255 3번). 사유 종류는 남긴다 |
| 회신에 붙지 않은 검수 사진 | §19.29.3의 기한 뒤 지움. 클레임이 열려 있어도 지움 | 확정(R251) |
| 초대 결정 접수(`trade_invitation_decision_receipts`) | 그 초대가 닫힌 뒤 30일. 닫힘은 수락, 거절, 거둠, 잠김, 기한 지남이다. 요청한 쪽이 탈퇴하면 늦어도 탈퇴 접수 30일 뒤. 백업은 각 +7일 | 확정(BR-024, R273) |
| 회신·송장의 명령 접수(`trade_command_receipts`) | 그 명령이 만든 회신이나 송장 기록과 같은 기간. 요청한 쪽이 탈퇴하면 늦어도 탈퇴 접수 30일 뒤. 백업은 각 +7일. 상대에게 남는 회신과 송장 기록은 지우지 않는다. FK가 없어 A의 기록과 함께 저절로 지워지지 않으므로 지우는 일을 따로 만든다(T277-144) | 확정(BR-024, R273). 지운 뒤 같은 요청이 오면 §19.29.7 |
| "나가지 않았어요"의 거래 명령 접수(`trade_command_receipts`) | 그 접수가 가리키는 원인 결과와 함께 지운다. 원인 결과는 `cancel_restoration` 원장 줄을 5년 뒤 접을 때 지워진다(§19.28.4). 이미 되돌린 출고에 성공을 준 접수도 같은 원인 결과를 가리키므로 같다. 요청한 B가 탈퇴하면 늦어도 탈퇴 접수 30일 뒤. 백업은 각 +7일. 지우는 일은 접는 함수에 더한다(T277-155) | 회신과 송장의 접수를 그 기록과 같은 기간 두는 BR-024(R273)의 규칙을 재고 기록에 쓴 DB 판단. 탈퇴·백업 기한은 확정 |
| 초대·연결·끝·귀속·수신 행 | 분류·기간 미정. 판매자 탈퇴+30일 전체 파기(DEC-035)와 상대 판매자 이력 보존의 충돌 정리 필요 | 서비스 기획 총괄 |
| 발송 원장·구독 | 발송 원장 30일, 끝난 구독 행은 그 발송 기록이 지워진 뒤 정리(§19.10) | 확정(SERVICE_SPEC, PR #153) |
| 송금 정산 | 미정 | 오너·서비스 기획 총괄 |

이관: 모든 새 표는 빈 상태로 시작해 **필수 backfill이 없다**. 기존 표에는 허용 값 추가와 NULL 허용 열 추가만 있고 기존 행 값은 바꾸지 않는다. `shipments.submitted_by`는 예외로 NOT NULL을 풀고 CHECK로 묶는다(§19.29.2). 재고 원장은 판매자가 기초 재고를 입력할 때 `opening` 행으로 시작한다(BR-020). 되돌리기: 데이터가 생기기 전에는 새 함수·정책·표 제거와 확장한 CHECK 값 원복 순서로 되돌린다. 데이터가 생긴 뒤에는 거래·감사·재고 사실이 사라지므로 보존·의존성 확인과 승인된 복구 절차 없이 DROP하지 않는다. migration 필수 시험: 기존 정책·판매자 표·함수·migration 바이트 보존 대조, §19.6의 교차 테넌트 음성 시험, 현재고=원장 합 대조, 두 transaction 동시 차감·동시 수락/회수 경합(실제 PostgreSQL 17), 회신과 초대의 시험(§19.29.9).

API 교차 확인 필요(T277-108): 초대 발급·수락 응답과 토큰/코드 전달 형식, 연결 회수 주체, 일괄 송장 부분 성공과 행별 결과, 파일 실제 수신 시점과 열람 기록 원자성, 열 고정 함수의 반환 열과 DTO 이름, 재고 조정 CAS 실패 표현, 공유 재고 상태는 BR-021 코드 4종(`available`·`low_stock`·`out_of_stock`·`unknown`)을 그대로 쓰는지, 공급 상품 연결 제안·승인·재확인·해제 명령, 반품 복원 확인(양품 수량)·재고 관리 다시 켬 확인 명령, 원장 원인 사건 멱등 충돌의 응답, 송금 완료 명령의 멱등·완료 뒤 거부 오류. API 문서가 필드를 더 요구하더라도 판매 금액·원가·다른 거래처 비노출과 과거·회수 연결 비공개는 완화하지 않는다.

미정·기획 확인 목록: B측 B2B 이력의 회수 뒤 범위, 다단계 전달(A→B→C), 거래 상대의 회신과 초대에서 남은 물음(§19.29.8), 기존 3pl 행 자동 전송 처리, portal_grants·share_attempts 물리 종료 시점, 구독 정기 정리 기준, T277-111 남은 미정(`send_mode='manual'`의 뜻, 클레임 없는 사후 조정의 참조 — §19.27.9; ⓐ~ⓖ는 main `dda590e`로 확정), 재고·공급 상품 연결에서 남은 물음(§19.28.9), 재고 밖의 보존 기간. BR-024가 정한 초대의 유효 기간·확인 코드 길이·틀린 횟수와, BR-020·BR-021이 정한 값(기초 재고 null, 정수 수량, 음수 허용과 불일치 알림, 끔/다시 켬 재확인, 차감·복원 시점·부분 복원·멱등·상한, 안전재고 판정, 추천 산식, 공유 4종과 구매 측 동작, 미입고의 원천, "나가지 않았어요", 공급가와 배수를 정하는 쪽, 재고 기록 5년)은 미정이 아니다.

### 19.25 교차 검토 1회차 반영 (R176, API PR #119 고정판 `2c01026`)

> 변경 이력: 2026-12-21 · 데이터베이스 설계 · 풀스택 R176 답(DB head `c5ca713` ↔ API PR #119 `2c010260aaaa3aa117180dfd6102a6449fba761f`) 반영. 기준판은 main `5809c5c` 그대로다. 이 절이 §19.3~19.22의 같은 주제 문장과 다르면 이 절이 우선한다. 함수 이름·시그니처는 아직 **승인 전 제안**이다. 웹 푸시·송금·자동 전환·24시간 무인(§19.10~19.13)은 API T277-105 범위라 이번 대조에서 뺐고 내용은 그대로 둔다.

#### 19.25.1 receipt의 연결 범위와 재생 순서 (R178 개정)

- **기존 `command_receipts`는 바꾸지 않는다.** 표·UNIQUE `(seller_id,actor_type,actor_id,operation_kind,idempotency_key)`·비거래 키 의미 모두 그대로다. R176판의 `command_receipts.trade_link_id` 열 안은 걷어냈다.
- 거래 operation의 receipt는 호출자 테넌트 소유의 신규(migration 예정) `trade_command_receipts`에 둔다. 열: id, seller_id, actor_type(`owner`), actor_id, operation_kind, trade_link_id, idempotency_key, request_digest, status, response_ref?, received_at, completed_at?. 제약: `UNIQUE(seller_id,id)`·`sellers` 복합 FK·FORCE RLS·`seller_id = so_seller_id()` 정책, UNIQUE `(seller_id,actor_type,actor_id,operation_kind,trade_link_id,idempotency_key)`. 같은 키라도 연결이 다르면 독립 범위다.
- 경계: 거래 operation(`createTradeInvitation`을 뺀 연결 경로 쓰기: `confirmTradeOrder`·`submitTradeTracking`·`replyTradeClaim`·`reportTradeOrderUnavailable`·`uploadTradeFile`·`createTradeTrackingImport`·`correctTradeTrackingRow`·`commitTradeTrackingImport`·`revokeTradeConnection`·공급 상품 4종·직배송의 "나가지 않았어요"(operation 이름은 T277-153이 정함))은 `command_receipts`에 쓰지 않는다. 비거래 operation은 새 표에 쓰지 않는다. 각 삽입 함수가 operation 목록으로 강제한다. `createTradeInvitation`·`revokeTradeInvitation`은 연결이 아직 없으므로 기존 `command_receipts`(A `owner`)에 남는다.
- 재생: 같은 연결·같은 키에서 지문이 같으면 최초 결과 참조를 돌려주고, 지문이 다르면 409 `IDEMPOTENCY_KEY_REUSED`다. 지문에는 연결 ID·대상·입력·최초 판·검증된 업로드 ID를 넣는다. 순서는 현재 권한 재검사(§19.25.11) → receipt 재생 확인 → 판 CAS → 효과다. 회신과 송장은 업무 행을 잠근 뒤 receipt를 한 번 더 확인한다(§19.29.10의 3). 재생은 신규 쓰기 CAS보다 앞서고 권한 재검사보다 앞서지 않는다. 회신의 `response_ref`는 회신 ID만 담고, 사진은 재생할 때 지금 상태를 다시 읽는다. 출발 상태가 달라 거부한 요청은 접수를 남기지 않는다(§19.29.7).
- 초대 발급 재생: 원문 토큰·코드를 저장하지 않으므로 같은 발급 재생의 `token`·`confirmationCode`는 `null`이다.

**초대의 코드 확인·수락·거절.** 연결이 아직 없으므로 공유 사실 표 신규(migration 예정) `trade_invitation_decision_receipts`에 둔다. 앞 판의 수락 전용 접수 표를 넓히고 이름을 바꾼 것이다. 범위는 **초대·발급 판매자·요청한 사용자**이고, 지문은 초대 ID와 결정만 담는다. 판매자는 지문에서 빼고 열로 비교한다. 열과 제약, 접수를 남기는 경우는 §19.29.6이다. 요청자의 접수와 A 초대 사이에 교차 테넌트 FK를 두지 않는다.

처리 순서와 판정(자세한 것은 §19.29.6):

1. 로그인 세션을 확인한다.
2. 초대 행을 잠근다.
3. 같은 키의 접수를 본다. 수락·거절의 성공은 같은 사용자가 지금도 접수에 적힌 판매자의 대표일 때만 재생한다. 코드 틀림과 잠김은 같은 사용자면 재생한다.
4. 끝난 상태 → 기한 → 자기 초대 → 코드 → 가입·대표를 차례로 보고 효과를 낸다.

| 상황 | 판정 | 저장 근거 |
| --- | --- | --- |
| `초대대기`·기한 안·토큰과 코드 일치·대표 | 최초 수락 또는 거절 효과 | 새 접수, 초대 `연결됨`(연결 생성) 또는 `초대거절됨` |
| 토큰은 맞고 코드가 틀림 | 횟수 +1, 5번째면 `초대잠김`. 결과로 돌려주고 commit | 새 접수 `code_mismatch` 또는 `locked` |
| 코드 확인이고 코드가 맞음 | 초대한 사업자명을 줌. 쓰는 것 없음 | 접수 없음. 다시 보내면 새로 판정 |
| 같은 키·같은 지문·저장된 틀림 | 정당한 재생. 코드를 다시 비교하지 않음. 고친 코드는 새 키로 | 접수의 `result` |
| 같은 키·같은 지문·저장된 성공 + 지금도 그 판매자의 대표 | 정당한 재생, 최초 결과 반환 | 접수의 `deciding_user_id`·`deciding_seller_id` |
| 저장된 성공 + 다른 사용자, 또는 대표 자격을 잃음 | 재생 아님. 이미 끝난 초대로 거부 | 접수와 불일치 |
| 같은 키·다른 지문(거절 뒤 수락 등) | 키 충돌로 거부 | 접수의 `request_digest` |
| 끝난 초대 또는 기한이 지난 초대 | 지금 상태로 거부. 횟수를 올리지 않음 | 초대 행의 `state`·`expires_at` |

**회수 명령 재시도.** `revokeTradeInvitation`·`revokeTradeConnection`의 재시도는 회수 결과(종결 상태와 회수 시각)만 재생한다. 재생 응답은 204이며 회수된 연결의 발주·클레임·파일·수취인을 읽거나 여는 경로가 되지 않는다. 회수 뒤 다른 모든 연결 함수(일반 거래 명령)의 재시도는 효과를 새로 내지 않으며, 아래 순서로 판별한다(R182 진단 두 갈래, R183 대응 확정, R184 조건 2 정정): **타 대상 가림 404 → 자기 연결 회수 거절 `link_revoked` 409(키·지문 불일치 포함) → 모든 증거가 맞을 때만 `link_revoked_after_effect` 409**. "자기 연결"은 현재 인증·자기 권한으로 호출자 귀속이 확인된 회수된 연결이다. 404 가림은 타 테넌트·알 수 없는 연결·다른 연결에만 쓰고, 자기 연결에서 클라이언트 키나 지문이 다른 요청은 404가 아니라 `link_revoked`다:

| 순서 | 판정(결과 코드) | 조건 | API 대응(R183) | 응답에 싣는 것 |
| --- | --- | --- | --- | --- |
| 1 | 가림 | 타 대상만: 타 테넌트·알 수 없는 연결·다른 연결(현재 인증·자기 권한으로 호출자 귀속이 확인되지 않음). 자기 연결의 키·지문 불일치는 여기에 넣지 않는다 | 404(존재를 드러내지 않음) | 없음 |
| 2 | 효과 없이 거절(`link_revoked`) | 자기 연결이 회수됨이고 3의 조건을 다 갖추지 못함(receipt 없음·미완료·회수 뒤 완료·클라이언트 키 불일치·지문 불일치 포함) | 409 `TRADE_CONNECTION_REVOKED`(retryable false) | 오류 코드만 |
| 3 | 최초 효과는 회수 전에 성립(`link_revoked_after_effect`) | 현재 인증(§19.25.11)·자기 권한·원 호출자·같은 불변 연결 ID·같은 operation·같은 멱등 키·같은 지문이 모두 맞고, 자기 테넌트 `trade_command_receipts`에 `completed_at < trade_links.revoked_at`인 성공 결과가 있음 | 409 `TRADE_CONNECTION_REVOKED_AFTER_EFFECT`(retryable false) | 오류 코드만 |

- 판정은 호출자 자기 receipt만 쓴다. 상대 테넌트 자료·연결 공유 사실의 업무 행은 증거로 쓰지 않는다.
- 클라이언트에는 접수 ID·시각·업무 본문(발주·송장·클레임·파일·수취인)을 전달하지 않는다. DB 함수 결과에 담기는 최초 receipt 참조는 서버 내부 판정용이며 응답에 싣지 않는다.
- 2·3 모두 "이미 성공한 효과의 재생"(최초 결과 본문 반환)과 409 `IDEMPOTENCY_KEY_REUSED`와 다른 코드다.
- 회수 명령 자체(`revokeTradeInvitation`·`revokeTradeConnection`)의 동일 재생은 위 문단대로 204다.

#### 19.25.2 재고 사용자 CAS와 직렬화 실패의 구분

- 옵션 재고의 판은 `inventory_balances.version` 하나다(설정 변경도 같은 줄의 version을 올림). API `OptionInventory.revision`의 원천이다.
- 사용자 변경 함수(`so_inventory_update_settings`·`so_inventory_activate`·`so_inventory_deactivate`·`so_inventory_record_receipt`·`so_inventory_adjust`·`so_inventory_confirm_return`)는 기대 판을 인자로 받아 `WHERE version=$expected`로 갱신하고, 0행이면 예외를 던지지 않고 **결과 코드 `version_conflict`와 현재 판**을 돌려준다(BE가 412 `VERSION_CONFLICT`로 바꿈). 기대 판 누락은 DB 호출 전에 API가 428로 끊는다.
- "나가지 않았어요"(`so_inventory_confirm_not_shipped`·`so_trade_confirm_not_shipped`)는 기대 판을 받지 않는다. 수량을 넣지 않는 요청인데 같은 옵션의 다른 출고 때문에 거부되기 때문이다. 판은 올린다.
- SQLSTATE 40001(직렬화 실패·교착 해소)은 사용자 판 충돌에 쓰지 않으며 BE가 전체 transaction을 다시 시도하는 대상으로만 남긴다. §12.1의 공통 root CAS(`so_mutation_cas`, 40001)와 이 재고 결과 코드는 서로 다른 진단이다.
- 자동 출고 차감·복원은 사용자 판을 검사하지 않고 판만 올린다. 그 사이 화면을 보던 사용자의 조정은 412가 된다.

#### 19.25.3 원장 원인 사건 결과와 재생

| 신규(migration 예정) | 열·제약 |
| --- | --- |
| `inventory_cause_results` | id(UNIQUE), seller_id, sale_option_id, cause_kind(`order_item`/`claim`, 거래 표가 생길 때 `trade_inbound_line` 추가), cause_ref uuid(FK 없음, §19.28.2), event_kind(`dispatch`/`cancel_restoration`/`return_restoration`), source_event_key text, effect_digest text(대상 옵션·수량·원 출고 행. `cancel_restoration`은 수량을 뺌), outcome(`applied`/`no_effect`), ledger_id?, recorded_at. PK `(seller_id,cause_kind,cause_ref,event_kind,source_event_key)`. 추가 전용. `outcome='applied'` ⇔ `ledger_id NOT NULL` |

원인 사건 처리는 이 표의 PK 삽입을 먼저 시도한다. 충돌하면 저장된 `effect_digest`와 이번 요청을 비교해 **같은 효과면 저장된 결과(원장 행 또는 효과 없음)를 성공 재생**하고, 다른 수량·대상이면 충돌 오류(사용자 명령은 409 `IDEMPOTENCY_KEY_REUSED`, 시스템 수집 경로는 예외 생성)로 돌린다. 성공 재생으로 바꾸는 것은 이 PK 제약 이름의 충돌뿐이고, 원장의 다른 UNIQUE·복원 상한·FK 위반은 성공으로 바꾸지 않는다. 양품 0 반품 복원처럼 원장 행이 없는 결과도 `no_effect` 행으로 남아 재생을 식별한다. `ledger_id`는 FK이고 원장 줄을 접을 때 이 행을 함께 지운다(§19.28.4). §19.17의 원장 부분 UNIQUE는 이 표의 보조 방어로 유지한다.

**"나가지 않았어요"(취소 복원, T277-143, T277-216 개정).** 출고 확정 뒤 취소된 상품주문에서 실제로 내보내는 쪽이 누른다(BR-020, R242). 되돌릴 수 있는 쪽은 **그 출고의 `dispatch` 원장 줄을 가진 쪽**이다. 직배송 줄은 A에게 `dispatch` 줄이 없으므로(§19.26.5) A가 자기 상품주문으로 눌러도 `not_deducted`다. 누른 사건은 이 표의 행과 `cancel_restoration` 원장 줄(행위자 `owner`)로 남고 새 표를 두지 않는다.

| | 직접 출고 | 거래 연결 직배송 |
| --- | --- | --- |
| 함수(신규, migration 예정) | `so_inventory_confirm_not_shipped`(T277-126) | `so_trade_confirm_not_shipped`(T277-155), B 세션 |
| 요청이 가리키는 것 | `order_items.id` | 거래 연결 ID와 `trade_inbound_lines.id`(= `TradeOrderLine.id`) |
| `cause_kind` / `cause_ref` | `order_item` / 상품주문 ID | `trade_inbound_line` / 받은 발주 줄 ID |
| `event_kind` / `source_event_key` | `cancel_restoration` / 되돌릴 `dispatch` 원장 줄 ID | 같음. B 원장의 줄 |
| 취소 확정 | 자기 `order_items.cancel_confirmed_at` | A의 같은 열. 누를 때 `so_trade_internal_primary_cancelled`(§19.26.2)로 읽음. B에 복사하지 않음 |
| 되돌리는 수 | 출고한 수(내 판매 옵션 단위, `dispatch` 원장 줄의 수) − 이미 되돌린 수(반품 복원 포함). 배수를 다시 곱하지 않음 | 같음. B 단위이고 배수를 다시 곱하지 않음 |
| 되돌리는 옵션과 새 원장 줄 | 원 `dispatch` 줄의 `sale_option_id`. `restores_ledger_id`는 그 줄 | 같음. `source_kind='trade_inbound_line'` |
| 명령 접수 | `command_receipts`. `response_ref`는 비움(§19.28.3) | B의 `trade_command_receipts`. `response_ref`는 `inventory_cause_results.id`(FK 없음). 기한은 §19.24 |
| 여는 때 | T277-126 뒤 | T277-155 뒤 |

- **요청에는 대상만 받는다.** 수량, 원장 줄 ID, 취소 사건 ID, 기대 판을 받지 않는다(§19.25.2). 접수의 지문은 대상 ID이고 직배송은 연결 ID를 더한다.
- **취소 확정은 조건일 뿐 키가 아니다.** 원장에 남는 사건은 판매처의 취소가 아니라 출고한 쪽이 누른 것이다. 출고 하나에 한 번만 되돌리므로 출고 줄의 ID로 충분하고, 판매처 취소 사건의 안정 ID(T277-114)는 필요 없다.
- **원 출고만 되돌린다.** 이행이 `kind='primary'`인 출고다. 교환 재발송(`kind='replacement'`)의 출고 줄은 대상이 아니다. 출고가 확정된 뒤 원 이행을 새로 만드는 전이가 없으므로 한 상품주문의 원 출고 줄은 하나다. 직배송의 재발송 줄은 A의 이행을 읽어야 알 수 있으므로 내부 함수가 다른 까닭과 합쳐 false로 답하고 B는 `not_cancelled`를 받는다. 따로 답하면 A의 주문이 파기된 때와 구별된다.
- **부분 취소는 없다.** 1단계의 부분 취소는 판매처가 상품주문을 나눠 준 경우만이고, 나뉜 상품주문은 전량 취소다(BR-020·BEH-CANCEL, R242). `cancel_confirmed_at`도 상품주문 전체가 취소된 때만 적힌다(§26.2). 출고가 확정된 뒤에 판매처가 상품주문을 나누면 새 상품주문에는 출고 줄이 없어 `not_deducted`이고 센 수량으로 맞춘다.

**확인 순서.** 한 transaction이다. **① 세션·대표·대상의 귀속(직배송은 연결 `활성`까지) → ② 같은 키의 재생 → ③ 잔액 행을 잠그고 같은 키의 접수를 다시 봄 → ④ 이미 되돌린 출고면 성공 → ⑤ 거부 코드 → ⑥ 저장.** 재생이 권한과 연결의 재검사보다 앞서지 않는 것은 다른 거래 명령과 같다(§19.25.1·§19.29.10).

- ①에서 연결이 끊겼으면 §19.25.1의 판정 그대로 `link_revoked` 또는 `link_revoked_after_effect`(둘 다 409)다. **이미 되돌린 뒤에 끊긴 경우도 같다.** 끊기기 전에 성공한 키와 지문이 모두 맞으면 뒤의 것, 아니면 앞의 것이다. 성공이나 재고를 주지 않는다. 받은 발주가 닫혔으므로 B는 재고 화면에서 보고 센 수량(`adjustOptionInventory`의 `target`)으로 맞춘다.
- ①에서 받은 발주 줄이 없거나 다른 연결의 줄이면 404로 가린다. 둘을 구별해 주지 않는다. 직접 출고에서 상품주문이 없거나 이미 파기됐거나 남의 것인 때도 404다.
- ②와 ④의 답은 같다. **성공이고, 지금 재고를 다시 읽어 준다.** 처음 눌렀을 때의 수량을 저장하거나 돌려주지 않는다. 같은 키의 다른 지문은 409 `IDEMPOTENCY_KEY_REUSED`다.
- ④는 `inventory_cause_results`에 같은 대상(`seller_id`·`cause_kind`·`cause_ref`)의 `cancel_restoration` 행이 있는지로 본다. 남은 수를 다시 세지 않는다. 다시 세면 0이라 거짓 거부가 된다. 멱등 키가 달라도, 그 뒤 A가 취소 확정을 바로잡았어도, 재고 관리를 껐어도, 원 `dispatch` 줄이 먼저 접혔어도 성공이다. 원장과 원인 결과는 바뀌지 않고 새 키의 접수만 성공으로 남긴다.
- ⑤에서 거부하면 아무것도 저장하지 않고 접수도 남기지 않는다. 취소가 확정된 뒤 같은 키로 다시 보내면 그때 상태로 새로 판정한다.
- ⑥은 잔액 UPDATE(§19.19), `cancel_restoration` 줄, 원인 결과, 재고 상태와 예외의 재판정, 접수다. 결과가 여전히 음수여도 받는다.

**거부 코드.** 둘 이상 맞으면 표의 위에 있는 것 하나만 준다.

| 순서 | 결과 코드 | 조건 |
| --- | --- | --- |
| 1 | `not_deducted` | 되돌릴 원 출고의 `dispatch` 줄이 자기 원장에 없다. 직배송을 맡긴 A, 재고 관리를 껐거나 확인하기 전의 출고, 출고 확정 전, 5년이 지나 접힌 줄, 재발송 출고만 있는 직접 출고 |
| 2 | `nothing_to_restore` | 원 출고 줄은 있지만 반품 복원으로 이미 다 돌아왔다 |
| 3 | `not_cancelled` | 취소 확정을 확인하지 못했다. 직배송은 `so_trade_internal_primary_cancelled`가 false인 모든 경우다 |
| 4 | `inventory_not_active` | 지금 재고 관리가 꺼졌거나 `미입력`·`재확인대기`다 |

1과 2는 자기 원장만 보면 정해지고 되돌릴 것이 없는 까닭이라 먼저 본다. 그래서 출고한 적이 없는 B(대체 공급처로 넘어간 줄의 원 공급처 등)는 이 명령으로 A의 취소 여부를 알아낼 수 없다. 4는 판매자가 재고를 확인하면 풀리므로 마지막이다. 취소되지 않은 주문을 두고 재고 관리를 켜라고 하지 않는다. 네 코드 모두 까닭 코드만 주고 수량이나 시각을 싣지 않는다.

**직배송에서 A의 값이 없거나 바뀐 때.**

| B가 누를 때 | B의 답 |
| --- | --- |
| A가 취소 확정을 NULL로 바로잡았음(누르기 전) | `not_cancelled`. 센 수량으로 맞춘다 |
| A의 주문이 파기됐고 B의 원 출고 줄은 남아 있음 | `not_cancelled`. 센 수량으로 맞춘다 |
| B의 원 출고 줄이 접혔음(A의 주문이 있든 없든) | `not_deducted`. 센 수량으로 맞춘다 |
| B가 이미 되돌린 뒤 A가 바로잡았거나 A의 주문이 파기됨 | 복원은 그대로 둔다. 다시 눌러도 ④의 성공이다. 다르면 센 수량으로 맞춘다 |
| 받은 발주 줄 자체가 없음 | 404. 다른 연결의 줄과 같은 답 |
| A의 탈퇴로 연결이 끊김 | ①의 409 |

- **앞의 두 경우를 B가 구별할 수 없게 한다.** 내부 함수는 까닭 없이 false만 돌려주고, 코드와 본문이 같으며, `can_confirm_not_shipped`도 둘 다 false다. 로그와 오류 본문에도 까닭을 적지 않는다. 발주서의 판은 원본이 파기되면 NULL이 되는 기존 규칙(§19.29.10)이 따로 있고, 이 명령은 그 값을 싣지 않는다.
- **A의 주문이 파기될 때 B에 남는 것**: 받은 발주 줄과 B의 원장 줄은 A의 주문·차수·줄에 FK가 없어(§19.26.10) A의 파기에 지워지지 않는다. A의 주문은 가림 기준 기한(출고 확정 + 30일, 클레임이 있으면 더 늦음)부터 5년이고(§9.1) B의 출고 줄은 적힌 때부터 5년이다. 그래서 A의 주문이 파기될 때는 보통 B의 출고 줄도 이미 기한이 지났다. 접기가 늦었거나 B의 출고 줄이 뒤늦게 적힌 때만 출고 줄이 남아 `not_cancelled`가 된다. 받은 발주 줄의 보존 기간은 미정이지만 그 줄을 가리키는 원장 줄보다 먼저 지우지 않으므로(§19.28.2), 줄이 없으면 되돌릴 출고도 없다.

**함께 올 때.** 직배송의 잠금은 공통 순서(§12.1)에서 **세션 `FOR SHARE` → 거래 연결 행 `FOR SHARE` → B의 재고 현재고 → 그 옵션의 재고 예외**다. A의 행과 공급 상품 연결 행은 잠그지 않는다.

- 누르기 ↔ 연결 끊기: 끊기는 연결 행을 `FOR UPDATE`로 잡으므로 연결 행에서 하나가 먼저 된다. 누르기가 먼저면 복원이 남고 그 뒤 끊긴다. 끊기가 먼저면 누르기는 기다렸다가 `회수됨`을 다시 읽고 `link_revoked`이며 원장은 그대로다.
- 누르기 ↔ 누르기: 잔액 행에서 한 줄로 선다. 뒤의 것은 ③에서 같은 키면 재생, 다른 키면 ④의 성공이다. 원장 줄은 하나다.
- 누르기 ↔ A의 바로잡기: 잔액을 잠근 뒤 A의 값을 한 번 읽는다. 그때 commit된 값으로 정하고, 바로 뒤에 A가 바로잡은 것은 "누른 뒤 바로잡음"과 같다. A의 상품주문을 잠그지 않으므로 B의 누르기가 A의 수집을 막지 않는다.
- 누르기 ↔ 재고 관리 끄기·반품 복원·접기: 모두 같은 잔액 행에서 먼저 된 쪽 뒤의 상태로 판정한다. 접는 함수가 접수를 지울 때도 잔액 행을 먼저 잠근다.

**A에게 가지 않는 것(BR-021).** B가 눌렀는지, 되돌린 수, 현재고는 A가 읽는 어떤 조회, 사건, 알림, 전파 기록에도 싣지 않는다.

- 이 명령은 A의 테넌트와 공유 사실 표(`trade_links`·`trade_product_links`)에 아무것도 쓰지 않는다. A의 사건, 예외, 접수, 열람 기록을 만들지 않고 A의 판도 올리지 않는다. 받은 발주 줄의 열과 판도 바꾸지 않는다.
- `can_confirm_not_shipped`는 B 세션의 `so_trade_inbound_lines`만 돌려준다. 읽을 때 위 ①·④·⑤를 계산하며, 지금 누르면 새로 되돌릴 수 있을 때만 true다. A에게 주는 발주 응답에는 이 칸을 두지 않는다. 잠그지 않고 계산한 값이므로 누를 때 다시 판정한다.
- **BR-021이 허용한 것은 따로다.** 복원으로 B의 공유 상태 코드(`shared_state_code`)가 바뀌면 다른 입고나 조정과 똑같이 B 소유 outbox를 거쳐 A에게 상태 코드, 표시 이름, 바뀐 시각이 가고 A의 거래처 품절 할 일이 닫힐 수 있다(§19.26.3, TRN-SUPPLY-22). outbox의 `cause_ledger_id`는 B 안에만 남고, 전파가 만드는 A의 사건과 알림에는 원인, 원장 줄, 받은 발주 줄, 수량을 옮기지 않는다. 상태 코드가 그대로면 A에게 가는 것이 없다.

원장 종류 이름은 API와 같게 `opening`·`receipt`·`dispatch`·`adjustment`·`cancel_restoration`·`return_restoration`·`reversal`이다. 원장 조회 함수 `so_inventory_ledger_page`의 반환 열: id, sale_option_id(=`optionId`), kind, delta(=`quantity`, 부호 있음), balance_after, source_kind(이월 줄은 `carried_balance`), source_ref(자기 테넌트 주문줄·수신 행·클레임의 ID, 상대 테넌트 ID 없음), recorded_at.

#### 19.25.4 열 고정 함수 반환 열 ↔ API DTO 원천 (R178 개정, API `ad456b4` 이름)

상대 내부 상품·옵션 키와 상대 차수·줄·클레임의 내부 ID는 반환하지 않는다. 연결 귀속 공개 참조 ID를 쓴다: `trade_link_batches.id`(새 uuid, PK는 그대로 `(seller_id,batch_id)`이고 이 열은 UNIQUE), `trade_link_claims`(신규(migration 예정): id, seller_id=A, trade_link_id, claim_id, trade_batch_id, trade_inbound_line_id(B 표 `trade_inbound_lines`를 가리키는 **불투명 참조, FK 없음** — B 파기를 막지 않고 파기 함수의 seller_id 동적 질의와도 맞음, §19.26.10), kind(`cancel`/`return`/`exchange`, CHECK), reply_due_at?, published_at, `(seller_id,claim_id)` UNIQUE), `trade_link_files`(§19.25.6). 발주와 클레임의 공개 참조 행에는 판을 저장하지 않고 원본의 `version`을 읽는다(§19.29.10). `trade_link_batches`는 만든 뒤 UPDATE를 금지하므로 판을 올릴 수도 없다. 파일(`trade_link_files`)만 자기 `revision bigint`를 둔다. 아래 "연결 귀속" 열은 매 호출 검사하는 귀속 근거이고, "가림" 열은 누가 볼 때 무엇을 가리는지다. A=발주자, B=공급자.

| DTO 필드 | 원천 열 | 연결 귀속 | 가림 |
| --- | --- | --- | --- |
| TradeConnection.id / state / acceptedAt / revokedAt / revision | `trade_links.id` / `state`(활성→`active`, 회수됨→`revoked`) / `activated_at` / `revoked_at` / `version` | 호출자가 그 연결의 한쪽 끝 | 없음(회수 뒤에도 자기 연결 행은 보임) |
| TradeConnection.otherSellerName / perspective | 반대편 `sellers.business_name`(NULL이면 NULL 그대로, `sellers.name`으로 대신하지 않음, §20.4) / 호출자 끝 `trade_link_ends.side` | 같음 | 상대 판매자의 내부 ID·연락처·다른 연결은 반환하지 않음 |
| TradeOrderSummary·TradeOrder.id / connectionId / publishedAt / revision | `trade_link_batches.id` / `trade_link_id` / `posted_at` / A의 `purchase_orders.version`(원본이 파기되면 NULL) | `trade_link_batches.trade_link_id` = 경로 연결, B에게는 연결 `활성`일 때만 | B: A 내부 차수 ID·판매처·판매 금액·원가·다른 거래처 줄 |
| TradeOrderSummary·TradeOrder.state | `purchase_orders.state` 중 공개 값만(`전달됨`/`확인완료`/`취소됨`, 무응답은 `전달됨`으로) | 같음 | 다른 내부 상태 값 |
| TradeOrderLine.id / productName / optionName / quantity | `trade_inbound_lines.id`(A·B 같은 공개 ID) / 공급 품목·옵션 이름 snapshot / `quantity` | 수신 행의 `trade_link_id`·`origin_batch_id` 귀속 | A의 판매처 상품명·옵션 원문 |
| TradeOrderDetailLine.revision | `trade_inbound_lines.origin_line_id` → `po_lines.fulfillment_id` → `fulfillment_runs.version`. NULL 규칙은 §19.29.10 | 위와 같음 | B: 끝난 줄의 새 공급처 상태와 판 |
| 받은 발주 줄의 "나가지 않았어요"를 누를 수 있는지(DTO 이름은 T277-153) | `so_trade_inbound_lines.can_confirm_not_shipped`(읽을 때 계산, §19.25.3) | 위와 같음 | **B에게만.** A의 응답에는 칸을 두지 않음 |
| TradeOrder.recipient (`available`) | **상세 전용** `so_trade_recipient`: 이름·전화·주소·우편번호·배송 메모 | 연결 `활성` + 귀속 차수의 줄, 열람 기록 동시 확정 | B: 구매자·회수 주소. 목록(TradeOrderSummary)에는 열 자체가 없음 |
| TradeOrder.recipient (`redacted`) | 원본 `order_recipients.privacy_state`가 가림 | 같음 | 가림 뒤 값은 어떤 쪽에도 원문 없음 |
| TradeClaim.id / connectionId / orderId / orderLineId / kind / replyState / replyDueAt / revision | `trade_link_claims.id` / `trade_link_id` / `trade_batch_id` / `trade_inbound_line_id` / `kind`(교환 포함 세 값) / 저장하지 않고 A의 `claims.cancel_state`·`return_state`에서 계산(§19.29.10) / `reply_due_at` / A의 `claims.version`(회신할 수 없으면 NULL) | 클레임이 귀속 차수의 줄에 속함, B에게는 연결 `활성`일 때만 | B: 환불 금액·판매처 원 상태·A 내부 사유 |
| TradeFile.id / connectionId / state / name / revision | `trade_link_files.id` / `trade_link_id` / `state` / 표시 이름 / `revision` | 목적·방향 표(§19.25.6) | 허용 방향 밖 파일, 가림 뒤 PII 파일. A에게는 회신에 붙지 않은 검수 사진 |
| TradeReceipt.id / connectionId / acceptedAt | 호출자 `trade_command_receipts.id` / `trade_link_id` / `received_at` | receipt의 `trade_link_id` = 경로 연결 | 다른 연결 receipt |
| SupplyProductLink.id / connectionId / proposerSide / state / unlinkedAt / revision | `trade_product_links.id` / `trade_link_id` / `proposed_by_side` / `state`(제안됨→`proposed`, 연결됨→`active`, 재확인필요→`reconfirmation_required`, 해제됨→`unlinked`) / `released_at` / `version` | 공급 상품 연결의 `trade_link_id` = 경로 연결 | 없음 |
| SupplyProductLink.ownOptionId | 호출자 끝 행의 자기 `sale_option_id`(B면 supply end, A면 buy end). 자기 끝이 아직 없으면 null | 호출자 끝 | 자기 옵션만이므로 가림 없음 |
| SupplyProductLink.quantityMultiplier | 구매 측 끝 `trade_product_link_buy_ends.quantity_multiplier`(정수 ≥1, 기본 1). 구매 측 끝이 없으면 null(공급 측 단독 제안) | 같은 공급 상품 연결 | 없음(B 단위 환산 근거는 양측 공개) |
| SupplyProductLink.otherOptionReference | 반대편 끝 행의 id(`trade_product_link_supply_ends.id` 또는 `..._buy_ends.id`). 반대편 끝이 없으면 null | 같은 공급 상품 연결 | 상대 `sale_option_id`·상품 ID는 반환하지 않음 |
| SupplyProductLink.supplyProductName / supplyOptionName | B 공급 옵션의 현재 상품·옵션 이름(supply end가 있을 때) | 같음 | B의 원가·수량·다른 거래처 |
| SupplyProductLink.availability / availabilityChangedAt | 둘 다 읽는 시점 계산(권고 반영): 4종 값은 B 원천과 연결 상태로 계산(§19.7), 시각은 `greatest(B inventory_balances.shared_state_changed_at, 공급 상품 연결 상태 변경 시각)`. `last_shared_state_at`은 전파 중복 판정 전용이며 응답 원천이 아니다(§19.26.3) | `active`·`reconfirmation_required`에서만(후자는 `unknown`), `proposed`·`unlinked`는 null | A에게 수량·안전재고 비노출 |
| OptionInventory.managementState | `tracking_enabled`·`balance_state`: 끔→`disabled`, 켬+미입력→`uninitialized`, 켬+확인됨→`active`, 켬+재확인대기→`reconfirmation_required` | 자기 옵션만 | 해당 없음 |
| OptionInventory.stockStatus | `stock_level`: 정상→`normal`, 안전재고부족→`low_stock`, 품절→`out_of_stock`, NULL→`unknown`. `불일치`는 API에 값이 없다. 값이 생기기 전에는 `out_of_stock`으로 내고 음수 `quantity`가 불일치를 뜻한다(API에서 맞출 것, §19.28.9) | 자기 옵션만 | 해당 없음 |
| OptionInventory.quantity / revision | 켬+확인됨일 때만 `on_hand`(음수 그대로), 그 밖에는 NULL / `inventory_balances.version` | 자기 옵션만 | 해당 없음 |
| OptionInventory.previousQuantity | 켬+`재확인대기`일 때만 `on_hand`. 끄기 전의 잔액이고 음수일 수 있다. 끔·미입력·확인됨에서는 주지 않는다. 열을 더하지 않고 읽을 때 고른다 | 자기 옵션만 | 거래처에 가는 조회(`so_trade_supplied_products` 등)에는 싣지 않음(BR-021) |
| InventoryLedgerEntry.kind / quantity | `inventory_ledger.kind`(같은 7개 이름) / `delta` | 자기 옵션만 | 상대 테넌트 ID 없음 |

#### 19.25.5 일괄 송장 가져오기

| 신규(migration 예정) | 열·제약 |
| --- | --- |
| `trade_tracking_imports` | id, seller_id(=B), trade_link_id, trade_link_file_id, state(`검토중`/`반영중`/`종료`), revision, created_receipt_id, created_at. 연결·파일 귀속 FK |
| `trade_tracking_import_rows` | id, seller_id, import_id, source_row int≥1, trade_batch_id?, trade_inbound_line_id?, carrier_code?, tracking_number_raw?, result(`pending`/`succeeded`/`failed`), error_code?, revision, applied_shipment_ref?, applied_receipt_id?, applied_at?. `(seller_id,import_id,source_row)` UNIQUE. `succeeded` ⇔ applied 열 NOT NULL |

흐름: `uploadTradeFile`(바이트 저장·검사 완료 → `trade_link_files` 귀속) → `createTradeTrackingImport`(행 파싱, 모든 행 `pending` 또는 파싱 실패 `failed`) → `getTradeTrackingImport`·`correctTradeTrackingRow`(성공하지 않은 행만, 행 `revision` CAS, 고치면 `pending`) → `commitTradeTrackingImport`. 반영은 **행마다 한 transaction**이다: 연결 `FOR SHARE` 잠금, 행 `pending`·판 재검사, `so_trade_submit_tracking`과 같은 내부 효과(송장 새 판·예약·A 상태), 행 `succeeded`·applied 참조·행 판 증가를 함께 커밋한다. 검증 실패 행은 `failed`와 `error_code`만 남기고 효과 0이다. 전체 파일 일괄 성공을 요구하지 않는다. commit을 다시 부르면 `succeeded` 행은 건너뛰고 `pending` 행만 처리한다. 송장 업무 키(DB-TX-05)와 `tracking_reservations`가 같은 줄의 이중 적용을 한 번 더 막는다. commit 요청 자체의 receipt는 결과로 가져오기 ID를 가리키며 재생은 현재 행 상태를 돌려준다.

#### 19.25.6 파일 귀속·콘텐츠 열람

| 신규(migration 예정) | 열·제약 |
| --- | --- |
| `trade_link_files` | id, trade_link_id, owner_seller_id, owner_file_asset_id, purpose(`order_file`/`tracking_import`/`claim_attachment`), trade_batch_id?, trade_link_claim_id?, uploaded_by_seller_id?(FK 없음), unused_delete_due_at?, state(`attached`/`withdrawn`), revision, attached_at. 공유 사실 표(함수로만). 뒤의 두 새 열과 `trade_link_claim_id`는 `claim_attachment`에서만 채운다(CHECK, §19.29.3). 바이트 저장·검사(`file_assets.inspection_state`)가 끝난 파일만 귀속 행을 만든다. `claim_attachment`만 예외로 A의 파일 행과 귀속 행을 한 transaction에 만들고, 회신에 붙일 때 검사가 끝났는지 본다 |

허용 목적·방향(고정):

| purpose | 올리는 쪽 | 볼 수 있는 쪽 | 조건 |
| --- | --- | --- | --- |
| `order_file` | A(시스템 생성 발주 파일) | A, B | B는 활성 연결에 귀속된 차수의 파일만. 열람 기록 |
| `tracking_import` | B | B(업로드 소유자)만 | A에게 보이지 않음 |
| `claim_attachment` | B(검수 회신의 사진). **주인은 A**(`owner_seller_id`=A) | A, B | 활성 연결, 귀속 클레임, 클레임이 검수 결과를 받는 상태인지(`검수대기`, 또는 판매처의 처리가 끝나기 전의 `판매처처리대기`) 확인한 뒤에만 만든다(§19.29.3). A는 회신에 붙은 것만, B는 연결이 활성인 동안 자기가 올린 것만 본다. 붙지 않으면 §19.29.3의 기한 뒤 지운다 |

`getTradeFileContent`는 `so_trade_file_open`이 한 transaction에서 현재 연결 `활성`·파일 귀속·목적/방향·가림(수취인 가림 뒤 PII 파일은 거부)·만료를 재검사하고(검수 사진을 A가 여는 조건은 §19.29.3), 짧은 제공 허가와 `trade_access_logs`(`file_download`, 상대 파일일 때) 행을 확정한 뒤 반환한다. 바이트 전송은 commit 뒤 시작한다. 열람 기록은 "제공을 허가했다"는 사실이며 전송 완료·수신자 읽음을 뜻하지 않는다. 제공 허가는 신규(migration 예정) `trade_file_permits`(id, trade_link_file_id, trade_link_id, viewer_seller_id, state, issued_at, expires_at, transfer_started_at?, revoked_at?, expired_at?)에 둔다. R182에서 허가에 상태를 둔다(R179의 `revoked_at`만 보는 재확인 문장을 대체):

| state | 뜻 | 들어오는 전이 |
| --- | --- | --- |
| `issued` | 미사용 허가 | `so_trade_file_open`이 열람 기록과 같은 transaction에서 생성 |
| `transfer_started` | 전송 시작 인가를 딱 한 번 소모함 | `issued` → `transfer_started`(아래 시작 인가) |
| `revoked` | 연결 회수로 무효 | `issued` → `revoked`(연결 회수 transaction) |
| `expired` | 만료로 무효 | `issued` → `expired`(시작 인가 시 `expires_at` 경과 확인 또는 정리) |

- `transfer_started`·`revoked`·`expired`는 종결 상태이며 다시 `issued`로 돌아가지 않는다. 상태와 시각 열의 일치는 CHECK로 묶는다.
- 전송 시작 인가: 바이트 제공 단계가 전송을 시작하기 직전에 한 transaction에서 공통 잠금 순서(§12.1)대로 연결 행을 `FOR SHARE`로 잠근 뒤 허가 행을 `FOR UPDATE`로 잠그고, 연결 `활성`·허가 `issued`·`expires_at > DB 현재 시각`과 원본의 가림(수취인 가림 뒤 PII 파일이면 거부)·귀속 행 `trade_link_files.state='attached'`(`withdrawn`이면 거부)를 같은 transaction에서 재확인한 다음 `issued` → `transfer_started` 원자 전이(`UPDATE … WHERE state='issued'`, 1행일 때만 인가)로 소모한다. 0행이면 인가를 내지 않는다. 같은 허가로 두 번째 전송은 시작할 수 없다.
- 연결 회수: 회수 transaction도 같은 순서로 연결 행을 `FOR UPDATE`로 먼저 잡고, 그 연결의 `issued` 허가를 모두 `revoked`로 바꾼다. 그래서 회수가 먼저 커밋되면 시작 인가는 `활성`이 아니거나 허가가 `revoked`라 인가를 내지 않는다. 시작 인가가 먼저 커밋되면 그 허가는 이미 `transfer_started`이고, 회수 뒤 남는 것은 그 전송 한 건뿐이다.
- 이미 인가된 전송(`transfer_started`)과 확인된 전송 완료·수신자 읽음은 다른 사실이다. 이 계약은 전송 완료·읽음을 저장하지 않으며 열람 기록·허가 상태로 추정하지 않는다.
- 허가 수명 값은 기존대로 **미정(제안 60초, 서비스 기획 총괄 확인 필요)**이다.

#### 19.25.7 공급 상품 연결의 제안·승인 저장

§19.7의 두 끝 표를 그대로 쓰되 각 판매자는 **자기 옵션만** 지정한다. 제안하는 쪽은 `trade_product_links`(`제안됨`, `proposed_by_side`)와 자기 끝 행 하나만 만든다(B 제안이면 supply end, A 제안이면 buy end). 승인하는 쪽은 그 연결에 귀속된 제안 ID를 참조해 자기 끝 행을 채우고 승인 시각을 남긴다. 두 끝이 모두 있고 두 승인 시각이 있을 때만 `연결됨`이다. API 대응: `proposeTradeSupplyProduct` → `제안됨`, `approveTradeSupplyProduct` → `연결됨`, `reconfirmTradeSupplyProduct` → `재확인필요`에서 `연결됨`, `unlinkTradeSupplyProduct` → `해제됨`. 상대 옵션의 내부 ID를 제안 입력으로 받지 않는다. 승인 시각을 채우는 때, 거절·거두기, 공급가 제안, 배수 변경은 §19.28.5다.

#### 19.25.8 재고 관리 켬(`activateOptionInventory`)

켜는 것과 수량을 확인하는 것은 다른 method다. 받을 수 있는지는 잔액 행을 잠근 뒤의 `tracking_enabled`와 `balance_state`로 정한다. "예전 잔액 있음"은 원장 줄이 있는 옵션이고 `on_hand`가 NULL이 아닌 것과 같다(§19.17). 5년 접기 뒤에도 이월 줄이 남아 바뀌지 않는다.

| method | 끔, 예전 잔액 없음(행이 없는 옵션도 같음) | 끔, 예전 잔액 있음 | 켬 + `미입력` | 켬 + `재확인대기` | 켬 + `확인됨` |
| --- | --- | --- | --- | --- | --- |
| `initial` | **받음**(TRN-STOCK-01) | `resume_required` | `already_tracking` | `already_tracking` | `already_tracking` |
| `resume` | `no_previous_balance` | **받음**(TRN-STOCK-02) | `already_tracking` | `already_tracking` | `already_tracking` |
| `retain` | `no_previous_balance` | `resume_required` | `no_previous_balance` | 예전 잔액 ≥0이면 **받음**(TRN-STOCK-06~08), 음수면 `count_required` | `already_tracking` |
| `count`(quantity ≥0) | **받음**(TRN-STOCK-01 다음 03~05) | `resume_required` | **받음**(TRN-STOCK-03~05) | **받음**(TRN-STOCK-06~08) | `already_tracking` |

| method | 받았을 때의 저장 |
| --- | --- |
| `initial` | `tracking_enabled=true`, `balance_state='미입력'`. 원장 줄 없음. 기초 재고는 이후 `count` 또는 `adjustOptionInventory`의 `target`(≥0)으로 넣어 `opening` 줄 1건을 남기며 `확인됨`. 미입력 상태의 `delta` 조정은 거부 |
| `resume` | `tracking_enabled=true`로만 바꾸고 `재확인대기`에 머문다. `on_hand`, `stock_level`(NULL), 원장 줄은 그대로다. 다른 전이처럼 `version`을 올리고 `state_events` 한 줄을 남긴다(§19.28.6) |
| `retain` | 원장 줄 없이 `확인됨`, 안전재고 판정 |
| `count` | `미입력`이면 `opening` 줄, `재확인대기`면 차이를 `adjustment`(source `tracking_resume`) 줄로(차이 0이면 줄 없음). `확인됨`, 안전재고 판정 |

| 결과 코드 | 뜻 | 다음에 할 것 |
| --- | --- | --- |
| `resume_required` | 꺼져 있고 예전 잔액이 있다 | `resume` |
| `no_previous_balance` | 이어 쓸 예전 잔액이 없다 | 꺼져 있으면 `initial`이나 `count`, 켜져 있으면 `count` |
| `already_tracking` | 이미 켜져 있어 이 method가 할 일이 없다 | 지금 재고를 다시 읽음. `확인됨`에서 수량을 고치는 것은 `adjustOptionInventory` |
| `count_required` | 예전 잔액이 음수라 그대로 유지할 수 없다(BR-020) | `count` |

- **꺼진 채로 `retain`과 `count`를 받지 않는 까닭.** 예전 잔액이 있는 옵션이 `재고관리끔`에서 가는 길은 `재고확인필요`뿐이다(TRN-STOCK-02, SCN-STOCK-04). 예전 잔액이 없는 옵션의 `count`는 확인할 잔액이 없어 처음 켜면서 수량을 넣는 것으로 받는다(§19.28.6).
- **예전 잔액이 음수여도 `resume`은 받는다.** 켠 뒤의 규칙은 그대로다. `retain`은 `count_required`로 거부하고 `count`만 받는다. `count`는 센 수량과 음수 잔액의 차이를 한 줄로 남긴다(-2에서 5를 세면 +7).
- **순서**: 권한 → 같은 키의 재생 → 잔액 행 잠금 → 기대 판(§19.25.2) → 위 표 → 저장. 다른 화면에서 이미 켰으면 판이 올라 있으므로 보통 `version_conflict`이고, `already_tracking`은 지금 판을 보낸 때만 나온다.
- **같은 키의 재생**은 다른 재고 명령과 같다(§19.28.3). 같은 키·같은 지문이면 저장하지 않고 지금 재고를 다시 읽어 준다. 그 사이 다시 껐어도 켜지 않고 꺼진 지금 값을 준다. method나 quantity가 다르면 409 `IDEMPOTENCY_KEY_REUSED`다. 거부는 값·판·원장·사건·접수를 남기지 않는다.
- `resume` 뒤 `retain`이나 `count` 전에는 차감·판정·알림을 하지 않고 공유 상태는 `unknown`이다. 이때 확정된 출고는 원인 결과 `no_effect`만 남기며(§19.19), 확인한 뒤에도 소급해 빼지 않는다. 확인하지 않고 다시 끄면 TRN-STOCK-23이고 예전 잔액은 그대로다.
- 답은 `OptionInventory`이고 `resume` 뒤에는 `previousQuantity`에 예전 잔액을 준다(§19.25.4).

#### 19.25.9 반품 복원 확인(`confirmInventoryReturnRestoration`)

입력은 API `InventoryReturnInput`(`claimId`·`claimLineId`·`shipmentId`·`returnCollectionEventId`·`goodQuantity`, R181)이며 서버 저장 근거로 검사한다: 클레임이 같은 판매자·같은 옵션의 반품이고 출고 주체 쪽 회수 완료가 기록됨(자기 주문은 `order_items.return_confirmed_at`, B2B는 연결 귀속 클레임의 회수 완료 사실), `shipmentId`가 원 `dispatch` 원장 행을 만든 출고(같은 주문줄·수신 행)에 속함, `goodQuantity`가 0 이상이고 그 출고의 누적 복원 합과 더해 원 출고 수량을 넘지 않음. **R179 개정: 클라이언트 `eventId`를 멱등 키로 쓰지 않는다.** 멱등 키는 서버가 저장한 회수 완료 사건의 id(사건 종류 이름은 기획 미정)이며, 함수가 클레임 줄에서 그 사건을 직접 찾아 `inventory_cause_results.source_event_key`로 쓴다. API `returnCollectionEventId`는 그 서버 사건을 가리키는 참조일 뿐이고, 서버가 `claimLineId`의 클레임 줄에서 찾은 회수 완료 사건·원 출고와 요청의 `returnCollectionEventId`·`shipmentId`가 다르면 거부한다. 멱등 권위는 저장 사건 id뿐이다. 클레임 줄당 반품 복원 확정은 한 번이다(§19.26.4의 UNIQUE). B2B 쪽 회수 완료의 기록 원천은 기획 미정이며 그 전에는 B2B 반품 복원 명령을 거부한다(§19.25.12).

#### 19.25.10 함수 ↔ API 대응 (시그니처 승인 전, R178에서 API `ad456b4` 이름으로 갱신)

| DB 함수(제안) | API operation | 응답 DTO |
| --- | --- | --- |
| `so_trade_invite_issue` | createTradeInvitation | 201 TradeInvitationIssued(invitationId, expiresAt, token, confirmationCode; 같은 발급 재생은 두 비밀 필드 null) |
| `so_trade_invite_check` | 아직 없음(코드 확인, token과 confirmationCode) | 맞으면 초대한 사업자명, 틀리면 이름 없이 남은 횟수 |
| `so_trade_invite_accept` | acceptTradeInvitation(token, confirmationCode) | 200 TradeConnection |
| `so_trade_invite_decline` | rejectTradeInvitation(token, confirmationCode) | 거절됨 |
| `so_trade_invite_revoke` / `so_trade_link_revoke` | revokeTradeInvitation / revokeTradeConnection | 204(같은 회수의 재생도 204) |
| `so_trade_link_overview` | listTradeConnections · getTradeConnection | TradeConnectionPage / TradeConnection |
| `so_trade_inbound_batches` / `so_trade_inbound_lines` + `so_trade_recipient` | listTradeOrders / getTradeOrder | TradeOrderPage(items=TradeOrderSummary, 수취인 열 없음) / TradeOrder(recipient는 `so_trade_recipient`가 채우는 `available`·`redacted`, 열람 기록 동시 확정) |
| `so_trade_claims` | listTradeClaims · getTradeClaim | TradeClaimPage / TradeClaim |
| `so_trade_file` / `so_trade_file_open` | getTradeFile / getTradeFileContent | TradeFile / 바이트 |
| `so_trade_file_attach` | uploadTradeFile | TradeFile |
| `so_trade_confirm_batch` / `so_trade_submit_tracking` / `so_trade_reply_claim` | confirmTradeOrder / submitTradeTracking / replyTradeClaim | TradeReceipt / TradeReceipt / TradeReplyReceipt |
| `so_trade_reply_line` | reportTradeOrderUnavailable(`out_of_stock`). `can_ship`의 operation은 아직 없음. DB가 받는 값은 발주 줄, 종류, 사유 종류와 글, 기대 줄 판이고 API의 `reason`에는 사유 종류가 아직 없다(T277-167) | TradeLineReplyReceipt |
| `so_trade_import_create` / `so_trade_import_get` / `so_trade_import_correct_row` / `so_trade_import_commit` | createTradeTrackingImport / getTradeTrackingImport / correctTradeTrackingRow / commitTradeTrackingImport | TradeTrackingImport |
| `so_trade_receipt_get` | getTradeReceipt | TradeReceipt |
| `so_trade_supplied_products` | listTradeSupplyProducts | TradeSupplyProductPage(items=SupplyProductLink) |
| `so_trade_supply_propose` / `_approve` / `_reconfirm` / `_unlink` | proposeTradeSupplyProduct / approveTradeSupplyProduct / reconfirmTradeSupplyProduct / unlinkTradeSupplyProduct | SupplyProductLink |
| `so_inventory_get` / `so_inventory_ledger_page` | getOptionInventory / listOptionInventoryLedger | OptionInventory / InventoryLedgerPage |
| `so_inventory_update_settings` / `_activate` / `_deactivate` / `_record_receipt` / `_adjust` / `_confirm_return` | updateInventorySettings / activateOptionInventory / deactivateOptionInventory / recordInventoryReceipt / adjustOptionInventory / confirmInventoryReturnRestoration(본문 `InventoryReturnInput`: claimId·claimLineId·shipmentId·returnCollectionEventId·goodQuantity) | OptionInventory |
| `so_inventory_record_replenishment` / `_correct_replenishment` / `_close_replenishment` / `so_inventory_replenishments` (T277-143) | 아직 없음(보충 발주 적기·고치기·닫기·목록) | §19.28.3 |
| `so_inventory_confirm_not_shipped` (T277-143) | 아직 없음(직접 출고의 "나가지 않았어요") | OptionInventory. 결과 코드는 §19.25.3 |
| `so_trade_confirm_not_shipped` (T277-216) | 아직 없음(직배송의 "나가지 않았어요", B) | B 자기 옵션의 OptionInventory. 결과 코드는 §19.25.3 |
| `so_trade_supply_decline` / `_withdraw` / `_propose_price` / `_decide_price` / `_set_multiplier` (T277-143) | 아직 없음(거절·거두기·공급가 제안과 답·배수 변경) | §19.28.5 |

회수 뒤 결과 코드 대응(R181, API `908a5be`): `link_revoked` → HTTP 409 `TRADE_CONNECTION_REVOKED`(retryable false). `link_revoked_after_effect`(§19.25.1 R182) → HTTP 409 `TRADE_CONNECTION_REVOKED_AFTER_EFFECT`(retryable false), 1:1 대응(R183 확정). 타 테넌트·알 수 없는 연결·다른 연결 → 기존 404 가림. 자기 연결(현재 인증·자기 권한으로 귀속 확인)의 키·지문 불일치 → 404가 아니라 `link_revoked`(409 `TRADE_CONNECTION_REVOKED`)(R184 조건 2). 회수 명령 자체의 같은 재생 → 204.

공급자 쪽 취소 요청 함수는 두지 않는다. B의 품절과 출고 불가는 줄 회신 `out_of_stock`이고 TRN-ORD-16·17로 저장한다(§19.29.1). 초대의 유효 기한·확인 코드 길이·틀린 횟수는 BR-024로 정해졌다. `TradeClaimReply`는 `중지함`/`이미출고`와 송장, `정상`/`이상`을 담는다. 지금 API에 남아 있는 `exchange_unavailable` 갈래는 받지 않는다(교환 재고 부족은 재발송 줄의 `out_of_stock` 한 번, §19.29.1). API를 고치는 일은 T277-167이다.

#### 19.25.11 인증 문맥·멤버십 회수·작업 판매자 전환과 거래 쓰기 직렬화 (R178)

DB에 판매자 멤버십 전용 표는 없다. 1단계 소속 근거는 `sellers.owner_user_id`(UNIQUE, 대표 단일, §3.1)이고 기기별 세션은 `seller_sessions`(owner 종류, `seller_id`, 회수/교체 시각, §13.3)다. 이 계약은 새 멤버십 모델을 만들지 않고 이 두 행을 잠금 근거로 쓴다.

- 모든 거래 쓰기 함수는 같은 transaction의 첫 잠금으로 호출자 `seller_sessions` 행을 `FOR SHARE`로 읽고 그 `sellers` 행을 읽는다. 세션이 유효(미회수·미교체·미만료, fresh DB 시각)이고 호출 사용자가 그 판매자의 대표인지 `so_is_seller_representative(user, seller)`(§19.26.8)로 확인한다. 함수가 `owner_user_id`를 직접 비교하지 않는다. 예외: 초대의 코드 확인과 코드 틀림은 가입 전 사용자도 할 수 있으므로 로그인한 사용자만 확인한다. 이 사람이 어떤 세션으로 부르는지는 API가 정한다. 수락과 거절의 효과에는 대표 세션이 필요하다(§19.29.6).
- R179 정정: 현행 세션 회수 `so_logout_owner_session`(schema.sql:1820)은 `so_assert_auth_access` 뒤 `seller_sessions` 한 행을 `UPDATE`할 뿐이며 `sellers`를 `FOR UPDATE`로 잡지 않는다. 직렬화 근거는 그 `UPDATE`가 잡는 세션 행 잠금이다: 거래 쓰기가 세션 행을 `FOR SHARE`로 쥐고 있으면 회수 `UPDATE`는 그 커밋을 기다리고, 회수가 먼저 커밋되면 뒤의 거래 쓰기는 `revoked_at`이 채워진 행을 읽고 거부된다. 계정 종료(§13.5)는 그 절이 정한 잠금 그대로다. 대표 자격을 바꾸는 함수는 현재 schema에 없으며 이 계약도 만들지 않는다.
- 기존 인증 잠금 순서(§13.3·BE 순서 user→현재 연결→세션/제한 문맥→fence)를 그대로 쓰고 새 순서를 만들지 않는다. 회수 transaction은 거래 연결·업무 행을 잠그지 않으므로, 인증 문맥을 첫 잠금으로 두는 §12.1 공통 순서와 교착 고리를 만들지 않는다.
- R179 확정(질문 2): 1단계는 판매자당 대표 1명이다. 다중 소속과 작업 판매자 전환은 다음 차수(FR-013)로 미루며 이 판에 저장 모델을 두지 않는다. API PR #119 `58afbf4`도 작업 판매자 전환을 걷어냈다.

#### 19.25.12 기획 미정 경계와 계약 연결 (R178)

| 미정(서비스 기획 총괄) | 계약상 동작 |
| --- | --- |
| (R214·R242·BR-020으로 확정, 미정 아님) 취소의 "미출고 확정"에 해당하는 사건 | 출고 확정 뒤 취소된 주문에서 실제로 내보내는 쪽이 "나가지 않았어요"를 누른 사건이다. 거래 연결 직배송 줄은 B가 누르고 A에게는 이 동작이 없다(R242). 저장과 멱등 키는 §19.25.3이다 |
| B2B 반품의 "출고 주체 회수 완료"를 기록하는 명령·사실 | `confirmInventoryReturnRestoration`은 저장된 회수 완료 사실(사건 종류 이름 **미정**)이 있을 때만 받고, 그 위에 누적 복원 상한을 건다. 원천이 정해지기 전 B2B 반품 복원 명령은 거부된다. 자기 주문은 `order_items.return_confirmed_at`을 근거로 쓴다 |
| (T277-161에서 정리) 거래 상대의 회신과 초대에서 남은 물음 | §19.29.8의 기본값과 미정 표. 도착 회신을 위 B2B 반품 복원의 회수 완료 사실로 쓸지는 정하지 않았다 |
| (R214·BR-020으로 확정, 미정 아님) 미입고 진행 발주 수량의 원천 | 판매자가 적은 보충 발주 기록이다(§19.28.3). 열린 기록이 없으면 `InventoryRecommendation.pendingInbound`는 0이고, 기록을 읽지 못했을 때만 추천 전체를 null로 둔다 |
| (R179에서 원문 확정, 미정 아님) 직배송 주문 줄의 A 재고 차감 여부 | 거래 연결 직배송 줄은 B만 차감하고 A는 차감하지 않는다. 취소·반품 복원도 B 원장에서만 한다. 원문: [SERVICE_SPEC.md BR-020](../SERVICE_SPEC.md#BR-020) R180 보강(main `45a3d80`, 정책 표 BR-020 줄). 저장 규칙은 §19.26.5 |
| (R179에서 원문 확정, 미정 아님) 공급 상품 연결의 수량 배수 | 단일 옵션 사이 정수 k≥1(기본 1), B 단위 저장, 게시 때 1회 환산 snapshot, 비소급. 원문: [SERVICE_SPEC.md BR-021](../SERVICE_SPEC.md#BR-021) R180 보강(main `45a3d80`, 정책 표 BR-021 줄). 저장 규칙은 §19.26.5 |
| 입고형 발주(사입) 차수의 저장 원천 | A 입고 행의 원인 사건과 멱등 키는 §19.26.5로 정했다. 보충 발주 기록은 판매자가 손으로 적는 수량과 날짜이고 거래 연결 발주를 가리키지 않으므로, 연결 상대에게 올리는 입고형 차수의 원천이 되지 못한다. 그 차수가 정해지기 전에는 A 입고 확인 명령을 열지 않고 A는 일반 입고로 적는다 |
| (R214·BR-021로 확정, 미정 아님) 공급 상품 연결 수량 배수를 누가 입력·변경하는가 | 구매 측 A가 적고 바꾸며 B의 승인은 받지 않는다. 저장은 §19.28.5다 |
| (BR-020으로 정해짐) 재확인 전 상태 | `managementState`가 `uninitialized`·`reconfirmation_required`이면 차감·판정·알림·추천·공유 상태가 닫힌다(공유는 `unknown`). 이것은 미정이 아니라 BR-020·BR-021 원문이다 |

### 19.26 등급 2 반려 반영 (R179, 기준판 main `45a3d80`)

> 변경 이력: 2026-12-21 · 데이터베이스 설계 · 등급 2 반려 반영(R179). 기준판은 main `45a3d80`(기획 PR #120, BR-020·BR-021 R180 보강)이다. 이 절이 §19.3~19.25의 같은 주제 문장과 다르면 이 절이 우선한다. 2026-12-21 R182 반영(풀스택 R182, API PR #119 `908a5be` ↔ DB `2b6a9a9` 대조): §19.25.1의 회수 뒤 재시도 진단 두 갈래와 §19.25.6의 파일 제공 허가 상태를 고쳤고, 그 두 주제는 §19.26.7 3·4번보다 §19.25.1·§19.25.6이 우선한다. 2026-12-21 등급 2 조건 A·B·C 반영(개발 총괄 R179 재검수 조건부 승인): A는 §19.26.1 파기 행·§19.26.10·§19.14, B는 §19.26.2·§19.26.1 보관 트리거 증거, C는 §19.7 전이 표·§19.26.3이고 권고 둘은 §19.25.4·§19.26.3과 PR 본문이다. 2026-12-21 조건 B 마무리와 정리 5건(`so_trade_internal_lock_roots` 시그니처, `trade_link_claims` 불투명 참조, 파기 때 `withdrawn`, 구성 전용 판, 옛 `link_revoked` 문장, 전송 시작 인가 때 가림·`withdrawn` 재확인). 2026-12-21 R183 대응 확정(개발 총괄 R183 승인): §19.25.1 판별 순서(404 가림 → 409 `TRADE_CONNECTION_REVOKED` → 409 `TRADE_CONNECTION_REVOKED_AFTER_EFFECT`)와 §19.25.10 1:1 대응, 응답에 접수 ID·시각·본문을 싣지 않음. 풀스택 R181 답(API 대응 이름·반품 입력·배수 null)도 §19.7·§19.25.4·§19.25.9·§19.25.10·§19.25.12·§19.26.4·§19.26.5에 반영했다. 이름·시그니처는 아직 **승인 전 제안**이고 schema.sql·migration은 이 판에서 바꾸지 않는다. 2026-12-21 R184 조건 2: 회수 판별 표 정정(개발 총괄 R184): §19.25.1 1·2행과 판별 순서 문장, §19.25.10 대응 문단, §19.26.7 4번, §19.26.9 남은 차이 (1)에서 404 가림을 타 테넌트·알 수 없는 연결·다른 연결로 좁히고 자기 연결의 키·지문 불일치를 `link_revoked`(409)로 옮겼다. `link_revoked_after_effect` 조건과 회수 명령 재생 204는 그대로다.

#### 19.26.1 기존 트리거·함수와의 충돌과 전수 대조 (차단 1)

연결 경로는 B 세션(`so_seller_id()`=B)에서 A 테넌트의 `purchase_orders`·`claims`·`fulfillment_runs`·`shipments`·`tracking_reservations`·`state_events`·`exceptions`·`delivery_attempts`·`file_assets`·`asset_order_items`를 쓴다. 쓰기 주체는 §19.26.2의 내부 함수이고, 소유자 `sellerorder_owner`에는 `migration_owner` 정책(USING true)이 있어 RLS는 막지 않는다. 막는 것은 아래 함수·트리거다.

**`delivered_at`: (b) 기존 `delivery_attempts`에 게시 행을 쓴다.** `so_batch_facts`(schema.sql:750, `batch_facts` 지연 제약 트리거)는 전달 시각에 `state_events`(`전달됨`, 같은 시각)와 `delivery_attempts`(같은 차수, `confirmed_at = delivered_at`, `failure_code IS NULL`, `provider_event_id IS NOT NULL` 또는 `confirmed_by = 대표`)를 요구한다. `so_trade_post_batch`의 내부 효과가 A 테넌트에 `delivery_attempts` 행(seller_id=A, batch_id=A 차수, `channel='trade_link'`, `provider_app_ref='trade_link'`, `provider_event_id = trade_link_batches.id::text`, `confirmation_kind='trade_link_post'`, `confirmed_by` NULL, `confirmed_at = delivered_at`)을 넣는다. `channel`·`confirmation_kind`에는 값 CHECK가 없으므로 CHECK 변경이 필요 없고, `delivery_provider_event` UNIQUE `(provider_app_ref,provider_event_id)`가 같은 게시의 두 번째 행을 막는다. 함수 본문은 바꾸지 않는다.

**`confirmed_at`: (a) 새 migration에서 `so_batch_facts`를 `CREATE OR REPLACE`한다.** 현행 본문은 모든 `po_lines` 줄에 `supplier_replies`(`confirm`/`confirmed`)를 요구하는데, 연결 경로의 회신은 A 소유 `trade_replies`에 남는다(§19.6, fk_118 때문). 바꾼 본문은 줄마다 "`supplier_replies` confirm 행 **또는** 같은 차수가 `trade_link_batches`로 귀속된 연결의 `trade_replies` confirm 행(`r.trade_link_id = tb.trade_link_id`, `r.batch_id = 차수`, `r.line_id = 줄`, `reply_kind='confirm'`이고 `result='confirmed'`이거나 `reply_kind='can_ship'`)"을 받는다. 이 근거는 이행이 `공급사확인`인 줄에만 요구한다. 어느 줄을 기다리는 줄, 확인, 송장으로 세는지는 §19.29.1의 셈이고 본문은 T277-157이 먼저 바꿨다(§23.12). T277-144는 `so_batch_answer_counts`의 "회신 없는 확인"에 `trade_replies` 근거를 더한다. 이것은 **기존 함수 본문의 변경**이다(추가만이 아님). 기존 migration 바이트는 그대로 두고 새 migration 파일이 함수만 교체한다. 불변식: `trade_link_batches` 행이 없는 차수(기존 경로 전부)에서는 새 OR 분기가 항상 거짓이므로 판정이 바뀌지 않는다. 나머지 조건(TRN-PO-11/13 사건, `frozen_at`, 줄 1개 이상, 최초 확인 시각 불변)과 전달 시각 조건은 이 변경에서 한 글자도 바꾸지 않는다. 회신을 요구하는 줄의 범위는 §23.12가 따로 고친다. migration 시험: 기존 `batch_facts` 시험 묶음을 그대로 통과하고, 연결 경로에서 답을 기다리는 줄이 남았거나, 확인 근거가 다른 연결의 회신뿐이면 `전체 명시 발주 확인 근거 누락`이 나야 한다.

**보관 시계 트리거: (a) 같은 방식으로 교체한다.** `so_retention_refresh_trigger`(schema.sql:3064)는 `NEW.seller_id`가 `so_seller_id()`와 다르면 42501을 내고, `so_retention_source_evidence`(schema.sql:3078, 지연 제약 트리거)와 위 트리거가 부르는 `so_refresh_order_retention(uuid)`(schema.sql:2856)는 `order_items`를 `seller_id = so_seller_id()`로 찾는다. 연결 경로에서 B 회신이 A `claims`를, A 줄의 출고 확정이 A `fulfillment_runs`를 바꾸면 둘 다 깨진다. 처리:

1. `so_refresh_order_retention`의 본문을 신규 `so_refresh_order_retention_as(p_seller uuid, p_id uuid)`(앱 역할 EXECUTE 없음)로 옮기고, 기존 `so_refresh_order_retention(p_id)`는 `so_refresh_order_retention_as(so_seller_id(), p_id)`만 부르는 래퍼로 교체한다. 기존 호출(schema.sql:2298 포함)의 판정·오류는 같다.
2. 두 트리거는 먼저 기존 판정(`NEW.seller_id = so_seller_id()`)을 그대로 하고, 같으면 기존과 같은 결과다. 다를 때만 "거래 내부 범위 증거"(§19.26.2의 `trade_internal_scopes`에 현재 `pg_current_xact_id()`·`target_seller_id = NEW.seller_id`·`target_table = TG_TABLE_NAME`·`target_id = NEW.id` 행이 있음. 조건 B로 transaction 단위가 아니라 **행 단위**)를 확인해 `so_refresh_order_retention_as(NEW.seller_id, …)`를 부르고, 증거가 없으면 기존과 같은 42501을 낸다. 문맥 GUC(`app.seller_id`)는 바꾸지 않는다.

**보조 표 등록: `so_mutation_targets`를 교체한다.** `z_mutation_propagate` 대상 목록에 없는 표는 `미등록 revision source`로 거부된다(schema.sql:1910). `trade_replies`에 전파 트리거를 붙이기 위해 `supplier_replies`와 같은 계산(줄·클레임 → 상품주문·차수 root)을 하는 `trade_replies` 분기 하나를 추가한다. 회신 사진은 회신과 같은 transaction에만 생기므로 `trade_reply_files`에는 전파 트리거를 붙이지 않는다. 기존 분기는 바꾸지 않는다.

전수 대조 표(`supplier_replies`·`so_seller_id()`·역할에 기대는 것, schema.sql 기준). TRN-CAN·TRN-RET 전이는 `so_transition_rules()`(schema.sql:3903) 표로 판정하며 그 표와 `so_state_change_guard`는 회신 표를 보지 않는다. 연결 경로는 기존 공급처 회신 경로와 같은 from→to·전이 ID를 쓰고 새 전이가 필요하면 기획 부록 A 개정 뒤에 넣는다. 회신에 필요한 전이는 모두 지금 있는 것이다(§19.29.1). 이 표에는 행위자가 없으므로 상대가 남길 수 있는 전이는 `state_events` CHECK로 따로 묶는다.

| 함수 / 트리거(붙은 표) | 기대는 근거 | 연결 경로에서 깨지는지 | 처리 |
| --- | --- | --- | --- |
| `so_batch_facts` / `batch_facts`(purchase_orders, 지연) | 확인: 모든 줄의 `supplier_replies` confirm. 전달: `delivery_attempts`(provider_event_id 또는 대표 확인) | 확인 시각 깨짐, 전달 시각은 통과 가능 | 확인: (a) 교체. 전달: (b) `delivery_attempts` 게시 행 |
| `so_retention_refresh_trigger` / `zz_claim_retention`·`zz_fulfillment_retention` | `NEW.seller_id = so_seller_id()` | 깨짐(42501) | (a) 교체: 기존 판정 먼저, 불일치 때만 거래 내부 범위 증거 |
| `so_retention_source_evidence` / `claim_retention_evidence`·`fulfillment_retention_evidence`(지연) | 증거 검사는 `NEW.seller_id`, 끝의 보관 갱신이 `so_seller_id()` | 깨짐(보관 갱신에서 42501) | (a) 교체: 보관 갱신만 위와 같은 분기. 종결 상태는 `so_claim_terminal_states()`에서 읽고, 종결인데 닫지 않은 저장을 거부한다(T277-163, §26). 교체할 때 이 판의 본문에서 시작한다 |
| `so_refresh_order_retention(uuid)`(함수) | `order_items.seller_id = so_seller_id()` | 위 두 트리거를 거쳐 깨짐 | (a) 판매자 명시 함수로 본문 이동, 기존 함수는 래퍼 |
| `so_mutation_targets` / `z_mutation_propagate` | 고정 표 목록, `supplier_replies` 분기 | 새 표 `trade_replies`가 목록에 없음 | (a) `trade_replies` 분기 추가 |
| `so_relational_guard` / `supplier_replies_relations` | grant·같은 판매자 `command_receipts` 귀속 | 해당 없음(연결 경로는 `supplier_replies`에 쓰지 않음) | 변경 없음 |
| `so_relational_guard` / `tracking_reservations_relations` | 원인·대상이 `NEW.seller_id` 소속 | 통과(A 행에 A 원인) | 변경 없음 |
| `so_relational_guard` / `exceptions_relations` | 원인 도메인 고정 목록과 `NEW.seller_id` 소속 | 재고·거래처 상품 예외가 깨짐: `sale_option`이 목록에 없어 `알 수 없는 예외 도메인`(23514). 다른 원인은 통과 | (a) `sale_option` → `sale_options` 갈래 하나 추가(T277-143, §19.28.1). 기존 갈래의 판정은 그대로 |
| `so_command_actor_guard` / `command_actor`(command_receipts) | `NEW.seller_id = so_seller_id()`, 대표 비교 | 해당 없음(거래 receipt는 `trade_command_receipts`) | 변경 없음 |
| `so_state_event_required` / `batch_event`·`cancel_event`·`return_event`·`fulfillment_event`·`exception_event` | 같은 transaction·같은 `NEW.seller_id`의 `state_events` | 통과(내부 함수가 A 사건을 같은 transaction에 기록) | 변경 없음 |
| `so_event_guard` / `state_event_valid` | `so_transition_rules`, 같은 transaction, 대상 판(`NEW.seller_id`) | 통과. 대상 표에 `seller_id`·`id`·`version` 열이 있어야 한다 | 본문 변경 없음. 재고는 `inventory_balances.id`(§19.17)와 전이 30개를 더한다. `trade_product_links`는 `seller_id`가 없어 사건의 대상이 될 수 없다(§19.28.9). 행위자는 §19.14의 `trade_counterparty` 값 추가. 초대는 `trade_link_invites`에 `state`·`version`이 있어 대상이 된다(전이 줄 추가). `trade_link_ends`에는 두 열이 없어 연결 사건은 지금 계약대로면 거부된다(§19.29.9) |
| `so_state_change_guard` / `*_state` | `so_transition_rules` | 통과(기존 전이 ID 재사용) | 변경 없음 |
| `so_terminal_integrity_trigger` / `terminal_integrity_*` | typed 시각 출처·같은 transaction 사건(`NEW.seller_id`) | 통과. 판매처가 취소 완료 시각을 주지 않으면 `order_items.cancel_confirmed_at`이 근거다(§26.3) | 변경 없음 |
| `so_mutation_revision_guard` / `a_mutation_guard` | `current_user='sellerorder_owner'`·트리거 깊이 | 통과(내부 함수 소유자) | 변경 없음 |
| `so_order_retention_write_guard` / `zz_order_retention_write` | 소유자 외 보관 열 직접 변경 금지 | 통과(보관 열을 직접 쓰지 않음) | 변경 없음 |
| `so_freeze_guard`·`so_snapshot_immutable`·`so_immutable_guard`·`so_initial_state_guard`·`so_template_binding_guard`·`so_retention_parent_lock`·`so_collection_evidence`·`so_unmatched_cancel_event` | 행 내용과 `NEW.seller_id` | 통과 | 변경 없음 |
| `so_read_deadline_event` / `read_deadline_event`(state_events, 지연) | `전달됨`으로 가는 사건은 `delivered_at = occurred_at`, TRN-PO-11·13은 `confirmed_at = occurred_at` | 처음 전달과 처음 확인은 통과. 되돌아온 전달(TRN-PO-37·40)과 같은 차수의 두 번째 TRN-PO-11·13은 실제 시각과 셈을 따로 본다 | T277-157이 본문을 바꿨다(§23.12) |
| `so_purge_record_primitive`(함수, schema.sql:2370) | 파기 범위를 `pg_constraint`로 훑어 같은 seller의 FK 자식(`c.seller_id`·`c.id`)을 범위에 넣고 고정 순서로 DELETE. `file_assets` 자식도 같은 방식으로 범위 밖 소비자를 검사 | 깨지지 않음(조건 A로 정정: 같은 seller의 새 A 소유 자식 표는 자동으로 파기 범위에 들어감). 단 `seller_id`가 없는 공유 표나 다른 seller 표가 A 행·`file_assets`에 FK를 걸면 동적 질의가 실패하거나 FK가 DELETE를 막음 | 본문 변경 없음, `ON DELETE CASCADE` 쓰지 않음. A 소유 `trade_replies`·`trade_reply_files`·`trade_link_batches`·`trade_link_claims`는 A 주문 FK를 두고 A 파기에 흡수된다. 이 FK는 모두 `DEFERRABLE INITIALLY DEFERRED`여야 한다. 아니면 `23503`으로 멈춘다. 공유 표·B 표·`trade_access_logs`는 A 행에 FK 없이 불투명 참조만 둔다(§19.26.10) |
| `so_asset_membership_guard` / `asset_order_membership_guard`(asset_order_items) | `NEW.seller_id = so_seller_id()` | 깨짐(42501). B 세션에서 A 소유 검수 사진을 상품주문에 잇지 못함 | (a) 교체: 기존 판정 먼저, 불일치 때만 `asset_order_items` 행의 거래 내부 범위 증거(§19.26.2). 나머지 검사는 그대로 |
| `so_purge_pii`(함수, schema.sql:2281) | 가림 뒤에 생긴 자산이 있으면 55000 | 이미 가려진 주문에 온 상대의 사진이 파기를 멈춤. 회신 글은 지우지 않음 | (a) 교체: 상대가 올린 늦은 사진은 건너뛰고, 회신 글을 비움(§19.29.3). 다른 자산의 판정은 그대로 |
| `so_prepare_asset_purge`·`so_finish_asset_purge`(함수) | 고정된 파일 기한 | 열린 클레임이 있으면 기한이 없어 붙지 않은 사진을 지우지 못함 | 기한 때문에 바꿀 것은 없음. 기한을 먼저 고정하는 신규 `so_trade_photo_fix_retention`을 앞에 둠(§19.29.3). 미리보기가 있으면 `so_finish_asset_preview_purge`로 먼저 확인해야 끝남(§25.10) |
| `shipments.submitted_by` NOT NULL·`fk_307` | 제출자는 그 판매자의 대표 | 깨짐(23502·23503). B가 낸 송장을 저장하지 못함 | 기존 표 변경: `source='trade_link'`일 때도 비움(§19.29.2). NOT NULL은 T277-242가 풀었다(§36.6) |
| `state_events_check2`(CHECK) | 행위자 종류 목록 | 상대 대표 행위자 값 없음 | §19.14대로 `trade_counterparty` 값 추가. 허용 전이와 연결·초대의 CHECK를 함께 더함(§19.29.4) |
| `supplier_replies_check`·`reply_batch_once`·`reply_claim_once`·fk_118 | grant·같은 판매자 receipt | 해당 없음 | 변경 없음(`trade_replies`는 자기 UNIQUE) |

#### 19.26.2 A쪽 내부 함수와 음성 시험 (차단 2, 조건 B 개정)

- `so_seller_id()` 문맥을 바꾸지 않는다. 내부 함수 본문에 `set_config('app.seller_id', …)`가 없음을 정적 시험으로 확인한다.
- 내부 함수 `so_trade_internal_*`는 보안 정의자, 소유자 `sellerorder_owner`이며 `PUBLIC`·`sellerorder_app`에서 EXECUTE를 회수하고 어떤 앱 역할에도 GRANT하지 않는다. 아래 표의 허용 호출자에서만 부른다. 공통 검사 하나로 끝내지 않고 함수마다 세션 쪽·검사식·귀속 행을 고정한다.
- 대상 판매자·차수·줄·클레임·root는 입력으로 받지 않는다. 입력은 연결 ID와 공개 참조 ID(또는 outbox seq)뿐이고, 나머지는 표의 귀속 행에서 꺼낸다.

| 내부 함수 | 허용 호출자(세션 쪽) | 검사식 | 대상을 꺼내는 귀속 행 |
| --- | --- | --- | --- |
| `so_trade_internal_post_batch` | `so_trade_post_batch`(**A 세션**, 수동 게시와 자동 전송 모두 A 판매자 문맥) | `l.buyer_seller_id = so_seller_id()` · `l.state='활성'` · 차수 `seller_id = so_seller_id()` · 차수 `supplier_id` = A 끝(`trade_link_ends` side=buyer) 카드 · 모든 줄이 이 연결의 `연결됨` 공급 상품 연결로 이어짐 | B = `l.supplier_seller_id`. B 옵션은 `trade_product_link_supply_ends`(같은 연결) |
| `so_trade_internal_confirm_batch` | `so_trade_confirm_batch`(**B 세션**) | `l.supplier_seller_id = so_seller_id()` · `l.state='활성'` · `tb.id = 입력 참조 AND tb.trade_link_id = l.id` | A 차수 = `trade_link_batches(seller_id=l.buyer_seller_id, batch_id)` |
| `so_trade_internal_apply_tracking` | `so_trade_submit_tracking`·`so_trade_import_commit`(**B 세션**) | `l.supplier_seller_id = so_seller_id()` · `l.state='활성'` · 수신 행 `seller_id = so_seller_id() AND trade_link_id = l.id` · 그 `origin_batch_id`가 `trade_link_batches(l.buyer_seller_id, ·, l.id)`에 있음 | A 줄 = 수신 행 `origin_line_id`(같은 귀속 차수의 `po_lines`) |
| `so_trade_internal_apply_line_reply` | `so_trade_reply_line`(**B 세션**) | `l.supplier_seller_id = so_seller_id()` · `l.state='활성'` · 수신 행 `seller_id = so_seller_id() AND trade_link_id = l.id` · 그 `origin_batch_id`가 `trade_link_batches(l.buyer_seller_id, ·, l.id)`에 있음 · 그 줄의 `po_lines.ended_at`이 비어 있음 · 회신 종류의 출발 상태와 조건(§19.29.1) | A 줄 = 수신 행 `origin_line_id`, A 이행 = **그 줄의 `fulfillment_id`가 가리키는 이행**. 재발송 이행이면 A 클레임 = 그 이행의 `replacement_claim_id`(귀속 행에서 찾지 않음) |
| `so_trade_internal_claim_photo` | `so_trade_file_attach`(**B 세션**, `claim_attachment`일 때) | 아래 클레임 회신과 같은 귀속 검사 · A 클레임이 검수 결과를 받는 상태(§19.29.3) | A 클레임과 그 상품주문 = `trade_link_claims(seller_id=l.buyer_seller_id, claim_id)`. A의 `file_assets`·`asset_order_items`와 귀속 행을 만든다 |
| `so_trade_internal_apply_claim_reply` | `so_trade_reply_claim`(**B 세션**) | `l.supplier_seller_id = so_seller_id()` · `l.state='활성'` · `tc.id = 입력 참조 AND tc.trade_link_id = l.id` · `tc.trade_inbound_line_id`의 수신 행 `seller_id = so_seller_id()` · 회신 종류의 출발 상태(§19.29.1). 판매처가 이미 취소를 완료했으면 TRN-ORD-28·31까지 함께 저장할 의무가 이 함수에 있다 · 재발송이 다른 공급처로 가지 않음(§19.29.10) | A 클레임 = `trade_link_claims(seller_id=l.buyer_seller_id, claim_id)` |
| `so_trade_internal_dispatch_confirmed` | `so_trade_confirm_dispatch`(**A 세션**, 귀속 줄의 출고 확정) 및 같은 함수를 부르는 **시스템 실행** 대사(A `fulfillment_runs.dispatched_confirmed_at`이 있는데 B 원인 결과가 없는 귀속 줄을 다시 처리) | A 세션: `l.buyer_seller_id = so_seller_id()`. 시스템: 세션 문맥 없음·시스템 실행 역할. 공통: 줄의 차수가 `trade_link_batches(·, ·, l.id)`에 있고, `l.state='활성'` 또는 `수신 행 received_at < l.revoked_at`(§19.26.6) | B 수신 행 = `trade_inbound_lines(seller_id=l.supplier_seller_id, trade_link_id=l.id, origin_line_id=A 줄)` |
| `so_trade_internal_primary_cancelled(p_link uuid, p_inbound_line uuid) RETURNS boolean`(T277-216, **읽기만**) | `so_trade_confirm_not_shipped`·`so_trade_inbound_lines`(**B 세션**) | `l.supplier_seller_id = so_seller_id()` · `l.state='활성'` · 수신 행 `seller_id = so_seller_id() AND trade_link_id = l.id` · 그 `origin_batch_id`가 `trade_link_batches(l.buyer_seller_id, ·, l.id)`에 있음 | A 줄 = 수신 행 `origin_line_id`. 그 `po_lines.fulfillment_id`의 이행이 `kind='primary'`이고 `po_lines.order_item_id`의 `cancel_confirmed_at`이 있으면 true. NULL, 재발송, A의 차수·줄·상품주문이 파기되어 찾지 못한 때는 모두 까닭 없이 false. 시각이나 A의 ID를 돌려주지 않고 잠그지 않는다 |
| `so_trade_internal_propagate_shared_state` | 전파 worker(**시스템 실행**, 판매자 세션에서 부르면 거부) | 세션 문맥 없음·시스템 실행 역할 · outbox 행 미처리 · `seq > last_applied_outbox_seq` | B 옵션 = outbox `(seller_id, sale_option_id)` → `trade_product_link_supply_ends` → `trade_product_links` → `trade_links`. A = `l.buyer_seller_id`, A 옵션 = `trade_product_link_buy_ends` |
| `so_trade_internal_lock_roots` | 위 내부 함수들(안에서만) | 호출한 내부 함수가 이미 검사한 연결·귀속 행 | **입력 id를 받지 않는다.** 인자는 연결 ID와 귀속 행 종류·공개 참조뿐이며, root(`purchase_orders`·`order_items` 등)는 그 귀속 행(`trade_link_batches`→`po_lines`, `trade_link_claims`→`claims`)에서 꺼내 seller_id·root id 오름차순으로 잠근다 |

"시스템 실행 역할"은 앱 세션 문맥 없이 도는 내부 worker 역할이며 이름은 인프라 계약에서 정한다. `so_trade_post_batch`·`so_trade_confirm_dispatch`(A 세션 공개 함수, 신규)는 기존 `so_seller_id()` 경로의 A 자기 쓰기이고, 상대 B 테넌트 쓰기만 내부 함수가 한다.

- 보관 트리거 증거(조건 B): 신규(migration 예정) `trade_internal_scopes`(txid xid8, target_seller_id, target_table text(`claims`/`fulfillment_runs`/`asset_order_items`), target_id uuid, trade_link_id, opened_by text, created_at; PK `(txid,target_table,target_id)`)는 **행 단위**다. 내부 함수는 귀속 행에서 꺼낸 그 클레임·이행 id 하나마다 행을 넣고, 보관 트리거는 `target_table = TG_TABLE_NAME AND target_id = NEW.id`인 행만 증거로 받는다. 같은 transaction의 다른 클레임·이행은 이 증거로 열리지 않는다. 줄 회신과 `stop` 회신은 `fulfillment_runs` 행의 증거를 넣는다. 재발송 줄의 품절과 "보낼 수 있어요"는 교환 클레임도 옮기므로(TRN-RET-08·22) `claims` 행의 증거를 하나 더 넣는다. 그 클레임은 재발송 이행의 `replacement_claim_id`이며, 증거의 `trade_link_id`는 답한 공급처의 연결이다. 검수 사진은 새로 넣을 `asset_order_items` 행의 증거를 넣는다. 뒤의 것은 내부 함수가 그 행의 id를 먼저 만들어 증거와 INSERT에 같이 쓴다. 이 표는 FORCE RLS이고 앱 역할 정책·권한이 없다. 지연 제약 트리거가 commit 때 읽으므로 transaction 안에서 지우지 않고, 끝난 transaction(`pg_xact_status(txid) <> 'in progress'`)의 행은 정기 정리한다.
- 내부 함수가 쓰는 상대 테넌트 표는 고정 목록(A: `purchase_orders`·`po_lines`의 상태 열·`claims`·`fulfillment_runs`·`shipments`·`tracking_reservations`·`state_events`·`exceptions`·`delivery_attempts`·`file_assets`·`asset_order_items`·`trade_replies`·`trade_reply_files`·`trade_link_batches`·`trade_link_claims`·`trade_access_logs`, B: `trade_inbound_lines`·`inventory_balances`·`inventory_ledger`·`inventory_cause_results`·`state_events`·`exceptions`)이고, 모든 DML은 위 귀속 행에서 꺼낸 seller_id·id를 조건으로 건다.

**migration 단계 필수 음성 시험**(§19.6의 A/B/C × L1/L2/L0 행렬에 추가, 조건 B 개정):

1. 앱 역할이 `so_trade_internal_*`를 직접 부르면 권한 오류(42501)로 거부된다.
2. 세션 쪽이 틀리면 거부된다: B 세션이 게시·출고 확정 경로를, A 세션이 확인·송장·회신 경로를 부름. 판매자 세션(A·B 모두)이 `so_trade_internal_propagate_shared_state`를 부름.
3. B가 자기 활성 연결에 귀속되지 않은 A 차수(연결 전 차수, 다른 연결 L2의 차수, A의 다른 거래처 차수)·클레임을 공개 참조로 가리키면 거부된다. A가 다른 연결의 A 끝 카드가 아닌 거래처 차수를 게시하면 거부된다.
4. 회수된 연결 L0으로 부르면 거부된다(§19.26.6의 출고 확정 시스템 사실 제외: 회수 뒤 게시된 줄은 거부).
5. `so_trade_internal_lock_roots`에 root id를 넘길 인자가 없음(시그니처 정적 검사)과, 다른 연결의 공개 참조를 넘기면 잠그지 않고 거부됨을 확인한다.
6. 내부 함수가 위 고정 목록 밖의 표(판매처 연결·상품·판매 금액·다른 거래처 카드)나 다른 거래처 차수를 바꾸지 못함을 정적 목록 대조와 실행 시험으로 확인한다.
7. `trade_internal_scopes` 행이 없는 transaction, 또는 클레임 X의 행만 있는 transaction에서 B 문맥으로 A의 클레임 Y·이행을 바꾸면 보관 트리거가 기존과 같은 42501을 낸다. A의 사진을 상품주문에 이으면 `so_asset_membership_guard`가 42501을 낸다.
8. 회신, 사진, 초대의 시험은 §19.29.9다.

#### 19.26.3 잠금 순서와 공유 상태 전파: outbox 선택 (중요 3)

**선택: outbox.** 재고 transaction은 A 쪽 사건·품절 예외와 공유 사실 표(`trade_product_links`)를 직접 쓰지 않는다.

| 신규(migration 예정) | 열·제약 |
| --- | --- |
| `trade_shared_state_outbox` | seq bigint identity, seller_id(=B), sale_option_id, kind(`shared_state`/`reconfirm_required`, 조건 C), previous_state?, computed_state(4종)?, computed_at, cause_ledger_id?, attempts int≥0, next_attempt_at, processed_at?, last_error?. `UNIQUE(seller_id,seq)`, B 테넌트 FORCE RLS. 추가 뒤 처리 열만 갱신 |

- 재고 transaction(B 한 판매자): 현재고·설정 행을 바꾼 뒤, 바뀌기 전과 뒤의 B 원천으로 BR-021 코드를 계산해 다르면 B 자기 행 `inventory_balances.shared_state_code`·`shared_state_changed_at`(NULL 허용 새 열)을 갱신하고 같은 transaction에 outbox 행을 넣는다. 그 옵션에 미해제 supply end(B 소유 표)가 있을 때만 넣는다. 거래 연결·공급 상품 연결·A 테넌트는 잠그지도 읽지도 않는다.
- 전파(commit 뒤 별도 transaction, 시스템): `processed_at IS NULL AND next_attempt_at <= now()` 행을 `FOR UPDATE SKIP LOCKED`로 집고, 공통 순서(거래 연결 행 → 공급 상품 연결 행 → A·B root seller_id 오름차순 → 테넌트 자료)로 잠근 뒤 **그 시점 B 원천에서 상태를 다시 계산**해 `last_shared_state`와 다를 때만 갱신하고 A에 사건·품절 예외를 만든다(품절이 풀리면 닫는다). 예외 종류와 한 옵션에 하나만 여는 규칙은 §19.28.1이다. outbox에 적힌 값이 아니라 현재 값을 쓰므로 순서가 엇갈려도 마지막 상태로 수렴한다.
- **조건 C, 재확인필요 전이**: B 옵션의 규격·구성(`option_components`)을 바꾸는 B transaction도 B root 안에서는 `kind='reconfirm_required'` outbox 행만 남긴다(공유 표·A 테넌트를 잠그지도 쓰지도 않음). 전파가 commit 뒤 공통 순서로 그 옵션의 `연결됨` 공급 상품 연결을 `재확인필요`로 바꾸고 A 사건과 재확인 예외를 만든다. 즉시 멈춤은 읽는 시점 판정이 지킨다: B는 승인 때 B 옵션의 **구성 전용 판**을 `trade_product_link_supply_ends.approved_composition_version`(B 소유, 새 열)에 남기고, 게시·자동 전환 판단과 공유 상태 계산은 현재 구성 전용 판이 그 값과 다르면 전이가 아직 반영되기 전이라도 `재확인필요`로 보고 멈춘다(공유 상태 `unknown`). 구성 전용 판은 신규(migration 예정) B 소유 `option_composition_versions`(seller_id, sale_option_id, composition_version bigint≥0, changed_at; PK `(seller_id,sale_option_id)`)에 두며, 옵션 구성(`option_components`)·단위가 바뀌는 transaction에서만 1 올린다. 이름·가격·표시 문구 변경에도 올라가는 `mutation_revision`은 쓰지 않는다. BR-021 원문 "구매 측 연결을 재확인 필요로 전환해 확인 전 자동 발주를 멈춘다"는 판단 시점의 멈춤을 요구하므로 충돌하지 않는다. 그래서 "거래 연결 행을 먼저 잠그는 순서" 대안은 쓰지 않는다. 구성 전용 판의 원천은 위 표로 고정한다.
- 시각(권고 반영): A에게 주는 `availabilityChangedAt`도 읽는 시점 계산이다(§19.25.4). 상태 값과 시각을 모두 B 자기 행과 연결 상태에서 같은 읽기로 꺼내므로 전파가 늦어도 둘이 어긋나지 않는다. `last_shared_state`·`last_shared_state_at`은 전파의 중복 판정에만 쓴다.
- 멱등 키: outbox 행의 `seq`. 공급 상품 연결마다 `last_applied_outbox_seq`를 두고 `seq`가 그보다 클 때만 적용한다. 같은 행을 다시 처리하면 효과가 없다. A 품절 예외는 열린 원인 부분 UNIQUE가 한 번 더 막는다.
- 지연 상한과 재시도: commit 직후 알림(`NOTIFY`)으로 바로 처리하고 정기 훑기로 보완한다. 목표 지연 상한 **제안 60초**, 실패 시 지수 재시도(제안 5초에서 시작, 최대 5분 간격), 제안 10회 실패 시 운영 예외를 연다. 세 값은 **서비스 기획 총괄 확인 필요**다.
- BR-021 "즉시"와의 관계: 품절 때 그 옵션의 주문을 차수에서 빼는 판단(`so_trade_post_batch`의 자동·검토 후 전송 모두, 자동 전환 평가)은 outbox를 기다리지 않고 그 시점에 B 원천에서 계산한 값으로 하므로 즉시다. 화면의 공유 상태도 읽을 때 계산한다. 늦을 수 있는 것은 A 화면의 품절 예외 행과 사건 기록뿐이며 상한은 위 값이다. 그래서 대안(재고 transaction이 연결 행을 먼저 잠그고 집합을 다시 확인)을 쓰지 않는다. 대안은 B의 모든 재고 명령이 거래 연결 행을 잠가 단일 판매자 재고 작업이 상대 거래 흐름과 경합한다.
- 잠금 순서 확정(§12.1·§19.19와 같은 문장): **인증 문맥 → (사업자명을 확인하는 동작만) 자기 `sellers` 행 `FOR SHARE`(§20.5) → (초대를 만들거나 바꾸는 동작만) 초대 행(id 오름차순) → 거래 연결 행(id 오름차순) → 공급 상품 연결 행(id 오름차순) → (공급처가 등록한 발주 시각과 쉬는 날을 받아 쓰는 동작만) 판매자의 발주 달력(공유, §27.13, T277-195부터) → 관련 판매자 root(seller_id 오름차순) → 테넌트 자료 → 재고 현재고.** root 단계에서 현재 seller의 root는 기존 `so_lock_mutation_roots`(현재 seller만 잠금, 본문 변경 없음)로, 상대 seller의 root는 `so_trade_internal_lock_roots(p_link uuid, p_ref_kind text, p_ref uuid)`(앱 EXECUTE 없음)로 잠근다. 입력은 연결 ID와 귀속 대상 행 참조(종류 `trade_link_batch`/`trade_link_claim`/`trade_inbound_line`/`outbox`와 그 공개 참조 ID 또는 seq)뿐이며 판매자 ID·root id를 받지 않는다. 함수가 그 귀속 행(`trade_link_batches`→`po_lines`→`order_items`, `trade_link_claims`→`claims`, 수신 행→`origin_batch_id`·`origin_line_id`)에서 상대 seller와 root를 꺼내 연결의 끝인지 확인한 뒤 같은 순서로 잠근다(§19.26.2 표와 같음). 두 판매자의 root를 seller_id 오름차순으로 번갈아 부르므로 호출 방향과 무관하다.

#### 19.26.4 반품 복원 멱등 키 (중요 4)

- 멱등 키는 서버가 저장한 **회수 완료 사건 id**다(사건 종류 이름은 기획 미정, §19.25.12). 함수는 `claimLineId`의 클레임 줄에서 그 사건과 원 출고를 직접 찾고, 그 id를 `inventory_cause_results.source_event_key`로 쓴다. 클라이언트가 보낸 `returnCollectionEventId`는 키가 아니다.
- UNIQUE: 신규 부분 UNIQUE `inventory_cause_results (seller_id, cause_ref, line_ref) WHERE event_kind='return_restoration'` — 클레임(`cause_ref`)의 줄(`line_ref` = 자기 주문줄 또는 수신 행)당 확정 1회. 양품 0도 `no_effect` 행으로 이 한 번을 차지한다. `line_ref`는 이 표에 추가하는 열이다.
- 입력은 API `908a5be`의 `InventoryReturnInput`(`claimId`·`claimLineId`·`shipmentId`·`returnCollectionEventId`·`goodQuantity`, R181)이다. `returnCollectionEventId`·`shipmentId`는 서버가 찾은 회수 완료 사건·원 출고를 가리키는 참조일 뿐이며 다르면 거부한다. 멱등 권위는 저장 사건 id뿐이다.

#### 19.26.5 수량 단위·직배송·입고형 발주 (중요 5, BR-020·BR-021 R180 원문)

원문: [BR-020](../SERVICE_SPEC.md#BR-020)·[BR-021](../SERVICE_SPEC.md#BR-021)(main `45a3d80`, 정책 표의 BR-020·BR-021 줄 "[R180 보강]"). R179 지시의 "미정·제안값"은 이 원문으로 대체한다.

- **배수**: `trade_product_link_buy_ends.quantity_multiplier` integer NOT NULL DEFAULT 1 CHECK(≥1). 단일 옵션 사이 정수만이며 소수 배수·다품목 복합 BOM은 1단계에서 두지 않는다. 배수는 구매 측 끝 행에만 있으므로 구매 측 끝이 없는 공급 측 단독 제안(`제안됨`)에는 값이 없고 API `quantityMultiplier`는 null이다(R181). A가 적고 바꾸며 B에게는 보이기만 한다(BR-021, §19.28.5).
- **B 단위 저장과 1회 환산**: `so_trade_post_batch`가 게시 때 한 번 `quantity = buyer_quantity × k`를 계산해 수신 행에 A의 내 판매 옵션 수량(`buyer_quantity` = A 줄의 `quantity × mapping_multiplier`)·적용 배수(`quantity_multiplier_snapshot`)·환산 B 수량(`quantity`)을 함께 고정한다(§19.6, CHECK와 UPDATE 금지). 상품 연결의 배수(판매처 → A 옵션)와 거래 연결의 k(A 옵션 → B 옵션)는 다른 값이고 하나로 합치지 않는다. 판매처 주문 1개, 상품 연결 배수 2, k 3이면 `buyer_quantity` 2, `quantity` 6이다. 이후 연결의 k가 바뀌어도 게시된 발주·송장·수불·취소/반품 복원 수량은 바뀌지 않는다. B 출고 차감은 `quantity`를 그대로 쓰고 배수를 다시 곱하지 않는다(§19.18).
- **복원 수량**: B의 반품 복원은 B 단위 정수 0~`quantity`이고, 취소 복원은 그 출고에서 아직 되돌리지 않은 전부다(§19.25.3). 누적 상한도 B 단위다(원 `dispatch` 원장 행의 delta 절댓값 = `quantity`).
- **직배송 줄**: 거래 연결로 게시한 줄은 출고 주체 B만 차감한다. A가 자기 옵션 재고를 켜 두고 일부 주문만 B 직배송으로 보낸 경우에도 그 줄은 A가 차감하지 않는다. 저장 규칙: A의 자동 출고 차감은 대상 주문줄의 `po_lines` 차수에 `trade_link_batches` 행이 있으면 원장 행과 원인 결과를 만들지 않는다. 취소·반품 복원도 B 원장에서만 하며 A 자동 복원은 없다. 반품 물건이 예외로 A 창고에 들어와 재판매하면 A가 일반 수동 입고(`receipt`, source `manual`)로 따로 기록한다.
- **입고형 발주(사입)**: B 출고 차감(위와 같음) + A 입고 확인 때 A `receipt` 행. A 입고의 원인 사건은 신규(migration 예정) A 소유 `trade_receipt_confirmations`(id, seller_id=A, trade_link_id, trade_inbound_line_ref(공개 참조), buyer_sale_option_id, quantity int≥1(A 단위), confirmed_at, receipt_id)의 행이다. 멱등 키는 `inventory_cause_results`의 `(seller_id=A, cause_kind='trade_receipt_confirmation', cause_ref=확인 행 id, event_kind='receipt', source_event_key=확인 행 id)`이고, 수신 줄당 A 입고 누적은 `buyer_quantity`(A 단위)를 넘지 못한다(제약 트리거). 이 확인은 회수 뒤에도 A 자기 기록이므로 A가 할 수 있다. 입고형 차수를 어디에 기록하는지는 §19.25.12의 미정이며 그 전에는 이 명령을 열지 않는다.

#### 19.26.6 회수와 출고 확정 경합 (중요 6)

- A의 출고 확정에서 오는 B 차감은 **연결 회수와 무관한 시스템 사실**로 허용한다. 대상은 회수 전에 게시된 줄(`trade_inbound_lines.received_at < trade_links.revoked_at`)뿐이다.
- `so_trade_internal_dispatch_confirmed`는 연결 행을 `FOR SHARE`로 잠그되 `활성`을 요구하지 않고, 위 조건과 귀속만 확인해 B 수신 행 `dispatched_at`·`dispatch_event_key`와 B `dispatch` 원장 행을 같은 transaction에 남긴다(행위자 `system`).
- 업무 자료 열람은 계속 닫힌다. B의 수신 행 RLS(§19.4)·열 고정 함수는 회수 뒤 행을 돌려주지 않는다. B 원장 조회의 `source_ref`는 자기 수신 행 ID만 가리키며 열어 볼 수 없다.

#### 19.26.7 사소 5건

1. 세션 회수 잠금: §19.25.11을 현행 `so_logout_owner_session`(sellers를 `FOR UPDATE`로 잡지 않음)에 맞추고 없는 "대표 자격 변경" 함수 언급을 지웠다.
2. `trade_inbound_lines` 활성 연결 거름: 제안이 아니라 확정이며, RLS가 `so_trade_link_active_for(…)` 보안 정의자 도우미를 부른다(§19.4).
3. 파일 제공 허가: 회수 transaction이 미만료 허가를 무효화한다. 남는 상한은 이미 시작된 전송 한 건이다(§19.25.6).
4. 회수 뒤 재시도: R182·R183·R184 조건 2로 대체. 판별 순서는 타 대상(타 테넌트·알 수 없는 연결·다른 연결) 404 가림 → 자기 연결 `link_revoked`(409 `TRADE_CONNECTION_REVOKED`, 키·지문 불일치 포함) → `link_revoked_after_effect`(409 `TRADE_CONNECTION_REVOKED_AFTER_EFFECT`)이며 둘 다 성공 효과 재생과 다르다(§19.25.1·§19.25.10).
5. 공급 품목명: `shared_name_snapshot`을 지우고 매 호출 현재 값으로 통일했다(BR-021 "반영", §19.7).

#### 19.26.8 멤버십 (질문 2 확정: 1단계 판매자당 대표 1명)

- 대표 판정은 신규(migration 예정) `so_is_seller_representative(p_user uuid, p_seller uuid) RETURNS boolean`(STABLE, 보안 정의자) 한 곳에 모은다. 1단계 본문은 `sellers.owner_user_id = p_user`이다. §19의 모든 새 함수는 이 함수만 부르고 `owner_user_id`를 직접 비교하지 않는다. 기존 함수(`so_command_actor_guard` 등)의 본문은 바꾸지 않는다.
- 행위자 신원은 사용자 id와 판매자 id를 함께 저장한다: `trade_command_receipts`(seller_id + actor_id), `trade_replies`(caller_seller_id + caller_user_id), `trade_access_logs`(viewer_seller_id + viewer_user_id), `trade_invitation_decision_receipts`(deciding_seller_id + deciding_user_id. 가입 전에 틀린 사용자는 판매자가 NULL), `state_events`의 `trade_counterparty` 행에는 NULL 허용 새 열 `actor_seller_id`를 둔다. 그래서 나중에 멤버십 표가 생겨도 행위자 열과 receipt UNIQUE는 바뀌지 않고 판정 함수 본문만 바뀐다.
- 다중 소속과 작업 판매자 전환은 다음 차수(FR-013)다.

#### 19.26.9 API PR #119 최신 head `58afbf4` 재확인

- `TradeFile.state`: enum `attached`·`withdrawn`으로 닫혔고 DB `trade_link_files.state`와 같다.
- 대표 모델: API.md가 "R179에 따라 1단계는 판매자당 대표 1명이며 다중 소속·작업 판매자 전환을 제공하지 않는다"로 바뀌었다. DB와 같다.
- `TradeOrderLine.quantity`: "게시 시 고정된 B 판매 옵션 단위 수량이며 A 주문 수량이나 배수를 다시 적용하지 않는다". DB `trade_inbound_lines.quantity`와 같다.
- 남은 차이: (1) 회수 뒤 재시도 오류 코드는 R183으로 닫혔다: `link_revoked` → 409 `TRADE_CONNECTION_REVOKED`(R184 조건 2: 자기 연결의 키·지문 불일치 포함, 404 가림은 타 대상만), `link_revoked_after_effect` → 409 `TRADE_CONNECTION_REVOKED_AFTER_EFFECT`(둘 다 retryable false, §19.25.10). (2) `confirmInventoryReturnRestoration`의 요청 본문이 없다. DB는 클레임 줄·서버 회수 완료 사건 참조·양품 수량을 요구한다(§19.26.4). (3) `SupplyProductLink`에 배수 필드가 없다. A가 배수를 보고 정하는 입력·응답 필드는 API 교차 확인 필요다. (4) A 입고 확인(사입) operation이 없다(DB도 원천 미정이라 닫아 둠).

#### 19.26.10 기록 파기와 새 표의 참조 (조건 A)

현행 `so_purge_record_primitive`(schema.sql:2370)는 파기 대상에서 출발해 `pg_constraint`의 FK를 훑고, 부모가 파기 범위에 있는 자식 표 행을 `c.seller_id = 파기 판매자`로 찾아 범위에 넣은 뒤 고정 순서로 지운다(schema.sql:2398~2410). 그래서 "새 FK가 파기를 막는다"는 R179 전제는 틀렸고 `ON DELETE CASCADE`는 필요 없다(빼었다). 대신 이 동작이 요구하는 조건을 지킨다.

- **같은 seller의 A 소유 표**(`trade_replies`·`trade_reply_files`·`trade_link_batches`·`trade_link_claims`·`trade_receipt_confirmations`)는 A 주문·차수·줄·클레임에 복합 FK를 두며, A 주문 기록 파기 때 자동으로 범위에 들어가 함께 지워진다. 이 표들은 `seller_id`·`id` 열을 가져야 하고(동적 질의 조건), FK는 모두 `DEFERRABLE INITIALLY DEFERRED`여야 한다. 검수 사진의 `file_assets`는 A 소유이고 `asset_order_items`로 상품주문에 이어져 있어 같은 경로로 지워진다. 회신 사진 행은 상품주문 FK가 있어 범위 안의 소비자가 된다(§19.29.2).
- **`seller_id`가 없는 공유 표**(`trade_links`·`trade_product_links`·`trade_link_files`·`trade_file_permits`·`trade_invitation_decision_receipts`·`trade_internal_scopes`)와 **다른 seller 표**(B의 `trade_inbound_lines`·`trade_tracking_import_rows`·`trade_command_receipts`·`inventory_*`)는 A의 주문·차수·줄·클레임·파일에 FK를 걸지 않고 불투명 참조(공개 참조 ID 또는 uuid)만 둔다. FK를 걸면 위 동적 질의가 `c.seller_id`가 없는 표에서 실패하거나(공유 표), 범위에 들어가지 않은 B 행이 FK로 DELETE를 막는다(B 표). `inventory_*`는 **자기** 주문에도 FK를 걸지 않는다. 걸면 주문을 지울 때 원장 줄이 함께 지워져 현재고와 원장 합이 어긋난다(§19.28.2).
- **`trade_access_logs`**(A 테넌트에 남는 B의 수취인·파일 열람 감사, 보존 제안 5년)는 대상 열을 불투명 참조로 바꿨다(§19.14). FK가 없으므로 A 주문 파기에 흡수되지 않고 자기 보존 기간을 따른다.
- **B receipt의 응답 참조**: B `trade_command_receipts.response_ref`는 A `trade_replies`를 FK가 아닌 불투명 참조로 가리키고, 완료 때 결과 스냅샷(결과 코드·공개 참조 ID·완료 시각, 업무 본문 없음)을 receipt에 함께 남긴다. 재생은 스냅샷으로 한다. A 파기로 원본 `trade_replies`가 사라졌으면 본문 없이 결과만 재생한다.
- **`file_assets` 소비자 검사 확인**: 파기 함수는 삭제 표시된 `file_assets`를 범위에 넣기 전에 `file_assets(id)`를 가리키는 모든 FK 자식 표를 `c.seller_id = s AND c.<열> = 자산 id AND 범위 밖`으로 검사하고, 범위 밖 소비자가 있으면 그 자산을 범위에 넣지 않는다(schema.sql:2452~2468). 또 삭제 표시 전 자산이 범위 안 `asset_order_items`에 묶여 있으면 `객체 삭제 확인 전 기록 파기 차단`(55000)으로 막는다(schema.sql:2508~2511). `trade_link_files`는 `seller_id` 열이 없는 공유 표이므로 `file_assets`에 FK를 걸면 이 검사의 동적 질의가 열 없음 오류로 실패한다. 그래서 `trade_link_files.owner_file_asset_id`는 FK 없는 불투명 참조이고, 소유 판매자의 `file_assets` 존재·검사 상태는 귀속(`so_trade_file_attach`)과 열람(`so_trade_file_open`) 때 함수가 확인한다. 이렇게 두면 `trade_link_files`는 파기 차단 조건에 걸리지 않는다. 원본 파일이 파기되면 **파기 때** 귀속 행을 `withdrawn`으로 바꾼다: 기존 `file_assets`에 새 AFTER 트리거(신규, 보안 정의자; `deleted_at`이 처음 채워지는 UPDATE와 DELETE)를 더해 같은 transaction에서 `owner_seller_id = 자산 seller_id AND owner_file_asset_id = 자산 id AND state='attached'`인 귀속 행을 `withdrawn`(revision 증가)으로, 그 귀속 행의 `issued` 허가를 `revoked`로 바꾼다. 기존 함수 본문은 바꾸지 않는다(트리거 추가). 읽을 때 판정으로 상태를 바꾸는 방식은 쓰지 않으므로 `getTradeFile` 목록에 파기된 원본이 `attached`로 남지 않는다.

### 19.27 자동 발주 전환·송금 계약 보강 (T277-111, R187, 기준판 main `0c7fb09` BR-022·BR-023)

> 변경 이력: 2026-12-21 · 데이터베이스 설계 · T277-111. 근거는 R187 교차 검토(API PR #122 `fb2d684` ↔ DB main `c9f2d19`)의 5절 1~8순위와 기획 PR #123 병합판 main `da5c61ce1b58fc822559d0f90ff93f5ded121f41`의 [BR-022](https://github.com/tom783/sellerOrder/blob/0c7fb09a09e034a7f3e5c86bdb0ca791b648da14/docs/SERVICE_SPEC.md#L352-L363)(자동 발주 전환)·[BR-023](https://github.com/tom783/sellerOrder/blob/0c7fb09a09e034a7f3e5c86bdb0ca791b648da14/docs/SERVICE_SPEC.md#L365-L377)(송금)이다. 이 절이 §19.11·§19.12·§19.15·§19.24의 같은 주제 문장과 다르면 **이 절이 우선한다**. 이름·시그니처는 **승인 전 제안**이고 schema.sql·migration·시험 고정 자료·API.md·openapi.yaml은 이 판에서 바꾸지 않는다(스키마·마이그레이션 실행 파일은 뒤 별도 작업). §19.1의 "기존 표 변경은 허용 값 추가와 NULL 허용 열 추가만" 원칙의 **예외 하나**: `suppliers.send_mode`에 값 제한 CHECK와 DEFAULT를 더한다(§19.27.1). 그 밖의 기존 표 변경은 `state_events`의 NULL 허용 새 열·CHECK 확장·인덱스 교체뿐이다(§19.27.3). 아래 줄 끝의 `[S L n]`은 main `da5c61c` SERVICE_SPEC 줄, `[Q L n]`은 같은 판 schema.sql 줄이다(schema.sql은 `c9f2d19`와 바이트가 같다).
>
> 2026-12-21 기준판 변경 2: main `dda590e3cdd18531a89c89f8dd09ef503cb82c69`(기획 PR #125)이 BR-022 ⓐ~ⓒ·BR-023 ⓓ~ⓖ를 확정했다. §19.27.2 자격·평가·오류·해소, §19.27.5 출고 확정 시각·공급가 스냅샷·조정 산식·조정 포함·완료 취소, §19.27.9를 원문 값으로 채웠다. 자동 전환 평가 함수는 **닫힌 채** 둔다(§19.27.2 개방 조건). SERVICE_SPEC 링크는 `dda590e` 줄, schema.sql 링크는 바이트가 같은 `da5c61c` 줄이다. 같은 날 근거 행 필수 트리거의 명명 진단(§19.27.2)을 더했다.
>
> 2026-12-21 기준판 변경 3·R190: main `0c7fb09a09e034a7f3e5c86bdb0ca791b648da14`(기획 PR #126)이 BR-022 요약 표 문구를 본문 "미해소 오류 차수 0건"으로 맞추고 BR-023 ⓗ를 확정했다([S L374](https://github.com/tom783/sellerOrder/blob/0c7fb09a09e034a7f3e5c86bdb0ca791b648da14/docs/SERVICE_SPEC.md#L374)). SERVICE_SPEC 링크를 `0c7fb09` 줄로 옮겼고(BR-023 조정 줄이 두 줄 늘어 373 뒤 줄이 +2), schema.sql은 `0c7fb09`와 `da5c61c`가 바이트가 같아 링크를 그대로 둔다. 개발 총괄 R190 조건 1(§19.27.5 ⓔ 원천 없음 `none` 스냅샷), ⓗ 원인 사건 키·누적 상한(§19.27.5 조정, §19.27.7 잠금 순서), 개방 조건 세 건과 개방·정지 방식(§19.27.2)을 반영했다. 같은 날 정정 2: ② 원인 키를 `cause_event_ref`로 바꾸고 원천(T277-114) 전까지 ② 경로를 닫았으며, 원인 키 재생·충돌 진단과 시험 묶음을 더했다(§19.27.5·§19.27.10).
>
> 2026-12-21 개정(head `f1e0ce4` 다음): 개발 총괄 R188 조건 1(§19.27.1 제약 절차·고정 자료 5개), 조건 2(§19.27.5·§19.27.7 쓰기 경로·잠금), 권고 두 개(§19.27.3 `aggregate_version`·인덱스 재생성 메모)와 풀스택 R189 정합(§19.27.2 직전 오류 기준 — 기준판 변경 2에서 dda590e 358행 "미해소 오류 차수 0건"으로 다시 바꿈 ·차수 모드 고정·ⓒ 추가, §19.27.4 `bank_name`, §19.27.5 조정 전부 포함·`claim_id`·ⓖ·ⓗ, §19.27.6 `voidSupplierPayoutCompletion`·계좌 판 `revision`)을 반영했다.
>
> 링크 약어: [S L n] = `https://github.com/tom783/sellerOrder/blob/0c7fb09a09e034a7f3e5c86bdb0ca791b648da14/docs/SERVICE_SPEC.md#Ln`(기준판 변경 3으로 main `0c7fb09` 줄로 옮김), [Q L n] = `https://github.com/tom783/sellerOrder/blob/da5c61ce1b58fc822559d0f90ff93f5ded121f41/packages/db/schema.sql#Ln`.

#### 19.27.1 `suppliers.send_mode` 값 집합·기본값·조사 절차 (R187 1순위)

사실: `send_mode text NOT NULL`에는 CHECK도 DEFAULT도 없다([Q L6986](https://github.com/tom783/sellerOrder/blob/da5c61ce1b58fc822559d0f90ff93f5ded121f41/packages/db/schema.sql#L6986), 같은 표 CHECK 4개는 [Q L6997-L7000](https://github.com/tom783/sellerOrder/blob/da5c61ce1b58fc822559d0f90ff93f5ded121f41/packages/db/schema.sql#L6997-L7000)). API wire는 `review`/`automatic` 두 값이다. 개발 시험 고정 자료 5개가 `send_mode`에 `'manual'`을 넣는다: `packages/db/scripts/supplier-template-test.ts:34·35`, `packages/db/scripts/verify-g09.ts:63`, `packages/db/scripts/verify-g09-upgrade.ts:57`, `packages/db/scripts/verify-r58.ts:120`, `packages/server/test/fixtures/read-provider.ts:38`(main `da5c61c` 기준 행, R188에서 `verify-g09-upgrade.ts` 추가). 운영 배포·계정은 아직 없다(openapi `servers` "실제 배포/계정 없음"). 그래서 지금 값 제한을 거는 비용이 가장 작고, 위험은 운영 데이터가 아니라 개발·검증 DB와 고정 자료에 있다.

뒤 migration 작업이 지킬 순서:

1. **조사(읽기 전용, 대상 DB마다)**: `SELECT kind, send_mode, count(*) FROM suppliers GROUP BY 1,2 ORDER BY 1,2;` 결과(대상 DB 이름·시각·행)를 그 작업의 검증 기록에 남긴다.
2. **제약 추가와 검증을 한 번에(범위 밖 값 0건일 때만)**: 1의 결과에 두 값 밖의 값이 **0건일 때만** 같은 migration에서 `ALTER TABLE suppliers ADD CONSTRAINT suppliers_send_mode_check CHECK (send_mode IN ('review','automatic'));`(곧바로 검증되는 일반 CHECK, 또는 `NOT VALID` 직후 같은 transaction의 `VALIDATE`)와 `ALTER TABLE suppliers ALTER COLUMN send_mode SET DEFAULT 'review';`를 한다.
3. **값이 있으면 멈춤**: 범위 밖 값이 1건이라도 있으면 **제약 자체를 추가하지 않고** migration을 멈추고 보고한다. `'manual'`이 "검토 후 전송"인지 "수동 전달"인지 출처가 없으므로 **뜻 확인 전 추정 변환(UPDATE)을 하지 않는다**(`'manual'`의 뜻: 미정, 원문에 없음).
   - R188 조건 1로 T277-111 카드의 "NOT VALID→VALIDATE"(범위 밖 값이 있어도 NOT VALID로 걸어 두는 안)를 **대체**했다. 이유: `NOT VALID`여도 갱신되는 행은 검사되는데, 차수·연결 변경 때마다 `so_mutation_propagate`가 `suppliers` 행의 `mutation_revision`을 UPDATE하므로([Q L1011](https://github.com/tom783/sellerOrder/blob/da5c61ce1b58fc822559d0f90ff93f5ded121f41/packages/db/schema.sql#L1011)·[Q L1021](https://github.com/tom783/sellerOrder/blob/da5c61ce1b58fc822559d0f90ff93f5ded121f41/packages/db/schema.sql#L1021)·[Q L1862](https://github.com/tom783/sellerOrder/blob/da5c61ce1b58fc822559d0f90ff93f5ded121f41/packages/db/schema.sql#L1862)·[Q L13514](https://github.com/tom783/sellerOrder/blob/da5c61ce1b58fc822559d0f90ff93f5ded121f41/packages/db/schema.sql#L13514)) `'manual'` 카드의 차수·연결 작업이 모두 23514로 실패한다.
4. **고정 자료 정리(지시)**: 위 5개 파일의 `send_mode: "manual"`·`'manual'`은 뒤 작업이 `'review'`로 고친다(제약 migration과 같은 변경에서, 고정 자료를 먼저). 이것은 시험 입력 수정이지 데이터 이관이 아니다. 같은 파일의 `delivery_channel`·`purchase_orders.mode_snapshot`·`channel_snapshot`의 `'manual'`은 이 제약 대상이 아니므로 바꾸지 않는다. 이 판은 고정 자료 파일을 고치지 않는다.

`mode_enabled_at`·`confirmed_batch_count`([Q L6987-L6988](https://github.com/tom783/sellerOrder/blob/da5c61ce1b58fc822559d0f90ff93f5ded121f41/packages/db/schema.sql#L6987-L6988))는 연결 카드의 전환 판정에 **재사용하지 않는다**(§19.27.2의 무오류 차수 수와 이중 계수 위험). BR-022로 비연결 카드는 시스템 자동 발주를 하지 않으므로([S L362](https://github.com/tom783/sellerOrder/blob/0c7fb09a09e034a7f3e5c86bdb0ca791b648da14/docs/SERVICE_SPEC.md#L362)) 두 열은 새 판정의 입력이 아니다. 열 제거는 기존 바이트·소비자 영향 확인 뒤 별도 판단이며 이 판에 없다.

#### 19.27.2 연결 카드의 전송 방식: 자격·전환·되돌림·재전환·수락/회수 (R187 2순위, BR-022)

BR-022가 §19.11의 미정(기산점·"또는" 해석·오류 정의·계수 초기화·되돌린 뒤 재전환)과 R187 기획 확인 항목 1~4를 정했다. 저장 계약은 아래와 같다.

| 신규(migration 예정) | 열·제약 |
| --- | --- |
| `auto_send_evaluations` (§19.11 대체) | seller_id(=A), supplier_id, trade_link_id, batch_id, outcome(`clean`/`error`), error_causes text[]?(⊆ {`matching`,`required_field`,`send_failed`,`supplier_rejected`}), evaluated_at, error_resolved_at?, resolved_by?(`reconfirmed`/`exceptions_closed`). PK `(seller_id,batch_id)`. CHECK: outcome=`clean` ⇔ error_causes·error_resolved_at·resolved_by NULL; outcome=`error` ⇒ `cardinality(error_causes) ≥ 1`; (error_resolved_at IS NULL) = (resolved_by IS NULL). `(seller_id,supplier_id)`→`suppliers`, `(seller_id,batch_id)`→`purchase_orders`, `(seller_id,trade_link_id)`→`trade_link_ends` 복합 FK. 그 끝 행은 side=`buyer`이고 `supplier_id`가 평가 행·차수와 같아야 함(제약 트리거). `trade_link_batches`를 참조하지 않는 이유: 그 행은 게시에 성공해야 생겨 첫 게시에 실패한 연결 차수를 담지 못함(T277-156). 추가 뒤 `error_causes`에 원인 추가와 `error_resolved_at`·`resolved_by` 한 번 채움만 허용(outcome `error`→`clean` 변경 금지: 해소돼도 무오류로 세지 않음) |
| `auto_send_eligibilities` (신규) | seller_id, trade_link_id, supplier_id, eligible_at, basis(`period`/`clean_batches`), clean_batch_count int≥1, first_posted_at. PK `(seller_id,trade_link_id)` — 연결당 한 번. 추가 전용. 판정 함수만 삽입 |
| `auto_send_conversions` (§19.11 대체) | id, seller_id, supplier_id, trade_link_id, actor_type(`system`/`owner`), actor_user_id?, basis(`period`/`clean_batches`/`owner_reenabled`), clean_batch_count, converted_at, reverted_at?, reverted_by_user_id?, ended_at?, end_reason?(`link_revoked`). CHECK: actor_type=`system` ⇔ actor_user_id NULL ∧ basis∈{`period`,`clean_batches`}; actor_type=`owner` ⇔ actor_user_id NOT NULL ∧ basis=`owner_reenabled`; (reverted_at IS NULL) = (reverted_by_user_id IS NULL); (ended_at IS NULL) = (end_reason IS NULL); `num_nonnulls(reverted_at, ended_at) ≤ 1`. `(seller_id,trade_link_id)`→`auto_send_eligibilities` 복합 FK(모든 전환은 그 연결의 자격 행이 있어야 함). 부분 UNIQUE ① `(seller_id,trade_link_id) WHERE reverted_at IS NULL AND ended_at IS NULL` — 연결당 미종료 전환 1개, ② `(seller_id,trade_link_id) WHERE actor_type='system'` — 연결당 시스템 전환 1번 |

**평가 행**([S L359](https://github.com/tom783/sellerOrder/blob/0c7fb09a09e034a7f3e5c86bdb0ca791b648da14/docs/SERVICE_SPEC.md#L359)): 그 연결의 차수마다 최대 한 행이다. 게시된 차수와 함께 **첫 게시에 실패해 `trade_link_batches` 행이 없는 차수**도 담는다(T277-156). 미가입 공급처의 차수와, 보내기 전에 연결이 끊긴 차수(`link_inactive`)는 전송 실패로도 무오류로도 세지 않는다. 뒤의 것은 연결을 회수하면 자격과 횟수를 물려주지 않는다는 BR-022가 근거다. ① 그 차수에 오류 원인 4종 중 하나가 처음 생기는 transaction에서 outcome=`error` 행을 넣고(이미 있으면 `error_causes`에 원인을 더함), ② 오류 행 없이 공급 측 `확인완료`(TRN-PO-11·13)에 이른 transaction에서 outcome=`clean` 행을 넣는다. `clean`은 `trade_link_batches` 행이 있는 차수에만 넣고, 그 차수에 `post_failed`인 TRN-PO-07 사건이 한 번이라도 있으면 넣지 않는다. 다시 보내 `확인완료`되어도 무오류로 세지 않는다. 오류 원인 4종의 저장 대응:

| 원인(원문) | `error_causes` 값 | 저장 사건 |
| --- | --- | --- |
| ① 매칭 오류(미매칭·재확인 필요로 주문 제외·예외, BR-007) | `matching` | 그 차수 생성·검토·게시 시점에 그 차수(또는 차수 줄의 주문 줄·이행)에 귀속돼 열린 매칭·재확인 필요 원인 `exceptions` 행 |
| ② 필수값 오류(필수 배송 정보·양식 필수 칸 누락, BR-019) | `required_field` | 같은 귀속의 필수값 원인 `exceptions` 행 |
| ③ 전송 실패 | `send_failed` | 연결 차수(`channel_snapshot='trade_link'`)의 `transition_id='TRN-PO-07'`이고 `reason_code='post_failed'`인 `state_events` 행(§23.8). 첫 게시도 포함. 횟수도 이 조건으로 센다. `to_state='전달실패'`로 세면 TRN-PO-33까지 들어간다. `manual`로 확정한 뒤 연결이 생겨 다시 보내는 차수는 정하지 않았다(§23.8) |
| ④ 공급사 거부/오류 | `supplier_rejected` | B의 줄 회신 `out_of_stock`(품절·출고 불가, §19.29.1. 뒤에 "보낼 수 있어요"로 고쳐도 오류 차수였다는 것은 그대로다), 또는 확인 기한(기본 120분, DEC-010. 쉬는 날은 §27.7) 안 무응답 예외(TRN-PO-12) |

`exceptions.kind` 값과 원인 코드의 1:1 대응표는 P3 구현이 현행 `kind` 목록에서 만들고 시험으로 고정한다. 원문에 없는 `kind`를 오류로 세지 않는다.

**오류 차수 해소**([S L360](https://github.com/tom783/sellerOrder/blob/0c7fb09a09e034a7f3e5c86bdb0ca791b648da14/docs/SERVICE_SPEC.md#L360)): 다음 두 사건 중 먼저 일어난 transaction이 그 오류 행의 `error_resolved_at`·`resolved_by`를 채운다. ① 그 차수가 재전송돼 `확인완료`에 이름(`reconfirmed`). ② 그 차수에 귀속된 예외가 모두 `해결됨`·`자동해소됨`(재배정·차수 취소 포함)이 되어 열린 예외가 0건이 됨(`exceptions_closed`). 해소는 보류 해제 조건일 뿐이고 그 차수를 무오류 수에 더하지 않는다.

**자격 판정**([S L357](https://github.com/tom783/sellerOrder/blob/0c7fb09a09e034a7f3e5c86bdb0ca791b648da14/docs/SERVICE_SPEC.md#L357)·[S L358](https://github.com/tom783/sellerOrder/blob/0c7fb09a09e034a7f3e5c86bdb0ca791b648da14/docs/SERVICE_SPEC.md#L358)): 기준은 그 **활성 연결**의 행만 센다. `first_posted_at` = 그 연결의 `trade_link_batches.posted_at` 최소값(정상 게시만 행이 생김, §19.4. 첫 게시에 실패한 차수는 이 시각을 만들지 않음), `clean` = 그 연결의 outcome=`clean` 행 수(오류가 나도 0으로 되돌리지 않음). 자격 = ① `first_posted_at + interval '336 hours' ≤ 판정 시각 ∧ clean ≥ 1` 또는 ② `clean ≥ 20` 중 먼저 성립한 쪽이다. 단 그 연결에 **미해소 오류 행(`outcome='error' ∧ error_resolved_at IS NULL`)이 1건이라도 있으면 보류**한다(원문 "자격 충족과 미해소 오류 차수 0건을 확인"). 이 줄은 R189 정합에서 "직전 오류 차수"로 좁혔던 것을 dda590e 원문대로 되돌린 것이다. 첫 게시가 없으면 ①은 성립하지 않는다. **판정 시점은 사건 기반**이다: (가) 차수가 `확인완료`되는 transaction, (나) 다음 발주 차수를 만드는 transaction. 별도 타이머는 없다. 따라서 새 사건이 없으면 336시간이 지나도 그 순간 전환하지 않고, 다음 확인완료나 다음 차수 생성 때 판정한다. 성립하면 같은 transaction에서 `auto_send_eligibilities` 행을 넣고, **그 연결에 시스템 전환 행이 아직 없고 카드가 `review`이면** 시스템 전환 행·`send_mode='automatic'`·`state_events`(§19.27.3)를 함께 남긴다. (나)에서 전환되면 그 차수부터 자동이다(차수 생성 때 `mode_snapshot` 고정). 판정 시각은 DB 시각(`clock_timestamp()`)이다.

**상태: 평가 함수 닫힘.** 개방은 이 판으로 개발 총괄 등급 2를 받은 뒤다. 위 평가 행 쓰기, 해소 채움, 자격 판정, 시스템 전환은 모두 구현만 하고 호출 경로를 열지 않는다. **개방 조건**: 다음이 모두 확인되면 연다.
- 원인 4종 ↔ `exceptions.kind`·전이 대응표가 실제 `kind` 목록과 맞는다(빠진 kind 0, 원문에 없는 kind 0).
- 해소 두 사건이 실제 PostgreSQL 17 시험에서 오류 행을 정확히 한 번 채운다.
- 336시간 경계(직전·직후), 원인 중복, 미해소 1건 보류, 해소 뒤 비가산, 재연결 비승계, 두 판정 시점 경합(확인완료와 다음 차수 생성 동시)을 시험한다.
- 근거 행 필수 트리거와 명명 진단(아래)이 같은 시험에서 통과한다.
- 연결 회수·수락과 평가가 동시에 돌 때 회수된 연결에 전환 행이 생기지 않는다. 평가는 그 연결 행을 잠근 뒤 `state='active'`를 다시 읽고, 회수 transaction이 먼저 끝났으면 쓰지 않는다. 회수가 나중이면 같은 transaction에서 `ended_at`·`review`로 닫는다(위 회수 문단). 시험: 회수·수락·평가를 서로 다른 세션에서 동시에 돌려 회수된 연결의 미종료 전환 행 0건, 새 연결이 옛 연결 행을 승계하지 않음.
- 다음 차수 생성 때 전환되면 그 차수의 `mode_snapshot`이 `automatic`으로 고정되고, 이미 열린 차수는 생성 때 모드를 그대로 유지한다(아래 읽기 해석). 시험: 전환 전에 만든 열린 차수의 `mode_snapshot` 불변, 전환한 transaction이 만든 차수부터 `automatic`.
- 여는 행위와 정지 스위치(DB 제안, 기존 관례를 따름): 이 계약의 기존 닫힌 기능은 런타임 플래그가 아니라 **함수 본문과 EXECUTE 권한**으로 닫고 연다(§10.5 `so_purge_record` 항상 `55000`, private primitive에 앱 EXECUTE 없음, §19.26 `so_trade_internal_*` 앱 EXECUTE 회수). 같은 방식으로, 평가 진입 함수(예: `so_auto_send_evaluate(p_link uuid, p_batch uuid, p_point text)`, 보안 정의자, 앱·`PUBLIC` EXECUTE 없음)를 확인완료·차수 생성 함수가 부르도록 두되, 닫힌 판의 본문은 **아무것도 쓰지 않고 돌아오는 no-op**이다(`55000`을 던지면 부르는 확인완료·차수 생성까지 롤백되므로 쓰지 않는다). **연다** = 새 migration이 이 함수 본문을 평가 본문으로 `CREATE OR REPLACE`한다. **정지** = 다시 no-op 본문으로 바꾸는 migration(roll-forward)이다. 단계는 둘이다: 1단 정지는 시스템 전환(카드 `automatic` 쓰기·전환 행)만 빼고 평가 행·해소·자격 행 기록은 계속한다(무오류 수가 비지 않음). 2단 정지는 전부 no-op이다. 2단 정지 동안 끝난 차수는 평가 행이 없으므로 다시 열 때 무오류 수에 들어가지 않는다(지어내지 않음, 전환이 늦어지는 쪽으로만 틀림). 정지는 이미 `automatic`인 카드를 되돌리지 않는다. 판매자 수동 되돌림은 언제나 된다.
- 개발 총괄 등급 2 승인이 있다. 실제 개방은 P3 migration PR에서 위 시험이 통과한 뒤 그 PR의 등급 2로 판정한다(R190 질문 2 승인). 그 P3 PR에는 **개방 전 호출 경로가 닫혀 있음을 확인하는 음성 시험**을 넣는다: 닫힌 본문일 때 확인완료·차수 생성을 돌려도 평가·자격·전환 행 0건, 카드 `send_mode` 불변, 앱 역할의 평가 함수 직접 호출 `42501`.

**수동 되돌림·재전환**([S L361](https://github.com/tom783/sellerOrder/blob/0c7fb09a09e034a7f3e5c86bdb0ca791b648da14/docs/SERVICE_SPEC.md#L361)):

- `automatic → review`는 **언제나 허용**한다. 같은 transaction에서 미종료 전환 행에 `reverted_at`·`reverted_by_user_id`를 채우고 사건을 남긴다. 부분 UNIQUE ②가 있으므로 시스템은 그 연결을 다시 덮어쓰지 않는다.
- `review → automatic` 수동 전환은 그 활성 연결에 `auto_send_eligibilities` 행이 있을 때만 된다. 같은 transaction에 actor_type=`owner`, basis=`owner_reenabled` 전환 행을 넣는다(자격 행 FK가 근거). 자격 행이 없으면 거부한다(자격 미달 우회 차단).

**근거 행 필수 트리거**(신규, `DEFERRABLE INITIALLY DEFERRED` 제약 트리거; `suppliers`의 `send_mode` 변경, `trade_link_ends` 삽입·종료, `auto_send_conversions` 삽입·갱신에 건다). 커밋 시점 불변식: **활성 buyer 끝(`trade_link_ends.side='buyer' ∧ ended_at IS NULL`)이 있는 카드는 `send_mode='automatic'` ⇔ 그 연결의 미종료 전환 행 존재.** 그래서 근거 없는 수동 automatic, 되돌림 기록 없는 review, 수락 때 automatic 승계가 모두 커밋에서 거부된다. 되돌림(automatic→review)은 전환 행 종료와 함께라면 항상 통과한다. 활성 끝이 없는 카드(비연결·물류사·자기 출고)에는 이 트리거가 값을 막지 않는다.

**명명 진단 계약**(DB 제안, P3 구현이 이 이름을 그대로 쓴다. 바꾸면 계약 변경이다): 위 트리거의 가드 함수는 `so_supplier_send_mode_basis()`다. 기존 선례처럼([Q L162](https://github.com/tom783/sellerOrder/blob/da5c61ce1b58fc822559d0f90ff93f5ded121f41/packages/db/schema.sql#L162), `RAISE EXCEPTION … USING ERRCODE='40001', CONSTRAINT='so_mutation_cas'`) RAISE의 `CONSTRAINT`·`TABLE`·`SCHEMA` 필드로 안정 식별자를 낸다. 진단은 둘이다.

| 진단 | 조건 | SQLSTATE·필드 | API 처리 |
| --- | --- | --- | --- |
| (가) | 활성 buyer 끝이 있는 카드가 `send_mode='automatic'`인데 그 연결의 미종료 전환 행이 없음 | `ERRCODE='23514'`, `CONSTRAINT='supplier_send_mode_automatic_basis'`, `TABLE='suppliers'`, `SCHEMA='public'` | 아래 식별 조건을 모두 충족할 때만 409 `INVALID_TRANSITION`(retryable=false)으로 바꿀 수 있는 유일한 진단 |
| (나) | 활성 연결 카드가 automatic이 아닌데 미종료 전환 행이 남음(되돌림·회수가 전환 행을 닫지 않은 서버 순서 오류) | `ERRCODE='23514'`, `CONSTRAINT='supplier_send_mode_open_conversion'`, `TABLE='suppliers'`, `SCHEMA='public'` | 바꾸지 않는다. 공통 서버 오류 |

- MESSAGE·DETAIL·HINT 문자열은 식별에 쓰지 않는다(사람용). 비밀·계좌·개인정보를 넣지 않는다.
- **API 식별 조건**(모두 충족할 때만 변환): SQLSTATE `23514` ∧ constraint 필드가 정확히 `supplier_send_mode_automatic_basis` ∧ 그 요청이 `updateSupplier`로 `send_mode`를 `automatic`으로 바꾼 경우. node-postgres 기준 `err.code`·`err.constraint`·`err.table`(프로토콜 필드 `C`·`n`·`t`)이다. 다른 23514나 다른 이름은 변환하지 않는다.
- **시점과 롤백 경계**: 제약 트리거가 `DEFERRABLE INITIALLY DEFERRED`라 오류는 `COMMIT` 문(또는 `SET CONSTRAINTS … IMMEDIATE`를 쓴 지점)에서 난다. PostgreSQL이 그 transaction 전체를 롤백하므로 같은 transaction의 카드 다른 열 변경·전환/되돌림 행·`state_events`·성공 `command_receipts`는 하나도 남지 않는다(§6.1 "실패는 receipt까지 rollback" 관례와 같음). 실패 receipt를 남길지는 §6.1 관례를 따르며 다른 transaction이다.
- **기본 경로**: API는 카드 잠금 뒤 자격(`auto_send_eligibilities` 행 유무)을 먼저 검사해 커밋 전에 409를 낸다. DB 진단은 우회·경쟁 상황의 마지막 방어다(API PR #122 `c35173a` API.md 1789행 방향과 같음).
- **적용 범위**: 이 가드는 활성 buyer 끝이 있는 연결 카드에만 적용된다. 비연결 카드의 `automatic` 값은 DB가 거부하지 않는다(BR-022: 무인 전송 안 함, 아래 fail-closed 읽기). 비연결 카드에 `automatic` 저장을 막을지는 API가 판단한다.

**연결 수락**([S L354](https://github.com/tom783/sellerOrder/blob/0c7fb09a09e034a7f3e5c86bdb0ca791b648da14/docs/SERVICE_SPEC.md#L354)): 수락 transaction(§19.3)이 A 카드의 `send_mode`가 `review`가 아니면 `review`로 바꾸고 사건을 남긴다. 새 연결 ID에는 평가·자격·전환 행이 없으므로 확인 기간·차수가 새로 시작한다.

**연결 회수**([S L355](https://github.com/tom783/sellerOrder/blob/0c7fb09a09e034a7f3e5c86bdb0ca791b648da14/docs/SERVICE_SPEC.md#L355)): 회수 transaction(§19.3, 같은 잠금 순서)이 그 연결의 미종료 전환 행에 `ended_at`·`end_reason='link_revoked'`를 채우고(판매자 되돌림 `reverted_at`과 구분), A 카드 `send_mode`를 `review`로 바꾸고 사건을 남긴다. 재연결은 새 연결 ID라 지난 연결의 자격·차수 수를 승계하지 않는다(모든 판정이 연결 ID로 묶임).

**읽기 해석(fail-closed)**: 실효 방식은 **차수를 만들 때** 판정해 기존 `purchase_orders.mode_snapshot`([Q L6047](https://github.com/tom783/sellerOrder/blob/da5c61ce1b58fc822559d0f90ff93f5ded121f41/packages/db/schema.sql#L6047))에 고정하고, 이미 열린 차수는 그 값을 유지한다(기획 원장 BR-022 `applicability.in_flight` "이미 생성·열려 있는 차수는 생성 시점의 전송 모드를 유지"). 회수 뒤 열린 차수의 게시는 연결이 `활성`이 아니므로 전달실패로 간다(§19.9, 권한 없는 새 효과 없음). 차수 생성 때의 실효 방식은 `send_mode='automatic' ∧ 활성 buyer 끝 있음 ∧ 그 연결의 미종료 전환 행 있음`일 때만 자동이고, 그 밖은 모두 검토 후 전송이다. 비연결 카드의 `automatic`은 값으로 보존하되 무인 전송하지 않는다(기본 발주 파일 내려받기 대기, [S L362](https://github.com/tom783/sellerOrder/blob/0c7fb09a09e034a7f3e5c86bdb0ca791b648da14/docs/SERVICE_SPEC.md#L362)). 화면용 파생 표시 `legacy_manual_automatic`(= `send_mode='automatic'` ∧ 위 자동 조건 불충족)을 둔다. 근거 없는 automatic에 전환 행을 지어내는 backfill은 하지 않는다. `trade_link_ends`는 신규 표라 migration 시점에 활성 연결 카드가 없으므로, 위 트리거가 생긴 뒤에는 연결 카드의 근거 없는 automatic이 새로 생기지 않는다. 읽기 해석은 그 앞의 비연결 값과 결함 방어용이다.

BR-022에서 원문이 정하지 않아 남은 것: 없음(ⓐ~ⓒ는 dda590e로 확정, 위 본문). 대응표 작성은 정책이 아니라 P3 구현 확인이다.

#### 19.27.3 `state_events` 대상 확장: CHECK와 `state_event_version_once`를 함께 (R187 3순위)

현행 정확히 한 대상 CHECK는 12개 열을 센다([Q L6864](https://github.com/tom783/sellerOrder/blob/da5c61ce1b58fc822559d0f90ff93f5ded121f41/packages/db/schema.sql#L6864)). 같은 12개 열을 같은 순서로 `COALESCE`하는 유일 인덱스 `state_event_version_once`가 사건 판(`aggregate_version`) 중복을 막는다([Q L11848](https://github.com/tom783/sellerOrder/blob/da5c61ce1b58fc822559d0f90ff93f5ded121f41/packages/db/schema.sql#L11848), 최초 migration `20261213133000_initial.sql:2261`). §19 전체에서 새 대상 열은 네 개다: `trade_link_end_id`(§19.14), `trade_link_invite_id`(§19.29.5, domain `trade_link_invite`), `supplier_id`(§19.11·§19.27.2, domain `supplier_send_mode`), `payout_settlement_id`(§19.12·§19.27.6, domain `payout_settlement`).

- **한 migration에서** 네 열을 NULL 허용 uuid로 더하고, `(seller_id,<열>)` 복합 FK를 각 부모(`trade_link_ends`·`trade_link_invites`·`suppliers`·`payout_settlements`)에 건다.
- `state_events_check`를 `num_nonnulls(<기존 12개>, trade_link_end_id, trade_link_invite_id, supplier_id, payout_settlement_id) = 1`로 바꾼다. 기존 행은 새 열이 모두 NULL이라 그대로 만족한다. 같은 transaction에서 옛 CHECK를 지우고 새 CHECK를 더한다.
- `state_event_version_once`의 `COALESCE` 목록도 **같은 네 열을 같은 순서로** 끝에 더해 다시 만든다. 새 인덱스를 먼저 만들고(임시 이름) 옛 인덱스를 지운 뒤 이름을 `state_event_version_once`로 바꿔 공백 시간을 두지 않는다. 마이그레이션 메모(R188 권고): 배포 데이터가 없는 지금은 일반 `CREATE UNIQUE INDEX`로 충분하다. 배포 데이터가 생긴 뒤에 실행하면 `CREATE UNIQUE INDEX CONCURRENTLY`(transaction 밖, 실패 시 INVALID 인덱스 정리 뒤 재시도)로 만들거나, `state_events` 쓰기 정지 시간을 잡고 일반 생성으로 한다. CHECK 교체는 그와 별도 transaction이다. CHECK만 넓히고 인덱스를 두면 새 대상 사건은 `COALESCE`가 NULL이 되어 판 중복 방지가 걸리지 않는다.
- **이 함수의 식과 시험의 목록도 함께 고친다.** `so_state_event_required`의 `COALESCE` 식에도 같은 네 열을 같은 순서로 더하고, `verify-state-event-index.ts`의 대상 열 목록과 trigger 목록을 고친다(T277-245, §27.11). 그 시험은 색인, 함수, CHECK, 표의 열, trigger 가운데 하나만 바뀌어도 실패한다. 어긋났을 때의 결과는 둘로 나뉜다.
  - **새 열을 함수 식에서 빠뜨림:** 새 열을 쓰는 domain의 부모 표에 이 함수의 trigger를 걸었으면 **맞는 저장까지 모두 23514로 거부된다.** 새 열만 채운 사건은 함수의 `COALESCE`가 NULL이기 때문이다. 기존 domain은 결과가 같지만 색인을 타지 못해, 상태를 바꿀 때마다 그 판매자의 사건을 다시 훑어 느려진다.
  - **열은 같고 순서만 어긋남:** 모든 domain에서 결과는 같고 느려지기만 한다.
- **시험이 읽는 본문과 제외 목록도 고친다.**
  - `state-event-fixture.ts`의 `body("뒤")`는 "뒤"의 본문을 `20261225030000_state_event_index.sql`에서 읽는다. 뒤 migration이 이 함수를 다시 고치면 `verify-state-event-index.ts`가 옛 본문을 "뒤"로 되돌려 놓으므로, "뒤"는 새 migration의 본문을 읽게 고친다. "전"의 본문과 `verify-state-event-index-upgrade.ts`는 T277-245의 판을 보는 것이라 그 파일을 계속 읽는다.
  - `verify-state-event-index.ts`의 `pins`는 `state_events`의 uuid 열에서 `id`, `seller_id`, `actor_id`, `correlation_id`를 뺀 나머지를 모두 대상 열로 본다. 대상이 아닌 uuid 열을 더할 때는 이 제외 목록에도 더한다. 계획에 있는 것은 `actor_trade_link_id`와 `actor_seller_id`다(§19.29.4).
- 시험: 네 새 domain 각각 같은 대상·같은 `aggregate_version` 두 번째 삽입이 23505로 거부되는지, 두 대상 동시 지정이 23514로 거부되는지.
- `aggregate_version` 원천: `trade_link_invite`는 초대 행 `version`(만든 사건이 1). `payout_settlement`는 정산 행 `version`(§19.27.7). `supplier_send_mode`는 **NULL로 두지 않고**(NULL이면 그 domain의 판 중복 방지가 빠짐, R188 권고) `send_mode`를 바꾼 뒤의 `suppliers.mutation_revision` 값을 쓴다. `send_mode`는 `z_mutation_propagate` 열 목록에 있어([Q L13514](https://github.com/tom783/sellerOrder/blob/da5c61ce1b58fc822559d0f90ff93f5ded121f41/packages/db/schema.sql#L13514)) 바뀔 때마다 그 카드의 판이 `so_mutation_next`로 올라가므로([Q L1862](https://github.com/tom783/sellerOrder/blob/da5c61ce1b58fc822559d0f90ff93f5ded121f41/packages/db/schema.sql#L1862)) 카드 안에서 단조 증가한다. 한 transaction에서 한 카드에 `supplier_send_mode` 사건은 하나만 남긴다. 구현 작업은 send_mode 변경 뒤 값이 실제로 올라가는지 시험으로 확인하고, 안 올라가면 다른 원천을 정하기 전 사건 쓰기를 열지 않는다.

#### 19.27.4 송금 계좌: 추가 전용 판 행·키 참조·마스킹 (R187 4순위, BR-023)

BR-023이 계좌 등록 주체(판매자가 자기 카드에 등록·수정, 공급 측은 덮어쓰지 못함)와 암호화 범위(계좌번호·예금주명 암호화, 은행명만 평문, 표시는 은행명+끝 4자리)를 정했다([S L367-L368](https://github.com/tom783/sellerOrder/blob/0c7fb09a09e034a7f3e5c86bdb0ca791b648da14/docs/SERVICE_SPEC.md#L367-L368)). §19.12의 `supplier_payout_accounts`를 다음으로 바꾼다.

| 신규(migration 예정) | 열·제약 |
| --- | --- |
| `supplier_payout_accounts` (판 행) | id, seller_id(=A), supplier_id, revision int≥1, bank_name text(평문, `length>0`; 원문 "은행명만 평문", R189에서 `bank_code` 제안을 원문·API `bankName`에 맞춤), encrypted_account_number bytea, encrypted_holder_name bytea, key_reference text NOT NULL, account_last4 text, created_at, created_by_user_id, retired_at?. CHECK: `octet_length(encrypted_*) > 0`, `length(key_reference) > 0`, `account_last4 ~ '^[0-9]{4}$'`. `UNIQUE(seller_id,id)`, `UNIQUE(seller_id,supplier_id,id)`, `UNIQUE(seller_id,supplier_id,revision)`, 카드당 현재 판 1개 부분 UNIQUE `(seller_id,supplier_id) WHERE retired_at IS NULL`. `(seller_id,supplier_id)`→`suppliers` 복합 FK |
| `payout_account_reveals` (신규, 원문 열람 감사) | id, seller_id, supplier_id, account_id, viewer_user_id, occurred_at. `(seller_id,supplier_id,account_id)`→계좌 판 복합 FK. 추가 전용(UPDATE/DELETE 권한 없음). 원문 비저장 |

- **추가 전용 판**: 계좌 변경 = 새 판 행(revision+1) 삽입 + 이전 판 `retired_at` 채움을 한 transaction에서 한다. 판 행의 은행·암호문·`account_last4`는 바꾸지 않는다(UPDATE는 `retired_at` NULL→값 한 번만, 트리거). 쓰는 주체는 A 대표뿐이다. B가 제안한 계좌를 저장하는 표는 이 판에 없다(원문은 "판매자가 확인·채택해 저장한 계좌만 기준"이므로 채택 = A의 새 판 행 삽입이다. 제안 공유 기능 자체의 저장은 원문이 정하지 않아 정의하지 않는다).
- **키 참조**: `key_reference`는 기존 역할 분리 암호화 표 `supplier_contacts`와 같은 형태다(`key_reference text NOT NULL` + `length>0` CHECK, 암호문 `bytea` + `octet_length>0`, [Q L6902-L6913](https://github.com/tom783/sellerOrder/blob/da5c61ce1b58fc822559d0f90ff93f5ded121f41/packages/db/schema.sql#L6902-L6913)). 두 암호문 열은 같은 판 행의 같은 키 참조를 쓴다. 키 교체·재암호화 절차는 기존 표와 같고 새로 만들지 않는다.
- **마스킹 표시**: 일반 DTO·목록·로그·오류는 `bank_name`·`account_last4`·`revision`만 읽는다. 복호화하지 않는다. 예금주명은 일반 경로에 나가지 않는다(원문은 "은행명 + 계좌 끝 4자리"만 노출).
- **원문 열람**: 현재 판매자 대표 본인(`so_is_seller_representative`, §19.26.8)이 명시적으로 요청할 때만 보안 정의자 함수가 복호화해 돌려주고, 같은 transaction에서 `payout_account_reveals` 행을 남긴다([S L368](https://github.com/tom783/sellerOrder/blob/0c7fb09a09e034a7f3e5c86bdb0ca791b648da14/docs/SERVICE_SPEC.md#L368)). 응답 `no-store`는 API 책임이다. 보존 기간은 송금 정산과 같은 미정(§19.24)이다.
- **정산 고정**: `payout_settlements.account_snapshot_id`의 대상 표는 **`supplier_payout_accounts`(판 행)** 이다. FK `(seller_id,supplier_id,account_snapshot_id)`→`(seller_id,supplier_id,id)`로 같은 카드의 판만 가리킨다. 완료 묶음이 가리키는 판 행은 지울 수 없다(FK RESTRICT). 계좌가 바뀌어도 완료 묶음은 그때 판을 계속 가리킨다.

#### 19.27.5 금액 근거·미상 금액·합계 (R187 5순위, BR-023)

원문: 지급 대상 기준 시각 = 출고 확정 시각(송장 확정·발송 처리 완료, KST), 금액 = 발주 게시/생성 시점 공급가 스냅샷 × 확정 수량, 미상 줄은 0원으로 더하지 않고 "확인된 합계 ○원 + 금액 미상 n건"으로 표시, 미상 줄이 든 묶음은 완료 불가(미상 줄을 빼고 확인된 줄만 완료 가능), 합계 0원 이하이면 완료 불가([S L369-L375](https://github.com/tom783/sellerOrder/blob/0c7fb09a09e034a7f3e5c86bdb0ca791b648da14/docs/SERVICE_SPEC.md#L369-L375)). 확정 수량은 내 판매 옵션 수량이다(R466, §16.5): 연결 배수 2, 공급가 9,000원, 판매처 주문 1개면 9,000 × 2 = 18,000원이다. 미상을 0으로 쓰지 않는 것은 핵심 가치(상품이 기준, 미상은 미상으로)와 BR-018의 저장 근거다.

정산 행(`payout_settlement_lines`, §19.12 대체) 열: seller_id, id, settlement_id, po_line_id, basis_at(출고 확정 시각, 아래 ⓓ), quantity int>0(확정 수량, 내 판매 옵션 단위. §16.5), amount_state(`known`/`unknown`), unit_cost_krw bigint?, amount_krw bigint?, included_at, released_at?, release_reason?(`voided`). 금액 근거는 같은 `po_line_id`의 `po_line_cost_snapshots` 행(아래 ⓔ)이며 `(seller_id,po_line_id)` 복합 FK로 가리킨다. CHECK:

- amount_state=`known` ⇔ `unit_cost_krw IS NOT NULL ∧ unit_cost_krw ≥ 0 ∧ amount_krw = unit_cost_krw * quantity`(값은 스냅샷 행의 단가·확정 수량을 복사)
- amount_state=`unknown` ⇔ `unit_cost_krw IS NULL ∧ amount_krw IS NULL`(0을 쓰지 않음)
- (released_at IS NULL) = (release_reason IS NULL)

미상 원천: 스냅샷 행의 단가가 `null`이면 미상이다(원문 "미입력이면 null(금액 미상)", [S L371](https://github.com/tom783/sellerOrder/blob/0c7fb09a09e034a7f3e5c86bdb0ca791b648da14/docs/SERVICE_SPEC.md#L371)). 원천이 없는 줄도 스냅샷 행은 있다: source=`none`이고 단가·줄 금액·`cost_version_id`가 모두 NULL인 행이다(아래 ⓔ). 그래서 후보 줄마다 정산 줄의 `(seller_id,po_line_id)` 복합 FK 대상이 항상 있고, 미상 줄은 이 `none` 행을 가리키는 `unknown` 줄로 후보에 들어간다. 완료 묶음에는 `known` 줄만 있으므로 완료 줄은 모두 단가가 확정된 스냅샷 행을 가리킨다. f1e0ce4의 "known ⇒ `cost_version_id NOT NULL`"은 dda590e로 바뀌었다: B2B 합의 공급가는 `option_cost_versions` 판이 아닐 수 있으므로 출처는 스냅샷 행의 `source`·`cost_version_id?`로 남긴다.

정산(`payout_settlements`, §19.12 대체) 열: id, seller_id, supplier_id, trade_link_id?, state(`집계중`/`송금완료`/`완료취소`), version bigint≥1, known_subtotal_krw bigint, unknown_line_count int≥0, adjustment_total_krw bigint, total_krw bigint?, account_snapshot_id?, completed_at?, completed_by_user_id?, voided_at?, voided_by_user_id?, void_reason?. CHECK:

- state=`집계중` ⇒ `total_krw IS NULL ∧ account_snapshot_id IS NULL ∧ completed_at IS NULL ∧ voided_at IS NULL`. 화면 값은 `known_subtotal_krw + adjustment_total_krw`(0 이하이면 이월 잔액)와 `unknown_line_count`로 표현한다. 합계를 하나의 숫자로 지어내지 않는다.
- state∈{`송금완료`,`완료취소`} ⇒ `unknown_line_count = 0 ∧ total_krw IS NOT NULL ∧ total_krw = known_subtotal_krw + adjustment_total_krw ∧ total_krw > 0 ∧ account_snapshot_id·completed_at·completed_by_user_id NOT NULL`.
- state=`완료취소` ⇔ `voided_at·voided_by_user_id·void_reason NOT NULL`(사유 `length>0`).
- `known_subtotal_krw`·`unknown_line_count`·`adjustment_total_krw`는 같은 묶음의 미해제(`released_at IS NULL`) 줄·조정 행의 합·수와 같다. 다른 행에 걸친 등식이라 CHECK로 못 걸므로, 줄·조정 행을 바꾸는 트리거가 같은 transaction에서 부모 행을 갱신하고 DB 시험이 등식을 대조한다. 이 트리거는 **이미 잠긴 부모만 갱신한다**: 줄·조정 행 쓰기는 집계중 묶음을 먼저 잠그는 함수로만 하고(§19.27.7 잠금 순서, R188 조건 2), 부모가 잠겨 있지 않은 쓰기는 거부한다.

상태 이름 `집계중`/`송금완료`/`완료취소`는 DB 제안이며 원문 표기 `voided`(완료 취소)에 대응한다. 기획 BEH 추가 때 이름을 맞춘다(§19.1).

조정(`payout_adjustments`, §19.12 대체) 열: id, seller_id, supplier_id, settlement_id, kind(`post_completion_reversal`), po_line_id, order_item_id(원 주문줄), source_settlement_id(원 송금 완료 묶음), cause_kind(`claim`/`order_cancel_confirmed`/`order_return_confirmed`), claim_id?, cause_event_ref text?(클레임 없는 원인 사건 참조, 재고 `source_event_key`와 같은 성격), reversed_quantity int>0, unit_cost_krw bigint≥0, amount_krw bigint<0, reason, created_at, released_at?, release_reason?(`voided`). `po_line_id`·`order_item_id`·`source_settlement_id`는 NOT NULL이다(원문 "원 발주 줄(및 원 주문줄·원 송금 완료 참조)은 필수", [S L374](https://github.com/tom783/sellerOrder/blob/0c7fb09a09e034a7f3e5c86bdb0ca791b648da14/docs/SERVICE_SPEC.md#L374)). 복합 FK: `(seller_id,po_line_id)`→`po_lines`, `(seller_id,order_item_id)`→`order_items`, `(seller_id,source_settlement_id)`→`payout_settlements`, `(seller_id,claim_id)`→`claims`. `order_item_id`는 그 발주 줄의 주문줄과 같고, `claim_id`가 있으면 `claims.order_item_id`가 같은 주문줄이다(생성 함수가 복사·확인). CHECK:

- `amount_krw = -(unit_cost_krw * reversed_quantity)`. `reversed_quantity`는 단가와 같은 단위다. 판매처가 센 취소·반품 수에는 그 발주 줄의 `mapping_multiplier`를 곱하고, 이미 내 판매 옵션을 센 수는 그대로 쓴다. `unit_cost_krw`는 원 발주 줄 스냅샷 단가와 같아야 한다(생성 함수가 복사).
- 원인 구분(ⓗ ①·②): `(cause_kind = 'claim') = (claim_id IS NOT NULL)`, `(cause_kind <> 'claim') = (cause_event_ref IS NOT NULL ∧ length(cause_event_ref) > 0)`. 클레임이 없는 사후 취소·환불은 `claim_id` NULL, `order_cancel_confirmed`/`order_return_confirmed`, 그 확정 사건의 `cause_event_ref`로 남는다.
- (released_at IS NULL) = (release_reason IS NULL)

원문([S L373-L375](https://github.com/tom783/sellerOrder/blob/0c7fb09a09e034a7f3e5c86bdb0ca791b648da14/docs/SERVICE_SPEC.md#L373-L375)): 완료 전 출고 취소·반품 환불 확정은 후보에서 즉시 차감·제외한다(줄 수량 갱신 또는 줄 삭제, 집계중 묶음 안에서만). 완료 뒤 전량·부분 취소·반품은 원 스냅샷을 고치지 않고 **`-(원 발주 줄 고정 단가 × 취소/반품 확정 수량)`** 원화 정수 음수 조정 행으로 다음 미완료 집계에 자동 반영한다. 반품 배송비·위약금 등 비정형 항목은 1단계 자동 산식에서 빠지며 이 표에 쓰지 않는다.

**원인 사건 키(ⓗ 확정, [S L374](https://github.com/tom783/sellerOrder/blob/0c7fb09a09e034a7f3e5c86bdb0ca791b648da14/docs/SERVICE_SPEC.md#L374))**: f1e0ce4~R190의 `(seller_id, po_line_id, claim_id) NULLS NOT DISTINCT` 부분 UNIQUE는 **버린다**(클레임 없는 두 번째 조정을 막았다). 원인 사건당 미해제 조정 행 하나를 두 부분 UNIQUE로 건다(술어는 같은 표 열).

- ① 클레임 기반: `UNIQUE (seller_id, po_line_id, kind, claim_id) WHERE cause_kind = 'claim' AND released_at IS NULL`. 원문의 `claimLineId`는 따로 두지 않는다: 기존 `claims`는 주문줄 하나에 한 행이라(`claims.order_item_id NOT NULL`, [Q L4672-L4675](https://github.com/tom783/sellerOrder/blob/da5c61ce1b58fc822559d0f90ff93f5ded121f41/packages/db/schema.sql#L4672-L4675)) `claim_id`가 곧 클레임 줄이다.
- ② 클레임 없는 주문 취소·환불: `UNIQUE (seller_id, po_line_id, kind, cause_kind, cause_event_ref) WHERE cause_kind <> 'claim' AND released_at IS NULL`(이름 `payout_adjustment_order_cause_once`, DB 제안). 원문은 같은 주문줄의 서로 다른 확정 사건을 따로 반영하고 같은 사건만 재생한다([S L374](https://github.com/tom783/sellerOrder/blob/0c7fb09a09e034a7f3e5c86bdb0ca791b648da14/docs/SERVICE_SPEC.md#L374)). 그래서 `order_items.cancel_confirmed_at`·`return_confirmed_at`([Q L5777-L5778](https://github.com/tom783/sellerOrder/blob/da5c61ce1b58fc822559d0f90ff93f5ded121f41/packages/db/schema.sql#L5777-L5778))이나 `(order_item_id, cause_kind)`를 원인 사건 ID 대신 쓰지 않는다(주문줄·유형 조합은 서로 다른 두 사건을 하나로 합친다). ①의 UNIQUE 이름은 `payout_adjustment_claim_cause_once`(DB 제안)다.
- **② 경로 닫힘**: 기존 schema에는 주문줄 단위 취소·환불 확정 사건의 안정 ID 원천이 없다. 이 원천이 계약되기 전에는 **클레임 없는 사후 조정 생성 경로를 열지 않는다**: 생성 함수는 ② 분기까지 구현하지만 호출 경로(주문 취소·환불 확정 transaction에서의 호출)를 연결하지 않는다. 원천 계약은 원장 후속 작업 T277-114이고, 정해지면 그 사건의 안정 ID를 `cause_event_ref`에 쓴다. 그 사이 클레임 없는 사후 취소·환불은 조정 행 없이 남는다. 영향: 공급처에 이미 더 보낸 금액이 다음 집계에서 상계되지 않아 그만큼 송금 합계가 크게 남는다. 이를 화면에 따로 표시할지는 미정이다(§19.27.9). ① 클레임 기반 경로는 그대로 연다. **재고의 취소 복원은 이 원천을 쓰지 않으며 T277-114를 기다리지 않는다.** 재고에 남는 사건은 판매처의 취소가 아니라 출고한 쪽이 누른 "나가지 않았어요"이고, 멱등 키는 되돌릴 출고 원장 줄의 ID다(§19.25.3).
- **재생**(재고 `inventory_cause_results` 관례, §19.25): 조정 생성은 INSERT를 먼저 시도한다. 위 두 UNIQUE 중 하나의 이름으로 충돌하면 기존 미해제 행과 이번 요청의 효과(`po_line_id`·`reversed_quantity`·`unit_cost_krw`·`amount_krw`)를 비교한다. **같은 효과면 기존 행을 성공 재생**(새 행·version 증가·사건 없음)한다. **다른 효과면 충돌 오류**다: `RAISE EXCEPTION USING ERRCODE='23505', CONSTRAINT='payout_adjustment_cause_conflict', TABLE='payout_adjustments', SCHEMA='public'`(명명 진단, DB 제안). 조정 생성은 시스템 경로이므로 호출자는 재고 관례대로 예외를 만든다. 성공 재생으로 바꾸는 것은 이 두 UNIQUE 이름의 충돌뿐이고, 누적 상한·FK·다른 제약 위반은 성공으로 바꾸지 않는다.
- **완료 취소 뒤 복귀**(§19.27.6): 원 조정 행을 해제(`released_at`·`release_reason='voided'`)하고, 같은 원인 키(① `claim_id`, ② `cause_event_ref`)와 같은 효과로 새 행을 넣는다. 해제 행은 두 부분 UNIQUE 밖이므로 같은 transaction에서 충돌하지 않는다.

**누적 상한(ⓗ, [S L374](https://github.com/tom783/sellerOrder/blob/0c7fb09a09e034a7f3e5c86bdb0ca791b648da14/docs/SERVICE_SPEC.md#L374))**: 같은 원 발주 줄의 미해제 조정 행 `Σ reversed_quantity ≤` 원 완료 줄의 `quantity`, `Σ |amount_krw| ≤` 원 완료 줄의 `amount_krw`이다. 원 완료 줄은 `source_settlement_id` 묶음의 그 `po_line_id` 미해제 정산 줄(`known`)이다. 여러 행에 걸친 합이라 CHECK로 못 걸므로 조정 생성 함수가 검사한다. 순서(§19.27.7 잠금 순서와 같음): ① 원 완료 묶음 행을 `FOR SHARE`로 잠근다(같은 묶음의 완료 취소는 `FOR UPDATE`라 둘이 줄 세워진다). 잠근 뒤 그 묶음이 `완료취소`이거나 원 줄이 해제됐으면 사후 조정이 아니므로 만들지 않고 완료 전 차감 경로로 넘긴다. ② 그 카드의 집계중 묶음 행을 `FOR UPDATE`로 잠근다. 같은 원 발주 줄의 조정은 모두 같은 카드(`supplier_id`)의 집계중 묶음에 들어가므로 동시 두 조정은 여기서 한 줄로 선다. ③ 같은 `po_line_id`의 미해제 조정 행 합(어느 묶음에 있든)에 새 행을 더해 상한을 넘으면 `RAISE EXCEPTION USING ERRCODE='23514', CONSTRAINT='payout_adjustment_cumulative_cap', TABLE='payout_adjustments', SCHEMA='public'`(명명 진단, DB 제안 — §19.27.2 진단과 같은 관례)로 거부한다. 이 함수를 부르는 취소·반품 확정 transaction도 함께 롤백된다. 위반을 조정만 빼고 예외로 남기는 식의 처리는 원문에 없어 정하지 않는다(P3 호출 경계에서 개발 총괄 확인).

원 주문 참조는 `order_item_id`(원 주문줄)로 직접 남는다.

**ⓓ 출고 확정 시각**([S L370](https://github.com/tom783/sellerOrder/blob/0c7fb09a09e034a7f3e5c86bdb0ca791b648da14/docs/SERVICE_SPEC.md#L370)): 연결 공급 판매자 출고(B2B)와 미가입 거래처(기본 파일) 모두 판매자 주문의 송장 확정·판매처 발송 처리 완료 기록 시각이다. 저장 원천은 그 주문 줄의 유효 이행 `fulfillment_runs.dispatched_confirmed_at`(TRN-ORD-24 발송처리완료)이다([Q L5026](https://github.com/tom783/sellerOrder/blob/da5c61ce1b58fc822559d0f90ff93f5ded121f41/packages/db/schema.sql#L5026), DB.md §3 `fulfillment_runs`). 판매처 송장 없는 직접·SNS 주문도 같은 열(송장 확정·출고 완료 기록 시각)을 쓴다. 후보 포함은 이 값이 채워지는 transaction에서 하고, `basis_at`에 그 값을 복사한다. **우리가 만든 교환 재발송 이행**(TRN-ORD-45)은 원래 공급처가 다시 보낸 것이면 후보에 넣지 않고, 다른 공급처가 보낸 것이면 그 공급처의 후보에 넣는다(BR-023). 이때 원래 공급처의 금액을 뺄지는 미정이고 자동으로 빼지 않는다. "원래 공급처"를 어느 행으로 판정하는지는 T277-115가 정한다. 두 번 교환한 경우는 기획에 물었다(R279 ②). 발주만 보낸 미출고 줄은 이 값이 없어 후보가 아니다. 판매자 자기 출고(`suppliers.kind='self'`)는 집계 비대상이다(사입 매입 정산은 2단계). 날짜 경계를 보일 때는 KST로 표시하고 저장은 timestamptz다.

**ⓔ 발주 줄 공급가 스냅샷**([S L371](https://github.com/tom783/sellerOrder/blob/0c7fb09a09e034a7f3e5c86bdb0ca791b648da14/docs/SERVICE_SPEC.md#L371)): 원문이 "발주 줄(또는 발주 줄 1:1 정산 스냅샷)"을 허용하므로 **기존 `po_lines`에 열을 더하지 않고** 1:1 신규 표로 둔다.

| 신규(migration 예정) | 열·제약 |
| --- | --- |
| `po_line_cost_snapshots` | seller_id, po_line_id, unit_basis(`buyer_option`/`supplier_option`, 단가 기준 단위), quantity int>0(확정 수량, 같은 단위. `buyer_option`이면 발주 줄의 `quantity × mapping_multiplier`, §16.5), unit_cost_krw bigint≥0?, line_amount_krw bigint≥0?, source(`trade_agreed_price`/`option_cost`/`seller_filled`/`none`), cost_version_id?, fixed_at, filled_by_user_id?, filled_at?. PK `(seller_id,po_line_id)`, `(seller_id,po_line_id)`→`po_lines` 복합 FK. CHECK: (unit_cost_krw IS NULL) = (line_amount_krw IS NULL); 값이 있으면 `line_amount_krw = unit_cost_krw * quantity`; source=`option_cost` ⇒ cost_version_id NOT NULL; source=`seller_filled` ⇔ filled_by_user_id·filled_at NOT NULL; source=`none`(원천 없음, R190 조건 1) ⇒ `unit_cost_krw IS NULL ∧ line_amount_krw IS NULL ∧ cost_version_id IS NULL`. 다른 source의 위 CHECK는 그대로다. FORCE RLS·`tenant_scope` |

- 쓰는 때: 발주 줄이 게시·생성되는 transaction(차수 확정, DB-TX-06)에서 한 번 넣는다. 활성 연결(B2B)은 승인된 공급 상품 연결의 합의 공급가, 없으면 판매자 옵션 공급가(`option_cost_versions` 현재 판, BR-018과 같은 원천)이다. 미가입 경로는 판매자 옵션 공급가다. 원천이 없으면(합의가가 없고 옵션 공급가 판도 없거나 현재 판이 `cleared`로 값이 없음) 같은 transaction에서 source=`none`, 단가·줄 금액·`cost_version_id` NULL 행을 넣는다. 따라서 이 경로 뒤에 만든 발주 줄은 모두 스냅샷 행을 가진다.
- 보완 입력: 단가가 `null`이고 그 줄이 아직 완료 묶음에 없을 때만 판매자 대표가 한 번 채울 수 있다(`seller_filled`, UPDATE는 null→값만, 트리거). 단가가 `null`인 행은 source=`none` 행이므로 보완은 같은 UPDATE에서 `source`를 `none`→`seller_filled`로 바꾸고 단가·줄 금액·`filled_by_user_id`·`filled_at`을 채운다(`cost_version_id`는 NULL 그대로). 허용하는 source 전이는 이것 하나다. 이미 숫자가 고정된 행은 바꾸지 않는다(BR-021 비소급). 채우면 같은 transaction에서 집계중 묶음의 해당 정산 줄을 `known`으로 갱신하고 version을 올린다(§19.27.7 쓰기 경로).
- 기존 행 처리: 새 표라 기존 `po_lines`(현재 개발·검증 데이터뿐)에는 스냅샷 행이 없다. **backfill로 값을 지어내지 않는다.** 스냅샷 행이 없는 발주 줄은 후보 편입 transaction(아래 ⓓ, `dispatched_confirmed_at`이 채워지는 때)에서 정산 줄보다 먼저 source=`none` 미상 행을 넣고(`fixed_at`=그 시각), 그 행을 가리키는 `unknown` 줄로 넣는다. 값은 넣지 않으므로 지어낸 단가가 없다. migration 순서는 표 생성 → 쓰기 함수(차수 확정 경로) → 정산 후보 함수다.
- B2B 합의 공급가의 저장 원천은 BR-021의 공급가 합의 절차이며 그 저장은 §19.7·BR-021 범위다. 합의 공급가가 아직 저장되지 않으면 판매자 옵션 공급가로 고정한다(원문 "없으면").

BR-023의 ⓓ~ⓖ는 dda590e, ⓗ는 0c7fb09로 확정했다(위 본문과 §19.27.6). ②는 원인 사건 ID 원천이 정해질 때까지 경로를 닫는다(위 원인 사건 키). ⓖ 조정 행 포함([S L375](https://github.com/tom783/sellerOrder/blob/0c7fb09a09e034a7f3e5c86bdb0ca791b648da14/docs/SERVICE_SPEC.md#L375)): 그 공급처의 미정산 음수 조정 행은 완료 묶음에 기본 자동 포함하고 판매자가 빼지 못한다(f1e0ce4·R189의 "전부 포함"과 같음).

#### 19.27.6 완료·완료 취소 명령의 receipt와 사건 (R187 6순위)

송금 완료와 완료 취소는 A 내부 명령이고 §19.25.1의 거래 operation 목록에 없으므로 **기존 `command_receipts`**(owner)를 쓴다([Q L4732-L4748](https://github.com/tom783/sellerOrder/blob/da5c61ce1b58fc822559d0f90ff93f5ded121f41/packages/db/schema.sql#L4732-L4748), UNIQUE [Q L7528](https://github.com/tom783/sellerOrder/blob/da5c61ce1b58fc822559d0f90ff93f5ded121f41/packages/db/schema.sql#L7528)). 표·UNIQUE·`actor_type` CHECK는 바꾸지 않는다.

| 항목 | 송금 완료 | 완료 취소 |
| --- | --- | --- |
| operation_kind(기존 관례대로 API operationId를 쓴다, 예 `requestAccountClosure`·`submitPublicOrderForm`; R189에서 `voidSupplierPayout`을 API에 맞춤) | `completeSupplierPayout` | `voidSupplierPayoutCompletion` |
| 요청 지문(`request_digest`) | supplier_id, 집계중 묶음 id·기대 version, 선택 줄 `po_line_id` 집합 digest(정렬), 집계중 묶음의 미해제 조정 행 **전부**의 id 집합 digest, 기대 total_krw, 기대 계좌 판 `revision`(API `expectedAccountRevision`) | 완료 묶음 id·기대 version, 사유 digest |
| `response_ref` | 새 완료 묶음 id와 그 version. 재생은 그 행을 **현재 권한으로 다시 투영**한다(완료 묶음은 불변) | 완료 묶음 id와 취소 뒤 version |
| 사건(`state_events`) | domain `payout_settlement`, 대상 `payout_settlement_id`=새 완료 묶음, `aggregate_version`=묶음 version, actor `owner`. 집계중 묶음의 version 증가는 사건 없이 판만 올린다 | 같은 domain, 대상=완료 묶음, 전이 `송금완료→완료취소` |

처리 순서(한 transaction): **현재 권한 재검사**(대표·유효 owner 세션, §19.25.11) → **receipt 재생 판정**(같은 키·같은 지문의 완료 receipt면 재생, 지문이 다르면 409 `IDEMPOTENCY_KEY_REUSED`, §19.25.1과 같음) → **잠금**(§19.27.7 순서) → **검사**(아래) → **상태 전이** → **사건** → **receipt 완료 기록**. 완료 시각은 `clock_timestamp()`다. 검사 실패의 receipt 처리는 기존 `command_receipts` 관례(§6.1)를 따른다.

송금 완료 검사: 집계중 묶음 version = 기대값, 선택 줄이 모두 그 묶음의 미해제 줄이고 모두 `known`, 선택 줄 digest 일치, 요청 조정 행 집합 = 집계중 묶음의 미해제 조정 행 전부(하나라도 빠지거나 더 있으면 거부), 계산 합계 = 기대 total_krw이고 > 0, 카드 현재 계좌 판 `revision` = 기대값(계좌가 없으면 거부). 상태 전이: 새 `송금완료` 묶음 행 삽입(version 1, account_snapshot_id = 그 판) → 선택 줄과 미해제 조정 행 전부의 `settlement_id`를 새 묶음으로 옮김(이 이동은 완료 함수만, 트리거가 다른 경로를 거부) → 두 묶음의 합계 열 갱신, 집계중 묶음 version+1.

완료 취소([S L376](https://github.com/tom783/sellerOrder/blob/0c7fb09a09e034a7f3e5c86bdb0ca791b648da14/docs/SERVICE_SPEC.md#L376)): 대표 본인만. 완료 묶음 행은 지우지 않고 `완료취소`·`voided_at`·`voided_by_user_id`·`void_reason`을 채운다(version+1). 같은 transaction에서 그 묶음의 **줄과 음수 조정 행 모두**에 `released_at`·`release_reason='voided'`를 채우고, 같은 내용(줄은 같은 `po_line_id`·스냅샷 값, 조정은 같은 원인·금액)의 새 행으로 카드의 집계중 묶음에 원자적으로 되돌린다. 원 행은 감사 기록으로 남는다. 되돌아온 조정 행은 부분 UNIQUE(미해제 기준)에 걸리지 않으며 원인 사건당 미해제 1행이 유지되므로 중복 효과가 없다.

#### 19.27.7 정산 줄 유일성 재설계·version 계기·잠금 순서 (R187 7순위)

draft.19의 "집계중 정산 사이 `(seller_id,po_line_id)` 부분 UNIQUE"는 술어가 다른 표(`payout_settlements.state`)에 있어 부분 인덱스로 만들 수 없다. **선택: 줄 행 자기 수명 열(`released_at`) + 부분 UNIQUE `(seller_id, po_line_id) WHERE released_at IS NULL`.**

- 이유: 술어가 같은 행의 열이라 인덱스로 만들 수 있다. 한 발주 줄은 어느 시점에도 미해제 줄 행 하나만 가진다. 그래서 두 집계중 묶음 중복, 집계중과 완료 묶음 동시 포함, 두 번째 완료가 모두 같은 UNIQUE로 막힌다. 완료 취소(BR-023)는 원 줄 행을 해제해 남기고 새 줄 행으로 되돌리므로 감사 기록을 지우지 않는다.
- 버린 대안: ① 정산 상태를 줄 행에 복제(`line_state`)하는 방식은 부모 상태와 동기 트리거가 둘이 되고 어긋날 수 있다. ② "원천 줄당 1행 전 기간 UNIQUE"는 BR-023 완료 취소 뒤 같은 줄을 다시 집계할 수 없다.
- `payout_paid_lines`(§19.12)는 **만들지 않는다.** 같은 보장을 위 UNIQUE가 하고, PK `(seller_id,po_line_id)`는 완료 취소 뒤 재완료를 막아 BR-023과 충돌한다. "이미 완료한 줄은 새 후보에서 제외"는 미해제 줄 행이 `송금완료` 묶음에 있는지로 읽는다.
- 집계중 묶음은 카드당 1개: 부분 UNIQUE `(seller_id,supplier_id) WHERE state='집계중'`(같은 표 술어). 첫 후보 줄을 넣는 transaction에서 없으면 만든다. 동시에 만들면 UNIQUE 충돌로 한쪽이 다시 읽는다.
- 완료·완료취소 묶음의 줄·조정 행은 `released_at` 채움(완료 취소 때) 말고는 UPDATE/DELETE 금지(제약 트리거). 완료 묶음 행은 `완료취소` 전이 열 말고 바꾸지 못한다. 집계중 묶음의 줄은 수량 갱신·삭제(완료 전 취소·반품 차감/제외)를 허용한다.

**version 증가 계기**(집계중 묶음, 같은 transaction에서 +1): 줄 삽입·삭제, 줄의 수량·금액 상태·단가·`cost_version_id` 변경, 조정 행 삽입·해제, 스냅샷 보완 입력으로 줄이 `known`이 됨, 그 카드의 계좌 판 교체, 완료(줄·조정 이동), 완료 취소로 줄·조정이 되돌아옴. 완료 묶음: 생성 때 1, 완료 취소 때 +1. 읽기만으로는 올리지 않는다.

**잠금 순서**(송금 쓰기 공통, §19.26.3의 "테넌트 자료" 단계 안): 인증 문맥 → (완료 취소일 때) 대상 완료 묶음 행 `FOR UPDATE` / (사후 음수 조정일 때) 원 완료 묶음 행 `FOR SHARE` → 그 카드의 집계중 묶음 행 → 그 카드의 현재 계좌 판 행 → 정산 줄 행(`po_line_id` 오름차순) → 조정 행(id 오름차순). 계좌 교체도 집계중 묶음 행을 먼저 잡고 계좌 판 행을 잡는다.

**쓰기 경로 제한(R188 조건 2)**: 정산 줄·조정 행의 INSERT·UPDATE·DELETE(완료 전 취소·반품의 수량 갱신·제외, 후보 추가, 사후 음수 조정, 완료 이동, 완료 취소 해제·되돌림)는 위 순서로 **집계중 묶음 행을 먼저 `FOR UPDATE`로 잠그는 보안 정의자 함수로만** 한다. 앱 역할에는 두 표의 직접 DML 권한을 주지 않는다. 합계·version을 갱신하는 트리거는 부모 묶음 행을 새로 잠그지 않고, 같은 transaction에서 이미 잠근 부모만 갱신한다(트리거가 줄 → 부모 순서로 잠그면 묶음 → 줄 순서인 완료와 교착한다). 시험: 완료 전 취소로 줄을 바꾸는 transaction과 송금 완료가 동시에 돌 때 교착 없이 한쪽이 기다리거나 판 충돌로 끝나는지. 송금 쓰기는 거래 연결 행을 잠그지 않는다(연결 상태에 기대지 않는 A 내부 장부).

#### 19.27.8 테넌트 범위·가시성 (R187 8순위)

- §19.12·§19.27의 새 표(`supplier_payout_accounts`·`payout_account_reveals`·`payout_settlements`·`payout_settlement_lines`·`payout_adjustments`·`po_line_cost_snapshots`)와 §19.27.2의 `auto_send_evaluations`·`auto_send_eligibilities`·`auto_send_conversions`는 모두 `seller_id NOT NULL`·`UNIQUE(seller_id,id)`(복합 PK 표는 PK)·`(seller_id,supplier_id)`→`suppliers(seller_id,id)` 복합 FK·`ALTER TABLE … FORCE ROW LEVEL SECURITY`·기존 suppliers와 같은 형태의 정책을 둔다: `CREATE POLICY tenant_scope ON <표> TO sellerorder_app USING (seller_id = so_seller_id()) WITH CHECK (seller_id = so_seller_id())`와 `migration_owner`(sellerorder_owner, USING true) ([Q L19003](https://github.com/tom783/sellerOrder/blob/da5c61ce1b58fc822559d0f90ff93f5ded121f41/packages/db/schema.sql#L19003)·[Q L17985](https://github.com/tom783/sellerOrder/blob/da5c61ce1b58fc822559d0f90ff93f5ded121f41/packages/db/schema.sql#L17985)·[Q L7003](https://github.com/tom783/sellerOrder/blob/da5c61ce1b58fc822559d0f90ff93f5ded121f41/packages/db/schema.sql#L7003)). B(거래 상대)에게 주는 열 고정 함수는 없다.
- 가시성(§19.15에 행 추가): 자동 전환 기록은 A만(되돌림·자격 충족 뒤 재전환만 쓰기, 평가·자격·전환·종료 읽기), B 없음([S L363](https://github.com/tom783/sellerOrder/blob/0c7fb09a09e034a7f3e5c86bdb0ca791b648da14/docs/SERVICE_SPEC.md#L363)). 송금 집계·계좌·완료 기록은 A 전용 장부이고 B는 **비공개**([S L377](https://github.com/tom783/sellerOrder/blob/0c7fb09a09e034a7f3e5c86bdb0ca791b648da14/docs/SERVICE_SPEC.md#L377)) — §19.15의 송금 집계 B 칸 "미정"을 "없음"으로 바꾼다.
- 파기: 새 표는 모두 같은 seller의 A 소유 표이고 FK가 같은 seller 안에서만 걸리므로 기존 `so_purge_record_primitive`의 동적 FK 탐색(§19.26.10)에 그대로 들어간다. 송금 정산 보존 기간은 미정이다(§19.24).

#### 19.27.9 기획 확인 항목의 결론과 남은 미정

| 항목(T277-111 명세 3절) | 결론 | 근거 | 이 계약에서 바뀐 줄 |
| --- | --- | --- | --- |
| 1. 연결 수락 때 기존 automatic 카드 | `review`로 초기화, 기간·차수 새로 셈 | [S L354](https://github.com/tom783/sellerOrder/blob/0c7fb09a09e034a7f3e5c86bdb0ca791b648da14/docs/SERVICE_SPEC.md#L354) | §19.27.2 연결 수락, 근거 행 필수 트리거 |
| 2. 회수 때 send_mode 복귀 | 즉시 `review`, 미가입 경로, 승계 없음 | [S L355](https://github.com/tom783/sellerOrder/blob/0c7fb09a09e034a7f3e5c86bdb0ca791b648da14/docs/SERVICE_SPEC.md#L355) | §19.27.2 연결 회수(`ended_at`·`link_revoked`) |
| 3. 자격 뒤 수동 automatic | 자격을 채운 활성 연결이면 판매자가 다시 켤 수 있음, 미달이면 거부. 되돌림은 언제나 허용, 시스템 재덮어쓰기 없음 | [S L361](https://github.com/tom783/sellerOrder/blob/0c7fb09a09e034a7f3e5c86bdb0ca791b648da14/docs/SERVICE_SPEC.md#L361) | §19.27.2 `auto_send_eligibilities`, 전환 행 `owner_reenabled`, 부분 UNIQUE ② |
| 4. 비연결 카드 automatic의 뜻 | 무인 전송 없음(기본 파일 내려받기 대기), 값만 남음 | [S L362](https://github.com/tom783/sellerOrder/blob/0c7fb09a09e034a7f3e5c86bdb0ca791b648da14/docs/SERVICE_SPEC.md#L362) | §19.27.2 읽기 해석, `legacy_manual_automatic` |
| 5. 계좌 등록 주체·예금주명 암호화 | A가 자기 카드에 등록·수정, 계좌번호·예금주명 암호화 | [S L367-L368](https://github.com/tom783/sellerOrder/blob/0c7fb09a09e034a7f3e5c86bdb0ca791b648da14/docs/SERVICE_SPEC.md#L367-L368) | §19.27.4 |
| 6. 미상 합계 표시 | "확인된 합계 + 미상 n건" 분리, 미상 포함 묶음 완료 불가 | [S L372](https://github.com/tom783/sellerOrder/blob/0c7fb09a09e034a7f3e5c86bdb0ca791b648da14/docs/SERVICE_SPEC.md#L372) | §19.27.5 |
| 기존: 자동 전환 기산점·"또는"·오류 정의·계수 초기화·재전환 | 첫 정상 게시 + 14일 ∧ 무오류 1차수, 또는 무오류 20차수 중 먼저. 초기화 없음 | [S L356-L361](https://github.com/tom783/sellerOrder/blob/0c7fb09a09e034a7f3e5c86bdb0ca791b648da14/docs/SERVICE_SPEC.md#L356-L361) | §19.27.2 자격 판정 |
| 기존: 송금 기준 시각·금액 근거 | 출고 확정 시각(KST), 공급가 스냅샷 × 확정 수량(내 판매 옵션 단위, §16.5) | [S L369-L371](https://github.com/tom783/sellerOrder/blob/0c7fb09a09e034a7f3e5c86bdb0ca791b648da14/docs/SERVICE_SPEC.md#L369-L371) | §19.27.5 줄 열 `basis_at`·`quantity`·`unit_cost_krw` |
| 기존: 취소·반품 조정 | 완료 전 차감/제외, 완료 뒤 다음 집계 음수 조정 행, 0원 이하 완료 불가 | [S L373-L375](https://github.com/tom783/sellerOrder/blob/0c7fb09a09e034a7f3e5c86bdb0ca791b648da14/docs/SERVICE_SPEC.md#L373-L375) | §19.27.5 조정 표, `total_krw > 0` |
| 기존: 완료 취소 | 대표가 사유와 함께 역분개, 원 행 보존 | [S L376](https://github.com/tom783/sellerOrder/blob/0c7fb09a09e034a7f3e5c86bdb0ca791b648da14/docs/SERVICE_SPEC.md#L376) | §19.27.6·§19.27.7 |
| 기존: B 열람 | 비공개 | [S L377](https://github.com/tom783/sellerOrder/blob/0c7fb09a09e034a7f3e5c86bdb0ca791b648da14/docs/SERVICE_SPEC.md#L377) | §19.15·§19.27.8 |
| ⓐ 오류 차수 해소 | 재전송 뒤 `확인완료`, 또는 그 차수 예외가 모두 종결(열린 예외 0). 해소돼도 무오류로 세지 않음 | [S L360](https://github.com/tom783/sellerOrder/blob/0c7fb09a09e034a7f3e5c86bdb0ca791b648da14/docs/SERVICE_SPEC.md#L360) | §19.27.2 `error_resolved_at`·`resolved_by` |
| ⓑ 오류 원인 4종·정상 완료 | 매칭·필수값·전송 실패·공급사 거부/오류(무응답 포함) 0건으로 `확인완료`에 이른 차수가 무오류 1차수 | [S L359](https://github.com/tom783/sellerOrder/blob/0c7fb09a09e034a7f3e5c86bdb0ca791b648da14/docs/SERVICE_SPEC.md#L359) | §19.27.2 평가 행·원인 대응표 |
| ⓒ 14일·평가 시점 | 336시간, 사건 기반(확인완료 때·다음 차수 생성 때), 타이머 없음. 미해소 오류 0건일 때만 전환 | [S L357](https://github.com/tom783/sellerOrder/blob/0c7fb09a09e034a7f3e5c86bdb0ca791b648da14/docs/SERVICE_SPEC.md#L357)·[S L358](https://github.com/tom783/sellerOrder/blob/0c7fb09a09e034a7f3e5c86bdb0ca791b648da14/docs/SERVICE_SPEC.md#L358) | §19.27.2 자격 판정(직전 오류 → 미해소 0건으로 되돌림) |
| ⓓ 경로별 출고 확정 시각 | B2B·미가입: 송장 확정·발송 처리 완료 기록 시각(KST), 직접·SNS는 송장 확정·출고 완료 기록, 자기 출고는 비대상 | [S L370](https://github.com/tom783/sellerOrder/blob/0c7fb09a09e034a7f3e5c86bdb0ca791b648da14/docs/SERVICE_SPEC.md#L370) | §19.27.5 ⓓ `fulfillment_runs.dispatched_confirmed_at`, `basis_at` |
| ⓔ 공급가 스냅샷 저장 | 발주 줄 또는 1:1 정산 스냅샷에 단위·단가·확정 수량·줄 금액. B2B 합의가(없으면 옵션 공급가), 미가입 옵션 공급가, 미입력 null, null만 보완 입력, 비소급 | [S L371](https://github.com/tom783/sellerOrder/blob/0c7fb09a09e034a7f3e5c86bdb0ca791b648da14/docs/SERVICE_SPEC.md#L371) | §19.27.5 ⓔ 신규 `po_line_cost_snapshots`(기존 `po_lines` 변경 없음) |
| ⓕ 음수 조정 금액 | -(원 고정 단가 × 취소/반품 확정 수량), 비정형 항목 제외. 수량은 내 판매 옵션 단위(§16.5) | [S L373](https://github.com/tom783/sellerOrder/blob/0c7fb09a09e034a7f3e5c86bdb0ca791b648da14/docs/SERVICE_SPEC.md#L373) | §19.27.5 조정 열·CHECK |
| ⓖ 조정 포함·완료 취소 | 미정산 음수 조정은 묶음에 자동 포함(뺄 수 없음). 완료 취소는 줄과 조정 행 모두 원자적으로 되돌림 | [S L375](https://github.com/tom783/sellerOrder/blob/0c7fb09a09e034a7f3e5c86bdb0ca791b648da14/docs/SERVICE_SPEC.md#L375)·[S L376](https://github.com/tom783/sellerOrder/blob/0c7fb09a09e034a7f3e5c86bdb0ca791b648da14/docs/SERVICE_SPEC.md#L376) | §19.27.5 ⓖ, §19.27.6 완료 취소 |
| ⓗ 클레임 없는 사후 취소 참조·멱등 | 원 발주 줄·원 주문줄·원 송금 완료 참조 필수, `claimId` nullable. 멱등은 원인 사건별: ① 클레임 기반 (원 발주 줄 + 조정 유형 + claimId/claimLineId), ② 클레임 없는 주문 취소·환불 (원 발주 줄 + 조정 유형 + 확정 사건 ID). 같은 원 발주 줄 누적 수량·금액 절대값은 원 확정 수량·완료 고정 금액 이하 | [S L374](https://github.com/tom783/sellerOrder/blob/0c7fb09a09e034a7f3e5c86bdb0ca791b648da14/docs/SERVICE_SPEC.md#L374) | §19.27.5 조정 열·원인 사건 키 두 부분 UNIQUE(② `cause_event_ref`)·재생·누적 상한 함수, §19.27.7 잠금 순서. ② 경로는 사건 ID 원천 전까지 닫힘 |

남은 미정(원문에 없음): `send_mode='manual'`의 뜻(§19.27.1), 송금 정산·원문 열람 감사·전환 기록의 보존 기간, 전이 ID(기획 BEH 추가). P3 구현 확인으로 남긴 것(정책 아님): 오류 원인 4종 ↔ `exceptions.kind` 대응표(§19.27.2), `supplier_send_mode` 사건의 `aggregate_version` 원천 시험(§19.27.3). 저장 원천이 없는 것: **주문줄 취소·환불 확정 사건의 안정 ID 원천(ⓗ ②)** — 원장 후속 작업 T277-114로 올렸다(기획 BEH-CANCEL 취소·환불 확정 전이 ID가 정해질 때까지 보류). 정해지기 전 ② 경로는 닫힌다(§19.27.5). 재고 `cancel_restoration`은 이 원천과 상관없다(§19.25.3). 그 사이 클레임 없는 사후 취소의 미상계 금액을 화면에 표시할지는 미정이다. 누적 상한 위반 때 호출 transaction 처리(§19.27.5 누적 상한).

#### 19.27.10 뒤 구현 작업의 필수 시험·이관·되돌리기

- 필수 시험(실제 PostgreSQL 17): §19.27.1 조사 기록과 범위 밖 값 0건일 때만 CHECK 추가·검증(값이 있으면 제약 없이 멈춤), 범위 밖 값 삽입 23514, DEFAULT `review`. 근거 행 필수 트리거 — 수동 automatic(자격 없음) 커밋 거부, 수락 때 automatic 승계 거부, 되돌림 허용, 자격 뒤 `owner_reenabled` 허용, 시스템 재전환 23505. 회수 transaction 뒤 `ended_at`·`review`. `state_events` 네 새 domain의 판 중복 23505. 계좌 판 추가 전용·현재 판 1개·원문 열람 감사 행. 정산 CHECK(미상 0 금지, 완료 때 미상 0·합계>0), 같은 줄 동시 포함·두 번째 완료 23505, 완료 취소 뒤 재집계, 동시 완료 한 건만 성공, receipt 재생·지문 충돌. 교차 테넌트 음성 시험(B 세션에서 모든 새 표 0행). 명명 진단 (가)·(나) 각각의 `code`·`constraint`·`table` 필드 값, 거부 뒤 같은 transaction의 카드 다른 열·전환 행·사건·receipt 0건. 평가: 336시간 경계 직전·직후, 원인 중복, 미해소 1건 보류, 해소 두 사건, 해소 뒤 비가산, 두 판정 시점 경합. 전송 실패(T277-156, T277-115가 시험): 미가입의 TRN-PO-07과 `link_inactive`는 0건, 첫 게시 실패는 `trade_link_batches` 행 없이 오류 1행, 첫 게시 실패 → 다시 보내기 → 확인완료는 `clean` 0행, TRN-PO-33은 횟수에 넣지 않음. 스냅샷: 원천 없는 줄은 생성 때 `none` 행, `none`에 값·`cost_version_id`를 넣으면 23514, 보완은 `none`→`seller_filled` 한 번만, 고정 값 UPDATE 거부, 스냅샷 행 없는 옛 줄은 후보 편입 때 `none` 행이 먼저 생기고 `unknown` 줄로 들어감(정산 줄 FK 대상 존재). 조정(ⓗ 한 묶음): 금액 CHECK, `cause_kind`↔`claim_id`·`cause_event_ref` CHECK. **① 경로(지금 필수)** — 같은 원인 재생(같은 효과는 기존 행 성공 재생, 새 행·version 증가 0), 다른 효과 충돌 23505 `payout_adjustment_cause_conflict`, 누적 수량·금액 상한 초과 23514 `payout_adjustment_cumulative_cap`, **동시 두 조정 경합**(같은 원 발주 줄에 서로 다른 원인 두 조정을 두 세션에서 동시에 넣어 합이 상한을 넘으면 한쪽만 성공·교착 없음), 완료 취소 뒤 같은 원인 키(`claim_id`)로 복귀하고 원인당 미해제 1행, 원 완료 묶음 완료 취소와 사후 조정 동시 실행. **② 경로(개방 때 필수)** — 위와 같은 재생·충돌·상한·동시성·복귀(`cause_event_ref`)와 함께, 같은 주문줄의 서로 다른 무클레임 동종 사건 두 건이 두 행으로 따로 저장됨. **② 음성 시험(지금 필수)** — 개방 전 주문 취소·환불 확정 transaction을 돌려도 ② 조정 행 0건, 앱 역할의 생성 함수 직접 호출 `42501`. 개방: 회수·수락·평가 동시 실행, 차수 생성 전환과 열린 차수 `mode_snapshot` 유지, 닫힌 본문 음성 시험·1단/2단 정지.
- 이관: 새 표는 빈 상태로 시작하며 backfill이 없다. 기존 표 변경은 `suppliers` CHECK·DEFAULT(§19.27.1)와 `state_events` 열·CHECK·인덱스(§19.27.3)다. 기존 행 값은 바꾸지 않는다(범위 밖 `send_mode` 값이 있으면 멈추고 보고).
- 되돌리기: 데이터가 생기기 전에는 한 transaction에서 다음 차례로 한다. ① 새 트리거와 정책 제거. ② **`so_state_event_required`를 12개 열 판의 본문으로 되돌림.** ③ `state_events`의 CHECK와 인덱스를 12개 열 판으로 복원. ④ `state_events`의 새 열과 그 FK 제거. ⑤ 새 표 제거. ⑥ `suppliers_send_mode_check`와 DEFAULT 제거. **②는 반드시 ④보다 먼저다.** 함수를 16개 열 판으로 둔 채 열을 지워도 PostgreSQL은 막지 않고, 그 뒤로는 기존 domain의 저장까지 `column does not exist`(42703)로 실패해 모든 상태 변경이 멈춘다. 데이터가 생긴 뒤에는 §19.24와 같이 보존·의존성 확인 없이 DROP하지 않는다.

### 19.28 재고 예외 원인·보충 발주 기록·재고 기록 보존 (T277-143, 기준판 main `eaac2af`)

> 변경 이력: 2026-12-24 · 데이터베이스 설계 · 기획 R214와 PR #171의 BEH-STOCK·BEH-SUPPLY, BR-020·BR-021을 저장 규칙으로 옮겼다. 새 이름은 모두 **신규(migration 예정)**이고 schema.sql·migration·API는 바꾸지 않았다. §19.3~19.26의 같은 주제 문장과 다르면 이 절이 우선한다.

#### 19.28.1 재고 예외의 원인을 어디에 남기나

§19.21은 원인을 `sale_option`이라고 적었고 §19.26.1은 예외 관계 검사를 "변경 없음"이라고 적어 둘이 어긋났다. 실제 `so_relational_guard`는 원인 도메인을 고정 목록(`connection`·`job`·`fulfillment`·`batch`·`claim`·`intake`·`listing`·`ai_task`·`device`·`order_item`)으로만 받고 나머지는 23514로 거부한다. §19.21대로 넣으면 저장되지 않는다.

| 안 | 내용 | 판단 |
| --- | --- | --- |
| **고름: 원인 도메인 `sale_option` 추가** | 기존 `exceptions`의 `cause_domain='sale_option'`, `cause_id`=판매 옵션 ID. `so_relational_guard`의 목록에 갈래 하나를 더한다 | 새 표와 새 열이 없다. 홈의 `sale_option` 대상(§22)과 원인이 같은 ID다. 기존 갈래의 판정이 바뀌지 않는다 |
| 기존 도메인 재사용(`listing`·`order_item`) | 함수를 바꾸지 않는다 | 판매처 줄이나 주문은 옵션이 아니다. 줄이나 주문이 없는 옵션은 원인을 못 적고, 옵션당 하나도 지킬 수 없다 |
| 재고 전용 예외 표 또는 전용 원인 열 | FK로 옵션을 직접 가리킨다 | 담당·미루기·긴급·사건·홈 조회를 다시 만들거나 두 곳에서 읽어야 한다 |

재고 migration(T277-126)이 바꿀 것은 다음과 같다.

1. `so_relational_guard`를 `CREATE OR REPLACE`하고 `WHEN 'sale_option' THEN 'sale_options'`를 더한다. 다른 줄은 그대로다. 소유자·`search_path`·보안 정의자 속성도 그대로 둔다.
2. `so_transition_rules`에 domain `inventory`의 TRN-STOCK 전이를 더한다(대상 표 `inventory_balances`, 상태 열 `stock_level`, 사건 열 `sale_option_id`).
3. 아래 부분 UNIQUE 가운데 내 재고 것을 만든다. 거래처 상품 것은 SPL-1이 만든다.

`exception_targets`에는 행을 넣지 않는다. 그 표의 대상은 상품주문·판매처 연결·실행기뿐이고, 재고 예외의 대상은 원인과 같은 옵션이다.

| 묶음 | kind | 여는 조건 | 우선순위 |
| --- | --- | --- | --- |
| 내 재고 | `stock_negative` | `stock_level='불일치'` | 1 |
| 내 재고 | `stock_out` | `stock_level='품절'` | 2 |
| 내 재고 | `stock_low` | `stock_level='안전재고부족'`이고 추천 발주 수량 ≥ 1. 추천 수량을 계산하지 못하면 연다(§19.22) | 3 |
| 거래처 상품 | `supply_unlinked` | 상품 연결이 `release_reason='unlinked'`로 끝남 | 1 |
| 거래처 상품 | `supply_reconfirm` | 상품 연결이 `재확인필요` | 2 |
| 거래처 상품 | `supply_out_of_stock` | 상품 연결이 `연결됨`이고 공유 상태가 `out_of_stock` | 3 |

재고 재확인(재고확인필요)은 예외를 만들지 않고 읽을 때 판정한다(§22.4). 재고를 끄면서 내 재고 예외가 모두 닫히므로 다시 켠 뒤 확인 전에는 열린 내 재고 예외가 없다.

```sql
-- 묶음마다 옵션당 하나. 기존 exception_open_cause(종류까지 같은 중복)는 그대로 둔다.
CREATE UNIQUE INDEX exception_open_own_stock ON exceptions (seller_id, cause_id)
  WHERE cause_domain = 'sale_option' AND kind IN ('stock_negative','stock_out','stock_low')
    AND state IN ('열림','긴급','담당중','미룸');
CREATE UNIQUE INDEX exception_open_supply ON exceptions (seller_id, cause_id)
  WHERE cause_domain = 'sale_option' AND kind IN ('supply_unlinked','supply_reconfirm','supply_out_of_stock')
    AND state IN ('열림','긴급','담당중','미룸');
```

- **종류가 바뀔 때**: 묶음마다 "지금 열려 있어야 할 종류"를 계산하고, 열린 행과 다르면 같은 transaction에서 **옛 행을 먼저 닫고** 새 행을 연다. 반대 순서는 23505다. 닫을 때의 전이는 상태에 따라 TRN-EXC-04(열림)·07(긴급)·11(미룸)·12(담당중)이고, 12는 `system`과 까닭 코드가 필요하다. 새 행은 `열림`에서 시작하므로 담당과 미루기는 이어지지 않고 다시 보인다. 내 품절을 미룬 뒤 거래처 품절이 생겨도 새 까닭은 열린 할 일로 보인다(BR-020, R242).
- **내 품절과 거래처 품절이 함께일 때**: 원인이 둘이므로 행도 `stock_out`과 `supply_out_of_stock` 둘이다. 각자 자기 원인이 풀리면 닫힌다. 홈은 한 줄로 합치고 두 예외 ID를 모두 담으므로 둘 다 풀려야 그 줄이 사라진다. 그 줄에서 담당이나 미루기를 누르면 담긴 예외 전부에 같은 transaction으로 적용한다. 이때 두 예외 행은 예외 ID 오름차순으로 잠근다(교착 방지, §12.1의 같은 종류 순서).
- **거래처 상품 예외를 닫는 때**: `supply_out_of_stock`은 공유 상태가 품절이 아니게 된 때, `supply_reconfirm`은 A가 "맞아요"를 누른 때, `supply_unlinked`는 그 옵션에 새 상품 연결이 `연결됨`이 되거나, 옵션의 공급처가 바뀌거나, 그 거래 연결 자체가 끊긴 때다(BEH-SUPPLY, R242). **옵션의 공급처가 바뀌면 세 종류 모두 옛 공급처의 일이므로, 주문을 옮기는 저장(§27.6.1)이 같은 transaction에서 닫는다.** 닫지 않으면 옮긴 주문이 실을 수 있는 주문의 조건 4에 걸려 새 발주서에 들지 않는다. 재확인이나 해제가 풀렸는데 거래처가 품절이면 같은 transaction에서 `supply_out_of_stock`을 연다.
- **거래 연결이 끊겨 함께 끝난 상품 연결**(`connection_ended`)은 `supply_unlinked`를 만들지 않고, 열려 있던 `supply_reconfirm`·`supply_out_of_stock`을 닫는다.
- **앞서 상품 연결만 끊어 둔 옵션**(`unlinked`로 이미 `해제됨`)은 거래 연결이 끊길 때 전이가 없다. 그래서 거래 연결 회수 transaction이 A의 열린 `supply_unlinked` 가운데 그 옵션에서 **가장 나중에 `unlinked`로 끝난 상품 연결이 이 거래 연결의 것**인 예외를 찾아 함께 닫는다. 그 뒤의 발주는 파일로 직접 전하므로 멈춘 일이 아니다. 다른 거래 연결의 상품 연결이 끊겨 생긴 것은 닫지 않는다. 탈퇴로 끊길 때도 같다. T277-155가 만든다.
- 거절·거두기와 공급가 제안은 예외를 만들지 않고 앱 안 알림만 남긴다.

#### 19.28.2 주문·받은 발주 줄·원장 줄을 가리키는 참조

재고 표가 거래 표보다 먼저 생긴다(T277-126 → … → 거래 연결 T277-144 → 공급 상품 연결 SPL-1). 받은 발주 줄(`trade_inbound_lines`)은 `trade_product_link_id`가 필요하므로 **SPL-1 migration**이 만든다.

| 참조 | T277-126 재고 migration | SPL-1 migration |
| --- | --- | --- |
| `inventory_*` → `sale_options` | 복합 FK `(seller_id,sale_option_id)` | — |
| `inventory_ledger.trade_inbound_line_id` | **열을 두지 않는다.** `source_kind`와 `cause_kind`의 CHECK에도 `trade_inbound_line`을 넣지 않는다. 가리킬 표가 없는 값을 받으면 나중에 FK를 걸 수 없다 | 아래 순서로 추가 |
| `inventory_ledger.order_item_id`·`fulfillment_run_id`, `inventory_cause_results.cause_ref` | 열은 두고 **FK는 걸지 않는다.** 넣을 때 함수가 같은 판매자·같은 옵션인지 검사한다 | 그대로 |
| `inventory_ledger.restores_ledger_id`·`reverses_ledger_id` | FK 없음. 넣을 때 트리거가 같은 옵션의 `dispatch`(되돌림은 원 줄)가 **남아 있는지** 검사하고 없으면 거부한다 | 그대로 |
| 보충 발주 줄임 근거 → 원장·보충 발주 기록 | 옵션 ID까지 넣은 복합 FK(§19.28.3) | — |

SPL-1의 순서: ① `trade_links`·끝 표(T277-144)가 있음 → ② `trade_product_links`와 두 끝 표 → ③ `trade_inbound_lines`와 `UNIQUE (seller_id,id,sale_option_id)` → ④ `inventory_ledger`에 NULL 허용 `trade_inbound_line_id`와 복합 FK `(seller_id,trade_inbound_line_id,sale_option_id)`, `CHECK ((source_kind='trade_inbound_line') = (trade_inbound_line_id IS NOT NULL))`를 더하고, `source_kind`·`cause_kind` CHECK 목록과 §19.17의 원인 부분 UNIQUE를 넓힌다. 열 추가와 CHECK 확인은 원장 줄을 UPDATE하지 않으므로 불변 트리거와 부딪히지 않는다.

- **자기 주문에 FK를 걸지 않는 까닭**: `so_purge_record_primitive`는 지울 상품주문에서 출발해 FK 자식을 모두 지운다. 원장이 상품주문을 FK로 가리키면 주문을 지울 때 그 출고 줄도 사라져 현재고와 원장 합이 어긋난다. 재고 기록의 5년은 주문 기록의 5년과 시작 시각도 다르다.
- **받은 발주 줄에는 FK를 거는 까닭**: B 소유이고 개인정보가 없으며 위 파기 함수의 출발점(상품주문·접수)에서 닿지 않는다. 대신 받은 발주 줄의 보존 기간을 정할 때 두 가지를 지킨다. 그 줄을 가리키는 원장 줄이 남아 있는 동안 먼저 지우지 않고, 받은 발주 줄의 파기 함수가 FK 자식을 훑어 원장 줄까지 지우지 않게 한다. 그 기간은 아직 미정이다(§19.24).

#### 19.28.3 보충 발주 기록

| 신규(migration 예정) | 열·제약 |
| --- | --- |
| `inventory_replenishments` | id, seller_id, sale_option_id, quantity integer CHECK ≥1, ordered_on date(판매자가 적은 넣은 날짜), received_quantity integer 기본 0 CHECK ≥0, closed_at?, close_reason(`received`/`seller`)?, version bigint, created_at(적은 시각), updated_at. `UNIQUE (seller_id,id)`·`UNIQUE (seller_id,id,sale_option_id)`, FK `(seller_id,sale_option_id)` → `inventory_balances` |
| `inventory_replenishment_receipts` | id(UNIQUE), seller_id, replenishment_id, ledger_id, sale_option_id, quantity integer CHECK ≠0(입고 양수, 되돌림 음수). PK `(seller_id,replenishment_id,ledger_id)`, FK `(seller_id,replenishment_id,sale_option_id)` → `inventory_replenishments`, FK `(seller_id,ledger_id,sale_option_id)` → `inventory_ledger (seller_id,id,sale_option_id)`. 추가 전용 |

- 상태 CHECK(하나만 참): 열림 = `closed_at`·`close_reason` NULL이고 `received_quantity < quantity`. 다 들어와 닫힘 = `received`이고 `received_quantity = quantity`. 판매자가 닫음 = `seller`이고 `received_quantity < quantity`. 이 CHECK가 "이미 들어온 수량보다 작게 못 고침"과 "0 아래로 내려가지 않음"을 막는다.
- 인덱스: 열린 기록 `(seller_id,sale_option_id,created_at,id) WHERE closed_at IS NULL`, 근거 `(seller_id,ledger_id)`.
- RLS: 두 표 모두 FORCE RLS, `seller_id = so_seller_id()`, `migration_owner` 정책. 앱 역할은 조회만 하고 쓰기는 아래 보안 정의자 함수로만 한다.
- **남은 수량은 저장하지 않고** `quantity - received_quantity`로 계산한다. 들어온 수량은 저장한다. 근거 표의 합으로 계산하면 위 CHECK를 걸 수 없고 고칠 때마다 합을 다시 세야 한다. 대조 시험은 `received_quantity`가 그 기록의 근거 합과 같은지 본다.

**미입고 수량.** `COALESCE(SUM(quantity - received_quantity), 0) WHERE closed_at IS NULL`이다. 열린 기록이 없으면 0이고 근거 줄은 "적어 둔 보충 발주 없음"이다. 조회가 실패했을 때만 모르는 값이다. RLS는 판매자 문맥이 없어도 오류 대신 0행을 주므로, 함수는 먼저 `so_seller_id()`와 그 옵션의 재고 행이 있는지 확인하고 없으면 오류를 낸다. 0행을 그대로 0으로 읽지 않는다.

**쓰기.** 모두 한 transaction이고 첫 업무 잠금은 그 옵션의 `inventory_balances` 행이다.

| 동작 | 조건 | 저장 |
| --- | --- | --- |
| 적기 | 재고 관리 켬 + `확인됨`(정상·부족·품절·불일치 모두). 안전재고가 없어도 됨 | 새 행. 잔액의 `version`을 올리고 사건 TRN-STOCK-21·28·29·30 가운데 지금 상태의 것을 남김 |
| 고치기 | 열린 기록. 기대 판이 그 기록의 `version`과 같음 | `quantity`만. 들어온 수량과 같아지면 `received`로 닫힘. 들어온 수량이 없는 기록은 1 아래로 못 고침 |
| 닫기 | 열린 기록. 기대 판이 같음 | `closed_at`, `close_reason='seller'` |
| 입고 | §19.19의 입고 | 아래 |

고치기·닫기에는 전이 ID가 없어 사건을 남기지 않는다. 셋 다 추천 수량이 바뀌므로 잔액의 `version`을 올리고 `stock_low`를 다시 판정한다(§19.28.1). 판이 다르면 40001이 아니라 결과 코드 `version_conflict`와 지금 값을 돌려준다(§19.25.2).

**입고가 기록을 줄이는 순서.**

1. 잔액 행을 UPDATE하고 `receipt` 원장 줄을 넣는다.
2. `replenishment_unrelated=true`면 여기서 끝난다. 판매자가 입고할 때 "보충 발주와 상관없음"을 표시한 것이다.
3. 열린 기록을 **`created_at`, id 순**으로 하나씩 줄인다. "먼저 적은 것"이므로 넣은 날짜(`ordered_on`)가 아니라 적은 시각이 기준이다. `created_at`은 잔액 행을 잠근 뒤의 `clock_timestamp()`이고, 같으면 id가 순서를 정한다.
4. 기록마다 `min(남은 입고, 남은 수량)`을 근거 표에 넣고 `received_quantity`에 더한다. 입고 한 건이 여러 기록을 줄이면 근거도 여러 줄이다. 다 차면 `received`로 닫는다.
5. 남은 입고가 있어도 더 줄이지 않는다. 초과분은 현재고에만 더해진다.

센 수량으로 맞추기, 반품·취소 복원, 다시 켤 때의 차이는 입고가 아니므로 기록을 줄이지 않는다.

**닫은 기록과 재고 관리 끄기(BR-020, R242).** 닫은 기록은 판매자가 닫았든 다 들어와 저절로 닫혔든 다시 열지 않고, 넣은 날짜(`ordered_on`)는 고치지 않는다. 새로 적는다. 예: 20개를 주문했는데 10개로 적었고 10개가 들어와 닫혔으면 남은 10개를 새 기록으로 적는다. 재고 관리를 꺼도 열린 기록은 그대로 두고, 다시 켜고 수량을 확인하면 미입고로 다시 센다.

**입고를 되돌릴 때.** 입고를 취소하는 동작은 없다(BR-020, R242). 판매자는 센 수량으로 맞추고, 필요하면 기록의 수량을 고치거나 새로 적는다. 나중에 `reversal`을 열면 원 입고의 근거마다 같은 수의 음수 근거를 넣고 `received_quantity`를 그만큼 줄인다. `received`로 닫혔던 기록은 다시 열리고 판매자가 닫은 기록은 닫힌 채다. 되돌린 결과 현재고가 0보다 작아지면 거부한다. 이 규칙은 저장이 되돌리기를 막지 않음을 보이려고 적은 것이고 1단계에서는 만들지 않는다.

**동시에 올 때.** 적기·고치기·닫기·입고·접기(§19.28.4)가 모두 같은 잔액 행을 먼저 잠그므로 한 줄로 선다. 전체 순서는 재고 현재고 → 보충 발주 기록(`created_at`·id) → 그 옵션의 재고 예외다(§12.1). 여러 옵션이면 옵션 ID 순으로 잔액을 모두 잠근 뒤 기록을 잠근다.

**같은 요청이 두 번 올 때.** 기존 `command_receipts`(owner)를 쓴다. 같은 키·같은 지문이면 저장하지 않고 지금 재고를 다시 읽어 돌려주고, 지문이 다르면 409 `IDEMPOTENCY_KEY_REUSED`다. 재고 명령의 `response_ref`는 비워 둔다. `so_purge_record_primitive`는 지우는 범위 밖에 `response_ref`가 채워진 receipt가 하나라도 있으면 그 판매자의 주문 파기 전체를 55000으로 막기 때문이다.

#### 19.28.4 5년 보존, 시작 줄로 접기, 탈퇴

| 대상 | 5년을 세는 시각 | 지우는 방법 |
| --- | --- | --- |
| `inventory_ledger` | `recorded_at` | 시작 줄로 접기 |
| `inventory_cause_results` | `recorded_at` | `applied`는 원장 줄과 함께, `no_effect`는 자기 기한에 |
| `inventory_replenishments`와 줄임 근거 | 기록의 `created_at` | 근거를 먼저, 기록을 다음에. 닫힌 기록과 열린 기록이 같다 |
| 재고 상태 사건(`state_events` domain `inventory`) | `recorded_at` | 가리키는 알림과 outbox를 먼저 지운 뒤 |
| 닫힌 재고·거래처 상품 예외(`exceptions` cause_domain `sale_option`)와 그 예외의 사건 | 예외의 `resolved_at` | 예외 하나씩 아래 순서로. 열린 예외는 지우지 않음 |

재고 할 일과 상태가 바뀐 기록도 5년이다(BR-020, R242). 원인 결과는 원장 줄과 같은 사실을 담고 있어 같은 기한을 쓴다. 기한은 기존 `so_retention_five_years`(한국 달력 5년)로 계산한다. 백업은 각 기한 +7일이다. 열린 채 5년이 지난 보충 발주도 지우며 그만큼 미입고가 준다(BR-020, R242).

**접기.** 옵션 하나씩, 소유자 전용 함수가 한 transaction으로 한다.

1. 잔액 행을 `FOR UPDATE`로 잠근다.
2. 기한이 지난 보충 발주의 근거와 기록을 먼저 지운다. 기록의 `created_at`과 원장의 `recorded_at`은 둘 다 같은 잔액 행을 잠근 뒤의 `clock_timestamp()`이므로 기록은 자기를 줄인 입고보다 늦지 않다. 입고 줄이 기한에 닿을 때는 그 근거가 이미 없어 근거의 FK가 접기를 막지 않는다. `recorded_at`이 `now()`면 먼저 시작해 잠금을 기다린 입고가 기록보다 앞선 시각을 가질 수 있어 이 순서가 깨진다.
3. `balance_version` 순으로 맨 앞부터 **끊기지 않고** 기한이 지난 구간을 찾는다. 맨 앞의 이월 줄 하나뿐이면 할 일이 없다.
4. 그 구간의 원인 결과와 원장 줄을 지우고(T277-155부터는 그 원인 결과를 `response_ref`로 가리키는 "나가지 않았어요"의 거래 명령 접수도 먼저 지운다, §19.24) 시작 줄 하나를 넣는다: `kind='opening'`, `source_kind='carried_balance'`, `delta`=`balance_after`=구간 마지막 줄의 `balance_after`, `balance_version`과 `recorded_at`도 그 마지막 줄의 값, 행위자 `system`.

- **현재고 = 원장 합이 유지되는 까닭**: 지운 구간의 합은 마지막 줄의 `balance_after`와 같고 시작 줄의 `delta`가 그 값이다. 잔액 행은 바꾸지 않는다. 음수 잔액도 그대로 이월하므로 이월 줄의 `delta`만 음수를 허용한다.
- **남은 줄이 지운 줄을 가리킬 때**: 최근의 복원 줄이 5년이 넘은 출고 줄을 가리킬 수 있다. FK가 아니므로 접기를 막지 않고, 값은 "기한이 지나 지운 줄"로 남는다. 지운 출고에 대한 새 복원은 원 줄이 없어 거부되므로 누적 상한이 풀리지 않는다.
- **원인 결과를 지운 뒤 같은 사건이 다시 올 때**: 출고 차감은 `dispatched_confirmed_at`이 처음 채워지는 transaction에서만 일어나고, 복원은 원 출고 줄이 있어야 한다. 둘 다 원인 결과 행이 없어도 두 번 적용되지 않는다.
- **불변 규칙과의 관계**: 원장·원인 결과·근거의 DELETE는 기존 `so_immutable_guard`의 파기 경로(소유자 소유 `pg_temp.so_retention_delete_scope`에 든 ID)로만 연다. 이 guard가 `id`를 읽으므로 세 표 모두 `id` 열을 둔다. 앱 역할의 UPDATE·DELETE와 `PUBLIC`의 함수 실행 권한은 없다.

**닫힌 예외.** 주문이 없는 기존 예외(판매처 연결·실행기)의 보존 기간은 정해진 것이 없어 맞출 기준이 없다. `so_purge_record_primitive`는 상품주문을 대상으로 둔 예외만 거두고, 알림 30일 규칙은 업무 예외를 지우지 않는다(§9.1). 그래서 `sale_option` 예외만 여기서 정하고 다른 예외는 바꾸지 않는다.

- 재고 예외를 닫는 함수는 어느 전이로 닫든 `resolved_at`에 그 사건의 시각을 넣는다. 지우는 조건은 `state`가 `해결됨`·`자동해소됨`이고 `so_retention_five_years(resolved_at)`이 지난 것이다. 열린 동안은 5년을 세지 않는다.
- 접기와 같은 소유자 전용 함수가 잔액 행을 잠근 뒤 한 transaction으로 지운다: 그 예외나 그 사건을 가리키는 `notification_deliveries` → `notifications` → `outbox_events` → 예외의 `state_events` → `exceptions`. 사건은 위 불변 guard의 파기 경로로만 지운다. 예외의 사건은 먼저 적힌 것도 예외와 함께 지운다.
- `exceptions`를 가리키는 다른 FK(`exception_targets`·`exception_job_evidence`·`po_exclusion_template_columns`)에는 `sale_option` 예외의 행이 없다. 홈 snapshot의 `read_snapshot_tasks.exception_ids`는 FK가 아닌 배열이고 열린 예외만 담으며 15분 뒤 읽을 수 없다(§22.8). 5년 전에 닫힌 예외를 담은 snapshot은 없으므로 따로 고칠 것이 없다.

**탈퇴.** 탈퇴 효력부터 30일에 전체 파기(§9.1, 효력 사건은 GAP-11로 미정)가 재고 표를 이 순서로 지운다: 줄임 근거 → 보충 발주 기록 → 원인 결과 → 원장 → 재고 사건과 `sale_option` 예외를 가리키는 알림·outbox → 그 사건 → 그 예외(열린 것도 함께) → 잔액 → 설정 → 판매 옵션. 탈퇴 파기는 접지 않고 모두 지운다. 거래 연결 상대에게 남는 것은 상대가 자기 원장에 적은 줄뿐이다.

#### 19.28.5 공급 상품 연결에서 더하는 저장과 있는 자리

| 신규(SPL-1 migration 예정) | 열·제약 |
| --- | --- |
| `trade_supply_price_proposals` | id, trade_product_link_id, unit_price_krw bigint≥0, state(`open`/`approved`/`declined`/`superseded`/`ended`), proposed_at, proposed_by_user_id(B 대표), decided_at?, decided_by_user_id?. 부분 UNIQUE `(trade_product_link_id) WHERE state='open'`. CHECK `(state='open') = (decided_at IS NULL)`. 두 판매자의 공유 사실 표라 함수로만 접근 |

- **공급가 제안**은 B만 낸다. 첫 제안(TRN-SUPPLY-01·05)과 바꾸자는 제안(17)이 같은 표를 쓴다. 비워 둔 제안은 행을 만들지 않는다. 새로 내면 같은 transaction에서 앞의 `open`을 `superseded`로 닫고 넣는다. 지금 합의한 값과 같으면 거부한다.
- **승인**(03·18)은 제안을 `approved`로 바꾸고 `trade_supply_price_versions` 행을 만든다. 게시는 그 시점의 최신 판을 `unit_price_krw_snapshot`에 고정하므로 승인 뒤 올리는 발주부터 새 값이다. **거절**(19)은 `declined`만 남기고 판을 만들지 않는다. 기다리는 동안 발주는 멈추지 않는다. 상품 연결이 끝나면 열린 제안은 `ended`다.
- **승인 시각**: B의 제안(01)은 `supplier_approved_at`을 채우고 A가 승인(03)할 때 `buyer_approved_at`을 채운다. A의 요청(02)은 둘 다 비운다. B가 공급가 없이 수락(04)하면 둘을 함께 채운다. B가 공급가를 적으면(05) `supplier_approved_at`만 채우고 A의 승인(03)을 기다린다.
- **배수**: A의 끝 행 `quantity_multiplier`를 A만 바꾼다(02·03·09·20). 이미 올린 줄은 `quantity_multiplier_snapshot`이라 그대로이고, 올리지 않은 주문은 올릴 때의 값으로 계산한다. "아직 보내지 않은 주문 n건"은 확인 창을 열 때 세며 저장하지 않는다.
- **미해제 하나**: 두 끝 표의 "미해제 1개" 부분 UNIQUE가 걸리도록 끝 행에 `ended_at`을 두고 연결이 `해제됨`이 되는 transaction에서 함께 채운다. 끝 표에는 연결의 상태가 없어 지금 설명만으로는 인덱스를 만들 수 없다.
- **승인과 거두기, 발주와 해제가 함께 올 때**(SCN-SUPPLY-12): 모두 상품 연결 행을 잠그고 `version`을 확인하므로 먼저 끝난 쪽만 성공하고, 진 쪽은 지금 상태를 돌려받는다.

기획이 요구하는 동작마다 저장 자리가 있는지 확인한 결과다.

| 동작 | 자리 | 위치 |
| --- | --- | --- |
| 구매 측 요청 | 있음 | `trade_product_links`(`제안됨`, `proposed_by_side='buyer'`)와 구매 측 끝 행의 배수(§19.7) |
| 거절·거두기 | 없음 → 추가 | `release_reason` `declined`·`withdrawn`(§19.7). 누가 했는지는 있던 `released_by_side` |
| 거래 연결이 끊겨 끝남 | 없음 → 추가 | `release_reason='connection_ended'`(§19.7) |
| 공급가 변경 제안(열린 것 하나) | 없음 → 추가 | `trade_supply_price_proposals` |
| 승인된 공급가 | 있음 | `trade_supply_price_versions`(§19.7) |
| 수량 배수 변경 | 있음 | `trade_product_link_buy_ends.quantity_multiplier`(§19.7) |
| 품절로 표시 | 있음 | `inventory_settings.manual_sold_out`(§19.17). 재고 관리를 끈 옵션도 켤 수 있어야 하므로 설정·잔액 행은 재고 관리를 켜지 않아도 처음 표시할 때 함께 만든다. 재고가 들어와도 이 값은 바꾸지 않는다 |
| 보충 발주 기록 | 없음 → 추가 | `inventory_replenishments`(§19.28.3) |
| "보충 발주와 상관없음" | 없음 → 추가 | `inventory_ledger.replenishment_unrelated`(§19.17) |
| "나가지 않았어요" | 없음 → 자리를 정함 | `inventory_cause_results`와 `cancel_restoration` 줄. 직배송의 B도 같은 표를 쓴다(§19.25.3) |

#### 19.28.6 TRN-STOCK-01~30의 저장

BEH-STOCK의 일곱 상태는 새 열로 저장하지 않고 있는 값에서 읽는다.

| 상태 | 저장된 값 |
| --- | --- |
| 재고관리끔 | `tracking_enabled=false`(행이 없는 옵션도 같음) |
| 재고미입력 | 켬 + `balance_state='미입력'`(`on_hand` NULL) |
| 재고확인필요 | 켬 + `balance_state='재확인대기'` |
| 재고정상 / 안전재고부족 / 재고품절 / 재고불일치 | 켬 + `확인됨` + `stock_level` `정상`/`안전재고부족`/`품절`/`불일치` |

모든 전이는 잔액 행을 잠그고 `version`을 올리며, 같은 transaction에 `state_events`(`inventory`) 한 줄을 그 `version`으로 남긴다. 한 명령이 두 전이를 지나면(처음 켜면서 수량을 넣는 01 다음 03~05) `version`도 두 번 올린다. 아래는 그 밖에 바뀌는 것만 적는다. 표의 "추천 ≥1이면 `stock_low` 엶"은 §19.28.1의 여는 조건을 줄인 말이며, 추천을 계산하지 못할 때도 연다.

| 전이 | 전제(잠근 뒤 검사) | 저장 결과 |
| --- | --- | --- |
| TRN-STOCK-01 | 끔, 원장 줄 없음. `initial`, 또는 처음 켜면서 `count` | `tracking_enabled=true`, `미입력`. 원장 줄 없음 |
| TRN-STOCK-02 | 끔, 원장 줄 있음. `resume`만(§19.25.8). 예전 잔액이 음수여도 됨 | `tracking_enabled=true`. 현재고와 원장 줄은 그대로. `balance_state`는 끌 때 이미 `재확인대기`(§19.20). 예외 없이 읽을 때 재확인 할 일 |
| TRN-STOCK-03 | `미입력`, 수량 ≥0, 결과 > 안전재고 | `opening` 줄, `확인됨`, `정상` |
| TRN-STOCK-04 | `미입력`, 0 < 결과 ≤ 안전재고 | `opening` 줄, `안전재고부족`. 추천 ≥1이면 `stock_low` 엶 |
| TRN-STOCK-05 | `미입력`, 결과 = 0 | `opening` 줄(0), `품절`, `stock_out` 엶 |
| TRN-STOCK-06 | 켬 + `재확인대기`(꺼진 채로는 거부). "그대로예요"(`retain`)는 예전 잔액 ≥0일 때만 | 다르면 `adjustment`(`tracking_resume`), `확인됨`, `정상` |
| TRN-STOCK-07 | 06과 같고 결과가 안전재고 이하 | 06과 같은 줄, `안전재고부족`. 추천 ≥1이면 `stock_low` 엶 |
| TRN-STOCK-08 | 06과 같고 결과 = 0 | 06과 같은 줄, `품절`, `stock_out` 엶 |
| TRN-STOCK-09 | `정상`에서 0 < 결과 ≤ 안전재고 | `dispatch`·`adjustment` 줄 또는 설정 변경. `안전재고부족`. 추천 ≥1이면 `stock_low` 엶 |
| TRN-STOCK-10 | `정상`에서 결과 = 0 | `품절`, `stock_out` 엶 |
| TRN-STOCK-11 | `안전재고부족`에서 결과 = 0 | `품절`. `stock_low` 닫고 `stock_out` 엶 |
| TRN-STOCK-12 | `정상`에서 실제 출고 결과 < 0 | `dispatch` 줄(음수 그대로), `불일치`, `stock_negative` 엶 |
| TRN-STOCK-13 | `안전재고부족`에서 실제 출고 결과 < 0 | 12와 같음. `stock_low`를 먼저 닫음 |
| TRN-STOCK-14 | `품절`에서 실제 출고 결과 < 0 | 12와 같음. `stock_out`을 먼저 닫음 |
| TRN-STOCK-15 | `불일치`에서 입고·센 수량·반품 복원·취소 복원 결과 > 안전재고 | `receipt`·`adjustment`·`return_restoration`·`cancel_restoration` 줄, `정상`, `stock_negative` 닫음 |
| TRN-STOCK-16 | 15와 같은 사건으로 0 < 결과 ≤ 안전재고 | 15와 같은 줄, `안전재고부족`. `stock_negative` 닫고 추천 ≥1이면 `stock_low` 엶 |
| TRN-STOCK-17 | 15와 같은 사건으로 결과 = 0 | 15와 같은 줄, `품절`. `stock_negative` 닫고 `stock_out` 엶 |
| TRN-STOCK-18 | `안전재고부족`에서 결과 > 안전재고 | 입고·조정·복원 줄 또는 설정 변경. `정상`, `stock_low` 닫음 |
| TRN-STOCK-19 | `품절`에서 결과 > 안전재고 | 입고·조정·복원 줄, `정상`, `stock_out` 닫음 |
| TRN-STOCK-20 | `품절`에서 0 < 결과 ≤ 안전재고 | 19와 같은 줄, `안전재고부족`. `stock_out` 닫고 추천 ≥1이면 `stock_low` 엶 |
| TRN-STOCK-21 | `안전재고부족`, 수량 ≥1과 날짜 | `inventory_replenishments` 행. 추천이 0이 되면 `stock_low` 닫음 |
| TRN-STOCK-22 | `미입력` | `tracking_enabled=false`. 닫을 예외 없음 |
| TRN-STOCK-23 | `재확인대기` | `tracking_enabled=false`. 읽을 때 판정하던 재확인 할 일이 사라짐 |
| TRN-STOCK-24 | `정상` | `tracking_enabled=false`, `balance_state='재확인대기'`, `stock_level` NULL |
| TRN-STOCK-25 | `안전재고부족` | 24와 같음. 열린 `stock_low` 닫음 |
| TRN-STOCK-26 | `품절` | 24와 같음. `stock_out` 닫음 |
| TRN-STOCK-27 | `불일치` | 24와 같음. `stock_negative` 닫음. 음수 잔액은 그대로 두고 다시 켤 때 센 수량만 받음 |
| TRN-STOCK-28 | `정상`, 수량 ≥1과 날짜. 안전재고 없어도 됨 | `inventory_replenishments` 행 |
| TRN-STOCK-29 | `품절`, 수량 ≥1과 날짜 | `inventory_replenishments` 행. `stock_out`은 그대로 |
| TRN-STOCK-30 | `불일치`, 수량 ≥1과 날짜 | `inventory_replenishments` 행. `stock_negative`는 그대로 |

#### 19.28.7 TRN-SUPPLY-01~22의 저장

A는 사는 쪽(판매자), B는 공급하는 쪽(거래 상대)이다. 모든 전이는 거래 연결 → 상품 연결 순으로 잠그고 상품 연결의 `version`을 올린다. 알림은 기존 `notifications`에 남긴다.

| 전이 | 전제(잠근 뒤 검사) | 저장 결과 |
| --- | --- | --- |
| TRN-SUPPLY-01 | 거래 연결 `활성`, 같은 거래처에 미해제 연결이 없는 B 옵션 | `제안됨`(`supplier`), 공급 측 끝, `supplier_approved_at`. 공급가를 적었으면 제안 행 |
| TRN-SUPPLY-02 | 거래 연결 `활성`, 미해제 연결이 없는 A 옵션 | `제안됨`(`buyer`), 구매 측 끝과 배수. 승인 시각은 비움 |
| TRN-SUPPLY-03 | B 옵션이 정해짐, A 옵션에 미해제 연결 없음, 거래 연결 `활성` | `연결됨`, `buyer_approved_at`. 01에서 왔으면 구매 측 끝과 배수. 열린 공급가 제안을 승인해 판을 만듦. 공급 측 끝에 구성 전용 판 |
| TRN-SUPPLY-04 | A의 요청이 열림, 거래 연결 `활성` | `연결됨`, 공급 측 끝과 구성 전용 판, 두 승인 시각. 공급가 판 없음 |
| TRN-SUPPLY-05 | A의 요청이 열림, 거래 연결 `활성` | `제안됨` 그대로. 공급 측 끝, `supplier_approved_at`, 공급가 제안 행 |
| TRN-SUPPLY-06 | `제안됨`, A | `해제됨`, `buyer`. 받은 제안이면 `declined`, 내 요청이면 `withdrawn`. 예외 없음 |
| TRN-SUPPLY-07 | `제안됨`, B | `해제됨`, `supplier`. 받은 요청이면 `declined`, 내 제안이면 `withdrawn`. 예외 없음 |
| TRN-SUPPLY-08 | `연결됨`, B 옵션의 구성 전용 판이 승인 때와 다름 | B는 outbox(`reconfirm_required`)만 남김. 전파가 `재확인필요`, `recheck_reason`, A의 `supply_reconfirm`. 열린 `supply_out_of_stock`은 먼저 닫음 |
| TRN-SUPPLY-09 | `재확인필요`, A 확인 | `연결됨`, 구성 전용 판을 지금 값으로, 필요하면 배수. `supply_reconfirm` 닫음 |
| TRN-SUPPLY-10 | `연결됨`, A | `해제됨`, `buyer`·`unlinked`. A의 `supply_unlinked` |
| TRN-SUPPLY-11 | `연결됨`, B | `해제됨`, `supplier`·`unlinked`. A의 `supply_unlinked` |
| TRN-SUPPLY-12 | `재확인필요`, A | 10과 같음. `supply_reconfirm`을 먼저 닫음 |
| TRN-SUPPLY-13 | `재확인필요`, B | 11과 같음. `supply_reconfirm`을 먼저 닫음 |
| TRN-SUPPLY-14 | `제안됨`, 거래 연결 회수와 같은 transaction | `해제됨`, `connection_ended`. 예외 없음, 알림은 거래 연결의 하나 |
| TRN-SUPPLY-15 | `연결됨`, 위와 같음 | 14와 같음. 열린 `supply_out_of_stock` 닫음 |
| TRN-SUPPLY-16 | `재확인필요`, 위와 같음 | 14와 같음. `supply_reconfirm` 닫음 |
| TRN-SUPPLY-17 | `연결됨`, B, 지금 공급가와 다름 | 공급가 제안 `open`, 앞의 것은 `superseded` |
| TRN-SUPPLY-18 | `연결됨`, A, 열린 제안 있음 | 제안 `approved`, 새 공급가 판 |
| TRN-SUPPLY-19 | `연결됨`, A, 열린 제안 있음 | 제안 `declined`. 공급가 판 그대로 |
| TRN-SUPPLY-20 | `연결됨`, A, 배수 ≥1 정수 | 구매 측 끝의 `quantity_multiplier`. 올린 줄은 그대로 |
| TRN-SUPPLY-21 | `연결됨`, B 원천으로 다시 계산한 공유 상태가 `out_of_stock` | B의 outbox → 전파가 `last_shared_state`, A의 `supply_out_of_stock`. 차수에서 빼는 것은 게시 시점의 계산이라 전파를 기다리지 않음. 뺀 주문은 배정 없는 `발주대기`로 남고, 예외가 열려 있는 동안 설정을 저장해도 다시 싣지 않음(§27.6) |
| TRN-SUPPLY-22 | `연결됨`, 공유 상태가 `out_of_stock`이 아님 | 전파가 `last_shared_state`, `supply_out_of_stock` 닫음. 같은 transaction에서 뺐던 주문을 다음 차수에 넣음(§27.6) |

거래 연결이 끊길 때 이미 `해제됨`인 상품 연결은 14~16의 대상이 아니다. 그 때문에 열려 있던 A의 `supply_unlinked`는 같은 transaction에서 닫는다(§19.28.1).

#### 19.28.8 확인한 것과 migration에서 시험할 것

2026-12-24에 버리는 격리 PG 17.12에 main `eaac2af`의 schema.sql을 올리고, 위 규칙을 초안 SQL로 만들어 확인한 뒤 지웠다. 초안은 핵심 제약만 담은 것이라 migration 검증이 아니다.

| 확인한 것 | 결과 |
| --- | --- |
| 지금 schema에 `sale_option` 원인 예외를 넣음 | 23514 `알 수 없는 예외 도메인` |
| guard에 갈래를 더한 뒤 | 저장됨. 없는 옵션과 모르는 도메인은 여전히 23514 |
| 같은 옵션에 내 재고 예외 둘 / 거래처 상품 예외 둘 / 하나씩 | 23505 / 23505 / 저장됨 |
| 종류를 바꿀 때 새 행 먼저 / 옛 행을 닫고 새 행 | 23505 / 저장됨 |
| `inventory_balances`에 `id`가 없을 때 재고 사건 | `so_event_guard`가 열 없음 오류. 생성 열 `id`가 있으면 저장됨 |
| 10개·5개 기록에 입고 12, 상관없는 입고 3, 입고 9 | 10·2로 줄고 하나 닫힘, 그대로, 나머지 3만 줄고 닫힘 |
| 들어온 수량보다 작게, 0으로 고침 | 23514 |
| 동시 입고 200건(8연결)과 고치기 25건 | 교착 0, 현재고 = 원장 합, 들어온 수량 = 근거 합, `balance_after` 어긋남 0 |
| 음수 잔액이 낀 5년 지난 줄 접기, 다시 접기, 1년 뒤 접기 | 합 유지, 두 번째는 변화 없음, 최근 복원 줄이 지운 출고를 가리켜도 됨 |
| 일반 DELETE·UPDATE | 불변 guard가 23514 |
| 끄기와 출고를 동시에(잔액·설정만 둔 작은 표) | 끄면서 `재확인대기`로 바꾸면 끄기가 먼저일 때 0행, 출고가 먼저일 때 한 번 차감 뒤 꺼짐. `확인됨`을 남기고 설정을 조인한 조건은 끄기가 먼저여도 차감됨 |
| 원장에 줄이 있는 채로 받은 발주 줄 열·FK·CHECK 추가 | 추가됨. 다른 옵션의 줄과 참조 중인 줄의 삭제는 FK가 거부 |

돌리지 않은 것: 닫힌 예외 지우기, RLS와 앱 역할, 주문 파기와 함께 돌리기, 판매자가 넣는 값의 음수 CHECK, "나가지 않았어요", 공급 상품 연결 전부. 재고 migration(T277-126)은 위 전부와 RLS·음수 CHECK·취소 복원 재생·주문 파기 뒤 원장 합·닫힌 예외 지우기를 시험한다. SPL-1은 상품 연결의 전이 22개, 열린 공급가 제안 하나, 거래 연결 종료 때 예외 0건을 시험한다.

**목표 재고와 "나가지 않았어요"의 시험(T277-216).** 규칙은 §19.22와 §19.25.3이다. 아직 돌린 것이 없다.

| 시험 | 작업 |
| --- | --- |
| 목표 재고: 안전 NULL·0에 목표 0은 거부, 1은 저장. 안전 20에 목표 20은 거부, 21은 저장. 저장된 안전 10·목표 15에 안전 20·목표 15를 보내면 `target_not_above_safety`와 20(저장된 10이 아님). 보낸 안전재고가 null이면 null. 판도 다르면 목표의 거부가 먼저. 거부 뒤 값·판·접수가 그대로. 함수를 거치지 않은 쓰기는 23514 | T277-126 |
| 추천: 계산식에 안전 20·목표 20·현재고 20을 직접 넣어 20 | T277-126 |
| 다시 켜기(§19.25.8): 꺼진 옵션의 `resume`은 켬 + `재확인대기`이고 `on_hand`·원장 줄은 그대로, 판 +1과 사건 1건. 원장 줄이 없는 옵션(행이 없는 옵션, `미입력`에서 끈 옵션)의 `resume`은 `no_previous_balance`. 예전 잔액이 있는 꺼진 옵션의 `retain`·`count`·`initial`은 `resume_required`. 이미 켜진 세 상태의 `resume`은 `already_tracking`, 옛 판이면 `version_conflict`. 표의 나머지 칸도 모두. 거부 뒤 값·판·원장·사건·접수가 그대로 | T277-126 |
| 음수 잔액의 `resume`은 받고, 그 뒤 `retain`은 `count_required`, `count` 5는 -2에서 `adjustment` +7과 `확인됨` | T277-126 |
| `resume` 직후의 출고 확정은 `on_hand`와 원장이 그대로이고 원인 결과 `no_effect` 1건. `retain`이나 `count` 뒤 같은 출고 사건이 다시 와도 빼지 않고, 새 출고는 한 번 뺀다. `resume`·`count`와 출고를 두 세션에서 양쪽 순서로 | T277-126 |
| `resume`의 재생: 같은 키는 한 번만 저장. 그 사이 다시 껐으면 꺼진 채로 답함. 같은 키의 다른 method는 409 | T277-126 |
| `previousQuantity`: 켬 + `재확인대기`에서만 나오고 음수도 그대로. 끔·`미입력`·`확인됨`에는 없음. 거래처가 부르는 조회 결과에 없음 | T277-126, 거래처 조회는 T277-155 |
| 직접 출고: 전량 복원, 반품 일부 복원 뒤 나머지만 복원, 같은 키와 다른 키로 두 번 눌러 원장 줄 1개와 두 번 다 성공, 두 세션이 함께 누름. 되돌린 뒤 `cancel_confirmed_at`을 NULL로 바꾸고, 재고 관리를 끄고, 원 출고 줄을 접고 다시 눌러도 성공 | T277-126 |
| 거부 코드 넷이 각각 나오고, 둘 이상 맞으면 표의 위에 있는 것. 거부 뒤 원장·원인 결과·접수 0건이고 조건이 갖춰진 뒤 같은 키로 성공 | T277-126, 직배송은 T277-155 |
| 교환 재발송 출고는 대상 아님: 원 출고와 재발송 출고가 모두 있으면 원 출고만 되돌림. 직접 출고에 재발송 줄만 있으면 `not_deducted`, 직배송의 재발송 줄은 `not_cancelled` | T277-126, 직배송은 T277-155 |
| 음수에서 취소·반품 복원으로 0 이상이 되면 TRN-STOCK-15~17. 결과가 여전히 음수면 `불일치` 그대로 | T277-126 |
| 사는 쪽이 누름: A가 직배송 상품주문으로 직접 출고 함수를 부르면 `not_deducted`이고 A·B 원장이 그대로. A 세션이 `so_trade_confirm_not_shipped`를 부르면 거부. 앱 역할이 `so_trade_internal_primary_cancelled`를 직접 부르면 42501 | T277-155 |
| 다른 연결의 줄과 없는 줄은 같은 404. 끊긴 연결은 `link_revoked`, 끊기기 전에 성공한 같은 키는 `link_revoked_after_effect` | T277-155 |
| 직배송에서 두 번 누름: 같은 키와 다른 키, 두 세션. 원장 줄 1개. 배수가 2 이상이어도 되돌린 수는 B 단위의 출고 수 | T277-155 |
| 끊기와 함께 누름: 양쪽 순서. 누르기가 먼저면 복원이 남고, 끊기가 먼저면 `link_revoked`와 원장 그대로. 교착 0건 | T277-155 |
| A가 먼저 NULL로 바로잡음과 A의 주문이 파기됨: 둘 다 `not_cancelled`이고 답과 `can_confirm_not_shipped`가 같음. A의 파기 뒤 B의 받은 발주 줄과 원장 줄이 그대로. B가 누른 뒤 A가 바로잡으면 복원이 남고 다시 눌러도 성공 | T277-155 |
| 출고한 적이 없는 B는 A의 취소 여부와 상관없이 `not_deducted` | T277-155 |
| A에게 가지 않음: 누르기 앞뒤로 A의 사건·예외·알림·판과 A가 부르는 조회의 결과가 같음(공유 상태가 바뀌지 않는 수량). 공유 상태가 바뀌면 A에게 상태와 시각만 가고 원인·원장 줄·수량이 없음 | T277-155 |
| 접수: 복원 줄을 접으면 그 원인 결과를 가리키는 접수가 함께 지워지고, 그 뒤 같은 요청에 두 번째 복원이 없음 | T277-155 |
| 상품 연결만 끊은 옵션의 `supply_unlinked`가 그 거래 연결이 끊길 때 닫히고, 다른 거래 연결 때문에 열린 것은 남음 | T277-155 |

되돌리기: 재고 행과 `sale_option` 예외가 없을 때만 표·인덱스를 지우고 두 함수의 본문을 되돌린다. 하나라도 있으면 새 쓰기만 닫고 저장은 그대로 둔다(§19.24).

#### 19.28.9 남은 물음과 다음 작업에 넘길 것

앞 판의 물음은 R242로 모두 정해져 본문에 옮겼다. 남은 것은 서비스 기획 총괄에게 물은 둘(R360)이고 아직 답이 없다. 답이 오기 전의 동작을 함께 적는다.

| 물음 | 그때까지 |
| --- | --- |
| 출고 뒤에 센 수량으로 맞춘 옵션에서 "나가지 않았어요"를 누르면 두 번 더해질 수 있다. 예: 10개에서 1개가 출고 확정돼 9개인데 실제로는 나가지 않아 판매자가 세어 10개로 맞췄고, 그 뒤 누르면 11개다. 막나, 알리고 받나, 그대로 받나 | BR-020 문구대로 알림 없이 받는다 |
| 안전재고가 0이고 목표 재고가 없는 옵션이 0개가 되면 추천이 0이라, BR-020 문구대로면 넣은 발주가 없는데도 "발주 진행 중(0개)"이다. 무엇을 보이나 | 서버는 추천 0과 들어올 수량 0을 그대로 준다 |

다음 작업에 넘기는 것이다.

- **T277-126(재고 migration)**: `stockCauses`는 열린 예외의 kind(`stock_out`→`own`, `supply_out_of_stock`→`trading_partner`)에서 나온다. `recommendedOrderQuantity`는 저장하지 않는 계산값이다. 홈 snapshot에서 `stockCauses`를 고정할 자리는 T277-259가 만들었고(§30.3) `recommendedOrderQuantity`를 고정하는 방식은 그 작업이 정한다(§22.4). 재고 예외를 열 때 원인과 예외 종류의 대조도 그 작업이 더한다. `shared_state_code`와 `trade_shared_state_outbox`는 공급 측 끝 표가 있어야 쓰므로 재고 migration에 넣지 않고 SPL-1에 둔다.
- **SPL-1(공급 상품 연결 DB 작업, T277-155)**: 상품 연결의 `state_events` 대상을 정해야 한다. `so_event_guard`는 `seller_id`·`id`·`version`이 있는 표만 대상으로 읽는데 `trade_product_links`에는 `seller_id`가 없다. 판매자마다의 끝 행에 `id`·`version`을 두고 그 행을 대상으로 삼는 안을 권한다. 또 재확인 할 일이 보일 "바뀐 내용"(5kg → 3kg)은 구성 전용 판의 번호만으로 만들 수 없어 승인 때의 구성을 남길 자리가 필요하다.
- **T277-153(API)**: 보충 발주 적기·고치기·닫기·목록, 입고의 "보충 발주와 상관없음", "나가지 않았어요"(직접 출고와 직배송), 거절·거두기, 공급가 제안과 답, 배수 변경의 operation이 없다. 재고 관리를 다시 켜는 `resume`과 `previousQuantity`(§19.25.8·§19.25.4), 거래처 상품 재확인의 `taskKind`, 재고 불일치 상태, 이월 줄의 출처 값, `below_zero`·`count_required`·`resume_required`·`no_previous_balance`·`already_tracking`·`target_not_above_safety`와 "나가지 않았어요"의 거부 코드 넷(§19.25.3)의 오류, 받은 발주 줄의 `can_confirm_not_shipped`에 대응하는 B 전용 칸도 없다. 공급하는 쪽이 요청을 받을 때 볼 A의 상품·옵션 이름과 배수를 주는 열도 없다.

### 19.29 거래 상대의 회신과 초대 결정 (T277-161, T277-165 개정)

> 변경 이력: 2026-12-24 · 데이터베이스 설계 · T277-161(승인 R248·R250, PR #184). 2026-12-24 · T277-165 개정: 기획 확정(R245·R249·R251·R255·R263, PR #187·#189)과 조회·판의 합의(R262), 격리 PG17 대조(R259)를 반영했다. 같은 날 검수(R272)와 그 뒤의 기획(R273, PR #204. 교환 재발송의 끝, PR #205)을 반영했다. 2026-12-24 · T277-191: 검수 사진의 화소 상한을 25,000,000으로 바꾸고(R294) 보조 사진의 처리(R295), 초과의 거부 경로와 JPEG 미리보기(R302)를 적었다. 기준판은 main `69b8707`(기획은 `9e624a4`)이고, 기획은 [SERVICE_SPEC](../SERVICE_SPEC.md)의 BR-004·BR-009·BR-024, SCR-07과 BEH-ORDER·BEH-PO·BEH-CANCEL·BEH-RETURN·BEH-LINK다. **계약만 정했다. 여기 적은 표·열·제약·함수는 schema.sql에 없고, 만드는 migration도 코드도 없다.** 만드는 작업은 §19.29.9에 나눴다. §19.3~19.28의 같은 주제 문장과 다르면 이 절이 우선한다.

A는 발주한 판매자, B는 공급하는 판매자(거래 상대)다. 지금 schema.sql에 있는 것은 `claims`(교환 포함), `shipments`, `tracking_reservations`, `file_assets`, `asset_order_items`, `state_events`, 전이 표 `so_transition_rules`다. `trade_*` 표와 `so_trade_*` 함수는 모두 앞으로 만들 것이다.

#### 19.29.1 회신 종류와 A의 전이

| `reply_kind` | 대상 | `result` | 사유 | 그 밖의 필수 값 |
| --- | --- | --- | --- | --- |
| `confirm` | 발주 줄 | `confirmed` | 없음 | 없음 |
| `out_of_stock` | 발주 줄 | NULL | 종류(`reason_code`) 필수, 글은 `custom`일 때만 필수 | 없음 |
| `can_ship` | 발주 줄 | NULL | 없음 | 없음 |
| `stop` | 취소 클레임 | `중지함` / `이미출고` | 없음 | `이미출고`면 송장(`shipment_id`) |
| `arrival` | 반품·교환 클레임 | NULL | 없음 | 없음 |
| `inspection` | 반품·교환 클레임 | `정상` / `이상` | 종류 없음. `이상`이면 글을 적을 수 있음 | 사진: `이상`은 1~10장, `정상`은 0~10장 |

- `out_of_stock`은 **품절과 출고 불가를 모두 뜻한다.** 까닭은 종류로만 가른다: `sold_out`(품절), `discontinued`(판매 종료), `undeliverable_area`(배송할 수 없는 지역), `custom`(직접 쓰기). 이 회신은 취소 요청이 아니다. 배정, 발주 줄, 주문 금액, 판매처 상태는 바꾸지 않는다. 원 발주 줄은 A가 대체 공급처를 고를 때(TRN-ORD-18) 끝난다.
- `can_ship`은 품절로 답한 줄을 "보낼 수 있어요"로 고치는 회신이다.
- 도착과 검수는 반품과 교환이 같다. 부분 수량은 저장하지 않는다.
- 저장한 회신은 덮어쓰지 않는다. 고치는 회신은 **새 행**이고 앞의 행은 이력으로 남는다. 지금 값은 A의 이행과 클레임 상태다. 송장은 새 판으로 고친다(TRN-ORD-23).

**줄 회신이 남기는 전이.** 대상 줄은 §19.29.10의 순서로 찾고 잠근다.

| 회신 | 이행의 출발 상태 | 같은 transaction에 남기는 전이 | 받지 않는 경우 |
| --- | --- | --- | --- |
| `confirm` | `발주전송됨` | TRN-ORD-09 | 끝난 줄 |
| `out_of_stock` | `발주전송됨` / `공급사확인` | TRN-ORD-16 / TRN-ORD-17. **교환 재발송 줄이면 TRN-RET-08도** | 끝난 줄. 취소 요청이 먼저 감지돼 `출고중지요청`이 된 줄(출고 중지에 답해야 함) |
| `can_ship` | `공급사불가` | TRN-ORD-40. **교환 재발송 줄이면 TRN-RET-22도** | 끝난 줄(대체 공급처를 정함). 그 상품주문에 열린 취소 클레임이 있음. 재발송 줄인데 교환 클레임이 `판매처처리대기`가 아님(판매처가 교환을 끝냄). 반품·교환 클레임이 열려 있는 것은 막지 않음 |

- "대체 공급처를 정하지 않음"은 그 줄이 끝나지 않았고(`po_lines.ended_at IS NULL`) 이행이 아직 `공급사불가`인 것으로 본다. TRN-ORD-18은 둘 다 바꾼다.
- **교환 재발송 줄의 품절은 회신 한 번이다.** 교환 재고가 없다는 회신을 따로 받지 않는다. 클레임은 그 이행의 `fulfillment_runs.replacement_claim_id`로 찾는다. 재발송을 대체 공급처가 맡았으면 그 클레임의 `trade_link_claims` 행은 원 공급처의 연결을 가리키므로, 귀속 행에서 찾으면 놓친다. 내부 함수는 이행 행과 클레임 행의 증거를 따로 넣는다(§19.26.2).

**`stop`이 남기는 전이.** 판매처가 이미 취소를 완료했는지는 클레임이 시작된 까닭이 아니라 **잠근 뒤에 읽은 판매처 상태**로 본다.

| 클레임 / 이행 | 회신 | 판매처가 취소를 완료하지 않음 | 판매처가 이미 취소를 완료함 |
| --- | --- | --- | --- |
| `출고확인중` / `출고중지요청` | `중지함` | TRN-ORD-14, TRN-CAN-04 | TRN-ORD-14, TRN-CAN-21, TRN-ORD-28 |
| 같음 | `이미출고` | 송장, TRN-ORD-15, TRN-CAN-05 | 왼쪽 전부와 TRN-ORD-31 |
| `판매자확인필요` / `출고중지요청` (응답 기한이 지난 뒤의 늦은 답) | `중지함` | TRN-ORD-14, TRN-CAN-07 | TRN-ORD-14, TRN-CAN-29, TRN-ORD-28 |
| 같음 | `이미출고` | 송장, TRN-ORD-15, TRN-CAN-08 | 왼쪽 전부와 TRN-ORD-31 |
| `판매처처리가능` / `출고중지됨` (자기 "중지함"을 고침) | `이미출고` | 송장, TRN-ORD-41, TRN-CAN-41 | **거부** |

- "송장"은 `shipments` 새 판과 `tracking_reservations`의 번호 예약이다.
- **늦은 답은 A가 아직 답하지 않았을 때만 받는다.** A가 먼저 답했으면 클레임이 `판매자확인필요`를 떠났으므로 출발 상태에서 거부된다.
- **`중지함`을 `이미출고`로 고치는 것은 자기 답만이다.** 그 **클레임**을 `판매처처리가능`으로 옮긴 마지막 사건(TRN-CAN-04·07)의 행위자가 이 연결의 상대이고, 그 클레임의 마지막 `stop` 회신이 이 연결의 `중지함`이어야 한다. A가 직접 답해 TRN-CAN-07이 된 건은 거부한다. 상품주문으로 찾지 않는다. 앞서 철회된 취소의 `중지함`을 지금 클레임의 답으로 잘못 볼 수 있다.
- 판매처가 이미 취소를 완료한 칸의 전이는 회신 행과 **한 transaction**에 넣는다. ORD-28과 ORD-31은 `system` 사건이다. `중지함`의 끝은 `이행중단`/`취소완료`이고, `이미출고`의 끝은 `이행중단`/`출고됨`이며 클레임은 열려 있다. 뒤의 것은 긴급 예외 "취소된 주문 출고 — 반송 처리 필요"와 손실 위험 기록을 함께 남기고, 판매처에 송장을 반영하는 작업은 만들지 않는다.
- `stopped_at`과 그 사건의 `occurred_at`은 판매처가 준 취소 완료 시각으로 같게 적고 출처는 `channel`이다. 판매처가 시각을 주지 않았으면 `order_items.cancel_confirmed_at`이고 출처는 `collection_confirmation`이다(§26.3). **회신 시각이 아니다.** 회신을 저장하면서 `cancel_confirmed_at`을 고치지 않는다.
- 그 뒤 A의 대표가 반송 처리를 표시하면 TRN-CAN-22로 클레임이 닫힌다. `closed_at`을 함께 적는다. 종결 30일 뒤가 가림 기한이다.
- `이미출고` 뒤 고객이 철회하면 TRN-CAN-38로 클레임이 닫히고 송장 반영이 이어진다. 판매처 취소 완료를 먼저 수집해 이행이 `이행중단`이 된 뒤에는 38을 거부한다.

**도착과 검수가 남기는 전이**

| 회신 | 클레임의 출발 상태 | 전이 | 받지 않는 경우 |
| --- | --- | --- | --- |
| `arrival` | `회수진행` | TRN-RET-02 | 그 밖의 모든 상태. 회수 기한이 지나 `판매처처리대기`가 됐으면 도착 대신 검수 결과를 보낸다 |
| `inspection` | `검수대기` | TRN-RET-03 | |
| `inspection` | `판매처처리대기` | TRN-RET-20(상태는 그대로) | 판매처의 처리가 끝남. A가 직접 기록한 검수(TRN-RET-19)가 마지막 검수임. 재발송이 다른 공급처로 간 뒤의 원 공급처(§19.29.10) |

- **"판매처의 처리가 끝나기 전"은 클레임이 아직 `판매처처리대기`인 것이다.** 처리가 끝나면 TRN-RET-05·09·25로 떠난다. 교환이 승인됐다가 재고가 없어 돌아온 건(TRN-RET-08)도 판매처의 처리가 끝난 것이 아니므로 받는다.
- 마지막 검수는 그 클레임의 TRN-RET-03·19·20 사건 가운데 `aggregate_version`이 가장 큰 것이다. 그것이 19면 거부한다. 상태만 보고는 19와 03을 가르지 못한다.
- **지금 결과는 `target_version`이 가장 큰 검수 회신이다.** `occurred_at`으로 고르지 않는다. 앞선 시각이 적힌 나중 회신이 있으면 순서가 뒤집힌다. 앞의 결과는 이력으로 남고 할 일은 1건 그대로다. A가 직접 기록한 검수(TRN-RET-19)만 있으면 회신 행이 없고 그 기록이 지금 결과다.

**줄의 답이 발주서에 주는 효과.** 그 차수에서 공급처에 전달된 줄(§23.12)을 **지금 상태**로 센다. 회신 이력으로 세지 않는다. 이 셈이 확인완료 조건의 원본이다.

| 줄의 지금 상태 | 셈 |
| --- | --- |
| `발주전송됨` | 답을 기다리는 줄 |
| `공급사확인`("보낼 수 있어요"로 돌아온 것 포함) | 확인 |
| `송장수령`, `송장오류`, `송장반영중`, `반영확인필요`, `발송처리완료` | 송장. 확인 회신 없이 송장만 와도 같다 |
| `이행중단`, `수취인가림` | 그 줄의 이행에 공급처의 송장(`shipments`)이 있으면 송장, 없으면 세지 않음. 전이 번호로 가르지 않음 |
| `공급사불가`, `출고중지요청`, `출고중지됨` | 세지 않음. 확인했다가 이 상태가 된 줄도 같다 |
| 끝난 줄(`po_lines.ended_at`, 대체 공급처로 넘어감) | 세지 않음. 그 이행은 새 공급처의 것이므로 상태를 보지 않음 |

| 기다리는 줄 | 확인·송장 | 차수가 `전달됨` | 차수가 `무응답` |
| --- | --- | --- | --- |
| 1건 이상 | — | 그대로 | 그대로 |
| 0건 | 1건 이상 | TRN-PO-11 | TRN-PO-13 |
| 0건 | 0건 | 그대로 | TRN-PO-37 |

- 확인완료가 된 뒤 확인한 줄이 품절이나 취소로 바뀌어도 확인완료는 되돌리지 않는다. 철회나 거부로 기다리는 줄이 다시 생겼을 때만 TRN-PO-40으로 `전달됨`이 된다.
- **부르는 때:** 회신과 송장을 저장할 때, 그리고 취소 감지(TRN-ORD-12·13), 철회와 거부(TRN-ORD-29·30)처럼 줄의 상태를 바꿀 때다. 상태를 바꾼 것과 **같은 transaction에서** 센다.
- **행위자:** 회신이나 송장으로 일어난 TRN-PO-11·13은 그것을 보낸 상대의 사건이다. A가 공급처의 답을 직접 기록했으면 A 대표의 사건이다. 마지막으로 기다리던 줄이 취소 감지로 빠져서 일어난 TRN-PO-11·13은 `system` 사건이다. 이 순간에 답한 공급처가 없기 때문이다. 확인한 사람과 시각은 그 줄들의 확인 회신에 이미 남아 있다. TRN-PO-37·40은 언제나 `system`이고 상대가 남길 수 있는 목록에 넣지 않는다.
- **시각:** 이 사건들의 `occurred_at`은 셈을 바꾼 그 변경의 시각이다. 처음 전달이나 처음 확인의 시각을 넣지 않는다(§23.12).
- 셈은 `so_batch_answer_counts`(T277-157)다. 회신 함수와 취소를 저장하는 쪽은 그 셈을 부른다. TRN-PO-37·40의 조건은 commit 때 DB도 확인한다.

**할 일은 주문마다 1건만 남긴다.** 아래는 DB가 막지 않는다. `exception_open_cause`는 종류와 원인이 같을 때만 하나로 묶으므로 품절과 교환 불가가 함께 열릴 수 있다. 함수의 의무다. 예외의 사건은 모두 `system`이다.

| 일 | 닫는 할 일 | 여는 할 일 |
| --- | --- | --- |
| 품절(TRN-ORD-16·17), 재발송 줄이 아님 | — | 공급사 품절 |
| 재발송 줄의 품절(+ TRN-RET-08) | — | 교환 불가 하나만. 공급사 품절은 열지 않음 |
| 품절 뒤 취소 요청 감지(TRN-CAN-39) | 공급사 품절 | 판매처에서 승인 |
| 그 취소가 철회·거부됨(TRN-CAN-18·33, 이행이 `공급사불가`) | 판매처에서 승인 | 공급사 품절을 새 행으로 다시 엶 |
| 취소 완료(TRN-CAN-09·40과 TRN-ORD-19) | 공급사 품절 또는 판매처에서 승인 | — |
| 보낼 수 있어요(TRN-ORD-40) | 공급사 품절 | — (앱 안 알림만) |
| 재발송 줄의 보낼 수 있어요(+ TRN-RET-22) | 교환 불가 | — (앱 안 알림만) |
| 대체 공급처(TRN-ORD-18, 재발송 줄이면 + TRN-RET-21) | 공급사 품절, 재발송 줄이면 교환 불가 | — |
| 교환이 끝나 재발송하지 않음(TRN-ORD-42) | 교환 불가 | — |
| 거부나 철회로 끝남(TRN-RET-09·24·25)이고 도착이나 검수 기록이 있음. 반품과 교환이 같음 | — | 회수한 물건을 고객에게 돌려보내기 |
| 교환 승인 뒤 다른 결과(§19.29.7) | — | 클레임 확인 필요. 판매처 값이 교환 승인으로 돌아오면 닫음 |

**빠뜨려도 DB가 막지 않는 짝.** 짝이 되는 전이를 함께 넣는 것은 함수의 의무이고, 하나를 뺀 음성 시험을 §19.29.9에 둔다.

| 이것을 저장할 때 | 함께 저장하거나 확인할 것 | 빠뜨리면 |
| --- | --- | --- |
| `이미출고`(TRN-CAN-05·08), 판매처가 취소를 완료함 | TRN-ORD-31. 취소 완료를 수집하는 쪽도 이행이 `송장수령`이고 클레임이 `출고됨`이면 넣음 | 취소 완료를 확인했고 `출고됨`이면 DB가 23514로 거부(§29.3). 확인을 적지 않으면 취소된 주문의 송장이 판매처에 반영될 수 있음 |
| 늦은 `중지함`(TRN-CAN-29) | TRN-ORD-28 | DB가 `23514`로 거부(CAN-21도 같음) |
| 재발송 줄의 품절 | TRN-ORD-16·17과 TRN-RET-08 둘 다 | 한쪽만이면 DB가 `23514`로 거부(§32.2) |
| 재발송 줄의 `can_ship` | TRN-ORD-40과 TRN-RET-22 둘 다 | 교환 불가 할 일이 남음 |
| 교환이 TRN-RET-05·09·25로 끝나고 재발송 이행이 `공급사불가` | TRN-ORD-42. `공급사불가`면 지금의 품절 뒤에 대체 공급처를 정하지 않은 것이다. TRN-ORD-18의 이력이 있어도 거부하지 않는다 | DB가 `23514`로 거부(§32.2) |
| 정상 교환의 끝(TRN-RET-07), 우리가 만든 재발송 이행(`kind='replacement'`)이 있음 | TRN-ORD-45(`송장수령` → `발송처리완료`). `closed_at`, `dispatched_confirmed_at`, 두 사건의 `occurred_at`이 같다. 판매처가 새로 만든 재발송 주문은 TRN-ORD-24로 끝나므로 넣지 않는다 | DB가 `23514`로 거부(§32.2) |
| TRN-CAN-38 | 이행이 `이행중단`이 아닌지 확인 | T277-171부터 DB가 23514로 거부(§29.3) |

**누가 지키나**

| 지키는 곳 | 지키는 것 |
| --- | --- |
| DB의 CHECK·FK·UNIQUE | 종류·결과·사유 종류·글·송장 조합, 줄과 클레임 가운데 하나만, 같은 A 소속, 같은 요청의 두 번째 회신, 한 판에 회신 하나 |
| DB의 트리거 | 회신과 짝인 전이 사건이 같은 transaction에 있음, 검수 사진 수, 저장한 회신의 수정 금지, 정리된 사진을 붙이지 못함 |
| DB의 `state_events` CHECK | 상대가 남길 수 없는 전이(§19.29.4) |
| 앱 transaction(공개 함수와 내부 함수) | 활성 연결, 귀속, 잠금 순서, 끝난 줄, 기대 판, 출발 상태, 자기 답인지, 종류에 맞는 클레임, 위 두 표 |

#### 19.29.2 회신과 송장의 저장

새 FK는 **모두 `DEFERRABLE INITIALLY DEFERRED`**다. 지연하지 않으면 5년 파기가 부모를 먼저 지울 때 `23503`으로 멈춘다.

**`trade_replies`**(신규, A 소유, FORCE RLS, `seller_id = so_seller_id()` 정책). 앱 역할에 직접 INSERT·UPDATE·DELETE 권한을 주지 않는다.

| 열 | 자료형 | NULL | 뜻과 참조 |
| --- | --- | --- | --- |
| `id` | uuid | 아니오 | PK. `UNIQUE(seller_id,id)` |
| `seller_id` | uuid | 아니오 | A. `sellers` FK |
| `trade_link_id` | uuid | 아니오 | `(seller_id,trade_link_id)` → `trade_link_ends` |
| `batch_id`, `line_id` | uuid | 줄 회신이면 둘 다 필수, 아니면 둘 다 NULL | `(seller_id,batch_id,order_item_id,line_id)` → `po_lines` |
| `claim_id` | uuid | 클레임 회신이면 필수, 아니면 NULL | `(seller_id,order_item_id,claim_id)` → `claims` |
| `order_item_id` | uuid | 아니오 | `(seller_id,order_item_id)` → `order_items` |
| `reply_kind`, `result` | text | `result`는 위 표대로 | 허용 값은 §19.29.1 |
| `reason_code` | text | `out_of_stock`이면 필수, 아니면 NULL | 사유 종류. **가릴 때도 남긴다** |
| `reason` | text | `custom`이면 필수, `이상`이면 선택, 아니면 NULL | 사유 또는 이상 내용 글. 공백만 있는 값은 거부 |
| `reason_redacted_at` | timestamptz | 예 | 글을 지운 시각. 글이 없던 회신은 끝까지 NULL |
| `target_version` | bigint | 아니오 | 이 회신의 전이가 만든 대상의 판. 줄 회신이면 이행의 `version`, 클레임 회신이면 클레임의 `version`. 그 사건의 `state_events.aggregate_version`과 같다 |
| `shipment_id` | uuid | `이미출고`면 필수, 아니면 NULL | `(seller_id,shipment_id)` → `shipments` |
| `caller_seller_id`, `caller_user_id` | uuid | 아니오 | B와 그 대표. **FK 없음** |
| `caller_receipt_ref` | uuid | 아니오 | B의 `trade_command_receipts.id`. FK 없음 |
| `client_request_uuid`, `request_digest` | uuid, text | 아니오 | 요청 키와 지문 |
| `occurred_at`, `recorded_at` | timestamptz | 아니오 | `recorded_at >= occurred_at` |

```sql
-- 앞으로 만들 제약이다. 지금 DB에는 없다.
CHECK ((batch_id IS NOT NULL AND line_id IS NOT NULL AND claim_id IS NULL)
    OR (batch_id IS NULL AND line_id IS NULL AND claim_id IS NOT NULL)),
CHECK (CASE reply_kind
  WHEN 'confirm'      THEN line_id  IS NOT NULL AND result IS NOT NULL AND result = 'confirmed'
                           AND reason_code IS NULL AND num_nonnulls(reason, reason_redacted_at) = 0
  WHEN 'can_ship'     THEN line_id  IS NOT NULL AND result IS NULL
                           AND reason_code IS NULL AND num_nonnulls(reason, reason_redacted_at) = 0
  WHEN 'out_of_stock' THEN line_id  IS NOT NULL AND result IS NULL
                           AND reason_code IS NOT NULL
                           AND reason_code IN ('sold_out','discontinued','undeliverable_area','custom')
                           AND num_nonnulls(reason, reason_redacted_at) = CASE reason_code WHEN 'custom' THEN 1 ELSE 0 END
  WHEN 'stop'         THEN claim_id IS NOT NULL AND result IS NOT NULL AND result IN ('중지함','이미출고')
                           AND reason_code IS NULL AND num_nonnulls(reason, reason_redacted_at) = 0
  WHEN 'arrival'      THEN claim_id IS NOT NULL AND result IS NULL
                           AND reason_code IS NULL AND num_nonnulls(reason, reason_redacted_at) = 0
  WHEN 'inspection'   THEN claim_id IS NOT NULL AND result IS NOT NULL AND result IN ('정상','이상')
                           AND reason_code IS NULL
                           AND num_nonnulls(reason, reason_redacted_at) <= CASE result WHEN '이상' THEN 1 ELSE 0 END
  ELSE false END),
CHECK ((result IS NOT DISTINCT FROM '이미출고') = (shipment_id IS NOT NULL)),
CHECK (reason IS NULL OR btrim(reason) <> ''),
CHECK (target_version > 0),
CHECK (recorded_at >= occurred_at);
-- 전이 하나에 회신 하나
CREATE UNIQUE INDEX trade_reply_claim_version_once ON trade_replies (seller_id, claim_id, target_version) WHERE claim_id IS NOT NULL;
CREATE UNIQUE INDEX trade_reply_line_version_once  ON trade_replies (seller_id, line_id,  target_version) WHERE line_id  IS NOT NULL;
```

- 요청 키의 부분 UNIQUE 두 개는 그대로다: `(seller_id,trade_link_id,client_request_uuid,reply_kind,line_id) WHERE line_id IS NOT NULL`, `(seller_id,trade_link_id,client_request_uuid,reply_kind,claim_id,order_item_id) WHERE claim_id IS NOT NULL`.
- **짝 트리거(`trade_reply_event_check`):** INSERT에만 붙는 지연 제약 트리거다. commit 때 아래를 모두 만족하는 `state_events` 행이 없으면 `23514`다. 사건의 판은 식(표현식) 인덱스로만 유일해 FK로 걸 수 없다.
  - 같은 A, 같은 transaction, `aggregate_version = target_version`
  - `actor_type='trade_counterparty'`이고 `actor_trade_link_id`가 회신의 연결
  - 대상이 회신의 클레임, 또는 그 줄의 `po_lines.fulfillment_id`
  - 전이가 종류에 맞음: `confirm` 09, `can_ship` 40, `out_of_stock` 16·17, `중지함` CAN-04·07·21·29, `이미출고` CAN-05·08·41, `arrival` RET-02, `inspection` RET-03·20
- INSERT 때 `reason_redacted_at`이 채워져 있으면 거부한다. UPDATE도 트리거가 `23514`로 거부한다. 예외는 하나다. 소유자 함수가 `reason`을 NULL로 바꾸고 `reason_redacted_at`을 채우며 다른 열은 그대로인 UPDATE다.
- 사유와 이상 내용 글은 `trade_replies.reason`에만 둔다. 사건, 예외, 알림, 접수에 복사하지 않는다. 사유 종류는 개인정보가 아니므로 할 일과 알림에 쓸 수 있다.
- `arrival`·`inspection`이 반품이나 교환 클레임인지, `stop`이 취소 클레임인지는 내부 함수가 확인한다. 출발 상태가 맞지 않으면 전이가 거부되므로 DB도 한 번 더 막는다.

**`trade_reply_files`**(신규, A 소유, FORCE RLS). 회신에 붙은 사진이다.

| 열 | 자료형 | NULL | 참조 |
| --- | --- | --- | --- |
| `id`, `seller_id` | uuid | 아니오 | PK는 `id`, `UNIQUE(seller_id,id)`, `sellers` FK |
| `reply_id` | uuid | 아니오 | `(seller_id,reply_id)` → `trade_replies` |
| `order_item_id` | uuid | 아니오 | `(seller_id,order_item_id)` → `order_items`. 주문 기록을 파기할 때 이 행이 범위에 들어가게 한다 |
| `file_asset_id` | uuid | 아니오 | `(seller_id,file_asset_id)` → `file_assets` |

- `UNIQUE(seller_id,reply_id,file_asset_id)`. UPDATE는 거부한다. 검수를 다시 보낼 때 앞 회신의 사진을 새 회신에 다시 붙일 수 있다.
- **붙이기 트리거(BEFORE INSERT):** 파일 행을 `FOR SHARE`로 잠그고 `retention_fixed_at`이나 `deleted_at`이 있으면 `55000`으로 거부한다. 회신 전체가 저장되지 않는다. FK가 잡는 `KEY SHARE`는 기한을 고정하는 UPDATE와 겹치지 않아 충분하지 않다. 파일이 `사용가능`이 아니거나, 그 회신의 상품주문에 이어진 사진이 아니거나, 회신이 `inspection`이 아니면 `23514`다.
- **사진 수 트리거:** 짝 트리거와 같은 지연 제약 트리거 안에서 센다. commit 때 `이상`이 1~10장이 아니거나 `정상`이 10장을 넘으면 `23514`다. `trade_replies`의 INSERT에만 붙인다. UPDATE와 DELETE에 붙이면 가림과 5년 파기를 막는다. 저장이 끝난 회신에 사진 행만 나중에 더하는 것은 이 트리거가 세지 못한다. 이 표에 쓰는 것은 회신 함수뿐이고, 그 함수는 회신과 사진을 한 transaction에만 넣는다.

**사진 한 장의 한도**는 누가 막는지 이렇게 나눈다.

| 한도 | 막는 곳 |
| --- | --- |
| 한 회신에 10장까지, `이상`이면 1장 이상 | DB(위 트리거). 서버도 먼저 확인해 알아볼 수 있는 오류를 준다 |
| 한 장에 10MiB 이하, 25,000,000화소 이하 | 서버의 파일 검사. DB는 검사한 크기를 저장할 뿐 한도를 두지 않는다. 화소 수는 저장하지 않는다 |
| JPG·PNG·HEIC. HEIC은 운영 관문을 통과할 때까지 닫아 둔다 | 서버의 파일 검사(확장자가 아니라 내용). 검사를 통과하지 못하면 `사용가능`이 되지 않고, 붙이기 트리거가 그런 파일을 거부한다(§25) |

**화소를 세는 법(R294·R295).** 회전하기 전 온전한 원본의 가로 × 세로다. 25,000,000은 받고 25,000,001부터 거부한다. 회전 정보와 상관없이 같다. 한 파일에 사진이 여럿이면 대표 사진 한 장으로 센다. 대표 사진은 파일(컨테이너)이 지정한 정보로 정한다. 미리보기나 내장 썸네일의 치수로 판정하지 않는다. 서버는 한도를 넘은 사진을 저절로 줄여서 받지 않는다. 이 값은 거래 검수 사진에만 쓴다. [INFRA](INFRA.md) §5의 다른 이미지 제안값에는 적용하지 않는다.

**보조 사진(R295).** 대표가 아닌 사진은 화소 상한에 세지 않는다. 대신 파일 전체가 구조와 자원 한도 검사를 따로 받는다. 보조 사진만 골라 보이거나 회신에 붙일 수 없다. 대표를 정할 수 없거나 안전 범위를 벗어난 파일은 파일째 거부한다. 모두 서버 검사의 일이고 DB에 저장할 것은 없다. 자원 한도의 값, 허용할 보조 사진의 종류, 25,000,000화소를 검사하는 시간과 메모리는 아직 재지 않았고 T277-190에서 정한다.

화소 상한은 R249의 20MP에서 한 번 바뀌었고(R294), 용량과 화소는 기획이 다시 정할 수 있다. 그래서 DB 제약으로 굳히지 않는다. 한도를 넘은 사진의 처리는 §19.29.3이다.

**`shipments`(기존 표 변경).** 지금은 판매처에서 읽은 송장만 `submitted_by`를 비우고(T277-242, §36.6), [`fk_307`](../../packages/db/schema.sql)은 A의 대표만 받는다. B가 낸 송장을 담을 수 없으므로 거래 연결 송장에서도 비운다. NOT NULL은 이미 풀려 있고, T277-144가 CHECK 하나를 바꾼다.

```sql
ALTER TABLE shipments DROP CONSTRAINT shipments_marketplace_submitter,
  ADD CONSTRAINT shipments_submitter CHECK ((source IN ('marketplace', 'trade_link')) = (submitted_by IS NULL));
```

- 다른 출처의 송장은 지금처럼 제출자가 필수다. 두 FK(`fk_103`, `fk_307`)는 그대로 둔다. A의 대표를 대신 적지 않는다.
- 제출한 사람은 같은 transaction의 이행 사건(TRN-ORD-10·11·15·23·41)에 남긴다. `actor_id`가 B의 대표, `actor_seller_id`가 B, `actor_trade_link_id`가 연결이다.
- CHECK를 더하기 전에 `source='trade_link'`인 옛 행이 0건인지 센다. 있으면 멈추고 보고한다.

#### 19.29.3 검수 사진과 자유 글: 만들기, 붙이기, 지우기

**주인은 A다.** B 소유로 두면 A 주문의 가림 기한을 따르지 않고, B가 탈퇴하면 A의 증거가 사라진다. 엑셀 송장(`tracking_import`)은 지금처럼 B 소유다. `trade_link_files`에 더하는 열은 다음과 같다.

| 열 | 자료형 | 값 |
| --- | --- | --- |
| `uploaded_by_seller_id` | uuid | 올린 판매자(B). **FK를 걸지 않는다.** 걸면 B의 파기를 막는다 |
| `unused_delete_due_at` | timestamptz | 회신에 붙지 않은 사진을 지우는 기한. **올린 시각 + 24시간(24×3600초)**이다. 올릴 때 DB 시각으로 한 번 저장하고 바꾸지 않는다 |

CHECK는 `num_nonnulls(uploaded_by_seller_id, unused_delete_due_at, trade_link_claim_id) = CASE WHEN purpose = 'claim_attachment' THEN 3 ELSE 0 END`다.

24시간은 기획이 확정했다(R251). 이 값은 여기서만 정하고 다른 절은 이곳을 가리킨다. DEC-024·DEC-035의 보관 기간을 바꾸는 값이 아니라, 끝나지 않은 업로드를 치우는 시간이다.

**만들기.** 다음을 모두 확인한 뒤에만 A의 파일 행이 생긴다. 하나라도 아니면 아무 행도 만들지 않는다.

1. 호출자의 세션과 대표 자격, 활성 연결(`FOR SHARE`), 그 연결에 귀속된 클레임을 확인한다.
2. 상품주문을 잠그고 클레임을 잠근 뒤, 클레임이 **`검수대기`이거나 `판매처처리대기`**인지 본다. 뒤의 것은 검수 결과를 다시 보내거나 늦게 보내는 경우이며, §19.29.1에서 TRN-RET-20을 받는 조건과 같은 조건을 모두 확인한다. 판매처의 처리가 끝났으면 거부한다.
3. 같은 transaction에서 `file_assets`(seller_id=A, `contains_pii=true`), `asset_order_items`, `trade_link_files`(owner=A, `uploaded_by_seller_id`=B, `unused_delete_due_at`)를 넣는다.

상품주문에 잇는 일을 미루지 않는다. 잇지 않은 사진이 한 장이라도 있으면 그 판매자의 **다른 주문까지** 5년 파기가 `55000`으로 막힌다. 객체를 먼저 저장했는데 이 transaction이 거부되면 서버가 그 객체를 지운다.

**붙이기.** `inspection` 회신만 사진을 받는다. 회신을 저장할 때 위 2를 다시 확인한다. 올린 뒤에 판매처의 처리가 끝났으면 회신이 거부되고 그 사진은 붙지 않은 사진으로 남아 기한에 지워진다. 공개 함수는 그 사진이 같은 연결, 같은 클레임, 같은 B가 올린 것인지 본다. 붙지 않은 사진은 A의 자료가 아니다. A의 화면, 목록, 열람, 내보내기 어디에도 나오지 않는다. B는 연결이 활성인 동안만 자기가 올린 사진을 본다.

**한도를 넘은 사진.** 용량, 화소, 형식, 구조·자원 한도(§19.29.2)의 검사를 통과하지 못한 사진은 회신에 붙지 않는다. 거부는 그 사진에만 미친다.

| 넘은 것 | 거부하는 때(R302) | A의 행 | 객체 |
| --- | --- | --- | --- |
| 용량(10MiB 초과) | 받는 중. 413 `PAYLOAD_TOO_LARGE`로 끝낸다 | 만들지 않는다 | 이미 저장한 것이 있으면 서버가 지운다 |
| 화소(25,000,000 초과) | "만들기" 뒤의 검사. worker가 확정한다 | `file_assets`가 `거절됨`으로 끝나고 `INSPECTION_IMAGE_TOO_LARGE` 한 건을 `/file`에 저장한다(`file-inspection-v2`, §25.9). `사용가능`이 된 적이 없어 붙이기 트리거가 거부한다 | 붙지 않은 사진과 같다. A에게 보이지 않고 `unused_delete_due_at`에 지운다 |

형식 때문에 거부할 때 행이 생기는지는 R302에 없다. API 초안(PR #226)은 415로 끝낸다고만 적는다. 화소 초과의 업로드 응답 422 `PHOTO_PIXEL_LIMIT_EXCEEDED`(PR #226)는 저장된 거절 결과를 화면 문구로 보여 주는 것이며 따로 저장하는 값이 아니다.

- **이미 올린 사진:** 만들기는 사진 한 장마다 따로 하는 transaction이다. 한 장의 거부가 다른 사진의 행, 객체, `unused_delete_due_at`을 바꾸지 않는다. 다른 사진은 각자 올린 시각 + 24시간까지 붙일 수 있고, 거부가 그 기한을 늘리지도 줄이지도 않는다.
- **적던 글:** 회신을 보내기 전의 글은 DB에 없다. `trade_replies.reason`은 회신이 저장될 때 처음 생긴다. 그래서 적던 글을 남기는 것은 화면의 일이고 DB는 보존하지 않는다.
- **회신을 보낼 때:** 거부된 사진의 ID를 회신에 넣으면 회신 전체가 저장되지 않는다(`23514`). 앞서 올린 사진은 그대로 남으므로 거부된 ID를 빼고 다시 보낸다. 거부된 사진은 장수에 세지 않는다. `이상`이면 통과한 사진이 1장 이상 있어야 한다.

**JPEG 미리보기(R302).** 저장과 파기의 규칙은 §25.10에 있다.

- 사진이 검사를 통과할 때 위치 정보를 지운 JPEG 미리보기를 한 번 만들어 비공개로 저장한다. 원본의 파일 행(`file_assets.preview_object_key`)에 내부 객체 참조를 둔다.
- 미리보기를 볼 때마다 원본과 같은 인가, 가림, 만료를 확인한다.
- 파기는 원본과 미리보기의 삭제를 **모두 확인한 뒤** 완료한다. 미리보기를 저장한 뒤 검사 확정이 실패했으면 그 미리보기도 정리한다.
- 미리보기가 있어도 HEIC의 운영 관문은 그대로다. 관문은 입력 형식을 여는 조건이다.

**A가 여는 조건.** 붙은 사진은 A의 자료이므로 §19.25.6의 "현재 연결 활성"은 B가 열 때만 요구한다. 연결을 끊은 뒤에도 A는 자기 클레임 기록에서 연다. 이미 가려진 주문에 뒤늦게 온 사진과 글은 자기 기한이 될 때까지 **A만** 연다. B는 이미 가려진 주문의 것을 보지 못한다. 그래서 A의 검수 사진은 수취인의 가림 여부가 아니라 그 파일의 `retention_fixed_at`·`deleted_at`으로 막는다.

**지우기.** 클레임이 열려 있으면 기존 파기 함수는 기한이 없어 사진을 지우지 못한다. 그래서 상대가 올린 사진의 기한만 고정하는 함수 `so_trade_photo_fix_retention(p_asset uuid)`를 새로 둔다. 파기 실행 문맥(A)에서만 부르고 앱 역할에는 EXECUTE를 주지 않는다. 상품주문, 파일 행 순서로 `FOR UPDATE`로 잠근 뒤 아래 기한이 지났을 때만 `delete_due_at`과 `retention_fixed_at`을 채운다. 그 뒤의 객체 삭제는 지금 있는 `so_prepare_asset_purge` → `so_finish_asset_purge`가 한다. 미리보기가 있으면 그 사이에 `so_finish_asset_preview_purge`로 미리보기의 삭제를 확인한다(§25.10).

| 사진 | 기한 |
| --- | --- |
| 회신에 붙지 않음 | `unused_delete_due_at`. **클레임이 열려 있어도 이 기한이 먼저다.** 이미 가려진 주문에 온 것도 같다 |
| 회신에 붙음, 주문이 아직 가려지지 않음 | 이 함수는 `23514`로 거부한다. 그 주문의 가림이 기존 경로로 함께 지운다. 다시 보낸 검수의 앞 사진도 같다 |
| 회신에 붙음, 이미 가려진 주문에 뒤늦게 옴 | 아래 늦은 자료의 기한 |

객체를 지운 뒤 파일 행은 삭제 증거로 남고 주문 기록과 함께 지워진다. 파일 귀속 행은 §19.26.10의 트리거가 `withdrawn`으로 바꾼다. 백업에는 다른 파기와 같이 7일까지 더 남을 수 있다. 붙이기와 지우기가 겹치면 먼저 저장된 쪽만 이긴다. 이미 지워졌거나 지우는 중인 사진(`retention_fixed_at`이 있음)을 가리키는 회신은 전체를 거부하고 사진을 다시 올리게 한다.

**자유 글.** 주문을 가릴 때 `so_purge_pii`가 그 상품주문의 `trade_replies.reason`을 비우고 `reason_redacted_at`을 적는다. 회신했다는 사실, 종류, 결과, **사유 종류**, 회신 사진 행은 남는다.

**이미 가려진 주문에 뒤늦게 온 사진과 글.** 가림이 끝난 주문에도 반품이 새로 생기면 회신이 올 수 있다. 지금은 가림 뒤에 생긴 사진이 하나라도 있으면 `so_purge_pii`가 `55000`으로 멈춘다. 다음과 같이 바꾼다.

- 기한은 기획이 확정했다(R255 3번). 그 상품주문에 열린 클레임이 있으면 기한이 없고, 모두 끝났으면 **마지막 종결 + 30일**이다. 올릴 때 열린 클레임을 요구하므로 클레임이 끝나면 기한이 반드시 생긴다. 사진과 글의 기한은 같다.
- `so_purge_pii`는 상대가 올린 늦은 사진(`trade_link_files.purpose='claim_attachment'`)을 만나면 멈추지 않고 건너뛴다. 다른 늦은 자산은 지금처럼 `55000`이다. 늦은 글은 이 기한이 지난 뒤에만 비운다.
- 이 기한은 **늦게 온 사진과 글에만** 건다. 주문의 `masked_at`, `retention_base_at`, 5년 파기 기한은 바꾸지 않는다.
- 파기 후보를 찾는 조회에 두 가지를 더한다: 가림은 끝났지만 늦은 사진이나 글이 남은 주문, `unused_delete_due_at`이 지난 붙지 않은 사진.

회신 행과 회신 사진 행은 A의 주문 기록과 함께 5년 뒤 지운다.

#### 19.29.4 상대가 남길 수 있는 사건

전이 표에는 누가 할 수 있는지가 없다. 내부 함수가 실수로 승인이나 거부의 전이를 부르면 지금은 DB가 막지 않는다. `state_events`에 CHECK를 더한다.

```sql
CHECK (actor_type <> 'trade_counterparty'
    OR domain NOT IN ('fulfillment','cancel','return','batch')
    OR transition_id IN (
      'TRN-ORD-09','TRN-ORD-10','TRN-ORD-11','TRN-ORD-14','TRN-ORD-15','TRN-ORD-16','TRN-ORD-17','TRN-ORD-23','TRN-ORD-40','TRN-ORD-41',
      'TRN-CAN-04','TRN-CAN-05','TRN-CAN-07','TRN-CAN-08','TRN-CAN-21','TRN-CAN-29','TRN-CAN-41',
      'TRN-RET-02','TRN-RET-03','TRN-RET-08','TRN-RET-20','TRN-RET-22',
      'TRN-PO-11','TRN-PO-13'))
```

- 이행·취소·반품·발주서의 전이 가운데 이 24개만 상대의 사건으로 저장된다. 판매처의 승인, 거부, 환불 확인은 들어 있지 않다. TRN-CAN-21·29는 판매처가 이미 끝낸 취소를 닫는 것이라 승인이 아니다.
- TRN-CAN-07·08·29는 A도 남기는 전이다. 행위자가 `owner`면 A가 직접 답한 것이고 `trade_counterparty`면 상대의 늦은 답이다. 이 차이로 자기 답인지 가린다(§19.29.1).
- TRN-ORD-22·28·31·42·45와 TRN-PO-37·40은 `system`, TRN-CAN-22와 TRN-RET-21은 A 대표의 사건이다. TRN-CAN-38·39·40은 `system`이다. 회신 때문에 열고 닫는 예외의 사건도 `system`이다.
- **TRN-PO-41은 이 목록에 없다.** 그래서 거래 상대의 41은 거부된다. 연결된 공급처가 발주 시각이나 쉬는 날을 바꿔 41이 생기는 길은 T277-195가 만들고, 그때 목록에 더한다(24개 → 25개, §27.13).
- 이 CHECK는 누가 남겼는지만 본다. 앞 답이 누구의 것인지, 대체 공급처를 정했는지, 판매처의 처리가 끝났는지는 함수가 본다.
- 행위자의 연결과 초대는 이렇게 묶는다. `actor_trade_link_id`와 `actor_seller_id`는 NULL을 허용하는 새 열이고, `actor_id`는 상대의 사용자 ID다. 확인 코드를 틀려 초대를 잠근 사람은 아직 판매자가 아닐 수 있으므로 이때 `actor_seller_id`는 NULL일 수 있다.

```sql
CHECK (actor_trade_link_id IS NULL OR actor_type = 'trade_counterparty'),
CHECK (actor_seller_id     IS NULL OR actor_type = 'trade_counterparty'),
CHECK (actor_type <> 'trade_counterparty'
    OR num_nonnulls(actor_trade_link_id, trade_link_invite_id) = 1),
CHECK (actor_type <> 'trade_counterparty' OR actor_trade_link_id IS NULL OR actor_seller_id IS NOT NULL)
```

#### 19.29.5 초대의 저장과 상태

**`trade_link_invites`**(신규, A 소유, FORCE RLS). 소비·회수·잠김 시각 열 대신 상태 열 하나를 둔다.

| 열 | 자료형 | NULL | 뜻과 제약 |
| --- | --- | --- | --- |
| `id`, `seller_id` | uuid | 아니오 | PK는 `id`, `UNIQUE(seller_id,id)`. `seller_id`는 A, `sellers` FK |
| `supplier_id` | uuid | 아니오 | A의 거래처 카드. `(seller_id,supplier_id)` → `suppliers` |
| `token_hash`, `confirm_code_hash` | text | 아니오 | `token_hash`는 UNIQUE. 원문은 저장하지 않는다. 확인 코드는 숫자 6자리 |
| `issued_by_user_id` | uuid | 아니오 | A의 대표. `users` FK |
| `issued_at`, `expires_at` | timestamptz | 아니오 | `CHECK(expires_at - issued_at = interval '168 hours')` |
| `failed_attempts` | integer | 아니오 | 기본 0, `CHECK(failed_attempts BETWEEN 0 AND 5)` |
| `state` | text | 아니오 | 기본 `초대대기`. 허용 값은 `초대대기`, `연결됨`, `초대거둠`, `초대거절됨`, `초대잠김`, `초대만료` |
| `version` | bigint | 아니오 | 기본 1, 1 이상. 상태가 바뀔 때만 1 올린다 |
| `state_changed_at` | timestamptz | 아니오 | 지금 상태가 된 시각 |
| `closed_at` | timestamptz | `초대대기`면 NULL, 아니면 필수 | 끝난 시각 |
| `decided_by_user_id`, `decided_by_seller_id` | uuid | `연결됨`·`초대거절됨`이면 둘 다 필수, 아니면 둘 다 NULL | 수락하거나 거절한 사람과 판매자. **FK 없음** |
| `accepted_link_id` | uuid | `연결됨`이면 필수, 아니면 NULL | 만들어진 연결. `trade_links` FK |

```sql
CHECK (state IN ('초대대기','연결됨','초대거둠','초대거절됨','초대잠김','초대만료')),
CHECK ((state = '초대대기') = (closed_at IS NULL)),
CHECK (num_nonnulls(decided_by_user_id, decided_by_seller_id)
     = CASE WHEN state IN ('연결됨','초대거절됨') THEN 2 ELSE 0 END),
CHECK ((state = '연결됨') = (accepted_link_id IS NOT NULL)),
CHECK ((state = '초대잠김') = (failed_attempts = 5))
-- 카드마다 열린 초대 하나
CREATE UNIQUE INDEX trade_link_invite_open_once ON trade_link_invites (seller_id, supplier_id) WHERE state = '초대대기';
```

`초대대기`가 아닌 상태는 모두 끝난 상태다. 끝난 초대의 UPDATE는 트리거가 `23514`로 거부하므로 다시 열리지 않는다. **거절한 까닭은 받지도 저장하지도 않는다.** 까닭을 담을 열을 만들지 않는다.

| 전이 | from → to | 사건의 행위자 | 조건과 효과 |
| --- | --- | --- | --- |
| TRN-LINK-01 | 초대없음 → 초대대기 | A 대표(`owner`) | 공급처 카드이고 활성 연결이 없음, 사업자명 있음 |
| TRN-LINK-02 | 초대대기 → 연결됨 | B 대표(`trade_counterparty`) | §19.29.6의 수락. 연결과 두 끝을 같은 transaction에 만듦 |
| TRN-LINK-03 | 초대대기 → 초대대기 | 사건 없음 | 코드가 1~4번째로 틀림. 횟수와 접수만 남김 |
| TRN-LINK-04 | 초대대기 → 초대잠김 | 코드를 넣은 사용자(`trade_counterparty`) | 코드가 5번째로 틀림 |
| TRN-LINK-05 | 초대대기 → 초대만료 | `system` | 기한이 지남 |
| TRN-LINK-06 | 초대대기 → 초대거둠 | A 대표(`owner`) | 거두기, 또는 같은 카드의 새 초대 |
| TRN-LINK-07 | 초대대기 → 초대거절됨 | B 대표(`trade_counterparty`) | §19.29.6의 거절 |
| TRN-LINK-08 | 초대대기 → 초대대기 | 사건 없음 | 자기 초대는 코드를 비교하기 전에 가른다(§19.29.6의 5). 나머지는 코드가 맞은 뒤에 가른다: 가입을 마치지 않음, 사업자명 없음, 이미 같은 방향으로 연결됨. 초대, 횟수, 접수를 바꾸지 않음 |
| TRN-LINK-12 | 초대대기 → 초대거둠 | `system` | 초대한 판매자가 탈퇴를 접수함. 까닭은 `account_withdrawn` |

- **기한이 지났지만 아직 `초대대기`인 초대:** 새 초대를 만드는 transaction은 앞 초대를 먼저 `초대만료`(TRN-LINK-05)로 닫는다. 거둠으로 적지 않는다. 거두기도 같다. 만료 알림은 상태를 바꾼 transaction이 한 번 만든다. 읽기와 판정은 저장된 상태가 바뀌기 전이라도 `expires_at`을 본다.
- **사건:** 초대 사건은 **A의 `state_events`에만** 남긴다. domain은 `trade_link_invite`, 대상 열은 새 열 `trade_link_invite_id`(NULL 허용, `(seller_id,trade_link_invite_id)` → `trade_link_invites`)다. 수락 전에는 연결도 상대 판매자도 없어 `trade_link_end_id`를 쓸 수 없다. 만든 사건의 판은 1이다. 수락으로 생긴 연결의 사건과 연결을 끊은 사건은 지금처럼 **양쪽에** 남긴다. 그래서 TRN-LINK-02는 A의 초대 사건 하나와 양쪽의 연결 사건으로 남고, 전이 표에는 두 domain의 줄이 따로 있다.
- **A에게 보이는 것:** 상태, 만든 시각, 기한이다. 거절한 사람, 그 판매자의 이름과 ID, 거절한 시각은 주지 않는다. `decided_by_user_id`와 `decided_by_seller_id`는 앱 역할의 열 권한에서 뺀다(DB). 거절과 잠김 사건의 행위자와 시각을 조회 응답에 넣지 않는 것은 서버가 지킨다(앱).
- **탈퇴:** 판매자가 탈퇴를 접수하면 같은 transaction에서 그 판매자의 활성 연결(TRN-LINK-11)과 열린 초대를 닫는다. 수락 전에는 상대가 누구인지 모르므로 닫히는 초대는 **탈퇴한 판매자가 보낸 것**뿐이다. 닫힌 초대의 상태는 `초대거둠`이고 전이는 TRN-LINK-12(`system`)다. 상대가 링크를 열면 거둔 초대와 같은 답을 받고, 탈퇴했다는 말은 주지 않는다. 탈퇴한 쪽에 알리지 않는다.
- **`초대거둠`의 까닭:** 사건의 기존 열 `state_events.reason_code`에 남긴다. 새 열은 필요 없다. 직접 거두면 `revoked_by_owner`, 새 초대로 닫히면 `reissued`, 탈퇴로 닫히면 `account_withdrawn`이다(이름은 DB 제안). A에게만 남는 사건이고 거절에는 까닭을 적지 않는다.
- **초대한 판매자에게 가는 알림:** 거절·잠김·만료는 앱 안 알림과 거래처 카드에만 남기고 **휴대폰 알림(웹 푸시)은 보내지 않는다**(BR-024). 저장하는 방법은 §21의 "알림과 거래 연결"이다.

#### 19.29.6 코드 확인, 수락, 거절

세 동작은 같은 함수 뼈대를 쓴다. 같은 초대 행을 잠그고, 같은 횟수를 올리고, 같은 접수 표를 쓴다.

| 동작 | 함수(제안) | 성공했을 때 |
| --- | --- | --- |
| 코드 확인 | `so_trade_invite_check` | A의 사업자명을 돌려준다. 아무것도 쓰지 않는다. 가입을 마치지 않은 사용자도 할 수 있다 |
| 수락 | `so_trade_invite_accept` | 초대 `연결됨`, 연결과 두 끝, B의 판매채널, 사건, 접수 |
| 거절 | `so_trade_invite_decline` | 초대 `초대거절됨`, A의 사건과 앱 안 알림, 접수 |

확인했다는 사실은 저장하지 않는다. 그래서 수락과 거절에서도 **토큰과 코드를 다시 받는다.** 화면이 들고 있던 코드를 다시 보내면 사용자에게 두 번 묻지 않아도 된다.

**순서.** 세 동작이 같다. 앞 단계에서 끝나면 뒤 단계를 보지 않는다.

1. 로그인 세션을 확인한다(§19.25.11). 수락은 자기 `sellers` 행을 `FOR SHARE`로 먼저 잡되 사업자명이 없다는 판단은 7에서 한다. 코드가 틀린 것을 먼저 세어야 하기 때문이다.
2. 토큰으로 찾은 초대 행을 `FOR UPDATE`로 잠근다. 없으면 존재를 드러내지 않고 끝낸다.
3. 같은 사용자, 같은 키의 접수가 있으면 아래 재생 표를 따른다.
4. 초대가 끝난 상태거나 기한이 지났으면 그 상태의 답을 준다. **자기 초대여도 같다.** 기한은 **잠근 뒤의 `clock_timestamp()`**로 본다. `now()`는 transaction 시작 시각이라, 잠금을 기다리는 사이 기한이 지난 초대를 받아들인다.
5. **지금 세션의 판매자가 초대를 만든 판매자(`trade_link_invites.seller_id`)면 여기서 끝낸다.** 코드를 비교하지 않는다. 답은 `TRADE_INVITATION_SELF`(409)이고 초대, 횟수, 접수, 사건을 바꾸지 않는다. 그 판매자의 구성원이면 대표가 아니어도 같다.
6. 코드를 비교한다. 틀리면 횟수를 1 올리고, 5번째면 `초대잠김`으로 닫고, 접수를 남기고 끝낸다. **초대한 판매자의 이름을 주지 않는다.** 남은 횟수만 준다.
7. 코드 확인이면 여기서 이름을 주고 끝낸다. 수락과 거절은 가입을 마친 판매자의 대표인지 본다. 수락은 사업자명이 있는지, 같은 방향의 활성 연결이 없는지도 본다. 걸리면 초대, 횟수, 접수를 바꾸지 않는다(TRN-LINK-08). 사업자명이 없거나 이미 연결됐어도 거절은 할 수 있다.
8. 효과와 접수를 저장한다.

**자기 초대에서 새지 않는 것.** 5는 코드를 비교하기 전이므로 맞는 코드와 틀린 코드의 답이 같고, 코드가 맞았는지와 남은 횟수가 답에 없다. 다른 판매자와 가입을 마치지 않은 사람은 5에 걸리지 않고 6으로 간다. 로그인하지 않은 사람은 1에서 끝난다. 그래서 "내가 만든 초대"라는 답을 받는 사람은 만든 판매자뿐이다.

**틀린 코드는 예외가 아니라 결과로 돌려주고 commit한다.** 예외로 끝내면 올린 횟수가 되돌아간다. API가 오류로 응답하더라도 transaction은 commit한다.

**`trade_invitation_decision_receipts`**(신규, `trade_invitation_accept_receipts`를 대체). 초대, 사용자, 키마다 한 줄인 공유 표이며 함수로만 읽고 쓴다. A나 B의 업무 행에 FK를 걸지 않는다.

| 열 | 자료형 | NULL | 값 |
| --- | --- | --- | --- |
| `id`, `invite_id`, `issuer_seller_id` | uuid | 아니오 | 초대와 A |
| `deciding_user_id` | uuid | 아니오 | 요청한 사용자 |
| `deciding_seller_id` | uuid | `accepted`·`declined`면 필수, 아니면 예 | 그때 대표하던 판매자. 가입 전이면 NULL |
| `idempotency_key`, `request_digest` | uuid, text | 아니오 | 지문은 **초대 ID와 결정만** 담는다. 토큰, 코드, 판매자는 넣지 않는다 |
| `decision` | text | 아니오 | `check`, `accept`, `decline` |
| `result` | text | 아니오 | `accepted`, `declined`, `code_mismatch`, `locked` |
| `failed_attempts_after` | integer | `code_mismatch`·`locked`면 필수, 아니면 NULL | 그 요청을 센 뒤의 틀린 횟수. `code_mismatch`는 1~4, `locked`는 5. 남은 횟수는 5에서 뺀 값이다 |
| `result_link_id` | uuid | `accepted`면 필수, 아니면 NULL | 만들어진 연결 |
| `received_at` | timestamptz | 아니오 | 받은 시각 |

```sql
UNIQUE (invite_id, issuer_seller_id, deciding_user_id, idempotency_key),
CHECK (decision IN ('check','accept','decline')),
CHECK (result IN ('code_mismatch','locked')
    OR (decision = 'accept'  AND result = 'accepted')
    OR (decision = 'decline' AND result = 'declined')),
CHECK (result NOT IN ('accepted','declined') OR deciding_seller_id IS NOT NULL),
CHECK ((result = 'accepted') = (result_link_id IS NOT NULL)),
CHECK (CASE result
  WHEN 'code_mismatch' THEN failed_attempts_after IS NOT NULL AND failed_attempts_after BETWEEN 1 AND 4
  WHEN 'locked'        THEN failed_attempts_after IS NOT NULL AND failed_attempts_after = 5
  ELSE failed_attempts_after IS NULL END);
-- 초대 하나에 성공한 결정은 하나
CREATE UNIQUE INDEX trade_invitation_decided_once ON trade_invitation_decision_receipts (invite_id)
  WHERE result IN ('accepted','declined');
```

접수를 남기는 것은 수락과 거절의 성공, 그리고 코드의 틀림과 잠김뿐이다. 맞은 코드 확인, 끝난 상태나 기한으로 거부한 것, 자기 초대라 거부한 것(코드가 맞든 틀리든), 그 밖의 TRN-LINK-08은 접수를 남기지 않는다.

| 같은 키의 접수 | 판정 |
| --- | --- |
| 지문이 다름(같은 키로 거절 뒤 수락 등) | 키 충돌로 거부 |
| `code_mismatch`, `locked` | 같은 사용자면 저장된 결과를 준다. **코드를 다시 비교하지 않고 횟수도 올리지 않는다.** 남은 횟수는 접수의 `failed_attempts_after`로만 낸다. 초대의 지금 횟수로 계산하면 그 사이의 다른 오답 때문에 처음 답과 달라진다. 고친 코드는 새 키로 보내야 한다. 가입 전에 틀린 요청을 가입 뒤 같은 키로 보내도 같다 |
| `accepted`, `declined` | 그 사용자가 **지금도 `deciding_seller_id`의 대표일 때만** 저장된 결과를 준다. 자격을 잃었거나 다른 판매자의 대표가 됐으면 4로 가서 이미 끝난 초대로 거부한다 |
| 접수가 없음(맞은 코드 확인과 자기 초대를 다시 보낸 때 포함) | 지금의 초대 상태로 새로 판정한다 |

#### 19.29.7 잠금 순서와 경합

**순서**는 §12.1과 같다. 이 절의 동작에 필요한 것만 적으면 다음과 같다.

**인증 세션 → (필요하면) 자기 `sellers` 행 → 초대 행 → 거래 연결 행 → A의 상품주문 → 차수 → 이행·클레임 → `file_assets` → `trade_link_files`.** 같은 종류는 id 오름차순이다. 회신과 사진 올리기는 연결 행을 `FOR SHARE`로, 연결 끊기는 `FOR UPDATE`로 잡는다. 회신이 파일 행을 상품주문보다 먼저 잠그면 정리와 서로 기다리는 교착(`40P01`)이 난다.

READ COMMITTED에서 진 쪽은 잠금을 얻은 뒤 상태를 **다시 읽는다.** 먼저 commit한 쪽이 이긴다. 진 쪽은 아무것도 저장하지 않고 접수도 남기지 않으며 지금 상태를 받는다. 같은 키의 같은 요청이면 진 것이 아니라 재생이므로 처음 결과를 받는다(§19.29.10의 3). 끝난 줄이나 다른 공급처로 간 재발송이면 지금 상태를 주지 않는다(§19.29.10).

**회신의 경합.** "거부"는 §19.29.10의 순서로 판정한다. 회신은 잠근 뒤의 상태로만 판정하고 시각이 지났다는 것만으로 거부하지 않는다.

| 짝 | 먼저 만나는 잠금 | 회신이 먼저 | 상대가 먼저일 때 회신이 받는 것 |
| --- | --- | --- | --- |
| 중지함 ↔ 고객 철회 | 상품주문 | 철회도 성공. TRN-CAN-18과 ORD-29로 출고 재개 | 거부. 철회된 상태 |
| 이미 출고 ↔ 고객 철회 | 상품주문 | 철회도 성공. TRN-CAN-38로 닫히고 송장 반영이 이어짐 | 거부. 철회된 상태 |
| 이미 출고 뒤의 철회(TRN-CAN-38) ↔ 판매처 취소 완료 수집 | 상품주문 | 38이 먼저면 새 취소 클레임을 TRN-CAN-42로 열고 TRN-ORD-31로 끝냄 | 수집이 먼저면 이행이 `이행중단`이라 38을 거부 |
| 중지함·이미 출고 ↔ 응답 기한 초과(TRN-CAN-06) | 상품주문 | 기한 초과는 효과 없음 | **받음.** 늦은 답으로 TRN-CAN-07·08·29 |
| 늦은 답 ↔ A가 직접 답함(TRN-CAN-07·08·29) | 상품주문 | A가 지금 상태를 받음 | 거부. A의 답이 남음 |
| 중지함·이미 출고 ↔ 판매처 취소 완료 수집 | 상품주문 | 뒤의 수집이 이어서 끝냄(CAN-09와 ORD-28, 이미 출고면 ORD-31) | 회신이 한 transaction에서 끝냄(§19.29.1) |
| 중지함을 이미 출고로 고침(TRN-ORD-41·CAN-41) ↔ 판매처 취소 완료 수집 | 상품주문 | 수집이 TRN-ORD-31을 이어서 저장. 끝은 `이행중단`/`출고됨` | 거부. `이행중단`/`취소완료` |
| 중지함을 이미 출고로 고침 ↔ 고객 철회·판매처 거부 | 상품주문 | 철회는 TRN-CAN-38, 거부는 TRN-CAN-10. 송장 반영이 이어짐 | 거부. 이행이 다시 `발주전송됨`이고 송장은 송장 등록으로 냄 |
| 품절 ↔ 취소 감지 | 상품주문 | 취소는 TRN-CAN-39(이미 완료면 TRN-CAN-40·ORD-19). 출고 중지를 묻지 않음 | 거부. TRN-CAN-03으로 묻는 중이라 출고 중지에 답해야 함 |
| 품절 ↔ 송장 등록 | 상품주문 | 송장 거부 | 품절 거부 |
| 보낼 수 있어요 ↔ 대체 공급처 지정(TRN-ORD-18) | 상품주문 | A의 지정이 거부됨(`공급사확인`) | 거부. 끝난 줄이라 지금 상태를 주지 않음 |
| 보낼 수 있어요 ↔ 취소 감지 | 상품주문 | 취소는 TRN-ORD-13·CAN-03으로 묻기 시작 | 거부. 열린 취소 요청이 있음 |
| 재발송 줄의 품절·보낼 수 있어요 ↔ 판매처의 교환 처리(TRN-RET-05·09·25) | 상품주문 | 품절이 먼저면 처리가 ORD-42와 함께 끝냄. 보낼 수 있어요가 먼저면 클레임이 `재발송대기`다. 상태를 바꾸지 않고 아래 "교환 승인 뒤 다른 결과"로 남긴다 | 거부. 교환이 끝남 |
| 회신 ↔ A의 직접 검수 기록(TRN-RET-19) | 상품주문 | A가 지금 상태를 받음 | 거부. A의 기록을 바꾸지 않음 |
| 도착 ↔ 회수 기한 초과(TRN-RET-04)·고객 철회 | 상품주문 | 뒤쪽이 지금 상태를 다시 봄 | 거부. 지금 상태. 기한 초과 뒤에는 도착 대신 검수 결과를 보냄 |
| 검수 ↔ 회수 기한 초과(TRN-RET-04) | 상품주문 | 검수는 도착 뒤에만 되고 기한 초과는 효과 없음 | **받음.** TRN-RET-20 |
| 검수 ↔ 검수(다시 보내기) | 상품주문 | 뒤의 것도 저장. 판이 큰 쪽이 지금 결과 | 같음 |
| 검수 다시 보내기 ↔ 판매처 처리 완료·고객 철회 | 상품주문 | 둘 다 저장. 처리 완료가 뒤따름 | 거부. 끝난 상태 |
| 회신 ↔ 발주 취소 | 상품주문, 차수 | 취소가 지금 상태를 다시 봄 | 거부. 지금 상태 |
| 회신·사진 올리기 ↔ 연결 끊기 | 연결 행 | 회신과 사진이 A에 남고 그 뒤 끊김. 붙지 않은 사진은 기한에 지움 | `link_revoked`. 회신과 파일 없음 |
| 회신 ↔ B의 로그아웃·탈퇴 | 세션 행 | 회신이 남고 그 뒤 종료 | 인증 거부 |
| 회신 ↔ A의 탈퇴 | 연결 행 | 회신이 남고 그 뒤 끊김 | `link_revoked` |
| 사진 붙이기 ↔ 붙지 않은 사진 정리 | 상품주문 | 정리가 `23514`. 사진이 남음 | `55000`. 회신 전체가 저장되지 않음 |

이행과 클레임 사이의 짝(품절·취소 감지, 보낼 수 있어요·대체 공급처, 정정·취소 완료 수집, 늦은 답·A의 답, 38·수집, 검수·처리 완료)은 R259가 PG17의 두 세션으로 양쪽 순서를 돌린 결과다. 회신 함수가 아니라 전이를 직접 부른 시험이고, 그 뒤 정한 TRN-CAN-42와 TRN-RET-22는 이 경합 시험에 없었다. 함수가 생기면 표 전체를 다시 돌린다(§19.29.9).

**교환 승인 뒤 다른 결과.** 클레임이 `재발송대기`일 때 다음 네 경우는 클레임의 상태를 바꾸지 않고 "클레임 확인 필요"로 남긴다: 거부, 반품 전환, 고객 철회, 그리고 판매처는 교환 완료인데 재발송 건에 검증된 송장이 없음. 클레임을 끝내는 전이는 기획이 실제 사례가 나온 뒤 정한다(SERVICE_SPEC BEH-RETURN). 저장은 §32.3과 §32.4다.

- 재발송 이행이 `발주대기`면 같은 transaction에서 TRN-ORD-05로 멈춘다. 이미 공급처에 보낸 이행은 멈추지 않는다. 보내는 중이거나 받은 파일에 들었으면 값을 적고 결과나 답을 기다린다. 받은 파일이면 전달 확인을 발주서 1건으로 먼저 보여 준다(§33.1).
- TRN-ORD-06은 교환 승인으로 돌아와 확인 필요가 닫히거나, 취소가 철회·거부됐고 교환 승인이 유지된 때 쓴다(§33.2). 일반 주문의 "열린 클레임 없음"으로 풀지 않는다.
- 교환 클레임이 열려 있는 것만으로는 재발송 건을 보류하지 않는다. 재발송 건은 늘 그 클레임이 열린 채로 나간다.
- 재발송 주소의 기한은 이때부터 센다(§19.29.11의 나). 원 주문의 기한도 같은 시각부터 센다(§32.5).

**초대의 경합.** 모두 초대 행 하나로 정해진다. 진 쪽은 횟수를 올리지 않는다.

| 짝 | 거절이 먼저일 때 상대가 받는 것 | 상대가 먼저일 때 거절이 받는 것 |
| --- | --- | --- |
| 수락 | `초대거절됨`, 연결 없음 | `연결됨`, 연결 하나 |
| 거두기 | `초대거절됨` | `초대거둠` |
| 새 초대 | 새 초대가 생기고 앞 초대는 `초대거절됨` 그대로 | `초대거둠`(기한이 지났으면 `초대만료`) |
| 5번째 틀림(확인·수락·거절) | `초대거절됨`, 횟수 4 그대로 | `초대잠김` |
| 만료 처리 | `초대거절됨`, 만료는 효과 없음 | `초대만료` |
| 거절(다른 키) | `초대거절됨` | 같음. 같은 키면 재생 |

- **자기 초대**(§19.29.6의 5)는 초대, 횟수, 사건, 접수를 쓰지 않으므로 누구의 요청도 막지 않는다. 상대의 수락·거절·5번째 틀림, 거두기, 만료가 먼저면 자기 초대 답이 아니라 그 끝난 상태의 답이다. 접수가 없으므로 같은 키로 다시 보내면 그때 상태로 새로 판정한다.
- 초대한 판매자의 탈퇴(TRN-LINK-12)는 거두기와 같다. 먼저 끝난 쪽이 남는다.
- 새 초대는 앞 초대를 잠근 뒤 그 카드의 활성 연결을 **다시 본다.** 그 사이 수락됐으면 새 초대를 만들지 않는다.
- 열린 초대가 없을 때 새 초대 두 개가 동시에 오면 잠글 행이 없다. 하나는 `trade_link_invite_open_once`의 `23505`를 받고, 다시 읽어 처리한다.

**거래 명령의 재생.** 순서는 §19.25.1과 같다. 세션, 대표, 연결을 먼저 다시 보고 그다음 저장된 결과를 준다. B의 접수에는 회신 ID만 남긴다. 파일 주소나 열람 허가를 저장하지 않고, 재생할 때 그 회신의 사진을 다시 읽는다. 사진이 지워졌으면 처음 결과와 "파일은 지금 없음"만 준다. A의 기록이 먼저 파기되고 접수가 남아 있으면 결과와 완료 시각만 준다. 접수의 보관 기간은 §19.24다. 요청한 쪽이 탈퇴하면 접수가 회신보다 먼저 지워질 수 있다. 접수를 지운 뒤 같은 요청이 오면 새 요청으로 보고 지금 상태로 판정하며, 두 번째 효과는 출발 상태와 회신의 부분 UNIQUE가 막는다.

#### 19.29.8 정한 것과 미정

상태의 뜻, 기간, 누가 할 수 있는지는 기획(SERVICE_SPEC)이 정했다. 아래는 그것을 **저장하는 방법**으로 이 절이 정한 것이다.

| 정한 것 | 까닭 | 고르지 않은 것 |
| --- | --- | --- |
| "보낼 수 있어요"는 새 종류 `can_ship` | 확인(`발주전송됨`에서)과 출발 상태, 막는 조건, 함께 남는 전이(TRN-RET-22)가 다르다. 종류로 나누면 짝 트리거가 전이를 종류만으로 검사한다 | `confirm`에 출발 상태를 더함. 회신 이력에서 처음 확인과 정정을 가를 수 없다 |
| 사유 종류는 `reason_code` 열, 값은 영문 코드 넷 | 글만 지우고 종류를 남기려면 열이 달라야 한다. 화면 문구가 바뀌어도 저장 값은 그대로다 | 글 한 열에 문구로 저장 |
| `target_version`으로 회신과 전이를 잇고 지금 결과를 고름 | 검수가 여러 번 올 수 있어 순서가 필요하다. `occurred_at`은 앞뒤가 바뀔 수 있다(시험으로 확인). 같은 transaction의 짝까지 검사하면 전이 없는 회신이 남지 않는다 | 사건 ID를 FK로 둠. 파기 때 사건과 회신이 서로 물리는 참조가 늘고, 종류에 맞는 전이인지는 FK로 못 본다 |
| 사진 수는 DB, 크기·화소·형식은 서버 | §19.29.2 | DB가 모두 막음. 화소 수를 저장하지 않고, 값이 바뀔 수 있다(R249의 20MP가 R294에서 25,000,000화소로 바뀜) |
| 용량 초과는 받는 중에 끝내 행이 없고, 화소 초과는 `거절됨`과 새 코드 `INSPECTION_IMAGE_TOO_LARGE`로 남김 | 풀스택의 답(R302). 답에 까닭은 없어 이 칸의 나머지와 옆 칸은 데이터베이스 설계의 판단이다. 용량은 받는 중에 알 수 있어 검사할 파일을 남길 필요가 없다. 화소는 격리 접수한 파일을 읽어야 알 수 있다 | 기존 `INSPECTION_EXPANDED_LIMIT`을 다시 씀. 문구가 "압축을 푼 파일이 허용 범위를 넘었어요."라서 사진의 화소 초과와 뜻이 다르다 |
| 재발송이 다른 공급처로 간 뒤 도착·검수 기록 없이 거부(TRN-RET-09)나 철회(TRN-RET-25)로 끝나면 원 공급처에는 회수가 취소됐다는 것만 알림(§19.29.10) | 기획의 답(R282)과 SERVICE_SPEC의 두 전이. 받은 물건이 없으므로 돌려보내라는 말은 하지 않는다 | 보내지 않음. 원 공급처가 회수를 계속 기다린다 |
| JPEG 미리보기는 통과할 때 한 번 만들어 저장하고 원본의 파일 행에서 가리킴 | 풀스택의 답(R302). 답에 까닭은 없어 이 칸의 나머지와 옆 칸은 데이터베이스 설계의 판단이다. 원본의 행에 두면 인가, 가림, 기한의 근거가 하나다 | 볼 때마다 만듦. 열 때마다 원본을 다시 풀어야 한다. `image_assets.thumbnail_object_key`에 둠. 외부 주소가 필수인 상품 이미지용이고 `file_assets`와 이어지지 않으며 삭제 기한이 없다 |
| 자기 초대는 코드를 비교하기 전에 가름(§19.29.6의 5) | **개발 총괄의 결정**(T277-165와 T277-162 공통). 틀린 횟수를 세지 않으면서 코드가 맞았는지도 드러내지 않는다 | 코드 비교 뒤에 가름. 틀린 코드가 세어지거나 맞은 코드가 드러난다 |
| 접수에 `failed_attempts_after` | 같은 키의 재생이 처음 답과 같은 남은 횟수를 주려면 그때의 횟수가 있어야 한다 | 초대의 지금 횟수로 계산 |
| 자기 "중지함"인지는 그 클레임의 마지막 사건과 마지막 회신으로 확인 | 상품주문으로 찾으면 앞서 철회된 취소의 답을 지금 답으로 본다 | 클레임에 "마지막 답한 쪽" 열을 더함. 사건에 이미 있는 사실이다 |
| "대체 공급처를 정하지 않음"은 줄이 끝나지 않고 이행이 `공급사불가`인 것 | TRN-ORD-18이 둘 다 바꾸므로 새 표시가 필요 없다 | 표시 열을 더함 |
| 줄·발주·클레임의 판을 따로 저장하지 않음(§19.29.10) | 원본의 `version`이 모든 상태 변경에 오른다. 따로 두면 두 판이 어긋날 수 있고 `trade_link_batches`의 UPDATE 금지와 부딪힌다 | 공개 참조 행의 `revision` 열 |
| 재발송이 다른 공급처로 간 뒤 원 공급처에는 "회신 끝"만 보임(§19.29.10) | 새 공급처의 진행이 원 공급처에 드러나지 않는다 | 클레임 상태를 계속 보임 |
| 재발송 주소는 새 표 `fulfillment_recipients`. 단, 모든 판매처가 재발송을 새 주문으로 만들면 표를 바꾸지 않음(§19.29.11) | 자기 기한으로 따로 가릴 수 있고 기존 조회를 건드리지 않는다 | §19.29.11의 표 |
| 취소 감지로 일어난 TRN-PO-11·13은 `system` 사건(§19.29.1) | 답한 공급처가 없는 순간이다. 전이표의 행위자에도 시스템이 들어 있다(R279 ③의 답) | 마지막으로 확인한 상대의 사건으로 적음. 사실과 다른 기록이 된다 |
| 초대 알림은 웹 푸시로 보내지 않고 `trade_link_id`를 비움(§21) | BR-024가 휴대폰 알림을 보내지 않는다고 정했다 | 알림에 초대 ID 열을 더함. 쓰는 곳이 없다 |
| 구현을 다섯 작업에 나눔(§19.29.9. 파일 검사 목록과 미리보기는 T277-200으로 따로 둠) | 받은 발주 줄(`trade_inbound_lines`)이 있어야 하는 것과 아닌 것, 거래 연결이 없어도 일어나는 것을 가른다 | 모두 T277-144 |
| 교환 승인 뒤 다른 결과(§19.29.7)로 교환이 끝나지 않으면 **원 주문**의 받는 사람 정보 30일과 기록 5년도 `exchange_outcome_at`부터 센다(R279 ①. T277-253, §32.5) | 그러지 않으면 아직 가리지 않은 원 주문의 주소와 기록이 기한 없이 남는다 | 열린 클레임이 있는 동안 기한을 비워 둠 |

**미정.** 구현자가 추측해 채우지 않는다.

| 물음 | 정할 곳 |
| --- | --- |
| 모든 판매처가 교환 재발송을 새 주문으로 만드는가. 토스쇼핑의 교환 재발송이 원 주문을 가리키는 값은 확인하지 못했다 | T277-170이 판매처 연결 근거로 확인 |
| 우리가 만든 재발송이 두 번 이상일 때 송금의 "원래 공급처"(§19.27.5 ⓓ) | 서비스 기획 총괄(R279 ②) |

#### 19.29.9 만드는 작업과 시험

아래는 모두 아직 하지 않은 일이다. migration은 T277-163(끝남) → T277-159(끝남) → T277-157(migration 있음) → T277-171(취소, 끝남) → T277-253(회수·교환, 끝남) → T277-144 → T277-155 순서를 권한다. T277-171과 T277-253이 만드는 전이(CAN-38~40과 TRN-ORD-42·45, RET-21)가 회신 함수보다 먼저 있어야 T277-155가 짝을 함께 시험한다. T277-170은 교환 재발송 건을 만드는 첫 서버 코드 전이면 된다. T277-200은 T277-155보다 먼저다.

**만드는 곳.** 항목마다 한 작업이다. 받은 발주 줄(`trade_inbound_lines`)을 읽는 함수는 T277-155, 읽지 않는 것은 T277-144다.

| 만드는 것 | 작업 |
| --- | --- |
| 초대·연결·끊기·탈퇴 때 닫기의 표와 함수, TRN-LINK-01~12, `trade_invitation_decision_receipts` | T277-144 |
| `trade_command_receipts`와 `so_trade_receipt_get`, 두 접수를 기한에 지우기(§19.24) | T277-144 |
| `trade_access_logs`·`trade_file_permits`의 표, `so_trade_link_overview` | T277-144 |
| `trade_replies`·`trade_reply_files`·`trade_link_batches`·`trade_link_claims`·`trade_link_files`의 표와 제약, 짝 트리거, 사진 수 트리거, 붙이기 트리거 | T277-144 |
| `shipments.submitted_by`, `state_events`의 새 열과 CHECK(24개), `trade_internal_scopes`와 보관 트리거의 증거 | T277-144 |
| 상대만 남기는 새 전이의 줄: TRN-ORD-40·41, CAN-41, RET-20·22 | T277-144 |
| `so_batch_facts`가 `공급사확인`인 줄의 근거로 `trade_replies`의 `confirm`·`can_ship`을 인정 | T277-144(T277-157의 본문 위에) |
| 늦은 사진과 글의 가림, 붙지 않은 사진 정리, 파기 후보 조회 | T277-144 |
| `trade_inbound_lines`, 발주 게시, 줄 조회 | T277-155 |
| `so_trade_confirm_dispatch`(받은 발주 줄의 출고 확정) | T277-155 |
| `so_trade_confirm_not_shipped`와 `so_trade_internal_primary_cancelled`, 줄 조회의 `can_confirm_not_shipped`, 그 접수를 접을 때 지우기(§19.25.3). 시험은 §19.28.8 | T277-155 |
| `so_trade_confirm_batch`, `so_trade_reply_line`(`out_of_stock`·`can_ship`), `so_trade_submit_tracking`과 엑셀 송장 | T277-155 |
| `so_trade_reply_claim`의 네 갈래: `중지함`, `이미출고`(정정 포함), `arrival`, `inspection` | T277-155 |
| 파일 검사 목록 `file-inspection-v2`와 아홉 번째 코드 `INSPECTION_IMAGE_TOO_LARGE`(§25.2), JPEG 미리보기의 객체 참조와 원본·미리보기를 함께 확인하는 파기(§25.9·§25.10) | T277-200 |
| 검수 사진 올리기(`so_trade_internal_claim_photo`), 클레임 조회(`so_trade_claims`) | T277-155 |
| `so_trade_recipient`, `so_trade_shipments`, `so_trade_file_open`. `so_trade_recipient`의 재발송 줄 갈래는 T277-170이 만들고, T277-155가 먼저면 재발송 줄은 "아직 받지 못함"을 돌려준다 | T277-155 |
| 발주서의 셈(회신과 취소가 부름), TRN-PO-37·40, 같은 차수의 두 번째 확인. `so_batch_facts`와 `so_read_deadline_event`를 바꿈(§23.12) | T277-157 |
| 취소의 거부·철회 TRN-CAN-32~37 | T277-157 |
| TRN-CAN-38·39·40·42, TRN-ORD-42·43·44, TRN-RET-21·23·24·25 | TRN-CAN-38·39·40·42와 TRN-ORD-43·44는 T277-171(끝남, §29). 나머지는 T277-253(끝남, §32) |
| TRN-ORD-45와 TRN-RET-07의 짝, 재발송 건의 TRN-ORD-05·06과 "클레임 확인 필요"(§19.29.7), 재발송 건의 TRN-ORD-20 거부, TRN-RET-09의 돌려보내기 할 일 | T277-253(끝남, §32). 할 일을 여닫는 것은 서버 |
| TRN-ORD-19를 취소와 함께 끝날 때로 넓힘, TRN-ORD-18의 열린 취소 요청 거부, `so_stop_collection_basis`의 새 갈래(§26.3) | T277-171(끝남, §29). 교환의 갈래(TRN-ORD-42)는 T277-253(끝남, §32) |
| 재발송 건의 받는 사람 정보와 그 기한, 가림, 재발송 파일의 기한(§19.29.11) | T277-170 |
| 재발송 건의 출고 차감(§19.17) | T277-126 |
| 재발송 건의 송금 후보(§19.27.5 ⓓ) | T277-115 |

클레임 회신은 귀속을 확인할 때 `trade_link_claims.trade_inbound_line_id`의 수신 행을 읽는다(§19.26.2). 그래서 클레임 회신 함수와 사진 올리기는 표가 T277-144에 있어도 함수는 T277-155다.

**시험.** 실제 PostgreSQL 17과 실제 migration에서 돌린다.

| 시험 | 작업 |
| --- | --- |
| 1a. **접근(표):** B의 세션으로 `trade_replies`·`trade_reply_files`·`trade_link_*`와 A의 이행·클레임·송장·파일을 직접 읽고 쓰면 0행이거나 거부. 다른 연결과 끊긴 연결의 초대·연결 함수도 거부 | T277-144 |
| 1b. **접근(함수):** B의 세션으로 다른 판매자, 다른 연결, 끊긴 연결의 줄·클레임·송장·사진에 회신하면 모두 거부되고 저장이 없음. A의 세션으로 회신하는 것도 거부 | T277-155 |
| 2. **필수 값:** 회신 종류마다 필요한 값을 하나씩 뺀 것, 종류·결과·사유 종류·글이 어긋난 것, 줄과 클레임을 함께 넣거나 둘 다 뺀 것이 거부. NULL이라 CHECK를 지나가는 조합이 없음. 없앤 종류 `exchange_unavailable`은 거부. 사진 수 0·1·10·11장 | T277-144 |
| 3. **짝과 허용 밖 전이:** 상대 행위자로 네 domain의 전이를 전부 넣어 24개만 통과. 사건이 없거나, 종류와 다른 전이거나, 앞 transaction의 사건이거나, 다른 연결의 사건을 가리키는 회신은 commit에서 거부 | T277-144 |
| 4a. **이미 출고와 취소 완료:** 송장, ORD-15, CAN-05, ORD-31이 한 transaction에 저장. 판매처 반영 작업 0건, 긴급 예외와 손실 위험 기록 있음. 취소 완료 수집과 순서를 바꿔도 끝이 같음 | T277-155 |
| 4b. **늦은 답:** 판매처가 취소를 완료한 뒤의 늦은 `이미출고`(CAN-08)에 ORD-31, 늦은 `중지함`(CAN-29)에 ORD-28이 함께 저장. 함수에서 하나를 뺀 변이는 시험이 실패. A가 먼저 답했으면 거부 | T277-155 |
| 4c. **자기 답만 고침:** A가 직접 답한 TRN-CAN-07, 같은 상품주문의 앞 취소에 남긴 `중지함`, 다른 연결의 `중지함`, 판매처 취소 완료 뒤는 모두 거부 | T277-155 |
| 4d. **TRN-CAN-38**은 이행이 `이행중단`이면 거부 | T277-171(끝남, `verify-cancel-close.ts` CC03·CC04) |
| 5a. **재발송 줄 품절:** ORD-16·17과 RET-08이 함께 저장되고 할 일이 1건. 하나를 뺀 변이는 실패. 재발송을 대체 공급처가 맡아도 `replacement_claim_id`로 클레임을 찾음 | T277-155 |
| 5b. **보낼 수 있어요:** ORD-40(재발송 줄이면 RET-22도). 열린 취소 클레임, 끝난 줄, 교환 처리 완료면 거부. 반품·교환 클레임은 막지 않음 | T277-155 |
| 5c. **교환이 끝날 때:** 재발송 이행이 `공급사불가`면 RET-05·09·25에 ORD-42가 함께 저장되고 시각 근거를 받음. 다른 클레임, 다른 transaction, 다른 시각이면 거부 | T277-253(끝남, RX02~06) |
| 5d. **할 일:** 품절 → 취소 감지 → 철회·거부 → 품절로 돌아오는 동안 열린 할 일이 늘 1건 | T277-171(끝남, CC05b). 회신이 여닫는 것은 T277-155 |
| 5e. **대체 공급처도 품절인 뒤의 거부(SCN-RET-16):** TRN-ORD-18의 이력이 있는 재발송 이행이 다시 `공급사불가`가 된 뒤 TRN-RET-09로 끝나면 TRN-ORD-42가 함께 저장됨 | T277-253(끝남, RX03·04) |
| 5f. **정상 교환의 끝:** 우리가 만든 재발송 이행이 있는데 TRN-RET-07만 있으면 거부, TRN-ORD-45만 있어도 거부, 우리가 만들지 않은 이행의 TRN-ORD-45 거부, 재발송 건의 TRN-ORD-20 거부 | T277-253(끝남, RX03) |
| 5g. **교환 승인 뒤 다른 결과:** §19.29.7의 네 경우마다 클레임이 `재발송대기` 그대로이고 할 일 1건. `발주대기`인 재발송 건만 멈추고 이미 보낸 건은 그대로. 교환 승인으로 돌아온 때만 TRN-ORD-06이 통과. 교환 클레임이 열린 것만으로는 보류하지 않음 | T277-253(끝남, EO03~07. 할 일 1건은 서버) |
| 5h. **재발송의 출고 차감:** TRN-ORD-45를 두 번 처리해도 차감 1줄 | 자기 재고는 T277-126, 받은 발주는 T277-155 |
| 6. **대체 공급처 뒤의 옛 공급처:** 품절, 송장, 발주 확인, 보낼 수 있어요가 모두 거부되고 새 이행의 상태와 판이 그대로. 응답에 새 공급처 쪽 상태와 판이 없음. 재발송이 다른 공급처로 간 뒤 원 공급처의 클레임 회신과 사진도 같음 | T277-155 |
| 7a. **발주서의 셈:** §19.29.1의 여섯 칸을 회신 종류마다. 셈 자체는 T277-157이 직접 값으로, 여기서는 회신으로 같은 결과인지. 확인했다가 품절로 바뀐 줄은 확인으로 세지 않음 | T277-155(셈 자체는 T277-157) |
| 7b. **취소가 섞인 셈:** 한 줄은 송장 뒤 취소 완료이고 나머지가 품절이면 확인완료. 한 줄은 중지함 뒤 취소 완료이고 나머지가 품절이면 `전달됨` 그대로(무응답이었으면 TRN-PO-37). 마지막으로 기다리던 줄이 취소 감지로 빠지면 `system`의 TRN-PO-11·13 | T277-157, 회신으로 하는 것은 T277-155 |
| 8. **검수 다시 보내기:** 판이 큰 회신이 지금 결과이고 `occurred_at`이 앞서도 같음. RET-04 뒤와 RET-08 뒤에도 받음. RET-19 뒤, 처리 완료 뒤는 거부. 올린 뒤 처리가 끝난 사진은 붙지 않고 기한에 지워짐 | T277-155 |
| 8a. **같은 키가 함께 옴:** 같은 키의 같은 회신 두 개를 두 세션으로 함께 보내면 저장은 1건(회신, 사건, 접수)이고 둘 다 같은 결과. 줄 회신과 검수 다시 보내기 각각. 같은 키로 다른 줄에 함께 보내면 하나만 저장되고 다른 쪽은 키 충돌 | T277-155 |
| 9a. **초대:** §19.29.7의 짝마다 양쪽 순서, 틀린 코드의 commit과 합산, 같은 키로 코드만 바꾼 요청, 대표 자격을 잃은 뒤의 재생, 맞은 코드 확인의 재전송, 기한이 지난 초대를 새 초대와 거두기가 `초대만료`로 닫는 것, 끝난 초대의 UPDATE 거부. 초대 사건이 B에 0건이고 연결 사건은 양쪽에 있음. A의 앱 역할로 거절한 사람을 읽지 못함 | T277-144 |
| 9b. **자기 초대:** 만든 판매자가 틀린 코드를 5번 넣어도 횟수가 0이고 `초대대기`. 맞는 코드와 틀린 코드의 답이 같음. 확인·수락·거절이 모두 같고 대표가 아닌 구성원도 같음. 같은 초대에 다른 판매자가 넣은 오답은 그대로 셈. 끝났거나 기한이 지난 초대는 그 상태의 답. 그 뒤 진짜 상대가 맞는 코드로 수락할 수 있음 | T277-144 |
| 9c. **재생의 남은 횟수:** 한 번 틀린 키를, 다른 키로 한 번 더 틀린 뒤 재생하면 남은 횟수가 처음과 같은 4. 잠긴 뒤에 재생해도 4. `code_mismatch`·`locked`에 `failed_attempts_after`가 NULL이면 `23514` | T277-144 |
| 9d. **탈퇴로 닫힌 초대:** TRN-LINK-12, `account_withdrawn`, 상대에게는 거둔 초대와 같은 답 | T277-144 |
| 10a. **사진 올리기:** 받지 않는 상태(`검수대기`·`판매처처리대기` 밖), 귀속되지 않은 클레임, 끊긴 연결에서 올리면 A의 파일 0개 | T277-155 |
| 10b. **사진 정리:** 붙지 않은 사진이 A에게 보이지 않고 24시간 뒤 지워짐. 붙이기와 정리의 경합 양쪽, 교착 0건 | T277-144 |
| 10c. **거부된 사진:** `거절됨`인 사진을 넣은 회신은 `23514`이고 회신과 사건이 남지 않음. 같은 클레임에 먼저 올린 사진의 행과 `unused_delete_due_at`은 그대로이고, 거부된 ID를 빼고 다시 보내면 저장됨. 거부된 사진은 A에게 보이지 않고 24시간 뒤 지워짐 | T277-144 |
| 10d. **화소 초과의 코드와 미리보기:** v1의 8개 코드로 끝난 결과가 그대로 읽힘. 화소 초과는 `거절됨`과 새 코드 한 건. 원본과 미리보기 가운데 하나라도 삭제를 확인하지 못하면 파기가 끝나지 않음. 검사 확정이 실패한 미리보기도 정리됨 | T277-200 |
| 11. **가림과 파기:** 이미 가려진 주문의 늦은 사진과 글이 파기를 멈추지 않음. 열린 클레임이 있는 동안 남고 마지막 종결 30일 뒤 지워짐. `masked_at`, `retention_base_at`, 5년 기한이 그대로. 글을 비운 회신이 CHECK를 지나고 사유 종류가 남으며 다른 UPDATE는 거부. 회신과 사진이 있는 주문의 5년 파기가 끝까지 됨. 파기 후보 조회가 두 가지 새 대상을 찾음 | T277-144 |
| 11a. **접수의 기한:** §19.24의 두 줄. 접수를 지운 뒤 같은 요청은 새로 판정되고 두 번째 효과가 없음 | T277-144. 회신의 재전송은 T277-155 |
| 11b. **재발송 주소의 기한:** §19.29.11의 (가)와 (나)마다 30일 직전과 직후. (나)는 이행이 `발송처리완료`가 아니어도 파기 후보에 나오고 지워지며 이행 상태는 그대로. 같은 값을 다시 조회해도 시작 시각이 그대로. 그 교환 클레임이 열려 있어도 기한이 생기고, 다른 클레임이 열려 있으면 생기지 않음. 교환 승인으로 돌아오면 기한이 비워짐. 원 주문이 먼저 가려졌어도 같음. 재발송 파일이 `55000`으로 멈추지 않음. 복원 뒤 다시 지움 | T277-170 |
| 12a. **탈퇴와의 경합:** A와 B의 탈퇴가 수락, 거절과 겹칠 때 | T277-144 |
| 12b. 탈퇴가 회신, 사진 올리기와 겹칠 때. §19.29.7의 회신 경합 표 전부 | T277-155 |
| 13. **대표가 바뀌는 순간과의 경합:** 수락과 거절이 대표 자격 변경과 겹칠 때. 대표를 바꾸는 함수는 지금 없으므로 그 함수가 생길 때 함께 시험 | T277-144 |
| 14. **`submitted_by`가 비는 것:** NULL이 아니라고 믿는 코드와 생성 타입은 T277-242가 고쳤다(§36.6). 검증 스크립트는 `verify-constraints.ts`·`verify-g09.ts`. `source='trade_link'`이면서 제출자가 있는 것과, 거래 연결도 판매처도 아닌 출처이면서 제출자가 없는 것이 모두 `23514` | T277-144 |
| 15. **연결 사건의 대상:** `so_event_guard`는 대상 표에서 상태 열과 `version`을 읽음. `trade_link_ends`에는 둘 다 없어 지금 계약대로면 연결 사건이 거부됨. 연결의 상태 이름을 BEH-LINK에 맞출 때(§19.1) 함께 정함 | T277-144 |

**이 개정에서 먼저 돌려 본 것(2026-12-24).** 격리 PG17.12에서 main `69b8707`의 실제 migration 위에 시험용 표를 더해 돌렸다. §19.29.2의 CHECK와 두 부분 UNIQUE, 짝·사진 수 트리거, 상대 전이 24개(전체 121개를 모두 넣음), §26.3의 새 갈래, §19.29.11의 표와 5년 파기, 접수의 `failed_attempts_after`다. 공개 함수와 내부 함수, 권한과 RLS, 초대의 순서와 경합, 늦은 사진의 정리는 아직 없는 것이라 돌리지 않았다.

**이관:** 새 표는 빈 채로 시작하고 backfill이 없다. 기존 표에서 바꾸는 것은 `shipments.submitted_by`의 NOT NULL 해제와 CHECK, `state_events`의 새 열과 CHECK다. 기존 함수의 본문은 `so_asset_membership_guard`와 `so_purge_pii`를 더 바꾼다(§19.26.1).

**되돌리기:** `trade_*` 표의 행, `source='trade_link'`인 송장, 거래 사건이 **모두 0건일 때만** 새 트리거·함수·표·열을 지우고, 바꾼 함수를 앞 본문으로 되돌리고, `submitted_by`의 NOT NULL을 되돌린다. 한 건이라도 있으면 되돌리기를 거부하고 앞으로 고치는 migration을 쓴다.

#### 19.29.10 판, 판정 순서, 상대에게 보이는 상태

**판은 원본의 `version`을 읽는다.** 공개 참조 행에 `revision`을 저장하지 않는다. `version`은 상태가 바뀔 때(같은 상태로 가는 전이 포함)만 1씩 오르고, 사건 없이는 오르지 않는다.

| 상대에게 주는 판 | 원천 | NULL일 때 |
| --- | --- | --- |
| 발주 줄 | 수신 행 `trade_inbound_lines.origin_line_id` → `po_lines.fulfillment_id` → `fulfillment_runs.version` | 줄이 끝남(`po_lines.ended_at`), 이행이 `발주전송됨`·`공급사확인`·`공급사불가`·`출고중지요청`·`출고중지됨`·`송장수령`·`송장오류` 밖, 원본이 파기됨 |
| 발주서 | `purchase_orders.version` | 원본이 파기됨 |
| 클레임 | `claims.version` | 아래 "회신 끝" |

- 줄 회신의 기대 판은 그 줄의 판이다. 같은 발주서의 다른 줄에 온 답은 이 줄의 판을 바꾸지 않는다. §12.1의 차수 공통 판에서 **거래 상대의 줄 회신만 예외**다. 발주 확인(발주서 전체)의 기대 판은 발주서의 판, 클레임 회신의 기대 판은 클레임의 판이다.
- 줄이 가리키는 이행은 **그 줄의 `fulfillment_id`**다. 상품주문의 활성 이행으로 찾지 않는다. 교환 재발송이나 대체 공급처 뒤에는 활성 이행이 다른 줄의 것이다.
- 숫자가 있다고 회신이 허용된다는 뜻은 아니다.

**판정 순서.** 회신과 송장 접수가 같다.

1. 세션, 대표, 활성 연결, 귀속을 확인한다.
2. 같은 키의 접수가 있으면 저장된 결과를 준다.
3. §19.29.7의 순서로 잠근다. **잠근 뒤 같은 키의 접수를 새 문장으로 한 번 더 본다.** 있으면 2와 같이 저장된 결과를 주고 끝낸다. 같은 키의 요청 둘이 함께 오면 뒤의 것은 2에서 앞 요청의 commit 전이라 접수를 보지 못하고 여기서 기다리기 때문이다. 다시 보지 않으면 4~6의 거부나 회신 부분 UNIQUE의 `23505`를 받는다.
4. **끝난 줄이거나 더는 이 상대의 것이 아니면 거부한다(409).** 줄 회신·송장·보낼 수 있어요는 `po_lines.ended_at`이 비어 있는지 본다. 발주 확인은 끝난 줄을 바꾸지 않고, 끝나지 않은 줄이 하나도 없으면 거부한다. 클레임 회신은 아래 "재발송이 다른 공급처로 갔을 때"를 본다. **지금 상태와 판을 주지 않는다.** 그 값은 새 공급처의 것이다.
5. 출발 상태와 §19.29.1의 조건을 본다. 아니면 거부한다(409). 자기 줄이나 클레임의 공개할 수 있는 지금 상태를 준다.
6. 기대 판을 견준다. 다르면 412이고 지금 판을 준다. 상태와 판이 모두 어긋나면 5의 409가 먼저다.
7. 회신, 전이, 사건, 할 일, 발주서의 셈, 접수를 한 transaction에 저장한다. 같은 키로 다른 대상에 보낸 두 요청은 같은 행을 기다리지 않으므로 접수의 UNIQUE(§19.25.1)에서 만난다. `23505`를 받은 쪽은 전부 되돌린 뒤 접수를 다시 읽어 2로 판정한다(지문이 다르므로 409 `IDEMPOTENCY_KEY_REUSED`).

**보이지 않는 변경으로도 412가 난다.** 상대가 보는 값은 그대로인데 판만 오르는 경우다. 두 가지다. 하나는 보이는 값을 바꾸지 않는 전이이고, 다른 하나는 값이 바뀌었다가 상대가 다시 읽기 전에 돌아온 것이다. 다시 읽고 보내면 된다.

| 판 | 보이는 값을 바꾸지 않는 전이 | 바뀌었다가 돌아오는 길 |
| --- | --- | --- |
| 발주 줄 | 없음 | `발주전송됨` → 취소 요청(TRN-ORD-12) → 철회나 거부(TRN-ORD-30, 중지함 뒤면 TRN-ORD-14·29) → `발주전송됨`. `송장수령` → 송장 오류(TRN-ORD-22) → 고침(TRN-ORD-23) → `송장수령`. `공급사확인` → 품절(TRN-ORD-17) → 보낼 수 있어요(TRN-ORD-40) → `공급사확인` |
| 발주서 | TRN-PO-12(전달됨 → 무응답)와 TRN-PO-37(무응답 → 전달됨): 상대에게 무응답은 `전달됨`으로 보인다. TRN-PO-14(다시 보내기)와 이어지는 TRN-PO-06·07·08: 다시 보낸 결과가 같은 `전달됨`이다 | `전달됨` → 확인완료(TRN-PO-11·13) → 기다리는 줄이 다시 생김(TRN-PO-40) → `전달됨`. 거꾸로 `확인완료` → TRN-PO-40 → TRN-PO-11·13 → `확인완료` |
| 클레임 | TRN-CAN-06(응답 기한 초과): 회신할 수 있는 것은 그대로다. TRN-RET-20(검수 다시 보내기): 회신 상태는 그대로이고 자기 회신이 하나 늘어난다 | 교환만 있다. `판매처처리대기` → 교환 승인(TRN-RET-06)이나 보낼 수 있어요(TRN-RET-22) → `재발송대기` → 재발송 줄의 품절(TRN-RET-08) → `판매처처리대기`. 재발송 줄이 같은 공급처일 때만이다. 다른 공급처면 "회신 끝"이고 판을 주지 않는다. 취소와 반품은 앞으로만 간다. 철회나 거부 뒤의 새 취소는 다른 클레임이다 |

- 예: 상대가 받은 발주를 연 뒤 확인 기한이 지나면(TRN-PO-12) 발주 확인이 412다. 상대 화면은 그대로 `전달됨`이다. 다시 읽은 판으로 보내면 TRN-PO-13으로 받는다.
- 예: 줄이 `발주전송됨`(판 2)일 때 읽은 뒤 취소 요청과 철회가 지나가면 줄은 다시 `발주전송됨`이지만 판은 4다. 판 2로 보낸 품절은 412다(R259가 전이로 확인).
- 발주서의 판을 올리면서 그때 보이는 값도 바뀌는 것은 TRN-PO-11·13·40과 취소다. 포털과 수동 전송의 전이(TRN-PO-09·10·16 이후)는 1단계 연결 발주에 쓰지 않는다. 발주서의 수량·메모처럼 상태가 아닌 값의 변경은 `version`을 올리지 않으므로 412가 나지 않는다.
- 주문·차수의 `mutation_revision`은 상대에게 주지 않는다.

**클레임의 회신 상태.** `so_trade_claims`가 읽을 때마다 계산하고 저장하지 않는다. 판은 상대가 답할 수 있는 동안만 준다.

| A의 클레임 | 상대가 보는 회신 상태 | 판 |
| --- | --- | --- |
| `출고확인중`, `판매자확인필요`(A가 아직 답하지 않음) | 출고 중지 답 기다림 | 숫자 |
| `판매처처리가능`이고 마지막 답이 이 상대의 `중지함`이며 판매처 취소가 끝나지 않음 | 중지함으로 답함, 고칠 수 있음 | 숫자 |
| `회수진행` | 도착 기다림 | 숫자 |
| `검수대기` | 검수 결과 기다림 | 숫자 |
| `판매처처리대기`이고 TRN-RET-20을 받는 조건을 만족함 | 검수 결과를 보내거나 다시 보낼 수 있음 | 숫자 |
| 그 밖의 모든 상태(`재발송대기`와 끝난 클레임 포함) | 회신 끝 | NULL |

**재발송이 다른 공급처로 갔을 때.** 교환 재발송 이행의 공급처가 이 연결의 A 쪽 거래처 카드가 아니면, 원 공급처에 다음과 같이 한다. 재발송 건을 처음부터 다른 공급처로 만들었으면 TRN-RET-06부터, 품절 뒤 대체 공급처를 정했으면 TRN-ORD-18·RET-21부터다.

- 클레임의 회신 상태는 **"회신 끝"으로 고정**하고 판은 NULL이다. 그 뒤 새 공급처의 품절(TRN-RET-08)로 클레임이 `판매처처리대기`로 돌아와도 바뀌지 않는다.
- 회신과 사진 올리기는 위 4에서 409로 거부한다. 지금 상태를 주지 않고, 412도 주지 않는다. 412는 새 공급처가 움직였다는 것을 알려 준다.
- TRN-RET-05·07·08·21·22의 알림을 보내지 않는다. 결과를 알리면 새 공급처의 품절을 짐작할 수 있다. **도착이나 검수 기록이 있는데 거부(TRN-RET-09)나 철회(TRN-RET-25)로 끝난 때만** "교환이 끝났어요. 받은 물건을 고객에게 돌려보내 주세요"를 보낸다. 까닭과 새 공급처의 일은 담지 않는다. 기록이 없으면 TRN-RET-09와 TRN-RET-25 모두 **회수가 취소됐다는 것만** 알린다. 돌려보내라는 말, 새 공급처의 일, 까닭은 적지 않는다(R282).
- **앞서 보낸 자기 회신과 사진은 연결이 활성인 동안 계속 본다**(SCR-07, R273). 직접 쓴 글과 사진은 그 주문을 가릴 때까지이고, 회신의 종류·결과·시각은 그 뒤에도 보인다. 새 공급처의 회신과 사진은 보이지 않는다.
- 새 공급처는 재발송 **줄**에만 답한다. 원 공급처의 검수 결과와 그 교환 클레임을 보지 못한다.

#### 19.29.11 교환 재발송 건의 받는 사람 정보

기획(TRN-ORD-32)은 가린 원 주문의 이름·연락처·주소를 다시 보이지 않고, 교환 재발송의 주소는 새 재발송 건이 판매처에서 받아 자기 기한을 따른다고 정했다. 지금 `order_recipients`는 상품주문마다 한 행이라(UNIQUE) 재발송 건의 값을 둘 자리가 없다. 표를 바꾸는 일은 T277-170이다.

**먼저 확인한다.** 모든 판매처가 교환 재발송을 새 주문으로 만들면 그 주문의 `order_recipients`에 이미 자리가 있으므로 표를 바꾸지 않는다. 하나라도 원 주문 안에서 재발송하면 아래로 한다.

| 안 | 5년 파기 | 가림 기한 | 상대가 읽는 길 | 판정 |
| --- | --- | --- | --- | --- |
| 가. `order_recipients`에 재발송 행을 더함 | 됨 | `order_item_id`로 한 행을 읽는 가림·파기·조회 함수가 모두 어느 행인지 다시 골라야 함 | 줄이 두 행 가운데 잘못된 것을 읽을 수 있음 | 고르지 않음. UNIQUE도 풀어야 함 |
| 나. `fulfillment_runs`에 암호 열을 더함 | 됨 | 이행 하나에 기한 하나 | 맞음 | 고르지 않음. 상태 때문에 자주 바뀌는 행에 개인정보가 들어가고, 행 전체를 읽는 함수와 로그로 새기 쉬움 |
| **다. 새 표 `fulfillment_recipients`** | FK를 따라 자동으로 함께 지워짐(시험함) | 이행 하나에 기한 하나 | 이행으로 한 행만 찾음 | **고름** |

| 열 | 뜻과 제약 |
| --- | --- |
| `id`, `seller_id` | PK는 `id`, `UNIQUE(seller_id,id)`. FORCE RLS |
| `fulfillment_id` | `(seller_id,fulfillment_id)` → `fulfillment_runs`, `UNIQUE(seller_id,fulfillment_id)`. `kind='replacement'`인 이행만(함수와 트리거가 확인. FK만으로는 원 이행도 들어감) |
| `order_item_id` | `(seller_id,order_item_id)` → `order_items` |
| 암호 열과 `phone_kind`, `privacy_state`, `masked_at`, `mask_due_at`, `restore_reapplied_at` | `order_recipients`와 같은 뜻과 CHECK(가렸으면 암호 열이 모두 NULL) |
| `mask_basis_kind`, `mask_basis_at` | 기한을 어느 쪽으로 정했는지와 그 시작 시각. 값은 아래 "기한" |

- FK는 모두 `DEFERRABLE INITIALLY DEFERRED`다.
- `mask_basis_at`과 `mask_basis_kind`는 둘 다 있거나 둘 다 없고, 없으면 `mask_due_at`도 없다(CHECK).
- 원 주문의 `mask_due_at`·`masked_at`과 5년 기한은 이 표 때문에 바꾸지 않는다. 교환 승인 뒤 다른 결과가 된 때의 원 주문은 §32.5다.

**기한.** `mask_due_at`은 아래 시작 시각 + 30일이다. 다른 클레임이 열려 있는 동안은 NULL이고, 그 종결이 시작 시각보다 늦으면 마지막 종결 + 30일이다.

| `mask_basis_kind` | 언제 | 시작 시각(`mask_basis_at`) | 다른 클레임으로 세지 않는 것 |
| --- | --- | --- | --- |
| (가) `run_ended` | 재발송 이행이 끝남: TRN-ORD-45나 `이행중단` | `dispatched_confirmed_at` 또는 `stopped_at` | — (그 교환 클레임은 같은 transaction에서 끝남) |
| (나) `exchange_check` | 교환 승인 뒤 다른 결과(§19.29.7) | 판매처가 끝났다고 알린 시각. 없으면 우리가 **처음** 확인한 시각 | `재발송대기`로 남은 그 교환 클레임. 세면 영영 지워지지 않는다 |

- (나)에서 같은 값을 다시 조회해도 시작 시각을 바꾸지 않는다. 바꾸면 조회할 때마다 기한이 밀린다. 시작 시각은 `claims.exchange_outcome_at`이다(§32.3).
- 판매처 값이 교환 승인으로 돌아오면 (나)의 두 열과 `mask_due_at`을 비운다. 이미 지웠으면 되살리지 않고 판매처에서 다시 받는다.

**가림과 파기(T277-170의 몫).** 지금 함수는 새 표를 모르므로 원 주문을 가려도 이 표의 값은 남는다(시험함). 표만 만들고 아래를 빠뜨리면 안 된다.

- `so_purge_pii`에 대상 종류 `fulfillment`를 더하고 `retention_steps.target_kind`의 허용 값도 넓힌다. (나)에는 이행 종결 사건이 없으므로 `basis_event_key`는 "클레임 확인 필요"를 연 사건으로 만든다. 없으면 지금 함수는 `55000`으로 멈춘다.
- **기한 계산:** `so_refresh_order_retention`은 원 주문이 이미 가려졌으면 바로 돌아온다. 재발송 이행의 기한은 그 앞에서 따로 계산한다.
- **파기 후보 조회:** 이 표의 `mask_due_at`으로 찾는다. (나)는 이행 상태를 바꾸지 않으므로 이행 상태로 찾으면 놓친다.
- **가림 전이:** 지금은 TRN-ORD-32·33이 원 주문의 가림을 따라 그 상품주문의 끝난 이행을 모두 바꾼다. 재발송 이행은 자기 주소를 지울 때 바꾼다. (나)는 전이를 남기지 않는다.
- **복원:** `restore_reapplied_at`을 `order_recipients`처럼 쓴다(복원한 값을 다시 지운 시각, §9).
- **재발송 파일:** 재발송 줄이 든 파일은 원 주문이 아니라 재발송 이행의 기한을 따른다. `so_purge_pii`는 원 주문을 가린 뒤에 생긴 파일을 만나면 `55000`으로 멈추므로 재발송 파일을 그 예외로 둔다. 여러 주문이 든 파일은 지금처럼 가장 이른 기한에 지운다.
- **읽기:** `so_trade_recipient`는 재발송 줄이면 이 표만 읽는다. 행이 없으면 "아직 받지 못함"을 돌려주고 원 주문의 값으로 대신하지 않는다. 원 공급처는 재발송 줄이 자기 것이 아니면 읽지 못한다.

## 20. 판매자 사업자명 저장과 기존 닉네임 분리 (T277-117)

### 20.1 입력과 결정

기획 원문은 [SERVICE_SPEC](../SERVICE_SPEC.md) SCR-01의 "왼쪽 메뉴 위의 사업자명"(PR #136·#137·#142·#145 포함)이다. 기준 main은 `dbca2ff`이다.

| 결정 | 이유 |
| --- | --- |
| `sellers.business_name text NULL`을 새로 둔다. NULL은 아직 안 넣음, 값이 있으면 판매자가 직접 넣은 것이다 | 기존 `name`에는 가입 코드가 카카오 닉네임을 넣었다(`packages/server/src/consent-repository.ts:110`). 같은 열을 다시 쓰면 닉네임과 직접 넣은 이름을 구분할 수 없다 |
| 입력 여부 boolean이나 입력 시각 열은 두지 않는다 | NULL 하나로 구분되고, 이력이나 시각을 요구하는 기획이 없다. 열을 둘로 나누면 서로 어긋날 수 있다 |
| 유일 제약을 두지 않는다 | 같은 상호를 쓰는 판매자가 있을 수 있다. 식별은 `sellers.id`가 한다 |
| `sellers.name`은 NOT NULL만 푼다. 값은 지우거나 옮기지 않는다 | 가입 코드가 닉네임을 넣지 않아도 판매자를 만들 수 있어야 한다 |

### 20.2 값 규칙: `sellers_business_name_check`

**풀스택 합의(R199).** 서버와 DB가 같은 규칙을 쓴다. 보이지 않는 문자는 아래 표처럼 DB가 막는 구간과 서버가 더 막는 구간으로 나눈다.

| 규칙 | 값 | 근거 |
| --- | --- | --- |
| 길이 | 1~100자(유니코드 코드 포인트) | DB의 기존 이름 열(`suppliers.name` 등)에는 길이 제약이 없다. API가 `suppliers.name`과 `PortalAccess.sellerName`에 쓰는 1~100자에 맞췄다. JavaScript의 `length`는 BMP 밖 문자를 2로 세므로 쓰지 않는다 |
| 앞뒤 공백 | 거부. JavaScript `trim()`이 지우는 문자와 같다 | 서버가 trim한 값은 이 규칙을 모두 통과한다 |
| 제어문자 | U+0001~001F, U+007F~009F, U+2028·2029 거부(탭·줄바꿈 포함) | 한 줄 이름이다. NUL(U+0000)은 PostgreSQL text에 담을 수 없어 이 제약 전에 DB가 다른 오류로 거부하므로 서버가 먼저 걸러야 한다 |
| 보이지 않는 이름 | 아래 표의 문자**만**으로 된 값 거부 | 기획의 "상대에게 빈칸을 보이지 않는다"를 지킨다. 이름 속에 섞인 것은 허용하고 그대로 보존한다(이모지의 U+FE0F·ZWJ, 글자에 붙은 결합 부호 등) |

White_Space와 Default_Ignorable_Code_Point는 2026-12-23에 Unicode **18.0.0**의 [DerivedCoreProperties.txt](https://www.unicode.org/Public/18.0.0/ucd/DerivedCoreProperties.txt)·[PropList.txt](https://www.unicode.org/Public/18.0.0/ucd/PropList.txt)와 대조했고 빠지거나 더한 코드 포인트가 없다. 결합 부호는 같은 판의 [DerivedGeneralCategory.txt](https://www.unicode.org/Public/18.0.0/ucd/extracted/DerivedGeneralCategory.txt)와 대조했다.

| DB가 막는 묶음 | 코드 포인트(16진) |
| --- | --- |
| White_Space | 0009-000D, 0020, 0085, 00A0, 1680, 2000-200A, 2028-2029, 202F, 205F, 3000 |
| Default_Ignorable_Code_Point | 00AD, 034F, 061C, 115F-1160, 17B4-17B5, 180B-180F, 200B-200F, 202A-202E, 2060-206F, 3164, FE00-FE0F, FEFF, FFA0, FFF0-FFF8, 1BCA0-1BCA3, 1D173-1D17A, E0000-E0FFF |
| 결합 부호의 주요 구간 | 0300-036F, 0483-0489, 1AB0-1AFF, 1DC0-1DFF, 20D0-20FF, 302A-302F, 3099-309A, FE20-FE2F |
| 따로 더한 것 | 2800(점자 빈칸), FFF9-FFFB(행간 주석 문자) |

**서버 검사 몫:** 나머지 결합 부호다. 유니코드의 결합 부호(일반 범주 M) 2,580개 가운데 위 구간에 드는 것은 305개다. 나머지 2,275개(태국어·데바나가리 등)만으로 된 값은 DB를 통과하므로 서버가 거부한다. 서버는 **위 표의 문자와 `\p{M}`을 뺀 문자가 하나도 없으면 거부**한다. 결합 부호 구간에는 아직 배정되지 않은 코드 포인트도 있어, 서버가 `\p{M}`만 쓰고 위 표를 빼면 서버는 통과시키고 DB가 거부하는 값이 생긴다.

서버 처리 순서:

1. 받은 원문에 제어문자(탭·줄바꿈·NUL 포함)가 있으면 먼저 거부한다. trim을 먼저 하면 앞뒤의 탭과 줄바꿈이 조용히 지워진다.
2. `trim()`한 뒤 NFC로 정규화한다.
3. 길이(코드 포인트)와 보이는 문자가 있는지를 검사한다. 보이는 문자 검사에는 위의 서버 검사 몫을 포함한다.
4. 저장한다. DB는 값을 고치지 않고 거부한다. NFC 여부는 DB가 검사하지 않는다.

문자 목록은 `[[:space:]]` 같은 이름 대신 코드 포인트로 적어 DB locale이 달라도 판정이 같다. 유니코드 판이 올라가 목록이 바뀌거나 상한이 달라지면 서버와 함께 새 migration으로 고친다.

### 20.3 쓰기 권한과 판매자 경계

새 GRANT와 정책은 없다. 기존 권한으로 충분하다.

| 역할 | `sellers`에 할 수 있는 일 |
| --- | --- |
| `sellerorder_auth` | 자기 행만 읽기·쓰기(`seller_user_scope`: `owner_user_id = so_user_id()`). 설정 저장은 이 역할로 `business_name`과 `updated_at`만 갱신한다. 다른 판매자의 행은 0건이 된다 |
| `sellerorder_app` | 자기 판매자 행 읽기만. UPDATE와 `FOR SHARE`는 42501 |
| 거래 상대·포털 | `sellers`를 직접 읽는 길이 없다. 앞으로도 열지 않고 열 고정 함수로만 이름을 준다(§19.8) |

`sellerorder_auth`의 UPDATE는 원래 표 전체 권한이라 자기 행의 다른 열도 고칠 수 있다. 이번에 넓히지 않았고, 기존 소비자가 있어 좁히지도 않았다.

### 20.4 판매자 이름을 읽는 곳

2026-12-23 기준으로 `sellers.name`을 읽는 뷰·함수·트리거·정책·스냅샷 열을 schema.sql에서 찾아 읽었고, **찾은 것이 없다**. `sellers`를 참조하는 함수 11개는 `id`와 `owner_user_id`만 쓴다. §19의 거래 연결 표와 함수도 아직 migration이 없다. 그래서 바꿀 DB 객체가 없고, 아래처럼 계약의 원천만 바꾼다.

| 읽는 곳 | 원천 | 상태 |
| --- | --- | --- |
| `so_trade_link_overview` → `TradeConnection.otherSellerName` | 상대의 `sellers.business_name` | 함수 미구현. 만들 때 이 원천을 쓴다 |
| `PortalAccess.sellerName`, `PortalBatch.sellerName` | 인증된 판매자의 `sellers.business_name` | 서버 미구현. API.md와 openapi.yaml의 `sellers.name` 표기는 풀스택이 고친다 |
| 왼쪽 메뉴·설정의 안내 | 자기 `sellers.business_name` | 서버·API 미구현 |

`PortalAccess.sellerName`, `PortalBatch.sellerName`, `TradeConnection.otherSellerName`은 키가 항상 있는 `string | null`이다(풀스택 합의 R199). 모든 곳에서 NULL은 NULL로 돌려준다. `COALESCE(business_name, name)`이나 `users.display_name`으로 대신하지 않는다.

`verify-business-name.ts` BN08은 뒤 작업이 `sellers.name`을 다시 읽는 흔한 모양만 잡는 점검이며, 읽는 곳이 없다는 증명이 아니다.

- 잡는 것: `name` 열을 직접 가리키는 뷰·정책·제약, 함수 본문의 `별칭.name`과 `별칭.*`, `SELECT name FROM sellers`와 `SELECT * FROM sellers`
- 못 잡는 것: 함수의 `SELECT id,name FROM sellers`처럼 열 목록 중간에 있는 `name`, 행 전체를 넘기는 `to_jsonb(s)`(뷰 포함), `%ROWTYPE` 변수의 `.name`, 동적 SQL. 새 함수를 더하는 PR의 검수에서 직접 본다

### 20.5 "사업자명 먼저"를 보장하는 곳

| 동작 | 보장하는 곳 | 이유 |
| --- | --- | --- |
| 거래처 초대 발급 | DB 함수 `so_trade_invite_issue`(구현 예정) | 이 쓰기는 보안 정의자 함수로만 한다. 같은 함수에서 검사하면 우회할 길이 없다 |
| 초대 수락 | DB 함수 `so_trade_invite_accept`(구현 예정) | 위와 같음. 수락하는 쪽의 사업자명을 본다. 받은 초대 열어 보기, **코드 확인과 거절은 자기 사업자명을 보지 않는다**(§19.29.6) |
| 판매자가 직접 누르는, 이름이 보이는 발주 공유 | 서버의 접수 transaction | 이름이 보이는 방식인지는 채널·양식에 따라 서버가 판단한다. DB 행만으로는 직접 누른 발주와 예약 발주를 나눌 수 없다 |
| 공급처 발주 켜기(켜진 자체 출고를 외부로 바꾸기 포함) | 서버의 설정 저장 transaction | 규칙 전에 켜진 공급처는 예외라 표 제약으로 걸 수 없다. 저장 앞뒤의 상태를 견줘야 "처음 켜짐"을 알 수 있다(아래 "공급처 발주를 켤 때") |

검사 순서는 네 동작이 같다.

1. 기존 인증 잠금(user → 연결 → 세션)을 잡은 뒤, 업무 행보다 먼저 자기 판매자 행을 `SELECT business_name FROM sellers WHERE id = … FOR SHARE`로 읽는다. 서버에서는 `sellerorder_auth` 역할로 실행한다.
2. NULL이면 아무것도 쓰지 않고 끝낸다. 예외가 둘이다. 공급처 발주 켜기는 아래 조건까지 본 뒤 정한다. **초대 수락은 판매자 행을 먼저 잠그되 판단은 미룬다.** 초대 행을 잠그고 끝난 상태와 기한, 자기 초대인지, 코드를 차례로 본 뒤에 사업자명을 본다. 코드가 틀리면 사업자명이 없어도 횟수와 접수를 저장한다(§19.29.6). DB 함수는 `ERRCODE='23514'`, `CONSTRAINT='seller_business_name_required'`, `TABLE='sellers'`, `SCHEMA='public'`으로 거부한다. 이 이름은 앞으로 만들 함수의 계약이며 지금 DB에는 없다.
3. 값이 있으면 그 잠금을 커밋까지 쥐고, 초대 행(초대를 만들거나 바꾸는 동작만), 거래 연결 행, 업무 행은 그 뒤에 이 순서로 잠근다(§12.1). 사업자명 변경은 그동안 기다린다. 변경이 먼저 커밋되면 검사는 바뀐 값을 읽는다.

풀스택과 합의한 처리(R199):

- **저장하고 계속하기:** 저장을 먼저 커밋한다. 하던 동작은 새 transaction에서 다시 인가하고 사업자명도 다시 검사한다. 한 transaction에서 `FOR SHARE` 뒤에 같은 행을 갱신하면 같은 판매자의 두 요청이 서로 기다릴 수 있다.
- **설정 저장:** 마지막 커밋이 이긴다. revision 열은 두지 않는다.
- **거래처 호출:** 메시지 전송 같은 외부 호출은 커밋 뒤에 한다. 판매자 행을 잠근 채 외부 응답을 기다리지 않는다.
- **오류 구분:** 둘 다 23514이므로 제약 이름으로 나눈다. `seller_business_name_required`는 이름이 없어서, `sellers_business_name_check`는 넣은 값이 잘못돼서 거부한 것이다.
- **적용하지 않는 곳:** 받은 초대 열람과 기존 예약 실행에는 이 확인을 적용하지 않는다.

**예약 발주**는 검사하지 않는다. 보내는 쪽은 잠금 없이 값을 읽고, NULL이면 판매자 이름 줄을 뺀다. 양식의 보내는 사람 칸은 바꾸지 않는다. 막힌 일이 아니므로 공급처별 준비 상태, 준비 판정, 할 일 원인과 집계 어디에도 사업자명을 넣지 않는다. 알리는 곳은 왼쪽 메뉴의 "사업자명 입력하기"뿐이다. 발주 요약에 건수를 알리는 줄은 두지 않는다(기획 PR #167). `business_name IS NULL`을 읽을 때 계산하고, 별도 표시 열이나 공급처별 상태를 저장하지 않는다.

**비우기는 막는다.** 넣은 사업자명은 바꿀 수만 있고 비울 수 없다(SCR-01, PR #145). 막는 곳은 설정 API다. NULL, 빈 값, 공백만 있는 값을 모두 거부한다. DB는 빈 문자열과 공백만 있는 값은 제약으로 막지만 NULL로 되돌리는 것은 막지 않는다. 탈퇴·파기 때 비워야 할 수 있어 trigger를 두지 않았다.

#### 공급처 발주를 켤 때

공급처의 발주 시각과 상품별 스케줄이 하나도 켜져 있지 않던 공급처에 처음 하나가 켜질 때 묻는다(SCR-01, PR #145, R282). 모두 껐다가 다시 켜는 때와 상품의 공급처를 바꿔 처음 켜지는 때도 같다. 이미 켜진 공급처의 시각 변경이나 상품 추가 때는 묻지 않는다. 자체 출고(`suppliers.kind='self'`)와 내 발주 시각의 저장도 묻지 않는다. 연결된 공급처는 사업자명이 이미 있으므로(TRN-LINK-01) 물을 일이 없다. 사업자명이 없으면 그 저장 요청을 모두 되돌리고 묻는다. 저장 요청 하나는 모두 저장되거나 모두 되돌아간다. 넣지 않고 닫으면 켜려던 시각을 뺀 나머지(쉬는 날)만 새 저장 요청으로 보낸다(§27.3).

켜진 스케줄이 하나라도 있는 자체 출고 공급처를 외부로 바꿀 때도 묻는다. 바꾼 뒤에 쓰는 값으로 본다. 내 발주 시각은 자체 출고만 쓰므로 세지 않고, 그 공급처에 정한 시각이나 따로 정한 상품의 시각이 켜져 있을 때 묻는다. 넣지 않고 닫으면 종류와 스케줄은 그대로다. 켜진 스케줄이 없으면 이때 묻지 않고 첫 스케줄을 켤 때 묻는다. 외부를 자체 출고로 바꿀 때는 묻지 않는다. 근거는 [SERVICE_SPEC](../SERVICE_SPEC.md) SCR-01의 "예약된 발주는 보내는 시각에 막지 않는다"다(PR #150).

그래서 판정은 하나다. **"외부 발주 켜짐" = `kind`가 `self`가 아니고, 켜진 스케줄이 하나라도 있음.** 저장 전에 거짓이고 저장 뒤에 참이면 묻는다. 처음 켜기, 다시 켜기, 상품의 공급처 변경, 종류 변경, 종류와 스케줄을 한 저장에서 함께 바꾸는 경우가 모두 이 판정으로 갈린다. `kind`의 값은 `supplier`, `self`, `3pl`이고 NULL이 없다(`suppliers_kind_check`). `3pl`도 `self`가 아니므로 외부로 본다. 3PL 공급처의 발주를 켤 때도 사업자명을 받는다(SCR-01, PR #153).

별도 열 없이 기존 표에서 읽는다. 질의는 **§27.3의 `supplier-dispatch-on` 하나**다. 그 공급처가 쓰는 일정과 그 공급처의 상품이 따로 정한 일정에 켜진 줄이 있는지 본다. 판매 옵션의 값이 비어 있으면 상품의 기본값을 따른다. 시험이 문서에서 읽어 그대로 돌린다.

스케줄과 줄의 `enabled`, 줄의 `retired_at`뿐 아니라 공급처의 `kind`, 상품·옵션의 공급처, 스케줄 지정, 보관 여부를 바꾸는 저장도 결과를 바꾼다. 이런 저장은 모두 아래 순서를 따른다.

1. 인증 뒤 자기 `sellers` 행을 `FOR SHARE`로 읽는다. 값이 있으면 비울 수 없으므로 켜짐 조건은 볼 필요가 없다.
2. 영향받는 공급처(바꾸기 전과 바꾼 뒤 모두), 상품, 옵션을 `so_lock_mutation_roots`에 **한 번에** 넘겨 잠근다. 함수가 공급처 → 상품 → 옵션, 같은 종류는 UUID 순서로 잠근다. 나눠 부르면 이 순서가 깨질 수 있다. 이번 저장에서 새로 만드는 공급처·상품·옵션은 목록에서 뺀다. 이 함수는 행이 없는 ID를 받으면 42501로 거부하기 때문이다. 새 행이 가리키는 기존 공급처와 기존 상품은 그대로 잠근다.
3. 잠근 뒤 영향받는 공급처를 다시 읽는다. 잠근 목록과 다르면 transaction을 처음부터 다시 한다.
4. 영향받는 각 공급처에 §27.3의 질의를 저장 전과 저장 후에 실행한다. 거짓에서 참으로 바뀌었는데 사업자명이 NULL이면 그 요청을 모두 되돌리고 사업자명을 묻는다. 일부만 남기지 않는다. 판매자가 넣지 않고 닫은 뒤의 저장은 새 요청이고 1단계부터 다시 한다(§27.3). 이번 저장에서 만든 공급처의 저장 전 값은 거짓이다.

**같은 공급처를 동시에 켜는 두 요청**은 2단계의 공급처 행 잠금(`FOR UPDATE`)에서 한 줄로 선다. 뒤 요청은 앞 요청이 커밋된 결과를 다시 읽으므로 "처음 켜짐"은 한 요청만 본다. 앞 요청이 거부되면 뒤 요청이 처음 켜짐이 되어 똑같이 검사받는다. 잠그지 않으면 어긋난다. 예를 들어 한 요청이 상품 P의 스케줄을 켜고 다른 요청이 P의 공급처를 바꾸면, 서로 저장 전 상태를 읽어 둘 다 묻지 않은 채 새 공급처가 켜질 수 있다. 그래서 상품과 바꾸기 전후 공급처를 함께 잠근다. 이 잠금은 READ COMMITTED에서 잠근 뒤 새 질의로 다시 읽는 것을 전제로 한다.

§12.1의 "관련 판매자 root"는 `so_mutation_rank`가 정한 업무 표 9종(`suppliers`, `products`, `sale_options` 등)의 행이며 `sellers` 행이 아니다. 그래서 1단계의 `FOR SHARE`가 뒤 단계에서 더 강한 잠금으로 올라가지 않는다.

### 20.6 기존 행과 적용 순서

- 기존 판매자는 모두 `business_name`이 NULL이다. backfill은 없다. `name`의 닉네임은 그대로 둔다.
- 순서: migration 적용 → 새 서버 배포. 옛 서버는 `name`에 계속 닉네임을 넣을 수 있고 새 열을 모르므로 그대로 동작한다. 새 서버는 migration 전에 배포하지 않는다.
- 잠금: `sellers`에 짧은 ACCESS EXCLUSIVE 잠금이 필요하고, CHECK 확인으로 표를 한 번 읽는다. `lock_timeout`은 5초이며 넘으면 전체가 취소된다. 잠금을 기다리는 동안 `sellers`를 읽는 인증 요청이 그 뒤에 줄을 서므로 한가한 때 실행하고, 실패하면 다시 시도한다. 운영 크기의 시간은 재지 않았다.
- `name` 열 삭제와 저장된 닉네임 파기는 이번 범위가 아니다. 새 가입 코드가 배포되고 읽는 곳이 없음을 확인한 뒤 별도 작업으로 정한다.

### 20.7 되돌리기

1. 앱을 먼저 되돌린다. 옛 서버는 새 열이 남아 있어도 동작하므로 DB는 그대로 두는 것이 기본이다.
2. DB down은 `business_name`에 값이 하나라도 있으면 55000으로 거부한다. 열을 지우면 판매자가 넣은 사업자명을 잃는다.
3. `name`이 NULL인 판매자가 하나라도 있으면 역시 55000으로 거부한다. 그 상태에서는 NOT NULL을 다시 걸 수 없다. 닉네임을 지어내 채우지 않는다.
4. 둘 다 없을 때만 열을 지우고 `name`을 NOT NULL로 되돌린다. 그 밖에는 새 migration으로 고친다.

### 20.8 시험

`packages/db/scripts/verify-business-name.ts`(BN01~BN08, `db:verify`에 포함)가 격리 PG17에서 확인한다: 닉네임이 든 직전 판 upgrade와 재실행, 입력 전 down/up, 허용·거부 값, 다른 판매자 행 수정 0건, app 역할 쓰기 거부, 두 연결의 경합, 입력 뒤 down 거부, `name` 없는 가입. BN08은 `sellers.name`을 읽는 흔한 모양만 점검하며 범위는 §20.4에 적었다. 빈 DB 구축과 빈 상태 down은 `verify-migrations.ts`가 본다. 초대·수락·발주의 실제 거부, 공급처를 동시에 켜는 두 요청, 비우기 거부, 포털 응답은 구현이 없어 시험하지 않았다.

## 21. 웹 푸시 구독 키 판·암호화·발송 시도 (T277-123)

이 절은 계약만 정한다. migration·schema·코드는 바꾸지 않았다. 이 절에 적은 SQL은 일회용 PostgreSQL 17.12에서 실제 migration 16개를 적용한 위에 새 열을 더해 돌려 봤다. 결과와 한계는 [PR #149](https://github.com/tom783/sellerOrder/pull/149) 본문에 있다. 새 함수와 권한 변경은 아직 없어 시험하지 않았고, 경합은 같은 endpoint의 동시 등록만 봤다. 새 열·함수의 이름은 후속 migration의 제안이다. "제안값"이라고 쓴 숫자는 정해지지 않았다. 웹 푸시 운영 개방과 자동 재시도는 여전히 닫혀 있다([INFRA §11](INFRA.md#11-배포-전-확인할-증거문서-검증)의 T277-110 조건).

### 21.1 입력과 고른 안

기준 main은 `4481e65`다. RFC는 2026-12-24에 원문을 열어 확인했다.

| 근거 | 확인한 내용 |
| --- | --- |
| [RFC 8292 §4.2](https://www.rfc-editor.org/rfc/rfc8292.html#section-4.2) | 제한된 구독에는 구독을 만들 때 쓴 공개키의 개인키로 서명해야 한다. 키가 다르면 인증이 무효이고 401·403이 쓰일 수 있다. 키를 바꾸려면 새 구독이 필요하며, 서버는 구독마다 쓴 키를 기억해야 한다("need to remember the key") |
| [RFC 8030 §5](https://www.rfc-editor.org/rfc/rfc8030.html#section-5) | 201은 푸시 서비스가 접수했다는 뜻이고 기기에 전달됐다는 뜻이 아니다 |
| [RFC 8030 §5.2](https://www.rfc-editor.org/rfc/rfc8030.html#section-5.2)·[§5.4](https://www.rfc-editor.org/rfc/rfc8030.html#section-5.4) | TTL은 필수이고 푸시 서비스가 보관하는 시간이다. Topic은 URL-safe Base64 문자 32자까지이며, 푸시 서비스에 **아직 남아 있는** 같은 Topic의 메시지만 바꾼다. Topic은 암호화되지 않는다 |
| [RFC 8030 §7.3](https://www.rfc-editor.org/rfc/rfc8030.html#section-7.3)·[§6.3](https://www.rfc-editor.org/rfc/rfc8030.html#section-6.3) | 만료된 구독으로 보내면 404다. §6.3의 410은 메시지 전달 실패 영수증이라 구독 만료의 근거가 아니다 |
| [RFC 8030 §8.3](https://www.rfc-editor.org/rfc/rfc8030.html#section-8.3)·[RFC 8291 §2.1](https://www.rfc-editor.org/rfc/rfc8291.html#section-2.1) | endpoint는 주소를 아는 것만으로 권한이 되는 URL이다. auth가 새면 기기가 받아들이는 메시지를 남이 만들 수 있다 |
| [INFRA §4·§9-1](INFRA.md#4-secret-managercloud-kms접근감사), DevOps R195, 인프라 R200 | 겹침 회전, 401·403의 값 보존, worker만 암호화, 발송 전 시도 기록, 푸시 전용 KMS 키 |
| [초기 SQL](../../packages/db/migrations/20261213133000_initial.sql) 1363행·1541행·2251행·4125~4133행·4225~4267행 | 현재 두 표의 열·제약·권한. 뒤 migration은 `fk_209`를 NO ACTION으로 바꾼 것([보관 SQL](../../packages/db/migrations/20261213143000_order_retention.sql) 908행) 말고 두 표를 바꾸지 않았다 |

| 정한 것 | 고른 안 | 이유 |
| --- | --- | --- |
| A. VAPID 키 판 | 구독 행에 공개키 자체를 `vapid_public_key` 한 열로 저장 | 구독이 실제로 묶인 값이다. worker가 가진 개인키에서 공개키를 계산해 바로 맞춰 볼 수 있어 이름과 버전을 잇는 표가 필요 없다 |
| B. 암호화 | 행마다 데이터 키 하나. 세 암호문·감싼 데이터 키·키 참조를 함께 바꿈. 정상 회전은 재암호화, 복원·키 소실은 전부 무효화 | 구독은 다시 만들 수 있다. 정상 회전에서는 사용자가 할 일이 없고, 복원에서는 되살아난 구독을 가려낼 필요가 없다 |
| C. 시도 기록 | `notification_deliveries`에 열 추가(시도 표를 만들지 않음) | 한 행에 상태가 하나뿐이라 진행 중 시도도 하나다. 시도별 이력을 요구하는 기획·운영 규칙이 없고, 보관 삭제 순서도 그대로다 |

### 21.2 구독 표의 새 모양

`desktop_push_subscriptions`에 더하거나 바꾸는 것이다.

| 열 | 형식 | 뜻 |
| --- | --- | --- |
| `vapid_public_key` | text NULL, `^B[A-P][A-Za-z0-9_-]{84}[AEIMQUYcgkosw048]$` | 구독을 만들 때 쓴 VAPID 공개키. P-256 비압축 점 65바이트를 패딩 없는 base64url로 쓴 87자. 비밀이 아니다. 저장 뒤 바꾸지 않고, 구독이 끝나도 남긴다. **NULL은 "어느 키로 만들었는지 모름"** |
| `key_reference` | text NULL, 길이 1 이상 | 저장 암호화 키의 불변 버전 참조. `supplier_contacts.key_reference`([g09 SQL](../../packages/db/migrations/20261214021000_g09_core.sql) 35행)와 같은 이름·형식 |
| `encrypted_data_key` | bytea NULL, 1바이트 이상 | KMS로 감싼 데이터 키. 행마다 하나 |
| `value_digest` | bytea NULL, 정확히 32바이트 | 같은 값의 재등록인지 KMS 없이 비교하는 해시(§21.5). 유효한 동안만 둔다 |
| `server_ended_at`, `server_end_reason` | timestamptz NULL, text NULL. 둘 다 있거나 둘 다 없음 | 서버가 끝낸 때와 이유. 이유: `vapid_key_retired` · `vapid_key_compromised` · `vapid_key_unknown` · `encryption_key_lost` · `subscription_values_compromised` · `restored` · `replaced` · `signed_out` · `account_closed` |
| `send_blocked_at` | timestamptz NULL | 푸시 서비스가 401·403으로 거절해 이 구독의 발송을 멈춘 때(§21.4). 끝난 것이 아니므로 암호 값을 보존하고, 유효 조건과 UNIQUE에 넣지 않는다 |
| `device_type` | CHECK를 `pc`·`mobile`로 넓힘 | DB가 받을 수 있게만 한다. API 개방은 따로다(§21.9) |

끝난 이유는 세 갈래로 나누어 섞지 않는다.

- `revoked_at`: 사용자가 알림을 껐다. 로그아웃과 계정 전환은 알림을 끈 것이 아니므로 여기에 적지 않는다.
- `provider_invalidated_at`: 푸시 서비스가 404, 또는 그 공급자 문서가 구독 만료·삭제라고 밝힌 410으로 답했다.
- `server_ended_at`: 그 밖에 우리 서버가 끝냈다. 로그아웃·계정 전환(`signed_out`)도 여기에 속한다.

**유효한 구독**은 세 시각이 모두 NULL인 행이다. `send_blocked_at`이 있어도 유효하다. 한 번 끝난 구독은 되살리지 않는다. 다시 등록하면 새 행이 생긴다.

최종 CHECK는 다음과 같다. 두 키 열은 서로 독립이다. 하나로 다른 하나를 추정하거나 합치지 않는다.

```sql
CHECK (
  (revoked_at IS NULL AND provider_invalidated_at IS NULL AND server_ended_at IS NULL
   AND vapid_public_key IS NOT NULL
   AND num_nonnulls(encrypted_endpoint, encrypted_p256dh, encrypted_auth, encrypted_data_key, key_reference, value_digest) = 6)
  OR
  (num_nonnulls(revoked_at, provider_invalidated_at, server_ended_at) >= 1
   AND num_nonnulls(encrypted_endpoint, encrypted_p256dh, encrypted_auth, encrypted_data_key, key_reference, value_digest) = 0)
)
```

기존 `UNIQUE(seller_id,user_id,endpoint_hash)`는 유효한 행에만 거는 `endpoint_hash` 하나의 부분 UNIQUE로 바꾼다. **유효한 endpoint는 판매자와 사용자를 통틀어 하나뿐이다**(풀스택 R201). UNIQUE는 RLS와 무관하게 걸리므로 등록하는 쪽이 볼 수 없는 다른 판매자의 행도 막는다. 뒤 사용자가 같은 브라우저에서 등록할 때 앞 사용자의 유효 구독과 한 endpoint를 함께 가지지 못한다. 뒤 사용자가 등록하지 않으면 이 제약은 작동하지 않는다. 로그아웃 없이 세션이 만료되거나 다른 기기에서 세션을 회수하면 앞 사용자의 구독이 그 브라우저에 남는다(§21.10). 끝난 행은 막지 않으므로 해제 뒤 재등록은 된다. 옛 제약에 기대는 FK는 없다(`fk_210`은 `(seller_id,id)`를 참조하며, 시험에서도 CASCADE 없이 지워졌다).

```sql
CREATE UNIQUE INDEX push_subscription_active_once
  ON desktop_push_subscriptions (endpoint_hash)
  WHERE revoked_at IS NULL AND provider_invalidated_at IS NULL AND server_ended_at IS NULL;
```

옛 행을 되살려 쓰는 안은 고르지 않았다. 해제 전에 보낸 발송의 늦은 404가 되살린 구독을 무효로 만들 수 있기 때문이다. 새 행이면 늦은 404는 옛 행에만 닿는다.

### 21.3 VAPID 키 판

**키 판 표를 만들지 않는다.** 표를 두면 판매자와 무관한 플랫폼 표, 권한, 상태 관리가 늘지만 얻는 것은 키의 별칭과 종료일뿐이다. 어떤 개인키를 쓸 수 있는지는 worker 설정의 고정 버전 목록이 이미 정한다(INFRA §4). 키 종료일을 DB가 강제해야 하는 요구가 생기면 그때 만든다. 공개키의 지문이나 `v1` 같은 이름을 저장하는 안은 변환 규칙이나 대응표가 하나 더 필요해서 뺐다.

- 등록 때 저장하는 값은 **브라우저가 그 구독을 만들 때 실제로 쓴 공개키**다. 서버의 "현재 키"로 채우면 안 된다. 회전 중에는 옛 공개키를 받은 화면이 늦게 등록할 수 있다. 등록 API는 `vapidPublicKey`를 필수로 받는다(풀스택 R201). 브라우저 구독의 `options.applicationServerKey`를 패딩 없는 base64url로 쓴 값이다. 지금 [openapi](openapi.yaml)의 `registerDesktopSubscription`에는 이 칸이 없고, OpenAPI와 생성 타입은 풀스택이 바꾼다.
- worker는 받은 공개키가 지금 새 구독에 허용한 키인지 확인한다. 브라우저에서 값을 읽을 수 없거나 허용한 키가 아니면 저장하지 않고 새 키로 다시 구독하게 한다.
- **NULL인 기존 행은 보내지 않는다.** 등록 시각이나 현재 키로 추정해 채우지 않는다. 제약을 강화하기 전에 `vapid_key_unknown`으로 끝내고 재구독받는다(§21.9).

옛 키 종료를 판단할 조회는 아래와 같다. 여러 판매자를 함께 세므로 운영 역할(owner)로 실행한다. 키마다 유효 구독 수와 진행 중 발송 수가 **모두 0**이면 종료할 수 있다.

```sql
SELECT s.vapid_public_key,
  count(*) FILTER (WHERE s.revoked_at IS NULL AND s.provider_invalidated_at IS NULL AND s.server_ended_at IS NULL) AS active,
  count(*) FILTER (WHERE EXISTS (SELECT 1 FROM notification_deliveries d
    WHERE d.seller_id = s.seller_id AND d.subscription_id = s.id AND d.state = 'sending')) AS sending
FROM desktop_push_subscriptions s GROUP BY s.vapid_public_key;
```

이 조회용 인덱스는 만들지 않는다. 회전 때만 가끔 실행하고, 진행 중 발송은 기존 `(seller_id,subscription_id)` 인덱스로 찾는다. 실제 행 수와 시간은 재지 않았다.

### 21.4 구독이 끝나거나 멈추는 경우

"대기 발송"은 `waiting`·`retry_wait`다. 구독을 끝낼 때는 구독 행과 그 구독의 대기 발송을 **한 transaction**에서 바꾼다. `sending`인 건은 이미 나갔을 수 있으므로 표에 따로 쓴 경우가 아니면 그대로 두고, 결과나 시도 기한으로 닫는다.

| 경우 | 구독 행의 변화 | 암호 값 | 다시 등록하는 방법 | 대기 발송 |
| --- | --- | --- | --- | --- |
| 정상 VAPID 회전(겹침 중) | 없음. 새 구독만 새 공개키로 저장 | 보존 | 필요 없음. 새 키로 바꾸려면 새 구독 | 그 구독의 옛 키로 계속 보냄 |
| 옛 VAPID 키 종료 기한 | `vapid_key_retired`로 끝냄 | 삭제 | **새 구독** | `cancelled`(`subscription_closed`) |
| VAPID 개인키 유출 | 그 키의 구독을 겹침 없이 모두 `vapid_key_compromised`로 끝냄 | 삭제 | **새 구독** | `cancelled`(`subscription_closed`) |
| 키를 모르는 기존 행(이관 3단계) | `vapid_key_unknown`으로 끝냄 | 삭제 | 브라우저가 알려 준 공개키가 허용된 키면 같은 endpoint 가능, 아니면 새 구독 | `cancelled`(`subscription_closed`) |
| 404 또는 공급자가 구독 만료로 명시한 410 | `provider_invalidated_at` 기록 | 삭제 | **새 구독** | 이 건은 `subscription_gone`, 나머지는 `cancelled`(`subscription_closed`) |
| 401·403 | `send_blocked_at` 기록. 끝내지 않음 | **보존** | 필요 없음. 공개키를 잘못 등록했으면 바른 값으로 다시 등록해 새 행이 대신함 | 이 건은 `blocked`. 이 구독의 나머지는 보내지 않고 두며, 기한이 지나면 `cancelled`(`expired`) |
| 일시적인 KMS 오류 | 없음 | **보존** | 필요 없음 | 시도를 시작하지 않고 멈춤·경보. 기한이 지나면 `cancelled`(`expired`). 시도를 기록한 뒤 복호화에 실패한 건은 보내지 않은 것이 확실하므로 `blocked`(`decrypt_unavailable`) |
| 암호화 키 정상 회전 | 다섯 암호 열만 새 버전으로 바꿈 | 재암호화 | 필요 없음 | 그대로 |
| 암호화 키 영구 소실 | 발송을 먼저 닫고 `encryption_key_lost`로 끝냄 | 삭제 | 같은 endpoint 가능 | `cancelled`(`subscription_closed`) |
| 저장 암호화 키 또는 구독 값의 유출 의심 | 발송과 등록을 닫고 그 환경의 유효 구독을 모두 `subscription_values_compromised`로 끝냄(아래 "유출이 의심될 때") | 삭제 | **새 구독** | `cancelled`(`subscription_closed`) |
| DB 복원 | 발송을 먼저 닫고 유효 구독을 모두 `restored`로 끝냄(§21.8) | 삭제 | 같은 endpoint 가능. 자동이 아니라 한 번 물음 | `cancelled`(`restored`). `sending`은 `unknown`(`restored`). 이미 `unknown`이던 행은 그대로 |
| 로그아웃·계정 전환 | `signed_out`으로 끝냄 | 삭제 | 브라우저 구독도 해지하므로 **새 구독** | `cancelled`(`subscription_closed`) |
| 사용자가 알림을 끔 | `revoked_at` 기록 | 삭제 | 사용자가 다시 켤 때만. 브라우저 구독이 남아 있으면 같은 endpoint 가능 | `cancelled`(`subscription_closed`) |
| 같은 endpoint를 다른 값으로 재등록 | 옛 행을 `replaced`로 끝내고 새 행 추가 | 옛 행만 삭제 | 새 행이 대신함 | 옛 행의 것은 `cancelled`(`subscription_closed`) |
| 계정 종료 | `account_closed`로 끝냄 | 삭제 | 해당 없음 | `cancelled`(`subscription_closed`) |

- **같은 endpoint 가능:** 브라우저에 남은 구독을 서버에 다시 보내면 된다.
- **새 구독:** 브라우저에서 기존 구독을 해지하고 허용된 공개키로 새로 만들어야 한다.

**유출이 의심될 때.** 구독 값이나 저장 암호화 키의 유출이 의심되면 구독을 가려내지 않고 전부 끝낸다.

1. 발송과 등록을 닫는다.
2. VAPID 키와 저장 암호화 키를 바꾼다. 겹침 기간을 두지 않고, 옛 VAPID 키를 "새 구독용"과 "기존 구독 전용" 목록에서 모두 뺀다.
3. 그 환경의 유효 구독을 모두 `subscription_values_compromised`로 끝내고 암호 값을 지운다. 대기 발송은 취소한다. 이미 시작한 건은 결과나 시도 기한으로 닫는다.
4. 진행 중이던 등록이 없고 유효 구독이 0건인지 확인한 뒤 연다.

대가는 모두가 다시 구독하는 것이다. 유출된 구독만 골라 막지 않아도 되는 근거는 셋이다. ① 옛 VAPID 공개키로 만든 구독은 등록의 "새 구독용 키" 확인에서 거부되므로 유출된 endpoint가 다시 유효해지지 않는다. 공개키를 속여 등록해도 새 키로 서명한 발송은 푸시 서비스가 거절한다. ② 유출 전 백업을 복원해도 허용 키 목록은 DB 밖 worker 설정에 있어 결과가 같다. 이 설정은 DB와 함께 옛 판으로 되돌리지 않는다. ③ 제한된 구독은 VAPID 개인키 없이는 보낼 수 없다([RFC 8292 §4.2](https://www.rfc-editor.org/rfc/rfc8292.html#section-4.2)). 옛 VAPID 개인키까지 유출되면 공격자는 브라우저가 옛 구독을 해지할 때까지 직접 보낼 수 있다. 이것은 구독을 골라 막는 방식으로도 막지 못한다.

유출된 구독만 골라 끝내고 그 endpoint의 재등록을 막는 안(인프라 R202)은 뺐다. 1단계 규모에 비해 잠금, 판매자를 넘는 확인 함수, DB 밖 기록 같은 장치가 많고, 막기 위해 행을 오래 두는 예외가 탈퇴 30일 파기(DEC-035)와 부딪친다. R202와 달라진 점은 T277-130에서 맞춘다.

**자동 재등록(확정).** 근거는 [SERVICE_SPEC](../SERVICE_SPEC.md) "웹 푸시가 끊겼을 때와 발송 기록"이다(PR #153). 브라우저의 알림 허용(`granted`)이 남아 있을 때만 한다.

| 경우 | 끝난 이유 | 동작 |
| --- | --- | --- |
| 브라우저 구독이 만료됨 | `provider_invalidated_at`(404·명시된 410) | 자동. 새 구독이 필요 |
| 같은 계정으로 같은 브라우저에 다시 로그인 | `signed_out` | 자동. 로그아웃해 있는 동안에는 구독이 끝나 있어 보내지 않음 |
| 다른 계정이 로그인 | 그 계정의 행이 없음 | 앞 계정의 설정을 물려받지 않고 새로 물음 |
| 서버를 백업에서 복원 | `restored` | 한 번 물음. 받지 않겠다고 하거나 답 없이 닫으면 꺼진 채로 둠 |
| 판매자가 직접 끔 | `revoked_at` 있음 | 위 어느 경우에도 다시 켜지 않음 |
| 키 종료·유출·소실 | `vapid_key_retired`, `vapid_key_compromised`, `vapid_key_unknown`, `encryption_key_lost`, `subscription_values_compromised` | 자동. **기획 문장에는 없고, 만료와 같게 다루는 DB 해석이다** |

- **복원 뒤의 물음:** 받지 않겠다고 하거나 답 없이 닫으면 해제 함수에 `user_disabled`를 넘겨 `revoked_at`을 적는다. 그러면 `disabled`가 되어 다시 묻지 않으므로 물었는지를 적는 새 열이 필요 없다. 설정에서 다시 켤 수 있다.
- **재로그인:** 로그아웃 때 브라우저 구독을 해지하면 endpoint가 없어 서버 행으로는 알 수 없다. 브라우저에 "이 계정은 켜 둠"을 기억해야 하며 방법은 T277-124가 정한다. 이 기억은 서버의 `disabled`와 `restored`를 이기지 못한다.

화면이 읽는 값은 네 가지다. 자기 판매자·사용자의 행에서 `endpoint_hash`가 같은 것만 본다. 유효 행이 있으면 그 행을, 없으면 `created_at`이 가장 늦은 행을 쓴다. "켜 둔 상태"를 따로 저장하는 설정값은 없다. 새 표나 설치 ID도 만들지 않는다.

| 읽기 값 | 그 행의 상태 | 자동 등록 |
| --- | --- | --- |
| `active` | 유효. `send_blocked_at`이 있어도 같음 | 필요 없음 |
| `disabled` | `revoked_at` 있음(다른 종료 시각이 함께 있어도) | 안 함 |
| `needs_resubscribe` | `revoked_at` 없이 `server_ended_at` 또는 `provider_invalidated_at` 있음 | 함. `restored`만 한 번 물음 |
| `not_registered` | 행 없음. 다른 계정이 쓰는 endpoint여도 구분해 알리지 않음 | 서버 행으로는 안 함 |

- **새 구독이 필요한 경우:** 새 endpoint에는 행이 없다. 그래서 브라우저 구독을 해지하기 전에 옛 endpoint로 먼저 판단하고, 해지와 새 등록을 이어서 한다.
- **서버 행만으로 알 수 없는 경우:** 브라우저가 구독을 스스로 잃었거나(사이트 데이터 삭제, 만료 등) 끝난 행이 정리됐거나 복원으로 행이 사라지면 `not_registered`가 된다. 만료 때 자동으로 켜려면 재로그인과 같은 브라우저 쪽 기억이 필요하다.

**401·403은 그 구독만 멈춘다.** VAPID 키는 플랫폼 공용이고 공개키는 브라우저가 알려 준 값이라, 한 건으로 키 전체를 멈추면 잘못 등록된 구독 하나가 모든 판매자의 푸시를 막는다.

- **구독 단위(DB에 저장):** 결과를 쓰는 transaction에서 `so_push_attempt_finish`가 `send_blocked_at`을 적고 경보한다. 시작 함수는 이 값이 있으면 보내지 않는다. worker가 재시작해도 유지된다.
- **키 단위(DB에 저장하지 않음):** 서로 다른 구독 여럿이 거절되거나 서명·시각 오류로 확인될 때만 그 키 전체를 멈춘다. "여럿"의 숫자는 T277-124가 정한다. 키별로 멈춘 구독 수는 `vapid_public_key`와 `send_blocked_at`으로 센다. 재시작하면 키 단위 중지는 풀리지만 멈춘 구독은 남아 있어 다시 세어 판단할 수 있다. 계속 닫아 두는 것은 발송 스위치(T277-121)의 몫이다.
- **푸는 경우:** 다른 값으로 다시 등록하면 새 행이 옛 행을 대신한다. 같은 값의 재등록은 기존 행을 돌려주므로 풀리지 않는다. 플랫폼 쪽 원인을 고친 뒤에는 운영자가 owner로 값을 지운다.
- 발송 기록의 `blocked` 행에서 계산하는 안은 열이 필요 없지만, 기록이 30일 뒤 지워지면 풀리고 운영자가 따로 풀 수 없어 고르지 않았다.

어느 경우에도 `notifications`, 앱 예외함, 업무 원본은 지우지 않는다. 놓친 알림은 앱 목록에서 확인한다.

### 21.5 구독 값 암호화

**키 선택(인프라 R200): 푸시 구독 전용 새 KMS 키**(서울 `asia-northeast3`, 대칭 SOFTWARE KEK). 설계 입력이며 **오너 승인 전이라 만들지 않았다.** 연락처 키를 같이 쓰면 구독의 회전·폐기가 연락처 복구에 묶이고, Secret Manager 데이터 키는 worker에 장기 키를 직접 노출해서 뺐다. 수량은 초기 4키·7버전, 회전이 겹칠 때 4키·8버전이다. 금액은 INFRA §10이 원본이며 그 갱신은 T277-130(인프라)이 맡는다.

**범위.** endpoint·p256dh·auth 셋을 모두 암호화한다. p256dh는 공개키지만 셋을 한 묶음으로 다뤄야 규칙이 하나로 끝난다.

**`endpoint_hash`는 암호화하지 않는 평문 해시다.** 받은 endpoint 문자열 그대로의 UTF-8 바이트를 SHA-256한 소문자 16진수 64자로 고정한다(현재는 형식 제약이 없음). 쓰는 곳은 같은 기기의 재등록 판정 하나다.

- 남는 위험: 원문 endpoint를 이미 가진 사람은 이 DB에 그 구독이 있는지 맞춰 볼 수 있고, 같은 endpoint의 행끼리 이어진다.
- 해시만으로 endpoint를 되찾기는 어렵다. RFC 8030 §8.3이 최소 120비트의 무작위 값을 넣도록 설명하기 때문이다. 다만 실제 공급자의 무작위성은 확인하지 않았다. 별도 비밀을 섞는 HMAC은 관리할 키가 하나 늘어 쓰지 않는다.
- 로그·지표·일반 응답에는 넣지 않는다. 끝난 행에는 남으며 보존 기간은 그 행을 따른다.

**`value_digest`는 재등록 비교용 해시다.** 같은 판매자·사용자의 유효 구독 안에서만 비교한다. 화면을 열 때마다 등록이 와도 KMS로 풀지 않고, KMS가 잠깐 멈춰도 같은 값의 재등록은 확인할 수 있다.

- 계산: `SHA-256("sellerOrder.web-push-values.v1" ‖ 0x00 ‖ 네 값을 endpoint, p256dh, auth, vapid_public_key 순서로 각각 길이(4바이트 big-endian) ‖ 바이트)`. endpoint는 UTF-8 바이트, 나머지 셋은 base64url을 푼 바이트다. 길이를 넣어 값의 경계가 섞이지 않게 한다.
- 해시만으로 값을 맞혀 보기는 어렵다. [RFC 8291 §3.2](https://www.rfc-editor.org/rfc/rfc8291.html#section-3.2)는 auth를 추측하기 어려운 16바이트로 만들도록 요구한다(암호학적 난수 생성기는 SHOULD). 실제 브라우저의 난수 품질은 확인하지 않았다.
- 같은 endpoint에 다른 키 값이 오는 경우를 조용히 넘기지 않고, KMS 없이 알아내려고 둔다. 키 없는 SHA-256을 쓴다. HMAC으로 하면 보관할 키와 비용이 늘어 INFRA §10이 바뀐다.
- 전달 역할만 읽고 worker 안에서만 쓴다. 구독이 끝나면 암호 값과 함께 지운다. 로그·지표·응답에 넣지 않는다.

**KMS 호출 수**

| 동작 | 호출 |
| --- | --- |
| 같은 값의 등록 확인 | 0회 |
| 새 등록, 값 교체 | 감싸기 1회 |
| 발송 시도 | 시도마다 풀기 1회 |
| 재암호화 | 행마다 2회(풀기 1, 감싸기 1) |

경합과 재시도로 늘어나는 호출은 여기에 없으며 실측에 더한다.

**저장 규칙**

- 행마다 새 256비트 데이터 키 하나를 만들어 세 값을 AES-256-GCM으로 암호화한다. 같은 키를 세 번 쓰므로 **nonce는 필드마다 반드시 달라야 한다.** 필드마다 데이터 키를 만드는 연락처(INFRA §4-1)와 다르다. 대신 KMS 호출이 필드 수만큼 늘지 않는다.
- 감싼 데이터 키는 각 봉투 안에 세 번 넣지 않고 `encrypted_data_key` 열에 한 번 둔다. 세 벌이 서로 어긋날 수 없고, 값 묶음 CHECK(§21.2)로 빠진 것을 막을 수 있다. nonce·tag·형식판은 각 암호문 봉투 안에 둔다.
- `key_reference`에는 허용 목록으로 확인한 실제 CryptoKeyVersion이나 불변 로컬 버전만 쓴다. `latest`나 이동 별칭은 안 된다. 로컬 키는 worker SecretStore에 따로 두고 운영 키와 나눈다.
- 암호화 전에 버전을 고정하고, KMS 응답의 버전이 `key_reference`와 같은지 확인한다. 풀 때는 상위 CryptoKey를 넘긴다. 풀렸다는 것만으로 참조가 맞다고 보지 않는다. 행의 참조와 감쌀 때의 버전을 인증된 값으로 묶는다.
- AAD는 두 가지다. 데이터 키를 감쌀 때는 행 단위로 고정한다: 판매자 ID, 사용자 ID, 구독 ID, 용도(`web-push-subscription`), 형식판, `vapid_public_key`, `key_reference`. 필드를 암호화할 때는 여기에 필드 이름을 더한다. 다른 행이나 다른 필드로 옮긴 암호문은 풀리지 않는다. 둘 다 풀기 전에 믿을 수 있는 행 값만으로 같은 바이트를 다시 만들 수 있어야 하므로, 풀어야 알 수 있는 값은 넣지 않는다. 정확한 직렬화는 T277-124가 정하고 시험한다.
- 암호 다섯 열(암호문 셋, `encrypted_data_key`, `key_reference`)은 항상 한 UPDATE나 INSERT로 바꾼다. `value_digest`는 등록 때 함께 넣고, 재암호화 때는 원문이 같으므로 바꾸지 않는다. DB는 여섯 값이 함께 있는지만 보장한다. 버전 일치, nonce, AAD는 worker가 보장한다.

**회전**

1. 새 쓰기를 새 버전으로 고정한다.
2. 유효 구독을 하나씩 풀어 새 데이터 키로 다시 암호화한다. KMS 호출은 transaction 밖에서 하고, 저장은 `WHERE id = … AND key_reference = <읽은 옛 참조> AND <유효>`로 한다. 0행이면 그사이 바뀐 것이므로 다시 읽는다.
3. 옛 버전의 쓰기, 유효 구독, 진행 중 발송이 모두 0이 되면 종료를 검토한다.

만료되기를 기다리는 자연 교체는 기본으로 쓰지 않는다. 구독의 끝나는 때가 정해져 있지 않아 옛 버전을 언제까지 둘지 모른다. 기한을 합의하고 남은 구독을 끝내는 경우에만 쓸 수 있다.

**복원.** 복원된 유효 구독을 모두 무효화한다. DB 밖 원장에 해제·무효를 계속 적어 두고 다시 적용하는 안은 모든 해제마다 외부 기록이 필요하고, 하나만 빠져도 해제한 기기로 알림이 간다. 백업 뒤에 등록한 구독은 어차피 DB에 없다. 대가는 모든 사용자가 앱을 다시 열 때까지 OS 알림을 못 받는 것이다. 그동안에도 앱 목록은 원본 그대로다.

연락처의 "T_clean+7일 복호화 유지"(INFRA §4-1)는 그대로 적용하지 않는다. 복원한 구독을 풀 일이 없기 때문이다. 다만 옛 키 없이 격리 복원이 끝나고, 옛 구독과 밀린 발송이 되살아나지 않으며, 진행 중 작업과 되돌리기에 옛 키가 필요 없다는 것을 T277-121이 먼저 실증해야 한다. **그 전에는 옛 버전을 종료하지 않는다.** 암호문이 든 DB·백업의 기존 보존·파기 상한(§9)은 바뀌지 않는다.

### 21.6 등록과 해제

등록은 web이 인증하고 worker가 저장한다(INFRA §4 "구독값 암호화 경계").

1. web이 로그인·CSRF·동의를 확인하고 제한된 내부 경로로 worker에 넘긴다.
2. worker가 목적지 허용 목록과 공개키를 확인한다. 공개키는 "새 구독용 키"여야 한다. 아니면 거부하고, 브라우저 구독을 해지한 뒤 새 공개키로 다시 구독하게 한다.
3. 같은 endpoint의 유효 행이 있으면 그 행을 잠그고 동의·유효 상태·`value_digest`를 확인한다. KMS는 부르지 않는다. 받은 값으로 계산한 해시와 같으면 그 **기존 ID를 그대로 돌려주고 끝낸다.** 화면이 열릴 때마다 다시 등록해도 행이 늘거나 대기 발송이 취소되지 않는다.
4. 새로 저장해야 하면 **worker가 새 구독 ID를 먼저 만든다.** ID가 AAD에 들어가므로 DB 기본값으로 만들 수 없다. 옛 ID는 다시 쓰지 않는다. 그 ID로 암호화한다. 3단계의 짧은 transaction은 이미 닫혔고, KMS 호출 중에는 transaction을 열어 두지 않는다.
5. 한 transaction에서 현재 인증을 다시 확인하고, 3단계에서 본 유효 행을 다시 잠가 동의·유효 상태·해시가 그대로인지 본다. 달라졌으면 2단계부터 다시 한다. 값이 다른 옛 행은 `replaced`로 끝내고 새 행을 넣는다. 멱등 receipt에는 구독 ID만 남긴다.
6. `push_subscription_active_once`의 23505가 나면 되돌린 뒤, 새 transaction에서 자기 판매자·사용자의 유효 행을 같은 `endpoint_hash`로 다시 읽는다.
   - **보이면 자기 행과의 충돌**(동시 등록)이다. 2단계부터 다시 한다.
   - **보이지 않으면 남의 행과의 충돌**로 다룬다. 브라우저 구독을 새로 만들라고만 답하고 다른 계정이 있다는 사실은 알리지 않는다. 허용하지 않은 공개키를 거부할 때와 같은 답을 쓴다. 그사이 자기 행이 끝난 드문 경우도 여기에 들어오지만 새 구독을 만들면 풀린다.

해제는 KMS가 필요 없으므로 web이 `so_push_subscription_revoke(구독 ID, 이유)`를 부른다. 이유는 둘 중 하나이고, 함수가 자기 구독인지 확인한 뒤 종료 기록, 암호 값 삭제, 대기 발송 취소를 함께 한다.

| 이유 | 유효한 구독 | 이미 끝난 구독 |
| --- | --- | --- |
| `user_disabled`(알림 끄기) | `revoked_at` 기록 | `revoked_at`이 없으면 그것만 더 적음. 적지 않으면 껐는데도 다음 방문 때 자동으로 다시 등록됨. 복원 뒤의 물음을 거절하거나 닫은 때도 이것을 씀 |
| `signed_out`(로그아웃·계정 전환) | `server_ended_at`과 `signed_out` 기록 | 바꾸지 않고 성공 |

로그아웃과 계정 전환 때는 화면이 서버 구독을 끝내고 브라우저 구독도 해지한다(풀스택 R201). 서버 쪽이 실패해도 옛 행이 유효하게 남아 있어 새 계정은 그 endpoint를 쓰지 못한다. 재로그인 때의 자동 등록은 §21.4를 따른다.

### 21.7 발송 시도 기록

#### 두 안의 비교

| 판단 사례 | (1) 열 추가 — **고른 안** | (2) 추가 전용 시도 표 |
| --- | --- | --- |
| 기록 뒤 발송 전에 중단 | `sending`으로 남고 시도 기한이 지나면 `unknown`. 보냈는지 알 수 없으므로 안 보낸 것으로 보지 않는다 | 시도 행이 열린 채 남고, 기한 뒤 불명 결과 행을 추가 |
| 응답 유실 | 위와 같다. 조회할 방법이 없다 | 위와 같다 |
| 다음 시도 뒤 늦게 온 201 | 시도 번호가 달라 0행. 현재 시도 상태를 덮지 않고 로그만 남긴다. **앞 시도가 접수됐다는 사실은 DB에 남지 않는다** | 앞 시도 행에 접수로 남음 |
| 다음 시도 뒤 늦게 온 404 | 발송 행은 그대로. 구독은 `provider_invalidated_at`으로 끝낸다. 구독의 사실이고 구독 ID는 다시 쓰지 않으므로 시도 번호와 무관하게 안전하다 | 같음 |
| 다음 시도 뒤 늦게 온 403 | 발송 행은 그대로. 유효한 구독이면 `send_blocked_at`을 적고 경보한다 | 앞 시도 행에 남음 |
| 5xx 응답 | 접수 여부를 모르므로 `unknown`(`provider_unconfirmed`) | 불명 결과 행을 추가 |
| worker 둘이 같은 건을 잡음 | 행 잠금과 시도 번호 비교로 하나만 `sending`을 만든다. 다른 쪽은 0행 | 진행 중 부분 UNIQUE로 하나만 성공 |
| worker 재시작 | `sending`을 이어서 보내지 않는다. 기한 뒤 `unknown`으로 정리한다. `waiting`은 다시 집는다 | 같음 |
| 보관 삭제 | 바뀌는 것 없음 | `notification_deliveries`보다 먼저 지우도록 삭제 함수를 고쳐야 함 |

(1)이 잃는 것은 앞 시도의 개별 결과뿐이다. 이 상황은 결과 불명 뒤 자동 재시도를 켰을 때만 생기는데 지금은 닫혀 있다. 켠 뒤 시도별 감사가 필요해지면 (2)를 다시 검토한다.

#### 열

| 열 | 형식 | 뜻 |
| --- | --- | --- |
| `state` | text NULL(확장 단계), 아래 9개 값 | NULL은 이 계약 전에 만든 행이다. 보내지 않는다 |
| `attempt_count` | int NOT NULL DEFAULT 0 | 시작한 시도 수이자 현재 시도 번호. 시작할 때 1 올리고, 결과를 쓸 때 비교한다 |
| `max_attempts` | int NOT NULL **DEFAULT 1**, 지금은 1만 허용 | 이 건의 최대 시도 수. 1이 "자동 재시도 꺼짐"이다 |
| `next_attempt_at` | timestamptz NULL | 이 시각부터 시작할 수 있다. `waiting`·`retry_wait`에 필수 |
| `last_attempt_at` | timestamptz NULL | 마지막 시도를 기록한 시각. 실제 HTTP 시작 시각이 아니다 |
| `attempt_deadline_at` | timestamptz NULL | 이 시각까지 결과가 없으면 불명으로 본다. `sending`에 필수 |
| `give_up_at` | timestamptz NULL | 서버가 새 시도를 멈추는 전체 기한. 상태가 있는 행에 필수. 원 사건의 `occurred_at`에서 계산해, 밀렸다가 나온 옛 사건은 보내지 않는다 |
| `provider_status` | smallint NULL, 100~599 | 마지막으로 받은 HTTP 상태 코드. 응답 본문·endpoint는 저장하지 않는다 |
| `failure_code`(기존) | text | 끝난 이유의 고정 코드. 공급자가 준 문장을 넣지 않는다 |
| `delivered_at`(기존) | timestamptz | **푸시 서비스가 접수한 시각이다. 기기에 보였거나 사용자가 읽었다는 뜻이 아니다** |

| 상태 | 뜻 | 다음 |
| --- | --- | --- |
| `waiting` | 대기. 한 번도 시작하지 않음 | `sending`, `blocked`, `cancelled` |
| `sending` | 시도 중. 발송 전에 기록함 | 아래 모든 결과 |
| `accepted` | 공급자 접수(201) | 끝 |
| `retry_wait` | **지금은 `max_attempts = 1` 때문에 만들 수 없는 상태.** 접수되지 않은 것이 확실하고 재시도 예정(429, 공급자 문서가 접수 안 됨을 밝힌 5xx) | `sending`, `blocked`, `cancelled` |
| `subscription_gone` | 구독 무효(404·명시된 410) | 끝 |
| `blocked` | 키·권한 문제로 중지. `provider_auth_rejected`(401·403), `vapid_key_unavailable`(worker에 그 개인키 없음), `decrypt_unavailable` | 끝. 고친 뒤에도 지난 알림을 다시 보내지 않음 |
| `failed` | 거절됐고 더 시도하지 않음. `request_rejected`(400·413 등), `attempts_exhausted`(`retry_wait`로 갈 수 있는 거절이 상한·기한에 닿음) | 끝 |
| `cancelled` | 남은 발송을 하지 않음. `subscription_closed`, `recipient_ineligible`, `link_inactive`, `restored`, `expired` | 끝 |
| `unknown` | 결과 불명으로 종료. `attempt_timeout`(시간 초과·응답 유실), `provider_unconfirmed`(5xx), `restored` | 끝. 같은 시도 번호의 늦은 응답만 반영 |

`failed`를 따로 둔 이유: 거절이 확실한 건을 `unknown`이나 `blocked`에 넣으면 조사할 대상이 섞인다. **접수 전에 거절된 것이 분명한 결과만 거절로 본다**(풀스택 R201). 429는 거절이다. 5xx와 시간 초과는 중간 서버가 접수 뒤에 냈을 수 있어 `unknown`이다. 공급자 문서가 접수되지 않았다고 밝힌 5xx만 예외로 거절에 넣는다. INFRA §9-1은 5xx를 한도 안 재시도 대상으로 적고 있어 이 계약이 더 좁다(§21.8).

DB 제약은 다음과 같다. 행이 하나이고 상태가 하나라서 한 건에 진행 중 시도가 둘일 수 없다.

```sql
CHECK (state IN ('waiting','sending','accepted','retry_wait','subscription_gone','blocked','failed','cancelled','unknown')),
CHECK (state IS NULL OR channel = 'web_push'),
CHECK (max_attempts = 1),                        -- 자동 재시도를 여는 migration에서 넓힌다
CHECK (attempt_count BETWEEN 0 AND max_attempts),
CHECK (state IS NULL OR give_up_at IS NOT NULL),
CHECK (state IS DISTINCT FROM 'waiting' OR (attempt_count = 0 AND next_attempt_at IS NOT NULL)),
CHECK (state IS DISTINCT FROM 'sending' OR (attempt_count >= 1 AND last_attempt_at IS NOT NULL
  AND attempt_deadline_at IS NOT NULL AND attempt_deadline_at > last_attempt_at)),
CHECK (state IS DISTINCT FROM 'retry_wait' OR (attempt_count >= 1 AND attempt_count < max_attempts
  AND next_attempt_at IS NOT NULL AND next_attempt_at < give_up_at)),
CHECK (state IS NULL OR state NOT IN ('accepted','subscription_gone','failed','unknown') OR attempt_count >= 1),
CHECK (state IS NULL OR (state = 'accepted') = (delivered_at IS NOT NULL))
```

CHECK는 결과가 NULL이면 통과시키므로 비교에 쓰는 열은 `IS NOT NULL`을 따로 적었다. `blocked`와 `cancelled`는 시작 전에도 될 수 있어 시도 0을 허용한다.

`max_attempts = 1`과 `attempt_count < max_attempts`를 함께 만족할 수 없어 지금은 `retry_wait` 행을 만들 수 없다. 그래도 상태와 CHECK를 남긴 것은 재시도를 열 때 상태 목록, 인덱스, 복원 SQL을 다시 바꾸지 않기 위해서다.

정리와 선점에는 `(next_attempt_at,id) WHERE state IN ('waiting','retry_wait')`와 `(attempt_deadline_at,id) WHERE state='sending'` 부분 인덱스를 후보로 둔다. 실행계획은 재지 않았다.

#### 순서와 동시성

세 transaction은 모두 짧고, **KMS와 푸시 HTTP 호출은 transaction 밖에서 한다**(DB-TX-02와 같은 원칙).

1. **시작** `so_push_attempt_start(발송 ID, 예상 시도 번호, 가진 VAPID 공개키 목록, 시도 제한 시간)`: 아래를 모두 확인하고 같은 transaction에서 `sending`, `attempt_count+1`, 시도 기한을 기록한다. 커밋한 뒤 암호문과 키 참조, 시도 번호를 받아 푼다.
   - `waiting`·`retry_wait`이고 예상 시도 번호가 맞으며, 시작 시각이 됐고 전체 기한 전이다.
   - 구독이 유효하고 `send_blocked_at`이 없으며, 그 `vapid_public_key`가 목록에 있다.
   - 받는 사람이 지금도 그 판매자의 대표이고 탈퇴·정지·종료 상태가 아니다.
   - 연결이 필요한 종류의 알림이면 `trade_link_id`가 있고, 받는 판매자가 그 연결의 한쪽이며, 연결이 `활성`이다. 아니면 `cancelled`(`link_inactive`)다(아래 "알림과 거래 연결").
2. **발송**: worker는 자기 시도 기한이 이미 지났으면 보내지 않는다. HTTP 제한 시간은 시도 기한보다 짧게 두고, HTTP 클라이언트의 자동 재시도는 끈다.
3. **결과** `so_push_attempt_finish(발송 ID, 시도 번호, 결과, 상태 코드, 다음 시각)`: `attempt_count = 시도 번호 AND state IN ('sending','unknown')`일 때만 반영한다. 404·명시된 410이면 이 조건과 무관하게 구독을 끝낸다. 401·403이면 이 조건과 무관하게 유효한 구독에 `send_blocked_at`을 적는다. `unknown`에서는 접수, 구독 무효, 중지, 거절로만 바뀌고 `retry_wait`로는 가지 않는다.
4. **기한 정리** `so_push_attempt_expire(개수)`: DB 시각으로 `attempt_deadline_at`이 지난 `sending`을 `unknown`(`attempt_timeout`)으로, `give_up_at`이 지난 대기 발송을 `cancelled`(`expired`)로 바꾼다.

잠금 순서는 **대표 user(`FOR SHARE`) → 거래 연결(필요할 때) → 구독 → 발송 행(ID 순)**이다. 계정 종료가 user를 `FOR NO KEY UPDATE`로 잡고(§13.5·§35) 이 잠금은 `FOR SHARE`와 부딪치므로 둘은 한 줄로 선다. **`FOR SHARE`를 빠뜨리면 외래 키 검사만으로는 종료를 기다리지 않는다.** 등록·해제·무효 처리도 같은 순서를 쓴다.

남는 틈은 있다. 시작 transaction을 커밋한 뒤 HTTP가 나가기 전에 해제나 권한 회수가 끝나면 그 한 건은 나갈 수 있다. DB로 없앨 수 없으므로 시도 제한 시간으로 짧게 만들 뿐이다.

#### 알림과 거래 연결

`notifications`에 NULL 허용 `trade_link_id uuid`를 더한다(풀스택 R201). 알림을 만들 때 원 사건의 연결 ID를 넣고 바꾸지 않는다. 재연결로 생긴 새 연결의 ID로 바꿔 넣지 않는다.

- FK는 `(seller_id, trade_link_id)` → `trade_link_ends(seller_id, trade_link_id)`(§19.3의 기존 UNIQUE)로 건다. `trade_links`를 바로 가리키면 받는 판매자가 그 연결의 당사자인지 DB가 막지 못한다. 연결 끝 행을 지우려면 그 알림을 먼저 지워야 한다.
- NULL은 연결이 필요 없는 종류에만 발송을 허용한다. 연결이 필요한 종류인데 NULL이면 보내지 않는다.
- **초대의 거절·잠김·만료 알림**은 연결이 생기기 전이라 `trade_link_id`가 NULL이다. 급한 일이 아니어서 휴대폰 알림을 보내지 않으므로(BR-024) 앱 안 알림만 만들고 웹 푸시 발송 행을 만들지 않는다. 초대 ID를 담는 열은 두지 않는다.
- 활성 여부는 시작 함수가 연결 행을 잠근 뒤 확인한다. 회수된 연결은 다시 활성이 되지 않으므로(§19.3) 늦은 알림이 새 연결로 나가지 않는다.
- migration은 거래 연결 migration과 함께 한다. 연결이 필요한 종류의 목록도 거기서 확정한다. 그 전에는 연결 거래 알림을 웹 푸시로 보내지 않는다.

#### 재시도 상한: 표현할 수 있는 것과 켜도 되는 것

| 한도 | DB가 막는 것 | 검증 전 가정(풀스택 동의) |
| --- | --- | --- |
| 최대 횟수 | `attempt_count <= max_attempts`, 지금은 `max_attempts = 1` | 지금은 1회. 3회(최초 포함)는 재시도를 열 때의 가정으로만 둔다 |
| 전체 기한 | 기한 뒤 시작을 함수가 거부. `retry_wait`의 다음 시각은 기한 전 | 원 사건 뒤 30분 |
| 다음 시각 | 그 전의 시작을 함수가 거부. 429의 `Retry-After`가 기한을 넘으면 `failed` | 30초, 2분 |
| 시도 기한 | `sending`에 필수 | HTTP 10초, 시도 기한 60초 |

기한이 적절히 긴지는 DB가 알 수 없고 worker가 계산한다. `give_up_at`은 우리 서버가 시도를 멈추는 때이고, TTL은 푸시 서비스가 오프라인 기기를 위해 보관하는 시간이다. 서로 다른 값이다. TTL은 **5분과 원 사건의 남은 시간 중 작은 값**을 제안하며, 남은 시간이 없으면 보내지 않는다.

**자동 재시도는 지금 모두 꺼져 있다.** 최초 1회만 보낸다. 분명한 거절과 결과 불명은 켜는 조건이 다르다.

- 분명한 거절(429, 공급자 문서가 접수 안 됨을 밝힌 5xx): CHECK를 넓히는 새 migration으로 `max_attempts`를 올리면 켜진다. 조건은 숫자 검증(풀스택·DevOps), 상한·중복·재시작 시험, 개발 총괄 승인이다. 그 전에는 1회로 끝나 `failed`가 된다.
- 결과 불명(시간 초과, 그 밖의 5xx): `max_attempts`를 올려도 켜지지 않는다. `unknown`은 끝 상태이고 `so_push_attempt_start`가 받지 않는다. 켜려면 위 조건에 더해 Topic·기기 tag로 같은 알림이 한 번만 보이는지 실제 PC·휴대폰에서 확인하고, 중복 가능성을 기획이 받아들이고, 함수를 바꾸는 새 migration을 거쳐야 한다.

### 21.8 소비 경계

**권한 변경안.** 역할의 원본은 [schema-security.json](../../packages/db/schema-security.json)이다. 지금은 `sellerorder_app`이 암호문 열까지 INSERT·UPDATE할 수 있어 INFRA §4와 어긋나고, `sellerorder_delivery`는 구독을 넣을 수도 발송 표를 볼 수도 없다.

| 대상 | `sellerorder_app` | `sellerorder_delivery`(worker 전용) |
| --- | --- | --- |
| `desktop_push_subscriptions` 지금 | INSERT·UPDATE 전체, 암호문을 뺀 열 SELECT | SELECT 전체, 암호문 셋·`provider_invalidated_at`·`updated_at` UPDATE |
| 〃 바꾼 뒤 | INSERT·UPDATE 회수. 암호 다섯 열과 `value_digest`를 뺀 열만 SELECT | SELECT 전체, 등록 열 INSERT, 암호 다섯 열·`updated_at` UPDATE(재암호화용). `provider_invalidated_at` 직접 UPDATE 회수. `send_blocked_at`은 시도 함수가 적고 owner만 지움 |
| `notification_deliveries` 지금 | SELECT·INSERT·UPDATE | 없음. RLS 정책도 없음 |
| 〃 바꾼 뒤 | SELECT, `waiting` 행을 만드는 열만 INSERT. UPDATE 회수 | SELECT와 RLS 정책. 상태 변경은 함수로만 |
| 해제 함수 `so_push_subscription_revoke`(알림 끄기와 로그아웃을 이유로 구분) | EXECUTE | 없음 |
| 시도 함수 `so_push_attempt_*`, 구독 종료 함수 `so_push_subscription_end` | 없음 | EXECUTE |
| 판매자를 넘는 선점 `so_push_delivery_due(개수)` | 없음 | EXECUTE. 판매자 ID와 발송 ID만 돌려줌. 멈춘 구독(`send_blocked_at`)의 건은 뺌 |

함수는 모두 owner 소유의 `SECURITY DEFINER`, 고정 `search_path`, PUBLIC EXECUTE 회수로 만든다. 선점과 기한 정리 말고는 `so_seller_id()`와 대상의 판매자가 같은지 확인하고, 해제는 `so_user_id()`까지 확인한다. 지금의 `inTenant`는 `app.user_id`를 설정하지 않으므로([transaction.ts](../../packages/server/src/transaction.ts)) 호출하는 쪽이 넣어야 한다. web의 DB 로그인은 `sellerorder_delivery`의 직접·간접 멤버가 아니어야 하고, 상속이나 `SET ROLE`로 그 권한을 얻는 길도 없어야 한다. 그렇지 않으면 이 권한 구분은 효력이 없다. INFRA §4 반영은 T277-130, 실제 로그인 시험은 T277-121이 맡는다.

**풀스택(T277-124)**

- 읽기 값 `active`·`needs_resubscribe`·`disabled`·`not_registered`는 §21.4의 표로 계산한다. 새 열은 필요 없다. 브라우저 구독을 새로 만들어야 하는지도 종료 이유와 공개키로 알 수 있다. 응답 모양은 API가 정한다.
- 등록 API는 `vapidPublicKey`를 필수로 받는다(§21.3). OpenAPI와 생성 타입은 풀스택이 바꾼다.
- 알림×구독마다 발송 행은 하나다. 기존 UNIQUE에는 `client_event_id`가 들어 있어 매번 새 UUID를 넣으면 중복을 막지 못한다. 웹 푸시에서는 **`client_event_id = notification_id`로 고정**한다. 풀스택이 동의했고(R201) 3단계에서 CHECK로 강제한다(§21.9). 다시 알릴 일이 생기면 새 사건과 새 알림 ID를 만든다.
- 발송 행은 그 알림보다 먼저 동의한 유효 구독에만 만든다. 나중에 등록한 기기에 지난 알림을 보내지 않는다.
- 같은 알림이 기기에 두 번 보이는 것을 막는 일은 **DB 밖의 책임**이다. Topic 헤더(알림 UUID 16바이트를 base64url로 쓰면 22자로 32자 안), 기기 알림의 tag, 열린 화면의 SSE와 겹침 처리가 맡는다. Topic은 이미 기기로 나간 메시지를 막지 못한다. DB의 유일성은 같은 의도를 두 번 만들지 않는 것까지만 보장한다.
- 로그아웃과 계정 전환 때는 해제 함수에 `signed_out`을 넘기고 브라우저 구독도 해지한다. 재로그인 때 다시 켜는 데 필요한 브라우저 쪽 기억은 §21.4를 따른다. 서버 쪽이 실패해도 전체 유일 제약이 새 계정의 등록을 막는다(§21.6).
- 서버와 브라우저의 실제 동작은 T277-124에서 검증한다. 지금까지는 문서만 대조했다.

**인프라·DevOps(T277-121)**

- VAPID 이름 대응표는 필요 없다. worker가 시작할 때 고정한 Secret Manager 버전마다 개인키에서 공개키를 계산해 `공개키 → 버전` 목록을 메모리에 만든다. DB의 공개키가 목록에 없으면 그 구독은 `vapid_key_unavailable`이다. 환경이 섞여도 여기서 드러난다.
- INFRA §9-1은 5xx를 한도 안 재시도 대상으로 적지만 이 계약은 `unknown`으로 본다(§21.7). T277-130에서 문구를 맞춘다. 유출 처리 방식이 R202와 달라진 것도 같다.
- worker 설정은 **새 구독용 키**와 **기존 구독 전용 키**를 구분한다. 등록은 새 구독용 키만 받고, 발송은 둘 다 쓴다. 행의 공개키에 맞는 개인키가 없으면 현재 키로 대신 서명하거나 구독 값을 지우지 않는다.
- 복원 직후, 발송·등록·outbox를 닫은 채 owner로 아래 SQL을 한 transaction에서 실행한다. 유출 이력을 따로 가려낼 필요는 없다(§21.4). 유출 의심으로 전부 끝낼 때도 첫 UPDATE를 이유만 `subscription_values_compromised`로 바꿔 쓴다. 이후 유효 구독 0건, `waiting`·`retry_wait`·`sending` 0건을 확인해야 개방할 수 있다(§9.4·§10.2의 다른 관문도 그대로).

```sql
UPDATE desktop_push_subscriptions
   SET encrypted_endpoint = NULL, encrypted_p256dh = NULL, encrypted_auth = NULL,
       encrypted_data_key = NULL, key_reference = NULL, value_digest = NULL,
       server_ended_at = clock_timestamp(), server_end_reason = 'restored', updated_at = clock_timestamp()
 WHERE revoked_at IS NULL AND provider_invalidated_at IS NULL AND server_ended_at IS NULL;
UPDATE notification_deliveries
   SET state = CASE state WHEN 'sending' THEN 'unknown' ELSE 'cancelled' END,
       failure_code = 'restored', updated_at = clock_timestamp()
 WHERE state IN ('waiting', 'retry_wait', 'sending');
```

  복원 시점 뒤에 실제로 보낸 건도 `cancelled`가 될 수 있다. `cancelled`는 "앞으로 보내지 않음"이지 "보낸 적 없음"의 증거가 아니다. 다시 실행되는 옛 outbox는 유효 구독이 없어 발송 행을 만들지 못하고, 재구독 뒤에도 동의 시각과 전체 기한 때문에 보내지 않는다.

- 지표는 아래 열에서 뽑는다. 판매자를 넘는 집계는 RLS에 막히므로 집계 전용 함수나 운영 역할이 필요하다. 어느 쪽인지는 DevOps가 정한다. endpoint·암호문·`endpoint_hash`·`value_digest`는 지표에 넣지 않는다.

| 볼 것 | 열 |
| --- | --- |
| 대기 건수와 가장 오래된 대기 | `state IN ('waiting','retry_wait')`, `created_at` |
| 접수·실패·무효·불명 건수 | `state`, `failure_code`, `provider_status` |
| 멈춘 시도 | `state='sending'`이고 `attempt_deadline_at`이 지남 |
| 키별 유효 구독·회전 진행 | `vapid_public_key`, `key_reference`, 세 종료 시각 |
| 재구독이 필요한 이유 | `server_end_reason` |
| 키별로 멈춘 구독 수 | 유효하고 `send_blocked_at`이 있는 행을 `vapid_public_key`로 묶음 |

### 21.9 후속 이관 조건

기존 행이 있는지는 **확인하지 않았다.** `packages/db` 밖의 코드에서 두 표를 쓰는 곳은 찾지 못했지만(`apps`·`packages`·`scripts` 검색, 2026-12-24), 로컬·개발·운영 DB의 행 수는 조회하지 않았다. 이관 전에 환경마다 센다.

| 순서 | 할 일 | 넘어가는 조건 |
| --- | --- | --- |
| 0. 조사 | 두 표의 행 수, 유효 구독 수, `channel` 값별 수, 형식이 다른 `endpoint_hash` 수, 유효한 같은 `endpoint_hash`가 둘 이상인 묶음 수를 환경마다 기록 | 결과를 PR에 남김. 유효 중복이 있으면 부분 UNIQUE를 만들 수 없으므로 멈추고 처리를 정함 |
| 1. 확장 | NULL 허용 새 열, `state`가 NULL이어도 통과하는 CHECK, 부분 UNIQUE와 옛 UNIQUE 제거, `mobile` 허용, 함수와 새 권한 추가. 기존 구독 CHECK는 `server_ended_at`을 종료로 인정하도록 바꾸고, 새 키 열의 필수는 아직 걸지 않음 | 옛 쓰기가 그대로 되고 보안 스냅샷이 의도와 같음 |
| 2. 소비자 전환 | worker가 등록·발송·정리를 새 함수로 하고, web은 해제 함수만 부름. 운영 발송은 닫아 둠 | 새 행에 NULL 키·NULL 상태가 0 |
| 3. 제약 강화 | 키를 모르는 유효 구독을 `vapid_key_unknown`으로 끝냄. §21.2의 최종 CHECK, `endpoint_hash` 형식, 웹 푸시 발송 행의 모양을 검증하고 옛 권한을 회수 | 위반 0건. 직접 쓰기 회수는 다음이 **모두** 준비된 판에서만 한다: web→worker 등록 경로, worker의 저장 직전 인가·동의 재확인, 분리된 DB 로그인, 해제용 사용자 문맥(`app.user_id`) |
| 4. 개방 | API의 mobile 공개, 운영 발송, 재시도는 각각 따로 승인 | INFRA §11과 T277-121 실증 |

- **발송 행의 모양(3단계):** `channel='web_push'`, `subscription_id` 있음, `runner_device_id` 없음, `client_event_id=notification_id`, `state` 있음. 아래 CHECK로 강제한다. SSE는 화면 동기화라 발송 행을 만들지 않고, 실행기 Mac 알림은 DEC-017로 없어졌다. 그래서 `web_pc`·`runner_pc`를 새로 쓰지 않는다. 그런 기존 행이 있으면 값을 바꿔 맞추지 않고 이관을 멈춘 뒤 정한다.

```sql
CHECK (channel <> 'web_push' OR (client_event_id = notification_id
  AND subscription_id IS NOT NULL AND runner_device_id IS NULL AND state IS NOT NULL))
```

- **기존 발송 행:** `delivered_at`이 없다고 `waiting`으로 채우지 않는다. 밀린 옛 알림이 한꺼번에 나갈 수 있다. `state`가 NULL인 행은 보내지 않으며, 3단계 전에 건수를 보고 처리를 정한다.
- **mobile과의 순서:** 1단계에서 DB가 함께 받아들이고 API는 계속 `pc`만 받는다. 따로 이관하면 키 판 없는 휴대폰 구독이 먼저 생길 수 있다.
- **보관 삭제:** 새 표와 새 FK가 없어 삭제 함수의 순서(outbox → `notification_deliveries` → `notifications`, [g09 SQL](../../packages/db/migrations/20261214021000_g09_core.sql) 971행)는 그대로다. 발송 행이 구독을 `fk_210`(RESTRICT)으로 참조하므로 구독 행은 그 발송 행이 모두 지워진 뒤에만 지울 수 있다. 발송 행은 알림과 같은 30일이다.
- **계정 종료:** 지금 `so_auth_closure_accept`는 세션·기기·임대를 회수하지만 푸시 구독은 건드리지 않는다([auth SQL](../../packages/db/migrations/20261214063000_auth_lifecycle.sql) 451~460행). 같은 함수가 구독을 `account_closed`로 끝내고 대기 발송을 취소하도록 새 migration에서 바꾼다. 구독 INSERT에는 기존 `so_account_admission_guard`를 건다.
- **RLS·보안 스냅샷:** 두 표의 FORCE RLS는 유지한다. `notification_deliveries`의 `tenant_scope`에 `sellerorder_delivery`를 더하고 `schema-security.json`과 Kysely 타입을 다시 만든다.

**필요한 시험(격리 PostgreSQL 17).** 2·3·7·8의 제약과 SQL은 일부 돌려 봤고(PR #149 본문), 후속 migration에서 함수·권한·경합까지 모두 다시 시험한다.

1. 빈 DB 구축, 직전 판 upgrade, 기존 구독·발송 행이 있는 upgrade.
2. 여섯 값 중 하나만 빠짐, 끝난 구독에 값 남김, 유효 구독의 공개키 NULL, 잘못된 공개키 형식 거부.
3. 해제한 endpoint의 재등록 성공, 유효한 같은 endpoint의 동시 등록은 다른 판매자끼리도 하나만 성공. 남의 행과의 충돌 답에 다른 계정 정보 없음.
4. web 로그인의 역할 전환·암호 열 읽기와 쓰기·worker 함수 실행 거부, 자기 구독 해제 허용(실제 로그인 시험은 T277-121). delivery의 종료 열 직접 변경 거부, 다른 판매자의 구독·발송 접근 거부.
5. 두 연결의 동시 시작 하나만 성공. 시작과 해제·계정 종료의 경합.
6. 옛 시도 번호의 201·403은 0행, 404는 구독만 종료, `unknown` 뒤 같은 번호의 201 반영.
7. 상한 초과 시도, 기한 뒤 시작, `unknown`에서 시작 거부.
8. 복원 SQL 뒤 유효 구독과 보낼 발송이 0건.
9. 재암호화와 해제의 경합에서 끝난 구독에 값이 되살아나지 않음.
10. 보관 삭제 함수가 새 열이 있는 발송 행을 그대로 지움.
11. 401·403 뒤 그 구독만 멈추고 다른 구독은 계속 보냄. 재시작 뒤에도 유지됨. 다른 값의 재등록으로 풀리고 같은 값으로는 풀리지 않음.
12. 서버가 끝낸 구독을 사용자가 끄면 `disabled`. 복원 뒤의 물음을 거절하거나 닫으면 다시 묻지 않음. 로그아웃은 `signed_out`이고 `revoked_at`이 비어 있음. 행이 없거나 사용자가 끈 endpoint는 자동 등록하지 않음.
13. 연결이 필요한 알림의 `trade_link_id` NULL, 당사자 아님, 회수된 연결에서 발송 거부.
14. 5xx와 시간 초과는 `unknown`이고 다시 시작되지 않음.
15. 유출 의심 뒤 옛 VAPID 공개키로 만든 구독의 등록 거부. 유출 전 백업을 복원해도 같음.

**되돌리기.** 1단계 뒤 새 행이 없으면 새 함수·열을 지우고 옛 권한과 UNIQUE를 되돌릴 수 있다. 같은 endpoint의 행이 둘 이상 생겼거나 mobile 구독이 있으면 옛 제약을 다시 걸 수 없으므로 새 migration으로 고친다. 앱을 되돌릴 때는 **발송을 먼저 닫는다.** 옛 코드는 시도를 기록하지 않는다. 지운 암호 값은 되돌릴 수 없고 재구독으로만 복구한다.

### 21.10 남은 미정

| 미정 | 정할 곳 |
| --- | --- |
| 거래 연결이 필요한 알림 종류의 목록(거래 연결 migration에서 확정) | 데이터베이스 설계·풀스택 |
| 재시도 숫자와 TTL의 검증, 지표 집계 권한 | 풀스택·DevOps |
| 푸시 전용 KMS 키 생성·IAM·비용·적용 | 오너 승인. INFRA §10 갱신은 T277-130(인프라) |
| 로그아웃 없이 세션이 만료되거나 다른 기기에서 세션을 회수했을 때, 그 브라우저에 남은 구독으로 계속 보낼지. 뒤 사용자가 그 브라우저를 쓰면 앞 사용자의 알림이 보일 수 있다 | 서비스 기획 총괄 |
| 오래 쓰지 않은 구독의 정리 기준 | 서비스 기획 총괄 |

뒤 작업에 넘기는 것이다.

| 작업 | 할 일 |
| --- | --- |
| T277-131 | worker 역할의 권한 표(등록 때 `users`·`sellers`·`seller_sessions`·`command_receipts`를 어느 역할이 읽고 쓰는지), 재암호화 대상을 찾는 조회의 실행 역할 |
| T277-124 | 429의 구독 단위 대기, 201이 아닌 2xx·3xx·연결 실패의 분류, 키 전체를 멈추는 "여럿"의 숫자, 멈춘 구독의 화면 표시, 재로그인과 만료 때 쓸 브라우저 쪽 기억 |
| API 계약(풀스택, 번호는 개발 총괄이 만듦) | `vapidPublicKey` 필수, 구독 상태 읽기, 해제 이유 구분 |
| T277-130 | INFRA §9-1의 5xx 문구, 유출 처리 방식(R202와 다름), KMS 비용(§10), web·worker DB 로그인 분리(§4) |

## 22. 홈 할 일의 상품·판매 옵션 대상과 판매 중 고정 (T277-125)

### 22.1 입력과 결정

기획 원문은 [SERVICE_SPEC](../SERVICE_SPEC.md) SCR-01의 "홈 기본 목록의 묶음과 '나머지 N개'"이고, 응답 모양은 [API](API.md)의 `HomeTask`·`HomeTaskRow`다. 기준 main은 `3481d91`이다. §18의 저장 구조를 그대로 넓히며 새 표·함수·인덱스·권한은 없다. migration은 `20261224010000_home_snapshot_targets.sql`이고, `dispatch_ready`는 `20261228040000_home_dispatch_ready.sql`이 더했다(T277-301).

| 갈림길 | 고른 안 | 고르지 않은 안과 이유 |
| --- | --- | --- |
| 예외 행이 없는 할 일의 근거 | `derived_on_read=true`인 새 두 종류만 근거 배열을 비울 수 있다 | 예외 행을 만드는 안: 발주 준비 안 됨은 담당중·미루기가 없고 원인이 없어지면 사라진다. 저장하면 지우는 일이 따로 생긴다 |
| 판매 중 | 상품 행에 `on_sale`을 고정한다 | 읽을 때 다시 계산하는 안: 페이지를 넘기는 사이 N이 바뀐다 |
| 판매 중 판정식의 자리 | 이 문서의 SQL을 서버가 쓴다 | DB 함수로 두는 안: 판매처 상태값을 하나 확인할 때마다 migration이 필요하다 |
| 연결 안 된 판매의 이름 | 할 일 행에 원문을 고정한다. 값은 DB가 채운다 | SCR-05 snapshot에서 읽는 안: 재확인만 남은 줄이 그 목록에 없고, 두 snapshot의 수명이 따로다 |
| 보관 여부 | 상품 행에 `archived`를 고정한다. 값은 DB가 `products.retired_at`에서 채운다 | `on_sale=false`로 대신하는 안: 판매중지와 구분되지 않는다. 서버가 넣는 안: 옛 서버가 만든 행이 비고, 틀린 값을 막는 검사가 따로 필요하다 |
| 발주 준비가 됐는지(T277-301) | 상품 행에 `dispatch_ready`를 고정한다 | 읽을 때 다시 계산하는 안: 판매 중과 같은 까닭으로 버렸다. 쪽을 넘기는 사이 시각이나 SKU를 고치면 N이 바뀐다. 할 일로 가르는 안: 주문이 기다리지 않는 상품은 어느 할 일에도 없을 수 있어(§27.14의 S) 고정된 할 일만으로는 가를 수 없다. `on_sale=false`로 대신하는 안: 준비 M/N의 N과 달라지고 판매 중이 아닌 것과 구분되지 않는다 |
| 나머지 N개 | 저장하지 않고 고정된 행으로 센다 | 저장하는 안: 같은 snapshot에서 항상 같은 값이 나와 저장할 이유가 없다 |

### 22.2 새 열

| 표.열 | 뜻 | 채우는 쪽 |
| --- | --- | --- |
| `read_snapshot_products.on_sale boolean NULL` | 판매 중 여부. **NULL은 모름**이다(옛 서버가 만든 행, 매출용 `sales` snapshot) | 서버. 홈 snapshot은 넣은 모든 상품에 true나 false를 넣는다. 보관한 상품은 false다. true면 23514로 거부한다 |
| `read_snapshot_products.dispatch_ready boolean NULL`(T277-301) | 발주 준비가 됐는지. §22.6의 M에 드는 상품이면 true, 판매 중인데 빠진 칸이 있으면 false다. **NULL은 모름**이고 거짓과 섞지 않는다: 이 열을 모르는 서버가 만든 행, 구하지 않은 snapshot | 서버. `on_sale`이 true인 상품에만 넣고 나머지(판매 중 아님, 판매 중 모름, 매출용 `sales` snapshot)는 비운다. 판매 중이 아닌 행에 넣으면 23514다(`read_snapshot_products_ready_on_sale`). 값이 맞는지는 DB가 검사하지 않는다 |
| `read_snapshot_products.archived boolean NULL` | 보관한 상품인지. 화면이 줄에 "보관한 상품"을 표시할 때 쓴다. **NULL은 모름**이고 이 판 전에 만든 행뿐이다 | DB. 서버가 넣지 않으며 넣어도 DB 값으로 바뀐다 |
| `read_snapshot_tasks.derived_on_read boolean NOT NULL DEFAULT false` | 예외·판매 줄 없이 읽기에서 판정한 할 일 | 서버. 근거 배열이 모두 비었을 때만 true, 하나라도 있으면 false |
| `read_snapshot_tasks.listing_source_id`, `listing_external_product_id`, `listing_product_name` | `mapping_group`의 판매처, 판매처 상품 ID, 상품명 원문 | DB. 서버가 넣지 않는다 |
| `read_snapshot_tasks.supplier_id uuid NULL` | 품목명 할 일(`supplier_item_name_missing`)의 공급처. 다른 할 일에는 넣을 수 없다. **NULL은 모름**이다(옛 snapshot, 두 공급처를 한 줄에 합친 옛 서버의 행) | 서버. 비우면 DB가 근거 예외의 공급처가 하나일 때 채운다(§22.4) |
| `read_snapshot_tasks.option_name` | `mapping_group`은 판매처 옵션 원문, `sale_option`은 우리 옵션 이름 | DB. 서버가 넣지 않는다 |

- `mapping_group`에 판매 줄이 여럿이면 `listing_ids` 가운데 UUID가 가장 작은 줄을 대표로 쓴다. 넣는 순서가 달라도 이름이 같다.
- 두 판매처에서 상품명과 옵션이 같아도 `listing_source_id`가 달라 구분된다. 판매처의 표시 이름은 `HomeTaskRow`에 없어 고정하지 않았다.
- 상품 대상과 연결된 할 일의 상품 이름은 이미 고정된 `read_snapshot_products.product_name`이다.
- 화면·정렬·검색에 쓰는 이름은 모두 이 고정값에서 읽는다. 현재 `sales_listings`나 `sale_options`를 다시 읽지 않는다.
- `mapping_group`의 이름 세 칸(판매처·상품명·옵션)이 모두 NULL인 행은 이 판 전에 만든 것이다. 현재 `sales_listings`로 채우지 않고 새 snapshot에서 확인한다. 적용 뒤 900초가 지나면 읽을 수 있는 행에는 남지 않는다.

### 22.3 대상 종류와 거부 규칙

| 규칙 | `product` | `sale_option` |
| --- | --- | --- |
| `target_id` | 같은 판매자의 실제 상품 | 같은 판매자의 실제 판매 옵션 |
| `product_ids` | 정확히 그 상품 하나 | 정확히 그 옵션의 상품 하나 |
| 근거 | 없음(`derived_on_read=true`) | 없음, 또는 `listing_ids`·`exception_ids` |
| `listing_ids` | 비움 | `연결됨`이고 이 옵션으로 가는 활성 규칙이 있는 줄만. 여러 줄이어도 한 건 |
| 공통 | `category='발주·상품'`, `job_ids`는 비움. 읽기에서 판정한 것은 `urgent=false`, `due_at` NULL이고 보관한 상품에는 만들 수 없음 | 왼쪽과 같음 |

`batch`는 예외가 없는 보낼 발주를 `derived_on_read=true`로 담을 수 있다(§24.6). 나머지 기존 일곱 종류는 전과 같이 예외나 판매 줄이 하나 이상 있어야 하고 `derived_on_read=true`를 쓸 수 없다. `target_key`는 전과 같이 DB가 계산한다.

연결 상태가 `발견됨`·`제안있음`·`재확인필요`이거나 활성 규칙이 없는 줄은 `mapping_group`으로 연결 줄마다 한 건이다. 연결됨이고 활성 규칙이 있으면 `sale_option`으로 옵션마다 한 건이다.

**`mapping_group`의 `product_ids`.** 그 줄의 활성 규칙이 가리키는 옵션의 상품만 넣는다. 보관한 상품도 그 줄에 처리할 주문이 걸려 있으면 넣는다. 비우면 연결 안 된 판매로 보이기 때문이다. 활성 규칙이 없으면 비우고 `relation='unlinked_sale'`로 저장한다. 그 줄에 걸린 주문의 `sale_option_id`는 쓰지 않는다. 연결을 해제해도 지난 주문에는 옛 옵션이 남아 있어, 그 값을 쓰면 옛 상품에 할 일이 붙고 나머지 N에서 잘못 빠진다. 옛 상품이 이 snapshot에 있으면 DB는 이것을 막지 못하므로 서버가 지킨다.

**snapshot을 만드는 transaction은 상품을 고치지 않는다.** `archived`는 상품 행을 저장하는 순간의 `products.retired_at`이다. 같은 transaction이 그 뒤에 `retired_at`을 바꾸면 고정된 `archived`와 원본이 갈리고, 그 뒤에 저장하는 할 일은 바뀐 원본으로 검사된다. 다른 transaction의 변경은 같은 MVCC snapshot이라 보이지 않는다. DB가 막지 않으므로 서버가 지킨다.

**보관한 상품의 할 일.** 주문이 걸린 일은 보관해도 남고, 주문이 걸리지 않은 일은 세지 않는다(기획 확정 2026-12-24, 기획 문서는 T236-126).

| 할 일 | 보관한 상품 | 지키는 쪽 |
| --- | --- | --- |
| 주문이 걸린 할 일(보낼 발주, 양식 필수 칸 비어 있음, 매칭 필요, 송장, 취소·반품) | 센다. 그 상품을 `read_snapshot_products`에 `on_sale=false`로 넣고 할 일을 평소 대상으로 저장한다 | 서버. 상품을 넣지 않으면 할 일은 23514로 거부된다 |
| 읽기에서 판정한 할 일(발주 준비 안 됨, 재고 재확인) | 세지 않는다 | DB가 23514로 거부한다. 검사는 `archived`가 아니라 `products.retired_at`을 키로 찾는다. 같은 transaction의 같은 시점이라 값이 같고, 할 일마다 snapshot의 상품 행을 훑지 않는다 |
| 예외가 근거인 재고 할 일(안전재고 부족 등), 주문이 걸리지 않은 연결 줄 | 세지 않는다 | 서버. DB는 주문이 걸렸는지 가릴 수 없다 |

그 상품이 든 오늘 차수도 그대로 저장한다(§18.4 Q01). 옵션만 보관했고 상품이 활성이면 `sale_option` 대상으로 저장된다. DB는 할 일이 열린 상품이나 옵션의 보관을 막지 않는다. 보관하는 API와 서버 코드는 아직 없다.

**옵션 대상의 예외 근거.** `sale_option` 대상의 `exception_ids`에 다른 옵션 주문의 예외를 넣어도 DB는 막지 않는다. DB는 그 예외가 같은 판매자의 것인지만 본다. 그 옵션의 주문에 열린 예외만 넣는 것은 서버가 지킨다.

### 22.4 고유 키와 할 일 이름

`UNIQUE NULLS NOT DISTINCT(seller_id, snapshot_id, action_key, target_kind, target_key, supplier_id)`다(`read_snapshot_tasks_target_once`). 같은 옵션의 서로 다른 할 일은 `action_key`가 달라 함께 들어가고, 같은 할 일을 두 번 넣으면 23505다. 공급처를 쓰는 할 일은 공급처 품목명뿐이고 나머지는 `supplier_id`가 NULL이라 전과 같이 옵션마다 하나다. `action_key`는 API의 `taskKind`와 같은 값을 쓴다.

| 할 일 | `action_key` | 대상 | 근거 |
| --- | --- | --- | --- |
| 발주 준비 안 됨 | `order_preparation` | `product` | 읽기에서 판정 |
| 매칭 필요(연결은 정해짐) | `mapping_missing_fields` | `sale_option` | `listing_ids`, 판매 줄이 없는 직접 주문은 `exception_ids`. 둘 다 있으면 모두 |
| 양식 필수 칸 비어 있음 중 공급처 품목명 | `supplier_item_name_missing` | `sale_option`, 공급처마다 | `exception_ids`. 한 공급처의 예외만 |
| 공급 상품 연결 해제 | `supply_connection_removed` | `sale_option` | `exception_ids`(`supply_unlinked`, §19.28.1) |
| 거래처 상품 재확인 | 아직 없음(API `taskKind`에 값이 필요함) | `sale_option` | `exception_ids`(`supply_reconfirm`, §19.28.1) |
| 거래처 품절 | `inventory_out_of_stock` | `sale_option` | `exception_ids`(`supply_out_of_stock`, §19.28.1). 내 품절이 함께면 두 예외를 한 줄에 담는다 |
| 재고 품절 / 안전재고 부족 / 재고 불일치 | `inventory_out_of_stock` / `inventory_low_stock` / `inventory_discrepancy` | `sale_option` | `exception_ids`(`stock_out`·`stock_low`·`stock_negative`, §19.28.1. migration은 T277-126) |
| 재고 재확인 | `inventory_reconfirmation` | `sale_option` | 읽기에서 판정 |
| 직접 출고 · 송장 입력 필요 | `self_ship_tracking_required` | `order_item`. 상품주문 하나가 한 건 | `exception_ids`. 예외의 종류도 `self_ship_tracking_required`, 원인은 `order_item`, 칸은 `송장`이다(API.md의 "직접 출고 · 송장 입력 필요") |

**공급처 품목명 할 일은 공급처와 판매 옵션의 짝마다 한 건이다(R321·R346).** 같은 옵션에서 두 공급처의 이름이 함께 빠지면 두 줄이다. 주문이 여럿이어도 짝이 같으면 한 줄이고 근거 예외를 모두 담는다.

- **공급처를 읽는 길:** 할 일은 `read_snapshot_tasks.supplier_id`, 그 근거는 `exceptions.supplier_id`다. 이름을 저장할 때 `so_set_supplier_item_name(target_id, supplier_id, …)`에 그대로 넣는다. 지금 상품의 공급처나 이행의 공급처를 다시 읽지 않는다.
- `exceptions.supplier_id`는 `template_required_missing`에만 있다. 서버가 넣고, 비우면 DB가 그 주문의 진행 중인 이행에서 채운다. 적은 뒤에는 바꿀 수 없다(23514). 예외의 `kind`를 `template_required_missing`으로 바꾸거나 거기서 다른 종류로 바꾸는 것도 23514다. 다른 종류로 만든 예외에는 그때의 공급처를 알 근거가 없기 때문이며, 필요하면 새 예외를 만든다. 칸 근거(`po_exclusion_template_columns`)를 넣을 때 두 공급처가 다르면 23514다.
- 같은 원인에 열린 예외가 하나라는 규칙은 `template_required_missing`에서만 공급처까지 견준다(`exception_open_template`). 같은 주문이 앞 공급처에서 빠진 채 대체 공급처에서도 빠지면 두 건이다. 다른 종류는 `exception_open_cause` 그대로다.
- 할 일에 공급처를 넣으면 근거 예외가 모두 그 공급처의 것이어야 한다(23514). 비우면 근거의 공급처가 하나일 때 DB가 채우고, 둘이 섞였으면 NULL로 둔다. 이 열을 모르는 서버가 두 공급처를 한 줄에 합쳐 넣어도 홈 저장이 실패하지 않게 한 것이다. 그 줄은 어느 공급처의 이름을 물을지 모르므로, 새 서버는 짝마다 나눠 넣는다.
- 앞 공급처의 할 일을 언제 닫는지는 서버가 정한다(T277-203).

판매 줄이 없는 직접 주문은 상품 줄의 "주문 추가"처럼 옵션을 먼저 고른 주문이다. 옵션에 SKU 등이 빠져 있으면 발주대기로 가지 못하고 매칭 필요로 남는다(BR-019 "묶음 상품의 낱개 수량"). 이때 "상품 매칭 필요" 예외가 근거이고 긴급과 기한도 그 예외에서 온다. `derived_on_read`로 넣지 않는다. 판매 줄도 옵션도 없는 매칭 필요 주문은 담을 대상이 없다. TRN-ORD-02대로 접수가 판매 줄을 만들어야 하며, 만들지 않은 주문이 있으면 서버는 `partial`로 둔다.

재고 네 종류의 **대상과 근거**는 이 구조에 담긴다. 재고 품절의 `stockCauses`는 T277-259가 고정할 자리(`stock_causes`)를 만들었다. 급함과 기한은 원인에 거래처가 있을 때만 받는다(§30.3). 원천은 아직 없고, 안전재고 부족의 `recommendedOrderQuantity`는 이 snapshot에 없다. T277-126에서 원인의 원천을 만들고 추천 수량을 고정하거나 같은 snapshot으로 같은 값을 다시 만들 근거를 정한 뒤 재고 네 종류와 나머지 N을 연다.

재고 재확인은 담당중·미루기가 없어 읽기에서 판정하고, 나머지는 예외 행을 근거로 쓴다. 다음은 여러 행을 함께 봐야 해서 이 표의 제약이 막지 않고 서버가 지킨다. 예외 쪽에서 묶음마다 하나만 열리는 것은 §19.28.1의 부분 UNIQUE가 막는다.

- **내 재고** 할 일은 한 옵션에 하나만 센다(재고 재확인 → 재고 불일치 → 재고 품절 → 안전재고 부족 순).
- **거래처 상품** 할 일도 한 옵션에 하나만 센다(연결 해제 → 재확인 → 거래처 품절 순).
- 내 재고 품절과 거래처 품절이 함께 열려 있으면 재고 품절 한 건으로 세고 까닭을 둘 다 담는다. 둘 다 풀려야 닫힌다. 그 밖의 내 재고 할 일과 거래처 상품 할 일은 따로 센다.
- 같은 옵션에 매칭 필요가 열려 있으면 공급처 품목명 건은 세지 않는다.

### 22.5 판매 중 판정

**옵션**은 판매처 한 곳이라도 팔면 판매 중이다. 일시 품절도 판매 중이다. 확인된 판매중지와 삭제만 뺀다. 상태를 모르면 판매 중이다. 판매처 줄이 하나도 없으면 직접·SNS 주문이 연결된 적이 있을 때만 판매 중이다.

**상품**은 활성 상품에 판매 중인 활성 옵션이 하나라도 있으면 판매 중이다. 판매처 줄이 모두 판매중지여도 다른 옵션이 직접·SNS 주문으로 팔리면 판매 중이다(기획 확정 2026-12-24, 기획 문서는 T236-126). 같은 옵션이 중지된 줄과 직접 주문을 함께 가지면 옵션의 기준대로 판매 중이 아니다. 나머지 N(§22.7)과 준비 M/N의 N(§22.6)은 이 상품 판정을 함께 쓴다. 나머지 N은 그 가운데 준비된 상품만 센다.

`product_id`마다 한 줄, `option_id`마다 한 줄이 나온다.

<!-- sql:on-sale -->
```sql
WITH line AS MATERIALIZED (
  -- 판매처 줄이 있는 옵션마다 한 줄. 한 곳이라도 팔면 true
  SELECT r.sale_option_id AS option_id,
         bool_or(l.missing_since IS NULL
           AND coalesce(l.sale_status_raw <> ALL (:stopped::text[]), true)) AS selling
  FROM mapping_rules r
  JOIN sales_listings l ON l.seller_id = r.seller_id AND l.id = r.listing_id AND l.retired_at IS NULL
  JOIN sales_sources s ON s.seller_id = l.seller_id AND s.id = l.sales_source_id
   AND s.retired_at IS NULL AND s.kind <> 'manual'
  WHERE r.seller_id = :seller AND r.retired_at IS NULL
  GROUP BY r.sale_option_id
), direct AS MATERIALIZED (
  -- 직접·SNS 주문이 연결된 적이 있는 옵션
  SELECT DISTINCT i.sale_option_id AS option_id
  FROM order_items i
  JOIN sales_sources s ON s.seller_id = i.seller_id AND s.id = i.sales_source_id AND s.kind = 'manual'
  WHERE i.seller_id = :seller AND i.sale_option_id IS NOT NULL
), judged AS (
  -- 활성 상품의 활성 옵션. 판매처 줄이 있으면 그 판정을, 없으면 직접 주문이 있었는지를 쓴다
  SELECT o.product_id, o.id AS option_id, coalesce(l.selling, d.option_id IS NOT NULL) AS on_sale
  FROM sale_options o
  JOIN products p ON p.seller_id = o.seller_id AND p.id = o.product_id AND p.retired_at IS NULL
  LEFT JOIN line l ON l.option_id = o.id
  LEFT JOIN direct d ON d.option_id = o.id
  WHERE o.seller_id = :seller AND o.retired_at IS NULL
), by_product AS (
  SELECT j.product_id, bool_or(j.on_sale) AS on_sale
  FROM judged j
  GROUP BY j.product_id
)
SELECT p.id AS product_id, NULL::uuid AS option_id, coalesce(b.on_sale, false) AS on_sale
FROM products p
LEFT JOIN by_product b ON b.product_id = p.id
WHERE p.seller_id = :seller
UNION ALL
SELECT j.product_id, j.option_id, j.on_sale
FROM judged j
```

`option_id`가 NULL인 줄이 상품의 판정이고 `on_sale`에 저장한다. 나머지는 활성 상품의 활성 옵션에 대한 판정이며 §22.6에서만 쓴다. 보관한 상품은 판매처 상태와 상관없이 false다. `:stopped`는 확인된 판매중지 원문값의 목록이고 **지금은 빈 배열**이다. 취소된 직접·SNS 주문만 있는 옵션도 "연결된 적이 있을 때"에 들어 판매 중이다. 보관한 옵션은 빠진다.

`line`과 `direct`의 `MATERIALIZED`는 빼지 않는다. 표의 통계가 없을 때 PostgreSQL이 묶은 결과를 옵션마다 다시 계산하는 것을 막는다(§22.10).

**판매처별 원문 상태값.** 2026-12-24에 토스쇼핑 [상품 API 문서](https://shopping-docs.toss.im/dev/api-2/product)에서 값의 이름만 확인했다. 문서에 값마다의 뜻이 없어 아래처럼 둔다.

| 판매처·필드 | 원문값 | 판정 |
| --- | --- | --- |
| 토스 옵션 `status.code` | `SELLING` | 판매 중 |
| 토스 옵션 `status.code` | `SOLD_OUT` | 판매 중(일시 품절) |
| 토스 옵션 `status.code` | `PENALTY`, `WAITING_FOR_SALE`, `REVISION_REQUIRED`, `REJECTED`, `INSPECTING` | 뜻 미확인. 상태 불명 → 판매 중 |
| 토스 상품 `status` | `NORMAL` | 판매 중 |
| 토스 상품 `status` | `STOP`, `PENDING` | 뜻 미확인. 상태 불명 → 판매 중. `STOP`은 24시간 뒤 저절로 풀리는 중지일 수도 있다 |
| 모든 판매처 | NULL이나 표에 없는 값 | 상태 불명 → 판매 중 |

- `sales_listings.sale_status_raw`를 채우는 코드는 아직 없다. 상품과 옵션 가운데 어느 필드를 넣을지는 상품 수집을 만들 때 정한다. 두 필드의 값을 한 열에 섞지 않는다.
- 판매중지로 볼 값은 판매처에서 뜻을 확인한 뒤 이 표와 서버의 `:stopped`에 함께 더한다. migration은 필요 없다.
- **삭제**는 `sales_listings.missing_since`가 있는 줄이다. 이 열을 채우는 코드는 아직 없다. 채우고 비우는 규칙은 아래와 같다.
- 판매처 줄은 `mapping_rules.listing_id`로 찾는다. 지금 스키마는 같은 연결 줄(원문 키)에 활성 규칙을 하나만 두므로, 저장행이 여럿이면 규칙이 붙은 행만 보인다. 판매 줄마다 규칙을 두는 §17이 들어오면 식을 바꾸지 않아도 모두 보인다.
- **한계:** 같은 원문 키의 저장행이 둘 이상이면 판매 중이 틀릴 수 있고 같은 연결 줄을 두 번 셀 수 있다. 규칙이 붙지 않은 행의 상태와 삭제는 식에 보이지 않기 때문이다. 지금은 `sale_status_raw`와 `missing_since`를 채우는 코드가 없어 드러나지 않는다. 상품 수집을 만들기 전에 풀어야 한다.

**`missing_since`를 채우고 비우는 규칙.**

1. 같은 연결의 전체 상품 읽기가 마지막 페이지까지 성공했을 때만, 그 수집에 없던 줄에 채운다. 일부만 읽었거나 실패한 수집으로는 채우지 않는다.
2. 그 수집을 시작한 뒤에 관측된 줄(`observed_at`)은 건드리지 않는다.
3. 늦게 끝난 옛 수집은 더 새로운 수집의 결과를 덮지 않는다. 채울 때와 비울 때 모두 같다.
4. 일부만 읽은 수집에서라도 줄이 보이면 바로 비운다. 3번은 이때도 지킨다.

수집의 앞뒤를 어떻게 저장할지는 상품 수집을 만들 때 정한다. 이 판은 열을 더하지 않는다.

**연결 상태와의 관계.** 판매처에서 삭제되면 연결 상태는 `재확인필요`가 되고 연결 규칙은 남는다(TRN-MAP-05). 판매 중 판정은 `missing_since`와 판매 상태만 보고 `mapping_state`는 보지 않는다. 줄이 다시 보이면 `missing_since`는 비지만, `재확인필요`는 판매자가 확인할 때까지 남는다(TRN-MAP-06).

### 22.6 발주 준비 네 칸

판매 중 옵션마다 빠진 칸과 뺄 옵션인지를 낸다. `:on_sale_options`는 §22.5에서 판매 중인 옵션 ID다. `:waiting_items`는 열려 있는 모든 "발주 시각이 없어 기다리는 주문"(§27.14)의 **지금 대상 주문**의 상품주문 ID다. 홈 줄의 건수와 `product_ids`를 만든 그 목록을 같은 transaction에서 그대로 넣고, 없으면 빈 배열이다. `exception_targets`의 행을 넣지 않는다.

<!-- sql:preparation -->
```sql
WITH target AS (
  SELECT o.id AS option_id, o.product_id,
         coalesce(o.supplier_override_id, p.default_supplier_id) AS supplier_id,
         coalesce(o.schedule_override_id, p.default_schedule_id) AS schedule_id
  FROM sale_options o
  JOIN products p ON p.seller_id = o.seller_id AND p.id = o.product_id
  WHERE o.seller_id = :seller AND o.id = ANY (:on_sale_options::uuid[])
), counted_elsewhere AS (
  -- 열린 매칭 필요가 가리키는 옵션. 판매 줄이 있으면 활성 규칙만 본다
  SELECT CASE WHEN i.listing_id IS NULL THEN i.sale_option_id ELSE r.sale_option_id END AS option_id
  FROM fulfillment_runs f
  JOIN order_items i ON i.seller_id = f.seller_id AND i.id = f.order_item_id
  LEFT JOIN mapping_rules r ON r.seller_id = i.seller_id AND r.listing_id = i.listing_id AND r.retired_at IS NULL
  WHERE f.seller_id = :seller AND f.state = '매칭필요' AND f.ended_at IS NULL
  UNION
  -- 지금 공급처의 품목명이 빠진 양식 필수 칸 비어 있음이 열린 옵션
  SELECT i.sale_option_id
  FROM exceptions e
  JOIN po_exclusion_template_columns c ON c.seller_id = e.seller_id AND c.exception_id = e.id
  JOIN supplier_template_versions v ON v.seller_id = c.seller_id AND v.id = c.template_version_id
  JOIN order_items i ON i.seller_id = e.seller_id AND i.id = e.cause_id
  -- 대체 공급처나 옛 공급처에서 빠진 이름은 이 옵션의 준비와 다른 일이다
  JOIN target t ON t.option_id = i.sale_option_id AND t.supplier_id = c.supplier_id
  CROSS JOIN LATERAL jsonb_array_elements(v.column_specs) x
  WHERE e.seller_id = :seller AND e.kind = 'template_required_missing' AND e.cause_domain = 'order_item'
    AND e.state NOT IN ('해결됨', '자동해소됨')
    AND (x ->> 'position')::int = c.column_position AND x ->> 'binding' = 'supplier_item_name'
), waiting AS (
  -- 지금 기다리는 주문의 공급처와 상품, 그 옵션이 "공급처와 같게"인지. 조건은 서버가 이미 골랐다
  SELECT r.supplier_id, u.product_id, coalesce(u.schedule_override_id, y.default_schedule_id) IS NULL AS follows
  FROM unnest(:waiting_items::uuid[]) AS i(id)
  JOIN order_items n ON n.seller_id = :seller AND n.id = i.id
  JOIN fulfillment_runs r ON r.seller_id = n.seller_id AND r.order_item_id = n.id AND r.ended_at IS NULL
  JOIN sale_options u ON u.seller_id = n.seller_id AND u.id = n.sale_option_id
  JOIN products y ON y.seller_id = u.seller_id AND y.id = u.product_id
)
SELECT t.option_id, t.product_id,
       NOT EXISTS (SELECT 1 FROM option_components c
                   WHERE c.seller_id = :seller AND c.sale_option_id = t.option_id) AS sku_missing,
       t.supplier_id IS NULL OR (
         SELECT count(DISTINCT k.supplier_id) FROM option_components c JOIN skus k ON k.seller_id = c.seller_id AND k.id = c.sku_id
         WHERE c.seller_id = :seller AND c.sale_option_id = t.option_id) > 1 AS supplier_missing,
       NOT EXISTS (SELECT 1 FROM product_schedules s
                   JOIN schedule_slots q ON q.seller_id = s.seller_id AND q.schedule_id = s.id
                   WHERE s.seller_id = :seller AND s.id = coalesce(t.schedule_id, d.schedule_id)
                     AND s.enabled AND q.enabled AND q.retired_at IS NULL)
       OR (d.schedule_id IS NOT NULL
           AND NOT EXISTS (SELECT 1 FROM schedule_slots q
                           WHERE q.seller_id = :seller AND q.schedule_id = d.schedule_id
                             AND q.enabled AND q.retired_at IS NULL)) AS schedule_missing,
       -- "발주 시각이 없어 기다리는 주문"에서 세는지. 시각 하나로 함께 풀리는 것만 참이다
       coalesce(CASE
         -- 공급처의 시각을 모두 끔: 그 공급처에 할 일이 열려 있으면 공급처의 옵션 모두
         WHEN d.schedule_id IS NOT NULL
              AND NOT EXISTS (SELECT 1 FROM schedule_slots z
                              WHERE z.seller_id = :seller AND z.schedule_id = d.schedule_id
                                AND z.enabled AND z.retired_at IS NULL)
           THEN EXISTS (SELECT 1 FROM exceptions w
               WHERE w.seller_id = :seller AND w.kind = 'dispatch_time_missing' AND w.cause_domain = 'supplier'
                 AND w.cause_id = t.supplier_id AND w.state NOT IN ('해결됨', '자동해소됨'))
         -- 따로 정한 시각을 씀: 그 상품에 기다리는 주문이 있을 때만. 어느 공급처의 주문인지는 묻지 않는다
         WHEN t.schedule_id IS NOT NULL THEN t.product_id IN (SELECT product_id FROM waiting)
         -- 공급처와 같게: 지금 공급처에 이 상품의 주문이나 "공급처와 같게"인 옵션의 주문이 기다릴 때
         ELSE (t.supplier_id, t.product_id) IN (SELECT supplier_id, product_id FROM waiting)
              OR t.supplier_id IN (SELECT supplier_id FROM waiting WHERE follows)
       END, false) AS schedule_counted_elsewhere,
       EXISTS (SELECT 1 FROM suppliers s
               JOIN supplier_template_versions v ON v.seller_id = s.seller_id AND v.id = s.current_template_version_id
               CROSS JOIN LATERAL jsonb_array_elements(v.column_specs) x
               WHERE s.seller_id = :seller AND s.id = t.supplier_id
                 AND x ->> 'binding' = 'supplier_item_name' AND (x ->> 'required')::boolean)
         AND NOT EXISTS (SELECT 1 FROM sale_option_supplier_items n
                         WHERE n.seller_id = :seller AND n.sale_option_id = t.option_id
                           AND n.supplier_id = t.supplier_id) AS supplier_item_name_missing,
       EXISTS (SELECT 1 FROM counted_elsewhere c WHERE c.option_id = t.option_id) AS excluded
FROM target t
LEFT JOIN supplier_dispatch_sources d ON d.seller_id = :seller AND d.supplier_id = t.supplier_id
```

- **발주 시각 칸:** `schedule_missing`은 §27.3의 식과 같다. 켜진 줄만 보고 쉬는 날은 보지 않는다. 시험이 이 SQL을 문서에서 읽어 그대로 돌리고, 두 식이 같은지도 견준다.
- **발주 준비 안 됨 한 건:** 판매 중 상품에 `excluded=false`이고 빠진 칸이 하나라도 있는 옵션이 있을 때다. 발주 시각 칸은 `schedule_missing`이면서 `schedule_counted_elsewhere`가 아닐 때만 빠진 것으로 센다(R315·R373 답). "발주 시각이 없어 기다리는 주문"(§27.14)과 한 까닭을 두 번 세지 않기 위해서다. 규칙과 경우마다의 결과는 §27.14의 표다. 시각이 빠지지 않은 옵션에서는 이 열을 읽지 않는다. 다른 칸도 빠졌으면 그대로 한 건이고, 그 할 일이 닫혔는데 시각이 여전히 없으면 다시 센다. 옵션이 여럿이어도 상품 하나가 한 건이다.
- **매칭 필요가 가리키는 옵션:** 판매 줄이 있는 주문은 그 줄의 활성 규칙이 가리키는 옵션이다. 재확인할 줄도 활성 규칙이 남아 있으면 그 옵션을 뺀다. 연결을 해제한 주문은 어느 옵션인지 모르므로 아무 옵션도 빼지 않는다(TRN-MAP-07). 주문에 남은 옛 `sale_option_id`는 보지 않는다. 판매 줄이 없는 직접 주문만 주문의 `sale_option_id`를 쓴다.
- **준비된 상품 수 M(DB-INVARIANT-10):** 판매 중 상품 가운데 네 칸이 빠진 판매 중 옵션이 하나도 없는 상품이다. 여기서는 `excluded`와 `schedule_counted_elsewhere`를 보지 않는다. 네 칸의 `missing`만 본다. 다른 할 일로 센 옵션도 준비된 것은 아니다. 상품으로 모으는 식은 아래에 있다.
- 공급처 품목명은 그 공급처의 현재 양식에서 필수 칸일 때만 본다. 양식이 없거나 필수가 아니면 빠진 것이 아니다.
- 세트의 구성 SKU 공급처가 서로 다르면 공급처가 빠진 것으로 본다. 서로 같으면 옵션의 공급처와 달라도 빠진 것이 아니다. SKU의 공급처가 NULL이면 견주지 않는다. 양식을 저장하는 함수와 같은 기준이다(§16.2).
- 대체 공급처나 옛 공급처의 품목명 할 일이 열려 있어도 옵션을 "발주 준비 안 됨"에서 빼지 않는다. 그 이름을 적어도 지금 공급처의 이름은 여전히 비어 있기 때문이다.
- 사업자명은 세지 않는다(§20.5).
- SCR-01은 공급 상품 연결 해제가 열린 옵션도 뺀다. 그 원인을 담을 표가 아직 없어 위 SQL에는 없다. §19.7 저장 migration(작업 미배정)이 `counted_elsewhere`에 한 갈래를 더한다.

**상품으로 모으기(M과 `dispatch_ready`).** 판매 중인 상품마다 한 줄이다. `dispatch_ready`가 true인 줄의 수가 M이고, 같은 값을 상품 행에 고정한다(§22.2). `:preparation` 자리에는 위의 식을 글자 그대로 넣는다. 네 칸의 뜻을 두 곳에 적지 않기 위해서다.

<!-- sql:ready-products -->
```sql
SELECT n.product_id,
       bool_and(NOT (n.sku_missing OR n.supplier_missing OR n.schedule_missing OR n.supplier_item_name_missing)) AS dispatch_ready
FROM (
:preparation
) n
GROUP BY n.product_id
```

- 옵션 **모두**가 네 칸을 갖춰야 true다. 하나라도 빠지면 false다. 판매 중이 아닌 옵션은 `:on_sale_options`에 없으므로 빠진 칸이 있어도 상관없다.
- 네 칸의 `missing`은 NULL이 되지 않으므로 이 식의 값도 true나 false다.
- `:waiting_items`는 `schedule_counted_elsewhere`에만 쓰이므로 무엇을 넣어도 값이 같다. 기다리는 주문을 구하지 않은 서버는 빈 배열을 넣는다. "발주 준비 안 됨"도 만드는 서버(T277-291)는 위의 식을 이미 돌리므로, 한 번 더 돌리지 않고 그 줄을 같은 규칙으로 모아도 된다.
- `:on_sale_options`는 같은 transaction에서 §22.5가 판매 중이라고 낸 옵션이다. 판매 중인 상품에는 판매 중인 옵션이 하나 이상 있으므로 줄이 빠지지 않는다. 줄이 없는 상품이 있으면 false로 채우지 않고 NULL로 둔다.

### 22.7 나머지 N개

**판매 중이고 발주 준비가 된 상품 가운데 할 일이 하나도 없는 상품의 수다**(R437 답, T277-301). 준비됨은 §22.6의 M과 같다. 준비되지 않은 상품은 "발주 준비 안 됨"으로 세지 않을 때도 뺀다. 주문이 와도 나가지 않는 상품을 정상이라고 말하지 않기 위해서다. 할 일이 0건일 때 보이는 정상 상품 수도 이 값이고, 그때는 M과 같다.

<!-- sql:remaining -->
```sql
SELECT CASE WHEN
    (SELECT count(DISTINCT c.dataset) = 3 AND bool_and(c.state = 'complete')
     FROM read_snapshot_coverage c
     WHERE c.seller_id = :seller AND c.snapshot_id = :snapshot AND c.dataset IN ('products', 'tasks', 'dispatches'))
    AND NOT EXISTS (SELECT 1 FROM read_snapshot_products p
                    WHERE p.seller_id = :seller AND p.snapshot_id = :snapshot
                      AND (p.on_sale IS NULL OR p.on_sale AND p.dispatch_ready IS NULL))
    AND NOT EXISTS (SELECT 1 FROM read_snapshot_dispatches d
                    WHERE d.seller_id = :seller AND d.snapshot_id = :snapshot AND (NOT d.sent OR d.batch_state = '전달실패') AND d.batch_state <> '취소됨'
                      AND d.scheduled_at < (SELECT s.work_to FROM read_snapshots s WHERE s.seller_id = :seller AND s.id = :snapshot)
                      AND coalesce(d.channel_snapshot, '') NOT IN ('trade_link', 'manual', 'self')
                      AND EXISTS (SELECT 1 FROM read_snapshot_dispatch_items i
                                  WHERE i.seller_id = :seller AND i.snapshot_id = :snapshot AND i.batch_id = d.batch_id))
  THEN (SELECT count(*) FROM (
          SELECT p.product_id FROM read_snapshot_products p
          WHERE p.seller_id = :seller AND p.snapshot_id = :snapshot AND p.on_sale AND p.dispatch_ready
          EXCEPT
          SELECT b.product_id FROM read_snapshot_tasks t
          CROSS JOIN LATERAL unnest(t.product_ids) AS b(product_id)
          WHERE t.seller_id = :seller AND t.snapshot_id = :snapshot) free)
  END AS remaining
```

- 보관한 상품은 `on_sale=false`라 세지 않고 N을 NULL로 만들지도 않는다. 그 상품에 할 일이 있어도 N은 그대로다.
- 상품은 snapshot마다 한 줄이라 `EXCEPT`가 상품 수를 바꾸지 않는다. 방금 만든 snapshot은 통계가 없어 anti join은 계획에 따라 느려질 수 있다(§22.10).
- **준비되지 않은 상품은 할 일이 없어도 뺀다.** 할 일만으로는 가를 수 없는 상품이 있다. 공급처에 시각을 정한 적이 없고 "공급처와 같게"인 다른 상품 R의 주문만 기다릴 때의 S(§27.14), 공급처의 시각을 모두 껐고 자기 주문은 기다리지 않는 Q다. 둘 다 한 번만 세느라 "발주 준비 안 됨"에서 빠졌고 기다리는 주문의 할 일에도 없다.
- **`dispatch_ready`가 NULL이면 모름이다.** 판매 중인 상품에 NULL이 한 줄이라도 있으면 N은 NULL이다. 그 상품에 할 일이 있어도 같다. 준비된 것이나 준비되지 않은 것으로 보지 않는다. 판매 중이 아닌 상품의 NULL은 N을 막지 않는다. 열이 생기기 전에 만든 snapshot은 판매 중 상품이 있으면 NULL이 된다. 새로 만든 snapshot부터 숫자가 나온다.
- 할 일 하나가 여러 상품에 걸치면 그 상품을 모두 뺀다. 상품과 무관한 할 일은 빼지 않는다.
- **보낼 발주에 든 상품도 뺀다(DEC-046).** 발주서 할 일의 `product_ids`로만 뺀다. 차수에 저장된 상품주문(`read_snapshot_dispatch_items`)의 상품으로는 빼지 않는다. 거기에는 오늘 전달된 뒤 끝난 줄도 들어 있어, 다시 보낼 것이 없는 상품까지 N에서 빠지기 때문이다. 읽기에서 판정한 발주는 DB가 남은 발주 줄의 상품을 `product_ids`에 모두 넣게 한다(§24.6). **예외가 근거인 발주 할 일은 DB가 이것을 검사하지 않으므로** 걸린 상품을 모두 넣는 것은 서버가 지킨다. 두 경우 모두 다시 보내지 않을 줄의 상품을 더 넣어도 DB는 막지 않는다. 할 일이 아닌 저절로 나갈 발주(자동 공급처)와 자체 출고 차수는 빼지 않는다. 자체 출고 상품은 "직접 출고 · 송장 입력 필요" 할 일로 빠진다.
- **안 보낸 차수**는 `sent=false`이거나 `전달실패`인 차수다. 전달됨 → 무응답 → 다시 보내기 → 전달실패인 차수는 앞선 `delivered_at`이 남아 `sent=true`로 저장되지만 다시 보낼 것이므로 안 보낸 차수로 본다. 취소한 차수는 뺀다.
- 예정일이 오늘이거나 지난 안 보낸 차수 가운데 주문이 하나 이상 들었고 전달 경로를 모르는 것이 하나라도 있으면 NULL이다. 판매자가 눌러야 하는 발주일 수 있기 때문이다(BR-018). 주문이 0건인 차수는 발주로 세지 않으므로 경로를 몰라도 된다(BR-008).
- 주문이 들었는지는 `read_snapshot_dispatch_items`에 그 차수의 행이 있는지로 본다. 그래서 서버는 차수에 든 상품주문을 모두 저장하지 못했으면 `dispatches`를 `partial`로 둔다. 넣는 상품주문은 §18.4 Q06·§23.10과 같다: **남은 발주 줄(§23.1)과, 스냅샷 기준일(한국 시간)에 전달된 줄.** 뒤의 것은 오늘 보낸 내역이라 다시 보내다 실패한 차수에도 넣는다. 어제까지 전달됐고 지금 `전달실패`인 차수에는 남은 줄만 넣는다. 확정할 때 제외한 주문과 전달 전에 끝난 줄은 넣지 않는다. 어떤 줄을 넣는지는 DB가 막지 않는다. 넣은 줄이 남은 주문인지는 DB가 `remaining`에 맞게 적는다(§24.12).
- 경로를 모르는 `전달실패` 차수의 줄이 전달된 뒤 모두 끝났으면 다시 보낼 것이 없는데도 NULL이다. 오늘 전달된 차수의 끝난 줄만 저장돼 있어도 주문이 든 것으로 보기 때문이다. 모르는 쪽으로 두는 것이라 정상으로 보이지는 않는다. `remaining`이 생겼으므로 위 식의 마지막 `EXISTS`에 `i.remaining IS DISTINCT FROM false`를 더하면 정확해진다. 이 판은 식을 바꾸지 않았다.
- **서버가 §23.1의 조건으로 남은 발주 줄을 읽기 전에는 N을 내보내지 않는다.** 지금 서버의 `dispatches` 상태는 주문 수집 여부로만 정해진다. 되살린 주문이나 확정 전 배정 없는 줄이 빠져도 `complete`이고, 그렇게 상품주문이 0건 저장된 경로 모름 차수가 있으면 N이 NULL이 아니라 숫자로 나온다(T277-132).
- 전달 경로 열이 생기기 전의 snapshot도 안 보낸 차수에 주문이 있으면 이 규칙으로 NULL이 된다.
- 상품, 할 일, 차수 가운데 하나라도 다 확인하지 못했거나, 판매 중을 모르는 행이나 판매 중인데 준비됐는지 모르는 행이 하나라도 있으면 NULL이다. 확인된 0은 0이다.
- 재고 네 종류를 열기 전(T277-126, §22.4)에는 할 일을 다 센 것이 아니다. 그때까지 서버가 이 값을 쓰지 않고 null로 돌려준다.

### 22.8 만료·정리와 권한

새 열은 기존 두 표에 있으므로 §18.3의 규칙을 그대로 따른다. 생성 뒤 900초 동안만 읽고, 읽어도 늘어나지 않으며, 만료 뒤 정리가 행을 통째로 지운다. 뿌리와 token의 최소 기록은 만료 24시간 뒤에 지워지고 거기에는 새 값이 없다. RLS 정책, 표 권한, guard의 소유자와 `search_path`는 바뀌지 않았고 열 단위 권한도 없다.

판매처 원문이 할 일 행에 들어가므로 §18.7과 같이, 잘못된 `mapping_group` 입력은 원문을 채우기 전에 거부한다. 앱 역할과 owner로 넣을 때는 DB 오류 상세에 이름이 남지 않는다. RLS를 받는 역할에는 PostgreSQL이 실패한 행을 보여 주지 않기 때문이다.

RLS를 받지 않는 superuser로 직접 넣으면 두 경우에 이름이 남는다. 서버는 superuser로 접속하지 않는다.

- `target_kind`가 NULL이면 `mapping_group`처럼 원문을 채운 뒤 거부되어 판매처 상품명과 옵션 원문이 남는다.
- `sale_option` 대상의 다른 칸이 잘못되면 우리 옵션 이름이 남는다.

### 22.9 적용 순서와 되돌리기

1. migration을 적용한다. 옛 서버는 새 열을 모른 채 그대로 읽고 쓴다. 품목명 할 일의 공급처(T277-205)도 같다. 옛 서버가 `supplier_id` 없이 넣은 행은 그대로 저장된다. 두 표에 짧은 ACCESS EXCLUSIVE 잠금이 걸리고 CHECK 확인으로 할 일 표를 한 번 읽는다. `lock_timeout`은 5초다.
2. 웹이 새 대상 종류와 `taskKind`를 받아들이게 배포한다(T277-132 홈 표시줄 실제 조회).
3. 새 종류를 **읽을 수 있는** 서버를 모두 배포한다. 옛 서버가 새 종류가 든 snapshot을 읽으면 `/home/summary`, `/home/tasks`, `/home/dispatches`는 503을 낸다. `/products?homeFilter=remaining_todos`는 200으로 답하면서 새 할 일의 상품을 섞는다. `homeFilter=urgent`도 새 할 일이 긴급이면 같다. 그 조회는 할 일의 긴급 여부와 `product_ids`만 보고 종류는 보지 않는다.
4. 그 뒤에 서버가 새 종류를 만들기 시작한다.

`view=rows`와 `view=tasks`의 cursor가 섞이지 않게 하는 요청 결합 규칙은 T277-132에서 정한다. 지금 §18.6의 요청 지문에는 `view`가 없다.

**migration이 실패하면 다시 실행한다.** 아래 두 경우 모두 적용된 것 없이 통째로 되돌아간다. 격리 PG17에서 이력, 새 열, guard가 그대로인 것을 확인했다.

- 40P01: 홈 읽기와 교착했다. migration 대신 홈 읽기가 40P01로 실패하고 migration은 적용될 수도 있다.
- 55P03: 5초 안에 잠금을 얻지 못했다.

되돌리는 순서는 다음과 같다.

1. 새 종류를 만드는 것을 먼저 닫는다.
2. 마지막으로 발급한 snapshot에서 900초가 지난 뒤, 읽을 수 있는 새 종류가 0건인지 확인한다.
3. 서버와 웹을 되돌린다.

새 열이 남아도 옛 서버는 동작하므로 DB는 그대로 두는 것이 기본이다. 만료와 삭제는 다르다. 만료된 행도 정리가 지우기 전까지 표에 남고, DB down은 `product`·`sale_option` 행이 하나라도 있으면 55000으로 거부한다. down 전에는 정리가 물리 행까지 지웠는지 따로 확인한다. down은 `on_sale`, `archived`와 고정된 이름을 잃지만 길어야 900초짜리 사본이고 원본은 그대로다.

**준비됨을 고정하는 판(T277-301, `20261228040000_home_dispatch_ready.sql`).** `read_snapshot_products`에 NULL을 받는 열 하나와 CHECK 하나를 더한다.

1. **DB를 먼저, 서버를 나중에 적용한다.** 옛 서버는 새 열을 모른 채 그대로 읽고 쓴다. 그 서버가 넣은 행은 NULL이다. 새 서버는 나머지 N의 조건이 열렸을 때만 새 열을 쓰므로 지금은 어느 쪽을 먼저 해도 화면이 같지만, 조건을 연 서버는 이 판이 없으면 홈을 만들지 못한다.
2. **잠금:** 이 표 하나에 ACCESS EXCLUSIVE를 건다. 열을 더하는 것은 행을 다시 쓰지 않는다. CHECK 확인으로 표를 한 번 읽는데, 스냅샷은 900초짜리라 남은 행이 적다. `lock_timeout`은 5초다. 홈이 상품을 저장하는 중이면 기다리다 55P03으로 실패하고 남는 것이 없으니 다시 실행한다. 잠금을 기다리는 최대 5초 동안 뒤에 온 새 홈 읽기도 기다린다. 다른 표를 잠그지 않으므로 이 migration이 홈 저장과 서로 물리는 일은 없다.
3. **있던 스냅샷:** 행을 채우지 않는다. 지금의 준비됨을 옛 스냅샷에 넣으면 만든 때의 값이 아니다. 판매 중 상품이 있으면 N은 모름이고, 새로 만든 홈부터 숫자다. 길어야 900초다.
4. **되돌리기:** 서버를 먼저 되돌리거나 조건을 닫고, 그다음 DB down을 한다. down은 언제나 되고 열과 CHECK만 없앤다. 잃는 것은 스냅샷에 적힌 준비됨뿐이고 원본은 그대로다. 옛 서버는 새 열이 있어도 되므로 DB는 그대로 두는 것이 기본이다. 준비되지 않은 상품까지 세던 앞의 식으로 돌아간다는 점을 함께 본다.
5. **다시 적용:** down 뒤에 다시 올리면 구조가 처음과 같다. 그 사이에 남아 있던 스냅샷은 3번과 같이 모름이다.

조건을 여는 것은 재고 네 종류(T277-126)와 "발주 준비 안 됨"(T277-291)이 모두 끝난 뒤이고 이 판이 아니다.

### 22.10 시험과 남은 것

`packages/db/scripts/verify-home-snapshot-targets.ts`(HT01~HT08, `db:verify`에 포함)가 격리 PG17에서 확인한다. §22.5~22.7의 SQL은 이 문서에서 읽어 그대로 실행하므로 문서와 시험이 어긋나지 않는다. 빈 DB의 up·down은 `verify-migrations.ts`가 본다.

재고 네 종류와 나머지 N은 T277-126이 `stockCauses`의 원천과 `recommendedOrderQuantity`를 정하기 전에는 열지 않는다(§22.4). `stockCauses`를 고정할 자리는 §30.3에 있다. 보관한 상품의 할 일 가운데 서버가 지킬 것은 §22.3의 표에 있고, 서버 코드가 없어 시험하지 않았다.

**속도.** 2026-12-24에 격리 PG 17.12에서 앱 역할(RLS 적용)로 쟀다. 자료는 한 판매자의 상품 5,001개, 판매 옵션 10,001개, 판매처 줄 18,200개, 상품주문 20,001개, 할 일 30,002건이다. Apple M2 Pro에서 다른 작업이 함께 돌고 있었다(부하 평균 6~10). 큰 자료 시험은 `db:verify`에 넣지 않았다. 서버 요청 한도는 10초다.

| 재는 것 | 바꾸기 전 | 지금 |
| --- | --- | --- |
| 판매 중(§22.5), 표 통계 있음 | 42~272ms | 75~154ms |
| 판매 중, 표 통계 없음 | 15초 초과 | 약 4초 |
| 발주 준비(§22.6), 판매 중 옵션 7,031개 | 44~113ms | 바꾸지 않음 |
| 나머지 N(§22.7), snapshot을 만든 직후 | 15초 초과 | 24~28ms |
| 나머지 N, 통계 있음 | 8.5~11.8초 | 23~30ms |

나머지 N의 값은 보낼 발주를 더하기 전 식으로 잰 것이다. 지금 식의 값은 §24.7에 있다.

- 바꾸기 전은 `fcc3b48`의 식이다. 앞뒤 결과는 이 자료와 HT 시험의 모든 사례에서 양방향 `EXCEPT`로 비교해 차이가 0행이었다.
- 통계 없음은 상품을 한꺼번에 많이 넣고 자동 분석이 돌기 전이다. 판매 중이 약 4초 걸리므로, 큰 자료를 한꺼번에 넣는 작업은 끝에 그 표들을 `ANALYZE`한다.
- 할 일 저장은 500줄씩 넣어 쟀고 한 줄에 드는 시간은 아래와 같다.

| 할 일 | 한 줄(ms) |
| --- | --- |
| 기존 종류: `order_item` / `mapping_group` | 0.72~0.99 / 0.76~0.92 |
| `sale_option`, 근거 있음 | 0.80~1.07 |
| `sale_option`, 읽기에서 판정 | 0.86~1.12(고치기 전 1.74~1.82) |
| `product`, 읽기에서 판정 | 0.47~0.78(고치기 전 1.13~1.20) |

새 종류는 기존 종류와 비슷하다. 한 줄의 시간은 snapshot에 든 상품 수에 따라 늘고, 상품 1,001개에서는 `order_item`이 0.42~0.45ms였다. 할 일이 10,000건이면 저장에만 약 10초가 든다. 이 비용은 §24.7에서 고쳤고, 위 표의 한 줄 시간은 고치기 전 값이다.

**기다리는 주문과 한 번만 세기(T277-255).** `verify-schedule-count.ts`(SN01~05, `db:verify`에 포함)가 §27.14의 두 표와 경우마다의 값 84칸, 조건을 하나씩 바꾼 변이 26종, 시각과 주문이 바뀐 뒤 다시 세기, 앞의 식으로 만든 스냅샷이 그대로인 것, 판매자 격리를 본다. 변이는 바뀌는 칸이 적어 둔 것과 꼭 같아야 통과한다. 대상 주문은 서버의 대역(`dispatch-calendar-ref.sql`의 `so_missing_dispatch_items`)이 구한다.

조회 시간은 `node scripts/measure-schedule-count.ts <견줄 DB.md> [상품] [주문] [횟수]`로 2026-12-25에 격리 PG 17.12, 앱 역할(RLS 적용)에서 쟀다. 같은 자료에서 앞의 식과 번갈아 돌린 중앙값이고, 상품마다 옵션이 둘이며 1분 부하는 6~7이다.

| 상품 / 기다리는 주문 | 표 통계 | 앞의 식 | 지금 |
| --- | --- | --- | --- |
| 1,000 / 5,000 | 있음(15번) | 13.4ms | 24.7ms |
| 5,000 / 10,000 | 있음(15번) | 44.4ms | 71.4ms |
| 1,000 / 5,000 | 없음(3번) | 60.8ms | 81.4ms |
| 5,000 / 10,000 | 없음(3번) | 43.9ms | 96.3ms |

- 늘어난 것은 받은 주문의 이행, 옵션, 상품을 읽는 시간이다. 기다리는 주문의 수에 따라 는다. 계획은 표마다 한 번 읽는 hash join이고 `waiting`은 한 번만 만든다. 색인은 더하지 않았다. 스냅샷 만들기에서 달라지는 문장은 이것 하나다.
- `:waiting_items`를 `n.id = ANY (…)`로 쓰면 통계가 없을 때 주문마다 배열을 다시 훑어 5,000건에 4.8초가 걸렸다. `unnest`를 조인하는 모양을 지킨다.

**준비된 상품만 세기(T277-301).** `verify-ready-count.ts`(RC01~06, `db:verify`에 포함)와 `verify-ready-count-upgrade.ts`(RU01~03, `db:verify:migrations`에 포함)가 본다.

| 시험 | 보는 것 |
| --- | --- |
| RC01 | 네 칸 가운데 무엇이 빠져도 N에서 빠지고, 할 일이 0건이면 N이 M과 같음 |
| RC02 | R의 주문만 기다릴 때의 S와, 공급처의 시각을 모두 껐고 기다리는 주문이 없는 Q가 어느 할 일에도 없으면서 N에도 없음. 준비됨 조건을 뺀 식은 둘을 센다 |
| RC03 | 준비됨의 식 변이 9종과 N의 식 변이 2종은 적어 둔 상품만 바뀜 |
| RC04 | 판매 중 상품의 NULL은 N을 모름으로, 판매 중이 아닌 상품의 NULL은 상관없음. 확인된 0. 저장하는 값의 조합 9가지 |
| RC05·06 | 쪽을 넘기는 사이 칸이 바뀌어도 만든 홈의 N은 그대로. 판매자 격리와 앱 역할의 수정 거부 |
| RU01~03 | 자료가 있는 앞 판에서 올리기, 옛 서버의 INSERT, 저장 중일 때의 실패, 되돌리기와 다시 적용(§22.9) |

HT07과 SD10은 앞 판에 고정된 시험이라 새 열이 없다. 문서의 식에서 준비됨 조건 두 곳만 떼고 돌린다. 식 전체는 RC01~06이 본다. 서버에서 조건을 연 조회와 HTTP 응답은 `home-v2-products.integration.test.ts`가 본다.

시간은 2026-12-26에 격리 PG 17.12, 앱 역할(RLS 적용), 상품 5,000개와 옵션 10,000개로 쟀다. 앞의 식과 번갈아 돌린 중앙값이고 1분 부하는 8~12다. 준비됨은 `measure-schedule-count.ts`, 나머지 N은 `MEASURE_ONLY=remaining`·`batch`와 `MEASURE_BASE`를 준 `measure-home-snapshot.ts`로 잰다.

| 재는 것 | 통계 없음 | 통계 있음 |
| --- | --- | --- |
| 상품마다 준비됨(`sql:ready-products`, 기다리는 주문은 빈 배열) | 59.7ms(3번) | 83.5ms(15번) |
| 나머지 N, 할 일 10,000건: 앞의 식 → 지금(7번씩) | 14ms → 14ms | 10ms → 10ms |
| 나머지 N, 발주 할 일 1,000건을 더함: 앞의 식 → 지금(7번씩) | 17ms → 17ms | 13ms → 13ms |

홈을 만들 때 늘어나는 문장은 첫 줄 하나이고 조건이 닫힌 동안에는 돌지 않는다. "발주 준비 안 됨"도 만들게 되면 §22.6의 식을 두 번 돌리지 않고 한 결과를 나눠 쓴다. 나머지 N을 잰 자료는 모든 상품에 할 일이 있어 답이 0이다.

인덱스는 더하지 않았다. "발주 준비 안 됨"의 서버 조회는 구현 전이라 시험하지 않았다. 지금 서버의 `preparation`은 모든 활성 상품을 세고 공급처 품목명을 보지 않으므로 §22.6과 다르다.

## 23. 직접 전달 발주 파일의 판과 취소 응답 (T277-156)

> **상태: migration `20261224080000_manual_handoff.sql`과 격리 PG17 시험까지 있다(T277-157).** 서버·API 코드와 운영 적용은 없다. 돌린 시험과 잰 시간은 §23.12에 적는다. 상대가 붙인 회신(`trade_replies`)을 확인 근거로 인정하는 것은 T277-144, "다시 보내 달라고 알리기"의 저장은 T277-286이 맡는다(§30.11).

### 23.1 입력과 고른 안

기획 원문은 [SERVICE_SPEC](../SERVICE_SPEC.md)의 TRN-PO-07·08·14·17·33~40, TRN-CAN-17·18·23·24·31~37, TRN-ORD-29·30·38·39, BR-004·008·022, DEC-041·046이다. 설계 승인은 R236, 비어 있던 정책의 답은 R237·R243·R255·R263이고 스키마 근거는 main [`eaac2af`의 schema.sql](https://github.com/tom783/sellerOrder/blob/eaac2af/packages/db/schema.sql)이다.

발주서(`purchase_orders`) 행은 하나로 두고, 그 아래에 내려준 파일의 판과 받은 기록을 둔다. 대체 발주서를 새 행으로 만드는 안은 버렸다. 판매자·공급처·예정 시각 UNIQUE에 막히고, 그것을 풀어도 할 일과 전달 실패가 두 번 세어진다.

| 말 | 뜻 |
| --- | --- |
| 판 | 판매자에게 내려준 발주 파일 하나. `batch_handoff_files` 한 행 |
| 현재 판 | 대체되지 않은 판. 발주서마다 0개 또는 1개 |
| 남은 발주 줄 | 그 차수의 `po_lines` 가운데 `ended_at`이 NULL이고 확정할 때 제외되지 않은 줄. 양식 snapshot이 있으면 `batch_template_line_snapshots`에 없는 줄이 제외된 줄이다. 없으면 `line_id`가 그 줄인 `po_exclusions` 행 가운데 `override_by IS NULL OR reason='양식 필수 칸 비어 있음'`인 것이 있는 줄이 제외된 줄이다(`so_create_batch_template_snapshot`과 같은 조건). 같은 상품주문의 다른 줄에 붙은 제외는 보지 않는다. 그래서 옛 제외가 남은 채 같은 차수로 돌아온 주문은 남은 줄이다(T277-205, §16.2). 판매자가 되살린 줄은 `po_exclusions`에 행이 있어도 제외가 아니다. 확정한 뒤 `po_exclusions`를 더하거나 고치는 것은 자체 출고 차수에서는 DB가 모두 막는다(§24.4). 외부 차수에서는 고정본 없이 확정할 때 빠진 줄을 되살리는 것만 막는다(§16.5). 외부 차수에서 제외만 남겨도 되는 때는 이렇다. **양식 고정본(snapshot)이 있으면 고정본을 만들기 전까지**다. 만든 뒤의 제외는 고정본을 바꾸지 않으므로 그 줄은 여전히 남은 줄이다. **고정본이 없으면 처음 보내기를 시작할 때까지**다. 그 뒤에 빠지는 주문은 제외만 적지 않고 줄을 끝낸다(§31.8). 제외만 적고 보내면 DB가 거부한다(§31.4) |
| 빠진 주문 | 직전 판에는 들었고 남은 발주 줄에는 없는 상품주문 |

### 23.2 새 표와 열

**`batch_handoff_files`(파일 판)**

| 열 | 뜻과 제약 |
| --- | --- |
| `id`, `seller_id` | `UNIQUE(seller_id,id)`. 다른 표처럼 FORCE RLS와 판매자 범위 정책을 둔다 |
| `batch_id` | `(seller_id,batch_id)` → `purchase_orders` |
| `file_no` | 1부터. `UNIQUE(seller_id,batch_id,file_no)` |
| `prior_file_id?` | 같은 차수의 직전 판. 1판만 NULL이고 한 판은 한 번만 이어진다 |
| `asset_id` | `(seller_id,asset_id)` → `file_assets`. 자산 하나는 판 하나에만 쓴다 |
| `created_at` | DB 시각. 앱이 넣은 값은 덮는다 |
| `superseded_at?`, `superseded_event_id?` | 대체한 시각과 그 TRN-PO-33·34 사건(→ `state_events`). 둘 다 있거나 둘 다 없다 |

- 판은 판매자가 처음 받는 순간 생긴다. 미리 만들어 두지 않는다.
- 현재 판은 발주서마다 최대 하나다: `UNIQUE(seller_id,batch_id) WHERE superseded_at IS NULL`.
- 든 상품주문의 원본은 `asset_order_items`다. 판 표에 복사하지 않는다.
- 이 파일은 `batch_preview_assets`에 연결하지 않는다. 연결하면 지금 스키마에서는 원본을 파기할 수 없다(T277-158).

**`batch_handoff_downloads`(받은 기록)**

| 열 | 뜻과 제약 |
| --- | --- |
| `id`, `seller_id` | `UNIQUE(seller_id,id)`, FORCE RLS와 판매자 범위 정책 |
| `batch_id`, `file_id` | `(seller_id,batch_id,file_id)` → `batch_handoff_files`. 차수로 바로 거는 FK는 두지 않는다. 받기가 차수 행을 잡으면 대체와 서로 기다릴 수 있다 |
| `downloaded_by` | 대표의 사용자 ID. `(downloaded_by,seller_id)` → `sellers(owner_user_id,id)` |
| `downloaded_at` | DB 시각 |

받을 때마다 한 줄이 남고 고치거나 지우지 않는다.

**`delivery_attempts`에 더하는 열**

| 열 | 뜻과 제약 |
| --- | --- |
| `mark_event_id?` | "전달함" 사건(TRN-PO-17, TRN-CAN-24, TRN-CAN-47, TRN-RET-18). `(seller_id,mark_event_id)` → `state_events`, UNIQUE |
| `handoff_file_id?` | TRN-PO-17이 가리키는 판. `(seller_id,batch_id,handoff_file_id)` → `batch_handoff_files`. PO-17에만 있고 CAN-24·47과 RET-18은 NULL |

- `mark_event_id`가 있는 행은 `confirmation_kind='seller_mark'`(기존 값), `channel='manual'`이고 `confirmed_by`는 대표, `confirmed_at`은 사건의 `occurred_at`과 같다. `share_attempt_id`, `provider_event_id`, `failure_code`는 NULL이다. 이 `channel`은 실제로 전한 방법이라 차수의 `channel_snapshot`과 다를 수 있다.
- 옛 행은 두 열이 NULL이고 그대로 통과한다.
- 기존 열 `file_downloaded_at`은 쓰지 않는다. 받은 사실의 원본은 `batch_handoff_downloads`다.

**허용 전이**(`so_transition_rules`)에 열네 줄을 더한다.

| 전이 | from → to | 행위자와 조건(commit 때 확인) |
| --- | --- | --- |
| TRN-PO-33 | 전달실패 → 전달실패 | 대표. "아직 안 전했어요" 뒤 남은 줄이 1건 이상. 상태는 같고 `version`이 1 오르며 사건이 남는다 |
| TRN-PO-34 | 전달실패 → 취소됨 | 대표. 같은 답 뒤 남은 줄과 배정이 0건 |
| TRN-PO-35 | 검토대기 → 취소됨 | `system`. 남은 줄과 배정이 0건(T277-206) |
| TRN-PO-36 | 전달실패 → 취소됨 | `system`. 남은 줄과 배정이 0건이고(배정은 T277-206), 전달된 적이 없는데 살아 있는 판이 있으면 안 된다. 그때는 판매자의 답(PO-34)으로만 끝낸다 |
| TRN-PO-37 | 무응답 → 전달됨 | `system`. 기다리는 줄 0건, 확인·송장 0건(§19.29.1) |
| TRN-PO-38 | 차수열림 → 취소됨 | 대표의 "빼기". 자동 발주와 자체 출고가 아님. 남은 줄과 배정이 0건(T277-176) |
| TRN-PO-39 | 전달실패 → 취소됨 | 대표의 "빼기". 확정한 외부 차수이고 전달된 적도, 파일을 받은 기록도 없음. 자동 발주도 된다. 남은 줄과 배정이 0건(T277-176) |
| TRN-PO-40 | 확인완료 → 전달됨 | `system`. 기다리는 줄이 1건 이상 |
| TRN-CAN-32 | 감지됨 → 취소거부됨 | 커넥터(`system`). 판매처의 거부 확정을 조회로 확인 |
| TRN-CAN-33 | 판매처처리가능 → 취소거부됨 | 위와 같음 |
| TRN-CAN-34 | 출고확인중 → 취소거부됨 | 위와 같음 |
| TRN-CAN-35 | 판매자전달대기 → 취소거부됨 | 위와 같음 |
| TRN-CAN-36 | 판매자확인필요 → 취소거부됨 | 위와 같음 |
| TRN-CAN-37 | 판매자전달대기 → 고객철회됨 | 시스템(`system`). 고객 철회를 조회로 확인 |

**누가 적나.** `state_events.actor_type`에는 커넥터 값이 없다. 커넥터와 시스템이 시작한 일은 모두 `system`이고 `actor_id`는 NULL이다. 대표는 `owner`와 `users.id`다. 열네 전이는 위 표의 행위자만 저장되고 나머지 네 값은 `23514`로 거부한다.

- TRN-PO-35·36은 판매자가 상품 연결이나 공급처를 바꿔 마지막 줄이 빠졌어도 `system`이다. 발주서를 끝낸 것은 남은 줄이 0건이라는 판정이기 때문이다. 판매자가 한 일은 그 줄을 옮긴 사건에 남는다.
- TRN-CAN-32~37은 판매자가 누른 조회에서 발견했어도 `system`이다. 판매처에서 이미 끝난 일을 읽어 온 것이다. 차수와 송장의 행위자를 정한 §28.8의 6번과는 대상이 다르다.
- TRN-PO-11·13은 시작한 쪽이 여럿이라(공급처, 대표, 시스템) DB가 행위자를 고정하지 않는다(§19.29.1).

PO-35·36은 왜 줄이 빠졌는지 보지 않는다. 취소, 공급처 변경, 상품 연결 해제로 모두 빠져도 남은 줄과 배정이 0건이면 된다. PO-34·36·38·39는 from·to가 겹치거나 비슷하므로 상태 쌍이 아니라 사건 이름으로 가른다. TRN-ORD-29·30·38·39는 철회와 거부 확정에 함께 쓴다. 어느 쪽인지는 같은 transaction의 취소 사건이 말한다.

TRN-CAN-31, TRN-PO-31, TRN-PO-32는 사건으로 저장하지 않는다. 감지 시각은 `claims.observed_at`에 있고 묻는 중은 계산한다(§23.5). 나머지 둘은 바뀐 것이 없는 거절이다.

### 23.3 DB가 막는 것과 앱이 지키는 것

| 일 | DB가 막는 것 | 앱 transaction이 지키는 것 |
| --- | --- | --- |
| 판 만들기 | 두 번째 현재 판, 건너뛴 판 번호, 다른 판매자·차수의 자산이나 직전 판, 받은 기록이 없는 판, §23.6의 조건을 어긴 판 | 판과 첫 받은 기록을 함께 저장한다. 파일은 transaction 밖에서 만들고, 저장할 때 남은 발주 줄을 다시 읽는다 |
| 판이 생긴 뒤 | 파일 내용(`content_hash`, 크기, 형식, 용도)과 든 주문의 변경·추가. 원본 파기만 통과한다. 판 행은 대체 표시를 한 번만 고칠 수 있다 | 발주 파일을 일반 파일 경로로 내주지 않는다 |
| 다시 받기 | 대체된 판, 원본이 파기된 판 | 현재 판의 같은 파일을 준다. 전송이 중간에 끊겨도 받은 것으로 본다 |
| 전달함 | 사건과 기록이 1:1이 아님, 사람·시각이 사건과 다름, 저장 뒤 수정, 현재 판이 아닌 판 | 같은 멱등 키는 기존 결과를 재생한다 |
| 답의 순서 | §23.4의 끝 상태가 아니면 commit을 거부한다 | §23.4의 순서로 한 transaction에서 처리한다 |
| 묻는 중 | TRN-PO-08(§23.5) | 승인 안내와 전달함을 숨기고 취소 건수를 보인다 |
| 답을 기다리는 취소 | 답 없는 취소 진행과 TRN-ORD-05(§23.5). 보내는 중이면 처음이든 다시든 같고 빼기도 거부한다(§31) | 취소를 `감지됨`에 두고 클레임만 저장한다 |
| 배정 해제 | 끝나지 않은 줄의 배정 해제, 끝난 줄의 배정을 남긴 채 PO-33·34 | `so_release_ended_assignment`를 부른다 |
| 시스템이 끝냄(PO-35·36) | 남은 줄이나 배정이 있음(§24.11), 사람의 사건, 답을 기다리는 판이 있음 | 마지막 줄을 뺀 transaction에서 함께 부른다. 그 발주서의 할 일을 닫는다 |
| 빼기(PO-38·39) | 자동·자체 출고의 PO-38, 자체 출고의 PO-39, 파일을 한 번이라도 받은 차수의 PO-39(대체된 판을 받은 기록도 센다), 남은 줄이나 배정이 있음(§24.11) | 같은 transaction에서 남은 주문을 다음 발주로 옮긴다. 확정할 때 제외한 주문의 배정도 함께 옮긴다. `reason_code`에 `removed_from_home`을 적는다. 연결된 공급처에 보내다 실패한 차수(`post_failed`)에는 "빼기"를 보이지 않는다 |
| 연결된 공급처의 전달실패 | 없음 | **다시 보내기만 한다(R243).** 판을 만들지 않고 "발주 파일 받기"도 보이지 않는다. 연결이 끊기면 파일로 전할 수 있다. 거래 연결 표가 생기면 `so_handoff_direct_batch` 한 곳에 조건을 더한다 |

받기 거부는 둘 다 `23514`이고 `CONSTRAINT` 필드로 가른다. 대체된 판은 `handoff_file_superseded`, 원본이 파기된 판은 `handoff_file_expired`다. API는 두 경우를 다른 이유로 답한다. MESSAGE 문자열로 가르지 않는다.

**배정 해제.** 앱 역할에는 `po_assignments`의 DELETE 권한이 없다(초기 migration은 SELECT·INSERT·UPDATE만 준다). 그래서 좁은 보안 정의자 함수 `so_release_ended_assignment(p_batch uuid, p_item uuid)`를 둔다. 현재 판매자의 그 차수에서 `ended_at`이 찬 줄의 배정만 지우고, 지울 것이 없으면 `23514`다. 앱에는 이 함수의 실행 권한만 준다.

**사건 검사가 도는 전이.** 사건 저장에 거는 지연 검사는 다음에서만 돈다. 주문 수집처럼 다른 사건이 많은 작업에 비용을 더하지 않기 위해서다.

- TRN-PO-08·17·25·33·34·35·36·38·39
- TRN-PO-05·34·35·36·38·39·41·42. 남은 줄과 배정이 없는지만 보는 따로 둔 검사다(`handoff_left_empty`, §24.11). 이름 순서로 위 검사(`handoff_event`) 뒤에 돌아 위의 거부 문구가 먼저 나온다
- TRN-CAN-24, TRN-RET-18, TRN-ORD-05
- TRN-CAN-47은 따로 둔 `late_delivery`가 본다(§23.13)
- TRN-CAN-32~37. 행위자만 본다
- 취소가 `감지됨`에서 나가는 나머지 전이. 고객 철회(TRN-CAN-17)는 뺀다
- TRN-ORD-35·36·46·47. 보내는 중이거나 파일을 받은 차수에서 빼는지와 옮긴 기록을 보는 따로 둔 검사다(`switch_leave`, §27.6.1)

**검사를 당겨 건너뛰지 못한다(T277-206).** 앱이 `SET CONSTRAINTS … IMMEDIATE`로 검사를 당기고 사건을 상태보다 먼저 쓰면, 검사는 그 순간의 모습만 보고 끝난다. 그 뒤에 줄, 배정, 파일을 바꾸고 상태를 옮기면 검사한 적 없는 모습이 저장됐다. 그래서 위 검사 셋은 첫 줄에서 그 대상의 `version`이 사건의 판에 이르렀는지(닫기 검사는 차수가 `취소됨`인지)부터 본다. 아니면 23514 "사건은 상태를 바꾼 뒤에 기록"이다. 검사를 미루는 보통의 저장에서는 상태와 사건의 차례를 가리지 않는다. 위 전이 모두에 이 우회를 시도한 시험이 SG07이다.

TRN-PO-11·13·37·40의 조건은 이미 모든 사건에 도는 `so_read_deadline_event` 안에서 그 네 전이일 때만 본다(§23.12).

파일 판이 있는 차수의 TRN-PO-25는 거부한다. PO-17과 상태 쌍이 같아 상태 검사로는 갈리지 않기 때문이다.

### 23.4 받기와 두 답의 순서

**처음 받기**

1. 다시 확인하고 차수를 닫는다(TRN-PO-01). 검토 방식은 TRN-PO-02·04, 자동 방식은 TRN-PO-03을 거쳐 `전송중`이 되고 TRN-PO-07로 `전달실패`가 된다. 여기까지 먼저 확정한다. 이미 `전달실패`면 건너뛴다.
2. transaction 밖에서 파일을 만든다.
3. 판과 첫 받은 기록을 함께 저장한다. 파일의 주문이 남은 발주 줄과 정확히 같아야 한다.

2나 3이 실패하면 발주서는 `전달실패`에 머물고 판은 없다. 이때는 "발주 파일 받기"만 보인다.

**다시 받기**는 현재 판의 같은 파일을 주고 받은 기록을 한 줄 더한다. 발주서의 `mutation_revision`은 오르지 않는다. 두 새 표에는 revision 전파 trigger를 걸지 않는다. 오르면 이미 열어 둔 화면의 전달함이 `40001`로 실패한다.

**두 답**은 각각 한 transaction이다.

| 답 | 순서 | commit 때 확인하는 것 |
| --- | --- | --- |
| "이미 전했어요" | TRN-PO-17 → 든 주문 모두 TRN-ORD-08 → 취소된 주문만 TRN-ORD-12와 TRN-CAN-23 | 가리킨 판이 현재 판이고 든 주문이 남은 발주 줄과 같다. 든 주문이 모두 `발주전송됨` 이후다. 이 transaction에서 ORD-08을 거친 주문에 `감지됨`인 취소가 없다 |
| "아직 안 전했어요" | 현재 판 대체 → 취소된 주문마다 TRN-ORD-05와 TRN-CAN-02 → 발주 줄 종료 → 배정 해제 → TRN-PO-33. 남은 주문이 0건이면 TRN-PO-34 | 대표가 한 답이고 이 사건으로 대체한 판이 정확히 하나다. 빠진 주문이 1건 이상이고 모두 §23.6의 취소와 이어진다(이 답은 취소만 근거로 본다). 남은 주문에 `감지됨`인 취소가 없다. PO-33은 남은 줄 1건 이상, PO-34는 0건이다. 끝난 줄의 배정이 없다 |

- 판매처가 이미 취소를 끝냈으면 TRN-CAN-02 대신 TRN-CAN-01과 TRN-ORD-07을 쓴다. ORD-05는 그대로 먼저 온다.
- 전달됨 뒤 다시 보냈다가 실패한 차수의 주문은 이미 `발주전송됨`이므로 ORD-08을 다시 하지 않는다. 처음 보낸 뒤 대체 공급처로 옮겨 끝난 줄은 PO-17의 비교에서 뺀다. 다시 전하면 `delivered_at`은 새 시각이다.
- 취소가 없는 보통의 "전달함"도 PO-17이다. 취소 부분만 없다.
- PO-33 뒤에는 현재 판이 없다. 새로 받을 때까지 전달함을 누를 수 없다. PO-34 뒤에는 새 판을 만들지 않는다.
- 받은 적이 없으면 묻지 않고 그 주문만 뺀다. 답한 뒤 새 판을 받기 전에 더 들어온 취소도 같다. 이때도 줄 종료와 배정 해제는 위와 같은 방법으로 한다. 이렇게 모두 빠지면 TRN-PO-36으로 끝낸다.
- "아직"이라고 답한 뒤 고객이 철회하면(TRN-CAN-18) 이 발주서로 돌아오지 않고 다음 발주서로 간다.

- **새 파일의 받는 사람 주소**는 지금 주소로 만든다. 주소가 바뀐 것은 따로 알리지 않는다(R237의 5).

**직접 전달을 쓸 수 있는 발주서**는 미가입 공급처의 발주서와 연결이 끊긴 발주서다(§19.9). 연결된 공급처에 게시하다 실패한 발주서는 다시 보내기만 한다(R243).

**전달함 요청이 가리키는 것.** 화면이 받은 값(`X-File-Id`)과 전달함에 보내는 값(`downloadFileId`)은 `file_assets.id`가 아니라 `batch_handoff_files.id`다. DB는 이 값으로 현재 판인지 확인한다.

### 23.5 묻는 중

모든 조건은 하나를 바탕으로 한다.

> **답을 기다리는 취소:** 아직 전달된 적이 없는 발주서(`delivered_at`이 NULL)의 현재 판에 든 주문이고, 이행이 `발주대기`이고, 취소가 `감지됨`인 것.

**묻는 중**은 `batch_handoff_question_reasons`에서 그 발주서의 줄이 하나라도 있을 때다(§33.1). 취소 건수는 그중 취소 사유의 주문 수다. 화면은 이때 전달함과 승인 안내를 숨긴다. 고객이 철회하거나(TRN-CAN-17) 판매처가 거부를 확정하면(TRN-CAN-32) 물음이 사라지고 같은 판으로 돌아간다.

DB는 다음을 `23514`로 거부한다.

| 거부하는 것 | 조건 |
| --- | --- |
| 취소가 `감지됨`에서 나가는 전이 | 답을 기다리는 취소다. 발주서가 `전송중`이어도 같다. 판매자가 이미 그 파일을 전했을 수 있기 때문이다. 고객 철회(TRN-CAN-17)와 판매처 거부 확정(TRN-CAN-32)만 통과한다. 파일을 받지 않은 발주서를 보내는 중이면 §31이 막는다 |
| TRN-ORD-05 | 취소의 상태를 보지 않고 답을 기다리는 취소의 나머지 조건이 같다. 기획의 ORD-05 조건이 받은 파일에 든 주문은 "아직 안 전했어요" 뒤라고 적는다 |
| TRN-PO-08(다시 보내기) | 묻는 중이다. 먼저 답하게 한다(R237의 4). "아직 안 전했어요" 뒤에는 연결로 보낼 수 있다. 물을 사유가 없으면 파일을 받은 발주서도 다시 보낼 수 있고, 이때 화면이 "파일을 이미 전했다면 전달함을 눌러 주세요"를 함께 보인다 |

같은 조건을 취소 할 일로 따로 담지 않는 데에도 쓴다(§23.10).

`delivered_at`을 보는 까닭은 이미 전한 발주서에 다시 묻지 않기 위해서다. 다시 보내는 동안에도 앞선 전달의 값이 남는다(§18.4 Q06). 두 경우가 있다.

- **전달됨 → 무응답 → 다시 보내기 → 전달실패인 발주서의 주문:** 이미 `발주전송됨`이므로 묻지 않고 TRN-ORD-12와 TRN-CAN-23으로 간다.
- **TRN-ORD-18로 `발주대기`에 돌아간 주문:** 전달된 뒤 공급사가 불가로 답해 대체 공급처를 기다리는 주문이다. 예전 발주서의 현재 판에 남아 있지만 그 발주서에 물을 것이 없다. 막으면 취소가 `감지됨`에서 나가지 못한다.

**다시 보내는 중에 감지된 취소**는 `감지됨`에 둔다. 파일을 받은 적이 없는 발주서도 처음 보내기부터 같다(§31).

- 보내기에 성공하면(TRN-PO-06) TRN-ORD-08 뒤 TRN-ORD-12와 함께 TRN-CAN-03으로 간다. 판매처가 이미 취소를 끝냈으면 TRN-CAN-20이다. TRN-CAN-23은 미가입 공급처의 전이라 여기서는 쓰지 않는다.
- 실패하면(TRN-PO-07) `전달실패`가 되어 묻는 중이 된다.

**일반 반품·교환 요청은 종전대로 저장한다(R243).** 받은 파일의 `발주대기` 주문에 반품이나 교환이 오면 클레임만 저장하고 발주서에서 빼지 않는다. DB는 이때도 TRN-ORD-05를 거부한다. 전달함을 누른 뒤 TRN-RET-01·17로 이어진다.

**거부는 commit에서 난다(보내는 중이면 쓰는 순간, §31.3).** 지연 검사이므로 취소를 수집하는 transaction 전체가 실패한다. 그래서 수집은 이 거부에 걸리는 주문에 TRN-ORD-05를 시도하지 않고 클레임만 저장한다.

commit 때의 값만 보면 앞선 단계가 조건을 지운다. 예를 들어 답 없이 ORD-08과 CAN-23만 저장하거나 PO-08과 CAN-02를 함께 저장하는 경우다. 그래서 이행이 `발주대기`였는지는 지금 상태뿐 아니라 `from_state`가 `발주대기`인 사건까지 본다. 같은 transaction의 사건과, 판이 생긴 뒤에 저장된 사건이다. 뒤의 것까지 보는 까닭은 ORD-08만 먼저 commit하고 다음 transaction에서 취소를 진행하는 길도 답 없이 지나가기 때문이다. PO-08의 거부는 그 사건이 나온 `전달실패`를 기준으로 본다. 뒤 단계가 판을 대체했거나 취소를 옮겼어도 그 시점의 판과 취소로 본다. 취소 진행은 "이미"의 PO-17, "아직"의 판 대체, 보내기에 성공한 PO-06 가운데 하나가 같은 transaction이나 그 전에 있어야 통과한다.

### 23.6 새 판의 내용

판을 저장할 때 다음을 모두 확인한다.

1. 차수가 `전달실패`이고 확정돼 있으며(`frozen_at`) 자체 출고가 아니다.
2. 파일은 `purpose='batch_export'`, `contains_pii=true`, `inspection_state='사용가능'`이고 파기되지 않았다.
3. 파일의 주문이 남은 발주 줄과 정확히 같고 1건 이상이다. 뒤에 온 주문은 여기서 거부된다. 확정한 차수에는 줄을 더할 수도 없다(`so_freeze_guard`).
4. 이행이 `발주대기`인데 취소가 `감지됨`인 주문, 이행이 `발주보류`나 `이행중단`인 주문이 없다.
5. 2판부터는 바로 앞 번호의 대체된 판을 잇고, 든 주문이 직전 판보다 적은 부분집합이다.
6. 2판부터는 빠진 주문마다 아래 **네 근거 가운데 하나**가 있다. 모두 아니면 거부한다.

| 6의 근거 | 조건 |
| --- | --- |
| 취소 | 그 발주 줄을 끝낸 취소와 이어진다(아래 표) |
| 멈춰야 할 재발송 | 앞 파일의 TRN-PO-33·34, 그때 유효한 교환 결과, 같은 transaction의 TRN-ORD-05와 줄 종료(§33.1) |
| 옮기거나 연결을 품(T277-206) | 그 줄이 직전 판의 `created_at`보다 뒤에 끝났고, 그 이행에 그 뒤 저장된 TRN-ORD-35·36·46·47 사건이 있다 |
| 다른 공급처로 옮김 | 그 줄이 직전 판의 `created_at`보다 뒤에 끝났고, 다음 가운데 하나다. ① 이행의 공급처가 발주서의 공급처와 다르다. 공급처가 비어 있는 것은 다른 공급처가 아니다. ② 같은 이행에 그 줄이 끝난 뒤 생긴 **다른 발주서**의 줄이 있다. A → B → A로 돌아온 주문이 여기에 든다 |

- 근거 판정은 함수 하나(`so_handoff_item_removed`)에 있다. 근거를 더할 때는 그 함수만 고친다. "아직 안 전했어요" 뒤 새 파일을 받기 전에 상품 연결을 풀거나 바꾸거나 공급처를 바꾼 주문도 빠진다(TRN-MAP-07·08, BR-025). T277-206이 직전 판 뒤에 저장된 그 이행의 TRN-ORD-35·36·46·47 사건을 근거로 더했다. 그래서 공급처가 그대로인 연결 변경도, 아직 다른 발주서에 실리지 않은 주문도 통과한다. 사건 없이 빠진 주문은 지금처럼 거부한다.
- TRN-PO-33·34는 취소만 본다(`so_handoff_removed_by_cancel`). "아직 안 전했어요"는 취소에 대한 답이기 때문이다.
- 옮긴 것을 보는 두 근거는 `po_lines.created_at`과 `ended_at`을 믿는다. 앱 역할은 두 값을 넣을 수 있다. 하나만 막아도 다른 값으로 돌아가므로 여기서는 막지 않는다. **앱은 `created_at`을 넣지 않고 기본값에 맡기며, `ended_at`에는 잠금 뒤 DB 시각을 쓴다.** 한 번 넣은 `ended_at`은 모든 차수에서 고정된다(§24.12). 처음 넣는 값은 지금보다 뒤이거나, 그 차수의 마지막 전달과 같거나 앞이거나, 그 차수의 첫 사건보다 앞이면 DB가 거부한다(§24.12). 그 사이의 틀린 시각과 아직 사건이 없는 차수의 지난 시각은 DB가 가리지 못하므로 앱이 지킨다.

**취소와 잇는 방법은 한 가지다.** 그 줄의 TRN-ORD-05 사건으로 잇는다. 새 열이나 표는 없다.

| 잇는 것 | 열 |
| --- | --- |
| 줄과 이행 | `state_events.fulfillment_id = po_lines.fulfillment_id`, `transition_id='TRN-ORD-05'` |
| 줄의 끝과 그 사건 | `po_lines.ended_at = state_events.occurred_at` |
| 그 사건과 취소 | 같은 `transaction_id`에 TRN-CAN-01이나 TRN-CAN-02 사건이 있고, 그 `claim_id`의 `claims.order_item_id`가 줄의 `order_item_id`와 같다 |
| 직전 판과의 앞뒤 | 그 ORD-05의 `occurred_at`이 직전 판의 `created_at`보다 뒤다 |

- 취소로 줄을 끝내는 transaction은 `ended_at`에 ORD-05의 `occurred_at`과 **같은 값**을 쓴다. 값은 잠금 뒤 DB 시각에서 한 번 얻는다. JS `Date`를 거치면 마이크로초가 잘려 같지 않게 되므로 SQL 값이나 문자열로 넘긴다.
- ORD-05를 쓰는 이유는 CAN-01과 CAN-02 두 경로에 모두 있고 `po_lines`와 같은 이행을 가리키기 때문이다. CAN-01의 `occurred_at`은 판매처의 취소 완료 시각일 수 있어 줄이 끝난 시각과 다르다.
- `transaction_id`는 `so_event_guard`가 실제 transaction과 같은지 확인하므로 나중에 지어낼 수 없다.
- PO-33과 PO-34도 같은 조건으로 빠진 주문을 확인한다. PO-34는 새 판이 없어 여기서만 확인된다. 이때는 ORD-05가 PO-33·34와 같은 transaction이어야 한다.

시각 비교만으로는 부족하다. 예전에 취소했다가 철회한 주문은 같은 이행에 ORD-05와 CAN-02 사건이 남아 있다. 그 주문을 빼려고 해도 지금 줄의 `ended_at`과 맞는 사건이 없고, 예전 사건의 시각을 `ended_at`에 넣어도 직전 판보다 앞이라 거부된다. 그 시각이 차수의 첫 사건보다도 앞이면 줄을 끝낼 때 바로 거부된다(§24.12).

한 번 끝낸 줄의 `ended_at`은 고치거나 비울 수 없다. 확정 전과 뒤, 전달 경로, 차수의 상태를 가리지 않고 `po_lines`의 `po_line_ended_once`가 23514로 거부한다(§24.12). 그래서 판을 저장한 뒤에 그 근거가 된 시각이 바뀌지 않는다.

### 23.7 잠금과 경합

모든 동작은 `so_lock_mutation_roots`로 **공급처 → 상품주문(UUID 오름차순) → 발주서** 순서로 잠그고 다시 읽는다(§12.1과 같은 순서). 발주서를 먼저 잠그면 교착이 날 수 있다. 취소 수집 worker도 같은 순서를 쓴다. 배정에서 공급처와 발주서를 알아낸 뒤 잠그고, 그 사이 배정이 바뀌었으면 처음부터 다시 한다. 답을 기다리는 주문의 취소는 `감지됨`에 둔다.

로그인한 요청은 이보다 먼저 인증이 `users`를 잠근다. 공급처의 답이나 worker처럼 대표 인증 없이 저장하는 쪽은 `users`를 잠그지 않고 commit 때 외래 키로만 확인한다. 인증의 잠금은 외래 키 검사와 부딪치지 않으므로 둘은 교착하지 않는다(T277-317, §35). 대표 인증 없이 저장하는 쪽이 상품주문을 잠근 뒤에 작업·기기·임대·명령을 새로 맡기면 다시 교착할 수 있다. 순서는 §35.6이다.

이미 있는 판을 다시 받을 때는 판 행만 `FOR SHARE`로 잠근다. 판을 만들 때는 위 순서로 잠근 뒤 자산을 잠근다. 판을 만드는 trigger는 발주서 행의 `updated_at`을 쓴다. 그래서 `REPEATABLE READ`로 먼저 시작한 "빼기"도 `40001`이 되고 받은 파일을 보지 못한 채 지나가지 않는다.

두 답과 PO-17은 화면에서 본 발주서의 `mutation_revision`을, CAN-24·47과 RET-18은 클레임 쪽 판을 전제로 받는다. 진 쪽은 `40001`이고 API의 412 `VERSION_CONFLICT`에 해당한다.

CAN-24·47이 앞 잠금을 빠뜨리고 클레임의 판부터 올리면, 이행을 먼저 옮긴 답·철회·거부와 교착(`40P01`)한다(§23.13).

| 짝(먼저 끝난 쪽 → 뒤) | 뒤의 결과 |
| --- | --- |
| 전달함 → 전달함 | 같은 멱등 키는 기존 결과를 재생한다. 다른 키는 `40001`이다. 기록은 한 줄이다 |
| "이미" ↔ "아직" | 먼저 한 답만 남고 뒤는 `40001` |
| 취소 감지 → 전달함 | `40001`. 화면을 다시 읽으면 물음이 보인다 |
| 전달함 → 취소 감지 | 감지는 성공하고 ORD-12와 CAN-23으로 이어진다 |
| 취소 감지 → 처음 받기 | 그 주문이 빠진 파일을 만든다 |
| 처음 받기 → 취소 감지 | 묻는 중이 된다 |
| 처음 받기 → 처음 받기 | 판은 하나고 받은 기록은 두 줄이다 |
| 대체 → 예전 판 받기 | `23514` `handoff_file_superseded` |
| 예전 판 받기 → 대체 | 둘 다 성공한다. 예전 판을 받은 기록이 남는다 |
| 고객 철회 → 답 | `40001`. 물음이 사라진다 |
| "아직" → 고객 철회 | TRN-CAN-18로 처리한다 |
| "이미" → 고객 철회나 판매처 거부 | 출고 중지 요청을 전하기 전이면 TRN-CAN-37(거부는 TRN-CAN-35)과 TRN-ORD-30으로 `발주전송됨`이 된다. 전한 뒤면 `출고확인중`에서의 전이를 쓴다 |
| 묻는 중 → 판매처 거부 | TRN-CAN-32. 물음이 사라지고 같은 판으로 전달함을 누른다 |
| 처음 받기 → 빼기(TRN-PO-39) | 빼기를 거부한다 |
| 빼기 → 처음 받기 | 판을 만들지 못한다 |
| 닫기 → 새 주문 넣기 | 어느 전이로 닫혔든 `23514`. 줄은 "취소된 차수에 발주 줄을 넣을 수 없음", 배정은 "취소된 차수에 배정을 넣을 수 없음"이다. 확정한 차수의 줄은 `so_freeze_guard`가 먼저 거부한다. 다른 차수에서 옮겨 넣는 것도 같다 |
| 새 주문 넣기 → 닫기(TRN-PO-05·38·39, 일정 변경의 41) | 닫기가 `23514`("남은 발주 줄이 있는 차수는 취소할 수 없음" 또는 "배정이 남은 차수는 취소할 수 없음"). 다시 읽어 새 주문까지 옮긴 뒤 닫는다 |
| 새 주문 넣기 → TRN-PO-35·36 | 남은 줄이 있어 `23514`("보낼 상품주문이 하나도 없는 차수만 시스템이 취소"). 배정만 남았으면 "배정이 남은 차수는 취소할 수 없음"이다 |
| 공급처를 바꿔 옮기기 ↔ 보내기·파일 받기·보류 해제·대체 공급처 지정 | §27.6.1의 경합 표 |
| 확정 → 그 차수의 줄 옮기기 | `23514`("전송 확정 차수의 발주 줄을 다른 차수로 옮길 수 없음"). 주문을 옮기는 방법은 §24.11에 하나로 적었다 |
| 줄 옮기기 → 확정 | 둘 다 성공한다. 옮긴 뒤의 목록으로 확정한다 |
| 취소 감지 → TRN-PO-08 | PO-08을 거부한다 |
| TRN-PO-08 → 취소 감지 | 감지는 성공하고 취소는 `감지됨`에 남는다. ORD-05와 취소 진행은 거부한다. 보내기에 성공하면 출고 중지로 가고 실패하면 묻는 중이 된다(§23.5) |
| 보내기 시작·결과 기록 ↔ 보류·빼기·취소 진행 | §31.5의 표 |

닫힌 차수에 넣는 것과 주문을 남긴 채 닫는 것은 T277-176부터 DB가 막는다(§24.11). 줄과 배정의 검사는 `z_mutation_lock`(T277-226 전에는 `z_mutation_propagate`, §12.1)이 옛 차수와 새 차수를 잠근 뒤에 돌아 새 잠금을 잡지 않는다. 그래서 앱이 먼저 잠그지 않아도 뒤에 온 쪽은 앞쪽이 끝나기를 기다렸다가 앞 결과로 판정한다. `REPEATABLE READ`면 진 쪽은 `40001`이다. 서버는 그래도 위 순서로 잠그고 상태와 남은 줄을 다시 읽는다. 거부는 마지막 방어이고 화면의 답이 아니다.

**줄을 넣거나 옮기는 쪽도 공급처부터 잠근다.** 상품주문부터 잠그고 줄을 넣거나 옮기면, 공급처부터 잠근 닫기·확정이 상품주문이나 차수를 기다리는 동안 앞쪽의 commit이 공급처를 기다려 교착(`40P01`)이 난다. T277-176 전부터 같다(적용 앞 판에서도 같은 순서로 재현했다). 정한 순서를 지키면 0건이다.

### 23.8 TRN-PO-07의 이유

TRN-PO-07 사건의 `state_events.reason_code`에 다음 셋 가운데 하나를 적는다. `channel_snapshot` 값의 뜻은 T277-140이 정한다.

| `reason_code` | 뜻 | 자동 전환의 전송 실패로 세는가 |
| --- | --- | --- |
| `manual_handoff` | 미가입 공급처라 판매자가 파일로 전할 차례다. 실패가 아니다 | 아니오 |
| `post_failed` | 연결 차수를 활성 연결로 게시하려다 실패했다. 첫 게시도 포함한다 | 예(§19.27.2) |
| `link_inactive` | 연결 차수로 확정했는데 보내기 전에 연결이 끊겼다 | 아니오. 연결을 회수하면 자격과 횟수를 물려주지 않는다(BR-022) |

**묻는 중에는 연결이 생겨도 먼저 답한다(R237의 4).** 그 뒤 연결로 다시 보내는 것은 허용한다. **아직 정하지 않은 것:** `manual`로 확정한 차수를 연결로 다시 보낼 때 적을 전달 경로 값과, 그 실패를 자동 전환의 전송 실패로 세는 조건이다. 그 저장을 여는 작업(T277-155)이 시작 전에 정한다.

`reason_code`에는 값 CHECK가 없다. 이 값을 적는 것은 앱이 지킨다. `manual` 차수에 `manual_handoff`를, 연결 차수에 나머지 둘을 적는 것도 같다. 실패 횟수는 `to_state='전달실패'`가 아니라 `transition_id='TRN-PO-07'`로 센다. PO-33도 `to_state`가 `전달실패`이기 때문이다.

### 23.9 확정한 차수와 공급처 양식

T277-157 전의 `so_template_binding_guard`는 확정한 차수를 고칠 때마다 공급처의 **현재** 양식판을 읽었다. 양식 없이 확정한 차수는 나중에 공급처가 양식을 등록하는 순간부터 모든 UPDATE가 `23514`로 막혔다. 전달함과 취소 감지도 함께 막혔다.

**고친 것:** 확정한 차수는 뒤에 등록하거나 고친 양식의 영향을 받지 않는다.

- `purchase_orders`: 이미 확정한 행(`OLD.frozen_at`이 있음)의 UPDATE는 `template_snapshot_id`가 그대로인지만 보고 통과한다. 공급처의 현재 양식판은 읽지 않는다. 공급처, 예정 시각, `template_revision`, `frozen_at`은 `so_snapshot_immutable`이 이미 고정한다. 확정하는 순간의 검사는 그대로다.
- `batch_preview_assets`: 확정한 차수는 공급처의 현재 양식판 대신 그 차수의 `template_snapshot_id`로 양식이 있는지 판단한다.

기본 양식도 항상 snapshot을 만드는 것으로 대신하지 않는다. 양식 snapshot이 있는 발주서는 지금 5년 기록 파기가 `23503`으로 막힌다(`batch_template_line_snapshots`가 `po_lines`를 참조한다, T277-158). 기본 양식까지 snapshot을 만들면 이 문제가 모든 발주서로 넓어진다.

### 23.10 보존과 세기

**보존.** 새 기간을 만들지 않고 §9의 규칙을 따른다.

| 때 | 남는 것 | 다시 받기 |
| --- | --- | --- |
| 대체된 뒤 | 판, 받은 기록, 원본 | 거부(대체됨) |
| 원본 파기 뒤 | 판 번호, 받은 시각과 사람, 든 상품주문 ID, 내용 hash | 거부(보관 기간 지남) |
| 5년 뒤 | 차수, 판, 받은 기록은 없음. 자산 행은 판이 하나면 함께 지운다. 판이 둘 이상이면 남을 수 있다(아래) | 해당 없음 |

원본은 든 주문의 가림 기한 가운데 가장 이른 때 파기하고 다시 만들지 않는다. 새 표에는 수취인 정보가 없다. 판매자가 자기 컴퓨터에 받아 둔 파일은 지울 수 없다.

**판이 둘 이상인 차수의 자산 행.** 5년 기록 파기는 상품주문마다 따로 돌고, 지우는 순서에 따라 결과가 다르다. 1판 {X, Y}에서 X를 빼 2판 {Y}를 만든 차수에서 X를 먼저 파기하면 모두 지워진다. Y를 먼저 파기하면 차수, 판, 받은 기록은 마지막에 모두 지워지지만 **2판의 `file_assets` 행이 남는다.** 남는 것은 내용 hash 같은 메타데이터다. 원본 객체는 이미 지워져 `object_key`가 NULL이고, 든 상품주문을 잇는 행도 없다. 이 판에서는 고치지 않았다. 고치는 일은 T277-213이다.

**두 번 세지 않는 조건.** 보낼 발주는 발주서 하나가 한 건이다. 묻는 중에도 할 일의 `action_key`를 바꾸지 않고, 묻는 중인지와 취소 건수는 읽을 때 붙인다. **답을 기다리는 취소(§23.5)는 취소 할 일로 따로 담지 않는다.** 보내는 중에 감지된 취소도 처음에는 담지 않는다. 결과를 모르는 채 정한 때가 되면 할 일 "취소 확인" 한 건으로 담는다(BR-005·TRN-CAN-46, 만드는 때와 저장은 §31.6). 이미 `발주전송됨`인 주문의 취소는 조건에 들지 않으므로 평소대로 센다. 오늘 차수의 모집단(§18.4)은 T277-140이 고친다.

**주문 수와 내용.** 보낼 발주의 주문 수와 내용은 남은 발주 줄로 센다. 오늘 보낸 발주의 주문 수는 스냅샷 기준일(한국 시간)에 그 발주서로 전달된 줄로 세고, 전달된 뒤에 끝나도 줄이지 않는다(R301·R303). 그래서 홈 스냅샷에는 이 두 가지 줄만 넣는다. 어제까지 전달됐고 지금 `전달실패`인 차수에는 남은 줄만 넣는다. 확정한 뒤 전달 전에 끝난 줄은 어느 쪽도 아니다. 세는 법은 §24.12다.

### 23.11 정해진 것과 남은 것

R237의 다섯은 모두 답이 왔다.

| 물은 것 | 답 | 자리 |
| --- | --- | --- |
| 주문이 모두 빠진 발주서 | 시스템이 끝낸다. TRN-PO-35·36 | §23.2 |
| 묻는 중의 판매처 거부 | 철회와 같다. TRN-CAN-32. 다른 단계의 거부는 TRN-CAN-33~36 | §23.5 |
| "이미" 뒤 중지 요청을 전하기 전의 철회 | TRN-CAN-37과 TRN-ORD-30 | §23.7 |
| 묻는 중에 생긴 연결 | 먼저 답한다. DB가 막는다 | §23.5 |
| 새 파일의 주소 | 지금 주소 | §23.4 |

중지 요청을 이미 전한 뒤에 철회나 거부가 오면 "다시 보내 달라고 알리기" 할 일을 만든다. 홈 스냅샷의 저장은 T277-286이 더했다(§30.11). 받은 파일의 주문에 온 반품·교환은 R243이 정했다(§23.5).

**남은 것:** "아직 안 전했어요" 뒤에 상품 연결을 풀거나 바꿔 빠진 주문의 새 판이다. 기획은 정했고 전이의 저장이 없다. 지금은 새 판을 거부한다(§23.6). `manual`로 확정한 차수를 연결로 다시 보낼 때의 값은 §23.8에 있다. 받은 파일에 든 재발송 건의 교환이 승인 뒤 다른 결과가 된 때는 값만 적고, "아직 안 전했어요"의 저장은 T277-304가 맡는다(§32.4).

### 23.12 구현과 시험 (T277-157)

**적용할 때의 잠금.** 앱보다 먼저 적용한다. 행이 쌓인 표를 훑는 일을 앞에 두고, 새 표와 FK는 그 뒤에 만든다. 새 표를 먼저 만들면 FK가 판매자·차수·사건·파일의 쓰기를 막은 채 색인을 만들게 된다. 시간은 `delivery_attempts`와 `fulfillment_runs`에 각각 30만 행을 넣고 네 번 잰 중앙값(최소~최대)이다.

| 표 | 잠금 | 잡는 때와 시간 |
| --- | --- | --- |
| `delivery_attempts` | ACCESS EXCLUSIVE(읽기도 막음) | 처음부터 commit까지 1,013 ms(560~1,170). 색인 둘을 만들고 CHECK를 확인한다 |
| `fulfillment_runs` | ACCESS EXCLUSIVE(읽기도 막음) | 그다음부터 commit까지 203 ms(153~658). CHECK를 확인하며 한 번 훑는다 |
| `claims`, `purchase_orders`, `state_events`, `asset_order_items`와 새 표의 FK가 가리키는 `sellers`, `file_assets` | SHARE ROW EXCLUSIVE(쓰기만 막음) | 마지막 116 ms(89~420). 표를 먼저 만들던 순서에서는 532 ms(371~749)였다 |

`lock_timeout`은 5초이고 실패하면 적용된 것 없이 되돌아가므로 다시 실행한다. 여러 표를 차례로 잠그므로 그 표들에 함께 쓰는 요청과 교착이 날 수 있다. 쓰는 요청이 적은 때 실행한다.

**기존 자료 이관은 없다.** 옛 `delivery_attempts` 행의 새 열과 옛 이행의 `confirmation_wait_until`은 NULL이다. 되돌리기는 아래가 하나도 없을 때만 한다. 하나라도 있으면 `55000`으로 거부하고 앞으로 고치는 migration을 쓴다.

- 판, 받은 기록, 새 열이 찬 전달함 기록, 새 전이 열넷의 사건
- `confirmation_wait_until`의 값
- 확인 회신이 없는 줄이 있는 확인완료 차수. 앞 판의 함수는 모든 줄에 회신을 요구하므로 되돌리면 그 차수를 더 고칠 수 없다

**확인완료 검사(`so_batch_facts`)를 고쳤다.** 앞 판은 `confirmed_at`이 있는 차수의 모든 `po_lines`에 확인 회신을 요구했다. 제외된 줄과 끝난 줄도 `po_lines`에 남으므로, 줄을 뺀 확정 차수와 품절이 섞인 차수의 `확인완료`가 모두 막혔다(`전체 명시 발주 확인 근거 누락`).

확인완료의 조건은 §19.29.1의 셈이다. 기다리는 줄이 0건이고 확인이나 송장이 1건 이상이어야 하며, `공급사확인`인 줄에는 확인 회신이 있어야 한다. **전달된 뒤 품절이나 출고 중지로 끝난 줄에는 확인 회신을 요구하지 않는다.** 셈은 **공급처에 전달된 줄**만 본다. 다음 둘은 전달된 적이 없으므로 빼고 센다.

- 확정할 때 제외된 줄. §23.1의 남은 발주 줄과 같은 조건으로 본다.
- 전달 전에 취소나 공급처 변경으로 끝난 줄.

`ended_at`이 찬 줄은 까닭과 상관없이 세지 않는다. 전달 뒤 대체 공급처로 옮겨 끝난 줄도 이 차수의 답을 기다리지 않고, 새 차수에서 온 확인을 이 차수의 확인으로 세면 안 되기 때문이다. 품절이나 출고 중지로 답한 줄은 줄이 끝나지 않고 이행의 상태가 그것을 말한다. 셈은 `so_batch_answer_counts(판매자, 차수)` 하나에 있고 앱도 이것을 부른다. 이행이 `이행중단`이나 `수취인가림`이면 송장 기록이 있을 때만 송장으로 센다.

줄의 지금 상태는 확인완료 뒤에도 바뀐다. 그래서 셈은 TRN-PO-11·13 사건이 있는 transaction에서만 검사한다. 그 뒤의 UPDATE에서는 `confirmed_at`이 처음 사건의 시각이고 바뀌지 않는 것만 본다.

§19.26.1도 같은 함수를 바꾼다(`trade_replies`의 `confirm`과 `can_ship`을 확인 회신으로 인정). 뒤에 들어가는 migration은 두 변경을 모두 담는다.

**전달과 확인의 시각 검사(`so_read_deadline_event`)를 고쳤다.** 앞 판은 `전달됨`으로 가는 모든 사건과 모든 TRN-PO-11·13을 처음 전달과 처음 확인으로 봤다. 그래서 되돌아온 전달과 두 번째 확인이 막혔다. 앞 판을 격리 PG17.12에서 확인한 것은 다음과 같다(2026-12-24).

| 넣은 것 | 막는 함수와 문구(`23514`) |
| --- | --- |
| TRN-PO-37·40, 실제 시각 | `so_read_deadline_event`: `전달 종결 사건의 원 시각/시도 기록 필요` |
| 같은 것, `delivered_at`과 근거 사건도 새 값 | `so_batch_facts`: `유효 전달 사건/시각 불일치` |
| 두 번째 TRN-PO-11·13, 실제 시각 | `so_read_deadline_event`: `전체 확인 사건의 최초 시각 기록 필요` |
| 같은 것, `confirmed_at`도 새 값 | `so_batch_facts`: `최초 전체 확인 시각 불변` |
| TRN-PO-37·40에 처음 전달 시각을 거짓으로 넣고 근거 사건도 바꿈, 두 번째 TRN-PO-11·13에 처음 확인 시각을 거짓으로 넣음 | **막지 않음** |

두 번째 확인은 TRN-PO-40이 저장돼야 생기므로 그 예외만 둔 시험용 함수에서 봤다. T277-157은 이렇게 바꿨다.

- TRN-PO-37·40은 처음 전달 검사에서 뺀다. 대신 `system` 사건이고 `occurred_at`이 `delivered_at`보다 늦어야 하며, §23.2의 셈 조건을 본다.
- 앞선 TRN-PO-11·13 사건이 있는 차수의 TRN-PO-11·13은 처음 확인 검사에서 뺀다. 대신 `occurred_at`이 `confirmed_at`보다 늦어야 한다.
- `delivered_at`, `confirmed_at`, 전달 근거 사건은 처음 값 그대로 두고, `occurred_at`에는 실제 시각을 넣는다.

**자동 발주 평가(T277-115)가 쓸 조건.** 다시 기다린 줄 때문에만 생긴 무응답은 오류로 세지 않고, 두 번째 확인완료는 무오류로 두 번 세지 않는다(R263의 2). 새 열 없이 사건으로 가른다. 아래 두 조회는 차수 하나(`$1`)의 사건을 순서대로 내고, 시험이 이 문서에서 그대로 읽어 돌린다. 평가의 집계 표는 T277-115가 만든다.

TRN-PO-12마다: 그때 기다리던 줄 가운데 처음 전달부터 계속 기다린 줄이 있으면 `error`가 참이다. 줄의 마지막 사건이 TRN-ORD-08이면 처음부터, TRN-ORD-29·30이면 다시 기다린 줄이다.

<!-- sql:handoff-late-answer -->
```sql
SELECT EXISTS(SELECT 1 FROM po_lines l CROSS JOIN LATERAL (
   SELECT f.transition_id,f.to_state FROM state_events f WHERE f.seller_id=l.seller_id AND f.fulfillment_id=l.fulfillment_id AND f.occurred_at<=e.occurred_at ORDER BY f.aggregate_version DESC LIMIT 1) w
  WHERE l.seller_id=e.seller_id AND l.batch_id=e.batch_id AND (l.ended_at IS NULL OR l.ended_at>e.occurred_at)
   AND w.to_state='발주전송됨' AND w.transition_id='TRN-ORD-08') AS error
FROM state_events e WHERE e.batch_id=$1 AND e.transition_id='TRN-PO-12' ORDER BY e.aggregate_version
```

TRN-PO-11·13마다: 앞선 확인완료가 있으면 `repeated`가 참이다.

<!-- sql:handoff-repeated-confirmation -->
```sql
SELECT EXISTS(SELECT 1 FROM state_events f WHERE f.seller_id=e.seller_id AND f.batch_id=e.batch_id
  AND f.transition_id IN ('TRN-PO-11','TRN-PO-13') AND f.aggregate_version<e.aggregate_version) AS repeated
FROM state_events e WHERE e.batch_id=$1 AND e.transition_id IN ('TRN-PO-11','TRN-PO-13') ORDER BY e.aggregate_version
```

**시험(격리 PG17.12, 2026-12-24).** 아래 표의 묶음을 실제 migration으로 돌렸고 모두 통과했다. 거부는 SQLSTATE와 거부한 함수나 제약, 문구까지 견줬다.

| 명령(`packages/db/scripts`) | 보는 것 |
| --- | --- |
| `verify-manual-handoff.ts` | 판, 받은 기록, 빠진 주문의 두 근거, 두 답, 전달함, 양식, 이유 값, 권한과 판매자 격리, 원본 파기와 판이 하나인 차수의 5년 파기 |
| `verify-manual-handoff-cancel.ts` | 묻는 중, 다시 보내기, 보내는 중의 취소, 반품·교환, PO-35·36, 빼기, CAN-32~37, 새 전이 열넷마다 다섯 행위자, 상태가 그대로인 PO-33의 판과 사건 |
| `verify-manual-handoff-confirmation.ts` | 확인완료의 셈, 되돌아온 전달과 두 번째 확인, 확인 기한(§27.7의 표)과 그 경계(기한이나 기다리기 시작한 때와 정확히 같은 시각, 1마이크로초 뒤), 위의 두 조회 |
| `verify-manual-handoff-concurrency.ts` | §23.7의 표를 앱 역할의 두 세션으로(넣기·닫기·확정·줄 옮기기는 `verify-dispatch-freeze-concurrency.ts`가 본다, §24.11). 뒤쪽이 앞쪽을 기다리는 것을 확인한 뒤 commit했다. 여섯 연결을 섞어 돌려 교착 0건 |
| `verify-manual-handoff-upgrade.ts` | 직전 판의 자료 보존, 되돌리기와 다시 올리기의 구조 같음, 되돌리기 거부 19가지 |

| 묶음 | 시험 |
| --- | --- |
| 이관 | 빈 DB 구축, 직전 판 upgrade, 빈 상태의 되돌리기, 자료가 있을 때 되돌리기 거부 |
| 판 | §23.6의 조건마다 거부, 내려준 파일의 내용·소속 변경 거부, 다시 받기 뒤 `mutation_revision` 그대로, 대체와 파기의 거부 이름 구분 |
| 빠진 주문 | 예전에 취소했다가 철회한 주문을 빼면 거부(예전 사건의 시각을 `ended_at`에 넣은 경우 포함), 취소 없이 끝낸 줄 거부, CAN-01 경로와 CAN-02 경로, 답 뒤에 더 들어온 취소, PO-34에서도 같은 거부, 마이크로초가 잘린 `ended_at` 거부, 앞 판을 받은 때와 같은 시각에 끝난 줄은 거부하고 1마이크로초 뒤면 통과 |
| 확인완료 | 제외된 줄과 전달 전에 취소로 끝난 줄이 있어도 됨, 되살린 줄이 답을 기다리면 거부, 전달 뒤 품절이나 출고 중지로 끝난 줄에는 회신이 없어도 됨, `공급사확인`인 줄에 확인 회신이 없으면 거부, 확인이나 송장이 0건이면 거부, 송장 뒤 취소 완료와 중지함 뒤 취소 완료(§19.29.9의 7b), 확인완료 뒤 확인한 줄이 취소돼도 차수의 다른 UPDATE가 막히지 않음, 양식 snapshot이 있는 차수와 없는 차수 |
| 되돌아온 전달과 두 번째 확인 | TRN-PO-37·40과 두 번째 TRN-PO-11·13이 실제 시각으로 저장되고 `delivered_at`·`confirmed_at`이 처음 값 그대로. **`occurred_at`에 처음 시각을 거짓으로 넣은 TRN-PO-37·40과 두 번째 TRN-PO-11·13은 거부.** 처음 확인의 시각이 `confirmed_at`과 다르면 지금처럼 거부 |
| 묻는 중 | 답을 기다리는 취소의 조건과 `전달실패`를 하나씩 뺀 경우, 전달됨 → 무응답 → 다시 보내기 → 전달실패 뒤의 취소가 CAN-23으로 감, 전달됨 → 한 주문이 TRN-ORD-18로 `발주대기` → 무응답 → 다시 보내기 실패 → 그 주문의 취소 감지에서 묻지 않고 PO-08도 막지 않음, 한 transaction에 여러 단계를 넣어 검사를 피하는 경우의 거부 |
| TRN-PO-08 | 묻는 중 거부, 묻지 않을 때 통과, 취소 감지와의 두 세션 경합 |
| 다시 보내는 중의 취소 | `전송중`에 감지된 취소의 ORD-05·CAN-01·CAN-02 거부와 CAN-17 통과, 보내기 성공 뒤 CAN-03과 CAN-20, 실패 뒤 묻는 중, 전달된 뒤 TRN-ORD-18로 돌아간 주문의 취소는 막지 않음, ORD-05를 시도하지 않은 수집은 클레임이 저장됨, 취소 할 일로 따로 담지 않음 |
| 전달함 | PO-17·CAN-24·RET-18의 1:1, 사람·시각 불일치 거부, 수정 거부, 파일 판이 있는 차수의 PO-25 거부 |
| 양식 | 양식 없이 확정한 차수에 양식을 등록하거나 고친 뒤 전달함, 취소 감지, 두 답이 됨. 확정하는 순간의 기존 거부는 그대로 |
| 경합 | §23.7의 표 전부(넣기·닫기·확정·줄 옮기기는 §24.11의 시험), 정해진 순서에서 교착 없음 |
| 이유 값 | `manual`과 `trade_link` 차수의 PO-07 구분. 집계 시험은 T277-115가 맡는다(§19.27.10) |
| 보존 | 원본 파기 뒤 남는 것, 판이 하나인 차수의 5년 기록 파기, 판매자 격리 |
| 성능 | 주문 수집을 대량으로 돌린 시간을 적용 앞뒤로 재고 실행 계획을 적는다 |

**시간(격리 PG17.12, 2026-12-24, 1분 부하 7.0~13.3).** 앞뒤를 번갈아 네 번씩 쟀다. 값은 ms의 중앙값(최소~최대)이다. 세 판 모두 `20261224060000_seller_home_visits.sql`(§28)이 들어오기 전의 main에 이 판을 더하거나 뺀 것이라 서로 견줄 수 있다. 지금 판의 값은 그 아래 표에 있다.

| 한 일 | 자체 출고 빈틈 판(`20261224050000`) 전 | 직전 판 | 이 판 |
| --- | --- | --- | --- |
| 주문 5,000건 수집(commit 포함) | 18,467(17,647~22,848) | 18,656(17,943~19,324) | 18,679(18,362~19,538) |
| 그 가운데 commit | 11,328(10,916~13,375) | 11,362(10,912~11,675) | 11,257(11,119~11,632) |
| 한 차수에 발주 줄 5,000개 INSERT | 5,552(5,254~6,143) | 6,177(5,541~6,690) | 5,825(5,581~5,933) |
| 그 commit | 1,792(1,723~1,950) | 1,750(1,686~1,842) | 1,779(1,747~1,881) |

최종 migration을 §28의 색인과 §25.9의 판이 있는 main 위에서 다시 쟀다. 앞뒤를 번갈아 일곱 번씩, 1분 부하 9.1~21.5였다. 같은 컴퓨터의 다른 일 때문에 최댓값이 튄다. 표의 "직전 판"은 잴 때의 직전 판이다. 그 뒤에 들어온 `20261224075000`·`20261224075100`(§24.10·§27.8)과 합친 상태에서는 다시 재지 않았다.

| 한 일 | 직전 판(`20261224070000`) | 이 판 |
| --- | --- | --- |
| 주문 5,000건 수집(commit 포함) | 19,957(18,125~27,579) | 19,943(18,231~38,899) |
| 한 차수에 발주 줄 5,000개 INSERT | 6,474(5,662~10,023) | 6,139(5,748~10,845) |
| 그 commit | 1,778(1,707~2,755) | 1,942(1,708~2,282) |

두 번 모두 수집의 중앙값은 직전 판과 0.1% 차이로 흔들림 안이다. 수집이 남기는 사건은 `handoff_event` 트리거의 WHEN에 걸리지 않아 검사 함수가 돌지 않는다.

**실행 계획.** 줄 5,000개인 차수 하나만 있는 DB에서 봤다. `so_batch_answer_counts`는 발주 줄과 이행을 hash join으로 한 번씩 읽어 5.6 ms, `so_handoff_open_items`는 발주 줄을 한 번 읽어 3.8 ms다. 표의 행이 모두 그 차수의 것이라 순차 읽기를 골랐다. 여러 판매자의 자료가 쌓인 큰 표에서의 계획은 재지 않았다.

**줄 5,000개인 차수의 동작(이 판에서만 네 번, 1분 부하 11~18, 최소~최대).** "아직 안 전했어요"는 0.24~0.52초, 취소 감지의 저장은 4~11 ms다. 그 앞의 `asset_order_items` 5,000줄 INSERT가 처음 파일은 1.0~2.1초, 새 파일은 2.4~4.9초이고 줄 수의 제곱에 가깝게 는다. 이 판 전부터 있던 `so_asset_membership_guard`의 존재 확인 때문이다. 그 트리거를 끄면 약 0.23초다. 이 판에서는 고치지 않았다.

### 23.13 기한이 지난 뒤의 "전달함" (TRN-CAN-47, T277-286)

`20261228010000_late_delivery.sql`. "전달함"을 누르지 않은 채 기한이 지나면 취소는 TRN-CAN-27로 `판매자확인필요`가 된다. 그 뒤에 전하고 누른 것을 한 번 받는다(R416). 상태는 그대로이고 클레임의 판이 하나 오른다. 새 기한은 없다.

**남는 것.** `state_events` 한 줄(누른 대표와 시각)과 `delivery_attempts`의 표시 한 줄이다. TRN-CAN-24와 같은 모양이고 `handoff_file_id`는 NULL이다. 표시를 저장하면 상품주문의 판도 오른다.

| DB가 거부하는 것(commit 때) | 보는 곳 |
| --- | --- |
| 바로 앞 판의 사건이 TRN-CAN-27이 아님: 두 번째 누름, TRN-CAN-06·28로 온 취소 | `so_late_delivery_guard`(새 함수, trigger `late_delivery`) |
| 표시가 없거나 사람·시각·클레임이 사건과 다름, 대표가 아님, 시각이 `-infinity` | 위와 같음. 표시 쪽은 `so_handoff_mark_guard`의 목록에 이 전이를 더했다 |
| 검사를 `IMMEDIATE`로 당기고 판을 올리기 전에 사건을 씀 | 위와 같음 |
| 다른 상태에서 누름, 판을 하나가 아니게 올림, 다른 판매자 | 전부터 있던 전이 표, `so_state_change_guard`, RLS와 FK |

앞 판의 사건만 보면 되는 까닭은 이렇다. 판이 오를 때마다 사건이 있어야 하고(`so_state_event_required`) 한 판에는 사건이 하나다(`state_event_version_once`). `판매자확인필요`에서 상태를 두고 판만 올리는 전이는 이것뿐이라, 앞 판의 사건이 곧 이 상태로 옮긴 마지막 사건이다. **같은 상태에 남는 전이를 더하는 작업은 이 조건을 다시 봐야 한다.**

**판매자가 전할 발주인지**는 DB가 TRN-CAN-27로 가린다. TRN-CAN-27은 `판매자전달대기`에서만 오고, 그 상태에는 판매자가 전할 발주만 들어간다(TRN-CAN-23, 자체 출고는 `so_self_dispatch_guard`가 거부). 기획의 전이 문장은 "미가입 공급처"라고 적지만 BR-024와 계약(`notifyPath`)은 **전한 길**로 가른다. 지금 연결된 공급처라도 파일로 전한 발주면 판매자가 알린다. 그래서 `suppliers`의 종류나 연결을 보지 않는다. 연결로 올린 발주를 담을 표(`trade_link_batches`·`trade_links`)는 T277-144가 만든다. 그 전에는 연결로 올린 발주가 없으므로 모두 판매자가 전한다. 길을 고르는 일은 TRN-CAN-23을 쓰는 서버의 몫이다.

**두 세션.** 서버는 `so_lock_mutation_roots`로 상품주문을 **반드시 먼저 잠근다**(§23.7). 이 순서를 지켜도 인증의 `users` 잠금과 공급처의 송장 저장이 교착하던 것은 T277-317이 없앴다(§35). 잠그면 교착이 없고 결과가 아래 표와 같다.

먼저 잠그지 않으면 교착할 수 있다. A가 이행을 옮기고(예: TRN-ORD-30), B가 "전달함"의 클레임 판부터 올리고, A가 클레임을 옮기면(예: TRN-CAN-30) 둘이 상품주문과 클레임을 엇갈려 기다려 한쪽이 `40P01`로 끊긴다. 답(TRN-CAN-07·08)과 거부(36)도 같다. 끊긴 쪽은 통째로 되돌아가므로 자료는 한쪽 것만 온전히 남는다. TRN-CAN-24도 같다.

| 먼저 끝난 쪽 → 뒤 | READ COMMITTED | REPEATABLE READ |
| --- | --- | --- |
| 전달함 → 전달함 | `23514`. 기록은 한 줄이다 | `40001` |
| 전달함 → 답(TRN-CAN-07·08), 철회(30), 거부(36) | 저장된다. 표시가 남은 채 다음 상태로 간다 | `40001`. 다시 읽고 저장한다 |
| 답, 철회, 거부 → 전달함 | 앞 상태가 아니라 고칠 행이 없다 | `40001` |

**서버가 할 일.** 화면이 본 클레임의 판으로 CAS한다. 멱등 키가 같으면 앞 결과를 재생한다. 두 번째 누름을 DB 오류로 알리지 않고 먼저 사건을 읽어 답한다. TRN-CAN-07·08·29·30·36은 누르지 않아도 전과 같이 된다.

**멈춘 상태를 세는 곳은 DB에 없다.** 공급처가 멈춘 상태인지(`supplierStopped`)를 정하는 함수나 열이 없다. `so_cancel_after_stop`은 이행중단 뒤의 취소를 가리는 다른 함수다. 서버가 이행마다 그 이행의 마지막 TRN-ORD-08 뒤에 저장된 사건만 `recorded_at` 순서로 센다(계약 `withinRun`). 앞 공급처나 앞 발주의 멈춤을 대체 공급처와 교환 재발송에 이어 세지 않는다. 늦은 전달함의 사건은 클레임에 달리므로, 그 클레임이 멈춘 이행의 것인지까지 함께 본다. 그 시험은 셈을 만드는 서버 작업이 맡는다.

**올리기와 되돌리기.** `state_events`에 trigger를 더하는 동안 그 표의 쓰기가 잠시 막힌다. 훑는 표는 없다. TRN-CAN-47의 사건이 하나라도 있으면 되돌리기를 55000으로 거부한다. 앞 판의 전이 표로는 그 사건을 읽을 수 없기 때문이다. 5년 기록 파기는 이 사건과 표시가 있어도 된다. 시험은 `verify-claim-followup.ts` LD01~LD06, `verify-claim-followup-concurrency.ts`, `verify-claim-followup-upgrade.ts`다.

## 24. 차수 고정 값, 자체 출고 전이, 보낼 발주 할 일 (T277-140)

### 24.1 입력과 결정

기획 원문은 [SERVICE_SPEC](../SERVICE_SPEC.md)의 BR-008, "보낼 발주의 셈"(DEC-046), TRN-PO-30, TRN-ORD-37~39, TRN-CAN-28~30이다(기획 PR #164·#166·#167). 기준 main은 `67510eb`이고 migration은 `20261224020000_self_dispatch.sql`이다. 새 표·인덱스·권한은 없다. 새 함수 두 개는 trigger로만 돌고 어떤 앱 역할도 직접 실행할 수 없다.

T277-159가 자체 출고 차수가 보내기와 공급사 취소 확인으로 새던 길을 막았다. migration은 `20261224050000_self_dispatch_guard.sql`이다. 새 표·열·인덱스·권한은 없고, 새 함수 세 개도 앱 역할이 직접 실행할 수 없다. 아래는 이 판의 규칙이다.

| 갈림길 | 고른 안 | 고르지 않은 안과 이유 |
| --- | --- | --- |
| snapshot의 전달 경로를 채우는 쪽 | 비우면 DB가 원본으로 채우고, 넣은 값이 다르면 거부 | NOT NULL로 두는 안: migration이 먼저 나가므로 이 열을 모르는 지금 서버의 홈 저장이 모두 실패한다. 비워 두는 안: 새 snapshot의 "확인 안 됨"이 옛 서버 때문인지 가릴 수 없다 |
| 이 판 전의 snapshot | NULL 그대로 두고 확인 안 됨으로 읽음 | 원본에서 채우는 안: 그때의 값인지 알 수 없다. 길어야 900초 뒤 만료된다 |
| 자체 출고 판정의 근거 | 지금 배정된 차수의 고정 값 | 공급처의 지금 종류: 카드를 바꾸면 이미 만든 차수의 뜻이 바뀐다 |
| 자체 출고를 고정하는 시점 | `self`인지 아닌지는 차수를 만들 때 고정하고, 자체 출고 차수의 전이는 허용 목록으로 가른다 | 발송 확정한 차수에서만 자체 출고로 보는 안(T277-140이 골랐다): 확정 전에 보낸 뒤 `self`로 바꾸면 보낸 주문이 출고할 목록으로 돌아오고, 검토대기에서 `self`로 바꾸면 전송중으로 간다. 공급처를 바꿔도 이미 만든 차수는 만들 때의 구분을 따르므로(SCN-PO-19) 확정 전에 바꿀 까닭이 없다 |
| 공급사확인으로 가는 길 | 전이 이름이 아니라 도착 상태로 가른다 | 전이 세 개를 적는 안: TRN-ORD-40처럼 나중에 생기는 전이가 빠진다 |
| 값 CHECK·기존 값 이관 | 넣지 않음 | 1단계 전의 값(`portal` 등)이 든 차수가 있다 |

### 24.2 차수에 고정하는 값

| 열 | 고정되는 때 | 거부 |
| --- | --- | --- |
| `mode_snapshot` | **차수를 만들 때.** `frozen_at`과 상관없이 바꿀 수 없다 | 23514 "차수 생성 때 고정한 전송 방식 변경 금지" |
| `channel_snapshot`이 `self`인지 아닌지 | **차수를 만들 때.** `self`로 바꾸는 것과 `self`에서 바꾸는 것을 모두 거부한다 | 23514 "차수에 고정한 자체 출고 구분 변경 금지" |
| `supplier_id`, `scheduled_at`, `template_revision`, `channel_snapshot`의 나머지 값(`trade_link`와 `manual` 사이) | 발송 확정(`frozen_at`) 뒤 | 23514 "발송 확정 차수 snapshot 변경 금지". 확정 전에도 `scheduled_at`은 뒤 날짜의 발주를 미리 보낼 때만 바뀐다(§27.5) |

같은 값으로의 UPDATE, 상태 전이, `frozen_at`을 채우는 것은 된다. 공급처의 `send_mode`를 바꿔도 열린 차수의 값은 그대로다.

공급처를 외부와 자체 출고 사이에서 바꾼 뒤 같은 발주 시각에 온 새 주문은 이미 만든 차수의 옛 구분을 따르고, 다음 발주 시각부터 새 구분을 따른다(R279, [SERVICE_SPEC](../SERVICE_SPEC.md) SCN-PO-19). `(seller_id, supplier_id, scheduled_at)`이 UNIQUE라 같은 시각의 차수를 새로 만들 수도 없다. TRN-PO-41로 비운 시각만 예외다. 그 차수는 UNIQUE에서 빠지므로 같은 시각에 다시 만든다(§27.5).

`channel_snapshot`의 1단계 값은 셋이다.

| 값 | 뜻 |
| --- | --- |
| `trade_link` | 연결 거래. 연결된 상대에게 서비스 안에서 보낸다 |
| `manual` | 판매자가 발주 파일을 받아 직접 전한다 |
| `self` | 판매자 자체 출고. 보내는 발주가 아니라 출고할 목록이다 |

그 밖의 값은 모두 **확인 안 됨**으로 읽는다. 정상이나 자동으로 보이지 않는다(BR-018). DB는 값의 종류를 검사하지 않는다.

### 24.3 홈 snapshot의 전달 경로

`read_snapshot_dispatches.channel_snapshot text NULL`을 더했다. 읽는 쪽은 아래 식으로 읽는다.

<!-- sql:dispatch-route -->
```sql
SELECT d.batch_id,
       CASE WHEN d.channel_snapshot IN ('trade_link', 'manual', 'self') THEN d.channel_snapshot ELSE 'unknown' END AS route
FROM read_snapshot_dispatches d
WHERE d.seller_id = :seller AND d.snapshot_id = :snapshot
```

| 저장하는 값 | 결과 |
| --- | --- |
| 비움(이 열을 모르는 서버) | DB가 `purchase_orders.channel_snapshot`으로 채운다 |
| 원본과 같음 | 저장 |
| 원본과 다름 | 23514 "현재 차수 전달 경로 불일치" |

그래서 NULL은 이 판 전에 만든 행뿐이다. 저장한 뒤 원본이 바뀌어도 같은 snapshot의 모든 페이지는 같은 값을 본다. 전송 방식(`mode_snapshot`)은 snapshot에 넣지 않았다. 차수를 만들 때부터 고정되므로 원본을 읽어도 값이 바뀌지 않는다.

### 24.4 자체 출고 전이

전이 표에 일곱 쌍을 더했다. 같은 상태 쌍은 하나도 없었다. 어느 차수에서 되는지는 trigger `z_self_dispatch`가 가른다. 표마다 함수가 다르다.

**출고할 목록에 오른 줄**이란 `self` 차수가 TRN-PO-30으로 `확인완료`가 됐고, 그 차수를 확정할 때 남은 줄(§23.1)인 것이다. 확정할 때 남았는지는 함수 `so_self_line_kept` 하나로 본다. `ended_at`이 `frozen_at`과 같거나 앞선 줄, 제외한 줄은 남은 줄이 아니다. 확정한 뒤에 끝난 줄은 목록에 올랐던 줄이다.

| 바뀌는 것 | `self`에서 되는 것 | 외부 차수 |
| --- | --- | --- |
| 차수의 상태 | 허용 목록 넷뿐이다: 차수열림 → 전송전확인(TRN-PO-01), 전송전확인 → 확인완료(TRN-PO-30, `frozen_at`이 있을 때), 전송전확인 → 취소됨(TRN-PO-15), 차수열림 → 취소됨(TRN-PO-41로 비울 때, `slot_released`). 전이 표에 새 전이가 생겨도 여기에 넣기 전까지 거부한다. "빼기"(TRN-PO-38)의 차수열림 → 취소됨은 그대로 거부한다(§27.6) | TRN-PO-30만 거부 |
| 이행이 `공급사확인`으로 | 목록에 오른 줄만. 어떤 전이든 같다. TRN-ORD-37은 줄이 지금도 끝나지 않아야 한다. TRN-ORD-38·39는 그 뒤에 줄이 끝났어도 된다 | TRN-ORD-37·38·39 거부 |
| 이행이 `발주전송됨`으로 | 어떤 전이든 거부(TRN-ORD-08·29·30) | 가르지 않음 |
| 취소 TRN-CAN-28 | 목록에 오른 줄이고 지금 이행이 `공급사확인`이나 `출고중지요청`일 때만. 송장을 넣은 뒤에는 거부 | 거부 |
| 취소 TRN-CAN-03·20·23 | 거부. 목록에 오르기 전과 이행이 끝난 뒤도 같다 | 가르지 않음 |
| 취소 TRN-CAN-29·30과 나머지 | 가르지 않음 | 가르지 않음 |
| 배정(`po_assignments`) 추가·이동·삭제 | 옛 차수나 새 차수가 `self`면, 이행이 신규·매칭필요·발주대기·발주보류·공급사불가·발송처리완료·이행중단·수취인가림일 때만 | 가르지 않음 |
| 배정·줄·제외 기록을 넣거나 옮길 차수 | 이미 있어야 한다. 같은 transaction에서 차수를 나중에 만드는 순서는 거부한다 | 같음 |
| 취소가 `출고확인중`이나 `판매자전달대기`인 주문의 배정 | `self` 차수로 넣거나 옮기는 것을 거부. 공급사에 물은 답이 온 뒤에 옮긴다 | 가르지 않음 |
| 전송중 | 갈 수 없음(위 첫 줄) | `frozen_at`이 있어야 한다. 어떤 전이든 같다(§24.11) |
| 확정한 차수의 줄을 다른 차수로 옮기기(`po_lines.batch_id`) | 거부. 끝난 줄도, 배정을 이월한 뒤의 줄도 같다(§24.11) | 같음 |
| 취소된 차수에 줄과 배정을 넣거나 옮겨 넣기 | 거부(§24.11) | 같음 |
| 확정한 차수의 제외 기록(`po_exclusions`) | 추가·변경·삭제 모두 거부 | 가르지 않음 |
| 확정한 차수의 줄 종료(`po_lines.ended_at`) | 살아 있는 줄을 확정보다 늦은 시각으로 끝내는 것만 | 살아 있는 줄을 지금보다 뒤이거나, 마지막 전달과 같거나 앞이거나, 차수의 첫 사건보다 앞인 시각으로 끝내는 것을 거부(§24.12). 확정 시각과는 견주지 않음 |
| 끝난 줄의 `ended_at`을 고치거나 비우기 | 거부. 확정하기 전에도 같다(§24.12) | 같음 |
| 차수의 확정(`frozen_at`) | 이미 끝난 줄보다 이르면 거부. 같은 시각은 된다 | 가르지 않음 |

- **보는 차수:** 그 상품주문의 지금 이행이 지금 배정된 차수 하나다. 전에 들었던 차수는 보지 않는다. 배정이 없으면 그 이행이 들었던 차수를 보고, 하나라도 `self`면 목록에 오르지 않은 자체 출고 주문으로 다룬다.
- **쓰는 순서:** FK는 commit 때 보므로 한 transaction 안에서는 배정이 가리키는 줄이 아직 없을 수 있다. 그때도 배정된 차수로 가른다. 배정, 줄, 제외 기록이 가리키는 차수는 넣거나 옮길 때 있어야 한다("배정할 차수가 먼저 있어야 함", "줄과 제외 기록을 넣을 차수가 먼저 있어야 함"). 없으면 자체 출고인지 알 수 없는 채 전이와 확정 검사를 지난다. 차수나 줄을 지우고 같은 id로 다시 넣는 길은 실행 역할에 DELETE 권한이 없고 차수의 id 변경도 거부("root identity 변경 금지")되어 막혀 있다.
- **지금 이행:** 끝나지 않은 이행이다. 이행중단이나 발송처리완료로 끝난 뒤 살아 있는 이행이 없는 상품주문도 저장되고 그 뒤에 취소가 올 수 있다. 그때는 마지막에 끝난 이행을 본다.
- **차수가 목록이 되고 주문은 아직 오르지 않은 틈:** `확인완료`인 `self` 차수의 남은 줄인데 TRN-PO-30 뒤에 TRN-ORD-37이 없는 주문은 배정을 옮기거나 지울 수 없다("출고할 목록이 된 주문의 배정 변경 금지"). 두 사건의 앞뒤는 `occurred_at`이 아니라 저장된 차례(같은 transaction이거나 `recorded_at`)로 본다. 서버 시계가 어긋나도 대체 공급처로 옮기는 정상 업무(TRN-ORD-17 → 18 → 배정 이동)를 막지 않는다. 확정한 뒤 줄이 끝난 주문은 TRN-ORD-37로 갈 수 없으므로 옮길 수 있다.
- **파기:** 5년 기록 파기의 삭제는 배정과 제외 기록에서 모두 통과한다(`so_retention_delete_allowed`, `so_freeze_guard`와 같은 예외). 진행 중인 이행이 있어도 같다.
- **잠금:** 새 trigger는 이름 순서로 `z_mutation_lock`(T277-226 전에는 `z_mutation_propagate`, §12.1) 뒤에 돈다. 그 trigger가 상품주문, 차수 순서(§12.1)로 이미 잠갔으므로 새 잠금을 잡지 않는다. 같은 주문이나 차수를 바꾸는 쪽은 서로 기다리고, 뒤에 온 쪽은 앞 결과로 판정한다.
- **TRN-ORD-40(공급사불가 → 공급사확인)** 은 이 판에 없다(T277-144). 전이 표 사본에 넣고 봤다: 같은 `self` 차수에 그대로 있으면 저장되고, 목록이 아닌 `self` 차수로 배정을 옮긴 주문은 거부된다. 외부 차수로 옮긴 주문은 거부되지 않는다. "대체 공급처를 정하지 않음"은 그 전이를 더하는 쪽이 본다.

**서버가 지킬 것**

1. `self`인지 아닌지는 차수를 만들 때 정한다. 공급처를 바꿨으면 다음 발주 시각의 차수부터 새 값을 쓴다.
2. 차수를 먼저 넣고 그다음에 줄, 제외 기록, 배정을 넣는다. 외부 차수도 같다.
3. 자체 출고 차수는 이 순서로 한 transaction에서 만든다: 제외 기록과 줄 종료 → `frozen_at`과 TRN-PO-30을 한 UPDATE → 실제로 목록에 든 주문만 TRN-ORD-37.
4. `frozen_at`은 `clock_timestamp()`로 적고, 확정 뒤의 줄 종료도 DB 시각(`clock_timestamp()`)으로 적는다. `now()`는 transaction이 시작한 시각이라, 줄을 `clock_timestamp()`로 끝낸 뒤 같은 transaction에서 `frozen_at=now()`로 확정하면 확정이 줄 종료보다 일러 정상 요청이 23514로 거부된다. 확정 뒤의 줄 종료를 `now()`로 적어도 같다. JS `Date`는 마이크로초가 잘려 앞선 값이 될 수 있다.
5. 상품주문을 먼저, 차수를 나중에 잠근다(§12.1). TRN-PO-30은 차수 UPDATE로 시작하므로 그 전에 포함될 상품주문을 잠근다. 잠그지 않으면 배정 이동과 교착(40P01)이 난다. 이 판 전부터 같다.
6. 자체 출고 공급처에 발주 양식이 등록돼 있으면 확정할 때 양식 snapshot(`template_snapshot_id`)이 있어야 한다. 없으면 23514 "동결 차수/양식판/날짜 snapshot 불일치"다.
7. TRN-CAN-28과 TRN-ORD-13을 한 transaction에 함께 쓴다. DB는 짝을 확인하지 않는다.
8. 배정은 출고가 진행 중이 아닐 때 옮긴다. 대체 공급처는 TRN-ORD-17 뒤에 옮긴다.
9. 외부 차수를 다시 보낼 때(TRN-PO-08·14)는 처음의 `frozen_at`을 그대로 둔다.

**아직 막지 않는 것**

| 경로 | 지금 | 맡는 곳 |
| --- | --- | --- |
| 송장을 넣은 뒤 들어온 자체 출고 주문의 취소(발송처리완료로 끝난 주문 포함) | TRN-CAN-42로 간다. TRN-CAN-28은 송장 전만이다 | T277-171(끝남, §29.1) |
| 이행중단으로 끝난 자체 출고 주문(수취인가림 포함)에 새로 온 취소 | 기획이 정했다(R293): 판매처에서 취소 완료면 `취소완료`로 닫고(TRN-CAN-43), 아니면 `감지됨`에 둔 채 "클레임 확인 필요"를 만든다(TRN-CAN-44) | T277-171의 TRN-CAN-43·44(끝남, §29.6) |
| 배정이 없는 이행을 TRN-ORD-08로 보낸 뒤 그 주문의 줄만 `self` 차수에 넣음 | 저장된다. `발주전송됨`인 주문에 `self` 줄이 남지만 배정이 거부되어 출고할 목록에는 오르지 못한다 | 막지 않는다. 막으려면 TRN-ORD-08에 배정을 요구해야 해서 외부 차수의 판정이 바뀐다 |
| 외부 차수에서 발주 전송 전의 TRN-CAN-03·20·23 | 거부된다(§29.1). 보내는 중인 차수도 거부된다(§31). 보낸 주문은 이행이 `발주전송됨` 이후라 배정이 거부된다 | T277-171과 T277-256(끝남) |

T277-176이 외부 차수의 확정 없는 전송중과 확정한 차수의 줄 옮기기를 막아 위 표에서 뺐다(§24.11). `so_self_list_guard`와 `so_self_assignment_guard`는 이름과 달리 그 규칙을 모든 차수에서 본다.

T277-157은 `so_self_dispatch_guard`와 `so_unmatched_cancel_event`를 고치지 않았다. 자체 출고 차수의 새 전이는 앞의 함수가 이미 거부한다. 나중에 들어가는 쪽이 앞 판의 본문을 이어받는다.

### 24.5 발주전송됨을 거치지 않는 것의 영향

자체 출고는 `발주전송됨` 사건, `delivered_at`, `confirmed_at`이 없다. 차수·이행의 상태나 전송·전달 값을 읽는 DB 함수를 모두 확인했다.

| 함수 | 읽는 것 | 결론 |
| --- | --- | --- |
| `so_unmatched_cancel_event`(TRN-ORD-34) | `발주전송됨`·`발송처리완료` 사건, 전달 시각 | **고침.** 자체 출고로 나갔던 주문을 보낸 적 없는 주문으로 판정했다. TRN-ORD-37 사건과, 이행의 줄이 확정할 때 남아 있던 차수의 TRN-PO-30 사건을 전송 이력에 더했다. 목록이 되기 전에 끝났거나 제외된 줄은 나간 적이 없으므로 세지 않는다. 확정한 뒤에 끝난 줄은 나간 것으로 센다 |
| `so_batch_facts` | `delivered_at`·`confirmed_at`이 있을 때 그 사건 | 그대로. TRN-PO-30은 두 값을 비워 둔다. `confirmed_at`을 넣으면 TRN-PO-11·13 사건이 없어 거부된다. 확인완료가 된 시각은 TRN-PO-30 사건의 `occurred_at`이다 |
| `so_read_deadline_event` | `전달됨` 사건, TRN-PO-11·13 | 그대로. 두 가지 모두 생기지 않는다 |
| `so_read_snapshot_guard` | `delivered_at`으로 `sent` | 그대로. 자체 출고는 확인완료 뒤에도 `sent=false`다. 읽는 쪽이 전달 경로로 뺀다(§18.4 Q06) |
| `so_terminal_integrity`, `so_terminal_integrity_trigger` | `발송처리완료`·`이행중단` 사건과 시각 | 그대로. 자체 출고도 송장 뒤에는 같은 길이다. TRN-CAN-29는 같은 transaction에 이행중단이 있어야 한다 |
| `so_template_binding_guard`, `so_freeze_guard`, `so_template_exclusion_guard`, `so_template_snapshot_guard`, `so_create_batch_template_snapshot` | `frozen_at` | 그대로. 발송 확정을 하므로 외부 발주와 같은 규칙이 걸린다 |
| `so_refresh_order_retention`, `so_retention_source_evidence`, `so_purge_pii`, `so_purge_record_primitive`, `so_recipient_retention_guard` | `dispatched_confirmed_at`, `stopped_at` | 그대로. 전송 상태를 보지 않는다 |
| `so_job_input_complete`, `so_preview_valid`, `so_relational_guard`, `so_template_snapshot_complete`, `so_mutation_targets` | 차수의 소속과 판 | 그대로. 상태를 보지 않는다 |

### 24.6 예외가 없는 발주서 할 일

보낼 발주(판매자가 눌러야 나가는 발주)는 예외 행이 없다. `target_kind='batch'`에 `derived_on_read=true`를 허용했다. 차수 하나가 한 건이다.

| 규칙 | 거부 |
| --- | --- |
| 읽기에서 판정한 발주에는 `self` 차수를 담지 않는다. 예외가 근거인 할 일은 저장한다 | 23514 "자체 출고 차수의 발주 할 일 금지" |
| 읽기에서 판정한 발주는 전달 경로가 `trade_link`나 `manual`이어야 한다 | 23514 "전달 경로를 확인한 차수만 보낼 발주로 저장" |
| 이미 전달했거나 취소한 차수는 보낼 발주가 아니다. 단 `delivered_at`이 있어도 `전달실패`면 다시 보낼 것이므로 담는다 | 23514 "이미 보냈거나 취소한 차수의 보낼 발주 금지" |
| 그 차수의 **남은 발주 줄**(§23.1)에 든 상품을 `product_ids`에 모두 넣는다. 끝난 줄과 확정할 때 제외한 주문의 상품은 요구하지 않는다. 판매 종료한 옵션의 주문은 남은 줄이면 요구한다 | 23514 "보낼 발주에 든 상품 누락" |

배정(`po_assignments`)은 같은 차수의 줄을 FK로 가리켜 줄 없이는 저장되지 않는다. 그래서 확정 전에도 줄만 보면 된다.

**경로 × 전송 방식 × 상태의 판정.** 예정일이 오늘이거나 지났고 주문이 하나 이상인 차수에 쓴다. 서버가 판정한다.

| 상태 | `trade_link`, `automatic` | `trade_link`, 그 밖의 방식 | `manual`, 모든 방식 | `self` | 모르는 경로 |
| --- | --- | --- | --- | --- | --- |
| 차수열림, 전송전확인, 검토대기 | 저절로 나갈 발주 | 보낼 발주 | 보낼 발주 | 발주 아님 | 확인 안 됨 |
| 전달실패(전에 전달된 적이 있어도 같음) | 보낼 발주 | 보낼 발주 | 보낼 발주 | 발주 아님 | 확인 안 됨 |
| 전송중, 사람확인대기, 판매자발송대기, 방확인대기 | 보내는 중 | 보내는 중 | 보내는 중 | 발주 아님 | 확인 안 됨 |
| 전달됨, 확인완료, 링크잠김, 링크만료 | 보낸 발주 | 보낸 발주 | 보낸 발주 | 발주 아님 | 보낸 발주 |
| 무응답 | 보낸 발주. 할 일은 예외가 근거인 공급사 무응답 | 왼쪽과 같음 | 왼쪽과 같음 | 발주 아님 | 왼쪽과 같음 |
| 취소됨 | 세지 않음 | 세지 않음 | 세지 않음 | 세지 않음 | 세지 않음 |

- `manual`은 방식이 `automatic`이어도 판매자가 파일로 전하므로 보낼 발주다. 비연결 공급처의 `automatic`은 무인 전송하지 않는다(§19.27.2).
- 방식은 `purchase_orders.mode_snapshot`이고 `automatic`이 아닌 값은 모두 검토 후 전송으로 읽는다. `automatic` 차수는 기획상 검토대기로 가지 않는다(TRN-PO-02는 검토 후 전송만).
- 사람확인대기, 판매자발송대기, 방확인대기는 1단계에서 쓰지 않는다(DEC-041·044).
- 방식은 차수를 만들 때 고정한 값으로 본다(§19.27.2). `automatic` 차수의 연결이 나중에 끊기면 게시하지 못하고 `전달실패`로 가며, 그때부터 보낼 발주다. 직접 전달할 파일 받기와 취소 물음(§23)도 같은 보낼 발주 하나로 센다.
- `보내는 중`은 할 일이 아니다. 나머지 N에서는 안 보낸 차수라 경로를 모르면 NULL이다. 전에 전달된 차수를 다시 보내는 중이면 결과가 나올 때까지 보낸 차수로 본다.

**DB가 막지 않는 것.** DB는 방식을 보지 않고, 상태는 취소됨과 `delivered_at`만 본다. 그래서 다음은 `derived_on_read=true`로 넣어도 저장된다. 서버가 넣지 않아야 한다.

- 저절로 나갈 `trade_link` 차수
- 처음 보내는 중인 차수(전송중, 사람확인대기, 판매자발송대기, 방확인대기). `delivered_at`이 아직 없다
- `delivered_at`이 비어 있는 전달됨, 무응답, 확인완료 차수. 상태만 바꾸고 전달 근거를 저장하지 않은 경우다
- 예정일이 내일 이후이거나 주문이 0건인 차수

그 밖의 규칙:

- 긴급과 기한을 가질 수 있고, 보관한 상품이 들어 있어도 담는다. 상품·판매 옵션의 읽기 판정 규칙(§22.3)은 그대로다.
- `product_ids`는 나머지 N에서 뺄 상품이고, N은 이 배열로만 뺀다(§22.7). 남은 발주 줄의 상품만 넣는다. 끝난 줄이나 제외한 주문의 상품을 더 넣으면 그 상품이 N에서 잘못 빠지는데 DB는 막지 않는다. 화면은 발주서 하나를 한 줄로 보이고 상품의 할 일로 또 세지 않는다(DEC-046). 서버가 `target_kind='batch'`를 상품 줄에 붙이지 않는다.
- 예외가 근거인 기존 발주 할 일(무응답 등)은 옛 전달 경로여도 전과 같이 담는다.
- 예외가 근거인 자체 출고 할 일도 저장된다. 한 건 때문에 홈 snapshot 저장 전체가 실패하지 않게 하기 위해서다. 자체 출고의 `dispatch_after_due`는 담고 "상품"에 센다(§27.9). 그 밖의 예외가 근거인 자체 출고 발주 할 일만 세지 않는다. 세지 않는 것은 서버 몫이다.
- 발송 기한을 넘기는 발주(`dispatch_after_due`)는 보낼 발주로 세는 동안 이 줄에 합치고, 그 밖에는 예외가 근거인 한 줄로 담는다(§27.9).
- 발주 시각이 없어 기다리는 주문은 발주서가 없으므로 이 줄이 아니라 공급처가 대상인 줄이다(§27.14).
- **서버가 판정할 것:** 위 판정표와 "DB가 막지 않는 것"을 서버가 지킨다. 경로를 모르는 안 보낸 차수에 주문이 있으면 `tasks`의 확인 범위를 `partial`로 둔다.

### 24.7 할 일 저장 속도

할 일 한 건을 저장할 때마다 걸린 상품이 snapshot에 있는지 찾는 부분이 상품 수만큼 읽었다. 키로 찾게만 바꿔도 충분하지 않았다. 통계가 없는 새 snapshot에서 PostgreSQL이 상품 인덱스가 아니라 정렬용 인덱스를 골라, 할 일마다 그 snapshot의 상품을 모두 읽었다.

그래서 이 대조를 INSERT 문장이 끝날 때 한 번 하는 trigger `read_snapshot_task_products`로 옮겼다. 문장에 든 상품 전체에서 snapshot의 상품을 집합으로 뺀다. 빈 근거 배열을 확인하는 조회도 건너뛴다. 거부하던 입력 28종은 이전 판과 결과를 하나씩 비교했다(SD09). 코드와 문구가 같고, 상품 대조와 다른 규칙을 **함께** 어긴 입력만 먼저 걸리는 문구가 달라진다(코드는 같은 23514). 한 문장에서 한 줄만 틀려도 전과 같이 문장 전체가 거부된다.

2026-12-24, 격리 PG 17.12, 앱 역할(RLS 적용), Apple M2 Pro에서 다른 작업이 함께 도는 상태(부하 평균 7~26)로 쟀다. 자료는 상품 5,000개, 판매 옵션 10,000개, 할 일 10,000건, 차수 50개이고 500줄씩 넣었다. 종류마다 세 번이다.

| 할 일 10,000건 | 저장, 앞 | 저장, 뒤 | snapshot 전체, 앞 | snapshot 전체, 뒤 |
| --- | --- | --- | --- | --- |
| `order_item` | 9.9~11.7초 | 2.2~3.2초 | 10.8~13.3초 | 3.0~5.5초 |
| `mapping_group` | 11.5~15.0초 | 2.0초 | 12.3~16.4초 | 3.0~3.1초 |
| `sale_option`, 근거 있음 | 11.2~12.6초 | 3.3~4.0초 | 12.0~13.6초 | 4.4~5.2초 |
| `sale_option`, 읽기에서 판정 | 10.1~12.2초 | 2.9~3.3초 | 11.0~13.3초 | 4.1~4.7초 |
| 네 종류 섞음 | 9.4~10.2초 | 3.0~3.8초 | 10.3~11.3초 | 4.5~4.8초 |
| 섞음, 작은 snapshot 여섯 번 뒤 같은 연결 | 10.4초 | 2.8초 | 11.7초 | 3.7초 |

검수에서 다른 작업이 도는 컴퓨터로 따로 잰 snapshot 전체는 앞 14.3~23.3초, 뒤 5.0~7.7초다. 두 측정을 합치면 전체는 앞 10.3~23.3초, 뒤 3.0~7.7초이고, 가장 느린 때 7.7초라 요청 한도 10초에 2.3초가 남는다. 이 값은 DB 저장만 잰 것이다. 서버가 원본을 읽고 판정하는 시간은 여전히 빠져 있고 여기에 더해진다. 다시 재는 방법은 `packages/db/scripts/measure-home-snapshot.ts`에 있다.

같은 자료(모든 상품에 할 일이 있어 답이 0)에서 지금의 나머지 N 식(§22.7)은 통계가 없을 때 12~13ms, 통계를 낸 뒤 10~17ms다. `MEASURE_ONLY=remaining`으로 잰다. 발주 할 일이 섞이지 않은 자료다.

**발주 할 일이 많은 자료.** 남은 발주 줄을 보게 고친 뒤 같은 컴퓨터에서 `MEASURE_ONLY=batch`로 세 번씩 쟀다(부하 평균 7~10). 상품 5,000개, 차수 1,000개, 차수마다 주문 10건과 상품 10개다. 제외한 주문과 양식 snapshot은 없는 자료다.

| 넣은 할 일 | 발주 할 일 저장 | snapshot 전체 | 나머지 N, 통계 없음 | 나머지 N, 통계 있음 |
| --- | --- | --- | --- | --- |
| 발주 1,000건 | 0.24~0.28초 | 1.0~1.1초 | 재지 않음 | 재지 않음 |
| 네 종류 10,000건 + 발주 1,000건 | 0.23~0.25초 | 3.5~3.6초 | 18~21ms | 17~25ms |

위 두 표와 문단의 나머지 N은 차수의 상품주문으로도 빼던 식으로 잰 값이다. 할 일의 `product_ids`로만 빼는 지금 식(§22.7, T277-142)은 같은 날 같은 컴퓨터(부하 평균 3)에서 발주 할 일이 없는 자료 10~18ms, 발주 할 일 1,000건이 섞인 자료 12~19ms다.

T277-259가 새 홈의 값과 그 규칙을 더한 뒤의 시간은 §30.9에 있다.

### 24.8 적용 순서와 되돌리기

1. migration을 먼저 적용한다. 지금 서버는 새 열을 모른 채 그대로 저장하고 DB가 값을 채운다. 단, `mode_snapshot`을 바꾸는 코드가 있으면 그때부터 실패한다. 지금 서버에는 없다.
2. 서버가 전달 경로를 읽고, 새 전이와 발주 할 일을 쓰기 시작한다. 발주 할 일의 `derived_on_read=true`를 읽지 못하는 서버가 남아 있지 않은지 먼저 확인한다(§22.9의 3번과 같은 까닭).

`claims`, `fulfillment_runs`, `purchase_orders`에는 쓰기를 막는 잠금이, 홈 snapshot 표 두 개에는 읽기도 막는 잠금이 짧게 걸린다. `lock_timeout`은 5초이고 실패하면 적용된 것 없이 되돌아가므로 다시 실행한다.

**되돌리기 메모**

- 새 기능을 쓰지 않으면 DB를 그대로 두고 서버만 되돌린다. 옛 서버는 이 판에서 동작한다.
- down은 다음이 하나라도 있으면 55000으로 거부한다: 새 전이 일곱 개의 사건, `derived_on_read=true`인 발주 할 일. 사건은 지우지 않으므로 자체 출고를 한 번이라도 쓴 뒤에는 앞으로 고치는 방식만 된다.
- down은 `read_snapshot_dispatches.channel_snapshot`을 잃는다. 길어야 900초짜리 사본이고 원본은 그대로다. down 뒤에는 열린 차수의 `mode_snapshot`을 다시 바꿀 수 있다.
- 운영 DB에는 적용하지 않았다.

**T277-159 판**

- 앱보다 먼저 적용해도 된다. 지금 서버에는 `channel_snapshot`이나 배정을 바꾸는 코드가 없다. `claims`, `fulfillment_runs`, `purchase_orders`, `po_lines`, `po_assignments`, `po_exclusions`에 쓰기를 막는 잠금이 짧게 걸린다.
- 이미 저장된 행은 고치지 않는다. 새 규칙과 어긋난 행이 있으면 건수를 경고로 남기고 적용한다. 아래 SQL로 찾는다. 자체 출고를 쓰는 서버가 아직 없으므로 0건이어야 한다.
- down은 언제나 된다. 새 규칙으로 저장한 행은 직전 판에서도 모두 올바르다. down 뒤에는 T277-140 판의 빈틈이 다시 열린다. 다시 올릴 때 그 사이에 어긋난 행이 생겼으면 경고에 나온다.

```sql
SELECT 'batch' AS kind, p.id, p.state FROM purchase_orders p
WHERE p.channel_snapshot = 'self' AND p.state NOT IN ('차수열림', '전송전확인', '확인완료', '취소됨')
UNION ALL
SELECT 'fulfillment', f.id, f.state FROM fulfillment_runs f
JOIN po_assignments a ON a.seller_id = f.seller_id AND a.fulfillment_id = f.id
JOIN purchase_orders p ON p.seller_id = a.seller_id AND p.id = a.batch_id
WHERE f.ended_at IS NULL AND p.channel_snapshot = 'self'
  AND (f.state = '발주전송됨' OR (f.state = '공급사확인'
    AND NOT (p.state = '확인완료' AND p.frozen_at IS NOT NULL AND so_self_line_kept(a.seller_id, a.line_id))))
UNION ALL
SELECT 'claim', c.id, c.cancel_state FROM claims c
JOIN po_assignments a ON a.seller_id = c.seller_id AND a.order_item_id = c.order_item_id
JOIN purchase_orders p ON p.seller_id = a.seller_id AND p.id = a.batch_id
WHERE p.channel_snapshot = 'self' AND c.cancel_state IN ('출고확인중', '판매자전달대기')
```

`so_self_line_kept`를 부르므로 owner(`sellerorder_owner`)로 실행한다.

### 24.9 시험과 남은 것

`packages/db/scripts/verify-self-dispatch.ts`(SD01~SD11, `db:verify`에 포함)가 격리 PG17에서 확인한다. 거부 규칙마다 그 규칙을 뺀 변이에서 거부가 사라지는지 본다. §22.7과 §24.3의 SQL은 이 문서에서 읽어 그대로 실행한다. 이 시험은 `20261224020000` 판에 고정돼 있어 그 판의 규칙을 본다. 그 판에는 `dispatch_ready`가 없어 §22.7의 식에서 준비됨 조건만 떼고 돌린다(T277-301, §22.10).

`packages/db/scripts/verify-self-dispatch-guard.ts`(SG01~SG13, `db:verify`에 포함)가 T277-159 판을 확인한다. 외부 차수의 전이는 저장 여부가 직전 판과 같은지 하나씩 견주고, 자체 출고는 차수 상태 넷에서 전이 전수를 본다. 거부마다 그 조건 하나를 뺀 함수에서 같은 순서가 저장되는지도 본다. 두 세션 경합, 5년 파기, 다른 판매자, down/up이 들어 있다.

- 서버·API 구현과 화면은 이 판에 없다. §24.4의 "서버가 지킬 것"과 §24.6의 "서버가 판정할 것"은 시험하지 않았다.
- **할 일이 4,096건 이상이면 지금 서버의 홈 저장이 실패한다.** `packages/server/src/read-snapshot.ts`가 할 일을 INSERT 한 번으로 넣어 한 문장의 매개변수 한도(65,535개)를 넘는다. 검수에서 같은 모양의 임시 표로 재현했다. §24.7의 시간은 500줄씩 나눠 넣은 값이다. 서버 쪽 별도 작업에서 고친다.
- 지금 서버의 홈 조회는 오늘 예정 차수만 읽고 자체 출고를 가리지 않는다(§18.4 Q06).
- TRN-CAN-31, TRN-PO-31·32는 `so_transition_rules`에 없다. TRN-PO-33~40과 TRN-CAN-32~37은 T277-157이(§23.2), TRN-ORD-35·36·46·47과 TRN-PO-42는 T277-206이 더했다(§27.6.1).

### 24.10 발송 기한과 초과 수의 고정 (T277-209)

근거는 R336·R337·R340이다. migration은 `20261224075000_home_snapshot_deadline.sql`이다. 같은 파일이 원본 기한의 저장 규칙(§27.8)도 더하고 `20261224075100_dispatch_due_validate.sql`이 기존 주문을 검증한다. `read_snapshot_dispatches`에 열 두 개를 더했다. 기본값은 없다.

| 열 | 뜻 |
| --- | --- |
| `earliest_dispatch_due_at timestamptz NULL` | 남은 발주 줄(§23.1)의 원 판매 주문 가운데 "기다리기"를 고르지 않은 주문의 가장 이른 발송 기한. 교환 재발송은 뺀다 |
| `late_order_count integer NULL` | 고르지 않은 초과 주문이 하나라도 있으면 고른 주문까지 넣은 초과 주문 전체 수, 하나도 없으면 0(R286·R333). 초과는 `scheduled_at > dispatch_due_at`이다. 기한과 예정 시각이 같으면 초과가 아니다 |

- 기한을 모르는 주문은 두 값 어디에도 세지 않는다.
- "기다리기"를 고르는 서버(T277-199)가 생기기 전에는 고른 주문이 없으므로 모든 주문이 대상이다. 저장할 자리(`order_items.dispatch_wait_chosen_at`)는 있다. T277-199가 반영해도 **열의 뜻과 CHECK는 바뀌지 않는다.** 고른 주문만 기한을 넘기는 발주서는 수가 0이고 기한은 고르지 않은 주문의 것(없으면 NULL)이라 CHECK에 맞는다. 기한은 고르지 않은 주문만 보고 수는 언제나 전체로 세면 이 발주서가 거부된다.

**NULL의 뜻.** `late_order_count`가 NULL이면 모름이거나 대상이 아닌 차수다. 둘은 같은 행의 `batch_state`로 가른다. "넣는 때"의 네 상태인데 NULL이면 모름이고, 그 밖의 상태면 대상이 아니다. 읽는 쪽은 어느 쪽이든 기한 상세(`dispatchAttention`)를 생략한다. **0으로 읽지 않는다.**

| 수 | 기한 | 뜻 |
| --- | --- | --- |
| NULL | NULL | 모름(네 상태인 차수). 이 열이 생기기 전의 행, 두 열을 모르는 옛 서버가 넣은 행 |
| NULL | NULL | 대상이 아닌 차수(그 밖의 상태). 보내는 중, 이미 보냄, 취소됨 |
| 0 | NULL | 고르지 않은 주문 가운데 기한을 아는 주문이 없음 |
| 0 | 있음 | 고르지 않은 초과 주문이 없음 |
| 1 이상 | 있음 | 기한을 넘기는 주문이 있음 |

**CHECK `read_snapshot_dispatch_deadline`.** 두 값과 `scheduled_at`(NOT NULL)의 모순을 23514로 막는다.

```sql
CHECK (((late_order_count IS NULL AND earliest_dispatch_due_at IS NULL)
  OR (late_order_count = 0 AND (earliest_dispatch_due_at IS NULL OR earliest_dispatch_due_at >= scheduled_at))
  OR (late_order_count > 0 AND earliest_dispatch_due_at < scheduled_at)) IS TRUE)
```

음수, 초과가 있는데 기한 없음, 초과 0인데 기한이 예정보다 앞, 수는 모르는데 기한만 있음을 거부한다. CHECK는 식이 NULL이면 통과시키므로 끝의 `IS TRUE`를 빼면 "3건인데 기한 없음"이 저장된다.

스냅샷 열에는 §27.8의 형식 CHECK를 두지 않는다. 원본에서 옮긴 값이고 원본이 이미 막는다.

**DB가 막지 않는 것.** 서버가 잘못 센 수, 네 상태인 차수를 NULL로 둔 것, 대상이 아닌 차수(보내는 중, 이미 보냄, 취소됨)에 값을 넣은 것은 저장된다. CHECK는 `batch_state`를 보지 않는다. 원본과 맞는 수인지는 T277-132의 통합 시험이 본다.

**넣는 때.** 스냅샷을 만드는 transaction에서 서버가 `batch_state`가 `차수열림`·`전송전확인`·`검토대기`·`전달실패`인 차수에만 넣는다. §27.8의 대상 차수와 같고 자체 출고도 같다. 다시 보내다 실패한 차수(`전달실패`, `sent=true`)도 넣는다. 보내는 중(`전송중`·`사람확인대기`·`판매자발송대기`·`방확인대기`)은 처음이든 다시 보내는 것이든 비운다. 이미 보낸 차수(`전달됨`·`무응답`·`확인완료`·`링크잠김`·`링크만료`)와 `취소됨`도 비운다. 비교는 SQL에서 한다. JS `Date`는 `scheduled_at`의 마이크로초를 자르므로 서버에서 견주면 예정 시각 바로 옆의 기한에서 CHECK와 답이 갈릴 수 있다. 저장한 뒤에는 고칠 수 없다. 앱에는 UPDATE 권한이 없고(42501), 권한이 있는 역할도 기존 `so_read_snapshot_guard`가 막는다(23514 "읽기 snapshot 변경 금지"). 이 판은 DB 함수를 고치지 않았다.

**읽는 법.** 첫 페이지와 뒤 페이지가 같은 함수 하나를 쓴다. 기한, 예정 시각, `read_snapshots.as_of`만 본다. 지금 시각이나 `order_items.dispatch_due_at`을 다시 읽지 않는다.

<!-- sql:dispatch-deadline -->
```sql
SELECT d.batch_id, d.scheduled_at, d.earliest_dispatch_due_at, d.late_order_count, s.as_of
FROM read_snapshot_dispatches d
JOIN read_snapshots s ON s.seller_id = d.seller_id AND s.id = d.snapshot_id
WHERE d.seller_id = :seller AND d.snapshot_id = :snapshot
ORDER BY d.scheduled_at, d.batch_id
```

1. `late_order_count`가 NULL이면 까닭(모름, 대상 아님)과 관계없이 기한 상세(`dispatchAttention`)를 통째로 생략한다. 0이나 "급하지 않음"으로 내지 않는다.
2. 기한이 `scheduled_at`보다 앞이거나, 그 기한의 긴급 시각(R315의 표, `deadlineUrgentAt`)이 `as_of`와 같거나 앞이면 `shipping_deadline`이다.
3. 아니고 `scheduled_at` 30분 전이 `as_of`와 같거나 앞이면 `dispatch_schedule`이다.
4. 둘 다 아니면 `none`이다.

기한이 KST 23:59:59.999이면 날짜만 온 것이고 나머지는 시각까지 온 것이다. 짐작이 아니라 원본의 CHECK가 지키는 저장 규칙이다(§27.8). 넣은 값 그대로 읽힌다. R315의 표는 기한이 이르면 긴급 시각도 이르거나 같으므로 가장 이른 기한 하나로 충분하다. 할 일 줄의 `urgent`도 저장할 때 같은 함수로 정하고 `due_at`에는 같은 기한을 넣는다.

**수량은 요청 시점 값인데 이 두 값은 고정하는 까닭.** 수량(R322)은 판정이나 순서의 근거로 쓰이지 않아 지금 값이 맞는 값이다. 기한과 초과 수는 스냅샷에 이미 고정된 긴급 표시와 순서의 근거다. 원본 `dispatch_due_at`은 고쳐 쓰는 값이고 이력이 없어, 지금 값으로 다시 읽으면 "급함"인데 까닭이 없거나 까닭은 있는데 급하지 않은 줄이 생긴다.

**적용 순서와 되돌리기**

1. migration 두 파일을 먼저 적용한다. 지금 서버는 두 열을 모른 채 그대로 저장하고 값은 NULL이다. 첫 파일은 `order_items`와 이 표에 읽기도 막는 잠금(ACCESS EXCLUSIVE)을 짧게 건다(`lock_timeout` 5초). 다만 `order_items`를 먼저 잡으므로, 그 상태로 `read_snapshot_dispatches`의 잠금을 기다리는 동안에는 `order_items`의 읽기도 막힌다. 최대 5초를 기다린 뒤 55P03으로 실패하고 모두 되돌아간다. 기존 행은 다시 쓰지 않는다. 기존 주문을 훑는 것은 둘째 파일이고 주문의 읽기와 쓰기를 막지 않는다(§27.8).
2. 그 뒤에 두 값을 넣고 읽는 서버(T277-132)를 배포한다. 서버가 먼저 나가면 없는 열(42703) 때문에 홈 저장이 실패한다.

되돌릴 때는 거꾸로 한다. **두 열을 쓰는 서버를 먼저 되돌리고** down을 실행한다. down은 두 파일을 하나씩 되돌리며 언제나 된다. 다만 고정한 두 값이 사라지고, 다시 올려도 돌아오지 않는다(그 행은 모름이 된다). 원본에서 다시 세어 채우지 않는다. 새로 만드는 스냅샷부터 값이 다시 들어간다. 서버만 되돌릴 때는 DB를 그대로 둔다. 운영 DB에는 적용하지 않았다.

**시험.** `packages/db/scripts/verify-home-snapshot-deadline.ts`(HD01~HD07, `db:verify`에 포함)가 격리 PG17에서 확인한다. 위의 읽는 SQL은 이 문서에서 읽어 그대로 실행한다. 읽는 법 1~4의 판정은 서버 몫이라 여기서 시험하지 않는다.

**"다시 급해지는 때"(`read_snapshot_dispatches.urgent_again_at?`, T277-184).** "기다리기"를 고른 보낼 발주가 다시 긴급이 되는 때다. 정하는 법은 API 계약의 보낼 발주에 있고(예정 발주 30분 전과 기다리기를 고르지 않은 주문의 기한 기준 시각 가운데 이른 때), 이 판은 자리만 만들었다. 채우는 것은 T277-199다.

- 값이 있으면 유한한 때이고 `late_order_count`가 NULL이 아니어야 한다(CHECK `read_snapshot_dispatches_urgent_again`, 23514).
- NULL은 `late_order_count`가 NULL이면 계산하지 않음, 아니면 다시 급해질 때가 없음이다. 옛 행은 모두 NULL이다.

남은 것: 두 값을 세어 넣는 서버와 원본 대조(T277-132), `urgent_again_at`과 "기다리기"의 반영(T277-199).

### 24.11 발송 확정과 닫힌 차수의 빈틈 (T277-176)

migration은 `20261224090000_dispatch_freeze_guard.sql`이다. 표, 열, 색인은 늘지 않는다.

| 막는 것 | 어디서 | 거부 |
| --- | --- | --- |
| `frozen_at` 없는 `전송중`(TRN-PO-03·04·08·10·14) | CHECK `purchase_orders_sending_frozen` | 23514, `CONSTRAINT` 필드에 제약 이름 |
| 확정한 차수의 줄을 다른 차수로 옮기기 | `so_self_list_guard`(`po_lines`의 `z_self_dispatch`) | 23514 "전송 확정 차수의 발주 줄을 다른 차수로 옮길 수 없음" |
| 취소된 차수에 줄 넣기·옮겨 넣기 | `so_self_list_guard`(`z_self_dispatch`·`z_self_dispatch_insert`) | 23514 "취소된 차수에 발주 줄을 넣을 수 없음" |
| 취소된 차수에 배정 넣기·옮겨 넣기 | `so_self_assignment_guard`(`po_assignments`의 `z_self_dispatch`) | 23514 "취소된 차수에 배정을 넣을 수 없음" |
| 남은 줄(§23.1)이나 배정을 두고 TRN-PO-05·38·39·41로 닫기. T277-206부터 34·35·36·42도 | 새 함수 `so_closed_batch_guard`(`state_events`의 지연 제약 트리거 `handoff_left_empty`) | commit에서 23514 "남은 발주 줄이 있는 차수는 취소할 수 없음", "배정이 남은 차수는 취소할 수 없음" |
| 취소됨이 아닌 차수의 위 사건 | 같은 함수의 첫 줄 | 23514 "차수를 닫은 사건은 취소됨으로 바꾼 뒤에 기록" |

- **전송중을 CHECK로 막은 까닭.** INSERT와 UPDATE의 모든 길을 한 줄이 덮고, 뒤의 작업이 trigger 함수를 통째로 바꿔도 남고, 이미 어긋난 행이 있으면 적용이 멈춘다. trigger 안에 넣는 안은 이 셋이 없어 버렸다. 상태와 `frozen_at`은 한 UPDATE로 쓰거나 `frozen_at`을 먼저 쓴다. CHECK는 미룰 수 없으므로 상태를 먼저 쓰고 뒤에 채우는 순서는 같은 transaction이어도 거부된다. 채운 `frozen_at`은 `so_snapshot_immutable`이 비우지도 바꾸지도 못하게 한다.
- **떠나는 차수를 `so_freeze_guard`에서 보지 않은 까닭.** 그 함수는 BEFORE라 상품주문보다 먼저 옛 차수를 잠그게 된다. 지금 자리는 `z_mutation_lock`(T277-226 전에는 `z_mutation_propagate`, §12.1)이 두 차수를 이미 잠근 뒤다.
- **닫기는 commit 때의 모습으로 본다.** 같은 transaction 안에서는 닫고 나서 옮겨 나가도 된다. 닫은 뒤에 넣는 것은 바로 거부된다. 앱이 `SET CONSTRAINTS handoff_left_empty IMMEDIATE`로 검사를 당기면 사건을 쓰는 순간에 본다. 그래서 함수는 차수가 이미 `취소됨`인지부터 본다. 이 조건이 없으면 사건, 줄과 배정, 상태의 차례로 써서 주문이 남은 취소된 차수를 저장할 수 있다. 검사를 당길 때는 비우기, 상태, 사건의 차례로 쓴다. 미룰 때는 상태와 사건의 차례를 가리지 않는다.
- **옛 제외가 남은 채 돌아온 주문.** T277-205부터 남은 줄로 센다. 그래서 위 닫기는 "남은 발주 줄이 있는 차수는 취소할 수 없음"으로 거부된다. 그 앞의 판은 이 줄을 세지 않아 배정 검사가 대신 막았고, 배정이 없으면 줄이 남은 채 닫혔다. 그렇게 닫힌 차수는 아래 조회의 `open_line`에 나온다.
- **배정을 따로 세는 까닭.** 확정할 때 제외한 주문은 남은 줄이 아니지만 배정은 남아 있다. 그대로 닫으면 그 주문은 다음 차수에 넣을 때 `23505`(`po_assignments_pkey`)가 난다.
- **그대로인 것.** 줄 종료, 아래 방법의 이월, 취소된 차수에서 옮겨 나가기, 확정 전 차수 사이의 옮기기, TRN-PO-15·34·35·36의 조건, 5년 기록 파기. TRN-PO-34·35·36은 T277-206에서 배정 0건이 더해졌고 15는 그대로다.

**주문을 다른 차수로 옮기는 방법은 하나다.** 확정했든 취소됐든 같고, 확정할 때 제외한 주문도 같다. 한 transaction에서 이 차례로 쓴다.

1. `so_lock_mutation_roots`로 공급처(옛 곳과 새 곳) → 상품 → 옵션 → 상품주문 → 두 차수를 먼저 잠그고 다시 읽는다. §23.7의 순서에 상품과 옵션이 더 든 것이다. 양식 저장과 품목명 저장이 이 둘도 잠근다.
2. 옛 줄을 끝낸다(`po_lines.ended_at`). 이미 끝난 줄은 그대로 둔다. 떠나는 차수에 제외 기록을 남기는 전이(TRN-ORD-35 등)면 여기서 적는다. 확정한 차수에는 적지 않는다(§23.1, 자체 출고는 DB가 거부한다).
3. 배정을 푼다(`so_release_ended_assignment`). 배정이 없던 줄이면 건너뛴다. 그대로 부르면 23514("끝난 줄의 배정 없음")다.
4. 공급처가 바뀌면 이행의 공급처(`fulfillment_runs.supplier_id`)를 바꾼다. 대체 공급처는 TRN-ORD-18이, 상품의 공급처나 연결을 바꾼 옮기기는 TRN-ORD-46·47이 이 일을 함께 한다(§27.6.1). 사건 없이 바꾸면 commit에서 거부된다. 이 자리여야 끝나지 않은 줄의 공급처와 이행의 공급처가 어긋나는 때가 없다.
5. 새 차수에 줄과 배정을 넣는다. 줄의 공급처는 새 차수의 공급처다.
6. 새 차수에서 뺄 주문이면 제외 기록을 새 줄 뒤에 적는다. 줄이 먼저 없으면 23514("제외할 발주 줄이 먼저 있어야 함")다. 떠난 차수의 제외 기록은 옛 줄의 것이라 고치지도 옮기지도 않는다(§16.2).

1의 자리는 DB가 강제하지 않는다. 빠뜨리면 양식 저장이나 닫기와 교착(`40P01`)할 수 있다. 4를 빠뜨리면 T277-206부터 commit이 23514("끝나지 않은 발주 줄과 이행의 공급처가 다름")로 거부된다.

줄과 배정의 `batch_id`를 함께 UPDATE하는 방법은 쓰지 않는다. 확정한 차수에서는 줄의 UPDATE가 위 표의 23514로 거부된다. 확정하지 않은 차수에서도 제외 기록이 있는 줄은 commit에서 23503(`po_exclusions_line`)으로 거부된다. UPDATE 문장은 통과하고 commit에서야 실패한다. 제외가 없는 줄은 저장되지만, 확정과 제외 여부에 따라 방법을 가르지 않도록 서버는 위 방법만 쓴다. 위 방법은 제외한 줄도 옮긴다. UPDATE로 옮길 수 있는 것은 배정뿐이다(새 차수에 새 줄을 넣고 배정이 그 줄을 가리키게 함). 이때 옛 줄을 끝내지 않으면 옛 차수에 남은 줄로 세므로 이것도 서버는 쓰지 않는다. 자체 출고 차수의 배정과 줄 종료에는 §24.4의 조건이 더 걸린다.

**DB가 막지 않는 것**

| 경로 | 지금 |
| --- | --- |
| TRN-PO-15로 닫을 때 남은 줄과 배정 | 저장된다. DB로 막지 않기로 했다. 재확인에서 보낼 주문이 0건인 차수라, 보류되거나 필수 칸이 빈 주문이 남는 것이 정상이다(SCN-PO-18). 배정은 서버가 닫을 때나 보류를 풀 때 위 방법으로 옮긴다. 새로 넣는 것은 막힌다 |
| 취소된 차수의 제외 기록을 되돌리기(`override_by`) | 확정하지 않고 취소된 외부 차수는 저장되고, 제외했던 줄이 끝나지 않았으면 남은 줄(§23.1)이 다시 생긴다. 고정본 없이 확정한 뒤 취소된 차수에서 확정할 때 빠진 줄을 되살리는 것은 T277-321부터 거부한다(§16.5). 배정은 못 넣으므로 그 주문은 다른 차수에 넣을 수 있다. 끝난 줄을 되살리는 길은 T277-194가 막았다(§24.12) |
| 양식 고정본이 있는 차수의 줄 옮기기 | 이 판 전부터 `batch_template_line_snapshots`의 FK가 23503으로 막는다. 이 판은 고정본이 없는 차수까지 막는다 |

제외 기록만 지우거나 다른 차수로 옮기는 것은 저장되지 않는다. 앱 역할에는 `po_exclusions`의 DELETE 권한이 없다(42501). `batch_id`를 바꾸면 그 차수에 그 줄이 없어 commit에서 23503(`po_exclusions_line`)이고, `line_id`까지 바꾸면 23514("제외한 줄 변경 금지")다. 옮기기는 T277-205 앞의 판에서는 저장됐다. 확정하지 않은 차수에서 줄, 배정, 제외의 `batch_id`를 한 transaction에서 모두 바꾸면 저장되지만 서버는 쓰지 않는다. 줄이 없던 옛 행(`line_id`가 NULL)은 FK가 보지 않지만 아무 줄도 빼지 않는다.

**적용 순서와 잠금**

1. 아래 세는 조회를 먼저 돌린다.
2. migration을 적용한다. 발주를 보내는 서버보다 먼저다. 지금 서버에는 발주를 보내거나 차수를 닫는 코드가 없다. `purchase_orders`에 읽기도 막는 잠금(ACCESS EXCLUSIVE)을 짧게 걸고 `state_events`에 쓰기를 막는 잠금을 건다. `lock_timeout` 5초이고 실패하면 적용된 것 없이 되돌아가므로 다시 실행한다. `state_events`를 먼저 잡고 `purchase_orders`를 읽는 transaction과 겹치면 교착(`40P01`)으로 실패할 수 있다. 이때도 판 번호는 그대로이고 다시 실행하면 된다(격리 PG17에서 dbmate로 재현). CHECK를 검증하며 `purchase_orders`를 한 번 읽는다.

**적용 전에 세는 조회.** owner(`sellerorder_owner`)로 실행한다. 앱 역할은 행 수준 보안 때문에 0건으로 보인다.

<!-- sql:dispatch-freeze-preflight -->
```sql
SELECT 'sending' AS kind, p.seller_id, p.id AS batch_id, NULL::uuid AS order_item_id
FROM purchase_orders p WHERE p.state = '전송중' AND p.frozen_at IS NULL
UNION ALL
SELECT 'open_line', p.seller_id, p.id, i.order_item_id
FROM purchase_orders p CROSS JOIN LATERAL unnest(so_handoff_open_items(p.seller_id, p.id)) AS i(order_item_id)
WHERE p.state = '취소됨'
UNION ALL
SELECT 'assignment', p.seller_id, p.id, a.order_item_id
FROM purchase_orders p JOIN po_assignments a ON a.seller_id = p.seller_id AND a.batch_id = p.id
WHERE p.state = '취소됨'
ORDER BY 1, 2, 3, 4
```

| 나온 것 | migration | 할 일 |
| --- | --- | --- |
| `sending` | **멈춘다**(55000, 적용된 것 없음). 실제 확정 시각은 알 수 없어 지어내지 않는다 | 그 차수가 정말 나갔는지 `delivery_attempts`와 `jobs`로 확인한다. 결과가 있으면 TRN-PO-06이나 07로 끝낸 뒤 다시 적용한다. 확인되지 않으면 07로 넘겨짚지 말고 판매자에게 확인한다(두 번 보낼 수 있다). 다시 보낼 차수는 그때 `frozen_at`을 함께 쓴다 |
| `open_line`, `assignment` | 건수를 WARNING으로 남기고 적용한다. 행은 고치지 않는다. **dbmate는 이 WARNING을 화면에 보여 주지 않고** PostgreSQL 로그에만 남으므로 위 조회로 먼저 센다 | 그 주문을 위 방법으로 다음 차수로 옮긴다. 적용한 뒤에도 옮겨 나가기는 된다. TRN-PO-15로 닫은 차수의 보류된 주문은 그대로 두어도 된다 |

발주를 보내는 서버가 아직 없으므로 모두 0건이어야 한다. **운영 DB에는 적용하지 않았고 운영 건수도 세지 않았다.**

**되돌리기 메모.** down은 언제나 된다. 새 규칙으로 저장한 행은 직전 판에서도 모두 올바르다. CHECK, 트리거, 새 함수를 지우고 두 함수의 본문을 직전 판으로 되돌린다. down 뒤에는 위의 빈틈이 다시 열린다. 그 사이 확정 없는 전송중이 생기면 다시 올릴 때 55000으로 멈춘다. 서버만 되돌릴 때는 DB를 그대로 둔다.

**시험** (`packages/db/scripts`, 격리 PG17)

| 명령 | 보는 것 |
| --- | --- |
| `verify-dispatch-freeze.ts`(DF01~DF09, `db:verify`) | 위 거부마다 SQLSTATE와 제약이나 함수와 문구, 그대로여야 하는 길, 닫기 검사를 IMMEDIATE로 당긴 닫기, §6.7의 업무 키, 5년 파기, 판매자 격리와 권한, 규칙을 하나씩 뺐을 때 저장됨 |
| `verify-dispatch-freeze-concurrency.ts`(DC01~DC04, `db:verify`) | 앱 역할의 두 세션으로 닫기와 넣기 56가지, 확정과 줄 옮기기, 엇갈려 옮기기. 여섯 연결을 섞어 돌려 교착 0건 |
| `verify-dispatch-freeze-upgrade.ts`(DU01~DU04, `db:verify:migrations`) | 직전 판의 자료 보존, 바뀐 함수 둘의 본문, 위 조회와 55000·WARNING, 되돌리기와 다시 올리기의 구조 같음 |

**시간**(격리 PG17.12, 2026-12-24). 직전 판과 이 판의 DB를 하나씩 두고 번갈아 쟀다. 값은 ms의 중앙값(최소~최대)이다. "commit 검사"는 `SET CONSTRAINTS ALL IMMEDIATE`다.

| 한 일 | 횟수, 1분 부하 | 직전 판 | 이 판 |
| --- | --- | --- | --- |
| 주문 하나의 줄과 배정 저장(commit 검사 포함) | 5번, 7.9~16.0 | 2.6(1.8~3.2) | 2.8(2.1~3.2) |
| 줄 5,000개인 차수에 주문 하나 저장 | 위와 같음 | 5.9(5.6~6.3) | 5.7(4.9~6.6) |
| 한 차수에 발주 줄 5,000개 INSERT | 위와 같음 | 5,470(4,837~6,067) | 4,651(4,057~5,632) |
| 그 commit 검사 | 위와 같음 | 1,283(1,269~2,907) | 1,762(1,251~2,739) |
| 배정 5,000개 INSERT | 위와 같음 | 7,124(6,974~7,434) | 7,237(6,096~7,760) |
| 그 commit 검사 | 위와 같음 | 3,883(3,734~6,582) | 3,840(3,739~5,759) |
| 줄 5,000개가 끝난 차수를 TRN-PO-38로 닫기 | 위와 같음 | 1,178(1,148~1,222) | 1,168(1,141~1,381) |
| 줄 5,000개 INSERT(다시 잼) | 7번, 8.9~11.3 | 5,091(3,879~6,042) | 6,040(5,614~6,946) |
| 그 commit 검사(다시 잼) | 위와 같음 | 1,752(1,034~1,947) | 1,751(1,266~1,991) |

같은 컴퓨터의 다른 일 때문에 값이 크게 흔들려 줄 INSERT의 앞뒤 차이는 두 번의 방향이 서로 반대다. 그래서 `EXPLAIN ANALYZE`로 트리거마다의 시간을 네 번 더 쟀다(1분 부하 6.6~33). 줄 5,000개에서 이 판이 고친 `z_self_dispatch_insert`의 최소는 221 → 226 ms, 문장 전체의 최소는 3,925 → 3,911 ms다. 대부분은 고치지 않은 `z_mutation_propagate`(최소 3,631 → 3,606 ms)가 쓴다(T277-226이 문장마다로 바꿈, §12.1). 차수가 있는지 보던 조회를 상태까지 읽게 바꿨을 뿐 줄 하나에 조회가 늘지 않는다. `po_lines`와 `po_assignments`에는 지연 트리거를 더하지 않아 commit의 일도 그대로다. 닫기의 새 검사는 TRN-PO-05·38·39의 사건에서만 돈다(T277-184가 41을 더함).

### 24.12 남은 주문과 오늘 보낸 주문, 끝난 줄의 고정 (T277-194)

근거는 R297·R301·R303·R357이다. migration은 `20261224110000_snapshot_remaining.sql`이다. 열 하나, 함수 넷, 트리거 여섯이 늘고 이 migration은 기존 함수와 데이터를 바꾸지 않는다. 그 뒤 **T277-206(`20261225020000_supplier_switch.sql`)이 `so_line_end_time`을 바꿔** 차수의 첫 사건보다 이른 종료 시각을 거부하게 했다. 아래 표와 본문은 바뀐 뒤의 모습이다.

| 더한 것 | 어디서 | 하는 일과 거부 |
| --- | --- | --- |
| `read_snapshot_dispatch_items.remaining boolean NULL` | 트리거 `read_snapshot_remaining`(BEFORE INSERT), 함수 `so_read_snapshot_remaining` | 그 차수에 그 상품주문의 남은 발주 줄(§23.1)이 하나라도 있으면 true, 없으면 false. 서버가 비우면 DB가 채우고, 다른 값을 넣으면 23514 "남은 주문 표시와 발주 줄 불일치" |
| 끝난 줄의 고정 | `po_lines`의 트리거 `po_line_ended_once`(BEFORE UPDATE), 함수 `so_line_end_guard` | 이미 찬 `ended_at`을 비우거나 다른 값으로 바꾸면 23514 "끝난 발주 줄의 종료 시각은 고치거나 비울 수 없음" |
| 처음 끝내는 시각 | `po_lines`의 트리거 `zz_po_line_end_time`(AFTER UPDATE), `zz_po_line_end_time_insert`(AFTER INSERT), 함수 `so_line_end_time` | `ended_at`이 NULL에서 값이 되거나 처음부터 찬 줄을 넣을 때만 본다. 지금(`clock_timestamp()`)보다 뒤면 23514 "발주 줄의 종료 시각은 지금보다 뒤일 수 없음", 그 차수의 `delivered_at`과 같거나 앞이면 23514 "전달된 차수의 발주 줄은 전달보다 늦은 시각으로만 끝낼 수 있음", 그 차수의 첫 사건(`state_events.occurred_at`의 최솟값)보다 앞이면 23514 "보내기를 시작한 차수의 발주 줄은 그보다 이른 시각으로 끝낼 수 없음"(T277-206) |
| 전달 시각 | `purchase_orders`의 지연 제약 트리거 `batch_delivery_time`(UPDATE), `batch_delivery_time_insert`(INSERT), 함수 `so_batch_delivery_time` | `delivered_at`이 실제로 바뀌거나 처음부터 찬 행만 commit 때 본다. 지금보다 뒤면 23514 "발주서의 전달 시각은 지금보다 뒤일 수 없음" |

**`remaining`.**

- **NULL은 이 열이 생기기 전의 행뿐이고 "모름"이다. false나 0건으로 읽지 않는다.** 새 행은 열을 모르는 서버가 넣어도 채워진다. 저장한 뒤에는 고칠 수 없다. 앱에는 UPDATE 권한이 없고(42501), 권한이 있는 역할도 `so_read_snapshot_guard`가 막는다(23514 "읽기 snapshot 변경 금지").
- 차수에 같은 상품주문의 줄이 둘 이상일 수 있다(끝난 줄과 새 줄). 하나라도 남았으면 true다.
- 남은 줄인지는 `ended_at IS NULL`과 `so_self_line_kept`로 본다. 제외 조건을 새 함수에 또 적지 않으므로 그 함수가 바뀌면 함께 따라간다. 결과는 `so_handoff_open_items`에 그 상품주문이 드는지와 같다. 그 함수는 차수 전체를 읽으므로 행마다 부르지 않는다.
- **차수의 상태는 보지 않는다.** TRN-PO-15로 닫은 차수에는 끝나지 않은 줄이 남을 수 있어 `취소됨`인데 true일 수 있다. 보낼 주문을 셀 때는 읽는 쪽이 `batch_state`로 취소된 차수를 뺀다.
- 함수는 `SECURITY DEFINER`다. 판매자 범위는 먼저 도는 `read_snapshot_guard`가 확인한 `NEW.seller_id`로 좁힌다.

**끝난 줄의 고정.** 확정 전과 뒤, `self`·`manual`·`trade_link`·`portal`, 차수의 상태를 가리지 않는다. 줄 종료(NULL에서 값으로), 같은 값을 다시 쓰는 UPDATE, 다른 열의 UPDATE, 배정 해제는 이 트리거가 막지 않는다. 다른 열과 함께 바꾸는 UPDATE와 `INSERT … ON CONFLICT DO UPDATE`는 막는다. 파기는 DELETE라 이 트리거가 돌지 않는다. 5년 기록 파기는 돌려 확인했고, 탈퇴 파기(`so_purge_account`)는 아직 55000으로 막혀 있어 돌려 보지 않았다. OLD와 NEW만 보므로 표를 읽지 않고 새 잠금도 없다. 자체 출고의 "확정보다 늦은 시각"(§24.4)은 줄을 처음 끝낼 때 그대로 본다. `so_self_list_guard`에 있던 끝난 줄 검사는 이 트리거가 먼저 거부하므로 닿지 않지만 지우지 않았다.

**처음 끝내는 시각.** 경로와 차수의 상태를 가리지 않는다. 다시 전달한 차수는 마지막 전달과 견준다. 사건이 하나라도 있는 차수는 전달되지 않았어도 첫 사건과 견주며, 첫 사건과 같은 시각은 된다. 아직 사건이 없는 차수는 미래인지만 본다.

- 막으려는 것은 둘이다. 보내기 transaction이 차수를 잠근 사이 다른 세션이 `UPDATE po_lines SET ended_at=clock_timestamp()`를 실행하면 시각이 기다리기 전에 정해져, 전달보다 앞선 채 저장되고 보낸 주문에서 빠진다. 반대로 전달 전에 미래 시각으로 끝낸 줄은 전달된 줄로 세어진다. 미래에 끝난 줄을 처음부터 넣고 확정해 전달해도 같아서 INSERT에도 건다.
- **첫 사건과 견주는 까닭(T277-206).** 보내기를 시작한 뒤에 끝낸 줄을 그 전에 끝난 것처럼 적지 못하게 한다. 사건은 고칠 수 없고 첫 사건의 시각은 뒤로 가지 않으므로, 그 규칙이 걸린 줄이 첫 사건보다 먼저 끝났다고 적혀 있으면 정말로 차수가 움직이기 전에 끝난 것이다. `so_run_left_sent`가 이것을 근거로 쓴다(§27.6.1).
- `po_line_freeze`와 `z_mutation_lock`(T277-226 전에는 `z_mutation_propagate`, §12.1)이 차수를 잠근 뒤에 읽어야 기다리는 사이 commit된 전달과 사건을 본다. 그래서 AFTER이고 이름이 `z_mutation_lock`보다 뒤다. 새 잠금은 없다. 두 잠금 가운데 하나만 있어도 기다린다. 둘 다보다 먼저 읽게 바꾸면 틀린 시각이 저장되는 것을 두 세션 시험이 본다(`verify-supplier-switch-concurrency.ts`).
- **서버 규칙.** 줄을 끝낼 때는 차수를 먼저 잠그고, 그 뒤에 DB 시각(`clock_timestamp()`)을 쓰고, `WHERE ended_at IS NULL`을 붙인다. 이 순서면 겹쳐도 거부되지 않는다. 잠그지 않고 끝내다가 23514를 받으면 새 transaction에서 이 순서로 다시 한다. 전달되지 않았으면 첫 사건과 지금 사이, 전달됐으면 전달 뒤와 지금 사이의 틀린 시각은 DB가 가리지 못한다.

**전달 시각.** 줄을 처음 끝내는 규칙과 함께 있어야 한다. 전달 시각이 미래이면 지금 시각은 "전달보다 늦은 시각으로만"에, 전달 뒤의 시각은 "지금보다 뒤일 수 없음"에 걸려 그때까지 그 차수의 줄을 전혀 끝낼 수 없다.

- **서버는 `state_events.recorded_at`을 넣지 않고 기본값에 맡긴다.** 그러면 `state_events_check1`(`recorded_at >= occurred_at`)이 미래의 전달을 사건에서 먼저 거부한다. 앱 역할은 `recorded_at`을 넣을 수 있어 그 검사만으로는 막히지 않는다.
- commit 때 보는 까닭은 정상 전달을 새로 거부하지 않기 위해서다. 기본값 `recorded_at`은 commit보다 늦지 않으므로 사건의 검사를 통과한 전달은 이 검사도 통과한다. 바로 보면 앱 시계가 조금 빠른 전달이 차수를 먼저 고칠 때 거부된다.
- `delivered_at`이 그대로인 상태 전이는 보지 않는다. 이미 저장된 미래 값은 다시 전달(TRN-PO-12·14·06)해 바른 시각을 적으면 풀린다.

**끝난 줄을 다룰 때.**

- 취소했다가 철회한 주문을 확정 전 차수에 다시 넣을 때는 **새 줄**을 넣는다. 끝난 줄을 되살리지 않는다.
- 서버는 줄을 끝낼 때 `WHERE ended_at IS NULL`을 붙인다. 두 세션이 같은 줄을 끝내면 뒤의 세션은 앞의 세션을 기다린 뒤 0건이 된다. 조건이 없으면 뒤의 세션이 23514를 받는다. REPEATABLE READ에서는 조건과 상관없이 40001이다.

**스냅샷에 넣을 줄.** 남은 줄과, 스냅샷 기준일(한국 시간)에 전달된 줄이다. 기준일은 `read_snapshots.work_to` 앞의 24시간이다.

| 차수 | 넣을 줄 | 오늘 보낸 수 | 남은 수 |
| --- | --- | --- | --- |
| 전달된 적 없음 | 남은 줄 | 0 | 그 줄 |
| 오늘 전달, 지금 전달실패 아님 | 오늘 전달된 줄 | 그 줄 | 해당 없음(보낼 것이 아님) |
| 어제까지 전달, 지금 전달실패 | **남은 줄만** | 0 | 그 줄 |
| 오늘 전달, 지금 전달실패 | 오늘 전달된 줄. 남은 줄은 그 안에 든다 | 모두 | `remaining`인 줄 |
| 오늘 전달된 뒤 취소됨(TRN-PO-36) | 오늘 전달된 줄 | 전달 당시 수 | 0 |
| 전달된 적 없이 취소됨 | 넣지 않음 | 0 | 0 |
| 자체 출고 | 두 수에 넣지 않음 | 해당 없음 | 해당 없음 |

- **전달된 줄**은 원본의 전달된 사건으로 고른다. `state_events`에서 `to_state='전달됨'`이고 TRN-PO-37·40이 아닌 사건 e마다, 제외되지 않았고 `ended_at IS NULL OR ended_at > e.occurred_at`인 줄이다. 전달 시각과 같은 시각에 끝난 줄은 전달된 줄이 아니다. `purchase_orders.delivered_at`은 다시 보내면 덮어쓰므로 이것만으로 줄을 고르지 않는다. 09:00에 전달, 10:00에 한 줄 종료, 15:00에 다시 전달했으면 그 줄도 오늘 보낸 주문이다.
- 저장한 뒤에는 `read_snapshot_dispatches.delivered_at`의 한국 날짜가 기준일이면 그 차수에 저장한 줄이 모두 오늘 보낸 주문이다. 다음 페이지에서 `po_lines`를 다시 읽지 않는다.
- **어떤 줄을 넣는지는 DB가 강제하지 않는다.** 어제 전달된 차수의 끝난 줄을 잘못 넣어도 `remaining=false`라 남은 수가 커지지 않는다. 넣어야 할 줄을 빠뜨린 것은 DB가 알지 못한다.

**두 수를 세는 법(R301·R303).**

1. "오늘 보낸 주문"의 합계는 실제로 보낸 때가 오늘인 상품주문을 **한 번씩** 센다.
2. 발주서별 수는 그 발주서로 실제로 보낸 상품주문 수다. 같은 주문을 오늘 A와 B에 보냈으면 합계는 1, A와 B는 각각 1이다. **발주서별 수를 더해 합계를 만들지 않는다.** 어제 A, 오늘 B면 오늘 1건이다.
3. 뒤에 품절이나 취소로 끝나도 둘 다 줄이지 않는다.
4. 셀지는 닫은 전이의 번호나 까닭이 아니라 **전달된 사건이 있는지**로 정한다. 오늘 전달된 뒤 취소됨이면 남은 주문은 0, 오늘 보낸 주문은 전달 당시 수다. 전달된 적 없이 취소된 차수는 둘 다 0이다.
5. 여러 날을 합치는 "자리를 비운 동안"은 다르다. 그쪽은 주문을 처음 보낸 날에 한 번만 센다(BR-026, §28.4).

**스냅샷만 읽어 두 수를 내는 조회.** `batch_id`가 NULL인 행이 합계다. 차수별 행은 다시 보낼 것이나 오늘 보낸 것만 나온다. 합계의 남은 주문은 예정일이 오늘이거나 지난 차수만 센다(§18.4 Q06 ①).

<!-- sql:home-dispatch-counts -->
```sql
WITH base AS (
  SELECT s.work_to - interval '24 hours' AS day_from, s.work_to AS day_to,
    (SELECT count(*) > 0 AND bool_and(c.state = 'complete') FROM read_snapshot_coverage c
     WHERE c.seller_id = s.seller_id AND c.snapshot_id = s.id AND c.dataset = 'dispatches') AS known
  FROM read_snapshots s WHERE s.seller_id = :seller AND s.id = :snapshot
), stored AS (
  SELECT d.batch_id, i.order_item_id, i.remaining, d.scheduled_at < b.day_to AS due,
    (NOT d.sent OR d.batch_state = '전달실패') AND d.batch_state <> '취소됨' AS to_send,
    d.sent AND d.delivered_at >= b.day_from AND d.delivered_at < b.day_to AS sent_today
  FROM base b
  JOIN read_snapshot_dispatches d ON d.seller_id = :seller AND d.snapshot_id = :snapshot
  LEFT JOIN read_snapshot_dispatch_items i ON i.seller_id = d.seller_id AND i.snapshot_id = d.snapshot_id AND i.batch_id = d.batch_id
  WHERE d.channel_snapshot IS DISTINCT FROM 'self'
)
SELECT x.batch_id,
  CASE WHEN b.known AND count(*) FILTER (WHERE x.to_send AND x.order_item_id IS NOT NULL AND x.remaining IS NULL) = 0
    THEN count(DISTINCT x.order_item_id) FILTER (WHERE x.to_send AND x.remaining) END AS remaining_orders,
  CASE WHEN b.known THEN count(DISTINCT x.order_item_id) FILTER (WHERE x.sent_today) END AS sent_today_orders
FROM base b JOIN stored x ON x.to_send OR x.sent_today
GROUP BY x.batch_id, b.known
UNION ALL
SELECT NULL,
  CASE WHEN b.known AND count(*) FILTER (WHERE x.to_send AND x.due AND x.order_item_id IS NOT NULL AND x.remaining IS NULL) = 0
    THEN count(DISTINCT x.order_item_id) FILTER (WHERE x.to_send AND x.due AND x.remaining) END,
  CASE WHEN b.known THEN count(DISTINCT x.order_item_id) FILTER (WHERE x.sent_today) END
FROM base b LEFT JOIN stored x ON true
GROUP BY b.known
ORDER BY 1 NULLS LAST
```

- 다 확인하지 못한 스냅샷(`dispatches`가 `complete`가 아니거나 없음)은 두 수가 NULL이다. 보낼 차수에 `remaining`이 NULL인 행이 있으면 남은 수만 NULL이다. **NULL은 모름이고 0으로 내지 않는다.**
- 이 조회는 자체 출고만 뺀다. 눌러야 하는 발주, 저절로 나갈 발주, 경로를 모르는 발주를 가르는 것은 §24.3·§24.6을 따른다. 경로가 NULL인 차수가 있으면 보낼 발주 수로 그대로 쓰지 않는다.

**DB가 막지 않는 것.** 격리 PG17에서 저장되는 것을 확인했다.

| 경로 | 지금 |
| --- | --- |
| 살아 있는 줄을 처음 끝낼 때 전달 뒤와 지금 사이의 틀린 시각을 넣기 | 저장된다. 두 수는 달라지지 않는다. 다시 전달하면 그 전달에 든 줄인지가 틀릴 수 있다. 앱은 차수를 잠근 뒤 DB 시각을 쓴다 |
| 아직 사건이 없는 외부 차수의 줄을 지난 아무 시각으로 끝내기(`-infinity` 포함), 사건은 있고 전달되지 않은 외부 차수의 줄을 첫 사건과 지금 사이의 틀린 시각으로 끝내기 | 저장된다. 끝난 줄이라 남은 줄에 들지 않고, 뒤에 전달해도 전달된 줄이 아니다. 자체 출고는 확정보다 이른 시각을 거부한다 |
| 외부 차수를 전달한 뒤 제외 기록을 더하기 | 저장되고, 양식 고정본이 없는 차수는 원본에서 세는 오늘 보낸 수가 준다. 고정본이 있으면 고정본을 보므로 달라지지 않는다. 이미 만든 스냅샷은 그대로다 |
| 오늘 전달한 뒤 어제 시각의 성공을 다시 적기 | 저장된다. 사건으로 세면 오늘 보낸 주문이지만 `delivered_at`이 어제가 되어 위 조회는 0으로 센다. 앱은 다시 전달할 때 앞선 전달보다 늦은 시각만 적는다 |
| 처음부터 `ended_at`이 찬 줄을 넣기 | 지금이거나 지난 시각이면 확정 전 차수에는 저장된다. 끝난 줄이라 남은 줄에 들지 않고, 뒤에 전달해도 전달된 줄이 아니다. 지금보다 뒤이거나 차수의 첫 사건보다 앞이면 23514다. 확정한 차수에는 어떤 줄도 넣지 못한다 |
| 끝난 줄의 `batch_id`를 다른 차수로 옮기기 | 확정 전 차수 사이에서는 저장된다. 옮긴 때에 이미 지난 종료 시각이라 뒤에 전달해도 전달된 줄이 아니다. 확정한 차수로는 전송중·전달됨·전달실패 모두 `so_freeze_guard`가 23514로 거부한다. 서버는 줄의 `batch_id`를 고치지 않는다(§24.11) |
| 확정 전 차수에서 끝난 줄을 지우고 새로 넣기 | 앱 역할에는 `po_lines`의 DELETE 권한이 없어 42501이다. 줄을 더 넣는 것은 정상 경로다 |

**적용 순서와 잠금.** 옮길 데이터는 없다. 적용하기 직전에 아래 조회로 지금보다 뒤인 시각을 센다. owner(`sellerorder_owner`)로 실행한다. 앱 역할은 행 수준 보안 때문에 0건으로 보인다.

<!-- sql:future-times -->
```sql
SELECT
  (SELECT count(*) FROM purchase_orders WHERE delivered_at > clock_timestamp()) AS future_deliveries,
  (SELECT count(*) FROM po_lines WHERE ended_at > clock_timestamp()) AS future_line_ends
```

**둘 다 0이어야 한다. 0이 아니면 적용하지 말고 알린다.** 끝난 시각은 적용한 뒤 고칠 수 없다. migration은 이 값을 보지 않으며 스스로 멈추지 않는다. 발주를 보내거나 줄을 끝내는 제품 코드가 아직 없어 0건이 정상이다.

이미 되살려진 줄은 흔적이 없어 찾을 수 없다. 발주를 다시 보내는 첫 서버보다 먼저 적용하고, 새 열을 읽거나 쓰는 서버(T277-188)는 그 뒤에 배포한다. 서버가 먼저 나가면 없는 열(42703) 때문에 홈 저장이 실패한다. migration은 `po_lines`와 `purchase_orders`에 쓰기를 막는 잠금(SHARE ROW EXCLUSIVE)을, `read_snapshot_dispatch_items`에 읽기도 막는 잠금(ACCESS EXCLUSIVE)을 짧게 건다. 행을 다시 쓰지 않는다. **한가한 때 적용한다.** 홈을 읽는 transaction이 열려 있으면 up은 그것을 기다리다 5초 뒤 55P03으로 끝나고, 기다리는 동안 새 홈 읽기와 발주서·발주 줄 쓰기도 함께 멈춘다. `lock_timeout`은 5초이고 55P03이나 교착(40P01)으로 실패하면 적용된 것 없이 되돌아가므로 다시 실행한다. **운영 DB에는 적용하지 않았다.**

**되돌리기 메모.** 새 열을 쓰는 서버를 먼저 되돌리고 down을 실행한다. down을 막는 데이터는 없다. 트리거 여섯, 함수 넷, 열을 지운다. `DROP TRIGGER`가 `purchase_orders`, `po_lines`, `read_snapshot_dispatch_items`에 읽기도 막는 잠금(ACCESS EXCLUSIVE)을 걸어, down은 발주서나 발주 줄을 읽는 transaction도 기다리고 기다리는 동안 그 읽기까지 멈춘다. 이것도 한가한 때 하고, 55P03이면 다시 실행한다. 새 규칙으로 저장한 행은 직전 판에서도 모두 올바르다. 사라지는 `remaining`은 길어야 900초짜리 사본의 값이다. 다시 올려도 옛 행은 채우지 않고 NULL(모름)로 둔다. down 뒤에는 끝난 줄을 고치거나 되살리는 길, 틀린 시각으로 처음 끝내거나 처음부터 미래에 끝난 줄을 넣는 길, 미래의 전달을 적는 길이 다시 열린다.

**시험** (`packages/db/scripts`, 격리 PG17). 실행하는 조회가 위와 글자까지 같은지 먼저 대조한다.

| 명령 | 보는 것 |
| --- | --- |
| `verify-snapshot-remaining.ts`(SR01~SR10, `db:verify`) | 경우마다 원본에서 구한 두 수와 스냅샷에서 구한 두 수가 같음, 모든 차수에서 `remaining`과 `so_handoff_open_items`가 같음, 옛 서버의 저장, 페이지 사이의 원본 변경, 모름, 끝난 줄의 고정과 경합, 처음 끝내는 시각과 보내기의 겹침, 전달 시각과 정상 전달의 통과, 파기, 판매자 격리와 권한, 규칙을 하나씩 뺐을 때의 실패, 위 표의 막지 않는 것 |
| `verify-snapshot-remaining-upgrade.ts`(SU01~SU03, `db:verify:migrations`) | 직전 판에서는 되살리기·앞당기기·늦추기와 전달보다 앞서거나 미래인 첫 종료 시각, 처음부터 미래에 끝난 줄, 미래의 전달이 저장됨, 적용 전 조회, 옛 스냅샷 행은 NULL로 남음, 기존 함수의 본문 불변, 되돌리기와 다시 올리기의 구조와 데이터 |

**시간**(격리 PG17.12, 2026-12-24). 직전 판과 이 판의 DB를 하나씩 두고 번갈아 7번 쟀다. 상품주문 5,000건이 든, 전달된 적 없는 차수 하나이고 500건에 제외 기록이 있다. 값은 ms의 중앙값(최소~최대)이다. 1분 부하는 스냅샷 저장이 9.3~17.7, 줄 끝내기가 6.4~7.4이다. 스냅샷 저장은 T277-205와 합치기 전에 쟀다.

| 한 일 | 직전 판 | 이 판 |
| --- | --- | --- |
| 스냅샷에 차수의 상품주문 5,000건 저장(500건씩) | 256(240~291) | 358(352~366) |
| 줄 하나 끝내기 | 2.1(1.7~6.3) | 2.0(1.5~8.2) |
| 줄 1,000개 끝내기 | 835(716~886) | 924(768~1,089) |
| 그 commit 검사 | 53(40~53) | 109(65~159) |
| 줄 5,000개 끝내기 | 4,734(4,188~5,260) | 5,530(4,734~6,240) |
| 그 commit 검사 | 643(633~674) | 826(582~1,080) |

commit 검사의 차이는 전달 시각의 지연 트리거 때문이 아니다. 줄을 끝내면 차수의 판 번호만 바뀌어 `WHEN`에서 걸러진다. 이 트리거가 있는 DB와 뺀 DB를 만드는 차례를 바꿔 가며 줄 1,000개를 13번씩 다시 재면 있음 67·뺌 53, 있음 53·뺌 52로, 나중에 만든 DB인지에 따라 달라졌다(1분 부하 4.8~5.6).

`so_self_line_kept`를 SELECT의 조건 안에서 부르면 첫 줄이 1,303(1,238~1,450)이다. 행마다 함수의 계획을 새로 세우기 때문이라 대입으로 부른다.

## 25. 파일 최초 검사 결과 (T277-142)

G09-E를 닫는다. 근거는 R121(모델 조건부 승인), R252(DB를 API 개정보다 먼저 냄), R253(코드·위치·이름 확정)이다. 기준 main은 `a8649d2`이고 migration은 `20261224030000_file_inspection_results.sql`이다. 새 표 하나, 새 열 하나, 앱이 부르는 함수 두 개, trigger 함수 세 개를 더한다. 기존 함수는 `so_finish_asset_purge` 하나만 바꾼다. 인덱스는 키가 만드는 것 말고는 없다.

**순서.** API 개정은 T277-164가 한다. 그 전까지 `File` 응답을 만드는 서버 코드는 없다. **T277-164가 병합되기 전에는 `file_assets`에 쓰거나 `File` 응답을 내는 제품 코드를 합치지 않는다.** PO-2도 그 뒤에 연다. T277-164는 코드, 위치 형식, 용도 목록이 이 migration의 CHECK와 같은지 자동으로 대조한다.

### 25.1 2026-12-17 모델과 지금 main

**바꾼 것**

| 항목 | 12월 17일 모델 | 이 판 | 까닭 |
|---|---|---|---|
| 자식의 `id` | 없음 | `id uuid` UNIQUE를 더함 | 5년 기록 파기 `so_purge_record_primitive`가 `file_assets(id)`를 가리키는 모든 FK 자식에서 `c.id`를 읽는다. 없으면 지울 파일이 하나라도 있는 기록 파기가 42703으로 멈춘다(FI12에서 재현). 파기 함수를 고치는 것보다 작다 |
| `position` | `smallint` | `integer` | 이 저장소에 `smallint` 열이 없고 타입 생성기도 지원하지 않는다. 범위 1~100은 CHECK로 같다 |
| 나머지 표시의 규칙 | 지연 검사 | 행 CHECK와 연속 검사 | "100번째이고 `/file`"을 행 CHECK로 두면, 순서가 1부터 이어진다는 지연 검사와 합쳐 "최대 하나, 전체 100개, 앞 99개는 일반 오류"가 모두 나온다 |
| 목록의 자리 | 정하지 않음 | catalog 이름·코드·위치 형식은 CHECK 세 개에만 | API가 바꾸면 한곳만 고친다. 두 함수에는 이 값이 없다 |
| 옛 미완료 행 | 정하지 않음 | `검사중`만 완료할 수 있음 | `검사대기` 같은 옛 값은 무엇을 검사하던 행인지 모른다 |
| 검증 | 직전 11판에서 upgrade | 지금 main의 직전 판에서 upgrade | R252 |

**다시 봤지만 그대로인 것**

| 그 뒤 바뀐 것 | 확인한 결과 |
|---|---|
| `purpose` 7종 | 같다(R253). 등록은 `supplier_template`을 뺀 여섯 가지다. 표에는 소급 CHECK를 걸지 않는다 |
| 공급처 양식(§17, PR #175) | 양식 원본은 저장하지 않는다. 양식 검사 오류는 이 표에 넣지 않는다 |
| 직접 전달 파일의 판(§23, T277-157) | §23이 요구하는 "판이 생긴 뒤 내용·크기·형식·용도 불변"을 이 판이 완료 시점부터 지킨다. `batch_handoff_files`는 사용가능 파일만 가리킨다 |
| 거래 파일 `trade_link_files`(§19.25.6) | `file_assets`에 FK가 없는 참조라 영향이 없다. 파기 때 `deleted_at`이 채워지는 UPDATE도 그대로다(§19.26.10) |
| 거래 회신의 검수 사진(§19.29.3) | 이 판의 함수로는 만들 수 없다(§25.8). 사진의 기한만 고정하는 `so_trade_photo_fix_retention`과 그 뒤의 정리는 이 판의 guard에 걸리지 않는다. 바꾸는 열이 기한뿐이기 때문이다 |
| DEC-041·DEC-044 | 미가입 공급처와 외부 플랫폼에는 판매자가 `batch_export` 파일을 내려받아 전한다. 송장 엑셀은 판매자가 `tracking_import`로 올린다 |
| DEC-043 | 거래 상대도 판매자다. 완료 권한을 상대나 브라우저에 주지 않는다 |
| DEC-045 | 실행기가 1단계에 없다. 실행기가 올리는 `redacted_evidence`는 용도만 두고 경로를 만들지 않는다 |

### 25.2 저장

| 대상 | 내용 |
|---|---|
| `file_assets.inspection_error_catalog_ref` | `text` NULL. 값은 `file-inspection-v1`과 `file-inspection-v2`(§25.9)다. 값이 있으면 `checked_at`이 있고 상태가 `사용가능`이나 `거절됨`이다 |
| `file_inspection_errors` | `id`, `seller_id`, `asset_id`, `position`(1~100), `code`, `path`. 모두 NOT NULL. PK `(seller_id,asset_id,position)`, FK `(seller_id,asset_id)` → `file_assets`(지연, 함께 지우지 않음) |

- **v1의 코드 8개(R253):** `INSPECTION_CONTENT_TYPE_UNSUPPORTED`, `INSPECTION_UNREADABLE`, `INSPECTION_EXPANDED_LIMIT`, `INSPECTION_MACRO`, `INSPECTION_FORMULA`, `INSPECTION_UNSAFE`, `INSPECTION_IMAGE_METADATA`, `INSPECTION_MORE_ERRORS`. v2는 여기에 아홉 번째 코드 `INSPECTION_IMAGE_TOO_LARGE`를 더한다(§25.9).
- **위치 3가지(R253):** `/file`, `/file/sheets/{s}/rows/{r}`, `/file/sheets/{s}/rows/{r}/columns/{c}`. 번호는 1부터이고 앞에 0을 붙이지 않는다. 전체 200자까지다. 같은 코드와 위치가 되풀이될 수 있다.
- **오류가 100개를 넘으면** 앞 99개와 `INSPECTION_MORE_ERRORS`(`/file`)를 저장한다. 정확히 100개면 모두 저장한다.
- 문구, 원래 파일 이름, 시트 이름, 셀 값, 검사기의 원문 오류는 저장하지 않는다.

**표시 이름은 열이 없다.** `purpose`에서 정하고 `purpose`는 바뀌지 않는다(R253).

| purpose | 이름 |
|---|---|
| `order_import` | 주문 업로드 파일 |
| `product_import` | 상품 업로드 파일 |
| `tracking_import` | 송장 업로드 파일 |
| `supplier_template` | 공급처 양식 |
| `inspection_photo` | 검수 사진 |
| `redacted_evidence` | 가린 증거 |
| `batch_export` | 발주 파일 |

**상태마다 읽는 법.** 오류를 모르는 것과 오류가 없는 것을 구분한다.

| 행 | ref | 오류 | API의 `errors` |
|---|---|---|---|
| 검사중 | NULL | 0행 | `null` |
| 사용가능 | v1·v2 | 0행 | `[]` |
| 거절됨 | v1·v2 | 1~100행 | 배열 |
| 이 판 전에 끝난 파일 | NULL | 0행 | `null`. 상세를 만들어 채우지 않는다 |
| 원본을 지운 파일(`파기됨`) | NULL | 0행 | 응답하지 않음(410) |

### 25.3 앱이 쓰는 길

앱의 `file_assets` INSERT·UPDATE를 거뒀다. 조회와 두 함수만 남는다(검수 사진의 미리보기 참조를 적는 함수는 §25.10). 오류 표는 조회만 된다. 새 역할, 신뢰 플래그 GUC, 새 HTTP 경로는 없다.

| 함수 | 하는 일 |
|---|---|
| `so_register_quarantined_file(purpose, object_key, local_temp_ref, content_hash, contains_pii, delete_due_at)` → 파일 ID | `검사중` 행을 만든다. 판매자는 지금 문맥, 시각은 DB가 정한다. 참조는 하나 이상, hash는 소문자 16진수 64자, 기한은 NULL이거나 미래다 |
| `so_complete_file_inspection(file, object_key, local_temp_ref, content_hash, state, media_type, byte_size, catalog_ref, codes[], paths[])` → 검사 시각 | 등록한 참조·hash가 같은지 보고 최초 결과를 한 번 기록한다. 배열 순서가 `position`이다. 사용가능은 빈 배열과 형식·크기, 거절됨은 1~100개가 필요하다. 형식은 100자까지다(API `File.mediaType`과 같음) |

**거부와 서버의 분기.** 문구가 아니라 코드와 제약 이름으로 가른다.

| SQLSTATE · 제약 이름 | 뜻 | 서버 |
|---|---|---|
| 23514 · `file_inspection_input` | 값이 비었거나 모양이 틀림 | 서버 결함. 다시 부르지 않는다 |
| 23514 · `file_inspection_catalog`, `file_inspection_error_code`, `file_inspection_error_path`, `file_inspection_more_errors`, `file_inspection_image_too_large` | 확정한 목록 밖의 값 | 서버 결함 |
| 23514 · `file_inspection_catalog_code` | v1에 v2의 코드를 씀. **COMMIT에서 난다** | 서버 결함. 저장된 것이 없다 |
| 23514 · `file_inspection_identity` | 등록한 파일과 다른 것을 검사함 | 결과를 버린다 |
| 23514 · `file_inspection_conflict` | 이미 다른 결과로 끝남 | 저장된 결과를 읽어 쓴다 |
| 55000 · `file_inspection_closed` | 만료·삭제됐거나 검사 중이 아닌 옛 행 | 업무에 잇지 않는다. 만료는 410 |
| 42501 | 이 판매자의 파일이 아님 | 404 |

**부르는 순서**

| 쓰는 곳 | 등록 | 검사·완료 | 업무 연결 |
|---|---|---|---|
| PO-2 미리보기 파일 | 비공개 저장소에 만든 파일을 `batch_export`, `contains_pii=true`로 등록. **같은 transaction에서** 차수의 주문마다 `asset_order_items` | 저장한 바이트를 다시 읽어 검사하고 완료 | 사용가능이면 `batch_preview_assets` |
| FRM-2 양식대로 채운 파일 | PO-2와 같다 | PO-2와 같다 | PO-2와 같다. 양식 snapshot(§17)과 잇는다. 직접 전달의 판은 T277-157(§23) |
| POR-2 송장 엑셀(판매자가 올림) | `tracking_import`로 등록. 개인정보가 들어 있으면 §25.6의 "아직 어느 주문에도 잇지 못한 파일"을 먼저 푼다 | 형식·압축 크기·매크로·수식 검사 뒤 완료 | 사용가능일 때만 행을 읽는다. 맞은 주문을 `asset_order_items`로 잇는다 |

등록, 검사, 완료를 한 transaction에 묶지 않는다. 검사하는 동안 잠금을 쥐지 않기 위해서다. 완료와 업무 연결은 한 transaction에 둘 수 있다.

<!-- sql:file-register -->
```sql
SELECT so_register_quarantined_file(:purpose,:object_key,NULL,:content_hash,:contains_pii,:delete_due_at) AS file_id
```

<!-- sql:file-complete -->
```sql
SELECT so_complete_file_inspection(:file_id,:object_key,NULL,:content_hash,:state,:media_type,:byte_size,'file-inspection-v1',:codes,:paths) AS checked_at
```

<!-- sql:file-read -->
```sql
SELECT f.inspection_state AS state,f.purpose,f.verified_media_type AS media_type,f.verified_byte_size AS byte_size,f.content_hash,f.checked_at,
 CASE WHEN f.inspection_error_catalog_ref IS NOT NULL THEN coalesce(
  (SELECT jsonb_agg(jsonb_build_object('code',e.code,'path',e.path) ORDER BY e.position) FROM file_inspection_errors e WHERE e.seller_id=f.seller_id AND e.asset_id=f.id),'[]'::jsonb) END AS errors
FROM file_assets f WHERE f.id=:file_id
```

<!-- sql:file-preview-link -->
```sql
INSERT INTO batch_preview_assets(seller_id,batch_id,batch_revision,asset_id,template_snapshot_id)
VALUES(so_seller_id(),:batch_id,:batch_revision,:file_id,:template_snapshot_id)
```

### 25.4 바뀌지 않는 값과 막지 않는 길

owner와 관리 신원에도 적용한다. owner는 trigger를 끌 수 있으므로 배포 신원까지 막는 경계는 아니다.

- `id`, `seller_id`, `purpose`, `created_at`은 언제나 바뀌지 않는다. 객체 참조와 hash는 등록할 때부터 바뀌지 않는다.
- 상태, 형식, 크기, 검사 시각, ref는 `검사중`에서 결과로 한 번만 바뀐다. 끝난 뒤 오류를 더하거나 고치거나 지울 수 없다.
- 부모와 자식은 commit 때 맞춘다. 한쪽만 쓴 transaction은 전부 되돌아간다.

| 정상 경로 | 결과 |
|---|---|
| 응답을 잃은 완료의 재요청 | 같은 결과면 처음 검사 시각을 돌려주고 아무것도 쓰지 않는다 |
| 완료를 기다리던 다른 요청 | 앞 요청이 끝나면 위와 같고, 되돌아가면 자기 결과를 기록한다 |
| 검사 중에 기한이 지난 파일 | 완료는 거부(55000), 정리는 된다 |
| 정리가 실패한 뒤 다시 정리 | 실패는 결과를 건드리지 않고, 성공할 때 함께 비운다 |
| 이미 정리한 단계를 다시 부름 | 지금처럼 아무 일도 하지 않는다 |
| 이 판 전의 행 | 조회, 업무 연결, 정리가 그대로 된다. `검사중`이면 완료할 수 있다 |
| 보관 함수가 기한을 고정·변경 | 상태와 관계없이 된다 |

### 25.5 조회와 정리

- 오류 조회는 판매자가 같고 **부모 파일이 보일 때만** 된다. 부모가 만료되거나 지워지면 오류도 0행이다. 0행을 "오류 없음"으로 읽지 않도록 부모부터 읽는다.
- 원본 삭제를 확인한 `so_finish_asset_purge`가 같은 transaction에서 객체 참조, ref, 오류를 비우고 단계를 끝낸다. 형식, 크기, hash, 검사 시각은 지금처럼 남는다. 끝나지 않은 객체 단계가 없으면 owner도 이 모양으로 바꿀 수 없다.
- 새 보관 기간은 없다. 오류는 파일의 기한을 따른다.

### 25.6 서버가 지킬 것

1. **DB는 바이트를 검사하지 않는다.** 서버가 저장소의 파일을 실제로 읽고 검사한 뒤에만 완료를 부른다. 브라우저나 거래 상대가 보낸 결과를 넘기지 않는다.
2. 검사기가 멈추거나 시간이 초과되면 완료를 부르지 않는다. 거절이나 통과로 바꾸지 않는다.
3. 객체 참조는 등록 뒤 바꿀 수 없다. 검사 뒤 다른 위치로 옮기는 저장 방식은 쓰지 않는다.
4. 앞 99개의 선택과 오류 순서, 좌표가 실제 파일에 있는지는 서버가 보장한다.
5. **개인정보가 든 파일은 등록과 같은 transaction에서 대상 주문이나 접수에 잇는다.** 잇지 않은 개인정보 파일은 정리할 근거가 없고, 그 판매자의 5년 기록 파기 전체를 55000으로 막는다. 이 판 전부터 있던 규칙이다. **아직 어느 주문에도 잇지 못한 파일**(검사에서 거절된 엑셀, 맞는 주문이 없는 엑셀)의 정리 길은 지금 없다. INT-2와 POR-2를 열기 전에 정해야 한다.
6. 완료는 파일 행을 잠근다. 주문이나 차수도 잠그는 transaction은 업무 행을 먼저 잠근다(§12.1).
7. 앱은 `file_assets`에 `FOR UPDATE`·`FOR SHARE`를 쓸 수 없다. UPDATE 권한이 있어야 하는 잠금이다. 잠금이 필요하면 정의자 함수에서 한다.

### 25.7 쓰는 곳의 전환표(R121 조건 1)

기준 main `a8649d2`에서 `packages`, `apps`, `scripts`, `tools`를 모두 찾았다.

| 경로 | 권한 | 전환 |
|---|---|---|
| `packages/server`, `apps` | — | 쓰는 코드 0곳. 고칠 것이 없다 |
| 앱 권한으로 도는(invoker) DB 함수 | — | 쓰는 함수 0개 |
| `so_prepare_asset_purge_primitive`, `so_purge_pii`, `so_finish_asset_purge` | owner 정의자 | 그대로. 마지막 하나만 ref·오류 정리를 더함 |
| `supplier-template-test.ts`의 `preview()` | app, 관리 신원 | 등록·완료 함수 |
| `verify-constraints.ts` V01 | 관리 신원 | 등록·완료 함수. 객체 참조를 나중에 채우던 방식은 이제 거부된다 |
| `verify-g09.ts`의 `batch_export` | 관리 신원 | 등록·완료 함수. `supplier_template`은 과거 자료라 직접 INSERT |
| `verify-retention.ts`의 늦은 파일 | app | 등록 함수. 앱의 `created_at` 변경 거부는 23514에서 42501로 바뀌고 owner의 23514를 더함 |
| `verify-retention.ts`의 나머지, `verify-supplier-template-policy.ts` | 관리 신원·owner | 이 판 전의 파일을 흉내 내므로 직접 INSERT |
| `verify-retention-upgrade.ts`, `verify-supplier-template-upgrade.ts` | 관리 신원 | 옛 판 DB에 넣는 자료라 그대로 |

사용자 삭제나 연결처럼 검사 말고 앱이 파일 행을 고치는 정당한 경로는 없었다. 그래서 함수는 두 개로 충분하다.

### 25.8 적용 순서, 되돌리기, 남은 것

1. migration을 먼저 적용한다. 지금 서버는 `file_assets`에 쓰지 않으므로 권한을 거둬도 실패하지 않는다.
2. T277-164(API 개정)를 병합한 뒤 파일을 쓰는 서버 코드를 낸다.

`file_assets`에 읽기도 막는 잠금이 짧게 걸리고 CHECK 두 개가 표를 한 번 훑는다. `lock_timeout`은 5초이고 실패하면 적용된 것 없이 되돌아가므로 다시 실행한다.

**되돌리기 메모**

- 서버만 되돌리는 것은 언제나 된다. DB는 그대로 둔다.
- 이 판(`20261224030000`)의 down은 v1 결과가 하나라도 남아 있으면 55000으로 거부한다. 그 뒤에는 앞으로 고치는 방식만 된다.
- down은 앱의 INSERT·UPDATE 권한을 되돌린다. 등록만 하고 끝내지 않은 `검사중` 행은 남는다.
- 운영 DB에는 적용하지 않았다.

**시험.** `packages/db/scripts/verify-file-inspection.ts`(FI01~FI14, `db:verify`에 포함)가 격리 PG17에서 확인한다. 주요 거부 규칙은 그 규칙을 뺀 변이도 본다. 여러 규칙이 겹쳐 막는 NULL 입력과 판매자 문맥 없음은 거부만 확인한다. §25.3의 SQL은 이 문서에서 읽어 앱 로그인으로 실행한다.

**남은 것**

- API 개정과 문구: T277-164. 실제 검사기와 저장소: 이 파일을 처음 쓰는 작업(PO-2, POR-2, INT-2).
- **거래 상대가 올리는 검수 사진(T277-155):** 두 함수는 부르는 판매자를 파일 주인으로 삼는다. 상대가 올리고 구매 측이 주인인 사진은 이 함수로 만들 수 없으므로, T277-155가 거래 연결을 확인하고 구매 측 파일로 등록·완료하는 정의자 함수를 더해야 한다(§19.29.3의 "만들기").
- 거래 상대가 올리는 송장 엑셀(`uploadTradeFile`)과 공급사 행위자, 실행기 증거(DEC-045)는 이 판에 없다.
- **T277-158은 그대로다.** `batch_preview_assets`나 작업 입력이 가리키는 파일은 원본 정리가 지금도 `input_file_value`에서 막힌다. 이 판에서도 같은 자리에서 같은 이유로 막히고, 새로 막히는 파일은 없다(FI12).
- 이미 가린 주문에 뒤늦게 이은 파일이 정리를 멈추는 문제(T277-144)도 이 판 전과 같다.

### 25.9 검사 목록 v2 (T277-200)

근거는 R302·R304·R306이다. migration은 `20261224070000_file_inspection_v2_preview.sql`이다. 공용 목록과 `File.errors`는 같은 PR의 T277-201이 맡고, 계약 시험이 두 쪽을 v1과 v2 모두 대조한다.

| 규칙 | 막는 곳 |
|---|---|
| 목록 이름은 `file-inspection-v1`, `file-inspection-v2` 둘 | CHECK `file_inspection_catalog` |
| 코드는 기존 8개와 `INSPECTION_IMAGE_TOO_LARGE`, 모두 9개 | CHECK `file_inspection_error_code` |
| 새 코드의 위치는 `/file`뿐 | CHECK `file_inspection_image_too_large` |
| v1 결과에는 새 코드가 없음 | commit 때 도는 `so_file_inspection_consistent`(`file_inspection_catalog_code`). 이름과 코드가 다른 표에 있어 CHECK로는 못 막는다 |

- v1로 끝난 행은 그대로 읽는다. 데이터 이관은 없고 옛 행을 다시 쓰지 않는다.
- **지금 worker는 계속 v1로 쓴다.** 이 판은 v2를 저장하고 읽을 수 있게만 한다. v2로 쓰기 시작하는 것은 거래 사진 서버(T277-202)다.
- 끝난 결과를 다른 목록 이름으로 다시 완료하면 `file_inspection_conflict`다. 재시도는 처음 쓴 이름으로 한다.
- 새 코드를 용도로 막지는 않는다. 화소 상한은 거래 검수 사진에만 있으므로 다른 용도에 쓰지 않는 것은 서버의 몫이다.

### 25.10 검수 사진의 JPEG 미리보기 (T277-200)

| 대상 | 내용 |
|---|---|
| `file_assets.preview_object_key` | `text` NULL. 비공개 저장소의 미리보기 객체 하나를 가리킨다. 비어 있으면 미리보기가 없다. 옛 파일은 모두 NULL이다 |
| `so_reserve_file_preview(file, preview_object_key)` | 앱. 객체를 올리기 **전에** 참조를 적는다 |
| `so_finish_asset_preview_purge(step, preview_object_key)` | 정리 역할. 미리보기의 삭제를 확인했음을 적고 참조를 비운다 |

**참조를 먼저 적는다.** 객체를 먼저 올리면 검사 확정이 실패했을 때 DB에 흔적이 없어 정리에서 빠진다. 참조를 먼저 적으면 어느 단계에서 멈춰도 파일 행이 그 객체를 가리키고, 원본과 같은 기한에 정리된다. 객체가 실제로 없어도 삭제는 성공으로 본다.

- 버린 안 1: 열 없이 파일 ID에서 늘 key를 계산한다. 미리보기가 있었는지 DB가 모르므로, 원본만 지운 정리를 거부할 근거가 없다. 규칙을 바꾸면 옛 객체를 찾지 못한다.
- 버린 안 2: 완료 함수가 참조를 함께 적는다. 완료가 실패하면 참조도 되돌아간다.

**worker가 지킬 순서**

1. 원본을 읽어 검사한다. 거절이면 미리보기를 만들지 않고 완료만 부른다.
2. 통과면 `so_reserve_file_preview`를 부르고 **commit한다.** key는 `preview/{파일 ID}.jpg`처럼 파일 ID에서 정한다. 그러면 재시도가 같은 값을 쓴다.
3. commit이 성공한 뒤에만 객체를 올린다. 같은 key에 덮어쓰는 것은 된다.
4. `so_complete_file_inspection`을 부른다. 올리기가 실패했으면 완료를 부르지 않고 2부터 다시 한다.
5. 4가 `file_inspection_closed`(만료·삭제)로 거부되면 방금 올린 객체를 worker가 지운다. 다시 시도할 때 2의 `so_reserve_file_preview`가 `file_inspection_closed`로 거부돼도, 앞 시도에서 올리기를 시작했으면 그 객체를 worker가 지운다. 시작했는지 모르면 시작한 것으로 본다. 없는 객체의 삭제는 성공이다. 두 경우 모두 정리가 이미 지나가 참조가 비었을 수 있기 때문이다. `file_inspection_conflict`면 지우지 않는다. 다른 worker가 같은 key로 끝냈을 수 있다.
6. 남은 기한이 작업 한 번의 제한 시간보다 짧으면 3을 시작하지 않는다. 기한은 아래 SQL로 읽는다. `delete_due_at`만 읽으면 안 된다. 위에서부터 처음 맞는 줄을 쓰고, 두 함수(`so_reserve_file_preview`, `so_complete_file_inspection`) 안의 식과 같다.

| 파일 | 기한 |
|---|---|
| 기한이 고정됨(`retention_fixed_at`이 있음) | `delete_due_at` |
| 주문이나 접수에 이어짐 | `so_asset_retention_due(파일 ID)`. 여러 곳에 이어졌으면 가장 이른 기한이다 |
| 그 밖 | `delete_due_at` |

앱 역할은 이 SQL의 두 함수를 부를 수 있다. 값이 NULL이면 아직 기한이 정해지지 않은 것이라 올려도 된다. 0행이면 만료되었거나 지워졌거나 이 판매자의 파일이 아니므로 3을 시작하지 않는다.

```sql
SELECT CASE WHEN retention_fixed_at IS NOT NULL THEN delete_due_at WHEN so_asset_has_targets(id) THEN so_asset_retention_due(id) ELSE delete_due_at END AS due FROM file_assets WHERE id=:file_id
```

<!-- sql:file-preview-reserve -->
```sql
SELECT so_reserve_file_preview(:file_id,:preview_object_key)
```

**DB가 막는 것**

| 규칙 | SQLSTATE · 제약 이름 |
|---|---|
| 용도가 `inspection_photo`인 파일에만 | 23514 · `file_preview_purpose` |
| key에 그 파일의 ID가 들어 있음, 원본 key와 다름, 앞뒤 공백 없음, 1024바이트까지. 자기 파일 ID가 없는 key를 잘못 적는 일을 막는다. 막지 않는 것은 아래에 적는다 | 23514 · `file_preview_key` |
| 이미 다른 값이 있음. 같은 값은 통과하고 아무것도 쓰지 않는다 | 23514 · `file_preview_conflict` |
| 새로 적는 것은 `검사중`인 동안만. 기한이 지났거나 지운 파일은 같은 값도 거부 | 55000 · `file_inspection_closed` |
| 이 판매자의 파일이 아님 | 42501 |
| owner가 값을 바꾸거나, 정리 단계 없이 비움 | 23514(`so_file_inspection_guard`) |

**key 검사가 막지 않는 것.** 두 파일의 ID가 모두 든 key는 두 파일 어느 쪽에나 적을 수 있다. 다른 파일의 미리보기 key를 새 파일의 원본 key로 등록하는 것도 막지 않는다. 그러면 한 파일의 정리가 다른 파일의 객체를 지울 수 있다. key는 클라이언트가 아니라 서버가 정하므로 DB 검사는 더하지 않고, 서버가 파일마다 다른 key를 만든다. migration `20261224070000`의 주석 "다른 파일의 객체를 가리킬 수 없다"는 이보다 넓게 적은 것이며 이 문단이 맞다. 적용 기록의 checksum이 바뀌므로 주석은 고치지 않는다.

**지금 막지 못하는 것.** `inspection_photo`는 거래 검수 사진과 판매자가 직접 올린 검수 사진이 함께 쓰는 용도다. 둘을 가르는 `trade_link_files`가 아직 없어 DB는 "거래 사진인지"를 보지 못한다. 거래 사진에만 미리보기를 만드는 것은 T277-202의 서버가 지킨다. 통과한 거래 사진에 미리보기가 꼭 있는지도 DB는 보지 않는다. 또 두 함수는 부르는 판매자를 파일 주인으로 보므로, 상대(B)가 올리는 사진은 §25.8의 등록·완료와 같이 구매 측(A) 문맥의 정의자 함수가 필요하다(T277-155).

**읽기.** 서버는 원본과 같은 인가를 확인한 뒤 아래로 읽는다. 원본 행의 정책을 그대로 지나므로 만료되거나 가려진 파일은 0행이다. 볼 때마다 다시 읽고, 참조를 응답·로그·오류에 넣지 않는다. 이 열을 읽는 역할은 앱과 정리뿐이고 돌려주는 함수나 view는 없다.

<!-- sql:file-preview-read -->
```sql
SELECT preview_object_key FROM file_assets WHERE id=:file_id AND inspection_state='사용가능' AND preview_object_key IS NOT NULL
```

**정리.** 두 객체의 삭제를 각각 확인한다. `so_prepare_asset_purge`는 지금처럼 단계 ID만 돌려주고, 지울 객체는 정리 역할이 파일 행에서 읽는다.

<!-- sql:file-purge-objects -->
```sql
SELECT object_key,local_temp_ref,preview_object_key FROM file_assets WHERE id=:file_id
```

<!-- sql:file-purge-preview-done -->
```sql
SELECT so_finish_asset_preview_purge(:step_id,:preview_object_key)
```

<!-- sql:file-purge-original-done -->
```sql
SELECT so_finish_asset_purge(:step_id,:error_code)
```

| 상태 | 결과 |
|---|---|
| 미리보기가 없음 | 지금과 같다. `so_finish_asset_purge(step, NULL)` 하나로 끝난다 |
| 원본만 지움(옛 방식) | 완료가 23514 `file_preview_undeleted`로 거부되고 단계와 행은 그대로다. 실패는 지금처럼 오류 코드로 적는다 |
| 미리보기만 지움 | 참조만 비고 단계는 끝나지 않는다. 다시 시도하면 원본만 남아 있다 |
| 지운 key가 저장된 참조와 다름 | 23514 `file_preview_conflict` |
| 둘 다 확인 | 완료. 미리보기 확인이 먼저이고 원본 확인이 마지막이다 |
| 확인을 다시 부름 | 아무 일도 하지 않는다 |

- 막는 곳은 CHECK `file_preview_undeleted`(참조가 있으면 `deleted_at`이 없음) 하나다. 그래서 `so_prepare_asset_purge`와 `so_finish_asset_purge`의 본문은 바꾸지 않았다.
- **5년 기록 파기:** `so_purge_record_primitive`는 `deleted_at`이 없는 파일이 이어져 있으면 멈춘다. 참조가 남은 파일은 `deleted_at`을 가질 수 없으므로 함께 막힌다. 그 밖의 길로 행을 지우는 것은 트리거 `z_file_preview_delete`가 55000으로 막는다. 본문은 바꾸지 않았다.
- **검사 확정이 실패한 사진**은 `검사중`과 참조가 남고, 이어진 주문의 기한이나 아래의 기한에 정리된다.
- **회신에 붙지 않은 거래 사진**의 기한은 올린 시각 + 24시간이다(R251, §19.29.3). 사진은 만들 때 주문에 이어지므로 T277-169의 "주문에 잇지 못한 파일"이 아니다. 그 기한을 고정하는 `so_trade_photo_fix_retention`은 T277-144가 만든다. 고정한 뒤의 정리는 위와 같고 미리보기도 포함된다.
- 주문에 잇지 않은 채 남은 사진은 지금도 정리할 길이 없다(T277-169). 미리보기가 있어도 같다.
- **남는 위험:** 정리가 끝난 뒤에 늦은 worker의 올리기가 도착하고, 그 worker가 5를 하기 전에 멈추거나 5의 지우기가 끝내 실패하면 객체가 남는다. 정리가 참조를 이미 비웠으면 다시 찾을 기록도 없다. 그래서 지우기가 실패하면 worker가 다시 시도한다. DB는 저장소를 보지 못한다. 순서 6이 이 틈을 줄인다.

**적용 순서.** 모든 서버보다 먼저 적용한다. 지금 이 열과 v2를 쓰는 코드는 없다. `file_assets`와 `file_inspection_errors`를 읽지도 못하게 짧게 잠그고 CHECK를 확인하며 한 번 훑는다. `lock_timeout`은 5초이고 실패하면 적용된 것 없이 되돌아간다. v2를 읽는 서버와 두 객체를 지우는 정리 worker를 모두 배포한 뒤에 v2와 미리보기 쓰기를 연다.

**되돌리기 메모**

- 서버만 되돌리는 것은 v2나 미리보기를 쓰기 전이면 언제나 된다. 쓴 뒤에는 v2를 읽는 판까지만 되돌린다.
- down은 v2로 끝난 행이 하나라도 있으면, 또는 비우지 않은 미리보기 참조가 있으면 55000으로 거부한다. 열을 지우면 객체를 잃기 때문이다. 앞으로 고치는 migration을 쓴다.
- 되돌려도 되는지 먼저 볼 때(owner로 실행. 둘 다 0이어야 한다): `SELECT count(*) FILTER (WHERE inspection_error_catalog_ref='file-inspection-v2') v2, count(preview_object_key) previews FROM file_assets`
- 운영 DB에는 적용하지 않았다.

**시험.** `packages/db/scripts/verify-file-preview.ts`(FP01~FP08, `db:verify`에 포함). 위 SQL은 이 문서에서 읽어 실제 앱·정리 로그인으로 실행한다. 저장소의 객체를 실제로 올리고 지우는 것, 거래 사진의 함수와 24시간 기한의 계산은 아직 없는 것이라 돌리지 않았다.

## 26. 취소된 주문이 출고된 뒤의 종결과 수집 시각의 근거 (T277-163)

### 26.1 무엇이 막혀 있었나

기획 근거는 [SERVICE_SPEC](../SERVICE_SPEC.md)의 BR-009, BEH-CANCEL의 종료 상태, TRN-CAN-01·20~22, TRN-ORD-07·19·28·31·34다. 기준 main은 `73b20bd`이고 migration은 `20261224040000_cancel_stop_retention.sql`이다. 새 표와 열은 없다. 새 함수는 세 개이고 어떤 앱 역할도 직접 실행할 수 없다.

직전 판을 격리 PG17에서 돌린 결과다. 경로 15가지는 `packages/db/scripts/cancel-stop-fixture.ts`에 있다.

| 전이 | 경로 | 판매처 시각 | 수집 시각, 앞 | 수집 시각, 뒤 |
| --- | --- | --- | --- | --- |
| TRN-ORD-34 | 처음 수집 때 이미 취소 완료(CAN-01) | 저장 | 저장 | 저장 |
| TRN-ORD-34 | 취소 요청을 먼저 보고 나중 수집에서 완료(CAN-01, T277-174부터 CAN-09도) | 저장 | 23514 | 저장 |
| TRN-ORD-07 | 처음 수집 때 이미 취소 완료(CAN-01) | 저장 | 저장 | 저장 |
| TRN-ORD-07 | 취소 요청을 먼저 보고 나중 수집에서 완료(CAN-09) | 저장 | 23514 | 저장 |
| TRN-ORD-19 | 클레임 없이 품절 취소, 클레임이 있는 취소(CAN-09) | 저장 | 23514 | 저장 |
| TRN-ORD-28 | 완료 수집 뒤 중지함, 회신 전에 완료 수집, 중지함이 먼저, 무응답 뒤 늦은 답, 자체 출고 | 저장 | 23514 | 저장 |
| TRN-ORD-31 | 완료 수집 뒤 이미 출고, 이미 출고가 먼저, 미가입 공급처, 자체 출고 | 저장 | 23514 | 저장 |

TRN-CAN-22는 `closed_at`을 적으면 23514였고, 적지 않으면 저장되지만 가림 기한이 없었다. 토스쇼핑이 취소 완료 시각을 늘 주는지는 **확인하지 못했다.** 그래서 있는 경우와 없는 경우를 모두 시험한다.

### 26.2 저장 규칙

| 대상 | 규칙 | 거부 |
| --- | --- | --- |
| 클레임의 종결 상태 | `so_claim_terminal_states()` **한곳에만** 적는다: 취소완료, 취소거부됨, 고객철회됨, 출고후취소확인, 처리완료, 거부완료. 보관 함수 셋(`so_refresh_order_retention`, `so_retention_source_evidence`, `so_purge_pii`)이 여기서 읽는다. 시험이 `docs/planning/index.json`의 BEH-CANCEL·BEH-RETURN `terminal_states`와 대조한다 | |
| 종결한 클레임의 `closed_at` | 종결 상태면 commit 때 `closed_at`이 있어야 한다. 상태와 `closed_at`을 같은 transaction의 두 문장으로 적어도 된다 | 23514 "종결한 클레임의 closed_at 누락" |
| `order_items.cancel_confirmed_at` | **상품주문 전체의 취소 완료를 처음 확인한 우리 수집의 시각**이다. 판매처가 준 완료 시각이 아니다. 일부 수량만 취소된 수집에는 적지 않는다. 매출 집계와 재고 복원(§19의 "나가지 않았어요")이 이 값이 있으면 주문 전체가 취소된 것으로 읽는다 | |
| 같은 열의 덮어쓰기 | 적힌 값은 이른 시각으로도 늦은 시각으로도 바꾸지 못한다. 가림 시계의 시작이라 재수집마다 덮으면 가림이 늦어진다. 처음 적기, 같은 값, NULL로 되돌리기는 된다. NULL은 잘못 읽은 수집을 바로잡는 길이다 | 23514 "처음 확인한 취소 완료 시각 변경 금지" |

판매처가 준 완료 시각은 전과 같이 `stopped_at`과 이행중단 사건에 출처 `channel`로 적는다. 이행중단이 저장된 뒤 `cancel_confirmed_at`을 NULL로 되돌려도 `stopped_at`, 사건, 가림 기한은 그대로다.

이 열은 정산 조정의 원인 사건 ID로 쓰지 않는다. 시각 하나로는 같은 주문줄의 서로 다른 사건을 가르지 못한다(§19의 `payout_adjustment_order_cause_once` 설명).

### 26.3 수집 시각의 근거

`terminal_time_source='collection_confirmation'`인 이행중단은 `so_stop_collection_basis`가 참일 때만 저장된다. 아니면 23514 "취소 완료를 확인한 수집 시각 근거 필요"다. 출처가 `channel`인 저장은 이 함수를 거치지 않는다.

1. 전이가 TRN-ORD-07·19·28·31·34·43·44 가운데 하나다. **목록에 없는 전이는 거부한다.**
2. 같은 판매자, 같은 상품주문의 `cancel_confirmed_at`이 있으면 사건의 `occurred_at`이 그 값과 같고, 그 값이 `external_observed_at`보다 늦지 않다.
3. `cancel_confirmed_at`이 NULL이면 거부한다. T277-163이 남겨 둔, 같은 transaction의 TRN-CAN-01과 클레임을 처음 본 시각으로 받던 경로는 T277-171이 없앴다.

`external_observed_at`은 그 상품주문을 마지막으로 읽은 시각이다. 그보다 늦은 확인 시각은 수집한 시각이 아니라 회신 시각이나 서버의 지금 시각이다.

| 시각 | 결과 |
| --- | --- |
| 취소 완료를 확인한 수집의 시각(확인과 이행중단이 다른 transaction이어도, 클레임이 없어도) | 저장 |
| 상대가 회신한 시각, 서버의 지금 시각, 취소 요청을 처음 본 시각 | 거부 |
| 취소 완료를 확인하지 않은 수집의 시각 | 거부 |
| 같은 판매자의 다른 주문이나 다른 판매자의 주문이 확인한 시각 | 거부 |
| 회신을 저장하며 확인 시각을 회신 시각으로 적은 것, 클레임만 읽고 `external_observed_at`을 갱신하지 않은 것 | 거부 |

**뒤에 전이를 더할 때.** 이 함수 한곳만 고친다. 아래 가운데 첫 두 줄은 T277-171이, TRN-ORD-42는 T277-253이 했다(시험 RX06).

| 전이 | 근거 | 고칠 것 |
| --- | --- | --- |
| TRN-ORD-19가 TRN-CAN-09나 TRN-CAN-40과 함께 끝남 | 취소 완료를 확인한 수집. 1·2번 그대로 | 없음. TRN-CAN-40은 TRN-ORD-19와 **한 transaction**이다(빠지면 "취소완료 원 사건" 검사가 commit을 거부) |
| TRN-ORD-43·44(반영확인필요·송장오류 → 이행중단) | 07·31과 같은 취소 완료 확인 | 1번 목록에 이름을 넣음(끝남) |
| TRN-ORD-42(교환이 끝나 재발송하지 않음) | 취소가 아니라 교환의 종결 | 아래 갈래를 따로 둠(끝남). 1번 목록에 이름만 넣지 않음 |

TRN-ORD-42의 갈래는 다음이 모두 참일 때만 받는다. 함수의 인자는 바꾸지 않는다.

- 같은 transaction에 그 상품주문의 재발송 이행(`kind='replacement'`)에 대한 TRN-ORD-42 사건이 있고, `stopped_at`과 `occurred_at`이 이 시각이다.
- 그 이행의 `replacement_claim_id`가 가리키는 클레임이 **같은 transaction에서** TRN-RET-05·09·25로 끝났다. TRN-RET-23·24는 교환 승인 전의 철회라 재발송 건이 없다.
- 그 클레임의 `closed_at`, 종결 사건의 `occurred_at`, `observed_at`(교환이 끝난 것을 확인한 수집의 시각)이 모두 이 시각과 같다.

판매처가 종결 시각을 주면 그 시각과 `channel`을 쓰고 이 갈래를 거치지 않는다. 교환 클레임의 종결은 `order_items.cancel_confirmed_at`에 적지 않는다. 격리 PG17에서 05·09·25는 저장되고, 앞 transaction에서 닫은 것, 시각이 다른 것, 클레임을 닫지 않은 것, 같은 상품주문의 다른 클레임이 닫힌 것은 23514로 거부되는 것을 확인했다(T277-165, 시험용 함수). TRN-ORD-34는 `so_unmatched_cancel_event`가 같은 transaction의 TRN-CAN-01이나 TRN-CAN-09도 요구한다(§12.8. 09는 T277-174가 더함).

### 26.4 서버가 지킬 것

DB는 외부 시각의 진위를 모른다. 두 열을 함께 틀리게 적으면 막지 못한다.

- 취소 완료를 확인한 수집은 `external_status_raw`, `external_observed_at`, `cancel_confirmed_at`을 **한 UPDATE로** 적는다. 클레임만 읽고 상품주문을 갱신하지 않으면 정상 취소가 거부된다.
- `external_observed_at`을 과거로 되돌리지 않는다. 순서가 바뀐 옛 수집이 되돌리면 정상 회신이 23514로 거부된다.
- `cancel_confirmed_at`은 비어 있을 때만 적고, 재수집에서는 처음 값을 유지한다.
- `cancel_confirmed_at`을 `stopped_at`과 `occurred_at`으로 옮길 때는 SQL 값이나 문자열로 옮긴다. JS `Date`로 읽으면 마이크로초가 잘려 23514가 된다.
- 일부 수량만 취소됐으면 적지 않는다.
- 회신을 저장하는 transaction은 `cancel_confirmed_at`을 적지 않고 저장된 값을 읽는다.
- 판매처가 완료 시각을 주면 그 시각과 `channel`을 쓴다. 주지 않을 때만 수집 시각을 쓴다.
- "이미 출고"가 먼저 저장된 주문의 취소 완료를 수집하면 같은 transaction에 TRN-ORD-31을 넣는다. 빠뜨리면 DB가 거부한다(§29.3).
- 클레임을 종결 상태로 옮길 때 `closed_at`을 그 사건의 `occurred_at`과 같게 적는다.

### 26.5 이미 저장된 닫지 못한 클레임

직전 판에서는 종결 상태를 `closed_at` 없이 저장할 수 있었다. `출고후취소확인`은 그 길뿐이었다. 지금 `claims`를 쓰는 서버 코드가 없어 0건으로 본다. migration은 대상을 채우지 않고 건수만 `WARNING`으로 남긴다. **dbmate는 이 문구를 화면에 보이지 않는다.** PostgreSQL 서버 로그에만 남으므로, 자료가 있는 DB에 적용한 뒤에는 아래 SQL로 직접 확인한다.

**언제 누가 실행하나.** 찾기는 자료가 있는 DB를 upgrade할 때만 필요하고 DevOps가 실행한다. 운영 DB는 아직 없어 첫 배포(빈 DB)에는 대상이 없다. **고치기는 오너가 승인한 뒤에만 DevOps가 실행한다.** 채우면 기한이 이미 지난 주문은 다음 정리에서 바로 지워지기 때문이다. 고치기 전에는 그 클레임의 다른 열을 바꾸는 UPDATE도 23514로 거부된다.

찾기. `sellerorder_owner`로 실행하면 모든 판매자가 나온다. `closed_at`은 채울 값, `earliest_mask_due_at`은 그 클레임만 볼 때의 가림 기한이다.

<!-- sql:find-unclosed -->
```sql
SELECT c.seller_id, c.id AS claim_id, coalesce(c.cancel_state, c.return_state) AS state,
       e.occurred_at AS closed_at, e.occurred_at + interval '720 hours' AS earliest_mask_due_at
FROM claims c
JOIN state_events e ON e.seller_id = c.seller_id AND e.claim_id = c.id
 AND e.to_state = coalesce(c.cancel_state, c.return_state) AND e.aggregate_version = c.version
WHERE c.closed_at IS NULL AND coalesce(c.cancel_state, c.return_state) = ANY (so_claim_terminal_states())
ORDER BY c.seller_id, c.id
```

고치기. `sellerorder_owner`로 판매자마다 transaction을 나누고, 먼저 `SELECT set_config('app.seller_id', '<판매자 ID>', true)`로 판매자 문맥을 넣는다. 실제로 저장된 종결 사건의 시각만 쓴다. 이행이 끝나지 않은 주문은 닫혀도 기한이 생기지 않는다. 이미 가린 주문의 기한은 바뀌지 않는다.

<!-- sql:fix-unclosed -->
```sql
UPDATE claims c SET closed_at = e.occurred_at, updated_at = clock_timestamp()
FROM state_events e
WHERE c.seller_id = :seller AND e.seller_id = c.seller_id AND e.claim_id = c.id
 AND e.to_state = coalesce(c.cancel_state, c.return_state) AND e.aggregate_version = c.version
 AND c.closed_at IS NULL AND coalesce(c.cancel_state, c.return_state) = ANY (so_claim_terminal_states())
```

### 26.6 적용 순서와 되돌리기

migration을 서버보다 먼저 적용한다. `order_items`, `state_events`, `claims`, `fulfillment_runs`에 쓰기를 막는 잠금이 짧게 걸린다. `lock_timeout`은 5초이고 실패하면 적용된 것 없이 되돌아가므로 다시 실행한다. 표를 다시 쓰지 않고, 건수를 세려고 `claims`를 한 번 읽는다.

**되돌리기 메모**

- 서버만 되돌리는 것은 언제나 된다. DB는 그대로 둔다.
- down은 새로 허용한 기록이 하나라도 있으면 55000으로 거부한다: 닫힌 `출고후취소확인` 클레임, TRN-CAN-01 없이 저장한 수집 시각의 이행중단. 직전 판으로 돌아가면 그 클레임의 다음 UPDATE가 거부되고 파기 단계의 근거 열쇠가 달라지기 때문이다. 그 뒤에는 앞으로 고치는 방식만 된다.
- 직전 판도 받던 기록만 있으면 down이 된다. `cancel_confirmed_at`의 값은 남고 덮어쓰기 금지만 없어진다.
- 운영 DB에는 적용하지 않았다.

**시험.** `packages/db/scripts/verify-cancel-stop.ts`(CS01~CS10, `db:verify`에 포함)가 격리 PG17에서 확인한다. 반송 처리를 표시한 주문을 실제로 가리고 5년 기록 파기까지 돌린다. 거부 규칙마다 그 규칙을 뺀 변이에서 거부가 사라지는지 본다. §26.5의 SQL은 이 문서에서 읽어 그대로 실행한다.

**남은 것**

- 서버 구현은 이 판에 없다. §26.4는 시험하지 않았다.
- 기획의 취소·주문·반품 전이 가운데 TRN-CAN-31~42, TRN-ORD-40~44, TRN-RET-20~25는 이 판의 `so_transition_rules`에 없었다. TRN-CAN-38~40·42와 TRN-ORD-43·44는 T277-171이 더했다(§29). TRN-ORD-35·36은 T277-206이 더했다.
- 토스쇼핑이 취소 완료 시각을 늘 주는지 확인하지 못했다.

## 27. 공급처 발주 시각과 쉬는 날 (T277-178, BR-025)

### 27.1 입력과 결정

기획 원문은 [SERVICE_SPEC](../SERVICE_SPEC.md)의 BR-025, "보낼 발주의 셈"(DEC-046), DEC-049, TRN-PO-41, TRN-LINK-02·09·10, SCN-PO-32~41, SCN-LINK-09, SCN-EXC-09다. 기준 main은 `2897f6e`다(T277-159 포함). 개발 결정은 원장 답 R285·R287·R296이고, 기획 답은 R282·R286·R298·R314·R315다.

저장은 T277-184의 migration 여섯(`20261224120000`~`20261224123000`)이 만들었다. 서버와 API는 아직 없다(§27.11). 설계 까닭, 계산 사례, SQL 초안은 [설계 기록](../db/T277-178-dispatch-calendar.md)에 있다. 여기의 "거부"는 만든 DB를 격리 PG17에서 시험한 값이다. §27.13(T277-195)만 아직 만들지 않은 조건이다.

| 갈림길 | 고른 안 | 고르지 않은 안과 이유 |
| --- | --- | --- |
| 공급처 발주 시각의 자리 | 기존 일정 표를 함께 쓰고 주인을 상품, 공급처, 내 사업장 가운데 하나로 둔다 | 공급처 전용 표: 발주 발생이 두 표를 가리켜야 하고 같은 규칙이 두 벌이 된다 |
| 어느 값을 쓰는지 | view 하나가 공급처마다 한 곳을 고른다 | 쓸 값을 공급처마다 복사: 자체 출고가 여럿이면 같은 값을 모두 고쳐야 하고 어긋난다 |
| 연결된 공급처의 값 | 판매자 쪽에 읽기 전용 사본을 두고 `set_by`로 표시한다. 받는 일은 T277-195다 | 상대의 표를 바로 읽기: 계산할 때마다 두 판매자의 자료를 함께 읽어야 하고, 끊은 뒤 값이 남지 않는다 |
| 다음 발주 시각의 계산 | **서버 함수 한 벌**(T277-183) | DB 함수: 쓰는 곳(미리보기, 저장과 옮기기, 차수 만들기, 09:00 판단, 상품 목록)이 모두 서버다. 두 곳에 두면 규칙이 갈린다 |
| 다음 발주 시각의 저장 | 저장하지 않는다. 예외는 확인 기한에 쓰는 `confirmation_wait_until` 하나다 | 상품마다 저장: 발주 시각이나 쉬는 날을 바꿀 때마다 모두 다시 써야 한다 |
| 취소한 시각의 재발주 | TRN-PO-41로 비운 차수만 UNIQUE에서 뺀다 | 취소된 차수를 모두 빼기: TRN-PO-38로 뺀 시각이 다시 열린다 |
| 뒤 날짜를 미리 보내기 | 그 차수의 `scheduled_at`을 지금으로 바꾸고 원래 시각을 남긴다 | 새 차수로 옮기기: 줄·배정·할 일을 모두 새로 만들어야 하고 같은 발주가 둘로 보인다 |
| 발송 기한을 넘기는 발주를 안 때 | 발주서마다 예외 한 행 | 발주서에 열 두 개: §27.9 |

**DB에 계산을 두지 않은 결정을 다시 볼 신호:** DB 안에서만 도는 일이 다음 발주 시각을 새로 계산해야 할 때다.

### 27.2 저장

**일정.** 시간대는 `Asia/Seoul`이다.

| 표 | 바뀌는 것 | 거부 |
| --- | --- | --- |
| `product_schedules` | `product_id`를 NULL 허용으로 바꾸고 `supplier_id?`, `workplace boolean`(기본 false), `set_by`(기본 `seller`)를 더한다. 상품, 공급처, 내 사업장 가운데 정확히 하나가 주인이다. 공급처마다 하나, 내 사업장은 판매자마다 하나다(부분 UNIQUE). 상품 일정만 `enabled`로 끄고, 나머지는 줄로 끈다 | 주인이 없거나 둘 23514, 둘째 일정 23505, 주인 바꾸기 23514, 자체 출고 공급처의 새 일정 23514, 다른 판매자의 공급처 23503 |
| `schedule_slots` | `day_rule`을 지우고 `weekdays smallint`(월=1, 화=2, 수=4, 목=8, 금=16, 토=32, 일=64의 합, 1~127), `enabled boolean`(기본 true), `retired_at?`를 더한다. 지우지 않은 줄의 `(seller_id, schedule_id, local_time, weekdays)`는 하나다. 시각은 분 단위다 | 23514, 같은 줄 두 번 23505 |

- **내 사업장:** "내 발주 시각과 쉬는 날"(BR-025)이다. 자체 출고가 함께 쓰고, 연결된 거래처가 받아 간다. 옮긴 자료는 없다. 이 판 전에는 상품 일정만 있었다.
- **내 사업장의 변경 번호:** 내 사업장 일정 행의 `revision`이다. 내 발주 시각의 줄이나 `workplace` 쉬는 날을 더하거나, 고치거나, 끝내면 **DB trigger가 올린다**(`so_workplace_revision`). 서버는 이 행의 `revision`을 쓰지 않는다. 서버가 빠뜨리면 연결된 상대가 옛 값으로 조용히 발주하기 때문이다(§27.13). 쉬는 날의 이름만 고치면 오르지 않는다. 이름은 상대에게 보내지 않는다. 한 transaction에서 여러 번 올라도 된다. 상대는 commit된 마지막 번호만 보고, 같은지만 견준다.
- **내 발주 시각의 저장 조건:** 켜진 줄이 하나는 있어야 한다. commit 때 DB가 본다(23514). 마지막 켜진 줄을 끄거나 지울 수 없고, 등록을 없앨 수 없고, 쉬는 날만 먼저 넣을 수도 없다. **"1년 안에 발주하는 날이 하루는 있다"는 DB가 막지 못한다.** 서버가 저장할 때 T277-183의 함수로 본다.
- **정한 적 없음과 모두 끔:** 공급처의 일정 행이 없으면 정한 적이 없는 것이다. 행이 있고 켜진 줄이 없으면 모두 끈 것이다. 마지막 줄을 지울 때도 `retired_at`만 넣고 일정 행은 지우지 않는다.
- **공급처와 같게:** 상품과 판매 옵션의 일정 참조가 모두 NULL이면 공급처를 따른다. 둘 가운데 하나라도 있으면 "따로"다. 판매 옵션만 NULL이면 상품을 따른다. NULL의 뜻이 "준비 미완료"에서 바뀌었다. 공급처 일정이 생기기 전에는 준비 상태가 전과 같다.
- **기존 행:** `day_rule='daily'`만 127로 옮긴다. 다른 값이 있으면 뜻을 모르므로 55000으로 멈추고, 사람이 값을 확인한 뒤 다시 돌린다. 분 단위가 아닌 시각(초가 있거나 24:00)도 같다. 옮길 때 상품의 판은 오르지 않는다.

**쉬는 날.** 새 표 둘이다. 둘 다 seller 전용 RLS이고 앱 역할은 지우지 못한다. 끝난 행(`retired_at`)은 되살리지 못한다(23514). 일정의 줄도 같다.

| 표 | 열 | 규칙 |
| --- | --- | --- |
| `supplier_closed_days` | id, name?, scope, set_by, day_rule, month_day?, week_ordinal?, weekday?, starts_on?, ends_on?, retired_at? | 한 행이 규칙 하나다. `scope`는 만든 뒤 바꾸지 못한다 |
| `supplier_closed_day_targets` | id, closed_day_id, supplier_id, retired_at? | `scope='suppliers'`만 행이 있다. 다른 범위에 넣으면 23503이다. 끝나지 않은 `(seller_id, closed_day_id, supplier_id)`는 하나다(23505). 공급처를 뺐다가 다시 넣을 수 있다. 끝난 쉬는 날에는 넣지 못한다(23514). 앱 역할은 `retired_at`만 고친다 |

| `scope` | 걸리는 곳 |
| --- | --- |
| `workplace` | 자체 출고 모두. 연결된 거래처도 받아 간다 |
| `all_suppliers` | 판매자가 직접 정하는 모든 공급처. 나중에 더한 공급처에도 걸린다. 행을 더 만들지 않는다 |
| `suppliers` | 고른 공급처. 자체 출고와 공급처가 등록한 곳은 고를 수 없다(23514) |

| `day_rule` | 채우는 열 | 뜻 |
| --- | --- | --- |
| `month_day` | month_day 1~31 | 매월 그 날짜. 그 날짜가 없는 달은 쉬지 않는다 |
| `month_last_day` | 없음 | 매월 마지막 날 |
| `month_weekday` | week_ordinal 1~4·-1, weekday 월=1~일=7 | 매월 첫째~넷째·마지막 요일 |
| `dates` | starts_on, ends_on(같거나 뒤) | 하루나 기간 |

- **끝난 쉬는 날에 공급처를 더하지 못하게** 대상 행을 넣을 때 DB가 쉬는 날 행을 `FOR SHARE`로 잠그고 본다. 끝내는 쪽이 먼저면 더하는 쪽이 기다렸다가 거부된다. 더하는 쪽이 먼저면 끝내는 쪽이 기다린다. 그래서 끝내는 쪽은 쉬는 날 행을 끝낸 **뒤에** 대상을 다시 읽는다(§27.6의 2번).
- 정해지지 않은 `day_rule`, 그 종류가 쓰지 않는 열의 값, 무한대 날짜는 23514다.
- 여러 날짜나 요일을 고르면 행이 여러 개다. 겹쳐도 되고 하나라도 걸리면 쉰다.
- 고칠 때는 옛 행에 `retired_at`을 넣고 새 행을 만든다. 매주 쉬는 요일은 넣지 않는다. 발주 시각의 요일로 정한다.
- 이름은 앞뒤 빈칸 없이 1~40자다.
- 사용자에게는 월=1~일=7과 비트 값을 보이지 않는다.

**정한 사람(`set_by`).** 공급처 일정과 쉬는 날에 `seller`나 `counterparty`를 적는다. `counterparty`는 연결된 공급처가 등록한 값을 받아 둔 사본이다.

- 앱 역할은 사본의 일정, 줄, 쉬는 날, 대상을 만들거나 고치지 못한다. `set_by`를 `counterparty`로 넣거나 `seller`로 바꾸는 것도 같다(42501). 소유자 역할의 함수만 쓴다. 그 함수는 T277-195가 만든다. **그 전에는 사본이 생길 길이 없다.**
- 사본의 쉬는 날은 `scope='suppliers'`이고 대상이 하나이며 이름이 언제나 NULL이다(CHECK와 trigger, 23514).
- 받아 둔 일정에도 켜진 줄이 하나는 있다. 공급처 일정과 그 공급처에 남은 대상의 `set_by`는 commit 때 같아야 한다(23514). 판매자의 옛 쉬는 날을 끝내지 않고 등록을 받거나, 일정만 판매자 것으로 돌리는 실수를 막는다.

**어느 값을 쓰는지는 view 한 곳이다.** `supplier_dispatch_sources(seller_id, supplier_id, source, schedule_id)`가 공급처마다 한 줄을 준다. `supplier_dispatch_closed_days(seller_id, supplier_id, closed_day_id)`는 그 `source`에 맞는 쉬는 날만 준다. 둘 다 `security_invoker`라 부르는 판매자의 자료만 보인다. 준비 상태(§27.3), 발주 발생(§27.4), 서버의 계산 입력이 모두 이것을 읽는다. `kind`와 `set_by`로 다시 가르지 않는다.

| 공급처 | `source` | 시각 | 쉬는 날 |
| --- | --- | --- | --- |
| 자체 출고(`kind='self'`). 여럿이어도 같음 | `workplace` | 내 사업장의 일정 | `workplace` |
| 연결됐고 공급처가 등록함 | `counterparty` | 받아 둔 일정 | 받아 둔 쉬는 날만 |
| 나머지(미가입, 3PL, 연결됐지만 등록 전, 끊긴 뒤) | `seller` | 그 공급처에 정한 일정. 없으면 정한 적 없음(`schedule_id`가 NULL) | `all_suppliers`와 고른 것 |

- 연결을 끊으면 `source`가 `seller`가 되므로 **"직접 정하는 모든 공급처"의 쉬는 날이 다시 걸린다.** 그래서 주문이 옮겨질 수 있다.
- 공급처를 자체 출고로 바꾸면 그 공급처에 정했던 일정은 쓰지 않고 남는다. 외부로 돌아오면 다시 쓴다.

일정, 줄, 쉬는 날을 바꾸면 그 값을 쓰는 공급처의 판(`mutation_revision`)이 오른다. 내 사업장이면 자체 출고 모두, `all_suppliers`면 `source='seller'`인 공급처 모두다.

### 27.3 다음 발주 시각과 준비 상태

**계산은 T277-183의 순수 함수 하나다.** 규칙, **주문이 온 때**, **지금**, 쓸 수 없는 시각의 목록을 받는다. 다음 발주 시각, 켜진 시각 없음, 1년 안에 없음을 가른다. 결과는 언제나 주문이 온 때와 지금보다 뒤다. 목록에 무엇을 넣는지는 부르는 쪽이 정한다(§27.5). 부르는 쪽이 결과를 보고 다시 부르지 않는다. 1년의 끝은 지금에서 센다. 그래서 "1년 안에 없음"은 날짜가 지나면 저절로 풀리고, 서버가 하루 한 번 다시 본다(§27.6). 화면의 "다음 발주"처럼 주문이 없는 계산은 두 시각에 모두 지금을 넣는다.

| 그날 | 나가는 시각 |
| --- | --- |
| 쉬는 날이거나 공급처의 켜진 줄에 없는 요일 | 없음. 그날 따로 정한 시각이 있었으면 다음 발주하는 날이 대신한다 |
| 공급처와 같게 | 공급처의 켜진 시각 |
| 따로 정했고 그날 시각이 있음(대신하는 날도 같음) | 정한 시각만. 공급처의 그날 마지막보다 늦으면 공급처의 마지막 시각. 모두 썼으면 그 상품의 다음 시각으로 간다 |
| 따로 정했고 그날 시각이 없는데 대신하는 날임 | 주문이 온 때보다 뒤인 공급처의 그날 시각 가운데 아직 쓰지 않은 첫 시각. 모두 썼거나 지났으면 다음 발주하는 날이 이어서 대신한다. 주문이 온 때보다 뒤인 시각이 그날 처음부터 없으면 이어지지 않고 그 상품의 다음 시각으로 간다 |
| 따로 정했고 그날 시각이 없음 | 없음 |
| 공급처에 정한 적이 없고 따로 정함 | 쉬는 날이 아니면 정한 시각 그대로 |

공급처가 월~금 10:00·16:00이고 상품만 토 12:00일 때(R298):

| 주문 | 나가는 때 |
| --- | --- |
| 토요일, 월요일 10:00이 비어 있음 / 이미 씀 / 둘 다 이미 씀 | 월 10:00 / 월 16:00 / 화 10:00 |
| 월요일 10:30에 새로 옴 | 월 16:00 |
| 월요일 16:00이 지난 뒤 새로 옴 | 다음 주 월 10:00 |
| 토요일에 왔고 화 10:00에 들어 있음. 월요일 17:00에 설정을 저장함 | 화 10:00 그대로 |

마지막 줄 때문에 두 시각을 따로 받는다. 지금만 넣으면 다음 주로 밀리고, 주문이 온 때만 넣으면 지난 시각이 나올 수 있다.

**주문이 온 때는 그 이행의 `fulfillment_runs.created_at`이다.** DB가 넣는 값이고 서버는 이 열을 쓰지 않는다. 처음 넣을 때, 옮길 때, 배정 없는 주문을 다시 실을 때 모두 같은 값을 쓴다. 교환 재발송은 새 이행이 생긴 때다. `orders.ordered_at`은 직접 입력하면 오래전일 수 있고, `order_items.created_at`은 재발송에서 원 주문의 때다. 매칭 필요나 보류로 늦게 `발주대기`가 된 주문도 온 때로 센다. 차이가 나는 것은 그 사이에 대신하는 날이 지난, 따로 정한 상품뿐이다. 그때는 다음 정한 요일까지 미루지 않고 지금 뒤의 첫 발주에 보낸다.

**준비 상태는 켜진 줄만 본다.** 쉬는 날은 보지 않으므로 다음 발주 시각을 계산하지 않는다.

| 공급처 \ 상품 | 공급처와 같게 | 따로, 켜진 줄 있음 | 따로, 모두 끔 |
| --- | --- | --- | --- |
| 정한 적 없음 | 준비 안 됨 | 준비됨 | 준비 안 됨 |
| 모두 끔 | 준비 안 됨 | 준비 안 됨 | 준비 안 됨 |
| 켜진 줄 있음 | 준비됨 | 준비됨 | 준비 안 됨 |

"공급처" 칸은 그 공급처가 쓰는 일정이다(§27.2). 자체 출고와 공급처가 등록한 곳은 "정한 적 없음"이나 "켜진 줄 있음"만 있다.

아래가 그 식이다. §22.6 SQL의 `schedule_missing`도 같은 식이다.

<!-- sql:schedule-missing -->
```sql
SELECT t.option_id,
       NOT EXISTS (SELECT 1 FROM product_schedules s
                   JOIN schedule_slots q ON q.seller_id = s.seller_id AND q.schedule_id = s.id
                   WHERE s.seller_id = :seller AND s.id = coalesce(t.schedule_id, d.schedule_id)
                     AND s.enabled AND q.enabled AND q.retired_at IS NULL)
       OR (d.schedule_id IS NOT NULL
           AND NOT EXISTS (SELECT 1 FROM schedule_slots q
                           WHERE q.seller_id = :seller AND q.schedule_id = d.schedule_id
                             AND q.enabled AND q.retired_at IS NULL)) AS schedule_missing
FROM (SELECT o.id AS option_id, coalesce(o.supplier_override_id, p.default_supplier_id) AS supplier_id,
             coalesce(o.schedule_override_id, p.default_schedule_id) AS schedule_id
      FROM sale_options o JOIN products p ON p.seller_id = o.seller_id AND p.id = o.product_id
      WHERE o.seller_id = :seller AND o.id = ANY (:on_sale_options::uuid[])) t
LEFT JOIN supplier_dispatch_sources d ON d.seller_id = :seller AND d.supplier_id = t.supplier_id
```

**사업자명을 받는 때(§20.5).** 공급처의 켜진 줄도 "켜진 스케줄"로 센다. 저장 전에 거짓이고 저장 뒤에 참이면 사업자명을 묻는다. 판정은 아래 질의다. 자체 출고는 언제나 거짓이라 내 발주 시각을 저장할 때는 묻지 않는다. 연결된 공급처는 사업자명이 이미 있다.

- **저장 요청 하나는 모두 저장되거나 모두 되돌아간다.** 사업자명이 없으면 발주 시각, 쉬는 날, 옮긴 주문을 모두 되돌리고 묻는다.
- 판매자가 넣지 않고 닫으면 켜려던 시각을 뺀 나머지(쉬는 날)만 **새 저장 요청**으로 보낸다. 옮길 주문도 그 요청의 설정으로 다시 계산한다. 되돌린 요청의 계산을 쓰지 않는다.
- 요청을 나누는 모양은 T277-179가 정한다.

<!-- sql:supplier-dispatch-on -->
```sql
SELECT EXISTS (SELECT 1 FROM suppliers WHERE seller_id = :seller AND id = :supplier AND kind <> 'self')
AND EXISTS (
  SELECT 1 FROM product_schedules s
  JOIN schedule_slots q ON q.seller_id = s.seller_id AND q.schedule_id = s.id
  WHERE s.seller_id = :seller AND s.enabled AND q.enabled AND q.retired_at IS NULL
    AND (s.id = (SELECT d.schedule_id FROM supplier_dispatch_sources d
                 WHERE d.seller_id = :seller AND d.supplier_id = :supplier) OR s.id IN (
      SELECT coalesce(o.schedule_override_id, p.default_schedule_id)
      FROM sale_options o JOIN products p ON p.seller_id = o.seller_id AND p.id = o.product_id
      WHERE o.seller_id = :seller AND o.retired_at IS NULL AND p.retired_at IS NULL
        AND coalesce(o.supplier_override_id, p.default_supplier_id) = :supplier)))
```

### 27.4 발주 발생과 09:00 수집

`schedule_occurrences.kind`가 둘을 가른다.

| `kind` | schedule_id·slot_id | 시각 | 하나인 단위 |
| --- | --- | --- | --- |
| `dispatch`(기존 행) | 둘 다 있음 | collect_at = scheduled_at − 45분 | `(seller_id, schedule_id, scheduled_at)` |
| `daily_collect` | 둘 다 NULL | collect_at = scheduled_at = KST 09:00 | `(seller_id, scheduled_at)` |

**09:00 수집을 만드는 조건:** 그날 어느 공급처에도, 따로 정한 상품에도 발주가 없을 때다. 발주 시각을 하나도 정하지 않은 판매자도 같다. 판단은 서버가 한다. DB는 하루 한 건만 막는다. 두 worker가 함께 돌아도 한 건이다.

**발주 발생을 남기는 줄**

| 경우 | 남기는 줄 |
| --- | --- |
| 그 시각이 공급처의 켜진 줄에 있음. 대신하는 날의 시각은 언제나 여기다 | 공급처의 줄. 같은 시각을 상품이 따로 정했어도 공급처 줄에만 남긴다 |
| 상품이 정한 시각이 공급처의 마지막 시각으로 당겨짐 | 공급처의 마지막 줄 |
| 상품만 가진 시각, 또는 공급처에 정한 적이 없음 | 상품의 줄 |
| 같은 시각의 줄이 둘(요일이 다르게 겹침) | id가 앞선 줄 |

"공급처의 줄"은 그 공급처가 쓰는 일정의 줄이다(§27.2). 자체 출고가 여럿이면 내 사업장의 줄 하나에 발생도 한 행이고, 발주서는 공급처마다 따로다. 쓰는 공급처가 없는 일정은 발생을 만들지 않는다.

공급처 둘이 자기 일정으로 같은 시각이면 발생은 두 행이다. 그래도 수집은 한 번이다. `collect_at`이 같고, 수집 작업의 `jobs (seller_id, kind, idempotency_key)`를 연결과 `collect_at`으로 만들기 때문이다. 이 키는 서버가 지킨다.

### 27.5 차수의 예정 시각

`purchase_orders`에 `slot_released boolean`(기본 false)과 `advanced_from_at?`가 있다. `(seller_id, supplier_id, scheduled_at)`은 `WHERE NOT slot_released`인 부분 UNIQUE(`purchase_orders_slot_once`)다.

| 경우 | 같은 시각에 다시 발주 |
| --- | --- |
| TRN-PO-41로 취소(`slot_released=true`) | 된다. 발주 시각이나 쉬는 날을 되돌리면 같은 시각에 새 차수를 만든다 |
| TRN-PO-42로 취소(`slot_released=true`) | 된다. 공급처를 되돌리거나 그 시각의 새 주문이 오면 새 차수를 만든다. 발주 시각이 지난 차수도 비운다 |
| TRN-PO-35·36으로 취소 | 안 된다. 이미 검토나 보내기를 시작한 시각이다 |
| TRN-PO-38("빼기")로 취소 | 안 된다. 23505. 그 뒤 주문은 다음 시각으로 간다 |
| 오늘 차수를 먼저 보냄 | 안 된다. 예정 시각을 그대로 두므로 다음 발주로 간다 |
| 뒤 날짜 차수를 미리 보냄 | 원래 시각이 비므로 된다. 새 주문이 있을 때만 만든다 |
| 두 세션이 같은 시각을 함께 만듦 | 하나만 남는다. 뒤는 23505 |

**이미 쓴 시각은 건너뛴다.** 주문을 넣거나 옮길 시각은 쓸 수 없는 시각을 뺀 첫 시각이다. 서버가 **공급처를 잠근 뒤** 그 공급처의 발주서를 읽어 목록을 만들고 계산 함수에 넘긴다(§27.3).

| 그 시각의 발주서 | 목록 | 주문을 넣는 곳 |
| --- | --- | --- |
| `slot_released=false`이고 `차수열림`이 아님(보냄, 보내는 중, 실패, "빼기"로 취소 등 모두) | 넣는다 | 그 뒤의 첫 시각 |
| `차수열림` | 넣지 않는다 | 그 발주서 |
| TRN-PO-41·42로 비움(`slot_released=true`)만 있음 | 넣지 않는다 | 그 시각의 새 발주서 |
| 없음 | 넣지 않는다 | 그 시각의 새 발주서 |

이 규칙이 없으면 저장이 실패한다. 오늘 16:00 발주서를 14:00에 보냈고 15:00에 온 주문이 내일 발주서에 있을 때 15:30에 쉬는 날을 저장하면, 지금 뒤의 첫 시각은 오늘 16:00이다. 그 시각으로 옮기면 23505다.

| 하는 일 | 쓸 수 없는 시각의 목록 |
| --- | --- |
| 새 주문을 발주서에 넣기, 설정 저장 뒤 옮기기, 저장 전에 보이는 옮길 발주서·주문 수와 발송 기한을 넘기는 수 | 넘긴다 |
| 배정 없는 주문을 다시 싣기(§27.6) | 넘긴다 |
| 화면의 "다음 발주", 저장 전에 보이는 바뀌는 다음 발주, `confirmation_wait_until`(§27.7), 발주 발생과 09:00 수집(§27.4) | 빈 목록. 켜진 시각과 쉬는 날만으로 정한다(BR-025 "주문이 있는지는 보지 않는다") |

그래서 오늘 것을 먼저 보낸 뒤에는 화면의 "다음 발주"가 오늘 16:00이고 새 주문은 내일 발주서에 들 수 있다.

**뒤 날짜를 미리 보내기.** 예정 날짜(KST)가 오늘보다 뒤인 차수의 TRN-PO-01은 같은 UPDATE에서 `advanced_from_at`에 원래 시각을, `scheduled_at`에 지금 시각을 넣는다. 판매자가 누른 "지금 보내기"와 "발주 파일 받기"가 같다. DB는 다음을 23514로 거부한다.

- 뒤 날짜 차수를 시각을 바꾸지 않고 TRN-PO-01로 넘김
- 그 밖의 때에 `scheduled_at`을 바꿈. 원래 시각을 남기지 않고 바꿈
- `slot_released`를 TRN-PO-41·42가 아닌 때에 켜거나, 켠 뒤 되돌림

확인하지 못해 빠진 주문은 `advanced_from_at`의 차수로 옮긴다. 그 시각의 차수가 있으면 거기에 넣고 없으면 만든다. **그 시각을 지금 쓸 수 없으면 새로 계산한 다음 시각으로 간다.** 이미 지났거나, 이미 썼거나, 그 사이 쉬는 날이 되거나 꺼진 때다. `advanced_from_at`은 이때만 쓴다.

**"n일 지남"은 따로 정하지 않는다.** 언제나 `scheduled_at`의 KST 날짜부터 센다. 미리 보낸 발주서는 누른 날이 `scheduled_at`이다. 파일을 처음 받은 날이 아니라 누른 날부터 센다(R298 1번, SCN-PO-37). 까닭은 설계 기록 6절에 있다.

**발주하지 않는 시각의 차수를 DB가 막지 않는다.** 서버의 몫이다. 쉬는 날에도 "지금 발주"와 밀린 발주는 되고, 저장한 뒤 설정이 바뀌면 옛 차수의 시각이 규칙과 달라지므로 늘 참인 제약이 아니다.

**서버가 지킬 것**

- `ON CONFLICT (seller_id, supplier_id, scheduled_at) WHERE NOT slot_released`로 쓴다. WHERE가 없으면 42P10이다.
- `send_idempotency_key`를 예정 시각에서 만들지 않는다. 차수마다 새로 만든다. 예정 시각에서 만들면 TRN-PO-41·42로 비운 시각에 차수를 다시 만들 때 23505다.

### 27.6 설정 저장과 옮기기(TRN-PO-41)

발주 시각, 쉬는 날, 상품의 일정, 공급처 종류를 바꾸는 저장은 영향받는 주문을 **같은 transaction**에서 옮기고 싣는다. **상품의 공급처나 연결을 바꾸는 저장은 옮기는 대상, 잠금, 닫는 전이가 달라 §27.6.1을 따른다.** 이 절의 저장이 옮기는 대상은 둘이다.

- **열린 차수의 주문:** `차수열림`이고 `frozen_at`이 NULL이며 `scheduled_at`이 지금보다 뒤이고, 만들 때 고정한 자체 출고 구분이 공급처의 지금 종류와 같은 차수.
- **배정이 없는 발주대기 주문:** 아래 **실을 수 있는 주문의 조건**에 맞는 것.

**실을 수 있는 주문의 조건.** 새 주문을 차수에 넣을 때, 다시 실을 때, "발주 시각이 없어 기다리는 주문"을 셀 때(§27.14)가 모두 이것이다. 서버는 함수 하나로 둔다.

1. 이행이 `발주대기`이고 `po_assignments`에 없다. 보류는 상태가 달라 들지 않는다.
2. 취소 확인이 끝나지 않은 클레임이 없다. 공급사에 출고 중지를 묻는 중(`출고확인중`, `판매자전달대기`)도 끝나지 않은 것이다. 이 조건이 없으면 자체 출고에서 DB가 배정을 23514로 거부해(§24.4) 설정 저장이 통째로 되돌아간다.
3. 양식 필수 칸이 비어 빠진 채가 아니다. **지금 이행의 공급처로 가는 차수에서 빠진 기록만 본다.** 옛 공급처의 양식에 빈 칸이 있어 빠졌던 기록은 새 공급처로 옮긴 주문을 붙잡지 않는다.
4. 거래처 상품 때문에 멈추지 않았다. 그 주문의 판매 옵션에 열린 `supply_out_of_stock`, `supply_reconfirm`, `supply_unlinked` 예외(§19.28.1)가 없어야 한다. 담당중과 미룸도 열린 것이다. **이행의 공급처가 그 옵션의 지금 공급처일 때만 본다.** 예외는 옵션의 지금 공급처 이야기라, 대체 공급처를 고른 주문은 붙잡지 않는다.

4번이 없으면 품절인 동안 쉬는 날 하나만 저장해도 그 주문이 발주서에 다시 실린다(BR-021 "멈추는 범위", SCN-SUPPLY-06). **연결 상태가 아니라 열린 예외를 읽는다.** 판매자 자기 자료이고, 풀리는 때(TRN-SUPPLY-09·22, 새 연결, 공급처 변경)가 이미 예외를 닫는 때로 정해져 있다. 거래 연결이 끊겨 끝난 상품은 예외가 없으므로 실린다. 연결 상태를 읽으면 해제된 까닭과 그 뒤의 연결까지 다시 가려야 한다. 예외가 아직 만들어지지 않은 짧은 사이에는 실릴 수 있다. 게시 때의 계산(§19.28.7)이 그것을 뺀다.

예외를 닫는 transaction이 그 주문을 싣고 할 일을 다시 본다(§27.14). 열린 차수에 든 채 멈춘 주문은 시각이 그대로면 두고(게시 때 빠진다), 시각이 바뀌면 새 차수에 넣지 않고 배정을 푼다.

둘째가 없으면 주문이 멈춘다. 발주 시각을 모두 끄면 배정이 풀리는데, 다시 켜도 옮길 차수가 없어 아무 발주서에도 들지 않는다. 화면은 "준비됨"이고 할 일도 없다. 첫 시각을 켤 때, 쉬는 날을 지워 "1년 안에 없음"이 풀릴 때, 쓰는 값이 바뀔 때(내 발주 시각 등록, 종류 변경, T277-195의 등록·연결·끊김)도 같다.

| 바꾸는 것 | 영향받는 공급처 |
| --- | --- |
| 내 발주 시각과 쉬는 날 | 자체 출고 모두 |
| 직접 정하는 모든 공급처의 쉬는 날 | `source='seller'`인 공급처 모두 |
| 고른 공급처의 쉬는 날(어느 화면에서 고치거나 지워도 같음) | 그 쉬는 날에 걸린 공급처 모두. 바꾸기 전과 뒤를 합친다. 한 공급처의 화면에서 지워도 나머지 공급처의 주문까지 옮긴다 |
| 공급처의 발주 시각, 공급처 종류 | 그 공급처 |
| 상품이나 판매 옵션의 일정 | 그 상품의 주문이 든 열린 차수와 배정 없는 이행의 공급처 |
| 상품이나 판매 옵션의 공급처, 상품 연결 | §27.6.1 |

1. 여러 공급처에 걸리는 저장(위 표의 앞 두 줄)은 발주 달력을 배타로 잠근다(`so_lock_dispatch_calendar(true)`). 새 공급처를 만들거나 종류를 바꾸는 transaction은 다른 root를 잠그기 **전에** 공유로 잠근다. 그래야 그 공급처가 빠지지 않고 교착도 없다. 표의 trigger도 같은 잠금을 잡는다. 이 함수는 **부른 쪽 자신의 달력만** 잠근다. 두 판매자를 함께 다루는 T277-195는 다른 함수를 쓴다(§27.13).
2. 영향받는 공급처 → 두 대상의 상품주문 → 차수를 `so_lock_mutation_roots`로 잠근다. **영향받는 공급처의 보내지 않은 주문에 끝난 줄이 있으면 그 줄의 공급처도 함께 잠근다.** 옮긴 적 있는 주문의 옛 차수까지 commit 때 잠그기 때문이다(§27.6.1). 종류 안에서는 UUID 순서다. 40P01을 받으면 처음부터 다시 한다. 여러 공급처에 걸린 쉬는 날도 공급처를 모두 UUID 순서로 잠근다. 잠근 뒤 대상을 다시 읽고, 다르면 처음부터 다시 한다. **주문을 `발주대기`로 보내는 동작(TRN-ORD-01·03·06·18)도 공급처를 먼저 잠근다.** 그래야 저장하는 사이 풀려난 주문이 빠지거나 두 번 실리지 않는다.
3. 설정을 바꾼다. DB 시계를 한 번 읽고, 주문마다 온 때와 그 시각으로 다음 발주 시각을 계산한다(§27.3). 공급처는 상품의 지금 공급처가 아니라 **이행과 차수의 공급처**다. 공급처를 바꾸는 저장은 이행의 공급처부터 덮어쓰므로 이 문장이 그대로 맞는다(§27.6.1). 이미 쓴 시각은 건너뛴다(§27.5). 2번의 공급처 잠금 뒤에 읽은 발주서로 판단한다.
4. 시각이 그대로인 주문은 둔다. 바뀐 주문은 옛 줄을 끝내고 새 차수의 줄로 옮긴다. 다음 발주 시각이 없으면 배정을 풀고 `발주대기`로 둔다(`so_release_ended_assignment`, §23.3).
5. 남은 주문이 없는 차수만 TRN-PO-41(차수열림 → 취소됨)로 닫고 `slot_released=true`를 넣는다. 사유는 `schedule_changed`다.
6. 배정이 없던 주문을 다음 발주 시각의 차수에 싣는다. 없으면 그대로 둔다.
7. 할 일을 닫고 다시 만든다(§27.9·27.14). 6번에서 실은 차수와, 시각을 찾지 못해 남은 주문도 본다.

**여러 공급처에 걸린 쉬는 날을 고칠 때**(BR-025, SCN-PO-40). 규칙이 한 행이라 표는 그대로 된다. 옛 행을 `retired_at`으로 끝내고 새 행과 대상을 넣는다. 옛 행은 `retired_at IS NULL`일 때만 끝내고, 0행이면 이미 바뀐 것이므로 저장을 모두 거부한다. 두 화면이 함께 고쳐도 새 행이 둘 생기지 않는다. 조건 없이 끝내면 DB가 23514로 거부한다.

**저장하지 않아도 날이 지나면 풀리는 것:** "1년 안에 없음"은 날짜가 지나면 시각이 생긴다. 서버가 하루 한 번 열린 `dispatch_time_missing`의 공급처마다 3~7번을 설정 변경 없이 돌린다. 아주 긴 쉬는 날에서만 생기므로 따로 표를 두지 않는다.

**저장 도중 발주 시각이 지나면** TRN-PO-41이 23514로 거부된다. 서버는 transaction을 처음부터 다시 한다. 그 차수는 이제 지난 차수라 대상이 아니다.

**공급처 종류를 바꿀 때 이미 만든 발주서는 옮기지 않는다**(SCN-PO-19, R279). 그 발주서와 그 시각까지 온 주문은 전 방식대로 나간다. 그 뒤 그 날을 쉬는 날로 넣어도 옮기지 않는다(R315 답). 일찍 보내려면 "지금 발주"를 쓴다. 그래서 종류가 다르고 예정 시각이 지금보다 뒤인 열린 발주서가 있으면 배정 없는 주문과 새 주문을 가장 이른 그 발주서에 넣는다. 없으면 새 종류가 쓰는 값으로 계산한다.

**DB가 거부하는 때(모두 23514).** 서버는 차수의 UPDATE 하나로 `취소됨`과 `slot_released=true`를 함께 넣고 그다음 사건을 넣는다.

| 때 | 거부하는 것 | 함수 |
| --- | --- | --- |
| 차수를 고칠 때 | `차수열림 → 취소됨`이 아닌데 `slot_released`를 켬, 켠 뒤 되돌림 | `so_dispatch_slot_guard` |
| TRN-PO-42 사건을 넣을 때 | 차수를 비우지 않음. 발주 시각은 보지 않는다 | `so_dispatch_slot_guard` |
| TRN-PO-41 사건을 넣을 때 | 차수를 비우지 않음, 발주 시각이 지금과 같거나 지남 | `so_dispatch_slot_guard` |
| commit | 비웠는데 TRN-PO-41·42 사건이 없음 | `so_slot_release_guard` |
| commit | 남은 발주 줄이나 배정이 있음 | `so_closed_batch_guard`(§24.11) |

발주 시각이 지났는지는 TRN-PO-41에만 묻는다. TRN-PO-42는 같은 함수 둘이 받고 시각만 보지 않는다.

41의 행위자는 가리지 않는다. 판매자가 바꾸면 `owner`이고 `system`도 저장된다. 거래 상대는 T277-195가 더한다(§27.13). 사업자명을 먼저 읽는 저장은 §20.5의 순서를 그 앞에 둔다.

**자체 출고도 TRN-PO-41로 옮긴다.** 차수열림 → 취소됨은 `slot_released`인 때만 허용한다(§24.4). "빼기"(TRN-PO-38)는 자체 출고에서 그대로 거부된다. 옮기기는 묻는 중인 주문의 거부(§24.4)에 걸리지 않는다. 자체 출고 차수에 든 주문의 취소는 그 상태로 가지 못한다.

**보내기·파일 받기·주문 모으기·보류 해제와의 경합.** 네 동작도 2번의 순서로 잠근 뒤 차수 상태를 다시 읽는다.

| 먼저 끝난 쪽 | 뒤에 온 쪽 |
| --- | --- |
| 설정 저장 | 보내기와 파일 받기는 차수가 `취소됨`인 것을 보고 아무것도 보내지 않는다. 새 주문과 보류가 풀린 주문은 새 시각의 차수에 든다 |
| 보내기·파일 받기 | 설정 저장은 그 차수를 옮기지 않는다 |
| 보류 해제 | 설정 저장이 그 주문을 배정이 있으면 옮기고 없으면 싣는다. 한 번만 실린다 |

### 27.6.1 상품의 공급처나 연결을 바꾸는 저장: 옮긴 기록과 TRN-PO-42 (T277-206)

근거는 BR-025 "상품의 공급처를 바꾼 때", TRN-ORD-35·36·46·47, TRN-PO-35·36·42, TRN-MAP-07·08이다(R315·R316·R321·R331·R332). migration은 `20261225020000_supplier_switch.sql`과 `20261225020100_supplier_switch_validate.sql`이다. 옮기는 서버는 T277-203이 만든다. **공급처를 바꾸는 저장, 상품 연결을 바꾸는 저장(TRN-MAP-08), 연결을 푸는 저장(TRN-MAP-07)은 서버 함수 하나를 함께 쓴다.** 다른 것은 까닭과 사건뿐이다.

**가장 먼저 지키는 것은 하나다. 서버가 실수해도 한 주문이 두 공급처로 나가는 모습이 저장되지 않아야 한다.** 규칙끼리 부딪히면 이것으로 고른다.

**옮기는 것과 두는 것.** 새 이행을 만들지 않고 이행의 `supplier_id`를 덮어쓴다.

| 주문이 있는 곳 | 하는 일 |
| --- | --- |
| `차수열림`(발주 시각이 지난 것도), `검토대기` | 옮긴다 |
| 배정이 없음(발주 시각이 없어 기다림, 재확인에서 빠짐, 거래처 상품의 연결이 끊겨 멈춤) | 옮긴다 |
| `발주보류` | 옮긴다. 보류는 그대로이고 배정은 푼다. 풀리면(TRN-ORD-06) 새 공급처의 다음 발주로 간다 |
| 확실한 `전달실패` | 옮긴다. `delivered_at`이 NULL이고, 살아 있는 파일 판이 없고, 마지막 TRN-PO-07의 까닭이 `manual_handoff`·`post_failed`·`link_inactive`인 것이다. "아직 안 전했어요"라고 답한 뒤 새 파일을 받기 전도 든다 |
| 상품 연결이 끊긴 교환 재발송 | 옮긴다 |
| 대체 공급처를 고른 적이 있지만(TRN-ORD-18) 지금 이행의 공급처가 바꾸기 전 상품의 공급처와 같음 | 옮긴다 |
| **`전송전확인`, `전송중`** | **저장 전체를 받지 않는다.** 두고 가면 다시 바꿔도 옮길 수 없다 |
| `전달됨` 뒤, 파일을 받음, 까닭을 모르는 `전달실패` | 둔다. 옛 공급처가 받았을 수 있다 |
| 이미 나갔을 수 있는 차수에서 빠져 지금은 같은 공급처의 다음 발주에 있거나 배정이 없음(까닭을 모르는 실패에서 TRN-PO-39로 뺌, 보내는 중에 보류됐다가 풀림) | 둔다. 앞 차수로 이미 받았을 수 있고 DB도 옮기기를 거부한다. 서버는 `so_order_left_sent(이행)`이 참인지로 가른다. 가르지 않으면 그 상품의 저장 전체가 되돌아간다. 차수가 움직이기 전에 빠진 주문은 여기에 들지 않고 옮긴다(일정을 바꿔 일부만 다음 발주로 간 것, 배정만 푼 것) |
| 그 주문만 다른 공급처로 정했고(TRN-ORD-18) 그 공급처가 바꾸기 전 상품의 공급처와 다름: **상품의 공급처만 바꿈** | 둔다. 고른 공급처가 그대로 보낸다 |
| 위와 같음: **상품 연결을 바꿈** | 옮긴다. 고른 공급처는 옛 상품에 대한 것이므로 새 상품의 공급처로 간다. 그 공급처가 이미 품절로 답한 곳이어도 옮긴다(R464) |
| 위와 같음: **상품 연결을 해제함** | 매칭필요로 옮긴다(TRN-ORD-35·36). 고른 공급처는 남기지 않으며, 다시 연결하면 새로 연결한 상품의 공급처를 쓴다 |
| 출고할 목록이 된 자체 출고 | 둔다. 연결을 바꾸거나 해제해도 같다 |
| 아직 품절(`공급사불가`)이고 대체 공급처를 정하지 않음 | 둔다. 정하면(TRN-ORD-18) 옛 상품으로 발주대기가 되고, 그 뒤의 연결 변경과 해제에서는 위의 대상이다 |
| 내 상품을 바로 고른 주문(`quantity_unit='sale_option'`) | 연결을 바꾸거나 해제할 때 둔다. 보내지 않은 주문 수에도 세지 않는다(R478). 상품의 공급처를 바꿀 때는 위 행들을 따른다 |
| 그 밖의 교환 재발송 | 둔다. 원래 공급처가 다시 보낸다. 공급처를 따로 정했어도 연결 변경과 해제에서 그대로다(R466) |

- **연결을 바꾸거나 해제할 때의 대상은 지금 연결과 상품이 다른 주문 모두다**(R467·R507). 줄에 든 행을 가리키고(`listing_id`), `quantity_unit='listing'`이고, 이행이 `발주대기`·`발주보류`이고, `sale_option_id`가 새로 연결할 옵션과 다른 주문이다. 해제하면 지금 연결이 없으므로 `sale_option_id`가 있는 주문이 모두 든다. 바로 앞 연결의 상품인지는 묻지 않고, 배수도 견주지 않는다. 빠뜨리면 23514다(§34.2).
  - 전 배수로 남은 주문, 연결을 바꾼 뒤에 등록한 옛 상품의 주문서 링크 주문(§16.5)이 든다.
  - 연결을 바꿀 때 품절이었다가 뒤에 대체 공급처를 정해 돌아온 옛 상품의 주문(TRN-ORD-18)도 든다. 서비스 기획 총괄이 2026-12-28에 확인했다(R507). 근거는 기획 [PR #404](https://github.com/tom783/sellerOrder/pull/404)(T236-272)다.
  - 새로 연결할 옵션과 이미 같은 주문은 옮기지 않는다. X → Y → X로 돌아가면 X로 남아 있던 주문은 그대로 두고 DB도 받는다. 배수는 그 주문의 `mapping_rule_id` 그대로다. 옮기려 하면 옛 옵션과 새 옵션이 같아 23514로 전체가 되돌아간다.
  - 등록하는 저장과 대체 공급처를 정하는 저장 자체는 줄의 연결이 달라졌어도 받는다.
  - API.md §25의 대상 3번·4번과 openapi의 `x-mapping-line-contract`도 같은 기준이다(T277-361, [PR #417](https://github.com/tom783/sellerOrder/pull/417)). 이 기준으로 세고 옮기는 서버는 T277-319다.
- **처음 보내기 전의 재확인에서 주문을 뺄 때는 반드시 제외 기록(`po_exclusions`)을 남긴다.** 양식 고정본이 있는 차수는 고정본을 만들기 전에 남긴다. 고정본으로 확정한 뒤나 보내기를 시작한 뒤의 제외는 근거가 되지 않으므로, 그때 빠지는 주문은 줄을 끝낸다(§31.8). 그렇게 줄을 끝낸 주문은 제외 기록을 함께 써도, 그 차수가 나간 뒤에는 이미 나갔을 수 있는 주문으로 읽혀 다른 공급처로 옮기지 못한다. 같은 공급처의 다음 발주와 보류는 된다. 제때 기록을 남기지 않아도 보내지 않은 주문이 옮겨지지 않는다. `전송전확인`이나 `검토대기`에서 기록 없이 줄만 끝내면 DB는 보내기 전에 빠진 것인지 알 수 없어, 그 차수가 `전송전확인`이거나 나간 뒤에는 "둠"으로 본다. 취소로 뺀 것은 TRN-ORD-05 사건이 근거다.
- **이 migration 전에 끝난 줄은 적힌 `ended_at`을 믿는다.** 그때는 이른 시각을 거부하는 규칙(§24.12)이 없었다. 보내기를 시작한 뒤 끝내면서 그 전 시각을 적은 옛 줄이 있으면 이미 빠진 줄로 보인다. 줄을 끝내는 제품 코드가 아직 없어 그런 줄은 없어야 한다.
- **`so_order_left_sent`의 거짓은 "옮겨도 됨"의 허락이 아니다.** 다른 판매자의 이행과 판매자 설정(`app.seller_id`)이 없는 세션에도 거짓이 나온다. 마지막 판정은 commit 때의 DB 검사다.

**옮긴 기록.** TRN-ORD-46(`발주대기`)과 47(`발주보류`)은 상태가 그대로이고 `version`이 1 오르는 사건이다. 새 열 `state_events.switch_snapshot jsonb?`에 다음 모양으로 적는다. 다른 사건에서는 NULL이다.

```json
{"from": {"supplier_id": "…", "supplier_name": "…", "product_id": "…", "product_name": "…", "option_id": "…", "option_name": "…"},
 "to":   {"supplier_id": "…", "supplier_name": "…", "product_id": "…", "product_name": "…", "option_id": "…", "option_name": "…"}}
```

| 까닭(`reason_code`) | 적는 칸 | 달라야 하는 것 |
| --- | --- | --- |
| `supplier_changed` | 공급처 두 칸씩 | 옛 공급처와 새 공급처 |
| `mapping_changed` | 여섯 칸씩 | 옛 옵션과 새 옵션. 공급처는 같아도 된다 |

- **그때의 이름을 함께 적는 까닭.** 공급처, 상품, 옵션의 이름은 뒤에 바뀌고 보관된다. ID만 적으면 단계 기록의 "공급처를 바꿨어요 · A → B"가 나중 이름으로 바뀐다. 발주 줄의 `product_snapshot`처럼 그때의 값을 남기는 것이 이 저장소의 방식이다.
- **열 하나로 둔 까닭.** 두 전이에서만 쓰는 값이라 열 열두 개를 모든 사건에 더하지 않는다. 자유 글이 되지 않게 CHECK(`state_events_switch_snapshot`)가 칸의 이름, UUID의 모양, 빈 이름을 본다. commit에서 ID가 이 판매자의 것이고 이름이 지금 이름인지, 새 옵션이 상품주문의 옵션인지, 공급처가 이행의 실제 변경과 같은지 본다. 그래서 다른 판매자의 ID는 적을 수 없다.
- **FK는 없다.** 기록은 그 주문의 사건과 함께 5년 파기로 지워지고(§10.4), 공급처나 상품을 지우는 순서에는 끼어들지 않는다. 이름은 판매자가 적은 업무 자료이고 수취인 정보가 아니다.
- **보이는 범위.** 판매자의 주문 상세에만 보인다. 공급처 쪽 조회와 거래 상대에게 주는 판에 넣지 않는다. 지금 이 열을 읽어 내보내는 함수와 view는 없고, 새로 만들 때도 넣지 않는다. "자리를 비운 동안"과 "오늘 보낸 주문"의 수는 바뀌지 않는다(SW08·SW09).
- **그대로인 것.** 신규나 매칭필요에서 공급처가 처음 정해지는 것(TRN-ORD-01·03)과 대체 공급처(TRN-ORD-18)는 전과 같은 사건이다. 매칭 필요 주문은 옮기는 대상이 아니다.

**T277-203이 쓸 차례.** 한 transaction이다. 시험의 SQL 대역(`supplier-switch-fixture.ts`의 `change()`)이 이 차례다. 표마다 한 문장으로 쓴다.

| 차례 | 하는 일 | 어기면 |
| --- | --- | --- |
| 1 | `so_lock_mutation_roots`로 **공급처(옛 곳, 새 곳, 대상 이행의 공급처, 대상 주문의 끝난 줄의 공급처) → 상품 → 판매 옵션(옛것과 새것) → 판매처 줄(연결을 바꾸거나 풀 때) → 상품주문 → 차수**를 한 번에 잠근다. 끝난 줄의 공급처를 넣는 까닭은 아래 "옮긴 적 있는 주문"에 있다 | 양식 저장, 보내기, 다른 설정 저장과 교착(`40P01`)할 수 있다. **40P01을 받으면 되돌리고 처음부터 다시 한다** |
| 2 | 대상을 다시 읽는다. 잠그기 전과 다르면 되돌리고 처음부터 다시 한다. `전송전확인`이나 `전송중`에 든 주문이 하나라도 있으면 아무것도 저장하지 않고 "지금 발주를 보내는 중"이라고 답한다 | 23514 "보내는 중이거나 파일을 받은 차수의 주문은 옮길 수 없음" |
| 3 | 상품이나 옵션의 공급처, 또는 연결을 바꾼다. 구성 SKU의 공급처도 바꾼다(§16.2). DB 시계를 한 번 읽어 아래 시각에 모두 쓴다 | |
| 4 | 옛 줄을 끝내고(`ended_at`) 배정을 푼다(`so_release_ended_assignment`). 연결을 풀 때는 떠나는 차수에 제외 기록("매칭 필요")도 적는다 | 23514 "끝나지 않은 발주 줄과 이행의 공급처가 다름". 확정 전 차수에 제외 기록이 없으면 23514 "연결을 풀어 발주서에서 뺀 주문의 제외 사유는 매칭 필요" |
| 5 | 연결을 바꾸거나 풀면 상품주문의 `listing_id`·`sale_option_id`·`mapping_rule_id`를 한 문장에서 바꾼다. 새 연결이 줄의 다른 행에 있으면 `listing_id`도 그 행이 된다. 해제하면 뒤의 두 열을 함께 비운다. 이행의 `supplier_id`를 덮어쓰고 `version`을 1 올리며, 사건(46·47, 연결을 풀면 35·36)을 넣는다. 35·36은 `supplier_id`를 비운다. 이 사건이 그 저장에서 이행의 **마지막 사건**이어야 다음에 옮길 때 옛 줄이 빠진 근거가 된다 | 23514 "보내지 않은 주문의 공급처는 옮긴 기록(TRN-ORD-46·47)과 함께만 바꿈" |
| 6 | 그 옵션의 열린 거래처 상품 예외를 닫는다(§19.28.1). 옛 공급처의 품목명 할 일도 근거가 없어졌으면 닫는다(§22.4) | 다음 발주에 실리지 않는다 |
| 7 | 실을 수 있는 주문(§27.6)을 새 공급처의 다음 발주 시각의 차수에 싣는다. 시각이 없으면 배정 없이 둔다 | 23514 "옮긴 주문은 아직 보내지 않은 차수 하나에만 남아야 함" |
| 8 | 남은 주문이 없는 옛 차수를 닫는다. `차수열림`은 TRN-PO-42(`slot_released=true`, `owner`), `검토대기`는 35, `전달실패`는 36(둘 다 `system`)이다 | 23514 "배정이 남은 차수는 취소할 수 없음" |
| 9 | 닫힌 발주서의 할 일을 닫고 새로 생긴 할 일을 만든다(§27.9·27.14) | |

TRN-PO-42의 까닭은 `supplier_changed`(공급처 변경), `mapping_changed`(상품 연결 변경), `mapping_required`(매칭 필요) 셋이고 그 밖의 값, 빈 값, `owner`가 아닌 행위자는 CHECK(`state_events_switch_closed`)가 거부한다. 발주 시각이 지났는지는 보지 않는다. 파일은 확정한 차수에서만 받을 수 있으므로 `차수열림`이면 받은 파일이 없다. 다른 상품의 주문이 남은 차수는 닫지 않는다.

**"아직 안 전했어요"로 닫는 서버(TRN-PO-34)는 배정을 먼저 푼다.** 재확인에서 제외된 주문은 남은 줄로 세지 않지만 배정은 남아 있다. 그 줄을 끝내고 배정을 푼 뒤 34를 적는다. 그대로 닫으면 23514 "배정이 남은 차수는 취소할 수 없음"이다.

**DB가 거부하는 때(모두 23514).**

| 거부하는 것 | 함수(trigger) |
| --- | --- |
| `발주대기`·`발주보류` 이행의 공급처를 46·47이나 35·36 사건 없이 바꿈. 이미 보낸 이행의 공급처를 TRN-ORD-18 없이 바꿈. 사건의 공급처가 실제 변경과 다름 | `so_run_supplier_guard`(`run_supplier`) |
| `신규`·`매칭필요`에서 공급처를 정하거나 `공급사불가`에서 대체 공급처를 고르는데, 그 이행에 이미 나갔을 수 있는 차수에서 빠진 줄이 있음 | 위와 같음. 판정은 `so_run_left_sent` |
| 끝나지 않은 발주 줄의 공급처가 이행의 공급처와 다름. 배정뿐 아니라 줄을 모두 본다. 보낼 목록은 배정이 아니라 끝나지 않은 줄로 만들기 때문이다 | `so_line_supplier_guard`(`line_supplier`·`line_supplier_update`) |
| 옮긴 주문에 끝나지 않은 줄이 둘 이상이거나, 그 줄이 배정된 줄이 아니거나, 이미 보내기를 시작한 차수에 있음 | 위와 같음, `so_switch_leave_guard` |
| 이미 나갔을 수 있는 차수에서 46·47·35·36으로 뺌(아래 표). 앞선 저장에서 뺀 줄도 본다 | `so_switch_leave_guard`(`switch_leave`), `so_run_left_sent` |
| 35·36 뒤에 줄이나 배정이 남음 | 위와 같음 |

| 차수의 모습 | 빼기 |
| --- | --- |
| `전송전확인`, `전송중` | 거부. 같은 transaction에서 그 상태를 벗어나게 한 뒤 빼는 것도 거부한다 |
| 살아 있는 파일 판에 그 주문이 들어 있음 | 거부. 상태를 묻지 않는다 |
| `delivered_at`이 있음 | 거부 |
| 까닭을 모르는 `전달실패`(TRN-PO-07의 까닭이 위 셋이 아니거나, 사람 확인을 기다리다 끝남) | 거부 |
| `사람확인대기`·`판매자발송대기`·`방확인대기`, 확정한 자체 출고 | 거부 |
| 재확인에서 빠진 주문(확정할 때 목록에 없던 줄) | 통과. 그 차수로는 나가지 않은 것이 정해졌다 |
| 취소로 뺀 주문(TRN-ORD-05와 CAN-01·02) | **뺄 때** 차수가 아직 나갔을 수 없었으면 통과한다. 전송 직전 재확인(SCN-ORD-04), "아직 안 전했어요" 뒤, 확실한 실패가 여기에 든다. 뺄 때 이미 전달됐거나 보내는 중이거나 까닭을 모르는 실패였으면 위 행들을 그대로 따른다. 그 차수가 뒤에 확실한 실패로 끝났으면 통과한다. **보내는 중이나 까닭을 모르는 실패에서 뺀 줄은 T277-256부터 새로 생기지 않는다(§31).** 판정은 전에 저장된 줄을 위해 남긴다 |
| 품절로 돌아온 주문(TRN-ORD-18) | 옮기기 전 공급처의 줄만 통과. 대체 공급처의 줄은 위 행들을 그대로 따른다 |

마지막 두 거부는 카드의 네 조건(전송전확인, 전송중, 유효한 파일, `delivered_at`)보다 넓다. 앞의 네 조건만 보면 이미 공급처가 받았을 수 있는 주문을 새 공급처로도 보낼 수 있어 넓혔다.

- **줄을 먼저 끝내고 나눠 저장해도 거부한다.** `ended_at`은 앱이 적는 값이라 그것만으로는 믿지 않고, 이미 빠진 줄이라는 근거를 둘만 받는다. ① 앞선 transaction의 46·47·35·36 사건이 줄보다 뒤에 있다. ② 그런 사건이 없고, 줄이 그 차수의 첫 사건보다 먼저 끝났다. 움직인 차수의 줄에 그보다 이른 시각을 적는 것은 `so_line_end_time`이 거부하므로(§24.12) 이 비교는 믿을 수 있다. 같은 시각은 근거가 아니다. 둘 다 없으면 그 차수에 지금까지 일어난 일을 모두 본다. 공급처가 같은 연결 변경은 줄을 남길 수도 있으므로 그 뒤에 만든 새 줄이 있을 때만 근거가 된다.
- **그 transaction에서 이행의 마지막 사건만 근거다.** commit 때 끝나지 않은 줄은 이행의 공급처와 같아야 한다. 그래서 다른 공급처로 떠난 채 끝난 저장이라면 옛 줄은 틀림없이 빠져 있다. 한 저장에서 A → B → A로 되돌아오거나 35 뒤에 바로 03으로 다시 연결하면, 그 저장에서 먼저 넣은 줄이 살아 있을 수 있어 근거로 쓰지 않는다. 대체 공급처(18)도 같은 까닭으로, 18보다 앞선 transaction의 사건보다 먼저 만든 줄만 옛 줄로 본다.
- **넓게 거부하는 곳.** 답(PO-33)이나 보내기의 실패와 옮기기를 한 transaction에 넣으면 거부한다. 서버는 답이나 실패를 먼저 저장하고 다음 저장에서 옮긴다. 전달됨과 품절, 대체 공급처를 한 transaction에 넣은 주문도 거부된다. 실제로는 전달이 늘 앞선 저장이다.
- **검사를 당기는 우회.** 위 검사도 모두 미뤄 둔 검사라 앱이 먼저 당길 수 있다. 하나씩, 그리고 모두 당긴 뒤 나머지를 바꾸는 시도를 거부한다(SG07).

**DB가 막지 않는 것(서버의 몫).**

| 경로 | 지금 |
| --- | --- |
| 상품의 공급처만 바꾸고 주문을 옮기지 않음 | 저장된다. 그 주문은 옛 공급처 한 곳으로만 나간다 |
| `발주대기` 주문의 `sale_option_id`를 사건 없이 바꿈 | 저장된다. 나가는 곳은 하나다 |
| 상품의 공급처만 바꾸면서 대체 공급처를 고른 주문까지 옮김, 교환 재발송까지 옮김 | 저장된다. 옮기는 대상을 가르는 것은 서버다 |
| 사건에 적은 옛 상품과 옵션이 실제로 바꾸기 전의 것인지 | 이 판매자의 것인지만 본다 |
| 앱이 `created_at`이나 `recorded_at`을 틀리게 적음(줄, 사건, 제외 기록) | 저장된다. 두 열은 DB의 시계가 기본값이고 서버는 적지 않는다. 지난 줄이나 뒤의 사건처럼 적으면 이미 빠진 줄이나 확정 전의 제외로 보일 수 있다 |
| 제외를 풀고 보낸 뒤 그 풀기(`override_by`·`override_at`)를 지움 | 저장된다. 보내는 목록에 들지 않았던 줄로 보인다. 양식 목록을 고정한 차수는 목록으로 보므로 해당하지 않는다 |
| 공급처가 같은 연결 변경 뒤에 옛 줄을 끝내지 않고 새 줄을 하나 더 넣음 | 저장된다. 새 줄이 옛 줄이 빠진 근거가 되어, 옛 차수로 보낸 뒤에도 옮겨진다. 새 줄은 옛 줄을 끝낸 뒤에 넣는다 |
| `전송전확인` 차수의 줄을 끝내지 않고 `batch_id`를 바꿔 옮김 | 저장된다. 그 차수가 이미 그 주문을 보내는 목록에 넣었으면 두 곳으로 나간다. 줄은 끝내고 새로 만든다(§24.11) |
| 첫 전송이 `전송중`일 때 TRN-ORD-05로 빠진 주문이 철회 뒤 같은 공급처의 다음 발주에 다시 실림 | T277-256부터 빠지는 것부터 거부된다(§31). 전에 이미 빠진 주문은 §31.7의 조회로 찾는다. 그 주문을 다른 공급처로 옮기는 것은 여기서 거부한다 |

**경합.** 앞선 쪽이 commit하기 전에 뒤가 잠금을 기다리는 것을 본 뒤 두 순서를 모두 돌렸다. 차례 1대로 잠그면 이 표에서 교착은 나지 않았다.

| 먼저 끝난 쪽 → 뒤 | 뒤의 결과 |
| --- | --- |
| 옮기기 → 보내기 | 차수가 `취소됨`인 것을 보고 아무것도 보내지 않는다 |
| 보내기 → 옮기기 | 다시 읽은 대상이 달라 처음부터 하고, 보내는 중이라 저장하지 않는다. 다시 읽지 않는 서버는 23514다. 주문은 옛 공급처에만 있다 |
| 옮기기 → 발주 파일 받기 | 파일에 남은 주문만 든다 |
| 발주 파일 받기 → 옮기기 | 다시 하면 파일에 든 주문은 두고 저장한다. 다시 읽지 않는 서버는 23514다 |
| 옮기기 → 보류 해제 | 이행의 공급처가 달라 다시 하고, 새 공급처의 다음 발주에 싣는다. 다시 읽지 않고 옛 공급처에 실으면 23514다 |
| 보류 해제 → 옮기기 | 다시 하면 함께 옮긴다 |
| 옮기기 ↔ 대체 공급처 지정 | 어느 순서든 고른 공급처에 남는다 |
| 옮기기 → 옮기기(같은 상품) | 뒤가 다시 하고 마지막 공급처 한 곳에만 있다 |
| 보내기 시작(TRN-PO-01) → 줄 끝내기 | 그보다 먼저 읽은 시각으로 끝내면 23514다. 차수를 잠근 뒤 읽은 시각이면 저장되고 "둠"이 된다 |
| 줄 끝내기 → 보내기 시작 | 둘 다 저장되고, 빠진 주문은 이어서 46으로 옮겨진다 |

**옮긴 적 있는 주문은 옛 공급처까지 먼저 잠근다.** 줄과 이행을 바꾸면 끝난 줄이 든 옛 차수의 판도 오르고, commit 때 외래 키 검사가 그 차수의 공급처를 잠근다(`FOR KEY SHARE`). 확정한 차수도 같다. 다른 저장이 그 옛 공급처를 잠근 채 이쪽이 잡은 공급처를 기다리면 교착(`40P01`)이다. 한 번 옮긴 주문(대체 공급처도)을 다시 옮길 때와 그 주문의 일정을 바꿀 때(§27.6)에 난다. 처음에 끝난 줄의 공급처를 함께 잠그면 둘 다 저장된다. 빠뜨리면 40P01이 나는 것도 시험에 있다. 잠근 뒤에 옛 공급처가 늘어 있으면 처음부터 다시 한다.

**옮긴 주문의 수량을 뒤에 고칠 때는 교착이 없다.** 수량을 고치면 끝난 줄이 든 옛 차수의 판도 오른다(§12.1). 수량만 고칠 때는 위의 외래 키 검사가 돌지 않고, 이미 확정한 차수는 `so_template_binding_guard`도 공급처를 잠그지 않으므로(§23.9) 옛 공급처부터 잠근 저장과 서로 기다리지 않는다. 그래서 `so_mutation_targets`에서 끝난 줄을 빼지 않았다. 그 조건을 되돌리면 40P01이 나는 것을 시험의 변이로 확인했다.

**적용 전에 보는 조회.** 소유자 역할로 실행한다. 새 검사는 바뀐 행만 보므로 옛 행 때문에 적용이 멈추지 않고, 옛 행을 고치지도 않는다.

<!-- sql:supplier-switch-preflight -->
```sql
SELECT l.seller_id, l.batch_id, p.state AS batch_state, l.order_item_id, f.state AS run_state, l.supplier_id AS line_supplier_id, f.supplier_id AS run_supplier_id
FROM po_lines l
JOIN fulfillment_runs f ON f.seller_id = l.seller_id AND f.id = l.fulfillment_id
JOIN purchase_orders p ON p.seller_id = l.seller_id AND p.id = l.batch_id
WHERE l.ended_at IS NULL AND f.supplier_id IS DISTINCT FROM l.supplier_id
ORDER BY 1, 2, 4
```

나온 주문은 이행과 다른 공급처의 차수에 든 것이다. 아직 보내지 않았으면 위 차례로 옮기면 바로잡힌다(SU04). 보내는 중이면 끝난 뒤에 옮긴다. 옮기는 서버가 아직 없으므로 0건이어야 한다. **운영 DB에는 적용하지 않았고 운영 건수도 세지 않았다.**

**적용과 되돌리기.** 파일마다 transaction 하나이고 `lock_timeout` 5초, `statement_timeout` 60초다.

| 파일 | 하는 것 | 잠금 |
| --- | --- | --- |
| `20261225020000` | 열과 `NOT VALID` CHECK 둘, 전이 다섯, 함수와 trigger | `state_events`의 읽기와 쓰기, `purchase_orders`·`po_lines`·`po_assignments`·`fulfillment_runs`의 쓰기. 행을 훑거나 표를 다시 쓰지 않아 짧다 |
| `20261225020100` | CHECK 둘을 확인함 | 없음. 훑는 동안 읽기와 쓰기를 막지 않는다 |

down은 TRN-ORD-35·36·46·47이나 TRN-PO-42 사건이 하나라도 있으면 55000으로 멈추고 아무것도 바꾸지 않는다. 직전 판에는 그 전이와 옮긴 기록을 담을 자리가 없기 때문이다. 없으면 열, CHECK, trigger를 지우고 함수의 본문을 직전 판과 글자까지 같게 되돌린다. **TRN-PO-35·36을 쓰는 서버보다 이 migration이 먼저다.** 서버만 되돌릴 때는 DB를 그대로 둔다.

**시험**(`packages/db/scripts`, 격리 PG17)

| 명령 | 보는 것 |
| --- | --- |
| `verify-supplier-switch.ts`(SW01~SW09) | SQL 대역으로 옮기는 것과 두는 것의 칸마다, 42·35·36, 시각이 없는 새 공급처, 외부와 자체 출고 사이, 일부만 빠진 발주서의 새 파일, 교환 재발송을 보내기까지, 두 수 |
| `verify-supplier-switch-guard.ts`(SG01~SG07) | 규칙마다 거부와 통과, 규칙을 뺀 변이, 사건의 모양과 이름, 판매자 격리, 검사를 당기는 우회 |
| `verify-supplier-switch-path.ts`(SP01~SP08) | 정상 문장만 나눠 저장해 A에 보낸 주문을 B로 옮기는 길. 취소·품절·연결 해제의 예외, 같은 저장에서 먼저 넣은 줄, 보내는 목록에 들지 않은 줄, 차수가 움직이기 전에 사건 없이 빠진 주문, `so_order_left_sent`가 거짓을 주는 세션 |
| `verify-supplier-switch-concurrency.ts` | 위 경합 표, 옛 공급처까지 잠그기와 빠뜨렸을 때의 교착, 종료 시각의 검사를 차수 잠금보다 먼저 돌린 변이 |
| `verify-supplier-switch-upgrade.ts`(SU01~SU06) | 어긋난 옛 자료가 있는 upgrade, 위 조회, 되돌리기와 다시 올리기, 55000, 5년 파기 |
| `measure-supplier-switch.ts` | §27.11의 시간. 옛 사건을 쌓고 재거나 T277-245 앞의 본문으로도 잰다. `db:verify`에 넣지 않는다 |

### 27.7 확인 기한

**저장:** `fulfillment_runs.confirmation_wait_until?`에 기다리기 시작한 때의 **다음 발주 시각만** 넣는다(R287). 줄이 `발주전송됨`인 동안만 값이 있다.

| 기다리기 시작한 때의 날짜(KST) | 넣는 값 |
| --- | --- |
| 공급처의 발주하는 날 | NULL |
| 공급처의 쉬는 날이나 발주 시각이 없는 요일 | 공급처의 다음 발주 시각. 1년 안에 없으면 NULL |
| 공급처가 모두 끔 | NULL |
| 공급처에 정한 적이 없음 | NULL. 단 쉬는 날로 넣은 날짜이고 따로 정한 상품의 다음 발주 시각이 있으면 그 가운데 가장 이른 시각 |

"공급처의"는 그때 그 공급처가 쓰는 값이다(§27.2). 분은 등록한 공급처라도 판매자가 정한다.

**기다리기 시작한 때:** 지금 줄이 든 차수의 `delivered_at`과 그 줄의 TRN-ORD-29·30 `occurred_at` 가운데 늦은 것이다. 무응답이나 확인완료에서 되돌아온 `전달됨`(TRN-PO-37·40)은 새 전달이 아니다.

**판정:** `greatest(confirmation_wait_until, 기다리기 시작한 때 + 지금의 분)`이다. 분은 `suppliers.confirmation_due_minutes`이고 NULL이면 120이다. `confirmation_wait_until`이 NULL이면 분만 남는다. 줄마다 계산하고, 차수의 기한은 기다리는 줄 가운데 가장 이른 것이다.

**이미 무응답이면 기한이 미래로 가지 않는다.** 차수가 `무응답`인 동안 그때 기다리던 줄의 기한은 무응답이 된 시각보다 늦지 않게 낸다. 무응답 뒤에 분을 늘려도 이미 지난 기한이 되살아나 보이지 않게 하려는 것이다. 무응답 뒤에 다시 기다리기 시작한 줄은 새로 센다.

**이 식은 DB 함수 하나에만 둔다**(`so_confirmation_due_at`, T277-157). 무응답 판정(TRN-PO-12)과 화면·API·거래 상대에게 주는 기한이 모두 그 결과를 읽는다. 서버는 같은 식을 다시 만들지 않는다. 서버가 계산하는 것은 다음 발주 시각뿐이다.

**기한 전의 무응답은 DB가 막지 않는다.** TRN-PO-12를 받는 DB 규칙은 기한이 지났는지 보지 않는다. 전달 직후에도, 기다리는 줄이 0건이어도 저장된다. 그래서 서버가 차수를 잠근 뒤 기다리는 줄의 `so_confirmation_due_at`을 읽고, 그 가운데 가장 이른 값이 지났을 때만 TRN-PO-12를 부른다. 값이 하나도 없으면(기다리는 줄 0건) 부르지 않는다. 이르게 저장된 뒤에는 찾기도 어렵다. 위의 "무응답이 된 시각보다 늦지 않게" 때문에 `so_confirmation_due_at`도 그 이른 시각으로 당겨져, 기한이 지나서 무응답이 된 것처럼 보인다. 저장한 뒤의 기한으로는 판정이 맞았는지 확인할 수 없다.

**두 값은 다르게 움직인다.** 보낸 뒤 발주 시각이나 쉬는 날을 바꿔도 넣어 둔 다음 발주 시각은 그대로다. 분만 지금 값을 따른다. 아직 지나지 않은 기한에 새 분이 적용된다(SERVICE_SPEC의 확인 기한 줄).

| 일요일(쉬는 날) 23:30에 보냄, 월요일 00:30에 발주 | 기한 |
| --- | --- |
| 분 120 | 월 01:30 |
| 분 30 | 월 00:30 |
| 분 24시간 | 월 23:30 |
| 기다리는 중에 120 → 30 → 24시간 → 120 | 월 00:30 → 23:30 → 01:30. 저장한 값은 월 00:30 그대로 |

**값을 쓰는 때.** 서버가 전이와 같은 transaction에서 쓴다.

| 때 | 서버가 하는 것 |
| --- | --- |
| TRN-ORD-08·29·30 | 상태를 바꾸는 **같은 UPDATE**에 값을 넣는다. NULL이어도 명시한다. 날짜는 그 전이의 시각 하나로 가른다. 처음이면 `delivered_at`이다. 한 차수는 한 번만 계산해 모든 줄에 같은 값을 넣는다 |
| 다시 보내 전달됨이 됨(무응답 → 전송중 → 전달됨) | 아직 `발주전송됨`인 줄 모두에 새 값을 쓴다. NULL도 쓴다. 옛 값이 남으면 안 된다 |

**DB가 막는 것**(T277-157). 값을 계산하지는 않는다.

| 규칙 | 결과 |
| --- | --- |
| 기다림이 끝나는 전이(`발주전송됨`에서 나감) | DB가 NULL로 비운다. 쉬는 날에 보낸 줄이 발주하는 날에 다시 기다릴 때 옛 값이 남지 않는다 |
| `발주전송됨`이 아닌 줄의 값, 무한대 | 23514(CHECK) |
| 같은 transaction에 위 두 때의 사건이 없는데 바뀜. TRN-PO-37·40은 근거가 아니다 | 23514(commit 때) |
| 기다리기 시작한 때보다 앞이거나 같음 | 23514(commit 때) |
| KST 날짜로 1년을 넘음. 1년 되는 날의 23:59는 통과하고 이튿날 00:00은 거부한다 | 23514(commit 때) |

NULL로 비우는 쪽을 DB에 둔 까닭: 다시 기다릴 때 서버가 비우기를 빠뜨려도 분으로 돌아간다. 기다리지 않는 줄에 뜻 없는 값도 남지 않는다. 치르는 것은 지난 값이 남지 않는 것이다. 읽는 곳은 없다.

**서버의 의무.** 서버가 값을 빠뜨리면 DB는 모른다. 분만으로 판정해 쉬는 날에 "무응답"이 일찍 뜬다. 그래서 네 전이(TRN-ORD-08·29·30, 다시 전달됨)를 **서버 함수 하나로만** 쓰고, 쉬는 날에 보낸 발주의 통합 시험으로 막는다.

`purchase_orders.confirmation_due_at`은 이 판정에 쓰지 않는다.

### 27.8 다음 발주가 발송 기한보다 늦은 주문

**대상 주문.** 상태가 `차수열림`·`전송전확인`·`검토대기`·`전달실패`인 차수의 남은 발주 줄(§23.1)의 원 판매 주문 가운데 `scheduled_at > dispatch_due_at`인 것이다. 교환 재발송은 뺀다(§24.10과 같음). 배정(`po_assignments`)으로 세지 않는다. 줄이 끝나거나 제외돼도 배정은 남을 수 있다. 기한을 모르는 주문은 세지 않는다. **까닭을 가르지 않는다**(R286 ⑤). 쉬는 날이 끼지 않아도 같다.

**대상 차수는 상태로만 가른다.** `delivered_at`은 보지 않는다. 자체 출고도 같은 네 상태다.

- `전달실패`는 전에 전달된 적이 있어 `delivered_at`이 남아 있어도 대상이다. 다시 보낼 것이기 때문이다(§22.7, §24.6).
- 보내는 중(`전송중`·`사람확인대기`·`판매자발송대기`·`방확인대기`)은 대상이 아니다. 처음 보내는 것이든 다시 보내는 것이든 같다. 보내는 중은 할 일이 아니고(§24.6), `전송중`이 되면 이 할 일을 닫는다(§27.9). 그래서 `sent=false`인 보내는 중까지 넣는 §22.7의 "안 보낸 차수"보다 좁다.
- `전달됨`·`무응답`·`확인완료`·`링크잠김`·`링크만료`·`취소됨`도 대상이 아니다.

**발송 기한의 저장 규칙(R340).** 시각까지 온 기한은 초 아래를 버리고 저장한다. 23:59:59.999로 와도 23:59:59로 저장한다. 날짜만 온 기한은 그날 KST 23:59:59.999다. 그래서 23:59:59.999만 날짜만 온 것이다. 형식을 담는 열은 따로 두지 않는다.

`order_items`의 CHECK `order_item_dispatch_due`가 이 규칙을 지킨다(T277-209). 비어 있거나, 초 아래가 0이거나, KST 23:59:59.999가 아니면 INSERT와 UPDATE 모두 23514다. `infinity`와 `-infinity`도 23514다.

```sql
CHECK (dispatch_due_at IS NULL OR (isfinite(dispatch_due_at)
  AND (date_trunc('second', dispatch_due_at AT TIME ZONE 'Asia/Seoul') = dispatch_due_at AT TIME ZONE 'Asia/Seoul'
    OR (dispatch_due_at AT TIME ZONE 'Asia/Seoul')::time = '23:59:59.999')))
```

- KST로 바꾼 뒤 견주므로 세션 시간대가 달라도 결과가 같다. UTC 23:59:59.999는 KST로 다음 날 08:59:59.999라 거부한다.
- 무한대는 초 아래를 버려도 자기 자신이라 `isfinite`가 없으면 통과한다.
- 이 CHECK는 서버가 초 아래를 버리는 것을 대신하지 않는다. 시각까지 온 23:59:59.999를 그대로 넣으면 저장되고 날짜만 온 것으로 읽힌다. 수집 서버가 먼저 버려야 한다.
- 기존 행의 검증은 파일을 나눴다. 첫 파일(`20261224075000`)은 `NOT VALID`로 더해 새로 쓰는 행만 막고, 둘째 파일(`20261224075100`)이 기존 행을 훑는다. 한 번에 더하면 훑는 동안 ACCESS EXCLUSIVE로 읽기까지 막는다. 둘째 파일의 잠금은 SHARE UPDATE EXCLUSIVE라 읽기와 쓰기를 막지 않는다.
- 규칙에 어긋난 옛 행이 있으면 둘째 파일이 23514로 실패한다. 첫 파일은 적용된 채 남고, 그동안 어긋난 행은 다른 칸을 고치는 UPDATE도 거부된다. 적용하기 전에 아래로 찾아 고친다. 지금은 이 열에 쓰는 코드가 없어 0건이어야 한다.

```sql
SELECT id, dispatch_due_at FROM order_items
WHERE NOT (isfinite(dispatch_due_at)
  AND (date_trunc('second', dispatch_due_at AT TIME ZONE 'Asia/Seoul') = dispatch_due_at AT TIME ZONE 'Asia/Seoul'
    OR (dispatch_due_at AT TIME ZONE 'Asia/Seoul')::time = '23:59:59.999'))
```

판매자마다 RLS가 걸리므로 owner(`sellerorder_owner`)로 실행한다.

**"기다리기".** `order_items.dispatch_wait_chosen_at?`에 고른 때를 한 번 남긴다. 그 발주서의 대상 주문 모두에 넣는다. 바꾸거나 지우면 23514다. 새 주문을 만들 때 넣어도 23514다. 누른 사람은 예외의 해결 사건에 남는다. 설정이 바뀌어 더 늦어져도 다시 묻지 않는다.

**할 일이 있는 조건:** 대상 주문 가운데 기다리기를 고르지 않은 주문이 하나라도 있다. **건수 {n}은 대상 주문 전체다.** 이미 기다리기로 한 주문도 넣는다(R286 ④). 건수는 읽을 때 센다. `exception_targets`의 행 수를 쓰지 않는다. 거기에는 발주서에서 빠진 주문도 남는다.

### 27.9 그 할 일의 저장과 합치기

기한을 넘기는 발주서에는 **언제나 `dispatch_after_due` 예외 한 행**을 만든다. "보낼 발주"로 세는 발주서도 같다. 화면에 보이는 할 일은 발주서마다 하나다.

| 열 | 값 |
| --- | --- |
| kind / cause_domain / cause_id | `dispatch_after_due` / `batch` / 차수 |
| category | `발주` |
| urgent_at / due_at | 안 때 / 대상 주문 가운데 **"기다리기"를 고르지 않은 주문**의 가장 이른 발송 기한. 그런 주문이 있을 때만 할 일이 있으므로 비지 않는다 |
| exception_targets | 대상 주문마다 한 행. 5년 파기가 예외를 이 행으로 찾으므로 빠뜨리면 예외가 남는다 |

- **긴급으로 올린 때:** 열림으로 만들고 같은 transaction에서 TRN-EXC-05(열림 → 긴급)를 한다. 그 사건의 `occurred_at`이 안 때다.
- **알림 한 번:** 그 사건에 `notifications`를 만든다. 대상 주문이 모두 전에 같은 종류의 예외에 든 적이 있으면 만들지 않는다. 발주서가 옮겨져 새 예외가 생겨도 두 번 울리지 않는 근거다.
- 발주서마다 열린 것은 하나다(`exception_open_cause`, 둘째는 23505).

**합치기.** 홈 snapshot(§18, §24.6)에 담는 모양은 하나씩이다.

| 발주서 | 담는 한 줄 |
| --- | --- |
| 지금 "보낼 발주"로 셈(예정일이 오늘이거나 지났고, 검토 후 보내기·파일·다시 보낼 것) | 보낼 발주 줄 그대로 `derived_on_read=true`. 열린 예외가 있으면 `urgent=true`이고 `due_at`은 그 예외에서 가져온다. **`exception_ids`에는 넣지 않는다** |
| 저절로 나갈 발주, 자체 출고, 예정일이 내일 이후 | `target_kind='batch'`, `exception_ids`에 그 예외, `urgent=true`, `category='발주·상품'` |

- 열린 채 예정일이 되면 다음에 읽을 때 위 줄로 바뀐다. 예외는 그대로이고 알림도 더 없다.
- **두 줄이 되지 않게:** 두 모양의 `action_key`를 같은 값(보낼 발주의 값)으로 쓴다. 둘 다 넣으면 기존 UNIQUE가 23505로 거부한다.
- 예외 목록과 건수처럼 `exceptions`를 바로 읽는 곳도 같은 규칙으로 합친다. 이것은 DB가 막지 못한다. 서버에 읽는 함수를 하나만 둔다.
- `so_read_snapshot_guard`가 본다. `dispatch_after_due`를 근거로 하는 줄은 그 차수가 대상이고 `발주·상품`이며 긴급이어야 한다. 아니면 23514다.
- 자체 출고의 예외 줄도 저장된다(T277-159).

홈 스냅샷에서 발주서마다 가장 이른 기한과 초과 주문 수를 고정하는 자리는 `read_snapshot_dispatches`의 두 열이다(§24.10).

보낼 발주로 남은 발주서가 언제 긴급으로 돌아가는지와 "기다리기" 버튼을 숨기는 때는 읽을 때 정한다(R298 2번). 저장할 것은 없다.

**세는 종류(R286 ⑤).** "전체 할 일"의 아래 줄은 이렇게 가른다. 새 분류 값은 없다.

| 아래 줄 | 드는 줄 |
| --- | --- |
| 발주 | `target_kind='batch'`이고 `derived_on_read=true`. 보낼 발주 수와 늘 같다 |
| 연결 | `category='연결·실행기'` |
| 상품 | 나머지 모두. 예외가 근거인 발주서(이 할 일, 공급사 무응답)가 여기 든다 |

묶음은 "발송 마감 임박"이다. 보낼 발주로 합쳐진 것은 "보낼 발주" 묶음에 있다.

**닫기와 다시 만들기.** 발주서가 없어 기다리는 주문은 §27.14다. 발주서의 주문, 시각, 상태나 **주문의 발송 기한(`dispatch_due_at`)이 바뀌는** transaction의 끝에서 조건을 다시 본다.

| 일 | 하는 것 |
| --- | --- |
| "기다리기" | 대상 주문에 때를 남기고 TRN-EXC-06 → 02(해결됨) |
| 일정 변경(41), 일부만 옮김 | 옛 발주서의 조건이 거짓이면 닫는다. 새 발주서의 조건이 참이면 새로 만든다. 알림은 위 규칙대로 없다 |
| 뒤 날짜를 미리 보냄 | 지금 시각이 기한 안이면 닫힌다. 빠진 주문이 원래 시각의 발주서로 가면 거기에 새로 만든다 |
| 기한을 넘기는 주문이 새로 옴 | 열려 있으면 그대로 두고 대상 행과 `due_at`만 고친다. 닫혀 있으면 새로 만들고 알림을 한 번 보낸다 |
| 다시 수집한 발송 기한만 바뀜 | 조건이 거짓이 되면 닫고, 참이 되면 새로 만든다. 열려 있으면 `due_at`만 고친다 |
| 배정 없던 주문을 실음(§27.6) | 기한을 넘기는 주문이 새로 온 것과 같다 |
| 새 주문이 빠져 기다리기로 한 주문만 남음 | 닫는다 |
| 보내는 중(전송중)이나 보냄(전달됨, 자체 출고의 확인완료), 취소됨 | 닫는다. 파일을 받기만 하고 전하지 않은 발주서는 닫지 않는다. 보내다 실패해 `전달실패`가 되면 조건을 다시 보고, 참이면 알림 없이 다시 만든다 |

자동으로 닫는 전이는 상태마다 다르다: 열림 04, 긴급 07, 담당중 12, 미룸 11. 12는 system, `reason_code`, `resolved_at = occurred_at`이 필요하다.

**고르지 않은 안: 발주서에 안 때와 알린 때 두 열.** 내일 이후의 발주서에는 어차피 예외가 있어야 하므로 같은 사실이 두 곳에 남는다. 알림은 `state_events`의 사건을 가리켜야 하는데(`notifications.event_id`), 발주서를 긴급으로 올리는 전이가 없어 새 사건을 만들어야 한다. 고른 안의 약점은 읽는 곳이 합치기를 지켜야 한다는 것이다.

### 27.10 보존과 되돌리기

- **보존:** 새 표에 수취인 정보가 없다. 발주 시각과 쉬는 날은 판매자 설정이고 5년 주문 파기의 대상이 아니다. 새 trigger는 INSERT와 UPDATE에만 돌고 DELETE를 막지 않는다.
- **계정 파기:** 지금 `so_purge_account`는 모두 거부한다(55000, GAP-11). 받아 둔 사본도 판매자 자료이므로 함께 지운다. 순서를 정할 때 이렇게 넣는다: `supplier_closed_day_targets` → `supplier_closed_days`, `schedule_occurrences` → `schedule_slots` → `product_schedules` → `suppliers`.
- **T277-184의 down은 새 구조로만 담을 수 있는 자료가 있으면 55000으로 멈춘다:** 내 발주 시각, 공급처 발주 시각(받아 둔 것 포함), 쉬는 날, 요일을 고른 줄, 끄거나 지운 줄, 하루 수집, 일정 변경으로 비운 발주서, 미리 보낸 발주서, 기다리기로 고른 주문, 열린 `dispatch_after_due`와 `dispatch_time_missing`, 공급처를 가리키는 홈 snapshot 줄(만료되어 지워진 뒤 다시 돌린다). 여섯 파일을 차례로 되돌리므로 **첫 down(6/6)이 열두 가지를 모두 먼저 본다.** 하나라도 있으면 아무 파일도 되돌리지 않고 남은 까닭을 모두 말한다.
- **T277-184의 down은 `urgent_again_at`(§24.10)의 값을 묻지 않고 지운다.** 홈 스냅샷의 열이라 다시 만들 수 있어서 위 열두 가지에 넣지 않았다. 다시 올리면 옛 스냅샷은 NULL이고 새로 만드는 스냅샷부터 들어간다.
- **T277-157의 down은** `confirmation_wait_until`에 값이 하나라도 있으면 55000이다. 나머지 조건은 §23.12에 있다.
- **T277-206의 down은** 옮긴 기록이나 TRN-ORD-35·36, TRN-PO-42 사건이 하나라도 있으면 55000이다. 옮긴 기록은 5년 파기 때 그 주문의 사건과 함께 지워진다. FK가 없어 계정 파기의 순서에는 더할 것이 없다(§27.6.1).
- 서버만 되돌리는 것은 DB를 그대로 두고 한다. migration을 서버보다 먼저 적용한다.
- **적용(T277-184).** 여섯 파일을 차례로 돌린다. 파일마다 transaction 하나이고 `lock_timeout` 5초, `statement_timeout` 60초다. 중간에 실패하면 그 파일만 되돌아가고, 까닭을 없앤 뒤 이어서 돌린다.

| 파일 | 하는 것 | 잠금 |
| --- | --- | --- |
| 1/6 `120000` | 일정 표 셋을 바꾸고 `day_rule`을 옮김 | 일정 표 셋의 읽기와 쓰기, 공급처의 쓰기 |
| 2/6 `120100` | 쉬는 날의 표, view, 전파와 guard | 일정 표, 공급처, 판매자의 쓰기 |
| 3/6 `121000` | 차수, 상품주문, 홈 스냅샷의 열과 `NOT VALID` CHECK | 네 표의 읽기와 쓰기. 행을 훑지 않아 짧다 |
| 4/6 `121100` | 기존 행을 훑고 부분 UNIQUE 색인을 만듦 | 훑는 동안 막지 않음. 색인을 만드는 동안 차수의 쓰기 |
| 5/6 `122000` | 옛 UNIQUE를 지우고 41과 차수의 guard를 더함 | 차수와 상태 사건의 읽기와 쓰기. `state_events`의 trigger `handoff_left_empty`를 지우고 다시 만들어 상태 사건도 AccessExclusive다. 짧다 |
| 6/6 `123000` | "기다리기"와 두 할 일의 저장 조건 | 상품주문의 쓰기. 짧다 |

적용 전에 소유자 역할로 아래를 본다. 행이 있으면 1/6이 55000으로 멈춘다.

```sql
SELECT seller_id, schedule_id, id, local_time, day_rule FROM schedule_slots
WHERE day_rule <> 'daily' OR extract(second FROM local_time) <> 0 OR local_time = '24:00'
```

**`day_rule`을 읽거나 쓰는 옛 서버와 `ON CONFLICT (seller_id, supplier_id, scheduled_at)`에 WHERE가 없는 옛 서버는 적용 뒤 실패한다.** 지금 저장소의 서버에는 둘 다 없다.

### 27.11 만드는 순서와 몫

순서는 **T277-159 → T277-157 → T277-176 → T277-184 → T277-226 → T277-206 → T277-245 → T277-171**이다. T277-206은 TRN-PO-35·36을 쓰는 서버보다 먼저 병합한다.

| 작업 | 이 절에서 맡는 것 |
| --- | --- |
| T277-157 | `confirmation_wait_until` 열, CHECK, 비우는 trigger, commit 때의 guard, `so_confirmation_due_at`, `so_release_ended_assignment`. §27.7의 표를 시험으로 옮긴다 |
| T277-184(구현됨) | §27.2의 표와 이관, 주인과 정한 사람의 guard, 쓰는 값의 view 둘, `schedule_occurrences.kind`, 부분 UNIQUE와 §27.5의 guard, TRN-PO-41과 자체 출고 허용, `dispatch_wait_chosen_at`, 발주 달력 잠금, 내 사업장의 변경 번호를 올리는 trigger, §27.9의 snapshot 규칙, §27.14의 예외 원인과 홈 줄 대상 `supplier`, §24.10의 `urgent_again_at`, §27.10의 down, §22.6·§20.5의 SQL. **`fulfillment_runs`를 고치지 않았고 계산 함수를 두지 않았다** |
| T277-206(구현됨) | §27.6.1의 저장 규칙: 전이 다섯, 옮긴 기록, 빼기와 닫기의 검사, SQL 대역으로 옮기기와 경합 |
| T277-245(구현됨) | 상태를 바꿀 때의 사건 검사(`so_state_event_required`)가 색인을 타게 한다. 규칙은 그대로다. T277-203의 서버를 내보내기 전에 병합한다 |
| T277-203(서버) | §27.6.1의 차례대로 옮기는 서버 함수. 공급처 변경, 연결 변경, 연결 해제가 함께 쓴다. 저장 전에 보이는 수, 두 세션 시험, 구성 SKU(§16.2)와 할 일 닫기 |
| T277-183 | 다음 발주 시각, 그날 발주가 있는지, 확인 기한에 넣을 다음 발주 시각을 내는 순수 함수. 주문이 온 때, 지금, 쓸 수 없는 시각을 입력으로 받는다. 계산 사례를 같은 값으로 옮긴다 |
| T277-196(서버) | §27.6의 저장, 미리보기, 옮기기, 다시 싣기와 실을 수 있는 주문의 조건, 하루 한 번 다시 계산, 내 발주 시각의 "1년 안에 하루" 확인, 사업자명, `ON CONFLICT`의 WHERE |
| T277-197(서버) | §27.4의 09:00 수집과 발주 발생 |
| T277-198(서버) | §27.7의 값 쓰기 |
| T277-199(서버) | 두 할 일(§27.8·27.9의 `dispatch_after_due`, §27.14의 `dispatch_time_missing`)을 만들고 닫기, 알림, 홈 줄 |
| T277-155 | 거래처 상품 예외 셋을 열고 닫는 저장(§19.28). **완료 기준에 더할 것:** 실제 연결 표로 품절, 재확인 필요, 연결 끊김 주문이 쉬는 날을 저장해도 실리지 않고, 풀리면 한 번만 실리고, 거래 연결이 끊겨 끝난 상품의 주문은 실리는지. 서버 쪽은 T277-196이 같은 사례를 다시 돌린다 |
| T277-179 | 조회·미리보기·저장 API, 사업자명을 넣지 않고 닫은 뒤의 저장 요청 모양, 이 할 일의 응답과 `taskKind`, `Product.nextDispatchAt`의 뜻 |
| T277-195(T277-144 뒤) | 연결된 공급처의 값을 받아 쓰기. 조건과 완료 기준은 §27.13 |

**시험과 잰 시간(T277-184).** 격리 PG17 전용이다.

| 스크립트 | 보는 것 |
| --- | --- |
| `verify-dispatch-calendar.ts` | 일정, 쉬는 날, view, 변경 번호, 준비 상태, 사업자명 질의. 다음 발주 시각은 시험용 SQL 대역(`dispatch-calendar-ref.sql`)으로 계산한다 |
| `verify-dispatch-slot.ts` | 예정 시각, 부분 UNIQUE, 41, 옮기고 싣기, 두 할 일의 저장 |
| `verify-dispatch-calendar-concurrency.ts` | 설정 저장과 보내기·수집·보류 해제·새 공급처의 두 세션. 앞뒤를 바꿔 둘 다 본다 |
| `verify-dispatch-calendar-upgrade.ts` | 직전 판의 재현, upgrade 전후의 준비 상태, down의 거부, 5년 파기 |
| `measure-dispatch-calendar.ts` | 아래 시간. 공급처마다 주문 수, 횟수, 방법, 미리 옮긴 횟수를 받는다. `db:verify`에 넣지 않는다 |

공급처 50곳, 열린 발주서 50장에서 모든 공급처의 쉬는 날 하나를 저장하고 주문을 모두 옮긴 시간이다(T277-226, PG17.12, 2026-12-25, `fsync=on`, `synchronous_commit=on`, `shared_buffers=128MB`). 같은 자료의 사본 DB에서 방법을 번갈아 쟀다. "전"은 판을 줄마다 올리던 T277-226 앞의 trigger, "뒤"는 지금(§12.1), "끔"은 판을 올리는 trigger를 시험에서만 끈 한계다. 값은 초의 중앙값(최소~최대)이다. **보내기가 기다린 시간은 저장과 같다**(차이 0.02초 안).

| 주문 | 전 | 뒤 | 끔 | 뒤의 commit | 번 | 1분 부하 |
| --- | --- | --- | --- | --- | --- | --- |
| 300건 | 1.38(1.34~1.65) | 0.93(0.90~1.02) | 0.45(0.45~0.54) | 0.09 | 5 | 7~8 |
| **1,500건** | 6.54(6.47~6.96) | **4.11(4.03~4.97)** | 1.94(1.92~2.01) | 0.25 | 5 | 7~11 |
| 1,500건, 주문마다 세 번 옮긴 이력 | 10.72(10.70~10.77) | 4.71(4.67~4.77) | 1.99(1.99~2.01) | 0.46 | 3 | 5~6 |
| 5,000건 | 23.13(21.64~23.51) | 13.93(13.46~20.66) | 6.83(6.19~7.13) | 0.73 | 3 | 7~22 |

**1,500건은 5초 안이고 5,000건은 넘는다.** 시간은 주문 수에 비례한다. 지금 남은 시간에서 큰 것은 주문마다 한 문장인 배정 풀기(`so_release_ended_assignment` 1,500번, 판 올리기 0.9초)와 다음 발주 시각을 계산하는 시험용 SQL 대역(1.3초, 서버는 이 대역을 쓰지 않는다)이다.

- **표마다 한 문장으로 옮길 때만 빨라진다.** 줄과 배정을 주문마다 한 문장씩 넣으면 1,500건이 전 8.57초, 뒤 8.53초로 같다(3번, 부하 5~6). **T277-196은 끝내기, 줄 넣기, 배정 넣기를 표마다 한 문장으로 한다.**
- **옮기는 저장은 한 transaction과 요청 하나로 둔다(R370).** 뒤에서 도는 일로 나누지 않으며 T277-196이 다시 정하지 않는다.
- **합격 기준은 1,500건(가장 많은 날의 닷새치)이고 5,000건은 기준이 아니다.** 5,000건을 옮기는 저장은 14초쯤이고 그동안 그 공급처의 보내기도 14초쯤 기다린다. 업무 저장의 한도(아래)를 넘는 값이다. `COMMIT`의 미룬 검사까지 포함해 한도에 걸리면 transaction이 통째로 되돌아가, 바꾼 설정도 옮긴 주문도 남지 않는다. 드문 예외는 아래에 적었다. 설정과 옮기기가 같은 transaction이라(§27.6) 일부만 옮겨지는 일은 없다.
- **업무 저장의 한도는 요청 전체에 10초다**(T277-360). 본문 읽기, 인증, DB 연결 대기, 질의, `COMMIT`이 이 시간을 함께 쓴다. DB에는 남은 시간에서 1초를 뺀 값(최대 9초)을 `transaction_timeout`으로 건다. 작업자와 배치의 transaction은 전체 30초, DB 최대 29초이고 실측 전의 잠정값이다. 문장 10초와 유휴 5초의 한도도 함께 걸린다. 값의 원본은 `wiki/write-deadline.md`다.
  - 잠금을 기다리는 시간도 여기에 든다. 웹 요청으로 하는 보내기는 앞서 쓴 시간까지 더해 늦어도 9초쯤에, 작업자가 하는 보내기는 잠금을 기다리는 문장 하나가 10초를 넘으면 실패하고 되돌아간다.
  - **한도를 넘으면 되돌아가지만 예외가 하나 있다.** PostgreSQL이 `COMMIT`을 확정하는 단계(기록 쓰기, 동기 복제 대기)에 들어간 뒤에는 `transaction_timeout`이 듣지 않는다. 그래서 드물게 503을 받은 뒤에 저장이 보일 수 있다. 같은 키로 다시 보내면 저장된 결과만 재생된다.
- **`COMMIT`은 `statement_timeout`에 걸리지 않는다**(T277-174, PG17.12). 미뤄 둔 검사가 한도보다 오래 돌아도 끊기지 않고 끝까지 돌아 저장된다. 그동안 그 연결과 잠금을 잡고 있다. 행마다 0.5초인 미룬 검사 넷(2초)에 한도 1초를 걸어 잰 결과는 아래와 같다.

  | 건 것 | 결과 |
  | --- | --- |
  | `statement_timeout` 1초, `COMMIT` | 2.0초 걸려 **저장됨** |
  | `transaction_timeout` 1초, `COMMIT` | 1.0초에 연결이 끊기고 되돌아감. 오류가 아니라 연결 종료(FATAL)다 |
  | `statement_timeout` 1초, `COMMIT` 앞에 `SET CONSTRAINTS ALL IMMEDIATE` | 1.0초에 그 문장이 취소되고 되돌아감. 연결은 남는다 |

  그래서 저장에는 `statement_timeout`과 함께 `transaction_timeout`을 건다(T277-360, 위). `COMMIT`에서 도는 미룬 검사도 이 한도에 걸린다.
- 여러 배정을 한 문장으로 푸는 DB 함수를 두면 더 줄일 수 있다. 새 함수라 이 판에서는 만들지 않았다.

**상품의 공급처를 바꿔 옮기는 시간(T277-206·245).** 상품 하나의 주문이 모두 발주서 한 장에 있고, 공급처를 바꿔 46을 남기며 모두 옮긴다(§27.6.1의 차례, 표마다 한 문장). PG17.12, 2026-12-25, `fsync=on`, `shared_buffers=128MB`. "전"은 `so_state_event_required`가 색인을 타지 못하던 T277-245 앞의 본문이고, "검사 끔"은 지금에서 T277-206이 더한 검사의 trigger 넷을 시험에서만 뗀 것이다. 같은 자료의 사본 DB에서 방법을 번갈아 쟀다. 값은 초의 중앙값(최소~최대)이다.

| 주문 | 전 | 전의 commit | 지금 | 지금의 commit | 검사 끔 | 번 | 1분 부하 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 300건 | 1.76(1.75~1.83) | 0.73 | 1.38(1.36~1.39) | 0.34 | 1.23(1.22~1.31) | 3 | 4 |
| **1,500건** | 16.81(16.77~16.84) | 11.47(11.47~11.49) | **7.70(7.68~7.74)** | **2.37(2.35~2.40)** | 6.40(6.36~6.42) | 3 | 4 |
| **1,500건, 같은 판매자의 옛 사건 10만 건** | 46.76 | 40.20 | **8.54(8.39~8.63)** | **2.29(2.28~2.32)** | 재지 않음 | 지금 5, 전 1 | 3~4 |
| 5,000건 | 139.63 | 117.93 | 37.11 | 15.25 | 재지 않음 | 1 | 3~4 |

- **1,500건의 `COMMIT`은 3초 안이다.** 미뤄 둔 검사는 `COMMIT`에서 모두 돈다. 저장 전체는 DB 시간만 7.7~8.6초라 업무 저장의 기본 한도(전체 10초, DB 최대 9초, 위)에 가깝다. **그래서 이 저장은 요청 하나로 두되(R370) 기본 한도를 물려받지 않는다.** 이 저장만의 한도는 T277-203이 실제 서버로 재고 정한다.
- **5,000건은 여전히 `COMMIT`이 10초를 넘는다.** 저장되는 동안 그만큼 잠금을 잡는다. 이 저장의 한도가 아직 정해지지 않아(T277-203) 5,000건이 저장될지 되돌아갈지는 여기서 정해 말하지 않는다. 합격 기준은 1,500건이고 5,000건은 기준이 아니다.
- 옛 사건 10만 건은 끝난 다른 주문 2만 건에 5건씩, 모두 옮기는 주문과 같은 이행 domain에 두었다. 정상 문장으로 끝낸 주문 하나를 검사를 끄고 표마다 한 문장으로 베꼈고, `VACUUM ANALYZE` 뒤에 쟀다.
- T277-206이 더한 검사의 몫은 1,500건에서 1.3초다. 300건의 실행 계획에서 통째로 훑은 표는 비었거나 작은 표뿐이다.

**상태를 바꿀 때의 사건 검사(T277-245).** `so_state_event_required`는 상태나 `version`이 바뀐 행마다 "같은 transaction에서 남긴, 이 행의 이 판의 사건"을 찾는다. 표 11개의 trigger 12개가 쓴다. 전에는 대상 행을 `to_jsonb(e)->>'대상 열'`로만 견줘 색인을 네 열로 타지 못하고 그 판매자의 사건을 훑었다. 이제 색인 `state_event_version_once`의 `COALESCE(대상 열 12개)`가 그 행의 ID와 같다는 조건을 **더해** 한 줄로 좁힌다.

- **규칙은 같다.** 사건에는 대상 열이 꼭 하나만 채워지므로(`state_events_check`) 정한 열의 값이 그 ID면 더한 조건도 언제나 참이다. 반대로 더한 조건은 어느 열에 적힌 ID인지 가리지 않으므로, 정한 열인지 보는 `to_jsonb` 조건은 빼지 않는다. 판이 NULL인 사건은 부분 색인에 없지만 전에도 받지 않았다.
- **색인의 식과 함수의 식은 열과 순서까지 같아야 한다.** 열은 같고 순서만 어긋나면 결과는 같고 느려지기만 한다. **새 대상 열을 함수 식에서 빠뜨리면 그 열을 쓰는 domain은 맞는 저장까지 모두 23514로 거부되고**, 기존 domain은 결과가 같지만 느려진다. 대상 열을 늘릴 때 함께 고칠 것은 §19.27.3, 되돌리는 차례는 §19.27.10이다.
- **표가 거의 비었을 때 굳은 계획은 다음 `ANALYZE`까지 그 연결에 남는다.** 사건이 한 줄일 때 통계를 낸 표에서는 통째로 읽는 계획이 싸고, 같은 연결은 2만 줄이 늘어도 그 계획을 쓰다가 `ANALYZE` 뒤에 색인으로 바꾼다. 결과는 같고 시간만 전과 같다. 운영에서는 autovacuum(50줄과 10%가 바뀌면)이 통계를 낸다. 사건을 한꺼번에 많이 옮겨 넣었으면 `ANALYZE state_events`를 한다.
- **적용과 되돌리기.** 파일은 `20261225030000_state_event_index.sql` 하나이고 함수 본문만 바꾼다. 업무 표를 잠그지 않아 상태를 바꾸는 중인 transaction을 기다리지 않는다. 적용할 때 이미 열려 있던 연결은 다음 transaction부터 새 본문으로 돈다. 적용과 겹친 transaction의 `COMMIT`은 전의 본문으로 돌 수 있으나 규칙이 같아 섞여도 된다. 되돌리기는 언제나 되고 본문이 직전 판과 글자까지 같다.
- 시험은 `verify-state-event-index.ts`(전이마다 전과 뒤의 결과, 목록, 실행 계획, 변이)와 `verify-state-event-index-upgrade.ts`(올리기, 되돌리기, 겹친 적용)다.

한 판매자의 옛 사건이 쌓인 때 주문 하나를 `신규`에서 `발주대기`로 바꾸는 시간이다(`measure-state-event.ts`, 같은 날 같은 PG, 1분 부하 4~6, 값은 ms의 중앙값(최소~최대)). 자료는 위와 같이 만들었다. 방법마다 새 연결 3개를 번갈아 열고, 연결마다 첫 저장 하나와 이어지는 저장 10개를 쟀다. 문장은 이행과 사건을 쓰는 문장까지, `COMMIT`은 그 한 문장이다.

| 옛 사건 | 방법 | 첫 저장의 문장 | 첫 저장의 COMMIT | 이어지는 문장 | **이어지는 COMMIT** |
| --- | --- | --- | --- | --- | --- |
| 10만 건 | 전 | 12.0(11.6~12.3) | 29.8(29.8~33.1) | 2.1(1.2~3.8) | 22.0(18.8~26.2) |
| 10만 건 | 뒤 | 12.8(12.0~12.9) | 5.5(5.3~5.7) | 1.9(1.1~3.1) | **1.7(0.5~3.7)** |
| 50만 건 | 전 | 12.8(12.1~14.5) | 118.0(114.9~119.1) | 2.4(1.5~3.7) | 71.6(50.2~139.6) |
| 50만 건 | 뒤 | 13.1(12.3~16.3) | 5.8(5.3~7.9) | 1.9(1.1~5.5) | **1.7(0.5~4.2)** |

전의 계획은 `state_events`를 통째로 읽고 10만 건과 50만 건을 버렸다(`Seq Scan`, 26ms와 113ms). 뒤는 두 자료 모두 `Index Scan using state_event_version_once`로 네 쪽만 읽는다(0.02ms). 옛 사건의 수에 따라 늘지 않는다.

**서버 시험에 반드시 넣을 것**(§27.6): 모두 끔 → 다시 켬, 첫 시각을 켬, 쉬는 날을 지워 "1년 안에 없음"이 풀림, 내 발주 시각 등록과 종류 변경으로 쓰는 값이 바뀜, 상품 하나만 끔 → 다시 켬, 보류 해제와의 경합, 저장 도중 지난 발주 시각, 품절·재확인·연결 끊김인 채로 저장, 두 화면에서 같은 쉬는 날을 고침, 한 공급처의 화면에서 지운 쉬는 날이 다른 공급처의 주문도 옮김, 출고 중지를 묻는 중인 자체 출고 주문이 있는 채로 저장, 날이 지나 "1년 안에 없음"이 풀림.

**수용 사례 나누기.** 받아 둔 값은 소유자 역할로 만들어 시험한다.

| 사례 | T277-184(이 계약의 저장) | T277-195 |
| --- | --- | --- |
| SCN-PO-38 | 받아 둔 값을 판매자가 고치지 못함, 쉬는 날의 이름이 저장되지 않음 | 공급처가 쉬는 날을 등록하면 옮김, 알림 1건, 공급처에 주문 수를 보이지 않음, 옮기지 못한 발주서를 저절로 보내지 않음 |
| SCN-PO-39 | 등록 전에는 판매자의 값으로 나감, 판매자가 정한 시각도 없으면 준비 안 됨 | 처음 등록하면 옮김, 판매자의 옛값과 섞지 않음 |
| SCN-PO-40 | 판매자가 자기 것을 끈 때, "직접 정하는 모든 공급처"가 등록한 곳과 자체 출고에 걸리지 않음, 하나뿐인 켜진 시각을 끌 수 없음, 설 연휴를 한 화면에서 지우면 직접 정하는 공급처 모두에서 지워짐 | 공급처가 오늘 14:00에 오늘 16:00을 끈 때, 이미 보낸 것은 그대로, 당긴 시각이 늦게 반영된 때 |
| SCN-PO-41 | 내 쉬는 날이 자체 출고 둘에 함께 걸림 | 연결된 거래처의 발주도 함께 건너뜀 |
| SCN-EXC-09 | 공급처가 원인인 예외와 홈 줄을 저장할 수 있음, 열린 것은 하나. 만들고 닫고 알리는 것은 T277-199 | 없음 |
| SCN-LINK-09 | 없음 | 끊은 뒤 쓰던 값이 남고 판매자가 고침, 그 뒤 공급처의 변경을 따라가지 않음 |

### 27.12 카드의 항목이 있는 곳

| 항목 | 절 | 항목 | 절 | 항목 | 절 |
| --- | --- | --- | --- | --- | --- |
| ① 표와 제약 | 27.2 | ⑧ 한 transaction과 경합 | 27.6 | ⑮ 09:00 수집 | 27.4 |
| ② 같게/따로, 이관 | 27.2·27.3 | ⑨ 할 일과 "기다리기" | 27.8·27.9 | ⑯ 확인 기한의 값 | 27.7 |
| ③ 정한 적 없음/모두 끔 | 27.2 | ⑩ 계산하는 곳 | 27.1·27.3 | ⑰ 서버 계산, DB guard | 27.1·27.7 |
| ④ 발주 발생, 수집 | 27.4 | ⑪ CI | PR | ⑱ 늦은 쪽 | 27.7 |
| ⑤ UNIQUE | 27.5 | ⑫ 미리 보내기 | 27.5 | ⑲ 까닭, 합치기, 남기는 곳 | 27.8·27.9 |
| ⑥ 자체 출고의 41 | 27.6·27.11 | ⑬ 준비 상태 | 27.3 | ⑳ 건수와 닫기 | 27.8·27.9 |
| ⑦ 고정하는 곳 | 27.7 | ⑭ 사업자명 | 27.3 | ㉑ "상품"으로 셈 | 27.9 |
| 주인과 정한 사람 | 27.2 | 쓰는 값의 view | 27.2 | 배정 없는 주문 싣기 | 27.6 |
| 발주 시각이 없는 할 일 | 27.14 | 여러 공급처의 쉬는 날 | 27.6 | 거래처 상품으로 멈춘 주문 | 27.6 |

### 27.13 연결된 공급처의 값을 받아 쓰기(T277-195)의 조건

방향과 조건만 정한다. 표와 migration은 T277-195가 T277-144 뒤에 만든다. **§27.2의 표를 다시 만들지 않아도 된다.** NULL을 허용하는 열과 함수만 더하면 된다. 격리 DB에서 열 둘을 더하고 guard 함수 하나만 바꿔 확인했다.

**보내고 받기.** §19.26.3의 outbox와 같은 방식이다.

- 공급처의 저장은 자기 표와 outbox만 쓴다. 거래 연결과 판매자의 자료를 잠그지 않는다.
- 공급처의 사업장마다 **변경 번호가 하나** 있다. 시각과 쉬는 날 어느 쪽을 바꿔도 오른다. 내 사업장 일정 행의 `revision`이고 DB trigger가 올린다(§27.2). 사본은 받은 번호를 같은 열에 적는다. 새 열은 필요 없다.
- 받을 때는 outbox에 든 값이 아니라 그 시점의 공급처 값을 다시 읽는다. 번호, 시각, 쉬는 날을 SQL 한 문장으로 읽는다. 나눠 읽으면 새 번호에 옛 값이 붙을 수 있다. 거래처마다 따로 옮긴다(§27.6). 쉬는 날의 이름은 받지 않는다.
- 처음 등록하거나 이미 등록한 공급처와 연결되면: 판매자의 줄을 `retired_at`으로 끝내고, 그 공급처를 고른 쉬는 날의 대상 행을 끝내고, 같은 일정 행의 `set_by`를 `counterparty`로 바꾸고, 새 줄과 쉬는 날을 넣는다. 일정 행이 없으면 만든다. 옛 줄은 남으므로 발주 발생이 가리키는 줄이 깨지지 않는다.
- 연결을 끊거나 탈퇴로 끊기면 일정과 받아 둔 쉬는 날의 `set_by`를 `seller`로 바꾼다. 그것으로 끝이다. 옛 줄과 옛 대상은 되살아나지 않는다. "직접 정하는 모든 공급처"의 쉬는 날이 다시 걸리므로 §27.6을 돈다.
- 받는 transaction은 **거래 연결 행 → 판매자의 발주 달력(공유) → 판매자 root(공급처는 배타)** 순서로 잠근 뒤 값을 바꾼다. `source`가 바뀌는 일이라 여러 공급처에 걸리는 저장과 줄을 서야 한다.

**늦은 사본으로 저절로 보내지 않는다.** 견주는 곳은 저절로 나가는 TRN-PO-01 한 곳이다. 손으로 누른 보내기와 파일 받기는 견주지 않는다.

- 연결된 공급처면 `set_by`와 상관없이 견준다. 처음 등록한 것을 아직 받지 못했을 수도 있기 때문이다.
- **판매자 쪽 번호는 `set_by='counterparty'`일 때만 그 일정의 `revision`이다.** `seller`이거나 일정 행이 없으면 NULL로 본다. 판매자가 직접 정한 일정의 번호는 공급처의 번호와 상관없는 수라 우연히 같을 수 있다.
- **공급처 쪽 번호는** 견주는 함수가 번호만 돌려준다. 공급처의 다른 자료는 주지 않는다. 등록하지 않았으면 NULL이다.
- **두 번호를 `IS DISTINCT FROM`으로 견준다.** `<>`를 쓰면 NULL이 섞일 때 답이 NULL이 되어 놓친다.

| 공급처 | 판매자의 `set_by` | 판매자 쪽 / 공급처 쪽 번호 | 결과 |
| --- | --- | --- | --- |
| 등록하지 않음(SCN-PO-39) | `seller`이거나 행이 없음 | NULL / NULL | 같다. 판매자의 시각으로 나간다 |
| 처음 등록했고 아직 받지 않음 | `seller`이거나 행이 없음 | NULL / 번호 | 다르다. 먼저 받는다 |
| 등록했고 받아 둠 | `counterparty` | 받은 번호 / 번호 | 같으면 나가고 다르면 먼저 받는다 |
| 끊었다가 다시 연결함 | `seller` | NULL / 번호 | 다르다. 먼저 받는다 |

- 번호가 다르면 그 transaction은 아무것도 바꾸지 않고 끝난다. 사본을 맞춘 뒤 다시 계산한다.
- **보내는 중에 번호가 바뀌면 TRN-PO-01이 번호를 읽은 때가 순서를 가른다.** 읽기 전에 commit된 변경은 따르고, 그 뒤의 변경은 이미 보내는 중인 것으로 본다(BR-025). 공급처의 저장을 기다리게 하는 잠금은 두지 않는다. 두면 거래처 하나의 보내기가 공급처의 저장을 막고, 막아도 보내기 직후의 변경은 똑같이 늦다.

**바꾼 때가 발주 시각보다 앞이면 41을 받는다.** 공급처가 14:00에 오늘 16:00을 껐는데 반영이 늦어 16:00이 지난 뒤 맞추면, 지금 guard는 41을 23514로 거부한다. T277-195는 반영한 때가 아니라 공급처가 **바꾼 때**로 판단하게 `so_dispatch_slot_guard` 함수만 바꾼다. 근거인 바꾼 때와 변경 번호는 차수나 일정의 새 열에 남긴다. 밀린 변경이 여럿이면 아직 반영하지 않은 **첫 변경의 때**로 판단한다. §27.6의 대상도 그때는 지난 차수를 넣는다.

**지난 차수는 지킬 수 있으면 그대로 보낸다.** 견주기는 발주 시각이 되어야 돌므로, 걸린 차수는 언제나 지난 차수다. §27.6의 3번처럼 지금 뒤의 첫 시각을 계산하면 바뀌지 않은 오늘 발주서까지 다음 날로 밀린다. 그래서 지난 차수의 주문은 먼저 이렇게 가른다.

| 새 값에서 그 차수의 예정 시각이 | 하는 것 |
| --- | --- |
| 여전히 발주하는 시각(쉬는 날이 아니고, 그 공급처나 그 상품이 그날 발주하는 시각) | 옮기지 않는다. 남은 주문이 있으면 그 차수를 그대로 보낸다 |
| 이제 발주하지 않는 시각 | **실제 지금** 뒤의 첫 시각으로 옮긴다. 없으면 배정을 푼다 |

매일 16:00인 공급처가 15:58에 12월 31일만 쉬는 날로 더했으면, 오늘 16:00 발주서는 16:00:05에 맞춘 뒤 그대로 나간다.

**바꾼 때와 지금 사이에 새 시각이 있었던 경우**(14:50에 16:00을 15:00으로 당겼는데 16:01에 반영)는 위 표의 둘째 줄이 아니라 BR-025 "당긴 시각이 늦게 반영된 때"(R314, SCN-PO-40)를 따른다. 같은 날이면 새 시각의 발주서로 보고 바로 보내고, 새 시각 뒤에 온 주문은 다음 발주로 간다. 날이 바뀌었으면 다음 발주로 옮긴다. 어떻게 저장하고 보내는지는 **T277-195에서 정한다.**

**판매자의 달력을 잠그는 함수.** 공급처 문맥에서 `so_lock_dispatch_calendar`를 부르면 판매자가 아니라 공급처 자신의 달력을 잠근다. T277-195는 **거래 연결 ID를 받는 함수**를 따로 만든다. 연결 행을 잠그고, 부른 쪽이 그 연결의 한쪽이고 연결이 살아 있는지 확인한 뒤, 그 행에서 읽은 판매자의 달력을 공유로 잠근다. 판매자 ID는 인자로 받지 않는다. 받으면 남의 달력을 잠글 수 있다.

**T277-195의 완료 기준에 더할 것:** 위 번호 표의 네 줄, 15:58 사례와 발주하지 않게 된 시각의 사례, 당긴 시각이 늦게 반영된 때의 같은 날과 다음 날, 공급처 문맥의 저장이 판매자의 여러 공급처 저장을 기다리는지, 끝난 연결과 남의 연결의 거부를 실제 연결 표로 시험한다.

**TRN-PO-41의 행위자**

| 41을 일으킨 일 | 판매자 쪽 사건의 행위자 | 맡는 작업 |
| --- | --- | --- |
| 판매자가 내 사업장, 직접 정하는 공급처, 상품의 일정을 바꿈. 종류만 바꾸면 만든 발주서를 옮기지 않으므로 41도 없다(§27.6) | `owner` | T277-184 |
| 판매자가 연결을 끊음 | `owner` | T277-195 |
| 연결된 공급처가 등록하거나 바꿈 | `trade_counterparty` | T277-195 |
| 이미 등록한 공급처가 초대를 수락함, 공급처가 연결을 끊음 | `trade_counterparty` | T277-195 |
| 탈퇴로 연결이 끊김 | `system` | T277-195 |

- 거래 상대의 사건은 `actor_id`에 저장한 공급처 대표, `actor_seller_id`와 `actor_trade_link_id`를 채운다. 사유는 `schedule_changed`다. 뒤에서 도는 작업이나 보내기 직전의 맞추기가 옮겨도 행위자는 바꾼 공급처다. 밀린 변경이 여럿이면 마지막 변경을 저장한 사람이다. `occurred_at`은 발주서가 실제로 옮겨진 때다.
- §19.29.4의 목록에 TRN-PO-41을 더한다(24개 → 25개). §19.14의 개수도 그때 고친다. 함께 열고 닫는 예외의 사건은 `system`이다. 판매자에게 상대 대표의 사용자 ID를 보이지 않는다(§19.14).

**알림과 보이는 것.** 거래처별로 옮기고 판매자에게 앱 안 알림 1건을 보낸다. 같은 공급처의 읽지 않은 알림은 하나로 합친다. 공급처에는 연결된 거래처의 수만 보이고 주문 수와 발송 기한은 보이지 않는다. 등록한 공급처의 상품도 판매자가 따로 정할 수 있고, 공급처의 그날 마지막 시각을 넘지 못한다.

### 27.14 발주 시각이 없어 기다리는 주문

**대상 주문.** 실을 수 있는 주문의 조건(§27.6)에 맞는데 다음 발주 시각이 없는 주문이다. 켜진 시각 없음, 정한 적 없음, 1년 안에 없음이 모두 든다. 다시 싣기에서 시각을 찾지 못해 남은 주문이 곧 이것이다. 까닭을 가르지 않는다. **주문마다 판단한다.** 공급처에 켜진 시각이 있어도 상품만 모두 꺼 두었으면 그 상품의 주문이 든다. 공급처는 이행의 공급처다.

품절이나 빈 칸으로 멈춘 주문은 세지 않는다. 발주 시각을 정해도 나가지 않고 자기 할 일이 이미 있다. 그 까닭이 풀렸는데 시각이 여전히 없으면 그때 센다.

`dispatch_after_due`와 겹치지 않는다. 그쪽은 발주서에 든 주문이고 이쪽은 배정이 없는 주문이다.

**저장.** 공급처마다 `exceptions` 한 행이다.

| 열 | 값 |
| --- | --- |
| kind / cause_domain / cause_id | `dispatch_time_missing` / `supplier` / 공급처 |
| category | `발주` |
| due_at | 대상 주문의 가장 이른 발송 기한. 아는 것이 없으면 NULL |
| urgent_at | `due_at`의 긴급 기준 시각(R315 답). 기한이 KST 18:00이거나 그 뒤, 또는 날짜만 있으면 그날 15:00, 12:00부터 18:00 전이면 그날 09:00, 12:00 전이면 전날 15:00이다. `due_at`이 NULL이면 NULL이고 긴급으로 올리지 않는다 |
| exception_targets | 대상 주문마다 한 행. 건수는 읽을 때 대상 주문에서 센다. 이 행의 수를 쓰지 않는다 |

- 열린 것은 공급처마다 하나다(`exception_open_cause`, 둘째는 23505). 두 수집이 함께 새 주문을 넣어도 깨지지 않게 **공급처를 먼저 잠근다**.
- `열림`으로 만든다. 그때 이미 `urgent_at`이 지났으면 같은 transaction에서 TRN-EXC-05로 올린다. 그 밖에는 기존 긴급 올리기가 한다.
- 대상이나 발송 기한이 바뀌면 `due_at`과 `urgent_at`을 다시 쓴다. 새 `urgent_at`이 지났으면 바로 올린다.
- **긴급은 되돌리지 않는다.** 긴급에서 열림으로 바로 가는 전이가 없다. 가장 급한 주문이 빠져 기한이 뒤로 가도 닫힐 때까지 긴급이고 두 값만 바뀐다.
- **미룬 할 일의 `urgent_at`이 당겨지면** `snoozed_until`도 같은 UPDATE에서 새 `urgent_at` 1분 전으로 당긴다. 따로 하면 `snoozed_until < urgent_at` CHECK에 걸려 23514다. 새 `urgent_at`이 이미 지났으면 `snoozed_until`을 비우고 TRN-EXC-10으로 올린다. 미룸이 아닌 줄에 남은 `snoozed_until`도 비운다.

**알림 한 번.** 긴급으로 올린 사건(TRN-EXC-05·10)에 `notifications`를 만든다. 대상 주문이 **모두 이미 알린 주문**이면 만들지 않는다. 이미 알린 주문은 같은 종류의 예외에 대상으로 든 뒤에 그 예외의 알림이 나간 주문이다. §27.9처럼 "같은 종류의 예외에 든 적이 있는지"만 보면 안 된다. 이 할 일은 `열림`으로 시작하므로, 긴급이 되기 전에 닫혔다가 다시 생긴 주문이 한 번도 알리지 못한 채 빠진다.

**홈 줄**(§18, §22). `target_kind='supplier'`, `action_key='dispatch_time_missing'`(API `taskKind`는 T277-179가 정한다), `category='발주·상품'`, `exception_ids`에 그 예외, `derived_on_read=false`다. `urgent`는 예외의 상태를 따른다. `product_ids`에는 대상 주문의 상품을 모두 넣는다. 자체 출고도 같다. "상품"에 센다(§27.9).

**T277-184가 넓힌 것.**

| 곳 | 전에는 | 더한 것 |
| --- | --- | --- |
| `so_relational_guard`의 원인 목록 | 23514 "알 수 없는 예외 도메인" | `supplier` → `suppliers`. T277-126도 이 함수에 `sale_option`을 더하므로 T277-184의 본문에서 만든다 |
| `so_read_snapshot_guard`의 대상 표 | 모르는 종류를 `channel_connections`에서 찾아 23503 | `supplier` → `suppliers` |
| `read_snapshot_tasks_target_kind_check` | 목록에 없어 거부 | `supplier` |
| `so_read_snapshot_guard`의 예외 규칙 | 없음 | 이 예외가 근거인 줄은 원인 공급처가 대상이고 `발주·상품`이어야 한다. 아니면 23514다. **긴급은 강제하지 않는다** |

**닫기와 다시 보기.** 주문이 **실을 수 있는 주문의 조건(§27.6)에서 벗어나거나 다음 발주 시각이 생기면** 대상에서 빠지고, 남은 대상이 없으면 닫는다. 조건으로 돌아왔는데 발주 시각이 여전히 없으면 다시 연다. 아래 일의 transaction 끝에서 대상 주문을 다시 센다. 닫는 전이는 상태마다 다르다: 열림 04, 긴급 07, 미룸 11, 담당중 12(§27.9와 같음).

| 일 | 예 |
| --- | --- |
| `발주대기`를 벗어나거나 돌아옴 | 보류(TRN-ORD-05)와 풀림(06), 매칭 해제(TRN-ORD-35·36)와 다시 연결, 새 주문(01) |
| 취소 | 감지됨, 거부나 철회로 끝남 |
| 멈춘 까닭이 생기거나 풀림 | 양식 필수 칸, 거래처 품절, 재확인 필요, 연결 끊김 |
| 쓰는 값이나 설정이 바뀜 | §27.6의 저장, 공급처의 등록, 연결, 끊김, 종류 변경 |
| 실리거나 공급처가 바뀜 | "지금 발주", 이행의 공급처 변경(TRN-ORD-18·46·47). 옛 공급처와 새 공급처의 할 일을 모두 다시 센다 |
| 발송 기한이 바뀜 | `due_at`과 `urgent_at`을 다시 쓴다 |
| 날이 지남 | 하루 한 번 다시 계산(§27.6) |

발주 시각을 끄면 `dispatch_after_due`가 발주서와 함께 닫히고 이 할 일이 열린다. 다시 켜면 반대다. 한 주문이 두 할 일에 함께 들지 않는다.

**"발주 준비 안 됨"과 한 번만 센다**(R315·R373 답). 이 할 일로 센 판매 옵션은 발주 시각 칸을 빠진 것으로 보지 않는다. §22.6의 `schedule_counted_elsewhere`가 이것이다. SKU나 공급처 품목명도 빠졌으면 "발주 준비 안 됨"(`order_preparation`)이 그대로 상품마다 1건이다. 기다리는 주문이 없어졌는데 시각이 여전히 없으면 다시 센다. DB는 두 줄을 모두 받으므로 서버가 그 열로 거른다.

**시각 하나로 함께 풀리는 것만 뺀다**(근거: R429, R430 기획 확정). "공급처"는 옵션의 지금 공급처이고, 대상 주문은 언제나 지금의 대상 주문이다.

| 공급처의 시각 | 옵션이 따로 정한 시각을 씀 | 옵션이 "공급처와 같게" |
| --- | --- | --- |
| 모두 끔 | 그 공급처에 할 일이 열려 있으면 참 | 왼쪽과 같음 |
| 켜져 있음, 정한 적 없음 | 그 **상품**에 대상 주문이 있으면 참. 할 일이 어느 공급처의 것인지 묻지 않는다 | 그 공급처의 대상 주문 가운데 이 상품의 주문이나 "공급처와 같게"인 옵션의 주문이 있으면 참 |

P와 Q는 따로 정한 시각을 모두 껐고 R과 S는 "공급처와 같게"일 때 "발주 준비 안 됨"으로 세는 상품은 아래와 같다. 공급처가 켜져 있으면 R과 S는 빠진 칸이 없어 어느 때도 세지 않는다.

| 기다리는 주문 | 정한 적 없음 | 켜져 있음 | 모두 끔 |
| --- | --- | --- | --- |
| P만 | Q, R, S | Q | 없음 |
| R만 | P, Q | P, Q("1년 안에 없음"일 때) | 없음 |
| P와 R | Q | Q | 없음 |

여기서 세지 않은 상품을 정상으로 세는 것은 아니다. R의 주문만 기다릴 때의 S나 모두 껐을 때의 Q처럼 어느 할 일에도 없는 상품도 준비되지 않았으므로 "정상 자동 처리 중"에서 뺀다(R437, §22.7).

| 경우 | 결과 |
| --- | --- |
| 할 일은 Q 때문에 열려 있고 P의 주문은 보류, 취소, 연결 해제, 발주로 빠짐 | P는 거짓. `exception_targets`에는 빠진 주문도 남으므로 그 행으로 정하지 않는다 |
| 주문이 하나이고 상품이 여럿 | 상품주문마다 본다. 기다리는 상품주문의 상품만 참이다 |
| 한 상품의 두 옵션이 서로 다른 시각을 모두 껐고 한 옵션에만 대상 주문이 있음 | 두 옵션 모두 참. 할 일의 줄이 상품을 가리키므로 상품으로 본다. 기다리던 주문이 풀리면 남은 옵션 때문에 다시 센다 |
| 한 옵션은 "공급처와 같게"이고 "1년 안에 없음"으로 기다림, 같은 상품의 다른 옵션은 모두 끔 | 위와 같은 까닭으로 둘 다 참 |
| P의 지금 공급처는 B이고(켜져 있거나 정한 적 없음) 대상 주문은 다른 공급처 A에 있음(대체 공급처를 고른 주문, 옛 공급처에 두는 주문) | P가 따로 정한 시각을 모두 껐으면 A의 시각과 상관없이 참. P의 시각은 어느 공급처에서나 P의 것이고, P는 A의 할 일 줄에 있다 |
| 위와 같은데 P가 "공급처와 같게"이고 B는 정한 적 없음 | 거짓. A의 시각을 정해도 B의 시각은 그대로 비어 있다 |
| 위와 같은데 B의 시각이 모두 꺼졌고 B에 열린 할 일이 없음 | 거짓. 공급처 단위로 보는 때이고 A의 할 일로는 B의 시각이 정해지지 않는다 |

**대상 주문을 두 번 정하지 않는다.** §22.6은 대상 주문의 목록(`:waiting_items`)을 인자로 받는다. 서버는 홈 줄의 건수와 `product_ids`를 만들 때 이 목록을 이미 구한다.

| 안 | 판단 |
| --- | --- |
| **서버가 구한 대상 주문을 받음(고름)** | 실을 수 있는 주문의 조건은 서버 함수 하나라는 §27.6을 지킨다. 홈 줄과 언제나 같은 주문을 본다. 기다리는 주문이 있는 상품은 두 곳에서 다 빠지지 않는다. 시각 하나로 함께 풀려 뺀 다른 상품은 어느 줄에도 나오지 않고 "정상 자동 처리 중"에도 세지 않는다(§22.7). 다음 발주 시각이 없는지까지 본 목록이다. 약점은 빈 배열을 잘못 넣어도 DB가 모른다는 것이다. 그때는 상품이 두 줄에 보이고, 숨지는 않는다 |
| 조건을 §22.6에 SQL로 다시 씀 | 상태, 취소, 배정, 빈 칸, 거래처 상품의 조건이 두 곳에 있어 한쪽만 고치면 상품이 숨는다. "1년 안에 없음"은 SQL로 계산할 수 없다 |
| 서버가 구한 `product_ids`만 받음 | 위 표의 "공급처와 같게인 옵션의 주문"과 주문의 공급처를 알 수 없다. 서버가 갈라 주면 규칙이 두 곳으로 나뉜다 |
| `exception_targets`의 상품 | 빠진 주문도 남아 R373의 문제가 다시 생긴다 |

## 28. 자리를 비운 동안의 안내: 마지막으로 홈을 연 때와 이번 안내 (T277-186)

### 28.1 근거와 결정

기획 근거는 [SERVICE_SPEC](../SERVICE_SPEC.md)의 BR-026과 `BEH-AWAY`(`SCN-AWAY-01`~`06`)다. migration은 `20261224060000_seller_home_visits.sql`이고 새 표 하나와 `state_events`의 부분 색인 하나를 더한다. 기존 표의 열·제약·함수·트리거는 바꾸지 않는다. 날짜는 모두 한국 시각의 날짜다.

결정마다 가장 단순한 후보와, 더 무거운 안을 들일 조건이 사실인지를 적는다.

| 무엇 | 가장 단순한 후보 | 조건 확인 | 치르는 것 | 재검토 신호 |
| --- | --- | --- | --- | --- |
| 숫자 | 저장하지 않고 고정한 기간으로 다시 셈 | 확인 → 들임. 다시 세면 값이 바뀌는 길 네 가지를 시험으로 봄(§28.5) | 늦게 저장된 사실은 안내에 들지 않음 | 판매자가 안내의 숫자가 틀렸다고 알린 건수 1건 |
| 색인 | 지금 있는 색인으로 셈 | 확인 → 들임. 3일 치가 1,608 ms에서 32 ms가 됨(§28.6) | 드는 사건 한 줄에 약 14 µs | 세는 문장이 5초를 넘음 |
| 여는 기록 쌓기 | 판매자마다 한 행 | 확인 → 안 들임. BR-026은 마지막으로 연 때 하나만 씀 | 지난 안내를 되짚지 못함 | 연 횟수나 지난 안내를 보이기로 기획이 정함 |

후보를 견준 표다.

| 무엇 | 고른 안 | 버린 안 | 까닭과 맞는 조건 |
| --- | --- | --- | --- |
| 저장 자리 | 새 표 `seller_home_visits`, 판매자마다 한 행 | `sellers`에 열을 더함 | `sellers`는 가입과 사업자명이 쓰는 표다. 홈을 열 때마다 고치면 그 행의 잠금을 나눠 쓴다. 안내의 열 여섯 개도 판매자의 속성이 아니다 |
| | | 홈을 열 때마다 한 줄씩 쌓음 | 화면은 마지막으로 연 때 하나만 쓴다. 쌓으면 사람이 언제 일했는지의 기록이 남고 지울 기한을 새로 정해야 한다. 연 횟수를 분석하기로 정하면 그때 다시 견준다 |
| 지난 안내 | 남기지 않고 다음 안내가 덮어씀 | 안내마다 한 행 | 지난 안내를 보는 화면이 없다 |
| 숫자 | 처음 센 값을 날짜별 8칸으로 저장 | 고정한 시작·끝으로 읽을 때마다 다시 셈 | 다시 세면 바뀐다(§28.5). 여는 때마다 몇 초가 들 수도 있다(§28.6) |
| | | 센 때의 `pg_snapshot`을 저장하고 그때 보이던 사건만 다시 셈 | 늦게 들어온 사건은 막지만, 원천이 지워지면 바뀌고 dump 복원 뒤에는 거래 번호가 맞지 않는다. 세는 비용도 그대로다 |
| 합계 | 저장하지 않고 8칸을 더함 | 합계 열 | 제목과 날짜별 내역이 어긋날 수 없다 |
| 끝남 | 읽을 때 "기간 끝의 날짜 = 오늘"로 판정 | 자정에 지우는 작업 | 정리 작업이 늦거나 멈춰도 화면이 맞다 |

### 28.2 표

`seller_home_visits`는 열이 일곱 개다.

| 열 | 뜻 |
| --- | --- |
| `seller_id` | PK이자 `sellers` FK. PC와 휴대폰이 같은 행을 쓴다 |
| `last_opened_at` | 마지막으로 홈을 연 때. 뒤로 가지 않는다 |
| `period_start_at`, `period_end_at` | 이번 안내의 기간. **시작은 포함하고 끝은 포함하지 않는다.** 둘 다 NULL이면 아직 안내가 생긴 적이 없다 |
| `sent_day_counts`, `shipped_day_counts` | 보낸 주문과 올린 송장의 날짜별 수. **NULL은 아직 세지 못함이고 0은 0건이다** |
| `confirmed_at` | 처음 확인한 때 |

숫자 배열은 8칸이다. 2~8칸은 기간 끝 날의 6일 전부터 기간 끝 날까지 하루씩이고, 1칸은 그 앞을 모두 합친 것이다. 예: 24일에 열었으면 8칸이 24일, 2칸이 18일, 1칸이 17일까지다. 기간에 들지 않는 날은 0이다.

| 제약 | 막는 것(23514) |
| --- | --- |
| `home_visit_period` | 시작과 끝 가운데 하나만 있음, 두 날짜의 차이가 이틀보다 짧음, 끝이 `last_opened_at`보다 늦음 |
| `home_visit_counted` | 두 숫자 가운데 하나만 셈, 기간 없는 숫자 |
| `home_visit_sent_days`, `home_visit_shipped_days` | 8칸이 아님, 빈 칸, 음수 |
| `home_visit_confirmed` | 세지 못한 안내의 확인, 기간 끝과 다른 날의 확인 |

DB가 막지 않는 것은 §28.8에서 서버가 지킨다. 트리거와 DB 함수는 두지 않았다. 이 행이 틀려도 잃는 것은 안내 하나뿐이고 업무 기록은 바뀌지 않는다.

### 28.3 홈을 여는 문장, 확인하는 문장, 읽는 문장

아래 네 문장은 `packages/db/scripts/verify-home-visits.ts`가 이 문서에서 읽어 그대로 실행한다. `:seller`는 판매자 ID, `:notice_day`는 화면이 보고 있는 안내의 `notice_day`다.

**여는 문장.** 사람이 홈을 열거나 켜 둔 홈으로 돌아왔을 때만 부른다. 마지막으로 연 날이 그제이거나 그보다 전이면 새 기간을 만들고 앞 안내를 덮어쓴다. 아니면 `last_opened_at`만 바꾼다.

<!-- sql:home-open -->
```sql
INSERT INTO seller_home_visits AS v (seller_id, last_opened_at)
VALUES (:seller, clock_timestamp())
ON CONFLICT (seller_id) DO UPDATE SET
  last_opened_at = greatest(v.last_opened_at, excluded.last_opened_at),
  (period_start_at, period_end_at, sent_day_counts, shipped_day_counts, confirmed_at) = (
    SELECT CASE WHEN n.away THEN v.last_opened_at ELSE v.period_start_at END,
           CASE WHEN n.away THEN excluded.last_opened_at ELSE v.period_end_at END,
           CASE WHEN n.away THEN NULL ELSE v.sent_day_counts END,
           CASE WHEN n.away THEN NULL ELSE v.shipped_day_counts END,
           CASE WHEN n.away THEN NULL ELSE v.confirmed_at END
    FROM (SELECT (excluded.last_opened_at AT TIME ZONE 'Asia/Seoul')::date
               - (v.last_opened_at AT TIME ZONE 'Asia/Seoul')::date >= 2 AS away) n)
```

- 두 기기가 함께 열면 뒤 문장이 앞 문장의 commit을 기다렸다가 새 값을 보고 판정한다. 그래서 기간은 한 번만 생긴다.
- 시각은 `clock_timestamp()`다. `now()`는 transaction을 시작한 때라 뒤로 갈 수 있다. 그래도 앞선 시각이 늦게 저장될 수 있어 `greatest`를 둔다.
- 24일 14:20에 안내가 뜨고 17:00에 다시 열고 27일 09:00에 열면, 새 기간은 24일 17:00부터 27일 09:00까지다.

**확인하는 문장.** 1행이면 확인됐다. 두 번 눌러도 처음 확인한 때가 남는다. 0행이면 그 안내는 이미 끝났거나 새 안내로 바뀌었다. 오류가 아니므로 다시 읽어 화면을 맞춘다.

<!-- sql:home-confirm -->
```sql
UPDATE seller_home_visits v SET confirmed_at = coalesce(v.confirmed_at, clock_timestamp())
WHERE v.seller_id = :seller AND v.sent_day_counts IS NOT NULL
  AND (v.period_end_at AT TIME ZONE 'Asia/Seoul')::date = CAST(:notice_day AS date)
  AND (v.period_end_at AT TIME ZONE 'Asia/Seoul')::date = (clock_timestamp() AT TIME ZONE 'Asia/Seoul')::date
```

안내의 이름표는 기간 끝의 날짜(`notice_day`)다. 새 기간은 이틀 이상 비워야 생기므로 하루에 안내는 하나뿐이다. 앞 안내를 켜 둔 화면에서 누른 확인은 새 안내를 끝내지 못한다.

**읽는 문장.** 자동 새로고침은 이것만 부른다. 행이 없으면 홈을 연 적이 없는 판매자다.

<!-- sql:home-read -->
```sql
SELECT v.last_opened_at, v.period_start_at, v.period_end_at, v.sent_day_counts, v.shipped_day_counts, v.confirmed_at,
       to_char(v.period_end_at AT TIME ZONE 'Asia/Seoul', 'YYYY-MM-DD') AS notice_day,
       CASE WHEN v.period_end_at IS NULL OR v.confirmed_at IS NOT NULL
              OR (v.period_end_at AT TIME ZONE 'Asia/Seoul')::date <> (clock_timestamp() AT TIME ZONE 'Asia/Seoul')::date THEN '안내없음'
            WHEN v.sent_day_counts IS NULL THEN '세지못함'
            WHEN 0 = ALL (v.sent_day_counts || v.shipped_day_counts) THEN '안내없음'
            ELSE '안내중' END AS notice_state
FROM seller_home_visits v
WHERE v.seller_id = :seller
```

| `notice_state` | 뜻과 화면 |
| --- | --- |
| `안내중` | 안내를 보인다. 숫자와 날짜별 내역은 배열에서 읽는다 |
| `세지못함` | 안내를 보이지 않는다. 오늘 다시 열 때 처음 정한 기간으로 다시 센다 |
| `안내없음` | 비우지 않았음, 확인함, 날이 바뀜, 둘 다 0건 |

### 28.4 세는 원천과 세는 문장

단위는 상품주문이다. 추가만 되는 `state_events`에서 센다. `purchase_orders.delivered_at`은 다시 보내면 바뀌고, `po_lines.ended_at`과 `fulfillment_runs.current_shipment_id`도 나중에 바뀌므로 쓰지 않는다.

| | 보낸 주문 | 올린 송장 |
| --- | --- | --- |
| 시각 | 그 상품주문의 첫 `TRN-ORD-08`의 `occurred_at` | 그 상품주문이 처음 `발송처리완료`가 된 사건의 `occurred_at` |
| 처음의 범위 | 재발송 이행까지 합친 모든 이행 | 같음 |
| 저절로 | 같은 transaction에서 `TRN-PO-06`으로 전달된 차수가 `automatic`이고 `trade_link`다. 그 전달까지 판매자(`owner`)가 차수의 상태를 옮긴 사건이 없다 | 사건이 `TRN-ORD-24`나 `TRN-ORD-27`이고 행위자가 `owner`가 아니다. 바로 앞의 올리기가 `TRN-ORD-20`(자동 반영 시작)이고 그 행위자도 `owner`가 아니다 |
| 더 보는 것 | | 올리기를 시작한 때의 송장이 `trade_link`·`portal`·`platform`에서 왔다. 판매 경로가 `manual`이 아니다 |

**기준(기획 답 R313·R318).** 처음으로 실제로 나간 것이 판매자의 행동 때문이면 세지 않는다. 보낸 주문은 처음 보내진 때, 송장은 처음 반영된 때를 본다. 확인을 건너뛴 것은 나가게 한 행동이 아니다. 시스템이 올린 송장이라도 반영됐는지를 판매자가 눌러 확인했으면 세지 않는다. 판매자가 이미 본 일이기 때문이다. 시스템이 스스로 다시 조회해 확인한 것은 센다.

`mode_snapshot='automatic'`만으로는 부족하다. 자동 공급처에서 판매자가 "지금 발주"를 누르거나, 전송에 실패한 차수를 다시 보내도 이 값은 `automatic`이다. 그래서 사건을 적은 사람까지 본다.

| BR-026의 "세지 않는다" | 빠지는 까닭 |
| --- | --- |
| 판매자가 눌러 보낸 것 | 지금 발주(`TRN-PO-01`), 검토 후 전송(`TRN-PO-04`), 실패 뒤 다시 보내기(`TRN-PO-08`)를 `owner`가 적음 |
| 파일로 전한 것 | 전달이 `TRN-PO-06`이 아니라 `TRN-PO-17`이고 경로가 `trade_link`가 아님 |
| 보내지 못한 것, 자체 출고 | `TRN-ORD-08`이 없음 |
| 다시 보낸 것, 고쳐 다시 올린 것 | 처음 사건이 아님 |
| 확인하지 못했거나 받아들이지 않은 송장 | `발송처리완료` 사건이 없음 |
| 판매자가 직접 넣은 송장, 판매자가 올린 회신 파일의 송장 | `shipments.source`가 `seller`나 `file` |
| 판매자가 눌러 올라간 송장 | 올리기가 `TRN-ORD-21`(지금 확인)이나 `TRN-ORD-26`(다시 반영)이거나, `TRN-ORD-20`을 `owner`가 적음 |
| 반영됐는지를 판매자가 눌러 확인한 송장(R318). 시스템이 올렸어도 같다 | `TRN-ORD-24`나 `TRN-ORD-27`을 `owner`가 적음 |
| 직접 입력 주문의 송장 | `sales_sources.kind='manual'` |

판매자의 행동이 섞여 있어도 세는 것이다(R313).

| 경우 | 기록과 세는 까닭 |
| --- | --- |
| 공급처가 받은 발주 화면에서 입력하거나 파일로 올린 송장 | 파일의 줄도 한 줄 입력과 같은 저장을 거쳐 `source='trade_link'`다(§19.6의 `so_trade_submit_tracking`, §19.25의 `commitTradeTrackingImport`). `file`은 판매자가 올린 회신 파일뿐이다 |
| 클레임 보류가 정기 조회로 풀려 올라간 송장 | `송장수령`에 머물다가 시스템이 `TRN-ORD-20`을 적는다. `TRN-ORD-21`은 판매자가 "지금 확인"을 눌러 풀린 때에만 쓴다 |
| "지금 확인"을 눌렀지만 보류가 유지됐고, 그 뒤 정기 조회로 풀린 송장 | 앞의 누름은 이행의 사건을 남기지 않는다. 풀린 때의 `TRN-ORD-20`만 본다 |
| 결과를 몰라 시스템이 스스로 다시 조회했거나 한 번 더 올린 송장 | `TRN-JOB-16`·`TRN-JOB-17`은 작업의 전이다. 이행은 `송장반영중`에 머물다가 시스템이 적는 `TRN-ORD-24`로 끝난다. `반영확인필요`까지 갔으면 시스템의 재조회가 `TRN-ORD-27`을 적는다 |
| 판매자가 "지금 발주"를 눌렀지만 보내지 못했고, 다음 자동 차수로 처음 나간 주문 | 앞 차수에서는 그 주문의 `TRN-ORD-08`이 생기지 않았다. 처음 보낸 차수에는 `owner`의 전이가 없다 |
| "확인 없이 보내기"로 넣은 주문이 자동 차수로 나감 | 누른 기록은 `po_exclusions.override_by`이고 차수의 전이가 아니다. 같은 차수의 다른 주문도 그대로 센다. 자동 차수가 이미 나가 새 차수로 "지금 발주"가 됐으면 `TRN-PO-01`을 `owner`가 적으므로 세지 않는다 |
| 판매자가 발주 시각이나 쉬는 날을 바꿔 다른 차수로 옮겨진 주문이 자동으로 나감(§27.6) | `TRN-PO-41`의 `owner`는 주문이 모두 빠져 취소된 차수의 사건이다. 문장은 실제로 나간 차수의 사건만 본다 |
| 발주 시각이 없어 기다리던 주문이, 판매자가 시각을 정한 뒤 자동으로 나감(§27.14) | 시각을 정한 것은 차수의 전이가 아니다. "지금 발주"로 보냈으면 `TRN-PO-01`이 `owner`라 세지 않는다 |
| 공급처가 당긴 시각이 이미 지나 그날 바로 나감(R314) | 시스템이 시작한 차수라 `owner`의 전이가 없다 |

처음 보낸 것이 판매자였으면 나중에 저절로 다시 나가도 세지 않는다. 처음 사건만 보기 때문이다.

<!-- sql:home-count -->
```sql
WITH p AS MATERIALIZED (
  SELECT v.seller_id, v.period_start_at AS since, v.period_end_at AS until,
         (v.period_end_at AT TIME ZONE 'Asia/Seoul')::date AS last_day
  FROM seller_home_visits v
  WHERE v.seller_id = :seller AND v.sent_day_counts IS NULL
    AND (v.period_end_at AT TIME ZONE 'Asia/Seoul')::date = (clock_timestamp() AT TIME ZONE 'Asia/Seoul')::date
), sent AS (
  SELECT e.occurred_at
  FROM p
  JOIN state_events e ON e.seller_id = p.seller_id AND e.transition_id = 'TRN-ORD-08'
   AND e.occurred_at >= p.since AND e.occurred_at < p.until
  JOIN fulfillment_runs r ON r.seller_id = e.seller_id AND r.id = e.fulfillment_id
  WHERE NOT EXISTS (  -- 이 상품주문을 처음 보낸 것
      SELECT 1 FROM fulfillment_runs r0
      JOIN state_events e0 ON e0.seller_id = r0.seller_id AND e0.fulfillment_id = r0.id AND e0.transition_id = 'TRN-ORD-08'
      WHERE r0.seller_id = r.seller_id AND r0.order_item_id = r.order_item_id
        AND (e0.occurred_at, e0.id) < (e.occurred_at, e.id))
    AND EXISTS (  -- 자동 차수가 연결된 공급처로 저절로 나감
      SELECT 1 FROM po_lines l
      JOIN purchase_orders b ON b.seller_id = l.seller_id AND b.id = l.batch_id
       AND b.mode_snapshot = 'automatic' AND b.channel_snapshot = 'trade_link'
      JOIN state_events d ON d.seller_id = b.seller_id AND d.batch_id = b.id
       AND d.transition_id = 'TRN-PO-06' AND d.transaction_id = e.transaction_id
      WHERE l.seller_id = r.seller_id AND l.fulfillment_id = r.id
        AND NOT EXISTS (  -- 전달될 때까지 판매자가 눌러 옮긴 적이 없음
          SELECT 1 FROM state_events o
          WHERE o.seller_id = b.seller_id AND o.batch_id = b.id AND o.actor_type = 'owner'
            AND o.from_state <> o.to_state AND o.aggregate_version <= d.aggregate_version))
), shipped AS (
  SELECT e.occurred_at
  FROM p
  JOIN state_events e ON e.seller_id = p.seller_id AND e.transition_id IN ('TRN-ORD-24', 'TRN-ORD-27')
   AND e.occurred_at >= p.since AND e.occurred_at < p.until AND e.actor_type <> 'owner'
  JOIN fulfillment_runs r ON r.seller_id = e.seller_id AND r.id = e.fulfillment_id
  JOIN order_items i ON i.seller_id = r.seller_id AND i.id = r.order_item_id
  JOIN sales_sources c ON c.seller_id = i.seller_id AND c.id = i.sales_source_id AND c.kind <> 'manual'
  WHERE NOT EXISTS (  -- 이 상품주문의 발송처리를 처음 확인한 것
      SELECT 1 FROM fulfillment_runs r0
      JOIN state_events e0 ON e0.seller_id = r0.seller_id AND e0.fulfillment_id = r0.id AND e0.to_state = '발송처리완료'
      WHERE r0.seller_id = r.seller_id AND r0.order_item_id = r.order_item_id
        AND (e0.occurred_at, e0.id) < (e.occurred_at, e.id))
    AND EXISTS (  -- 마지막 올리기가 저절로 시작됐고, 그때의 송장을 판매자가 넣지 않음
      SELECT 1
      FROM (SELECT u.transition_id, u.actor_type, u.recorded_at FROM state_events u
            WHERE u.seller_id = e.seller_id AND u.fulfillment_id = e.fulfillment_id
              AND u.to_state = '송장반영중' AND u.aggregate_version < e.aggregate_version
            ORDER BY u.aggregate_version DESC LIMIT 1) up
      CROSS JOIN LATERAL (SELECT s.source FROM shipments s
            WHERE s.seller_id = e.seller_id AND s.fulfillment_id = e.fulfillment_id AND s.created_at <= up.recorded_at
            ORDER BY s.revision DESC LIMIT 1) s
      WHERE up.transition_id = 'TRN-ORD-20' AND up.actor_type <> 'owner'
        AND s.source IN ('trade_link', 'portal', 'platform'))
), days AS (
  SELECT f.kind, greatest(1, 8 - (p.last_day - (f.occurred_at AT TIME ZONE 'Asia/Seoul')::date)) AS slot, count(*)::integer AS n
  FROM p CROSS JOIN (SELECT 'sent' AS kind, occurred_at FROM sent UNION ALL SELECT 'shipped', occurred_at FROM shipped) f
  GROUP BY 1, 2
), counted AS (
  SELECT array_agg(coalesce(a.n, 0) ORDER BY s) AS sent, array_agg(coalesce(b.n, 0) ORDER BY s) AS shipped
  FROM generate_series(1, 8) s
  LEFT JOIN days a ON a.kind = 'sent' AND a.slot = s
  LEFT JOIN days b ON b.kind = 'shipped' AND b.slot = s
)
UPDATE seller_home_visits v SET sent_day_counts = c.sent, shipped_day_counts = c.shipped
FROM p CROSS JOIN counted c
WHERE v.seller_id = p.seller_id AND v.period_end_at = p.until AND v.sent_day_counts IS NULL
```

이미 셌거나 오늘의 안내가 아니면 0행이고 아무것도 바꾸지 않는다. 두 기기가 함께 세도 먼저 저장한 값이 남는다.

**차수와 송장의 전이를 쓰는 기능은 아직 없다.** `packages/server`와 `apps/worker`에는 이 전이를 부르거나 `purchase_orders`·`shipments`에 쓰는 코드가 없다. 다만 모든 전이가 함께 쓸 공통 함수(`packages/server/src/state-changes.ts`의 `StateChanges`)는 이미 있고, 지금은 시험만 부른다. `transition`은 문맥의 행위자를 그대로 적는다. 시스템이 한 전이는 두 길로 `system`을 적는다(T277-207). 사람의 요청을 처리하는 중이면 `transitionAsSystem`을 부른다. 요청한 사람의 문맥은 그대로 두고 그 전이의 행위자만 `system`이 된다. 사람의 요청이 없으면 `TenantTransactions.runSystem`(`transaction.ts`)으로 연 문맥에서 `transition`을 부른다. 사람 요청 중에 `transition`을 부르면 그 사람이 적혀 §28.8의 6번을 어긴다. 어느 쪽을 부를지는 쓰는 기능이 정하며 공통 함수가 막지 않는다. 쓰기로 한 계약은 §5.3·§5.4(전이), §19.9·§19.26.2(거래 연결로 보내기), §24.2(차수의 고정 값), §19.29.2(송장 출처)다. 그 구현이 §28.8의 값대로 적어야 숫자가 맞다.

### 28.5 숫자를 저장하는 까닭

같은 시작·끝으로 다시 센 결과다. 격리 PG17에서 두 세션으로 돌렸고 값은 "보낸 주문/올린 송장"이다.

| 세고 난 뒤 생긴 일 | 처음 | 다시 셈 | `pg_snapshot` 후보 |
| --- | --- | --- | --- |
| 끝보다 앞 시각의 보내기가 열려 있다가 commit | 0/0 | 1/0 | 0/0 |
| 앞 시각의 발송 확인이 늦게 들어옴 | 1/0 | 1/1 | 1/0 |
| 기간보다 앞선 처음 보내기가 나중에 적힘 | 2/1 | 1/1 | 2/1 |
| 원천 사건이 지워짐(소유자가 지워 흉내) | 1/1 | 0/0 | 0/0 |

그래서 처음 센 값을 저장한다. 날짜별 내역도 같은 값에서 나오므로 함께 고정된다.

**알려진 한계.** 끝보다 앞 시각인데 센 뒤에 저장된 사실은 어느 안내에도 들지 않는다. 다음 기간은 마지막으로 연 때부터라 겹치지 않기 때문이다. 화면이 보인 숫자를 나중에 바꾸는 것보다 낫다고 보았다.

### 28.6 색인

`state_events_home_away`는 `(seller_id, transition_id, occurred_at)`이고 `TRN-ORD-08·24·27`만 담는다. 판매자 4명이 하루 200건씩 365일 보낸 자료(사건 155만 줄)에서 세는 문장을 앱 역할로 쟀다. 로컬 PG17의 값이라 운영 시간이 아니라 비율로 읽는다.

| 비운 기간 | 색인 없음 | 색인 있음 |
| --- | --- | --- |
| 3일 | 1,608 ms | 32 ms |
| 30일 | 7,472 ms | 214 ms |
| 180일 | 2,629 ms | 1,181 ms |
| 364일 | 2,635 ms | 3,140 ms |

- 3일과 364일은 R313에 맞춘 문장으로 다시 잰 중앙값이다. 30일과 180일은 그 앞의 문장으로 잰 값이라 줄끼리 견주지 않는다. 같은 자리에서 두 문장을 번갈아 재면 차이는 측정 흔들림 안이다. 364일은 잴 때마다 2.4초에서 4.8초 사이로 흔들렸다.
- 이 사건을 쓰는 시간은 한 줄에 42 µs에서 56 µs로 늘었다(번갈아 12번씩, 중앙값). 다른 전이는 이 색인에 들지 않는다. 크기는 12 MB다.
- 거의 1년을 비우면 색인이 있어도 몇 초가 든다. 홈 방문 요청은 방문 기록, 세기, 다시 읽기가 전체 10초를 함께 쓰고, 세는 transaction에는 남은 시간에서 1초를 뺀 값(최대 9초)이 걸린다(§27.11, `wiki/write-deadline.md`). 세는 것이 이 한도를 넘으면 숫자가 저장되지 않아 `세지못함`이다. 방문 기록은 먼저 따로 저장되어 남는다. 응답은 실패를 확인하고도 시간이 남으면 200 `unavailable`, 전체 10초가 다 되면 503이다. 홈의 내용은 다른 요청으로 읽는다.
- **통계가 없으면 매우 느리다.** `ANALYZE`를 하지 않은 자료에서는 30일 치를 세는 데 20~36초가 걸렸고, `ANALYZE` 뒤에는 약 0.1초였다(독립 검수의 로컬 측정). 세는 한도(최대 9초)를 넘으므로 `세지못함`이 된다. dump에서 복원하면 통계가 비어 있으니, **복원한 뒤 서버를 열기 전에 `ANALYZE`를 먼저 한다.**
- 색인은 `CONCURRENTLY` 없이 만든다. 운영에 자료가 쌓인 뒤 적용한다면 DevOps가 적용 시각을 정한다. 잠금은 아래와 같고 모두 commit까지 쥔다. 두 세션으로 확인했다.

| 하는 일 | 쥐는 잠금 | 그동안 멈추는 것 |
| --- | --- | --- |
| up: 색인 만들기(자료만큼 걸림) | `state_events` SHARE | 사건 쓰기. 읽기와 `sellers` 고치기는 된다 |
| up: 이어서 표 만들기(빈 표라 짧음) | FK 때문에 `sellers` SHARE ROW EXCLUSIVE가 더해짐 | 사건 쓰기와 `sellers` 쓰기. 읽기는 된다 |
| down: 색인과 표 지우기(짧음) | `state_events`와 `sellers` ACCESS EXCLUSIVE | 두 표의 읽기와 쓰기 모두 |

색인을 표보다 먼저 만드는 까닭이 이것이다. 거꾸로 만들면 색인을 만드는 동안 `sellers`도 고치지 못한다. 잠금을 5초 안에 얻지 못하면 migration 전체가 취소되고 아무것도 남지 않는다.

### 28.7 격리, 파기, 되돌리기

- FORCE RLS이고 앱은 `so_seller_id()`와 같은 행만 읽고 고친다. 앱 권한은 SELECT·INSERT·UPDATE이고 DELETE는 없다. auth·connector·delivery·cleanup 역할은 읽지도 못한다. 세는 문장이 읽는 표도 모두 같은 RLS를 따르며, 조인마다 `seller_id`를 맞춘다.
- 사람이 언제 홈을 열었는지는 개인의 활동 기록이다. 그래서 마지막 하나와 이번 안내만 두고 쌓지 않는다.
- 탈퇴하면 탈퇴 효력+30일 전체 파기(DEC-035)에서 `sellers`보다 먼저 이 행을 지운다. FK가 CASCADE가 아니라서 남아 있으면 `sellers` 삭제가 23503으로 멈춘다. 이 표를 가리키는 표는 없다. 전체 파기 함수는 GAP-11 때문에 아직 닫혀 있다. 여는 작업이 이 표를 목록에 넣는다.
- down은 언제나 된다. 표와 색인을 지우며, 업무 기록은 바뀌지 않는다. 다시 올리면 모든 판매자가 홈을 처음 여는 것으로 시작한다. 그래서 다음 한 번은 비웠어도 안내가 나오지 않는다. 새 서버가 떠 있으면 서버를 먼저 되돌린다. 지우는 동안은 `sellers`와 `state_events`를 읽지도 못한다(§28.6).

### 28.8 서버가 지킬 것 (T277-187)

1. 순서는 여는 문장 → commit → 세는 문장 → commit → 읽는 문장이다. **세기는 여는 것과 다른 transaction이다.** 세다 실패해도 홈을 연 때와 기간이 남아야 그날 다시 셀 수 있다. 세기가 실패해도 홈은 연다.
2. 자동 새로고침과, 알림을 눌러 다른 화면으로 들어온 요청은 여는 문장을 부르지 않는다. DB는 이 둘을 가르지 못한다.
3. 격리 수준은 READ COMMITTED다. 시각은 서버나 화면에서 받지 않는다.
4. 확인은 화면이 받은 `notice_day`를 그대로 보낸다. 서버가 오늘 날짜로 채우면 앞 안내를 켜 둔 화면이 새 안내를 끝낸다.
5. 확인을 저장하지 못하면 안내를 그대로 둔다.

차수와 송장을 쓰는 작업이 지킬 것이다.

6. 사건의 `actor_type`은 **그 일을 시작한 쪽**이다. 판매자의 요청이 시작했으면, 결과를 커넥터가 확인했어도 `owner`와 `users.id`를 적는다. 스케줄러나 정기 조회가 시작했으면 `system`이다. **예외: 스케줄러가 시작한 차수는 도중에 판매자의 요청을 처리하더라도 `TRN-PO-01`·`03`·`06`·`07`을 모두 `system`으로 적는다.** 판매자의 선택은 `po_exclusions`에만 남긴다. 그래서 요청 문맥의 행위자를 모든 전이에 그대로 적으면 안 된다.

| 언제 | 누가 적나 | `state_events`에 적을 값 |
| --- | --- | --- |
| 판매자가 "지금 발주"를 누름. "확인 없이 보내기"가 지금 발주로 바뀐 때도 같음 | 발주를 시작하는 서버 | 그 차수의 `TRN-PO-01`에 `owner` |
| 판매자가 만들어 둔 차수를 먼저 보냄. 뒤 날짜의 차수를 미리 보내면 같은 차수의 예정 시각이 지금으로 바뀐다(§27.5) | 같은 서버 | 새 차수가 아니어도 그 차수의 `TRN-PO-01`에 `owner` |
| 발주 시각이 되어 저절로 시작함. 공급처가 당긴 시각이 늦게 반영되어 그날 바로 시작한 때도 같음(§27.13) | 스케줄러 | `TRN-PO-01`에 `system`. 앞서 차수를 비운 `TRN-PO-41`의 행위자를 옮겨 적지 않는다 |
| "확인 없이 보내기"로 이번 자동 차수에 넣음 | 재확인을 끝내는 서버 | `po_exclusions.override_by`·`override_at`만. 스케줄러가 시작한 차수이므로 `TRN-PO-01`·`03`·`06`·`07`은 모두 `system`. 재확인을 끝내는 요청이 판매자의 것이어도 `TRN-PO-03`을 `owner`로 적으면 그 차수의 주문이 모두 빠진다(3건이 0건이 됨) |
| 판매자가 송장의 "반영"을 눌러 올리기가 시작됨 | 송장 반영을 접수하는 서버 | `TRN-ORD-20`에 `owner`. 정기 조회로 보류가 풀려 시작됐으면 `system` |
| 판매자가 "지금 확인"이나 "다시 반영"을 누름 | 같은 서버 | `TRN-ORD-21`, `TRN-ORD-26`에 `owner` |
| 시스템이 올린 직후의 확인이나 스스로 한 재조회로 반영을 확인함 | 확인 결과를 저장하는 서버 | `TRN-ORD-24`, `반영확인필요`였으면 `TRN-ORD-27`에 `system` |
| 판매자가 누른 재조회(`reconcileJob`, `requestShipmentSync`)가 반영을 확인함. 판매자가 이미 반영됐다고 확인한 때도 같음(R318) | 같은 서버 | `TRN-ORD-24`, `반영확인필요`였으면 `TRN-ORD-27`에 `owner`. 시스템이 올린 송장이어도 같다 |

7. `TRN-PO-06`과 그 차수에 든 주문의 `TRN-ORD-08`은 같은 transaction에 적는다. 나누면 보낸 주문이 0건이 되는 것을 재현했다. 차수를 보내는 서버 작업은 이것을 통합 시험에 넣는다.
8. `shipments.source`는 송장을 넣은 쪽이다. 공급처가 받은 발주 화면에서 넣으면 한 줄 입력이든 파일이든 `trade_link`, 판매자가 화면에서 넣거나 고치면 `seller`, 판매자가 회신 파일을 올리면 `file`이다. 공급처가 준 송장을 판매자가 고치면 `seller`인 새 판을 만든다.

### 28.9 헷갈리기 쉬운 경우와 시험하지 못한 것

| 경우 | 판정 |
| --- | --- |
| 저절로 올렸고, 판매자가 누른 조회가 "이미 반영됨"을 확인함 | 세지 않음(기획 R318) |
| 판매자가 "다시 반영"을 누른 뒤, 처음 저절로 올린 것이 이미 반영돼 있었음이 드러남 | 세지 않음. 판매자가 눌러 확인했기 때문이다(R318) |

둘째 줄에서 어느 올리기가 반영됐는지를 남길 자리는 있다. 다시 쓰기 직전의 조회는 `job_target_observations`의 `stage='preflight'`, `result='applied'`로, 실제로 쓴 시도는 `job_write_permits`의 행(시도마다 하나)으로 남길 수 있다. 직전 조회가 `applied`이고 그 시도의 쓰기 허가가 없으면 앞의 올리기가 반영된 것이다. 이 두 표에 쓰는 코드는 아직 없고, `applied`면 허가를 내주지 않는 규칙을 DB가 강제하지는 않는다. 허가까지 받아 다시 썼으면 어느 쪽이 반영됐는지 이 기록만으로는 모른다. 어느 쪽이든 판정은 같으므로 세는 문장은 이 표들을 읽지 않는다.

`TRN-PO-31`("이대로 보내기"를 눌렀지만 보내지 않음)처럼 상태가 그대로인 전이는 판매자의 행동으로 치지 않는다. 이 전이는 아직 `so_transition_rules`에 없어, 시험 DB의 전이 표에만 넣고 HV05에서 시험했다. `TRN-PO-41`은 T277-184가 더했다. 판매자의 사건이 있는 차수에서 빠져나와 `owner`의 사건이 없는 새 차수로 나가면 센다는 것은 HV05가, 실제 41로 비운 차수에서 옮긴 주문은 최신 판까지 올린 뒤 HV14가 시험한다.

## 29. 취소가 온 주문을 끝내기와 받는 사람 정보의 기한 (T277-171)

기획 근거는 [SERVICE_SPEC](../SERVICE_SPEC.md)의 BR-004·009·012, TRN-CAN-03·20·22·23·38~40·42~44, TRN-ORD-18·19·31·43·44와 개발 질문의 답 R263·R293·R387이다. R387의 두 가지(교환 재발송의 품절 범위, 발송 뒤 가린 주문의 새 취소)는 main의 TRN-ORD-18·TRN-CAN-42와 SCN-CAN-42·SCN-RET-10에 적혀 있다. 기준 main은 `982e252`, migration은 `20261226010000_cancel_close.sql`이다. 새 표는 없고 `claims.claim_round` 한 열이 는다. 새 함수 여섯 개는 어떤 앱 역할도 직접 실행할 수 없다.

### 29.1 더한 전이와 넓힌 전이

| 전이 | 쓰는 때 | commit 때 보는 것(`so_cancel_fulfillment_guard`) |
| --- | --- | --- |
| TRN-CAN-38 출고됨 → 고객철회됨 | 송장을 받은 뒤 고객이 철회 | 원 이행이 이행중단이면 거부. 그 취소는 판매처에서 이미 끝났다. TRN-CAN-10도 같다 |
| TRN-CAN-39 감지됨 → 판매처처리가능 | 품절로 답한 주문의 취소 요청 | 원 이행이 `공급사불가` |
| TRN-CAN-40 감지됨 → 취소완료 | 품절로 답한 주문의 취소 완료 | 같은 transaction, 같은 시각의 TRN-ORD-19 |
| TRN-CAN-42 감지됨 → 출고됨 | 송장을 받은 뒤의 취소 | 원 이행이 `송장수령`·`송장오류`·`송장반영중`·`반영확인필요`·`발송처리완료`이거나, 발송으로 끝난 뒤 가린 것이거나, 같은 transaction에서 TRN-ORD-31·43·44로 끝남 |
| TRN-CAN-43 감지됨 → 취소완료, TRN-CAN-44 감지됨 그대로 | 이행중단으로 끝난 주문에 새로 읽힌 취소 | 원 이행이 **앞 transaction에서** 이행중단으로 끝남(가린 뒤도 됨). 앞의 취소가 모두 닫힘 |
| TRN-ORD-43 반영확인필요 → 이행중단, TRN-ORD-44 송장오류 → 이행중단 | 그 상태에서 취소 완료를 확인 | TRN-ORD-31과 같이 `출고됨`인 취소가 있거나, 같은 transaction에서 반송 처리(TRN-CAN-22)까지 끝남 |
| TRN-ORD-19 공급사불가 → 이행중단 | 취소와 함께 끝날 때도 씀 | 이행중단과 함께 열린 취소가 남지 않음. 클레임 없이 품절 취소만 한 것은 전과 같음 |
| TRN-ORD-18 공급사불가 → 발주대기 | 대체 공급처 | 열린 취소가 없음. 공급처가 이 이행에 품절로 답한 적이 없음(§29.4). 교환만 열린 재발송 건은 됨 |
| TRN-CAN-03·20·23 | 공급처에 묻기 | 지금 이행이 보내기 전(`신규`·`매칭필요`·`발주대기`·`발주보류`)이면 거부. 차수를 보내는 중이어도 거부(§31). **품절(`공급사불가`)이거나 송장을 받은 뒤(`송장수령`·`송장오류`·`송장반영중`·`반영확인필요`·`발송처리완료`, 발송 뒤 가림)면 거부.** 이 transaction에서 출고 중지를 요청하고 받은 답으로 바뀐 것은 됨 |
| TRN-CAN-22 출고됨 → 출고후취소확인 | 반송 처리 표시 | 원 이행이 끝났음(발송 또는 이행중단). 시각이 `출고됨`이 된 때보다 이르지 않음 |

**원 이행**은 `kind='primary'`인 이행이다(`so_original_run`). 판매처의 취소는 원 주문에 오므로 교환 재발송의 상태로 가르지 않는다. 원 이행은 발송으로 끝났고 재발송만 이행중단이면 새 취소는 TRN-CAN-42로 가고 가림 기한이 빈다. 공급처에 묻는 세 전이만 지금 보내는 이행을 본다. DB는 `primary` 이행을 상품주문마다 하나로 막지 않으므로, 여럿이면 살아 있는 것, 마지막에 끝난 것 차례로 고른다.

**품절이거나 송장을 받은 뒤에는 묻지 않는다.** 마지막 상태만 보면 새는 길이 있어, 지금 이행이 이 transaction에 **들어올 때와 끝날 때**의 상태를 사건으로 모두 본다. 함께 이행중단이 됐으면 그 직전 상태가 끝날 때다. 그래서 `송장수령`에서 TRN-CAN-20·05와 TRN-ORD-31을 한 번에 저장해도 거부된다. TRN-CAN-03의 검사를 당겨 지난 뒤 송장이나 품절을 저장하면 그 사건(`송장수령`·`공급사불가`로 가는 것)이 다시 본다. TRN-ORD-12 → TRN-CAN-20 → TRN-ORD-15 → TRN-CAN-05처럼 묻기와 답을 한 번에 저장하는 것은 받는다. 이 transaction에서 이행이 `출고중지요청`을 떠난 사건으로 가른다. 앞의 취소에 대한 답과 다른 취소의 묻기를 한 transaction에 저장하는 것까지는 가르지 않는다.

`수취인가림`의 앞 상태는 `dispatched_confirmed_at`과 `stopped_at`으로 안다. 끝난 이행은 둘 가운데 하나만 있고 그 사건의 시각과 같아야 한다(`so_terminal_integrity`).

`송장반영중`에서는 결과를 기다린다. TRN-CAN-42와 취소 완료의 확인만 저장하고, 결과가 TRN-ORD-25면 TRN-ORD-43으로, TRN-ORD-24면 `발송처리완료` 그대로 둔다.

### 29.2 공급처 종류, 이행 상태, 취소의 조합

자체 출고, 미가입 공급처, 연결된 공급처가 같다. 다른 곳은 공급처에 묻는 줄뿐이다. ○는 저장, 빈칸은 23514다. `verify-cancel-close.ts`의 CC02가 765칸을 모두 저장해 본다.

| 새 취소가 갈 길 | 신규·매칭필요·발주대기·발주보류 | 발주전송됨·공급사확인·출고중지요청·출고중지됨 | 공급사불가 | 송장수령·송장오류·반영확인필요 | 송장반영중 | 발송처리완료, 발송 뒤 가림 | 이행중단, 중단 뒤 가림 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 감지됨으로 저장 | ○ | ○ | ○ | ○ | ○ | ○ | ○ |
| TRN-CAN-02(T277-256부터, §31) | ○ | | | | | | |
| TRN-CAN-17·32 | ○ | ○ | ○ | ○ | ○ | ○ | |
| TRN-CAN-03·20·23(자체 출고는 모두 거부) | | ○ | | | | | |
| TRN-CAN-39, TRN-CAN-40과 TRN-ORD-19 | | | ○ | | | | |
| TRN-CAN-42, 이어서 10·38 | | | | ○ | ○ | ○ | |
| TRN-CAN-42와 취소 완료 확인만(이행은 그대로) | | | | | ○ | ○ | |
| TRN-CAN-42와 취소 완료 확인, TRN-ORD-31·44·43 | | | | ○ | | | |
| TRN-CAN-42, 이어서 22 | | | | 이행중단 뒤 | 결과 뒤 | ○ | |
| TRN-CAN-43·44 | | | | | | | ○ |

표의 ○는 DB가 막지 않는다는 뜻이다. 첫 칸은 차수를 보내기 전이거나 받지 못한 것이 확실할 때다. 보내는 중이면 TRN-CAN-17·32만 된다(§31.4).

### 29.3 짝과 순서

| 이것만 저장하면 | 결과(23514) |
| --- | --- |
| TRN-ORD-31·43·44만 | "송장을 받은 주문의 이행중단에는 출고됨인 취소가 필요" |
| 취소 완료를 확인했고 이행이 `송장수령`·`송장오류`·`반영확인필요`인데 TRN-CAN-42만 | "취소 완료를 확인한 주문은 이행중단과 함께 저장" |
| TRN-CAN-40만, 또는 TRN-ORD-19와 시각이 다름 | "R51 …" 또는 "품절 주문의 취소 완료는 같은 시각의 TRN-ORD-19와 함께 저장" |
| 이행중단과 함께 `출고됨`이 아닌 열린 취소가 남음 | "이행중단과 함께 처리하지 않은 취소가 남음" |
| 이행이 끝나지 않은 TRN-CAN-22 | "이행이 끝나지 않은 주문은 반송 처리로 닫을 수 없음" |

- **따로 저장해도 되는 것:** 취소 완료를 확인하지 않은 TRN-CAN-42(아직 요청이다), 클레임이 없는 TRN-ORD-19(판매자가 품절 취소만 했다), 이행중단 뒤 TRN-CAN-44가 없는 `감지됨`(§29.6). `송장반영중`에서 TRN-CAN-42와 취소 완료를 저장하고 이행중단을 나중에 저장하는 것.
- **순서를 바꿔 지나는 길:** 검사는 지연 trigger이고 그때의 행을 읽는다. 어떤 문장이든 `SET CONSTRAINTS … IMMEDIATE`로 당겨 지난 뒤 나머지를 바꾸면, 그 변경의 사건·클레임 INSERT·`cancel_confirmed_at`이 다시 검사한다. 공급처만 다시 바꾸는 길은 사건이 없어서 `so_run_supplier_guard`가 같은 검사를 한 번 더 한다.
- TRN-CAN-39 뒤에 같은 transaction에서 TRN-CAN-09와 TRN-ORD-19까지 끝내면 거부된다. 처음부터 취소 완료면 TRN-CAN-40을 쓴다.

### 29.4 품절로 답한 공급처

사건에는 공급처가 없다. `so_out_of_stock_suppliers`는 그 이행의 TRN-ORD-16·17마다, **그때 이미 나갔던 차수의 발주 줄 가운데 가장 나중에 만든 것**의 공급처를 답한 쪽으로 본다. 보낸 차수의 줄은 공급처를 바꿀 수 없으므로(`so_freeze_guard`) 뒤에 이행의 공급처를 바꿔도 이력이 남는다. `fulfillment_runs.supplier_id`는 지금 값이라 쓰지 않는다.

| 경우 | 결과 |
| --- | --- |
| 판매자가 미가입 공급처 대신 적은 품절 | 품절로 센다. 전이가 같다 |
| 대체 공급처도 품절 | 둘 다 고를 수 없다 |
| 품절보다 먼저 만들어 두었지만 보내지 않은 줄, 품절 뒤에 만든 줄 | 답한 줄이 아니다 |
| 만든 때가 같은 두 줄 | 어느 쪽인지 모르므로 둘 다 센다 |
| 답한 줄이 없는 품절 | 조용히 지나가지 않는다. "품절로 답한 공급처를 알 수 없어 대체 공급처를 정할 수 없음" |
| 교환 재발송 | 그 재발송 이행에서 답한 품절만 센다. 원 주문이나 앞 재발송의 품절은 세지 않는다(R387) |
| "보낼 수 있어요"로 고친 품절(TRN-ORD-40) | 바로 다음 판이 TRN-ORD-40이면 세지 않는다. 그 뒤 다시 품절이면 새 사건이라 센다 |

마지막 줄은 TRN-ORD-40의 행이 아직 없어 돌리지 못했다. **T277-144가 행을 더할 때 두 가지를 시험한다:** 품절 → TRN-ORD-40 → 다른 공급처의 품절 뒤 처음 공급처를 고르면 저장된다. 품절 → TRN-ORD-40 → 같은 공급처의 품절 뒤 그 공급처를 고르면 거부된다.

### 29.5 가림 기한

기한은 **이행이 끝난 때와 취소가 끝난 때 가운데 늦은 때부터 720시간(30일)**이다. 열린 취소가 있으면 NULL이고 가리지 않는다.

| 차례 | 기한 |
| --- | --- |
| 발송이나 이행중단이 먼저, 취소가 나중에 끝남 | 취소가 끝난 때 + 30일 |
| 취소가 먼저 끝나고 이행이 나중 | 이행이 끝난 때 + 30일. 그 전에는 NULL |
| 같은 때(TRN-CAN-40과 TRN-ORD-19) | 그때 + 30일 |
| 철회로 끝난 뒤 2회차가 열림 → 닫힘 | NULL → 2회차가 끝난 때 + 30일. 1회차 행은 그대로 |
| `출고됨`으로 남은 이행중단 | NULL. TRN-CAN-22의 때 + 30일 |
| 원 이행이 이행중단으로 끝난 뒤 읽힌 새 취소 | 처음 정한 기한 그대로(§29.6) |

**시각의 검사.** 기한을 세는 여섯 상태(`이행중단`, `발송처리완료`, `취소완료`, `취소거부됨`, `고객철회됨`, `출고후취소확인`)의 `occurred_at`은 앞날일 수 없고(`state_events_check1`), `orders.ordered_at`보다 하루 넘게 이를 수 없다. 하루를 두는 것은 판매처의 시각이 초나 날짜까지만 올 수 있어서다. `infinity`와 `-infinity`도 이 둘에 걸린다. 하루 안에서 틀린 시각은 DB가 모른다.

§26.3의 3번 경로(확인 시각을 적지 않고 처음 본 시각으로 끝내기)는 없앴다. `collection_confirmation`은 `cancel_confirmed_at`과 같은 시각만 받는다.

### 29.6 이행중단 뒤에 읽힌 새 취소

`so_cancel_after_stop`이 참인 취소는 기한과 기록 파기에서 뺀다. TRN-CAN-43으로 닫혔거나, 원 이행이 이행중단으로 끝난 주문의 `감지됨`이다. TRN-CAN-44가 있든 없든 같다. 이행중단과 함께 `감지됨`을 남길 수 없으므로, 이행중단인 주문의 `감지됨`은 모두 그 뒤에 읽힌 것이다.

- 열려 있어도, 닫혀도 `mask_due_at`·`retention_base_at`·`record_purge_due_at`·`retention_basis`가 처음 값 그대로다. 이미 가린 정보도 되살아나지 않는다.
- 다른 열린 클레임(반품, 교환, `출고됨`인 취소)이 있으면 전과 같이 가리지 않고 파기하지 않는다.
- 이행중단인 주문에 앞의 취소가 열려 있으면(반송 처리 전) 새 취소를 열지 않는다. "앞의 취소가 열려 있으면 그 기록에 이어야 함"(23514).
- 발송으로 끝난 뒤 가린 주문의 새 취소는 TRN-CAN-42로 간다. 가린 정보와 5년의 시작은 그대로다. 취소가 열려 있는 동안 5년이 되면 파기하지 않고, 끝난 뒤에 파기한다.

이 판정을 읽는 함수는 넷이다: `so_refresh_order_retention`, `so_recipient_retention_guard`, `so_purge_pii`, `so_purge_record_primitive`. **앞의 둘은 함께 고친다.** 하나만 고치면 가린 뒤 받는 사람을 다시 적는 저장이 23514가 된다.

클레임을 닫는 UPDATE 바로 뒤에는 사건이 아직 없어 기한이 잠시 다르게 보인다. commit의 지연 검사가 다시 센다. 같은 transaction에서 이 값을 읽어 쓰지 않는다.

**확인 필요를 만들지 않은 취소 찾기.** 판매처에서 다시 조회해 TRN-CAN-43으로 닫거나 TRN-CAN-44와 할 일을 저장한다. 저장하기 전까지 대표에게 보이지 않으므로 서버가 수집마다 본다.

<!-- sql:find-unread-cancel -->
```sql
SELECT c.seller_id, c.id AS claim_id, c.order_item_id, c.observed_at
FROM claims c
WHERE c.cancel_state = '감지됨'
 AND EXISTS (SELECT 1 FROM fulfillment_runs f WHERE f.seller_id = c.seller_id AND f.order_item_id = c.order_item_id AND f.kind = 'primary' AND f.stopped_at IS NOT NULL)
 AND NOT EXISTS (SELECT 1 FROM state_events e WHERE e.seller_id = c.seller_id AND e.claim_id = c.id AND e.transition_id = 'TRN-CAN-44')
ORDER BY c.seller_id, c.id
```

### 29.7 같은 번호의 다음 취소: 회차

판매처가 철회되거나 거부된 취소와 같은 번호로 다시 알려도 앞의 기록을 고치지 않고 새 줄을 연다. `claims.claim_round`가 가른다. 기본값은 1이고 있던 줄은 모두 1이다. 판매처의 묶음 번호인 `external_claim_group_id`는 쓰지 않는다.

- UNIQUE는 `(seller_id, sales_source_id, external_claim_key, order_item_id, kind, claim_round)`다.
- 취소의 2회차부터는 바로 앞 회차가 `고객철회됨`이나 `취소거부됨`으로 끝나 있어야 한다. 열려 있거나 `취소완료`·`출고후취소확인`이면 거부한다. 회차를 건너뛸 수 없다. 반품·교환도 같은 번호의 회차를 쓰며 새로 열 조건은 §33.3을 따른다.
- 판매처, 번호, 종류, 회차는 만든 뒤 바꿀 수 없다. 상품주문은 전부터 바꿀 수 없다.

**잠금.** 회차를 읽는 `so_claim_round_guard`(`ab_claim_round`)는 상품주문 행을 직접 `FOR UPDATE`로 잠근 뒤에 읽는다(T277-256). 전에는 이름이 앞서 먼저 도는 `aa_claim_retention_lock`의 잠금에 기댔다. 이제 그 trigger를 끄거나, 잠그지 않게 하거나, 이름 순서를 바꿔도 결과가 같다. **앞 회차 줄은 잠그지 않는다.** 닫는 UPDATE는 클레임 줄을 먼저 잡고 상품주문을 기다리므로 서로 기다리게 된다.

| 두 세션 | 상품주문 잠금만(지금) | 앞 회차 줄도 `FOR UPDATE` |
| --- | --- | --- |
| 수집이 상품주문을 쥐고 2회차를 넣는데 다른 세션이 1회차를 닫음(클레임부터) | 2회차 23514, 닫기는 저장 | 닫기가 40P01 |
| 같은 경우, 닫는 쪽도 상품주문부터 | 2회차 23514, 닫기는 저장 | 같음 |
| 1회차를 닫는 commit이 먼저 | 2회차가 기다렸다가 저장 | 같음 |
| 동시에 2회차 둘 | 하나만 저장, 둘째 23505 | 같음 |

REPEATABLE READ에서는 뒤의 두 경우의 나중 쪽이 40001이다. 어느 경우에도 2회차가 둘 남거나 앞 회차가 열린 채 2회차가 저장되지 않는다.

### 29.8 이미 있는 자료

migration은 있던 행을 고치지 않고 어긋난 행이 있어도 지나간다. 어긋난 행의 다른 열을 바꾸는 저장도 막지 않는다. 취소를 저장하는 서버가 없어 0건으로 보지만 운영 DB를 본 것은 아니다. **적용하기 전에 아래 조회를 `sellerorder_owner`로 돌린다. 0건이 아니면 적용을 멈추고 오너에게 묻는다.**

<!-- sql:find-cancel-mismatch -->
```sql
SELECT x.why, x.seller_id, x.order_item_id FROM (
 SELECT '이행이 끝나지 않았는데 반송 처리로 닫힘' AS why, c.seller_id, c.order_item_id
 FROM claims c WHERE c.cancel_state = '출고후취소확인'
  AND NOT EXISTS (SELECT 1 FROM fulfillment_runs f WHERE f.seller_id = c.seller_id AND f.order_item_id = c.order_item_id AND f.kind = 'primary' AND num_nonnulls(f.dispatched_confirmed_at, f.stopped_at) = 1)
 UNION ALL
 SELECT '모두 끝났는데 가림 기한이 없음', r.seller_id, r.order_item_id
 FROM order_recipients r WHERE r.mask_due_at IS NULL
  AND EXISTS (SELECT 1 FROM fulfillment_runs f WHERE f.seller_id = r.seller_id AND f.order_item_id = r.order_item_id)
  AND NOT EXISTS (SELECT 1 FROM fulfillment_runs f WHERE f.seller_id = r.seller_id AND f.order_item_id = r.order_item_id AND num_nonnulls(f.dispatched_confirmed_at, f.stopped_at) = 0)
  AND NOT EXISTS (SELECT 1 FROM claims c WHERE c.seller_id = r.seller_id AND c.order_item_id = r.order_item_id AND c.closed_at IS NULL)
 UNION ALL
 SELECT '확인한 시각 없이 수집 시각으로 끝남', f.seller_id, f.order_item_id
 FROM fulfillment_runs f JOIN order_items i ON i.seller_id = f.seller_id AND i.id = f.order_item_id
 JOIN state_events e ON e.seller_id = f.seller_id AND e.fulfillment_id = f.id AND e.to_state = '이행중단'
 WHERE e.terminal_time_source = 'collection_confirmation' AND i.cancel_confirmed_at IS DISTINCT FROM e.occurred_at
 UNION ALL
 SELECT '이행중단인데 감지됨인 취소가 남음', c.seller_id, c.order_item_id
 FROM claims c WHERE c.cancel_state = '감지됨'
  AND EXISTS (SELECT 1 FROM fulfillment_runs f WHERE f.seller_id = c.seller_id AND f.order_item_id = c.order_item_id AND f.kind = 'primary' AND f.stopped_at IS NOT NULL)
 UNION ALL
 SELECT '주문보다 하루 넘게 일찍 끝남', i.seller_id, i.id
 FROM order_items i JOIN orders o ON o.seller_id = i.seller_id AND o.id = i.order_id
 WHERE EXISTS (SELECT 1 FROM fulfillment_runs f WHERE f.seller_id = i.seller_id AND f.order_item_id = i.id AND coalesce(f.dispatched_confirmed_at, f.stopped_at) < o.ordered_at - interval '1 day')
  OR EXISTS (SELECT 1 FROM claims c WHERE c.seller_id = i.seller_id AND c.order_item_id = i.id AND c.closed_at < o.ordered_at - interval '1 day')
) x ORDER BY 1, 2, 3
```

넷째 줄의 행은 이행중단과 함께 남은 것인지 뒤에 읽힌 것인지 가를 수 없다. 이 판을 적용하면 다음 계산부터 기한에서 빠져 이행중단부터 30일이 된다. 셋째 줄은 확인한 시각을 이행중단 뒤에 NULL로 바로잡은 정상 자료도 나온다.

### 29.9 두 세션

클레임, 이행, 확인 시각을 쓰는 저장은 모두 상품주문 행을 먼저 잠그므로 한 상품주문의 저장은 차례로 된다. 새 검사는 새 잠금을 잡지 않는다. 짝 여덟 개를 commit 순서와 격리 수준을 바꿔 54번 돌렸고 40P01은 없었다. **서버가 잠그는 차례는 상품주문 → 클레임·이행이다.** 클레임을 먼저 고친 뒤 상품주문을 고치는 두 세션은 전부터 서로 기다릴 수 있다.

| 짝 | 나중에 commit하는 쪽(READ COMMITTED) |
| --- | --- |
| 취소 감지 ↔ TRN-ORD-18 | ORD-18이 나중이면 23514. 감지가 나중이면 둘 다 저장되고 서버가 발주보류(TRN-ORD-05)로 이어 간다 |
| 취소 감지 ↔ 송장 받기(TRN-ORD-10) | 둘 다 저장. TRN-CAN-42로 이어 간다 |
| TRN-CAN-03 ↔ 송장 받기(TRN-ORD-10) | TRN-CAN-03이 나중이면 23514이고 취소는 `감지됨`에 남는다. 다시 읽어 TRN-CAN-42로 이어 간다. 송장이 나중이면 둘 다 저장 |
| 취소 감지 ↔ TRN-ORD-19 | 이행중단이 나중이면 23514. 감지가 나중이면 이행중단 뒤의 새 취소이고 기한이 그대로다 |
| TRN-CAN-38 ↔ TRN-ORD-24 | 둘 다 저장. 기한은 늦은 쪽부터 |
| TRN-CAN-38 ↔ TRN-ORD-31 | 나중 쪽 23514 |
| 같은 취소를 두 번 읽은 수집 | 한 줄만 남고 나중 쪽 23505 |

REPEATABLE READ에서는 나중 쪽이 모두 40001이다. 클레임을 넣을 때 `so_refresh_order_retention`이 상품주문 행을 실제로 고치므로, 취소가 commit되기 전의 snapshot을 가진 이행중단이 그 취소를 못 보고 지나가지 못한다. **이 UPDATE를 없애는 변경은 이 보장을 깬다.**

### 29.10 서버가 지킬 것

- (T277-218) 판매처의 취소는 번호로 **마지막 회차**를 찾아 잇는다. 앞 회차가 철회나 거부로 끝났을 때만 `claim_round`를 1 올려 새로 넣는다.
- (T277-218) 2회차가 23514나 40001로 거부되면 그 취소는 아직 저장되지 않은 것이다. 마지막 회차를 다시 읽어 저장하고, 저장하기 전에는 수집 위치를 넘기지 않는다.
- 발주서를 보내는 중이면 취소를 저장만 한다(§31.8).
- 송장을 받은 주문의 새 취소에는 TRN-CAN-03·20·23을 쓰지 않고 TRN-CAN-42를 쓴다. 품절이면 TRN-CAN-39·40을 쓴다. DB도 앞의 셋을 거부한다(§29.1).
- 취소 완료를 확인하면 상품주문의 `cancel_confirmed_at`, TRN-CAN-42, TRN-ORD-31·43·44를 한 transaction에 저장한다. `송장반영중`이면 결과를 저장한 다음에 이행중단을 저장한다.
- 이행중단으로 끝난 주문의 새 취소는 저장한 뒤 다시 조회해 TRN-CAN-43이나 TRN-CAN-44로 잇는다. 빠진 것은 §29.6의 조회로 찾는다.
- 이행중단을 저장하기 전에 그 상품주문의 열린 취소를 읽어 함께 끝낸다.
- 품절과 취소 승인은 종류가 다른 할 일이라 DB가 1건으로 막지 않는다. 한 transaction에서 하나를 닫고 하나를 연다(§19.29.1).
- TRN-CAN-31은 사건으로 저장하지 않는다. 감지 시각은 `claims.observed_at`에 있고 "묻는 중"은 계산한다.

### 29.11 적용과 되돌리기

적용은 `order_items`, `claims`, `state_events`를 이 차례로 잠근다(`claims`는 읽기도 멈춘다). `lock_timeout`은 5초이고 실패하면 적용된 것 없이 되돌아간다. 새 열의 기본값은 표를 다시 쓰지 않는다. UNIQUE를 다시 만드느라 `claims`를 한 번 읽는다. 앱보다 먼저 적용한다. 지금 서버는 `claim_round`를 몰라도 1회차로 저장한다.

down은 새 전이의 사건이 하나라도 있거나 2회차가 하나라도 있으면 55000으로 거부한다. 없으면 함수 일곱 개의 직전 본문과 직전 UNIQUE로 돌아간다. 이 판의 규칙으로 저장된 다른 자료는 직전 판도 받던 것이라 그대로 둔다. TRN-ORD-19와 함께 끝난 취소는 TRN-CAN-09나 40을 거치므로, 40이 있으면 거부된다. 운영 DB에는 적용하지 않았다.

### 29.12 시험과 잰 것

| 시험 | 보는 것 |
| --- | --- |
| `verify-cancel-close.ts` (CC01~05) | 전이 목록, 조합 765칸, 짝, 품절과 송장 뒤의 묻기 거부, IMMEDIATE로 당긴 길, 품절 이력과 재발송. 변이 120종 |
| `verify-cancel-close-retention.ts` (CC06~11) | 가림 기한과 실제 가리기, 시각, 이행중단 뒤의 새 취소, 5년 파기, 회차 |
| `verify-cancel-close-concurrency.ts` (CR01~04) | 두 세션, 회차의 잠금 변이 |
| `verify-cancel-close-upgrade.ts` (CU01~05, `db:verify:migrations`) | 어긋난 자료가 있는 적용, 함수의 권한과 본문, 되돌리기와 거부 |

- **상품 하나의 주문 1,500건을 옮기는 저장**(`node scripts/measure-supplier-switch.ts 1500 5 1500 지금`): `COMMIT` 한 문장의 중앙값 2.85초(2.50~3.88, 5번). 기준은 5초다. 다른 프로그램이 함께 돌던 부하 26~32에서 쟀다. 그 가운데 `so_refresh_order_retention`은 3,000번에 0.56초다. 이 저장에는 취소가 없어 새 trigger `cancel_fulfillment_claim`과 `cancel_fulfillment_confirmed`는 돌지 않는다.
- **새 조회의 실행 계획**: 상품주문·이행·발주 줄·클레임을 2만 건씩, 사건을 8만 건 쌓고 `auto_explain`으로 함수 안의 문장까지 봤다(TRN-CAN-03·40·43, TRN-ORD-18·19). 새 함수가 읽는 클레임·이행·사건·발주 줄은 모두 색인을 탔다. 통째로 훑은 표는 이 자료에서 몇 줄뿐인 `orders`·`sellers`·`sales_sources`·`sale_options`·`order_recipients`뿐이고, 가장 오래 걸린 문장이 1.3ms다. 새 색인은 회차의 UNIQUE 하나뿐이다.
- 그 뒤 더한 품절·송장 뒤의 묻기 거부(§29.1)는 공급처를 바꿔 옮기는 저장이 지나지 않는 전이에만 돌아 1,500건을 다시 재지 않았다.

### 29.13 남은 것

- 보내는 중인 차수의 TRN-CAN-03·20·23과 발주를 보낸 뒤의 TRN-CAN-02는 이 판에서 저장됐다. T277-256부터 거부한다(§31).
- **T277-253(끝남, §32):** 회수·교환의 전이. 원 이행이 발송으로 끝나고 재발송이 앞에서 이행중단으로 끝난 주문의 새 취소는 TRN-CAN-42로만 간다. 이 판에서 저장되던 TRN-CAN-01·02·03·20·23과 09의 `취소완료`는 거부로 바뀌었다(§32.6). 반품·교환의 회차는 T277-304다.
- **T277-144:** TRN-ORD-40과 품절 이력의 시험 둘(§29.4).
- 서버 구현은 이 판에 없다. §29.10은 시험하지 않았다.

## 30. 새 홈 조회 값을 홈 스냅샷에 고정하기 (T277-259)

새 홈 조회 계약(API.md §21, T277-227·T277-251)의 값 가운데 쪽을 넘기는 사이 달라질 수 있는 것을 한 스냅샷에 고정한다. 테이블 모양과 격리 PG17 시험까지다. 값을 넣고 읽는 서버는 T277-228, 이행 상태를 옮기는 서버는 각 작업이 맡는다.

### 30.1 나누는 기준

이미 고정된 줄, 급함, 기한(`due_at`)과 어긋날 수 있으면 고정한다. 원천이 고칠 수 없는 행이거나 응답이 자기 시각을 따로 가지면 읽을 때 읽는다. 원천이 아직 없으면 자리만 두거나 뒤 작업에 맡긴다.

| 값 | 나눔 | 원천과 까닭 |
| --- | --- | --- |
| 배지, 기한의 종류와 날짜만인지, 빠진 칸, 주문한 날 | 고정 | 예외, 이행, 클레임, 연결, 옵션, `orders.ordered_at`. 묶음과 `due_at`이 고정이라 이것만 지금 값이면 어긋난다 |
| 공급처 답의 상태·결과·시각 | 고정 | `supplier_replies`, 이행과 클레임의 전이 |
| 공급처 답의 `reasonCode`·`reasonText` | 뒤 작업 | 까닭을 담을 자리가 없다. T277-267이 답의 ID와 함께 더한다. 그때까지 null |
| 클레임 구분·상태·나갔는지 | 고정 | `claims.kind`, `cancel_state`, `return_state`, 이행의 상태 |
| 기다리는 주문 수, 가장 이른 발송 기한 | 고정 | `order_items`, `fulfillment_runs`, `claims`. `due_at`과 같은 주문에서 나온다 |
| 상세의 공급처, 마지막으로 읽은 시각 | 고정 | `purchase_orders`·`fulfillment_runs`의 공급처, `collection_checkpoints.last_success_at` |
| 클레임 할 일의 종류와 클레임 | 고정 | 전이 뒤에는 같은 상태에 여러 할 일이 들어 상태만으로 다시 만들 수 없다 |
| 판매처에서 이미 발송 처리됨 | 자리만 | 원천은 §36이 만들었다. 적는 서버(T277-243)가 들어올 때까지 NULL |
| 교환 재발송의 상태 | 고정 | `stopped`의 원천은 T277-253이 만들었다. 셈에 넣는 것은 서버다(§30.3) |
| 연결 확인의 까닭 | 고정 | 판매 줄의 관측과 연결의 변화 |
| 송장과 그 주문의 판 | 고정 | `shipments`, `order_items.mutation_revision`. 둘이 다른 때의 값이면 낡은 화면의 저장을 거절하지 못한다 |
| 재고 품절의 원인 `stockCauses` | 고정, 원천은 T277-126·155 | 예외의 `kind`는 고칠 수 있어 예외 ID로 뒤에 읽지 않는다 |
| 추천 수량 | 뒤 작업 | T277-126 |
| 거래처 상품 `supplyLink` 전체(`connectionId`, `linkId`, `quantityMultiplier`, `changes`, `unlinkedAt`, `unlinkedBy`, `requestedAt`) | 뒤 작업 | T277-155. 공급 상품 연결 표가 없다. 무엇을 고정할지도 그 작업이 정한다. 그때까지 `supplyLink`는 null |
| 송장 확인의 까닭 `trackingIssue.reason`과 겹친 주문 `duplicates` | 읽을 때, 한 번에 | 고정된 `shipment_id`의 번호, 택배사, `validation_result`. 셋 다 고칠 수 없다. 겹침은 다른 주문의 송장이 바뀌면 풀리므로 두 값을 같은 조회에서 정한다(§30.7) |
| 송장을 고칠 쪽 `trackingIssue.sentBy` | 읽을 때 | 고정된 `detail_supplier_id`의 `suppliers.kind`와 거래 연결. 이 값에서 나온 고정 열이 없어 어긋나지 않는다(§30.7) |
| 연결 확인의 `productName`·`optionName`의 `now` | 연결 줄이 대상이면 고정, 아니면 읽을 때 | `mapping_group`은 이미 있는 `listing_product_name`, `option_name`. 다른 대상은 근거 `listing_ids`의 판매 줄(§30.7) |
| 연결 확인의 `productName`·`optionName`의 `before` | 뒤 작업 | 마지막으로 연결을 확인한 때의 이름을 담는 자리가 없다. T277-272가 만든다. 그때까지 null |
| 이번 발주에서 빠진 주문 | 고정 | 새 주문과 전이마다 바뀐다. 까닭마다의 원천은 §30.5 |
| 클레임 기한이 날짜만인지 | 고정, 원천 열도 새로 | `claims.deadline_date_only`(§30.6) |
| 연결되지 않은 클레임의 판매처 이름 | 고정 | 다시 수집하면 이름이 바뀐다 |
| 발주 요약의 가장 이른 다음 발주 `HomeDispatchPage.nextDispatch` | 홈 root에 고정 | `next_dispatch_state`, `next_dispatch_at`, `next_dispatch_reason`. 응답의 `asOf`는 root의 `as_of`다(§30.7) |
| 발주서 빈칸 할 일의 다음 발주 `detail.nextDispatch` | 읽을 때 계산 | 위와 다른 값이다. 고정된 대상 상품주문 하나의 옵션 → 상품 → 공급처 일정으로 구한다(§30.7) |
| 주문번호, 양식의 빈 칸 이름, 송장을 올린 시각, 연결됐던 상품의 이름, 판매처 목록, 묶음별 건수 | 읽을 때 | 고정된 대상·근거로 읽거나 스냅샷 안에서 센다 |
| 검수 결과와 사진 장수 | 뒤 작업 | T277-17 |

### 30.2 바뀐 것

| 표 | 더한 것 |
| --- | --- |
| `claims` | `deadline_date_only`, 처음 저장한 시각(`created_at`)의 보호 |
| `read_snapshot_tasks` | 열 24개, `relation='unlinked_claim'`. T277-286이 6개를 더했다(§30.11) |
| `read_snapshots` | `excluded_order_count` |
| `read_snapshot_excluded_orders` | 새 표. 이번 발주에서 빠진 주문 |

받는 사람, 전화, 주소, 고객이 쓴 글(취소·반품 사유 포함), 칸에 적은 값은 어디에도 넣지 않는다. 열 목록을 시험(`verify-home-snapshot-facts.ts` HF08)에 적어 두었으므로 열을 더하면 개인정보인지 다시 보고 목록에도 적는다. HF08은 T277-259의 판까지만 보므로 T277-286이 더한 열은 `verify-claim-followup.ts` CF05에 적었다.

### 30.3 할 일의 새 열

`facts_version`은 이 열들을 아는 서버가 1을 넣는다. NULL이면 옛 서버의 행이고 아래 열과 §30.11의 열도 모두 NULL이어야 한다(`read_snapshot_task_facts_known`). **NULL은 어디서나 "없음"이 아니라 "모름, 또는 이 줄이 가질 수 없는 값"이다.** 다른 뜻이면 표에 적었다.

| 열 | 값 | NULL과 DB가 막는 것 |
| --- | --- | --- |
| `badge_kind` | 계약의 21개 | 목록만 본다. 배지, 기한, 급함의 조합은 서버가 지킨다 |
| `deadline_kind`, `due_date_only` | 5개, 참거짓 | `due_at`이 없거나 무한대면 거부. 참이면 KST 23:59:59.999이고 거짓이면 그 값이 아니어야 한다 |
| `missing_fields` | `supplier`, `order_time`, `item_name`, `sku` | 이 순서로 한 번씩만. 빈 배열 거부 |
| `ordered_at` | 유한한 시각 | `order_item` 대상에만 |
| `claim_type`, `claim_state`, `claim_shipped` | 구분, 그 구분의 상태, 참거짓 | `claim_type`의 NULL은 클레임이 아님. 나머지는 모름 |
| `supplier_answer_state` | `before_order`, `self_ship`, `needs_delivery`, `waiting`, `answered`, `not_asked` | `not_asked`는 물은 적이 없음을 확인한 것 |
| `supplier_answer_result`, `supplier_answered_at` | 결과 셋, 시각 | `answered`일 때만 있다. 그때의 NULL은 모름 |
| `detail_supplier_id` | 공급처 | 기존 `supplier_id`는 고유 키에 들어 있어 넓히지 않았다. 돌려보내기에서는 돌아온 물건이 있는 원래 공급처이고, NULL일 때 직접 출고인지는 `send_back_self_ship`이 가른다(§30.11). 교환의 `claim_check`에서는 재발송을 보낸 공급처이고 직접 출고의 두 값과 함께 있으면 거부한다(§30.13) |
| `waiting_order_count`, `earliest_shipping_due_at` | 0 이상, 시각 | 수 0은 확인된 0건이고 기한을 가질 수 없다. 수가 1 이상인데 기한이 NULL이면 아는 기한이 없음. 시각의 형식은 §27.8 |
| `last_collected_at` | 시각 | **한 번도 성공하지 않음**(`facts_version=1`인 수집 할 일) |
| `claim_task` | 8개와 §30.11의 2개 | 클레임일 때만 |
| `claim_id` | 클레임 | 대상이 클레임이면 늘 NULL이고 `target_id`를 읽는다. 대상이 상품주문인 `canceled_shipment`에서 NULL은 모름이며 서버는 그 할 일을 확인하지 못한 것으로 다룬다. 다른 주문의 클레임은 거부 |
| `marketplace_dispatched` | 참거짓 | `already_shipped`에만 |
| `replacement_state` | `none`, `stopped`, `shipped`, `self_ship_shipped`, `self_ship_tracking_pending` | 교환의 `claim_check`에만. NULL은 모름. 뒤의 둘은 직접 출고이고 `detail_supplier_id`가 NULL이어야 한다(§30.13) |
| `connection_check_reason` | 4개 | `connection_check` 배지에만 |
| `shipment_id`, `order_revision` | 송장, 그 주문의 판 | 둘이 함께 있거나 함께 없다. 그 주문의 이행에 달린, **고쳐지지 않은**(`superseded_at IS NULL`) 송장이고 판이 스냅샷이 본 `mutation_revision`과 같아야 한다. 고쳐진 옛 송장을 지금의 판과 함께 넣으면 23514 |
| `stock_causes` | `own`, `trading_partner` | `inventory_out_of_stock`에만. 이 순서로 한 번씩만 |

- **재고 품절**(R401): 급하거나 `due_at`이 있으면 `stock_causes`에 `trading_partner`가 있어야 한다. 원인을 모르면 둘 다 거부한다. 읽기 판정한(`derived_on_read`) 급한 재고 줄을 막는 `read_snapshot_tasks_catalog_target`은 그대로다. 재고 품절은 예외 행이 근거라 이 제약에 걸리지 않고, 풀면 근거 없는 급한 줄이 들어온다. T277-155는 거래처 품절의 예외를 근거로 저장한다.
- 원인이 근거 예외의 종류(`stock_out`은 `own`, `supply_out_of_stock`은 `trading_partner`)와 같은지는 **DB가 아직 보지 못한다.** 판매 옵션을 원인으로 갖는 예외를 `so_relational_guard`가 거부하기 때문이다. T277-126·155가 그 예외를 열 때 이 대조를 더해야 한다.
- **교환 재발송의 상태**를 정하는 법: `claims.replacement_run_id`가 NULL이거나 그 이행이 `신규`·`매칭필요`·`발주대기`면 `none`, 공급처에 보낸 것이 확인된 상태(`발주전송됨` 이후)면 `shipped`다. 그 이행이 직접 출고면 `shipped`를 저장하지 않고 다음 항목을 따른다. 보냈는지 확인하는 중이면 NULL이다. 우리가 멈춘 것(`stopped`)은 그 이행이 `발주보류`이고 그 클레임의 `exchange_outcome`이 있는 것이다(§32.3). `exchange_outcome`이 없는 `발주보류`는 다른 클레임이 까닭이거나 까닭을 모르는 것이므로 NULL이다.
- **직접 출고 재발송의 홈 스냅샷**(R484). `claims.replacement_run_id`가 가리키는 이행을 위에서 `shipped`로 판정했고 그 이행이 직접 출고일 때다. **저장은 열렸고(T277-375, §30.13) 내는 서버는 T277-370이다.**
  - T277-370 서버가 켜지기 전(지금, [PR #367](https://github.com/tom783/sellerOrder/pull/367)): `read_snapshot_tasks.replacement_state`에 NULL(모름)을 저장한다. 상세는 `detail.replacement=null`을 내고 `detail.supplier`를 생략한다.
  - 켜진 뒤: 이행이 `공급사확인`이면 `self_ship_tracking_pending`, `송장수령`·`송장오류`·`발송처리완료`면 `self_ship_shipped`를 저장한다. 생기지 않아야 하는 `송장반영중`·`반영확인필요`를 읽어도 `self_ship_shipped`다(API.md §23의 표). 어느 쪽도 `detail_supplier_id`는 NULL이다. 가를 근거가 없으면 그대로 NULL이다.
  - 직접 출고의 판정은 켜기 전과 뒤가 같다. 해당 이행의 발주서가 있으면 그 발주서의 `channel_snapshot='self'`, 없으면 해당 이행의 공급처 `suppliers.kind='self'`로 직접 출고를 판정한다. 그 이행의 발주서가 여럿이면 취소된 발주서를 빼고, 끝나지 않은 발주 줄이 있는 것을 먼저, 없으면 줄이 가장 나중에 끝난 것을 본다(`packages/server/src/read-home.ts`의 `lineByRun`). `none`·`stopped`와 직접 출고가 아닌 `shipped`는 위 판정을 따른다.
- **클레임의 구분과 상태는 원천과 견준다.** 넣은 값이 그 클레임의 `kind`, 상태와 다르면 거부한다. 서버와 DB가 같은 스냅샷을 읽으므로 어긋나면 서버의 잘못이다.
- `claim_task`의 목록은 T277-251의 계약(PR #293, 병합 `50575fb`)과 같다. T277-168의 계약이 더한 "다시 보내 달라고 알리기"와 "돌려보내기"는 T277-286이 더했다(§30.11). 이미 있는 행이 넓힌 목록에 모두 들기 때문에 검증이 실패하지 않는다. 되돌리면 두 값이 든 홈 스냅샷을 통째로 지우므로 만료되기를 기다리지 않는다.
- 원천을 견주는 검사는 새 trigger `read_snapshot_task_facts`가 한다. 대상이 클레임이거나 `claim_id`나 `shipment_id`가 있을 때만 돈다. `so_read_snapshot_guard`는 고치지 않았다.

**연결되지 않은 클레임**(`relation='unlinked_claim'`). 대상은 `claim`, 구분은 `클레임`이고 걸린 상품은 비어 있다. 판매처와 이름 네 열(`listing_source_id`, `listing_external_product_id`, `listing_product_name`, `option_name`)은 서버가 넣어도 DB가 원천으로 덮는다. 판매 줄의 지금 연결도 있고 주문의 옵션(`order_items.sale_option_id`)도 있으면 거부한다. 둘 가운데 하나라도 없으면 받는다. 서버(`read-home.ts`)는 **주문의 옵션이 비었는지**로 가르기 때문이다. 옵션이 있는 주문의 클레임은 서버가 상품의 할 일로 넣는다.

**상품을 정하는 두 근거.** 판매 줄의 지금 연결(`mapping_rules`)과 주문에 적힌 옵션은 다를 수 있다. DB 함수 가운데 `order_items.sale_option_id`를 고치는 것은 없고, 서버가 고칠 때도 아직 보내지 않은 주문만 고친다(§27.6.1, TRN-ORD-03·35·36·46·47·48).

| 주문 | 연결을 만들거나 바꾸거나 끊은 뒤 주문의 옵션 |
| --- | --- |
| 연결하기 전에 판매처에서 끝남(TRN-ORD-34·50) | 비어 있는 채다. 나중에 연결해도 채우지 않는다 |
| 연결된 뒤 끝남, 이미 발주함 | 옛 옵션 그대로다 |
| `발주보류`(취소 확인, 교환) | 보통은 새 옵션으로 바뀌거나 비워진다. **두는 주문**(이미 나갔을 수 있는 차수에서 빠진 주문, 파일을 받은 차수의 주문, 내 상품을 바로 고른 주문, 교환 재발송)은 옛 옵션 그대로다 |
| `발주대기` | 보통은 새 옵션으로 바뀌거나 비워진다. 위와 같은 **두는 주문**은 옛 옵션 그대로다 |
| `매칭필요`로 기다림 | 비어 있다. 연결하면 채워진다. 반품·교환이 들어온 원 주문은 발주대기로 가지 않아 비어 있을 수 있다 |

### 30.4 이번 발주에서 빠진 주문

`read_snapshots.excluded_order_count`가 확인했는지를 나타낸다. **NULL은 확인하지 못함이고 빠진 주문 행을 넣을 수 없다. 0은 확인된 0건이다.** 값이 있으면 commit 때 행 수와 같아야 한다. 넘치는 행은 넣는 문장에서 바로 거부하므로 `SET CONSTRAINTS IMMEDIATE`로 검사를 먼저 돌려도 우회하지 못한다.

`read_snapshot_excluded_orders`는 상품주문마다 한 행이고 까닭은 하나다. 화면의 줄은 서버가 까닭, 상품(또는 연결 줄), 빠진 칸으로 묶는다.

| 열 | 뜻과 DB가 막는 것 |
| --- | --- |
| `reason` | 계약의 열네 값 가운데 열둘. 원천이 없는 것도 자리는 받는다. `ship_check`와 `recipient_unavailable`은 T277-376이 열 때까지 거부한다(§30.12) |
| `batch_id`, `scheduled_at` | 그 주문이 들었던 차수. NULL이면 발주서에 든 적 없음. 시각은 비우면 DB가 채우고 다르면 거부한다. 예정일이 내일 이후면 거부 |
| `ended_confirmed_at` | 끝난 두 까닭(`marketplace_canceled`, `marketplace_shipped`)에만 있고 오늘이어야 한다. 이때 `task_state`는 `none` |
| `product_id` | 이 스냅샷의 상품. NULL이면 상품을 모르는 주문이고 이름 네 열을 DB가 채운다. 어느 상품을 받는지는 아래 표. `quantity_unknown`, `missing_supplier`, `supply_*` 셋, `template_required_empty`는 상품이 있어야 한다 |
| `missing_columns` | `template_required_empty`에만. 칸 **이름**만 두고 값은 두지 않는다. 빈 배열, 빈 이름, 겹친 이름 거부. 순서는 서버가 넣은 칸의 위치 순서 그대로다. 머리글이 비면 서버가 `열 {position}`을 넣는다 |
| `task_state`, `task_id` | `available`, `none`, `uncollected`. `task_id`는 `available`일 때만 있고 같은 스냅샷의 할 일이다. `quantity_unknown`은 `none`을 거부한다 |

**`product_id`로 받는 값.** `mapping_required`가 아니면 서버는 **주문의 옵션을 먼저** 쓴다. 옵션이 있으면 그 상품을 넣고, 비어 있으면 지금 연결을 본다. 그 주문이 실제로 내보낼 물건은 주문의 옵션이 정하기 때문이다. DB는 서버가 고른 값이 근거와 맞는지만 보고 어긋나면 23514다. 한 행이 거부되면 그 판매자의 홈 저장 전체가 실패한다.

| 까닭 | 상품이 있을 때 | NULL일 때 |
| --- | --- | --- |
| `marketplace_canceled`, `marketplace_shipped`, `cancel_requested`, `exchange_check` | 지금 연결의 상품이거나 주문의 옵션 상품 | 지금 연결이 없거나 주문의 옵션이 없음 |
| `recheck_failed` | 위와 같음 | 지금 연결이 없음 |
| `quantity_unknown`, `missing_supplier`, `supply_*` 셋, `template_required_empty` | 위와 같음 | 받지 않음 |
| `mapping_required` | 지금 연결의 상품 | 지금 연결이 없음 |

- **`mapping_required`만 지금 연결을 본다.** 나머지 까닭은 모두 주문의 옵션 상품도 받는다. 까닭을 더할 때도 이 규칙이 저절로 적용된다. 연결이 있는데 NULL을 받는 것은 이름을 적은 네 까닭뿐이다.
- **기다리는 주문에도 옛 옵션이 남는다.** 까닭을 모르는 `전달실패`에서 빼서(TRN-PO-39) 다음 발주에 실린 주문은 연결을 바꾸거나 끊어도 둔다(§27.6.1, `verify-supplier-switch.ts` SW01). 그 주문이 재조회 실패나 양식 빈칸으로 빠지면 서버는 옛 옵션의 상품을 넣는다.
- **까닭도 같은 옵션으로 정한다(DB가 보지 못하는 서버의 의무).** `missing_supplier`와 `supply_*`는 `product_id`를 정한 그 옵션의 공급처와 연결로 판정한다. 상품은 옛 옵션인데 까닭은 새 연결로 정하면 화면의 한 줄이 서로 맞지 않는다.
- 판매 줄이 없는 직접 주문은 주문의 옵션이 곧 지금 연결이다.

- **"오늘"과 "내일 이후"는 지금이 아니라 그 스냅샷 `as_of`의 한국 날짜로 본다.** 자정을 넘겨 만드는 스냅샷도 한 날짜로 판정한다.
- 여러 발주에서 빠졌으면 `batch_id`는 예정일이 오늘이거나 지난 발주 가운데 가장 늦은 것이다.
- 한 줄로 묶인 주문들의 `task_state`가 다르면 `available`이 하나라도 있을 때 그 가운데 첫 할 일, 없고 `uncollected`가 하나라도 있으면 `uncollected`, 나머지는 `none`이다.

### 30.5 빠진 주문을 판정하는 서버의 규칙

DB는 아래 규칙을 검사로 강제하지 않는다. 어느 주문을 세야 하는지는 여러 원천을 함께 봐야 하기 때문이다.

**세어야 하는 주문의 까닭을 모두 정했을 때만 수를 넣는다.** 하나라도 정하지 못하면 `excluded_order_count`를 NULL로 두고 전체를 확인하지 못한 것으로 낸다.

| 까닭 | 원천 | 지금 |
| --- | --- | --- |
| `marketplace_canceled` | `order_items.cancel_confirmed_at`이 오늘 | 적는 서버는 T277-218 |
| `marketplace_shipped` | TRN-ORD-49~52로 끝난 이행의 `dispatched_confirmed_at`이 오늘(§36.2) | 저장은 열림. 적는 서버는 T277-243 |
| `cancel_requested` | 열린 취소 클레임과 `발주보류` | 앎 |
| `exchange_check` | 재발송 이행이 `발주보류`이고 그 교환의 `claims.exchange_outcome`이 있음(§32.3) | 앎 |
| `mapping_required` | 이행 `매칭필요` | 앎 |
| `quantity_unknown` | 이행 `매칭필요`이고 주문이 `quantity_unit='listing'`, `sale_option_id` 있음, `mapping_rule_id` 없음. 연결 줄이 `재확인필요`면 `mapping_required`다(R506) | 저장은 열림(§30.12). 내는 서버는 T277-339다. 그 전에는 `mapping_required`로 세고, 공급처도 없으면 `missing_supplier`로 센다 |
| `missing_supplier` | 옵션과 상품의 공급처 | 앎 |
| `supply_connection_removed`, `supply_product_changed`, `supply_out_of_stock` | 공급 상품 연결 표가 없음 | T277-155 |
| `template_required_empty` | `po_exclusions`, `po_exclusion_template_columns` | 앎 |
| `recheck_failed` | `po_exclusions.reason='재조회 실패'` | 적는 서버는 T277-215. 풀림은 `order_items.external_observed_at > po_exclusions.checked_at`으로 알며, 그 시각을 고치는 서버는 T277-218·243 |

아직 보내지 않은 원 주문에 반품·교환이 들어왔으면 판매처에서 이미 발송된 주문이다. 수집이 TRN-ORD-49~52로 끝내고(§36.1), 끝낸 날이 오늘이면 `marketplace_shipped` 행으로 넣는다. 확인한 때는 `dispatched_confirmed_at`이고 `claims.created_at`을 대신 쓰지 않는다.

반품·교환이 들어왔는데 이행이 아직 끝나지 않은 원 주문이 있으면 수집이 덜 끝난 것이다. 다음 셋은 이미 발송된 주문으로 세지 않고 저마다의 까닭으로 본다. 나머지가 하나라도 있으면 전체를 확인하지 못한 것으로 둔다.

1. 열린 취소가 함께 있어 끝내지 못한 주문. `cancel_requested`다.
2. 받은 발주 파일에 들어 전했는지 묻는 주문(TRN-ORD-61, §36.5).
3. 판매처가 새로 만든 교환 재발송 주문(`external_order_type='EXCHANGE_REPLACEMENT'`). 반품·교환만으로는 끝내지 않는다. 이 주문에 맞는 까닭은 T277-376이 정한다.

멈춘 교환 재발송은 T277-253부터 `exchange_check` 행으로 넣는다(§32.3).

### 30.6 클레임의 처리 기한과 처음 저장한 시각

`claims.deadline_date_only`는 `deadline_at`이 날짜만 온 값인지다. NULL은 모름이고 이미 있는 행은 모두 그렇다. 값으로 짐작해 채우지 않았다. 참이면 KST 그날 23:59:59.999, 거짓이면 초 아래가 0이어야 한다(§27.8과 같은 형식). 기한이 없거나 무한대면 둘 다 거부한다.

**두 열은 늘 함께 쓴다.** 한쪽만 고치면 이렇게 된다: 시각까지 온 기한을 날짜만의 값으로 바꾸거나 기한을 지우면 23514, 같은 종류의 다른 시각으로 옮기면 저장된다. 날짜만인지를 모르는 서버가 기한을 고치려면 이 열을 NULL로 되돌려야 한다. 이 값이 바뀌면 상품주문의 판(`mutation_revision`)이 오른다.

`claims.created_at`은 §30.5의 판정이 쓰므로 보호한다. 앱이 넣은 값은 DB가 지금으로 덮고, 고치는 것은 누구든 거부한다(23514).

### 30.7 서버가 넣는 순서와 읽는 법

REPEATABLE READ에서 만든다. READ COMMITTED면 `so_read_snapshot_guard`가 25001로 거부한다. 한 스냅샷에서 읽으므로 서버가 주문을 읽은 뒤 다른 세션이 주문이나 송장을 바꾸고 commit해도 읽은 때의 송장과 판이 함께 저장되고 홈 저장은 실패하지 않는다. 새로 읽은 판을 옛 송장과 함께 넣으면 거부된다.

1. 빠진 주문과 가장 이른 다음 발주를 먼저 판정한다. root의 첫 INSERT에 `excluded_order_count`와 다음 발주 세 열을 함께 넣는다. root는 뒤에 고칠 수 없다.
2. 상품. 막힌 주문의 상품이면 보관한 상품도 넣는다.
3. 할 일(`facts_version=1`).
4. 차수와 차수의 상품주문.
5. 빠진 주문. 상품과 할 일을 가리키므로 마지막이다.

송장의 값(`carrier_code`, `tracking_number_raw`, `revision`, `observed_at`)은 고칠 수 없는 열이라 `shipment_id`로 읽어도 그때의 값이다.

**송장 확인.** `reason`과 `duplicates`는 한 조회에서 함께 정한다. 계약은 `duplicate`면 겹친 주문이 1건 이상, `format`·`carrier_mismatch`면 빈 목록, 까닭을 모르면 둘 다 null을 요구한다. 스냅샷을 만든 뒤 겹친 주문의 송장이 고쳐졌으면 `validation_result`에는 겹침이 남아 있어도 겹친 주문이 없다. 이때 다른 까닭도 없으면 둘 다 null로 준다. `duplicate`와 빈 목록을 함께 주지 않는다.

`sentBy`는 공급처의 `kind`가 `self`면 `seller`이고, 아니면 거래 연결이 있는지로 가른다. 공급처를 모르면 null이다. 거래 연결 표는 T277-144가 만들므로 그 전에는 `connected_supplier`가 나올 수 없다. `supplier_connections`는 공급사 플랫폼의 계정이라 쓰지 않는다. 쪽을 넘기는 사이 공급처가 연결되거나 종류가 바뀌면 값이 달라질 수 있다. 그래도 배지, 급함, 기한은 이 값을 쓰지 않고, 공급처의 답은 송장 확인에 주지 않으므로 고정된 값과 모순되지 않는다. 고칠 쪽을 고르는 값이라 지금 값이 맞다. 새 열은 필요 없다.

**연결 확인의 지금 이름.** 이름이 바뀌었거나 처음 보는 연결은 `재확인필요`나 `발견됨`이라 대상이 `mapping_group`이고(§22.3), DB가 채운 `listing_product_name`과 `option_name`이 판매처 원문이다. `sale_option` 대상의 `option_name`은 **우리 옵션의 이름**이므로 `now`로 쓰지 않는다. 이름 열이 없는 대상에서 까닭을 몰라 이름을 줘야 하면 근거 판매 줄의 `product_name_raw`, `option_text_raw`를 읽는다. 다시 수집하면 쪽 사이에 달라질 수 있다.

**발주서 빈칸의 다음 발주**(`detail.nextDispatch`)는 그 주문 하나의 일정으로 §27.3의 함수를 써서 구한다. 발주 요약의 값과 같은 함수지만 범위가 다르므로 서로 대신 쓰지 않는다. 공급처 품목명이 아직 빠져 있으면 `none`이고 `reason`이 없다. 응답이 `asOf`를 따로 가지므로, 설정이 바뀌면 고정된 `due_at`보다 새 값일 수 있다.

**가장 이른 다음 발주**(`HomeDispatchPage.nextDispatch`)는 어느 경로에서 최초 홈을 열어도 공통 `newHome`의 REPEATABLE READ에서 전체 공급처를 한 번 계산한다. 두 시각 자리에 모두 root의 `as_of`와 같은 DB `transaction_timestamp()`를 넣는다. 원천은 `suppliers`, `supplier_dispatch_sources`, `supplier_dispatch_closed_days`, `product_schedules`, `schedule_slots`, `supplier_closed_days`와 상품·옵션의 일정 및 공급처다. §27.3의 함수에 보관하지 않은 옵션의 옵션 → 상품 → 공급처 일정과 별도로 정한 상품 시각을 넣는다. 같은 달력은 한 번만 계산한다. 판매자가 볼 발주가 있는 페이지도 같은 요약 값을 받는다.

| `next_dispatch_state` | `next_dispatch_at` | `next_dispatch_reason` | 응답 |
| --- | --- | --- | --- |
| NULL | NULL | NULL | 미기록이다. `nextDispatch` 필드를 생략한다. |
| `unknown` | NULL | NULL | 일부라도 일정을 확인할 수 없다. `at: null`과 root의 `as_of`를 준다. |
| `scheduled` | 유한한 `timestamptz` | NULL | 확인한 전체에서 가장 이른 시각과 root의 `as_of`를 준다. |
| `none` | NULL | `no_enabled_time` 또는 `none_within_year` | 확인한 결과 일정이 없다. `at: null`, 까닭, root의 `as_of`를 준다. |

세 열은 nullable이며 기본값이 없다. home 외 root에는 셋 다 NULL이다. 같은 토큰은 설정이 바뀌거나 그 예정 시각이 지난 뒤에도 저장된 값과 root의 `as_of`만 읽는다. 미기록 root는 당시 값으로 유지되며 재계산하거나 채우지 않는다. home root의 payload를 만료로 파기할 때 세 열도 함께 비운다. 주문별 `detail.nextDispatch`는 위에 적은 주문별 범위와 별도 `asOf`를 쓴다.

**이행 순서(T277-332).** `20261228060000_home_snapshot_next_dispatch.sql` → 세 열을 읽고 쓰는 서버(#363) 순으로 올린다. 되돌리기는 서버 → DB 순서다. 옛 서버가 만든 root도 기존 유효기간에 그대로 읽을 수 있다. DB를 되돌리면 세 열만 지워지고 root·토큰의 수명과 나머지 payload는 유지된다. 다시 올리면 그 사이 살아 있는 root도 미기록으로 읽는다.

이관과 되돌리기는 첫 DDL에서 `read_snapshots`에 `ACCESS EXCLUSIVE`를 얻는다. 이관은 CHECK를 검증하며 기존 heap을 다시 쓰지 않는다. 잠금을 얻지 못하면 5초에 전체 이관이 되돌아간다(`55P03`). 격리 PG17에서 기존 root 10,000여 행을 두고 홈을 저장하는 동안 DDL의 실제 잠금 대기를 확인했다. 홈이 할 일까지 쓰고 commit한 뒤 이관도 완료됐다. 기존 root의 `xmin`, `as_of`, heap 파일 번호가 유지됐다. 무경합 다시 적용과 잠금 대기 실측은 §30.9에 있다. [PostgreSQL 17 ALTER TABLE](https://www.postgresql.org/docs/17/sql-altertable.html)

### 30.8 보존, 파기, 되돌리기

- **정리**: `so_cleanup_read_snapshots`가 빠진 주문을 할 일과 상품보다 먼저 지우고 root의 수를 비운다.
- **5년 기록 파기**: 새 FK가 파기를 막지 않는다. 그 주문의 클레임이나 송장을 가리키는 할 일과 그 주문의 빠진 주문 행이 함께 지워진다. 아직 만료되지 않은 스냅샷(15분)이면 행이 `excluded_order_count`보다 적어질 수 있다. 다른 주문의 빠진 주문 행이 파기할 할 일을 가리키고 있으면 `공유 자식의 미도래 주문 참조`(55000)로 미뤄지고, 스냅샷을 정리한 뒤 다시 부르면 이어진다. 차수가 여러 주문을 함께 가질 때의 기존 제한과 같다.
- **적용 순서**: `20261226020000`(클레임 기한, 검증하지 않은 CHECK) → `020100`(검증) → `020200`(스냅샷). 이 열을 모르는 서버의 INSERT는 전과 같이 저장되므로 DB를 먼저 올린다.
- **올리기 전에 볼 것**: 원인 없이 급하거나 기한이 있는 재고 품절 줄이 이미 있으면 `read_snapshot_task_stock`이 `020200`을 거부한다. 운영에 적용하기 전에 아래가 0이어야 한다. 앱 역할로 부르면 RLS 때문에 있어도 0이 나오므로 소유자 역할로 부른다. 지금 서버는 `inventory_out_of_stock` 줄을 만들지 않는다. 0이 아니면 적용을 멈추고 그 줄을 만든 서버를 찾는다.

```sql
BEGIN READ ONLY;
SET LOCAL ROLE sellerorder_owner;
SELECT count(*) FROM public.read_snapshot_tasks WHERE action_key='inventory_out_of_stock' AND (urgent OR due_at IS NOT NULL);
ROLLBACK;
```

- **올리는 동안의 잠금**: `020200`은 맨 먼저 `read_snapshots`, `read_snapshot_tasks`를 이 순서로 `ACCESS EXCLUSIVE`로 잡는다. 홈을 저장하는 transaction이 같은 순서로 넣으므로 그 저장이 끝나기를 기다렸다가 간다. 먼저 잡지 않으면 홈이 root를 넣고 할 일을 넣기 전에 이관이 들어와 서로 기다린다(`40P01`). 새 FK 때문에 `suppliers`, `claims`, `shipments`, `order_items`, `purchase_orders`에도 쓰기를 막는 잠금을 잡는다. **5초 안에 잠금을 얻지 못하거나(`55P03`) 그래도 교착하면(`40P01`) 이관이 통째로 되돌려진다. 다시 실행하면 된다.** 되돌리기는 `read_snapshots`를 먼저 잡게 돼 있어 같은 두 세션 시험에서 교착하지 않았고 잠금 문장을 두지 않았다.
- **되돌리기**: 언제나 된다. 이런 것이 사라지고 다시 올려도 모름이다: 클레임 기한이 날짜만인지, 할 일의 새 열, 빠진 주문과 그 수. 앞 판은 `unlinked_claim`을 담지 못하므로 그 줄이 있는 홈 스냅샷은 토큰까지 통째로 지운다. 그 줄만 지우면 할 일이 모자란 홈이 되기 때문이다. 보던 화면은 다시 읽어야 한다. 새 값을 내는 서버를 먼저 되돌린다.

**직접 출고 재발송의 두 값을 여는 판**(`20261229030000_home_self_ship_resend.sql`, T277-375).

- **적용 순서**: 두 값을 읽는 웹(PR #423, 병합됨) → 이 migration → 두 값을 쓰는 서버(T277-370). 제약을 넓히기 전에 서버가 두 값을 쓰면 그 판매자의 홈 저장 전체가 23514로 실패한다. 두 값을 모르는 서버의 저장은 전과 같다.
- **올리는 동안의 잠금**: 제약 둘을 한 `ALTER TABLE`에서 바꿔 `read_snapshot_tasks`를 한 번만 훑고 행을 다시 쓰지 않는다. 이 표에만 `ACCESS EXCLUSIVE`를 잡는다. 홈의 root만 넣은 transaction은 기다리지 않고, 할 일을 이미 읽거나 넣은 transaction은 끝나기를 기다린다. 적용이 기다리는 동안 새로 온 홈 읽기와 저장도 최대 5초 함께 기다린다. 이 표를 읽거나 쓰는 transaction이 5초 넘게 열려 있으면 `55P03`으로 끝나고 아무것도 바뀌지 않는다. 다시 실행한다.
- **되돌리기**: **두 값을 쓰는 서버를 먼저 멈추거나 되돌린다.** 남아 있으면 되돌린 뒤 그 서버의 홈 저장이 23514로 실패한다. 앞 판은 두 값을 담지 못하므로 **두 값이 든 홈 스냅샷만 토큰까지 통째로 지운다.** 나머지 홈, 주문, 클레임은 그대로다. 그 할 일만 지우면 할 일이 모자란 홈이 되고, NULL로 바꿔 적으면 이미 나간 토큰의 답이 중간에 달라진다. 저장된 값 때문에 멈추지는 않는다. 홈 스냅샷은 만든 지 15분이면 만료되는 사본이고 다시 읽으면 원천에서 새로 만들어지며, 그때 앞 판의 서버는 직접 출고를 NULL로 저장한다. 지운 홈을 보던 화면이 옛 토큰으로 다음 쪽을 부르면 400 `INVALID_CURSOR`를 받는다.
- **되돌리는 동안의 잠금**: 맨 먼저 `read_snapshots`, `read_snapshot_tasks`를 이 순서로 `ACCESS EXCLUSIVE`로 잡는다. 홈을 저장하는 중이면 끝나기를 기다렸다가 그 사이 저장된 두 값의 홈까지 지운다. 순서를 뒤집으면 홈을 저장하는 transaction과 교착하고(`40P01`), 잡지 않으면 기다리는 사이 저장된 값 때문에 되돌리기가 실패한다. 두 표 가운데 하나라도 읽거나 쓰는 transaction이 5초 넘게 열려 있으면 `55P03`으로 끝나고 아무것도 바뀌지 않는다. 다시 실행한다.
- **PR #367 이전 홈 토큰의 만료 확인**(마지막으로 발급할 수 있던 때부터 900초, API.md §23의 켜는 순서 2번)은 판매자에게 공개하기 전의 관문이다. 이 migration을 병합하거나 적용하는 조건이 아니다.

### 30.9 잰 시간

#### T277-259 새 값과 FK 색인

격리 PG 17.12, 앱 역할(RLS 적용), 상품 5,000·판매 옵션 10,000·할 일 10,000·차수 50, 500줄씩, 다른 작업이 함께 도는 Apple M2 Pro(1분 부하 4~8)다. DB 저장만 잰 값이고 서버의 판정은 빠져 있다. 다시 재는 방법은 `measure-home-snapshot.ts <마지막 migration>`과 `MEASURE_ONLY=facts`다.

**새 열을 모르는 서버(값을 비움).** 앞뒤 판을 번갈아 6번씩 잰 중앙값(초)이다. 괄호는 가장 짧은 것과 긴 것이다.

| 할 일 10,000건 | 할 일 저장, 앞 | 뒤 | 스냅샷 전체, 앞 | 뒤 |
| --- | --- | --- | --- | --- |
| `order_item` | 2.15 (2.12~2.23) | 2.18 (2.17~2.25) | 3.24 (3.16~3.34) | 3.23 (3.21~3.33) |
| `mapping_group` | 2.02 (1.94~2.04) | 1.99 (1.98~2.03) | 3.17 (3.03~3.28) | 3.10 (3.04~3.17) |
| `sale_option`, 근거 있음 | 3.20 (3.08~3.26) | 3.24 (3.17~3.47) | 4.38 (4.24~4.61) | 4.43 (4.31~4.74) |
| `sale_option`, 읽기에서 판정 | 2.83 (2.73~3.18) | 2.85 (2.77~3.17) | 4.07 (4.01~4.45) | 4.08 (4.02~4.43) |
| 네 종류 섞음 | 2.57 (2.54~2.65) | 2.63 (2.61~2.64) | 3.91 (3.82~3.96) | 3.92 (3.87~3.93) |

**새 값을 채움.** `order_item` 10,000건에 새 값을 채워 3번씩 쟀다. 규칙을 하나씩 뺀 값과의 차이가 그 규칙의 몫이다.

| 넣은 것 | 할 일 저장(초) |
| --- | --- |
| 새 열을 비움 | 2.54, 2.18, 2.22 |
| 값만 채움(공급처·클레임·송장 없음) | 2.48, 2.40, 2.40 |
| 모두 채움 | 2.85, 2.77, 2.78 |
| 모두 채움, 새 trigger를 뺌 | 2.58, 2.51, 2.66 |
| 모두 채움, 새 FK 셋을 뺌 | 2.67, 2.64, 2.69 |
| 모두 채움, 새 CHECK를 뺌 | 2.78, 2.77, 2.81 |

모두 채우면 약 0.6초 늘고 스냅샷 전체는 3.8~3.9초다. trigger가 약 0.2초, FK가 약 0.1초이고 CHECK는 차이가 보이지 않는다. 나머지는 값을 보내고 적는 시간이다.

**빠진 주문(아래 FK 색인을 넣기 전).** 1,000행은 0.11~0.13초다. 한 상품주문에 한 행이라 10,000행은 처리할 주문이 모두 막힌 때다.

| 빠진 주문 10,000행 | 통계 없음(초) | 통계 있음(초) |
| --- | --- | --- |
| 그대로 | 3.00~3.10 (5번) | 0.90~1.03 (5번) |
| 그대로, 모두 할 일을 가리킴 | **6.97~7.60** (5번) | 1.06, 2.74 |
| guard를 뺌 | 2.48, 2.49 | 0.36~0.38 |
| 이름 있는 FK 넷을 뺌 | 0.74, 0.75 | 0.73~0.76 |
| 주문 FK만 뺌 | 2.96, 2.98 | 0.81~0.83 |
| 차수 FK만 뺌 | 2.94, 2.92 | 0.80~0.85 |
| **상품 FK만 뺌** | **0.84, 0.84** | 0.81~0.82 |
| 할 일 FK만 뺌 | 3.03, 3.01 | 0.85~0.92 |

느린 것은 **통계가 없는 표에서 상품 FK와 할 일 FK의 검사**다. §24.7과 같이 PostgreSQL이 키가 아닌 색인을 골라 그 스냅샷의 상품이나 할 일을 행마다 훑는다. 운영에서는 autovacuum이 통계를 내지만 첫 스냅샷이나 표가 비어 있던 뒤에는 없을 수 있다.

**FK 색인 둘.** `read_snapshot_tasks_zz_fk`(seller_id, snapshot_id, id)와 `read_snapshot_products_zz_fk`(seller_id, snapshot_id, product_id)를 더했다. 같은 열의 UNIQUE가 이미 있는데 또 두는 까닭은 이렇다. 통계가 없으면 후보의 비용이 모두 같고, 그때 PostgreSQL은 **가장 나중에 만든 색인**을 고른다. 전에는 그것이 위치 순서의 색인이었다. `auto_explain`으로 본 계획이다.

| 통계 없는 FK 검사 | 색인 앞 | 색인 뒤 |
| --- | --- | --- |
| 할 일 | `…_position_key`, `id`는 필터 | `read_snapshot_tasks_zz_fk`, 필터 없음 |
| 상품 | `…_work_position_key`, `product_id`는 필터 | `read_snapshot_products_zz_fk`, 필터 없음 |

`pg_dump`로 복원하면 색인이 이름순으로 다시 만들어진다. 이름을 `zz`로 지어 복원한 DB에서도 마지막이 되고, 두 DB의 계획이 같았다. **이 두 표에 색인을 더하는 이관은 이 둘을 지우고 다시 만들어 맨 뒤로 보내야 한다.** 순서가 바뀌면 `verify-home-snapshot-facts-upgrade.ts` FU01이 알린다. PostgreSQL이 정해 둔 약속이 아니라 17.12에서 확인한 동작이므로 판을 올릴 때도 이 시험을 본다.

빠진 주문 10,000행이 모두 할 일을 가리키고 통계가 없을 때, 앞뒤를 번갈아 3번씩 쟀다(초).

| DB | 빠진 주문, 앞 | 뒤 | 스냅샷 전체, 앞 | 뒤 |
| --- | --- | --- | --- | --- |
| 이관으로 올린 DB | 7.49, 7.53, 7.21 | 1.50, 1.23, 1.05 | 11.16, 10.98, 10.67 | 5.42, 4.69, 4.35 |
| 떠서 복원한 DB | 7.16, 8.20, 7.34 | 1.11, 1.29, 1.99 | 10.45, 12.55, 13.45 | 5.22, 5.68, 10.05 |

보통 저장은 느려지지 않았다. 앞뒤를 번갈아 잰 스냅샷 전체의 중앙값이다.

| DB | 저장 | 횟수 | 앞 | 뒤 | 차이 |
| --- | --- | --- | --- | --- | --- |
| 이관 | 네 종류 섞음, 새 값 비움 | 16번씩 | 3.92 | 3.83 | -2.2% |
| 이관 | `order_item`, 새 값 모두 채움 | 8번씩 | 3.95 | 4.00 | +1.4% |
| 복원 | 네 종류 섞음, 새 값 비움 | 8번씩 | 3.60 | 3.65 | +1.4% |
| 복원 | `order_item`, 새 값 모두 채움 | 8번씩 | 3.83 | 3.87 | +1.0% |

다른 작업이 함께 도는 맥이라 이관 DB의 값은 크게 흔들렸다(한 번이 4초에서 30초까지). 이관 DB의 "섞음"은 먼저 8번씩 재서 3.68에서 3.86으로 5.0% 늘었는데, 다른 작업이 끼어든 저장이 색인을 둔 쪽에 두 번, 두지 않은 쪽에 한 번이라 가를 수 없었다. 그래서 16번씩의 중앙값으로 정하기로 하고 다시 쟀다. 두 번 모두 가장 짧은 값의 차이는 1.4~3.0%다. 이보다 먼저 잰 묶음은 부하가 높아 절반 가까이가 4초를 크게 넘었으므로 표에 쓰지 않았다.

FK는 같은 스냅샷의 상품과 할 일만 가리키게 하는 규칙이라 빼지 않았다. 색인을 둔 뒤에는 10,000건이 모두 막혀도 **다른 부하가 없을 때** 요청 한도 10초 안에 든다. 부하가 있으면 넘을 수 있다. 위 복원 DB의 10.05초는 다른 작업이 끼어든 때다(그 저장에 쓴 CPU 시간은 5.8초). T277-228이 실제 자료로 다시 잰다.

#### T277-332 할 일과 빠진 주문의 INSERT

할 일 guard는 상품과 예외가 하나씩 걸린 상품주문·클레임에서 root의 `FOR KEY SHARE`와 같은 판매자의 상품·예외·대상 조회를 한 문장으로 묶는다. 다른 모양은 전체 ID 집합을 확인한다. 빈 배열, NULL, 겹침, 여러 차원, 다른 판매자, 없는 대상과 근거의 규칙을 유지한다. 원래의 할 일 원천 trigger, 문장 단위 상품 귀속 trigger, 빠진 주문 한도 trigger와 FK가 같은 순서로 실행된다. `zz_fk`는 기존대로 상품과 할 일의 FK 세 열을 함께 사용한다. 빠진 주문의 guard와 FK는 세 자료의 실측에 포함했다.

격리 PG 17.12(UTF-8, en_US.UTF-8), Apple M2 Pro, 실제 앱 역할(RLS 적용), 상품 5,000·옵션 10,000·할 일 10,000을 500행씩 저장했다. autovacuum을 끄고 통계 있는 쪽만 스냅샷을 한 번 만든 뒤 ANALYZE 했다. 앞은 `20261228050000`, 뒤는 `20261228060000`까지 적용한 새 DB이며 조건마다 각 3회다. 통계 없음은 앞→뒤, 통계 있음은 뒤→앞 순서로 쟀다. 1분 부하는 3.3~5.7였다. 송장·취소는 각 5,000건과 빠진 주문 5,000건, 빈칸과 막힌 주문은 각각 빠진 주문 10,000건을 같은 root의 할 일에 연결했다.

재현은 `packages/db`에서 `MEASURE_ONLY=guard MEASURE_CASE=mixed MEASURE_STATISTICS=off MEASURE_RUNS=3 node scripts/measure-home-snapshot.ts 20261228050000`이다. 뒤는 cutoff를 `20261228060000`으로, 다른 자료는 `blank` 또는 `held`, 통계 있는 자료는 `on`으로 바꾼다. 격리 PG17에 `autovacuum=off`, `track_functions=pl`을 설정한다.

시간은 ms다. 왕복은 INSERT의 클라이언트 총 시간(괄호는 최솟값~최댓값), 실행은 EXPLAIN ANALYZE가 잰 20개 또는 10개 문장의 실행 시간 합이다.

| 자료 | 통계 | 할 일 왕복 | 할 일 DB 실행 | 할 일 왕복 감소 | 빠진 주문 왕복 | 빠진 주문 DB 실행 |
| --- | --- | --- | --- | --- | --- | --- |
| 송장·취소 | 없음 | 2434 (2400~2480) → 1057 (1036~1085) | 2235 → 881 | 56.6% | 351 (339~365) → 335 (327~352) | 309 → 297 |
| 송장·취소 | 있음 | 2728 (2454~3108) → 1042 (1024~1110) | 2501 → 864 | 61.8% | 495 (375~781) → 335 (327~345) | 424 → 296 |
| 발주서 빈칸 | 없음 | 2436 (2373~256843) → 902 (876~911) | 2249 → 722 | 62.9% | 1007 (979~1384) → 983 (972~1001) | 904 → 885 |
| 발주서 빈칸 | 있음 | 2450 (2325~2480) → 829 (804~883) | 2271 → 660 | 66.2% | 955 (928~968) → 968 (941~1047) | 856 → 872 |
| 막힌 주문 | 없음 | 2593 (2534~2696) → 1112 (1063~1137) | 2404 → 922 | 57.1% | 715 (700~755) → 704 (703~720) | 637 → 624 |
| 막힌 주문 | 있음 | 2958 (2592~3090) → 1115 (1102~1117) | 2753 → 931 | 62.3% | 808 (690~814) → 705 (699~722) | 715 → 622 |

**할 일의 trigger별 중앙값(ms).** 0은 호출이 없거나 반올림한 값이다.

| trigger | 송장·취소 · 없음 | 송장·취소 · 있음 | 발주서 빈칸 · 없음 | 발주서 빈칸 · 있음 | 막힌 주문 · 없음 | 막힌 주문 · 있음 |
| --- | --- | --- | --- | --- | --- | --- |
| `read_snapshot_guard` | 1731 → 374 | 1926 → 372 | 1883 → 386 | 1917 → 357 | 1825 → 390 | 2103 → 390 |
| `read_snapshot_task_facts` | 156 → 149 | 174 → 147 | 0 → 0 | 0 → 0 | 216 → 199 | 245 → 201 |
| `read_snapshot_task_products` | 35 → 34 | 24 → 23 | 42 → 39 | 24 → 23 | 40 → 37 | 25 → 24 |
| `read_snapshot_tasks_seller_id_snapshot_id_fkey` | 34 → 34 | 36 → 34 | 34 → 34 | 35 → 33 | 35 → 34 | 39 → 35 |
| `read_snapshot_task_claim_fk` | 5 → 5 | 6 → 5 | 5 → 5 | 5 → 5 | 6 → 5 | 6 → 6 |
| `read_snapshot_task_detail_supplier` | 34 → 35 | 37 → 35 | 5 → 5 | 6 → 5 | 35 → 35 | 38 → 36 |
| `read_snapshot_task_shipment_fk` | 23 → 23 | 25 → 24 | 5 → 5 | 5 → 5 | 5 → 5 | 5 → 5 |
| `read_snapshot_task_prior_supplier` | 4 → 4 | 4 → 4 | 5 → 5 | 5 → 5 | 4 → 4 | 4 → 4 |

**빠진 주문의 trigger별 중앙값(ms).** 0은 호출이 없거나 반올림한 값이다.

| trigger | 송장·취소 · 없음 | 송장·취소 · 있음 | 발주서 빈칸 · 없음 | 발주서 빈칸 · 있음 | 막힌 주문 · 없음 | 막힌 주문 · 있음 |
| --- | --- | --- | --- | --- | --- | --- |
| `read_snapshot_guard` | 164 → 163 | 223 → 164 | 531 → 524 | 497 → 497 | 328 → 330 | 378 → 337 |
| `read_snapshot_excluded_limit` | 7 → 6 | 6 → 3 | 28 → 29 | 12 → 12 | 23 → 23 | 11 → 11 |
| `read_snapshot_excluded_orders_seller_id_snapshot_id_fkey` | 18 → 17 | 25 → 18 | 37 → 37 | 37 → 37 | 35 → 35 | 40 → 35 |
| `read_snapshot_excluded_order_fk` | 20 → 19 | 29 → 21 | 46 → 44 | 43 → 45 | 40 → 41 | 50 → 41 |
| `read_snapshot_excluded_batch_fk` | 2 → 2 | 2 → 1 | 38 → 37 | 53 → 54 | 3 → 3 | 3 → 3 |
| `read_snapshot_excluded_product_fk` | 23 → 22 | 30 → 22 | 50 → 48 | 50 → 49 | 46 → 46 | 53 → 48 |
| `read_snapshot_excluded_task_fk` | 25 → 24 | 34 → 24 | 57 → 53 | 55 → 54 | 52 → 51 | 59 → 51 |

**후보 비교.** 기준판의 섞은 자료에서 `so_read_ids_valid`는 20,000회 호출되고 중앙값 777ms(통계 없음)·865ms(있음)를 써, R485의 측정과 같이 guard의 큰 비용이었다. SQL_ASCII 클러스터의 통계 없는 예비 실험에서 배열 조회의 계획만 정적으로 바꾸면 할 일 INSERT가 2.72초에서 3.76초로 늘었다. 단일 키 동등 조회로 바꾸면 1.75~1.79초, 상품·예외·대상을 한 조회로 묶으면 1.42~1.48초였다. 최종판은 root 잠금 조회도 합쳤다. 상품 소속을 기존 문장 단위 trigger로 전부 미루는 후보도 재봤다. 상품과 대상이 함께 틀린 요청은 기존 상품 오류(23514)보다 대상 오류(23503)를 먼저 만나므로 행의 거부 순서를 유지했다. 측정한 두 실행의 편차도 커 추가 이득을 가를 수 없었다.

빠진 주문은 주문·판매 줄·옵션을 한 번에 JOIN하는 후보에서 통계 없는 섞은 자료가 0.38초대에서 2.10~2.46초로 늘었다. 기존 주문 조회에 옵션만 합친 후보도 세 자료에서 일관되게 줄지 않았다. 두 후보 모두 제외했다. 빠진 주문의 guard·FK 정의와 색인은 보존했다. 통계 있는 섞은 자료의 앞 판에서 빠진 주문 시간이 375~781ms로 크게 흔들렸다. 통계 없는 발주서 빈칸의 앞 판은 한 번 256.84초가 걸렸다. 원인을 확인하지 못해 표의 범위와 중앙값에 그 실행을 포함했다. 빠진 주문 경로는 같은 정의를 재측정한 값이라 차이를 코드 개선 효과로 해석하지 않았다.

`verify-home-next-dispatch-upgrade.ts`는 root 10,000여 행에서 실제 `ACCESS EXCLUSIVE` 대기를 잡아 홈 commit 뒤 DDL이 완료됨을 보고한다. UTF-8 PG17에서 DDL 실행을 시작한 뒤 111ms에 잠금 대기를 확인했다. 잠금 경합이 없는 다시 적용은 dbmate 기준 9.0ms였다. 별도 읽기 세션이 root 잠금을 잡은 채 되돌리기를 시도하면 5.09초에 55P03으로 끝났고 스키마·권한·이력 차이는 0이었다. #363 통합판에서 최초 요청·후속 쪽을 따로 재며, 섞은 자료 10회 최대 8초·503 없음과 달력 5,000개의 1년 내 일정 없음도 확인한다.

### 30.10 시험과 남은 것

- `verify-home-snapshot-facts.ts`: 값마다의 저장과 거부, 고쳐진 송장, 주문의 옵션과 지금 연결이 다른 주문, 재고 품절의 원인, 연결되지 않은 클레임, 빠진 주문, 확인한 수, 저장 뒤 변경, 다른 판매자와 행위자, `as_of`의 날짜, 두 세션, 열 목록, 정리, 기록 파기.
- `verify-home-snapshot-facts-upgrade.ts`: 직전 판의 자료를 둔 채 올리기, 클레임 기한과 처음 저장한 시각, 새 값이 있는 DB의 되돌리기와 다시 올리기, 홈을 저장하는 중의 되돌리기와 올리기(두 세션).
- 규칙을 하나씩 뺀 변이를 두 시험이 모두 잡았다. 남은 하나는 빠진 주문 표 RLS의 행위자 조건인데, 안쪽 조회가 읽는 `read_snapshots`의 RLS가 같은 조건을 이미 걸어 빼도 결과가 같다. 다른 스냅샷 표와 모양을 맞추려고 둔다.
- 시험하지 못한 것: 새 값을 넣는 실제 서버, 여러 판매자의 스냅샷이 쌓인 큰 표, 운영 자료.
- 기다리는 작업: T277-228(넣고 읽는 서버), T277-267(답의 까닭), T277-126·155(재고와 거래처 상품, §30.3의 대조), T277-218(클레임 기한을 쓰는 서버), T277-272(연결 확인의 앞 값). 클레임 할 일의 종류는 T277-286이 더했다(§30.11).

### 30.11 클레임이 끝난 뒤의 할 일 (T277-286)

`20261228020000_home_followup_facts.sql`과 `20261228020100_home_followup_validate.sql`. 값과 뜻은 계약(API.md §23, `x-claim-followup-contract`)을 따른다.

**종류 둘.** `claim_task`가 `shipment_resume_notice`(다시 보내 달라고 알리기)와 `send_back_to_customer`(돌려보내기)를 받는다. 원인이 된 클레임은 이미 끝났고 할 일은 주문에 남는다.

| | 다시 보내 달라고 알리기 | 돌려보내기 |
| --- | --- | --- |
| 대상, 클레임 | `order_item`, `claim_id` 필수 | 같음 |
| 클레임의 구분 | 취소 | 반품이나 교환 |
| `claim_state` | `고객철회됨`, `취소거부됨`, NULL | `고객철회됨`, `거부완료`, NULL |
| `claim_shipped` | 거짓이나 NULL | 참이나 NULL |
| `supplier_answer_state` | 늘 NULL | 막지 않음 |

**새 열 여섯.** NULL은 확인하지 못함이다.

| 열 | 값 | NULL과 DB가 막는 것 |
| --- | --- | --- |
| `recipient_masked` | 참거짓 | `send_back_to_customer`에만. 가린 시각과 받는 사람 정보는 두지 않는다. 받는 사람 정보를 가져온 적이 없는 주문은 30일이 지나도 거짓이다(R425) |
| `sent_outside_connection` | 참거짓 | `cancel_before_shipping`, `collection_notice`, `shipment_resume_notice`에만. 참이면 `detail_supplier_id`가 있어야 하고 답의 상태가 `before_order`나 `self_ship`이면 거부한다 |
| `prior_return_type` | `none`, `return`, `exchange` | `collection_notice`, `collection_delayed`에만. **`none`은 보일 줄이 없음이고 NULL은 확인하지 못함이다** |
| `prior_return_supplier_id` | 공급처 | 앞 물건을 받은 공급처. 이름은 두지 않고 읽을 때 붙인다(`detail_supplier_id`와 같다). 다른 판매자의 공급처는 FK가 거부한다 |
| `prior_return_self_ship` | 참 | 앞 물건을 판매자가 받음(직접 출고). 거짓은 거부한다 |
| `send_back_self_ship` | 참 | 돌려보낼 물건을 판매자가 갖고 있음(직접 출고). `send_back_to_customer`에만. 거짓은 거부하고, 참이면 `detail_supplier_id`가 NULL이어야 한다. `supplier_answer_state`와는 묶지 않는다 |

`return`과 `exchange`에는 공급처와 직접 출고 가운데 **정확히 하나**가 있어야 한다. 계약에서 `supplier`가 없는 것은 직접 출고라는 뜻이고, 공급처를 모르면 `priorReturn` 자체를 뺀다. 그래서 받은 쪽을 모르는데 종류만 적는 것을 막는다. 직접 출고를 `suppliers.kind`로 읽지 않는 까닭은 종류가 바뀔 수 있어서다.

| 저장된 값 | 응답의 `detail.priorReturn` |
| --- | --- |
| NULL | 필드를 뺀다 |
| `none` | `null` |
| `return`·`exchange`와 공급처 | `{claimType, supplier}` |
| `return`·`exchange`와 직접 출고 | `{claimType}` |

돌려보낼 물건이 있는 곳은 셋으로 읽는다.

| 저장된 값 | 응답의 `detail.supplier` |
| --- | --- |
| `send_back_self_ship`이 참 | 필드를 뺀다(직접 출고) |
| `detail_supplier_id`가 있음 | 그 공급처 |
| 둘 다 NULL | `null`(모름). 공급처의 물건인데 어느 공급처인지 모르는 것도 이것이다 |

거짓을 받지 않는 까닭은 거짓과 NULL이 같은 응답(`null`)이 되어 뜻이 같은 값이 둘 생기기 때문이다.

**물건이 있는 곳을 공급처의 답으로 가르지 않는다.** `detail.supplier`는 돌아온 물건이 있는 원래 공급처이고 `supplier_answer_state`는 이 상품주문의 지금 유효한 답이라 서로 다른 것을 가리킨다. 아래 넷이 모두 저장되고 갈라 읽힌다.

| 경우 | 저장 |
| --- | --- |
| 직접 출고한 물건이 돌아왔고, 교환 재발송을 맡은 다른 공급처가 품절로 답함 | 참, 공급처 NULL, `answered` |
| 물건은 공급처에 있고 지금 이행은 직접 출고 | NULL, 그 공급처, `self_ship` |
| 위와 같은데 어느 공급처인지 모름 | NULL, 공급처 NULL, `self_ship` |
| 직접 출고한 물건이 돌아왔고 답을 모름 | 참, 공급처 NULL, 답 NULL |

**DB가 막지 않는 것.** 배지, 기한, 급함, `action_key`의 조합은 §30.3처럼 서버가 지킨다. 계약에서 `action_key`(`processingAction`)와 `claim_task`는 같은 글자이고, 돌려보내기는 기한이 없고 급하지 않다. `shipment_resume_notice`의 `sentOutsideConnection`은 계약에서 필드가 필수지만 값은 null일 수 있어 NULL을 받는다. 가렸는지와 앞 물건이 정말 그런지도 원천과 견주지 않는다. 클레임의 구분과 상태는 전과 같이 `read_snapshot_task_facts`가 원천과 견준다.

계약이 받지 않는데 DB는 저장하는 것이 셋 더 있다. 서버가 지킨다.

| 저장되는 값 | 계약 |
| --- | --- |
| 새 두 종류의 `relation`이 `product`가 아님 | 둘 다 `product`만 |
| 돌려보내기의 `supplier_answer_state='not_asked'` | `not_asked`는 이미 출고됨(`already_shipped`)만 |
| 회수 안내와 회수 지연의 앞 물건(`prior_return_*`)을 취소 클레임에 넣음 | 두 종류 모두 반품과 교환만 |

**색인은 더하지 않았다.** 그래서 `read_snapshot_tasks_zz_fk`가 그대로 맨 뒤다(§30.9). 공급처를 지우는 일은 이 표를 훑는다. `detail_supplier_id`와 같다.

**올리기.** `20261228010000`(전이, §23.13) → `020000`(열과 검증하지 않은 CHECK·FK) → `020100`(검증). `020000`은 `read_snapshots`, `read_snapshot_tasks`를 이 순서로 `ACCESS EXCLUSIVE`로 잡고 `suppliers`의 쓰기를 막는다. 홈을 저장하는 중이면 기다리고, 5초를 넘기면 그 파일이 통째로 되돌려진다. 다시 실행하면 된다. `020100`은 할 일 표를 한 번 훑지만 읽기와 저장을 막지 않는다. 새 열을 모르는 서버의 INSERT는 전과 같이 저장되므로 DB를 먼저 올린다.

**되돌리기.** 할 일을 넣는 새 서버를 먼저 되돌린다. 앞 판은 두 종류를 담지 못하므로 그 줄이 있는 홈 스냅샷을 토큰까지 통째로 지운다. 나머지 홈은 새 열만 잃는다. TRN-CAN-47의 사건이 있으면 `010000`은 되돌리지 못하지만 앞의 두 파일은 되돌릴 수 있다.

**시험.** `verify-claim-followup.ts` CF01~CF06(저장, 거부, 조건마다의 변이, 다른 판매자, 열 목록, 돌려보낼 물건이 있는 곳)와 `verify-claim-followup-upgrade.ts` UF01~UF04(자료가 있는 앞 판에서 올리기, 홈을 저장하는 중의 올리기, 되돌리기와 다시 올리기)다. 시험하지 못한 것: 이 값을 넣는 실제 서버(T277-228과 뒤의 서버 작업), 운영 자료.

### 30.12 수량을 확인하지 못한 주문 (T277-355)

`20261229020000_home_quantity_unknown.sql`. 빠진 주문의 까닭에 `quantity_unknown`을 더한다. 뜻과 순서는 API.md §21·§26을 따른다.

**짝.** 근거는 openapi의 `HomeExcludedOrderRow`가 이 까닭에 거는 두 조건(`productId`는 글자, `taskState`는 `available`이나 `uncollected`)과 API.md §26이다. 배수를 못 읽었을 뿐 상품은 연결된 주문이고, 푸는 길(연결 해제 뒤 다시 연결)이 할 일 "연결 필요"에 있기 때문이다.

| 짝 | 정한 것 | 막는 것 |
| --- | --- | --- |
| 상품 | **있어야 한다.** 주문의 옵션 상품이나 지금 연결의 상품(§30.4의 표) | `read_snapshot_excluded_product`를 넓힘. 상품이 근거와 맞는지는 있던 guard |
| 할 일 | **`none`일 수 없다.** 있으면 `available`과 `task_id`, 이번에 읽지 못했으면 `uncollected` | 새 `read_snapshot_excluded_task_required` |
| 빠진 칸(`missing_columns`) | **없어야 한다.** `template_required_empty`에만 있다 | 있던 `read_snapshot_excluded_columns` |
| 끝난 때(`ended_confirmed_at`) | **없어야 한다.** 풀릴 때까지 세는 까닭이다 | 있던 `read_snapshot_excluded_ended` |
| 차수(`batch_id`) | 둘 다 된다. 발주서에 든 적이 없으면 NULL이다 | 있던 규칙 그대로 |

주문의 배수를 정말 읽지 못하는지, 할 일이 "연결 필요"인지는 다른 까닭과 같이 DB가 보지 않고 서버가 지킨다(§30.5).

**까닭을 늘어놓은 곳.** DB 안에서 이 표의 까닭을 글자로 적은 곳은 새 CHECK까지 여섯이다. 까닭을 더하는 다음 작업(T277-376)도 이 여섯을 본다.

| 곳 | 이번에 |
| --- | --- |
| `read_snapshot_excluded_orders_reason_check` | 더함 |
| `read_snapshot_excluded_product` | 더함 |
| `read_snapshot_excluded_task_required` | 새로 둠. 할 일 `none`을 거부할 까닭을 적는다 |
| `read_snapshot_excluded_ended`, `read_snapshot_excluded_columns` | 그대로. 적힌 까닭에만 값을 허락하므로 새 까닭은 저절로 거부된다 |
| `so_read_snapshot_excluded_guard` | 그대로. 상품 없이 받는 네 까닭과 주문의 옵션 상품을 받지 않는 `mapping_required`만 적혀 있다 |

계약은 `ship_check`와 `recipient_unavailable`에도 `none`을 허락하지 않고 `recipient_unavailable`에는 상품도 요구한다. T277-376이 두 까닭을 열 때 `read_snapshot_excluded_task_required`와 `read_snapshot_excluded_product`에도 맞게 더한다. 수를 세는 `so_read_snapshot_excluded_limit`·`so_read_snapshot_excluded_total`과 정리 함수는 까닭을 가리지 않는다.

**올리기.** DB → 까닭을 내는 서버(T277-339) 순서다. 새 까닭을 모르는 서버의 저장은 전과 같다. 제약 셋을 한 `ALTER TABLE`에서 바꿔 표를 한 번만 훑고 행을 다시 쓰지 않는다. 있던 행은 모두 앞 판의 까닭이라 어긋날 수 없다. 이 표에만 `ACCESS EXCLUSIVE`를 잡는다. 홈의 root만 저장한 transaction은 기다리지 않고, 빠진 주문을 이미 넣은 transaction은 끝나기를 기다린다. 이 표를 읽거나 쓰는 transaction이 열려 있으면 적용이 기다리고, 그동안 새로 온 홈 읽기와 저장도 최대 5초 함께 기다린다. 5초를 넘기면 통째로 되돌려지므로(`55P03`) 다시 실행한다.

`NOT VALID`로 더하고 다른 파일에서 `VALIDATE`하지 않는다. 격리 PG 17.12에서 이 표에 1,000,000행(135MB)을 두고 세 번 잰 적용이 0.40~0.41초, 되돌리기가 0.32~0.33초였다. 홈 스냅샷은 15분이면 만료되고 정리(`so_cleanup_read_snapshots`)가 이 행을 지우므로 이보다 많이 쌓일 까닭이 없다. 운영의 행 수는 재지 않았다. 적용하기 전에 세어 100만을 크게 넘으면 정리부터 돌린다.

**되돌리기.** 새 까닭을 내는 서버를 먼저 되돌린다. 저장된 자료 때문에 막히지는 않는다. `read_snapshots`나 `read_snapshot_excluded_orders`를 읽거나 쓰는 transaction이 5초 넘게 열려 있으면 `55P03`으로 끝나고 아무것도 바뀌지 않으므로 다시 실행한다.

- 앞 판은 `quantity_unknown`을 담지 못한다. **이 까닭이 든 홈 스냅샷을 토큰까지 통째로 지운다.** §30.8·§30.11과 같은 방법이다. 이 까닭이 없는 홈과 다른 판매자의 홈은 그대로다.
- 그 행만 지우면 `excluded_order_count`와 행 수가 어긋나고 빠진 주문이 적게 보인다. `mapping_required`로 바꿔 적으면 판매자에게 거짓 까닭을 보인다. 둘 다 하지 않는다.
- 오류로 멈추지 않는 까닭: 홈 스냅샷은 만든 지 15분이면 만료되는 읽기용 사본이고 다시 읽으면 원천에서 새로 만든다. 주문, 연결, 제외 기록(`po_exclusions`)은 건드리지 않는다. 멈추게 하면 만료된 행까지 정리될 때까지 급한 되돌리기가 막힌다.
- 지운 홈을 보던 화면이 옛 토큰으로 다음 쪽을 부르면 400 `INVALID_CURSOR`를 받고, 새로 읽으면 홈이 다시 만들어진다. 앞 판의 서버는 그 주문을 `mapping_required`로 세고, 공급처도 없으면 `missing_supplier`로 센다.
- `read_snapshots`, `read_snapshot_excluded_orders`를 이 순서로 `ACCESS EXCLUSIVE`로 먼저 잡는다. 홈을 저장하는 중이면 그 저장이 끝나기를 기다렸다가, 그 사이 저장된 이 까닭의 홈까지 지운다.

**시험.** `verify-home-quantity-unknown.ts` QN01~QN03(까닭 열둘마다의 상품·할 일 짝, 열지 않은 까닭, 앱 역할의 COMMIT, 변이)과 `verify-home-quantity-unknown-upgrade.ts` QU01~QU04(앞 판의 23514, 자료가 있는 앞 판에서 올리기, 이 까닭이 없을 때와 있을 때의 되돌리기와 다시 올리기, 홈을 저장하는 중의 이관)다. 시험하지 못한 것: 이 까닭을 스스로 판정하는 서버(T277-339), 운영 자료.

### 30.13 직접 출고 재발송의 두 값 (T277-375)

`20261229030000_home_self_ship_resend.sql`. `read_snapshot_tasks.replacement_state`가 `self_ship_shipped`와 `self_ship_tracking_pending`을 받는다. 뜻은 API.md §23의 "교환을 승인한 뒤 정하지 않은 결과"와 openapi `HomeTaskDetail.replacement`를 따른다. 적용과 되돌리기는 §30.8이다.

**짝.**

| 짝 | 정한 것 | 막는 것 |
| --- | --- | --- |
| 할 일 | 교환의 `claim_check`에만 | 있던 `read_snapshot_task_claim_task`. `replacement_state`가 NULL인지만 묻고 값을 적지 않아 두 값에도 그대로 걸린다 |
| 공급처(`detail_supplier_id`) | **없어야 한다.** | 새 `read_snapshot_task_self_ship_resend` |

공급처를 DB가 막는 근거는 이 행의 `detail_supplier_id`가 재발송을 보낸 공급처만 뜻한다는 것이다.

- 쓰는 곳: 교환의 `claim_check`가 이 열에 넣는 값은 `packages/server/src/read-home.ts:443` 하나이고, `replacement`가 `shipped`이며 연결된 주문일 때만 재발송 이행의 공급처를 넣는다. 나머지는 NULL이다. 그 값은 `read-home.ts:482`에서 합쳐져 `read-snapshot.ts:46`이 그대로 저장한다. `read-home.ts:488`·`494`·`506`이 넣는 다른 뜻의 공급처는 대상이 상품주문이거나 차수인 할 일의 것이라 이 행에 오지 않는다.
- 읽는 곳: `home-detail-reader.ts:31`과 `143`은 `claim_check`에서 `shipped`일 때만 이 열을 `detail.supplier`로 낸다. 이 열을 달리 읽는 `home-detail-reader.ts:117`은 송장 확인 배지에서만 쓴다.
- 직접 출고의 공급처는 서버도 NULL로 둔다. `supplierOf`가 직접 출고면 `id`를 NULL로 돌려주기 때문이다(`read-home.ts:353~357`).
- 계약은 두 값에서 `supplier` 필드를 금지한다(API.md §23의 표, openapi `HomeTaskDetail`의 `supplier: false`).

서버가 어기면 그 판매자의 홈 저장 전체가 23514로 실패한다. 계약이 허락하는 줄(연결된 주문과 연결되지 않은 주문에서 값 다섯과 NULL, 연결된 주문의 `shipped`와 공급처)과 이 열을 쓰는 다른 할 일은 걸리지 않는 것을 시험했다. `none`·`stopped`·NULL과 공급처를 함께 두는 것은 전처럼 DB가 막지 않고 서버가 지킨다. 재발송이 정말 직접 출고인지, 송장을 넣었는지도 DB가 원천과 견주지 않는다.

**값을 글자로 적은 곳.** 값을 더하는 다음 작업은 이 일곱 곳을 본다. DB의 trigger와 함수에는 이 값을 적은 곳이 없다.

| 곳 | 이번에 |
| --- | --- |
| `read_snapshot_tasks_replacement_state_check` | 두 값을 더함 |
| `read_snapshot_task_self_ship_resend` | 새로 둠. 공급처를 가질 수 없는 값을 적는다 |
| `packages/db/src/database.ts`의 `replacement_state` | 생성 파일이라 다시 만듦 |
| `packages/server/src/home-task-facts.ts:26`의 `replacement` 형 | 그대로. T277-370이 넓힌다 |
| `packages/server/src/home-claim-facts.ts:69~74`의 `replacementState` | 그대로. T277-370 |
| `packages/server/src/read-home.ts:442~443` | 그대로. 직접 출고의 `shipped`를 NULL로 바꾸는 곳. T277-370 |
| `packages/server/src/home-detail-reader.ts:31` | 그대로. `shipped`에만 공급처를 낸다 |

계약(API.md §23, openapi)과 웹(`home-api.ts`, `home/claim-check-tasks.tsx`, 생성 형)은 PR #412·#423이 두 값을 이미 더했다.

**잰 시간.** 격리 PG 17.12에서 `read_snapshot_tasks`에 1,000,001행(표 313MB, 색인까지 802MB)을 두고 세 번 잰 적용이 0.27~0.28초, 되돌리기가 0.51초였다. 두 값이 든 홈 100개(할 일 10만 줄)를 지우는 되돌리기는 한 번 재어 1.4초였다. 그래서 `NOT VALID` 뒤 `VALIDATE`로 나누지 않는다. 운영의 행 수는 재지 않았다. 적용하기 전에 세어 100만을 크게 넘으면 정리(`so_cleanup_read_snapshots`)부터 돌린다.

**시험.** `verify-home-self-ship-resend.ts` SR01~SR03(값마다의 저장과 거부, 할 일과 공급처 짝, 앱 역할의 COMMIT과 다른 연결의 읽기, 변이)과 `verify-home-self-ship-resend-upgrade.ts` SU01~SU06(앞 판의 23514, 자료가 있는 앞 판에서 올리기, 새 값이 없을 때와 있을 때의 되돌리기와 다시 올리기, 홈을 저장하는 중의 이관, `55P03`, 되돌리기의 변이)이다. 시험하지 못한 것: 두 값을 스스로 판정하는 서버(T277-370), 운영 자료.

## 31. 발주서를 보내는 중에 온 취소 (T277-256)

보내기를 시작한 뒤에는 공급처가 그 주문까지 받을 수 있다. 그때 주문을 보류하거나 발주서에서 빼면, 공급처는 보낼 준비를 하는데 우리는 보내지 않은 주문으로 알고, 취소가 철회된 뒤 다음 발주로 한 번 더 보낸다. 그래서 결과가 나올 때까지 취소는 저장만 한다(BR-005, TRN-CAN-46, SCN-CAN-43, R379).

### 31.1 규칙

| 때 | 거부(23514) | 통과 |
| --- | --- | --- |
| 결과를 기다림 | TRN-ORD-05, 발주서에서 빼기(줄 끝내기, 배정 옮기기), TRN-CAN-01·02·03·20·23처럼 취소가 `감지됨`에서 나가는 전이 | 취소의 저장, 고객 철회(TRN-CAN-17), 판매처 거부 확정(TRN-CAN-32), 결과 기록 |
| 보낸 것이 확인됨(TRN-PO-06과 TRN-ORD-08) | TRN-CAN-01·02 | TRN-CAN-03·20. 미가입 공급처이거나 살아 있는 거래 연결로 올리지 않은 발주는 23. DB는 셋을 같게 본다 |
| 받지 못한 것이 확실함 | TRN-CAN-03·20·23 | TRN-ORD-05, 빼기, TRN-CAN-01·02. 받은 파일에 든 주문은 "아직 안 전했어요" 뒤(§23.5) |

처음 보내기와 다시 보내기가 같다. 교환이 끝난 재발송 건의 이행도 같다. 취소를 진행하는 전이는 그 상품주문의 **모든** 이행을 보므로, 재발송을 보내는 중이면 취소도 그 결과를 기다린다. 보류는 그 이행만 본다.

**보낼 수 없는 주문을 실은 채 보내기를 시작하지도 못한다.** 보류됐거나 연결되지 않은 주문, 보내지 않고 취소가 끝난 주문, 양식 고정본으로 확정한 뒤나 보내기를 시작한 뒤에 제외한 주문의 줄이 남은 차수다(§31.4).

**막지 않는 것:** 처음 보내기 전의 재확인에서 뺀 주문(그 차수로 나가지 않는다. 양식 고정본이 있으면 고정본에 없는 줄), 상품이 연결되지 않은 주문, 앞의 전달로 이미 `발주전송됨`인 주문, TRN-ORD-18로 `발주대기`에 돌아온 주문의 옛 줄, 자체 출고(보내는 중이 없다).

**TRN-CAN-01·02가 보는 이행**은 지금 살아 있는 이행이고, 없으면 마지막에 끝난 이행이다. 그래서 발송으로 끝나 `ended_at`까지 찬 주문도 보낸 주문으로 거부한다. 원 이행이 발송으로 끝나고 재발송만 이행중단으로 끝난 주문은 T277-253부터 다른 검사가 거부한다(§32.6).

**취소가 없어도 뺄 수 없다.** 까닭을 모르는 실패에서 발주서를 빼는 TRN-PO-39도 그래서 거부된다. 확실한 실패의 TRN-PO-39는 전과 같다.

### 31.2 "받았는지 확인됨"을 나타내는 저장

새로 저장하는 것은 없다. 시도와 결과를 잇는 법은 §6.7이고, API의 `result_unknown`(`docs/contracts/API.md`)도 같은 저장을 읽는다.

| 뜻 | 저장 |
| --- | --- |
| 받았는지 모름 | 차수가 보내는 중(`전송중`·`사람확인대기`·`판매자발송대기`·`방확인대기`)인 채로 있음. 다음 판의 사건이 없다 |
| 받은 것으로 확인됨 | 그 시도의 TRN-PO-06 |
| 받지 않은 것으로 확인됨 | 그 시도의 TRN-PO-07이고 까닭이 `manual_handoff`·`post_failed`·`link_inactive` 가운데 하나(§27.6.1의 "확실한 실패") |

- **서버는 받았는지 모르는 채 TRN-PO-07을 적지 않는다.** 까닭이 없거나 셋이 아닌 `전달실패`는 정상 서버가 만들지 않는 모습이고, DB는 결과를 기다리는 것으로 본다.
- 받은 차수(`전달됨`)인데 이행이 아직 `발주대기`인 주문도 결과를 기다리는 것으로 본다. TRN-ORD-08을 적으면 풀린다.
- **까닭을 모르는 `전달실패`에 받은 파일과 취소까지 겹치면** 남는 길은 둘이다. "이미 전했어요"(TRN-PO-17)와 고객 철회(TRN-CAN-17, 판매처의 거부 확정 32 포함)다. "아직 안 전했어요"(TRN-PO-33·34)는 취소를 진행하고 줄을 끝내는데, 앞 시도를 받았는지 몰라 둘 다 거부된다. 다시 보내기(TRN-PO-08)도 묻는 중에는 거부된다. 까닭 셋 가운데 하나를 적으면 생기지 않는다.
- **한계:** 모르는 실패를 적고 다시 보내다 확실히 실패하면 앞 시도까지 받지 않은 것으로 읽힌다. 첫 줄의 의무를 지키면 생기지 않는다.

**TRN-CAN-46은 사건으로 남기지 않고 계산한다.** 상태가 바뀌지 않고, 감지한 때는 `claims.observed_at`과 `created_at`에 있다. 사건으로 남기면 클레임의 판만 올라 다른 저장과 부딪히는 일(`40001`)이 는다. "보내는 중에 온 취소"는 취소가 `감지됨`이고 그 주문의 끝나지 않은 줄에서 아래 함수가 참인 것이다.

### 31.3 판정 하나와 쓰는 차례

| 함수 | 뜻 |
| --- | --- |
| `so_send_result_open(p_seller, p_line, p_run_state)` | **판정은 이것 하나다.** 이 발주 줄을 실은 보내기의 결과가 이행에 아직 적히지 않았으면 참. 셋째 값은 이행을 고친 뒤에 부르는 trigger만 넘기는, 고치기 전의 상태다 |
| `so_send_result_guard()` | `claims`·`fulfillment_runs`·`po_lines`·`po_assignments`의 `zz_send_result`. 상품주문과 차수를 직접 잠그고 위 판정이 참이면 거부 |
| `so_cancel_fulfillment_guard()` | 보내기 전의 TRN-CAN-03·20·23과 보낸 뒤의 TRN-CAN-01·02를 거부(§29.1) |
| `so_send_start_guard()` | `purchase_orders`의 `zz_send_start`. §31.4의 보내기 시작 |
| `so_handoff_unanswered(p_seller, p_item)` | 받은 파일을 전했는지 답하지 않았는가. 거부할 때 글만 고른다 |

`so_batch_maybe_sent`(§27.6.1)의 뜻은 바꾸지 않았다. 그 함수는 "그때까지 나갔을 수 있었나"를 이력으로 보고, 새 함수는 "지금 결과를 기다리나"를 본다. 앱 역할은 두 함수를 부를 수 없다.

**쓰는 순간에 본다.** commit 때만 보면 두 길로 지나간다. 보류를 쓰고 `SET CONSTRAINTS … IMMEDIATE`로 검사를 당기는 길과, 먼저 빼고 같은 transaction에서 결과를 적어 끝 모습을 맞추는 길이다. 새 검사는 미룰 수 없는 trigger라 둘 다 거부된다.

**결과와 그 뒤 전이는 한 transaction에 넣어도 된다. 결과를 먼저 쓴다.**

| 쓰는 차례 | 결과 |
| --- | --- |
| TRN-PO-06 → TRN-ORD-08 → TRN-CAN-03 | 저장 |
| TRN-PO-07(확실한 까닭) → TRN-ORD-05 → 줄 끝내기 → TRN-CAN-02 | 저장 |
| TRN-ORD-05나 줄 끝내기나 TRN-CAN-02 → TRN-PO-07 | 먼저 쓴 문장에서 23514 |
| 차수의 상태만 `전달실패`로 바꾸고 사건을 뒤로 미룸 | 까닭을 모르므로 결과를 기다리는 것으로 본다 |

공급처를 바꿔 옮기는 저장(§27.6.1)이 실패 기록과 옮기기를 한 transaction에 받지 않는 것은 그대로다. 거기서는 주문이 **다른 공급처**로 가서, 판정이 틀리면 두 곳이 받는다. 여기서는 주문이 우리 쪽에 보류로 남는다.

### 31.4 조합 표

`verify-send-result.ts`의 SR01이 미가입 공급처와 연결된 공급처, 자체 출고로 565칸을 모두 저장해 본다. 두 공급처의 결과는 같다. ○는 저장이다.

| 차수의 모습 | TRN-ORD-05 | 빼기 | TRN-CAN-01·02 | TRN-CAN-03·20·23 | TRN-CAN-17·32 |
| --- | --- | --- | --- | --- | --- |
| `차수열림`·`전송전확인`·`검토대기` | ○ | ○ | ○ | 보내기 전 | ○ |
| `전송중`(처음, 확실한 실패나 모르는 실패 뒤 다시)·`사람확인대기`·`판매자발송대기`·`방확인대기` | 기다림 | 기다림 | 기다림 | 기다림 | ○ |
| `전달실패`, 확실한 까닭 셋 | ○ | ○ | ○ | 보내기 전 | ○ |
| `전달실패`, 까닭이 없거나 모름, 사람 확인을 기다리다 끝남 | 기다림 | 기다림 | 기다림 | 기다림 | ○ |
| `전달됨`인데 이행이 아직 `발주대기` | 기다림 | 기다림 | 기다림 | 기다림 | ○ |
| `전달됨`·`무응답`·`확인완료`·`링크잠김`·`링크만료`, 전달된 뒤 다시 보내는 중 | 전이 표가 거부 | ○ | 보낸 뒤 | ○ | ○ |
| 자체 출고, 확정하기 전 | ○ | ○ | ○ | 자체 출고라 거부 | ○ |

| 거부 | 글(모두 23514) |
| --- | --- |
| 기다림 | "보내기의 결과가 나오기 전에는 발주를 보류할 수 없음", "… 발주서에서 뺄 수 없음", "… 취소를 진행할 수 없음" |
| 기다림이고 받은 파일도 답하지 않음 | "받은 파일을 전했는지 답하기 전에는 취소를 진행할 수 없음"(§23.5와 같은 글). 빼기는 위의 글 |
| 보내기 전 | "발주를 보내기 전에는 출고 중지를 확인하지 않음" |
| 보낸 뒤 | TRN-CAN-02는 "발주를 보낸 주문의 취소는 발주 전 취소로 처리할 수 없음". TRN-CAN-01만 쓰면 R51의 글이 먼저 난다 |

**받은 파일에 든 주문을 다시 보내다 실패하면** 확실한 실패여도 묻는 중으로 돌아간다(§23.5, TRN-CAN-31). 그때의 취소 진행과 TRN-ORD-05는 전부터 있던 검사가 commit 때 거부한다.

**보내기 시작(R403, R413).** 아래 주문의 끝나지 않은 줄이 있는 차수는 TRN-PO-03·04·08·14로 `전송중`이 되지 못한다.

| 남은 주문 | 거부 글(모두 23514) |
| --- | --- |
| `발주보류`·`매칭필요`·`신규` | "보류됐거나 연결되지 않은 주문이 남은 발주서는 보낼 수 없음" |
| `이행중단`, 이행중단 뒤 가린 주문(TRN-ORD-33). 그 줄이 생긴 뒤에 `발주전송됨`이 된 적이 없을 때만 | "보내지 않고 이행이 중단된 주문이 남은 발주서는 보낼 수 없음" |
| 늦게 제외한 주문. 그 줄이 생긴 뒤에 `발주전송됨`이 된 적이 없을 때만. **고정본이 있는 차수:** 제외했는데 고정본에 든 줄. 처음 보내기에서도 본다. **고정본이 없는 차수:** 처음 보내기를 시작한 뒤에 제외한 줄. 다시 보낼 때만 본다 | "제외한 주문의 줄을 끝내기 전에는 발주서를 보낼 수 없음" |

`DETAIL`은 `order_item_id=<UUID>`이고 걸린 주문이 여럿이면 UUID가 가장 앞선 하나다. 개인정보는 없다. 보류와 보내기를 두 transaction으로 나눠도 같다. 그 줄을 끝내면 나머지를 보낼 수 있고, 줄을 끝내는 것과 보내기를 한 transaction에 넣어도 된다.

- **"그 줄이 생긴 뒤"를 보는 까닭:** 앞 발주서로 나갔다가 품절로 돌아와(TRN-ORD-16·18) 다음 발주서에 실린 주문은 `발주전송됨` 사건이 있어도 이 발주서로는 나가지 않았다.
- **보낸 뒤 취소가 끝난 주문이 든 발주서의 재알림(TRN-PO-14)과 이미 보낸 주문을 제외한 재알림은 저장된다.** 가린 뒤에도 같다.
- **제때 적은 제외는 받는다.** 고정본이 있으면 고정본을 만들기 전에 적은 것, 없으면 처음 보내기까지 적은 것이다. 고정본이 없는 차수는 보내기 시작과 한 transaction이어도 된다. 그런 줄은 보내는 목록에 없으므로 보류됐거나 취소가 끝났어도 보지 않는다. 그 뒤 다시 보낼 때도 같다.
- **늦은 제외를 막는 까닭:** 늦은 제외는 보내는 목록을 바꾸지 못한다. 그대로 보내고 서버가 그 주문에 TRN-ORD-08을 쓰지 않으면 주문은 `발주대기`인데 빼기, TRN-ORD-05, 취소 진행이 모두 거부되어 영영 빠지지 못한다.
- **고정본만 만들고 확정(`frozen_at`)하기 전에 제외하면** 전부터 있던 검사가 그 고정본의 확정을 40001("오래된 생성 snapshot 동결 금지")로 거부한다. 고정본을 새로 만들어 보낸다.
- 판매자가 되살린 제외는 보지 않는다.

**이미 `감지됨`인 취소가 든 발주서의 보내기 시작은 받는다.** 감지와 보내기 시작이 겹친 것과 저장된 모습이 같아 가를 수 없고, 받은 뒤에는 §31.1이 지킨다. 전송 직전 재확인에서 빼는 것은 서버의 몫이다(BR-005).

### 31.5 두 세션과 잠금

새 검사는 상품주문 → 차수(UUID 순) 차례로 직접 `FOR UPDATE`로 잠근 뒤에 읽는다. 다른 trigger가 먼저 잠갔는지, 이름이 앞서는지에 기대지 않는다. 짝 22개를 먼저 저장하는 쪽과 격리 수준을 바꿔 88번 돌렸다. 어긋난 모습과 40P01은 0건이다. 표는 READ COMMITTED이고, REPEATABLE READ의 나중 쪽은 40001이다.

| 짝 | 보내는 쪽이 먼저 | 보내는 쪽이 나중 |
| --- | --- | --- |
| 보내기 시작 ↔ 보류만(TRN-ORD-05) | 보류가 23514 | 보내기 시작이 23514 |
| 보내기 시작 ↔ 보류하고 빼기, 빼기, 취소 진행과 빼기 | 뒤가 23514 | 둘 다 저장. 남은 주문만 나간다 |
| 보내기 시작 ↔ 보류하고 취소 완료, 줄은 남김 | 취소 쪽이 23514 | 보내기 시작이 23514 |
| 다시 보내기 시작(TRN-PO-08) ↔ 제외, 줄은 남김 | 둘 다 저장. 제외는 근거가 되지 않는다 | 보내기 시작이 23514 |
| 보내기 시작 ↔ 취소 감지 | 둘 다 저장. 결과를 기다린다 | 둘 다 저장. 결과를 기다린다 |
| 보냄(TRN-PO-06·ORD-08) ↔ 보류, TRN-CAN-01·02 | 뒤가 23514 | 뒤 쪽이 먼저면 23514, 보냄은 저장 |
| 보냄 ↔ TRN-CAN-03, 빼기 | 둘 다 저장 | 먼저 온 진행이 23514, 보냄은 저장 |
| 확실한 실패 ↔ 보류하고 빼기, TRN-CAN-01·02 | 둘 다 저장 | 먼저 온 진행이 23514, 실패는 저장 |

**서버가 잠그는 차례는 §23.7 그대로다(공급처 → 상품주문 → 발주서).** 줄을 끝내는 저장이 공급처를 먼저 잠그지 않으면 commit 때의 외래 키 검사에서 40P01이 날 수 있다. 이 판 전부터 같고, 차례를 지키면 0건이다. 보내기 시작도 차수 행부터 고치면 보류와 서로 기다릴 수 있으니 `so_lock_mutation_roots`를 먼저 부른다.

### 31.6 할 일 "취소 확인"

만드는 것은 서버(T277-218)다. DB에 더한 것은 없고, 지금 표에 저장되는지만 확인했다(SR09).

**만드는 때(BR-005·TRN-CAN-46, R404).**

| 아는 기한 | 만드는 때 | 급한가 |
| --- | --- | --- |
| 취소 처리 기한 | 그 4시간 전까지 결과를 모를 때 | 급함 |
| 취소 처리 기한은 모르고 발송 기한은 앎 | 발송 기한의 긴급 기준 시각(BR-014)까지 모를 때 | 급함 |
| 둘 다 모름 | 보내기를 시작한 지 10분이 지나도 모를 때 | 급하지 않음 |

기준 시각이 이미 지났어도 **보내기를 시작한 지 10분까지는 만들지 않는다.** 기한이 날짜만 온 값인지는 `claims.deadline_date_only`에 있다(§30.6). 결과가 나오면 닫는다. 결과 기록과 한 transaction에서 닫아도 된다.

**저장.** `exceptions` 한 행이고 원인은 그 클레임이다(`cause_domain='claim'`). 급한 것과 급하지 않은 것(기한이 둘 다 NULL), 급하지 않게 만든 뒤 급해지는 것(TRN-EXC-05), 닫히는 것(04·07)이 저장되고 홈 스냅샷에 담긴다. 같은 원인의 열린 둘째는 `exception_open_cause`가 23505로 거부한다. 다시 보내다 또 모르면 닫은 뒤이므로 새로 만든다. 종류 이름은 API의 `cancel_check`를 쓴다.

**이번 보내기를 시작한 때**는 마지막으로 `전송중`에 들어간 사건의 `recorded_at`이다. DB의 시계가 적는 값이라 `occurred_at`처럼 서버가 준 시각에 흔들리지 않는다. 보내는 중이 아니면 0행이다. `send_version`은 §6.7의 `sendVersion`이다. 색인을 탄다.

<!-- sql:send-started-at -->
```sql
SELECT e.recorded_at AS started_at, e.aggregate_version AS send_version
FROM purchase_orders p
CROSS JOIN LATERAL (SELECT x.recorded_at, x.aggregate_version FROM state_events x
 WHERE x.seller_id = p.seller_id AND x.batch_id = p.id AND x.to_state = '전송중' ORDER BY x.aggregate_version DESC LIMIT 1) e
WHERE p.seller_id = :seller AND p.id = :batch AND p.state IN ('전송중','사람확인대기','판매자발송대기','방확인대기')
```

### 31.7 이미 있는 자료

migration은 있던 행을 고치지 않고 어긋난 행이 있어도 지나간다. 그런 행의 결과 기록과 그 뒤 저장도 막지 않는다. 다만 "줄이 남아 보내지 못함"과 "보내지 않고 이행이 중단됐는데 줄이 남음"의 차수는 그 줄을 끝낼 때까지 보내지 못한다. 늦게 제외한 주문의 줄이 남은 차수도 같다. 이것은 아직 나가지 않아 조회에는 없고, 보낼 때 거부의 `DETAIL`이 알려 준다. 보내는 서버가 없어 0건으로 보지만 운영 DB를 본 것은 아니다. **적용하기 전에 아래 조회를 `sellerorder_owner`로 돌린다. 0건이 아니면 적용을 멈추고 오너에게 묻는다.**

<!-- sql:find-send-mismatch -->
```sql
WITH line AS (
 SELECT l.seller_id, l.order_item_id, l.batch_id, l.fulfillment_id, f.state AS run_state, p.state AS batch_state, p.delivered_at,
  p.state IN ('전송중','사람확인대기','판매자발송대기','방확인대기') AS sending,
  (f.state = '이행중단' OR f.state = '수취인가림' AND f.stopped_at IS NOT NULL) AND NOT EXISTS (SELECT 1 FROM state_events e
   WHERE e.seller_id = l.seller_id AND e.fulfillment_id = l.fulfillment_id AND e.to_state = '발주전송됨' AND e.recorded_at > l.created_at) AS stopped
 FROM po_lines l
 JOIN purchase_orders p ON p.seller_id = l.seller_id AND p.id = l.batch_id AND p.channel_snapshot <> 'self'
 JOIN fulfillment_runs f ON f.seller_id = l.seller_id AND f.id = l.fulfillment_id
 WHERE l.ended_at IS NULL AND NOT so_line_left_out(l.seller_id, l.id)
)
SELECT x.why, x.seller_id, x.order_item_id, x.batch_id FROM (
 SELECT '보내는 중인데 보류됐거나 연결되지 않음' AS why, seller_id, order_item_id, batch_id FROM line
 WHERE sending AND run_state IN ('신규','발주보류','매칭필요')
 UNION ALL
 SELECT CASE WHEN sending THEN '보내는 중인데 이행이 중단됨' ELSE '보내지 않고 이행이 중단됐는데 줄이 남음' END, seller_id, order_item_id, batch_id FROM line
 WHERE stopped
 UNION ALL
 SELECT '보내기가 실패한 까닭을 모름', n.seller_id, n.order_item_id, n.batch_id FROM line n
 WHERE n.batch_state = '전달실패' AND coalesce((SELECT (e.transition_id = 'TRN-PO-07' AND e.reason_code IN ('manual_handoff','post_failed','link_inactive')) IS NOT TRUE FROM state_events e
  WHERE e.seller_id = n.seller_id AND e.batch_id = n.batch_id AND e.to_state = '전달실패' AND e.from_state <> '전달실패' ORDER BY e.aggregate_version DESC LIMIT 1), true)
 UNION ALL
 SELECT '보내는 중인데 취소를 진행함', n.seller_id, n.order_item_id, n.batch_id FROM line n
 WHERE n.sending AND n.delivered_at IS NULL AND n.run_state = '발주대기'
  AND EXISTS (SELECT 1 FROM claims c WHERE c.seller_id = n.seller_id AND c.order_item_id = n.order_item_id AND c.kind = 'cancel' AND c.closed_at IS NULL AND c.cancel_state <> '감지됨')
 UNION ALL
 SELECT '받은 차수인데 이행은 보내기 전', n.seller_id, n.order_item_id, n.batch_id FROM line n
 WHERE NOT n.sending AND n.delivered_at IS NOT NULL AND n.run_state IN ('신규','발주대기','발주보류','매칭필요')
  AND NOT EXISTS (SELECT 1 FROM state_events e WHERE e.seller_id = n.seller_id AND e.fulfillment_id = n.fulfillment_id AND e.transition_id = 'TRN-ORD-18')
 UNION ALL
 SELECT '보류됐거나 연결되지 않았는데 줄이 남아 보내지 못함', seller_id, order_item_id, batch_id FROM line
 WHERE batch_state IN ('차수열림','전송전확인','검토대기','전달실패') AND delivered_at IS NULL AND run_state IN ('신규','발주보류','매칭필요')
 UNION ALL
 SELECT '보낸 뒤인데 발주 전 취소로 처리함', c.seller_id, c.order_item_id, NULL::uuid FROM claims c
 CROSS JOIN LATERAL (SELECT f.state, f.dispatched_confirmed_at FROM fulfillment_runs f WHERE f.seller_id = c.seller_id AND f.order_item_id = c.order_item_id
  ORDER BY f.ended_at DESC NULLS FIRST, f.created_at DESC, f.id LIMIT 1) r
 WHERE c.cancel_state = '판매처처리가능' AND (r.state NOT IN ('신규','매칭필요','발주대기','발주보류','이행중단','수취인가림') OR r.state = '수취인가림' AND r.dispatched_confirmed_at IS NOT NULL)
  AND (SELECT e.transition_id FROM state_events e WHERE e.seller_id = c.seller_id AND e.claim_id = c.id ORDER BY e.aggregate_version DESC LIMIT 1) = 'TRN-CAN-02'
 UNION ALL
 SELECT '이미 나갔을 수 있는 차수에서 빠짐', f.seller_id, f.order_item_id, NULL::uuid FROM fulfillment_runs f
 WHERE f.state IN ('발주대기','발주보류','매칭필요') AND so_run_left_sent(f.seller_id, f.id)
 UNION ALL
 SELECT '이미 나갔을 수 있는 차수에서 빠진 채 이행이 중단됨', l.seller_id, l.order_item_id, l.batch_id FROM fulfillment_runs f
 JOIN po_lines l ON l.seller_id = f.seller_id AND l.fulfillment_id = f.id AND l.ended_at IS NOT NULL
 JOIN purchase_orders p ON p.seller_id = l.seller_id AND p.id = l.batch_id AND p.channel_snapshot <> 'self'
 WHERE (f.state = '이행중단' OR f.state = '수취인가림' AND f.stopped_at IS NOT NULL) AND NOT so_line_left_out(l.seller_id, l.id)
  AND NOT EXISTS (SELECT 1 FROM state_events e WHERE e.seller_id = l.seller_id AND e.fulfillment_id = f.id AND e.to_state = '발주전송됨' AND e.recorded_at > l.created_at)
  AND so_batch_maybe_sent(l.seller_id, l.batch_id, l.order_item_id, greatest(l.ended_at, (SELECT max(e.recorded_at) FROM state_events e
   WHERE e.seller_id = l.seller_id AND e.fulfillment_id = f.id AND e.occurred_at = l.ended_at)))
) x ORDER BY 1, 2, 3, 4
```

조회가 찾는 것은 열 가지다. 정상 자료가 나올 수 있는 것도 있다.

| 까닭 | 읽는 법 |
| --- | --- |
| 보내는 중인데 보류됐거나 연결되지 않음, 보내는 중인데 이행이 중단됨, 보내는 중인데 취소를 진행함 | 공급처가 받을 수 있다. 결과를 알기 전에는 줄을 끝내지 않는다 |
| 보내지 않고 이행이 중단됐는데 줄이 남음, 보류됐거나 연결되지 않았는데 줄이 남아 보내지 못함 | 보내기 전이면 줄을 끝낸다. 이미 받은 차수면 취소가 끝난 주문이 나갔을 수 있으니 공급처에 묻는다 |
| 보내기가 실패한 까닭을 모름 | §31.2. 받았는지 확인하고 다시 보내거나 결과를 적는다 |
| 받은 차수인데 이행은 보내기 전 | TRN-PO-06과 TRN-ORD-08을 나눠 저장하는 짧은 동안의 정상 자료도 나온다. 늦게 제외한 주문을 남긴 채 보내거나 전달함을 적은 것도 여기 나온다(§31.8) |
| 보낸 뒤인데 발주 전 취소로 처리함 | §29.1 |
| 이미 나갔을 수 있는 차수에서 빠짐, 이미 나갔을 수 있는 차수에서 빠진 채 이행이 중단됨 | 앞의 것은 다음 발주로 한 번 더 나갈 수 있고, 뒤의 것은 취소가 끝났는데 공급처가 보낼 수 있다. 공급처에 물어 받았는지 확인하기 전에는 보내지 않는다. 줄을 끝낸 시각을 틀리게 적은 자료와, 늦게 뺀 뒤 나머지를 보낸 차수의 주문(§31.9)은 정상이어도 나올 수 있다 |

TRN-CAN-02만 쓰고 이행을 `발주대기`로 둔 주문은 찾지 않는다(§31.9).

### 31.8 서버가 지킬 것

- (T277-218) 취소를 저장할 때 그 주문이 보내는 중이면 클레임만 저장한다. TRN-ORD-05나 취소 진행을 함께 넣으면 수집 transaction 전체가 실패한다.
- (보내기 서버) 결과를 적은 뒤 그 발주서의 `감지됨`인 취소를 다시 읽어 잇는다. 보냈으면 TRN-PO-06 → TRN-ORD-08 → TRN-CAN-03·20·23, 확실히 실패했으면 TRN-PO-07 → TRN-ORD-05 → 줄 끝내기 → TRN-CAN-01·02다. 받은 파일이 있으면 묻는 중으로 둔다.
- (보내기 서버) 받았는지 모르면 TRN-PO-07을 적지 않는다. 확실한 실패에는 까닭 셋 가운데 하나를 적는다.
- (보내기 서버) 보내기 전에 보류됐거나 연결이 풀렸거나 취소가 끝난 주문의 줄을 끝낸다. 거부되면 `DETAIL`의 상품주문을 다시 읽는다.
- (보내기 서버) **재확인에서 빠지는 주문을 적는 법은 때에 따라 다르다.** 줄을 끝낼 때는 배정 해제를 함께 쓴다.

  | 빠지는 때 | 양식 고정본이 있는 차수 | 고정본이 없는 차수 |
  | --- | --- | --- |
  | 확정하기 전 | 제외를 적고 고정본을 만든다. 이미 만들었으면 새로 만든다 | 제외를 적는다 |
  | 확정한 뒤, 처음 보내기 전 | **줄을 끝낸다** | 제외를 적는다. 보내기 시작과 한 transaction이어도 된다 |
  | 보내기를 시작한 뒤(다시 보내기 TRN-PO-08, 전달함 TRN-PO-17 전) | **줄을 끝낸다** | **줄을 끝낸다** |

- (보내기 서버) 전달함(TRN-PO-17)에서는 DB가 이것을 막지 않는다. 까닭을 모르는 실패에서는 줄을 먼저 끝낼 수 없어서, 막으면 판매자가 이미 전한 파일을 기록할 길이 없다. 그래서 줄을 남긴 채 적으면 그 주문은 보내지도 빼지도 못한다. 확실한 실패에서는 줄을 끝낸 뒤 적으면 된다. 이미 그렇게 저장된 것은 §31.7의 "받은 차수인데 이행은 보내기 전"이 찾는다.
- `recorded_at`과 `created_at`은 적지 않는다.
- (T277-242, 끝남) `발송처리완료`인데 줄이 남은 차수의 보내기 시작도 막는다. 발송 뒤 가린 주문도 같다. 그 줄이 생긴 뒤 `발주전송됨`이 된 주문은 그대로 받는다(§36.4).
- (T277-242, 끝남) TRN-ORD-51도 보내기의 결과가 나온 뒤에만 쓴다. `zz_send_result`가 같은 판정을 쓰고 글은 "보내기의 결과가 나오기 전에는 발송처리완료로 끝낼 수 없음"이다(§36.4).
- (T277-253, 끝남) 재발송의 TRN-ORD-05도 같은 trigger가 막는다. 결과가 나온 뒤의 멈춤은 §32.4, 받은 파일에 든 재발송(TRN-RET-26)은 §33.1, 원 이행이 발송으로 끝나고 재발송만 이행중단인 주문의 취소는 §32.6·§33.2다.

### 31.9 막지 않는 것

- TRN-CAN-02만 쓰고 이행을 `발주대기`로 둔 주문의 보내기 시작. 전부터 같다. 서버는 TRN-ORD-05와 함께 쓴다.
- TRN-PO-06 없이 적은 TRN-ORD-08. 이행이 앞서 적혀도 차수의 결과가 없으면 취소 진행과 빼기는 거부한다.
- 앱이 `created_at`이나 `recorded_at`을 틀리게 적는 것(§27.6.1과 같다).
- **늦게 뺀 주문의 공급처 바꾸기는 풀어 주지 않는다.** 고정본으로 확정한 뒤나 확실한 실패 뒤에 줄을 끝내 뺀 주문은, 나머지를 실은 그 차수가 나가면 다른 공급처로 옮길 때 23514("보내는 중이거나 파일을 받은 차수의 주문은 옮길 수 없음", §27.6.1)다. 이 판 전부터 같다. 같은 공급처의 다음 발주, 보류, 취소는 된다.

### 31.10 적용과 되돌리기

migration은 둘이다. `20261227020000_send_result.sql`은 §31.1과 §29.7의 잠금, `20261227020100_send_start.sql`은 보내기 시작이다. 첫째는 `order_items`, `claims`, `fulfillment_runs`, `po_lines`, `po_assignments`를 이 차례로 잠근다. 쓰는 것은 멈추고 읽는 것은 된다. 둘 다 `lock_timeout`이 5초이고 실패하면 남는 것이 없다. 앱보다 먼저 적용한다.

down은 자료를 보지 않고 되돌린다. 이 판은 거부만 늘렸으므로 이 판에서 저장된 자료는 직전 판도 받던 것이다. 함수 둘의 본문은 직전 판과 글자까지 같아진다. 운영 DB에는 적용하지 않았다.

### 31.11 시험과 잰 것

| 시험 | 보는 것 |
| --- | --- |
| `verify-send-result.ts` (SR01~09) | 조합 565칸, 조건을 하나씩 뺀 변이, 쓰는 차례와 당기기, 돌아가는 길, 보내기 시작(R403·R413), 결과 뒤의 정상 경로, 전에 저장된 자료, 할 일 |
| `verify-send-result-concurrency.ts` (SC01~03) | 두 세션, 잠금과 이름 순서의 변이 |
| `verify-send-result-upgrade.ts` (SU01~04, `db:verify:migrations`) | 어긋난 자료가 있는 적용, 함수의 권한과 본문, 되돌리기 |
| `verify-cancel-close*.ts` | §29의 표에서 바뀐 칸, 회차의 직접 잠금, 하루 규칙의 글 |

- **상품 하나의 주문 1,500건을 옮기는 저장**(`node scripts/measure-supplier-switch.ts 1500 5 1 지금`): `COMMIT` 한 문장이고 기준은 5초다. T277-259까지 든 main과 번갈아 5번씩 쟀다. 부하는 재기 전 → 뒤의 1분 평균이고 CPU는 10개다.

  | 판 | 부하 | `COMMIT` 중앙값(범위) |
  | --- | --- | --- |
  | 이 판 | 5.3 → 6.2 | 2.39초(2.37~2.45) |
  | 이 판 | 5.7 → 7.1 | 2.42초(2.40~2.57) |
  | main | 5.8 → 5.2 | 2.42초(2.39~2.51) |
  | 이 판 | 5.2 → 4.3 | 2.40초(2.39~2.48) |
  | main | 4.3 → 3.8 | 2.44초(2.40~2.60) |

  더한 시간은 없다. 부하가 높을 때는 기준을 넘기도 한다. 부하 24에서 이 판의 중앙값이 5.11초였고, 부하 20~24에서 main의 한 번이 7.02초였다.
- **주문 1,500건을 실은 차수의 보내기 시작**(각 5번, 부하 4): 시작 문장의 중앙값은 TRN-PO-03이 0.30초, TRN-PO-08이 0.31초, 1,500건 모두 전에 제외한 TRN-PO-08이 0.44초다. `COMMIT`은 모두 0.01초 안이다. 보내는 목록은 한 번만 읽는다.
- **새 검사의 실행 계획**: 상품주문·차수·이행·발주 줄·배정·클레임을 2만 건씩, 사건을 6만 건 쌓고 `auto_explain`으로 함수 안의 문장까지 봤다. 쌓은 표는 모두 색인을 탔다. 통째로 훑은 표는 이 자료에서 빈 `po_exclusions`·`asset_order_items`·`batch_handoff_files`·`batch_template_line_snapshots`뿐이다. 가장 오래 걸린 문장이 6.5ms다. 새 색인은 없다.

## 32. 회수와 교환이 끝나는 길, 재발송 건의 멈춤과 종료 (T277-253)

교환을 승인하면 원 주문 옆에 재발송 이행(`fulfillment_runs.kind='replacement'`)이 하나 생기고, 그때부터 교환 클레임과 재발송 이행이 함께 움직인다. 한쪽만 끝나면 물건을 보냈는데 교환이 열린 채 남거나, 환불된 교환의 물건을 한 번 더 보낸다. 이 절은 두 행을 함께 끝내고 함께 멈추게 하는 저장이다(SERVICE_SPEC TRN-RET, TRN-ORD-42·45, SCN-RET-05·10~20). 이 절에서 "교환"은 클레임, "재발송 건"은 우리가 만든 재발송 이행, "원 이행"은 처음 주문의 이행이다.

### 32.1 더한 전이

| 전이 | 뜻 | 짝(같은 transaction) |
| --- | --- | --- |
| TRN-RET-21 `판매처처리대기` → `재발송대기` | 품절로 돌아온 재발송 건의 대체 공급처를 정함 | TRN-ORD-18 |
| TRN-RET-23 `판매자회수안내대기` → `고객철회됨` | 회수를 안내하기 전의 철회 | 없음. 재발송 건이 생기기 전이다 |
| TRN-RET-24 `검수대기` → `고객철회됨` | 검수 전의 철회 | 없음. 위와 같다 |
| TRN-RET-25 `판매처처리대기` → `고객철회됨` | 판매처가 처리하기 전의 철회 | 재발송 건이 품절로 남아 있으면 TRN-ORD-42 |
| TRN-ORD-42 `공급사불가` → `이행중단` | 교환이 끝나 재발송하지 않음 | TRN-RET-05·09·25 가운데 하나. 시각이 같다 |
| TRN-ORD-45 `송장수령` → `발송처리완료` | 재발송의 정상 종료 | TRN-RET-07. 시각이 같다 |

만들지 않은 것: TRN-RET-20·22와 TRN-ORD-40(T277-144), TRN-RET-26. TRN-RET-27은 §34, TRN-RET-28은 §33에서 다룬다.

### 32.2 교환과 재발송 건의 짝

짝은 `so_exchange_run_pairs()` 한곳에 줄로 있다. 새 짝은 여기에 줄을 더한다. 검사는 사건이 들어올 때마다 commit 직전에 돈다.

| 교환의 전이 | 재발송 건의 전이 | 시각 | 교환 쪽만 저장하면 | 재발송 쪽만 저장하면 |
| --- | --- | --- | --- | --- |
| TRN-RET-07 | TRN-ORD-45 | 같음 | 거부 | 거부 |
| TRN-RET-05·09·25 | TRN-ORD-42 | 같음 | 재발송 건이 없거나 앞에서 끝났으면 받음. 끝나지 않은 재발송 건이 있으면 거부 | 거부 |
| TRN-RET-08 | TRN-ORD-16·17 | 달라도 됨 | 거부 | 거부 |
| TRN-RET-21 | TRN-ORD-18 | 달라도 됨 | 거부 | 거부 |

짝과 별도로 마지막 상태도 본다. 한 transaction에서 여러 번 옮긴 묶음도 여기서 걸린다.

- 끝난 교환(`처리완료`, `거부완료`, `고객철회됨`)에 끝나지 않은 재발송 건이 있으면 거부한다.
- 이미 끝난 교환에는 재발송 건을 만들 수 없다. 승인을 읽기 전의 교환에 만드는 것은 받는다(RX07).
- 교환이 `재발송대기`인데 재발송 건이 `공급사불가`면 거부한다.
- TRN-ORD-42와 45는 우리가 만든 재발송 건에만 쓴다. 원 이행이면 거부한다.
- 재발송 건의 송장은 판매처에 반영하지 않는다. TRN-ORD-20·21을 거부하고, `발송처리완료`로 가는 길은 TRN-ORD-45뿐이다.
- TRN-ORD-45에는 바뀌지 않은 송장(`shipments.superseded_at IS NULL`)이 하나 있어야 한다. `current_shipment_id`가 채워졌는지는 DB의 다른 곳도 검사하지 않으므로 여기서도 보지 않는다.
- 반품은 재발송을 기다리지 않는다. 반품의 TRN-RET-06·07·08·21을 거부한다.
- 종결 시각은 주문한 때보다 하루까지만 이르다(§29.5와 같은 까닭).

**재발송 건이 없는 교환.** 판매처가 재발송을 새 주문으로 만들었으면 TRN-RET-07만 저장한다. 품절로 돌아옴(TRN-RET-08)과 대체 공급처(21)는 재발송 건의 전이가 있어야 하므로 재발송 건이 없으면 거부한다(RX07). 승인을 읽은 적 없이 바로 교환 완료가 읽혔으면 `판매처처리대기`에서 TRN-RET-05로 닫는다(R444). 앞 교환의 재발송이 끝난 주문의 새 교환도 같다. 앞 교환의 재발송은 다른 클레임을 가리켜 섞이지 않는다. **`접수감지`·`회수진행`·`검수대기`에서 읽힌 교환 완료는 갈 전이가 없다.** 상태를 바꾸지 않는다.

**교환이 반품으로 바뀐 때.** 클레임의 종류를 바꾸지 않는다(§29.7). `판매처처리대기`면 TRN-RET-05로 닫고, `재발송대기`면 아래 §32.3의 값으로 남긴다.

**조합.** 재발송 건이 있는 교환에서 저장되는 것만 적는다. 나머지 칸은 모두 거부이고 공급처 종류 셋(직접 출고, 미가입, 연결됨)이 같다.

| 재발송 건의 상태 | 정상 종료(RET-07+ORD-45) | 교환 완료·거부·철회(RET-05·09·25+ORD-42) | 품절로 돌아옴(RET-08+ORD-16·17) | 대체 공급처(RET-21+ORD-18) |
| --- | --- | --- | --- | --- |
| `발주대기`, `발주보류` | — | — | — | — |
| `발주전송됨`, `공급사확인` | — | — | 저장 | — |
| `출고중지요청`, `출고중지됨` | — | — | — | — |
| `공급사불가`(교환은 `판매처처리대기`) | — | 저장 | — | 저장 |
| `송장수령` | 저장 | — | — | — |
| `송장오류` | TRN-ORD-23으로 `송장수령`이 된 뒤 | — | — | — |

재발송 건이 없는 반품과 교환은 `접수감지`에서 15, `판매자회수안내대기`에서 23, `회수진행`에서 16, `검수대기`에서 24, `판매처처리대기`에서 05·09·25로 끝난다.

### 32.3 교환을 승인한 뒤 판매처가 알린 다른 결과

교환이 `재발송대기`일 때 판매처가 다르게 끝났다고 알리면 클레임의 상태는 그대로 두고 두 열에 적는다. 할 일 "클레임 확인 필요"(`claim_check`)의 근거다.

| 열 | 값 |
| --- | --- |
| `claims.exchange_outcome` | `rejected`(거부), `returned`(반품으로 바뀜), `withdrawn`(고객 철회), `done`(교환 완료인데 우리에게 검증된 송장이 없음). NULL이면 승인 그대로 |
| `claims.exchange_outcome_at` | 판매처가 끝났다고 알린 시각. 없으면 우리가 처음 확인한 시각 |

- 둘은 함께 있거나 함께 비어 있고, `재발송대기`인 교환에만 있다(CHECK `claims_exchange_outcome`). `재발송대기`를 떠나는 UPDATE에서 두 열을 함께 비운다.
- 같은 값을 다시 읽으면 시각을 바꾸지 않는다. 비웠다가 같은 값을 다른 시각으로 다시 적는 묶음도 거부한다. 다른 값이면 그 값의 시각을 적는다. 교환 승인으로 돌아오면 비운다.
- 시각은 앞날이거나 무한할 수 없고, 교환 승인(TRN-RET-06)보다 하루 넘게 이를 수 없다. 이 시각에서 30일을 세므로 이르면 받는 사람 정보가 곧바로 지워진다.

**이력(`claim_exchange_outcomes`).** 두 열이 바뀔 때마다 DB가 한 줄을 남긴다. 비운 것은 `outcome`이 빈 줄이다. 앱은 읽기만 하고 누구도 고치거나 지우지 못한다. 판매자 격리와 5년 파기는 클레임을 따른다. 새 표를 둔 까닭은 셋이다. `state_events`는 상태가 바뀐 기록이라 상태가 그대로인 이 일을 담지 못하고 대상 열을 늘리지 않기로 했다(§19.27.3). `audit_events`는 앱이 쓰는 기록이라 빠져도 DB가 모른다. `claim_reads` 같은 원문은 우리 네 값으로 옮긴 것이 아니다.

**늦은 송장(TRN-RET-07).** 그 transaction이 시작될 때의 값이 비었거나 `done`일 때만 받는다. 나머지 셋은 한 transaction에서 비우거나 `done`을 거쳐도 거부한다. 판매처 값이 거부에서 교환 완료로 바뀌었으면 그 값을 먼저 commit하고 다음 transaction에서 닫는다.

### 32.4 재발송 건의 멈춤과 재개

**확인 필요인 교환의 재발송 건은 `발주대기`로 남지 않는다.** 값을 적는 transaction이 TRN-ORD-05까지 함께 저장한다. 보류하면 발주서에서도 뺀다(줄 끝내기와 배정 해제).

| 재발송 건 | 값을 적을 때 | 그 뒤 |
| --- | --- | --- |
| `발주대기` | TRN-ORD-05와 함께 | 승인으로 돌아오면 비우고 TRN-ORD-06 |
| 보내는 중, 까닭을 모르는 실패 | 값만 적는다. TRN-ORD-05는 거부된다(§31.1) | 받았으면 그대로 TRN-ORD-08. 받지 않은 것이 확실하면 TRN-PO-07과 TRN-ORD-05를 함께. 까닭을 모르는 실패에서 다시 보내기(TRN-PO-08)는 받는다 |
| 받은 파일에 듦 | §33.1을 우선 적용한다. 결과를 적고 발주서의 전달 여부를 묻는다. 답 전에는 TRN-ORD-05와 별도 `claim_check`를 저장하지 않는다 | "아직 안 전했어요"(TRN-PO-33·34)는 해당 줄을 보류하고 뺀다. "이미 전했어요"(TRN-PO-17)는 기존 직접 확인으로 이어진다 |
| `매칭필요` | 값만 적는다. 취소가 와도 매칭필요로 둔다 | 연결하면 TRN-ORD-03과 TRN-ORD-05를 한 transaction에. 취소가 열려 있으면 TRN-ORD-48 하나 |
| 직접 출고의 `발주대기` | TRN-ORD-05와 함께 | 값을 적은 뒤의 발송 확정(TRN-ORD-37)은 거부. 확정한 뒤에 읽은 값은 받음 |
| 이미 보냄(`발주전송됨` 이후) | 값만 적는다. 멈추지 않는다 | 품절로 돌아오면 비우며 TRN-RET-08, 그 뒤 §32.2 |

- 재발송 건의 TRN-ORD-05는 그 교환이 확인 필요이거나 **다른** 클레임이 열려 있을 때만 받는다. 그 transaction에서 처리해 끝낸 클레임도 열려 있던 것으로 본다. 자기 교환이 열린 것만으로는 멈추지 않는다.
- 재발송 건의 TRN-ORD-06은 두 까닭이 모두 없을 때만 받는다.
- 확인 필요인데 `발주대기`인 채로 보내기를 시작하는 것(TRN-PO-03·04, 까닭을 아는 실패의 08)도 거부하고 `DETAIL`에 상품주문을 준다.
- 멈춤의 앞뒤는 `exchange_outcome_at`이 아니라 `recorded_at`으로 가른다. 판매처의 시각은 우리가 읽은 때보다 이르다.
- 대체 공급처를 이미 정한 재발송 건은 `재발송대기`이므로 교환 완료가 읽혀도 닫지 않고 `done`으로 멈춘다.

### 32.5 받는 사람 정보의 30일과 기록의 5년

원 주문의 기한이다. 재발송 주소의 새 표(§19.29.11)는 T277-170이 만든다.

| 때 | 30일을 세는 시각 |
| --- | --- |
| 정상 종료, 교환 완료·거부·철회로 끝남 | 이행과 클레임이 끝난 시각 가운데 가장 늦은 것 |
| 확인 필요로 남음 | `exchange_outcome_at`과 이미 끝난 것 가운데 가장 늦은 것. 재발송 건이 아직 끝나지 않았어도 센다 |
| 확인 필요가 늦은 송장으로 정상 종료 | 정상 종료의 시각 |
| 교환 승인으로 돌아옴 | 비움 |
| 다른 클레임이 열려 있음 | 비움. 그 클레임이 끝난 뒤 다시 센다. 예외는 확인 필요로 남은 그 교환뿐이다 |

5년은 그 30일이 끝난 때부터다.

**이미 가린 주문.** 지운 정보와 가린 시각, 그때의 기준(`retention_base_at`)은 바뀌지 않는다. 확인 필요가 근거였던 주문만 기록의 5년(`record_purge_due_at`)을 다시 센다. 승인으로 돌아오면 비우고 실제로 끝난 때부터 다시 센다. 그래서 이 주문에서만 `record_purge_due_at`이 `retention_base_at` + 5년과 다를 수 있다(CHECK `retention_order_clock`). 그 밖의 가린 주문은 새 클레임이 와도 전과 같다.

**5년 파기.** 확인 필요로 남은 교환은 닫히지 않아도 파기를 막지 않는다. 다른 열린 클레임이 있으면 전과 같이 `55000`으로 멈춘다. 파기는 이력 줄까지 지운다.

가린 단계의 근거 이름(`retention_steps.basis_event_key`)은 종결 사건의 id로 만드는데 확인 필요에는 종결 사건이 없다. 그래서 마지막 이력 줄의 id를 함께 넣는다.

### 32.6 회수·교환이 있는 주문에 온 취소

아래 표는 T277-253 판에서 본 결과다. 현재의 송장 수령 전 취소와 이미 끝난 품절 재발송의 예외는 §33.2를 따른다.

- 원 이행의 상태마다 가는 길은 회수나 교환이 없을 때와 같다(§29.2). 회수 중이거나 철회·거부된 뒤여도 같다. 교환과 취소가 같은 번호를 써도 회차는 종류마다 따로 센다. 반품·교환의 회차는 T277-304다.
- **원 이행이 발송으로 끝났고 재발송 건은 앞에서 이미 이행중단으로 끝난 주문**의 새 취소는 TRN-CAN-42로만 간다. `감지됨`을 떠나는 다른 길은 고객 철회(TRN-CAN-17)와 거부(32)뿐이다. 끝난 재발송 건은 취소의 근거가 아니고 그 출고 중지를 물을 것도 없으므로 TRN-CAN-01·02·39와 03·20·23을 거부한다. TRN-CAN-28과 직접 출고의 03·20·23은 전부터 `so_self_dispatch_guard`가 거부한다. TRN-CAN-09·21·29도 재발송 건이 앞에서 끝났으면 거부하고, **그 취소와 함께 재발송 건을 지금 끝내면** 받는다.
- **취소가 열려 있으면 재발송 건만 먼저 끝낼 수 없다.** 재발송 건을 취소 때문에 끝내는 TRN-ORD-07·19·28은, 그 transaction이 끝날 때 그 상품주문에 끝나지 않은 취소가 남으면 `23514`(`이행중단과 함께 처리하지 않은 취소가 남음`)로 거부한다. 원 이행의 이행중단에 있던 규칙(§29)과 같다. 먼저 끝내면 판매처가 이미 완료한 취소를 닫을 길이 없고, 되돌릴 수도 없으며, 30일의 기한이 비어 받는 사람 정보가 남기 때문이다. 저장되는 것은 아래다(CX05).
  - 그 취소의 완료(TRN-CAN-01·09·21·29)를 한 transaction에 함께 저장한 것. 문장의 차례는 상관없다.
  - `출고됨`으로 끝난 취소(TRN-CAN-05·08·26)를 함께 저장한 것과, 앞에서 이미 `출고됨`인 취소가 남은 것. 반송 처리(TRN-CAN-22)를 기다린다.
  - 열린 취소가 없는 것.
  - **TRN-ORD-42는 이 규칙에 들지 않는다.** 취소가 열린 채 교환이 거부·철회·완료로 끝나는 것은 정당하다.
- **이 판 전에 재발송 건이 먼저 끝난 취소.** 새로 생기지 않고 이미 있는 자료로만 남는다. §32.9의 조회가 찾는다. 그 취소가 갈 수 있는 곳은 아래뿐이다(CX04).

| 그 취소의 상태 | 갈 수 있는 곳 | 취소가 완료됐을 때 닫는 길 |
| --- | --- | --- |
| `판매처처리가능` | 철회(TRN-CAN-18), 거부(33) | 없음. 적용하기 전에 오너에게 묻는다(§32.9) |
| `출고확인중` | 철회(19), 거부(34), `출고됨`(05·26), `판매처처리가능`(04·25), `판매자확인필요`(06) | 05·26으로 `출고됨`이 된 뒤 TRN-CAN-22. 04·25로 가면 위 줄처럼 막힌다 |
| `판매자확인필요` | 철회(30), 거부(36), `출고됨`(08), `판매처처리가능`(07) | 08로 `출고됨`이 된 뒤 TRN-CAN-22. 07로 가면 막힌다 |
| `판매자전달대기` | 철회(37), 거부(35), `판매자확인필요`(27) | 27로 `판매자확인필요`가 된 뒤 위와 같음 |

- 아래는 같은 행에서 직전 판과 견준 결과다(XU04). 거부로 바뀐 것은 둘이다. 재발송 건이 앞에서 끝난 주문의 새 취소(마지막 줄의 TRN-CAN-01·02·03·20·23)와, 취소를 열어 둔 채 재발송 건만 끝내는 저장(마지막 칸)이다. 표 밖에서는 앞에서 재발송 건이 끝난 취소의 TRN-CAN-09·21·29도 거부로 바뀌었다(CX01). 미가입 공급처로 견줬다. 표에 없는 TRN-CAN-28(직접 출고 전용)은 모든 줄에서 거부, 17과 32는 모든 줄에서 저장이고 두 판이 같다.

| 재발송 건의 상태 | TRN-CAN-01만(재발송 건을 끝내지 않음) | TRN-CAN-02 | TRN-CAN-03·20·23 | TRN-CAN-39 | TRN-CAN-42 | TRN-CAN-01과 재발송 건의 끝을 함께 | 취소를 열어 둔 채 재발송 건만 끝냄 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `발주대기` | 거부 | 저장 | 거부 | 거부 | 저장 | 저장(TRN-ORD-05, 07) | **직전 판 저장 → 거부** |
| `발주보류` | 거부 | 저장 | 거부 | 거부 | 저장 | 저장(TRN-ORD-07) | **직전 판 저장 → 거부** |
| `발주전송됨` | 거부 | 거부 | 저장 | 거부 | 저장 | — | — |
| `출고중지됨` | 거부 | 거부 | 저장 | 거부 | 저장 | 저장(TRN-ORD-28) | **직전 판 저장 → 거부** |
| `공급사불가`(교환은 `판매처처리대기`) | 거부 | 거부 | 거부 | 거부 | 저장 | 저장(TRN-ORD-19) | **직전 판 저장 → 거부** |
| 앞에서 `이행중단`으로 끝남 | **직전 판 저장 → 거부** | **직전 판 저장 → 거부** | **직전 판 저장 → 거부** | 거부 | 저장 | — | — |

취소와 함께 재발송 건을 끝낸 뒤 교환은 `재발송대기`나 `판매처처리대기`로 열린 채 남는다. 그 교환의 끝은 T277-304가 정한다. 그동안 판매처가 결과를 알리면 `판매처처리대기`에서는 TRN-RET-05·09·25로 닫히고 `재발송대기`에서는 §32.3의 값이 된다.

### 32.7 "회수한 물건을 고객에게 돌려보내기"

`exceptions.kind='send_back_to_customer'`이고 원인은 끝난 클레임(`cause_domain='claim'`), 대상은 그 상품주문 하나다. **여닫는 것은 서버의 일이다.** 언제 여닫는지는 API.md §23이 정한다. DB는 열면 안 되는 것만 거부한다.

| 거부(23514) | 까닭 |
| --- | --- |
| 원인이 `거부완료`나 `고객철회됨`인 반품·교환이 아님 | `처리완료`의 물건은 공급처가 갖는다. `재발송대기`에 남은 거부·철회는 아직 끝나지 않았다 |
| 대상이 없거나, 둘이거나, 다른 상품주문임 | — |
| 그 상품주문에 이미 열린 것이 있음 | 하나만 연다 |
| 아직 돌려보내지 않은 물건이 없음 | 그 상품주문의 모든 반품·교환에서 마지막 도착·검수(TRN-RET-02·03·19·20)가 마지막 `처리완료`와 마지막 "돌려보냈어요"(`해결됨`)보다 뒤여야 한다. `recorded_at`으로 견준다. 저절로 닫힌 것(`자동해소됨`)은 돌려보낸 것이 아니다 |

도착 기록 없이 `판매처처리대기`로 간 TRN-RET-04는 API.md의 목록에 없으므로 물건이 있는 것으로 세지 않는다. DB는 열어야 하는데 열지 않은 것, 새 반품이 들어왔는데 닫지 않은 것을 막지 않는다.

### 32.8 두 세션과 잠금

새 검사는 모두 상품주문 행을 직접 잠근 뒤에 읽는다. 서버는 전과 같이 `so_lock_mutation_roots`를 먼저 부른다(공급처 → 상품주문 → 차수). 부르지 않고 클레임부터 고치면 클레임 행 → 상품주문 행의 차례가 되어, 상품주문을 먼저 잠근 다른 저장과 같은 클레임을 두고 교착할 수 있다.

| 겹친 저장 | 앞이 먼저 | 뒤가 먼저 |
| --- | --- | --- |
| 교환 종결(품절, 거부) ↔ 재발송 송장 받기 | 송장은 앞 상태가 아니어서 거부 | 종결이 앞 상태가 아니어서 거부 |
| 교환 종결(철회) ↔ 대체 공급처 | 뒤쪽 거부 | 뒤쪽 거부 |
| 확인 필요(이미 보냄) ↔ 재발송 송장 받기 | 둘 다 저장 | 둘 다 저장 |
| 확인 필요와 보류 ↔ 보내기 시작 | 줄을 남겼으면 보내기 거부, 뺐으면 저장 | 보류 거부. 값만 적고 결과를 기다린다 |
| 확인 필요 ↔ 확실한 실패 | 실패만 적으면 거부. 다시 읽고 보류를 함께 적는다 | 값만 적으면 거부. 보류와 함께 적는다 |
| 늦은 송장의 정상 종료 ↔ 값이 거부로 바뀜 | 값 쓰기 거부(이미 끝남) | 정상 종료 거부 |
| 늦은 송장의 정상 종료 ↔ 승인으로 돌아옴 | 둘 다 저장 | 둘 다 저장 |
| "이미 전했어요" ↔ 승인으로 돌아옴 | 둘 다 저장 | 둘 다 저장 |
| 재개 ↔ 다시 확인 필요 | 값만 적으면 거부 | 재개 거부 |
| 취소 감지 ↔ 회수 종결 | 둘 다 저장. 기한은 취소가 끝날 때까지 빔 | 같음 |
| 취소 감지 ↔ 재발송 건만 끝내기(TRN-ORD-28) | 끝내기 거부. 취소와 함께 끝낸다(§32.6) | 둘 다 저장. 그 취소는 TRN-CAN-42로 간다 |
| 같은 결과를 두 번 읽음 | 한 줄만 남음. 시각이 다르면 나중 것 거부 | 같음 |
| 같은 클레임을 두 번 읽음 | 한 줄만 남음(23505) | 같음 |
| 돌려보내기를 둘이 엶 | 하나만 열림 | 같음 |

REPEATABLE READ의 나중 쪽은 모두 40001이다. 위 표의 교환 짝(XC01)은 두 세션이 모두 `so_lock_mutation_roots`를 먼저 부른 것이고, 그때 교착(40P01)은 없었다. 두 세션이 그 자리에서 줄을 서기 때문이다. **먼저 부르지 않으면 교착이 난다.**

| 엇갈린 차례(XC04) | `so_lock_mutation_roots`를 먼저 부름 | 부르지 않음 |
| --- | --- | --- |
| A가 재발송 이행을 옮김 → B가 그 교환 클레임을 고침 → A가 그 클레임을 옮김 | B가 A를 기다린다. 8번 모두 교착 없음 | 8번 모두 한쪽이 40P01이고 다른 쪽은 저장된다 |

직전 판도 같다(XU04). 이행을 옮기는 저장은 상품주문을 잡은 채 클레임을 기다리고, 클레임을 고치는 저장은 클레임을 잡은 채 상품주문을 기다린다. 어긋난 저장은 남지 않으므로 이 판은 고치지 않았다. 서버는 먼저 잠그고, 그래도 40P01을 받으면 transaction을 처음부터 다시 한다.

### 32.9 이미 있는 자료

migration은 있던 행을 고치지 않고 어긋난 행이 있어도 지나간다. 교환과 재발송 건을 만드는 서버 코드가 없어 0건으로 보지만 운영 DB를 본 것은 아니다. **적용하기 전에 아래 조회를 `sellerorder_owner`로 돌린다. 0건이 아니면 적용을 멈추고 오너에게 묻는다.** 아래 행의 다른 열은 적용한 뒤에도 고칠 수 있지만, 대부분 보통의 저장으로는 끝낼 수 없다.

<!-- sql:find-exchange-mismatch -->
```sql
SELECT x.why, x.seller_id, x.order_item_id, x.claim_id FROM (
 SELECT '교환은 끝났는데 재발송이 남음' AS why, c.seller_id, c.order_item_id, c.id AS claim_id FROM claims c
 JOIN fulfillment_runs r ON r.seller_id = c.seller_id AND r.replacement_claim_id = c.id AND num_nonnulls(r.dispatched_confirmed_at, r.stopped_at) = 0
 WHERE c.closed_at IS NOT NULL
 UNION ALL
 SELECT '재발송은 발송으로 끝났는데 교환이 남음', c.seller_id, c.order_item_id, c.id FROM claims c
 JOIN fulfillment_runs r ON r.seller_id = c.seller_id AND r.replacement_claim_id = c.id AND r.dispatched_confirmed_at IS NOT NULL
 WHERE c.closed_at IS NULL
 UNION ALL
 SELECT '재발송이 품절인데 교환은 재발송을 기다림', c.seller_id, c.order_item_id, c.id FROM claims c
 JOIN fulfillment_runs r ON r.seller_id = c.seller_id AND r.replacement_claim_id = c.id AND r.state = '공급사불가'
 WHERE c.return_state = '재발송대기'
 UNION ALL
 SELECT '재발송 송장을 판매처에 반영하는 중', r.seller_id, r.order_item_id, r.replacement_claim_id FROM fulfillment_runs r
 WHERE r.kind = 'replacement' AND r.state IN ('송장반영중', '반영확인필요')
 UNION ALL
 SELECT '반품이 재발송을 기다림', c.seller_id, c.order_item_id, c.id FROM claims c
 WHERE c.kind = 'return' AND c.return_state = '재발송대기'
 UNION ALL
 SELECT '주문보다 하루 넘게 일찍 끝남', c.seller_id, c.order_item_id, c.id FROM claims c
 JOIN order_items i ON i.seller_id = c.seller_id AND i.id = c.order_item_id
 JOIN orders o ON o.seller_id = i.seller_id AND o.id = i.order_id
 WHERE c.kind IN ('return', 'exchange') AND c.closed_at < o.ordered_at - interval '1 day'
 UNION ALL
 SELECT '끝난 재발송을 근거로 취소를 진행함', c.seller_id, c.order_item_id, c.id FROM claims c
 JOIN fulfillment_runs f ON f.seller_id = c.seller_id AND f.order_item_id = c.order_item_id AND f.kind = 'primary' AND f.dispatched_confirmed_at IS NOT NULL
 CROSS JOIN LATERAL (SELECT r.id, r.kind, r.stopped_at FROM fulfillment_runs r WHERE r.seller_id = c.seller_id AND r.order_item_id = c.order_item_id
  ORDER BY r.ended_at DESC NULLS FIRST, r.created_at DESC, r.id LIMIT 1) l
 WHERE l.kind = 'replacement' AND l.stopped_at IS NOT NULL AND c.cancel_state IN ('판매처처리가능', '출고확인중', '판매자전달대기', '판매자확인필요', '취소완료')
  AND NOT EXISTS (SELECT 1 FROM state_events d JOIN state_events s ON s.seller_id = d.seller_id AND s.fulfillment_id = l.id AND s.to_state = '이행중단' AND s.transaction_id = d.transaction_id
   WHERE d.seller_id = c.seller_id AND d.claim_id = c.id AND d.to_state = '취소완료')
) x ORDER BY x.why, x.seller_id, x.order_item_id
```

| 까닭 | 적용한 뒤 |
| --- | --- |
| 교환은 끝났는데 재발송이 남음 | 재발송 건은 송장까지 옮길 수 있지만 끝낼 수 없다 |
| 재발송은 발송으로 끝났는데 교환이 남음, 재발송이 품절인데 교환은 재발송을 기다림 | 짝을 만들 수 없어 닫히지 않는다. §32.3의 값은 적을 수 있다 |
| 재발송 송장을 판매처에 반영하는 중 | 반영 결과를 적어도 끝나지 않는다 |
| 반품이 재발송을 기다림 | 갈 전이가 모두 거부된다 |
| 끝난 재발송을 근거로 취소를 진행함 | 취소의 다섯 상태(`판매처처리가능`, `출고확인중`, `판매자전달대기`, `판매자확인필요`, `취소완료`)를 모두 찾는다(XU01). `취소완료`는 그대로다. 나머지는 §32.6의 표에 있는 길만 된다. `판매처처리가능`이면 철회(TRN-CAN-18)와 거부(33)뿐이다 |

확인 필요를 만들지 않은 `재발송대기`의 다른 결과는 DB에 흔적이 없어 이 조회로 찾지 못한다. 판매처에서 다시 읽어야 한다.

### 32.10 서버가 지킬 것

- (T277-218) 판매처의 원문을 §32.3의 네 값으로 옮긴다. 값, TRN-ORD-05, 줄 끝내기와 배정 해제, 할 일 `claim_check`를 한 transaction에 저장한다. 보내는 중이면 값과 할 일만 저장한다. 받은 파일에 든 줄은 **§33.1을 우선 적용**해 교환 결과를 기록하고 발주서의 전달 여부를 묻는다. 답 전에는 별도 `claim_check`를 저장하지 않으며 답한 뒤 최신 조건으로 할 일을 판정한다. 같은 값을 다시 읽으면 두 열을 쓰지 않는다. 할 일을 만들지 않은 것은 DB가 막지 않는다.
- (T277-218) `접수감지`·`회수진행`·`검수대기`에서 교환 완료를 읽으면 옮길 전이가 없다. 상태를 바꾸지 않는다.
- (T277-218) 승인으로 돌아오면 두 열을 비우고 TRN-ORD-06과 할 일 닫기를 함께 저장한다. 다른 클레임이 열려 있으면 비우기만 한다.
- (T277-218·144) 거부나 철회로 닫을 때 §32.7의 조건이면 돌려보내기를 같은 transaction에서 열고, 같은 상품주문에 반품·교환이 새로 들어오면 닫는다.
- (T277-218) **이미 지난 가림 기한을 승인으로 되살리지 않는다.** 교환 승인으로 돌아온 값을 저장하기 전에, 기한(`mask_due_at`)이 지났는데 아직 가리지 않은 행이면 같은 transaction에서 `so_purge_pii('order_item', …)`를 먼저 부르고 그 뒤에 두 열을 비운다. DB는 시각에 따라 다르게 셈하지 않으므로 먼저 가리지 않으면 지난 기한도 비워지고 받는 사람 정보가 더 남는다. 먼저 가리면 가린 채로 기한이 그대로 남는다(ER02). `so_purge_pii`는 `sellerorder_cleanup`만 부를 수 있고 `sellerorder_app`은 그 역할이 아니다. 한 transaction에서 역할을 바꾸려면(`SET LOCAL ROLE`) 두 역할을 모두 가진 연결이 필요하다.
- (T277-218) 도착이나 검수 기록 없이 철회(TRN-RET-15·16·23·25)나 거부(TRN-RET-09)로 끝나면 원 공급처에 회수가 취소됐다고 알린다(SERVICE_SPEC, R282). 언제 누구에게 알리는지는 기획과 API.md를 따르고 DB는 보내지 않은 것을 막지 않는다. 기록이 있었는지는 그 클레임의 사건(TRN-RET-02·03·19·20)으로 알 수 있어 이 판정에 더 저장할 것은 없다.
- (취소를 저장하는 서버) 취소 때문에 재발송 건을 끝내는 TRN-ORD-07·19·28은 그 취소의 완료(TRN-CAN-01·09·21·29)나 `출고됨`(05·08·26)과 한 transaction에 저장한다. 재발송 건만 먼저 끝내면 DB가 거부한다(§32.6).
- (보내기 서버) 결과를 적기 전에 그 차수에 든 재발송 건의 교환을 읽는다. 확인 필요이고 확실한 실패면 TRN-PO-07과 TRN-ORD-05를 한 transaction에 저장한다. 따로 저장하면 첫째가 거부된다.
- (T277-144) 회수를 안내하는 길(TRN-RET-01·17)을 그 발주의 공급처가 살아 있는 거래 연결인지로 고르는 것은 DB가 검사하지 않는다. 근거가 되는 표가 그 작업에서 생긴다.
- `recorded_at`과 `created_at`은 적지 않는다.

### 32.11 막지 않는 것

- 재발송 건이 없는 교환의 TRN-RET-07. 판매처가 새 주문으로 만든 재발송과 우리가 만들지 않은 재발송을 DB가 가를 수 없다.
- 살아 있는 재발송 건의 TRN-CAN-42는 송장 수령을 기준으로 한다(§33.2).
- 값이 있는 재발송 건을 보류하고 줄을 남긴 것. 그 차수의 보내기 시작이 거부된다(§31.1).

### 32.12 적용과 되돌리기

migration은 `20261228030000_return_exchange.sql` 하나다. `order_items`와 `claims`는 읽기까지, `fulfillment_runs`·`exceptions`·`exception_targets`·`state_events`는 쓰기를 잠근다. `lock_timeout`은 5초이고 실패하면 남는 것이 없다. 앱보다 먼저 적용한다. 있던 행은 고치지 않는다.

down은 새 전이(TRN-RET-21·23·24·25, TRN-ORD-42·45)의 사건이나 `claim_exchange_outcomes`의 줄이 하나라도 있으면 `55000`으로 거부한다. 없으면 구조와 함수 본문이 직전 판과 글자까지 같아진다. 운영 DB에는 적용하지 않았다.

### 32.13 시험과 잰 것

| 시험 | 보는 것 |
| --- | --- |
| `verify-return-exchange.ts` (RX01~08) | 전이, 끝나는 길 210칸, 짝, 재발송 상태 120칸, 두 번째 재발송, 수집 시각의 근거, 재발송 건이 없는 교환과 재발송 건을 만들 때의 검사, 상품주문의 판과 결과 시각의 하한 |
| `verify-exchange-outcome.ts` (EO01~07) | 값과 이력, 멈춤과 재개, 보내는 중과 받은 파일, 늦은 송장, 품절로 돌아온 뒤의 끝 |
| `verify-exchange-retention.ts` (ER01~03) | 30일과 5년을 실제로 가리고 파기까지, 이미 가린 주문 |
| `verify-exchange-beside.ts` (SB01~03, CX01~05) | 돌려보내기, 회수·교환이 있는 주문의 취소, 취소를 두고 재발송 건만 끝내는 저장의 거부, 앞 판에서 재발송 건이 먼저 끝난 취소의 남은 길 |
| `verify-exchange-concurrency.ts` (XC01~05) | 두 세션, 먼저 잠근 때와 잠그지 않은 때의 엇갈림 |
| `verify-return-exchange-upgrade.ts` (XU01~05, `db:verify:migrations`) | 어긋난 자료가 있는 적용, 직전 판과 견준 취소, 되돌리기 |

- **상품 하나의 주문 1,500건을 옮기는 저장**(`node scripts/measure-supplier-switch.ts 1500 5 1 지금`, 다른 시험 없이 5번씩): `COMMIT` 한 문장의 중앙값이 직전 판 2.51초(2.47~2.68), 이 판 2.48초(2.47~2.58)다. 기준은 5초다. 부하의 1분 평균은 재기 전 4.0과 4.4, 뒤 4.4와 4.2다. 그 뒤 고친 취소의 거부(§32.6)는 취소의 사건에서만 돌아 이 저장이 지나지 않으므로 다시 재지 않았다.
- **실행 계획**(한 판매자에 상품주문 2만, 클레임 2만, 이행 4만, 사건 30만, 돌려보내기 2만): 새 검사와 고친 검사는 상품주문, 클레임, 이행, 사건, 예외, 이력을 모두 색인으로 찾았다. 통째로 훑은 것은 행이 몇 개뿐이던 표다. 저장 한 번은 정상 종료 0.10초, 품절·거부·돌려보내기 한꺼번에 0.05초, 값과 보류 0.15초 안이다(계획을 모두 적으며 잰 값). 색인은 이력 표의 하나만 더했다.
- 가림(`so_purge_pii`)은 근거 이름을 만들 때 그 판매자의 사건을 모두 읽는다(30만 건에 0.26초). 직전 판부터 그렇고 이 판이 바꾸지 않았다. 5년 파기(0.23초)도 직전 판의 조회가 시간을 쓴다.

### 32.14 남은 것

- §33에서 받은 파일의 답, 같은 번호의 다음 반품·교환, 재발송 중 취소의 종결을 다룬다.
- **T277-170:** 재발송 주소의 새 표와 그 가림, 이미 가린 주문에 늦게 온 회신의 글과 사진.
- **T277-144:** TRN-RET-20·22, TRN-ORD-40. TRN-RET-20은 §32.7의 목록에 이미 있다.
- 서버 구현은 이 판에 없다. §32.10은 시험하지 않았다.


## 33. 받은 파일, 재발송 중 취소, 같은 번호의 다음 반품·교환 (T277-304)

기획 근거는 [SERVICE_SPEC](../SERVICE_SPEC.md)의 BEH-PO·BEH-CANCEL·BEH-RETURN, TRN-RET-05·26·28, TRN-CAN-42·48~51, SCN-RET-17·21·22, SCN-CAN-49~52와 R444·R497이다. 답한 클레임의 마지막 관측은 [API §24](API.md#24-발송-확인-t277-276)를 따른다.

### 33.1 받은 파일의 전달 확인

- `batch_handoff_question_reasons`는 아직 전달 표시가 없는 `전달실패` 차수의 현재 파일에 든 주문을 읽는다. 사유는 `claims`·재발송 이행·파일 판에서 구한다. 교환 결과와 확인 시각은 `claims.exchange_outcome`·`exchange_outcome_at`에, 바뀐 이력은 `claim_exchange_outcomes`에 남는다. 거부·반품 전환·철회·검증된 재발송 송장 없는 교환 완료 모두 `held_replacement` 사유다.
- 같은 상품주문이 여러 사유에 해당하면 우선순위 첫 사유만 낸다. 지금 저장하는 취소(`cancelled`)가 재발송(`held_replacement`)보다 앞선다. TRN-ORD-61은 그 사이, TRN-ORD-70은 재발송 다음에 더한다. 사유 열은 text다. 호출자가 차수마다 한 번만 묻고 사유마다 주문 수를 센다. 답하기 전에는 재발송의 클레임 확인 할 일을 따로 보이지 않는다.
- `아직 안 전했어요`는 TRN-PO-33·34 사건에 파일 판의 `superseded_event_id`를 연결한다. 취소가 우선인 줄은 기존 취소 순서인 TRN-ORD-05·TRN-CAN-01 또는 02와 줄 종료·배정 해제로 뺀다. 이 경우 취소 근거로 한 번 확인한다. 재발송이 우선인 줄은 같은 transaction에서 TRN-PO-33·34를 기록한 뒤 TRN-ORD-05·줄 종료·배정 해제로 뺀다. 남은 주문이 있을 때 새 파일을 받고 빈 파일은 만들지 않는다. 재발송을 뺀 근거는 답 시점의 교환 결과 이력으로 확인한다. 답한 뒤 승인이 돌아와도 앞 파일과 새 판의 내역을 읽을 수 있다.
- `이미 전했어요`는 기존 TRN-PO-17·전달 시도 기록·TRN-ORD-08로 이어진다. 재발송 이행을 보낸 상태에 두고 서버가 공급처 직접 확인을 안내한다. 승인으로 먼저 돌아오면 그 재발송 사유만 지워지고, 다른 사유가 없으면 받은 파일을 그대로 전할 수 있다.
- 서버는 상품주문과 차수 root를 잠그고 사유를 다시 읽은 뒤 답을 쓴다. 파일과 이행의 다른 판을 잡아 답하지 않는다. 검증된 송장을 뒤늦게 받은 교환 완료는 기존 TRN-RET-07·ORD-45의 조건을 따른다.

### 33.2 재발송 중 판매처 취소 완료

`claims.cancel_replacement_run_id`는 취소가 감지됐을 때 송장을 받기 전인 재발송 이행을 같은 판매자·상품주문에서 연결한다. 적용 전에 열려 있던 취소는 해당 재발송을 아직 확인할 수 있을 때 전이를 쓰며 연결한다. 이행이 이미 끝나 어느 재발송을 겨냥했는지 확인할 수 없으면 연결하지 않는다. 처음 읽은 취소 완료의 조회 시각은 해당 취소 회차의 `replacement_cancel_confirmed_at`에 남긴다. 연결과 최초 확인 시각을 고치지 않는다. 판매처 종결 시각을 받은 경우 그대로 사건에 쓰고, 수집 시각을 근거로 쓰면 §26.3의 `order_items.cancel_confirmed_at`도 함께 저장한다.

| 확인된 재발송의 상태와 취소의 출발 상태 | 같은 교환 회차의 회수 증거 있음 | 증거 없음 |
| --- | --- | --- |
| 감지됨, 미전송 | TRN-CAN-01 | TRN-CAN-48 |
| 감지됨, 품절 | TRN-CAN-40 | TRN-CAN-48 |
| 판매처처리가능, CAN-02·04·07·25·39 뒤 | TRN-CAN-09 | TRN-CAN-49 |
| 출고확인중, 재발송 출고 중지 확인 | 연결 발주는 TRN-CAN-21, 직접 전달은 TRN-CAN-45 | TRN-CAN-50 |
| 판매자확인필요, 미출고 또는 중지 확인 | TRN-CAN-29 | TRN-CAN-51 |

원 상품 출고는 원 이행의 `dispatched_confirmed_at`으로 확인한다. 회수 증거는 취소 완료를 조회할 때까지 해당 교환 회차에 기록된 TRN-RET-02·03·19·20이다. 연결 발주는 실제 전달된 차수와 전달 근거를 읽는다. 파일 전달, 전송 결과, 출고 중지 확인이 남아 있으면 기존 경로로 먼저 해결한다. 재발송의 송장을 받은 뒤에는 TRN-CAN-42 등 기존 경로를 따른다.

직접 전달한 일반 발주의 TRN-CAN-45와 재발송의 TRN-CAN-45·50은 현재 취소 회차의 전달에 귀속된 실제 중지 회신이 필요하다. TRN-ORD-14의 `state_events.stop_delivery_event_id`에 그 요청의 TRN-CAN-24 사건 ID를 쓴다. 서버는 받은 회신이 어느 요청에 대한 답인지 확인한 뒤 그 ID를 넘긴다. 같은 상품주문을 잠그고 TRN-CAN-24와 전달 표시를 작성한 뒤, 이행을 `출고중지됨`으로 옮겨 연결된 TRN-ORD-14를 기록한다. DB는 연결을 쓸 때 판매자·상품주문·이행과 아직 `출고확인중`인 취소 회차의 현재 전달 사건을 검사한다. 전달 한 건에 회신은 한 건이다.

연결된 TRN-ORD-14는 TRN-ORD-28의 직전 이행 사건이어야 한다. 회신은 별도 거래에 먼저 저장할 수 있고, 해당 취소 종결과 TRN-ORD-28은 같은 거래와 종결 시각에 기록한다. 재발송이면 회수 증거에 따라 취소 전이를 고르고 TRN-RET-28도 함께 쓴다. 앞 취소의 늦은 회신이나 연결이 없는 과거 회신을 현재 취소에 귀속하지 않는다. 이 판정은 사건 연결과 판을 사용하며 기록 시각은 §24.12의 기존 계약을 따른다. TRN-CAN-25를 먼저 저장하고 이후 별도 판매처 수집에서 TRN-CAN-09·49로 닫는 기존 경로는 유지한다.

- 일반 재발송은 TRN-RET-28, 취소 전이, 재발송 이행중단을 같은 transaction과 종결 시각에 쓴다. 매칭필요는 TRN-ORD-34, 발주보류는 TRN-ORD-07, 출고중지됨은 TRN-ORD-28을 쓴다. 발주대기에서는 TRN-ORD-05, 출고중지요청에서는 실제 회신 TRN-ORD-14를 먼저 기록한다. 품절로 TRN-RET-08을 거친 건은 TRN-RET-05·ORD-19와 취소 전이를 함께 쓴다. 일부만 저장하면 거부한다.
- 같은 취소가 품절 TRN-CAN-39로 열린 뒤, 같은 재발송의 TRN-ORD-42와 교환의 TRN-RET-05·09·25 중 하나가 먼저 끝났으면 해당 취소만 TRN-CAN-09·49로 닫는다. 이 앞 종결의 transaction·시각·회차를 검사하고, 재발송·교환의 종결 이력과 이미 시작한 기한을 다시 쓰지 않는다.
- 취소가 철회·거부됐고 교환 승인 상태가 유지되며 다른 열린 클레임이 없으면 재발송의 발주보류를 TRN-ORD-06으로 함께 푼다. 교환 거부·철회·반품 전환을 먼저 읽으면 §32.3의 확인 필요를 쓴다.
- TRN-CAN-48~51은 원 상품의 반송 처리에 해당한다. 서버가 상품주문 할 일 하나를 만들고 TRN-CAN-22로 닫는다. 재발송의 새 송장·출고, 판매처 쓰기, 원 상품 회수 취소 통지는 만들지 않는다. 같은 취소 완료의 재수집은 저장한 회차로 돌아간다.
- 원 주문의 보관 기준은 기존 종결 계산을 따른다. 새 반송 처리와 품절로 이미 시작한 기한은 뒤의 취소 기록으로 미루지 않는다. 5년 파기 시점에 반송·취소가 열려 있으면 파기는 기다린다. 이미 가린 정보는 복구하지 않는다. 재발송 주소의 30일과 기록 5년 산정에 사용하는 이행 끝 시각은 이 transaction의 `stopped_at`이다. 재발송 전용 주소 표와 실제 가림은 §19.29.11의 T277-170에서 잇는다.

### 33.3 같은 번호의 다음 반품·교환과 마지막 관측

- 기존 업무 키의 `claim_round`를 반품·교환에도 쓴다. 바로 앞의 같은 종류·판매처·번호·상품주문 행이 `고객철회됨` 또는 `거부완료`이고, 앞 회차의 마지막 `observed_at`보다 늦게 읽은 값이 `received`·`processing`·`completed`이면 다음 회차를 `접수감지`로 연다. 같은 관측 시각의 재생과 과거 관측은 새 회차를 열지 않는다. 처리완료 뒤의 같은 번호는 운영 기록에 입력과 시각만 남긴다. 같은 철회·거부를 다시 읽으면 회차를 늘리지 않는다.
- `return_observed_state`는 그 회차에 마지막으로 읽은 판매처 상태다. 답한 뒤에도 현재 회차의 원문 `external_status_raw`, 관측 시각 `observed_at`과 같이 써서 이후 철회·거부를 알아본다. 정규화 전 행은 NULL, 새로 읽은 미확인 상태는 `unknown`이다. 과거 관측과 같은 시각의 다른 원문·정규화 값은 거부한다. 원문 열만 갱신할 때도 같은 검사다. 같은 내용의 재생과 원문·시각을 유지한 기존 NULL의 첫 정규화는 허용한다. 한 번 저장한 정규화 판정도 비울 수 없다. 발송 확인의 답과 송장 기록은 API §24의 후속 저장이 회차 ID를 참조한다.
- 앞 회차의 ID·상태 이력·검수·회수 기록은 보존한다. 새 회차에 앞 회차의 재발송 참조를 넘기지 않는다. 상품주문 잠금과 업무 키가 겹친 수집을 직렬화한다.

### 33.4 이관과 검증

`20261228080000_exchange_reshipment.sql`을 앱 변경 전에 올린다. 기존 판매처 상태·회차·재발송 귀속과 중지 회신의 전달 참조는 소급해서 채우지 않는다. 기존 쓰기는 새 열을 비워 둘 수 있으며 일반·재발송 TRN-CAN-45와 직접 전달 TRN-CAN-50을 쓰는 서버부터 해당 회신에 참조를 함께 보낸다. 되돌리기는 새 관측이나 귀속, 전달에 연결한 중지 회신, 재발송을 뺀 받은 파일의 답, 이 카드의 새 종결 전이를 저장하기 전에 가능하다. 저장 뒤에는 `55000`으로 막고 이후 수정은 새 이관으로 한다.

| 격리 PostgreSQL 17 시험 | 기준 |
| --- | --- |
| `verify-exchange-reshipment.ts` | XR01~03 회차·관측·판매자 격리·파일의 두 답·승인 복귀·사유 중복, XR04~07 세 전이·품절·실제 중지·철회·재생·가림·파기 |
| `verify-exchange-reshipment-upgrade.ts` | 빈 DB 구축과 직전 판에서의 upgrade 비교, 기존 행과 기한 보존, down/up과 데이터가 있는 down 거부 |
| 기존 취소·교환 시험 | 기존 원 이행의 취소와 종료된 재발송에 새로 온 취소, 지연 제약, 두 세션 경합 및 변이 |

## 34. 상품 연결을 바꾸거나 해제할 때의 남은 전이 (T277-174)

근거는 BR-004·BR-007·BR-025, TRN-MAP-06~09, TRN-ORD-03·04·06·34·36·48, TRN-CAN-02·09, TRN-RET-27, SCN-ORD-18·19, SCN-MAP-06, SCN-RET-19다(R376·R463~R467·R475·R478·R486). migration은 `20261228090000_mapping_transitions.sql`이다. 옮기는 차례와 대상 표는 §27.6.1이고, 이 절은 그 위에 더한 것만 적는다. "줄"은 판매처·상품 ID·옵션 문자열이 같은 저장 행(`sales_listings`)의 묶음이다.

### 34.1 더한 전이

| 전이 | 뜻 | 행위자 | 짝(같은 transaction) |
| --- | --- | --- | --- |
| TRN-MAP-08 `연결됨` → `연결됨` | 다른 상품·옵션에 연결. 상태는 그대로이고 `version`이 1 오른다 | `owner` | 옛 규칙의 퇴역과 새 규칙, 보내지 않은 주문의 TRN-ORD-46·47 |
| TRN-MAP-09 `재확인필요` → `발견됨` | 연결됨이 섞인 줄의 해제에서 재확인필요인 행 | `owner` | 같은 줄의 TRN-MAP-07, 보내지 않은 주문의 TRN-ORD-35·36 |
| TRN-ORD-48 `매칭필요` → `발주보류` | 취소가 열린 주문을 연결 | `owner` | 연결과 공급처. 취소가 끝나면 TRN-ORD-06 |
| TRN-RET-27 `접수감지` → `판매처처리대기` | 공급처가 보내지 않은 주문의 반품·교환 | `system` | 없음 |

### 34.2 줄의 연결을 바꾸거나 해제할 때 거부하는 것

모두 commit 때의 23514다. 줄 전체는 줄의 사건이나 규칙(`mapping_rules`)이 바뀔 때 `so_listing_link_guard`가 보고, 상품주문의 연결이 바뀌거나 주문이 발주대기·발주보류로 올 때는 `so_left_order_guard`가 그 주문 하나만 본다. 그래서 `SET CONSTRAINTS ... IMMEDIATE`로 검사를 먼저 지나간 뒤 되돌리거나 옛 상품의 주문을 새로 만드는 길도 막힌다. 남은 주문인지는 `so_line_left_order` 한 곳에서 정한다.

| 거부하는 것 | 글 |
| --- | --- |
| TRN-MAP-07·08·09를 판매자가 아닌 쪽이 적음 | "상품 연결을 바꾸거나 해제하는 것은 판매자만 가능" |
| 해제했는데 줄의 다른 행이 `연결됨`·`재확인필요`로 남거나 살아 있는 규칙이 남음 | "해제는 줄 전체의 연결을 함께 풀어야 함" |
| 그 줄의 TRN-MAP-07 없이 TRN-MAP-09만 | "재확인필요만 있는 줄은 해제할 수 없음" |
| TRN-MAP-08인데 이번에 만든 규칙이 없음 | "연결을 바꾸려면 새 연결이 함께 필요" |
| TRN-MAP-08 뒤 줄에 산 규칙이 둘 이상(§34.5) | "연결을 바꾼 줄의 연결은 하나여야 함" |
| TRN-MAP-08인데 상품이 그대로임(배수만 바꿈). 같은 transaction에 TRN-MAP-06이 있는 줄은 받는다 | "수량 배수만 바꾸려면 해제하고 다시 연결" |
| 지금 연결의 상품이 아닌 것으로 나갈 보내지 않은 주문이 줄에 남음. 해제한 줄이면 옛 상품을 가리키는 주문 모두다. 보내는 중인 차수의 주문도 든다. TRN-MAP-06에서 상품을 바꿔 확인할 때도 같다 | "연결을 바꾸거나 해제한 줄에 옛 연결을 따르는 보내지 않은 주문이 남음" |

마지막 검사는 §27.6.1에서 두는 주문 다섯을 세지 않는다. 내 상품을 바로 고른 주문, 교환 재발송, 이미 나갔을 수 있는 주문, 출고할 목록이 된 자체 출고, 아직 품절인 주문이다. 줄에 산 연결이 여럿이면 그 가운데 어느 하나의 상품과 같은 주문도 세지 않는다. 바로 앞 연결이 아니라 두 번 전 연결의 상품이어도 센다. 보낸 차수에서 제외돼 나가지 않은 주문은 줄이 끝나지 않았어도 센다.

남은 주문은 해제하거나 상품이 달라진 저장에서만 본다. 배수만 고쳐 확인하면(TRN-MAP-06, 연결됨이 섞여 TRN-MAP-08이 함께 있는 줄도) 상품이 같으므로 이미 지금 연결을 따르던 주문은 옮기지 않아 전 배수로 나가고, 연결을 기다리던 주문과 새 주문은 새 배수를 쓴다(R475, BR-007·TRN-MAP-06). 해제한 주문은 연결을 비웠으므로 다시 연결하면 주문서 링크 주문도 새 배수를 쓴다.

**이미 발주한 주문은 그대로다**(R486). 해제해도 `sale_option_id`, `mapping_rule_id`, 이행의 `supplier_id`를 비우지 않으므로 그 뒤의 교환과 반품이 보낸 공급처를 계속 가리킨다.

### 34.3 주문이 발주대기로 갈 수 있는 조건

함수는 `so_order_link_guard`이고 모두 commit 때의 23514다. 클레임이 새로 들어오거나 상품주문의 연결이 바뀔 때도 그 transaction의 사건을 다시 본다.

| 전이 | 있어야 하는 것 |
| --- | --- |
| TRN-ORD-03·04·48 | 상품이 연결돼 있음(`so_order_linked`). 내 상품을 바로 고른 주문은 판매 옵션만, 판매처 줄을 따르는 주문은 그 옵션의 규칙까지. 규칙이 살아 있는지는 보지 않는다. 주문서 링크 주문은 산 뒤 퇴역한 규칙의 배수로 나가기 때문이다(§16.5) |
| TRN-ORD-03·48 | 이행의 공급처 |
| TRN-ORD-03 | 열린 클레임 없음. 재발송은 자기 교환을 빼고, 판매처가 새로 만든 교환 재발송 주문(`EXCHANGE_REPLACEMENT`)은 취소만 본다 |
| TRN-ORD-03·06(원 이행) | 반품·교환이 들어온 적이 없음(`so_order_came_back`). 끝나거나 철회된 것도 센다. 위의 판매처 재발송 주문은 뺀다 |
| TRN-ORD-48 | 열린 취소, 또는 이 transaction에서 끝난 취소. `owner` |
| TRN-ORD-35·36(`owner`) | 확정 전 차수에서 이번에 끝낸 줄마다 제외 기록 "매칭 필요". 앞서 다른 까닭으로 뺀 기록은 그대로 둔다. 한 줄에 제외는 하나이고 먼저 빠진 까닭이 남기 때문이다(§16.3.1, R506) |

같은 transaction에서 다시 해제해 `매칭필요`로 끝난 주문에는 위 조건을 묻지 않는다.

- **취소가 와도 연결되지 않은 주문은 `매칭필요`다**(TRN-CAN-02). 이행 전이가 없고, 화면은 열린 클레임을 읽어 보류를 함께 보인다. 그 취소가 끝나면 TRN-ORD-34이고 짝은 TRN-CAN-01(즉시 취소)이나 TRN-CAN-09(판매자가 판매처에서 승인)다. 시각은 두 사건이 같아야 한다.
- **연결되지 않은 재발송도 같다.** §33.2의 `so_replacement_cancel_end_guard`가 TRN-CAN-02에 `발주보류`만 받던 것을 `매칭필요`도 받게 했다. 연결된 적 없는 원 주문의 재발송은 원 이행을 TRN-ORD-50(§36)으로 끝낸 뒤에야 저장된다. 원 이행이 `매칭필요`인 채로는 끝날 수 없기 때문이다.
- **발주보류에 남는 주문.** 연결된 원 주문이 발주보류일 때 반품·교환이 들어왔다가 끝나면 TRN-ORD-06을 거부하므로 발주보류에 남는다. 끝내는 길은 TRN-ORD-52(§36)다.

### 34.4 공급처가 보내지 않은 주문의 반품·교환 (TRN-RET-27)

함수는 `so_unsent_return_guard`다. 그 상품주문의 모든 이행을 보고, 공급처가 보냈을 수 있는 이행이 하나라도 있으면 거부한다(`so_supplier_may_have_shipped`).

| 이행의 모습 | TRN-RET-27 |
| --- | --- |
| 연결되지 않음, 발주한 적이 없음 | 받음 |
| 공급처의 마지막 답이 품절(`공급사불가`)이나 출고 중지(`출고중지됨`)이고, 그 뒤에 나갔을 수 있는 줄이 없음 | 받음 |
| "공급처가 보낸 것이 아니에요"(TRN-ORD-60·62) | 받음(§36.3) |
| 그 밖에 보냈거나, 보내는 중이거나, 결과를 모름 | 거부 |
| 자체 출고. 나간 차수의 `channel_snapshot`, 없으면 이행이나 상품의 공급처로 가른다 | 거부. 지금의 흐름대로 판매자가 스스로 확인한다 |

나중에 상품을 연결해도 이미 저장한 값은 바뀌지 않고 회수 예정을 공급처에 알리지 않는다.

### 34.5 DB가 막지 않는 것(서버의 몫)

| 경로 | 지금 |
| --- | --- |
| 처음 수집(TRN-ORD-01)에 반품·교환이 이미 있음 | 저장된다. 이미 발송된 주문이면 TRN-ORD-49를 쓴다(§36). 가리는 것은 서버다 |
| TRN-ORD-04인데 열린 클레임이 없음 | 저장된다. 덜 보내는 쪽이라 막지 않는다 |
| TRN-ORD-03의 행위자 | 보지 않는다. 확인한 연결의 자동 적용은 시스템이 한다 |
| 해제하는 사이에 옛 연결로 새 주문이 들어옴 | 수집이 판매처 줄을 잠그고 규칙을 다시 읽어야 한다. 해제가 먼저 끝난 뒤 옛 규칙으로 넣은 주문은 저장된다 |
| 한 transaction에서 해제하고 다른 배수로 다시 연결 | 주문이 전 배수로 남은 채 저장된다. 서버는 해제와 다시 연결을 나눠 저장하거나, 함께 할 때는 기다리던 주문까지 새 연결로 옮긴다 |
| 매칭필요인데 옛 옵션과 규칙이 남은 주문이 있는 줄의 해제 | 저장된다. 그 뒤 TRN-ORD-03을 쓰면 옛 상품의 발주대기가 된다. 해제하는 서버는 `sale_option_id`와 `mapping_rule_id`를 꼭 비운다 |
| 줄의 사건(TRN-MAP-07·08)을 빠뜨린 채 연결 규칙만 바꾸거나 퇴역시킴. 연결됨과 발견됨이 섞인 줄을 바꾸며 TRN-MAP-02만 적은 것도 같다 | 저장된다. 남은 주문은 이 사건이 있는 줄에서만 보므로 옛 상품의 주문이 그대로 나간다. 서버는 바뀐 행마다 사건을 반드시 함께 적는다 |
| 산 연결이 둘인 줄에서 그 가운데 하나를 고름 | 고른 쪽의 옛 규칙을 그대로 두면 "연결을 바꾸려면 새 연결이 함께 필요"로 거부된다. 서버는 둘 다 퇴역시키고 새 규칙으로 다시 만든다. 둘이 같은 상품이고 줄이 모두 `연결됨`이면 배수만 바꾸는 것으로 읽혀 하나로 맞출 수 없다. 해제하고 다시 연결한다 |
| TRN-MAP-08 뒤 줄의 일부 행이 `연결됨`이 아님 | 저장된다. 줄은 여전히 재확인필요로 읽힌다 |
| 재발송하지 않고 끝난 재발송(TRN-ORD-42)이 마지막인 주문의 TRN-RET-27 | 저장된다. 구매자가 든 물건이 누구의 것인지 이행만으로 알 수 없다 |

**한 줄에 산 연결이 둘인 경우는 생길 수 있어 막았다.** 산 규칙의 유일 조건은 `mapping_rules.option_text_exact`까지인데, 줄은 `sales_listings.option_text_raw`로 묶는다. 옵션 글이 다른 두 줄이 각각 연결된 뒤 판매처가 한쪽의 글을 다른 쪽과 같게 바꾸면, 규칙은 저마다의 옛 글을 가진 채 한 줄에 모인다. 저장 행의 글을 고치는 것을 DB가 막지 않고, 규칙을 만드는 서버와 판매처 줄을 수집하는 서버는 아직 없다. API.md §25의 "지금 연결이 둘 이상"과 같은 경우다. 이제 TRN-MAP-08은 산 연결을 하나만 남겨야 저장된다. 둘인 채로 두는 것과 TRN-MAP-06으로 확인하는 것은 DB가 막지 않는다(서버의 409).

### 34.6 두 세션과 잠금

앞선 쪽이 commit하기 전에 뒤가 잠금을 기다리는 것을 본 뒤 두 순서를 모두 돌렸다(`verify-mapping-transitions-concurrency.ts`).

| 먼저 끝난 쪽 → 뒤 | 뒤의 결과 |
| --- | --- |
| 해제 → 보내기 시작 | 빠진 주문은 나가지 않는다 |
| 보내기 시작 → 해제 | 다시 읽고 "보내는 중"으로 멈춘다. 다시 읽지 않으면 23514다 |
| 해제 → 클레임 종료 | 철회면 클레임만 끝나고 주문은 매칭필요다. 취소 완료면 TRN-ORD-34로 끝난다. 앞서 읽은 값으로 TRN-ORD-06을 쓰면 저장되지 않는다 |
| 철회 → 해제 | 발주대기가 된 주문을 TRN-ORD-35로 푼다 |
| 취소 완료 → 해제 | 다시 읽는다. 끝난 주문은 그대로 두고 해제가 저장된다 |
| 새 취소 → 다시 연결 | 앞서 읽은 값으로 TRN-ORD-03을 쓰면 23514다. 다시 읽으면 TRN-ORD-48이다 |
| 연결 변경 ↔ 해제 | 뒤가 다시 읽는다 |

**클레임을 저장하거나 끝내는 쪽도 공급처 → 상품 → 판매 옵션 → 판매처 줄 → 상품주문의 순서로 먼저 잠근다.** 상품주문만 잠그면, 같은 transaction에서 고친 그 행의 외래 키 검사가 commit 때 앞의 네 표를 잠근다. 해제가 그 표들을 잡은 채 상품주문을 기다리고 있으면 교착(`40P01`)이다. 표를 반대 순서로 잡는 네 가지를 모두 돌렸고, 한쪽만 온전히 저장되고 다른 쪽은 아무것도 남기지 않았다. **40P01을 받으면 되돌리고 처음부터 다시 한다.** 이 migration이 없는 판에서도 네 순서 모두 세 번 다 40P01이었다(독립 검수). 새 trigger가 만든 교착이 아니다. 지금은 `packages/server/src/manual-delivery.ts`가 클레임을 닫을 때 상품주문만 잠근다. T277-319가 맞춘다.

거래 연결 행을 함께 잠그는 저장은 그 행을 공급처보다 먼저 잠근다. 거래 연결 → 공급 상품 연결 → 판매자의 발주 달력 → 판매자 root(위의 공급처부터 차수까지) 순서다(§12.1·§19.19).

### 34.7 적용과 되돌리기

이 migration은 있던 행을 고치거나 훑지 않는다. 새 검사는 앞으로 저장하는 사건부터 본다. 적용할 때 trigger를 붙이는 표의 쓰기를 짧게 막는다(`lock_timeout` 5초).

적용 전에 소유자 역할로 아래를 돌린다. 나온 주문은 새 검사로 저절로 바로잡히지 않는다.

<!-- sql:mapping-transitions-preflight -->
```sql
SELECT f.seller_id, f.order_item_id, f.id AS run_id, f.state,
  i.sale_option_id IS NULL OR i.quantity_unit = 'listing' AND i.mapping_rule_id IS NULL AS unlinked,
  f.state = '발주대기' AND i.external_order_type <> 'EXCHANGE_REPLACEMENT' AND EXISTS (
    SELECT 1 FROM claims c WHERE c.seller_id = i.seller_id AND c.order_item_id = i.id AND c.kind IN ('return', 'exchange')) AS came_back
FROM fulfillment_runs f
JOIN order_items i ON i.seller_id = f.seller_id AND i.id = f.order_item_id
WHERE f.kind = 'primary' AND f.ended_at IS NULL AND f.state IN ('발주대기', '발주보류')
  AND (i.sale_option_id IS NULL OR i.quantity_unit = 'listing' AND i.mapping_rule_id IS NULL
    OR f.state = '발주대기' AND i.external_order_type <> 'EXCHANGE_REPLACEMENT' AND EXISTS (
      SELECT 1 FROM claims c WHERE c.seller_id = i.seller_id AND c.order_item_id = i.id AND c.kind IN ('return', 'exchange')))
ORDER BY 1, 2
```

`unlinked`인 주문은 연결하거나 매칭필요로 돌리고, `came_back`인 주문은 구매자가 이미 받은 것인지 확인하고 발주하지 않는다. **운영 DB에는 적용하지 않았고 운영 건수도 세지 않았다.**

down은 네 전이의 사건이 하나라도 있으면 55000으로 멈추고 아무것도 바꾸지 않는다. 없으면 trigger와 새 함수를 지우고 고친 세 함수(`so_transition_rules`, `so_unmatched_cancel_event`, `so_replacement_cancel_end_guard`)의 본문을 직전 판으로 되돌린다. 네 전이를 쓰는 서버보다 이 migration이 먼저이고, 서버만 되돌릴 때는 DB를 그대로 둔다.

### 34.8 시험

| 격리 PG17 시험(`packages/db/scripts`) | 보는 것 |
| --- | --- |
| `verify-mapping-transitions.ts`(MT01~MT19) | 네 전이, 옮기고 푸는 대상(두 번 전 연결의 주문 포함)과 두는 주문, 배수, 다시 연결, 반품·교환, 재발송, 거부와 규칙을 뺀 변이, 검사를 먼저 당긴 우회 |
| `verify-mapping-transitions-load.ts`(MTL01) | §34.9의 상한. 표에 통계가 없을 때와 있을 때 함수가 불린 횟수, 읽은 이행 수, `COMMIT` 시간 |
| `verify-mapping-transitions-concurrency.ts`(MTC01~MTC05) | §34.6의 표와 반대 순서의 교착 |
| `verify-mapping-transitions-upgrade.ts`(MTU01~MTU03) | 빈 DB와 upgrade의 구조 비교, 있던 행 보존, 위 조회, 이어서 저장, down/up과 55000 |

### 34.9 저장 시간

줄에서 옮긴 주문마다 줄 전체를 다시 보면 대기 주문 수의 곱으로 느려진다. 첫 판이 그랬고, 대기 500건·과거 10,000건에서 `COMMIT`이 48.5초였다(독립 검수). 그래서 다음을 지킨다.

- **주문이 바뀌어 도는 trigger는 그 주문 하나만 본다.** 지금 연결을 따르거나 연결을 비운 주문은 줄을 찾기 전에 끝난다.
- **줄 전체는 줄의 사건과 규칙이 바뀐 때만 본다.** 한 저장에서 줄의 행 수 + 2번을 넘지 않는다.
- **후보를 먼저 고른 뒤 나갔는지를 본다.** 줄, 상태, 상품으로 고른 주문을 하나씩 돌며 `so_run_left_sent`를 부른다. 한 질의에 담으면 planner가 판매자의 기다리는 이행 모두에 이 함수를 먼저 부를 수 있다. **대상을 고르는 서버의 조회도 같다.** 나갔는지를 묻는 조건이 줄과 상태의 조건보다 먼저 돌지 않게 쓴다.
- **후보의 이행은 상품주문으로 찾는다.** 평범한 JOIN으로 쓰면 한 번도 ANALYZE하지 않은 표(복원 직후, 통계를 옮기지 않은 판 올리기 직후)에서 planner가 `fulfillment_one_active`를 판매자만으로 훑어, 줄의 주문마다 판매자의 끝나지 않은 이행을 모두 다시 읽는다. 그래서 `so_line_left_order`는 `CROSS JOIN LATERAL (… OFFSET 0)`이다. 고치기 전에는 대기 500건·과거 10,000건에서 `COMMIT`이 118.7초(변경), 84.1초(해제)였다(독립 검수, 각 1회).

**대기 500건 · 과거 10,000건**은 이행을 상품주문으로 찾게 고친 판에서 2026-12-28에 다시 쟀다. PG17.12에서 main(`84be0641`)과 이 판을 번갈아 3번씩, 매번 자료를 새로 만들어 쟀다. 값은 초의 중앙값(최소~최대)이고 1분 부하는 3.9~8.6이었다. "읽은 이행 수"는 저장 전체에서 `fulfillment_runs`의 행이나 색인 항목을 읽은 수다.

| 표의 통계 | 저장 | main 전체 | 이 판 전체 | main `COMMIT` | 이 판 `COMMIT` | 읽은 이행 수 main → 이 판 |
| --- | --- | --- | --- | --- | --- | --- |
| 있음 | 변경 | 2.87(2.82~2.89) | 2.97(2.94~3.18) | 0.71(0.69~0.71) | **0.78(0.78~0.87)** | 38,531 → 69,558 |
| 있음 | 해제 | 2.59(2.54~2.66) | 2.70(2.68~2.97) | 0.65(0.65~0.69) | **0.75(0.74~0.80)** | 31,021 → 55,050 |
| 없음 | 변경 | 4.54(4.50~4.57) | 4.53(4.53~4.57) | 0.64(0.64~0.65) | **0.71(0.71~0.72)** | 80,034 → 111,049 |
| 없음 | 해제 | 3.77(3.67~3.78) | 3.73(3.72~3.86) | 0.66(0.65~0.69) | **0.76(0.76~0.83)** | 61,526 → 85,539 |

나머지 크기는 `5a6a7126`(이행을 평범한 JOIN으로 찾던 판)에서 통계가 있을 때 잰 값이고 다시 재지 않았다. PG17.12, 2026-12-28, main(TRN-MAP-08 사건 없이 저장)과 그 판을 나란히 3번씩, 매번 새 사본 DB에서 쟀다. 값은 초의 중앙값(최소~최대)이고 연결을 바꾸거나 푸는 문장은 시험용 SQL이다. "과거"는 같은 줄에서 이미 보낸 주문, "두는 주문"은 파일을 받아 줄에 남는 주문이다.

| 대기 · 과거 | 저장 | main 전체 | 이 판 전체 | main `COMMIT` | 이 판 `COMMIT` | `so_run_left_sent` main → 이 판 | 줄 전체 검사 | 1분 부하 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 50 · 1,000 | 변경 | 0.39(0.38~0.41) | 0.41(0.40~0.42) | 0.09(0.09~0.10) | **0.10(0.10~0.12)** | 200 → 200 | 3 | 3.7 |
| 50 · 1,000 | 해제 | 0.31(0.31~0.33) | 0.33(0.32~0.34) | 0.07(0.07~0.08) | **0.08(0.08~0.09)** | 200 → 200 | 2 | 3.9 |
| 200 · 5,000 | 변경 | 1.24(1.20~1.30) | 1.31(1.25~1.34) | 0.30(0.29~0.30) | **0.32(0.32~0.33)** | 800 → 800 | 3 | 4.1 |
| 200 · 5,000 | 해제 | 1.05(1.03~1.07) | 1.08(1.07~1.11) | 0.24(0.24~0.26) | **0.26(0.26~0.26)** | 800 → 800 | 2 | 4.0 |
| 500 · 100 | 변경 | 3.35(3.32~3.42) | 3.38(3.29~3.51) | 0.99(0.97~1.23) | **1.03(0.98~1.28)** | 2,000 → 2,000 | 3 | 3.7 |
| 500 · 100 | 해제 | 2.76(2.66~3.36) | 2.87(2.78~3.51) | 0.74(0.67~0.81) | **0.81(0.78~0.94)** | 2,000 → 2,000 | 2 | 4.0 |
| 50 · 10,000 | 변경 | 0.48(0.46~0.61) | 0.54(0.42~0.66) | 0.11(0.09~0.16) | **0.12(0.10~0.14)** | 200 → 200 | 3 | 4.6 |
| 50 · 10,000 | 해제 | 0.42(0.35~0.42) | 0.36(0.36~0.47) | 0.08(0.08~0.14) | **0.09(0.09~0.11)** | 200 → 200 | 2 | 4.5 |
| 50 · 1,000, 다른 줄 대기 2,000 | 변경 | 0.43(0.40~0.47) | 0.46(0.41~0.51) | 0.09(0.09~0.09) | **0.10(0.10~0.11)** | 200 → 200 | 3 | 4.2 |
| 50 · 1,000, 다른 줄 대기 2,000 | 해제 | 0.44(0.33~0.50) | 0.43(0.35~0.47) | 0.09(0.08~0.10) | **0.09(0.09~0.11)** | 200 → 200 | 2 | 4.4 |
| 50 · 1,000, 두는 주문 500 | 변경 | 0.48(0.47~0.51) | 0.68(0.65~0.78) | 0.09(0.09~0.10) | **0.27(0.25~0.34)** | 1,700 → 3,200 | 3 | 4.8 |
| 50 · 1,000, 두는 주문 500 | 해제 | 0.49(0.47~0.69) | 0.73(0.57~1.12) | 0.10(0.08~0.11) | **0.29(0.21~0.53)** | 1,700 → 2,700 | 2 | 5.9 |
| 200 · 5,000, 줄의 행 20 | 변경 | 1.32(1.29~1.65) | 1.59(1.58~2.49) | 0.34(0.32~0.52) | **0.58(0.55~0.67)** | 800 → 800 | 22 | 5.7 |
| 200 · 5,000, 줄의 행 20 | 해제 | 1.12(1.11~1.49) | 1.29(1.27~1.41) | 0.28(0.26~0.33) | **0.41(0.40~0.42)** | 800 → 800 | 21 | 5.8 |

`COMMIT`은 가장 큰 크기에서도 3초 안이고 대기 주문 수에 비례한다. 두는 주문은 줄 전체 검사마다 한 번씩 더 본다. `verify-mapping-transitions-load.ts`가 작은 크기로 불린 횟수, 읽은 이행 수(그 판매자의 주문 수의 100배), `COMMIT` 5초의 상한을 통계가 없을 때와 있을 때 CI에서 본다. 자료를 넣기 전에 autovacuum을 꺼 재는 사이에 통계가 생기지 않게 한다. 인자를 주면 위 표를 다시 잴 수 있다.

## 35. 인증과 가입 검사가 users를 잠그는 세기 (T277-317)

### 35.1 무엇이 엇갈렸나

`20261229010000_auth_user_lock.sql`. 로그인한 요청은 `so_auth_lock_user`로 `users`의 대표 행을 잠근 뒤 상품주문을 잠근다. 대표 인증 없이 송장을 넣는 저장은 상품주문을 잠근 뒤 commit에서 `shipments.submitted_by`의 외래 키(`fk_103`)로 `users`를 확인한다. 외래 키 검사는 `FOR KEY SHARE`이고, 인증의 `FOR UPDATE`와 부딪친다.

| 때 | 대표의 요청 | 송장 저장 |
| --- | --- | --- |
| 1 | | 상품주문을 잠그고 송장을 넣음. `users`는 아직 안 잠금 |
| 2 | `users`를 `FOR UPDATE`로 잠금 | |
| 3 | 상품주문을 기다림 | |
| 4 | | `COMMIT`의 외래 키 검사가 `users`를 기다림 → `40P01` |

격리 PG17 두 세션으로 시작 순서 2가지와 앞 잠금(`so_lock_mutation_roots`) 유무 2가지를 돌렸다. 고치기 전에는 넷 다 대표의 요청이 `40P01`로 끊겼고, 고친 뒤에는 넷 다 두 저장이 끝났다(AL01). 앞 잠금의 순서를 지켜도 났으므로 서버의 순서만으로는 막지 못한다.

### 35.2 고른 방법

두 함수의 `FOR UPDATE`를 `FOR NO KEY UPDATE`로 바꾼다. 바뀌는 것은 이 두 곳이다.

| 함수 | 언제 잠그나 |
| --- | --- |
| `so_auth_lock_user` | 인증과 계정 종료가 시작할 때 |
| `so_signup_guard` | `users`에 쓴 transaction이 commit할 때(trigger `signup_complete`) |

| 상대 | `FOR UPDATE`(전) | `FOR NO KEY UPDATE`(뒤) |
| --- | --- | --- |
| 다른 인증, 계정 종료, `users`의 UPDATE | 기다림 | 기다림 |
| 새 작업·기기·임대를 맡는 검사(`FOR SHARE`) | 기다림 | 기다림 |
| 외래 키 검사(`FOR KEY SHARE`) | 기다림 | **안 기다림** |

`FOR UPDATE`가 더 막던 것은 행을 지우거나 키를 바꾸는 일이다. `users`의 유일 키는 `id`와 `auth_subject`뿐이고 둘 다 고칠 수 없다(`so_auth_user_snapshot`). 인증도 이 행을 지우지 않는다. 그래서 인증의 강한 잠금이 지키던 것이 없다. 가입 검사에서 달라지는 것은 §35.5의 하나다.

**두 함수를 함께 둔다. `so_auth_lock_user`만 낮추면 새 교착이 난다.** 계정 종료는 `users`를 고치므로 commit에서 `so_signup_guard`를 지난다. 그 함수가 `FOR UPDATE`이면 종료는 `FOR NO KEY UPDATE`로 시작해 세션·연결·기기·임대를 쥔 채 commit에서 잠금을 올린다. 이때 외래 키 검사를 마친 저장을 기다린다. 그 저장이 종료가 쥔 행을 직접, 또는 다른 세션을 거쳐 기다리면 `40P01`이다.

| 종료와 겹친 저장 | main | `so_auth_lock_user`만 | 둘 다 |
| --- | --- | --- | --- |
| 세 세션: 공급처를 쥐고 임대 단축·기기 고침·새 작업을 하는 저장, 공급처를 먼저 잠그지 않고 담당자 있는 예외를 넣는 저장(AC01) | 없음 | 셋 다 `40P01` | 없음 |
| 위에서 예외를 넣는 쪽이 공급처를 먼저 잠금(AC01) | 돌리지 않음 | 없음 | 돌리지 않음 |
| 두 세션: `SET CONSTRAINTS`로 외래 키를 먼저 당긴 저장 넷 × 시작 순서 2(AC02) | 없음 | 여덟 다 `40P01` | 없음 |
| 세 세션: 첫 줄과 같은 모양을 `supplier_replies`, `po_exclusions`, `delivery_attempts`, `notifications`, `share_attempts`, `shipments`로 바꿈(독립 검수) | 0/6 | 6/6 `40P01` | 0/6 |

마지막 줄의 여섯 표는 `users`를 확인한 뒤 업무 행을 확인해 첫 줄과 같은 모양이 된다. **독립 검수(R514)가 돌린 결과이고, 저장소에 커밋된 시험이 아니다.** `users`를 `FOR UPDATE`로 잡는 DB 함수는 이제 없고, 누가 더하면 AC06이 실패한다.

| 버린 안 | 까닭 |
| --- | --- |
| 송장 저장이 `users`를 먼저 잠금 | 외래 키마다 저장하는 쪽을 모두 고쳐야 하고, 하나를 빠뜨리면 다시 교착한다. 공급처의 저장이 대표의 요청을 통째로 기다린다 |
| 인증이 상품주문을 먼저 잠금 | 누구인지 확인하기 전에 업무 행을 잠근다 |
| 외래 키를 지움 | 없는 사용자를 가리키는 기록을 막지 못한다 |
| `FOR SHARE`나 `FOR KEY SHARE`로 더 낮춤 | 인증끼리, 인증과 종료가 한 줄로 서지 않는다(AL10의 변이) |
| `so_auth_lock_user`만 낮추고 서버의 순서로 막음 | 한 곳이 순서를 어기면 위의 새 교착이 난다 |
| 종료만 처음부터 `FOR UPDATE` | 임대를 쥔 작업과 종료의 옛 교착(AL08)이 돌아온다(읽고 판단) |
| `40P01`을 받아 다시 하기만 함 | 대표의 요청이 이유 없이 503으로 끝난다. 그래도 다시 하는 규칙은 남긴다(§35.6) |

### 35.3 so_auth_lock_user를 부르는 곳

| 부르는 곳 | 이 잠금으로 지키는 것 | 바뀐 뒤 |
| --- | --- | --- |
| `so_assert_auth_access`, `so_logout_owner_session`, `so_auth_receipt_result`, `so_auth_receipt_snapshot`, `so_confirm_consent_receipt`, `so_template_owner`(모두 `so_auth_current_connection`을 거침. 로그아웃은 `so_assert_auth_access`를 부른다) | 종료나 회수가 끼어들지 않은 채 자격을 읽음 | 같음. 종료와 회수는 `users`나 세션 행에서 기다린다 |
| `so_auth_session_snapshot`(`so_auth_current_connection`을 거침), `so_session_guard`(직접 부르고 `so_auth_current_connection`도 거침), `so_local_identity_session_guard` | 종료된 사용자에게 새 세션을 주지 않음 | 같음 |
| `so_auth_connection_snapshot` | 종료 중 다시 연결하지 않음 | 같음 |
| `so_auth_consent_source` | 동의 사건의 차례 | 같음 |
| `so_auth_closure_accept` | 종료 한 번, 세션·연결·기기·임대 회수 | 같음. 로그인 거래만 §35.5의 차이가 있다 |
| `so_auth_inbox_guard`, `so_claim_closure_attempt`, `so_finish_closure_attempt`, `so_complete_account_closure` | 카카오 해제와 종료 시도의 차례 | 같음. 남은 로그인 거래가 있으면 종료 처리를 시작하지 못하는 것도 전과 같다(§35.5) |
| `so_local_identity_namespace_guard`, `so_local_identity_verification_guard` | 시험용 신원 | 같음 |

인증은 `users` 말고도 `kakao_connections`와 `seller_sessions`를 `FOR UPDATE`로, `auth_consent_head`와 시험용 `auth_local_test_gate`를 `FOR SHARE`로 잠근다. 앞의 두 표를 가리키는 외래 키 13개는 모두 인증 쪽 표의 것이고 업무 표는 없다. 로그인 거래의 `fk_262`를 뺀 나머지는 `so_auth_lock_user`를 먼저 지난다. 지금은 같은 교착이 나는 길이 없다(읽고 판단). **업무 표에 세션이나 연결을 가리키는 외래 키를 더하면 같은 교착이 생긴다.**

### 35.4 users를 가리키는 외래 키 25개

끝의 두 개를 뺀 23개는 commit에서 검사한다. "교착"은 상품주문을 잠근 채 넣는 저장과 대표의 요청이 엇갈릴 때다.

| 외래 키와 열 | 전의 교착 | 뒤의 교착 | 근거 |
| --- | --- | --- | --- |
| `fk_044` `mapping_rules.approved_by` | 날 수 있음 | 없음 | 독립 검수에서 돌림 |
| `fk_050` `option_cost_versions.approved_by` | 날 수 있음 | 없음 | 독립 검수에서 돌림 |
| `fk_068` `orders.payment_confirmed_by` | 날 수 있음 | 없음 | AL02에서 돌림 |
| `fk_100` `po_exclusions.override_by` | 날 수 있음 | 없음 | 독립 검수에서 돌림 |
| `fk_103` `shipments.submitted_by` | 날 수 있음 | 없음 | AL01에서 돌림 |
| `fk_119` `supplier_replies.actor_user_id` | 날 수 있음 | 없음 | 독립 검수에서 돌림 |
| `fk_126` `delivery_attempts.confirmed_by` | 날 수 있음 | 없음 | AL02에서 돌림 |
| `fk_149` `ai_tasks.applied_by` | 날 수 있음 | 없음 | 독립 검수에서 돌림 |
| `fk_158` `exceptions.assignee_id` | 날 수 있음 | 없음 | 독립 검수에서 돌림. 종료와는 AC01에서 돌림 |
| `fk_204` `notifications.recipient_user_id` | 날 수 있음 | 없음 | 독립 검수에서 돌림 |
| `fk_241` `share_attempts.created_by_user_id` | 날 수 있음 | 없음 | 독립 검수에서 돌림 |
| `fk_245` `desktop_push_subscriptions.user_id` | 날 수 있음 | 없음 | AL02에서 돌림 |
| `fk_247` `order_forms.created_by_user_id` | 날 수 있음 | 없음 | 독립 검수에서 돌림 |
| `fk_018` `runner_registrations.replacement_confirmed_by` | 날 수 있음 | 있던 등록을 고칠 때는 없음. **새 등록은 요청이 먼저면 `40P01`이다.** `FOR SHARE`도 잡아 §35.6의 순서가 필요하다 | 독립 검수에서 돌림. 새 등록이 먼저인 순서는 결과 없음 |
| `fk_001` `user_consent_events.user_id` | 없음. 같은 transaction이 `so_auth_lock_user`를 먼저 지난다 | 없음 | 세션·연결은 AL04, 나머지는 읽고 판단 |
| `fk_002` `seller_sessions.user_id` | 없음. 같은 transaction이 `so_auth_lock_user`를 먼저 지난다 | 없음 | 세션·연결은 AL04, 나머지는 읽고 판단 |
| `fk_003` `signup_command_receipts.user_id` | 없음. 같은 transaction이 `so_auth_lock_user`를 먼저 지난다 | 없음 | 세션·연결은 AL04, 나머지는 읽고 판단 |
| `fk_004` `kakao_connections.user_id` | 없음. 같은 transaction이 `so_auth_lock_user`를 먼저 지난다 | 없음 | 세션·연결은 AL04, 나머지는 읽고 판단 |
| `fk_005` `account_closure_requests.user_id` | 없음. 같은 transaction이 `so_auth_lock_user`를 먼저 지난다 | 없음 | 세션·연결은 AL04, 나머지는 읽고 판단 |
| `fk_006` `account_closure_attempts.user_id` | 없음. 같은 transaction이 `so_auth_lock_user`를 먼저 지난다 | 없음 | 세션·연결은 AL04, 나머지는 읽고 판단 |
| `fk_007` `kakao_unlink_inbox.user_id` | 없음. 같은 transaction이 `so_auth_lock_user`를 먼저 지난다 | 없음 | 세션·연결은 AL04, 나머지는 읽고 판단 |
| `local_identity_verifications_user_id_fkey` `local_identity_verifications.user_id` | 없음. 위와 같다. 이 둘만 미루지 않고 문장 끝에서 검사한다 | 없음 | 읽고 판단 |
| `reconsent_command_receipts_user_id_fkey` `reconsent_command_receipts.user_id` | 없음. 위와 같다. 이 둘만 미루지 않고 문장 끝에서 검사한다 | 없음 | 읽고 판단 |
| `fk_261` `oidc_login_transactions.verified_user_id` | 상품주문을 잠그지 않아 고리가 없음 | 교착은 없음. **계정 종료와 만나는 결과가 달라진다**(§35.5) | AL04·AL05에서 돌림 |
| `fk_000` `sellers.owner_user_id` | 대표를 바꾸는 함수와 서버가 없음 | 없음 | 역할만 흉내 내 AL07에서 돌림 |

"독립 검수에서 돌림"은 R514가 상품주문을 잠근 저장과 대표의 요청을 시작 순서 2가지로 겹친 결과다. 외래 키 10개(`fk_018`은 있던 등록을 고치는 것)가 main에서는 모두 `40P01`이었고, 이 판에서는 모두 저장됐다. **저장소에 커밋된 시험이 아니다.** `fk_018`의 새 등록은 요청이 먼저면 이 판에서도 `40P01`이다. 저장이 먼저인 순서는 검수 시험이 `lock_timeout`으로 끝나 결과가 없다.

외래 키가 늘거나 검사하는 때가 바뀌면 AL11이 실패한다. 그때 이 표를 다시 본다.

### 35.5 계정 종료, 세션 회수, 대표 바꿈, 가입

| 겹친 것 | 결과 | 전과 다른가 |
| --- | --- | --- |
| 종료 ↔ 새 세션, 다시 연결, 기기 등록 | 한 줄로 선다. 종료된 사용자에게 산 세션·연결·회수하지 않은 기기가 남지 않는다 | 같음(AL04) |
| 종료 ↔ 알림 구독 | 둘 다 저장된다 | 결과는 같고, 외래 키만 거치면 기다리지 않는다(AL04). 발송은 §21.7의 `FOR SHARE`가 막는다 |
| 종료 ↔ `users`를 먼저 잠근 로그인 거래 | 한 줄로 선다. 거래가 먼저면 종료가 거래까지 끝낸다. **종료가 먼저면 거래가 기다렸다가 저장돼 종료된 사용자에게 남는다** | 같음(AL04). 종료가 먼저면 거래가 남는 것도 전과 같다. 막으려면 §35.6의 2처럼 잠근 뒤 다시 봐야 한다 |
| **종료 ↔ `users`를 먼저 잠그지 않은 로그인 거래** | 아래 표 | **다름** |
| 로그아웃 ↔ 새 로그인 | 누른 세션만 끝난다 | 같음(AL06) |
| 대표 바꿈 ↔ 새 대표의 종료 | 둘 다 저장된다. 전에도 막지 않았다. 옛 대표의 세션이 있으면 `23503`(`fk_253`)이다 | 같음(AL07). 대표를 바꾸는 함수와 서버는 없다 |
| 가입 ↔ 동의 철회 | 한 줄로 선다. 철회가 먼저면 가입이 `23514`, 가입이 먼저면 둘 다 저장된다 | 같음(AC03) |
| **판매자를 넘겨받는 중 ↔ 자기 판매자를 만들지 않는 가입** | 가입이 `23514` | **다름.** 아래 |

로그인 거래가 `verified_user_id`를 적으면서 `users`를 먼저 잠그지 않을 때는 이렇다. 모두 실제로 돌렸다.

| 먼저 씀 | 먼저 commit | 고치기 전 | 고친 뒤 |
| --- | --- | --- | --- |
| 거래 | 거래 | 거래가 종료를 기다림. 종료되고 거래가 남음 | 종료가 `23514`(`so_auth_closure_atomic`) |
| 거래 | 종료 | 종료되고 거래가 남음 | 같음 |
| 종료 | 거래 | 거래가 종료를 기다림. 종료되고 거래가 남음 | 종료가 `23514` |
| 종료 | 종료 | 종료되고 거래가 남음 | 같음 |
| 거래가 외래 키 검사까지 마친 채 쥐고 있음 | 전에는 거래, 뒤에는 종료 | 종료가 거래의 commit을 기다렸다가 거래까지 끝냄 | 종료가 기다리지 않음. 종료되고 거래가 남음 |

- 거부된 종료는 아무것도 남기지 않는다. 다시 누르면 거래까지 끝나고 남는 것이 없다.
- 두 판에서 남은 거래로는 새 세션을 만들지 못한다(`23514`).
- **그러나 남은 거래가 있으면 종료 처리도 시작하지 못한다.** `so_claim_closure_attempt`가 `23514`(`so_auth_closure_atomic`)다. 종료를 다시 접수해도 `23505`라 풀리지 않는다. 그 거래의 state·cookie 문맥으로 거래를 실패 처리해야 풀린다. main도 같고, 이 판은 거래가 남는 경우를 하나 늘린다(위 표의 마지막 줄). 독립 검수에서 돌렸고 커밋된 시험은 아니다.
- **지금은 이 길이 없다.** 서버와 DB 함수 어디에도 `verified_user_id`를 적는 코드가 없다. 카카오 로그인을 만들 때 §35.6의 2를 지키면 종료가 거부되지도, 거래가 남지도 않는다. `users`를 먼저 잠그기만 하면 결과가 전과 같을 뿐이고, 종료가 먼저일 때 거래가 남는 것은 막지 못한다.

가입 검사는 `users`를 잠근 뒤 동의와 판매자를 읽는다. 동의는 넣을 때 `users`를 같은 세기로 잠그므로 놓치지 않는다. 판매자는 외래 키만 거쳐 바뀔 수 있다.

| 남의 판매자를 새 대표에게 넘기는 저장이 외래 키 검사까지 마쳤을 때 | main | 고친 뒤 |
| --- | --- | --- |
| 새 대표가 자기 판매자를 만들지 않고 가입을 끝냄 | 기다렸다가 저장 | 기다리지 않고 가입이 `23514`. 다시 하면 저장 |
| 같은 때, 넘기는 쪽이 두 대표를 먼저 잠금(§35.6의 4) | 기다렸다가 저장 | 같음 |
| 같은 때, 가입이 `users`를 먼저 `FOR UPDATE`로 잡음(지금 서버) | 기다렸다가 저장 | 같음 |

놓쳐도 거부하는 쪽이고 거부된 가입은 아무것도 남기지 않는다(AC04). **지금은 이 길도 없다.** `sellers.owner_user_id`를 바꾸는 서버와 DB 함수가 없고, 서버의 가입은 판매자를 같은 transaction에서 만든다.

### 35.6 서버가 지킬 순서와 남은 교착

1. 로그인한 요청은 인증 → `so_lock_mutation_roots`(§23.7) 순서다. 그대로다.
2. **카카오 로그인은 `verified_user_id`를 적기 전에 같은 transaction에서 `users`를 `FOR NO KEY UPDATE`로 잠그고, 잠근 뒤 읽은 값이 종료됐으면 적지 않고 끝낸다.** 둘 다 해야 한다.
   - 잠그지 않으면 겹친 계정 종료가 `23514`로 거부되거나, 종료된 사용자에게 거래가 남는다.
   - 잠그기만 하고 다시 보지 않으면, 종료가 먼저일 때 거래가 기다렸다가 저장돼 종료된 사용자에게 남는다. 남으면 종료 처리를 시작하지 못한다(§35.5).
   - DB는 아직 이것을 막지 않는다. DB가 막는 일은 T277-374이고, 카카오 로그인(T277-65)보다 먼저 한다.
3. **대표 인증이 없는 저장(worker 등)은 작업·기기·임대·명령을 상품주문을 잠그기 전에 새로 넣는다.** `so_account_admission_guard`가 종료를 막으려고 `users`를 `FOR SHARE`로 잡고, 이 잠금은 인증과 부딪친다. 상품주문을 먼저 잠그면 고친 뒤에도 `40P01`이다(AL09). 해당하는 표는 `jobs`, `runner_devices`, `runner_registrations`, `account_leases`, `ai_claims`, `human_checks`, `job_attempts`, `job_write_permits`, `runner_commands`다.
   - **대표 인증이 있는 요청이 새로 넣는 것은 이 규칙에서 빠진다.** 인증이 `users`를 이미 쥐고 있어, 상품주문을 잠근 뒤 작업을 넣어도 교착이 없었다.
   - **새 작업이 가리키는 판매처·공급처 연결을 상품주문·차수와 함께 `so_lock_mutation_roots` 목록에 넣는다.** 대표 인증이 있어도 같다. 넣지 않으면 commit의 외래 키 검사가 상품주문을 쥔 채 판매처 연결을 잡는다. 그러면 §12.1대로 판매처 연결 → 상품주문을 잠그는 저장과 `40P01`이다. 목록에 넣으면 없다. main도 같다.
   - **있던 작업 행을 고칠 때도 같은 자리다.** 거래 연결과 root 잠금보다 앞에서 고친다. 한쪽이 작업 → 상품주문, 다른 쪽이 상품주문 → 작업으로 잠그면 `40P01`이다.
   - 전체 순서: 인증 → **작업·임대·기기·명령** → 자기 `sellers` → 거래 연결 → 공급 상품 연결 → 발주 달력 → `so_lock_mutation_roots` 한 번(공통 일정 → 판매처 연결 → 공급처 연결 → 공급처 → 상품 → 옵션 → 판매처 줄 → 상품주문 → 차수). 대표 인증이 없으면 새 작업 넣기가 첫 문장이다.
   - **§12.1·§34.6과 대조한 결과: 맞는다.** 자기 `sellers`부터 차수까지의 순서가 §12.1, §34.6, `so_mutation_rank`와 같다. §12.1의 초대 행은 자기 `sellers`와 거래 연결 사이 그대로다. 두 절에는 작업·임대·기기·명령의 자리가 없어 여기서 인증 바로 다음으로 정한다.
   - 위의 네 결과(대표 인증, 판매처 연결을 넣을 때와 뺄 때, 있던 작업 행)는 독립 검수(R514)가 두 세션으로 돌렸고 커밋된 시험이 아니다. 공급처 연결은 돌리지 않았다(외래 키를 읽고 판단).
4. **대표를 바꾸는 저장(`sellers.owner_user_id`)은 옛 대표와 새 대표의 `users`를 id 순서로 `FOR NO KEY UPDATE`로 먼저 잠근 뒤 바꾼다.** 그러면 가입이 전처럼 기다렸다가 저장된다(AC04에서 돌림). auth 역할에 `sellers`의 UPDATE 권한이 있고 DB는 이 순서를 강제하지 않는다.
5. `40P01`을 받으면 되돌리고 transaction을 처음부터 다시 한다.

**남은 것.** 이 판은 고치지 않았다.

| 곳 | 영향 |
| --- | --- |
| 서버의 로그인과 동의(`identity-sessions.ts`에 둘, `consent-repository.ts`에 하나)가 `users`를 `FOR UPDATE`로 잡음 | 처음부터 `FOR UPDATE`라 commit에서 올리는 것이 아니다. 상품주문을 잠그지 않아 교착도 없다. 끝날 때까지 외래 키만 거치는 저장이 기다린다 |
| 넘겨받은 판매자를 도로 넘기는 저장과 가입이 겹침 | **판매자 없는 가입이 남는다. main에서도 같은, 전부터 있던 빈틈이다**(AC05) |

빈틈의 재현 순서: ① 아직 가입하지 않은 U가 남의 판매자를 넘겨받아 commit한다. ② 한 세션이 그 판매자를 도로 넘기고 commit하지 않는다. ③ 다른 세션이 U의 가입을 끝낸다. 검사는 아직 U의 것인 판매자를 보고 지나간다. ④ 둘 다 commit된다. ②와 ③의 순서를 바꿔도 같다. ②가 두 대표를 먼저 잠그면 ③이 기다렸다가 `23514`다. 가입이 먼저면 잠가도 막지 못한다. 넘긴 뒤에 옛 대표의 가입을 다시 보는 검사가 없기 때문이다(읽고 판단). 대표를 바꾸는 서버와 함수가 없어 지금은 나지 않는다.

### 35.7 적용과 되돌리기

함수 두 개를 한 migration에서 `CREATE OR REPLACE`로 바꾼다. 표를 잠그거나 훑지 않고 있던 행도 그대로다. 열린 인증을 기다리지 않는다(AU02). `lock_timeout`은 5초, `statement_timeout`은 60초다. 이미 시작한 요청은 옛 잠금으로 끝난다. 서버와 순서를 맞출 필요는 없고, **공급처가 송장을 내는 서버를 켜기 전에** 적용한다.

down은 언제나 되고 두 본문을 함께 직전 판으로 되돌린다. 되돌리면 §35.1의 교착이 다시 난다. **한 함수만 되돌리지 않는다**(§35.2). **운영 DB에는 적용하지 않았다.**

### 35.8 시험

| 격리 PG17 시험(`packages/db/scripts`) | 보는 것 |
| --- | --- |
| `verify-auth-user-lock.ts`(AL01~AL11) | 교착의 전과 뒤, 다른 외래 키, 종료·회수·대표 바꿈의 전과 뒤, 남은 교착, `so_auth_lock_user`의 변이 넷, 외래 키 목록 |
| `verify-auth-user-lock-closure.ts`(AC01~AC06) | 세 판(main, 하나만, 둘 다)의 세 세션과 당긴 저장, 가입 검사가 읽는 동의와 판매자, 남은 빈틈, `users`를 `FOR UPDATE`로 잡는 함수 0개 |
| `verify-auth-user-lock-upgrade.ts`(AU01~AU02) | 빈 DB와 upgrade의 구조 비교, 권한·OID·행 보존, 열린 인증이 있을 때의 적용, down/up |

`so_signup_guard`를 `FOR UPDATE`로 되돌린 변이는 AC01·AC02가 잡는다. **잠금을 뺀 변이는 잡지 못한다.** `users`에 쓴 INSERT나 UPDATE가 이미 같은 세기로 그 행을 쥐고 있어 결과가 모두 같다. 문장은 지우지 않고 둔다.

## 36. 판매처에서 이미 발송된 주문을 끝내는 저장 (T277-242)

판매처를 읽어 보니 이미 발송된 주문을 `발송처리완료`로 끝낸다. 정책은 [SERVICE_SPEC](../SERVICE_SPEC.md) "판매처에서 이미 발송된 주문", 공개 값은 [API.md §22](API.md)다. 여기는 저장과 DB가 막는 것만 적는다. "이미 보냈는지 확인할 주문"(발송 확인, TRN-ORD-66~69)은 T277-376, 받은 파일에 든 그 주문의 물음(TRN-ORD-70)은 T277-310이다.

### 36.1 전이와 근거

허용 전이에 14개를 더했다.

| 전이 | 앞 상태 → 뒤 상태 | 언제 |
| --- | --- | --- |
| TRN-ORD-49·50·51·52 | 신규·매칭필요·발주대기·발주보류 → 발송처리완료 | 발주하기 전 |
| TRN-ORD-53~59 | 발주전송됨·공급사확인·공급사불가·출고중지요청·출고중지됨·송장수령·송장오류 → 발송처리완료 | 발주한 뒤 |
| TRN-ORD-60 | 발송처리완료 → 발송처리완료 | "공급처가 보낸 것이 아니에요"(§36.3) |
| TRN-ORD-61 | 발주대기 → 발주대기 | 받은 발주 파일을 전했는지 물음(§36.5) |
| TRN-ORD-62 | 수취인가림 → 수취인가림 | 받는 사람을 가린 뒤의 60 |

끝낸 근거는 `fulfillment_runs.marketplace_close_basis`에 적는다. 61은 끝난 것이 아니므로 사건의 `reason_code`에 같은 값을 적는다.

| 근거 | 뜻 | 49~52, 61 | 53~59 |
| --- | --- | --- | --- |
| `dispatch_status` | 판매처의 발송 상태 | 됨 | 됨 |
| `dispatched_at` | 다른 상태지만 발송 시각이 있음. 시각이 꼭 함께 있다 | 됨 | 됨 |
| `claim` | 반품이나 교환이 들어옴. 끝난 것도 센다. 발송 시각은 모름이라 비운다 | 됨. 판매처가 새로 만든 교환 재발송 주문은 거부 | 거부 |

`so_marketplace_dispatch_guard`가 commit 때 보는 것은 다음과 같다. 검사를 먼저 당겨도(`SET CONSTRAINTS … IMMEDIATE`) 같다.

- 적는 쪽은 시스템이다.
- 열린 취소가 있으면 거부한다. 같은 transaction에서 끝낸 뒤 취소를 열어도 거부한다. 뒤의 transaction에 온 취소는 발송된 뒤의 취소라 받는다.
- 우리가 만든 교환 재발송 건(`kind='replacement'`)은 근거와 상관없이 거부한다.
- 위 표의 근거와 단계의 짝.
- 근거는 49~59로 끝난 이행에만 적는다. TRN-ORD-24·27로 끝난 이행에는 근거를 비우고, 판매처가 준 발송 시각은 적을 수 있다.

**발주하기 전에 끝났는지 뒤에 끝났는지는 따로 저장하지 않는다.** 끝낸 사건의 전이 번호로 안다(49~52는 전, 53~59는 뒤). 사건은 이행과 함께만 지워지므로(`so_purge_record_primitive`) 이행이 있는 동안 읽을 수 있다.

### 36.2 저장하는 값

| 열 | 뜻 | DB가 막는 것 |
| --- | --- | --- |
| `fulfillment_runs.marketplace_dispatched_at` | 판매처가 준 발송 시각. 모르면 비운다 | 끝나지 않은 이행, 무한 시각. 끝나는 저장에서 한 번만 적는다 |
| `fulfillment_runs.marketplace_close_basis` | 끝낸 근거 | 위와 같음. 세 값 밖의 값 |
| `order_items.last_unshipped_at` | 마지막으로 발송 전(발송 시각도 송장도 없음)이라고 확인한 시각 | 뒤로 가기, 비우기, 지금보다 뒤 |
| `order_items.recipient_not_collected` | 받는 사람 정보를 처음부터 가져오지 않음 | TRN-ORD-49와 다른 transaction, 받는 사람 정보와 함께 있기, 되돌리기 |

`dispatched_confirmed_at`은 지금처럼 우리가 끝난 것을 확인한 시각이다. 판매처의 발송 시각을 여기에 넣지 않는다.

- **판(`OrderItem.revision`)은 이행의 상태와 송장이 바뀔 때 오른다.** 위의 값은 이행이 끝나는 저장에서 함께 쓰므로 따로 올릴 것이 없다. `last_unshipped_at`은 읽을 때마다 바뀌므로 판을 올리지 않는다.
- **받는 사람 정보 없이 끝난 주문도 보관 규칙을 그대로 지난다.** 끝난 것을 확인한 때부터 30일과 5년을 센다. 가릴 행이 없어도 가리기가 끝나고 5년 뒤 기록 파기가 된다. 반품이 열려 있으면 다른 주문처럼 기한이 서지 않는다. 표시는 가린 뒤에도 남아 "가림"과 "가져오지 않음"을 가른다.

**재고가 읽을 사실.** 재고 원장은 T277-126과 T277-155가 만든다. 여기서는 판단할 값만 남긴다.

| 판단 | 읽는 값 |
| --- | --- |
| 발주 전에 끝난 주문(TRN-ORD-49~52)의 재고를 한 번 뺄지 | 발송 시각을 알면 `marketplace_dispatched_at`이 수량을 센 시각보다 뒤인지. 모르면 50~52는 `last_unshipped_at`이 그보다 뒤인지 보고, 49는 빼지 않는다 |
| "공급처가 보낸 것이 아니에요"로 되돌릴지 | TRN-ORD-60이나 62의 사건(`actor_id`, `recorded_at`). 되돌림의 까닭과 줄은 원장이 새로 적고 원래 출고 줄은 고치지 않는다 |

### 36.3 "공급처가 보낸 것이 아니에요"(TRN-ORD-60·62)

이행의 상태를 바꾸지 않고 판만 올리며 사건을 하나 남긴다. 누른 사람은 `actor_id`, 때는 `recorded_at`이다. 대표만 누른다.

- 공급처에 보낸 뒤 53·54·56으로 끝난 주문만 된다. 품절(55), 출고 중지(57), 송장을 받은 뒤(58·59)는 거부한다.
- 공급처의 송장이 하나라도 있거나 자체 출고면 거부한다.
- **60과 62를 합쳐 한 번이다.** `state_events_not_shipped_once`(부분 UNIQUE)가 막고 두 번째는 `23505`다.

`so_terminal_integrity`는 발송처리완료 사건의 시각이 모두 이행의 확인 시각과 같기를 요구한다. **예외는 60 하나다.** 전이 번호가 TRN-ORD-60이고 앞뒤 상태가 모두 발송처리완료일 때만 뺀다. 다른 전이나 다른 시각의 종결 사건은 전처럼 `23514`다. 62는 도착 상태가 `수취인가림`이라 이 검사가 처음부터 세지 않는다. 60과 62 모두 끝난 시각, 가림 시각, 가린 정보, 보관 기한을 바꾸지 않는다.

TRN-RET-27의 판정(`so_supplier_may_have_shipped`, §34.4)은 이 두 사건을 이미 읽으므로 고치지 않았다.

### 36.4 보내기와 발주서

- **보내기의 결과가 나오기 전에는 TRN-ORD-51을 거부한다.** 보류(TRN-ORD-05)와 같은 판정이다(`so_send_result_guard`, §31). 보냈으면 TRN-ORD-08 뒤에 53·54로 간다.
- **보내기 전에 끝난 주문의 줄이 남은 발주서는 보내기를 시작하지 못한다**(TRN-PO-03·04·08, `so_send_start_guard`). 받는 사람을 가린 뒤에도 같다. 줄을 끝내면 나머지를 보낸다. 그 줄이 생긴 뒤 `발주전송됨`이 된 주문은 막지 않으므로, 보낸 뒤 끝난 주문이 든 발주서의 다시 보내기(TRN-PO-14)는 그대로 된다.
- **TRN-PO-15·16·35·36은 살아 있는 줄이 없으면 닫힌다.** 이미 발송되어 모두 빠진 발주서도 같은 길로 닫힌다.

### 36.5 받은 발주 파일

받은 파일에 든 `발주대기` 주문은 바로 끝내지 않고 전했는지 묻는다(TRN-ORD-61). 답하기 전에는 TRN-ORD-51과 다시 보내기(TRN-PO-08)를 거부한다. 취소가 함께 있어도 묻는 것은 한 번이다.

| 답 | 저장 |
| --- | --- |
| "아직 안 전했어요" | 파일을 대체로 표시하고, 주문마다 TRN-ORD-51로 끝내며 줄을 끝낸 뒤, 답을 적는다(남은 주문이 있으면 TRN-PO-33, 없으면 34). 물은 주문을 모두 빼야 한다 |
| "이미 전했어요" | TRN-PO-17 → TRN-ORD-08 → 조건이 맞으면 TRN-ORD-53. 반품·교환만 있는 주문은 끝내지 않고 `발주전송됨`에 둔다 |

받은 파일에 든 이미 발송된 주문의 수는 저장하지 않고 센다. 지금 파일이 생긴 뒤의 TRN-ORD-61이 있는 살아 있는 줄이다. 보내기 전에 끝난 주문의 줄이 남아 있으면 새 파일을 받을 수도 없다(`so_handoff_file_valid`).

TRN-PO-33·34의 까닭에 "이미 보냈는지 확인할 주문"은 없다. T277-310이 더한다.

### 36.6 판매처에서 읽은 송장

`shipments.source='marketplace'`다. 발송처리완료로 끝난 이행에만 적는다(24·27로 끝난 것 포함).

- **넣은 사람(`submitted_by`)은 이 출처에서만 비고, 꼭 비어야 한다. 택배사(`carrier_code`)는 이 출처에서만 비울 수 있다.** 다른 출처는 전처럼 둘 다 필수다.
- 적으면 지금 송장(`current_shipment_id`)이 되고 앞 송장은 모두 이력(`superseded_at`)이 된다.
- **번호를 예약하지 않는다.** 앞 송장의 예약은 새 번호가 다를 때 `so_release_replaced_tracking`이 그 주문의 것만 지운다. 같은 번호면 둔다. 앱에는 여전히 예약을 지울 권한이 없다.

**겹치는 번호는 서버가 찾는다.** 사람이 다른 주문에 판매처 송장과 같은 번호를 넣어도 DB는 멈추지 않는다. 송장을 검사하는 서버가 아래로 찾는다. **색인은 이미 있는 `q09_number(seller_id, tracking_number_key)`면 되고 새로 만들 것이 없다.** 송장 2만 건에서 이 색인으로 4쪽을 읽었다(`verify-marketplace-shipped-load.ts`).

```sql
SELECT f.order_item_id
FROM shipments h
JOIN fulfillment_runs f ON f.seller_id = h.seller_id AND f.id = h.fulfillment_id
WHERE h.seller_id = $1 AND h.tracking_number_key = $2
  AND h.source = 'marketplace' AND h.superseded_at IS NULL AND f.order_item_id <> $3
```

### 36.7 서버가 지킬 것

DB가 어긋난 순서를 거부하지만 고쳐 주지는 않는다.

1. 상태를 바꾼 뒤에 사건을 적는다. 끝낸 근거와 발송 시각은 상태를 바꾸는 그 UPDATE에 함께 쓴다.
2. "아직 안 전했어요"는 파일의 `superseded_event_id` → TRN-ORD-51 → 줄의 `ended_at` → 답 사건 순서다. 51의 `occurred_at`, `dispatched_confirmed_at`, `ended_at`은 같은 값이고 파일을 받은 때보다 뒤다.
3. 판매처 송장은 앞 송장을 이력으로 표시 → `shipments` 넣기 → `current_shipment_id` 바꾸기 순서다. 거꾸로 하면 예약이 남아 거부된다.
4. `last_unshipped_at`은 `greatest`로 적는다. 늦게 끝난 읽기가 옛 시각을 쓰면 거부된다.
5. 읽을 때마다 TRN-ORD-61을 다시 적지 않는다. DB는 되풀이를 막지 않는다.
6. `recipient_not_collected`는 TRN-ORD-49로 끝나는 주문에만 쓴다.
7. 60과 62의 `23505`는 이미 누른 것이다.

### 36.8 적용과 되돌리기

migration은 `20261230010000_marketplace_shipped.sql` 하나다. 이 migration이 먼저이고 새 전이를 쓰는 서버(T277-243)가 뒤다. 지금 서버는 새 열과 전이를 쓰지 않아 그대로 돈다. **운영 DB에는 적용하지 않았고 운영 건수도 세지 않았다.**

**잠금.** 처음에 표를 모두 잠그고 시작한다. `order_items`, `fulfillment_runs`, `shipments`는 읽기도 막는다(`ACCESS EXCLUSIVE`). `claims`, `tracking_reservations`, `order_recipients`, `state_events`는 쓰기만 막는다. 이 표를 쓰는 transaction이 열려 있으면 기다린다. **잠금 하나를 최대 5초(`lock_timeout`) 기다리고**, 넘기면 통째로 되돌려져 다시 실행하면 된다. 문장 하나는 최대 60초다(`statement_timeout`).

**잠근 채 하는 일.** 새 열은 상수 기본값이라 행을 다시 쓰지 않는다. CHECK가 세 표를 한 번씩 훑고, 부분 UNIQUE가 `state_events`를 한 번 훑는다. 훑는 동안 그 표의 쓰기가 멈춘다. 걸린 시간은 아래 표다.

| 한 일 | 1회 | 2회 | 3회 |
| --- | --- | --- | --- |
| 적용 | 0.59초 | 0.38초 | 0.53초 |
| 되돌리기 | 0.97초 | 1.07초 | 1.07초 |

PG 17.12, 개발용 맥(부하 20대)에서 쟀다. 자료는 `order_items` 300,002행(180MB), `fulfillment_runs` 300,002행(55MB), `shipments` 300,001행(57MB), `state_events` 1,500,008행(340MB)이다. 운영 DB의 시간은 재지 않았다.

적용하기 전에 소유자 역할로 아래를 돌린다.

<!-- sql:marketplace-shipped-preflight -->
```sql
SELECT '판매처 송장에 넣은 사람이 있음' AS why, f.order_item_id, h.id AS row_id
FROM shipments h
JOIN fulfillment_runs f ON f.seller_id = h.seller_id AND f.id = h.fulfillment_id
WHERE h.source = 'marketplace'
UNION ALL
SELECT '보내기 전에 끝난 주문의 줄이 남음', l.order_item_id, l.id
FROM po_lines l
JOIN fulfillment_runs f ON f.seller_id = l.seller_id AND f.id = l.fulfillment_id
JOIN purchase_orders b ON b.seller_id = l.seller_id AND b.id = l.batch_id
WHERE l.ended_at IS NULL AND f.dispatched_confirmed_at IS NOT NULL
  AND b.state IN ('차수열림', '전송전확인', '검토대기', '사람확인대기', '전달실패')
  AND NOT EXISTS (
    SELECT 1 FROM state_events e
    WHERE e.seller_id = f.seller_id AND e.fulfillment_id = f.id
      AND e.to_state = '발주전송됨' AND e.recorded_at > l.created_at)
ORDER BY 1, 2, 3
```

- **첫째가 한 건이라도 있으면 적용이 `23514`로 멈추고 아무것도 바뀌지 않는다.** 지금까지 이 출처를 쓰는 코드가 없으므로 0건이어야 한다. 나오면 누가 넣었는지 확인한 뒤 출처를 바로잡는다.
- 둘째는 적용을 막지 않는다. 그 줄을 끝낼 때까지 그 발주서의 보내기 시작이 거부된다.

**되돌리기.** 서버를 먼저 되돌리고 DB를 되돌린다. 다음 가운데 하나라도 저장됐으면 `55000`으로 멈추고 아무것도 바뀌지 않는다: TRN-ORD-49~62의 사건, 판매처 송장, `marketplace_dispatched_at`, `last_unshipped_at`. 그때는 DB를 그대로 두고 서버만 되돌린다. 하나도 없으면 새 trigger·함수·색인·열을 지우고 고친 함수 아홉 개의 본문과 `zz_send_result`의 조건을 직전 판으로 돌린다.

### 36.9 두 세션

앞선 쪽이 commit하기 전에 뒤가 기다리는 것을 본 뒤 두 순서를 `READ COMMITTED`와 `REPEATABLE READ`에서 돌렸다(`verify-marketplace-shipped-concurrency.ts`).

| 겹친 저장 | 결과 |
| --- | --- |
| TRN-ORD-51 ↔ 취소 감지·보내기 시작·보냄·확실한 실패·발주 파일 받기·보류, 53 ↔ 취소 감지, 58 ↔ 판매처 반영 시작(TRN-ORD-20) | 열린 취소와 함께 끝나거나 끝난 주문이 보내지는 일이 없다. 앞의 짝을 순서와 격리 수준을 바꿔 34번 돌리는 동안 `40P01`이 없었다. 그 밖의 짝은 보지 않았다 |
| 60 ↔ 60, 60 ↔ 가리기 뒤의 62 | 한 번. 나중은 `23505`(`REPEATABLE READ`면 `40001`) |
| 판매처 번호로 바꿈 → 풀린 번호를 다른 주문이 넣음 | 기다렸다가 저장된다. 앞이 되돌리면 `23505` |
| 다른 주문이 먼저 넣음 → 판매처 번호로 바꿈 | 먼저 넣은 쪽이 `23505`이고 바꾸기는 된다. 다시 넣으면 된다 |
| 늦게 끝난 읽기 → `last_unshipped_at` | 뒤로 가는 값은 거부 |
| 받은 파일 → TRN-ORD-51 | 51이 commit 때 다시 보고 거부한다 |

### 36.10 저장 시간과 시험

한 발주서의 대기 500건, 앞서 끝난 100건에서 500건을 한 transaction에 저장했다. 세 번의 가운데 값이고 단위는 초다. commit 때의 검사는 `SET CONSTRAINTS ALL IMMEDIATE`로 재서 디스크에 쓰는 시간은 들어 있지 않다. 이 PR의 판과 main을 같은 컴퓨터에서 동시에 돌렸다.

| 저장 | main, 통계 없음 | 이 판, 통계 없음 | main, 통계 있음 | 이 판, 통계 있음 |
| --- | --- | --- | --- | --- |
| 발주보류로 옮기고 차수에서 뺌 | 문장 4.08 · 검사 0.46 | 문장 3.95 · 검사 0.60 | 문장 5.04 · 검사 0.54 | 문장 3.28 · 검사 0.48 |
| 보내기 시작 | 문장 0.39 · 검사 0.03 | 문장 0.58 · 검사 0.03 | 문장 0.45 · 검사 0.03 | 문장 0.34 · 검사 0.03 |
| 전달됨 | 문장 1.89 · 검사 0.33 | 문장 2.52 · 검사 0.36 | 문장 1.91 · 검사 0.33 | 문장 1.42 · 검사 0.30 |
| 송장 받음 | 문장 2.48 · 검사 0.43 | 문장 2.47 · 검사 0.47 | 문장 2.43 · 검사 0.40 | 문장 1.83 · 검사 0.50 |
| 판매처에 올려 끝냄(24) | 문장 3.93 · 검사 1.21 | 문장 3.90 · 검사 1.08 | 문장 4.38 · 검사 0.81 | 문장 2.94 · 검사 0.75 |
| 파일 받기 | 문장 0.21 · 검사 0.02 | 문장 0.13 · 검사 0.02 | 문장 0.14 · 검사 0.02 | 문장 0.08 · 검사 0.01 |
| 보내기 전에 끝냄(51) | 없는 저장 | 문장 5.05 · 검사 0.65 | 없는 저장 | 문장 3.95 · 검사 0.59 |
| 송장을 받은 뒤 끝냄(58) | 없는 저장 | 문장 2.20 · 검사 0.64 | 없는 저장 | 문장 1.43 · 검사 0.49 |
| 판매처 송장으로 바꿈 | 없는 저장 | 문장 2.64 · 검사 0.62 | 없는 저장 | 문장 1.65 · 검사 0.53 |
| 이미 발송됨을 물음(61) | 없는 저장 | 문장 1.57 · 검사 0.49 | 없는 저장 | 문장 0.95 · 검사 0.42 |
| 모두 빼고 답함(34) | 없는 저장 | 문장 4.38 · 검사 0.77 | 없는 저장 | 문장 3.39 · 검사 0.68 |

다시 재려면 `node scripts/verify-marketplace-shipped-load.ts 500:100 3`이다. main은 `MARKETPLACE_LOAD_MIGRATIONS`에 이 migration을 뺀 폴더를 준다.

| 격리 PG17 시험(`packages/db/scripts`) | 보는 것 |
| --- | --- |
| `verify-marketplace-shipped.ts`(MS01~MS09) | 전이마다 되는 것과 막히는 것, 저장하는 값, 받는 사람 없는 주문의 보관, 송장, 60·62, 종결 검사의 예외, 보내기, TRN-RET-27. 조건을 뺀 변이 |
| `verify-marketplace-shipped-file.ts`(MF01~MF06) | 받은 파일의 물음과 두 답, 발주서 닫기 |
| `verify-marketplace-shipped-concurrency.ts`(MC01~MC05) | §36.9 |
| `verify-marketplace-shipped-load.ts`(ML01) | 저장 시간의 상한과 송장 번호의 실행 계획 |
| `verify-marketplace-shipped-upgrade.ts`(MU01~MU04) | 직전 판에서 올리기, 위 조회, 있던 행 보존, 잠금 대기, 되돌리기와 `55000` |
| `verify-mapping-transitions.ts`(MT08·MT11) | 60·62 뒤의 TRN-RET-27, 50으로 끝난 뒤의 재발송, 발주보류에 남은 반품·교환 원 주문의 52 |
