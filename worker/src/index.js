// Minimal link shortener for Home Assistant device labels.
//
//   GET  /<CODE>        -> 302 redirect to the stored Home Assistant device URL
//   POST /api/shorten   -> { "url": "<device URL>" }  (Authorization: Bearer <API_TOKEN>)
//
// Codes use an uppercase alphabet without look-alike characters, so the printed
// short URL can be encoded in QR alphanumeric mode (smaller, larger modules).

const ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
const MIN_CODE_LENGTH = 5;
const MAX_CODE_LENGTH = 10;
const DEVICE_PATH = /^\/config\/devices\/device\/[A-Za-z0-9_-]+$/;

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" }
  });
}

function allowedOrigins(env) {
  return String(env.ALLOWED_ORIGINS || "")
    .split(",")
    .map((value) => value.trim().replace(/\/+$/, ""))
    .filter(Boolean);
}

async function isAuthorized(request, env) {
  const expected = env.API_TOKEN;
  if (!expected) return false;
  const header = request.headers.get("authorization") || "";
  const provided = header.replace(/^Bearer\s+/i, "");
  const encoder = new TextEncoder();
  const a = encoder.encode(provided);
  const b = encoder.encode(expected);
  if (a.byteLength !== b.byteLength) return false;
  return crypto.subtle.timingSafeEqual(a, b);
}

async function candidateCodes(target) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(target)));
  // 32 bytes -> 51 base32 symbols; take successively longer prefixes on collision.
  let bits = 0;
  let value = 0;
  let symbols = "";
  for (const byte of digest) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      symbols += ALPHABET[(value >> bits) & 31];
    }
  }
  const codes = [];
  for (let length = MIN_CODE_LENGTH; length <= MAX_CODE_LENGTH; length += 1) {
    codes.push(symbols.slice(0, length));
  }
  return codes;
}

async function shorten(request, env) {
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
  if (!(await isAuthorized(request, env))) return json({ error: "Unauthorized" }, 401);

  let target;
  try {
    const body = await request.json();
    target = new URL(body.url);
  } catch {
    return json({ error: "Body must be JSON with a valid url" }, 400);
  }
  target.hash = "";
  target.search = "";
  if (!allowedOrigins(env).includes(target.origin) || !DEVICE_PATH.test(target.pathname)) {
    return json({ error: "URL is not an allowed Home Assistant device page" }, 400);
  }

  const targetUrl = target.toString();
  for (const code of await candidateCodes(targetUrl)) {
    const existing = await env.LINKS.get(code);
    if (existing === targetUrl || existing === null) {
      if (existing === null) await env.LINKS.put(code, targetUrl);
      const shortUrl = `${new URL(request.url).origin}/${code}`;
      return json({ code, shortUrl, url: targetUrl });
    }
  }
  return json({ error: "Could not allocate a short code" }, 500);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/shorten") return shorten(request, env);
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Method not allowed", { status: 405 });
    }

    // Phones may lower-case the scanned URL; codes are stored upper-case.
    const code = url.pathname.slice(1).toUpperCase();
    if (!/^[0-9A-Z]{1,16}$/.test(code)) return new Response("Not found", { status: 404 });
    const target = await env.LINKS.get(code);
    if (!target) return new Response("Not found", { status: 404 });
    return new Response(null, {
      status: 302,
      headers: { location: target, "cache-control": "no-store", "referrer-policy": "no-referrer" }
    });
  }
};
