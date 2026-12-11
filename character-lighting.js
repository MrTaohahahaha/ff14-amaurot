/* Underwater character fill; preserves native surface detail and existing shader hooks. */
(() => {
 'use strict';
 const T=THREE;
 window.createCharacterLighting=function({getAvatar=()=>null,getEmet=()=>null,crowd=[]}={}){
  const blend={value:0},actors=new Map(),errors=[];let disposed=false,avatar=null,emet=null,compiles=0,replacements=0;
  function strengthFor(actor,material){
   const source=material.userData.source||{};
   if(actor.pack?.id==='ancient')return .03;
   if(source.shader==='iris.shpk')return .018;
   if(source.hair||source.shader==='hair.shpk')return .035;
   if(source.skin||source.shader==='skin.shpk')return .085;
   return .055;
  }
  function attach(actor){
   if(!actor||actors.has(actor))return;
   const entries=[],seen=new Set();
   for(const mesh of actor.meshes||[])for(const material of Array.isArray(mesh.material)?mesh.material:[mesh.material]){
    if(!material?.isMeshStandardMaterial||seen.has(material))continue;seen.add(material);
    const entry={material,oldCompile:material.onBeforeCompile,oldKey:material.customProgramCacheKey,strength:{value:strengthFor(actor,material)}};
    entry.compile=function(shader,...args){
     entry.oldCompile.call(this,shader,...args);
     if(!shader.fragmentShader.includes('#include <opaque_fragment>')){const message='Character fill requires the original standard output stage';if(!errors.includes(message))errors.push(message);return;}
     shader.uniforms.uCharacterFillBlend=blend;shader.uniforms.uCharacterFillStrength=entry.strength;
     shader.fragmentShader='uniform float uCharacterFillBlend;\nuniform float uCharacterFillStrength;\n'+shader.fragmentShader;
     shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`
      // At zero the original lighting arithmetic is left entirely untouched.
      if (uCharacterFillBlend > 0.0) {
       float characterAlbedoLuma = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
       float characterLitLuma = dot(outgoingLight, vec3(0.2126, 0.7152, 0.0722));
       // Lift dark fabric through its own albedo, not a flat grey/emissive veil.
       vec3 characterDetail = diffuseColor.rgb * inversesqrt(max(characterAlbedoLuma, 0.035));
       float characterFacing = abs(dot(normalize(normal), normalize(vViewPosition)));
       float characterSoftShape = 0.72 + 0.28 * characterFacing;
       float characterHighlightRoom = 1.0 - smoothstep(0.24, 0.8, characterLitLuma);
       outgoingLight += uCharacterFillBlend * uCharacterFillStrength * characterSoftShape
         * characterHighlightRoom * characterDetail * vec3(0.94, 0.98, 1.0);
      }
      #include <opaque_fragment>`);
     compiles++;
    };
    entry.key=function(){return entry.oldKey.call(this)+'|underwater-character-fill-v1';};
    material.onBeforeCompile=entry.compile;material.customProgramCacheKey=entry.key;material.needsUpdate=true;entries.push(entry);
   }
   actors.set(actor,entries);
  }
  function detach(actor){
   const entries=actors.get(actor);if(!entries)return;
   for(const entry of entries){const material=entry.material;if(material.onBeforeCompile===entry.compile){material.onBeforeCompile=entry.oldCompile;material.needsUpdate=true;}if(material.customProgramCacheKey===entry.key)material.customProgramCacheKey=entry.oldKey;}
   actors.delete(actor);
  }
  const inhabitants=new Set(crowd.map(n=>n?.actor||n).filter(Boolean));for(const actor of inhabitants)attach(actor);
  function sync(){
   if(disposed)return;
   const nextAvatar=getAvatar(),nextEmet=getEmet();
   if(nextAvatar!==avatar){if(avatar){if(!inhabitants.has(avatar)&&avatar!==emet)detach(avatar);replacements++;}avatar=nextAvatar;attach(avatar);}
   if(nextEmet!==emet){if(emet&&!inhabitants.has(emet)&&emet!==avatar)detach(emet);emet=nextEmet;attach(emet);}
  }
  sync();
  return {
   sync,update(value){if(disposed)return;sync();blend.value=T.MathUtils.clamp(Number.isFinite(value)?value:0,0,1);},
   diagnostics(){let materials=0;for(const entries of actors.values())materials+=entries.length;return {blend:blend.value,actors:actors.size,materials,playerRace:avatar?.pack.race||null,playerOutfit:avatar?.outfit||null,replacements,shaderCompiles:compiles,extraDrawCalls:0,extraLights:0,errors:[...errors],disposed};},
   dispose(){if(disposed)return;disposed=true;blend.value=0;for(const actor of [...actors.keys()])detach(actor);inhabitants.clear();avatar=null;emet=null;}
  };
 };
})();
