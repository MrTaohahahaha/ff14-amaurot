/* Small startup UI; loaded before Three.js so unsupported browsers show a useful error. */
(() => {
  const started=performance.now(),detail=document.querySelector('#detail'),elapsed=document.querySelector('#load-elapsed'),retry=document.querySelector('#web-retry'),mode=document.querySelector('#texture-mode');
  const original=new URLSearchParams(location.search).get('textures')==='original';
  mode.value=original?'original':'fast';
  const switcher=document.querySelector('#texture-switch'),other=new URL(location.href);if(original)other.searchParams.delete('textures');else other.searchParams.set('textures','original');switcher.href=other.href;switcher.textContent=original?'快速加载':'原始清晰度';switcher.title='切换贴图清晰度并重新载入';
  mode.onchange=()=>{const url=new URL(location.href);if(mode.value==='original')url.searchParams.set('textures','original');else url.searchParams.delete('textures');location.assign(url.href);};
  retry.onclick=()=>location.reload();
  let stageAt=started,last=detail.textContent,complete=false;
  const observer=new MutationObserver(()=>{if(detail.textContent!==last){last=detail.textContent;stageAt=performance.now();}});observer.observe(detail,{childList:true,characterData:true,subtree:true});
  const timer=setInterval(()=>{
    const seconds=Math.floor((performance.now()-started)/1000),stalled=performance.now()-stageAt>30000;
    elapsed.textContent=`已等待 ${seconds} 秒 · ${original?'原始清晰度':'快速加载'}`+(stalled?' · 此步骤耗时较长，可重试或切换快速加载。':'');
    if(stalled)retry.hidden=false;
  },1000);
  function stop(){complete=true;clearInterval(timer);observer.disconnect();}
  function fail(message){if(complete)return;detail.textContent=message;retry.hidden=false;clearInterval(timer);observer.disconnect();}
  window.addEventListener('amaurot:ready',stop,{once:true});
  window.addEventListener('error',event=>{if(event.target?.tagName==='SCRIPT')fail('程序文件下载失败，请点击重新加载。');else if(event.message)fail('启动未完成：'+event.message);},true);
  window.addEventListener('unhandledrejection',event=>fail('启动未完成：'+(event.reason?.message||'资源加载失败，请重试。')));
  window.addEventListener('webglcontextlost',()=>fail('显卡暂时无法继续绘制。请关闭其他大型网页后重新加载。'),true);
})();
