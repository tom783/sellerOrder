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
    "종료 이행": ("read-home.ts", "run.ended_at === null && !activeRunByItem.has(run.order_item_id)", "(!activeRunByItem.has(run.order_item_id) || run.ended_at !== null)", "supplier_resolution"),
    "판정 첫 대상만": ("read-home.ts", "group.push(target); targetsByException.set", "if (!group.length) group.push(target); targetsByException.set", "to deeply equal"),
    "응답 첫 대상만": ("home-reader.ts", "group.push(target); targetsByException.set", "if (!group.length) group.push(target); targetsByException.set", "to deeply equal [ 2, 2 ]"),
    "보관 옵션의 주문 할 일 누락": ("read-home.ts", "return option && productIdSet.has(option.product_id) ? [option] : [];", "return option && option.retired_at === null && productIdSet.has(option.product_id) ? [option] : [];", "to match object"),
    "판매 줄이 있는 매칭 필요의 근거 누락": ("read-home.ts", "for (const item of uncoveredMatchingItems)", "for (const item of [...uncoveredMatchingItems].filter(id => !itemById.get(id)?.listing_id))", "to match object"),
    "미룸 순위 무시": ("read-snapshot.ts", 't.exceptions.length && t.exceptions.every(id => exceptionStates.get(id) === "미룸")', 'false && t.exceptions.length && t.exceptions.every(id => exceptionStates.get(id) === "미룸")', "미룸"),
    "차수 제외 무시": ("read-batch-lines.ts", "then t.line_id is not null else e.line_id is null end", "then t.line_id is not null else true end", "to deeply equal"),
    "묶음 영향 누락": ("home-reader.ts", 'if (row.target_kind === "mapping_group") for (const listing of row.listing_ids) for (const id of itemsByListing.get(listing) ?? []) affected.add(id);', "", "to be 3"),
    "대기 주문 0": ("read-snapshot.ts", "String(new Set(g.members.flatMap(m => [...waitingByListing.get(m.id) ?? []])).size)", '"0"', "to be 1"),
    "매칭필요 무시": ("read-home.ts", "item?.listing_id && matchingItems.has(item.id)", "item?.listing_id", "to deeply equal"),
    "취소 차수 원인 포함": ("read-home.ts", 'batches.filter(batch => batch.state !== "취소됨")', "batches", "to be false"),
    "경로 미확인 혼합 차수의 상품 누락": ("home-read-model.ts", "included.some(order => order.productId === null)) pendingAttributionIncomplete", "included.every(order => order.productId === null)) pendingAttributionIncomplete", "to match object"),
}
archived_cases = {
    "보관 옵션의 주문 할 일 누락": "주문이 걸린 보관 옵션",
    "판매 줄이 있는 매칭 필요의 근거 누락": "품목명 예외와 근거 없는 매칭 필요",
    "경로 미확인 혼합 차수의 상품 누락": "경로 미확인 발주는 요약에만 보이며 보낼 발주 상품 목록은 partial",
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
                tests = [*test_command, archived, "-t", archived_cases[name]] if name in archived_cases else [*test_command, regression]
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
