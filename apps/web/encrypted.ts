import { Contract, ContractFactory, ZeroHash, ZeroAddress, isHexString, formatUnits, getAddress, hexlify, randomBytes,
  type BrowserProvider, type JsonRpcSigner, type InterfaceAbi, type TransactionResponse } from "ethers";
import type { ZamaSDK } from "@zama-fhe/sdk";
import { matchRuntime } from "./runtime.ts";
import { amount6, TOKEN, UNDERLYING } from "./payment.ts";

type Address = `0x${string}`;
type Session = { wallet: Address; provider: BrowserProvider; signer: JsonRpcSigner; sdk: ZamaSDK };
type Artifact = { abi: InterfaceAbi; bytecode: string; runtime: string; immutables: Record<string,{start:number;length:number}[]> };
declare const CONFIDENTIAL_ARTIFACT: Artifact;
declare const CONFIDENTIAL_DEMO: { vault:string; owner:string; first:string; second:string };

const sleeves = ["USDC", "BNB", "SOL", "ETH", "Stock"];
const indices = [0,1,2,3,4];
const units = (n:bigint) => formatUnits(n,6);
const short = (s:string) => s.slice(0,8)+"…"+s.slice(-6);
const wrapperAbi = ["function wrap(address,uint256)", "function underlying() view returns(address)", "function rate() view returns(uint256)"];
const underlyingAbi = ["function mint(address,uint256)", "function balanceOf(address) view returns(uint256)", "function approve(address,uint256) returns(bool)"];

export function initEncrypted(root:HTMLElement, session:()=>Session) {
  root.classList.add("confidential");
  root.innerHTML = `
    <div class="line title"><h1>Confidential portfolio</h1><span class="label">BSC testnet · Zama FHE</span></div>
    <p class="pitch">Protect your holdings, payment amounts and budget with encrypted allocation accounting. All five sleeves are internal fixed-price allocations backed by the official cUSDCMock wrapper. They do not hold native assets or real stock.</p>
    <section class="summary cp-summary">
      <div><span>Private portfolio value</span><strong id="cpValue">Locked</strong></div>
      <div><span>Personal shares · pLP</span><strong id="cpShares">Locked</strong></div>
      <div><span>Period budget left</span><strong id="cpLeft">Locked</strong></div>
    </section>
    <div class="ticket cp-status"><div id="cpStatus" role="status" aria-live="polite">Connect a test wallet to continue.</div><div id="cpLinks"></div></div>
    <div class="columns">
      <div class="stack">
        <article>
          <h2>Your vault</h2>
          <p>Deploy a personal vault or load an existing vault you own.</p>
          <label for="cpAddress">Vault contract</label><input id="cpAddress" autocomplete="off" placeholder="0x…">
          <div class="actions"><button id="cpDeploy">Deploy vault</button><button id="cpLoad">Load vault</button></div>
          <p id="cpLoaded"></p>
          <details open>
            <summary>Fund the vault</summary>
            <label for="cpFunds">Test USDC to fund</label><input id="cpFunds" inputmode="decimal" value="2000">
            <div class="actions"><button id="cpMint">Mint test USDC</button><button id="cpWrap">Approve &amp; wrap into vault</button></div>
            <button id="cpSync">Credit new deposits</button>
            <p>Mint and wrap amounts are public. Credit newly deposited cUSDC to the USDC sleeve or allocate it below.</p>
          </details>
          <details>
            <summary>Redeem personal shares</summary>
            <div class="split"><label>Sleeve<select id="cpWithdrawSleeve">${sleeves.map((s,i)=>`<option value="${i}">${s}</option>`).join("")}</select></label>
            <label>Amount<input id="cpWithdrawAmount" inputmode="decimal" placeholder="25"></label></div>
            <button id="cpWithdraw">Encrypt &amp; withdraw cUSDC</button>
            <label for="cpWithdrawalHash">Withdrawal transaction hash</label><input id="cpWithdrawalHash" autocomplete="off" placeholder="0x…">
            <button id="cpVerifyWithdrawal">Decrypt withdrawal receipt</button>
            <p>Withdrawal transfers actual cUSDC to your owner wallet independently of payment limits.</p>
            <p id="cpWithdrawal"></p>
          </details>
        </article>
        <article>
          <div class="line"><h2>Holdings &amp; protection</h2><button id="cpRead">Decrypt</button></div>
          <p>Set encrypted sleeve values and minimum reserves. Protect entire sleeves with public rules. Unallocated backing is kept in USDC.</p>
          <div class="cp-assets">
            <div class="cp-asset cp-asset-head"><span>Sleeve / balance</span><span>Allocation</span><span>Reserve</span><span>Keep</span></div>
            ${sleeves.map((label,i)=>`<div class="cp-asset"><div><b>${label}</b><small id="cpBalance${i}">Locked</small></div>
              ${i===0?"<small>Residual</small>":`<input id="cpAllocation${i}" aria-label="${label} allocation" inputmode="decimal" value="${[0,150,550,800,400][i]}">`}
              <input id="cpReserve${i}" aria-label="${label} reserve" inputmode="decimal" value="0">
              <input id="cpKeep${i}" type="checkbox" aria-label="Protect ${label}" ${i===3?"checked":""}></div>`).join("")}
          </div>
          <div class="actions"><button id="cpAllocate">Encrypt allocations</button><button id="cpReserves">Encrypt reserves</button></div>
          <label for="cpOrder">Funding priority after USDC</label><select id="cpOrder"></select>
          <label class="choice"><input id="cpStock" type="checkbox">Allow stock sleeve</label>
          <button id="cpRules">Save public funding rules</button>
          <p>Payment conversion uses a fixed 0.5% fee on the shortfall, retained in the vault backing. Stock is a test sleeve with no external venue.</p>
        </article>
      </div>
      <div class="stack">
        <article>
          <h2>Private period budget</h2>
          <p id="cpPeriod">Each successful payment and fee counts toward one budget period.</p>
          <div class="split"><label>Budget<input id="cpBudget" inputmode="decimal" value="400"></label><label>Period<select id="cpDays"><option value="1">1 day</option><option value="7">7 days</option><option value="30">30 days</option></select></label></div>
          <button id="cpPolicy">Encrypt &amp; start period</button>
          <p>Starting a new period also sets the current reserve inputs. An active budget cannot be reset until expiry.</p>
        </article>
        <article>
          <h2>Pay confidentially</h2>
          <p>Only the owner can initiate a payment. The contract evaluates private balances, reserves, fee and budget and transfers the approved encrypted amount atomically.</p>
          <label for="cpRecipient">Recipient wallet</label><input id="cpRecipient" autocomplete="off" placeholder="0x…">
          <label for="cpDue">Payment amount · cUSDCMock</label><input id="cpDue" inputmode="decimal" value="350">
          <label for="cpId">Unique payment reference</label><input id="cpId" autocomplete="off" placeholder="0x…">
          <div class="actions"><button id="cpNew">New reference</button><button id="cpCheck">Check saved reference</button></div>
          <button id="cpPay" class="primary">Encrypt &amp; pay</button>
          <p>Keep the same reference after a timeout. Create a new reference only for a separate invoice.</p>
          <div class="ticket" id="cpOutcome" hidden></div>
        </article>
        <article>
          <h2>Verify payment receipt</h2>
          <p>The owner and merchant can decrypt the actual token transfer returned by the contract. The owner can also decrypt each funding leg.</p>
          <label for="cpHash">Payment transaction hash</label><input id="cpHash" placeholder="0x…" autocomplete="off">
          <label for="cpExpected">Expected cUSDC amount (optional)</label><input id="cpExpected" inputmode="decimal" placeholder="350">
          <label for="cpExpectedId">Expected payment reference (optional)</label><input id="cpExpectedId" autocomplete="off" placeholder="0x…">
          <div class="actions"><button id="cpVerify">Decrypt receipt</button></div>
          <div class="actions" id="cpDemoActions" hidden><button id="cpFirst">Load demo payment</button><button id="cpSecond">Load demo decline</button></div>
          <div id="cpReceipt" class="ticket" hidden role="status"></div>
        </article>
      </div>
    </div>
    <p class="cp-note">Public observers see addresses, transaction timing, ciphertext handles, funding rules and mint / wrap activity. Only the vault owner can decrypt holdings, reserves, budget, shares, fees and funding legs. Receipt amounts are accessible to the sender and recipient. Repeated interactions can reveal patterns.</p>`;

  const field = (id:string) => root.querySelector<HTMLInputElement>("#cp"+id)!;
  const val = (id:string) => field(id).value.trim();
  const set = (id:string, text:string) => { field(id).textContent = text; };
  const status = (text:string) => set("Status",text);
  const box = (id:string,text:string) => { set(id,text); field(id).hidden=!text; };
  function addOrders(remaining:number[], prefix:number[]=[]){
    if (!remaining.length) {
      (field("Order") as unknown as HTMLSelectElement).add(new Option(prefix.map(i=>sleeves[i]).join(" → "),prefix.join("")));
    }
    for(const i of remaining) addOrders(remaining.filter(n=>n!==i),[...prefix,i]);
  }
  addOrders([1,2,3,4]);

  let loaded:Contract|undefined, lastWallet="", busy=false;
  const storage = ()=>"vaultide:confidential:97:"+session().wallet;
  const vault = () => {
    if(!loaded || getAddress(val("Address"))!==loaded.target) throw Error("Load the entered vault first.");
    return loaded;
  };
  const referenceKey = ()=>storage()+":"+vault().target+":request";
  const resetPrivate = () => {
    for(const id of ["Value","Shares","Left",...indices.map(i=>"Balance"+i)]) set(id,"Locked");
    box("Outcome","");
    box("Receipt","");
    set("Withdrawal","");
  };
  const clearLoaded = () => {
    loaded=undefined; resetPrivate();
    set("Loaded",""); set("Period","Each payment and fee counts toward one budget period.");
    field("Id").value="";
  };
  field("Address").oninput=()=>{ clearLoaded(); status("Load the entered contract before continuing."); };
  async function onChain(s:Session) {
    if((await s.provider.getNetwork()).chainId!==97n) throw Error("Select BSC testnet (97).");
  }
  async function confirm(tx:TransactionResponse) {
    const a=document.createElement("a");
    a.href="https://testnet.bscscan.com/tx/"+tx.hash; a.target="_blank"; a.rel="noopener noreferrer";
    a.textContent=short(tx.hash)+" ↗"; field("Links").append(a);
    status("Awaiting testnet confirmation. Check this hash before retrying.");
    const receipt=await tx.wait(1,120000);
    if(receipt?.status!==1) throw Error("Transaction unconfirmed. Check the hash first.");
    return receipt;
  }
  function on(id:string, work:(s:Session)=>Promise<void>) {
    field(id).onclick=async()=>{
      if(busy)return;
      const s=session();
      if(!s.wallet){status("Connect your BSC testnet wallet first.");return;}
      busy=true;
      const controls=root.querySelectorAll<HTMLInputElement|HTMLButtonElement|HTMLSelectElement>("input:not(:disabled),button:not(:disabled),select:not(:disabled)");
      controls.forEach(el=>el.disabled=true);
      try{await onChain(s); await work(s);}
      catch(e) {
        const error=e as {code?:string;message?:string;shortMessage?:string};
        status(error.code==="ACTION_REJECTED"?"Wallet request cancelled.":error.code?"Network or authorization failed. Check confirmed transactions before retrying.":(error.message||"Retry after checking transaction status.").slice(0,200));
      }finally{busy=false;controls.forEach(el=>el.disabled=false);}
    };
  }
  async function checkedContract(s:Session,address:string) {
    const a=getAddress(address);
    if(!matchRuntime(await s.provider.getCode(a),CONFIDENTIAL_ARTIFACT)) throw Error("Contract does not match this confidential portfolio build.");
    const c=new Contract(a,CONFIDENTIAL_ARTIFACT.abi,s.signer);
    if(await c.TOKEN()!==TOKEN) throw Error("Unexpected confidential token.");
    return c;
  }
  async function refreshRules(c:Contract) {
    const [owner,expiry,order,keeps,stock]=await Promise.all([
      c.owner(),c.periodExpiry(),Promise.all(indices.map(i=>c.fundingOrder(i))),Promise.all(indices.map(i=>c.protectedAssets(i))),c.stockPermitted()
    ]);
    set("Loaded","Owner "+short(owner)+" · Official cUSDCMock backing");
    set("Period",expiry>0n?"Period ends "+new Date(Number(expiry)*1000).toLocaleString()+".":"No budget period yet.");
    field("Order").value=order.slice(1).join("");
    for(const i of indices)field("Keep"+i).checked=keeps[i];
    field("Stock").checked=stock;
  }
  async function load(s:Session,address:string) {
    clearLoaded();
    const c=await checkedContract(s,address);
    if(await c.owner()!==s.wallet)throw Error("This vault belongs to another wallet. You can still verify your receipt below.");
    await refreshRules(c);
    loaded=c; field("Address").value=await c.getAddress();
    localStorage.setItem(storage(),val("Address"));
    field("Id").value=localStorage.getItem(referenceKey())||hexlify(randomBytes(32));
    status("Vault loaded. Decrypt holdings when ready.");
  }
  async function encrypt(s:Session, values:bigint[]) {
    status("Encrypting in your browser with Zama. The first request may take a moment.");
    return s.sdk.encrypt({userAddress:s.wallet,contractAddress:await vault().getAddress() as Address,values:values.map(value=>({type:"euint64",value}))});
  }
  async function decrypt(s:Session,address:Address,handles:Address[]) {
    status("Authorize decryption in your wallet. Retry decryption if new ciphertexts are still processing.");
    const unique=[...new Set(handles.filter(h=>h!==ZeroHash))];
    const results:Record<string,bigint>={};
    for(let offset=0;offset<unique.length;offset+=8){
      const batch=unique.slice(offset,offset+8);
      const values=await s.sdk.decryption.decryptValues(batch.map(encryptedValue=>({encryptedValue,contractAddress:address})));
      for(const h of batch){
        const n=values[h]??values[h.toLowerCase() as Address];
        if(typeof n!=="bigint")throw Error("No verified amount yet. Retry decryption without sending again.");
        results[h]=n;
      }
    }
    if(session().wallet!==s.wallet)throw Error("Account changed during decryption.");
    return handles.map(h=>h===ZeroHash?0n:results[h]);
  }
  const readPrivate=async(s:Session)=>{
    const c=vault();
    const [shares,budget,balances,reserves]=await Promise.all([
      c.shares(),c.remainingBudget(),Promise.all(indices.map(i=>c.balances(i))),Promise.all(indices.map(i=>c.reserves(i)))
    ]);
    const values=await decrypt(s,await c.getAddress() as Address,[shares,budget,...balances,...reserves]);
    set("Shares",units(values[0])); set("Value",units(values[0])+" cUSDC"); set("Left",budget===ZeroHash?"Unset":units(values[1]));
    indices.forEach(i=>{
      set("Balance"+i,units(values[2+i])+" cUSDC");
      field("Reserve"+i).value=units(values[7+i]);
      if(i>0) field("Allocation"+i).value=units(values[2+i]);
    });
    status("Portfolio and limits decrypted locally for the owner.");
  };
  on("Deploy",async s=>{
    const factory=new ContractFactory(CONFIDENTIAL_ARTIFACT.abi,CONFIDENTIAL_ARTIFACT.bytecode,s.signer);
    const c=await factory.deploy();
    const tx=c.deploymentTransaction();
    if(!tx)throw Error("Deployment transaction unavailable.");
    await confirm(tx);
    await load(s,await c.getAddress());
  });
  on("Load",async s=>load(s,val("Address")));
  on("Mint",async s=>{
    vault();
    const qty=amount6(val("Funds")), token=new Contract(UNDERLYING,underlyingAbi,s.signer);
    const before=await token.balanceOf(s.wallet);
    await confirm(await token.mint(s.wallet,qty));
    if(await token.balanceOf(s.wallet)<before+qty)throw Error("Mint could not be confirmed.");
    status("Test USDC minted to your wallet.");
  });
  on("Wrap",async s=>{
    const a=await vault().getAddress(), qty=amount6(val("Funds"));
    const token=new Contract(UNDERLYING,underlyingAbi,s.signer), wrapper=new Contract(TOKEN,wrapperAbi,s.signer);
    if(await token.balanceOf(s.wallet)<qty)throw Error("Mint enough test USDC first.");
    if(await wrapper.underlying()!==UNDERLYING||await wrapper.rate()!==1n)throw Error("Unexpected wrapper.");
    await confirm(await token.approve(TOKEN,qty));
    await confirm(await wrapper.wrap(a,qty));
    resetPrivate();status("Wrapped cUSDC into vault. Credit deposits or encrypt allocations next.");
  });
  on("Sync",async()=>{
    await confirm(await vault().syncBalance());
    resetPrivate();status("New deposits credited to USDC. Decrypt to update your holdings.");
  });
  on("Allocate",async s=>{
    const c=vault();
    const {encryptedValues,inputProof}=await encrypt(s,indices.slice(1).map(i=>amount6(val("Allocation"+i)||"0",true)));
    await confirm(await c.allocate(encryptedValues,inputProof));
    resetPrivate();status("Allocations encrypted and saved. Decrypt to check actual values.");
  });
  const reserveInputs=()=>indices.map(i=>amount6(val("Reserve"+i)||"0",true));
  on("Reserves",async s=>{
    const {encryptedValues,inputProof}=await encrypt(s,reserveInputs());
    await confirm(await vault().setReserves(encryptedValues,inputProof));
    status("Encrypted reserves updated.");
  });
  on("Rules",async()=>{
    await confirm(await vault().configureFunding([0,...val("Order").split("").map(Number)],indices.map(i=>field("Keep"+i).checked),field("Stock").checked));
    await refreshRules(vault());status("Public funding rules saved.");
  });
  on("Policy",async s=>{
    const c=vault(),block=await s.provider.getBlock("latest");
    if(!block)throw Error("Latest block unavailable.");
    if(await c.periodExpiry()>block.timestamp)throw Error("The current payment period is still active.");
    const {encryptedValues,inputProof}=await encrypt(s,[amount6(val("Budget")),...reserveInputs()]);
    await confirm(await c.setPolicy(encryptedValues[0],encryptedValues.slice(1),block.timestamp+Number(val("Days"))*86400,inputProof));
    set("Left","Locked"); await refreshRules(c);status("Encrypted period budget and reserves saved.");
  });
  on("Read",readPrivate);
  function reference(){
    const id=val("Id");
    if(!isHexString(id,32)||id===ZeroHash)throw Error("Use a nonzero 32-byte payment reference.");
    return id;
  }
  async function result(s:Session,c:Contract,id:string,expected?:bigint){
    const r=await c.receipts(id);
    if(r.recipient===ZeroAddress)throw Error("No recorded payment for this reference.");
    const owner=await c.owner(), isOwner=owner===s.wallet;
    if(!isOwner&&r.recipient!==s.wallet)throw Error("Only the owner and recipient can decrypt this receipt.");
    const extra:Address[]=isOwner?[...await Promise.all(indices.map(i=>c.fundingLeg(id,i))),await c.paymentFee(id)]:[];
    if(r.transferred===ZeroHash)throw Error("Missing encrypted transfer receipt.");
    const [actual,...legs]=await decrypt(s,await c.getAddress() as Address,[r.transferred,...extra]);
    const total=legs.slice(0,5).reduce((sum,n)=>sum+n,0n);
    const state=actual===0n?"Declined · zero cUSDC transferred":expected!==undefined&&expected!==actual?"Amount mismatch · "+units(actual)+" cUSDC received":"Verified · "+units(actual)+" cUSDC received";
    return state+"\nRecipient "+r.recipient+"\nReference "+id+(isOwner?"\n"+sleeves.map((label,i)=>label+" "+units(legs[i])).join(" · ")+"\nFee "+units(legs[5])+" · Total debit "+units(total):"");
  }
  on("New",async()=>{
    field("Id").value=hexlify(randomBytes(32));
    localStorage.setItem(referenceKey(),val("Id"));box("Outcome","");
    status("New reference ready for a separate payment.");
  });
  on("Check",async s=>{
    box("Outcome",await result(s,vault(),reference()));
    status("Existing payment checked. No new transaction.");
  });
  on("Pay",async s=>{
    const c=vault(),id=reference(),recipient=getAddress(val("Recipient")),due=amount6(val("Due"));
    if([ZeroAddress,s.wallet,TOKEN,await c.getAddress()].includes(recipient))throw Error("Choose a valid recipient wallet.");
    if(due>1_000_000n*1_000_000n)throw Error("Maximum invoice is 1,000,000 test cUSDC.");
    if((await c.receipts(id)).recipient!==ZeroAddress){
      box("Outcome",await result(s,c,id,due));status("Existing payment checked. No new transaction.");return;
    }
    localStorage.setItem(referenceKey(),id);
    const {encryptedValues,inputProof}=await encrypt(s,[due]);
    const receipt=await confirm(await c.pay(id,recipient,encryptedValues[0],inputProof));
    field("Hash").value=receipt.hash;
    resetPrivate();
    box("Outcome","Transaction confirmed. Decrypt the saved reference to see the actual result.");
    status("Payment transaction confirmed. Decryption verifies whether any tokens were transferred.");
  });
  on("Withdraw",async s=>{
    const c=vault(),sleeve=Number(val("WithdrawSleeve")),qty=amount6(val("WithdrawAmount"));
    const {encryptedValues,inputProof}=await encrypt(s,[qty]);
    const r=await confirm(await c.withdraw(sleeve,encryptedValues[0],inputProof));
    field("WithdrawalHash").value=r.hash;
    resetPrivate();
    status("Withdrawal transaction confirmed. Decrypt its receipt to verify the actual transfer.");
  });
  on("VerifyWithdrawal",async s=>{
    const c=vault(),hash=val("WithdrawalHash");
    if(!isHexString(hash,32))throw Error("Enter a confirmed withdrawal hash.");
    const r=await s.provider.getTransactionReceipt(hash);
    if(!r||r.status!==1||r.to!==c.target||r.from!==s.wallet)throw Error("No confirmed withdrawal from your vault.");
    const e=r.logs.filter(l=>l.address===c.target).map(l=>c.interface.parseLog(l)).find(e=>e?.name==="Withdrawal");
    if(!e)throw Error("Withdrawal receipt missing.");
    const [actual]=await decrypt(s,await c.getAddress() as Address,[e.args.transferred]);
    set("Withdrawal","Verified "+units(actual)+" cUSDC withdrawn.");
    status("Withdrawal receipt decrypted.");
  });
  on("Verify",async s=>{
    box("Receipt","");
    const hash=val("Hash");
    if(!isHexString(hash,32))throw Error("Enter a confirmed payment transaction hash.");
    const r=await s.provider.getTransactionReceipt(hash);
    if(!r||r.status!==1||!r.to)throw Error("No confirmed transaction.");
    const c=await checkedContract(s,r.to);
    if(r.from!==await c.owner())throw Error("Unexpected transaction sender.");
    const e=r.logs.filter(l=>l.address===r.to).map(l=>c.interface.parseLog(l)).find(e=>e?.name==="Payment");
    if(!e)throw Error("Payment event missing.");
    const stored=await c.receipts(e.args.id);
    if(stored.recipient!==e.args.recipient||stored.transferred!==e.args.transferred)throw Error("Receipt evidence mismatch.");
    if(val("ExpectedId")&&val("ExpectedId").toLowerCase()!==e.args.id.toLowerCase())throw Error("Payment reference mismatch.");
    box("Receipt",await result(s,c,e.args.id,val("Expected")?amount6(val("Expected"),true):undefined)+"\nVault "+r.to);
    status("Receipt verified against confirmed contract evidence.");
  });
  if(CONFIDENTIAL_DEMO.first&&CONFIDENTIAL_DEMO.second){
    field("DemoActions").hidden=false;
    for(const [id,hash,due] of [["First",CONFIDENTIAL_DEMO.first,"350"],["Second",CONFIDENTIAL_DEMO.second,"50"]]){
      field(id).onclick=()=>{field("Hash").value=hash;field("Expected").value=due;field("ExpectedId").value="";box("Receipt","");};
    }
  }
  return ()=>{
    const {wallet}=session();
    if(wallet===lastWallet)return;
    lastWallet=wallet;clearLoaded();set("Links","");
    for(const id of ["Recipient","Hash","Expected","ExpectedId","WithdrawAmount","WithdrawalHash"])field(id).value="";
    field("Funds").value="2000"; field("Budget").value="400"; field("Due").value="350";
    field("Days").value="1"; field("Order").value="1234"; field("Stock").checked=false;
    for(const i of indices){
      field("Reserve"+i).value="0"; field("Keep"+i).checked=i===3;
      if(i>0) field("Allocation"+i).value=String([0,150,550,800,400][i]);
    }
    const isDemo=wallet&&wallet.toLowerCase()===CONFIDENTIAL_DEMO.owner.toLowerCase();
    field("Address").value=wallet?(localStorage.getItem(storage())||(isDemo?CONFIDENTIAL_DEMO.vault:"")):"";
    status(wallet?(val("Address")?"Load your saved vault.":"Deploy a test vault or verify a merchant receipt below."):"Connect a test wallet to continue.");
  };
}


