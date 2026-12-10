// Throwaway analysis script (not product code). Applies the design's section 1.2
// "indexable" rule to every schema string in docs/research/eas-crawl/classified.tsv.
// Usage: node indexable.mjs > indexable.tsv
import fs from 'fs';
const tsv = new URL('../../research/eas-crawl/classified.tsv', import.meta.url);
// split on top-level commas so tuple(...) fields stay whole
export function parse(s) {
  const out = []; let depth = 0, cur = '';
  for (const ch of s) { if (ch === '(') depth++; if (ch === ')') depth--; if (ch === ',' && depth === 0) { out.push(cur); cur = ''; } else cur += ch; }
  out.push(cur);
  return out.map(f => f.trim().replace(/\s+/g, ' ')).filter(Boolean).map(f => { const i = f.lastIndexOf(' '); return i < 0 ? { type: '?', name: f } : { type: f.slice(0, i).replace(/\s+/g, ''), name: f.slice(i + 1) }; });
}
const SOLIDITY = /^(string|bytes|bool|address|bytes([1-9]|[12]\d|3[0-2])|u?int(8|16|24|32|40|48|56|64|72|80|88|96|104|112|120|128|136|144|152|160|168|176|184|192|200|208|216|224|232|240|248|256)?)(\[\d*\])*$/;
export function rule(schema) {
  const f = parse(schema); const names = f.map(x => x.name);
  const has = n => names.includes(n);
  // 1.2, read literally: exact, case-sensitive names
  const strict = has('srs') && has('location') && (has('location_type') || has('locationType'));
  // looser reading: ignore case, '_' and '-'
  const norm = n => n.toLowerCase().replace(/[_-]/g, '');
  const nn = names.map(norm);
  const loose = nn.includes('srs') && nn.includes('location') && nn.includes('locationtype');
  const ver = f.find(x => x.name === 'lp_version' || x.name === 'specVersion');
  const lt = f.find(x => x.name === 'location_type' || x.name === 'locationType');
  // generation by field names only (the design does not say how mixed names are resolved)
  let gen = 'none';
  if (strict) gen = has('lp_version') && has('location_type') ? '0.2' : has('specVersion') && has('locationType') ? '0.1' : !ver && has('locationType') ? 'legacy' : 'mixed';
  const typeOf = n => f.find(x => x.name === n)?.type;
  const odd = [];
  for (const n of ['srs', 'location', lt?.name, ver?.name].filter(Boolean)) if (typeOf(n) !== 'string') odd.push(`${n}:${typeOf(n)}`);
  const undecodable = f.filter(x => !SOLIDITY.test(x.type) && !/^tuple\(.*\)(\[\d*\])*$/.test(x.type)).map(x => `${x.type} ${x.name}`);
  const ts = f.filter(x => /timestamp|^actionDate$/i.test(x.name)).map(x => `${x.type} ${x.name}`);
  return { strict, loose, gen, odd, undecodable, ts, nfields: f.length };
}
if (process.argv[1].endsWith('indexable.mjs')) {
  console.log(['chain', 'uid', 'attestations', 'crawl_tier', 'indexable_strict', 'indexable_loose', 'generation_by_names', 'non_string_lp_fields', 'undecodable_types', 'timestamp_like_fields', 'schema'].join('\t'));
  for (const line of fs.readFileSync(tsv, 'utf8').split('\n').filter(Boolean)) {
    const [chain, uid, n, tier, , schema] = line.split('\t'); const r = rule(schema);
    console.log([chain, uid, n, tier, r.strict, r.loose, r.gen, r.odd.join(' '), r.undecodable.join(' | '), r.ts.join(' | '), schema].join('\t'));
  }
}
