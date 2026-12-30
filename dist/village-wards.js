import {castleScale,landform,rotateBattlefieldPoint,vegetationCover} from './terrain.js?v=forest-zones1';

export const VILLAGE_GATE_DEPTH=6.1;
export const VILLAGE_HALF_WIDTH=8.35;
export const cityGate=17.8;
export const CITY_RADIUS=25.5;
export const citadelTowers=[2,5,7,9,11,13,16];
export const citadelWall=[
  [-1.46,VILLAGE_GATE_DEPTH],[-3.63,VILLAGE_GATE_DEPTH],[-6.06,5.17],[-7.76,3.98],[-VILLAGE_HALF_WIDTH,2.1],[-VILLAGE_HALF_WIDTH,-.84],
  [-7.88,-3.96],[-6.36,-6.34],[-3.85,-8.23],[-.2,-8.55],[3.23,-8.19],
  [6.25,-6.28],[7.89,-4.06],[VILLAGE_HALF_WIDTH,-.91],[VILLAGE_HALF_WIDTH,1.92],[7.54,4.07],[5.86,5.29],[3.40,VILLAGE_GATE_DEPTH],[1.46,VILLAGE_GATE_DEPTH]
];

// A frontage includes a clear apron between the door and the street. Rotate
// the whole lot, its props and its stopping positions as one.
export function lotPosition({x,depth,yaw},across,forward) {
  const c=Math.cos(yaw), s=Math.sin(yaw);
  return [x+c*across-s*forward,depth+s*across+c*forward];
}

function venue(name,height,visits,hearth=false) {
  return {name,height,visits,hearth};
}

// The visit keys describe reasons to stop here, independent of any resident's schedule.
export const wardPoints={
  inn:venue('Gatehouse Inn',2.45,['eat','lodge','meet'],true),
  granary:venue('Granary',2.1,['deliver','collect grain']),
  bakery:venue('Bakery',1.85,['buy bread','bake','deliver'],true),
  green:venue('Village green',2.45,['meet','rest','play']),
  washhouse:venue('Washhouse',1.65,['wash','collect linen','meet']),
  doctor:venue('Doctor’s house',2.05,['seek care','treat patients','deliver']),
  apothecary:venue('Apothecary',1.9,['gather herbs','buy remedies','fill orders']),
  school:venue('Schoolhouse',2.6,['learn','teach','meet']),
  orchard:venue('Apple orchard',2.2,['pick apples','collect fruit','rest']),
  smithy:venue('Blacksmith',1.95,['repair','forge','collect tools'],true),
  weaver:venue('Weaver’s shop',2.05,['weave','buy cloth','deliver']),
  pottery:venue('Pottery',1.8,['shape clay','buy pots','collect jars'])
};

export const wardWells=['washWell','bellWell','forgeWell','schoolWell'];
export const wardStalls={
  fruitStall:['#af5035','apples'], cheeseStall:['#c49342','cheese'],
  fishStall:['#446982','fish'], clothStall:['#ad5939','cloth'],
  toolStall:['#59775c','tools'], flowerStall:['#984933','flowers']
};

// Reserve oriented footprints including roof overhangs. Test both pairs of axes
// so neighboring homes can turn with the lane without crossing one another.
export function plot(x,z,w,d,yaw=0) {
  return {x,z,w:w/2,d:d/2,c:Math.cos(yaw),s:Math.sin(yaw)};
}

function separated(a,b) {
  const x=b.x-a.x, z=b.z-a.z;
  const c=Math.abs(a.c*b.c+a.s*b.s), s=Math.abs(a.c*b.s-a.s*b.c);
  return Math.abs(x*a.c+z*a.s)>a.w+b.w*c+b.d*s || Math.abs(z*a.c-x*a.s)>a.d+b.d*c+b.w*s;
}

export function overlaps(a,b) {
  return !separated(a,b) && !separated(b,a);
}

export function pointInPolygon(polygon,x,z) {
  let inside=false;
  for (let i=0,j=polygon.length-1;i<polygon.length;j=i++) {
    const [a,b]=polygon[i], [u,v]=polygon[j];
    if ((b>z)!==(v>z) && x<a+(z-b)*(u-a)/(v-b)) inside=!inside;
  }
  return inside;
}

export function polygonEdgeDistance(polygon,x,z) {
  let best=Infinity;
  for (let i=0,j=polygon.length-1;i<polygon.length;j=i++) {
    const [a,b]=polygon[j], [u,v]=polygon[i], dx=u-a, dz=v-b;
    const lenSq=dx*dx+dz*dz;
    const t=lenSq ? Math.max(0,Math.min(1,((x-a)*dx+(z-b)*dz)/lenSq)) : 0;
    const dist=Math.hypot(x-a-t*dx,z-b-t*dz);
    if (dist<best) best=dist;
  }
  return best;
}

export function villageRandom(seed) {
  return ()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
}

// Sample the original landscape before the home renderer levels the town site.
// Local depth runs towards the gate, opposite the blue castle's world Z axis.
function landscape(map,x,depth) {
  const scale=castleScale(map);
  const p=rotateBattlefieldPoint(x*scale,map.castleDepth-depth*scale,map.angle);
  return {height:landform(map,p.x,p.z),...vegetationCover(map,p.x,p.z)};
}

function segmentsCross(a,b,c,d) {
  if (a===c || a===d || b===c || b===d) return false;
  const cross=(p,q,r)=>(q[0]-p[0])*(r[1]-p[1])-(q[1]-p[1])*(r[0]-p[0]);
  const d1=cross(a,b,c), d2=cross(a,b,d), d3=cross(c,d,a), d4=cross(c,d,b);
  return ((d1>0 && d2<0) || (d1<0 && d2>0)) && ((d3>0 && d4<0) || (d3<0 && d4>0));
}

function organicPlaza(cx,cz,rx,rz,random) {
  const sides=9, points=[];
  const spin=random()*Math.PI*2;
  for (let i=0;i<sides;i++) {
    const a=spin+i*Math.PI*2/sides;
    const wobble=.86+.26*random();
    points.push([cx+Math.cos(a)*rx*wobble,cz+Math.sin(a)*rz*wobble]);
  }
  return points;
}

function roads(map,random,hand) {
  const center=landscape(map,0,0);
  const reach=([x,z])=>{
    const {height,woodland}=landscape(map,x,z);
    return 1-Math.min(.16,.017*Math.abs(height-center.height)+.12*Math.max(0,woodland));
  };
  const oval=(angle,w,d,cy=-.5)=>[-Math.sin(angle)*w,Math.cos(angle)*d+cy];

  // Shape the inner citadel enceinte organically around the settlement knoll,
  // adapting subtly to terrain relief and woodland cover.
  const innerPhase=map.angle*.7+random()*2*Math.PI;
  const innerPhase2=random()*2*Math.PI;
  const innerCount=16;
  const citadel=[[-1.46,VILLAGE_GATE_DEPTH]];
  for (let i=1;i<innerCount;i++) {
    const t=i/innerCount;
    const angle=.22+t*(2*Math.PI-.44)+(random()-.5)*.08;
    const bulge=.98+.055*Math.sin(angle+innerPhase)+.035*Math.cos(2*angle-innerPhase2);
    const probe=oval(angle,8.65,8.25,-1.2);
    const minR=Math.cos(angle)<0 ? .97 : .93;
    const r=Math.max(minR,Math.min(1.06,bulge*reach(probe)+(random()-.5)*.022));
    const [x,z]=oval(angle,8.65*r,8.25*r,-1.2);
    const clampedZ=Math.cos(angle)>.72 ? Math.min(VILLAGE_GATE_DEPTH-.05,Math.max(z,VILLAGE_GATE_DEPTH-.9)) : z;
    citadel.push([x*hand,clampedZ]);
  }
  citadel.push([1.46,VILLAGE_GATE_DEPTH]);
  // Keep polygon winding consistent when reflected by hand.
  if (hand<0) {
    const innerMid=citadel.slice(1,-1).reverse();
    citadel.splice(1,innerMid.length,...innerMid);
  }
  const innerTowers=[];
  for (let i=2;i<citadel.length-2;i+=2) {
    if (i===citadel.length-3 && random()<.5) continue;
    innerTowers.push(i);
  }

  // Outer medieval town curtain wall: asymmetric district lobes following
  // hills and woodland rather than a uniform circle.
  const perimeter=[[-1.6,cityGate]];
  const phase=map.angle+random()*2*Math.PI;
  const phase2=random()*2*Math.PI;
  const towers=23+Math.floor(random()*5);
  for (let i=1;i<towers;i++) {
    const angle=(i+(random()-.5)*.34)*2*Math.PI/towers;
    const growth=.88+.085*Math.sin(angle+phase)+.05*Math.cos(2*angle-phase2)+.035*Math.sin(3*angle+phase);
    const r=Math.max(.75,Math.min(1,growth*reach(oval(angle,24,21))+.045*random()));
    let [x,z]=oval(angle,24*r,21*r);
    if (Math.cos(angle)>.8) z=Math.max(z,17.4*Math.cos(angle));
    const dist=Math.hypot(x,z);
    if (dist>CITY_RADIUS-.6) {
      const k=(CITY_RADIUS-.6)/dist;
      x*=k; z*=k;
    }
    perimeter.push([x,z]);
  }
  perimeter.push([1.6,cityGate]);

  const streets=[], plazas=[];
  function segmentDistance(p,a,b) {
    const dx=b[0]-a[0], dz=b[1]-a[1], l2=dx*dx+dz*dz;
    const t=l2 ? Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dz)/l2)) : 0;
    return Math.hypot(p[0]-a[0]-t*dx,p[1]-a[1]-t*dz);
  }
  function lane(from,to,width,paved=false,close=false) {
    const dx=to[0]-from[0], dz=to[1]-from[1], length=Math.hypot(dx,dz);
    if (length<.5) return null;
    if (streets.some(s=>segmentsCross(from,to,s.from,s.to))) return null;
    const road={from,to,width,paved,close,entrances:[],houseNodes:[],dx,dz,length,angle:Math.atan2(dz,dx)};
    streets.push(road);
    return road;
  }

  // A gently winding medieval ring road wraps around the citadel outside the
  // moat/glacis, while organic radial arteries and curved district lanes divide
  // the outer faubourgs into irregular medieval blocks.
  const count=16+Math.floor(random()*5);
  const southBend=(random()-.5)*1.2;
  const midBend=(random()-.5)*1.8-southBend*.35;
  const inner=[[southBend,8.45+(random()-.5)*.45]];
  const outer=[[midBend,12.85+(random()-.5)*.65]];

  // Cast a ray from origin at angle to find the actual perimeter and citadel distance.
  function rayHit(poly,ox,oz,dirX,dirZ) {
    let best=Infinity;
    for (let i=0;i<poly.length;i++) {
      const [x1,z1]=poly[i], [x2,z2]=poly[(i+1)%poly.length];
      const ex=x2-x1, ez=z2-z1;
      const denom=dirX*ez-dirZ*ex;
      if (Math.abs(denom)<1e-6) continue;
      const t=((x1-ox)*ez-(z1-oz)*ex)/denom;
      const u=((x1-ox)*dirZ-(z1-oz)*dirX)/denom;
      if (t>0 && u>=-1e-4 && u<=1+1e-4 && t<best) best=t;
    }
    return best;
  }

  const angles=[0];
  for (let i=1;i<count;i++) {
    const angle=(i+(random()-.5)*.46)*2*Math.PI/count;
    angles.push(angle);
    const dirX=-Math.sin(angle), dirZ=Math.cos(angle);
    const cDist=rayHit(citadel,0,-1.0,dirX,dirZ);
    const pDist=rayHit(perimeter,0,-1.0,dirX,dirZ);
    const safeInner=Math.min(pDist-3.2,Math.max(cDist+1.95+random()*1.3,10.2));
    const ix=dirX*safeInner, iz=-1.0+dirZ*safeInner;
    inner.push([ix,iz]);

    // Outer faubourg junction bends slightly off the radial line so streets
    // curve organically rather than radiating like spokes on a wheel.
    const bend=(random()-.5)*.22;
    const oxDir=-Math.sin(angle+bend), ozDir=Math.cos(angle+bend);
    const wallHit=rayHit(perimeter,ix,iz,oxDir,ozDir);
    const t=Math.min(.48+random()*.28,Math.max(.32,1-2.25/Math.max(3,wallHit)));
    const ox=ix+oxDir*wallHit*t, oz=iz+ozDir*wallHit*t;
    outer.push([ox,oz]);
  }

  // Gently curving main market road between Citadel Gate and Outer City Gate.
  lane([0,VILLAGE_GATE_DEPTH],inner[0],1.34,true);
  lane(inner[0],outer[0],1.5,true);
  lane(outer[0],[0,cityGate],1.5,true);

  // Inner winding cobbled ring around the citadel wall.
  for (let i=0;i<count;i++) {
    const paved=i<3 || i>count-3 || random()<.68;
    lane(inner[i],inner[(i+1)%count],.64+random()*.24,paved);
  }

  // Organic medieval quarters: irregular districts separated by curving radial
  // arteries, connected by winding transverse lanes and occasional cul-de-sacs.
  const spokeIndices=[0];
  for (let start=0;start<count;) {
    const span=2+Math.floor(random()*3);
    const end=Math.min(count,start+span);
    const paved=random()<.42;
    const gap=random()<.58 ? start+Math.floor(random()*(end-start)) : -1;
    if (start) {
      spokeIndices.push(start);
      // Slight dog-leg bend on longer radial streets for authentic medieval sightlines.
      const a=inner[start], b=outer[start];
      const len=Math.hypot(b[0]-a[0],b[1]-a[1]);
      if (len>5.2 && random()<.55) {
        const perpX=-(b[1]-a[1])/len, perpZ=(b[0]-a[0])/len;
        const offset=(random()-.5)*1.1;
        const mid=[(a[0]+b[0])/2+perpX*offset,(a[1]+b[1])/2+perpZ*offset];
        const w=paved ? .88 : .62;
        if (lane(a,mid,w,paved)) lane(mid,b,w,paved);
        else lane(a,b,w,paved);
      } else {
        lane(a,b,paved ? .90 : .62,paved);
      }
    }
    for (let i=start;i<end;i++) {
      if (i===gap) continue;
      const next=(i+1)%count;
      lane(outer[i],outer[next],.56+.22*random(),paved);
    }
    start=end;
  }

  // Add an organic outer rampart lane (rue des remparts) running inside the
  // outer curtain wall where space allows, eliminating empty outer-wall voids.
  const rampart=[];
  const wallBoxCheck=(a,b,w)=>{
    const dx=b[0]-a[0], dz=b[1]-a[1], len=Math.hypot(dx,dz);
    for (let s=0;s<=6;s++) {
      const px=a[0]+dx*s/6, pz=a[1]+dz*s/6;
      if (pointInPolygon(citadel,px,pz) || !pointInPolygon(perimeter,px,pz)) return false;
      if (polygonEdgeDistance(perimeter,px,pz)<1.45 || polygonEdgeDistance(citadel,px,pz)<1.35) return false;
      if (perimeter.some(([wx,wz])=>Math.hypot(px-wx,pz-wz)<1.42)) return false;
      if (innerTowers.some(idx=>Math.hypot(px-citadel[idx][0],pz-citadel[idx][1])<1.25)) return false;
    }
    return len>=1.4;
  };
  for (let i=1;i<perimeter.length-1;i++) {
    const [wx,wz]=perimeter[i];
    const dist=Math.hypot(wx,wz+1);
    const pull=Math.max(.78,(dist-2.15)/Math.max(1,dist));
    const rx=wx*pull, rz=-1+(wz+1)*pull;
    if (!pointInPolygon(citadel,rx,rz) && pointInPolygon(perimeter,rx,rz) &&
        polygonEdgeDistance(perimeter,rx,rz)>=1.5 && polygonEdgeDistance(citadel,rx,rz)>=1.4 &&
        !(Math.abs(rx)<2.4 && rz>14.2)) {
      rampart.push({i,p:[rx,rz]});
    }
  }
  const rampartStreets=[];
  for (let k=1;k<rampart.length;k++) {
    if (rampart[k].i!==rampart[k-1].i+1) continue;
    const a=rampart[k-1].p, b=rampart[k].p;
    const mid=[(a[0]+b[0])/2,(a[1]+b[1])/2];
    if (!wallBoxCheck(a,b,.46)) continue;
    if (streets.some(s=>segmentDistance(mid,s.from,s.to)<1.45 || segmentDistance(a,s.from,s.to)<1.1 || segmentDistance(b,s.from,s.to)<1.1)) continue;
    const r=lane(a,b,.46,false,true);
    if (r) rampartStreets.push(r);
  }
  // Connect each connected component of the rampart lane back into the main street graph.
  const rampartNodes=new Set();
  for (const r of rampartStreets) { rampartNodes.add(r.from); rampartNodes.add(r.to); }
  const adj=new Map();
  for (const n of rampartNodes) adj.set(n,[]);
  for (const r of rampartStreets) { adj.get(r.from).push(r.to); adj.get(r.to).push(r.from); }
  const seen=new Set();
  const baseForLink=streets.filter(s=>!s.close);
  for (const startNode of rampartNodes) {
    if (seen.has(startNode)) continue;
    const comp=[], q=[startNode];
    seen.add(startNode);
    while (q.length) {
      const cur=q.pop();
      comp.push(cur);
      for (const nxt of adj.get(cur)) if (!seen.has(nxt)) { seen.add(nxt); q.push(nxt); }
    }
    let linked=false;
    for (const node of comp) {
      let bestRoad, bestT=0, bestP, bestD=Infinity;
      for (const s of baseForLink) {
        const l2=s.dx*s.dx+s.dz*s.dz;
        const t=Math.max(.12,Math.min(.88,((node[0]-s.from[0])*s.dx+(node[1]-s.from[1])*s.dz)/l2));
        const px=s.from[0]+t*s.dx, pz=s.from[1]+t*s.dz;
        const d=Math.hypot(node[0]-px,node[1]-pz);
        if (d<bestD) { bestD=d; bestRoad=s; bestT=t; bestP=[px,pz]; }
      }
      if (bestRoad && bestD>=1.1 && bestD<=6.2 && wallBoxCheck(bestP,node,.46)) {
        const link=lane(bestP,node,.46,false,true);
        if (link) {
          bestRoad.houseNodes.push({t:bestT,street:bestP});
          linked=true;
          break;
        }
      }
    }
    if (!linked) {
      // Remove any isolated rampart fragment that could not connect cleanly.
      const drop=new Set(comp);
      for (let i=streets.length-1;i>=0;i--) {
        if (streets[i].close && (drop.has(streets[i].from) || drop.has(streets[i].to))) streets.splice(i,1);
      }
    }
  }

  // Carve real narrow medieval wynds & closes branching off existing streets
  // into deep block interiors so every back-lot house has genuine pedestrian access.
  const baseStreets=streets.slice();
  let closesAdded=0;
  for (let pass=0;pass<4 && closesAdded<42;pass++) {
    for (const parent of baseStreets) {
      if (closesAdded>=42 || parent.length<2.0) continue;
      const t=.22+random()*.56;
      const start=[parent.from[0]+t*parent.dx,parent.from[1]+t*parent.dz];
      if (parent.houseNodes.some(n=>Math.abs(n.t-t)*parent.length<1.15)) continue;
      const side=random()<.5 ? -1 : 1;
      const baseAngle=parent.angle+side*Math.PI/2+(random()-.5)*.42;
      const len1=1.7+random()*2.3;
      const end1=[start[0]+Math.cos(baseAngle)*len1,start[1]+Math.sin(baseAngle)*len1];
      if (!wallBoxCheck(start,end1,.42)) continue;
      // Keep closes well-separated from unrelated streets so houses fit on both sides.
      const tooClose=streets.some(s=>{
        if (s===parent) return false;
        const mid=[(start[0]+end1[0])/2,(start[1]+end1[1])/2];
        return segmentDistance(end1,s.from,s.to)<1.5 || segmentDistance(mid,s.from,s.to)<1.35;
      });
      if (tooClose) continue;
      const w=.40+random()*.08;
      const seg1=lane(start,end1,w,random()<.38,true);
      if (!seg1) continue;
      parent.houseNodes.push({t,street:start});
      closesAdded++;
      // Optionally add a gently bending second dog-leg segment deeper into wide blocks.
      if (random()<.65) {
        const ang2=baseAngle+(random()-.5)*.85;
        const len2=1.6+random()*1.9;
        const end2=[end1[0]+Math.cos(ang2)*len2,end1[1]+Math.sin(ang2)*len2];
        if (wallBoxCheck(end1,end2,w) && !streets.some(s=>s!==seg1 && segmentDistance(end2,s.from,s.to)<1.35)) {
          lane(end1,end2,w,seg1.paved,true);
        }
      }
    }
  }

  // Add organic medieval squares at the gate approaches and a couple of major intersections.
  plazas.push(organicPlaza(inner[0][0],inner[0][1],1.9,1.6,random));
  plazas.push(organicPlaza(outer[0][0],outer[0][1],1.8,1.6,random));
  plazas.push(organicPlaza(0,cityGate-1.2,2.0,1.45,random));
  for (const idx of spokeIndices.slice(1)) {
    if (random()<.35) plazas.push(organicPlaza(inner[idx][0],inner[idx][1],1.3,1.2,random));
  }

  // Reserve a few small seeded garden/orchard pockets so dense medieval
  // house clusters still breathe around natural green courtyards.
  const pockets=[];
  for (let i=0;i<5;i++) {
    const a=random()*Math.PI*2;
    const rad=11.5+random()*7.5;
    const px=-Math.sin(a)*rad, pz=Math.cos(a)*rad-.5;
    if (pointInPolygon(perimeter,px,pz) && !pointInPolygon(citadel,px,pz) &&
        polygonEdgeDistance(perimeter,px,pz)>2.2) {
      pockets.push([px,pz,1.45+random()*.75]);
    }
  }

  return {perimeter,citadel,citadelTowers:innerTowers,streets,plazas,pockets};
}

// Use the same reservations for named destinations and scenery. Both walls
// can be irregular, so test containment by ray crossing, then check the edges.
function reserveStreets({perimeter,citadel,citadelTowers:innerTowers,streets}) {
  const occupied=[];
  function wall(points,width) {
    points.forEach(([x,z],i)=>{
      const [u,v]=points.at(i-1);
      occupied.push(plot((x+u)/2,(z+v)/2,Math.hypot(u-x,v-z)+.12,width,Math.atan2(v-z,u-x)));
    });
  }
  wall(perimeter,.78);
  for (const point of perimeter) occupied.push(plot(...point,1.98,1.98));
  wall(citadel,.78);
  for (const i of innerTowers) occupied.push(plot(...citadel[i],1.52,1.52));
  for (const x of [-1.4,1.4]) occupied.push(plot(x,VILLAGE_GATE_DEPTH,1.62,1.62));
  const walls=occupied.slice();
  for (const {from:[x,z],to,dx,dz,length,width,angle} of streets) {
    const road=plot(x+dx/2,z+dz/2,length+.18,width,angle);
    const gate=(x===0 && z===VILLAGE_GATE_DEPTH) || (to[0]===0 && to[1]===cityGate);
    if (!gate && walls.some(other=>overlaps(road,other))) return null;
    occupied.push(road);
  }
  return occupied;
}

export function villagePlots({perimeter,citadel,reserved}) {
  const occupied=reserved.slice();
  const innerPoly=citadel??citadelWall;
  function vacant(site) {
    const {x,z}=site;
    if (pointInPolygon(innerPoly,x,z)) return false;
    return pointInPolygon(perimeter,x,z) && !occupied.some(other=>overlaps(site,other));
  }
  return {occupied,vacant};
}

// Prefer a storefront on the same street or around the corner from its
// supplier. Reserving the apron as well as the shop keeps deliveries clear.
function settle(map,plan,random) {
  const {occupied,vacant}=villagePlots(plan);
  const candidates=[];
  for (const road of plan.streets) {
    if (road.close) continue;
    const {from:[x,z],dx,dz,length}=road;
    const steps=Math.ceil(length/.55);
    for (let i=1;i<steps;i++) {
      const t=i/steps, street=[x+t*dx,z+t*dz];
      const {woodland,height}=landscape(map,...street);
      for (const side of [-1,1]) {
        // Subtle hand-built skew so medieval shops and stalls aren't laser-aligned.
        const skew=(random()-.5)*.22;
        const yaw=road.angle+(side>0 ? Math.PI : 0)+skew;
        candidates.push({road,t,street,yaw,woodland,height,preference:random(),extraSetback:random()*.16});
      }
    }
  }
  const sites={}, lots={}, homes={}, points={};
  function frontage(id,width,length,near) {
    const neighbor=sites[near];
    let best, score=-Infinity;
    for (const candidate of candidates) {
      const {road,t,street,yaw,preference,woodland,height,extraSetback}=candidate;
      const setback=(road.width+length)/2+.08+extraSetback;
      const x=street[0]+Math.sin(yaw)*setback, depth=street[1]-Math.cos(yaw)*setback;
      let value=preference;
      if (near==='gate') value-=Math.hypot(street[0],street[1]-cityGate);
      else if (neighbor) {
        const [u,v]=neighbor.street;
        const adjacent=[road.from,road.to].some(p=>p===neighbor.road.from || p===neighbor.road.to);
        value-=Math.hypot(street[0]-u,street[1]-v)+(adjacent ? 0 : 6);
      } else {
        // Spread the landmarks apart, favoring trees for the orchard and
        // low ground for the washhouse.
        let distance=12;
        for (const lot of Object.values(points)) distance=Math.min(distance,Math.hypot(x-lot.x,depth-lot.depth));
        value+=distance*.42;
        if (id==='orchard' || id==='green') value+=woodland*4;
        if (id==='washhouse') value-=height*.17;
        if (id==='bakery' || id==='smithy') value+=road.paved ? 1 : 0;
      }
      if (value<=score || road.entrances.some(entry=>Math.abs(t-entry.t)*road.length<.28)) continue;
      const site=plot(x,depth,width,length,yaw);
      if (!vacant(site)) continue;
      score=value;
      best={site,candidate,lot:{x,depth,width,length,yaw,street}};
    }
    if (!best) return null;
    const {road,t,street}=best.candidate;
    road.entrances.push({t,street});
    occupied.push(best.site);
    sites[id]=best.candidate;
    return best.lot;
  }

  const firstVenue=occupied.length;
  for (const [id,info] of Object.entries(wardPoints)) {
    const near={inn:'gate',granary:'gate',apothecary:'doctor'}[id];
    const site=frontage(id,2.62,2.55,near);
    if (!site) return null;
    const lot={...info,...site};
    if (info.hearth) {
      const [x,z]=lotPosition(lot,-.65,-.49);
      lot.chimney=[x-lot.x,z-lot.depth,info.height-.26];
    }
    points[id]=lots[id]=lot;
  }
  const neighbors={washWell:'washhouse',bellWell:'green',forgeWell:'smithy',schoolWell:'school',
    fruitStall:'bakery',cheeseStall:'bakery',fishStall:'washhouse',clothStall:'weaver',
    toolStall:'smithy',flowerStall:'green',millHouse:'granary',bellHouse:'green',
    linenHouse:'weaver',herbHouse:'apothecary',schoolHouse:'school',appleHouse:'orchard',
    smithHouse:'smithy',clayHouse:'pottery',marketHouse:'bakery',gateHouse:'inn'};
  for (const [id,near] of Object.entries(neighbors)) {
    const well=wardWells.includes(id), stall=wardStalls[id];
    const size=well ? [1.55,1.75] : stall ? [1.14,1.4] : [1.6,1.68];
    const site=frontage(id,...size,near);
    if (!site) return null;
    if (well) lots[id]={...site,visits:['draw water','meet']};
    else if (stall) {
      const [cloth,goods]=stall;
      lots[id]={...site,cloth,goods,visits:['sell','buy '+goods]};
    } else homes[id]=site;
  }
  // The ten small stalls and wells are street furniture. All other
  // frontages, including workers' homes, can change occupants.
  const infrastructure=occupied.slice(0,firstVenue);
  for (const [id,lot] of Object.entries(lots)) {
    if (!points[id]) infrastructure.push(plot(lot.x,lot.depth,lot.width,lot.length,lot.yaw));
  }
  return {lots,points,homes,reserved:occupied,infrastructure};
}

export function generateWards(map,random) {
  const hand=random()<.5 ? -1 : 1;
  const plan={seed:map.seed,hand,...roads(map,random,hand)};
  plan.reserved=reserveStreets(plan);
  if (!plan.reserved) return null;
  const settlement=settle(map,plan,random);
  return settlement && {...plan,...settlement};
}
