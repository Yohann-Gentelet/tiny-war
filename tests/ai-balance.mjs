// AI-driven balance bench. Runs headless matches between AI difficulties and equal-cost troop fights,
// optionally with overridden troop costs and squad sizes, without editing dist/game.js.
//
//   node tests/ai-balance.mjs duel hard normal --seeds 1-8
//   node tests/ai-balance.mjs matchups --level 1 --budget 180
//   node tests/ai-balance.mjs mixes SSSSSS SSSAA SSACC
//   node tests/ai-balance.mjs duel normal:archer normal --seeds 1-8   (half of the first AI's squads are archers)
//   node tests/ai-balance.mjs duel hard+mass=0 hard --seeds 1-8      (Hard without staging its squads)
//   node tests/ai-balance.mjs duel hard hard --seeds 1-12 --troop soldier:cost=34,size=18 --troop cavalry:size=6
//
// Duels play every seed from both sides. The report lists wins, match length, and for each
// difficulty the share of squads it bought and the damage-per-point ledger of each troop type.
import {Worker, isMainThread, parentPort, workerData} from 'node:worker_threads';
import {availableParallelism} from 'node:os';
import {readFileSync, readdirSync, writeFileSync, rmSync} from 'node:fs';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {dirname, join} from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const dist = join(here, '..', 'dist');
const TYPES = ['soldier', 'archer', 'cavalry'];

function parseArgs(argv) {
  const options = {troops: {}, seeds: [1, 2, 3, 4, 5, 6], level: 1, budget: 180, limit: 1500, positional: []};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--troop') {
      const [type, fields] = argv[++i].split(':');
      if (!TYPES.includes(type)) throw Error(`Unknown troop ${type}`);
      options.troops[type] = Object.fromEntries(fields.split(',').map(pair => {
        const [key, value] = pair.split('=');
        if (!['cost', 'size', 'growth'].includes(key) || !Number.isFinite(Number(value))) throw Error(`Bad override ${pair}`);
        return [key, Number(value)];
      }));
    } else if (arg === '--seeds') {
      const [from, to] = argv[++i].split('-').map(Number);
      options.seeds = Array.from({length: (to ?? from) - from + 1}, (_, k) => from + k);
    } else if (arg === '--level') options.level = Number(argv[++i]);
    else if (arg === '--budget') options.budget = Number(argv[++i]);
    else if (arg === '--limit') options.limit = Number(argv[++i]);
    else options.positional.push(arg);
  }
  return options;
}

// Writes temporary copies of game.js and opponent.js beside the originals, so their relative
// imports still resolve, with the troop lines rewritten.
function engineFiles(troops, tag) {
  let game = readFileSync(join(dist, 'game.js'), 'utf8');
  for (const [type, fields] of Object.entries(troops)) {
    const line = new RegExp(`(export const ${type} = \\{[^\\n]*)`);
    const match = line.exec(game);
    if (!match) throw Error(`No stats line for ${type}`);
    let text = match[1];
    for (const [key, value] of Object.entries(fields)) {
      const field = new RegExp(`\\b${key}:[0-9.]+`);
      text = field.test(text) ? text.replace(field, `${key}:${value}`) : text.replace(/\}/, `, ${key}:${value}}`);
    }
    game = game.replace(match[1], text);
  }
  const gameName = `.balance-${tag}.game.js`, opponentName = `.balance-${tag}.opponent.js`;
  const opponent = readFileSync(join(dist, 'opponent.js'), 'utf8').replace(/'\.\/game\.js\?v=[^']*'/, `'./${gameName}'`);
  writeFileSync(join(dist, gameName), game);
  writeFileSync(join(dist, opponentName), opponent);
  return {game: join(dist, gameName), opponent: join(dist, opponentName),
    remove: () => { rmSync(join(dist, gameName), {force: true}); rmSync(join(dist, opponentName), {force: true}); }};
}

function seedRandom(seed) {
  let state = (seed >>> 0) || 1;
  Math.random = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 2**32;
}

async function runJob({files, job}) {
  const G = await import(pathToFileURL(files.game).href);
  const O = await import(pathToFileURL(files.opponent).href);
  seedRandom(job.seed);
  if (job.kind === 'duel') {
    const game = G.create({mapSeed: job.seed});
    // "normal:archer" makes half of that AI's squads archers. "hard+mass=0+hunt=0" overrides
    // profile fields, so a single behavior can be switched off.
    const make = (team, name) => {
      const [head, ...pairs] = name.split('+');
      const [difficulty, favor] = head.split(':');
      const tweaks = Object.fromEntries(pairs.map(pair => {
        const [key, value] = pair.split('=');
        return [key, value === 'true' ? true : value === 'false' ? false : Number(value)];
      }));
      return O.createOpponent(team, {difficulty, favor, tweaks});
    };
    const ai = [make(0, job.blue), make(1, job.red)];
    while (game.winner === null && game.time < job.limit) {
      ai[0](game);
      ai[1](game);
      G.step(game, .05);
    }
    return {...job, winner: game.winner, time: game.time, hp: game.hp, reports: ai.map(command => command.report())};
  }
  // Equal-budget field fight without castles in reach, militia or towers.
  const game = G.create();
  game.units = [];
  game.nextWaveAt = Infinity;
  const letters = {S: 'soldier', A: 'archer', C: 'cavalry'}, rank = ['soldier', 'cavalry', 'archer'];
  const spent = [0, 0];
  for (const [team, list] of job.armies.entries()) {
    const types = list.map(letter => letters[letter]).sort((a, b) => rank.indexOf(a) - rank.indexOf(b));
    types.forEach((type, i) => {
      game.villages[team][type].level = job.level;
      game.recruitPoints[team] = 1e6;
      const row = Math.floor(i / 3), x = (i % 3 - 1) * 12, z = (team ? -1 : 1) * (22 + row * 7);
      if (!G.deploy(game, team, x, z, type)) throw Error(`Could not place ${type}`);
      spent[team] += G.troops[type].cost;
    });
  }
  const total = team => game.units.filter(unit => unit.team === team).reduce((sum, unit) => sum + unit.hp, 0);
  const start = [total(0), total(1)];
  for (let t = 0; t < 150 && game.units.some(u => u.team === 0) && game.units.some(u => u.team === 1); t += .05) G.step(game, .05);
  return {...job, spent, left: [0, 1].map(team => total(team) / start[team] * spent[team])};
}

if (!isMainThread) {
  parentPort.on('message', async message => {
    try { parentPort.postMessage({ok: true, result: await runJob(message)}); }
    catch (error) { parentPort.postMessage({ok: false, error: error.stack}); }
  });
} else {
  const options = parseArgs(process.argv.slice(2));
  const [mode, ...rest] = options.positional;
  // Remove copies left by runs that were killed before they could clean up.
  for (const name of readdirSync(dist)) {
    const owner = /^\.balance-(\d+)\./.exec(name)?.[1];
    if (!owner) continue;
    try { process.kill(Number(owner), 0); } catch { rmSync(join(dist, name), {force: true}); }
  }
  const files = engineFiles(options.troops, process.pid);
  process.on('exit', files.remove);
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => process.exit(130));
  const jobs = [];
  if (mode === 'duel') {
    const [a = 'hard', b = 'normal'] = rest;
    for (const seed of options.seeds) {
      jobs.push({kind: 'duel', seed, blue: a, red: b, limit: options.limit});
      jobs.push({kind: 'duel', seed, blue: b, red: a, limit: options.limit});
    }
  } else if (mode === 'matchups' || mode === 'mixes') {
    const pairs = [];
    if (mode === 'mixes') {
      for (let i = 0; i < rest.length; i++) for (let j = i + 1; j < rest.length; j++) pairs.push([rest[i], rest[j]]);
    } else {
      for (let i = 0; i < TYPES.length; i++) for (let j = i + 1; j < TYPES.length; j++) pairs.push([TYPES[i], TYPES[j]]);
    }
    const G = await import(pathToFileURL(files.game).href);
    const letter = {soldier: 'S', archer: 'A', cavalry: 'C'};
    const army = name => mode === 'mixes' ? [...name]
      : Array(Math.max(1, Math.round(options.budget / G.troops[name].cost))).fill(letter[name]);
    for (const [first, second] of pairs) for (const seed of [1, 2]) {
      jobs.push({kind: 'fight', seed, level: options.level, names: [first, second], armies: [army(first), army(second)]});
      jobs.push({kind: 'fight', seed, level: options.level, names: [second, first], armies: [army(second), army(first)]});
    }
  } else {
    console.log('Modes: duel <a> <b> | matchups | mixes <armies…>. Options: --seeds 1-8 --level n --budget n --limit s --troop type:cost=n,size=n');
    process.exit(1);
  }

  const results = [];
  const workers = Math.min(jobs.length, Math.max(1, availableParallelism() - 1));
  let next = 0;
  await Promise.all(Array.from({length: workers}, () => new Promise((resolve, reject) => {
    const worker = new Worker(fileURLToPath(import.meta.url));
    const feed = () => {
      if (next >= jobs.length) return worker.terminate().then(resolve);
      worker.postMessage({files: {game: files.game, opponent: files.opponent}, job: jobs[next++]});
    };
    worker.on('message', message => {
      if (!message.ok) return reject(Error(message.error));
      results.push(message.result);
      feed();
    });
    worker.on('error', reject);
    feed();
  })));

  const overrides = Object.entries(options.troops).map(([type, fields]) => `${type} ${JSON.stringify(fields)}`).join(', ');
  if (overrides) console.log(`Overrides: ${overrides}`);
  if (mode === 'duel') {
    const tally = {}, length = [], bought = {}, ledger = {};
    for (const result of results.sort((x, y) => x.seed - y.seed)) {
      const names = [result.blue, result.red];
      const label = result.winner === null ? 'timeout' : result.winner === 2 ? 'draw' : names[result.winner];
      tally[label] = (tally[label] ?? 0) + 1;
      length.push(result.time);
      console.log(`seed ${result.seed} ${result.blue} (blue) vs ${result.red} (red): ${label} at ${result.time.toFixed(0)} s, castles ${result.hp.map(Math.round).join('/')}`);
      result.reports.forEach((report, team) => {
        const name = names[team];
        bought[name] ??= {soldier: 0, archer: 0, cavalry: 0};
        ledger[name] ??= {dealt: {soldier: 0, archer: 0, cavalry: 0}, lost: {soldier: 0, archer: 0, cavalry: 0}};
        for (const type of TYPES) {
          bought[name][type] += report.deployed[type];
          ledger[name].dealt[type] += report.dealt[type];
          ledger[name].lost[type] += report.lost[type];
        }
      });
    }
    console.log(`\nResult: ${Object.entries(tally).map(([name, count]) => `${name} ${count}`).join(', ')}. Mean length ${(length.reduce((a, b) => a + b, 0) / length.length).toFixed(0)} s.`);
    for (const [name, counts] of Object.entries(bought)) {
      const total = TYPES.reduce((sum, type) => sum + counts[type], 0) || 1;
      const rates = TYPES.map(type => {
        const {dealt, lost} = ledger[name];
        return `${type} ${(100 * counts[type] / total).toFixed(0)}% bought, ${(dealt[type] / Math.max(1, lost[type])).toFixed(1)} dmg/pt lost`;
      });
      console.log(`${name}: ${rates.join(' · ')}`);
    }
  } else {
    const pairs = new Map();
    for (const result of results) {
      const key = [...result.names].sort().join(' vs ');
      const entry = pairs.get(key) ?? {names: [...result.names].sort(), left: [0, 0], spent: [0, 0], n: 0};
      const order = entry.names[0] === result.names[0] ? [0, 1] : [1, 0];
      entry.left[0] += result.left[order[0]];
      entry.left[1] += result.left[order[1]];
      entry.spent[0] = result.spent[order[0]];
      entry.spent[1] = result.spent[order[1]];
      entry.n++;
      pairs.set(key, entry);
    }
    for (const [key, entry] of pairs) {
      const [a, b] = entry.left.map(value => value / entry.n);
      console.log(`L${options.level} ${key} (${entry.spent.join(' vs ')} pts): value left ${a.toFixed(0)} vs ${b.toFixed(0)} → ${a > b ? entry.names[0] : entry.names[1]}`);
    }
  }
}
