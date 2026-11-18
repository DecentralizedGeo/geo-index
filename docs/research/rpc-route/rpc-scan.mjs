// Read-only: find every Attested event on one schema on Arbitrum Sepolia, which has no EAS Scan endpoint.
import { createRequire } from 'node:module';
const require = createRequire('/home/danny/Projects/geo-notary/package.json');
const { JsonRpcProvider, Contract, Interface, id, AbiCoder } = require('ethers');
const p = new JsonRpcProvider('https://sepolia-rollup.arbitrum.io/rpc');
const EAS = '0x2521021fc8BF070473E1e1801D3c7B4aB701E1dE';
const ABI = ['event Attested(address indexed recipient, address indexed attester, bytes32 uid, bytes32 indexed schemaUID)',
  'function getAttestation(bytes32 uid) view returns (tuple(bytes32 uid, bytes32 schema, uint64 time, uint64 expirationTime, uint64 revocationTime, bytes32 refUID, address recipient, address attester, bool revocable, bytes data))'];
const iface = new Interface(ABI), eas = new Contract(EAS, ABI, p);
const schemas = process.argv.slice(2);
const head = await p.getBlockNumber(); const STEP = 10_000_000;
const t0 = Date.now(); let reqs = 0; const found = [];
for (const s of schemas) for (let from = 0; from <= head; from += STEP) {
  const ls = await p.getLogs({ address: EAS, topics: [id('Attested(address,address,bytes32,bytes32)'), null, null, s], fromBlock: from, toBlock: Math.min(from + STEP - 1, head) }); reqs++;
  for (const l of ls) found.push({ schema: s.slice(0, 10), uid: iface.parseLog(l).args.uid, block: l.blockNumber });
}
console.log(`head ${head}, ${reqs} getLogs requests, ${((Date.now() - t0) / 1000).toFixed(1)} s, ${found.length} attestations`);
for (const f of found.slice(0, 5)) {
  const a = await eas.getAttestation(f.uid);
  let dec = '';
  if (f.schema === '0xde87be8a') { try { const d = AbiCoder.defaultAbiCoder().decode(['string','string','string','string'], a.data); dec = JSON.stringify([d[0], d[1], d[2], d[3].slice(0, 70)]); } catch (e) { dec = 'decode failed'; } }
  console.log(f.schema, f.uid.slice(0, 12), 'block', f.block, 'time', new Date(Number(a.time) * 1000).toISOString(), 'bytes', (a.data.length - 2) / 2, dec);
}
const c = {}; for (const f of found) c[f.schema] = (c[f.schema] || 0) + 1; console.log(c);
