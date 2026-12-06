import * as T from './three.module.min.js';
import {W,H,CASTLE_Z,CASTLE_WIDTH,CASTLE_DEPTH,DEPLOY_LINE,troops} from './game.js?v=tactical1';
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
const holdRing = new T.RingGeometry(.33,.46,12).rotateX(-Math.PI/2);
function soldierModel(team, type='soldier', hold=false) {
  const figure = new T.Group();
  function part(geometry, x, y, z, width, height, depth) {
    const mesh = new T.Mesh(geometry, soldierPaint[team]);
    mesh.position.set(x, y, z);
    mesh.scale.set(width, height, depth);
    figure.add(mesh);
  }
  if (type === 'cavalry') {
    for (const x of [-.23,.23]) for (const z of [-.38,.38]) part(box,x,.26,z,.18,.50,.20);
    part(round,0,.63,0,.40,.34,.76);
    part(box,0,.94,.46,.34,.59,.31);
    part(round,0,1.19,.66,.23,.25,.35);
    for (const x of [-.17,.17]) part(hood,x,1.44,.55,.18,.40,.18);
    part(round,0,1.15,-.13,.28,.39,.26);
    part(helmet,0,1.56,-.10,.81,.82,.77);
    part(box,0,.56,-.70,.16,.5,.16);
    return figure;
  }
  for (const x of [-.23, .23]) part(round, x, .18, .07, .18, .18, .24);
  part(round, 0, .64, 0, .42, .50, .34);
  if (type === 'archer') {
    if (hold) figure.add(new T.Mesh(holdRing,arrowPaint));
    part(hood, 0, 1.16, 0, 1, 1, 1);
    part(bow, .41, .67, .22, 1, .76, 1);
    figure.children.at(-1).rotation.z = -Math.PI/2;
    part(box, .41, .67, .22, .038, .92, .04);
  } else part(helmet, 0, 1.12, .03, 1.1, 1, .94);
  return figure;
}
function light(s){s.add(new T.HemisphereLight(0xfff8db,0x85917b,2.0));const l=new T.DirectionalLight(0xffefd2,2.2);l.position.set(-12,25,12);s.add(l);}
export function battlefield(canvas){
 const renderer=new T.WebGLRenderer({canvas,antialias:false,alpha:true});renderer.setClearColor(0,0);const scene=new T.Scene();light(scene);
 const camera=new T.OrthographicCamera(-20,20,20,-20,.1,200);
 const batches=new Map();function tile(x,y,z,w,h,d,col){if(!batches.has(col))batches.set(col,[]);batches.get(col).push([x,y,z,w,h,d]);}
 let seed=367;function rand(){seed=(seed*1664525+1013904223)>>>0;return seed/4294967296;}
 const grass=['#8aab60','#93b667','#8eb064','#9aba6d','#88a85d'];
 const ex=W/2+2, ez=H/2+1;
 for(let x=-ex;x<=ex;x++)for(let z=-ez;z<=ez;z++){
 if(Math.abs(x)+Math.abs(z)>ex+ez-1)continue;
 const edge=Math.abs(x)===ex||Math.abs(z)===ez||Math.abs(x)+Math.abs(z)>=ex+ez-1;
 const h=edge?.8+rand()*.5:1.5;
 tile(x,-h/2-.08,z,1.01,h,1.01,rand()>.6?'#77694d':'#856e4f');
 tile(x,-.05,z,1.01,.19,1.01,grass[Math.floor(rand()*5)]);
 if(edge&&rand()>.5)tile(x,-h*.75,z,.95,.25,1.04,'#68644e');
 const path=Math.abs(x-Math.sin(z*.3)*.7)<(1.55+rand()*.7);
 if(path)tile(x,.062,z,1,.04,1,['#c4ad79','#cdb883','#d0ba84'][Math.floor(rand()*3)]);
 if(!path&&rand()>.66){const px=x+rand()*.6-.3,pz=z+rand()*.6-.3;tile(px,.11,pz,.11,.13,.11,'#708a4c');tile(px+.13,.09,pz,.09,.09,.1,'#78934d');if(rand()>.79)tile(px,.19,pz,.13,.07,.13,'#e4cf8b');}
 }
 function tree(x,z,scale){tile(x,.5*scale,z,.38*scale,scale,.38*scale,'#715136');for(let i=0;i<4;i++){const w=(2.05-i*.46)*scale;tile(x,(1+i*.51)*scale,z,w,.73*scale,w,['#476844','#527b48','#618b4f','#729a56'][i]);}}
 for(const side of [-1,1])for(let z=-ez+2;z<=ez-2;z+=2.1){if(rand()<.2)continue;tree(side*(ex-2+rand()*1.5),z+rand(),.7+rand()*.45);}
 for(let i=0;i<38;i++){const x=(W/4+rand()*W/4)*(rand()<.5?-1:1),z=(rand()-.5)*H,k=.24+rand()*.44;tile(x,.18,z,k,.4,k*.8,'#8a907a');tile(x-.23,.1,z+.18,.26,.2,.3,'#a4a68c');}
 for(const side of [-1,1]){
   const color=colors[side===1?0:1];
   for(let x=-W/2+.5;x<W/2;x+=1.1)tile(x,.12,side*DEPLOY_LINE,.72,.04,.22,color);
 }
 function castle(team){const z=team?-CASTLE_Z:CASTLE_Z,front=team?1:-1,c=colors[team];
 function b(x,y,d,w,h,l,color){tile(x,y,z+d*front,w,h,l,color);}
 b(0,.14,0,CASTLE_WIDTH,.28,CASTLE_DEPTH,'#888964');b(0,1.1,0,4.5,2,2.8,'#b9ad8d');b(0,2,0,4.6,.25,2.95,'#ddd2ae');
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
 const arrowMeshes = new Map();
 const markers = new T.InstancedMesh(box,new T.MeshBasicMaterial({color:0xe9fcc9}),32);
 markers.count=0;
 markers.frustumCulled=false;
 scene.add(markers);
 const cross = new T.Group();
 for (const angle of [-Math.PI/4,Math.PI/4]) {
   const bar=new T.Mesh(box,new T.MeshBasicMaterial({color:0xff9a81}));
   bar.scale.set(2,.04,.22);
   bar.rotation.y=angle;
   cross.add(bar);
 }
 cross.visible=false;
 scene.add(cross);
 let lastPreview=null;
 function drawPreview(preview) {
   if (preview===lastPreview) return;
   lastPreview=preview;
   const positions=preview?.positions??[];
   markers.count=Math.min(positions.length,markers.instanceMatrix.count);
   markers.material.color.setHex(preview?.ok ? 0xe9fcc9 : 0xff9a81);
   for (let i=0;i<markers.count;i++) {
     const {x,z,type}=positions[i];
     const width=troops[type].radius*(preview.ok ? 1.65 : 1);
     dummy.position.set(x,.16,z);
     dummy.scale.set(width,.04,preview.ok ? width : .18);
     dummy.updateMatrix();
     markers.setMatrixAt(i,dummy.matrix);
   }
   markers.instanceMatrix.needsUpdate=true;
   cross.visible=Boolean(preview && !preview.ok);
   if (cross.visible) cross.position.set(preview.x,.2,preview.z);
 }
 const outlinePositions=new Float32Array(4*6*6);
 const outlineGeometry=new T.BufferGeometry();
 outlineGeometry.setAttribute('position',new T.BufferAttribute(outlinePositions,3));
 const outline=new T.LineSegments(outlineGeometry,new T.LineBasicMaterial({color:0xffe19b}));
 outline.frustumCulled=false;
 scene.add(outline);
 function drawInspection(squad) {
   outline.visible=Boolean(squad);
   if (!squad) return;
   const models=squad.ids.map(id=>units.get(id)).filter(Boolean);
   if (!models.length) {outline.visible=false;return;}
   const xs=models.map(model=>model.position.x), zs=models.map(model=>model.position.z);
   const margin=troops[squad.type].radius+.25;
   const left=Math.min(...xs)-margin, right=Math.max(...xs)+margin;
   const near=Math.min(...zs)-margin, far=Math.max(...zs)+margin;
   const corners=[[left,near],[right,near],[right,far],[left,far]];
   const segments=squad.reforming ? 6 : squad.formation!=='free' && !squad.cohesive ? 2 : 1;
   let offset=0;
   for (const [i,[x,z]] of corners.entries()) {
     const [endX,endZ]=corners[(i+1)%4], dx=endX-x, dz=endZ-z;
     for (let j=0;j<segments;j++) {
       const start=j/segments, end=(j+(segments===1 ? 1 : .55))/segments;
       outlinePositions.set([x+dx*start,.24,z+dz*start,x+dx*end,.24,z+dz*end],offset);
       offset+=6;
     }
   }
   outlineGeometry.setDrawRange(0,offset/3);
   outlineGeometry.attributes.position.needsUpdate=true;
 }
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
     const landingHeight=a.missed ? .12 : 1;
     const drop=(a.height??1)-landingHeight;
     mesh.position.set(a.x+dx*t,landingHeight+drop*(1-t)+2.4*t*(1-t),a.z+dz*t);
     mesh.rotation.order='YXZ';
     mesh.rotation.y=Math.atan2(dx,dz);
     mesh.rotation.x=Math.atan2(Math.hypot(dx,dz),2.4*(1-2*t)-drop);
   }
   for (const [id,mesh] of arrowMeshes) if (!active.has(id)) {scene.remove(mesh);arrowMeshes.delete(id);}
 }
 // Store the view center relative to the full battlefield view so it survives resizing.
 let zoom=1, centerX=0, centerY=0, halfWidth, halfHeight;
 function updateProjection(){
   const margin=1-1/zoom;
   centerX=T.MathUtils.clamp(centerX,-margin,margin);
   centerY=T.MathUtils.clamp(centerY,-margin,margin);
   camera.left=(centerX-1/zoom)*halfWidth;
   camera.right=(centerX+1/zoom)*halfWidth;
   camera.top=(centerY+1/zoom)*halfHeight;
   camera.bottom=(centerY-1/zoom)*halfHeight;
   camera.updateProjectionMatrix();
 }
 function screenPoint(e,r=canvas.getBoundingClientRect()){
   return {x:(e.clientX-r.left)/r.width*2-1,y:1-(e.clientY-r.top)/r.height*2};
 }
 function resize(side){
   const w=Math.max(1,canvas.clientWidth),h=Math.max(1,canvas.clientHeight),ratio=w/h;
   const span=Math.max(H*.90+4,(W+6)/ratio);
   halfWidth=span*ratio/2;
   halfHeight=span/2;
   updateProjection();
   camera.position.set(0,53,side===1?-31:31);
   camera.lookAt(0,.55,0);
   camera.updateMatrixWorld();
   renderer.setSize(Math.max(1,Math.round(w/1.25)),Math.max(1,Math.round(h/1.25)),false);
 }
 let facing=0;new ResizeObserver(()=>resize(facing)).observe(canvas);resize(0);
 const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)');
 return {draw(s,side,preview,squad){if(side!==facing){facing=side;resize(side);}const ids=new Set(s.units.map(u=>u.id));for(const [id,m] of units)if(!ids.has(id)){scene.remove(m);units.delete(id);}
 for(const u of s.units){let m=units.get(u.id);if(!m){m=soldierModel(u.team,u.type,u.hold);scene.add(m);units.set(u.id,m);}const bob=u.hold||reducedMotion.matches?0:.055*Math.abs(Math.sin(s.time*9+u.id));m.position.set(u.x,.12+bob,u.z);m.rotation.y=u.heading;m.rotation.x=u.hit>.67?.15:0;}drawArrows(s);drawPreview(preview);drawInspection(squad);renderer.render(scene,camera);},
 reset(){
   for (const model of units.values()) scene.remove(model);
   for (const model of arrowMeshes.values()) scene.remove(model);
   units.clear();
   arrowMeshes.clear();
   drawPreview(null);
   drawInspection(null);
 },
 zoomTo(level,e){
   if(e){
     const anchor=screenPoint(e);
     const shift=1/zoom-1/level;
     centerX+=anchor.x*shift;
     centerY+=anchor.y*shift;
   }
   zoom=level;
   updateProjection();
 },
 panBy(dx,dy){
   const r=canvas.getBoundingClientRect();
   centerX-=2*dx/(r.width*zoom);
   centerY+=2*dy/(r.height*zoom);
   updateProjection();
 },
 troopAt(e,bounds,troops){
   ray.setFromCamera(screenPoint(e,bounds),camera);
   let closest, distance=Infinity;
   const hits=[];
   for(const troop of troops){
     const model=units.get(troop.id);
     // Every troop model fits within two tiles of its origin.
     if(!model || ray.ray.distanceSqToPoint(model.position)>4) continue;
     hits.length=0;
     ray.intersectObject(model,true,hits);
     if(hits[0] && hits[0].distance<distance){
       closest=troop;
       distance=hits[0].distance;
     }
   }
   return closest;
 },
 point(e){ray.setFromCamera(screenPoint(e),camera);return ray.ray.intersectPlane(plane,new T.Vector3());}};
}
