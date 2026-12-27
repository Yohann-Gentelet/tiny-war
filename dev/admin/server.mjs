import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {serveAsset, serveGame} from '../../server.mjs';
import {DAY_MINUTES_PER_SECOND} from '../../dist/day-night.js';
import {instrumentCombat} from './combat-instrumentation.mjs';

const clientFiles=new Map([
  ['training-ground.js','text/javascript'],
  ['panel.js','text/javascript'],
  ['panel.css','text/css'],
  ['actions.js','text/javascript'],
  ['formation-scenes.js','text/javascript'],
  ['hitboxes.js','text/javascript'],
  ['combat-zones.js','text/javascript'],
  ['cavalry-debug.js','text/javascript'],
  ['combat-log.js','text/javascript'],
  ['combat-log-view.js','text/javascript'],
  ['session.js','text/javascript']
]);

const gameEntry=`
export * from './__dev-game.js';
import {create as createMatch, snapshot as snapshotMatch} from './__dev-game.js';
import {developmentMatchOptions, developmentSnapshot, recordMatch} from '/dev/admin/session.js';
export function create(options) {
  const game=createMatch(developmentMatchOptions(options));
  recordMatch(game);
  return game;
}
export function snapshot(game,viewer) {
  return developmentSnapshot(snapshotMatch(game,viewer));
}
`;

const opponentEntry=`
import {createOpponent as createAI} from './__dev-opponent.js';
import {controlOpponent} from '/dev/admin/session.js';
export * from './__dev-opponent.js';
export function createOpponent(team,options) {
  const red=createAI(1,options);
  return Object.assign(controlOpponent(red,createAI(0,options)),{difficulty:red.difficulty});
}
`;

const artEntry=`
import {battlefield as createBattlefield} from './__dev-art.js';
import {withHitboxes} from '/dev/admin/hitboxes.js';
export * from './__dev-art.js';
export function battlefield(canvas,layout) {
  return withHitboxes(canvas,createBattlefield(canvas,layout));
}
`;

function replaceRequired(source,before,after) {
  if (!source.includes(before)) throw new Error('Point d’adaptation de développement introuvable : '+before);
  return source.replace(before,after);
}

// Keep the ordinary solar calculation for visibility, weather and light. Move
// its origin by the same amount on the host and on interpolated guest frames.
function frozenDay(state,time) {
  return `if (${state}.devFrozenMinute!==undefined) ${state}.dayStart=${state}.devFrozenMinute-${time}*${DAY_MINUTES_PER_SECOND};`;
}

// Level the ground before the engine computes slopes, paths, rivers and sight.
// Both clients and the renderer use this same surface, including in local duels.
function developmentTerrain(source) {
  source=replaceRequired(source,'let height=landform(map,x,z,minWidth);',
    `let height=landform(map,x,z,minWidth);
      if (map.seed===DEFAULT_MAP_SEED) {
        const distance=distanceFromClearing(rotateBattlefieldPoint(x,z,-map.angle));
        if (distance<20) height=10+(height-10)*smoothstep(distance/20);
      }`);
  source=replaceRequired(source,'return !clearings.some(area=>',
    `if (map?.seed===DEFAULT_MAP_SEED && !distanceFromClearing(site)) return false;
    return !clearings.some(area=>`);
  return "import {DEFAULT_MAP_SEED,distanceFromClearing} from '/dev/admin/training-ground.js';\n"+source;
}

function developmentOrders(source) {
  // Only player orders on a solo board get the extra area. Never trust a
  // flag on the incoming command, or change automatic AI deployments.
  return replaceRequired(source,'true,{formation,spawn,engineer}]',
    'true,{formation,spawn,engineer,devFreePlacement:game.devFreePlacement}]');
}

export function developmentGame(source) {
  source=source.replaceAll('\r\n','\n');
  for (const [before,after] of [
    ['nextWaveAt:WAVE_INTERVAL', 'nextWaveAt:0'],
    ['  else spawnWave(s);\n  return s;', '  return s;'],
    ['  advanceWeather(s,time);',`  ${frozenDay('s','time')}\n  advanceWeather(s,time);`],
    [`if (!openGround(team,x,z,s)) return null;`,
      `if (options.devFreePlacement
      ? !onField(s,x,z) || insideCastle(s,x,z,0) || terrainBlocked(s,x,z,0)
      : !openGround(team,x,z,s)) return null;`],
    ['const {halfWidth,halfDepth}=battlefieldBounds(s.map), line=deploymentLine(s);',
      `const freeArea=!tower && options.devFreePlacement;
  const {halfWidth,halfDepth}=freeArea ? movementBounds(s.map) : battlefieldBounds(s.map);
  const line=freeArea ? -halfDepth : deploymentLine(s);`],
    ['clamp(Math.abs(z),line+radius+rowMargin', 'clamp(z*side,line+radius+rowMargin'],
    ['if (!onBattlefield(s.map,px,pz,radius) || !clearPlacement(s,px,pz,radius)',
      'if ((!freeArea && !onBattlefield(s.map,px,pz,radius)) || !clearPlacement(s,px,pz,radius)'],
    ['house.level>0 && s.recruitPoints[team]+timeTolerance>=squadCost(type,house)', 'house.level>0 && (s.devUnlimited?.[team] || s.recruitPoints[team]+timeTolerance>=squadCost(type,house))'],
    ['else s.recruitPoints[team]=Math.max(0,s.recruitPoints[team]-squadCost(type,house));', 'else if (!s.devUnlimited?.[team]) s.recruitPoints[team]=Math.max(0,s.recruitPoints[team]-squadCost(type,house));'],
    ['s.recruitPoints[team]+=dt*RECRUIT_RATE;', 's.recruitPoints[team]+=dt*RECRUIT_RATE*(s.devPointMultiplier??1);'],
    ['export function towersUnlocked(s) {\n  return matchTime(s)+timeTolerance>=TOWER_UNLOCK_TIME;',
      'export function towersUnlocked(s,tower) {\n  return tower ? !tower.devLocked : s.towers.some(t=>!t.devLocked);'],
    ['if (!towersUnlocked(s)) return false;', 'if (!towersUnlocked(s,tower)) return false;'],
    ['!tower || !towersUnlocked(s) || tower.owner!==team', '!tower || !towersUnlocked(s,tower) || tower.owner!==team'],
    ['for (const tower of s.towers) {\n    const present=[false,false], claiming=[[],[]];',
      'for (const tower of s.towers) {\n    if (!towersUnlocked(s,tower)) continue;\n    const present=[false,false], claiming=[[],[]];'],
    ['const captureTime=Math.max(0,Math.min(dt,time-TOWER_UNLOCK_TIME));', 'const captureTime=dt;']
  ]) source=replaceRequired(source,before,after);
  source=replaceRequired(source,'moves.set(u,mountedStep(u,speed,goal,dt,fits,path));',
    'moves.set(u,mountedStep(u,speed,goal,dt,fits,path,cavalryObserver?.steering(u,goal)));');
  source=replaceRequired(source,'  finishLinkedLegs(s,linkedMovements);',
    '  cavalryObserver?.sample(s,mountedSpeed,moves);\n  finishLinkedLegs(s,linkedMovements);');
  return instrumentCombat(source,replaceRequired)+`
let cavalryObserver;
export function setCavalryObserver(observer) {
  cavalryObserver=observer;
}

// Read the host's pending assignments without creating runtime state or
// exposing the formation's missing places through a duel snapshot.
export function* reliefMarkers(squads,side,showAll) {
  for (const squad of squads) {
    if (!showAll && squad.team!==side) continue;
    const relief=squadRuntime.get(squad)?.relief;
    if (!relief || relief.slots!==squad.slots) continue;
    for (const gap of relief.gaps.values()) {
      yield {...reliefTarget(squad,gap),reserve:gap.id};
    }
  }
}
`;
}

function developmentMountedMotion(source) {
  source=replaceRequired(source,'mountedStep(unit,speed,intent,dt,fits,path)',
    'mountedStep(unit,speed,intent,dt,fits,path,observeTurn)');
  return replaceRequired(source,'    if (!allowed) {',
    `    if (allowed && delta) observeTurn?.(x,z,heading,length/Math.abs(delta),Math.sign(delta));
    if (!allowed) {`);
}

function developmentArt(source) {
  source=source.replaceAll('\r\n','\n');
  // Solo and duel can now use the same seed. Rebuild the deployment markings
  // when switching modes even if the terrain itself has not changed.
  source=replaceRequired(source,'layoutVillage===village) return false;',
    'layoutVillage===village && landscapeState?.devFreePlacement===s.devFreePlacement) return false;');
  source=replaceRequired(source,'if (!layoutVillage) {\n     const limit=deploymentLine(s);',
    'if (!layoutVillage && !s.devFreePlacement) {\n     const limit=deploymentLine(s);');
  source=replaceRequired(source,'const unlocked=towersUnlocked(s), scale=towerScale(s.map);\n   for (const tower of s.towers) {',
    'const scale=towerScale(s.map);\n   for (const tower of s.towers) {\n     const unlocked=towersUnlocked(s,tower);');
  source=replaceRequired(source,'const maskRing=!layoutVillage && unit.team===side ? ring+1 : 0;',
    'const maskRing=!layoutVillage && (preview.showAllTroops || unit.team===side) ? ring+1 : 0;');
  source=replaceRequired(source,'model.progress.visible=tower.capturing!==null;', 'model.progress.visible=unlocked && tower.capturing!==null;');
  source=replaceRequired(source,'model.spawn.visible=tower.owner!==null;', 'model.spawn.visible=unlocked && tower.owner!==null;');
  return replaceRequired(source,'model.recharge.visible=tower.owner===side && cooling;', 'model.recharge.visible=unlocked && tower.owner===side && cooling;');
}

function developmentOpponent(source) {
  return replaceRequired(source,'game.towers.map(tower => towerSituation(sight, team, tower))',
    'game.towers.filter(tower=>towersUnlocked(game,tower)).map(tower => towerSituation(sight, team, tower))');
}

function developmentPlayback(source) {
  source=source.replaceAll('\r\n','\n');
  source=replaceRequired(source,'const buffer = .15;', '');
  source=replaceRequired(source,'view.time=Math.max(from.time,time);',
    `view.time=Math.max(from.time,time);\n      ${frozenDay('view','view.time')}`);
  source=replaceRequired(source,'const latest=snapshots.at(-1).state.time;',
    'const latestState=snapshots.at(-1).state;\n      const latest=latestState.time, rate=latestState.devTimeScale ?? 1, buffer=.15*Math.max(rate,.25);');
  source=replaceRequired(source,'const speed=lead<.075 ? .95 : lead>.175 ? 1.05 : 1;',
    'const speed=rate*(lead<buffer*.5 ? .95 : lead>buffer*7/6 ? 1.05 : 1);\n      if (rate===0) time=latest;');
  return source;
}

// Adapt only the development copy: networking and the host simulation retain their real team.
export function developmentApp(source) {
  source=source.replaceAll('\r\n','\n');
  source=replaceRequired(source,'mapSeed:team===0 ? Math.floor(Math.random()*2**32) : undefined',
    'mapSeed:team===0 ? DEFAULT_MAP_SEED : undefined');
  source=replaceRequired(source,'function deploymentAt(point) {',
    `function deploymentAt(point) {
  if (game.devFreePlacement && !game.towers.includes(point)) return {x:point.x,z:point.z,spawn:'home'};`);
  source=replaceRequired(source,"return 'Choose home ground or an owned tower.';",
    "return game.devFreePlacement ? 'Choose clear ground anywhere on the battlefield.' : 'Choose home ground or an owned tower.';");
  source=replaceRequired(source,"if (!towersUnlocked(game)) return note('Towers unlock at '+formatTime(TOWER_UNLOCK_TIME)+'.');",
    "if (!towersUnlocked(game,station)) return note('This tower is locked.');");
  source=replaceRequired(source,'const towersLocked=!towersUnlocked(game);', '');
  source=replaceRequired(source,'for (const tower of game.towers) {\n    const button=towerButtons[tower.id];',
    'for (const tower of game.towers) {\n    const towersLocked=!towersUnlocked(game,tower);\n    const button=towerButtons[tower.id];');
  source=replaceRequired(source,"name+' · Unlocks in '+unlockTime", "name+' · Locked'");
  source=replaceRequired(source,'const canDeploy = () => playing() && !mapLoading && !menu.open && game.winner===null;',
    'const canDeploy = () => playing() && !mapLoading && !menu.open && game.winner===null && !isAIControlled(controlledTeam);');
  source=replaceRequired(source,"if (!playing()) return 'Open the match menu to play.';",
    "if (!playing()) return 'Open the match menu to play.';\n  if (isAIControlled(controlledTeam)) return 'Spectating · AI vs AI';");
  source=replaceRequired(source,'selected,playing() && game.winner===null);',
    'selected,playing() && game.winner===null && !isAIControlled(controlledTeam));');
  source=replaceRequired(source,'async function start() {','async function start() {\n  roomConnecting=true;');
  source=replaceRequired(source,'function disconnected(reason) {','function disconnected(reason) {\n  roomConnecting=false;');
  source=replaceRequired(source,"dialog('Match menu');",
    "dialog('Match menu', isAIControlled(controlledTeam) ? 'AI vs AI' : names[team] + ' castle');");
  source=replaceRequired(source,'const squadActions = {',
    "const squadActions = {\n  devDelete: {label:'Supprimer cette escouade', icon:'M5 6h14 M9 6V3h6v3 M7 6l1 15h8l1-15 M10 10v7 M14 10v7'},");
  source=replaceRequired(source,"if (linked.length>1) options.push('ungroup');",
    "if (linked.length>1) options.push('ungroup');\n  if (!inviteId) options.push('devDelete');");
  source=replaceRequired(source,'  const squad=squadSelection.unit.squad;\n  if (squadActions[action].shape)',
    `  const squad=squadSelection.unit.squad;
  if (action==='devDelete') {
    if (!inviteId && deleteSquad(game,team,squad)) {
      cancelFieldOrder();
      if (ready) sendState();
      note('Escouade supprimée.');
    }
    return;
  }
  if (squadActions[action].shape)`);
  source=replaceRequired(source,'  opponent?.(game);\n  step(game, .05);',
    '  for (let i=0, count=simulationSteps(game); i<count && game.winner===null; i++) {\n    opponent?.(game);\n    step(game, .05);\n  }');
  source=replaceRequired(source,"button.className=shape || id==='group' || id==='ungroup' ? 'squad-action formation' : 'squad-action';", "button.className=id==='devDelete' ? 'squad-action dev-delete' : shape || id==='group' || id==='ungroup' ? 'squad-action formation' : 'squad-action';");
  source=replaceRequired(source,'const preview=fieldPreview();',
    'const preview=fieldPreview();\n  preview.showAllTroops=!inviteId && showAllTroops;');
  source=replaceRequired(source,'renderer?.draw(view,team,preview,selection);',
    `renderer?.draw(preview.showAllTroops ? game : view,team,preview,selection);
    // The first draw switches the camera from the village to the field.
    if (trainingView===game && renderer) {
      trainingView=undefined;
      setZoom(1);
      setZoom(maxZoom);
      const origin=renderer.project(0,0,0,false);
      renderer.panBy(board.clientWidth/2-origin.x,board.clientHeight/2-origin.y);
    }`);
  const marker='function selectSquad(type) {';
  if (!source.includes(marker)) throw new Error('Point de contrôle de l’interface introuvable.');
  const [head,...tail]=source.split(marker);
  const body=(marker+tail.join(marker)).split('\n').map(line=>{
    if (/if \(team===1\) \{|if \(team\s*===\s*0|if \(team===1 && msg|if \(!playing\(\) \|\| team !== 0/.test(line)) return line;
    return line.replace(/(?<![\w.])team\b/g,'controlledTeam');
  }).join('\n');
  const adaptedHead=head.replace('const team = inviteId ? 1 : 0;','const team = inviteId ? 1 : 0;\nlet controlledTeam=team, roomConnecting=false;');
  if (adaptedHead===head) throw new Error('Camp réseau introuvable.');
  return `import {bindControlledTeam, bindMatchControls, DEFAULT_MAP_SEED, isAIControlled, showAllTroops, simulationSteps} from '/dev/admin/session.js';\nimport {deleteSquad} from '/dev/admin/actions.js';\n`+adaptedHead+`
let trainingView;
bindControlledTeam(side=>{ controlledTeam=team===1 ? team : side; resetControls(); });
if (team===0) bindMatchControls({
  canStartSolo: () => !mapLoading && !roomStarting && !roomConnecting && !ready && !disconnectReason,
  centerTraining() { trainingView=game; },
  startSolo,
  restart() {
    if (ready) restartDuel();
    else if (opponent) startSolo();
    else loadMap(reset);
  },
  update() { if (ready && !prepareMap) sendState(); }
});
`+body;
}

function respond(res,status,type,body) {
  res.writeHead(status,{'Content-Type':type+'; charset=utf-8','Cache-Control':'no-store'});
  res.end(body);
}

export async function serveDevelopment(req,res) {
  if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(req.headers.host??'')) {
    return respond(res,403,'text/plain','Tiny War développement est réservé à localhost.');
  }
  const url=new URL(req.url,'http://127.0.0.1');
  const {pathname}=url;
  if (pathname.startsWith('/api/')) return serveGame(req,res,{roomAddress:null});
  if (req.method!=='GET') return respond(res,405,'text/plain','Méthode indisponible.');
  try {
    if (pathname==='/') {
      let source=await readFile(new URL('../../dist/index.html',import.meta.url),'utf8');
      const host=!url.searchParams.get('room');
      if (host) {
        source=replaceRequired(source,'<span id="players" data-team="0" title="Your castle">Blue</span>',
          '<button type="button" id="players" data-team="0" disabled>Blue</button>');
        source=replaceRequired(source,'Drag a card to home ground or an owned tower. Towers unlock at 5:00.',
          'In solo, drag a card to clear ground anywhere. In duels, use home ground or an owned tower.');
      }
      const head='<head><base href="/dist/">'+(host ? '<link rel="stylesheet" href="/dev/admin/panel.css">' : '');
      const body=host ? '<script type="module" src="/dev/admin/panel.js"></script></body>' : '</body>';
      return respond(res,200,'text/html',source.replace('<head>',head).replace('</body>',body));
    }
    if (pathname==='/dist/game.js') return respond(res,200,'text/javascript',gameEntry);
    if (pathname==='/dist/terrain.js') return respond(res,200,'text/javascript',developmentTerrain(await readFile(new URL('../../dist/terrain.js',import.meta.url),'utf8')));
    if (pathname==='/dist/duel-orders.js') return respond(res,200,'text/javascript',developmentOrders(await readFile(new URL('../../dist/duel-orders.js',import.meta.url),'utf8')));
    if (pathname==='/dist/opponent.js') return respond(res,200,'text/javascript',opponentEntry);
    if (pathname==='/dist/art.js') return respond(res,200,'text/javascript',artEntry);
    if (pathname==='/dist/app.js') return respond(res,200,'text/javascript',developmentApp(await readFile(new URL('../../dist/app.js',import.meta.url),'utf8')));
    if (pathname==='/dist/guest-playback.js') return respond(res,200,'text/javascript',developmentPlayback(await readFile(new URL('../../dist/guest-playback.js',import.meta.url),'utf8')));
    if (pathname==='/dist/__dev-game.js') return respond(res,200,'text/javascript',developmentGame(await readFile(new URL('../../dist/game.js',import.meta.url),'utf8')));
    if (pathname==='/dist/mounted-motion.js') return respond(res,200,'text/javascript',developmentMountedMotion(await readFile(new URL('../../dist/mounted-motion.js',import.meta.url),'utf8')));
    if (pathname==='/dist/__dev-art.js') return respond(res,200,'text/javascript',developmentArt(await readFile(new URL('../../dist/art.js',import.meta.url),'utf8')));
    if (pathname==='/dist/__dev-opponent.js') return respond(res,200,'text/javascript',developmentOpponent(await readFile(new URL('../../dist/opponent.js',import.meta.url),'utf8')));
    if (pathname.startsWith('/dist/')) {
      const asset=pathname.slice('/dist/'.length);
      const name=asset==='__dev-game.js' ? 'game.js'
        : asset==='__dev-opponent.js' ? 'opponent.js'
        : asset==='__dev-art.js' ? 'art.js' : asset;
      return await serveAsset(name,res);
    }
    if (pathname.startsWith('/dev/admin/')) {
      const name=pathname.slice('/dev/admin/'.length);
      const type=clientFiles.get(name);
      if (type) return respond(res,200,type,await readFile(new URL(name,import.meta.url)));
    }
    return respond(res,404,'text/plain','Ressource introuvable.');
  } catch (error) {
    const status=error.code==='ENOENT' ? 404 : 500;
    return respond(res,status,'text/plain',status===404 ? 'Ressource introuvable.' : 'Le jeu de développement n’a pas pu être servi.');
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  const server=createServer(serveDevelopment);
  server.listen(Number(process.env.PORT??4174),'127.0.0.1',()=>{
    console.log('Tiny War développement : http://127.0.0.1:'+server.address().port+'/');
  });
}
