import {KEEP_FLAG_HEIGHT,villageBuildings,villagePoints} from './village-map.js?v=houses2';
import {campfire,buildingBox,shopScale} from './village-placement.js?v=houses2';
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
const campEdge=[[-5,-2],[-3.6,-6.4],[0,-6.9],[3.6,-6.4],[4.6,-1],[4.7,2.2],[-3,3.8],[-4.8,2.7]];
const hamletEdge=[[-7.2,-2],[-5.7,-6.4],[0,-7.4],[5.7,-6.4],[7.2,-3.5],[7.2,2],[3,4],[-3,4],[-7.2,.3]];
const villageEdge=[...hamletEdge.slice(0,4),[7.7,-3.5],[7.7,2],[6.6,5.6],[4.9,7],[-5,7.2],[-7.4,4.4],[-7.7,0]];

export function outsideVillage({level,hand,perimeter,citadel,locations,remainingHouses},x,z,padding) {
  if (Math.max(Math.abs(x),Math.abs(z))>(level===5 ? 25 : 10)+padding) return true;
  if (level<4) {
    for (const h of remainingHouses) {
      if (Math.hypot(x-h.x,z-h.depth)<Math.max(h.box.w,h.box.d)+.18+padding) return false;
    }
    for (const [id,pose] of Object.entries(locations)) {
      const box=id==='castle'
        ? plot(pose.x,pose.depth,(pose.width??3)+(padding+.12)*2,(pose.length??2)+(padding+.12)*2,pose.yaw)
        : buildingBox(id,pose,padding+.12);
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

  function curtain(from,to,wallIndex,height,citadelStyle=false) {
    const dx=to[0]-from[0], dz=to[1]-from[1], length=Math.hypot(dx,dz);
    const yaw=Math.atan2(dz,dx), count=Math.max(1,Math.ceil(length/.58)), span=length/count;
    const top=Math.max(ground(...from),ground(...to),ground((from[0]+to[0])/2,(from[1]+to[1])/2))+height;
    const ux=dx/length, uz=dz/length;
    let nx=-uz, nz=ux;
    const midX=(from[0]+to[0])/2, midZ=(from[1]+to[1])/2;
    if (nx*midX+nz*(midZ+1.2)<0) { nx=-nx; nz=-nz; }
    const baseD=citadelStyle ? .66 : .54;
    const bodyD=citadelStyle ? .48 : .41;
    const topD=citadelStyle ? .68 : .58;
    for (let index=0;index<count;index++) {
      const t=(index+.5)/count;
      const x=from[0]+dx*t, z=from[1]+dz*t;
      const g=ground(x,z), foot=g-.34;
      // Battered stone talus plinth + coursed ashlar body + crenellated parapet walk.
      place(x,(foot+g+.34)/2,z,span+.025,.68,baseD,masonry[2],true,yaw);
      place(x,(top+foot)/2,z,span+.025,top-foot,bodyD,mortar,true,yaw);
      for (let course=0;course<Math.ceil(height/.28);course++) {
        const shift=(course%2-.5)*span*.2;
        place(x+ux*shift,top-.24-.27*course,z+uz*shift,span*.96,.24,bodyD+.03,
          masonry[(index*3+course+wallIndex)%masonry.length],true,yaw);
      }
      if (citadelStyle) {
        // Exterior pilaster buttress every few bays + individual stone machicolation corbels.
        if (index%3===1 && count>=2) {
          const bh=height*.74;
          place(x+nx*(bodyD/2+.08),g+bh/2-.06,z+nz*(bodyD/2+.08),.20,bh,.18,masonry[2],true,yaw);
          place(x+nx*(bodyD/2+.09),g+bh-.04,z+nz*(bodyD/2+.09),.22,.08,.20,trim,true,yaw);
        }
        for (const shift of [-.24,.24]) {
          place(x+ux*shift*span+nx*(bodyD/2+.05),top-.14,z+uz*shift*span+nz*(bodyD/2+.05),
            .11,.17,.16,trim,true,yaw);
        }
        // Wall-walk deck + raised outer crenellated breastwork & inner guard rail.
        place(x,top-.05,z,span+.027,.10,topD-.06,mortar,true,yaw);
        place(x,top+.02,z,span+.03,.11,topD,trim,true,yaw);
        place(x-nx*(topD/2-.07),top+.12,z-nz*(topD/2-.07),span+.02,.12,.11,masonry[2],true,yaw);
        if (index%2===0) {
          const mx=x+nx*(topD/2-.13), mz=z+nz*(topD/2-.13);
          place(mx,top+.22,mz,span*.66,.30,.24,masonry[0],true,yaw);
          place(mx,top+.39,mz,span*.70,.06,.28,trim,true,yaw);
          if (index%4===0) place(mx+nx*.11,top+.22,mz+nz*.11,.055,.18,.04,shade,false,yaw);
        }
      } else {
        place(x,top-.08,z,span+.025,.09,.49,mortar,true,yaw);
        place(x,top,z,span+.027,.14,topD,trim,true,yaw);
        if (index%2===0) place(x,top+.18,z,span*.61,.25,.48,masonry[0],true,yaw);
      }
    }
  }

  function battlementSquare(x,y,z,w,d) {
    const across=Math.ceil(w/.46), along=Math.ceil(d/.46);
    for (const sign of [-1,1]) {
      for (let i=0;i<across;i++) {
        const bx=x+(i-(across-1)/2)*w/across, bz=z+sign*d/2;
        place(bx,y,bz,w/across*.64,.26,.22,masonry[0]);
        place(bx,y+.15,bz,w/across*.68,.055,.25,trim);
      }
      for (let i=0;i<along;i++) {
        const bx=x+sign*w/2, bz=z+(i-(along-1)/2)*d/along;
        place(bx,y,bz,.22,.26,d/along*.64,masonry[0]);
        place(bx,y+.15,bz,.25,.055,d/along*.68,trim);
      }
    }
  }

  function arrowLoop(x,y,z,axis='z',sign=1) {
    if (axis==='z') {
      place(x,y,z,.08,.34,.05,shade,false);
      place(x,y+.03,z+sign*.005,.18,.055,.05,shade,false);
    } else {
      place(x,y,z,.05,.34,.08,shade,false);
      place(x+sign*.005,y+.03,z,.05,.055,.18,shade,false);
    }
  }

  function tower(x,z,w,h,base=ground(x,z),round=false,conicalRoof=false,
      {machicolations=false,hoarding=false,bannerColor=null,spireColor='#3f5264',octagonal=false,spireRatio=1.28}={}) {
    const shape=octagonal ? 'oct' : round ? 'round' : undefined;
    const foot=Math.min(base,ground(x-w*.43,z-w*.43),ground(x+w*.43,z+w*.43))-.44;
    // Battered stone talus base anchors round towers cleanly into the earth.
    const talusTop=base+Math.min(.62,h*.28);
    if (round) {
      place(x,(foot+talusTop)/2,z,w+.28,talusTop-foot,w+.28,masonry[2],true,undefined,'talus');
      place(x,talusTop,z,w+.12,.09,w+.12,trim,true,undefined,shape);
    } else {
      place(x,(foot+talusTop)/2,z,w+.22,talusTop-foot,w+.22,masonry[2],true,undefined,shape);
    }
    const shaftTop=base+h-.26;
    place(x,(talusTop+shaftTop)/2,z,w,shaftTop-talusTop,w,masonry[0],true,undefined,shape);
    // Horizontal stone stringcourses break up tall masonry shafts.
    for (let y=talusTop+1.35;y<shaftTop-.6;y+=1.55) {
      place(x,y,z,w+.09,.08,w+.09,masonry[2],true,undefined,shape);
    }
    // Corbelled stone machicolation brackets beneath the overhanging parapet crown.
    if (machicolations) {
      if (round || octagonal) {
        const n=w>=1.25 ? 10 : 8;
        for (let i=0;i<n;i++) {
          const a=i*Math.PI*2/n;
          place(x+Math.cos(a)*w*.51,base+h-.19,z+Math.sin(a)*w*.51,.12,.20,.16,trim,true,a);
        }
      } else {
        for (const side of [-1,1]) for (const off of [-.34,0,.34]) {
          place(x+off*w,base+h-.19,z+side*w*.52,.13,.20,.16,trim);
          place(x+side*w*.52,base+h-.19,z+off*w,.16,.20,.13,trim);
        }
      }
    }
    place(x,base+h-.18,z,w+.16,.12,w+.16,mortar,true,undefined,shape);
    place(x,base+h-.05,z,w+.28,.14,w+.28,trim,true,undefined,shape);
    if (hoarding) {
      // Medieval cantilevered timber war-gallery (hourds) crowned with conical slate roof.
      const hh=.54, hw=w+.34, hy=base+h+hh/2;
      for (let i=0;i<8;i++) {
        const a=i*Math.PI/4;
        place(x+Math.cos(a)*w*.52,base+h-.04,z+Math.sin(a)*w*.52,.07,.24,.18,timber,false,a);
      }
      place(x,hy,z,hw,hh,hw,oak,true,0,'oct');
      place(x,base+h+.05,z,hw+.04,.065,hw+.04,timber,false,0,'oct');
      place(x,base+h+hh-.04,z,hw+.05,.065,hw+.05,timber,false,0,'oct');
      for (let i=0;i<8;i++) {
        const a=i*Math.PI/4;
        place(x+Math.cos(a)*hw*.48,hy+.02,z+Math.sin(a)*hw*.48,.16,.16,.05,shade,false,a+Math.PI/2);
      }
      const roofH=hw*.96;
      place(x,base+h+hh+roofH/2-.02,z,hw*1.26,roofH,hw*1.26,spireColor,true,0,'cone');
      place(x,base+h+hh+roofH+.08,z,.07,.24,.07,'#e1ba64',false);
    } else if (conicalRoof) {
      // Steep gothic conical slate turret spire with eaves collar, dormer & gilded finial.
      const roofH=w*spireRatio;
      place(x,base+h+.04,z,w*1.16,.08,w*1.16,mortar,true,0,shape);
      place(x,base+h+roofH/2+.04,z,w*1.32,roofH,w*1.32,spireColor,true,0,'cone');
      if (w>=1.15) {
        // Small slate dormer lucarne facing the front of the tower.
        const dy=base+h+roofH*.34, dz=z+w*.40;
        place(x,dy,dz,.24,.28,.26,timber,false);
        place(x,dy-.01,dz+.135,.12,.16,.03,shade,false,0,'pane');
        place(x,dy+.19,dz-.02,.32,.18,.34,spireColor,true,0,'gable');
      }
      place(x,base+h+roofH+.14,z,.07,.28,.07,'#e1ba64',false);
      place(x,base+h+roofH+.27,z,.13,.13,.13,'#e1ba64',false,0,'round');
    } else if (round || octagonal) {
      place(x,base+h+.03,z,w-.08,.06,w-.08,mortar,true,undefined,shape);
      const n=w>=1.25 ? 8 : 6;
      for (let i=0;i<n;i++) {
        const angle=i*Math.PI*2/n;
        const mx=x+Math.cos(angle)*w*.50, mz=z+Math.sin(angle)*w*.50;
        place(mx,base+h+.14,mz,.24,.26,.24,masonry[0],true,angle);
        place(mx,base+h+.29,mz,.28,.055,.28,trim,true,angle);
      }
    } else battlementSquare(x,base+h+.14,z,w+.06,w+.06);
    for (let y=base+h-.72;y>talusTop+.35;y-=.92) {
      arrowLoop(x,y,z+w*.505,'z',1);
      arrowLoop(x,y,z-w*.505,'z',-1);
      arrowLoop(x+w*.505,y,z,'x',1);
      arrowLoop(x-w*.505,y,z,'x',-1);
    }
    if (bannerColor) {
      const by=base+h-.88;
      place(x,by+.36,z+w*.53,.40,.055,.11,oak,false);
      place(x,by,z+w*.54,.30,.72,.05,bannerColor,false);
      place(x,by-.34,z+w*.54,.20,.14,.05,bannerColor,false);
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

  function gatehouse(x,z,span,h,color,roofed=false,citadelStyle=false) {
    const base=Math.max(ground(x-span,z),ground(x+span,z),ground(x,z));
    const radius=span-.52, spring=h*(citadelStyle ? .34 : .42);
    const towerW=citadelStyle ? 1.30 : 1.18;
    for (const side of [-1,1]) {
      const pier=x+side*span;
      torch(x+side*(radius+.14),z+.75);
      tower(pier,z,towerW,h+(roofed ? .30 : .12),base,true,roofed,{
        machicolations:true,
        bannerColor:color,
        spireRatio:citadelStyle ? 1.36 : 1.22
      });
      place(x+side*(radius+.12),base+spring/2,z,.28,spring,.96,masonry[1]);
      if (citadelStyle) {
        // Short projecting barbican stone cheek walls framing the gate approach.
        place(x+side*(radius+.22),base+.44,z+.46,.22,.88,.48,masonry[2]);
        place(x+side*(radius+.22),base+.92,z+.46,.26,.08,.52,trim);
        place(x+side*(radius+.22),base+1.06,z+.52,.20,.20,.22,masonry[0]);
      }
    }
    const archTop=spring+radius;
    const bridgeD=citadelStyle ? 1.02 : .90;
    place(x,base+(archTop+h)/2,z,span*2,h-archTop,bridgeD,masonry[0]);
    place(x,base+h-.24,z,span*2+.10,.08,bridgeD+.08,masonry[2]);
    // Corbelled stone machicolation gallery directly over the gate arch.
    for (let i=-3;i<=3;i++) {
      place(x+i*(span*.25),base+h-.16,z+bridgeD/2+.05,.12,.18,.14,trim);
    }
    place(x,base+h-.09,z,span*2+.18,.09,bridgeD+.16,mortar);
    place(x,base+h+.02,z,span*2+.26,.14,bridgeD+.22,trim);
    // Raised iron-and-oak portcullis grille (vertical spikes + crossbars) under the arch.
    place(x,base+archTop-.14,z-.04,radius*1.68,.08,.08,timber,false);
    place(x,base+archTop-.34,z-.04,radius*1.68,.06,.06,timber,false);
    for (let i=-2;i<=2;i++) {
      place(x+i*radius*.34,base+archTop-.28,z-.04,.065,.42,.065,timber,false);
    }
    // Voussoir arch stones + raised keystone.
    for (let i=0;i<9;i++) {
      const angle=Math.PI*i/8, dx=Math.cos(angle), dy=Math.sin(angle);
      const key=i===4;
      place(x+dx*(radius+.08),base+spring+dy*(radius+.08),z+.09,
        key ? .30 : .24,key ? .38 : .32,bridgeD+.08,key ? trim : i%2 ? masonry[1] : trim,true,[dx,dy,0]);
      if (!roofed) {
        const offset=(i-4)*span*.205;
        place(x+offset,base+h+.14,z+bridgeD/2,.22,.24,.24,masonry[0]);
      }
    }
    // Heraldic stone crest centered above the archway.
    const crestY=base+(archTop+h)/2-.04;
    if (h-archTop>.52) {
      place(x,crestY,z+bridgeD/2+.03,.46,.42,.07,trim);
      place(x,crestY,z+bridgeD/2+.07,.34,.30,.04,color,false);
      place(x,crestY+.02,z+bridgeD/2+.095,.06,.22,.025,'#e1ba64',false);
      place(x,crestY+.04,z+bridgeD/2+.095,.20,.055,.025,'#e1ba64',false);
    }
    if (roofed) {
      const hallH=citadelStyle ? .96 : .84;
      place(x,base+h+hallH/2+.05,z,span*1.52,hallH,bridgeD+.28,'#3f5264',true,0,'gable');
      place(x,base+h+hallH+.06,z,span*1.56,.06,.10,'#6b7882');
      if (citadelStyle) {
        // Central gatehouse watch belfry lantern crowning the steep slate roof.
        const ly=base+h+hallH+.16;
        place(x,ly,z,.44,.42,.44,oak,true,0,'oct');
        place(x,ly+.02,z+.22,.16,.20,.04,shade,false,0,'pane');
        place(x,ly+.46,z,.64,.58,.64,'#384a5b',true,0,'cone');
        place(x,ly+.82,z,.055,.20,.055,'#e1ba64',false);
      }
    }
  }

  function keep() {
    const {x,depth:z}=villageBuildings.castle;
    const base=ground(x,z), terrace=base+1.56;
    const foot=Math.min(ground(-2.95,z+1.63),ground(2.95,z+1.63),ground(0,z-1.6),base)-.54;

    // 1. Battered stone motte foundation + crenellated chemise terrace wall.
    place(x,(terrace+foot)/2,z,6.22,terrace-foot,4.10,masonry[2],true,undefined,'talus');
    place(x,terrace-.14,z,6.04,.24,3.96,mortar,true,undefined,'round');
    place(x,terrace-.03,z,6.18,.14,4.08,trim,true,undefined,'round');
    for (let i=0;i<20;i++) {
      const a=i*Math.PI*2/20;
      const px=x+Math.sin(a)*2.94, pz=z+Math.cos(a)*1.92;
      // Leave the front stairway portal open.
      if (Math.cos(a)>.82 && Math.abs(Math.sin(a))<.36) continue;
      place(px,terrace+.18,pz,.48,.34,.22,masonry[1],true,-a);
      if (i%2===0) {
        place(px,terrace+.40,pz,.28,.18,.24,masonry[0],true,-a);
        place(px,terrace+.51,pz,.31,.05,.27,trim,true,-a);
      }
    }

    // 2. Central Great Donjon (Main Keep) with clasping buttresses, corbelled
    // machicolations, cantilevered corner bartizans & steep hipped slate roof.
    const kx=x-.06, kz=z-.08, kw=3.06, kd=2.34, body=4.68;
    const front=kz+kd/2;
    place(kx,terrace+.24,kz,kw+.34,.50,kd+.34,masonry[2]);
    place(kx,terrace+body/2,kz,kw,body,kd,masonry[0]);
    for (const floor of [1.34,2.74,4.10]) {
      place(kx,terrace+floor,kz,kw+.10,.10,kd+.10,masonry[2]);
    }
    // Norman/Angevin vertical clasping corner & mid-face stone buttresses.
    for (const sx of [-1,1]) for (const sz of [-1,1]) {
      place(kx+sx*(kw/2-.04),terrace+body*.46,kz+sz*(kd/2-.04),.34,body*.92,.34,masonry[1]);
    }
    for (const sx of [-1,1]) {
      place(kx+sx*(kw*.26),terrace+body*.44,front+.06,.22,body*.88,.14,masonry[1]);
      place(kx+sx*(kw*.26),terrace+body*.88+.03,front+.07,.25,.07,.16,trim);
    }

    // Weathered ashlar stone courses on the donjon facade.
    for (const [offset,y,width,tone] of [
      [-1.08,.56,.36,1],[1.06,.62,.34,2],[-1.12,1.62,.30,3],[1.04,1.76,.38,1],
      [-.52,2.14,.32,4],[.54,2.30,.30,2],[-1.05,3.12,.36,1],[1.08,3.26,.34,4],
      [-.46,3.72,.38,2],[.48,3.84,.34,1]
    ]) place(kx+offset,terrace+y,front+.015,width,.12,.032,masonry[tone]);

    // Corbelled stone machicolations ringing the summit of the Great Donjon.
    for (const side of [-1,1]) {
      for (let i=-3;i<=3;i++) {
        place(kx+i*.42,terrace+body-.22,kz+side*(kd/2+.08),.13,.22,.18,trim);
      }
      for (let i=-2;i<=2;i++) {
        place(kx+side*(kw/2+.08),terrace+body-.22,kz+i*.44,.18,.22,.13,trim);
      }
    }
    place(kx,terrace+body-.12,kz,kw+.26,.14,kd+.26,mortar);
    place(kx,terrace+body+.02,kz,kw+.38,.16,kd+.38,trim);
    place(kx,terrace+body+.09,kz,kw-.16,.06,kd-.16,mortar);
    battlementSquare(kx,terrace+body+.20,kz,kw+.18,kd+.20);

    // Steep hipped medieval slate roof + front dormer + stone chimney stack.
    place(kx,terrace+body+.64,kz-.04,kw-.22,1.18,kd-.22,'#3d4f61',true,0,'hip');
    place(kx,terrace+body+1.24,kz-.04,kw*.52,.07,.12,'#6b7882');
    place(kx,terrace+body+.66,kz+kd*.34,.36,.36,.36,masonry[1]);
    place(kx,terrace+body+.66,kz+kd*.34+.19,.18,.22,.035,shade,false,0,'pane');
    place(kx,terrace+body+.92,kz+kd*.32,.46,.24,.44,'#384a5b',true,0,'gable');
    place(kx-kw*.32,terrace+body+.96,kz-kd*.22,.34,1.22,.34,masonry[1]);
    place(kx-kw*.32,terrace+body+1.60,kz-kd*.22,.42,.10,.42,trim);

    // Cantilevered medieval corner bartizans (échauguettes) on the front upper corners.
    for (const side of [-1,1]) {
      const bx=kx+side*(kw/2+.06), bz=front+.04, by=terrace+body-1.08;
      place(bx,by-.18,bz,.54,.44,.54,masonry[2],true,0,'talus');
      place(bx,by+.56,bz,.62,1.12,.62,masonry[0],true,0,'round');
      place(bx,by+1.16,bz,.70,.10,.70,trim,true,0,'round');
      place(bx,by+.66,bz+.31,.11,.24,.04,shade,false,0,'pane');
      place(bx,by+1.66,bz,.82,.94,.82,'#3a4c5e',true,0,'cone');
      place(bx,by+2.20,bz,.05,.20,.05,'#e1ba64',false);
    }

    // Grand recessed arched Castle Portal + glowing twin gothic lancets + banners.
    place(kx,terrace+.72,front+.04,.96,1.38,.14,trim);
    place(kx,terrace+.64,front+.10,.70,1.16,.08,shade,false);
    place(kx,terrace+.60,front+.145,.58,1.04,.06,timber,false);
    for (const dx of [-.15,0,.15]) place(kx+dx,terrace+.60,front+.18,.045,.96,.03,darkOak,false);
    for (const dy of [.36,.84]) place(kx,terrace+dy,front+.185,.56,.05,.03,'#3e3b38',false);
    // Stone voussoir arch over the keep portal.
    for (let i=0;i<7;i++) {
      const a=Math.PI*i/6, adx=Math.cos(a), ady=Math.sin(a);
      place(kx+adx*.42,terrace+1.14+ady*.34,front+.08,.16,.18,.14,i%2 ? trim : masonry[1],true,[adx,ady,0]);
    }
    // Royal heraldic crest & banners flanking the upper keep facade.
    place(kx,terrace+3.36,front+.04,.58,.48,.085,trim);
    place(kx,terrace+3.36,front+.09,.44,.34,.04,banner,false);
    place(kx,terrace+3.38,front+.115,.07,.24,.025,'#e1ba64',false);
    place(kx,terrace+3.41,front+.115,.24,.06,.025,'#e1ba64',false);
    for (const side of [-1,1]) {
      for (const floor of [2.04,3.44]) {
        const wy=terrace+floor, wx=kx+side*.94;
        place(wx,wy,front+.035,.32,.58,.085,trim);
        place(wx,wy+.02,front+.085,.18,.46,.036,shade,false,0,'pane');
        place(wx,wy-.27,front+.11,.40,.10,.20,masonry[1]);
        place(kx+side*(kw/2+.025),wy,kz-.16,.05,.50,.20,shade,false,0,'pane');
      }
      place(kx+side*.58,terrace+2.42,front+.08,.26,1.16,.07,banner,false);
      place(kx+side*.58,terrace+3.04,front+.09,.42,.055,.13,oak,false);
    }

    // 3. Asymmetric Medieval Castle Wings & Towers:
    // East tall round Watch Donjon (Tour Maîtresse) with tall conical slate spire.
    tower(x+1.88,z-.52,1.38,5.42,terrace,true,true,{machicolations:true,spireRatio:1.42,spireColor:'#384a5b'});
    place(x+1.88,terrace+4.32,z-.52+.70,.16,.34,.04,shade,false,0,'pane');

    // West Great Hall wing with perpendicular steep slate gable roof, buttresses & lancets.
    const hx=x-1.88, hz=z+.04, hw=1.50, hd=1.96, hh=2.52;
    place(hx,terrace+.18,hz,hw+.22,.38,hd+.22,masonry[2]);
    place(hx,terrace+hh/2,hz,hw,hh,hd,masonry[1]);
    place(hx,terrace+hh-.04,hz,hw+.12,.10,hd+.12,trim);
    place(hx,terrace+hh+.62,hz,hd+.24,1.18,hw+.28,'#435566',true,Math.PI/2,'gable');
    place(hx,terrace+hh+1.22,hz,.10,.07,hd+.28,'#6b7882');
    for (const dz of [-.52,0,.52]) {
      place(hx-hw/2-.06,terrace+hh*.46,hz+dz,.14,hh*.86,.18,masonry[2]);
      if (dz!==0) place(hx-hw/2-.02,terrace+hh*.62,hz+dz*.58,.04,.64,.20,shade,false,0,'pane');
    }
    place(hx,terrace+hh*.62,hz+hd/2+.025,.28,.66,.04,shade,false,0,'pane');
    place(hx,terrace+hh*.62,hz+hd/2+.01,.40,.76,.05,trim);
    place(hx-.36,terrace+hh+.78,hz-.52,.28,1.16,.28,masonry[2]);
    place(hx-.36,terrace+hh+1.38,hz-.52,.34,.09,.34,trim);

    // Northwest rear cylindrical curtain tower + front corner bastion turrets.
    tower(x-2.12,z-1.04,1.24,4.35,terrace,true,true,{machicolations:true,spireRatio:1.34,spireColor:'#3e5062'});
    tower(x+1.86,z+1.06,1.16,2.58,terrace,true,false,{machicolations:true,bannerColor:banner});
    tower(x-2.02,z+1.06,1.08,2.18,terrace,true,true,{machicolations:true,spireRatio:1.26,spireColor:'#435566'});

    // Short connecting stone curtain wall between East Watch Donjon and SE Bastion.
    place(x+1.86,terrace+1.10,z+.28,.48,2.20,1.24,masonry[0]);
    place(x+1.86,terrace+2.24,z+.28,.58,.12,1.24,trim);
    for (const dz of [-.26,.26]) place(x+2.06,terrace+2.42,z+.28+dz,.20,.26,.34,masonry[0]);

    // 4. Grand Forebuilding Stone Staircase with stepped crenellated parapet walls.
    const footDepth=-2.98, topDepth=front+.20, apron=ground(x,footDepth)-.08;
    for (let i=0;i<11;i++) {
      const progress=(i+1)/11, y=apron+(terrace-apron)*progress;
      const depth=footDepth+(topDepth-footDepth)*progress;
      place(x,(y+apron)/2,depth,1.44,y-apron+.06,.22,masonry[(i+2)%masonry.length]);
      place(x,y,depth,1.50,.075,.22,trim);
      if (i%2===0) {
        for (const side of [-1,1]) {
          const sx=x+side*.80, wallH=(y-apron)+.46;
          place(sx,apron+wallH/2,depth,.20,wallH,.34,masonry[1]);
          place(sx,apron+wallH+.04,depth,.24,.07,.38,trim);
        }
      }
    }
    for (const side of [-1,1]) {
      place(x+side*.80,apron+.38,footDepth+.10,.28,.76,.28,masonry[2]);
      place(x+side*.80,apron+.79,footDepth+.10,.34,.08,.34,trim);
    }

    // 5. Royal Flagpole reaching cleanly through the wind flag at KEEP_FLAG_HEIGHT.
    const poleBottom=terrace+body+.8, poleTop=base+KEEP_FLAG_HEIGHT+.50;
    place(x,(poleBottom+poleTop)/2,z,.10,poleTop-poleBottom,.10,timber,false);
    place(x,poleTop+.06,z,.18,.18,.18,'#e1ba64',false,0,'round');
  }

  // Level 5 (Fortified city): a wide, multi-building medieval royal castle
  // complex with an enclosed inner bailey curtain wall, 6 flanking towers,
  // barbican gatehouse, Great Royal Donjon, Master Watchtower, Great Banquet
  // Hall, Royal Chapel with steeple, and timber-framed courtyard wings.
  function grandCastle() {
    const {x,depth:z}=villageBuildings.castle;
    const base=ground(x,z), terrace=base+1.16;
    const foot=Math.min(ground(-4.2,z+1.7),ground(4.2,z+1.7),ground(0,z-1.9),base)-.56;

    // 1. Wide stepped stone castle plateau & cobbled inner bailey courtyard.
    const slabs=[
      [x,z-1.16,6.10,1.65],
      [x,z-.12,8.30,1.72],
      [x,z+.88,9.10,1.76]
    ];
    for (const [sx,sz,sw,sd] of slabs) {
      place(sx,(terrace+foot)/2,sz,sw+.24,terrace-foot,sd+.22,masonry[2]);
      place(sx,terrace-.14,sz,sw+.06,.22,sd+.06,mortar);
      place(sx,terrace-.02,sz,sw+.16,.12,sd+.16,trim);
      place(sx,terrace+.04,sz,sw-.12,.05,sd-.12,paving[0]);
    }

    // 2. Enclosed Castle Inner Bailey Curtain Walls & 6 Corner/Flank Towers.
    function baileyWall(from,to,h=1.42) {
      const dx=to[0]-from[0], dz=to[1]-from[1], len=Math.hypot(dx,dz);
      const yaw=Math.atan2(dz,dx), n=Math.max(1,Math.ceil(len/.54)), span=len/n;
      for (let i=0;i<n;i++) {
        const t=(i+.5)/n, wx=from[0]+dx*t, wz=from[1]+dz*t;
        place(wx,terrace+h/2,wz,span+.03,h,.42,masonry[(i+1)%3],true,yaw);
        place(wx,terrace+h-.14,wz,span+.03,.10,.48,mortar,true,yaw);
        place(wx,terrace+h+.02,wz,span+.04,.12,.56,trim,true,yaw);
        if (i%2===0) {
          place(wx,terrace+h+.20,wz,span*.64,.26,.24,masonry[0],true,yaw);
          place(wx,terrace+h+.35,wz,span*.68,.055,.27,trim,true,yaw);
        }
      }
    }

    const nw=[x-2.60,z-1.40], ne=[x+2.60,z-1.40];
    const fw=[x-3.98,z+.02], fe=[x+3.98,z+.02];
    const sw=[x-4.08,z+1.52], se=[x+4.08,z+1.52];
    const gateL=[x-.94,z+1.58], gateR=[x+.94,z+1.58];

    baileyWall(nw,ne,1.58);
    baileyWall(nw,fw,1.46);
    baileyWall(fw,sw,1.40);
    baileyWall(ne,fe,1.46);
    baileyWall(fe,se,1.40);
    baileyWall(sw,gateL,1.38);
    baileyWall(gateR,se,1.38);

    // 6 Flanking Castle Drum Towers (varied medieval crowns: spires, hoarding, battlements).
    tower(nw[0],nw[1],1.06,3.70,terrace,true,true,{machicolations:true,spireRatio:1.36,spireColor:'#3a4c5e'});
    tower(ne[0],ne[1],1.06,3.85,terrace,true,true,{machicolations:true,spireRatio:1.38,spireColor:'#3a4c5e'});
    tower(fw[0],fw[1],1.16,3.35,terrace,true,true,{machicolations:true,spireRatio:1.32,spireColor:'#3f5264'});
    tower(fe[0],fe[1],1.16,3.10,terrace,true,false,{machicolations:true,hoarding:true,spireColor:'#3f5264'});
    tower(sw[0],sw[1],1.18,2.55,terrace,true,false,{machicolations:true,bannerColor:banner});
    tower(se[0],se[1],1.18,2.55,terrace,true,false,{machicolations:true,bannerColor:banner});

    // 3. Dedicated Castle Barbican Gatehouse & Grand Forebuilding Staircase.
    const gz=z+1.58, gh=2.45;
    for (const side of [-1,1]) {
      tower(x+side*.94,gz,.86,gh+.42,terrace,true,true,{machicolations:true,bannerColor:banner,spireRatio:1.36});
      place(x+side*.60,terrace+.56,gz,.22,1.12,.76,masonry[1]);
    }
    const archSpring=terrace+.94, archRad=.46, archTop=archSpring+archRad;
    place(x,(archTop+terrace+gh)/2,gz,1.88,terrace+gh-archTop,.78,masonry[0]);
    for (let i=-2;i<=2;i++) place(x+i*.34,terrace+gh-.14,gz+.43,.10,.16,.12,trim);
    place(x,terrace+gh+.02,gz,2.04,.12,.92,trim);
    // Raised iron portcullis grille under the castle barbican arch.
    place(x,archTop-.10,gz-.02,.82,.07,.07,timber,false);
    for (let i=-2;i<=2;i++) place(x+i*.17,archTop-.22,gz-.02,.055,.32,.055,timber,false);
    for (let i=0;i<7;i++) {
      const a=Math.PI*i/6, adx=Math.cos(a), ady=Math.sin(a);
      place(x+adx*(archRad+.06),archSpring+ady*(archRad+.06),gz+.06,
        i===3 ? .22 : .18,i===3 ? .28 : .22,.82,i%2 ? masonry[1] : trim,true,[adx,ady,0]);
    }
    // Heraldic crest + steep slate barbican roof above the castle gate.
    place(x,terrace+gh-.46,gz+.42,.42,.36,.06,trim);
    place(x,terrace+gh-.46,gz+.46,.30,.24,.035,banner,false);
    place(x,terrace+gh+.44,gz,1.38,.74,.96,'#3a4c5e',true,0,'gable');
    place(x,terrace+gh+.82,gz,1.42,.05,.08,'#6b7882');

    // Stepped stone staircase with crenellated parapet balustrades up to the barbican.
    const footDepth=-2.95, topDepth=gz+.22, apron=ground(x,footDepth)-.08;
    for (let i=0;i<9;i++) {
      const progress=(i+1)/9, y=apron+(terrace-apron)*progress;
      const depth=footDepth+(topDepth-footDepth)*progress;
      place(x,(y+apron)/2,depth,1.46,y-apron+.06,.22,masonry[(i+2)%masonry.length]);
      place(x,y,depth,1.52,.07,.22,trim);
      if (i%2===0) {
        for (const side of [-1,1]) {
          const sx=x+side*.82, wallH=(y-apron)+.42;
          place(sx,apron+wallH/2,depth,.20,wallH,.34,masonry[1]);
          place(sx,apron+wallH+.04,depth,.24,.065,.38,trim);
        }
      }
    }
    for (const side of [-1,1]) {
      place(x+side*.82,apron+.36,footDepth+.10,.28,.72,.28,masonry[2]);
      place(x+side*.82,apron+.75,footDepth+.10,.34,.08,.34,trim);
    }

    // 4. Building 1 — Central Great Royal Donjon (Keep) rising above the bailey.
    const kx=x-.04, kz=z-.42, kw=2.88, kd=2.04, body=5.05;
    const kFront=kz+kd/2;
    place(kx,terrace+.22,kz,kw+.28,.46,kd+.28,masonry[2]);
    place(kx,terrace+body/2,kz,kw,body,kd,masonry[0]);
    for (const floor of [1.40,2.85,4.28]) place(kx,terrace+floor,kz,kw+.10,.10,kd+.10,masonry[2]);
    for (const sx of [-1,1]) for (const sz of [-1,1]) {
      place(kx+sx*(kw/2-.04),terrace+body*.46,kz+sz*(kd/2-.04),.32,body*.92,.32,masonry[1]);
    }
    for (const sx of [-1,1]) {
      place(kx+sx*(kw*.26),terrace+body*.44,kFront+.05,.20,body*.88,.12,masonry[1]);
      place(kx+sx*(kw*.26),terrace+body*.88+.03,kFront+.06,.24,.07,.14,trim);
    }
    for (const side of [-1,1]) {
      for (let i=-3;i<=3;i++) place(kx+i*.40,terrace+body-.22,kz+side*(kd/2+.08),.12,.22,.16,trim);
      for (let i=-2;i<=2;i++) place(kx+side*(kw/2+.08),terrace+body-.22,kz+i*.40,.16,.22,.12,trim);
    }
    place(kx,terrace+body-.12,kz,kw+.24,.14,kd+.24,mortar);
    place(kx,terrace+body+.02,kz,kw+.36,.16,kd+.36,trim);
    place(kx,terrace+body+.09,kz,kw-.16,.06,kd-.16,mortar);
    battlementSquare(kx,terrace+body+.20,kz,kw+.16,kd+.18);
    // Steep hipped slate roof + glowing dormer + stone chimney stack.
    place(kx,terrace+body+.64,kz-.04,kw-.22,1.18,kd-.20,'#384a5b',true,0,'hip');
    place(kx,terrace+body+1.24,kz-.04,kw*.50,.07,.12,'#6b7882');
    place(kx,terrace+body+.66,kz+kd*.34,.36,.36,.34,masonry[1]);
    place(kx,terrace+body+.66,kz+kd*.34+.18,.18,.22,.035,shade,false,0,'pane');
    place(kx,terrace+body+.92,kz+kd*.32,.46,.24,.42,'#344555',true,0,'gable');
    place(kx-kw*.32,terrace+body+.96,kz-kd*.22,.32,1.22,.32,masonry[1]);
    place(kx-kw*.32,terrace+body+1.60,kz-kd*.22,.40,.10,.40,trim);
    // Cantilevered corner bartizans (échauguettes) on the front upper donjon corners.
    for (const side of [-1,1]) {
      const bx=kx+side*(kw/2+.06), bz=kFront+.04, by=terrace+body-1.08;
      place(bx,by-.18,bz,.52,.42,.52,masonry[2],true,0,'talus');
      place(bx,by+.56,bz,.60,1.12,.60,masonry[0],true,0,'round');
      place(bx,by+1.16,bz,.68,.10,.68,trim,true,0,'round');
      place(bx,by+.66,bz+.30,.11,.24,.04,shade,false,0,'pane');
      place(bx,by+1.66,bz,.80,.92,.80,'#384a5b',true,0,'cone');
      place(bx,by+2.18,bz,.05,.20,.05,'#e1ba64',false);
    }
    // Royal Donjon arched portal, glowing gothic windows & banners.
    place(kx,terrace+.68,kFront+.04,.86,1.28,.12,trim);
    place(kx,terrace+.60,kFront+.10,.62,1.08,.07,shade,false);
    place(kx,terrace+.56,kFront+.14,.52,.98,.05,timber,false);
    for (let i=0;i<7;i++) {
      const a=Math.PI*i/6, adx=Math.cos(a), ady=Math.sin(a);
      place(kx+adx*.38,terrace+1.08+ady*.30,kFront+.07,.14,.16,.12,i%2 ? trim : masonry[1],true,[adx,ady,0]);
    }
    place(kx,terrace+3.54,kFront+.04,.56,.46,.08,trim);
    place(kx,terrace+3.54,kFront+.085,.42,.32,.04,banner,false);
    place(kx,terrace+3.56,kFront+.11,.07,.22,.025,'#e1ba64',false);
    place(kx,terrace+3.59,kFront+.11,.22,.055,.025,'#e1ba64',false);
    for (const side of [-1,1]) {
      for (const floor of [2.16,3.58]) {
        const wy=terrace+floor, wx=kx+side*.90;
        place(wx,wy,kFront+.035,.32,.58,.08,trim);
        place(wx,wy+.02,kFront+.08,.18,.46,.035,shade,false,0,'pane');
        place(wx,wy-.27,kFront+.10,.38,.09,.18,masonry[1]);
        place(kx+side*(kw/2+.025),wy,kz-.10,.05,.48,.18,shade,false,0,'pane');
      }
      place(kx+side*.56,terrace+2.56,kFront+.075,.25,1.16,.065,banner,false);
      place(kx+side*.56,terrace+3.18,kFront+.085,.40,.055,.12,oak,false);
    }

    // 5. Building 2 — Soaring Cylindrical Master Watchtower (Tour Maîtresse).
    tower(x+1.66,z-.72,1.28,5.78,terrace,true,true,{machicolations:true,spireRatio:1.44,spireColor:'#344555'});
    place(x+1.66,terrace+4.52,z-.72+.65,.16,.36,.04,shade,false,0,'pane');

    // 6. Building 3 — East Great Banquet Hall (Palas) with gothic windows, roof lantern & chimney.
    const hx=x+2.58, hz=z+.08, hw=2.10, hd=1.38, hh=2.16;
    place(hx,terrace+.16,hz,hw+.18,.34,hd+.18,masonry[2]);
    place(hx,terrace+hh/2,hz,hw,hh,hd,masonry[1]);
    place(hx,terrace+hh-.04,hz,hw+.12,.10,hd+.12,trim);
    place(hx,terrace+hh+.56,hz,hw+.24,1.08,hd+.22,'#3f5264',true,0,'gable');
    place(hx,terrace+hh+1.12,hz,hw+.28,.065,.10,'#6b7882');
    // Ornate roof ridge smoke-lantern / belfry louver on the Great Banquet Hall.
    place(hx,terrace+hh+1.26,hz,.44,.42,.44,oak,true,0,'oct');
    place(hx,terrace+hh+1.28,hz+.22,.16,.20,.035,shade,false,0,'pane');
    place(hx,terrace+hh+1.70,hz,.62,.54,.62,'#344555',true,0,'cone');
    place(hx,terrace+hh+2.02,hz,.05,.18,.05,'#e1ba64',false);
    // Tall stone hall chimney + buttresses + glowing gothic banquet windows.
    place(hx+hw*.36,terrace+hh+.78,hz-hd*.28,.28,1.24,.28,masonry[2]);
    place(hx+hw*.36,terrace+hh+1.42,hz-hd*.28,.35,.09,.35,trim);
    for (const dx of [-.66,0,.66]) {
      place(hx+dx,terrace+hh*.56,hz+hd/2+.02,.34,.74,.05,trim);
      place(hx+dx,terrace+hh*.56,hz+hd/2+.05,.20,.62,.035,shade,false,0,'pane');
    }
    for (const dx of [-.98,-.33,.33,.98]) {
      place(hx+dx,terrace+hh*.46,hz+hd/2+.04,.14,hh*.88,.12,masonry[2]);
    }

    // 7. Building 4 — West Royal Castle Chapel with stone bell steeple & golden cross.
    const cx=x-2.56, cz=z+.02, cw=2.04, cd=1.28, ch=1.98;
    place(cx,terrace+.15,cz,cw+.16,.32,cd+.16,masonry[2]);
    place(cx,terrace+ch/2,cz,cw,ch,cd,masonry[0]);
    place(cx,terrace+ch-.04,cz,cw+.12,.10,cd+.12,trim);
    place(cx,terrace+ch+.54,cz,cw+.22,1.02,cd+.20,'#3b4c5c',true,0,'gable');
    place(cx,terrace+ch+1.06,cz,cw+.26,.06,.09,'#6b7882');
    for (const dx of [-.56,0,.56]) {
      place(cx+dx,terrace+ch*.56,cz+cd/2+.02,.28,.72,.05,trim);
      place(cx+dx,terrace+ch*.56,cz+cd/2+.05,.16,.60,.035,shade,false,0,'pane');
    }
    for (const dx of [-.88,-.28,.28,.88]) {
      place(cx+dx,terrace+ch*.46,cz+cd/2+.04,.13,ch*.88,.12,masonry[2]);
    }
    // Slender stone chapel bell steeple crowned with steep spire & golden cross.
    const stx=cx+.74, stz=cz-.10, sth=3.26;
    place(stx,terrace+sth/2,stz,.70,sth,.70,masonry[1]);
    place(stx,terrace+sth-.52,stz,.78,.09,.78,trim);
    place(stx,terrace+sth-.22,stz+.36,.22,.36,.04,shade,false,0,'pane');
    place(stx,terrace+sth+.58,stz,.88,1.14,.88,'#354656',true,0,'cone');
    place(stx,terrace+sth+1.26,stz,.045,.30,.045,'#e1ba64',false);
    place(stx,terrace+sth+1.31,stz,.20,.045,.045,'#e1ba64',false);

    // 8. Building 5 — Warm Timber-Framed Inner Bailey Courtyard Wings (Guardhouse & Solar Gallery).
    for (const [side,roofColor] of [[-1,'#8f4d39'],[1,'#765843']]) {
      const wx=x+side*2.46, wz=z+1.06, ww=1.98, wd=.78, wh=1.26;
      const lowerH=wh*.48, upperH=wh-lowerH;
      place(wx,terrace+lowerH/2,wz,ww,lowerH,wd,masonry[1]);
      place(wx,terrace+lowerH,wz,ww+.10,.07,wd+.10,timber,false);
      place(wx,terrace+lowerH+upperH/2,wz,ww+.08,upperH,wd+.08,plaster);
      for (const ox of [-.92,-.30,.30,.92]) {
        place(wx+ox,terrace+lowerH+upperH/2,wz-wd/2-.05,.055,upperH,.05,timber,false);
      }
      for (const ox of [-.58,0,.58]) {
        place(wx+ox,terrace+lowerH+upperH*.54,wz-wd/2-.06,.16,.18,.03,shade,false,0,'pane');
        place(wx+ox,terrace+lowerH*.48,wz-wd/2-.02,.26,.44,.04,shade,false);
      }
      // Pitched lean-to courtyard roof sloping inward toward the bailey.
      place(wx,terrace+wh+.28,wz,ww+.16,.56,wd+.22,roofColor,true,Math.PI,'lean');
    }

    // 9. Inner Bailey Octagonal Stone Courtyard Fountain / Wellhead.
    const fy=terrace+.04, fz=z+.98;
    place(x,fy+.18,fz,.82,.36,.82,masonry[2],true,0,'ring');
    place(x,fy+.36,fz,.88,.08,.88,trim,true,0,'ring');
    place(x,fy+.14,fz,.58,.05,.58,'#578998',false,0,'round');
    place(x,fy+.44,fz,.18,.52,.18,trim,true,0,'oct');

    // 10. Royal Flagpole rising through the Great Royal Donjon to KEEP_FLAG_HEIGHT.
    const poleBottom=terrace+body+.75, poleTop=base+KEEP_FLAG_HEIGHT+.50;
    place(x,(poleBottom+poleTop)/2,z,.10,poleTop-poleBottom,.10,timber,false);
    place(x,poleTop+.06,z,.18,.18,.18,'#e1ba64',false,0,'round');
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
      if (i) curtain(perimeter[i-1],[x,z],i,1.48,false);
      if (!i || i===perimeter.length-1) continue;
      const roofed=i%3===1, y=ground(x,z);
      tower(x,z,1.32,2.38,y,true,roofed,{machicolations:roofed,bannerColor:roofed ? banner : null,spireRatio:1.18});
    }
    gatehouse(0,cityGate,1.6,2.85,banner,true,false);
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
    const stoneLower=level>=4 && (!outer ? archetype!==2 : archetype===4);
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
    if (id==='castle' && level>=4) {
      const drawCastle=level===5 ? grandCastle : keep;
      if (!previewId) {
        drawCastle();
        return;
      }
      const source=villageBuildings.castle, base=ground(x,z);
      const draw=rotatedPlace(x,z,yaw);
      const prev=place, floor=ground;
      ground=()=>0;
      place=(u,y,v,w,h,d,color,snow,angle,shape)=>draw(x+(u-source.x),base+y,
        z+(v-source.depth),w,h,d,color,snow,angle,shape);
      drawCastle();
      place=prev;
      ground=floor;
    } else if (id==='chapel') {
      const source=villagePoints.chapel, base=ground(x,z);
      const draw=rotatedPlace(x,z,yaw);
      // Transform the chapel's nave, tower and yard around a single ground pivot.
      const prev=place, floor=ground;
      ground=()=>0;
      place=(u,y,v,w,h,d,color,snow,angle,shape)=>draw(x+(u-source.x),base+y,
        z+(v-source.depth+.95),w,h,d,color,snow,angle,shape);
      church();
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
    // Tall, buttressed and machicolated citadel ramparts rise clearly above the
    // outer town walls, reinforced by conical-spire, hoarded and crenellated bastions.
    innerWall.slice(0,-1).forEach((start,i)=>curtain(start,innerWall[i+1],i,1.82,true));
    for (const [idx,i] of innerTowers.entries()) {
      const mode=idx%3;
      const hoarding=mode===2;
      const conical=mode===1;
      const h=conical ? 2.95 : hoarding ? 2.68 : 2.75;
      tower(...innerWall[i],1.30,h,undefined,true,conical,{
        machicolations:true,
        hoarding,
        bannerColor:mode!==2 ? banner : null,
        spireRatio:1.36
      });
    }
    gatehouse(0,gate,1.38,2.95,banner,true,true);
    for (const side of [-1,1]) {
      torch(side*1.35,-3.7);
      // Heraldic citadel standards flanking the castle stairs.
      const sx=side*1.58, sz=-3.92, sy=ground(sx,sz);
      place(sx,sy+.14,sz,.24,.28,.24,masonry[2]);
      place(sx,sy+1.16,sz,.07,2.04,.07,timber,false);
      place(sx,sy+2.20,sz,.12,.12,.12,'#e1ba64',false,0,'round');
      place(sx-side*.24,sy+1.78,sz,.44,.64,.04,banner,false);
      place(sx-side*.24,sy+2.10,sz,.48,.05,.07,oak,false);
    }
  }
  if (level>=3) for (const side of [-1,1]) torch(side*.86,5.22);
  for (const lane of layout.paths) {
    for (let i=1;i<lane.length;i++) pave(lane[i-1],lane[i],level>=4 ? .6 : .48,level>=4 ? cobbles : dirt);
  }
  if (level<=3) pave(layout.innerNodes?.castle??[0,-2.72],[0,-4.45],.52,dirt);
  innerYards();
  for (const home of layout.remainingHouses) residence(home);
  for (const [id,pose] of Object.entries(locations)) building(id,pose);

  // Build organic cobbled medieval squares (gate courts & crossroads) instead
  // of flooding the entire city interior with flat stone pavement.
  const plazas=[];
  if (level>=4) {
    const innerCross=layout.innerNodes?.lowerCross??[0,2.2];
    const castleCourt=layout.innerNodes?.castle??[0,-2.72];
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
    plazas.push(square(castleCourt[0],castleCourt[1],1.35,.95));
  }
  if (level===5 && layout.plazas) plazas.push(...layout.plazas);
  const boundary=level===5 ? perimeter : level===4 ? innerWall : null;
  return {perimeter:boundary,greens,torches,plazas};
}
