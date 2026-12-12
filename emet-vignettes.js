/* Authored ambient scenes. Native walking and city routes remain autonomous. */
(() => {
 'use strict';
 const T=THREE,stableStates=['walk','look','sit'];
 const smooth=(a,b,x)=>{const t=T.MathUtils.clamp((x-a)/(b-a),0,1);return t*t*(3-2*t);};
 window.createEmetVignettes=function({scene,city,camera,container=document.body,lineClear=()=>true,enabled=()=>true,pauseReason=()=>null,ambientEnabled=()=>true,random=Math.random,data=window.EmetVignetteData,storage,snap=null}={}){
  if(!data?.tales||!data?.remarks)throw Error('爱梅的日常独白资料未加载');
  const tales=data.tales,remarks=data.remarks,npc=city.special,actor=npc.actor,root=new T.Group();root.name='EmetCreationVignettes';root.visible=false;scene.add(root);
  const gallery=createEmetConstructs({root}),constructs=gallery.groups,materials=gallery.materials,geometries=gallery.geometries;
  const pose=new Map(),observer=new T.Vector3(),head=new T.Vector3(),projected=new T.Vector3(),local=new T.Vector3(),events=[];
  const usedTales=new Set(),usedRemarks=new Set(),recentConstructs=[],recentRemarks=[];
  const defaults={remarksEnabled:true,creationsEnabled:true,remarkInterval:14,creationInterval:24},storageKey='amaurot.emet-interaction.v1';
  function normalize(value,base=defaults){const result={...base};if(!value||typeof value!=='object')return result;for(const key of ['remarksEnabled','creationsEnabled'])if(typeof value[key]==='boolean')result[key]=value[key];for(const [key,min,max]of [['remarkInterval',5,120],['creationInterval',8,180]])if(typeof value[key]==='number'&&Number.isFinite(value[key]))result[key]=T.MathUtils.clamp(Math.round(value[key]),min,max);return result;}
  let settings={...defaults};try{storage=storage??window.localStorage;settings=normalize(JSON.parse(storage?.getItem(storageKey)||'null'));}catch{}
  let age=0,creationIn=6,remarkIn=3,active=null,speech=null,disposed=false,spoken=0,completed=0,cancelled=0,creationCompleted=0,remarkCompleted=0;
  npc.ambientDirected=true;
  const bubble=document.createElement('div');bubble.id='emet-soliloquy';bubble.className='emet-soliloquy';bubble.hidden=true;bubble.setAttribute('role','status');bubble.setAttribute('aria-live','polite');
  const speaker=document.createElement('strong'),words=document.createElement('span');speaker.textContent='爱梅特赛尔克 · 自言自语';bubble.append(speaker,words);container.appendChild(bubble);
  const haloMaterial=new T.MeshBasicMaterial({color:0x70b9c1,transparent:true,opacity:0,depthWrite:false,toneMapped:false,side:T.DoubleSide}),haloGeometry=new T.RingGeometry(.29,.32,40),halo=new T.Mesh(haloGeometry,haloMaterial);halo.rotation.x=-Math.PI/2;root.add(halo);materials.push(haloMaterial);geometries.push(haloGeometry);
  const particlePositions=new Float32Array(36*3),particleGeometry=new T.BufferGeometry();particleGeometry.setAttribute('position',new T.BufferAttribute(particlePositions,3));geometries.push(particleGeometry);
  const particleMaterial=new T.PointsMaterial({color:0xcce8de,size:.032,transparent:true,opacity:0,depthWrite:false,toneMapped:false});materials.push(particleMaterial);const particles=new T.Points(particleGeometry,particleMaterial);particles.frustumCulled=false;root.add(particles);
  const roll=()=>T.MathUtils.clamp(Number(random())||0,0,.9999999),between=(a,b)=>a+roll()*(b-a);
  const waitFor=kind=>kind==='creation'?settings.creationInterval:between(settings.remarkInterval*.75,settings.remarkInterval*1.25);
  if(!settings.creationsEnabled)creationIn=0;else if(settings.creationInterval!==defaults.creationInterval)creationIn=waitFor('creation');
  if(!settings.remarksEnabled)remarkIn=0;else if(settings.remarkInterval!==defaults.remarkInterval)remarkIn=waitFor('remark');
  const record=(name,extra={})=>{events.push({name,at:age,...extra});if(events.length>64)events.shift();};
  function choose(items,used,recent,key,limit){
   if(!items.length)return null;
   let available=items.filter(item=>!used.has(item.id));
   if(!available.length){for(const item of items)used.delete(item.id);available=items;}
   // Prefer unused scripts; bridge the end of a cycle rather than immediately
   // repeating the same creation. Recent objects and topics get a longer rest.
   const last=recent[recent.length-1];let different=available.filter(item=>key(item)!==last);
   if(!different.length)different=items.filter(item=>key(item)!==last);
   if(different.length)available=different;
   const fresh=available.filter(item=>!recent.includes(key(item)));if(fresh.length)available=fresh;
   const selected=available[Math.floor(roll()*available.length)];used.add(selected.id);recent.push(key(selected));if(recent.length>limit)recent.shift();return selected;
  }
  function restorePose(){for(const [bone,quaternion]of pose)bone.quaternion.copy(quaternion);pose.clear();}
  function offset(name,x,y,z){const bone=actor.bonesByName.get(name);if(!bone)return;pose.set(bone,bone.quaternion.clone());bone.rotateX(x);bone.rotateY(y);bone.rotateZ(z);}
  function resetVisual(){root.visible=false;for(const g of constructs.values())g.visible=false;restorePose();npc.ambientHold=false;}
  function finishCreation(reason){
   if(!active)return;const previous=active;active=null;snap?.cancel();resetVisual();
   if(speech?.source==='creation')finishSpeech(reason);
   if(npc.state===previous.state)actor.play(npc.state==='sit'?'ground_rest':npc.state==='walk'?'walk':'idle',{fade:.2});
   creationIn=settings.creationsEnabled?waitFor('creation'):0;
   if(reason==='complete'){completed++;creationCompleted++;}else cancelled++;
   record(reason,{id:previous.entry.id,kind:'creation',construct:previous.entry.construct});
  }
  function finishSpeech(reason,preserveTimer=false){
   if(!speech)return;const previous=speech;speech=null;bubble.hidden=true;words.textContent='';npc.ambientSpeaking=false;
   if(!preserveTimer&&previous.source!=='creation')remarkIn=settings.remarksEnabled?waitFor('remark'):0;
   if(reason==='complete'){completed++;remarkCompleted++;}else cancelled++;
   record(reason,{id:previous.entry.id,kind:'remark',source:previous.source});
  }
  function cancel(reason='interrupted'){finishCreation(reason);finishSpeech(reason);}
  function startCreation(){
   const entry=choose(tales,usedTales,recentConstructs,t=>t.construct,2);if(!entry)return false;
   // A creation owns its matching lines. Pause ordinary remarks without
   // replacing their pending wait, and keep a single caption throughout.
   finishSpeech('creation-priority',true);
   active={kind:'creation',entry,time:0,duration:18,line:-1,state:npc.state,position:actor.root.position.clone(),thinking:false};npc.ambientHold=true;
   const lines=entry.lines.slice(0,3);if(lines.length){speech={kind:'remark',source:'creation',entry:{...entry,lines},time:0,duration:active.duration,line:-1,state:npc.state,narration:true};npc.ambientSpeaking=true;record('start',{id:entry.id,kind:'remark',source:'creation',state:npc.state});}
   actor.play(npc.state==='sit'?'ground_rest':'idle',{fade:.2});snap?.start();record('start',{id:entry.id,kind:'creation',construct:entry.construct,state:npc.state});return true;
  }
  function startSpeech(){
   const entry=choose(remarks.filter(r=>r.states.includes(npc.state)),usedRemarks,recentRemarks,r=>r.id,8);if(!entry)return false;
   speech={kind:'remark',source:'ambient',entry,time:0,duration:T.MathUtils.clamp(2.8+entry.lines[0].length*.085,5.2,8),line:-1,state:npc.state,narration:false};npc.ambientSpeaking=true;
   record('start',{id:entry.id,kind:'remark',source:'ambient',state:npc.state});return true;
  }
  function getSettings(){return {...settings};}
  function getCreationStatus(){
   if(!settings.creationsEnabled)return {phase:'disabled',remaining:null,reason:'已关闭造物'};
   if(active)return {phase:'performing',remaining:Math.max(0,active.duration-active.time),reason:'正在造物'};
   if(!enabled()||npc.dialogueHold>0)return {phase:'paused',remaining:creationIn,reason:pauseReason()||'正在交谈'};
   if(snap&&!snap.isReady())return {phase:snap.getLoadError?.()?'error':'loading',remaining:creationIn,reason:snap.getLoadError?.()?'响指动作加载失败，请刷新重试':'正在准备响指动作'};
   if(!tales.length)return {phase:'unavailable',remaining:null,reason:'造物内容未加载'};
   if(creationIn>0)return {phase:'waiting',remaining:creationIn,reason:'下一次造物'};
   if(!stableStates.includes(npc.state))return {phase:'transition',remaining:null,reason:npc.state==='sitting_down'?'正在坐稳，随后造物':npc.state==='rise'?'正在起身，随后造物':'等待当前动作结束'};
   return {phase:'waiting',remaining:0,reason:'即将造物'};
  }
  function setSettings(patch){
   if(disposed)return getSettings();const previous=settings;settings=normalize(patch,previous);
   if(!settings.remarksEnabled){if(speech?.source!=='creation')finishSpeech('disabled');remarkIn=0;}
   else if(!previous.remarksEnabled||settings.remarkInterval!==previous.remarkInterval)remarkIn=waitFor('remark');
   if(!settings.creationsEnabled){finishCreation('disabled');creationIn=0;}
   else if(!previous.creationsEnabled||settings.creationInterval!==previous.creationInterval)creationIn=waitFor('creation');
   try{storage?.setItem(storageKey,JSON.stringify(settings));}catch{}
   return getSettings();
  }
  function beforeUpdate(dt,motion={}){
   if(disposed)return;restorePose();snap?.beforeUpdate();dt=Math.max(0,dt);observer.copy(motion.observerPosition||camera.position);age+=dt;
   if(!enabled()||npc.dialogueHold>0){cancel('interrupted');return;}
   if(settings.creationsEnabled&&!active){creationIn=Math.max(0,creationIn-dt);if(creationIn<=1e-6)creationIn=0;}
   if(settings.remarksEnabled&&!speech&&!active)remarkIn=Math.max(0,remarkIn-dt);
   if(active){
    if(!stableStates.includes(npc.state)||npc.state!==active.state||actor.root.position.distanceToSquared(active.position)>.01)finishCreation('interrupted');
    else{
     active.time+=dt;
     if(active.time+1e-6>=active.duration)finishCreation('complete');
    }
    if(active){
     if(active.time>=4&&active.time<12.5&&!active.thinking&&npc.state!=='sit'&&actor.hasClip('think')){actor.play('think',{fade:.5});active.thinking=true;}
     if(active.time>=12.5&&active.thinking){actor.play('idle',{fade:.45});active.thinking=false;}
    }
   }
   if(speech){if(!stableStates.includes(npc.state))finishSpeech('interrupted');else if(speech.source==='creation'){speech.time=active?.time??speech.duration;}else{speech.time+=dt;if(speech.time>=speech.duration)finishSpeech('complete');}}
   // A journey may last minutes. Pause it in place when due, keeping its path,
   // goal and state intact so the city resumes the same walk after the vignette.
   if(!active&&settings.creationsEnabled&&creationIn<=0&&tales.length&&(!snap||snap.isReady())&&stableStates.includes(npc.state))startCreation();
   if(!active&&!speech&&settings.remarksEnabled&&remarkIn<=0&&stableStates.includes(npc.state))startSpeech();
  }
  function afterUpdate(){
   if(disposed||!active&&!speech)return;
   const sit=npc.state==='sit',near=actor.root.position.distanceToSquared(observer)<100*100;
   if(active){
    const t=active.time,entry=active.entry;
    snap?.update(t);
    const contact=snap?.contactTime??.4,group=constructs.get(entry.construct),make=smooth(contact,contact+1.8,t),unmake=smooth(12.5,16.8,t),visibility=make*(1-unmake);
    root.visible=near;for(const [id,g]of constructs)g.visible=id===entry.construct&&visibility>.001;
    const gesture=(1-smooth(2.8,4,t))*smooth(0,.8,t)+(1-smooth(16.2,17.4,t))*smooth(12.6,13.4,t);
    if(gesture>0&&(!snap||t>snap.duration)){offset('j_ude_a_r',-.12*gesture,0,-.2*gesture);offset('j_ude_b_r',-.32*gesture,.08*gesture,0);offset('j_te_r',.15*gesture,0,.16*gesture);}
    offset('j_kao',.055*Math.sin(t*.7),-.045*Math.sin(t*.35),0);
    root.position.copy(actor.root.position);root.rotation.y=actor.root.rotation.y;
    group.position.set(.72,(sit?.7:1.25)+Math.sin(t*1.4)*.025,.7);group.rotation.y=t*.25;group.scale.setScalar(Math.max(.001,visibility*.68));gallery.animate(entry.construct,t);
    if(['bird','butterfly','fish'].includes(entry.construct)){const flight=smooth(3,5,t)*(1-unmake);group.position.x+=Math.sin((t-3)*.8)*.15*flight;group.position.y+=.12*flight;group.position.z+=.12*flight;group.rotation.y=Math.sin(t*.8)*.4;}
    for(const mat of materials)mat.opacity=.8*visibility;halo.position.copy(group.position);halo.position.y-=.22;halo.scale.setScalar(.48+Math.sin(t*.8)*.04);haloMaterial.opacity=.22*visibility;
    const burst=(1-smooth(2,3.5,t))*make+Math.sin(unmake*Math.PI);particleMaterial.opacity=Math.min(.75,burst*.75);
    for(let i=0;i<36;i++){const a=i*2.399963+t*.4,r=(.18+(i%7)/7*.3+unmake*.55)*.68;particlePositions[i*3]=group.position.x+Math.cos(a)*r;particlePositions[i*3+1]=group.position.y+Math.sin(i*1.3+t)*.17+unmake*.2;particlePositions[i*3+2]=group.position.z+Math.sin(a)*r;}particleGeometry.attributes.position.needsUpdate=true;
   }
   if(!speech){bubble.hidden=true;return;}
   const line=speech.narration?Math.min(speech.entry.lines.length-1,speech.time+1e-6<5.6?0:speech.time+1e-6<12?1:2):0;
   if(line!==speech.line){speech.line=line;words.textContent=speech.entry.lines[line];spoken++;record('line',{id:speech.entry.id,kind:'remark',source:speech.source,index:line});}
   head.copy(actor.root.position);head.y+=sit?1.5:2.25;projected.copy(head).project(camera);const onscreen=projected.z>=-1&&projected.z<=1&&Math.abs(projected.x)<.88&&Math.abs(projected.y)<.88;
   local.copy(actor.root.position);local.y+=sit?.8:1.5;
   bubble.hidden=(speech.source!=='creation'&&!settings.remarksEnabled)||!near||observer.distanceToSquared(local)>30*30||!onscreen||!ambientEnabled()||!enabled()||!lineClear(camera.position,local);
   if(!bubble.hidden){bubble.style.left=((projected.x*.5+.5)*innerWidth)+'px';bubble.style.top=((-projected.y*.5+.5)*innerHeight)+'px';}
  }
  const describe=part=>part?{kind:part.kind,source:part.source,narration:!!part.narration,id:part.entry.id,construct:part.entry.construct,name:part.entry.name,time:part.time,duration:part.duration,state:part.state,line:part.line,lines:[...part.entry.lines]}:null;
  const api={beforeUpdate,afterUpdate,cancel,isActive:()=>!!active||!!speech,getSettings,getCreationStatus,setSettings,resetSettings:()=>setSettings(defaults),
   diagnostics(){return {active:describe(active||speech),creation:describe(active),speech:describe(speech),settings:getSettings(),nextIn:creationIn,creationIn,remarkIn,completed,creationCompleted,remarkCompleted,cancelled,spoken,content:{constructs:new Set(tales.map(t=>t.construct)).size,creations:tales.length,remarks:remarks.length,lines:tales.reduce((n,t)=>n+t.lines.length,0)+remarks.reduce((n,r)=>n+r.lines.length,0)},visible:root.visible,bubbleVisible:!bubble.hidden,observer:observer.toArray(),extraLights:0,events:events.map(e=>({...e})),disposed};},
   dispose(){if(disposed)return;cancel('disposed');disposed=true;resetVisual();npc.ambientDirected=false;root.removeFromParent();bubble.remove();for(const g of new Set(geometries))g.dispose();for(const m of new Set(materials))m.dispose();city.setEmetVignettes(null);}
  };city.setEmetVignettes(api);return api;
 };
})();
