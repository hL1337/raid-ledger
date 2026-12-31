/* Gunsmith helper: targets, a suggested build and a parts checklist for every weapon-build quest. */
(function(root){
  'use strict';
  const STATS=[['ergonomics','Ergonomics',''],['recoil','Recoil',''],['weight','Weight',' kg'],['magazineCapacity','Magazine',' rounds'],['effectiveDistance','Sighting range',' m'],['width','Width',' slots'],['height','Height',' slots'],['durability','Durability','']];
  const meets=(value,target)=>target.compareMethod==='<='?value<=target.value:value>=target.value;
  const objectivesOf=t=>t.objectives.filter(o=>o.type==='buildWeapon'&&o.buildAttributes&&o.item);
  function quests(tasks){
    const group=t=>/^Gunsmith -/.test(t.name)?0:/^Gunsmith Master/.test(t.name)?1:2;
    return tasks.filter(t=>objectivesOf(t).length).map(t=>({task:t,group:['Gunsmith','Gunsmith Master','Other weapon quests'][group(t)],order:group(t)})).sort((a,b)=>a.order-b.order||a.task.name.localeCompare(b.task.name,'en',{numeric:true}));
  }
  function targets(objective,build){
    return STATS.filter(([k])=>objective.buildAttributes[k]?.value>0).map(([key,label,unit])=>{
      const target=objective.buildAttributes[key],value=build?.stats[key];
      return {key,label,text:(target.compareMethod==='<='?'≤ ':'≥ ')+target.value+unit,value,ok:value===undefined?null:meets(value,target)};
    });
  }
  // Each part gets a stable key, so ticks survive a data refresh that keeps the part.
  function rows(build){
    const seen={},list=[];
    for(const p of build.parts){const n=seen[p.id]=(seen[p.id]||0)+1;list.push({...p,key:p.id+(n>1?'#'+n:''),depth:p.parent<0?0:list[p.parent].depth+1});}
    return list;
  }
  function summary(build,have=new Set()){
    const buy=rows(build).filter(p=>!p.included),left=buy.filter(p=>!have.has(p.key));
    return {buy:buy.length,left:left.length,cost:left.reduce((n,p)=>n+(p.offer?.price||0),0),unpriced:left.filter(p=>!p.offer).length};
  }
  const slotName=s=>{const t=s.replace(/^mod_/,'').replace(/_?\d+$/,'').replace(/_/g,' ').replace('reciever','receiver').trim();return t?t[0].toUpperCase()+t.slice(1):'Part';};
  if(typeof module==='object'&&module.exports){module.exports={quests,targets,rows,summary,slotName,objectivesOf};return;}

  const KEY='raid-ledger-gunsmith-v1',$=s=>document.querySelector(s),esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const safe=u=>{try{const x=new URL(u);return x.protocol==='https:'?esc(x.href):'#';}catch{return '#';}},rub=v=>'₽'+Math.round(v).toLocaleString();
  let options,catalog,failed=false,loading=false,selected='',gun=0,saved={hideDone:false,have:{}};
  const save=()=>{try{localStorage.setItem(KEY,JSON.stringify(saved));}catch{options.notify('Parts checklist could not be saved in this browser.');}};
  const source=o=>o.from==='Flea'?'Flea market':`${o.from} LL${o.level}${o.quest?' · quest unlock':''}`;
  const picture=(url,cls)=>url?`<img class="${cls}" src="${safe(url)}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">`:`<span class="${cls}"></span>`;
  // Tile badges: blue changes how the gun fires or aims, green is gear, grey is a core part of the gun.
  const BADGES={sight:['blue','M8 2v12M2 8h12M8 4.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z'],muzzle:['blue','M2 6h8v4H2zM10 5h4v6h-4zM4 6v4M7 6v4'],grip:['blue','M3 4h10M6 4v8h4V4'],mount:['green','M2 6h2v-2h2v2h1.5v-2h2v2H11v-2h2v2h1v3H2zM4 9v3h8V9'],magazine:['green','M5 2h6l-1 6 1 6H5L4 8zM5 5h5.5M4.5 8H10M5 11h5.5'],stock:['green','M2 5h5l7-1v8h-3L7 8H2z'],barrel:['grey','M2 7h12v2H2zM2 5.5v5'],part:['grey','M4 4h8v8H4zM4 8h8']};
  const CART='M1.5 2.5h2l1.7 7h6.6l1.7-5H4.2M6 12.4a.9.9 0 1 0 0 1.8.9.9 0 0 0 0-1.8zM11 12.4a.9.9 0 1 0 0 1.8.9.9 0 0 0 0-1.8z';
  const glyph=d=>`<svg viewBox="0 0 16 16" aria-hidden="true"><path d="${d}"/></svg>`;
  function tile(item,p){
    const [color,shape]=BADGES[item.kind]||BADGES.part,cart=p.included?'':`<i class="gun-tile-cart${p.offer?'':' none'}">${glyph(CART)}</i>`;
    return `<span class="gun-tile${item.yellow?' yellow':''}" aria-hidden="true">${picture(item.tile,'gun-tile-image')}<b>${esc(item.shortName||item.name)}</b><i class="gun-tile-kind ${color}">${glyph(shape)}</i>${cart}</span>`;
  }
  const visible=()=>quests(options.getTasks());
  const isDone=id=>options.getDone().includes(id);

  function renderList(all){
    const list=all.filter(q=>!saved.hideDone||!isDone(q.task.id));let group='';
    $('#gunProgress').textContent=`${all.filter(q=>isDone(q.task.id)).length} of ${all.length} done`;
    $('#gunList').innerHTML=list.map(q=>{
      const t=q.task,guns=objectivesOf(t).map(o=>catalog?.items[o.item]?.name||'Weapon'),heading=q.group===group?'':`<h3>${esc(group=q.group)}</h3>`;
      return `${heading}<button class="gun-row${t.id===selected?' active':''}${isDone(t.id)?' done':''}" data-gun-quest="${esc(t.id)}" aria-pressed="${t.id===selected}">${picture(catalog?.items[objectivesOf(t)[0].item]?.tile,'gun-thumb')}<span><b>${esc(t.name.replace(/^Gunsmith( Master)? - /,''))}</b><small>${esc(guns.length>1?guns.length+' weapons':guns[0])}</small></span>${isDone(t.id)?'<i aria-label="Completed">✓</i>':''}</button>`;
    }).join('')||'<p class="gun-empty">Every weapon quest is completed.</p>';
  }
  function partRow(p,have){
    const item=catalog.items[p.id]||{name:'Unknown part'},owned=p.included||have.has(p.key);
    const badge=p.need?`<em class="gun-need">${p.need==='part'?'Required':'Required type'}</em>`:'';
    const cost=p.included?'<small>On the gun</small>':p.offer?`<b>${rub(p.offer.price)}</b><small>${esc(source(p.offer))}</small>`:'<b>—</b><small>No price listed</small>';
    return `<li class="gun-part${owned?' owned':''}" style="--depth:${Math.min(p.depth,4)}"><label><input type="checkbox" data-gun-part="${esc(p.key)}" ${owned?'checked':''} ${p.included?'disabled':''} aria-label="Have ${esc(item.name)}">${tile(item,p)}<span class="gun-part-name"><small>${esc(slotName(p.slot))}</small><span>${esc(item.name)}</span>${badge}</span></label><span class="gun-cost">${cost}</span><a href="${safe(item.wiki)}" target="_blank" rel="noopener" aria-label="Wiki: ${esc(item.name)}">↗</a></li>`;
  }
  function renderDetail(q){
    const box=$('#gunDetail');if(!q){box.innerHTML='<p class="gun-empty">Choose a quest from the list.</p>';return;}
    const t=q.task,list=objectivesOf(t);gun=Math.min(gun,list.length-1);
    const o=list[gun],build=catalog?.modes[options.getMode()]?.[o.id],weapon=catalog?.items[o.item],have=new Set(saved.have[options.getMode()+'|'+o.id]||[]),done=isDone(t.id);
    const tabs=list.length>1?`<div class="gun-tabs" role="group" aria-label="Weapons in this quest">${list.map((x,n)=>`<button class="chip${n===gun?' active':''}" data-gun-index="${n}" aria-pressed="${n===gun}">${esc(catalog?.items[x.item]?.name||'Weapon '+(n+1))}</button>`).join('')}</div>`:'';
    let body=`<p class="gun-empty">${failed?'Build data could not load. Reload to retry.':'Loading builds…'}</p>`;
    if(catalog){
      const tiles=targets(o,build).map(s=>`<div class="gun-target${s.ok===false?' miss':s.ok===null?' manual':''}"><small>${s.label}</small><b>${esc(s.text)}</b><span>${s.ok===null?'Check in game':`${s.ok?'✓':'✕'} Build: ${Math.round(s.value*10)/10}`}</span></div>`).join('');
      const kinds=(o.containsCategory||[]).map(c=>catalog.kinds[c.id||c]).filter(Boolean).map(k=>({Silencer:'any sound suppressor','Comb. tact. device':'any tactical device',Foregrip:'any foregrip'}[k]||k));
      let parts='<p class="gun-empty">No suggested build is available for this mode. Use the targets above.</p>';
      if(build){
        const s=summary(build,have);
        parts=`<div class="gun-parts-head"><h3>Suggested build</h3><span>${s.left?`${s.left} of ${s.buy} parts left · about <b>${rub(s.cost)}</b>${s.unpriced?` + ${s.unpriced} without a price`:''}`:'All parts ready'}</span></div>${kinds.length?`<p class="gun-note">The quest asks for ${esc(kinds.join(' and '))}. This build includes ${kinds.length>1?'both':'one'}.</p>`:''}<ul class="gun-parts">${rows(build).map(p=>partRow(p,have)).join('')}</ul><p class="gun-note">Indented parts attach to the part above them. Take off anything on your gun that isn’t listed, and hand it in without ammo, which changes the stats. Prices are from ${new Date(catalog.updated).toLocaleDateString('en-GB',{day:'numeric',month:'long',year:'numeric'})}. Other builds can work too.</p>`;
      }
      body=`${tabs}<div class="gun-hero">${picture(weapon?.image||weapon?.icon,'gun-image')}<div><h3>${esc(weapon?.name||'Weapon')}</h3><p>${build?.gun?`${rub(build.gun.price)} · ${esc(source(build.gun))}`:'No price listed for this gun'}</p></div></div><div class="gun-targets">${tiles}</div>${parts}`;
    }
    box.innerHTML=`<div class="gun-title"><div><small>${esc(t.trader)}${t.level?' · Level '+t.level:''}</small><h2>${esc(t.name)}</h2></div><div class="gun-actions"><button class="secondary" data-gun-details="${esc(t.id)}">Quest details</button><button class="complete-btn${done?' selected':''}" data-gun-done="${esc(t.id)}">✓ ${done?'Completed':'Complete'}</button></div></div>${body}`;
  }
  function render(){
    const all=visible();
    if(!all.some(q=>q.task.id===selected)){selected=(all.find(q=>!isDone(q.task.id))||all[0])?.task.id||'';gun=0;}
    $('#gunHideDone').checked=saved.hideDone;renderList(all);renderDetail(all.find(q=>q.task.id===selected));
  }
  async function load(){
    if(catalog||loading)return;loading=true;failed=false;
    try{const r=await fetch('gunsmith.json',{cache:'no-cache'});if(!r.ok)throw Error('data');const d=await r.json();if(d.version!==1||!d.modes)throw Error('data');catalog=d;}catch{failed=true;}
    loading=false;render();
  }
  function mount(config){
    options=config;
    try{const s=JSON.parse(localStorage.getItem(KEY));if(s&&typeof s==='object')saved={hideDone:s.hideDone===true,have:Object.fromEntries(Object.entries(s.have&&typeof s.have==='object'?s.have:{}).filter(([,v])=>Array.isArray(v)).map(([k,v])=>[k,v.filter(x=>typeof x==='string')]))};}catch{}
    $('#gunHideDone').onchange=e=>{saved.hideDone=e.target.checked;save();render();};
    $('#gunList').onclick=e=>{const b=e.target.closest('[data-gun-quest]');if(!b)return;selected=b.dataset.gunQuest;gun=0;render();$(`[data-gun-quest="${selected}"]`)?.focus({preventScroll:true});if(matchMedia('(max-width:900px)').matches)$('#gunDetail').scrollIntoView({block:'start'});};
    $('#gunDetail').onclick=e=>{
      const b=e.target.closest('button');if(!b)return;
      if(b.dataset.gunIndex){gun=Number(b.dataset.gunIndex);render();$(`[data-gun-index="${gun}"]`)?.focus({preventScroll:true});}
      else if(b.dataset.gunDetails)options.openDetail(b.dataset.gunDetails);
      else if(b.dataset.gunDone)options.toggleDone(b.dataset.gunDone);
    };
    $('#gunDetail').onchange=e=>{
      const key=e.target.dataset.gunPart;if(!key)return;
      const o=objectivesOf(visible().find(q=>q.task.id===selected).task)[gun],id=options.getMode()+'|'+o.id,have=new Set(saved.have[id]||[]);
      if(e.target.checked)have.add(key);else have.delete(key);saved.have[id]=[...have];save();render();$(`[data-gun-part="${key}"]`)?.focus({preventScroll:true});
    };
  }
  root.GunsmithHelper={mount,has:t=>objectivesOf(t).length>0,open(id){if(id){selected=id;gun=0;}render();load();},progressChanged(){if(options&&!$('#gunsmithView').hidden)render();}};
})(typeof window==='object'?window:globalThis);
