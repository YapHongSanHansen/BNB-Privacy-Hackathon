import { test } from "node:test";
import assert from "node:assert/strict";
import { getAddress, type Provider } from "ethers";
import { dexTerms, dexMinimum, dexAssets, inspectDex } from "./dex.ts";
import { UNDERLYING } from "./payment.ts";

test("only the six-decimal output is wrapper-compatible",()=>{
  const native=dexTerms(0,1,"0.001","50");
  assert.equal(native.amount,10n**15n);
  assert.deepEqual(native.path,[dexAssets[0].address,UNDERLYING]);
  assert.equal(dexTerms(1,2,"0.000001","0").amount,1n);
  for(const i of [2,3]){
    const t=dexTerms(i,1,"1","300");
    assert.equal(t.amount,10n**18n);
    assert.deepEqual(t.path,[dexAssets[i].address,...native.path]);
  }
  for(const asset of dexAssets){
    assert.equal(asset.address,getAddress(asset.address));
    if(asset.pair)assert.equal(asset.pair,getAddress(asset.pair));
    assert.doesNotMatch(asset.name,/nvda/i);
  }
});
test("invalid routes, precision and slippage fail closed",()=>{
  for(const [i,j] of [[0,0],[1,1],[1,0],[4,1],[0,4]])assert.throws(()=>dexTerms(i,j,"1","50"));
  for(const raw of ["0","-1","1e3","0.0000001",""])assert.throws(()=>dexTerms(1,2,raw,"50"));
  for(const slip of ["301","-1","1.2",""])assert.throws(()=>dexTerms(0,1,"1",slip));
});
test("minimum rounds up to keep losses within the chosen limit",()=>{
  assert.equal(dexMinimum(437436n,50n),435249n);
  assert.equal(dexMinimum(1n,300n),1n);
  assert.equal(dexMinimum(10000n,0n),10000n);
  assert.throws(()=>dexMinimum(0n,0n));
  assert.throws(()=>dexMinimum(1n,301n));
});
test("wrong networks and stale blocks stop before contract calls",async()=>{
  const t=dexTerms(0,1,"1","50");
  const mock=(chainId:bigint)=>({getNetwork:async()=>({chainId}),getBlock:async()=>({timestamp:1})}) as unknown as Provider;
  await assert.rejects(inspectDex(mock(56n),t),/97/);
  await assert.rejects(inspectDex(mock(97n),t),/Stale/);
});
