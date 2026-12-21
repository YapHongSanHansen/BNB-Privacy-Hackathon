import {test} from "node:test";
import assert from "node:assert/strict";
import {estimateFunding, validRate, type Rates, type Inventory} from "../src/market.ts";

const now=100000;
const rates:Rates={"usd-coin":{usd:"1",updated:now},binancecoin:{usd:"300",updated:now},solana:{usd:"100",updated:now},ethereum:{usd:"3000",updated:now}};
const inventory:Inventory={
  "usd-coin":{units:100_000000n,protected:false},
  binancecoin:{units:500000000000000000n,protected:false},
  solana:{units:5500000000n,protected:false},
  ethereum:{units:1000000000000000000n,protected:true},
  "nvidia-ondo-tokenized-stock":{units:1000000000000000000n,protected:false}
};
test("estimate uses decimals, computes 50 bps only on the shortfall and respects order",()=>{
  const plan=estimateFunding(350_000000n,inventory,rates,now,400_000000n);
  assert.equal(plan.total,351_250000n);
  assert.equal(plan.fee,1_250000n);
  assert.deepEqual(plan.legs.map(l=>l.units),[100_000000n,500000000000000000n,1012500000n]);
  assert.equal(plan.missing,0n);
  assert.equal(plan.overBudget,false);
  assert.equal(estimateFunding(350_000000n,inventory,rates,now,350_000000n).overBudget,true);
  assert.deepEqual(estimateFunding(350_000000n,inventory,rates,now,undefined,["solana","ethereum","binancecoin"]).legs.map(l=>l.symbol),["USDC","SOL"]);
  assert.throws(()=>estimateFunding(1n,inventory,rates,now,undefined,["solana","solana","ethereum"]));
});
test("protected holdings, unavailable rates and tokenized asset prices cannot fund a conversion",()=>{
  const staleRates={...rates,solana:{usd:"100",updated:now-300},"nvidia-ondo-tokenized-stock":{usd:"400",updated:now}};
  assert.equal(estimateFunding(350_000000n,inventory,staleRates,now).missing,101_250000n);
  assert.throws(()=>estimateFunding(350_000000n,inventory,{},now));
  assert.equal(estimateFunding(10_000000n,inventory,{},now).fee,0n);
  assert.equal(validRate({usd:"0",updated:now},now),false);
  assert.equal(validRate({usd:"1.00",updated:now+60},now),false);
});
test("USDC is priced independently and input units round up",()=>{
  const ratio={...rates,"usd-coin":{usd:"0.99",updated:now},solana:{usd:"7",updated:now}};
  const res=estimateFunding(1_000000n,{solana:inventory.solana},ratio,now);
  const units=res.legs[0].units;
  assert.ok(units*700n>=1005000n*99n*1000n);
  assert.ok((units-1n)*700n<1005000n*99n*1000n);
});
