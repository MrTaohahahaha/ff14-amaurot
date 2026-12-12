/* Ten small, authored aether studies. Geometry is allocated once and reused. */
(() => {
 'use strict';
 const T=THREE;
 window.createEmetConstructs=function({root}){
  const groups=new Map(),materials=[],geometries=[];
  function material(color){const m=new T.MeshStandardMaterial({color,emissive:color,emissiveIntensity:.32,roughness:.65,metalness:.12,transparent:true,opacity:.8,depthWrite:false});materials.push(m);return m;}
  const silver=material(0xb5e5de),gold=material(0xd8c99a),blue=material(0x75adb5),pale=material(0x94c5c6);pale.side=T.DoubleSide;
  function mesh(geometry,mat,parent,position=[0,0,0],scale=[1,1,1]){geometries.push(geometry);const m=new T.Mesh(geometry,mat);m.position.fromArray(position);m.scale.fromArray(scale);parent.add(m);return m;}
  function group(id){const g=new T.Group();g.name='Creation-'+id;g.visible=false;root.add(g);groups.set(id,g);return g;}
  function polygon(points,mat,parent){const shape=new T.Shape();shape.moveTo(points[0][0],points[0][1]);for(let i=1;i<points.length;i++)shape.lineTo(points[i][0],points[i][1]);shape.closePath();return mesh(new T.ShapeGeometry(shape),mat,parent);}
  function rod(a,b,radius,mat,parent){const from=new T.Vector3(...a),to=new T.Vector3(...b),delta=to.sub(from),length=delta.length();const m=mesh(new T.CylinderGeometry(radius,radius,length,5),mat,parent);m.position.copy(from).addScaledVector(delta,.5);m.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),delta.normalize());return m;}

  const bird=group('bird');mesh(new T.SphereGeometry(.15,12,8),silver,bird,[0,0,0],[.7,.75,1.35]);mesh(new T.SphereGeometry(.075,10,8),silver,bird,[0,.1,.18]);const beak=mesh(new T.ConeGeometry(.025,.1,6),gold,bird,[0,.08,.27]);beak.rotation.x=Math.PI/2;
  const birdWings=[];for(const side of [-1,1]){const wing=new T.Group();wing.position.set(side*.06,.01,0);bird.add(wing);const feather=polygon([[0,0],[side*.42,.1],[side*.32,-.18],[0,-.11]],pale,wing);feather.rotation.x=Math.PI/2;birdWings.push(wing);}
  const birdTail=polygon([[-.06,0],[.06,0],[.09,-.18],[-.09,-.18]],pale,bird);birdTail.rotation.x=Math.PI/2;birdTail.position.z=-.14;

  const flower=group('flower');mesh(new T.CylinderGeometry(.018,.022,.4,6),blue,flower,[0,-.16,0]);mesh(new T.SphereGeometry(.085,10,8),gold,flower,[0,.08,0]);const petals=[];for(let i=0;i<5;i++){const a=i*Math.PI*2/5,p=mesh(new T.SphereGeometry(.115,8,6),silver,flower,[Math.sin(a)*.14,.07,Math.cos(a)*.14],[.7,.25,1.25]);p.rotation.y=a;petals.push(p);}
  const leaf=mesh(new T.SphereGeometry(.08,8,6),blue,flower,[.055,-.2,0],[1.1,.25,.45]);leaf.rotation.z=.5;

  const tower=group('tower');for(let i=0;i<4;i++)mesh(new T.BoxGeometry(.32-i*.065,.15,.32-i*.065),i%2?gold:silver,tower,[0,i*.15-.22,0]);mesh(new T.ConeGeometry(.085,.25,4),silver,tower,[0,.49,0]);
  for(const side of [-1,1])for(let i=0;i<3;i++)mesh(new T.BoxGeometry(.017,.075,.003),blue,tower,[side*.075,-.22+i*.15,.163-i*.0325]);

  const crystal=group('crystal');const crystalBody=mesh(new T.OctahedronGeometry(.22,0),gold,crystal,[0,0,0],[.65,1.35,.65]);const crystalRing=mesh(new T.TorusGeometry(.31,.009,5,32),blue,crystal);crystalRing.rotation.x=.9;

  const butterfly=group('butterfly');const butterflyBody=mesh(new T.CylinderGeometry(.018,.024,.25,6),gold,butterfly);butterflyBody.rotation.x=Math.PI/2;mesh(new T.SphereGeometry(.032,8,6),gold,butterfly,[0,0,.145]);const butterflyWings=[];
  for(const side of [-1,1]){const hinge=new T.Group();hinge.position.x=side*.02;butterfly.add(hinge);const wing=polygon([[0,.11],[side*.16,.29],[side*.34,.2],[side*.32,.05],[side*.18,-.01],[side*.29,-.15],[side*.22,-.28],[side*.08,-.2],[0,-.08]],pale,hinge);wing.rotation.x=Math.PI/2;
   const eye=mesh(new T.SphereGeometry(.05,8,6),blue,hinge,[side*.22,.008,.12],[1,.15,1]);eye.rotation.x=.05;butterflyWings.push(hinge);
   rod([side*.012,0,.15],[side*.065,.025,.25],.006,gold,butterfly);
  }

  const fish=group('fish');mesh(new T.SphereGeometry(.18,12,8),silver,fish,[.02,0,0],[1.55,.8,.48]);const fishTail=new T.Group();fishTail.position.x=-.22;fish.add(fishTail);polygon([[0,0],[-.19,.14],[-.14,0],[-.19,-.14]],pale,fishTail);
  const dorsal=polygon([[-.1,0],[.05,.1],[.13,0]],pale,fish);dorsal.position.y=.12;
  const ventral=polygon([[-.06,0],[-.12,-.08],[.08,0]],pale,fish);ventral.position.y=-.1;
  for(const side of [-1,1])mesh(new T.SphereGeometry(.018,8,6),gold,fish,[.19,.03,side*.055]);

  const lantern=group('lantern');const lanternBody=new T.Group();lantern.add(lanternBody);
  mesh(new T.CylinderGeometry(.12,.14,.29,6),silver,lanternBody);mesh(new T.ConeGeometry(.19,.16,6),blue,lanternBody,[0,.215,0]);mesh(new T.CylinderGeometry(.17,.13,.055,6),gold,lanternBody,[0,-.175,0]);
  for(let i=0;i<4;i++){const a=(i+.5)*Math.PI/2;mesh(new T.CylinderGeometry(.009,.009,.36,5),gold,lanternBody,[Math.sin(a)*.13,0,Math.cos(a)*.13]);}
  const lanternHandle=mesh(new T.TorusGeometry(.07,.009,5,20),gold,lanternBody,[0,.345,0]);mesh(new T.OctahedronGeometry(.035),gold,lanternBody,[0,-.245,0],[.7,1.6,.7]);

  const book=group('book');
  mesh(new T.BoxGeometry(.028,.055,.4),gold,book);
  for(const side of [-1,1]){const half=new T.Group();half.rotation.z=side*.16;book.add(half);mesh(new T.BoxGeometry(.25,.023,.39),blue,half,[side*.135,-.025,0]);mesh(new T.BoxGeometry(.225,.035,.35),silver,half,[side*.13,.006,0]);
   for(let i=0;i<3;i++)mesh(new T.BoxGeometry(.145,.002,.004),gold,half,[side*.13,.025,-.09+i*.085]);
  }
  const turningPage=new T.Group();turningPage.position.y=.035;book.add(turningPage);const page=mesh(new T.PlaneGeometry(.23,.35),pale,turningPage,[.12,0,0]);page.rotation.x=-Math.PI/2;

  const hourglass=group('hourglass');const glass=new T.Group();hourglass.add(glass);
  for(const side of [-1,1]){mesh(new T.CylinderGeometry(.19,.19,.04,12),gold,glass,[0,side*.3,0]);const cage=mesh(new T.ConeGeometry(.14,.27,12,1,true),pale,glass,[0,side*.145,0]);cage.rotation.z=side>0?Math.PI:0;}
  for(let i=0;i<4;i++){const a=i*Math.PI/2+.785;mesh(new T.CylinderGeometry(.012,.012,.6,5),blue,glass,[Math.cos(a)*.155,0,Math.sin(a)*.155]);}
  const topSand=mesh(new T.ConeGeometry(.095,.18,10),gold,glass,[0,.19,0]);topSand.rotation.z=Math.PI;
  const bottomSand=mesh(new T.ConeGeometry(.095,.18,10),gold,glass,[0,-.22,0]);const grains=[];for(let i=0;i<5;i++)grains.push(mesh(new T.OctahedronGeometry(.009),gold,glass));

  const constellation=group('constellation'),starFigure=new T.Group();constellation.add(starFigure);
  const starPositions=[[-.3,-.08,.04],[-.13,.19,-.03],[.04,.08,.07],[.22,.27,0],[.31,-.05,-.03],[.12,-.23,.04]],stars=[];
  for(let i=0;i<starPositions.length;i++){stars.push(mesh(new T.OctahedronGeometry(i===3?.045:.027),i%2?gold:silver,starFigure,starPositions[i]));if(i)rod(starPositions[i-1],starPositions[i],.004,blue,starFigure);}
  const starOrbit=mesh(new T.TorusGeometry(.37,.006,4,40),blue,constellation);starOrbit.rotation.x=.7;starOrbit.rotation.y=.25;

  function animate(id,t){
   if(id==='bird'){birdWings[0].rotation.z=Math.sin(t*8)*.55;birdWings[1].rotation.z=-Math.sin(t*8)*.55;birdTail.rotation.z=Math.sin(t*2)*.08;}
   else if(id==='flower'){for(let i=0;i<petals.length;i++)petals[i].rotation.x=Math.sin(t*1.1+i*.5)*.06;leaf.rotation.z=.5+Math.sin(t*.9)*.06;}
   else if(id==='crystal'){crystalRing.rotation.y=t*.35;crystalBody.rotation.y=-t*.18;}
   else if(id==='butterfly'){const flap=.35+Math.sin(t*6)*.55;butterflyWings[0].rotation.z=flap;butterflyWings[1].rotation.z=-flap;}
   else if(id==='fish'){fishTail.rotation.y=Math.sin(t*5)*.42;dorsal.rotation.x=Math.sin(t*2.5)*.1;ventral.rotation.x=-Math.sin(t*2.5)*.12;}
   else if(id==='lantern'){lanternBody.rotation.z=Math.sin(t*1.5)*.08;lanternHandle.rotation.y=Math.sin(t*.7)*.12;}
   else if(id==='book'){turningPage.rotation.z=.08+(Math.sin(t*.72)*.5+.5)*2.98;}
   else if(id==='hourglass'){const fill=Math.min(1,Math.max(0,t/15));topSand.scale.y=1-fill*.8;topSand.position.y=.25-topSand.scale.y*.06;bottomSand.scale.y=.2+fill*.8;bottomSand.position.y=-.28+bottomSand.scale.y*.06;for(let i=0;i<grains.length;i++){grains[i].position.set(Math.sin(i*2.4)*.012,.12-((t*.45+i*.045)%.3),Math.cos(i*2.4)*.012);}}
   else if(id==='constellation'){starFigure.rotation.y=Math.sin(t*.3)*.2;starOrbit.rotation.z=t*.15;for(let i=0;i<stars.length;i++)stars[i].scale.setScalar(.86+Math.sin(t*1.7+i)*.14);}
  }
  return {groups,materials,geometries,animate};
 };
})();
