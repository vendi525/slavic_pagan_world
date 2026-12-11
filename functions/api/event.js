// Records one click event (Etsy button, guide download, newsletter signup...) in the
// Cloudflare D1 database "spw-events" (binding EVENTS, set on the Pages project).
// Sent by assets/js/site.js with navigator.sendBeacon. No cookies, no IP address,
// no browser details: only the event, a short label, the page, the language and the country.

const EVENTS = new Set([
  "etsy_click", "guide_download", "file_download", "newsletter_signup",
  "language_switch", "outbound_click", "video_play", "email_click",
]);

const clip = (value, max) => (typeof value === "string" ? value.slice(0, max) : null);

export async function onRequestPost({ request, env }) {
  const host = new URL(request.url).hostname;
  // Count only the live site, not previews or local tests.
  if (!env.EVENTS || !/(^|\.)slavicpaganworld\.com$/.test(host)) return new Response(null, { status: 204 });

  let data;
  try {
    data = JSON.parse(await request.text());
  } catch (e) {
    return new Response(null, { status: 400 });
  }
  if (!data || !EVENTS.has(data.event)) return new Response(null, { status: 400 });

  let referrerHost = null;
  try { if (data.ref) referrerHost = new URL(data.ref).hostname; } catch (e) {}

  await env.EVENTS.prepare(
    "INSERT INTO events (event, label, page, lang, country, referrer_host) VALUES (?, ?, ?, ?, ?, ?)"
  ).bind(
    data.event,
    clip(data.label, 200),
    clip(data.page, 300),
    clip(data.lang, 10),
    request.cf && request.cf.country ? String(request.cf.country) : null,
    clip(referrerHost, 100)
  ).run();

  return new Response(null, { status: 204 });
}
