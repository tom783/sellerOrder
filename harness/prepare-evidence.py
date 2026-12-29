from pathlib import Path
from statistics import median
import json
import sys

here = Path(__file__).parent
raw = Path(sys.argv[1]) if len(sys.argv) > 1 else here / "raw"
variants = ("before", "after")
sizes = ("S", "H")
screens = {"detail": "상품 상세", "mapping": "상품 연결"}
summary_api = "/v1/home/summary"
metrics = [
    ("본문", lambda item: item["paintedBody"] or item["bodyLcp"] or item["firstBody"]),
    ("문서 LCP", lambda item: item["lcp"]),
    ("왼쪽 첫 줄", lambda item: item["firstRow"]),
    ("로딩 표시 종료", lambda item: item["clearAt"]),
    ("메뉴 응답", lambda item: next(api["end"] for api in item["api"] if api["path"] == summary_api)),
]
def ms(value):
    return f"{value / 1000:.2f}" if value is not None else "—"

def data(variant, size):
    return json.loads((raw / f"nonhome-{variant}-nonhome_{size.lower()}.json").read_text())

def group(variant, size, screen):
    runs = [item for item in data(variant, size)["results"] if item["screen"] == screen]
    assert len(runs) == 5, (variant, size, screen, runs)
    return runs

def value(runs, metric):
    values = [value for item in runs if (value := metric(item)) is not None]
    return median(values) if values else None

def cells():
    for size in sizes:
        for key, screen in screens.items():
            before, after = (group(variant, size, key) for variant in variants)
            yield [screen, size] + [f"{ms(value(before, measure))} → {ms(value(after, measure))}" for _, measure in metrics]

def write_table():
    header = ["화면", "자료 판"] + [name for name, _ in metrics]
    table = ["| " + " | ".join(header) + " |", "|"+"|".join(["---"]*len(header))+"|"]
    table += ["| " + " | ".join(row) + " |" for row in cells()]
    return "\n".join(table)

def write_loads():
    lines = ["| 자료 판 | 기준 main | PR head |", "|---|---|---|"]
    for size in sizes:
        before, after = (data(variant, size) for variant in variants)
        lines.append(f"| {size} | {before['start']} → {before['end']} | {after['start']} → {after['end']} |")
    return "\n".join(lines)

def representative():
    lines = ["| 화면 | 판 | 본문 | 왼쪽 목록 | 메뉴 |", "|---|---|---|---|---|"]
    for key, screen in screens.items():
        for variant, label in zip(variants, ("기준", "변경")):
            runs = group(variant, "H", key)
            by_body = sorted(runs, key=lambda item: item["firstBody"] if item["firstBody"] is not None else 1e12)
            sample = by_body[2]
            api = {item["path"]: item for item in sample["api"]}
            body = next(item for item in sample["api"] if item["path"].startswith(("/v1/products/", "/v1/listing-connection-rows")))
            timing = [f"{entry['start']} → {entry['end']}" for entry in (body, api["/v1/products"], api[summary_api])]
            lines.append("| " + " | ".join([screen, label, *timing]) + " |")
    return "\n".join(lines)

print(write_table())
print()
print(write_loads())
print()
print(representative())
print()
for variant in variants:
    for size in sizes:
        source = data(variant, size)
        runs = source["results"]
        failures = [(r["screen"], r["run"], api["path"], api["status"]) for r in runs for api in r["api"] if api["status"] != 200]
        assert len(runs) == 10 and all(len(r["api"]) == 4 for r in runs)
        print(variant, size, "HTTP 오류", failures, "| 본문 계측 누락", sum(not (r["paintedBody"] or r["bodyLcp"]) for r in runs))
