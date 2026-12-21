import {Contract, ContractFactory, ZeroAddress, ZeroHash, formatUnits, getAddress, hexlify, randomBytes, isHexString, id as eventId, zeroPadValue,
  type BrowserProvider, type JsonRpcSigner, type InterfaceAbi, type TransactionResponse} from "ethers";
import type {ZamaSDK} from "@zama-fhe/sdk";
import {matchRuntime} from "./runtime.ts";
import {amount6, TOKEN, UNDERLYING, parseInvoice, invoiceFragment, matchInvoice, type Invoice} from "./payment.ts";

type Address = `0x${string}`;
type Session = {wallet:Address; provider:BrowserProvider; signer:JsonRpcSigner; sdk:ZamaSDK};
type Artifact = {abi:InterfaceAbi; bytecode:string; runtime:string; immutables:Record<string,{start:number;length:number}[]>};
declare const HIDDEN_ARTIFACT:Artifact;
declare const HIDDEN_EXCHANGE:Artifact;
declare const HIDDEN_TOKEN:Artifact;
declare const HIDDEN_DEMO:{vault:string;owner:string;exchange:string;first:string;second:string};

const assets=["cUSDC","Test BNB","Test SOL","Test ETH","Test stock"];
const symbols=["$","B","S","E","N"];
const indices=[0,1,2,3,4];
function orders(rest:number[]):number[][] {
  return rest.length ? rest.flatMap(n=>orders(rest.filter(i=>i!==n)).map(tail=>[n,...tail])) : [[]];
}
const units=(n:bigint)=>formatUnits(n,6);
const short=(s:string)=>s.slice(0,8)+"…"+s.slice(-6);
const randomId=()=>hexlify(randomBytes(32));

export function initHidden(root:HTMLElement,session:()=>Session){
  root.classList.add("hidden-pay");
  root.innerHTML=`
  <div class="hp-intro"><div><span class="hp-kicker">PRIVATE PAYMENTS · BSC TESTNET</span><h1>Pay privately.<br>Keep your portfolio yours.</h1><p>Send confidential USDC using the assets in your personal vault. Your recipient can verify what arrived.</p></div><div class="hp-mark" aria-hidden="true"><span>V</span></div></div>
  <nav class="hp-nav" aria-label="Payment actions">${["Send","Request","My assets","Receipt"].map((label,i)=>`<button data-hp-tab="${i}" ${i===0?'aria-current="page"':''}>${label}</button>`).join("")}</nav>
  <button id="hpLock" hidden>Lock private view</button>
  <div class="hp-status" role="status" aria-live="polite" id="hpStatus">Connect your testnet wallet to get started.</div>
  <div class="hp-panels">
  <section data-hp-panel="0" class="hp-grid">
    <article>
      <h2>Send a payment</h2><p>Enter an amount or open a payment request.</p>
      <label for="hpDue">You send</label><div class="hp-amount"><input id="hpDue" inputmode="decimal" placeholder="0.00"><b>cUSDC</b></div>
      <label for="hpRecipient">Recipient wallet</label><input id="hpRecipient" autocomplete="off" spellcheck="false" placeholder="0x…">
      <details><summary>Use a payment request</summary><label for="hpPaste">Request link</label><input id="hpPaste" placeholder="Paste the shared link"><button id="hpImport">Open request</button></details>
      <p id="hpReference"></p>
      <button class="primary" id="hpPay">Encrypt &amp; send <span>→</span></button>
      <div class="hp-actions"><button id="hpCheck">Check this payment</button><button id="hpNew">New payment</button></div>
      <pre id="hpOutcome" class="hp-result" hidden></pre>
      <div id="hpSendLink"></div>
    </article>
    <article class="hp-surface">
      <span class="hp-kicker">YOUR VAULT</span><h2 id="hpSendVault">Connect a vault</h2><p>Your balances and remaining budget stay locked until you decrypt them.</p>
      <div class="hp-private"><span>Portfolio value</span><strong id="hpSendValue">◆◆◆◆</strong><span>Private budget</span><strong id="hpSendBudget">◆◆◆◆</strong></div>
      <button data-hp-tab="2">Manage my assets →</button>
      <div class="hp-rule"><b>Funding</b><p>USDC first, then eligible test assets. Protected assets and minimum reserves are respected. The fixed test exchange charges a fee on converted value.</p></div>
    </article>
  </section>
  <section data-hp-panel="1" class="hp-grid" hidden>
    <article><h2>Request payment</h2><p>Share a confidential USDC invoice with your client. Use a fresh, separate receiving wallet per client to reduce public address linkage. Reusing an address can link your payments.</p><button id="hpSwitch">Choose another receiving account</button><label for="hpRequestAmount">Amount due</label><div class="hp-amount"><input id="hpRequestAmount" inputmode="decimal" placeholder="350.00"><b>cUSDC</b></div><button id="hpRequest" class="primary">Create request</button><div id="hpRequestBox" hidden><label for="hpLink">Share this payment link</label><input id="hpLink" readonly><button id="hpCopy">Copy payment link</button><p>Anyone with this link can view its amount and address. Share it privately.</p><button data-hp-tab="3">Verify a receipt →</button></div></article>
    <article class="hp-surface"><h2>How it works</h2><ol class="hp-step"><li>Create and share your invoice.</li><li>Your client pays from their personal vault.</li><li>Paste their confirmed transaction hash in Receipt, then decrypt the actual amount received.</li></ol><p>Only the sender and recipient have access to the payment receipt. Your client's holdings and budget remain private.</p></article>
  </section>
  <section data-hp-panel="2" hidden>
    <article class="hp-overview"><div><span class="hp-kicker">PERSONAL PORTFOLIO</span><strong id="hpValue">Locked</strong><small id="hpVaultState">Load or create a personal vault</small></div><div><span>Remaining budget</span><strong id="hpLeft">Locked</strong><span>Personal shares</span><b id="hpShares">Locked</b></div><button id="hpRead">Decrypt holdings</button></article>
    <div class="hp-grid hp-assets-grid"><article><h2>Vault setup</h2><label for="hpAddress">Your vault address</label><input id="hpAddress" autocomplete="off" placeholder="0x…"><div class="hp-actions"><button id="hpLoad">Load vault</button><button id="hpDeploy">Create personal vault</button></div><p>Use a funded BSC testnet wallet. The exchange uses five distinct confidential test tokens at fixed demo rates.</p>
    <details open><summary>Fund your vault</summary><p>Enter test values to deposit. Funding wraps a fixed 3000 test USDC publicly. The vault receives a private portion up to 1000 USDC. The rest supplies its test exchange.</p>${assets.map((s,i)=>`<label>${s}<input inputmode="decimal" id="hpDeposit${i}" value="${[100,150,550,800,400][i]}"></label>`).join("")}<button id="hpFund">Fund test assets</button></details></article>
    <article><h2>My holdings</h2><div class="hp-holdings">${assets.map((s,i)=>`<div class="hp-asset"><span class="hp-icon">${symbols[i]}</span><div><b>${s}</b><small id="hpBalance${i}">Locked</small><small id="hpToken${i}"></small></div><label class="hp-keep"><input id="hpKeep${i}" type="checkbox" ${i===3?'checked':''}> Protect</label></div>`).join("")}</div>
    <details><summary>Private minimum reserves</summary>${assets.map((s,i)=>`<label>${s}<input id="hpReserve${i}" inputmode="decimal" value="0"></label>`).join("")}</details>
    <details open><summary>Budget &amp; protection</summary><label for="hpOrder">Funding order after cUSDC</label><select id="hpOrder">${orders(indices.slice(1)).map(order=>`<option value="${order.join(",")}">${order.map(i=>assets[i].replace("Test ","")).join(" → ")}</option>`).join("")}</select><p>Order and stock permission are public. Protection uses encrypted reserves.</p><label for="hpBudget">Budget for the next period</label><input id="hpBudget" value="400" inputmode="decimal"><label for="hpDays">Period</label><select id="hpDays"><option value="1">1 day</option><option value="7">7 days</option><option value="30">30 days</option></select><label class="hp-choice"><input id="hpStock" type="checkbox">Allow test stock conversion</label><button id="hpPolicy" class="primary">Encrypt &amp; save policy</button><p id="hpPeriod"></p></details>
    <details><summary>Withdraw test assets</summary><label for="hpWithdrawAsset">Asset</label><select id="hpWithdrawAsset">${assets.map((s,i)=>`<option value="${i}">${s}</option>`).join("")}</select><label for="hpWithdrawAmount">Amount</label><input id="hpWithdrawAmount" inputmode="decimal"><button id="hpWithdraw">Encrypt &amp; withdraw</button></details>
    </article></div>
  </section>
  <section data-hp-panel="3" class="hp-grid" hidden>
    <article><h2>Verify a receipt</h2><p>Use the confirmed payment transaction to verify the actual transfer.</p><label for="hpHash">Transaction hash</label><input id="hpHash" autocomplete="off" placeholder="0x…"><div id="hpDemo" class="hp-actions" hidden><button id="hpFirst">Check reference 1</button><button id="hpSecond">Check reference 2</button></div><details><summary>Match a payment request</summary><label for="hpReceiptLink">Original request link</label><input id="hpReceiptLink" placeholder="Paste request link"></details><button id="hpVerify" class="primary">Decrypt &amp; verify receipt</button><pre id="hpReceipt" class="hp-result" hidden></pre></article>
    <article class="hp-surface"><h2>Know what arrived</h2><p>A confirmed transaction can still represent a declined payment. This check reads the verified vault and actual encrypted token transfer.</p><div class="hp-rule"><b>Recipient</b><p>Decrypts only the received amount.</p></div><div class="hp-rule"><b>Sender</b><p>Decrypts the received amount, funding breakdown and fee.</p></div><div class="hp-rule"><b>Public</b><p>Addresses, timing, ciphertext handles and visible funding activity are onchain.</p></div></article>
  </section>
  </div>
  <p class="hp-note">Testnet assets have no monetary value. Fixed-rate test exchange. Payment amounts and portfolio state are encrypted, while addresses and transaction timing remain public. Funding activity may reveal initial values.</p>`;

  const field=(id:string)=>root.querySelector<HTMLInputElement>("#hp"+id)!;
  const val=(id:string)=>field(id).value.trim();
  const set=(id:string,value:string)=>{field(id).textContent=value;};
  const status=(message:string)=>set("Status",message);
  const box=(id:string,message:string)=>{set(id,message);field(id).hidden=!message;};
  root.querySelectorAll("input").forEach(input=>input.autocomplete="off");
  let loaded:Contract|undefined;
  let wallet="", busy=false, privateRead=false, request:Invoice|undefined, issued:Invoice|undefined, id=randomId();
  const selectTab=(index:string)=>{root.querySelectorAll<HTMLElement>("[data-hp-panel]").forEach(p=>p.hidden=p.dataset.hpPanel!==index);root.querySelectorAll<HTMLButtonElement>(".hp-nav button").forEach(b=>b.dataset.hpTab===index?b.setAttribute("aria-current","page"):b.removeAttribute("aria-current"));};
  root.querySelectorAll<HTMLButtonElement>("[data-hp-tab]").forEach(b=>b.onclick=()=>selectTab(b.dataset.hpTab!));
  const storage=()=> "vaultide:hidden:97:"+session().wallet;
  const vault=()=>{if(!loaded||getAddress(val("Address"))!==loaded.target)throw Error("Load or create your personal vault under My assets first.");return loaded;};
  const lock=()=>{privateRead=false;
    for(const key of ["Value","Left","Shares",...indices.map(i=>"Balance"+i)])set(key,"Locked");
    for(const key of ["SendValue","SendBudget"])set(key,"◆◆◆◆");
    for(const i of indices){field("Reserve"+i).value="0";field("Keep"+i).checked=false;}
    for(const key of ["Receipt","Outcome"])box(key,"");
    field("Lock").hidden=true;
  };
  field("Lock").onclick=()=>{lock();location.reload();};
  for(const key of ["Hash","ReceiptLink"])field(key).oninput=()=>box("Receipt","");
  for(const key of ["Due","Recipient"])field(key).oninput=()=>box("Outcome","");
  function showRef(){set("Reference","Payment reference "+short(id));}
  function importRequest(link:string){
    request=parseInvoice(link.includes("#")?link.slice(link.indexOf("#")):link);
    box("Outcome","");box("SendLink","");
    id=request.id; field("Due").value=units(request.amount);field("Recipient").value=request.recipient;showRef();
    status("Request loaded. Confirm the recipient and amount with your client."); selectTab("0");
  }
  field("Import").onclick=()=>{try{importRequest(val("Paste"));field("Paste").value="";}catch{status("Invalid request link.");}};
  if(location.hash.startsWith("#request")){try{importRequest(location.hash);}catch{status("Invalid payment request.");}history.replaceState(null,"",location.pathname+location.search);}
  showRef();
  function checkSession(s:Session){if(session().wallet!==s.wallet)throw Error("Wallet changed. Reconnect and check the original payment.");}
  function on(name:string,work:(s:Session)=>Promise<void>){
    field(name).onclick=async()=>{
      if(busy)return;const s=session();
      if(!s.wallet){status("Connect your BSC testnet wallet first.");return;}
      const controls=root.querySelectorAll<HTMLInputElement|HTMLButtonElement|HTMLSelectElement>("button:enabled,input:enabled,select:enabled");
      busy=true;controls.forEach(c=>c.disabled=true);
      try{if((await s.provider.getNetwork()).chainId!==97n)throw Error("Select BSC testnet (97).");await work(s);checkSession(s);}
      catch(e){const error=e as {code?:string;message?:string};status(error.code==="ACTION_REJECTED"?"Wallet request cancelled.":error.code?"Network or authorization failed. Check confirmed transaction hashes before retrying.":(error.message||"Unable to complete request.").slice(0,200));}
      finally{controls.forEach(c=>c.disabled=false);busy=false;}
    };
  }
  async function confirm(s:Session,tx:TransactionResponse,payment=false){
    if(payment){
    field("Hash").value=tx.hash;box("Receipt","");field("SendLink").hidden=false;
    const a=document.createElement("a");a.href="https://testnet.bscscan.com/tx/"+tx.hash;a.textContent=short(tx.hash)+" ↗";a.target="_blank";a.rel="noopener noreferrer";field("SendLink").replaceChildren(a);
    }
    status("Awaiting testnet confirmation. Keep the transaction hash before retrying.");
    const receipt=await tx.wait(1,120000);checkSession(s);if(receipt?.status!==1)throw Error("Transaction unconfirmed. Check the original hash.");return receipt;
  }
  async function encrypt(s:Session,address:Address,values:bigint[]){
    checkSession(s);status("Encrypting amounts locally with Zama…");
    const encrypted=await s.sdk.encrypt({userAddress:s.wallet,contractAddress:address,values:values.map(value=>({type:"euint64",value}))});checkSession(s);return encrypted;
  }
  async function decrypt(s:Session,address:Address,handles:Address[]){
    status("Authorize private decryption in your wallet.");
    const unique=[...new Set(handles.filter(h=>h!==ZeroHash))];const results:Record<string,bigint>={};
    for(let i=0;i<unique.length;i+=8){const batch=unique.slice(i,i+8);const values=await s.sdk.decryption.decryptValues(batch.map(encryptedValue=>({encryptedValue,contractAddress:address})));
      for(const h of batch){const n=values[h]??values[h.toLowerCase() as Address];if(typeof n!=="bigint")throw Error("No private amount yet. Retry only decryption.");results[h]=n;}}
    checkSession(s);field("Lock").hidden=false;return handles.map(h=>h===ZeroHash?0n:results[h]);
  }
  on("Switch",async s=>{
    status("Select a separate test account for this client in your wallet.");
    try{
      await s.provider.send("wallet_requestPermissions",[{eth_accounts:{}}]);
      location.reload();
    }catch{
      status("No account change. Switch accounts in your wallet, then reconnect.");
    }
  });
  on("Request",async s=>{
    issued={recipient:s.wallet,id:randomId(),amount:amount6(val("RequestAmount"))};
    field("ReceiptLink").value=invoiceFragment(issued);box("Receipt","");
    field("Link").value=location.origin+location.pathname+invoiceFragment(issued);field("RequestBox").hidden=false;status("Request ready to share privately.");
  });
  field("Copy").onclick=async()=>{try{await navigator.clipboard.writeText(val("Link"));status("Payment link copied.");}catch{field("Link").select();status("Select and copy the link.");}};
  const wrapperAbi=["function wrap(address,uint256)","function underlying() view returns(address)","function rate() view returns(uint256)","function confidentialBalanceOf(address) view returns(bytes32)"];
  const underlyingAbi=["function mint(address,uint256)","function balanceOf(address) view returns(uint256)","function approve(address,uint256) returns(bool)"];
  async function checkedContract(s:Session,address:string){
    const a=getAddress(address);
    if(!matchRuntime(await s.provider.getCode(a),HIDDEN_ARTIFACT))throw Error("Vault code does not match this build.");
    const c=new Contract(a,HIDDEN_ARTIFACT.abi,s.signer);
    const exchange=await c.exchange();
    if(!matchRuntime(await s.provider.getCode(exchange),HIDDEN_EXCHANGE))throw Error("Unexpected exchange code.");
    if(await new Contract(exchange,HIDDEN_EXCHANGE.abi,s.provider).vault()!==a)throw Error("Exchange belongs to a different vault.");
    const tokens=await Promise.all(indices.map(i=>c.assets(i)));
    if(tokens[0]!==TOKEN||new Set(tokens).size!==5)throw Error("Unexpected vault assets.");
    for(const token of tokens.slice(1)){
      if(!matchRuntime(await s.provider.getCode(token),HIDDEN_TOKEN))throw Error("Unexpected confidential token.");
    }
    return c;
  }
  async function load(s:Session,address:string){
    const c=await checkedContract(s,address);
    if(await c.owner()!==s.wallet)throw Error("This vault belongs to another owner.");
    const [tokens,order,stock,expiry]=await Promise.all([Promise.all(indices.map(i=>c.assets(i))),Promise.all(indices.map(i=>c.fundingOrder(i))),c.stockPermitted(),c.periodExpiry()]);
    checkSession(s);loaded=c;field("Address").value=await c.getAddress();localStorage.setItem(storage(),val("Address")); if(!request){
      const saved=localStorage.getItem(storage()+":"+val("Address")+":id");
      id=saved&&isHexString(saved,32)&&saved!==ZeroHash?saved:randomId();
      showRef();
    }
    lock();field("Order").value=order.slice(1).join(",");
    set("VaultState","Owned vault · "+short(val("Address")));set("SendVault","Personal vault ready");
    indices.forEach(i=>{set("Token"+i,short(tokens[i]));field("Keep"+i).checked=expiry===0n&&i===3;});
    field("Stock").checked=stock;
    const block=await s.provider.getBlock("latest");
    const active=block!==null&&expiry>block.timestamp;
    field("Budget").readOnly=active;field("Budget").value=active?"":"400";
    field("Budget").placeholder=active?"Locked until the current period ends":"400";
    set("Period",expiry>0n?"Period ends "+new Date(Number(expiry)*1000).toLocaleString():"No budget period yet.");
    status("Your vault is ready. Decrypt holdings whenever you need them.");
  }
  field("Address").oninput=()=>{loaded=undefined;lock();set("VaultState","Load a personal vault");set("Period","");field("Budget").readOnly=false;indices.forEach(i=>set("Token"+i,""));set("SendVault","Load vault");};
  on("Load",async s=>load(s,val("Address")));
  on("Deploy",async s=>{
    const tokens:string[]=[];
    for(const [i,label] of assets.entries()){
      if(i===0)continue;
      const token=await new ContractFactory(HIDDEN_TOKEN.abi,HIDDEN_TOKEN.bytecode,s.signer).deploy(label,["","cBNB","cSOL","cETH","cSTOCK"][i]);
      await confirm(s,token.deploymentTransaction()!);tokens.push(await token.getAddress());
    }
    const c=await new ContractFactory(HIDDEN_ARTIFACT.abi,HIDDEN_ARTIFACT.bytecode,s.signer).deploy(tokens);
    await confirm(s,c.deploymentTransaction()!);await load(s,await c.getAddress());
  });
  on("Fund",async s=>{
    const c=vault(),address=await c.getAddress() as Address,exchange=await c.exchange() as Address;
    const values=indices.map(i=>amount6(val("Deposit"+i),true));
    const token=new Contract(UNDERLYING,underlyingAbi,s.signer),wrapper=new Contract(TOKEN,wrapperAbi,s.signer);
    if(await wrapper.underlying()!==UNDERLYING||await wrapper.rate()!==1n)throw Error("Unexpected confidential wrapper.");
    // The public test reserve funds conversion; the owner then moves their confidential share.
    const total=3_000n*1_000_000n;
    if(values[0]>1_000n*1_000_000n)throw Error("Maximum private USDC deposit is 1000 test units per funding operation.");
    if(await token.balanceOf(s.wallet)<total)await confirm(s,await token.mint(s.wallet,total));
    await confirm(s,await token.approve(TOKEN,total));
    await confirm(s,await wrapper.wrap(exchange,total));
    {
      const encrypted=await encrypt(s,address,[values[0]]);
      await confirm(s,await c.fundFromExchange(encrypted.encryptedValues[0],encrypted.inputProof));
    }
    for(const i of indices.slice(1)){

      const tokenAddress=await c.assets(i) as Address,t=new Contract(tokenAddress,HIDDEN_TOKEN.abi,s.signer);
      if(await t.owner()!==s.wallet)throw Error("Only the test asset issuer can mint.");
      const encrypted=await encrypt(s,tokenAddress,[values[i]]);
      await confirm(s,await t.mint(address,encrypted.encryptedValues[0],encrypted.inputProof));
    }
    await confirm(s,await c.syncBalance());lock();if(await c.periodExpiry()===0n)field("Keep3").checked=true;status("Funding confirmed. Decrypt to check your actual holdings.");
  });
  on("Read",async s=>{
    const c=vault(),address=await c.getAddress() as Address;
    const [shares,budget,balances,reserves]=await Promise.all([c.shares(),c.remainingBudget(),Promise.all(indices.map(i=>c.balances(i))),Promise.all(indices.map(i=>c.reserves(i)))]);
    const values=await decrypt(s,address,[shares,budget,...balances,...reserves]);
    set("Shares",units(values[0]));set("Value",units(values[0])+" test USD");set("SendValue",units(values[0]));
    const left=budget===ZeroHash?"Unset":units(values[1]);set("Left",left);set("SendBudget",left);
    indices.forEach(i=>{set("Balance"+i,units(values[2+i])+" test USD");field("Keep"+i).checked=reserves[i]===ZeroHash?i===3:values[7+i]===18_446_744_073_709_551_615n;field("Reserve"+i).value=field("Keep"+i).checked?"0":units(values[7+i]);});
    privateRead=true;status("Holdings decrypted locally for your wallet.");
  });
  on("Policy",async s=>{
    const c=vault(),address=await c.getAddress() as Address,block=await s.provider.getBlock("latest");
    if(!block)throw Error("Latest block unavailable.");
    const reserves=indices.map(i=>field("Keep"+i).checked?18_446_744_073_709_551_615n:amount6(val("Reserve"+i),true));
    const expiry=await c.periodExpiry(),active=expiry>block.timestamp;if(expiry!==0n&&!privateRead)throw Error("Decrypt existing reserves before editing or renewing the policy.");
    const order=[0,...val("Order").split(",").map(Number)];
    const values=active?reserves:[amount6(val("Budget")),...reserves];
    const encrypted=await encrypt(s,address,values);
    if(active)await confirm(s,await c.setReserves(encrypted.encryptedValues,encrypted.inputProof));
    else await confirm(s,await c.setPolicy(encrypted.encryptedValues[0],encrypted.encryptedValues.slice(1),block.timestamp+Number(val("Days"))*86400,encrypted.inputProof));
    await confirm(s,await c.configureFunding(order,indices.map(()=>false),field("Stock").checked));
    set("Period",active?"Active period preserved. Reserves updated.":"New budget period set.");
    lock();field("Budget").value="";field("Budget").readOnly=true;
    field("Budget").placeholder="Reload vault after expiry to renew";
    status("Funding protection saved.");
  });
  async function result(s:Session,c:Contract,ref:string,expected?:Invoice){
    const r=await c.receipts(ref);const owner=await c.owner(),isOwner=owner===s.wallet;
    if(r.recipient===ZeroAddress)throw Error("No recorded payment for this reference.");
    if(!isOwner&&r.recipient!==s.wallet)throw Error("Only the sender and recipient can decrypt this receipt.");
    if(r.transferred===ZeroHash)throw Error("Missing encrypted transfer receipt.");
    const extras:Address[]=isOwner?[...await Promise.all(indices.map(i=>c.fundingLeg(ref,i))),await c.paymentFee(ref)]:[];
    const [actual,...legs]=await decrypt(s,await c.getAddress() as Address,[r.transferred,...extras]);
    let state=actual===0n?"Declined · 0 cUSDC transferred":"Verified · "+units(actual)+" cUSDC received";
    if(expected){try{matchInvoice(expected,r.recipient,ref,actual);}catch{if(actual!==0n)state="Invoice mismatch · "+units(actual)+" cUSDC received"; if(expected.recipient!==r.recipient||expected.id.toLowerCase()!==ref.toLowerCase())throw Error("This receipt belongs to a different request.");}}
    const total=legs.slice(0,5).reduce((sum,n)=>sum+n,0n);
    return state+"\nRecipient "+r.recipient+"\nReference "+ref+(isOwner?"\n\nFunding breakdown\n"+assets.map((a,i)=>a+"  "+units(legs[i])).join("\n")+"\nFee  "+units(legs[5])+"\nTotal debit  "+units(total):"");
  }
  field("New").onclick=()=>{request=undefined;id=randomId();if(loaded)localStorage.setItem(storage()+":"+val("Address")+":id",id);box("SendLink","");field("Due").value="";field("Recipient").value="";box("Outcome","");showRef();};
  on("Check",async s=>{
    box("Outcome",await result(s,vault(),id,request));status("Original payment verified. No new transaction.");
  });
  on("Pay",async s=>{
    const c=vault(),address=await c.getAddress() as Address,recipient=getAddress(val("Recipient")),due=amount6(val("Due")); if(due>1_000_000n*1_000_000n)throw Error("Maximum invoice is one million test USDC.");
    if([ZeroAddress,s.wallet,address,TOKEN].includes(recipient))throw Error("Choose a valid recipient wallet.");
    if(request&&(request.recipient!==recipient||request.amount!==due))throw Error("Request changed. Create a new payment to edit the recipient or amount.");
    const expected={recipient,id,amount:due};
    if((await c.receipts(id)).recipient!==ZeroAddress){box("Outcome",await result(s,c,id,expected));status("Existing payment verified. No new transaction.");return;}
    localStorage.setItem(storage()+":"+val("Address")+":id",id);const encrypted=await encrypt(s,address,[due]);await confirm(s,await c.pay(id,recipient,encrypted.encryptedValues[0],encrypted.inputProof),true);lock();
    box("Outcome","Transaction confirmed. Check this payment to decrypt the result.");status("Check the actual transfer before marking this invoice paid.");
  });
  on("Withdraw",async s=>{
    const c=vault(),address=await c.getAddress() as Address;
    const encrypted=await encrypt(s,address,[amount6(val("WithdrawAmount"))]);
    await confirm(s,await c.withdraw(Number(val("WithdrawAsset")),encrypted.encryptedValues[0],encrypted.inputProof));lock();status("Withdrawal transaction confirmed. Decrypt holdings to inspect the updated balance.");
  });
  on("Verify",async s=>{
    box("Receipt","");
    const hash=val("Hash");if(!isHexString(hash,32))throw Error("Enter a confirmed payment transaction hash.");
    const r=await s.provider.getTransactionReceipt(hash);if(!r||r.status!==1||!r.to)throw Error("No confirmed transaction.");
    const c=await checkedContract(s,r.to);
    if(r.from!==await c.owner())throw Error("Unexpected transaction sender.");
    const event=r.logs.filter(l=>l.address===r.to).map(l=>c.interface.parseLog(l)).find(e=>e?.name==="Payment");
    if(!event)throw Error("Payment event missing.");
    const stored=await c.receipts(event.args.id);
    const tokenTransfer=r.logs.filter(l=>l.address===TOKEN&&l.topics[0]===eventId("ConfidentialTransfer(address,address,bytes32)")&&l.topics[1]?.toLowerCase()===zeroPadValue(r.to!,32).toLowerCase()&&l.topics[2]?.toLowerCase()===zeroPadValue(event.args.recipient,32).toLowerCase());
    if(tokenTransfer.length!==1)throw Error("Actual confidential token transfer evidence missing or ambiguous.");
    if(stored.recipient!==event.args.recipient||stored.transferred!==event.args.transferred)throw Error("Receipt evidence mismatch.");
    let expected:Invoice|undefined;
    if(val("ReceiptLink")){const link=val("ReceiptLink");expected=parseInvoice(link.slice(link.indexOf("#")));}
    box("Receipt",await result(s,c,event.args.id,expected)+"\nTransaction "+hash);status("Confirmed transfer checked. Read the private result below.");
  });
  if(HIDDEN_DEMO.first&&HIDDEN_DEMO.second){
    field("Demo").hidden=false;field("First").onclick=()=>{field("ReceiptLink").value="";field("Hash").value=HIDDEN_DEMO.first;box("Receipt","");};field("Second").onclick=()=>{field("ReceiptLink").value="";field("Hash").value=HIDDEN_DEMO.second;box("Receipt","");};
  }
  return ()=>{
    const next=session().wallet;if(next===wallet)return;
    const initial=!wallet;wallet=next;loaded=undefined;lock();issued=undefined;
    for(const key of ["Hash","ReceiptLink","Link","RequestAmount","WithdrawAmount","Paste"])field(key).value="";
    for(const key of ["Receipt","Outcome","SendLink"])box(key,"");
    field("RequestBox").hidden=true; field("Budget").readOnly=false;field("Budget").value="400";field("Stock").checked=false;
    indices.forEach(i=>{field("Reserve"+i).value="0";field("Deposit"+i).value=String([100,150,550,800,400][i]);field("Keep"+i).checked=i===3;set("Token"+i,"");});
    if(!initial){request=undefined;id=randomId();field("Due").value="";field("Recipient").value="";showRef();}
    field("Address").value=next?(localStorage.getItem(storage())||(next.toLowerCase()===HIDDEN_DEMO.owner.toLowerCase()?HIDDEN_DEMO.vault:"")):"";
    set("VaultState","Load or create a personal vault");set("SendVault","Connect a vault");
    status(next?(val("Address")?"Load your saved vault under My assets.":"Create a new vault or request a payment."):"Connect your testnet wallet to get started.");
  };
}
