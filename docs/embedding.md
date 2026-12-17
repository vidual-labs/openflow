<sub>[← README](../README.md) · [All docs](README.md)</sub>

# Embedding & tracking

The form's **Embed** tab hands out both snippets below, filled in for that
form. Copy them from there.

## iFrame

```html
<iframe id="openflow-FORM_SLUG"
  src="https://your-domain.com/embed/FORM_SLUG"
  width="100%" height="600" frameborder="0"
  style="border:none;border-radius:12px;"></iframe>
<script>
(function () {
  var frame = document.getElementById('openflow-FORM_SLUG');
  // Hand this page's campaign parameters (UTMs, ad click IDs) to the form.
  var keys = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'gclid', 'gbraid', 'wbraid', 'fbclid'];
  var page = new URLSearchParams(window.location.search), pass = new URLSearchParams(), n = 0;
  if (frame) pass = new URLSearchParams(frame.src.split('?')[1] || '');
  keys.forEach(function (k) { var v = page.get(k); if (v) { pass.set(k, v); n++; } });
  if (frame && n) frame.src = frame.src.split('?')[0] + '?' + pass.toString();
  // Answer the form's request for this page's Meta Pixel cookies (at submit, after consent).
  window.addEventListener('message', function (e) {
    if (!frame || e.source !== frame.contentWindow || !e.data || e.data.type !== 'openflow-meta-cookies-request') return;
    var origin = new URL(frame.src).origin;
    if (e.origin !== origin) return;
    function cookie(n) {
      var m = document.cookie.match(new RegExp('(?:^|; )' + n + '=([^;]*)'));
      try { return m ? decodeURIComponent(m[1]) : ''; } catch (err) { return ''; }
    }
    frame.contentWindow.postMessage({ type: 'openflow-meta-cookies', nonce: e.data.nonce, fbp: cookie('_fbp'), fbc: cookie('_fbc') }, origin);
  });
})();
</script>
```

### Campaign parameters (UTMs, Google Ads / Meta click IDs)

An iframe only sees its own URL, a bare `/embed/FORM_SLUG`. Without the
script, a visitor arriving at `landing.example/?utm_source=google&gclid=…`
submits without them: the response shows no source, and the Google Ads and
Meta conversion uploads skip the lead. The script copies exactly these
parameters from the page URL onto the iframe's URL (nothing else from the page
URL is passed on), and only when the page has one, so an ordinary visit loads
the form once. The form then treats them as on its own link: it captures them
only after cookie consent when the form asks for consent.

The script also hands the form the **Meta Pixel cookies** (`_fbp`/`_fbc`) of
the page, which the iframe can't read: a Pixel on your landing page sets them
there, not inside the frame. Only when the form is submitted, and only once
its cookie consent allows it, the form asks the page for them; the script
answers the form's own frame only, at the form's origin, and the cookies never
appear in a URL. The [Meta Conversions API](integrations/meta-conversion-api.md)
integration then matches the lead with them.

Keep the script right after the iframe. A plain `<iframe>` without it still
works, just without the campaign data (the form waits about 0.3 s for an
answer at submit, then sends without the cookies). The WordPress plugin does
the same on its own (since plugin 1.1.0; the Pixel cookies since 1.2.0; the
prefill parameters below since 1.3.0).

### Prefilling answers from the URL

A choice question (Single Choice, Multiple Choice, Image Select, Yes/No) with
**Prefill from URL parameter** ticked takes its answer from a query parameter
named after its **field key**:

```
https://your-domain.com/f/FORM_SLUG?service=lead-systems
https://your-domain.com/embed/FORM_SLUG?service=lead-systems
```

- The value is matched to an option's value or label, ignoring case, spaces,
  dashes and underscores: `lead-systems`, `Lead Systems` and `LEAD_SYSTEMS`
  all pick the option "Lead Systems". Multiple Choice takes a comma-separated
  list (all entries must match); Yes/No takes `yes`/`no` (`ja`/`nein`,
  `true`/`false`).
- With **Skip this question when the link answers it** (the default) the step
  is not shown at all; otherwise it shows with the option already picked. The
  answer is submitted like any other and conditional logic sees it.
- A value that names no option is ignored, and the question is asked as usual.

For an embedded form, the embed code from the Embed tab forwards these
parameters from the host page too (`host.example/page?service=lead-systems`),
next to the campaign parameters; copy it again after turning prefill on for a
question. A parameter written straight into the iframe's `src` is kept as well.
The WordPress plugin (1.3.0+) finds these parameters on its own: it reads the
form from your OpenFlow server's public form endpoint and caches the answer
for 10 minutes, so a question you switch to prefilling reaches WordPress pages
within that time. If the server can't be reached, the plugin passes on only the
campaign parameters until it can.

## iFrame with Auto-Resize

```html
<iframe id="openflow-FORM_SLUG"
  src="https://your-domain.com/embed/FORM_SLUG"
  width="100%" height="600" frameborder="0"
  style="border:none;border-radius:12px;"></iframe>
<script>
(function () {
  var frame = document.getElementById('openflow-FORM_SLUG');
  // Hand this page's campaign parameters (UTMs, ad click IDs) to the form.
  var keys = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'gclid', 'gbraid', 'wbraid', 'fbclid'];
  var page = new URLSearchParams(window.location.search), pass = new URLSearchParams(), n = 0;
  if (frame) pass = new URLSearchParams(frame.src.split('?')[1] || '');
  keys.forEach(function (k) { var v = page.get(k); if (v) { pass.set(k, v); n++; } });
  if (frame && n) frame.src = frame.src.split('?')[0] + '?' + pass.toString();
  // Answer the form's request for this page's Meta Pixel cookies (at submit, after consent).
  window.addEventListener('message', function (e) {
    if (!frame || e.source !== frame.contentWindow || !e.data || e.data.type !== 'openflow-meta-cookies-request') return;
    var origin = new URL(frame.src).origin;
    if (e.origin !== origin) return;
    function cookie(n) {
      var m = document.cookie.match(new RegExp('(?:^|; )' + n + '=([^;]*)'));
      try { return m ? decodeURIComponent(m[1]) : ''; } catch (err) { return ''; }
    }
    frame.contentWindow.postMessage({ type: 'openflow-meta-cookies', nonce: e.data.nonce, fbp: cookie('_fbp'), fbc: cookie('_fbc') }, origin);
  });
  // Only the form's own frame may resize it, and only to a sane height.
  window.addEventListener('message', function (e) {
    if (!frame || e.source !== frame.contentWindow || !e.data || e.data.type !== 'openflow-resize') return;
    var h = parseInt(e.data.height, 10);
    if (h > 0 && h < 20000) frame.style.height = h + 'px';
  });
})();
</script>
```

After a successful submission the iframe also posts
`{ type: 'openflow-submit', formId, eventId }` to the page, e.g. to fire a
Meta Pixel `Lead` with `eventID: e.data.eventId` (see
[`integrations/meta-conversion-api.md`](integrations/meta-conversion-api.md)).

## WordPress

1. Upload `wordpress-plugin/openflow/` to `/wp-content/plugins/`
2. Activate the plugin
3. Go to **Settings → OpenFlow** and enter your server URL
4. Use anywhere:

```
[openflow slug="your-form-slug" height="600" autoresize="true"]
```

Also available as a **WPBakery element** and **Gutenberg block**. The plugin
passes the page's campaign parameters and the form's
[prefill parameters](#prefilling-answers-from-the-url) on to the form, like the
embed code above.

## Custom URL Slug

Every form is reachable at `/f/<slug>`. Open the form's **Embed** tab to rename the slug from the auto-generated 8-character code to anything memorable (e.g. `/f/spring-launch`). Rules:

- Lowercase letters, digits, hyphens. 3–60 characters.
- No leading/trailing or consecutive hyphens.
- Reserved labels (`admin`, `api`, `login`, `embed`, `f`, `dashboard`, …) are rejected.
- Must be unique across all forms.

Previously shared URLs keep working: when you change a slug, the old one is recorded in a history table and visits to it transparently load the form at its current slug. The browser URL bar is updated to the canonical address so subsequent shares use the new URL.

## Custom Subdomains

Each form can also live on its own subdomain (`acme.forms.example.com`) — see **[subdomains.md](subdomains.md)**.

## 🏷️ GTM Events

OpenFlow automatically pushes events to the Google Tag Manager dataLayer:

| Event | Trigger | Data |
|-------|---------|------|
| `openflow_step` | Each step change | `formId`, `stepIndex`, `stepId` |
| `openflow_submit` | Form submitted | `formId`, `formTitle`, `eventId` (the submission id, for Meta Pixel deduplication) |

Set the container ID per form under **GTM, GDPR & Spam → GTM Container ID** (it must look like `GTM-XXXXXXX`). Only **admins** can set or change it; other users see it read-only and can only remove it.

Browsers signed in to OpenFlow never load a form's GTM container — the form shows a small notice instead — because the container is third-party script running on OpenFlow's own address. **Test tracking in a private window.** See [Tracking scripts and your admin session](production.md#tracking-scripts-and-your-admin-session).

### 🍪 Cookie consent banner

Optionally, a consent banner can be shown **before** the GTM container is loaded — GTM only fires once the visitor accepts, and the choice is remembered in their browser so the banner doesn't reappear. Enable it under **GTM, GDPR & Spam → Cookie / Tracking Consent Banner**; the message and both button labels are editable. A GTM container ID must be set first.

The same consent gates the UTM parameters (`utm_source`, `utm_medium`, `utm_campaign`, `utm_term`, `utm_content`; stored with the response and shown on the Responses page) and the ad click IDs that the [Google Ads](integrations/README.md#-google-ads-server-side-conversion) (`gclid`/`gbraid`/`wbraid`) and [Meta Conversions API](integrations/README.md#-meta-conversions-api) (`fbclid`, `_fbp`/`_fbc` cookies) integrations rely on.
