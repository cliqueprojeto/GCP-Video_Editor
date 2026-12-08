// Run on an isolated desktop profile with the checkout's debug Tauri executable.
import { createServer } from 'vite';
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';

const file = resolve(process.argv[3] || 'tests/desktop/sequence.mp4');
let finish;
const result = new Promise((resolve) => { finish = resolve; });
const server = await createServer({
  server: { host: '127.0.0.1', port: 1422, strictPort: true },
  plugins: [{
    name: 'desktop-verification',
    transformIndexHtml() {
      return [{ tag: 'script', attrs: { type: 'module', src: '/tests/desktop/verify.js' } }];
    },
    configureServer(server) {
      server.middlewares.use('/test-preview-only', (_, res) => res.end(JSON.stringify(process.env.GCP_TEST_PREVIEW_ONLY === '1')));
      server.middlewares.use('/test-export-path', (_, res) => res.end(JSON.stringify(process.env.GCP_TEST_EXPORT || null)));
      server.middlewares.use('/test-scrub-path', (_, res) => res.end(JSON.stringify(resolve('tests/desktop/scrub-colors.mp4'))));
      server.middlewares.use('/test-media-path', (_, res) => res.end(JSON.stringify(file)));
      server.middlewares.use('/test-result', (req, res) => {
        const message = new URL(req.url, 'http://localhost').searchParams.get('result');
        console.log(message);
        res.end('ok');
        if (message === 'PASS') finish(true);
        if (message?.startsWith('FAIL')) {
          console.error('::error::' + message.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A'));
          finish(false);
        }
      });
    },
  }],
});
await server.listen();
const app = spawn(resolve(process.argv[2]), [], { stdio: 'inherit' });
app.on('error', err => { console.error(err); finish(false); });
app.on('exit', () => finish(false));
const timeout = setTimeout(() => finish(false), 150000);
try { process.exitCode = await result ? 0 : 1; }
finally { clearTimeout(timeout); app.kill(); await server.close(); }
