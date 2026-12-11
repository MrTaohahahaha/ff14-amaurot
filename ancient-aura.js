/* A faint spectral surface light for the ancient shades, with no extra draw pass. */
(() => {
 'use strict';
 window.createAncientAura=function({crowd=[]}={}){
  const entries=[],seen=new Set(),uniform={value:0};let disposed=false,actors=0,compiles=0;
  for(const npc of crowd){
   const actor=npc?.actor;if(!actor||actor.pack?.id!=='ancient')continue;actors++;
   for(const mesh of actor.meshes||[])for(const material of Array.isArray(mesh.material)?mesh.material:[mesh.material]){
    if(!material?.isMeshStandardMaterial||seen.has(material))continue;seen.add(material);
    const entry={material,oldCompile:material.onBeforeCompile,oldKey:material.customProgramCacheKey};
    entry.compile=function(shader,...args){
     // Retain the original eight-weight skinning and any existing material hooks.
     entry.oldCompile.call(this,shader,...args);
     shader.uniforms.uAncientAuraBlend=uniform;
     shader.fragmentShader='uniform float uAncientAuraBlend;\n'+shader.fragmentShader;
     shader.fragmentShader=shader.fragmentShader.replace('#include <emissivemap_fragment>',`#include <emissivemap_fragment>
      // Work in view space after the original skinned normal has been computed.
      float ancientFacing = abs(dot(normalize(normal), normalize(vViewPosition)));
      float ancientRim = pow(clamp(1.0 - ancientFacing, 0.0, 1.0), 3.0);
      float ancientClothLuma = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
      // The same material includes the white mask: only lift the dark robe.
      float ancientRobe = 1.0 - smoothstep(0.15, 0.45, ancientClothLuma);
      float ancientDetail = 0.65 + 0.35 * sqrt(clamp(ancientClothLuma * 3.0, 0.0, 1.0));
      totalEmissiveRadiance += uAncientAuraBlend * ancientRobe * ancientDetail
        * vec3(0.65, 0.68, 0.70) * (0.022 + 0.075 * ancientRim);
     `);
     compiles++;
    };
    entry.key=function(){return entry.oldKey.call(this)+'|ancient-aura-v1';};
    material.onBeforeCompile=entry.compile;material.customProgramCacheKey=entry.key;material.needsUpdate=true;entries.push(entry);
   }
  }
  return {
   update(blend){if(!disposed)uniform.value=Math.max(0,Math.min(1,Number.isFinite(blend)?blend:0));},
   diagnostics(){return {blend:uniform.value,actors,materials:entries.length,shaderCompiles:compiles,extraDrawCalls:0,usesTransparency:false,disposed};},
   dispose(){if(disposed)return;disposed=true;uniform.value=0;for(const entry of entries){
    if(entry.material.onBeforeCompile===entry.compile)entry.material.onBeforeCompile=entry.oldCompile;
    if(entry.material.customProgramCacheKey===entry.key)entry.material.customProgramCacheKey=entry.oldKey;
    entry.material.needsUpdate=true;
   }}
  };
 };
})();
