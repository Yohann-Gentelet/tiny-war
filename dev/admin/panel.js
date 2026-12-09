import {formations, supportsFormation} from '../../dist/formations.js';
import {DEPLOY_LINE, H, MAX_LEVEL, W, deploymentLine, squadCount, troops} from '../../dist/game.js';
import {MINUTES_PER_DAY,timeOfDay} from '../../dist/day-night.js';
import {battlefieldBounds} from '../../dist/terrain.js';
import {setSnowCover,setWeather,snowCoverAt,weatherKinds} from '../../dist/weather.js';
import {SPECIALIZATIONS} from '../../dist/specializations.js';
import {addReserves, clearBoard, deploySquad, manualOrder, resetTowers, setLevel, setSpecialization, setTowerLocked} from './actions.js';
import {developmentSession, setControlledTeam, setMilitiaPaused, setPassiveMode, setTimeOfDay, setTimeScale, takeManualControl} from './session.js';
import {setHitboxVisibility} from './hitboxes.js';

const troopNames={soldier:'Soldats',archer:'Archers',cavalry:'Cavalerie'};
const weatherNames={clear:'Dégagé',cloudy:'Nuageux',rain:'Pluie',snow:'Neige'};
const panel=document.createElement('details');
panel.className='tiny-dev';
panel.innerHTML=`
  <summary>Console de développement · <span id="dev-controlled-label">Camp contrôlé : bleu</span></summary>
  <div class="tiny-dev-content">
    <fieldset>
      <legend>Hitbox</legend>
      <label class="dev-check"><input id="dev-unit-hitboxes" type="checkbox"> Unités · rayons de collision</label>
      <label class="dev-check"><input id="dev-squad-hitboxes" type="checkbox"> Escouades · emprises au sol</label>
    </fieldset>
    <fieldset>
      <legend>Maison</legend>
      <div class="dev-row">
        <label>Camp<select id="dev-team"><option value="0">Bleu</option><option value="1">Rouge</option></select></label>
        <label>Troupe<select id="dev-troop"></select></label>
      </div>
      <div class="dev-row">
        <label>Niveau<input id="dev-level" type="number" min="0" max="${MAX_LEVEL}" step="1"></label>
        <button type="button" data-action="level">Appliquer le niveau</button>
      </div>
      <div class="dev-row">
        <label>Spécialisation<select id="dev-role"></select></label>
        <button type="button" data-action="role">Appliquer la spécialisation</button>
      </div>
      <p id="dev-house-status"></p>
    </fieldset>
    <fieldset>
      <legend>Escouades</legend>
      <div class="dev-row">
        <label>Nombre de lots<input id="dev-count" type="number" min="1" max="50" value="1"></label>
        <button type="button" data-action="stock">Ajouter en réserve</button>
      </div>
      <div class="dev-row">
        <label>Départ<select id="dev-spawn"><option value="home">Tiers du camp</option><option value="west">Tour ouest</option><option value="east">Tour est</option></select></label>
        <label>Formation<select id="dev-formation"></select></label>
      </div>
      <div class="dev-row">
        <label>X<input id="dev-x" type="number" min="${-W/2}" max="${W/2}" step="any" value="0"></label>
        <label>Z<input id="dev-z" type="number" min="${-H/2}" max="${H/2}" step="any" value="${DEPLOY_LINE+5}"></label>
      </div>
      <label class="dev-check" id="dev-hold-row" hidden><input id="dev-hold" type="checkbox"> Tenir la position</label>
      <label class="dev-check" id="dev-engineer-row"><input id="dev-engineer" type="checkbox"> Déployer des ingénieurs</label>
      <div class="dev-row">
        <button type="button" data-action="spawn">Générer et déployer un lot</button>
        <button type="button" data-action="deploy">Déployer la réserve</button>
      </div>
    </fieldset>
    <fieldset>
      <legend>Temps</legend>
      <label>Vitesse de simulation<select id="dev-time-scale">
        <option value="0">Pause</option><option value="0.25">×0,25</option><option value="0.5">×0,5</option>
        <option value="1">×1 · normale</option><option value="2">×2</option><option value="3">×3</option>
        <option value="4">×4</option><option value="5">×5</option>
      </select></label>
      <label for="dev-day-time">Heure du jour</label>
      <div class="dev-row dev-slider">
        <input id="dev-day-time" type="range" min="0" max="${MINUTES_PER_DAY-1}" step="1">
        <span id="dev-day-clock"></span>
      </div>
      <div class="dev-row" role="group" aria-label="Heures prédéfinies">
        <button type="button" data-day-minute="360">Aube</button>
        <button type="button" data-day-minute="720">Midi</button>
        <button type="button" data-day-minute="1080">Crépuscule</button>
        <button type="button" data-day-minute="0">Minuit</button>
      </div>
    </fieldset>
    <fieldset>
      <legend>Météo</legend>
      <label>Conditions<select id="dev-weather">
        <option value="auto">Automatique</option>
        ${weatherKinds.map(kind=>`<option value="${kind}">${weatherNames[kind]}</option>`).join('')}
      </select></label>
      <p>Température de la manche <span id="dev-temperature"></span></p>
      <label for="dev-snow-cover">Enneigement</label>
      <div class="dev-row dev-slider">
        <input id="dev-snow-cover" type="range" min="0" max="100" step="1" value="0">
        <span id="dev-snow-depth">0 %</span>
      </div>
    </fieldset>
    <fieldset>
      <legend>Plateau</legend>
      <label class="dev-check"><input id="dev-pause-militia" type="checkbox"> Suspendre les vagues de milice</label>
      <label class="dev-check"><input id="dev-passive-mode" type="checkbox"> Mode passif · désactiver les attaques</label>
      <label class="dev-check"><input id="dev-west-unlocked" type="checkbox"> Tour ouest déverrouillée</label>
      <label class="dev-check"><input id="dev-east-unlocked" type="checkbox"> Tour est déverrouillée</label>
      <label>Tour<select id="dev-tower"><option value="all">Les deux tours</option><option value="west">Ouest</option><option value="east">Est</option></select></label>
      <div class="dev-row">
        <button type="button" data-action="cooldown">Réinitialiser la recharge</button>
        <button type="button" data-action="owner">Remettre au neutre</button>
      </div>
      <button type="button" data-action="clear">Nettoyer le plateau</button>
    </fieldset>
    <fieldset>
      <legend>Camp rouge en solo</legend>
      <label class="dev-check"><input id="dev-manual" type="checkbox" disabled> Contrôler l’IA manuellement</label>
      <label>Camp contrôlé dans le jeu<select id="dev-controlled" disabled><option value="0">Bleu · joueur</option><option value="1">Rouge · contrôle direct</option></select></label>
      <p id="dev-manual-hint">Démarre une partie solo pour prendre la main.</p>
      <div id="dev-orders" hidden>
        <div class="dev-row">
          <label>Escouade rouge<select id="dev-squad"></select></label>
          <label>Ordre<select id="dev-order">
            <option value="rally">Rallier</option><option value="attack">Attaquer</option>
            <option value="escort">Escorter</option><option value="plant">Planter les piques</option>
            <option value="unplant">Relever les piques</option><option value="barricade">Construire</option>
            <option value="reform">Reformer</option>
          </select></label>
        </div>
        <div class="dev-row" id="dev-goal">
          <label>Cible X<input id="dev-goal-x" type="number" min="${-W/2}" max="${W/2}" step="any" value="0"></label>
          <label>Cible Z<input id="dev-goal-z" type="number" min="${-H/2}" max="${H/2}" step="any" value="0"></label>
        </div>
        <label id="dev-target-row" hidden>Cible<select id="dev-target"></select></label>
        <label id="dev-wall-row" hidden>Orientation<select id="dev-wall"><option value="x">Transversale</option><option value="z">Longitudinale</option></select></label>
        <label id="dev-reform-row" hidden>Nouvelle formation<select id="dev-reform"></select></label>
        <button type="button" data-action="order" disabled>Donner l’ordre rouge</button>
      </div>
    </fieldset>
    <p role="status" id="dev-status"></p>
  </div>`;
document.body.append(panel);

const field=id=>panel.querySelector('#dev-'+id);
const value=id=>field(id).value;
const number=id=>field(id).valueAsNumber;
const team=()=>Number(value('team'));
const actionButtons=new Map([...panel.querySelectorAll('[data-action]')].map(button=>[button.dataset.action,button]));
const optionCache=new WeakMap();
let activeSession;

function options(id,choices,selected=value(id)) {
  const select=field(id), key=JSON.stringify(choices);
  if (optionCache.get(select)!==key) {
    select.replaceChildren(...choices.map(([id,label])=>new Option(label,id)));
    optionCache.set(select,key);
  }
  if (choices.some(([id])=>String(id)===String(selected))) select.value=selected;
}

function choicesFor(type,hasShields) {
  return Object.entries(formations).filter(([id])=>supportsFormation(type,id,hasShields)).map(([id,f])=>[id,f.label]);
}

function loadHouse(game) {
  if (!game) return;
  const type=value('troop'), house=game.villages[team()][type];
  field('level').value=house.level;
  options('role',[['','Aucune'],...Object.entries(SPECIALIZATIONS[type]).map(([role,info])=>[role,info.name])],house.specialization??'');
  field('hold-row').hidden=type!=='archer';
  field('engineer-row').hidden=type!=='soldier';
}

function updateManualOrders(game) {
  const order=value('order'), own=game.squads.filter(squad=>squad.team===1 && squad.ids.length);
  const label=squad=>`${troopNames[squad.type]} #${squad.id} · ${squad.ids.length}`;
  options('squad',own.length ? own.map(squad=>[squad.id,label(squad)]) : [['','Aucune escouade rouge']]);
  const selected=own.find(squad=>squad.id===Number(value('squad')));
  const targets=order==='attack'
    ? game.squads.filter(squad=>squad.team===0 && squad.ids.length).map(squad=>[squad.ids[0],label(squad)])
    : own.filter(squad=>squad!==selected).map(squad=>[squad.id,label(squad)]);
  if (order==='attack') {
    const waves=new Set();
    for (const unit of game.units) {
      if (unit.team!==0 || !unit.militia || unit.hp<=0 || waves.has(unit.wave)) continue;
      waves.add(unit.wave);
      targets.push([unit.id,`Vague bleue · ${unit.wave} s`]);
    }
  }
  options('target',targets.length ? targets : [['','Aucune cible']]);
  const hasShields=order==='reform' && selected && game.units.some(unit=>
    unit.squad===selected.id && unit.hp>0 && unit.role==='shieldbearer');
  options('reform',selected ? choicesFor(selected.type,hasShields) : []);
  field('goal').hidden=order!=='rally' && order!=='barricade';
  field('target-row').hidden=order!=='attack' && order!=='escort';
  field('wall-row').hidden=order!=='barricade';
  field('reform-row').hidden=order!=='reform';
  actionButtons.get('order').disabled=!selected || (!field('target-row').hidden && !targets.length);
}

function updateDayClock(game) {
  const minute=Math.round(timeOfDay(game))%MINUTES_PER_DAY;
  const time=[Math.floor(minute/60),minute%60].map(part=>String(part).padStart(2,'0')).join(':');
  const slider=field('day-time');
  slider.value=minute;
  slider.setAttribute('aria-valuetext',time);
  field('day-clock').textContent=time;
}

function updateWeather(game) {
  const {kind,automatic,temperature}=game.weather;
  const select=field('weather');
  select.value=automatic ? 'auto' : kind;
  select.options[0].textContent=automatic ? `Automatique · ${weatherNames[kind]}` : 'Automatique';
  field('temperature').textContent=`${temperature} °C`;
  const cover=Math.round(snowCoverAt(game)*100), percent=`${cover} %`;
  const slider=field('snow-cover');
  slider.value=cover;
  slider.setAttribute('aria-valuetext',percent);
  field('snow-depth').textContent=percent;
}

function refresh() {
  const session=developmentSession();
  if (!session) return;
  const {game,solo,manual,waveDelay}=session;
  field('time-scale').value=String(session.timeScale);
  updateDayClock(game);
  updateWeather(game);
  field('pause-militia').checked=waveDelay!==null;
  field('passive-mode').checked=game.passiveCombat===true;
  for (const tower of game.towers) field(tower.id+'-unlocked').checked=!tower.devLocked;
  if (session!==activeSession) {
    activeSession=session;
    const {halfWidth,halfDepth}=battlefieldBounds(game.map);
    for (const [id,max] of [['x',halfWidth],['goal-x',halfWidth],['z',halfDepth],['goal-z',halfDepth]]) {
      field(id).min=-max;
      field(id).max=max;
    }
    if (number('z')*(team()===0 ? 1 : -1)<deploymentLine(game)) {
      field('z').value=(team()===0 ? 1 : -1)*(deploymentLine(game)+5);
    }
    loadHouse(game);
  }
  const type=value('troop'), house=game.villages[team()][type];
  options('formation',choicesFor(type,house.specialization==='shieldbearer' && !field('engineer').checked));
  field('house-status').textContent=`Niveau ${house.level} · ${house.specialization ? SPECIALIZATIONS[value('troop')][house.specialization].name : 'Aucune spécialisation'} · ${house.stock.reduce((sum,lot)=>sum+squadCount(lot),0)} unités en réserve`;
  field('manual').disabled=!solo;
  field('manual').checked=manual;
  field('controlled').disabled=!solo || !manual;
  field('controlled').value=String(session.controlledTeam);
  field('controlled-label').textContent=`Camp contrôlé : ${session.controlledTeam===1 ? 'rouge' : 'bleu'}`;
  field('manual-hint').textContent=solo
    ? (manual ? 'IA en pause. Choisis le camp contrôlé dans le jeu.' : 'L’IA commande le camp rouge.')
    : 'Démarre une partie solo pour prendre la main.';
  field('orders').hidden=!manual;
  if (manual) updateManualOrders(game);
}

function deployment(generate) {
  const troop=value('troop');
  return deploySquad(developmentSession().game,team(),{
    troop, spawn:value('spawn'), formation:value('formation'),
    x:number('x'), z:number('z'), hold:troop==='archer' && field('hold').checked,
    engineer:troop==='soldier' && field('engineer').checked
  },generate);
}

function issueManualOrder(session) {
  const squad=Number(value('squad')), target=Number(value('target'));
  const x=number('goal-x'), z=number('goal-z'), action=value('order');
  switch (action) {
    case 'rally': return manualOrder(session,{action,squads:[squad],x,z});
    case 'attack': return manualOrder(session,{action,squads:[squad],target});
    case 'escort': return manualOrder(session,{action,squad,target});
    case 'plant':
    case 'unplant': return manualOrder(session,{action:'pikes',squad,planted:action==='plant'});
    case 'barricade': return manualOrder(session,{action,squad,x,z,orientation:value('wall')});
    case 'reform': return manualOrder(session,{action,squad,formation:value('reform')});
  }
}

const actions={
  level:({game})=>setLevel(game,team(),value('troop'),number('level')),
  role:({game})=>setSpecialization(game,team(),value('troop'),value('role')),
  stock:({game})=>addReserves(game,team(),value('troop'),number('count')),
  spawn:()=>deployment(true),
  deploy:()=>deployment(false),
  cooldown:({game})=>resetTowers(game,value('tower'),'cooldown'),
  owner:({game})=>resetTowers(game,value('tower'),'owner'),
  clear:({game})=>clearBoard(game),
  order:issueManualOrder
};
for (const [action,button] of actionButtons) button.onclick=()=>{
  const session=developmentSession();
  if (!session) return;
  const {ok,message}=actions[action](session);
  field('status').textContent=message;
  field('status').dataset.error=String(!ok);
  if (action==='level' || action==='role') loadHouse(session.game);
  refresh();
};

options('troop',Object.keys(troops).map(type=>[type,troopNames[type]]));
field('team').onchange=()=>{
  const game=developmentSession()?.game;
  field('z').value=(team()===0 ? 1 : -1)*(deploymentLine(game)+5);
  loadHouse(game);
  refresh();
};
field('troop').onchange=()=>{
  loadHouse(developmentSession()?.game);
  refresh();
};
field('engineer').onchange=refresh;
field('spawn').onchange=()=>{field('x').disabled=field('z').disabled=value('spawn')!=='home';};
field('manual').onchange=()=>{
  if (takeManualControl(field('manual').checked) && field('manual').checked) {
    field('team').value=1;
    field('team').onchange();
  }
  refresh();
};
field('controlled').onchange=()=>{setControlledTeam(Number(value('controlled'))); refresh();};
field('order').onchange=field('squad').onchange=refresh;
field('pause-militia').onchange=()=>setMilitiaPaused(field('pause-militia').checked);
field('time-scale').onchange=()=>{setTimeScale(Number(value('time-scale'))); refresh();};
function changeDayTime(minute) {
  if (setTimeOfDay(minute)) updateDayClock(developmentSession().game);
}
field('day-time').oninput=()=>changeDayTime(number('day-time'));
field('weather').onchange=()=>{
  const game=developmentSession()?.game;
  if (game && setWeather(game,value('weather'))) updateWeather(game);
};
field('snow-cover').oninput=()=>{
  const game=developmentSession()?.game;
  if (game && setSnowCover(game,number('snow-cover')/100)) updateWeather(game);
};
for (const button of panel.querySelectorAll('[data-day-minute]')) {
  button.onclick=()=>changeDayTime(Number(button.dataset.dayMinute));
}
field('passive-mode').onchange=()=>setPassiveMode(field('passive-mode').checked);
for (const id of ['west','east']) field(id+'-unlocked').onchange=()=>{
  const session=developmentSession();
  if (session) setTowerLocked(session.game,id,!field(id+'-unlocked').checked);
  refresh();
};
field('unit-hitboxes').onchange=field('squad-hitboxes').onchange=()=>{
  setHitboxVisibility(field('unit-hitboxes').checked,field('squad-hitboxes').checked);
};
panel.ontoggle=()=>{if (panel.open) refresh();};
setInterval(refresh,500);
refresh();
