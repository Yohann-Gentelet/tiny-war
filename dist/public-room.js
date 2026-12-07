import './peerjs.min.js';

export function publicRoom(opponent, onInvite, onOpen, onMessage, onClose) {
  const peer = new window.Peer();
  const serviceError = 'Could not connect to the public room service. Try again in a moment.';
  const connectionError = 'Could not connect to your opponent. Keep the host tab open and try the invite again.';
  let channel;
  let closed = false;
  let timeout = setTimeout(() => stop(serviceError), 30_000);
  function stop(message) {
    if (closed) return;
    closed = true;
    clearTimeout(timeout);
    peer.destroy();
    onClose(message);
  }
  function accept(connection) {
    if (closed || channel) {
      connection.close();
      return;
    }
    channel = connection;
    let opened = false;
    function fail(message) {
      if (closed || channel !== connection) return;
      if (opponent || opened) {
        stop(message);
        return;
      }
      clearTimeout(timeout);
      channel = undefined;
      connection.close();
    }
    timeout = setTimeout(() => fail(connectionError), 30_000);
    connection.on('open', () => {
      if (closed || channel !== connection) return;
      opened = true;
      clearTimeout(timeout);
      peer.disconnect();
      onOpen(message => {if (connection.open) connection.send(message);});
    });
    connection.on('data', message => {if (!closed && channel === connection) onMessage(message);});
    connection.on('error', () => fail(opened ? 'The peer connection failed.' : connectionError));
    connection.on('close', () => fail(opened ? 'Your opponent disconnected.' : connectionError));
  }
  peer.on('open', id => {
    if (closed) return;
    clearTimeout(timeout);
    if (!opponent) {
      onInvite(id);
      return;
    }
    // The binary channel chunks snapshots when the battlefield outgrows one message.
    const connection = peer.connect(opponent, {reliable:true, serialization:'binary'});
    if (connection) accept(connection);
  });
  peer.on('connection', connection => {
    if (opponent) connection.close();
    else accept(connection);
  });
  peer.on('error', err => {
    // The data connection reports negotiation failure, or the attempt times out.
    if (channel?.open || err.type === 'webrtc') return;
    stop(err.type === 'peer-unavailable'
      ? 'This invite is no longer available. Ask your opponent for a new one.'
      : serviceError);
  });
}
