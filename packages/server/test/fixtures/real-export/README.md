# 실제 스프레드시트 프로그램 내보내기 fixture

두 XLSX 파일은 프로그램이 출력한 바이트를 그대로 보관한다. 테스트는 파일 내용을 로그에 출력하지 않고 각각 지정된 탭의 첫 줄을 머리글로 선택해 실제 HTTP·격리 PostgreSQL 검사 결과를 확인한다.

- `libreoffice-7.4-synthetic.xlsx`: 직접 작성한 합성 CSV `Recipient,Order Quantity,Sender`와 `Synthetic Recipient,2,Synthetic Sender`를 격리된 `node:26-bookworm-slim` 컨테이너에서 Debian bookworm `libreoffice-calc` 패키지 `4:7.4.7-1+deb12u14`의 LibreOffice 7.4.7.2로 `libreoffice -env:UserInstallation=file:///tmp/lo-profile --headless --convert-to xlsx --outdir /fixtures /fixtures/libreoffice-input.csv` 실행. 시스템 전체 앱 설치는 하지 않았다. 시트 1, 머리글 1행을 검사한다. SHA-256: `be12eeb7816270698af3379ae1931ca29282ac772915e53f7e1f1f03c8539d55`.
- `google-sheets-fictional.xlsx`: [Google Docs Editors 공개 커뮤니티 글](https://support.google.com/docs/thread/102622538/how-can-i-extract-a-student-list-by-prof-in-this-example?hl=en)의 작성자가 명시적으로 가상 데이터라고 설명하고 공개한 [예제 시트](https://docs.google.com/spreadsheets/d/1XzEQaKad1CiZLv569CjYbXoh85-TYronwhxfIQkjoAs/edit)를 2026-12-24에 로그인 없이 Google Sheets의 `export?format=xlsx`로 내려받은 원본이다. 시트 2, 머리글 1행을 검사한다. 시트 1의 머리글 2행·표본 3행에는 범위에 겹치는 조건부 서식과 drawing이 있으므로 기존 정책상 이 탭의 422는 별도다. SHA-256: `f2e4bd1a8b9da3ee0f99f7240673a6678283463da0d2bfe0d7d7298323de5654`.

Google 샘플은 게시자가 공개한 가상 예제이고 당사 고객이나 오너 실물 양식이 아니다. Google 커넥터의 자격 증명을 사용하지 않았고 ZIP/XML을 편집하거나 재조합하지 않았다.
