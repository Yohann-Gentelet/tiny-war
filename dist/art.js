import * as T from './three.module.min.js';
import {W,H} from './game.js';
const box = new T.BoxGeometry();
const colors = ['#64bdd4', '#eb7767'];
const soldierPaint = colors.map(color => new T.MeshLambertMaterial({color, flatShading:true}));
const round = new T.SphereGeometry(1, 12, 8);

// A single curved profile gives the pawn a rounded helmet and a short brim.
const helmet = new T.LatheGeometry([
  [0, -.16], [.38, -.16], [.50, -.10], [.51, -.05],
  [.44, 0], [.38, .17], [.23, .29], [0, .34]
].map(([radius, height]) => new T.Vector2(radius, height)), 12);

const hood = new T.ConeGeometry(.48,.64,8);
const bow = new T.TorusGeometry(.46,.075,4,10,Math.PI);
const arrowShape = new T.ConeGeometry(.105,.64,5);
const arrowPaint = new T.MeshBasicMaterial({color:0xffe5a0});
function soldierModel(team, type='soldier') {
  const figure = new T.Group();
  function part(geometry, x, y, z, width, height, depth) {
    const mesh = new T.Mesh(geometry, soldierPaint[team]);
    mesh.position.set(x, y, z);
    mesh.scale.set(width, height, depth);
    figure.add(mesh);
  }
  for (const x of [-.23, .23]) part(round, x, .18, .07, .18, .18, .24);
  part(round, 0, .64, 0, .42, .50, .34);
  if (type === 'archer') {
    part(hood, 0, 1.16, 0, 1, 1, 1);
    part(bow, .41, .67, .22, 1, .76, 1);
    figure.children.at(-1).rotation.z = -Math.PI/2;
    part(box, .41, .67, .22, .038, .92, .04);
  } else part(helmet, 0, 1.12, .03, 1.1, 1, .94);
  return figure;
}
function light(s){s.add(new T.HemisphereLight(0xfff8db,0x85917b,2.0));const l=new T.DirectionalLight(0xffefd2,2.2);l.position.set(-12,25,12);s.add(l);}
export function battlefield(canvas,portrait,team,archerPortrait){
 const renderer=new T.WebGLRenderer({canvas,antialias:false,alpha:true});renderer.setClearColor(0,0);const scene=new T.Scene();light(scene);
 const camera=new T.OrthographicCamera(-20,20,20,-20,.1,200);
 const batches=new Map();function tile(x,y,z,w,h,d,col){if(!batches.has(col))batches.set(col,[]);batches.get(col).push([x,y,z,w,h,d]);}
 let seed=367;function rand(){seed=(seed*1664525+1013904223)>>>0;return seed/4294967296;}
 const grass=['#8aab60','#93b667','#8eb064','#9aba6d','#88a85d'];
 for(let x=-13;x<=13;x++)for(let z=-16;z<=16;z++){
 if(Math.abs(x)>11&&Math.abs(z)>14&&Math.abs(x)+Math.abs(z)>28)continue;
 const edge=Math.abs(x)===13||Math.abs(z)===16||Math.abs(x)+Math.abs(z)>=28;
 const h=edge?.8+rand()*.5:1.5;
 tile(x,-h/2-.08,z,1.01,h,1.01,rand()>.6?'#77694d':'#856e4f');
 tile(x,-.05,z,1.01,.19,1.01,grass[Math.floor(rand()*5)]);
 if(edge&&rand()>.5)tile(x,-h*.75,z,.95,.25,1.04,'#68644e');
 const path=Math.abs(x-Math.sin(z*.3)*.7)<(1.55+rand()*.7);
 if(path)tile(x,.062,z,1,.04,1,['#c4ad79','#cdb883','#d0ba84'][Math.floor(rand()*3)]);
 if(!path&&rand()>.66){const px=x+rand()*.6-.3,pz=z+rand()*.6-.3;tile(px,.11,pz,.11,.13,.11,'#708a4c');tile(px+.13,.09,pz,.09,.09,.1,'#78934d');if(rand()>.79)tile(px,.19,pz,.13,.07,.13,'#e4cf8b');}
 }
 function tree(x,z,scale){tile(x,.5*scale,z,.38*scale,scale,.38*scale,'#715136');for(let i=0;i<4;i++){const w=(2.05-i*.46)*scale;tile(x,(1+i*.51)*scale,z,w,.73*scale,w,['#476844','#527b48','#618b4f','#729a56'][i]);}}
 for(const side of [-1,1])for(let z=-14;z<=14;z+=2.1){if(rand()<.2)continue;tree(side*(10.8+rand()*1.5),z+rand(),.7+rand()*.45);}
 for(let i=0;i<38;i++){const x=(6+rand()*5)*(rand()<.5?-1:1),z=rand()*29-14,k=.24+rand()*.44;tile(x,.18,z,k,.4,k*.8,'#8a907a');tile(x-.23,.1,z+.18,.26,.2,.3,'#a4a68c');}
 for(let x=-10.5;x<11;x+=1.1)tile(x,.1,0,.54,.03,.12,'#f1dd9d');
 function castle(team){const z=team?-12:12,front=team?1:-1,c=colors[team];
 function b(x,y,d,w,h,l,color){tile(x,y,z+d*front,w,h,l,color);}
 b(0,.14,0,5.4,.28,3.7,'#888964');b(0,1.1,0,4.5,2,2.8,'#b9ad8d');b(0,2,0,4.6,.25,2.95,'#ddd2ae');
 b(0,.79,1.44,1.22,1.52,.09,'#66533e');b(0,1.4,1.52,1.42,.29,.14,'#8f836a');
 for(const x of [-1.9,1.9])for(const d of [-1.05,1.05]){
 b(x,1.55,d,1.12,3,1.12,'#c9bf9f');b(x,2.64,d,1.37,.28,1.37,'#958e75');b(x,2.88,d,1.37,.25,1.37,'#e0d6b6');
 for(const a of [-.45,.45])for(const q of [-.45,.45])b(x+a,3.19,d+q,.42,.52,.42,'#d6ccaa');
 b(x,1.92,d+.575,.18,.55,.04,'#585747');b(x,.5,d+.57,.9,.2,.04,'#aea68a');}
 for(const x of [-1.2,-.6,0,.6,1.2])b(x,2.27,1.22,.32,.47,.36,'#dbcfac');
 b(0,3.44,-.25,.12,2.9,.12,'#665942');b(.47,4.55,-.25,.9,.65,.09,c);b(.95,4.43,-.25,.26,.45,.09,c);
 for(const x of [-1.05,1.05]){b(x,1.47,1.45,.52,.85,.1,c);b(x,1.0,1.46,.27,.2,.1,c);}
 }castle(0);castle(1);
 const dummy=new T.Object3D();for(const [col,list] of batches){const m=new T.InstancedMesh(box,new T.MeshLambertMaterial({color:col}),list.length);
 list.forEach(([x,y,z,w,h,d],i)=>{dummy.position.set(x,y,z);dummy.scale.set(w,h,d);dummy.updateMatrix();m.setMatrixAt(i,dummy.matrix);});scene.add(m);}
 const units=new Map(),ray=new T.Raycaster(),plane=new T.Plane(new T.Vector3(0,1,0),0);
 const badgeScene=new T.Scene();light(badgeScene);const k=soldierModel(team);badgeScene.add(k);const bc=new T.OrthographicCamera(-.93,.93,.94,-.94,.1,20);bc.position.set(2.4,1.75,4);bc.lookAt(0,.77,0);
 const pr=new T.WebGLRenderer({canvas:portrait,alpha:true,antialias:false});pr.setSize(76,76,false);const archerBadge=soldierModel(team,'archer');
 badgeScene.remove(k);badgeScene.add(archerBadge);pr.render(badgeScene,bc);
 archerPortrait.getContext('2d').drawImage(portrait,0,0);
 badgeScene.remove(archerBadge);badgeScene.add(k);pr.render(badgeScene,bc);
 const arrowMeshes = new Map();
 function drawArrows(s) {
   const active = new Set();
   for (const a of s.arrows ?? []) {
     active.add(a.id);
     let mesh = arrowMeshes.get(a.id);
     if (!mesh) {
       mesh = new T.Mesh(arrowShape,arrowPaint);
       scene.add(mesh);
       arrowMeshes.set(a.id,mesh);
     }
     const t = Math.min(1,Math.max(0,(s.time-a.start)/(a.end-a.start)));
     const dx=a.toX-a.x, dz=a.toZ-a.z;
     mesh.position.set(a.x+dx*t,1+2.4*t*(1-t),a.z+dz*t);
     mesh.rotation.order='YXZ';
     mesh.rotation.y=Math.atan2(dx,dz);
     mesh.rotation.x=Math.atan2(Math.hypot(dx,dz),2.4*(1-2*t));
   }
   for (const [id,mesh] of arrowMeshes) if (!active.has(id)) {scene.remove(mesh);arrowMeshes.delete(id);}
 }
 function resize(side){const w=canvas.clientWidth,h=canvas.clientHeight,ratio=w/h;const span=Math.max(34,29/ratio);camera.left=-span*ratio/2;camera.right=-camera.left;camera.top=span/2;camera.bottom=-camera.top;camera.position.set(0,53,side===1?-31:31);camera.lookAt(0,.55,0);camera.updateProjectionMatrix();camera.updateMatrixWorld();renderer.setSize(Math.max(1,Math.round(w/1.7)),Math.max(1,Math.round(h/1.7)),false);}
 let facing=0;new ResizeObserver(()=>resize(facing)).observe(canvas);resize(0);
 return {draw(s,side){if(side!==facing){facing=side;resize(side);}const ids=new Set(s.units.map(u=>u.id));for(const [id,m] of units)if(!ids.has(id)){scene.remove(m);units.delete(id);}
 for(const u of s.units){let m=units.get(u.id);if(!m){m=soldierModel(u.team,u.type);scene.add(m);units.set(u.id,m);}m.position.set(u.x,.12+.055*Math.abs(Math.sin(s.time*9+u.id)),u.z);m.rotation.y=u.heading;m.rotation.x=u.hit>.67?.15:0;}drawArrows(s);renderer.render(scene,camera);},
 point(e){const r=canvas.getBoundingClientRect();ray.setFromCamera({x:(e.clientX-r.left)/r.width*2-1,y:1-(e.clientY-r.top)/r.height*2},camera);return ray.ray.intersectPlane(plane,new T.Vector3());}};
}
