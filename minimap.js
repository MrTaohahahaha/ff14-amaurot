/* Original 2D map with north fixed up. Never renders the 3D scene a second time. */
(() => {
 'use strict';
 const finite = (value, fallback) => Number.isFinite(value) ? value : fallback;
 const clamp = (n, low, high) => Math.max(low, Math.min(high, n));
 const point = p => p && (Array.isArray(p) ? {x:p[0],z:p[2]} : {x:p.x,z:p.z});
 function worldToImage(position, map) {
  const p=point(position),t=map.transform;
  return {x:p.x*t.pixelsPerWorldUnit+t.offsetX,y:p.z*t.pixelsPerWorldUnit+t.offsetZ};
 }
 window.MinimapCoordinates={worldToImage};
 window.createMinimap=function({container,toggleButton,onInteract=()=>{}}={}) {
  if(!container||!toggleButton)throw new TypeError('Minimap needs its panel and toggle button');
  const storageKey='amaurot.minimap.v1',listeners=[],aborter=new AbortController();
  let stored={};try{stored=JSON.parse(localStorage.getItem(storageKey)||'{}')||{};}catch{}
  let visible=stored.visible!==false,requestedSize=clamp(finite(stored.size,240),180,360),zoom=clamp(finite(stored.zoom,1.8),.4,4);
  let manifest=null,mapImage=null,disposed=false,lastState=null,lastDraw=0,lastSignature='',dirty=true,draws=0,actualSize=240,error=null;
  let position=Number.isFinite(stored.position?.left)&&Number.isFinite(stored.position?.top)?{left:stored.position.left,top:stored.position.top}:null,drag=null,visibilityObserver=null;
  const el=(tag,className,text)=>{const node=document.createElement(tag);node.className=className;if(text)node.textContent=text;return node;};
  container.classList.add('minimap-shell');container.setAttribute('aria-label','黑风海小地图');
  const header=el('div','minimap-heading'),title=el('span','minimap-title','黑风海'),north=el('span','minimap-north','N ↑'),close=el('button','minimap-close','×');
  close.type='button';close.setAttribute('aria-label','关闭小地图');header.append(title,north,close);
  header.tabIndex=0;header.setAttribute('aria-label','移动小地图：拖动标题栏或使用方向键，Home 恢复默认位置');header.title='拖动标题栏移动 · 方向键微调 · Home 恢复位置';
  const canvas=el('canvas','minimap-canvas');canvas.setAttribute('aria-label','北朝上的地图；白色箭头是你，浅蓝扇形是镜头方向');canvas.setAttribute('role','img');
  const view=el('div','minimap-view-controls'),minus=el('button','minimap-zoom-out','−'),plus=el('button','minimap-zoom-in','＋'),zoomText=el('span','minimap-zoom-label');
  minus.type=plus.type='button';minus.setAttribute('aria-label','缩小地图内容，扩大视野');plus.setAttribute('aria-label','放大地图内容，查看街道');view.append(el('span','','视野'),minus,zoomText,plus);
  const sizeLabel=el('label','minimap-size-label','大小'),sizeInput=el('input','minimap-size');sizeInput.type='range';sizeInput.min='180';sizeInput.max='360';sizeInput.step='10';sizeInput.value=String(requestedSize);sizeInput.setAttribute('aria-label','小地图框体大小');sizeLabel.append(sizeInput);
  const legend=el('div','minimap-legend');legend.append(el('span','minimap-home-key','◆ 起点'),el('span','minimap-emet-key','● 爱梅'),el('span','minimap-crystal-key','◇ 水晶'));
  const status=el('div','minimap-status','正在读取原版地图…');status.setAttribute('role','status');
  container.replaceChildren(header,canvas,view,sizeLabel,legend,status);
  const context=canvas.getContext('2d',{alpha:false}),wardrobePanel=document.getElementById('wardrobe-panel');
  function listen(target,type,fn,options){target.addEventListener(type,fn,options);listeners.push(()=>target.removeEventListener(type,fn,options));}
  function interact(){try{onInteract();}catch{}}
  function save(){try{localStorage.setItem(storageKey,JSON.stringify({visible,size:requestedSize,zoom,position}));}catch{}}
  function isDisplayed(){return visible&&!document.body.classList.contains('clean')&&(!wardrobePanel||wardrobePanel.hidden);}
  function place(left,top){
   const rect=container.getBoundingClientRect(),margin=8;
   position={left:clamp(left,margin,Math.max(margin,innerWidth-rect.width-margin)),top:clamp(top,margin,Math.max(margin,innerHeight-rect.height-margin))};
   container.style.left=position.left+'px';container.style.top=position.top+'px';container.style.right='auto';container.style.bottom='auto';
  }
  function syncPosition(){
   if(!isDisplayed())return;
   if(position){place(position.left,position.top);return;}
   for(const key of ['left','top','right','bottom'])container.style.removeProperty(key);
   const rect=container.getBoundingClientRect();
   if(rect.left<8||rect.top<8||rect.right>innerWidth-8||rect.bottom>innerHeight-8){place(rect.left,rect.top);position=null;}
  }
  function stopDrag(){
   if(!drag)return;const id=drag.id;drag=null;container.classList.remove('minimap-dragging');
   if(header.hasPointerCapture?.(id))header.releasePointerCapture(id);save();
  }
  function panelState(){container.hidden=!visible;toggleButton.setAttribute('aria-expanded',String(visible));toggleButton.setAttribute('aria-pressed',String(visible));toggleButton.setAttribute('aria-controls',container.id);toggleButton.title=visible?'关闭小地图（M）':'打开小地图（M）';}
  function syncSize(){
   actualSize=Math.round(Math.max(120,Math.min(requestedSize,innerWidth-48,Math.max(120,innerHeight-390))));
   container.style.setProperty('--minimap-size',actualSize+'px');
   const dpr=Math.min(window.devicePixelRatio||1,2);canvas.width=Math.round(actualSize*dpr);canvas.height=canvas.width;
   context?.setTransform(dpr,0,0,dpr,0,0);dirty=true;syncPosition();
  }
  function setVisible(value){if(disposed)return false;stopDrag();interact();visible=!!value;panelState();syncPosition();save();dirty=true;if(visible)draw(true);return visible;}
  function setZoom(value){zoom=clamp(value,.4,4);zoomText.textContent=zoom.toFixed(1)+'×';minus.disabled=zoom<=.4;plus.disabled=zoom>=4;dirty=true;save();draw(true);}
  function screenFor(position,center){const p=worldToImage(position,manifest);return {x:actualSize/2+(p.x-center.x)*zoom,y:actualSize/2+(p.y-center.y)*zoom};}
  function marker(position,center,kind,label){
   const p=point(position);if(!p||!Number.isFinite(p.x)||!Number.isFinite(p.z))return;
   const screen=screenFor(p,center),middle=actualSize/2,dx=screen.x-middle,dy=screen.y-middle,limit=middle-16;
   const factor=Math.max(1,Math.abs(dx)/limit,Math.abs(dy)/limit),x=middle+dx/factor,y=middle+dy/factor;
   context.save();context.translate(x,y);context.fillStyle=kind==='home'?'#9ddcef':kind==='crystal'?'#6bc6ff':'#f7c77f';context.strokeStyle='#112834';context.lineWidth=2;
   context.beginPath();if(kind==='home'||kind==='crystal'){context.moveTo(0,kind==='crystal'?-8:-5);context.lineTo(5,0);context.lineTo(0,kind==='crystal'?8:5);context.lineTo(-5,0);context.closePath();}else context.arc(0,0,4,0,Math.PI*2);context.fill();context.stroke();
   if(factor>1){context.rotate(Math.atan2(dy,dx));context.beginPath();context.moveTo(7,-3);context.lineTo(11,0);context.lineTo(7,3);context.stroke();}
   context.restore();
   const player=point(lastState.position),meters=Math.round(Math.hypot(p.x-player.x,p.z-player.z));
   const text=label+(factor>1?' '+meters+'m':'');context.font='11px "Microsoft YaHei",sans-serif';context.textAlign=x>actualSize-55?'right':x<55?'left':'center';
   context.lineWidth=3;context.strokeStyle='#10212ce8';context.strokeText(text,x,clamp(y+17,14,actualSize-7));context.fillStyle='#fff2d0';context.fillText(text,x,clamp(y+17,14,actualSize-7));
  }
  function placeNames(center){
   const occupied=[];context.font='11px "Microsoft YaHei",sans-serif';context.textAlign='center';
   for(const place of manifest.markers||[]){
    if(!place.name||!Number.isFinite(place.pixelX)||!Number.isFinite(place.pixelY))continue;
    const x=actualSize/2+(place.pixelX-center.x)*zoom,y=actualSize/2+(place.pixelY-center.y)*zoom;
    const width=context.measureText(place.name).width;if(x-width/2<7||x+width/2>actualSize-7||y<18||y>actualSize-34)continue;
    if(Math.hypot(x-actualSize/2,y-actualSize/2)<24||occupied.some(p=>Math.abs(x-p.x)<(width+p.width)/2+5&&Math.abs(y-p.y)<16))continue;
    occupied.push({x,y,width});context.lineWidth=3;context.strokeStyle='#12242ee8';context.strokeText(place.name,x,y);context.fillStyle=place.kind==='aetheryte'?'#b3edff':'#fff0c9';context.fillText(place.name,x,y);
   }
  }
  function draw(force=false){
   if(disposed||!visible||!manifest||!mapImage||!context||!lastState?.position)return;
   // The caller supplies game state each frame. Hidden UI and still poses do no drawing.
   if(document.body.classList.contains('clean')||(wardrobePanel&&!wardrobePanel.hidden)||container.getClientRects().length===0)return;
   const now=performance.now();if(!force&&now-lastDraw<66)return;
   const p=point(lastState.position),ep=point(lastState.emet),hp=point(lastState.home);
   if(!Number.isFinite(p?.x)||!Number.isFinite(p?.z))return;
   const signature=[Math.round(p.x*20),Math.round(p.z*20),Math.round(finite(lastState.heading,0)*300),Math.round(finite(lastState.cameraYaw,0)*300),ep&&Math.round(ep.x*4),ep&&Math.round(ep.z*4),hp?.x,hp?.z].join(',');
   if(!force&&!dirty&&signature===lastSignature)return;
   const center=worldToImage(p,manifest),middle=actualSize/2;
   context.fillStyle='#0b1d25';context.fillRect(0,0,actualSize,actualSize);
   context.imageSmoothingEnabled=true;context.drawImage(mapImage,middle-center.x*zoom,middle-center.y*zoom,manifest.width*zoom,manifest.height*zoom);
   placeNames(center);
   const crystal=(manifest.markers||[]).filter(m=>m.kind==='aetheryte').sort((a,b)=>Math.hypot(a.x-p.x,a.z-p.z)-Math.hypot(b.x-p.x,b.z-p.z))[0];
   if(crystal)marker(crystal,center,'crystal','水晶');
   marker(lastState.home,center,'home','起点');marker(lastState.emet,center,'emet','爱梅');
   // Yaw 0 looks north (-Z); player heading 0 faces south (+Z).
   context.save();context.translate(middle,middle);context.rotate(-finite(lastState.cameraYaw,0));
   const cone=context.createRadialGradient(0,0,0,0,0,42);cone.addColorStop(0,'#93eaff80');cone.addColorStop(1,'#93eaff00');context.fillStyle=cone;
   context.beginPath();context.moveTo(0,0);context.arc(0,0,42,-Math.PI/2-.48,-Math.PI/2+.48);context.closePath();context.fill();context.restore();
   context.save();context.translate(middle,middle);context.rotate(Math.PI-finite(lastState.heading,Math.PI));
   context.beginPath();context.moveTo(0,-10);context.lineTo(7,7);context.lineTo(0,4);context.lineTo(-7,7);context.closePath();context.lineWidth=3;context.strokeStyle='#163747';context.stroke();context.fillStyle='#f4fcff';context.fill();context.restore();
   const scaleMeters=zoom>=2?20:50,barWidth=scaleMeters*manifest.transform.pixelsPerWorldUnit*zoom;
   context.lineWidth=3;context.strokeStyle='#16232dcc';context.beginPath();context.moveTo(10,actualSize-13);context.lineTo(10+barWidth,actualSize-13);context.stroke();context.lineWidth=1;context.strokeStyle='#fff5dc';context.stroke();
   context.font='10px sans-serif';context.textAlign='left';context.lineWidth=3;context.strokeStyle='#10212ce8';context.strokeText(scaleMeters+'m',10,actualSize-19);context.fillStyle='#fff5dc';context.fillText(scaleMeters+'m',10,actualSize-19);
   const factor=manifest.displayCoordinates?.sizeFactor/100;
   const coordinates=factor>0?'X '+(Math.floor((1+41/factor*center.x/2048)*10)/10).toFixed(1)+' · Y '+(Math.floor((1+41/factor*center.y/2048)*10)/10).toFixed(1):'白色箭头是你';
   status.textContent=center.x<0||center.x>manifest.width||center.y<0||center.y>manifest.height?'已到原版地图边缘':'北朝上 · '+coordinates;
   lastSignature=signature;dirty=false;lastDraw=now;draws++;
  }
  listen(toggleButton,'click',()=>setVisible(!visible));listen(close,'click',()=>setVisible(false));
  listen(header,'pointerdown',event=>{
   if(disposed||!isDisplayed()||event.button!==0||event.isPrimary===false||event.target.closest?.('button,input,select,a'))return;
   event.preventDefault();event.stopPropagation();interact();
   const rect=container.getBoundingClientRect();drag={id:event.pointerId,x:event.clientX,y:event.clientY,left:rect.left,top:rect.top};
   header.setPointerCapture(event.pointerId);container.classList.add('minimap-dragging');header.focus({preventScroll:true});
  });
  listen(header,'pointermove',event=>{if(!drag||event.pointerId!==drag.id)return;event.preventDefault();event.stopPropagation();place(drag.left+event.clientX-drag.x,drag.top+event.clientY-drag.y);});
  for(const type of ['pointerup','pointercancel','lostpointercapture'])listen(header,type,event=>{if(drag&&event.pointerId===drag.id){event.stopPropagation();stopDrag();}});
  listen(header,'keydown',event=>{
   if(event.target!==header)return;const delta={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[event.code];
   if(!delta&&event.code!=='Home')return;event.preventDefault();event.stopPropagation();interact();stopDrag();
   if(event.code==='Home'){position=null;syncPosition();}else{const rect=container.getBoundingClientRect(),step=event.shiftKey?40:12;place(rect.left+delta[0]*step,rect.top+delta[1]*step);}save();
  });
  listen(window,'blur',stopDrag);
  listen(document,'visibilitychange',()=>{if(document.hidden)stopDrag();});
  listen(container,'pointerdown',interact);listen(container,'focusin',interact);
  listen(container,'keydown',event=>{event.stopPropagation();interact();if(event.code==='KeyM'){event.preventDefault();if(!event.repeat)setVisible(!visible);}});
  listen(container,'keyup',event=>event.stopPropagation());
  listen(canvas,'wheel',event=>{event.preventDefault();event.stopPropagation();interact();setZoom(zoom*Math.exp(-event.deltaY*.001));},{passive:false});
  listen(minus,'click',()=>setZoom(zoom/1.25));listen(plus,'click',()=>setZoom(zoom*1.25));
  listen(sizeInput,'input',()=>{requestedSize=clamp(Number(sizeInput.value),180,360);syncSize();save();draw(true);});
  listen(window,'resize',()=>{stopDrag();syncSize();save();draw(true);});
  if(typeof MutationObserver!=='undefined'){
   visibilityObserver=new MutationObserver(()=>{if(!isDisplayed())stopDrag();else syncPosition();});
   visibilityObserver.observe(document.body,{attributes:true,attributeFilter:['class']});
   if(wardrobePanel)visibilityObserver.observe(wardrobePanel,{attributes:true,attributeFilter:['hidden']});
  }
  panelState();syncSize();setZoom(zoom);
  const ready=fetch('assets/minimap/map.json',{signal:aborter.signal}).then(async response=>{
   if(!response.ok)throw Error('地图目录未找到');const data=await response.json(),t=data.transform;
   if(!data.image||!Number.isFinite(data.width)||!Number.isFinite(data.height)||!(t?.pixelsPerWorldUnit>0)||!Number.isFinite(t.offsetX)||!Number.isFinite(t.offsetZ))throw Error('地图坐标数据无效');
   const image=new Image();image.src=data.image;await image.decode();if(disposed)return;
   if(image.naturalWidth!==data.width||image.naturalHeight!==data.height)throw Error('地图图像尺寸不匹配');
   manifest=data;mapImage=image;title.textContent=data.title||'黑风海';title.title=title.textContent;dirty=true;status.textContent='北朝上 · 白色箭头是你';syncPosition();draw(true);
  }).catch(reason=>{if(disposed||reason.name==='AbortError')return;error=reason.message;status.textContent='小地图未加载，请重新打开游戏';});
  return {ready,update(state){if(disposed)return;lastState=state;draw();},setVisible,toggle(){return setVisible(!visible);},
   diagnostics(){return {ready:!!mapImage,visible,size:requestedSize,actualSize,zoom,draws,error,disposed,position:position?{...position}:null,dragging:!!drag,playerPixel:manifest&&lastState?.position?worldToImage(lastState.position,manifest):null,heading:finite(lastState?.heading,0),cameraYaw:finite(lastState?.cameraYaw,0),map:manifest?.image};},
   dispose(){if(disposed)return;stopDrag();disposed=true;visibilityObserver?.disconnect();aborter.abort();listeners.forEach(remove=>remove());mapImage=null;lastState=null;container.replaceChildren();}
  };
 };
})();
