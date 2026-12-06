import {create, step, deploy, upgrade, CASTLE_HP, CASTLE_Z, troopStats, deploymentPreview,
  march, rushTraining, setRally, TOWER_CAPTURE_TIME, chooseSpecialization, orderEscort, setPikes,
  placeBarricade, barricadePreview} from './game.js?v=strategy1';
import {SPECIALIZATIONS, specializedTroopStats} from './specializations.js?v=strategy1';
import {battlefield} from './art.js?v=strategy1';
import {village, updateVillage, squadKeys} from './village.js?v=strategy1';
import {connect, request} from './peer.js';
import {createOpponent} from './opponent.js?v=strategy1';

const el = id => document.getElementById(id);
const menu = el('menu'), actions = el('actions'), board = el('board'), hint = el('hint');
const zoomIn = el('zoom-in'), zoomOut = el('zoom-out'), zoomReset = el('zoom-reset');
const tooltip = el('troop-stats');
const from = el('deploy-from'), objective = el('objective'), approach = el('approach');
const deployButton = el('deploy'), marchButton = el('march'), rallyButton = el('move-rally');
const fieldOrder = el('field-order'), orientation = el('orientation'), buildButton = el('build');
const towerButtons = Object.fromEntries(['west','east'].map(id=>[id,el(id+'-tower')]));
const troopTitle = tooltip.querySelector('strong'), troopTeam = tooltip.querySelector('.troop-team');
const statFields = tooltip.querySelectorAll('[data-stat]');
const maxZoom = 3, zoomStep = 1.25;
let zoom = 1, pan = null, panned = false, hoverPointer = null;
const inviteId = new URLSearchParams(location.search).get('room');
const publicHosting = location.protocol === 'https:';
const team = inviteId ? 1 : 0;
const names = ['Blue', 'Red'];
const squadNames = {soldier:'Soldiers',archer:'Archers',cavalry:'Cavalry'};
const protocol = 1;
let game = create(), send, inviteLink, disconnectReason, ended = false;
let myVote = false, theirVote = false, renderer;
let noteUntil = 0;
let selected = null;
let staged = null, fieldSquad = null, movingRally = false, dragPointer = null;
let previewKey, previewValue;
let opponent = null;
const playing = () => Boolean(opponent || send);
const canDeploy = () => playing() && !menu.open && game.winner===null;
const commandFailures = {
  deploy:'The formation is blocked or the squad is unavailable.',
  upgrade:'That upgrade is unavailable.',
  rush:'A full charge and training squad are required.',
  specialize:'That specialization is unavailable.',
  rally:'Choose open ground in your home third.',
  march:'No squads are assembled at the rally flag.',
  escort:'Choose a different friendly squad to escort.',
  pikes:'Choose one of your pikeman squads.',
  barricade:'Choose a clear footprint near your engineers.'
};
const commands = {
  deploy:(side,m)=>deploy(game,side,m.x,m.z,m.troop,m.hold,m.options),
  upgrade:(side,m)=>upgrade(game,side,m.troop),
  rush:(side,m)=>rushTraining(game,side,m.troop),
  specialize:(side,m)=>chooseSpecialization(game,side,m.troop,m.role),
  rally:(side,m)=>setRally(game,side,m.x,m.z),
  march:(side,m)=>march(game,side,m.destination),
  escort:(side,m)=>orderEscort(game,side,m.squad,m.target),
  pikes:(side,m)=>setPikes(game,side,m.squad,m.planted),
  barricade:(side,m)=>placeBarricade(game,side,m.squad,m.x,m.z,m.orientation)
};
const houses = village(el('houses'),team,{
  onSelect:selectSquad,
  onDrop:(type,e)=>{
    dragPointer=null;
    if(document.elementFromPoint(e.clientX,e.clientY)===board) stageDeployment(e,type);
  },
  onDrag:e=>{
    dragPointer=e && document.elementFromPoint(e.clientX,e.clientY)===board ? e : null;
  },
  onUpgrade:type=>issue('upgrade',{troop:type}),
  onRush:type=>issue('rush',{troop:type}),
  onSpecialize:(type,role)=>issue('specialize',{troop:type,role})
});
try {renderer = battlefield(board);} catch { /* Display a rendering error in the lobby. */ }
el('map-zoom').hidden = !renderer;

function selectSquad(type) {
  if (game.villages[team][type].level===0) return note('Unlock '+squadNames[type].toLowerCase()+' in your village.');
  if (selected!==type) staged=null;
  selected=type;
  if (type!=='soldier' && approach.value==='engineer' || type!=='archer' && approach.value==='hold') approach.value='direct';
  cancelFieldOrder();
  noteUntil=0;
}
function deploymentHint(preview) {
  if (!playing()) return 'Open the match menu to play.';
  if (movingRally) return 'Tap open ground in your home third to move the rally flag.';
  if (fieldOrder.value==='escort') return fieldSquad===null ? 'Select your shieldbearers.' : 'Select the friendly squad to escort.';
  if (fieldOrder.value==='plant' || fieldOrder.value==='unplant') return 'Select your pikemen.';
  if (fieldOrder.value==='barricade') return fieldSquad===null ? 'Select your engineers.' : 'Tap a footprint near your engineers, then press Build.';
  if (Object.values(game.villages[team]).every(house=>house.level===0)) return 'Spend your starting upgrade to unlock a troop.';
  if (!selected) return 'Select or drag a squad from your village.';
  if (!game.villages[team][selected].stock.length) return squadNames[selected]+' selected · Training';
  if (from.value!=='home') {
    const tower=game.towers.find(tower=>tower.id===from.value);
    if (tower.owner!==team) return 'Choose Home or a tower you control.';
    if (tower.contested) return 'Clear the contested tower to deploy there.';
    if (tower.readyAt>game.time+1e-8) return 'The tower is on cooldown. You can still deploy from home.';
  }
  if (staged) return preview?.positions ? 'Review the formation and route, then press Deploy.' : 'Tap a clear spot for the formation.';
  return squadNames[selected]+' selected · '+(from.value==='home' ? 'Tap home ground' : 'Tap inside the tower spawn ring')+' to preview.';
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
  movingRally=false;
}
function resetControls() {
  selected=staged=dragPointer=null;
  previewKey=previewValue=undefined;
  from.value='home';
  objective.value='castle';
  approach.value='direct';
  orientation.value='x';
  cancelFieldOrder();
}
function dialog(title, description) {
  hoverPointer = null;
  dragPointer = null;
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
    const {publicRoom} = await import('./public-room.js?v=strategy1');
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
      return disconnected('Both players need the battlefield strategy update. Refresh and create a new room.');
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
function deploymentOptions() {
  return {destination:objective.value,spawn:from.value,rally:approach.value==='rally',engineer:approach.value==='engineer'};
}
function previewAt(point,type=selected) {
  const options=deploymentOptions(), hold=approach.value==='hold';
  const key=[game.time,game.serial,game.units.length,point.x,point.z,type,hold,options.destination,options.spawn,options.rally,options.engineer].join('|');
  if (key!==previewKey) {
    previewKey=key;
    previewValue=deploymentPreview(game,team,point.x,point.z,type,hold,options);
  }
  return previewValue;
}
function stageDeployment(e,type=selected) {
  if (!canDeploy()) return;
  if (!type) return note(deploymentHint());
  const p=renderer.point(e);
  if (!game.villages[team][type].stock.length) return note('That house is still training.');
  if (!p) return;
  staged={x:p.x,z:p.z};
  if (!previewAt(staged,type)) return note(commandFailures.deploy);
  noteUntil=0;
}
function fieldClick(e) {
  if (!canDeploy()) return;
  const point=renderer.point(e);
  if (!point) return;
  if (movingRally) {
    if (issue('rally',point)) cancelFieldOrder();
    return;
  }
  if (!fieldOrder.value) return stageDeployment(e);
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
  const hover=dragPointer??hoverPointer;
  const point=staged??(hover && renderer.point(hover));
  if (movingRally || !point) return {fieldSquad};
  if (fieldOrder.value==='barricade' && fieldSquad!==null) {
    return {fieldSquad,barricade:barricadePreview(game,team,fieldSquad,point.x,point.z,orientation.value)};
  }
  if (fieldOrder.value || !selected || !game.villages[team][selected].stock.length) return {fieldSquad};
  const formation=previewAt(point);
  return formation ? {...formation,fieldSquad} : {blocked:point,fieldSquad};
}
deployButton.onclick=()=>{
  if (!staged || !previewAt(staged)) return;
  if (issue('deploy',{...staged,troop:selected,hold:approach.value==='hold',options:deploymentOptions()})) staged=null;
};
marchButton.onclick=()=>{
  if (issue('march',{destination:objective.value})) note('Rallied squads are marching.');
};
rallyButton.onclick=()=>{
  const next=!movingRally;
  cancelFieldOrder();
  movingRally=next;
  staged=null;
  noteUntil=0;
};
fieldOrder.onchange=()=>{
  fieldSquad=null;
  staged=null;
  movingRally=false;
  noteUntil=0;
};
buildButton.onclick=()=>{
  if (!staged) return;
  if (issue('barricade',{...staged,squad:fieldSquad,orientation:orientation.value})) {
    staged=null;
    cancelFieldOrder();
  }
};
from.onchange=()=>{staged=null;noteUntil=0;};
approach.onchange=()=>{cancelFieldOrder();noteUntil=0;};
objective.onchange=()=>{
  if (objective.value!=='castle' && approach.value==='hold') approach.value='direct';
  noteUntil=0;
};
for (const [id,button] of Object.entries(towerButtons)) {
  button.onclick=()=>{
    objective.value=id;
    if (approach.value==='hold') approach.value='direct';
    cancelFieldOrder();
    noteUntil=0;
  };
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
  panned=false;
  if (zoom>1) pan={id:e.pointerId,x:e.clientX,y:e.clientY};
};
board.onpointerenter=trackHover;
board.onpointermove=e=>{
  trackHover(e);
  if (pan?.id!==e.pointerId) return;
  const dx=e.clientX-pan.x, dy=e.clientY-pan.y;
  if (!panned) {
    if (Math.hypot(dx,dy)<5) return;
    panned=true;
    board.setPointerCapture(e.pointerId);
    board.classList.add('is-panning');
  }
  renderer.panBy(dx,dy);
  pan.x=e.clientX;
  pan.y=e.clientY;
};
function endPan(e) {
  if (pan?.id!==e.pointerId) return;
  pan=null;
  board.classList.remove('is-panning');
}
board.onpointerup=e=>{endPan(e);trackHover(e);};
board.onlostpointercapture=endPan;
board.onpointercancel=e=>{hoverPointer=null;endPan(e);};
board.onpointerleave=e=>{hoverPointer=null;if (!panned) endPan(e);};
window.addEventListener('blur',()=>{hoverPointer=null;});
board.onclick=e=>{if (!panned || e.detail===0) fieldClick(e);};
board.oncontextmenu=e=>{
  if (e.button!==2 || !canDeploy()) return;
  e.preventDefault();
  if (selected!=='archer') return note(game.villages[team].archer.level===0?'Unlock archers in your village.':'Select archers with 2 to hold a position.');
  objective.value='castle';
  cancelFieldOrder();
  approach.value='hold';
  stageDeployment(e);
};
window.addEventListener('keydown',e=>{
  if (e.key==='Escape') hoverPointer=null;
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
function fieldMarker(marker,x,z,y) {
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
  const waiting=new Set(onField.filter(unit=>unit.order==='waiting').map(unit=>unit.squad)).size;
  const hasEngineers=onField.some(unit=>unit.engineerReady);
  const hasPikes=onField.some(unit=>unit.role==='pikeman');
  const hasShields=onField.some(unit=>unit.role==='shieldbearer');
  if (fieldSquad!==null && !onField.some(unit=>unit.squad===fieldSquad)) {
    cancelFieldOrder();
    staged=null;
  }
  from.disabled=objective.disabled=approach.disabled=fieldOrder.disabled=rallyButton.disabled=!enabled;
  deployButton.disabled=!enabled || !staged || !preview.positions;
  marchButton.disabled=!enabled || !waiting;
  setLabel(marchButton,waiting ? `March (${waiting})` : 'March');
  rallyButton.setAttribute('aria-pressed',String(movingRally));
  el('field-order-label').hidden=!(hasEngineers || hasPikes || hasShields) && !fieldOrder.value;
  el('orientation-label').hidden=buildButton.hidden=fieldOrder.value!=='barricade' || fieldSquad===null;
  buildButton.disabled=!enabled || !staged || !preview.barricade?.legal;
  for (const [select,disabled] of [[approach,{hold:selected!=='archer'||objective.value!=='castle',engineer:selected!=='soldier'}],
    [fieldOrder,{escort:!hasShields,plant:!hasPikes,unplant:!hasPikes,barricade:!hasEngineers}]]) {
    for (const option of select.options) option.disabled=Boolean(disabled[option.value]);
  }
  if (!renderer) return;
  const rally=el('rally-marker'), flag=game.rallies[team];
  rally.dataset.team=team;
  fieldMarker(rally,flag.x,flag.z,2);
  setLabel(rally,waiting ? `Rally · ${waiting}` : 'Rally');
  const wave=Math.max(0,Math.ceil(game.nextWaveAt-game.time-1e-8));
  for (const [side,id] of ['blue-wave','red-wave'].entries()) {
    const marker=el(id);
    fieldMarker(marker,0,side ? -CASTLE_Z : CASTLE_Z,4.7);
    setLabel(marker,`Wave ${wave}s`);
  }
  for (const tower of game.towers) {
    const button=towerButtons[tower.id], progress=button.querySelector('progress');
    const cooldown=Math.max(0,Math.ceil(tower.readyAt-game.time-1e-8));
    const owner=names[tower.owner]??'Neutral';
    const capture=tower.capturing!==null ? `${names[tower.capturing]} ${Math.floor(tower.progress*100/TOWER_CAPTURE_TIME)}%` : '';
    const readiness=cooldown ? `${cooldown}s` : tower.owner!==null && !tower.contested ? 'Ready' : '';
    const detail=[owner,tower.contested ? 'Contested' : '',capture,readiness].filter(Boolean).join(' · ');
    button.disabled=!enabled;
    button.setAttribute('aria-pressed',String(objective.value===tower.id));
    button.dataset.team=tower.owner??'neutral';
    setLabel(button.querySelector('span'),detail);
    progress.hidden=!capture;
    progress.max=TOWER_CAPTURE_TIME;
    progress.value=tower.progress;
    progress.dataset.team=tower.capturing??'neutral';
    fieldMarker(button,tower.x,tower.z,4.7);
    const spawnOption=from.querySelector(`option[value="${tower.id}"]`);
    spawnOption.disabled=tower.owner!==team || tower.contested || cooldown>0;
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
  updateVillage(houses,game,team,selected,playing() && game.winner===null);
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
