import { formatUnits, parseUnits } from "ethers";
import { defaultOrder, estimateFunding, markets, validRate, type Inventory, type Rates } from "../../packages/core/src/market.ts";
import { amount6 } from "./payment.ts";

const get=(id:string)=>document.getElementById(id)!;
const field=(id:string)=>get(id) as HTMLInputElement;
const formatted=(n:bigint)=>formatUnits(n,6);
function add(parent:HTMLElement,tag:string,text:string,css="") {
  const el=document.createElement(tag);
  el.textContent=text;
  el.className=css;
  parent.append(el);
  return el;
}
export function initPlanner() {
  let rates:Rates={}, loading=false, feed="", issue="";
  const panel=get("planner"),output=get("estimate"),status=get("marketStatus"),toggle=get("marketToggle");
  const order=get("fundingOrder") as HTMLSelectElement;
  const choices=defaultOrder.flatMap(a=>defaultOrder.filter(b=>a!==b).map(b=>[a,b,defaultOrder.find(c=>c!==a&&c!==b)!]));
  choices.forEach((item,i)=>order.add(new Option(item.map(id=>markets.find(a=>a.id===id)!.symbol).join(" → "),String(i))));
  const rows=markets.map(asset=>{
    const row=add(get("prices"),"div","","marketRow");
    const label=add(row,"div","");
    add(label,"strong",asset.symbol);
    const price=add(label,"span","—","marketPrice");
    if(asset.kind==="watch"){
      const info=add(row,"div",asset.symbol==="NVDAon"?"Ondo · tokenized NVIDIA":"PAX Gold · tokenized gold","watch");
      add(info,"span","Price only · no settlement route");
    } else {
      const input=document.createElement("input");
      input.id="qty-"+asset.symbol;
      input.placeholder="0.00";
      input.inputMode="decimal";
      input.autocomplete="off";
      input.setAttribute("aria-label","Available "+asset.symbol);
      row.append(input);
      if(asset.kind==="convert"){
        const protect=add(row,"label","","protect");
        const check=document.createElement("input");
        check.type="checkbox";
        check.id="keep-"+asset.symbol;
        check.checked=asset.symbol==="ETH";
        check.setAttribute("aria-label","Protect "+asset.symbol);
        protect.append(check,"Keep");
      }else add(row,"small","Direct");
    }
    return {asset,price};
  });
  function render(){
    const now=Math.floor(Date.now()/1000);
    let oldest=now,count=0;
    for(const {price,asset} of rows){
      const rate=rates[asset.id];
      if(!rate || !validRate(rate,now)){
        price.textContent=loading?"…":"Unavailable";
        price.removeAttribute("title");
        continue;
      }
      count++;
      oldest=Math.min(oldest,rate.updated);
      price.textContent="$"+Number(rate.usd).toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:asset.kind==="direct"?6:4});
      price.title="USD per token · "+new Date(rate.updated*1000).toLocaleString();
    }
    status.textContent=loading?"Checking CoinGecko…":issue||("CoinGecko "+feed+" · "+count+"/"+markets.length+" recent prices · "+(now-oldest)+"s oldest");
    status.className=(issue || !loading && count<markets.length)?"bad":"";
    output.replaceChildren();
    if(loading||issue||!count){add(output,"strong",loading?"Checking prices…":"Refresh to get current estimates.");return;}
    if(!field("amount").value.trim()){add(output,"strong","Enter a payment amount above.");return;}
    try{
      const amount=amount6(field("amount").value.trim());
      const inventory:Inventory={};
      for(const a of markets){
        if(a.kind==="watch")continue;
        const protect=a.kind==="convert" && field("keep-"+a.symbol).checked;
        const raw=field("qty-"+a.symbol).value.trim()||"0";
        if(!protect && !new RegExp("^\\d{1,16}(\\.\\d{1,"+a.digits+"})?$").test(raw))throw Error("Check the available "+a.symbol+" units.");
        inventory[a.id]={units:protect?0n:parseUnits(raw,a.digits),protected:protect};
      }
      const cap=field("budget").value.trim();
      const plan=estimateFunding(amount,inventory,rates,now,cap?amount6(cap,true):undefined,choices[order.selectedIndex]);
      const heading=plan.overBudget?"Over budget":plan.missing?"Insufficient eligible funds":plan.shortfall?"Estimated mix · swaps required":"Covered by entered USDC";
      add(output,"strong",heading,plan.missing||plan.overBudget?"bad":"");
      for(const leg of plan.legs){
        const row=add(output,"div","","leg");
        add(row,"span",formatUnits(leg.units,leg.digits)+" "+leg.symbol);
        add(row,"b",formatted(leg.value)+" USDC");
      }
      add(output,"p","Estimated fee "+formatted(plan.fee)+" · Total "+formatted(plan.total)+" USDC");
      if(plan.missing) add(output,"p","Still needed "+formatted(plan.missing)+" USDC.");
      if(cap && !plan.overBudget && !plan.missing) add(output,"p","Budget left "+formatted(amount6(cap,true)-plan.total)+" USDC.");
    }catch(e){add(output,"span",e instanceof Error?e.message:"Check your amounts.","bad");}
  }
  async function refresh(){
    if(loading)return;
    loading=true;issue="";rates={};render();
    try{
      const res=await fetch("/api/prices",{cache:"no-store",credentials:"omit",referrerPolicy:"no-referrer"});
      const payload=await res.json();
      if(!res.ok || !payload?.rates)issue=payload?.error||"Prices unavailable.";
      else {rates=payload.rates;feed=payload.source==="pro"?"Pro":payload.source==="demo"?"Demo":"Public";}
    }catch{issue="Prices unavailable. Check the Vaultide price server.";}
    finally{loading=false;render();}
  }
  toggle.onclick=()=>{
    panel.hidden=!panel.hidden;
    toggle.setAttribute("aria-expanded",String(!panel.hidden));
    toggle.querySelector("span")!.textContent=panel.hidden?"↓":"↑";
    if(!panel.hidden){void refresh(); panel.scrollIntoView({block:"start",behavior:"smooth"});}
  };
  get("refreshPrices").onclick=()=>void refresh();
  panel.addEventListener("input",render);
  field("amount").addEventListener("input",()=>{if(!panel.hidden)render();});
  setInterval(()=>{if(!panel.hidden && !get("send").hidden)render();},5000);
}
