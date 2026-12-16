// Prefilling choice questions from the form URL's query string.
//
// An operator can switch it on per field (`field.urlPrefill = { enabled, skip }`,
// FormEditor's "Prefill from URL" box). The parameter's name is the field's
// stable key, so a site that already knows the answer can link straight past
// the question: /f/<slug>?service=lead-systems or /embed/<slug>?service=… sets
// the `service` question and, with `skip`, never shows it.
//
// Only choice fields take part, and only a value that matches one of the
// field's options counts: anything else (a typo, an option that was renamed,
// someone poking at the URL) is ignored and the question shows as usual, so a
// stale link can never produce an answer the form doesn't offer.

import { flattenFields } from './utils/steps.js';

export const URL_PREFILL_TYPES = ['select', 'multi-select', 'image-select', 'yes-no'];

const TRANSLIT = { ä: 'ae', ö: 'oe', ü: 'ue', ß: 'ss', æ: 'ae', ø: 'oe', å: 'aa' };

// "Lead Systems", "lead-systems", "lead_systems" and "LEAD SYSTEMS" all compare equal.
export function normalizeChoice(text) {
  let s = String(text == null ? '' : text).trim().toLowerCase();
  s = s.replace(/[äöüßæøå]/g, c => TRANSLIT[c]);
  s = s.normalize('NFD').replace(/[̀-ͯ]/g, '');
  return s.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

// [{ value, label }] — the value is what the renderer stores for the option.
function choiceOptions(field) {
  if (field.type === 'yes-no') {
    return [
      { value: 'yes', label: 'yes', aliases: ['ja', 'true', '1'] },
      { value: 'no', label: 'no', aliases: ['nein', 'false', '0'] },
    ];
  }
  return (field.options || []).map(opt => {
    if (typeof opt === 'string') return { value: opt, label: opt };
    const value = field.type === 'image-select' ? opt.value : (opt.value ?? opt.label);
    return { value, label: opt.label };
  }).filter(o => o.value !== undefined && o.value !== null && o.value !== '');
}

// The stored value of the option `raw` names, or null when none does.
export function matchChoice(field, raw) {
  const wanted = normalizeChoice(raw);
  if (!wanted) return null;
  for (const opt of choiceOptions(field)) {
    const names = [opt.value, opt.label, ...(opt.aliases || [])];
    if (names.some(n => n !== undefined && n !== null && normalizeChoice(n) === wanted)) return opt.value;
  }
  return null;
}

export function isUrlPrefillable(field) {
  return !!field && URL_PREFILL_TYPES.includes(field.type);
}

// { answers: { [fieldId]: value }, skipFieldIds: Set<fieldId> } for the fields
// that opted in and whose parameter names one of their options. A Multiple
// Choice parameter is a comma-separated list; every entry must match.
export function urlPrefillAnswers(steps, search) {
  const answers = {};
  const skipFieldIds = new Set();
  let params;
  try {
    params = new URLSearchParams(search || '');
  } catch {
    return { answers, skipFieldIds };
  }
  for (const field of flattenFields(steps)) {
    if (!field?.urlPrefill?.enabled || !isUrlPrefillable(field) || !field.key) continue;
    const raw = params.get(field.key);
    if (raw === null || raw.trim() === '') continue;
    let value = null;
    if (field.type === 'multi-select') {
      const picked = raw.split(',').map(part => matchChoice(field, part));
      if (picked.length && picked.every(v => v !== null)) value = [...new Set(picked)];
    } else {
      value = matchChoice(field, raw);
    }
    if (value === null) continue;
    answers[field.id] = value;
    if (field.urlPrefill.skip !== false) skipFieldIds.add(field.id);
  }
  return { answers, skipFieldIds };
}

// Whether a step is answered entirely from the URL and asked to be skipped: a
// combined step only when every one of its fields is.
export function isStepSkippedByUrl(step, skipFieldIds) {
  if (!skipFieldIds || skipFieldIds.size === 0) return false;
  const fields = flattenFields([step]);
  return fields.length > 0 && fields.every(f => skipFieldIds.has(f.id));
}
