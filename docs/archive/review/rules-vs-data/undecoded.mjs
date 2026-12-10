// Throwaway analysis script. Fetches the raw `data` of the attestations whose decodedDataJson
// was empty in samples.ndjson (30 ids per request) and tallies what the raw data looks like.
import fs from 'fs';
const rows = fs.readFileSync('samples.ndjson', 'utf8').split('\n').filter(Boolean).map(JSON.parse).filter(r => r.undecoded);
const by = {}; for (const r of rows) (by[r.chain] ??= []).push(r.uid);
const tally = {}; const ex = {};
for (const [chain, ids] of Object.entries(by)) for (let i = 0; i < ids.length; i += 30) {
  const r = await fetch(`https://${chain}.easscan.org/graphql`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query: `query($ids:[String!]){ attestations(where:{id:{in:$ids}}, take:30){ id data decodedDataJson attester isOffchain } }`, variables: { ids: ids.slice(i, i + 30) } }) });
  for (const a of (await r.json()).data.attestations) { const bytes = (a.data.length - 2) / 2; const k = `${chain}\tdata_bytes=${bytes}\tattester=${a.attester}\tdecodedDataJson=${JSON.stringify(a.decodedDataJson).slice(0, 20)}`; tally[k] = (tally[k] || 0) + 1; ex[k] ??= a.data.slice(0, 80); }
}
for (const [k, n] of Object.entries(tally).sort((a, b) => b[1] - a[1])) console.log(n + '\t' + k + '\t' + ex[k]);
