export async function request(path, method='GET', key, body) {
  const headers = key ? {Authorization:key} : {};
  const r = await fetch('/api/' + path, {method, headers, body, cache:'no-store'});
  const result = await r.json();
  if (!r.ok) throw Error(result.error || 'Room service unavailable.');
  return result;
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
      onOpen(msg => {if (dc.readyState === 'open') dc.send(JSON.stringify(msg));});
    };
    dc.onmessage = e => {try {onMessage(JSON.parse(e.data));} catch {stop('Invalid game update.');}};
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
