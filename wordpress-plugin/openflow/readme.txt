=== OpenFlow Form Embed ===
Contributors: openflow
Tags: forms, lead generation, typeform, embed, iframe
Requires at least: 5.0
Tested up to: 6.7
Stable tag: 1.3.0
Requires PHP: 7.4
License: GPLv3 or later
License URI: https://www.gnu.org/licenses/gpl-3.0.html

Embed OpenFlow lead generation forms in WordPress via shortcode, WPBakery element, or Gutenberg block.

== Description ==

OpenFlow Form Embed connects your WordPress site to your self-hosted OpenFlow form builder instance. Embed beautiful, multi-step lead generation forms anywhere on your site.

**Features:**
* Shortcode support: `[openflow slug="your-form-slug"]`
* WPBakery Page Builder element
* Gutenberg block
* Auto-resize iframe
* Configurable height
* Works with any OpenFlow server installation

== Installation ==

1. Upload the `openflow` folder to `/wp-content/plugins/`
2. Activate the plugin in WordPress
3. Go to **Settings > OpenFlow** and enter your OpenFlow server URL
4. Use `[openflow slug="your-form-slug"]` in any page or post

== Usage ==

= Shortcode =
`[openflow slug="abc123" height="600" autoresize="true"]`

= WPBakery =
Add the "OpenFlow Form" element from the Content category.

= Gutenberg =
Search for "OpenFlow Form" in the block inserter.

== Changelog ==

= 1.3.0 =
* Questions set to "Prefill from URL parameter" in OpenFlow (0.56+) get their answer from this page's URL too: a page at /contact/?service=lead-systems passes service=lead-systems on to the embedded form. The plugin reads which parameters those are from the OpenFlow server and caches them for 10 minutes; if the server can't be reached, only the campaign parameters are passed on.

= 1.2.0 =
* At submit, and only after the form's cookie consent, the form gets the page's Meta Pixel cookies (_fbp/_fbc) for the Meta Conversions API; they are handed only to the form's own frame and never put in a URL.

= 1.1.0 =
* The embedded form receives the page's UTM parameters and ad click IDs (gclid, gbraid, wbraid, fbclid), so leads keep their campaign and reach the Google Ads / Meta conversion uploads. Done in the browser, so it works behind page caches.
* The auto-resize listener only accepts messages from its own form frame, and only a sane numeric height.
* Form slugs are limited to OpenFlow's own characters (a-z, 0-9, hyphen).

= 1.0.0 =
* Initial release
* Shortcode, WPBakery, and Gutenberg support
* Auto-resize iframe
* Settings page for server URL configuration
