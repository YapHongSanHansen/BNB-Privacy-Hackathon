import {test} from "node:test";
import assert from "node:assert/strict";
import {priceFeed} from "./prices.mjs";
for(const plan of ["demo","pro"])test("CoinGecko "+plan+" sends only fixed market ids and authenticates via header",async()=>{
  let now=900,calls=0;
  const key="unit-test-placeholder";
  const get=priceFeed(()=>({key,plan}),async(url,options)=>{
    calls++;
    assert.equal(url.pathname,"/api/v3/simple/price");
    assert.equal(url.searchParams.get("vs_currencies"),"usd");
    assert.equal(url.searchParams.get("include_last_updated_at"),"true");
    assert.equal(url.host,plan==="demo"?"api.coingecko.com":"pro-api.coingecko.com");
    assert.equal(url.searchParams.get("ids"),"usd-coin,binancecoin,solana,ethereum,nvidia-ondo-tokenized-stock,pax-gold");
    assert.equal(url.href.includes(key),false);
    assert.equal(options.headers["x-cg-"+plan+"-api-key"],key);
    assert.equal(options.redirect,"error");
    return Response.json({ethereum:{usd:1000,last_updated_at:610},solana:{usd:3,last_updated_at:1},unlisted:{usd:30,last_updated_at:899}});
  },()=>now);
  const [one,two]=await Promise.all([get(),get()]);
  assert.equal(one.status,200);assert.deepEqual(one,two);assert.equal(calls,1);
  assert.deepEqual(Object.keys(one.rates),["ethereum"]);
  assert.ok(!JSON.stringify(one).includes(key));
  now+=11;assert.equal((await get()).status,503);assert.equal(calls,1);
  now+=60;await get();assert.equal(calls,2);
});
for(const [code,plan] of [[10010,"pro"],[10011,"demo"]])test("CoinGecko "+code+" points to the right server plan without disclosing the response",async()=>{
  const get=priceFeed(()=>({key:"unit-test-placeholder",plan:plan==="demo"?"pro":"demo"}),
    async()=>Response.json({status:{error_code:code,error_message:"untrusted detail"}},{status:401}));
  const result=await get();
  assert.equal(result.status,503);
  assert.ok(result.error.includes("COINGECKO_PLAN="+plan));
  assert.ok(!result.error.includes("untrusted detail"));
});
test("price service fails closed without echoing secret or upstream body",async()=>{
  const get=priceFeed(()=>({key:"fake-key-value",plan:"demo"}), async()=>new Response("fake-key-value",{status:400}));
  assert.equal((await get()).status,503);
  assert.ok(!JSON.stringify(await get()).includes("fake-key-value"));
  let sent=false;
  const protect=priceFeed(()=>({key:"0x"+"aa".repeat(32),plan:"pro"}),async()=>{sent=true});
  assert.equal((await protect()).status,503);
  assert.equal(sent,false);
});
