/* Environment and collision exported locally from the user's FFXIV install. */
const scene=new THREE.Scene();scene.background=new THREE.Color(0x102632);scene.fog=new THREE.FogExp2(0x173442,.0014);
const renderer=new THREE.WebGLRenderer({antialias:true});renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.15;document.body.appendChild(renderer.domElement);
const camera=new THREE.PerspectiveCamera(60,innerWidth/innerHeight,.1,3000),hemisphere=new THREE.HemisphereLight(0xa6cad7,0x303943,2.2);scene.add(hemisphere);const light=new THREE.DirectionalLight(0xaacbd5,1.5);light.position.set(-200,500,100);scene.add(light);
renderer.domElement.tabIndex=0;
renderer.domElement.id='game-canvas';renderer.domElement.setAttribute('aria-label','亚马乌罗提游戏画面');
const status=document.querySelector('#state'),detail=document.querySelector('#detail'),progress=document.querySelector('#progress'),keys=new Set();
let city=null,controls=null,wardrobe=null,sceneOptimization=null,music=null,minimap=null,lighting=null,ancientAura=null,characterLighting=null,streetGlow=null,crystalGlow=null,doors=null,dialogue=null,rituals=null;
const quality=window.createQualitySettings?createQualitySettings({renderer,container:document.querySelector('.world-options'),onInteract:()=>controls?.reset()}):null;
if(!quality){renderer.setPixelRatio(Math.min(devicePixelRatio,1.5));renderer.setSize(innerWidth,innerHeight);}
let npcPositions=[],wardrobeCamera=null,emetVignettes=null,emetInteractionSettings=null,emetCreationSnap=null,shoebill=null;
let pendingRitual=null;
// These controls are shared by player rituals and Emet's autonomous snap,
// including the web build where player rituals are loaded only on demand.
const sharedSfxVolume=document.querySelector('#sfx-volume'),sharedSfxMuted=document.querySelector('#sfx-muted');
try{const savedSfx=JSON.parse(localStorage.getItem('amaurot.sfx.v1')||'null');if(savedSfx&&Number.isFinite(savedSfx.volume))sharedSfxVolume.value=String(Math.round(THREE.MathUtils.clamp(savedSfx.volume,0,1)*100));if(savedSfx)sharedSfxMuted.checked=!!savedSfx.muted;}catch{}
function syncSharedSfx(){const value=Number(sharedSfxVolume.value)/100;rituals?.setVolume(value);rituals?.setMuted(sharedSfxMuted.checked);try{localStorage.setItem('amaurot.sfx.v1',JSON.stringify({volume:value,muted:sharedSfxMuted.checked}));}catch{}}
sharedSfxVolume.addEventListener('input',syncSharedSfx);sharedSfxMuted.addEventListener('change',syncSharedSfx);
let ready=false,yaw=0,pitch=.22,distance=7,dancing=false,vy=0,grounded=false,jumping=false;
const spawnPoint=new THREE.Vector3(-313.359,-266.0001,406.9482),player=new THREE.Group();scene.add(player);
const bins=new Map(),nearCache=new Map(),cellSize=32,large=[],colliders=[],ray=new THREE.Raycaster(),down=new THREE.Vector3(0,-1,0),origin=new THREE.Vector3(),bounds=new THREE.Box3(),normal=new THREE.Vector3(),moveDelta=new THREE.Vector3();
const floorHits=[],wallHits=[],camTarget=new THREE.Vector3(),camOffset=new THREE.Vector3();
const cameraMotion=CameraMotion.create({near,cellSize});
let cameraDistance=7,statusAge=0,fpsTime=0,fpsFrames=0,lastState='';
const frameStats={fps:0,physicsMs:0,charactersMs:0,renderMs:0,drawCalls:0,triangles:0};
function key(x,z){return `${Math.floor(x/cellSize)},${Math.floor(z/cellSize)}`;}
function indexCollision(root){
 root.updateMatrixWorld(true);root.traverse(m=>{if(!m.isMesh)return;m.material=new THREE.MeshBasicMaterial({side:THREE.DoubleSide});m.updateMatrixWorld(true);bounds.setFromObject(m);if(bounds.isEmpty())return;m.matrixAutoUpdate=false;colliders.push(m);
  const x0=Math.floor(bounds.min.x/cellSize),x1=Math.floor(bounds.max.x/cellSize),z0=Math.floor(bounds.min.z/cellSize),z1=Math.floor(bounds.max.z/cellSize);
  if((x1-x0+1)*(z1-z0+1)>4096){large.push(m);return;}
  for(let x=x0;x<=x1;x++)for(let z=z0;z<=z1;z++){const k=`${x},${z}`;if(!bins.has(k))bins.set(k,[]);bins.get(k).push(m);}
 });nearCache.clear();
}
function near(x,z){const k=key(x,z);if(!nearCache.has(k))nearCache.set(k,[...(bins.get(k)||[]),...large,...(doors?.getColliders()||[])]);return nearCache.get(k);}
function lineClear(a,b){
 const direction=new THREE.Vector3().subVectors(b,a),length=direction.length();if(length<.01)return true;direction.divideScalar(length);const candidates=new Set();
 for(let i=0,n=Math.max(1,Math.ceil(length/12));i<=n;i++){const t=i/n;for(const object of near(a.x+(b.x-a.x)*t,a.z+(b.z-a.z)*t))candidates.add(object);}
 ray.set(a,direction);ray.near=.04;ray.far=Math.max(.04,length-.08);wallHits.length=0;ray.intersectObjects([...candidates],false,wallHits);return wallHits.length===0;
}
function safeLandingAround(center,heading,radius=3,height=2.1,frontOnly=false){
 for(const r of [radius,radius+1,radius-.6,radius+2])for(const angle of (frontOnly?[0,.35,-.35,.7,-.7,1.2,-1.2]:[0,.35,-.35,.7,-.7,1.2,-1.2,Math.PI])){
  const x=center.x+Math.sin(heading+angle)*r,z=center.z+Math.cos(heading+angle)*r,y=floorAt(x,z,center.y+1);
  if(y===null||Math.abs(y-center.y)>1.5)continue;const p=new THREE.Vector3(x,y,z),eye=p.clone().add(new THREE.Vector3(0,.35,0)),top=p.clone().add(new THREE.Vector3(0,height+.1,0));
  if(!lineClear(eye,top)||!lineClear(center.clone().add(new THREE.Vector3(0,1,0)),p.clone().add(new THREE.Vector3(0,1,0))))continue;
  let clear=true;for(const [dx,dz] of [[.4,0],[-.4,0],[0,.4],[0,-.4]]){const floor=floorAt(x+dx,z+dz,y+.5);if(floor===null||Math.abs(floor-y)>.45||!lineClear(eye,eye.clone().add(new THREE.Vector3(dx,0,dz)))){clear=false;break;}}
  if(clear)return p;
 }return null;
}
function floorAt(x,z,ceiling){
 ray.set(origin.set(x,ceiling,z),down);ray.near=0;ray.far=2500;floorHits.length=0;ray.intersectObjects(near(x,z),false,floorHits);
 for(const hit of floorHits)if(Math.abs(normal.copy(hit.face.normal).transformDirection(hit.object.matrixWorld).y)>.45)return hit.point.y;return null;
}
function reset(){cameraModes?.setMode('player');rituals?.cancel?.();dialogue?.close();controls?.reset();player.position.copy(spawnPoint);vy=0;grounded=true;jumping=false;dancing=false;yaw=0;cameraMotion.reset();}
function updateGroundMotion(dt){
 const floor=floorAt(player.position.x,player.position.z,player.position.y+.65);
 // Walking down ramps and ordinary steps keeps contact with their support.
 // A deliberate jump and a real drop still use gravity and the airborne clips.
 if(grounded&&vy<=0&&floor!==null&&Math.abs(player.position.y-floor)<=.65){player.position.y=floor;vy=0;jumping=false;return;}
 vy-=18*dt;player.position.y+=vy*dt;
 if(floor!==null&&player.position.y<=floor&&vy<=0){player.position.y=floor;vy=0;grounded=true;jumping=false;}else grounded=false;
}
function canMove(x,z){
 moveDelta.set(x-player.position.x,0,z-player.position.z);const length=moveDelta.length();if(!length)return true;moveDelta.normalize();
 const at=near(player.position.x,player.position.z),to=near(x,z),candidates=at===to?at:[...new Set([...at,...to])],height=city?.playerHeight||1.85;
 for(const h of [height*.3,height*.7]){ray.set(origin.set(player.position.x,player.position.y+h,player.position.z),moveDelta);ray.near=0;ray.far=length+.3;wallHits.length=0;ray.intersectObjects(candidates,false,wallHits);if(wallHits.some(hit=>Math.abs(normal.copy(hit.face.normal).transformDirection(hit.object.matrixWorld).y)<.65))return false;}
 const floor=floorAt(x,z,player.position.y+.65);return floor!==null&&(!grounded||floor>=player.position.y-2);
}
function toggleDance(){controls?.cancelAuto();if(ready&&cameraModes.mode==='player'&&!wardrobe?.isOpen()&&grounded&&!rituals?.isBusy?.())dancing=!dancing;}
function ritualMessage(text){document.querySelector('#ritual-status').textContent=text;}
function ritualButtons(busy){document.querySelector('#find-emet').disabled=busy;document.querySelector('#summon-emet').disabled=busy;}
function prepareRitual(type){
 if(!ready||!rituals||rituals.isBusy())return false;
 if(cameraModes.mode!=='player'){ritualMessage('请先切回人物视角，再施展动作。');return false;}
 if(wardrobe?.isOpen()){ritualMessage('先关闭衣橱，再施展动作。');return false;}
 if(!grounded){ritualMessage('请先站稳，再施展动作。');return false;}
 const emet=city.special.actor.root,center=type==='find'?emet.position:player.position,heading=type==='find'?emet.rotation.y:player.rotation.y;
 const position=safeLandingAround(center,heading,3,type==='find'?city.playerHeight:2.1,type==='summon');
 if(!position){ritualMessage(type==='find'?'他身边暂时没有安全的落脚处，请稍后再试。':'前方空间太窄，请到宽敞的路面召唤。');return false;}
 controls.reset();dialogue?.close();dancing=false;pendingRitual={type,position,target:center.clone()};ritualButtons(true);
 Promise.resolve(rituals.start(type)).then(started=>{if(!started&&!rituals.isBusy()){pendingRitual=null;ritualButtons(false);}}).catch(error=>{rituals.cancel();city.endPlayerAction();pendingRitual=null;ritualButtons(false);ritualMessage('动作未能完成：'+error.message);});return true;
}
function commitRitual(type){
 if(!pendingRitual||pendingRitual.type!==type)return false;
 const emet=city.special.actor.root,center=type==='find'?emet.position:player.position;
 const landing=safeLandingAround(center,type==='find'?emet.rotation.y:player.rotation.y,3,type==='find'?city.playerHeight:2.1,type==='summon');
 if(!landing){ritualMessage('落脚处被挡住了，请换个位置再试。');return false;}
 pendingRitual.position.copy(landing);
 if(type==='find'){player.position.copy(landing);player.rotation.y=Math.atan2(center.x-landing.x,center.z-landing.z);yaw=player.rotation.y-Math.PI;vy=0;grounded=true;jumping=false;cameraMotion.reset();}
 else city.summonEmet(landing,player.position);
 return true;
}
document.querySelector('#dance').onclick=toggleDance;document.querySelector('#home').onclick=()=>ready&&reset();
const cameraModes=createCameraModes({camera,player,keys,getEmet:()=>city?.special.actor,container:document.querySelector('.world-options'),ready:()=>ready,onChange(next){if(next!=='player'&&wardrobe?.isOpen())wardrobe.show(false);controls?.reset();rituals?.cancel();dialogue?.close();dancing=false;cameraMotion.reset();document.querySelector('#dance').disabled=next!=='player';ritualMessage(next==='player'?'':'观察模式 · 人物留在原处');}});
controls=createMovementInput({canvas:renderer.domElement,keys,getYaw:()=>yaw,enabled:()=>ready&&!wardrobe?.isOpen()&&!rituals?.isBusy?.(),orbitEnabled:()=>ready&&!rituals?.isBusy?.()&&!wardrobe?.isBusy(),movementEnabled:()=>cameraModes.mode==='player',
 onOrbit(dx,dy,turnPlayer){if(cameraModes.orbit(dx,dy))return;yaw-=dx*.005;pitch=THREE.MathUtils.clamp(pitch+dy*.004,wardrobe?.isOpen()?-.65:-.1,1.15);if(turnPlayer&&!wardrobe?.isOpen())player.rotation.y=yaw+Math.PI;},
 onDance:toggleDance,onHome:reset,onClean:()=>document.body.classList.toggle('clean'),onMap:()=>minimap?.toggle(),onTalk:()=>shoebill?.poke()||dialogue?.talk(),onStop:()=>{dancing=false;dialogue?.close();},
 onJump(){if(grounded&&cameraModes.mode==='player'){vy=7;grounded=false;jumping=true;dancing=false;}}
});
renderer.domElement.onwheel=e=>{e.preventDefault?.();if(cameraModes.wheel(e.deltaY))return;distance=THREE.MathUtils.clamp(distance+e.deltaY*.01,wardrobe?.isOpen()?.7:2,20);};
addEventListener('keydown',event=>{if(event.code==='Escape'&&rituals?.isBusy()){rituals.cancel();event.preventDefault();}});
if(window.createMusicPlayer)music=createMusicPlayer({container:document.querySelector('#music-panel'),gestureTarget:renderer.domElement,onInteract:()=>controls.reset()});
if(window.createMinimap)minimap=createMinimap({container:document.querySelector('#minimap-panel'),toggleButton:document.querySelector('#minimap-toggle'),onInteract:()=>controls.reset()});
const lightingSelect=document.querySelector('#lighting-select');
lightingSelect.addEventListener('pointerdown',()=>controls.reset());lightingSelect.addEventListener('focus',()=>controls.reset());
lightingSelect.addEventListener('change',()=>{if(lighting){controls.reset();lighting.setMode(lightingSelect.value);try{localStorage.setItem('amaurot.lighting.v1',lightingSelect.value);}catch{}}});
const clock=new THREE.Clock();let elapsed=0;
function frame(){
 requestAnimationFrame(frame);const rawDt=clock.getDelta(),dt=Math.min(rawDt,.05);elapsed+=dt;if(!ready)return;quality?.update(rawDt);
 const t0=performance.now(),observing=cameraModes.mode!=='player',motion=controls.read(),{dx,dz,running,heading}=motion,moving=dx||dz;
 if(doors?.update(dt,observing?null:player.position,lighting?.blend||0,npcPositions))cameraMotion.invalidate();
 if(moving){dancing=false;const len=Math.hypot(dx,dz),speed=running?8:3,x=(dx*Math.cos(heading)+dz*Math.sin(heading))/len,z=(-dx*Math.sin(heading)+dz*Math.cos(heading))/len,nx=player.position.x+x*speed*dt,nz=player.position.z+z*speed*dt;if(canMove(nx,player.position.z))player.position.x=nx;if(canMove(player.position.x,nz))player.position.z=nz;player.rotation.y=Math.atan2(x,z);}
 if(!observing&&(moving||!grounded||vy!==0))updateGroundMotion(dt);
 if(!observing&&player.position.y<spawnPoint.y-100)reset();
 window.CityBenchmark?.beforeFrame({dt:rawDt,setYaw:value=>{yaw=value;}});
 const t1=performance.now();city.update(dt,{moving:!!moving,running,dancing,grounded,jumping,observing,observerPosition:observing?camera.position:player.position});rituals?.update(dt);
 if(!cameraModes.update(dt)){
 camTarget.copy(player.position);camTarget.y+=Math.max(.5,(city?.cameraTargetHeight||1.48)*(wardrobe?.isOpen()?.85:1));
 camOffset.set(Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch),Math.cos(yaw)*Math.cos(pitch));
 cameraDistance=cameraMotion.update(camTarget,camOffset,distance,rawDt);
 camera.position.copy(camTarget).addScaledVector(camOffset,cameraDistance);camera.lookAt(camTarget);
 }
 shoebill?.update(dt);
 dialogue?.update(dt,{moving:!!moving,busy:rituals?.isBusy?.()||observing});const t2=performance.now();
 lighting?.update(dt);const waterBlend=lighting?.blend||0;ancientAura?.update(waterBlend);characterLighting?.update(waterBlend);streetGlow?.update(waterBlend);crystalGlow?.update(waterBlend);
 minimap?.update({position:observing?camera.position:player.position,heading:observing?cameraModes.diagnostics().yaw+Math.PI:player.rotation.y,cameraYaw:observing?cameraModes.diagnostics().yaw:yaw,home:spawnPoint,emet:city.special.actor.root.position});
 sceneOptimization?.update?.(camera,player.position);renderer.render(scene,camera);const t3=performance.now();
 Object.assign(frameStats,{physicsMs:t1-t0,charactersMs:t2-t1,renderMs:t3-t2,drawCalls:renderer.info?.render.calls||0,triangles:renderer.info?.render.triangles||0});
 window.CityBenchmark?.afterFrame(frameStats,rawDt);
 fpsTime+=rawDt;fpsFrames++;statusAge+=rawDt;
 if(statusAge>.2){statusAge=0;const text=`${observing?(cameraModes.mode==='free'?'自由飞行':'跟随爱梅特 · 仅观察'):dancing?'起舞中':!grounded?'跳跃中':moving?(motion.autoRun?(running?'自动奔跑':'自动行走'):running?'跑步中':'漫游中'):'驻足 · 永夜之城'} · 原版地图`;if(text!==lastState){status.textContent=text;lastState=text;}}
 if(fpsTime>=1){frameStats.fps=Math.round(fpsFrames/fpsTime);fpsFrames=0;fpsTime=0;const el=document.querySelector('#fps');if(el)el.textContent=`${frameStats.fps} FPS`;}
}
async function load(){
 if(location.protocol==='file:')throw new Error('请通过已发布的网址打开游戏');
 const loader=new THREE.FBXLoader().setResourcePath('assets/tempest-export/n4f6/textures/');detail.textContent='正在读取原版黑风海地图和贴图，首次载入可能需要一些时间。';
 await WebRelease.prepare();
 const collisionTask=loader.loadAsync('assets/tempest-export/n4f6/n4f6_collision.fbx');collisionTask.catch(()=>{});
 const configTask=fetch('assets/scene-config.json').then(r=>{if(!r.ok)throw new Error('场景配置不存在');return r.json();});configTask.catch(()=>{});
 const map=await WebRelease.loadScene(loader,'assets/tempest-export/n4f6/n4f6.fbx',e=>{if(e.total){progress.style.width=`${Math.round(e.loaded/e.total*70)}%`;detail.textContent=`正在读取原版场景：${Math.round(e.loaded/e.total*100)}%`;}});
 map.traverse(object=>{if(!object.isMesh)return;for(const material of (Array.isArray(object.material)?object.material:[object.material])){material.color?.set(0xffffff);material.vertexColors=false;material.alphaTest=.35;if(material.emissiveMap){material.emissive.set(0xffffff);material.emissiveIntensity=.7;}material.normalMap=null;material.bumpMap=null;if(material.specular)material.specular.set(0x171717);material.shininess=12;material.needsUpdate=true;}});
 if(window.SceneLighting){detail.textContent='正在准备海底光照与窗灯……';lighting=SceneLighting.create({scene,renderer,hemisphere,light,map});lighting.ready.catch(error=>console.warn('光照贴图稍后重试',error));let mode='original';try{mode=localStorage.getItem('amaurot.lighting.v1')==='underwater'?'underwater':'original';}catch{}lighting.setMode(mode);lightingSelect.value=mode;}
 if(window.createCrystalGlow)crystalGlow=createCrystalGlow({scene,map,position:new THREE.Vector3(-141.7253,-280.5342,218.0085)});
 if(window.createCityDoors)doors=createCityDoors({scene,map});
 map.updateMatrixWorld(true);detail.textContent='正在合并静态物件……';
 if(window.ScenePerformance&&!new URLSearchParams(location.search||'').has('unoptimized')){sceneOptimization=ScenePerformance.optimize(map);scene.add(sceneOptimization.root);}else scene.add(map);
 detail.textContent='正在准备原版地形碰撞……';progress.style.width='80%';const collision=await collisionTask;doors?.prepareCollision(collision);indexCollision(collision);
 const config=await configTask;spawnPoint.fromArray(config.spawn);const ground=floorAt(spawnPoint.x,spawnPoint.z,spawnPoint.y+4);if(ground===null)throw new Error('出生点未找到原版地面');spawnPoint.y=ground;reset();yaw=config.yaw||0;
 if(window.createStreetGlow){detail.textContent='正在准备街灯照明……';streetGlow=createStreetGlow({scene,map,groundAt:floorAt,spawn:spawnPoint});streetGlow.ready.catch(error=>console.warn('街灯贴图稍后重试',error));}
 detail.textContent='正在加载市民、爱梅特赛尔克与人物动作……';city=await createCityCharacters({scene,renderer,player,groundAt:floorAt,lineClear,spawn:spawnPoint.toArray()});
 if(window.createAncientAura)ancientAura=createAncientAura({crowd:city.crowd});
 if(window.createCharacterLighting)characterLighting=createCharacterLighting({getAvatar:()=>city.avatar,getEmet:()=>city.special.actor,crowd:city.crowd});
 npcPositions=[...city.crowd.map(n=>n.actor.root.position),city.special.actor.root.position];
 if(window.createCityDialogue)dialogue=createCityDialogue({city,player,camera,container:document.querySelector('#dialogue-layer'),button:document.querySelector('#talk-npc'),ambientToggle:document.querySelector('#ambient-dialogue'),onInteract:()=>controls.reset(),lineClear,enabled:()=>ready&&cameraModes.mode==='player'&&!wardrobe?.isOpen()&&!rituals?.isBusy?.(),underwater:()=>lighting?.mode==='underwater'});
 if(window.createEmetCreationSnap){const soundTarget=new THREE.Vector3();emetCreationSnap=createEmetCreationSnap({actor:city.special.actor,camera,getAudioSettings:()=>({volume:Number(document.querySelector('#sfx-volume').value)/100,muted:document.querySelector('#sfx-muted').checked}),isAudible:()=>{soundTarget.copy(city.special.actor.root.position);soundTarget.y+=1.6;return !document.hidden&&lineClear(camera.position,soundTarget);}});emetCreationSnap.ready.then(ok=>{if(!ok)throw Error(emetCreationSnap.diagnostics().error||'Snap unavailable');}).catch(error=>{ritualMessage('爱梅的响指动作未能加载，请刷新后重试。');console.warn(error);});}
 if(window.createEmetVignettes)emetVignettes=createEmetVignettes({scene,city,camera,snap:emetCreationSnap,lineClear,enabled:()=>!wardrobe?.isOpen()&&!rituals?.isBusy?.()&&!dialogue?.isSpeaking?.(),pauseReason:()=>wardrobe?.isOpen()?'正在换装':rituals?.isBusy?.()?'正在施展仪式':dialogue?.isSpeaking?.()?'正在交谈':null,ambientEnabled:()=>document.querySelector('#ambient-dialogue')?.checked!==false});
 if(window.createShoebillWatcher)shoebill=createShoebillWatcher({scene,renderer,player,camera,map,groundAt:floorAt,lineClear,nav:city.emetNav,getEmet:()=>city.special.actor,getMode:()=>cameraModes.mode,enabled:()=>ready&&!wardrobe?.isOpen()&&!rituals?.isBusy?.(),onInteract:()=>controls.reset(),onError:error=>{ritualMessage('鲸头鹳未能加载：'+error.message);console.warn(error);}});
 if(window.createEmetInteractionSettings&&emetVignettes)emetInteractionSettings=createEmetInteractionSettings({director:emetVignettes,container:document.querySelector('#panel'),onInteract:()=>controls.reset()});
 let wardrobeTask;
 if(window.createWardrobe){const toggle=document.querySelector('#wardrobe-toggle');toggle.disabled=false;toggle.onclick=async()=>{
  toggle.disabled=true;
  try{wardrobeTask??=createWardrobe({city,renderer,onOpen:()=>{cameraModes.setMode('player');rituals?.cancel();dialogue?.close();controls.reset();dancing=false;wardrobeCamera={yaw,pitch,distance};yaw=player.rotation.y;pitch=.06;distance=city.playerHeight*1.6;cameraMotion.reset();},onClose:()=>{controls.reset();if(wardrobeCamera){({yaw,pitch,distance}=wardrobeCamera);wardrobeCamera=null;}cameraMotion.reset();},onChange:()=>{city.endPlayerAction();if(wardrobe?.isOpen())distance=city.playerHeight*1.6;cameraMotion.reset();rituals?.prepare().catch(error=>ritualMessage('动作准备未完成：'+error.message));}});wardrobe=await wardrobeTask;window.gameDiagnostics.wardrobe=wardrobe;wardrobe.show(true);}
  catch(error){wardrobeTask=null;ritualMessage('衣橱准备失败，请再次点击重试：'+error.message);}
  finally{toggle.disabled=false;}
 };}
 let ritualTask;
 async function ensureRituals(){if(rituals)return rituals;if(ritualTask)return ritualTask;
 ritualTask=(async()=>{
 if(window.createRituals){
  ritualMessage('正在准备响指与阿谢姆水晶，仍可继续漫游……');ritualButtons(true);
  rituals=await createRituals({scene,renderer,player,getAvatar:()=>city.avatar,getEmet:()=>city.special.actor,getDestination:()=>pendingRitual?.position,canStart:()=>ready&&grounded&&cameraModes.mode==='player'&&!wardrobe?.isOpen(),onStatus:ritualMessage,
   onBegin(type,clip){controls.reset();dialogue?.close();dancing=false;city.holdEmet(8);return city.beginPlayerAction(clip);},
   onCommit:commitRitual,onEnd(type,cancelled){city.endPlayerAction();controls.reset();pendingRitual=null;ritualButtons(false);if(!cancelled)dialogue?.event(type==='summon'?'summon':'find');}
  });await rituals.ready;
  const volume=document.querySelector('#sfx-volume'),muted=document.querySelector('#sfx-muted');
  try{const stored=JSON.parse(localStorage.getItem('amaurot.sfx.v1')||'null');if(stored&&Number.isFinite(stored.volume))volume.value=String(Math.round(THREE.MathUtils.clamp(stored.volume,0,1)*100));if(stored)muted.checked=!!stored.muted;}catch{}
  function syncSfx(){const value=Number(volume.value)/100;rituals.setVolume(value);rituals.setMuted(muted.checked);try{localStorage.setItem('amaurot.sfx.v1',JSON.stringify({volume:value,muted:muted.checked}));}catch{}}
  volume.oninput=syncSfx;muted.onchange=syncSfx;syncSfx();ritualButtons(false);
 }
 window.gameDiagnostics.rituals=rituals;ritualMessage('');return rituals;
 })();try{return await ritualTask;}catch(error){ritualTask=null;ritualButtons(false);throw error;}}
 async function startRitual(type){if(cameraModes.mode!=='player'){ritualMessage('请先切回人物视角，再施展动作。');return;}if(wardrobe?.isOpen()){ritualMessage('先关闭衣橱，再施展动作。');return;}try{await ensureRituals();prepareRitual(type);}catch(error){ritualMessage('演出资源未能加载，点击可重试：'+error.message);}}
 document.querySelector('#find-emet').onclick=()=>startRitual('find');document.querySelector('#summon-emet').onclick=()=>startRitual('summon');ritualButtons(false);
 let warmup=null;
 if(window.ScenePerformance?.warmup){camTarget.copy(player.position);camTarget.y+=city.cameraTargetHeight||1.48;camOffset.set(Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch),Math.cos(yaw)*Math.cos(pitch));camera.position.copy(camTarget).addScaledVector(camOffset,distance);camera.lookAt(camTarget);detail.textContent='正在准备眼前的街道……';progress.style.width='95%';await new Promise(resolve=>requestAnimationFrame(resolve));warmup=await ScenePerformance.warmup(renderer,scene,camera,{onProgress(done,total){detail.textContent=`正在准备眼前的街道：${done} / ${total}`;}});}
 ready=true;cameraModes.enable();lightingSelect.disabled=!lighting;progress.style.width='100%';document.querySelector('#loading').hidden=true;
 window.gameDiagnostics={ready:true,colliderCount:colliders.length,spawn:spawnPoint.toArray(),position:()=>player.position.toArray(),characters:()=>city.diagnostics(),renderer,performance:frameStats,optimization:sceneOptimization?.report,warmup,controls,cameraModes,cameraMotion:cameraMotion.stats,quality,music,minimap,lighting,ancientAura,characterLighting,streetGlow,crystalGlow,doors,dialogue,rituals,emetVignettes,emetInteractionSettings,emetCreationSnap,shoebill};
 window.dispatchEvent(new Event('amaurot:ready'));
}
load().catch(e=>{console.error(e);WebRelease.showError(e);});frame();
addEventListener('resize',()=>{camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();if(quality)quality.resize();else renderer.setSize(innerWidth,innerHeight);});


