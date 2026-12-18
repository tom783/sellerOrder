# T277-99 공동 DB 문서 충돌 해결본

이 문서는 task_f909184b016d / ctx_55dc898055d9의 문서 전용 V1 인계다. 전용 DB 워크트리에서만 작성했으며 BE 워크트리의 HEAD·index·충돌 파일은 읽기만 했다. 기존 공동 cherry-pick을 변경·중단·건너뛰지 않았다.

## 고정 입력과 결과

- BE 읽기 위치: `/Users/hellground/orca/workspaces/sellerOrder/T277-88-read-provider`, HEAD `532c51a1cf6f4a5d269fefb7132090dcb3a9a12e`.
- 충돌 stage1: `609db00cdc0fe8325b9c1feb8e1362c6417bf8b8`.
- stage2: `7b182ede6d074239985cdcf73561961425539a15`; `2f5e935b1c161b66d9520c757212dd9eadd44f6f:docs/contracts/DB.md` 전체와 바이트 일치.
- stage3: `36b92349fa0a42a2f19341e51c3ae316a1d29ad0`; `0884c9efe1c4a773c43d01ea536b22cfc01138e3:docs/contracts/DB.md` 및 원 `9efad7e19bdd396ed48b21bfa66826f5fbd661e7`의 같은 파일과 바이트 일치.
- 해결 파일: `docs/contracts/DB.md`.
- 해결 blob: `2285ee0f8dc642d4b74c3501ddda29e8402b87d9`.
- 해결 파일 SHA-256: `27b857906ff2df932aa14219997b1ead76f4cf6ea57bbbf97893a93e04dab3ab`.
- 작성 원격 ref: `refs/heads/tom783/T277-99-product-list-snapshot`; 해결 커밋의 전체 SHA는 worker_done 인계에 고정한다.

원 `9efad7e`와 비교하면 DB.md §18.7의 운영 전환·공동 PR 인수 문단 두 개만 `2f5e935` 판으로 갱신했다(2행 추가·2행 삭제). §18.8과 그 앞의 T277-99 범위 설명은 그대로다. SQL/schema/type·검증 코드·기존 V2 기록은 수정하지 않았다. 해결 커밋에는 DB.md와 이 문서만 포함한다.

## 두 블록 보존 V1

§18.7은 `2f5e935`의 해당 제목부터 EOF까지 **6,647 bytes** 전체를 그대로 넣었다. SHA-256은 `5d6d086948642c611a156a549503d582394c63052d13ca0ff8c2296516073fd1`이며 stage2의 같은 블록과도 같다. drain·14판·새 writer/reader·external_id NULL0건 확인·900초 자연 만료/cleanup·reader 개방, C2/C3·CI7·최종 DB 인수 문단을 삭제·축약하지 않았다.

§18.8은 원 `0884c9e`의 해당 제목부터 EOF까지 **4,337 bytes** 전체를 그대로 넣었다. SHA-256은 `4d5d18b86bc427eb4c10703bb853e6d2bef6d616c67d3725c8d78ef6c2844fd5`이며 stage3 및 원 `9efad7e`의 같은 블록과도 같다. 두 블록 사이에는 기존과 같은 빈 줄 두 개만 둔다.

§18.7 이전 prefix도 원 `9efad7e`와 바이트 일치하며 각 절 제목은1개씩이다. 충돌 표식0·`git diff --check` 성공을 확인했다. 작업 시작/해결 파일 작성 후 BE HEAD·stage1/2/3 목록·BE 충돌 파일 SHA-256을 읽기 전용으로 재대조해 변경 없음을 확인했다. 문서 충돌 해결 V1만 실행했으며 PostgreSQL·V2는 반복하지 않았다.

## BE 적용 순서

아래 명령은 **BE 담당자가 자기 워크트리에서 실행할 인계**다. DB 작성자는 실행하지 않았다. HEAD532c51a 및 위 stage1/2/3가 같은 기존0884c9e cherry-pick 충돌일 때만 적용한다. 이미 시퀀스나 문서가 달라졌으면 이 전체 blob으로 덮지 않고 조정자에게 새 입력을 확인한다.

1. 현재 HEAD와 충돌 stage를 읽어 위 고정 입력과 대조한다.
2. 해결 ref를 fetch해 blob이 존재하는지 먼저 확인한다.

```sh
git fetch origin refs/heads/tom783/T277-99-product-list-snapshot
git cat-file -e '2285ee0f8dc642d4b74c3501ddda29e8402b87d9^{blob}'
```

3. 확인한 고정 blob을 현재 충돌 경로에만 반영하고 SHA-256·diff를 대조한다.

```sh
git cat-file blob 2285ee0f8dc642d4b74c3501ddda29e8402b87d9 > docs/contracts/DB.md
shasum -a 256 docs/contracts/DB.md
git diff --check -- docs/contracts/DB.md
```

예상 SHA-256은 위 `27b857...ab3ab`다. 전체 표기와 비교한다. 이미 충돌 없이 staged된 SQL/schema/type·나머지 파일은 그대로 둔다.

4. 문서 경로만 stage한 다음 기존 cherry-pick 시퀀스를 계속한다.

```sh
git add docs/contracts/DB.md
git cherry-pick --continue
```

기존 시퀀스에 예정된 `9efad7e`는 기존 순서대로 이어간다. 새 해결 커밋 자체를 별도로 cherry-pick하는 방식이 아니라 위 문서 blob을 현재0884c9e 충돌 해결에 사용한다. 원장·항목 종료·공동 PR 병합·운영 실행은 이 인계 범위가 아니다.
