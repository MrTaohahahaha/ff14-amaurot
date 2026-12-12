/* Independent observer camera. Never changes NPC transforms or player placement. */
(() => {
 'use strict';
 const T=THREE;
 window.createCameraModes=function({camera,player,keys,getEmet,container,ready=()=>true,onChange=()=>{}}){
  let mode='player',yaw=0,pitch=.12,distance=7,speed=14,disposed=false;
  const position=new T.Vector3(),target=new T.Vector3(),forward=new T.Vector3(),right=new T.Vector3(),step=new T.Vector3(),look=new T.Vector3();
  const label=document.createElement('label'),select=document.createElement('select'),hint=document.createElement('div');
  label.textContent='视角';select.id='camera-mode';select.setAttribute('aria-label','视角模式');select.disabled=true;
  for(const [id,name]of [['player','人物视角'],['free','自由飞行'],['emet','跟随爱梅特']]){const option=document.createElement('option');option.value=id;option.textContent=name;select.appendChild(option);}
  label.appendChild(select);container.appendChild(label);hint.id='camera-mode-hint';hint.setAttribute('role','status');hint.style.cssText='font:12px/1.7 Microsoft YaHei;color:#d8c89f;max-width:600px;margin:7px 3px 0 auto';container.parentElement.appendChild(hint);
  function help(){hint.textContent=mode==='free'?'自由飞行 · 拖动鼠标转向 · WASD飞行 · 空格/E上升 · Ctrl/Q下降 · Shift加速 · 滚轮调速（'+Math.round(speed)+'）':mode==='emet'?'跟随爱梅特 · 拖动环视，滚轮缩放 · 仅观察，不控制他的行动':'';}
  function setMode(next){
   if(disposed||!ready()||!['player','free','emet'].includes(next)||next==='emet'&&!getEmet())return false;
   if(next===mode){select.value=mode;return true;}
   const old=mode;onChange(next,old);keys.clear();
   if(next==='free'){position.copy(camera.position);camera.getWorldDirection(forward);yaw=Math.atan2(-forward.x,-forward.z);pitch=Math.asin(T.MathUtils.clamp(-forward.y,-1,1));}
   if(next==='emet'){const actor=getEmet();target.copy(actor.root.position);target.y+=(actor.pack.worldHeight||2.05)*.78;distance=7;pitch=.16;yaw=actor.root.rotation.y+Math.PI;}
   mode=next;select.value=next;player.visible=mode==='player';help();return true;
  }
  select.addEventListener('change',()=>{if(!setMode(select.value))select.value=mode;select.blur();});
  function orbit(dx,dy){if(mode==='player')return false;yaw-=dx*.005;pitch=T.MathUtils.clamp(pitch+dy*.004,-1.52,1.52);return true;}
  function wheel(delta){if(mode==='player')return false;if(mode==='free'){speed=T.MathUtils.clamp(speed*Math.exp(-delta*.001),2,100);help();}else distance=T.MathUtils.clamp(distance+delta*.01,2,35);return true;}
  function update(dt){
   if(disposed||mode==='player')return false;dt=Math.min(Math.max(dt,0),.05);
   if(mode==='free'){
    const has=(...codes)=>codes.some(code=>keys.has(code));
    forward.set(-Math.sin(yaw)*Math.cos(pitch),-Math.sin(pitch),-Math.cos(yaw)*Math.cos(pitch));right.set(Math.cos(yaw),0,-Math.sin(yaw));
    step.copy(forward).multiplyScalar(Number(has('KeyW','ArrowUp'))-Number(has('KeyS','ArrowDown'))).addScaledVector(right,Number(has('KeyD','ArrowRight'))-Number(has('KeyA','ArrowLeft')));
    step.y+=Number(has('Space','KeyE'))-Number(has('ControlLeft','ControlRight','KeyQ'));
    if(step.lengthSq()>0)position.addScaledVector(step.normalize(),speed*(has('ShiftLeft','ShiftRight')?3:1)*dt);
    camera.position.copy(position);look.copy(position).add(forward);camera.lookAt(look);
   }else{
    const actor=getEmet();if(!actor){setMode('player');return false;}
    look.copy(actor.root.position);look.y+=(actor.pack.worldHeight||2.05)*.78;target.lerp(look,1-Math.exp(-dt*12));
    camera.position.copy(target).add(step.set(Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch),Math.cos(yaw)*Math.cos(pitch)).multiplyScalar(distance));camera.lookAt(target);
   }return true;
  }
  return {setMode,orbit,wheel,update,enable(){select.disabled=false;},get mode(){return mode;},diagnostics(){return {mode,camera:camera.position.toArray(),observer:(mode==='player'?player.position:camera.position).toArray(),playerVisible:player.visible,speed,yaw,pitch,distance,target:target.toArray()};},dispose(){disposed=true;player.visible=true;keys.clear();label.remove();hint.remove();}};
 };
})();
