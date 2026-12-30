import {formations, supportsFormation} from '../../dist/formations.js';
import {H, MAX_LEVEL, W, deploymentLine, squadCount, troops} from '../../dist/game.js';
import {MINUTES_PER_DAY,sunriseAndSunset,timeOfDay} from '../../dist/day-night.js';
import {seasons} from '../../dist/seasons.js';
import {battlefieldBounds,movementBounds} from '../../dist/terrain.js';
import {setSnowCover,setWeather,snowCoverAt,temperatureAt,weatherKinds} from '../../dist/weather.js';
import {SPECIALIZATIONS} from '../../dist/specializations.js';
import {addReserves, clearBoard, deploySquad, manualOrder, resetTowers, setLevel, setSpecialization, setTowerLocked} from './actions.js';
import {canStartAIDuel, DEFAULT_MAP_SEED, developmentSession, isAIControlled, MAX_MAP_SEED, setAIControl, setControlledTeam, setDayFrozen, setMapSeed, setMilitiaPaused, setPassiveMode, setSeasonMode, setShowAllTroops, setTimeOfDay, setTimeScale, showAllTroops, startAIDuel, timeScales} from './session.js';
import {setHitboxVisibility} from './hitboxes.js';
import {formationScenes,placeFormationScene} from './formation-scenes.js';
import {retreatScenes,placeRetreatScene} from './retreat-scenes.js';
import {trackTrial,trialStatus,stopTrial} from './retreat-view.js';
import {pressureScenes,largeScenes,breakthroughScenes,placePressureScene} from './pressure-scenes.js';
import {chargeScenes} from './charge-scenes.js';
import {trackCharge,trackPressure,pressureStatus,inspectPressure,stopPressure,comparingPressure} from './pressure-view.js';
import {executeOrder} from '../../dist/duel-orders.js';
import {canStartTraining,startTraining,stepPausedSolo} from './session.js';
import {cavalryIndicators, setCavalryDebug} from './cavalry-debug.js';
import * as engine from '../../dist/game.js';
import {createCombatLog} from './combat-log.js';
import {attachCombatLog} from './combat-log-view.js';
import {createVillageStore,MAX_VILLAGE_SEED,newVillageProfile,validVillageProfile,VILLAGE_DRILLS} from '../../dist/village-profile.js?v=village1';

const troopNames={soldier:'Soldats',archer:'Archers',cavalry:'Cavalerie',catapult:'Catapulte',
  batteringRam:'Bélier',horseArcher:'Archers montés'};
const weatherNames={clear:'Dégagé',cloudy:'Nuageux',rain:'Pluie',thunderstorm:'Orage',snow:'Neige'};
const seasonNames={spring:'Printemps',summer:'Été',fall:'Automne',winter:'Hiver'};
const temperatureFormat=new Intl.NumberFormat('fr-FR',{maximumFractionDigits:1});
const teams=[[0,'Bleu'],[1,'Rouge']];
const drillNames={
  'long-shot':'Tir à longue distance','close-the-gap':'Réduire la distance',
  'striking-distance':'Distance de frappe','cavalry-charge':'Charge contre les archers'
};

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

const comparisons=[...pressureScenes,...chargeScenes,...retreatScenes];
const versions={
  a:'7A · Sans recul',b:'7B.1 · Recul individuel',
  d:'7B.2 · Recul collectif',c:'7B.2 · Pression observée',h:'7B.2 · Percée de cavalerie'
};
const markers={visible:true,contacts:true,heading:true,support:true,front:true,forces:true,movements:true};

function pressureReport(tab) {
  return `<div class="dev-pressure" id="dev-pressure-${tab}" hidden>
    <strong id="dev-pressure-${tab}-label"></strong>
    <label id="dev-pressure-${tab}-focus">Soldat observé<select id="dev-pressure-unit-${tab}"></select></label>
    <small id="dev-pressure-${tab}-details"></small>
  </div>`;
}

const panel=document.createElement('details');
panel.className='tiny-dev';
panel.lang='fr';
panel.innerHTML=`
  <summary>Console de développement · <span id="dev-controlled-label">Camp contrôlé : bleu</span></summary>
  <div class="tiny-dev-tabs" role="tablist" aria-label="Réglages de développement">
    <button type="button" role="tab" id="dev-tab-time" aria-controls="dev-panel-time" aria-selected="true">Temps</button>
    <button type="button" role="tab" id="dev-tab-map" aria-controls="dev-panel-map" aria-selected="false" tabindex="-1">Carte</button>
    <button type="button" role="tab" id="dev-tab-troops" aria-controls="dev-panel-troops" aria-selected="false" tabindex="-1">Troupes</button>
    <button type="button" role="tab" id="dev-tab-board" aria-controls="dev-panel-board" aria-selected="false" tabindex="-1">Plateau</button>
    <button type="button" role="tab" id="dev-tab-sides" aria-controls="dev-panel-sides" aria-selected="false" tabindex="-1">Camps</button>
    <button type="button" role="tab" id="dev-tab-village" aria-controls="dev-panel-village" aria-selected="false" tabindex="-1">Village</button>
  </div>
  <div class="tiny-dev-content">
    <div role="tabpanel" id="dev-panel-time" aria-labelledby="dev-tab-time" tabindex="0">
      <fieldset>
        <legend>Temps</legend>
        ${choiceGroup('time-scale','Vitesse de simulation',timeScales.map(scale=>[
          scale,scale===0 ? 'Pause' : `×${scale.toLocaleString('fr-FR')}`
        ]),1)}
        <div class="dev-row">
          <button type="button" id="dev-step">Avancer de 50 ms en pause · solo</button>
          <span id="dev-simulation-time" title="Temps de simulation"></span>
        </div>
        <small id="dev-trial-time" hidden></small>
        ${pressureReport('time')}
        <label class="dev-check"><input id="dev-day-frozen" type="checkbox"> Figer l’heure du jour</label>
        <label for="dev-day-time">Heure du jour</label>
        <div class="dev-row dev-slider">
          <input id="dev-day-time" type="range" min="0" max="${MINUTES_PER_DAY-1}" step="1">
          <span id="dev-day-clock"></span>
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
        ${choiceGroup('season','Saison',[
          ['auto','Aléatoire'],...Object.keys(seasons).map(season=>[season,seasonNames[season]])
        ])}
        <p>Saison actuelle · <span id="dev-current-season"></span></p>
        ${choiceGroup('weather','Météo',[
          ['auto','Automatique'],...weatherKinds.map(kind=>[kind,weatherNames[kind]])
        ])}
        <p id="dev-weather-status"></p>
        <label for="dev-snow-cover">Enneigement</label>
        <div class="dev-row dev-slider">
          <input id="dev-snow-cover" type="range" min="0" max="100" step="1" value="0">
          <span id="dev-snow-depth">0 %</span>
        </div>
      </fieldset>
    </div>
    <div role="tabpanel" id="dev-panel-map" aria-labelledby="dev-tab-map" tabindex="0" hidden>
      <fieldset>
        <legend>Carte</legend>
        <p>Graine actuelle · <output id="dev-current-seed"></output></p>
        <form class="dev-row" id="dev-seed-form">
          <label>Graine de la carte<input id="dev-map-seed" type="number" min="0" max="${MAX_MAP_SEED}" step="1" placeholder="${DEFAULT_MAP_SEED}"></label>
          <button type="submit">Relancer sur cette carte</button>
        </form>
        <p>Vider le champ et relancer pour revenir à la carte par défaut.</p>
        <p role="status" id="dev-seed-status"></p>
      </fieldset>
      <fieldset id="dev-practice-landmarks" hidden>
        <legend>Repères du terrain d’essai (X, Z)</legend>
        <p><strong>Plaine</strong> · X de −70 à 70 et Z de −40 à 40.</p>
        <p><strong>Contournement</strong> · déplacer une ligne de (−100, −45) à (−100, −10).</p>
        <p><strong>Bois</strong> · (85, −30) &nbsp; <strong>Rivière</strong> · (−145, 35)</p>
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
          <label>Z<input id="dev-z" type="number" min="${-H/2}" max="${H/2}" step="any" value="0"></label>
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
      <fieldset id="dev-pressure">
        <legend>Appuis et pression · solo</legend>
        <label>Situation à rejouer<select id="dev-pressure-scene">
          <optgroup label="A–E · Appuis et pression">${pressureScenes.filter(scene=>!scene.fitView).map(({id,label})=>`<option value="${id}">${label}</option>`).join('')}</optgroup>
          <optgroup label="F · Grandes batailles">${largeScenes.map(({id,label})=>`<option value="${id}">${label}</option>`).join('')}</optgroup>
          <optgroup label="G · Percée du front">${breakthroughScenes.map(({id,label})=>`<option value="${id}">${label}</option>`).join('')}</optgroup>
          <optgroup label="H · Charge de cavalerie">${chargeScenes.map(({id,label})=>`<option value="${id}">${label}</option>`).join('')}</optgroup>
          <optgroup label="Témoins · Recul individuel">${retreatScenes.map(({label},i)=>`<option value="R${i+1}">${label}</option>`).join('')}</optgroup>
        </select></label>
        <small id="dev-pressure-hint"></small>
        <label>Frappes<select id="dev-pressure-hits"><option value="active">Actives</option><option value="deferred">Différées de 100 s</option></select></label>
        <div class="dev-row">${Object.entries(versions).map(([id,label])=>`<button type="button" id="dev-pressure-${id}">${label}</button>`).join('')}</div>
        <small>Chaque essai remplace le solo et démarre en pause. Dans Temps, avancer de 50 ms ou choisir ×0,25. <span id="dev-pressure-note">Pression observée mesure les efforts sans déplacer les soldats.</span></small>
        <label class="dev-check"><input id="dev-pressure-markers" type="checkbox" checked> Repères et diagnostic</label>
        <div class="dev-row dev-pressure-keys" id="dev-pressure-keys">
          <label class="dev-check"><input id="dev-pressure-movements" type="checkbox" checked> <span><span style="color:#ffb1ff">Recul</span> / <span style="color:#c7acff">retour au poste</span> / <span style="color:#ffe66e">progression</span></span></label>
          <label class="dev-check"><input id="dev-pressure-contacts" type="checkbox" checked> <span style="color:#ffa45e">Contacts</span></label>
          <label class="dev-check"><input id="dev-pressure-heading" type="checkbox" checked> <span style="color:#80eeff">Cap</span></label>
          <label class="dev-check"><input id="dev-pressure-forces" type="checkbox" checked> <span><span style="color:#ff9797">Pression</span> / <span style="color:#8fcbff">résistance</span></span></label>
          <label class="dev-check"><input id="dev-pressure-support" type="checkbox" checked> <span><span style="color:#82ffac">Appui admis</span> / <span style="color:#ff8d97">refusé ⋯</span></span></label>
          <label class="dev-check"><input id="dev-pressure-front" type="checkbox" checked> <span>Front · <span style="color:#f1ce78">premier contact</span> / <span style="color:white">actuel</span></span></label>
        </div>
        ${pressureReport('board')}
      </fieldset>
      <fieldset>
        <legend>Essais de formations</legend>
        <label>Scène<select id="dev-scene">${formationScenes.map(({label},i)=>`<option value="${i}">${label}</option>`).join('')}</select></label>
        <small id="dev-scene-hint"></small>
        <button type="button" id="dev-training">Relancer en solo sur le terrain d’essai · Pause</button>
        <small>Remplace la partie en cours. Dans Temps, avancer de 50 ms ou choisir ×0,25.</small>
      </fieldset>
      <fieldset>
        <legend>Recul individuel · expérience</legend>
        <label>Situation<select id="dev-retreat-scene">${retreatScenes.map(({label},i)=>`<option value="${i}">${label}</option>`).join('')}</select></label>
        <small id="dev-retreat-hint"></small>
        <div class="dev-row">
          <button type="button" id="dev-trial-a">7A · Sans recul</button>
          <button type="button" id="dev-trial-b">7B · Avec recul</button>
        </div>
        <small>Chaque essai remplace la partie solo et démarre en pause. Dans Temps, avancer de 50 ms ou choisir ×0,25.</small>
        <small id="dev-trial-board" hidden></small>
      </fieldset>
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
        <label class="dev-check"><input id="dev-unit-hitboxes" type="checkbox"> Unités · rayons de collision et dernier recul en rose</label>
        <label class="dev-check"><input id="dev-squad-hitboxes" type="checkbox"> Escouades · emprises au sol</label>
        <label class="dev-check"><input id="dev-relief" type="checkbox"> Relèves · places vacantes et remplaçants</label>
      </fieldset>
      <fieldset>
        <legend>Protection et tir</legend>
        <label class="dev-check"><input id="dev-shield-cover" type="checkbox"> Zone de protection des boucliers</label>
        <small>En vert, la zone possible selon l’angle du tir. Le rectangle indique la couverture face à un tir frontal.</small>
        <label class="dev-check"><input id="dev-shot-range" type="checkbox"> Portée de tir des unités à distance</label>
        <small>Un contour par tireur, dans la couleur du camp. Le relief modifie la portée des arcs et des arbalètes.</small>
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
              <option value="plant">Planter les piques</option>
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
    <div role="tabpanel" id="dev-panel-village" aria-labelledby="dev-tab-village" tabindex="0" hidden>
      <form id="dev-village-form">
        <fieldset>
          <legend>Profil local du village</legend>
          <label>Graine du village<input name="seed" type="number" min="0" max="${MAX_VILLAGE_SEED}" step="1" required></label>
          <label>Marques de service<input name="marks" type="number" min="0" max="${Number.MAX_SAFE_INTEGER}" step="1" required></label>
          <label>Niveau de la maison des archers<select name="lodgeLevel"><option value="1">1</option><option value="2">2</option></select></label>
          <label class="dev-check"><input name="supplies" type="checkbox"> Provisions solo préparées</label>
          <label class="dev-check"><input name="archeryResearch" type="checkbox"> Recherche « Réduire la distance »</label>
          <label>Dernier résultat<select name="lastBattle">
            <option value="">Aucun</option><option value="victory">Victoire</option><option value="defeat">Défaite</option><option value="draw">Match nul</option>
          </select></label>
        </fieldset>
        <fieldset>
          <legend>Exercices terminés</legend>
          ${VILLAGE_DRILLS.map(id=>`<label class="dev-check"><input name="${id}" type="checkbox"> ${drillNames[id]}</label>`).join('')}
        </fieldset>
        <div class="dev-row">
          <button type="submit">Enregistrer le profil</button>
          <button type="button" id="dev-village-new">Préparer un nouveau profil</button>
        </div>
        <p role="status" id="dev-village-status"></p>
      </form>
    </div>
    <p role="status" id="dev-status"></p>
  </div>`;
document.body.append(panel);

const field=id=>panel.querySelector('#dev-'+id);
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
const profileForm=field('village-form'), profileStatus=field('village-status');
let editingProfile=false;
const profileInput=name=>profileForm.elements.namedItem(name);

function enableProfileFields() {
  const supplies=profileInput('supplies'), advanced=profileInput('close-the-gap');
  supplies.disabled=profileInput('lodgeLevel').value!=='2';
  advanced.disabled=!profileInput('archeryResearch').checked;
  if (supplies.disabled) supplies.checked=false;
  if (advanced.disabled) advanced.checked=false;
}

function loadVillageProfile(profile) {
  for (const name of ['seed','marks','lodgeLevel','lastBattle']) profileInput(name).value=profile[name]??'';
  for (const name of ['supplies','archeryResearch']) profileInput(name).checked=profile[name];
  for (const name of VILLAGE_DRILLS) profileInput(name).checked=profile.drills.includes(name);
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
field('village-new').onclick=()=>{
  editingProfile=true;
  loadVillageProfile(newVillageProfile());
  profileStatus.textContent='Nouveau profil prêt. Enregistrer pour appliquer.';
};
profileForm.addEventListener('submit',event=>{
  event.preventDefault();
  const profile={
    ...villageStore.profile,
    seed:profileInput('seed').valueAsNumber,
    marks:profileInput('marks').valueAsNumber,
    lodgeLevel:Number(profileInput('lodgeLevel').value),
    lastBattle:profileInput('lastBattle').value || null,
    supplies:profileInput('supplies').checked,
    archeryResearch:profileInput('archeryResearch').checked,
    drills:VILLAGE_DRILLS.filter(id=>profileInput(id).checked)
  };
  if (!validVillageProfile(profile)) {
    profileStatus.textContent='Valeurs de profil invalides.';
    return;
  }
  editingProfile=false;
  profileStatus.textContent=villageStore.save(profile) ? 'Profil enregistré.' : 'Stockage indisponible. Profil modifié pour cet onglet.';
});

const combatLog=createCombatLog();
const refreshCombatLog=attachCombatLog(field('combat-log'),combatLog);
engine.setCombatObserver((game,event)=>combatLog.record(game,event));
const value=id=>field(id).value;
const number=id=>field(id).valueAsNumber;
const choice=id=>field(id).querySelector('input:checked').value;
const team=()=>Number(choice('team'));
const actionButtons=new Map([...panel.querySelectorAll('[data-action]')].map(button=>[button.dataset.action,button]));
const optionCache=new WeakMap();
let activeSession,pendingSeed;
const players=document.getElementById('players');
players.onclick=()=>{
  setControlledTeam(1-developmentSession().controlledTeam);
  refresh();
};

function setChoice(id,selected) {
  if (choice(id)!==String(selected)) field(id).querySelector(`input[value="${selected}"]`).checked=true;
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
    : [];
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
  field('target-row').hidden=order!=='attack';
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
  const {kind,automatic}=game.weather;
  setChoice('weather',automatic ? 'auto' : kind);
  const temperature=`${temperatureFormat.format(temperatureAt(game))} °C`;
  field('weather-status').textContent=automatic ? `${weatherNames[kind]} · ${temperature}` : temperature;
  const cover=Math.round(snowCoverAt(game)*100), percent=`${cover} %`;
  const slider=field('snow-cover');
  slider.value=cover;
  slider.setAttribute('aria-valuetext',percent);
  field('snow-depth').textContent=percent;
}

function refreshPressure(game) {
  const report=pressureStatus(game,showAllTroops);
  panel.classList.toggle('dev-comparing',Boolean(report));
  for (const id of Object.keys(versions)) field('pressure-'+id).disabled=!canStartTraining();
  for (const tab of ['board','time']) {
    const prefix='pressure-'+tab;
    field(prefix).hidden=!report;
    const label=field(prefix+'-label');
    if (label.textContent!==(report?.label??'')) label.textContent=report?.label??'';
    const details=field(prefix+'-details'), text=report?.lines?.join('\n')??'';
    if (details.textContent!==text) details.textContent=text;
    field(prefix+'-focus').hidden=!report?.choices?.length;
    options('pressure-unit-'+tab,report?.choices??[],report?.selected);
  }
}

function refresh() {
  const session=developmentSession();
  if (!session) return;
  const {game,solo,manual,blueAI,waveDelay}=session;
  const side=session.controlledTeam;
  if (players.dataset.team!==String(side)) {
    players.textContent=side ? 'Red' : 'Blue';
    players.dataset.team=side;
  }
  players.disabled=!solo || blueAI || !manual || game.winner!==null;
  players.title=players.disabled ? 'Your castle' : side ? 'Switch to Blue' : 'Switch to Red';
  setChoice('time-scale',session.timeScale);
  field('day-frozen').checked=game.devFrozenMinute!==undefined;
  setChoice('season',session.seasonMode);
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
    if (solo && !activeSession?.solo) field('z').value=0;
    activeSession=session;
    for (const id of overlayFields) field(id).checked=false;
    setHitboxVisibility(false,false);
    field('current-seed').textContent=game.map?.seed??'—';
    field('practice-landmarks').hidden=game.map?.seed!==DEFAULT_MAP_SEED;
    const status=field('seed-status');
    status.textContent=pendingSeed===game.map?.seed && pendingSeed!==undefined ? `Carte ${pendingSeed} chargée.` : '';
    pendingSeed=undefined;
    field('spawn').querySelector('[value="home"] + span').textContent=solo ? 'Terrain libre' : 'Tiers du camp';
    const {halfWidth,halfDepth}=solo ? movementBounds(game.map) : battlefieldBounds(game.map);
    for (const [id,max] of [['x',halfWidth],['goal-x',halfWidth],['z',halfDepth],['goal-z',halfDepth]]) {
      field(id).min=-max;
      field(id).max=max;
    }
    if (!solo && number('z')*(team()===0 ? 1 : -1)<deploymentLine(game)) {
      field('z').value=(team()===0 ? 1 : -1)*(deploymentLine(game)+5);
    }
    loadHouse(game);
  }
  const type=choice('troop'), house=game.villages[team()][type];
  options('formation',choicesFor(type,house.specialization==='shieldbearer' && !field('engineer').checked));
  field('house-status').textContent=`Niveau ${house.level} · ${house.specialization ? SPECIALIZATIONS[type][house.specialization].name : 'Aucune spécialisation'} · ${house.stock.reduce((sum,lot)=>sum+squadCount(lot),0)} unités en réserve`;
  field('ai-duel').disabled=!canStartAIDuel();
  field('training').disabled=field('trial-a').disabled=field('trial-b').disabled=!canStartTraining();
  refreshPressure(game);
  const trial=comparingPressure(game) ? '' : trialStatus(game,showAllTroops && field('unit-hitboxes').checked);
  for (const id of ['trial-time','trial-board']) {
    field(id).hidden=!trial;
    if (field(id).textContent!==trial) field(id).textContent=trial;
  }
  field('step').disabled=!solo || session.timeScale!==0 || game.winner!==null;
  field('simulation-time').textContent=game.time.toFixed(2).replace('.',',')+' s';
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
  clear:({game})=>{
    if (stopPressure(game)) {
      engine.setChargeBreakthrough(game,false);
      engine.setCollectiveRetreat(game,false);
      engine.setPressureExperiment(game,false);
    }
    if (stopTrial(game)) engine.setRetreatExperiment(game,false);
    return clearBoard(game);
  },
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
  const seed=value('map-seed')==='' ? undefined : number('map-seed');
  const started=setMapSeed(seed);
  status.dataset.error=String(!started);
  if (started) {
    pendingSeed=seed??DEFAULT_MAP_SEED;
    status.textContent=`Chargement de la carte ${pendingSeed}…`;
    refresh();
  } else {
    status.textContent='Recharge la page après avoir relancé le serveur de développement.';
  }
};
field('team').onchange=()=>{
  const game=developmentSession()?.game;
  if (!game.devFreePlacement) field('z').value=(team()===0 ? 1 : -1)*(deploymentLine(game)+5);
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
field('step').onclick=stepPausedSolo;
const selectedScene=()=>formationScenes[field('scene').selectedIndex];
field('scene').onchange=()=>{field('scene-hint').textContent=selectedScene().hint;};
field('scene').onchange();
function runTraining(scene,setup,hitboxes=true) {
  startTraining(game=>{
    setup(game,scene);
    refresh();
    field('unit-hitboxes').checked=hitboxes;
    field('relief').checked=hitboxes;
    field('unit-hitboxes').onchange();
    field('status').textContent=scene.label+' · En pause';
    field('status').dataset.error='false';
  },scene.fitView);
  refresh();
}
field('training').onclick=()=>runTraining(selectedScene(),placeFormationScene);
const selectedRetreat=()=>retreatScenes[field('retreat-scene').selectedIndex];
field('retreat-scene').onchange=()=>{field('retreat-hint').textContent=selectedRetreat().hint;};
field('retreat-scene').onchange();
for (const [id,enabled] of [['trial-a',false],['trial-b',true]]) field(id).onclick=()=>{
  runTraining(selectedRetreat(),(game,scene)=>{
    const observe=trackTrial(game,scene.label,enabled);
    engine.setRetreatExperiment(game,enabled,observe);
    placeRetreatScene(game,scene,engine,executeOrder);
  });
};
const selectedPressure=()=>comparisons[field('pressure-scene').selectedIndex];
field('pressure-scene').onchange=()=>{
  const scene=selectedPressure();
  field('pressure-hint').textContent=scene.hint;
  for (const id of ['b','c','d']) field('pressure-'+id).hidden=Boolean(scene.charge);
  field('pressure-h').hidden=!scene.charge;
  field('pressure-note').textContent=scene.charge
    ? 'Pour charger à nouveau après la récupération, contrôler les rouges, sélectionner les cavaliers puis choisir Charge et cliquer sur un ennemi.'
    : 'Pression observée mesure les efforts sans déplacer les soldats.';
  field('pressure-hits').closest('label').hidden=Boolean(scene.charge);
  field('pressure-hits').disabled=Boolean(scene.passiveHits);
  if (scene.passiveHits) field('pressure-hits').value='deferred';
};
field('pressure-scene').onchange();
for (const [id,version] of Object.entries(versions)) field('pressure-'+id).onclick=()=>{
  const scene=selectedPressure();
  const deferred=!scene.charge && value('pressure-hits')==='deferred';
  runTraining(scene,(game,scene)=>{
    const placement=retreatScenes.includes(scene)
      ? placeRetreatScene(game,scene,engine,executeOrder)
      : placePressureScene(game,scene,engine,executeOrder,{deferred});
    if (deferred && retreatScenes.includes(scene)) for (const unit of game.units) unit.hit=100;
    const label=version+' · '+scene.label+' · Frappes '+(deferred ? 'différées' : 'actives');
    if (scene.charge) {
      trackCharge(game,label,markers,placement,engine);
      if (id==='h') {
        engine.setCollectiveRetreat(game,true);
        engine.setChargeBreakthrough(game,true);
      }
      return;
    }
    const observe=trackPressure(game,label,id,markers,placement.center?.id);
    if (id==='b') engine.setRetreatExperiment(game,true,trackTrial(game,scene.label,true));
    if (id==='c') engine.setPressureExperiment(game,true,observe);
    if (id==='d') engine.setCollectiveRetreat(game,true,observe);
  },false);
};
for (const key of Object.keys(markers)) {
  const input=field(key==='visible' ? 'pressure-markers' : 'pressure-'+key);
  input.onchange=()=>{
    markers[key]=input.checked;
    field('pressure-keys').hidden=!markers.visible;
    refresh();
  };
}
for (const tab of ['time','board']) field('pressure-unit-'+tab).onchange=event=>{
  inspectPressure(developmentSession().game,Number(event.target.value));
  refresh();
};
field('controlled').onchange=()=>{setControlledTeam(Number(choice('controlled'))); refresh();};
field('order').onchange=field('squad').onchange=refresh;
field('pause-militia').onchange=()=>setMilitiaPaused(field('pause-militia').checked);
field('time-scale').onchange=()=>{setTimeScale(Number(choice('time-scale'))); refresh();};
field('day-frozen').onchange=()=>{setDayFrozen(field('day-frozen').checked); refresh();};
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
field('unlimited').onchange=()=>{const game=developmentSession()?.game; if (game) {game.devUnlimited??=[false,false]; game.devUnlimited[team()]=field('unlimited').checked;} refresh();};
field('point-multiplier').onchange=()=>{const game=developmentSession()?.game, scale=number('point-multiplier'); if (game && Number.isFinite(scale) && scale>=.5 && scale<=5) game.devPointMultiplier=scale; refresh();};
field('passive-mode').onchange=()=>setPassiveMode(field('passive-mode').checked);
const showAllTroopsToggle=field('show-all-troops');
showAllTroopsToggle.checked=showAllTroops;
showAllTroopsToggle.onchange=()=>{setShowAllTroops(showAllTroopsToggle.checked); refresh();};
for (const id of ['west','east']) field(id+'-unlocked').onchange=()=>{
  const session=developmentSession();
  if (session) setTowerLocked(session.game,id,!field(id+'-unlocked').checked);
  refresh();
};
const overlayFields=['unit-hitboxes','squad-hitboxes','relief','shield-cover','shot-range'];
for (const id of overlayFields) field(id).onchange=()=>{
  setHitboxVisibility(...overlayFields.map(key=>field(key).checked));
};
panel.ontoggle=()=>{if (panel.open) refresh();};
for (const [id] of cavalryIndicators) field('cavalry-'+id).onchange=()=>{
  setCavalryDebug(Object.fromEntries(cavalryIndicators.map(([key])=>[key,field('cavalry-'+key).checked])));
};
setInterval(refresh,500);
refresh();
