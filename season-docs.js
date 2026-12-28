/* Which season document types a map can have. Types only: no spawn positions are published yet. */
(function(root){
  'use strict';
  function forMap(catalog,map){
    const reported=new Set(catalog.reported.filter(r=>r.map===map).map(r=>r.id));
    return catalog.documents.filter(d=>d.maps.includes(map)||reported.has(d.id)).map(d=>({name:d.name,confirmed:d.maps.includes(map)})).sort((a,b)=>b.confirmed-a.confirmed);
  }
  if(typeof module==='object'&&module.exports){module.exports={forMap};return;}
  const $=s=>document.querySelector(s);
  let catalog,failed=false,current='';
  function draw(map){
    current=map;const list=$('#seasonDocsList'),note=$('#seasonDocsNote');list.replaceChildren();
    if(!catalog){note.textContent=failed?'Document types could not load. Reload to retry.':'Loading document types…';return;}
    const rows=forMap(catalog,map);
    for(const row of rows){
      const li=document.createElement('li');li.textContent=row.name;
      if(!row.confirmed){li.className='unconfirmed';const tag=document.createElement('small');tag.textContent=' unconfirmed';li.append(tag);}
      list.append(li);
    }
    note.textContent=rows.length?'Types only. Exact spawn spots are not published yet.':'No UNTAR documents are listed for this map.';
    if(rows.some(r=>!r.confirmed)){
      const link=document.createElement('a');link.href=catalog.reportedSource.url;link.target='_blank';link.rel='noopener';link.textContent=catalog.reportedSource.name+' ↗';
      note.append(' Unconfirmed: reported by ',link,', but not in the item description.');
    }
  }
  async function mount(){try{const r=await fetch('season-docs.json',{cache:'no-cache'});if(!r.ok)throw Error('data');catalog=await r.json();}catch{failed=true;}if(current)draw(current);}
  root.SeasonDocs={draw,mount};
})(typeof window==='object'?window:globalThis);
