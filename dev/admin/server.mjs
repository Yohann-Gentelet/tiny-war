import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {serveAsset, serveGame} from '../../server.mjs';

const clientFiles=new Map([
  ['panel.js','text/javascript'],
  ['panel.css','text/css'],
  ['actions.js','text/javascript'],
  ['hitboxes.js','text/javascript'],
  ['session.js','text/javascript']
]);

const gameEntry=`
export * from './__dev-game.js';
import {create as createMatch} from './__dev-game.js';
import {recordMatch} from '/dev/admin/session.js';
export function create() {
  const game=createMatch();
  recordMatch(game);
  return game;
}
`;

const opponentEntry=`
import {createOpponent as createAI} from './__dev-opponent.js';
import {controlOpponent} from '/dev/admin/session.js';
export function createOpponent() {
  return controlOpponent(createAI());
}
`;

const artEntry=`
import {battlefield as createBattlefield} from './__dev-art.js';
import {withHitboxes} from '/dev/admin/hitboxes.js';
export function battlefield(canvas,layout) {
  return withHitboxes(canvas,createBattlefield(canvas,layout));
}
`;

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
      const source=await readFile(new URL('../../dist/index.html',import.meta.url),'utf8');
      const host=!url.searchParams.get('room');
      const head='<head><base href="/dist/">'+(host ? '<link rel="stylesheet" href="/dev/admin/panel.css">' : '');
      const body=host ? '<script type="module" src="/dev/admin/panel.js"></script></body>' : '</body>';
      return respond(res,200,'text/html',source.replace('<head>',head).replace('</body>',body));
    }
    if (pathname==='/dist/game.js') return respond(res,200,'text/javascript',gameEntry);
    if (pathname==='/dist/opponent.js') return respond(res,200,'text/javascript',opponentEntry);
    if (pathname==='/dist/art.js') return respond(res,200,'text/javascript',artEntry);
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
