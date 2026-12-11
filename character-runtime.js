/* Local character packages. Three.js r160; eight original skin influences. */
(() => {
  'use strict';
  const T = THREE, cache = new Map();
  const skipShader = /characterocclusion|charactertattoo/;
  function decode(text, Type) {
    const bytes = Uint8Array.from(atob(text), c => c.charCodeAt(0));
    return new Type(bytes.buffer);
  }
  function color(value, fallback) { return new T.Color(value == null ? fallback : value); }
  function makeClip(name, data, pack) {
    const byName = new Map(pack.rig.bones.map(b => [b.name, b]));
    const tracks = data.tracks.filter(track => byName.has(track.name)).map(track => {
      let values = track.values;
      // Keep animation-local root motion in place. The simulation owns root.position.
      // Pelvis and vertical motion remain intact, including real dance choreography.
      if (track.attribute === 'position' && byName.get(track.name).parent == null) {
        const rest = byName.get(track.name).position;
        values = [...track.values];
        for (let i = 0; i < values.length; i += 3) { values[i] = rest[0]; values[i + 2] = rest[2]; }
      }
      const Track = track.attribute === 'quaternion' ? T.QuaternionKeyframeTrack : T.VectorKeyframeTrack;
      return new Track(track.name + '.' + track.attribute, track.times, values);
    });
    return new T.AnimationClip(name, data.duration, tracks);
  }
  async function load(baseURL, renderer) {
    const url = new URL(baseURL.endsWith('/') ? baseURL : baseURL + '/', document.baseURI).href;
    if (cache.has(url)) return cache.get(url);
    const pending = (async () => {
      const response = await fetch(new URL('pack.json', url));
      if (!response.ok) throw new Error('人物包加载失败：' + response.status + ' ' + url);
      const pack = await response.json();
      if (!pack.rig?.bones?.length || !pack.models?.length) throw new Error('人物包缺少网格或骨架：' + url);
      const loader = new T.TextureLoader(), used = new Set(pack.materials.map(m => m.map).filter(n => n != null));
      const hairMaps = new Set(pack.materials.filter(m => m.hair || m.shader === 'hair.shpk').map(m => m.map));
      const textures = await Promise.all(pack.textures.map(async (data, i) => {
        if (!used.has(i)) return null;
        const texture = await loader.loadAsync(new URL(data.file, url).href);
        // hair normal RGB carries data: B=highlight influence, A=opacity.
        texture.colorSpace = hairMaps.has(i) ? T.NoColorSpace : T.SRGBColorSpace;
        texture.wrapS = texture.wrapT = T.RepeatWrapping;
        texture.flipY = false;
        texture.anisotropy = renderer ? Math.min(4, renderer.capabilities.getMaxAnisotropy()) : 1;
        return texture;
      }));
      const geometries = pack.models.map((model, i) => model.meshes.map((part, j) => {
        const geometry = new T.BufferGeometry();
        geometry.setAttribute('position', new T.BufferAttribute(decode(part.position, Float32Array), 3));
        geometry.setAttribute('uv', new T.BufferAttribute(decode(part.uv, Float32Array), 2));
        if (part.normal) geometry.setAttribute('normal', new T.BufferAttribute(decode(part.normal, Float32Array), 3));
        const originalIndices=decode(part.index, Uint16Array),faceRule=/^player/.test(pack.id||'')?window.CharacterCleanFaceParts?.[model.path]?.[j]:null;
        let visibleIndices=originalIndices;
        if(faceRule?.hide?.length){
          if(faceRule.expectedCount!==originalIndices.length)throw Error('脸部子网格索引与原版资源不匹配：'+model.path);
          visibleIndices=Uint16Array.from(originalIndices.filter((_,at)=>!faceRule.hide.some(([offset,length])=>at>=offset&&at<offset+length)));
        }
        geometry.userData.originalIndexCount=originalIndices.length;geometry.userData.hiddenFaceIndices=originalIndices.length-visibleIndices.length;
        geometry.setIndex(new T.BufferAttribute(visibleIndices, 1));
        if (!part.normal) geometry.computeVertexNormals();
        const skin = pack.rig.meshes[i][j], indices = decode(skin.indices, Uint16Array), weights = decode(skin.weights, Float32Array);
        const n = geometry.attributes.position.count, influences = indices.length / n;
        if (influences !== 8 && influences !== 4) throw new Error('不支持的蒙皮权重数量：' + influences);
        for (let half = 0; half < 2; half++) {
          const joint = new Uint16Array(n * 4), weight = new Float32Array(n * 4);
          for (let v = 0; v < n; v++) for (let k = 0; k < 4; k++) {
            const influence = half * 4 + k;
            if (influence < influences) { joint[v * 4 + k] = indices[v * influences + influence]; weight[v * 4 + k] = weights[v * influences + influence]; }
          }
          geometry.setAttribute(half ? 'skinIndex2' : 'skinIndex', new T.BufferAttribute(joint, 4));
          geometry.setAttribute(half ? 'skinWeight2' : 'skinWeight', new T.BufferAttribute(weight, 4));
        }
        geometry.computeBoundingBox();geometry.computeBoundingSphere();
        return geometry;
      }));
      const clips = new Map(Object.entries(pack.clips || {}).map(([name, data]) => [name, makeClip(name, data, pack)]));
      return { pack, textures, geometries, clips, baseURL: url, instances:0, disposed:false };
    })();
    cache.set(url, pending);
    try { return await pending; } catch (error) { cache.delete(url); throw error; }
  }
  function materialFor(source, resources, options) {
    const pack = resources.pack, isEmet = /emet/i.test(pack.id || '');
    const editable = /^player/.test(pack.id || '');
    const isHair = source.hair || source.shader === 'hair.shpk', isSkin = source.skin || source.shader === 'skin.shpk';
    const opacity = T.MathUtils.clamp(options.opacity ?? 1, 0, 1);
    const m = new T.MeshStandardMaterial({ color: 0xffffff, map: source.map == null ? null : resources.textures[source.map],
      roughness: isHair ? .7 : .85, metalness: 0, side: T.DoubleSide, alphaTest: isSkin || source.shader === 'iris.shpk' ? 0 : .25,
      opacity, transparent: opacity < 1, depthWrite: opacity >= 1 });
    const defaults = pack.defaults || {};
    const hairColor = color(options.hairColor ?? defaults.hairColor, isEmet ? '#241b20' : '#493428');
    const highlightColor = color(options.highlightColor ?? defaults.highlightColor, isEmet ? '#e5e4d9' : hairColor);
    const skinColor = color(options.skinColor ?? defaults.skinColor, '#e5b99e');
    const eyeColor = color(options.eyeColor ?? defaults.eyeColor, isEmet ? '#bf9a4f' : '#6c5b43');
    const reference = source.skinReference || window.CharacterAppearanceReferences?.[source.path];
    const skinTarget = color(null,'#bfa68f'),skinEnabled={value:0};
    // Emet textures already contain their original skin tone. Tint only if explicitly supplied.
    if (isSkin && (source.skinReference || options.skinColor != null || defaults.skinColor != null)) m.color.copy(skinColor);
    const originalSkinColor=m.color.clone();
    if(editable&&isSkin&&reference)m.color.set(0xffffff);
    if (isHair) m.alphaTest = .3;
    if (source.shader === 'iris.shpk') m.roughness = .32;
    m.userData.source = source;
    m.onBeforeCompile = shader => {
      if (isHair) {
        shader.uniforms.characterHairColor = { value: hairColor };
        shader.uniforms.characterHighlightColor = { value: highlightColor };
        shader.fragmentShader = 'uniform vec3 characterHairColor;\nuniform vec3 characterHighlightColor;\n' + shader.fragmentShader;
        shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>',
          '#ifdef USE_MAP\nvec4 hairData=texture2D(map,vMapUv);\ndiffuseColor.a*=hairData.a;\n' +
          'vec3 hairPigment=mix(characterHairColor,characterHighlightColor,clamp(hairData.b,0.0,1.0));\n' +
          'diffuseColor.rgb*=hairPigment*(0.7+hairData.g*0.5);\n#endif');
      } else if (editable && isSkin && reference) {
        shader.uniforms.appearanceSkinColor={value:skinTarget};shader.uniforms.appearanceSkinEnabled=skinEnabled;
        shader.uniforms.appearanceSkinReference={value:new T.Color().fromArray(reference).convertSRGBToLinear()};
        shader.uniforms.appearanceOriginalSkin={value:originalSkinColor};
        shader.fragmentShader='uniform vec3 appearanceSkinColor;\nuniform float appearanceSkinEnabled;\nuniform vec3 appearanceSkinReference;\nuniform vec3 appearanceOriginalSkin;\n'+shader.fragmentShader;
        const original=source.skinReference?'mix(skinTex.rgb,appearanceOriginalSkin*skinDetail,skinTex.a)':'skinTex.rgb*appearanceOriginalSkin';
        shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',
          '#ifdef USE_MAP\nvec4 skinTex=texture2D(map,vMapUv);\nvec3 skinDetail=clamp(skinTex.rgb/max(appearanceSkinReference,vec3(0.02)),vec3(0.0),vec3(2.0));\n'+
          'vec3 originalSkin='+original+';\nvec3 tintedSkin=mix(skinTex.rgb,appearanceSkinColor*skinDetail,skinTex.a);\ndiffuseColor.rgb*=mix(originalSkin,tintedSkin,appearanceSkinEnabled);\n#endif');
      } else if (isSkin && source.skinReference) {
        m.roughness = .72;
        shader.uniforms.skinReference = { value: new T.Color().fromArray(source.skinReference).convertSRGBToLinear() };
        shader.fragmentShader = 'uniform vec3 skinReference;\n' + shader.fragmentShader;
        shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>',
          '#ifdef USE_MAP\nvec4 skinTex=texture2D(map,vMapUv);\nvec3 skinDetail=clamp(skinTex.rgb/max(skinReference,vec3(0.02)),vec3(0.0),vec3(2.0));\ndiffuseColor.rgb=mix(skinTex.rgb,diffuseColor.rgb*skinDetail,skinTex.a);\n#endif');
      } else if (source.shader === 'iris.shpk') {
        shader.uniforms.eyeColor = { value: eyeColor };
        shader.fragmentShader = 'uniform vec3 eyeColor;\n' + shader.fragmentShader;
        shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>',
          '#ifdef USE_MAP\nvec4 irisTex=texture2D(map,vMapUv);\nfloat irisRadius=length(vMapUv-vec2(0.5));\nfloat irisMask='+(editable?'smoothstep(0.095,0.12,irisRadius)*':'')+'(1.0-smoothstep(0.18,0.24,irisRadius));\ndiffuseColor.rgb*=mix(irisTex.rgb,irisTex.rgb*eyeColor*2.5,irisMask);\n#endif');
      }
      if(editable&&(isHair||(isSkin&&reference)||source.shader==='iris.shpk')){
        const region=isHair?'1.0':isSkin?'skinTex.a*appearanceSkinEnabled':'irisMask';
        const floor=isHair?'0.58':isSkin?'0.40':'0.46';
        // The picker is an sRGB surface-colour intent, not a new light source.
        // Preserve the real lighting's luminance, texture and normal shading,
        // while removing most of the cyan cast after filmic tone mapping.
        // Dark pigments receive only a bounded, still shaded minimum luminance.
        shader.fragmentShader=shader.fragmentShader.replace('#include <tonemapping_fragment>',`#include <tonemapping_fragment>
         #ifdef USE_MAP
          float appearanceRegion=clamp(${region},0.0,1.0);
          if(appearanceRegion>0.0){
           vec3 appearanceAlbedo=max(diffuseColor.rgb,vec3(0.0));
           float appearanceAlbedoLuma=dot(appearanceAlbedo,vec3(0.2126,0.7152,0.0722));
           float appearanceDisplayLuma=dot(gl_FragColor.rgb,vec3(0.2126,0.7152,0.0722));
           float appearanceRealShade=clamp(dot(totalDiffuse,vec3(0.2126,0.7152,0.0722))/max(appearanceAlbedoLuma,0.01),0.0,1.0);
           float appearanceMinimum=appearanceAlbedoLuma*${floor}*(0.55+0.45*sqrt(appearanceRealShade));
           vec3 appearanceCalibrated=appearanceAlbedo*(max(appearanceDisplayLuma,appearanceMinimum)/max(appearanceAlbedoLuma,0.0001));
           appearanceCalibrated/=max(1.0,max(appearanceCalibrated.r,max(appearanceCalibrated.g,appearanceCalibrated.b)));
           gl_FragColor.rgb=mix(gl_FragColor.rgb,appearanceCalibrated,appearanceRegion*0.88);
          }
         #endif`);
      }
      shader.vertexShader = shader.vertexShader
        .replace('#include <skinning_pars_vertex>', '#include <skinning_pars_vertex>\nattribute vec4 skinIndex2; attribute vec4 skinWeight2;')
        .replace('#include <skinbase_vertex>', '#include <skinbase_vertex>\nmat4 boneMatE=getBoneMatrix(skinIndex2.x); mat4 boneMatF=getBoneMatrix(skinIndex2.y); mat4 boneMatG=getBoneMatrix(skinIndex2.z); mat4 boneMatH=getBoneMatrix(skinIndex2.w);')
        .replace('#include <skinnormal_vertex>', T.ShaderChunk.skinnormal_vertex.replace('skinMatrix = bindMatrixInverse', 'skinMatrix += skinWeight2.x*boneMatE+skinWeight2.y*boneMatF+skinWeight2.z*boneMatG+skinWeight2.w*boneMatH;\nskinMatrix = bindMatrixInverse'))
        .replace('#include <skinning_vertex>', T.ShaderChunk.skinning_vertex.replace('transformed =', 'skinned += boneMatE*skinVertex*skinWeight2.x+boneMatF*skinVertex*skinWeight2.y+boneMatG*skinVertex*skinWeight2.z+boneMatH*skinVertex*skinWeight2.w;\ntransformed ='));
    };
    m.customProgramCacheKey = () => 'character-eight-v3-' + (isHair ? 'hair-mask' : editable&&isSkin&&reference ? 'skin-edit-'+!!source.skinReference : source.skinReference ? 'skin-ref' : source.shader === 'iris.shpk' ? 'iris' : 'plain')+(editable?'|picker-calibration-v1':'');
    if(editable){
      const originalHair=hairColor.clone(),originalHighlight=highlightColor.clone(),originalEye=eyeColor.clone();
      m.userData.applyAppearance=selection=>{
        if(isSkin&&reference){skinEnabled.value=selection.skinColor?1:0;if(selection.skinColor)skinTarget.set(selection.skinColor);}
        if(isHair){if(selection.hairColor){hairColor.set(selection.hairColor);highlightColor.copy(hairColor);}else{hairColor.copy(originalHair);highlightColor.copy(originalHighlight);}}
        if(source.shader==='iris.shpk'){if(selection.eyeColor)eyeColor.set(selection.eyeColor);else eyeColor.copy(originalEye);}
      };
    }
    return m;
  }
  function create(resources, options = {}) {
    if(resources.disposed)throw Error('人物资源已释放，请重新加载');
    const { pack, geometries } = resources;
    const root = new T.Group();root.name = pack.id || pack.label || 'Character';root.scale.setScalar(options.scale ?? pack.scale ?? 1);
    const body = new T.Group();body.name = 'CharacterRig';root.add(body);
    const bones = pack.rig.bones.map(data => { const b = new T.Bone();b.name=data.name;b.position.fromArray(data.position);b.quaternion.fromArray(data.quaternion);b.scale.fromArray(data.scale);return b; });
    const bonesByName = new Map(bones.map(b => [b.name, b]));
    pack.rig.bones.forEach((data, i) => { const parent = data.parent ? bonesByName.get(data.parent) : body;if(!parent)throw new Error('人物骨架缺少父骨：'+data.parent);parent.add(bones[i]); });
    root.updateMatrixWorld(true);const skeleton = new T.Skeleton(bones);
    const materials = pack.materials.map(source => materialFor(source, resources, options)), meshes=[];
    const outfit=pack.outfits?.find(o=>o.id===options.outfit),modelIds=outfit?.models||pack.actor||pack.models.map((_,i)=>i);
    for (const i of modelIds) pack.models[i].meshes.forEach((part, j) => {
      if (skipShader.test(pack.materials[part.material].shader)) return;
      const mesh = new T.SkinnedMesh(geometries[i][j], materials[part.material]);mesh.frustumCulled=false;mesh.castShadow=true;mesh.receiveShadow=true;
      body.add(mesh);mesh.bind(skeleton,body.matrixWorld);meshes.push(mesh);
    });
    const mixer = new T.AnimationMixer(body), actions = new Map();let active = null, current = null, currentOnce = false;
    function play(name, config={}) {
      const clip=resources.clips.get(name);if(!clip)return false;
      const once=!!config.once;
      if(current===name && currentOnce===once && active?.isRunning() && !config.restart)return true;
      let action=actions.get(name);if(!action){action=mixer.clipAction(clip);actions.set(name,action);}
      const previous=active,fade=Math.max(0,config.fade??.16);
      action.stopFading().reset();action.enabled=true;action.clampWhenFinished=once;action.setLoop(once?T.LoopOnce:T.LoopRepeat,once?1:Infinity);action.setEffectiveWeight(1).setEffectiveTimeScale(config.speed??1).play();
      if((config.speed??1)<0)action.time=clip.duration;
      if(previous&&previous!==action&&fade>0){previous.fadeOut(fade);action.fadeIn(fade);}else{for(const old of actions.values())if(old!==action)old.stop();}
      active=action;current=name;currentOnce=once;return true;
    }
    resources.instances=(resources.instances||0)+1;let disposed=false;
    let appearance={skinColor:null,hairColor:null,eyeColor:null};
    function setAppearance(selection={}){if(disposed)return false;for(const key of Object.keys(appearance))if(key in selection){const value=selection[key];appearance[key]=typeof value==='string'&&/^#[0-9a-f]{6}$/i.test(value)?value.toLowerCase():null;}for(const material of materials)material.userData.applyAppearance?.(appearance);return {...appearance};}
    if(options.appearance)setAppearance(options.appearance);
    return { root, body, bones, bonesByName, skeleton, meshes, materials, pack, resources, play, outfit:outfit?.id||pack.outfit||pack.outfits?.[0]?.id,
      setAppearance,getAppearance(){return {...appearance};},
      update(dt){mixer.update(Math.max(0,Math.min(Number.isFinite(dt)?dt:0,.1)));},
      clipDuration(name){return resources.clips.get(name)?.duration??0;},hasClip(name){return resources.clips.has(name);},currentClip(){return current;},
      isFinished(){return !!active&&currentOnce&&!active.isRunning();},
      dispose(){if(disposed)return;disposed=true;mixer.stopAllAction();mixer.uncacheRoot(body);skeleton.dispose();materials.forEach(material=>material.dispose());root.removeFromParent();resources.instances--;}
    };
  }
  function release(resources){if(!resources||resources.instances>0||resources.disposed)return false;cache.delete(resources.baseURL);resources.geometries.flat().forEach(g=>g.dispose());resources.textures.forEach(t=>t?.dispose());resources.disposed=true;return true;}
  window.CharacterRuntime={load,create,release};
})();
