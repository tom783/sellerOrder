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
    "묶음 영향 누락": ("home-reader.ts", 'if (row.target_kind === "mapping_group") for (const listing of row.listing_ids) for (const id of itemsByListing.get(listing) ?? []) affected.add(id);', "", "to be 3"),
    "대기 주문 0": ("read-snapshot.ts", "String(new Set(g.members.flatMap(m => [...waitingByListing.get(m.id) ?? []])).size)", '"0"', "to be 1"),
}
targeted_cases = {
    "보관 옵션의 주문 할 일 누락": (archived, "주문이 걸린 보관 옵션"),
    "판매 줄이 있는 매칭 필요의 근거 누락": (archived, "품목명 예외와 근거 없는 매칭 필요"),
    "경로 미확인 혼합 차수의 상품 누락": (archived, "경로 미확인 발주는 요약에만 표시 \\(보낼 발주 상품 목록: partial\\)"),
    "근거 순서 무시": (regression, "여러 판매 줄의 기한 없는 긴급 매칭"),
    "매칭필요 무시": (regression, "연결된 판매 줄의 공급사불가 주문"),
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
