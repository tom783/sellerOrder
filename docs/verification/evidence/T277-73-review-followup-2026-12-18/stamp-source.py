from pathlib import Path
import json,hashlib,subprocess,datetime,sys
root=Path.cwd();out=Path(sys.argv[1]);out.mkdir(parents=True,exist_ok=True)
def git(*a):return subprocess.check_output(['git',*a],text=True).strip()
assert not git('diff','--name-only')
paths=[p for p in git('ls-files').splitlines() if p.startswith(('apps/','packages/','scripts/','tests/','tools/','.github/')) or p in ['package.json','pnpm-lock.yaml','pnpm-workspace.yaml','tsconfig.base.json','playwright.config.ts','eslint.config.js','design/base.tokens.json']]
files=[{'path':p,'sha256':hashlib.sha256((root/p).read_bytes()).hexdigest()} for p in sorted(paths)]
for p in ['docs/contracts/API.md','docs/contracts/openapi.yaml','apps/web/app/_shell/api.generated.ts']:assert subprocess.check_output(['git','show',f'288d6a72c26f12711eb656fae9173e4d6443e566:{p}'])==(root/p).read_bytes(),p
marker={'head':git('rev-parse','HEAD'),'sourceTree':git('rev-parse','HEAD^{tree}'),'buildId':(root/'apps/web/.next/BUILD_ID').read_text().strip(),'builtAt':datetime.datetime.fromtimestamp((root/'apps/web/.next/BUILD_ID').stat().st_mtime,datetime.timezone.utc).isoformat(),'runtimeFingerprint':hashlib.sha256(json.dumps(files,ensure_ascii=False,separators=(',',':')).encode()).hexdigest(),'files':files,'approvedMain':'288d6a72c26f12711eb656fae9173e4d6443e566','integratedMain':'6affec781660cf0ec353f093133e04cc21391f6c','approvedDesign':['7295f5494361d1d08139400470ec576d33aba8e9','d19e5e5419dc6f16188fb53f91a5c37c736fd89b'],'contractInputs':[{'path':p,'sha256':hashlib.sha256((root/p).read_bytes()).hexdigest()} for p in ['docs/contracts/API.md','docs/contracts/openapi.yaml','apps/web/app/_shell/api.generated.ts']],'databaseConfigured':False,'standaloneSha256':hashlib.sha256((root/'apps/web/.next/standalone/apps/web/server.js').read_bytes()).hexdigest()}
(root/'apps/web/.next/LOCAL_PREPARED_SOURCE.json').write_text(json.dumps(marker,ensure_ascii=False,indent=2)+'\n');(out/'build-source.json').write_text(json.dumps(marker,ensure_ascii=False,indent=2)+'\n')
print(json.dumps({k:v for k,v in marker.items() if k not in ['files','contractInputs']},ensure_ascii=False))
