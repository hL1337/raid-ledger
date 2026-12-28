(function(root){
  'use strict';
  const INTERVAL=20*60*1000,MODES=['regular','pve','pvp-season'];
  const positive=n=>typeof n==='number'&&Number.isFinite(n)&&n>0;
  const itemId=id=>typeof id==='string'&&/^[a-f0-9]{24}$/.test(id);
  // Season 2's flea trades in euros only and the feed quotes it in euros. Convert with the
  // cheapest trader exchange offer; without a rate, flea prices are unusable rather than wrong.
  function fleaCurrency(data){
    const market=data?.fleaMarket,allowed=market?.allowedCurrencies;
    if(!Array.isArray(allowed)||!allowed.length||allowed.includes('RUB'))return {code:'RUB',rate:1};
    const id={EUR:'569668774bdc2da2298b4568',USD:'5696686a4bdc2da3298b456a'}[allowed[0]],offers=(data.items?.[id]?.buyFromTrader||[]).map(o=>o.priceRUB).filter(positive);
    return {code:allowed[0],rate:offers.length?Math.min(...offers):0};
  }
  function raidSources(payload,items={}){
    const data=payload?.data;
    if(!data?.maps||Array.isArray(data.maps)||!data.mobs||Array.isArray(data.mobs))throw Error('Raid loot sources unavailable');
    const sources=Object.create(null),active=new Set();
    const add=(id,source)=>{if(itemId(id))sources[id]=(sources[id]||0)|source;};
    const boss=b=>{if(!b||b.spawnChance===0)return;if(typeof b.mob==='string')active.add(b.mob);for(const e of [...(b.escorts||[]),...(b.supports||[])])boss(e);};
    for(const map of Object.values(data.maps)){
      if(map.normalizedName==='ground-zero-tutorial')continue;
      for(const spawn of map.lootLoose||[])for(const id of spawn.items||[])add(id,1);
      for(const id of map.enemies||[])active.add(id);
      for(const b of map.bosses||[])boss(b);
    }
    const gear=i=>{
      if(!i||i.count===0||i.attributes?.slot==='SecuredContainer')return;
      add(i.item,4);
      // NPC weapon presets refer to assembled IDs; also admit their actual receiver template.
      add(items[i.item]?.properties?.baseItem,4);
      for(const child of i.contains||[])gear(child);
    };
    for(const id of active){
      const mob=data.mobs[id];if(!mob)continue;
      for(const i of mob.items||[])if(positive(i.attributes?.prevalence))add(i.id,2);
      for(const i of mob.equipment||[])gear(i);
    }
    if(!Object.keys(sources).length)throw Error('No usable raid loot sources returned');
    return sources;
  }
  function sourceLabel(bits){return [bits&1?'Loose loot':'',bits&2?'NPC loot':'',bits&4?'NPC gear':''].filter(Boolean).join(' · ');}
  const groups={valuables:['barter'],keys:['keys'],medical:['meds','injectors'],ammo:['ammo','ammoBox'],food:['provisions'],gear:['gun','armor','armorPlate','helmet','rig','backpack','headphones','wearable'],mods:['mods'],containers:['container']};
  function normalize(payload,english,traderEnglish,mode,fetchedAt=Date.now(),maps){
    if(!MODES.includes(mode)||!payload?.data?.items||Array.isArray(payload.data.items))throw Error('Invalid market response');
    const names=english?.data??{},traders=traderEnglish?.data??{},rows=[],sources=raidSources(maps,payload.data.items),currency=fleaCurrency(payload.data);
    for(const i of Object.values(payload.data.items)){
      if(!sources[i.id])continue;
      if(!/^[a-f0-9]{24}$/.test(i.id)||!Number.isInteger(i.width)||!Number.isInteger(i.height)||i.width<1||i.height<1||i.width>100||i.height>100)continue;
      const types=Array.isArray(i.types)?i.types.filter(x=>typeof x==='string'):[];
      const flea=!types.includes('noFlea')&&positive(i.avg24hPrice)?i.avg24hPrice*currency.rate:0;
      const offer=(Array.isArray(i.sellToTrader)?i.sellToTrader:[]).filter(o=>positive(o.priceRUB)).sort((a,b)=>b.priceRUB-a.priceRUB)[0];
      if(!flea&&!offer)continue;
      const name=names[i.name]||(typeof i.name==='string'&&!/^[a-f0-9]{24} Name$/.test(i.name)?i.name:String(i.normalizedName||i.id).replaceAll('-',' '));
      rows.push({id:i.id,raidSources:sources[i.id],name:String(name),shortName:String(names[i.shortName]||name),width:i.width,height:i.height,slots:i.width*i.height,stack:positive(i.stackMaxSize)?Math.min(1000000,Math.floor(i.stackMaxSize)):1,types,flea,trader:offer?.priceRUB??0,traderName:offer?String(traders[offer.trader+' Nickname']||'Trader'):null,fleaUpdated:i.lastScan||i.updated||null,...(currency.code==='RUB'?{}:{fleaCurrency:currency.code}),wiki:i.wikiLink||'',icon:i.iconLink||''});
    }
    if(!rows.length)throw Error('No usable market prices returned');
    return {version:2,mode,fetchedAt,rows};
  }
  function validCache(v,mode){return v?.version===2&&v.mode===mode&&MODES.includes(mode)&&positive(v.fetchedAt)&&v.fetchedAt<=Date.now()+60000&&Array.isArray(v.rows)&&v.rows.length>0&&v.rows.length<=20000&&v.rows.every(i=>itemId(i.id)&&Number.isInteger(i.raidSources)&&i.raidSources>0&&i.raidSources<=7&&typeof i.name==='string'&&positive(i.slots)&&Number.isFinite(i.flea)&&i.flea>=0&&Number.isFinite(i.trader)&&i.trader>=0&&positive(i.stack)&&Array.isArray(i.types));}
  function rank(rows,{basis='best',stack='single',query='',category='all',maxSlots=0}={}){
    const q=query.trim().toLowerCase();
    return rows.flatMap(i=>{
      if(!Number.isInteger(i.raidSources)||i.raidSources<1||i.raidSources>7)return [];
      if(q&&!(i.name+' '+i.shortName).toLowerCase().includes(q)||maxSlots>0&&i.slots>maxSlots||category!=='all'&&!groups[category]?.some(t=>i.types.includes(t)))return [];
      const useFlea=basis==='flea'||basis==='best'&&i.flea>i.trader;
      const unit=useFlea?i.flea:i.trader;if(!positive(unit))return [];
      const units=stack==='full'?i.stack:1,total=unit*units;
      return [{...i,unit,units,total,perSlot:total/i.slots,source:useFlea?'Flea · 24h average'+(i.fleaCurrency?' · converted from '+i.fleaCurrency:''):i.traderName||'Trader',useFlea}];
    }).sort((a,b)=>b.perSlot-a.perSlot||b.total-a.total||a.name.localeCompare(b.name));
  }
  function dueAt(fetchedAt,lastAttempt=0){return Math.max(fetchedAt||0,lastAttempt)+INTERVAL;}
  const api={INTERVAL,MODES,normalize,validCache,rank,dueAt,raidSources,sourceLabel,fleaCurrency};if(typeof module==='object'&&module.exports)module.exports=api;else root.LootValue=api;
})(typeof window==='object'?window:globalThis);
