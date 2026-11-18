// Throwaway analysis script (not product code). Read-only fetch of every attestation on the
// candidate schemas in classified.tsv that had a non-zero count, from EAS Scan's public GraphQL
// endpoints, 30 rows per page. Writes one compact line per attestation to samples.ndjson
// (LP field values only; other fields are dropped, long values are cut at 4000 chars).
// Usage: node fetch.mjs
import fs from 'fs';
const tsv = new URL('../../research/eas-crawl/classified.tsv', import.meta.url);
const Q = `query($id:String!,$take:Int!,$cursor:AttestationWhereUniqueInput,$skip:Int){ attestations(where:{schemaId:{equals:$id}}, orderBy:[{timeCreated:asc},{id:asc}], take:$take, cursor:$cursor, skip:$skip){ id decodedDataJson isOffchain revoked time } }`;
async function gql(host, variables) {
  for (let a = 0; a < 5; a++) {
    try {
      const r = await fetch(`https://${host}/graphql`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query: Q, variables }) });
      if (r.status !== 200) throw new Error('HTTP ' + r.status);
      const j = await r.json(); if (j.errors) throw new Error(JSON.stringify(j.errors).slice(0, 300));
      return j.data.attestations;
    } catch (e) { console.error('retry', host, a, String(e.message).slice(0, 120)); await new Promise(r => setTimeout(r, 1500 * (a + 1))); }
  }
  throw new Error('failed ' + host);
}
const KEEP = /^(srs|locationType|location_type|location|lp_version|specVersion|eventTimestamp|event_timestamp|timestamp|actionDate)$/;
const flat = v => { if (v && typeof v === 'object' && !Array.isArray(v) && v.hex !== undefined) return BigInt.asIntN(256, BigInt(v.hex)).toString(); if (Array.isArray(v)) return v.map(flat); return v; };
const out = fs.createWriteStream('samples.ndjson'); const log = [];
for (const line of fs.readFileSync(tsv, 'utf8').split('\n').filter(Boolean)) {
  const [chain, uid, n] = line.split('\t'); if (n === '0') continue;
  const host = chain === 'easscan.org' ? chain : chain + '.easscan.org';
  let cursor = null, pages = 0, got = 0;
  try {
    while (true) {
      const v = { id: uid, take: 30 }; if (cursor) { v.cursor = { id: cursor }; v.skip = 1; }
      const rows = await gql(host, v); pages++;
      for (const a of rows) {
        got++; const rec = { chain, schema: uid, uid: a.id, offchain: a.isOffchain, revoked: a.revoked, time: a.time, f: {}, t: {} };
        try { for (const f of JSON.parse(a.decodedDataJson)) if (KEEP.test(f.name)) { let val = flat(f.value?.value); if (typeof val === 'string' && val.length > 4000) { rec.cut = true; val = val.slice(0, 4000); } rec.f[f.name] = val; rec.t[f.name] = f.type; } } catch { rec.undecoded = true; }
        out.write(JSON.stringify(rec) + '\n');
      }
      if (rows.length < 30) break; cursor = rows.at(-1).id;
    }
    log.push(`${host}\t${uid}\ttsv_count=${n}\tfetched=${got}\tpages=${pages}`);
  } catch (e) { log.push(`${host}\t${uid}\ttsv_count=${n}\tFAILED after ${got} rows: ${e.message}`); }
  console.error(log.at(-1));
}
out.end(); fs.writeFileSync('fetch.log', `fetched ${new Date().toISOString()}\n` + log.join('\n') + '\n');
