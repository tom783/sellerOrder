"""격리 DB와 임시 git worktree에서 회귀 변이 5개를 각각 확인한다."""
import os
from pathlib import Path
import subprocess
import tempfile

root = Path(__file__).resolve().parents[3]
variants = {
    "종료 이행": ("read-home.ts", "run.ended_at === null && !activeRunByItem.has(run.order_item_id)", "(!activeRunByItem.has(run.order_item_id) || run.ended_at !== null)", "supplier_resolution"),
    "판정 첫 대상만": ("read-home.ts", "group.push(target); targetsByException.set", "if (!group.length) group.push(target); targetsByException.set", "to deeply equal"),
    "응답 첫 대상만": ("home-reader.ts", "group.push(target); targetsByException.set", "if (!group.length) group.push(target); targetsByException.set", "to deeply equal [ 2, 2 ]"),
    "은퇴 옵션 허용": ("read-home.ts", "option && option.retired_at === null && productIdSet.has(option.product_id)", "option && productIdSet.has(option.product_id)", "expected true to be false"),
    "미룸 순위 무시": ("read-snapshot.ts", 't.exceptions.length && t.exceptions.every(id => exceptionStates.get(id) === "미룸")', 'false && t.exceptions.length && t.exceptions.every(id => exceptionStates.get(id) === "미룸")', "미룸"),
    "근거 순서 무시": ("read-home.ts", "].sort((a, b) => a - b).map(index => facts.exceptions[index]!)", "].map(index => facts.exceptions[index]!)", "to deeply equal"),
    "차수 제외 무시": ("read-home.ts", "includedKeys.has(key) || excluded.has(key)", "includedKeys.has(key)", "to deeply equal"),
    "묶음 영향 누락": ("home-reader.ts", 'if (row.target_kind === "mapping_group") for (const listing of row.listing_ids) for (const id of itemsByListing.get(listing) ?? []) affected.add(id);', "", "to be 3"),
    "대기 주문 0": ("read-snapshot.ts", "String(new Set(g.members.flatMap(m => [...waitingByListing.get(m.id) ?? []])).size)", '"0"', "to be 1"),
    "매칭필요 무시": ("read-home.ts", "item?.listing_id && matchingItems.has(item.id)", "item?.listing_id", "to deeply equal"),
    "제외 적용 시각 무시": ("read-home.ts", "exclusions.filter(e => e.applies_to_membership)", "exclusions", "to deeply equal"),
    "취소 차수 오늘 포함": ("read-home.ts", 'b.state !== "취소됨" && b.scheduled_at.getTime()', 'b.scheduled_at.getTime()', "to be false"),
    "차수 안 중복 줄 허용": ("read-home.ts", "includedKeys.has(key) || excluded.has(key)", "excluded.has(key)", "to deeply equal"),
    "취소 차수 원인 포함": ("read-home.ts", 'batches.filter(batch => batch.state !== "취소됨")', "batches", "to be false"),
}
if not os.environ.get("DATABASE_URL"):
    raise SystemExit("격리 PostgreSQL 17 DATABASE_URL이 필요합니다")
with tempfile.TemporaryDirectory(prefix="sellerorder-t277-172-") as directory:
    worktree = Path(directory) / "mutation"
    subprocess.run(["git", "worktree", "add", "--detach", str(worktree), "HEAD"], cwd=root, check=True)
    try:
        subprocess.run(["pnpm", "install", "--frozen-lockfile"], cwd=worktree, check=True)
        for name, (filename, old, new, expected) in variants.items():
            target = worktree / "packages/server/src" / filename
            source = target.read_text()
            if old not in source:
                raise RuntimeError(f"{name}: 변이 위치를 찾지 못했습니다")
            target.write_text(source.replace(old, new, 1))
            try:
                result = subprocess.run(["pnpm", "--filter", "@sellerorder/server", "exec", "vitest", "run", "--config", "vitest.integration.config.ts", "test/home-judgment-regression.integration.test.ts"], cwd=worktree, text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
                if result.returncode == 0 or expected not in result.stdout or "AssertionError" not in result.stdout:
                    print(result.stdout)
                    raise RuntimeError(f"{name}: 예상한 단언 실패를 확인하지 못했습니다")
                line = next(line for line in result.stdout.splitlines() if "AssertionError" in line)
                print(f"{name}: 검출 (종료 코드 {result.returncode}) {line}", flush=True)
            finally:
                target.write_text(source)
    finally:
        subprocess.run(["git", "worktree", "remove", "--force", str(worktree)], cwd=root, check=True)
