export type Asset = { assetId:string, blockchain:string, symbol:string, decimals:number };
const chains = new Set(["eth","base","arb","bsc","pol","op"]);
export function discover(rows: Asset[]) {
  const assets = rows.filter(t=>t && chains.has(t.blockchain)
    && typeof t.assetId==="string" && /^nep141:[a-z0-9._:-]{1,128}$/.test(t.assetId)
    && typeof t.symbol==="string" && /^[a-zA-Z0-9._+-]{1,24}$/.test(t.symbol)
    && Number.isInteger(t.decimals) && t.decimals>=0 && t.decimals<=24)
    .map(({assetId,blockchain,symbol,decimals})=>({assetId,blockchain,symbol,decimals}));
  if(new Set(assets.map(t=>t.assetId)).size!==assets.length ||
     new Set(assets.map(t=>t.blockchain)).size<2) throw Error("Invalid asset list");
  return assets;
}

export function dryRequest(assets:Asset[], from:string, to:string, input:string, now:number) {
  const a=assets.find(t=>t.assetId===from), b=assets.find(t=>t.assetId===to);
  if(!a || !b || a.blockchain===b.blockchain || typeof input!=="string" ||
    !/^\d{1,16}(\.\d{1,24})?$/.test(input)) throw Error("Choose different chains and a valid amount.");
  const [whole,part=""]=input.split(".");
  const amount=BigInt(whole+part.padEnd(a.decimals,"0"));
  if(!amount || part.length>a.decimals) throw Error("Check amount and token precision.");
  return {dry:true, confidentiality:"basic", swapType:"EXACT_INPUT", slippageTolerance:100,
    originAsset:from,destinationAsset:to, amount:String(amount), depositType:"ORIGIN_CHAIN",
    recipientType:"DESTINATION_CHAIN", refundType:"ORIGIN_CHAIN",
    recipient:"0x"+"2".repeat(40),refundTo:"0x"+"1".repeat(40),
    deadline:new Date(now+600000).toISOString()};
}

type Reply = { timestamp:string, quoteRequest:Record<string,unknown>, quote:Record<string,string> };
export function verifyPreview(req:ReturnType<typeof dryRequest>, result:Reply, now:number) {
  const {quote:q,quoteRequest:echo,timestamp}=result;
  const until=Math.min(Date.parse(timestamp)+30000,Date.parse(req.deadline),
    q.deadline===undefined?Infinity:Date.parse(q.deadline));
  const units=(s:string)=>typeof s==="string" && /^(0|[1-9]\d{0,77})$/.test(s);
  if(!Object.entries(req).every(([key,value])=>echo[key]===value)
    || !Number.isFinite(until) || until<=now || Date.parse(timestamp)>now+5000
    || "depositAddress" in q || q.amountIn!==req.amount || !units(q.amountOut)
    || !units(q.minAmountOut) || !BigInt(q.minAmountOut)
    || BigInt(q.minAmountOut)>BigInt(q.amountOut)
    || BigInt(q.minAmountOut)<BigInt(q.amountOut)*99n/100n
    || !units(q.withdrawFee) || !units(q.refundFee)) throw Error("Invalid or expired preview");
  return {until,out:q.amountOut,min:q.minAmountOut,withdraw:q.withdrawFee,refund:q.refundFee};
}
