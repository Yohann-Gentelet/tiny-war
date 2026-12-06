// Each yard depicts the squads currently waiting outside its own house.
function drawYard(canvas,type,team,house) {
  const ctx=canvas.getContext('2d');
  const rect=(color,x,y,w,h)=>{ctx.fillStyle=color;ctx.fillRect(x,y,w,h);};
  const poly=(color,points)=>{
    ctx.fillStyle=color;ctx.beginPath();ctx.moveTo(...points[0]);
    for(const point of points.slice(1)) ctx.lineTo(...point);
    ctx.closePath();ctx.fill();
  };
  rect('#91aa68',0,0,180,64);
  rect('#bca776',0,46,180,12);rect('#cbb785',0,48,180,7);
  for(let i=0;i<50;i++){const x=(i*61)%179,y=(i*17)%63;if(y<44||y>58)rect(i%2?'#819b5b':'#a2b873',x,y,2,1);}
  const red=type==='soldier', stable=type==='cavalry';
  rect('#778d56',12,40,51,7);rect('#d6c49b',13,22,35,22);rect('#a99872',48,22,12,22);
  poly(stable?'#bc995b':red?'#9c5f48':'#4d7467',[[7,23],[20,10],[47,10],[53,23]]);
  poly(stable?'#8b7146':red?'#744c3d':'#3b5b50',[[47,10],[61,16],[65,23],[53,23]]);
  rect('#554632',26,29,9,15);rect('#887344',17,28,5,6);rect('#65583f',52,27,4,7);
  rect('#65583f',43,4,2,12);rect(team?'#dd7c6a':'#69bdca',45,4,10,5);
  for(let i=1;i<house.level;i++)rect('#f4d68b',16+i*6,24,4,3);
  if(stable){
    rect('#544d38',20,28,21,16);rect('#ad9063',19,36,24,3);
    for(const x of [18,29,41])rect('#876f49',x,34,3,11);
  }
  const color=team?'#dd7968':'#5db5c9',shade=team?'#a15548':'#427e92';
  for(const [batch,n] of house.stock.slice(0,2).entries()) for(let i=0;i<n;i++){
    const x=71+(i%3)*11+batch*54, y=27+Math.floor(i/3)*13;
    if(stable){
      rect(shade,x-3,y+2,2,5);rect(shade,x+5,y+2,2,5);rect(color,x-4,y-2,12,6);
      rect(color,x+5,y-6,4,7);rect(color,x+6,y-7,5,3);rect(shade,x-6,y,2,5);
      rect(shade,x-1,y-6,4,5);rect(color,x-2,y-9,6,4);continue;
    }
    rect('#75895a',x-3,y+5,10,2);rect(shade,x-2,y+1,3,5);rect(shade,x+2,y+1,3,5);
    rect(color,x-2,y-3,7,7);
    if(red){rect(shade,x-4,y-4,10,2);rect(color,x-2,y-7,6,4);}
    else {poly(color,[[x-4,y-3],[x,y-9],[x+5,y-3]]);rect(shade,x+6,y-2,2,6);}
  }
}
export function village(container,team,onSelect,onDrop,onUpgrade) {
  const views=[];
  for(const [type,title] of [['soldier','Barracks'],['archer','Archery lodge'],['cavalry','Stables']]){
    const house=document.createElement('section');house.className='house';
    house.innerHTML='<div class="house-head"><h2></h2><small></small></div><button class="yard" aria-pressed="false"><canvas width="180" height="64"></canvas></button><div class="house-details"><span class="house-meta"></span><button class="upgrade"></button></div><div class="training"><i></i></div><span class="train-label"></span>';
    container.append(house);house.querySelector('h2').textContent=title;
    const yard=house.querySelector('.yard'), canvas=yard.firstChild, upgrade=house.querySelector('.upgrade');
    if(type==='cavalry') yard.title='Fast riders deal bonus damage to archers.';
    let drag;
    yard.onclick=()=>onSelect(type);
    yard.onpointerdown=e=>{
      if (!e.isPrimary || e.button!==0) return;
      onSelect(type);yard.setPointerCapture(e.pointerId);drag={x:e.clientX,y:e.clientY};
    };
    yard.onpointermove=e=>{
      if(!drag||Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<5&&!drag.badge)return;
      if(!drag.badge){drag.badge=document.createElement('div');drag.badge.className='drag-squad';drag.badge.textContent=yard.getAttribute('aria-label');document.body.append(drag.badge);}
      drag.badge.style.left=e.clientX+'px';drag.badge.style.top=e.clientY+'px';
    };
    yard.onpointerup=e=>{if(drag?.badge){drag.badge.remove();onDrop(type,e);}drag=null;};
    yard.onlostpointercapture=()=>{drag?.badge?.remove();drag=null;};
    upgrade.onclick=()=>onUpgrade(type);
    views.push({type,yard,canvas,upgrade,level:house.querySelector('small'),meta:house.querySelector('.house-meta'),bar:house.querySelector('.training i'),label:house.querySelector('.train-label'),key:''});
  }
  return views;
}
export function updateVillage(views,game,team,selected,playing,stats,maxLevel){
  for(const v of views){
    const h=game.villages[team][v.type], n=h.stock[0]??0, cost=h.level*2;
    const key=[h.level,h.stock.length,n,h.stock[1],h.deployed,Math.ceil(stats[v.type].training-h.progress),playing,selected].join('|');
    if(key===v.key)continue;
    v.key=key;drawYard(v.canvas,v.type,team,h);
    v.level.textContent='LV '+h.level;
    v.yard.disabled=!n;v.yard.setAttribute('aria-pressed',String(selected===v.type&&n>0));
    const unitName=count=>v.type==='cavalry'?(count===1?'rider':'riders'):v.type+(count===1?'':'s');
    v.yard.setAttribute('aria-label',n+' '+unitName(n));
    const total=h.stock.reduce((units,size)=>units+size,0);
    v.meta.textContent=n?total+' '+unitName(total)+' · '+h.stock.length+(h.stock.length===1?' squad':' squads'):'Training';
    v.upgrade.disabled=!playing||h.level>=maxLevel||h.deployed<cost;
    v.upgrade.textContent=h.level>=maxLevel?'Max level':h.deployed>=cost?'Upgrade +1':'Upgrade '+h.deployed+'/'+cost;
    v.upgrade.title='Deploy '+cost+' squads from this house to add one unit to each newly trained squad.';
    v.bar.style.width=(h.progress/stats[v.type].training*100)+'%';
    v.label.textContent=!playing?'Awaiting duel':'Next '+(stats[v.type].batch+h.level-1)+' in '+Math.ceil(stats[v.type].training-h.progress)+'s';
  }
}
