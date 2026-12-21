# Building Vaultide

Use this guide for Vaultide work in this workspace. Read [README.md](./README.md) for the user story and open [liquidity-lab.html](./liquidity-lab.html) for the reference scenarios. The other research datasets and project archives in this folder are independent of the app.

## Starting point and first deliverable

The existing HTML is a self-contained teaching tool. Its JavaScript sees all values in plaintext, assumes fixed prices and resets after each example. There is no deployable protocol or package manifest yet. Preserve the offline example as a reference.

Build one complete flow first. An owner funds a vault, protects ETH, sets a private budget and authorizes an agent to pay a specific merchant. The agent requests 350 units of test USDC. The owner sees the funding breakdown. The merchant can verify receipt. A second request above the remaining budget moves no funds.

Use BNB Smart Chain testnet for the first onchain demo. Start with a deterministic agent client so the same payment can be reproduced without an LLM. A natural language client can translate requests later. The vault must enforce the same rules for every client.

## Suggested project layout

These paths describe proposed work. If a compatible scaffold exists when you start, use its conventions.

| Path | Responsibility |
| --- | --- |
| `packages/core/` | Shared amount types, quote validation, deterministic arithmetic and example fixtures |
| `contracts/` | Solidity vault, encrypted policy checks, share accounting, test tokens, settlement adapter and contract tests |
| `apps/web/` | Owner controls, agent request view, merchant receipt and network labels |
| `apps/agent/` | Scoped payment client, request signing, status polling and retry handling |
| `integrations/near/` | Optional 1Click quote preview for supported networks and assets |
| `deployments/` | Chain IDs, public contract addresses, deployment transactions and reproducible demo evidence |

For a fresh build, use TypeScript and a package workspace with a lockfile. Start contracts from a current [Zama tutorial or template](https://www.zama.org/post/zama-developer-program-mainnet-season-6-build-confidential-finance-on-bnb-chain). Verify the published BSC testnet configuration before deploying. Record the exact compiler, toolchain and SDK versions that work together. Provide an example environment file with placeholders and keep private keys and credentials outside version control.

## 1. Reproduce the economics locally

Implement a pure reference calculation before connecting a wallet. Use integer token units and explicit decimals. Use cents for the teaching fixtures and basis points for fees. Never use floating point for settlement. Identify assets by chain and contract address. A symbol alone is ambiguous.

For the reference payment, use USDC first, then BNB, SOL and ETH. Skip protected assets and assets without an accepted route. Subtract per-asset reserves and outstanding commitments before allocating anything. The first fixture uses zero reserves. A tokenized stock with explicit permission and a valid test quote can be added to the order.

```text
direct USDC  = min(eligible USDC, requested output)
shortfall    = requested output - direct USDC
example fee  = round_half_up(shortfall × 50 / 10,000)
wallet debit = requested output + example fee
```

For 35,000 cents due and 10,000 cents in USDC, the shortfall is 25,000 cents. Charge 125 cents once. Source the remaining 25,125 cents from BNB and SOL. In a real quote, use the quoted input, fees and minimum output. Never add the example fee to a quote that already includes it.

Keep vault ownership separate. For a vault with outstanding shares, share price equals the current value of its assets divided by outstanding shares. Mint deposits at the pre-deposit price and redeem enough shares to cover the actual finalized debit including fees. Round shares minted down and required shares up, with an explicit dust policy. Initialize an empty vault at $1 per share for the demo. Reject stale prices and stop new issuance if outstanding shares have zero backing. Test the last withdrawal and subsequent reinitialization.

Treat pLP as an internal, nontransferable claim scoped to one vault in the first build. Keep the owner's withdrawal permission separate from the agent's payment permission. The merchant receives the requested asset. Opening another vault must never dilute the first owner's shares.

## 2. Implement private authorization

Give the owner control over the agent identity, approved recipients, permitted assets, funding order, minimum reserves, fee ceiling, budget period, expiry, pause and revocation. Set the worked example's budget to $400 for one period. Charge every successful payment in that period against the same balance. Bind pending reservations to their period and policy version.

Each signed request should identify the chain, vault contract, agent, policy version, unique request ID, recipient, output token, exact output amount, maximum total debit, quote commitment and deadline. Reject a changed recipient, expired quote, reused authorization or wrong chain. Retrying the same ID must return the existing result without executing twice.

| Party | Intended access |
| --- | --- |
| Owner | Own holdings, pLP, policy, spending history and funding breakdown |
| Agent | Assigned request, public constraints needed to execute it and a limited outcome |
| Merchant | Own invoice, amount received and settlement evidence |
| Swap provider | Only the leg and terms needed to quote or fill the exchange |
| Public observer | Public addresses, timing, visible transfers and any deliberately disclosed fields |

Use Zama to compare encrypted balances, reserves and remaining budget and to conditionally update state. Validate encrypted inputs and configure ciphertext permissions for each authorized reader and contract. Keep the plaintext reference calculator in tests or the owner's client. Sending the portfolio to a backend for planning would expose it there.

For the first encrypted build, start with a fixed set of test assets and fixed test prices. Keep the invoice and merchant public if needed and document that choice. Compute permitted debits in the contract. Use encrypted selection for private conditions. If execution needs a public decision, disclose only the necessary result through a verified decryption flow and bind it to the request. Expire pending requests and recheck revocation before committing. Limit repeated probes and avoid exposing private failure reasons to the agent.

An [ERC-7984 operator](https://docs.openzeppelin.com/confidential-contracts/token) can move an owner's entire token balance during its authorization window. Keep broad operator rights away from the agent. Restrict external calls to approved adapters and selectors. Test access controls from unrelated wallets as well as the intended readers.

## 3. Settle a payment on BSC testnet

1. Fund the test vault and a test exchange with test tokens. Use confidential test USDC and clearly labeled stand-ins for BNB, SOL and ETH. Record rates, decimals and liquidity. A test representation of SOL does not prove a Solana transfer.
2. Validate the request, available funds, conversion terms and total cost. Reserve the required assets and budget together. Prevent concurrent requests from spending the same funds.
3. Convert permitted inputs and pay the exact output to the bound recipient. Prefer one atomic local settlement where supported. For asynchronous steps, track pending funds explicitly.
4. Verify the merchant's actual receipt using token-level evidence. A successful transaction can still move zero confidential tokens. For encrypted amounts use an authorized receipt or verified equality result. Finalize shares and budget exactly once against the actual debit.
5. On a rejection before execution, release reservations and leave balances unchanged. For partial execution, record received assets and unresolved amounts, reconcile before retrying and return recoverable assets to the vault. Never report a refund until confirmed.

Use distinct states for requested, reserved, executing, settled, declined, expired, recovery pending and refunded. Show the user which funds are committed. If a transaction times out, look up the original request before retrying. Include an owner withdrawal path for uncommitted assets.

## 4. Extend the product

- **Receive funds.** Start with a confirmed incoming transfer. Split it according to the recipient's percentages, which must total 100%. Account for fees, rounding and residual balances. Show any unconverted assets if a route fails.
- **Tokenized stocks.** Test a mock stock with three independent checks for owner permission, transfer eligibility and an executable quote. Show which condition is missing to the owner. The HTML's fixed NVIDIA exclusion is a teaching example. Review [issuer conditions](https://app.ondo.finance/assets/nvdaon) for each real instrument and verify token addresses, venue support and quote expiry before claiming support.
- **Provide liquidity.** Require a separate owner opt-in. Set inventory limits, accepted assets, price bounds, minimum fee and quote expiry. Reserve offered inventory against competing payments. Compare the resulting holdings with simply keeping the original assets. Report fees, execution costs and inventory gains or losses separately.
- **Cross-chain routes.** Use [NEAR 1Click confidential swaps](https://docs.near-intents.org/integration/distribution-channels/1click-api/quickstart/confidential-swaps) for an optional quote preview. Check supported assets first. [NEAR Intents has no testnet](https://docs.near-intents.org/resources/faqs.md) and its [Agent API](https://docs.near-intents.org/integration/agent-api/overview) is a mainnet beta. Keep the preview independent of BSC testnet funds. Public deposits and payouts can reveal amounts and timing. Never present a quote as a completed cross-chain payment.

## Acceptance tests

Run these first against the reference model and then against the relevant implementation as each feature lands. Reset the fixture between cases unless a case explicitly depends on a previous payment.

| Case | Expected observation |
| --- | --- |
| Default payment | Use $100 USDC, $150 BNB and $101.25 SOL. Merchant gets 350 USDC. Portfolio is $1,648.75. Budget left is $48.75. |
| Second bill for $50 in the same period | Decline. The first payment remains settled. No further debit. |
| Budget exactly $350 | Decline because the $1.25 fee exceeds the cap. |
| Protect SOL and ETH with no stock quote | Only $250 eligible. Decline without selling BNB. |
| Separate stock fixture | With only $100 USDC and $400 of eligible mock stock, sell $251.25 of stock for the $350 bill at the example rate. Remove permission or the quote and verify rejection. |
| Concurrent requests or replay | The same funds cannot be reserved twice. Replaying a settled request creates no additional transfer or share burn. |
| Wrong recipient, stale price or revoked agent | Reject before committing funds. Recheck a pending request after policy changes. |
| Exchange delivers less than promised | No paid receipt. Revert atomically or show recovery pending until balances reconcile. |
| Unauthorized reader | Cannot decrypt another vault's balances or limits. Inspect logs, browser requests and errors for plaintext leaks. |
| Receive 500 USDC, convert 40% | Keep 300 USDC and receive $199 worth of ETH after the $1 fee. |
| Offer 80 USDC, keep 20, ETH falls 5% | Earn $0.12 and lose $4 on new ETH. Net difference from holding USDC is −$3.88. |
| Two independent vaults | A 50% fall in Alice's $10,000 crypto position leaves Bob's $10,000 USDC position intact. |

## Handoff

Document working install, local run, test and deployment commands when the scaffold exists. Label each demonstrated feature as simulated, testnet, quote only or live. Attach public contract addresses, transaction hashes and reproducible receipt checks for testnet claims. Explain which fields remain public and who can decrypt each private value. Update [README.md](./README.md) when the working flow changes.

For a [Zama Season 6 submission](https://www.zama.org/post/zama-developer-program-mainnet-season-6-build-confidential-finance-on-bnb-chain), prepare the BSC testnet deployment, hosted demo, contract and frontend source, setup documentation, three-minute walkthrough and X thread or article. Demonstrate one approved and one declined payment, then show what an outside observer can learn.
