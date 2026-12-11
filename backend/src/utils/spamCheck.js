// Spam / fake-lead checks for public submissions (ROADMAP OF-7, first-party
// part). Pure functions, no network: the public submit route calls
// `assessSubmission` after its validation, and a submission with any reason is
// stored with status 'spam' and held — not forwarded to integrations or calon
// — until the operator releases it. So the checks may err on the side of
// flagging: a false positive costs a click, not a lead.
//
// Two kinds of signal:
//   - bot signals: a filled honeypot input, a missing/forged/expired start
//     token (models/formStartToken.js), a submit sooner than MIN_FILL_MS after
//     the form was loaded;
//   - fake contact data: disposable or placeholder e-mail addresses, obvious
//     provider typos, made-up phone numbers, placeholder names, links/HTML in
//     name fields, link-stuffed long text, choice answers the form never
//     offered.
// Reason codes are stable (stored in metadata.spam.reasons, shown in the admin
// UI); add new ones at the end of REASONS.

const fs = require('fs');
const path = require('path');
const { flattenFields } = require('./steps');

const REASONS = {
  honeypot: 'Hidden bot-trap field was filled in',
  no_token: 'Submitted without loading the form (no start token)',
  bad_token: 'Start token is invalid or belongs to another form',
  token_expired: 'Form was loaded more than 24 hours before submitting',
  too_fast: 'Submitted within seconds of loading the form',
  disposable_email: 'Disposable (throwaway) e-mail domain',
  placeholder_email: 'Placeholder e-mail address (test@…, example.com, …)',
  email_typo: 'E-mail domain looks like a typo (gmail.con, …)',
  fake_phone: 'Phone number looks made up (too short, 0000000, 1234567, …)',
  fake_name: 'Name looks made up (asdf, test, Mustermann, …)',
  link_in_name: 'Link or HTML in a name field',
  html_in_text: 'HTML or BBCode markup in a text answer',
  links_in_text: 'Several links in a text answer',
  invalid_choice: 'Choice answer that the form does not offer',
};

const MIN_FILL_MS = 3000;
const MAX_TOKEN_AGE_MS = 24 * 60 * 60 * 1000;

// ---------------------------------------------------------------------------
// E-mail
// ---------------------------------------------------------------------------

let disposableDomains = null;
function loadDisposableDomains() {
  if (disposableDomains) return disposableDomains;
  const file = path.join(__dirname, '../data/disposable-email-domains.txt');
  const set = new Set();
  try {
    for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
      const d = line.trim().toLowerCase();
      if (d && !d.startsWith('#')) set.add(d);
    }
  } catch { /* list missing: the other checks still run */ }
  disposableDomains = set;
  return set;
}

// RFC 2606 / 6761 names and German "Beispiel"/"Muster" equivalents nobody
// receives real mail at.
const PLACEHOLDER_DOMAINS = new Set([
  'example.com', 'example.org', 'example.net', 'example.de',
  'beispiel.de', 'beispiel.com', 'muster.de', 'mustermann.de', 'musterfirma.de', 'musterdomain.de',
  'test.com', 'test.de', 'test.net', 'test.org', 'testing.com', 'test.test',
  'asdf.com', 'asdf.de', 'qwertz.de', 'qwerty.com', 'abc.de', 'xyz.de',
  'domain.com', 'domain.de',
]);
const PLACEHOLDER_TLDS = new Set(['test', 'example', 'invalid', 'localhost', 'local', 'lan', 'internal']);
const PLACEHOLDER_LOCALS = new Set([
  'test', 'testing', 'tester', 'test1', 'test12', 'test123', 'test1234', 'testtest',
  'asdf', 'asdfgh', 'asdfasdf', 'qwertz', 'qwerty', 'abc', 'abcd', 'abc123',
  'xxx', 'xxxx', 'xyz', 'aaa', 'aaaa', 'foo', 'bar', 'foobar',
  'fake', 'spam', 'nomail', 'no-mail', 'none', 'keine', 'nein', 'no', 'noreply', 'no-reply',
  'max.mustermann', 'maxmustermann', 'mustermann', 'erika.mustermann', 'john.doe', 'jane.doe', 'johndoe',
]);
// Misspellings of the big providers. A typo is not a fake, but the lead is
// unreachable either way — holding it lets the operator spot and fix it.
const TYPO_DOMAINS = new Set([
  'gmail.co', 'gmail.cm', 'gmail.om', 'gmail.cmo', 'gmial.com', 'gmai.com', 'gamil.com', 'gnail.com', 'gmaill.com', 'gmal.com', 'gmail.comm',
  'googlemail.co', 'hotmial.com', 'hotmai.com', 'hotmal.com', 'hotmail.co', 'outlok.com', 'outlook.co', 'yaho.com', 'yahoo.co',
  'gmx.dee', 'gmx.d', 'gmx.ed', 'web.dee', 'web.d', 'web.ed', 'wep.de', 't-onlie.de', 't-onine.de', 'tonline.de',
  'icloud.co', 'iclod.com',
]);
const TYPO_TLDS = new Set(['con', 'cmo', 'ocm', 'vom', 'xom', 'comm', 'coom']);

function emailReasons(value) {
  if (typeof value !== 'string') return [];
  const email = value.trim().toLowerCase();
  const at = email.lastIndexOf('@');
  if (at < 1) return [];
  const local = email.slice(0, at);
  const domain = email.slice(at + 1).replace(/\.$/, '');
  const labels = domain.split('.');
  const tld = labels[labels.length - 1];
  const reasons = [];

  // The domain itself or any parent (x.mailinator.com) on the list.
  const disposable = loadDisposableDomains();
  for (let i = 0; i < labels.length - 1; i++) {
    if (disposable.has(labels.slice(i).join('.'))) { reasons.push('disposable_email'); break; }
  }
  if (PLACEHOLDER_DOMAINS.has(domain) || PLACEHOLDER_TLDS.has(tld) || PLACEHOLDER_LOCALS.has(local)) {
    reasons.push('placeholder_email');
  }
  if (TYPO_DOMAINS.has(domain) || TYPO_TLDS.has(tld)) reasons.push('email_typo');
  return reasons;
}

// ---------------------------------------------------------------------------
// Phone
// ---------------------------------------------------------------------------

// Longest run of consecutive ascending or descending digits (0123…, 9876…).
function longestSequentialRun(digits) {
  let best = 1, up = 1, down = 1;
  for (let i = 1; i < digits.length; i++) {
    const d = digits.charCodeAt(i) - digits.charCodeAt(i - 1);
    up = d === 1 ? up + 1 : 1;
    down = d === -1 ? down + 1 : 1;
    best = Math.max(best, up, down);
  }
  return best;
}

function phoneReasons(value) {
  if (typeof value !== 'string' || value.trim() === '') return [];
  const digits = value.replace(/\D/g, '');
  if (digits.length < 6) return ['fake_phone'];
  // The subscriber part: the last 7 digits, past any country / area code.
  const tail = digits.slice(-7);
  if (/(\d)\1{6,}/.test(digits)) return ['fake_phone'];             // 0000000, 5555555
  if (longestSequentialRun(tail) >= 6) return ['fake_phone'];       // 1234567, 9876543
  if (/^(\d{2})\1{3,}$/.test(digits)) return ['fake_phone'];         // 01010101, 12121212
  return [];
}

// ---------------------------------------------------------------------------
// Names and free text
// ---------------------------------------------------------------------------

const NAME_KEY_RE = /(^|_)(name|names|vorname|nachname|firstname|lastname|first_name|last_name|full_name|fullname|surname|given_name|family_name|contact_person|ansprechpartner)($|_)/;
const NAME_AUTOCOMPLETE = new Set(['name', 'given-name', 'family-name', 'additional-name', 'nickname']);

function isNameField(field) {
  if (field.type !== 'text') return false;
  if (NAME_AUTOCOMPLETE.has(field.autocomplete)) return true;
  return typeof field.key === 'string' && NAME_KEY_RE.test(field.key);
}

const PLACEHOLDER_NAMES = new Set([
  'test', 'testing', 'tester', 'test test', 'testname', 'asdf', 'qwertz', 'qwerty', 'xxx', 'abc', 'xyz',
  'fake', 'spam', 'none', 'keine', 'n/a', '-', '.', 'no name', 'noname',
  'mustermann', 'max mustermann', 'erika mustermann', 'musterfrau', 'john doe', 'jane doe',
]);
const KEYBOARD_ROWS = ['qwertzuiopü', 'qwertyuiop', 'asdfghjklöä', 'yxcvbnm', 'zxcvbnm', '1234567890'];

function nameReasons(value) {
  if (typeof value !== 'string') return [];
  const v = value.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!v) return [];
  if (/https?:\/\/|www\.|<[a-z!/]|\[url|\[link/.test(v)) return ['link_in_name'];
  if (PLACEHOLDER_NAMES.has(v)) return ['fake_name'];
  const letters = v.replace(/[\s.\-']/g, '');
  if (letters.length >= 2 && /^(.)\1+$/.test(letters)) return ['fake_name']; // aaaa, xx
  // Keyboard mash: the start of a row (asdf, qwer, yxcv) or six or more keys in
  // a row anywhere (sdfghj). Shorter runs inside a row can be real surnames (Wertz).
  if (KEYBOARD_ROWS.some(row => (letters.length >= 4 && row.startsWith(letters)) || (letters.length >= 6 && row.includes(letters)))) {
    return ['fake_name'];
  }
  return [];
}

const MARKUP_RE = /<\s*(a|script|iframe|img|div|span|p|b|strong|style|meta|link|form)\b[^>]*>|\[url\s*=|\[url\]|\[link\s*=/i;
const URL_RE = /\bhttps?:\/\/|\bwww\./gi;

function textReasons(field, value) {
  if (typeof value !== 'string' || value === '') return [];
  if (MARKUP_RE.test(value)) return ['html_in_text'];
  if (field.type === 'textarea' && (value.match(URL_RE) || []).length >= 3) return ['links_in_text'];
  return [];
}

// ---------------------------------------------------------------------------
// Choices
// ---------------------------------------------------------------------------

function optionValues(field) {
  return (Array.isArray(field.options) ? field.options : []).map(opt => (
    typeof opt === 'string' ? opt : (opt && (opt.value ?? opt.label))
  )).filter(v => v !== undefined && v !== null).map(String);
}

// Only flags what the real renderer can never send. Options can change while a
// visitor has the form open, which is why this holds the lead instead of
// rejecting it with a 400.
function choiceReasons(field, value) {
  if (value === undefined || value === null || value === '') return [];
  if (field.type === 'yes-no') {
    return value === 'yes' || value === 'no' ? [] : ['invalid_choice'];
  }
  const allowed = optionValues(field);
  if (allowed.length === 0) return [];
  if (field.type === 'select' || field.type === 'image-select') {
    return allowed.includes(String(value)) ? [] : ['invalid_choice'];
  }
  if (field.type === 'multi-select') {
    if (!Array.isArray(value)) return ['invalid_choice'];
    const unknown = value.filter(v => !allowed.includes(String(v)));
    // The "Other" box adds at most one free-text answer.
    const permitted = field.allowOther ? 1 : 0;
    return unknown.length > permitted ? ['invalid_choice'] : [];
  }
  return [];
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

// Is the filter on for this form? Globally off with OPENFLOW_SPAM_FILTER=off
// (read per call, like OPENFLOW_2FA_DISABLED); per form off with
// end_screen.spam.enabled === false. On by default, also for forms saved
// before the setting existed.
function spamFilterEnabled(endScreen) {
  const env = String(process.env.OPENFLOW_SPAM_FILTER || '').trim().toLowerCase();
  if (['off', 'false', '0', 'no', 'disabled'].includes(env)) return false;
  return !(endScreen && endScreen.spam && endScreen.spam.enabled === false);
}

// `token` is the result of formStartToken.verifyStartToken: { ok, issuedAt }
// or { ok: false, reason: 'missing' | 'invalid' }.
function assessSubmission({ steps, data, honeypot, token, now = Date.now(), settings = {} }) {
  const reasons = new Set();

  const trap = typeof honeypot === 'string' ? honeypot.trim() : honeypot;
  if (trap) reasons.add('honeypot');
  if (!token || !token.ok) {
    reasons.add(token && token.reason === 'invalid' ? 'bad_token' : 'no_token');
  } else {
    const age = now - token.issuedAt;
    if (age < MIN_FILL_MS) reasons.add('too_fast');
    else if (age > MAX_TOKEN_AGE_MS) reasons.add('token_expired');
  }

  for (const field of flattenFields(steps)) {
    const value = data[field.id];
    if (value === undefined || value === null || value === '') continue;
    let found = [];
    if (field.type === 'email') {
      found = emailReasons(value);
      if (settings.allowDisposable) found = found.filter(r => r !== 'disposable_email');
    } else if (field.type === 'phone') {
      found = phoneReasons(value);
    } else if (field.type === 'text' || field.type === 'textarea') {
      found = isNameField(field) ? nameReasons(value) : [];
      if (found.length === 0) found = textReasons(field, value);
    } else if (['select', 'multi-select', 'image-select', 'yes-no'].includes(field.type)) {
      found = choiceReasons(field, value);
    }
    found.forEach(r => reasons.add(r));
  }

  const list = Object.keys(REASONS).filter(r => reasons.has(r));
  return { spam: list.length > 0, reasons: list };
}

module.exports = {
  REASONS,
  MIN_FILL_MS,
  MAX_TOKEN_AGE_MS,
  assessSubmission,
  spamFilterEnabled,
  // exported for tests
  emailReasons,
  phoneReasons,
  nameReasons,
  textReasons,
  choiceReasons,
  isNameField,
};
