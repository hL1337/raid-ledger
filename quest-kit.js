(function(root){
  'use strict';
  const ids=v=>[...new Set((Array.isArray(v)?v.flat(Infinity):[v]).map(x=>typeof x==='string'?x:x?.id).filter(Boolean))];
  const maps=o=>ids([...(o.maps??[]),...(o.zones??[]).map(z=>z.map),...(o.possibleLocations??[]).map(z=>z.map)]);
  function build(task,state,lookup,markerItemIds=new Set()){
    const isMark=o=>o.type==='mark'||o.type==='plantItem'&&ids([o.item,...(o.items??[])]).some(id=>markerItemIds.has(id));
    const marking=task.objectives.some(isMark);
    const pack=[],collect=[];
    if(state.done.includes(task.id))return {marking,pack,collect};
    const remaining=task.objectives.filter(o=>!state.objectives.includes(o.id));
    const row=(kind,itemIds,o,quantity)=>({kind,items:ids(itemIds).map(id=>lookup(id)??{id,name:'Item details unavailable'}),quantity,optional:!!o.optional,foundInRaid:!!o.foundInRaid,description:o.description??'',maps:maps(o)});
    const allObjectiveKeys=new Set(task.objectives.flatMap(o=>ids(o.requiredKeys??[])));
    const keyIds=new Set();
    function addKeys(itemIds,o){for(const id of ids(itemIds)){if(keyIds.has(id)){const old=pack.find(r=>r.kind==='key'&&r.items[0].id===id);old.maps=ids([...old.maps,...maps(o)]);if(!o.optional)old.optional=false;continue;}keyIds.add(id);pack.push(row('key',[id],o,1));}}
    for(const o of remaining){
      addKeys(o.requiredKeys??[],o);
      if(isMark(o))pack.push(row('marker',o.markerItem?[o.markerItem]:[o.item,...(o.items??[])],o,Number(o.count)||1));
      if(['plantItem','useItem'].includes(o.type)&&!isMark(o))pack.push(row(o.type==='plantItem'?'stash':'use',[o.item,...(o.items??[])],o,Number(o.count)||1));
      if((o.usingWeapon?.length||o.usingWeaponMods?.flat().length||o.wearing?.flat().length))pack.push(row('loadout',[...(o.usingWeapon??[]),...(o.usingWeaponMods??[]).flat(),...(o.wearing??[]).flat()],o,null));
      if(['giveItem','findItem','buildWeapon'].includes(o.type)){
        const itemIds=ids([o.item,...(o.items??[])]);if(!itemIds.length)continue;
        // Find/hand-over pairs describe one set of items. Keep the hand-over row.
        if(o.type==='findItem'&&task.objectives.some(g=>g.type==='giveItem'&&g.count===o.count&&ids([g.item,...(g.items??[])]).sort().join()===itemIds.slice().sort().join()))continue;
        collect.push(row(o.type==='buildWeapon'?'build':o.type==='giveItem'?'turnin':'collect',itemIds,o,Number(o.count)||1));
      }
    }
    if(remaining.length)for(const group of task.keys??[])addKeys((group.keys??[]).filter(id=>!allObjectiveKeys.has(id)),{maps:group.map?[group.map]:[],description:'Access key listed for this quest; check your route.'});
    return {marking,pack,collect};
  }
  const api={build};if(typeof module==='object'&&module.exports)module.exports=api;else root.QuestKit=api;
})(typeof window==='object'?window:globalThis);
