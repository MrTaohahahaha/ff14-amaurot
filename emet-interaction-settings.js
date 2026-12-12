/* Two independent controls; persistence and scheduling belong to the director. */
(() => {
 'use strict';
 window.createEmetInteractionSettings=function({director,container,onInteract=()=>{}}){
  if(!container?.appendChild||!director?.getSettings||!director?.setSettings||!director?.resetSettings)throw new TypeError('An Emet director and settings container are required');
  let disposed=false,statusTimer=null;const listeners=[],rows=[];
  function element(tag,className,text){const node=document.createElement(tag);if(className)node.className=className;if(text)node.textContent=text;return node;}
  function listen(node,type,handler){node.addEventListener(type,handler);listeners.push([node,type,handler]);}
  function interact(){if(!disposed)onInteract();}
  const panel=element('details','emet-interaction-settings');panel.id='emet-interaction-settings';
  const summary=element('summary','emet-interaction-summary'),title=element('span','emet-interaction-title','爱梅互动'),overview=element('span','emet-interaction-overview');summary.append(title,overview);panel.appendChild(summary);
  const body=element('div','emet-interaction-body');body.id='emet-interaction-body';summary.setAttribute('aria-controls',body.id);panel.appendChild(body);
  const introduction=element('p','emet-interaction-intro','日常自语与造物分别设置，立即生效。');body.appendChild(introduction);
  const configs=[
   {kind:'remarks',title:'日常自语频率',enable:'remarksEnabled',interval:'remarkInterval',min:5,max:120,label:'开启日常自语'},
   {kind:'creations',title:'造物频率',enable:'creationsEnabled',interval:'creationInterval',min:8,max:180,label:'开启造物'}
  ];
  for(const config of configs){
   const field=element('fieldset','emet-interaction-field'),legend=element('legend','',config.title);field.appendChild(legend);
   const top=element('div','emet-interaction-row'),enableLabel=element('label','emet-interaction-switch'),enabled=element('input');enabled.type='checkbox';enabled.id='emet-'+config.kind+'-enabled';enableLabel.htmlFor=enabled.id;enableLabel.append(enabled,element('span','',config.label));
   const output=element('output','emet-interaction-value');output.id='emet-'+config.kind+'-value';top.append(enableLabel,output);field.appendChild(top);
   const range=element('input','emet-interaction-range');range.type='range';range.id='emet-'+config.kind+'-interval';range.min=String(config.min);range.max=String(config.max);range.step='1';range.setAttribute('aria-label',config.title+'间隔');range.setAttribute('aria-describedby','emet-interaction-timing');output.setAttribute('for',range.id);field.appendChild(range);
   const scale=element('div','emet-interaction-scale');scale.append(element('span','','频繁 · '+config.min+' 秒'),element('span','','偶尔 · '+config.max+' 秒'));field.appendChild(scale);body.appendChild(field);
   rows.push({config,field,enabled,range,output});
   listen(enabled,'change',()=>{if(disposed)return;interact();director.setSettings({[config.enable]:enabled.checked});sync();});
   listen(range,'input',()=>{if(disposed)return;interact();director.setSettings({[config.interval]:Number(range.value)});sync();});
  }
  const creationStatus=element('p','emet-creation-status');creationStatus.id='emet-creation-status';creationStatus.setAttribute('role','timer');rows.find(row=>row.config.kind==='creations').field.appendChild(creationStatus);
  const timing=element('p','emet-interaction-note','越短越频繁。自语间隔会小幅浮动；造物在18秒演出结束后，准确等待所设秒数。');timing.id='emet-interaction-timing';body.appendChild(timing);
  body.appendChild(element('p','emet-interaction-note','造物时间到了，途中也会暂时停步，结束后继续原路线。普通自语开关不影响造物台词；造物时会暂停普通自语，响指声由音效设置控制，手动交谈仍可用。'));
  const footer=element('div','emet-interaction-footer'),reset=element('button','','恢复默认');reset.id='emet-interaction-reset';reset.type='button';footer.append(reset,element('span','emet-interaction-saved','选择会自动保存'));body.appendChild(footer);
  listen(reset,'click',()=>{if(disposed)return;interact();director.resetSettings();sync();});
  // Keep native range arrows, checkbox Space and summary Enter/Space working;
  // stop those keys (and H/M/WASD) before they reach the game's window handlers.
  listen(panel,'pointerdown',event=>{event.stopPropagation();interact();});
  listen(panel,'focusin',interact);
  listen(panel,'keydown',event=>{event.stopPropagation();interact();if(event.key==='Escape'&&panel.open){event.preventDefault();panel.open=false;summary.focus();}});
  listen(panel,'keyup',event=>event.stopPropagation());
  listen(panel,'wheel',event=>event.stopPropagation());
  function refreshCreationStatus(){
   if(disposed)return;const status=director.getCreationStatus?.()||{phase:'unavailable',remaining:null,reason:'造物状态正在准备'};
   const seconds=Number.isFinite(status.remaining)?Math.max(0,Math.ceil(status.remaining)):null,reason=status.reason||'';let text;
   if(status.phase==='disabled')text='造物已关闭';
   else if(status.phase==='performing')text=seconds===null?'正在造物':'正在造物：剩余 '+seconds+' 秒';
   else if(status.phase==='waiting')text=seconds===null?(reason||'等待下一次造物'):'下一次造物：'+seconds+' 秒';
   else if(status.phase==='paused')text='暂停：'+(reason||'正在交谈或换装');
   else if(status.phase==='loading')text='正在准备造物'+(reason?' · '+reason:'');
   else if(status.phase==='error')text='造物暂不可用：'+(reason||'请稍后重试');
   else if(status.phase==='transition')text='正在衔接动作'+(reason?' · '+reason:'');
   else text=reason||'当前无法造物';
   if(creationStatus.textContent!==text)creationStatus.textContent=text;
   creationStatus.setAttribute('data-phase',status.phase);
  }
  function stopStatusTimer(){if(statusTimer!==null){clearInterval(statusTimer);statusTimer=null;}}
  function updateStatusTimer(){
   stopStatusTimer();if(disposed||!panel.open)return;refreshCreationStatus();
   statusTimer=setInterval(()=>{if(!panel.open){stopStatusTimer();return;}refreshCreationStatus();},250);
  }
  listen(panel,'toggle',updateStatusTimer);
  function sync(){
   if(disposed)return;const settings=director.getSettings();
   for(const {config,field,enabled,range,output}of rows){const value=settings[config.interval],on=settings[config.enable],approx=config.kind==='remarks'?'约 ':'';enabled.checked=on;range.value=String(value);range.disabled=!on;field.classList.toggle('is-off',!on);output.textContent=on?approx+value+' 秒':'已关闭';range.setAttribute('aria-valuetext','每段结束后等待'+approx+value+' 秒');}
   overview.textContent=(settings.remarksEnabled?'自语 '+settings.remarkInterval+'秒':'自语关闭')+' · '+(settings.creationsEnabled?'造物 '+settings.creationInterval+'秒':'造物关闭');
   refreshCreationStatus();
  }
  container.appendChild(panel);sync();
  return {sync,dispose(){if(disposed)return;disposed=true;stopStatusTimer();for(const [node,type,handler]of listeners)node.removeEventListener(type,handler);panel.remove();}};
 };
})();
