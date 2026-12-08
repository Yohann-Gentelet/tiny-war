import {formations, supportsFormation} from '../../dist/formations.js';
import {DEPLOY_LINE, H, MAX_LEVEL, W, squadCount, troops} from '../../dist/game.js';
import {SPECIALIZATIONS} from '../../dist/specializations.js';
import {addReserves, clearBoard, deploySquad, manualOrder, resetTowers, setLevel, setSpecialization, setTowerLocked} from './actions.js';
import {developmentSession, setControlledTeam, setMilitiaPaused, setPassiveMode, setTimeScale, takeManualControl} from './session.js';
import {setHitboxVisibility} from './hitboxes.js';
import {cavalryIndicators, setCavalryDebug} from './cavalry-debug.js';
import {setCombatObserver} from '../../dist/game.js';
import {createCombatLog} from './combat-log.js';
import {attachCombatLog} from './combat-log-view.js';

const troopNames={soldier:'Soldats',archer:'Archers',cavalry:'Cavalerie'};
const panel=document.createElement('details');
panel.className='tiny-dev';
panel.innerHTML=`
  <summary>Console de développement · <span id="dev-controlled-label">Camp contrôlé : bleu</span></summary>
  <div class="tiny-dev-content">
    <button id="dev-combat-log" type="button">Ouvrir le journal de combat</button>
    <fieldset>
      <legend>Hitbox</legend>
      <label class="dev-check"><input id="dev-unit-hitboxes" type="checkbox"> Unités · rayons de collision</label>
      <label class="dev-check"><input id="dev-squad-hitboxes" type="checkbox"> Escouades · emprises au sol</label>
    </fieldset>
    <fieldset>
      <legend>Débogage de la cavalerie</legend>
      ${cavalryIndicators.map(([id,label,color])=>`<label class="dev-check"><input id="dev-cavalry-${id}" type="checkbox"><span style="color:${color}">${label}</span></label>`).join('')}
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
      <legend>Points de recrutement</legend>
      <label class="dev-check"><input id="dev-unlimited" type="checkbox"> Points illimités pour le camp sélectionné dans Maison</label>
      <label>Multiplicateur de gain (les deux camps)<input id="dev-point-multiplier" type="number" min="0.5" max="5" step="0.5" value="1"></label>
      <button type="button" data-action="reset-points">Réinitialiser les points du camp sélectionné</button>
    </fieldset>
    <fieldset>
      <legend>Temps</legend>
      <label>Vitesse de simulation<select id="dev-time-scale">
        <option value="0">Pause</option><option value="0.25">×0,25</option><option value="0.5">×0,5</option>
        <option value="1">×1 · normale</option><option value="2">×2</option><option value="3">×3</option>
        <option value="4">×4</option><option value="5">×5</option>
      </select></label>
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
const combatLog=createCombatLog();
const refreshCombatLog=attachCombatLog(field('combat-log'),combatLog);
setCombatObserver((game,event)=>combatLog.record(game,event));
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

function refresh() {
  const session=developmentSession();
  if (!session) return;
  const {game,solo,manual,waveDelay}=session;
  combatLog.sync(game);
  refreshCombatLog();
  field('unlimited').checked=Boolean(game.devUnlimited?.[team()]);
  field('point-multiplier').value=game.devPointMultiplier??1;
  field('time-scale').value=String(session.timeScale);
  field('pause-militia').checked=waveDelay!==null;
  field('passive-mode').checked=game.passiveCombat===true;
  for (const tower of game.towers) field(tower.id+'-unlocked').checked=!tower.devLocked;
  if (session!==activeSession) {
    activeSession=session;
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
  'reset-points':({game})=>{game.recruitPoints[team()]=150; return {ok:true,message:'Points réinitialisés à 150.'};},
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
  field('z').value=(team()===0 ? 1 : -1)*(DEPLOY_LINE+5);
  loadHouse(developmentSession()?.game);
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
field('unlimited').onchange=()=>{const game=developmentSession()?.game; if (game) {game.devUnlimited??=[false,false]; game.devUnlimited[team()]=field('unlimited').checked;} refresh();};
field('point-multiplier').onchange=()=>{const game=developmentSession()?.game, scale=number('point-multiplier'); if (game && Number.isFinite(scale) && scale>=.5 && scale<=5) game.devPointMultiplier=scale; refresh();};
field('time-scale').onchange=()=>{setTimeScale(Number(value('time-scale'))); refresh();};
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
for (const [id] of cavalryIndicators) field('cavalry-'+id).onchange=()=>{
  setCavalryDebug(Object.fromEntries(cavalryIndicators.map(([key])=>[key,field('cavalry-'+key).checked])));
};
setInterval(refresh,500);
refresh();
