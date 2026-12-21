import {matchRuntime} from "./runtime.ts";
import { Contract, ContractFactory, ZeroHash, isHexString, formatUnits, getAddress, hexlify, randomBytes,
  type BrowserProvider, type JsonRpcSigner, type TransactionResponse, type InterfaceAbi } from "ethers";
import type { ZamaSDK } from "@zama-fhe/sdk";
import { amount6 } from "./payment.ts";

type Artifact={abi:InterfaceAbi;bytecode:string;runtime:string;immutables:Record<string,{start:number;length:number}[]>};
declare const TESTNET_DEMO:{owner:string;portfolio:string};
declare const V2_VAULT:Artifact, V2_EXCHANGE:Artifact, V2_TOKEN:Artifact;
type Address=`0x${string}`;
type Session={wallet:Address;provider:BrowserProvider;signer:JsonRpcSigner;sdk:ZamaSDK};
const labels=["USDC","BNB","SOL","ETH","NVDA"];
const indices=labels.map((_,i)=>i);
const show=(units:bigint)=>formatUnits(units,6);
const short=(id:string)=>id.slice(0,7)+"…"+id.slice(-5);
const now=()=>Math.floor(Date.now()/1000);
const statuses=["Unknown","Pending","Settled","Declined","Expired or cancelled"];

export function initPortfolio(root:HTMLElement,session:()=>Session) {
  root.innerHTML=`
  <div class="line title"><h1>Personal portfolio</h1><span class="label">BSC testnet</span></div>
  <p class="pitch">Pay one person from several assets. Zama encrypts the budget and minimum balance. Token movements, payment amounts, asset rules and the decision are public.</p>
  <div class="summary"><div><span>Total test value</span><strong id="pvValue">—</strong></div><div><span>Personal shares · pLP</span><strong id="pvShares">—</strong></div><div><span>Budget left</span><strong id="pvLeft">Locked</strong></div></div>
  <div class="ticket"><div id="pvStatus" role="status">Connect a test wallet to get started.</div><div id="pvLinks"></div></div>
  <div class="columns">
   <div class="stack">
    <article>
      <h2>1 · Connect a portfolio</h2>
      <p>Separate from the private USDC vault. These five public test tokens each represent $1 of asset value at a fixed rate. They cannot be redeemed for market assets.</p>
      <button id="pvMarket">Compare live CoinGecko prices</button>
      <p><a href="https://testnet.bscscan.com/address/${TESTNET_DEMO.portfolio}" target="_blank" rel="noopener noreferrer">View deployed portfolio ↗</a> · The demo owner can load this vault directly.</p>
      <div class="actions"><button id="pvDeploy">Deploy exchange &amp; vault</button><button id="pvSeed">Fund test example</button></div>
      <p>The example mints 2,000 test units across five holdings and 1,000 USDC of exchange liquidity. Deployment requires two wallet confirmations.</p>
      <label for="pvAddress">Existing portfolio address</label><input id="pvAddress" placeholder="0x…" autocomplete="off">
      <div class="actions"><button id="pvLoad">Load portfolio</button><button id="pvRefresh">Refresh balances</button></div>
      <p id="pvLoaded"></p>
      <details><summary>Deposit or withdraw test units</summary>
        <div class="split"><label>Asset<select id="pvAsset">${labels.map((s,i)=>'<option value="'+i+'">'+s+'</option>').join("")}</select></label><label>Units<input id="pvUnits" inputmode="decimal"></label></div>
        <div class="actions"><button id="pvMint">Mint to wallet</button><button id="pvDeposit">Approve &amp; deposit</button><button id="pvWithdraw">Withdraw</button></div>
        <p>Deposits mint nontransferable shares. Withdrawals and settled payments burn them. Withdrawals are owner-only and independent of payment limits.</p>
      </details>
    </article>
    <article>
      <h2>2 · Choose what to spend</h2>
      <p class="steps">USDC goes first. Protect an entire asset with Keep or enter the minimum units to leave untouched.</p>
      ${labels.map((s,i)=>`<div class="asset"><div><strong>${s}</strong><small id="pvBal${i}">—</small></div><label class="choice"><input id="pvKeep${i}" type="checkbox" ${i===3?"checked":""} aria-label="Keep ${s}">Keep</label><input id="pvFloor${i}" aria-label="${s} reserve" inputmode="decimal" placeholder="0"></div>`).join("")}
      <label for="pvOrder">Funding priority after USDC</label><select id="pvOrder"></select>
      <label class="choice"><input id="pvStock" type="checkbox">Allow the test NVIDIA token</label>
      <p id="pvRoute">Stock trades need permission, test eligibility and a current route. No real stock is traded.</p>
      <div class="actions"><button id="pvConfigure">Save rules</button></div>
      <details><summary>Test exchange controls</summary>
        <p>Only the exchange owner can change the test stock route.</p>
        <label class="choice"><input type="checkbox" id="pvEligible">Eligible to transfer</label>
        <label for="pvExpiry">Route lifetime in minutes</label><input id="pvExpiry" type="number" min="0" max="1440" value="15">
        <button id="pvSetRoute">Update test route</button>
      </details>
    </article>
   </div>
   <div class="stack">
    <article>
      <h2>3 · Private spending limits</h2>
      <p id="pvPeriod">Each payment counts toward the same budget, including conversion fees.</p>
      <div class="split"><label>Budget<input id="pvBudget" placeholder="400" inputmode="decimal" autocomplete="off"></label><label>Minimum left<input id="pvMin" placeholder="0" inputmode="decimal" autocomplete="off"></label></div>
      <label for="pvDays">Period</label><select id="pvDays"><option value="1">One day</option><option value="7">One week</option><option value="30">30 days</option></select>
      <div class="actions"><button id="pvPolicy">Encrypt &amp; start period</button><button id="pvRead">Decrypt limits</button></div>
      <p>A new budget can start only after expiry. The minimum applies to the whole portfolio.</p>
    </article>
    <article>
      <h2>4 · Pay from portfolio</h2>
      <label for="pvTo">Recipient wallet</label><input id="pvTo" autocomplete="off" placeholder="0x…">
      <div class="split"><label>Test USDC due<input id="pvDue" inputmode="decimal" placeholder="350"></label><label>Maximum debit<input id="pvCap" inputmode="decimal" placeholder="351.25"></label></div>
      <p>The exchange charges 0.5% on the converted shortfall. Check the asset breakdown before requesting a decision.</p>
      <div class="actions"><button id="pvPreview">Preview funding</button><button id="pvRequest">Request decision</button></div>
      <div id="pvBreakdown" class="ticket" hidden></div>
      <p id="pvPending">One request at a time. The vault stays locked until the decision is finalized, cancelled or expired.</p>
      <button id="pvFinish" class="primary">Verify decision &amp; settle</button>
      <div class="actions"><button id="pvCancel">Cancel pending request</button></div>
      <label for="pvId">Payment reference</label><input id="pvId" placeholder="0x…" autocomplete="off">
      <div class="actions"><button id="pvCheck">Check payment</button><button id="pvNew">New payment reference</button></div>
      <p>Keep the same reference after a timeout. Only create a new one for a separate payment.</p>
    </article>
    <article>
      <h2>Verify a portfolio receipt</h2>
      <p>Connect any BSC testnet wallet to inspect the finalization hash. Check the vault, token and recipient against your invoice.</p>
      <label for="pvHash">Finalization transaction hash</label>
      <input id="pvHash" autocomplete="off" placeholder="0x…">
      <button id="pvVerify">Verify token transfer</button>
      <p id="pvReceipt" role="status"></p>
    </article>
   </div>
  </div>`;
  const field=(id:string)=>root.querySelector<HTMLInputElement>("#pv"+id)!;
  const val=(id:string)=>field(id).value.trim();
  const set=(id:string,v:string)=>{field(id).textContent=v;};
  const status=(v:string)=>set("Status",v);
  function orders(list:number[],prefix:number[]=[]){
    if(!list.length)(field("Order") as unknown as HTMLSelectElement).add(new Option(prefix.map(i=>labels[i]).join(" → "),prefix.join("")));
    for(const n of list)orders(list.filter(i=>i!==n),[...prefix,n]);
  }
  orders([1,2,3,4]);
  let c:Contract|undefined,x:Contract|undefined,lastAccount="",busy=false;
  const storage=()=>"vaultide:portfolio:97:"+session().wallet;
  const vault=()=>{
    if(!c || getAddress(val("Address"))!==c.target)throw Error("Load the entered portfolio first.");
    return c;
  };
  const referenceKey=()=>storage()+":"+vault().target+":request";
  function clearLoaded(){
    c=x=undefined;
    set("Loaded","");set("Value","—");set("Shares","—");set("Left","Locked");
    for(const i of indices)set("Bal"+i,"—");
    for(const id of ["Pending","Period","Route","Links","Breakdown"])set(id,"");
    field("Id").value="";
  }
  field("Address").oninput=()=>{clearLoaded();status("Load the entered portfolio before continuing.");};
  function info(id:string) { const el=field("Breakdown"); el.hidden=false;el.textContent=id; }
  async function confirm(tx:TransactionResponse) {
    const a=document.createElement("a");
    a.href="https://testnet.bscscan.com/tx/"+tx.hash;a.target="_blank";a.rel="noopener noreferrer";
    a.textContent=short(tx.hash)+" ↗";field("Links").append(a);
    status("Awaiting testnet confirmation. Check the hash before retrying.");
    const receipt=await tx.wait(1,120000);
    if(receipt?.status!==1) throw Error("Check the transaction before retrying.");
    return receipt;
  }
  function on(id:string,work:(s:Session)=>Promise<void>) {
    field(id).onclick=async()=>{
      if(busy)return;
      const s=session();
      if(!s.wallet){status("Connect your BSC testnet wallet first.");return;}
      busy=true;field('Address').readOnly=true;
      const buttons=document.querySelectorAll<HTMLButtonElement>("#portfolio button:enabled,header button:enabled,.tools button:enabled");
      buttons.forEach(b=>b.disabled=true);
      try{
        status("Checking BSC testnet…");
        if((await s.provider.getNetwork()).chainId!==97n)throw Error("Select BSC testnet.");
        await work(s);
      }catch(e){
        const error=e as {code?:string;message?:string;shortMessage?:string};
        status(error.code==="ACTION_REJECTED"?"Wallet request cancelled.":(error.shortMessage||error.message||"Check the network and retry.").split(" (action=")[0].slice(0,165));
      }finally{field("Address").readOnly=false;buttons.forEach(b=>b.disabled=false);busy=false;}
    };
  }
  async function load(address:string,s:Session){
    clearLoaded();
    const addr=getAddress(address);
    if(!matchRuntime(await s.provider.getCode(addr),V2_VAULT))throw Error("Vault bytecode does not match this portfolio build.");
    const candidate=new Contract(addr,V2_VAULT.abi,s.signer);
    if(await candidate.owner()!==s.wallet)throw Error("Only the portfolio owner can manage it.");
    const exchange=await candidate.exchange();
    if(!matchRuntime(await s.provider.getCode(exchange),V2_EXCHANGE))throw Error("Unknown exchange code.");
    x=new Contract(exchange,V2_EXCHANGE.abi,s.signer);
    c=candidate;
    field("Address").value=addr;
    localStorage.setItem(storage(),addr);
    field("Id").value=localStorage.getItem(referenceKey())||"";
    set("Loaded","Connected to "+addr);
    await refresh();
    status("Portfolio connected.");
  }
  async function refresh(){
    const v=vault();
    const [holdings,shares,expiry,pending,stock,eligible,until]=await Promise.all([v.balances(),v.shares(),v.periodExpiry(),v.activeRequest(),v.stockPermitted(),x!.eligible(4),x!.routeExpiry(4)]);
    const order=[];
    for(const i of indices){
      const [keep,reserve,priority]=await Promise.all([v.protectedAssets(i),v.reserves(i),v.fundingOrder(i)]);
      field("Keep"+i).checked=keep;field("Floor"+i).value=show(reserve);
      set("Bal"+i,show(holdings[i])+" units");order.push(Number(priority));
    }
    field("Order").value=order.slice(1).join("");
    field("Stock").checked=stock;field("Eligible").checked=eligible;
    set("Route","Test stock · "+(stock?"permitted":"permission off")+" · "+(eligible?"eligible":"ineligible")+" · "+(Number(until)>now()?"route active":"no current route"));
    set("Value",show(holdings.reduce((a:bigint,b:bigint)=>a+b,0n)));
    set("Shares",show(shares));set("Left","Locked");
    set("Period",expiry>now()?"Active until "+new Date(Number(expiry)*1000).toLocaleString():"No active period. Set a fee-inclusive budget.");
    if(pending!==ZeroHash){
      field("Id").value=pending;
      const r=await v.requestInfo(pending);
      set("Pending","Pending "+show(r.amount)+" vUSDC to "+r.recipient+" until "+new Date(Number(r.deadline)*1000).toLocaleString());
    } else set("Pending","No pending request.");
  }
  on("Load",s=>load(val("Address"),s));
  on("Refresh",async()=>{await refresh();status("Portfolio refreshed.");});
  on("Deploy",async s=>{
    if(s.wallet===TESTNET_DEMO.owner)throw Error("The demo portfolio already exists. Load the saved address.");
    if(c || localStorage.getItem(storage()))throw Error("A portfolio is already saved for this wallet. Load it first.");
    const key=storage()+":exchange";
    let exchange=localStorage.getItem(key);
    if(!exchange){
      const instance=await new ContractFactory(V2_EXCHANGE.abi,V2_EXCHANGE.bytecode,s.signer).deploy();
      await confirm(instance.deploymentTransaction()!);
      exchange=await instance.getAddress();localStorage.setItem(key,exchange);
    }
    if(!matchRuntime(await s.provider.getCode(exchange),V2_EXCHANGE))throw Error("Unverified exchange.");
    const instance=await new ContractFactory(V2_VAULT.abi,V2_VAULT.bytecode,s.signer).deploy(exchange);
    await confirm(instance.deploymentTransaction()!);
    await load(await instance.getAddress(),s);
  });
  on("Seed",async()=>{await confirm(await vault().fundExample());await refresh();status("Test portfolio and exchange funded.");});
  on("Configure",async()=>{
    const order=[0,...val("Order").split("").map(Number)];
    await confirm(await vault().configureFunding(order,indices.map(i=>field("Keep"+i).checked),indices.map(i=>amount6(val("Floor"+i)||"0",true)),field("Stock").checked));
    await refresh();status("Funding rules saved.");
  });
  on("SetRoute",async()=>{
    vault();const minutes=Number(val("Expiry"));
    if(!Number.isInteger(minutes)||minutes<0||minutes>1440)throw Error("Choose a lifetime between 0 and 1440 minutes.");
    await confirm(await x!.setRoute(4,minutes?now()+minutes*60:0,field("Eligible").checked));await refresh();status("Stock route updated.");
  });
  for(const action of ["Mint","Deposit","Withdraw"])on(action,async s=>{
    const v=vault(),i=Number(val("Asset")),qty=amount6(val("Units"));
    const asset=await v.token(i);
    if(!matchRuntime(await s.provider.getCode(asset),V2_TOKEN))throw Error("Unknown test asset.");
    const t=new Contract(asset,V2_TOKEN.abi,s.signer);
    if(action==="Mint")await confirm(await t.mint(s.wallet,qty));
    if(action==="Withdraw")await confirm(await v.withdraw(i,qty));
    if(action==="Deposit"){
      if(await t.balanceOf(s.wallet)<qty)throw Error("Mint the test units to your wallet first.");
      await confirm(await t.approve(await v.getAddress(),qty));
      await confirm(await v.deposit(i,qty));
    }
    await refresh();status(action+" confirmed.");
  });
  on("Policy",async s=>{
    const v=vault();
    if(await v.periodExpiry()>now())throw Error("The current period is still active.");
    status("Encrypting the spending period with Zama…");
    const {encryptedValues,inputProof}=await s.sdk.encrypt({userAddress:s.wallet,contractAddress:await v.getAddress() as Address,values:[{type:"euint64",value:amount6(val("Budget"))},{type:"euint64",value:amount6(val("Min")||"0",true)}]});
    await confirm(await v.setPolicy(encryptedValues[0],encryptedValues[1],now()+Number(val("Days"))*86400,inputProof));
    field("Budget").value=field("Min").value="";
    await refresh();status("Encrypted budget and minimum saved.");
  });
  on("Read",async s=>{
    const v=vault(),contractAddress=await v.getAddress() as Address;
    const handles:Address[]=[await v.remainingBudget(),await v.minimumRemaining()];
    if(handles.includes(ZeroHash as Address))throw Error("Create a budget first.");
    const values=await s.sdk.decryption.decryptValues(handles.map(encryptedValue=>({encryptedValue,contractAddress})));
    const [left,floor]=handles.map(h=>values[h]);
    if(typeof left!=="bigint"||typeof floor!=="bigint")throw Error("Please retry decryption.");
    set("Left",show(left));status("Minimum portfolio value "+show(floor)+" · visible to you.");
  });
  async function quote(){
    const due=amount6(val("Due"));
    const [legs,debit,fundable]=await vault().previewPayment(due);
    const inputs=indices.filter(i=>legs[i]>0n).map(i=>show(legs[i])+" "+labels[i]).join(" + ");
    info((fundable?"Available before private checks":"Insufficient assets or liquidity")+" · "+(inputs||"No eligible legs")+" · fee "+show(debit-due)+" · total "+show(debit));
    return {due,debit,fundable};
  }
  on("Preview",async()=>{await quote();status("Based on saved rules. No funds moved.");});
  async function result(id:string){
    const r=await vault().requestInfo(id);
    status(statuses[Number(r.status)]+" · "+short(id)+(Number(r.status)===2?" · "+show(r.amount)+" vUSDC paid to "+r.recipient+" · total debit "+show(r.debit):""));
  }
  on("New",async()=>{
    if(await vault().activeRequest()!==ZeroHash)throw Error("Finish the pending payment first.");
    field("Id").value=hexlify(randomBytes(32));
    localStorage.setItem(referenceKey(),val("Id"));
    status("New reference ready for a separate payment.");
  });
  on("Request",async()=>{
    const v=vault(),recipient=getAddress(val("To")),max=amount6(val("Cap"));
    const {due,debit,fundable}=await quote();
    if(!fundable || debit>max)throw Error("The saved rules, liquidity or debit cap prevent this payment.");
    const deadline=Math.min(now()+900,Number(await v.periodExpiry())-1);
    if(deadline<=now())throw Error("Start a new budget period first.");
    const id=val("Id")||localStorage.getItem(referenceKey())||hexlify(randomBytes(32));
    if(!isHexString(id,32)||id===ZeroHash)throw Error("Use a valid 32-byte payment reference.");
    field("Id").value=id;
    if((await v.requestInfo(id)).status!==0n){await result(id);return;}
    localStorage.setItem(referenceKey(),id);
    await confirm(await v.requestPayment(id,recipient,due,max,deadline));
    await refresh();await result(id);
  });
  on("Finish",async s=>{
    const v=vault(),id=await v.activeRequest();
    if(id===ZeroHash)throw Error("No active payment to settle.");
    const r=await v.requestInfo(id);
    if(r.deadline<=now())throw Error("Request expired. Cancel to unlock the vault.");
    status("Retrieving the signed authorization decision. Retry this step if the relayer needs more time.");
    const {clearValues,decryptionProof}=await s.sdk.decryption.decryptPublicValues([r.authorized]);
    const approved=clearValues[r.authorized as Address];
    if(typeof approved!=="boolean")throw Error("No verified authorization yet.");
    const finalized=await confirm(await v.finalizePayment(id,approved,decryptionProof));
    field("Hash").value=finalized.hash;
    await refresh();await result(id);
  });
  on("Cancel",async()=>{
    const v=vault(),id=await v.activeRequest();
    if(id===ZeroHash)throw Error("No active payment.");
    await confirm(await v.cancelPayment(id));await refresh();status("Request cancelled. No funds transferred.");
  });
  on("Check",async()=>result(val("Id")));
  on("Verify",async s=>{
    const hash=val("Hash");
    set("Receipt","");
    if(!isHexString(hash,32))throw Error("Enter the 32-byte finalization hash.");
    const receipt=await s.provider.getTransactionReceipt(hash);
    if(!receipt || receipt.status!==1 || !receipt.to)throw Error("No confirmed transaction.");
    const address=receipt.to;
    if(!matchRuntime(await s.provider.getCode(address),V2_VAULT))throw Error("Unexpected portfolio vault.");
    const v=new Contract(address,V2_VAULT.abi,s.provider);
    const exchange=await v.exchange();
    if(!matchRuntime(await s.provider.getCode(exchange),V2_EXCHANGE))throw Error("Unknown portfolio exchange.");
    const event=receipt.logs.filter(l=>l.address===address).map(l=>v.interface.parseLog(l)).find(e=>e?.name==="PaymentFinalized");
    if(!event || event.args.status!==2n || !event.args.received)throw Error("No settled payment in this transaction.");
    const r=await v.requestInfo(event.args.id);
    const token=await v.token(0);
    if(receipt.from!==await v.owner() || r.status!==2n || r.amount!==event.args.received || r.recipient!==event.args.recipient ||
        !matchRuntime(await s.provider.getCode(token),V2_TOKEN))throw Error("Receipt details do not match.");
    const stable=new Contract(token,V2_TOKEN.abi,s.provider);
    const total=receipt.logs.filter(l=>l.address===token).map(l=>stable.interface.parseLog(l))
      .filter(e=>e?.name==="Transfer" && e.args.to===r.recipient && [address,exchange].includes(e.args.from))
      .reduce((sum,e)=>sum+BigInt(e!.args.value),0n);
    if(total!==r.amount)throw Error("Test token transfer mismatch.");
    set("Receipt","Verified "+show(total)+" vUSDC to "+r.recipient+" from "+address+". Token "+token+". Reference "+event.args.id+".");
    status("Recipient token transfers verified.");
  });
  return ()=>{
    const {wallet}=session();
    if(!wallet || lastAccount===wallet)return;
    clearLoaded();
    lastAccount=wallet;
    const demoOwner=wallet===TESTNET_DEMO.owner;
    field("Address").value=localStorage.getItem(storage())||(demoOwner?TESTNET_DEMO.portfolio:"");
    field("Deploy").hidden=demoOwner;
    status(val("Address")?"Load the saved portfolio for this wallet.":"Deploy a test portfolio or enter an existing address.");
  };
}
