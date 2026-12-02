import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

const args = process.argv.slice(2);
let port = 5193;
for (let index = 0; index < args.length; index += 2) {
  const flag = args[index];
  const value = args[index + 1];
  if (!['--port', '--host'].includes(flag) || !value) {
    throw new Error('Usage: npm run dev -- [--port PORT] [--host localhost|127.0.0.1]');
  }
  if (flag === '--port') {
    if (!/^\d+$/.test(value) || Number(value) < 1 || Number(value) > 65535) throw new Error('Invalid preview port.');
    port = Number(value);
  } else if (!['localhost', '127.0.0.1'].includes(value)) {
    throw new Error('The retired preview redirect binds loopback only.');
  }
}
if (port === 5185) throw new Error('Port 5185 belongs to the canonical app. Run npm run dev in a-long-table/browser.');
const html = await readFile(new URL('../index.html', import.meta.url));
const server = createServer((request, response) => {
  const path = new URL(request.url, 'http://localhost').pathname;
  if (path === '/' || path === '/index.html') {
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    response.end(html);
  } else {
    response.writeHead(410, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
    response.end('Retired UI asset. Open http://localhost:5185/.');
  }
});
server.on('error', error => { console.error(error); process.exitCode = 1; });
server.listen(port, '127.0.0.1', () => {
  console.log(`Retired preview: http://localhost:${port}/ redirects to http://localhost:5185/ and preserves the URL hash.`);
});
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => server.close());
