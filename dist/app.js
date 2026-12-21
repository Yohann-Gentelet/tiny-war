import {create, step, snapshot, CASTLE_HP, castleZ, deploymentLine, troopStats, canRecruit, squadCost,
  rallyGoal, rallyWaypoint, rallySquadKey, MAX_RALLY_WAYPOINTS, sameTroopGroup, movementSquads,
  TOWER_CAPTURE_TIME, TOWER_UNLOCK_TIME, towersUnlocked, barricadePreview, mergeSelectionIssue,
  previewFormationResize, previewStagedMove, elevationReachLimit, isPreparation, matchTime, recruitmentOpen,
  splitOptions, squadActiveOrder, squadEditable, squadSize, teamView} from './game.js?v=horse-archer1';
import {SPECIALIZATIONS, specializedTroopStats} from './specializations.js?v=horse-archer1';
import {formations, isCrowdFormation, supportsFormation, supportsFormationResize} from './formations.js?v=horse-archer1';
import {DEPLOYMENT_FAILURE, executeOrder, hostOrders, previewPlayerDeployment, RULES_VERSION} from './duel-orders.js?v=player-placement1';
import {battlefield,CITY_KEEP_SETBACK} from './art.js?v=player-placement1';
import {createWeatherAudio,weatherVolumeScale} from './weather-audio.js?v=horse-archer1';
import {soldierSignal} from './soldier-signals.js?v=horse-archer1';
import {elevationRamp,impassableColor} from './elevation-palette.js?v=terrain-elevation3';
import {village, updateVillage, squadKeys, squadNames} from './village.js?v=horse-archer1';
import {connect, request} from './peer.js?v=optimization2';
import {AI_DIFFICULTIES, DEFAULT_DIFFICULTY, createOpponent} from './opponent.js?v=horse-archer1';
import {createGuestPlayback} from './guest-playback.js?v=battering-ram1';
import {createStateReceiver, createStateSender} from './state-sync.js?v=ai1';
import {castleScale,clampToBattlefield,movementMargin,MAX_TERRAIN_HEIGHT,rotateBattlefieldPoint,towerBuildingX,towerScale} from './terrain.js?v=forest-zones1';
import {createHomeVillage} from './home-village.js?v=horse-archer1';
import {hasBow,isMounted} from './troop-types.js?v=horse-archer1';
import {createVillageStore,recordVillageBattle} from './village-profile.js?v=village1';

const el = id => document.getElementById(id);
const homeRoot=el('home-village'), battleRoot=el('battle');
const villageStore=createVillageStore();
const difficultyKey='tiny-war-ai-difficulty';
let soloDifficulty=DEFAULT_DIFFICULTY;
try {
  const saved=localStorage.getItem(difficultyKey);
  if (Object.hasOwn(AI_DIFFICULTIES,saved)) soloDifficulty=saved;
} catch { /* The choice lasts for this page only. */ }
const home=createHomeVillage(homeRoot,villageStore,{
  onSolo:()=>startSolo(), onDuel:openDuel,
  onSettings:showSettings,
  difficulty:()=>soloDifficulty,
  onDifficulty:choice=>{
    soloDifficulty=choice;
    try { localStorage.setItem(difficultyKey,choice); } catch { /* Kept for this page only. */ }
  }
});
const menu = el('menu'), actions = el('actions'), board = el('board'), hint = el('hint'), waveClock=el('wave-clock');
const phaseLabel=el('phase-label');
const preparationReadyButton=el('preparation-ready'), preparationReadyCount=el('preparation-ready-count');
const readinessRequest={pending:false};
const menuStatus=el('mdesc');
const battleField=board.closest('.field'), villageField=homeRoot.querySelector('.home-scene');
const battleHeader=document.querySelector('.match-hud');
const battleBoardLabel=board.getAttribute('aria-label');
const mapControls=el('map-controls'), villagePins=el('home-buildings');
const mapClouds=el('map-clouds'), mapStatus=el('map-loading-status');
const loadingControls=[battleField,mapControls,el('tactics'),el('village')];
let mapLoading=false, mapDrawn=false, prepareMap;
const settings=el('settings'), audioSettings=el('audio-settings');
const mapSeedRow=el('settings-map'), mapSeedValue=el('settings-map-seed');
const alignCastle=el('align-castle'), alignCastleKey='tiny-war-align-castle';
const perspectiveCamera=el('perspective-camera'), perspectiveCameraKey='tiny-war-perspective-camera';
const rallyLineVisibility=el('rally-line-visibility'), rallyLineVisibilityKey='tiny-war-rally-line-visibility';
let openingViewPending=true;
const muteSound=audioSettings.querySelector('input[name="muted"]');
const volumeSliders=[...audioSettings.querySelectorAll('input[type="range"]')];
const audioSettingsKey='tiny-war-audio';
const audioSettingsVersion=2;
const zoomIn = el('zoom-in'), zoomOut = el('zoom-out'), zoomReset = el('zoom-reset');
const elevationToggle = el('show-elevation'), elevationLegend = el('elevation-legend');
const tooltip = el('troop-stats');
const squadWheel = el('squad-wheel'), rotateBarricade = el('rotate-barricade');
const splitDialog=el('split-squad'), splitForm=el('split-form'), splitCounts=el('split-counts');
const splitError=el('split-error'), splitSummary=el('split-summary'), splitCancel=el('cancel-split');
const splitConfirm=splitForm.querySelector('button[type="submit"]');
const squadMode = el('squad-mode'), squadOrders = el('squad-orders');
const postureControls=el('posture-controls'), postureSummary=el('posture-summary'), postureOrder=el('posture-order');
const postureButtons=[...postureControls.querySelectorAll('[data-posture]')];
const mergePostureDialog=el('merge-posture');
let mergePostureIds;
const castleHealth = ['blue-castle-health','red-castle-health'].map(el);
for (const bar of castleHealth) bar.setAttribute('aria-valuemax',CASTLE_HP);
const towerButtons = Object.fromEntries(['west','east'].map(id=>[id,el(id+'-tower')]));
const squadTitle = tooltip.querySelector('strong'), squadTeam = tooltip.querySelector('.troop-team');
const squadComposition = tooltip.querySelector('.squad-composition');
const statFields = tooltip.querySelectorAll('[data-stat]');
const maxZoom = 8, zoomStep = 1.25;
const squadHoverPadding = 1.25;
let gesture = null, suppressClick = false, hoverPointer = null;
let squadMotion = null;
let waypointContextMenu = false;
let turnContextMenu = false;
let spaceHeld = false;
const inviteId = new URLSearchParams(location.search).get('room');
const publicHosting = location.protocol === 'https:';
const team = inviteId ? 1 : 0;
const names = ['Blue', 'Red'];
const players=el('players');
players.textContent=names[team];
players.dataset.team=team;
const newMatch = () => create({phased:true,mapSeed:team===0 ? Math.floor(Math.random()*2**32) : undefined});
let game = create({phased:true}), send, inviteLink, disconnectReason, ended = false;
let displayedPhase;
let roomStarting=false;
let view = game;
const guestPlayback = team===1 ? createGuestPlayback() : null;
const stateSender = team===0 ? createStateSender() : null;
const stateReceiver = team===1 ? createStateReceiver() : null;
let myVote = false, theirVote = false, renderer, villageMapFailed=false;
let noteUntil = 0;
let soundUntil=Infinity;
let selected = null;
let squadSelection = null, dragPointer = null;
let aim=null, touchAim=false, boardPointerType='';
let managingSquads=false, selectedSquads=[], squadOrdersKey='';
const confirmDeploy=el('confirm-deploy');
const squadList=el('squad-list');
const mergeChoice=el('merge-choice');
const selectionBox=el('selection-box'), mergeAll=el('merge-all'), mergeField=el('merge-field');
const linkSelected=el('link-selected'), unlinkSelected=el('unlink-selected');
const fieldSquadActions=el('field-squad-actions'), linkField=el('link-field');
let ready=false, handshake, round=0, orderSerial=0, processGuestOrder=hostOrders(1,round);
const pendingOrders=new Map();
const weatherAudio=createWeatherAudio();
let previewKey, previewValue;
let opponent = null;
let soloPreparation=false, villageSolo=false;
const playing = () => Boolean(opponent || ready);
const canDeploy = () => playing() && !mapLoading && !menu.open && game.winner===null;
const canPlace = () => canDeploy() && recruitmentOpen(game);
const commandFailures = {
  deploy:DEPLOYMENT_FAILURE,
  upgrade:'That upgrade is unavailable.',
  specialize:'That specialization is unavailable.',
  redirect:'Choose a rally point on clear ground, a tower, or a castle.',
  rally:'Choose a clear rally point for your selected squads.',
  attack:'Choose a living enemy with your squads selected.',
  charge:'Choose a living enemy for the cavalry charge.',
  escort:'Choose a different friendly squad to escort.',
  group:'Choose a friendly squad outside this battalion.',
  ungroup:'This squad is already independent.',
  link:'Select at least two allied squads to link.',
  unlink:'Select one or more linked squads.',
  posture:'Choose a posture for your own squads.',
  pikes:'Choose one of your pikeman squads.',
  barricade:'Choose a clear footprint near your engineers.'
};
const squadActions = {
  charge: {label:'Charge an enemy squad', icon:'M3 16h9l-3 5L21 9h-8l3-6z'},
  escort: {label:'Escort', icon:'M12 3l7 3v5c0 4-2 7-7 10-5-3-7-6-7-10V6z M9 12l2 2 4-4'},
  plant: {label:'Plant pikes', icon:'M3 20h18 M5 17l6-10 m-4 1 4-1 1 4 M12 17l6-10 m-4 1 4-1 1 4'},
  unplant: {label:'Raise pikes', icon:'M8 20V4 M5 7l3-3 3 3 M16 20V4 M13 7l3-3 3 3'},
  barricade: {label:'Build barricade', icon:'M5 20V6l2-3 2 3v14z M15 20V6l2-3 2 3v14z M3 9h2m4 0h6m4 0h2 M3 15h2m4 0h6m4 0h2'},
  free: {label:'Free formation', shape:true, icon:'M5 5h1 M12 9h1 M19 5h1 M4 15h1 M10 19h1 M18 15h1'},
  block: {label:'Block formation', shape:true, icon:'M8 4h1 M15 4h1 M8 9h1 M15 9h1 M8 14h1 M15 14h1 M8 19h1 M15 19h1'},
  circle: {label:'Circle formation', shape:true, icon:'M12 3h1 M6 6h1 M18 6h1 M3 12h1 M21 12h1 M6 18h1 M18 18h1 M12 21h1'},
  line: {label:'Line formation', shape:true, icon:'M4 12h1 M9 12h1 M14 12h1 M19 12h1'},
  column: {label:'Column formation', shape:true, icon:'M12 4h1 M12 9h1 M12 14h1 M12 19h1'},
  skein: {label:'Skein (Wedge) formation', shape:true, icon:'M12 4h1 M8 11h1 M16 11h1 M4 18h1 M20 18h1'},
  'shield-wall': {label:'Shield Wall formation', shape:true, icon:'M3 5h18 M4 10h1 M9 10h1 M14 10h1 M19 10h1 M6 16h1 M12 16h1 M18 16h1'},
  loose: {label:'Loose formation', shape:true, icon:'M4 5h1 M12 5h1 M20 5h1 M4 17h1 M12 17h1 M20 17h1'},
  group: {label:'Link with another squad', icon:'M10 7H4v10h6 M14 7h6v10h-6 M8 12h8'},
  split: {label:'Split squad', icon:'M12 20v-6L5 7m0 5V7h5m2 7 7-7m0 5V7h-5'},
  ungroup: {label:'Unlink squad', icon:'M10 12H3m3-3-3 3 3 3 M14 12h7m-3-3 3 3-3 3'}
};
const squadButtons = Object.fromEntries(Object.entries(squadActions).map(([id,{label,icon,shape}])=>{
  const button=document.createElement('button');
  button.type='button';
  button.className=shape || id==='group' || id==='ungroup' ? 'squad-action formation' : 'squad-action';
  button.hidden=true;
  button.title=label;
  button.setAttribute('aria-label',label);
  button.onclick=()=>chooseSquadAction(id);
  const pictogram=document.createElement('canvas');
  pictogram.width=pictogram.height=48;
  pictogram.style.width=pictogram.style.height='24px';
  pictogram.setAttribute('aria-hidden','true');
  const pen=pictogram.getContext('2d');
  pen.scale(2,2);
  pen.strokeStyle='#fff4d1';
  pen.lineWidth=shape ? 2.8 : 1.8;
  pen.lineCap=pen.lineJoin='round';
  pen.stroke(new Path2D(icon));
  button.append(pictogram);
  squadWheel.append(button);
  return [id,button];
}));
const houseCards=el('houses');
const houses = village(houseCards,{
  onSelect:selectSquad,
  onDrop:(type,e)=>{dragPointer=null; deployAt(e,type);},
  onDrag:e=>{dragPointer=e;},
  onUpgrade:type=>issue('upgrade',{troop:type},squadNames[type]+' upgraded.'),
  onSpecialize:(type,role)=>issue('specialize',{troop:type,role})
});
elevationLegend.style.setProperty('--elevation-colors',elevationRamp.join(','));
elevationLegend.style.setProperty('--impassable-color',impassableColor);
el('elevation-mid').textContent = MAX_TERRAIN_HEIGHT/2;
el('elevation-max').textContent = `${MAX_TERRAIN_HEIGHT} tiles`;

function selectSquad(type) {
  if (!recruitmentOpen(game)) return;
  if (game.villages[team][type].level===0) return note('Unlock '+squadNames[type].toLowerCase()+' from the troop cards.');
  if (selected!==type) clearAim();
  managingSquads=false;
  selectedSquads=[];
  selected=type;
  cancelFieldOrder();
  noteUntil=0;
}
function deploymentHint(preview) {
  if (!playing()) return 'Open the match menu to play.';
  if (squadSelection) {
    if (squadSelection.action==='escort') return 'Choose the friendly squad to escort.';
    if (squadSelection.action==='charge') return 'Choose the enemy to charge.';
    if (squadSelection.action==='group') return 'Choose a friendly squad to link.';
    if (squadSelection.action==='barricade') return 'Choose a clear spot near your engineers.';
    return 'Choose a squad action.';
  }
  if (gesture?.moved && gesture.turn) {
    if (!gesture.resize) return 'Release right click to turn the squad.';
    const shape=preview.resize;
    if (shape?.diameter!==undefined) return `Ø ${shape.diameter.toFixed(1)} tiles · ${shape.rows} ring${shape.rows===1 ? '' : 's'} · ${shape.ok ? 'Release to resize.' : 'Formation unavailable here.'}`;
    return shape ? `${shape.columns} columns × ${shape.rows} ranks · ${shape.ok ? 'Release to resize.' : 'Formation unavailable here.'}`
      : 'Drag to resize the squad.';
  }
  if (gesture?.moved && gesture.placement) {
    return preview.positions ? 'Release to place the selected squads.' : 'Choose clear ground in the deployment area.';
  }
  if (gesture?.moved && gesture.unit && gesture.pointerType==='mouse') {
    return preview.enemy ? 'Right-click to add an attack checkpoint. Release left click to target this squad.'
      : 'Right-click to add a waypoint. Release left click to order the squad.';
  }
  if (preview.enemy) return 'Release to attack this squad.';
  if (preview.goal?.barricade!==undefined) return 'Release to attack this barricade.';
  if (preview.goal) return preview.goal.destination==='point' ? 'Release to rally here.' : 'Release to order troops to '+destinationName(preview.goal.destination)+'.';
  if (managingSquads || selectedSquads.length) {
    if (isPreparation(game)) return 'Drag new squads to place them. Shift-click or box-select to select several.';
    const allies=selectedAllies();
    if (allies.length && allies.every(id=>game.squads.find(squad=>squad.id===id)?.type==='batteringRam')) {
      return 'Click ground to rally, or click the enemy castle or barricade to attack.';
    }
    return allies.length ? 'Click ground to rally, or click an enemy to attack.'
      : 'Click a squad or drag a box around your squads.';
  }
  if (!recruitmentOpen(game)) return 'Drag a friendly squad to give an order.';
  if (!selected) return 'Select or drag a troop card to deploy.';
  if (!canRecruit(game,team,selected)) return squadNames[selected]+' need '+squadCost(selected,game.villages[team][selected])+' recruit points.';
  if (touchAim) return preview.reason ?? 'Tap Deploy squad to confirm the marked positions.';
  if (preview.positions) return isPreparation(game) ? 'Deploy here. This squad will hold position.' : 'Deploy here. Drag the squad to set a rally point.';
  return 'Choose home ground or an owned tower.';
}
function destinationName(destination) {
  return destination==='castle' ? 'the enemy castle' : 'the '+destination+' tower';
}
function note(text) {
  hint.textContent = text;
  noteUntil = performance.now() + 2200;
}
function issue(action,args={},success,selection) {
  if (!canDeploy() || selection?.pending) return false;
  const command={action,...args,...(game.phase && {phaseEndsAt:game.phaseEndsAt})};
  const signal=soldierSignal(view,team,command,weatherAudio.isSquadMoving);
  if (team===1) {
    const id=++orderSerial;
    if (selection) selection.pending=true;
    pendingOrders.set(id,{command,success,selection,signal});
    send({type:'order',id,round,...command});
    note('Waiting for the host…');
    return false;
  }
  return applyOrderResult(command,executeOrder(game,team,command),success,selection,signal);
}
preparationReadyButton.onclick=()=>{
  if (!isPreparation(game)) return;
  if (issue('preparation-ready',{ready:!game.preparationReady[team]},undefined,readinessRequest) && ready) sendState();
};
function applyOrderResult({action,troop},{ok,reason,squadId},success,selection,signal) {
  if (selection) selection.pending=false;
  if (!ok) {
    if (action==='split' && splitDialog.open && selection===squadSelection) {
      splitError.textContent=reason;
      splitError.hidden=false;
      updateSplit();
    }
    note(reason??commandFailures[action]);
    return false;
  }
  previewKey=undefined;
  if (signal) weatherAudio.orderSignal(signal);
  if (action==='deploy') clearAim();
  if (action==='upgrade' || action==='specialize') selectSquad(troop);
  if (selection && selection===squadSelection) cancelFieldOrder();
  if (!selection && squadId!==undefined && (managingSquads || selectedSquads.length) && (action==='reform' || action==='merge')) selectedSquads=[squadId];
  if (reason || success) note(reason || success);
  return true;
}
function clearAim() {
  aim=dragPointer=null;
  touchAim=false;
}
function defaultAim() {
  return {x:0,z:(deploymentLine(game)+5)*(team ? -1 : 1)};
}
function cancelFieldOrder() {
  if (!squadSelection) return;
  squadSelection=null;
  if (splitDialog.open) splitDialog.close();
  closeSquadWheel();
  hideBarricadeRotation();
}
function closeSquadWheel() {
  if (squadWheel.contains(document.activeElement)) board.focus();
  squadWheel.hidden=true;
}
function hideBarricadeRotation() {
  if (document.activeElement===rotateBarricade) board.focus();
  rotateBarricade.hidden=true;
}
function resetControls() {
  selected=dragPointer=null;
  squadMotion=null;
  clearAim();
  managingSquads=false;
  selectedSquads=[];
  pendingOrders.clear();
  closeMergePosture();
  orderSerial=0;
  processGuestOrder=hostOrders(1,round);
  endGesture();
  previewKey=previewValue=undefined;
  cancelFieldOrder();
}
function setMenuStatus(text) {
  menuStatus.hidden=!text;
  menuStatus.textContent=text;
}
function dialog(title, description='') {
  settings.close();
  closeMergePosture();
  hoverPointer = null;
  clearAim();
  endGesture();
  cancelFieldOrder();
  tooltip.hidden = true;
  el('mtitle').textContent = title;
  setMenuStatus(description);
  actions.replaceChildren();
  if (!menu.open) menu.showModal();
}
function action(label, run) {
  const b = document.createElement('button');
  b.textContent = label;
  b.onclick = async () => {
    b.disabled = true;
    try {await run();} catch (err) {disconnected(err.message);}
    finally {b.disabled = false;}
  };
  actions.append(b);
}
function showSettings() {
  const seed=battleRoot.hidden ? undefined : game.map?.seed;
  mapSeedRow.hidden=seed===undefined;
  mapSeedValue.textContent=seed ?? '';
  settings.showModal();
}
function settingsAction() {
  const button=document.createElement('button');
  button.type='button';
  button.textContent='Settings';
  button.setAttribute('aria-haspopup','dialog');
  button.onclick=showSettings;
  actions.append(button);
}
function applyAudioSettings() {
  const levels=Object.fromEntries(volumeSliders.map(slider=>{
    const percent=slider.value+'%';
    slider.previousElementSibling.value=percent;
    slider.setAttribute('aria-valuetext',percent);
    return [slider.name,slider.valueAsNumber/100];
  }));
  weatherAudio.setVolumes(levels);
  return levels;
}
function lobby() {
  dialog(inviteId ? 'Join duel' : 'Castle duel');
  if (!inviteId) {
    action('Solo battle',startSolo);
    action('Village',showVillage);
  }
  settingsAction();
  if (!window.RTCPeerConnection) {
    setMenuStatus('Multiplayer needs WebRTC.');
    return;
  }
  action(inviteId ? 'Join as red' : 'Create room',openDuel);
}
function setMapLoading(loading,animateCover=false) {
  mapLoading=loading;
  mapClouds.classList.toggle('is-loading',loading);
  mapClouds.classList.toggle('is-instant',loading && !animateCover);
  mapStatus.hidden=!loading;
  for (const control of loadingControls) control.inert=loading;
}
function mapRenderer() {
  renderer??=battlefield(board,{header:battleHeader,reserves:el('village'),weatherAudio,perspective:perspectiveCamera.checked});
  return renderer;
}
function placeCameraControls(village) {
  mapControls.hidden=true;
  mapControls.setAttribute('aria-label',village ? 'Village view' : 'Battlefield view');
  const resetLabel=village ? 'Reset village view' : 'Reset zoom';
  zoomReset.setAttribute('aria-label',resetLabel);
  zoomReset.title=resetLabel;
  if (village) homeRoot.append(mapControls);
  else if (mapControls.parentElement!==battleRoot) battleField.after(mapControls);
}
function loadMap(build) {
  const animateCover=homeRoot.hidden && mapDrawn && !document.hidden;
  releaseCameraKey();
  endGesture();
  home.close();
  if (board.parentElement!==battleField) battleField.prepend(board);
  board.setAttribute('aria-label',battleBoardLabel);
  placeCameraControls(false);
  battleRoot.hidden=false;
  setMapLoading(true,animateCover);
  const prepare=()=>{
    if (prepareMap!==prepare) return;
    clearTimeout(backgroundTimer);
    prepareMap=undefined;
    try {
      mapRenderer().setElevationVisible(elevationToggle.getAttribute('aria-pressed')==='true');
    } catch {
      disconnected('Open this game in a browser with WebGL enabled.');
      return;
    }
    try {build?.();} catch (error) {disconnected(error.message);}
  };
  prepareMap=prepare;
  const transitions=animateCover ? mapClouds.firstElementChild.getAnimations() : [];
  const coverTime=Math.max(0,...transitions.map(animation=>animation.effect.getComputedTiming().endTime));
  // Keep the current map until the reverse transition has covered it.
  if (transitions.length) Promise.allSettled(transitions.map(animation=>animation.finished)).then(prepare);
  else requestAnimationFrame(()=>requestAnimationFrame(prepare));
  // A host must still be able to load when backgrounded mid-transition.
  const backgroundTimer=setTimeout(prepare,coverTime+120);
}
function startSolo(onStart) {
  if (roomStarting) return openDuel();
  loadMap(()=>{
    reset();
    villageSolo=!onStart;
    soloPreparation=villageSolo && villageStore.profile.supplies;
    if (soloPreparation) {
      const house=game.villages[0].archer;
      house.stock.unshift({count:squadSize('archer',house.level),trainedAt:game.time});
    }
    opponent = createOpponent(1,{difficulty:soloDifficulty});
    onStart?.();
  });
  menu.close();
}
function showVillage() {
  opponent=null;
  weatherAudio.setActive(false);
  weatherAudio.reset();
  menu.close();
  settings.close();
  releaseCameraKey();
  endGesture();
  battleRoot.hidden=true;
  villageField.prepend(board);
  board.setAttribute('aria-label','Village map. Scroll to zoom. Hold Space and left-drag to pan or right-drag to rotate and tilt. Middle-drag or drag with a finger to pan when zoomed in.');
  placeCameraControls(true);
  renderer?.setElevationVisible(false);
  home.open();
}
async function openDuel() {
  if (send) {
    dialog('Checking version…');
    action('Cancel',()=>location.assign(location.pathname));
    return;
  }
  if (inviteLink) return invite();
  if (roomStarting) {
    dialog('Connecting…');
    action('Cancel',()=>location.assign(location.pathname));
    return;
  }
  roomStarting=true;
  try { await start(); }
  catch (error) { disconnected(error.message); }
}
function invite() {
  dialog('Duel invite', publicHosting ? 'Share the link. Keep this tab open.' : 'Share on your local network. Keep this tab open.');
  const field = document.createElement('input');
  field.readOnly = true;
  field.setAttribute('aria-label', 'Room invite');
  field.value = inviteLink;
  actions.append(field);
  action('Copy invite', async () => {
    field.select();
    try {
      if (navigator.clipboard) await navigator.clipboard.writeText(inviteLink);
      else if (!document.execCommand('copy')) throw Error();
      setMenuStatus('Copied. Waiting for opponent…');
    } catch {setMenuStatus('Copy the selected link.');}
  });
  action('Cancel',()=>location.assign(location.pathname));
}
async function start() {
  dialog('Connecting…');
  action('Cancel',()=>location.assign(location.pathname));
  function showInvite(id, address) {
    const link = new URL(location.href);
    if (['localhost','127.0.0.1','[::1]'].includes(link.hostname) && address) link.hostname = address;
    link.search = new URLSearchParams({room:id});
    inviteLink = link.href;
    invite();
  }
  function connected(write) {
    send = write;
    dialog('Checking version…');
    action('Cancel',()=>location.assign(location.pathname));
    handshake=setTimeout(()=>{if (!ready) versionMismatch();},5000);
    send({type:'hello',version:RULES_VERSION,phased:Boolean(game.phase)});
  }
  if (publicHosting) {
    const {publicRoom} = await import('./public-room.js?v=rooms1');
    publicRoom(inviteId, showInvite, connected, receive, disconnected);
    return;
  }
  const room = await request(inviteId ? 'join?room=' + encodeURIComponent(inviteId) : 'create', 'POST');
  if (team === 0) showInvite(room.id, room.address);
  await connect(room, connected, receive, disconnected);
}
function disconnected(reason) {
  roomStarting=false;
  prepareMap=undefined;
  setMapLoading(false);
  send = null;
  ready=false;
  clearTimeout(handshake);
  inviteLink = null;
  disconnectReason = reason;
  dialog('Duel unavailable', reason);
  action('Village', () => location.assign(location.pathname));
}
function versionMismatch() {
  disconnected('Both players need the same Tiny War version. Refresh and use a new invite.');
}
function reset() {
  openingViewPending=true;
  view = game = newMatch();
  displayedPhase=game.phase;
  readinessRequest.pending=false;
  villageSolo=soloPreparation=false;
  settings.close();
  weatherAudio.reset();
  soundUntil=Infinity;
  stateSender?.reset();
  stateReceiver?.reset();
  guestPlayback?.reset();
  resetControls();
  noteUntil = 0;
  ended = myVote = theirVote = false;
}
function restartDuel() {
  round++;
  loadMap(()=>{
    reset();
    sendState();
  });
  menu.close();
  send({type:'restart',round});
}
function rematch() {
  if (team === 0 && myVote && theirVote) restartDuel();
}
function result() {
  const firstResult=!ended;
  ended = true;
  if (firstResult && (!opponent || villageSolo)) {
    const outcome=game.winner===2 ? 'draw' : game.winner===team ? 'victory' : 'defeat';
    villageStore.update(profile=>recordVillageBattle(profile,outcome,{solo:villageSolo,prepared:soloPreparation}));
  }
  if (opponent) {
    const level=AI_DIFFICULTIES[opponent.difficulty]?.label;
    dialog(game.winner === 2 ? 'Draw' : game.winner === 0 ? 'Victory' : 'Defeat',
      [level && `${level} opponent`, villageSolo && '+1 service mark'].filter(Boolean).join(' · '));
    action('Rematch', startSolo);
    action('Village',showVillage);
    return;
  }
  dialog(game.winner === 2 ? 'Draw' : names[game.winner] + ' wins',
    myVote ? 'Awaiting rematch…' : theirVote ? 'Rematch requested.' : '');
  if (!myVote) action('Rematch', () => {
    myVote = true;
    send({type:'rematch',round});
    result();
    rematch();
  });
  action('Village', () => location.assign(location.pathname));
}
function receive(msg) {
  if (!send || !msg || typeof msg!=='object') return;
  if (msg.type==='hello') {
    if (msg.version!==RULES_VERSION || msg.phased!==Boolean(game.phase)) return versionMismatch();
    if (!ready) {
      ready=true;
      clearTimeout(handshake);
      if (team===0) loadMap(reset);
      else loadMap();
      settings.close();
      menu.close();
    }
    return;
  }
  if (!ready) {
    if (msg.type==='state' || msg.type==='state-delta') versionMismatch();
    return;
  }
  if (team===0 && msg.type==='order') {
    const reply=processGuestOrder(game,msg);
    if (reply) {
      if (reply.ok) sendState();
      send(reply);
    }
  }
  if (team===1 && (msg.type==='state' || msg.type==='state-delta') && msg.round===round) {
    if (msg.type==='state' && (!Array.isArray(msg.game?.towers) || !Array.isArray(msg.game?.squads)
      || !Array.isArray(msg.game?.recruitPoints) || !Array.isArray(msg.game?.units))) return versionMismatch();
    const state=stateReceiver.update(msg);
    if (state) {
      game=state;
      guestPlayback.push(game);
    }
  }
  if (team===1 && msg.type==='order-result' && msg.round===round && pendingOrders.has(msg.id)) {
    const {command,success,selection,signal}=pendingOrders.get(msg.id);
    pendingOrders.delete(msg.id);
    applyOrderResult(command,msg,success,selection,signal);
  }
  if (team===1 && msg.type==='restart' && msg.round===round+1) {
    round=msg.round;
    loadMap();
    reset();
    menu.close();
  }
  if (msg.type==='rematch' && msg.round===round && game.winner!==null) {
    theirVote = true;
    result();
    rematch();
  }
}
function sendState() {
  // The guest plays red and receives only what red sees.
  send(stateSender.update(round,snapshot(game,1)));
}
function pointAt(e) {
  return document.elementFromPoint(e.clientX,e.clientY)===board ? renderer.point(e) : null;
}
function deploymentAt(point) {
  const tower=game.towers.find(tower=>Math.hypot(point.x-tower.x,point.z-tower.z)<=tower.spawnRadius);
  return tower ? {x:tower.x,z:tower.z,spawn:tower.id} : {x:point.x,z:point.z,spawn:'home'};
}
function previewAt(point,type) {
  const {x,z,spawn}=point;
  const house=game.villages[team][type];
  const tower=game.towers.find(tower=>tower.id===spawn);
  const ready=tower && towersUnlocked(game) && tower.readyAt<=matchTime(game)+1e-8;
  const key=[game.time,game.phase,game.serial,game.units.length,game.recruitPoints[team],house.stock.length,
    house.level,house.specialization,ready,x,z,type,spawn].join('|');
  if (key!==previewKey) {
    previewKey=key;
    previewValue=previewPlayerDeployment(game,team,{x,z,spawn,troop:type});
  }
  return previewValue;
}
function deployAt(e,type=selected,tower) {
  if (!canPlace() || managingSquads) return;
  if (!type) return note('Select a troop to deploy.');
  const point=tower ?? pointAt(e);
  if (!point) return;
  const house=game.villages[team][type];
  if (!house.level) return note('Unlock '+squadNames[type].toLowerCase()+' from the troop cards.');
  if (!canRecruit(game,team,type)) return note(squadNames[type]+' need '+squadCost(type,house)+' recruit points.');
  const placement=deploymentAt(point);
  if (placement.spawn!=='home') {
    const station=game.towers.find(tower=>tower.id===placement.spawn);
    if (!towersUnlocked(game)) return note('Towers unlock at '+formatTime(TOWER_UNLOCK_TIME)+'.');
    if (station.owner!==team) return note('Capture this tower before deploying here.');
    if (station.contested) return note('Clear the contested tower to deploy here.');
    if (station.readyAt>matchTime(game)+1e-8) return note('This tower is on cooldown.');
  }
  if (!previewAt(placement,type)) return note(commandFailures.deploy);
  issue('deploy',{...placement,troop:type},'Squad holding position.');
}
function pickTroop(e,troops=view.units,padding=0) {
  const bounds=board.getBoundingClientRect();
  if (e.clientX<bounds.left || e.clientX>=bounds.right || e.clientY<bounds.top || e.clientY>=bounds.bottom) return;
  const visible=renderer.troopAt(e,bounds,troops,padding);
  return visible && (view===game ? visible : game.units.find(unit=>unit.id===visible.id));
}
function friendlySquadAt(e,padding=0,editableOnly=true) {
  const unit=pickTroop(e,view.units,padding);
  return unit?.team===team && unit.hp>0 && !unit.militia && Number.isSafeInteger(unit.squad)
    && (!editableOnly || !isPreparation(game) || unit.staged) ? unit : null;
}
function openSquadWheel(unit) {
  cancelFieldOrder();
  clearAim();
  if (isPreparation(game)) selected=null;
  else selectedSquads=[];
  squadSelection={unit,action:null,orientation:'x'};
  noteUntil=0;
}
function updateSquadWheel(squad,record) {
  if (!squadSelection || squadSelection.action) return;
  const anchor=squad.find(unit=>unit.id===squadSelection.unit.id) ?? squad[0];
  const visible=view===game ? squad : view.units.filter(unit=>unit.team===team && unit.squad===anchor.squad);
  if (!visible.length) return;
  const center=visible.reduce((point,unit)=>({x:point.x+unit.x,z:point.z+unit.z}),{x:0,z:0});
  const visibleAnchor=visible.find(unit=>unit.id===anchor.id) ?? visible[0];
  const point=renderer.project(center.x/visible.length,center.z/visible.length,.8)
    ?? renderer.project(visibleAnchor.x,visibleAnchor.z,.8);
  if (!point) return cancelFieldOrder();
  const options=[];
  if (!isPreparation(game)) {
    if (anchor.role==='shieldbearer') options.push('escort');
    if (anchor.role==='pikeman') options.push(anchor.planting ? 'unplant' : 'plant');
    if (squad.some(unit=>unit.role==='engineer' && unit.engineerReady)) options.push('barricade');
  }
  const hasShields=squad.some(unit=>unit.role==='shieldbearer');
  options.push(...Object.keys(formations).filter(id=>supportsFormation(record.type,id,hasShields)));
  const linked=movementSquads(game,team,record.id);
  if (!isPreparation(game) && record.type==='cavalry' && !linked.length && !record.engaged && !record.reforming && !record.chargePhase && !game.passiveCombat) options.push('charge');
  if (game.squads.some(other=>other.team===team && squadEditable(game,other) && other.id!==record.id && !linked.includes(other.id))) options.push('group');
  if (linked.length>1) options.push('ungroup');
  if (record.ids.length>1 && splitOptions(game,team,record.id).reduce((sum,{count})=>sum+count,0)>1) options.push('split');
  const radius=options.length<=1 ? 42 : Math.max(42,Math.ceil(52/(2*Math.sin(Math.PI/options.length))));
  const xMargin=Math.min(radius+28,board.clientWidth/2), yMargin=Math.min(radius+28,board.clientHeight/2);
  squadWheel.style.left=Math.max(xMargin,Math.min(point.x,board.clientWidth-xMargin))+'px';
  squadWheel.style.top=Math.max(yMargin,Math.min(point.y,board.clientHeight-yMargin))+'px';
  squadWheel.style.setProperty('--wheel-radius',radius+'px');
  for (const [id,button] of Object.entries(squadButtons)) {
    setHidden(button,!options.includes(id));
    button.disabled=Boolean(squadSelection.pending);
    if (squadActions[id].shape) button.setAttribute('aria-pressed',String(record.formation===id));
  }
  for (const [i,id] of options.entries()) {
    const angle=2*Math.PI*i/options.length;
    squadButtons[id].style.left=radius*Math.sin(angle)+'px';
    squadButtons[id].style.top=-radius*Math.cos(angle)+'px';
  }
  squadWheel.hidden=false;
}
function chooseSquadAction(action) {
  if (!canDeploy() || !squadSelection || squadSelection.action || squadButtons[action].hidden) return;
  noteUntil=0;
  if (action==='split') return openSplit(squadSelection.unit.squad);
  const squad=squadSelection.unit.squad;
  if (squadActions[action].shape) {
    const record=game.squads.find(group=>group.id===squad);
    if (record?.formation===action) return cancelFieldOrder();
    issue('reform',{squad,formation:action},'Formation order accepted.',squadSelection);
    return;
  }
  if (action==='ungroup') {
    issue('ungroup',{squad},'Squad unlinked.',squadSelection);
    return;
  }
  if (action==='plant' || action==='unplant') {
    issue('pikes',{squad,planted:action==='plant'},undefined,squadSelection);
    return;
  }
  squadSelection.action=action;
  closeSquadWheel();
  rotateBarricade.hidden=action!=='barricade';
}
function rotatePlacement() {
  if (squadSelection?.action!=='barricade') return;
  squadSelection.orientation=squadSelection.orientation==='x' ? 'z' : 'x';
}
rotateBarricade.onclick=rotatePlacement;

function openSplit(id) {
  const options=splitOptions(game,team,id);
  if (options.reduce((sum,{count})=>sum+count,0)<2) return;
  splitCounts.replaceChildren(...options.map(({key,type,role,count},index)=>{
    const label=document.createElement('label');
    label.className='audio-level';
    label.textContent=troopRoleName(type,role);
    const output=document.createElement('output');
    output.setAttribute('aria-hidden','true');
    const input=document.createElement('input');
    Object.assign(input,{type:'range',name:key,min:0,max:count,step:1,value:index===0 ? 1 : 0});
    label.append(output,input);
    return label;
  }));
  splitError.hidden=true;
  squadSelection.action='split';
  closeSquadWheel();
  updateSplit();
  splitDialog.showModal();
}

function updateSplit() {
  const inputs=[...splitCounts.querySelectorAll('input')];
  const options=new Map(splitOptions(game,team,squadSelection?.unit.squad).map(({key,count})=>[key,count]));
  const size=[...options.values()].reduce((sum,count)=>sum+count,0);
  const pending=Boolean(squadSelection?.pending);
  let total=inputs.reduce((sum,input)=>sum+Math.min(input.valueAsNumber,options.get(input.name)??0),0);
  for (const input of inputs) {
    const available=options.get(input.name)??0;
    const chosen=Math.min(input.valueAsNumber,available);
    const max=Math.max(0,Math.min(available,size-1-(total-chosen)));
    input.disabled=pending;
    if (input.max!==String(max)) input.max=max;
    total+=input.valueAsNumber-chosen;
    const count=`${input.value} / ${available}`;
    const output=input.previousElementSibling;
    if (output.value!==count) output.value=count;
    if (input.getAttribute('aria-valuetext')!==count) input.setAttribute('aria-valuetext',count);
  }
  const valid=total>0 && total<size;
  const summary=valid ? `${total} detached · ${size-total} remaining` : 'Leave at least one troop in each squad.';
  if (splitSummary.textContent!==summary) splitSummary.textContent=summary;
  splitConfirm.disabled=pending || !valid;
  splitCancel.disabled=pending;
  return valid && !pending
    ? Object.fromEntries(inputs.filter(input=>input.valueAsNumber>0).map(input=>[input.name,input.valueAsNumber]))
    : null;
}

splitForm.oninput=()=>{splitError.hidden=true;updateSplit();};
splitForm.onsubmit=event=>{
  event.preventDefault();
  const counts=updateSplit();
  if (!counts || !squadSelection) return;
  splitError.hidden=true;
  issue('split',{squad:squadSelection.unit.squad,counts},'Squad split.',squadSelection);
  if (splitDialog.open) updateSplit();
};
splitCancel.onclick=cancelFieldOrder;
splitDialog.oncancel=event=>{
  event.preventDefault();
  if (!squadSelection?.pending) cancelFieldOrder();
};

function rallyAt(e,checkpoint=false) {
  const point=pointAt(e);
  if (!point) return {};
  const enemy=pickTroop(e,view.units.filter(unit=>unit.team!==team),squadHoverPadding);
  const target=enemy && rallySquadKey(enemy);
  const goal=checkpoint ? rallyWaypoint(game,point.x,point.z,team,target)
    : rallyGoal(game,team,point.x,point.z,target);
  return {point,enemy,goal};
}
function moveSquad(unit,e,waypoints,reposition) {
  const {goal,point}=rallyAt(e);
  if (!goal) return note(commandFailures.redirect);
  if (reposition && (goal.target || goal.destination==='castle' || goal.barricade!==undefined || waypoints.some(point=>point.target))) {
    return note('Choose ground to reposition a linked squad.');
  }
  issue('redirect',{unit:unit.id,squad:unit.squad,wave:unit.wave,x:point.x,z:point.z,waypoints,target:goal.target,reposition},
    reposition ? 'Squad repositioning within its battalion.' : waypoints.length ? 'Rally route set.' : goal.target ? 'Attack order issued.' : goal.destination==='point' ? 'Rally point set.'
      : 'Troops ordered to '+destinationName(goal.destination)+'.');
}
function stagedDragAt(event) {
  const point=event && pointAt(event), placement=gesture.placement;
  if (!point) return {};
  const dx=point.x-placement.start.x, dz=point.z-placement.start.z;
  return {point,squads:placement.squads,dx,dz};
}
function fieldClick(e) {
  if (!canDeploy()) return;
  if (squadSelection) {
    const {action,unit,orientation,pending}=squadSelection;
    if (pending) return;
    if (!action) return cancelFieldOrder();
    const point=pointAt(e);
    if (!point) return;
    const squad=unit.squad;
    if (action==='charge') {
      const enemy=pickTroop(e,view.units.filter(other=>other.team!==team),squadHoverPadding);
      if (!enemy) return note(commandFailures.charge);
      issue('charge',{squad,target:enemy.id},'Cavalry charge ordered.',squadSelection);
    } else if (action==='escort' || action==='group') {
      const target=friendlySquadAt(e);
      if (!target || target.squad===squad || (action==='group' && movementSquads(game,team,squad).includes(target.squad))) {
        return note(commandFailures[action]);
      }
      const success=action==='group' ? 'Drag any linked squad to move the battalion.' : undefined;
      issue(action,{squad,target:target.squad},success,squadSelection);
    } else if (action==='barricade') {
      const {x,z}=point;
      if (!barricadePreview(game,team,squad,x,z,orientation).legal) return note(commandFailures.barricade);
      issue('barricade',{squad,x,z,orientation},undefined,squadSelection);
    }
    return;
  }
  if (e.shiftKey) {
    const unit=friendlySquadAt(e,0,false);
    if (!unit) return;
    const own=selectedOwned();
    selectedSquads=own.includes(unit.squad) ? own.filter(id=>id!==unit.squad) : [...own,unit.squad];
    selected=null;
    clearAim();
    noteUntil=0;
    return;
  }
  if (isPreparation(game)) {
    const unit=friendlySquadAt(e,0,false);
    if (unit) {
      if (!selectedSquads.includes(unit.squad)) selectedSquads=[unit.squad];
      selected=null;
      clearAim();
      noteUntil=0;
    } else if (selected) {
      deployClick(e);
    } else {
      selectedSquads=[];
    }
    return;
  }
  if (managingSquads || selectedSquads.length) {
    const unit=pickTroop(e);
    const own=selectedAllies();
    if (unit?.team===team && unit.squad!==undefined) {
      selectedSquads=[unit.squad];
    } else if (own.length && unit?.team!==undefined && unit.team!==team) {
      issue('attack',{squads:own,target:unit.id},'Attack order issued.');
    } else if (own.length && !unit) {
      const point=pointAt(e);
      if (point) issue('rally',{squads:own,x:point.x,z:point.z},'Rally order issued.');
    } else {
      selectedSquads=unit?.squad===undefined ? [] : [unit.squad];
    }
    return;
  }
  const unit=friendlySquadAt(e);
  if (unit) {
    selectedSquads=[unit.squad];
    selected=null;
    clearAim();
    noteUntil=0;
    return;
  }
  if (canPlace()) deployClick(e);
}
function deployClick(e) {
  if ((e.pointerType || boardPointerType)==='touch' && selected) {
    aim=pointAt(e);
    touchAim=Boolean(aim);
    noteUntil=0;
    return;
  }
  deployAt(e);
}
function groupHighlight(unit) {
  return {troopGroup:unit,movementSquads:new Set(movementSquads(game,team,unit.squad))};
}
function fieldPreview() {
  if (!renderer || !canDeploy()) return {};
  if (gesture?.moved && gesture.box) return {};
  if (gesture?.moved && gesture.turn) {
    if (gesture.resize) {
      const resize=resizePreview(gesture.pointer);
      return {fieldSquad:gesture.unit.squad,resize,positions:resize?.positions};
    }
    const {unit,pointer}=gesture, direction=pointer && turnDirection(pointer);
    const units=view.units.filter(member=>member.squad===unit.squad);
    if (!direction || !units.length) return {fieldSquad:unit.squad};
    const center=units.reduce((point,member)=>({x:point.x+member.x/units.length,z:point.z+member.z/units.length}),{x:0,z:0});
    return {fieldSquad:unit.squad,turn:{...center,...direction}};
  }
  if (gesture?.moved && gesture.unit) {
    const {unit,pointer,waypoints,reposition}=gesture;
    const living=view.units.find(other=>other.id===unit.id) ?? view.units.find(other=>sameTroopGroup(other,unit));
    const highlight=reposition ? {troopGroup:living??unit} : groupHighlight(living??unit);
    if (gesture.placement) {
      const {point,squads,dx,dz}=stagedDragAt(pointer);
      const positions=point && previewStagedMove(game,team,squads,dx,dz);
      return {...highlight,positions,blocked:positions ? null : point};
    }
    const {point,enemy,goal}=pointer ? rallyAt(pointer) : {};
    const route=living ? [living,...waypoints] : [];
    if (goal) route.push(goal);
    return {...highlight,positions:waypoints,route,goal,enemy,blocked:goal ? null : point};
  }
  const hover=dragPointer??hoverPointer;
  const hoverPoint=hover && pointAt(hover);
  if (squadSelection) {
    const {unit,action,orientation}=squadSelection;
    const highlight={fieldSquad:unit.squad};
    if (action==='barricade' && hoverPoint) {
      return {...highlight,barricade:barricadePreview(game,team,unit.squad,hoverPoint.x,hoverPoint.z,orientation)};
    }
    return highlight;
  }
  const hovered=hoverPointer && pickTroop(hoverPointer,view.units,squadHoverPadding);
  const hoveredSquad=hovered?.team===team && hovered.hp>0 ? hovered : null;
  const readyToDeploy=selected && canRecruit(game,team,selected);
  if (managingSquads || !readyToDeploy) return {hoveredSquad};
  const point=aim??hoverPoint??(document.activeElement===board ? defaultAim() : null);
  if (!point) return {hoveredSquad};
  const formation=previewAt(deploymentAt(point),selected);
  return formation ? {...formation,hoveredSquad}
    : {blocked:point,hoveredSquad,reason:commandFailures.deploy};
}
for (const [id,button] of Object.entries(towerButtons)) {
  button.onclick=e=>{
    const tower=game.towers.find(tower=>tower.id===id);
    if (e.pointerType==='touch' && selected && !managingSquads) {
      aim=tower;
      touchAim=true;
    } else deployAt(e,selected,tower);
  };
}
function updateDeployment(preview) {
  const visible=Boolean(selected && canPlace() && !managingSquads && !squadSelection);
  setHidden(confirmDeploy,!(visible && touchAim));
  confirmDeploy.disabled=!preview.positions;
}
confirmDeploy.onclick=()=>deployAt(null,selected,aim);

function squadLabel(squad) {
  return `${names[squad.team]} · ${squadNames[squad.type]} #${squad.id} · ${formations[squad.formation].label} · ${squad.ids.length}`;
}
const postureLabels={hold:'Hold',engage:'Engage',assault:'Assault'};
const postureOf=squad=>squad.posture??'hold';
const activeOrderLabels={attack:'Attack',focus:'Attack',rally:'Rally',march:'Attack castle',tower:'Capture tower',
  charge:'Charge',escort:'Escort',merge:'Merge',reform:'Formation',react:'Engaging threat',return:'Returning to position',
  turn:'Turn',waiting:'None',guard:'None',hold:'None'};

function updatePostureControls(selection) {
  const ids=selectedOwned();
  const visible=Boolean(ids.length && ids.length===selection.length && !squadSelection && playing());
  setHidden(postureControls,!visible);
  if (!visible) return;
  const records=game.squads.filter(squad=>ids.includes(squad.id));
  const postures=new Set(records.map(postureOf));
  const current=postures.size===1 ? postures.values().next().value : null;
  const pending=[...pendingOrders.values()].some(entry=>entry.command.action==='posture');
  setLabel(postureSummary,`Posture · ${current ? postureLabels[current] : 'Mixed'}`);
  const orders=new Set(records.map(squad=>{
    const active=squad.chargePhase ? 'charge' : squadActiveOrder(game,squad.id);
    return activeOrderLabels[active]??'None';
  }));
  setLabel(postureOrder,`Order: ${orders.size===1 ? orders.values().next().value : 'Mixed'}`);
  for (const button of postureButtons) {
    const pressed=String(button.dataset.posture===current);
    if (button.getAttribute('aria-pressed')!==pressed) button.setAttribute('aria-pressed',pressed);
    button.disabled=!canDeploy() || pending;
  }
}
for (const button of postureButtons) button.onclick=()=>{
  const squads=selectedOwned(), posture=button.dataset.posture;
  if (squads.length) issue('posture',{squads,posture},`Posture set to ${postureLabels[posture]}.`);
};

function closeMergePosture() {
  mergePostureIds=undefined;
  if (mergePostureDialog.open) mergePostureDialog.close();
}

function requestMerge(ids) {
  const groups=ids.map(id=>game.squads.find(group=>group.id===id && group.team===team));
  if (!canDeploy() || groups.some(group=>!group)) return;
  const issueReason=mergeSelectionIssue(game,team,groups);
  if (issueReason) return note(issueReason);
  if (new Set(groups.map(postureOf)).size===1) {
    return issue('merge',{squads:ids},'Squads merged.');
  }
  mergePostureIds=ids;
  mergePostureDialog.showModal();
}
mergePostureDialog.onclose=()=>{mergePostureIds=undefined;};
for (const button of mergePostureDialog.querySelectorAll('[data-posture]')) button.onclick=()=>{
  const squads=mergePostureIds, posture=button.dataset.posture;
  closeMergePosture();
  if (squads) issue('merge',{squads,posture},'Squads merged.');
};
function setOptions(select,options,placeholder,value=select.value) {
  const prompt=new Option(placeholder,'');
  prompt.disabled=true;
  select.replaceChildren(prompt,...options.map(([id,label])=>new Option(label,id)));
  select.value=options.some(([id])=>String(id)===String(value)) ? value : '';
}
function selectedAllies() {
  const own=new Set(game.squads.filter(squad=>squad.team===team && squadEditable(game,squad)).map(squad=>squad.id));
  return selectedSquads.filter(id=>own.has(id));
}
function selectedOwned() {
  const own=new Set(game.squads.filter(squad=>squad.team===team).map(squad=>squad.id));
  return selectedSquads.filter(id=>own.has(id));
}

function updateSquadOrders() {
  setHidden(squadOrders,!managingSquads);
  if (!managingSquads && !selectedSquads.length) return [];
  // Enemy squads appear only while their team is seen.
  const byId=new Map(view.squads.map(squad=>[squad.id,squad]));
  selectedSquads=selectedSquads.filter(id=>byId.has(id));
  const selection=selectedSquads.map(id=>byId.get(id));
  const allEditable=selection.every(group=>group.team===team && squadEditable(game,group));
  const linked=allEditable ? selection.map(group=>movementSquads(game,team,group.id)) : [];
  const sameBattalion=Boolean(linked[0]?.length && selection.every(group=>linked[0].includes(group.id)));
  const enabled=canDeploy();
  setHidden(mergeAll,selection.length<2);
  mergeAll.disabled=!enabled || Boolean(mergeSelectionIssue(game,team,selection));
  setHidden(linkSelected,!allEditable || selection.length<2 || sameBattalion);
  setHidden(unlinkSelected,!linked.some(ids=>ids.length));
  linkSelected.disabled=unlinkSelected.disabled=!enabled;
  if (!managingSquads) return selection;
  const squad=selection.length===1 ? selection[0] : null;
  const own=squad?.team===team && squadEditable(game,squad);
  const matches=own ? game.squads.filter(group=>!mergeSelectionIssue(game,team,[squad,group])).map(group=>group.id) : [];
  const list=view.squads.filter(group=>group.team===team || squadEditable(game,group)).map(group=>[group.id,squadLabel(group)]);
  const chargeLabels={preparing:'Preparing charge',accelerating:'Building momentum',charging:'Charging',
    melee:'Charge impact · In combat',recovering:'Recovering from charge'};
  const state=squad && (chargeLabels[squad.chargePhase]??(squad.engaged ? 'In combat' : squad.reforming ? 'Regrouping'
    : isCrowdFormation(squad.formation) ? 'Independent movement' : squad.cohesive ? 'In formation' : 'Disorganized'));
  const key=JSON.stringify([list,selectedSquads,state,matches,squad?.cohesive,squad?.reforming,linked]);
  if (key!==squadOrdersKey) {
    squadOrdersKey=key;
    setOptions(squadList,list,'Select a squad',squad?.id??'');
    let detail=state??'';
    if (selection.length>1) detail=`${selection.length} selected`;
    if (sameBattalion) detail+=` · Battalion ×${linked[0].length}`;
    if (squad?.formation==='block') {
      detail+=' · 88% march speed';
      if (squad.cohesive && !squad.reforming && squad.ids.length>=3) detail+=' · Melee protection in rank';
    }
    el('squad-details').textContent=detail;
    el('squad-actions').hidden=!own;
    if (own) setOptions(mergeChoice,list.filter(([id])=>matches.includes(id)),'No compatible squad');
  }
  el('merge').disabled=!enabled || !own || !mergeChoice.value;
  return selection;
}
function toggleSquadMode() {
  if (!canDeploy()) return;
  managingSquads=!managingSquads;
  selected=null;
  clearAim();
  suppressClick=Boolean(gesture);
  endGesture();
  cancelFieldOrder();
  noteUntil=0;
}
squadMode.onclick=toggleSquadMode;
squadList.onchange=()=>{selectedSquads=[Number(squadList.value)];};
el('merge').onclick=()=>requestMerge([selectedSquads[0],Number(mergeChoice.value)]);
mergeAll.onclick=()=>requestMerge(selectedAllies());
linkSelected.onclick=()=>issue('link',{squads:selectedAllies()},'Squads linked. Drag one to move them together.');
unlinkSelected.onclick=()=>issue('unlink',{squads:selectedAllies()},'Selected squads unlinked.');
mergeField.onclick=mergeAll.onclick;
linkField.onclick=linkSelected.onclick;

function updateFieldSquadActions(selection) {
  const canMerge=selection.length>1 && !mergeAll.disabled;
  const canLink=selection.length>1 && !linkSelected.hidden && !linkSelected.disabled;
  if (!renderer || !selectionBox.hidden || squadSelection || (!canMerge && !canLink)) {
    setHidden(fieldSquadActions,true);
    return;
  }
  const ids=new Set(selection.map(squad=>squad.id));
  const points=view.units.filter(unit=>ids.has(unit.squad))
    .map(unit=>renderer.project(unit.x,unit.z,isMounted(unit.type) ? .95 : .8)).filter(Boolean);
  if (!points.length) {
    setHidden(fieldSquadActions,true);
    return;
  }
  const xs=points.map(point=>point.x);
  const x=(Math.min(...xs)+Math.max(...xs))/2;
  const y=Math.min(...points.map(point=>point.y));
  const margin=canMerge && canLink ? 72 : 36;
  fieldSquadActions.style.left=Math.max(margin,Math.min(x,board.clientWidth-margin))+'px';
  fieldSquadActions.style.top=Math.max(44,y-8)+'px';
  setHidden(mergeField,!canMerge);
  setHidden(linkField,!canLink);
  fieldSquadActions.hidden=false;
}

function trackHover(e) {
  if (!e.isPrimary || e.pointerType==='touch') return;
  hoverPointer=e.buttons ? null : {clientX:e.clientX,clientY:e.clientY};
  if (e.type==='pointermove' && !e.buttons && !touchAim) aim=null;
}
function measureSquadSpeed(key,members) {
  const previous=squadMotion?.key===key && squadMotion.time<=view.time ? squadMotion : null;
  const elapsed=previous ? view.time-previous.time : 0;
  if (previous && elapsed<.1-1e-8) return previous.speed;

  const positions=new Map();
  let dx=0, dz=0, count=0;
  // Match survivors by ID so a casualty doesn't shift the measured center.
  for (const {id,x,z} of members) {
    positions.set(id,{x,z});
    const start=previous?.positions.get(id);
    if (!start) continue;
    dx+=x-start.x;
    dz+=z-start.z;
    count++;
  }
  const speed=count ? Math.hypot(dx,dz)/(count*elapsed) : null;
  squadMotion={key,time:view.time,positions,speed};
  return speed;
}
function troopRoleName(type,role) {
  return role==='engineer' ? 'Engineers' : SPECIALIZATIONS[type]?.[role]?.name ?? squadNames[type];
}
function updateSquadTooltip() {
  if (!hoverPointer || menu.open || squadSelection || !view.units.length) {
    setHidden(tooltip,true);
    squadMotion=null;
    return;
  }
  const bounds=board.getBoundingClientRect();
  const x=hoverPointer.clientX-bounds.left, y=hoverPointer.clientY-bounds.top;
  const hovered=x>=0 && y>=0 && x<bounds.width && y<bounds.height
    ? renderer.troopAt(hoverPointer,bounds,view.units) : null;
  setHidden(tooltip,!(hovered?.hp>0));
  if (tooltip.hidden) {
    squadMotion=null;
    return;
  }

  const members=view.units.filter(unit=>unit.hp>0 && sameTroopGroup(hovered,unit));
  const type=hovered.type??'soldier', isArcher=hasBow(type), showsRange=isArcher || type==='catapult' || type==='batteringRam';
  const squad=view.squads.find(squad=>squad.id===hovered.squad);
  const formation=formations[squad?.formation];
  const composition=new Map();
  let marchSpeed=Infinity, minRange=Infinity, maxRange=0, highGround=0;
  for (const unit of members) {
    const level=unit.level??1;
    const stats=specializedTroopStats(unit,troopStats(type,level));
    marchSpeed=Math.min(marchSpeed,stats.speed);
    const key=`${unit.role??''}/${level}`;
    const group=composition.get(key);
    if (group) group.count++;
    else composition.set(key,{name:troopRoleName(type,unit.role),level,count:1});
    if (showsRange) {
      const holding=isArcher && (unit.hold===true || unit.order==='waiting' || unit.order==='guard');
      const range=holding ? stats.holdRange : stats.range;
      minRange=Math.min(minRange,range);
      maxRange=Math.max(maxRange,range);
      if (isArcher) highGround=Math.max(highGround,elevationReachLimit(view,unit));
    }
  }
  const span=(min,max)=>min===max ? min : `${min}–${max}`;
  const speedStat=speed=>`${Number(speed.toFixed(2))} tiles/s`;
  const actualSpeed=measureSquadSpeed(rallySquadKey(hovered),members);
  const values={
    count:String(members.length),
    // The most a squad can gain on lower ground from where it stands, so players see the hill's value.
    range:showsRange ? `${span(Number(minRange.toFixed(1)),Number(maxRange.toFixed(1)))} tiles`
      +(highGround>=.1 ? ` (+${Number(highGround.toFixed(1))} downhill)` : '') : undefined,
    maxSpeed:speedStat(marchSpeed*(formation?.speed??1)),
    actualSpeed:actualSpeed===null ? '—' : speedStat(actualSpeed)
  };
  const role=members.every(unit=>unit.role===hovered.role) ? hovered.role : undefined;
  const title=hovered.militia ? 'Militia wave' : troopRoleName(type,role);
  const showComposition=Boolean(squad?.fromMerge || composition.size>1);
  setHidden(squadComposition,!showComposition);
  if (showComposition) {
    const groups=[...composition.values()].sort((a,b)=>a.name.localeCompare(b.name) || a.level-b.level);
    setLabel(squadComposition,groups.map(({name,level,count})=>`${count} ${name} · Lv ${level}`).join('\n'));
  }
  setLabel(squadTitle,title);
  const levelLabel=showComposition ? null : `Lv ${members[0].level??1}`;
  setLabel(squadTeam,[names[hovered.team],formation?.label,levelLabel].filter(Boolean).join(' · '));
  if (tooltip.dataset.team!==String(hovered.team)) tooltip.dataset.team=hovered.team;
  for (const field of statFields) {
    const value=values[field.dataset.stat];
    const hidden=value===undefined;
    if (field.hidden!==hidden) field.previousElementSibling.hidden=field.hidden=hidden;
    setLabel(field,value??'');
  }
  const width=tooltip.offsetWidth, height=tooltip.offsetHeight, gap=12;
  const left=x+gap+width<=bounds.width ? x+gap : x-gap-width;
  const top=y+gap+height<=bounds.height ? y+gap : y-gap-height;
  tooltip.style.left=Math.max(0,Math.min(left,bounds.width-width))+'px';
  tooltip.style.top=Math.max(0,Math.min(top,bounds.height-height))+'px';
}
function setZoom(level,e) {
  const nextZoom=Math.max(1,Math.min(maxZoom,level));
  if (nextZoom===renderer.zoomLevel()) return;
  renderer.zoomTo(nextZoom,e);
  updateCameraControls();
}
function updateCameraControls() {
  const zoom=renderer.zoomLevel();
  zoomIn.disabled=zoom===maxZoom;
  zoomOut.disabled=zoom===1;
  zoomReset.disabled=homeRoot.hidden ? zoom===1 : !renderer.villageCameraMoved();
}
zoomIn.onclick=()=>setZoom(renderer.zoomLevel()*zoomStep);
zoomOut.onclick=()=>setZoom(renderer.zoomLevel()/zoomStep);
zoomReset.onclick=()=>{
  if (homeRoot.hidden) setZoom(1);
  else {
    renderer.resetVillageCamera();
    updateCameraControls();
  }
};
elevationToggle.onclick=()=>{
  const visible=elevationLegend.hidden;
  renderer.setElevationVisible(visible);
  elevationToggle.setAttribute('aria-pressed',String(visible));
  elevationLegend.hidden=!visible;
};
function wheelZoom(e) {
  if (!renderer || mapControls.hidden || menu.open || settings.open || e.ctrlKey || e.metaKey || !e.deltaY) return;
  e.preventDefault();
  const deltaUnit=e.deltaMode===1 ? 16 : e.deltaMode===2 ? board.clientHeight : 1;
  setZoom(renderer.zoomLevel()*Math.exp(-e.deltaY*deltaUnit*.002),e);
}
board.addEventListener('wheel',wheelZoom,{passive:false});
villagePins.addEventListener('wheel',wheelZoom,{passive:false});
const canMoveCamera=()=>renderer && !mapControls.hidden && !menu.open && !settings.open
  && (!homeRoot.hidden || canDeploy());
board.onpointerdown=e=>{
  if (homeRoot.hidden) trackHover(e);
  if (spaceHeld && canMoveCamera() && !gesture && e.pointerType==='mouse' && (e.button===0 || e.button===2)) {
    e.preventDefault();
    if (!homeRoot.hidden) board.focus({preventScroll:true});
    turnContextMenu=e.button===2;
    suppressClick=true;
    gesture={id:e.pointerId,pointerType:e.pointerType,button:e.button,x:e.clientX,y:e.clientY,camera:true};
    board.classList.add('is-panning');
    board.setPointerCapture(e.pointerId);
    return;
  }
  if (!homeRoot.hidden) {
    if (!canMoveCamera() || !e.isPrimary || gesture || renderer.zoomLevel()===1
      || (e.button!==1 && (e.pointerType!=='touch' || e.button!==0))) return;
    e.preventDefault();
    gesture={id:e.pointerId,pointerType:e.pointerType,button:e.button,x:e.clientX,y:e.clientY,panning:true};
    board.setPointerCapture(e.pointerId);
    return;
  }
  if (e.button===2 && !gesture) {
    turnContextMenu=false;
    if (!e.isPrimary || e.pointerType!=='mouse' || !renderer || !canDeploy()) return;
    const unit=friendlySquadAt(e,squadHoverPadding), turn=unit && renderer.point(e);
    if (!turn) return;
    turnContextMenu=true;
    if (e.ctrlKey && !supportsFormationResize(game.squads.find(squad=>squad.id===unit.squad)?.formation)) return;
    gesture={id:e.pointerId,pointerType:e.pointerType,x:e.clientX,y:e.clientY,button:e.button,unit,turn,resize:e.ctrlKey};
    board.setPointerCapture(e.pointerId);
    return;
  }
  const middle=e.button===1;
  if (middle) e.preventDefault();
  if (!e.isPrimary || !renderer || gesture || (!middle && e.button!==0)) return;
  if (!middle) {
    boardPointerType=e.pointerType;
    suppressClick=false;
    if (squadSelection) return;
  }
  const preparing=isPreparation(game);
  const unit=!middle && canDeploy() && (preparing ? friendlySquadAt(e) : pickTroop(e,view.units.filter(unit=>unit.team===team)));
  const reposition=Boolean(!preparing && e.ctrlKey && unit && movementSquads(game,team,unit.squad).length);
  const box=!middle && !reposition && canDeploy() && (e.shiftKey || (managingSquads && (!preparing || !unit)) || (!unit && e.pointerType==='mouse'));
  if (!unit && !box && renderer.zoomLevel()===1) return;
  const panning=middle || (!box && !unit && e.pointerType==='touch');
  const start=preparing && unit && !box && pointAt(e);
  const placement=start && {start,squads:selectedSquads.includes(unit.squad) ? selectedAllies() : [unit.squad]};
  gesture={id:e.pointerId,pointerType:e.pointerType,x:e.clientX,y:e.clientY,button:e.button,unit:box ? null : unit,box,panning,reposition,placement,waypoints:[]};
  board.setPointerCapture(e.pointerId);
  if (unit && e.pointerType==='touch' && !unit.militia && Number.isSafeInteger(unit.squad)) {
    gesture.holdTimer=setTimeout(()=>{
      suppressClick=true;
      endGesture(e);
      openSquadWheel(unit);
    },450);
  }
};
board.onpointerenter=e=>{if (homeRoot.hidden) trackHover(e);};
board.onpointermove=e=>{
  if (homeRoot.hidden) trackHover(e);
  if (gesture?.id!==e.pointerId) return;
  const dx=e.clientX-gesture.x, dy=e.clientY-gesture.y;
  if (gesture.camera) {
    if (gesture.button===0) renderer.panBy(dx,dy,true);
    else renderer.rotateBy(dx,dy);
    if (!homeRoot.hidden) updateCameraControls();
    gesture.x=e.clientX;
    gesture.y=e.clientY;
    return;
  }
  if (!gesture.moved) {
    if (Math.hypot(dx,dy)<5) return;
    gesture.moved=true;
    clearTimeout(gesture.holdTimer);
    if (gesture.turn) cancelFieldOrder();
    if (gesture.box) {
      board.classList.add('is-selecting');
      noteUntil=0;
    } else if (gesture.unit || gesture.panning) {
      if (gesture.unit) clearAim();
      board.classList.add(gesture.unit ? 'is-ordering' : 'is-panning');
      noteUntil=0;
    }
  }
  if (gesture.box) showSelection(e);
  else if (gesture.unit) gesture.pointer=e;
  else if (gesture.panning) {
    renderer.panBy(dx,dy);
    if (!homeRoot.hidden) updateCameraControls();
    gesture.x=e.clientX;
    gesture.y=e.clientY;
  }
};
function selectionBounds(e) {
  const bounds=board.getBoundingClientRect();
  const x=Math.max(bounds.left,Math.min(bounds.right,e.clientX));
  const y=Math.max(bounds.top,Math.min(bounds.bottom,e.clientY));
  return {
    left:Math.min(x,gesture.x)-bounds.left,right:Math.max(x,gesture.x)-bounds.left,
    top:Math.min(y,gesture.y)-bounds.top,bottom:Math.max(y,gesture.y)-bounds.top
  };
}
function showSelection(e) {
  const {left,right,top,bottom}=selectionBounds(e);
  Object.assign(selectionBox.style,{left:left+'px',top:top+'px',width:(right-left)+'px',height:(bottom-top)+'px'});
  selectionBox.hidden=false;
}
function selectInBox(e) {
  const {left,right,top,bottom}=selectionBounds(e);
  const ids=new Set(e.shiftKey ? selectedOwned() : []);
  for (const unit of view.units) {
    if (unit.team!==team || unit.squad===undefined || ids.has(unit.squad)) continue;
    const point=renderer.project(unit.x,unit.z,isMounted(unit.type) ? .95 : .8);
    if (point && point.x>=left && point.x<=right && point.y>=top && point.y<=bottom) ids.add(unit.squad);
  }
  if (ids.size) {
    selected=null;
    clearAim();
    noteUntil=0;
  }
  selectedSquads=[...ids];
}
function endGesture(e) {
  if (e && gesture?.id!==e.pointerId) return;
  const captured=gesture?.id;
  clearTimeout(gesture?.holdTimer);
  gesture=null;
  if (captured!==undefined && board.hasPointerCapture(captured)) board.releasePointerCapture(captured);
  selectionBox.hidden=true;
  board.classList.remove('is-panning','is-ordering','is-selecting');
}
function turnDirection(e) {
  const point=renderer.point(e);
  if (!point) return null;
  const dx=point.x-gesture.turn.x, dz=point.z-gesture.turn.z, distance=Math.hypot(dx,dz);
  return distance>.05 ? {heading:Math.atan2(dx,dz),length:Math.max(3,Math.min(distance,12))} : null;
}
function resizePreview(e) {
  const point=e && renderer.point(e);
  if (!point) return null;
  const {unit,turn}=gesture;
  const squad=game.squads.find(group=>group.id===unit.squad);
  if (squad?.formation==='circle') {
    const distance=p=>Math.hypot(p.x-squad.x,p.z-squad.z);
    return previewFormationResize(game,team,unit.squad,2*(distance(point)-distance(turn)),0);
  }
  return previewFormationResize(game,team,unit.squad,point.x-turn.x,point.z-turn.z);
}
function finishGesture(e) {
  if (gesture.camera || !homeRoot.hidden) suppressClick=true;
  else if (gesture.button===0 && e.button===0) {
    const {moved,unit,box,waypoints,reposition}=gesture;
    const point=unit ? pointAt(e) : null;
    const blocksDeployment=unit && (unit.militia || !Number.isSafeInteger(unit.squad));
    suppressClick=Boolean(moved || (blocksDeployment && !e.shiftKey && !selectedSquads.length && (!point || deploymentAt(point).spawn==='home')));
    if (moved && box) selectInBox(e);
    else if (moved && gesture.placement) {
      const {point,squads,dx,dz}=stagedDragAt(e);
      if (point) {
        selected=null;
        selectedSquads=squads;
        issue('stage-move',{squads,dx,dz},'Squads placed.');
      }
    } else if (moved && unit) moveSquad(unit,e,waypoints,reposition);
  } else if (gesture.turn && e.button===2 && canDeploy()) {
    if (gesture.resize) {
      const resize=gesture.moved && resizePreview(e);
      if (resize?.changed) issue('resize',{squad:gesture.unit.squad,columns:resize.columns},'Formation resizing.');
    } else if (!gesture.moved) openSquadWheel(gesture.unit);
    else {
      const direction=turnDirection(e);
      if (direction) issue('turn',{squad:gesture.unit.squad,heading:direction.heading},'Turn order accepted.');
    }
  }
  endGesture();
}
board.onpointerup=e=>{
  if (gesture?.id===e.pointerId) finishGesture(e);
  if (homeRoot.hidden) trackHover(e);
};
board.onauxclick=e=>{if (e.button===1) e.preventDefault();};
board.onlostpointercapture=endGesture;
board.onpointercancel=e=>{hoverPointer=null;suppressClick=true;endGesture(e);};
board.onpointerleave=()=>{hoverPointer=null;};
// Pointer events report the first mouse-button press and the last release.
document.addEventListener('mousedown',e=>{
  if (e.button!==2) return;
  waypointContextMenu=Boolean((e.buttons&1) && gesture?.moved && gesture.unit && !gesture.placement);
  if (!waypointContextMenu) return;
  e.preventDefault();
  if (!canDeploy()) return;
  if (gesture.waypoints.length>=MAX_RALLY_WAYPOINTS) return note('A rally route can have up to '+MAX_RALLY_WAYPOINTS+' waypoints.');
  const {goal:waypoint}=rallyAt(e,true);
  if (!waypoint) return note('Choose clear ground or an enemy squad for a waypoint.');
  gesture.waypoints.push(waypoint);
  noteUntil=0;
});
document.addEventListener('mouseup',e=>{
  if (e.buttons && gesture?.pointerType==='mouse' && e.button===gesture.button) finishGesture(e);
});
document.addEventListener('contextmenu',e=>{
  if (e.button!==2 || !waypointContextMenu) return;
  waypointContextMenu=false;
  e.preventDefault();
  e.stopPropagation();
},true);
board.oncontextmenu=e=>{
  if (!homeRoot.hidden) {
    e.preventDefault();
    return;
  }
  if (!canDeploy()) return;
  e.preventDefault();
  if (e.pointerType==='touch' || (e.pointerType===undefined && boardPointerType==='touch')) return;
  if (e.button===2 && turnContextMenu) return;
  const unit=friendlySquadAt(e,squadHoverPadding);
  if (unit) openSquadWheel(unit);
  else if (squadSelection) cancelFieldOrder();
};
function releaseCameraKey() {
  spaceHeld=false;
  board.classList.remove('has-camera-key');
  if (gesture?.camera) endGesture();
}
window.addEventListener('keyup',e=>{if (e.code==='Space') releaseCameraKey();});
window.addEventListener('blur',()=>{releaseCameraKey();hoverPointer=null;endGesture();cancelFieldOrder();});
document.addEventListener('pointerdown',e=>{
  if (e.target!==board && !squadWheel.contains(e.target) && e.target!==rotateBarricade && !splitDialog.contains(e.target)) cancelFieldOrder();
});
board.onclick=e=>{
  if (homeRoot.hidden && (!suppressClick || e.detail===0)) fieldClick(e);
  suppressClick=false;
};
window.addEventListener('keydown',e=>{
  if (settings.open || splitDialog.open || mergePostureDialog.open) return;
  if (e.code==='Space' && canMoveCamera() && !e.altKey && !e.ctrlKey && !e.metaKey
    && !e.target.closest?.('input, textarea, select, [contenteditable]')) {
    const focusedButton=e.target.closest?.('button:focus-visible');
    if (!focusedButton || !homeRoot.hidden) {
      if (!focusedButton) e.preventDefault();
      spaceHeld=true;
      board.classList.add('has-camera-key');
      return;
    }
  }
  if (!homeRoot.hidden) {
    if (e.key==='Escape') {
      releaseCameraKey();
      endGesture();
    }
    return;
  }
  if (e.key==='Escape') {
    hoverPointer=null;
    suppressClick=Boolean(gesture);
    endGesture();
    cancelFieldOrder();
    clearAim();
    managingSquads=false;
    selectedSquads=[];
    selected=null;
  }
  if (!canDeploy() || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey
    || e.target.closest?.('input, textarea, select, [contenteditable]')) return;
  if (e.key==='Tab' && (e.target===board || !e.target.matches?.(':focus-visible'))) {
    e.preventDefault();
    if (!e.repeat) toggleSquadMode();
    return;
  }
  if (!e.repeat && e.key.toLowerCase()==='r' && squadSelection?.action==='barricade') {
    e.preventDefault();
    rotatePlacement();
    return;
  }
  if (e.target===board && selected && !managingSquads && !squadSelection) {
    const keys={ArrowUp:[0,-1],ArrowDown:[0,1],ArrowLeft:[-1,0],ArrowRight:[1,0]};
    if (e.key==='Enter') {
      e.preventDefault();
      if (!e.repeat) deployAt(null,selected,aim??defaultAim());
      return;
    }
    if (Object.hasOwn(keys,e.key)) {
      e.preventDefault();
      const [x,z]=keys[e.key], side=team ? -1 : 1, from=aim??defaultAim();
      const offset=rotateBattlefieldPoint(x*side,z*side,-(game.map?.angle??0));
      aim=clampToBattlefield(game.map,from.x+offset.x,from.z+offset.z,movementMargin(game.map));
      touchAim=false;
      return;
    }
  }
  if (e.repeat || !canPlace()) return;
  const type=Object.keys(squadKeys).find(type=>squadKeys[type]===e.key);
  if (!type) return;
  e.preventDefault();
  selectSquad(type);
});
el('options').onclick = () => {
  if (disconnectReason) return disconnected(disconnectReason);
  if (!playing()) return inviteLink ? invite() : lobby();
  if (mapLoading) return;
  if (game.winner !== null) return result();
  dialog('Match menu');
  action('Resume', () => menu.close());
  settingsAction();
  action('Surrender',opponent ? showVillage : ()=>location.assign(location.pathname));
};
let ticks = 0;
function tick() {
  if (!playing() || team !== 0 || prepareMap || (opponent && (menu.open || mapLoading))) return;
  opponent?.(game);
  step(game, .05);
  if (ready && ++ticks % 2 === 0) sendState();
}
// Browsers slow the timers of a hidden page to about one per second, which would stall the
// guest of a duel. A worker keeps its pace, so it drives the host while the page is hidden.
let backgroundClock;
try {
  backgroundClock=new Worker(URL.createObjectURL(new Blob(['setInterval(()=>postMessage(0),50)'],{type:'text/javascript'})));
  backgroundClock.onmessage=()=>{ if (hostingHidden()) tick(); };
  backgroundClock.onerror=()=>{ backgroundClock=undefined; };
} catch { backgroundClock=undefined; }
const hostingHidden=()=>Boolean(backgroundClock) && document.hidden && ready && !opponent;
setInterval(() => { if (!hostingHidden()) tick(); }, 50);
function positionFieldMarker(marker,point) {
  setHidden(marker,!point);
  if (!point) return;
  marker.style.left=point.x+'px';
  marker.style.top=point.y+'px';
}
function setLabel(node,text) {
  if (node.textContent!==text) node.textContent=text;
}
// Setting the hidden attribute again restyles the node, even when the value is the same.
function setHidden(node,hidden) {
  if (node.hidden!==hidden) node.hidden=hidden;
}
function formatTime(seconds) {
  return [Math.floor(seconds/60),seconds%60].map(n=>String(n).padStart(2,'0')).join(':');
}
function updateField() {
  if (!renderer) return;
  const enabled=canPlace();
  // Project every marker before moving one. Each projection measures the canvas, which forces a pending layout.
  const keepScale=castleScale(game.map), towerSize=towerScale(game.map);
  const keeps=castleHealth.map((bar,i)=>renderer.project(0,castleZ(game,i)+(i===0 ? 1 : -1)*CITY_KEEP_SETBACK*keepScale,5.9*keepScale));
  const posts=game.towers.map(tower=>renderer.project(towerBuildingX(game.map,tower.x),tower.z,3.5*towerSize));
  for (const [i,bar] of castleHealth.entries()) {
    positionFieldMarker(bar,keeps[i]);
    const hp=Math.max(0,Math.min(CASTLE_HP,game.hp[i]));
    const value=String(Math.ceil(hp));
    if (bar.getAttribute('aria-valuenow')!==value) bar.setAttribute('aria-valuenow',value);
    bar.firstElementChild.style.width=(100*hp/CASTLE_HP)+'%';
  }
  const wave=Number.isFinite(game.nextWaveAt) ? Math.max(0,Math.ceil(game.nextWaveAt-game.time-1e-8)) : null;
  setHidden(waveClock,Boolean(game.phase));
  if (!game.phase) setLabel(waveClock,wave===null ? 'Wave paused' : `Wave ${wave}s`);
  const towersLocked=!towersUnlocked(game);
  const now=matchTime(game);
  const unlockTime=formatTime(Math.max(0,Math.ceil(TOWER_UNLOCK_TIME-now-1e-8)));
  for (const tower of game.towers) {
    const button=towerButtons[tower.id];
    const cooldown=Math.max(0,Math.ceil(tower.readyAt-now-1e-8));
    const owner=names[tower.owner]??'Neutral';
    const capture=tower.capturing!==null ? `${names[tower.capturing]} ${Math.floor(tower.progress*100/TOWER_CAPTURE_TIME)}%` : '';
    const readiness=cooldown ? `${cooldown}s` : tower.owner!==null && !tower.contested ? 'Ready' : '';
    const name=tower.id==='west' ? 'West tower' : 'East tower';
    const detail=towersLocked ? name+' · Unlocks in '+unlockTime
      : [name,owner,tower.contested ? 'Contested' : '',capture,readiness].filter(Boolean).join(' · ');
    button.disabled=!enabled || towersLocked;
    button.classList.toggle('unlocked',!towersLocked);
    if (button.getAttribute('aria-label')!==detail) button.setAttribute('aria-label',detail);
    positionFieldMarker(button,posts.shift());
  }
}
function drawFrame(now) {
  if (!homeRoot.hidden) {
    if (!villageMapFailed) {
      try {
        home.draw(now,mapRenderer());
        if (mapControls.hidden) {
          updateCameraControls();
          mapControls.hidden=false;
        }
        weatherAudio.setActive(!muteSound.checked && !document.hidden);
      } catch (error) {
        villageMapFailed=true;
        mapControls.hidden=true;
        home.mapUnavailable();
        console.error('Village map could not be rendered.',error);
      }
    }
    return;
  }
  const remoteView=guestPlayback?.sample(now);
  if (prepareMap || (mapLoading && ready && guestPlayback && !remoteView)) {
    return;
  }
  // The host draws only its own troops and the enemies blue sees.
  view = remoteView ?? teamView(game,team);
  if (displayedPhase!==game.phase) {
    closeMergePosture();
    displayedPhase=game.phase;
    selected=dragPointer=null;
    selectedSquads=[];
    managingSquads=false;
    suppressClick=Boolean(gesture);
    endGesture();
    clearAim();
    cancelFieldOrder();
    noteUntil=0;
  }
  let squad=[], record;
  if (splitDialog.open) updateSplit();
  if (squadSelection) {
    const id=squadSelection.unit.squad;
    record=game.squads.find(group=>group.team===team && group.id===id);
    squad=game.units.filter(unit=>unit.squad===id && unit.team===team && unit.hp>0);
    if (!canDeploy() || !squadEditable(game,record) || !squad.length || (squadSelection.action==='barricade' && !squad.some(unit=>unit.engineerReady))) cancelFieldOrder();
  }
  const preview=fieldPreview();
  preview.showAllRallyLines=rallyLineVisibility.value==='always';
  updateDeployment(preview);
  setHidden(squadMode,!playing());
  squadMode.disabled=!canDeploy();
  const modePressed=String(managingSquads);
  if (squadMode.getAttribute('aria-pressed')!==modePressed) squadMode.setAttribute('aria-pressed',modePressed);
  const selection=updateSquadOrders();
  updatePostureControls(selection);
  // Give the final impact time to play on the same timeline the player is watching.
  if (view.winner!==null && soundUntil===Infinity) soundUntil=now+350;
  weatherAudio.setActive(playing() && (!guestPlayback || Boolean(remoteView)) && now<soundUntil && !muteSound.checked && !document.hidden);
  const firstMatchFrame=openingViewPending && playing() && (!guestPlayback || Boolean(remoteView));
  if (firstMatchFrame) {
    if (alignCastle.checked) renderer?.alignToCastle(view.map);
    openingViewPending=false;
  }
  try {
    renderer?.draw(view,team,preview,selection);
    mapDrawn=Boolean(renderer);
  }
  catch (error) {
    if (!mapLoading) throw error;
    renderer=undefined;
    mapControls.hidden=true;
    disconnected('The battlefield could not be rendered. Start a new duel to try again.');
  }
  if (mapLoading) {
    if (renderer) {
      updateCameraControls();
      mapControls.hidden=false;
    }
    setMapLoading(false);
  }
  updateFieldSquadActions(selection);
  updateSquadWheel(squad,record);
  // The tooltip measures the board, so place it before the field markers move.
  if (renderer) updateSquadTooltip();
  updateField();
  setHidden(houseCards,game.phase==='battle');
  updateVillage(houses,game,team,selected,playing() && game.winner===null);
  setHidden(phaseLabel,!game.phase);
  if (game.phase) setLabel(phaseLabel,isPreparation(game) ? 'Preparation' : 'Battle');
  setHidden(preparationReadyButton,!playing() || !isPreparation(game));
  if (!preparationReadyButton.hidden) {
    const pressed=String(game.preparationReady[team]);
    if (preparationReadyButton.getAttribute('aria-pressed')!==pressed) preparationReadyButton.setAttribute('aria-pressed',pressed);
    setLabel(preparationReadyCount,game.preparationReady.filter(Boolean).length+'/2');
    preparationReadyButton.disabled=!canDeploy() || readinessRequest.pending;
  }
  const clockSeconds=game.phase ? Math.max(0,Math.ceil(game.phaseEndsAt-matchTime(game)-1e-8)) : Math.floor(game.time+1e-8);
  setLabel(el('clock'),formatTime(clockSeconds));
  if (now > noteUntil) {
    const text=deploymentHint(preview);
    if (hint.textContent!==text) hint.textContent=text;
  }
  if (playing() && game.winner !== null && !ended) result();
}
// One failed frame must not end the loop: the match and its controls keep running.
let frameFailure;
function frame(now) {
  try {
    drawFrame(now);
  } catch (error) {
    if (frameFailure!==String(error)) console.error('The frame could not be drawn.',error);
    frameFailure=String(error);
  }
  requestAnimationFrame(frame);
}
try { alignCastle.checked=localStorage.getItem(alignCastleKey)==='true'; }
catch { /* The preference still works for this tab. */ }
alignCastle.addEventListener('change',()=>{
  try { localStorage.setItem(alignCastleKey,String(alignCastle.checked)); }
  catch { /* The preference still works for this tab. */ }
});
try { perspectiveCamera.checked=localStorage.getItem(perspectiveCameraKey)==='true'; }
catch { /* The preference still works for this tab. */ }
perspectiveCamera.addEventListener('change',()=>{
  renderer?.setPerspective(perspectiveCamera.checked);
  try { localStorage.setItem(perspectiveCameraKey,String(perspectiveCamera.checked)); }
  catch { /* The preference still works for this tab. */ }
});
try {
  if (localStorage.getItem(rallyLineVisibilityKey)==='focused') rallyLineVisibility.value='focused';
} catch { /* The preference still works for this tab. */ }
rallyLineVisibility.addEventListener('change',()=>{
  try { localStorage.setItem(rallyLineVisibilityKey,rallyLineVisibility.value); }
  catch { /* The preference still works for this tab. */ }
});
if (weatherAudio.available) {
  try {
    const saved=JSON.parse(localStorage.getItem(audioSettingsKey));
    muteSound.checked=saved?.muted===true;
    for (const slider of volumeSliders) {
      const level=saved?.levels?.[slider.name];
      if (!Number.isFinite(level)) continue;
      const scale=saved.version===audioSettingsVersion ? 1 : weatherVolumeScale[slider.name];
      slider.value=String(Math.round(Math.min(1,Math.max(0,level/scale))*100));
    }
  } catch { /* Audio controls still work with browser storage disabled. */ }
  applyAudioSettings();
  audioSettings.addEventListener('input',()=>{
    const levels=applyAudioSettings();
    if (muteSound.checked) weatherAudio.setActive(false);
    else weatherAudio.unlock();
    try { localStorage.setItem(audioSettingsKey,JSON.stringify({version:audioSettingsVersion,muted:muteSound.checked,levels})); }
    catch { /* Keep the current settings for this tab. */ }
  });
  function unlockAudio(event) {
    if (event.isTrusted && !muteSound.checked) weatherAudio.unlock();
  }
  document.addEventListener('click',unlockAudio,{capture:true});
  document.addEventListener('keydown',unlockAudio,{capture:true});
  document.addEventListener('visibilitychange',()=>{
    if (document.hidden) weatherAudio.setActive(false);
  });
}
if (inviteId) lobby();
else showVillage();
requestAnimationFrame(frame);
