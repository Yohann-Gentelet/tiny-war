// Small, integer-sized sprites for the construction menu. Use the same
// canvas bands and roof colors as the village, even at night.
export function buildingIcon(id,plot) {
  const icon=document.createElement('canvas');
  icon.width=48;
  icon.height=32;
  icon.setAttribute('aria-hidden','true');
  const pen=icon.getContext('2d');
  const ink='#392821', wood='#784628', gold='#f5c46b', light='#fff1ba';
  const paint=(x,y,w,h,color)=>{
    pen.fillStyle=color;
    pen.fillRect(x,y,w,h);
  };
  const box=(x,y,w,h,color)=>{
    paint(x,y,w,h,ink);
    paint(x+1,y+1,w-2,h-2,color);
  };
  const flag=(x,y)=>{
    paint(x,y,2,11,ink);
    box(x+1,y,11,6,'#4187a1');
    paint(x+2,y+1,2,4,light);
  };
  paint(4,27,40,3,'#9b794e');
  paint(8,30,31,1,'#c29b61');
  if (plot.name.toLowerCase().includes('tent')) {
    const band={castle:'#4187a1',barracks:'#536985',archery:'#ad4930',stables:'#865237'}[id]??wood;
    if (id==='castle') flag(18,1);
    for (let i=0;i<20;i++) {
      const step=Math.floor(i*.69), y=8+i;
      paint(18-step,y,15+2*step,1,ink);
      if (!i || i===19) continue;
      paint(19-step,y,2*step,1,light);
      paint(19+step,y,12,1,'#d49146');
      paint(20+step,y,2,1,band);
      paint(28+step,y,2,1,band);
      if (i>=5) {
        const door=Math.floor((i-5)*.49);
        paint(18-door,y,3+door*2,1,band);
        if (i>=9) paint(20-door,y,door*2-1,1,ink);
      }
    }
    paint(6,27,12,2,wood);
    paint(23,27,22,2,wood);
  } else if (id==='castle' && !plot.roof) {
    flag(22,0);
    for (const x of [7,18,29]) {
      const y=x===18 ? 8 : 13;
      box(x,y,12,29-y,'#c4b099');
      paint(x+8,y+1,3,27-y,'#897967');
      for (let i=0;i<3;i++) box(x+i*4,y-2,4,4,'#dccbae');
      paint(x+4,y+4,3,5,ink);
    }
    box(20,21,8,8,wood);
  } else if (['green','orchard','gardens'].includes(id)) {
    for (const [x,y] of [[6,13],[25,10],[14,5]]) {
      box(x+6,y+9,4,20-y,wood);
      box(x,y,16,12,'#567339');
      paint(x+2,y+1,10,5,'#91a954');
      paint(x+4,y+5,3,3,id==='orchard' ? '#b83822' : gold);
    }
  } else {
    const roof=plot.roof??({chapel:'#546273',well:'#995b3f',market:'#ae4f32',
      doctor:'#486d65',school:'#596779',smithy:'#575355',weaver:'#77556a'}[id]??'#a75835');
    if (id==='castle') flag(20,0);
    if (['smithy','bakery','workshop','inn'].includes(id)) box(29,4,6,13,'#ad8e75');
    if (id==='chapel') {
      box(19,5,10,14,'#dbc9ae');
      paint(23,0,2,7,ink);
      paint(21,2,6,2,ink);
    }
    box(9,15,30,14,'#e4bc81');
    if (id==='well' || id==='market') paint(12,17,24,7,ink);
    else {
      box(20,18,8,11,wood);
      for (const x of [12,30]) box(x,19,6,6,gold);
    }
    for (let i=0;i<9;i++) {
      paint(14-i,8+i,20+2*i,1,ink);
      if (i && i<8) paint(16-i,8+i,16+2*i,1,roof);
    }
    paint(15,9,17,1,'#f1bc7d');
    if (id==='market') for (let x=9;x<40;x+=8) paint(x,13,4,5,light);
  }
  if (id==='archery') {
    for (const [radius,color] of [[7,ink],[6,light],[4,'#b64425'],[2,light],[1,ink]]) {
      for (let i=-radius;i<=radius;i++) {
        const n=Math.round(Math.sqrt(radius*radius-i*i));
        paint(37-n,22+i,2*n+1,1,color);
      }
    }
  } else if (id==='barracks') {
    box(31,14,12,12,'#507a99');
    for (let i=0;i<4;i++) paint(32+i,26+i,10-i*2,1,ink);
    paint(36,15,2,11,gold);
    paint(33,18,8,2,gold);
  } else if (id==='stables') {
    box(31,17,12,9,'#a46536');
    box(36,14,6,15,'#a46536');
    paint(32,19,7,5,'#bd7940');
    paint(37,18,2,2,ink);
    paint(40,12,2,5,ink);
    paint(31,22,2,2,ink);
  }
  return icon;
}
