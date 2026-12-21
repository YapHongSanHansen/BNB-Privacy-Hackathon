# Paying from a portfolio and splitting income

Run `npm ci` and `npm run dev` from the repository root with Node.js 24. Open [Vaultide](http://127.0.0.1:4173/). The price planner, offer estimates and cross-chain discovery work without a wallet. The contract actions use a browser wallet on BSC testnet, chain 97, and require tBNB for gas. The [portfolio, exchange and allocation vault](../deployments/portfolio-testnet.json) are deployed separately from the [confidential USDC vault](../deployments/bsc-testnet.json).

## Reopen the confirmed results

Open **Testnet receipts** and select **Check receipt on BSC** under each bill. **Read live balances** queries the current holdings and pLP at a single block. The [recording](../demo/Vaultide-portfolio-testnet.mp4) shows these public checks. The two [recorded requests](../deployments/portfolio-payments.json) used a 30-minute period with a budget of 400. The wallet script confirmed 48.75 remaining through owner-only decryption after both payments. Gas totaled 0.0008976229 tBNB for the deployments and 0.0002756448 tBNB for the six demo transactions.

The demo owner can select **Load portfolio** to reopen the existing vault. Its one-time example funding has already been used. Under **Receive & earn**, select **Use deployed demo** and **Read vault** for the separate allocation contract. Its split configuration passed a read-only simulation. No allocation or liquidity transaction is shown in the video.

## Compare market prices

Open **Private payments → Send**, enter 350 and expand **Explore multi-asset funding**. Enter available balances after reserves and commitments, for example 100 USDC, 0.25 BNB and 5.5 SOL. Set the maximum debit to 400. Change the order or protect SOL to see which assets are needed. The market determines how many tokens are required.

The [price service](../scripts/prices.mjs) requests a fixed set of six [CoinGecko IDs](https://docs.coingecko.com/reference/simple-price) with USD prices and update timestamps. It caches responses for a minute and excludes prices five minutes old or older. The browser calculates the allocation in integer units, accounting for the USD value of USDC. It sends no portfolio quantities or wallet addresses to CoinGecko. NVDAon and PAXG are watch-only. The estimate includes an illustrative 0.5% fee on the shortfall. It cannot authorize a trade.

If you see [error 10010 or 10011](https://docs.coingecko.com/docs/errors-and-rate-limits), check the plan in the single root `.env`. Pro keys use `pro-api.coingecko.com` and the `x-cg-pro-api-key` header. Demo keys use `api.coingecko.com` and `x-cg-demo-api-key`. Check the result with `npm run prices`.

## Reproduce the 350 payment with a fresh owner wallet

1. In **Portfolio**, connect the sender wallet. Choose **Deploy exchange & vault**, confirm both transactions, and save the address. Choose **Fund test example** once. Each six-decimal test unit represents one dollar of value. For example, 150 BNB units here represent $150 of BNB value. No native BNB or Solana assets are transferred.
2. Keep ETH protected, leave stock permission off and use USDC, BNB and SOL in that order. Save the rules. Start a one-day budget of 400 with a minimum of 0. A period cannot be reset before it expires.
3. Enter the other wallet's address, 350 due and 351.25 maximum debit. **Preview funding** should show 100 USDC, 150 BNB and 101.25 SOL. The exchange supplies 250 vUSDC for 251.25 in other test units. The fee is charged once.
4. Choose **Request decision** and save the reference. After confirmation, choose **Verify decision & settle**. The vault locks while the request is active. If verification is delayed, refresh and check the same reference. Retry finalization only after checking its status. The owner can cancel a pending payment.
5. After settlement, check for 1,648.75 pLP and use **Decrypt limits** to check for 48.75 remaining. The recipient can paste the finalization transaction hash under **Verify a portfolio receipt** and compare the vault, token, amount, recipient and reference with the agreed payment. The app checks the settlement event and token transfer logs.
6. Choose **New payment reference** for the next bill. Request 50 with a cap of 50.25. The same period should decline it without a further transfer, budget deduction or share burn.

The [vault](../contracts/v2/PortfolioVault.sol) restricts encrypted budget and minimum handles to the contract and owner. Its decision is publicly decryptable. Amounts, holdings, shares, funding rules, reserve amounts, addresses, timing and transfers are public and may allow observers to infer limits. Use **Private payments** for the deployed confidential payment example.

The [exchange](../contracts/v2/PortfolioExchange.sol) is a test venue with fixed prices. The NVIDIA stand-in requires permission, test transfer eligibility and an unexpired route. Try **Test exchange controls** to vary those conditions. No issuer eligibility is checked for real securities. Shares are internal to each vault. Deposits round shares down and redemptions round up. Dust deposits that mint zero shares are rejected. Only a full withdrawal may burn the last share.

## Receive and offer liquidity

Use two browser profiles. In **Receive & earn**, the recipient deploys a separate [allocation vault](../contracts/allocation/AllocationVault.sol), saves a 40% ETH split and funds its test exchange. Share the vault address with the payer. The payer loads it, mints 500 invoice test USDC, then chooses **Pay & allocate**. Keep the receipt reference identical on retries. Only payments through this function trigger allocation. Direct token transfers and Portfolio payments do not trigger it.

The expected split keeps 300 USDC and converts 200 at a fictional $2,000 per ETH. After a 1 USDC fee, 0.0995 test ETH arrives. If the exchange lacks inventory, all 500 remain in USDC. For other amounts, the split rounds down to token units, leaving the residual in USDC. The receipt event records conversion rounding cost.

For an isolated offer, start a fresh allocation vault and deposit 100 USDC. Set a floor of 20 and offer 80 at 15 basis points. Choose bounds that include 2,000 and set expiry. Have the second wallet load the vault and fill 80. The fee is 0.12 USDC. A hypothetical 5% drop reduces the new ETH value by 4, leaving a difference of −3.88 versus holding USDC before gas. The price scenario is illustrative. The offer is opt-in and reserved inventory is unavailable to ordinary owner payments.

## Cross-chain preview

Load supported EVM assets in **Cross-chain**. The [1Click integration](../integrations/near/preview.ts) uses [confidential dry-run quotes](https://docs.near-intents.org/integration/distribution-channels/1click-api/quickstart/confidential-swaps). It sends the selected assets and input amount with placeholder addresses. Asset discovery works without a credential. Quotes require a server-side `NEAR_1CLICK_JWT`. [NEAR Intents has no testnet](https://docs.near-intents.org/resources/faqs.md). This tab never requests a deposit, signs a transaction or moves BSC test funds.

## Verification limits

Run `npm run test:contracts` for local EVM checks. Portfolio and allocation probes exercise real contract bytecode for public operations. A [separate settlement probe](../contracts/test/SettlementProbe.sol) substitutes plaintext test arithmetic in memory to exercise the two-payment example. The web build always uses the real Zama library. The deployed version accepted encrypted inputs and verified both public decisions on BSC testnet. Run `npm run verify:portfolio` to check the deployments. `npm run verify:portfolio-payments` also requires the demo wallets and checks the current state against that recorded run.
