import {isSiege} from './siege.js?v=battering-ram1';

export const formations = {
  free: {label:'Free', description:'Loose spacing. Troops find their own way around obstacles and stay together.', speed:1},
  line: {label:'Line', description:'Covers a wider front. Needs more room to deploy.', speed:1},
  block: {label:'Block', description:'Slower march. Tight ranks resist melee.', speed:.88, rigid:true},
  column: {label:'Column', description:'Cavalry ride in narrow, deep ranks.', speed:1},
  'shield-wall': {label:'Shield Wall', description:'Rigid ranks with shieldbearers in front.', speed:1, rigid:true},
  loose: {label:'Loose', description:'Archers spread out and regroup with room between them.', speed:1}
};

export function supportsFormation(type, formation, hasShields=false) {
  switch (formation) {
    case 'free': return true;
    case 'line': return !isSiege(type);
    case 'block': return type==='soldier';
    case 'column': return type==='cavalry';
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

export function formationColumns(formation,count,preferred,shields=count) {
  if (!count) return 0;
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

export function formationSlots(formation, count, radius, team, preferred, shields=0) {
  if (!count) return [];
  const free=formation==='free', step=formationSpacing(formation,radius);
  const cols=formationColumns(formation,count,preferred,shields), rows=Math.ceil(count/cols);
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
