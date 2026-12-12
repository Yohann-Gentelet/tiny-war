const fullTurn=2*Math.PI;
const bankBlend=12;
const maxLevelDifference=5.5;
const wadingDepth=.52;
const drainageSpacing=6;
const widthExponent=.5;

function smoothstep(value) {
  const t=Math.max(0,Math.min(1,value));
  return t*t*(3-2*t);
}

function riverRandom(seed) {
  let state=(seed^0xc00a781f)>>>0;
  return ()=>{
    state=(state+0x9e3779b9)>>>0;
    let value=Math.imul(state^(state>>>16),0x21f0aaad);
    value=Math.imul(value^(value>>>15),0x735a2d97);
    return ((value^(value>>>15))>>>0)/2**32;
  };
}

function contributingArea({halfWidth,halfDepth,heightAt,contains}) {
  const columns=Math.floor(2*halfWidth/drainageSpacing)+1, rows=Math.floor(2*halfDepth/drainageSpacing)+1;
  const heights=new Float32Array(columns*rows).fill(NaN), area=new Float32Array(heights.length), order=[];
  for (let row=0;row<rows;row++) for (let column=0;column<columns;column++) {
    const x=column*drainageSpacing-halfWidth, z=row*drainageSpacing-halfDepth;
    if (!contains(x,z,0)) continue;
    const index=row*columns+column;
    heights[index]=heightAt(x,z);
    area[index]=1;
    order.push(index);
  }
  // Route one unit of runoff per cell down its steepest descent on the elevation grid.
  order.sort((a,b)=>heights[b]-heights[a]);
  for (const index of order) {
    const column=index%columns, row=Math.floor(index/columns);
    let receiver=-1, slope=0;
    for (let dz=-1;dz<=1;dz++) for (let dx=-1;dx<=1;dx++) {
      const x=column+dx, z=row+dz;
      if ((!dx && !dz) || x<0 || x>=columns || z<0 || z>=rows) continue;
      const neighbor=z*columns+x;
      const drop=(heights[index]-heights[neighbor])/(dx && dz ? Math.SQRT2 : 1);
      if (drop>slope) {
        slope=drop;
        receiver=neighbor;
      }
    }
    if (receiver>=0) area[receiver]+=area[index];
  }
  return (x,z)=>{
    const column=Math.round((x+halfWidth)/drainageSpacing), row=Math.round((z+halfDepth)/drainageSpacing);
    let nearby=0;
    for (let dz=-1;dz<=1;dz++) for (let dx=-1;dx<=1;dx++) {
      const sampleX=column+dx, sampleZ=row+dz;
      if (sampleX>=0 && sampleX<columns && sampleZ>=0 && sampleZ<rows) {
        nearby=Math.max(nearby,area[sampleZ*columns+sampleX]);
      }
    }
    return nearby;
  };
}

function channel(start,end,halfWidth,random) {
  const dx=end.x-start.x, dz=end.z-start.z, length=Math.hypot(dx,dz);
  const steps=Math.ceil(length/1.6);
  const sweep=(random()-.5)*Math.min(55,length*.48);
  // Leopold and Wolman (1960) measured meander wavelengths of about eleven channel widths.
  const cycles=length/(10.9*2*halfWidth);
  const amplitude=Math.min(halfWidth*(.9+random()*.85),length*.14);
  const phase=random()*fullTurn;
  const startBend=Math.sin(phase);
  return Array.from({length:steps+1},(_,i)=>{
    const t=i/steps;
    const bend=Math.sin(fullTurn*cycles*t+phase);
    const offset=Math.sin(Math.PI*t)*(sweep+amplitude*bend);
    return {
      x:start.x+t*dx-offset*dz/length, z:start.z+t*dz+offset*dx/length,
      halfWidth:halfWidth*(1+.035*(bend-startBend))
    };
  });
}

function widenDownstream(points,runoffAt) {
  let discharge=1, largestCatchment=0;
  for (const point of points) {
    largestCatchment=Math.max(largestCatchment,runoffAt(point.x,point.z));
    const target=1+.38*Math.min(1,Math.log2(1+largestCatchment)/7);
    discharge+=(target-discharge)*.14;
    // Bankfull width follows a discharge power law (Leopold and Maddock, 1953).
    point.halfWidth*=discharge**widthExponent;
  }
}

function valleyCost(points,{level,heightAt,runoffAt}) {
  let cost=0;
  for (const {x,z} of points) {
    const cut=heightAt(x,z)-level;
    cost+=.42*cut*cut-.7*Math.log2(1+runoffAt(x,z));
  }
  return cost/points.length+65/points.length;
}

function fitsChannel(points,{contains,landmarks}) {
  const entry=points[0], exit=points.at(-1);
  return points.every(({x,z,halfWidth})=>{
    const clearance=halfWidth+1.2;
    const nearEnd=Math.min(Math.hypot(x-entry.x,z-entry.z),Math.hypot(x-exit.x,z-exit.z))<16;
    return contains(x,z,nearEnd ? 0 : clearance)
      && !landmarks.some(site=>Math.hypot(x-site.x,z-site.z)<site.radius+halfWidth+bankBlend);
  });
}

function extendBeyondBattlefield(point,neighbor,{halfWidth,halfDepth,onField}) {
  const dx=point.x-neighbor.x, dz=point.z-neighbor.z, length=Math.hypot(dx,dz);
  const radius=Math.hypot(point.x,point.z), outwardX=point.x/radius, outwardZ=point.z/radius;
  const continuation=(x,z)=>{
    const sideX=x>0 ? halfWidth : -halfWidth, sideZ=z>0 ? halfDepth : -halfDepth;
    const distance=Math.min(x ? (sideX-point.x)/x : Infinity,z ? (sideZ-point.z)/z : Infinity);
    return {x:point.x+(distance+2)*x,z:point.z+(distance+2)*z,halfWidth:point.halfWidth};
  };
  // Continue the bend into the forest, steering outward if the edge curves back across it.
  const end=continuation(dx/length+outwardX,dz/length+outwardZ);
  const span=Math.hypot(end.x-point.x,end.z-point.z);
  for (let distance=2;distance<span;distance+=4) {
    const t=distance/span;
    if (onField(point.x+(end.x-point.x)*t,point.z+(end.z-point.z)*t)) return continuation(outwardX,outwardZ);
  }
  return end;
}

export function* riverCandidates(seed,terrain) {
  const random=riverRandom(seed);
  if (random()>=.34) return;
  const {shoreline,heightAt}=terrain;
  const runoffAt=contributingArea(terrain);
  const wantsFork=random()<.52;
  const candidates=[];
  for (let attempt=0;attempt<240 && candidates.length<16;attempt++) {
    let entryHeading=random()*fullTurn;
    let exitHeading=entryHeading+(.92+random()*1.74)*(random()<.5 ? -1 : 1);
    let inlet=shoreline(entryHeading), outlet=shoreline(exitHeading);
    if (heightAt(inlet.x,inlet.z)<heightAt(outlet.x,outlet.z)) {
      [inlet,outlet]=[outlet,inlet];
      [entryHeading,exitHeading]=[exitHeading,entryHeading];
    }
    const main=channel(inlet,outlet,6.2+random()*1.25,random);
    widenDownstream(main,runoffAt);
    if (!fitsChannel(main,terrain)) continue;
    const heights=main.map(({x,z})=>heightAt(x,z));
    const low=Math.min(...heights), high=Math.max(...heights);
    const level=Math.floor((low+wadingDepth)*4)/4;
    if (high-level>maxLevelDifference) continue;

    let cost=valleyCost(main,{level,heightAt,runoffAt});
    const entry=main[0], exit=main.at(-1), exits=[exit];
    const paths=[main];
    if (wantsFork) {
      const junction=Math.floor((main.length-1)*(.36+.2*random()));
      const side=Math.sign(exitHeading-entryHeading);
      for (let branchAttempt=0;branchAttempt<10;branchAttempt++) {
        const heading=exitHeading+(.34+random()*.55)*(branchAttempt%2 ? -side : side);
        const fork=main[junction], end=shoreline(heading);
        if (Math.hypot(end.x-exit.x,end.z-exit.z)<42 || Math.hypot(end.x-entry.x,end.z-entry.z)<48
          || Math.hypot(end.x-fork.x,end.z-fork.z)<48) continue;
        // Unequal partitions are observed in river bifurcations (Bertoldi and Tubino, 2007).
        const mainShare=.62+.13*random();
        const branch=channel(fork,end,fork.halfWidth*(1-mainShare)**widthExponent,random);
        if (!fitsChannel(branch,terrain)) continue;
        if (branch.some(({x,z})=>{
          const height=heightAt(x,z);
          return height<level-wadingDepth || height>level+maxLevelDifference;
        })) continue;
        // After separating, keep the branch clear of the main channel and its upstream reach.
        const upstream=main.slice(0,junction);
        const overlaps=(point,other)=>Math.hypot(point.x-other.x,point.z-other.z)<point.halfWidth+other.halfWidth;
        if (branch.some(point=>Math.hypot(point.x-fork.x,point.z-fork.z)>2.5*fork.halfWidth
          && upstream.some(other=>overlaps(point,other)))) continue;
        const touches=branch.map(point=>main.some(other=>overlaps(point,other)));
        const separation=touches.indexOf(false);
        if (separation<0 || separation>=branch.length*.46 || touches.slice(separation).includes(true)) continue;
        const mainWidth=fork.halfWidth*mainShare**widthExponent;
        for (let i=junction;i<main.length;i++) {
          const transition=Math.min(1,(i-junction)/10);
          main[i].halfWidth+=(mainWidth-main[i].halfWidth)*transition;
        }
        cost=.7*cost+.3*valleyCost(branch,{level,heightAt,runoffAt});
        exits.push(branch.at(-1));
        branch.push(extendBeyondBattlefield(branch.at(-1),branch.at(-2),terrain));
        paths.push(branch);
        break;
      }
    }
    if (wantsFork && paths.length===1) cost+=.5;
    main.unshift(extendBeyondBattlefield(entry,main[1],terrain));
    main.push(extendBeyondBattlefield(exit,main.at(-2),terrain));
    candidates.push({entry,exits,paths,level,cost});
  }
  candidates.sort((a,b)=>a.cost-b.cost);
  for (const {entry,exits,paths,level} of candidates) {
    yield {entry,exits,paths,level};
  }
}

export function riverbedHeight(height,bank,level) {
  if (bank>=bankBlend) return height;
  // Keep a dry lip around the channel before blending into the surrounding terrain.
  const profile=level-wadingDepth+(wadingDepth+.7)*smoothstep((bank+1.8)/3.6);
  const blend=smoothstep((bank-3.5)/(bankBlend-3.5));
  return profile+(height-profile)*blend;
}

export function shapeRiverTiles({paths,level},{heights,halfWidth,halfDepth,columns,rows,spacing}) {
  const banks=new Float32Array(heights.length).fill(bankBlend);
  for (const path of paths) for (let i=1;i<path.length;i++) {
    const start=path[i-1], end=path[i], dx=end.x-start.x, dz=end.z-start.z;
    const lengthSq=dx*dx+dz*dz;
    const reach=Math.max(start.halfWidth,end.halfWidth)+bankBlend;
    const firstX=Math.max(0,Math.floor((Math.min(start.x,end.x)-reach+halfWidth)/spacing));
    const lastX=Math.min(columns-1,Math.floor((Math.max(start.x,end.x)+reach+halfWidth)/spacing));
    const firstZ=Math.max(0,Math.floor((Math.min(start.z,end.z)-reach+halfDepth)/spacing));
    const lastZ=Math.min(rows-1,Math.floor((Math.max(start.z,end.z)+reach+halfDepth)/spacing));
    for (let row=firstZ;row<=lastZ;row++) for (let column=firstX;column<=lastX;column++) {
      const x=column*spacing-halfWidth-start.x, z=row*spacing-halfDepth-start.z;
      const t=Math.max(0,Math.min(1,(x*dx+z*dz)/lengthSq));
      const radius=start.halfWidth+(end.halfWidth-start.halfWidth)*t;
      const index=row*columns+column;
      banks[index]=Math.min(banks[index],Math.hypot(x-t*dx,z-t*dz)-radius);
    }
  }
  const bed=heights.map((height,i)=>riverbedHeight(height,banks[i],level));
  return {bed,banks};
}

export function submergedRiverTriangles({heights,columns,rows},banks,level) {
  const triangles=[];
  const include=(a,b,c)=>Math.min(banks[a],banks[b],banks[c])<.7 && Math.min(heights[a],heights[b],heights[c])<level;
  for (let row=0;row<rows-1;row++) for (let column=0;column<columns-1;column++) {
    const a=row*columns+column, b=a+1, c=a+columns, d=c+1;
    if (include(a,c,b)) triangles.push(a,c,b);
    if (include(b,c,d)) triangles.push(b,c,d);
  }
  return triangles;
}

export function onRiverbed(river,x,z,padding=0) {
  if (!river) return false;
  return river.bankAt(x,z)<.7+padding;
}
