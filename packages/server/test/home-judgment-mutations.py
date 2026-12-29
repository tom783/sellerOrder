"""격리 PG17과 커밋된 HEAD의 임시 worktree에서 홈 회귀 변이를 각각 확인한다."""
import os
from pathlib import Path
import subprocess
import tempfile

root = Path(__file__).resolve().parents[3]
regression = "home-judgment-regression.integration.test.ts"
archived = "home-claim-option.integration.test.ts"
test_command = ["pnpm", "ci:integration"]
variants = {
    "경로 미확인 혼합 차수의 상품 누락": ("home-read-model.ts", "included.some(order => order.productId === null)) pendingAttributionIncomplete", "included.every(order => order.productId === null)) pendingAttributionIncomplete", "to match object"),
    "취소 차수 원인 포함": ("read-home.ts", 'batches.filter(batch => batch.state !== "취소됨")', "batches", "to be false"),
    "종료 이행": ("read-home.ts", "run.ended_at === null && !activeRunByItem.has(run.order_item_id)", "(!activeRunByItem.has(run.order_item_id) || run.ended_at !== null)", "supplier_resolution"),
    "판정 첫 대상만": ("read-home.ts", "group.push(target); targetsByException.set", "if (!group.length) group.push(target); targetsByException.set", "to deeply equal"),
    "응답 첫 대상만": ("home-reader.ts", "group.push(target); targetsByException.set", "if (!group.length) group.push(target); targetsByException.set", "to deeply equal [ 2, 2 ]"),
    "보관 옵션의 주문 할 일 누락": ("read-home.ts", "return option && productIdSet.has(option.product_id) ? [option] : [];", "return option && option.retired_at === null && productIdSet.has(option.product_id) ? [option] : [];", "to match object"),
    "판매 줄이 있는 매칭 필요의 근거 누락": ("read-home.ts", "for (const item of uncoveredMatchingItems)", "for (const item of [...uncoveredMatchingItems].filter(id => !itemById.get(id)?.listing_id))", "to match object"),
    "미룸 순위 무시": ("read-snapshot.ts", 't.exceptions.length && t.exceptions.every(id => exceptionStates.get(id) === "미룸")', 'false && t.exceptions.length && t.exceptions.every(id => exceptionStates.get(id) === "미룸")', "미룸"),
    "근거 순서 무시": ("read-home.ts", "].sort((a, b) => a - b).map(index => facts.exceptions[index]!)", "].map(index => facts.exceptions[index]!)", "exceptionId"),
    "매칭필요 무시": ("read-home.ts", "item?.listing_id && matchingItems.has(item.id)", "item?.listing_id", "supplier_resolution"),
    "차수 제외 무시": ("read-batch-lines.ts", "then t.line_id is not null else e.line_id is null end", "then t.line_id is not null else true end", "to deeply equal"),
    "묶음 영향 누락": ("home-reader.ts", """        select i.id from order_items i where i.seller_id=r.seller_id and i.listing_id=any(r.listing_ids)
        union
""", "", "to be 3"),
    "대기 주문 0": ("read-snapshot.ts", "String(new Set(g.members.flatMap(m => [...waitingByListing.get(m.id) ?? []])).size)", '"0"', "to be 1"),
    "④ 이행 예외 가지 삭제": ("read-home-history.ts", """    select f.order_item_id from fulfillment_runs f where f.seller_id=${sellerId}::uuid
      and f.id=any(${causes("fulfillment")}::uuid[]) and f.ended_at is null
    union
""", "", "④ 취소된 주문 출고"),
    "⑦ 미전달 발주 가지 삭제": ("read-home-history.ts", """    select l.order_item_id from purchase_orders b
      join po_lines l on l.seller_id=b.seller_id and l.batch_id=b.id and l.ended_at is null
      where b.seller_id=${sellerId}::uuid and b.channel_snapshot is distinct from 'self'
        and b.state<>'취소됨' and (b.delivered_at is null or b.state='전달실패')
    union
""", "", "⑦ 밀린 발주"),
    "⑧ 오늘 전달 발주 가지 삭제": ("read-home-history.ts", """    union
    select l.order_item_id from ${successRows}
      join po_lines l on l.seller_id=${sellerId}::uuid and l.batch_id=success.batch_id
        and (l.ended_at is null or l.ended_at>success.first_success)""", "", "⑧ 오늘 보낸 주문"),
    "⑧ 전달 뒤 끝난 줄 누락": ("read-home-history.ts", "and (l.ended_at is null or l.ended_at>success.first_success)`", "and l.ended_at is null`", "⑧ 오늘 보낸 주문"),
    "음의 무한대 취소 누락": ("read-home-history.ts", " or i.cancel_confirmed_at='-infinity'", "", "음의 무한대 취소"),
    "오래된 취소까지 읽기": ("read-home-history.ts", "(i.cancel_confirmed_at>=${dayFrom} or i.cancel_confirmed_at='-infinity')", "i.cancel_confirmed_at is not null", "닫힌 이력 증가 전후의 반환 행 수"),
    "끝 상태까지 읽기": ("read-home-history.ts", "and f.state not in ('발송처리완료','이행중단','수취인가림')", "", "닫힌 이력 증가 전후의 반환 행 수"),
}
targeted_cases = {
    "보관 옵션의 주문 할 일 누락": (archived, "주문이 걸린 보관 옵션"),
    "판매 줄이 있는 매칭 필요의 근거 누락": (archived, "품목명 예외와 근거 없는 매칭 필요"),
    "경로 미확인 혼합 차수의 상품 누락": (archived, "경로 미확인 발주는 요약에만 표시 \\(보낼 발주 상품 목록: partial\\)"),
    "근거 순서 무시": (regression, "여러 판매 줄의 기한 없는 긴급 매칭"),
    "매칭필요 무시": (regression, "연결된 판매 줄의 공급사불가 주문"),
    **dict.fromkeys(("④ 이행 예외 가지 삭제", "⑦ 미전달 발주 가지 삭제", "⑧ 오늘 전달 발주 가지 삭제", "⑧ 전달 뒤 끝난 줄 누락", "음의 무한대 취소 누락"),
                    (regression, "오래된 이행 예외와 발주 줄")),
    **dict.fromkeys(("오래된 취소까지 읽기", "끝 상태까지 읽기"), (regression, "닫힌 이력이 늘어도")),
}
if not os.environ.get("DATABASE_URL"):
    raise SystemExit("격리 PostgreSQL 17 DATABASE_URL이 필요합니다")
with tempfile.TemporaryDirectory(prefix="sellerorder-t277-172-") as directory:
    worktree = Path(directory) / "mutation"
    subprocess.run(["git", "worktree", "add", "--detach", str(worktree), "HEAD"], cwd=root, check=True)
    try:
        subprocess.run(["pnpm", "install", "--frozen-lockfile"], cwd=worktree, check=True)
        subprocess.run([*test_command, regression, archived], cwd=worktree, check=True)
        for name, (filename, old, new, expected) in variants.items():
            target = worktree / "packages/server/src" / filename
            source = target.read_text()
            if source.count(old) != 1:
                raise RuntimeError(f"{name}: 변이 위치는 하나여야 합니다")
            target.write_text(source.replace(old, new, 1))
            try:
                case = targeted_cases.get(name)
                tests = [*test_command, case[0], "-t", case[1]] if case else [*test_command, regression]
                result = subprocess.run(tests, cwd=worktree, text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
                if result.returncode == 0 or expected not in result.stdout or "AssertionError" not in result.stdout:
                    print(result.stdout)
                    raise RuntimeError(f"{name}: 예상한 단언 실패를 확인하지 못했습니다")
                line = next(line for line in result.stdout.splitlines() if "AssertionError" in line)
                print(f"{name}: 검출 (종료 코드 {result.returncode}) {line}", flush=True)
            finally:
                target.write_text(source)
    finally:
        subprocess.run(["git", "worktree", "remove", "--force", str(worktree)], cwd=root, check=True)
