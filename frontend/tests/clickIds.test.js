// Run with `npm test` (node --test). The capture helpers take the query
// string as an argument, so no browser is needed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { captureTracking, captureUtms, captureClickIds, UTM_KEYS, withMetaCookies, requestHostMetaCookies } from '../src/clickIds.js';

test('captures the five UTM parameters', () => {
  const search = '?utm_source=google&utm_medium=cpc&utm_campaign=test&utm_term=red%20shoes&utm_content=ad-1';
  assert.deepEqual(captureUtms(search), {
    utm_source: 'google', utm_medium: 'cpc', utm_campaign: 'test', utm_term: 'red shoes', utm_content: 'ad-1',
  });
  assert.deepEqual(UTM_KEYS, ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content']);
});

test('ignores empty and unknown parameters', () => {
  assert.deepEqual(captureUtms('?utm_source=&utm_id=5&utm_medium=%20%20&email=a%40b.de'), {});
});

test('trims, strips control characters and caps the length', () => {
  const long = 'x'.repeat(300);
  const out = captureUtms(`?utm_source=%20news%0Aletter%20&utm_campaign=${long}`);
  assert.equal(out.utm_source, 'newsletter');
  assert.equal(out.utm_campaign.length, 200);
});

test('combines click ids and UTMs (acceptance URL)', () => {
  const out = captureTracking('?gclid=TEST123&utm_source=google&utm_medium=cpc&utm_campaign=test');
  assert.deepEqual(out, { gclid: 'TEST123', utm_source: 'google', utm_medium: 'cpc', utm_campaign: 'test' });
});

test('keeps the existing click-id capture unchanged', () => {
  const ids = captureClickIds('?gbraid=gb&wbraid=wb&fbclid=abc');
  assert.equal(ids.gbraid, 'gb');
  assert.equal(ids.wbraid, 'wb');
  assert.match(ids.fbc, /^fb\.1\.\d{13}\.abc$/);
  assert.ok(!('utm_source' in ids));
});

// A stand-in for the iframe's window and the embedding page around it.
function fakeFrame(reply) {
  const listeners = new Set();
  const win = {
    addEventListener: (type, fn) => listeners.add(fn),
    removeEventListener: (type, fn) => listeners.delete(fn),
  };
  win.parent = {
    postMessage: (data) => {
      if (reply) setTimeout(() => [...listeners].forEach(fn => fn(reply(data, win.parent))), 0);
    },
  };
  return { win, listeners };
}

test('requestHostMetaCookies takes the embedding page\'s answer to its own request', async () => {
  const { win, listeners } = fakeFrame((req, parent) => ({
    source: parent, data: { type: 'openflow-meta-cookies', nonce: req.nonce, fbp: 'fb.1.1.2', fbc: '', extra: 'x' },
  }));
  assert.deepEqual(await requestHostMetaCookies({ win }), { fbp: 'fb.1.1.2' });
  assert.equal(listeners.size, 0);
});

test('requestHostMetaCookies ignores other senders and stale answers, then gives up', async () => {
  const { win, listeners } = fakeFrame((req, parent) => ({
    source: parent, data: { type: 'openflow-meta-cookies', nonce: 'someone-else', fbp: 'fb.1.1.2' },
  }));
  assert.deepEqual(await requestHostMetaCookies({ win, timeoutMs: 20 }), {});
  const other = fakeFrame((req) => ({ source: {}, data: { type: 'openflow-meta-cookies', nonce: req.nonce, fbp: 'fb.1.1.2' } }));
  assert.deepEqual(await requestHostMetaCookies({ win: other.win, timeoutMs: 20 }), {});
  assert.equal(listeners.size, 0);
});

test('requestHostMetaCookies resolves at once outside a frame and with an old embed code', async () => {
  const top = { addEventListener() {}, removeEventListener() {} };
  top.parent = top;
  assert.deepEqual(await requestHostMetaCookies({ win: top }), {});
  const silent = fakeFrame(null);
  assert.deepEqual(await requestHostMetaCookies({ win: silent.win, timeoutMs: 20 }), {});
});

test('withMetaCookies prefers the embedding page\'s cookies and keeps the fbclid rule', () => {
  globalThis.document = { cookie: '_fbp=fb.1.9.own; _fbc=fb.1.9.OLD' };
  try {
    assert.deepEqual(withMetaCookies({}, { fbp: 'fb.1.1.host', fbc: 'fb.1.1.CLICK' }), { fbp: 'fb.1.1.host', fbc: 'fb.1.1.CLICK' });
    assert.deepEqual(withMetaCookies({}), { fbp: 'fb.1.9.own', fbc: 'fb.1.9.OLD' });
    // An _fbc for an older click than the URL's fbclid is not used.
    assert.deepEqual(withMetaCookies({ fbc: 'fb.1.5.NEW' }, { fbc: 'fb.1.1.CLICK' }), { fbc: 'fb.1.5.NEW', fbp: 'fb.1.9.own' });
    assert.deepEqual(withMetaCookies({ fbc: 'fb.1.5.NEW' }, { fbc: 'fb.1.2.NEW' }), { fbc: 'fb.1.2.NEW', fbp: 'fb.1.9.own' });
  } finally {
    delete globalThis.document;
  }
});
