import { AbiCoder, BrowserProvider, Contract, ZeroAddress, formatUnits, getAddress, keccak256, parseUnits, type Eip1193Provider } from "ethers";

export const bridgeLane = {
  chainId: 97n,
  destinationChainId: 11155111n,
  destinationSelector: 16015286601757825753n,
  router: "0xE1053aE1857476f36A3C62580FF9b016E8EE8F6f",
  token: "0xbFA2ACd33ED6EEc0ed3Cc06bF1ac38d22b36B9e9",
  destinationToken: "0xFd57b4ddBf88a4e07fF4e34C487b99af2Fe82a05",
  routerHash: "0x56d9a3cda259026c36225605a2ab18e5189b505ef8994d57f8b9d35b0f75f0a6",
  tokenHash: "0xa6e3ba5e989cde17e8f164ab576aa040c4a103f9af5300c1de17adb1fb6e2e3a"
};
const messageType = "(bytes receiver,bytes data,(address token,uint256 amount)[] tokenAmounts,address feeToken,bytes extraArgs)";
const routerAbi = [
  "function isChainSupported(uint64) view returns(bool)",
  "function getFee(uint64," + messageType + ") view returns(uint256)",
  "function ccipSend(uint64," + messageType + ") payable returns(bytes32)"
];
const tokenAbi = [
  "function decimals() view returns(uint8)", "function symbol() view returns(string)",
  "function balanceOf(address) view returns(uint256)", "function allowance(address,address) view returns(uint256)",
  "function drip(address)", "function approve(address,uint256) returns(bool)"
];
const unit = 10n ** 18n;
function parsePositive(raw: string, max: bigint) {
  if (!/^\d{1,9}(\.\d{1,18})?$/.test(raw)) throw Error("Use a decimal amount with up to 18 fractional digits.");
  const value = parseUnits(raw, 18);
  if (value <= 0n || value > max) throw Error("Amount exceeds the supported test limit.");
  return value;
}
export function bridgeTerms(amount: string, feeCap: string) {
  return { amount: parsePositive(amount, unit), maxFee: parsePositive(feeCap, unit) };
}
export function bridgeMessage(account: string, amount: bigint) {
  if (amount <= 0n || amount > unit) throw Error("Invalid test token amount.");
  const receiver = getAddress(account);
  if (receiver === ZeroAddress) throw Error("Invalid receiver.");
  return [AbiCoder.defaultAbiCoder().encode(["address"], [receiver]), "0x",
    [[bridgeLane.token, amount]], ZeroAddress, "0x"] as const;
}
export function requireFee(fee: bigint, cap: bigint) {
  if (fee <= 0n || fee > cap) throw Error("CCIP fee exceeds your limit or is invalid.");
}
export function bridgeLinks(hash: string) {
  if (!/^0x[0-9a-f]{64}$/i.test(hash)) throw Error("Enter a valid source transaction hash.");
  return { source: "https://testnet.bscscan.com/tx/" + hash, status: "https://ccip.chain.link/tx/" + hash };
}
async function verifyLane(p: BrowserProvider) {
  if ((await p.getNetwork()).chainId !== bridgeLane.chainId) throw Error("Switch your wallet to BSC testnet (97).");
  const [routerCode, tokenCode, latest] = await Promise.all([
    p.getCode(bridgeLane.router), p.getCode(bridgeLane.token), p.getBlock("latest")
  ]);
  if (keccak256(routerCode) !== bridgeLane.routerHash || keccak256(tokenCode) !== bridgeLane.tokenHash)
    throw Error("CCIP contract verification failed.");
  if (!latest || Math.abs(Date.now() / 1000 - latest.timestamp) > 120) throw Error("Stale testnet data.");
  const router = new Contract(bridgeLane.router, routerAbi, p);
  const token = new Contract(bridgeLane.token, tokenAbi, p);
  const [supported, decimals, symbol] = await Promise.all([
    router.isChainSupported(bridgeLane.destinationSelector), token.decimals(), token.symbol()
  ]);
  if (!supported || decimals !== 18n || symbol !== "CCIP-BnM") throw Error("Testnet lane unavailable.");
  return { router, token };
}
export function initBridge(root: HTMLElement) {
  root.classList.add("bridge");
  root.innerHTML = `<h2>Cross-chain transfer · Chainlink CCIP</h2>
    <p>BSC testnet → Ethereum Sepolia. Send CCIP-BnM test tokens from your connected wallet to the same address on Sepolia. Addresses, amounts and timing are public. This is a separate wallet transfer; Vaultide balances and private budgets are unaffected.</p>
    <fieldset>
      <button type="button" data-action="drip">Mint 1 CCIP-BnM</button>
      <label>Amount of CCIP-BnM (up to 1)<input inputmode="decimal" value="0.1"></label>
      <label>Maximum CCIP fee in tBNB (gas additional)<input inputmode="decimal" value="0.02"></label>
      <button type="button" data-action="quote">Check route and fee</button>
      <button type="button" data-action="approve" disabled>Approve exact amount</button>
      <button type="button" data-action="send" disabled>Transfer to Sepolia</button>
      <button type="button" data-action="revoke">Revoke CCIP allowance</button>
    </fieldset>
    <p data-quote></p><p role="status" aria-live="polite"></p>
    <label>Source transaction hash<input data-hash spellcheck="false" placeholder="0x…"></label>
    <button type="button" data-action="track">Check source transaction</button>
    <div data-links hidden><a data-source target="_blank" rel="noopener noreferrer">Source receipt</a>
      <a data-status target="_blank" rel="noopener noreferrer">Track delivery on CCIP Explorer</a></div>`;
  const fields = root.querySelector("fieldset")!;
  const [amount, cap] = fields.querySelectorAll("input");
  const getButton = (action: string) => root.querySelector<HTMLButtonElement>('[data-action="' + action + '"]')!;
  const approve = getButton("approve"), send = getButton("send"), track = getButton("track");
  const terms = root.querySelector<HTMLElement>("[data-quote]")!, status = root.querySelector<HTMLElement>("[role=status]")!;
  const hashField = root.querySelector<HTMLInputElement>("[data-hash]")!, links = root.querySelector<HTMLElement>("[data-links]")!;
  const storageKey = "vaultide-ccip-source";
  try { hashField.value = localStorage.getItem(storageKey) ?? ""; } catch { /* storage is optional */ }
  let quote: { wallet: string; amount: bigint; maxFee: bigint; fee: bigint; expires: number } | undefined;
  let busy = false;
  function reset() {
    quote = undefined;
    approve.disabled = send.disabled = true;
    terms.textContent = "";
  }
  fields.oninput = reset;
  function showLinks(hash: string) {
    const urls = bridgeLinks(hash);
    root.querySelector<HTMLAnchorElement>("[data-source]")!.href = urls.source;
    root.querySelector<HTMLAnchorElement>("[data-status]")!.href = urls.status;
    links.hidden = false;
  }
  if (hashField.value) try { showLinks(hashField.value); } catch { hashField.value = ""; }
  hashField.oninput = () => { links.hidden = true; };
  async function run(action: string) {
    if (busy) return;
    busy = fields.disabled = track.disabled = true;
    status.textContent = "Checking wallet and testnet contracts…";
    try {
      const injected = (window as Window & { ethereum?: Eip1193Provider }).ethereum;
      if (!injected) throw Error("Connect a browser wallet on BSC testnet.");
      const p = new BrowserProvider(injected, 97, { cacheTimeout: -1 });
      const { router, token } = await verifyLane(p);
      if (action === "track") {
        const hash = hashField.value.trim();
        showLinks(hash);
        const [tx, receipt] = await Promise.all([p.getTransaction(hash), p.getTransactionReceipt(hash)]);
        if (!tx) { status.textContent = "Source transaction is not indexed yet. Check again."; return; }
        if (tx.to?.toLowerCase() !== bridgeLane.router.toLowerCase()) throw Error("This transaction does not target the CCIP router.");
        const parsed = router.interface.parseTransaction({ data: tx.data, value: tx.value });
        if (!parsed || parsed.name !== "ccipSend" || parsed.args[0] !== bridgeLane.destinationSelector)
          throw Error("This transaction does not send to Ethereum Sepolia.");
        const message = parsed.args[1];
        const recipient = AbiCoder.defaultAbiCoder().decode(["address"], message.receiver)[0];
        if (recipient !== tx.from || message.tokenAmounts.length !== 1 ||
            message.tokenAmounts[0].token.toLowerCase() !== bridgeLane.token.toLowerCase())
          throw Error("This transaction does not match the wallet CCIP-BnM route.");
        const sent = formatUnits(message.tokenAmounts[0].amount, 18);
        status.textContent = !receipt ? "Source transaction pending." : receipt.status === 1
          ? "Source transaction confirmed for " + sent + " CCIP-BnM to " + recipient + ". Open CCIP Explorer to check destination execution and receipt."
          : "Source transaction reverted.";
        return;
      }
      const signer = await p.getSigner();
      const wallet = await signer.getAddress();
      const writableToken = new Contract(bridgeLane.token, tokenAbi, signer);
      const writableRouter = new Contract(bridgeLane.router, routerAbi, signer);
      if (action === "drip" || action === "revoke") {
        reset();
        const tx = action === "drip" ? await writableToken.drip(wallet) : await writableToken.approve(bridgeLane.router, 0n);
        status.textContent = "Waiting for confirmation: " + tx.hash;
        await tx.wait(1, 120000);
        status.textContent = action === "drip" ? "Mint confirmed. Check your route and token balance." : "Allowance revocation confirmed.";
        return;
      }
      const t = bridgeTerms(amount.value.trim(), cap.value.trim());
      if (await p.getCode(wallet) !== "0x") throw Error("Use a regular externally owned test wallet.");
      const message = bridgeMessage(wallet, t.amount);
      const [fee, balance, allowance, nativeBalance] = await Promise.all([
        router.getFee(bridgeLane.destinationSelector, message), token.balanceOf(wallet),
        token.allowance(wallet, bridgeLane.router), p.getBalance(wallet)
      ]);
      requireFee(fee, t.maxFee);
      if (balance < t.amount) throw Error("Insufficient CCIP-BnM. Mint test tokens first.");
      if (nativeBalance <= fee) throw Error("Insufficient tBNB for fee and gas.");
      if (action === "quote") {
        quote = { wallet, ...t, fee, expires: Date.now() + 180000 };
        terms.textContent = [
          "Recipient on Sepolia: " + wallet,
          "Send " + formatUnits(t.amount, 18) + " CCIP-BnM",
          "Quoted fee " + formatUnits(fee, 18) + " tBNB · maximum " + formatUnits(t.maxFee,18) + " tBNB (gas additional)",
          "Available " + formatUnits(balance,18) + " CCIP-BnM · approval " + formatUnits(allowance,18),
          "Source router " + bridgeLane.router,
          "Destination token " + bridgeLane.destinationToken
        ].join("\n");
        approve.disabled = allowance === t.amount;
        send.disabled = allowance !== t.amount;
        status.textContent = "Review this route within 3 minutes.";
        return;
      }
      if (!quote || quote.wallet !== wallet || quote.amount !== t.amount || quote.maxFee !== t.maxFee || Date.now() >= quote.expires || fee > quote.fee)
        throw Error("Quote changed or expired. Check the route again.");
      if (action === "approve") {
        const tx = await writableToken.approve(bridgeLane.router, t.amount);
        status.textContent = "Approval submitted: " + tx.hash;
        await tx.wait(1,120000);
        if (await token.allowance(wallet, bridgeLane.router) !== t.amount) throw Error("Approval was not confirmed.");
        reset();
        status.textContent = "Exact approval confirmed. Check the route again before transferring.";
        return;
      }
      if (allowance !== t.amount) throw Error("Approve exactly this amount.");
      const gasLimit = await writableRouter.ccipSend.estimateGas(bridgeLane.destinationSelector, message, { value: fee });
      const gasPrice = (await p.getFeeData()).gasPrice;
      if (!gasPrice || nativeBalance < fee + gasLimit * gasPrice) throw Error("Insufficient tBNB for fee and estimated gas.");
      if ((await p.getNetwork()).chainId !== bridgeLane.chainId) throw Error("Wallet chain changed.");
      reset();
      const tx = await writableRouter.ccipSend(bridgeLane.destinationSelector, message, { value: fee });
      hashField.value = tx.hash;
      try { localStorage.setItem(storageKey, tx.hash); } catch { /* hash remains visible */ }
      showLinks(tx.hash);
      status.textContent = "Submitted on BSC testnet. Keep this hash and track delivery before sending again.";
      const receipt = await tx.wait(1,120000);
      if (receipt?.status !== 1) throw Error("Source confirmation unavailable. Track the original hash.");
      status.textContent = "Source confirmed. CCIP Explorer tracks final delivery on Ethereum Sepolia.";
    } catch (error) {
      reset();
      status.textContent = (error as Error).message;
    } finally {
      busy = fields.disabled = track.disabled = false;
    }
  }
  root.querySelectorAll<HTMLButtonElement>("button[data-action]").forEach(button => {
    button.onclick = () => { void run(button.dataset.action!); };
  });
}
