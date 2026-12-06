import {create, step, snapshot, previewDeploy, CASTLE_HP, DEPLOY_LINE, W, H, troopStats, squadCount} from './game.js?v=tactical1';
import {formations, formationSlots, supportsFormation} from './formations.js?v=tactical1';
import {battlefield} from './art.js?v=tactical1';
import {village, updateVillage, squadKeys} from './village.js?v=tactical1';
import {connect, request} from './peer.js';
import {createOpponent} from './opponent.js?v=tactical1';
import {executeOrder, hostOrders, RULES_VERSION} from './duel-orders.js?v=tactical1';

const el = id => document.getElementById(id);
const menu = el('menu'), actions = el('actions'), board = el('board'), hint = el('hint');
const zoomIn = el('zoom-in'), zoomOut = el('zoom-out'), zoomReset = el('zoom-reset');
const tooltip = el('troop-stats');
const troopTitle = tooltip.querySelector('strong'), troopTeam = tooltip.querySelector('.troop-team');
const statFields = tooltip.querySelectorAll('[data-stat]');
const maxZoom = 3, zoomStep = 1.25;
let zoom = 1, pan = null, panned = false, hoverPointer = null;
let boardPointerType = '';
const inviteId = new URLSearchParams(location.search).get('room');
const publicHosting = location.protocol === 'https:';
const team = inviteId ? 1 : 0;
const names = ['Blue', 'Red'];
const squadNames = {soldier:'Soldiers',archer:'Archers',cavalry:'Cavalry'};
let game = create(), send, inviteLink, disconnectReason, ended = false;
let myVote = false, theirVote = false, renderer;
let noteUntil = 0;
let selected = null;
let aim = null, dragPointer = null, aimCache = null, touchAim = false;
let inspecting = false, inspected = null, inspectionKey = '';
const chosenFormation = {soldier:'free',archer:'free',cavalry:'free'};
let holdArchers = false;
let ready = false, handshake, round = 0, orderSerial = 0, processGuestOrder = hostOrders(1,round);
const pendingOrders = new Map();
let opponent = null;
const playing = () => Boolean(opponent || ready);
const canDeploy = () => playing() && !menu.open && game.winner===null;
const deploymentPanel=el('deployment-options'), confirmDeploy=el('confirm-deploy');
const inspectButton=el('inspect-mode'), squadList=el('squad-list');
const reformChoice=el('reform-choice'), mergeChoice=el('merge-choice');
const houses = village(el('houses'),team,selectSquad,(type,e)=>{
  if(document.elementFromPoint(e.clientX,e.clientY)===board) place(e,type);
},type=>{
  if (canDeploy()) order({action:'upgrade',troop:type});
},pointer=>{
  dragPointer=pointer && document.elementFromPoint(pointer.clientX,pointer.clientY)===board ? pointer : null;
});
try {renderer = battlefield(board);} catch { /* Display a rendering error in the lobby. */ }
el('map-zoom').hidden = !renderer;

function selectSquad(type) {
  if (game.villages[team][type].level===0) return note('Unlock '+squadNames[type].toLowerCase()+' in your village.');
  inspecting=false;
  if (selected!==type) clearAim();
  selected=type;
  noteUntil=0;
}
function deploymentHint() {
  if (!playing()) return 'Open the match menu to play.';
  if (Object.values(game.villages[team]).every(house=>house.level===0)) return 'Spend your starting upgrade to unlock a troop.';
  if (inspecting) return 'Select a squad on the field or in the village list.';
  if (!selected) return 'Select or drag a squad from your village.';
  if (aimCache && !aimCache.preview.ok) return aimCache.preview.reason;
  if (touchAim) return 'Tap Deploy squad to confirm the marked positions.';
  if (selected==='archer') return 'Choose a position · Right-click to deploy holding.';
  return 'Choose a position behind your colored line.';
}
function note(text) {
  hint.textContent = text;
  noteUntil = performance.now() + 2200;
}
function dialog(title, description) {
  hoverPointer = null;
  clearAim();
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
    const {publicRoom} = await import('./public-room.js');
    publicRoom(inviteId, showInvite, connected, receive, disconnected);
    return;
  }
  const room = await request(inviteId ? 'join?room=' + encodeURIComponent(inviteId) : 'create', 'POST');
  if (team === 0) showInvite(room.id, room.address);
  await connect(room, connected, receive, disconnected);
}
function disconnected(reason) {
  send = null;
  ready = false;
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
  selected = null;
  for (const type of Object.keys(chosenFormation)) chosenFormation[type]='free';
  holdArchers=false;
  inspecting=false;
  inspected=null;
  clearAim();
  pendingOrders.clear();
  orderSerial=0;
  processGuestOrder=hostOrders(1,round);
  renderer?.reset();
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
  if (!send || !msg) return;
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
      // Apply the resulting state before the guest announces success.
      if (reply.ok) sendState();
      send(reply);
    }
  }
  if (team===1 && msg.type==='state' && msg.round===round) {
    if (!Array.isArray(msg.game?.squads)) return versionMismatch();
    game = msg.game;
  }
  if (team===1 && msg.type==='order-result' && msg.round===round && pendingOrders.has(msg.id)) {
    const request=pendingOrders.get(msg.id);
    pendingOrders.delete(msg.id);
    orderResult(request,msg);
  }
  if (team===1 && msg.type==='restart' && msg.round===round+1) {
    round=msg.round;
    reset();
  }
  if (msg.type === 'rematch' && msg.round===round && game.winner !== null) {
    theirVote = true;
    result();
    rematch();
  }
}
function sendState() {
  send({type:'state',round,game:snapshot(game)});
}
function order(request) {
  if (team===0) return orderResult(request,executeOrder(game,team,request));
  const id=++orderSerial;
  pendingOrders.set(id,request);
  send({type:'order',id,round,...request});
  note('Waiting for the host…');
}
function orderResult(request,{ok,reason,squadId}) {
  if (!ok) return note(reason);
  if (request.action==='deploy') {
    clearAim();
    note(request.hold ? 'Archers holding position · Extended range.' : formations[request.formation].label+' squad deployed.');
  }
  if (request.action==='merge' || request.action==='reform') {
    inspected=squadId;
    note(request.action==='merge' ? 'Squads merged.' : 'Formation order accepted.');
  }
}
function clearAim() {
  aim=aimCache=dragPointer=null;
  touchAim=false;
}
function defaultAim() {
  return {x:0,z:(DEPLOY_LINE+5)*(team ? -1 : 1)};
}
function place(e,type=selected,hold=type==='archer' && holdArchers) {
  placeAt(renderer?.point(e),type,hold);
}
function placeAt(point,type=selected,hold=type==='archer' && holdArchers) {
  if (!canDeploy()) return;
  if (!type) return note(deploymentHint());
  if (!point) return note('Choose open ground in your home third.');
  const {x,z}=point, formation=chosenFormation[type];
  if (team===1) {
    const preview=previewDeploy(game,team,x,z,type,formation);
    if (!preview.ok) return note(preview.reason);
  }
  order({action:'deploy',troop:type,x,z,hold,formation});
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
function updateDeployment() {
  const visible=Boolean(selected && canDeploy() && !inspecting);
  deploymentPanel.hidden=!visible;
  confirmDeploy.hidden=!(visible && touchAim);
  if (!visible) return null;
  const type=selected, formation=chosenFormation[type];
  const count=squadCount(game.villages[team][type].stock[0]) || troopStats(type).size;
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
  const pointer=dragPointer ?? (!aim && hoverPointer);
  const point=pointer ? renderer?.point(pointer) : aim??(document.activeElement===board ? defaultAim() : null);
  if (!point) {
    aimCache=null;
    return null;
  }
  const {x,z}=point;
  if (aimCache?.game!==game || aimCache.time!==game.time || aimCache.x!==x || aimCache.z!==z
    || aimCache.type!==type || aimCache.formation!==formation || aimCache.count!==count) {
    aimCache={game,time:game.time,x,z,type,formation,count,preview:{...previewDeploy(game,team,x,z,type,formation),x,z}};
  }
  confirmDeploy.disabled=!aimCache.preview.ok;
  return aimCache.preview;
}
el('advance-archers').onclick=()=>{holdArchers=false;};
el('hold-archers').onclick=()=>{holdArchers=true;};
confirmDeploy.onclick=()=>placeAt(aim);

function squadLabel(squad) {
  return `${names[squad.team]} · ${squadNames[squad.type]} #${squad.id} · ${formations[squad.formation].label} · ${squad.ids.length}`;
}
function setOptions(select,options,placeholder,value=select.value) {
  const prompt=new Option(placeholder,'');
  prompt.disabled=true;
  select.replaceChildren(prompt,...options.map(([id,label])=>new Option(label,id)));
  select.value=options.some(([id])=>String(id)===String(value)) ? value : '';
}
function updateInspection() {
  inspectButton.disabled=!canDeploy();
  inspectButton.setAttribute('aria-pressed',String(inspecting));
  el('squad-orders').hidden=!inspecting;
  if (!inspecting) return null;
  const squad=game.squads.find(group=>group.id===inspected);
  const own=squad?.team===team;
  const matches=(game.mergeable??[]).filter(pair=>pair.includes(inspected)).map(pair=>pair.find(id=>id!==inspected));
  const list=game.squads.map(group=>[group.id,squadLabel(group)]);
  const state=squad && (squad.engaged ? 'In combat' : squad.reforming ? 'Regrouping'
    : squad.formation==='free' ? 'Independent movement' : squad.cohesive ? 'In formation' : 'Disorganized');
  const key=JSON.stringify([list,inspected,state,matches,squad?.hold,squad?.cohesive,squad?.reforming]);
  if (key!==inspectionKey) {
    inspectionKey=key;
    setOptions(squadList,list,'Select a squad',inspected);
    let detail=state??'Select a squad to inspect its formation.';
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
  el('reform').disabled=!own || squad.engaged || squad.reforming || !reformChoice.value;
  el('merge').disabled=!own || !mergeChoice.value;
  return squad;
}
inspectButton.onclick=()=>{
  inspecting=!inspecting;
  selected=null;
  clearAim();
  noteUntil=0;
};
squadList.onchange=()=>{inspected=Number(squadList.value);};
el('reform').onclick=()=>order({action:'reform',squad:inspected,formation:reformChoice.value});
el('merge').onclick=()=>order({action:'merge',first:inspected,second:Number(mergeChoice.value)});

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
  const stats=troopStats(type,level);
  const holding=type==='archer' && unit.hold===true;
  const squad=game.squads.find(group=>group.ids.includes(unit.id));
  const value=n=>Number(n.toFixed(2));
  const values={
    health:`${value(unit.hp)} / ${stats.hp}`,
    damage:`${value(stats.attack)}${stats.archerBonus ? ` (+${stats.archerBonus} vs archers)` : ''}`,
    resistance:`${value(stats.resistance*100)}%`,
    range:`${value(holding ? stats.holdRange : stats.range)} tiles`,
    speed:`${value(stats.speed*(squad ? formations[squad.formation].speed : 1))} tiles/s`,
    interval:`${value(stats.interval)} s`
  };
  const title=`${type[0].toUpperCase()+type.slice(1)} · Lv ${level}`;
  const side=names[unit.team]+(holding ? ' · Holding' : '')+(squad ? ' · '+formations[squad.formation].label : '');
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
  panned=false;
  pan={id:e.pointerId,x:e.clientX,y:e.clientY};
};
board.onpointerenter=trackHover;
board.onpointermove=e=>{
  trackHover(e);
  if (pan?.id!==e.pointerId) return;
  const dx=e.clientX-pan.x, dy=e.clientY-pan.y;
  if (!panned) {
    if (Math.hypot(dx,dy)<5) return;
    panned=true;
    if (zoom===1) return;
    board.setPointerCapture(e.pointerId);
    board.classList.add('is-panning');
  }
  if (zoom===1) return;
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
board.onpointercancel=e=>{hoverPointer=null;panned=true;endPan(e);};
board.onpointerleave=e=>{hoverPointer=null;if (!panned) endPan(e);};
window.addEventListener('blur',()=>{hoverPointer=null;});
board.onclick=e=>{
  if (panned || !canDeploy() || !renderer) return;
  if (inspecting) {
    const unit=renderer.troopAt(e,board.getBoundingClientRect(),game.units);
    inspected=unit ? game.squads.find(group=>group.ids.includes(unit.id))?.id : null;
    return;
  }
  if ((e.pointerType || boardPointerType)==='touch' && selected) {
    aim=renderer.point(e);
    touchAim=Boolean(aim);
    noteUntil=0;
    return;
  }
  place(e);
};
board.oncontextmenu=e=>{
  if (e.button!==2 || e.pointerType==='touch' || boardPointerType==='touch' || !canDeploy()) return;
  e.preventDefault();
  if (selected!=='archer') return note(game.villages[team].archer.level===0?'Unlock archers in your village.':'Select archers with 2 to hold a position.');
  place(e,selected,true);
};
window.addEventListener('keydown',e=>{
  if (e.key==='Escape') hoverPointer=null;
  if (!canDeploy() || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey
    || e.target.closest?.('input, textarea, select, [contenteditable]')) return;
  if (e.key==='Escape') {
    clearAim();
    selected=null;
    inspecting=false;
    noteUntil=0;
    return;
  }
  if (e.target===board && selected && !inspecting) {
    const keys={ArrowUp:[0,-1],ArrowDown:[0,1],ArrowLeft:[-1,0],ArrowRight:[1,0]};
    if (e.key==='Enter') {
      e.preventDefault();
      if (!e.repeat) placeAt(aim??defaultAim());
      return;
    }
    if (Object.hasOwn(keys,e.key)) {
      e.preventDefault();
      const [x,z]=keys[e.key], side=team ? -1 : 1;
      const from=aim??defaultAim();
      aim={x:Math.max(-W/2,Math.min(W/2,from.x+x*side)),z:Math.max(-H/2,Math.min(H/2,from.z+z*side))};
      touchAim=false;
      noteUntil=0;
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
function frame(now) {
  const preview=updateDeployment(), squad=updateInspection();
  renderer?.draw(game, team, preview, squad);
  if (renderer) updateTroopTooltip();
  for (const [i,id] of ['blue','red'].entries()) {
    el(id).firstChild.nodeValue = Math.ceil(game.hp[i]) + ' ';
    el(id+'bar').style.width = (100*game.hp[i]/CASTLE_HP) + '%';
  }
  updateVillage(houses,game,team,selected,playing() && game.winner===null);
  const seconds = Math.floor(game.time);
  el('clock').textContent = [Math.floor(seconds/60),seconds%60].map(n => String(n).padStart(2,'0')).join(':');
  if (now > noteUntil) {
    const text=deploymentHint();
    if (hint.textContent!==text) hint.textContent=text;
  }
  if (playing() && game.winner !== null && !ended) result();
  requestAnimationFrame(frame);
}
lobby();
requestAnimationFrame(frame);
