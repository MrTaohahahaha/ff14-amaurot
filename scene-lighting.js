/* Two authored lighting presets over the same original world and draw calls. */
(() => {
 'use strict';
 const T=THREE;
 const MASKS={facade:'assets/lighting/city-facade-windows.png',lamp:'assets/lighting/city-lamp-shades.png',window:'assets/lighting/city-narrow-windows.png',inset:'assets/lighting/city-stone-insets.png'};
 function create({scene,renderer,hemisphere,light,map}){
  const original={background:scene.background.clone(),fogColor:scene.fog.color.clone(),fogDensity:scene.fog.density,sky:hemisphere.color.clone(),ground:hemisphere.groundColor.clone(),hemiIntensity:hemisphere.intensity,sun:light.color.clone(),sunIntensity:light.intensity,exposure:renderer.toneMappingExposure};
  // Reference: luminous turquoise water behind dark green-grey masonry; blue
  // window glass stays local instead of tinting the whole city saturated navy.
  const deep={background:new T.Color(0x49aaa6),fogColor:new T.Color(0x2f7773),fogDensity:.0011,sky:new T.Color(0x729d98),ground:new T.Color(0x253d35),hemiIntensity:1.05,sun:new T.Color(0x91b7aa),sunIntensity:.55,exposure:1.0};
  const affected=[],unique=new Set(),textures=[],errors=[],lampInstances=new Set();let mode='original',blend=0,target=0,disposed=false;
  map.traverse(o=>{if(o.isMesh&&/^n4f6_a2_la0[1-4]/.test(o.name))lampInstances.add(o.parent.name);});
  map.traverse(o=>{if(!o.isMesh)return;for(const material of Array.isArray(o.material)?o.material:[o.material]){
   if(unique.has(material))continue;unique.add(material);
   const name=material.name||'',kind=/^n4f6_a2_mock1[a-d]$/.test(name)?'facade':name==='n4f6_a2_la01a'?'lamp':name==='n4f6_a2_gla03a'?'glass':name==='n4f6_a2_wall7a'?'window':name==='n4f6_a2_wall6a'?'inset':null;
   if(!kind||!material.emissiveMap)continue;
   affected.push({material,kind,intensity:material.emissiveIntensity,color:material.emissive.clone(),map:material.emissiveMap,version:material.version,uniform:{value:0},extra:{value:material.emissiveMap},oldCompile:material.onBeforeCompile,oldKey:material.customProgramCacheKey});
  }});
  // All alternate samplers exist from initial compilation; changing mode only
  // changes uniforms, never adds lights, clones the world, or recompiles shaders.
  for(const entry of affected){if(entry.kind==='glass')continue;const m=entry.material;
   m.onBeforeCompile=function(shader,...args){entry.oldCompile.call(this,shader,...args);shader.uniforms.uCityDeepBlend=entry.uniform;shader.uniforms.uCityDeepEmission=entry.extra;shader.uniforms.uCityDistantWindows={value:entry.kind==='facade'?1:0};
    shader.fragmentShader='uniform float uCityDeepBlend;\nuniform float uCityDistantWindows;\nuniform sampler2D uCityDeepEmission;\n'+shader.fragmentShader;
    shader.fragmentShader=shader.fragmentShader.replace('#include <emissivemap_fragment>','#ifdef USE_EMISSIVEMAP\nvec3 cityOriginalEmission = texture2D(emissiveMap, vEmissiveMapUv).rgb;\nvec3 cityDeepEmission = texture2D(uCityDeepEmission, vEmissiveMapUv).rgb;\ntotalEmissiveRadiance *= mix(cityOriginalEmission, cityDeepEmission, uCityDeepBlend);\n#endif');
    // Only actual lit pixels on distant facade atlases retain extra contrast
    // through water. Masonry keeps the normal fog, and original mode is exact.
    const fog=T.ShaderChunk.fog_fragment.replace('gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );','float cityGlow = clamp(max(max(totalEmissiveRadiance.r, totalEmissiveRadiance.g), totalEmissiveRadiance.b) * 1.2, 0.0, 1.0);\nfloat cityLightVisibility = 0.65 * exp(-max(vFogDepth, 0.0) * 0.0003);\nfogFactor *= 1.0 - uCityDeepBlend * uCityDistantWindows * cityGlow * cityLightVisibility;\ngl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, fogFactor);');
    shader.fragmentShader=shader.fragmentShader.replace('#include <fog_fragment>',fog);
   };
   m.customProgramCacheKey=function(){return entry.oldKey.call(this)+'|city-depth-v1';};m.needsUpdate=true;
  }
  function apply(){
   scene.background.copy(original.background).lerp(deep.background,blend);scene.fog.color.copy(original.fogColor).lerp(deep.fogColor,blend);scene.fog.density=T.MathUtils.lerp(original.fogDensity,deep.fogDensity,blend);
   hemisphere.color.copy(original.sky).lerp(deep.sky,blend);hemisphere.groundColor.copy(original.ground).lerp(deep.ground,blend);hemisphere.intensity=T.MathUtils.lerp(original.hemiIntensity,deep.hemiIntensity,blend);
   light.color.copy(original.sun).lerp(deep.sun,blend);light.intensity=T.MathUtils.lerp(original.sunIntensity,deep.sunIntensity,blend);renderer.toneMappingExposure=T.MathUtils.lerp(original.exposure,deep.exposure,blend);
   for(const entry of affected){entry.uniform.value=blend;entry.material.emissive.copy(entry.color);const strength=entry.maskReady===false?entry.intensity:({glass:1.8,lamp:3.4,facade:4.2,window:1.6,inset:1.05}[entry.kind]);entry.material.emissiveIntensity=T.MathUtils.lerp(entry.intensity,strength,blend);}
  }
  for(const entry of affected)entry.maskReady=entry.kind==='glass';
  const loader=new T.TextureLoader();
  const ready=Promise.all(Object.entries(MASKS).map(async([kind,url])=>{try{
   const texture=await loader.loadAsync(url);texture.colorSpace=T.SRGBColorSpace;
   const reference=affected.find(e=>e.kind===kind)?.map;if(reference){texture.wrapS=reference.wrapS;texture.wrapT=reference.wrapT;texture.flipY=reference.flipY;texture.minFilter=reference.minFilter;texture.magFilter=reference.magFilter;texture.anisotropy=reference.anisotropy;}
   texture.needsUpdate=true;textures.push(texture);if(disposed){texture.dispose();return;}
   renderer.initTexture?.(texture);for(const entry of affected)if(entry.kind===kind)entry.extra.value=texture;
  }catch(error){errors.push(url+': '+error.message);}})).then(()=>{
   // An absent optional mask must not make whole walls emit. Retain old emission
   // strength for that entry if only the original map could be loaded.
   for(const entry of affected)entry.maskReady=entry.kind==='glass'||entry.extra.value!==entry.map;
   if(!disposed)apply();
  });
  function setMode(value,{immediate=false}={}){if(!['original','underwater'].includes(value))throw Error('Unknown lighting mode: '+value);mode=value;target=value==='underwater'?1:0;if(immediate){blend=target;apply();}return mode;}
  function update(dt){if(disposed||blend===target)return;const step=Math.max(0,Math.min(Number.isFinite(dt)?dt:0,.1))/.65;blend=target>blend?Math.min(target,blend+step):Math.max(target,blend-step);apply();}
  function diagnostics(){return {mode,blend,transition:blend!==target,windowMaterials:affected.filter(e=>e.kind!=='lamp').length,lampMaterials:affected.filter(e=>e.kind==='lamp').length,lampInstances:lampInstances.size,lampMask:MASKS.lamp,extraLights:0,errors:[...errors],materials:affected.map(e=>({name:e.material.name,kind:e.kind,intensity:e.material.emissiveIntensity,originalIntensity:e.intensity,originalMapRetained:e.material.emissiveMap===e.map,maskReady:!!e.maskReady,version:e.material.version})),environment:{background:scene.background.getHex(),fog:scene.fog.color.getHex(),fogDensity:scene.fog.density,hemiIntensity:hemisphere.intensity,sunIntensity:light.intensity,exposure:renderer.toneMappingExposure}};}
  return {ready,setMode,update,diagnostics,get mode(){return mode;},get blend(){return blend;},dispose(){disposed=true;blend=target=0;apply();for(const e of affected){e.material.onBeforeCompile=e.oldCompile;e.material.customProgramCacheKey=e.oldKey;e.material.needsUpdate=true;}textures.forEach(t=>t.dispose());}};
 }
 window.SceneLighting={create};
})();
