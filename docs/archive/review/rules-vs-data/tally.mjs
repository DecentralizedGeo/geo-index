// Throwaway analysis script (not product code). Reads samples.ndjson and groups every fetched
// attestation by (schema generation, version value, srs, location type, what the location value
// actually is). The verdict columns in the report are assigned by hand from these groups.
// Usage: node tally.mjs > tally.tsv   (summary lines go to stderr)
import fs from 'fs';
import { rule } from './indexable.mjs';
const schemas = {}; for (const l of fs.readFileSync(new URL('../../research/eas-crawl/classified.tsv', import.meta.url), 'utf8').split('\n').filter(Boolean)) { const c = l.split('\t'); schemas[c[1]] = rule(c[5]); }
const rows = fs.readFileSync('samples.ndjson', 'utf8').split('\n').filter(Boolean).map(JSON.parse);
const num = x => typeof x === 'number' && Number.isFinite(x);
const deg = (lon, lat) => Math.abs(lon) <= 180 && Math.abs(lat) <= 90;
const positions = c => (Array.isArray(c) && num(c[0])) ? [c] : Array.isArray(c) ? c.flatMap(positions) : [null];
function geom(g) { // GeoJSON geometry object -> description
  if (!g || typeof g !== 'object' || !Array.isArray(g.coordinates)) return 'not-a-geometry';
  const ps = positions(g.coordinates); if (ps.some(p => !p || p.length < 2 || !num(p[1]))) return g.type + ':bad-coordinates';
  if (!ps.every(p => deg(p[0], p[1]))) return g.type + ':out-of-degree-range';
  if (g.type === 'Polygon' && !g.coordinates.every(r => r.length >= 4 && r[0][0] === r.at(-1)[0] && r[0][1] === r.at(-1)[1])) return 'Polygon:ring-not-closed';
  return g.type + ':ok' + (ps.every(p => p[0] === 0 && p[1] === 0) ? '(0,0)' : '');
}
function pair(a, b) { // two decimal numbers, order unknown
  if (!num(a) || !num(b)) return 'pair:not-numeric';
  if (a === 0 && b === 0) return 'pair:(0,0)';
  const latFirst = Math.abs(a) <= 90 && Math.abs(b) <= 180, lonFirst = Math.abs(a) <= 180 && Math.abs(b) <= 90;
  return latFirst && lonFirst ? 'pair:either-order-fits' : latFirst ? 'pair:only-lat-lon-fits' : lonFirst ? 'pair:only-lon-lat-fits' : 'pair:out-of-range';
}
function what(v) {
  if (v === undefined) return 'no-value';
  if (Array.isArray(v)) { if (v.length !== 2) return 'array[' + v.length + ']'; const n = v.map(Number); return (v.every(x => /^-?\d+$/.test(String(x))) && n.some(x => Math.abs(x) > 180) ? 'int-array ' + pair(n[0] / 1e6, n[1] / 1e6) + ' if /1e6' : 'string-array ' + pair(...n)); }
  let s = String(v), pre = '';
  if (/^0x([0-9a-f]{2})*$/i.test(s)) { s = Buffer.from(s.slice(2), 'hex').toString('utf8'); pre = 'bytes-as-utf8 '; }
  s = s.trim();
  try { const j = JSON.parse(s); if (j && typeof j === 'object' && !Array.isArray(j)) { if (j.type === 'Feature') return pre + 'geojson Feature>' + geom(j.geometry); if (j.type === 'FeatureCollection') return pre + 'geojson FeatureCollection[' + j.features?.length + ']>' + geom(j.features?.[0]?.geometry); return pre + 'geojson ' + geom(j); } if (Array.isArray(j) && j.length === 2) return pre + 'json-array ' + pair(...j); if (typeof j === 'number') return pre + 'single-number'; } catch { }
  const m = s.match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/); if (m) return pre + 'text ' + pair(+m[1], +m[2]);
  if (/^-?\d+(\.\d+)?$/.test(s)) return pre + 'single-number';
  if (/^test-location-\d+$/.test(s)) return 'text "test-location-<n>"';
  return pre + 'other-text ' + JSON.stringify(s.slice(0, 12));
}
const g = {}, tot = { all: 0 }, ts = {}, top = {};
for (const r of rows) {
  const sc = schemas[r.schema]; const f = r.f; tot.all++;
  const idx = sc.strict ? 'indexable' : 'not-indexable'; tot[idx] = (tot[idx] || 0) + 1;
  let lt = f.location_type ?? f.locationType ?? '-'; if (lt.length > 48) lt = lt.slice(0, 20) + '…(a location value)';
  const w = r.undecoded ? 'undecodable-data' : what(f.location);
  const k = [idx, sc.gen, r.schema.slice(0, 10), f.lp_version ?? f.specVersion ?? '-', f.srs ?? '-', lt, w].join('\t');
  (g[k] ??= { n: 0, off: 0, rev: 0, chains: {} }); g[k].n++; if (r.offchain) g[k].off++; if (r.revoked) g[k].rev++; g[k].chains[r.chain] = (g[k].chains[r.chain] || 0) + 1;
  const t = f.eventTimestamp ?? f.event_timestamp ?? f.timestamp ?? f.actionDate; if (!r.undecoded) { const tk = r.schema.slice(0, 10) + '\t' + (f.eventTimestamp !== undefined ? 'eventTimestamp' : f.event_timestamp !== undefined ? 'event_timestamp' : f.timestamp !== undefined ? 'timestamp' : f.actionDate !== undefined ? 'actionDate' : '(none)') + '\t' + (t === undefined ? '-' : /^\d+$/.test(String(t)) ? (String(t) === '0' ? 'zero' : String(t).length + ' digits') : 'non-numeric text'); ts[tk] = (ts[tk] || 0) + 1; }
  if (!r.undecoded && sc.strict) { const lv = JSON.stringify(f.location).slice(0, 70); top[lv] = (top[lv] || 0) + 1; }
}
console.log(['count', 'indexable', 'generation', 'schema', 'version', 'srs', 'location_type', 'location_value_is', 'offchain', 'revoked', 'chains'].join('\t'));
for (const [k, v] of Object.entries(g).sort((a, b) => a[0] < b[0] ? -1 : 1)) console.log([v.n, k, v.off, v.rev, Object.entries(v.chains).map(e => e.join(':')).join(' ')].join('\t'));
console.error(JSON.stringify(tot));
console.error('\n# timestamp fields\n' + Object.entries(ts).sort().map(([k, n]) => n + '\t' + k).join('\n'));
console.error('\n# most repeated location values (indexable schemas)\n' + Object.entries(top).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, n]) => n + '\t' + k).join('\n'));
console.error('distinct location values: ' + Object.keys(top).length);
