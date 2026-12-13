import {canRecruit, MAX_LEVEL, squadCost, squadCount, troopStats, upgradeProgress, upgradesRemaining} from './game.js?v=battlefield-audio1';
import {SPECIALIZATIONS} from './specializations.js?v=catapult3';

export const squadKeys = {soldier:'1',archer:'2',cavalry:'3',catapult:'4'};
export const squadNames = {soldier:'Knights',archer:'Archers',cavalry:'Cavalry',catapult:'Catapult'};
const formatStat = value => Number(value.toFixed(2));

export function village(container,{onSelect,onDrop,onDrag,onUpgrade,onSpecialize}) {
  const views=[];
  for (const [type,title] of Object.entries(squadNames)) {
    const house=document.createElement('section');
    house.className='house';
    house.innerHTML=`
      <button class="troop-card" type="button" aria-pressed="false">
        <strong></strong><span class="troop-cost"></span>
      </button>
      <div class="house-controls">
        <button class="upgrade" type="button"></button>
        <details class="house-action" hidden>
          <summary aria-label="Choose specialization">Role</summary>
          <div class="house-popover">
            <div class="role-options"></div>
            <p class="role-preview"></p>
            <button type="button" class="commit-role" aria-label="Choose this role for the match" disabled>Choose</button>
          </div>
        </details>
      </div>`;
    container.append(house);
    const card=house.querySelector('.troop-card'), upgrade=house.querySelector('.upgrade');
    card.querySelector('strong').textContent=title;
    card.setAttribute('aria-keyshortcuts',squadKeys[type]);
    let drag;
    card.onclick=()=>onSelect(type);
    card.onpointerdown=e=>{
      if (!e.isPrimary || e.button!==0) return;
      onSelect(type);
      card.setPointerCapture(e.pointerId);
      drag={x:e.clientX,y:e.clientY};
    };
    card.onpointermove=e=>{
      if (!drag || (!drag.badge && Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<5)) return;
      if (!drag.badge) {
        drag.badge=document.createElement('div');
        drag.badge.className='drag-squad';
        drag.badge.textContent=title;
        document.body.append(drag.badge);
      }
      drag.badge.style.left=e.clientX+'px';
      drag.badge.style.top=e.clientY+'px';
      onDrag(e);
    };
    card.onpointerup=e=>{
      if (drag?.badge) {
        drag.badge.remove();
        onDrop(type,e);
      }
      drag=null;
    };
    card.onlostpointercapture=()=>{drag?.badge?.remove();drag=null;onDrag(null);};
    upgrade.onclick=()=>onUpgrade(type);
    house.oncontextmenu=e=>{
      if (e.button!==2 || upgrade.disabled) return;
      e.preventDefault();
      upgrade.click();
    };
    const specialize=house.querySelector('.house-action'), roleOptions=house.querySelector('.role-options');
    specialize.ontoggle=()=>{
      if (!specialize.open) return;
      for (const other of container.querySelectorAll('.house-action[open]')) {
        if (other!==specialize) other.open=false;
      }
    };
    const rolePreview=house.querySelector('.role-preview'), commitRole=house.querySelector('.commit-role');
    const view={type,title,house,card,price:card.querySelector('.troop-cost'),upgrade,
      specialize,rolePreview,roleOptions,selectedRole:null,commitRole,key:''};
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

export function updateVillage(views,game,team,selected,playing) {
  const points=document.getElementById('recruit-points');
  const balance=String(Math.floor(game.recruitPoints[team]+1e-8));
  if (points.textContent!==balance) points.textContent=balance;

  const budget=upgradesRemaining(game,team);
  const {ready,cost,progress}=upgradeProgress(game.upgradeCharge[team],budget);
  const meter=document.getElementById('damage-meter');
  // Writing either number again restyles the bar, even when it is the same.
  const max=cost||1, charge=ready>0 ? max : progress;
  if (meter.getAttribute('max')!==String(max)) meter.max=max;
  if (meter.getAttribute('value')!==String(charge)) meter.value=charge;
  const damageLabel=document.getElementById('damage-label');
  const damageText=budget===0 ? 'Max' : ready>0 ? ready+' ready' : Math.floor(progress)+'/'+cost;
  if (damageLabel.textContent!==damageText) damageLabel.textContent=damageText;
  const budgetText=budget===1 ? '1 upgrade left' : budget+' upgrades left';
  if (damageLabel.parentElement.title!==budgetText) damageLabel.parentElement.title=budgetText;

  for (const v of views) {
    const house=game.villages[team][v.type], locked=house.level===0;
    const affordable=canRecruit(game,team,v.type);
    const isSelected=!locked && selected===v.type;
    const price=squadCost(v.type,house);
    const count=house.stock.length ? squadCount(house.stock[0]) : troopStats(v.type,house.level||1).size;
    const key=[house.level,house.specialization,affordable,price,count,ready>0,playing,isSelected].join('|');
    if (key===v.key) continue;
    v.key=key;
    v.house.classList.toggle('locked',locked);
    v.house.classList.toggle('selected',isSelected);
    v.house.classList.toggle('affordable',playing && affordable);
    v.card.disabled=locked || !playing;
    v.card.setAttribute('aria-pressed',String(isSelected));
    v.price.textContent=price===0 ? 'Reserve' : price+' pts';
    const specialization=SPECIALIZATIONS[v.type][house.specialization];
    const label=v.title+' · '+v.price.textContent+(locked ? ' · Locked' : !affordable ? ' · Saving points' : '');
    v.card.setAttribute('aria-label',label);
    const category=v.type==='catapult' ? ' · Siege' : '';
    v.card.title=label+category+' · '+count+' per squad'+(specialization ? ' · '+specialization.name : '')+' · '+squadKeys[v.type];

    const maxed=house.level>=MAX_LEVEL;
    const canUpgrade=playing && ready>0 && !maxed;
    const action=locked ? 'Unlock' : 'Upgrade';
    v.house.classList.toggle('upgrade-ready',canUpgrade);
    v.upgrade.disabled=!canUpgrade;
    v.upgrade.textContent=locked ? 'Unlock' : 'L'+house.level+(canUpgrade ? ' ↑' : '');
    v.upgrade.setAttribute('aria-label',maxed ? v.title+' at max level' : action+' '+v.title);
    const previewLevel=maxed ? house.level : house.level+1;
    const preview=troopStats(v.type,previewLevel);
    const range=v.type==='archer' ? ' · '+formatStat(preview.range)+' range ('+formatStat(preview.holdRange)+' holding)'
      : v.type==='catapult' ? ' · '+formatStat(preview.range)+' range · '+formatStat(preview.impactRadius)+' blast radius' : '';
    v.upgrade.title=(maxed ? 'Max level ' : locked ? 'Unlock at level ' : 'Upgrade to level ')+previewLevel+' · '+preview.size+' per squad · '
      +formatStat(preview.attack)+' attack · '+formatStat(preview.resistance*100)+'% resistance'+range;

    v.specialize.hidden=!playing || house.level<3 || Boolean(specialization) || !v.roleOptions.childElementCount;
    if (v.specialize.hidden) {
      v.specialize.open=false;
      v.selectedRole=null;
      v.commitRole.disabled=true;
      v.rolePreview.textContent='';
      for (const option of v.roleOptions.children) option.setAttribute('aria-pressed','false');
    }
  }
}
