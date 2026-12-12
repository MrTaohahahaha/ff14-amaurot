/* Nearby conversation and sparse ambient remarks. All prose is locally authored. */
(() => {
 'use strict';
 const T=THREE,TOPICS=[['casual','随便聊聊'],['city','谈谈这座城'],['past','往昔的事'],['azem','阿谢姆与水晶']];
 window.createCityDialogue=function({city,player,camera,container,button,ambientToggle,onInteract=()=>{},lineClear=()=>true,enabled=()=>true,underwater=()=>false}){
  const data=CityDialogueData,counts=new Map(),recent=[],projected=new T.Vector3(),eye=new T.Vector3(),head=new T.Vector3();
  let current=null,nearest=null,scanAge=1,ambientAge=12,elapsed=0,open=false,ambient=true,disposed=false,spoken=0;
  const records=city.crowd.map((npc,i)=>({npc,index:i,emet:false}));records.push({npc:city.special,index:0,emet:true});
  const element=(tag,cls,text)=>{const e=document.createElement(tag);e.className=cls;if(text)e.textContent=text;return e;};
  container.className='dialogue-layer';
  const bubble=element('div','npc-speech'),bubbleName=element('strong','npc-speaker'),bubbleText=element('span','npc-speech-text');bubble.append(bubbleName,bubbleText);bubble.hidden=true;
  const panel=element('section','conversation-panel'),close=element('button','conversation-close','×'),name=element('strong','conversation-name'),text=element('p','conversation-text'),choices=element('div','conversation-topics');
  panel.setAttribute('aria-label','近距离交谈');panel.setAttribute('aria-live','polite');close.type='button';close.setAttribute('aria-label','结束交谈');panel.append(close,name,text,choices);panel.hidden=true;container.append(bubble,panel);
  function category(record){const p=record.npc.actor.root.position;return p.x< -620?'rhetoric':Math.hypot(p.x+384,p.z-276)<115?'architect':'everyday';}
  function displayName(record){return record.emet?'爱梅特赛尔克':({architect:'古代市民 · 构想记录员',rhetoric:'古代市民 · 讨论者',everyday:'古代市民'})[category(record)];}
  function headPosition(record,out){out.copy(record.npc.actor.root.position);out.y+=record.emet?2.1:5.25;return out;}
  function nearby(record){const p=record.npc.actor.root.position,limit=record.emet?6:9;return record.npc.actor.root.visible&&Math.abs(p.y-player.position.y)<3&&Math.hypot(p.x-player.position.x,p.z-player.position.z)<limit;}
  function seen(record){eye.copy(player.position);eye.y+=Math.max(.7,city.cameraTargetHeight);headPosition(record,head);head.y-=record.emet?.6:2;return lineClear(eye,head);}
  function choose(record,topic){const family=record.emet?'emet':'ancient',key=family+':'+topic,lines=data[family][topic]||data[family][record.emet?'casual':'everyday'];let index=counts.has(key)?counts.get(key):(record.index*3)%lines.length;let line=lines[index%lines.length];for(let i=0;i<lines.length&&recent.includes(line);i++){index++;line=lines[index%lines.length];}counts.set(key,index+1);recent.push(line);if(recent.length>8)recent.shift();return line;}
  function hold(record,seconds){if(record.emet)city.holdEmet?.(seconds);else record.npc.dialogueHold=Math.max(record.npc.dialogueHold||0,seconds);}
  function closeConversation(){open=false;panel.hidden=true;current=null;bubble.hidden=true;}
  function speak(record,topic,{conversation=false}={}){
   if(disposed)return false;const line=choose(record,topic);current={record,line,topic,until:elapsed+(conversation?60:Math.max(7,line.length*.13)),lastVisible:true};spoken++;hold(record,conversation?9:3);
   bubbleName.textContent=displayName(record);bubbleText.textContent=line;bubble.hidden=conversation;
   if(conversation){open=true;panel.hidden=false;name.textContent=displayName(record);text.textContent=line;choices.replaceChildren();
    const topics=record.emet?TOPICS:[[category(record),'再聊几句']];for(const [id,label]of topics){const b=element('button','',label);b.type='button';b.onclick=()=>{onInteract();speak(record,id,{conversation:true});};choices.append(b);}
   }return true;
  }
  function talk(){if(!enabled())return false;scan();if(!nearest)return false;onInteract();const record=nearest;speak(record,record.emet?(open?'casual':'greeting'):category(record),{conversation:true});return true;}
  function scan(){nearest=null;let best=Infinity;for(const record of records){if(!nearby(record)||!seen(record))continue;const distance=record.npc.actor.root.position.distanceTo(player.position);if(distance<best){best=distance;nearest=record;}}button.disabled=!nearest||!enabled();button.textContent=nearest?'交谈 / F · '+(nearest.emet?'爱梅特':'古代市民'):'交谈 / F';}
  close.onclick=()=>{onInteract();closeConversation();};button.onclick=talk;
  if(ambientToggle){ambientToggle.checked=true;ambientToggle.onchange=()=>{ambient=ambientToggle.checked;if(!ambient&&!open){current=null;bubble.hidden=true;}};}
  function update(dt,{moving=false,busy=false}={}){
   if(disposed)return;elapsed+=dt;scanAge+=dt;ambientAge-=dt;
   if(scanAge>=.2){scanAge=0;scan();if(current)current.lastVisible=nearby(current.record)&&seen(current.record);}
   if(busy||!enabled()){if(open)closeConversation();bubble.hidden=true;return;}
   if(current&&(elapsed>current.until||!current.lastVisible||(open&&moving)))closeConversation();
   if(!current&&ambient&&ambientAge<=0&&nearest&&!moving&&(!nearest.emet||!city.special.ambientDirected)&&!city.special.ambientSpeaking&&!city.special.ambientHold&&!nearest.npc.ambientHold){const record=nearest,topic=record.emet?(record.npc.state==='sit'?'sit':underwater()?'night':'casual'):underwater()&&spoken%3===0?'night':category(record);speak(record,topic);ambientAge=35+(spoken%5)*4;}
   if(current&&!open){headPosition(current.record,projected);projected.project(camera);const visible=projected.z>=-1&&projected.z<=1&&Math.abs(projected.x)<1&&Math.abs(projected.y)<1; bubble.hidden=!visible;if(visible){bubble.style.left=((projected.x*.5+.5)*innerWidth)+'px';bubble.style.top=((-projected.y*.5+.5)*innerHeight)+'px';}}
   if(open&&current)hold(current.record,1);
  }
  return {update,talk,close:closeConversation,isOpen:()=>open,isSpeaking:()=>open||!!current&&!bubble.hidden,event(type){scan();const record=records[records.length-1];return speak(record,type==='summon'?'summoned':'found');},
   diagnostics(){return {open,ambient,spoken,nearby:nearest?displayName(nearest):null,current:current?{speaker:displayName(current.record),text:current.line,topic:current.topic}:null,counts:{ancient:Object.values(data.ancient).flat().length,emet:Object.values(data.emet).flat().length}};},
   dispose(){disposed=true;container.replaceChildren();}
  };
 };
})();
