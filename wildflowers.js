import * as T from './three.module.min.js';

const seasonalColors=new Map(Object.entries({
  spring:{
    daisy:['#f4edce','#efc4d2','#eac36e'],
    poppy:['#cf4d5c','#e66b54','#eeab72'],
    bellflower:['#a091d3','#a77eba','#d2afd8'],
    clover:['#e8c1ca','#c96c86','#f0ead4']
  },
  summer:{
    daisy:['#f8efd9','#edc25b','#eec3ba'],
    poppy:['#dc4633','#d25155','#ea875b'],
    bellflower:['#9298d2','#7874ba','#c5a5d6'],
    clover:['#b74458','#cc879d','#f2d9d4'],
    yarrow:['#f4e3bf','#e3b952','#d59e90']
  },
  fall:{
    daisy:['#ad96c8','#e8d8ae','#bd8cab'],
    bellflower:['#9e94bf','#887cac','#c4a4b8'],
    clover:['#b74458','#a65d79','#d4a0a8'],
    yarrow:['#e8d8ae','#d8a34c','#c68c62']
  }
}));

export function wildflowerMix(seed,season) {
  const palette=seasonalColors.get(season);
  if (!palette) return [];

  // Sample without replacement so each seed has its own subset of forms and colors.
  let state=Math.imul(seed^(seed>>>16),0x85ebca6b)^0x3e1f4dd9;
  function index(length) {
    state=(Math.imul(state,1664525)+1013904223)>>>0;
    return Math.floor(state/2**32*length);
  }
  const available=Object.entries(palette);
  return Array.from({length:2+index(2)},()=>{
    const [kind,palette]=available.splice(index(available.length),1)[0];
    const colors=[...palette];
    return {kind,colors:Array.from({length:1+index(2)},()=>colors.splice(index(colors.length),1)[0])};
  });
}

// Waterside flowers grow only along river banks, in the seasons they bloom.
const riversideColors=new Map(Object.entries({
  spring:{iris:['#f1cf4a','#e9bd3c']},
  summer:{iris:['#8e70c6','#a786d4','#f0d457']}
}));

export function riversideFlowers(season) {
  return Object.entries(riversideColors.get(season)??{}).map(([kind,colors])=>({kind,colors}));
}

const stemColor=new T.Color('#708d47');
const petalColor=new T.Color('#ffffff');
const yellowCenter=new T.Color('#f3c769');
const darkCenter=new T.Color('#542d39');

function wildflowerShape(height,build) {
  const positions=[], colors=[], tintWeights=[], indices=[];
  function vertex(x,y,z,color,tint=0) {
    positions.push(x,y,z);
    colors.push(color.r,color.g,color.b);
    tintWeights.push(tint);
  }
  function stem(x,y,z=0,base=0) {
    for (const [dx,dz] of [[.046,0],[0,.046]]) {
      const start=positions.length/3;
      vertex(-dx,base,-dz,stemColor);
      vertex(dx,base,dz,stemColor);
      vertex(x+dx*.5,y,z+dz*.5,stemColor);
      vertex(x-dx*.5,y,z-dz*.5,stemColor);
      indices.push(start,start+1,start+2,start,start+2,start+3);
    }
  }
  function head({x=0,y,z=0,radius,petals,notch=.62,lip=.035,tilt=0,center}) {
    const middle=positions.length/3, edgeCount=petals*3;
    const cosTilt=Math.cos(tilt), sinTilt=Math.sin(tilt);
    vertex(x,y,z,petalColor,1);
    for (let edge=0;edge<edgeCount;edge++) {
      const angle=edge*2*Math.PI/edgeCount;
      const reach=radius*(edge%3===0 ? notch : 1);
      const v=Math.sin(angle)*reach;
      vertex(x+Math.cos(angle)*reach,y+v*sinTilt+lip*cosTilt,z+v*cosTilt-lip*sinTilt,petalColor,1);
      indices.push(middle,middle+1+(edge+1)%edgeCount,middle+1+edge);
    }
    if (center) {
      const disk=positions.length/3, width=.33*radius;
      for (const [u,v] of [[-width,-width],[-width,width],[width,width],[width,-width]]) {
        vertex(x+u,y+.018+v*sinTilt,z+v*cosTilt,center);
      }
      indices.push(disk,disk+1,disk+2,disk,disk+2,disk+3);
    }
  }
  build(stem,head);
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  geometry.setAttribute('petalTint',new T.Float32BufferAttribute(tintWeights,1));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return {height,geometry};
}

export const wildflowerShapes=new Map([
  ['daisy',wildflowerShape(.85,(stem,head)=>{
    stem(0,.85);
    head({y:.85,radius:.28,petals:8,notch:.49,center:yellowCenter});
  })],
  ['poppy',wildflowerShape(1.03,(stem,head)=>{
    stem(0,1.03);
    head({y:1.03,radius:.37,petals:4,notch:.85,lip:.14,center:darkCenter});
  })],
  ['bellflower',wildflowerShape(.96,(stem,head)=>{
    stem(.12,1.12);
    stem(-.17,.77,.09,.46);
    head({x:.12,y:1.08,radius:.25,petals:5,notch:.7,lip:-.18,tilt:.6});
    head({x:-.17,y:.77,z:.09,radius:.19,petals:5,notch:.7,lip:-.13,tilt:-.58});
  })],
  ['clover',wildflowerShape(.63,(stem,head)=>{
    stem(0,.63);
    head({y:.64,radius:.16,petals:6,notch:.88,lip:-.1});
    head({x:-.11,y:.56,z:.04,radius:.13,petals:5,lip:-.07,tilt:.45});
    head({x:.12,y:.55,z:-.05,radius:.12,petals:5,lip:-.07,tilt:-.48});
  })],
  ['iris',wildflowerShape(1.18,(stem,head)=>{
    stem(0,1.18);
    // Sword-shaped leaves fan out from the base.
    stem(.16,.92,.05);
    stem(-.15,.84,-.06);
    stem(.05,.74,-.14);
    head({y:1.16,radius:.31,petals:3,notch:.5,lip:-.2,center:yellowCenter});
    head({y:1.24,radius:.17,petals:3,notch:.6,lip:.13});
  })],
  ['yarrow',wildflowerShape(1.02,(stem,head)=>{
    stem(0,1.02);
    stem(-.22,.91,-.08,.56);
    stem(.22,.96,.08,.56);
    head({y:1.02,radius:.16,petals:6,notch:.82,center:yellowCenter});
    head({x:-.22,y:.91,z:-.08,radius:.14,petals:5,notch:.81,center:yellowCenter});
    head({x:.22,y:.96,z:.08,radius:.14,petals:5,notch:.81,center:yellowCenter});
  })]
]);
