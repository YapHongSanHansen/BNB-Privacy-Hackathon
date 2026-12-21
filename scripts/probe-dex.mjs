import { JsonRpcProvider, Contract } from "ethers";
import { inspectDex, dexTerms, dexMinimum, router } from "../apps/web/dex.ts";
import { readFileSync } from "node:fs";

const rpc = new JsonRpcProvider("https://bsc-testnet-dataseed.bnbchain.org", undefined, {batchMaxCount:1});
const {owner} = JSON.parse(readFileSync(new URL("../deployments/portfolio-testnet.json",import.meta.url),"utf8").replace(/^\uFEFF/,""));
const dex = new Contract(router,["function swapExactETHForTokens(uint256,address[],address,uint256) payable returns(uint256[])"],rpc);
try {
  for(const i of [0,2,3]){
    const t = dexTerms(i,1,"0.001","50");
    const q = await inspectDex(rpc,t);
    console.log(t.a.name,q);
    if(i===0){
      const result = await dex.swapExactETHForTokens.staticCall(dexMinimum(q.out,t.slip),t.path,owner,q.deadline,
        {from:owner,value:t.amount,blockTag:q.block});
      if(result.at(-1)!==q.out)throw Error("Unexpected simulated output");
      console.log("eth_call simulation only",result);
    }
  }
} finally { rpc.destroy(); }
