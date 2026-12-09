// link-reader: reads an Airbnb, hotel or flight link for the trip admin page and
// returns the details it can find. Only works with the admin password.
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", "#39": "'", "#x27": "'" };
const decode = (s: string) =>
  s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e) => {
    if (ENT[e.toLowerCase()]) return ENT[e.toLowerCase()];
    if (e[0] === "#") {
      const n = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : m;
    }
    return m;
  }).replace(/\s+/g, " ").trim();

function meta(html: string, key: string): string {
  const re1 = new RegExp(`<meta[^>]+(?:property|name)=["']${key}["'][^>]*content=["']([^"']*)["']`, "i");
  const re2 = new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]*(?:property|name)=["']${key}["']`, "i");
  const m = html.match(re1) || html.match(re2);
  return m ? decode(m[1]) : "";
}

function jsonLd(html: string): any[] {
  const out: any[] = [];
  for (const m of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const v = JSON.parse(m[1].trim());
      const walk = (x: any) => {
        if (Array.isArray(x)) x.forEach(walk);
        else if (x && typeof x === "object") { out.push(x); if (x["@graph"]) walk(x["@graph"]); }
      };
      walk(v);
    } catch { /* ignore bad blocks */ }
  }
  return out;
}

const num = (v: unknown) => {
  const n = parseFloat(String(v ?? "").replace(/[^0-9.]/g, ""));
  return Number.isFinite(n) ? n : null;
};

function isBlockedHost(h: string) {
  h = h.toLowerCase();
  return h === "localhost" || h.endsWith(".local") || h.endsWith(".internal") || /^[\d.]+$/.test(h) || h.includes(":") ||
    h.endsWith(".supabase.co") || h.endsWith(".supabase.com");
}

// Pull what we can from the link itself (works even if the site blocks us)
function fromUrl(u: URL) {
  const host = u.hostname.replace(/^www\./, "");
  const q = (k: string) => u.searchParams.get(k) || "";
  const r: Record<string, unknown> = {};
  if (/airbnb\./.test(host)) {
    r.kind = "lodging"; r.source = "Airbnb";
    const id = u.pathname.match(/\/rooms\/(?:plus\/)?(\d+)/)?.[1]; if (id) r.listingId = id;
    r.checkin = q("check_in") || q("checkin"); r.checkout = q("check_out") || q("checkout");
    const g = num(q("adults")); if (g) r.guests = g;
  } else if (/vrbo\.|homeaway\./.test(host)) {
    r.kind = "lodging"; r.source = "Vrbo"; r.checkin = q("startDate") || q("arrival"); r.checkout = q("endDate") || q("departure");
  } else if (/kayak\.|momondo\.|cheapflights\./.test(host) && u.pathname.includes("/flights/")) {
    r.kind = "flight"; r.source = host.split(".")[0].replace(/^./, (c) => c.toUpperCase());
    const m = u.pathname.match(/\/flights\/([A-Z]{3})[^/-]*-([A-Z]{3})[^/]*\/(\d{4}-\d{2}-\d{2})(?:\/(\d{4}-\d{2}-\d{2}))?/i);
    if (m) { r.from = m[1].toUpperCase(); r.to = m[2].toUpperCase(); r.depart = m[3]; if (m[4]) r.return = m[4]; }
  } else if (/google\./.test(host) && (u.pathname.includes("/travel/flights") || u.pathname.includes("/flights"))) {
    r.kind = "flight"; r.source = "Google Flights";
    const text = q("q");
    let blob = text;
    const tfs = q("tfs");
    if (tfs) { try { blob += " " + atob(tfs.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(tfs.length / 4) * 4, "=")); } catch { /* */ } }
    const dates = [...blob.matchAll(/\d{4}-\d{2}-\d{2}/g)].map((m) => m[0]);
    const codes = [...blob.matchAll(/(?<![A-Za-z])([A-Z]{3})(?![A-Za-z])/g)].map((m) => m[1]);
    const t = text.match(/from\s+([A-Za-z .]+?)\s+to\s+([A-Za-z .]+?)(?:\s+on|$)/i) || text.match(/to\s+([A-Za-z .]+?)\s+from\s+([A-Za-z .]+?)(?:\s+on|$)/i);
    if (codes.length >= 2) { r.from = codes[0]; r.to = codes[1]; }
    else if (t) { if (/^to/i.test(t[0])) { r.to = t[1]; r.from = t[2]; } else { r.from = t[1]; r.to = t[2]; } }
    if (dates[0]) r.depart = dates[0]; if (dates[1]) r.return = dates[1];
  } else if (/expedia\.|orbitz\.|travelocity\.|priceline\./.test(host) && /flight/i.test(u.pathname + u.search)) {
    r.kind = "flight"; r.source = host.split(".")[0].replace(/^./, (c) => c.toUpperCase());
    const leg1 = q("leg1"), leg2 = q("leg2");
    const f = leg1.match(/from:([^,]+)/)?.[1], t = leg1.match(/to:([^,]+)/)?.[1];
    const d1 = leg1.match(/departure:(\d{1,2}\/\d{1,2}\/\d{4}|\d{4}-\d{2}-\d{2})/)?.[1], d2 = leg2.match(/departure:(\d{1,2}\/\d{1,2}\/\d{4}|\d{4}-\d{2}-\d{2})/)?.[1];
    if (f) r.from = decodeURIComponent(f).replace(/\(.*?\)/g, "").trim(); if (t) r.to = decodeURIComponent(t).replace(/\(.*?\)/g, "").trim();
    if (d1) r.depart = d1; if (d2) r.return = d2;
    const pax = q("passengers").match(/adults:(\d+)/)?.[1]; if (pax) r.travelers = +pax;
  } else if (/(aa|united|delta|southwest|jetblue|spirit|frontier|alaskaair)\.com$/.test(host)) {
    r.kind = "flight"; r.source = host.replace(/\.com$/, "");
  } else if (/booking\.|hotels\.|expedia\.|marriott\.|hilton\.|hyatt\.|ihg\.|tripadvisor\.|costcotravel\.|agoda\.|trivago\./.test(host)) {
    r.kind = "lodging"; r.source = host.split(".").slice(-2, -1)[0].replace(/^./, (c) => c.toUpperCase());
    r.checkin = q("checkin") || q("checkIn") || q("arrivalDate") || q("startDate") || q("chkin");
    r.checkout = q("checkout") || q("checkOut") || q("departureDate") || q("endDate") || q("chkout");
    const g = num(q("group_adults") || q("adults") || q("numberOfAdults")); if (g) r.guests = g;
  }
  for (const k of Object.keys(r)) if (r[k] === "" || r[k] == null) delete r[k];
  return r;
}

function fromHtml(html: string, url: URL) {
  const r: Record<string, unknown> = {};
  const title = meta(html, "og:title") || meta(html, "twitter:title") || decode(html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1] || "");
  const desc = meta(html, "og:description") || meta(html, "twitter:description") || meta(html, "description");
  let image = meta(html, "og:image") || meta(html, "og:image:secure_url") || meta(html, "twitter:image");
  if (image) { try { image = new URL(image, url).toString(); } catch { image = ""; } }
  if (title) r.title = title; if (desc) r.description = desc.slice(0, 600); if (image && image.startsWith("https://")) r.image = image;
  const site = meta(html, "og:site_name"); if (site) r.siteName = site;

  // Airbnb style: "Home in Fort Lauderdale · ★4.76 · 3 bedrooms · 4 beds · 2 baths"
  const line = [title, desc].join(" · ");
  const loc = line.match(/^(?:[A-Za-z ]+?)\s+in\s+([^·|]+?)\s*(?:·|\||$)/); if (loc) r.location = loc[1].trim();
  const star = line.match(/★\s*([0-9.]+)/); if (star) r.rating = +star[1];
  const br = line.match(/(\d+)\s+bedrooms?/i); if (br) r.bedrooms = +br[1];
  const bd = line.match(/(\d+)\s+beds?\b/i); if (bd) r.beds = +bd[1];
  const ba = line.match(/([\d.]+)\s+(?:shared\s+|private\s+)?baths?/i); if (ba) r.baths = +ba[1];
  const gs = line.match(/(\d+)\+?\s+guests?/i) || html.match(/"personCapacity"\s*:\s*(\d+)/); if (gs) r.guests = +gs[1];
  if (/studio/i.test(line) && !r.bedrooms) r.bedrooms = 0;

  for (const o of jsonLd(html)) {
    const t = ([] as string[]).concat(o["@type"] || []).join(",");
    if (/Hotel|Lodging|Resort|Accommodation|VacationRental|House|Apartment|Product|Place|Room|Suite/i.test(t)) {
      if (o.name && !r.title) r.title = decode(String(o.name));
      if (o.name) r.name = decode(String(o.name));
      const a = o.address;
      if (a && typeof a === "object") {
        const parts = [a.addressLocality, a.addressRegion, a.addressCountry?.name || a.addressCountry].filter((x) => typeof x === "string" && x);
        if (parts.length) r.location = parts.join(", ");
        if (a.streetAddress) r.address = [a.streetAddress, ...parts].join(", ");
      } else if (typeof a === "string") r.address = decode(a);
      const ar = o.aggregateRating;
      if (ar) { const v = num(ar.ratingValue); if (v != null) { r.rating = v; r.ratingScale = num(ar.bestRating) || (v > 5 ? 10 : 5); } const c = num(ar.reviewCount || ar.ratingCount); if (c) r.reviews = c; }
      const sr = o.starRating?.ratingValue; if (sr) r.stars = num(sr);
      if (o.priceRange) r.priceRange = String(o.priceRange);
      const off = Array.isArray(o.offers) ? o.offers[0] : o.offers;
      if (off) { const p = num(off.price || off.lowPrice); if (p) { r.price = p; r.currency = off.priceCurrency || "USD"; } }
      const img = Array.isArray(o.image) ? o.image[0] : o.image;
      const imgUrl = typeof img === "string" ? img : img?.url;
      if (!r.image && typeof imgUrl === "string" && imgUrl.startsWith("https://")) r.image = imgUrl;
      if (Array.isArray(o.amenityFeature)) r.amenities = o.amenityFeature.map((x: any) => x?.name).filter(Boolean).slice(0, 12);
      if (o.numberOfRooms) r.bedrooms = r.bedrooms ?? num(o.numberOfRooms?.value ?? o.numberOfRooms);
      if (o.occupancy?.maxValue) r.guests = r.guests ?? num(o.occupancy.maxValue);
    }
    if (/Flight/i.test(t)) {
      r.kind = "flight";
      if (o.provider?.name) r.airline = o.provider.name;
      if (o.departureAirport?.iataCode) r.from = o.departureAirport.iataCode;
      if (o.arrivalAirport?.iataCode) r.to = o.arrivalAirport.iataCode;
    }
  }
  if (!r.price) {
    const p = meta(html, "product:price:amount") || meta(html, "og:price:amount");
    if (p) { r.price = num(p); r.currency = meta(html, "product:price:currency") || "USD"; }
  }
  return r;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ ok: false, error: "method" }, 405);
  let body: any;
  try { body = await req.json(); } catch { return json({ ok: false, error: "bad_json" }, 400); }
  const pw = String(body?.password || ""), raw = String(body?.url || "").trim();

  // Check the admin password through the database (same lockout rules as the admin page)
  const SB = Deno.env.get("SUPABASE_URL")!, KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
  const chk = await fetch(`${SB}/rest/v1/rpc/admin_login`, {
    method: "POST", headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ p_pw: pw }),
  }).then((r) => r.json()).catch(() => null);
  if (!chk?.ok) return json({ ok: false, error: chk?.error || "bad" }, 401);

  let url: URL;
  try { url = new URL(raw); } catch { return json({ ok: false, error: "bad_url" }, 400); }
  if (!/^https?:$/.test(url.protocol) || isBlockedHost(url.hostname) || raw.length > 4000) return json({ ok: false, error: "bad_url" }, 400);

  const result: Record<string, unknown> = { url: url.toString(), ...fromUrl(url) };
  const warnings: string[] = [];
  try {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 12000);
    const res = await fetch(url, { headers: { "User-Agent": UA, Accept: "text/html,application/xhtml+xml", "Accept-Language": "en-US,en;q=0.9" }, redirect: "follow", signal: ctl.signal });
    clearTimeout(t);
    const finalHost = new URL(res.url || url.toString()).hostname;
    if (isBlockedHost(finalHost)) throw new Error("redirect blocked");
    if (!res.ok) warnings.push(`The site answered ${res.status}, so only details in the link itself were read.`);
    else {
      const reader = res.body!.getReader(); const chunks: Uint8Array[] = []; let size = 0;
      while (size < 3_000_000) { const { done, value } = await reader.read(); if (done) break; chunks.push(value); size += value.length; }
      reader.cancel().catch(() => {});
      const html = new TextDecoder().decode(await new Blob(chunks as BlobPart[]).arrayBuffer());
      const h = fromHtml(html, url);
      for (const [k, v] of Object.entries(h)) if (result[k] == null || result[k] === "") result[k] = v;
      if (!h.title) warnings.push("The page didn't share its details (some sites block automatic reading). Fill in the rest by hand.");
    }
  } catch (e) {
    warnings.push("Couldn't open the page (it may block automatic reading). Details from the link itself were kept.");
  }
  if (!result.kind) result.kind = /flight/i.test(url.toString()) ? "flight" : "lodging";
  return json({ ok: true, data: result, warnings });
});
