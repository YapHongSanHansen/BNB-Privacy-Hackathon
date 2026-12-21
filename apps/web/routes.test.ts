import test from "node:test";
import assert from "node:assert/strict";
import { discover,dryRequest,verifyPreview } from "../../integrations/near/preview.ts";

const assets=discover(["eth","base"].map(blockchain=>({
  blockchain,assetId:"nep141:"+blockchain+".near",symbol:"USDC",decimals:6
})));
const now=Date.now(), [a,b]=assets.map(t=>t.assetId);
const req=dryRequest(assets,a,b,"350",now);
const quote={amountIn:"350000000",amountOut:"349891911",minAmountOut:"346392991",
  withdrawFee:"2400",refundFee:"300000"};
const reply={timestamp:new Date(now).toISOString(),quoteRequest:req,quote};
test("NEAR preview requires supported distinct chains and exact units",()=>{
  assert.equal(req.amount,"350000000");
  assert.equal(req.dry,true);
  assert.equal(req.confidentiality,"basic");
  for(const amount of ["0","-1","1e3","1.0000001"]) assert.throws(()=>dryRequest(assets,a,b,amount,now));
  for(const to of [a,"unknown"]) assert.throws(()=>dryRequest(assets,a,to,"350",now));
  assert.throws(()=>discover([...assets,...assets]));
});
test("NEAR preview rejects changed terms, actionable deposits, low output and stale quotes",()=>{
  assert.equal(verifyPreview(req,reply,now).min,quote.minAmountOut);
  assert.throws(()=>verifyPreview(req,reply,now+30000));
  for(const edit of [{dry:false},{confidentiality:"public"},{destinationAsset:a}])
    assert.throws(()=>verifyPreview(req,{...reply,quoteRequest:{...req,...edit}},now));
  const edits:Record<string,string>[]=[{depositAddress:"address"},{minAmountOut:"1"},{amountIn:"100"},{refundFee:"-1"}]; for(const edit of edits)
    assert.throws(()=>verifyPreview(req,{...reply,quote:{...quote,...edit}},now));
});
