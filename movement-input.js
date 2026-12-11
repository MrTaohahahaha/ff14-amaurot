/* Mouse chord and camera-relative movement for the local city. */
(() => {
 'use strict';
 window.createMovementInput=function({canvas,keys,getYaw,onOrbit,onDance,onHome,onJump,onClean,onStop,onMap=()=>{},onTalk=()=>{},enabled=()=>true}){
  let buttons=0,chord=false,autoRun=false,autoHeading=0;
  const movement=new Set(['KeyW','KeyA','KeyS','KeyD','KeyQ','KeyE','ArrowUp','ArrowLeft','ArrowDown','ArrowRight']);
  const editable=target=>!!(target&&(target.isContentEditable||/^(INPUT|SELECT|TEXTAREA)$/.test(target.tagName)));
  function cancelAuto(){autoRun=false;}
  function clear(){keys.clear();buttons=0;chord=false;cancelAuto();}
  function updateButtons(value,allowStart){buttons=value&3;const both=buttons===3;if(allowStart&&both&&!chord&&enabled()){autoRun=true;autoHeading=getYaw();}chord=both;}
  canvas.oncontextmenu=e=>e.preventDefault();
  canvas.onmousedown=e=>{if(e.button!==0&&e.button!==2)return;e.preventDefault();if(enabled())canvas.focus?.({preventScroll:true});updateButtons(e.buttons??(buttons|(e.button===2?2:1)),true);};
  canvas.onpointerdown=e=>{if(enabled()&&e.pointerId!=null)canvas.setPointerCapture?.(e.pointerId);};
  canvas.onpointermove=e=>{
   // Chromium emits pointermove(buttons=3) BEFORE mousedown for the second button.
   // Arm on that transition too; held chords remain latched after keyboard takeover.
   if(e.buttons!=null)updateButtons(e.buttons,true);
   if(!enabled()||!buttons)return;
   const turnPlayer=!!(buttons&2);onOrbit(e.movementX||0,e.movementY||0,turnPlayer);
   if(turnPlayer&&autoRun)autoHeading=getYaw();
  };
  canvas.onpointercancel=clear;
  addEventListener('mouseup',e=>updateButtons(e.buttons??(buttons&~(e.button===2?2:1)),false));
  addEventListener('blur',clear);
  addEventListener('keydown',e=>{
   if(editable(e.target)||(/^(BUTTON)$/.test(e.target?.tagName||'')&&['Space','Enter'].includes(e.code)))return;
   if(!enabled())return;
   if(['Space','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.code))e.preventDefault();
   if(movement.has(e.code))cancelAuto();
   keys.add(e.code);if(e.repeat)return;
   if(e.code==='KeyG'){cancelAuto();onDance();}
   if(e.code==='KeyH')onClean();
   if(e.code==='KeyM')onMap();
   if(e.code==='KeyF'){cancelAuto();onTalk();}
   if(e.code==='Escape'){cancelAuto();onStop();}
   if(e.code==='KeyR'){clear();onHome();}
   if(e.code==='Space')onJump();
  });
  addEventListener('keyup',e=>keys.delete(e.code));
  return {cancelAuto,reset:clear,isAutoRunning:()=>autoRun,read(){
   if(!enabled())return {dx:0,dz:0,running:false,heading:getYaw(),autoRun:false};
   if(autoRun)return {dx:0,dz:-1,running:true,heading:autoHeading,autoRun:true};
   const has=(...codes)=>codes.some(c=>keys.has(c));
   return {dx:Number(has('KeyD','KeyE','ArrowRight'))-Number(has('KeyA','KeyQ','ArrowLeft')),dz:Number(has('KeyS','ArrowDown'))-Number(has('KeyW','ArrowUp')),running:has('ShiftLeft','ShiftRight'),heading:getYaw(),autoRun:false};
  }};
 };
})();
