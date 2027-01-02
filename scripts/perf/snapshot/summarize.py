"""T277-410 산출물을 보고서 표의 수로 줄인다. 짝수 번 중앙값은 가운데 둘의 평균이다. 사용: python3 -I summarize.py <산출물 폴더>"""
import glob, json, os, statistics as st, sys
from collections import defaultdict
root = sys.argv[1]; load = lambda p: json.load(open(p)); med = lambda v: st.median(v) if v else None
BUNDLE = ['/v1/seller/business-name', '/v1/home/summary', '/v1/dashboard', '/v1/products?sort=work_priority&limit=100', '/v1/home/tasks?view=rows&expandDispatch=false']
WEB468 = ['/v1/seller/business-name', '/v1/home/summary', '/v1/home/tasks?view=rows&expandDispatch=false', '/v1/home/tasks?scope=all&productId', '/v1/products/:id']
for d in sorted(glob.glob(root + '/*/')):
    tag = os.path.basename(d.rstrip('/'))
    for f in sorted(glob.glob(d + '*.json')):
        if os.path.basename(f).startswith('suites'): continue
        x = load(f); print(f"\n## {tag} · {x['cpu']} · 실패 {x.get('failure')} · {x.get('readyAt', '')[:16]}")
        if x['mode'] == 'cost':
            rounds = defaultdict(lambda: defaultdict(dict))
            for s in x['samples']:
                if s['phase'] == 'measure': rounds[s['arm']][s['round']][s['path']] = (s['pgCpuMs'], s['nodeCpuMs'])
            for arm in x['arms']:
                rs = list(rounds[arm].values()); pick = lambda ps, i: med([sum(r[p][i] for p in ps) for r in rs]); both = lambda ps: med([sum(sum(r[p]) for p in ps) for r in rs])
                ss = [s for s in x['samples'] if s['arm'] == arm and s['phase'] == 'measure' and s['path'] == '/v1/home/summary']; ins = defaultdict(list)
                for s in ss:
                    sums = defaultdict(float)
                    for dig, lead, ref, cpu in s['sql']: sums[(lead, ref)] += cpu or 0
                    for k, v in sums.items(): ins[k].append(v)
                top = sorted(((med(v), k) for k, v in ins.items()), reverse=True)[:6]
                print(f"{arm:12} n={len(rs)} 요약 PG {pick([BUNDLE[1]],0):.1f} 앱 {pick([BUNDLE[1]],1):.1f} 합 {both([BUNDLE[1]]):.1f} | 고정 묶음 PG {pick(BUNDLE,0):.1f} 앱 {pick(BUNDLE,1):.1f} 합 {both(BUNDLE):.1f} | #468 PG {pick(WEB468,0):.1f} 앱 {pick(WEB468,1):.1f} 합 {both(WEB468):.1f} | 같은 답 {sorted({s.get('same') for s in ss})}")
                print('             ', ' · '.join(f"{k[0]} {k[1]} {v:.1f}" for v, k in top))
                print('             ', {p: f"{pick([p],0):.1f}/{pick([p],1):.1f}" for p in dict.fromkeys(BUNDLE + WEB468)})
        elif x['mode'] == 'explain':
            for arm in x['arms']:
                agg, calls = defaultdict(lambda: defaultdict(float)), defaultdict(int)
                for p in x['triggers']:
                    if p['arm'] != arm: continue
                    for t in p['triggers']: k = (t['relation'] or '', t['name']); agg[k][p['round']] += t['ms']; calls[k] += t['calls']
                rows = sorted(((med([v.get(r, 0) for r in range(1, 6)]), k, calls[k] / 5) for k, v in agg.items()), reverse=True)
                print(f"{arm:6} 트리거 합 {sum(r[0] for r in rows):.1f}ms", ' · '.join(f"{k[0].replace('read_snapshot_','')}.{k[1].replace('read_snapshot_','')} {v:.2f}ms/{n:g}회" for v, k, n in rows[:10]))
            print({k: {a: round(b, 2) for a, b in v.items()} for k, v in x['parts'].items()})
        elif x['mode'] == 'load':
            for name in dict.fromkeys(g['name'] for g in x['groups']):
                for arm in x['arms']:
                    g = [r for r in x['groups'] if r['name'] == name and r['arm'] == arm]
                    print(f"{name:14} {arm:7} n={len(g)} CPU초 {med([r['cpuSec'] for r in g]):.2f} [{min(r['cpuSec'] for r in g):.2f}–{max(r['cpuSec'] for r in g):.2f}] 완료 {sum(r['done'] for r in g)}/{sum(r['tried'] for r in g)} 503 {[r['s503'] for r in g]} 가장 긴 응답 {max(r['maxRequestMs'] for r in g)} (중앙 {med([r['maxRequestMs'] for r in g]):.0f}) 홈 p95 중앙 {med([r['p95HomeMs'] for r in g]):.0f} 끝까지 {med([r['wallMs'] for r in g]):.0f}")
        elif x['mode'] == 'rate':
            print(x.get('home'), json.dumps(x.get('capacity')), json.dumps(x.get('result')))
            for s in x['steps']: print(f"   {s['arm']:5} {s['stage']} ×{s['factor']} {s['perSecond']}/초 {'통과' if s['pass'] else '못 미침'} 홈 {s['opened']}/{s['total']} p95 {s['p95']} 가장 긴 {s['max']} CPU {s['cpuSec']}초/{s['wallMs'] / 1000:.0f}초")
