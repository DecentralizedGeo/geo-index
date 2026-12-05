const chains = Object.fromEntries((await (await fetch('https://indexer.decentralizedgeo.org/v1/chain/list')).json()).chains.map(c=>[c.chain_id,c.eas_scan_url]));
const {schemas} = await (await fetch('https://indexer.decentralizedgeo.org/v1/schema/list?limit=500')).json();
let tot=[0,0];
for (const s of schemas) {
  let n=0, err='';
  for (const c of s.chains) {
    try {
      const r = await fetch(chains[c]+'/graphql',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({query:`query{aggregateAttestation(where:{schemaId:{equals:"${s.uid}"}}){_count{_all}}}`}),signal:AbortSignal.timeout(15000)});
      n += (await r.json()).data.aggregateAttestation._count._all;
    } catch(e){ err+=` ${c}:ERR`; }
  }
  tot[0]+=n; tot[1]+=s.record_count;
  if (n!==s.record_count || err) console.log(s.uid.slice(0,10), 'easscan', n, 'index', s.record_count, s.chains.join(','), err);
}
console.log('totals easscan', tot[0], 'index', tot[1], 'schemas', schemas.length);
