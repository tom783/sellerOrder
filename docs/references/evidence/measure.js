(() => {
  const H = {};
  const inc = (k, v, w=1) => { if(v==null||v==='') return; H[k]=H[k]||{}; H[k][v]=(H[k][v]||0)+w; };
  const els = [...document.querySelectorAll('body *')].filter(e=>{const r=e.getBoundingClientRect(); return r.width>0&&r.height>0;});
  for (const e of els) {
    const s = getComputedStyle(e);
    const hasText = [...e.childNodes].some(n=>n.nodeType===3 && n.textContent.trim().length>0);
    if (hasText) {
      const len = [...e.childNodes].filter(n=>n.nodeType===3).map(n=>n.textContent.trim()).join('').length;
      inc('fontSize', s.fontSize, len);
      inc('fontFamily', s.fontFamily.split(',')[0].trim(), len);
      inc('fontWeight', s.fontWeight, len);
      inc('textColor', s.color, len);
      inc('lineHeight', s.fontSize+'/'+s.lineHeight, len);
      inc('letterSpacing', s.fontSize+'/'+s.letterSpacing, len);
    }
    if (s.backgroundColor !== 'rgba(0, 0, 0, 0)') { const r=e.getBoundingClientRect(); inc('bg', s.backgroundColor, Math.round(r.width*r.height/1000)); }
    if (s.borderTopWidth !== '0px' && s.borderTopStyle!=='none') inc('border', s.borderTopWidth+' '+s.borderTopColor);
    if (s.borderTopLeftRadius !== '0px') inc('radius', s.borderTopLeftRadius);
    for (const p of ['paddingTop','paddingLeft']) if (s[p] !== '0px') inc('padding', s[p]);
    if (s.gap && s.gap!=='normal') inc('gap', s.gap);
    for (const p of ['marginTop','marginBottom']) if (s[p] !== '0px') inc('margin', s[p]);
    if (s.boxShadow !== 'none') inc('shadow', s.boxShadow.slice(0,90));
    if (s.transitionDuration && s.transitionDuration!=='0s') inc('transition', s.transitionDuration+' '+s.transitionTimingFunction.slice(0,40));
  }
  const top = (o,n=12)=>Object.entries(o||{}).sort((a,b)=>b[1]-a[1]).slice(0,n).map(([k,v])=>k+' ×'+v);
  const out = {url:location.href, title:document.title, bodyBg:getComputedStyle(document.body).backgroundColor, htmlBg:getComputedStyle(document.documentElement).backgroundColor, vw:innerWidth, docH:document.documentElement.scrollHeight};
  for (const k of Object.keys(H)) out[k]=top(H[k], k==='bg'||k==='textColor'?14:12);
  // widest content container
  const conts = els.filter(e=>{const r=e.getBoundingClientRect(); return r.width<innerWidth-10 && r.width>600 && r.left>0;}).map(e=>{const r=e.getBoundingClientRect();return Math.round(r.width)+'@'+Math.round(r.left)});
  const c={}; conts.forEach(x=>c[x]=(c[x]||0)+1); out.containers=top(c,8);
  const fonts=[...document.fonts].filter(f=>f.status==='loaded').map(f=>f.family+' '+f.weight); out.loadedFonts=[...new Set(fonts)].slice(0,15);
  return JSON.stringify(out,null,1);
})()
