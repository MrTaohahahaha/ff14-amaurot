/* Small startup UI; loaded before Three.js so unsupported browsers show a useful error. */
(() => {
  const started=performance.now(),detail=document.querySelector('#detail'),elapsed=document.querySelector('#load-elapsed'),retry=document.querySelector('#web-retry'),mode=document.querySelector('#texture-mode');
  const original=new URLSearchParams(location.search).get('textures')==='original';
  mode.value=original?'original':'fast';
  const switcher=document.querySelector('#texture-switch'),other=new URL(location.href);if(original)other.searchParams.delete('textures');else other.searchParams.set('textures','original');switcher.href=other.href;switcher.textContent=original?'快速加载':'原始清晰度';switcher.title='切换贴图清晰度并重新载入';
  mode.onchange=()=>{const url=new URL(location.href);if(mode.value==='original')url.searchParams.set('textures','original');else url.searchParams.delete('textures');location.assign(url.href);};
  retry.onclick=()=>location.reload();
  let stageAt=started,last=detail.textContent,complete=false;
  const textureStyle=document.createElement('style');textureStyle.textContent=`
    #web-texture-status{position:fixed;left:50%;bottom:108px;transform:translateX(-50%);z-index:8;display:flex;align-items:center;gap:12px;max-width:min(520px,calc(100vw - 32px));padding:9px 12px;border:1px solid #6c898e80;border-radius:5px;background:#0b222ce8;color:#c8dbdc;font:12px/1.6 'Microsoft YaHei',sans-serif;box-sizing:border-box}
    #web-texture-status button{flex-shrink:0;padding:6px 10px;color:#e7d5aa;border:1px solid #789399;background:#15313b;border-radius:3px;cursor:pointer;font:inherit}
    #web-texture-status button:disabled{opacity:.55;cursor:default}
    #web-texture-status[hidden],body.clean #web-texture-status,#web-texture-retry[hidden]{display:none!important}
    #web-texture-loading-note{font:12px/1.6 'Microsoft YaHei',sans-serif;color:#b9d0d1}
    @media(max-width:700px){#web-texture-status{bottom:128px;width:calc(100vw - 32px);max-width:420px}}
  `;document.head.appendChild(textureStyle);
  const textureNotice=document.createElement('aside'),textureMessage=document.createElement('span'),textureRetry=document.createElement('button'),loadingNote=document.createElement('p');
  textureNotice.id='web-texture-status';textureNotice.hidden=true;textureNotice.setAttribute('aria-label','画面加载状态');textureNotice.setAttribute('role','status');textureNotice.setAttribute('aria-live','off');
  textureMessage.id='web-texture-status-message';textureRetry.id='web-texture-retry';textureRetry.type='button';textureRetry.textContent='补齐贴图';textureRetry.hidden=true;
  textureNotice.append(textureMessage,textureRetry);document.body.appendChild(textureNotice);
  loadingNote.id='web-texture-loading-note';loadingNote.hidden=true;detail.parentNode.appendChild(loadingNote);
  let textureState=null,textureTimer=null;
  function renderTextures(){
    clearTimeout(textureTimer);textureTimer=null;const state=textureState;if(!state)return;
    const pending=Math.max(0,Number(state.pending)||0),degraded=Math.max(0,Number(state.degraded)||0),failed=Math.max(0,Number(state.failed)||0);
    const message=degraded?`有 ${degraded} 张贴图暂用低清，${failed?'可继续游玩；网络恢复后可补齐。':'正在补齐，可继续游玩。'}`:pending?`画面细节加载中（剩余 ${pending} 张），可继续游玩。`:'';
    textureMessage.textContent=message;textureNotice.hidden=!complete||!message;
    loadingNote.textContent=degraded?`有 ${degraded} 张贴图暂用低清，进入后会继续补齐。`:pending?`正在准备画面细节（剩余 ${pending} 张）……`:'';
    loadingNote.hidden=complete||!loadingNote.textContent;
    textureNotice.setAttribute('aria-live',degraded?'polite':'off');textureRetry.hidden=!degraded;
    const canRetry=Array.isArray(state.items)?state.items.some(item=>item.state==='waiting-retry'||item.state==='failed'):degraded>0&&!state.active;
    textureRetry.disabled=!canRetry;
    if(textureNotice.hidden&&document.activeElement===textureRetry)textureRetry.blur();
  }
  window.addEventListener('amaurot:texture-status',event=>{textureState=event.detail;if(textureTimer===null)textureTimer=setTimeout(renderTextures,200);});
  function containTextureInput(event){
    event.stopPropagation();
    if(event.type==='pointerdown'||event.type==='mousedown'||event.type==='focusin')window.gameDiagnostics?.controls?.reset();
    if(event.type==='wheel'||event.type==='contextmenu')event.preventDefault();
    if(event.type==='keydown'){
      if(event.code==='KeyH'&&!event.repeat){event.preventDefault();document.body.classList.toggle('clean');textureRetry.blur();}
      else if(!['Tab','Enter','Space'].includes(event.code))event.preventDefault();
    }
  }
  for(const name of ['pointerdown','pointerup','pointermove','mousedown','mouseup','mousemove','focusin','keydown','keyup','wheel','contextmenu'])textureNotice.addEventListener(name,containTextureInput,{passive:false});
  textureRetry.addEventListener('click',event=>{event.stopPropagation();window.gameDiagnostics?.controls?.reset();window.WebRelease?.textures?.retryMissing();textureState=window.WebRelease?.textures?.diagnostics()||textureState;renderTextures();});
  const observer=new MutationObserver(()=>{if(detail.textContent!==last){last=detail.textContent;stageAt=performance.now();}});observer.observe(detail,{childList:true,characterData:true,subtree:true});
  const timer=setInterval(()=>{
    const seconds=Math.floor((performance.now()-started)/1000),stalled=performance.now()-stageAt>30000;
    elapsed.textContent=`已等待 ${seconds} 秒 · ${original?'原始清晰度':'快速加载'}`+(stalled?(original?' · 此步骤耗时较长，可重试或切换快速加载。':' · 此步骤耗时较长，仍在尝试加载；也可检查网络后重试。'):'');
    if(stalled)retry.hidden=false;
  },1000);
  function stop(){complete=true;clearInterval(timer);observer.disconnect();textureState=window.WebRelease?.textures?.diagnostics()||textureState;renderTextures();}
  function fail(message){if(complete)return;detail.textContent=message;retry.hidden=false;clearInterval(timer);observer.disconnect();}
  window.addEventListener('amaurot:ready',stop,{once:true});
  window.addEventListener('error',event=>{if(event.target?.tagName==='SCRIPT')fail('程序文件下载失败，请点击重新加载。');else if(event.message)fail('启动未完成：'+event.message);},true);
  window.addEventListener('unhandledrejection',event=>fail('启动未完成：'+(event.reason?.message||'资源加载失败，请重试。')));
  window.addEventListener('webglcontextlost',()=>fail('显卡暂时无法继续绘制。请关闭其他大型网页后重新加载。'),true);
  window.addEventListener('pagehide',()=>{clearTimeout(textureTimer);clearInterval(timer);observer.disconnect();},{once:true});
})();
