import http from 'node:http';
import {readFile, stat} from 'node:fs/promises';
import {randomBytes} from 'node:crypto';
import {networkInterfaces} from 'node:os';
import {pathToFileURL} from 'node:url';

const rooms = new Map();
const key = () => randomBytes(16).toString('hex');
const addresses = Object.values(networkInterfaces()).flat().filter(a => a.family === 'IPv4' && !a.internal);
const expiry = 10 * 60 * 1000;
setInterval(() => {
  for (const [id, room] of rooms) if (Date.now() - room.last > expiry) rooms.delete(id);
}, 60000).unref();

export async function serveGame(req, res, {roomAddress=addresses[0]?.address}={}) {
  const url = new URL(req.url, 'http://localhost');
  const path = url.pathname;
  const json = (status, data) => {
    res.writeHead(status, {'Content-Type':'application/json','Cache-Control':'no-store'});
    res.end(JSON.stringify(data));
  };
  try {
    if (path === '/api/create' && req.method === 'POST') {
      const id = key(), secret = key();
      rooms.set(id, {keys:[secret], messages:[[], []], last:Date.now()});
      return json(201, {id, key:secret, team:0, address:roomAddress});
    }
    if (path.startsWith('/api/')) {
      const room = rooms.get(url.searchParams.get('room'));
      if (!room) return json(404, {error:'Room expired. Ask for a new invite.'});
      if (path === '/api/join' && req.method === 'POST') {
        if (room.keys.length === 2) return json(409, {error:'Both seats are taken.'});
        const secret = key();
        room.keys.push(secret);
        room.last = Date.now();
        return json(200, {id:url.searchParams.get('room'), key:secret, team:1});
      }
      const team = room.keys.indexOf(req.headers.authorization);
      if (team < 0) return json(403, {error:'Unknown player.'});
      if (path !== '/api/signals') return json(404, {});
      room.last = Date.now();
      if (req.method === 'GET') {
        const cursor = Math.max(0, Number(url.searchParams.get('after')) || 0);
        return json(200, room.messages[team].slice(cursor));
      }
      if (req.method === 'POST') {
        let body = '';
        for await (const chunk of req) {
          body += chunk;
          if (body.length > 32768) return json(413, {});
        }
        const msg = JSON.parse(body);
        if (!['offer','answer','candidate'].includes(msg.type)) return json(400, {});
        if (room.messages[1-team].length >= 256) return json(429, {});
        room.messages[1-team].push(msg);
        return json(200, {});
      }
      return json(405, {});
    }
    await serveAsset(path === '/' ? 'index.html' : path.slice(1), res, req);
  } catch { return json(400, {error:'Request could not be completed.'}); }
}

export async function serveAsset(name,res,req) {
  if (!/^[\w.-]+$/.test(name) || name.startsWith('.')) {
    res.writeHead(404, {'Content-Type':'application/json','Cache-Control':'no-store'});
    return res.end('{}');
  }
  const file = new URL('./dist/' + name, import.meta.url);
  // Browsers revalidate on every load. The validator lets an unchanged file answer without its body.
  const {size, mtimeMs} = await stat(file);
  const validator = {'Cache-Control':'no-cache','ETag':`W/"${size}-${mtimeMs}"`};
  if (req?.headers?.['if-none-match'] === validator.ETag) {
    res.writeHead(304, validator);
    return res.end();
  }
  const data = await readFile(file);
  const contentType={html:'text/html',js:'text/javascript',css:'text/css',ttf:'font/ttf',pcm:'application/octet-stream'}[name.split('.').pop()];
  res.writeHead(200, {...validator,'Content-Type':contentType || 'text/plain'});
  res.end(data);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  const server=http.createServer(serveGame);
  server.listen(Number(process.env.PORT || 4173), '0.0.0.0', () => console.log('Tiny War signaling ready on port',server.address().port));
}
