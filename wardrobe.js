/* Race/sex and five local outfit sets. Only the selected body package stays loaded. */
(() => {
 window.createWardrobe=async function({city,renderer,onOpen,onChange,onClose=()=>{}}){
  const response=await fetch('assets/characters/avatars/catalog.json');if(!response.ok)throw Error('人物衣橱目录缺失');const catalog=await response.json();
  const panel=document.querySelector('#wardrobe-panel'),race=document.querySelector('#race-select'),gender=document.querySelector('#gender-select'),outfit=document.querySelector('#outfit-select'),apply=document.querySelector('#wardrobe-apply'),toggle=document.querySelector('#wardrobe-toggle'),close=document.querySelector('#wardrobe-close'),message=document.querySelector('#wardrobe-message'),description=document.querySelector('#outfit-description');
  let open=false,busy=false;
  const colorKey='amaurot-colors-v1',colorNames={skinColor:'肤色 / 毛皮底色',hairColor:'发色',eyeColor:'瞳色'},colorInputs={},colorValues={skinColor:null,hairColor:null,eyeColor:null};
  try{const stored=JSON.parse(localStorage.getItem(colorKey)||'{}');for(const key of Object.keys(colorValues))if(/^#[0-9a-f]{6}$/i.test(stored[key]||''))colorValues[key]=stored[key].toLowerCase();}catch{}
  const colors=document.createElement('fieldset');colors.className='appearance-colors';const legend=document.createElement('legend');legend.textContent='颜色 · 即时预览';colors.appendChild(legend);
  const style=document.createElement('style');style.textContent='.appearance-colors{margin:16px 0 8px;padding:10px 12px;border:1px solid #53676d}.appearance-colors legend{padding:0 6px;color:#d8c89f}#wardrobe-panel .appearance-colors label{display:flex;align-items:center;justify-content:space-between;gap:12px;margin:8px 0}.appearance-colors input[type=color]{width:56px;height:30px;padding:2px;border:1px solid #718388;background:#152f38;cursor:pointer}.appearance-colors small{display:block;color:#a7bdc4;line-height:1.6}.appearance-colors button{margin:8px 0 0;padding:6px 10px}';document.head?.appendChild(style);
  function saveColors(){try{localStorage.setItem(colorKey,JSON.stringify(colorValues));}catch{}}
  function defaultColor(key){if(key==='skinColor'){const source=city.avatar.pack.materials.find(m=>m.skin&&m.path?.includes('/face/')),ref=source&&window.CharacterAppearanceReferences?.[source.path];return ref?'#'+ref.map(v=>Math.round(v*255).toString(16).padStart(2,'0')).join(''):'#bfa68f';}return city.avatar.pack.defaults?.[key]||(key==='hairColor'?'#40352f':'#89714d');}
  function syncColors(){for(const key of Object.keys(colorInputs))colorInputs[key].value=colorValues[key]||defaultColor(key);}
  for(const [key,name]of Object.entries(colorNames)){const label=document.createElement('label'),input=document.createElement('input');label.textContent=name;input.type='color';input.id='appearance-'+key;input.setAttribute('aria-label',name);input.oninput=()=>{if(busy)return;colorValues[key]=input.value;city.avatar.setAppearance?.(colorValues);saveColors();message.textContent='颜色已更新；更换种族或衣装后仍会保留。';};colorInputs[key]=input;label.appendChild(input);colors.appendChild(label);}
  const note=document.createElement('small');note.textContent='发色也影响眉毛及尾毛；瞳色仅调整虹膜。';colors.appendChild(note);
  const resetColors=document.createElement('button');resetColors.type='button';resetColors.id='appearance-reset';resetColors.textContent='恢复原色';resetColors.onclick=()=>{if(busy)return;for(const key of Object.keys(colorValues))colorValues[key]=null;city.avatar.setAppearance?.(colorValues);syncColors();saveColors();message.textContent='已恢复当前人物的原始颜色。';};colors.appendChild(resetColors);
  if(panel.insertBefore)panel.insertBefore(colors,apply);else panel.appendChild(colors);
  function option(parent,value,text){const el=document.createElement('option');el.value=value;el.textContent=text;parent.appendChild(el);}
  race.replaceChildren();catalog.races.forEach(r=>option(race,r.id,r.name));gender.replaceChildren();option(gender,'male','男');option(gender,'female','女');outfit.replaceChildren();catalog.outfits.forEach(o=>option(outfit,o.id,o.name));
  let saved;try{saved=JSON.parse(localStorage.getItem('amaurot-avatar-v1')||'null');}catch{}
  race.value=catalog.races.some(r=>r.id===saved?.race)?saved.race:catalog.defaultRace;gender.value=saved?.gender==='female'?'female':catalog.defaultGender;outfit.value=catalog.outfits.some(o=>o.id===saved?.outfit)?saved.outfit:catalog.defaultOutfit;
  function describe(){description.textContent=catalog.outfits.find(o=>o.id===outfit.value)?.description||'';}
  outfit.onchange=describe;describe();
  function show(value){if(busy||open===value)return;open=value;panel.hidden=!value;toggle.setAttribute('aria-expanded',String(value));if(value){onOpen();message.textContent='拖动画面可环视人物，滚轮可拉近查看。';}else{onClose();renderer.domElement.focus?.();}}
  async function change(initial=false){
   if(busy)return;busy=true;apply.disabled=true;race.disabled=gender.disabled=outfit.disabled=true;close.disabled=true;resetColors.disabled=true;Object.values(colorInputs).forEach(input=>input.disabled=true);
   const selection={race:race.value,gender:gender.value,outfit:outfit.value},person=catalog.people.find(p=>p.race===selection.race&&p.gender===selection.gender);let resources;
   try{if(!person)throw Error('未找到这个种族与性别的人物');message.textContent=`正在准备${person.name}……`;
    resources=city.avatar.pack.race===person.id&&city.avatar.pack.outfits?.length===5?city.avatar.resources:await CharacterRuntime.load(person.baseURL,renderer);
    city.changeAvatar(resources,selection.outfit);city.avatar.setAppearance?.(colorValues);syncColors();onChange();try{localStorage.setItem('amaurot-avatar-v1',JSON.stringify(selection));}catch{}
    message.textContent=`已换成${person.name} · ${catalog.outfits.find(o=>o.id===selection.outfit).name}`;
   }catch(error){if(resources&&resources!==city.avatar.resources)CharacterRuntime.release(resources);message.textContent='换装未完成：'+error.message;if(initial)throw error;}
   finally{busy=false;apply.disabled=false;race.disabled=gender.disabled=outfit.disabled=false;close.disabled=false;resetColors.disabled=false;Object.values(colorInputs).forEach(input=>input.disabled=false);}
  }
  // Keep the lazy opener intact until initialization succeeds, so a failed
  // model download can be retried without orphaned color panels or handlers.
  try{await change(true);}catch(error){colors.remove();style.remove();throw error;}
  apply.onclick=async()=>{await change();};
  toggle.onclick=()=>show(!open);close.onclick=()=>show(false);toggle.disabled=false;
  addEventListener('keydown',e=>{if(e.code==='Escape'&&open&&!busy){e.preventDefault();show(false);}});
  return {isOpen:()=>open,isBusy:()=>busy,catalog,apply:change,show,colors:()=>({...colorValues}),resetColors:()=>resetColors.onclick()};
 };
})();
