// Read-only test: recover an onchain attestation from the chain alone, and compare with EAS Scan.
import { createRequire } from 'node:module';
const require = createRequire('/home/danny/Projects/geo-notary/package.json');
const { JsonRpcProvider, Contract, Interface, id } = require('ethers');
const EAS_ABI = [
  'event Attested(address indexed recipient, address indexed attester, bytes32 uid, bytes32 indexed schemaUID)',
  'function getAttestation(bytes32 uid) view returns (tuple(bytes32 uid, bytes32 schema, uint64 time, uint64 expirationTime, uint64 revocationTime, bytes32 refUID, address recipient, address attester, bool revocable, bytes data))',
];
const REG_ABI = ['function getSchema(bytes32 uid) view returns (tuple(bytes32 uid, address resolver, bool revocable, string schema))'];
const iface = new Interface(EAS_ABI);
const out = (k, v) => console.log(k.padEnd(28), v);

// --- Test 1: Arbitrum One, a known attestation ---
const UID = '0xb815750fac1bee6b3906198046d46d07e047f52b4bfa742e9897410ba9257875';
const scan = (await (await fetch('https://arbitrum.easscan.org/graphql', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query: `{ attestation(where:{id:"${UID}"}){ txid data attester recipient time schemaId } }` }) })).json()).data.attestation;
out('EAS Scan txid', scan.txid);
const p = new JsonRpcProvider('https://arb1.arbitrum.io/rpc');
const EAS = '0xbD75f629A22Dc1ceD33dDA0b68c546A1c035c458', REG = '0xA310da9c5B885E7fb3fbA9D66E9Ba6Df512b78eB';
const rcpt = await p.getTransactionReceipt(scan.txid);
const logs = rcpt.logs.filter(l => l.address.toLowerCase() === EAS.toLowerCase() && l.topics[0] === id('Attested(address,address,bytes32,bytes32)'));
out('Attested logs in receipt', logs.length);
const ev = iface.parseLog(logs[0]);
out('uid from log matches', ev.args.uid === UID);
out('schema from log matches', ev.args.schemaUID === scan.schemaId);
const a = await new Contract(EAS, EAS_ABI, p).getAttestation(ev.args.uid);
out('data matches EAS Scan', a.data === scan.data);
out('attester matches', a.attester.toLowerCase() === scan.attester.toLowerCase());
out('time matches', Number(a.time) === scan.time);
const sch = await new Contract(REG, REG_ABI, p).getSchema(a.schema);
out('schema string', sch.schema.slice(0, 70) + '…');
const tx = await p.getTransaction(scan.txid);
out('tx sent to EAS directly', tx.to.toLowerCase() === EAS.toLowerCase());
out('tx selector', tx.data.slice(0, 10));

// discovery by schema topic on Arbitrum One, around that block
try {
  const ls = await p.getLogs({ address: EAS, topics: [id('Attested(address,address,bytes32,bytes32)'), null, null, a.schema], fromBlock: rcpt.blockNumber - 5000, toBlock: rcpt.blockNumber + 5000 });
  out('getLogs ±5000 blocks', ls.length + ' Attested on that schema');
} catch (e) { out('getLogs ±5000 blocks', 'ERROR ' + String(e.shortMessage || e.message).slice(0, 160)); }
try {
  const ls = await p.getLogs({ address: EAS, topics: [id('Attested(address,address,bytes32,bytes32)'), null, null, a.schema], fromBlock: 0, toBlock: 'latest' });
  out('getLogs whole chain', ls.length + ' Attested on that schema');
} catch (e) { out('getLogs whole chain', 'ERROR ' + String(e.shortMessage || e.message).slice(0, 200)); }

// --- Test 2: Arbitrum Sepolia, which has no EAS Scan endpoint ---
const p2 = new JsonRpcProvider('https://sepolia-rollup.arbitrum.io/rpc');
const EAS2 = '0x2521021fc8BF070473E1e1801D3c7B4aB701E1dE', REG2 = '0x45CB6Fa0870a8Af06796Ac15915619a0f22cd475';
const V02 = '0xde87be8a0b537bf996e1a623a3f98aaa51aad3b3362b56c3fac10fd81582ba81';
try {
  const s2 = await new Contract(REG2, REG_ABI, p2).getSchema(V02);
  out('ArbSepolia schema registered', s2.uid === V02 ? 'yes: ' + s2.schema.slice(0, 60) + '…' : 'no (empty record)');
} catch (e) { out('ArbSepolia getSchema', 'ERROR ' + String(e.shortMessage || e.message).slice(0, 160)); }
try {
  const ls = await p2.getLogs({ address: EAS2, topics: [id('Attested(address,address,bytes32,bytes32)'), null, null, V02], fromBlock: 0, toBlock: 'latest' });
  out('ArbSepolia getLogs whole', ls.length + ' Attested on 0.2 schema');
  if (ls.length) { const e2 = iface.parseLog(ls[0]); const a2 = await new Contract(EAS2, EAS_ABI, p2).getAttestation(e2.args.uid); out('first uid', e2.args.uid); out('first data bytes', (a2.data.length - 2) / 2); }
} catch (e) { out('ArbSepolia getLogs whole', 'ERROR ' + String(e.shortMessage || e.message).slice(0, 200)); }
