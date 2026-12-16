// Answering choice questions from the form URL (urlPrefill.js): only fields that
// opted in, only values that name one of their options.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { urlPrefillAnswers, isStepSkippedByUrl, matchChoice, normalizeChoice } from '../src/urlPrefill.js';

const service = {
  id: 'f1', key: 'service', type: 'select',
  options: ['Lead Systems', 'Web Design', { label: 'Beratung & Strategie', value: 'consulting' }],
  urlPrefill: { enabled: true, skip: true },
};

test('normalizes case, spaces, dashes and umlauts', () => {
  assert.equal(normalizeChoice('  Lead Systems '), 'lead-systems');
  assert.equal(normalizeChoice('lead_systems'), 'lead-systems');
  assert.equal(normalizeChoice('Größe'), 'groesse');
});

test('matches an option by its label or value and stores the value', () => {
  assert.equal(matchChoice(service, 'lead-systems'), 'Lead Systems');
  assert.equal(matchChoice(service, 'WEB DESIGN'), 'Web Design');
  assert.equal(matchChoice(service, 'consulting'), 'consulting');
  assert.equal(matchChoice(service, 'beratung-strategie'), 'consulting');
  assert.equal(matchChoice(service, 'seo'), null);
  assert.equal(matchChoice(service, ''), null);
});

test('prefills and skips an opted-in field whose parameter matches', () => {
  const { answers, skipFieldIds } = urlPrefillAnswers([service], '?service=lead-systems');
  assert.deepEqual(answers, { f1: 'Lead Systems' });
  assert.ok(isStepSkippedByUrl(service, skipFieldIds));
});

test('ignores fields that did not opt in, unknown values and other types', () => {
  const off = { ...service, urlPrefill: undefined };
  assert.deepEqual(urlPrefillAnswers([off], '?service=lead-systems').answers, {});
  assert.deepEqual(urlPrefillAnswers([service], '?service=seo').answers, {});
  const text = { id: 't', key: 'name', type: 'text', urlPrefill: { enabled: true } };
  assert.deepEqual(urlPrefillAnswers([text], '?name=Eve').answers, {});
});

test('prefills without skipping when skip is off', () => {
  const step = { ...service, urlPrefill: { enabled: true, skip: false } };
  const { answers, skipFieldIds } = urlPrefillAnswers([step], '?service=web-design');
  assert.deepEqual(answers, { f1: 'Web Design' });
  assert.equal(isStepSkippedByUrl(step, skipFieldIds), false);
});

test('multiple choice takes a comma list, all entries must match', () => {
  const multi = { id: 'm', key: 'topics', type: 'multi-select', options: ['SEO', 'Ads', 'Email'], urlPrefill: { enabled: true } };
  assert.deepEqual(urlPrefillAnswers([multi], '?topics=seo,ads,seo').answers, { m: ['SEO', 'Ads'] });
  assert.deepEqual(urlPrefillAnswers([multi], '?topics=seo,print').answers, {});
});

test('yes/no and image select', () => {
  const yn = { id: 'y', key: 'existing', type: 'yes-no', urlPrefill: { enabled: true } };
  assert.deepEqual(urlPrefillAnswers([yn], '?existing=ja').answers, { y: 'yes' });
  assert.deepEqual(urlPrefillAnswers([yn], '?existing=no').answers, { y: 'no' });
  const img = { id: 'i', key: 'style', type: 'image-select', options: [{ label: 'Modern', value: 'modern', icon: 'M' }], urlPrefill: { enabled: true } };
  assert.deepEqual(urlPrefillAnswers([img], '?style=Modern').answers, { i: 'modern' });
});

test('a combined step is skipped only when all its fields are', () => {
  const other = { id: 'f2', key: 'budget', type: 'select', options: ['Low'], urlPrefill: { enabled: true } };
  const group = { id: 'g', type: 'group', fields: [service, other] };
  const one = urlPrefillAnswers([group], '?service=lead-systems');
  assert.equal(isStepSkippedByUrl(group, one.skipFieldIds), false);
  const both = urlPrefillAnswers([group], '?service=lead-systems&budget=low');
  assert.ok(isStepSkippedByUrl(group, both.skipFieldIds));
});
