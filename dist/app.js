import {create, step, deploy, upgrade, openGround, CASTLE_HP} from './game.js?v=collisions1';
import {battlefield} from './art.js?v=collisions1';
import {village, updateVillage, squadKeys} from './village.js?v=collisions1';
import {connect, request} from './peer.js';
import {createOpponent} from './opponent.js?v=collisions1';

const el = id => document.getElementById(id);
const menu = el('menu'), actions = el('actions'), board = el('board'), hint = el('hint');
const inviteId = new URLSearchParams(location.search).get('room');
const publicHosting = location.protocol === 'https:';
const team = inviteId ? 1 : 0;
const names = ['Blue', 'Red'];
const squadNames = {soldier:'Soldiers',archer:'Archers',cavalry:'Cavalry'};
let game = create(), send, inviteLink, disconnectReason, ended = false;
let myVote = false, theirVote = false, renderer;
let noteUntil = 0;
let selected = null;
let opponent = null;
const playing = () => Boolean(opponent || send);
const canDeploy = () => playing() && !menu.open && game.winner===null;
const houses = village(el('houses'),team,selectSquad,(type,e)=>{
  if(document.elementFromPoint(e.clientX,e.clientY)===board) place(e,type);
},type=>{
  if (!playing()) return;
  if (team===0) upgrade(game,team,type);
  else send({type:'upgrade',troop:type});
});
try {renderer = battlefield(board);} catch { /* Display a rendering error in the lobby. */ }

function selectSquad(type) {
  selected=type;
  noteUntil=0;
}
function deploymentHint() {
  if (!playing()) return 'Open the match menu to play.';
  if (!selected) return 'Select or drag a squad from your village.';
  if (selected==='archer') return 'Archers selected · Click to advance or right-click to hold.';
  return squadNames[selected]+' selected · Deploy behind your colored line.';
}
function note(text) {
  hint.textContent = text;
  noteUntil = performance.now() + 2200;
}
function dialog(title, description) {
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
  note('You command blue. The AI commands red.');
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
    note('Connected. You command the ' + names[team].toLowerCase() + ' castle.');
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
  inviteLink = null;
  disconnectReason = reason;
  el('players').textContent = 'Disconnected';
  dialog('Duel unavailable', reason);
  action('New duel', () => location.assign(location.pathname));
}
function reset() {
  game = create();
  selected = null;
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
  if (!send) return;
  if (team === 0 && msg.type === 'deploy') deploy(game, 1, msg.x, msg.z, msg.troop, msg.hold);
  if (team === 0 && msg.type === 'upgrade') upgrade(game, 1, msg.troop);
  if (team === 1 && msg.type === 'state') {
    if (!Array.isArray(msg.game.upgradeDamage)) return disconnected('Both players need the shared upgrade update. Refresh and create a new room.');
    game = msg.game;
  }
  if (team === 1 && msg.type === 'restart') reset();
  if (msg.type === 'rematch' && game.winner !== null) {
    theirVote = true;
    result();
    rematch();
  }
}
function place(e,type=selected,hold=false) {
  if (!canDeploy()) return;
  if (!type) return note('Select a ready squad in your village.');
  const p=renderer.point(e);
  if (!p || !openGround(team,p.x,p.z)) return note('Choose open ground in your home third.');
  if (!game.villages[team][type].stock.length) return note('That house is still training.');
  if (team===0) deploy(game,team,p.x,p.z,type,hold);
  else send({type:'deploy',troop:type,x:p.x,z:p.z,hold});
  if (hold) note('Archers holding position · Extended range.');
}
board.onclick=e=>place(e);
board.oncontextmenu=e=>{
  if (e.button!==2 || !canDeploy()) return;
  e.preventDefault();
  if (selected!=='archer') return note('Select archers with 2 to hold a position.');
  place(e,selected,true);
};
window.addEventListener('keydown',e=>{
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
  if (send && ++ticks % 2 === 0) send({type:'state',game});
}, 50);
function frame(now) {
  renderer?.draw(game, team);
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
