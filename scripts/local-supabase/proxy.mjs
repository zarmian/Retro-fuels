// The front door of the local test copy of Supabase: /auth/v1 goes to Auth, /rest/v1 to PostgREST.
import http from 'node:http'

const [port, authPort, restPort] = process.argv.slice(2).map(Number)
const routes = [['/auth/v1', authPort], ['/rest/v1', restPort]]

http.createServer((req, res) => {
  const route = routes.find(([prefix]) => req.url.startsWith(prefix))
  if (!route) { res.writeHead(404).end('Unknown path'); return }
  const upstream = http.request(
    { host: '127.0.0.1', port: route[1], path: req.url.slice(route[0].length) || '/', method: req.method, headers: req.headers },
    (up) => { res.writeHead(up.statusCode ?? 502, up.headers); up.pipe(res) },
  )
  upstream.on('error', (e) => { res.writeHead(502).end(String(e)) })
  req.pipe(upstream)
}).listen(port, '127.0.0.1')
