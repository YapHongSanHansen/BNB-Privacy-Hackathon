import { BrowserProvider, Contract, Interface, formatUnits, getAddress, keccak256, parseUnits, type Eip1193Provider } from "ethers";

import { TOKEN, UNDERLYING } from "./payment.ts";
export const router="0xD99D1c33F9fC3444f8101754aBC46c52416550D1";
const factory="0x6725F303b657a9451d8BA641348b6761A6CC7a17";
const wrapped="0xae13d989daC2f0dEbFf460aC112a837C89BAa7cd";
export const dexAssets=[
  {name:"tBNB",address:wrapped,decimals:18,hash:"0xb7d84205eaaf83ce7b3940c6beaad6d22790255e34a9a2b486aa8cdfff118fe6",pair:""},
  {name:"USDCMock",address:"0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC",decimals:6,hash:"0x30c5c5fee30da7c6725cffb2af65daaa880f21c0cb60d62ad7d8e34ad714ae45",pair:"0x728eA9E857F4504daBfF9d97c0b831D9635CB43D"},
  {name:"USDC (18)",address:getAddress("0x64544969ed7ebf5f083679233325356ebe738930"),decimals:18,hash:"0xc2e17a604b47ac98bba21e12ee9996397b8ad123b8dddfc374a53119d4b70eb8",pair:"0xBBbEA32C9f6400d36ABA0804F907bd860BA8a96f"},
  {name:"BUSD",address:getAddress("0x78867bbeef44f2326bf8ddd1941a4439382ef2a7"),decimals:18,hash:"0xd48ad9c1cc12fea3926b743c2c46bc6e7bcc7848eb5a8207bd9c4a65bbce53fe",pair:"0x85EcDcdd01EbE0BfD0Aba74B81Ca6d7F4A53582b"}
];
const erc=new Interface(["function decimals() view returns(uint8)","function balanceOf(address) view returns(uint256)",
  "function allowance(address,address) view returns(uint256)","function approve(address,uint256) returns(bool)",
  "event Transfer(address indexed from,address indexed to,uint256 amount)"]);
const abi=["function factory() view returns(address)","function WETH() view returns(address)",
  "function getAmountsOut(uint256,address[]) view returns(uint256[])",
  "function swapExactETHForTokens(uint256,address[],address,uint256) payable returns(uint256[])",
  "function swapExactTokensForTokens(uint256,uint256,address[],address,uint256) returns(uint256[])"];
export function dexTerms(i:number,j:number,raw:string,bps:string){
  const a=dexAssets[i],b=dexAssets[j];
  if(!a||!b||!j||i===j) throw Error("Select two different assets.");
  if(!/^\d{1,16}(\.\d{1,18})?$/.test(raw)||(raw.split(".")[1]?.length??0)>a.decimals)throw Error("Check input precision.");
  const amount=parseUnits(raw,a.decimals);
  if(!amount||!/^\d{1,3}$/.test(bps)||Number(bps)>300)throw Error("Enter a positive amount and 0–300 basis points.");
  return {a,b,amount,slip:BigInt(bps),path:i?[a.address,wrapped,b.address]:[wrapped,b.address]};
}
export function dexMinimum(out:bigint,slip:bigint){
  const min=(out*(10000n-slip)+9999n)/10000n;
  if(min<=0n||slip<0n||slip>300n)throw Error("Invalid output or slippage.");
  return min;
}
export async function inspectDex(p:import("ethers").Provider,t:ReturnType<typeof dexTerms>){
  if((await p.getNetwork()).chainId!==97n)throw Error("Select BSC testnet (97).");
  const block=await p.getBlock("latest");
  if(!block || Math.abs(Date.now()/1000-block.timestamp)>60) throw Error("Stale chain data.");
  const tag={blockTag:block.number};
  if(t.b.address===UNDERLYING){
    const wrapper=new Contract(TOKEN,["function underlying() view returns(address)","function rate() view returns(uint256)"],p);
    const [underlying,rate]=await Promise.all([wrapper.underlying(tag),wrapper.rate(tag)]);
    if(underlying!==UNDERLYING||rate!==1n)throw Error("Unexpected confidential wrapper.");
  }
  const r=new Contract(router,abi,p),f=new Contract(factory,["function getPair(address,address) view returns(address)"],p);
  async function pin(address:string,hash:string){
    if(keccak256(await p.getCode(address,block!.number))!==hash)throw Error("Contract verification failed.");
  }
  const pools:string[]=[];
  await Promise.all([
    pin(router,"0x89c56da835bced0ca70200b1628ccc5c2af177e22d2471f5637977419b1681a1"),
    pin(factory,"0x36c7ba456c3a96dd2533d77851ff273705972236486ce2421495e55633d5522a"),
    ...[...new Set([dexAssets[0],t.a,t.b])].map(async asset=>{
      await pin(asset.address,asset.hash);
      if(await new Contract(asset.address,erc,p).decimals(tag)!==BigInt(asset.decimals))throw Error("Token precision mismatch.");
      if(!asset.pair)return;
      if(await f.getPair(wrapped,asset.address,tag)!==asset.pair)throw Error("Unexpected pool.");
      const pair=new Contract(asset.pair,["function token0() view returns(address)","function getReserves() view returns(uint112,uint112,uint32)"],p);
      const [reserves,first]=await Promise.all([pair.getReserves(tag),pair.token0(tag)]);
      if(!reserves[0]||!reserves[1])throw Error("Empty pool.");
      const k=first===wrapped?0:1;
      pools.push(formatUnits(reserves[k],18)+" WBNB / "+formatUnits(reserves[1-k],asset.decimals)+" "+asset.name);
    })
  ]);
  if(await r.factory(tag)!==factory||await r.WETH(tag)!==wrapped)throw Error("Unexpected router.");
  const amounts:bigint[]=await r.getAmountsOut(t.amount,t.path,tag);
  if(amounts.length!==t.path.length||amounts[0]!==t.amount||amounts.some(n=>n<=0n))throw Error("No route.");
  return {out:amounts.at(-1)!,pools,deadline:block.timestamp+180,block:block.number};
}

export function initDex(root:HTMLElement){
  root.classList.add("dex");
  root.innerHTML=`<h3>PancakeSwap V2 · BSC testnet</h3>
    <p>Public wallet swap. USDCMock can be wrapped separately for confidential payments. These test pools have arbitrary prices and limited liquidity. No portfolio rules apply.</p>
    <p>Only USDCMock works with Private payments → Approve and wrap. Enter the amount received there. The swap and wrapping amounts are public.</p>
    <p>NVDAon · Watch only. No verified chain 97 token or quote. Transfer eligibility is unconfirmed. Portfolio permissions apply only to the mock stock.</p>
    <fieldset><label>Spend<select></select></label><label>Receive in your wallet<select></select></label>
    <label>Exact input<input value="0.001" inputmode="decimal"></label><label>Slippage in basis points (100 = 1%)<input value="50" inputmode="numeric"></label>
    <button type="button">Check route</button><button type="button" disabled>Approve exact input</button><button type="button" disabled>Swap in wallet</button></fieldset>
    <p data-terms></p><p role="status"></p><a hidden target="_blank" rel="noopener noreferrer">View transaction on BscScan</a>`;
  const [from,to]=root.querySelectorAll("select"),[qty,bps]=root.querySelectorAll("input");
  dexAssets.forEach((a,i)=>{from.add(new Option(a.name,String(i)));if(i)to.add(new Option(a.name,String(i)));});
  const [check,approve,swap]=root.querySelectorAll("button"),fields=root.querySelector("fieldset")!;
  const terms=root.querySelector("[data-terms]")!,status=root.querySelector("[role]")!,link=root.querySelector("a")!;
  let quote:{key:string,wallet:string,min:bigint,deadline:number}|undefined;
  const invalidate=()=>{quote=undefined;approve.disabled=swap.disabled=true;terms.textContent="";};
  fields.oninput=()=>{invalidate();status.textContent="";};
  async function run(action:"check"|"approve"|"swap"){
    if(fields.disabled)return;
    fields.disabled=true;
    if(action==="check"){invalidate();link.hidden=true;}
    try{
      status.textContent="Checking contracts and pool balances…";
      const injected=(window as Window & {ethereum?:Eip1193Provider}).ethereum;
      if(!injected)throw Error("Connect a browser wallet on chain 97.");
      const p=new BrowserProvider(injected,97,{cacheTimeout:-1});
      const t=dexTerms(+from.value,+to.value,qty.value.trim(),bps.value.trim());
      const key=[...t.path,t.amount,t.slip].join("/");
      const {out,pools,deadline}=await inspectDex(p,t);
      const signer=await p.getSigner(),wallet=await signer.getAddress();
      const native=t.a===dexAssets[0];
      const input=new Contract(t.a.address,erc,signer),output=new Contract(t.b.address,erc,p);
      const [balance,allowance,before]=await Promise.all([native?p.getBalance(wallet):input.balanceOf(wallet),
        native?t.amount:input.allowance(wallet,router),output.balanceOf(wallet)]);
      const fmt=(n:bigint)=>formatUnits(n,t.b.decimals)+" "+t.b.name;
      if(action==="check"){
        const min=dexMinimum(out,t.slip);
        quote={key,wallet,min,deadline};
        terms.textContent=["Estimated "+fmt(out)+" · Minimum "+fmt(min),
          "Wallet "+wallet+" · Available "+formatUnits(balance,t.a.decimals)+" "+t.a.name,
          "Router "+router,"Path "+t.path.join(" → "),...pools,
          "Expires "+new Date(deadline*1000).toLocaleTimeString()].join("\n");
        approve.disabled=native||allowance===t.amount||balance<t.amount;
        swap.disabled=balance<t.amount||allowance!==t.amount;
        status.textContent=balance<t.amount?"Insufficient input balance.":swap.disabled?"Approve this amount, then check the route again.":"Review the minimum and keep tBNB for gas.";
        return;
      }
      const q=quote;
      if(!q||q.key!==key||q.wallet!==wallet||Date.now()>=q.deadline*1000||out<q.min||balance<t.amount)throw Error("Quote changed or expired. Check route again.");
      const r=new Contract(router,abi,signer);
      if(BigInt(String(await injected.request({method:"eth_chainId"})))!==97n)throw Error("Select BSC testnet.");
      const args=[q.min,t.path,wallet,q.deadline];
      const approving=action==="approve";
      if(approving?native||allowance===t.amount:allowance!==t.amount)throw Error("Allowance changed. Check route again.");
      status.textContent="Review the transaction in your wallet.";
      if(!approving){
        if(native)await r.swapExactETHForTokens.staticCall(...args,{value:t.amount});
        else await r.swapExactTokensForTokens.staticCall(t.amount,...args);
        if(Date.now()>=q.deadline*1000)throw Error("Quote expired. Check route again.");
      }
      const tx=approving?await input.approve(router,t.amount):native?
        await r.swapExactETHForTokens(...args,{value:t.amount}):await r.swapExactTokensForTokens(t.amount,...args);
      invalidate();
      link.href="https://testnet.bscscan.com/tx/"+tx.hash;
      link.hidden=false;
      status.textContent="Submitted. Check this transaction before retrying.";
      const receipt=await tx.wait(1,120000);
      if(receipt?.status!==1)throw Error("Check transaction status before retrying.");
      if(approving){
        if(await input.allowance(wallet,router)!==t.amount)throw Error("Approval unverified.");
        status.textContent="Approval confirmed. Check the route again before swapping.";
        return;
      }
      let received=0n,spent=0n;
      for(const log of receipt.logs){
        if(log.address!==t.b.address&&log.address!==t.a.address)continue;
        const e=erc.parseLog(log);
        if(e?.name!=="Transfer")continue;
        if(log.address===t.b.address&&e.args.from===t.b.pair&&e.args.to===wallet)received+=e.args.amount;
        if(log.address===t.a.address&&e.args.from===wallet&&e.args.to===t.a.pair)spent+=e.args.amount;
      }
      const tag={blockTag:receipt.blockNumber};
      if(received<q.min||BigInt(await output.balanceOf(wallet,tag))-BigInt(before)!==received||
        (native?tx.value!==t.amount:spent!==t.amount||BigInt(balance)-BigInt(await input.balanceOf(wallet,tag))!==spent))
        throw Error("Transaction mined. Balance changes need reconciliation before retrying.");
      status.textContent="Verified wallet receipt · "+fmt(received)+" · Spent "+formatUnits(t.amount,t.a.decimals)+" "+t.a.name+" plus gas.";
    }catch(e){
      invalidate();
      status.textContent=(e as {code?:string}).code==="ACTION_REJECTED"?"Wallet cancelled.":(e instanceof Error?e.message.split(" (")[0].slice(0,135):"Route unavailable.")+" Check any submitted transaction before retrying.";
    }finally{fields.disabled=false;}
  }
  check.onclick=()=>void run("check");
  approve.onclick=()=>void run("approve");
  swap.onclick=()=>void run("swap");
}

