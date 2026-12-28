(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.HideoutCore=api;})(typeof window==='object'?window:globalThis,()=>{
  const quantity=v=>Math.min(2000000000,Math.max(0,Math.floor(Number(v)||0)));
  function clean(raw,catalog){
    raw=raw&&typeof raw==='object'?raw:{};
    const stationMap=new Map(Object.values(catalog.modes).flat().map(s=>[s.id,s]));
    const itemIds=new Set(catalog.items.map(i=>i.id)),levels={},planned={},stock={};
    for(const[id,s]of stationMap){levels[id]=Math.min(Math.max(...s.levels.map(l=>l.level),0),quantity(raw.levels?.[id]));if(typeof raw.planned?.[id]==='boolean')planned[id]=raw.planned[id];}
    for(const[id,v]of Object.entries(raw.stock||{}))if(itemIds.has(id)){const total=quantity(v?.total);stock[id]={total,fir:Math.min(total,quantity(v?.fir))};}
    return {version:1,levels,planned,stock,scans:(Array.isArray(raw.scans)?raw.scans:[]).filter(x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x)).slice(-30)};
  }
  function plan(catalog,state,mode='regular'){
    const upgrades=(catalog.modes[mode]||[]).map(s=>{const current=state.levels[s.id]||0,next=s.levels.find(l=>l.level>current);return {...s,current,next,planned:!!next&&state.planned[s.id]!==false,requirements:[]};});
    const needs=[];
    for(const s of upgrades)if(s.planned)for(const r of s.next.items){const row={...r,station:s.id,stationName:s.name,level:s.next.level,have:0,missing:r.count};s.requirements.push(row);needs.push(row);}
    // Reserve FIR stock first; the same physical item cannot satisfy two upgrades.
    const remaining=new Map(catalog.items.map(i=>[i.id,{fir:quantity(state.stock[i.id]?.fir),normal:Math.max(0,quantity(state.stock[i.id]?.total)-quantity(state.stock[i.id]?.fir))}]));
    for(const r of needs.filter(r=>r.fir)){const p=remaining.get(r.item);r.have=Math.min(r.count,p.fir);p.fir-=r.have;r.missing=r.count-r.have;}
    for(const r of needs.filter(r=>!r.fir)){const p=remaining.get(r.item),normal=Math.min(r.count,p.normal);p.normal-=normal;const fir=Math.min(r.count-normal,p.fir);p.fir-=fir;r.have=normal+fir;r.missing=r.count-r.have;}
    const items=catalog.items.map(item=>{const uses=needs.filter(r=>r.item===item.id);return {...item,total:quantity(state.stock[item.id]?.total),fir:quantity(state.stock[item.id]?.fir),needed:uses.reduce((n,r)=>n+r.count,0),firNeeded:uses.filter(r=>r.fir).reduce((n,r)=>n+r.count,0),missing:uses.reduce((n,r)=>n+r.missing,0),firMissing:uses.filter(r=>r.fir).reduce((n,r)=>n+r.missing,0),uses};});
    return {upgrades,items};
  }
  const normalize=t=>String(t||'').toLowerCase().replace(/[^a-z0-9]/g,'');
  function distance(a,b){const r=Array.from({length:b.length+1},(_,i)=>i);for(let i=1;i<=a.length;i++){let prev=r[0];r[0]=i;for(let j=1;j<=b.length;j++){const old=r[j];r[j]=Math.min(r[j]+1,r[j-1]+1,prev+(a[i-1]!==b[j-1]));prev=old;}}return r[b.length];}
  function match(text,items){const q=normalize(text);if(q.length<3)return [];return items.filter(i=>!i.currency).map(i=>{const names=[normalize(i.shortName),normalize(i.name)];const exact=names.includes(q);let score=exact?1:Math.max(...names.map(n=>q.length>=5&&Math.abs(n.length-q.length)<=1?1-distance(q,n)/Math.max(q.length,n.length):0));return {id:i.id,score,exact};}).filter(x=>x.score>=.8).sort((a,b)=>b.score-a.score).slice(0,3);}
  function recognizeWords(words,items){
    const candidates=[];
    for(let i=0;i<words.length;i++)for(let n=1;n<=5&&i+n<=words.length;n++){
      const span=words.slice(i,i+n);if(span.some((w,j)=>j&&Math.abs(w.bbox.y0-span[0].bbox.y0)>Math.max(12,w.bbox.y1-w.bbox.y0)))break;
      if(span.some((w,j)=>j&&w.bbox.x0-span[j-1].bbox.x1>Math.max(35,(w.bbox.y1-w.bbox.y0)*2)))break;
      const text=span.map(w=>w.text).join(' '),matches=match(text,items);if(!matches.length)continue;
      const m=matches[0],ambiguous=matches[1]&&m.score-matches[1].score<.09;
      candidates.push({...m,text,ambiguous,confidence:Math.min(...span.map(w=>w.confidence||0)),start:i,end:i+n,box:{x0:span[0].bbox.x0,y0:Math.min(...span.map(w=>w.bbox.y0)),x1:span.at(-1).bbox.x1,y1:Math.max(...span.map(w=>w.bbox.y1))}});
    }
    candidates.sort((a,b)=>b.score-a.score||(b.end-b.start)-(a.end-a.start));const used=new Set(),chosen=[];
    for(const c of candidates){if(Array.from({length:c.end-c.start},(_,i)=>c.start+i).some(i=>used.has(i)))continue;for(let i=c.start;i<c.end;i++)used.add(i);chosen.push(c);}
    const grouped=new Map();for(const c of chosen){const row=grouped.get(c.id)||{id:c.id,count:0,fir:0,selected:true,text:[],exact:true,confidence:100};row.count++;row.text.push(c.text);row.exact&&=c.exact&&!c.ambiguous;row.confidence=Math.min(row.confidence,c.confidence);row.selected&&=c.exact&&!c.ambiguous&&c.confidence>=50;grouped.set(c.id,row);}
    return [...grouped.values()];
  }
  function applyScan(state,rows,method='add',fingerprint=''){
    if(method==='add'&&fingerprint&&state.scans.includes(fingerprint))throw Error('This screenshot was already added. Choose “Set counts” or use another screenshot.');
    const valid=rows.filter(r=>r.selected&&r.id&&quantity(r.count)>0);if(new Set(valid.map(r=>r.id)).size!==valid.length)throw Error('Combine duplicate item rows before applying.');
    for(const r of valid){const count=quantity(r.count),fir=quantity(r.fir);if(fir>count)throw Error('Found-in-raid count cannot exceed the total count.');}
    for(const r of valid){const old=state.stock[r.id]||{total:0,fir:0},total=quantity(r.count),fir=quantity(r.fir);state.stock[r.id]=method==='set'?{total,fir}:{total:quantity(old.total+total),fir:quantity(old.fir+fir)};}
    if(valid.length&&fingerprint)state.scans=[...state.scans.filter(x=>x!==fingerprint),fingerprint].slice(-30);
    return valid.length;
  }
  return {quantity,clean,plan,normalize,match,recognizeWords,applyScan};
});
