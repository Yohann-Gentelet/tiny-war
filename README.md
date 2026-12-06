# Tiny War

A pixelated Three.js castle duel. Choose **Play against AI** to command blue against a computer-controlled red castle. For multiplayer, create a room, send the invite to a friend and keep the host tab open during the match.

## Hosting

Serve the contents of `dist/` over HTTPS for the public game. The public client uses PeerJS Cloud for signaling and WebRTC for gameplay. Both players need a network that allows a WebRTC connection. GitHub Pages can serve the contents of `dist/` from the root of a publishing branch.

## Local play

Run `npm start` with Node.js and open `http://localhost:4173/`. The included server handles LAN signaling for HTTP sessions.
