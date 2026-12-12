export async function request(path, method='GET', key, body) {
  const headers = key ? {Authorization:key} : {};
  const r = await fetch('/api/' + path, {method, headers, body, cache:'no-store'});
  const result = await r.json();
  if (!r.ok) throw Error(result.error || 'Room service unavailable.');
  return result;
}

// A data channel message has a size limit, which a large battlefield state exceeds.
// Longer texts travel as numbered parts: '#serial/index/count:' followed by the slice.
export const MESSAGE_PART = 32000;
let partSerial = 0;
export function messageParts(text, size=MESSAGE_PART) {
  if (text.length <= size) return [text];
  const count = Math.ceil(text.length/size), serial = ++partSerial, parts = [];
  for (let index=0;index<count;index++) parts.push(`#${serial}/${index}/${count}:`+text.slice(index*size,(index+1)*size));
  return parts;
}
export function messageReader() {
  let serial, count, received = [];
  return data => {
    if (data[0] !== '#') return data;
    const header = /^#(\d+)\/(\d+)\/(\d+):/.exec(data);
    if (!header) throw Error('Invalid message part.');
    const index = Number(header[2]);
    // Parts arrive in order on a reliable channel. A new serial replaces an unfinished text.
    if (header[1] !== serial || Number(header[3]) !== count) {
      serial = header[1];
      count = Number(header[3]);
      received = [];
    }
    if (index !== received.length || index >= count) throw Error('Invalid message part.');
    received.push(data.slice(header[0].length));
    if (received.length < count) return null;
    const text = received.join('');
    serial = undefined;
    received = [];
    return text;
  };
}

// The mailbox carries only connection descriptions and ICE candidates.
export async function connect(room, onOpen, onMessage, onClose) {
  const pc = new RTCPeerConnection({iceServers:[{urls:'stun:stun.l.google.com:19302'}]});
  const path = 'signals?room=' + room.id;
  let channel, cursor = 0, closed = false, connected = false;
  const queuedCandidates = [];
  function stop(message) {
    if (closed) return;
    closed = true;
    pc.close();
    onClose(message);
  }
  const signal = msg => request(path, 'POST', room.key, JSON.stringify(msg));
  pc.onicecandidate = e => {
    if (e.candidate && !closed && !connected) signal({type:'candidate', candidate:e.candidate.toJSON()}).catch(() => {});
  };
  pc.onconnectionstatechange = () => {
    if (pc.connectionState === 'failed') stop('The direct connection failed. Try a fresh invite on the same Wi-Fi.');
  };
  function bind(dc) {
    channel = dc;
    dc.onopen = () => {
      connected = true;
      onOpen(msg => {
        if (dc.readyState !== 'open') return;
        for (const part of messageParts(JSON.stringify(msg))) dc.send(part);
      });
    };
    const read = messageReader();
    dc.onmessage = e => {
      try {
        const text = read(e.data);
        if (text !== null) onMessage(JSON.parse(text));
      } catch {stop('Invalid game update.');}
    };
    dc.onclose = () => stop('Your opponent disconnected.');
  }
  let connectionStarted = room.team === 1 ? Date.now() : null;
  async function poll() {
    try {
      while (!closed && !connected) {
        if (connectionStarted !== null && Date.now() - connectionStarted > 300000) {
          throw Error('Connection timed out. Create a fresh invite and check that both devices can reach each other.');
        }
        const batch = await request(path + '&after=' + cursor, 'GET', room.key);
        for (const msg of batch) {
          cursor++;
          if (msg.type === 'candidate') {
            if (pc.remoteDescription) await pc.addIceCandidate(msg.candidate);
            else queuedCandidates.push(msg.candidate);
            continue;
          }
          connectionStarted ??= Date.now();
          await pc.setRemoteDescription(msg);
          for (const c of queuedCandidates.splice(0)) await pc.addIceCandidate(c);
          if (msg.type === 'offer') {
            await pc.setLocalDescription(await pc.createAnswer());
            await signal(pc.localDescription.toJSON());
          }
        }
        if (!connected) await new Promise(resolve => setTimeout(resolve, 350));
      }
    } catch (err) {if (!connected) stop(err.message);}
  }
  try {
    if (room.team === 0) {
      bind(pc.createDataChannel('castle-duel'));
      await pc.setLocalDescription(await pc.createOffer());
      await signal(pc.localDescription.toJSON());
    } else pc.ondatachannel = e => bind(e.channel);
    void poll();
  } catch (err) {stop(err.message);}
}
