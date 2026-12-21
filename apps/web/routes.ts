import { formatUnits } from "ethers";
import { discover, dryRequest, type Asset } from "../../integrations/near/preview.ts";

export function initRoutes(root:HTMLElement){
  root.classList.add("nearRoutes");
  root.innerHTML=`<h1>Cross-chain preview</h1>
    <p>NEAR 1Click · Mainnet only · Basic confidentiality</p>
    <p>Preview sends the selected assets and amount to 1Click with placeholder addresses.
    No vault funds move. Public deposits and payouts could reveal amounts and timing.</p>
    <button type="button">Load supported EVM assets</button>
    <fieldset hidden>
      <label>From<select></select></label>
      <label>To<select></select></label>
      <label>Exact input<input inputmode="decimal" value="350" maxlength="41"></label>
      <button type="button">Preview at 1% slippage</button>
    </fieldset>
    <p role="status"></p>`;
  const [load,preview]=root.querySelectorAll("button");
  const [from,to]=root.querySelectorAll("select");
  const fields=root.querySelector("fieldset")!, amount=root.querySelector("input")!;
  const status=root.querySelector<HTMLElement>('[role="status"]')!;
  let assets:Asset[]=[], timer:ReturnType<typeof setTimeout>;
  fields.oninput=()=>{clearTimeout(timer);status.textContent="";};
  load.onclick=async()=>{
    clearTimeout(timer);
    fields.hidden=true;
    load.disabled=true;
    status.textContent="Checking available assets…";
    try {
      const r=await fetch("/api/near/tokens",{cache:"no-store",credentials:"omit"});
      if(!r.ok) throw Error();
      assets=discover(await r.json()).sort((a,b)=>a.symbol.localeCompare(b.symbol));
      for(const select of [from,to]){
        select.replaceChildren(...assets.map(a=>new Option(
          a.symbol+" · "+a.blockchain+" · "+a.assetId,a.assetId)));
        const chain=select===from?"eth":"base";
        const preferred=assets.find(a=>a.symbol==="USDC" && a.blockchain===chain);
        if(preferred) select.value=preferred.assetId;
      }
      fields.hidden=false;
      status.textContent="Route availability depends on the quote.";
    } catch {status.textContent="Could not verify supported assets. Try again.";}
    finally {load.disabled=false;}
  };
  preview.onclick=async()=>{
    clearTimeout(timer);
    const body={from:from.value,to:to.value,input:amount.value.trim()};
    try { dryRequest(assets,body.from,body.to,body.input,Date.now()); }
    catch(e){status.textContent=(e as Error).message;return;}
    const a=assets.find(t=>t.assetId===body.from)!, b=assets.find(t=>t.assetId===body.to)!;
    fields.disabled=load.disabled=true;
    status.textContent="Checking confidential route…";
    try {
      const r=await fetch("/api/near/quote",{method:"POST",headers:{"Content-Type":"application/json"},
        credentials:"omit",body:JSON.stringify(body)});
      const q=await r.json();
      if(!r.ok){status.textContent=q.error||"Route unavailable.";return;}
      const remaining=q.until-Date.now();
      if(!(remaining>0 && remaining<=35000)) throw Error();
      const fmt=(n:string,t=b)=>formatUnits(n,t.decimals)+" "+t.symbol;
      status.textContent=[
        "Estimated output "+fmt(q.out)+" · Minimum "+fmt(q.min),
        "Withdrawal fee "+fmt(q.withdraw)+" · Potential refund fee "+fmt(q.refund,a),
        "Preview expires at "+new Date(q.until).toLocaleTimeString()+" · No transfer"
      ].join("\n");
      timer=setTimeout(()=>{status.textContent="Preview expired. Request a fresh estimate.";},remaining);
    } catch {status.textContent="No current preview available.";}
    finally {fields.disabled=load.disabled=false;}
  };
}
