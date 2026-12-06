import {create, step, deploy, upgrade, CASTLE_HP, troopStats, deploymentPreview,
  rallyGoal, redirect, sameTroopGroup, rushTraining, TOWER_CAPTURE_TIME, chooseSpecialization, orderEscort, setPikes,
  placeBarricade, barricadePreview} from './game.js?v=direct1';
import {SPECIALIZATIONS, specializedTroopStats} from './specializations.js?v=strategy1';
import {battlefield} from './art.js?v=direct1';
import {village, updateVillage, squadKeys} from './village.js?v=direct1';
import {connect, request} from './peer.js?v=rooms1';
import {createOpponent} from './opponent.js?v=direct1';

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
const protocol = 2;
let game = create(), send, inviteLink, disconnectReason, ended = false;
let myVote = false, theirVote = false, renderer;
let noteUntil = 0;
let selected = null;
let staged = null, fieldSquad = null, dragPointer = null, engineers = false;
let previewKey, previewValue;
let opponent = null;
const playing = () => Boolean(opponent || send);
const canDeploy = () => playing() && !menu.open && game.winner===null;
const commandFailures = {
  deploy:'The formation is blocked or the squad is unavailable.',
  upgrade:'That upgrade is unavailable.',
  rush:'A full charge and training squad are required.',
  specialize:'That specialization is unavailable.',
  redirect:'Choose a rally point on clear ground, a tower, or a castle.',
  escort:'Choose a different friendly squad to escort.',
  pikes:'Choose one of your pikeman squads.',
  barricade:'Choose a clear footprint near your engineers.'
};
const commands = {
  deploy:(side,m)=>deploy(game,side,m.x,m.z,m.troop,false,{spawn:m.spawn,engineer:m.engineer}),
  upgrade:(side,m)=>upgrade(game,side,m.troop),
  rush:(side,m)=>rushTraining(game,side,m.troop),
  specialize:(side,m)=>chooseSpecialization(game,side,m.troop,m.role),
  redirect:(side,m)=>redirect(game,side,m.unit,m.x,m.z,m.squad,m.wave),
  escort:(side,m)=>orderEscort(game,side,m.squad,m.target),
  pikes:(side,m)=>setPikes(game,side,m.squad,m.planted),
  barricade:(side,m)=>placeBarricade(game,side,m.squad,m.x,m.z,m.orientation)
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
  if (selected!==type) engineers=false;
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
  if (Object.values(game.villages[team]).every(house=>house.level===0)) return 'Spend your starting upgrade to unlock a troop.';
  if (!selected) return 'Select a reserve to deploy, or drag a troop to rally.';
  if (!game.villages[team][selected].stock.length) return squadNames[selected]+' selected · Training';
  if (preview.destination) return 'Deploy toward '+destinationName(preview.destination)+'.';
  return (engineers ? 'Engineers' : squadNames[selected])+' selected · Choose a home lane or an owned tower.';
}
function destinationName(destination) {
  return destination==='castle' ? 'the enemy castle' : 'the '+destination+' tower';
}
function note(text) {
  hint.textContent = text;
  noteUntil = performance.now() + 2200;
}
function issue(action, args={}) {
  if (!canDeploy()) return false;
  if (team===1) {
    send({type:'command',action,args});
    return true;
  }
  const ok=commands[action](team,args);
  if (!ok) note(commandFailures[action]);
  return ok;
}
function cancelFieldOrder() {
  fieldOrder.value='';
  fieldSquad=null;
  staged=null;
}
function resetControls() {
  selected=staged=dragPointer=null;
  engineers=false;
  endGesture();
  previewKey=previewValue=undefined;
  orientation.value='x';
  cancelFieldOrder();
}
function dialog(title, description) {
  hoverPointer = null;
  dragPointer = null;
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
    el('players').textContent = names[team] + ' · Connected';
    menu.close();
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
  inviteLink = null;
  disconnectReason = reason;
  el('players').textContent = 'Disconnected';
  dialog('Duel unavailable', reason);
  action('New duel', () => location.assign(location.pathname));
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
    reset();
    send({type:'restart'});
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
    send({type:'rematch'});
    result();
    rematch();
  });
}
function receive(msg) {
  if (!send || !msg || typeof msg!=='object') return;
  if (team===0 && msg.type==='command' && typeof msg.action==='string' && Object.hasOwn(commands,msg.action) && msg.args && typeof msg.args==='object') {
    if (!commands[msg.action](1,msg.args)) send({type:'command-failed',action:msg.action});
  }
  if (team===1 && msg.type==='command-failed' && typeof msg.action==='string' && Object.hasOwn(commandFailures,msg.action)) note(commandFailures[msg.action]);
  if (team === 1 && msg.type === 'state') {
    if (msg.protocol!==protocol || !Array.isArray(msg.game?.towers)) {
      return disconnected('Both players need the direct battlefield controls update. Refresh and create a new room.');
    }
    game = msg.game;
  }
  if (team === 1 && msg.type === 'restart') reset();
  if (msg.type === 'rematch' && game.winner !== null) {
    theirVote = true;
    result();
    rematch();
  }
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
  const engineer=engineers && type==='soldier';
  const key=[game.time,game.serial,game.units.length,x,z,type,spawn,engineer].join('|');
  if (key!==previewKey) {
    previewKey=key;
    previewValue=deploymentPreview(game,team,x,z,type,false,{spawn,engineer});
  }
  return previewValue;
}
function deployAt(e,type=selected,tower) {
  if (!canDeploy()) return;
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
  const preview=previewAt(placement,type);
  if (!preview) return note(commandFailures.deploy);
  if (issue('deploy',{...placement,troop:type,engineer:engineers && type==='soldier'})) {
    note('Squad deployed toward '+destinationName(preview.destination)+'.');
  }
}
function fieldClick(e) {
  if (!canDeploy()) return;
  if (!fieldOrder.value) return deployAt(e);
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
  const point=staged??(hover && pointAt(hover));
  if (fieldOrder.value==='barricade' && fieldSquad!==null) {
    return point ? {fieldSquad,barricade:barricadePreview(game,team,fieldSquad,point.x,point.z,orientation.value)} : {fieldSquad};
  }
  if (fieldOrder.value || !hasReserve) return {fieldSquad};
  if (!point) return {lanes:true};
  const formation=previewAt(deploymentAt(point),selected);
  return formation ? {...formation,lanes:true} : {blocked:point,lanes:true};
}
fieldOrder.onchange=()=>{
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
  button.onclick=e=>deployAt(e,selected,game.towers.find(tower=>tower.id===id));
}
function trackHover(e) {
  if (!e.isPrimary || e.pointerType==='touch') return;
  hoverPointer=e.buttons ? null : {clientX:e.clientX,clientY:e.clientY};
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
  const holding=type==='archer' && unit.hold===true;
  const value=n=>Number(n.toFixed(2));
  const values={
    health:`${value(unit.hp)} / ${stats.hp}`,
    damage:`${value(stats.attack)}${stats.archerBonus ? ` (+${stats.archerBonus} vs archers)` : ''}`,
    resistance:`${value(stats.resistance*100)}%`,
    range:`${value(holding ? stats.holdRange : stats.range)} tiles`,
    speed:`${value(stats.speed)} tiles/s`,
    interval:`${value(stats.interval)} s`
  };
  const role=unit.militia ? 'Militia' : unit.role==='engineer' ? 'Engineer'
    : SPECIALIZATIONS[type]?.[unit.role]?.name ?? type[0].toUpperCase()+type.slice(1);
  const title=`${role} · Lv ${level}`;
  const posture=unit.planted ? 'Pikes planted' : unit.planting ? 'Planting pikes' : unit.order==='waiting' ? 'At rally'
    : unit.order==='guard' ? 'Guarding' : holding ? 'Holding' : '';
  const side=names[unit.team]+(posture ? ' · '+posture : '');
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
  suppressClick=false;
  const unit=canDeploy() && renderer?.troopAt(e,board.getBoundingClientRect(),game.units.filter(unit=>unit.team===team));
  if (!unit && zoom===1) return;
  gesture={id:e.pointerId,x:e.clientX,y:e.clientY,unit};
  board.setPointerCapture(e.pointerId);
};
board.onpointerenter=trackHover;
board.onpointermove=e=>{
  trackHover(e);
  if (gesture?.id!==e.pointerId) return;
  const dx=e.clientX-gesture.x, dy=e.clientY-gesture.y;
  if (!gesture.moved) {
    if (Math.hypot(dx,dy)<5) return;
    gesture.moved=true;
    board.classList.add(gesture.unit ? 'is-ordering' : 'is-panning');
    if (gesture.unit) cancelFieldOrder();
    noteUntil=0;
  }
  if (gesture.unit) gesture.point=pointAt(e);
  else {
    renderer.panBy(dx,dy);
    gesture.x=e.clientX;
    gesture.y=e.clientY;
  }
};
function endGesture(e) {
  if (e && gesture?.id!==e.pointerId) return;
  const captured=gesture?.id;
  gesture=null;
  if (captured!==undefined && board.hasPointerCapture(captured)) board.releasePointerCapture(captured);
  board.classList.remove('is-panning','is-ordering');
}
board.onpointerup=e=>{
  if (gesture?.id===e.pointerId) {
    const {moved,unit}=gesture;
    const point=pointAt(e);
    suppressClick=Boolean(moved || (unit && !fieldOrder.value && (!point || deploymentAt(point).spawn==='home')));
    if (moved && unit) {
      const goal=point && rallyGoal(game,team,point.x,point.z);
      if (!goal) note(commandFailures.redirect);
      else if (issue('redirect',{unit:unit.id,squad:unit.squad,wave:unit.wave,x:point.x,z:point.z})) {
        note(goal.destination==='point' ? 'Rally point set.' : 'Troops ordered to '+destinationName(goal.destination)+'.');
      }
    }
    endGesture(e);
  }
  trackHover(e);
};
board.onlostpointercapture=endGesture;
board.onpointercancel=e=>{hoverPointer=null;endGesture(e);};
board.onpointerleave=()=>{hoverPointer=null;};
board.oncontextmenu=e=>{if (canDeploy()) e.preventDefault();};
window.addEventListener('blur',()=>{hoverPointer=null;endGesture();});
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
  }
  if (!canDeploy() || e.defaultPrevented || e.repeat || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey
    || e.target.closest?.('input, textarea, select, [contenteditable]')) return;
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
  if (send && ++ticks % 2 === 0) send({type:'state',protocol,game});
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
  renderer?.draw(game,team,preview);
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
