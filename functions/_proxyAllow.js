// Target allow-rule for the SwiftstvWeb Cloudflare Pages proxy (/proxy).
// Pure functions (no Node-only APIs) so it runs in the Workers runtime.
// Files under functions/ whose name starts with "_" are not turned into routes.
//
// Rule:
//  1. Only http:/https: targets, no userinfo.
//  2. Never private/internal/loopback/link-local/metadata addresses or names,
//     and never the proxies themselves.
//  3. A target whose host is one of the Xtream/XUI panel hosts is allowed.
//  4. A target on a raw PUBLIC IP whose first path segment is a panel CDN
//     stream route (/auth/, /hls/, /vauth/, ...) is allowed. These are the
//     URLs this proxy itself writes into rewritten HLS playlists
//     (segments live on http://<CDN-IP>:80/hls/<token>).
//  5. The app's own config/catalog hosts (remote servers.json, Exclusivos
//     catalog) are allowed because corsFetch may fall back to /proxy for them.
//  6. Anything else (e.g. https://example.com) is refused with 403.
//  Redirect hops are followed server-side only if the hop is public http(s).

export const PANEL_HOSTS = [
  'cvcplayer.us',
  'swiftstable.xyz',
  'cavctv.xyz',
  'cvcplayertv.xyz',
];

export const CONFIG_HOSTS = [
  'raw.githubusercontent.com',
  'cdn.jsdelivr.net',
];

export const STREAM_PATH_PREFIXES = [
  'auth', 'hls', 'vauth', 'vhl', 'key', 'live', 'play', 'streaming', 'hlsr',
];

const SELF_HOSTS = new Set([
  'proxy.swiftstv.com',
  'swiftstvweb.pages.dev',
  'swiftstv-web.vercel.app',
  '178.105.219.215',
]);

function ipv4ToInt(ip) {
  const p = ip.split('.').map(Number);
  if (p.length !== 4 || p.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
  return (((p[0] << 24) >>> 0) + (p[1] << 16) + (p[2] << 8) + p[3]) >>> 0;
}

function inCidr4(ipInt, base, bits) {
  const b = ipv4ToInt(base);
  const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
  return (ipInt & mask) === (b & mask);
}

const V4_BLOCK = [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24],
  ['224.0.0.0', 4], ['240.0.0.0', 4], ['178.105.219.215', 32],
];

export function isIpv4(h) {
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(h) && ipv4ToInt(h) !== null;
}

function expandV6(h) {
  let s = h.toLowerCase();
  if (s.includes('.')) {
    const idx = s.lastIndexOf(':');
    const v4 = ipv4ToInt(s.slice(idx + 1));
    if (v4 === null) return null;
    s = s.slice(0, idx + 1) + ((v4 >>> 16) & 0xffff).toString(16) + ':' + (v4 & 0xffff).toString(16);
  }
  const parts = s.split('::');
  if (parts.length > 2) return null;
  const head = parts[0] ? parts[0].split(':') : [];
  const tail = parts.length === 2 && parts[1] ? parts[1].split(':') : [];
  let all;
  if (parts.length === 2) {
    const fill = 8 - head.length - tail.length;
    if (fill < 0) return null;
    all = [...head, ...new Array(fill).fill('0'), ...tail];
  } else all = head;
  if (all.length !== 8) return null;
  const out = all.map((x) => parseInt(x || '0', 16));
  return out.some((n) => Number.isNaN(n) || n < 0 || n > 0xffff) ? null : out;
}

export function isBlockedIp(ip) {
  const h = String(ip || '').replace(/^\[|\]$/g, '');
  if (isIpv4(h)) {
    const n = ipv4ToInt(h);
    return V4_BLOCK.some(([b, bits]) => inCidr4(n, b, bits));
  }
  if (h.includes(':')) {
    const x = expandV6(h);
    if (!x) return true;
    if (x.every((v) => v === 0)) return true; // ::
    if (x.slice(0, 7).every((v) => v === 0) && x[7] === 1) return true; // ::1
    if ((x[0] & 0xffc0) === 0xfe80) return true; // fe80::/10
    if ((x[0] & 0xfe00) === 0xfc00) return true; // fc00::/7
    if ((x[0] & 0xff00) === 0xff00) return true; // ff00::/8
    const mapped = x[0] === 0 && x[1] === 0 && x[2] === 0 && x[3] === 0 && x[4] === 0 && (x[5] === 0xffff || x[5] === 0);
    const nat64 = x[0] === 0x64 && x[1] === 0xff9b && x[2] === 0 && x[3] === 0 && x[4] === 0 && x[5] === 0;
    if (mapped || nat64) {
      return isBlockedIp(`${x[6] >> 8}.${x[6] & 255}.${x[7] >> 8}.${x[7] & 255}`);
    }
    if (x[0] === 0x2002) { // 6to4
      return isBlockedIp(`${x[1] >> 8}.${x[1] & 255}.${x[2] >> 8}.${x[2] & 255}`);
    }
    return false;
  }
  return false;
}

export function isIpLiteral(hostname) {
  const h = String(hostname || '').replace(/^\[|\]$/g, '');
  return isIpv4(h) || h.includes(':');
}

function normHost(hostname) {
  return String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
}

export function isBlockedHostname(hostname) {
  const h = normHost(hostname);
  if (!h) return true;
  if (h === 'localhost' || h.endsWith('.localhost')) return true;
  if (/\.(local|internal|lan|home|arpa)$/.test(h)) return true;
  if (h === 'metadata' || h.startsWith('metadata.')) return true;
  if (SELF_HOSTS.has(h)) return true;
  if (!h.includes('.') && !h.includes(':')) return true; // bare intranet names
  if (isIpLiteral(h)) return isBlockedIp(h);
  return false;
}

/**
 * Classify a client-supplied target.
 * @returns {{ ok: boolean, reason?: string, status?: number, url?: URL, kind?: string }}
 */
export function checkClientTarget(target, opts = {}) {
  let u;
  try {
    u = new URL(String(target || '').trim());
  } catch {
    return { ok: false, reason: 'bad target', status: 400 };
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return { ok: false, reason: 'bad target protocol', status: 400 };
  if (u.username || u.password) return { ok: false, reason: 'target not allowed', status: 403 };
  const host = normHost(u.hostname);
  if (isBlockedHostname(host)) return { ok: false, reason: 'target not allowed', status: 403 };

  const panels = new Set([...PANEL_HOSTS, ...((opts && opts.panels) || [])].map(normHost));
  if (panels.has(host)) return { ok: true, url: u, kind: 'panel' };
  if (CONFIG_HOSTS.includes(host)) return { ok: true, url: u, kind: 'config' };

  if (isIpLiteral(host)) {
    const first = u.pathname.replace(/^\/+/, '').split('/')[0].toLowerCase();
    if (STREAM_PATH_PREFIXES.includes(first)) return { ok: true, url: u, kind: 'cdn' };
  }
  return { ok: false, reason: 'target not allowed', status: 403 };
}

/** Redirect hop reached server-side from an allowed target: must be public http(s). */
export function checkRedirectHop(nextUrl) {
  let u;
  try {
    u = typeof nextUrl === 'string' ? new URL(nextUrl) : nextUrl;
  } catch {
    return false;
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
  const host = normHost(u.hostname);
  if (isBlockedHostname(host)) return false;
  if (SELF_HOSTS.has(host) && /^\/(stream|transcode-audio|proxy|__transcode_src)(\/|$)/i.test(u.pathname)) return false;
  return true;
}

/** Panel hosts listed in the remote servers.json (so new panels keep working). */
export function hostsFromServersJson(text) {
  try {
    const j = JSON.parse(text);
    const list = Array.isArray(j) ? j : [...(j.servers || []), ...(j.cvc_aliases || [])];
    const out = [];
    for (const s of list) {
      try {
        const h = normHost(new URL(String(s).trim()).hostname);
        if (h && !isBlockedHostname(h) && !isIpLiteral(h)) out.push(h);
      } catch { /* ignore */ }
    }
    return out;
  } catch {
    return [];
  }
}

export const SERVERS_JSON_URL = 'https://raw.githubusercontent.com/samirk2000/swiftstv-exclusivos/main/servers.json';
