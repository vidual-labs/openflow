// Runs the embed snippet's script against a stand-in page (no browser): the
// host page's campaign parameters must end up on the iframe's URL, and
// nothing else.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { embedSnippet, FORWARDED_PARAMS } from '../src/embedSnippet.js';
import { UTM_KEYS } from '../src/clickIds.js';

const BASE = 'https://forms.example.com';

function run(snippet, pageSearch) {
  const script = snippet.split('<script>')[1].split('</script>')[0];
  const frame = { src: `${BASE}/embed/abc123`, style: {}, contentWindow: {} };
  const listeners = [];
  const window = {
    location: { search: pageSearch },
    addEventListener: (type, fn) => listeners.push({ type, fn }),
  };
  const document = { getElementById: (id) => (id === 'openflow-abc123' ? frame : null) };
  new Function('window', 'document', 'URLSearchParams', script)(window, document, URLSearchParams);
  return { frame, listeners };
}

test('forwards the UTMs and ad click IDs of the host page', () => {
  const { frame } = run(embedSnippet({ baseUrl: BASE, slug: 'abc123' }),
    '?utm_source=google&utm_medium=cpc&utm_campaign=spring&gclid=ABC&fbclid=XYZ&email=a%40b.de&page=2');
  const url = new URL(frame.src);
  assert.equal(url.origin + url.pathname, `${BASE}/embed/abc123`);
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    utm_source: 'google', utm_medium: 'cpc', utm_campaign: 'spring', gclid: 'ABC', fbclid: 'XYZ',
  });
});

test('leaves the iframe alone on a page without campaign parameters', () => {
  const { frame } = run(embedSnippet({ baseUrl: BASE, slug: 'abc123' }), '?page=2&email=a%40b.de');
  assert.equal(frame.src, `${BASE}/embed/abc123`);
});

test('forwards exactly what the form captures', () => {
  assert.deepEqual(FORWARDED_PARAMS, [...UTM_KEYS, 'gclid', 'gbraid', 'wbraid', 'fbclid']);
});

test('the auto-resize variant also forwards, and resizes only from its own frame', () => {
  const { frame, listeners } = run(embedSnippet({ baseUrl: BASE, slug: 'abc123', autoResize: true }), '?gbraid=G1');
  assert.equal(new URL(frame.src).searchParams.get('gbraid'), 'G1');
  const onMessage = listeners.find(l => l.type === 'message').fn;
  onMessage({ source: {}, data: { type: 'openflow-resize', height: 999 } });
  assert.equal(frame.style.height, undefined);
  onMessage({ source: frame.contentWindow, data: { type: 'openflow-resize', height: '812' } });
  assert.equal(frame.style.height, '812px');
  onMessage({ source: frame.contentWindow, data: { type: 'openflow-resize', height: 'x' } });
  assert.equal(frame.style.height, '812px');
});
