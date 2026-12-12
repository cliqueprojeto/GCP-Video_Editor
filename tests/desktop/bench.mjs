// Local export benchmark on the real desktop app (debug build), with an isolated profile.
// Usage: node tests/desktop/bench.mjs <app-binary> <video> [<video> ...]
// Env: GCP_BENCH_SECONDS (default 20), GCP_BENCH_OUT (output folder), GCP_BENCH_ENCODER (default auto),
//      GCP_BENCH_SCRIPT (bench-export.js or av-sync.js), GCP_BENCH_ENGINE (webview or native).
import { createServer } from 'vite';
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const [binary, ...videos] = process.argv.slice(2);
if (!binary || videos.length === 0) {
  console.error('Uso: node tests/desktop/bench.mjs <binário> <vídeo> [<vídeo> ...]');
  process.exit(2);
}
const outDir = resolve(process.env.GCP_BENCH_OUT || mkdtempSync(join(tmpdir(), 'gcp-bench-')));
let finish;
const result = new Promise((done) => { finish = done; });
const server = await createServer({
  server: { host: '127.0.0.1', port: 1422, strictPort: true },
  plugins: [{
    name: 'export-benchmark',
    transformIndexHtml() {
      const script = process.env.GCP_BENCH_SCRIPT || 'bench-export.js';
      return [{ tag: 'script', attrs: { type: 'module', src: `/tests/desktop/${script}` } }];
    },
    configureServer(srv) {
      srv.middlewares.use('/bench-config', (_, res) => res.end(JSON.stringify({
        videos: videos.map((v) => resolve(v)),
        seconds: Number(process.env.GCP_BENCH_SECONDS || 20),
        outDir,
        encoder: process.env.GCP_BENCH_ENCODER || 'auto',
        only: process.env.GCP_BENCH_ONLY || '',
        engine: process.env.GCP_BENCH_ENGINE || 'webview',
      })));
      srv.middlewares.use('/bench-result', (req, res) => {
        const message = new URL(req.url, 'http://localhost').searchParams.get('r');
        console.log(message);
        res.end('ok');
        if (message === 'DONE') finish(true);
        if (message?.startsWith('FAIL')) finish(false);
      });
    },
  }],
});
await server.listen();
const profile = mkdtempSync(join(tmpdir(), 'gcp-bench-profile-'));
const env = {
  ...process.env,
  XDG_DATA_HOME: join(profile, 'data'),
  XDG_CONFIG_HOME: join(profile, 'config'),
  XDG_CACHE_HOME: join(profile, 'cache'),
};
const app = spawn(resolve(binary), [], { stdio: 'inherit', env });
app.on('error', (err) => { console.error(err); finish(false); });
app.on('exit', () => finish(false));
const timeout = setTimeout(() => finish(false), 20 * 60 * 1000);
try {
  process.exitCode = (await result) ? 0 : 1;
  console.log('Saídas em ' + outDir);
} finally {
  clearTimeout(timeout);
  app.kill();
  await server.close();
}
