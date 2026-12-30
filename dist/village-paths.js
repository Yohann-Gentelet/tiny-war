import {lotPosition,overlaps,plot,pointInPolygon,polygonEdgeDistance,villageRandom,VILLAGE_GATE_DEPTH,wardPoints} from './village-wards.js?v=houses1';
import {campfire,canPlace,castleBoxes,castlePose,entrance,houseFor,housePose,replacedHouses,shopScale} from './village-placement.js?v=houses2';

function pointInBox(box,x,z,margin=0) {
  const dx=x-box.x, dz=z-box.z;
  return Math.abs(dx*box.c+dz*box.s)<box.w+margin && Math.abs(dz*box.c-dx*box.s)<box.d+margin;
}

// Lightweight spatial hash keeps overlap & doorway-accessibility checks O(1)
// even with 500+ tightly packed medieval houses.
function createGrid(cellSize=2.4) {
  const cells=new Map();
  const key=(cx,cz)=>cx*4096+cz;
  function span(x,z,r) {
    return [Math.floor((x-r)/cellSize),Math.floor((x+r)/cellSize),
      Math.floor((z-r)/cellSize),Math.floor((z+r)/cellSize)];
  }
  return {
    add(item,x,z,r) {
      const [x0,x1,z0,z1]=span(x,z,r);
      for (let cx=x0;cx<=x1;cx++) for (let cz=z0;cz<=z1;cz++) {
        const k=key(cx,cz);
        let bucket=cells.get(k);
        if (!bucket) cells.set(k,bucket=[]);
        bucket.push(item);
      }
    },
    query(x,z,r) {
      const [x0,x1,z0,z1]=span(x,z,r);
      const out=[], seen=new Set();
      for (let cx=x0;cx<=x1;cx++) for (let cz=z0;cz<=z1;cz++) {
        const bucket=cells.get(key(cx,cz));
        if (!bucket) continue;
        for (const item of bucket) if (!seen.has(item)) { seen.add(item); out.push(item); }
      }
      return out;
    }
  };
}

function approachClear(street,door,boxGrid) {
  const dx=door[0]-street[0], dz=door[1]-street[1];
  const mx=(street[0]+door[0])/2, mz=(street[1]+door[1])/2;
  const rad=Math.hypot(dx,dz)/2+1.0;
  const nearby=boxGrid.query(mx,mz,rad);
  if (!nearby.length) return true;
  const steps=Math.max(4,Math.ceil(Math.hypot(dx,dz)/.18));
  for (let i=1;i<steps;i++) {
    const t=i/steps;
    const x=street[0]+dx*t, z=street[1]+dz*t;
    for (const box of nearby) {
      if (pointInBox(box,x,z,.01)) return false;
    }
  }
  return true;
}

function blocksAnyApproach(newBox,approachGrid) {
  const rad=Math.hypot(newBox.w,newBox.d)+1.4;
  const nearby=approachGrid.query(newBox.x,newBox.z,rad);
  for (const {street,door} of nearby) {
    const dx=door[0]-street[0], dz=door[1]-street[1];
    const steps=Math.max(4,Math.ceil(Math.hypot(dx,dz)/.18));
    for (let i=1;i<steps;i++) {
      const t=i/steps;
      if (pointInBox(newBox,street[0]+dx*t,street[1]+dz*t,.01)) return true;
    }
  }
  return false;
}

// Roll authentic medieval burgage sizes: from tiny cottages and narrow deep
// burgage townhouses up to broad L-shaped/courtyard compounds and double houses.
function pickPlotSizes(random,mainStreet) {
  const r=random();
  if (mainStreet && r<.18) return [[1.16+random()*.28, .94+random()*.24],[.90+random()*.22, .80+random()*.18],[.66+random()*.16, .62+random()*.14]];
  if (r<.38) return [[.68+random()*.18, .96+random()*.26],[.70+random()*.16, .70+random()*.16]];
  if (r<.64) return [[.88+random()*.24, .78+random()*.20],[.68+random()*.16, .64+random()*.14]];
  if (r<.82) return [[1.08+random()*.24, .74+random()*.16],[.74+random()*.16, .66+random()*.14]];
  return [[.62+random()*.16, .58+random()*.14]];
}

// Every house owns a permanent street node. Changing occupants never
// changes the road geometry, its junctions or the facing of a doorstep.
export function settleHouses(plan,attempt=0) {
  const random=villageRandom((plan.seed^0x985ca0d5^Math.imul(attempt,0x9e3779b1))>>>0);
  const houses=[], paths=[], infrastructure=plan.infrastructure.slice();
  const fire=plot(campfire.x,campfire.depth,1.76,1.64);
  const gate=plot(0,VILLAGE_GATE_DEPTH,2.4,2.95);
  const castleReserved=castleBoxes();
  infrastructure.push(fire,gate,...castleReserved);
  const citadel=plan.citadel;

  function add(x,depth,yaw,street,apron,outer=false,width=.90,length=.80,attached=false) {
    const box=plot(x,depth,width,length,yaw);
    const home={x,depth,yaw,street,apron,outer,box,attached,style:Math.floor(random()*65536)};
    houses.push(home);
    return home;
  }

  // Gently curving medieval high street from the south gate past the
  // central hearth green up to the fixed castle forecourt.
  const gateNode=[0,VILLAGE_GATE_DEPTH];
  const gateStop=[0,5.12];
  const lowerCross=[(random()-.5)*.62,2.35+(random()-.5)*.28];
  const firesideNode=[.12+random()*.32,.35+(random()-.5)*.18];
  const hearthNode=[.12+random()*.32,-1.35+(random()-.5)*.18];
  const upperCross=[(random()-.5)*.62,-1.82+(random()-.5)*.16];
  const castleNode=[0,-2.72];
  const main=[gateNode,gateStop,lowerCross,firesideNode,hearthNode,upperCross,castleNode];

  const mainSegments=[];
  for (let i=1;i<main.length;i++) {
    const [x1,z1]=main[i-1], [x2,z2]=main[i];
    const len=Math.hypot(x2-x1,z2-z1), ang=Math.atan2(z2-z1,x2-x1);
    infrastructure.push(plot((x1+x2)/2,(z1+z2)/2,len+.1,.52,ang));
    mainSegments.push({from:main[i-1],to:main[i],len,ang,nodes:[],spine:true,index:i});
  }

  // Grow asymmetric curving medieval side lanes from the lower and upper
  // crossroads, following the organic shape of the inner settlement.
  const laneGroups=[];
  const innerSegments=[];
  function growLane(origin,side,upper) {
    const nodes=[origin], segs=[];
    let [cx,cz]=origin;
    let heading=(side>0 ? 0 : Math.PI)+(random()-.5)*(upper ? .12 : .26);
    for (let step=0;step<4;step++) {
      const segLen=1.65+random()*.42;
      let bend=(random()-.5)*(upper && step<2 ? .14 : .34);
      if (upper && cz>-1.55) bend+=(side>0 ? -.18 : .18);
      if (!upper && cz<1.7) bend+=(side>0 ? .22 : -.22);
      if (!upper && cz>3.2) bend+=(side>0 ? -.24 : .24);
      if (upper && cz<-2.1) bend+=(side>0 ? .24 : -.24);
      heading+=bend;
      const nx=cx+Math.cos(heading)*segLen, nz=cz+Math.sin(heading)*segLen;
      if (!pointInPolygon(citadel,nx,nz) || polygonEdgeDistance(citadel,nx,nz)<.92) break;
      if (Math.hypot(nx,nz-4.3)<1.35) break;
      const next=[nx,nz];
      const ang=Math.atan2(nz-cz,nx-cx);
      const roadBox=plot((cx+nx)/2,(cz+nz)/2,segLen+.1,.48,ang);
      if (overlaps(roadBox,fire) || overlaps(roadBox,gate) || castleReserved.some(b=>overlaps(roadBox,b))) break;
      infrastructure.push(roadBox);
      nodes.push(next);
      const seg={from:[cx,cz],to:next,len:segLen,ang,nodes:[],upper,close:false};
      segs.push(seg);
      innerSegments.push(seg);
      cx=nx; cz=nz;
    }
    if (segs.length) laneGroups.push({nodes,segments:segs});
  }

  growLane(lowerCross,-1,false);
  growLane(lowerCross,1,false);
  growLane(upperCross,-1,true);
  growLane(upperCross,1,true);

  // Connect a wall-hugging northern rampart lane (chemin de ronde) from one
  // upper-lane end alongside the fixed castle, stopping clear of its motte.
  const sideChoice=random()<.5 ? 2 : 3;
  const startEnd=laneGroups[sideChoice]?.nodes.at(-1);
  if (startEnd && Math.abs(startEnd[0])>=4.6 && attempt<12) {
    const sx=Math.sign(startEnd[0]) || 1;
    const contour=[];
    for (const [wx,wz] of citadel) {
      if (wz>startEnd[1]-.4 || Math.sign(wx)!==sx) continue;
      const dist=Math.hypot(wx,wz+1.2);
      const pull=Math.max(.89,(dist-.56)/Math.max(1,dist));
      const nx=wx*pull, nz=-1.2+(wz+1.2)*pull;
      if (pointInPolygon(citadel,nx,nz) && polygonEdgeDistance(citadel,nx,nz)>=.44) {
        contour.push([nx,nz,Math.atan2(nz+1.2,nx)]);
      }
    }
    const startAng=Math.atan2(startEnd[1]+1.2,startEnd[0]);
    const wrap=a=>((a-startAng)*(sx<0 ? 1 : -1)+Math.PI*4)%(Math.PI*2);
    contour.sort((a,b)=>wrap(a[2])-wrap(b[2]));
    const northPts=contour.map(([x,z])=>[x,z]);
    if (northPts.length>=2) {
      const arcNodes=[startEnd,...northPts];
      const arcSegs=[];
      for (let i=1;i<arcNodes.length;i++) {
        const a=arcNodes[i-1], b=arcNodes[i];
        const len=Math.hypot(b[0]-a[0],b[1]-a[1]);
        if (len<.6) continue;
        const ang=Math.atan2(b[1]-a[1],b[0]-a[0]);
        const rBox=plot((a[0]+b[0])/2,(a[1]+b[1])/2,len+.04,.30,ang);
        if (castleReserved.some(b=>overlaps(rBox,b))) break;
        infrastructure.push(rBox);
        const seg={from:a,to:b,len,ang,nodes:[],upper:false,close:true,rampart:true};
        arcSegs.push(seg);
        innerSegments.push(seg);
      }
      if (arcSegs.length) laneGroups.push({nodes:arcNodes.slice(0,arcSegs.length+1),segments:arcSegs});
    }
  }

  // Carve narrow winding pedestrian closes (wynds) off the lower lanes and
  // central green into deeper backlands, keeping the northern manor block
  // clear of internal crossing roads so the Keep fits cleanly.
  const innerCloseTips=[];
  const innerRoadBoxes=infrastructure.slice(plan.infrastructure.length);
  let innerCloseCount=0;
  function tryInnerClose(parentSeg,t,side,length) {
    if (innerCloseCount>=(attempt<8 ? 2 : 1)) return false;
    const start=[parentSeg.from[0]+t*(parentSeg.to[0]-parentSeg.from[0]),
      parentSeg.from[1]+t*(parentSeg.to[1]-parentSeg.from[1])];
    const ang=parentSeg.ang+side*Math.PI/2+(random()-.5)*.32;
    const end=[start[0]+Math.cos(ang)*length,start[1]+Math.sin(ang)*length];
    if (end[1]<-1.8 && Math.abs(end[0])<6.4) return false;
    if (Math.hypot(end[0],end[1]-4.3)<1.4 || Math.hypot(end[0],end[1]-4.6)<1.4) return false;
    if (!pointInPolygon(citadel,end[0],end[1]) || polygonEdgeDistance(citadel,end[0],end[1])<1.05) return false;
    const mid=[(start[0]+end[0])/2,(start[1]+end[1])/2];
    const roadBox=plot(mid[0],mid[1],length+.06,.38,ang);
    const trim=.52;
    const probeLen=Math.max(.3,length-trim);
    const probeBox=plot(start[0]+Math.cos(ang)*(trim+probeLen/2),start[1]+Math.sin(ang)*(trim+probeLen/2),probeLen,1.55,ang);
    if (overlaps(roadBox,fire) || overlaps(roadBox,gate) || castleReserved.some(b=>overlaps(roadBox,b))) return false;
    if (innerRoadBoxes.some(other=>overlaps(probeBox,other))) return false;
    infrastructure.push(roadBox);
    innerRoadBoxes.push(roadBox);
    parentSeg.nodes.push({t,street:start});
    const seg={from:start,to:end,len:length,ang,nodes:[],upper:false,close:true};
    innerSegments.push(seg);
    laneGroups.push({nodes:[start,end],segments:[seg]});
    innerCloseTips.push({point:end,ang,seg});
    innerCloseCount++;
    return true;
  }

  for (const seg of innerSegments.slice()) {
    if (seg.len<1.3 || seg.upper || seg.rampart) continue;
    for (const side of [1,-1]) {
      if (tryInnerClose(seg,.38+random()*.32,side,2.0+random()*1.1)) break;
    }
  }
  for (const seg of mainSegments.slice(2,4)) {
    tryInnerClose(seg,.45+random()*.2,-1,2.2+random()*1.0);
  }

  // Build spatial grids for fast O(1) inner placement checks.
  const infraGrid=createGrid(2.6);
  for (const box of infrastructure) infraGrid.add(box,box.x,box.z,Math.hypot(box.w,box.d));
  const innerBoxGrid=createGrid(2.2);
  const innerAppGrid=createGrid(2.2);

  function addInnerHouse(x,depth,yaw,street,apron,w,l,attached,seg) {
    const houseBox=plot(x,depth,w,l,yaw);
    const door=lotPosition({x,depth,yaw},0,l/2+.04);
    innerBoxGrid.add(houseBox,x,depth,Math.hypot(w,l)/2);
    innerAppGrid.add({street,door},(street[0]+door[0])/2,(street[1]+door[1])/2,Math.hypot(street[0]-door[0],street[1]-door[1])/2+.2);
    if (seg) seg.nodes.push({t:Math.hypot(street[0]-seg.from[0],street[1]-seg.from[1])/seg.len,street});
    add(x,depth,yaw,street,apron,false,w,l,attached);
    return houseBox;
  }

  function placeAlongInner(seg,sides=[-1,1]) {
    const {from:[x1,z1],to:[x2,z2],len,ang,upper,close,rampart}=seg;
    const dx=x2-x1, dz=z2-z1;
    const halfW=close ? .20 : .25;
    for (const side of sides) {
      const baseYaw=ang+(side>0 ? Math.PI : 0);
      const keepSide=upper && Math.cos(baseYaw)>0;
      let d=.04+random()*.12;
      let runLeft=0, runApron=0, prevW=0, prevBox=null, prevRightTouch=false;
      while (d<len-.1) {
        if (runLeft<=0) {
          runLeft=random()<.64 ? 2+Math.floor(random()*3) : 1;
          // Leave >= halfW + 0.14 apron so canPlace's 0.09 padding clears the house's own lane.
          runApron=halfW+(keepSide ? .15+random()*.07 : .15+random()*.16);
          prevW=0;
          prevBox=null;
          prevRightTouch=false;
        }
        const attached=runLeft>1 || prevRightTouch;
        const sizeList=pickPlotSizes(random,!close || rampart);
        let placed=false;
        for (const [w,l] of sizeList) {
          const stepD=prevW ? d+w/2-.01 : d+w/2;
          if (stepD>len-.08) continue;
          const skew=attached
            ? (random()-.5)*(keepSide ? .05 : .09)
            : (random()-.5)*(keepSide ? .14 : .36);
          const yaw=baseYaw+skew;
          const apron=attached ? Math.max(halfW+.14,runApron+(random()-.5)*.05) : Math.max(halfW+.14,runApron+random()*.10);
          const t=stepD/len;
          const street=[x1+t*dx,z1+t*dz];
          const [x,depth]=lotPosition({x:street[0],depth:street[1],yaw},0,-apron-l/2);
          const clearApproach=Math.hypot(x,depth-4.3)>=1.24 && Math.hypot(x,depth-4.6)>=1.24;
          if (!clearApproach || !pointInPolygon(citadel,x,depth) || polygonEdgeDistance(citadel,x,depth)<.50) continue;
          const roadClear=plot(x,depth,w+.05,l+.05,yaw);
          const rRad=Math.hypot(w,l)/2+.15;
          if (infraGrid.query(x,depth,rRad).some(other=>overlaps(roadClear,other))) continue;
          const testBox=plot(x,depth,w-.02,l+.02,yaw);
          const strictBox=plot(x,depth,w+.02,l+.02,yaw);
          const hitOther=innerBoxGrid.query(x,depth,rRad).some(other=>other===prevBox ? overlaps(testBox,other) : overlaps(strictBox,other));
          if (hitOther) continue;
          const door=lotPosition({x,depth,yaw},0,l/2+.04);
          if (!approachClear(street,door,innerBoxGrid)) continue;
          const houseBox=plot(x,depth,w,l,yaw);
          if (blocksAnyApproach(houseBox,innerAppGrid)) continue;

          prevBox=addInnerHouse(x,depth,yaw,street,apron,w,l,attached,seg);
          prevW=w;
          prevRightTouch=runLeft>1;
          runLeft--;
          d=stepD+w/2+(runLeft>0 ? 0 : close ? .20+random()*.20 : .42+random()*.22);
          placed=true;
          break;
        }
        if (!placed) {
          runLeft=0;
          prevW=0;
          prevBox=null;
          prevRightTouch=false;
          d+=.20;
        }
      }
    }
  }

  for (const seg of innerSegments) placeAlongInner(seg);
  for (const seg of mainSegments.slice(2,4)) placeAlongInner(seg,[-1,1]);

  // Add cozy courtyard houses fanning organically around dead-end inner closes & tips.
  const innerCourts=[...innerCloseTips,
    ...laneGroups.slice(0,2).map(g=>({point:g.nodes.at(-1),ang:g.segments.at(-1).ang}))];
  for (const {point,ang} of innerCourts) {
    for (const fan of [-1.15,-.35,.35,1.15]) {
      const dir=ang+fan+(random()-.5)*.22;
      const yaw=Math.atan2(Math.cos(dir),-Math.sin(dir));
      for (const [w,l] of pickPlotSizes(random,false)) {
        const apron=.34+random()*.18;
        const [x,depth]=lotPosition({x:point[0],depth:point[1],yaw},0,-apron-l/2);
        if (Math.hypot(x,depth-4.3)<1.24 || Math.hypot(x,depth-4.6)<1.24) continue;
        if (!pointInPolygon(citadel,x,depth) || polygonEdgeDistance(citadel,x,depth)<.50) continue;
        const roadClear=plot(x,depth,w+.05,l+.05,yaw);
        const houseBox=plot(x,depth,w,l,yaw);
        const strictBox=plot(x,depth,w+.02,l+.02,yaw);
        const rRad=Math.hypot(w,l)/2+.15;
        if (infraGrid.query(x,depth,rRad).some(other=>overlaps(roadClear,other))) continue;
        if (innerBoxGrid.query(x,depth,rRad).some(other=>overlaps(strictBox,other))) continue;
        const door=lotPosition({x,depth,yaw},0,l/2+.04);
        if (!approachClear(point,door,innerBoxGrid) || blocksAnyApproach(houseBox,innerAppGrid)) continue;
        addInnerHouse(x,depth,yaw,point,apron,w,l,false,null);
        break;
      }
    }
  }

  // Second pass along inner closes & rampart lane: tuck compact cottages into
  // remaining nooks while preserving detached single-house yards along main lanes.
  for (const seg of innerSegments) {
    if (!seg.close) continue;
    const {from:[x1,z1],to:[x2,z2],len,ang,close}=seg;
    const dx=x2-x1, dz=z2-z1, halfW=close ? .20 : .25;
    for (const side of [-1,1]) {
      const baseYaw=ang+(side>0 ? Math.PI : 0);
      for (let d=.22;d<len-.18;d+=.48) {
        const w=.60+random()*.16, l=.56+random()*.16;
        const yaw=baseYaw+(random()-.5)*.26;
        const apron=halfW+.14+random()*.12;
        const t=d/len;
        const street=[x1+t*dx,z1+t*dz];
        const [x,depth]=lotPosition({x:street[0],depth:street[1],yaw},0,-apron-l/2);
        if (Math.hypot(x,depth-4.3)<1.24 || Math.hypot(x,depth-4.6)<1.24) continue;
        if (!pointInPolygon(citadel,x,depth) || polygonEdgeDistance(citadel,x,depth)<.50) continue;
        const roadClear=plot(x,depth,w+.05,l+.05,yaw);
        const strictBox=plot(x,depth,w+.04,l+.04,yaw);
        const rRad=Math.hypot(w,l)/2+.15;
        if (infraGrid.query(x,depth,rRad).some(other=>overlaps(roadClear,other)) ||
            innerBoxGrid.query(x,depth,rRad).some(other=>overlaps(strictBox,other))) continue;
        const door=lotPosition({x,depth,yaw},0,l/2+.04);
        const houseBox=plot(x,depth,w,l,yaw);
        if (!approachClear(street,door,innerBoxGrid) || blocksAnyApproach(houseBox,innerAppGrid)) continue;
        addInnerHouse(x,depth,yaw,street,apron,w,l,false,seg);
      }
    }
  }

  // Rebuild each inner lane & close polyline with all permanent house street nodes in order.
  for (const group of laneGroups) {
    const poly=[group.nodes[0]];
    for (const seg of group.segments) {
      seg.nodes.sort((a,b)=>a.t-b.t);
      for (const entry of seg.nodes) poly.push(entry.street);
      poly.push(seg.to);
    }
    paths.push(poly);
  }
  const mainPoly=[main[0]];
  for (const seg of mainSegments) {
    seg.nodes.sort((a,b)=>a.t-b.t);
    for (const entry of seg.nodes) mainPoly.push(entry.street);
    mainPoly.push(seg.to);
  }
  paths.push(mainPoly);

  // Outer wards: reserve walls, streets, stalls, wells, worker homes and the
  // doorway aprons of ward shops — while allowing dense medieval rowhouses to
  // fill unbuilt shop frontages (automatically cleared by replacedHouses when built).
  const outerReserved=[...plan.infrastructure,gate];
  for (const lot of Object.values(plan.homes)) {
    outerReserved.push(plot(lot.x,lot.depth,lot.width,lot.length,lot.yaw));
  }
  for (const lot of Object.values(plan.points)) {
    // Protect only the shop's doorway approach apron so approaches stay clear if built.
    const pos=lotPosition(lot,0,lot.length/2-.15);
    const mx=(lot.street[0]+pos[0])/2, mz=(lot.street[1]+pos[1])/2;
    const dLen=Math.hypot(lot.street[0]-pos[0],lot.street[1]-pos[1]);
    outerReserved.push(plot(mx,mz,.72,dLen+.2,lot.yaw));
  }
  const resGrid=createGrid(2.8);
  for (const box of outerReserved) resGrid.add(box,box.x,box.z,Math.hypot(box.w,box.d));

  const outerBoxGrid=createGrid(2.2);
  const outerAppGrid=createGrid(2.2);
  const outerHouseBoxes=[];

  function addOuterHouse(x,depth,yaw,street,apron,w,l,attached,road,t) {
    const houseBox=plot(x,depth,w,l,yaw);
    const door=lotPosition({x,depth,yaw},0,l/2+.04);
    outerHouseBoxes.push(houseBox);
    outerBoxGrid.add(houseBox,x,depth,Math.hypot(w,l)/2);
    outerAppGrid.add({street,door},(street[0]+door[0])/2,(street[1]+door[1])/2,Math.hypot(street[0]-door[0],street[1]-door[1])/2+.2);
    if (road) (road.houseNodes??=[]).push({street,t});
    add(x,depth,yaw,street,apron,true,w,l,attached);
    return houseBox;
  }

  // Keep permanent center cottages on worker-home & shop frontages for clean migration.
  for (const lot of [...Object.values(plan.points),...Object.values(plan.homes)]) {
    const {x,depth,yaw,street}=lot;
    const w=.96+random()*.22, l=.86+random()*.12;
    addOuterHouse(x,depth,yaw,street,Math.hypot(street[0]-x,street[1]-depth)-lot.length/2+.18,w,l,false,null,0);
  }

  const closeTips=[];
  for (const road of plan.streets) {
    const halfW=road.width/2;
    const isMain=!road.close;
    for (const side of [-1,1]) {
      const baseYaw=road.angle+(side>0 ? Math.PI : 0);
      let d=.22+random()*.18;
      let runLeft=0, runApron=0, prevW=0, prevBox=null, prevRightTouch=false;
      while (d<road.length-.14) {
        if (runLeft<=0) {
          // Dense medieval urban terraces: 3-6 stuck-together houses with occasional detached yards.
          runLeft=random()<.82 ? 3+Math.floor(random()*4) : 1;
          runApron=halfW+.16+random()*.18;
          prevW=0;
          prevBox=null;
          prevRightTouch=false;
        }
        const attached=runLeft>1 || prevRightTouch;
        const sizeList=pickPlotSizes(random,isMain);
        let placed=false;
        for (const [w,l] of sizeList) {
          const stepD=prevW ? d+w/2-.01 : d;
          if (stepD>road.length-.10) continue;
          const skew=attached ? (random()-.5)*.08 : (random()-.5)*.38;
          const yaw=baseYaw+skew;
          const apron=attached ? Math.max(halfW+.15,runApron+(random()-.5)*.06) : runApron+random()*.14;
          const t=stepD/road.length;
          const street=[road.from[0]+t*road.dx,road.from[1]+t*road.dz];
          const [x,depth]=lotPosition({x:street[0],depth:street[1],yaw},0,-apron-l/2);
          if (pointInPolygon(citadel,x,depth) || !pointInPolygon(plan.perimeter,x,depth)) continue;
          if (polygonEdgeDistance(plan.perimeter,x,depth)<.62 || polygonEdgeDistance(citadel,x,depth)<.54) continue;
          const clearReserved=plot(x,depth,w+.14,l+.14,yaw);
          const rRad=Math.hypot(w,l)/2+.22;
          if (resGrid.query(x,depth,rRad).some(other=>overlaps(clearReserved,other))) continue;
          const testBox=plot(x,depth,w-.02,l+.02,yaw);
          const strictBox=plot(x,depth,w+.02,l+.02,yaw);
          const hitOther=outerBoxGrid.query(x,depth,rRad).some(other=>other===prevBox ? overlaps(testBox,other) : overlaps(strictBox,other));
          if (hitOther) continue;
          const door=lotPosition({x,depth,yaw},0,l/2+.04);
          if (!approachClear(street,door,outerBoxGrid)) continue;
          const houseBox=plot(x,depth,w,l,yaw);
          if (blocksAnyApproach(houseBox,outerAppGrid)) continue;

          prevBox=addOuterHouse(x,depth,yaw,street,apron,w,l,attached,road,t);
          prevW=w;
          prevRightTouch=runLeft>1;
          runLeft--;
          d=stepD+w/2+(runLeft>0 ? 0 : attached ? .14+random()*.20 : .40+random()*.24);
          placed=true;
          break;
        }
        if (!placed) {
          runLeft=0;
          prevW=0;
          prevBox=null;
          prevRightTouch=false;
          d+=.20;
        }
      }
    }
    if (road.close) closeTips.push(road);
  }

  // Courtyard houses fanning organically around dead-end outer close tips.
  const endpoints=new Set(plan.streets.map(s=>s.from));
  for (const road of closeTips) {
    if (endpoints.has(road.to)) continue;
    const tip=road.to;
    for (const fan of [-1.15,-.38,.38,1.15]) {
      const dir=road.angle+fan+(random()-.5)*.22;
      const yaw=Math.atan2(Math.cos(dir),-Math.sin(dir));
      for (const [w,l] of pickPlotSizes(random,false)) {
        const apron=road.width/2+.20+random()*.18;
        const [x,depth]=lotPosition({x:tip[0],depth:tip[1],yaw},0,-apron-l/2);
        if (pointInPolygon(citadel,x,depth) || !pointInPolygon(plan.perimeter,x,depth)) continue;
        if (polygonEdgeDistance(plan.perimeter,x,depth)<.62 || polygonEdgeDistance(citadel,x,depth)<.54) continue;
        const clearReserved=plot(x,depth,w+.14,l+.14,yaw);
        const strictBox=plot(x,depth,w+.02,l+.02,yaw);
        const houseBox=plot(x,depth,w,l,yaw);
        const rRad=Math.hypot(w,l)/2+.22;
        if (resGrid.query(x,depth,rRad).some(other=>overlaps(clearReserved,other))) continue;
        if (outerBoxGrid.query(x,depth,rRad).some(other=>overlaps(strictBox,other))) continue;
        const door=lotPosition({x,depth,yaw},0,l/2+.04);
        if (!approachClear(tip,door,outerBoxGrid) || blocksAnyApproach(houseBox,outerAppGrid)) continue;
        addOuterHouse(x,depth,yaw,tip,apron,w,l,false,null,0);
        break;
      }
    }
  }

  // Second pass along outer streets, ramparts & closes: pack compact medieval
  // cottages & burgage slivers into every remaining legal frontage gap.
  for (const road of plan.streets) {
    const halfW=road.width/2;
    for (const side of [-1,1]) {
      const baseYaw=road.angle+(side>0 ? Math.PI : 0);
      for (let d=.24;d<road.length-.20;d+=.44) {
        const w=.60+random()*.18, l=.56+random()*.18;
        const yaw=baseYaw+(random()-.5)*.28;
        const apron=halfW+.16+random()*.16;
        const t=d/road.length;
        const street=[road.from[0]+t*road.dx,road.from[1]+t*road.dz];
        const [x,depth]=lotPosition({x:street[0],depth:street[1],yaw},0,-apron-l/2);
        if (pointInPolygon(citadel,x,depth) || !pointInPolygon(plan.perimeter,x,depth)) continue;
        if (polygonEdgeDistance(plan.perimeter,x,depth)<.62 || polygonEdgeDistance(citadel,x,depth)<.54) continue;
        const clearReserved=plot(x,depth,w+.14,l+.14,yaw);
        const strictBox=plot(x,depth,w+.03,l+.03,yaw);
        const rRad=Math.hypot(w,l)/2+.22;
        if (resGrid.query(x,depth,rRad).some(other=>overlaps(clearReserved,other))) continue;
        if (outerBoxGrid.query(x,depth,rRad).some(other=>overlaps(strictBox,other))) continue;
        const door=lotPosition({x,depth,yaw},0,l/2+.04);
        const houseBox=plot(x,depth,w,l,yaw);
        if (!approachClear(street,door,outerBoxGrid) || blocksAnyApproach(houseBox,outerAppGrid)) continue;
        addOuterHouse(x,depth,yaw,street,apron,w,l,false,road,t);
      }
    }
  }

  const occupied=[...plan.reserved,gate,...outerHouseBoxes];
  return {...plan,houses,paths,infrastructure,reserved:occupied,
    innerNodes:{gate:gateStop,fireside:firesideNode,hearth:hearthNode,lowerCross,upperCross,castle:castleNode}};
}

const offsets={barracksWatch:.56,seller:-.44,shopper:.44,wellNorth:.43,
  gardenDelivery:.54,gardenWater:-.54,lookout:.49,ward:-.49};

export function attachDoors(plan,locations,houses,stops) {
  const main=plan.paths.at(-1);
  const {gate=main[1],fireside=main[3],hearth=main[4],castle=main.at(-1)}=plan.innerNodes??{};
  stops.gate.street=gate;
  for (const [id,street] of [['hearth',hearth],['fireside',fireside]]) {
    const dx=campfire.x-street[0], dz=campfire.depth-street[1];
    const dist=Math.hypot(dx,dz) || 1;
    const step=Math.min(.48,Math.max(.34,dist-.55));
    Object.assign(stops[id],{street,position:[street[0]+dx/dist*step,street[1]+dz/dist*step],face:[campfire.x,campfire.depth]});
  }
  // Redirect a displaced resident to a surviving house, keeping schedules
  // attached to real doorways on the unchanged street graph.
  const used=new Set();
  for (const [id,stop] of Object.entries(stops)) {
    if (stop.venue==='castle') {
      Object.assign(stop,{
        street:castle,
        position:[offsets[id]??0,plan.level>=4 ? -2.84 : -4.32],
        face:[castlePose.x,castlePose.depth]
      });
      continue;
    }
    if (stop.venue==='cottages') {
      const outer=!!plan.homes[id];
      let best, gap=Infinity;
      for (const h of houses) {
        if (h.outer!==outer || used.has(h)) continue;
        const d=Math.hypot(h.x-stop.face[0],h.depth-stop.face[1]);
        if (d<gap) { best=h; gap=d; }
      }
      stop.closed=!best;
      if (best) {
        used.add(best);
        Object.assign(stop,{street:best.street,position:lotPosition(best,0,.68),face:[best.x,best.depth]});
      }
      continue;
    }
    const pose=locations[stop.venue];
    if (!pose) continue;
    if (pose===plan.points[stop.venue]) continue;
    const home=houseFor(plan,stop.venue,pose);
    stop.position=entrance(stop.venue,pose,offsets[id]??0);
    // A development preview can switch terrain seeds with the old
    // coordinates still in memory. Keep those doors connected too.
    const distance=h=>Math.hypot(h.street[0]-stop.position[0],h.street[1]-stop.position[1]);
    stop.street=(home??plan.houses.reduce((a,b)=>distance(a)<distance(b) ? a : b)).street;
    stop.face=[pose.x,pose.depth];
    if (wardPoints[stop.venue]) {
      const side=id.endsWith('Left') ? -1 : id.endsWith('Right') ? 1 : 0;
      stop.position=lotPosition(pose,side*.43*shopScale,(id.endsWith('Work') ? .61 : side ? 1.3 : 1.12)*shopScale);
    }
  }
}

export function hasCoreCapacity(plan) {
  const inner=plan.houses.filter(h=>!h.outer);
  const outer=plan.houses.filter(h=>h.outer);
  if (inner.length<36 || outer.length<220) return false;
  const checkPlan={...plan,level:5};
  const bSite=inner.find(h=>canPlace(checkPlan,{},'barracks',housePose(h,'barracks')));
  if (!bSite) return false;
  const placed={barracks:housePose(bSite,'barracks')};
  const sSite=inner.find(h=>canPlace(checkPlan,placed,'stables',housePose(h,'stables')));
  if (!sSite) return false;
  placed.stables=housePose(sSite,'stables');
  if (!inner.some(h=>canPlace(checkPlan,placed,'archery',housePose(h,'archery')))) return false;
  const singleWell=(list,pool)=>list.some(h=>{
    const pose=housePose(h,'well');
    return canPlace(checkPlan,{},'well',pose) && replacedHouses(pool,'well',pose).length===1;
  });
  return singleWell(inner,inner) && singleWell(outer,plan.houses);
}
