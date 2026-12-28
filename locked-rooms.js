(function(root){
 'use strict';
 function select(catalog,{mode='regular',map,state={tracked:[],done:[],objectives:[]},tasks=[],type='all',query='',onFloor=()=>true}={}){
  const tracked=new Set(state.tracked),done=new Set(state.done),objectives=new Set(state.objectives),taskIndex=new Map(tasks.map(t=>[t.id,t])),q=query.trim().toLowerCase(),taskMode=mode==='pvp-season'?'seasonal':mode;
  return (catalog?.modes?.[mode]?.maps[map]?.rooms||[]).flatMap(r=>{
   if(!onFloor(r.position))return [];
   const links=r.questLinks.filter(l=>{const t=taskIndex.get(l.quest);return t&&tracked.has(l.quest)&&!done.has(l.quest)&&!objectives.has(l.objective)&&(!t.gameModes?.length||t.gameModes.includes(taskMode));});
   const kind=r.highValue?'loot':links.length?'quest':null;if(!kind||type!=='all'&&kind!==type)return [];
   const quests=[...new Set(links.map(l=>l.quest))].map(id=>taskIndex.get(id));
   if(q&&![r.name,r.key.name,r.loot,...quests.map(t=>t.name)].join(' ').toLowerCase().includes(q))return [];
   return [{...r,kind,quests}];
  });
 }
 function group(rows){const groups=[];for(const r of rows){const near=groups.find(g=>Math.abs(g[0].position.y-r.position.y)<1&&Math.hypot(g[0].position.x-r.position.x,g[0].position.z-r.position.z)<=3);if(near)near.push(r);else groups.push([r]);}return groups;}
 if(typeof module==='object'&&module.exports){module.exports={select,group};return;}
 const $=s=>document.querySelector(s),esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const safe=u=>{try{const x=new URL(u);return x.protocol==='https:'?esc(x.href):'#';}catch{return '#';}};
 let catalog,options,failed=false;
 function popup(rows){return `<div class="door-popup">${rows.map(r=>`<section><span class="door-kind ${r.kind}">${r.kind==='loot'?'High-value loot room':'Tracked quest-only room'}</span><h3>${esc(r.name)}</h3>${r.loot?`<p>Possible loot: ${esc(r.loot)}.</p>`:''}<b>Bring ${r.accessKeys.length>1?'keys':'key'}</b><ul>${r.accessKeys.map(k=>`<li><a href="${safe(k.wiki)}" target="_blank" rel="noopener">${esc(k.name)} ↗</a></li>`).join('')}</ul>${r.needsPower?'<p class="door-power">Power must be on.</p>':''}${r.accessNote?`<p>${esc(r.accessNote)}</p>`:''}${r.quests.length?`<p>Tracked quests: ${r.quests.map(t=>`<a href="${safe(t.wiki)}" target="_blank" rel="noopener">${esc(t.name)} ↗</a>`).join(' · ')}</p>`:''}<small>Door position · height ${r.position.y.toFixed(1)} m. Loot varies by raid; other access routes may exist.</small></section>`).join('')}</div>`;}
 function draw(context){
  const enabled=$('#doorLayer').checked;$('#doorTools').hidden=!enabled;
  if(!catalog){$('#doorTotal').textContent=failed?'unavailable':'…';$('#doorSummary').textContent=failed?'Door data could not load. Reload to retry.':'Loading locked rooms…';return;}
  const choice=$('#doorMode').value,mode=choice==='auto'?context.mode:choice,mapId=context.variantId||context.location.id;
  const rows=select(catalog,{mode,map:mapId,state:context.state,tasks:context.tasks,type:$('#doorType').value,query:$('#doorSearch').value,onFloor:context.onFloor});
  $('#doorTotal').textContent=rows.length;$('#doorSummary').dataset.map=mapId;$('#doorSummary').textContent=`${rows.filter(r=>r.kind==='loot').length} loot doors · ${rows.filter(r=>r.kind==='quest').length} tracked quest-only doors · ${new Date(catalog.updated).toLocaleDateString()} snapshot`;
  $('#doorEmpty').hidden=rows.length>0;$('#doorEmpty').textContent='No matching rooms on this floor. Quest-only doors appear for tracked, unfinished objectives.';
  if(enabled)for(const doors of group(rows)){const p=doors[0].position,kind=doors.some(r=>r.kind==='loot')?'loot':'quest',title=doors.map(r=>r.name).join(' / ');L.marker([p.z,p.x],{icon:L.divIcon({className:'door-marker door-'+kind,html:`<span aria-hidden="true">${doors.length>1?doors.length:'▣'}</span>`,iconSize:[23,23],iconAnchor:[11,11]}),title:'Locked room: '+title,keyboard:true,zIndexOffset:140}).bindTooltip(esc(title)+' · '+(kind==='loot'?'Loot room':'Tracked quest')).bindPopup(popup(doors),{maxWidth:340}).addTo(context.markerGroup);}
 }
 function mount(config){options=config;try{const p=JSON.parse(localStorage.getItem('raid-ledger-locked-rooms-v1'));if(p){if(typeof p.enabled==='boolean')$('#doorLayer').checked=p.enabled;if(['auto','regular','pve','pvp-season'].includes(p.mode))$('#doorMode').value=p.mode;}}catch{}for(const id of ['doorLayer','doorMode','doorType'])$('#'+id).onchange=()=>{try{localStorage.setItem('raid-ledger-locked-rooms-v1',JSON.stringify({enabled:$('#doorLayer').checked,mode:$('#doorMode').value}));}catch{}options.refresh();};$('#doorSearch').oninput=options.refresh;fetch('locked-rooms.json',{cache:'no-cache'}).then(r=>{if(!r.ok)throw Error();return r.json();}).then(d=>{if(d.version!==1||!d.modes)throw Error();catalog=d;options.refresh();}).catch(()=>{failed=true;options.refresh();});}
 root.LockedRooms={mount,draw};
})(typeof window==='object'?window:globalThis);
