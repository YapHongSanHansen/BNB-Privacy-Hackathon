import {Contract,Interface,formatUnits,type InterfaceAbi,type JsonRpcProvider} from "ethers";
import {matchRuntime} from "./runtime.ts";

type Artifact=Parameters<typeof matchRuntime>[1]&{abi:InterfaceAbi};
declare const V2_VAULT:Artifact,V2_EXCHANGE:Artifact,V2_TOKEN:Artifact;
declare const DEMO_RECEIPTS:{owner:string;vault:string;recipient:string;token:string;exchange:string;hashes:string[]};
const amount=(n:bigint)=>formatUnits(n,6).replace(/\.0$/,"");
const explorer="https://testnet.bscscan.com/";
const short=(a:string)=>a.slice(0,8)+"…"+a.slice(-6);
const names=["USDC","BNB","SOL","ETH","NVDA"];
export function initProof(root:HTMLElement,rpc:JsonRpcProvider){
  const {vault,owner,recipient,token,exchange,hashes}=DEMO_RECEIPTS;
  root.innerHTML=`
    <div class="line title"><h1>Did the payment arrive?</h1><span class="label">BSC testnet</span></div>
    <p class="pitch">Two requests from the same portfolio. Check the recipient’s token transfers and the vault’s decision without connecting a wallet.</p>
    <div class="summary">
      <div><span>Portfolio</span><strong><a href="${explorer}address/${vault}" rel="noopener" target="_blank">${short(vault)} ↗</a></strong></div>
      <div><span>Recipient</span><strong><a href="${explorer}address/${recipient}" rel="noopener" target="_blank">${short(recipient)} ↗</a></strong></div>
      <div><span>Budget &amp; minimum</span><strong>Encrypted</strong></div>
    </div>
    <div class="columns">${hashes.map((hash,i)=>`<article>
      <div class="line"><h2>Payment ${i+1}</h2><span class="label">vUSDC</span></div>
      <button class="primary" type="button">Check receipt on BSC</button>
      <div class="proofResult" role="status">Ready to verify</div>
      <a href="${explorer}tx/${hash}" target="_blank" rel="noopener">View transaction ↗</a>
    </article>`).join("")}</div>
    <article class="publicHoldings">
      <div class="line"><h2>Portfolio today</h2><button id="checkHoldings">Read live balances</button></div>
      <div id="holdingEvidence" role="status">Check the current portfolio, personal shares and protected ETH.</div>
    </article>
    <footer>These portfolio payments use public test tokens. The sender’s limits are encrypted with Zama. Anyone can see the outcome, addresses and transferred amounts. A confirmed transaction can still pay zero.</footer>`;
  const stable=new Interface(V2_TOKEN.abi);
  const v=new Contract(vault,V2_VAULT.abi,rpc);
  const check=root.querySelector<HTMLButtonElement>("#checkHoldings")!;
  const report=root.querySelector<HTMLElement>("#holdingEvidence")!;
  check.onclick=async()=>{
    check.disabled=true;
    report.textContent="Reading the portfolio at one BSC block…";
    try{
      const blockTag=await rpc.getBlockNumber();
      const [chain,code,who,balances,shares,protectedEth,total]=await Promise.all([
        rpc.getNetwork(),rpc.getCode(vault,blockTag),v.owner({blockTag}),v.balances({blockTag}),v.shares({blockTag}),
        v.protectedAssets(3,{blockTag}),v.portfolioValue({blockTag})]);
      if(chain.chainId!==97n || !matchRuntime(code,V2_VAULT) || who!==owner ||
        balances.reduce((a:bigint,b:bigint)=>a+b,0n)!==total)throw Error();
      report.innerHTML=`<div class="assetGrid">${names.map((label,j)=>`<div><span>${label}${j===3 && protectedEth?" · Protected":""}</span><strong>${amount(balances[j])}</strong></div>`).join("")}</div>
        <div class="line"><b>${amount(total)} test units</b><b>${amount(shares)} personal shares</b></div>
        <p>Public balances at block ${blockTag}. Only the owner can decrypt the remaining budget.</p>`;
    }catch{report.textContent="Portfolio read failed. Retry the BSC testnet connection.";}
    finally{check.disabled=false;}
  };
  root.querySelectorAll<HTMLButtonElement>(".columns button").forEach((button,i)=>{
    const output=button.nextElementSibling as HTMLElement;
    button.onclick=async()=>{
      output.textContent="Checking the vault and transfer logs…";
      button.disabled=true;
      try{
        const [network,receipt,code,exCode,tokenCode,who,market,stableAddress]=await Promise.all([
          rpc.getNetwork(),rpc.getTransactionReceipt(hashes[i]),rpc.getCode(vault),rpc.getCode(exchange),
          rpc.getCode(token),v.owner(),v.exchange(),v.token(0)]);
        if(network.chainId!==97n || !receipt || receipt.status!==1 || receipt.from!==owner ||
           receipt.to!==vault || who!==owner || market!==exchange || stableAddress!==token ||
           !matchRuntime(code,V2_VAULT) || !matchRuntime(exCode,V2_EXCHANGE) || !matchRuntime(tokenCode,V2_TOKEN))
          throw Error();
        const events=receipt.logs.filter(l=>l.address===vault).map(l=>v.interface.parseLog(l)).filter(e=>e?.name==="PaymentFinalized");
        const e=events[0]?.args;
        if(events.length!==1 || !e || e.recipient!==recipient || ![2n,3n].includes(e.status))throw Error();
        const r=await v.requestInfo(e.id);
        const paid=e.status===2n;
        const transfers=receipt.logs.filter(l=>l.address===token).map(l=>stable.parseLog(l))
          .filter(t=>t?.name==="Transfer" && t.args.to===recipient && [exchange,vault].includes(t.args.from));
        const received=transfers.reduce((n,t)=>n+BigInt(t!.args.value),0n);
        if(r.recipient!==recipient || r.status!==e.status || received!==e.received ||
           (paid ? received!==r.amount || r.debit!==e.debit || r.legs.reduce((a:bigint,b:bigint)=>a+b,0n)!==r.debit
             : received!==0n || e.debit!==0n))throw Error();
        const rows=[["Requested",amount(r.amount)+" vUSDC"],["Recipient received",amount(received)+" vUSDC"]];
        if(paid){
          rows.push(["Conversion fee",amount(BigInt(r.debit)-BigInt(r.amount))+" units"]);
          for(const [j,symbol] of names.entries())if(r.legs[j])rows.push([symbol+" test value",amount(r.legs[j])+" units"]);
        }else rows.push(["Token transfers",String(transfers.length)]);
        rows.push(["Portfolio debit",amount(e.debit)+" units"]);
        output.innerHTML=`<h2 class="${paid?"good":"bad"}">${paid?"Settled":"Declined"} · ${amount(received)} vUSDC received</h2>
          ${rows.map(([label,value])=>`<div class="line"><span>${label}</span><b>${value}</b></div>`).join("")}
          <p>Verified against BSC block ${receipt.blockNumber}</p>`;
        button.textContent="Verify again";
      }catch{
        output.textContent="Unable to verify this receipt. Check the BSC testnet connection or inspect the transaction.";
      }finally{button.disabled=false;}
    };
  });
}
