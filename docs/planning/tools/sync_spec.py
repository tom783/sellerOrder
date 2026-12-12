#!/usr/bin/env python3
"""docs/planning/index.json → docs/SERVICE_SPEC.md 부록(상태 전이·수용 사례) 투영과 원문 hash 갱신.

원본은 index.json이다. SERVICE_SPEC의 부록 구간(마커 사이)은 손으로 고치지 않는다.
사용: python3 docs/planning/tools/sync_spec.py  (저장소 루트에서)
"""
import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
INDEX = ROOT / 'docs/planning/index.json'
START = '<!-- index.json 투영 시작: 손으로 고치지 않는다 -->'
END = '<!-- index.json 투영 끝 -->'


def cell(text):
    return str(text).replace('|', '／').replace('\n', ' ')


def render(plan):
    out = [START, '', '## 부록 A. 상태 전이 (index.json 투영)', '',
           f"기준 revision: `{plan['revision']}`. 고칠 때는 index.json을 고치고 이 스크립트를 다시 돌린다.", '']
    for beh in plan['behaviors']:
        out += [f"### {beh['id']} — {', '.join(beh['feature_ids'])}", '',
                f"- 상태: {' · '.join(beh['states'])}",
                f"- 시작: {', '.join(beh['initial_states'])} / 종료: {', '.join(beh['terminal_states']) or '없음'}",
                f"- 행위자: {', '.join(beh['actors'])} · 스토리: {', '.join(beh['story_ids'])} · 정책: {', '.join(beh['policy_ids'])}",
                f"- 분기 선정 이유: {beh['coverage_rationale']}", '',
                '| 전이 | 현재 → 다음 | 행위자·사건 | 조건 | 사용자 피드백 | 효과·인계 |', '|---|---|---|---|---|---|']
        for t in beh['transitions']:
            out.append(f"| {t['id']} | {t['from']} → {t['to']} | {cell(t['actor'])}: {cell(t['event'])} | {cell(t['condition'])} | {cell(t['feedback'])} | {cell(t['effects'])} |")
        out.append('')
    out += ['## 부록 B. 수용 사례 경로 (index.json 투영)', '',
            '| 사례 | 종류 | 시작 → 결과 | 전이 순서 | 관찰할 결과·금지 결과 | 화면 관찰 |', '|---|---|---|---|---|---|']
    for s in plan['scenarios']:
        vis = ', '.join(f"{v['key']}({v['mode']})" for v in s['visual_checks']) or f"비대상: {s.get('nonvisual_reason', '')}"
        out.append(f"| {s['id']} | {s['kind']} | {s['given_state']} → {s['expected_state']} | {' → '.join(s['steps'])} | {cell('; '.join(s['expected']))} | {cell(vis)} |")
    out += ['', '## 부록 C. 정책 본문 (index.json 투영)', '',
            '| 정책 | 판 | 조건 | 허용 | 금지 | 예외 | 우선순위 | 판정 기준 사건 | 결정 |', '|---|---|---|---|---|---|---|---|---|']
    for p in plan['policies']:
        out.append(f"| {p['id']} | {p['version']} | {cell(p['conditions'])} | {cell(p['allowed'])} | {cell(p['forbidden'])} | {cell(p['exceptions'])} | {cell(p['precedence'])} | {cell(p['applicability']['basis'])} | {', '.join(p['decision_ids'])} |")
    out += ['', '적용 범위(모든 정책 공통, 1판): ' + cell(plan['policies'][0]['applicability']['population']) + ' · 되돌림: ' + cell(plan['policies'][0]['applicability']['rollback']), '',
            '## 부록 D. 결정 상태 (index.json 투영)', '',
            '| 결정 | 상태 | 위험 | 책임 | 질문(당시 제안) | 결정 내용 | 이유 |', '|---|---|---|---|---|---|---|']
    for d in plan['decisions']:
        out.append(f"| {d['id']} | {d['status']} | {d['risk']} | {cell(d['owner'])} | {cell(d.get('question', ''))} | {cell(d.get('decision', ''))} | {cell(d['rationale'])} |")
    out += ['', END]
    return '\n'.join(out)


def main():
    plan = json.loads(INDEX.read_text())
    spec_path = ROOT / plan['sources']['service_spec']['path']
    spec = spec_path.read_text()
    block = render(plan)
    if START in spec and END in spec:
        head, rest = spec.split(START, 1)
        _, tail = rest.split(END, 1)
        spec = head + block + tail
    else:
        spec = spec.rstrip('\n') + '\n\n' + block + '\n'
    spec_path.write_text(spec)
    for key in ('functional', 'service_spec'):
        path = ROOT / plan['sources'][key]['path']
        plan['sources'][key]['sha256'] = hashlib.sha256(path.read_bytes()).hexdigest()
    INDEX.write_text(json.dumps(plan, ensure_ascii=False, indent=2) + '\n')
    print('synced', spec_path.relative_to(ROOT), 'and source hashes')


if __name__ == '__main__':
    main()
