import * as T from './three.module.min.js';
import {sunPosition} from './day-night.js?v=seasons4';
import {elevationRamp,impassableColor} from './elevation-palette.js?v=terrain-elevation3';
import {PIKE_SETUP, specializedTroopStats} from './specializations.js?v=horse-archer1';
import {W,H,castleZ,deploymentLine,matchTime,TOWER_CAPTURE_TIME,TOWER_COOLDOWN,towersUnlocked,orderTrajectories,pathToOrder,rallySquadKey,sameTroopGroup,troops} from './game.js?v=horse-archer1';
import {battlefieldElevation,battlefieldOutline,battlefieldSize,castleScale,elevationPace,forestFringe,forestTrees,landform,MAX_TERRAIN_HEIGHT,movementMargin,perimeterDistances,perlin,rotateBattlefieldPoint,towerBuildingX,towerScale,vegetationCover} from './terrain.js?v=forest-zones1';
import {onRiverbed,riverbedHeight} from './rivers.js?v=outer-relief1';
import {riverFlowAttributes} from './river-flow.js?v=channel-flow1';
import {snowCoverAt} from './weather.js?v=storm-forecast1';
import {battlefieldWindGLSL,createLightningTimeline,createWeatherBlend,overcastGLSL} from './weather-art.js?v=horse-archer1';
import {createPrecipitation} from './precipitation.js?v=forest-zones1';
import {riversideFlowers,wildflowerMix,wildflowerShapes} from './wildflowers.js?v=riverbanks1';
import {siegeArm,siegeCycle,stoneImpactDuration,stonePosition,stoneRadius} from './catapult.js?v=forest-zones1';
import {isSiege,ramCycle,ramWheelRadius} from './siege.js?v=battering-ram1';
import {hasBow,isMounted,mountedBowDrawTime} from './troop-types.js?v=horse-archer1';
import {angleDifference} from './mounted-motion.js?v=movement2';
import {KEEP_FLAG_HEIGHT,villagePosition} from './village-map.js?v=houses2';
import {footprint as buildingFootprint} from './village-placement.js?v=houses2';
import {buildVillageArchitecture,CITY_RADIUS,outsideVillage} from './village-architecture.js?v=houses2';
import {createVillageLights,villageLightLevel} from './village-lights.js?v=growth1';
import {cameraPose,limitCameraPan,panCamera,rotateCamera,villageCameraDefault,zoomCamera} from './map-camera.js?v=village-view1';
const box = new T.BoxGeometry();
export const CITY_KEEP_SETBACK=1.52;
const gableProfile=new T.Shape().moveTo(-.5,-.5).lineTo(0,.5).lineTo(.5,-.5).closePath();
const leanProfile=new T.Shape().moveTo(-.5,-.5).lineTo(-.5,.5).lineTo(.5,-.5).closePath();
const wellProfile=new T.Shape().absarc(0,0,.5,0,Math.PI*2,false);
wellProfile.holes.push(new T.Path().absarc(0,0,.37,0,Math.PI*2,true));
const prism={depth:1,bevelEnabled:false,curveSegments:2};
function hipGeometry() {
 const fl=[-.5,-.5,-.5], fr=[.5,-.5,-.5], br=[.5,-.5,.5], bl=[-.5,-.5,.5];
 const rl=[-.24,.5,0], rr=[.24,.5,0];
 const geometry=new T.BufferGeometry();
 geometry.setAttribute('position',new T.Float32BufferAttribute([
   ...fl,...rl,...fr, ...fr,...rl,...rr,
   ...br,...rr,...bl, ...bl,...rr,...rl,
   ...bl,...rl,...fl, ...fr,...rr,...br,
   ...fl,...fr,...br, ...fl,...br,...bl
 ],3));
 geometry.computeVertexNormals();
 return geometry;
}
const villageShapes={
 gable:new T.ExtrudeGeometry(gableProfile,prism).translate(0,0,-.5).rotateY(Math.PI/2),
 lean:new T.ExtrudeGeometry(leanProfile,prism).translate(0,0,-.5).rotateY(Math.PI/2),
 hip:hipGeometry(),
 round:new T.CylinderGeometry(.5,.5,1,10),
 talus:new T.CylinderGeometry(.43,.54,1,10),
 oct:new T.CylinderGeometry(.5,.5,1,8).rotateY(Math.PI/8),
 ring:new T.ExtrudeGeometry(wellProfile,prism).translate(0,0,-.5).rotateX(-Math.PI/2),
 target:new T.CylinderGeometry(.5,.5,1,8).rotateX(Math.PI/2),
 spire:new T.ConeGeometry(Math.SQRT1_2,1,4).rotateY(Math.PI/4),
 cone:new T.ConeGeometry(.54,1,10),
 foliage:new T.IcosahedronGeometry(.54,0),
 dome:new T.SphereGeometry(.5,8,5,0,Math.PI*2,0,Math.PI/2).scale(1,2,1).translate(0,-.5,0)
};
const villageGeometries=new Set(Object.values(villageShapes));
const colors = ['#64bdd4', '#eb7767'];
const soldierPaint = colors.map(color => new T.MeshLambertMaterial({color, flatShading:true}));
const militiaPaint = ['#648d8b','#a67868'].map(color=>new T.MeshLambertMaterial({color,flatShading:true}));
const militiaIron = new T.MeshLambertMaterial({color:'#78858a',flatShading:true});
const metalPaint = new T.MeshLambertMaterial({color:'#d2c4a0',flatShading:true});
const knightSteel = new T.MeshLambertMaterial({color:'#a7bacc',flatShading:true});
const knightDark = new T.MeshLambertMaterial({color:'#293640',flatShading:true});
const timberPaint = new T.MeshLambertMaterial({color:'#73543a',flatShading:true});
const facePaint = new T.MeshLambertMaterial({color:'#d6aa79',flatShading:true});
const villageClothes=Object.fromEntries(Object.entries({
  ochre:'#e1ad51',green:'#83a954',blue:'#659ad0',rust:'#cf6a45',plum:'#a36c9d',
  teal:'#359b98',ivory:'#f3dfb2',baker:'#d58551',doctor:'#348979',smith:'#835145'
}).map(([name,color])=>[name,new T.MeshLambertMaterial({color,flatShading:true})]));
const horsePaint = new T.MeshLambertMaterial({color:'#704a36',flatShading:true});
const manePaint = new T.MeshLambertMaterial({color:'#382820',flatShading:true});
const round = new T.SphereGeometry(1, 12, 8);
const wheelShape = new T.CylinderGeometry(1,1,1,12).rotateZ(Math.PI/2);
const stoneShape = new T.DodecahedronGeometry(stoneRadius);
const stonePaint = new T.MeshLambertMaterial({color:'#919088',flatShading:true});
const ropePaint = new T.MeshLambertMaterial({color:'#c6a575'});
// Faceted, roughly rounded stones for river banks and shallows.
const riverStone = new T.DodecahedronGeometry(.5, 0);

const kettleHat = new T.LatheGeometry([
  [0,-.055],[.415,-.055],[.46,-.005],[.441,.045],
  [.313,.073],[.288,.216],[.20,.271],[0,.271]
].map(([radius,height])=>new T.Vector2(radius,height)),8).rotateY(Math.PI/8);
const cudgel = new T.LatheGeometry([
  [0,-.16],[.041,-.16],[.045,.03],[.092,.17],[.101,.32],[.062,.37],[0,.37]
].map(([radius,height])=>new T.Vector2(radius,height)),5);

const greatHelm = new T.LatheGeometry([
  [0,-.26], [.20,-.26], [.32,-.15], [.34,.13], [.24,.28], [0,.28]
].map(([radius,height])=>new T.Vector2(radius,height)),6).rotateY(Math.PI/6);
const shoulderPlate = new T.CylinderGeometry(.70,.40,1,4).rotateY(Math.PI/4);
const knightCrest = new T.IcosahedronGeometry(1,0);
const heaterShieldOutline = new T.Shape()
  .moveTo(-.20,.30).lineTo(.20,.30).lineTo(.25,.24)
  .lineTo(.22,-.09).lineTo(0,-.34)
  .lineTo(-.22,-.09).lineTo(-.25,.24).closePath();
const heaterShield = new T.ExtrudeGeometry(heaterShieldOutline,{
  depth:.045,bevelEnabled:false
});
const swordOutline = new T.Shape()
  .moveTo(-.065,-.32).lineTo(.065,-.32).lineTo(.05,.24)
  .lineTo(0,.37).lineTo(-.05,.24).closePath();
const swordBlade = new T.ExtrudeGeometry(swordOutline,{depth:.07,bevelEnabled:false});

const hood = new T.LatheGeometry([
  [0,-.30],[.21,-.30],[.34,-.16],[.36,.10],[.26,.24],[.085,.36],[0,.36]
].map(([radius,height])=>new T.Vector2(radius,height)),6).rotateY(Math.PI/6);
const hoodOpening = new T.ShapeGeometry(new T.Shape()
  .moveTo(-.15,.07).lineTo(0,.15).lineTo(.15,.07)
  .lineTo(.13,-.10).lineTo(0,-.17).lineTo(-.13,-.10).closePath());
const tunic = new T.CylinderGeometry(.56,.71,1,4).rotateY(Math.PI/4);
const quiver = new T.CylinderGeometry(.11,.085,.47,5);
const bowOutline = new T.Shape()
  .moveTo(.01,.46).lineTo(.075,.46).lineTo(.207,.29).lineTo(.265,.12)
  .lineTo(.265,-.12).lineTo(.207,-.29).lineTo(.075,-.46).lineTo(.01,-.46)
  .lineTo(.153,-.26).lineTo(.203,-.10).lineTo(.203,.10).lineTo(.153,.26).closePath();
const bow = new T.ExtrudeGeometry(bowOutline,{depth:.07,bevelEnabled:false});
const horseBody = new T.SphereGeometry(1,8,4);
const horseMuzzle = new T.CylinderGeometry(.36,.44,1,6).rotateX(Math.PI/2);
const scoutPennantOutline = new T.Shape()
  .moveTo(-.30,-.10).lineTo(0,-.11).lineTo(0,.13).closePath();
const scoutPennant = new T.ExtrudeGeometry(scoutPennantOutline,{depth:.035,bevelEnabled:false})
  .rotateY(-Math.PI/2);
const arrowShape = new T.ConeGeometry(.105,.64,5);
const arrowPaint = new T.MeshBasicMaterial({color:0xffe5a0});
const holdRing = new T.RingGeometry(.33,.46,12).rotateX(-Math.PI/2);
const teamRing = new T.RingGeometry(.55,1,16).rotateX(-Math.PI/2);
const teamRingPaint = colors.map(color=>new T.MeshBasicMaterial({color}));
const captureRing = new T.RingGeometry(.94,1,48).rotateX(-Math.PI/2);
const towerRingSegments=144;
const towerCaptureRing=new T.RingGeometry(.94,1,towerRingSegments).rotateX(-Math.PI/2);
const spawnRing = new T.RingGeometry(.98,1,towerRingSegments).rotateX(-Math.PI/2);
const shieldShape = new T.CylinderGeometry(.56,.56,.15,6).rotateX(Math.PI/2);
const postShape = new T.ConeGeometry(.19,.44,5);
const overviewTroopPaint=new T.MeshLambertMaterial({vertexColors:true,flatShading:true});
const simplifiedHorseBody=new T.SphereGeometry(1,6,3);
const simplifiedTroopGeometry=new Map([
  [horseBody,simplifiedHorseBody],
  ...[kettleHat,cudgel,greatHelm,hood].map(geometry=>[
    geometry,new T.LatheGeometry(geometry.parameters.points,4).rotateY(Math.PI/4)
  ])
]);

function troopDetailAt(pixelsPerTile,previous) {
  // Orthographic distance is constant on screen. Use render pixels and separate
  // the zoom-in and zoom-out thresholds to avoid repeated swaps near a boundary.
  if (pixelsPerTile>=(previous==='full' ? 12 : 14)) return 'full';
  if (pixelsPerTile>=(previous==='overview' ? 6 : 5)) return 'standard';
  return 'overview';
}

function villageCargo(part,cargo) {
  if (cargo==='bucket') {
    part(villageShapes.round,timberPaint,.22,.38,.30,.31,.32,.31);
    part(villageShapes.round,metalPaint,.22,.51,.30,.33,.06,.33);
  } else if (cargo==='cloth') {
    for (let i=0;i<3;i++) part(box,i===1 ? villageClothes.blue : villageClothes.ivory,i*.024,.45+.09*i,.35,.48,.083,.32);
  } else if (cargo==='sack' || cargo==='pots') {
    const paint=cargo==='sack' ? villageClothes.ochre : villageClothes.rust;
    part(villageShapes.round,paint,0,.54,.35,.42,.34,.39);
    part(villageShapes.ring,paint,0,.74,.35,.24,.1,.24);
  } else if (cargo==='satchel') {
    part(box,timberPaint,.22,.41,.31,.36,.33,.2);
    part(box,metalPaint,.22,.47,.42,.1,.08,.04);
  } else if (cargo) {
    part(box,timberPaint,0,.49,.33,.40,.22,.31);
    const paint=cargo==='tools' ? knightSteel : cargo==='bread' ? villageClothes.ochre
      : cargo==='apples' ? villageClothes.rust : villageClothes.green;
    for (const x of [-.11,.1]) part(box,paint,x,.63,.33,.16,cargo==='herbs' ? .26 : .13,.24);
  }
}

function overviewTroopGeometry(team,type,militia,villager,cargo) {
  const positions=[], colors=[];
  const transform=new T.Object3D(), vertex=new T.Vector3();
  const paint=militia ? militiaPaint[team] : soldierPaint[team];
  function part(geometry,material,x,y,z,width,height,depth) {
    transform.position.set(x,y,z);
    transform.scale.set(width,height,depth);
    transform.updateMatrix();
    const position=geometry.getAttribute('position'), index=geometry.index;
    for (let i=0;i<(index?.count??position.count);i++) {
      vertex.fromBufferAttribute(position,index ? index.getX(i) : i).applyMatrix4(transform.matrix);
      positions.push(vertex.x,vertex.y,vertex.z);
      colors.push(material.color.r,material.color.g,material.color.b);
    }
  }
  if (villager) {
    const cloth=villageClothes[villager];
    part(box,cloth,0,.49,0,.53,.80,.43);
    part(box,facePaint,0,1.02,0,.41,.42,.41);
    part(box,cloth,0,1.23,-.025,.47,.19,.49);
    villageCargo(part,cargo);
  } else if (isMounted(type)) {
    part(simplifiedHorseBody,horsePaint,0,.60,0,.42,.55,.80);
    part(box,horsePaint,0,.97,.55,.41,.62,.56);
    part(box,paint,0,1.10,-.18,.59,.63,.54);
    const bowman=hasBow(type);
    part(box,bowman ? paint : knightSteel,0,1.61,-.19,.47,.45,.44);
    if (bowman) part(bow,timberPaint,.38,1.29,-.06,.9,.82,.9);
  } else {
    part(box,paint,0,.54,0,.56,.91,.49);
    if (type==='archer') {
      part(box,paint,0,1.07,0,.54,.49,.52);
      part(bow,timberPaint,.30,.67,.29,1,1,1);
    } else {
      part(box,militia ? militiaIron : knightSteel,0,1.12,0,militia ? .68 : .58,.53,.58);
      if (!militia) part(box,paint,-.23,.57,.30,.43,.54,.17);
    }
  }
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  geometry.computeVertexNormals();
  return geometry;
}

function troopModel(team,type,role,villager,cargo,riding=false) {
  const figure = new T.Group();
  const paint=role==='militia' ? militiaPaint[team] : soldierPaint[team];
  function part(geometry, x, y, z, width, height, depth, material=paint, parent=figure) {
    const mesh = new T.Mesh(geometry,material);
    mesh.position.set(x, y, z);
    mesh.scale.set(width, height, depth);
    figure.add(mesh);
    if (parent!==figure) parent.attach(mesh);
    return mesh;
  }
  function joint(x,y,z,parent=figure) {
    const pivot=new T.Group();
    pivot.position.set(x,y,z);
    figure.add(pivot);
    if (parent!==figure) parent.attach(pivot);
    return pivot;
  }
  if (type==='catapult') return {figure,rig:catapultRig(team,part,joint)};
  if (type==='batteringRam') return {figure,rig:batteringRamRig(team,part,joint)};
  if (isMounted(type)) {
    const legs=[];
    const head=joint(0,.82,.32), tail=joint(0,.60,-.65);
    const rider=joint(0,.93,-.18);
    for (const side of [-1,1]) {
      for (const z of [-.40,.38]) {
        const x=side*.23;
        const hip=joint(x,.53,z), knee=joint(x,.26,z,hip);
        part(box,x,.40,z,.19,.29,.21,horsePaint,hip);
        part(box,x,.19,z,.14,.18,.16,horsePaint,knee);
        part(box,x,.085,z+.025,.21,.14,.25,manePaint,knee);
        legs.push({hip,knee,front:z>0,offset:(z>0 ? Math.PI : 0)+(side>0 ? .9 : 0)});
      }
      part(box,side*.33,.66,-.13,.13,.39,.75);
      part(box,side*.37,.85,-.13,.15,.25,.29,knightDark);
      part(postShape,side*.16,1.43,.57,.53,.59,.53,horsePaint,head).rotation.z=-side*.25;
      part(box,side*.233,1.19,.76,.045,.095,.105,manePaint,head).rotation.y=-side*.24;
    }
    part(horseBody,0,.60,-.04,.39,.35,.74,horsePaint);
    part(shoulderPlate,0,.88,.40,.51,.73,.60,horsePaint,head).rotation.x=.37;
    part(horseBody,0,1.13,.63,.30,.31,.38,horsePaint,head);
    part(horseMuzzle,0,1.00,.87,.61,.52,.33,timberPaint,head);
    part(horseBody,0,1.15,.397,.106,.37,.13,manePaint,head).rotation.x=.38;
    part(horseBody,0,.47,-.74,.11,.38,.16,manePaint,tail).rotation.x=-.40;

    if (hasBow(type)) {
      const {figure:bowman,rig:bowRig}=troopModel(team,'archer',undefined,undefined,undefined,true);
      bowman.scale.setScalar(.85);
      bowman.position.y=-.19;
      rider.add(bowman);
      return {figure,rig:{legs,head,tail,rider,bowRig}};
    }

    const weapon=joint(.32,1.25,-.18,rider);
    part(tunic,0,1.13,-.18,.52,.49,.43,paint,rider);
    part(shoulderPlate,0,1.35,-.18,.61,.18,.44,knightSteel,rider);
    part(box,-.24,1.20,-.05,.15,.18,.28,knightSteel,rider).rotation.x=-.24;
    part(box,.33,1.20,-.09,.24,.18,.31,knightSteel,weapon).rotation.x=-.24;
    part(greatHelm,0,1.60,-.19,1.03,1.04,.92,knightSteel,rider);
    part(box,0,1.64,.087,.33,.083,.05,knightDark,rider);
    part(knightCrest,0,1.92,-.27,.11,.16,.24,paint,rider).rotation.x=.38;

    if (role==='scout') {
      part(box,.40,1.54,-.22,.065,1.17,.065,timberPaint,weapon);
      part(scoutPennant,.42,1.97,-.22,1,1,1,paint,weapon);
    } else {
      part(box,.43,1.19,.35,.074,.074,1.54,timberPaint,weapon).rotation.x=-.12;
      part(postShape,.43,1.29,1.23,.54,.81,.54,knightSteel,weapon).rotation.x=Math.PI/2-.12;
    }
    if (role==='heavy') {
      for (const x of [-.39,.39]) part(shoulderPlate,x,.65,-.13,.14,.39,.86,knightSteel);
      part(horseBody,0,1.16,.73,.285,.28,.285,knightSteel,head);
    }
    return {figure,rig:{legs,head,tail,rider,weapon}};
  }
  const torso=joint(0,.43,0);
  const head=joint(0,.83,0,torso);
  const left=joint(-.27,.63,0,torso), right=joint(.27,.63,0,torso);
  const rig={torso,head,left,right,feet:[]};
  const archer=type==='archer', lightBoots=archer || role==='militia' || villager;
  if (!riding) for (const side of [-1,1]) {
    const x=side*(lightBoots ? .14 : .15);
    const foot=joint(x,0,0);
    if (lightBoots) part(box,x,.12,.08,.23,.23,.31,knightDark,foot);
    else part(box,x,.15,.07,.24,.29,.36,knightSteel,foot);
    rig.feet.push(foot);
  }
  if (villager) {
    const cloth=villageClothes[villager];
    part(tunic,0,.49,0,.53,.62,.44,cloth,torso);
    part(box,0,.42,.225,.45,.19,.046,timberPaint,torso);
    part(greatHelm,0,1.02,0,.83,.94,.77,facePaint,head);
    const cap=villager==='baker' || villager==='doctor' ? villageClothes.ivory : cloth;
    part(hood,0,1.18,-.034,.84,.59,.79,cap,head);
    for (const x of [-.09,.09]) part(box,x,1.055,.231,.043,.045,.04,knightDark,head);
    if (villager==='baker' || villager==='smith') {
      part(box,0,.5,.24,.37,.52,.06,villager==='smith' ? knightDark : villageClothes.ivory,torso);
      if (villager==='baker') part(villageShapes.round,0,1.32,0,.57,.17,.55,cap,head);
    }
    if (villager==='doctor') {
      part(box,0,.59,.24,.24,.07,.04,cap,torso);
      part(box,0,.59,.24,.07,.24,.04,cap,torso);
    }
    if (villager==='green' || villager==='ochre') {
      part(villageShapes.round,0,1.19,0,.77,.08,.73,villageClothes.ochre,head);
    }
    if (villager==='smith' && !cargo) {
      part(box,.31,.42,.19,.065,.07,.49,timberPaint,right);
      part(box,.31,.42,.39,.18,.23,.14,knightSteel,right);
    }
    for (const [side,arm] of [[-1,left],[1,right]]) {
      part(box,side*.26,.56,.052,.16,.30,.17,cloth,arm);
      part(box,side*.27,.42,.081,.14,.15,.15,facePaint,arm);
    }
    villageCargo((geometry,material,x,y,z,w,h,d)=>part(geometry,x,y,z,w,h,d,material,torso),cargo);
    return {figure,rig};
  }
  if (role==='militia') {
    part(tunic,0,.48,0,.54,.50,.46,paint,torso);
    part(box,0,.38,0,.53,.082,.47,timberPaint,torso);
    part(box,0,.38,.244,.10,.079,.04,metalPaint,torso);
    part(shoulderPlate,0,.72,.01,.46,.115,.40,timberPaint,torso);
    part(greatHelm,0,1.01,.035,1.03,.86,.92,facePaint,head);
    for (const x of [-.091,.091]) part(box,x,1.052,.31,.043,.039,.022,knightDark,head);
    part(box,0,.99,.313,.076,.068,.075,facePaint,head);
    part(kettleHat,0,1.17,.01,1,1.1,.94,militiaIron,head);
    part(box,-.28,.53,.055,.15,.25,.19,paint,left).rotation.z=-.20;
    part(box,-.302,.411,.069,.128,.13,.15,facePaint,left);
    part(box,.30,.54,.07,.17,.22,.21,paint,right).rotation.x=-.48;
    part(box,.341,.479,.173,.13,.13,.15,facePaint,right);
    part(cudgel,.341,.479,.173,1,1,1,timberPaint,right).rotation.set(2.06,0,-.21);
    return {figure,rig};
  }
  if (archer) {
    part(box,-.24,.49,.08,.135,.28,.23,paint,left).rotation.z=-.19;
    part(box,-.19,.49,.19,.10,.11,.11,facePaint,left);
    part(box,.35,.55,.16,.13,.29,.19,paint,right).rotation.z=-.91;
    part(tunic,0,.46,0,.51,.48,.46,paint,torso);
    part(box,0,.39,0,.48,.075,.46,timberPaint,torso);
    part(shoulderPlate,0,.68,0,.58,.16,.53,paint,torso);
    part(hood,0,1.08,-.015,1.08,1.12,.99,paint,head);
    part(hoodOpening,0,1.075,.296,1,1,1,knightDark,head).rotation.x=.15;
    part(hoodOpening,0,1.042,.305,.77,.71,1,facePaint,head).rotation.x=.15;

    if (role==='arbalete') {
      part(box,.32,.49,.21,.11,.14,.12,facePaint,right);
      part(box,.32,.56,.36,.13,.11,.63,timberPaint,right);
      part(box,.32,.56,.54,.73,.079,.12,knightSteel,right);
      for (const side of [-1,1]) {
        part(box,.32+side*.17,.58,.47,.39,.025,.025,metalPaint,right).rotation.y=-side*.37;
      }
      return {figure,rig};
    }

    const bowSize=role==='longbow' ? 1.45 : role==='skirmisher' ? .74 : 1;
    const halfString=.455*bowSize;
    part(bow,.32,.61,.23,1,bowSize,1,timberPaint,right);
    rig.string=[-1,1].map(side=>{
      const end=joint(.357,.61+side*halfString,.26,right);
      part(box,.357,.61+side*halfString/2,.26,.027,halfString+.01,.03,metalPaint,end);
      return end;
    });
    rig.halfString=halfString;
    part(box,.51,.61,.26,.12,.13,.14,facePaint,right);
    part(quiver,-.20,.69,-.25,1,1,1,role==='skirmisher' ? knightDark : timberPaint,torso).rotation.z=.34;
    for (const x of [-.32,-.24]) {
      part(box,x,.92,-.25,.035,.30,.038,timberPaint,torso).rotation.z=.34;
      part(box,x-.033,1.02,-.25,.065,.09,.075,metalPaint,torso).rotation.z=.34;
    }
  } else {
    // The oversized crest and helmet define the knight's silhouette from above.
    part(shoulderPlate,-.28,.63,.025,.28,.33,.41,knightSteel,left).rotation.z=-.23;
    part(shoulderPlate,.28,.63,.025,.28,.33,.41,knightSteel,right).rotation.z=.23;
    part(box,0,.49,0,.51,.47,.42,paint,torso);
    part(box,0,.34,0,.52,.085,.44,knightDark,torso);
    part(greatHelm,0,1.12,.025,1.30,1.28,1.10,knightSteel,head);
    part(box,0,1.17,.35,.43,.09,.055,knightDark,head);
    part(knightCrest,0,1.51,-.12,.15,.22,.33,paint,head).rotation.x=.38;

    if (role==='shieldbearer') {
      part(shieldShape,0,.60,.49,.93,.99,1,metalPaint,left);
      part(shieldShape,0,.60,.57,.72,.78,.35,paint,left);
      part(round,0,.60,.66,.15,.15,.09,metalPaint,left);
    } else if (role==='pikeman') {
      rig.pike=joint(.33,.63,.25,right);
      part(box,.33,.97,.25,.075,2.02,.075,timberPaint,rig.pike);
      part(postShape,.33,2.04,.25,.55,.92,.55,metalPaint,rig.pike);
    } else if (role==='engineer') {
      part(box,-.18,.51,-.30,.46,.39,.29,timberPaint,torso);
      part(box,.42,.58,.33,.09,.77,.09,timberPaint,right).rotation.z=.28;
      part(box,.32,.96,.33,.38,.16,.22,metalPaint,right);
    } else if (role!=='siegeCrew') {
      part(heaterShield,-.28,.55,.28,1.10,.97,1,knightSteel,left);
      part(heaterShield,-.28,.55,.325,.89,.79,1,paint,left);
      part(swordBlade,.47,.79,.24,1.12,.91,1,knightSteel,right).rotation.z=-.37;
      part(box,.37,.51,.28,.27,.11,.14,metalPaint,right).rotation.z=-.37;
      part(box,.335,.43,.28,.09,.17,.11,knightDark,right).rotation.z=-.37;
    }
  }
  return {figure,rig};
}

function siegeWheel(part,joint,side,x,z,radius) {
  const wheel=joint(side*x,radius,z);
  part(wheelShape,side*x,radius,z,.18,radius,radius,knightDark,wheel);
  part(wheelShape,side*(x+.094),radius,z,.025,radius*.84,radius*.84,timberPaint,wheel);
  part(wheelShape,side*(x+.123),radius,z,.08,radius*.27,radius*.27,metalPaint,wheel);
  for (let spoke=0;spoke<4;spoke++) {
    part(box,side*(x+.114),radius,z,.033,radius*1.58,.056,ropePaint,wheel).rotation.x=spoke*Math.PI/4;
  }
  return wheel;
}

function siegeCrew(team,joint) {
  const pivot=joint(0,0,0);
  const {figure,rig}=troopModel(team,'soldier','siegeCrew');
  pivot.add(figure);
  figure.scale.setScalar(.78);
  return {pivot,figure,rig};
}

function poseSiegeCrew(rig,pose,unit,gait,offset,reducedMotion) {
  poseFootTroop(rig,{gait:reducedMotion ? 0 : gait,phase:pose.phase+offset,
    idle:0,strike:0,brace:0,attackAge:Infinity},'siegeCrew',unit);
}

function catapultRig(team,part,joint) {
  const wheels=[], crew=[];
  for (const side of [-1,1]) {
    const rail=side*.72;
    part(box,rail,.42,0,.24,.23,2.38,timberPaint);
    part(box,rail,.73,.11,.17,.73,.19,timberPaint).rotation.x=.67;
    part(box,rail,.73,.55,.17,.73,.19,timberPaint).rotation.x=-.67;
    part(box,side*.88,.60,0,.07,.07,2.22,knightDark);
    for (const end of [-1,1]) {
      const z=end*.78;
      wheels.push(siegeWheel(part,joint,side,.94,z,.38));
      const {pivot,figure,rig}=siegeCrew(team,joint);
      const loader=side<0 && end<0, cutter=side>0 && end<0;
      const payload=loader ? new T.Group() : undefined;
      if (payload) {
        payload.add(new T.Mesh(stoneShape,stonePaint));
        payload.position.set(0,.64,.38);
        figure.add(payload);
      }
      if (cutter) {
        const blade=new T.Mesh(swordBlade,knightSteel);
        blade.position.set(.03,-.12,.16);
        blade.scale.set(.55,.53,.52);
        blade.rotation.x=-1.05;
        rig.right.add(blade);
      }
      crew.push({side,end,pivot,rig,loader,cutter,payload});
    }
  }
  for (const z of [-.78,.78]) part(wheelShape,0,.38,z,1.9,.095,.095,knightDark);
  part(box,0,.49,0,1.34,.14,1.69,timberPaint);
  part(box,0,.60,.68,1.37,.19,.29,soldierPaint[team]);
  const {pivotHeight,pivotZ,stoneY,stoneZ}=siegeArm;
  part(wheelShape,0,pivotHeight,pivotZ,1.63,.105,.105,knightDark);
  const arm=joint(0,pivotHeight,pivotZ);
  part(box,0,pivotHeight,pivotZ-.31,.19,.18,1.89,timberPaint,arm);
  part(box,0,pivotHeight,pivotZ+.54,.47,.42,.29,knightDark,arm);
  part(box,0,pivotHeight+.03,pivotZ+stoneZ,.53,.16,.50,timberPaint,arm);
  for (const side of [-1,1]) part(box,side*.22,pivotHeight+.12,pivotZ+stoneZ,.09,.13,.51,metalPaint,arm);
  const stone=joint(0,pivotHeight+stoneY,pivotZ+stoneZ,arm);
  part(stoneShape,0,pivotHeight+stoneY,pivotZ+stoneZ,1,1,1,stonePaint,stone);
  const ropeEnd=joint(.14,.59,-.76);
  part(box,.14,1.09,-.76,.045,1,.045,ropePaint,ropeEnd);
  return {wheels,crew,arm,stone,ropeEnd};
}

function poseCatapult({wheels,crew,arm,stone,ropeEnd},pose,unit,time,reducedMotion) {
  const age=time-(unit.siegeAt??Infinity);
  const {placed,cut,release,recoil,end}=siegeCycle;
  const ease=(from,to)=>T.MathUtils.smoothstep(age,from,to);
  const cycling=age>=0 && age<end;
  const returning=ease(recoil,end);
  const loaded=ease(.16,.71);
  const swing=ease(cut,release), settling=ease(release,recoil+.18);
  const rest=.48;
  const {pivotHeight,pivotZ,stoneZ,releaseAngle}=siegeArm;
  arm.rotation.x=cycling ? rest*(1-loaded)+releaseAngle*swing-(releaseAngle-rest)*settling : rest;
  stone.scale.setScalar(cycling && age>=placed && age<release ? 1 : 0);
  const ropeY=pivotHeight-stoneZ*Math.sin(arm.rotation.x);
  const ropeZ=pivotZ+stoneZ*Math.cos(arm.rotation.x)+.20;
  const dy=ropeY-ropeEnd.position.y, dz=ropeZ-ropeEnd.position.z;
  ropeEnd.rotation.x=Math.atan2(dz,dy);
  ropeEnd.scale.y=cycling && age>=cut ? 0 : Math.hypot(dy,dz);
  for (const wheel of wheels) wheel.rotation.x=reducedMotion ? 0 : pose.roll;

  const stepping=cycling ? (ease(0,.13)-ease(.28,.44)+ease(recoil,recoil+.12)-ease(end-.14,end))*.75 : pose.gait;
  for (const {side,end:front,pivot,rig,loader,cutter,payload} of crew) {
    const visit=ease(0,.43)*(1-returning);
    pivot.position.set(T.MathUtils.lerp(side*1.27,side*(front>0 ? .98 : .69),visit),0,
      T.MathUtils.lerp(front*.78,front>0 ? .23 : -1.26,visit));
    const workHeading=front>0 ? -side*Math.PI/2 : -side*.8;
    pivot.rotation.y=workHeading*visit;
    poseSiegeCrew(rig,pose,unit,stepping,front,reducedMotion);
    const pushing=(1-visit)*(cycling ? 0 : pose.gait);
    const working=ease(.38,.57)*(1-ease(recoil,recoil+.2));
    const cutting=cutter ? ease(cut-.16,cut)*(1-ease(cut,release+.07)) : 0;
    const lifting=loader ? ease(.17,.43)*(1-ease(placed,placed+.11)) : 0;
    const winding=front>0 && age<cut ? working*(reducedMotion ? .6 : .6+.35*Math.sin(23*age+side)) : 0;
    rig.left.rotation.x-=.40*pushing+.67*lifting+.67*winding;
    rig.right.rotation.x-=.44*pushing+.70*lifting+.85*winding+1.5*cutting;
    rig.torso.rotation.x+=.10*pushing+.20*working;
    if (payload) payload.scale.setScalar(age>=.23 && age<placed ? 1 : 0);
  }
}

function batteringRamRig(team,part,joint) {
  const wheels=[], crew=[];
  for (const side of [-1,1]) {
    part(box,side*.86,.52,0,.22,.21,2.77,timberPaint);
    part(box,side*.82,1.52,0,.17,.19,2.82,timberPaint);
    for (const front of [-1,1]) {
      const z=front*1.02;
      wheels.push(siegeWheel(part,joint,side,.96,z,ramWheelRadius));
      part(box,side*.82,1.04,z,.18,1.16,.19,timberPaint);
      part(box,side*.82,.96,z*.57,.12,.87,.13,timberPaint).rotation.x=front*.73;
    }
    part(box,side*.55,1.90,0,1.30,.13,2.66,timberPaint).rotation.z=-side*.58;
    for (let row=0;row<4;row++) {
      const x=.16+row*.27;
      part(box,side*x,2.24-x*.65,0,.31,.09,2.81,row===3 ? soldierPaint[team] : knightDark)
        .rotation.z=-side*.58;
    }
    for (const z of [-.78,0,.78]) {
      const {pivot,rig}=siegeCrew(team,joint);
      crew.push({side,z,pivot,rig});
      part(box,side*1.02,.76,z,.42,.085,.085,timberPaint);
    }
  }
  part(box,0,2.20,0,.12,.13,2.88,metalPaint);
  const slings=[], log=joint(0,.92,0);
  for (const z of [-.76,.71]) {
    part(wheelShape,0,1.80,z,1.54,.06,.06,knightDark);
    const sling=joint(0,1.80,z);
    part(box,0,1.35,z,.07,.87,.08,ropePaint,sling);
    slings.push(sling);
    part(wheelShape,0,.92,z,.14,.245,.245,knightDark,log).rotation.y=Math.PI/2;
  }
  part(wheelShape,0,.92,.24,2.98,.22,.22,timberPaint,log).rotation.y=Math.PI/2;
  part(wheelShape,0,.92,1.73,.35,.245,.245,knightDark,log).rotation.y=Math.PI/2;
  return {wheels,crew,slings,log};
}

function poseBatteringRam({wheels,crew,slings,log},pose,unit,time,reducedMotion) {
  const age=time-(unit.siegeAt??Infinity);
  const {pull,swing,impact,end}=ramCycle;
  const ease=(from,to)=>T.MathUtils.smoothstep(age,from,to);
  const draw=ease(pull,swing), recoil=ease(impact,end);
  const fall=T.MathUtils.clamp((age-swing)/(impact-swing),0,1);
  const angle=.66*draw-1.10*(1-Math.cos(fall*Math.PI/2))+.44*recoil;
  const travel=-.88*Math.sin(angle);
  for (const sling of slings) sling.rotation.x=angle;
  log.position.set(0,1.80-.88*Math.cos(angle),travel);
  for (const wheel of wheels) wheel.rotation.x=reducedMotion ? 0 : pose.roll;

  const work=ease(0,pull)*(1-recoil);
  const step=ease(0,.09)*(1-ease(.18,pull))+ease(impact,impact+.12)*(1-ease(end-.15,end));
  const gait=age>=0 && age<end ? step*.65 : pose.gait;
  for (const {side,z,pivot,rig} of crew) {
    pivot.position.set(side*(1.28-.28*work),0,z+travel);
    pivot.rotation.y=-side*Math.PI/2*work;
    poseSiegeCrew(rig,pose,unit,gait,z+side,reducedMotion);
    const arms=.48*pose.gait*(1-work)+(.62+.25*Math.abs(angle))*work;
    rig.left.rotation.x-=arms;
    rig.right.rotation.x-=arms;
    rig.torso.rotation.x+=.12*pose.gait*(1-work)+(.22-.36*angle)*work;
  }
}

export function advanceTroop(pose,unit,time,animationTime,reducedMotion,mounted,circle=false) {
  const base=troops[unit.type];
  const fullSpeed=base.speed;
  if (time!==pose.sampleTime) {
    const elapsed=time-(pose.sampleTime??time);
    const dx=unit.x-(pose.x??unit.x), dz=unit.z-(pose.z??unit.z);
    const distance=Math.hypot(dx,dz);
    const speed=elapsed>0 && elapsed<.25 ? distance/elapsed : 0;
    pose.pace=speed<7 ? T.MathUtils.smoothstep(speed,.25,fullSpeed) : 0;
    pose.travelHeading=circle && speed>.25 && speed<7 ? Math.atan2(dx,dz) : undefined;
    pose.sampleTime=time;
  }
  // The cooldown resets on a strike, including in a guest's buffered view.
  const attacked=unit.hit>(pose.hit??0);
  const built=pose.engineerReady===true && unit.engineerReady===false;
  if (built) pose.strikeAt=time;
  else if (attacked) pose.strikeAt=time-(specializedTroopStats(unit,base).interval-unit.hit);
  pose.hit=unit.hit;
  pose.engineerReady=unit.engineerReady;
  const elapsed=Math.min(.1,animationTime-(pose.animationTime??animationTime));
  if (circle && !unit.staged && unit.role!=='shieldbearer') {
    const target=pose.travelHeading??unit.heading;
    const previous=pose.visualHeading??pose.heading??unit.heading;
    const delta=Math.atan2(Math.sin(target-previous),Math.cos(target-previous));
    pose.visualHeading=reducedMotion || Math.abs(delta)<.002 ? target : previous+delta*(1-Math.exp(-elapsed*18));
  } else {
    pose.travelHeading=undefined;
    pose.visualHeading=undefined;
  }
  const previousBrace=pose.brace??0;
  pose.brace=unit.planted ? 1 : 0;
  if (unit.role==='pikeman' && !reducedMotion && !unit.planted) {
    pose.brace=unit.planting ? T.MathUtils.smoothstep(unit.setup??0,0,PIKE_SETUP) : previousBrace*Math.exp(-elapsed*18);
    if (pose.brace<.002) pose.brace=0;
  }
  const escorting=unit.escort!==undefined;
  const bowChanged=pose.bowDrawAt!==unit.bowDrawAt || pose.bowShotAt!==unit.bowShotAt || pose.bowAim!==unit.bowAim;
  pose.bowDrawAt=unit.bowDrawAt;
  pose.bowShotAt=unit.bowShotAt;
  pose.bowAim=unit.bowAim;
  const changed=pose.reducedMotion!==reducedMotion || pose.escorting!==escorting || pose.brace!==previousBrace
    || (!reducedMotion && (elapsed>0 || attacked || built));
  pose.escorting=escorting;
  pose.reducedMotion=reducedMotion;
  pose.animationTime=animationTime;
  pose.travelGait=reducedMotion ? 0 : T.MathUtils.lerp(pose.travelGait??0,pose.pace,1-Math.exp(-elapsed*14));
  if (pose.travelGait<.002) pose.travelGait=0;
  const age=animationTime-(pose.strikeAt??-Infinity);
  pose.attackAge=reducedMotion || age<0 ? Infinity : age;
  // Plant the feet before full extension and keep them planted through the strike.
  const plant=unit.type==='horseArcher' ? 0
    : T.MathUtils.smoothstep(age,0,.05)*(1-T.MathUtils.smoothstep(age,.20,.33));
  pose.gait=pose.travelGait*(1-plant)*(1-pose.brace);
  const cycles=mounted ? .9+1.55*pose.gait : .65+1.2*pose.gait;
  pose.phase=((pose.phase??unit.id*.83)+elapsed*cycles*Math.PI*2)%(Math.PI*2);
  pose.strike=reducedMotion ? 0 : T.MathUtils.smoothstep(age,.015,.075)*(1-T.MathUtils.smoothstep(age,.075,.33));
  pose.idle=reducedMotion ? 0 : Math.sin(animationTime*2.7+unit.id*1.7);
  return changed || bowChanged;
}

function poseCavalry({head,tail,rider,weapon,legs,bowRig},{gait,phase,idle,strike,animationTime},unit,reducedMotion) {
  if (bowRig) strike=0;
  const stride=Math.sin(phase);
  for (const {hip,knee,front,offset} of legs) {
    const step=phase+offset;
    hip.rotation.x=.74*gait*Math.sin(step);
    knee.rotation.x=(front ? 1 : -1)*.84*gait*Math.max(0,Math.cos(step));
  }
  head.rotation.x=.09*idle*(1-gait)+.19*gait*stride-.18*strike;
  tail.rotation.x=-gait*(.30+.17*stride);
  tail.rotation.z=.17*idle*(1-.65*gait);
  rider.rotation.x=gait*(.13-.09*stride)+.29*strike;
  if (bowRig) {
    const drawAge=animationTime-(unit.bowDrawAt??Infinity);
    const shotAge=animationTime-(unit.bowShotAt??-Infinity);
    const drawing=drawAge>=0;
    const aim=reducedMotion ? Number(drawing)
      : drawing ? T.MathUtils.smoothstep(drawAge,0,.09) : 1-T.MathUtils.smoothstep(shotAge,.04,.32);
    const draw=drawing ? T.MathUtils.smoothstep(drawAge,0,mountedBowDrawTime) : 0;
    rider.rotation.y=angleDifference(unit.bowAim??unit.heading,unit.heading)*aim;
    bowRig.torso.rotation.set(reducedMotion ? 0 : .04*gait*stride,0,0);
    poseBow(bowRig,aim,draw,.45*gait*stride);
  } else {
    weapon.rotation.x=-.10*gait*stride-.18*strike;
    weapon.position.z=.27*strike;
  }
}

function poseBow({torso,left,right,string,halfString},aim,draw,stride) {
  const pull=.29*draw;
  const angle=Math.atan2(pull,halfString);
  string[0].rotation.x=-angle;
  string[1].rotation.x=angle;
  string[0].scale.y=string[1].scale.y=Math.hypot(pull,halfString)/halfString;
  torso.rotation.y-=.40*aim;
  const shoulderHeight=.20+.12*aim;
  right.rotation.x=-.12*stride-.43*aim+.16*draw;
  right.position.set(.27-.13*aim,shoulderHeight,.27*aim);
  left.rotation.x=.12*stride-.35*aim;
  left.position.set(-.27+.32*aim,shoulderHeight,-.17*draw);
}

function poseFootTroop({torso,head,left,right,feet,string,halfString,pike},pose,role,unit) {
  const {gait,phase,idle,strike,brace,attackAge,escorting}=pose;
  const stride=gait*Math.sin(phase);
  const swing=gait*Math.cos(phase);
  feet[0].position.z=.22*stride;
  feet[1].position.z=-.22*stride;
  feet[0].position.y=.16*Math.max(0,swing);
  feet[1].position.y=.16*Math.max(0,-swing);
  feet[0].rotation.x=-.30*Math.max(0,swing);
  feet[1].rotation.x=-.30*Math.max(0,-swing);
  torso.position.y=.43+.075*Math.abs(swing)+.014*idle*(1-gait)-.06*brace;
  torso.rotation.set(.08*gait+.05*stride+.14*brace,.14*stride,0);
  head.rotation.x=-.07*gait+.10*idle*(1-gait);
  head.rotation.y=-.09*stride;
  left.rotation.x=.24*stride;
  right.rotation.x=-.24*stride;

  if (unit.villager) {
    const {gesture,exchange}=unit.activity;
    const beat=pose.reducedMotion ? 0 : Math.sin(phase);
    if (gesture==='speak' || gesture==='teach') {
      right.rotation.x=-1.24-.48*idle;
      torso.rotation.y+=.21*idle;
      head.rotation.x+=.12*beat;
    } else if (gesture==='listen' || gesture==='rest') {
      head.rotation.y+=gesture==='rest' ? .5*idle : 0;
      head.rotation.x+=gesture==='listen' ? .18*beat : 0;
    } else if (gesture==='hammer') {
      const lift=(1+beat)*.5;
      right.rotation.x=-.32-1.6*lift;
      torso.rotation.x+=.38*(1-lift);
      head.rotation.x+=.22;
    } else if (gesture==='work') {
      torso.rotation.x+=.21+.19*idle;
      head.rotation.x+=.21;
      right.rotation.x=-.86-.43*beat;
      left.rotation.x=-.74+.28*beat;
    }
    if (exchange || unit.cargo) {
      right.rotation.x=unit.cargo==='bucket' ? -.5 : -1;
      if (unit.cargo!=='bucket' && unit.cargo!=='satchel') left.rotation.x=-1;
    }
    return;
  }

  if (role==='arbalete') {
    const aim=1-T.MathUtils.smoothstep(attackAge,.14,.45);
    right.rotation.x=-.14*stride-.55*aim+.22*strike;
    left.rotation.x=.14*stride-.52*aim;
    right.position.set(.19-.12*aim,.18+.12*aim,.15*aim);
    left.position.set(-.22+.16*aim,.18+.12*aim,.17*aim);
    torso.rotation.y-=.20*aim;
    return;
  }

  if (string) {
    // At release, the drawn string snaps straight before the archer lowers the bow.
    const aim=1-T.MathUtils.smoothstep(attackAge,.10,.43);
    const draw=1-T.MathUtils.smoothstep(attackAge,.025,.12);
    poseBow({torso,left,right,string,halfString},aim,draw,stride);
    return;
  }

  switch (role) {
    case 'shieldbearer':
      left.rotation.x=.09*stride-.23*Number(escorting)-.31*strike;
      left.position.z=.12*Number(escorting)+.24*strike;
      torso.rotation.x+=.22*strike;
      break;
    case 'pikeman':
      right.rotation.x=-.12*stride*(1-brace);
      pike.rotation.x=.10*stride*(1-brace)+1.16*brace+.24*strike*(1-brace);
      pike.rotation.z=-.20*(1-brace);
      pike.position.z=.25+.31*brace+.24*strike;
      torso.rotation.x+=.13*strike;
      break;
    case 'engineer': {
      const swingHammer=strike*(1.55*T.MathUtils.smoothstep(attackAge,.02,.15)-.75);
      right.rotation.x+=swingHammer;
      torso.rotation.x+=.27*strike;
      break;
    }
    case 'militia': {
      const swingCudgel=strike*(1.9*T.MathUtils.smoothstep(attackAge,.03,.13)-.75);
      right.rotation.x+=swingCudgel;
      right.position.z=.18*strike;
      torso.rotation.x+=.28*strike;
      break;
    }
    default:
      right.rotation.x+=1.02*strike;
      right.rotation.y=-.85*strike*T.MathUtils.smoothstep(attackAge,0,.12);
      torso.rotation.y-=.36*strike;
  }
}
const clearWeather={cloudCover:0,cloudShadow:0,overcast:0,rain:0,stormRain:0,snow:0,haze:new T.Color(0x9da6ae)};
const weatherLooks={
 cloudy:{...clearWeather,cloudCover:.72,cloudShadow:1},
 rain:{...clearWeather,cloudCover:.94,cloudShadow:1,overcast:.94,rain:1,haze:new T.Color(0x7d8b98)},
 thunderstorm:{...clearWeather,cloudCover:1,cloudShadow:1,overcast:1,rain:1,stormRain:1,haze:new T.Color(0x566879)},
 snow:{...clearWeather,cloudCover:.82,cloudShadow:1,overcast:.82,snow:1,haze:new T.Color(0xb7c4ce)}
};

function battlefieldLighting(scene,lightGraphics) {
 const sky=new T.HemisphereLight(0xfff8db,0x85917b,1.8);
 const sun=new T.DirectionalLight(0xffefd2,2.35);
 sun.shadow.mapSize.setScalar(lightGraphics ? 4096 : 8192);
 sun.shadow.bias=-.0006;
 sun.shadow.normalBias=.16;
 const lightning=new T.SpotLight(0xd0e3ff,0,0,Math.PI*.39,.14);
 lightning.name='Lightning';
 lightning.visible=false;
 lightning.castShadow=true;
 lightning.shadow.mapSize.setScalar(lightGraphics ? 2048 : 4096);
 lightning.shadow.bias=-.0006;
 lightning.shadow.normalBias=.16;
 lightning.shadow.autoUpdate=false;
 lightning.shadow.camera.near=8;
 const daySky=sky.color.clone(), dayGround=sky.groundColor.clone(), daySun=sun.color.clone();
 const nightSky=new T.Color(0xafc5ff), nightGround=new T.Color(0x626e93);
 const nightBackdrop=new T.Color(0x303b55), dayBackdrop=new T.Color(0x728b54);
 const dawn={
   sky:new T.Color(0xb7ccef),ground:new T.Color(0x7585a2),sun:new T.Color(0xffe1b8),
   backdrop:new T.Color(0x43536e),fog:new T.Color(0x1a2832)
 };
 const dusk={
   sky:new T.Color(0xd7c9bd),ground:new T.Color(0x897f7a),sun:new T.Color(0xe6bf9e),
   backdrop:new T.Color(0x4c494b),fog:new T.Color(0x26262c)
 };
 const greySky=new T.Color(0xc7d1da), greyGround=new T.Color(0xa3a9ae), paleSun=new T.Color(0xe4e9ef);
 const nightHaze=new T.Color(0x414c5b);
 const backdrop=new T.Color(), ambientTint=new T.Color(), hazeColor=new T.Color();
 const neutralFog=new T.Color(0x172327), fog=neutralFog.clone();
 scene.add(sky,sun,lightning);
 return {sun,lightning,backdrop,fog,ambientTint,hazeColor,update(s,{overcast,haze}) {
   const {east,height,south}=sunPosition(s);
   const daylight=T.MathUtils.smoothstep(height,-.19,.44);
   const sunStrength=T.MathUtils.smoothstep(height,0,.55);
   // The ambient tint peaks near the horizon and fades into the day and night palettes.
   const twilight=T.MathUtils.smoothstep(height,-.24,-.04)*(1-T.MathUtils.smoothstep(height,.08,.46));
   const palette=east>=0 ? dawn : dusk;
   // The sun rises at +X (east) and sets at -X (west).
   sun.position.set(east,height,south).multiplyScalar(420);
   const tint=.55*overcast;
   sun.color.copy(palette.sun).lerp(daySun,sunStrength).lerp(paleSun,tint);
   sun.intensity=2.35*sunStrength*(1-.40*overcast);
   sky.color.copy(nightSky).lerp(daySky,daylight).lerp(palette.sky,twilight).lerp(greySky,tint*daylight);
   sky.groundColor.copy(nightGround).lerp(dayGround,daylight).lerp(palette.ground,twilight).lerp(greyGround,tint*daylight);
   sky.intensity=T.MathUtils.lerp(1.05,1.8,daylight);
   ambientTint.copy(sky.color).multiplyScalar(T.MathUtils.lerp(.46,1,daylight)*(1-.12*overcast));
   hazeColor.copy(nightHaze).lerp(haze,daylight);
   backdrop.copy(nightBackdrop).lerp(dayBackdrop,daylight).lerp(palette.backdrop,twilight).lerp(hazeColor,.22*overcast);
   fog.copy(neutralFog).lerp(palette.fog,twilight).lerp(hazeColor,.13*overcast);
   return daylight;
 }};
}

function fitDirectionalShadow(light,halfWidth,halfDepth) {
 const camera=light.shadow.camera, forestMargin=27;
 light.updateMatrixWorld();
 light.shadow.updateMatrices(light);
 const bounds=new T.Box3(
   new T.Vector3(-halfWidth-forestMargin,-1,-halfDepth-forestMargin),
   new T.Vector3(halfWidth+forestMargin,MAX_TERRAIN_HEIGHT+17,halfDepth+forestMargin)
 ).applyMatrix4(camera.matrixWorldInverse);
 Object.assign(camera,{
   left:bounds.min.x,right:bounds.max.x,bottom:bounds.min.y,top:bounds.max.y,
   near:-bounds.max.z,far:-bounds.min.z
 });
 camera.updateProjectionMatrix();
}

function castModelShadow(model) {
 model.traverse(part=>{
   if (!part.isMesh) return;
   part.castShadow=part.receiveShadow=true;
 });
}
const groundNoiseGLSL=`
 float groundHash(vec2 p) {
   vec3 q=fract(vec3(p.xyx)*0.1031);
   q+=dot(q,q.yzx+33.33);
   return fract((q.x+q.y)*q.z);
 }
 float groundNoise(vec2 p) {
   vec2 cell=floor(p), blend=fract(p);
   blend=blend*blend*(3.0-2.0*blend);
   return mix(mix(groundHash(cell),groundHash(cell+vec2(1,0)),blend.x),
     mix(groundHash(cell+vec2(0,1)),groundHash(cell+vec2(1,1)),blend.x),blend.y);
 }
`;

const snowTextureGLSL=`
 vec2 snowTexel(vec2 position) {
   return floor(position*4.0);
 }
 vec3 snowColorAt(vec2 texel, float drift) {
   float shade=0.56*drift+0.44*groundHash(texel+vec2(71.0,23.0));
   vec3 color=mix(vec3(0.61,0.73,0.84),vec3(0.77,0.85,0.92),step(0.35,shade));
   return mix(color,vec3(0.9,0.95,0.99),step(0.66,shade));
 }
`;

const bayerDitherGLSL=`
 float bayerDither(vec2 cell) {
   vec2 low=mod(cell,2.0);
   vec2 high=mod(floor(cell*0.5),2.0);
   float lowIndex=2.0*abs(low.x-low.y)+low.y;
   float highIndex=2.0*abs(high.x-high.y)+high.y;
   return (4.0*lowIndex+highIndex+0.5)/16.0;
 }
`;

function perimeterTexture(map) {
 const {width,depth,columns,rows,texels,sample}=perimeterDistances(map);
 const texture=new T.DataTexture(texels(),columns,rows,T.RedFormat);
 texture.minFilter=texture.magFilter=T.LinearFilter;
 texture.needsUpdate=true;
 return {texture,width,depth,sample};
}

const meadowWindGLSL=`
 ${battlefieldWindGLSL}
 const float flowerFlexibility=0.72;

 vec3 meadowBend(vec2 root, float height, float flexibility) {
   // Roots stay planted while the upper blades and stems bend into the gust.
   vec2 bend=windAt(root)*(height*flexibility);
   return height*vec3(bend.x,-0.36*dot(bend,bend),bend.y);
 }
`;

const towerFlagShape=new T.PlaneGeometry(1,1,8,1).translate(.5,0,0);
const castleFlagShape=towerFlagShape.clone();
const castleCloth=castleFlagShape.getAttribute('position');
for (let i=0;i<castleCloth.count;i++) {
 if (castleCloth.getY(i)>0) castleCloth.setY(i,.5-.34*T.MathUtils.smoothstep(castleCloth.getX(i),.78,1));
}

function windFlagMaterial(material,windTime) {
 // Apply the same cloth shape in the lit pass and the sun's shadow map.
 material.onBeforeCompile=shader=>{
   shader.uniforms.windTime=windTime;
   shader.vertexShader=`
     ${battlefieldWindGLSL}
     vec3 clothPosition(vec3 point, vec2 heading, float pressure, float phase) {
       float span=point.x;
       float flex=span*span;
       float ripple=9.0*span-phase;
       float wave=sin(ripple);
       float reach=span*(0.61+0.39*pressure)-0.07*flex*wave;
       float flutter=(0.08+0.17*pressure)*flex*(wave+0.24*sin(1.65*ripple));
       vec2 offset=heading*reach+vec2(-heading.y,heading.x)*flutter;
       float lift=flex*(0.07+0.13*pressure)*cos(ripple);
       float sag=flex*(0.48-0.37*pressure);
       return vec3(offset.x,point.y+lift-sag,offset.y);
     }
     ${shader.vertexShader.replace('void main() {',`void main() {
       vec2 root=modelMatrix[3].xz;
       vec2 wind=windAt(root);
       float pressure=clamp(length(wind),0.0,1.0);
       vec2 heading=normalize(0.25*downwind+wind);
       // The flag may sit on a rotated battlefield. Convert world wind to its local axes.
       vec2 localHeading=vec2(dot(heading,normalize(modelMatrix[0].xz)),
         dot(heading,normalize(modelMatrix[2].xz)));
       float phase=4.8*windTime+dot(root,vec2(0.18,-0.13));
       vec3 cloth=clothPosition(position,localHeading,pressure,phase);
     `).replace('#include <beginnormal_vertex>',`#include <beginnormal_vertex>
       vec3 alongCloth=clothPosition(position+vec3(0.005,0.0,0.0),localHeading,pressure,phase)-cloth;
       objectNormal=normalize(cross(alongCloth,vec3(0.0,1.0,0.0)));
     `).replace('#include <begin_vertex>',`#include <begin_vertex>
       transformed=cloth;
     `)}
   `;
 };
 return material;
}

function battlefieldEffects(renderer,ringColors,enemyColor,{fog,ambientTint,hazeColor},snowCover,windTime,lightGraphics) {
 const mask=new T.Scene(), composite=new T.Scene();
 mask.background=new T.Color(0x000000);
 const makeTarget=filter=>new T.WebGLRenderTarget(1,1,{
   minFilter:filter,magFilter:filter,depthTexture:new T.DepthTexture(1,1)
 });
 const field=makeTarget(T.LinearFilter), marks=makeTarget(T.NearestFilter), pixel=new T.Vector2();
 const glow=new T.WebGLRenderTarget(1,1,{depthBuffer:false});
 let bloomScale=1, tiltScale=1;
 const highlights=new T.Scene();
 const material=new T.ShaderMaterial({
   defines:lightGraphics ? {LIGHT_GRAPHICS:1} : {},
   uniforms:{
     fieldColor:{value:field.texture},fieldDepth:{value:field.depthTexture},
     glowMap:{value:glow.texture},bloomStrength:{value:0},fxaa:{value:false},
     markColor:{value:marks.texture},markDepth:{value:marks.depthTexture},
     pixel:{value:pixel},ringColors:{value:ringColors},enemyColor:{value:enemyColor},
     focusPlane:{value:new T.Vector4()},
     tiltShiftStrength:{value:.35},
     showTroopMask:{value:false},showMarks:{value:false},perimeterMap:{value:null},perimeterSize:{value:new T.Vector2()},
     worldFromClip:{value:new T.Matrix4()},fogTime:{value:0},fogColor:{value:fog},hazeColor:{value:hazeColor},
     overcast:{value:0},cloudCover:{value:0},cloudShadow:{value:0},cloudLight:{value:0},
     cloudOrigin:{value:new T.Vector2()},cloudSun:{value:new T.Vector2()}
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
     uniform sampler2D glowMap;
     uniform float bloomStrength;
     uniform bool fxaa;
     uniform sampler2D perimeterMap;
     uniform vec2 pixel, perimeterSize;
     uniform vec3 ringColors[3], enemyColor, fogColor;
     uniform vec4 focusPlane;
     uniform mat4 worldFromClip;
     uniform float tiltShiftStrength;
     uniform bool showTroopMask, showMarks;
     varying vec2 screenUv;
     ${groundNoiseGLSL}
     ${overcastGLSL}

     // Follow high-contrast edges in the scene before compositing tactical markers.
     float luma(vec3 c) { return dot(c,vec3(0.299,0.587,0.114)); }
     vec3 smoothEdge(vec2 uv, vec3 center) {
       vec2 other=vec2(pixel.x,-pixel.y);
       float nw=luma(texture2D(fieldColor,uv-pixel).rgb);
       float ne=luma(texture2D(fieldColor,uv+other).rgb);
       float sw=luma(texture2D(fieldColor,uv-other).rgb);
       float se=luma(texture2D(fieldColor,uv+pixel).rgb);
       float low=min(luma(center),min(min(nw,ne),min(sw,se)));
       float high=max(luma(center),max(max(nw,ne),max(sw,se)));
       if (high-low<max(0.025,high*0.125)) return center;
       vec2 dir=vec2(sw+se-nw-ne,nw+sw-ne-se);
       float reduce=max((nw+ne+sw+se)/32.0,1.0/128.0);
       dir=clamp(dir/(min(abs(dir.x),abs(dir.y))+reduce),-8.0,8.0)*pixel;
       vec3 inner=0.5*(texture2D(fieldColor,uv-dir/6.0).rgb+texture2D(fieldColor,uv+dir/6.0).rgb);
       vec3 wide=0.5*inner+0.25*(texture2D(fieldColor,uv-dir*0.5).rgb+texture2D(fieldColor,uv+dir*0.5).rgb);
       float value=luma(wide);
       return value<low || value>high ? inner : wide;
     }

     vec4 softField(vec2 uv, float distanceFromFocus) {
       vec4 color=texture2D(fieldColor,uv);
       if (fxaa) color.rgb=smoothEdge(uv,color.rgb);
       // Keep tilt-shift in the outer 12% of the board at the top and bottom.
       float edgeFade=smoothstep(0.38,0.48,abs(uv.y-0.5));
       float blur=0.75*tiltShiftStrength*edgeFade*smoothstep(0.32,1.0,distanceFromFocus);
       if (blur<=0.0) return color;

       // Keep the blur circular in framebuffer pixels at any aspect ratio.
       vec2 offset=4.5*blur*pixel;
       vec2 inner=offset*0.36;
       color*=4.0;
       color+=3.0*(texture2D(fieldColor,uv+vec2(inner.x,0.0))
                  +texture2D(fieldColor,uv-vec2(inner.x,0.0))
                  +texture2D(fieldColor,uv+vec2(0.0,inner.y))
                  +texture2D(fieldColor,uv-vec2(0.0,inner.y)));
       #ifdef LIGHT_GRAPHICS
       return color/16.0;
       #else
       vec2 diagonal=offset*0.7071;
       color+=texture2D(fieldColor,uv+vec2(offset.x,0.0))
             +texture2D(fieldColor,uv-vec2(offset.x,0.0))
             +texture2D(fieldColor,uv+vec2(0.0,offset.y))
             +texture2D(fieldColor,uv-vec2(0.0,offset.y));
       color+=2.0*(texture2D(fieldColor,uv+diagonal)+texture2D(fieldColor,uv-diagonal)
                  +texture2D(fieldColor,uv+vec2(diagonal.x,-diagonal.y))
                  +texture2D(fieldColor,uv+vec2(-diagonal.x,diagonal.y)));
       return color/28.0;
       #endif
     }

     vec2 visibleMark(vec2 uv, float limit) {
       float depth=texture2D(markDepth,uv).r;
       float surface=min(limit,texture2D(fieldDepth,uv).r);
       return depth<1.0 && depth<=surface+0.00001 ? texture2D(markColor,uv).gb : vec2(0.0);
     }

     void main() {
       float depth=texture2D(fieldDepth,screenUv).r;
       vec4 world=worldFromClip*vec4(screenUv*2.0-1.0,depth*2.0-1.0,1.0);
       vec2 ground=world.xz/world.w;
       float perimeter=texture2D(perimeterMap,ground/perimeterSize+0.5).r;
       float distanceFromFocus=abs(dot(focusPlane,world)/world.w);
       gl_FragColor=softField(screenUv,distanceFromFocus);
       if (bloomStrength>0.0) {
         vec2 d=3.0*pixel;
         vec3 halo=texture2D(glowMap,screenUv+d).rgb+texture2D(glowMap,screenUv-d).rgb
                  +texture2D(glowMap,screenUv+vec2(d.x,-d.y)).rgb
                  +texture2D(glowMap,screenUv+vec2(-d.x,d.y)).rgb;
         gl_FragColor.rgb+=0.25*bloomStrength*halo*(1.0-gl_FragColor.rgb);
       }
       if (cloudShadow>0.0) gl_FragColor.rgb=paintCloudShadows(gl_FragColor.rgb,world.xyz/world.w);
       if (overcast>0.0) gl_FragColor.rgb=paintOvercast(gl_FragColor.rgb,perimeter);
       if (showTroopMask) {
         float ring=texture2D(markColor,screenUv).r;
         // The mask contains the nearest troop even when scenery covers it.
         if (ring>0.0 && texture2D(markDepth,screenUv).r>depth+0.00001) {
           gl_FragColor=vec4(ringColors[int(ring*4.0+0.5)-1],1.0);
         } else if (showMarks && dot(visibleMark(screenUv,depth),vec2(1.0))==0.0) {
           vec2 edge=max(visibleMark(screenUv+vec2(pixel.x,0.0),depth),visibleMark(screenUv-vec2(pixel.x,0.0),depth));
           edge=max(edge,visibleMark(screenUv+vec2(0.0,pixel.y),depth));
           edge=max(edge,visibleMark(screenUv-vec2(0.0,pixel.y),depth));
           if (edge.g>0.0) gl_FragColor=vec4(enemyColor,1.0);
           else if (edge.r>0.0) gl_FragColor=vec4(1.0);
         }
       }
       if (perimeter>0.06) {
         vec2 drift=fogTime*vec2(0.20,-0.13);
         float mist=0.65*groundNoise((ground+drift)*0.064)
           +0.35*groundNoise((ground-drift*0.4)*0.136);
         mist=mix(mist,0.5,overcast);
         float veil=smoothstep(0.12,0.78,perimeter+(mist-0.5)*0.18);
         float opacity=veil*mix(0.84,0.95,overcast);
         gl_FragColor.rgb=mix(gl_FragColor.rgb,fogColor*(0.78+0.46*mist),opacity);
       }
       #include <colorspace_fragment>
     }
   `,
   depthTest:false,depthWrite:false
 });
 const screen=new T.Mesh(new T.PlaneGeometry(2,2),material);
 screen.frustumCulled=false;
 composite.add(screen);
 const uniforms=material.uniforms;
 // Average each 4x4 block with bilinear taps, isolating highlights in linear color.
 const extract=new T.Mesh(screen.geometry,new T.ShaderMaterial({
   uniforms:{fieldColor:uniforms.fieldColor,pixel:uniforms.pixel},
   vertexShader:material.vertexShader,
   fragmentShader:`
     uniform sampler2D fieldColor;
     uniform vec2 pixel;
     varying vec2 screenUv;
     vec3 highlight(vec2 offset) {
       vec3 c=texture2D(fieldColor,screenUv+offset).rgb;
       return c*smoothstep(0.35,0.8,dot(c,vec3(0.2126,0.7152,0.0722)));
     }
     void main() {
       vec2 other=vec2(pixel.x,-pixel.y);
       gl_FragColor=vec4(0.25*(highlight(pixel)+highlight(-pixel)+highlight(other)+highlight(-other)),1.0);
     }
   `,
   depthTest:false,depthWrite:false
 }));
 extract.frustumCulled=false;
 highlights.add(extract);
 // Draw flower pixels after tilt-shift and use the field depth to keep them behind scenery.
 const flowerPixels=new T.Points(new T.BufferGeometry(),new T.ShaderMaterial({
   uniforms:{perimeterMap:uniforms.perimeterMap,perimeterSize:uniforms.perimeterSize,fieldDepth:uniforms.fieldDepth,pixel:uniforms.pixel,flowerLight:{value:ambientTint},snowCover,windTime},
   vertexColors:true,
   transparent:true,
   depthWrite:false,
   vertexShader:`
     uniform sampler2D perimeterMap;
     uniform vec2 perimeterSize;
     attribute vec2 bloomSize;
     varying vec4 bloomColor;
     ${meadowWindGLSL}
     void main() {
       bloomColor=color;
       bloomColor.a*=1.0-smoothstep(0.12,0.78,texture2D(perimeterMap,position.xz/perimeterSize+0.5).r);
       gl_PointSize=1.0;
       vec3 bend=bloomSize.x*meadowBend(position.xz,bloomSize.y,flowerFlexibility);
       gl_Position=projectionMatrix*modelViewMatrix*vec4(position+bend,1.0);
     }
   `,
   fragmentShader:`
     uniform sampler2D fieldDepth;
     uniform vec2 pixel;
     uniform vec3 flowerLight;
     uniform float snowCover;
     varying vec4 bloomColor;
     void main() {
       if (gl_FragCoord.z>texture2D(fieldDepth,gl_FragCoord.xy*pixel).r+0.00001) discard;
       gl_FragColor=vec4(bloomColor.rgb*flowerLight,bloomColor.a*(1.0-smoothstep(0.05,0.62,snowCover)));
       #include <colorspace_fragment>
     }
   `
 }));
 flowerPixels.name='Wildflower pixels';
 flowerPixels.frustumCulled=false;
 flowerPixels.renderOrder=1;
 flowerPixels.geometry.setDrawRange(0,0);
 composite.add(flowerPixels);
 return {mask,flowerPixels,
   setGraphics({aa,bloom,tiltShift}) {
     bloomScale=Number(bloom);
     tiltScale=Number(tiltShift);
     uniforms.fxaa.value=aa==='fxaa' || aa==='both';
     // The final canvas only receives a fullscreen composite. Multisample the 3D scene.
     const samples=aa==='msaa' || aa==='both' ? Math.min(4,renderer.capabilities.maxSamples) : 0;
     if (field.samples===samples) return;
     field.dispose();
     field.samples=samples;
   },
   setFocusPlane(ground,viewX,viewZ,range) {
     // Tilt toward the camera and express distance in units of the focus range.
     const tilt=.35;
     const offset=tilt*ground.y+viewX*ground.x+viewZ*ground.z;
     uniforms.focusPlane.value.set(viewX/range,tilt/range,viewZ/range,-offset/range);
   },
   setPerimeter(map) {
     uniforms.perimeterMap.value?.dispose();
     const perimeter=perimeterTexture(map);
     uniforms.perimeterMap.value=perimeter.texture;
     uniforms.perimeterSize.value.set(perimeter.width,perimeter.depth);
     return perimeter.sample;
   },
   setWeather({cloudCover,cloudShadow,overcast},sun,seed=0) {
     uniforms.cloudCover.value=cloudCover;
     uniforms.cloudShadow.value=cloudShadow;
     uniforms.overcast.value=overcast;
     if (!cloudShadow) return;
     uniforms.cloudOrigin.value.set((seed&0xff)*2.1,((seed>>>8)&0xff)*2.25);
     const {x,y,z}=sun.position, height=Math.max(235,y);
     uniforms.cloudSun.value.set(x/height,z/height);
     uniforms.cloudLight.value=T.MathUtils.smoothstep(y,-75,235);
   },
   draw(scene,camera,showTroopMask,outlined,time,zoom,showElevation) {
     const {width,height}=renderer.domElement;
     field.setSize(width,height);
     pixel.set(1/width,1/height);
     uniforms.showTroopMask.value=showTroopMask;
     uniforms.showMarks.value=outlined;
     uniforms.fogTime.value=time;
     uniforms.tiltShiftStrength.value=showElevation ? 0 : tiltScale*(1-.65/(zoom*zoom));
     uniforms.worldFromClip.value.multiplyMatrices(camera.matrixWorld,camera.projectionMatrixInverse);
     renderer.setRenderTarget(field);
     renderer.render(scene,camera);
     uniforms.bloomStrength.value=showElevation ? 0 : .075*bloomScale;
     if (uniforms.bloomStrength.value>0) {
       glow.setSize(Math.ceil(width/4),Math.ceil(height/4));
       renderer.setRenderTarget(glow);
       renderer.render(highlights,camera);
     }
     if (showTroopMask) {
       marks.setSize(width,height);
       renderer.setRenderTarget(marks);
       renderer.render(mask,camera);
     }
     renderer.setRenderTarget(null);
     flowerPixels.visible=!showElevation && flowerPixels.geometry.drawRange.count>0;
     renderer.render(composite,camera);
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

function pavementGeometry({perimeter}) {
 if (!perimeter) return new T.BufferGeometry();
 // One continuous paved surface follows the fortified wall with no grass inside.
 const shape=new T.Shape(perimeter.map(([x,z])=>new T.Vector2(x,z)));
 return new T.ShapeGeometry(shape).rotateX(-Math.PI/2);
}

function cityPavement(plan,snowCover) {
 const canvas=document.createElement('canvas');
 canvas.width=canvas.height=256;
 const pen=canvas.getContext('2d');
 const stones=['#989081','#8c8577','#a19989','#928b7c','#8e8779','#9d9585','#948c7e'];
 pen.fillStyle='#6f695d';
 pen.fillRect(0,0,256,256);
 const widths=[20,28,36,24,32,20,36,28,32];
 for (let row=0;row<16;row++) {
   let x=-(row*17%28);
   for (let i=0;i<widths.length;i++) {
     const w=widths[(i+row)%widths.length];
     pen.fillStyle=stones[(row*5+i*3+row*i*i)%stones.length];
     pen.fillRect(x,row*16,w-1,15);
     if (x<0) pen.fillRect(x+256,row*16,w-1,15);
     x+=w;
   }
 }
 const texture=new T.CanvasTexture(canvas);
 texture.colorSpace=T.SRGBColorSpace;
 texture.wrapS=texture.wrapT=T.RepeatWrapping;
 texture.repeat.set(.24,.24);
 texture.magFilter=T.NearestFilter;
 const floor=new T.Mesh(pavementGeometry(plan),terrainMaterial(texture,snowCover));
 floor.receiveShadow=true;
 return floor;
}

const riverSurfaceEpsilon=.008;

function terrainMaterial(grass,snowCover,stone,{leafLitter=false}={}) {
 const material=new T.MeshLambertMaterial({map:grass,vertexColors:Boolean(stone)||leafLitter});
 material.customProgramCacheKey=()=>leafLitter ? 'snowy-leaf-litter' : stone ? 'snowy-relief' : 'snowy-plane';
 material.onBeforeCompile=shader=>{
   shader.uniforms.snowCover=snowCover;
   if (stone) shader.uniforms.stoneMap={value:stone};
   shader.vertexShader=`
     varying vec3 groundPosition, groundNormal;
     ${stone ? 'attribute float waterDepth; varying float groundWaterDepth;' : ''}
     ${shader.vertexShader.replace('#include <begin_vertex>',`
       #include <begin_vertex>
       groundPosition=(modelMatrix*vec4(position,1.0)).xyz;
       groundNormal=objectNormal;
       ${stone ? 'groundWaterDepth=waterDepth;' : ''}
     `)}
   `;
   shader.fragmentShader=`
     varying vec3 groundPosition, groundNormal;
     uniform float snowCover;
     ${stone ? 'uniform sampler2D stoneMap; varying float groundWaterDepth;' : ''}
     ${groundNoiseGLSL}
     ${snowTextureGLSL}
     ${bayerDitherGLSL}
     ${shader.fragmentShader.replace('#include <map_fragment>',`
       #include <map_fragment>
       float slope=1.0-normalize(groundNormal).y;
       vec2 ground=groundPosition.xz;
       ${stone ? `
       float weathering=(groundNoise(ground*0.27)-0.5)*0.15
         +(groundNoise(ground*0.91)-0.5)*0.07;
       float exposed=smoothstep(0.12,0.43,slope+weathering);
       vec2 stoneUv=(ground+groundPosition.y*vec2(0.31,0.67))/15.0;
       vec3 stoneColor=texture2D(stoneMap,stoneUv).rgb;
       diffuseColor.rgb=mix(diffuseColor.rgb,stoneColor,0.94*exposed);
       ` : ''}
     `).replace('#include <color_fragment>',`
       #include <color_fragment>
       if (snowCover>0.0${stone ? ` && groundWaterDepth<=${riverSurfaceEpsilon}` : ''}) {
         vec2 texel=snowTexel(ground);
         vec2 pixelPosition=(texel+0.5)*0.25;
         float grain=groundNoise(pixelPosition*0.38);
         float snowPattern=0.56*groundNoise(pixelPosition*0.065)+0.29*groundNoise(pixelPosition*0.15)+0.15*grain;
         // Dither the edges of growing patches. Deep snow reaches even the steepest ground.
         float buildup=mix(snowCover*1.19,1.95,smoothstep(0.70,1.0,snowCover));
         float settled=smoothstep(-0.09,0.09,buildup+(snowPattern-0.5)*1.48-0.56-slope*0.52);
         float phase=floor(16.0*groundHash(floor(texel*0.25)));
         vec2 offset=vec2(mod(phase,4.0),floor(phase*0.25));
         float edge=settled-bayerDither(texel+offset);
         float coverage=smoothstep(0.0,0.03,edge)*smoothstep(0.0,0.03,snowCover);
         ${leafLitter ? 'if (coverage>=1.0) discard;' : ''}
         diffuseColor.rgb=mix(diffuseColor.rgb,snowColorAt(texel,grain),coverage);
       }
     `)}
   `;
 };
 return material;
}

function riverMaterial(lighting) {
 const material=new T.MeshLambertMaterial({color:'#15536d',transparent:true,depthWrite:false});
 material.customProgramCacheKey=()=> 'channel-flow-water';
 material.onBeforeCompile=shader=>{
   Object.assign(shader.uniforms,lighting);
   shader.uniforms.shallows={value:new T.Color('#4a868b')};
   shader.vertexShader=`
     attribute float waterDepth;
     attribute vec4 riverFlow;
     varying float depthInRiver;
     varying vec2 waterPosition;
     varying vec4 channelFlow;
     ${shader.vertexShader.replace('#include <begin_vertex>',`
       #include <begin_vertex>
       depthInRiver=waterDepth;
       waterPosition=position.xz;
       channelFlow=riverFlow;
     `)}
   `;
   shader.fragmentShader=`
     varying float depthInRiver;
     varying vec2 waterPosition;
     varying vec4 channelFlow;
     uniform vec3 shallows;
     uniform float riverTime;
     uniform vec3 riverView, riverSun, riverSunlight;
     ${groundNoiseGLSL}
     ${shader.fragmentShader.replace('#include <shadowmap_pars_fragment>',`
       #include <shadowmap_pars_fragment>
       #include <shadowmask_pars_fragment>
     `).replace('#include <color_fragment>',`
       #include <color_fragment>
       if (depthInRiver<=${riverSurfaceEpsilon}) discard;
       vec2 pixel=(floor(waterPosition*3.0)+0.5)/3.0;
       float tick=floor(riverTime*12.0)/12.0;
       vec2 along=dot(channelFlow.zw,channelFlow.zw)>0.00001 ? normalize(channelFlow.zw) : vec2(1.0,0.0);
       vec2 across=vec2(-along.y,along.x);
       vec2 pixelOffset=pixel-waterPosition;
       vec2 streamPixel=channelFlow.xy+vec2(dot(pixelOffset,along),dot(pixelOffset,across));
       vec2 drift=streamPixel-vec2(tick*2.25,0.0);
       vec2 waveUv=drift*vec2(0.83,0.34);
       vec2 warp=vec2(groundNoise(waveUv*0.32+vec2(11.9,27.1)),
                      groundNoise(waveUv*0.38+vec2(-23.6,6.8)))-0.5;
       vec2 wave=waveUv+warp*0.95;
       float waveHeight=groundNoise(wave);
       float reflectionVariation=groundNoise(drift*vec2(0.16,0.23)+vec2(18.6,8.3));
       float mottling=groundNoise(pixel*0.83);
       float ripples=step(0.71,waveHeight+0.12*reflectionVariation);
       float depthTint=clamp(floor(depthInRiver*14.0)/7.0,0.0,1.0);
       diffuseColor.rgb=mix(shallows,diffuseColor.rgb,depthTint);
       diffuseColor.rgb*=0.90+0.20*mottling;
       diffuseColor.rgb+=ripples*vec3(0.017,0.033,0.038);
       diffuseColor.a=mix(0.18,0.51,depthTint);
     `).replace('#include <opaque_fragment>',`
       // Moving wave slopes reflect the directional sun in discrete pixels.
       float slopeAlong=groundNoise(wave-vec2(0.28,0.0))-groundNoise(wave+vec2(0.28,0.0));
       float slopeAcross=groundNoise(wave-vec2(0.0,0.32))-groundNoise(wave+vec2(0.0,0.32));
       vec2 fine=vec2(groundNoise(drift*vec2(1.86,0.97)+vec2(37.1,11.3)),
                      groundNoise(drift*vec2(1.46,1.31)+vec2(-8.2,21.4)))-0.5;
       vec2 slope=vec2(0.82*slopeAlong,0.64*slopeAcross)+0.49*fine;
       vec2 normalXZ=along*slope.x+across*slope.y;
       vec3 rippleNormal=normalize(vec3(normalXZ.x,1.0,normalXZ.y));
       vec3 reflection=reflect(-riverSun,rippleNormal);
       float alignment=dot(reflection,riverView);
       float sunGlint=0.16*step(0.946,alignment)+0.32*step(0.979,alignment)+0.57*step(0.995,alignment);
       float reflectionMask=sunGlint*(0.30+0.92*reflectionVariation)*getShadowMask();
       outgoingLight+=riverSunlight*reflectionMask;
       diffuseColor.a+=0.23*reflectionMask*max(riverSunlight.r,max(riverSunlight.g,riverSunlight.b));
       #include <opaque_fragment>
     `)}
   `;
 };
 return material;
}

function snowyBoxMaterial(snowCover,options) {
 const material=new T.MeshLambertMaterial(options);
 material.onBeforeCompile=shader=>{
   shader.uniforms.snowCover=snowCover;
   shader.vertexShader=`
     varying vec2 snowPosition, snowFace;
     ${shader.vertexShader.replace('#include <begin_vertex>',`
       #include <begin_vertex>
       vec4 snowVertex=vec4(position,1.0);
       float boxHeight=length(modelMatrix[1].xyz);
       #ifdef USE_INSTANCING
         snowVertex=instanceMatrix*snowVertex;
         boxHeight*=length(instanceMatrix[1].xyz);
       #endif
       snowPosition=(modelMatrix*snowVertex).xz;
       snowFace=vec2(objectNormal.y,(0.5-position.y)*boxHeight);
     `)}
   `;
   shader.fragmentShader=`
     varying vec2 snowPosition, snowFace;
     uniform float snowCover;
     ${groundNoiseGLSL}
     ${snowTextureGLSL}
     ${shader.fragmentShader.replace('#include <color_fragment>',`
       #include <color_fragment>
       if (snowCover>0.0 && snowFace.x>-0.5) {
         vec2 texel=snowTexel(snowPosition);
         vec2 pixelPosition=(texel+0.5)*0.25;
         float drift=groundNoise(pixelPosition*0.42+vec2(17.0,8.0));
         float grain=groundNoise(pixelPosition*1.6);
         float dust=step(0.35,snowCover+(drift-0.5)*0.43+(grain-0.5)*0.18);
         dust*=smoothstep(0.0,0.14,snowCover);
         // Let settled snow spill a little over the upper edges as it deepens.
         float depth=(0.025+0.24*snowCover)*(0.55+0.60*grain);
         float rim=step(snowFace.y,depth);
         float coverage=dust*(snowFace.x>0.5 ? 1.0 : 0.88*rim);
         diffuseColor.rgb=mix(diffuseColor.rgb,snowColorAt(texel,grain),coverage);
       }
     `)}
   `;
 };
 return material;
}

const lowElevationColor=elevationRamp[0];

function elevationMaterial(blockedTerrain) {
 return new T.ShaderMaterial({
   uniforms:{
     elevationColors:{value:elevationRamp.map(color=>new T.Color(color))},
     blockedColor:{value:new T.Color(impassableColor)}, blockedTerrain:{value:blockedTerrain},
     terrainSize:{value:new T.Vector2()}, maxHeight:{value:MAX_TERRAIN_HEIGHT}
   },
   vertexShader:`
     varying vec3 terrainPosition;
     void main() {
       terrainPosition=position;
       gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);
     }
   `,
   fragmentShader:`
     uniform vec3 elevationColors[${elevationRamp.length}], blockedColor;
     uniform sampler2D blockedTerrain;
     uniform vec2 terrainSize;
     uniform float maxHeight;
     varying vec3 terrainPosition;
     void main() {
       float height=terrainPosition.y;
       float level=clamp(height/maxHeight,0.0,1.0)*${elevationRamp.length-1}.0;
       int lower=min(int(level),${elevationRamp.length-2});
       vec3 color=mix(elevationColors[lower],elevationColors[lower+1],level-float(lower));
       float band=height/5.0;
       float width=clamp(fwidth(band),0.001,0.2);
       float distance=abs(band-floor(band+0.5));
       float contour=(1.0-smoothstep(0.0,width,distance))*step(0.5,band)*step(0.001,fwidth(band));
       float coverage=texture2D(blockedTerrain,terrainPosition.xz/terrainSize+0.5).r;
       float blocked=all(lessThanEqual(abs(terrainPosition.xz),0.5*terrainSize)) ? 0.78*smoothstep(0.5,0.82,coverage) : 0.0;
       gl_FragColor=vec4(mix(color,blockedColor,blocked)*(1.0-0.42*contour),1.0);
       #include <colorspace_fragment>
     }
   `
 });
}

function grassTuftGeometry(palette) {
 const positions=[], colors=[], indices=[];
 const [root,leaf,tip]=palette.map(color=>new T.Color(color));
 for (const [heading,height,lean,width] of [
   [0,.62,.32,.17],[1.52,.49,.43,.15],[3.38,.76,.35,.17],[4.81,.69,.34,.15]
 ]) {
   const dx=Math.cos(heading), dz=Math.sin(heading), first=positions.length/3;
   positions.push(dx*.04-dz*width,0,dz*.04+dx*width,dx*.04+dz*width,0,dz*.04-dx*width,
     dx*lean*.44-dz*width*.57,height*.56,dz*lean*.44+dx*width*.57,
     dx*lean*.44+dz*width*.57,height*.56,dz*lean*.44-dx*width*.57,dx*lean,height,dz*lean);
   for (const shade of [root,root,leaf,leaf,tip]) colors.push(shade.r,shade.g,shade.b);
   indices.push(first,first+1,first+2,first+1,first+3,first+2,first+2,first+3,first+4);
 }
 const geometry=new T.BufferGeometry();
 geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));
 geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3));
 geometry.setIndex(indices);
 geometry.computeVertexNormals();
 return geometry;
}

// Tall clumps of blades: rushes carry a cattail spike outside spring and
// tall grass carries seed heads.
const reedStems=[
 [.2,1.62,.1,.075,true],[1.4,1.25,.22,.07],[2.5,1.84,.08,.075,true],[3.3,1.08,.34,.07],
 [4.3,1.46,.16,.075],[5.4,1.2,.28,.07],[.9,.86,.42,.09],[3.9,.78,.46,.09]
];
const tallGrassStems=[
 [0,1.38,.36,.06,true],[.7,1.12,.48,.07],[1.5,1.55,.3,.06,true],[2.2,.96,.55,.08],[2.9,1.3,.42,.06],
 [3.6,1.62,.26,.06,true],[4.3,1.05,.5,.07],[5,1.42,.38,.06,true],[5.7,.9,.56,.08],[1.1,.72,.6,.09],[4.7,.7,.62,.09]
];
function bladeClumpGeometry([root,leaf,tip,spike],stems,headLength=.18,headWidth=.075) {
 const positions=[], colors=[], indices=[];
 const shades=[root,leaf,tip].map(color=>new T.Color(color)), head=spike && new T.Color(spike);
 for (const [heading,height,lean,width,cattail] of stems) {
   const dx=Math.cos(heading), dz=Math.sin(heading), first=positions.length/3;
   const bx=dx*.09, bz=dz*.09, tx=bx+dx*lean, tz=bz+dz*lean;
   positions.push(bx-dz*width,0,bz+dx*width,bx+dz*width,0,bz-dx*width,
     bx+dx*lean*.4-dz*width*.7,height*.55,bz+dz*lean*.4+dx*width*.7,
     bx+dx*lean*.4+dz*width*.7,height*.55,bz+dz*lean*.4-dx*width*.7,tx,height,tz);
   for (const shade of [shades[0],shades[0],shades[1],shades[1],shades[2]]) colors.push(shade.r,shade.g,shade.b);
   indices.push(first,first+1,first+2,first+1,first+3,first+2,first+2,first+3,first+4);
   if (!cattail || !head) continue;
   // Two crossed quads form the brown spike just below the stem tip.
   const cx=bx+dx*lean*.86, cz=bz+dz*lean*.86;
   for (const [ux,uz] of [[headWidth,0],[0,headWidth]]) {
     const start=positions.length/3, low=height*(.9-headLength);
     positions.push(cx-ux,low,cz-uz,cx+ux,low,cz+uz,cx+ux,height*.9,cz+uz,cx-ux,height*.9,cz-uz);
     for (let i=0;i<4;i++) colors.push(head.r,head.g,head.b);
     indices.push(start,start+1,start+2,start,start+2,start+3);
   }
 }
 const geometry=new T.BufferGeometry();
 geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));
 geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3));
 geometry.setIndex(indices);
 geometry.computeVertexNormals();
 return geometry;
}

const vegetationPalettes=new Map(Object.entries({
 spring:{
   ground:['#8ba95e','#8eae63','#87a45a','#91ad62','#85a05a'],
   outside:['#718b52','#749054','#6b854f','#78935a','#6e884f'],
   meadow:'#cceabe', blades:['#648144','#91aa54','#b0c468'], grassTint:['#f5edcd','#e3f7c7'],
   reeds:['#4c7436','#6d9644','#a3c062'], tallGrass:['#5f7f3e','#86a54f','#b9cb72','#d6d29a'], bankGrass:'#cff0b4',
   shrubs:[['#486b40','#5f8249','#739650'],['#526f3c','#678745','#7f9951']],
   borderShrubs:['#587948','#718f4d'], borderGrass:['#728952','#8ca05e','#6f884d']
 },
 fall:{
   ground:['#9b8d5f','#9b9567','#a7996c','#979363','#93815b','#a18e62'],
   outside:['#837651','#8d7f58','#878059','#918361','#7e7450'],
   meadow:'#eadbb0', blades:['#787348','#a59a57','#c4b575'], grassTint:['#f6e2b9','#d2dbab'],
   reeds:['#76683b','#9e8a4e','#c8b273','#5b3a24'], tallGrass:['#857846','#b09d5c','#d6bf80','#e6d6a6'], bankGrass:'#d6e0a6',
   shrubs:[['#765333','#926636','#aa7f43'],['#794537','#985441','#ae6e4b'],['#67613d','#807342','#9b874d']],
   borderShrubs:['#77543a','#986341'], borderGrass:['#8a7850','#aa935e','#7f7448']
 },
 summer:{
   ground:['#889452','#8b9454','#858f50','#96915b','#a49864','#7d9255'],
   outside:['#6d7849','#75804e','#65764a','#817d50','#7b8152'],
   meadow:'#c5dda2', blades:['#68723c','#8f9b4d','#bbae6c'], grassTint:['#f3d9aa','#dceeb7'],
   reeds:['#465f30','#67843c','#9fa75b','#5f3e27'], tallGrass:['#6b7a3a','#9aa553','#cdc27a','#e4d196'], bankGrass:'#cfeeb0',
   shrubs:[['#365238','#486338','#60783e'],['#414f30','#546438','#6b7942']],
   borderShrubs:['#415c35','#60773d'], borderGrass:['#78814a','#9d9960','#73834b']
 },
 winter:{
   ground:['#80765e','#897d64','#736c5e','#8b836b','#7b735e'],
   outside:['#69685a','#716e5f','#66665b','#777464','#6c695c'],
   meadow:'#b7bda0', blades:['#665e49','#948568','#b4a482'], grassTint:['#ead9bd','#bac39e'],
   reeds:['#796b4f','#a1906e','#c6b58f','#4d3828'], tallGrass:['#81745a','#a69779','#c8b996','#ddd0b2'], bankGrass:'#c3c9a3',
   shrubs:[['#3c4d42','#4f6051','#627366'],['#655e50','#796f60','#8b7e6a'],['#4b5344','#5c6652','#72806a']],
   borderShrubs:['#515748','#696a58'], borderGrass:['#807357','#9c8d6e','#746b53']
 }
}).map(([season,{blades,grassTint,meadow,reeds,tallGrass,bankGrass,...palette}])=>[season,{
 ...palette, grassBlades:grassTuftGeometry(blades), meadow:new T.Color(meadow),
 reeds:bladeClumpGeometry(reeds,reedStems), tallGrass:bladeClumpGeometry(tallGrass,tallGrassStems,.28,.06),
 bankGrass:new T.Color(bankGrass),
 grassTint:grassTint.map(color=>new T.Color(color))
}]));
const defaultVegetation=vegetationPalettes.get('spring');

const taperedWood=box.clone();
const taperedTop=.52;
const woodPositions=taperedWood.getAttribute('position');
for (let i=0;i<woodPositions.count;i++) {
 if (woodPositions.getY(i)>0) {
   woodPositions.setX(i,taperedTop*woodPositions.getX(i));
   woodPositions.setZ(i,taperedTop*woodPositions.getZ(i));
 }
}
taperedWood.computeVertexNormals();

const litterPalette=['#a45a2d','#b87031','#8d4730','#c49946','#a8803a'].map(color=>new T.Color(color));
const leafOutline=[[-.54,0],[-.2,-.27],[.18,-.3],[.52,.04],[.18,.3],[-.18,.23]];

function meadowMaterial(snowCover,windTime,groundLight=false) {
 const material=new T.MeshLambertMaterial({vertexColors:true,side:T.DoubleSide});
 material.customProgramCacheKey=()=>groundLight ? 'meadow-dither-ground-light' : 'meadow-dither';
 material.onBeforeCompile=shader=>{
   shader.uniforms.snowCover=snowCover;
   shader.uniforms.windTime=windTime;
   shader.vertexShader=`attribute float meadowOpacity;
     varying float vMeadowOpacity;
     ${meadowWindGLSL}
     ${shader.vertexShader.replace('#include <begin_vertex>',
       `#include <begin_vertex>
       vMeadowOpacity = meadowOpacity;
       vec3 bend = meadowBend(instanceMatrix[3].xz, position.y, ${groundLight ? '1.0' : 'flowerFlexibility'});
       // Instance transforms use uniform scale and rotate each plant around Y.
       transformed += vec3(dot(instanceMatrix[0].xyz,bend),dot(instanceMatrix[1].xyz,bend),
         dot(instanceMatrix[2].xyz,bend)) / instanceMatrix[1].y;
       ${groundLight ? 'vColor.rgb *= 1.0 + 0.18 * length(bend.xz);' : ''}`)}`;
   if (!groundLight) {
     // Keep the stem and center colors when the petals receive their instance tint.
     shader.vertexShader=`attribute float petalTint;
       ${shader.vertexShader.replace('#include <color_vertex>',
         '#include <color_vertex>\n vColor.rgb = mix(color, vColor.rgb, petalTint);')}`;
   }
   shader.fragmentShader=`varying float vMeadowOpacity;
     uniform float snowCover;
     ${bayerDitherGLSL}
     ${shader.fragmentShader.replace('#include <alphatest_fragment>',
       `#include <alphatest_fragment>
       float aboveSnow=1.0-smoothstep(${groundLight ? '0.22,0.94' : '0.05,0.62'},snowCover);
       if (vMeadowOpacity*aboveSnow <= bayerDither(floor(gl_FragCoord.xy))) discard;`)}`;
   if (groundLight) {
     // Both sides of a blade receive the same light and shadows as flat ground.
     shader.fragmentShader=shader.fragmentShader.replace('#include <normal_fragment_begin>',
       '#include <normal_fragment_begin>\nnormal = mat3(viewMatrix) * vec3(0.0, 1.0, 0.0);');
   }
 };
 return material;
}

function meadowPatch(seed,x,z) {
 const moisture=.78*perlin(seed^0x26bf3177,x,z,59)+.22*perlin(seed^0x882c58bf,x,z,21);
 return T.MathUtils.smoothstep(moisture,.019,.24);
}

const sceneryOverview=1, sceneryStandard=2, sceneryFull=4;
const sceneryClose=sceneryStandard|sceneryFull;
const allSceneryLevels=sceneryOverview|sceneryClose;
const sceneryLevels=[sceneryOverview,sceneryStandard,sceneryFull];

function sceneryLevelAt(pixelsPerTile,previous) {
  // Crowns are much wider than troops, so their details resolve at lower zoom.
  if (pixelsPerTile>=(previous===sceneryFull ? 7.5 : 9)) return sceneryFull;
  if (pixelsPerTile>=(previous===sceneryOverview ? 4.5 : 3.5)) return sceneryStandard;
  return sceneryOverview;
}

export function battlefield(canvas,{header,reserves,weatherAudio,perspective=false}){
 const lightGraphics=matchMedia('(hover: none) and (pointer: coarse)').matches;
 const renderer=new T.WebGLRenderer({canvas,antialias:false});
 renderer.setClearColor('#728b54');
 renderer.shadowMap.enabled=true;
 renderer.shadowMap.type=T.BasicShadowMap;
 renderer.shadowMap.autoUpdate=false;
 const scene=new T.Scene(), lighting=battlefieldLighting(scene,lightGraphics);
 const {sun,lightning}=lighting;
 const precipitation=createPrecipitation(scene);
 const weatherBlend=createWeatherBlend(clearWeather);
 const audibleTrees=[];
 const snowCover={value:0};
 const windTime={value:0};
 const arena=new T.Group();
 scene.add(arena);
 const orthographicCamera=new T.OrthographicCamera(-20,20,20,-20,.1,200);
 const perspectiveCamera=new T.PerspectiveCamera();
 let camera=perspective ? perspectiveCamera : orthographicCamera;
 const batches=new Map(), sceneryBatches=[];
 let sceneryLevel=sceneryOverview;
 // Keep static batches local so both the view and shadow cameras can skip distant forest.
 const sceneryCellSize=128;
 const tilePaint=new T.MeshLambertMaterial(), snowyTilePaint=snowyBoxMaterial(snowCover);
 const panePaint=new T.MeshLambertMaterial({emissive:0xffac49,emissiveIntensity:0});
 function tile(x,y,z,w,h,d,color,snowy=false,orientation,geometry=box,levels=allSceneryLevels,
   material=snowy ? snowyTilePaint : tilePaint,home) {
   // Replacement silhouettes have their own batches. Parts that carry through
   // to full detail can share one mesh with a shorter instance count at low zoom.
   const replacement=levels===sceneryOverview || levels===sceneryStandard ? levels : 0;
   const key=`${Math.floor(x/sceneryCellSize)}:${Math.floor(z/sceneryCellSize)}:${geometry.id}:${material.id}:${replacement}`;
   if (!batches.has(key)) batches.set(key,{material,geometry,tiers:new Map()});
   const {tiers}=batches.get(key);
   if (!tiers.has(levels)) tiers.set(levels,[]);
   tiers.get(levels).push([x,y,z,w,h,d,orientation,color,home]);
 }
 let seed=367;function rand(){seed=(seed*1664525+1013904223)>>>0;return seed/4294967296;}
 const groundShape=new T.PlaneGeometry(1,1).rotateX(-Math.PI/2);
 const outsideGrass=grassTexture(defaultVegetation.outside,rand);
 const grass=grassTexture(defaultVegetation.ground,rand);
 const outside=new T.Mesh(groundShape,terrainMaterial(outsideGrass,snowCover));
 const clearing=new T.Mesh(groundShape,terrainMaterial(grass,snowCover));
 outside.position.y=-.03;
 const scenery=new T.Group(), structures=new T.Group();
 scene.add(outside,clearing,scenery);
 arena.add(structures);
 // The scene root, the scenery group and its batches stay at the origin. Opting
 // them out lets three.js skip about a thousand matrix updates on every frame.
 scene.matrixAutoUpdate=scenery.matrixAutoUpdate=false;
 const villageChimneys=[];
 function addVillageChimney(index) {
   const group=new T.Group();
   const brick=new T.MeshLambertMaterial({color:'#877566'});
   const stack=part(group,box,brick,0,.15,0,.19,.53,.21);
   const cap=part(group,box,brick,0,.42,0,.23,.074,.24);
   stack.castShadow=stack.receiveShadow=cap.castShadow=cap.receiveShadow=true;
   const smoke=Array.from({length:5},()=>{
     const puff=new T.Mesh(round,new T.MeshLambertMaterial({
       color:'#dddad0',transparent:true,opacity:0,depthWrite:false
     }));
     group.add(puff);
     return puff;
   });
   arena.add(group);
   villageChimneys.push({index,group,smoke});
 }
 const naturalOutside=outside.material;
 const forestTint=new T.Color('#d4dbdf');
 const stone=grassTexture(['#8b816d','#928773','#817865','#9b8e79','#777563'],rand);
 const landscapeTextures=new Map([[defaultVegetation,{ground:grass,outside:outsideGrass,forest:grass.clone()}]]);
 for (const palette of vegetationPalettes.values()) {
   if (palette===defaultVegetation) continue;
   const ground=grassTexture(palette.ground,rand);
   landscapeTextures.set(palette,{ground,outside:grassTexture(palette.outside,rand),forest:ground.clone()});
 }
 stone.magFilter=T.LinearFilter;
 stone.minFilter=T.LinearMipmapLinearFilter;
 const naturalTerrain=terrainMaterial(grass,snowCover,stone);
 const blockedTerrain=new T.DataTexture(null,1,1,T.RedFormat);
 blockedTerrain.minFilter=blockedTerrain.magFilter=T.LinearFilter;
 const elevationColors=elevationMaterial(blockedTerrain);
 const elevationBackdrop=new T.MeshBasicMaterial({color:lowElevationColor});
 const naturalClearing=clearing.material;
 const relief=new T.Mesh(new T.BufferGeometry(),naturalTerrain);
 const riverLighting={
   riverTime:{value:0}, riverView:{value:new T.Vector3(0,1,0)},
   riverSun:{value:new T.Vector3(0,1,0)}, riverSunlight:{value:new T.Color(0)}
 };
 const water=new T.Mesh(new T.BufferGeometry(),riverMaterial(riverLighting));
 outside.receiveShadow=clearing.receiveShadow=true;
 relief.castShadow=relief.receiveShadow=true;
 water.receiveShadow=true;
 water.renderOrder=-1;
 naturalTerrain.shadowSide=elevationColors.shadowSide=T.FrontSide;
 scene.add(relief,water);
 let surface, cosine=1, sine=0;
 function groundY(x,z) {
   if (layoutVillage) return sceneryHeight(x*cosine+z*sine,z*cosine-x*sine);
   return surface ? surface.heightAt(x*cosine+z*sine,z*cosine-x*sine) : 0;
 }
 function footstepSurface(x,z,cover,rain) {
   const worldX=x*cosine+z*sine, worldZ=z*cosine-x*sine;
   if ((surface?.river?.depthAt(worldX,worldZ)??0)>.04) return 'water';
   const patch=perlin((layoutSeed??0)^0xa799abe3,worldX,worldZ,14);
   if (cover>.72-.22*patch) return 'snow';
   if (surface) {
     const dx=surface.heightAt(worldX+1,worldZ)-surface.heightAt(worldX-1,worldZ);
     const dz=surface.heightAt(worldX,worldZ+1)-surface.heightAt(worldX,worldZ-1);
     if (dx*dx+dz*dz>1.3) return 'gravel';
   }
   if (rain>.65 && patch<.12) return 'mud';
   return patch>.035 ? 'grass' : 'earth';
 }
 let reliefX=[], reliefZ=[];
 function sceneryHeight(x,z) {
   if (!surface) return 0;
   if (!layoutVillage && Math.abs(x)<surface.halfWidth && Math.abs(z)<surface.halfDepth) return surface.heightAt(x,z);
   if (!layoutRelief) return 0;
   const col=reliefCell(reliefX,x), row=reliefCell(reliefZ,z), stride=reliefX.length;
   const dx=T.MathUtils.clamp((x-reliefX[col])/(reliefX[col+1]-reliefX[col]),0,1);
   const dz=T.MathUtils.clamp((z-reliefZ[row])/(reliefZ[row+1]-reliefZ[row]),0,1);
   const vertices=relief.geometry.attributes.position, i=row*stride+col;
   const b=vertices.getY(i+1), c=vertices.getY(i+stride);
   if (dx+dz<=1) return vertices.getY(i)*(1-dx-dz)+b*dx+c*dz;
   return vertices.getY(i+stride+1)*(dx+dz-1)+b*(1-dz)+c*(1-dx);
 }
 // Distance outside the river's nominal edge. Water covers banks below 0.7.
 function sceneryBank(x,z) {
   if (!surface?.river) return Infinity;
   const sx=T.MathUtils.clamp(x,-surface.halfWidth,surface.halfWidth-1e-6);
   const sz=T.MathUtils.clamp(z,-surface.halfDepth,surface.halfDepth-1e-6);
   return surface.river.bankAt(sx,sz);
 }
 function sceneryRiverbed(x,z,padding=0) {
   if (!surface?.river) return false;
   // The outer mesh continues the cross-section at the nearest grid edge.
   const sx=T.MathUtils.clamp(x,-surface.halfWidth,surface.halfWidth-1e-6);
   const sz=T.MathUtils.clamp(z,-surface.halfDepth,surface.halfDepth-1e-6);
   return onRiverbed(surface.river,sx,sz,padding);
 }
 function drawRelief(map) {
   relief.geometry.dispose();
   relief.geometry=new T.BufferGeometry();
   relief.visible=Boolean(surface);
   water.geometry.dispose();
   water.geometry=new T.BufferGeometry();
   const river=surface?.river;
   water.visible=Boolean(river) && !showElevation;
   if (!surface) return;
   const {heights,pace,columns,rows,spacing,halfWidth,halfDepth}=surface;
   // Each texel records one movement cell. The shader softens the mask at cell boundaries.
   blockedTerrain.image={data:Uint8Array.from(pace,speed=>speed===0 ? 255 : 0),width:columns-1,height:rows-1};
   blockedTerrain.needsUpdate=true;
   elevationColors.uniforms.terrainSize.value.set(2*halfWidth,2*halfDepth);
   const positions=[], uvs=[], shades=[], indices=[];
   const waterPositions=[];
   // The relief and the water mesh share the same shoreline, including partially submerged tiles.
   const waterDepths=new Float32Array(heights.length);
   if (river) for (const index of river.triangles) waterDepths[index]=river.level-heights[index];
   const flow=river && riverFlowAttributes(river,surface);
   const depths=[], flows=[], waterIndices=[];
   // Anchor the outer samples to the simulation grid so resizing reveals more of
   // the same landscape. Keep the fine spacing at the join and across river mouths.
   function outerOffsets(halfExtent) {
     const offsets=[];
     if (map.relief) {
       const limit=backdropRadius-halfExtent;
       for (let distance=0;distance<limit;) {
         distance=Math.min(limit,distance+Math.min(16,spacing+2*offsets.length));
         offsets.push(distance);
       }
     }
     return offsets;
   }
   const xOffsets=outerOffsets(halfWidth), zOffsets=outerOffsets(halfDepth);
   const stride=columns+2*xOffsets.length;
   function coordinate(i,count,halfExtent,offsets) {
     if (i<0) return -halfExtent-offsets[-1-i];
     if (i>=count) return halfExtent+offsets[i-count];
     return i*spacing-halfExtent;
   }
   reliefX=Array.from({length:stride},(_,i)=>coordinate(i-xOffsets.length,columns,halfWidth,xOffsets));
   reliefZ=Array.from({length:rows+2*zOffsets.length},(_,i)=>coordinate(i-zOffsets.length,rows,halfDepth,zOffsets));
   const low=new T.Color('#ffffff'), high=new T.Color('#dad4a7'), shade=new T.Color(), tint=new T.Color();
   const silt=new T.Color('#bda987');
   // Grade only the home scene's mesh. The shared battlefield elevation stays intact.
   const cityX=map.castleDepth*sine, cityZ=map.castleDepth*cosine;
   const cityHeight=layoutVillage ? Math.max(surface.heightAt(cityX,cityZ),(river?.level??0)+.5) : 0;
   const cityRadius=villageRadius*layoutScale+spacing;
   const meadowTint=layoutVegetation.meadow, noiseSeed=map.seed^0x7d42ee6b;
   for (let row=-zOffsets.length;row<rows+zOffsets.length;row++) {
     for (let column=-xOffsets.length;column<columns+xOffsets.length;column++) {
       const sourceRow=T.MathUtils.clamp(row,0,rows-1), sourceColumn=T.MathUtils.clamp(column,0,columns-1);
       const index=sourceRow*columns+sourceColumn;
       const sx=sourceColumn*spacing-halfWidth, sz=sourceRow*spacing-halfDepth;
       const x=reliefX[column+xOffsets.length], z=reliefZ[row+zOffsets.length];
       const outer=sourceRow!==row || sourceColumn!==column;
       let height=heights[index];
       if (outer) {
         height=landform(map,x,z);
         if (river) height=riverbedHeight(height,river.banks[index],river.level);
       }
       if (layoutVillage) {
         const distance=Math.hypot(x-cityX,z-cityZ);
         height=T.MathUtils.lerp(cityHeight,height,T.MathUtils.smoothstep(distance,cityRadius,cityRadius+20));
       }
       const vertex=positions.length/3;
       depths.push(waterDepths[index]);
       positions.push(x,height,z);
       uvs.push(x/layoutWidth+.5,.5-z/layoutDepth);
       shade.copy(low).lerp(high,height/MAX_TERRAIN_HEIGHT);
       if (map.relief && height>0) shade.multiply(tint.copy(low).lerp(meadowTint,.42*meadowPatch(noiseSeed,x,z)));
       if (river) {
         const shore=1-T.MathUtils.smoothstep(river.banks[index],-.8,2.4);
         shade.multiply(tint.copy(low).lerp(silt,.78*shore));
         waterPositions.push(x,river.level,z);
         const f=4*index, dx=x-sx, dz=z-sz;
         flows.push(flow[f]+dx*flow[f+2]+dz*flow[f+3],flow[f+1]-dx*flow[f+3]+dz*flow[f+2],flow[f+2],flow[f+3]);
       }
       shades.push(shade.r,shade.g,shade.b);
       if (column===columns+xOffsets.length-1 || row===rows+zOffsets.length-1) continue;
       if (map.relief) {
         const b=vertex+1, c=vertex+stride, d=c+1;
         indices.push(vertex,c,b,b,c,d);
         if (river && (row<0 || column<0 || row>=rows-1 || column>=columns-1)) {
           const east=Math.min(columns-1,Math.max(0,column+1));
           const south=Math.min(rows-1,Math.max(0,row+1));
           const db=waterDepths[sourceRow*columns+east], dc=waterDepths[south*columns+sourceColumn];
           if (Math.max(waterDepths[index],db,dc)>0) waterIndices.push(vertex,c,b);
           if (Math.max(db,dc,waterDepths[south*columns+east])>0) waterIndices.push(b,c,d);
         }
         continue;
       }
       const b=index+1, c=index+columns, d=c+1;
       if (map.relief || height || heights[b] || heights[c]) indices.push(index,c,b);
       if (map.relief || heights[b] || heights[c] || heights[d]) indices.push(b,c,d);
     }
   }
   const waterDepth=new T.Float32BufferAttribute(depths,1);
   relief.geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));
   relief.geometry.setAttribute('uv',new T.Float32BufferAttribute(uvs,2));
   relief.geometry.setAttribute('color',new T.Float32BufferAttribute(shades,3));
   relief.geometry.setAttribute('waterDepth',waterDepth);
   relief.geometry.setIndex(indices);
   relief.geometry.computeVertexNormals();
   if (river) {
     water.geometry.setAttribute('position',new T.Float32BufferAttribute(waterPositions,3));
     water.geometry.setAttribute('waterDepth',waterDepth);
     water.geometry.setAttribute('riverFlow',new T.Float32BufferAttribute(flows,4));
     for (const index of river.triangles) {
       waterIndices.push((Math.floor(index/columns)+zOffsets.length)*stride+index%columns+xOffsets.length);
     }
     water.geometry.setIndex(waterIndices);
     water.geometry.computeVertexNormals();
   }
 }
 grass.repeat.set(W/24,H/24);
 grass.offset.set((1-grass.repeat.x)/2,(1-grass.repeat.y)/2);
 function sizeGrass(mesh,map,width,depth) {
   mesh.scale.set(width,1,depth);
   map.repeat.set(width/24,depth/24);
   map.offset.set((1-map.repeat.x)/2,(1-map.repeat.y)/2);
 }
 const pineNeedles=[
   ['#385b3c','#426b40','#517947','#61864b'],
   ['#41683d','#527846','#618849','#729450'],
   ['#3b5f48','#48704a','#568052','#68905a']
 ];
 const winterPineNeedles=[
   ['#344542','#435450','#51615b','#5d6e65'],
   ['#35433d','#46534a','#526154','#637060'],
   ['#344546','#43565a','#506467','#5c7072']
 ];
 const crownLeaves=[
   ['#41603a','#557641','#6b8749'],
   ['#385c3b','#4a7447','#5f8750'],
   ['#465b32','#61743c','#7e8847']
 ];
 const fallLeaves=[
   ['#843728','#a2482d','#ba6039'],
   ['#943c36','#ae4d3e','#c56545'],
   ['#8c4629','#b65b32','#cb753d']
 ];
 const winterBark=[['#695141','#806452'],['#64564c','#88796a'],['#6f5543','#896e55']];
 const litter={positions:[],colors:[],indices:[]};
 let litterSeed;
 function litterRandom() {
   litterSeed=(Math.imul(litterSeed,1664525)+1013904223)>>>0;
   return litterSeed/2**32;
 }
 function scatterLeafLitter(x,z,scale) {
   const {positions,colors,indices}=litter;
   const count=Math.round(23*scale*(1-.88*T.MathUtils.smoothstep(borderDistanceAt(x,z),-18,0)));
   for (let i=0;i<count;i++) {
     const angle=litterRandom()*Math.PI*2, radius=(.45+3.1*litterRandom()**1.5)*scale;
     const cx=x+.4*scale+radius*Math.cos(angle), cz=z+radius*Math.sin(angle);
     const size=(.32+.46*litterRandom())*Math.sqrt(scale);
     const heading=litterRandom()*Math.PI*2, dx=size*Math.cos(heading), dz=size*Math.sin(heading);
     const color=litterPalette[Math.floor(litterRandom()*litterPalette.length)];
     if (sceneryRiverbed(cx,cz)) continue;
     const center=positions.length/3;
     positions.push(cx,sceneryHeight(cx,cz)+.033,cz);
     colors.push(color.r,color.g,color.b);
     leafOutline.forEach(([u,v],edge)=>{
       const px=cx+u*dx-v*dz, pz=cz+u*dz+v*dx;
       positions.push(px,sceneryHeight(px,pz)+.025,pz);
       colors.push(.85*color.r,.85*color.g,.85*color.b);
       indices.push(center,center+1+(edge+1)%leafOutline.length,center+1+edge);
     });
   }
 }
 function emitLeafLitter() {
   const {positions,colors,indices}=litter;
   if (!indices.length) return;
   const geometry=new T.BufferGeometry();
   geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));
   geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3));
   geometry.setIndex(indices);
   geometry.computeVertexNormals();
   const mesh=new T.Mesh(geometry,terrainMaterial(null,snowCover,null,{leafLitter:true}));
   mesh.name='Fallen leaves';
   mesh.receiveShadow=true;
   mesh.matrixAutoUpdate=false;
   scenery.add(mesh);
   sceneryBatches.push({mesh,counts:{[sceneryFull]:1}});
   positions.length=colors.length=indices.length=0;
 }
 function branch(x,y,z,dx,dy,dz,width,bark,geometry,levels) {
   tile(x+dx/2,y+dy/2,z+dz/2,width,Math.hypot(dx,dy,dz),width,bark,false,[dx,dy,dz],geometry,levels);
 }
 function bareTree(x,y,z,scale,style,palette) {
   const [bark,twigs]=winterBark[palette];
   const heading=style*3*Math.PI*2, variation=(style*9)%1;
   const leanX=.16*Math.cos(heading), leanZ=.16*Math.sin(heading);
   const height=3.5+.55*variation;
   function stem(from,to,width,color,levels) {
     const [a,b,c]=from, [d,e,f]=to;
     branch(x+a*scale,y+b*scale,z+c*scale,(d-a)*scale,(e-b)*scale,(f-c)*scale,width*scale,color,taperedWood,levels);
   }
   const fork=[1.6*leanX,1.6,1.6*leanZ], top=[height*leanX,height,height*leanZ];
   stem([0,-.12,0],fork,.58,bark);
   stem(fork,top,.35,bark);
   stem(top,[top[0]-.28,top[1]+.47,top[2]+.16],.16,twigs,sceneryFull);
   for (const [i,baseHeight] of [1.25,1.76,2.23,2.64].entries()) {
     const angle=heading+i*2.4, turn=i%2 ? -1 : 1;
     const dx=Math.cos(angle), dz=Math.sin(angle);
     const reach=1.42+.4*variation-.16*i, rise=.6-.045*i;
     const [bx,bz]=[baseHeight*leanX,baseHeight*leanZ];
     const elbow=[bx+.61*reach*dx,baseHeight+rise,bz+.61*reach*dz];
     stem([bx,baseHeight,bz],elbow,.32-.037*i,bark,i<2 ? allSceneryLevels : sceneryClose);
     stem(elbow,[bx+reach*dx,baseHeight+rise+.5,bz+reach*dz],.18-.02*i,twigs,i<2 ? sceneryClose : sceneryFull);
     stem(elbow,[elbow[0]+.23*dx-turn*.46*dz,elbow[1]+.63,elbow[2]+.23*dz+turn*.46*dx],.14-.015*i,twigs,sceneryFull);
   }
 }
 function tree(x,z,scale,style){
   const y=sceneryHeight(x,z);
   // The layout's single roll keeps the scatter and the tree's shape stable across seasons.
   const palette=Math.floor(style*9)%3, bark='#715136';
   const winter=layoutSeason==='winter';
   if (weatherAudio?.available) audibleTrees.push({x,z,canopy:scale*(winter && style>=1/3 ? .23 : 1)});
   if (style<1/3 || !layoutSeason) {
     tile(x,y+.57*scale,z,.48*scale,1.15*scale,.48*scale,bark);
     const tiers=winter ? taperedWood : box;
     const needles=(winter ? winterPineNeedles : pineNeedles)[palette];
     tile(x,y+1.885*scale,z,2.65*scale,2.07*scale,2.65*scale,needles[1],true,undefined,taperedWood,sceneryOverview);
     tile(x,y+1.4*scale,z,2.65*scale,1.1*scale,2.65*scale,needles[0],true,undefined,taperedWood,sceneryStandard);
     for (let i=0;i<4;i++) {
       const w=(2.65-i*.54)*scale;
       tile(x,y+(1.18+i*.47)*scale,z,w,.66*scale,w,needles[i],true,undefined,tiers,i<2 ? sceneryFull : sceneryClose);
     }
     return;
   }
   if (winter) {
     bareTree(x,y,z,scale,style,palette);
     return;
   }
   const fall=layoutSeason==='fall';
   const shades=(fall ? fallLeaves : crownLeaves)[palette];
   tile(x,y+1.19*scale,z,.43*scale,2.4*scale,.43*scale,bark);
   tile(x,y+2.5*scale,z,2.8*scale,1.91*scale,2.65*scale,shades[1],true,undefined,taperedWood,sceneryOverview);
   tile(x,y+2.49*scale,z,2.12*scale,1.19*scale,1.96*scale,shades[1],true,undefined,box,sceneryClose);
   tile(x-.18*scale,y+3.1*scale,z+.14*scale,1.42*scale,.71*scale,1.35*scale,shades[2],true,undefined,box,sceneryClose);
   for (let i=0;i<3;i++) {
     const angle=(style+i/3)*Math.PI*2;
     const dx=Math.cos(angle)*scale, dz=Math.sin(angle)*scale;
     const base=y+(1.48+i*.22)*scale, rise=.76*scale;
     branch(x,base,z,dx,rise,dz,.23*scale,bark,box,sceneryFull);
     tile(x+.87*dx,base+rise,z+.87*dz,1.49*scale,1.04*scale,1.42*scale,shades[i],true,undefined,box,sceneryClose);
   }
   if (fall) scatterLeafLitter(x,z,scale);
 }
 // Beyond the fog only the trunk and canopy silhouette are resolved.
 function distantTree(x,z,scale,style) {
   const y=sceneryHeight(x,z), palette=Math.floor(style*9)%3;
   const winter=layoutSeason==='winter', pine=style<1/3 || !layoutSeason;
   tile(x,y+.9*scale,z,.45*scale,1.8*scale,.45*scale,'#715136');
   if (winter && !pine) {
     branch(x,y+1.6*scale,z,.85*scale,1.9*scale,.34*scale,.3*scale,winterBark[palette][0],taperedWood);
     branch(x,y+1.3*scale,z,-.75*scale,1.6*scale,-.3*scale,.28*scale,winterBark[palette][1],taperedWood);
     return;
   }
   const shades=pine ? (winter ? winterPineNeedles : pineNeedles)[palette]
     : (layoutSeason==='fall' ? fallLeaves : crownLeaves)[palette];
   const shape=pine ? taperedWood : box;
   tile(x,y+2.29*scale,z,2.55*scale,2.38*scale,2.4*scale,shades[1],true,undefined,taperedWood,sceneryOverview);
   tile(x,y+1.85*scale,z,2.55*scale,1.5*scale,2.4*scale,shades[0],true,undefined,shape,sceneryClose);
   tile(x,y+2.9*scale,z,1.7*scale,1.15*scale,1.6*scale,shades[2],true,undefined,shape,sceneryClose);
 }
 function bush(x,z,scale) {
   const y=sceneryHeight(x,z);
   const palettes=layoutVegetation.shrubs;
   const shades=palettes[Math.floor(rand()*palettes.length)];
   const heading=rand()*Math.PI*2;
   tile(x,y+.57*scale,z,2.52*scale,1.14*scale,2.34*scale,shades[1],true,undefined,taperedWood,sceneryOverview);
   tile(x,y+.34*scale,z,1.85*scale,.68*scale,1.6*scale,shades[0],true,undefined,box,sceneryClose);
   for (let i=0;i<3;i++) {
     const angle=heading+i*Math.PI*2/3, distance=scale*(.44+rand()*.32);
     const cx=x+Math.cos(angle)*distance, cz=z+Math.sin(angle)*distance;
     const height=(.62+rand()*.34)*scale, width=(.85+rand()*.36)*scale;
     tile(cx,y+height*.48,cz,width,height,width,shades[1],true,undefined,box,sceneryClose);
     tile(cx,y+height,cz,width*.67,height*.27,width*.73,shades[2],true,undefined,box,sceneryFull);
   }
 }
 const meadowBatches=[];
 function addMeadowPlants(name,geometry,material,plants,colorAt,bloomHeight=0) {
   const mesh=new T.InstancedMesh(geometry.clone(),material,plants.length);
   const opacity=new T.InstancedBufferAttribute(new Float32Array(plants.length),1).setUsage(T.DynamicDrawUsage);
   mesh.geometry.setAttribute('meadowOpacity',opacity);
   mesh.name=name;
   mesh.receiveShadow=true;
   mesh.frustumCulled=false;
   mesh.count=0;
   mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
   mesh.instanceColor=new T.InstancedBufferAttribute(new Float32Array(3*plants.length),3).setUsage(T.DynamicDrawUsage);
   // Give every plant a stable rank without changing the map's scatter sequence.
   // Each view change reads every plant, so pack their values into flat arrays:
   // x, y, z, heading, scale, rank and the yaw terms of the instance matrix.
   const fields=new Float64Array(8*plants.length), tints=new Float32Array(3*plants.length);
   let rankSeed=0, field=0;
   for (const plant of plants) {
     rankSeed=(Math.imul(rankSeed,1664525)+1013904223)>>>0;
     const {x,z,heading,scale}=plant;
     // Use the same half-angle arithmetic as Object3D to keep the matrices unchanged.
     const halfSine=Math.sin(heading/2), doubleSine=halfSine+halfSine;
     fields[field]=x;
     fields[field+1]=sceneryHeight(x,z)+.025;
     fields[field+2]=z;
     fields[field+3]=heading;
     fields[field+4]=scale;
     fields[field+5]=rankSeed/4294967296;
     fields[field+6]=1-halfSine*doubleSine;
     fields[field+7]=Math.cos(heading/2)*doubleSine;
     colorAt(plant).toArray(tints,3*field/8);
     field+=8;
   }
   meadowBatches.push({mesh,fields,tints,opacity,bloomHeight});
   mesh.matrixAutoUpdate=false;
   scenery.add(mesh);
 }
 function landscapeVegetation(s,halfWidth,halfDepth) {
   const map=s.map, angle=map?.angle??0, cellSize=4;
   const noiseSeed=(map?.seed??367)^0x7d42ee6b;
   const castles=layoutVillage ? [] : [0,1].map(team=>({
     x:0,z:castleZ(s,team),radius:5.4*castleScale(map)
   }));
   const footprints=castles.concat(s.towers.map(tower=>({
     x:towerBuildingX(map,tower.x),z:tower.z,radius:1.55*towerScale(map)
   })));
   const clearings=castles.map(castle=>({...castle,radius:castle.radius+8}))
     .concat(s.towers.map(tower=>({...tower,radius:tower.spawnRadius+4})));
   const occupied=new Map();
   function occupiedNear(x,z,radius) {
     const column=Math.floor(x/cellSize), row=Math.floor(z/cellSize);
     const radiusSq=radius*radius;
     for (let j=row-1;j<=row+1;j++) {
       const columns=occupied.get(j);
       if (!columns) continue;
       for (let i=column-1;i<=column+1;i++) {
         const plants=columns.get(i);
         if (!plants) continue;
         for (const plant of plants) {
           const dx=x-plant.x, dz=z-plant.z;
           if (dx*dx+dz*dz<radiusSq) return true;
         }
       }
     }
     return false;
   }
   function markPlant(x,z) {
     const column=Math.floor(x/cellSize), row=Math.floor(z/cellSize);
     if (!occupied.has(row)) occupied.set(row,new Map());
     const columns=occupied.get(row);
     if (!columns.has(column)) columns.set(column,[]);
     columns.get(column).push({x,z});
   }
   const cover=(x,z)=>vegetationCover(map,x,z);
   // Anchor cells to the world origin. Extend the same noise patches across the
   // outline, gradually spacing small details farther apart in distant scenery.
   function cells(spacing,extent,maxSpacing,limit) {
     const centers=[];
     for (let edge=0;edge<limit;) {
       const beyondField=Math.max(0,edge-extent);
       // Keep the dense forest fringe and spread out the distant forest that
       // fills the backdrop when the camera pans or rotates away from the field.
       const spacingLimit=maxSpacing+Math.max(0,beyondField-105)/8;
       const width=Math.min(spacingLimit,spacing*(1+beyondField/48));
       centers.push({center:edge+width/2,width});
       edge+=width;
     }
     return centers;
   }
   function scatter(spacing,salt,place,maxSpacing=Infinity,xLimit=backdropRadius,zLimit=backdropRadius) {
     const xs=cells(spacing,halfWidth,maxSpacing,xLimit), zs=cells(spacing,halfDepth,maxSpacing,zLimit);
     for (let row=-zs.length;row<zs.length;row++) for (let col=-xs.length;col<xs.length;col++) {
       const cx=xs[col<0 ? ~col : col], cz=zs[row<0 ? ~row : row];
       seed=(noiseSeed^salt^Math.imul(col,0x1b873593)^Math.imul(row,0xcc9e2d51))>>>0;
       seed=Math.imul(seed^(seed>>>16),0x85ebca6b)>>>0;
       const x=(col<0 ? -cx.center : cx.center)+(rand()-.5)*cx.width*.87;
       const z=(row<0 ? -cz.center : cz.center)+(rand()-.5)*cz.width*.87;
       if (Math.max(Math.abs(x),Math.abs(z))<=backdropRadius) place(x,z);
     }
   }
   function outsideHome(site,padding) {
     return outsideVillage(s.layout,site.x/layoutScale,(map.castleDepth-site.z)/layoutScale,padding/layoutScale);
   }
   function clearOf(x,z,areas,padding) {
     const site=rotateBattlefieldPoint(x,z,-angle);
     return (!layoutVillage || outsideHome(site,padding))
       && !areas.some(area=>(site.x-area.x)**2+(site.z-area.z)**2<area.radius**2)
       && elevationPace(map,site,site,padding)>0;
   }
   // Trees come from the shared forest layout, which the rules also use for concealment.
   for (const {x,z,size,style,distant} of forestTrees(map,backdropRadius,{village:layoutVillage})) {
     if (layoutVillage && !outsideHome(rotateBattlefieldPoint(x,z,-angle),2*size)) continue;
     markPlant(x,z);
     if (distant) distantTree(x,z,size,style);
     else tree(x,z,size,style);
   }
   scatter(2.4,3,(x,z)=>{
     const {woodland,scrub}=cover(x,z);
     const canopy=T.MathUtils.smoothstep(woodland,.128,.274);
     const brush=T.MathUtils.smoothstep(scrub,.15,.28);
     const forest=forestFringe(borderDistanceAt(x,z),woodland,scrub);
     const amount=brush**2*(1-.5*canopy)+.24*forest*(1-forest);
     if (rand()>=amount || occupiedNear(x,z,1.65) || !clearOf(x,z,clearings,1) || sceneryRiverbed(x,z,1)) return;
     markPlant(x,z);
     bush(x,z,.73+rand()*.64);
   });
   scatter(6,23,(x,z)=>{
     if (rand()<.055 && !occupiedNear(x,z,1.2) && clearOf(x,z,footprints,.5) && !sceneryRiverbed(x,z,.6)) {
       groundDetail(x,z);
       markPlant(x,z);
     }
   });
   const tufts=[];
   const meadowFringe=36, outline=battlefieldOutline(map,movementMargin(map));
   // Allow one distance-field texel for the sampled fog boundary.
   const meadowWidth=Math.max(...outline.map(({x})=>Math.abs(x)))+meadowFringe+3;
   const meadowDepth=Math.max(...outline.map(({z})=>Math.abs(z)))+meadowFringe+3;
   const meadowX=Math.min(backdropRadius,meadowWidth), meadowZ=Math.min(backdropRadius,meadowDepth);
   if (surface?.river) riversideDetails(tufts,{angle,scatter,occupiedNear,markPlant,footprints,outsideHome,noiseSeed,meadowFringe,meadowX,meadowZ});
   scatter(.83,-12,(x,z)=>{
     // Grass and flowers disappear into the perimeter mist. Skip the noise
     // and placement work for meadow cells deep in the forest backdrop.
     const fringe=1-T.MathUtils.smoothstep(borderDistanceAt(x,z),8,meadowFringe);
     if (fringe===0) return;
     const {woodland,scrub}=cover(x,z);
     const canopy=T.MathUtils.smoothstep(woodland,.085,.32);
     const brush=T.MathUtils.smoothstep(scrub,.09,.31);
     const meadow=T.MathUtils.smoothstep(perlin(noiseSeed^0xb2ba67e1,x,z,22),-.12,.27);
     const patch=meadowPatch(noiseSeed,x,z);
     const amount=fringe*(.17+.16*meadow+.17*canopy+.07*brush+.72*patch);
     if (rand()>=amount || occupiedNear(x,z,.8) || !clearOf(x,z,footprints,.3) || sceneryRiverbed(x,z)) return;
     tufts.push({x,z,patch,flowerRoll:seed,scale:.77+.43*rand()+.39*patch,heading:rand()*Math.PI*2});
   },Infinity,meadowX,meadowZ);
   if (!tufts.length) return;
   const {grassBlades,grassTint:[dry,lush]}=layoutVegetation;
   const {bankGrass}=layoutVegetation;
   // Grass by the water stays greener than the surrounding meadow.
   addMeadowPlants('Grass tufts',grassBlades,meadowMaterial(snowCover,windTime,true),tufts,
     ({patch,riverside=0})=>dry.clone().lerp(lush,patch).lerp(bankGrass,.75*riverside));
   scatterWildflowers(map,tufts,noiseSeed);
 }
 function riversideDetails(tufts,{angle,scatter,occupiedNear,markPlant,footprints,outsideHome,noiseSeed,meadowFringe,meadowX,meadowZ}) {
   const {level,paths}=surface.river;
   const {smoothstep}=T.MathUtils;
   const awayFromBuildings=(x,z)=>{
     const site=rotateBattlefieldPoint(x,z,-angle);
     if (layoutVillage) return outsideHome(site,.4);
     return !footprints.some(area=>(site.x-area.x)**2+(site.z-area.z)**2<(area.radius+.4)**2);
   };
   const fringeAt=(x,z)=>1-smoothstep(borderDistanceAt(x,z),8,meadowFringe);
   // A branch starts inside the main channel. The split shows where the two
   // channels part: anchor it at the tip of the land between them.
   const [main,...branches]=paths;
   const forks=branches.map(branch=>{
     const nearest=point=>main.reduce((best,other)=>{
       const distance=Math.hypot(point.x-other.x,point.z-other.z)-other.halfWidth;
       return distance<best.distance ? {other,distance} : best;
     },{distance:Infinity}).other;
     const index=branch.findIndex(point=>Math.hypot(point.x-nearest(point).x,point.z-nearest(point).z)
       >=point.halfWidth+nearest(point).halfWidth);
     const point=branch[Math.max(0,index)], other=nearest(point);
     return {x:(point.x+other.x)/2,z:(point.z+other.z)/2,halfWidth:Math.min(point.halfWidth,other.halfWidth)};
   });
   // A split gathers more of everything: a rocky point at the junction and
   // wide stands of grass and flowers on the land between the channels.
   function splitAt(x,z) {
     let near=0, junction=0;
     for (const fork of forks) {
       const distance=Math.hypot(x-fork.x,z-fork.z);
       near=Math.max(near,1-smoothstep(distance,fork.halfWidth+5,fork.halfWidth+30));
       junction=Math.max(junction,1-smoothstep(distance,fork.halfWidth+2,fork.halfWidth+11));
     }
     return {near,junction};
   }
   // Patches alternate along the banks: rocky stretches, tall grass and flower beds.
   function patchesAt(x,z,bank) {
     const {near,junction}=splitAt(x,z);
     const reach=1-smoothstep(bank,3.5+6*near,7+12*near);
     const lower=.13*near;
     const rocky=Math.max(junction*(1-smoothstep(bank,4,9)),
       smoothstep(perlin(noiseSeed^0x5bd1e995,x,z,17),.16-lower,.3-lower)*reach);
     const tall=smoothstep(perlin(noiseSeed^0x7feb352d,x,z,12),.1-lower,.24-lower)*reach*(1-rocky);
     const bed=smoothstep(perlin(noiseSeed^0x846ca68b,x,z,10),.1-lower,.24-lower)*reach*(1-rocky)*(1-.7*tall);
     return {rocky,tall,bed,near};
   }
   const farthestBank=forks.length ? 19 : 7;
   const dryStone=['#9a968a','#8b887d','#a8a293','#807d72'], wetStone=['#6d6d64','#61645b','#76766b'];
   const pebbleStone=['#b4ac99','#c3baa5','#a19a89','#8f8b80'];
   const moss=layoutSeason==='winter' ? '#77775f' : layoutSeason==='fall' ? '#8a8450' : '#71834c';
   const pick=options=>options[Math.floor(rand()*options.length)];
   function stone(x,z,size,levels) {
     const bank=sceneryBank(x,z), ground=sceneryHeight(x,z);
     const w=size*(1+.45*rand()), d=size*(.7+.4*rand()), h=size*(.42+.3*rand());
     // Stones in the shallows break the surface instead of sinking out of sight.
     const y=bank<.9 ? Math.max(ground+.3*h,level-.12*h) : ground+.3*h;
     tile(x,y,z,w,h,d,pick(bank<1.15 ? wetStone : dryStone),true,rand()*Math.PI*2,riverStone,levels);
     return {y,w,h,d,bank};
   }
   // A few stones line the whole waterline. Rocky patches pile up boulders and
   // scree that reach well back from the water.
   scatter(1.2,0x51,(x,z)=>{
     const bank=sceneryBank(x,z);
     if (bank<.25 || bank>farthestBank) return;
     const fringe=fringeAt(x,z);
     if (fringe===0) return;
     const {rocky}=patchesAt(x,z,bank);
     const chance=fringe*(.14*Math.exp(-(((bank-1)/1.1)**2))+.8*rocky);
     if (rand()>=chance || occupiedNear(x,z,.85) || !awayFromBuildings(x,z)) return;
     const boulder=rand()<.08+.32*rocky, count=1+Math.floor(rand()*(2.4+3.5*rocky));
     const main=stone(x,z,boulder ? 1.1+rand()*(.6+.6*rocky) : .5+rand()*.45,allSceneryLevels);
     if (boulder && main.bank>1.1 && rand()<.65) {
       tile(x,main.y+.42*main.h,z,main.w*.62,main.h*.2,main.d*.58,moss,true,rand()*Math.PI*2,riverStone,sceneryClose);
     }
     for (let i=1;i<count;i++) {
       const turn=rand()*Math.PI*2, reach=(.42+.55*rand())*(boulder ? 1.5 : 1);
       stone(x+Math.cos(turn)*reach,z+Math.sin(turn)*reach,.22+.36*rand(),sceneryClose);
     }
     markPlant(x,z);
   },Infinity,meadowX,meadowZ);
   const reeds=[], tallGrass=[];
   scatter(.62,0x53,(x,z)=>{
     const bank=sceneryBank(x,z);
     if (bank<.4 || bank>farthestBank) return;
     const fringe=fringeAt(x,z);
     if (fringe===0 || occupiedNear(x,z,.55) || !awayFromBuildings(x,z)) return;
     const roll=rand(), heading=rand()*Math.PI*2, size=rand(), extra=rand();
     const {rocky,tall,bed,near}=patchesAt(x,z,bank);
     // Reed beds grow in the shallows and on the wet lip of the bank.
     const marsh=smoothstep(perlin(noiseSeed^0x1b56c4e9,x,z,13),-.3,.2)*(1-rocky);
     if (bank<2 && roll<fringe*marsh*.8*(1-smoothstep(bank,1.2,2))) {
       reeds.push({x,z,heading,scale:.9+.6*size,shade:extra});
       markPlant(x,z);
       return;
     }
     // Pale gravel collects where the current slows and among the rocks.
     const gravel=Math.max(smoothstep(perlin(noiseSeed^0x2f8a91c3,x,z,7),.05,.35)*(1-smoothstep(bank,1,1.6)),.8*rocky);
     if (roll<.55*gravel) {
       const ground=sceneryHeight(x,z), pebble=.12+.14*size;
       tile(x,Math.max(ground,level-.03)+.03,z,pebble*1.4,pebble*.45,pebble,pick(pebbleStone),true,heading,riverStone,sceneryFull);
       return;
     }
     if (bank<.75) return;
     if (roll<fringe*.92*tall) {
       tallGrass.push({x,z,heading,scale:(.85+.45*size)*(.8+.35*tall),shade:extra});
       markPlant(x,z);
       return;
     }
     const lush=1-smoothstep(bank,1.3,4.8+6*near);
     const grass=Math.max(.28+.62*lush,.95*bed)*(1-.75*rocky);
     if (roll<fringe*grass) {
       tufts.push({x,z,patch:.6+.4*Math.max(lush,bed),flowerRoll:seed,riverside:lush,bed,
         bedKind:smoothstep(perlin(noiseSeed^0x6a09e667,x,z,9),-.3,.3),
         scale:(.85+.5*size)*(1+.3*lush),heading});
     }
   },Infinity,meadowX,meadowZ);
   const pale=new T.Color('#ffffff'), dusk=new T.Color('#d6dcc0');
   if (reeds.length) {
     addMeadowPlants('Riverside reeds',layoutVegetation.reeds,meadowMaterial(snowCover,windTime,true),reeds,
       ({shade})=>pale.clone().lerp(dusk,shade));
   }
   if (tallGrass.length) {
     addMeadowPlants('Tall grass',layoutVegetation.tallGrass,meadowMaterial(snowCover,windTime,true),tallGrass,
       ({shade})=>pale.clone().lerp(dusk,.7*shade));
   }
 }
 function scatterWildflowers(map,tufts,noiseSeed) {
   const varieties=wildflowerMix(map?.seed,layoutSeason??'spring').map(({kind,colors})=>({
     kind, colors:colors.map(color=>new T.Color(color)), plants:[]
   }));
   const waterside=riversideFlowers(layoutSeason??'spring').map(({kind,colors})=>({
     kind, colors:colors.map(color=>new T.Color(color)), plants:[]
   }));
   if (!varieties.length && !waterside.length) return;
   const flowerSeed=noiseSeed^0xe975a4c5;
   const spring=layoutSeason==='spring';
   let bloomCount=0;
   const pick=(options,roll)=>options[T.MathUtils.clamp(Math.floor(roll*options.length),0,options.length-1)];
   for (const {x,z,patch,flowerRoll,riverside=0,bed=0,bedKind=0} of tufts) {
     seed=(flowerRoll^flowerSeed)>>>0;
     // Moist banks lift the bloom noise, so flowers crowd the water's edge in drifts.
     const bloom=.79*perlin(flowerSeed,x,z,48)+.21*perlin(flowerSeed^0x821f789b,x,z,15)+.3*riverside+.9*bed;
     const density=T.MathUtils.smoothstep(bloom,spring ? -.18 : .085,spring ? .16 : .27);
     const chance=rand(), heading=rand()*Math.PI*2, scale=.82+.4*rand();
     const kindRoll=rand(), colorRoll=rand();
     if (riverside>.5 && waterside.length) {
       const stand=T.MathUtils.smoothstep(perlin(flowerSeed^0x3c6ef372,x,z,10),-.05,.3);
       if (chance<.3*stand*riverside) {
         const {colors,plants}=pick(waterside,kindRoll);
         plants.push({x,z,heading,scale:scale*1.05,color:pick(colors,colorRoll)});
         bloomCount++;
         continue;
       }
     }
     if (!varieties.length || chance>=density**1.5*(.66+.34*patch)) continue;
     const neighborhood=perlin(flowerSeed^0x4511287d,x,z,24);
     const warmth=perlin(flowerSeed^0x692df118,x,z,59);
     // A flower bed is mostly one kind, with a few strays from the meadow.
     const {colors,plants}=pick(varieties,bed>.3 && kindRoll<.82 ? bedKind : kindRoll+.8*neighborhood);
     plants.push({x,z,heading,scale,color:pick(colors,colorRoll+.25*warmth)});
     bloomCount++;
   }
   if (!bloomCount) return;
   const {geometry:pixels}=effects.flowerPixels;
   pixels.setAttribute('position',new T.BufferAttribute(new Float32Array(3*bloomCount),3).setUsage(T.DynamicDrawUsage));
   pixels.setAttribute('color',new T.BufferAttribute(new Float32Array(4*bloomCount),4).setUsage(T.DynamicDrawUsage));
   pixels.setAttribute('bloomSize',new T.BufferAttribute(new Float32Array(2*bloomCount),2).setUsage(T.DynamicDrawUsage));
   for (const {kind,plants} of varieties.concat(waterside)) {
     if (!plants.length) continue;
     const {geometry,height}=wildflowerShapes.get(kind);
     addMeadowPlants(`Wildflower ${kind}`,geometry,meadowMaterial(snowCover,windTime),plants,({color})=>color,height);
   }
 }
 function groundDetail(x,z) {
   const size=.45+rand()*.95, detail=rand();
   const height=sceneryHeight(x,z);
   const {borderShrubs,borderGrass}=layoutVegetation;
   if (detail<.34) {
     tile(x,height+.16*size,z,size,.32*size,.73*size,'#8a907a');
     tile(x+.48*size,height+.08*size,z-.24*size,.51*size,.16*size,.52*size,'#a4a68c',false,undefined,box,sceneryClose);
     tile(x-.32*size,height+.06*size,z+.41*size,.33*size,.12*size,.38*size,'#7c8566',false,undefined,box,sceneryFull);
   } else if (detail<.72) {
     tile(x,height+.28*size,z,1.08*size,.56*size,.88*size,borderShrubs[0]);
     tile(x-.18*size,height+.55*size,z+.09*size,.73*size,.42*size,.6*size,borderShrubs[1],false,undefined,box,sceneryClose);
   } else {
     tile(x,height+.12*size,z,.19*size,.24*size,.2*size,borderGrass[0],false,undefined,box,sceneryFull);
     tile(x+.18*size,height+.17*size,z-.24*size,.16*size,.34*size,.14*size,borderGrass[1],false,undefined,box,sceneryFull);
     tile(x-.22*size,height+.09*size,z+.18*size,.24*size,.18*size,.21*size,borderGrass[2],false,undefined,box,sceneryFull);
   }
 }
 function fortifiedCity(team,z,scale) {
   const front=team ? 1 : -1;
   const base=groundY(0,z), banner=colors[team];
   const stone='#a49d88', trim='#cec3a7', shadow='#655f53';
   const center=-.29, radius=3.46;
   const faces=12, faceAngle=2*Math.PI/faces;
   const faceInset=Math.cos(faceAngle/2);
   const wallDistance=radius*faceInset;
   const gateDepth=center+wallDistance;
   function block(x,y,depth,width,height,length,color,snowy=true,angle) {
     tile(x*scale,base+y*scale,z+depth*front*scale,width*scale,height*scale,length*scale,color,snowy,
       angle===undefined ? undefined : angle*front);
   }
   function pavedCourt(r,y,height,color) {
     const bands=24, edge=r*faceInset, length=2*edge/bands;
     for (let band=0;band<bands;band++) {
       const offset=(band+.5)*length-edge;
       let halfWidth=r;
       // Clip each paving band to the same straight faces as the wall.
       for (let face=1;face<faces/2;face++) {
         const angle=face*faceAngle;
         halfWidth=Math.min(halfWidth,(edge-offset*Math.cos(angle))/Math.sin(angle));
       }
       block(0,y,center+offset,2*halfWidth,height,length,color);
     }
   }
   function curtain() {
     const span=2*(wallDistance+.26)*Math.tan(faceAngle/2)+.01;
     const merlons=4;
     // The gatehouse occupies the face toward the battlefield.
     for (let face=1;face<faces;face++) {
       const angle=face*faceAngle, sin=Math.sin(angle), cos=Math.cos(angle);
       const x=wallDistance*sin, depth=center+wallDistance*cos;
       block(x,.70,depth,span,1.25,.4,stone,true,angle);
       block(x,1.32,depth,span,.18,.52,trim,true,angle);
       for (let i=0;i<merlons;i++) {
         const offset=span*((i+.5)/merlons-.5);
         block(x+offset*cos,1.52,depth-offset*sin,.26,.24,.26,trim,true,angle);
       }
     }
   }
   function turret(x,depth,width,height) {
     block(x,(height+.14)/2,depth,width,height-.14,width,stone);
     block(x,height-.13,depth,width+.18,.18,width+.18,shadow);
     block(x,height,depth,width+.22,.18,width+.22,trim);
     const edge=width*.4;
     for (const dx of [-edge,edge]) for (const dz of [-edge,edge]) {
       block(x+dx,height+.2,depth+dz,.26,.26,.26,trim);
     }
     block(x,height-.53,depth+width/2,.13,.29,.045,shadow,false);
   }
   function house(x,depth,width,height,roof,ridge) {
     block(x,.17+height/2,depth,width,height,.75,'#c4ae88');
     block(x,.2+height,depth,width+.12,.14,.88,roof);
     block(x,.32+height,depth,width+.06,.13,.6,roof);
     block(x,.43+height,depth,width,.12,.32,ridge);
     block(x,.48,depth+.38,.16,.28,.045,shadow,false);
   }

   pavedCourt(3.69,-.08,.48,'#8e8976');
   pavedCourt(3.34,.17,.04,'#aaa086');
   block(0,.20,1.38,1.24,.04,3.54,'#c4b998');
   block(0,.20,.18,4.83,.04,.48,'#bcb190');
   curtain();

   for (const side of [-1,1]) {
     for (const angle of [2.5*faceAngle,4.5*faceAngle]) {
       turret(side*3.30*Math.sin(angle),center+3.30*Math.cos(angle),.83,1.92);
     }
     turret(side*1.9,1.06,1.01,3.10);
     house(side*2.42,1.17,.78,.69,'#884f3e','#a76549');
     house(side*2.52,-.30,.88,.86,'#675e55','#857365');
     house(side*2.19,-1.29,.84,.68,'#965841','#b07552');
     house(side*1.23,1.98,.70,.60,'#836853','#a08160');
     block(side*.82,1.04,gateDepth,.52,1.8,.73,stone);
     block(side*.82,1.52,gateDepth+.38,.34,.62,.06,banner,false);
   }
   block(0,1.52,gateDepth,2.16,.85,.73,stone);
   block(0,1.98,gateDepth,2.24,.19,.83,trim);
   for (const x of [-.86,-.42,0,.42,.86]) block(x,2.16,gateDepth,.24,.23,.27,trim);
   block(0,.65,gateDepth+.21,1.13,.97,.29,'#3e3730',false);
   block(0,.63,gateDepth+.37,.91,.92,.07,'#654a37',false);
   for (const x of [-.28,0,.28]) block(x,.63,gateDepth+.42,.045,.92,.04,'#372e27',false);
   for (const y of [.39,.82]) block(0,y,gateDepth+.45,.96,.07,.04,'#51483d',false);

   const keepDepth=-CITY_KEEP_SETBACK;
   block(0,.33,keepDepth,3.45,.34,2.59,shadow);
   block(0,1.54,keepDepth,2.91,2.44,1.96,'#baae93');
   block(0,2.80,keepDepth,3.03,.22,2.09,trim);
   for (const x of [-1.23,1.23]) {
     turret(x,-2.24,.92,3.82);
     turret(x,-.80,.92,3.31);
   }
   for (const x of [-.66,0,.66]) block(x,3.01,-.62,.32,.30,.29,trim);
   block(0,.82,-.51,.59,.94,.06,shadow,false);
   block(0,2.06,-.51,.55,.89,.06,banner,false);
   block(0,3.67,keepDepth,.10,1.62,.10,'#665942',false);
   const flag=castleFlags[team];
   flag.position.set(0,base+4.44*scale,z+keepDepth*front*scale);
   flag.scale.set(1.08*scale,.65*scale,1.08*scale);
 }
 let cityFloor, villageLights, cityLayout;
 function expandedVillage(map,scale,layout) {
   const home=map.castleDepth;
   const ground=(x,depth)=>groundY(x*scale,home-depth*scale)/scale;
   const place=(x,y,depth,width,height,length,color,snowy=true,orientation,shape,house)=>{
     tile(x*scale,y*scale,home-depth*scale,width*scale,height*scale,length*scale,color,snowy,orientation,
       villageShapes[shape]??box,allSceneryLevels,shape==='pane' ? panePaint : undefined,house);
   };
   const plan=buildVillageArchitecture(place,ground,colors[0],layout);
   if (!cityFloor) {
     cityFloor=cityPavement(plan,snowCover);
     arena.add(cityFloor);
   } else if (cityLayout!==layout) {
     cityFloor.geometry.dispose();
     cityFloor.geometry=pavementGeometry(plan);
   }
   if (cityLayout!==layout) {
     villageLights?.dispose();
     villageLights=createVillageLights(plan.torches);
     cityFloor.add(villageLights.group);
   } else villageLights.relocate(plan.torches);
   while (villageChimneys.length<layout.chimneys.length) addVillageChimney(villageChimneys.length);
   cityLayout=layout;
   cityFloor.visible=true;
   cityFloor.scale.setScalar(scale);
   cityFloor.position.set(0,(ground(0,0)+.018)*scale,home);
   if (!layout.locations.castle) return;
   const {x,depth}=layout.locations.castle;
   const flag=castleFlags[0];
   flag.position.set(x*scale,(ground(x,depth)+KEEP_FLAG_HEIGHT)*scale,home-depth*scale);
   flag.scale.set(1.49*scale,.85*scale,1.49*scale);
 }

 // Batch one local copy of the actual building. Hovering only moves this
 // group and never regenerates the village, shadow casters or weather.
 const ghost=new T.Group();
 const ghostPaint=new T.MeshLambertMaterial({transparent:true,opacity:.54,depthWrite:false});
 const edgePaint=new T.MeshBasicMaterial({transparent:true,opacity:.94,depthWrite:false});
 ghost.visible=false;
 arena.add(ghost);
 let ghostModel;
 const houseParts=new Map();
 let hiddenHomes=[];
 function showHouse(home,show) {
   for (const {mesh,index,y} of houseParts.get(home)??[]) {
     // Only change the vertical translation of this house's instances.
     mesh.instanceMatrix.array[index*16+13]=show ? y : -1000;
     mesh.instanceMatrix.needsUpdate=true;
   }
 }
 function buildingPreview(s,preview) {
   const covered=preview?.replaced??[];
   for (const home of hiddenHomes) if (!covered.includes(home)) showHouse(home,true);
   for (const home of covered) if (!hiddenHomes.includes(home)) showHouse(home,false);
   hiddenHomes=covered;
   ghost.visible=!!preview;
   if (!preview) return;
   const {id,valid,pose}=preview;
   const key=s.layout.level+'-'+id;
   if (ghostModel!==key) {
     for (const mesh of ghost.children) mesh.dispose();
     ghost.clear();
     const part=(x,y,z,w,h,d,color,snow,angle,shape)=>{
       tile(x,y,-z,w,h,d,color,false,angle,villageShapes[shape]??box,allSceneryLevels,ghostPaint);
     };
     buildVillageArchitecture(part,()=>0,colors[0],s.layout,id);
     const {width:w,length:d}=buildingFootprint(id);
     const edge=(x,z,width,depth,angle=0)=>tile(x,.095,-z,width,.04,depth,'#ffffff',
       false,angle,box,allSceneryLevels,edgePaint);
     for (const sign of [-1,1]) {
       edge(0,sign*d/2,w,.05);
       edge(sign*w/2,0,.05,d);
       edge(sign*.17,d/2+.24,.48,.095,-sign*.68);
     }
     emitScenery(ghost,false);
     ghostModel=key;
   }
   edgePaint.color.set(valid ? '#a4ffbc' : '#ff674c');
   ghostPaint.emissive.set(valid ? '#579d88' : '#d43d30');
   const {x,z}=villagePosition(s.map,pose.x,pose.depth);
   ghost.position.set(x,groundY(x,z),z);
   ghost.rotation.y=pose.yaw;
   ghost.scale.setScalar(layoutScale);
 }
 const dummy=new T.Object3D();
 const ray=new T.Raycaster(),plane=new T.Plane(new T.Vector3(0,1,0),0);
 const troopShapes=new Map(), troopBatches=new Map(), troopPoses=new Map();
 let troopFrame=0;
 let troopTime, troopTimeAt, troopAnimationTime;
 let troopDetail='overview';
 const targetPaint=new T.MeshBasicMaterial({color:'#ff8055'});
 const maskPaint=new T.ShaderMaterial({
   vertexShader:`
     varying vec3 mark;
     void main() {
       mark=instanceColor;
       gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.0);
     }
   `,
   fragmentShader:`
     varying vec3 mark;
     void main() {
       gl_FragColor=vec4(mark,1.0);
     }
   `
 });
 const ringPaint=[...teamRingPaint,new T.MeshBasicMaterial({color:'#ffff00'})];
 const effects=battlefieldEffects(renderer,ringPaint.map(paint=>paint.color),targetPaint.color,lighting,snowCover,windTime,lightGraphics);
 const maskArena=new T.Group();
 effects.mask.add(maskArena);
 function troopPart(geometry,material) {
   const key=geometry.id+':'+material.id;
   if (!troopBatches.has(key)) troopBatches.set(key,{geometry,material,slots:[],count:0,firstChanged:Infinity,lastChanged:0});
   return troopBatches.get(key);
 }
 const teamRings=ringPaint.map(paint=>troopPart(teamRing,paint));
 const selectedRing=teamRings.length-1;
 const holdRings=troopPart(holdRing,arrowPaint);
 function troopShape(team,type,role,villager,cargo) {
   const siege=isSiege(type);
   const overview=troopDetail==='overview' && !siege;
   const key=[troopDetail,team,type,overview ? role==='militia' : role,villager,cargo].join('|');
   if (troopShapes.has(key)) return troopShapes.get(key);
   const parts=[], joints=[];
   let rig;
   if (overview) {
     const geometry=overviewTroopGeometry(team,type,role==='militia',villager,cargo);
     parts.push({batch:troopPart(geometry,overviewTroopPaint)});
   } else {
     const {figure,rig:fullRig}=troopModel(team,type,role,villager,cargo);
     rig=fullRig;
     const indices=new Map(), size=new T.Vector3();
     const legJoints=new Set(rig.feet??rig.legs?.flatMap(({hip,knee})=>[hip,knee]));
     figure.traverse(part=>{
       if (part===figure) return;
       const parent=indices.get(part.parent);
       if (!part.isMesh) {
         indices.set(part,joints.length);
         joints.push({part,parent});
         return;
       }
       let geometry=part.geometry;
       if (troopDetail==='standard' && !siege) {
         // Keep long, thin silhouettes such as pikes and bows, even when their
         // cross-section is below a pixel. Drop details small along every axis.
         if (!geometry.boundingBox) geometry.computeBoundingBox();
         geometry.boundingBox.getSize(size).multiply(part.scale);
         if (!villager && Math.max(size.x,size.y,size.z)<.34 && !legJoints.has(part.parent)) return;
         geometry=simplifiedTroopGeometry.get(geometry)??geometry;
       }
       part.updateMatrix();
       parts.push({matrix:part.matrix,batch:troopPart(geometry,part.material),joint:parent});
     });
   }
   const shape={parts,joints,rig};
   troopShapes.set(key,shape);
   return shape;
 }
 function addTroopPart(batch,transform,local,revision,ring=0,mark=0) {
   const index=batch.count++;
   const slot=batch.slots[index]??={matrix:new T.Matrix4()};
   const moved=slot.transform!==transform || slot.local!==local || slot.revision!==revision;
   if (!moved && slot.ring===ring && slot.mark===mark) return;
   slot.ring=ring;
   slot.mark=mark;
   if (moved) {
     slot.transform=transform;
     slot.local=local;
     slot.revision=revision;
     if (local) slot.matrix.multiplyMatrices(transform,local);
     else slot.matrix.copy(transform);
   }
   batch.firstChanged=Math.min(batch.firstChanged,index);
   batch.lastChanged=index+1;
 }
 const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)');
 function drawTroops(s,side,preview,selection,terrainChanged,now) {
   const selectedSquads=new Set(selection?.map(squad=>squad.id));
   const calmCircles=new Set((s.squads??[]).filter(squad=>squad.formation==='circle' && !squad.engaged).map(squad=>squad.id));
   troopFrame++;
   if (s.time<troopTime) {
     troopPoses.clear();
     troopAnimationTime=s.time;
   }
   if (s.time!==troopTime) {
     troopTime=s.time;
     troopTimeAt=now;
   }
   // Keep the gait smooth between host ticks and stop it when the match clock stops.
   troopAnimationTime=Math.max(troopAnimationTime??s.time,s.time+Math.min(now-troopTimeAt,.05));
   const reduce=reducedMotion.matches;
   for (const batch of troopBatches.values()) {
     batch.count=0;
     batch.firstChanged=Infinity;
     batch.lastChanged=0;
   }
   const focus=new Set();
   if (s.winner===null) for (const unit of s.units) {
     if (unit.team===side && unit.hp>0 && unit.order==='focus') focus.add(unit.destination);
   }
   let outlined=false;
   for (const unit of s.units) {
     const role=unit.militia ? 'militia' : unit.role;
     const mounted=isMounted(unit.type);
     const siege=isSiege(unit.type);
     let pose=troopPoses.get(unit.id);
     if (!pose) {
       pose={body:new T.Matrix4(),ring:new T.Matrix4(),teamRing:new T.Matrix4(),revision:0,positionRevision:0};
       troopPoses.set(unit.id,pose);
     }
     // A unit's look rarely changes, so reuse its shape without rebuilding the lookup key.
     let shape=pose.shape;
     if (!shape || pose.lookDetail!==troopDetail || pose.lookTeam!==unit.team || pose.lookType!==unit.type
       || pose.lookRole!==role || pose.lookVillager!==unit.villager || pose.lookCargo!==unit.cargo) {
       shape=troopShape(unit.team,unit.type,role,unit.villager,unit.cargo);
       pose.lookDetail=troopDetail;
       pose.lookTeam=unit.team;
       pose.lookType=unit.type;
       pose.lookRole=role;
       pose.lookVillager=unit.villager;
       pose.lookCargo=unit.cargo;
     }
     const {parts,joints,rig}=shape;
     pose.frame=troopFrame;
     const circle=calmCircles.has(unit.squad);
     const animated=(rig || circle) && advanceTroop(pose,unit,s.time,troopAnimationTime,reduce,mounted,circle);
     const heading=circle ? pose.visualHeading??unit.heading : unit.heading;
     if (siege) {
       const travel=unit.siegeAt===undefined && pose.x!==undefined ? Math.hypot(unit.x-pose.x,unit.z-pose.z) : 0;
       const wheelRadius=unit.type==='batteringRam' ? ramWheelRadius : .38;
       pose.roll=((pose.roll??0)+travel/wheelRadius)%(2*Math.PI);
     }
     const bob=rig && mounted ? pose.gait*(.08+.08*Math.cos(pose.phase))
       : !rig && !reduce && unit.activity?.moving ? .04*(1+Math.sin(s.time*15+unit.id)) : 0;
     const tilt=rig && mounted ? .10*pose.gait*Math.sin(pose.phase) : 0;
     const moved=terrainChanged || unit.x!==pose.x || unit.z!==pose.z || unit.type!==pose.type;
     if (moved) {
       const {x,z,type}=unit;
       pose.x=x;
       pose.z=z;
       pose.type=type;
       pose.height=groundY(x,z);
       pose.ring.makeTranslation(x,pose.height+.125,z);
       const radius=troops[type].radius+.4;
       // Follow the local slope while keeping the ring circular from above.
       const riseX=(groundY(x+radius,z)-groundY(x-radius,z))/2;
       const riseZ=(groundY(x,z+radius)-groundY(x,z-radius))/2;
       pose.teamRing.set(radius,0,0,x, riseX,1,riseZ,pose.height+.16, 0,0,radius,z, 0,0,0,1);
       pose.positionRevision++;
     }
     const bodyChanged=moved || heading!==pose.heading || tilt!==pose.tilt || bob!==pose.bob;
     if (unit.staged && (moved || heading!==pose.heading)) renderer.shadowMap.needsUpdate=true;
     if (bodyChanged) {
       pose.heading=heading;
       pose.tilt=tilt;
       pose.bob=bob;
       dummy.position.set(unit.x,pose.height+.12+bob,unit.z);
       dummy.rotation.set(tilt,heading,0,'YXZ');
       dummy.scale.setScalar(unit.villager ? (unit.activity.job==='Pupil' ? .84 : 1.12) : 1);
       dummy.updateMatrix();
       pose.body.copy(dummy.matrix);
     }
     if (rig && (animated || bodyChanged || pose.shape!==shape || siege)) {
       if (mounted) poseCavalry(rig,pose,unit,reduce);
       else if (unit.type==='catapult') poseCatapult(rig,pose,unit,troopAnimationTime,reduce);
       else if (unit.type==='batteringRam') poseBatteringRam(rig,pose,unit,troopAnimationTime,reduce);
       else poseFootTroop(rig,pose,role,unit);
       const matrices=pose.joints??=[];
       for (let index=0;index<joints.length;index++) {
         const {part,parent}=joints[index];
         part.updateMatrix();
         (matrices[index]??=new T.Matrix4()).multiplyMatrices(matrices[parent]??pose.body,part.matrix);
       }
     }
     if (animated || bodyChanged || pose.shape!==shape || siege) pose.revision++;
     pose.shape=shape;
     const enemy=unit.team!==side && (focus.has(rallySquadKey(unit)) || (preview.enemy && sameTroopGroup(unit,preview.enemy)));
     const hovered=preview.hoveredSquad && sameTroopGroup(unit,preview.hoveredSquad);
     const mark=enemy ? 2 : hovered ? 1 : 0;
     if (mark) outlined=true;
     const selected=selectedSquads.has(unit.squad)
       || (preview.troopGroup && sameTroopGroup(unit,preview.troopGroup))
       || preview.movementSquads?.has(unit.squad)
       || (preview.fieldSquad!=null && unit.squad===preview.fieldSquad);
     const ring=selected ? selectedRing : unit.team;
     const maskRing=!layoutVillage && unit.team===side ? ring+1 : 0;
     for (const {batch,matrix,joint} of parts) {
       const transform=joint===undefined ? pose.body : pose.joints[joint];
       addTroopPart(batch,transform,matrix,pose.revision,maskRing,mark);
     }
     if (!layoutVillage) {
       if (hasBow(unit.type) && unit.hold) addTroopPart(holdRings,pose.ring,undefined,pose.positionRevision);
       addTroopPart(teamRings[ring],pose.teamRing,undefined,pose.positionRevision);
     }
   }
   for (const [id,pose] of troopPoses) if (pose.frame!==troopFrame) troopPoses.delete(id);
   for (const batch of troopBatches.values()) {
     if (!batch.count) {
       if (batch.mesh) batch.mesh.visible=false;
       if (batch.mask) batch.mask.visible=false;
       continue;
     }
     if (!batch.mesh || batch.capacity<batch.count) {
       if (batch.mesh) {arena.remove(batch.mesh);batch.mesh.dispose();}
       if (batch.mask) {maskArena.remove(batch.mask);batch.mask.dispose();}
       batch.capacity=Math.max(32,2**Math.ceil(Math.log2(batch.count)));
       batch.mesh=new T.InstancedMesh(batch.geometry,batch.material,batch.capacity);
       batch.mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
       batch.mesh.frustumCulled=false;
       if (batch.geometry!==holdRing && batch.geometry!==teamRing) {
         batch.mesh.castShadow=batch.mesh.receiveShadow=true;
         batch.mask=new T.InstancedMesh(batch.geometry,maskPaint,batch.capacity);
         batch.mask.frustumCulled=false;
         // Share the posed instances so the mask matches the lit troop at every detail level.
         batch.mask.instanceMatrix=batch.mesh.instanceMatrix;
         batch.mask.instanceColor=new T.InstancedBufferAttribute(new Uint8Array(3*batch.capacity),3,true)
           .setUsage(T.DynamicDrawUsage);
         maskArena.add(batch.mask);
       }
       arena.add(batch.mesh);
       batch.firstChanged=0;
       batch.lastChanged=batch.count;
     }
     batch.mesh.visible=true;
     batch.mesh.count=batch.count;
     if (batch.mask) {
       batch.mask.visible=true;
       batch.mask.count=batch.count;
     }
     if (batch.firstChanged<batch.lastChanged) {
       const markColors=batch.mask?.instanceColor;
       for (let i=batch.firstChanged;i<batch.lastChanged;i++) {
         const slot=batch.slots[i];
         batch.mesh.setMatrixAt(i,slot.matrix);
         // Red encodes the ring palette index, green hover, and blue the enemy target.
         markColors?.setXYZ(i,slot.ring/4,Number(slot.mark===1),Number(slot.mark===2));
       }
       const changedCount=batch.lastChanged-batch.firstChanged;
       const matrix=batch.mesh.instanceMatrix;
       matrix.clearUpdateRanges();
       matrix.addUpdateRange(batch.firstChanged*matrix.itemSize,changedCount*matrix.itemSize);
       matrix.needsUpdate=true;
       if (markColors) {
         markColors.clearUpdateRanges();
         markColors.addUpdateRange(batch.firstChanged*3,changedCount*3);
         markColors.needsUpdate=true;
       }
     }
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
 const towerStone=snowyBoxMaterial(snowCover,{color:'#c6b898',flatShading:true});
 const flagPaint=[...colors,'#e4d7a4'].map(color=>
   windFlagMaterial(new T.MeshLambertMaterial({color,side:T.DoubleSide}),windTime));
 const flagDepth=windFlagMaterial(new T.MeshDepthMaterial({depthPacking:T.RGBADepthPacking,side:T.DoubleSide}),windTime);
 const castleFlags=colors.map((_,team)=>addWindFlag(arena,castleFlagShape,flagPaint[team]));
 function addWindFlag(parent,geometry,paint) {
   const mesh=new T.Mesh(geometry,paint);
   mesh.customDepthMaterial=flagDepth;
   mesh.castShadow=mesh.receiveShadow=true;
   mesh.frustumCulled=false;
   parent.add(mesh);
   return mesh;
 }
 const redFlag=soldierPaint[1], blueFlag=soldierPaint[0];
 const teamFlag=[blueFlag,redFlag];
 const rallyFlags=new Map(), rallyPaint=colors.map(fieldPaint);
 function drawRallies(s,side) {
   const active=new Set();
   let lastX, lastZ;
   for (const unit of s.units) {
     if (unit.team!==side || unit.rallyX===undefined) continue;
     // Squad members share a rally point. Skip the ones that repeat the flag just handled.
     if (unit.rallyX===lastX && unit.rallyZ===lastZ) continue;
     lastX=unit.rallyX;
     lastZ=unit.rallyZ;
     const point=`${unit.rallyX},${unit.rallyZ}`;
     if (active.has(point)) continue;
     active.add(point);
     let flag=rallyFlags.get(point);
     if (!flag) {
       flag=new T.Group();
       part(flag,box,timberPaint,0,1.1,0,.13,2.1,.13);
       part(flag,box,teamFlag[side],.58,1.82,0,1.16,.54,.11);
       part(flag,holdRing,rallyPaint[side],0,.13,0,2.4,1,2.4);
       arena.add(flag);
       rallyFlags.set(point,flag);
     }
     flag.position.set(unit.rallyX,groundY(unit.rallyX,unit.rallyZ),unit.rallyZ);
   }
   for (const [point,flag] of rallyFlags) {
     if (active.has(point)) continue;
     arena.remove(flag);
     rallyFlags.delete(point);
   }
 }
 // Rebuilding the scenery clears the rain surfaces, including the tower roofs.
 let towerRoofsCleared=false;
 function drawTowers(s,side,changed) {
   const roofs=changed || towerRoofsCleared;
   towerRoofsCleared=false;
   const unlocked=towersUnlocked(s), scale=towerScale(s.map);
   for (const tower of s.towers) {
     let model=towerModels.get(tower.id);
     if (!model) {
       const group=new T.Group();
       const building=new T.Group();
       group.add(building);
       const offset=Math.sign(tower.x)*2.8;
       part(building,box,towerStone,offset,1.1,0,1.6,2.2,1.6);
       part(building,box,towerStone,offset,2.3,0,2,.28,2);
       for (const x of [-.7,.7]) for (const z of [-.7,.7]) part(building,box,towerStone,offset+x,2.58,z,.42,.46,.42);
       part(building,box,timberPaint,offset,2.95,0,.1,1.7,.1);
       const flag=addWindFlag(building,towerFlagShape,flagPaint[2]);
       flag.position.set(offset,3.54,0);
       flag.scale.set(.94,.55,.94);
       castModelShadow(building);
       const capture=part(group,towerCaptureRing.clone(),fieldPaint('#eed79a'),0,.13,0,tower.radius,1,tower.radius);
       const progress=part(group,towerCaptureRing.clone(),fieldPaint('#eed79a'),0,.16,0,tower.radius,1,tower.radius);
       const spawn=part(group,spawnRing.clone(),fieldPaint('#e4ef90'),0,.13,0,tower.spawnRadius,1,tower.spawnRadius);
       const recharge=part(group,spawnRing.clone(),fieldPaint('#e4ef90'),0,.16,0,tower.spawnRadius,1,tower.spawnRadius);
       arena.add(group);
       model={group,building,flag,capture,progress,spawn,recharge};
       towerModels.set(tower.id,model);
     }
     if (changed) {
       model.group.position.set(tower.x,0,tower.z);
       model.building.position.y=groundY(towerBuildingX(s.map,tower.x),tower.z);
       model.building.scale.setScalar(scale);
     }
     if (roofs) for (const piece of model.building.children) {
       if (piece.material!==towerStone) continue;
       const {x,y,z}=piece.position;
       const top=model.building.position.y+(y+piece.scale.y/2)*scale;
       precipitation.surfaces.add(tower.x+x*scale,top,tower.z+z*scale,
         piece.scale.x*scale,piece.scale.z*scale,cosine,sine);
     }
     if (changed) {
       for (const ring of [model.capture,model.progress]) {
         ring.scale.set(tower.radius,1,tower.radius);
         drapeRing(ring,towerCaptureRing,tower.x,tower.z);
       }
       for (const ring of [model.spawn,model.recharge]) {
         ring.scale.set(tower.spawnRadius,1,tower.spawnRadius);
         drapeRing(ring,spawnRing,tower.x,tower.z);
       }
     }
     model.flag.material=flagPaint[tower.owner??2];
     model.capture.material.color.set(tower.contested ? '#ffd37f' : colors[tower.owner]??'#eed79a');
     model.flag.visible=unlocked;
     model.capture.visible=unlocked;
     model.capture.material.opacity=tower.capturing!==null ? .35 : .8;
     model.progress.visible=tower.capturing!==null;
     if (model.progress.visible) {
       model.progress.material.color.set(colors[tower.capturing]);
       model.progress.geometry.setDrawRange(0,6*Math.floor(towerRingSegments*tower.progress/TOWER_CAPTURE_TIME));
     }
     model.spawn.visible=tower.owner!==null;
     const cooldown=tower.readyAt-matchTime(s);
     const cooling=cooldown>1e-8;
     model.spawn.material.color.set(tower.owner===side && !tower.contested && !cooling ? '#ebf490' : '#383b29');
     model.recharge.visible=tower.owner===side && cooling;
     if (model.recharge.visible) {
       model.recharge.geometry.setDrawRange(0,6*Math.floor(towerRingSegments*(1-cooldown/TOWER_COOLDOWN)));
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
       castModelShadow(group);
       const health=part(group,box,teamFlag[b.team],0,1.88,0,length,.11,.13);
       arena.add(group);
       model={group,health,length};
       barricadeModels.set(b.id,model);
     }
     const dx=b.halfWidth>b.halfDepth ? b.halfWidth : 0;
     const dz=dx ? 0 : b.halfDepth;
     const start=groundY(b.x-dx,b.z+dz), end=groundY(b.x+dx,b.z-dz);
     model.group.position.set(b.x,(start+end)/2,b.z);
     model.group.rotation.z=Math.atan2(end-start,model.length);
     model.health.scale.x=model.length*(b.hp/b.maxHp);
   }
   for (const [id,model] of barricadeModels) if (!active.has(id)) {
     arena.remove(model.group);
     barricadeModels.delete(id);
   }
 }
 const branchUp=new T.Vector3(0,1,0), branchDirection=new T.Vector3();
 // Thousands of tiles share a few palette entries. Parse each color once.
 const sceneryTints=new Map();
 function applySceneryLevel() {
   for (const {mesh,counts} of sceneryBatches) {
     const count=counts[sceneryLevel]??0;
     mesh.visible=count>0;
     if (mesh.isInstancedMesh) mesh.count=count;
   }
 }
 function emitScenery(parent,castShadow=true) {
   const colliderCosine=parent===structures ? cosine : 1;
   const colliderSine=parent===structures ? sine : 0;
   for (const {material,geometry,tiers} of batches.values()) {
     // Broadest visibility masks go first, so each level draws a prefix of
     // the instance buffer. Replacement silhouettes each have a single tier.
     const groups=[...tiers].sort(([a],[b])=>b-a);
     const capacity=groups.reduce((total,[,tiles])=>total+tiles.length,0);
     const mesh=new T.InstancedMesh(geometry,material,capacity);
     mesh.castShadow=mesh.receiveShadow=castShadow;
     mesh.matrixAutoUpdate=parent!==scenery;
     const top=geometry===taperedWood ? taperedTop : 1;
     const counts={};
     let index=0;
     for (const [levels,tiles] of groups) {
       for (const level of sceneryLevels) if (levels&level) counts[level]=(counts[level]??0)+tiles.length;
       for (const [x,y,z,w,h,d,orientation,color,home] of tiles) {
         const yaw=typeof orientation==='number' ? orientation : 0;
         const tilt=typeof orientation==='number' ? undefined : orientation;
         if (yaw) dummy.quaternion.setFromAxisAngle(branchUp,yaw);
         else if (tilt) dummy.quaternion.setFromUnitVectors(branchUp,branchDirection.fromArray(tilt).normalize());
         else dummy.quaternion.identity();
         dummy.position.set(x,y,z);
         dummy.scale.set(w,h,d);
         dummy.updateMatrix();
         mesh.setMatrixAt(index,dummy.matrix);
         if (home) {
           if (!houseParts.has(home)) houseParts.set(home,[]);
           houseParts.get(home).push({mesh,index,y});
         }
         let tint=sceneryTints.get(color);
         if (!tint) sceneryTints.set(color,tint=new T.Color(color));
         mesh.setColorAt(index,tint);
         index++;
         // Weather uses the detailed canopy footprints at every zoom level.
         if (castShadow && !tilt && (levels&sceneryFull)) {
           if (yaw) {
             const c=Math.cos(yaw), s=Math.sin(yaw);
             // Express the center in the wall segment's axes before applying its full world rotation.
             precipitation.surfaces.add(x*c-z*s,y+h/2,z*c+x*s,w*top,d*top,
               colliderCosine*c-colliderSine*s,colliderSine*c+colliderCosine*s);
           } else {
             precipitation.surfaces.add(x,y+h/2,z,w*top,d*top,colliderCosine,colliderSine);
           }
         }
       }
     }
     if (parent===scenery && sceneryLevels.some(level=>counts[level]!==capacity)) {
       // Bound every instance before reducing count, so zoom can expose parts
       // at a cell edge without leaving them outside the cached bounds.
       if (groups.length>1) mesh.computeBoundingSphere();
       sceneryBatches.push({mesh,counts});
     }
     parent.add(mesh);
   }
   batches.clear();
 }
 function sliceOutline(outline,offset) {
   const edges=[];
   for (const [index,start] of outline.entries()) {
     const end=outline[(index+1)%outline.length];
     if ((start.z>offset)===(end.z>offset)) continue;
     const fraction=(offset-start.z)/(end.z-start.z);
     edges.push(start.x+fraction*(end.x-start.x));
   }
   edges.sort((a,b)=>a-b);
   const spans=[];
   for (let i=0;i+1<edges.length;i+=2) spans.push([edges[i],edges[i+1]]);
   return spans;
 }
 let layoutSeed=null, layoutRelief, layoutRiverbeds, layoutSeason, layoutVillage=false;
 let villageRadius, villageLevel;
 let layoutWidth=W, layoutDepth=H, layoutScale=1, layoutOutline;
 let layoutVegetation=defaultVegetation, borderDistanceAt;
 function drawLayout(s,village) {
   if (layoutSeed===s.map?.seed && layoutRelief===s.map?.relief && layoutRiverbeds===s.map?.riverbeds
     && layoutSeason===s.season && layoutVillage===village && (!village || cityLayout===s.layout)) return false;
   layoutSeed=s.map?.seed;
   layoutRelief=s.map?.relief;
   layoutRiverbeds=s.map?.riverbeds;
   layoutSeason=s.season;
   layoutVillage=village;
   villageLevel=village ? s.layout.level : 0;
   villageRadius=villageLevel<5 ? 9.5 : CITY_RADIUS;
   layoutVegetation=vegetationPalettes.get(layoutSeason)??defaultVegetation;
   arena.rotation.y=maskArena.rotation.y=s.map?.angle??0;
   cosine=Math.cos(arena.rotation.y);
   sine=Math.sin(arena.rotation.y);
   surface=battlefieldElevation(s.map);
   const {halfWidth,halfDepth}=battlefieldSize(s.map);
   layoutWidth=2*halfWidth;
   layoutDepth=2*halfDepth;
   layoutScale=castleScale(s.map);
   const outline=battlefieldOutline(s.map);
   borderDistanceAt=effects.setPerimeter(s.map);
   const localOutline=outline.map(({x,z})=>rotateBattlefieldPoint(x,z,-arena.rotation.y));
   layoutOutline=localOutline;
   clearing.visible=!s.map?.relief;
   const {ground:groundMap,outside:outsideMap,forest:forestMap}=landscapeTextures.get(layoutVegetation);
   naturalOutside.map=clearing.visible ? outsideMap : forestMap;
   if (clearing.visible) naturalOutside.color.set('#ffffff');
   else naturalOutside.color.copy(forestTint);
   naturalClearing.map=naturalTerrain.map=groundMap;
   groundMap.repeat.set(layoutWidth/24,layoutDepth/24);
   groundMap.offset.set((1-groundMap.repeat.x)/2,(1-groundMap.repeat.y)/2);
   if (clearing.visible) {
     if (clearing.geometry!==groundShape) clearing.geometry.dispose();
     const shape=new T.Shape(outline.map(({x,z})=>new T.Vector2(x,-z)));
     clearing.geometry=new T.ShapeGeometry(shape).rotateX(-Math.PI/2);
     const vertices=clearing.geometry.getAttribute('position');
     const uv=clearing.geometry.getAttribute('uv');
     for (let i=0;i<vertices.count;i++) uv.setXY(i,vertices.getX(i)/layoutWidth+.5,.5-vertices.getZ(i)/layoutDepth);
   }
   landscapeState=s;
   backdropRadius=0;
   return true;
 }
 function rebuildScenery(s) {
   const {halfWidth,halfDepth}=battlefieldSize(s.map);
   const river=surface?.river;
   towerRoofsCleared=true;
   precipitation.reset(surface && {heightAt:sceneryHeight,river:river && {
     level:river.level,depthAt:(x,z)=>sceneryRiverbed(x,z) ? Math.max(0,river.level-sceneryHeight(x,z)) : 0
   }},s.map?.seed);
   audibleTrees.length=0;
   meadowBatches.length=0;
   sceneryBatches.length=0;
   effects.flowerPixels.geometry.dispose();
   effects.flowerPixels.geometry=new T.BufferGeometry();
   effects.flowerPixels.geometry.setDrawRange(0,0);
   for (const parent of [scenery,structures]) {
     for (const mesh of parent.children) {
       if (mesh.geometry!==box && mesh.geometry!==taperedWood && !villageGeometries.has(mesh.geometry)) mesh.geometry.dispose();
       if (mesh.material!==tilePaint && mesh.material!==snowyTilePaint && mesh.material!==panePaint) mesh.material.dispose();
       mesh.dispose?.();
     }
     parent.clear();
   }
   seed=367;
   litterSeed=(layoutSeed??367)^0xae240bc7;
   landscapeVegetation(s,halfWidth,halfDepth);
   emitLeafLitter();
   emitScenery(scenery);
   applySceneryLevel();
   if (!layoutVillage) {
     const limit=deploymentLine(s);
     for (const side of [-1,1]) {
       const z=side*limit;
       for (const [left,right] of sliceOutline(layoutOutline,z)) {
         for (let x=left+.45;x<right-.45;x+=1.1) tile(x,groundY(x,z)+.12,z,.72,.04,.22,colors[side===1?0:1]);
       }
     }
     emitScenery(structures,false);
   }
   castleFlags[0].visible=!layoutVillage || villageLevel>=4 && !!s.layout.locations.castle;
   castleFlags[1].visible=!layoutVillage;
   houseParts.clear();
   hiddenHomes=[];
   if (layoutVillage) expandedVillage(s.map,layoutScale,s.layout);
   else {
     if (cityFloor) cityFloor.visible=false;
     fortifiedCity(0,castleZ(s),layoutScale);
     fortifiedCity(1,castleZ(s,1),layoutScale);
   }
   for (const {index,group} of villageChimneys) {
     group.visible=false;
     if (!layoutVillage || !s.layout.chimneys[index]) continue;
     const {x,depth,height}=s.layout.chimneys[index];
     const chimney=villagePosition(s.map,x,depth,height);
     group.position.set(chimney.x,groundY(chimney.x,chimney.z)+chimney.y,chimney.z);
     group.scale.setScalar(layoutScale);
   }
   emitScenery(structures);
   drawnRoute=undefined;
 }
const previewPaint=fieldPaint('#fff1ab'), footprintPaint=fieldPaint('#e3ef90');
 footprintPaint.opacity=.45;
 const route=new T.Line(new T.BufferGeometry(),new T.LineDashedMaterial({color:'#fff3ae',dashSize:1.6,gapSize:.85,depthWrite:false}));
 route.frustumCulled=false;
 route.renderOrder=1;
 arena.add(route);
 const turnDirection=new T.Vector3();
 const turnArrow=new T.ArrowHelper(new T.Vector3(0,0,1),new T.Vector3(),1,0xffe19b);
 turnArrow.visible=false;
 arena.add(turnArrow);
 const ghosts=new T.Group();
 arena.add(ghosts);
 const footprint=part(arena,box,footprintPaint,0,.15,0,1,.045,1);
 const blocked=part(arena,captureRing.clone(),fieldPaint('#f09d83'),0,.15,0,1.5,1,1.5);
 const orderGoal=part(arena,captureRing.clone(),previewPaint,0,.17,0,2,1,2);
 blocked.frustumCulled=orderGoal.frustumCulled=false;
 function groundPath(from,to,visit) {
   const dx=to.x-from.x, dz=to.z-from.z;
   const count=surface ? Math.max(1,Math.ceil(Math.hypot(dx,dz))) : 1;
   for (let i=1;i<=count;i++) visit(from.x+dx*i/count,from.z+dz*i/count);
 }
 const orderColors={move:new T.Color('#81e8ff'),attack:new T.Color('#ff796b'),tower:new T.Color('#ffdb78'),
   escort:new T.Color('#82efad'),merge:new T.Color('#e3abff')};
 const orderGeometry=new T.InstancedBufferGeometry();
 orderGeometry.setAttribute('position',new T.Float32BufferAttribute([0,1,0,0,-1,0,1,1,0,1,-1,0],3));
 orderGeometry.setIndex([0,1,2,2,1,3]);
 const routeViewport=new T.Vector2();
 const orderLines=new T.Mesh(orderGeometry,new T.ShaderMaterial({
   depthWrite:false,
   uniforms:{viewport:{value:routeViewport}},
   vertexShader:`
     uniform vec2 viewport;
     attribute vec3 routeStart, routeEnd, routeColor;
     attribute vec2 routeDistance;
     varying vec3 lineColor;
     varying float lineDistance;
     void main() {
       vec4 start=projectionMatrix*modelViewMatrix*vec4(routeStart,1.0);
       vec4 end=projectionMatrix*modelViewMatrix*vec4(routeEnd,1.0);
       vec2 delta=(end.xy/end.w-start.xy/start.w)*viewport;
       vec2 along=delta/max(length(delta),0.0001);
       vec2 across=vec2(-along.y,along.x);
       vec4 point=mix(start,end,position.x);
       // One render pixel wide, with overlapping caps at terrain bends.
       point.xy+=(across*position.y+along*(2.0*position.x-1.0))*point.w/viewport;
       gl_Position=point;
       lineColor=routeColor;
       lineDistance=mix(routeDistance.x,routeDistance.y,position.x);
     }
   `,
   fragmentShader:`
     varying vec3 lineColor;
     varying float lineDistance;
     void main() {
       if (mod(lineDistance,4.0)>=2.4) discard;
       gl_FragColor=vec4(lineColor,1.0);
       #include <tonemapping_fragment>
       #include <colorspace_fragment>
     }
   `
 }));
 orderLines.frustumCulled=false;
 arena.add(orderLines);
 const starts=[], ends=[], colorValues=[], distances=[];
 const routeAttributes=[['routeStart',starts,3],['routeEnd',ends,3],
   ['routeColor',colorValues,3],['routeDistance',distances,2]];
 function rallyLineGroups(side,preview,selection) {
   if (preview.showAllRallyLines!==false) return;
   const keys=new Set();
   for (const squad of selection??[]) if (squad.team===side) keys.add(String(squad.id));
   for (const unit of [preview.hoveredSquad,preview.troopGroup]) {
     if (unit?.team===side) keys.add(rallySquadKey(unit));
   }
   if (preview.fieldSquad!=null) keys.add(String(preview.fieldSquad));
   for (const id of preview.movementSquads??[]) keys.add(String(id));
   return keys;
 }
 function drawOrderRoutes(s,side,preview,selection) {
   starts.length=ends.length=colorValues.length=distances.length=0;
   for (const points of orderTrajectories(s,side,rallyLineGroups(side,preview,selection))) {
     let distance=0;
     for (let i=1;i<points.length;i++) {
       const from=points[i-1], to=points[i], {r,g,b}=orderColors[to.kind];
       if (Math.hypot(to.x-from.x,to.z-from.z)<.1) continue;
       let px=from.x, pz=from.z, py=groundY(px,pz)+.22;
       groundPath(from,to,(x,z)=>{
         const y=groundY(x,z)+.22;
         starts.push(px,py,pz);
         ends.push(x,y,z);
         colorValues.push(r,g,b);
         const nextDistance=distance+Math.hypot(x-px,y-py,z-pz);
         distances.push(distance,nextDistance);
         distance=nextDistance;
         px=x; py=y; pz=z;
       });
     }
   }
   orderLines.visible=starts.length>0;
   if (!orderLines.visible) return;
   routeViewport.set(renderer.domElement.width,renderer.domElement.height);
   const count=starts.length/3;
   if ((orderGeometry.attributes.routeStart?.count??0)<count) {
     orderGeometry.dispose();
     for (const [name,,size] of routeAttributes) {
       const attribute=new T.InstancedBufferAttribute(new Float32Array(2*count*size),size);
       orderGeometry.setAttribute(name,attribute.setUsage(T.DynamicDrawUsage));
     }
   }
   for (const [name,values] of routeAttributes) {
     const attribute=orderGeometry.attributes[name];
     attribute.array.set(values);
     attribute.needsUpdate=true;
   }
   orderGeometry.instanceCount=count;
 }
 function placeRing(mesh,x,z) {
   mesh.position.x=x;
   mesh.position.z=z;
   drapeRing(mesh,captureRing,x,z);
 }
 function drapeRing(mesh,base,x,z) {
   const original=base.getAttribute('position'), vertices=mesh.geometry.getAttribute('position');
   for (let i=0;i<vertices.count;i++) {
     vertices.setY(i,groundY(x+original.getX(i)*mesh.scale.x,z+original.getZ(i)*mesh.scale.z));
   }
   vertices.needsUpdate=true;
   mesh.frustumCulled=false;
 }
 let drawnRoute;
 function drawPreview(s,preview) {
   const {positions=[],route:points,barricade,blocked:invalid,goal,turn,resize}=preview;
   turnArrow.visible=Boolean(turn);
   if (turn) {
     const dx=Math.sin(turn.heading)*turn.length, dz=Math.cos(turn.heading)*turn.length;
     const y=groundY(turn.x,turn.z), dy=groundY(turn.x+dx,turn.z+dz)-y;
     turnArrow.position.set(turn.x,y+.32,turn.z);
     turnArrow.setDirection(turnDirection.set(dx,dy,dz).normalize());
     turnArrow.setLength(Math.hypot(dx,dy,dz),1.3,.8);
   }
   orderGoal.visible=Boolean(goal && !goal.target);
   if (orderGoal.visible) placeRing(orderGoal,goal.x,goal.z);
   route.visible=Boolean(points?.length>1);
   if (route.visible && drawnRoute!==points) {
     let from=points[0];
     const radius=troops[from.type??positions[0]?.type??'soldier'].radius;
     const path=[new T.Vector3(from.x,groundY(from.x,from.z)+.17,from.z)];
     for (let i=1;i<points.length;i++) {
       const leg=pathToOrder(s,from,points[i],radius);
       for (const next of leg.points) {
         groundPath(from,next,(x,z)=>path.push(new T.Vector3(x,groundY(x,z)+.17,z)));
         from=next;
       }
       if (!leg.reached) break;
     }
     if (route.geometry.getAttribute('position')?.count!==path.length) {
       route.geometry.dispose();
       route.geometry=new T.BufferGeometry();
     }
     route.geometry.setFromPoints(path);
     route.computeLineDistances();
     drawnRoute=points;
   }
   for (let i=ghosts.children.length;i<positions.length;i++) part(ghosts,holdRing,previewPaint,0,.14,0,1.4,1,1.4);
   for (const [i,ghost] of ghosts.children.entries()) {
     ghost.visible=i<positions.length;
     if (ghost.visible) {
       const {x,z,target}=positions[i];
       ghost.position.set(x,groundY(x,z)+.14,z);
       ghost.material=target || resize?.ok===false ? targetPaint : previewPaint;
     }
   }
   blocked.visible=Boolean(invalid);
   if (invalid) placeRing(blocked,invalid.x,invalid.z);
   footprint.visible=Boolean(barricade);
   if (barricade) {
     footprint.position.set(barricade.x,groundY(barricade.x,barricade.z)+.15,barricade.z);
     footprint.scale.set(2*barricade.halfWidth,.045,2*barricade.halfDepth);
     footprintPaint.color.set(barricade.legal ? '#e3ef90' : '#f09d83');
   }
 }
 const arrowMeshes = new Map();
 const stoneMeshes = new Map();
 function drawArrows(s) {
   const active = new Set();
   for (const a of s.arrows ?? []) {
     active.add(a.id);
     let mesh = arrowMeshes.get(a.id);
     if (!mesh) {
       mesh = new T.Mesh(arrowShape,arrowPaint);
       arena.add(mesh);
       arrowMeshes.set(a.id,mesh);
     }
     const t = Math.min(1,Math.max(0,(s.time-a.start)/(a.end-a.start)));
     const dx=a.toX-a.x, dz=a.toZ-a.z;
     const landingHeight=groundY(a.toX,a.toZ)+(a.missed ? .12 : 1);
     const drop=groundY(a.x,a.z)+(a.height??1)-landingHeight;
     mesh.position.set(a.x+dx*t,landingHeight+drop*(1-t)+2.4*t*(1-t),a.z+dz*t);
     mesh.rotation.order='YXZ';
     mesh.rotation.y=Math.atan2(dx,dz);
     mesh.rotation.x=Math.atan2(Math.hypot(dx,dz),2.4*(1-2*t)-drop);
   }
   for (const [id,mesh] of arrowMeshes) if (!active.has(id)) {arena.remove(mesh);arrowMeshes.delete(id);}
 }
 function drawStones(stones,time) {
   const active=new Set();
   for (const stone of stones??[]) {
     if (time<stone.start || time>=stone.end+stoneImpactDuration) continue;
     active.add(stone.id);
     let model=stoneMeshes.get(stone.id);
     if (!model) {
       const rock=new T.Mesh(stoneShape,stonePaint);
       const dust=new T.Mesh(teamRing,new T.MeshBasicMaterial({
         color:'#e7c499',transparent:true,depthWrite:false,opacity:0
       }));
       model={rock,dust};
       arena.add(rock,dust);
       stoneMeshes.set(stone.id,model);
     }
     const {rock,dust}=model;
     const inFlight=time<stone.end;
     const {x,y,z}=stonePosition(stone,Math.min(time,stone.end));
     rock.visible=inFlight;
     if (inFlight) {
       rock.position.set(x,y,z);
       const spin=reducedMotion.matches ? 0 : time-stone.start;
       rock.rotation.set(6*spin,2*spin,4*spin);
     }
     dust.visible=!inFlight;
     if (!inFlight) {
       const age=(time-stone.end)/stoneImpactDuration;
       const radius=stone.impactRadius*(reducedMotion.matches ? 1 : .24+.76*Math.sqrt(age));
       dust.position.set(x,groundY(x,z)+.19,z);
       dust.scale.set(radius,1,radius);
       dust.material.opacity=.65*(1-age);
     }
   }
   for (const [id,{rock,dust}] of stoneMeshes) if (!active.has(id)) {
     arena.remove(rock,dust);
     dust.material.dispose();
     stoneMeshes.delete(id);
   }
 }
 // Store the view center relative to the full battlefield view so it survives resizing.
 const startingElevation=Math.atan2(53,31), tiltLimit=T.MathUtils.degToRad(24);
 const villageTiltMidpoint=T.MathUtils.degToRad(56);
 const tiltPerScreenHeight=T.MathUtils.degToRad(72);
 const framingProjection=Math.sin(startingElevation), minProjection=Math.sin(startingElevation-tiltLimit);
 const focusPoint=new T.Vector2();
 const meadowFocus=new T.Vector3(), meadowFrustum=new T.Frustum(), meadowClip=new T.Matrix4();
 const plantBounds=new T.Sphere(new T.Vector3(),4);
 let meadowViewDirty=true;
 const battleCamera=cameraPose(startingElevation), villageCamera={...villageCameraDefault};
 const currentCamera=()=>layoutVillage ? villageCamera : battleCamera;
 let halfWidth, halfHeight, framingY, focusY, focusRange;
 let villageZoom=1, activeZoom=1;
 let villageFrameX=0, villageFrameY=0;
 let cameraDistance, perspectiveDistance, viewWidth, viewX=0, viewZ=1;
 const cameraTarget=new T.Vector3(), cameraDirection=new T.Vector3();
 function uploadPlantAttribute(attribute,count) {
   attribute.clearUpdateRanges();
   attribute.addUpdateRange(0,count*attribute.itemSize);
   attribute.needsUpdate=true;
 }
 function updateMeadow(pixelsPerTile) {
   meadowViewDirty=false;
   meadowFrustum.setFromProjectionMatrix(meadowClip.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
   const {geometry:pixels}=effects.flowerPixels;
   const pixelPositions=pixels.getAttribute('position'), pixelColors=pixels.getAttribute('color');
   const pixelSizes=pixels.getAttribute('bloomSize');
   // Blades and petals lose their shape when a whole tile spans only a few render pixels.
   const screenLod=1-T.MathUtils.smoothstep(pixelsPerTile,1.5,5);
   const viewSlope=Math.tan(currentCamera().elevation);
   let pixelCount=0;
   for (const {mesh,fields,tints,opacity,bloomHeight} of meadowBatches) {
     let count=0;
     const matrices=mesh.instanceMatrix.array, colors=mesh.instanceColor.array;
     for (let field=0,tint=0;field<fields.length;field+=8,tint+=3) {
       const x=fields[field], y=fields[field+1], z=fields[field+2], heading=fields[field+3];
       const scale=fields[field+4], rank=fields[field+5];
       // Zoom changes apparent distance without moving the camera.
       const depth=viewX*(meadowFocus.x-x)+viewZ*(meadowFocus.z-z)+(meadowFocus.y-y)*viewSlope;
       const lod=Math.max(screenLod,T.MathUtils.smoothstep(1/activeZoom+depth/layoutDepth,.35,1.45));
       const density=1-.72*lod, fadeWidth=Math.min(.09,1-density);
       const coverage=T.MathUtils.smoothstep(density-rank,-fadeWidth,fadeWidth);
       if (coverage===0) continue;
       plantBounds.center.set(x,y,z);
       if (!meadowFrustum.intersectsSphere(plantBounds)) continue;
       const plantScale=scale*(1+1.2*lod);
       const distanceOpacity=bloomHeight ? 1-.7*lod : 1;
       // Stagger the switch across blooms to avoid a band of flowers changing at once.
       if (bloomHeight && lod>=.70+.17*heading/(2*Math.PI)) {
         if (rank<density) {
           pixelPositions.setXYZ(pixelCount,x,y+bloomHeight*plantScale,z);
           pixelColors.setXYZW(pixelCount,tints[tint],tints[tint+1],tints[tint+2],distanceOpacity);
           pixelSizes.setXY(pixelCount,plantScale,bloomHeight);
           pixelCount++;
         }
         continue;
       }
       // Only the yaw, uniform scale and position vary. The other entries keep the
       // identity values that InstancedMesh starts with.
       const offset=16*count;
       matrices[offset]=matrices[offset+10]=fields[field+6]*plantScale;
       matrices[offset+2]=-fields[field+7]*plantScale;
       matrices[offset+8]=fields[field+7]*plantScale;
       matrices[offset+5]=plantScale;
       matrices[offset+12]=x;
       matrices[offset+13]=y;
       matrices[offset+14]=z;
       colors[3*count]=tints[tint];
       colors[3*count+1]=tints[tint+1];
       colors[3*count+2]=tints[tint+2];
       opacity.setX(count,coverage*distanceOpacity);
       count++;
     }
     mesh.count=count;
     if (count) {
       for (const attribute of [mesh.instanceMatrix,mesh.instanceColor,opacity]) {
         uploadPlantAttribute(attribute,count);
       }
     }
   }
   pixels.setDrawRange(0,pixelCount);
   if (pixelCount) {
     uploadPlantAttribute(pixelPositions,pixelCount);
     uploadPlantAttribute(pixelColors,pixelCount);
     uploadPlantAttribute(pixelSizes,pixelCount);
   }
 }
 function updateProjection(pivot){
   const pose=currentCamera(), baseZoom=layoutVillage ? villageZoom : 1;
   const frameX=layoutVillage ? villageFrameX : 0, frameY=layoutVillage ? villageFrameY : 0;
   if (pivot) {
     // Keep the ground under the screen center fixed when orbiting in perspective.
     pivot.applyMatrix4(camera.matrixWorldInverse);
     if (pivot.z<0) {
       pivot.multiplyScalar(-perspectiveDistance/pivot.z);
       pose.centerX=pivot.x*baseZoom/halfWidth-frameX;
       pose.centerY=(pivot.y-framingY)*baseZoom/halfHeight-frameY;
     }
   }
   // The outer wards can span several phone screens even at the initial zoom.
   const reach=layoutVillage ? villageRadius*layoutScale*baseZoom : 0;
   limitCameraPan(pose,reach/halfWidth+Math.abs(frameX),reach/halfHeight+Math.abs(frameY));
   activeZoom=pose.zoom*baseZoom;
   viewWidth=2*halfWidth/activeZoom;
   const viewHeight=2*halfHeight/activeZoom;
   const centerX=(pose.centerX+frameX)*halfWidth/baseZoom;
   const centerY=framingY+(pose.centerY+frameY)*halfHeight/baseZoom;
   if (camera.isPerspectiveCamera) {
     // Match the orthographic frame on the plane through the camera target.
     camera.fov=T.MathUtils.radToDeg(2*Math.atan(viewHeight/(2*perspectiveDistance)));
     camera.setViewOffset(viewWidth,viewHeight,centerX,-centerY,viewWidth,viewHeight);
   } else {
     camera.left=centerX-viewWidth/2;
     camera.right=centerX+viewWidth/2;
     camera.top=centerY+viewHeight/2;
     camera.bottom=centerY-viewHeight/2;
     camera.updateProjectionMatrix();
   }
   // Focus on the terrain under the center, so troops crossing it cannot shift focus.
   ray.setFromCamera(focusPoint.set(0,focusY),camera);
   const ground=pickGround();
   if (ground) {
     const sideSign=facing===1 ? -1 : 1;
     effects.setFocusPlane(ground,viewX,viewZ,layoutVillage ? layoutScale*villageRadius : focusRange/activeZoom);
     meadowFocus.copy(ground);
     weatherAudio?.setListener(ground,sideSign,activeZoom,audibleTrees,halfWidth/activeZoom,surface?.river);
   }
   meadowViewDirty=true;
 }
 function screenPoint(e,r=canvas.getBoundingClientRect()){
   return {x:(e.clientX-r.left)/r.width*2-1,y:1-(e.clientY-r.top)/r.height*2};
 }
 let landscapeState, backdropRadius=0, resizePending=true, renderScale=.8;
 function resize(side){
   resizePending=false;
   const w=Math.max(1,canvas.clientWidth),h=Math.max(1,canvas.clientHeight),ratio=w/h;
   const bounds=canvas.getBoundingClientRect();
   const topInset=layoutVillage ? 0 : Math.max(0,header.getBoundingClientRect().bottom-bounds.top)+12;
   const bottomInset=layoutVillage ? 0 : Math.max(0,bounds.bottom-reserves.getBoundingClientRect().top)+8;
   const usableHeight=Math.max(h*.3,h-topInset-bottomInset);
   const fieldHeight=layoutDepth*framingProjection+8+4*(layoutScale-1)+(surface ? MAX_TERRAIN_HEIGHT : 0);
   const span=Math.max(fieldHeight*h/usableHeight,(layoutWidth+13)/ratio);
   halfWidth=span*ratio/2;
   halfHeight=span/2;
   // Start close to the campfire, then leave headroom for the keep and flag.
   const sidePanel=w>760 || (w>=600 && h<=500);
   const minPitch=w>760 ? 27 : 21;
   const room=sidePanel ? w-250 : w;
   let pitch=Math.max(minPitch,Math.min(w/(sidePanel ? 29 : 18.7),h/30));
   if (villageLevel===1) pitch=Math.min(room/16,h/14);
   if (villageLevel===2 || villageLevel===3) pitch=Math.max(minPitch,Math.min(room/20,h/18));
   if (villageLevel===4) pitch=Math.min(Math.max(minPitch,room/20),h/23);
   villageZoom=span*pitch/(layoutScale*h);
   villageFrameX=sidePanel ? Math.min(.4,244/w) : 0;
   villageFrameY=sidePanel ? (h<500 ? .16 : villageLevel<5 ? .08 : -.02) : -.14;
   framingY=(topInset-bottomInset)*halfHeight/h;
   focusY=-framingY/halfHeight;
   focusRange=fieldHeight/(2*framingProjection);
   const terrainDepth=2*(halfHeight+Math.abs(framingY))/minProjection+24;
   // Include the full free-pan offset and the diagonal swept by camera rotation.
   const radius=Math.ceil(Math.hypot(2*halfWidth,(2*halfHeight+Math.abs(framingY))/minProjection))+24;
   sizeGrass(outside,naturalOutside.map,2*radius,2*radius);
   if (landscapeState && radius>backdropRadius) {
     backdropRadius=Math.ceil(radius/64)*64;
     drawRelief(landscapeState.map);
     rebuildScenery(landscapeState);
     renderer.shadowMap.needsUpdate=true;
   }
   precipitation.resize(2*halfWidth+24,terrainDepth);
   cameraDistance=terrainDepth+10;
   const baseZoom=layoutVillage ? villageZoom : 1;
   perspectiveDistance=Math.max(4.5*(halfHeight+Math.abs(framingY)),2.5*halfWidth)/baseZoom;
   orthographicCamera.far=cameraDistance*2;
   perspectiveCamera.near=perspectiveDistance/4;
   perspectiveCamera.far=perspectiveDistance*6;
   orientCamera(side);
   const scale=Math.min(renderScale,renderer.capabilities.maxTextureSize/Math.max(w,h));
   renderer.setSize(Math.max(1,Math.round(w*scale)),Math.max(1,Math.round(h*scale)),false);
 }
 function orientCamera(side,pivot){
   const pose=currentCamera();
   const angle=pose.yaw+(layoutVillage ? arena.rotation.y+Math.PI-.34 : side===1 ? Math.PI : 0);
   const tilt=pose.elevation;
   viewX=Math.sin(angle);
   viewZ=Math.cos(angle);
   cameraTarget.set(0,0,0);
   if (layoutVillage) {
     const z=castleZ(landscapeState);
     const focusHeight=villageLevel<=2 ? .72 : 1.72;
     arena.localToWorld(cameraTarget.set(0,groundY(0,z)+layoutScale*focusHeight,z+layoutScale*.65));
   }
   cameraDirection.set(viewX*Math.cos(tilt),Math.sin(tilt),viewZ*Math.cos(tilt));
   camera.position.copy(cameraTarget).addScaledVector(cameraDirection,camera.isPerspectiveCamera ? perspectiveDistance : cameraDistance);
   riverLighting.riverView.value.copy(cameraDirection);
   camera.lookAt(cameraTarget);
   camera.updateMatrixWorld();
   updateProjection(pivot);
 }
 let facing=0;
 const observer=new ResizeObserver(()=>{resizePending=true;});
 for (const element of [canvas,header,reserves]) observer.observe(element);
 const screenVector=new T.Vector3(), troopPoint=new T.Vector3();
 const terrainCorners=Array.from({length:4},()=>new T.Vector3());
 const terrainHit=new T.Vector3();
 function reliefCell(axis,value) {
   let low=0, high=axis.length-1;
   while (high-low>1) {
     const middle=(low+high)>>>1;
     if (axis[middle]<=value) low=middle;
     else high=middle;
   }
   return low;
 }
 function pickGround() {
   const hit=ray.ray.intersectPlane(plane,new T.Vector3());
   if (!surface || !hit) return hit;
   const vertices=relief.geometry.getAttribute('position'), columns=reliefX.length;
   const dx=ray.ray.direction.x/ray.ray.direction.y, dz=ray.ray.direction.z/ray.ray.direction.y;
   const upperX=hit.x+dx*MAX_TERRAIN_HEIGHT, upperZ=hit.z+dz*MAX_TERRAIN_HEIGHT;
   const firstColumn=reliefCell(reliefX,Math.min(hit.x,upperX));
   const lastColumn=reliefCell(reliefX,Math.max(hit.x,upperX));
   const firstRow=reliefCell(reliefZ,Math.min(hit.z,upperZ));
   const lastRow=reliefCell(reliefZ,Math.max(hit.z,upperZ));
   const [a,b,c,d]=terrainCorners;
   // Only the triangles between the flat plane and the highest possible hit can be visible here.
   for (let row=firstRow;row<=lastRow;row++) for (let column=firstColumn;column<=lastColumn;column++) {
     const index=row*columns+column;
     a.fromBufferAttribute(vertices,index);
     b.fromBufferAttribute(vertices,index+1);
     c.fromBufferAttribute(vertices,index+columns);
     d.fromBufferAttribute(vertices,index+columns+1);
     if (ray.ray.intersectTriangle(a,c,b,true,terrainHit) && terrainHit.y>hit.y) hit.copy(terrainHit);
     if (ray.ray.intersectTriangle(b,c,d,true,terrainHit) && terrainHit.y>hit.y) hit.copy(terrainHit);
   }
   return hit;
 }
 resize(0);
 let shadowTime=-Infinity, shadowUnits=-1, shadowWalls=-1;
 let lightTime, lightSeed, lightStart, lightWeather;
 let stormStartedAt, lightningTimeline, lightningStrike, lightningStroke, lightningPower=0;
 let showElevation=false;
 function lightningPosition({x,height,z}) {
   return {x:x*layoutWidth/2,y:MAX_TERRAIN_HEIGHT+height*Math.hypot(layoutWidth,layoutDepth)/2,z:z*layoutDepth/2};
 }
 function soundStrike(source,age) {
   weatherAudio?.thunder(lightningPosition(source),age);
 }
 function draw(s,side,preview={},selection,village=false) {
   const changed=drawLayout(s,village);
   if (side!==facing || changed || resizePending) {
     facing=side;
     resize(side);
   }
   buildingPreview(s,village && preview.building);
   const pixelsPerTile=renderer.domElement.width/viewWidth;
   const nextSceneryLevel=sceneryLevelAt(pixelsPerTile,sceneryLevel);
   const sceneryLevelChanged=nextSceneryLevel!==sceneryLevel;
   if (sceneryLevelChanged) {
     sceneryLevel=nextSceneryLevel;
     applySceneryLevel();
   }
   if (meadowViewDirty && !showElevation) updateMeadow(pixelsPerTile);
   if (changed) for (const {group} of towerModels.values()) group.visible=!village;
   if (!village) drawTowers(s,side,changed);
   drawBarricades(s);
   drawOrderRoutes(s,side,preview,selection);
   drawPreview(s,preview);
   drawRallies(s,side);
   const now=performance.now()/1000;
   for (const {index,group,smoke} of villageChimneys) {
     const chimney=village && s.layout.chimneys[index];
     const visible=!!chimney && (!chimney.upgrade || s.lodgeLevel===2);
     if (group.visible!==visible) renderer.shadowMap.needsUpdate=true;
     group.visible=visible;
     if (!visible) continue;
     for (const [i,puff] of smoke.entries()) {
       const phase=((reducedMotion.matches ? .7 : now*.49+index*.17)+i/smoke.length)%1;
       puff.position.set(phase*.75,.47+phase*1.65,phase*.25);
       puff.scale.setScalar(.09+.2*phase);
       puff.material.opacity=.32*(1-phase);
     }
   }
   // Use one batched silhouette per outfit while a whole ward is visible.
   const nextDetail=troopDetailAt(village ? pixelsPerTile*.55 : pixelsPerTile,troopDetail);
   const detailChanged=nextDetail!==troopDetail;
   if (detailChanged) {
     // Restart gait sampling when returning from the static overview models.
     if (troopDetail==='overview') troopPoses.clear();
     troopDetail=nextDetail;
   }
   const outlined=drawTroops(s,side,preview,selection,changed,now);
   drawArrows(s);
   drawStones(s.stones,troopAnimationTime);
   const walls=s.barricades?.length??0;
   const newLightStart=s.map?.seed!==lightSeed || s.dayStart!==lightStart;
   const timeRewound=s.time<shadowTime;
   windTime.value=now;
   riverLighting.riverTime.value=reducedMotion.matches ? 0 : now;
   const targetWeather=weatherLooks[s.weather?.kind]??clearWeather;
   if (changed || s.time<lightTime) {
     const openingWeather=s.weather?.since===0 ? weatherLooks[s.weather.previousKind]??targetWeather : targetWeather;
     weatherBlend.reset(openingWeather);
     stormStartedAt=undefined;
   }
   const blendedWeather=weatherBlend.draw(targetWeather,now);
   weatherAudio?.setWeather(blendedWeather.rain,blendedWeather.stormRain,windTime.value);
   const cover=snowCoverAt(s);
   weatherAudio?.updateBattleAudio(s,(x,z)=>footstepSurface(x,z,cover,blendedWeather.rain),village);
   const weather=showElevation ? clearWeather : blendedWeather;
   if (s.weather?.kind!=='thunderstorm') stormStartedAt=undefined;
   else if (stormStartedAt===undefined) {
     stormStartedAt=now;
     const stormSeed=(s.map?.seed??0)^Math.imul(Math.round(s.weather.since*1000),0x9e3779b1);
     lightningTimeline=createLightningTimeline(stormSeed);
     lightningStrike=undefined;
   }
   lightning.visible=stormStartedAt!==undefined && !showElevation && !reducedMotion.matches;
   const stroke=stormStartedAt!==undefined ? lightningTimeline(now-stormStartedAt,soundStrike) : null;
   const flash=lightning.visible ? stroke : null;
   const newStrike=flash && flash.strike!==lightningStrike;
   if (newStrike) {
     lightningStrike=flash.strike;
     const mapRadius=Math.hypot(layoutWidth,layoutDepth)/2;
     const {x,y,z}=lightningPosition(flash.source);
     lightning.position.set(x,y,z);
     lightning.shadow.camera.far=4*mapRadius;
     lightning.shadow.camera.updateProjectionMatrix();
     // Keep light intensity comparable across maps with different source distances.
     lightningPower=3.2*mapRadius**2;
   }
   lightning.intensity=lightningPower*(flash?.intensity??0);
   if (changed || s.time!==lightTime || newLightStart || weather!==lightWeather || (!showElevation && weatherBlend.active)) {
     const daylight=lighting.update(s,weather);
     panePaint.emissiveIntensity=village ? villageLightLevel(daylight) : 0;
     riverLighting.riverSun.value.copy(sun.position).normalize();
     riverLighting.riverSunlight.value.copy(sun.color).multiplyScalar(sun.intensity/2.35*(1-.65*weather.cloudCover));
     precipitation.setLight(lighting.ambientTint,daylight);
     lightTime=s.time;
     lightSeed=s.map?.seed;
     lightStart=s.dayStart;
     lightWeather=weather;
   }
   if (village) villageLights.update(panePaint.emissiveIntensity,now,layoutScale,reducedMotion.matches);
   sun.castShadow=renderer.shadowMap.enabled && sun.intensity>0;
   const shadowGeometryChanged=changed || detailChanged || sceneryLevelChanged || newLightStart || timeRewound || s.time-shadowTime>=1/30
     || s.units.length!==shadowUnits || walls!==shadowWalls;
   if (shadowGeometryChanged && (sun.castShadow || flash)) {
     if (sun.castShadow) fitDirectionalShadow(sun,layoutWidth/2,layoutDepth/2);
     renderer.shadowMap.needsUpdate=true;
     shadowTime=s.time;
     shadowUnits=s.units.length;
     shadowWalls=walls;
   }
   if (flash && (newStrike || flash.stroke!==lightningStroke || shadowGeometryChanged)) {
     lightning.shadow.needsUpdate=true;
     renderer.shadowMap.needsUpdate=true;
   }
   lightningStroke=flash?.stroke;
   renderer.setClearColor(showElevation ? lowElevationColor : lighting.backdrop);
   snowCover.value=showElevation ? 0 : cover;
   effects.setWeather(weather,sun,s.map?.seed);
   precipitation.draw(weather,now,pixelsPerTile);
   const showTroopMask=outlined || (!layoutVillage && s.units.length>0);
   effects.draw(scene,camera,showTroopMask,outlined,s.time,activeZoom,showElevation);
 }
 return {
 draw,
 drawVillage(s,building){draw(s,0,{building},undefined,true);},
 setGraphics(options){
   effects.setGraphics(options);
   const scale=Number(options.resolution)/100;
   if (scale!==renderScale) {
     renderScale=scale;
     resizePending=true;
   }
   const size=options.shadows==='auto' ? (lightGraphics ? 4096 : 8192) : Number(options.shadows);
   const type=options.shadowAA==='soft' ? T.PCFSoftShadowMap :
     options.shadowAA==='pcf' ? T.PCFShadowMap : T.BasicShadowMap;
   if (renderer.shadowMap.type!==type) {
     renderer.shadowMap.type=type;
     // Three selects the shadow filter at shader compile time.
     scene.traverse(object=>{
       if (!object.material) return;
       for (const material of [object.material].flat()) material.needsUpdate=true;
     });
   }
   renderer.shadowMap.enabled=size>0;
   lightning.castShadow=size>0;
   for (const light of [sun,lightning]) {
     const shadow=light.shadow;
     const width=Math.min(renderer.capabilities.maxTextureSize,light===sun ? size : size/2);
     if (shadow.mapSize.x===width) continue;
     shadow.map?.dispose();
     shadow.map=null;
     shadow.mapSize.setScalar(width);
     shadow.needsUpdate=true;
     shadowTime=-Infinity;
   }
 },
 setPerspective(enabled){
   const next=enabled ? perspectiveCamera : orthographicCamera;
   if (next===camera) return;
   camera=next;
   orientCamera(facing);
 },
 setElevationVisible(visible){
   showElevation=visible;
   relief.material=visible ? elevationColors : naturalTerrain;
   water.visible=!visible && Boolean(surface?.river);
   clearing.material=visible ? elevationBackdrop : naturalClearing;
   outside.material=visible ? elevationBackdrop : naturalOutside;
   scenery.visible=!visible;
   renderer.shadowMap.needsUpdate=true;
 },
 zoomLevel(){return currentCamera().zoom;},
 villageCameraMoved(){
   return ['zoom','centerX','centerY','yaw','elevation'].some(key=>villageCamera[key]!==villageCameraDefault[key]);
 },
 resetVillageCamera(){
   Object.assign(villageCamera,villageCameraDefault);
   if (layoutVillage) orientCamera(facing);
 },
 zoomTo(level,e){
   zoomCamera(currentCamera(),level,e && screenPoint(e));
   updateProjection();
 },
 alignToCastle(map){
   battleCamera.yaw=map?.angle??0;
   if (cameraDistance && !layoutVillage) orientCamera(facing);
 },
 rotateBy(dx,dy){
   const pose=currentCamera();
   const initialElevation=layoutVillage ? villageTiltMidpoint : startingElevation;
   const nextElevation=T.MathUtils.clamp(pose.elevation+dy*tiltPerScreenHeight/canvas.clientHeight,
     initialElevation-tiltLimit,initialElevation+tiltLimit);
   if (!dx && nextElevation===pose.elevation) return;
   const delta=-dx*2*Math.PI/canvas.clientWidth;
   const frameX=layoutVillage ? villageFrameX : 0, frameY=layoutVillage ? villageFrameY : 0;
   let pivot;
   if (camera.isPerspectiveCamera) {
     ray.setFromCamera(focusPoint.set(0,0),camera);
     pivot=pickGround();
   }
   rotateCamera(pose,delta,nextElevation,halfWidth/halfHeight,frameX,frameY);
   orientCamera(facing,pivot);
 },
 panBy(dx,dy,freePan=false){
   const r=canvas.getBoundingClientRect();
   panCamera(currentCamera(),dx/r.width,dy/r.height,freePan);
   updateProjection();
 },
 troopAt(e,bounds,units,padding=0){
   ray.setFromCamera(screenPoint(e,bounds),camera);
   let closest, distance=Infinity;
   const touchRadius=e.pointerType==='touch' ? 18*halfWidth/(activeZoom*bounds.width) : 0;
   arena.updateWorldMatrix(true,false);
   for (const troop of units) {
     const mounted=isMounted(troop.type), siege=isSiege(troop.type);
     const height=siege ? 1.05 : mounted ? .95 : .8;
     troopPoint.set(troop.x,groundY(troop.x,troop.z)+height,troop.z).applyMatrix4(arena.matrixWorld);
     const d=ray.ray.distanceSqToPoint(troopPoint);
     const radius=Math.max(touchRadius,(siege ? troops[troop.type].radius : mounted ? .95 : .76)+padding);
     if (d>=distance || d>radius**2) continue;
     closest=troop;
     distance=d;
   }
   return closest;
 },
 project(x,z,y=0,clip=true){
   arena.localToWorld(screenVector.set(x,y+groundY(x,z),z)).project(camera);
   if (clip && (Math.abs(screenVector.x)>.995 || Math.abs(screenVector.y)>.995 || Math.abs(screenVector.z)>1)) return null;
   return {x:(screenVector.x+1)*canvas.clientWidth/2,y:(1-screenVector.y)*canvas.clientHeight/2};
 },
 point(e,height=0){
   ray.setFromCamera(screenPoint(e),camera);
   const hit=pickGround();
   // Pick a cottage at wall height so hovering its roof selects the
   // same street frontage as hovering its door.
   if (height && hit) hit.addScaledVector(ray.ray.direction,height*layoutScale/ray.ray.direction.y);
   return hit && arena.worldToLocal(hit);
 }};
}
