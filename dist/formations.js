export const formations = {
  free: {label:'Free', description:'Loose spacing. Troops find their own way around obstacles and stay together.', speed:1},
  line: {label:'Line', description:'Covers a wider front. Needs more room to deploy.', speed:1},
  block: {label:'Block', description:'Slower march. Tight ranks resist melee.', speed:.88}
};

export function supportsFormation(type, formation) {
  return typeof formation==='string' && Object.hasOwn(formations, formation) && (formation!=='block' || type==='soldier');
}

export function supportsFormationResize(formation) {
  return formation==='line' || formation==='block';
}

export function rankStep(radius) {
  return 2*radius+.12;
}

export function freeSpacing(radius) {
  return 2*radius+.34;
}

export function formationColumns(formation,count,preferred) {
  const normal=formation==='line' ? Math.min(count,Math.ceil(2*Math.sqrt(count)))
    : formation==='block' ? Math.ceil(Math.sqrt(count/1.5)) : Math.ceil(Math.sqrt(count));
  if (!Number.isSafeInteger(preferred) || !supportsFormationResize(formation)) return normal;
  if (formation==='line') {
    let min=Math.min(count,Math.ceil(Math.sqrt(2*count)));
    while (min<count && min<2*Math.ceil(count/min)) min++;
    return Math.max(min,Math.min(count,preferred));
  }
  const min=Math.max(1,Math.floor(Math.sqrt(count/1.5)));
  const max=Math.min(count,Math.ceil(Math.sqrt(count*1.5)));
  return Math.max(min,Math.min(max,preferred));
}

export function formationSlots(formation, count, radius, team, preferred) {
  const free=formation==='free', step=free ? freeSpacing(radius) : rankStep(radius);
  const cols=formationColumns(formation,count,preferred);
  const rows=Math.ceil(count/cols);
  return Array.from({length:count}, (_,i)=>{
    const row=Math.floor(i/cols), rowSize=Math.min(cols,count-row*cols);
    const stagger=free && rows>1 ? (row%2 ? .25 : -.25) : 0;
    const column=i%cols;
    const x=(free ? column+Math.floor((cols-rowSize)/2)-(cols-1)/2+stagger : column-(rowSize-1)/2)*step;
    const depth=(row-(rows-1)/2)*step*(free ? Math.sqrt(3)/2 : 1);
    const z=team ? -depth : depth;
    return free ? [x,z] : [Number(x.toFixed(2)),Number(z.toFixed(2))||0];
  });
}

export function assignSlots(members, slots, anchor) {
  // Minimize total squared travel. Crossing paths would increase the cost of the pairing.
  const cost=slots.map(([x,z])=>members.map(unit=>(unit.x-anchor.x-x)**2+(unit.z-anchor.z-z)**2));
  const count=members.length, size=count+1;
  const slotPrice=new Float64Array(size), memberPrice=new Float64Array(size);
  const slotForMember=new Int32Array(size), previous=new Int32Array(size);
  // Each pass extends the optimal assignment by one slot, with column zero as the start of the search.
  for (let slot=1;slot<=count;slot++) {
    slotForMember[0]=slot;
    const visited=new Uint8Array(size), remainingCost=new Float64Array(size).fill(Infinity);
    let current=0;
    do {
      visited[current]=1;
      const currentSlot=slotForMember[current];
      let next=0, best=Infinity;
      for (let member=1;member<=count;member++) {
        if (visited[member]) continue;
        const price=cost[currentSlot-1][member-1]-slotPrice[currentSlot]-memberPrice[member];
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
