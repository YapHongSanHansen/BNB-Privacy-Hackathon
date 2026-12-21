import {Contract,ZeroHash,getAddress,id,isHexString,type JsonRpcProvider,type InterfaceAbi} from "ethers";
import {bscTestnet} from "@zama-fhe/sdk/chains";
import {matchRuntime} from "./runtime.ts";
import {TOKEN} from "./payment.ts";

type Artifact=Parameters<typeof matchRuntime>[1]&{abi:InterfaceAbi};
declare const HIDDEN_ARTIFACT:Artifact,HIDDEN_TOKEN:Artifact,HIDDEN_EXCHANGE:Artifact;
declare const HIDDEN_DEMO:{first:string;second:string};
const short=(s:string)=>s.slice(0,8)+"…"+s.slice(-6);
const labels=["cUSDC","Test BNB","Test SOL","Test ETH","Test stock"];
const outsider="0x000000000000000000000000000000000000dEaD";
const transfer=id("ConfidentialTransfer(address,address,bytes32)");
const matrixRows=["This receipt","BNB sold","ETH holdings","Private reserve","Budget remaining","Personal shares"];

export function initPrivacy(root:HTMLElement,rpc:JsonRpcProvider){
  root.innerHTML=`
    <div class="privacyHero">
      <div class="line"><span>PUBLIC OBSERVER</span><span>BSC TESTNET · 97</span></div>
      <h1>What does a payment reveal?</h1>
      <p>Inspect one transaction without connecting a wallet. See which tokens were called and who has permission to decrypt each value.</p>
      <label for="hpPublicHash">Payment transaction hash</label>
      <input id="hpPublicHash" autocomplete="off" spellcheck="false" placeholder="0x…">
      <div class="proofControls"><button id="checkPrivacy">Inspect transaction</button><button id="sampleOne">Example 1</button><button id="sampleTwo">Example 2</button></div>
    </div>
    <div id="checkState" role="status">Six confidential transfers occur even when the recipient gets zero. Confirmation alone does not prove payment.</div>
    <div class="columns">
      <article><h2>Who can decrypt it?</h2>
        <table><thead><tr><th>Data</th><th>Owner</th><th>Payee</th><th>Public</th></tr></thead>
        <tbody>${matrixRows.map(label=>'<tr><td>'+label+'</td><td>—</td><td>—</td><td>—</td></tr>').join("")}</tbody></table>
        <p>These are sample checks of the current Zama access list. Public checks cover public decryption and one unrelated address. Private amounts stay encrypted.</p>
        <a id="publicTx" hidden target="_blank" rel="noopener noreferrer">Inspect on BscScan ↗</a>
      </article>
      <article><h2>Onchain transfer handles</h2>
        <div id="publicHandles"></div>
        <p>Each token emits an encrypted amount, including for a zero transfer. The same exchange and token addresses appear on every payment.</p>
      </article>
    </div>
    <footer>Anyone can still link repeated wallet addresses and inspect timing, gas, test token contracts and public wrapping. Use a separate wallet for each client when you want to reduce address reuse.</footer>`;
  const input=root.querySelector<HTMLInputElement>("#hpPublicHash")!;
  const run=root.querySelector<HTMLButtonElement>("#checkPrivacy")!;
  const state=root.querySelector<HTMLElement>("#checkState")!;
  const handles=root.querySelector<HTMLElement>("#publicHandles")!;
  const link=root.querySelector<HTMLAnchorElement>("#publicTx")!;
  const rows=root.querySelectorAll<HTMLTableRowElement>("tbody tr");
  for(const [key,hash] of [["sampleOne",HIDDEN_DEMO.first],["sampleTwo",HIDDEN_DEMO.second]]){
    const b=root.querySelector<HTMLButtonElement>("#"+key)!;
    b.hidden=!hash;
    b.onclick=()=>{input.value=hash;run.click();};
  }
  function reset(){
    rows.forEach(row=>Array.from(row.cells).slice(1).forEach(c=>{c.textContent="—";c.className="";}));
    state.textContent="Choose a transaction to inspect.";state.className="";link.hidden=true;
    handles.replaceChildren();
  }
  input.oninput=reset;
  run.onclick=async()=>{
    reset();
    const hash=input.value.trim();
    if(!isHexString(hash,32)){state.textContent="Enter a 32-byte payment hash.";return;}
    const controls=root.querySelectorAll<HTMLButtonElement|HTMLInputElement>("button,input");
    controls.forEach(c=>c.disabled=true);
    try{
      state.textContent="Checking the vault, exchange and five token contracts…";
      const [chain,receipt,blockTag]=await Promise.all([rpc.getNetwork(),rpc.getTransactionReceipt(hash),rpc.getBlockNumber()]);
      if(chain.chainId!==97n||!receipt?.to||receipt.status!==1)throw Error();
      const vault=receipt.to,at={blockTag};
      const verified=async (a:string,art:Artifact)=>{
        if(!matchRuntime(await rpc.getCode(a,blockTag),art))throw Error();
        return new Contract(a,art.abi,rpc);
      };
      const v=await verified(vault,HIDDEN_ARTIFACT);
      const [owner,exchange,...tokens]=await Promise.all([v.owner(at),v.exchange(at),...[0,1,2,3,4].map(i=>v.assets(i,at))]);
      if(owner!==receipt.from||tokens[0]!==TOKEN||new Set(tokens).size!==5)throw Error();
      const venue=await verified(exchange,HIDDEN_EXCHANGE);
      if(await venue.vault(at)!==vault)throw Error();
      await Promise.all(tokens.slice(1).map(a=>verified(a,HIDDEN_TOKEN)));
      const events=receipt.logs.filter(l=>l.address===vault).map(l=>v.interface.parseLog(l));
      if(events.length!==1||events[0]?.name!=="Payment")throw Error();
      const e=events[0].args;
      const saved=await v.receipts(e.id,at);
      if(saved.recipient!==e.recipient||saved.transferred!==e.transferred)throw Error();
      const transfers=receipt.logs.filter(l=>tokens.includes(l.address)&&l.topics[0]===transfer);
      const paths=[...tokens.slice(1).map((token,i)=>[token,vault,exchange,labels[i+1]]),
        [TOKEN,exchange,vault,"cUSDC · exchange"],[TOKEN,vault,e.recipient,"cUSDC · recipient"]];
      if(transfers.length!==paths.length)throw Error();
      const found=paths.map(([token,from,to,name])=>{
        const ls=transfers.filter(l=>l.address===token&&getAddress(l.topics[1].slice(-40))===from&&getAddress(l.topics[2].slice(-40))===to);
        if(ls.length!==1)throw Error();
        const h=ls[0].topics[3]??ls[0].data;
        if(!isHexString(h,32)||h===ZeroHash)throw Error();
        return [name,h];
      });
      state.textContent="Checking owner, recipient and public decryption permissions…";
      const acl=new Contract(bscTestnet.aclContractAddress,["function persistAllowed(bytes32,address) view returns(bool)","function isAllowedForDecryption(bytes32) view returns(bool)"],rpc);
      const list=await Promise.all([e.transferred,v.fundingLeg(e.id,1,at),v.balances(3,at),v.reserves(3,at),v.remainingBudget(at),v.shares(at)]);
      const rights=await Promise.all(list.map(async h=>{
        if(h===ZeroHash)throw Error();
        const [o,r,x,p]=await Promise.all([acl.persistAllowed(h,owner,at),acl.persistAllowed(h,e.recipient,at),acl.persistAllowed(h,outsider,at),acl.isAllowedForDecryption(h,at)]);
        return [o,r,x||p] as boolean[];
      }));
      const ok=rights.every(([o,p,x],i)=>o&&p===(i===0)&&!x);
      rows.forEach((row,i)=>rights[i].forEach((allowed,j)=>{
        const cell=row.cells[j+1];cell.textContent=allowed?"Yes":"No";cell.className=allowed?"access":"";
      }));
      for(const [name,h] of found){
        const div=document.createElement("div"),badge=document.createElement("code");
        div.className="line cipherRow";badge.textContent=short(h);badge.title=h;div.append(name,badge);handles.append(div);
      }
      link.href="https://testnet.bscscan.com/tx/"+hash;link.hidden=false;
      state.textContent=ok?"Block "+receipt.blockNumber+" · Six encrypted transfers. Both wallets can read this receipt. Public decryption is off.":"Unexpected permissions. Check the contract before using it.";
      state.className=ok?"good":"bad";
    }catch{state.textContent="Could not verify a confidential portfolio payment. Check the transaction hash and network.";state.className="bad";}
    finally{controls.forEach(c=>c.disabled=false);}
  };
}
