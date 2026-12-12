/* A quiet, original-client shoebill. Its secret watcher role is authored here. */
(() => {
 'use strict';
 const T=THREE,up=new T.Vector3(0,1,0);
 function contains({eye,heading,target,range=35,halfAngle=Math.PI/3,lineClear=()=>true}){
  const dx=target.x-eye.x,dz=target.z-eye.z,d=Math.hypot(dx,dz);
  if(d>range||Math.abs(target.y-eye.y)>12)return false;
  if(d>1e-6&&(Math.sin(heading)*dx+Math.cos(heading)*dz)/d<Math.cos(halfAngle)-1e-9)return false;
  return lineClear(eye,target);
 }
 window.ShoebillSight={contains};
 window.createShoebillWatcher=function({scene,renderer,player,camera,getEmet,getMode=()=> 'player',groundAt,lineClear=()=>true,nav={nodes:[]},map,container=document.body,enabled=()=>true,onInteract=()=>{},onError=()=>{},actor:providedActor=null,perches:providedPerches=null,random=Math.random}){
  let actor=providedActor,loaded=false,disposed=false,present=false,phase='loading',kind=null,age=0,outsideAge=0,scanIn=0,searchIn=0,spawns=0,relocations=0,pokes=0,messageUntil=0,emetSeesPlayer=false;
  const errors=[],perches=[],events=[],eye=new T.Vector3(),emetEye=new T.Vector3(),birdEye=new T.Vector3(),projected=new T.Vector3();
  const hint=document.createElement('div'),button=document.createElement('button'),message=document.createElement('span');
  hint.id='shoebill-interaction';hint.hidden=true;hint.style.cssText='position:absolute;z-index:5;transform:translate(-50%,-100%);text-align:center;white-space:nowrap;font:12px/1.8 Microsoft YaHei;color:#d4dbce;text-shadow:0 1px 5px #000';
  button.type='button';button.id='shoebill-poke';button.textContent='戳戳鲸头鹳 / F';button.style.cssText='display:block;margin:0 auto 5px;background:#102b36ed';message.style.cssText='display:block;padding:2px 6px;background:#07141cbb;border-radius:3px';message.hidden=true;hint.append(button,message);container.appendChild(hint);
  function interact(event){event?.stopPropagation();onInteract();}
  function click(event){interact(event);poke();}
  button.addEventListener('pointerdown',interact);button.addEventListener('click',click);button.addEventListener('keydown',event=>event.stopPropagation());
  function record(event){events.push({event,at:age,position:actor?.root.position.toArray()});if(events.length>20)events.shift();}
  function playerEye(){eye.copy(player.position);eye.y+=1.35;return eye;}
  function inEmetSight(){const emet=getEmet();if(!emet)return false;emetEye.copy(emet.root.position);emetEye.y+=(emet.pack?.worldHeight||2.05)*.8;return contains({eye:emetEye,heading:emet.root.rotation.y,target:playerEye(),lineClear});}
  function onScreen(position,height=.45){projected.copy(position);projected.y+=height;projected.project(camera);return projected.z>=-1&&projected.z<=1&&Math.abs(projected.x)<1.12&&Math.abs(projected.y)<1.12;}
  function canPoke(){if(!present||!loaded||getMode()!=='player'||!enabled())return false;birdEye.copy(actor.root.position);birdEye.y+=.4;return actor.root.position.distanceTo(player.position)<3.3&&Math.abs(actor.root.position.y-player.position.y)<2.1&&lineClear(playerEye(),birdEye);}
  function poke(){if(!canPoke())return false;pokes++;messageUntil=age+3.5;message.textContent='……它只是静静地看着你。';record('poke');return true;}
  function lampPerches(records){
   if(!map)return;map.updateMatrixWorld(true);const ray=new T.Raycaster(),normal=new T.Vector3(),alphaCache=new Map();
   function solid(hit){
    for(let object=hit.object;object;object=object.parent)if(!object.visible)return false;
    const material=Array.isArray(hit.object.material)?hit.object.material[hit.face.materialIndex]:hit.object.material;
    if(!material||material.visible===false||material.opacity<.5)return false;
    const texture=material.map;if(!texture?.image||!hit.uv||!material.alphaTest)return true;
    try{
     if(!alphaCache.has(texture)){const canvas=document.createElement('canvas'),source=texture.image;canvas.width=source.width;canvas.height=source.height;const context=canvas.getContext('2d',{willReadFrequently:true});context.drawImage(source,0,0);alphaCache.set(texture,{width:canvas.width,height:canvas.height,data:context.getImageData(0,0,canvas.width,canvas.height).data});}
     const pixels=alphaCache.get(texture),uv=hit.uv.clone();if(texture.matrixAutoUpdate)texture.updateMatrix();texture.transformUv(uv);
     const x=Math.min(pixels.width-1,Math.max(0,Math.floor(uv.x*pixels.width))),y=Math.min(pixels.height-1,Math.max(0,Math.floor(uv.y*pixels.height)));
     return pixels.data[(y*pixels.width+x)*4+3]/255>=material.alphaTest;
    }catch{return true;}
   }
   for(const source of records){const mesh=map.getObjectByName(source.lamp);if(!mesh||!source.lampBounds)continue;
    const center=source.shadePosition||source.position,ceiling=source.lampBounds[1][1]+.5;
    function support(x,z){ray.set(new T.Vector3(x,ceiling,z),new T.Vector3(0,-1,0));ray.far=8;return ray.intersectObject(mesh,true).find(h=>h.face&&normal.copy(h.face.normal).transformDirection(h.object.matrixWorld).y>.7&&solid(h));}
    const candidates=[[0,0],[.3,0],[-.3,0],[0,.3],[0,-.3],[.6,0],[-.6,0],[0,.6],[0,-.6]].map(([dx,dz])=>({x:center[0]+dx,z:center[2]+dz,score:dx*dx+dz*dz}));
    // The luminous shade's centre may be a hole or a steep shell. Search the
    // actual upper faces of its frame too, rather than inventing a flat perch.
    const a=new T.Vector3(),b=new T.Vector3(),c=new T.Vector3(),edge=new T.Vector3();
    mesh.traverse(object=>{if(!object.isMesh)return;const geometry=object.geometry,vertices=geometry.attributes.position,indices=geometry.index,count=indices?indices.count:vertices.count;
     for(let i=0;i<count;i+=3){a.fromBufferAttribute(vertices,indices?indices.getX(i):i).applyMatrix4(object.matrixWorld);b.fromBufferAttribute(vertices,indices?indices.getX(i+1):i+1).applyMatrix4(object.matrixWorld);c.fromBufferAttribute(vertices,indices?indices.getX(i+2):i+2).applyMatrix4(object.matrixWorld);normal.subVectors(b,a).cross(edge.subVectors(c,a)).normalize();if(normal.y<.7)continue;const x=(a.x+b.x+c.x)/3,z=(a.z+b.z+c.z)/3;candidates.push({x,z,score:(x-center[0])**2+(z-center[2])**2});}
    });candidates.sort((a,b)=>a.score-b.score);
    for(const candidate of candidates.slice(0,160)){
     const hit=support(candidate.x,candidate.z);if(!hit)continue;
     // A single ray can hit a narrow rim between the bird's feet. Both feet
     // need opaque, nearly level support, not a transparent shade polygon.
     if(![[.12,0],[-.12,0],[0,.12],[0,-.12]].every(([sx,sz])=>{const h=support(hit.point.x+sx,hit.point.z+sz);return h&&Math.abs(h.point.y-hit.point.y)<.06;}))continue;
     perches.push({position:hit.point.clone().addScaledVector(up,.008),kind:'lamp'});break;
    }
   }
  }
  function groundCandidates(){
   const positions=[],p=player.position;
   // Sample traversable ground behind/alongside the traveler. Require a nearby
   // wall or pillar so the fallback never places the watcher in an open square.
   for(let i=0;i<32;i++){const a=i*Math.PI/16+random()*.12,r=12+(i%3)*6,x=p.x+Math.sin(a)*r,z=p.z+Math.cos(a)*r,y=groundAt(x,z,p.y+3);
    if(!Number.isFinite(y)||Math.abs(y-p.y)>5)continue;const position=new T.Vector3(x,y,z),top=position.clone().add(new T.Vector3(0,.7,0));
    if(!lineClear(position.clone().add(new T.Vector3(0,.1,0)),top))continue;
    const support=[[.12,0],[-.12,0],[0,.12],[0,-.12]].every(([dx,dz])=>{const yy=groundAt(x+dx,z+dz,y+.2);return Number.isFinite(yy)&&Math.abs(yy-y)<.15;});if(!support)continue;
    const wall=[[1.6,0],[-1.6,0],[0,1.6],[0,-1.6]].some(([dx,dz])=>!lineClear(top,top.clone().add(new T.Vector3(dx,0,dz))));
    if(wall)positions.push({position,kind:'corner'});
   }return positions;
  }
  function chooseLocation(){
   playerEye();const valid=[],preferCorner=(spawns+relocations)%2===1;
   function consider(candidate){const p=candidate.position,d=Math.hypot(p.x-player.position.x,p.z-player.position.z);
    // Ancient-city lamp posts are commonly 12–20 metres above the pavement.
    // Ground-level limits would silently reject every authentic lamp perch.
    if(d<12||d>28||Math.abs(p.y-player.position.y)>(candidate.kind==='lamp'?35:5)||onScreen(p))return;
    birdEye.copy(p);birdEye.y+=.45;if(!lineClear(birdEye,eye))return;
    // A nearby roof/beam must not intersect the bird's body.
    const bottom=p.clone().add(new T.Vector3(0,.08,0));if(!lineClear(bottom,bottom.clone().add(new T.Vector3(0,.65,0))))return;
    valid.push({...candidate,score:Math.abs(d-19)+(candidate.kind===(preferCorner?'corner':'lamp')?-40:0)+random()*3});
   }
   for(const p of perches)consider(p);if(preferCorner||!valid.length)for(const p of groundCandidates())consider(p);
   valid.sort((a,b)=>a.score-b.score);return valid[0]||null;
  }
  function place(relocating){const destination=chooseLocation();if(!destination){phase='seeking';return false;}
   actor.root.position.copy(destination.position);actor.root.rotation.y=Math.atan2(player.position.x-destination.position.x,player.position.z-destination.position.z);actor.root.visible=true;actor.root.updateMatrixWorld(true);present=true;kind=destination.kind;phase='watching';messageUntil=0;
   if(relocating)relocations++;else spawns++;record(relocating?'follow':'appear');return true;
  }
  function hide(reason){if(present)record('hide');present=false;if(actor)actor.root.visible=false;hint.hidden=true;outsideAge=0;phase=reason;}
  const ready=(async()=>{
   try{
    if(!actor){const resources=await CharacterRuntime.load('assets/characters/shoebill/',renderer);if(disposed)return false;actor=CharacterRuntime.create(resources);}
    if(disposed){actor.dispose?.();return false;}scene.add(actor.root);actor.root.name='QuietShoebillWatcher';actor.root.visible=false;actor.play('idle');
    if(providedPerches)for(const p of providedPerches)perches.push({position:p.position?.isVector3?p.position.clone():new T.Vector3(...p.position),kind:p.kind||'corner'});
    else{const response=await fetch('assets/lighting/street-light-sources.json');if(!response.ok)throw Error('鲸头鹳栖点读取失败');lampPerches((await response.json()).lights||[]);}
    loaded=true;phase='waiting';return true;
   }catch(error){errors.push(error.message);phase='error';onError(error);return false;}
  })();
  function update(dt){
   if(disposed||!loaded)return;dt=Math.min(Math.max(dt,0),.1);age+=dt;scanIn-=dt;searchIn-=dt;camera.updateMatrixWorld();
   if(getMode()!=='player'||!enabled()){hide(getMode()!=='player'?'observer':'paused');return;}
   if(scanIn<=0){scanIn=.25;emetSeesPlayer=inEmetSight();}
   if(emetSeesPlayer){hide('emet-visible');return;}
   outsideAge+=dt;
   if(!present){phase='waiting';if(outsideAge>=2&&searchIn<=0){searchIn=2;place(false);}}
   else if(Math.hypot(actor.root.position.x-player.position.x,actor.root.position.z-player.position.z)>32){
    // Only follow while the old perch is outside the camera, so the traveler
    // never sees a teleport. It never flees when approached.
    if(searchIn<=0&&!onScreen(actor.root.position)&&outsideAge>=2){searchIn=2;place(true);}
   }
   if(!present)return;
   const heading=Math.atan2(player.position.x-actor.root.position.x,player.position.z-actor.root.position.z),delta=Math.atan2(Math.sin(heading-actor.root.rotation.y),Math.cos(heading-actor.root.rotation.y));actor.root.rotation.y+=T.MathUtils.clamp(delta,-dt*.8,dt*.8);actor.update(dt);
   const nearby=canPoke();hint.hidden=document.body.classList.contains('clean')||!nearby||!onScreen(actor.root.position,.8);
   if(!hint.hidden){projected.copy(actor.root.position);projected.y+=.9;projected.project(camera);hint.style.left=((projected.x*.5+.5)*innerWidth)+'px';hint.style.top=((-projected.y*.5+.5)*innerHeight)+'px';message.hidden=age>messageUntil;}
  }
  return {ready,update,poke,get actor(){return actor;},getPerches(){return perches.map(p=>({position:p.position.toArray(),kind:p.kind}));},diagnostics(){return {ready:loaded,visible:present&&!!actor?.root.visible,position:actor?.root.position.toArray()||null,kind,emetSeesPlayer,spawns,relocations,pokes,phase,perches:perches.length,sight:{degrees:120,range:35},errors:[...errors],events:events.map(e=>({...e}))};},dispose(){if(disposed)return;disposed=true;hide('disposed');button.removeEventListener('pointerdown',interact);button.removeEventListener('click',click);hint.remove();actor?.root.removeFromParent();actor?.dispose?.();}};
 };
})();
