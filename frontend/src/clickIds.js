// Ad click IDs a submission carries for server-side conversion uploads
// (Google Ads, Meta Conversions API), plus the campaign's UTM parameters.
// Callers only use these after cookie consent allows it. The server keeps
// only these keys (backend/src/utils/tracking.js#sanitizeTracking).

export const UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'];
const UTM_MAX_LENGTH = 200;

// utm_source/medium/campaign/term/content from the landing URL, as plain
// trimmed text (the server applies the same rules again).
export function captureUtms(search = window.location.search) {
  const params = new URLSearchParams(search);
  const utms = {};
  UTM_KEYS.forEach(key => {
    // eslint-disable-next-line no-control-regex
    const value = (params.get(key) || '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, UTM_MAX_LENGTH);
    if (value) utms[key] = value;
  });
  return utms;
}

// Everything the submission's `tracking` object carries from the URL.
export function captureTracking(search = window.location.search) {
  return { ...captureClickIds(search), ...captureUtms(search) };
}

// Read once from the landing URL. Meta's click ID is sent in the format of
// the Pixel's _fbc cookie, stamped with the time the fbclid was first seen.
export function captureClickIds(search = window.location.search) {
  const params = new URLSearchParams(search);
  const ids = {};
  ['gclid', 'gbraid', 'wbraid'].forEach(key => {
    const value = params.get(key);
    if (value) ids[key] = value;
  });
  const fbclid = params.get('fbclid');
  if (fbclid) ids.fbc = `fb.1.${Date.now()}.${fbclid}`;
  return ids;
}

function readCookie(name) {
  const match = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) : '';
}

// At submit time, add Meta's _fbp / _fbc cookies when a Meta Pixel on this
// page has set them (read now rather than on landing: the Pixel usually loads
// only after consent). `host` holds the cookies of the page an embedded form
// sits on (requestHostMetaCookies); they come first, since the Pixel runs on
// that page, not inside the iframe. An _fbc cookie for the same fbclid wins,
// since it holds the original click time; one for an older click doesn't.
export function withMetaCookies(ids, host = {}) {
  const out = { ...ids };
  const fbp = host.fbp || readCookie('_fbp');
  if (fbp) out.fbp = fbp;
  const fbclid = ids.fbc ? ids.fbc.split('.').slice(3).join('.') : '';
  const fbc = [host.fbc, readCookie('_fbc')]
    .find(c => c && (!fbclid || c.endsWith(`.${fbclid}`) || c.includes(`.${fbclid}.`)));
  if (fbc) out.fbc = fbc;
  return out;
}

const META_COOKIE_MAX_LENGTH = 500;

// An embedded form can't read the cookies of the page around it, where a Meta
// Pixel keeps _fbp / _fbc. The embed code (embedSnippet.js) answers this
// request with them, only to the form's own frame and origin. Asked at submit
// time, after cookie consent; an embed code without that answer (copied before
// 0.55, or a bare iframe) just lets the wait run out, so this resolves to {}
// after `timeoutMs` and never rejects.
export function requestHostMetaCookies({ win = window, timeoutMs = 300 } = {}) {
  return new Promise(resolve => {
    if (!win.parent || win.parent === win) { resolve({}); return; }
    const nonce = `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;
    let timer;
    function done(result) {
      clearTimeout(timer);
      win.removeEventListener('message', onMessage);
      resolve(result);
    }
    function onMessage(e) {
      if (e.source !== win.parent || !e.data || e.data.type !== 'openflow-meta-cookies' || e.data.nonce !== nonce) return;
      const cookies = {};
      ['fbp', 'fbc'].forEach(key => {
        const value = e.data[key];
        if (typeof value === 'string' && value && value.length <= META_COOKIE_MAX_LENGTH) cookies[key] = value;
      });
      done(cookies);
    }
    win.addEventListener('message', onMessage);
    timer = setTimeout(() => done({}), timeoutMs);
    try {
      win.parent.postMessage({ type: 'openflow-meta-cookies-request', nonce }, '*');
    } catch {
      done({});
    }
  });
}
