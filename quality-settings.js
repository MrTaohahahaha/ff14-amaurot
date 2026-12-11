/* Drawing resolution only. Scene content, physics, input and animation are untouched. */
(() => {
 'use strict';
 const MODES=[['auto','自动'],['smooth','流畅'],['balanced','均衡'],['clear','清晰']];
 const PIXELS={smooth:1280*720,balanced:1600*900,clear:1920*1080};
 const AUTO_PIXELS=[PIXELS.balanced,PIXELS.smooth,960*540];
 const POLICY={warmupSeconds:10,windowSeconds:3,lowFps:42,slowWindows:2,cooldownSeconds:10,resumeSeconds:2,maxSampleSeconds:.75,maxPixelRatio:1.5,automaticUpscale:false};
 window.createQualitySettings=function({renderer,container,onInteract=()=>{}}){
  if(!renderer?.setPixelRatio||!renderer?.setSize)throw new TypeError('A renderer is required for quality settings');
  const storageKey='amaurot.quality.v1';let mode='auto',storageAvailable=true;
  try{const saved=JSON.parse(localStorage.getItem(storageKey)||'null');if(MODES.some(([id])=>id===saved?.mode))mode=saved.mode;}catch{storageAvailable=false;}
  let disposed=false,autoLevel=0,warmup=POLICY.warmupSeconds,cooldown=0,resume=0,seconds=0,frames=0,slowWindows=0,lastFPS=null;
  let ignoredFrames=0,hiddenFrames=0,downshifts=0,viewport=null,pixelRatio=null,buffer=null,appliedBudget=null;
  const changes=[];
  const label=document.createElement('label'),select=document.createElement('select');label.className='quality-control';label.textContent='画质';
  select.id='quality-select';select.setAttribute('aria-label','画质');
  for(const [id,name]of MODES){const option=document.createElement('option');option.value=id;option.textContent=name;select.appendChild(option);}select.value=mode;label.appendChild(select);container?.appendChild(label);
  const budget=()=>mode==='auto'?AUTO_PIXELS[autoLevel]:PIXELS[mode];
  function resetWindow(){seconds=0;frames=0;slowWindows=0;}
  function dimensions(){return {width:Math.max(1,Math.floor(Number(window.innerWidth)||1)),height:Math.max(1,Math.floor(Number(window.innerHeight)||1)),dpr:Math.max(.1,Number(window.devicePixelRatio)||1)};}
  function ratioFor(size,pixels){return Math.min(POLICY.maxPixelRatio,size.dpr,Math.sqrt(pixels/(size.width*size.height)));}
  function apply(reason){
   if(disposed)return false;const next=dimensions(),pixels=budget(),ratio=ratioFor(next,pixels),sizeChanged=!viewport||next.width!==viewport.width||next.height!==viewport.height;
   const ratioChanged=pixelRatio===null||Math.abs(ratio-pixelRatio)>1e-9,deviceChanged=viewport&&next.dpr!==viewport.dpr;
   if(ratioChanged)renderer.setPixelRatio(ratio);
   if(sizeChanged||ratioChanged)renderer.setSize(next.width,next.height);
   viewport=next;pixelRatio=ratio;appliedBudget=pixels;
   const canvas=renderer.domElement;buffer={width:canvas?.width??Math.floor(next.width*ratio),height:canvas?.height??Math.floor(next.height*ratio)};buffer.pixels=buffer.width*buffer.height;
   if(sizeChanged||ratioChanged){changes.push({reason,mode,autoLevel,budgetPixels:pixels,pixelRatio:ratio,width:buffer.width,height:buffer.height});if(changes.length>16)changes.shift();}
   if(reason==='resize'&&(sizeChanged||deviceChanged||ratioChanged)){resetWindow();resume=POLICY.resumeSeconds;}
   return !!(sizeChanged||ratioChanged);
  }
  function save(){try{localStorage.setItem(storageKey,JSON.stringify({mode}));storageAvailable=true;}catch{storageAvailable=false;}}
  function setMode(next){
   if(disposed||!MODES.some(([id])=>id===next))return false;
   if(next===mode)return true;mode=next;select.value=mode;autoLevel=0;warmup=POLICY.warmupSeconds;cooldown=0;resume=0;lastFPS=null;resetWindow();apply('selection');save();return true;
  }
  function interact(){if(!disposed)onInteract();}
  function change(){interact();setMode(select.value);}
  select.addEventListener('change',change);label.addEventListener('pointerdown',interact);label.addEventListener('focusin',interact);
  function resize(){return apply('resize');}
  function visibility(){resetWindow();resume=POLICY.resumeSeconds;}
  window.addEventListener('resize',resize);document.addEventListener('visibilitychange',visibility);
  function update(rawDt){
   if(disposed||mode!=='auto')return;
   if(document.hidden){hiddenFrames++;resetWindow();resume=POLICY.resumeSeconds;return;}
   // The caller feeds raw frame time only after scene loading/warmup is ready.
   // A long loading/task-switch stall is not a sustainable rendering frame rate.
   if(document.readyState==='loading'||!Number.isFinite(rawDt)||rawDt<=0||rawDt>POLICY.maxSampleSeconds){ignoredFrames++;resetWindow();resume=POLICY.resumeSeconds;return;}
   if(warmup>0){warmup=Math.max(0,warmup-rawDt);return;}
   if(resume>0){resume=Math.max(0,resume-rawDt);return;}
   if(cooldown>0){cooldown=Math.max(0,cooldown-rawDt);return;}
   seconds+=rawDt;frames++;
   if(seconds<POLICY.windowSeconds)return;
   lastFPS=frames/seconds;seconds=0;frames=0;slowWindows=lastFPS<POLICY.lowFps?slowWindows+1:0;
   if(slowWindows<POLICY.slowWindows)return;
   slowWindows=0;
   // Skip levels which cannot lower this viewport's drawing buffer. Automatic
   // quality only moves down until the player deliberately changes the setting.
   for(let next=autoLevel+1;next<AUTO_PIXELS.length;next++){
    if(ratioFor(viewport,AUTO_PIXELS[next])>=pixelRatio*.98)continue;
    autoLevel=next;downshifts++;apply('sustained-low-fps');cooldown=POLICY.cooldownSeconds;break;
   }
  }
  apply('initial');
  return {update,resize,setMode,
   diagnostics(){return {mode,autoLevel,budgetPixels:appliedBudget,pixelRatio,viewport:{...viewport},drawingBuffer:{...buffer},warmupRemaining:warmup,cooldownRemaining:cooldown,resumeRemaining:resume,sample:{seconds,frames,slowWindows,lastFPS},downshifts,ignoredFrames,hiddenFrames,storageAvailable,disposed,policy:{...POLICY},changes:changes.map(change=>({...change}))};},
   dispose(){if(disposed)return;disposed=true;select.removeEventListener('change',change);label.removeEventListener('pointerdown',interact);label.removeEventListener('focusin',interact);window.removeEventListener('resize',resize);document.removeEventListener('visibilitychange',visibility);label.remove();}
  };
 };
})();
