/* Original local characters and clips; city behaviour below is authored for this project. */
(() => {
 const T=THREE;
 window.createCityCharacters=async function({scene,renderer,player,groundAt,spawn,lineClear}){
  const catalog=await fetch('assets/characters/avatars/catalog.json').then(r=>{if(!r.ok)throw Error('人物目录加载失败');return r.json();});
  let saved={},colors={};try{saved=JSON.parse(localStorage.getItem('amaurot-avatar-v1')||'{}')||{};colors=JSON.parse(localStorage.getItem('amaurot-colors-v1')||'{}')||{};}catch{}
  const person=catalog.people.find(p=>p.race===(saved.race||catalog.defaultRace)&&p.gender===(saved.gender||catalog.defaultGender))||catalog.people.find(p=>p.race===catalog.defaultRace&&p.gender===catalog.defaultGender);
  const initialOutfit=catalog.outfits.some(o=>o.id===saved.outfit)?saved.outfit:catalog.defaultOutfit;
  const [initialPr,er,ar,nav,placementsData]=await Promise.all([
   CharacterRuntime.load(person.baseURL,renderer),CharacterRuntime.load('assets/characters/emet/',renderer),
   CharacterRuntime.load('assets/characters/ancient/',renderer),
   fetch('assets/characters/city-paths.json').then(r=>{if(!r.ok)throw Error('城市步行路线缺失');return r.json();}),
   fetch('assets/characters/ancient/placements.json').then(r=>{if(!r.ok)throw Error('古代人位置数据缺失');return r.json();})
  ]);
  let pr=initialPr,avatar=CharacterRuntime.create(pr,{outfit:initialOutfit});for(const o of player.children)o.visible=false;player.add(avatar.root);avatar.play('idle');avatar.setAppearance?.(colors);
  const nodes=nav.nodes.map(p=>new T.Vector3(...p)),edges=nav.edges;
  const emetNav=nav.emetNav||nav,emetNodes=emetNav.nodes.map(p=>new T.Vector3(...p)),emetEdges=emetNav.edges,emetCells=new Map();
  for(let i=0;i<emetNodes.length;i++){const p=emetNodes[i],key=Math.floor(p.x/20)+','+Math.floor(p.z/20);if(!emetCells.has(key))emetCells.set(key,[]);emetCells.get(key).push(i);}
  if(!nodes.length)throw Error('城市步行路线为空');
  const nearest=p=>{let best=0,d=Infinity;nodes.forEach((n,i)=>{const q=n.distanceToSquared(p);if(q<d){best=i;d=q;}});return best;};
  let seed=818;function random(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;}
  function route(start,end,specialGraph=false){const routeNodes=specialGraph?emetNodes:nodes,routeEdges=specialGraph?emetEdges:edges,prev=new Int32Array(routeNodes.length);prev.fill(-1);const q=[start];prev[start]=start;for(let i=0;i<q.length&&prev[end]<0;i++)for(const n of routeEdges[q[i]]||[])if(prev[n]<0){prev[n]=q[i];q.push(n);}if(prev[end]<0)return [];const out=[];for(let n=end;n!==start;n=prev[n])out.push(n);return out.reverse();}
  const testA=new T.Vector3(),testB=new T.Vector3();
  function clear(a,b,height,sideX=0,sideZ=0){if(!lineClear)return true;testA.set(a.x+sideX,a.y+height,a.z+sideZ);testB.set(b.x+sideX,b.y+height,b.z+sideZ);return lineClear(testA,testB);}
  // Reconnect summoned Emet only by a supported, unobstructed walking corridor.
  function walkable(a,b,connector=false){const dx=b.x-a.x,dz=b.z-a.z,length=Math.hypot(dx,dz);if(length<.015)return Math.abs(a.y-b.y)<.1;if(connector&&(!lineClear||length>12))return false;
   const count=Math.max(1,Math.ceil(length/.3)),sx=-dz/length*.48,sz=dx/length*.48;let previous=a.clone();
   for(let i=1;i<=count;i++){const t=i/count,x=a.x+dx*t,z=a.z+dz*t,y=groundAt(x,z,previous.y+.7);if(y===null||Math.abs(y-previous.y)>.701)return false;const next=new T.Vector3(x,y,z);
    if(connector&&lineClear){testA.set(x,y+.12,z);testB.set(x,y+2.1,z);if(!lineClear(testA,testB))return false;}
    for(const side of [-1,0,1]){const floor=groundAt(x+sx*side,z+sz*side,y+.7);if(floor===null||Math.abs(floor-y)>.7)return false;for(const h of [.8,1.3,1.95])if(!clear(previous,next,h,sx*side,sz*side))return false;}
    previous=next;
   }return Math.abs(previous.y-b.y)<.2;
  }
  function connection(point){const candidates=[];for(let x=Math.floor((point.x-12)/20);x<=Math.floor((point.x+12)/20);x++)for(let z=Math.floor((point.z-12)/20);z<=Math.floor((point.z+12)/20);z++)for(const index of emetCells.get(x+','+z)||[]){const d=emetNodes[index].distanceToSquared(point);if(d<=144)candidates.push({index,d});}candidates.sort((a,b)=>a.d-b.d);for(const c of candidates)if(walkable(point,emetNodes[c.index],true))return c.index;return null;}
  function actor(resource,point,options={}){const a=CharacterRuntime.create(resource,options);a.root.position.copy(point);scene.add(a.root);a.play('idle');return a;}
  function arrive(npc){
   if(npc===special){npc.navNode=npc.goal;if(npc.destination){npc.currentDistrict=npc.destination.district;npc.visits[npc.currentDistrict]=(npc.visits[npc.currentDistrict]||0)+1;npc.visitHistory.push({node:npc.goal,district:npc.currentDistrict,kind:npc.next});if(npc.visitHistory.length>30)npc.visitHistory.shift();}}
   if(npc===special&&npc.next==='sit'){npc.state='sitting_down';npc.timer=npc.actor.clipDuration('ground_down');npc.actor.play('ground_down',{once:true,fade:.2});}
   else{npc.state='look';npc.timer=18+random()*25;npc.actor.play('idle',{fade:.3});if(npc===special&&emetNav.lookoutFacings?.[npc.goal]!=null)npc.actor.root.rotation.y=emetNav.lookoutFacings[npc.goal];}
  }
  function travel(npc,goal,startNode=null){const isEmet=npc===special,start=isEmet?(startNode??connection(npc.actor.root.position)):nearest(npc.actor.root.position);if(start==null){npc.localOnly=true;npc.timer=20;return false;}npc.path=route(start,goal,isEmet);if(start!==goal&&!npc.path.length){npc.timer=20;return false;}
   if(isEmet){if(npc.actor.root.position.distanceTo(emetNodes[start])>.015)npc.path.unshift(start);npc.localOnly=false;npc.blockedFor=0;let distance=0,previous=npc.actor.root.position;for(const i of npc.path){distance+=previous.distanceTo(emetNodes[i]);previous=emetNodes[i];}npc.tripHistory.push({from:start,to:goal,component:emetNav.componentIds?.[start]||0,directDistance:npc.actor.root.position.distanceTo(emetNodes[goal]),pathDistance:distance,district:npc.destination?.district});if(npc.tripHistory.length>30)npc.tripHistory.shift();}
   npc.goal=goal;npc.state='walk';npc.actor.play('walk',{fade:.35});if(!npc.path.length)arrive(npc);return true;}
  const origin=new T.Vector3(...spawn),used=[],crowd=[];
  const placements=Array.isArray(placementsData)?placementsData:placementsData.placements||[];
  const selected=placements.map(p=>({...p,point:new T.Vector3(...(p.position||p.translation||p.pos))})).filter(p=>p.point.distanceTo(origin)>6).sort((a,b)=>a.point.distanceToSquared(origin)-b.point.distanceToSquared(origin));
  for(const p of selected){if(crowd.length>=60)break;if(used.some(v=>v.distanceTo(p.point)<5))continue;const y=groundAt(p.point.x,p.point.z,p.point.y+2);if(y===null||Math.abs(y-p.point.y)>3)continue;p.point.y=y;used.push(p.point.clone());const a=actor(ar,p.point,{scale:p.scale??ar.pack.scale??2.5});const facing=Array.isArray(p.rotation)?new T.Vector3(0,0,1).applyEuler(new T.Euler(...p.rotation)):null;a.root.rotation.y=facing?Math.atan2(facing.x,facing.z):(p.rotation||p.yaw||0);a.update(random()*2);crowd.push({actor:a,state:'look',timer:20+random()*35,path:[],speed:1.7,stationary:true,source:p});}
  // Add a few inhabitants to the verified pedestrian graph, using the same original scale.
  const candidates=nodes.map((p,i)=>({p,i})).filter(n=>n.p.distanceTo(origin)>14&&n.p.distanceTo(origin)<110);
  for(let i=0;i<6&&candidates.length;i++){const c=candidates[Math.floor(random()*candidates.length)];if(used.some(p=>p.distanceTo(c.p)<11))continue;used.push(c.p);const a=actor(ar,c.p);a.update(random()*2);crowd.push({actor:a,state:'look',timer:5+random()*15,path:[],speed:1.9,stationary:false});}
  const nearby=emetNodes.map((p,i)=>({p,i,d:p.distanceTo(origin)})).filter(n=>n.d>7&&n.d<18);const initial=nearby.length?nearby[Math.floor(nearby.length*.5)].i:emetNav.spawnNode||0;
  const special={actor:actor(er,emetNodes[initial]),state:'look',timer:16,path:[],speed:1.25,goal:initial,navNode:initial,next:'look',attention:0,cooldown:0,visits:{},visitHistory:[],tripHistory:[],currentDistrict:null,localOnly:false,blockedFor:0};
  special.actor.root.rotation.y=Math.atan2(origin.x-emetNodes[initial].x,origin.z-emetNodes[initial].z);
  const title=document.querySelector('#emet-state');let previous='',pending=null,selectedDance=0,playerAction=null,emetVignettes=null;
  const danceSelect=document.querySelector('#dance-select');function fillDances(){if(!danceSelect)return;danceSelect.replaceChildren();pr.pack.dances.forEach((d,i)=>{const op=document.createElement('option');op.value=i;op.textContent=d.name;danceSelect.appendChild(op);});selectedDance=Math.min(selectedDance,pr.pack.dances.length-1);danceSelect.value=String(selectedDance);danceSelect.onchange=()=>{selectedDance=Number(danceSelect.value);previous='';};}fillDances();
  function changeAvatar(resources,outfit){const next=CharacterRuntime.create(resources,{outfit});next.play('idle');player.add(next.root);const old=avatar,oldResources=pr;avatar=next;pr=resources;previous='';pending=null;playerAction=null;fillDances();old.dispose();if(oldResources!==resources)CharacterRuntime.release(oldResources);return avatar;}
  function playerMotion(dt,{moving,running,dancing,grounded,jumping=true}){
   if(playerAction){avatar.update(dt);return;}
   const state=!grounded?'air':moving?(running?'run':'walk'):dancing?'dance:'+selectedDance:'idle';
   if(state!==previous){const before=previous;previous=state;pending=null;
    if(state==='air'){avatar.play(jumping?'jump':'fall',{once:jumping,fade:.06});pending=jumping?'fall':null;}
    else if(state.startsWith('dance:')){const d=pr.pack.dances[selectedDance];avatar.play(d.start||d.clip,{once:!!d.start,fade:.2});pending=d.start?d.clip:null;}
    else if(before==='air'&&state==='idle'){avatar.play('land',{once:true,fade:.08});pending='idle';}
    else avatar.play(state,{fade:.12});
   }
   if(pending&&avatar.isFinished()){avatar.play(pending,{fade:.12});pending=null;}avatar.update(dt);
  }
  function advance(npc,dt){
   if(npc.dialogueHold>0){npc.dialogueHold=Math.max(0,npc.dialogueHold-dt);if(npc.state==='walk')npc.actor.play('idle',{fade:.2});return;}
   if(npc.state==='walk')npc.actor.play('walk',{fade:.2});
   if(npc.state==='walk'&&npc.path.length){const isEmet=npc===special,target=(isEmet?emetNodes:nodes)[npc.path[0]],pos=npc.actor.root.position,dx=target.x-pos.x,dz=target.z-pos.z,d=Math.hypot(dx,dz),step=npc.speed*dt;
    if(isEmet){const next=d<=step?target.clone():pos.clone().add(new T.Vector3(dx/d*step,0,dz/d*step)),y=groundAt(next.x,next.z,pos.y+.7);if(y!==null)next.y=y;
     if(y===null||!walkable(pos,next)){npc.lastBlocked={from:pos.toArray(),to:next.toArray(),target:npc.path[0]};npc.actor.play('idle',{fade:.2});npc.blockedFor+=dt;if(npc.blockedFor>8){npc.path=[];npc.state='look';npc.timer=8;npc.navNode=null;}return;}npc.blockedFor=0;pos.copy(next);if(d<=step){npc.navNode=npc.path.shift();}
    }else if(d<=step){pos.copy(target);npc.path.shift();}else{pos.x+=dx/d*step;pos.z+=dz/d*step;const y=groundAt(pos.x,pos.z,Math.max(pos.y,target.y)+.7);if(y!==null)pos.y=y;}
    if(d>.001){const angle=Math.atan2(dx,dz),diff=T.MathUtils.euclideanModulo(angle-npc.actor.root.rotation.y+Math.PI,Math.PI*2)-Math.PI;npc.actor.root.rotation.y+=diff*Math.min(1,dt*5);}
    if(!npc.path.length)arrive(npc);
   }
  }
  function chooseEmetJourney(){const start=connection(special.actor.root.position);if(start===null){special.localOnly=true;return false;}special.localOnly=false;
   const component=emetNav.componentIds?.[start]??0,position=special.actor.root.position,recent=new Set(special.visitHistory.slice(-4).map(v=>v.district));
   const all=(emetNav.destinations||[...(emetNav.restNodes||[]).map(node=>({node,kind:'sit',component:0,district:String(node)})),...(emetNav.lookoutNodes||[]).map(node=>({node,kind:'look',component:0,district:String(node)}))]).filter(d=>d.component===component&&d.node!==start);
   if(!all.length){special.localOnly=true;return false;}const preferred=random()<.35?'sit':'look',matching=all.filter(d=>d.kind===preferred),pool=matching.length?matching:all;
   const ranked=pool.map(d=>({d,score:(special.visits[d.district]||0)*1000+(recent.has(d.district)?1200:0)+(d.district===special.currentDistrict?1800:0)+(emetNodes[d.node].distanceTo(position)<80&&all.some(other=>emetNodes[other.node].distanceTo(position)>80)?1800:0)+random()*180})).sort((a,b)=>a.score-b.score);
   special.destination=ranked[0].d;special.next=special.destination.kind;return travel(special,special.destination.node,start);
  }
  function update(dt,motion){playerMotion(dt,motion);const observer=motion.observerPosition||player.position;
   emetVignettes?.beforeUpdate(dt,motion);
   for(const npc of crowd){npc.timer-=dt;if(!npc.stationary&&npc.state==='look'&&npc.timer<=0){const start=nearest(npc.actor.root.position),choices=nodes.map((p,i)=>({i,d:p.distanceTo(nodes[start])})).filter(x=>x.d>10&&x.d<35);if(choices.length)travel(npc,choices[Math.floor(random()*choices.length)].i);else npc.timer=20;}advance(npc,dt);npc.actor.root.visible=npc.actor.root.position.distanceTo(observer)<250;if(npc.actor.root.visible)npc.actor.update(dt);}
   if(!(special.dialogueHold>0)&&!special.ambientHold)special.timer-=dt;special.cooldown-=dt;const dist=special.actor.root.position.distanceTo(observer);
   if(!motion.observing&&!special.ambientHold&&dist<4&&special.cooldown<=0&&special.state==='look'){special.attention=4;special.cooldown=35;special.timer=Math.max(special.timer,5);}
   if(!special.ambientHold&&special.state==='look'&&special.timer<=0){
    if(!chooseEmetJourney()){special.timer=22+random()*20;const p=special.actor.root.position,flat=[[.8,0],[-.8,0],[0,.8],[0,-.8]].every(([x,z])=>{const y=groundAt(p.x+x,p.z+z,p.y+.5);return y!==null&&Math.abs(y-p.y)<.08;});if(flat&&random()<.3){special.state='sitting_down';special.timer=special.actor.clipDuration('ground_down');special.actor.play('ground_down',{once:true,fade:.2});}}
   }
   else if(!special.ambientHold&&special.state==='sitting_down'&&special.timer<=0){special.state='sit';special.timer=28+random()*40;special.actor.play('ground_rest',{fade:.18});}
   else if(!special.ambientHold&&special.state==='sit'&&special.timer<=0){special.state='rise';special.timer=special.actor.clipDuration('ground_up');special.actor.play('ground_up',{once:true,restart:true,fade:.15});}
   else if(!special.ambientHold&&special.state==='rise'&&special.timer<=0){special.state='look';special.timer=8;special.actor.play('idle',{fade:.25});}
   if(!special.ambientHold)advance(special,dt);special.actor.update(dt);
   if(special.attention>0){special.attention-=dt;const head=special.actor.bonesByName.get('j_kao');if(head&&!motion.observing&&!special.ambientHold){const angle=Math.atan2(player.position.x-special.actor.root.position.x,player.position.z-special.actor.root.position.z)-special.actor.root.rotation.y;head.rotation.y+=T.MathUtils.clamp(Math.atan2(Math.sin(angle),Math.cos(angle)),-.35,.35)*Math.min(1,special.attention);}}
   emetVignettes?.afterUpdate(dt,motion);
   if(title){const text=`爱梅特赛尔克 · ${special.ambientHold?'审视造物':({look:'驻足望城',walk:'缓步漫游',sitting_down:'坐下',sit:'独坐片刻',rise:'起身'}[special.state])} · ${Math.round(dist)}米`;if(title.textContent!==text)title.textContent=text;}
  }
  return {update,changeAvatar,get avatar(){return avatar;},get playerHeight(){return pr.pack.worldHeight||1.85;},get cameraTargetHeight(){return pr.pack.cameraTargetHeight||(pr.pack.worldHeight||1.85)*.8;},crowd,special,nav,emetNav,
   beginPlayerAction(name,options={}){if(!avatar.hasClip(name))return false;playerAction=name;pending=null;previous='';return avatar.play(name,{once:true,fade:.12,...options});},
   endPlayerAction(){playerAction=null;pending=null;previous='';avatar.play('idle',{fade:.2});},
   setEmetVignettes(director){if(emetVignettes&&emetVignettes!==director)emetVignettes.cancel('replaced');emetVignettes=director;},
   holdEmet(seconds){emetVignettes?.cancel('conversation');special.dialogueHold=Math.max(special.dialogueHold||0,seconds);special.timer=Math.max(special.timer,seconds);},
   summonEmet(position,target){emetVignettes?.cancel('summon');special.path=[];special.navNode=null;special.destination=null;special.blockedFor=0;special.localOnly=connection(position)===null;special.actor.root.position.copy(position);special.actor.root.rotation.y=Math.atan2(target.x-position.x,target.z-position.z);special.state='look';special.next='look';special.timer=35;special.attention=6;special.cooldown=20;special.dialogueHold=3;special.actor.root.visible=true;special.actor.play('idle',{fade:.12,restart:true});special.actor.update(0);},
   findEmet(){const p=special.actor.root.position,candidates=emetNodes.map((n,i)=>({n,i,d:n.distanceTo(p)})).filter(x=>x.d>4&&x.d<8).sort((a,b)=>a.d-b.d),candidate=candidates.find(x=>walkable(p,x.n,true));return {position:(candidate?.n||p).clone(),target:p.clone()};},
   diagnostics(){return {ancients:crowd.length,emetState:special.state,emetPosition:special.actor.root.position.toArray(),playerMotion:avatar.currentClip(),playerAction,playerRace:pr.pack.race,playerOutfit:avatar.outfit,ancientScale:ar.pack.scale,emetMotion:special.actor.currentClip(),emetLocalOnly:!!special.localOnly,emetNavNodes:emetNodes.length,emetComponent:special.navNode==null?null:(emetNav.componentIds?.[special.navNode]??0),emetDistrict:special.currentDistrict,emetTrips:special.tripHistory.map(t=>({...t})),emetVisits:special.visitHistory.map(v=>({...v}))};}
  };
 };
})();
