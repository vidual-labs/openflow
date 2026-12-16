// The embed code the form editor hands out (Embed tab). An iframe's own URL is
// a bare /embed/<slug>, so on its own the form never sees the campaign
// parameters of the page it sits on: a visitor arriving at
// landing.example/?utm_source=google&gclid=… would submit without them, and
// the Google Ads / Meta conversion uploads would skip every embedded lead. The
// snippet's script copies those parameters from the host page onto the
// iframe's URL, where the form captures them exactly like on /f/<slug> (only
// after cookie consent, when the form asks for it). It also answers the form's
// request for the page's Meta Pixel cookies at submit time.
//
// Keep FORWARDED_PARAMS in step with what clickIds.js#captureTracking reads,
// and the script with docs/embedding.md and the WordPress plugin
// (wordpress-plugin/openflow/openflow.php, openflow_generate_embed_html).
import { UTM_KEYS } from './clickIds.js';
import { flattenFields } from './utils/steps.js';
import { isUrlPrefillable } from './urlPrefill.js';

export const FORWARDED_PARAMS = [...UTM_KEYS, 'gclid', 'gbraid', 'wbraid', 'fbclid'];

// The script that runs right after the iframe. It only touches `src` when the
// page carries one of the parameters, so an ordinary visit loads the form once.
// Parameters already on the iframe's own src (?service=… written into the embed
// by hand) stay; the page's value wins for a key both carry. `prefillKeys` are
// the keys of the form's questions that answer from the URL (urlPrefill.js), so
// host-page.example/?service=lead-systems reaches the form as well.
function forwardScript(frameId, prefillKeys = []) {
  const keys = [...FORWARDED_PARAMS, ...prefillKeys.filter(k => !FORWARDED_PARAMS.includes(k))];
  const comment = prefillKeys.length
    ? '// Hand this page\'s campaign parameters (UTMs, ad click IDs) and prefilled answers to the form.'
    : '// Hand this page\'s campaign parameters (UTMs, ad click IDs) to the form.';
  return `  var frame = document.getElementById('${frameId}');
  ${comment}
  var keys = ${JSON.stringify(keys).replace(/"/g, "'").replace(/,/g, ', ')};
  var page = new URLSearchParams(window.location.search), pass = new URLSearchParams(), n = 0;
  if (frame) pass = new URLSearchParams(frame.src.split('?')[1] || '');
  keys.forEach(function (k) { var v = page.get(k); if (v) { pass.set(k, v); n++; } });
  if (frame && n) frame.src = frame.src.split('?')[0] + '?' + pass.toString();`;
}

// At submit time, after its cookie consent, the form asks for this page's Meta
// Pixel cookies (_fbp/_fbc): the Pixel runs here, and the iframe can't read
// them (clickIds.js#requestHostMetaCookies). Only the form's own frame gets an
// answer, and only at the form's origin, so a frame navigated elsewhere can't.
function metaCookiesScript() {
  return `  // Answer the form's request for this page's Meta Pixel cookies (at submit, after consent).
  window.addEventListener('message', function (e) {
    if (!frame || e.source !== frame.contentWindow || !e.data || e.data.type !== 'openflow-meta-cookies-request') return;
    var origin = new URL(frame.src).origin;
    if (e.origin !== origin) return;
    function cookie(n) {
      var m = document.cookie.match(new RegExp('(?:^|; )' + n + '=([^;]*)'));
      try { return m ? decodeURIComponent(m[1]) : ''; } catch (err) { return ''; }
    }
    frame.contentWindow.postMessage({ type: 'openflow-meta-cookies', nonce: e.data.nonce, fbp: cookie('_fbp'), fbc: cookie('_fbc') }, origin);
  });`;
}

function resizeScript() {
  return `  // Only the form's own frame may resize it, and only to a sane height.
  window.addEventListener('message', function (e) {
    if (!frame || e.source !== frame.contentWindow || !e.data || e.data.type !== 'openflow-resize') return;
    var h = parseInt(e.data.height, 10);
    if (h > 0 && h < 20000) frame.style.height = h + 'px';
  });`;
}

// Keys of the form's questions that take their answer from the URL: those the
// embed should forward from the host page.
export function prefillParamKeys(steps) {
  return flattenFields(steps)
    .filter(f => f?.urlPrefill?.enabled && isUrlPrefillable(f) && f.key)
    .map(f => f.key);
}

export function embedSnippet({ baseUrl, slug, autoResize = false, prefillKeys = [] }) {
  const frameId = `openflow-${slug}`;
  const iframe = `<iframe id="${frameId}" src="${baseUrl}/embed/${slug}" width="100%" height="600" frameborder="0" style="border:none;border-radius:12px;"></iframe>`;
  const parts = [forwardScript(frameId, prefillKeys), metaCookiesScript()];
  if (autoResize) parts.push(resizeScript());
  const body = parts.join('\n');
  return `${iframe}\n<script>\n(function () {\n${body}\n})();\n</script>`;
}
