import {create, step, snapshot, CASTLE_HP, DEPLOY_LINE, W, H, troopStats, squadCount, deploymentPreview,
  rallyGoal, sameTroopGroup, TOWER_CAPTURE_TIME, barricadePreview} from './game.js?v=orders4';
import {SPECIALIZATIONS, specializedTroopStats} from './specializations.js?v=strategy1';
import {formations, formationSlots, supportsFormation} from './formations.js?v=tactical1';
import {executeOrder, hostOrders, RULES_VERSION} from './duel-orders.js?v=orders4';
import {battlefield} from './art.js?v=orders4';
import {village, updateVillage, squadKeys} from './village.js?v=orders4';
import {connect, request} from './peer.js?v=rooms1';
import {createOpponent} from './opponent.js?v=orders4';

const el = id => document.getElementById(id);
const menu = el('menu'), actions = el('actions'), board = el('board'), hint = el('hint'), waveClock=el('wave-clock');
const zoomIn = el('zoom-in'), zoomOut = el('zoom-out'), zoomReset = el('zoom-reset');
const tooltip = el('troop-stats');
const fieldOrder = el('field-order'), orientation = el('orientation'), buildButton = el('build');
const towerButtons = Object.fromEntries(['west','east'].map(id=>[id,el(id+'-tower')]));
const troopTitle = tooltip.querySelector('strong'), troopTeam = tooltip.querySelector('.troop-team');
const statFields = tooltip.querySelectorAll('[data-stat]');
const maxZoom = 3, zoomStep = 1.25;
let zoom = 1, gesture = null, suppressClick = false, hoverPointer = null;
const inviteId = new URLSearchParams(location.search).get('room');
const publicHosting = location.protocol === 'https:';
const team = inviteId ? 1 : 0;
const names = ['Blue', 'Red'];
const squadNames = {soldier:'Soldiers',archer:'Archers',cavalry:'Cavalry'};
let game = create(), send, inviteLink, disconnectReason, ended = false;
let myVote = false, theirVote = false, renderer;
let noteUntil = 0;
let selected = null;
let staged = null, fieldSquad = null, dragPointer = null, engineers = false;
let aim=null, touchAim=false, boardPointerType='', holdArchers=false;
let inspecting=false, inspected=[], inspectionKey='';
const chosenFormation={soldier:'free',archer:'free',cavalry:'free'};
const deploymentPanel=el('deployment-options'), confirmDeploy=el('confirm-deploy');
const inspectButton=el('inspect-mode'), squadList=el('squad-list');
const reformChoice=el('reform-choice'), mergeChoice=el('merge-choice');
const selectionBox=el('selection-box'), mergeAll=el('merge-all');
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
  pikes:'Choose one of your pikeman squads.',
  barricade:'Choose a clear footprint near your engineers.'
};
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
  if (preview.goal) return preview.goal.destination==='point' ? 'Release to rally here.' : 'Release to order troops to '+destinationName(preview.goal.destination)+'.';
  if (fieldOrder.value==='escort') return fieldSquad===null ? 'Select your shieldbearers.' : 'Select the friendly squad to escort.';
  if (fieldOrder.value==='plant' || fieldOrder.value==='unplant') return 'Select your pikemen.';
  if (fieldOrder.value==='barricade') return fieldSquad===null ? 'Select your engineers.' : 'Tap a footprint near your engineers, then press Build.';
  if (inspecting) return inspected.some(id=>game.squads.some(squad=>squad.id===id && squad.team===team))
    ? 'Click ground to rally, or click an enemy to attack.'
    : 'Click a squad or drag a box around your squads.';
  if (Object.values(game.villages[team]).every(house=>house.level===0)) return 'Spend your starting upgrade to unlock a troop.';
  if (!selected) return 'Select a reserve to deploy, or drag a troop to rally.';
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
function issue(action,args={},success) {
  if (!canDeploy()) return false;
  const command={action,...args};
  if (team===1) {
    const id=++orderSerial;
    pendingOrders.set(id,{action,success});
    send({type:'order',id,round,...command});
    note('Waiting for the host…');
    return false;
  }
  return applyOrderResult(action,executeOrder(game,team,command),success);
}
function applyOrderResult(action,{ok,reason,squadId},success) {
  if (!ok) {
    note(reason??commandFailures[action]);
    return false;
  }
  if (action==='deploy') clearAim();
  if (['escort','pikes','barricade'].includes(action)) cancelFieldOrder();
  if (action==='reform' || action==='merge') inspected=[squadId];
  if (success) note(success);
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
  fieldOrder.value='';
  fieldSquad=null;
  staged=null;
}
function resetControls() {
  selected=staged=dragPointer=null;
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
  orientation.value='x';
  cancelFieldOrder();
}
function dialog(title, description) {
  hoverPointer = null;
  clearAim();
  endGesture();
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
    const {action,success}=pendingOrders.get(msg.id);
    pendingOrders.delete(msg.id);
    applyOrderResult(action,msg,success);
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
function fieldClick(e) {
  if (!canDeploy()) return;
  if (inspecting) {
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
  if (!fieldOrder.value) {
    if ((e.pointerType || boardPointerType)==='touch' && selected) {
      aim=pointAt(e);
      touchAim=Boolean(aim);
      noteUntil=0;
      return;
    }
    return deployAt(e);
  }
  const point=pointAt(e);
  if (!point) return;
  if (fieldOrder.value==='barricade' && fieldSquad!==null) {
    staged={x:point.x,z:point.z};
    noteUntil=0;
    return;
  }
  const unit=renderer.troopAt(e,board.getBoundingClientRect(),game.units);
  if (!unit || unit.team!==team || unit.militia) return note('Choose a friendly trained squad.');
  if (fieldOrder.value==='plant' || fieldOrder.value==='unplant') {
    if (issue('pikes',{squad:unit.squad,planted:fieldOrder.value==='plant'})) cancelFieldOrder();
    return;
  }
  if (fieldOrder.value==='barricade') {
    if (!unit.engineerReady) return note('Choose engineers with a barricade available.');
    fieldSquad=unit.squad;
  } else if (fieldSquad===null) {
    if (unit.role!=='shieldbearer') return note('Choose one of your shieldbearer squads.');
    fieldSquad=unit.squad;
  } else if (issue('escort',{squad:fieldSquad,target:unit.squad})) cancelFieldOrder();
  noteUntil=0;
}
function fieldPreview() {
  if (!renderer || !canDeploy()) return {};
  if (gesture?.moved && gesture.unit) {
    const {unit,point}=gesture;
    const highlight={troopGroup:unit};
    if (!point) return highlight;
    const goal=rallyGoal(game,team,point.x,point.z);
    const living=game.units.find(other=>other.id===unit.id) ?? game.units.find(other=>sameTroopGroup(other,unit));
    return goal && living ? {...highlight,goal,route:[living,goal]} : {...highlight,blocked:point};
  }
  const hover=dragPointer??hoverPointer;
  const hasReserve=selected && game.villages[team][selected].stock.length;
  const point=staged??aim??(hover && pointAt(hover))??(document.activeElement===board && selected ? defaultAim() : null);
  if (fieldOrder.value==='barricade' && fieldSquad!==null) {
    return point ? {fieldSquad,barricade:barricadePreview(game,team,fieldSquad,point.x,point.z,orientation.value)} : {fieldSquad};
  }
  if (inspecting || fieldOrder.value || !hasReserve) return {fieldSquad};
  if (!point) return {lanes:true};
  const formation=previewAt(deploymentAt(point),selected);
  return formation ? {...formation,lanes:true,hold:selected==='archer' && holdArchers}
    : {blocked:point,lanes:true,reason:commandFailures.deploy};
}
fieldOrder.onchange=()=>{
  inspecting=false;
  clearAim();
  fieldSquad=null;
  staged=null;
  noteUntil=0;
};
buildButton.onclick=()=>{
  if (!staged) return;
  if (issue('barricade',{...staged,squad:fieldSquad,orientation:orientation.value})) {
    staged=null;
    cancelFieldOrder();
  }
};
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
  const visible=Boolean(selected && canDeploy() && !inspecting);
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

function connectedSelection(squads,pairs) {
  if (squads.length<2) return false;
  const ids=new Set(squads.map(squad=>squad.id)), connected=new Set([squads[0].id]);
  for (const id of connected) for (const [first,second] of pairs) {
    if (id===first && ids.has(second)) connected.add(second);
    if (id===second && ids.has(first)) connected.add(first);
  }
  return connected.size===ids.size;
}

function updateInspection() {
  inspectButton.disabled=!canDeploy();
  inspectButton.setAttribute('aria-pressed',String(inspecting));
  el('squad-orders').hidden=!inspecting;
  if (!inspecting) return [];
  const byId=new Map(game.squads.map(squad=>[squad.id,squad]));
  inspected=inspected.filter(id=>byId.has(id));
  const selection=inspected.map(id=>byId.get(id));
  const squad=selection.length===1 ? selection[0] : null;
  const own=squad?.team===team;
  const pairs=game.mergeable??[];
  const matches=own ? pairs.filter(pair=>pair.includes(squad.id)).map(pair=>pair.find(id=>id!==squad.id)) : [];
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
      setOptions(mergeChoice,list.filter(([id])=>matches.includes(id)),'No squad ready to merge');
    }
  }
  mergeAll.hidden=selection.length<2;
  mergeAll.disabled=!canDeploy() || !selection.every(group=>group.team===team) || !connectedSelection(selection,pairs);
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

function trackHover(e) {
  if (!e.isPrimary || e.pointerType==='touch') return;
  hoverPointer=e.buttons ? null : {clientX:e.clientX,clientY:e.clientY};
  if (e.type==='pointermove' && !e.buttons && !touchAim) aim=null;
}
function updateTroopTooltip() {
  if (!hoverPointer || menu.open || !game.units.length) {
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
  board.classList.toggle('is-zoomed',zoom>1);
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
  if (!e.isPrimary || e.button!==0) return;
  boardPointerType=e.pointerType;
  suppressClick=false;
  if (canDeploy() && e.shiftKey && !inspecting) setInspection(true);
  const box=canDeploy() && inspecting;
  const unit=canDeploy() && renderer?.troopAt(e,board.getBoundingClientRect(),game.units.filter(unit=>unit.team===team));
  gesture={id:e.pointerId,x:e.clientX,y:e.clientY,unit,box};
  if (box || unit || zoom>1) board.setPointerCapture(e.pointerId);
};
board.onpointerenter=trackHover;
board.onpointermove=e=>{
  trackHover(e);
  if (gesture?.id!==e.pointerId) return;
  const dx=e.clientX-gesture.x, dy=e.clientY-gesture.y;
  if (!gesture.moved) {
    if (Math.hypot(dx,dy)<5) return;
    gesture.moved=true;
    if (gesture.box) board.classList.add('is-selecting');
    else if (!gesture.unit && zoom===1) return;
    else board.classList.add(gesture.unit ? 'is-ordering' : 'is-panning');
    if (gesture.unit && !gesture.box) {
      cancelFieldOrder();
      clearAim();
    }
    noteUntil=0;
  }
  if (gesture.box) showSelection(e);
  else if (gesture.unit) gesture.point=pointAt(e);
  else if (zoom>1) {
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
  inspected=[...ids];
}
function endGesture(e) {
  if (e && gesture?.id!==e.pointerId) return;
  const captured=gesture?.id;
  gesture=null;
  if (captured!==undefined && board.hasPointerCapture(captured)) board.releasePointerCapture(captured);
  selectionBox.hidden=true;
  board.classList.remove('is-panning','is-ordering','is-selecting');
}
board.onpointerup=e=>{
  if (gesture?.id===e.pointerId) {
    const {moved,unit,box}=gesture;
    const point=pointAt(e);
    suppressClick=Boolean(moved || (unit && !inspecting && !fieldOrder.value && (!point || deploymentAt(point).spawn==='home')));
    if (moved && box) selectInBox(e);
    else if (moved && unit) {
      const goal=point && rallyGoal(game,team,point.x,point.z);
      const enemy=point && unit.squad!==undefined
        && renderer.troopAt(e,board.getBoundingClientRect(),game.units.filter(other=>other.team!==team));
      if (enemy) issue('attack',{squads:[unit.squad],target:enemy.id},'Attack order issued.');
      else if (!goal) note(commandFailures.redirect);
      else issue('redirect',{unit:unit.id,squad:unit.squad,wave:unit.wave,x:point.x,z:point.z},
        goal.destination==='point' ? 'Rally point set.' : 'Troops ordered to '+destinationName(goal.destination)+'.');
    }
    endGesture(e);
  }
  trackHover(e);
};
board.onlostpointercapture=endGesture;
board.onpointercancel=e=>{hoverPointer=null;suppressClick=true;endGesture(e);};
board.onpointerleave=()=>{hoverPointer=null;};
board.oncontextmenu=e=>{
  if (!canDeploy()) return;
  e.preventDefault();
  if (e.button===2 && e.pointerType!=='touch' && boardPointerType!=='touch' && selected==='archer' && !fieldOrder.value) {
    deployAt(e,selected,undefined,true);
  }
};
window.addEventListener('blur',()=>{hoverPointer=null;endGesture();});
board.onclick=e=>{
  if (!suppressClick) fieldClick(e);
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
  if (e.target===board && selected && !inspecting && !fieldOrder.value) {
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
function updateField(preview) {
  const enabled=canDeploy() && Boolean(renderer);
  const onField=game.units.filter(unit=>unit.team===team && !unit.militia);
  const hasEngineers=onField.some(unit=>unit.engineerReady);
  const hasPikes=onField.some(unit=>unit.role==='pikeman');
  const hasShields=onField.some(unit=>unit.role==='shieldbearer');
  if (fieldSquad!==null && !onField.some(unit=>unit.squad===fieldSquad)) {
    cancelFieldOrder();
    staged=null;
  }
  fieldOrder.disabled=!enabled;
  el('specialist-controls').hidden=!(hasEngineers || hasPikes || hasShields) && !fieldOrder.value;
  el('orientation-label').hidden=buildButton.hidden=fieldOrder.value!=='barricade' || fieldSquad===null;
  buildButton.disabled=!enabled || !staged || !preview.barricade?.legal;
  const unavailable={escort:!hasShields,plant:!hasPikes,unplant:!hasPikes,barricade:!hasEngineers};
  for (const option of fieldOrder.options) option.disabled=Boolean(unavailable[option.value]);
  if (!renderer) return;
  const wave=Math.max(0,Math.ceil(game.nextWaveAt-game.time-1e-8));
  setLabel(waveClock,`Wave ${wave}s`);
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
  const preview=fieldPreview();
  updateDeployment(preview);
  renderer?.draw(game,team,preview,updateInspection());
  updateField(preview);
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
