// /api/pipeline/* is answered by the live pipeline server (pipeline/signal_pipeline/server.py, Python), which keeps Chronos-2 and the
// freshness heads loaded. This passes requests through unchanged and streams the answer back (the run's events are Server-Sent Events),
// so the browser keeps talking to one origin. PIPELINE_URL unset: the page falls back to the recorded runs shipped with the site.
//
// The viewer's role travels as X-Signal-Role. The Python server only lets an analyst write evidence to the database (`commit`);
// anyone may run a dry run, which reads, judges and explains but writes nothing.
import http from 'node:http';
import https from 'node:https';

const MAX_BODY = 60 * 1024 * 1024;

export function createPipelineProxy(baseUrl) {
  if (!baseUrl) return null;
  const target = new URL(baseUrl);
  const client = target.protocol === 'https:' ? https : http;
  return function proxy(req, res, url, user) {
    return new Promise(resolve => {
      const length = Number(req.headers['content-length'] ?? 0);
      if (length > MAX_BODY) { res.writeHead(413, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: 'The inputs are too large for one run.' })); return resolve(); }
      const headers = { accept: req.headers.accept ?? 'application/json', 'x-signal-role': user?.role ?? 'public' };
      if (req.headers['content-type']) headers['content-type'] = req.headers['content-type'];
      if (req.headers['content-length']) headers['content-length'] = req.headers['content-length'];
      const upstream = client.request({
        protocol: target.protocol, hostname: target.hostname, port: target.port || undefined, method: req.method,
        path: `${target.pathname.replace(/\/$/, '')}${url.pathname}${url.search}`, headers, timeout: 15 * 60 * 1000
      }, answer => {
        const out = { 'Content-Type': answer.headers['content-type'] ?? 'application/json', 'Cache-Control': 'no-store' };
        if (String(out['Content-Type']).startsWith('text/event-stream')) out['X-Accel-Buffering'] = 'no';
        res.writeHead(answer.statusCode ?? 502, out);
        answer.pipe(res);
        answer.on('end', resolve);
        answer.on('error', resolve);
      });
      upstream.on('timeout', () => upstream.destroy(new Error('pipeline timeout')));
      upstream.on('error', error => {
        if (res.headersSent) { res.end(); return resolve(); }
        res.writeHead(503, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'The live pipeline is not reachable right now.', offline: true }));
        console.error('Pipeline proxy:', error.code ?? error.message);
        resolve();
      });
      res.on('close', () => { if (!res.writableFinished) upstream.destroy(); });   // the page left: stop streaming (the run itself carries on)
      if (req.method === 'POST') req.pipe(upstream); else upstream.end();
    });
  };
}
