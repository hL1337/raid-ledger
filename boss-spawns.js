(function(root){
  'use strict';
  function select(catalog,{mode='regular',map,boss='all',onFloor=()=>true}={}){
    const records=(catalog?.modes?.[mode]?.maps?.[map]?.bosses||[]).filter(b=>boss==='all'||b.bossId===boss),pins=[],missing=[];
    for(const b of records){
      if(!b.areas.length)missing.push({...b,areaName:'No fixed position supplied'});
      for(const area of b.areas){
        const positions=area.positions.filter(onFloor);
        if(!area.positions.length&&!area.anchor){missing.push({...b,areaName:area.name});continue;}
        if(area.positions.length&&!positions.length)continue;
        const point=area.anchor?{x:area.anchor.x,z:area.anchor.z,y:null}:positions.reduce((p,s)=>({x:p.x+s.x/positions.length,y:p.y+s.y/positions.length,z:p.z+s.z/positions.length}),{x:0,y:0,z:0});
        pins.push({boss:b,area,point,approximate:true,placement:area.anchor?'Named map landmark':'Recorded spawn area'});
      }
    }
    return {records,pins,missing};
  }
  function group(pins){const groups=new Map();for(const pin of pins){const k=Math.round(pin.point.x/4)+':'+Math.round(pin.point.z/4);if(!groups.has(k))groups.set(k,[]);groups.get(k).push(pin);}return [...groups.values()];}
  if(typeof module==='object'&&module.exports){module.exports={select,group};return;}
  const $=s=>document.querySelector(s),esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const safe=u=>{try{const x=new URL(u);return x.protocol==='https:'?esc(x.href):'#';}catch{return '#';}},percent=n=>Number.isFinite(n)?(n*100).toLocaleString(undefined,{maximumFractionDigits:1})+'%':'not listed';
  let catalog,options,failed=false,lastMapKey='';
  function popup(pins){return `<div class="boss-popup"><b>Possible boss spawn area</b><p>Approximate area markers. Bosses can move. Snapshot chances are configuration entries, not live sightings; raid or story conditions may apply.</p>${pins.map(p=>`<section><strong>${esc(p.boss.name)}</strong><span>${esc(p.area.name)}</span><small>Configured chance: ${percent(p.boss.chance)}${p.area.share!==null?' · Area share: '+percent(p.area.share)+' when this entry spawns':''}</small>${p.boss.escorts.length?`<small>Escorts: ${p.boss.escorts.map(esc).join(', ')}</small>`:''}<small>${esc(p.placement)}${p.area.anchor?' · '+esc(p.area.anchor.label):''}${Number.isFinite(p.point.y)?' · Height '+p.point.y.toFixed(1)+' m':' · Floor not specified'}</small><a href="${safe(p.boss.wiki)}" target="_blank" rel="noopener">Boss guide ↗</a></section>`).join('')}<p>Data: ${new Date(catalog.updated).toLocaleDateString()}</p></div>`;}
  function draw(context){
    const enabled=$('#bossLayer').checked;$('#bossTools').hidden=!enabled;
    if(!catalog){$('#bossTotal').textContent=failed?'unavailable':'…';$('#bossSummary').textContent=failed?'Boss data could not load. Reload to retry.':'Loading boss spawns…';return;}
    const choice=$('#bossMode').value,mode=choice==='auto'?context.mode:choice,mapId=context.variantId||context.location.id,records=catalog.modes[mode]?.maps[mapId]?.bosses||[],key=mode+':'+mapId,selected=$('#bossFilter').value;
    if(lastMapKey!==key){const bosses=[...new Map(records.map(b=>[b.bossId,b.name])).entries()];$('#bossFilter').innerHTML='<option value="all">All bosses</option>'+bosses.map(([id,name])=>`<option value="${esc(id)}">${esc(name)}</option>`).join('');$('#bossFilter').value=bosses.some(([id])=>id===selected)?selected:'all';lastMapKey=key;}
    const result=select(catalog,{mode,map:mapId,boss:$('#bossFilter').value,onFloor:context.onFloor}),names=new Set(result.records.map(b=>b.bossId));
    $('#bossTotal').textContent=names.size;$('#bossSummary').dataset.map=mapId;$('#bossSummary').textContent=`${result.pins.length} mapped spawn area${result.pins.length===1?'':'s'} · ${names.size} boss${names.size===1?'':'es'} · ${mode==='pve'?'PvE':mode==='pvp-season'?'Seasonal PvP':'PvP / regular'} · ${new Date(catalog.updated).toLocaleDateString()} snapshot`;
    const missing=[...new Map(result.missing.map(b=>[b.bossId+':'+b.areaName,b])).values()];$('#bossMissing').hidden=!missing.length&&!!result.records.length;$('#bossMissing').innerHTML=!result.records.length?'No boss spawn entries are recorded for this variant in the snapshot.':missing.length?'No fixed pin: '+missing.map(b=>`<a href="${safe(b.wiki)}" target="_blank" rel="noopener">${esc(b.name)}${b.areaName==='No fixed position supplied'?'':' · '+esc(b.areaName)} ↗</a>`).join('; ')+'.':'';
    if(enabled)for(const pins of group(result.pins)){const point=pins[0].point,names=[...new Set(pins.map(p=>p.boss.name))],title=names.join(' / ')+' · '+pins[0].area.name;L.marker([point.z,point.x],{icon:L.divIcon({className:'boss-marker',html:`<span aria-hidden="true">${names.length>1?names.length:'☠'}</span>`,iconSize:[26,26],iconAnchor:[13,13]}),title:'Boss: '+title,keyboard:true,zIndexOffset:180}).bindTooltip(esc(title)).bindPopup(popup(pins),{maxWidth:350}).addTo(context.markerGroup);}
  }
  function remember(){try{localStorage.setItem('raid-ledger-boss-layer-v1',JSON.stringify({enabled:$('#bossLayer').checked,mode:$('#bossMode').value}));}catch{}}
  function mount(config){options=config;try{const p=JSON.parse(localStorage.getItem('raid-ledger-boss-layer-v1'));if(p){if(typeof p.enabled==='boolean')$('#bossLayer').checked=p.enabled;if(['auto','regular','pve','pvp-season'].includes(p.mode))$('#bossMode').value=p.mode;}}catch{}for(const id of ['bossLayer','bossMode','bossFilter'])$('#'+id).onchange=()=>{remember();options.refresh();};fetch('boss-spawns.json',{cache:'no-cache'}).then(r=>{if(!r.ok)throw Error();return r.json();}).then(d=>{if(d.version!==1||!d.modes)throw Error();catalog=d;options.refresh();}).catch(()=>{failed=true;options.refresh();});}
  root.BossSpawns={mount,draw};
})(typeof window==='object'?window:globalThis);
