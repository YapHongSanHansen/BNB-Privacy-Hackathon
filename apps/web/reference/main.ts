import {
  ASSETS, ASSET_METADATA, createDefaultVault, createRequest, deposit,
  getMerchantReceipt, portfolioValue, setHoldingPolicy, simulateLiquidity,
  simulateReceipt, submitPayment, updatePolicy, withdraw,
} from "../../../packages/core/src/index.ts";

const el = (id: string) => document.getElementById(id)!;
const field = (id: string) => el(id) as HTMLInputElement;
const dialog = (id: string) => el(id) as HTMLDialogElement;
const text = (id: string, value: string) => { el(id).textContent = value; };
const units = (n: bigint) => (n / 100n).toString() + "." + (n % 100n).toString().padStart(2, "0");
function format(n: bigint, unit = "$") {
  const abs = n < 0n ? -n : n;
  return (n < 0n ? "−" : "") + unit + (abs / 100n).toLocaleString("en-US") + units(abs).slice(-3);
}
function readCents(id: string) {
  const input = field(id);
  const match = /^(\d{1,8})(?:\.(\d{1,2}))?$/.exec(input.value.trim());
  if (!match) {
    input.setAttribute("aria-invalid", "true");
    input.focus();
    throw new Error("Enter a nonnegative amount with up to eight digits and two decimal places.");
  }
  input.removeAttribute("aria-invalid");
  return BigInt(match[1]) * 100n + BigInt((match[2] ?? "").padEnd(2, "0"));
}

let vault = createDefaultVault();
const symbol = (asset: string): string => ASSET_METADATA[asset].symbol;
const glyphs: Record<string, string> = {
  USDC: '<path d="M14 7h-3a2.5 2.5 0 0 0 0 5h2a2.5 2.5 0 0 1 0 5H9m3-12v2m0 10v2M7 6a8 8 0 0 0 0 12M17 6a8 8 0 0 1 0 12"/>',
  BNB: '<path d="m12 4 3 3-3 3-3-3zM4 12l3-3 3 3-3 3zm10 0 3-3 3 3-3 3zm-2 2 3 3-3 3-3-3z"/>',
  SOL: '<path stroke-width="2.6" d="M7 7h12M5 12h12M7 17h12"/>',
  ETH: '<path d="m12 3 5 9-5 3-5-3zM7 15l5 6 5-6m-5-12v12"/>',
  NVDA: '<path d="M4 12q8-10 16 0-8 10-16 0Z"/><circle cx="12" cy="12" r="2.5"/>',
};
function icon(name: string) {
  return '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="var(--paper)" stroke-width="1.3"><circle cx="12" cy="12" r="12" fill="currentColor" stroke="none"/>' + glyphs[name] + '</svg>';
}

function render() {
  text("total", format(portfolioValue(vault)));
  text("remaining", format(vault.policy.budgetRemaining));
  text("limit", "of " + format(vault.policy.budgetLimit) + " this period");
  text("plp", format(vault.shares, "") + " pLP");
  text("auth", vault.policy.revoked ? "Revoked" : "Authorized");
  el("holdings").innerHTML = vault.holdings.map(h => {
    const name = symbol(h.asset);
    const rule = !h.route ? "No route" : h.protected ? "Protected" : h.asset === ASSETS.USDC ? "Direct" : "Swap";
    return `<tr><td><div class="asset">${icon(name)}${name}</div></td><td>${rule}</td><td>${format(h.balance)}</td></tr>`;
  }).join("");

  const records = el("records");
  if (!vault.requests.length) return;
  records.replaceChildren();
  for (const { request, result } of [...vault.requests].reverse()) {
    const entry = document.createElement("div");
    entry.className = "entry";
    const paid = result.status === "settled";
    const merchant = request.recipient === vault.policy.recipient ? "Harbor Supply" : "Other merchant";
    const heading = document.createElement("div");
    heading.className = "line";
    heading.innerHTML = `<b>${format(request.outputAmount, "")} USDC · ${merchant}</b>
      <b class="${paid ? "good" : "bad"}">${paid ? "Settled" : "Declined"}</b>`;
    const breakdown = document.createElement("small");
    entry.append(heading, breakdown);
    if (paid) {
      const receipt = document.createElement("button");
      receipt.textContent = "Verify receipt";
      receipt.onclick = () => verify(request.id);
      heading.append(receipt);
      const legs = result.funding.map(f => format(f.amount) + " " + symbol(f.asset));
      breakdown.textContent = legs.join(" + ") + " = " + format(result.totalDebit) + " debited, including a " + format(result.fee) + " fee.";
    } else {
      breakdown.textContent = result.reason + ". No funds moved.";
    }
    records.append(entry);
  }
}

function verify(id: string) {
  const proof = getMerchantReceipt(vault, id, vault.policy.recipient);
  if (!proof) {
    text("details", "No matching merchant credit was found.");
  } else {
    el("details").innerHTML = `<strong>${format(proof.amount, "")} ${symbol(proof.asset)}</strong>
      <b class="good">Simulated credit verified</b><p>Harbor Supply · ${proof.requestId}</p>
      <p>Merchant address<br>${proof.recipient}</p><p>Checked against the local merchant ledger. This receipt has no onchain transaction.</p>`;
  }
  dialog("proof").showModal();
}
el("close").onclick = () => dialog("proof").close();
el("invoice").onsubmit = event => {
  event.preventDefault();
  text("error", "");
  text("feedback", "");
  try {
    const amount = readCents("amount");
    if (!amount) {
      field("amount").focus();
      throw new Error("Enter an invoice amount above zero.");
    }
    const id = "INV-" + String(vault.requests.length + 1).padStart(3, "0");
    const recipient = field("merchant").value === "approved" ? vault.policy.recipient : "0x" + "9".repeat(40);
    const outcome = submitPayment(vault, createRequest(vault, id, amount, { recipient }));
    vault = outcome.vault;
    render();
    const paid = outcome.result.status === "settled";
    el("feedback").className = paid ? "good" : "bad";
    text("feedback", paid
      ? "Settled. " + format(outcome.result.totalDebit) + " debited. See the receipt below."
      : "Declined. " + outcome.result.reason + ". No funds moved.");
    if (paid && vault.requests.length === 1) field("amount").value = "50";
  } catch (error) { text("error", (error as Error).message); }
};

el("setup").onclick = () => {
  text("configError", "");
  el("deposits").innerHTML = vault.holdings.map((h, i) =>
    `<div class="line"><label for="fund${i}">${symbol(h.asset)} ($)</label>
    <input id="fund${i}" aria-describedby="configError" inputmode="decimal" required maxlength="12" value="${units(h.balance)}">
    ${h.route ? `<label class="check"><input type="checkbox" id="protect${i}" aria-label="Protect ${symbol(h.asset)}" ${h.protected ? "checked" : ""}>Protect</label>` : "<small>No route</small>"}</div>`
  ).join("");
  field("budget").value = units(vault.policy.budgetLimit);
  field("authorized").checked = !vault.policy.revoked;
  dialog("editor").showModal();
};
el("cancel").onclick = () => dialog("editor").close();
el("settings").onsubmit = event => {
  event.preventDefault();
  try {
    let next = vault;
    for (const [i, h] of vault.holdings.entries()) {
      const delta = readCents("fund" + i) - h.balance;
      if (delta > 0n) next = deposit(next, h.asset, delta, vault.owner);
      if (delta < 0n) next = withdraw(next, h.asset, -delta, vault.owner);
      if (h.route) next = setHoldingPolicy(next, h.asset, { protected: field("protect" + i).checked });
    }
    vault = updatePolicy(next, { budgetLimit: readCents("budget"), revoked: !field("authorized").checked });
    dialog("editor").close();
    text("error", "");
    el("feedback").className = "";
    text("feedback", "Vault updated. Previous payments still count toward this budget.");
    render();
  } catch (error) { text("configError", (error as Error).message); }
};

function examples() {
  const rate = (id: string) => {
    text(id + "Value", field(id).value + "%");
    return BigInt(field(id).value) * 100n;
  };
  const figure = (label: string, n: bigint) => `<figure>${label}<strong>${format(n)}</strong></figure>`;
  const receive = simulateReceipt(50000n, rate("split"));
  el("received").innerHTML = figure("USDC retained", receive.usdc) + figure("ETH received", receive.ethValue) + figure("Conversion fee", receive.fee);
  const trade = simulateLiquidity(8000n, 10000n, 2000n, rate("move"));
  el("comparison").innerHTML = figure("Fee earned", trade.fee) + figure("ETH price effect", trade.inventoryChange) + figure("Difference vs. holding", trade.netDifference);
  const bob = 1000000n;
  const alice = bob * (10000n - rate("drop")) / 10000n;
  el("isolation").innerHTML = figure("Shared pool · each", (alice + bob) / 2n) + figure("Alice’s vault", alice) + figure("Bob’s vault", bob);
}

for (const tab of document.querySelectorAll<HTMLButtonElement>("nav button")) {
  tab.onclick = () => {
    document.querySelector("[aria-current]")?.removeAttribute("aria-current");
    tab.setAttribute("aria-current", "page");
    for (const section of document.querySelectorAll("section")) section.hidden = section.id !== tab.getAttribute("aria-controls");
  };
}
for (const slider of document.querySelectorAll<HTMLInputElement>("[type=range]")) slider.oninput = examples;
el("reset").onclick = () => location.reload();
el("waves").innerHTML = Array.from({ length: 36 }, (_, i) =>
  `<path d="M0 ${180 + i * 2} C160 ${180 - i * 7},230 ${-130 + i * 12},500 ${80 - i * 4}"/>`
).join("");
render();
examples();
