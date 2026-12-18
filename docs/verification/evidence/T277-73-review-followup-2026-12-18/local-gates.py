from pathlib import Path
import subprocess,os,json,concurrent.futures,sys
p=Path(sys.argv[1]).resolve();p.mkdir(parents=True,exist_ok=True);rs=[]
env={**os.environ,'BASE_SHA':'6affec781660cf0ec353f093133e04cc21391f6c','GITHUB_OUTPUT':str(p/'scope-output.txt'),'GITHUB_STEP_SUMMARY':str(p/'step-summary.md')}
def run(pair):
 name,args=pair
 with (p/(name+'.log')).open('w') as f:r=subprocess.run(args,stdout=f,stderr=subprocess.STDOUT,env=env)
 v={'name':name,'command':args,'exitCode':r.returncode};print(json.dumps(v),flush=True);return v
seq={'setup':['pnpm','install','--frozen-lockfile'],'tokens-generate':['pnpm','tokens:generate'],'tokens-check':['pnpm','tokens:check'],'types-generate':['pnpm','api:web-types'],'types-check':['pnpm','api:web-types:check'],'generated-diff':['git','diff','--exit-code','--','apps/web/app/tokens.css','apps/web/app/_shell/api.generated.ts'],'scope-unit':['python3','-m','unittest','-v','scripts/ci/test_scope.py'],'scope':['python3','scripts/ci/scope.py'],'planning':['python3','scripts/ci/check-planning.py']}
for item in seq.items():
 rs.append(run(item))
 if rs[-1]['exitCode']:raise SystemExit(1)
par={'build':['pnpm','build'],'unit-all':['pnpm','unit','--reporter','verbose'],'contract':['pnpm','ci:contract'],'static-security':['bash','-c','pnpm audit --audit-level high && bash scripts/ci/static.sh'],'lint':['pnpm','lint'],'web-contracts':['pnpm','--filter','@sellerorder/web','exec','vitest','run','app/_shell/contracts.test.ts','--reporter','verbose']}
with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:rs+=list(pool.map(run,par.items()))
for item in {'typecheck':['pnpm','typecheck'],'production-smoke':['pnpm','ci:web-build-smoke']}.items():rs.append(run(item))
(p/'gates.json').write_text(json.dumps(rs,ensure_ascii=False,indent=2)+'\n');raise SystemExit(int(any(x['exitCode'] for x in rs)))
