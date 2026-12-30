import {KEEP_FLAG_HEIGHT,villageBuildings,villagePoints} from './village-map.js?v=houses1';
import {campfire,buildingBox,keepScale,shopScale} from './village-placement.js?v=houses1';
import {wardPoints,VILLAGE_GATE_DEPTH,citadelWall as defaultWall,citadelTowers as defaultTowers,cityGate,
  lotPosition,plot,pointInPolygon,polygonEdgeDistance,villagePlots,villageRandom,overlaps,wardStalls,wardWells} from './village-wards.js?v=houses1';
export {CITY_RADIUS} from './village-wards.js?v=houses1';

const stonePalettes=[
  {masonry:['#aca48f','#bab19a','#9c9583','#a79f8a','#b3aa95'],trim:'#cac0a7',mortar:'#7f7766'},
  {masonry:['#b2a58c','#bfb297','#a0957f','#aba088','#b6aa91'],trim:'#cfc2a6',mortar:'#837864'},
  {masonry:['#a4a196','#b2afa2','#949187','#9f9c91','#aaa79c'],trim:'#c3bfb1',mortar:'#79776e'}
];
const shade='#353129';
const oak='#7b5a3d', timber='#493628', darkOak='#5e432e', plaster='#cbb18d';
const cobbles=['#b0a691','#a59c88','#b8ae97','#a29987','#b4aa95'];
const paving=['#a29a89','#999180','#aba291','#9e9585','#a59c8b'];
const dirt=['#988467','#a29173','#917e65','#9d8a6c'];
const tileRoofs=['#a45137','#874435','#b36a44','#7d3e31','#964c38'];
const slateRoofs=['#4e606e','#5a6861','#46545f','#5c6972'];
const thatchRoofs=['#bc9550','#a88348','#c59f59','#977744'];
const shingleRoofs=['#765944','#684f3e','#82634c','#5f493b'];
const facades=['#dac7a6','#ceb58f','#c5ac86','#e2d4b8','#bfa37e','#cbb89d'];
const leafPalettes=[
  ['#587743','#6e8b47','#829c52','#4b683b'],
  ['#617e45','#78934b','#8da457','#4e6a3c'],
  ['#5a7547','#748b48','#8c964d','#49633c']
];

// Before the walls go up, follow the outer tents, fences and cottages.
const campEdge=[[-5,-2],[-3.6,-5.1],[1.5,-5.7],[3.4,-3.7],[4.6,-1],[4.7,2.2],[-3,3.8],[-4.8,2.7]];
const hamletEdge=[[-7.2,-2],[-5.7,-5.7],[0,-6.7],[5.7,-6],[7.2,-3.5],[7.2,2],[3,4],[-3,4],[-7.2,.3]];
const villageEdge=[...hamletEdge.slice(0,4),[7.7,-3.5],[7.7,2],[6.6,5.6],[4.9,7],[-5,7.2],[-7.4,4.4],[-7.7,0]];

export function outsideVillage({level,hand,perimeter,citadel,locations,remainingHouses},x,z,padding) {
  if (Math.max(Math.abs(x),Math.abs(z))>(level===5 ? 25 : 10)+padding) return true;
  if (level<4) {
    for (const h of remainingHouses) {
      if (Math.hypot(x-h.x,z-h.depth)<Math.max(h.box.w,h.box.d)+.18+padding) return false;
    }
    for (const [id,pose] of Object.entries(locations)) {
      const box=buildingBox(id,pose,padding+.12);
      const dx=x-box.x, dz=z-box.z;
      if (Math.abs(dx*box.c+dz*box.s)<box.w && Math.abs(dz*box.c-dx*box.s)<box.d) return false;
    }
  }
  const innerWall=citadel??defaultWall.map(([u,v])=>[u*hand,v]);
  if (level<4) x*=hand;
  const edge=level===5 ? perimeter : level===4 ? innerWall : level===3 ? villageEdge : level===2 ? hamletEdge : campEdge;
  // The dirt road and cart extend past the gatehouse.
  if (level===5 && z>=cityGate-padding && z<=22.4+padding && Math.abs(x-.5)<1.9+padding) return false;
  let inside=false;
  for (let i=0,j=edge.length-1;i<edge.length;j=i++) {
    const [a,b]=edge[j], [u,v]=edge[i], dx=u-a, dz=v-b;
    if ((b>z)!==(v>z) && x<a+(z-b)*dx/dz) inside=!inside;
    const t=Math.max(0,Math.min(1,((x-a)*dx+(z-b)*dz)/(dx*dx+dz*dz)));
    if ((x-a-t*dx)**2+(z-b-t*dz)**2<(padding+(level>=4 ? .35 : 0))**2) return false;
    if (level>=4 && Math.abs(x-a)<.92+padding && Math.abs(z-b)<.92+padding) return false;
  }
  return !inside;
}

// A preview requests a single model at the origin. Both rendering paths
// share the exact same roof, attachments, pivot and orientation.
export function buildVillageArchitecture(emit,ground,banner,layout,previewId) {
  const {perimeter,citadel,citadelTowers,streets,lots,hand,level,locations,models}=layout;
  const stone=stonePalettes[(layout.seed>>>0)%stonePalettes.length];
  const {masonry,trim,mortar}=stone;
  const innerWall=citadel??defaultWall.map(([x,z])=>[x*hand,z]);
  const innerTowers=citadelTowers??defaultTowers;
  const gate=VILLAGE_GATE_DEPTH;
  const greens=[], torches=[];
  let place=emit;

  function pave(from,to,width,colors,endWidth=width) {
    const dx=to[0]-from[0], dz=to[1]-from[1], length=Math.hypot(dx,dz);
    const rows=Math.max(1,Math.ceil(length/.41)), columns=Math.max(1,Math.ceil(width/.41));
    const angle=Math.atan2(dz,dx), along=length/rows;
    for (let row=0;row<rows;row++) for (let column=0;column<columns;column++) {
      const progress=(row+.5)/rows;
      const across=(width+(endWidth-width)*progress)/columns;
      const stagger=((column%2-.5)*.26+((row*11+column*5)%5-2)*.03)*along;
      const offset=(column+.5-columns/2)*across;
      const x=from[0]+dx*(progress+stagger/length)-dz*offset/length;
      const z=from[1]+dz*(progress+stagger/length)+dx*offset/length;
      place(x,ground(x,z)+.012,z,along*.99,.075,across*.96,
        colors[(row*7+column*3+row*column)%colors.length],true,angle);
    }
  }

  function curtain(from,to,wallIndex,height) {
    const dx=to[0]-from[0], dz=to[1]-from[1], length=Math.hypot(dx,dz);
    const yaw=Math.atan2(dz,dx), count=Math.max(1,Math.ceil(length/.58)), span=length/count;
    const top=Math.max(ground(...from),ground(...to),ground((from[0]+to[0])/2,(from[1]+to[1])/2))+height;
    for (let index=0;index<count;index++) {
      const t=(index+.5)/count;
      const x=from[0]+dx*t, z=from[1]+dz*t;
      const foot=ground(x,z)-.32;
      // Battered stone base plinth + coursed ashlar body + parapet walk.
      place(x,(foot+ground(x,z)+.24)/2,z,span+.02,.56,.52,masonry[2],true,yaw);
      place(x,(top+foot)/2,z,span+.025,top-foot,.41,mortar,true,yaw);
      for (let course=0;course<Math.ceil(height/.28);course++) {
        const shift=(course%2-.5)*span*.2;
        place(x+dx/length*shift,top-.24-.27*course,z+dz/length*shift,span*.96,.24,.44,
          masonry[(index*3+course+wallIndex)%masonry.length],true,yaw);
      }
      place(x,top-.08,z,span+.025,.09,.49,mortar,true,yaw);
      place(x,top,z,span+.027,.14,.58,trim,true,yaw);
      if (index%2===0) place(x,top+.18,z,span*.61,.25,.48,masonry[0],true,yaw);
    }
  }

  function battlementSquare(x,y,z,w,d) {
    const across=Math.ceil(w/.46), along=Math.ceil(d/.46);
    for (const sign of [-1,1]) {
      for (let i=0;i<across;i++) {
        place(x+(i-(across-1)/2)*w/across,y,z+sign*d/2,w/across*.64,.24,.21,trim);
      }
      for (let i=0;i<along;i++) {
        place(x+sign*w/2,y,z+(i-(along-1)/2)*d/along,.21,.24,d/along*.64,trim);
      }
    }
  }

  function tower(x,z,w,h,base=ground(x,z),round=false,conicalRoof=false) {
    const shape=round ? 'round' : undefined;
    const foot=Math.min(base,ground(x-w*.43,z-w*.43),ground(x+w*.43,z+w*.43))-.44;
    for (const [bottom,top,width,color] of [
      [foot,base+.34,w+.18,masonry[2]],
      [base+.34,base+h-.28,w,masonry[0]],
      [base+h-.28,base+h-.14,w+.16,mortar],
      [base+h-.14,base+h,w+.28,trim]
    ]) place(x,(bottom+top)/2,z,width,top-bottom,width,color,true,undefined,shape);
    if (conicalRoof) {
      // Conical medieval turret spire perched cleanly over corbelled eaves.
      const roofH=w*1.12;
      place(x,base+h+roofH/2+.02,z,w*1.32,roofH,w*1.32,'#465868',true,0,'cone');
      place(x,base+h+roofH+.1,z,.08,.22,.08,'#dfba68',false);
    } else if (round) {
      for (let i=0;i<8;i++) {
        const angle=i*Math.PI/4;
        place(x+Math.cos(angle)*w*.48,base+h+.12,z+Math.sin(angle)*w*.48,
          .26,.24,.26,trim,true,angle);
      }
    } else battlementSquare(x,base+h+.12,z,w,w);
    for (let y=base+h-.62;y>base+.4;y-=.84) {
      place(x,y,z+w*.499,.10,.34,.06,shade,false);
      place(x+w*.499,y,z,.06,.34,.10,shade,false);
    }
  }

  function torch(x,z) {
    const y=ground(x,z);
    place(x,y+.13,z,.19,.25,.19,masonry[2]);
    place(x,y+.61,z,.084,.89,.084,timber,false);
    place(x,y+1,z,.16,.15,.16,'#433934',false,0,'round');
    place(x,y+1.08,z,.23,.058,.23,'#846139',false,0,'round');
    torches.push({x,depth:z});
  }

  function gatehouse(x,z,span,h,color,roofed=false) {
    const base=Math.max(ground(x-span,z),ground(x+span,z),ground(x,z));
    const radius=span-.52, spring=h*.43;
    for (const side of [-1,1]) {
      const pier=x+side*span;
      torch(x+side*(radius+.14),z+.75);
      tower(pier,z,1.14,h+(roofed ? .2 : 0),base,true,roofed);
      place(pier,base+h-.84,z+.58,.28,.6,.05,color,false);
      place(x+side*(radius+.1),base+spring/2,z,.24,spring,.86,masonry[1]);
    }
    const archTop=spring+radius;
    place(x,base+(archTop+h)/2,z,span*2,h-archTop,.9,masonry[0]);
    place(x,base+h-.14,z,span*2+.16,.09,.98,mortar);
    place(x,base+h-.03,z,span*2+.22,.14,1.04,trim);
    // Raised iron-and-oak portcullis teeth under the stone arch.
    place(x,base+archTop-.16,z-.04,radius*1.65,.09,.08,timber,false);
    for (let i=-2;i<=2;i++) {
      place(x+i*radius*.34,base+archTop-.3,z-.04,.06,.34,.06,timber,false);
    }
    for (let i=0;i<9;i++) {
      const angle=Math.PI*i/8, dx=Math.cos(angle), dy=Math.sin(angle);
      place(x+dx*(radius+.08),base+spring+dy*(radius+.08),z+.09,
        .24,.32,.96,i%2 ? masonry[1] : trim,true,[dx,dy,0]);
      if (!roofed) {
        const offset=(i-4)*span*.205;
        place(x+offset,base+h+.11,z+.42,.2,.23,.25,trim);
      }
    }
    if (roofed) {
      place(x,base+h+.44,z,span*1.5,.84,1.18,'#485968',true,0,'gable');
      place(x,base+h+.87,z,span*1.54,.055,.095,'#6b7882');
    }
  }

  function keep() {
    const {x,depth:z}=villageBuildings.castle;
    const base=ground(x,z), terrace=base+1.79, w=4.36, length=2.84, body=4.84;
    const front=z+length/2;
    const foot=Math.min(ground(-2.95,z+1.63),ground(2.95,z+1.63),ground(0,z-1.6),base)-.52;
    // Battered terraced stone motte foundation.
    place(x,(terrace+foot)/2,z,6.18,terrace-foot,4.02,masonry[2],true,undefined,'round');
    place(x,terrace-.19,z,6.24,.32,4.1,mortar,true,undefined,'round');
    place(x,terrace-.06,z,6.32,.17,4.16,trim,true,undefined,'round');
    place(x,terrace+.22,z,w+.48,.46,length+.46,masonry[2]);
    place(x,terrace+body/2,z,w,body,length,masonry[0]);
    for (const floor of [1.34,2.76,4.34]) {
      place(x,terrace+floor,z,w+.1,.11,length+.1,masonry[2]);
    }
    // Machicolation corbel course and parapet.
    place(x,terrace+body-.24,z,w+.24,.15,length+.28,mortar);
    place(x,terrace+body,z,w+.38,.19,length+.4,trim);
    place(x,terrace+body+.08,z,w-.18,.06,length-.2,mortar);
    battlementSquare(x,terrace+body+.18,z,w+.18,length+.24);
    place(x,terrace+body+.48,z-.06,3.58,.8,2.28,'#4d5e6b',true,undefined,'gable');
    place(x,terrace+body+.89,z-.06,3.64,.065,.11,'#6d7b83');

    // Dressed stone courses & weathered quoins.
    for (const [offset,y,width,tone] of [
      [-1.23,.46,.39,1],[1.23,.48,.35,2],[-1.40,1.09,.29,3],[.99,1.19,.47,1],
      [-.44,1.71,.31,4],[.64,2.20,.32,2],[-.91,2.43,.30,1],[1.15,2.61,.39,4],
      [-1.16,3.00,.38,2],[.54,3.08,.38,1],[-.50,3.84,.49,1],[1.11,3.80,.36,3],
      [-1.37,4.07,.27,4],[.35,4.13,.40,2]
    ]) place(x+offset,terrace+y,front+.012,width,.126,.032,masonry[tone]);

    // Rear round turrets with tall conical slate spires + front crenellated watch-turrets.
    for (const side of [-1,1]) {
      tower(x+side*1.98,z-1.08,1.14,5.75,terrace,true,true);
      tower(x+side*1.96,z+1.12,1.26,5.24,terrace,false,false);
      for (const floor of [1.94,3.44]) {
        const y=terrace+floor, col=x+side*.96;
        place(col,y,front+.03,.3,.52,.085,trim);
        place(col,y+.025,front+.08,.17,.42,.036,shade,false,0,'pane');
        place(col,y-.24,front+.105,.38,.11,.21,masonry[1]);
        place(side*(w/2+.022),y,z-.28,.048,.46,.18,shade,false,0,'pane');
      }
      place(x+side*.68,terrace+2.56,front+.07,.24,1.06,.078,banner,false);
      place(x+side*.68,terrace+3.12,front+.082,.4,.052,.13,oak,false);
    }

    // Portcullis keep portal and royal crest above.
    place(x,terrace+.76,front+.024,.88,1.38,.12,trim);
    place(x,terrace+.69,front+.09,.66,1.16,.07,shade,false);
    place(x,terrace+.65,front+.14,.54,1.04,.06,timber,false);
    for (const dx of [-.14,0,.14]) place(x+dx,terrace+.65,front+.175,.045,.96,.03,darkOak,false);
    place(x,terrace+3.36,front+.032,.56,.46,.084,trim);
    place(x,terrace+3.36,front+.08,.42,.32,.036,banner,false);
    for (const offset of [-.15,0,.15]) place(x+offset,terrace+3.43,front+.104,.05,.13,.026,trim,false);

    const footDepth=-2.98, topDepth=front+.15, apron=ground(x,footDepth)-.08;
    for (let i=0;i<11;i++) {
      const progress=(i+1)/11, y=apron+(terrace-apron)*progress;
      const depth=footDepth+(topDepth-footDepth)*progress;
      place(x,(y+apron)/2,depth,1.46,y-apron+.06,.22,masonry[(i+2)%masonry.length]);
      place(x,y,depth,1.54,.075,.22,trim);
    }
    place(x,base+(KEEP_FLAG_HEIGHT-1.86),z,.105,2.18,.105,timber,false);
    for (const dx of [-1,0,1]) place(x+dx,terrace+4.74,front+.05,.16,.18,.04,shade,false,0,'pane');
  }

  function rotatedPlace(cx,cz,yaw) {
    if (!yaw) return place;
    const output=place;
    const c=Math.cos(yaw), s=Math.sin(yaw);
    return (x,y,z,w,h,d,color,snowy,angle=0,shape)=>{
      const dx=x-cx, dz=z-cz;
      const orientation=Array.isArray(angle)
        ? [c*angle[0]+s*angle[2],angle[1],-s*angle[0]+c*angle[2]]
        : yaw+angle;
      output(cx+c*dx-s*dz,y,cz+s*dx+c*dz,w,h,d,color,snowy,orientation,shape);
    };
  }

  function foliageCrown(put,x,y,z,size,palette,fruit=false) {
    const [dark,mid,light]=palette;
    put(x-.22*size,y,z+.06*size,.84*size,.76*size,.82*size,dark,true,.3,'foliage');
    put(x+.24*size,y+.12*size,z-.12*size,.82*size,.74*size,.8*size,mid,true,1.1,'foliage');
    put(x,y+.42*size,z+.02*size,.74*size,.68*size,.74*size,light,true,2.1,'foliage');
    if (fruit) {
      for (const [a,b,dy] of [[-.32,.28,.04],[.22,.24,.12],[.34,-.28,.08],[-.18,-.26,.16]]) {
        put(x+a*size,y+dy*size,z+b*size,.12,.13,.12,'#bf452e',false,0,'round');
      }
    }
  }

  function house(id,{x,depth:z,width:w,length:d,wallHeight:h,roofHeight:r,roof,facing=1,plaster:walls=plaster,yaw,
      jetty=false,stoneLower=false,gableFront=false,thatch=false,leanSide=0,chimneySide=0,dormer=false}) {
    const put=rotatedPlace(x,z,yaw);
    const base=ground(x,z);
    const stable=id==='stables', workshop=id==='workshop', cottage=id==='cottage', research=id==='research';
    const front=z+facing*d/2, bottom=base+.12;
    const plinth=Math.min(ground(x-w*.46,z-d*.44),ground(x+w*.46,z+d*.44),base)-.26;
    put(x,(bottom+plinth)/2,z,w+.11,bottom-plinth,d+.11,masonry[2]);

    const lowerH=jetty ? h*.48 : h;
    const upperH=jetty ? h-lowerH : 0;
    const upperW=jetty ? w+.12 : w;
    const upperD=jetty ? d+.1 : d;
    const eave=bottom+h;
    const lowerWallColor=stoneLower ? masonry[0] : workshop ? '#aca08b' : walls;

    // Ground storey body
    put(x,bottom+lowerH/2,z,w,lowerH,d,lowerWallColor);
    put(x,bottom+.065,z,w+.045,.1,d+.055,mortar);

    // Optional overhanging jettied medieval second storey (colombage).
    if (jetty) {
      put(x,bottom+lowerH,z,upperW+.02,.08,upperD+.02,timber,false);
      // Exposed oak floor joist corbels along the overhanging front edge.
      for (const frac of [-.38,-.13,.13,.38]) {
        put(x+frac*w,bottom+lowerH-.055,front+facing*.04,.065,.07,.09,darkOak,false);
      }
      put(x,bottom+lowerH+upperH/2,z,upperW,upperH,upperD,walls);
    }

    // Wall plate timber under the eaves
    put(x,eave-.038,z,upperW+.06,.08,upperD+.06,timber,false);

    // Main pitched roof (EXACTLY one 'gable' piece per house, preserving invariants).
    const eaveOver=cottage ? .16 : .24;
    const roofW=gableFront ? upperD+eaveOver : upperW+eaveOver;
    const roofD=gableFront ? upperW+eaveOver+.02 : upperD+eaveOver+.02;
    const roofYaw=gableFront ? Math.PI/2 : 0;
    put(x,eave+r/2,z,roofW,r,roofD,roof,true,roofYaw,'gable');
    if (thatch) {
      // Thick rounded thatch ridge cap & warm bundled eaves fascia.
      put(x,eave+r+.015,z,gableFront ? .11 : roofW+.02,.075,gableFront ? roofW+.02 : .11,'#8b6d3f',true);
      put(x,eave+.028,z,upperW+eaveOver-.02,.07,upperD+eaveOver-.02,roof,true);
    } else {
      put(x,eave+r+.012,z,gableFront ? .08 : roofW+.02,.05,gableFront ? roofW+.02 : .08,roof);
    }

    // Authentic medieval half-timber framing (corner posts, rails, and diagonal braces).
    const frameW=upperW, frameD=upperD;
    const winW=cottage ? Math.min(.22,frameW*.28) : .235;
    const paneW=cottage ? Math.min(.125,winW*.6) : .132;
    for (const side of [-1,1]) {
      const end=x+side*(frameW*.475);
      for (const face of [-1,1]) {
        put(end,bottom+h/2,z+face*(frameD/2+.015),.062,h,.058,timber,false);
        put(x,bottom+h*.52,z+face*(frameD/2+.014),frameW,.046,.042,timber,false);
      }
      // Subtle diagonal oak corner bracing on timber-framed stories.
      if ((!stoneLower || jetty) && frameW>=.64) {
        const braceY=jetty ? bottom+lowerH+upperH*.5 : bottom+h*.56;
        const braceH=jetty ? upperH*.74 : h*.58;
        put(x+side*(frameW*.35),braceY,front+facing*(frameD/2-d/2+.018),.044,braceH,.042,timber,false,[side*.48,.88,0]);
      }
      put(end,bottom+h*.54,z+frameD*.24,.05,h*.58,.05,timber,false,[0,.86,side*.51]);

      // Shuttered mullioned windows (glow warmly at night via 'pane').
      const wy=jetty ? bottom+lowerH+upperH*.54 : bottom+h*.66;
      if (!stable) {
        const wx=x+side*frameW*.29;
        const wFront=z+facing*(frameD/2);
        put(wx,wy,wFront+facing*.025,winW,.20,.056,timber,false);
        put(wx,wy,wFront+facing*.06,paneW,.132,.022,shade,false,0,'pane');
        put(wx,wy-.11,wFront+facing*.064,winW+.03,.038,.085,oak);
        if (cottage && frameW>=.66) {
          put(wx,wy+.04,z-facing*(frameD/2+.028),.14,.145,.05,timber,false);
          put(wx,wy+.04,z-facing*(frameD/2+.062),.082,.092,.024,shade,false,0,'pane');
        }
      }
      if (!cottage) put(end,bottom+h*.52,z,.05,.18,.22,shade,false);
    }

    // Gable-end loft shutter / timber hoist beam when gable faces the lane.
    if (gableFront) {
      put(x,eave+r*.42,front+facing*.03,.17,.19,.05,darkOak,false);
      put(x,eave+r*.72,front+facing*.08,.06,.06,.18,timber,false);
    }

    // Optional stone chimney stack on cottage/townhouse gable or rear slope.
    if (chimneySide) {
      const cx=x+chimneySide*(w*.38), cz=z-facing*(d*.22);
      const ch=h+r+.26;
      put(cx,bottom+ch/2,cz,.22,ch,.22,masonry[1]);
      put(cx,bottom+ch+.04,cz,.27,.07,.27,trim);
    }

    // Optional roof dormer (using 'lean', never a second 'gable'!).
    if (dormer && !gableFront) {
      const dy=eave+r*.45, dz=z+facing*(upperD*.22);
      put(x,dy,dz,.32,.26,.3,walls);
      put(x,dy+.15,dz+.02,.38,.12,.36,roof,true,facing>0 ? 0 : Math.PI,'lean');
      put(x,dy-.01,dz+facing*.16,.16,.15,.03,shade,false,0,'pane');
    }

    // Optional side lean-to annex (L-shaped artisan wing/woodshed tucked tightly inside footprint).
    if (leanSide && cottage) {
      const aw=.26, ah=h*.54, ad=d*.64;
      const ax=x+leanSide*(w/2+aw*.34), az=z-facing*(d*.14);
      put(ax,bottom+ah/2,az,aw,ah,ad,darkOak);
      put(ax+leanSide*.02,bottom+ah+.13,az,aw+.12,.26,ad+.12,roof,true,leanSide>0 ? -Math.PI/2 : Math.PI/2,'lean');
    }

    if (stable) {
      const bay=w/2.7;
      // Overhanging lean-to shelter along the front horse-stall aisle.
      put(x,bottom+h*.82,front+.26,w+.12,.24,.48,roof,true,0,'lean');
      for (const offset of [-.92*bay,.92*bay]) put(x+offset,bottom+h*.4,front+.44,.07,h*.8,.07,oak);
      for (const offset of [-.74*bay,0,.74*bay]) {
        put(x+offset,bottom+.38,front+.032,.6*bay,.77,.055,shade,false);
        put(x+offset,bottom+.18,front+.072,.52*bay,.33,.06,oak,false);
        put(x+offset,bottom+.35,front+.105,.57*bay,.07,.07,timber,false);
      }
      // Wooden watering trough & golden hay bale outside the stables.
      put(x-w*.32,bottom+.13,front+.35,.48,.22,.22,oak);
      put(x-w*.32,bottom+.21,front+.35,.4,.05,.15,'#578998',false);
      put(x+w*.34,bottom+.16,front+.34,.36,.28,.28,'#c8a052',true,0,'round');
    } else {
      const dw=cottage ? Math.min(.28,w*.36) : .46, dh=cottage ? Math.min(.46,h*.78) : .7;
      put(x,bottom+dh/2,front+facing*.026,dw+.07,dh+.04,.056,timber,false);
      put(x,bottom+dh/2,front+facing*.064,dw,dh,.056,oak,false);
      put(x+dw*.27,bottom+dh*.48,front+facing*.098,.035,.032,.022,'#c9a45f',false);
      put(x,bottom-.02,front+facing*.095,dw+.16,.11,.17,trim);
      if (id==='barracks') {
        put(x,eave-.16,front+.12,.28,.4,.052,banner,false);
        // Covered lean-to armory rack on one side of the barracks front.
        put(x-w*.3,bottom+.42,front+.22,.64,.16,.34,roof,true,0,'lean');
        for (const ox of [-.24,.24]) put(x-w*.3+ox,bottom+.2,front+.34,.055,.42,.055,timber);
        put(x+w*.36,bottom+.22,front+.18,.26,.38,.26,oak,'round');
      }
      if (workshop) {
        // Side lumber shed lean-to + workbench, anvil & stacked timber planks.
        put(x-w*.34,bottom+.46,front+.22,.62,.16,.36,roof,true,0,'lean');
        put(x-w*.34,bottom+.16,front+.22,.52,.18,.24,oak);
        put(x+w*.34,bottom+.34,front+.18,.42,.06,.34,oak);
        put(x+w*.34,bottom+.48,front+.18,.2,.23,.16,'#4d5054',false);
        put(x+w*.34,bottom+.17,front+.18,.32,.28,.24,timber);
      }
      if (research) {
        // Attached round scholar's study turret with tall conical slate spire!
        const tx=x+w*.46, tz=z-d*.14, th=h+r*.72;
        put(tx,bottom+th/2,tz,.72,th,.72,masonry[0],true,0,'round');
        put(tx,bottom+th+.02,tz,.8,.1,.8,trim,true,0,'round');
        put(tx,bottom+th+.46,tz,.96,.82,.96,'#45585e',true,0,'cone');
        put(tx,bottom+th+.92,tz,.05,.18,.05,'#dfc06c',false);
        put(tx,bottom+th-.26,tz+.36,.15,.26,.04,shade,false,0,'pane');
      }
    }
  }

  function church() {
    const {x,depth:front}=villagePoints.chapel, z=front-1, base=ground(x,z);
    // Dressed-stone nave + side buttresses + pitched slate roof.
    place(x,base+.48,z,1.14,1.46,2.14,masonry[2]);
    place(x,base+1.4,z,1.32,.66,2.24,'#4d585e',true,Math.PI/2,'gable');
    place(x,base+1.74,z,.08,.06,2.28,'#6c767a');
    for (const side of [-1,1]) for (const dz of [-.65,0,.65]) {
      place(x+side*.62,base+.42,z+dz,.16,.95,.18,masonry[1]);
      place(x+side*.63,base+.94,z+dz,.18,.12,.2,trim,true,side>0 ? -Math.PI/2 : Math.PI/2,'lean');
    }
    // Semicircular stone apse crowned with conical slate roof.
    place(x,base+.48,z-1.06,.92,1.32,.72,masonry[1],true,undefined,'round');
    place(x,base+1.34,z-1.06,1.02,.46,.82,'#4d585e',true,undefined,'cone');
    // Tall stone west bell tower with belfry lancets & tapered steeple.
    place(x,base+1.78,front,.88,3.12,.86,masonry[0]);
    place(x,base+2.56,front,1.0,.11,.96,trim);
    place(x,base+2.84,front+.44,.28,.38,.045,shade,false,0,'pane');
    place(x,base+2.84,front+.47,.055,.36,.035,mortar);
    place(x,base+3.42,front,1.06,.98,1.06,'#46555f',true,undefined,'cone');
    place(x,base+3.96,front,.042,.28,.042,oak,false);
    place(x,base+4.0,front,.21,.046,.046,oak,false);
    // Recessed stone portal arch + timber door.
    place(x,base+.52,front+.44,.48,.76,.08,trim);
    place(x,base+.46,front+.48,.32,.64,.06,timber,false);
    for (const depth of [.35,1.00,1.53]) {
      place(x+.58,base+.84,depth,.042,.38,.14,shade,false,0,'pane');
      place(x+.6,base+.63,depth,.12,.064,.24,trim);
    }
    // Weathered stone headstones in the churchyard.
    for (const [dx,dz] of [[-.92,-.80],[-1.02,-.21],[.92,-.88]]) {
      const y=ground(x+dx,z+dz);
      place(x+dx,y+.16,z+dz,.18,.38,.095,masonry[2]);
      place(x+dx,y+.32,z+dz,.084,.085,.095,trim);
    }
  }

  function well(x,z,yaw=0) {
    const put=rotatedPlace(x,z,yaw);
    const base=ground(x,z);
    put(x,base+.025,z,1.18,.05,1.18,paving[0],true,0,'round');
    put(x,base+.20,z,.87,.40,.87,masonry[2],true,undefined,'ring');
    put(x,base+.40,z,.94,.13,.94,trim,true,undefined,'ring');
    put(x,base+.10,z,.62,.045,.62,'#52696a',false,undefined,'round');
    for (const sign of [-1,1]) put(x+sign*.40,base+.60,z,.080,1.19,.082,oak);
    put(x,base+.68,z,.93,.079,.084,timber,false);
    put(x,base+.54,z,.027,.29,.029,'#b19b7e',false);
    put(x,base+1.16,z,1.04,.077,.79,oak);
    put(x,base+1.29,z,1.12,.29,.86,'#79614d',true,undefined,'gable');
  }

  function stall(x,z,cloth,yaw=0,goods) {
    const put=rotatedPlace(x,z,yaw);
    const base=ground(x,z);
    for (const i of [-1,1]) for (const j of [-1,1]) {
      put(x+i*.49,base+.46,z+j*.31,.062,.92,.063,oak);
    }
    put(x,base+.42,z+.093,1.06,.093,.51,oak);
    for (let i=0;i<5;i++) {
      const offset=x+(i-2)*.216;
      put(offset,base+.94,z,.22,.28,.84,i%2 ? '#d3c2a1' : cloth,false,undefined,'gable');
      const item=(height,w,h,d,color,shape)=>put(offset,base+height,z+.17,w,h,d,color,false,0,shape);
      switch (goods) {
        case 'apples': item(.54,.16,.15,.16,i%2 ? '#a9bd50' : '#c9472f','round'); break;
        case 'cheese': item(.53,.19,.13,.2,'#efc166','round'); break;
        case 'fish': item(.51,.105,.08,.28,'#9cb7be'); break;
        case 'cloth': item(.54,.17,.15,.28,i%2 ? '#395876' : '#a05978'); break;
        case 'tools':
          item(.5,.04,.05,.33,oak);
          item(.54,.14,.08,.07,'#555967');
          break;
        case 'flowers':
          item(.55,.14,.17,.17,'#64814a','foliage');
          item(.66,.13,.1,.13,i%2 ? '#f0ce62' : '#bb6c92','round');
          break;
        default: item(.513,.128,.10,.14,i%2 ? '#b98556' : '#858455','round');
      }
    }
  }

  function beds(x,z,paired=false) {
    if (!paired) greens.push([x,z,1.26,1.36]);
    const base=ground(x,z);
    place(x,base+.052,z,.84,.14,.96,oak);
    place(x,base+.118,z,.74,.027,.86,'#6a533e',false);
    for (const offset of [-.18,.18]) for (let i=0;i<4;i++) {
      place(x+offset,base+.17,z+(i-1.5)*.212,.17,.14,.17,
        i%2 ? '#657d4b' : '#7b9157',true,i*.8,'foliage');
    }
  }

  function outerWall() {
    for (const [i,[x,z]] of perimeter.entries()) {
      if (i) curtain(perimeter[i-1],[x,z],i,1.55);
      if (!i || i===perimeter.length-1) continue;
      const roofed=i%3===1, y=ground(x,z);
      tower(x,z,1.32,2.52,y,true,roofed);
      if (roofed) place(x,y+1.82,z+.68,.36,.88,.055,banner,false);
    }
    gatehouse(0,cityGate,1.6,3.05,banner,true);
  }

  const random=villageRandom(layout.seed^0x985ca0d5);
  const leafPalette=leafPalettes[(layout.seed>>>0)%leafPalettes.length];
  const dominantTile=tileRoofs[(layout.seed>>>0)%tileRoofs.length];
  const localUrbanRoofs=[...tileRoofs,dominantTile,dominantTile,...slateRoofs];
  const localOuterRoofs=[...tileRoofs,...shingleRoofs,...thatchRoofs.slice(0,2),...slateRoofs.slice(0,2)];

  function slenderTree(x,z,h,lawn=true) {
    if (lawn) greens.push([x,z,1.05,1.05]);
    const y=ground(x,z);
    place(x,y+.32,z,.14,.64,.14,timber);
    place(x,y+h*.52,z,.64,h*.54,.64,leafPalette[3],true,.4,'foliage');
    place(x,y+h*.82,z,.48,h*.44,.48,leafPalette[1],true,1.2,'cone');
  }

  function grove(x,z) {
    greens.push([x,z,2.52,2.38]);
    const y=ground(x,z);
    for (const side of [-1,1]) {
      const u=x+side*.52, v=z+side*.36;
      if (random()<.28) {
        slenderTree(u,v,1.55+random()*.85,false);
        continue;
      }
      const h=1.08+random()*.64;
      place(u,y+h*.44,v,.16,h*.88,.16,timber);
      foliageCrown(place,u,y+h,v,.86+random()*.28,leafPalette,random()<.25);
    }
  }

  function yardProp(x,z,yaw=0) {
    const put=rotatedPlace(x,z,yaw);
    const y=ground(x,z);
    const roll=random();
    if (roll<.32) {
      // Stacked medieval firewood rack under a tiny lean-to or open pile.
      for (let i=0;i<3;i++) put(x,y+.08+i*.09,z+(i%2-.5)*.05,.62,.1,.32,i%2 ? oak : darkOak,true,0,'round');
      put(x-.32,y+.22,z,.06,.44,.06,timber);
      put(x+.32,y+.22,z,.06,.44,.06,timber);
    } else if (roll<.62) {
      // Golden thatched hayrick / medieval haystack on timber base.
      put(x,y+.05,z,.76,.1,.76,oak,true,0,'round');
      put(x,y+.36,z,.72,.58,.72,'#c6a158',true,0,'dome');
      put(x,y+.5,z,.06,.75,.06,timber,false);
    } else if (roll<.84) {
      // Low dry-stone backyard garden wall + leafy bush.
      put(x,y+.18,z,.95,.36,.2,masonry[2],true);
      put(x,y+.38,z,.98,.06,.24,trim,true);
      put(x+.18,y+.28,z-.28,.44,.4,.44,leafPalette[1],true,.6,'foliage');
    } else {
      // Medieval stone wayside cross / village shrine.
      put(x,y+.09,z,.54,.18,.54,masonry[2],true);
      put(x,y+.22,z,.34,.12,.34,trim,true);
      put(x,y+.54,z,.12,.56,.12,masonry[0],true);
      put(x,y+.66,z,.36,.09,.1,masonry[0],true);
    }
  }

  function annexWing(put,x,z,w,d,bottom,h,rH,walls,roof,shape='hip',roofYaw=0,stoneBase=false) {
    put(x,bottom-.08,z,w+.06,.24,d+.06,masonry[2],true,0);
    put(x,bottom+h/2,z,w,h,d,stoneBase ? masonry[0] : walls,true,0);
    put(x,bottom+h-.03,z,w+.04,.065,d+.04,timber,false,0);
    for (const sx of [-1,1]) for (const sz of [-1,1]) {
      put(x+sx*(w*.46),bottom+h/2,z+sz*(d*.46),.052,h,.052,timber,false,0);
    }
    const rw=Math.abs(roofYaw)>.5 && Math.abs(roofYaw)<2.5 ? d+.12 : w+.12;
    const rd=Math.abs(roofYaw)>.5 && Math.abs(roofYaw)<2.5 ? w+.12 : d+.12;
    put(x,bottom+h+rH/2,z,rw,rH,rd,roof,true,roofYaw,shape);
    put(x,bottom+h*.56,z+d/2+.02,.14,.14,.025,shade,false,0,'pane');
  }

  function residence(home) {
    // Style depends on the original house, never its position in a
    // shortened array. Adjacent roofs stay identical after construction.
    const {style,box,outer,attached}=home;
    const prev=place;
    place=(x,y,z,w,h,d,color,snow,angle,shape)=>emit(x,y,z,w,h,d,color,snow,angle,shape,home);
    const fullW=2*box.w, fullD=2*box.d;
    const bw=attached ? Math.max(.56,fullW-.02) : Math.max(.52,fullW-.1);
    const bd=Math.max(.48,fullD-.12);
    const put=rotatedPlace(home.x,home.depth,home.yaw);
    const base=ground(home.x,home.depth), bottom=base+.12;

    if (level===1) {
      // Level 1 (Camp): low rustic timber-and-thatch pioneer huts & camp shelters.
      const thatchColor=thatchRoofs[style%thatchRoofs.length];
      house('cottage',{...home,width:bw,length:bd,
        wallHeight:.42+(style%4)*.035,roofHeight:.36+(style%3)*.04,
        roof:thatchColor,plaster:facades[(style>>5)%3],thatch:true});
      place=prev;
      return;
    }

    const pickRoof=(isThatch,shift=0)=>{
      const pool=isThatch ? thatchRoofs
        : level===3 ? [...shingleRoofs,...tileRoofs.slice(0,2)]
        : outer ? localOuterRoofs : localUrbanRoofs;
      return pool[((style>>2)+shift)%pool.length];
    };
    const walls=facades[(style>>5)%facades.length];
    const altWalls=facades[((style>>5)+2)%facades.length];
    const flip=(style>>8)%2 ? 1 : -1;
    const isOuterRural=outer && Math.hypot(home.x,home.depth)>15.5;
    const mode=style%10;

    // 1. Grand Courtyard Burgher House with attached round stone stair turret (Tourelle d'escalier).
    if (level>=4 && fullW>=1.06 && fullD>=.94 && mode<3) {
      const mainD=bd*.66, wingD=bd-mainD;
      const frontZ=home.depth+bd/2-mainD/2;
      const rearZ=home.depth-bd/2+wingD/2;
      const roof=pickRoof(false);
      const h=.82+(style%4)*.045, rH=.42+((style>>3)%3)*.04;
      const [fx,fz]=lotPosition(home,0,frontZ-home.depth);
      house('cottage',{...home,x:fx,depth:fz,width:bw,length:mainD,wallHeight:h,roofHeight:rH,
        roof,plaster:walls,jetty:true,stoneLower:true,chimneySide:flip,dormer:bw>=.82});
      // Attached round stone stair turret in the rear corner + rear courtyard wing.
      const tx=home.x+flip*(bw*.31), tz=rearZ+.04, th=h+rH*.58;
      put(tx,bottom+th/2,tz,.42,th,.42,masonry[0],true,0,'round');
      put(tx,bottom+th+.02,tz,.48,.07,.48,trim,true,0,'round');
      put(tx,bottom+th+.28,tz,.56,.46,.56,'#475866',true,0,'cone');
      put(tx,bottom+th-.22,tz+.21,.09,.16,.03,shade,false,0,'pane');
      annexWing(put,home.x-flip*(bw*.22),rearZ,bw*.48,Math.max(.32,wingD+.04),bottom,h*.62,.24,altWalls,pickRoof(false,1),'hip',0,true);
      place=prev;
      return;
    }

    // 2. Split-Level Double Burgage (Maison jumelée: two joined volumes of different height & color).
    if (level>=3 && fullW>=1.04 && mode>=3 && mode<6) {
      const wA=bw*.56, wB=bw-wA+.02;
      const xA=home.x-flip*(bw/2-wA/2), xB=home.x+flip*(bw/2-wB/2);
      const hA=.72+(style%4)*.05, hB=.52+((style>>2)%3)*.04;
      const rA=.42+((style>>3)%3)*.03, rB=.30+((style>>4)%3)*.03;
      const roofA=pickRoof(level===2), roofB=pickRoof(level===2,2);
      const [ax,az]=lotPosition(home,xA-home.x,0);
      house('cottage',{...home,x:ax,depth:az,width:wA,length:bd,wallHeight:hA,roofHeight:rA,
        roof:roofA,plaster:walls,jetty:level>=4,gableFront:(style>>9)%2===0,chimneySide:-flip});
      // Second joined sub-house with its own lower hipped roof, door & color.
      const subD=bd*.86, subZ=home.depth+(bd-subD)/2;
      annexWing(put,xB,subZ,wB,subD,bottom,hB,rB,altWalls,roofB,'hip',0,level>=4 && (style>>10)%2===0);
      put(xB,bottom+.21,subZ+subD/2+.02,.18,.38,.05,oak,false);
      place=prev;
      return;
    }

    // 3. L-Shaped Cross-Wing Artisan Compound (main front hall + perpendicular rear cross-wing).
    if (level>=2 && fullW>=.96 && fullD>=.86 && mode>=6 && mode<9) {
      const frontD=bd*.58, wingD=bd-frontD+.04;
      const frontZ=home.depth+bd/2-frontD/2;
      const rearZ=home.depth-bd/2+wingD/2;
      const isThatch=level===2 || (isOuterRural && (style>>9)%2===0);
      const roof=pickRoof(isThatch);
      const h=.64+(style%4)*.05, rH=.38+((style>>3)%3)*.04;
      const [fx,fz]=lotPosition(home,0,frontZ-home.depth);
      house('cottage',{...home,x:fx,depth:fz,width:bw,length:frontD,wallHeight:h,roofHeight:rH,
        roof,plaster:walls,jetty:level>=4 && (style>>10)%2===0,thatch:isThatch,chimneySide:-flip});
      // Perpendicular rear cross-wing forming an L-shaped private work yard.
      const wingW=bw*.48, wx=home.x+flip*(bw/2-wingW/2);
      annexWing(put,wx,rearZ,wingW,Math.max(.34,wingD),bottom,h*.82,.3,altWalls,roof,'hip',Math.PI/2,false);
      // Courtyard firewood stack tucked inside the open corner of the L.
      put(home.x-flip*(bw*.24),bottom+.1,rearZ,.28,.18,.22,oak,true,0,'round');
      place=prev;
      return;
    }

    // 4. Tall Narrow Deep Burgage Townhouse + Rear Kitchen Extension (pignon sur rue + burgage tail).
    if (level>=3 && fullW<.94 && fullD>=.94) {
      const frontD=bd*.68, tailD=bd-frontD+.03;
      const frontZ=home.depth+bd/2-frontD/2;
      const rearZ=home.depth-bd/2+tailD/2;
      const roof=pickRoof(false);
      const h=.78+(style%5)*.045, rH=.46+((style>>3)%3)*.04;
      const [fx,fz]=lotPosition(home,0,frontZ-home.depth);
      house('cottage',{...home,x:fx,depth:fz,width:bw,length:frontD,wallHeight:h,roofHeight:rH,
        roof,plaster:walls,jetty:true,gableFront:true,stoneLower:level>=4 && (style>>7)%2===0,chimneySide:flip});
      annexWing(put,home.x,rearZ,bw*.84,Math.max(.3,tailD),bottom,h*.54,.24,altWalls,pickRoof(false,1),'lean',Math.PI,false);
      place=prev;
      return;
    }

    // 5. Broad Rural Longhouse with Side Lean-To Woodshed (Longère).
    if (fullW>=1.02 && fullD<.9) {
      const mainW=bw*.74, shedW=bw-mainW+.02;
      const mainX=home.x-flip*(bw/2-mainW/2), shedX=home.x+flip*(bw/2-shedW/2);
      const isThatch=level<=3 || isOuterRural;
      const roof=pickRoof(isThatch);
      const h=.52+(style%4)*.04, rH=.38+((style>>3)%3)*.035;
      const [mx,mz]=lotPosition(home,mainX-home.x,0);
      house('cottage',{...home,x:mx,depth:mz,width:mainW,length:bd,wallHeight:h,roofHeight:rH,
        roof,plaster:walls,thatch:isThatch,chimneySide:-flip});
      put(shedX,bottom+h*.34,home.depth,shedW,h*.64,bd*.84,darkOak,true);
      put(shedX,bottom+h*.66+.1,home.depth,shedW+.08,.22,bd*.9,roof,true,flip>0 ? -Math.PI/2 : Math.PI/2,'lean');
      place=prev;
      return;
    }

    // 6 & 7. Classic Attached Half-Timbered Rowhouse (Colombage) or Humble Peasant Cottage.
    const small=fullW<.78 && fullD<.82;
    const archetype=level===2 || small ? 2
      : level===3 ? [2,1,0,2,0][style%5]
      : isOuterRural ? [2,1,0,4,2][style%5]
      : [0,1,4,0,2][style%5];
    const isThatch=level===2 || (level===3 && archetype===2) || (outer && archetype===2 && (style>>9)%2===0);
    const roof=pickRoof(isThatch);
    const gableFront=archetype===1;
    const jetty=(archetype===0 || archetype===4) && level>=3 && !small;
    const stoneLower=archetype===4 && level>=4;
    const chimneySide=level>=2 && (!small || (style>>10)%2===0) ? flip : 0;
    const dormer=archetype===4 && level>=4 && bw>=.76;
    const baseH=small ? .44 : archetype===2 ? .50 : archetype===0 || archetype===4 ? .72 : .62;
    const wallHeight=baseH+(style%5)*.045+(level>=4 && !outer ? .05 : 0);
    const roofHeight=(gableFront ? .44 : .36)+((style>>3)%4)*.04;

    house('cottage',{...home,width:bw,length:bd,wallHeight,roofHeight,roof,plaster:walls,
      jetty,stoneLower,gableFront,thatch:isThatch,chimneySide,dormer});
    place=prev;
  }

  function wardVenue(id,lot) {
    const {x,depth:z,yaw}=lot, base=ground(x,z);
    // Local +z faces the street. Leave the middle of the apron clear for visitors.
    function part(dx,y,dz,w,h,d,color,shape,snowy=true) {
      const [px,pz]=lotPosition(lot,dx,dz);
      place(px,base+y,pz,w,h,d,color,snowy,yaw,shape);
    }
    function shop(roof,h=1.06,w=1.94,walls='#dcc8a5',extra={}) {
      const [cx,cz]=lotPosition(lot,0,-.46);
      house(id,{x:cx,depth:cz,width:w,length:1.2,yaw,roof,plaster:walls,wallHeight:h,roofHeight:.54,...extra});
    }
    function seat(dx,dz) {
      for (const side of [-1,1]) part(dx+side*.26,.13,dz,.08,.26,.25,timber);
      part(dx,.27,dz,.76,.08,.27,oak);
      part(dx,.42,dz-.11,.76,.22,.07,oak);
    }
    function counter(color) {
      part(.76,.21,.6,.72,.42,.4,oak);
      for (let i=0;i<5;i++) {
        const cloth=i%2 ? '#f2dda7' : color, dx=.76+(i-2)*.19;
        part(dx,1.02,.52,.19,.075,.82,cloth,undefined,false);
        part(dx,.94,.92,.19,.16,.05,cloth,undefined,false);
      }
    }
    function tree(dx,dz,size,fruit=false) {
      part(dx,.5*size,dz,.18*size,1.0*size,.18*size,timber);
      const put=(px,py,pz,w,h,d,color,snow,angle,shape)=>part(px,py,pz,w,h,d,color,shape,snow);
      foliageCrown(put,dx,1.06*size,dz,.95*size,leafPalette,fruit);
    }
    function clothesline(dx,color) {
      for (const dz of [.32,1.1]) part(dx,.53,dz,.055,1.06,.055,oak);
      part(dx,1.03,.71,.04,.04,.85,timber);
      for (let i=0;i<3;i++) {
        part(dx,.8,.46+i*.25,.09,i===1 ? .57 : .46,.22,i===1 ? '#ecdcbf' : color);
      }
    }

    if (id==='green' || id==='orchard') {
      greens.push([x,z,2.46,2.43,yaw]);
      if (level<5) part(0,.01,0,2.46,.045,2.43,'#7e9154');
    }
    part(0,.025,.81,.56,.05,1.02,trim);
    switch (id) {
      case 'inn':
        shop('#954331',1.52,2.2,'#decba7',{jetty:true,stoneLower:true,chimneySide:-1});
        for (const dz of [.42,.97]) seat(.72,dz);
        part(.72,.37,.69,.88,.11,.3,oak);
        for (const dx of [-.92,-.53]) {
          part(dx,.27,.54,.35,.54,.35,oak,'round');
          for (const y of [.12,.4]) part(dx,y,.54,.37,.05,.37,shade,'ring');
        }
        break;
      case 'granary':
        shop('#aa7442',1.18,2.24,'#b48a5c',{stoneLower:true});
        part(0,.55,.2,.77,.91,.08,timber);
        for (const dx of [-.85,-.56,.56,.85]) {
          part(dx,.26,.65,.29,.49,.39,'#d7b879','round');
          part(dx,.54,.65,.16,.1,.18,'#b59259','round');
        }
        for (const y of [.35,.77]) part(0,y,.25,.78,.08,.05,oak);
        break;
      case 'bakery':
        shop('#b95836',1.06,1.96,'#decba7',{chimneySide:-1});
        counter('#b54f30');
        for (const dx of [.52,.75,.98]) part(dx,.5,.61,.18,.15,.32,'#efb957','round',false);
        // Domed medieval brick bake-oven.
        part(-.77,.28,.63,.78,.56,.74,'#a86348','round');
        part(-.77,.72,.63,.76,.4,.74,'#b9734f','dome');
        part(-.77,.32,.99,.42,.32,.06,shade);
        part(-.77,.26,1.03,.32,.13,.04,'#ff9945',undefined,false);
        break;
      case 'green':
        tree(0,-.48,1.35);
        for (const dx of [-.77,.77]) seat(dx,.42);
        part(-.79,.52,1,.08,1,.08,timber);
        part(-.79,.84,1,.73,.47,.09,oak);
        for (const dx of [-.95,-.66]) part(dx,.85,1.06,.2,.29,.03,'#ecdcbf');
        break;
      case 'washhouse':
        for (const dx of [-.92,.92]) for (const dz of [-.95,.06]) part(dx,.55,dz,.09,1.1,.09,oak);
        part(0,1.27,-.45,2.32,.48,1.46,'#567080','gable');
        for (const dx of [-.54,.54]) {
          part(dx,.24,-.43,.95,.48,.92,masonry[0],'ring');
          part(dx,.36,-.43,.74,.05,.72,'#5993a3','round',false);
        }
        clothesline(.97,'#f3edcd');
        seat(-.73,.62);
        break;
      case 'doctor':
        shop('#3d6f66',1.2,1.96,'#e1d2b6',{jetty:true});
        seat(-.77,.61);
        part(.83,.69,.69,.085,1.38,.085,timber);
        part(.83,1.19,.72,.66,.65,.09,'#f6ead3');
        part(.83,1.19,.78,.44,.14,.04,'#31715d');
        part(.83,1.19,.78,.14,.44,.04,'#31715d');
        break;
      case 'apothecary':
        shop('#516645',1.06,1.94,'#d9c5a2',{gableFront:true});
        counter('#5b875a');
        greens.push([...lotPosition(lot,-.75,.66),1.02,1.05,yaw]);
        for (const dx of [.53,.75,.97]) part(dx,.55,.6,.17,.26,.17,'#528a7c','round');
        part(-.75,.12,.66,.78,.24,.8,oak);
        for (const dx of [-.96,-.73,-.5]) for (const dz of [.4,.65,.9]) {
          part(dx,.32,dz,.22,.26,.22,'#6b8549','foliage');
          part(dx,.47,dz,.13,.14,.12,dz===.65 ? '#fff1bb' : '#aa86bf','round');
        }
        break;
      case 'school':
        shop('#516378',1.12,2.2,'#dcc8a5',{stoneLower:true});
        part(0,1.86,-.46,.59,.62,.59,oak);
        part(0,1.95,-.15,.42,.38,.04,shade);
        part(0,1.91,-.1,.24,.22,.17,'#dca55b','round');
        part(0,2.42,-.46,.82,.64,.82,'#425a70','cone');
        for (const dx of [-.77,.77]) seat(dx,.65);
        break;
      case 'orchard':
        tree(-.62,-.69,1,true);
        tree(.62,-.56,1.04,true);
        tree(-.71,.55,.86,true);
        part(.75,.16,.65,.69,.32,.5,oak);
        for (const dx of [.53,.75,.97]) part(dx,.36,.65,.2,.15,.23,'#c1492a','round');
        break;
      case 'smithy':
        shop('#485260',1.02,2.08,'#9c907d',{stoneLower:true,chimneySide:-1});
        part(-.8,.29,.64,.7,.58,.68,mortar);
        part(-.8,.6,.64,.58,.06,.52,'#f78835',undefined,false);
        part(.68,.21,.6,.43,.42,.41,timber);
        part(.68,.51,.6,.24,.2,.23,'#444748');
        part(.68,.64,.6,.64,.1,.28,'#363e42');
        break;
      case 'weaver':
        shop('#8c4f45',1.18,1.96,'#decba8',{jetty:true});
        clothesline(-.86,'#327e96');
        counter('#974e75');
        for (const [i,color] of ['#337e99','#c88a44','#9a506d'].entries()) {
          part(.75,.49+i*.095,.6,.63,.1,.33,color);
        }
        break;
      case 'pottery':
        shop('#9e5a39',.96,1.94,'#d2ba95',{chimneySide:-1});
        // Domed medieval pottery kiln.
        part(-.76,.38,.64,.79,.76,.79,'#a45939','round');
        part(-.76,.96,.64,.78,.42,.78,'#bb7246','dome');
        part(-.76,.31,1,.39,.39,.11,shade);
        for (const dx of [.59,1]) for (const dz of [.47,.91]) {
          part(dx,.2,dz,.33,.36,.33,'#bd704e','round');
          part(dx,.4,dz,.23,.11,.23,'#de9662','ring');
        }
        break;
    }
  }

  function outerWards() {
    outerWall();
    const {occupied,vacant}=villagePlots(layout);
    const built=Object.entries(locations).map(([id,pose])=>buildingBox(id,pose,.08));
    for (const {from,to,width,paved} of streets) pave(from,to,width,paved ? cobbles : paving);
    pave([0,cityGate],[.7,22.2],1.85,dirt,1.15);

    for (const [id,lot] of Object.entries(lots)) {
      if (locations.well && wardWells.includes(id)) well(lot.x,lot.depth,lot.yaw);
      if (locations.market && wardStalls[id]) stall(lot.x,lot.depth,lot.cloth,lot.yaw,lot.goods);
    }
    // Gardens, orchards, hayricks and backyard walls remain in their seeded
    // gaps inside each city block. A new roof clears only what sits beneath it.
    for (let i=0;i<1400;i++) {
      const x=(random()-.5)*46, z=(random()-.5)*34;
      const large=i<140, site=large ? plot(x,z,2.65,2.5) : plot(x,z,1.27,1.37);
      if (!vacant(site)) continue;
      occupied.push(site);
      const prev=place, count=greens.length;
      const covered=built.some(box=>overlaps(site,box));
      if (covered) place=()=>{};
      if (large) grove(x,z);
      else {
        const roll=random();
        if (roll<.34) beds(x,z);
        else if (roll<.66) slenderTree(x,z,1.2+random()*1.45);
        else yardProp(x,z,random()*Math.PI*2);
      }
      if (covered) greens.length=count;
      place=prev;
    }
  }

  function innerYards() {
    // Organic medieval greenery, garden beds, fruit trees, firewood and yard walls
    // behind inner village houses so the core feels lived-in instead of bare ground.
    if (level<2) return;
    const taken=[...layout.infrastructure];
    for (const home of layout.houses) if (!home.outer) taken.push(plot(home.x,home.depth,home.box.w*2+.16,home.box.d*2+.16,home.yaw));
    const built=Object.entries(locations).map(([id,pose])=>buildingBox(id,pose,.12));
    for (let i=0;i<180;i++) {
      const x=(random()-.5)*15.4, z=-1.1+(random()-.5)*13.6;
      if (!pointInPolygon(innerWall,x,z) || polygonEdgeDistance(innerWall,x,z)<.88) continue;
      if (Math.hypot(x,z-4.3)<1.45) continue;
      const site=plot(x,z,1.12,1.12);
      if (taken.some(other=>overlaps(site,other))) continue;
      taken.push(site);
      const prev=place, count=greens.length;
      const covered=built.some(box=>overlaps(site,box));
      if (covered) place=()=>{};
      const roll=random();
      if (roll<.32) beds(x,z);
      else if (roll<.56) {
        const y=ground(x,z), h=.95+random()*.45;
        place(x,y+h*.44,z,.14,h*.88,.14,timber);
        foliageCrown(place,x,y+h,z,.72+random()*.22,leafPalette,random()<.35);
      } else if (roll<.74) slenderTree(x,z,1.1+random()*.8);
      else yardProp(x,z,random()*Math.PI*2);
      if (covered) greens.length=count;
      place=prev;
    }
  }

  function tent(id,{x,depth:z,width:w,length:d,height,yaw}) {
    const put=rotatedPlace(x,z,yaw);
    const y=ground(x,z), h=height-.22, front=z+d/2;
    const canvas=id==='castle' ? '#f0d79d' : '#dab47c';
    const band={castle:banner,archery:'#ad6042',barracks:'#517789',stables:'#976445'}[id]??'#87674b';
    // The wedge runs front to back. Reinforced canvas bands wrap both slopes.
    put(x,y+h/2,z,d,h,w,canvas,true,Math.PI/2,'gable');
    for (const sign of [-1,1]) {
      put(x,y+h/2,z+sign*d*.37,.14,h+.028,w+.045,band,false,Math.PI/2,'gable');
      for (const end of [-1,1]) {
        const u=x+sign*(w/2+.10), v=z+end*d*.38;
        put(u,y+.105,v,.075,.22,.075,timber);
      }
    }
    put(x,y+h*.34,front+.02,.05,h*.68,w*.52,band,false,Math.PI/2,'gable');
    put(x,y+h*.3,front+.052,.055,h*.60,w*.41,'#382923',false,Math.PI/2,'gable');
    put(x,y+h,z,.075,.073,d+.27,oak);
    put(x,y+h*.5,z-d/2-.022,.061,h,.056,oak);
    put(x,y+.034,front+.24,w*.39,.045,.41,band,false);
    if (id==='castle') {
      put(x,y+h+.21,z,.05,.55,.05,oak);
      put(x+.27,y+h+.34,z,.54,.245,.04,banner,false);
      put(x+.27,y+h+.34,z,.075,.245,.049,'#fff0c7',false);
    }
  }

  function hearth() {
    const {x,depth:z}=campfire, y=ground(x,z);
    place(x,y+.012,z,2.38,.038,2.12,'#977854',true,0,'round');
    place(x,y+.052,z,1.08,.06,1.08,'#453831',false,0,'round');
    for (let i=0;i<11;i++) {
      const a=i*Math.PI*2/11;
      place(x+.51*Math.cos(a),y+.116,z+.51*Math.sin(a),.22,.19+.045*(i%2),.27,masonry[i%5],false,a,'round');
    }
    for (const sign of [-1,1]) {
      place(x,y+.15,z+sign*.115,.71,.13,.14,timber,false,sign*.46);
      place(x-.96,y+.145,z+sign*.42,.23,.25,.71,oak,true,-sign*.38);
    }
    torches.push({...campfire,campfire:true});
  }

  function building(id,pose) {
    const {x,depth:z,yaw}=pose;
    const site={...models[id],...pose};
    if (level===1 || level===2 && ['workshop','research'].includes(id)) {
      tent(id,site);
      return;
    }
    if (id==='castle' && level>=4 || id==='chapel') {
      const castle=id==='castle';
      const source=castle ? villageBuildings.castle : villagePoints.chapel;
      const scale=castle ? keepScale : 1, base=ground(x,z);
      const draw=rotatedPlace(x,z,yaw);
      // These landmarks are assemblies of towers and terraces. Transform
      // every part around a single ground pivot, including the front steps.
      const prev=place, floor=ground;
      ground=()=>0;
      place=(u,y,v,w,h,d,color,snow,angle,shape)=>draw(x+(u-source.x)*scale,base+y*scale,
        z+(v-source.depth+(castle ? 0 : .95))*scale,w*scale,h*scale,d*scale,color,snow,angle,shape);
      if (castle) keep();
      else church();
      place=prev;
      ground=floor;
    } else if (villageBuildings[id]) {
      const extras={
        thatch:level===2,
        jetty:level>=3 && (id==='castle' || id==='barracks'),
        stoneLower:level>=3 && (id==='castle' || id==='workshop' || id==='barracks'),
        chimneySide:id==='workshop' || id==='archery' ? 1 : id==='castle' && level===3 ? -1 : 0
      };
      house(id,{...site,...extras});
      const draw=rotatedPlace(x,z,yaw), base=ground(x,z);
      if (id==='castle' && level===2) {
        // Saxon/Norman longhouse ridge smoke-louvre & timber porch.
        draw(x,base+2.05,z,.68,.38,.56,'#8d6c3d',true,0,'hip');
        draw(x,base+.78,z+site.length/2+.16,.84,.22,.36,'#b38b49',true,0,'lean');
      }
      if (id==='castle' && level===3) {
        // Medieval guildhall belfry turret with conical slate spire & covered porch.
        draw(x,base+2.56,z,.96,1.1,.96,oak);
        draw(x,base+2.88,z+.49,.72,.22,.04,shade,false,0,'pane');
        draw(x,base+3.52,z,1.34,.96,1.34,site.roof,true,0,'cone');
        draw(x,base+4.06,z,.07,.28,.07,'#e1ba64');
        draw(x,base+.92,z+site.length/2+.18,.96,.24,.42,site.roof,true,0,'lean');
      }
      if (id==='archery') {
        const front=z+site.length/2+.14;
        draw(x-.56,base+.52,front,.34,.34,.08,'#e6c087',true,0,'target');
        draw(x-.56,base+.52,front+.05,.18,.18,.036,'#905944',false,0,'target');
        // Wooden tripod legs behind the archery target.
        for (const s of [-1,1]) draw(x-.56+s*.12,base+.22,front-.04,.045,.44,.045,timber,false,[s*.24,.97,0]);
      }
    } else if (id==='market') stall(x,z,'#9b6150',yaw);
    else if (id==='well') well(x,z,yaw);
    else if (id==='gardens') {
      greens.push([x,z,1.95,1.45,yaw]);
      const prev=place;
      place=rotatedPlace(x,z,yaw);
      for (const side of [-1,1]) beds(x+side*.45,z-side*.13,true);
      place=prev;
    } else if (wardPoints[id]) {
      const prev=place, floor=ground, base=ground(x,z);
      ground=()=>base;
      place=(u,y,v,w,h,d,...rest)=>prev(x+(u-x)*shopScale,base+(y-base)*shopScale,
        z+(v-z)*shopScale,w*shopScale,h*shopScale,d*shopScale,...rest);
      const start=greens.length;
      wardVenue(id,site);
      place=prev;
      ground=floor;
      for (let i=start;i<greens.length;i++) {
        const [u,v,w,d]=greens[i];
        greens[i]=[x+(u-x)*shopScale,z+(v-z)*shopScale,w*shopScale,d*shopScale,yaw];
      }
      torch(...lotPosition(pose,id==='green' ? .95 : -.95,.94));
    }
  }

  if (previewId) {
    building(previewId,{x:0,depth:0,yaw:0});
    return;
  }
  if (level<=2) hearth();
  if (level===5) outerWards();
  if (level>=4) {
    innerWall.slice(0,-1).forEach((start,i)=>curtain(start,innerWall[i+1],i,1.05));
    for (const [idx,i] of innerTowers.entries()) {
      tower(...innerWall[i],1.1,1.72,undefined,true,idx%2===1);
    }
    gatehouse(0,gate,1.38,2.32,banner,level>=4);
  }
  if (level>=3) for (const side of [-1,1]) torch(side*.86,5.22);
  for (const lane of layout.paths) {
    for (let i=1;i<lane.length;i++) pave(lane[i-1],lane[i],level>=4 ? .6 : .48,level>=4 ? cobbles : dirt);
  }
  innerYards();
  for (const home of layout.remainingHouses) residence(home);
  for (const [id,pose] of Object.entries(locations)) building(id,pose);

  // Build organic cobbled medieval squares (gate courts & crossroads) instead
  // of flooding the entire city interior with flat stone pavement.
  const plazas=[];
  if (level>=4) {
    const innerCross=layout.innerNodes?.lowerCross??[0,2.2];
    const square=(cx,cz,rx,rz)=>{
      const pts=[];
      for (let i=0;i<8;i++) {
        const a=i*Math.PI/4+.2;
        const w=.88+.2*Math.sin(i*2.3+cx+cz);
        pts.push([cx+Math.cos(a)*rx*w,cz+Math.sin(a)*rz*w]);
      }
      return pts;
    };
    plazas.push(square(0,gate-.55,1.65,1.15));
    plazas.push(square(innerCross[0],innerCross[1],1.25,1.05));
  }
  if (level===5 && layout.plazas) plazas.push(...layout.plazas);
  const boundary=level===5 ? perimeter : level===4 ? innerWall : null;
  return {perimeter:boundary,greens,torches,plazas};
}
