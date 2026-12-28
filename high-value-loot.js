(function(root){
  'use strict';
  const modes=['regular','pve','pvp-season'];
  function filter(catalog,{mode='regular',map,minValue=100000,query='',onFloor=()=>true}={}){
    const market=catalog?.modes?.[mode],q=query.trim().toLowerCase();if(!market)return [];
    return (market.maps[map]?.spawns||[]).flatMap(s=>{
      if(!onFloor(s.position))return [];
      const items=s.items.flatMap(id=>{const i=catalog.items[id],price=market.prices[id];return i&&Number.isFinite(price?.perSlot)&&price.perSlot>=minValue&&(!q||(i.name+' '+i.shortName).toLowerCase().includes(q))?[{...i,...price}]:[];}).sort((a,b)=>b.perSlot-a.perSlot||a.name.localeCompare(b.name));
      return items.length?[{...s,items,value:items[0].perSlot}]:[];
    });
  }
  function group(rows,project=p=>({x:p.x,y:p.z}),size=30){
    const cells=new Map();for(const row of rows){const p=project(row.position),key=Math.floor(p.x/size)+':'+Math.floor(p.y/size);if(!cells.has(key))cells.set(key,[]);cells.get(key).push(row);}return [...cells.values()];
  }
  function updatePrices(catalog,entry){
    if(!modes.includes(entry?.mode)||!Array.isArray(entry.rows)||!Number.isFinite(entry.fetchedAt))return false;
    const market=catalog?.modes?.[entry.mode];if(!market||entry.fetchedAt<=market.fetchedAt)return false;
    const prices={};for(const i of entry.rows){if(!catalog.items[i.id])continue;const flea=Number.isFinite(i.flea)&&i.flea>0?i.flea:0,trader=Number.isFinite(i.trader)&&i.trader>0?i.trader:0,unit=Math.max(flea,trader);if(unit>0&&Number.isFinite(i.slots)&&i.slots>0)prices[i.id]={unit,perSlot:unit/i.slots,source:flea>trader?'Flea · 24h average':i.traderName||'Trader'};}
    if(!Object.keys(prices).length)return false;market.prices=prices;market.fetchedAt=entry.fetchedAt;market.live=true;return true;
  }
  if(typeof module==='object'&&module.exports){module.exports={filter,group,updatePrices};return;}
  const $=s=>document.querySelector(s),esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const safe=u=>{try{const x=new URL(u);return x.protocol==='https:'?esc(x.href):'#';}catch{return '#';}},rub=n=>'₽'+Math.round(n).toLocaleString();
  let catalog,options,context,layer,map,rows=[],failed=false,pendingPrices=new Map();
  function popup(spots){
    const items=[...new Map(spots.flatMap(s=>s.items).map(i=>[i.id,i])).values()].sort((a,b)=>b.perSlot-a.perSlot),heights=spots.map(s=>s.position.y);
    return `<div class="high-loot-popup"><b>${spots.length>1?spots.length+' nearby loot spots':'High-value loot spawn'}</b><p>Possible loose loot · Not guaranteed. Values are per item, before flea fees; no spawn probability is provided.</p><div class="high-loot-items">${items.slice(0,20).map(i=>`<div><a href="${safe(i.wiki)}" target="_blank" rel="noopener">${esc(i.name)} ↗</a><strong>${rub(i.perSlot)} / slot</strong><small>${rub(i.unit)} each · ${esc(i.source)}</small></div>`).join('')}${items.length>20?`<p>+${items.length-20} more possible items. Search an item to narrow the pins.</p>`:''}</div><p>Height: ${Math.min(...heights).toFixed(1)}${Math.max(...heights)-Math.min(...heights)>0.2?'–'+Math.max(...heights).toFixed(1):''} m.${spots.length>1?' Zoom in to separate nearby spots.':''} Locked areas may require keys; check the item and map guides.</p></div>`;
  }
  function drawPins(){
    if(!map||!layer)return;layer.clearLayers();if(!$('#highLootLayer').checked)return;
    for(const spots of group(rows,p=>map.project([p.z,p.x],map.getZoom()))){
      const center=spots.reduce((a,s)=>({x:a.x+s.position.x/spots.length,z:a.z+s.position.z/spots.length}),{x:0,z:0}),best=Math.max(...spots.map(s=>s.value)),label=spots.length>1?`${spots.length} high-value loot spots`:`High-value loot: ${spots[0].items[0].shortName}`;
      L.marker([center.z,center.x],{icon:L.divIcon({className:'high-loot-marker',html:`<span aria-hidden="true">${spots.length>1?spots.length:'◇'}</span>`,iconSize:[22,22],iconAnchor:[11,11]}),title:label,keyboard:true,zIndexOffset:80}).bindTooltip(esc(label)+` · up to ${rub(best)} / slot`).bindPopup(popup(spots),{maxWidth:340}).addTo(layer);
    }
  }
  function draw(next){
    context=next;const enabled=$('#highLootLayer').checked;$('#highLootTools').hidden=!enabled;
    if(!catalog){$('#highLootTotal').textContent=failed?'unavailable':'…';$('#highLootSummary').textContent=failed?'Loot positions could not load. Reload to retry.':'Loading loot positions…';return;}
    if(!next?.map)return;
    if(map!==next.map){map?.off('zoomend',drawPins);map=next.map;layer=L.layerGroup();map.on('zoomend',drawPins);}
    next.markerGroup.addLayer(layer);
    const selected=$('#highLootMode').value,mode=selected==='auto'?next.mode:selected,mapId=next.variantId||next.location.id,market=catalog.modes[mode];
    $('#highLootSummary').dataset.map=mapId;$('#highLootSummary').dataset.mode=mode;
    rows=filter(catalog,{mode,map:mapId,minValue:Number($('#highLootMin').value),query:$('#highLootSearch').value,onFloor:next.onFloor});
    $('#highLootTotal').textContent=rows.length;$('#highLootSummary').textContent=`${rows.length} matching loot spot${rows.length===1?'':'s'} · ${mode==='pve'?'PvE':mode==='pvp-season'?'Seasonal PvP':'PvP / regular'} · Values ${market.live?'checked':'snapshot'} ${new Date(market.fetchedAt).toLocaleDateString()}`;
    $('#highLootEmpty').hidden=rows.length>0;$('#highLootEmpty').textContent=(market.maps[mapId]?.spawns.length?'No recorded loose-loot spots match these filters on this floor.':'No priced loose-loot positions are recorded for this map variant.');drawPins();
  }
  function remember(){try{localStorage.setItem('raid-ledger-map-loot-v1',JSON.stringify({enabled:$('#highLootLayer').checked,mode:$('#highLootMode').value,min:$('#highLootMin').value}));}catch{}}
  async function load(){try{const r=await fetch('high-value-loot.json');if(!r.ok)throw Error();catalog=await r.json();if(catalog.version!==1||!modes.every(m=>catalog.modes[m]?.maps&&catalog.modes[m]?.prices))throw Error();for(const entry of pendingPrices.values())updatePrices(catalog,entry);pendingPrices.clear();failed=false;}catch{catalog=null;failed=true;}options.refresh();}
  function mount(config){
    options=config;try{const p=JSON.parse(localStorage.getItem('raid-ledger-map-loot-v1'));if(p){if(typeof p.enabled==='boolean')$('#highLootLayer').checked=p.enabled;if(['auto',...modes].includes(p.mode))$('#highLootMode').value=p.mode;if(['25000','50000','100000','250000','500000'].includes(p.min))$('#highLootMin').value=p.min;}}catch{}
    for(const id of ['highLootLayer','highLootMode','highLootMin'])$('#'+id).onchange=()=>{remember();options.refresh();};$('#highLootSearch').oninput=options.refresh;
    window.addEventListener('raid-ledger-prices',e=>{if(!catalog){if(modes.includes(e.detail?.mode))pendingPrices.set(e.detail.mode,e.detail);return;}if(updatePrices(catalog,e.detail))options.refresh();});load();
  }
  root.HighValueLoot={mount,draw};
})(typeof window==='object'?window:globalThis);
