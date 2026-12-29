import {archeryTargets,campfire,KEEP_FLAG_HEIGHT,villageBuildings,villageCottages,villagePoints} from './village-map.js?v=growth1';
import {VILLAGE_GATE_DEPTH,citadelWall as wall,citadelTowers,cityGate,lotPosition,plot,
  villagePlots,villageRandom,wardStalls,wardWells} from './village-wards.js?v=wards2';
export {CITY_RADIUS} from './village-wards.js?v=wards2';

const masonry=['#aaa48f','#bbb29a','#9b9583','#aaa18b','#b2aa95'];
const trim='#c7bda4', mortar='#827a69', shade='#37332b';
const oak='#77583d', timber='#4b392d', plaster='#bc9e7b';
const cobbles=['#b5ab96','#aba28f','#bdb29b','#a89e8d','#b8ac98'];
const paving=['#9d9688','#a69f91','#a29b8c','#aca597','#a69e8e'];
const dirt=['#968366','#a09072','#938068'];
const roofs=['#a85339','#7c4840','#a06545','#b4754d','#546779','#8b4937','#56635e'];
const facades=['#d1b995','#bf996f','#b4a58c','#dbc49f'];

// Keep the gate on the central axis while the two halves of the citadel
// trade sides. The same reflection applies to doors, props and roof angles.
export function buildVillageArchitecture(emit,ground,banner,layout) {
  const {perimeter,streets,lots,homes,hand,level,plots}=layout;
  const gate=VILLAGE_GATE_DEPTH;
  const greens=[], torches=[];
  let place=emit;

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

  function torch(x,z) {
    const y=ground(x,z);
    place(x,y+.13,z,.19,.25,.19,masonry[2]);
    place(x,y+.61,z,.086,.89,.086,timber,false);
    place(x,y+1,z,.16,.15,.16,'#433934',false,0,'round');
    place(x,y+1.08,z,.23,.058,.23,'#846139',false,0,'round');
    torches.push({x,depth:z});
  }

  function gatehouse(x,z,span,h,color) {
    const base=Math.max(ground(x-span,z),ground(x+span,z),ground(x,z));
    const radius=span-.53, spring=h*.43;
    for (const side of [-1,1]) {
      const pier=x+side*span;
      torch(x+side*(radius+.12),z+.75);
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
        place(col,y+.027,front+.078,.161,.40,.035,shade,false,0,'pane');
        place(col,y-.23,front+.105,.37,.11,.21,masonry[1]);
        place(side*(w/2+.021),y,z-.29,.046,.44,.17,shade,false,0,'pane');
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

  function rotatedPlace(cx,cz,yaw) {
    if (!yaw) return place;
    const c=Math.cos(yaw), s=Math.sin(yaw);
    return (x,y,z,w,h,d,color,snowy,angle=0,shape)=>{
      const dx=x-cx, dz=z-cz;
      const orientation=Array.isArray(angle) ? [s*angle[2],angle[1],c*angle[2]] : yaw+angle;
      place(cx+c*dx-s*dz,y,cz+s*dx+c*dz,w,h,d,color,snowy,orientation,shape);
    };
  }

  function house(id,{x,depth:z,width:w,length:d,wallHeight:h,roofHeight:r,roof,facing=1,plaster:walls=plaster,yaw}) {
    const place=rotatedPlace(x,z,yaw);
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
        place(wx,wy,front+facing*.072,.137,.145,.024,shade,false,0,'pane');
        place(wx,wy-.12,front+facing*.076,.274,.044,.11,oak);
        if (cottage) {
          place(wx,wy+.05,z-facing*(d/2+.033),.159,.163,.058,timber,false);
          place(wx,wy+.05,z-facing*(d/2+.073),.091,.101,.027,shade,false,0,'pane');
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
    place(x,base+2.79,front+.417,.29,.36,.044,shade,false,0,'pane');
    place(x,base+2.79,front+.448,.055,.34,.034,mortar);
    place(x,base+3.29,front,1.01,.71,.99,'#576064',true,undefined,'spire');
    place(x,base+3.74,front,.042,.28,.042,oak,false);
    place(x,base+3.785,front,.21,.046,.046,oak,false);
    place(x,base+.52,front+.421,.46,.74,.07,trim);
    place(x,base+.46,front+.467,.32,.64,.06,timber,false);
    for (const depth of [.35,1.00,1.53]) {
      place(x+.561,base+.82,depth,.041,.37,.137,shade,false,0,'pane');
      place(x+.587,base+.62,depth,.12,.064,.23,trim);
    }
    for (const [dx,dz] of [[-.91,-.80],[-1.01,-.21],[.90,-.88]]) {
      const y=ground(x+dx,z+dz);
      place(x+dx,y+.16,z+dz,.18,.38,.095,masonry[2]);
      place(x+dx,y+.32,z+dz,.084,.085,.095,trim);
    }
  }

  function well(x,z,yaw=0) {
    const place=rotatedPlace(x,z,yaw);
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

  function stall(x,z,cloth,yaw=0,goods) {
    const place=rotatedPlace(x,z,yaw);
    const base=ground(x,z);
    for (const i of [-1,1]) for (const j of [-1,1]) {
      place(x+i*.49,base+.46,z+j*.31,.062,.92,.063,oak);
    }
    place(x,base+.42,z+.093,1.06,.093,.51,oak);
    for (let i=0;i<5;i++) {
      const offset=x+(i-2)*.216;
      place(offset,base+.94,z,.22,.28,.84,i%2 ? '#cbbb9b' : cloth,false,undefined,'gable');
      const item=(height,w,h,d,color,shape)=>place(offset,base+height,z+.17,w,h,d,color,false,0,shape);
      switch (goods) {
        case 'apples': item(.54,.16,.15,.16,i%2 ? '#a9bd50' : '#c9472f','round'); break;
        case 'cheese': item(.53,.19,.13,.2,'#efc166','round'); break;
        case 'fish': item(.51,.105,.08,.28,'#9cb7be'); break;
        case 'cloth': item(.54,.17,.15,.28,i%2 ? '#395876' : '#a05978'); break;
        case 'tools':
          item(.5,.04,.05,.33,oak);
          item(.54,.14,.08,.07,'#555967');
          break;
        case 'flowers':
          item(.55,.14,.17,.17,'#64814a','round');
          item(.66,.13,.1,.13,i%2 ? '#f0ce62' : '#bb6c92','round');
          break;
        default: item(.513,.128,.10,.14,i%2 ? '#b98556' : '#858455','round');
      }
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

  function beds(x,z,paired=false) {
    if (!paired) greens.push([x,z,1.26,1.36]);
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

  function outerWall() {
    for (const [i,[x,z]] of perimeter.entries()) {
      if (i) curtain(perimeter[i-1],[x,z],i,1.55);
      if (!i || i===perimeter.length-1) continue;
      const roofed=i%3===1, y=ground(x,z);
      tower(x,z,1.32,2.5,y,!roofed);
      if (roofed) {
        place(x,y+3.26,z,1.85,1.65,1.85,'#445868',true,0,'spire');
        place(x,y+4.1,z,.1,.22,.1,'#e1ba68');
        place(x,y+1.79,z+.68,.38,.9,.055,banner,false);
      }
    }
    gatehouse(0,cityGate,1.6,3.05,banner);
    place(0,ground(0,cityGate)+3.6,cityGate,3.57,.96,1.55,'#495969',true,0,'gable');
  }

  function belfry(x,z) {
    const y=ground(x,z);
    tower(x,z,1.4,3.24,y);
    place(x,y+3.75,z,1.06,1.03,1.06,masonry[1]);
    for (const sign of [-1,1]) {
      place(x,y+3.8,z+sign*.54,.36,.63,.04,shade,false,0,'pane');
      place(x+sign*.54,y+3.8,z,.04,.63,.36,shade,false,0,'pane');
    }
    place(x,y+4.28,z,1.35,.15,1.35,trim);
    place(x,y+5.25,z,1.56,1.95,1.56,'#486679',true,0,'spire');
    place(x,y+6.25,z,.13,.32,.13,'#dcac52');
  }

  function cypress(x,z,h,lawn=true) {
    if (lawn) greens.push([x,z,1.05,1.05]);
    const y=ground(x,z);
    place(x,y+.34,z,.15,.68,.15,timber);
    place(x,y+h*.52,z,.68,h*.65,.68,'#38543e',true,.4,'round');
    place(x,y+h*.8,z,.55,h*.46,.55,'#577344',true,.4,'spire');
  }

  function grove(x,z) {
    greens.push([x,z,2.52,2.38]);
    const y=ground(x,z);
    for (const side of [-1,1]) {
      const u=x+side*.54, v=z+side*.38;
      if (random()<.3) {
        cypress(u,v,1.6+random(),false);
        continue;
      }
      const h=1.14+random()*.72;
      place(u,y+h*.45,v,.17,h*.9,.17,timber);
      const leaf=pick(['#728e43','#527745','#9a9c45','#668348']);
      for (const [dx,dz,dy,size] of [[-.23,.06,0,.94],[.26,-.13,.14,.93],[0,0,.48,.86]]) {
        place(u+dx,y+h+dy,v+dz,size,.88,size,leaf,true,undefined,'round');
      }
    }
  }

  // A block shares side walls, but each household has its own door and roof.
  const random=villageRandom(layout.seed^0x985ca0d5);
  const localRoofs=roofs.concat(Array(4).fill(roofs[layout.seed%roofs.length]));
  const pick=list=>list[Math.floor(random()*list.length)];
  function townhouses(x,z,width,depth,yaw,count) {
    const draw=rotatedPlace(x,z,yaw), base=ground(x,z);
    let left=x-width/2;
    for (let i=0;i<count;i++) {
      const remaining=count-i;
      const w=(x+width/2-left)/remaining*(remaining===1 ? 1 : .9+.2*random());
      const cx=left+w/2, d=depth*(.84+.16*random()), front=z+d/2;
      left+=w;
      const h=.60+random()*.28, eave=base+h, roof=pick(localRoofs);
      const gable=random()<.46, r=(gable ? .37 : .26)+random()*.15;
      draw(cx,base+.04,z,w,.16,d+.03,masonry[2]);
      draw(cx,base+h/2+.05,z,w,h-.1,d,pick(facades));
      draw(cx,eave-.035,z,w,.07,d+.055,timber,false);
      if (gable) {
        draw(cx,eave+r/2,z,d+.16,r,w,roof,true,Math.PI/2,'gable');
        draw(cx,eave+.12,front+.085,.13,.14,.026,shade,false,0,'pane');
      } else {
        draw(cx,eave+r/2,z,w,r,d+.16,roof,true,0,'gable');
        draw(cx,eave+r,z,w,.048,.067,roof);
      }
      for (const sign of [-1,1]) {
        draw(cx+sign*(w/2-.03),base+h/2,front+.012,.06,h,.045,timber,false);
        draw(cx+sign*w*.23,eave-.22,z-d/2-.02,.13,.19,.05,shade,false);
        if (sign<0 ? i===0 : i===count-1) {
          draw(cx+sign*w/2,eave-.28,z,.04,.22,.15,timber,false);
        }
      }
      draw(cx-.13,base+.29,front+.025,.29,.49,.06,timber,false);
      draw(cx+.18,base+.41,front+.036,.14,.18,.05,shade,false,0,'pane');
      if (random()<.34) {
        draw(cx+w*.23,eave+r,z-.11,.14,.46,.16,masonry[2]);
        draw(cx+w*.23,eave+r+.23,z-.11,.18,.07,.2,trim);
      }
    }
  }

  function wardVenue(id,lot) {
    const {x,depth:z,yaw}=lot, base=ground(x,z);
    // Local +z faces the street. Leave the middle of the apron clear for visitors.
    function part(dx,y,dz,w,h,d,color,shape,snowy=true) {
      const [px,pz]=lotPosition(lot,dx,dz);
      place(px,base+y,pz,w,h,d,color,snowy,yaw,shape);
    }
    function shop(roof,h=1.05,w=1.94,walls='#dec9a5') {
      const [cx,cz]=lotPosition(lot,0,-.46);
      house(id,{x:cx,depth:cz,width:w,length:1.2,yaw,roof,plaster:walls,wallHeight:h,roofHeight:.51});
    }
    function seat(dx,dz) {
      for (const side of [-1,1]) part(dx+side*.26,.13,dz,.08,.26,.25,timber);
      part(dx,.27,dz,.76,.08,.27,oak);
      part(dx,.42,dz-.11,.76,.22,.07,oak);
    }
    function counter(color) {
      part(.76,.21,.6,.72,.42,.4,oak);
      for (let i=0;i<5;i++) {
        const cloth=i%2 ? '#f2dda7' : color, dx=.76+(i-2)*.19;
        part(dx,1.02,.52,.19,.075,.82,cloth,undefined,false);
        part(dx,.94,.92,.19,.16,.05,cloth,undefined,false);
      }
    }
    function tree(dx,dz,size,fruit=false) {
      part(dx,.51,dz,.18,1.02,.18,timber);
      for (const [a,b,y,leaf] of [[-.26,.04,1,'#597b45'],[.25,-.08,1.13,'#769349'],[0,0,1.47,'#88a655']]) {
        part(dx+a*size,y*size,dz+b,.8*size,.68*size,.8*size,leaf,'round');
      }
      if (fruit) for (const [a,b] of [[-.35,.34],[.19,.28],[.39,-.32],[-.2,-.28]]) {
        part(dx+a,1.18,dz+b,.12,.14,.12,'#ba4730','round');
      }
    }
    function clothesline(dx,color) {
      for (const dz of [.32,1.1]) part(dx,.53,dz,.055,1.06,.055,oak);
      part(dx,1.03,.71,.04,.04,.85,timber);
      for (let i=0;i<3;i++) {
        part(dx,.8,.46+i*.25,.09,i===1 ? .57 : .46,.22,i===1 ? '#ecdcbf' : color);
      }
    }

    if (id==='green' || id==='orchard') {
      greens.push([x,z,2.46,2.43,yaw]);
      part(0,.01,0,2.46,.045,2.43,'#819356');
    }
    part(0,.025,.81,.56,.05,1.02,trim);
    switch (id) {
      case 'inn':
        shop('#954331',1.54,2.19);
        part(0,1.02,.19,2.16,.11,.14,timber);
        for (const dx of [-.65,0,.65]) part(dx,1.3,.22,.24,.31,.06,'#efbd65','pane',false);
        for (const dz of [.42,.97]) seat(.72,dz);
        part(.72,.37,.69,.88,.11,.3,oak);
        for (const dx of [-.92,-.53]) {
          part(dx,.27,.54,.35,.54,.35,oak,'round');
          for (const y of [.12,.4]) part(dx,y,.54,.37,.05,.37,shade,'ring');
        }
        break;
      case 'granary':
        shop('#aa7442',1.17,2.24,'#ad8151');
        part(0,.55,.2,.77,.91,.08,timber);
        for (const dx of [-.85,-.56,.56,.85]) {
          part(dx,.26,.65,.29,.49,.39,'#d7b879','round');
          part(dx,.54,.65,.16,.1,.18,'#b59259','round');
        }
        for (const y of [.35,.77]) part(0,y,.25,.78,.08,.05,oak);
        break;
      case 'bakery':
        shop('#bf5c37');
        counter('#bb5231');
        for (const dx of [.52,.75,.98]) part(dx,.5,.61,.18,.15,.32,'#efb957','round',false);
        part(-.77,.36,.63,.77,.72,.72,'#a86348','round');
        part(-.77,.75,.63,.59,.19,.56,'#c27d52','round');
        part(-.77,.32,.99,.43,.33,.06,shade);
        part(-.77,.26,1.03,.33,.13,.04,'#ff9945',undefined,false);
        break;
      case 'green':
        tree(0,-.48,1.35);
        for (const dx of [-.77,.77]) seat(dx,.42);
        part(-.79,.52,1,.08,1,.08,timber);
        part(-.79,.84,1,.73,.47,.09,oak);
        for (const dx of [-.95,-.66]) part(dx,.85,1.06,.2,.29,.03,'#ecdcbf');
        break;
      case 'washhouse':
        for (const dx of [-.92,.92]) for (const dz of [-.95,.06]) part(dx,.55,dz,.09,1.1,.09,oak);
        part(0,1.27,-.45,2.32,.48,1.46,'#597587','gable');
        for (const dx of [-.54,.54]) {
          part(dx,.24,-.43,.95,.48,.92,masonry[0],'ring');
          part(dx,.36,-.43,.74,.05,.72,'#5993a3','round',false);
        }
        clothesline(.97,'#f3edcd');
        seat(-.73,.62);
        break;
      case 'doctor':
        shop('#397268',1.18);
        seat(-.77,.61);
        part(.83,.69,.69,.085,1.38,.085,timber);
        part(.83,1.19,.72,.66,.65,.09,'#f6ead3');
        part(.83,1.19,.78,.44,.14,.04,'#31715d');
        part(.83,1.19,.78,.14,.44,.04,'#31715d');
        break;
      case 'apothecary':
        shop('#526744');
        counter('#5b875a');
        greens.push([...lotPosition(lot,-.75,.66),1.02,1.05,yaw]);
        for (const dx of [.53,.75,.97]) part(dx,.55,.6,.17,.26,.17,'#528a7c','round');
        part(-.75,.12,.66,.78,.24,.8,oak);
        for (const dx of [-.96,-.73,-.5]) for (const dz of [.4,.65,.9]) {
          part(dx,.32,dz,.2,.26,.22,'#70894a','round');
          part(dx,.47,dz,.13,.14,.12,dz===.65 ? '#fff1bb' : '#aa86bf','round');
        }
        break;
      case 'school':
        shop('#55677d',1.11,2.2);
        part(0,1.86,-.46,.59,.62,.59,oak);
        part(0,1.95,-.15,.42,.38,.04,shade);
        part(0,1.91,-.1,.24,.22,.17,'#dca55b','round');
        part(0,2.39,-.46,.82,.59,.82,'#425c72','spire');
        for (const dx of [-.77,.77]) seat(dx,.65);
        break;
      case 'orchard':
        tree(-.62,-.69,1,true);
        tree(.62,-.56,1.04,true);
        tree(-.71,.55,.86,true);
        part(.75,.16,.65,.69,.32,.5,oak);
        for (const dx of [.53,.75,.97]) part(dx,.36,.65,.2,.15,.23,'#c1492a','round');
        break;
      case 'smithy':
        shop('#485262',1,2.07,'#948876');
        part(-.8,.29,.64,.7,.58,.68,mortar);
        part(-.8,.6,.64,.58,.06,.52,'#f78835',undefined,false);
        part(.68,.21,.6,.43,.42,.41,timber);
        part(.68,.51,.6,.24,.2,.23,'#444748');
        part(.68,.64,.6,.64,.1,.28,'#363e42');
        break;
      case 'weaver':
        shop('#8e5147',1.17);
        clothesline(-.86,'#327e96');
        counter('#974e75');
        for (const [i,color] of ['#337e99','#c88a44','#9a506d'].entries()) {
          part(.75,.49+i*.095,.6,.63,.1,.33,color);
        }
        break;
      case 'pottery':
        shop('#a05d3b',.94);
        part(-.76,.49,.64,.79,.98,.79,'#a45939','round');
        part(-.76,1.04,.64,.59,.21,.59,'#bf7849','ring');
        part(-.76,.31,1,.39,.39,.11,shade);
        for (const dx of [.59,1]) for (const dz of [.47,.91]) {
          part(dx,.2,dz,.33,.36,.33,'#bd704e','round');
          part(dx,.4,dz,.23,.11,.23,'#de9662','ring');
        }
        break;
    }
  }

  function outerWards() {
    outerWall();
    const {occupied,vacant}=villagePlots(layout);
    for (const {from,to,width,paved} of streets) pave(from,to,width,paved ? cobbles : paving);
    pave([0,cityGate],[.7,22.2],1.85,dirt,1.15);

    for (const [id,lot] of Object.entries({...lots,...homes})) {
      const {x,depth:z,width,length,yaw}=lot;
      if (homes[id]) {
        const [cx,cz]=lotPosition(lot,0,-.24);
        house('cottage',{x:cx,depth:cz,yaw,width:1.26,length:.86,wallHeight:.69,
          roofHeight:.43,roof:pick(localRoofs)});
      } else if (wardWells.includes(id)) well(x,z,yaw);
      else if (wardStalls[id]) stall(x,z,lot.cloth,yaw,lot.goods);
      else {
        wardVenue(id,lot);
        const side=id==='green' ? 1 : -1;
        torch(...lotPosition(lot,side*(width/2-.1),length/2-.09));
      }
    }

    // Leave room for gardens and small groves before filling the blocks.
    // The bells are spaced across districts and visible over the rooftops.
    const bells=[];
    for (let i=0;i<600 && bells.length<3;i++) {
      const x=(random()-.5)*40, z=(random()-.5)*31;
      const site=plot(x,z,1.9,1.9);
      if (!vacant(site) || bells.some(([a,b])=>Math.hypot(x-a,z-b)<13)) continue;
      occupied.push(site);
      bells.push([x,z]);
      belfry(x,z);
    }
    // Grow larger gardens around the green and orchard, then scatter
    // smaller plots in the surrounding alleys.
    const gardens=4+Math.floor(random()*8);
    for (let i=0;i<gardens;i++) {
      const anchor=[lots.orchard,lots.green][i];
      const x=anchor?.x??(random()-.5)*39, z=anchor?.depth??(random()-.5)*30;
      for (let j=0;j<36;j++) {
        const u=x+random()*8-4, v=z+random()*8-4;
        const large=j<22, site=large ? plot(u,v,2.65,2.5) : plot(u,v,1.27,1.37);
        if (!vacant(site)) continue;
        occupied.push(site);
        if (large) grove(u,v);
        else if (random()<.48) beds(u,v);
        else cypress(u,v,1.25+random()*1.8);
      }
    }
    // Fit connected blocks first, then tuck individual houses into irregular gaps.
    const blocks=[];
    const attempts=6200+Math.floor(random()*8500);
    for (let attempt=0;attempt<attempts;attempt++) {
      const road=pick(streets), t=random(), side=random()<.5 ? 1 : -1;
      const count=attempt<attempts*.17 ? pick([2,3,3,4]) : attempt<attempts*.38 ? 2 : 1;
      const width=count*(.74+random()*.42), depth=.69+random()*.46;
      const offset=side*((road.width+depth)/2+.13+random()**2*5.25);
      const x=road.from[0]+t*road.dx-road.dz*offset/road.length;
      const z=road.from[1]+t*road.dz+road.dx*offset/road.length;
      const yaw=road.angle+(side>0 ? Math.PI : 0)+(random()-.5)*(count>1 ? .48 : .95);
      const site=plot(x,z,width+.04,depth+.19,yaw);
      if (!vacant(site)) continue;
      occupied.push(site);
      blocks.push({x,z,width,depth,yaw});
      townhouses(x,z,width,depth,yaw,count);
    }
    // Extend existing blocks at the ends and across their backyards before planting trees.
    for (const {x,z,width,depth,yaw} of blocks) {
      const c=Math.cos(yaw), s=Math.sin(yaw);
      for (const sign of [-1,1]) {
        const along=sign*(width/2+.43), back=depth/2+.56;
        for (const [dx,dz,angle] of [[along,0,yaw],[sign*(width/2-.38),-back,yaw+Math.PI]]) {
          const cx=x+c*dx-s*dz, cz=z+s*dx+c*dz;
          const site=plot(cx,cz,.8,.86,angle);
          if (!vacant(site)) continue;
          occupied.push(site);
          townhouses(cx,cz,.76,.68,angle,1);
        }
      }
    }
    for (let i=0;i<1400;i++) {
      const x=(random()-.5)*46, z=(random()-.5)*34;
      const site=plot(x,z,1.08,1.1);
      if (!vacant(site)) continue;
      const garden=plot(x,z,1.27,1.37);
      if (random()<.35 && vacant(garden)) {
        occupied.push(garden);
        beds(x,z);
      } else {
        occupied.push(site);
        cypress(x,z,1.18+random()*1.63);
      }
    }
  }

  function tent(id,{x,depth:z,width:w,length:d,height,yaw}) {
    const put=rotatedPlace(x,z,yaw);
    const y=ground(x,z), h=height-.22, front=z+d/2;
    const canvas=id==='castle' ? '#f2d89e' : '#dbb47c';
    const band={castle:banner,archery:'#ad6042',barracks:'#517789',stables:'#976445'}[id]??'#87674b';
    // The wedge runs front to back. Reinforced canvas bands wrap both slopes.
    put(x,y+h/2,z,d,h,w,canvas,true,Math.PI/2,'gable');
    for (const sign of [-1,1]) {
      put(x,y+h/2,z+sign*d*.37,.14,h+.028,w+.045,band,false,Math.PI/2,'gable');
      for (const end of [-1,1]) {
        const u=x+sign*(w/2+.10), v=z+end*d*.38;
        put(u,y+.105,v,.075,.22,.075,timber);
      }
    }
    put(x,y+h*.34,front+.02,.05,h*.68,w*.52,band,false,Math.PI/2,'gable');
    put(x,y+h*.3,front+.052,.055,h*.60,w*.41,'#382923',false,Math.PI/2,'gable');
    put(x,y+h,z,.075,.073,d+.27,oak);
    put(x,y+h*.5,z-d/2-.022,.061,h,.056,oak);
    put(x,y+.034,front+.24,w*.39,.045,.41,band,false);
    if (id==='castle') {
      put(x,y+h+.21,z,.05,.55,.05,oak);
      put(x+.27,y+h+.34,z,.54,.245,.04,banner,false);
      put(x+.27,y+h+.34,z,.075,.245,.049,'#fff0c7',false);
    }
  }

  function hearth() {
    const {x,depth:z}=campfire, y=ground(x,z);
    place(x,y+.012,z,2.38,.038,2.12,'#977854',true,0,'round');
    place(x,y+.052,z,1.08,.06,1.08,'#453831',false,0,'round');
    for (let i=0;i<11;i++) {
      const a=i*Math.PI*2/11;
      place(x+.51*Math.cos(a),y+.116,z+.51*Math.sin(a),.22,.19+.045*(i%2),.27,masonry[i%5],false,a,'round');
    }
    for (const sign of [-1,1]) {
      place(x,y+.15,z+sign*.115,.71,.13,.14,timber,false,sign*.46);
      place(x-.96,y+.145,z+sign*.42,.23,.25,.71,oak,true,-sign*.38);
    }
    torches.push({...campfire,campfire:true});
  }

  function settlement() {
    if (level<=2) hearth();
    for (const id of Object.keys(villageBuildings)) {
      const building=plots[id];
      if (!building) continue;
      if (level===1 || level===2 && (id==='workshop' || id==='research')) tent(id,building);
      else house(id,building);
    }
    if (level===1) {
      for (const [x,z] of [[-2.61,-3.96],[-3.14,-4.58],[2.67,-4.4],[4.32,1.84],[-4.34,2.35]]) {
        cypress(x,z,1.7+random()*1.7,false);
      }
      return;
    }
    well(villagePoints.well.x,villagePoints.well.depth);
    pave([-5.1,-3],[5.1,-3],.65,dirt);
    pave([0,-3],[0,3.8],.72,dirt);
    pave([0,.31],[5.9,.37],.62,dirt);
    pave([0,2.64],[5.52,3.21],.67,dirt);
    fence(5.58,-3.46,1.26,0);
    fence(6.23,-3.99,1.17,Math.PI/2);
    cart(5.92,-3.04);
    if (level===2) {
      for (const x of [-2,2]) cypress(x,3.44,2,false);
      return;
    }

    // A timber lookout rises over the hall before the stone keep is built.
    const hall=plots.castle, z=hall.depth, y=ground(0,z);
    place(0,y+2.55,z,1.02,1.12,.97,oak);
    place(0,y+2.87,z+.49,.76,.22,.04,shade,false,0,'pane');
    place(0,y+3.45,z,1.33,.81,1.24,hall.roof,true,0,'spire');
    place(0,y+3.92,z,.07,.29,.07,'#e1ba64');
    pave([0,2.64],[-5.25,3.04],.79,dirt);
    pave([-5.15,.2],[0,.31],.59,dirt);
    church();
    for (const cottage of villageCottages.slice(0,6)) house('cottage',cottage);
    stall(villagePoints.market.x,villagePoints.market.depth,'#9b6150');
    const {x,depth}=villagePoints.gardens;
    for (const side of [-1,1]) {
      beds(x+side*.45,depth-side*.13,true);
      fence(side*3.65,5.51,3.74,0);
      torch(side*1.35,-3.7);
      torch(side*.94,4.23);
      cypress(side*6.86,-1.25,2.37,false);
    }
    torch(-3.13,.71);
    bench(-3.76,1.24);
  }

  if (level===5) outerWards();
  const firstGreen=greens.length, firstTorch=torches.length;
  if (hand<0) {
    place=(x,y,z,w,h,d,color,snowy,angle,shape)=>{
      const yaw=Array.isArray(angle) ? [-angle[0],angle[1],angle[2]] : -(angle??0);
      emit(-x,y,z,w,h,d,color,snowy,yaw,shape);
    };
  }
  function citadel() {
    wall.slice(0,-1).forEach((start,i)=>curtain(start,wall[i+1],i,1.03));
    for (const i of citadelTowers) tower(...wall[i],1.09,1.68,undefined,true);
    gatehouse(0,gate,1.38,2.30,banner);
    curtain([-8.16,-2.14],[-1.15,-2.28],1,1.32);
    curtain([1.15,-2.28],[8.12,-2.45],3,1.32);
    gatehouse(0,-2.28,1.07,2.56,banner);

    pave([0,5.98],[0,-2.84],1.33,cobbles,1.75);
    pave([-3.32,2.83],[2.65,2.70],2.20,cobbles,1.91);
    pave([-6.05,2.59],[-5.17,2.55],.53,paving);
    pave([-5.17,2.55],[-4.58,3.13],.52,paving);
    pave([-4.58,3.13],[-3.32,3.12],.55,paving);
    pave([2.58,2.76],[6.88,3.23],.84,paving,.55);
    pave([-5.25,.17],[-.51,.03],.67,cobbles);
    pave([.48,.19],[6.06,.36],.66,cobbles,.51);
    pave([-5.16,-3.03],[5.21,-3.05],.87,cobbles);
    pave([1.66,-1.80],[5.68,-1.82],.54,paving,.43);

    keep();
    for (const [id,building] of Object.entries(villageBuildings)) {
      if (id!=='castle') house(id,building);
    }
    for (const [i,cottage] of villageCottages.entries()) {
      const yaw=[0,.12,-.19,-.12,0,.24,-.48,.29,.46,-.38,.22][i];
      if (!cottage.chimney && random()<.24) cypress(cottage.x,cottage.depth,1.3+random());
      else house('cottage',{...cottage,roof:pick(localRoofs),yaw});
    }
    townhouses(-2.87,-1.06,2.4,.95,.08,3);
    townhouses(-6.87,-3.47,1.96,.79,-1.12,2);
    townhouses(6.96,-3.4,1.92,.8,1.2,2);
    townhouses(5.04,-.78,1.11,1.13,-.09,1);
    townhouses(-3.98,-6.84,1.83,.77,-.32,2);
    townhouses(3.96,-6.85,1.85,.78,.28,2);
    church();

    house('hall',{x:-4.19,depth:-5.62,width:2.21,length:1.04,wallHeight:1.36,roofHeight:.80,roof:'#646767',plaster:'#aca28a'});
    house('store',{x:4.16,depth:-5.71,width:1.79,length:1.12,wallHeight:.85,roofHeight:.52,roof:'#79654d'});
    well(villagePoints.well.x,villagePoints.well.depth);
    well(2.60,-3.66);
    stall(villagePoints.market.x,villagePoints.market.depth,'#9b6150');
    stall(1.67,2.92,'#677776');
    stall(-2.02,.52,'#a48557');
    bench(-3.76,1.24);
    for (const [x,z] of [[-.94,4.23],[.94,4.23],[.97,1.44],[-1.42,2.77],
      [-3.13,.71],[3.95,2.74],[-1.66,-3.49],[1.66,-3.49]]) torch(x,z);

    fence(-3.94,5.66,1.09,0);
    fence(3.74,5.63,1.20,0);
    fence(7.20,.52,1.22,Math.PI/2);
    fence(5.58,-3.46,1.26,0);
    fence(6.23,-3.99,1.17,Math.PI/2);
    const {x:gardenX,depth:gardenDepth}=villagePoints.gardens;
    greens.push([gardenX,gardenDepth,2.24,1.66]);
    beds(gardenX+.45,gardenDepth-.13,true);
    beds(gardenX-.45,gardenDepth+.13,true);
    for (const [x,z] of [[-3.45,5.27],[3.70,5.29],[6.81,.49],[-6.56,-1.03]]) beds(x,z);
    for (const [x,z] of [[-3.59,2.16],[5.92,-3.04]]) cart(x,z);
    if (level===5) cart(1.82,19.45);
    for (const [x,z] of [[-5.67,-3.33],[5.92,-4.48],[6.12,-4.63],[5.78,.44],[-1.94,1.34],[3.05,2.37],[1.88,5.40]]) {
      const y=ground(x,z);
      place(x,y+.18,z,.29,.36,.29,oak,true,undefined,'round');
      for (const height of [.08,.25]) place(x,y+height,z,.306,.046,.306,timber,false,undefined,'round');
    }
  }
  if (level>=4) citadel();
  else settlement();
  for (const [x,z] of archeryTargets(level)) {
    const y=ground(x,z);
    place(x,y+.27,z,.081,.52,.082,oak);
    place(x,y+.52,z,.34,.34,.080,'#c5ab73',true,undefined,'target');
    place(x,y+.52,z+.051,.18,.18,.036,'#905944',false,undefined,'target');
  }
  if (hand<0) {
    for (const green of greens.slice(firstGreen)) green[0]*=-1;
    for (const torch of torches.slice(firstTorch)) torch.x*=-1;
  }
  const boundary=level===5 ? perimeter : level===4 ? wall.map(([x,z])=>[x*hand,z]) : null;
  return {perimeter:boundary,greens,torches};
}
