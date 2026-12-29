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

function venue(name,height,description,visits,hearth=false) {
  return {name,height,description,visits,hearth};
}

// The visit keys describe reasons to stop here, independent of any resident's schedule.
export const wardPoints={
  inn:venue('Gatehouse Inn',2.45,
    'Carters leave word for one another at the long table. The innkeeper buys bread from the bakery and apples from the orchard.',
    ['eat','lodge','meet'],true),
  granary:venue('Granary',2.1,
    'Carts unload grain just inside the gate. The keeper weighs out sacks for the bakery and sets aside seed for spring.',
    ['deliver','collect grain']),
  bakery:venue('Bakery',1.85,
    'The baker sets out loaves for market day. Neighbors bring their own dough to bake in the warm oven after the morning batch.',
    ['buy bread','bake','deliver'],true),
  green:venue('Village green',2.45,
    'Neighbors gather under the tree to hear the latest notices. Children play here while their families shop.',
    ['meet','rest','play']),
  washhouse:venue('Washhouse',1.65,
    'Near the well, families share the stone tubs. The line holds clean sheets for the inn and linen for the doctor.',
    ['wash','collect linen','meet']),
  doctor:venue('Doctor’s house',2.05,
    'Patients wait on the bench outside. The doctor keeps fresh linen for dressings and sends to the apothecary for herbs.',
    ['seek care','treat patients','deliver']),
  apothecary:venue('Apothecary',1.9,
    'Sage and lavender grow beside the shop. The apothecary dries bundles, fills jars and prepares orders for the doctor.',
    ['gather herbs','buy remedies','fill orders']),
  school:venue('Schoolhouse',2.6,
    'The bell calls children in for lessons. On market days they practice sums with the stallholders’ weights.',
    ['learn','teach','meet']),
  orchard:venue('Apple orchard',2.2,
    'Pickers pack the sound apples for the fruit stall. The inn takes the bruised ones for cider.',
    ['pick apples','collect fruit','rest']),
  smithy:venue('Blacksmith',1.95,
    'Carters bring bent wheel rims here. The smith also shoes the stable horses and sharpens the gardeners’ tools.',
    ['repair','forge','collect tools'],true),
  weaver:venue('Weaver’s shop',2.05,
    'Dyed yarn hangs outside to dry. The weaver sells cloth at the stalls and sends spare linen to the washhouse.',
    ['weave','buy cloth','deliver']),
  pottery:venue('Pottery',1.8,
    'Water jugs cool beside the kiln. The apothecary orders little lidded pots and the inn buys bowls by the dozen.',
    ['shape clay','buy pots','collect jars'])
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

function overlaps(a,b) {
  return !separated(a,b) && !separated(b,a);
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

function roads(map,random) {
  const perimeter=[[-1.6,cityGate]], streets=[];
  function lane(from,to,width,paved=false) {
    const dx=to[0]-from[0], dz=to[1]-from[1];
    streets.push({from,to,width,paved,entrances:[],dx,dz,length:Math.hypot(dx,dz),angle:Math.atan2(dz,dx)});
  }
  const center=landscape(map,0,0);
  const reach=([x,z])=>{
    const {height,woodland}=landscape(map,x,z);
    return 1-Math.min(.15,.016*Math.abs(height-center.height)+.11*Math.max(0,woodland));
  };
  const oval=(angle,w,d)=>[-Math.sin(angle)*w,Math.cos(angle)*d-.5];
  // Let one or two districts grow outwards. Neighboring towers follow
  // the same contour, with local retreats where the hillside gets steep.
  const phase=map.angle+random()*2*Math.PI;
  const towers=24+Math.floor(random()*5);
  for (let i=1;i<towers;i++) {
    const angle=(i+(random()-.5)*.32)*2*Math.PI/towers;
    const growth=.89+.08*Math.sin(angle+phase)+.05*Math.cos(3*angle-phase);
    const r=Math.max(.76,Math.min(1,growth*reach(oval(angle,24,21))+.05*random()));
    const [x,z]=oval(angle,24*r,21*r);
    perimeter.push([x,Math.cos(angle)>.8 ? Math.max(z,17.4*Math.cos(angle)) : z]);
  }
  perimeter.push([1.6,cityGate]);

  // A continuous lane around the keep feeds shorter runs of shops. Split
  // those runs into loops and cul-de-sacs, always linked to the inner lane.
  const count=17+Math.floor(random()*4);
  const inner=[[random()*1.1-.55,8.5]], outer=[[random()*2-1,12.7]];
  for (let i=1;i<count;i++) {
    const angle=(i+(random()-.5)*.42)*2*Math.PI/count;
    const [x,z]=oval(angle,10.4+random()*1.45,9.5+random()*1.1);
    inner.push([x,z]);
    // Aim each outer junction at the actual stretch of wall above it.
    // Wide districts can push their lanes further out than narrow ones.
    const sector=angle*towers/(2*Math.PI), k=Math.floor(sector);
    const [a,b]=perimeter[k], [u,v]=perimeter[k+1];
    const dx=a+(u-a)*(sector-k)-x, dz=b+(v-b)*(sector-k)-z;
    const t=Math.min(.46+random()*.29,1-2.25/Math.hypot(dx,dz));
    outer.push([x+t*dx,z+t*dz]);
  }
  lane([0,VILLAGE_GATE_DEPTH],inner[0],1.46,true);
  lane(inner[0],outer[0],1.65,true);
  lane(outer[0],[0,cityGate],1.65,true);
  for (let i=0;i<count;i++) lane(inner[i],inner[(i+1)%count],.74+random()*.27,true);
  for (let start=0;start<count;) {
    const end=Math.min(count,start+2+Math.floor(random()*3));
    const gap=random()<.65 ? start+Math.floor(random()*(end-start)) : -1;
    const paved=random()<.34;
    if (start) lane(inner[start],outer[start],paved ? 1.06 : .72,paved);
    for (let i=start;i<end;i++) {
      if (i!==gap) lane(outer[i],outer[(i+1)%count],.66+.23*random(),paved);
    }
    start=end;
  }
  return {perimeter,streets};
}

// Use the same reservations for named destinations and scenery. The wall
// can be concave, so test containment by ray crossing, then check the edges.
function reserveStreets({perimeter,streets,hand}) {
  const occupied=[];
  function wall(points,width) {
    points.forEach(([x,z],i)=>{
      const [u,v]=points.at(i-1);
      occupied.push(plot((x+u)/2,(z+v)/2,Math.hypot(u-x,v-z)+.12,width,Math.atan2(v-z,u-x)));
    });
  }
  wall(perimeter,.76);
  for (const point of perimeter) occupied.push(plot(...point,1.96,1.96));
  const inner=citadelWall.map(([x,z])=>[x*hand,z]);
  wall(inner,.76);
  for (const i of citadelTowers) occupied.push(plot(...inner[i],1.49,1.49));
  for (const x of [-1.4,1.4]) occupied.push(plot(x,VILLAGE_GATE_DEPTH,1.6,1.6));
  const walls=occupied.slice();
  for (const {from:[x,z],to,dx,dz,length,width,angle} of streets) {
    const road=plot(x+dx/2,z+dz/2,length+.18,width,angle);
    const gate=(x===0 && z===VILLAGE_GATE_DEPTH) || (to[0]===0 && to[1]===cityGate);
    if (!gate && walls.some(other=>overlaps(road,other))) return null;
    occupied.push(road);
  }
  return occupied;
}

export function villagePlots({perimeter,reserved}) {
  const occupied=reserved.slice();
  function vacant(site) {
    const {x,z}=site;
    if ((x/8.9)**2+((z+1)/7.65)**2<=1) return false;
    let inside=false;
    for (let i=0,j=perimeter.length-1;i<perimeter.length;j=i++) {
      const [a,b]=perimeter[i], [u,v]=perimeter[j];
      if ((b>z)!==(v>z) && x<a+(z-b)*(u-a)/(v-b)) inside=!inside;
    }
    return inside && !occupied.some(other=>overlaps(site,other));
  }
  return {occupied,vacant};
}

// Prefer a storefront on the same street or around the corner from its
// supplier. Reserving the apron as well as the shop keeps deliveries clear.
function settle(map,plan,random) {
  const {occupied,vacant}=villagePlots(plan);
  const candidates=[];
  for (const road of plan.streets) {
    const {from:[x,z],dx,dz,length}=road;
    const steps=Math.ceil(length/.55);
    for (let i=1;i<steps;i++) {
      const t=i/steps, street=[x+t*dx,z+t*dz];
      const {woodland,height}=landscape(map,...street);
      for (const side of [-1,1]) {
        const yaw=road.angle+(side>0 ? Math.PI : 0);
        candidates.push({road,t,street,yaw,woodland,height,preference:random()});
      }
    }
  }
  const sites={}, lots={}, homes={}, points={};
  function frontage(id,width,length,near) {
    const neighbor=sites[near];
    let best, score=-Infinity;
    for (const candidate of candidates) {
      const {road,t,street,yaw,preference,woodland,height}=candidate;
      const setback=(road.width+length)/2+.06;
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
  return {lots,points,homes,reserved:occupied};
}

export function generateWards(map,random) {
  const plan={seed:map.seed,...roads(map,random),hand:random()<.5 ? -1 : 1};
  plan.reserved=reserveStreets(plan);
  if (!plan.reserved) return null;
  const settlement=settle(map,plan,random);
  return settlement && {...plan,...settlement};
}
