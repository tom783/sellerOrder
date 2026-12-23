# 스프레드시트 호환성 fixture

- `libreoffice-7.4-synthetic.xlsx`: 직접 작성한 합성 CSV `Recipient,Order Quantity,Sender`와 `Synthetic Recipient,2,Synthetic Sender`를 격리된 `node:26-bookworm-slim` 컨테이너에서 Debian bookworm `libreoffice-calc` 패키지 `4:7.4.7-1+deb12u14`의 LibreOffice 7.4.7.2로 `libreoffice -env:UserInstallation=file:///tmp/lo-profile --headless --convert-to xlsx --outdir /fixtures /fixtures/libreoffice-input.csv` 실행해 생성한 원본이다. 시스템 전체 앱 설치는 하지 않았다. 시트 1, 머리글 1행을 검사한다. SHA-256: `be12eeb7816270698af3379ae1931ca29282ac772915e53f7e1f1f03c8539d55`.
- 통합 시험의 빈 drawing 및 이름 또는 크기 없는 글꼴은 테스트 코드가 직접 만든 합성 XML과 XLSX다. 알려진 구조에 대한 처리만 검증하며 실제 Google Sheets 내보내기로 주장하지 않는다. 공개 Google 원본 바이너리는 저장소 변경에서 제거했다.
