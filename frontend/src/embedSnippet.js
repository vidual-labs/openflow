// The embed code the form editor hands out (Embed tab). An iframe's own URL is
// a bare /embed/<slug>, so on its own the form never sees the campaign
// parameters of the page it sits on: a visitor arriving at
// landing.example/?utm_source=google&gclid=… would submit without them, and
// the Google Ads / Meta conversion uploads would skip every embedded lead. The
// snippet's script copies those parameters from the host page onto the
// iframe's URL, where the form captures them exactly like on /f/<slug> (only
// after cookie consent, when the form asks for it).
//
// Keep FORWARDED_PARAMS in step with what clickIds.js#captureTracking reads,
// and the script with docs/embedding.md and the WordPress plugin
// (wordpress-plugin/openflow/openflow.php, openflow_generate_embed_html).
import { UTM_KEYS } from './clickIds.js';

export const FORWARDED_PARAMS = [...UTM_KEYS, 'gclid', 'gbraid', 'wbraid', 'fbclid'];

// The script that runs right after the iframe. It only touches `src` when the
// page carries one of the parameters, so an ordinary visit loads the form once.
function forwardScript(frameId) {
  return `  var frame = document.getElementById('${frameId}');
  // Hand this page's campaign parameters (UTMs, ad click IDs) to the form.
  var keys = ${JSON.stringify(FORWARDED_PARAMS).replace(/"/g, "'").replace(/,/g, ', ')};
  var page = new URLSearchParams(window.location.search), pass = new URLSearchParams();
  keys.forEach(function (k) { var v = page.get(k); if (v) pass.set(k, v); });
  if (frame && pass.toString()) frame.src = frame.src.split('?')[0] + '?' + pass.toString();`;
}

function resizeScript() {
  return `  // Only the form's own frame may resize it, and only to a sane height.
  window.addEventListener('message', function (e) {
    if (!frame || e.source !== frame.contentWindow || !e.data || e.data.type !== 'openflow-resize') return;
    var h = parseInt(e.data.height, 10);
    if (h > 0 && h < 20000) frame.style.height = h + 'px';
  });`;
}

export function embedSnippet({ baseUrl, slug, autoResize = false }) {
  const frameId = `openflow-${slug}`;
  const iframe = `<iframe id="${frameId}" src="${baseUrl}/embed/${slug}" width="100%" height="600" frameborder="0" style="border:none;border-radius:12px;"></iframe>`;
  const body = autoResize ? `${forwardScript(frameId)}\n${resizeScript()}` : forwardScript(frameId);
  return `${iframe}\n<script>\n(function () {\n${body}\n})();\n</script>`;
}
