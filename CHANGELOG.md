# Changelog

All notable changes to OpenFlow are documented in this file.

## [0.53.0] - 2026-12-15

Fixes from a four-way review (a client working through leads, code quality,
design/UX, security).

### Security
- **Google Sheets (service account) only accepts a real service-account key.**
  Any form owner could save "credentials" of another Google type
  (`external_account`, …) that made the server read a local file (such as the
  encryption key) or an internal URL and post it to an address of their
  choice. The key must now be `type: "service_account"`, only its e-mail and
  private key are used, and saving anything else answers 400.
- **The SSRF guard knows every IPv6 spelling of an internal address**
  (`[::ffff:7f00:1]`, `::ffff:0:…`, `::127.0.0.1`, NAT64 `64:ff9b::…`, 6to4,
  site-local, multicast, all of `fe80::/10`). Before, `http://[::ffff:127.0.0.1]/`
  passed as a webhook or calon URL, and `::ffff:a9fe:a9fe` (the metadata
  service) got past the link-local check.
- **Parallel password guesses no longer slip past the lockout.** Logins and
  `POST /api/auth/confirm-password` check one password per account at a time
  (and a few per IP), so a burst of requests can't all pass the "locked?"
  check before the first failure is recorded.
- **A stored SMTP password is never sent to a new server.** Changing the
  system e-mail host (Settings) or an e-mail integration's host now needs the
  password again (`400 password_required`).
- **Answer sizes are capped on submit.** A File Upload answer must be a file
  within its field's limit (max 37 MB, as in the browser); any other answer
  is limited to 100,000 characters, all of them together to 1,000,000. Before,
  anyone could store 50 MB per request in any text field.
- **Cross-site state changes are refused.** A signed-in browser's
  non-GET request whose `Sec-Fetch-Site` is not `same-origin` (e.g. from a
  per-form subdomain page) gets `403 cross_site`.
- **Custom CSS:** backslash escapes, comments, `image-set()`, `src()`,
  `@font-face` and `</style>` are stripped too, repeatedly until stable.
- Deleting an integration checks it belongs to the form before clearing its
  delivery history (another user's integration id answered `ok`).
- The auto-resize embed snippet (form editor, docs, WordPress plugin 1.0.1)
  only accepts messages from its own frame and only a numeric height.

### Fixed
- **Chained conditions could lose a lead:** with "B shows if A", "C (required)
  shows if B", a respondent who went back and hid B kept B's old answer, so
  the browser hid C while the server demanded it (`400 Field "C" is required`).
  Both sides now ignore the answers of a hidden step. Conditions saved with a
  number (`value: 5`) no longer crash the form.
- A required answer of only spaces is refused in the browser, as on the server.
- **Deliveries:** "Retry now" can't re-send a delivered lead or one being
  attempted (409), the sweep claims each row before sending, a delivery left
  `pending` by a crash is picked up after 10 minutes, all delivery rows exist
  before the first attempt, and one unreadable row no longer stops every later
  retry (or pending calon booking). The calon sweep no longer rewrites rows
  with nothing due.
- A restore clears the delivery queue and integration log, so a retry from
  before the restore can't re-send a restored lead.
- `BACKUP_INTERVAL_HOURS` above 576 is capped (Node ran a backup every
  millisecond).
- One damaged row no longer breaks the responses list, the CSV export or the
  public settings.
- The form editor keeps edits typed while a save is on its way.
- **Responses page:** tab, page and filters live in the URL (survive reload,
  can be linked); a slow earlier load can no longer overwrite a newer one;
  a loading state replaces the "No responses yet" flash; the UTM filter lists
  only values of the tab shown.
- **CSV export** starts with a UTF-8 byte-order mark (Excel showed "MÃ¼ller")
  and the time column is labelled `Submitted At (UTC)`.
- Uploaded files can be downloaded from the response details (always as a
  download, never opened on the admin origin).
- Analytics overview: "Last N days" are the same whole UTC days as on the
  per-form page.

### Design & accessibility
- File Upload accepts a dropped file (dropping one used to replace the form
  with the file, losing every answer).
- After a step change focus moves to the new question when the old control is
  gone, so keyboard and screen-reader users keep their place.
- Forms use `100dvh` on phones (the footer's Next button hid behind the
  browser toolbar); reduced-motion users get still backgrounds and no slides.
- Address inputs, calendar days, decorative glyphs and image options have
  proper names/states; a form that fails to load says so in the visitor's
  language instead of "Form not found".
- Admin: dialogs keep focus inside and return it on close; alerts, loading
  and "Saved!" messages are announced; no emoji icons; touch screens get 16px
  inputs (no iOS zoom); you can't "Demote" yourself; delete confirmations say
  what goes with it; failed deliveries show the integration's name.
- Published forms were pixel-diffed against 0.52.1 (`/f/` and `/embed/`,
  light and dark, desktop and phone, three steps): identical.

## [0.52.1] - 2026-12-14

### Changed
- **No page contacts Google for fonts any more.** Space Grotesk (logo
  wordmark, landing page, and the "Space Grotesk" choice in a form's Design
  tab) ships with the app again. Unlike 0.47.0 it is not the `@fontsource`
  copy but the very variable woff2 files and `@font-face` rules Google Fonts
  serves (`frontend/src/styles/fonts.css`, files and OFL licence in
  `frontend/src/fonts/space-grotesk/`), so forms render exactly as before.
  Checked by pixel-diffing published forms against 0.52.0 (default font and
  Space Grotesk, `/f/` and `/embed/`, desktop and phone) and the login page:
  identical, with no request leaving the OpenFlow host.

## [0.52.0] - 2026-12-12

### Changed
- **OpenFlow is now licensed under the PolyForm Noncommercial License 1.0.0**
  instead of GPL-3.0. Noncommercial use stays free; commercial use needs a
  license from vidual (vidual.org). Releases up to and including 0.51.0 remain
  available under GPL-3.0.
- **The WordPress plugin stays GPL-3.0-or-later** and now carries its own
  `wordpress-plugin/LICENSE`.
- The README, the landing page and the promo video say "source available"
  instead of "open source"; the README license badge is now a static badge,
  `package.json` files declare the license, and the landing page's closing
  section has a commercial-license note.
- The README's ethical use note no longer points to a preamble in `LICENSE`
  that didn't exist; it stays a non-binding request outside the license terms.

## [0.51.0] - 2026-12-11

### Added
- **Spam protection.** Every form now checks each response for bots and fake
  contact details, on the server and without any third-party service:
  a hidden trap field (honeypot), a signed start token that proves the form
  page was loaded (bots posting straight to the API have none), a 3-second
  minimum fill time, ~11,000 throwaway e-mail domains (bundled CC0 list),
  placeholder addresses (`test@…`, `example.com`) and provider typos
  (`gmail.con`), made-up phone numbers (`0123456789`, `0000000`), placeholder
  names (`asdf`, `Max Mustermann`), links/HTML in names and answers, and
  choice answers the form never offered.
- **Responses → Spam.** A flagged response is held, not deleted and not
  rejected: it is stored, listed under a new **Spam** tab with the reasons, and
  **not** sent to integrations (webhooks, e-mail, Sheets, Google Ads, Meta),
  calon or the lodgely pull. The visitor sees the normal thank-you screen.
  **Not spam** releases it: it moves to Responses and is delivered and booked
  right then (audit-logged). The dashboard shows "+n spam" next to the counts.
- Per-form settings in the editor's **GTM, GDPR & Spam** tab (switch off,
  accept throwaway addresses) and an `OPENFLOW_SPAM_FILTER=off` switch for the
  whole install.

### Changed
- `GET /api/submissions/:formId`, its CSV export and the form list's
  `submission_count` count real responses only; `?status=spam|all` shows held
  ones. Each row carries `status`, the list body `spamCount`, the form list
  `spam_count`. Existing responses are all `ok`.
- `GET /api/public/form/:slug` returns a `startToken`, which the form pages
  send back on submit together with the honeypot value.
## [0.50.1] - 2026-12-11

### Security
- Backend dev dependency `cross-spawn` (pulled in by `jest`) updated 7.0.6 →
  7.1.2 for a critical advisory (command injection on Windows). Only the test
  tooling used it; the app and the Docker image never did. `npm audit
  --audit-level=high` is clean again. 18 moderate advisories in `glob` /
  `minimatch`, also only via `jest`, remain until `jest` updates them.

## [0.50.0] - 2026-11-26

### Added
- **UTM parameters are captured.** `utm_source`, `utm_medium`, `utm_campaign`,
  `utm_term` and `utm_content` are read from the form's URL (`/f/<slug>` and
  `/embed/<slug>`) together with the ad click IDs, behind the same cookie
  consent, and stored with the response. Only these keys and the click IDs
  are kept (trimmed, plain text, max. 200 characters); no new personal data.
- **Response details.** A **Details** button on the Responses page opens a
  response with its answers, its tracking data (UTMs, `gclid`/`gbraid`/`wbraid`,
  Meta `fbc`/`fbp`) and its integration log.
- **Tracking columns and filters on the Responses page.** Optional
  "Source / Medium / Campaign" and "Google Ads click" (yes/no) columns, and
  filters for source, medium, campaign and Google Ads click. The CSV export
  follows the filters.
- **Integration log.** Every response records, per integration (Google Ads,
  Meta CAPI, webhooks, Google Sheets, e-mail), whether it was **uploaded**,
  **skipped** (no click ID) or **failed**, when, and a short summary of the
  API's answer, with the full history of attempts. It stores no payloads, no
  webhook response bodies and no hashed user data, and goes with its response
  when that is deleted.
- **Google Ads uploads are confirmed.** Google's Data Manager API processes
  uploads asynchronously, so an upload is first logged as "uploaded – awaiting
  confirmation" and its request status is checked afterwards (5 min, 20 min,
  1h20, 5h20, 17h20). A conversion Google rejects — e.g. an invalid `gclid` —
  ends up as **failed** with Google's reason, also in the Integrations tab.
- **Tracking in exports.** The CSV export adds `utm_*`, `gclid`, `gbraid`,
  `wbraid`, `fbc` columns and one `Integration: <name>` status column per
  integration. Webhook and Apps Script payloads carry a new `tracking` object
  (each key `null` when not captured), and service-account Google Sheets get
  the tracking columns after the fields — an existing sheet's header row is
  extended to the right, its columns are not moved.
- New routes: `GET /api/submissions/:formId/filters`,
  `GET /api/submissions/:formId/:submissionId/integrations`; filter query
  parameters on `GET /api/submissions/:formId` and its export.

### Changed
- **Google Ads without a click ID is "skipped", not retried.** Before, such a
  submission was retried five times and ended as a dead delivery.
- A failing webhook's error no longer includes the receiver's response body
  (`Webhook returned HTTP 500`), since a receiver may echo the lead back and
  the message is now shown in the integration log.
- The webhook body gains the `tracking` key, so its signed bytes change shape
  (additive; verifying by HMAC over the raw body keeps working).

## [0.49.1] - 2026-11-06

### Documentation
- **The README is now a short overview.** New screenshots of the form editor,
  per-form analytics, responses and three mock forms (desktop and phone), an
  animated diagram of how OpenFlow works with calon and lodgely, and a small
  animated form demo. Everything else moved, word for word, into `docs/`:
  features and field types, installation and every environment variable,
  integrations (with separate lodgely and calon pages), embedding and GTM,
  custom subdomains, the API, security and production notes, and development.
  The stale "two-factor login is not available" line under known gaps now
  says what is actually missing (app-based codes, admin-enforced 2FA).

## [0.49.0] - 2026-11-06

### Security
- **Google Tag Manager no longer runs for people signed in to OpenFlow.**
  Form pages share the admin app's address, so a form's GTM container
  (third-party script) could act with the session of anyone signed in who
  opened the form, and a regular user could add a container to their own
  form to reach an admin's session. A browser with a valid OpenFlow session
  now gets the form without its container, and the form page shows a small
  notice instead: "Google Tag Manager is off because you're signed in to
  OpenFlow. Open this form in a private window to test tracking." (German
  forms show it in German.) **Respondents see no change at all**: their
  page, banner and GTM work exactly as before. Per-form subdomains never
  receive the session cookie and are unchanged.
- **Downloading or restoring a backup, managing users and creating API
  tokens ask for your password again.** The first time in a session you
  download a backup (including a scheduled one), restore one, add, promote,
  demote, sign out or delete a user, reset their password or two-factor
  login, or create an API token, a dialog asks for your password; after that
  these work without asking for 10 minutes, in that session only. A fresh login doesn't count, wrong
  passwords count toward the usual sign-in lockout, and accounts with
  two-factor login confirm with their password alone (no code). Cancelling
  stops the action. Reading forms and submissions is not affected, so the
  lodgely connector keeps working with its API token or its login.

### Changed
- **Only admins can set or change a form's GTM container.** Other users see
  the field read-only, with a note, and can remove an existing container
  (and save), but not add or change one; the API answers `403`
  (`gtm_admin_only`). Containers already on their forms keep working, saving
  such a form still works, and duplicating a form keeps its container.
  Because forms belong to their owner, a user who needs GTM on a new form
  needs an admin to own that form for now.
- **To test tracking, open the form in a private window** (or another browser
  profile). A form tab that was already open *before* you signed in keeps
  its GTM running and could use the session you start later in the same
  browser; the password check above keeps backups, users and new tokens out
  of its reach, but not your forms and submissions. Close form tabs before
  signing in.
- The public form response (`GET /api/public/form/:slug`) is now sent with
  `Cache-Control: private, no-store` and `Vary: Cookie`, so no cache in
  between can mix up the signed-in and the visitor version.

## [0.48.7] - 2026-11-06

### Security
- **React Router 7 for the admin and form pages.** The frontend moves from
  `react-router-dom` 6 to `react-router` 7.18.5, which fixes the two
  remaining moderate advisories: an open redirect via a backslash in
  `<Link>` / `useNavigate`, and a constructor injection in server-side
  rendering hydration. Neither could be reached in OpenFlow: its links and
  redirects never take a path from a visitor, and it doesn't render on the
  server. Nothing changes for admins or respondents: every page, link,
  redirect and the back button work as before, and published forms look
  exactly the same.
- The only advisory left is in Jest's own tooling (tests only, never
  shipped).

## [0.48.6] - 2026-11-06

### Security
- **Dependency updates for known advisories**, all within the current major
  versions, so nothing changes in how OpenFlow behaves:
  - `body-parser` 1.20.9 (via Express): fixes a high-severity denial of
    service, where trailing bytes after a compressed request body could
    tie up the server.
  - `nodemailer` 10.3.1: fixes how e-mail address lists are parsed (nested
    comments, quoted `;` and `>`), so the display text of an address can no
    longer turn into an extra recipient. It also fixes a slow regex in
    SMTP AUTH detection. This affects the e-mail integration and system mail.
  - `qs` 6.16.2 and `vite` 6.4.5. Vite is only used to build the frontend,
    and published forms look exactly as before.
- Two advisories remain, both moderate or low:
  - Jest's own tooling (tests only, never shipped).
  - `react-router-dom` (an open redirect via a backslash in `<Link>` /
    `useNavigate`). Only react-router 7 fixes it, and moving to 7 is a
    major upgrade left for a separate change.

## [0.48.5] - 2026-11-05

### Fixed
- **A visitor in another timezone couldn't tell which time a calon slot
  meant.** A calon-connected Date & Timeslot field lists calon's times in the
  booked resource's timezone, with nothing saying so, so someone in New York
  picking "10:00" on a Berlin calendar booked 04:00 their time. When the
  visitor's timezone differs from calon's, the step now says which timezone
  the times are in ("Times are in Europe/Berlin time." / "Alle Uhrzeiten in
  der Zeitzone Europe/Berlin."). Forms seen from calon's own timezone look
  exactly as before.

## [0.48.4] - 2026-11-05

### Fixed
- **A booking for a calon resource that doesn't exist was retried for hours.**
  With a misspelt or deactivated resource slug on a Date & Timeslot field,
  calon's "no such resource" answer was treated like calon being down: the
  booking stayed *pending* and was retried for about eight hours before it
  was given up. It is marked *failed* (code `RESOURCE_UNKNOWN`) right away
  now, the response is kept as before, and calon being unreachable is still
  retried.

## [0.48.3] - 2026-11-05

### Fixed
- **Responses from the same second were listed oldest-first.** The
  responses page, the CSV export and the submissions API (which the lodgely
  connector pages through) sort by submission time, which only has
  second precision; responses within one second came back in the opposite
  order. They are strictly newest-first now.

### Changed
- Listing, counting and exporting a form's responses use a new database
  index on the form (created automatically on the next start; nothing else
  changes).

## [0.48.2] - 2026-11-05

### Fixed
- **Deleting the last response on a later page showed "No responses yet".**
  The page stayed empty although other responses were left, and deleting on
  any page didn't move the next page's first response up. The page is
  reloaded after a delete now, and one that ends up empty steps back.

## [0.48.1] - 2026-11-05

### Fixed
- **Enter did nothing useful after clicking an answer on an optional last
  step with inline consent.** When the last question was a click-to-answer one
  (Yes/No, Single Choice, Rating, …) that isn't required, focus stayed on the
  clicked option, so the "press Enter to confirm" hint was wrong: Enter just
  picked the same option again. Focus now moves to the consent box after the
  answer, as it already did on required steps, so Enter confirms and then
  agrees and submits.

## [0.48.0] - 2026-11-05

### Added
- **`CALON_ALLOWED_HOSTS` lets a calon instance next to OpenFlow be
  connected.** A calon base URL had to resolve to a public address, so the
  usual self-hosted setup — calon on the same Docker network or LAN, e.g.
  `http://calon:8000` — was refused ("Requests to localhost are not allowed" /
  "…resolves to a private/internal address"). List such hosts as
  comma-separated `host[:port]` entries (`CALON_ALLOWED_HOSTS=calon:8000`).
  Only OpenFlow's two calon requests (availability and booking) use the list;
  webhooks and every other integration stay as strict as before, and
  link-local / cloud-metadata addresses are refused even when listed. Unset,
  nothing changes.

## [0.47.10] - 2026-11-05

### Fixed
- **calon booked its own default length instead of the slot that was
  shown.** A Date & Timeslot field asks calon for free slots of its **Slot
  length**, but the booking was sent without an end time, so calon booked its
  resource's default length. Whenever the two differed, the booked
  appointment was longer or shorter than the one picked, and a slot shown as
  free could be refused as taken. The booking now carries the matching end.
- **A request calon refused outright sent the respondent back to pick
  another time.** When calon answered that the request itself was unusable —
  a `400`/`422`, or a decision such as an unknown resource — OpenFlow treated
  it like a taken slot, so the respondent was sent back to the timeslot step
  again and again and the lead was never stored. Such a submission is now
  stored with the booking marked `failed` and calon's reason in `lastError`
  (also when it happens on a background retry); only a refused *slot* still
  goes back to the respondent.
- **On the night clocks go back, a booking for 02:00–02:59 could land an
  hour late.** That hour happens twice; in time zones east of UTC (e.g.
  Europe/Berlin) the second occurrence was booked although calon lists the
  first one first. The first occurrence is booked now.

### Changed
- The Date & Timeslot editor's hint now says that the slot length is also
  what calon is asked for and books.

## [0.47.9] - 2026-11-05

### Fixed
- **Conditions on Yes/No, Image Select and Rating answers were easy to get
  wrong.** The editor asked for the value as free text, but a Yes/No answer
  is stored as `yes` / `no` and an image option as its value (`opt1`), so a
  rule like "Garden equals Yes" — what the respondent sees — never matched and
  the step stayed hidden. For a field with a fixed set of answers (Single and
  Multiple Choice, Image Select, Yes/No, Rating) the editor now offers those
  answers in a list for "equals" / "does not equal" (and for "contains" on a
  Multiple Choice). Existing rules are unchanged; a value that isn't one of
  the field's answers is still shown, marked as such, so it can be fixed.

## [0.47.8] - 2026-11-05

### Fixed
- **Files over 37 MB were accepted and then failed at the very end.** The
  editor allowed a file size limit of up to 50 MB, but a submission carries
  its upload base64-encoded and the server takes 50 MB per submission, so any
  file above roughly 37 MB was accepted when picked and then refused on
  submit with an English "Request body too large". 37 MB is now the most a
  File Upload field accepts: a larger file is turned down right when it is
  picked, in the form's language, and the field's hint shows the limit that
  really applies. Forms set to more than 37 MB keep their setting; the editor
  says that 37 MB applies.
- **Sending errors on public forms are in the form's language.** A dropped
  connection showed the browser's English "Failed to fetch", a proxy's error
  page "Invalid JSON response", and the per-network submission limit and an
  oversized upload the server's English text, also on German forms. These now
  show a translated message that says what to do.

## [0.47.7] - 2026-11-05

### Fixed
- **A form with the cookie banner showed a blank page when the browser
  blocks site data.** Reading `localStorage` throws when the visitor blocks
  cookies for the page — typically a form embedded on another site while
  third-party cookies are blocked — and that error took the whole form down.
  Blocked storage now just means the banner's choice isn't remembered: the
  form, the banner and the submission work as usual. The visit is also still
  counted in analytics (it used to send no events at all), and the admin's
  theme choice no longer breaks the admin app in such a browser.

## [0.47.6] - 2026-11-05

### Fixed
- **Form subdomains blocked admin APIs only in lower case.** Express routes
  `/API/forms` to the same handler as `/api/forms`, but the per-form subdomain
  only refused the lower-case spelling, so admin and auth endpoints stayed
  reachable on a form's subdomain under any other casing. The check is
  case-insensitive now.
- **The analytics beacon (`POST /api/public/track`) answered 500 for a
  malformed request.** A `formId` that wasn't a string reached the database
  and failed there; it is a 400 now. A malformed session id, step index or
  step id no longer drops the whole event either: that part is left out and
  the event is stored.

## [0.47.5] - 2026-11-05

### Fixed
- **Meta Conversions API sent a value of 0 when the value field was left
  empty.** With a "value from field" configured, an empty answer (an optional
  number field left blank) was read as `0` and replaced the default value, so
  the lead was reported to Meta as worth nothing. An empty answer now falls
  back to the default value, like the Google Ads integration already did; an
  unset default sends no value at all.

## [0.47.4] - 2026-11-05

### Fixed
- **calon's reason for turning a booking down was lost.** calon explains a
  rejection in `decision.reason`, but OpenFlow read a `decision.message` that
  calon never sends, so `metadata.calonBookings[…].message` of a booking calon
  refused on a background retry was always empty. The reason is kept now
  (`message` is still read for anything that sends one).

## [0.47.3] - 2026-11-02

### Fixed
- **Multiple Choice "Other" answers arrived as a chain of fragments.** Typing
  into the "Other" box left the text typed so far behind as an extra answer at
  every space, so "Wir wollen gern" was stored (and sent to e-mail, webhooks,
  Sheets and lodgely) as "Wir, Wir wollen, Wir wollen gern". The visitor saw
  nothing wrong on screen. A leading space was worse (one fragment per
  keystroke), and typing text that starts with a ticked option's label
  ("Kochen" → "Kochen mit Kindern") did the same. The answer now holds exactly
  the ticked options plus the one free-text entry. Present since the "Other"
  box was added in 0.21.0; submissions stored before this release keep their
  fragments (the full text is always the last one).

## [0.47.2] - 2026-10-13

### Changed
- **Admin dark mode is lighter and easier to read.** The page and cards move
  up from near-black (page `#0f0f16`, cards `#17171f`, nested panels
  `#1d1d27`), grey text is brighter (`#a3a3b4`) and borders a little stronger
  (10% / 18%). The sidebar keeps its dark purple; light mode keeps its colours.
- **Slightly larger text in the admin (both themes).** About +1 px across the
  board: body text and tables 15 px, page titles 28 px, menu items 14.5 px,
  inputs 15 px (40 px tall), field labels 13.5 px, buttons 14 px, table column
  heads and field keys 11.5 px, KPI numbers 28 px, editor questions 15 px. The
  field-type picker has wider tiles (two per row on phones). The first menu
  item and the page title still line up on every page.
- Public forms are unchanged (pixel-checked against 0.46.2).

## [0.47.1] - 2026-10-13

### Fixed
- **Public forms look exactly as before 0.47.0 again.** The admin restyle
  leaked into the respondent-facing pages (`/f/`, `/embed/`, subdomains),
  because `global.css` is loaded there too:
  - every question heading shrank to 14px — an editor rule for
    `.step-question` also matched the form renderer's heading (the editor's
    class is now `.step-row-question`);
  - forms without their own font inherited the admin's new base font, size
    (14px instead of 16px), page background and, on dark OS settings, dark
    native controls. Those page-wide rules now apply only inside the admin
    (`html.of-admin`, set by `App.jsx`); the editor's Design-tab preview keeps
    the forms' base;
  - Space Grotesk is loaded from Google Fonts again (the bundled
    `@fontsource` copy rendered slightly differently for forms set to that
    font). This also applies to the admin logo, as before 0.47.0.
  Checked by pixel-diffing published forms against 0.46.2 (default font and
  Space Grotesk, `/f/` and `/embed/`, light and dark, desktop and phone,
  first and second step): identical.

## [0.47.0] - 2026-10-12

### Changed
- **Admin restyle in the promo video's look, toned down.** The admin keeps its
  menu, routes and page structure; only the visual layer changes. Near-black
  (dark) and off-white (light) surfaces with thin borders instead of shadows,
  the operating system's own UI font, and a mono face only for data (numbers,
  field keys, ids, table column heads). Purple is kept for the main button, the
  active tab, focus rings, links and the sidebar. Auto / Dark / Light stays;
  the default is still Auto.
- **Sidebar.** A purple-tinted dark background in both themes, a small glyph
  in front of each menu item and a purple fill on the active one. The theme
  switch is a small Auto / Dark / Light control instead of an emoji button.
- **Page header.** Every page has a breadcrumb row above the title, and the
  title lines up with the first sidebar item on every page. The weak-password
  warning moved below the title (`PageNoticeContext` in `AdminUI.jsx`).
- **Buttons, badges, inputs, tables, tabs.** Secondary and Delete buttons are
  outlined (Delete in red text, no solid fill); Live/Draft badges are quiet
  pills with a small dot; inputs get a purple focus ring; editor tabs are
  underlined instead of filled.
- **Form editor.** Question rows show number, field-type glyph, question,
  key chip and type in one line, with icon buttons for move and remove. The
  15 field types and the integration types use short text glyphs (Aa, ¶, @,
  { } …) instead of emoji, and the decorative emoji in card headings are gone.
- **Analytics.** KPI tiles and reach bars in the new style; the step with the
  biggest drop-off is marked with an amber label.
- **Fonts ship with the app.** Space Grotesk (logo wordmark, landing page,
  and the "Space Grotesk" choice in a form's Design tab) is bundled via
  `@fontsource/space-grotesk` instead of loaded from Google Fonts, so no page
  contacts Google for fonts any more.

## [0.46.2] - 2026-10-11

### Added
- **Feature reel for social media.** `docs/video/` holds a ~33 s promo video in
  the landing page's style, sized for the LinkedIn feed (4:5, 1080×1350, 60 fps,
  silent): builder, design, the respondent view, conditional logic, booking,
  integrations with retries, analytics, privacy and self-hosting, ending on the
  logo. It is one HTML page whose every frame is a pure function of time
  (open it in a browser to preview), and `node docs/video/render.mjs` renders
  it to MP4 with Playwright + ffmpeg. The rendered MP4 is not committed.

## [0.46.1] - 2026-10-07

### Added
- **Landing page: "Talk to vidual" button.** The marketing landing page
  (`OPENFLOW_LANDING_PAGE=true`) links to [vidual.org](https://vidual.org) from
  the top nav (next to "Sign in") and from the hero, next to "Get started" and
  "Star on GitHub". It opens in a new tab. On very narrow phones (≤ 370 px) the
  nav copy is hidden so the header keeps its gutter; the hero button stays.

## [0.46.0] - 2026-10-06

Stable field keys — ROADMAP **OF-1**, the first Phase 1 item of the shared
OpenFlow ↔ lodgely roadmap.

### Added
- **Every field has a stable, readable key.** Each question (including the
  questions of a combined step and the custom sub-fields of an Address field)
  carries a `key` such as `email`, `vorname` or `budget_2`: lower-case letters,
  digits and underscores, unique within the form. The editor derives it from
  the label (umlauts transliterated, Email/Phone/Website/Address fields default
  to the type name) and shows it on the question card and in a **Field key**
  input. It follows the label until you edit it; clearing the input hands it
  back to the label. Lead tools such as lodgely map a form by its keys, so a
  re-created question no longer silently breaks the mapping.
- Existing forms get keys on the first boot after the update (and after
  restoring a pre-0.46 backup). Field ids and submission `data` are untouched.
- The Responses table shows a field's key as a tooltip on its column header;
  the Google Sheets (Apps Script) payload's `fields` list carries `key` next
  to `id` and `label`.

### Changed
- **Conditional logic references fields by key.** "Show this step only if …"
  rules now store the referenced field's key instead of its id (existing rules
  are migrated); renaming a key rewrites the rules that use it. Saving a form
  with a duplicate or malformed key, or with a rule pointing at a key that no
  longer exists, is refused with a 400 that names the key. Forms saved by
  older clients without keys keep working — the server fills the keys in.
- ROADMAP: decisions D1–D5 of the shared section are confirmed; OF-13's status
  reflects what 0.44.0 shipped.
- Dependency audit: `npm audit fix` (no breaking changes, `package.json`
  untouched) in both packages — `proxy-addr` 2.0.8 (IPv4-mapped IPv6 trust
  subnet spoofing), `braces` under Jest, `source-map-js` under Vite — so the
  CI audit job is green again. The remaining `react-router` advisories are
  moderate and need the v7 major; not done here.

## [0.45.0] - 2026-10-02

### Added
- **SMTP settings in the admin UI.** Settings → System e-mail is now a form
  (server, encryption STARTTLS / SSL/TLS / none, port, user name, password,
  sender) instead of a status card, so two-factor login works without
  editing `.env`. Saving first connects and logs in to the mail server and
  only stores settings it accepts ("Save anyway" when it is briefly down).
  The settings are stored encrypted with `ENCRYPTION_KEY`; the password is
  write-only (never sent back, kept when left empty, removable). A host
  entered there gets the same cloud-metadata guard as the form e-mail
  integration. Removing them warns how many users rely on 2FA.
- `PUT` / `DELETE /api/admin/mail`; `GET /api/admin/mail` now returns the
  settings (without password), their `source` and `twoFactorUsers`.

### Changed
- **`SMTP_*` in the environment wins.** When `SMTP_HOST` is set, the UI shows
  those values read-only ("managed by the server environment"), so a wrong
  UI save can never break login codes for an env-configured install.
- **Sidebar menu restructured:** Forms and Analytics on top, an
  "Administration" section (admins only) with Users, Settings and Backup, and
  the account at the bottom — your e-mail (with "2FA on" when it is) opens
  the Account page, next to the theme toggle and Log out. Account is no
  longer a separate menu item.
- `GET /api/settings` only returns the public settings keys (`branding`)
  instead of every `site_settings` row.
- Messages about missing e-mail point to Settings → System e-mail.

## [0.44.0] - 2026-10-02

Login hardening for installs whose login page is reachable from the internet.

### Added
- **Two-factor login by e-mail (opt-in, per user).** On the new **Account**
  page every user can turn on a 6-digit code that is e-mailed when they sign
  in from a browser it doesn't know. Turning it on needs the password and a
  code that actually arrived. Codes are valid for 10 minutes, allow 5 tries,
  work once (only the newest one counts) and are capped at 5 per 15 minutes.
  The code e-mail warns that someone who isn't you knows your password.
- **Remember this browser for 30 days.** After entering the code (checkbox,
  on by default) that browser skips the code; the password is always needed.
  Turning 2FA on un-trusts browsers remembered before; a password change,
  "sign out everywhere else" or an admin's "log out everywhere" forgets them.
- **System e-mail via `SMTP_*` environment variables** (`SMTP_HOST`,
  `SMTP_PORT`, `SMTP_SECURE`, `SMTP_REQUIRE_TLS`, `SMTP_USER`, `SMTP_PASS`,
  `SMTP_FROM`), checked at boot (`system_mail_ready` /
  `system_mail_unreachable` in the log) and testable under **Settings →
  System e-mail**. Used for login codes and security notices: password
  changed, 2FA turned off, a sign-in from a new browser, repeated failed
  logins.
- **Account page for every user:** change your own password (signs out every
  other session), two-factor login, active sessions and remembered browsers
  with "sign out" / "forget" and **Sign out everywhere else**, and your API
  tokens (moved here from the admin-only Settings page, so non-admins can
  create the token an integration like lodgely needs).
- **Admins can reset a user's 2FA** (Users page, for a lost mailbox) and see
  who has it on. `OPENFLOW_2FA_DISABLED=true` is the server-wide emergency
  switch when e-mail is down (warned at every boot).
- **Security headers:** admin pages get a strict Content-Security-Policy
  (only OpenFlow's own scripts), `X-Frame-Options: DENY` /
  `frame-ancestors 'none'` against clickjacking; every response gets
  `nosniff` and `Referrer-Policy`, and HSTS over HTTPS. Public form pages
  (`/f/`, `/embed/`, form subdomains) are left without CSP or frame limits so
  GTM, Meta Pixel and iframes keep working.

### Changed
- **Sessions are server-side.** The `token` cookie now carries a random
  token whose hash is stored in the new `sessions` table instead of a JWT, so
  logout, a password or role change and "log out everywhere" end a session
  immediately (a stolen cookie used to stay valid until it expired). Sessions
  still last 7 days. **Everyone has to sign in once after the upgrade.**
  `JWT_SECRET` is no longer used (a set value just logs a note) and the
  `jsonwebtoken` dependency is gone. lodgely's login fallback (cookie value as
  `Bearer`) keeps working for accounts without 2FA; use an API token
  otherwise.
- **Account lockout replaces the per-minute login limit.** After every 5
  failed logins the e-mail is locked for 1, 5, 15, then 60 minutes (about 120
  guesses a day instead of ~14,000), stored in the DB so a restart doesn't
  reset it, and identical for unknown e-mails. Browsers that signed in to the
  account before are exempt, so an attacker can't lock the owner out. The
  per-IP limit (20 failures/minute) stays.
- **Passwords:** new hashes use bcrypt cost 12 (`BCRYPT_ROUNDS`, 10–14);
  existing hashes are upgraded on the next login. Hashing and comparing are
  asynchronous so a login no longer blocks other requests. New passwords must
  also not be a common long password, a repeated character, a digit/keyboard
  run, a `Password2026!`-style variation or the account's e-mail, and are
  capped at 72 bytes (bcrypt's limit).
- Login e-mails match case-insensitively, and new users can't be created
  with an address that differs from an existing one only in case.
- Auth responses are sent with `Cache-Control: no-store`.
- A backup restore keeps the restoring admin's 2FA setting and signs everyone
  else out.

## [0.43.0] - 2026-10-01

### Changed
- **Redesigned analytics, built for "did my flow change help?".** The
  Analytics page is now an overview table of all forms (views, starts,
  completions, start rate, conversion) with totals and the change against the
  same-length period before it. Each form opens its own page at
  `/analytics/:formId` with:
  - **Any period and a comparison period**: presets, a custom range, the
    previous period or a custom comparison range. All of it lives in the URL,
    so a comparison can be bookmarked or shared.
  - **"Changed the flow?" shortcut**: pick the day a change went live, and the
    days since then (up to 90) are compared with as many days right before it.
  - **Per-step drop-off**: for each step, how many visitors reached it, the
    reach (share of visitors who saw the first step), the drop-off (share who
    left the form on that step) and the median time on step. With a comparison
    each metric shows the earlier value and the change in percentage points,
    coloured by whether it is better or worse. The step losing the most
    visitors is flagged, a step new since the comparison is marked "New", and
    a step that was removed meanwhile still shows its old numbers.
  - KPI tiles for views, start rate, finish rate (of started) and conversion,
    and a daily trend that no longer skips days without visits.
- `GET /api/analytics/:formId` accepts `from`/`to` (UTC days, inclusive) and
  an optional `compareFrom`/`compareTo` next to `days`. Step rows gain `key`,
  `reachRate`, `dropped`, `dropRate`, `medianSeconds` and `removed`, the
  summary gains `completionRate` and `entered`, and rates now carry one
  decimal. `GET /api/analytics/overview` adds each form's `previous` period
  and `published` flag. Drop-off is measured on each session's last step,
  so a visitor who goes back a step and leaves is counted where they left.

## [0.42.1] - 2026-10-01

### Changed
- **Landing page: the hero's command box now links to the install guide.** It
  showed only `docker compose up -d`, which doesn't work without cloning the
  repo first. It is now a "self-host in 3 commands ↓" link that scrolls to the
  Self-host section, which has the full `git clone` → `docker compose up -d`
  steps. Anchored sections now stop below the sticky nav, and in-page links
  scroll smoothly unless "reduce motion" is on.
- **Landing page: lodgely is featured.** It is in the integrations marquee and
  has its own "Lead inbox" feature tile. lodgely pulls leads from all your
  OpenFlow installs into one inbox via a read-only API token.

## [0.42.0] - 2026-10-01

### Added
- **Optional landing page.** Set `OPENFLOW_LANDING_PAGE=true` and logged-out
  visitors see an OpenFlow landing page at `/` instead of the login. The login
  moves to `/login`, linked from the landing page's nav, and gets a "Back to
  home" link. The page has an animated flow-line hero background (plain
  canvas, no new dependencies) and a self-playing demo form. It showcases the
  builder, logic, analytics, booking, embedding, integrations, privacy, design
  and teams features, explains server-side conversion tracking and ends with
  the `docker compose` quick start. It pauses its animations off-screen and
  shows a still frame with "reduce motion" on. It is lazy-loaded, so the admin
  bundle doesn't grow. Off by default: without the variable nothing changes.
  Deep links to admin pages still go straight to the login, and per-form
  subdomains are unaffected. `GET /api/settings` now also returns
  `landingPage: true|false`.

## [0.41.0] - 2026-09-29

A security and correctness batch from a cross-repo review with lodgely, plus
a new [ROADMAP.md](ROADMAP.md) that replaces the "Phase 6" line in the README.

### Upgrade notes
- **OpenFlow now refuses to start with a publicly known `JWT_SECRET`**, e.g.
  `change-me-in-production`, the `docker-compose.yml` default before 0.16.
  If your `.env` still carries it, remove the line (a random secret is then
  generated and persisted) or set a random value of 32+ characters.
  Everyone has to log in once more.
- **Behind a reverse proxy, set `TRUST_PROXY=1`** (see below). The
  subdomain overlay implies it.

### Security
- **API tokens can no longer reach admin endpoints.** A read-only `ofw_`
  token created by an admin inherited that admin's rights on every GET route.
  That included `GET /api/admin/backup`: a full dump with every submission
  and all password hashes. It also included scheduled backups, the audit log
  and the user list. lodgely stores exactly this kind of token. `requireAdmin`
  now rejects token-authenticated callers. The duplicate admin checks in
  `routes/auth.js` and `routes/settings.js` now use the one shared
  middleware.
- **Weak and well-known passwords are caught.**
  - The first boot refuses to create the admin from an `ADMIN_PASSWORD`
    shorter than 10 characters or on a short list of well-known defaults
    (`admin123`, `password`, …).
  - Setting a user's password to one of those is refused.
  - At boot, admins whose stored password is still a well-known default
    (e.g. an install older than 0.16 that kept `admin123`) are logged as
    `default_admin_password_in_use`.
  - A user who logs in with a weak password sees a red "change your
    password" banner in the admin UI until it's changed.
- **A short `JWT_SECRET` logs a warning.** A publicly known one refuses to
  start (see Upgrade notes).
- **`javascript:` links are rejected.** The end-screen redirect URL and
  footer links are now limited to http(s), mailto:, tel: and relative URLs,
  both on save (400) and when the public form renders (for forms saved
  earlier).
- **Client-supplied `_*` keys are no longer stored.** The submit route kept
  any answer key starting with `_`, unvalidated, and forwarded it to every
  webhook. Only `_consent` is accepted now.

### Fixed
- **Consent is enforced on the server.** A form with GDPR consent enabled
  now rejects a submission without `_consent: true` with
  `400 { code: 'consent_required' }`. Before, only the renderer checked. A
  form without consent no longer stores a stray `_consent` value.
- **Rate limiting and submitter IPs behind a reverse proxy.**
  - `trust proxy` was only enabled together with `OPENFLOW_PRIMARY_HOST`.
    Behind any other proxy, every visitor shared the proxy's IP: one
    rate-limit bucket (10 submissions a minute for the whole install) and the
    proxy's address stored as `metadata.ip` and sent to Meta's Conversions
    API.
  - The new `TRUST_PROXY` variable takes a hop count, `true`, or a list of
    proxy IPs/CIDRs.
  - OpenFlow logs `trust_proxy_not_configured` once when it sees
    `X-Forwarded-For` without it.

### Changed
- Editor copy:
  - The GTM tab now says GTM waits for the cookie banner when that's
    enabled.
  - It lists `eventId` on `openflow_submit`.
  - The auto-advance hint mentions Date & Timeslot.
- Docs:
  - CLAUDE.md no longer claims `docker-compose.yml` ships `admin123`.
  - Roles are `admin` / `user`, not "editor".
  - `audit_log` is listed.
  - The version comes from `/api/health`.
  - Form access is scoped to the owner, admins included.
  - The README lodgely section describes what a token can really read.
  - The README API list gains the calon endpoints.
  - "Ethical use" now says OpenFlow, not lodgely.
  - The env table gains `TRUST_PROXY` and a correct `DB_PATH` default.

## [0.40.1] - 2026-09-28

### Fixed
- The Responses table showed a small upload as "1 KB" while the CSV export
  said "14 B"; both now use the same B / KB / MB steps.

## [0.40.0] - 2026-09-28

A bug-hunt release: one agent drove the admin app and the public form in a
browser, another audited the code, and everything they confirmed is fixed.

### Security
- **Behind a reverse proxy, clients could pick their own IP.** The public
  rate limiter, the stored `metadata.ip` and the IP forwarded to Meta's
  Conversions API read the *first* `X-Forwarded-For` entry, which the client
  controls. They now use Express's `req.ip`, which honours `trust proxy` and
  takes the hop the proxy itself appended.
- **No more HTML error pages with stack traces.** Malformed JSON, oversized
  bodies and anything a route throws now come back as a JSON `{ error }`
  (400 / 413 / 500) instead of Express's default page with server paths.
  Login with non-string credentials is a plain 400 too.
- **A malformed form can no longer crash the server.** `PUT /api/forms/:id`
  accepted any JSON type for `steps`, `end_screen` and `theme`; a string
  `steps` blanked the editor and the public form, and testing an integration
  on it threw inside an async route, which took the whole process down.
  The payload shape is validated (400), async routes are wrapped so a
  rejection reaches the error handler, and an unhandled rejection is logged
  rather than fatal.

### Fixed
- **Integration settings lost keystrokes.** Every keystroke in a webhook URL,
  SMTP host, sheet id … fired its own PUT and the input was bound to the
  server's reply, so fast typing (or any latency) dropped and reordered
  characters (`http://localhost:9999/hook` became `t:lclot99hok`). Edits now
  apply locally at once and are saved shortly after you stop typing; the
  Test button saves pending edits first.
- **A required question hidden by conditional logic blocked the whole form.**
  The server checked "required" for every step regardless of visibility, so
  a form with a required conditional step could only be submitted by
  respondents who saw it. The server now evaluates the same rules as the
  renderer, skips hidden steps, and drops their stale answers (the renderer
  no longer sends them either).
- **Delivery retries ran a day late.** `next_attempt_at` was stored as an
  ISO string but compared with SQLite's `datetime('now')`; the `T` sorts
  after a space, so every retry waited for the next calendar day and the
  1/5/30/120/360-minute backoff became about five days.
- **Analytics.** The 7/30-day window silently dropped its first day (same
  comparison bug); "Starts" always equalled "Views" because both fired on
  page load — a start is now the first answer or Next; step drop-off grouped
  by the position in the *filtered* flow and so mislabelled or lost steps
  whenever conditional logic hid one — it groups by step id now; the daily
  chart's completions bar used a percentage top margin (resolved against the
  width) and sat in the wrong place.
- **Deleting a form that ever delivered a submission failed** with a foreign
  key error (its `integration_deliveries` rows were never removed); deleting
  a user who owns a form or an API token failed the same way — their forms
  are handed to the deleting admin and their tokens revoked.
- **Restoring a backup logged the restoring admin out** when they had ever
  changed their password (`token_version` was reset to 0).
- **Address and File Upload answers** exported as `[object Object]` in CSV,
  as raw JSON in e-mails and Google Sheets, and the whole base64 file landed
  in an e-mail / Sheets cell (Sheets rejects it). One shared formatter now
  writes "street, postal city, country" and "name (size)" everywhere,
  including the Responses table.
- **Validation gaps.** Number Min/Max were never enforced (client or server);
  phone fields accepted `abc`; a required Address passed with `{}`; a
  required Multiple Choice passed with `[]`; e-mail format was client-only.
  All are checked on both sides now, with EN/DE messages.
- **Timestamps showed in the wrong timezone** on the Forms, Users and
  Responses pages (SQLite's UTC text was parsed as local time; Safari showed
  "Invalid Date"). Slug editor / subdomain editor no longer discard unsaved
  edits from the other tabs when you press "Update URL".
- **After logging in, the admin links were missing until a reload** (the
  login response carried no role).
- **Google Ads uploaded `conversionValue: 0`** when no default value was set.
- **Consent step:** with the Submit button focused after "you must agree",
  Enter did nothing although the hint promised "Enter to agree".
- **Old-slug redirects dropped the query string**, losing `gclid`/`fbclid`
  on links shared before a rename.
- Standalone Date & Timeslot offered times already in the past for today.
- Integration **Test** sent no values for the sub-fields of combined steps.
- Deleting a question left a dangling, invisible condition on steps that
  referred to it. The Design tab logged a "does not conform to #rrggbb"
  warning for the empty accent color. Users page said "Min 6 characters"
  while the server requires 10; changing your own admin role is refused
  instead of logging you out as a regular user. A boot no longer writes a
  scheduled backup when the newest one is younger than the interval, so a
  crash loop can't prune the real history. The service-account Sheets
  integration was labelled "Google Sheets (Simple)".
- `npm test` no longer hangs: the rate limiter's cleanup interval kept the
  process alive.

### Added
- **Help text** per question in the editor (the renderer already supported
  `description`).
- **Delete** button per response on the Responses page.
- A real "Page not found" page and an "Admins only" page instead of an empty
  main area; the public page's browser tab shows the form title.
- German cookie banner defaults, "Max. N MB" and loading / not-found strings.

## [0.39.3] - 2026-09-28

### Changed
- **The admin app wears the new logo too.** The sidebar, the mobile top bar
  and the login page show the flow-ring mark from 0.39.2 with "Flow" on the
  brand gradient, and the browser tab icon (`favicon.svg`) is the same mark
  instead of the old wave tile. The operator-configurable logo at the bottom
  of the sidebar (Settings → Branding) is unchanged.

## [0.39.2] - 2026-09-28

### Changed
- **New logo.** OpenFlow has a proper logo: a single stroke that forms an "O"
  and flows out into a wave, in the brand purple-to-teal gradient, next to an
  "OpenFlow" wordmark. It lives in `docs/assets/` as light and dark SVGs (the
  wordmark is outlined, so it renders the same everywhere) plus a standalone
  mark.
- **README header.** The title line is replaced by the centered logo, the
  tagline and five badges: version (read live from `backend/package.json`),
  license, CI status, the GHCR Docker image and GitHub stars.

## [0.39.1] - 2026-09-24

### Fixed
- **The admin works on phones.** The form editor was wider than the screen,
  because the Save/Publish/Preview buttons and the tab row couldn't wrap, so
  every page had to be scrolled sideways. At 768px and below:
  - Save, Publish and Open Preview sit in a bar pinned to the bottom of the
    screen, reachable from every tab.
  - The editor tabs are one row you swipe sideways; the tab you pick scrolls
    into view. This also fixes the tab row overflowing on tablets where the
    sidebar is still visible.
  - Multi-column form rows (colors, animated backgrounds, Button & Navigation,
    question settings, calon, integration settings, Settings → Branding)
    collapse to one or two columns.
  - Question cards put their move/combine/remove buttons on their own row, and
    Image / Icon Select options wrap instead of overflowing.
  - The form URL and subdomain inputs keep room to type, and their buttons
    move below them.
  - The Forms, Users and API-token tables turn into one card per row, with
    their action buttons underneath.
  - Submissions keeps its sideways-scrolling table, but answer columns no
    longer shrink to one word per line (this also applies on desktop).

### Added
- **calon-connected Date & Timeslot fields now actually book.** Until now the
  connection only showed calon's free times; the picked slot never reached
  calon, so nothing landed in calon or its connected calendar (the README
  already described the booking, the code didn't do it). On submit, OpenFlow
  now books the slot through calon's public booking API — no webhook, secret
  or calon-side config needed.
- **Book under** in the field's calon panel: pick which fields hold the
  respondent's name, email and phone (automatic by default). A warning shows
  when the form has no Email field, which calon requires.
- A slot taken between picking and submitting sends the respondent back to
  the Date & Timeslot step with fresh times ("Sorry, that time was just
  taken"); the submission is only stored once the booking succeeds.
- If calon can't be reached at submit, the submission is stored anyway and the
  booking retried in the background; its outcome is kept in the submission's
  metadata (`calonBookings`).

## [0.38.0] - 2026-09-24

### Security
- **Integration secrets are write-only.** The integrations API used to return
  every integration's decrypted config, including SMTP passwords, Google
  service-account private keys, OAuth client secrets and refresh tokens, Meta
  access tokens and webhook HMAC secrets. That included read-only API tokens
  (`ofw_…`). Now secrets never leave the server once saved: responses omit
  them and add a `secrets` map (`{ smtp_pass: { set: true } }`, with the
  service account's `client_email` as `hint`). On update, an omitted secret
  keeps its stored value, `null`/`""` clears it, and anything else replaces it.
  In the editor, secret fields show "Saved — type to replace" plus a
  **Remove** button.
  **API change:** clients that read secrets back from `GET
  /api/integrations/:formId` no longer get them.
- **Meta access token moved out of the URL.** Conversions API calls now send
  it as an `Authorization: Bearer` header instead of `?access_token=`, which
  proxies and request logs tend to record.
- **SMTP host SSRF guard.** An SMTP host that resolves to a link-local
  address, including the cloud metadata service `169.254.169.254`, is now
  refused. Private networks and localhost stay allowed, so internal mail
  relays keep working. `SMTP_BLOCK_PRIVATE_HOSTS=true` refuses those too, and
  then connects to the exact address that was checked.

### Added
- `docker-compose.yml` passes `ENCRYPTION_KEY` (and `SMTP_BLOCK_PRIVATE_HOSTS`)
  through from `.env`. Without a key, the auto-generated one sits in the
  `db-data` volume next to the data it protects.
- Setting `ENCRYPTION_KEY` on an install that has been running on an
  auto-generated key no longer strands existing secrets: the old
  `.encryption_key` file keeps being used to read them, and each integration
  is re-encrypted with the new key when it is next saved.
- A warning at boot (`integration_configs_undecryptable`) when stored
  integration configs can't be decrypted with the configured key.

### Fixed
- An integration whose config can't be decrypted (wrong or lost key) is no
  longer silently overwritten on save, which would have dropped its secrets.
  The API answers `409` instead, and the editor shows why.
- A corrupt `.encryption_key` file now stops startup instead of being used as
  an invalid key.
- The Backup page notes that restoring integration secrets on another
  instance needs the same `ENCRYPTION_KEY`.

## [0.37.1] - 2026-09-23

### Fixed
- `PUT /api/forms/:id` no longer crashes with a 500 when `published` is sent
  as a JSON boolean (`true`/`false`). SQLite can't store a boolean, so it is
  now converted to `1`/`0`. The admin UI always sent `0`/`1`, so this only
  affected API clients.

## [0.37.0] - 2026-09-23

### Added
- **Meta Conversions API: ad click ID.** When a visitor arrives from a Meta ad
  (`?fbclid=` in the form's URL), the click ID is now sent to Meta as `fbc`,
  along with the `_fbp`/`_fbc` cookies of a Meta Pixel on the page if there is
  one. This helps Meta tie the lead to the ad that brought it in. Like Google
  Ads click IDs, it is only captured once cookie consent allows it.
- **Meta Conversions API: deduplication.** Every `Lead` event now carries the
  submission's id as `event_id`, so a retried delivery is counted once. The
  same id is added as `eventId` to the `openflow_submit` dataLayer event and
  posted to the page embedding the form (`{ type: 'openflow-submit', eventId }`),
  so a Meta Pixel `Lead` fired with that `eventID` is merged with the
  server-side event instead of counted twice. See
  `docs/integrations/meta-conversion-api.md`.

### Fixed
- **README caught up with 0.32–0.37.** Several recent changes were missing or
  out of date: the new animated background names (Gradient Wave, Gateway Flow
  instead of Bubbles, Particles), browser autofill, reordering inside combined
  steps, the end-screen animation, and the Node 20 requirement. The field-type
  table now marks Multiple Choice, Rating and Date & Timeslot as
  auto-advancing. Meta click-ID capture and `eventId` are covered in the
  feature list, GTM events and embedding sections.

## [0.36.3] - 2026-09-23

### Fixed
- **The end screen was blank after submitting.** On forms with an animated
  background, submitting crashed the page and left only the background colour,
  because the thank-you screen still used the background code removed in 0.36.0.
  It now uses the same animated background as the question screens and shows
  the configured title, message and button again. Line breaks in the message
  are kept.

### Changed
- The end screen now has a light entrance animation. The check circle pops in
  and draws its tick, then the title, message and button fade up one after
  another. It is turned off for visitors who have reduced motion enabled.

## [0.36.2] - 2026-09-23

### Changed
- The **Flow** animated background is slower again, by half. Each line now
  takes about 45–68 seconds per cycle instead of 30–45.

## [0.36.1] - 2026-09-23

### Changed
- The **Flow** animated background moves more slowly and calmly. Each line
  now takes 30–45 seconds per cycle instead of 20–30.

## [0.36.0] - 2026-09-23

### Changed
- **New animated backgrounds.** Three of the Design tab's animated backgrounds
  were rebuilt. Waves and Aurora are unchanged.
  - **Gradient Wave** replaces **Bubbles**: a slowly flowing, noise-driven
    colour wave rising from the bottom of the form, in the form's primary and
    accent colours (WebGL, with a static gradient where WebGL is unavailable).
  - **Gateway Flow** replaces **Particles**: dotted streams from both edges
    that converge on the centre, each carrying a particle. The centre fades out
    so the streams never run through the question.
  - **Flow** is now floating paths: two mirrored layers of 36 curved lines
    that slowly draw along themselves.
- All three are drawn on a canvas with no new dependencies, follow the form's
  colours (also in the editor's live preview), and show a still frame for
  visitors who have "reduce motion" turned on.
- Forms that still use Bubbles or Particles show Gradient Wave or Gateway Flow
  instead. No migration is needed; the new value is stored the next time a
  background is picked and the form is saved.

## [0.35.2] - 2026-09-23

### Changed
- **Date & Timeslot: times now sit next to the calendar.** Before, a day with
  many free times (for example 15-minute slots across a working day) listed
  every time as its own full-width button below the calendar, which made the
  step several screens tall. Now the chosen day's times sit in a column beside
  the month, under a heading such as "Thu, September 24", and scroll inside
  that column. The step is never taller than the calendar itself. In narrow
  frames (phones, small embeds) the times go under the month as a compact
  grid with a height limit.
- **Date & Timeslot now auto-advances** once both a day and a time are picked,
  like the other click-to-answer fields. Picking only the day doesn't move on.
  It follows the form's existing "Automatically advance when answer is
  selected" setting.

### Fixed
- Going back to a step that auto-advances (Single/Multiple Choice, Yes/No,
  Rating, Image Select, and now Date & Timeslot) no longer jumps forward again
  right away. Before, the returning answer set off the auto-advance, so you
  couldn't go back to change it.

## [0.35.1] - 2026-09-23

### Security
- `npm audit` for the backend is clean again. Before this it reported 18
  advisories (9 high).
  - **googleapis** upgraded from 144 to 178. It had pulled in a vulnerable
    `uuid`. 178 is the newest release that still supports Node 20, which the
    Docker image and CI use.
  - **nodemailer** upgraded from 6 to 10. Its only breaking change is
    requiring Node 20+.
  - `npm audit fix` for the remaining transitive packages (`body-parser`,
    `qs`, `path-to-regexp`, `nanoid`, `form-data`, ...).
- Dropped the `uuid` dependency. IDs now come from Node's built-in
  `crypto.randomUUID()` and are still UUID v4.
- The frontend audit now passes at CI's level (no high advisories):
  **vite** upgraded from 5 to 6.4.3, plus `npm audit fix`. Two moderate
  `react-router` advisories remain. They need the major upgrade to
  react-router 7, which is left for its own change.

## [0.35.0] - 2026-09-23

### Added
- **Reorder questions inside a combined step**: each question in a combined
  step now has ↑ / ↓ buttons, so you no longer have to split and recombine
  the step. Its settings ("require at least one answer", conditions) and its
  analytics history stay intact. The first question gets the cursor on the
  public form, and the editor marks it.

### Removed
- The **+ Add Contact Details** button added in 0.34.0. Combined steps
  created with it keep working.

## [0.34.0] - 2026-09-23

### Added
- **Browser autofill for contact fields**: public forms now tell browsers what
  each field holds (`autocomplete`), so Chrome, Safari and password managers
  offer the visitor's saved details instead of making them type. Email, Phone,
  Website and Address fields get this automatically (address: street, postal
  code, city and country separately).
- **Browser Autofill setting for Short Text**: choose Full name, First/Last
  name, Company, Job title, City, Postal code or Country. When a Short Text
  field's question or label looks like one of these (English or German), the
  editor shows an **Autofill tip** with a one-click fix. It also flags Short
  Text fields that ask for an email, phone number or website and offers to
  switch them to the matching field type.
- **+ Add Contact Details**: adds one step with name, email and phone
  together. Browsers only autofill fields that are on screen at the same
  time, so a visitor can fill all three with one tap.

### Fixed
- Combined steps now focus their first field instead of their last.

## [0.33.1] - 2026-09-18

### Fixed
- **Docs**: the Meta Conversions API integration added in 0.33.0 shipped
  without README/docs coverage. Added a README feature bullet + dedicated
  section and a full setup walkthrough at
  `docs/integrations/meta-conversion-api.md`, mirroring the existing
  Google Ads integration docs.

## [0.33.0] - 2026-09-17

### Added
- **Meta Conversions API integration**: send a server-side `Lead` event to
  Facebook/Instagram Ads on every submission — no Meta Pixel needs to be
  installed on the form. Configure a Pixel ID and access token; `Email` /
  `Phone` fields are automatically SHA-256-hashed and sent for matching along
  with the visitor's IP and user agent. An optional Test Event Code routes
  events to Events Manager's Test Events tool instead of counting them as
  real leads.

## [0.32.3] - 2026-09-17

### Fixed
- **Email & Google Sheets (service account) integrations**: multi-choice
  answers (checkboxes) were sent as raw JSON array text (e.g.
  `["Option A","Option B"]`) instead of a readable comma-separated list. The
  code checked `typeof val === 'object'` before `Array.isArray(val)`, so
  arrays — which are objects in JS — always hit the JSON-stringify branch
  first and never reached the join. Arrays are now joined with `, ` before
  any other object formatting is considered.

## [0.32.2] - 2026-08-24

### Fixed
- **Design tab**: "Form Language" was grouped with the Enter Key Hint /
  Auto-Advance settings, which had nothing to do with language. It now lives
  together with Font Family in a combined "Language & Typography" card. The
  Button & Navigation card is back to two clean, height-matched pairs (Enter
  Key Hint / Auto-Advance, Next Button Label / Submit Button Label).

## [0.32.1] - 2026-08-24

### Fixed
- **Animated backgrounds** (Design tab). Waves, Bubbles, Particles and Flow
  used to render as flat, hard-edged shapes at low opacity while Aurora alone
  had blur and gradients — they now all get the same soft, glowing, organic
  treatment (gradient fills, blur, glow, irregular blob shapes for Bubbles,
  light-trail gradients for Flow) so every option feels equally alive.
- **Accent color** now actually shows up: it previously only fed the animated
  background blobs, so a page with no animation (or a subtle one) made the
  Accent Color field look like a no-op. The Next/Submit button, the end-screen
  icon and the progress bar now blend Primary → Accent as a gradient, both on
  the live form and in the Design tab's live preview.
- **Design tab layout**: "Button Position" (a two-card picker) and "Form
  Language" (a plain dropdown) sat side by side in the same row, which read as
  visually mismatched. Button Position now gets its own full-width row above
  Form Language, which pairs instead with the similarly compact Next Button
  Label field.

## [0.32.0] - 2026-08-20

### Added
- **`HOST_PORT` env var** for the published-image `docker-compose.yml`. The
  host-side port (`docker-compose.yml`'s `ports:` mapping) was previously
  hardcoded to `3000:3000`, so anyone running on a different host port had
  to hand-edit `docker-compose.yml` — which then conflicted with every
  future `git pull` that touched the same file. It's now
  `"${HOST_PORT:-3000}:3000"`, so a port change is a one-line addition to
  `.env` instead, and updates stay a clean pull.

## [0.31.0] - 2026-08-20

### Added
- **Published Docker image**. `.github/workflows/docker-publish.yml` builds and
  pushes a multi-arch (`linux/amd64`/`linux/arm64`) image to
  `ghcr.io/vidual-labs/openflow` (tags: `latest` and the current version) on
  every push to `main`. `docker-compose.yml` now points `app`'s `image:` at
  it, so the Quick Start / Updating flow is `docker compose pull && docker
  compose up -d` — no local build required. `docker compose up -d --build`
  still builds from source for contributors or a customized `Dockerfile`.
  New `OPENFLOW_VERSION` env var pins a specific tag instead of always
  tracking `latest`.

## [0.30.0] - 2026-08-16

### Added
- **New field type: Date & Timeslot** (`FormEditor.jsx`, `FormRenderer.jsx`). Lets a form
  ask for a booking-style date and time in one step: a calendar to pick a day, then a row
  of time buttons for that day. With nothing configured, times are generated from the
  field's own slot length, daily window, and how many days ahead are selectable — no
  external service required.
- **Optional connection to [calon](https://github.com/vidual-labs/calon)**, a self-hosted
  booking tool, for the Date & Timeslot field. When a field is pointed at a calon instance
  and calendar, it shows that calendar's real, conflict-checked availability instead of
  the generated times — the backend fetches it server-side
  (`GET /api/public/form/:slug/availability`) through the same SSRF guard used for
  webhooks, so the browser never talks to calon directly and no credential is needed
  (calon's availability read is itself public and read-only). A "Test connection" button
  in the field's settings confirms the URL and calendar resolve before it goes live
  (`POST /api/forms/:id/calon-test`). Without a calon connection, the field still works
  standalone — the picked date and time land in the submission like any other field, for
  email, webhooks, or a lodgely pull.

## [0.29.0] - 2026-08-12

### Fixed
- **Responsive admin nav on mobile** (`App.jsx`, `styles/global.css`). Below 768px the sidebar used to squash itself into a single horizontal row (`flex-direction: row`, `height: auto`), which made the nav links side-scroll and clipped the account email / theme toggle / log out / version-and-GitHub footer block out of view. It's replaced with a proper off-canvas drawer: a sticky top bar (logo + hamburger) opens the sidebar as a full-height slide-in panel with a dimmed backdrop, keeping the sidebar's normal vertical layout (stacked nav links, footer pinned to the bottom via `margin-top: auto`). The drawer closes on backdrop click or route change. Desktop layout (>768px) is unchanged.

## [0.28.0] - 2026-08-12

### Accessibility
- **WCAG 2.1 AA pass on the public form renderer** (`FormRenderer.jsx`, `FormView.jsx`, `EmbedView.jsx`):
  - The question heading is now programmatically associated with its field (`aria-labelledby`) instead of being a purely visual label, for both single-question and combined ("group") steps.
  - Validation errors are announced via `role="alert"` instead of only appearing visually.
  - Choice-style controls (single/multi-select, yes/no, image-select, star rating) expose their selected state via `aria-pressed`, and star ratings get a descriptive `aria-label` ("3 out of 5 stars").
  - The progress bar exposes `role="progressbar"` with `aria-valuenow`/`aria-valuemin`/`aria-valuemax` and a localized "Step N of M" label.
  - The file-upload dropzone is now keyboard-operable (`role="button"`, `tabIndex`, Enter/Space triggers the file picker) — previously it only responded to a mouse click.
  - The "previous question" nav button, which had no visible text, gets a localized `aria-label`.
  - `<html lang>` now tracks the form's respondent-facing language (EN/DE) on both `/f/:slug` and `/embed/:slug`, instead of always reporting the admin shell's language.
  - Address sub-field labels (text/dropdown/radio-group custom fields) are now programmatically linked to their inputs via `htmlFor`/`aria-labelledby` rather than being unassociated sibling text.
  - The cookie-consent banner and the calendar are given accessible group labels.
- New locale strings (`previousStep`, `stepProgress`, `starRating`) added to both EN and DE in `locales.js` for the assistive-tech-only labels above.

## [0.27.1] - 2026-08-12

### Fixed
- **Fixed two pre-existing, always-broken test suites**, surfaced by the CI added in 0.27.0. `tests/auth.test.js`'s `DELETE /api/auth/users/:id` block asserted a non-admin user could delete another user and that a non-admin deleting themselves returned "Cannot delete yourself" — both wrong, since that route has always been admin-only (`requireAdmin` runs first and returns 403 for a non-admin, before any self-delete check). It also seeded its admin/user rows once in a `beforeAll`, which the test suite's global per-test cleanup then deleted before most of the block's tests ran, leaving their session cookies pointing at rows (and, since 0.27.0, a `token_version`) that no longer existed. `tests/validation.test.js`'s "accept valid event types" case posted to a form id that was never seeded, so the route's 404 was mistaken for a validation bug. Fixed the assertions to match actual (correct) behavior and seeded the rows each test needs.

## [0.27.0] - 2026-08-12

### Security
- **Session/token revocation** — users now carry a `token_version`, embedded in every JWT. Changing a user's password or role bumps it, immediately invalidating any JWT issued before the change instead of letting it keep working for up to 7 more days. Admins can also force this on demand via a new **"Log out everywhere"** button on the Users page (`POST /api/auth/users/:id/revoke-sessions`), without touching the user's password.
- **Encrypted integration secrets at rest** — `integrations.config` (SMTP passwords, Google service-account keys, OAuth refresh tokens, webhook HMAC secrets) is now encrypted with AES-256-GCM before being written to SQLite, via a new `models/encryption.js`. The key is read from `ENCRYPTION_KEY` if set, or generated and persisted next to the database (mirroring `JWT_SECRET`'s existing behavior) — see the new config-table entry and the "Security & Production Notes" section in the README for the backup caveat. Pre-existing plaintext rows keep working and are re-encrypted the next time they're saved.
- **Added `SECURITY.md`** with a private vulnerability-reporting process (GitHub Security Advisories) and a supported-versions statement.

### Added
- **`GET /api/health`** — liveness/readiness endpoint (database connectivity + uptime), unauthenticated, for container orchestrators and uptime monitors.
- **Structured logging** — a new `utils/logger.js` emits single-line JSON for HTTP requests, integration-delivery failures, scheduled-backup runs, and startup/shutdown events, replacing free-form `console.log`/`console.error` calls in those paths.
- **CI** (`.github/workflows/ci.yml`) — runs the backend Jest suite and a frontend production build on every PR and push to `main`, plus a non-blocking `npm audit` report for both packages.

### Docs
- Documented the TLS-termination requirement (reverse proxy / the bundled Caddy subdomains overlay — the base Compose file serves plain HTTP) and the single-instance architecture constraint (in-memory rate limiter and backup scheduler don't coordinate across replicas) as explicit, accepted tradeoffs rather than undiscovered gaps.
- Clarified what's automatic vs. manual for backups: scheduled local snapshots and on-demand admin downloads exist today; uploading them off-box to cloud storage is left to the operator.
- Documented three deferred items so they're a visible roadmap note rather than a silent gap: 2FA, admin UI localization, and automated data-retention/GDPR-erasure tooling.

## [0.26.0] - 2026-08-12

### Security
- **Removed the insecure `JWT_SECRET`/`ADMIN_PASSWORD` fallbacks from `docker-compose.yml`** — they defaulted to `change-me-in-production` and `admin123`, which silently overrode the app's own safe behavior (auto-generating and persisting a random JWT secret, and printing a random one-time admin password) for anyone deploying via the documented `docker compose up -d --build` path without manually setting those env vars. Every default install now gets a unique secret and a unique admin password, same as running the backend outside compose already did.
- **Fixed the webhook HMAC signature bug** — the `X-OpenFlow-Signature` digest was computed over a different, differently-timestamped object than the one actually sent as the request body, so a receiver verifying the signature against the bytes it received could never get a match. The digest is now computed over the exact serialized body. This changes the signature value, so anyone who built a workaround around the old mismatch needs to switch to verifying against the real body.
- **Added an audit log** — logins (success and failure), user creation/role/password changes and deletion, site-settings changes, and backup downloads/restores are now recorded with actor, IP, and timestamp in a new `audit_log` table, viewable by admins at `GET /api/admin/audit-log`. It's excluded from backups/restores on purpose — it's a trail of what happened to an instance, not instance data to roll back with it.
- **Dockerfile now runs the app as an unprivileged user** — the runtime container previously ran as root throughout. A new `docker-entrypoint.sh` now starts as root only long enough to `chown` `/app/data` and `/app/backups` (so an existing deployment's volume, still owned by root from before this change, doesn't break on upgrade) then drops to the built-in `node` user via `su-exec` before running the app. No manual `chown` on the host is needed either way.
- **Added a baseline container resource limit** in `docker-compose.yml` (2 CPUs / 1GB memory) so a runaway process can't take down the whole host by default.

### Changed
- **Removed the non-standard field-of-use restriction from the README's license section** — GPLv3 itself forbids adding further restrictions (§7/§10), and the added line ("not for use with weapons, fossil fuels or right wing politics") was legally unenforceable but created ambiguity for any legal/procurement review. The README now points plainly at `LICENSE` (GPLv3, no additional terms).

## [0.25.3] - 2026-08-12

### Changed
- **Made the new mailto/tel links in email notifications optional** — some setups route leads through lodgely for tracking, and a one-tap "call now" link that never touches lodgely means the lead can be worked without ever being marked there. The email integration gets its own **"Make email and phone answers clickable"** checkbox, independent of the lodgely link, so this can be turned off per integration where that routing matters. Defaults to on.

## [0.25.2] - 2026-08-12

### Changed
- **Email notifications now link phone and email answers** — a submission's `email`-type and `phone`-type field values in the notification email table are wrapped in `mailto:`/`tel:` links, so a client reading a lead notification can call or email the lead with one tap instead of copying the value out first. Phone numbers keep their original display text; the `tel:` href strips everything but digits and a leading `+`. Other field types are unaffected.

## [0.25.1] - 2026-08-09

### Docs

Full review of the public documentation against the code. No behaviour changes.

- **`CLAUDE.md` had drifted a long way out of date** — it still claimed version 0.14.0 (eleven releases behind) and described a database that doesn't exist: a `fields` table for form steps (steps are a JSON column on `forms`) and a `submissions_events` table for analytics (it's `analytics_events`). The eight tables added since — `analytics_events`, `integration_deliveries`, `api_tokens`, `slug_history`, `site_settings` — were missing entirely, as were the delivery queue, backups, API tokens, subdomain middleware and the `utils/` helpers. Infrastructure was described as "backend and frontend services" when the compose file has run a single `app` service since the frontend was folded into the backend image. The "add a field type" recipe pointed at `models/db.js` for validation, which has never held any; field types are defined in `FormEditor.jsx`, validated in `FormRenderer.jsx`, and the server's only check lives in `routes/public.js`. "Field IDs: nanoid" was also wrong — nanoid generates form *slugs*; field ids are `field_<timestamp>`.
- **The README described a 15th field type that can't be added** — Consent/GDPR was listed among the field types and in the field-type table, but it has been a form-level setting since 0.23.0, not something the builder can insert. It's now documented as what it is, with the count corrected to 14.
- **The README listed animated backgrounds that don't exist** — "4 presets (Waves, Bubbles, Aurora, Geometric)". There are five, and none of them is Geometric: Waves, Bubbles, Aurora, Particles, Flow.
- **Features shipped between 0.11.0 and 0.21.0 were missing from the README** — combined steps, the flat-rate pricing filter, form duplication, the end screen's auto-redirect, the form language setting, editable Next/Submit labels, the live theme preview, white-label branding, and the cookie consent banner that gates GTM (which now has a section of its own under GTM Events, since it also gates the ad click IDs the Google Ads integration needs).
- **The configuration table was missing two variables and misstated two defaults** — `CORS_ORIGINS` and `OPENFLOW_PRIMARY_HOST` were undocumented, and `JWT_SECRET`/`ADMIN_PASSWORD` were listed with the `docker-compose.yml` fallbacks as if they were the app's defaults. Since 0.16.0 the app generates both when unset, which is what you get running the backend outside compose. Both are now labelled by origin, with the same note added to Quick Start so `admin123` doesn't read as a permanent default.
- **The API reference was about half the surface** — added the auth (`logout`, `me`), form-clone, submission-delete, settings, API-token and backup/restore endpoints, and a note that read-only tokens work on any GET/HEAD endpoint listed.
- **Refreshed the architecture tree and roadmap** — the tree omitted `tests/`, `utils/`, `docs/`, the Caddy overlay and the fact that the Dockerfile builds the frontend into the backend image. The roadmap still had "custom domain support" as upcoming, which shipped in 0.11.0 as per-form subdomains.
- **Documented the webhook payload properly, including a signing bug found while checking it** — the README listed the payload as `formId`, `formTitle`, `data`, `timestamp` and never named the signature header. The delivered body also carries `event: "submission"`, the header is `X-OpenFlow-Signature`, and the SSRF check plus the no-redirect rule are worth stating. Checking that claim turned up a real defect: the HMAC is computed over `{formId, formTitle, data, timestamp: Date.now()}` while the body actually sent is `{event, formId, formTitle, data, timestamp: <ISO string>}`, so a receiver verifying the signature against the bytes it received can never get a match. That is a code fix, not a docs fix, so the behaviour is unchanged here and the README carries a warning until it lands.
- **WordPress plugin metadata contradicted the project's licence** — `openflow.php` and `readme.txt` both declared MIT inside a GPL-3.0 repository; both now declare GPL-3.0, and the plugin header's `Plugin URI` no longer points at the `your-org` placeholder.

## [0.25.0] - 2026-08-06

### Changed
- **Agreeing to the consent is now a press of its own** — 0.24.0 let a single `Enter` finish the last question, tick the consent box and send the form in one keystroke. That is the wrong thing to do with a consent: it made agreeing a side effect of answering, so the visitor could hardly be said to have given it deliberately. The last step still holds the question and the checkbox on one page, but the flow is now two presses. While the answer is being written the hint sits under the field — **press `Enter ↵` to confirm** — and that first press only confirms the answer: nothing is ticked, nothing is sent. The hint then moves down below the checkbox, where it reads **press `Enter ↵` to agree and submit**, and the second press is the agreement itself. Editing the answer afterwards takes the confirmation back and the hint returns to the field, and a held-down `Enter` is ignored on this step, so the two presses can never collapse into one.
  Everything else on the step is unchanged: ticking the box by hand still shows "to submit" and skips straight to sending, Submit with the box untouched is still refused (now with the hint below the box pointing at the way to give it), a last step answered by clicking still hands focus to the checkbox, and the consent still arrives as `_consent: true`. Both hints keep their line whether or not they are showing, so the step doesn't resize between presses, and neither reserves space on touch devices, where there is no keyboard to hint at. The separate consent screen (**Where to Ask → As its own final step**) is unaffected — it is a step of its own, so agreeing there is already an act of its own.

## [0.24.0] - 2026-08-05

### Changed
- **The consent is back on the last step by default, and one more Enter finishes the form** — asking for it on a screen of its own (0.23.0) made the keyboard work but cost a page: the visitor typed their last answer, went somewhere else to agree, and submitted there. The checkbox now sits under the last question again. The moment that question is answered, a hint appears below the box — **press `Enter ↵` to agree and submit** — and one keystroke ticks it and sends the form. The hint stays away while the answer is missing or invalid, where Enter would only report what is wrong, and it reads "to submit" once the box is already ticked by hand. Clicking the box and then Submit works as it always did, and Submit with the box untouched is still refused.
  The separate consent screen is now an option rather than the only behaviour: **GDPR / Submission Consent → Where to Ask** offers *On the last step* (the default) or *As its own final step*, the latter keeping the 0.23.0 screen and its configurable headline. Forms that were saved with 0.23.0 and never touched this setting move to the one-page version.
- **The "press Enter" hint now fades in on each step as the answer lands** — it used to sit by the Next button from the moment a step opened, including while the step was empty and Enter would only have reported what was missing. It now appears when the step is actually ready to move on: on a required step that is the moment the answer is filled in, on a step with nothing required it is there from the outset, because Enter does move on from there. Repeating that on every step is what teaches the visitor that the whole form can be walked on Enter — and it is the same rule the consent hint follows, so the last step reads as the end of a pattern rather than a new trick. The hint remains off by default and per-form (**Theme → Enter Key Hint**), and steps that advance on the click itself still show none.
- **A last step answered by clicking hands focus to the consent box** — on a choice, rating or image-select question the click leaves focus on the option, where Enter would only re-pick it. Picking the final answer now moves focus to the consent checkbox, so the hint below it is true: Enter agrees and submits, Space ticks the box. Text steps keep the caret where it is. Such a step also no longer auto-advances into the consent refusal the instant an option is picked — it waits for the agreement instead of scolding the visitor for reading on.

## [0.23.0] - 2026-08-05

### Changed
- **The GDPR consent is now a step of its own, and can be agreed to with Enter** — the consent checkbox used to be appended under the last question, where the only way to tick it was to aim at a small box with a mouse or a thumb: a visitor who had answered the whole form from the keyboard had to leave it for that one click, right before submitting. Consent now gets its own final step, with the legal text on a large card that is easy to click or tap, and a hint next to the Submit button reading **press `Enter ↵` to agree**. One keystroke ticks the box and submits. The step's headline can be set in the editor (**GDPR / Submission Consent → Step Headline**) and defaults to "One last thing", localized. Clicking the card and then Submit still works exactly as before, as does tabbing to the box and pressing Space, and submitting without agreeing is still refused with the same message. The submitted data is unchanged — consent still arrives as `_consent: true` — and forms with the consent toggle off are untouched.
  The extra step is counted in the progress bar and the step counter, and shows up in the funnel as **Consent**, so drop-off at the consent screen is finally visible instead of being hidden inside the last question's numbers.

## [0.22.1] - 2026-08-05

### Fixed
- **The date calendar was too tall for landing-page embeds** — day cells are square so the selected day stays a circle and the range band runs unbroken, but nothing capped their width, so a wide container made every row as tall as the cells were wide: in a 630px-wide frame each cell grew to about 80px and the six rows alone ran close to 500px, pushing the Next button out of the iframe. The cell size is now fixed and the month capped at seven of them, and the calendar shrinks to the width of the months it holds so the ‹ › arrows sit beside the month title instead of drifting to the edges of the container. In the reported embed the whole step, footer included, now fits without scrolling. Short frames get smaller cells still, keyed off `max-height` — inside an iframe that resolves against the frame, not the device.

### Changed
- **Date steps now say what they are asking for** — a bare grid of days doesn't communicate whether one date or two are wanted, and visitors on a range step were picking a single day and moving on. Every date step now carries a short line above the calendar — "Choose a start and an end date" or "Choose a day", localized — and range steps show the **From** / **To** pair from the outset with empty slots, so two labelled blanks make it obvious that two dates are expected. The line is omitted when the builder has written their own step description, so it never duplicates their wording.

## [0.22.0] - 2026-08-05

### Added
- **Number steps got a stepper with large +/− buttons and an optional start value** — the number field was a bare `<input type="number">`, so the only way to answer was to type, or to aim at the browser's tiny native spinner arrows. It now renders thumb-sized **+** and **−** buttons either side of the value, which respect the step's **Min** and **Max** and disable themselves at either bound. Two new settings sit next to Min/Max in the editor: **Step size**, how much one click moves the number, and **Start value**, an optional prefill for questions where 0 or 1 is an unlikely answer ("how many guests?") — the field opens on that number, so the visitor is a few clicks from the right one instead of starting from an empty box. The prefilled value is a real answer from the first moment: it is submitted even if the visitor never touches the step, and the flat-rate pricing filter can already act on it. A **Hide the +/− buttons** toggle restores the plain input for steps where typing is the point.
- **Date steps now show a calendar from the start, and can ask for a timeframe** — the date field used to be an `<input type="date">` that hid its calendar behind a small native icon and looked different in every browser. The step now renders an inline calendar that is visible the moment the visitor arrives. A new **Selection mode** setting decides what the step asks for: **Single day**, or a **Date range (from – to)**, where the first click sets the start, the second the end, and the days in between are highlighted as one band. Range steps show two months side by side on wide screens and one on narrow ones. The window of selectable days can be limited with **Earliest date**, **Latest date** and a **Don't allow dates in the past** toggle. Month and weekday names follow the form's language, including whether the week starts on Monday or Sunday.
  A single day is still stored as `2026-08-10`, exactly as before, so existing date steps and everything reading their answers are unaffected. A range is stored as one string, `2026-08-10 – 2026-08-14`, which means CSV export, webhooks, e-mail notifications, Google Sheets and the lodgely connector need no changes. Picking a start but no end is caught with its own message rather than passing as a finished answer.

### Fixed
- **Typing `0` into a number step blanked the field** — the value was rendered with `value || ''`, and `0` is falsy, so a legitimate zero erased itself as soon as it was entered. The same falsy check also hid a configured **Min** of `0` in the editor.

## [0.21.3] - 2026-08-04

### Fixed
- **The "press Enter" hint showed on click-only choice steps** — single choice, multiple choice, yes/no, rating and image select are answered by clicking an option, and the click already advances the step, so telling the visitor to press Enter was meaningless. The hint is now suppressed on any step that advances on the click itself. It still appears on choice steps that genuinely wait for the button — when **auto-advance is disabled** in the theme, or on a multiple-choice step with an "Other" free-text box — since Enter is the shortcut to continue there.
- **Enter on a focused option button skipped the step instead of selecting** — the renderer's Enter handler ran on the bubbled keypress and called `preventDefault()`, which swallowed the button's own activation. Keyboard visitors tabbing through the options jumped forward without their answer being recorded. Enter aimed at a button or link now activates that element and is left alone.

## [0.21.2] - 2026-08-04

### Fixed
- **The "press Enter" hint disappeared in small embeds** — the hint was hidden by a `max-width: 600px` media query. Inside an iframe such a query resolves against the iframe's own width, not the device's, so any narrow embed dropped the hint on desktop, where the Enter key does work. Hiding is now keyed off `(hover: none) and (pointer: coarse)`, which targets touch devices without a physical keyboard regardless of the frame's size; in narrow frames the hint just renders slightly smaller.
- **Footer and button rows could overflow in narrow embeds** — the navigation footer and the inline/below-input button rows now wrap instead of pushing the Next button and the Enter hint out of the visible area.

## [0.21.1] - 2026-08-04

### Fixed
- **Custom CSS was not applied to the end screen** ([#79](https://github.com/vidual-labs/openflow/issues/79)) — the end screen returned early from a separate branch that rendered neither the form's Custom CSS `<style>` block, the `embedded` class nor the animated background, so end-screen styling could not be overridden at all. It now renders the same shell as the question screens.
- **Placeholders, borders and muted labels were unreadable on dark themes** ([#80](https://github.com/vidual-labs/openflow/issues/80)) — placeholder text, input underlines, option and rating borders, the progress track, the step counter, the back button, the file dropzone and the end-screen message were all painted in hardcoded black tints, so they disappeared against a dark **Background Color**. These tones are now mixed from the theme's **Text Color** via a new `--form-text-rgb` variable and stay legible on any background. Custom address sub-field labels, which were likewise hardcoded dark, now follow the theme text color.
- **Editor panels rendered light in dark mode, leaving their text unreadable** — the "Other" option, flat-rate pricing, image/icon and address sub-field panels in the form editor, plus several integration callouts, used hardcoded light backgrounds while their text inherited the dark-mode near-white body color. They now use `--panel`/`--panel-alt` surface tokens and theme-aware tints. This generalises the single-callout fix from 0.19.1.

## [0.21.0] - 2026-08-04

### Added
- **Optional "Other" free-text field for Multiple Choice** — multiple-choice steps have a new "Add an 'Other' option with a free-text field" toggle in the editor. When enabled, the form shows an extra choice that reveals a text box; the visitor may pick it and type an answer the configured options don't cover. Both the option's label and the text box's placeholder are customisable (defaulting to the localised "Other" / "Please specify..."). The typed text is stored as a normal entry in the step's answer array, so submissions, CSV exports, webhooks, email and Google Sheets need no special handling. Steps with the "Other" box never auto-advance, since every keystroke changes the answer and would otherwise jump to the next step mid-sentence.

## [0.20.0] - 2026-07-15

### Added
- **Ctrl/Cmd+Enter to advance from long-text fields** — long-text (textarea) steps previously required clicking the Next/Submit button, since plain Enter needs to stay free for line breaks. They now also advance on Ctrl+Enter (Windows/Linux) or ⌘+Enter (Mac), matching the shortcut convention from chat and note-taking apps. The optional "Enter Key Hint" now shows the right shortcut per field type (`Enter ↵` for regular fields, `Ctrl + Enter` / `⌘ + Enter` for long-text fields).

## [0.19.1] - 2026-07-15

### Fixed
- **Deleting a webhook (or other integration) with delivery history failed** — `integration_deliveries` rows reference their integration via a foreign key, so deleting an integration that had already attempted at least one delivery violated the constraint and the API returned a non-JSON error page instead of a clean response. The delete route now clears the integration's delivery history first, in the same transaction.
- **Google Ads integration setup tip was unreadable in dark mode** — the tip box didn't set an explicit text color, so it inherited the dark-mode near-white body text on its light background. It now uses an explicit dark text color regardless of theme.

## [0.19.0] - 2026-07-14

### Added
- **Google Ads (Server-Side Conversion) integration** — a new integration type uploads qualifying leads as offline conversions to Google Ads via the [Data Manager API](https://developers.google.com/data-manager/api), Google's OAuth2-only successor to the legacy per-click conversion upload API. OpenFlow now captures `gclid`/`gbraid`/`wbraid` from a form's landing URL (gated behind the same cookie-consent setting already used for GTM) and stores it on the submission; a submission without a captured click ID is skipped by this integration rather than uploaded. Configured with a manually-pasted OAuth client ID/secret/refresh token, Google Ads customer ID, and conversion action ID — no developer token required. The integration's "Test" button validates the OAuth credentials only, since a synthetic test submission has no real click ID to upload.

## [0.18.0] - 2026-07-13

### Added
- **Auto-redirect on End Screen** — the End Screen's Redirect URL now has an "Automatically open this URL when the form is submitted" toggle. When enabled, submission navigates the visitor straight to the URL instead of waiting for a click. The redirect (and the existing "Continue" link) target the top-level browsing context (`window.top` / `target="_top"`), so an embedded form breaks out of its iframe rather than navigating only within it.

## [0.17.1] - 2026-07-03

### Changed
- **README** — Documented the 0.17.0 scheduled-backup and integration-delivery-retry env vars/endpoints, and condensed the Table of Contents into a single compact line.

## [0.17.0] - 2026-07-03

### Added
- **Scheduled backups** — a background scheduler writes a full DB backup on an interval (`BACKUP_INTERVAL_HOURS`, default 24h) with automatic pruning (`BACKUP_RETENTION_COUNT`, default 14), so recovery no longer depends on someone remembering to click "Download backup". `docker-compose.yml` now mounts a separate `./backups` bind mount (`BACKUP_DIR`) so backups survive even if the `db-data` volume is lost or corrupted. New admin endpoints `GET /api/admin/backups` and `GET /api/admin/backups/:filename` list/download scheduled backups. Set `BACKUP_ENABLED=false` to disable.
- **Retrying integration deliveries with dead-letter visibility** — submissions to a form with a webhook/email/Google Sheets integration are now persisted as a delivery record before being sent. A failed delivery (client webhook down, SMTP hiccup) is retried with backoff (1m/5m/30m/2h/6h) instead of being silently dropped; after all retries are exhausted it's marked as a dead letter. The Integrations tab shows a banner for any failing/dead deliveries with a manual "Retry now" action, so a bad campaign lead can't vanish unnoticed. New endpoints: `GET /api/integrations/:formId/deliveries`, `POST /api/integrations/:formId/deliveries/:deliveryId/retry`.

## [0.16.2] - 2026-07-03

### Fixed
- **"Invalid JSON response" on every admin write request out of the box** — the CORS allowlist added in 0.16.0 rejected the browser's `Origin` header unless it exactly matched an explicitly configured `OPENFLOW_PRIMARY_HOST`/`CORS_ORIGINS` value, which broke same-origin requests (including through Vite's dev proxy, and any default single-service production deployment) for every non-GET admin API call — e.g. saving Settings. The rejection also threw synchronously, crashing to Express's HTML error page instead of a JSON response. Replaced with hand-written middleware that always allows requests whose `Origin` host matches the request's own `Host` (true same-origin) and never throws.

## [0.16.1] - 2026-07-03

### Fixed
- **Stale version number in the admin sidebar footer** — it was a hardcoded string (`0.13.0`) that had drifted out of sync with the actual app version. Now derived from `package.json` at build time so it can't go stale again.

## [0.16.0] - 2026-07-03

### Security

Hardening pass across the app following a full security audit (production deployments store real lead/PII data). No breaking API changes; a few defaults changed to be safe-by-default.

- **No more insecure default secrets** — `JWT_SECRET` is auto-generated and persisted (instead of falling back to a hardcoded string) if not set explicitly, and a missing `ADMIN_PASSWORD` now generates and prints a random one-time password on first boot instead of the well-known `admin123`.
- **Fixed critical stored XSS** — the GTM container ID field was interpolated unescaped into a raw `<script>` tag on public form/embed pages; it's now validated against `GTM-XXXXXXX` both client- and server-side.
- **Login brute-force protection** — `/api/auth/login` (and user-invite/token-creation) are now rate limited; only failed login attempts consume the throttle budget, so legitimate rapid logins are unaffected. Login responses no longer leak account existence via timing.
- **SSRF protection on integrations** — webhook and Google Apps Script URLs are validated to reject private/internal/loopback network destinations before the server fetches them.
- **CSV export formula-injection fix** — submission export cells starting with `=`, `+`, `-`, or `@` are neutralized so opening the file in Excel/Sheets can't trigger formula execution.
- **CORS locked down** — replaced the wide-open `origin: true` (any site, with credentials) with an explicit allowlist.
- **Rate limiter can no longer be bypassed via a spoofed `X-Forwarded-For` header** on unproxied deployments.
- **Outbound notification emails now HTML-escape submitted field values**, closing an HTML-injection vector in lead emails.
- **CSS theme customization is sanitized** to strip `@import`/`url()`/`expression()` and block CSS-based data exfiltration.
- Minimum password length (10 chars) enforced when creating/updating users.
- `/api/admin/*` is now correctly blocked on per-form public subdomains.
- Public request body size limits reduced from a blanket 50MB to right-sized per-route limits.
- WordPress plugin: Gutenberg block rendering no longer round-trips through re-serialized shortcode syntax.

## [0.15.1] - 2026-07-02

### Changed
- **Editable lodgely link button text** — The lodgely link on the Email Notification integration now has an optional "Button text" field, so admins can customize the call-to-action (e.g. "View lead in lodgely") instead of the fixed "Open in lodgely" label. Falls back to "Open in lodgely" when left blank.

## [0.15.0] - 2026-07-02

### Added
- **Optional lodgely link in lead emails** — The Email Notification integration has a new "Include a link to lodgely in this email" toggle plus a lodgely URL field, both off/empty by default. When enabled, each lead notification email includes a button linking to the admin's lodgely instance, so clients who prefer email can still jump straight into lodgely. Per-integration setting, configured in **Integrations → Email Notification** on each form.

## [0.14.0] - 2026-06-24

### Added
- **Read-only API tokens** — Mint long-lived API tokens under **Settings → API Tokens** for programmatic API access (e.g. the [lodgely](https://github.com/vidual-labs/lodgely) connector) without sharing your password. Tokens are `ofw_`-prefixed, stored only as a SHA-256 hash (shown in plaintext once at creation), and are **read-only**: the auth middleware authenticates the owning user but rejects any non-GET request made with a token. Tokens can be listed and revoked individually; a token can never be used to manage tokens. New endpoints: `GET/POST /api/auth/tokens`, `DELETE /api/auth/tokens/:id`.

## [0.13.1] - 2026-06-24

### Docs
- **Documented the lodgely integration** — A new "lodgely (lead intake hub)" subsection in the README and a note in `CLAUDE.md` explain that [lodgely](https://github.com/vidual-labs/lodgely) can *pull* a form's submissions into a specific client by signing in to the admin API and reading `GET /api/submissions/:formId`. Configured entirely on the lodgely side; nothing to set up in OpenFlow beyond an admin account. No code changes.

## [0.13.0] - 2026-06-18

### Added
- **"Require at least one" for combined steps** — A combined (two-question) step can now require that the visitor answers *at least one* of its two fields (e.g. email **or** phone), via a new toggle in the editor. Each field's own **Required** toggle still works for forcing that specific field. Enforced both client-side and on the server.

### Fixed
- **Sidebar no longer "saws off" on long pages** — The dark sidebar is now pinned to the viewport and always fills the full height, even when the page content is taller than one screen (previously the background ended partway down). Fixes a layout bug where `.admin-main` was capped at `100vh`.
- **Admin content is left-aligned again** — Reverted the centered content area introduced in 0.12.0; on wide screens the content now sits next to the sidebar instead of floating in the middle.
- **Aligned sidebar and content tops** — The sidebar logo and the page header now start at the same height for a cleaner, consistent top edge, and page-header actions are vertically centered.

## [0.12.0] - 2026-06-18

### Added
- **Clone a form** — A new **Duplicate** action on the Forms dashboard copies a form's structure (questions, theme, end screen) and its integrations in one click via `POST /api/forms/:id/clone`. The copy is created as a draft with a fresh URL and a "(Copy)" title; submissions and analytics are never carried over, and copied integrations are created **disabled** so a clone can't send leads to live destinations until you review and re-enable them.
- **Combine two questions into one step** — Questions can now be merged so two fields (e.g. email + phone) appear on a single screen. Use the **Combine** buttons in the editor to group a question with the one above or below it, and **Split** to separate them again — fully reversible. Combined steps validate every field before advancing, and each field keeps its own column in the submissions table, CSV export and integrations.

### Changed
- **Refreshed, more consistent admin UI** — Page headers, alert banners, and empty/loading states are now shared components for a consistent look across every admin page; content is centred on wide screens, the active sidebar item is clearer, hardcoded colours were replaced with theme tokens (better dark mode), and the form-title field no longer overflows on small screens.
- **New OpenFlow logo mark** — A custom "flow" icon replaces the old glyph in the sidebar and login screen, and ships as the browser favicon.

## [0.11.2] - 2026-06-16

### Fixed
- **Restored forms invisible after cross-deployment restore** — When an admin restored a backup onto a fresh deployment where their account had a different UUID, all their forms were orphaned (the `user_id` still pointed to the old UUID). The restore logic now detects this ID mismatch and reassigns the forms to the acting admin's current UUID automatically.

## [0.11.1] - 2026-06-15

### Added
- **Restore can't lock you out** — When an administrator restores a backup, their own account is now preserved: it is re-inserted with its original id and credentials and keeps the admin role, even if the backup omits it or contains a conflicting account. This guarantees the admin performing the restore stays logged in and can still reach the admin panel afterwards.

## [0.11.0] - 2026-06-14

### Added
- **Full database backup & restore (admin only)** — A new **Backup** tab in the admin sidebar lets administrators download a complete JSON snapshot of the database (forms, submissions, integrations, analytics, users, settings and slug history) and restore from a previous snapshot. Restore runs inside a single transaction, so a malformed or partial file leaves existing data untouched. New admin-only endpoints: `GET /api/admin/backup` (download), `GET /api/admin/backup/info` (row-count summary) and `POST /api/admin/restore`.
- **Backup format migrations** — Backups carry a format version and are migrated up to the current schema on restore, so a snapshot taken on an older release can be restored on a newer one. Legacy versionless backups are upgraded by filling in defaults (e.g. the `role` column), and during insert each row is matched against the live table columns so added/removed columns are tolerated. Restoring a backup created by a *newer* server is refused with a clear error.

## [0.10.1] - 2026-05-23

### Fixed
- **Deleted forms locked their old slugs forever** — `DELETE /api/forms/:id` did not clean up the `slug_history` table, so rows referencing a deleted form remained behind and caused the rename-conflict check to return 409 for any other form trying to reuse those slugs. The delete transaction now removes the form's history rows.
- **`trust proxy` was set unconditionally** — Setting `trust proxy: true` when no reverse proxy is in front allows any client to spoof `req.ip` via `X-Forwarded-For`, which affects in-memory rate limiting. The setting is now enabled only when `OPENFLOW_PRIMARY_HOST` is configured (the same condition that triggers subdomain routing, which requires Caddy in front).

## [0.10.0] - 2026-05-23

### Added
- **Per-form subdomain hosting** — Each form can now be served on its own subdomain of an operator-controlled parent host (e.g. `acme.forms.example.com`). Set `OPENFLOW_PRIMARY_HOST` and the Embed tab gains a "Custom subdomain" field next to the form URL. Requests to a configured subdomain receive an injected form identity in `index.html`; the SPA boots in form-only mode, admin APIs return 404, and the URL bar stays at `/`. A new `Caddyfile` plus opt-in `docker-compose.subdomains.yml` overlay terminates TLS with a single wildcard certificate via the Let's Encrypt DNS-01 challenge — one cert covers every form, no per-tenant verification or on-demand TLS required. Validation reuses the slug grammar `[a-z0-9-]{3,60}` and applies a hostname-specific reserved-word blocklist (`www`, `api`, `admin`, `mail`, …) to prevent conflicts.

## [0.9.0] - 2026-05-20

### Added
- **Editable form URL slug** — Form owners can now change the URL slug under the Embed tab (e.g. `/f/spring-2026-launch` instead of the auto-generated 8-character code). Slugs accept lowercase letters, digits, and hyphens, must be 3–60 characters, and a reserved-word blocklist (`admin`, `api`, `login`, etc.) prevents conflicts. Previously shared URLs keep working: when a slug is changed, the old one is recorded in a new `slug_history` table and the public form route transparently serves the form via either alias, with the response always carrying the current canonical slug so `/f/...` and `/embed/...` redirect to the new URL.

## [0.8.2] - 2026-05-19

### Added
- **Custom address field labels** — Form builders can now set their own placeholder text for each core address sub-field (Street, Postal Code, City, Country) directly in the field editor. Labels fall back to the locale defaults when left blank, so existing forms are unaffected.

## [0.8.1] - 2026-05-19

### Fixed
- **Flat-rate pricing filter — options appeared pre-selected and unclickable** — When the flat-rate pricing filter was enabled on a select/multi-select field, every option in the live form rendered with the "selected" highlight and clicking a choice never advanced the form. Options stored in pricing-filter mode are `{ label, maxBudget }` objects with no `value` field, so `opt.value` was `undefined` for every option; `value === undefined` then matched every button and `onChange(undefined)` failed the required-field check. `SelectInput` and `MultiSelectInput` now fall back to `opt.label` when `opt.value` is absent.
- **Backend status endpoint reported stale version** — `GET /` returned a hardcoded `0.7.6` even though the project was at 0.8.0. The version is now read from `package.json` so it can never drift again.

## [0.8.0] - 2026-05-14

### Added
- **White-label branding settings** — A new admin-only "Settings" page (sidebar → Settings) lets admins customise the sidebar logo: replace it with any custom logo URL, or hide it entirely. Settings are persisted in a new `site_settings` database table and served via `GET /api/settings` (public) / `PUT /api/settings/:key` (admin-only). The sidebar logo in `App.jsx` is now fully dynamic.

## [0.7.9] - 2026-05-13

### Added
- **Form language setting (EN / DE)** — A new "Form Language" dropdown in the Design tab → "Button & Navigation" lets admins switch the public form UI to German. All respondent-facing strings are translated: button labels (Next/Weiter, Submit/Absenden), validation errors, Yes/No choices, address field placeholders, file upload prompts, the end-screen thank-you message, the Enter-key hint, and the consent checkbox default text. English is the default; the custom Next/Submit button label fields still take precedence over locale defaults. New translations can be added to `frontend/src/locales.js`.

## [0.7.8] - 2026-05-13

### Added
- **Editable Next/Submit button labels** — The Design tab's "Button & Navigation" section now exposes "Next Button Label" and "Submit Button Label" fields. Leave blank to keep the defaults ("Next →" / "Submit →"). Labels are stored in the form theme and reflected immediately in the live preview.

### Fixed
- **Choice option editing — cannot re-add deleted lines** — Deleting all characters from a choice option line and pressing Enter to add a new option was silently no-oped because `filter(Boolean)` stripped the trailing blank line before the textarea re-rendered. The options editor now uses local state so trailing newlines are preserved while typing, allowing new options to be added freely again.

## [0.7.7] - 2026-05-13

### Added
- **Flat-rate Pricing Filter** — Select/single-choice fields now support a "Flat-rate Pricing Filter" option in the form editor. When enabled, link the field to any quantity field (number of guests, items, seats, etc.) and set a rate per unit. Options whose upper bound ("Max value") falls below the calculated minimum (quantity × rate) are automatically hidden from respondents. Plain string options without a ceiling are always shown, ensuring full backward compatibility.

## [0.7.6] - 2026-04-16

### Added
- **GTM Cookie Consent Banner** — When a GTM Container ID is configured, admins can now enable a cookie/tracking consent banner in the GTM / GDPR tab. GTM is only injected after the visitor accepts. All banner texts are fully editable per form: message, Accept button label, and Decline button label. Consent is persisted in localStorage so the banner doesn't reappear.
- **Live Theme Preview in Design tab** — The Design tab now shows a live preview panel that immediately reflects color and animated-background changes without needing to save or open the published form. This makes it easy to verify that animations are configured and working before publishing.

### Fixed
- **Backend: submissions DELETE returns 404** — `DELETE /submissions/:formId/:submissionId` previously returned `200 { ok: true }` even when the submission ID did not exist. It now returns `404 { error: "Submission not found" }` when no row was deleted.

## [0.7.5] - 2026-04-16

### Fixed
- **Security: admin-only user deletion** — `DELETE /users/:id` now correctly requires admin role; previously any authenticated user could delete any account
- **Security: JWT secret warning** — Server now logs a warning at startup when `JWT_SECRET` is not set in the environment
- **Backend: JSON parse safety** — `JSON.parse()` calls on stored form data in routes are now wrapped in try/catch; corrupted records return a 500 error instead of crashing the handler
- **Backend: analytics event validation** — `/api/public/track` now validates that the given `formId` exists before inserting the event (previously orphaned rows could accumulate)
- **Backend: atomic form deletion** — Cascaded deletes of submissions, integrations, and analytics events now run inside a single SQLite transaction
- **Backend: IP detection behind proxies** — Rate limiters now read `X-Forwarded-For` first, falling back to `req.ip`, so limits are correctly applied when OpenFlow runs behind a reverse proxy
- **Backend: analytics error logging** — Analytics insert failures are now logged instead of silently swallowed
- **Frontend: 401 redirect safety** — The API client now throws after redirecting to `/login` on a 401, stopping subsequent code from running with a stale session
- **Frontend: error states** — Dashboard, Analytics, FormEditor, Submissions, and IntegrationsPanel all show error messages when API calls fail instead of silently leaving the user on an empty/loading screen
- **Frontend: IntegrationsPanel double-click** — "Add integration" buttons are disabled while a creation request is in flight to prevent duplicate integrations
- **Frontend: auto-advance stale closure** — The auto-advance timer in FormRenderer now checks a step ref at fire time; it no longer advances the form if the user has already navigated to a different step in the 400 ms window

## [0.7.4] - 2026-02-23

### Changed
- **Version bump** — Updated to reflect latest release

## [0.7.3] - 2026-02-22

### Changed
- **WordPress Plugin Refactored** — Improved WordPress integration with shortcode `[openflow]`, WPBakery element, and Gutenberg block support
- **Animation Improvements** — Enhanced animated backgrounds with smoother transitions

## [0.7.2] - 2026-02-13

### Added
- **Animated Backgrounds** — 4 pure-CSS motion presets: Waves, Bubbles, Aurora, Geometric. Uses primary + accent color.
- **Button Position** — New theme option to place the "Next" button in the footer bar (default) or inline below the input field
- **Enter Key Hint** — Optional "press Enter ↵" hint displayed next to the Next button (toggle in Design tab)
- **Accent Color** — New color picker for the secondary color used in animated backgrounds (auto-derived if empty)
- **Font Family Picker** — Choose from popular web fonts (Inter, Space Grotesk, DM Sans, Plus Jakarta Sans, Georgia, Courier New)

### Changed
- **Design tab redesign** — Restructured with icon headers, descriptions, and visual card selectors (inspired by Typeform/Formbricks)
- Form layout uses proper flex-flow instead of fixed positioning — content centers naturally between header and nav
- Footer links now render above the navigation bar so controls are always the bottom-most row
- Progress bar uses absolute positioning (within container) instead of fixed

## [0.7.1] - 2026-02-12

### Fixed
- Forms with submissions, integrations, or analytics data can now be deleted (foreign key cascade)
- Dark mode no longer bleeds into public form preview — preview always uses the configured background color
- Vertical centering of form questions works correctly on all screen sizes

### Changed
- Single Choice fields now auto-advance on click (like Yes/No and Image Select)
- Removed keyboard shortcuts (arrow keys, A/B/C letter keys) from selection fields — focus ring was visible and confusing
- Nav bar in form preview uses the form's configured background color

### Added
- Delete protection for published forms: requires typing the form name to confirm

## [0.7.0] - 2026-02-12

### Added
- Dark mode for admin interface (auto/light/dark toggle)
- Preview button in form editor
- Analytics event tracking improvements

## [0.6.0] - 2026-02-12

### Added
- Analytics dashboard with conversion funnel, step drop-off, and daily trends
- Simplified Google Sheets integration via Apps Script (no service account needed)

## [0.5.0]

### Added
- Conditional logic (show/hide steps based on previous answers)
- File upload field type with drag & drop
- Custom CSS per form
- Multi-user support with admin/user roles
- Landing page header (logo, headline, subline) and footer links

## [0.4.0]

### Added
- Webhook integration with optional HMAC signing
- Email notifications via SMTP
- Google Sheets integration via service account

## [0.3.0]

### Added
- GTM integration per form with step and submit events
- GDPR consent checkbox on last step
- iframe embed with auto-resize
- WordPress plugin (shortcode, WPBakery, Gutenberg)

## [0.2.0]

### Added
- Multi-step form builder with 15 field types
- Admin UI with form management
- CSV export of submissions
- Rate limiting
