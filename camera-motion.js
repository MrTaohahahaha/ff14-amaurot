/* Camera collision over the whole ray, with stable outward recovery and no yaw lag. */
(() => {
 'use strict';
 const T=THREE;
 function create({near,cellSize=32,padding=.25,returnTime=.12,returnSpeed=8,clearDelay=.06}={}){
  if(typeof near!=='function')throw Error('CameraMotion requires the scene collision lookup');
  const ray=new T.Raycaster(),direction=new T.Vector3(),end=new T.Vector3(),previousTarget=new T.Vector3(),lastTarget=new T.Vector3(),lastDirection=new T.Vector3(),hits=[];
  const groups=new Map();let initialized=false,distance=7,previousSafe=7,clearAge=0,lastDesired=NaN,lastSafe=7;
  const stats={raycasts:0,queryCacheHits:0,cellGroupCount:0,crossCellQueries:0,distance:7,safeDistance:7,lastZoomDelta:0};
  function candidates(target,finish){
   const x0=Math.floor(Math.min(target.x,finish.x)/cellSize),x1=Math.floor(Math.max(target.x,finish.x)/cellSize),z0=Math.floor(Math.min(target.z,finish.z)/cellSize),z1=Math.floor(Math.max(target.z,finish.z)/cellSize),key=`${x0},${x1},${z0},${z1}`;
   if(x0!==x1||z0!==z1)stats.crossCellQueries++;
   if(groups.has(key))return groups.get(key);
   const unique=new Set();for(let x=x0;x<=x1;x++)for(let z=z0;z<=z1;z++)for(const mesh of near((x+.5)*cellSize,(z+.5)*cellSize))unique.add(mesh);
   const list=[...unique];if(groups.size>=128)groups.delete(groups.keys().next().value);groups.set(key,list);stats.cellGroupCount=groups.size;return list;
  }
  function sample(target,offset,desired){
   desired=Math.max(.2,Number.isFinite(desired)?desired:7);
   if(desired===lastDesired&&target.equals(lastTarget)&&offset.equals(lastDirection)){stats.queryCacheHits++;return lastSafe;}
   direction.copy(offset).normalize();end.copy(target).addScaledVector(direction,desired);ray.set(target,direction);ray.near=.03;ray.far=desired;hits.length=0;ray.intersectObjects(candidates(target,end),false,hits);stats.raycasts++;
   // Do not force a .6m minimum through a wall closer than .6m to the head.
   lastSafe=hits.length?Math.min(desired,Math.max(.025,hits[0].distance-padding)):desired;
   lastDesired=desired;lastTarget.copy(target);lastDirection.copy(offset);return lastSafe;
  }
  function reset(){initialized=false;lastDesired=NaN;clearAge=0;}
  function update(target,offset,desired,dt){
   const safe=sample(target,offset,desired),seconds=Math.max(0,Math.min(Number.isFinite(dt)?dt:0,.1));
   if(!initialized||previousTarget.distanceToSquared(target)>64){initialized=true;distance=safe;previousSafe=safe;clearAge=0;}
   const before=distance;
   if(safe<distance){distance=safe;clearAge=0;}
   else{
    if(safe<previousSafe-.03)clearAge=0;else clearAge+=seconds;
    if(clearAge>=clearDelay){const eased=(safe-distance)*(1-Math.exp(-seconds/Math.max(.001,returnTime)));distance+=Math.min(eased,returnSpeed*seconds);}
   }
   distance=Math.min(distance,safe);previousSafe=safe;previousTarget.copy(target);
   Object.assign(stats,{distance,safeDistance:safe,lastZoomDelta:distance-before});return distance;
  }
  return {update,sample,reset,invalidate(){lastDesired=NaN;},stats};
 }
 window.CameraMotion={create};
})();
