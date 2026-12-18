from pathlib import Path
import datetime,json,subprocess
prefix=Path('.e2e-output/t27787-capture.py').read_text().split('for width,height in')[0]
exec(prefix)
metadata=json.loads(Path('docs/verification/evidence/T277-87/capture-source.json').read_text());records=metadata['captures'];geometry=[]
for width,height in [(390,844),(320,568)]:
 cli('viewport','--page',page,'--width',str(width),'--height',str(height),'--scale','1')
 for state,query in [('default',''),('urgent','?homeFilter=urgent'),('product','?product=p000')]:
  cli('goto','--page',page,'--url',source['fixtureUrl']+'/?from=2026-12-02T15%3A00%3A00Z&to=2026-12-09T15%3A00%3A00Z'+('&'+query[1:] if query else ''))
  cli('wait','--page',page,'--selector','.metric-value')
  subprocess.run(['orca','snapshot','--page',page,'--selector','.metric-grid','--interactive'],capture_output=True,check=True)
  evaluate('document.fonts.ready.then(()=>({ready:true}))')
  evaluate('document.scrollingElement.scrollTo(0,0);document.querySelector(".work-area").scrollTo(0,0);document.scrollingElement.scrollTo(document.querySelector(".work-area").getBoundingClientRect().left,0)')
  capture(f'{state}-{width}x{height}-detail-left')
  geometry.append({'state':state,'width':width,'height':height,'measurement':evaluate('({innerWidth,visual:visualViewport.width,scrollX,rootWidth:document.scrollingElement.clientWidth,rootScroll:document.scrollingElement.scrollWidth})')})
metadata['captures']=records;metadata['detailGeometry']=geometry;metadata['observedAt']=datetime.datetime.now(datetime.timezone.utc).isoformat()
Path('docs/verification/evidence/T277-87/capture-source.json').write_text(json.dumps(metadata,ensure_ascii=False,indent=2)+'\n')
print('captured',len(records),'images')
