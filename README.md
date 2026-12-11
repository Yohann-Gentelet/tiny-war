# Tiny War

A pixelated Three.js castle duel. Choose **Play against AI** to command blue against a computer-controlled red castle. For multiplayer, create a room, send the invite to a friend and keep the host tab open during the match.

The guides cover seasonal vegetation, seeded flower mixes, daylight, forecasts and the development controls. [Weather and seasons](docs/weather.md) · [Admin console](dev/admin/README.md)

## Hosting

Serve the contents of `dist/` over HTTPS for the public game. The public client uses PeerJS Cloud for signaling and WebRTC for gameplay. Both players need a network that allows a WebRTC connection. GitHub Pages can serve the contents of `dist/` from the root of a publishing branch.

### Publish a branch to GitHub Pages

Commit and push your work to GitHub first. From a checkout that contains the publishing script, run the command for the branch you want to publish. The script uses the committed `dist/` from that branch in `Yohann-Gentelet/tiny-war`. It uses your Git identity and needs Git push access to `gh-pages`.

| Branch | Command | Page |
| --- | --- | --- |
| `main` | `npm run pages -- main` | [Live game](https://yohann-gentelet.github.io/tiny-war/) |
| `yoy` | `npm run pages -- yoy` | [Yoy preview](https://yohann-gentelet.github.io/tiny-war/yoy/) |
| `jib` | `npm run pages -- jib` | [Jib preview](https://yohann-gentelet.github.io/tiny-war/jib/) |
| `wiz` | `npm run pages -- wiz` | [Wiz preview](https://yohann-gentelet.github.io/tiny-war/wiz/) |
| All branches | `npm run pages -- all` | All four URLs above |

Run the command from a checkout whose publishing script lists the target branch. Each command refreshes only the requested page or pages. Check [GitHub Actions](https://github.com/Yohann-Gentelet/tiny-war/actions) for the deployment. If another developer publishes during your run and Git rejects your push as non-fast-forward, rerun the command to build on the latest `gh-pages` commit.

## Local play

Run `npm start` with Node.js and open `http://localhost:4173/`. The included server handles LAN signaling for HTTP sessions.
