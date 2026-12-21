import { discover, dryRequest, verifyPreview } from "./preview.ts";

const api="https://1click.chaindefuser.com/v0/";
let cache, pending, nextQuote=0;
async function tokens(){
  if(cache?.until>Date.now()) return cache.assets;
  pending ??= fetch(api+"tokens",{redirect:"error",signal:AbortSignal.timeout(9000)})
    .then(async r=>{
      if(!r.ok) throw Error();
      const assets=discover(await r.json());
      cache={assets,until:Date.now()+60000};
      return assets;
    }).finally(()=>{pending=undefined});
  return pending;
}

export async function nearHandler(req,res,token=process.env.NEAR_1CLICK_JWT){
  const send=(code,body)=>res.writeHead(code,{"Content-Type":"application/json",
    "Cache-Control":"no-store","Cross-Origin-Resource-Policy":"same-origin"}).end(JSON.stringify(body));
  try {
    if(req.url==="/api/near/tokens" && req.method==="GET") return send(200,await tokens());
    if(req.url!=="/api/near/quote" || req.method!=="POST" ||
      req.headers["content-type"]!=="application/json" ||
      (req.headers.origin && new URL(req.headers.origin).host!==req.headers.host))
      return send(400,{error:"Unsupported request."});
    let raw="";
    req.setEncoding("utf8");
    for await(const part of req){
      raw+=part;
      if(raw.length>1024) return send(413,{error:"Request too large."});
    }
    const {from,to,input}=JSON.parse(raw);
    const body=dryRequest(await tokens(),from,to,input,Date.now());
    const jwt=token?.trim();
    if(!jwt) return send(503,{error:"Confidential quotes require a server-side NEAR_1CLICK_JWT."});
    if(Date.now()<nextQuote) return send(429,{error:"Wait two seconds before refreshing."});
    nextQuote=Date.now()+2000;
    const r=await fetch(api+"quote",{method:"POST",redirect:"error",signal:AbortSignal.timeout(12000),
      headers:{"Content-Type":"application/json",Authorization:"Bearer "+jwt},body:JSON.stringify(body)});
    if(!r.ok) throw Error();
    return send(200,verifyPreview(body,await r.json(),Date.now()));
  } catch {
    return send(503,{error:"NEAR preview unavailable. Check route, authentication and amount."});
  }
}
