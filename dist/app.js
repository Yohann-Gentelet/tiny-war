import {create, step, deploy, readyAt, W, H} from './game.js?v=archers2';
import {battlefield} from './art.js?v=archers2';
import {connect, request} from './peer.js';

const el = id => document.getElementById(id);
const menu = el('menu'), actions = el('actions'), board = el('board');
const inviteId = new URLSearchParams(location.search).get('room');
const publicHosting = location.protocol === 'https:';
const team = inviteId ? 1 : 0;
const names = ['Blue', 'Red'];
let game = create(), send, inviteLink, disconnectReason, ended = false;
let myVote = false, theirVote = false, renderer;
let noteUntil = 0;
let selected = 'soldier';
const cards = [...document.querySelectorAll('.troop-card')];
try {renderer = battlefield(board, el('portrait'), team, el('archer-portrait'));} catch { /* Display a rendering error in the lobby. */ }

function note(text) {
  el('hint').textContent = text;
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
  dialog(inviteId ? 'Join castle duel' : 'Challenge a friend', inviteId
    ? 'Command the red castle on this device. The duel begins when both players connect.'
    : 'Create a room and send the invite to a friend. Each of you commands one castle on your own device.');
  if (!renderer || !window.RTCPeerConnection) {
    el('mdesc').textContent = 'Open this game in a browser with WebGL and WebRTC enabled.';
    return;
  }
  action(inviteId ? 'Join as red' : 'Create room', start);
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
  if (team === 0 && msg.type === 'deploy') deploy(game, 1, msg.x, msg.z, msg.troop);
  if (team === 1 && msg.type === 'state') game = msg.game;
  if (team === 1 && msg.type === 'restart') reset();
  if (msg.type === 'rematch' && game.winner !== null) {
    theirVote = true;
    result();
    rematch();
  }
}
function place(e) {
  if (!send || game.winner !== null) return;
  const p = renderer.point(e);
  if (!p || Math.abs(p.x)>W/2 || Math.abs(p.z)>H/2 || (team === 0 ? p.z <= 0 : p.z >= 0)) {
    return note('Deploy on your half of the field.');
  }
  if (Math.abs(p.x)<2.3 && Math.abs(p.z-(team===0?12:-12))<2) return note('Choose open ground beside your castle.');
  if (readyAt(game, team, selected) > game.time) return note('Your ' + selected + ' is cooling down.');
  if (team === 0) deploy(game, 0, p.x, p.z, selected);
  else send({type:'deploy', troop:selected, x:p.x, z:p.z});
}
board.onclick = place;
board.ondragover = e => e.preventDefault();
board.ondrop = e => {e.preventDefault(); place(e);};
for (const card of cards) {
  function select() {
    selected = card.dataset.type;
    for (const button of cards) button.setAttribute('aria-pressed', String(button===card));
    note(send ? 'Tap your half to deploy your ' + selected + '.' : 'Selected ' + selected + ' for your next duel.');
  }
  card.onpointerdown = e => {if (e.isPrimary && e.button === 0) select();};
  card.onclick = select;
  card.ondragstart = e => {select(); e.dataTransfer.setData('text/plain',selected);};
}
el('options').onclick = () => {
  if (disconnectReason) return disconnected(disconnectReason);
  if (!send) return inviteLink ? invite() : lobby();
  if (game.winner !== null) return result();
  dialog('Match menu', 'You command the ' + names[team].toLowerCase() + ' castle.');
  action('Resume duel', () => menu.close());
  action('Leave duel', () => location.assign(location.pathname));
};
document.body.classList.toggle('red-player', team === 1);
let ticks = 0;
setInterval(() => {
  if (!send || team !== 0) return;
  step(game, .05);
  if (++ticks % 2 === 0) send({type:'state',game});
}, 50);
function frame(now) {
  renderer?.draw(game, team);
  for (const [i,id] of ['blue','red'].entries()) {
    el(id).firstChild.nodeValue = game.hp[i] + ' ';
    el(id+'bar').style.width = game.hp[i] + '%';
  }
  for (const card of cards) {
    const wait = Math.max(0, readyAt(game,team,card.dataset.type)-game.time);
    // Cards choose a troop. The battlefield handles match and cooldown restrictions.
    card.querySelector('.cardfoot span').textContent = !send ? 'WAITING' : wait ? '◷ '+wait.toFixed(1)+'s' : '◆ READY';
  }
  const seconds = Math.floor(game.time);
  el('clock').textContent = [Math.floor(seconds/60),seconds%60].map(n => String(n).padStart(2,'0')).join(':');
  if (now > noteUntil) el('hint').textContent = send ? 'Deploy on your half of the field.' : 'Waiting for a peer-to-peer duel.';
  if (send && game.winner !== null && !ended) result();
  requestAnimationFrame(frame);
}
lobby();
requestAnimationFrame(frame);
