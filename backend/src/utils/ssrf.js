const dns = require('dns').promises;
const net = require('net');

// Blocks outbound integration requests (webhooks, Apps Script, SMTP) from reaching
// internal/private network destinations. Without this, any user who can
// configure an integration can make the server fetch cloud metadata
// endpoints (169.254.169.254), localhost services, or other internal-only
// hosts on its behalf (SSRF).

function ipInCidr(ip, cidr) {
  const [range, bits] = cidr.split('/');
  const mask = ~(2 ** (32 - Number(bits)) - 1);
  return (ip2long(ip) & mask) === (ip2long(range) & mask);
}

function ip2long(ip) {
  return ip.split('.').reduce((acc, octet) => (acc << 8) + Number(octet), 0) >>> 0;
}

const PRIVATE_V4_CIDRS = [
  '0.0.0.0/8', '10.0.0.0/8', '100.64.0.0/10', '127.0.0.0/8', '169.254.0.0/16',
  '172.16.0.0/12', '192.0.0.0/24', '192.0.2.0/24', '192.88.99.0/24',
  '192.168.0.0/16', '198.18.0.0/15', '198.51.100.0/24', '203.0.113.0/24',
  '224.0.0.0/4', '240.0.0.0/4',
];

// An IPv6 address as its eight 16-bit groups, whatever way it was written
// ("::ffff:127.0.0.1", "::ffff:7f00:1", "0:0:0:0:0:ffff:7f00:1" are all one
// address). Returns null for anything that is not a valid IPv6 address.
function ipv6Groups(ip) {
  const addr = String(ip).toLowerCase().replace(/%.*$/, '');
  if (!net.isIPv6(addr)) return null;
  let text = addr;
  const v4Tail = /(\d+\.\d+\.\d+\.\d+)$/.exec(text);
  if (v4Tail) {
    const n = ip2long(v4Tail[1]);
    text = text.slice(0, -v4Tail[1].length) + `${(n >>> 16).toString(16)}:${(n & 0xffff).toString(16)}`;
  }
  const [head, tail] = text.split('::');
  const parse = (part) => (part ? part.split(':').map(h => parseInt(h, 16)) : []);
  const front = parse(head);
  const back = tail === undefined ? [] : parse(tail);
  const groups = tail === undefined ? front : [...front, ...Array(8 - front.length - back.length).fill(0), ...back];
  return groups.length === 8 && groups.every(g => Number.isInteger(g) && g >= 0 && g <= 0xffff) ? groups : null;
}

function v4FromGroups(hi, lo) {
  return [hi >> 8, hi & 0xff, lo >> 8, lo & 0xff].join('.');
}

// The IPv4 address an IPv6 address carries and is routed to, if any:
// IPv4-mapped (::ffff:a.b.c.d), IPv4-translated (::ffff:0:a.b.c.d),
// IPv4-compatible (::a.b.c.d), NAT64 (64:ff9b::a.b.c.d) and 6to4 (2002:AABB:CCDD::).
function embeddedIpv4(g) {
  const zeros = (from, to) => g.slice(from, to).every(x => x === 0);
  if (zeros(0, 5) && g[5] === 0xffff) return v4FromGroups(g[6], g[7]);
  if (zeros(0, 4) && g[4] === 0xffff && g[5] === 0) return v4FromGroups(g[6], g[7]);
  if (zeros(0, 6) && (g[6] !== 0 || g[7] > 1)) return v4FromGroups(g[6], g[7]);
  if (g[0] === 0x64 && g[1] === 0xff9b && zeros(2, 6)) return v4FromGroups(g[6], g[7]);
  if (g[0] === 0x2002) return v4FromGroups(g[1], g[2]);
  return null;
}

function isPrivateIp(ip) {
  if (net.isIPv4(ip)) {
    return PRIVATE_V4_CIDRS.some(cidr => ipInCidr(ip, cidr));
  }
  if (net.isIPv6(String(ip).replace(/%.*$/, ''))) {
    const g = ipv6Groups(ip);
    if (!g) return true;
    const v4 = embeddedIpv4(g);
    if (v4) return isPrivateIp(v4);
    if (g.slice(0, 7).every(x => x === 0) && g[7] <= 1) return true; // :: and ::1
    if ((g[0] & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local
    if ((g[0] & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
    if ((g[0] & 0xffc0) === 0xfec0) return true; // fec0::/10 site-local
    if ((g[0] & 0xff00) === 0xff00) return true; // ff00::/8 multicast
    if (g[0] === 0x64 && g[1] === 0xff9b) return true; // 64:ff9b:1::/48 local NAT64
    if (g[0] === 0x2001 && (g[1] === 0x0db8 || g[1] === 0)) return true; // documentation, Teredo
    if (g[0] === 0x0100 && g.slice(1, 4).every(x => x === 0)) return true; // 100::/64 discard
    return false;
  }
  return true; // unknown format — fail closed
}

// An operator's opt-in list of hosts that may be reached even though they are
// on a private network or localhost — e.g. CALON_ALLOWED_HOSTS for a calon
// instance on the same Docker network. "calon:8000, localhost:8000,
// [::1]:8000, calon.lan" → [{ host, port }], port null meaning any port.
// Malformed entries are ignored.
function parseHostList(value) {
  const out = [];
  for (const raw of String(value || '').split(',')) {
    const entry = raw.trim().toLowerCase();
    if (!entry) continue;
    let host = entry;
    let port = null;
    const bracketed = /^\[([^\]]+)\](?::(\d+))?$/.exec(entry);
    if (bracketed) {
      host = bracketed[1];
      port = bracketed[2] === undefined ? null : Number(bracketed[2]);
    } else if ((entry.match(/:/g) || []).length === 1) {
      const [h, p] = entry.split(':');
      if (!/^\d+$/.test(p)) continue;
      host = h;
      port = Number(p);
    }
    if (!host || (port !== null && (port < 1 || port > 65535))) continue;
    out.push({ host, port });
  }
  return out;
}

function isListedHost(url, allowHosts) {
  const list = Array.isArray(allowHosts) ? allowHosts : parseHostList(allowHosts);
  if (list.length === 0) return false;
  const host = url.hostname.replace(/^\[(.*)\]$/, '$1').toLowerCase();
  const port = url.port ? Number(url.port) : (url.protocol === 'https:' ? 443 : 80);
  return list.some(e => e.host === host && (e.port === null || e.port === port));
}

/**
 * Throws if `urlString` is not a safe destination for a server-initiated
 * outbound request: must be http(s), and must not resolve to a private,
 * loopback, link-local, or otherwise internal IP address.
 *
 * `allowHosts` (a parseHostList() string or result) names hosts the operator
 * explicitly opted in to although they are private or localhost. Those still
 * have to resolve, and never to a link-local / cloud-metadata or unspecified
 * address.
 */
async function assertSafeUrl(urlString, { allowHosts } = {}) {
  let url;
  try {
    url = new URL(urlString);
  } catch {
    throw new Error('Invalid URL');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('Only http/https URLs are allowed');
  }
  if (isListedHost(url, allowHosts)) {
    await assertNotLinkLocal(url.hostname);
    return;
  }
  await resolveSafeHost(url.hostname);
}

async function assertNotLinkLocal(hostname) {
  const host = String(hostname || '').replace(/^\[(.*)\]$/, '$1');
  let addresses;
  try {
    addresses = await dns.lookup(host, { all: true, verbatim: true });
  } catch {
    throw new Error('Could not resolve host');
  }
  if (addresses.length === 0 || addresses.some(a => isLinkLocalOrUnspecified(a.address))) {
    throw new Error('This host resolves to a link-local/metadata address and cannot be used');
  }
}

/**
 * Resolves `hostname` and throws unless every address it resolves to is
 * public. Returns one of those addresses, so callers that open a raw socket
 * (SMTP) can connect to exactly the address that was checked instead of
 * resolving again (DNS rebinding).
 */
async function resolveSafeHost(hostname) {
  // new URL() keeps IPv6 literals bracketed ("[::1]").
  const host = String(hostname || '').replace(/^\[(.*)\]$/, '$1');
  if (!host) throw new Error('Host is required');
  if (host === 'localhost' || host.endsWith('.localhost')) {
    throw new Error('Requests to localhost are not allowed');
  }

  let addresses;
  try {
    addresses = await dns.lookup(host, { all: true, verbatim: true });
  } catch {
    throw new Error('Could not resolve host');
  }
  if (addresses.length === 0 || addresses.some(a => isPrivateIp(a.address))) {
    throw new Error('This host resolves to a private/internal address and cannot be used');
  }
  // Prefer IPv4: plenty of Docker hosts resolve AAAA records they can't route.
  return (addresses.find(a => a.family === 4) || addresses[0]).address;
}

// The narrow subset of isPrivateIp() that is never a legitimate target for a
// self-hosted install's own services: link-local (incl. the cloud metadata
// service at 169.254.169.254) and the unspecified address. Used where
// blocking all private ranges would break common setups, e.g. an SMTP relay
// on the local network.
function isLinkLocalOrUnspecified(ip) {
  if (net.isIPv4(ip)) {
    return ipInCidr(ip, '169.254.0.0/16') || ipInCidr(ip, '0.0.0.0/8');
  }
  if (net.isIPv6(String(ip).replace(/%.*$/, ''))) {
    const g = ipv6Groups(ip);
    if (!g) return true;
    const v4 = embeddedIpv4(g);
    if (v4) return isLinkLocalOrUnspecified(v4);
    if (g.every(x => x === 0)) return true; // ::
    if ((g[0] & 0xffc0) === 0xfe80) return true; // fe80::/10
    return false;
  }
  return true; // unknown format — fail closed
}

module.exports = { assertSafeUrl, resolveSafeHost, isPrivateIp, isLinkLocalOrUnspecified, parseHostList };
