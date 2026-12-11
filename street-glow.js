/* Warm pools under original city lamps. One batched, terrain-conforming draw. */
(() => {
 'use strict';
 const T=THREE;
 window.createStreetGlow=function({scene,map,groundAt,spawn,sources=null}){
  const root=new T.Group();root.name='Original street-lamp ground illumination';root.visible=false;scene.add(root);
  const blend={value:0},patches=[],errors=[],skippedSources=[];let disposed=false,mesh=null,groundQueries=0,visualGroundQueries=0,skipped=0,coverage=null,sourceInstances=0;
  const visualBins=new Map(),visualBox=new T.Box3(),visualRay=new T.Raycaster(),down=new T.Vector3(0,-1,0),normal=new T.Vector3();let visualIndexed=false;
  function visualFloor(x,z,y){
   // Some upper decorative terraces have visible paving but no player collision.
   // Sample their actual rendered triangles, never create a floating fallback disc.
   if(!visualIndexed){visualIndexed=true;map.traverse(o=>{if(!o.isMesh||/^n4f6_a2_la0[1-4]/.test(o.name))return;visualBox.setFromObject(o);for(let bx=Math.floor(visualBox.min.x/32);bx<=Math.floor(visualBox.max.x/32);bx++)for(let bz=Math.floor(visualBox.min.z/32);bz<=Math.floor(visualBox.max.z/32);bz++){const key=bx+','+bz;if(!visualBins.has(key))visualBins.set(key,[]);visualBins.get(key).push(o);}});}
   visualGroundQueries++;visualRay.set(new T.Vector3(x,y,z),down);visualRay.near=0;visualRay.far=64;
   for(const hit of visualRay.intersectObjects(visualBins.get(Math.floor(x/32)+','+Math.floor(z/32))||[],false))if(Math.abs(normal.copy(hit.face.normal).transformDirection(hit.object.matrixWorld).y)>.65)return hit.point.y;
   return null;
  }
  const shader=new T.ShaderMaterial({
   uniforms:{uStreetBlend:blend},transparent:true,depthTest:true,depthWrite:false,side:T.FrontSide,
   // Screen-composite a bounded warm energy term over the rendered pavement.
   // Unlike pure multiplication it also illuminates dark underwater stone.
   // Detail remains proportional to (1-energy), never an opaque yellow disc.
   blending:T.CustomBlending,blendEquation:T.AddEquation,blendSrc:T.OneFactor,blendDst:T.OneMinusSrcColorFactor,
   blendEquationAlpha:T.AddEquation,blendSrcAlpha:T.ZeroFactor,blendDstAlpha:T.OneFactor,
   vertexShader:`attribute vec3 streetLocal;varying vec3 vStreetLocal;varying float vStreetDistance;
    void main(){vStreetLocal=streetLocal;vec4 world=modelMatrix*vec4(position,1.0);vStreetDistance=distance(world.xyz,cameraPosition);gl_Position=projectionMatrix*viewMatrix*world;}`,
   fragmentShader:`uniform float uStreetBlend;varying vec3 vStreetLocal;varying float vStreetDistance;
    void main(){float r=length(vStreetLocal.xy);if(r>=1.0)discard;
    float pool=exp(-3.3*r*r)*(1.0-smoothstep(0.55,1.0,r));pool*=exp(-0.000012*vStreetDistance*vStreetDistance);
    gl_FragColor=vec4(vec3(0.48,0.31,0.12)*pool*uStreetBlend*vStreetLocal.z,1.0);}`
  });
  shader.name='Warm paving reflection';shader.toneMapped=false;
  // Scene identities, not the player's initial spawn, determine coverage.
  function bake(records){
   if(disposed)return;map.updateMatrixWorld(true);
   // Recheck the source IDs against the current exported scene, not just a JSON list.
   const lampNames=new Set();map.traverse(o=>{if(/^n4f6_a2_la0[1-4]_?/.test(o.name))lampNames.add(o.name);});
   const nearest=records.filter(p=>lampNames.has(p.lamp));sourceInstances=nearest.length;
   for(const p of records)if(!lampNames.has(p.lamp))errors.push('Original lamp instance missing: '+p.lamp);
   const positions=[],locals=[];
   const floor=(x,z,y)=>{groundQueries++;const value=groundAt(x,z,y);return Number.isFinite(value)&&y-value<64?value:visualFloor(x,z,y);};
   for(const source of nearest){
    const [x,lightY,z]=source.position,ceiling=Math.min(lightY-.5,(source.lampBounds?.[0]?.[1]??lightY-2)+.5);let y=floor(x,z,ceiling);
    // A few suspended lanterns sit over the edge of the terrace, not directly
    // over its paving. Keep the light centered on the real source, but use the
    // nearest actual surface inside its footprint as the reference height.
    if(!Number.isFinite(y))outer:for(const radius of [1,2,4,6,9,12])for(let i=0;i<12;i++){
     const angle=i*Math.PI/6,value=floor(x+Math.cos(angle)*radius,z+Math.sin(angle)*radius,ceiling);
     if(Number.isFinite(value)&&lightY-value>.35&&lightY-value<64){y=value;break outer;}
    }
    if(!Number.isFinite(y)||lightY-y<.35||lightY-y>64){skipped++;skippedSources.push({lamp:source.lamp,position:source.position,ground:y,reason:'No reachable paving below original source'});continue;}
    // A lamp can project onto a narrow balustrade top at the exact center.
    // Prefer the surrounding paving level when that isolated height would make
    // almost the entire footprint disappear. Do not project through a whole floor.
    const nearby=[];for(const rr of [2,4])for(let i=0;i<8;i++){const angle=i*Math.PI/4,value=floor(x+Math.cos(angle)*rr,z+Math.sin(angle)*rr,ceiling);if(Number.isFinite(value)&&Math.abs(value-y)<8&&lightY-value>.35)nearby.push(value);}
    if(nearby.length>=6){nearby.sort((a,b)=>a-b);const median=nearby[Math.floor(nearby.length/2)];if(Math.abs(median-y)>1)y=median;}
    const radius=T.MathUtils.clamp((lightY-y)*Math.tan(Math.max(14,Math.min(50,source.cone||35))*Math.PI/360)+2,5,12),depth=radius*.86,n=16,grid=[];
    for(let j=0;j<=n;j++)for(let i=0;i<=n;i++){
     const u=i/n*2-1,v=j/n*2-1;
     if(u*u+v*v>1.15){grid.push(null);continue;}
     const px=x+u*radius,pz=z+v*depth,py=floor(px,pz,y+.45);
     grid.push(Number.isFinite(py)&&Math.abs(py-y)<1?{p:[px,py+.012,pz],uv:[u,v,1]}:null);
    }
    const before=positions.length;
    function triangle(a,b,c){
     if(!a||!b||!c)return;const h=[a.p[1],b.p[1],c.p[1]];
     // Sloping paving is valid, but stair risers and drops must not be bridged.
     if(Math.max(...h)-Math.min(...h)>.075){const mx=(a.p[0]+b.p[0]+c.p[0])/3,mz=(a.p[2]+b.p[2]+c.p[2])/3,expected=(h[0]+h[1]+h[2])/3-.012,actual=floor(mx,mz,Math.max(...h)+.3);if(!Number.isFinite(actual)||Math.abs(actual-expected)>.022)return;}
     for(const vertex of [a,b,c]){positions.push(...vertex.p);locals.push(...vertex.uv);}
    }
    for(let j=0;j<n;j++)for(let i=0;i<n;i++){const a=grid[j*(n+1)+i],b=grid[j*(n+1)+i+1],c=grid[(j+1)*(n+1)+i],d=grid[(j+1)*(n+1)+i+1];triangle(a,c,b);triangle(b,c,d);}
    if(positions.length>before)patches.push({sourceId:source.id,instanceId:source.instanceId,lamp:source.lamp,lampType:source.lampType,sourcePosition:source.position,shadePosition:source.shadePosition,center:[x,y,z],radius,triangles:(positions.length-before)/9});else{skipped++;skippedSources.push({lamp:source.lamp,position:source.position,ground:y,reason:'No paving triangles within footprint'});}
   }
   const geometry=new T.BufferGeometry();geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));geometry.setAttribute('streetLocal',new T.Float32BufferAttribute(locals,3));geometry.computeBoundingSphere();geometry.computeBoundingBox();
   mesh=new T.Mesh(geometry,shader);mesh.name='Ground-following warm pools';mesh.renderOrder=1;mesh.matrixAutoUpdate=false;root.add(mesh);root.visible=blend.value>0&&patches.length>0;
  }
  const ready=(sources?Promise.resolve(sources):fetch('assets/lighting/street-light-sources.json').then(r=>{if(!r.ok)throw Error('Street light data HTTP '+r.status);return r.json();}))
   .then(data=>{coverage=data.coverage||null;bake(Array.isArray(data)?data:data.lights);}).catch(e=>{errors.push(e.message);});
  return {ready,root,update(value){if(disposed)return;blend.value=T.MathUtils.clamp(Number.isFinite(value)?value:0,0,1);root.visible=blend.value>0&&patches.length>0;},
   diagnostics(){return {patches:patches.length,sourceInstances,coverage,drawCalls:root.visible&&patches.length?1:0,triangles:mesh?.geometry.attributes.position.count/3||0,blend:blend.value,groundQueries,visualGroundQueries,skipped,skippedSources:[...skippedSources],extraLights:0,errors:[...errors],sources:patches.map(p=>({...p}))};},
   dispose(){if(disposed)return;disposed=true;root.removeFromParent();mesh?.geometry.dispose();shader.dispose();}
  };
 };
})();
