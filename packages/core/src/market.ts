// Market references only. These IDs never identify a spendable token contract.
export const markets = [
  { id:"usd-coin", symbol:"USDC", digits:6, kind:"direct" },
  { id:"binancecoin", symbol:"BNB", digits:18, kind:"convert" },
  { id:"solana", symbol:"SOL", digits:9, kind:"convert" },
  { id:"ethereum", symbol:"ETH", digits:18, kind:"convert" },
  { id:"nvidia-ondo-tokenized-stock", symbol:"NVDAon", digits:18, kind:"watch" },
  { id:"pax-gold", symbol:"PAXG", digits:18, kind:"watch" },
] as const;

export type Market = typeof markets[number];
export const defaultOrder = ["binancecoin","solana","ethereum"] as const;
export type Conversion = typeof defaultOrder[number];
export type Rates = Partial<Record<Market["id"], {usd:string; updated:number}>>;
export type Inventory = Partial<Record<Market["id"], {units:bigint; protected:boolean}>>;
export const maxAge = 300;

export function validRate(row: Rates[Market["id"]], now:number) {
  return !!row && typeof row.usd==="string" && /^\d{1,12}(\.\d{1,8})?$/.test(row.usd)
    && priceUnits(row.usd)>0n && Number.isSafeInteger(row.updated)
    && row.updated<=now+30 && now-row.updated<maxAge;
}
function priceUnits(raw:string) {
  const [whole,part=""]=raw.split(".");
  return BigInt(whole+part.padEnd(8,"0"));
}
const min=(a:bigint,b:bigint)=>a<b?a:b;
const ceil=(a:bigint,b:bigint)=>(a+b-1n)/b;

// Requested amount, fee, budget and output values are in millionths of USDC.
// Quantities are available inventory, already net of reserves and commitments.
export function estimateFunding(request:bigint, balances:Inventory, rates:Rates, now:number, budget?:bigint, order:readonly Conversion[]=defaultOrder) {
  if(order.length!==3 || !defaultOrder.every(id=>order.includes(id))) throw Error("Use every conversion asset once.");
  if(request<=0n || (budget!==undefined && budget<0n)) throw Error("Invalid amount or budget.");
  const direct=balances["usd-coin"];
  const available=direct && !direct.protected ? direct.units : 0n;
  if(available<0n) throw Error("Invalid USDC balance.");
  const used=min(available,request);
  const shortfall=request-used;
  const fee=(shortfall*50n+5000n)/10000n;
  let missing=shortfall+fee;
  const legs:{symbol:string;units:bigint;digits:number;value:bigint}[]=[];
  if(used) legs.push({symbol:"USDC",units:used,digits:6,value:used});
  const usd=rates["usd-coin"];
  if(missing>0n && !validRate(usd,now)) throw Error("A current USDC price is required for conversions.");
  for(const id of order){
    const asset=markets.find(m=>m.id===id)!;
    if(asset.kind!=="convert" || missing===0n) continue;
    const holding=balances[asset.id], rate=rates[asset.id];
    if(!holding || holding.protected || holding.units===0n) continue;
    if(holding.units<0n) throw Error("Invalid available units.");
    if(!rate || !validRate(rate,now)) continue;
    const denominator=priceUnits(usd!.usd)*10n**BigInt(asset.digits);
    const numerator=priceUnits(rate.usd)*1000000n;
    const value=min(missing,holding.units*numerator/denominator);
    if(!value) continue;
    legs.push({symbol:asset.symbol,digits:asset.digits,units:ceil(value*denominator,numerator),value});
    missing-=value;
  }
  return {legs,fee,missing,total:request+fee,shortfall,overBudget:budget!==undefined && request+fee>budget};
}
