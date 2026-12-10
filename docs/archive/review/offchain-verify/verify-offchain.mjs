import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire('/home/danny/Projects/geo-notary/package.json');
const { EAS, Offchain } = require('@ethereum-attestation-service/eas-sdk');
const { verifyTypedData } = require('ethers');
const EAS_ADDR = { 'sepolia': '0xC2679fBD37d54388Ce493F1DB75320D236e1815e', 'base-sepolia': '0x4200000000000000000000000000000000000021' };
const CHAIN_ID = { 'sepolia': 11155111, 'base-sepolia': 84532 };
const rows = fs.readFileSync(process.argv[2], 'utf8').trim().split('\n').map(l => JSON.parse(l)).filter(r => r.offchain);
const Q = `query($id:String!){ attestation(where:{id:$id}){ id attester data isOffchain } }`;
const big = (k, v) => typeof v === 'bigint' ? v.toString() : v;
let ok = 0;
for (const r of rows) {
  const out = { chain: r.chain, schema: r.schema.slice(0, 10), uid: r.uid.slice(0, 10) };
  try {
    const res = await fetch(`https://${r.chain}.easscan.org/graphql`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query: Q, variables: { id: r.uid } }) });
    const a = (await res.json()).data.attestation;
    const pkg = JSON.parse(a.data);
    const { sig, signer } = pkg;
    out.version = sig.message.version; out.domainVersion = sig.domain.version;
    out.domainChainOk = Number(sig.domain.chainId) === CHAIN_ID[r.chain];
    out.contractOk = sig.domain.verifyingContract.toLowerCase() === EAS_ADDR[r.chain].toLowerCase();
    out.uidOk = sig.uid === r.uid;
    out.signerIsAttester = signer.toLowerCase() === a.attester.toLowerCase();
    // independent: plain EIP-712 recovery
    const types = { ...sig.types }; delete types.EIP712Domain;
    const rec = verifyTypedData(sig.domain, types, sig.message, sig.signature);
    out.ethersOk = rec.toLowerCase() === signer.toLowerCase();
    // EAS SDK
    const eas = new EAS(sig.domain.verifyingContract);
    const off = new Offchain({ address: sig.domain.verifyingContract, version: sig.domain.version, chainId: BigInt(sig.domain.chainId) }, sig.message.version ?? 0, eas);
    out.sdkOk = off.verifyOffchainAttestationSignature(signer, sig);
    if (out.sdkOk && out.ethersOk && out.uidOk && out.contractOk && out.domainChainOk && out.signerIsAttester) ok++;
  } catch (e) { out.error = String(e.message).slice(0, 200); }
  console.log(JSON.stringify(out, big));
}
console.log(`ALL CHECKS PASS: ${ok}/${rows.length}`);
