> Archived design and local simulation. Agent payments are paused. See the [current person-to-person flow](../README.md).

<p align="center">
  <img src="./vaultide.svg" width="100%" alt="A personal vault combines funds from a $2,000 wallet to pay a merchant 350 USDC." />
</p>

<h1 align="center">Vaultide</h1>

<p align="center"><strong>A personal liquidity pool for your AI agent</strong></p>

<p align="center"><em>“Pay this invoice. Keep my ETH. Stay under $400.”</em></p>

<p align="center">
  <a href="#quick-start">Try the simulator</a> ·
  <a href="#how-it-works">Follow a payment</a> ·
  <a href="../AGENTS.md">Build guide</a>
</p>

> **Project status** · [Liquidity Lab](../liquidity-lab.html) is a working offline simulator. The deterministic agent and payment model run locally. Encryption, live swaps and BSC testnet settlement are planned.

---

## Table of Contents

- [The Problem](#the-problem)
- [The Solution](#the-solution)
- [Core Features](#core-features)
  - [Pay from multiple assets](#pay-from-multiple-assets)
  - [Choose what you receive](#choose-what-you-receive)
  - [Provide liquidity](#provide-liquidity)
- [Why a personal LP token?](#why-a-personal-lp-token)
- [Technical Challenges](#technical-challenges)
- [Tech Stack](#tech-stack)
- [Quick Start](#quick-start)

---

## The Problem

You have **$2,000 in your wallet**. A supplier sends you an invoice for **350 USDC**. You ask your agent to pay it.

You have 100 USDC.

The rest is in BNB, SOL, ETH and tokenized NVIDIA. Now you have to decide what to sell, check the price, make the swap and come back to pay the invoice. If your agent needs to do this again tomorrow, how much of that decision are you comfortable handing over?

| Who | What gets in the way |
| --- | --- |
| A freelancer getting paid in USDC | You want to keep some cash and put the rest into ETH. You repeat the same swap after every payment. |
| A team running several agents | One agent runs out of funds while another sits on a balance it barely uses. Someone has to keep topping them up. |
| A wallet owner willing to trade | You'd exchange some USDC for ETH, but you need to keep enough cash for Friday's bills. |

These are the decisions we want the owner to make once and the wallet to enforce every time.

## The Solution

**Vaultide turns your wallet into a personal liquidity pool.** You choose the assets your agent can use, the balances it must leave alone and the people it can pay. The agent asks the vault to carry out a specific payment.

The idea is to give your agent enough information to pay the bill while keeping your portfolio and remaining budget private.

### How It Works

1. **You set the rules.** Pay this supplier up to $400 including fees. Use USDC first, then BNB and SOL. Leave ETH alone.
2. **Your agent submits the invoice.** The supplier wants exactly 350 USDC.
3. **The vault checks your rules.** It looks for a way to cover the missing 250 USDC within your budget.
4. **The supplier gets paid.** You get a receipt showing what the vault sold, what it cost and what you still own.

---

## Core Features

### Pay from multiple assets

The supplier only needs to accept USDC. Here's the default example in Liquidity Lab.

```mermaid
flowchart LR
    A["100 USDC on hand"] --> M["Supplier receives 350 USDC"]
    B["$150 of BNB"] --> S["Swap for 250 USDC"]
    C["$101.25 of SOL"] --> S
    S --> M
    S --> F["$1.25 fee"]
```

| Your wallet | Before | Used | After |
| --- | ---: | ---: | ---: |
| USDC | $100 | $100 | $0 |
| BNB | $150 | $150 | $0 |
| SOL | $550 | $101.25 | $448.75 |
| ETH · protected | $800 | $0 | $800 |
| Tokenized NVIDIA · no quote in this example | $400 | $0 | $400 |
| **Total** | **$2,000** | **$351.25** | **$1,648.75** |

The 0.5% example fee applies only to the $250 you need to convert. That's $1.25. **Your supplier gets 350 USDC. Your agent has $48.75 left in its budget.**

Try protecting SOL as well. Your wallet is still worth $2,000, but the agent can now use only $250. The payment fails.

### Choose what you receive

Your client pays you **500 USDC**. You want 60% in USDC and 40% in ETH.

The wallet keeps 300 USDC and sends 200 USDC for conversion. After a $1 fee, you receive **$199 worth of ETH**. Your client never needs to know your preferred split.

### Provide liquidity

Suppose someone wants to sell ETH for 80 USDC. You have 100 USDC and want to keep at least 20 for yourself. You could let your agent fill that trade and collect a fee.

| What happens next | Effect on your trade |
| --- | ---: |
| You earn 0.15% on 80 USDC | +$0.12 |
| The ETH you received falls 5% | −$4.00 |
| **Difference compared with keeping your USDC** | **−$3.88** |

This is why providing liquidity needs **separate permission**. Paying a bill spends money you intended to spend. Filling a trade changes which assets you own and which prices you’re exposed to.

The longer-term goal is to let willing wallet owners fill each other's trades without publishing how much inventory they have left.

---

## Why a personal LP token?

Imagine Alice deposits $10,000 in crypto and Bob deposits $10,000 in USDC. Alice's crypto falls by 50%. USDC holds at $1.

| Where they put the money | Alice owns | Bob owns |
| --- | ---: | ---: |
| One shared pool, split equally | $7,500 | $7,500 |
| Two personal vaults | $5,000 | $10,000 |

Bob loses $2,500 in the shared pool because he owns half of Alice's crypto too. With a personal vault, **each owner keeps the gains and losses on their own holdings**.

Vaultide's proposed personal liquidity provider token (**pLP**) records your share of your vault. In the invoice example, you start with 2,000 shares worth $1 each. The vault redeems 351.25 shares, leaving you with 1,648.75 shares. Their price can change as your assets rise or fall.

The supplier never has to accept pLP. They receive USDC.

---

## Technical Challenges

### Can the agent spend tokenized stocks?

If you permit the sale and a buyer offers an acceptable price, a supported stock token could help pay the invoice. The simulator gives NVIDIA a fixed **No route** label to demonstrate what happens when a quote is unavailable.

A real integration must check the specific token, trading venue and eligibility rules. [Ondo's NVDAon documentation](https://app.ondo.finance/assets/nvdaon) explains why holding a token and redeeming it directly with its issuer require different checks. We haven't verified a live NVDAon route for Vaultide.

### Who gets to see the balance?

We plan to use Zama's fully homomorphic encryption to check spending limits and reserves while those values stay encrypted. Here's the intended flow.

```mermaid
flowchart TD
    O["Owner sets private limits"] --> V["Vault checks the request on BNB Chain"]
    A["Agent submits an invoice"] --> V
    V -->|Declined| D["Agent sees a decline"]
    V -->|Approved| X["Exchange permitted assets"]
    X --> P["Verify the supplier received the full amount"]
    P --> R["Owner sees the funding breakdown"]
```

The agent would learn whether its request went through. Repeated attempts could still reveal a limit. Public deposits, withdrawals and timing could also expose parts of a payment, even with [confidential swaps](https://docs.near-intents.org/integration/distribution-channels/1click-api/quickstart/confidential-swaps).

### What if only one swap succeeds?

If BNB sells but the SOL quote expires, the supplier could still be short. The vault needs to track the proceeds, prevent another payment from spending them and either complete the invoice or return the available funds. **A payment counts as complete only when the supplier receives the full amount.**

---

## Tech Stack

| Component | Technology | Status |
| --- | --- | --- |
| Liquidity Lab | HTML, CSS and JavaScript | Runs locally in a browser |
| Private balances and spending rules | Solidity and [Zama on BNB Smart Chain testnet](https://www.zama.org/post/zama-developer-program-mainnet-season-6-build-confidential-finance-on-bnb-chain) | Planned first build |
| Agent payments | TypeScript reference model and deterministic CLI | Simulated locally |
| Cross-chain conversions | [NEAR Intents](https://docs.near-intents.org/resources/faqs.md) | Planned quote preview. NEAR Intents has no testnet deployment. |

The first testnet demo will use test assets on BNB Chain. A separate NEAR quote would show a possible conversion path. Executing it would require a live integration.

## Quick Start

1. Download [liquidity-lab.html](../liquidity-lab.html) and open it in your browser. No installation or wallet connection is needed.
2. In **Pay a merchant**, select **Simulate payment** for the prefilled 350 USDC invoice. Check the funding breakdown in **Payment history**. Select **Verify receipt** to compare the invoice with the simulated merchant credit.
3. Submit the next 50 USDC invoice without resetting. It should decline. The first receipt stays available, the vault holds $1,648.75 and the remaining budget stays at $48.75.
4. Select **Reset demo**, then **Edit vault**. Set the budget to $350 and save. Try the 350 USDC payment again. Including the conversion fee would exceed the limit.
5. Try **Receive funds**, **Provide liquidity** and **LP tokens** for independent examples. Move each slider to see the effect of changing the split or price.

On Windows, you can also launch the simulator from the project folder.

```powershell
Start-Process .\liquidity-lab.html
```

**Edit vault** changes balances through simulated deposits and owner withdrawals. It also lets you protect assets and revoke the agent. Edits preserve the current payment history and spending. Reloading or choosing **Reset demo** starts a fresh session. The other examples have no effect on the payment vault.

### Run the local build

The workspace was tested with Node.js 24.15.0, npm 11.13.0, TypeScript 5.9.3 and esbuild 0.28.2. Run these commands at the repository root. No credentials are needed.

```powershell
npm ci
npm test
npm run typecheck
npm run reference
npm run reference -- --owner
npm run reference --workspace @vaultide/web
```

The [reference model](../packages/core/src/index.ts) supplies both the [agent demo](../apps/agent/reference/demo.ts) and the [browser app](../apps/web/reference/main.ts). The reference build bundles the web source and model into the standalone HTML file. Edit the source and rebuild to change the simulator.

To run the optional offline browser checks with Playwright 1.65.1, install Chromium once or point `CHROMIUM_PATH` at an existing executable.

```powershell
npx playwright install chromium
npm run test:reference --workspace @vaultide/web
```

### Simulation boundaries

- All asset balances are fixed USD equivalents in integer cents. Mock tokens use two decimals and synthetic addresses under chain ID 97. The examples assume $1 per USDC and exclude gas, taxes and slippage. Fee calculations round half up. pLP has two decimals, with minting rounded down and redemption rounded up. The model rejects a partial withdrawal that would burn the last share and leave assets behind.
- The CLI prints the agent's limited outcomes by default. Add `--owner` to inspect funding, receipt evidence and budget in the same local process. The CLI uses an ephemeral Ed25519 key for local request checks. These signatures have no authority over an EVM wallet. The offline page calls the reference model directly.
- The browser exposes all simulated data to anyone who can inspect the page. Role checks and receipt matching demonstrate the intended behavior in plaintext. The merchant ledger is local and cannot prove a real transfer.
- Payments reserve funds and budget together. The model either settles the full invoice or releases the reservation. It has no asynchronous exchange, encrypted state, deployed contracts, SDK configuration or deployment command yet.

**What we want to learn first** is whether teams managing several agents spend less time refilling wallets. A month-long pilot would track manual top-ups, failed payments, fees and unwanted sales against a separate USDC wallet.

See [AGENTS.md](../AGENTS.md) for the implementation plan and acceptance tests.
