import {matchRuntime} from "./runtime.ts";
import {BrowserProvider, Contract, ContractFactory, formatUnits, parseUnits, getAddress, hexlify, randomBytes, isHexString, type Eip1193Provider, type TransactionResponse} from "ethers";
import {estimateReceipt, estimateOffer} from "../../packages/core/src/allocation.ts";

declare const TESTNET_DEMO:{allocation:string};
declare const ALLOCATION_ARTIFACT: {abi: any[], bytecode: string, runtime: string, immutables: Record<string,{start:number,length:number}[]>};
declare const ALLOCATION_TOKEN: typeof ALLOCATION_ARTIFACT, ALLOCATION_EXCHANGE: typeof ALLOCATION_ARTIFACT;
const tokenABI = ["function mint(uint256)", "function transfer(address,uint256) returns(bool)", "function approve(address,uint256) returns(bool)", "function balanceOf(address) view returns(uint256)"];
const units = (n: bigint) => formatUnits(n,6);
const newReceipt = () => hexlify(randomBytes(32));
const future = () => Math.floor(Date.now()/1000)+600;

export function initAllocation(root: HTMLElement) {
  root.innerHTML = `
    <div class="allocation">
      <article><h2>Receive &amp; allocate</h2><p>This vault uses its own public test tokens on BSC testnet. Only payments made here trigger a split. Portfolio and private USDC payments stay separate.</p>
      <p>Choose a USDC / ETH split at a fictional ETH price of $2,000, with a 0.5% conversion fee. If liquidity runs out, the payment stays in USDC.</p>
      <label>Allocation vault address<input data-field="address" placeholder="0x…" autocomplete="off"></label>
      <div class="actions"><button data-action="demo">Use deployed demo</button><button data-action="refresh">Read vault</button><button data-action="deploy">Deploy new vault</button></div>
      <p data-output="vault">Deploy using a test wallet, or enter an existing allocation vault address.</p>
      <label>Receipt reference (keep unchanged when retrying)<input data-field="receiptId" autocomplete="off"></label><button data-action="newReceipt">New receipt reference</button><label>Invoice amount (test USDC)<input data-field="amount" value="500" inputmode="decimal"></label>
      <label>Convert to test ETH (%)<input data-field="split" value="40" inputmode="decimal"></label>
      <p data-output="receiveEstimate"></p>
      <div class="actions"><button data-action="split">Save split (owner)</button><button data-action="mint">Mint invoice test USDC</button><button data-action="seed">Fund exchange with test ETH</button><button data-action="receive">Pay &amp; allocate</button></div>
      <p>Share the vault address with a payer. The saved onchain split applies to each explicit payment through this vault. Direct ERC-20 transfers are unsupported. All transfer amounts and balances here are public.</p></article>
      <article><h2>Provide liquidity</h2><p>Reserve test USDC to buy test ETH. Offer settings apply only to this separate vault. Unreserved inventory remains available for ordinary owner payments.</p>
      <div class="allocation-fields">
      <label>Deposit amount (USDC)<input data-field="balance" value="100" inputmode="decimal"></label>
      <label>Keep at least (USDC)<input data-field="floor" value="20" inputmode="decimal"></label>
      <label>Offer inventory (USDC)<input data-field="offer" value="80" inputmode="decimal"></label>
      <label>Minimum fee (bps)<input data-field="fee" value="15" inputmode="numeric"></label>
      <label>Minimum price (USDC/ETH)<input data-field="low" value="1999" inputmode="decimal"></label>
      <label>Maximum price (USDC/ETH)<input data-field="high" value="2001" inputmode="decimal"></label>
      <label>Offer validity (minutes)<input data-field="minutes" value="60" inputmode="numeric"></label>
      <label>ETH price change (%)<input data-field="change" value="-5" inputmode="decimal"></label></div>
      <p data-output="offerEstimate"></p>
      <div class="actions"><button data-action="fund">Mint and deposit test USDC</button><button data-action="offer">Opt in / update offer</button><button data-action="cancel">Cancel offer and clear floor</button></div>
      <label>Fill size (test USDC)<input data-field="size" value="80" inputmode="decimal"></label>
      <div class="actions"><button data-action="fill">Mint test ETH and fee, then fill</button></div>
      <label>Owner payment recipient<input data-field="recipient" placeholder="0x…"></label>
      <label>Asset<select data-field="asset"><option value="usdc">Test USDC</option><option value="eth">Test ETH</option></select></label>
      <label>Payment / withdrawal amount<input data-field="withdraw" value="20" inputmode="decimal"></label>
      <button data-action="pay">Pay / withdraw (owner)</button></article>
      <article class="allocation-status"><h2>Wallet and settlement</h2><p data-output="status" role="status" aria-live="polite">Estimates only until you confirm testnet transactions.</p><a data-output="tx" hidden target="_blank" rel="noopener noreferrer">View latest transaction on BscScan</a></article>
    </div>`;
  const field = (name:string) => root.querySelector<HTMLInputElement>(`[data-field="${name}"]`)!;
  const output = (name:string) => root.querySelector<HTMLElement>(`[data-output="${name}"]`)!;
  const say = (message:string) => { output("status").textContent = message; };
  const amount = (name:string) => {
    const value = parseUnits(field(name).value.trim(),6);
    if (value < 0n) throw Error("Negative token amount");
    return value;
  };
  const bps = (name:string) => parseUnits(field(name).value.trim(),2);
  const integers = (name:string) => BigInt(field(name).value.trim());
  function render() {
    try {
      const r = estimateReceipt(amount("amount"), bps("split"));
      output("receiveEstimate").textContent = `Estimate · keep ${units(r.usdc)} USDC · get ${units(r.eth)} test ETH · fee ${units(r.fee)} USDC · rounding cost ${units(r.rounding)} USDC.`;
    } catch { output("receiveEstimate").textContent = "Check amount and split (0–100%)."; }
    try {
      const r = estimateOffer(amount("offer"),amount("balance"),amount("floor"),integers("fee"),bps("change"));
      output("offerEstimate").textContent = `Estimate at $2,000 / ETH · fee +${units(r.fee)} USDC · inventory gain/loss ${units(r.inventoryChange)} USDC · conversion cost ${units(r.executionCost)} USDC before gas · difference from holding USDC ${units(r.netDifference)} USDC.`;
    } catch { output("offerEstimate").textContent = "Check inventory, reserve, fee and price change."; }
  }
  root.addEventListener("input",render);
  render();
  field("receiptId").value = newReceipt();
  const checkCode = async (provider:BrowserProvider,address:string,artifact=ALLOCATION_ARTIFACT) => {
    if(!matchRuntime(await provider.getCode(address),artifact))throw Error("Unexpected allocation vault, token or exchange code.");
  };
  const run = async (name:string) => {
    const injected = (window as Window & {ethereum?:Eip1193Provider}).ethereum;
    if (!injected) throw Error("Connect a browser wallet for onchain actions.");
    const provider = new BrowserProvider(injected);
    const network = await provider.getNetwork();
    if (network.chainId !== 97n) throw Error("Switch your wallet to BSC testnet (97).");
    const signer = await provider.getSigner();
    const wallet = await signer.getAddress();
    const confirm = async (tx:TransactionResponse, label:string) => {
      const link = output("tx") as HTMLAnchorElement;
      link.href = `https://testnet.bscscan.com/tx/${tx.hash}`;
      link.hidden = false;
      say(`${label} · submitted ${tx.hash}. Waiting for confirmation.`);
      const receipt = await tx.wait(1,120000);
      if (!receipt || receipt.status !== 1) throw Error(`${label} · no successful receipt`);
      return receipt;
    };
    if (name === "deploy") {
      const factory = new ContractFactory(ALLOCATION_ARTIFACT.abi,ALLOCATION_ARTIFACT.bytecode,signer);
      const deployed = await factory.deploy();
      await confirm(deployed.deploymentTransaction()!, "Deploy");
      field("address").value = await deployed.getAddress();
      say(`Confirmed test vault deployment ${field("address").value}.`);
    }
    const address = getAddress(field("address").value.trim());
    await checkCode(provider,address);
    const vault = new Contract(address,ALLOCATION_ARTIFACT.abi,signer);
    const [owner, usdcAddress, ethAddress, exchange] = await Promise.all([vault.owner(),vault.usdc(),vault.eth(),vault.exchange()]);
    await Promise.all([
      checkCode(provider,usdcAddress,ALLOCATION_TOKEN),
      checkCode(provider,ethAddress,ALLOCATION_TOKEN),
      checkCode(provider,exchange,ALLOCATION_EXCHANGE)
    ]);
    const route = new Contract(exchange,ALLOCATION_EXCHANGE.abi,provider);
    if(usdcAddress === ethAddress || await route.usdc() !== usdcAddress || await route.eth() !== ethAddress)
      throw Error("The allocation exchange does not match the vault assets.");
    const usdc = new Contract(usdcAddress,tokenABI,signer);
    const eth = new Contract(ethAddress,tokenABI,signer);
    if (["split","fund","offer","cancel","pay"].includes(name) && owner.toLowerCase() !== wallet.toLowerCase()) throw Error("This action requires the allocation vault owner.");
    let detail = "";
    if (name === "split") await confirm(await vault.setSplit(bps("split")), "Save receive split");
    if (name === "mint") await confirm(await usdc.mint(amount("amount")), "Mint test USDC");
    if (name === "seed") {
      await confirm(await eth.mint(parseUnits("1",6)), "Mint 1 mock ETH");
      await confirm(await eth.transfer(exchange,parseUnits("1",6)), "Fund test exchange");
    }
    if (name === "receive") {
      const input = amount("amount");
      const [version,split] = await Promise.all([vault.splitVersion(),vault.ethBps()]);
      if (BigInt(split) !== bps("split")) throw Error("Entered split differs from saved allocation. Read vault and enter current split.");
      const id = field("receiptId").value.trim();
      if (!isHexString(id,32)) throw Error("Invalid receipt reference");
      if (await vault.received(wallet,id)) throw Error("Receipt reference already settled. Look up the original receipt.");
      await confirm(await usdc.approve(address,input),"Approve precise test USDC");
      const receipt = await confirm(await vault.receivePayment(id,input,version,future()),"Receive and allocate");
      const event = receipt.logs.filter(log=>log.address.toLowerCase()===address.toLowerCase()).map(log=>vault.interface.parseLog(log)).find(log=>log?.name==="Received");
      if (!event) throw Error("Receipt event missing. Review transaction before retrying.");
      detail = `Confirmed receipt · ${units(event.args.keptUsdc)} USDC retained, ${units(event.args.ethReceived)} test ETH received, ${units(event.args.fee)} USDC fee, ${units(event.args.roundingCost)} USDC rounding. ${event.args.converted ? "Conversion settled." : "USDC retained. Conversion absent or unavailable."}`;
      say(detail);
    }
    if (name === "fund") {
      const input = amount("balance");
      await confirm(await usdc.mint(input),"Mint test USDC");
      await confirm(await usdc.approve(address,input),"Approve test USDC");
      await confirm(await vault.fund(input),"Deposit test USDC");
    }
    if (name === "offer") {
      const minutes = integers("minutes");
      if (minutes <= 0n || minutes > 10080n) throw Error("Choose expiry between 1 minute and 7 days.");
      const quote = estimateOffer(amount("offer"),await vault.usdcBalance(),amount("floor"),integers("fee"),bps("change"));
      if (quote.eth <= 0n) throw Error("Invalid offer");
      await confirm(await vault.setOffer(amount("offer"),amount("floor"),amount("low"),amount("high"),integers("fee"),BigInt(Math.floor(Date.now()/1000))+minutes*60n),"Opt in and reserve offer");
    }
    if (name === "cancel") await confirm(await vault.setOffer(0,0,0,0,0,0),"Cancel offer");
    if (name === "fill") {
      const [version,reserved,feeBps,floor,balance] = await Promise.all([vault.offerVersion(),vault.committed(),vault.minFeeBps(),vault.reserveFloor(),vault.usdcBalance()]);
      const size = amount("size");
      if (size > reserved) throw Error("Fill exceeds active inventory");
      const q = estimateOffer(size,balance,floor,feeBps,0n);
      await confirm(await eth.mint(q.eth),"Mint test ETH");
      await confirm(await eth.approve(address,q.eth),"Approve test ETH");
      if (q.fee) {
        await confirm(await usdc.mint(q.fee),"Mint test fee");
        await confirm(await usdc.approve(address,q.fee),"Approve test fee");
      }
      await confirm(await vault.fill(version,size,q.eth,q.fee,future()),"Atomic liquidity fill");
      detail = `Confirmed fill · ${units(size)} test USDC paid, ${units(q.eth)} test ETH and ${units(q.fee)} test USDC fee received by allocation vault.`;
      say(detail);
    }
    if (name === "pay") await confirm(await vault.pay(getAddress(field("recipient").value.trim()),field("asset").value === "eth",amount("withdraw")),"Pay / withdraw");
    const [u,e,c,f,s,ex] = await Promise.all([vault.usdcBalance(),vault.ethBalance(),vault.committed(),vault.reserveFloor(),vault.ethBps(),eth.balanceOf(exchange)]);
    output("vault").textContent = `Owner ${owner} · test USDC ${units(u)} · test ETH ${units(e)} · committed USDC ${units(c)} · reserve floor ${units(f)} · saved ETH split ${formatUnits(s,2)}% · exchange ETH liquidity ${units(ex)}.`;
    if (!detail) say(name === "refresh" ? "Read confirmed onchain vault state." : "Transaction confirmed. Current onchain vault balances refreshed.");
  };
  let busy = false;
  root.querySelectorAll<HTMLButtonElement>("[data-action]").forEach(button => button.onclick = async () => {
    if (busy) return;
    if (button.dataset.action === "demo") {
      field("address").value=TESTNET_DEMO.allocation;
      output("vault").textContent="Demo allocation vault selected. Choose Read vault to check its owner, balances and settings.";
      return;
    }
    if (button.dataset.action === "newReceipt") { field("receiptId").value = newReceipt(); return; }
    busy = true;
    const buttons = document.querySelectorAll<HTMLButtonElement>("#allocation [data-action]:enabled,.tools button:enabled,header button:enabled");
    buttons.forEach(b=>b.disabled=true);
    try { await run(button.dataset.action!); }
    catch(error) { say(`${error instanceof Error?error.message:"Action failed"}. If a transaction was submitted, check its hash before retrying.`); }
    finally { buttons.forEach(b=>b.disabled=false); busy=false; }
  });
}
