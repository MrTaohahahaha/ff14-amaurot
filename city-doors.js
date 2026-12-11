/* Original n4f6 moving door leaves; locally authored proximity and interior fill. */
(() => {
 'use strict';const T=THREE;
 window.createCityDoors=function({scene,map}){
  map.updateMatrixWorld(true);const root=new T.Group();root.name='Automatic original city doors';scene.add(root);
  const leaves=[],doors=[],colliders=[],duplicates=[],entries=[],interiors=[],uniqueLeaves=new Map(),fills=new Map();let disposed=false,removedCollision=0;
  const all=[];map.traverse(o=>all.push(o));
  const leafPattern=/^n4f6_a2_(oud[12]|ind2)([ab])_\(/;
  for(const object of all){const match=object.name.match(leafPattern);if(!match||!object.children.some(o=>o.isMesh)||!/^sgbg_n4f6_a2_(oud[12]|ind2)$/.test(object.parent?.name||''))continue;
   const pos=object.getWorldPosition(new T.Vector3()),stamp=match[1]+match[2]+pos.toArray().map(n=>Math.round(n*100)).join(',');
   if(uniqueLeaves.has(stamp)){duplicates.push(object);continue;}
   const box=new T.Box3();object.traverse(child=>{if(!child.isMesh)return;child.geometry.computeBoundingBox();const relative=new T.Matrix4().copy(object.matrixWorld).invert().multiply(child.matrixWorld);box.union(child.geometry.boundingBox.clone().applyMatrix4(relative));});
   const leaf={object,kind:match[1],side:match[2],pos,box,group:object.parent};uniqueLeaves.set(stamp,leaf);leaves.push(leaf);
  }
  const paired=new Set();
  for(const a of leaves){if(a.side!=='a'||paired.has(a))continue;
   const candidates=leaves.filter(b=>b.side==='b'&&b.kind===a.kind&&!paired.has(b)&&Math.abs(b.pos.y-a.pos.y)<1&&b.pos.distanceTo(a.pos)<18).sort((b,c)=>Number(c.group===a.group)-Number(b.group===a.group)||a.pos.distanceToSquared(b.pos)-a.pos.distanceToSquared(c.pos));
   const b=candidates[0];if(!b)continue;paired.add(a);paired.add(b);
   const center=a.pos.clone().add(b.pos).multiplyScalar(.5),axis=b.pos.clone().sub(a.pos);axis.y=0;axis.normalize();
   const pair={id:doors.length,kind:a.kind,center,axis,normal:new T.Vector3(-axis.z,0,axis.x),leaves:[a,b],amount:0,target:0,away:0};
   for(const leaf of pair.leaves){const world=leaf.object.matrixWorld.clone();root.add(leaf.object);world.decompose(leaf.object.position,leaf.object.quaternion,leaf.object.scale);leaf.object.matrixAutoUpdate=true;leaf.object.matrixWorldAutoUpdate=true;leaf.home=leaf.object.position.clone();
    const size=leaf.box.getSize(new T.Vector3()),middle=leaf.box.getCenter(new T.Vector3());leaf.travel=Math.max(6.5,size.x+.5);leaf.sign=leaf===a?-1:1;
    // Collision boxes move with the real door geometry. They are never rendered;
    // callers include these explicitly in movement, camera and sight raycasts.
    const blocker=new T.Mesh(new T.BoxGeometry(Math.max(.1,size.x),size.y,Math.max(.55,size.z)),new T.MeshBasicMaterial({side:T.DoubleSide}));blocker.position.copy(middle);blocker.visible=false;blocker.name='Door collision '+pair.id+leaf.side;leaf.object.add(blocker);colliders.push(blocker);leaf.collider=blocker;
   }doors.push(pair);
  }
  for(const duplicate of duplicates)duplicate.removeFromParent();
  // These original model suffixes are room shells, unlike the exterior tower
  // and roof models. Clone their materials so street walls stay unchanged.
  const roomNodes=all.filter(o=>/^n4f6_a2_bu(?:01b|02[bf]|04[bd])_\(/.test(o.name)&&o.children.some(m=>m.isMesh));
  for(const room of roomNodes){const roomBox=new T.Box3().setFromObject(room),matching=doors.filter(d=>Math.abs(d.center.y-roomBox.min.y)<4&&roomBox.distanceToPoint(d.center)<20);if(!matching.length)continue;
   interiors.push({name:room.name,box:roomBox,doors:matching.map(d=>d.id)});room.traverse(object=>{if(!object.isMesh)return;
    const source=Array.isArray(object.material)?object.material:[object.material];const result=source.map(original=>{
     if(fills.has(original))return fills.get(original);const material=original.clone(),oldCompile=original.onBeforeCompile,oldKey=original.customProgramCacheKey,uniform={value:.10};
     material.onBeforeCompile=function(shader,...args){oldCompile.call(this,shader,...args);shader.uniforms.uCityInteriorFill=uniform;shader.fragmentShader='uniform float uCityInteriorFill;\n'+shader.fragmentShader;shader.fragmentShader=shader.fragmentShader.replace('#include <emissivemap_fragment>','#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * vec3(1.0,0.92,0.77) * uCityInteriorFill;');};
     material.customProgramCacheKey=function(){return oldKey.call(this)+'|city-interior-fill-v1';};material.needsUpdate=true;fills.set(original,material);entries.push({original,material,uniform});return material;
    });object.material=Array.isArray(object.material)?result:result[0];
   });
  }
  root.updateMatrixWorld(true);
  function update(dt,position,waterBlend=0,occupants=[]){if(disposed)return false;const delta=Math.min(.1,Math.max(0,dt||0));let moved=false;
   for(const door of doors){let near=false;for(const p of [position,...occupants]){if(!p)continue;const dx=p.x-door.center.x,dz=p.z-door.center.z,side=Math.abs(dx*door.axis.x+dz*door.axis.z),front=Math.abs(dx*door.normal.x+dz*door.normal.z);if(side<9&&front<11&&p.y>door.center.y-3&&p.y<door.center.y+12){near=true;break;}}
    if(near){door.target=1;door.away=0;}else{door.away+=delta;if(door.away>2)door.target=0;}
    const previous=door.amount;door.amount=T.MathUtils.clamp(door.amount+(door.target?1:-1)*delta/1.1,0,1);if(previous===door.amount)continue;
    moved=true;const eased=door.amount*door.amount*(3-2*door.amount);for(const leaf of door.leaves)leaf.object.position.copy(leaf.home).addScaledVector(door.axis,leaf.sign*leaf.travel*eased);
   }
   for(const entry of entries){entry.uniform.value=T.MathUtils.lerp(.10,.18,T.MathUtils.clamp(waterBlend,0,1));entry.material.emissiveIntensity=entry.original.emissiveIntensity;entry.material.emissive?.copy(entry.original.emissive);}
   root.updateMatrixWorld(true);return moved;
  }
  function prepareCollision(collision){const remove=[];collision.traverse(o=>{if(o.isMesh&&/^n4f6_a2_(oud[12]|ind2)[ab](?:_|$)/.test(o.name))remove.push(o);});for(const o of remove)o.removeFromParent();removedCollision+=remove.length;return remove.length;}
  function diagnostics(){return {doors:doors.map(d=>({id:d.id,kind:d.kind,position:d.center.toArray(),axis:d.axis.toArray(),normal:d.normal.toArray(),amount:d.amount,target:d.target,leafNames:d.leaves.map(l=>l.object.name)})),dynamicColliders:colliders.length,duplicatesRemoved:duplicates.length,removedCollision,interiors:interiors.map(r=>({name:r.name,min:r.box.min.toArray(),max:r.box.max.toArray(),doors:r.doors})),interiorMaterials:entries.length,extraLights:0,extraInteriorDrawCalls:0};}
  return {root,update,prepareCollision,getColliders:()=>colliders,diagnostics,dispose(){if(disposed)return;disposed=true;root.removeFromParent();for(const c of colliders){c.geometry.dispose();c.material.dispose();}for(const e of entries)e.material.dispose();}};
 };
})();
