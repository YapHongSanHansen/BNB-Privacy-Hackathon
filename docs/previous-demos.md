> Historical instructions for the retired split payment screens. Use the [current private portfolio guide](../README.md) for the deployed confidential flow. Old public balances and recordings remain visible.

# Vaultide

**Get paid without publishing your rate onchain.** A freelancer sends a client a payment request. The client pays from a personal vault on BSC testnet. Both can verify how much arrived. Anyone else can look up the transaction, see who interacted and inspect an encrypted receipt handle.

## Multi-asset testnet demo

[Watch the new portfolio recording](../demo/Vaultide-portfolio-testnet.mp4) · [Captions](../demo/Vaultide-portfolio-testnet.srt) · [Deployment addresses](../deployments/portfolio-testnet.json) · [Payment evidence](../deployments/portfolio-payments.json)

**Check the receipts yourself.** Open **Testnet receipts** in the app and check both payments. No wallet is required. The page reads the deployed contracts, matches the finalization events to the token transfers and can query current holdings. The video shows these live reads after the test wallets completed the transactions through a local script. The test figures below are deliberately disclosed.

| Bill | Recipient received | Actual debit | Owner-decrypted budget left | BSC evidence |
| --- | --- | --- | --- | --- |
| 350 vUSDC | 350 | 351.25 | 48.75 | [Settled at block 149224710](https://testnet.bscscan.com/tx/0xa4e2ed06e5f4947ce5f3e08eade9bd49f57e1bb471f3c71bc03ed337460ccdac) |
| 50 vUSDC | 0 | 0 | 48.75 | [Declined at block 149224747](https://testnet.bscscan.com/tx/0x09a561810c63fad32b43eab40bc5a936b142a032a1c99bce56ebc703fb3c5d52) |

The owner started with 2,000 test units and a budget of 400. The vault used 100 USDC, 150 BNB and 101.25 SOL in test value, preserving all 800 ETH units. After the payment and the decline, 1,648.75 personal shares remained. The encrypted checks use Zama. The portfolio balances, asset choices, addresses and transfer amounts are public. The older confidential USDC vault below hides the payment amount too.

## What you can try

[Watch the one-minute portfolio preview](../demo/Vaultide-planner.mp4) · [Captions](../demo/Vaultide-planner.srt). This silent browser recording uses live prices, entered balances and example allocations. No wallet was connected and no trades were sent.

**Private payments** and **Portfolio** have separate confirmed testnet payments. **Receive & earn** has a deployed allocation vault. Each vault uses separate assets. Do not send tokens from one demo into another.

| Feature | Where to try it | Evidence and limits |
| --- | --- | --- |
| Multi-asset payments and automatic conversion | Portfolio | Testnet verified exact vUSDC delivery and a 0.5% fee on the shortfall. The exchange uses fixed test values. |
| Asset protection and funding priority | Portfolio | USDC first, then your choice of order. Keep entire assets or reserve a minimum per asset. The rules are public. |
| Private spending budget | Portfolio | Zama encrypts the period budget and aggregate minimum. Both encrypted decisions and the remaining budget were verified on BSC testnet. |
| Personal LP shares | Portfolio | Internal, nontransferable shares belong to one vault. Deposits mint shares and payments and withdrawals burn them. |
| Receive and auto-allocate | Receive & earn | Local EVM tests cover a USDC / ETH split and keeping the full payment in USDC if conversion fails. |
| Provide liquidity | Receive & earn | Opt in to a public, time-limited test offer. Inventory, price bounds, fees and reserve limits are enforced separately. |
| Tokenized stocks | Portfolio and funding estimate | Test NVIDIA token requires permission, eligibility and a current test route. Real NVDAon and PAXG prices are for monitoring only. |
| Cross-chain conversions | Cross-chain | Live NEAR asset discovery. Authenticated dry-run preview only. No cross-chain execution. |

For **live price estimates** open **Private payments → Send → Explore multi-asset funding** or **Portfolio → Compare live CoinGecko prices**. The calculator uses your manually entered available quantities and recent prices. It never submits a payment. See the [portfolio and income walkthrough](../docs/portfolio.md) for the two-wallet example, verification steps and privacy boundaries.

## Deployed confidential USDC payments

**Deployed on BSC testnet, chain 97.** Both transactions below succeeded onchain. Only the first paid the recipient. We decrypted the token’s returned transfer amount independently with each wallet. These demo values are intentionally disclosed here.

[Watch the three-minute walkthrough](../demo/Vaultide-testnet.mp4) · [English captions](../demo/Vaultide-testnet.srt) · [Vault on BscScan](https://testnet.bscscan.com/address/0xD967FAA25423AD98f653B43A45EFbA96e494e34f) · [Deployment](https://testnet.bscscan.com/tx/0x0420da18c18b4b534e5915d03e8f83aaa03dbc83cca720eb00b93025ee27c8cb)

| Request | Transferred | Remaining | Testnet evidence |
| --- | --- | --- | --- |
| 350 test USDC | 350 | 50 | [Block 149211720](https://testnet.bscscan.com/tx/0x9413cd945b110f4e969f4b13456aa7123948b546ddfe449eabc0dc3c9f66169d) |
| 50 test USDC | 0 | 50 | [Block 149211773](https://testnet.bscscan.com/tx/0x16ef6234db1cc3cc3cd5d37cd099320a435f91ddc21b17141c394c6b7b30b010) |

The client started with 400 test USDC and protected 25. Spending the final 50 would violate that minimum. The transaction log contains a ciphertext handle in both cases.

**Verify without a wallet** — After `npm ci` and `npm run compile`, run `node scripts/public-check.mjs` or paste a payment hash into **Public view** in the app. The script checks deployed code, the owner, token, transaction receipts and access permissions. At block 149211922, both wallets had receipt access. The recipient lacked access to the balance and reserve, and an unrelated address had no access to any of the four handles. Public decryption was disabled. These checks cannot reveal private amounts. See the [deployment record](../deployments/bsc-testnet.json) and [transaction log](../deployments/payments.json).

**Recording method** — A local script sent the transactions. The recording shows the local web app reopening the corresponding demo invoice references, checking confirmed transaction hashes and decrypting receipts in separate wallet sessions. The link creation example creates a separate reference. Narration is synthetic and waits are shortened. The [earlier dry run](../demo/Vaultide.mp4) is retained separately.

## Try it with two test wallets

Install Node.js 24 and npm. From the repository root, run

```powershell
npm ci
npm run dev
```

Open [the local app](http://127.0.0.1:4173/). Use separate browser profiles for sender and recipient. Use test wallets only. The sender needs testnet tBNB for gas. The web app never reads a private key file. The [official faucet](https://www.bnbchain.org/en/testnet-faucet) lists its funding requirements. The recipient can check a receipt without sending a transaction.

1. **Recipient** — Connect a wallet on BSC testnet, open **Receive**, enter 350 and create a payment link. Share it privately and keep the original. For a local test, use two profiles on the same computer. The link uses the current site address.
2. **Sender** — Open the link and check the recipient and amount directly with the freelancer. Connect a different wallet. Choose **Create vault**, confirm the deployment and save the contract address. The app remembers the address in this browser. To reconnect elsewhere, choose **Use an existing vault**.
3. **Fund** — Under **Vault**, enter 400, choose **Mint test USDC**, then **Approve and wrap**. This requires an exact ERC-20 approval and a wrapping transaction. Choose **Refresh and decrypt** to confirm the balance. The snapshot refresh costs testnet gas. **Decrypt last snapshot** reads the saved balance without a transaction. New deposits only appear after a refresh. Payments and withdrawals update the snapshot automatically.
4. **Protect** — Set a private reserve of 25. Under **Send**, check the prefilled request and select **Encrypt and send**. Confirm in your wallet. Copy the payment hash.
5. **Verify** — In the receiving wallet, keep the original request open or reopen the original link and connect the recipient wallet. Paste the payment hash under **Receive**. Select **Verify receipt** and sign the Zama decryption authorization. With an invoice open, the app checks the recipient, unique request ID and actual decrypted amount. Without an invoice it only verifies the transfer. A successful transaction that transferred zero is unpaid.
6. **Test the reserve** — If the first payment delivered 350, create a new request for 50 and open it from the same sender vault. The encrypted reserve check should transfer zero and leave 50 in the vault. Verify the second receipt separately. The owner may withdraw their funds independently of the reserve.

7. **Public view** — Open the app in a fresh browser without connecting a wallet. Paste either transaction hash into **Public view**. The app reads the public BSC testnet RPC and validates the vault code and event. The amount stays encrypted.

**Link privacy** — Anyone with the current request URL can see the amount and address in its fragment. The browser strips it on load. Messengers, clipboard history and extensions can still expose it. The link is unsigned. Confirm the recipient independently. A request ID can only be used once per sender vault, even if the transfer is zero. Other vaults could still pay the same request. Clearing an invoice in a tab does not revoke a link.

If decryption is delayed, keep the transaction hash. Use **Receive** to check it again from either wallet. Do not resubmit a payment to retry decryption. Each new submission uses a new ID. Both parties should check the wallet addresses and amount, and track which invoice a hash has already paid.

## How privacy works in Private payments

[Vaultide.sol](../contracts/Vaultide.sol) uses Zama's BSC configuration, encrypted uint64 inputs, proof verification, encrypted comparisons and conditional selection. The only supported asset is the [official confidential USDC test wrapper](https://testnet.bscscan.com/address/0xbD875FBC6048461f703691793049Da082CeF9e78). Its published name is `cUSDCMock`. It wraps [USDCMock](https://testnet.bscscan.com/token/0xf468c93b4f9c5fc72698d0674b7c5c61ced124dc) at a rate of one to one, with six decimals. These tokens have no production value.

| Data | Access |
| --- | --- |
| Vault owner, recipient, funding approvals, mint and wrap amounts, timing, IDs, transaction hashes, ciphertext handles | Public |
| Private reserve, balance snapshot and withdrawal result | Vault and owner |
| Actual payment receipt | Vault, sender and recipient |
| Entered amounts and decrypted values | Visible locally in the browser to the person entering or decrypting them |

The vault checks both sufficient balance and the minimum remaining balance. It passes the selected amount to the token, then records the token's **returned transfer amount**. The [web app](../apps/web/main.ts) checks the chain, deployed bytecode, owner, payment event, recipient and stored handle before asking Zama to decrypt. A receipt is never inferred from a transaction status alone.

Funding activity can reveal the initial balance. Timing and repeated transactions may allow further inference. Only fund personal vaults with the supported wrapper. Unrelated tokens cannot be recovered by this contract. This confidential vault only pays wrapped test USDC. Portfolio conversions and shares use a different contract. Agent permissions remain paused.

## Portfolio deployment and verification

Run `npm run compile` and `npm run verify:portfolio` for read-only deployment verification. It checks chain 97, creation inputs, owners, transaction hashes, runtime code and all seven token contracts against the saved manifest. Use `npm run verify:portfolio-payments` with the original local demo wallets to recheck private budget decryption and public receipts while the demo state is unchanged.

The first deployment used `npm run deploy:portfolio` and `npm run demo:portfolio`. These commands can broadcast transactions. They resume from saved hashes and require the original demo signer. Keep both records. See the [walkthrough](../docs/portfolio.md) for the separate browser deployment flow.

## Private payments deployment and verification

Browser deployment and CLI deployment are alternatives. The recorded vault already exists, so skip deployment to inspect it. For a new CLI run, preserve the original deployment files and use a separate checkout with an empty `deployments/` directory. The wallet that deploys a vault is its sole owner. A CLI deployment requires that same owner wallet in the browser to use the vault.

All CLI commands read the same Git-ignored `.env` in the repository root. Edit the existing fields in place. On a fresh checkout, create that one file with the following settings.

```dotenv
DEPLOYER_PRIVATE_KEY=
RECIPIENT_PRIVATE_KEY=
BSC_TESTNET_RPC_URL=https://bsc-testnet-dataseed.bnbchain.org
COINGECKO_API_KEY=
COINGECKO_PLAN=demo
NEAR_1CLICK_JWT=
```

For CoinGecko, set `COINGECKO_PLAN=pro` with a [Pro key](https://docs.coingecko.com/reference/authentication) or `demo` with a [Demo key](https://docs.coingecko.com/demo/reference/authentication). Run `npm run prices` to check the feed. The optional NEAR credential enables authenticated quote previews. Both credentials belong on the server. Wallet keys are only for the deployment and test scripts.

Use two different disposable testnet wallets with no assets on other networks. Set `DEPLOYER_PRIVATE_KEY` for the funded sender and `RECIPIENT_PRIVATE_KEY` for the recipient. Run `npm run wallets` to validate them locally and display only the public addresses. The app uses the testnet relayer without a Zama API key. See [Zama SDK authentication](https://github.com/zama-ai/sdk/blob/main/docs/gitbook/src/guides/authentication.md). Never publish the file, paste keys into chat or serve the repository root.

```powershell
npm run build
npm run preflight
npm run probe:testnet
npm run deploy:testnet
```

- **Build** compiles Solidity and writes the static app to `apps/web/dist/site`. For hosting, serve only that folder over HTTPS. The market and route tabs also need same-origin access to the endpoints in [scripts/serve.mjs](../scripts/serve.mjs). Protect those endpoints with rate limits before exposing them publicly. Keep wallet keys off the hosting server.
- **Preflight** checks [chain ID 97 and RPC](https://docs.bnbchain.org/bnb-smart-chain/developers/json_rpc/json-rpc-endpoint/), [Zama protocol addresses](https://docs.zama.org/protocol/solidity-guides/foundry/reference/chains-and-rpc), wrapper metadata, gas balance and the constructor using a read-only call.
- **Probe** uses disposable identities, real Zama-encrypted inputs and [a constructor-only test](../contracts/test/PaymentProbe.sol) in one BSC `eth_call`. It exercises minting, wrapping, reserve configuration, payment, receipt creation, duplicate rejection and owner checks. It cannot prove the decrypted amount or persist a payment.
- **Deploy** broadcasts a real testnet transaction and writes the public hash and contract address to `deployments/bsc-testnet.json`. Pending means unconfirmed. Check BscScan before retrying. The script refuses to overwrite the deployment record.

### Automated two-wallet test

Use a dedicated sender with a fresh CLI deployment and testnet gas. Keep the same local `.env` throughout the run. The following first command broadcasts up to seven additional BSC testnet transactions. The second command checks the saved transactions and reauthorizes decryption without broadcasting.

```powershell
npm run demo:testnet
npm run verify:testnet
```

The runner uses the two configured wallets and stops if either key is missing. It mints 400 test USDC, approves and wraps that amount, snapshots the balance, protects 25 and requests 350 followed by 50. It expects both parties to decrypt 350 and then zero, and the owner to see 50 remaining. The fixture deliberately discloses its expected amounts. Use disposable test wallets. The runner limits the seven transactions to 0.004 tBNB in total gas, in addition to deployment.

Keep `deployments/payments.json`. Each transaction hash is written before broadcast. If interrupted, check the recorded hashes before resuming with `npm run demo:testnet`. A saved hash is checked again and never automatically resubmitted. Run only one instance at a time. A missing or reverted transaction requires manual investigation.

Tested with Node 24.15.0, npm 11.13.0, Solidity 0.8.30 targeting Cancun with IR and 200 optimizer runs, @fhevm/solidity 0.14.9, @zama-fhe/sdk 3.9.2, ethers 6.17.0, OpenZeppelin Contracts 5.6.1, TypeScript 5.9.3 and esbuild 0.28.2. Type checking covers project code and skips third-party declaration files.

```powershell
npm test
npm run test:contracts
npm run typecheck
npm run build
npx playwright install chromium
npm run test:browser
```

The browser checks cover layout, wallet connection, link creation and reopening, public view, address display and invalid hashes. They do not sign transactions. The [local contract tests](../scripts/test-contracts.mjs) exercise the portfolio and allocation contracts. A separate in-memory build replaces Zama operations with plaintext arithmetic to test the budget and settlement sequence. The [offline reference](../liquidity-lab.html) remains available. The [agent design](../docs/agent-reference.md) is paused and excluded from the testnet app.

## Hackathon

The [HackQuest Zama track](https://www.hackquest.io/hackathons/BNB-Privacy-Hackathon) and [Zama Season 6](https://www.zama.org/post/zama-developer-program-mainnet-season-6-build-confidential-finance-on-bnb-chain) describe the same challenge. See the [submission review and recording plan](../docs/submission-readiness.md) for the evidence still needed, wallet setup and proposed three-minute walkthrough.
