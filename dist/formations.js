import {isSiege} from './siege.js?v=battering-ram1';
import {isMounted} from './troop-types.js?v=horse-archer1';

export const formations = {
  free: {label:'Free', description:'Loose spacing. Troops find their own way around obstacles and stay together.', speed:1},
  line: {label:'Line', description:'Covers a wider front. Needs more room to deploy.', speed:1},
  block: {label:'Block', description:'Slower march. Tight ranks resist melee.', speed:.88, rigid:true},
  circle: {label:'Circle', description:'Tight outward-facing rings leave room for allies in the center.', speed:1, rigid:true},
  column: {label:'Column', description:'Cavalry ride in narrow, deep ranks.', speed:1},
  skein: {label:'Skein (Wedge)', description:'Cavalry ride in nested chevrons with a single rider at the point.', speed:1},
  'shield-wall': {label:'Shield Wall', description:'Rigid ranks with shieldbearers in front.', speed:1, rigid:true},
  loose: {label:'Loose', description:'Archers spread out and regroup with room between them.', speed:1}
};

export function supportsFormation(type, formation, hasShields=false) {
  switch (formation) {
    case 'free': return true;
    case 'line': return !isSiege(type);
    case 'block': return type==='soldier';
    case 'circle': return type==='soldier' || type==='archer';
    case 'skein':
    case 'column': return isMounted(type);
    case 'shield-wall': return type==='soldier' && hasShields;
    case 'loose': return type==='archer';
    default: return false;
  }
}

export function supportsFormationResize(formation) {
  return formation!=='free' && Object.hasOwn(formations,formation);
}

export function isCrowdFormation(formation) {
  return formation==='free' || formation==='loose';
}

export function rankStep(radius) {
  return 2*radius+.12;
}

export function freeSpacing(radius) {
  return 2*radius+.34;
}

export function formationSpacing(formation,radius) {
  if (formation==='free') return freeSpacing(radius);
  return rankStep(radius)*(formation==='loose' ? 1.5 : 1);
}

// Diameter is measured in rank steps. Limit occupancy by the straight
// chord between neighbours, and leave at least 1.5 steps to the center.
function ringCapacities(count,diameter) {
  const rings=[];
  for (let d=diameter;d>=3 && count>0;d-=2) {
    const capacity=Math.floor(Math.PI/Math.asin(1/d));
    rings.push(capacity);
    count-=capacity;
  }
  return rings;
}

function circleDiameter(count,preferred) {
  if (count===1) return 1;
  let min=3;
  while (ringCapacities(count,min).reduce((a,b)=>a+b,0)<count) min++;
  const normal=Math.max(min,Math.ceil(1.4*Math.sqrt(count)));
  const max=Math.max(normal+1,Math.ceil(2.3*Math.sqrt(count)));
  return Number.isSafeInteger(preferred) ? Math.max(min,Math.min(max,preferred)) : normal;
}

export function circleDimensions(count,diameter,step) {
  return {diameter:count===1 ? 0 : diameter*step,rows:count===1 ? 1 : ringCapacities(count,diameter).length};
}

function circleSlots(count,diameter,step,team,shields) {
  if (count===1) return [[0,0]];
  const rings=ringCapacities(count,diameter), priority=[], slots=[];
  let capacity=rings.reduce((a,b)=>a+b,0);
  for (const [i,limit] of rings.entries()) {
    // Distribute a partial last ring proportionally across all rings.
    const size=Math.round((count-priority.length-slots.length)*limit/capacity);
    const reserved=Math.min(size,shields-priority.length);
    const radius=(diameter/2-i)*step;
    for (let j=0;j<size;j++) {
      const angle=2*Math.PI*(j+(i%2)*.5)/size;
      // Start at the front and space the reserved seats by floor/ceil(size/reserved).
      // As in Shield Wall, list them first so partial rank reassignments preserve them.
      const shield=(j*reserved)%size<reserved;
      (shield ? priority : slots).push([radius*Math.sin(angle),radius*Math.cos(angle)*(team ? 1 : -1)]);
    }
    capacity-=limit;
  }
  return priority.concat(slots);
}

export function formationColumns(formation,count,preferred,shields=count) {
  if (!count) return 0;
  if (formation==='circle') return circleDiameter(count,preferred);
  if (formation==='skein') {
    if (count<3) return 1;
    const width=Number.isSafeInteger(preferred) ? preferred : Math.ceil(2*Math.sqrt(count));
    const max=count%2 ? count : count-1;
    const odd=Math.max(3,Math.min(max,width%2 ? width : width+1));
    // Leaving just two behind the first V shortens it by a pair anyway.
    return odd>3 && count-odd===2 ? odd-2 : odd;
  }
  if (formation==='column') {
    const min=Math.max(1,Math.floor(Math.sqrt(count/4)));
    const max=Math.max(1,Math.floor(Math.sqrt(count-1)));
    return Number.isSafeInteger(preferred) ? Math.max(min,Math.min(max,preferred))
      : Math.max(1,Math.floor(Math.sqrt(count/2)));
  }
  if (formation==='line' || formation==='shield-wall') {
    // A wall short of shields uses every available shield to make its front as wide as possible.
    const max=formation==='shield-wall' ? Math.max(1,shields) : count;
    let min=Math.min(max,Math.ceil(Math.sqrt(2*count)));
    while (min<max && min<2*Math.ceil(count/min)) min++;
    const width=Number.isSafeInteger(preferred) ? preferred : Math.ceil(2*Math.sqrt(count));
    return Math.max(min,Math.min(max,width));
  }
  const normal=formation==='block' ? Math.ceil(Math.sqrt(count/1.5)) : Math.ceil(Math.sqrt(count));
  if (!Number.isSafeInteger(preferred) || !supportsFormationResize(formation)) return normal;
  const aspect=formation==='block' ? 1.5 : 2;
  const min=Math.max(1,Math.floor(Math.sqrt(count/aspect)));
  const max=Math.min(count,Math.ceil(Math.sqrt(count*aspect)));
  return Math.max(min,Math.min(max,preferred));
}

// A pair left over cannot form a symmetric V. Shorten the preceding V
// to leave a trio and a tip. At minimum width keep the leading trio.
function skeinSlots(count,cols,step,team) {
  const slots=[];
  for (let depth=0;slots.length<count;depth+=2) {
    const remaining=count-slots.length;
    let size=Math.min(cols,remaining);
    if (size%2===0) size--;
    if (remaining-size===2 && size>3) size-=2;
    slots.push([0,count===2 ? depth/2 : depth]);
    for (let arm=1;arm*2<size;arm++) {
      slots.push([-arm/2,depth+arm],[arm/2,depth+arm]);
    }
  }
  const center=slots.reduce((sum,[,z])=>sum+z,0)/count;
  return slots.map(([x,z])=>[x*step,(z-center)*step*(team ? -1 : 1)||0]);
}

export function formationSlots(formation, count, radius, team, preferred, shields=0) {
  if (!count) return [];
  const free=formation==='free', step=formationSpacing(formation,radius);
  const cols=formationColumns(formation,count,preferred,shields), rows=Math.ceil(count/cols);
  if (formation==='skein') return skeinSlots(count,cols,step,team);
  if (formation==='circle') return circleSlots(count,cols,step,team,shields);
  let seed=97*count+31*team+cols;
  const jitter=()=>{
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    return (seed/2**32-.5)*step*.12;
  };
  return Array.from({length:count},(_,i)=>{
    const row=Math.floor(i/cols), rowSize=Math.min(cols,count-row*cols), column=i%cols;
    const stagger=free && rows>1 ? (row%2 ? .25 : -.25) : 0;
    const x=(free ? column+Math.floor((cols-rowSize)/2)-(cols-1)/2+stagger : column-(rowSize-1)/2)*step;
    const depth=(row-(rows-1)/2)*step*(free ? Math.sqrt(3)/2 : 1);
    const z=team ? -depth : depth;
    if (formation==='loose') return [x+jitter(),z+jitter()];
    return free ? [x,z] : [Number(x.toFixed(2)),Number(z.toFixed(2))||0];
  });
}

// Link places, not soldiers. A reserve that advances one rank can later
// relieve the next one. Circle slots are shield-first, not in ring order.
export function reserveSectors({formation,team,slots},radius,pattern=slots) {
  const circle=formation==='circle', direction=team ? 1 : -1;
  const depth=([x,z])=>circle ? Math.hypot(x,z) : z*direction;
  const outer=Math.max(...pattern.map(depth)), step=rankStep(radius);
  const ranks=[], sectors=new Map();
  for (const slot of pattern) {
    const rank=Math.round((outer-depth(slot))/step);
    (ranks[rank]??=[]).push(slot);
  }
  for (const [rank,row] of ranks.entries()) {
    if (!row || (rank>0 && !ranks[rank+1])) continue;
    const reserves=ranks[rank+1]??[];
    if (circle) {
      // The whole next ring can reinforce a breach. Measure angular distance
      // in sectors of the receiving ring, including across the seam.
      const bearing=([x,z])=>Math.atan2(x,z*direction);
      const angles=reserves.map(bearing);
      for (const gap of row) {
        const angle=bearing(gap);
        sectors.set(gap,reserves.map((slot,i)=>{
          const arc=Math.abs(angle-angles[i]);
          const offset=Math.min(arc,2*Math.PI-arc)*row.length/(2*Math.PI);
          return {slot,offset,adjacent:offset>.5+1e-8};
        }));
      }
      continue;
    }
    const file=([x])=>(x-row[0][0])/step;
    const files=new Map();
    for (const slot of row) {
      files.set(Math.round(file(slot)),slot);
      sectors.set(slot,[]);
    }
    for (const slot of reserves) {
      const lane=file(slot), center=Math.round(lane);
      for (let j=center-1;j<=center+1;j++) {
        const gap=files.get(j), offset=Math.abs(lane-j);
        if (!gap || offset>1+1e-8) continue;
        sectors.get(gap).push({slot,offset,adjacent:offset>.5+1e-8});
      }
    }
  }
  // A partial rear row can be half a file off center. Keep symmetric ties stable.
  for (const candidates of sectors.values()) candidates.sort((a,b)=>
    Math.abs(a.offset-b.offset)>1e-8 ? a.offset-b.offset : 0);
  return sectors;
}

export function assignSlots(members, slots, anchor) {
  // Minimize total squared travel. Crossing paths would increase the cost of the pairing.
  const cost=slots.map(([x,z])=>members.map(unit=>(unit.x-anchor.x-x)**2+(unit.z-anchor.z-z)**2));
  const count=members.length, size=count+1;
  const slotPrice=new Float64Array(size), memberPrice=new Float64Array(size);
  const slotForMember=new Int32Array(size), previous=new Int32Array(size);
  const visited=new Uint8Array(size), remainingCost=new Float64Array(size);
  // Each pass extends the optimal assignment by one slot, with column zero as the start of the search.
  for (let slot=1;slot<=count;slot++) {
    slotForMember[0]=slot;
    visited.fill(0);
    remainingCost.fill(Infinity);
    let current=0;
    do {
      visited[current]=1;
      const currentSlot=slotForMember[current], slotCost=cost[currentSlot-1], paid=slotPrice[currentSlot];
      let next=0, best=Infinity;
      for (let member=1;member<=count;member++) {
        if (visited[member]) continue;
        const price=slotCost[member-1]-paid-memberPrice[member];
        if (price<remainingCost[member]) {
          remainingCost[member]=price;
          previous[member]=current;
        }
        if (remainingCost[member]<best) {
          best=remainingCost[member];
          next=member;
        }
      }
      for (let member=0;member<=count;member++) {
        if (visited[member]) {
          slotPrice[slotForMember[member]]+=best;
          memberPrice[member]-=best;
        } else remainingCost[member]-=best;
      }
      current=next;
    } while (slotForMember[current]!==0);
    while (current!==0) {
      const prior=previous[current];
      slotForMember[current]=slotForMember[prior];
      current=prior;
    }
  }
  const assigned=[];
  for (let member=1;member<=count;member++) assigned[slotForMember[member]-1]=members[member-1].id;
  return assigned;
}
