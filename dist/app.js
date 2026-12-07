import {create, step, snapshot, CASTLE_HP, DEPLOY_LINE, W, H, troopStats, squadCount, deploymentPreview,
  rallyGoal, rallyWaypoint, MAX_RALLY_WAYPOINTS, sameTroopGroup, movementSquads,
  TOWER_CAPTURE_TIME, barricadePreview, mergeSelectionIssue} from './game.js?v=passive-combat1';
import {SPECIALIZATIONS, specializedTroopStats} from './specializations.js?v=strategy1';
import {formations, formationSlots, supportsFormation} from './formations.js?v=squad-wheel4';
import {executeOrder, hostOrders, RULES_VERSION} from './duel-orders.js?v=passive-combat1';
import {battlefield} from './art.js?v=passive-combat1';
import {village, updateVillage, squadKeys} from './village.js?v=passive-combat1';
import {connect, request} from './peer.js?v=rooms1';
import {createOpponent} from './opponent.js?v=passive-combat1';

const el = id => document.getElementById(id);
const menu = el('menu'), actions = el('actions'), board = el('board'), hint = el('hint'), waveClock=el('wave-clock');
const zoomIn = el('zoom-in'), zoomOut = el('zoom-out'), zoomReset = el('zoom-reset');
const tooltip = el('troop-stats');
const squadWheel = el('squad-wheel'), rotateBarricade = el('rotate-barricade');
const towerButtons = Object.fromEntries(['west','east'].map(id=>[id,el(id+'-tower')]));
const troopTitle = tooltip.querySelector('strong'), troopTeam = tooltip.querySelector('.troop-team');
const statFields = tooltip.querySelectorAll('[data-stat]');
const maxZoom = 3, zoomStep = 1.25;
let zoom = 1, gesture = null, suppressClick = false, hoverPointer = null;
let waypointContextMenu = false;
const inviteId = new URLSearchParams(location.search).get('room');
const publicHosting = location.protocol === 'https:';
const team = inviteId ? 1 : 0;
const names = ['Blue', 'Red'];
const squadNames = {soldier:'Soldiers',archer:'Archers',cavalry:'Cavalry'};
let game = create(), send, inviteLink, disconnectReason, ended = false;
let myVote = false, theirVote = false, renderer;
let noteUntil = 0;
let selected = null;
let squadSelection = null, dragPointer = null, engineers = false;
let aim=null, touchAim=false, boardPointerType='', holdArchers=false;
let inspecting=false, inspected=[], inspectionKey='';
const chosenFormation={soldier:'free',archer:'free',cavalry:'free'};
const deploymentPanel=el('deployment-options'), confirmDeploy=el('confirm-deploy');
const inspectButton=el('inspect-mode'), squadList=el('squad-list');
const reformChoice=el('reform-choice'), mergeChoice=el('merge-choice');
const selectionBox=el('selection-box'), mergeAll=el('merge-all'), mergeField=el('merge-field');
let ready=false, handshake, round=0, orderSerial=0, processGuestOrder=hostOrders(1,round);
const pendingOrders=new Map();
let previewKey, previewValue;
let opponent = null;
const playing = () => Boolean(opponent || ready);
const canDeploy = () => playing() && !menu.open && game.winner===null;
const commandFailures = {
  deploy:'The formation is blocked or the squad is unavailable.',
  upgrade:'That upgrade is unavailable.',
  rush:'A full charge and training squad are required.',
  specialize:'That specialization is unavailable.',
  redirect:'Choose a rally point on clear ground, a tower, or a castle.',
  rally:'Choose a clear rally point for your selected squads.',
  attack:'Choose a living enemy with your squads selected.',
  escort:'Choose a different friendly squad to escort.',
  group:'Choose a friendly squad outside this group.',
  ungroup:'This squad is no longer grouped.',
  pikes:'Choose one of your pikeman squads.',
  barricade:'Choose a clear footprint near your engineers.'
};
const squadActions = {
  escort: {label:'Escort', icon:'M12 3l7 3v5c0 4-2 7-7 10-5-3-7-6-7-10V6z M9 12l2 2 4-4'},
  plant: {label:'Plant pikes', icon:'M3 20h18 M5 17l6-10 m-4 1 4-1 1 4 M12 17l6-10 m-4 1 4-1 1 4'},
  unplant: {label:'Raise pikes', icon:'M8 20V4 M5 7l3-3 3 3 M16 20V4 M13 7l3-3 3 3'},
  barricade: {label:'Build barricade', icon:'M5 20V6l2-3 2 3v14z M15 20V6l2-3 2 3v14z M3 9h2m4 0h6m4 0h2 M3 15h2m4 0h6m4 0h2'},
  free: {label:'Free formation', shape:true, icon:'M5 5h1 M12 9h1 M19 5h1 M4 15h1 M10 19h1 M18 15h1'},
  block: {label:'Block formation', shape:true, icon:'M8 4h1 M15 4h1 M8 9h1 M15 9h1 M8 14h1 M15 14h1 M8 19h1 M15 19h1'},
  line: {label:'Line formation', shape:true, icon:'M4 12h1 M9 12h1 M14 12h1 M19 12h1'},
  group: {label:'Group with another squad', icon:'M10 7H4v10h6 M14 7h6v10h-6 M8 12h8'},
  ungroup: {label:'Ungroup squad', icon:'M10 12H3m3-3-3 3 3 3 M14 12h7m-3-3 3 3-3 3'}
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
const houses = village(el('houses'),team,{
  onSelect:selectSquad,
  onDrop:(type,e)=>{dragPointer=null; deployAt(e,type);},
  onDrag:e=>{dragPointer=e;},
  onEngineers:()=>{
    const active=selected==='soldier' && engineers;
    selectSquad('soldier');
    engineers=!active;
  },
  onUpgrade:type=>issue('upgrade',{troop:type}),
  onRush:type=>issue('rush',{troop:type}),
  onSpecialize:(type,role)=>issue('specialize',{troop:type,role})
});
try {renderer = battlefield(board);} catch { /* Display a rendering error in the lobby. */ }
el('map-zoom').hidden = !renderer;

function selectSquad(type) {
  if (game.villages[team][type].level===0) return note('Unlock '+squadNames[type].toLowerCase()+' in your village.');
  if (selected!==type) {engineers=false;clearAim();}
  inspecting=false;
  inspected=[];
  selected=type;
  cancelFieldOrder();
  noteUntil=0;
}
function deploymentHint(preview) {
  if (!playing()) return 'Open the match menu to play.';
  if (squadSelection) {
    if (squadSelection.action==='escort') return 'Choose the friendly squad to escort.';
    if (squadSelection.action==='group') return 'Choose a friendly squad to group with.';
    if (squadSelection.action==='barricade') return 'Choose a clear spot near your engineers.';
    return 'Choose a squad action.';
  }
  if (gesture?.moved && gesture.unit && gesture.pointerType==='mouse') return 'Right-click to add a waypoint. Release left click to order the squad.';
  if (preview.goal) return preview.goal.destination==='point' ? 'Release to rally here.' : 'Release to order troops to '+destinationName(preview.goal.destination)+'.';
  if (inspecting || inspected.length) return selectedAllies().length
    ? 'Click ground to rally, or click an enemy to attack.'
    : 'Click a squad or drag a box around your squads.';
  if (Object.values(game.villages[team]).every(house=>house.level===0)) return 'Spend your starting upgrade to unlock a troop.';
  if (!selected) return 'Drag from open ground to select squads, or select a reserve to deploy.';
  if (!game.villages[team][selected].stock.length) return squadNames[selected]+' selected · Training';
  if (touchAim) return preview.reason ?? 'Tap Deploy squad to confirm the marked positions.';
  if (preview.destination && !preview.hold) return 'Deploy toward '+destinationName(preview.destination)+'.';
  return (engineers ? 'Engineers' : squadNames[selected])+' selected · Choose a home lane or an owned tower.';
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
  const command={action,...args};
  if (team===1) {
    const id=++orderSerial;
    if (selection) selection.pending=true;
    pendingOrders.set(id,{action,success,selection});
    send({type:'order',id,round,...command});
    note('Waiting for the host…');
    return false;
  }
  return applyOrderResult(action,executeOrder(game,team,command),success,selection);
}
function applyOrderResult(action,{ok,reason,squadId},success,selection) {
  if (selection) selection.pending=false;
  if (!ok) {
    note(reason??commandFailures[action]);
    return false;
  }
  if (action==='deploy') clearAim();
  if (selection && selection===squadSelection) cancelFieldOrder();
  if (!selection && squadId!==undefined && (inspecting || inspected.length) && (action==='reform' || action==='merge')) inspected=[squadId];
  if (reason || success) note(reason || success);
  return true;
}
function clearAim() {
  aim=dragPointer=null;
  touchAim=false;
}
function defaultAim() {
  return {x:0,z:(DEPLOY_LINE+5)*(team ? -1 : 1)};
}
function cancelFieldOrder() {
  if (!squadSelection) return;
  squadSelection=null;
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
  engineers=false;
  clearAim();
  inspecting=false;
  inspected=[];
  holdArchers=false;
  for (const type of Object.keys(chosenFormation)) chosenFormation[type]='free';
  pendingOrders.clear();
  orderSerial=0;
  processGuestOrder=hostOrders(1,round);
  endGesture();
  previewKey=previewValue=undefined;
  cancelFieldOrder();
}
function dialog(title, description) {
  hoverPointer = null;
  clearAim();
  endGesture();
  cancelFieldOrder();
  tooltip.hidden = true;
  el('mtitle').textContent = title;
  el('mdesc').textContent = description;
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
function lobby() {
  dialog(inviteId ? 'Join castle duel' : 'Choose your opponent', inviteId
    ? 'Command the red castle on this device. The duel begins when both players connect.'
    : 'Command the blue castle against the AI, or create a room to challenge a friend.');
  if (!renderer) {
    el('mdesc').textContent = 'Open this game in a browser with WebGL enabled.';
    return;
  }
  if (!inviteId) action('Play against AI', startSolo);
  if (!window.RTCPeerConnection) {
    el('mdesc').textContent = inviteId ? 'Joining a room requires WebRTC.' : 'Play against the AI on this device. Multiplayer requires WebRTC.';
    return;
  }
  action(inviteId ? 'Join as red' : 'Create room', start);
}
function startSolo() {
  reset();
  opponent = createOpponent();
  el('players').textContent = 'Blue · vs AI';
}
function invite() {
  dialog('Invite your opponent', publicHosting ? 'Send this link to your opponent and keep this page open while they join.' : 'Share this link with a friend on the same network. Keep this page open while they join.');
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
      el('mdesc').textContent = 'Invite copied. Waiting for your opponent…';
    } catch {el('mdesc').textContent = 'Copy the selected link and send it to your opponent.';}
  });
}
async function start() {
  dialog('Connecting', 'Setting up your peer-to-peer duel…');
  function showInvite(id, address) {
    const link = new URL(location.href);
    if (['localhost','127.0.0.1','[::1]'].includes(link.hostname) && address) link.hostname = address;
    link.search = new URLSearchParams({room:id});
    inviteLink = link.href;
    invite();
  }
  function connected(write) {
    send = write;
    dialog('Checking game version', 'Waiting for your opponent’s game to respond…');
    handshake=setTimeout(versionMismatch,5000);
    send({type:'hello',version:RULES_VERSION});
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
  send = null;
  ready=false;
  clearTimeout(handshake);
  inviteLink = null;
  disconnectReason = reason;
  el('players').textContent = 'Disconnected';
  dialog('Duel unavailable', reason);
  action('New duel', () => location.assign(location.pathname));
}
function versionMismatch() {
  disconnected('Both players need the same Tiny War version. Refresh and use a new invite.');
}
function reset() {
  game = create();
  resetControls();
  noteUntil = 0;
  ended = myVote = theirVote = false;
  menu.close();
}
function rematch() {
  if (team === 0 && myVote && theirVote) {
    round++;
    reset();
    send({type:'restart',round});
  }
}
function result() {
  ended = true;
  if (opponent) {
    dialog(game.winner === 2 ? 'Draw' : game.winner === 0 ? 'You win' : 'AI wins', 'The duel is over.');
    action('Play again', startSolo);
    action('Leave duel', () => location.assign(location.pathname));
    return;
  }
  dialog(game.winner === 2 ? 'Draw' : names[game.winner] + ' castle wins',
    myVote ? 'Waiting for your opponent to accept.' : theirVote ? 'Your opponent wants a rematch.' : 'The duel is over.');
  if (!myVote) action('Play again', () => {
    myVote = true;
    send({type:'rematch',round});
    result();
    rematch();
  });
}
function receive(msg) {
  if (!send || !msg || typeof msg!=='object') return;
  if (msg.type==='hello') {
    if (msg.version!==RULES_VERSION) return versionMismatch();
    if (!ready) {
      ready=true;
      clearTimeout(handshake);
      el('players').textContent=names[team]+' · Connected';
      menu.close();
    }
    return;
  }
  if (!ready) {
    if (msg.type==='state') versionMismatch();
    return;
  }
  if (team===0 && msg.type==='order') {
    const reply=processGuestOrder(game,msg);
    if (reply) {
      if (reply.ok) sendState();
      send(reply);
    }
  }
  if (team===1 && msg.type==='state' && msg.round===round) {
    if (!Array.isArray(msg.game?.towers) || !Array.isArray(msg.game?.squads)) return versionMismatch();
    game = msg.game;
  }
  if (team===1 && msg.type==='order-result' && msg.round===round && pendingOrders.has(msg.id)) {
    const {action,success,selection}=pendingOrders.get(msg.id);
    pendingOrders.delete(msg.id);
    applyOrderResult(action,msg,success,selection);
  }
  if (team===1 && msg.type==='restart' && msg.round===round+1) {
    round=msg.round;
    reset();
  }
  if (msg.type==='rematch' && msg.round===round && game.winner!==null) {
    theirVote = true;
    result();
    rematch();
  }
}
function sendState() {
  send({type:'state',round,game:snapshot(game)});
}
function pointAt(e) {
  return document.elementFromPoint(e.clientX,e.clientY)===board ? renderer.point(e) : null;
}
function deploymentAt(point) {
  const tower=game.towers.find(tower=>Math.hypot(point.x-tower.x,point.z-tower.z)<=tower.spawnRadius);
  return tower ? {x:tower.x,z:tower.z,spawn:tower.id} : {x:point.x,z:point.z,spawn:'home'};
}
function previewAt(point,type,hold=type==='archer' && holdArchers) {
  const {x,z,spawn}=point;
  const engineer=engineers && type==='soldier';
  const formation=chosenFormation[type];
  const key=[game.time,game.serial,game.units.length,x,z,type,spawn,engineer,formation,hold].join('|');
  if (key!==previewKey) {
    previewKey=key;
    previewValue=deploymentPreview(game,team,x,z,type,hold,{spawn,engineer,formation});
  }
  return previewValue;
}
function deployAt(e,type=selected,tower,hold=type==='archer' && holdArchers) {
  if (!canDeploy() || inspecting) return;
  if (!type) return note('Select a ready squad to deploy.');
  const point=tower ?? pointAt(e);
  if (!point) return;
  if (!game.villages[team][type].stock.length) return note('That house is still training.');
  const placement=deploymentAt(point);
  if (placement.spawn!=='home') {
    const station=game.towers.find(tower=>tower.id===placement.spawn);
    if (station.owner!==team) return note('Capture this tower before deploying here.');
    if (station.contested) return note('Clear the contested tower to deploy here.');
    if (station.readyAt>game.time+1e-8) return note('This tower is on cooldown.');
  }
  const preview=previewAt(placement,type,hold);
  if (!preview) return note(commandFailures.deploy);
  const success=hold ? 'Archers holding position · Extended range.'
    : formations[preview.formation].label+' squad deployed toward '+destinationName(preview.destination)+'.';
  issue('deploy',{...placement,troop:type,hold,formation:preview.formation,engineer:engineers && type==='soldier'},success);
}
function friendlySquadAt(e) {
  const unit=renderer.troopAt(e,board.getBoundingClientRect(),game.units);
  return unit?.team===team && unit.hp>0 && !unit.militia && Number.isSafeInteger(unit.squad) ? unit : null;
}
function openSquadWheel(unit) {
  cancelFieldOrder();
  clearAim();
  inspecting=false;
  inspected=[];
  squadSelection={unit,action:null,orientation:'x'};
  noteUntil=0;
}
function updateSquadWheel(squad,record) {
  if (!squadSelection || squadSelection.action) return;
  const center=squad.reduce((point,unit)=>({x:point.x+unit.x,z:point.z+unit.z}),{x:0,z:0});
  const anchor=squad.find(unit=>unit.id===squadSelection.unit.id) ?? squad[0];
  const point=renderer.project(center.x/squad.length,center.z/squad.length,.8)
    ?? renderer.project(anchor.x,anchor.z,.8);
  if (!point) return cancelFieldOrder();
  const options=[];
  if (anchor.role==='shieldbearer') options.push('escort');
  if (anchor.role==='pikeman') options.push(anchor.planting ? 'unplant' : 'plant');
  if (squad.some(unit=>unit.role==='engineer' && unit.engineerReady)) options.push('barricade');
  options.push(...Object.keys(formations).filter(id=>supportsFormation(record.type,id)));
  const linked=movementSquads(game,team,record.id);
  if (game.squads.some(other=>other.team===team && other.id!==record.id && !linked.includes(other.id))) options.push('group');
  if (linked.length>1) options.push('ungroup');
  const radius=Math.max(42,Math.ceil(52/(2*Math.sin(Math.PI/options.length))));
  const xMargin=Math.min(radius+28,board.clientWidth/2), yMargin=Math.min(radius+28,board.clientHeight/2);
  squadWheel.style.left=Math.max(xMargin,Math.min(point.x,board.clientWidth-xMargin))+'px';
  squadWheel.style.top=Math.max(yMargin,Math.min(point.y,board.clientHeight-yMargin))+'px';
  squadWheel.style.setProperty('--wheel-radius',radius+'px');
  for (const [id,button] of Object.entries(squadButtons)) {
    button.hidden=!options.includes(id);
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
  const squad=squadSelection.unit.squad;
  if (squadActions[action].shape) {
    const record=game.squads.find(group=>group.id===squad);
    if (record?.formation===action) return cancelFieldOrder();
    issue('reform',{squad,formation:action},'Formation order accepted.',squadSelection);
    return;
  }
  if (action==='ungroup') {
    issue('ungroup',{squad},'Squad ungrouped.',squadSelection);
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

function moveSquad(unit,point,waypoints) {
  const goal=point && rallyGoal(game,team,point.x,point.z);
  if (!goal) return note(commandFailures.redirect);
  issue('redirect',{unit:unit.id,squad:unit.squad,wave:unit.wave,x:point.x,z:point.z,waypoints},
    waypoints.length ? 'Rally route set.' : goal.destination==='point' ? 'Rally point set.'
      : 'Troops ordered to '+destinationName(goal.destination)+'.');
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
    if (action==='escort' || action==='group') {
      const target=friendlySquadAt(e);
      if (!target || target.squad===squad || (action==='group' && movementSquads(game,team,squad).includes(target.squad))) {
        return note(commandFailures[action]);
      }
      const success=action==='group' ? 'Drag any squad in the group to rally them together.' : undefined;
      issue(action,{squad,target:target.squad},success,squadSelection);
    } else if (action==='barricade') {
      const {x,z}=point;
      if (!barricadePreview(game,team,squad,x,z,orientation).legal) return note(commandFailures.barricade);
      issue('barricade',{squad,x,z,orientation},undefined,squadSelection);
    }
    return;
  }
  if (inspecting || inspected.length) {
    const unit=renderer.troopAt(e,board.getBoundingClientRect(),game.units);
    const own=selectedAllies();
    if (unit?.team===team && unit.squad!==undefined) {
      inspected=e.shiftKey
        ? (own.includes(unit.squad) ? own.filter(id=>id!==unit.squad) : [...own,unit.squad])
        : [unit.squad];
    } else if (own.length && unit?.team!==undefined && unit.team!==team) {
      issue('attack',{squads:own,target:unit.id},'Attack order issued.');
    } else if (own.length && !unit) {
      const point=pointAt(e);
      if (point) issue('rally',{squads:own,x:point.x,z:point.z},'Rally order issued.');
    } else {
      inspected=unit?.squad===undefined ? [] : [unit.squad];
    }
    return;
  }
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
  if (gesture?.moved && gesture.unit) {
    const {unit,point,waypoints}=gesture;
    const living=game.units.find(other=>other.id===unit.id) ?? game.units.find(other=>sameTroopGroup(other,unit));
    const highlight=groupHighlight(living??unit);
    const goal=point && rallyGoal(game,team,point.x,point.z);
    const route=living ? [living,...waypoints] : [];
    if (goal) route.push(goal);
    return {...highlight,positions:waypoints,route,goal,blocked:goal ? null : point};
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
  const hasReserve=selected && game.villages[team][selected].stock.length;
  if (inspecting || !hasReserve) return {};
  const point=aim??hoverPoint??(document.activeElement===board ? defaultAim() : null);
  if (!point) return {lanes:true};
  const formation=previewAt(deploymentAt(point),selected);
  return formation ? {...formation,lanes:true,hold:selected==='archer' && holdArchers}
    : {blocked:point,lanes:true,reason:commandFailures.deploy};
}
for (const [id,button] of Object.entries(towerButtons)) {
  button.onclick=e=>{
    const tower=game.towers.find(tower=>tower.id===id);
    if (e.pointerType==='touch' && selected && !inspecting) {
      aim=tower;
      touchAim=true;
    } else deployAt(e,selected,tower);
  };
}
const formationButtons=Object.entries(formations).map(([id,formation])=>{
  const button=document.createElement('button'), icon=document.createElement('canvas');
  button.type='button';
  button.className='tactical-button';
  icon.width=80;
  icon.height=40;
  icon.setAttribute('aria-hidden','true');
  button.append(icon,formation.label);
  button.onclick=()=>{
    chosenFormation[selected]=id;
    noteUntil=0;
  };
  el('formations').append(button);
  return {id,button,icon};
});
let formationPanelKey='';
function updateDeployment(preview) {
  const visible=Boolean(selected && canDeploy() && !inspecting && !squadSelection);
  deploymentPanel.hidden=!visible;
  confirmDeploy.hidden=!(visible && touchAim);
  if (!visible) return;
  const type=selected, formation=chosenFormation[type];
  const count=engineers && type==='soldier' ? 3 : squadCount(game.villages[team][type].stock[0]) || troopStats(type).size;
  const key=[type,count,formation,holdArchers].join('|');
  if (key!==formationPanelKey) {
    formationPanelKey=key;
    for (const {id,button,icon} of formationButtons) {
      button.hidden=!supportsFormation(type,id);
      button.setAttribute('aria-pressed',String(id===formation));
      const {radius}=troopStats(type);
      const slots=formationSlots(id,count,radius,0);
      const span=Math.max(8,...slots.map(([x,z])=>Math.max(2*Math.abs(x),4*Math.abs(z))));
      const scale=68/(span+2*radius);
      const ctx=icon.getContext('2d');
      ctx.clearRect(0,0,80,40);
      ctx.fillStyle=id===formation ? '#ffe19b' : '#cdd5bd';
      for (const [x,z] of slots) ctx.fillRect(38+x*scale,18+z*scale,4,4);
    }
    el('formation-description').textContent=formations[formation].description;
    el('archer-stance').hidden=type!=='archer';
    el('advance-archers').setAttribute('aria-pressed',String(!holdArchers));
    el('hold-archers').setAttribute('aria-pressed',String(holdArchers));
  }
  confirmDeploy.disabled=!preview.positions;
}
el('advance-archers').onclick=()=>{holdArchers=false;};
el('hold-archers').onclick=()=>{holdArchers=true;};
confirmDeploy.onclick=()=>deployAt(null,selected,aim);

function squadLabel(squad) {
  return `${names[squad.team]} · ${squadNames[squad.type]} #${squad.id} · ${formations[squad.formation].label} · ${squad.ids.length}`;
}
function setOptions(select,options,placeholder,value=select.value) {
  const prompt=new Option(placeholder,'');
  prompt.disabled=true;
  select.replaceChildren(prompt,...options.map(([id,label])=>new Option(label,id)));
  select.value=options.some(([id])=>String(id)===String(value)) ? value : '';
}
function selectedAllies() {
  const own=new Set(game.squads.filter(squad=>squad.team===team).map(squad=>squad.id));
  return inspected.filter(id=>own.has(id));
}

function updateInspection() {
  inspectButton.disabled=!canDeploy();
  inspectButton.setAttribute('aria-pressed',String(inspecting));
  const panel=el('squad-orders');
  if (!inspecting && !inspected.length) {
    panel.hidden=true;
    return [];
  }
  const byId=new Map(game.squads.map(squad=>[squad.id,squad]));
  inspected=inspected.filter(id=>byId.has(id));
  panel.hidden=!inspecting && !inspected.length;
  if (panel.hidden) return [];
  const selection=inspected.map(id=>byId.get(id));
  const squad=selection.length===1 ? selection[0] : null;
  const own=squad?.team===team;
  const matches=own ? game.squads.filter(group=>!mergeSelectionIssue(game,team,[squad,group])).map(group=>group.id) : [];
  const list=game.squads.map(group=>[group.id,squadLabel(group)]);
  const state=squad && (squad.engaged ? 'In combat' : squad.reforming ? 'Regrouping'
    : squad.formation==='free' ? 'Independent movement' : squad.cohesive ? 'In formation' : 'Disorganized');
  const key=JSON.stringify([list,inspected,state,matches,squad?.hold,squad?.cohesive,squad?.reforming]);
  if (key!==inspectionKey) {
    inspectionKey=key;
    setOptions(squadList,list,'Select a squad',squad?.id??'');
    let detail=state??'Select a squad to inspect its formation.';
    if (selection.length>1) detail=`${selection.length} squads selected`;
    if (squad?.hold) detail+=' · Holding';
    if (squad?.formation==='block') {
      detail+=' · 88% march speed';
      if (squad.cohesive && !squad.reforming && squad.ids.length>=3) detail+=' · Melee protection in rank';
    }
    el('squad-details').textContent=detail;
    el('squad-actions').hidden=!own;
    if (own) {
      setOptions(reformChoice,Object.entries(formations).filter(([id])=>id!==squad.formation && supportsFormation(squad.type,id))
        .map(([id,value])=>[id,value.label]),'Select formation');
      setOptions(mergeChoice,list.filter(([id])=>matches.includes(id)),'No compatible squad');
    }
  }
  mergeAll.hidden=selection.length<2;
  mergeAll.disabled=!canDeploy() || Boolean(mergeSelectionIssue(game,team,selection));
  el('reform').disabled=!own || squad.engaged || squad.reforming || !reformChoice.value;
  el('merge').disabled=!own || !mergeChoice.value;
  return selection;
}
function setInspection(enabled) {
  inspecting=enabled;
  if (!enabled) inspected=[];
  selected=null;
  clearAim();
  cancelFieldOrder();
  noteUntil=0;
}
inspectButton.onclick=()=>setInspection(!inspecting);
squadList.onchange=()=>{inspected=[Number(squadList.value)];};
el('reform').onclick=()=>issue('reform',{squad:inspected[0],formation:reformChoice.value},'Formation order accepted.');
el('merge').onclick=()=>issue('merge',{first:inspected[0],second:Number(mergeChoice.value)},'Squads merged.');
mergeAll.onclick=()=>issue('merge',{squads:selectedAllies()},'Squads merged.');
mergeField.onclick=mergeAll.onclick;

function updateMergeControl(selection) {
  if (!renderer || !canDeploy() || !selectionBox.hidden || squadSelection
    || mergeSelectionIssue(game,team,selection)) {
    mergeField.hidden=true;
    return;
  }
  const ids=new Set(selection.map(squad=>squad.id));
  const points=game.units.filter(unit=>ids.has(unit.squad))
    .map(unit=>renderer.project(unit.x,unit.z,unit.type==='cavalry' ? .95 : .8)).filter(Boolean);
  if (!points.length) {
    mergeField.hidden=true;
    return;
  }
  const xs=points.map(point=>point.x);
  const x=(Math.min(...xs)+Math.max(...xs))/2;
  const y=Math.min(...points.map(point=>point.y));
  mergeField.style.left=Math.max(36,Math.min(x,board.clientWidth-36))+'px';
  mergeField.style.top=Math.max(44,y-8)+'px';
  mergeField.hidden=false;
}

function trackHover(e) {
  if (!e.isPrimary || e.pointerType==='touch') return;
  hoverPointer=e.buttons ? null : {clientX:e.clientX,clientY:e.clientY};
  if (e.type==='pointermove' && !e.buttons && !touchAim) aim=null;
}
function updateTroopTooltip() {
  if (!hoverPointer || menu.open || squadSelection || !game.units.length) {
    tooltip.hidden=true;
    return;
  }
  const bounds=board.getBoundingClientRect();
  const x=hoverPointer.clientX-bounds.left, y=hoverPointer.clientY-bounds.top;
  const unit=x>=0 && y>=0 && x<bounds.width && y<bounds.height
    ? renderer.troopAt(hoverPointer,bounds,game.units) : null;
  tooltip.hidden=!unit;
  if (!unit) return;

  const type=unit.type??'soldier', level=unit.level??1;
  const stats=specializedTroopStats(unit,troopStats(type,level));
  const holding=type==='archer' && (unit.hold===true || ['waiting','guard'].includes(unit.order));
  const group=game.squads.find(squad=>squad.id===unit.squad);
  const value=n=>Number(n.toFixed(2));
  const values={
    health:`${value(unit.hp)} / ${stats.hp}`,
    damage:`${value(stats.attack)}${stats.archerBonus ? ` (+${stats.archerBonus} vs archers)` : ''}`,
    resistance:`${value(stats.resistance*100)}%`,
    range:`${value(holding ? stats.holdRange : stats.range)} tiles`,
    speed:`${value(stats.speed*(group ? formations[group.formation].speed : 1))} tiles/s`,
    interval:`${value(stats.interval)} s`
  };
  const role=unit.militia ? 'Militia' : unit.role==='engineer' ? 'Engineer'
    : SPECIALIZATIONS[type]?.[unit.role]?.name ?? type[0].toUpperCase()+type.slice(1);
  const title=`${role} · Lv ${level}`;
  const posture=unit.planted ? 'Pikes planted' : unit.planting ? 'Planting pikes' : unit.order==='waiting' ? 'At rally'
    : unit.order==='guard' ? 'Guarding' : holding ? 'Holding' : '';
  const side=names[unit.team]+(posture ? ' · '+posture : '')+(group ? ' · '+formations[group.formation].label : '');
  if (troopTitle.textContent!==title) troopTitle.textContent=title;
  if (troopTeam.textContent!==side) troopTeam.textContent=side;
  if (tooltip.dataset.team!==String(unit.team)) tooltip.dataset.team=unit.team;
  for (const field of statFields) {
    const text=values[field.dataset.stat];
    if (field.textContent!==text) field.textContent=text;
  }
  const width=tooltip.offsetWidth, height=tooltip.offsetHeight, gap=12;
  const left=x+gap+width<=bounds.width ? x+gap : x-gap-width;
  const top=y+gap+height<=bounds.height ? y+gap : y-gap-height;
  tooltip.style.left=Math.max(0,Math.min(left,bounds.width-width))+'px';
  tooltip.style.top=Math.max(0,Math.min(top,bounds.height-height))+'px';
}
function setZoom(level,e) {
  const nextZoom=Math.max(1,Math.min(maxZoom,level));
  if (nextZoom===zoom) return;
  renderer.zoomTo(nextZoom,e);
  zoom=nextZoom;
  zoomIn.disabled=zoom===maxZoom;
  zoomOut.disabled=zoomReset.disabled=zoom===1;
}
zoomIn.onclick=()=>setZoom(zoom*zoomStep);
zoomOut.onclick=()=>setZoom(zoom/zoomStep);
zoomReset.onclick=()=>setZoom(1);
board.addEventListener('wheel',e=>{
  if (!renderer || menu.open || e.ctrlKey || e.metaKey || !e.deltaY) return;
  e.preventDefault();
  const deltaUnit=e.deltaMode===1 ? 16 : e.deltaMode===2 ? board.clientHeight : 1;
  setZoom(zoom*Math.exp(-e.deltaY*deltaUnit*.002),e);
},{passive:false});
board.onpointerdown=e=>{
  trackHover(e);
  const middle=e.button===1;
  if (middle) e.preventDefault();
  if (!e.isPrimary || !renderer || gesture || (!middle && e.button!==0)) return;
  if (!middle) {
    boardPointerType=e.pointerType;
    suppressClick=false;
    if (squadSelection) return;
    if (canDeploy() && e.shiftKey && !inspecting) setInspection(true);
  }
  const unit=!middle && canDeploy() && renderer.troopAt(e,board.getBoundingClientRect(),game.units.filter(unit=>unit.team===team));
  const box=!middle && canDeploy() && (inspecting || (!unit && e.pointerType==='mouse'));
  if (!unit && !box && zoom===1) return;
  const panning=middle || (!box && !unit && e.pointerType==='touch');
  gesture={id:e.pointerId,pointerType:e.pointerType,x:e.clientX,y:e.clientY,button:e.button,unit:box ? null : unit,box,panning,waypoints:[]};
  board.setPointerCapture(e.pointerId);
  if (unit && e.pointerType==='touch' && !unit.militia && Number.isSafeInteger(unit.squad)) {
    gesture.holdTimer=setTimeout(()=>{
      suppressClick=true;
      endGesture(e);
      openSquadWheel(unit);
    },450);
  }
};
board.onpointerenter=trackHover;
board.onpointermove=e=>{
  trackHover(e);
  if (gesture?.id!==e.pointerId) return;
  const dx=e.clientX-gesture.x, dy=e.clientY-gesture.y;
  if (!gesture.moved) {
    if (Math.hypot(dx,dy)<5) return;
    gesture.moved=true;
    clearTimeout(gesture.holdTimer);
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
  else if (gesture.unit) gesture.point=pointAt(e);
  else if (gesture.panning) {
    renderer.panBy(dx,dy);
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
  const ids=new Set(e.shiftKey ? selectedAllies() : []);
  for (const unit of game.units) {
    if (unit.team!==team || unit.squad===undefined || ids.has(unit.squad)) continue;
    const point=renderer.project(unit.x,unit.z,unit.type==='cavalry' ? .95 : .8);
    if (point && point.x>=left && point.x<=right && point.y>=top && point.y<=bottom) ids.add(unit.squad);
  }
  if (ids.size) {
    selected=null;
    clearAim();
    noteUntil=0;
  }
  inspected=[...ids];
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
function finishGesture(e) {
  if (gesture.button===0 && e.button===0) {
    const {moved,unit,box,waypoints}=gesture;
    const point=unit ? pointAt(e) : null;
    suppressClick=Boolean(moved || (unit && !inspecting && (!point || deploymentAt(point).spawn==='home')));
    if (moved && box) selectInBox(e);
    else if (moved && unit) {
      const enemy=point && !waypoints.length && unit.squad!==undefined
        && renderer.troopAt(e,board.getBoundingClientRect(),game.units.filter(other=>other.team!==team));
      if (enemy) issue('attack',{squads:[unit.squad],target:enemy.id},'Attack order issued.');
      else moveSquad(unit,point,waypoints);
    }
  }
  endGesture();
}
board.onpointerup=e=>{
  if (gesture?.id===e.pointerId) finishGesture(e);
  trackHover(e);
};
board.onauxclick=e=>{if (e.button===1) e.preventDefault();};
board.onlostpointercapture=endGesture;
board.onpointercancel=e=>{hoverPointer=null;suppressClick=true;endGesture(e);};
board.onpointerleave=()=>{hoverPointer=null;};
// Pointer events report the first mouse-button press and the last release.
document.addEventListener('mousedown',e=>{
  if (e.button!==2) return;
  waypointContextMenu=Boolean((e.buttons&1) && gesture?.moved && gesture.unit);
  if (!waypointContextMenu) return;
  e.preventDefault();
  if (!canDeploy()) return;
  if (gesture.waypoints.length>=MAX_RALLY_WAYPOINTS) return note('A rally route can have up to '+MAX_RALLY_WAYPOINTS+' waypoints.');
  const point=pointAt(e);
  const waypoint=point && rallyWaypoint(game,point.x,point.z);
  if (!waypoint) return note('Choose clear ground for a waypoint.');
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
  if (!canDeploy()) return;
  e.preventDefault();
  if (e.pointerType==='touch' || (e.pointerType===undefined && boardPointerType==='touch')) return;
  const unit=friendlySquadAt(e);
  if (unit) openSquadWheel(unit);
  else if (squadSelection) cancelFieldOrder();
  else if (e.button===2 && !inspecting && selected==='archer' && !renderer.troopAt(e,board.getBoundingClientRect(),game.units)) {
    deployAt(e,selected,undefined,true);
  }
};
window.addEventListener('blur',()=>{hoverPointer=null;endGesture();cancelFieldOrder();});
document.addEventListener('pointerdown',e=>{
  if (e.target!==board && !squadWheel.contains(e.target) && e.target!==rotateBarricade) cancelFieldOrder();
});
board.onclick=e=>{
  if (!suppressClick || e.detail===0) fieldClick(e);
  suppressClick=false;
};
window.addEventListener('keydown',e=>{
  if (e.key==='Escape') {
    hoverPointer=null;
    suppressClick=Boolean(gesture);
    endGesture();
    cancelFieldOrder();
    clearAim();
    inspecting=false;
    inspected=[];
    selected=null;
    engineers=false;
  }
  if (!canDeploy() || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey
    || e.target.closest?.('input, textarea, select, [contenteditable]')) return;
  if (!e.repeat && e.key.toLowerCase()==='r' && squadSelection?.action==='barricade') {
    e.preventDefault();
    rotatePlacement();
    return;
  }
  if (e.target===board && selected && !inspecting && !squadSelection) {
    const keys={ArrowUp:[0,-1],ArrowDown:[0,1],ArrowLeft:[-1,0],ArrowRight:[1,0]};
    if (e.key==='Enter') {
      e.preventDefault();
      if (!e.repeat) deployAt(null,selected,aim??defaultAim());
      return;
    }
    if (Object.hasOwn(keys,e.key)) {
      e.preventDefault();
      const [x,z]=keys[e.key], side=team ? -1 : 1, from=aim??defaultAim();
      aim={x:Math.max(-W/2,Math.min(W/2,from.x+x*side)),z:Math.max(-H/2,Math.min(H/2,from.z+z*side))};
      touchAim=false;
      return;
    }
  }
  if (e.repeat) return;
  const type=Object.keys(squadKeys).find(type=>squadKeys[type]===e.key);
  if (!type) return;
  e.preventDefault();
  selectSquad(type);
  houses.find(h=>h.type===type)?.house.scrollIntoView({block:'nearest',inline:'nearest'});
});
el('options').onclick = () => {
  if (disconnectReason) return disconnected(disconnectReason);
  if (!playing()) return inviteLink ? invite() : lobby();
  if (game.winner !== null) return result();
  dialog('Match menu', 'You command the ' + names[team].toLowerCase() + ' castle.');
  action('Resume duel', () => menu.close());
  action('Leave duel', () => location.assign(location.pathname));
};
document.body.classList.toggle('red-player', team === 1);
let ticks = 0;
setInterval(() => {
  if (!playing() || team !== 0 || (opponent && menu.open)) return;
  opponent?.(game);
  step(game, .05);
  if (ready && ++ticks % 2 === 0) sendState();
}, 50);
function positionTowerControl(marker,x,z,y) {
  const point=renderer.project(x,z,y);
  marker.hidden=!point;
  if (!point) return;
  marker.style.left=point.x+'px';
  marker.style.top=point.y+'px';
}
function setLabel(node,text) {
  if (node.textContent!==text) node.textContent=text;
}
function updateField() {
  const enabled=canDeploy() && Boolean(renderer);
  if (!renderer) return;
  const wave=Number.isFinite(game.nextWaveAt) ? Math.max(0,Math.ceil(game.nextWaveAt-game.time-1e-8)) : null;
  setLabel(waveClock,wave===null ? 'Wave paused' : `Wave ${wave}s`);
  for (const tower of game.towers) {
    const button=towerButtons[tower.id];
    const cooldown=Math.max(0,Math.ceil(tower.readyAt-game.time-1e-8));
    const owner=names[tower.owner]??'Neutral';
    const capture=tower.capturing!==null ? `${names[tower.capturing]} ${Math.floor(tower.progress*100/TOWER_CAPTURE_TIME)}%` : '';
    const readiness=cooldown ? `${cooldown}s` : tower.owner!==null && !tower.contested ? 'Ready' : '';
    const name=tower.id==='west' ? 'West tower' : 'East tower';
    const detail=[name,owner,tower.contested ? 'Contested' : '',capture,readiness].filter(Boolean).join(' · ');
    button.disabled=!enabled;
    if (button.getAttribute('aria-label')!==detail) button.setAttribute('aria-label',detail);
    positionTowerControl(button,tower.x+Math.sign(tower.x)*2.8,tower.z,1.8);
  }
}
function frame(now) {
  let squad=[], record;
  if (squadSelection) {
    const id=squadSelection.unit.squad;
    record=game.squads.find(group=>group.team===team && group.id===id);
    squad=game.units.filter(unit=>unit.squad===id && unit.team===team && unit.hp>0);
    if (!canDeploy() || !record || !squad.length || (squadSelection.action==='barricade' && !squad.some(unit=>unit.engineerReady))) cancelFieldOrder();
  }
  const preview=fieldPreview();
  updateDeployment(preview);
  const inspection=updateInspection();
  renderer?.draw(game,team,preview,inspection);
  updateMergeControl(inspection);
  updateSquadWheel(squad,record);
  updateField();
  if (renderer) updateTroopTooltip();
  for (const [i,id] of ['blue','red'].entries()) {
    el(id).firstChild.nodeValue = Math.ceil(game.hp[i]) + ' ';
    el(id+'bar').style.width = (100*game.hp[i]/CASTLE_HP) + '%';
  }
  updateVillage(houses,game,team,selected,playing() && game.winner===null,engineers);
  const seconds = Math.floor(game.time);
  el('clock').textContent = [Math.floor(seconds/60),seconds%60].map(n => String(n).padStart(2,'0')).join(':');
  if (now > noteUntil) {
    const text=deploymentHint(preview);
    if (hint.textContent!==text) hint.textContent=text;
  }
  if (playing() && game.winner !== null && !ended) result();
  requestAnimationFrame(frame);
}
lobby();
requestAnimationFrame(frame);
