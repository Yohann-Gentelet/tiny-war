import './peerjs.min.js';

export function publicRoom(opponent, onInvite, onOpen, onMessage, onClose) {
  const peer = new window.Peer();
  let channel;
  let closed = false;
  const timeout = setTimeout(() => stop('The connection timed out. Create a new duel and try again.'), 300000);
  function stop(message) {
    if (closed) return;
    closed = true;
    clearTimeout(timeout);
    peer.destroy();
    onClose(message);
  }
  function accept(connection) {
    if (channel) {
      connection.close();
      return;
    }
    channel = connection;
    connection.on('open', () => {
      clearTimeout(timeout);
      peer.disconnect();
      onOpen(message => {if (connection.open) connection.send(message);});
    });
    connection.on('data', onMessage);
    connection.on('error', () => stop('The peer connection failed.'));
    connection.on('close', () => stop('Your opponent disconnected.'));
  }
  peer.on('open', id => {
    // The binary channel chunks snapshots when the battlefield outgrows one message.
    if (opponent) accept(peer.connect(opponent, {reliable:true, serialization:'binary'}));
    else onInvite(id);
  });
  peer.on('connection', connection => {
    if (opponent) connection.close();
    else accept(connection);
  });
  peer.on('error', err => {
    if (!channel?.open) stop(err.type === 'peer-unavailable'
      ? 'This invite is no longer available. Ask your opponent for a new one.'
      : 'Could not connect to the public room service. Try again in a moment.');
  });
}
