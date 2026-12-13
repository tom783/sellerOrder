import { chromium } from '/Users/hellground/.claude/skills/gstack/node_modules/playwright/index.mjs';
const T = [
 ['R1','https://hue.run/','light',['Keep the instrumentation you have','Traces from any OpenTelemetry tool']],
 ['R2','https://inspect.com/','light',['INTRODUCING INSPECT','Apply for early access']],
 ['R3','https://www.shiori.sh/','dark',['Favorites','Ask anything about this link']],
 ['R4','https://midday.ai/','dark',['Burnrate','Find anything']],
 ['R5','https://midday.ai/','dark',['Transactions','Description','Category']],
 ['R6','https://midday.ai/invoicing/','dark',['Search or filter','Invoice date']],
 ['R7','https://midday.ai/invoicing/','dark',['Payment score','Due date']],
 ['R8','https://midday.ai/invoicing/','dark',['Create an invoice to Acme','Payment Details']],
];
const only = process.argv[2];
const browser = await chromium.launch();
for (const [id,url,scheme,needles] of T) {
  if (only && id!==only) continue;
  const ctx = await browser.newContext({viewport:{width:1440,height:900}, colorScheme:scheme, deviceScaleFactor:1});
  const page = await ctx.newPage();
  await page.goto(url,{waitUntil:'networkidle',timeout:60000}).catch(()=>{});
  for (let y=0;y<12000;y+=600){ await page.mouse.wheel(0,600); await page.waitForTimeout(150);} 
  await page.waitForTimeout(800);
  const res = await page.evaluate((needles)=>{
    const all=[...document.querySelectorAll('body *')];
    const has=(e,t)=>e.textContent && e.textContent.includes(t);
    let cands=all.filter(e=>needles.every(n=>has(e,n))&&e.getBoundingClientRect().width>200);
    cands.sort((a,b)=>a.textContent.length-b.textContent.length);
    const root=cands[0]; if(!root) return {err:'no root'};
    root.scrollIntoView({block:'start'});
    const R=root.getBoundingClientRect();
    const H={}; const inc=(k,v,w=1)=>{if(v==null||v==='')return;H[k]=H[k]||{};H[k][v]=(H[k][v]||0)+w;};
    const els=[root,...root.querySelectorAll('*')].filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&r.height>0;});
    for(const e of els){const s=getComputedStyle(e);
      const tx=[...e.childNodes].filter(n=>n.nodeType===3).map(n=>n.textContent.trim()).join('');
      if(tx.length){const L=tx.length;inc('fontSize',s.fontSize,L);inc('family',s.fontFamily.split(',')[0],L);inc('weight',s.fontWeight,L);inc('color',s.color,L);inc('lh',s.fontSize+'/'+s.lineHeight,L);inc('ls',s.fontSize+'/'+s.letterSpacing,L); if(s.fontVariantNumeric!=='normal')inc('numeric',s.fontVariantNumeric,L);}
      if(s.backgroundColor!=='rgba(0, 0, 0, 0)'){const r=e.getBoundingClientRect();inc('bg',s.backgroundColor,Math.max(1,Math.round(r.width*r.height/1000)));}
      ['Top','Right','Bottom','Left'].forEach(d=>{if(s['border'+d+'Width']!=='0px'&&s['border'+d+'Style']!=='none')inc('border',s['border'+d+'Width']+' '+s['border'+d+'Color']);});
      if(s.borderTopLeftRadius!=='0px')inc('radius',s.borderTopLeftRadius);
      ['paddingTop','paddingLeft'].forEach(p=>{if(s[p]!=='0px')inc('padding',p[7]+s[p]);});
      if(s.gap&&s.gap!=='normal')inc('gap',s.gap);
      if(s.boxShadow!=='none')inc('shadow',s.boxShadow.slice(0,100));
      if(s.transitionDuration!=='0s')inc('transition',s.transitionDuration+' '+s.transitionProperty.slice(0,30));
      const h=Math.round(e.getBoundingClientRect().height); if((e.tagName==='TR'||e.getAttribute('role')==='row'))inc('rowH',h);
    }
    const top=(o,n=12)=>Object.entries(o||{}).sort((a,b)=>b[1]-a[1]).slice(0,n).map(([k,v])=>k+' ×'+v);
    const out={tag:root.tagName,box:[Math.round(R.x),Math.round(R.y),Math.round(R.width),Math.round(R.height)],rootBg:getComputedStyle(root).backgroundColor,pageBg:getComputedStyle(document.body).backgroundColor};
    for(const k in H) out[k]=top(H[k]);
    return out;
  }, needles);
  console.log('=== '+id+' '+url+' '+scheme); console.log(JSON.stringify(res,null,0).replace(/","/g,'" | "'));
  try{ const b=res.box; await page.screenshot({path:`reg-${id}.png`, clip:{x:Math.max(0,b[0]),y:Math.max(0,b[1]),width:Math.min(1440,b[2]),height:Math.min(1400,Math.max(50,b[3]))}}); }catch(e){console.log('shot fail',e.message)}
  await ctx.close();
}
await browser.close();
