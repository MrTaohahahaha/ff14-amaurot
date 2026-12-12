/* Held mouse chord, middle-button autorun and camera-relative movement. */
(() => {
 'use strict';
 window.createMovementInput=function({canvas,keys,getYaw,onOrbit,onDance,onHome,onJump,onClean,onStop,onMap=()=>{},onTalk=()=>{},enabled=()=>true,orbitEnabled=enabled,movementEnabled=()=>true}){
  let buttons=0,chord=false,chordSuppressed=false,mouseForward=false,middleDown=false,autoRun=false,autoHeading=0,running=true;
  const movement=new Set(['KeyW','KeyA','KeyS','KeyD','KeyQ','KeyE','ArrowUp','ArrowLeft','ArrowDown','ArrowRight']);
  const editable=target=>!!(target&&(target.isContentEditable||/^(INPUT|SELECT|TEXTAREA)$/.test(target.tagName)));
  const canMove=()=>enabled()&&movementEnabled(),keyboardMoving=()=>[...movement].some(code=>keys.has(code));
  // Existing callers use this to stop every mouse-driven movement, including a held chord.
  function cancelAuto(){autoRun=false;mouseForward=false;if(chord)chordSuppressed=true;}
  function clear(){keys.clear();buttons=0;chord=false;chordSuppressed=false;middleDown=false;cancelAuto();}
  function updateButtons(value,allowStart){
   buttons=value&3;const both=buttons===3;
   if(!both){mouseForward=false;chordSuppressed=false;}
   else if(!chord){
    mouseForward=!!(allowStart&&canMove()&&!keyboardMoving());chordSuppressed=!mouseForward;
    if(mouseForward){autoRun=false;autoHeading=getYaw();}
   }
   chord=both;
  }
  canvas.oncontextmenu=e=>e.preventDefault();
  canvas.onauxclick=e=>{if(e.button===1)e.preventDefault();};
  canvas.onmousedown=e=>{
   if(![0,1,2].includes(e.button))return;e.preventDefault();if(orbitEnabled())canvas.focus?.({preventScroll:true});
   if(e.button===1){
    if(!middleDown&&canMove()){const start=!autoRun;cancelAuto();if(start&&!keyboardMoving()){autoRun=true;autoHeading=getYaw();}}
    middleDown=true;return;
   }
   updateButtons(e.buttons??(buttons|(e.button===2?2:1)),true);
  };
  canvas.onpointerdown=e=>{if(orbitEnabled()&&e.pointerId!=null)canvas.setPointerCapture?.(e.pointerId);};
  canvas.onpointermove=e=>{
   // Chromium announces the second held button by pointermove before mousedown.
   if(e.buttons!=null)updateButtons(e.buttons,true);
   if(!orbitEnabled()||!buttons)return;
   const turnPlayer=!!(buttons&2);onOrbit(e.movementX||0,e.movementY||0,turnPlayer);
   if(turnPlayer&&(autoRun||mouseForward))autoHeading=getYaw();
  };
  canvas.onpointercancel=clear;
  addEventListener('mouseup',e=>{if(e.button===1)middleDown=false;updateButtons(e.buttons??(buttons&~(e.button===2?2:e.button===0?1:0)),false);});
  addEventListener('blur',clear);
  addEventListener('keydown',e=>{
   if(editable(e.target)||(/^(BUTTON)$/.test(e.target?.tagName||'')&&['Space','Enter'].includes(e.code)))return;
   if(!enabled())return;
   if(['Space','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.code))e.preventDefault();
   if(movement.has(e.code))cancelAuto();
   const shift=e.code==='ShiftLeft'||e.code==='ShiftRight',shiftHeld=keys.has('ShiftLeft')||keys.has('ShiftRight');
   keys.add(e.code);if(e.repeat)return;
   // Observer modes keep the held key for camera acceleration but never change this gear.
   if(shift&&!shiftHeld&&movementEnabled())running=!running;
   if(e.code==='KeyG'){cancelAuto();if(movementEnabled())onDance();}
   if(e.code==='KeyH')onClean();
   if(e.code==='KeyM')onMap();
   if(e.code==='KeyF'){cancelAuto();onTalk();}
   if(e.code==='Escape'){cancelAuto();onStop();}
   if(e.code==='KeyR'){clear();onHome();}
   if(e.code==='Space'&&movementEnabled())onJump();
  });
  addEventListener('keyup',e=>keys.delete(e.code));
  return {cancelAuto,reset:clear,isAutoRunning:()=>autoRun&&canMove(),isRunning:()=>running,read(){
   if(!canMove()){cancelAuto();return {dx:0,dz:0,running:false,heading:getYaw(),autoRun:false,mouseForward:false};}
   if(autoRun||mouseForward&&!chordSuppressed)return {dx:0,dz:-1,running,heading:autoHeading,autoRun,mouseForward:mouseForward&&!chordSuppressed};
   const has=(...codes)=>codes.some(c=>keys.has(c));
   return {dx:Number(has('KeyD','KeyE','ArrowRight'))-Number(has('KeyA','KeyQ','ArrowLeft')),dz:Number(has('KeyS','ArrowDown'))-Number(has('KeyW','ArrowUp')),running,heading:getYaw(),autoRun:false,mouseForward:false};
  }};
 };
})();
