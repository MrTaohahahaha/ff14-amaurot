/* Original aetheryte mesh and atlas; authored underwater emission and soft halo. */
(() => {
 'use strict';
 const T=THREE;
 window.createCrystalGlow=function({scene,map,position}){
  const blend={value:0},entries=[],seen=new Set(),halos=[];
  const root=new T.Group();root.name='Amaurot aetheryte soft light';root.visible=false;scene.add(root);
  map.updateMatrixWorld(true);
  map.traverse(object=>{if(!object.isMesh)return;
   for(const material of Array.isArray(object.material)?object.material:[object.material]){
    if(material.name!=='n4f6_a2_cry01a'||!material.map||seen.has(material))continue;seen.add(material);
    const oldCompile=material.onBeforeCompile,oldKey=material.customProgramCacheKey;
    material.onBeforeCompile=function(shader,...args){oldCompile.call(this,shader,...args);shader.uniforms.uCrystalDepth=blend;
     shader.fragmentShader='uniform float uCrystalDepth;\n'+shader.fragmentShader;
     shader.fragmentShader=shader.fragmentShader.replace('#include <emissivemap_fragment>',`#include <emissivemap_fragment>
      #ifdef USE_MAP
      float crystalRim=pow(1.0-clamp(abs(dot(normalize(normal),normalize(vViewPosition))),0.0,1.0),2.6);
      vec3 crystalPattern=texture2D(map,vMapUv).rgb;
      totalEmissiveRadiance+=uCrystalDepth*(crystalPattern*1.15+vec3(0.035,0.20,0.42)*crystalRim);
      #endif`);
    };
    material.customProgramCacheKey=function(){return oldKey.call(this)+'|aetheryte-depth-v1';};material.needsUpdate=true;
    entries.push({material,oldCompile,oldKey});
   }
  });
  const canvas=document.createElement('canvas');canvas.width=canvas.height=128;const context=canvas.getContext('2d');
  const gradient=context.createRadialGradient(64,64,5,64,64,64);gradient.addColorStop(0,'rgba(100,195,255,.55)');gradient.addColorStop(.45,'rgba(48,144,255,.32)');gradient.addColorStop(.72,'rgba(28,115,255,.12)');gradient.addColorStop(1,'rgba(28,115,255,0)');context.fillStyle=gradient;context.fillRect(0,0,128,128);
  const texture=new T.CanvasTexture(canvas);texture.colorSpace=T.SRGBColorSpace;
  map.traverse(object=>{if(!object.isMesh||!/^n4f6_a2_aet1[bc]_/.test(object.name)||!(Array.isArray(object.material)?object.material:[object.material]).some(m=>m.name==='n4f6_a2_cry01a'))return;
   const box=new T.Box3().setFromObject(object),center=box.getCenter(new T.Vector3()),size=box.getSize(new T.Vector3());
   if(Math.hypot(center.x-position.x,center.z-position.z)>20)return;
   const material=new T.SpriteMaterial({map:texture,color:0xffffff,transparent:true,opacity:0,blending:T.AdditiveBlending,depthTest:true,depthWrite:false,fog:true,toneMapped:false});
   const sprite=new T.Sprite(material);sprite.position.copy(center);sprite.scale.set(Math.max(size.x,size.z)*1.65,size.y*1.18,1);sprite.name='Soft blue crystal halo';root.add(sprite);halos.push(sprite);
  });
  let disposed=false;
  return {update(value){if(disposed)return;blend.value=T.MathUtils.clamp(Number.isFinite(value)?value:0,0,1);root.visible=blend.value>0;for(const halo of halos)halo.material.opacity=blend.value*.7;},
   diagnostics(){return {blend:blend.value,crystalMaterials:entries.length,halos:halos.length,extraLights:0,extraDrawCalls:root.visible?halos.length:0,position:[position.x,position.y,position.z],originalGeometry:true};},
   dispose(){if(disposed)return;disposed=true;for(const e of entries){e.material.onBeforeCompile=e.oldCompile;e.material.customProgramCacheKey=e.oldKey;e.material.needsUpdate=true;}root.removeFromParent();halos.forEach(h=>h.material.dispose());texture.dispose();}
  };
 };
})();
