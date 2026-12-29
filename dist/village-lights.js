import * as T from './three.module.min.js';

export function villageLightLevel(daylight) {
  return 1-T.MathUtils.smoothstep(daylight,.08,.42);
}

function fireGlow() {
  const size=64, pixels=new Uint8Array(size*size*4).fill(255);
  for (let y=0;y<size;y++) for (let x=0;x<size;x++) {
    const radius=Math.hypot(x+.5-size/2,y+.5-size/2)/(size/2);
    pixels[(y*size+x)*4+3]=255*Math.max(0,1-radius)**2;
  }
  const map=new T.DataTexture(pixels,size,size);
  map.magFilter=map.minFilter=T.LinearFilter;
  map.needsUpdate=true;
  return new T.SpriteMaterial({map,color:0xff831d,transparent:true,
    blending:T.AdditiveBlending,depthWrite:false});
}

// A broad incandescent base pinches into a curved, cooler tip. Each tongue
// turns separately so its silhouette still reads from above and from the side.
function flameShape() {
  const rings=[
    [0,0,0,0xff8821],[.71,.06,0,0xffc239],[1,.25,0,0xfff6a0],
    [.76,.48,.13,0xffcc37],[.42,.70,.42,0xff7211],[0,1,.25,0xf73706]
  ];
  const shape=new T.LatheGeometry(rings.map(([r,y])=>new T.Vector2(r,y)),7);
  const position=shape.attributes.position, colors=[];
  for (let i=0;i<position.count;i++) {
    const [,,bend,color]=rings[i%rings.length];
    position.setX(i,position.getX(i)+bend);
    colors.push(...new T.Color(color).toArray());
  }
  shape.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  return shape;
}

export function createVillageLights(torches) {
  const group=new T.Group(), halo=fireGlow();
  // Early settlements use one open fire instead of the street torches.
  const hearth=!!torches[0]?.campfire;
  const size=hearth ? 2.45 : 1, base=hearth ? .13 : 1.074;
  const sources=torches.map(()=>{
    const light=new T.PointLight(0xff9b43,0);
    const glow=new T.Sprite(halo);
    light.add(glow);
    group.add(light);
    return {light,glow};
  });
  function relocate(positions) {
    positions.forEach(({x,depth},i)=>sources[i].light.position.set(x,1.26,-depth));
  }
  relocate(torches);
  const fire=new T.InstancedMesh(flameShape(),
    new T.MeshBasicMaterial({vertexColors:true,transparent:true}),torches.length*3);
  const embers=new T.InstancedMesh(new T.OctahedronGeometry(1),
    new T.MeshBasicMaterial({color:0xffb02c,transparent:true}),torches.length*2);
  group.add(fire,embers);
  const pose=new T.Object3D();

  function update(level,time,scale,reducedMotion=false) {
    if (hearth) level=.8+.2*level;
    group.visible=level>0;
    if (!group.visible) return;
    if (reducedMotion) time=0;
    embers.visible=!reducedMotion;
    halo.opacity=.45*level;
    fire.material.opacity=embers.material.opacity=level;
    sources.forEach(({light,glow},i)=>{
      const {x,z}=light.position;
      const phase=time*8+i*2.4;
      const flicker=1+.09*Math.sin(phase)+.055*Math.cos(phase*2.3)+.04*Math.sin(phase*.47);
      // Three scales child positions, but light range and inverse-square
      // intensity are in world units. Keep the same reach on every map.
      light.distance=2.75*scale*size;
      light.intensity=2.55*scale*scale*level*flicker*size;
      light.position.y=base+(.016+.17*flicker)*size;
      glow.scale.setScalar(1.48*flicker*size);

      for (let j=0;j<3;j++) {
        const angle=i*1.7+j*2.65+.55*Math.sin(phase*.61+j);
        const offset=j ? .085*size : 0;
        const width=j ? .063 : .114;
        const height=j ? .26+.078*Math.sin(phase*1.23+j*3) : .46*flicker;
        pose.position.set(x+offset*Math.cos(angle),base,z-offset*Math.sin(angle));
        pose.rotation.set(0,angle,(j ? -.23 : 0)+.16*Math.sin(phase+j));
        pose.scale.set(width,height,width).multiplyScalar(size);
        pose.updateMatrix();
        fire.setMatrixAt(3*i+j,pose.matrix);
      }
      if (reducedMotion) return;
      for (let j=0;j<2;j++) {
        const age=(time*(.84+j*.18)+i*.37+j*.51)%1;
        const radius=.019*(1-age*age)*size;
        pose.position.set(x+size*age*(.13+.073*Math.sin(phase+j)),base+size*(.296+age*.64),z+size*.1*Math.cos(phase*.52+j));
        pose.scale.set(radius,1.85*radius,radius);
        pose.updateMatrix();
        embers.setMatrixAt(2*i+j,pose.matrix);
      }
    });
    fire.instanceMatrix.needsUpdate=embers.instanceMatrix.needsUpdate=true;
  }
  function dispose() {
    group.removeFromParent();
    for (const mesh of [fire,embers]) {
      mesh.geometry.dispose();
      mesh.material.dispose();
      mesh.dispose();
    }
    halo.map.dispose();
    halo.dispose();
  }
  return {group,update,relocate,dispose};
}
