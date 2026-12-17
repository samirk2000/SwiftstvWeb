/**
 * Vercel mirror of the stream proxy (full rationale in `stream-proxy/mod.ts`).
 * Deployed on Vercel (AWS) — NOT Cloudflare — because the Xtream panels and
 * their CDN IPs 403 Cloudflare's ranges and the CDN serves an invalid TLS cert.
 *
 * This proxy follows the panel's 302 to the http:// CDN and rewrites every
 * playlist URI to route back through itself, so the BROWSER only talks to the
 * proxy's valid HTTPS for both the manifest and the TS segments.
 *
 * Vercel setup: `vercel.json` routes `/api/stream-proxy` to this function with
 * `@vercel/node`. Uses the CLASSIC Node `(req, res)` signature, which is the
 * most reliable for Vercel Node Functions (avoids FUNCTION_INVOCATION_FAILED on
 * some plans).
 *
 * Usage: GET /api/stream-proxy?target=<encodeURIComponent(panel m3u8 URL)>
 */

// Vercel sets the deployment base URL; use it so rewritten segment URLs use the
// same host the browser is already on.
const ALLOW_CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, OPTIONS',
  'access-control-allow-headers': '*',
  'access-control-max-age': '86400',
  'cache-control': 'no-store',
};

import {
  checkClientTarget,
  checkRedirectHop,
  hostsFromServersJson,
  SERVERS_JSON_URL,
} from '../functions/_proxyAllow.js';

// Same allow-rule as the Cloudflare /proxy and the VPS proxy: only the panel
// hosts (plus those in the remote servers.json), the app's config hosts, and
// CDN stream URLs on raw public IPs that a rewritten playlist points back to.
let extraPanels = { hosts: [], at: 0 };
async function remotePanelHosts() {
  if (Date.now() - extraPanels.at < 10 * 60 * 1000) return extraPanels.hosts;
  extraPanels.at = Date.now();
  try {
    const r = await fetch(SERVERS_JSON_URL, { signal: AbortSignal.timeout(5000) });
    if (r.ok) extraPanels.hosts = hostsFromServersJson(await r.text());
  } catch {
    /* keep previous / embedded list */
  }
  return extraPanels.hosts;
}

const MAX_REDIRECTS = 8;

// Follow redirects manually so each hop is checked (public http(s) only).
async function fetchFollowing(startUrl, headers) {
  let current = startUrl;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const res = await fetch(current, { headers, redirect: 'manual' });
    const loc = res.headers.get('location');
    if (res.status >= 301 && res.status <= 308 && res.status !== 304 && loc) {
      let next;
      try {
        next = new URL(loc, current).toString();
      } catch {
        return { res, finalUrl: current };
      }
      if (!checkRedirectHop(next)) {
        const err = new Error('redirect not allowed');
        err.forbidden = true;
        throw err;
      }
      try { res.body && res.body.cancel(); } catch { /* ignore */ }
      current = next;
      continue;
    }
    return { res, finalUrl: current };
  }
  throw new Error('too many redirects');
}

export default async function handler(req, res) {
  // CORS preflight.
  if (req.method === 'OPTIONS') {
    res.writeHead(204, ALLOW_CORS);
    res.end();
    return;
  }

  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const target = url.searchParams.get('target');
  // The browser may call an absolute selfBase (deployment URL) — Vercel rewrites
  // it to the function origin, so rebuild selfBase from the request host.
  const proto = req.headers['x-forwarded-proto'] || 'https';
  const selfBase = `${proto}://${req.headers.host || url.host}`;

  if (!target) {
    res.writeHead(400, { 'Content-Type': 'application/json', ...ALLOW_CORS });
    res.end(JSON.stringify({ error: 'missing "target"' }));
    return;
  }

  let t;
  try {
    t = new URL(target.trim());
  } catch {
    res.writeHead(400, { 'Content-Type': 'application/json', ...ALLOW_CORS });
    res.end(JSON.stringify({ error: 'bad target' }));
    return;
  }
  if (t.protocol !== 'http:' && t.protocol !== 'https:') {
    res.writeHead(400, { 'Content-Type': 'application/json', ...ALLOW_CORS });
    res.end(JSON.stringify({ error: 'bad target protocol' }));
    return;
  }

  const upstreamHeaders = {
    'User-Agent': 'IPTVSmartersPlayer',
    Accept: '*/*',
    'Cache-Control': 'no-cache',
    Pragma: 'no-cache',
    // Refer the origin panel host so CDNs that validate the referrer don't 403.
    Referer: `${t.protocol}//${t.host}/`,
  };
  const range = req.headers.range;
  if (range) upstreamHeaders.Range = range;
  // Pass through client auth if the panel/CDN needs it (Bearer/cookie tokens).
  const clientAuth = req.headers.authorization;
  if (clientAuth) upstreamHeaders.Authorization = clientAuth;

  let verdict = checkClientTarget(t.toString());
  if (!verdict.ok && verdict.status === 403) {
    verdict = checkClientTarget(t.toString(), { panels: await remotePanelHosts() });
  }
  if (!verdict.ok) {
    res.writeHead(verdict.status || 403, { 'Content-Type': 'application/json', ...ALLOW_CORS });
    res.end(JSON.stringify({ error: verdict.reason || 'target not allowed' }));
    return;
  }

  try {
    const followed = await fetchFollowing(t.toString(), upstreamHeaders);
    const upstream = followed.res;
    const ct = upstream.headers.get('content-type') || 'application/octet-stream';
    const isPlaylist = /mpegurl|vnd\.apple/i.test(ct);

    const outHeaders = { 'Content-Type': ct, ...ALLOW_CORS };
    if (isPlaylist) {
      const resolved = upstream.url && /^https?:/i.test(upstream.url) ? upstream.url : followed.finalUrl;
      const body = Buffer.from(await rewritePlaylist(await upstream.text(), resolved, selfBase));
      res.writeHead(upstream.status, outHeaders);
      res.end(body);
    } else {
      // Stream the binary (mp4 / TS) straight through instead of buffering it:
      // VOD files are hundreds of MB and would burst a serverless buffer/AWS
      // time limit. Range is relayed above, so <video> seeks map 1:1 to the CDN.
      const len = upstream.headers.get('content-length');
      if (len) outHeaders['Content-Length'] = len;
      if (range) {
        const cr = upstream.headers.get('content-range');
        if (cr) outHeaders['Content-Range'] = cr;
        const ar = upstream.headers.get('accept-ranges');
        if (ar) outHeaders['Accept-Ranges'] = ar;
      }
      res.writeHead(upstream.status, outHeaders);
      // res.end() can't take a web ReadableStream, so pipe it via node stream.
      const { Readable } = await import('node:stream');
      Readable.fromWeb(upstream.body).pipe(res);
      return;
    }
  } catch (err) {
    if (err && err.forbidden) {
      res.writeHead(403, { 'Content-Type': 'application/json', ...ALLOW_CORS });
      res.end(JSON.stringify({ error: 'target not allowed' }));
      return;
    }
    res.writeHead(502, { 'Content-Type': 'application/json', ...ALLOW_CORS });
    res.end(JSON.stringify({ error: 'upstream', detail: String(err?.message || err) }));
  }
}

// Rewrite every media URI so it routes back through THIS proxy (which serves
// valid HTTPS). Segments on the CDN (e.g. `/hls/<token>`) become
// `<selfBase>/api/stream-proxy?target=<encoded absolute CDN url>`.
function rewritePlaylist(text, resolvedUrl, selfBase) {
  if (!text) return text;
  let base;
  try {
    base = new URL(resolvedUrl);
  } catch {
    return text;
  }
  return text
    .split(/\r?\n/)
    .map((line) => {
      const t = line.trim();
      if (!t || t.startsWith('#')) return line;
      let abs;
      try {
        abs = new URL(t, base);
      } catch {
        return line;
      }
      const s = abs.toString();
      const proxied = `${selfBase}/api/stream-proxy?target=${encodeURIComponent(s)}`;
      if (s.indexOf('api/stream-proxy') >= 0) return line; // already ours
      return proxied;
    })
    .join('\n');
}
