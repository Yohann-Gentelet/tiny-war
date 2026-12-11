import {KEEP_FLAG_HEIGHT,VILLAGE_GATE_DEPTH,VILLAGE_HALF_WIDTH,villageBuildings,villageCottages,villagePoints} from './village-map.js?v=village-life1';

const masonry=['#aaa48f','#bbb29a','#9b9583','#aaa18b','#b2aa95'];
const trim='#c7bda4', mortar='#827a69', shade='#37332b';
const oak='#77583d', timber='#4b392d', plaster='#bc9e7b';
const cobbles=['#a69b83','#9d947d','#b0a38c','#978e7b','#aea08b'];
const dirt=['#968366','#a09072','#938068'];

// Positive depth faces the town gate. The keep and service yard share an inner ward.
export function buildVillageArchitecture(place,ground,banner) {
  const gate=VILLAGE_GATE_DEPTH, wing=VILLAGE_HALF_WIDTH;
  const wall=[
    [-1.46,gate],[-3.63,gate],[-6.06,5.17],[-7.76,3.98],[-wing,2.1],[-wing,-.84],
    [-7.88,-3.96],[-6.36,-6.34],[-3.85,-8.23],[-.2,-8.55],[3.23,-8.19],
    [6.25,-6.28],[7.89,-4.06],[wing,-.91],[wing,1.92],[7.54,4.07],[5.86,5.29],[3.40,gate],[1.46,gate]
  ];

  function pave(from,to,width,colors,endWidth=width) {
    const dx=to[0]-from[0], dz=to[1]-from[1], length=Math.hypot(dx,dz);
    const rows=Math.ceil(length/.39), columns=Math.ceil(width/.39);
    const angle=Math.atan2(dz,dx), along=length/rows;
    for (let row=0;row<rows;row++) for (let column=0;column<columns;column++) {
      const progress=(row+.5)/rows;
      const across=(width+(endWidth-width)*progress)/columns;
      const stagger=(column%2-.5)*along*.22;
      const offset=(column+.5-columns/2)*across;
      const x=from[0]+dx*(progress+stagger/length)-dz*offset/length;
      const z=from[1]+dz*(progress+stagger/length)+dx*offset/length;
      place(x,ground(x,z)+.012,z,along*.985,.08,across*.978,
        colors[(row*7+column*3)%colors.length],true,angle);
    }
  }

  function curtain(from,to,wallIndex,height) {
    const dx=to[0]-from[0], dz=to[1]-from[1], length=Math.hypot(dx,dz);
    const yaw=Math.atan2(dz,dx), count=Math.ceil(length/.57), span=length/count;
    const top=Math.max(ground(...from),ground(...to),ground((from[0]+to[0])/2,(from[1]+to[1])/2))+height;
    for (let index=0;index<count;index++) {
      const t=(index+.5)/count;
      const x=from[0]+dx*t, z=from[1]+dz*t;
      const foot=ground(x,z)-.30;
      place(x,(top+foot)/2,z,span+.025,top-foot,.40,mortar,true,yaw);
      for (let course=0;course<Math.ceil(height/.27);course++) {
        const shift=(course%2-.5)*span*.20;
        place(x+dx/length*shift,top-.24-.26*course,z+dz/length*shift,span*.96,.235,.425,
          masonry[(index*3+course+wallIndex)%masonry.length],true,yaw);
      }
      place(x,top,z,span+.027,.15,.55,trim,true,yaw);
      if (index%2===0) place(x,top+.18,z,span*.63,.24,.49,masonry[0],true,yaw);
    }
  }

  function battlementSquare(x,y,z,w,d) {
    const across=Math.ceil(w/.46), along=Math.ceil(d/.46);
    for (const sign of [-1,1]) {
      for (let i=0;i<across;i++) {
        place(x+(i-(across-1)/2)*w/across,y,z+sign*d/2,w/across*.65,.24,.21,trim);
      }
      for (let i=0;i<along;i++) {
        place(x+sign*w/2,y,z+(i-(along-1)/2)*d/along,.21,.24,d/along*.65,trim);
      }
    }
  }

  function tower(x,z,w,h,base=ground(x,z),round=false) {
    const shape=round ? 'round' : undefined;
    const foot=Math.min(base,ground(x-w*.43,z-w*.43),ground(x+w*.43,z+w*.43))-.44;
    for (const [bottom,top,width,color] of [
      [foot,base+.30,w+.15,masonry[2]],
      [base+.30,base+h-.27,w,masonry[0]],
      [base+h-.27,base+h-.13,w+.15,mortar],
      [base+h-.13,base+h,w+.26,trim]
    ]) place(x,(bottom+top)/2,z,width,top-bottom,width,color,true,undefined,shape);
    if (round) {
      for (let i=0;i<8;i++) {
        const angle=i*Math.PI/4;
        place(x+Math.cos(angle)*w*.47,base+h+.11,z+Math.sin(angle)*w*.47,
          .27,.24,.27,trim,true,angle);
      }
    } else battlementSquare(x,base+h+.11,z,w,w);
    for (let y=base+h-.62;y>base+.35;y-=.86) {
      place(x,y,z+w*.499,.105,.34,.06,shade,false);
      place(x+w*.499,y,z,.06,.34,.105,shade,false);
    }
  }

  function gatehouse(x,z,span,h,color) {
    const base=Math.max(ground(x-span,z),ground(x+span,z),ground(x,z));
    const radius=span-.53, spring=h*.43;
    for (const side of [-1,1]) {
      const pier=x+side*span;
      tower(pier,z,1.12,h,base,true);
      place(pier,base+h-.85,z+.57,.28,.59,.049,color,false);
      place(x+side*(radius+.1),base+spring/2,z,.24,spring,.84,masonry[1]);
    }
    const archTop=spring+radius;
    place(x,base+(archTop+h)/2,z,span*2,h-archTop,.86,masonry[0]);
    place(x,base+h-.04,z,span*2+.19,.14,1.00,trim);
    for (let i=0;i<9;i++) {
      const angle=Math.PI*i/8, dx=Math.cos(angle), dy=Math.sin(angle);
      place(x+dx*(radius+.08),base+spring+dy*(radius+.08),z+.09,
        .235,.32,.94,i%2 ? masonry[1] : trim,true,[dx,dy,0]);
      const offset=(i-4)*span*.205;
      place(x+offset,base+h+.105,z+.4,.20,.23,.25,trim);
    }
  }

  function keep() {
    const {x,depth:z}=villageBuildings.castle;
    const base=ground(x,z), terrace=base+1.79, w=4.36, length=2.84, body=4.80;
    const front=z+length/2;
    const foot=Math.min(ground(-2.95,z+1.63),ground(2.95,z+1.63),ground(0,z-1.6),base)-.52;
    place(x,(terrace+foot)/2,z,6.12,terrace-foot,3.98,masonry[2],true,undefined,'round');
    place(x,terrace-.19,z,6.18,.32,4.06,mortar,true,undefined,'round');
    place(x,terrace-.06,z,6.27,.17,4.12,trim,true,undefined,'round');
    place(x,terrace+.19,z,w+.45,.41,length+.44,masonry[2]);
    place(x,terrace+body/2,z,w,body,length,masonry[0]);
    for (const floor of [1.32,2.73,4.30]) {
      place(x,terrace+floor,z,w+.08,.105,length+.08,masonry[2]);
    }
    place(x,terrace+body-.25,z,w+.22,.15,length+.27,mortar);
    place(x,terrace+body,z,w+.37,.19,length+.39,trim);
    place(x,terrace+body+.08,z,w-.19,.06,length-.21,mortar);
    battlementSquare(x,terrace+body+.18,z,w+.18,length+.24);
    place(x,terrace+body+.435,z-.07,3.54,.71,2.24,'#536168',true,undefined,'gable');
    place(x,terrace+body+.80,z-.07,3.60,.064,.11,'#727b7c');

    for (const [offset,y,width,tone] of [
      [-1.23,.46,.39,1],[1.23,.48,.35,2],[-1.40,1.09,.29,3],[.99,1.19,.47,1],
      [-.44,1.71,.31,4],[.64,2.20,.32,2],[-.91,2.43,.30,1],[1.15,2.61,.39,4],
      [-1.16,3.00,.38,2],[.54,3.08,.38,1],[-.50,3.84,.49,1],[1.11,3.80,.36,3],
      [-1.37,4.07,.27,4],[.35,4.13,.40,2]
    ]) place(x+offset,terrace+y,front+.011,width,.126,.031,masonry[tone]);

    for (const side of [-1,1]) {
      tower(x+side*1.98,z-1.07,1.11,5.93,terrace);
      tower(x+side*1.96,z+1.12,1.27,5.22,terrace);
      for (const level of [1.93,3.42]) {
        const y=terrace+level, col=x+side*.96;
        place(col,y,front+.029,.29,.49,.082,trim);
        place(col,y+.027,front+.078,.161,.40,.035,shade,false);
        place(col,y-.23,front+.105,.37,.11,.21,masonry[1]);
        place(side*(w/2+.021),y,z-.29,.046,.44,.17,shade,false);
      }
      place(x+side*.68,terrace+2.55,front+.068,.23,1.03,.076,banner,false);
      place(x+side*.68,terrace+3.09,front+.08,.38,.050,.13,oak,false);
    }

    place(x,terrace+.74,front+.023,.83,1.32,.11,trim);
    place(x,terrace+.68,front+.089,.63,1.11,.07,shade,false);
    place(x,terrace+.64,front+.139,.51,1.00,.06,timber,false);
    place(x,terrace+3.34,front+.030,.55,.44,.082,trim);
    place(x,terrace+3.34,front+.079,.41,.30,.035,banner,false);
    for (const offset of [-.15,0,.15]) place(x+offset,terrace+3.41,front+.102,.050,.13,.025,trim,false);

    const footDepth=-2.98, topDepth=front+.15, apron=ground(x,footDepth)-.08;
    for (let i=0;i<11;i++) {
      const progress=(i+1)/11, y=apron+(terrace-apron)*progress;
      const depth=footDepth+(topDepth-footDepth)*progress;
      place(x,(y+apron)/2,depth,1.44,y-apron+.06,.22,masonry[(i+2)%masonry.length]);
      place(x,y,depth,1.51,.075,.22,trim);
    }
    place(x,base+(KEEP_FLAG_HEIGHT-1.86),z,.105,2.18,.105,timber,false);
  }

  function house(id,{x,depth:z,width:w,length:d,wallHeight:h,roofHeight:r,roof,facing=1,plaster:walls=plaster}) {
    const base=ground(x,z);
    const stable=id==='stables', workshop=id==='workshop', cottage=id==='cottage';
    const front=z+facing*d/2, bottom=base+.12, eave=bottom+h;
    const plinth=Math.min(ground(x-w*.47,z-d*.45),ground(x+w*.47,z+d*.45),base)-.26;
    place(x,(bottom+plinth)/2,z,w+.11,bottom-plinth,d+.11,masonry[2]);
    place(x,bottom+h/2,z,w,h,d,workshop ? '#ad9f89' : walls);
    place(x,bottom+.067,z,w+.045,.106,d+.057,mortar);
    place(x,eave-.039,z,w+.059,.085,d+.055,timber,false);
    place(x,eave+r/2,z,w+.22,r,d+.26,roof,true,undefined,'gable');
    place(x,eave+r+.012,z,w+.24,.052,.086,roof);
    for (const side of [-1,1]) {
      const end=x+side*w*.47;
      for (const face of [-1,1]) {
        place(end,bottom+h/2,z+face*(d/2+.019),.073,h,.07,timber,false);
        place(x,bottom+h*.52,z+face*(d/2+.018),w,.053,.049,timber,false);
      }
      const wy=bottom+h*.68;
      if (!stable) {
        const wx=x+side*w*.32;
        place(wx,wy,front+facing*.030,.245,.224,.066,timber,false);
        place(wx,wy,front+facing*.072,.137,.145,.024,shade,false);
        place(wx,wy-.12,front+facing*.076,.274,.044,.11,oak);
        if (cottage) {
          place(wx,wy+.05,z-facing*(d/2+.033),.159,.163,.058,timber,false);
          place(wx,wy+.05,z-facing*(d/2+.073),.091,.101,.027,shade,false);
        }
      }
      place(end,bottom+h*.52,z,.052,.18,.23,shade,false);
      place(end,bottom+h*.58,z+d*.28,.059,h*.64,.059,timber,false,[0,.86,side*.51]);
    }

    if (stable) {
      for (const offset of [-.74,0,.74]) {
        place(x+offset,bottom+.38,front+.034,.60,.77,.055,shade,false);
        place(x+offset,bottom+.18,front+.075,.52,.33,.06,oak,false);
        place(x+offset,bottom+.35,front+.11,.57,.07,.07,timber,false);
      }
    } else {
      const width=cottage ? .32 : .45, height=cottage ? .49 : .69;
      place(x,bottom+height/2,front+facing*.031,width+.082,height+.045,.064,timber,false);
      place(x,bottom+height/2,front+facing*.078,width,height,.065,oak,false);
      place(x+width*.28,bottom+height*.48,front+facing*.119,.040,.035,.025,'#c7a361',false);
      place(x,bottom-.025,front+facing*.15,width+.20,.13,.29,trim);
      if (id==='barracks') place(x,eave-.167,front+.12,.27,.39,.052,banner,false);
      if (workshop) {
        place(x+.78,bottom+.34,front+.16,.39,.06,.34,oak);
        place(x+.78,bottom+.48,front+.16,.20,.23,.16,'#515154',false);
      }
    }
  }

  function church() {
    const {x,depth:front}=villagePoints.chapel, z=front-1, base=ground(x,z);
    place(x,base+.45,z,1.11,1.41,2.10,masonry[2]);
    place(x,base+1.35,z,1.26,.61,2.21,'#565c5a',true,Math.PI/2,'gable');
    place(x,base+.47,z-1.03,.88,1.30,.66,masonry[1],true,undefined,'round');
    place(x,base+1.75,front,.83,3.06,.82,masonry[0]);
    place(x,base+2.54,front,.95,.1,.91,trim);
    place(x,base+2.79,front+.417,.29,.36,.044,shade,false);
    place(x,base+2.79,front+.448,.055,.34,.034,mortar);
    place(x,base+3.29,front,1.01,.71,.99,'#576064',true,undefined,'spire');
    place(x,base+3.74,front,.042,.28,.042,oak,false);
    place(x,base+3.785,front,.21,.046,.046,oak,false);
    place(x,base+.52,front+.421,.46,.74,.07,trim);
    place(x,base+.46,front+.467,.32,.64,.06,timber,false);
    for (const depth of [.35,1.00,1.53]) {
      place(x+.561,base+.82,depth,.041,.37,.137,shade,false);
      place(x+.587,base+.62,depth,.12,.064,.23,trim);
    }
    for (const [dx,dz] of [[-.91,-.80],[-1.01,-.21],[.90,-.88]]) {
      const y=ground(x+dx,z+dz);
      place(x+dx,y+.16,z+dz,.18,.38,.095,masonry[2]);
      place(x+dx,y+.32,z+dz,.084,.085,.095,trim);
    }
  }

  function well(x,z) {
    const base=ground(x,z);
    place(x,base+.20,z,.87,.40,.87,masonry[2],true,undefined,'ring');
    place(x,base+.40,z,.94,.13,.94,trim,true,undefined,'ring');
    place(x,base+.10,z,.62,.045,.62,'#52696a',false,undefined,'round');
    for (const sign of [-1,1]) place(x+sign*.40,base+.60,z,.080,1.19,.082,oak);
    place(x,base+.68,z,.93,.079,.084,timber,false);
    place(x,base+.54,z,.027,.29,.029,'#b19b7e',false);
    place(x,base+1.16,z,1.04,.077,.79,oak);
    place(x,base+1.29,z,1.12,.29,.86,'#79614d',true,undefined,'gable');
  }

  function stall(x,z,cloth) {
    const base=ground(x,z);
    for (const i of [-1,1]) for (const j of [-1,1]) {
      place(x+i*.49,base+.46,z+j*.31,.062,.92,.063,oak);
    }
    place(x,base+.42,z+.093,1.06,.093,.51,oak);
    for (let i=0;i<5;i++) {
      const offset=x+(i-2)*.216;
      place(offset,base+.94,z,.22,.28,.84,i%2 ? '#cbbb9b' : cloth,false,undefined,'gable');
      place(offset,base+.513,z+.17,.128,.10,.14,i%2 ? '#b98556' : '#858455',false,undefined,'round');
    }
  }

  function fence(x,z,length,yaw) {
    const count=Math.ceil(length/.53), dx=Math.cos(yaw), dz=Math.sin(yaw);
    for (let i=0;i<=count;i++) {
      const offset=length*(i/count-.5), px=x+dx*offset, pz=z+dz*offset;
      place(px,ground(px,pz)+.17,pz,.080,.49,.082,oak);
    }
    for (const height of [.13,.29]) place(x,ground(x,z)+height,z,length,.063,.071,oak,true,yaw);
  }

  function beds(x,z) {
    const base=ground(x,z);
    place(x,base+.052,z,.83,.15,.96,oak);
    place(x,base+.121,z,.73,.027,.86,'#6d5641',false);
    for (const offset of [-.18,.18]) for (let i=0;i<4;i++) {
      place(x+offset,base+.17,z+(i-1.5)*.212,.16,.13,.16,
        i%2 ? '#6d8253' : '#80945d',true,undefined,'round');
    }
  }

  function bench(x,z) {
    const base=ground(x,z);
    for (const offset of [-.26,.26]) place(x+offset,base+.14,z,.08,.28,.29,timber);
    place(x,base+.29,z,.77,.081,.27,oak);
    place(x,base+.45,z-.13,.77,.19,.075,oak);
  }

  function cart(x,z) {
    const base=ground(x,z);
    place(x,base+.29,z,.64,.095,.89,oak);
    for (const side of [-1,1]) {
      place(x+side*.30,base+.39,z,.070,.18,.89,oak);
      place(x+side*.37,base+.23,z,.41,.41,.091,timber,true,Math.PI/2,'target');
      place(x+side*.26,base+.27,z+.57,.064,.051,.48,oak);
    }
    place(x,base+.42,z-.13,.44,.22,.37,'#a0895c');
  }

  wall.slice(0,-1).forEach((start,i)=>curtain(start,wall[i+1],i,1.03));
  for (const i of [2,5,7,9,11,13,16]) tower(...wall[i],1.09,1.68,undefined,true);
  gatehouse(0,gate,1.38,2.30,banner);
  curtain([-8.16,-2.14],[-1.15,-2.28],1,1.32);
  curtain([1.15,-2.28],[8.12,-2.45],3,1.32);
  gatehouse(0,-2.28,1.07,2.56,banner);

  pave([0,5.98],[0,-2.84],1.33,cobbles,1.75);
  pave([0,5.95],[.34,9.12],1.56,dirt,.89);
  pave([-3.32,2.83],[2.65,2.70],2.20,cobbles,1.91);
  pave([-6.05,2.59],[-5.17,2.55],.53,dirt);
  pave([-5.17,2.55],[-4.58,3.13],.52,dirt);
  pave([-4.58,3.13],[-3.32,3.12],.55,dirt);
  pave([2.58,2.76],[6.88,3.23],.84,dirt,.55);
  pave([-5.25,.17],[-.51,.03],.67,cobbles);
  pave([.48,.19],[6.06,.36],.66,cobbles,.51);
  pave([-5.16,-3.03],[5.21,-3.05],.87,cobbles);
  pave([1.66,-1.80],[5.68,-1.82],.54,dirt,.43);

  keep();
  for (const [id,building] of Object.entries(villageBuildings)) {
    if (id!=='castle') house(id,building);
  }
  for (const cottage of villageCottages) house('cottage',cottage);
  church();

  house('hall',{x:-4.19,depth:-5.62,width:2.21,length:1.04,wallHeight:1.36,roofHeight:.80,roof:'#646767',plaster:'#aca28a'});
  house('store',{x:4.16,depth:-5.71,width:1.79,length:1.12,wallHeight:.85,roofHeight:.52,roof:'#79654d'});
  well(villagePoints.well.x,villagePoints.well.depth);
  well(2.60,-3.66);
  stall(villagePoints.market.x,villagePoints.market.depth,'#9b6150');
  stall(1.67,2.92,'#677776');
  stall(-2.02,.52,'#a48557');
  bench(-3.76,1.24);

  for (const x of [3.26,3.75,4.24]) {
    const z=-2.02, y=ground(x,z);
    place(x,y+.27,z,.081,.52,.082,oak);
    place(x,y+.52,z,.34,.34,.080,'#c5ab73',true,undefined,'target');
    place(x,y+.52,z+.051,.18,.18,.036,'#905944',false,undefined,'target');
  }

  fence(-3.94,5.66,1.09,0);
  fence(3.74,5.63,1.20,0);
  fence(7.20,.52,1.22,Math.PI/2);
  fence(5.58,-3.46,1.26,0);
  fence(6.23,-3.99,1.17,Math.PI/2);
  const {x:gardenX,depth:gardenDepth}=villagePoints.gardens;
  beds(gardenX+.45,gardenDepth-.13);
  beds(gardenX-.45,gardenDepth+.13);
  for (const [x,z] of [[-3.45,5.27],[3.70,5.29],[6.81,.49],[-6.56,-1.03]]) beds(x,z);
  for (const [x,z] of [[-3.59,2.16],[4.51,2.60],[5.92,-3.04]]) cart(x,z);
  for (const [x,z] of [[-5.67,-3.33],[5.92,-4.48],[6.12,-4.63],[5.78,.44],[-1.94,1.34],[3.05,2.37],[1.88,5.40]]) {
    const y=ground(x,z);
    place(x,y+.18,z,.29,.36,.29,oak,true,undefined,'round');
    for (const height of [.08,.25]) place(x,y+height,z,.306,.046,.306,timber,false,undefined,'round');
  }
}
