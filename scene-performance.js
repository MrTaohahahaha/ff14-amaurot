/* Static-world batching. Keeps original triangles/materials and all map locations. */
(() => {
 'use strict';
 const T=THREE;
 function optimize(source,{cellSize=256,maxBatchVertices=180000}={}){
  const started=performance.now();source.updateMatrixWorld(true);
  const meshes=[];let sourceObjects=0;source.traverse(o=>{sourceObjects++;if(o.isMesh)meshes.push(o);});
  const root=new T.Group();root.name='Batched original world';
  const instanceGroups=new Map(),mergeGroups=new Map(),box=new T.Box3(),center=new T.Vector3();
  const report={sourceObjects,sourceMeshes:meshes.length,sourceTriangles:0,resultMeshes:0,instancedGroups:0,instancedCopies:0,mergedGroups:0,mergedSources:0,preservedSources:0,cellSize};
  const triCount=o=>(o.geometry.index?.count||o.geometry.attributes.position.count)/3;
  function key(o){box.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld);box.getCenter(center);return [Math.floor(center.x/cellSize),Math.floor(center.y/cellSize),Math.floor(center.z/cellSize),o.material.id,o.castShadow?1:0,o.receiveShadow?1:0,o.renderOrder,o.layers.mask].join(':');}
  function safe(o){return !o.isSkinnedMesh&&!Array.isArray(o.material)&&!o.material.transparent&&!Object.keys(o.geometry.morphAttributes).length&&!o.geometry.groups.length&&o.matrixWorld.determinant()>0;}
  function settings(target,sourceMesh){target.castShadow=sourceMesh.castShadow;target.receiveShadow=sourceMesh.receiveShadow;target.renderOrder=sourceMesh.renderOrder;target.layers.mask=sourceMesh.layers.mask;target.userData.sourceMeshCount=1;return target;}
  function preserve(o){const m=settings(new T.Mesh(o.geometry,o.material),o);m.matrix.copy(o.matrixWorld);m.matrixAutoUpdate=false;m.visible=o.visible;root.add(m);report.preservedSources++;}
  for(const m of meshes){report.sourceTriangles+=triCount(m);if(!m.geometry.boundingBox)m.geometry.computeBoundingBox();if(!m.geometry.boundingSphere)m.geometry.computeBoundingSphere();if(!safe(m)||!m.visible){preserve(m);continue;}const k=key(m)+':g'+m.geometry.id;if(!instanceGroups.has(k))instanceGroups.set(k,[]);instanceGroups.get(k).push(m);}
  report.groupMs=performance.now()-started;
  for(const group of instanceGroups.values()){
   if(group.length>=4&&group[0].geometry.attributes.position.count>=3000){const first=group[0],m=settings(new T.InstancedMesh(first.geometry,first.material,group.length),first);for(let i=0;i<group.length;i++)m.setMatrixAt(i,group[i].matrixWorld);m.instanceMatrix.needsUpdate=true;m.computeBoundingBox();m.computeBoundingSphere();m.userData.sourceMeshCount=group.length;root.add(m);report.instancedGroups++;report.instancedCopies+=group.length;}
   else for(const o of group){const k=key(o);if(!mergeGroups.has(k))mergeGroups.set(k,[]);mergeGroups.get(k).push(o);}
  }
  function merge(group){
   if(group.length===1){preserve(group[0]);return;}
   const first=group[0],material=first.material,attrs=['position','normal','uv'];if(material.vertexColors)attrs.push('color');
   // Retain secondary UVs only when an active material map actually uses them.
   if(Object.values(material).some(value=>value?.isTexture&&value.channel===1))attrs.push('uv1');
   if(group.some(o=>attrs.some(a=>!o.geometry.getAttribute(a)))){group.forEach(preserve);return;}
   const count=group.reduce((n,o)=>n+(o.geometry.index?.count||o.geometry.attributes.position.count),0),g=new T.BufferGeometry();
   const arrays=Object.fromEntries(attrs.map(a=>[a,new Float32Array(count*first.geometry.getAttribute(a).itemSize)]));let offset=0;
   for(const o of group){const sourceGeo=o.geometry,index=sourceGeo.index,n=index?.count||sourceGeo.attributes.position.count;
    // Bulk-copy attributes and use THREE's optimized transforms rather than doing
    // dynamic attribute dispatch for every component of every triangle.
    for(const name of attrs){const original=sourceGeo.getAttribute(name),size=original.itemSize;let attr=original;
     if(name==='position'||name==='normal'){attr=original.clone();if(name==='position')attr.applyMatrix4(o.matrixWorld);else attr.applyNormalMatrix(new T.Matrix3().getNormalMatrix(o.matrixWorld));}
     const out=arrays[name],start=offset*size;
     if(!index&&!attr.normalized&&!attr.isInterleavedBufferAttribute)out.set(attr.array,start);
     else for(let i=0;i<n;i++){const src=index?index.getX(i):i;for(let k=0;k<size;k++)out[start+i*size+k]=attr.getComponent(src,k);}
    }offset+=n;
   }
   for(const name of attrs)g.setAttribute(name,new T.BufferAttribute(arrays[name],first.geometry.getAttribute(name).itemSize));
   g.computeBoundingBox();g.computeBoundingSphere();const m=settings(new T.Mesh(g,material),first);m.userData.sourceMeshCount=group.length;root.add(m);report.mergedGroups++;report.mergedSources+=group.length;
  }
  report.instanceMs=performance.now()-started-report.groupMs;
  for(const group of mergeGroups.values()){let batch=[],count=0;for(const o of group){const n=o.geometry.index?.count||o.geometry.attributes.position.count;if(count+n>maxBatchVertices&&batch.length){merge(batch);batch=[];count=0;}batch.push(o);count+=n;}if(batch.length)merge(batch);}
  report.mergeMs=performance.now()-started-report.groupMs-report.instanceMs;
  root.updateMatrixWorld(true);root.traverse(o=>{o.matrixAutoUpdate=false;o.matrixWorldAutoUpdate=false;o.matrixWorldNeedsUpdate=false;});
  report.resultMeshes=root.children.length;report.resultTriangles=root.children.reduce((n,o)=>n+triCount(o)*(o.isInstancedMesh?o.count:1),0);report.prepareMs=performance.now()-started;root.userData.performance=report;
  return {root,report};
 }
 async function warmup(renderer,scene,camera,{onProgress=()=>{},timeoutMs=2000,compileTimeoutMs=5000}={}){
  const started=performance.now(),textures=new Set();
  // Only prepare the first view. Compiling the entire city stalls entry on some GPUs.
  scene.updateMatrixWorld(true);camera.updateMatrixWorld(true);
  const frustum=new T.Frustum().setFromProjectionMatrix(new T.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse)),visible=[];
  scene.traverseVisible(o=>{if(!o.isMesh||o.frustumCulled&&!frustum.intersectsObject(o))return;visible.push(o);for(const material of (Array.isArray(o.material)?o.material:[o.material]))for(const value of Object.values(material))if(value?.isTexture)textures.add(value);});
  const pending=new Set(textures),uploaded=new Set();
  // FBX geometry resolves before its image requests. Upload all used textures while
  // the loading screen is present, so a first camera turn does not stall on uploads.
  while(pending.size&&performance.now()-started<timeoutMs){
   let batch=0;for(const texture of pending){const data=texture.image;if(!data||data.complete===false||(!data.width&&!data.data))continue;
    if(renderer.initTexture)renderer.initTexture(texture);pending.delete(texture);uploaded.add(texture);batch++;
    if(batch>=2||performance.now()-started>=timeoutMs)break;
   }
   onProgress(uploaded.size,textures.size);if(pending.size)await new Promise(resolve=>setTimeout(resolve,batch?0:30));
  }
  // Use a lightweight compilation group without moving objects out of the world.
  // The third argument supplies the actual scene's lights and fog.
  let compileTimedOut=false;
  // Characters can be replaced by the wardrobe while a driver is still compiling.
  // Only persistent world materials may outlive this bounded precompile wait.
  if(renderer.compileAsync){const view=new T.Group();view.children=visible.filter(o=>!o.isSkinnedMesh);let timer;
   try{await Promise.race([renderer.compileAsync(view,camera,scene),new Promise(resolve=>{timer=setTimeout(()=>{compileTimedOut=true;resolve();},compileTimeoutMs);})]);}finally{clearTimeout(timer);}
  }
  return {textures:textures.size,uploaded:uploaded.size,pending:pending.size,visibleMeshes:visible.length,compileTimedOut,elapsedMs:performance.now()-started};
 }
 window.ScenePerformance={optimize,warmup};
})();
