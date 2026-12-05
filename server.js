import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {prepare, query} from './usage.js';

const file = name => readFile(new URL(name, import.meta.url));
const data = prepare(JSON.parse(await file('service-usage.json')));
const assets = new Map([['/', ['index.html','text/html']], ['/app.js',['app.js','text/javascript']], ['/style.css',['style.css','text/css']]]);
export function createServer() {
  return http.createServer(async (req, res) => {
    const send = (status, type, body) => res.writeHead(status, {'Content-Type':type + '; charset=utf-8'}).end(body);
    try {
      const {pathname, searchParams:p} = new URL(req.url, 'http://localhost');
      if (req.method !== 'GET') return send(405,'text/plain','Use GET');
      if (pathname === '/api/usage') {
        const {status, body} = query(data, p);
        return send(status,'application/json',JSON.stringify(body));
      }
      const asset = assets.get(pathname);
      if (!asset) return send(404,'text/plain','Page not found');
      send(200,asset[1],await file(asset[0]));
    } catch {
      send(500,'text/plain','Unable to load dashboard');
    }
  });
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT ?? 3000);
  createServer().listen(port, '127.0.0.1', () => console.log('Service Pulse is running at http://127.0.0.1:' + port));
}
