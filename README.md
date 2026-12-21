# Vaultide

**Pay a freelancer without showing them your portfolio.** The recipient can verify the confidential USDC that arrived. Your holdings, the assets you sold, your fee and your spending budget stay private inside one Zama-powered vault on BSC testnet.

[Watch the two-wallet demo](./demo/Vaultide-hidden-portfolio.mp4) · [English captions](./demo/Vaultide-hidden-portfolio.srt) · [Deployment and transactions](./deployments/hidden-testnet.json) · [Vault on BscScan](https://testnet.bscscan.com/address/0x1C41645617903ee7906Ec2eb092EF52bDEb04047) · [Test exchange](https://testnet.bscscan.com/address/0x796d8c87A819B5030B4A2Dd13EB6f19E638C5335)

## Try the public check first

Run the app locally and open **Check privacy**. Select **Example 1** and then **Example 2** without connecting a wallet. Compare the six transfer handles and the Zama permissions table. Both transactions confirmed. Confirmation alone does not prove payment.

| BSC testnet transaction | Bill | Recipient decrypted | Sender debit | Budget left |
| --- | ---: | ---: | ---: | ---: |
| [Block 149366936](https://testnet.bscscan.com/tx/0xf2c4fe395a3b5edaaff831037cd004e116abe58df48e3e1e356df6196abf063f) | 350 | 350 cUSDC | 351.25 | 48.75 |
| [Block 149367025](https://testnet.bscscan.com/tx/0xaee54a8f90813b6dbd4579c082408ee220fb81695e9d85f4670e187dde461974) | 50 | 0 cUSDC | 0 | 48.75 |

These test amounts are disclosed here and in the video on purpose. The script sent both payments. The recording reopens the transactions and decrypts the actual receipts with the two authorized wallets. Network waits are shortened.

The owner started with 2,000 test dollars and a 400 budget. The first bill used 100 cUSDC, 150 of test BNB and 101.25 of test SOL. That includes the 1.25 fee on the 250 shortfall. The vault kept all 800 of test ETH and 400 of test stock. The remaining portfolio and personal shares were both 1,648.75. The next bill exceeded the remaining budget. No further token debit or conversion fee occurred. Both calls cost testnet gas.

## Run locally

Tested with Node 24.15.0, npm 11.13.0, Solidity 0.8.30 (Cancun, via IR, optimizer 200), `@fhevm/solidity` 0.14.9, `@zama-fhe/sdk` 3.9.2 and ethers 6.17.0. Use the root lockfile.

```sh
npm ci
npm run build
node scripts/serve.mjs
```

Open [localhost](http://127.0.0.1:4173/). The public checker uses BSC testnet RPC. Wallet operations use an injected wallet on chain 97 and Zama's relayer. The browser never needs a private key pasted into the app. The fixed-rate payment flow does not require CoinGecko.

### Pay with two disposable test wallets

1. **Recipient** — Connect BSC testnet, open **Payments → Request**, create an invoice and share the link privately. The URL fragment contains the amount, a random reference and the recipient address. Anyone with the link can read it. Confirm the details with your counterparty.
2. **Sender** — In a separate browser profile, connect a wallet with test BNB for gas. Under **My assets**, create a personal vault or load your saved address. Creation deploys four confidential test tokens, then the vault and its dedicated exchange. Record the vault address.
3. **Fund and protect** — Fund test assets, decrypt holdings, check **Protect** for ETH and any other assets to keep, set reserves, order and period budget, then save. Confirm each wallet prompt. The browser publicly wraps a fixed 3,000 test USDC into the exchange and moves a private portion of up to 1,000 into the vault. The recorded script used a 1,100 test USDC top-up. Each other asset has a confidential mint, including zero deposits.
4. **Send** — Open or paste the request under **Send**. Check the address and amount. Choose **Encrypt & send**, then **Check this payment**. Save the transaction hash. If confirmation is delayed, check the original reference before starting another payment. The contract rejects duplicate references per vault.
5. **Verify** — The recipient opens **Receipt**, enters the confirmed transaction hash and optionally pastes the original request to check the amount, reference and address. Decrypt before providing the service. A zero receipt means unpaid. The owner can also see the funding breakdown. Use **Lock private view** when finished.

## What the contracts do

- [HiddenPortfolio](./contracts/hidden/HiddenPortfolio.sol) holds five distinct confidential token balances. Zama FHE computes eligible balances, conversion fees, budget checks and encrypted selections. The app implements full protection through an encrypted maximum reserve. Private payment amounts use six decimal places. The owner can withdraw test assets and change reserves. An active period cannot be refilled by editing the policy.
- [HiddenAsset and HiddenExchange](./contracts/hidden/HiddenAsset.sol) implement four synthetic test tokens and a vault-specific prefunded exchange. Each test unit represents one test dollar. The exchange pays the shortfall in [confidential test USDC](https://testnet.bscscan.com/address/0xbD875FBC6048461f703691793049Da082CeF9e78). The vault charges 0.5% of the shortfall, rounded half up to the nearest micro-unit. Shares are nontransferable personal accounting units. There is no external liquidity market or real stock custody.
- Each valid payment attempt sends all four non-USDC legs to the exchange, moves cUSDC from the exchange to the vault and transfers cUSDC from the vault to the payee. Unused legs carry encrypted zero. A private budget or liquidity failure selects zero throughout. The payment event contains a reference, recipient and encrypted receipt handle. Invalid public inputs, missing policy, expiry and replay can still revert.
- The receipt derives from the amount returned by the confidential token. The [browser](./apps/web/hidden.ts) checks contract code, transaction sender, event, stored receipt and token transfer path. Only authorized decryption establishes the amount. The [public checker](./scripts/check-hidden.mjs) checks deployed bytecode, both event layouts, raw token balances, holdings, reserves, legs, fees, shares and receipt permissions. It samples the owner, payee, one unrelated address and public decryption.

## Privacy boundaries

| Reader | What they can learn |
| --- | --- |
| Sender | Own portfolio, reserves, budget, fees, shares, sale breakdown and receipt |
| Recipient | Amount transferred to them and their own token balance. No sender holdings, funding legs, fees or remaining budget |
| Other client or observer | Public addresses, reference, timing, gas, token contracts, encrypted handles, order, stock permission, expiry, public wrapping and withdrawal asset |

**Address reuse can link clients.** The app does not anonymize counterparties. Use separate wallets per client to reduce linkage. Common funding sources may still connect them. Gas can differ between transactions. Public balances outside this vault and past public demos stay visible. Keep decrypted screens and invoice links private. The app stores the vault address and last payment reference locally.

## Verify the build and evidence

```sh
npm test
npm run typecheck
npx playwright install chromium
npm run test:browser
npm run check:hidden
```

Build before checking bytecode. The public audit needs no wallet. For the original demo operator, `npm run verify:hidden` rechecks the recorded transactions using both demo wallets for Zama user decryption. It expects the recorded end state. `npm run demo:hidden` is a transaction-sending, resumable script bound to the original demo addresses and manifest. It has a 0.005 tBNB gas cap. Use the browser deployment steps above for a fresh wallet pair.

The operator scripts use only the ignored root `.env` with `BSC_TESTNET_RPC_URL`, `DEPLOYER_PRIVATE_KEY` and `RECIPIENT_PRIVATE_KEY`. Use disposable testnet keys only. Never commit this file or include it in a website build.

## Other tools

**Public tools** contains separate price estimates, public swaps, allocation and cross-chain experiments. These do not settle confidential vault payments. CoinGecko prices are indicative. See the [older demos](./docs/previous-demos.md), [offline teaching example](./liquidity-lab.html) and [submission checklist](./docs/submission-readiness.md). This is an unaudited testnet prototype. Do not send real funds.
