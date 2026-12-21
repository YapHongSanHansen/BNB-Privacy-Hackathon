import { test } from "node:test";
import assert from "node:assert/strict";
import { AbiCoder, ZeroAddress } from "ethers";
import { bridgeTerms, bridgeMessage, bridgeLane, requireFee, bridgeLinks } from "./bridge.ts";

test("CCIP bridge terms are integer units with a bounded amount and native fee", () => {
  assert.deepEqual(bridgeTerms("0.1", "0.02"), {amount:100000000000000000n,maxFee:20000000000000000n});
  for (const bad of ["0","1.000000000000000001","1e-7","-1","0.0000000000000000001"]) {
    assert.throws(() => bridgeTerms(bad,"0.02"));
    assert.throws(() => bridgeTerms("0.1",bad));
  }
  assert.doesNotThrow(() => requireFee(1n,1n));
  assert.throws(() => requireFee(2n,1n));
  assert.throws(() => requireFee(0n,1n));
});
test("message binds exact token-only transfer to the connected EVM account, funded with native test gas", () => {
  const receiver="0x0000000000000000000000000000000000000001";
  const message=bridgeMessage(receiver,7n);
  assert.equal(AbiCoder.defaultAbiCoder().decode(["address"],message[0])[0],receiver);
  assert.equal(message[1],"0x");
  assert.deepEqual(message[2],[[bridgeLane.token,7n]]);
  assert.equal(message[3],ZeroAddress);
  assert.equal(message[4],"0x");
  assert.throws(() => bridgeMessage(ZeroAddress,7n));
  assert.throws(() => bridgeMessage(receiver,0n));
});
test("bridge status links require a valid transaction hash", () => {
  const hash="0x"+"a".repeat(64);
  assert.equal(bridgeLinks(hash).source,"https://testnet.bscscan.com/tx/"+hash);
  assert.equal(bridgeLinks(hash).status,"https://ccip.chain.link/tx/"+hash);
  assert.throws(()=>bridgeLinks("javascript:alert(1)"));
});
