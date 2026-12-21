import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { markets, validRate } from "../packages/core/src/market.ts";

function config() {
  let env={};
  try { env=parseEnv(readFileSync(new URL("../.env",import.meta.url),"utf8")); }
  catch(e) { if(e.code!=="ENOENT") throw Error("Configuration unavailable"); }
  const key=(process.env.COINGECKO_API_KEY ?? env.COINGECKO_API_KEY ?? "").trim();
  const plan=(process.env.COINGECKO_PLAN ?? env.COINGECKO_PLAN ?? "demo").trim().toLowerCase();
  return {key,plan};
}

export function priceFeed(getConfig=config, request=fetch, clock=()=>Math.floor(Date.now()/1000)) {
  let cached, pending;
  async function query() {
    const {key,plan}=getConfig();
    if(!["demo","pro"].includes(plan) || (plan==="pro"&&!key) || (key && (!/^[A-Za-z0-9_-]{8,128}$/.test(key) || /^(0x)?[a-f0-9]{64}$/i.test(key))))
      return {status:503,error:"Check COINGECKO_PLAN and COINGECKO_API_KEY in the server configuration."};
    const host=plan==="pro" ? "pro-api.coingecko.com" : "api.coingecko.com";
    const url=new URL("https://"+host+"/api/v3/simple/price");
    url.searchParams.set("ids",markets.map(m=>m.id).join(","));
    url.searchParams.set("vs_currencies","usd");
    url.searchParams.set("include_last_updated_at","true");
    url.searchParams.set("precision","8");
    const headers=key?{["x-cg-"+plan+"-api-key"]:key}:{};
    const res=await request(url,{headers,redirect:"error",signal:AbortSignal.timeout(9000)});
    if(res.status===429)return {status:429,error:"CoinGecko rate limit reached. Try again in one minute."};
    if([400,401,403].includes(res.status)){
      // Keep the upstream error body private. Only translate documented plan errors.
      const detail=await res.json().catch(()=>null);
      const code=Number(detail?.status?.error_code ?? detail?.error_code);
      if(code===10010 || code===10011){
        const expected=code===10010?"pro":"demo";
        return {status:503,error:"CoinGecko "+code+" · This key requires COINGECKO_PLAN="+expected+" in the server .env."};
      }
      return {status:503,error:"CoinGecko declined this request. Check the server key and plan."};
    }
    if(!res.ok) throw Error("Unavailable");
    const body=await res.json();
    const rates={};
    const now=clock();
    for(const {id} of markets) {
      const data=body?.[id];
      if(typeof data?.usd!=="number") continue;
      const rate={usd:String(data.usd),updated:data.last_updated_at};
      if(validRate(rate,now))rates[id]=rate;
    }
    if(!Object.keys(rates).length)return {status:503,error:"No recent CoinGecko prices available."};
    return {status:200,rates,source:key?plan:"public",fetched:now};
  }
  return async ()=>{
    if(pending)return pending;
    if(cached && cached.until>clock()){
      if(!cached.value.rates)return cached.value;
      const rates=Object.fromEntries(Object.entries(cached.value.rates).filter(([,r])=>validRate(r,clock())));
      if(Object.keys(rates).length)return {...cached.value,rates};
      return {status:503,error:"Cached prices have expired. Refresh in one minute."};
    }
    pending=query().catch(()=>({status:502,error:"Price service unavailable. Please retry."})).then(value=>{
      cached={value,until:clock()+(value.status===200||value.status===429?60:10)};
      return value;
    }).finally(()=>{pending=undefined});
    return pending;
  };
}

export const prices=priceFeed();
if(import.meta.main) {
  const result=await prices();
  console.log(JSON.stringify(result,null,2));
  if(result.status!==200)process.exitCode=1;
}
