// Where the page's settings come from, first found wins:
//   URL parameters  ?tileset=<url>&globe=<url>&lat=&lon=&h=   (the GUI embeds it this way)
//   config.js       (gitignored, optional; see config.example.js; its lat / lon / h only for its own tileset)
//   the tileset     asset.extras.cityfab.frame {lon, lat, ground_h}, written by step 5
// Returns {tilesetUrl, globeUrl, lat, lon, groundHeight, contact} (degrees, ellipsoidal metres; contact from config.js only).
const DEFAULT_GLOBE = "../../assets/globe/tileset.json";

async function fileConfig() {
  try {
    return (await import("./config.js")).CONFIG ?? {};
  } catch {
    return {};
  }
}

export async function siteConfig() {
  const q = new URLSearchParams(location.search);
  const file = await fileConfig();
  const num = (k) => (q.has(k) ? Number(q.get(k)) : undefined);
  const cfg = {
    tilesetUrl: q.get("tileset") ?? file.tilesetUrl,
    globeUrl: q.get("globe") ?? file.globeUrl ?? DEFAULT_GLOBE,
    contact: file.contact,
  };
  const own = !q.get("tileset") || q.get("tileset") === file.tilesetUrl;   // config.js's frame is its own tileset's
  cfg.lat = num("lat") ?? (own ? file.lat : undefined);
  cfg.lon = num("lon") ?? (own ? file.lon : undefined);
  cfg.groundHeight = num("h") ?? (own ? file.groundHeight : undefined);
  if (!cfg.tilesetUrl) throw new Error("no tileset: pass ?tileset=<url> or create config.js");
  if (cfg.lat === undefined || cfg.lon === undefined || cfg.groundHeight === undefined) {
    const json = await (await fetch(cfg.tilesetUrl)).json();
    const f = json.asset?.extras?.cityfab?.frame;
    if (!f) throw new Error("the tileset has no frame (rebuild step 5) — pass ?lat=&lon=&h=");
    cfg.lat ??= f.lat; cfg.lon ??= f.lon; cfg.groundHeight ??= f.ground_h;
  }
  return cfg;
}
