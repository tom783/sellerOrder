# T277-167 거래 회신 계약 대조

기준: DB.md §19.29, 기획 R245·R249·R251·R255·R263·R273·R275·R282·R286·R294, 인프라 R291·R295, DevOps R292, 개발 총괄 R299. R294는 거래 검수 사진에 한해 이전 20MP를 25,000,000화소로 개정했다. 이 문서와 구조 시험은 서버 동작·인가·실기 검증을 대신하지 않는다.

| 기준 | 계약 근거·구조 시험 |
| --- | --- |
| ① | `TradeOrderUnavailable`의 네 사유·custom 필수 글·입력 시험 |
| ② | `correctTradeOrderCanShip`, `replyTradeClaim`의 자기 중지 정정과 검수 재전송 가드·전이 시험 |
| ③ | `replyTradeClaim`의 판매자확인필요·판매처처리대기 출발 상태와 늦은 답 시험 |
| ④ | 줄 품절의 RET-08과 `TradeClaimReply`에서 별도 종류 제거 시험 |
| ⑤ | `x-photo-input`의 10MiB·25,000,000화소·1~10장·형식과 HEIC 관문, 경계 시험. 실제 이미지·부하·고지·특허는 T277-190·193 |
| ⑥ | API.md 회신 상태·기한·늦은 글과 사진 보존 및 미첨부 24시간 |
| ⑦ | 회신 구조 시험의 전이·오류·no-store |
| ⑧ | PR head와 일치하는 원격 CI 7잡 확인은 PR의 검사 결과 참조 |
| ⑨ | `TradeReplyView`의 종류별 oneOf와 혼합 거부·confirm 조회 시험 |
| ⑩ | `TradeClaim.ownReplyIds`·`TradeOrderDetailLine.ownReplyIds` |
| ⑪ | `uploadTradeFile`의 413·415 및 no-store 시험 |
| ⑫ | API.md 전이 대조표와 각 operation의 24개 상대 전이 집합 시험 |
| ⑬·㉛ | 초대 세 operation의 `failureReplay`와 기존 초대 계약 시험. 최초 남은 횟수를 잠김 뒤에도 재생 |
| ⑭ | 직접 쓴 사유·검수 글 최대 500자와 경계 시험 |
| ⑮ | `TradeClaim.replyState` 여섯 값과 다른 값 거부 시험 |
| ⑯ | 끝난 줄의 `TradeHiddenTransitionProblem` 및 현재 상태·판 미노출 시험 |
| ⑰·㉘ | `correctTradeOrderCanShip`의 ORD-40·RET-22, 열린 취소만 차단하고 반품·교환은 허용 |
| ⑱·⑳ | 다른 공급처 재발송 이후 `done`·null 판·원 회신의 제한된 이력과 409 미노출 |
| ⑲ | `TradeFile` 목적별 고정 이름의 허용·원본 이름 및 다른 목적 이름 거부 시험 |
| ㉑·㉜ | `TradeClaim.x-other-supplier-boundary`의 무알림과 기록 유무별 알림, 새 공급처·사유 비공개 |
| ㉙·㉚ | 줄·발주서·클레임 판 출처, 409 우선·412 재조회와 미노출 구조 시험 |
| ㉝ | `Claim.inspection` 최신 사건 판과 거래 검수 이력의 target_version 순서 |
| ㉞ | API.md 구매자 보존 문단에 R286 확정 내용을 반영 |
| ㉟ | `x-photo-input`의 개별 거부·초안 보존·자동 축소 금지, 413·422·415 코드와 `TradeClaim.inspectionPhotoHeicEnabled` 시험 |

R302의 v2 검사 코드는 T277-200·201의 공동 PR에서 공용 catalog·File.errors와 DB CHECK·migration을 함께 확장하고 두 판을 자동 대조한다(R304·R305). 이 PR은 거래 업로드가 확정된 v2 거절을 422로 투영하는 계약만 준비하며 기존 v1 공용 registry·DB CHECK 대조를 유지한다. v2 쓰기는 T277-155부터다.

원본 카드에 ㉒~㉗은 없다. 핵심 가치 점검: 조회와 회신은 기존 상품주문 줄에 귀속하고 상품·옵션 이름을 유지한다. 새 화면이나 공급처 중심 최상위 구조, 금액·이익 계산은 추가하지 않는다.

## R308 재검증

- 늦은 이미 출고의 판매처 취소 여부별 CAN-08·ORD-15·ORD-31과 자기 중지 정정 조건을 표 전체로 비교한다. 각 operation의 전이 ID와 출발·도착을 독립 비교하며 엑셀 송장 확정도 포함한다.
- 독립 검수의 `/tmp/r308/run/mut.log`·`mut2.mjs`를 확인하고 임시 별도 워크트리에서 해당 10개 변이를 재현했다. 제때 출고의 ORD-31, 중지함의 ORD-28, claimKinds, 사진 410, 줄 접수 추가 속성, 사진 업로드 상태, 회신 조회 활성 연결, 미첨부 구매자 차단, 재생 헤더, 409 상태 조건의 변이 10개가 모두 시험에서 검출됐다. 변이 코드는 PR에 넣지 않았다.
- 409의 상태·판 비노출, 클레임 종류와 회신 상태의 결합, 만료 기한과 정렬, 파일 형식 검사 순서·검사 대기 재시도도 구조로 대조한다. 사진과 검수의 실제 서버 처리는 후속이다.
