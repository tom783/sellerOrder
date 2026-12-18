from pathlib import Path
import subprocess,json,shutil,hashlib,datetime
page='ad1bc1b1-d124-4aeb-adbd-794986502d18'
source=json.loads(Path('.e2e-output/t27787-source.json').read_text());out=Path('docs/verification/evidence/T277-87/render');out.mkdir(exist_ok=True)
records=[]
def cli(*args):
 result=subprocess.run(['orca',*args,'--json'],capture_output=True,text=True,check=True);data=json.loads(result.stdout)
 if not data.get('ok'): raise RuntimeError(result.stdout)
 return data.get('result',{})
def capture(name):
 path=Path(cli('screenshot','--page',page)['path']);target=out/(name+'.png');shutil.copy2(path,target)
 records.append({'path':str(target),'sha256':hashlib.sha256(target.read_bytes()).hexdigest(),'observedAt':datetime.datetime.now(datetime.timezone.utc).isoformat()})
def evaluate(expression): return cli('eval','--page',page,'--expression',expression)
for width,height in [(1440,900),(390,844),(1024,768),(320,568)]:
 cli('viewport','--page',page,'--width',str(width),'--height',str(height),'--scale','1')
 cli('mouse','move','--page',page,'--x','300','--y','400')
 for state,query in [('default',''),('urgent','?homeFilter=urgent'),('product','?product=p000')]:
  cli('goto','--page',page,'--url',source['fixtureUrl']+'/'+('?from=2026-12-02T15%3A00%3A00Z&to=2026-12-09T15%3A00%3A00Z'+('&'+query[1:] if query else '')))
  subprocess.run(['orca','snapshot','--page',page,'--selector','.metric-grid','--interactive'],check=True,capture_output=True)
  cli('wait','--page',page,'--selector','.metric-value')
  subprocess.run(['orca','snapshot','--page',page,'--selector','.metric-grid','--interactive'],check=True,capture_output=True)
  evaluate('document.fonts.ready.then(()=>({ready:true}))')
  evaluate('document.scrollingElement.scrollTo(0,0);document.querySelector(".work-area").scrollTo(0,0)')
  capture(f'{state}-{width}x{height}-top')
  if width<1440:
   evaluate('document.scrollingElement.scrollTo(document.scrollingElement.scrollWidth,0)')
   capture(f'{state}-{width}x{height}-right')
  if width in [1440,390]:
   evaluate('document.querySelector(".work-area").scrollTo(0,document.querySelector(".work-area").scrollHeight)')
   capture(f'{state}-{width}x{height}-bottom')
cli('viewport','--page',page,'--width','1440','--height','900','--scale','1')
for state,query in [('today','?homeFilter=today_dispatch'),('remaining','?homeFilter=remaining_todos')]:
 cli('goto','--page',page,'--url',source['fixtureUrl']+'/'+('?from=2026-12-02T15%3A00%3A00Z&to=2026-12-09T15%3A00%3A00Z'+('&'+query[1:] if query else '')))
 cli('wait','--page',page,'--selector','.metric-selected')
 subprocess.run(['orca','snapshot','--page',page,'--selector','.metric-grid','--interactive'],check=True,capture_output=True)
 evaluate('document.scrollingElement.scrollTo(0,0);document.querySelector(".work-area").scrollTo(0,0)')
 capture(f'{state}-1440x900-top')
source.update({'sourceHead':subprocess.check_output(['git','rev-parse','HEAD'],text=True).strip(),'base':subprocess.check_output(['git','rev-parse','origin/main'],text=True).strip(),'observedAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'captures':records,'viewportMode':'Orca desktop browser의 고정 CSS viewport. 390/320은 실제 기기 에뮬레이션 아님. --mobile 옵션은 visualViewport를 최소 문서 폭으로 확장하여 오른쪽 스크롤이 불가능해 제외하고 innerWidth가 지정 폭임을 확인함.','status':'#96 병합 main ef31899를 일반 통합한 준비판. T277-89·90·88 실제 읽기 공급자 인수 전이며 합성 fixture 시각 증거다.'})
Path('docs/verification/evidence/T277-87/capture-source.json').write_text(json.dumps(source,ensure_ascii=False,indent=2)+'\n')
print(f'captured {len(records)} images')
