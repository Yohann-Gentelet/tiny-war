import {formations, supportsFormation} from '../../dist/formations.js';
import {readVillageCamera} from '../../dist/art.js';
import {DEPLOY_LINE, H, MAX_LEVEL, W, deploymentLine, squadCount, troops} from '../../dist/game.js';
import {MINUTES_PER_DAY,sunriseAndSunset,timeOfDay} from '../../dist/day-night.js';
import {seasons} from '../../dist/seasons.js';
import {battlefieldBounds} from '../../dist/terrain.js';
import {setSnowCover,setWeather,snowCoverAt,temperatureAt,weatherKinds} from '../../dist/weather.js';
import {SPECIALIZATIONS} from '../../dist/specializations.js';
import {addReserves, clearBoard, clearLocalStorage, deploySquad, manualOrder, resetTowers, setLevel, setSpecialization, setTowerLocked} from './actions.js';
import {canStartAIDuel, developmentSession, isAIControlled, MAX_MAP_SEED, setAIControl, setControlledTeam, setMapSeed, setMilitiaPaused, setPassiveMode, setSeasonMode, setShowAllTroops, setTimeOfDay, setTimeScale, setVillageSeasonMode, setVillageSnowCover, setVillageTimeOfDay, setVillageTimeScale, setVillageWeather, showAllTroops, startAIDuel, timeScales, villageSession} from './session.js';
import {setHitboxVisibility} from './hitboxes.js';
import {cavalryIndicators, setCavalryDebug} from './cavalry-debug.js';
import {setCombatObserver} from '../../dist/game.js';
import {createCombatLog} from './combat-log.js';
import {attachCombatLog} from './combat-log-view.js';
import {createVillageStore,MAX_VILLAGE_SEED,newVillageProfile,validVillageProfile,villageLevels} from '../../dist/village-profile.js?v=houses2';

const troopNames={soldier:'Soldats',archer:'Archers',cavalry:'Cavalerie',catapult:'Catapulte',
  batteringRam:'Bélier',horseArcher:'Archers montés'};
const weatherNames={clear:'Dégagé',cloudy:'Nuageux',rain:'Pluie',thunderstorm:'Orage',snow:'Neige'};
const seasonNames={spring:'Printemps',summer:'Été',fall:'Automne',winter:'Hiver'};
const temperatureFormat=new Intl.NumberFormat('fr-FR',{maximumFractionDigits:1});
const teams=[[0,'Bleu'],[1,'Rouge']];

function choiceGroup(id,label,choices,selected=choices[0][0]) {
  return `<div id="dev-${id}" class="dev-choice-group" role="radiogroup" aria-labelledby="dev-${id}-label">
    <span id="dev-${id}-label">${label}</span>
    <div class="dev-row dev-choice-options">
      ${choices.map(([value,name])=>`<label class="dev-choice">
        <input type="radio" name="dev-${id}" value="${value}"${value===selected ? ' checked' : ''}>
        <span>${name}</span>
      </label>`).join('')}
    </div>
  </div>`;
}

function timeAndEnvironmentFieldsets(prefix='') {
  return `
      <fieldset>
        <legend>Temps</legend>
        ${choiceGroup(prefix+'time-scale','Vitesse de simulation',timeScales.map(scale=>[
          scale,scale===0 ? 'Pause' : `×${scale.toLocaleString('fr-FR')}`
        ]),1)}
        <label for="dev-${prefix}day-time">Heure du jour</label>
        <div class="dev-row dev-slider">
          <input id="dev-${prefix}day-time" type="range" min="0" max="${MINUTES_PER_DAY-1}" step="1">
          <span id="dev-${prefix}day-clock"></span>
        </div>
        <div class="dev-row" role="group" aria-label="Heures prédéfinies">
          <button type="button" data-day-time="sunrise">Aube</button>
          <button type="button" data-day-time="noon">Midi</button>
          <button type="button" data-day-time="sunset">Crépuscule</button>
          <button type="button" data-day-time="midnight">Minuit</button>
        </div>
      </fieldset>
      <fieldset>
        <legend>Environnement</legend>
        ${choiceGroup(prefix+'season','Saison',[
          ['auto','Aléatoire'],...Object.keys(seasons).map(season=>[season,seasonNames[season]])
        ])}
        <p>Saison actuelle · <span id="dev-${prefix}current-season"></span></p>
        ${choiceGroup(prefix+'weather','Météo',[
          ['auto','Automatique'],...weatherKinds.map(kind=>[kind,weatherNames[kind]])
        ])}
        <p id="dev-${prefix}weather-status"></p>
        <label for="dev-${prefix}snow-cover">Enneigement</label>
        <div class="dev-row dev-slider">
          <input id="dev-${prefix}snow-cover" type="range" min="0" max="100" step="1" value="0">
          <span id="dev-${prefix}snow-depth">0 %</span>
        </div>
      </fieldset>`;
}

const panel=document.createElement('details');
panel.className='tiny-dev tiny-dev-battle';
panel.lang='fr';
panel.innerHTML=`
  <summary>Console de développement · <span id="dev-controlled-label">Camp contrôlé : bleu</span></summary>
  <div class="tiny-dev-tabs" role="tablist" aria-label="Réglages de développement">
    <button type="button" role="tab" id="dev-tab-time" aria-controls="dev-panel-time" aria-selected="true">Temps</button>
    <button type="button" role="tab" id="dev-tab-map" aria-controls="dev-panel-map" aria-selected="false" tabindex="-1">Carte</button>
    <button type="button" role="tab" id="dev-tab-troops" aria-controls="dev-panel-troops" aria-selected="false" tabindex="-1">Troupes</button>
    <button type="button" role="tab" id="dev-tab-board" aria-controls="dev-panel-board" aria-selected="false" tabindex="-1">Plateau</button>
    <button type="button" role="tab" id="dev-tab-sides" aria-controls="dev-panel-sides" aria-selected="false" tabindex="-1">Camps</button>
  </div>
  <div class="tiny-dev-content">
    <div role="tabpanel" id="dev-panel-time" aria-labelledby="dev-tab-time" tabindex="0">
${timeAndEnvironmentFieldsets()}
    </div>
    <div role="tabpanel" id="dev-panel-map" aria-labelledby="dev-tab-map" tabindex="0" hidden>
      <fieldset>
        <legend>Carte</legend>
        <p>Graine actuelle · <output id="dev-current-seed"></output></p>
        <form class="dev-row" id="dev-seed-form">
          <label>Graine de la carte<input id="dev-map-seed" type="number" min="0" max="${MAX_MAP_SEED}" step="1" placeholder="Aléatoire"></label>
          <button type="submit">Relancer sur cette carte</button>
        </form>
        <p role="status" id="dev-seed-status"></p>
      </fieldset>
    </div>
    <div role="tabpanel" id="dev-panel-troops" aria-labelledby="dev-tab-troops" tabindex="0" hidden>
    <fieldset>
      <legend>Points de recrutement</legend>
      <label class="dev-check"><input id="dev-unlimited" type="checkbox"> Points illimités pour le camp sélectionné dans Maison</label>
      <label>Multiplicateur de gain (les deux camps)<input id="dev-point-multiplier" type="number" min="0.5" max="5" step="0.5" value="1"></label>
      <button type="button" data-action="reset-points">Réinitialiser les points du camp sélectionné</button>
    </fieldset>
      <fieldset>
        <legend>Maison</legend>
        <div class="dev-row dev-choice-groups">
          ${choiceGroup('team','Camp',teams)}
          ${choiceGroup('troop','Troupe',Object.keys(troops).map(type=>[type,troopNames[type]]))}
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
        ${choiceGroup('spawn','Départ',[['home','Tiers du camp'],['west','Tour ouest'],['east','Tour est']])}
        <div class="dev-row" id="dev-spawn-coordinates">
          <label>X<input id="dev-x" type="number" min="${-W/2}" max="${W/2}" step="any" value="0"></label>
          <label>Z<input id="dev-z" type="number" min="${-H/2}" max="${H/2}" step="any" value="${DEPLOY_LINE+5}"></label>
        </div>
        <label>Formation<select id="dev-formation"></select></label>
        <label class="dev-check" id="dev-engineer-row"><input id="dev-engineer" type="checkbox"> Déployer des ingénieurs</label>
        <div class="dev-row">
          <button type="button" data-action="spawn">Générer et déployer un lot</button>
          <button type="button" data-action="deploy">Déployer la réserve</button>
        </div>
      </fieldset>
    </div>
    <div role="tabpanel" id="dev-panel-board" aria-labelledby="dev-tab-board" tabindex="0" hidden>
    <button id="dev-combat-log" type="button">Ouvrir le journal de combat</button>
    <fieldset>
      <legend>Débogage de la cavalerie</legend>
      ${cavalryIndicators.map(([id,label,color])=>`<label class="dev-check"><input id="dev-cavalry-${id}" type="checkbox"><span style="color:${color}">${label}</span></label>`).join('')}
    </fieldset>
      <fieldset>
        <legend>Plateau</legend>
        <label class="dev-check"><input id="dev-show-all-troops" type="checkbox"> Toujours afficher les troupes des deux camps</label>
        <label class="dev-check"><input id="dev-pause-militia" type="checkbox"> Suspendre les vagues de milice</label>
        <label class="dev-check"><input id="dev-passive-mode" type="checkbox"> Mode passif · désactiver les attaques</label>
        <button type="button" data-action="clear">Nettoyer le plateau</button>
      </fieldset>
      <fieldset>
        <legend>Tours</legend>
        <div class="dev-row">
          <label class="dev-check"><input id="dev-west-unlocked" type="checkbox"> Ouest déverrouillée</label>
          <label class="dev-check"><input id="dev-east-unlocked" type="checkbox"> Est déverrouillée</label>
        </div>
        ${choiceGroup('tower','Appliquer à',[['all','Les deux'],['west','Ouest'],['east','Est']])}
        <div class="dev-row">
          <button type="button" data-action="cooldown">Réinitialiser la recharge</button>
          <button type="button" data-action="owner">Remettre au neutre</button>
        </div>
      </fieldset>
      <fieldset>
        <legend>Hitbox</legend>
        <label class="dev-check"><input id="dev-unit-hitboxes" type="checkbox"> Unités · rayons de collision</label>
        <label class="dev-check"><input id="dev-squad-hitboxes" type="checkbox"> Escouades · emprises au sol</label>
      </fieldset>
    </div>
    <div role="tabpanel" id="dev-panel-sides" aria-labelledby="dev-tab-sides" tabindex="0" hidden>
      <fieldset>
        <legend>Contrôle des camps en solo</legend>
        <button type="button" id="dev-ai-duel" disabled>IA contre IA</button>
        <label class="dev-check"><input id="dev-blue-ai" type="checkbox" disabled> Confier le camp bleu à l’IA</label>
        <label class="dev-check"><input id="dev-red-ai" type="checkbox" disabled> Confier le camp rouge à l’IA</label>
        <div id="dev-controlled-row" hidden>${choiceGroup('controlled','Camp contrôlé dans le jeu',teams)}</div>
        <p id="dev-solo-hint">Démarre une partie solo pour régler chaque camp.</p>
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
    </div>
    <p role="status" id="dev-status"></p>
  </div>`;
document.body.append(panel);

const villagePanel=document.createElement('details');
villagePanel.className='tiny-dev tiny-dev-village';
villagePanel.lang='fr';
villagePanel.innerHTML=`
  <summary>Console du village</summary>
    <div class="tiny-dev-content">
      <fieldset>
        <legend>Aperçu du village</legend>
        <label>Niveau du village<select id="dev-village-level">
          <option value="">Automatique (profil)</option>
          ${villageLevels.map(({level,name})=>`<option value="${level}">${level} · ${name}</option>`).join('')}
        </select></label>
        <small>Le changement de niveau ne modifie pas le profil.</small>
      </fieldset>
${timeAndEnvironmentFieldsets('village-')}
      <fieldset>
        <legend>Caméra du village</legend>
        <textarea id="dev-camera-pose" aria-label="Réglages de la caméra" rows="4" readonly>En attente de la caméra…</textarea>
        <button type="button" id="dev-camera-copy" disabled>Copier les réglages</button>
      </fieldset>
      <form id="dev-village-form">
        <fieldset>
          <legend>Profil local du village</legend>
          <label>Graine du village<input name="seed" type="number" min="0" max="${MAX_VILLAGE_SEED}" step="1" required></label>
          <label>Marques de service<input name="marks" type="number" min="0" max="${Number.MAX_SAFE_INTEGER}" step="1" required></label>
          <label>Niveau de la maison des archers<select name="lodgeLevel"><option value="1">1</option><option value="2">2</option></select></label>
          <label class="dev-check"><input name="supplies" type="checkbox"> Provisions solo préparées</label>
          <label>Dernier résultat<select name="lastBattle">
            <option value="">Aucun</option><option value="victory">Victoire</option><option value="defeat">Défaite</option><option value="draw">Match nul</option>
          </select></label>
        </fieldset>
        <div class="dev-row">
          <button type="submit">Enregistrer le profil</button>
          <button type="button" id="dev-village-new">Préparer un nouveau profil</button>
          <button type="button" id="dev-village-clear-storage">Vider le stockage local</button>
        </div>
        <p role="status" id="dev-village-status"></p>
      </form>
    </div>`;
document.body.append(villagePanel);

const villageLevel=villagePanel.querySelector('#dev-village-level');
villageLevel.onchange=()=>{
  const stage=villageLevels.find(item=>item.level===Number(villageLevel.value));
  window.dispatchEvent(new CustomEvent('dev-village-preview',{detail:stage??null}));
};

const cameraPose=villagePanel.querySelector('#dev-camera-pose');
const copyCamera=villagePanel.querySelector('#dev-camera-copy');
const degrees=radians=>(radians*180/Math.PI).toFixed(2)+'°';
function refreshVillageCamera() {
  if (!villagePanel.open || !villagePanel.getClientRects().length || !readVillageCamera) return;
  const {yaw,elevation,zoom,centerX,centerY,perspective,width,height}=readVillageCamera();
  const value=[
    `Rotation (écart) ${degrees(yaw)}`,
    `Élévation ${degrees(elevation)} · Zoom ${zoom.toFixed(4)}×`,
    `Centre X ${centerX.toFixed(5)} · Y ${centerY.toFixed(5)}`,
    `${perspective ? 'Perspective' : 'Orthographique'} · ${width} × ${height}`
  ].join('\n');
  if (cameraPose.value===value) return;
  cameraPose.value=value;
  copyCamera.disabled=false;
  copyCamera.textContent='Copier les réglages';
}
villagePanel.ontoggle=()=>{
  refreshVillageCamera();
  if (villagePanel.open) refreshVillage();
};
setInterval(refreshVillageCamera,150);
copyCamera.onclick=async()=>{
  refreshVillageCamera();
  const value=cameraPose.value;
  try {
    await navigator.clipboard.writeText(value);
    if (cameraPose.value===value) copyCamera.textContent='Réglages copiés';
  } catch {
    cameraPose.select();
    copyCamera.textContent='Utilisez Ctrl+C pour copier';
  }
};

const field=(id,root=panel)=>root.querySelector('#dev-'+id);
const tabContent=panel.querySelector('.tiny-dev-content');
const tabs=[...panel.querySelectorAll('[role="tab"]')];

function selectTab(selected) {
  if (selected.getAttribute('aria-selected')==='true') return;
  for (const tab of tabs) {
    const active=tab===selected;
    tab.setAttribute('aria-selected',active);
    tab.tabIndex=active ? 0 : -1;
    document.getElementById(tab.getAttribute('aria-controls')).hidden=!active;
  }
  tabContent.scrollTop=0;
  field('status').textContent='';
}

for (const [index,tab] of tabs.entries()) {
  tab.onclick=()=>selectTab(tab);
  tab.onkeydown=event=>{
    let next;
    switch (event.key) {
      case 'ArrowLeft': next=(index+tabs.length-1)%tabs.length; break;
      case 'ArrowRight': next=(index+1)%tabs.length; break;
      case 'Home': next=0; break;
      case 'End': next=tabs.length-1; break;
      default: return;
    }
    event.preventDefault();
    selectTab(tabs[next]);
    tabs[next].focus();
  };
}

const villageStore=createVillageStore();
const profileForm=villagePanel.querySelector('form'), profileStatus=villagePanel.querySelector('[role=status]');
let editingProfile=false, freshVillage=false;
const profileInput=name=>profileForm.elements.namedItem(name);

function enableProfileFields() {
  const supplies=profileInput('supplies');
  supplies.disabled=profileInput('lodgeLevel').value!=='2';
  if (supplies.disabled) supplies.checked=false;
}

function loadVillageProfile(profile) {
  for (const name of ['seed','marks','lodgeLevel','lastBattle']) profileInput(name).value=profile[name]??'';
  profileInput('supplies').checked=profile.supplies;
  enableProfileFields();
}

loadVillageProfile(villageStore.profile);
villageStore.subscribe(profile=>{
  if (!editingProfile) loadVillageProfile(profile);
});
profileForm.addEventListener('input',()=>{
  editingProfile=true;
  enableProfileFields();
});
profileForm.querySelector('#dev-village-new').onclick=()=>{
  editingProfile=true;
  freshVillage=true;
  loadVillageProfile(newVillageProfile());
  profileStatus.dataset.error='false';
  profileStatus.textContent='Nouveau profil prêt. Enregistrer pour appliquer.';
};
profileForm.querySelector('#dev-village-clear-storage').onclick=()=>{
  if (!clearLocalStorage()) {
    profileStatus.dataset.error='true';
    profileStatus.textContent='Stockage local indisponible.';
  }
};
profileForm.addEventListener('submit',event=>{
  event.preventDefault();
  const profile={
    ...(freshVillage ? newVillageProfile() : villageStore.profile),
    seed:profileInput('seed').valueAsNumber,
    marks:profileInput('marks').valueAsNumber,
    lodgeLevel:Number(profileInput('lodgeLevel').value),
    lastBattle:profileInput('lastBattle').value || null,
    supplies:profileInput('supplies').checked,
  };
  if (!validVillageProfile(profile)) {
    profileStatus.dataset.error='true';
    profileStatus.textContent='Valeurs de profil invalides.';
    return;
  }
  editingProfile=false;
  freshVillage=false;
  profileStatus.dataset.error='false';
  profileStatus.textContent=villageStore.save(profile) ? 'Profil enregistré.' : 'Stockage indisponible. Profil modifié pour cet onglet.';
});

const combatLog=createCombatLog();
const refreshCombatLog=attachCombatLog(field('combat-log'),combatLog);
setCombatObserver((game,event)=>combatLog.record(game,event));
const value=(id,root=panel)=>field(id,root).value;
const number=(id,root=panel)=>field(id,root).valueAsNumber;
const choice=(id,root=panel)=>field(id,root).querySelector('input:checked').value;
const team=()=>Number(choice('team'));
const actionButtons=new Map([...panel.querySelectorAll('[data-action]')].map(button=>[button.dataset.action,button]));
const optionCache=new WeakMap();
let activeSession;

function setChoice(id,selected,root=panel) {
  if (choice(id,root)!==String(selected)) field(id,root).querySelector(`input[value="${selected}"]`).checked=true;
}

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
  const type=choice('troop'), house=game.villages[team()][type];
  field('level').value=house.level;
  options('role',[['','Aucune'],...Object.entries(SPECIALIZATIONS[type]).map(([role,info])=>[role,info.name])],house.specialization??'');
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

function updateDayClock(state,prefix='',root=panel) {
  const minute=Math.round(timeOfDay(state))%MINUTES_PER_DAY;
  const time=[Math.floor(minute/60),minute%60].map(part=>String(part).padStart(2,'0')).join(':');
  const slider=field(prefix+'day-time',root);
  slider.value=minute;
  slider.setAttribute('aria-valuetext',time);
  field(prefix+'day-clock',root).textContent=time;
}

function updateWeather(state,prefix='',root=panel) {
  const {kind,automatic}=state.weather;
  setChoice(prefix+'weather',automatic ? 'auto' : kind,root);
  const temperature=`${temperatureFormat.format(temperatureAt(state))} °C`;
  field(prefix+'weather-status',root).textContent=automatic ? `${weatherNames[kind]} · ${temperature}` : temperature;
  const cover=Math.round(snowCoverAt(state)*100), percent=`${cover} %`;
  const slider=field(prefix+'snow-cover',root);
  slider.value=cover;
  slider.setAttribute('aria-valuetext',percent);
  field(prefix+'snow-depth',root).textContent=percent;
}

function refreshVillage() {
  const session=villageSession();
  if (!session) return;
  const {view,seasonMode,timeScale}=session;
  setChoice('village-time-scale',timeScale,villagePanel);
  setChoice('village-season',seasonMode,villagePanel);
  field('village-current-season',villagePanel).textContent=seasonNames[view.season];
  updateDayClock(view,'village-',villagePanel);
  updateWeather(view,'village-',villagePanel);
}

function refresh() {
  refreshVillage();
  const session=developmentSession();
  if (!session) return;
  const {game,solo,manual,blueAI,waveDelay}=session;
  setChoice('time-scale',session.timeScale);
  field('current-season').textContent=seasonNames[game.season];
  updateDayClock(game);
  updateWeather(game);
  combatLog.sync(game);
  refreshCombatLog();
  field('unlimited').checked=Boolean(game.devUnlimited?.[team()]);
  field('point-multiplier').value=game.devPointMultiplier??1;
  field('pause-militia').checked=waveDelay!==null;
  field('passive-mode').checked=game.passiveCombat===true;
  for (const tower of game.towers) field(tower.id+'-unlocked').checked=!tower.devLocked;
  if (session!==activeSession) {
    activeSession=session;
    field('unit-hitboxes').checked=field('squad-hitboxes').checked=false;
    setHitboxVisibility(false,false);
    field('current-seed').textContent=game.map?.seed??'—';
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
  const type=choice('troop'), house=game.villages[team()][type];
  options('formation',choicesFor(type,house.specialization==='shieldbearer' && !field('engineer').checked));
  field('house-status').textContent=`Niveau ${house.level} · ${house.specialization ? SPECIALIZATIONS[type][house.specialization].name : 'Aucune spécialisation'} · ${house.stock.reduce((sum,lot)=>sum+squadCount(lot),0)} unités en réserve`;
  field('ai-duel').disabled=!canStartAIDuel();
  field('blue-ai').disabled=field('red-ai').disabled=!solo;
  field('blue-ai').checked=blueAI;
  field('red-ai').checked=!manual;
  field('controlled-row').hidden=!solo || blueAI || !manual;
  setChoice('controlled',session.controlledTeam);
  field('controlled-label').textContent=isAIControlled(session.controlledTeam)
    ? 'Observation · IA contre IA'
    : `Camp contrôlé : ${session.controlledTeam===1 ? 'rouge' : 'bleu'}`;
  field('solo-hint').hidden=solo;
  field('orders').hidden=!solo || !manual;
  if (solo && manual) updateManualOrders(game);
}

function deployment(generate) {
  const troop=choice('troop');
  return deploySquad(developmentSession().game,team(),{
    troop, spawn:choice('spawn'), formation:value('formation'),
    x:number('x'), z:number('z'),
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
  level:({game})=>setLevel(game,team(),choice('troop'),number('level')),
  role:({game})=>setSpecialization(game,team(),choice('troop'),value('role')),
  stock:({game})=>addReserves(game,team(),choice('troop'),number('count')),
  spawn:()=>deployment(true),
  deploy:()=>deployment(false),
  cooldown:({game})=>resetTowers(game,choice('tower'),'cooldown'),
  owner:({game})=>resetTowers(game,choice('tower'),'owner'),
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

field('season').onchange=()=>{
  setSeasonMode(choice('season'));
  refresh();
};
field('seed-form').onsubmit=event=>{
  event.preventDefault();
  const status=field('seed-status');
  const loaded=setMapSeed(value('map-seed')==='' ? undefined : number('map-seed'));
  status.dataset.error=String(!loaded);
  if (loaded) {
    refresh();
    status.textContent=`Carte ${field('current-seed').textContent} chargée.`;
  } else {
    status.textContent='Recharge la page après avoir relancé le serveur de développement.';
  }
};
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
field('spawn').onchange=()=>{field('spawn-coordinates').hidden=choice('spawn')!=='home';};
field('blue-ai').onchange=()=>{setAIControl(0,field('blue-ai').checked); refresh();};
field('red-ai').onchange=()=>{
  if (setAIControl(1,field('red-ai').checked) && !field('red-ai').checked) {
    setChoice('team',1);
    field('team').onchange();
  }
  refresh();
};
field('ai-duel').onclick=()=>{startAIDuel(); refresh();};
field('controlled').onchange=()=>{setControlledTeam(Number(choice('controlled'))); refresh();};
field('order').onchange=field('squad').onchange=refresh;
field('pause-militia').onchange=()=>setMilitiaPaused(field('pause-militia').checked);
field('time-scale').onchange=()=>{setTimeScale(Number(choice('time-scale'))); refresh();};
function changeDayTime(minute) {
  if (setTimeOfDay(minute)) updateDayClock(developmentSession().game);
}
field('day-time').oninput=()=>changeDayTime(number('day-time'));
field('weather').onchange=()=>{
  const game=developmentSession()?.game;
  if (game && setWeather(game,choice('weather'))) updateWeather(game);
};
field('snow-cover').oninput=()=>{
  const game=developmentSession()?.game;
  if (game && setSnowCover(game,number('snow-cover')/100)) updateWeather(game);
};
for (const button of panel.querySelectorAll('[data-day-time]')) {
  button.onclick=()=>{
    const boundaries=sunriseAndSunset(developmentSession()?.game.season);
    const times={...boundaries,noon:MINUTES_PER_DAY/2,midnight:0};
    changeDayTime(Math.round(times[button.dataset.dayTime]));
  };
}
field('village-time-scale',villagePanel).onchange=()=>{
  setVillageTimeScale(Number(choice('village-time-scale',villagePanel)));
  refreshVillage();
};
function changeVillageDayTime(minute) {
  if (setVillageTimeOfDay(minute)) updateDayClock(villageSession().view,'village-',villagePanel);
}
field('village-day-time',villagePanel).oninput=()=>changeVillageDayTime(number('village-day-time',villagePanel));
for (const button of villagePanel.querySelectorAll('[data-day-time]')) {
  button.onclick=()=>{
    const boundaries=sunriseAndSunset(villageSession()?.view.season);
    const times={...boundaries,noon:MINUTES_PER_DAY/2,midnight:0};
    changeVillageDayTime(Math.round(times[button.dataset.dayTime]));
  };
}
field('village-season',villagePanel).onchange=()=>{
  setVillageSeasonMode(choice('village-season',villagePanel));
  refreshVillage();
};
field('village-weather',villagePanel).onchange=()=>{
  if (setVillageWeather(choice('village-weather',villagePanel))) updateWeather(villageSession().view,'village-',villagePanel);
};
field('village-snow-cover',villagePanel).oninput=()=>{
  if (setVillageSnowCover(number('village-snow-cover',villagePanel)/100)) updateWeather(villageSession().view,'village-',villagePanel);
};
field('unlimited').onchange=()=>{const game=developmentSession()?.game; if (game) {game.devUnlimited??=[false,false]; game.devUnlimited[team()]=field('unlimited').checked;} refresh();};
field('point-multiplier').onchange=()=>{const game=developmentSession()?.game, scale=number('point-multiplier'); if (game && Number.isFinite(scale) && scale>=.5 && scale<=5) game.devPointMultiplier=scale; refresh();};
field('passive-mode').onchange=()=>setPassiveMode(field('passive-mode').checked);
const showAllTroopsToggle=field('show-all-troops');
showAllTroopsToggle.checked=showAllTroops;
showAllTroopsToggle.onchange=()=>setShowAllTroops(showAllTroopsToggle.checked);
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
