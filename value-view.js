(function(){
  'use strict';
  const $=s=>document.querySelector(s),esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const safe=u=>{try{const url=new URL(u);return url.protocol==='https:'?esc(url.href):'#';}catch{return '#';}};
  const rub=n=>'₽'+Math.round(n).toLocaleString();
  const modeNames={regular:'PvP / regular',pve:'PvE','pvp-season':'Seasonal PvP'};
  let mounted=false,opened=false,entry=null,kind='',mode='regular',busy=false,loading=false,epoch=0,controller,timer,lastAttempt=0,error='',limit=50,storageWarning='';
  function cache(mode,value){return new Promise((resolve,reject)=>{const req=indexedDB.open('raid-ledger-market-prices',1);req.onupgradeneeded=()=>req.result.createObjectStore('markets');req.onerror=()=>reject(req.error);req.onblocked=()=>reject(Error('Price cache is busy'));req.onsuccess=()=>{const db=req.result,tx=db.transaction('markets',value?'readwrite':'readonly'),store=tx.objectStore('markets'),op=value?store.put(value,mode):store.get(mode);let result;op.onsuccess=()=>{result=op.result;};tx.oncomplete=()=>{db.close();resolve(result);};tx.onerror=()=>{db.close();reject(tx.error);};};});}
  function publishPrices(){if(entry)window.dispatchEvent(new CustomEvent('raid-ledger-prices',{detail:entry}));}
  function filters(){return {basis:$('#valueBasis').value,stack:$('#valueStack').value,query:$('#valueSearch').value,category:$('#valueCategory').value,maxSlots:Number($('#valueSlots').value)};}
  function render(){
    const rows=entry?LootValue.rank(entry.rows,filters()):[],shown=rows.slice(0,limit);
    $('#valueRefresh').disabled=busy||loading;$('#valueRefresh').textContent=busy?'Checking prices…':'↻ Refresh prices';
    $('#valueMode').disabled=false;
    $('#valueStatus').textContent=busy?'Checking tarkov.dev…':loading?'Loading saved prices…':error?(entry?'Using saved prices':'Prices unavailable'):kind==='snapshot'?'Bundled price snapshot':kind==='cache'?'Saved price data':'Prices checked';
    $('#valueChecked').textContent=entry?`${modeNames[mode]} · ${kind==='snapshot'?'Snapshot fetched':'Last checked'} ${new Date(entry.fetchedAt).toLocaleString()}`:`${modeNames[mode]} · No prices loaded yet`;
    const next=entry||lastAttempt?new Date(LootValue.dueAt(kind==='snapshot'?0:entry?.fetchedAt,lastAttempt)).toLocaleTimeString():null;
    $('#valueNext').textContent=busy?'Auto-refresh every 20 minutes':`Auto-refresh every 20 minutes while Ledger is open${next?' · Next check '+next:''}`;
    $('#valueError').textContent=[error,storageWarning].filter(Boolean).join(' ');$('#valueError').hidden=!$('#valueError').textContent;
    $('#valueCount').textContent=`${rows.length.toLocaleString()} RAID LOOT ITEMS · HIGHEST VALUE PER SLOT FIRST`;
    $('#valueBest').textContent=rows.length?rub(rows[0].perSlot):'—';$('#valuePriced').textContent=(entry?.rows.length??0).toLocaleString();$('#valueMarketLabel').textContent=modeNames[mode];
    $('#valueTableBody').innerHTML=shown.map((i,index)=>`<tr><td class="value-rank">${index+1}</td><td><div class="value-item">${i.icon?`<img src="${safe(i.icon)}" alt="" loading="lazy" onerror="this.hidden=true">`:''}<span><a href="${safe(i.wiki)}" target="_blank" rel="noopener">${esc(i.name)} ↗</a><small>${esc(LootValue.sourceLabel(i.raidSources))} · ${i.types.includes('noFlea')?'Flea restricted · ':''}${i.units>1?'Full stack · '+i.units+' units':'One item'}${i.useFlea&&i.fleaUpdated?' · Flea scan '+esc(new Date(i.fleaUpdated).toLocaleDateString()):''}</small></span></div></td><td class="value-number">${i.width} × ${i.height}<small>${i.slots} slot${i.slots===1?'':'s'}</small></td><td class="value-number">${rub(i.unit)}<small>per item</small></td><td class="value-number value-score">${rub(i.perSlot)}<small>per slot${i.units>1?' · full stack':''}</small></td><td class="value-source">${esc(i.source)}${i.useFlea?'<small>Before fees</small>':'<small>RUB equivalent</small>'}</td></tr>`).join('');
    $('#valueEmpty').hidden=rows.length>0;$('#valueEmpty').textContent=(busy||loading)&&!entry?'Loading item prices…':entry?'No priced items match these filters. Try a different search, slot limit, or price basis.':'Prices could not be loaded. Try Refresh prices when your connection is available.';
    $('#valueMore').hidden=rows.length<=limit;$('#valueMore').textContent=`Show ${Math.min(50,rows.length-limit)} more items`;
    $('#valueStackNote').textContent=$('#valueStack').value==='full'?'Ranking uses a full stack where supported. A partial stack is worth less.':'Ranking uses one item or one round of ammunition. Select Full stack to compare stackable loot.';
  }
  async function fetchJSON(url,signal){const r=await fetch(url,{cache:'no-cache',signal});if(!r.ok)throw Error('Price source returned '+r.status);return r.json();}
  function schedule(){clearTimeout(timer);if(!opened||busy)return;const at=LootValue.dueAt(kind==='snapshot'?0:entry?.fetchedAt,lastAttempt);timer=setTimeout(()=>refresh(false),Math.max(1000,at-Date.now()));}
  async function refresh(force){
    if(busy)return;
    if(!force&&Date.now()<LootValue.dueAt(kind==='snapshot'?0:entry?.fetchedAt,lastAttempt)){schedule();return;}
    const token=epoch,selected=mode;busy=true;lastAttempt=Date.now();error='';const requestController=new AbortController();controller=requestController;const abortTimer=setTimeout(()=>requestController.abort(),30000);render();
    try{
      const base='https://json.tarkov.dev/'+selected+'/';
      const [items,names,traders,maps]=await Promise.all(['items','items_en','traders_en','maps'].map(p=>fetchJSON(base+p,requestController.signal)));
      const fresh=LootValue.normalize(items,names,traders,selected,Date.now(),maps);if(token!==epoch)return;
      entry=fresh;kind='live';publishPrices();try{await cache(selected,fresh);storageWarning='';}catch{storageWarning='Prices are available, but this browser could not save an offline copy.';}
    }catch(e){if(token!==epoch)return;error=entry?'The latest price check failed. Showing the previous prices; Ledger will retry in 20 minutes.':'The price source could not be reached. Ledger will retry in 20 minutes, or you can refresh manually.';}
    finally{clearTimeout(abortTimer);requestController.abort();if(token===epoch){busy=false;render();schedule();}}
  }
  async function load(){
    const token=++epoch;controller?.abort();clearTimeout(timer);entry=null;kind='';busy=false;loading=true;lastAttempt=0;error='';limit=50;render();
    try{const saved=await cache(mode);if(token!==epoch)return;if(LootValue.validCache(saved,mode)){entry=saved;kind='cache';}}catch{}
    if(!entry&&mode==='regular')try{const snapshot=await fetchJSON('value-snapshot.json',AbortSignal.timeout(10000));if(token!==epoch)return;if(LootValue.validCache(snapshot,mode)){entry=snapshot;kind='snapshot';}}catch{}
    if(token!==epoch)return;loading=false;publishPrices();render();await refresh(false);
  }
  function remember(){try{localStorage.setItem('raid-ledger-value-prefs-v1',JSON.stringify({mode,basis:$('#valueBasis').value,stack:$('#valueStack').value}));}catch{}}
  function mount(){
    if(mounted)return;mounted=true;
    try{const p=JSON.parse(localStorage.getItem('raid-ledger-value-prefs-v1')||'null');if(p){if(LootValue.MODES.includes(p.mode))mode=p.mode;if(['best','trader','flea'].includes(p.basis))$('#valueBasis').value=p.basis;if(['single','full'].includes(p.stack))$('#valueStack').value=p.stack;}}catch{}
    $('#valueMode').value=mode;$('#valueRefresh').onclick=()=>refresh(true);$('#valueMore').onclick=()=>{limit+=50;render();};
    for(const id of ['valueSearch','valueBasis','valueStack','valueCategory','valueSlots'])$('#'+id).addEventListener(id==='valueSearch'?'input':'change',()=>{limit=50;remember();render();});
    $('#valueMode').onchange=()=>{mode=$('#valueMode').value;remember();load();};
    document.addEventListener('visibilitychange',()=>{if(opened&&!document.hidden)refresh(false);});render();
  }
  window.LootValues={mount,open(){if(!mounted)return;if(!opened){opened=true;load();}else{render();refresh(false);}}};
})();
