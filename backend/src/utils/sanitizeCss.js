// Strips constructs from user-supplied CSS that can be used to exfiltrate
// data or load external resources: @import, url(...) (attribute/CSS
// exfiltration and remote stylesheet loading), old IE expression()/behavior,
// and any raw "javascript:" reference. This is a blunt allow-most/strip-a-few
// filter, not a full CSS parser — it favors keeping the feature usable
// (colors, fonts, spacing) over completeness.
//
// Comments and backslash escapes go first: the browser decodes `\75 rl(` to
// `url(`, so an escape would smuggle any of the words below past the regexes.
// image-set()/src() load resources without writing url(, and @font-face can
// only load a remote font. The rules repeat until nothing changes, so
// removing one construct can't stitch together a new one ("uurl()rl(").
function stripOnce(css) {
  return css
    .replace(/\/\*[\s\S]*?(\*\/|$)/g, '')
    .replace(/\\/g, '')
    .replace(/@import[^;]*;?/gi, '')
    .replace(/@font-face\s*\{[^}]*\}?/gi, '')
    .replace(/url\s*\([^)]*\)?/gi, '')
    .replace(/(-webkit-)?image-set\s*\([^)]*\)?/gi, '')
    .replace(/\bsrc\s*\([^)]*\)?/gi, '')
    .replace(/expression\s*\([^)]*\)?/gi, '')
    .replace(/behavior\s*:[^;]*;?/gi, '')
    .replace(/javascript\s*:/gi, '')
    .replace(/<\/?script[^>]*>/gi, '')
    .replace(/<\/?style[^>]*>/gi, '');
}

function sanitizeCss(css) {
  if (typeof css !== 'string') return '';
  let out = css;
  for (let i = 0; i < 10; i++) {
    const next = stripOnce(out);
    if (next === out) break;
    out = next;
  }
  return out;
}

module.exports = { sanitizeCss };
