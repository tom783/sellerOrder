# T277-46 공급처 양식 정적 서식·날짜 codec 판1

- 기술 계약: `supplier-template/v1` · `rule_format_version = 1` · 작성 데이터베이스 설계 · 2026-12-14
- 상태: R79가 승인한 저장 의미를 SQL 전에 구체화한 문서다. 구현/PG17 검증 완료가 아니다. 상위 저장 계약은 [draft.2](T277-46-supplier-template-draft.md)다.
- 정책 입력: 기획 PR44 병합판 BR-019·TRN-FORM-01~07·SUPPLIER_FORMS, R79 저장안 승인, 날짜는 [PR49](https://github.com/tom783/sellerOrder/pull/49) head `b2f455e56e333b6d2c0eea9fc74adf9fcd7dbe3f`의 기획 답이다. PR49 직접 조회 시 OPEN·mergedAt 없음이다. 정책 답 확정과 main 병합을 구분하고 구현 직전에 병합판/바이트를 재대조한다.
- 변경: 날짜 허용값0 fallback은 기획 답 전 조건으로 종료했다. **현재 판1은 날짜 네 형식**을 명세한다. 진단 저장은 T277-54로 분리돼 본 codec에 키/확장 칸이 없다.

## 1. 보존 단위와 실패 경계

양식판은 `layout_spec` 객체와 `column_specs` 배열의 완성된 값 객체다. 한 시트의 머리글 한 줄과 열별 반복 본문 서식을 표현한다. 원 시트의 정적 표시 속성을 풀어 아래 타입으로 정제하며 원 zip/XML·workbook 사본을 저장하지 않는다. 열별 header/body 서식은 분리해서 노란 필수 머리글을 본문 전체에 잘못 복사하지 않는다. 필수 여부는 판매자의 확인값이며 노란색 자체를 DB 정책으로 바꾸지 않는다.

다른 시트·지난 주문 자료 행·원 파일·원 파일명·시트명·관계 ID·기존 셀 값/수식/계산 캐시는 저장 입력에 들어가지 않는다. 빈 양식이나 예시 행에서 **스타일 속성만** 읽을 수 있지만 수취인 값/자료 행 구조를 이 JSON으로 넘기지 않는다. 첫 자료 줄 고정값 후보도 메모리에만 있고, 판매자가 확인한 constant 한 칸의 text만 별도로 저장한다.

codec 판1로 정확히 재현할 수 없는 선택 시트의 정적 서식은 파서가 저장 전 거부하고 미지원 위치/속성 이름만 알린다. 지원하지 않는 서식을 없애서 저장하거나 현재판을 바꾸지 않는다. 다중 머리글/병합 셀·복수 본문 서식 패턴·gradient·조건부 서식·대각선 테두리·rich text run·위첨자/아래첨자·그림/인쇄 배치·테이블 자동 스타일·outline/group 등은 판1 표현이 없으므로 재현을 약속하지 않고 해당 양식 저장을 거부한다. 원문이 버리라고 정한 다른 시트/자료 값과, 보존할 정적 서식인데 판1이 지원하지 못하는 경우를 구분한다.

원 OOXML 구조/스타일 index·theme ID의 바이트 재현은 목표가 아니다. 지원한 정적 속성의 **해석된 값**을 새 xlsx에 복원한다. theme/indexed 색과 style 상속은 업로드 때 실제 값으로 해석하고 theme/font에 대한 외부 참조를 남기지 않는다. 해석에 필요한 정의가 없거나 불명하면 거부한다. 원본 두 파일의 실제 스타일 바이트는 이 작업에서 제공받지 않았으므로 조사표의 10/22열 구조 외에 두 파일 전체가 판1에서 수용된다고 선언하지 않는다.

## 2. 공통 타입과 정확한 key 집합

아래 표의 객체 key는 **모두 필수이고 표에 없는 key는 모든 깊이에서 금지**다. NULL을 허용한 칸만 JSON null이 가능하다. 누락·빈 객체·대소문자 다른 key·타입 문자열 강제변환을 허용하지 않는다. 숫자는 JSON number이며 양수/정수 조건은 숫자 값으로 검사한다. `"12"`, `true`, 빈 문자열을 숫자로 바꾸지 않는다. JSONB 변환 전 중복 key 거부는 파서 인수이며 DB는 전달된 JSONB의 정확한 집합/타입을 검사한다.

| 공통 타입 | 정의 |
| --- | --- |
| `positive_number` | JSON number, 값 > 0. 크기/단위는 해당 필드에 명시. NaN·Infinity·문자열 숫자 금지 |
| `nonnegative_number` | JSON number, 값 >= 0. 열폭0도 숨김 여부와 별도로 원 값을 보존 |
| `uint32` | JSON number, 정수 0..4294967295. OpenXML unsignedInt 표현의 기술 범위이며 제품 정책 수치 아님 |
| `argb` | JSON string, 정규식 `^[0-9A-F]{8}$`에 정확히 일치. 알파 포함8자리 대문자 hex. 짧은색/색이름/CSS/URL 금지 |
| `argb_or_null` | 위 argb 또는 null. null은 해당 색 속성이 자동/미지정임을 뜻하며 임의 색으로 대체하지 않음 |
| `font_name` | 빈 값/공백만은 금지인 문자열. 제어문자·`<`·`>`·`/`·`\`·`:`는 허용하지 않음. 실제 workbook에서 해석한 글꼴 이름만 파서가 전달. DB가 글꼴 설치/원본 출처를 증명하는 타입은 아님 |
| `cell_text` | JSON string. 머리글/확인 고정값의 글을 보존하며 숫자·객체·배열 금지. 값 자체는 실행 코드로 해석하지 않음 |

ARGB의 표현과 색 참조 종류는 [Microsoft OpenXML ForegroundColor](https://learn.microsoft.com/en-us/dotnet/api/documentformat.openxml.spreadsheet.foregroundcolor?view=openxml-2.9.1)를 대조했다. theme/index를 해석된 색으로 바꾸는 것은 본 저장 codec의 결정이다. 정규식 통과만으로 원본/PII 무포함을 보장했다고 보고하지 않는다.

### 2.1 `layout_spec` 객체

| key | 타입 | 출력 보존 의미 |
| --- | --- | --- |
| `header_height_pt` | positive_number | 선택 머리글 행의 해석된 높이(point) |
| `body_height_pt` | positive_number | 반복 본문 행의 해석된 고정 높이(point) |

머리글은 출력 첫 행, 본문은 그 아래 상품주문당 한 행이다. 병합·별도 제목·반복마다 다른 행높이는 판1에서 지원하지 않는다. 새 폰트/높이 기본값을 발명하지 않고 원 시트 기본값도 해석해 명시한다. row 높이와 column 폭/숨김이라는 속성의 근거는 [OpenXML Row](https://learn.microsoft.com/en-us/dotnet/api/documentformat.openxml.spreadsheet.row?view=openxml-3.0.1)·[Column](https://learn.microsoft.com/en-us/dotnet/api/documentformat.openxml.spreadsheet.column?view=openxml-3.0.1)이다. 자동 높이/자동 폭이 콘텐츠에 따라 달라져 고정 값으로 재현할 수 없으면 저장 전에 거부한다.

### 2.2 `column_specs` 배열 원소

배열은 비어 있지 않고 position=배열 위치(1부터)다. 중복·구멍·재정렬을 허용하지 않는다. 숨김 열과 이름이 비어 있는 사용 열도 위치를 차지한다. 최소 하나는 공백이 아닌 머리글이어야 한다. 같은 머리글·같은 binding이 여러 열에 있는 것은 허용한다.

| key | 타입/조건 | 의미 |
| --- | --- | --- |
| `position` | JSON number, 양수 정수, 배열 위치와 동일 | 원 열 순서. 열 문자/컬럼명으로 새 순서를 추측하지 않음 |
| `header` | cell_text | 원 머리글 글자. 빈 머리글도 순서를 지키며 전체가 빈 머리글인 양식은 금지 |
| `hidden` | boolean | 해당 열의 원 숨김. 숨김이어도 양식에서 빼지 않음 |
| `width_chars` | nonnegative_number | 원 열의 해석된 OpenXML 폭 단위. pixel값과 혼용하지 않음 |
| `style` | 아래 객체 | 정확히 `header`, `body` 두 key이며 각각 3절 cell_style |
| `binding` | draft.2 §3.2의 12개 문자열 중 하나 | 우리 값10종/constant/blank만. expression/script/외부 lookup 없음 |
| `required` | boolean | 판매자가 저장한 필수 표시 |
| `constant_value` | cell_text 또는 null | constant이면 공백이 아닌 글, 그 외는 null. 실제 text를 trim/숫자변환해서 저장하지 않음 |
| `date_display` | 날짜 네 문자열 중 하나 또는 null | purchase_order_date에서만 비NULL 필수, 그 외 null |

`required=true AND binding=blank`는 거부한다. `delivery_memo`는 required=true로 저장할 수 있으며 주문에 메모가 없어도 제외 사유를 만들지 않는다. `binding=constant`의 빈 값은 required 여부와 무관하게 비움으로 가장하지 못하게 거부한다.

## 3. cell_style의 닫힌 구조

cell_style의 정확한 key는 `font`, `fill`, `border`, `alignment`다. 네 객체의 정확한 key는 아래와 같다. 원 fontId/fillId/borderId/xfId·원 XML·새 metadata/extra는 입력받지 않는다. 실제 서식이 아래 속성을 넘어가면 원본을 보관하는 우회 없이 판1 미지원으로 처리한다. OpenXML의 font/fill/border/alignment 구분은 [CellFormat](https://learn.microsoft.com/en-us/dotnet/api/documentformat.openxml.spreadsheet.cellformat?view=openxml-2.8.1)을 대조했다.

### 3.1 font

| key | 타입/허용값 |
| --- | --- |
| `name` | font_name |
| `size_pt` | positive_number |
| `bold`, `italic`, `strike` | 각각 boolean |
| `underline` | `none`, `single`, `double`, `singleAccounting`, `doubleAccounting` 중 하나 |
| `color_argb` | argb_or_null |

글꼴 속성과 밑줄 표현은 [OpenXML Font](https://learn.microsoft.com/en-us/dotnet/api/documentformat.openxml.spreadsheet.font?view=openxml-3.0.1)·[UnderlineValues](https://learn.microsoft.com/en-us/dotnet/api/documentformat.openxml.spreadsheet.underlinevalues?view=openxml-3.0.1)를 대조했다. font scheme은 사용 글꼴 이름으로 해석하고 원 scheme 문자열/임의 폰트 파일/URL은 저장하지 않는다. 원 글꼴의 outline/shadow/condense/extend/수직 문자 속성 등 판1에 없는 시각 효과는 버리지 않고 미지원으로 거부한다. 폰트가 설치되지 않은 환경의 픽셀 일치까지 DB가 보장하지 않는다.

### 3.2 fill

| key | 타입/허용값 |
| --- | --- |
| `pattern` | `none`, `solid`, `mediumGray`, `darkGray`, `lightGray`, `darkHorizontal`, `darkVertical`, `darkDown`, `darkUp`, `darkGrid`, `darkTrellis`, `lightHorizontal`, `lightVertical`, `lightDown`, `lightUp`, `lightGrid`, `lightTrellis`, `gray125`, `gray0625` 중 하나 |
| `foreground_argb`, `background_argb` | 각각 argb_or_null |

값 목록의 근거는 [OpenXML PatternValues](https://learn.microsoft.com/en-us/dotnet/api/documentformat.openxml.spreadsheet.patternvalues?view=openxml-3.0.1)다. pattern=none은 두 색 null, solid는 foreground 비NULL·background null, 나머지 패턴은 두 색 비NULL로 완결시킨다. gradient stop/조건식/이미지 배경은 판1이 아니며 해당 key를 거부한다.

### 3.3 border

정확히 `left`, `right`, `top`, `bottom` 네 side가 있다. 각 side는 정확히 `line`, `color_argb` 두 key다. `color_argb`는 argb_or_null이며 line=none이면 null이다. 다른 line의 null은 원 서식의 자동색이다.

line의 허용값은 `none`, `thin`, `medium`, `dashed`, `dotted`, `thick`, `double`, `hair`, `mediumDashed`, `dashDot`, `mediumDashDot`, `dashDotDot`, `mediumDashDotDot`, `slantDashDot`다. [OpenXML BorderStyleValues](https://learn.microsoft.com/en-us/dotnet/api/documentformat.openxml.spreadsheet.borderstylevalues?view=openxml-3.0.1)의 직렬화 값을 대조했다. 대각선/안쪽 테두리·임의 SVG/CSS 경로는 이 네 side에 숨겨 넣지 않는다.

### 3.4 alignment

| key | 타입/허용값 |
| --- | --- |
| `horizontal` | `general`, `left`, `center`, `right`, `fill`, `justify`, `centerContinuous`, `distributed` 중 하나 |
| `vertical` | `top`, `center`, `bottom`, `justify`, `distributed` 중 하나 |
| `wrap_text`, `shrink_to_fit`, `justify_last_line` | 각각 boolean |
| `indent` | uint32. 0보다 크면 horizontal은 left/right/distributed 중 하나 |
| `text_rotation` | JSON number, 정수0..180. 판1은 이 밖의 세로 쌓기 표현을 지원하지 않음 |
| `reading_order` | JSON number, 정수0/1/2 |

직렬화 값은 [HorizontalAlignmentValues](https://learn.microsoft.com/en-us/dotnet/api/documentformat.openxml.spreadsheet.horizontalalignmentvalues?view=openxml-3.0.1)·[VerticalAlignmentValues](https://learn.microsoft.com/en-us/dotnet/api/documentformat.openxml.spreadsheet.verticalalignmentvalues?view=openxml-3.0.1), 숫자/들여쓰기/줄바꿈 의미는 [Alignment](https://learn.microsoft.com/en-us/dotnet/api/documentformat.openxml.spreadsheet.alignment?view=openxml-3.0.1)를 대조했다. DB가 정의한 연산자/표현식은 없다.

## 4. 날짜와 문자 셀

### 4.1 기획 원본과 네 형식

기획 PR49 답의 업무 원본은 **파일을 만든 발주 차수의 날짜(한국 시간), 시각 없음**이다. 현 저장 모델에서 `purchase_orders.scheduled_at AT TIME ZONE 'Asia/Seoul'`의 date를 `batch_template_snapshots.batch_date`에 DB가 고정한다. 수동 지금 발주의 scheduled_at은 기존의 실제 발생 instant다. 서버/DB의 파일 생성 현재 날짜, 클라이언트 날짜, UTC 날짜로 대체하지 않는다.

| date_display의 정확한 값 | 같은 batch_date=2026-12-15의 출력 text |
| --- | --- |
| `yyyy-MM-dd` | `2026-12-15` |
| `yyyy.MM.dd` | `2026.12.15` |
| `yyyyMMdd` | `20261215` |
| `yyyy/MM/dd` | `2026/12/15` |

분기 네 개가 전부다. 문자열을 SQL `to_char` 형식이나 JS/Excel formatter에 그대로 넘기지 않는다. 내부 고정 분기를 고르고 연/월/일만 조립한다. 대소문자 변경·시간·timezone suffix·SQL패턴·custom numFmt·escape·후행 공백/개행은 다른 값이므로 거부한다. purchase_order_date에서 null/빈 문자열은 저장할 수 없고 다른 binding의 비NULL date_display도 거부한다.

업로드된 해당 칸의 표시 형식이 네 값 중 정확히 하나면 그 값을 후보로 제시하고, 아니면 yyyy-MM-dd를 후보로 제시한다. 임의 문자열 정규화/대소문자 치환으로 다섯 번째 패턴을 인정하지 않는다. 후보는 DB default/확정 저장이 아니며 판매자가 저장해야 적용한다. 저장된 불변판과 생성 snapshot의 선택을 따르므로 과거 파일을 새 후보/최신 설정으로 다시 쓰지 않는다.

기획 답 전 R79의 허용값0 fallback은 역사 조건으로만 보존한다. 현재 codec 문서/시험은 위 네 값으로 작성한다. PR49가 아직 main에 없으므로 SQL 시작 시 T277-44 병합 기준판과 함께 PR49의 병합/동일 내용을 다시 확인한다.

### 4.2 숫자/날짜도 문자열로 출력

머리글·고정값·전화·우편번호·수량·날짜를 포함해 모든 출력 셀은 text다. 원 numFmt 원문/서식의 계산 코드/날짜 일련번호를 저장해 실행하지 않는다. 원 header/body의 정적 표시 속성은 3절로 보존하되 숫자 표시 형식은 값이 text라는 BR-019 규칙을 따른다. 사용자 날짜 선택은 date_display의 네 가지 의미로 분리한다.

writer는 새 문자열 셀을 만들며 `formula`/formula cache/외부 관계를 만들지 않는다. OpenXML에서 문자열 셀과 숫자/날짜/수식 관련 타입은 구분된다([CellValues](https://learn.microsoft.com/en-us/dotnet/api/documentformat.openxml.spreadsheet.cellvalues?view=openxml-3.0.1)). `=1+1`, `+0101234`, `-메모`, `@문구`도 문자값 그대로다. 숫자로 읽었다가 문자열로 되돌려 앞0을 잃거나 실행 방지라는 이유로 임의 문자를 덧붙여 원문을 바꾸지 않는다.

## 5. 허용·거부 예와 실제 시험 연결

아래는 정상 완성 입력에 표시한 차이만 적용하는 사례다. 생략 표기는 예시 설명이며 실제 입력에서 필수 key를 생략할 수 있다는 뜻은 아니다. SQL 구현 전 문서 사례이며 현재 실제 DB 결과가 아니다.

| 사례 ID | 입력/행위 | 판정/검증 소유 |
| --- | --- | --- |
| CODEC-01 | 10열/22열의 연속 position, O/P hidden=true, E/G 동일 binding | DB 저장 허용. 머리글/열폭/숨김 왕복, writer 출력은 별도 |
| CODEC-02 | header 글자·노란 solid 머리글과 body 서식 분리, 유효 ARGB·폰트·테두리 | DB 허용, 모든 정적 key/값 왕복. 실제 원본 파일의 수용 검증과 구별 |
| CODEC-03 | 어느 깊이든 `raw_xml`, `payload`, `values`, `other_sheets`, `formula`, `extra` 추가 | DB CHECK 거부. 파서도 원형을 JSON에 복사하지 않음 |
| CODEC-04 | font size `"11"`, hidden `"true"`, 숫자 header/constant, side에 배열 | DB 타입 거부. 강제변환 없음 |
| CODEC-05 | 색 `#FFFF00`, 색 이름, 소문자/길이 다른 hex, URL을 font 이름에 넣음 | DB 거부. 정상 글꼴명 형태를 통과했다고 원본 출처까지 검증한 것은 아님 |
| CODEC-06 | 지원 밖 fill/대각선/gradient/병합/조건부 서식 | DB 미지원 key 거부. 원 workbook의 미표현 기능 발견은 파서가 저장 전 거부해야 함 |
| CODEC-07 | required+blank, constant 공백만, 다른 binding의 constant | DB 거부. required delivery_memo 자체는 허용하고 없는 요청 때문에 제외하지 않음 |
| CODEC-08 | purchase_order_date에 위 네 형식 각각 저장 | DB 허용, 날짜 결과는 표의 네 text와 일치 |
| CODEC-09 | `YYYY-MM-DD`, `yyyy-MM-dd HH:mm`, `yyyy-MM-dd\n`, `DD/MM/YYYY`, SQL format, null | 날짜 binding에서 DB 거부. 다른 binding에서는 date_display=null만 허용 |
| CODEC-10 | 원 칸 형식 일치/불일치, 저장 전 포기 | BE 후보는 해당값/yyyy-MM-dd. DB 판/현재 참조 변경0. DB가 원 파일을 보지 않고 후보 출처를 검증했다고 쓰지 않음 |
| CODEC-11 | 차수 scheduled_at=2026-12-14T14:59:59Z / 15:00:00Z | KST 날짜 각각12/14·12/15. 임의 file-created-at를 바꿔도 날짜 불변 |
| CODEC-12 | 차수는12/14, 실제 생성 시각은12/15; freeze/재시도는 더 늦음 | 출력 원본은 차수12/14. snapshot 날짜/판/형식 재지정 거부 |
| CODEC-13 | 앞0 전화/우편번호, 수량1·낱개2, `=1+1` 메모 | DB text 왕복 일치. 실제 xlsx 문자열 타입·formula 없음은 writer 별도 인수 |
| CODEC-14 | style metadata/날짜 key로 자료 행/다른 시트/원 파일 은닉 | DB 닫힌 key/type 거부와 파서 입력 금지. 허용 text의 의미·원본 미보관은 BE/파일 저장소 확인도 필요 |
| CODEC-15 | old 판의 style/날짜 일부 UPDATE, 새 형식판 없이 enum 확장 | DB 불변 guard 거부. 새 codec은 새 형식판과 영향 검증으로만 |

FORM-DB-05/06/13은 타입/키·불변·codec 거부, FORM-DB-14는 네 날짜/차수 원점·KST, FORM-DB-15는 DB text를 실제 PG17로 검증한다. writer의 xlsx 해석·폰트/열폭·그림 등 미지원 판단·수식 비실행·원본 미보관은 T277-47 인수이며 문서/SQL CHECK만으로 완료 처리하지 않는다.

## 6. DB 구현과 소비자 인수 조건

SQL 구현은 이 문서 key/타입/허용값을 검사하는 고정 판1 함수와 CHECK를 한 신규 migration에 넣는다. 함수는 전달받은 값만 검사하며 원본 파일·현재 공급처 설정·외부 catalog를 읽어 해석을 바꾸지 않는다. 실패는 false/명시된 CHECK 실패이고 알려지지 않은 key를 제거해 성공시키지 않는다. snapshot에 rule_format_version을 고정하고 조회 시 미지원 판을 현재 codec으로 임의 해석하지 않는다. 구현 입력 명세에 이 문서 hash와 SQL 검증 함수 정의 hash를 함께 남긴다.

T277-47에는 다음을 인계한다. 파일ID는 asset, 판ID는 별도 불변 양식판이다. 원 파일은 비영속 파싱 뒤 폐기하고 검증한 정적 구조만 저장한다. 생성 시 기존 정렬 잠금과 다시 읽기로 전제를 고정하고 batch 날짜/판을 받아 문자 셀로 쓴다. 미지원 서식은 이유를 보여 저장을 멈추며 후보 저장을 자동 승인하지 않는다. 필수 값의 실제 공백/배송 메모 예외·제외 근거/예외 원자 저장은 BE가 소유한다. 새 HTTP 오류/DTO/파서 라이브러리·앱 설정은 이 문서에서 확정하거나 직접 구현하지 않는다.
