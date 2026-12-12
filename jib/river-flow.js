function unit(x,z) {
  const length=Math.hypot(x,z)||1;
  return {x:x/length,z:z/length};
}

function flowSegments(path,firstDistance) {
  const directions=path.slice(1).map((end,i)=>unit(end.x-path[i].x,end.z-path[i].z));
  const tangents=path.map((_,i)=>{
    const before=directions[i-1]??directions[i], after=directions[i]??before;
    return unit(before.x+after.x,before.z+after.z);
  });
  let distance=firstDistance;
  return directions.map((direction,i)=>{
    const start=path[i], end=path[i+1];
    const length=Math.hypot(end.x-start.x,end.z-start.z);
    const segment={start,direction,length,distance,from:tangents[i],to:tangents[i+1]};
    distance+=length;
    return segment;
  });
}

function projectFlow(segments,x,z) {
  let best, nearest=Infinity, along, crossX, crossZ;
  for (const segment of segments) {
    const {start,direction,length}=segment;
    const dx=x-start.x, dz=z-start.z;
    const projection=Math.max(0,Math.min(length,dx*direction.x+dz*direction.z));
    const sideX=dx-projection*direction.x, sideZ=dz-projection*direction.z;
    const distanceSq=sideX*sideX+sideZ*sideZ;
    if (distanceSq>=nearest) continue;
    nearest=distanceSq;
    best=segment;
    along=projection;
    crossX=sideX;
    crossZ=sideZ;
  }
  const {distance,length,from,to}=best;
  const t=along/length;
  const tangent=unit(from.x+(to.x-from.x)*t,from.z+(to.z-from.z)*t);
  return {along:distance+along,across:crossZ*tangent.x-crossX*tangent.z,dx:tangent.x,dz:tangent.z,error:nearest};
}

function smoothstep(t) {
  t=Math.max(0,Math.min(1,t));
  return t*t*(3-2*t);
}

export function riverFlowAttributes({paths,triangles},{columns,rows,spacing,halfWidth,halfDepth}) {
  const [main,branch]=paths;
  const upstream=flowSegments(main,0);
  const junction=branch && main.findIndex(point=>point.x===branch[0].x && point.z===branch[0].z);
  const forkDistance=branch ? upstream[junction].distance : 0;
  const downstream=branch ? flowSegments(branch,forkDistance) : null;
  const vertices=new Float32Array(columns*rows*4);
  const visited=new Uint8Array(columns*rows);
  for (const index of triangles) {
    if (visited[index]) continue;
    visited[index]=1;
    const x=(index%columns)*spacing-halfWidth, z=Math.floor(index/columns)*spacing-halfDepth;
    const flow=projectFlow(upstream,x,z);
    if (downstream) {
      const fork=projectFlow(downstream,x,z);
      // Start both branches at the same distance, then gradually give the smaller branch its own texture.
      const progress=smoothstep((fork.along-forkDistance)/20);
      const approach=Math.max(smoothstep((fork.along-forkDistance)/4),smoothstep((flow.along-forkDistance+5)/8));
      const blend=approach*smoothstep(.5+(Math.sqrt(flow.error)-Math.sqrt(fork.error))/4);
      flow.along+=(fork.along-flow.along)*blend;
      flow.across+=(fork.across+6*progress-flow.across)*blend;
      flow.dx+=(fork.dx-flow.dx)*blend;
      flow.dz+=(fork.dz-flow.dz)*blend;
    }
    vertices.set([flow.along,flow.across,flow.dx,flow.dz],index*4);
  }
  return vertices;
}
