# Tiny War

A two-player pixelated Three.js castle duel. Create a room, send the invite to a friend and keep the host tab open during the match. Each player deploys soldiers from their own device.

## Hosting

Serve the contents of `dist/` over HTTPS for the public game. The public client uses PeerJS Cloud for signaling and WebRTC for gameplay. Both players need a network that allows a WebRTC connection. GitHub Pages can serve the contents of `dist/` from the root of a publishing branch.

## Local play

Run `npm start` with Node.js and open `http://localhost:4173/`. The included server handles LAN signaling for HTTP sessions.
