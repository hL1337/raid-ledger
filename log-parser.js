/* An independent reader for EFT's timestamped application/notification logs.
   Event format reference: github.com/the-hideout/TarkovMonitor (GameWatcher.cs).
   No game process access, requests to the game service, or raw log uploads. */
(function(root){
  'use strict';
  const header=/^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2}\.\d{3})(?: ([+-]\d{2}:\d{2}))?\|/;
  function modeName(raw){const m=String(raw).toLowerCase();if(['pve'].includes(m))return 'pve';if(['regular','pvp'].includes(m))return 'regular';if(['pvpseason','seasonal','szn'].includes(m))return 'seasonal';return 'unknown';}
  function stamp(line){const m=header.exec(line);if(!m)return null;const time=Date.parse(`${m[1]}T${m[2]}${m[3]??''}`);return Number.isFinite(time)?time:null;}
  class Parser{
    constructor(){this.pending='';this.current=null;this.skipped=0;}
    push(chunk){
      this.pending+=chunk;const out=[];let end;
      while((end=this.pending.indexOf('\n'))!==-1){const line=this.pending.slice(0,end).replace(/\r$/,'');this.pending=this.pending.slice(end+1);this.line(line,out);}
      // A complete JSON object may end at EOF without a trailing newline.
      if(this.current&&this.pending&&!header.test(this.pending)){const parsed=this.json(this.current.body+this.pending);if(parsed.complete){this.emit(parsed.value,this.current,out);this.current=null;this.pending='';}}
      if(!this.current&&header.test(this.pending)&&this.pending.includes('Got notification | ChatMessageReceived')){const at=this.pending.indexOf('{');if(at!==-1){const parsed=this.json(this.pending.slice(at));if(parsed.complete){this.emit(parsed.value,{time:stamp(this.pending)},out);this.pending='';}}}
      if(this.pending.length>1048576){this.skipped++;this.pending=this.pending.slice(-256);this.current=null;}
      return out;
    }
    line(line,out){
      const time=stamp(line);
      if(time!==null){
        if(this.current)this.skipped++;
        this.current=null;
        const mode=/\bSession mode:\s*([^\s|]+)/i.exec(line);
        if(mode){out.push({kind:'mode',time,mode:modeName(mode[1])});return;}
        const profile=/\b(?:SelectProfile|SelectedProfile|PrepareSelectedProfileLocally|CompleteSelectedProfile) ProfileId:([a-f0-9]{24})\b/i.exec(line);
        if(profile){out.push({kind:'profile',time,profile:profile[1].toLowerCase()});return;}
        if(line.includes('Got notification | ChatMessageReceived')){
          this.current={time,body:''};const at=line.indexOf('{');if(at!==-1)this.current.body=line.slice(at)+'\n';
          const parsed=this.json(this.current.body);if(parsed.complete){this.emit(parsed.value,this.current,out);this.current=null;}
        }
        return;
      }
      if(!this.current)return;
      this.current.body+=line+'\n';
      if(this.current.body.length>1048576){this.skipped++;this.current=null;return;}
      const parsed=this.json(this.current.body);if(parsed.complete){this.emit(parsed.value,this.current,out);this.current=null;}
    }
    json(text){try{return {complete:true,value:JSON.parse(text)};}catch{return {complete:false};}}
    emit(value,current,out){
      const m=value?.message;
      const kind={10:'start',11:'fail',12:'complete'}[Number(m?.type)];
      if(!kind||typeof m?.templateId!=='string')return;
      const id=/^([a-f0-9]{24})(?:\s|$)/i.exec(m.templateId);if(!id)return;
      out.push({kind,time:current.time,quest:id[1].toLowerCase()});
    }
  }
  function associate(sessions){
    const profiles=new Map(),events=[];let unattributed=0;
    for(const [session,records] of sessions){
      let mode='unknown',profile=null;
      const order={mode:0,profile:1,start:2,fail:3,complete:4};
      for(const r of [...records].sort((a,b)=>a.time-b.time||order[a.kind]-order[b.kind])){
        if(r.kind==='mode'){profile=null;mode=r.mode;continue;}
        if(r.kind==='profile'){
          profile=r.profile;const key=mode+':'+profile;
          const p=profiles.get(key)??{key,id:profile,mode,first:r.time,last:r.time};p.first=Math.min(p.first,r.time);p.last=Math.max(p.last,r.time);profiles.set(key,p);continue;
        }
        if(!profile){unattributed++;continue;}
        const key=mode+':'+profile;
        // Duplicated rotated logs do not create multiple completion events.
        events.push({...r,profile:key,eventKey:`${key}|${r.time}|${r.quest}${r.kind==='complete'?'':'|'+r.kind}`});
      }
    }
    const unique=new Map(events.map(e=>[e.eventKey,e]));
    return {profiles:[...profiles.values()].sort((a,b)=>b.last-a.last),events:[...unique.values()].sort((a,b)=>a.time-b.time),unattributed};
  }
  function history(events,profile,since){
    const time=typeof since==='number'?since:Date.parse(since),out={validSince:Number.isFinite(time),completions:0,accepted:0,earlierCompletions:0,earlierAccepted:0,first:null,last:null};
    for(const e of events){if(e.profile!==profile||!Number.isFinite(e.time))continue;out.first=out.first===null?e.time:Math.min(out.first,e.time);out.last=out.last===null?e.time:Math.max(out.last,e.time);if(!out.validSince)continue;const earlier=e.time<time;if(e.kind==='complete')out[earlier?'earlierCompletions':'completions']++;if(e.kind==='start')out[earlier?'earlierAccepted':'accepted']++;}
    return out;
  }
  const api={Parser,associate,modeName,history};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.RaidLogParser=api;
})(typeof window!=='undefined'?window:this);
