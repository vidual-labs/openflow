// Runs the embed snippet's script against a stand-in page (no browser): the
// host page's campaign parameters must end up on the iframe's URL, and
// nothing else.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { embedSnippet, FORWARDED_PARAMS, prefillParamKeys } from '../src/embedSnippet.js';
import { UTM_KEYS } from '../src/clickIds.js';

const BASE = 'https://forms.example.com';

function run(snippet, pageSearch, cookie = '') {
  const script = snippet.split('<script>')[1].split('</script>')[0];
  const posted = [];
  const frame = {
    src: `${BASE}/embed/abc123`,
    style: {},
    contentWindow: { postMessage: (data, targetOrigin) => posted.push({ data, targetOrigin }) },
  };
  const listeners = [];
  const window = {
    location: { search: pageSearch },
    addEventListener: (type, fn) => listeners.push({ type, fn }),
  };
  const document = { cookie, getElementById: (id) => (id === 'openflow-abc123' ? frame : null) };
  new Function('window', 'document', 'URLSearchParams', 'URL', script)(window, document, URLSearchParams, URL);
  const dispatch = (event) => listeners.filter(l => l.type === 'message').forEach(l => l.fn(event));
  return { frame, listeners, posted, dispatch };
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
  const onMessage = (e) => listeners.filter(l => l.type === 'message').forEach(l => l.fn(e));
  onMessage({ source: {}, data: { type: 'openflow-resize', height: 999 } });
  assert.equal(frame.style.height, undefined);
  onMessage({ source: frame.contentWindow, data: { type: 'openflow-resize', height: '812' } });
  assert.equal(frame.style.height, '812px');
  onMessage({ source: frame.contentWindow, data: { type: 'openflow-resize', height: 'x' } });
  assert.equal(frame.style.height, '812px');
});

test("answers the form's request with this page's Meta Pixel cookies, only to its own frame and origin", () => {
  for (const autoResize of [false, true]) {
    const { frame, posted, dispatch } = run(embedSnippet({ baseUrl: BASE, slug: 'abc123', autoResize }), '',
      'other=1; _fbp=fb.1.1700000000000.123456789; _fbc=fb.1.1700000000001.AbC%2DdEf');
    const request = { type: 'openflow-meta-cookies-request', nonce: 'n1' };
    dispatch({ source: {}, origin: BASE, data: request });              // another frame
    dispatch({ source: frame.contentWindow, origin: 'https://evil.example', data: request }); // navigated away
    dispatch({ source: frame.contentWindow, origin: BASE, data: { type: 'something-else' } });
    assert.equal(posted.length, 0);
    dispatch({ source: frame.contentWindow, origin: BASE, data: request });
    assert.deepEqual(posted, [{
      data: { type: 'openflow-meta-cookies', nonce: 'n1', fbp: 'fb.1.1700000000000.123456789', fbc: 'fb.1.1700000000001.AbC-dEf' },
      targetOrigin: BASE,
    }]);
  }
});

test('answers with empty values when the page has no Pixel cookies', () => {
  const { frame, posted, dispatch } = run(embedSnippet({ baseUrl: BASE, slug: 'abc123' }), '', 'x=%E0%A4%A');
  dispatch({ source: frame.contentWindow, origin: BASE, data: { type: 'openflow-meta-cookies-request', nonce: 'n2' } });
  assert.deepEqual(posted[0].data, { type: 'openflow-meta-cookies', nonce: 'n2', fbp: '', fbc: '' });
});

test("keeps parameters already on the iframe's own src", () => {
  const snippet = embedSnippet({ baseUrl: BASE, slug: 'abc123' });
  const script = snippet.split('<script>')[1].split('</script>')[0];
  const frame = { src: `${BASE}/embed/abc123?service=lead-systems`, style: {}, contentWindow: {} };
  const window = { location: { search: '?utm_source=google' }, addEventListener: () => {} };
  const document = { cookie: '', getElementById: () => frame };
  new Function('window', 'document', 'URLSearchParams', 'URL', script)(window, document, URLSearchParams, URL);
  assert.deepEqual(Object.fromEntries(new URL(frame.src).searchParams), { service: 'lead-systems', utm_source: 'google' });
});

test('forwards the parameters of questions that prefill from the URL', () => {
  const steps = [
    { id: 'a', key: 'service', type: 'select', options: ['Lead Systems'], urlPrefill: { enabled: true, skip: true } },
    { id: 'b', key: 'budget', type: 'select', options: ['Low'] },
    { id: 'c', key: 'name', type: 'text', urlPrefill: { enabled: true } },
  ];
  assert.deepEqual(prefillParamKeys(steps), ['service']);
  const { frame } = run(embedSnippet({ baseUrl: BASE, slug: 'abc123', prefillKeys: prefillParamKeys(steps) }),
    '?service=lead-systems&budget=low&gclid=G');
  assert.deepEqual(Object.fromEntries(new URL(frame.src).searchParams), { gclid: 'G', service: 'lead-systems' });
});
