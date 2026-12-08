import {MAX_LEVEL, squadCount, troopStats, trainingTime, rushTrainingPreview, upgradeProgress, upgradesRemaining} from './game.js?v=forest-board1';
import {SPECIALIZATIONS, specializedTraining} from './specializations.js?v=strategy1';
export const squadKeys = {soldier:'1',archer:'2',cavalry:'3'};
const formatStat = value => Number(value.toFixed(2));
// Derive poses from match time so snapshots, pauses and rematches stay in sync.
function yardTroops(house,time,training) {
  const poses=[];
  const newest=Math.round((time-house.progress)/training);
  const first=newest-house.stock.length+1;
  const count=house.stock.length;
  const visible=count<=4 ? Array.from({length:count},(_,i)=>i) : [0,1,count-2,count-1];
  for(const index of visible){
    const squad=house.stock[index];
    const trainedAt=squad.trainedAt??(first+index)*training;
    const batch=Math.round(trainedAt*100);
    for(let i=0;i<squadCount(squad);i++){
      const seed=batch*13+i*7;
      const age=time-trainedAt-i*.19;
      if(age<0)continue;
      const anchorX=74+((batch*43+i*19)%83);
      const anchorY=20+((batch*17+i*11)%30);
      let x,y,facing=1,walking=true;
      if(age<.7){
        x=30;y=36+age*16;
      }else if(age<2.8){
        const t=(age-.7)/2.1;
        x=30+(anchorX-30)*t;
        y=47.2+(anchorY-47.2)*Math.max(0,(t-.55)/.45);
      }else{
        const elapsed=age-2.8;
        const leg=Math.floor(elapsed/3.5), phase=elapsed%3.5;
        const t=Math.min(1,phase/2);
        const offset=k=>k===0?[0,0]:[Math.sin(seed+2.3*k)*11,Math.cos(seed+1.7*k)*6];
        const [ax,ay]=offset(leg),[bx,by]=offset(leg+1);
        x=anchorX+ax+(bx-ax)*t;y=anchorY+ay+(by-ay)*t;
        facing=bx>=ax?1:-1;walking=phase<2;
      }
      poses.push({x:Math.round(x),y:Math.round(y),facing,stride:walking?Math.floor(age*6)%2:0});
    }
  }
  return poses.sort((a,b)=>a.y-b.y);
}
function drawYard(canvas,type,team,house,time,training) {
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
  rect('#65583f',43,4,2,12);const flag=team?'#dd7c6a':'#69bdca';
  rect(flag,45,4,5,5);rect(flag,50,4+Math.round(Math.sin(time*3)),5,5);
  for(let i=1;i<house.level;i++)rect('#f4d68b',15+i*4,24,3,3);
  if(stable){
    rect('#544d38',20,28,21,16);rect('#ad9063',19,36,24,3);
    for(const x of [18,29,41])rect('#876f49',x,34,3,11);
  }
  const color=team?'#dd7968':'#5db5c9',shade=team?'#a15548':'#427e92';
  for(const {x,y,facing,stride} of yardTroops(house,time,training)){
    ctx.save();
    ctx.translate(x,y);
    ctx.scale(facing,1);
    drawTroop(stride);
    ctx.restore();
  }
  function drawTroop(stride){
    const x=0,y=-stride;
    if(stable){
      rect(shade,x-3-stride,y+2,2,5);rect(shade,x+5+stride,y+2,2,5);rect(color,x-4,y-2,12,6);
      rect(color,x+5,y-6,4,7);rect(color,x+6,y-7,5,3);rect(shade,x-6,y,2,5);
      rect(shade,x-1,y-6,4,5);rect(color,x-2,y-9,6,4);return;
    }
    rect('#75895a',x-3,y+5,10,2);rect(shade,x-2-stride,y+1,3,5);rect(shade,x+2+stride,y+1,3,5);
    rect(color,x-2,y-3,7,7);
    if(red){rect(shade,x-4,y-4,10,2);rect(color,x-2,y-7,6,4);}
    else {poly(color,[[x-4,y-3],[x,y-9],[x+5,y-3]]);rect(shade,x+6,y-2,2,6);}
  }
}
export function village(container,team,{onSelect,onDrop,onDrag,onUpgrade,onRush,onSpecialize}) {
  const views=[];
  for(const [type,title] of [['soldier','Barracks'],['archer','Archery lodge'],['cavalry','Stables']]){
    const house=document.createElement('section');house.className='house';
    house.innerHTML=`
      <div class="house-head"><kbd aria-hidden="true"></kbd><h2></h2><small></small></div>
      <button class="yard" type="button" aria-pressed="false">
        <canvas width="180" height="64" aria-hidden="true"></canvas>
        <span class="selection-badge" aria-hidden="true" hidden>Selected</span>
      </button>
      <div class="house-details"><span class="house-meta"></span><button class="upgrade" type="button"></button></div>
      <div class="training"><i></i></div>
      <div class="house-footer">
        <span class="train-label"></span>
        <details class="house-action rush" hidden>
          <summary aria-label="Finish training early">Rush</summary>
          <div class="house-popover">
            <p class="rush-preview"></p>
            <button type="button" class="spend">Spend charge</button>
          </div>
        </details>
        <details class="house-action specialize" hidden>
          <summary aria-label="Choose specialization">Role</summary>
          <div class="house-popover">
            <div class="role-options"></div>
            <p class="role-preview"></p>
            <button type="button" class="commit-role" disabled>Choose for this match</button>
          </div>
        </details>
        <span class="chosen-role" hidden></span>
      </div>`;
    container.append(house);house.querySelector('h2').textContent=title;
    house.querySelector('kbd').textContent=squadKeys[type];
    const yard=house.querySelector('.yard'), canvas=yard.querySelector('canvas'), upgrade=house.querySelector('.upgrade');
    yard.setAttribute('aria-keyshortcuts',squadKeys[type]);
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
      onDrag(e);
    };
    yard.onpointerup=e=>{if(drag?.badge){drag.badge.remove();onDrop(type,e);}drag=null;};
    yard.onlostpointercapture=()=>{drag?.badge?.remove();drag=null;onDrag(null);};
    upgrade.onclick=()=>onUpgrade(type);
    house.oncontextmenu=e=>{
      if(e.button!==2||upgrade.disabled)return;
      e.preventDefault();
      upgrade.click();
    };
    const rush=house.querySelector('.rush'), rushPreview=house.querySelector('.rush-preview');
    rush.querySelector('.spend').onclick=()=>onRush(type);
    const specialize=house.querySelector('.specialize'), roleOptions=house.querySelector('.role-options');
    for (const action of [rush,specialize]) {
      action.ontoggle=()=>{
        if (!action.open) return;
        for (const other of container.querySelectorAll('.house-action[open]')) {
          if (other!==action) other.open=false;
        }
      };
    }
    const rolePreview=house.querySelector('.role-preview'), commitRole=house.querySelector('.commit-role');
    const view={type,house,yard,canvas,upgrade,rush,rushPreview,specialize,rolePreview,
      selectedRole:null,commitRole,chosenRole:house.querySelector('.chosen-role'),
      selection:house.querySelector('.selection-badge'),level:house.querySelector('small'),
      meta:house.querySelector('.house-meta'),bar:house.querySelector('.training i'),
      label:house.querySelector('.train-label'),key:''};
    for (const [id,role] of Object.entries(SPECIALIZATIONS[type])) {
      const option=document.createElement('button');
      option.type='button';
      option.textContent=role.name;
      option.setAttribute('aria-pressed','false');
      roleOptions.append(option);
      option.onclick=()=>{
        view.selectedRole=id;
        rolePreview.textContent=role.description;
        commitRole.disabled=false;
        for (const button of roleOptions.children) button.setAttribute('aria-pressed',String(button===option));
      };
    }
    commitRole.onclick=()=>onSpecialize(type,view.selectedRole);
    views.push(view);
  }
  return views;
}
export function updateVillage(views,game,team,selected,playing){
  const budget=upgradesRemaining(game,team);
  const {ready,cost,progress}=upgradeProgress(game.upgradeCharge[team],budget);
  const meter=document.getElementById('damage-meter');
  meter.max=cost||1;
  meter.value=cost ? progress : Number(ready>0);
  const budgetLabel=document.getElementById('upgrade-budget');
  const budgetText=budget===0?'Upgrade limit reached':budget+' upgrade'+(budget===1?'':'s')+' left';
  if (budgetLabel.textContent!==budgetText) budgetLabel.textContent=budgetText;
  const damageLabel=document.getElementById('damage-label');
  const damageText=budget===0?'':ready>0?ready+' ready':Math.floor(progress)+' / '+cost;
  if (damageLabel.textContent!==damageText) damageLabel.textContent=damageText;
  for(const v of views){
    const h=game.villages[team][v.type], n=squadCount(h.stock[0]);
    const locked=h.level===0;
    const stats=troopStats(v.type,locked?1:h.level);
    const duration=locked ? stats.training : trainingTime(v.type,h);
    const remaining=Math.max(0,Math.ceil(duration-h.progress));
    const rush=playing && rushTrainingPreview(game,team,v.type);
    v.rush.hidden=!rush;
    if (rush) {
      const deferred=h.level<MAX_LEVEL ? `Level ${h.level+1} ${v.house.querySelector('h2').textContent} upgrade deferred.` : 'The charge could upgrade another house.';
      const seconds=Math.max(.1,Math.ceil(rush.secondsSaved*10)/10);
      const message=`${rush.count} troops ready now · ${seconds}s saved. ${deferred}`;
      if (v.rushPreview.textContent!==message) v.rushPreview.textContent=message;
    } else if (v.rush.open) v.rush.open=false;
    const specialization=SPECIALIZATIONS[v.type][h.specialization];
    v.specialize.hidden=!playing||h.level<3||Boolean(specialization);
    if (v.specialize.hidden && v.specialize.open) v.specialize.open=false;
    v.chosenRole.hidden=!specialization;
    if (specialization && v.chosenRole.textContent!==specialization.name) {
      v.chosenRole.textContent=specialization.name;
      v.chosenRole.title=specialization.description;
    }
    if (h.level<3 && v.selectedRole) {
      v.specialize.open=false;
      v.selectedRole=null;
      v.commitRole.disabled=true;
      v.rolePreview.textContent='';
      for (const option of v.specialize.querySelectorAll('[aria-pressed]')) option.setAttribute('aria-pressed','false');
    }
    const total=h.stock.reduce((units,squad)=>units+squadCount(squad),0);
    const isSelected=!locked&&selected===v.type;
    const key=[h.level,h.stock.length,n,total,ready>0,remaining,playing,isSelected,h.specialization].join('|');
    const frame=Math.floor(game.time*12);
    if(frame!==v.frame || key!==v.key){
      drawYard(v.canvas,v.type,team,h,game.time,duration);
      v.frame=frame;
    }
    v.bar.style.width=(h.progress/duration*100)+'%';
    if(key===v.key)continue;
    v.key=key;
    v.level.textContent=locked?'Locked':'LV '+h.level+'/'+MAX_LEVEL;
    v.yard.disabled=locked||!n;
    v.yard.setAttribute('aria-pressed',String(isSelected));
    v.house.classList.toggle('locked',locked);
    v.house.classList.toggle('selected',isSelected);
    v.selection.hidden=!isSelected;
    const unitName=count=>v.type==='cavalry'?(count===1?'rider':'riders'):v.type+(count===1?'':'s');
    v.yard.setAttribute('aria-label',n+' '+unitName(n));
    v.meta.textContent=locked?stats.size+' '+unitName(stats.size):n?h.stock.length+(h.stock.length===1?' squad':' squads')+' · '+total:'Training';
    v.meta.title=n ? total+' '+unitName(total)+' in reserve' : '';
    const maxed=h.level>=MAX_LEVEL;
    const canUpgrade=playing&&ready>0&&!maxed;
    v.house.classList.toggle('upgrade-ready',canUpgrade);
    v.upgrade.disabled=!canUpgrade;
    const action=locked?'Unlock':'Upgrade';
    v.upgrade.textContent=maxed?'Max level':action;
    v.upgrade.setAttribute('aria-label',maxed?'Max level':action+' '+unitName(2));
    const previewLevel=maxed?h.level:h.level+1;
    const preview=troopStats(v.type,previewLevel);
    const attack=formatStat(preview.attack);
    const resistance=formatStat(preview.resistance*100);
    const range=v.type==='archer' ? ' · '+formatStat(preview.range)+' range ('+formatStat(preview.holdRange)+' holding)' : '';
    const previewTraining=specializedTraining(v.type,h.specialization,preview.training);
    v.upgrade.title=(maxed?'Level ':locked?'Unlock at level ':'Upgrade to level ')+previewLevel+' · '+preview.size+' per squad · '+formatStat(previewTraining)+'s training · '+attack+' attack · '+resistance+'% resistance'+range;
    v.label.textContent=locked?'Costs 1 upgrade':!playing?'Awaiting duel':'Next '+stats.size+' in '+remaining+'s';
  }
}
