<?php
/**
 * Plugin Name: OpenFlow Form Embed
 * Plugin URI: https://github.com/vidual-labs/openflow
 * Description: Embed OpenFlow lead generation forms via shortcode or WPBakery element. Connect to your self-hosted OpenFlow instance.
 * Version: 1.3.0
 * Author: OpenFlow
 * License: GPL-3.0-or-later
 * License URI: https://www.gnu.org/licenses/gpl-3.0.html
 * Text Domain: openflow
 */

if (!defined('ABSPATH')) exit;

define('OPENFLOW_VERSION', '1.3.0');
define('OPENFLOW_PLUGIN_DIR', plugin_dir_path(__FILE__));
define('OPENFLOW_PLUGIN_URL', plugin_dir_url(__FILE__));

// =============================================
// Plugin Initialization
// =============================================

add_action('admin_menu', 'openflow_register_settings_page');
add_action('admin_init', 'openflow_register_settings');
add_shortcode('openflow', 'openflow_shortcode_handler');
add_action('vc_before_init', 'openflow_register_wpbakery_element');
add_action('init', 'openflow_register_gutenberg_block');

// =============================================
// Settings Management
// =============================================

function openflow_register_settings_page(): void
{
    add_options_page(
        'OpenFlow Settings',
        'OpenFlow',
        'manage_options',
        'openflow-settings',
        'openflow_render_settings_page'
    );
}

function openflow_register_settings(): void
{
    register_setting('openflow_settings', 'openflow_server_url', [
        'sanitize_callback' => 'openflow_sanitize_server_url',
        'default' => '',
    ]);

    register_setting('openflow_settings', 'openflow_default_height', [
        'sanitize_callback' => 'absint',
        'default' => 600,
    ]);

    add_settings_section('openflow_main', 'Server Connection', null, 'openflow-settings');

    add_settings_field(
        'openflow_server_url',
        'OpenFlow Server URL',
        'openflow_render_server_url_field',
        'openflow-settings',
        'openflow_main'
    );

    add_settings_field(
        'openflow_default_height',
        'Default iFrame Height (px)',
        'openflow_render_height_field',
        'openflow-settings',
        'openflow_main'
    );
}

function openflow_sanitize_server_url(string $val): string
{
    return rtrim(esc_url_raw($val), '/');
}

function openflow_render_server_url_field(): void
{
    $val = get_option('openflow_server_url', '');
    echo '<input type="url" name="openflow_server_url" value="' . esc_attr($val) . '" class="regular-text" placeholder="https://forms.example.com" />';
    echo '<p class="description">The base URL of your OpenFlow server installation.</p>';
}

function openflow_render_height_field(): void
{
    $val = get_option('openflow_default_height', 600);
    echo '<input type="number" name="openflow_default_height" value="' . esc_attr($val) . '" min="200" max="2000" />';
}

function openflow_render_settings_page(): void
{
    ?>
    <div class="wrap">
        <h1>OpenFlow Settings</h1>
        <form method="post" action="options.php">
            <?php
            settings_fields('openflow_settings');
            do_settings_sections('openflow-settings');
            submit_button();
            ?>
        </form>
        <hr />
        <h2>Usage</h2>
        <h3>Shortcode</h3>
        <code>[openflow slug="your-form-slug"]</code>
        <p>Optional attributes: <code>height="600"</code>, <code>autoresize="true"</code></p>
        <h3>WPBakery</h3>
        <p>Use the "OpenFlow Form" element in WPBakery Page Builder.</p>
    </div>
    <?php
}

// =============================================
// Shortcode Handler
// =============================================

function openflow_shortcode_handler(array $atts): string
{
    $atts = shortcode_atts([
        'slug'       => '',
        'height'     => get_option('openflow_default_height', 600),
        'autoresize' => 'true',
    ], $atts, 'openflow');

    if (empty($atts['slug'])) {
        return '<!-- OpenFlow: No form slug provided -->';
    }

    $server_url = get_option('openflow_server_url', '');
    if (empty($server_url)) {
        return '<!-- OpenFlow: Server URL not configured. Go to Settings > OpenFlow -->';
    }

    return openflow_generate_embed_html($atts, $server_url);
}

// Keys of the form's questions that take their answer from the page URL
// ("Prefill from URL parameter" in the OpenFlow editor, e.g. ?service=…), so
// the embed can pass those on like the campaign parameters. Read from the
// form's public endpoint and cached for 10 minutes (1 minute after a failure,
// which then forwards only the campaign parameters). The answer depends on the
// form, not the visitor, so a page cache holding it is harmless. Mirrors the
// app's frontend/src/embedSnippet.js#prefillParamKeys.
function openflow_prefill_keys(string $server_url, string $slug): array
{
    $cache_key = 'openflow_prefill_' . md5($server_url . '|' . $slug);
    $cached = get_transient($cache_key);
    if (is_array($cached)) {
        return $cached;
    }

    $keys = [];
    $response = wp_remote_get($server_url . '/api/public/form/' . rawurlencode($slug), [
        'timeout' => 3,
        'headers' => ['Accept' => 'application/json'],
    ]);
    $ok = !is_wp_error($response) && (int) wp_remote_retrieve_response_code($response) === 200;
    if ($ok) {
        $body = json_decode(wp_remote_retrieve_body($response), true);
        $steps = (is_array($body) && isset($body['form']['steps']) && is_array($body['form']['steps'])) ? $body['form']['steps'] : [];
        $fields = [];
        foreach ($steps as $step) {
            if (!is_array($step)) continue;
            if (($step['type'] ?? '') === 'group' && isset($step['fields']) && is_array($step['fields'])) {
                foreach ($step['fields'] as $field) {
                    if (is_array($field)) $fields[] = $field;
                }
            } else {
                $fields[] = $step;
            }
        }
        foreach ($fields as $field) {
            $key = isset($field['key']) && is_string($field['key']) ? $field['key'] : '';
            if (empty($field['urlPrefill']['enabled'])
                || !in_array($field['type'] ?? '', ['select', 'multi-select', 'image-select', 'yes-no'], true)
                || !preg_match('/^[a-z][a-z0-9_]{0,39}$/', $key)) {
                continue;
            }
            $keys[] = $key;
        }
        $keys = array_values(array_unique($keys));
    }
    set_transient($cache_key, $keys, $ok ? 10 * MINUTE_IN_SECONDS : MINUTE_IN_SECONDS);
    return $keys;
}

function openflow_generate_embed_html(array $atts, string $server_url): string
{
    // OpenFlow slugs are lowercase letters, digits and hyphens; anything else
    // is dropped so the id is safe both in the attribute and in the script.
    $slug = preg_replace('/[^a-z0-9-]/', '', strtolower(sanitize_text_field($atts['slug'])));
    if ($slug === '') {
        return '<!-- OpenFlow: Invalid form slug -->';
    }
    $height = absint($atts['height']);
    $autoresize = $atts['autoresize'] === 'true';
    $id = 'openflow-' . $slug . '-' . wp_rand(1000, 9999);
    $src = esc_url($server_url . '/embed/' . $slug);

    $iframe = sprintf(
        '<iframe id="%s" src="%s" width="100%%" height="%d" frameborder="0" style="border:none;border-radius:12px;" loading="lazy" allow="clipboard-write"></iframe>',
        esc_attr($id),
        $src,
        $height
    );

    // The iframe's own URL is a bare /embed/<slug>, so the form would never
    // see this page's campaign parameters. Copy the UTMs and ad click IDs from
    // the page URL onto the iframe in the browser (not from $_GET here, which
    // a page cache would freeze for every visitor); the form captures them
    // after cookie consent, as on its own page. The keys of questions that
    // prefill from the URL go along too (?service=…). Keep the list in step
    // with the app's frontend/src/embedSnippet.js.
    $forward = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'gclid', 'gbraid', 'wbraid', 'fbclid'];
    $forward = array_values(array_unique(array_merge($forward, openflow_prefill_keys($server_url, $slug))));
    $script = 'var f=document.getElementById(%1$s);'
        . 'var k=%2$s;'
        . 'var q=new URLSearchParams(window.location.search),p=new URLSearchParams(f?f.src.split("?")[1]||"":""),n=0;'
        . 'k.forEach(function(x){var v=q.get(x);if(v){p.set(x,v);n++;}});'
        . 'if(f&&n)f.src=f.src.split("?")[0]+"?"+p.toString();'
        // At submit (after its cookie consent) the form asks for this page's
        // Meta Pixel cookies (_fbp/_fbc), which the iframe can't read. Answer
        // only the form's own frame, and only at the form's origin.
        . 'window.addEventListener("message",function(e){if(!f||e.source!==f.contentWindow||!e.data||e.data.type!=="openflow-meta-cookies-request")return;'
        . 'var o=new URL(f.src).origin;if(e.origin!==o)return;'
        . 'function c(n){var m=document.cookie.match(new RegExp("(?:^|; )"+n+"=([^;]*)"));try{return m?decodeURIComponent(m[1]):"";}catch(x){return "";}}'
        . 'f.contentWindow.postMessage({type:"openflow-meta-cookies",nonce:e.data.nonce,fbp:c("_fbp"),fbc:c("_fbc")},o);});';
    if ($autoresize) {
        $script .= 'window.addEventListener("message",function(e){if(!f||e.source!==f.contentWindow||!e.data||e.data.type!=="openflow-resize")return;var h=parseInt(e.data.height,10);if(h>0&&h<20000)f.style.height=h+"px";});';
    }
    $iframe .= '<script>(function(){' . sprintf($script, wp_json_encode($id), wp_json_encode($forward)) . '})();</script>';

    return $iframe;
}

// =============================================
// WPBakery Integration
// =============================================

function openflow_register_wpbakery_element(): void
{
    if (!function_exists('vc_map')) {
        return;
    }

    vc_map([
        'name'        => 'OpenFlow Form',
        'base'        => 'openflow',
        'category'    => 'Content',
        'description' => 'Embed an OpenFlow lead generation form',
        'icon'        => 'dashicons dashicons-feedback',
        'params'      => [
            [
                'type'        => 'textfield',
                'heading'     => 'Form Slug',
                'param_name'  => 'slug',
                'description' => 'The slug/ID of your OpenFlow form (found in the Embed tab).',
                'admin_label' => true,
            ],
            [
                'type'        => 'textfield',
                'heading'     => 'Height (px)',
                'param_name'  => 'height',
                'value'       => '600',
                'description' => 'Initial iframe height in pixels.',
            ],
            [
                'type'        => 'dropdown',
                'heading'     => 'Auto-Resize',
                'param_name'  => 'autoresize',
                'value'       => [
                    'Yes' => 'true',
                    'No'  => 'false',
                ],
                'description' => 'Automatically adjust height based on form content.',
            ],
        ],
    ]);
}

// =============================================
// Gutenberg Block
// =============================================

function openflow_register_gutenberg_block(): void
{
    if (!function_exists('register_block_type')) {
        return;
    }

    wp_register_script(
        'openflow-block',
        OPENFLOW_PLUGIN_URL . 'block.js',
        ['wp-blocks', 'wp-element', 'wp-block-editor', 'wp-components'],
        OPENFLOW_VERSION
    );

    register_block_type('openflow/form', [
        'editor_script'   => 'openflow-block',
        'render_callback' => 'openflow_gutenberg_render_callback',
        'attributes'      => [
            'slug'       => ['type' => 'string', 'default' => ''],
            'height'     => ['type' => 'number', 'default' => 600],
            'autoresize' => ['type' => 'boolean', 'default' => true],
        ],
    ]);
}

function openflow_gutenberg_render_callback(array $atts): string
{
    if (empty($atts['slug'])) {
        return '<!-- OpenFlow: No form slug provided -->';
    }

    $server_url = get_option('openflow_server_url', '');
    if (empty($server_url)) {
        return '<!-- OpenFlow: Server URL not configured. Go to Settings > OpenFlow -->';
    }

    // Build the embed HTML directly rather than round-tripping through a
    // re-serialized shortcode string — sanitize_text_field() doesn't escape
    // quotes/brackets, so interpolating attribute values into shortcode
    // syntax and re-parsing it is fragile (shortcode-injection risk if more
    // shortcodes are ever combined this way).
    return openflow_generate_embed_html([
        'slug'       => $atts['slug'] ?? '',
        'height'     => $atts['height'] ?? 600,
        'autoresize' => ($atts['autoresize'] ?? true) ? 'true' : 'false',
    ], $server_url);
}
