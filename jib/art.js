import * as T from './three.module.min.js';
import {isCrowdFormation} from './formations.js?v=formation-cohesion1';
import {W,H,CASTLE_Z,CASTLE_WIDTH,CASTLE_DEPTH,DEPLOY_LINE,LANE_EDGE,TOWER_CAPTURE_TIME,TOWER_COOLDOWN,towersUnlocked,rallySquadKey,sameTroopGroup,troops} from './game.js?v=formation-cohesion2';
const box = new T.BoxGeometry();
const colors = ['#64bdd4', '#eb7767'];
const soldierPaint = colors.map(color => new T.MeshLambertMaterial({color, flatShading:true}));
const militiaPaint = ['#648d8b','#a67868'].map(color=>new T.MeshLambertMaterial({color,flatShading:true}));
const metalPaint = new T.MeshLambertMaterial({color:'#d2c4a0',flatShading:true});
const timberPaint = new T.MeshLambertMaterial({color:'#73543a',flatShading:true});
const horsePaint = new T.MeshLambertMaterial({color:'#4c3021',flatShading:true});
const stonePaint = new T.MeshLambertMaterial({color:'#c6b898',flatShading:true});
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
const captureRing = new T.RingGeometry(.94,1,48).rotateX(-Math.PI/2);
const spawnRing = new T.RingGeometry(.98,1,48).rotateX(-Math.PI/2);
const shieldShape = new T.CylinderGeometry(.56,.56,.15,6).rotateX(Math.PI/2);
const postShape = new T.ConeGeometry(.19,.44,5);
function soldierModel(team, type='soldier', hold=false, role, planted=false) {
  const figure = new T.Group();
  function part(geometry, x, y, z, width, height, depth, material=role==='militia' ? militiaPaint[team] : soldierPaint[team]) {
    const mesh = new T.Mesh(geometry,material);
    mesh.position.set(x, y, z);
    mesh.scale.set(width, height, depth);
    figure.add(mesh);
    return mesh;
  }
  if (type === 'cavalry') {
    for (const x of [-.23,.23]) for (const z of [-.38,.38]) part(box,x,.26,z,.18,.50,.20,horsePaint);
    part(round,0,.63,0,.40,.34,.76,horsePaint);
    part(box,0,.94,.46,.34,.59,.31,horsePaint);
    part(round,0,1.19,.66,.23,.25,.35,horsePaint);
    for (const x of [-.17,.17]) part(hood,x,1.44,.55,.18,.40,.18,horsePaint);
    part(round,0,1.15,-.13,.28,.39,.26);
    part(helmet,0,1.56,-.10,.81,.82,.77);
    part(box,0,.56,-.70,.16,.5,.16,horsePaint);
    if (role==='scout') {
      part(box,.32,1.53,-.42,.06,1.06,.06,timberPaint);
      part(box,.32,1.95,-.63,.07,.29,.45);
    }
    if (role==='heavy') {
      for (const x of [-.36,.36]) part(box,x,.69,-.02,.16,.48,.97,metalPaint);
      part(helmet,0,1.33,.68,.58,.75,.53,metalPaint);
    }
    return figure;
  }
  for (const x of [-.23, .23]) part(round, x, .18, .07, .18, .18, .24);
  part(round, 0, .64, 0, .42, .50, .34);
  if (type === 'archer') {
    if (hold) figure.add(new T.Mesh(holdRing,arrowPaint));
    part(hood, 0, 1.16, 0, 1, 1, 1);
    const bowSize=role==='longbow' ? 1.45 : role==='skirmisher' ? .74 : 1;
    part(bow,.41,.67,.22,1,.76*bowSize,bowSize).rotation.z=-Math.PI/2;
    part(box,.41,.67,.22,.038,.92*bowSize,.04,timberPaint);
    if (role==='skirmisher') part(box,-.25,.78,-.31,.24,.64,.24,timberPaint).rotation.z=-.42;
  } else {
    part(helmet,0,1.12,.03,1.1,1,.94,role==='militia' ? militiaPaint[team] : metalPaint);
    if (role==='shieldbearer') {
      part(shieldShape,0,.72,.49,.93,1.17,1,metalPaint);
      part(shieldShape,0,.72,.57,.72,.92,.35);
      part(round,0,.72,.66,.15,.15,.09,metalPaint);
    }
    if (role==='pikeman') {
      if (planted) {
        part(box,.32,.6,.87,.075,.075,2.38,timberPaint).rotation.x=.29;
        part(postShape,.32,.96,2.14,.55,.92,.55,metalPaint).rotation.x=Math.PI/2-.29;
      } else {
        part(box,.35,1.05,.27,.075,1.92,.075,timberPaint).rotation.z=-.23;
        part(postShape,.6,2.04,.27,.55,.92,.55,metalPaint).rotation.z=-.23;
      }
    }
    if (role==='engineer') {
      part(box,-.24,.73,-.37,.52,.55,.33,timberPaint);
      part(box,.41,.73,.32,.09,.91,.09,timberPaint).rotation.z=.28;
      part(box,.29,1.18,.32,.38,.15,.22,metalPaint);
    }
  }
  return figure;
}
function light(s){s.add(new T.HemisphereLight(0xfff8db,0x85917b,2.0));const l=new T.DirectionalLight(0xffefd2,2.2);l.position.set(-12,25,12);s.add(l);}
function troopOutlines(renderer,enemyColor) {
 const mask=new T.Scene(), composite=new T.Scene();
 const makeTarget=()=>new T.WebGLRenderTarget(1,1,{
   minFilter:T.NearestFilter,magFilter:T.NearestFilter,depthTexture:new T.DepthTexture(1,1)
 });
 const field=makeTarget(), marks=makeTarget(), pixel=new T.Vector2();
 const material=new T.ShaderMaterial({
   uniforms:{
     fieldColor:{value:field.texture},fieldDepth:{value:field.depthTexture},
     markColor:{value:marks.texture},markDepth:{value:marks.depthTexture},
     pixel:{value:pixel},enemyColor:{value:enemyColor}
   },
   vertexShader:`
     varying vec2 screenUv;
     void main() {
       screenUv=uv;
       gl_Position=vec4(position.xy,0.0,1.0);
     }
   `,
   fragmentShader:`
     uniform sampler2D fieldColor, fieldDepth, markColor, markDepth;
     uniform vec2 pixel;
     uniform vec3 enemyColor;
     varying vec2 screenUv;

     vec2 visibleMark(vec2 uv, float limit) {
       float depth=texture2D(markDepth,uv).r;
       float surface=min(limit,texture2D(fieldDepth,uv).r);
       return depth<1.0 && depth<=surface+0.00001 ? texture2D(markColor,uv).rg : vec2(0.0);
     }

     void main() {
       gl_FragColor=texture2D(fieldColor,screenUv);
       float depth=texture2D(fieldDepth,screenUv).r;
       // Only expand the visible silhouette into neighboring pixels.
       if (dot(visibleMark(screenUv,depth),vec2(1.0))==0.0) {
         vec2 edge=max(visibleMark(screenUv+vec2(pixel.x,0.0),depth),visibleMark(screenUv-vec2(pixel.x,0.0),depth));
         edge=max(edge,visibleMark(screenUv+vec2(0.0,pixel.y),depth));
         edge=max(edge,visibleMark(screenUv-vec2(0.0,pixel.y),depth));
         if (edge.g>0.0) gl_FragColor=vec4(enemyColor,1.0);
         else if (edge.r>0.0) gl_FragColor=vec4(1.0);
       }
       #include <colorspace_fragment>
     }
   `,
   depthTest:false,depthWrite:false
 });
 const screen=new T.Mesh(new T.PlaneGeometry(2,2),material);
 screen.frustumCulled=false;
 composite.add(screen);
 const screenCamera=new T.Camera();
 return {mask,
   draw(scene,camera) {
     const {width,height}=renderer.domElement;
     field.setSize(width,height);
     marks.setSize(width,height);
     pixel.set(1/width,1/height);
     renderer.setRenderTarget(field);
     renderer.render(scene,camera);
     renderer.setRenderTarget(marks);
     renderer.render(mask,camera);
     renderer.setRenderTarget(null);
     renderer.render(composite,screenCamera);
   }
 };
}

function grassTexture(colors,random) {
 const image=document.createElement('canvas');
 const size=image.width=image.height=128;
 const ctx=image.getContext('2d');
 ctx.fillStyle=colors[0];
 ctx.fillRect(0,0,size,size);
 for (let i=0;i<620;i++) {
   const detail=i>100;
   const x=Math.floor(random()*size), z=Math.floor(random()*size);
   const width=detail ? 1+Math.floor(random()*3) : 5+Math.floor(random()*17);
   const depth=detail ? 1+Math.floor(random()*2) : 3+Math.floor(random()*10);
   ctx.fillStyle=colors[1+Math.floor(random()*(colors.length-1))];
   for (const dx of [0,-size]) for (const dz of [0,-size]) ctx.fillRect(x+dx,z+dz,width,depth);
 }
 const texture=new T.CanvasTexture(image);
 texture.colorSpace=T.SRGBColorSpace;
 texture.wrapS=texture.wrapT=T.RepeatWrapping;
 texture.magFilter=T.NearestFilter;
 texture.minFilter=T.NearestMipmapLinearFilter;
 return texture;
}

export function battlefield(canvas,{header,reserves}){
 const renderer=new T.WebGLRenderer({canvas,antialias:false});
 renderer.setClearColor('#728b54');
 const scene=new T.Scene();light(scene);
 const camera=new T.OrthographicCamera(-20,20,20,-20,.1,200);
 const batches=new Map();function tile(x,y,z,w,h,d,col){if(!batches.has(col))batches.set(col,[]);batches.get(col).push([x,y,z,w,h,d]);}
 let seed=367;function rand(){seed=(seed*1664525+1013904223)>>>0;return seed/4294967296;}
 const groundShape=new T.PlaneGeometry(1,1).rotateX(-Math.PI/2);
 function grassPlane(colors,y) {
   const map=grassTexture(colors,rand);
   const mesh=new T.Mesh(groundShape,new T.MeshLambertMaterial({map}));
   mesh.position.y=y;
   scene.add(mesh);
   return mesh;
 }
 const outside=grassPlane(['#718b52','#749054','#6b854f','#78935a','#6e884f'],-.03);
 const clearing=grassPlane(['#8ba95e','#8eae63','#87a45a','#91ad62','#85a05a'],0);
 function sizeGrass(mesh,width,depth) {
   mesh.scale.set(width,1,depth);
   const map=mesh.material.map;
   map.repeat.set(width/24,depth/24);
   map.offset.set((1-map.repeat.x)/2,(1-map.repeat.y)/2);
 }
 sizeGrass(clearing,W,H);
 const dirt=['#c2ab75','#ccb782','#c7b17d'];
 for(let z=1-CASTLE_Z;z<CASTLE_Z;z++){
   const center=Math.sin(z*.24)*.62+Math.sin(z*.11)*.4;
   for(let x=-2;x<=2;x++) {
     if (Math.abs(x-center)<1.6+rand()*.55) tile(x,.02,z,1,.08,1,dirt[Math.floor(rand()*dirt.length)]);
   }
 }
 const leaves=[
   ['#385b3c','#426b40','#517947','#61864b'],
   ['#41683d','#527846','#618849','#729450'],
   ['#3b5f48','#48704a','#568052','#68905a']
 ];
 function tree(x,z,scale){
   tile(x,.57*scale,z,.48*scale,1.15*scale,.48*scale,'#715136');
   const shades=leaves[Math.floor(rand()*leaves.length)];
   for(let i=0;i<4;i++){
     const w=(2.65-i*.54)*scale;
     tile(x,(1.18+i*.47)*scale,z,w,.66*scale,w,shades[i]);
   }
 }
 // Keep the trunks and canopies beyond the playable rectangle.
 for(let row=0;row<5;row++){
   const margin=1.8+row*3.1, halfX=W/2+margin, halfZ=H/2+margin;
   const spacing=row<2 ? 2.45 : 3.4;
   for(const side of [-1,1]){
     for(let x=-halfX;x<=halfX;x+=spacing){
       if(row>1 && rand()<.2)continue;
       tree(x+rand()*1.2-.6,side*(halfZ+rand()*1.4),.84+rand()*(row===0 ? .33 : .63));
     }
     for(let z=-halfZ+spacing;z<halfZ-spacing/2;z+=spacing){
       if(row>1 && rand()<.2)continue;
       tree(side*(halfX+rand()*1.4),z+rand()*1.2-.6,.84+rand()*(row===0 ? .33 : .63));
     }
   }
 }
 for(let i=0;i<140;i++){
   const side=rand()<.5 ? -1 : 1, horizontal=i<85;
   const drift=16+rand()*rand()*43, along=(rand()-.5)*(horizontal ? W+60 : H+35);
   const x=horizontal ? along : side*(W/2+drift);
   const z=horizontal ? side*(H/2+drift) : along;
   const count=3+Math.floor(rand()*5);
   for(let j=0;j<count;j++) tree(x+rand()*6-3,z+rand()*5-2.5,.75+rand()*.63);
 }
 for(let i=0;i<110;i++){
   const x=(W/2-3+rand()*33)*(rand()<.5?-1:1),z=(rand()-.5)*(H+52),k=.24+rand()*.54;
   tile(x,.15,z,k,.31,k*.8,'#8a907a');
   tile(x-.23,.1,z+.18,.26,.2,.3,'#a4a68c');
 }
 for(let i=0;i<270;i++){
   const x=(W-3)*(rand()-.5), z=(H-3)*(rand()-.5);
   if(Math.abs(x)<4)continue;
   tile(x,.10,z,.10,.20,.12,'#70894e');
   tile(x+.16,.065,z+.12,.09,.13,.10,'#7b9753');
   if(rand()<.18)tile(x,.215,z,.13,.06,.12,'#dfcb8d');
 }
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
 const ray=new T.Raycaster(),plane=new T.Plane(new T.Vector3(0,1,0),0);
 const troopShapes=new Map(), troopBatches=new Map(), worldPart=new T.Matrix4();
 const selectedPaint=new T.MeshBasicMaterial({color:'#fff1ab'});
 const targetPaint=new T.MeshBasicMaterial({color:'#ff8055'});
 const hoverMask=new T.MeshBasicMaterial({color:0xff0000});
 const enemyMask=new T.MeshBasicMaterial({color:0x00ff00});
 const outlines=troopOutlines(renderer,targetPaint.color);
 function troopPart(geometry,material,parent=scene) {
   const key=geometry.id+':'+material.id;
   if (!troopBatches.has(key)) troopBatches.set(key,{geometry,material,parent,matrices:[],count:0});
   return troopBatches.get(key);
 }
 function addTroopPart(batch,transform) {
   const index=batch.count++;
   if (!batch.matrices[index]) batch.matrices[index]=new T.Matrix4();
   batch.matrices[index].copy(transform);
 }
 const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)');
 function drawTroops(s,side,preview) {
   for (const batch of troopBatches.values()) batch.count=0;
   const focus=new Set();
   if (s.winner===null) for (const unit of s.units) {
     if (unit.team===side && unit.hp>0 && unit.order==='focus') focus.add(unit.destination);
   }
   let outlined=false;
   for (const unit of s.units) {
     const role=unit.militia ? 'militia' : unit.role;
     const key=[unit.team,unit.type,unit.hold,role,unit.planted].join('|');
     if (!troopShapes.has(key)) {
       const model=soldierModel(unit.team,unit.type,unit.hold,role,unit.planted);
       troopShapes.set(key,model.children.map(part=>{
         part.updateMatrix();
         return {matrix:part.matrix,batch:troopPart(part.geometry,part.material)};
       }));
     }
     const stationary=(unit.hold && unit.escort===undefined)||unit.planting||unit.order==='guard'||unit.order==='waiting';
     const bob=stationary || reducedMotion.matches ? 0 : .055*Math.abs(Math.sin(s.time*9+unit.id));
     dummy.position.set(unit.x,.12+bob,unit.z);
     dummy.rotation.set(unit.hit>.67?.15:0,unit.heading,0);
     dummy.scale.set(1,1,1);
     dummy.updateMatrix();
     const enemy=unit.team!==side && (focus.has(rallySquadKey(unit)) || (preview.enemy && sameTroopGroup(unit,preview.enemy)));
     const mask=enemy ? enemyMask : preview.hoveredSquad && sameTroopGroup(unit,preview.hoveredSquad) ? hoverMask : null;
     for (const {batch,matrix} of troopShapes.get(key)) {
       worldPart.multiplyMatrices(dummy.matrix,matrix);
       addTroopPart(batch,worldPart);
       if (mask && batch.geometry!==holdRing) {
         addTroopPart(troopPart(batch.geometry,mask,outlines.mask),worldPart);
         outlined=true;
       }
     }
     if ((preview.troopGroup && sameTroopGroup(unit,preview.troopGroup))
       || preview.movementSquads?.has(unit.squad) || (unit.squad===preview.fieldSquad && preview.fieldSquad!=null)) {
       worldPart.makeTranslation(unit.x,.125,unit.z);
       addTroopPart(troopPart(holdRing,selectedPaint),worldPart);
     }
   }
   for (const batch of troopBatches.values()) {
     if (!batch.count) {
       if (batch.mesh) batch.mesh.count=0;
       continue;
     }
     if (!batch.mesh || batch.capacity<batch.count) {
       if (batch.mesh) {batch.parent.remove(batch.mesh);batch.mesh.dispose();}
       batch.capacity=Math.max(32,2**Math.ceil(Math.log2(batch.count)));
       batch.mesh=new T.InstancedMesh(batch.geometry,batch.material,batch.capacity);
       batch.mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
       batch.mesh.frustumCulled=false;
       batch.parent.add(batch.mesh);
     }
     batch.mesh.count=batch.count;
     for (let i=0;i<batch.count;i++) batch.mesh.setMatrixAt(i,batch.matrices[i]);
     batch.mesh.instanceMatrix.needsUpdate=true;
   }
   return outlined;
 }
 function part(parent,geometry,paint,x,y,z,width,height,depth) {
   const mesh=new T.Mesh(geometry,paint);
   mesh.position.set(x,y,z);
   mesh.scale.set(width,height,depth);
   parent.add(mesh);
   return mesh;
 }
 const towerModels=new Map(), barricadeModels=new Map();
 const fieldPaint=color=>new T.MeshBasicMaterial({color,transparent:true,opacity:.8,depthWrite:false,side:T.DoubleSide});
 const neutralFlag=new T.MeshLambertMaterial({color:'#e4d7a4'});
 const redFlag=soldierPaint[1], blueFlag=soldierPaint[0];
 const teamFlag=[blueFlag,redFlag];
 const rallyFlags=new Map(), rallyPaint=colors.map(fieldPaint);
 function drawRallies(s,side) {
   const active=new Set();
   for (const unit of s.units) {
     if (unit.team!==side || unit.rallyX===undefined) continue;
     const point=`${unit.rallyX},${unit.rallyZ}`;
     if (active.has(point)) continue;
     active.add(point);
     let flag=rallyFlags.get(point);
     if (!flag) {
       flag=new T.Group();
       part(flag,box,timberPaint,0,1.1,0,.13,2.1,.13);
       part(flag,box,teamFlag[side],.58,1.82,0,1.16,.54,.11);
       part(flag,holdRing,rallyPaint[side],0,.13,0,2.4,1,2.4);
       flag.position.set(unit.rallyX,0,unit.rallyZ);
       scene.add(flag);
       rallyFlags.set(point,flag);
     }
   }
   for (const [point,flag] of rallyFlags) {
     if (active.has(point)) continue;
     scene.remove(flag);
     rallyFlags.delete(point);
   }
 }
 function drawTowers(s,side) {
   const unlocked=towersUnlocked(s);
   for (const tower of s.towers) {
     let model=towerModels.get(tower.id);
     if (!model) {
       const group=new T.Group();
       group.position.set(tower.x,0,tower.z);
       const offset=Math.sign(tower.x)*2.8;
       part(group,box,stonePaint,offset,1.1,0,1.6,2.2,1.6);
       part(group,box,stonePaint,offset,2.3,0,2,.28,2);
       for (const x of [-.7,.7]) for (const z of [-.7,.7]) part(group,box,stonePaint,offset+x,2.58,z,.42,.46,.42);
       part(group,box,timberPaint,offset,2.95,0,.1,1.7,.1);
       const flag=part(group,box,neutralFlag,offset+.47,3.54,0,.94,.55,.09);
       const capture=part(group,captureRing,fieldPaint('#eed79a'),0,.13,0,tower.radius,1,tower.radius);
       const progress=part(group,captureRing.clone(),fieldPaint('#eed79a'),0,.16,0,tower.radius,1,tower.radius);
       const spawn=part(group,spawnRing,fieldPaint('#e4ef90'),0,.13,0,tower.spawnRadius,1,tower.spawnRadius);
       const recharge=part(group,spawnRing.clone(),fieldPaint('#e4ef90'),0,.16,0,tower.spawnRadius,1,tower.spawnRadius);
       scene.add(group);
       model={flag,capture,progress,spawn,recharge};
       towerModels.set(tower.id,model);
     }
     model.flag.material=teamFlag[tower.owner]??neutralFlag;
     model.capture.material.color.set(tower.contested ? '#ffd37f' : colors[tower.owner]??'#eed79a');
     model.flag.visible=unlocked;
     model.capture.visible=unlocked;
     model.capture.material.opacity=tower.capturing!==null ? .35 : .8;
     model.progress.visible=tower.capturing!==null;
     if (model.progress.visible) {
       model.progress.material.color.set(colors[tower.capturing]);
       model.progress.geometry.setDrawRange(0,6*Math.floor(48*tower.progress/TOWER_CAPTURE_TIME));
     }
     model.spawn.visible=tower.owner!==null;
     const cooling=tower.readyAt>s.time+1e-8;
     model.spawn.material.color.set(tower.owner===side && !tower.contested && !cooling ? '#ebf490' : '#383b29');
     model.recharge.visible=tower.owner===side && cooling;
     if (model.recharge.visible) {
       model.recharge.geometry.setDrawRange(0,6*Math.floor(48*(1-(tower.readyAt-s.time)/TOWER_COOLDOWN)));
     }
   }
 }
 function drawBarricades(s) {
   const active=new Set();
   for (const b of s.barricades??[]) {
     active.add(b.id);
     let model=barricadeModels.get(b.id);
     if (!model) {
       const group=new T.Group();
       group.position.set(b.x,0,b.z);
       const across=b.halfWidth>b.halfDepth;
       const length=2*Math.max(b.halfWidth,b.halfDepth);
       group.rotation.y=across ? 0 : Math.PI/2;
       part(group,box,timberPaint,0,.58,0,length,.25,.3);
       part(group,box,timberPaint,0,.95,0,length,.20,.3);
       const stakes=Math.max(3,Math.round(length/.65));
       for (let i=0;i<stakes;i++) {
         const x=length*((i+.5)/stakes-.5);
         part(group,box,timberPaint,x,.68,0,.27,1.18,.32).rotation.x=i%2 ? .14 : -.14;
         part(group,postShape,metalPaint,x,1.34,0,.82,.86,.82);
       }
       const health=part(group,box,teamFlag[b.team],0,1.88,0,length,.11,.13);
       scene.add(group);
       model={group,health,length};
       barricadeModels.set(b.id,model);
     }
     model.health.scale.x=model.length*(b.hp/b.maxHp);
   }
   for (const [id,model] of barricadeModels) if (!active.has(id)) {
     scene.remove(model.group);
     barricadeModels.delete(id);
   }
 }
 const previewPaint=fieldPaint('#fff1ab'), footprintPaint=fieldPaint('#e3ef90');
 footprintPaint.opacity=.45;
 const route=new T.Line(new T.BufferGeometry(),new T.LineDashedMaterial({color:'#fff3ae',dashSize:1.6,gapSize:.85,depthWrite:false}));
 route.frustumCulled=false;
 route.renderOrder=1;
 scene.add(route);
 const turnDirection=new T.Vector3();
 const turnArrow=new T.ArrowHelper(new T.Vector3(0,0,1),new T.Vector3(),1,0xffe19b);
 turnArrow.visible=false;
 scene.add(turnArrow);
 const ghosts=new T.Group();
 scene.add(ghosts);
 const footprint=part(scene,box,footprintPaint,0,.15,0,1,.045,1);
 const blocked=part(scene,captureRing,fieldPaint('#f09d83'),0,.15,0,1.5,1,1.5);
 const orderGoal=part(scene,captureRing,previewPaint,0,.17,0,2,1,2);
 const laneGuides=new T.Group();
 const lanePaint=new T.LineDashedMaterial({color:'#fff3ae',dashSize:1.55,gapSize:1.05,transparent:true,opacity:.75});
 for (const edge of [-LANE_EDGE,LANE_EDGE]) {
   const geometry=new T.BufferGeometry().setFromPoints([new T.Vector3(edge,.18,DEPLOY_LINE),new T.Vector3(edge,.18,H/2)]);
   const line=new T.Line(geometry,lanePaint);
   line.computeLineDistances();
   laneGuides.add(line);
 }
 scene.add(laneGuides);
 let drawnRoute;
 function drawPreview(preview,side) {
   const {positions=[],route:points,barricade,blocked:invalid,goal,lanes,turn,resize}=preview;
   turnArrow.visible=Boolean(turn);
   if (turn) {
     turnArrow.position.set(turn.x,.32,turn.z);
     turnArrow.setDirection(turnDirection.set(Math.sin(turn.heading),0,Math.cos(turn.heading)));
     turnArrow.setLength(turn.length,1.3,.8);
   }
   laneGuides.visible=Boolean(lanes);
   laneGuides.rotation.y=side ? Math.PI : 0;
   orderGoal.visible=Boolean(goal && !goal.target);
   if (goal) orderGoal.position.set(goal.x,.17,goal.z);
   route.visible=Boolean(points?.length>1);
   if (route.visible && drawnRoute!==points) {
     if (route.geometry.getAttribute('position')?.count!==points.length) {
       route.geometry.dispose();
       route.geometry=new T.BufferGeometry();
     }
     route.geometry.setFromPoints(points.map(p=>new T.Vector3(p.x,.17,p.z)));
     route.computeLineDistances();
     drawnRoute=points;
   }
   for (let i=ghosts.children.length;i<positions.length;i++) part(ghosts,holdRing,previewPaint,0,.14,0,1.4,1,1.4);
   for (const [i,ghost] of ghosts.children.entries()) {
     ghost.visible=i<positions.length;
     if (ghost.visible) {
       const {x,z,target}=positions[i];
       ghost.position.set(x,.14,z);
       ghost.material=target || resize?.ok===false ? targetPaint : previewPaint;
     }
   }
   blocked.visible=Boolean(invalid);
   if (invalid) blocked.position.set(invalid.x,.15,invalid.z);
   footprint.visible=Boolean(barricade);
   if (barricade) {
     footprint.position.set(barricade.x,.15,barricade.z);
     footprint.scale.set(2*barricade.halfWidth,.045,2*barricade.halfDepth);
     footprintPaint.color.set(barricade.legal ? '#e3ef90' : '#f09d83');
   }
 }
 const arrowMeshes = new Map();
 let outlinePositions=new Float32Array(4*6*6);
 const outlineGeometry=new T.BufferGeometry();
 outlineGeometry.setAttribute('position',new T.BufferAttribute(outlinePositions,3));
 const outline=new T.LineSegments(outlineGeometry,new T.LineBasicMaterial({color:0xffe19b}));
 outline.frustumCulled=false;
 scene.add(outline);
 function drawInspection(selection,units) {
   outline.visible=Boolean(selection?.length);
   if (!outline.visible) return;
   const required=selection.length*4*6*6;
   if (required>outlinePositions.length) {
     outlineGeometry.dispose();
     outlinePositions=new Float32Array(required);
     outlineGeometry.setAttribute('position',new T.BufferAttribute(outlinePositions,3));
   }
   const bounds=new Map(selection.map(squad=>[squad.id,[Infinity,-Infinity,Infinity,-Infinity]]));
   for (const {squad,x,z} of units) {
     const box=bounds.get(squad);
     if (!box) continue;
     box[0]=Math.min(box[0],x);
     box[1]=Math.max(box[1],x);
     box[2]=Math.min(box[2],z);
     box[3]=Math.max(box[3],z);
   }
   let offset=0;
   for (const squad of selection) {
     const [minX,maxX,minZ,maxZ]=bounds.get(squad.id);
     if (minX===Infinity) continue;
     const margin=troops[squad.type].radius+.25;
     const left=minX-margin, right=maxX+margin, near=minZ-margin, far=maxZ+margin;
     const corners=[[left,near],[right,near],[right,far],[left,far]];
     const segments=squad.reforming ? 6 : !isCrowdFormation(squad.formation) && !squad.cohesive ? 2 : 1;
     for (const [i,[x,z]] of corners.entries()) {
       const [endX,endZ]=corners[(i+1)%4], dx=endX-x, dz=endZ-z;
       for (let j=0;j<segments;j++) {
         const start=j/segments, end=(j+(segments===1 ? 1 : .55))/segments;
         outlinePositions.set([x+dx*start,.24,z+dz*start,x+dx*end,.24,z+dz*end],offset);
         offset+=6;
       }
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
 const elevation=Math.atan2(53,31), groundProjection=Math.sin(elevation);
 let zoom=1, centerX=0, centerY=0, halfWidth, halfHeight, framingY;
 function updateProjection(){
   const margin=1-1/zoom;
   centerX=T.MathUtils.clamp(centerX,-margin,margin);
   centerY=T.MathUtils.clamp(centerY,-margin,margin);
   camera.left=(centerX-1/zoom)*halfWidth;
   camera.right=(centerX+1/zoom)*halfWidth;
   camera.top=framingY+(centerY+1/zoom)*halfHeight;
   camera.bottom=framingY+(centerY-1/zoom)*halfHeight;
   camera.updateProjectionMatrix();
 }
 function screenPoint(e,r=canvas.getBoundingClientRect()){
   return {x:(e.clientX-r.left)/r.width*2-1,y:1-(e.clientY-r.top)/r.height*2};
 }
 function resize(side){
   const w=Math.max(1,canvas.clientWidth),h=Math.max(1,canvas.clientHeight),ratio=w/h;
   const bounds=canvas.getBoundingClientRect();
   const topInset=Math.max(0,header.getBoundingClientRect().bottom-bounds.top)+12;
   const bottomInset=Math.max(0,bounds.bottom-reserves.getBoundingClientRect().top)+8;
   const usableHeight=Math.max(h*.3,h-topInset-bottomInset);
   const span=Math.max((H*groundProjection+8)*h/usableHeight,(W+13)/ratio);
   halfWidth=span*ratio/2;
   halfHeight=span/2;
   framingY=(topInset-bottomInset)*halfHeight/h;
   const terrainDepth=2*(halfHeight+Math.abs(framingY))/groundProjection+24;
   sizeGrass(outside,2*halfWidth+24,terrainDepth);
   const distance=terrainDepth+10;
   camera.position.set(0,distance*groundProjection,(side===1?-1:1)*distance*Math.cos(elevation));
   camera.lookAt(0,0,0);
   camera.far=distance*2;
   updateProjection();
   camera.updateMatrixWorld();
   renderer.setSize(Math.max(1,Math.round(w/1.25)),Math.max(1,Math.round(h/1.25)),false);
 }
 let facing=0;
 const observer=new ResizeObserver(()=>resize(facing));
 for (const element of [canvas,header,reserves]) observer.observe(element);
 resize(0);
 const screenVector=new T.Vector3(), troopPoint=new T.Vector3();
 return {draw(s,side,preview={},selection){
   if(side!==facing){facing=side;resize(side);}
   drawTowers(s,side);
   drawBarricades(s);
   drawPreview(preview,side);
   drawRallies(s,side);
   const outlined=drawTroops(s,side,preview);
   drawArrows(s);
   drawInspection(selection,s.units);
   if (outlined) outlines.draw(scene,camera);
   else renderer.render(scene,camera);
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
 troopAt(e,bounds,troops,padding=0){
   ray.setFromCamera(screenPoint(e,bounds),camera);
   let closest, distance=Infinity;
   const touchRadius=e.pointerType==='touch' ? 18*halfWidth/(zoom*bounds.width) : 0;
   for (const troop of troops) {
     troopPoint.set(troop.x,troop.type==='cavalry' ? .95 : .8,troop.z);
     const d=ray.ray.distanceSqToPoint(troopPoint);
     const radius=Math.max(touchRadius,(troop.type==='cavalry' ? .95 : .76)+padding);
     if (d>=distance || d>radius**2) continue;
     closest=troop;
     distance=d;
   }
   return closest;
 },
 project(x,z,y=0,clip=true){
   screenVector.set(x,y,z).project(camera);
   if (clip && (Math.abs(screenVector.x)>.995 || Math.abs(screenVector.y)>.995)) return null;
   return {x:(screenVector.x+1)*canvas.clientWidth/2,y:(1-screenVector.y)*canvas.clientHeight/2};
 },
 point(e){ray.setFromCamera(screenPoint(e),camera);return ray.ray.intersectPlane(plane,new T.Vector3());}};
}
