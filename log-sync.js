(function(){
  'use strict';
  const CFG='raid-ledger-log-sync-v1',DB='raid-ledger-local-files',MAX_FILES=5000;
  const $=s=>document.querySelector(s);
  const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const labels={regular:'PvP / regular',seasonal:'Seasonal PvP',pve:'PvE',unknown:'Mode not recorded'};
  const localDate=t=>{const d=new Date(t);return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16);};
  const scopeFor=(profile,since)=>`${profile}|${since}`;
  let adapter,cfg={profile:'',since:localDate(Date.now()),enabled:false,seen:[]},root,files=new Map(),discovery={profiles:[],events:[],unattributed:0},timer,active=false,busy=false,generation=0,lastCheck=null,warning='',status='Not connected',progress='',lastAdded=0,unknown=0;
  let seen=new Set(),supported=false,savedFolder=false,initialized=false,confirming=false,confirmResolve,unknownCompletions=0;
  function persist(){cfg.seen=[...seen].slice(-20000);try{localStorage.setItem(CFG,JSON.stringify(cfg));}catch{adapter.notify('Sync settings could not be saved. Keep Ledger open and export your progress.');}}
  async function dbOperation(action){return new Promise((resolve,reject)=>{const req=indexedDB.open(DB,1);req.onupgradeneeded=()=>req.result.createObjectStore('handles');req.onerror=()=>reject(req.error);req.onsuccess=()=>{const db=req.result;const tx=db.transaction('handles',action==='get'?'readonly':'readwrite');const store=tx.objectStore('handles');const op=action==='get'?store.get('logs'):action==='delete'?store.delete('logs'):store.put(root,'logs');let value;op.onsuccess=()=>{value=op.result;};tx.oncomplete=()=>{db.close();resolve(value);};tx.onerror=()=>{db.close();reject(tx.error);};};});}
  function render(){
    if(!initialized)return;
    const label=active?'● Log sync on':root?'⇄ Game log sync':'⇄ Connect game logs';
    $('#syncOpen').textContent=label;$('#syncOpen').classList.toggle('connected',active);
    $('#syncState').textContent=progress||status;$('#syncState').classList.toggle('connected',active);
    $('#syncFolder').textContent=root?root.name:savedFolder?'Saved folder — reconnect to grant access':'No folder selected';
    $('#syncChoose').textContent=root?'Choose another folder':'Choose Tarkov Logs folder';$('#syncChoose').disabled=!supported||busy||active||confirming;
    $('#syncRestore').hidden=!!root||!savedFolder;$('#syncRestore').disabled=busy;
    $('#syncUnsupported').hidden=supported;
    const selected=$('#syncProfile').value||cfg.profile;
    $('#syncProfile').innerHTML='<option value="">Choose your game profile…</option>'+discovery.profiles.map(p=>`<option value="${escape(p.key)}">${escape(labels[p.mode])} · …${escape(p.id.slice(-8))} · last seen ${escape(new Date(p.last).toLocaleString())}</option>`).join('');
    $('#syncProfile').value=selected;$('#syncProfile').disabled=active||busy||confirming||!root;
    $('#syncSince').disabled=active||busy||confirming;$('#syncFirstLog').disabled=active||busy||confirming||!$('#syncProfile').value;
    $('#syncStart').hidden=active;$('#syncStart').disabled=!root||busy||confirming||!$('#syncProfile').value||!$('#syncSince').value;
    $('#syncStop').hidden=!active;$('#syncCheck').disabled=!root||busy;$('#syncForget').disabled=busy||!savedFolder&&!root;
    $('#syncHistory').disabled=!root||busy||confirming||!$('#syncProfile').value||!$('#syncSince').value;
    const history=RaidLogParser.history(discovery.events,$('#syncProfile').value||cfg.profile,$('#syncSince').value);
    $('#syncStats').textContent=`${files.size} log files · ${discovery.profiles.length} profiles · ${history.completions} completions · ${history.accepted} accepted-quest events in selected period`;
    const excluded=history.earlierCompletions+history.earlierAccepted;
    $('#syncHistoryNotice').hidden=!root||!excluded;
    $('#syncHistoryDescription').textContent=excluded?`${history.earlierCompletions} completion events and ${history.earlierAccepted} acceptance events are before your selected start date (${new Date($('#syncSince').value).toLocaleString()}). ${history.completions+history.accepted===0?'That date excludes all recorded quest history.':'Those earlier events are not included in this sync.'} Include them only if they belong to this playthrough.`:'';
    $('#syncIncludeHistory').disabled=busy||confirming||!$('#syncProfile').value;
    $('#syncLast').textContent=lastCheck?`Last checked ${new Date(lastCheck).toLocaleTimeString()}${lastAdded?' · '+lastAdded+' newly completed quests':''}`:'No check yet';
    const newest=Math.max(0,...[...files.values()].map(f=>f.modified||0));
    $('#syncFileUpdated').textContent=newest?`Newest log file change: ${new Date(newest).toLocaleString()}${Date.now()-newest>600000?' · If you have played since then, check that the log-copy helper is still running.':''}`:'';
    $('#syncFileUpdated').hidden=!newest;
    const latest=cfg.lastCompletion;$('#syncLatest').textContent=latest?`Latest synced completion: ${adapter.questName?.(latest.quest)||'Quest'} · ${new Date(latest.time).toLocaleString()}`:'';$('#syncLatest').hidden=!latest;
    $('#syncWarning').textContent=warning||(!discovery.profiles.length&&root&&!busy?'No profile selection found yet. Start Tarkov, select your character, and check again. Choose the Logs folder itself so new sessions are included.':'');
    $('#syncWarning').hidden=!$('#syncWarning').textContent;
    $('#syncUnknown').textContent=[unknown?`${unknown} quest event(s), including ${unknownCompletions} completion(s), have no matching catalog entry. They remain pending for a future catalog update.`:'',discovery.unattributed?`${discovery.unattributed} event(s) have no matching profile context and were ignored.`:''].filter(Boolean).join(' ');
    $('#syncUnknown').hidden=!$('#syncUnknown').textContent;
  }
  async function listDirectory(handle,path='',depth=0,out=[]){
    for await(const [name,entry] of handle.entries()){
      if(out.length>MAX_FILES)throw Error('Too many log files. Choose the Logs folder directly, or archive older sessions.');
      const p=path?path+'/'+name:name;
      if(entry.kind==='file'&&/(?:^|[ _.-])(application|notifications)(?:_\d+)?\.log$/i.test(name))out.push({path:p,handle:entry,session:path||'.'});
      else if(entry.kind==='directory'&&depth<3&&/^(?:logs?|log[_-].*|build)$/i.test(name))await listDirectory(entry,p,depth+1,out);
    }
    return out;
  }
  function stop(message='Paused — your saved quest progress is kept'){
    if(confirmResolve)confirmResolve(false);
    active=false;cfg.enabled=false;clearTimeout(timer);generation++;status=message;persist();render();
  }
  function confirmAction(message){
    confirming=true;$('#syncConfirmMessage').textContent=message;$('#syncConfirmPanel').hidden=false;render();$('#syncConfirmYes').focus();$('#syncConfirmPanel').scrollIntoView({block:'nearest'});
    return new Promise(resolve=>{confirmResolve=answer=>{confirmResolve=null;confirming=false;$('#syncConfirmPanel').hidden=true;render();resolve(answer);};$('#syncConfirmYes').onclick=()=>confirmResolve?.(true);$('#syncConfirmNo').onclick=()=>confirmResolve?.(false);});
  }
  async function readFile(entry,token){
    let f=await entry.handle.getFile(),v=files.get(entry.path);
    if(v&&v.modified===f.lastModified&&v.offset===f.size)return;
    const prefix=await f.slice(0,256).text();
    // A replaced/truncated file starts a new reader, rather than reusing a byte offset.
    const replaced=v&&(f.size<v.offset||(f.size===v.offset&&v.modified!==f.lastModified)||!prefix.startsWith(v.prefix));
    if(!v||replaced){v={path:entry.path,session:entry.session,offset:0,modified:0,prefix:'',parser:new RaidLogParser.Parser(),decoder:new TextDecoder(),records:[]};files.set(entry.path,v);}
    while(v.offset<f.size){
      if(token!==generation)return;
      const end=Math.min(v.offset+262144,f.size),chunk=await f.slice(v.offset,end).arrayBuffer();
      if(token!==generation)return;
      v.records.push(...v.parser.push(v.decoder.decode(chunk,{stream:true})));v.offset=end;
      await new Promise(resolve=>setTimeout(resolve,0));
    }
    v.modified=f.lastModified;v.prefix=prefix;
  }
  async function scan(){
    if(!root||busy)return;
    busy=true;const token=generation;warning='';progress='Checking your local log folder…';render();
    try{
      if(await root.queryPermission({mode:'read'})!=='granted'){stop('Folder access expired — click Reconnect');root=null;savedFolder=true;return;}
      const entries=await listDirectory(root);if(token!==generation)return;
      const paths=new Set(entries.map(e=>e.path));for(const p of files.keys())if(!paths.has(p))files.delete(p);
      let i=0,unreadable=0;
      for(const entry of entries){
        if(token!==generation)return;
        progress=`Reading local logs · ${++i} / ${entries.length} files`;
        if(i===1||i%8===0)render();
        try{await readFile(entry,token);}catch(e){if(e.name==='NotAllowedError')throw e;unreadable++;}
      }
      if(token!==generation)return;
      const sessions=new Map();for(const v of files.values()){const rows=sessions.get(v.session)??[];rows.push(...v.records);sessions.set(v.session,rows);}
      discovery=RaidLogParser.associate(sessions);lastCheck=Date.now();lastAdded=0;unknown=0;
      if(!entries.length)warning='No application/notification logs found. Choose Tarkov’s Logs folder (or build/Logs), not the launcher logs. Start the game once if the folder is empty.';
      else if(unreadable)warning=`${unreadable} file(s) could not be read, possibly while Tarkov was writing. Ledger will retry on the next check.`;
      if([...files.values()].some(f=>f.parser.skipped))warning+=(warning?' ':'')+'Some incomplete or oversized entries were skipped. Only complete, recognized events are applied.';
      if(active)applyEvents();
      status=active?'Watching quest acceptance, failures and completion':'Folder ready — choose a profile and playthrough start';
    }catch(e){
      if(e.name==='NotAllowedError'||e.name==='SecurityError'){stop('Folder access denied — reconnect to continue');root=null;savedFolder=true;}
      else {warning=e.message||'Could not read the logs. Reconnect and check your folder permissions.';status=active?'Waiting to retry':'Unable to read this folder';}
    }finally{busy=false;progress='';render();if(active){clearTimeout(timer);timer=setTimeout(scan,8000);}}
  }
  function applyEvents(){
    unknown=0;unknownCompletions=0;
    const since=Date.parse(cfg.since),scope=scopeFor(cfg.profile,cfg.since),events=[];
    for(const event of discovery.events){
      if(event.profile!==cfg.profile||event.time<since)continue;
      if(!adapter.questIds.has(event.quest)){unknown++;if(event.kind==='complete')unknownCompletions++;continue;}
      const key=scope+'|'+event.eventKey;if(seen.has(key))continue;
      events.push(event);
    }
    // Acknowledge only after the progress handler succeeds. Failed batches must be retried.
    const detailed=typeof adapter.questEvents==='function',handled=detailed?events:events.filter(e=>e.kind==='complete');
    lastAdded=detailed?adapter.questEvents(handled):adapter.complete(handled.map(e=>e.quest));
    for(const event of handled)seen.add(scope+'|'+event.eventKey);
    const latest=handled.filter(e=>e.kind==='complete').at(-1);if(latest)cfg.lastCompletion={quest:latest.quest,time:latest.time};
    persist();
    if(lastAdded)adapter.notify(`${lastAdded} quest${lastAdded===1?'':'s'} marked complete from your game logs`);
  }
  async function choose(){
    try{
      const picked=await window.showDirectoryPicker({id:'raid-ledger-tarkov-logs',mode:'read'});
      generation++;root=picked;files.clear();discovery={profiles:[],events:[],unattributed:0};savedFolder=false;status='Folder selected';
      try{await dbOperation('put');savedFolder=true;}catch{warning='Chrome could not remember this folder. You can still sync while this page is open.';}
      await scan();
    }catch(e){if(e.name==='AbortError'){status='Folder selection cancelled or blocked by Chrome';}else{status='Folder could not be opened';}warning='If Chrome mentions system files, open the Program Files help below and connect the log-copy folder. Chrome blocks game installs under Program Files. Otherwise, try selecting your Logs folder again in desktop Chrome or Edge.';$('#syncProtectedHelp').open=true;render();}
  }
  async function restore(){
    try{
      const saved=await dbOperation('get');if(!saved){savedFolder=false;render();return;}
      if(await saved.requestPermission({mode:'read'})!=='granted'){warning='Read permission was not granted. Your existing quest progress is unchanged.';render();return;}
      root=saved;generation++;files.clear();await scan();
      if(cfg.enabled&&cfg.profile&&cfg.since&&adapter.currentScope()===scopeFor(cfg.profile,cfg.since)){active=true;status='Watching quest acceptance, failures and completion';await scan();}
    }catch{warning='The saved folder could not be reopened. Choose your Logs folder again.';render();}
  }
  async function start(replay=false){
    const profile=$('#syncProfile').value,since=$('#syncSince').value;
    if(!profile||!since||!Number.isFinite(Date.parse(since))||!root)return false;
    const scope=scopeFor(profile,since);
    const switching=adapter.currentScope()&&adapter.currentScope()!==scope;
    if((switching||replay)&&!await confirmAction([switching?'Switch to a separate progress set for this profile and playthrough date? Your current progress is saved and can be restored by selecting its previous profile and date.':'',replay?'Re-reading this period can restore completed quests you manually unchecked.':''].filter(Boolean).join(' ')))return false;
    if(!await adapter.selectScope(scope))return false;
    if(cfg.profile!==profile||cfg.since!==since)delete cfg.lastCompletion;
    cfg.profile=profile;cfg.since=since;
    if(replay){const prefix=scope+'|';seen=new Set([...seen].filter(k=>!k.startsWith(prefix)));}
    active=true;cfg.enabled=true;status='Watching quest acceptance, failures and completion';persist();await scan();return true;
  }
  async function includeHistory(){
    const profile=$('#syncProfile').value,p=discovery.profiles.find(p=>p.key===profile);
    if(!p||!Number.isFinite(p.first)||busy||confirming)return;
    const previous=$('#syncSince').value;$('#syncSince').value=localDate(p.first);render();
    try{if(!await start(true))$('#syncSince').value=previous;}catch(e){$('#syncSince').value=previous;warning=e.message||'Earlier history could not be applied. Your previous progress set is kept.';}finally{render();}
  }
  function show(){render();$('#syncDialog').showModal();}
  async function mount(options){
    if(initialized)return;initialized=true;adapter=options;supported=typeof window.showDirectoryPicker==='function';
    try{const saved=JSON.parse(localStorage.getItem(CFG)||'null');if(saved&&typeof saved==='object'){cfg.profile=typeof saved.profile==='string'?saved.profile:'';cfg.since=typeof saved.since==='string'&&Number.isFinite(Date.parse(saved.since))?saved.since:cfg.since;cfg.enabled=!!saved.enabled;if(/^[a-f0-9]{24}$/.test(saved.lastCompletion?.quest)&&Number.isFinite(saved.lastCompletion?.time))cfg.lastCompletion={quest:saved.lastCompletion.quest,time:saved.lastCompletion.time};seen=new Set(Array.isArray(saved.seen)?saved.seen.filter(s=>typeof s==='string').slice(-20000):[]);}}catch{}
    $('#syncSince').value=cfg.since;
    $('#syncOpen').onclick=$('#syncFooterOpen').onclick=show;$('#syncClose').onclick=()=>$('#syncDialog').close();
    $('#syncDialog').addEventListener('close',()=>confirmResolve?.(false));
    $('#syncChoose').onclick=choose;$('#syncRestore').onclick=restore;$('#syncStart').onclick=()=>start();$('#syncStop').onclick=()=>stop();$('#syncCheck').onclick=scan;$('#syncHistory').onclick=()=>start(true);
    $('#syncForget').onclick=async()=>{stop('Disconnected — your saved quest progress is kept');root=null;savedFolder=false;files.clear();discovery={profiles:[],events:[],unattributed:0};try{await dbOperation('delete');}catch{}render();};
    $('#syncProfile').onchange=()=>{render();};$('#syncSince').onchange=render;
    $('#syncIncludeHistory').onclick=includeHistory;
    $('#syncFirstLog').onclick=()=>{const p=discovery.profiles.find(p=>p.key===$('#syncProfile').value);if(p){$('#syncSince').value=localDate(p.first);render();}};
    document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&active&&!busy)scan();});
    render();
    if(!supported)return;
    try{const saved=await dbOperation('get');savedFolder=!!saved;
      if(saved&&await saved.queryPermission({mode:'read'})==='granted'){
        root=saved;active=cfg.enabled&&adapter.currentScope()===scopeFor(cfg.profile,cfg.since);await scan();
      }else if(saved)status='Reconnect to allow access to your saved Logs folder';
    }catch{warning='Saved folder connection is unavailable. You can select the folder again.';}
    render();
  }
  window.GameLogSync={mount};
})();
