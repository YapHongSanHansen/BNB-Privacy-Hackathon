# Public funding on BSC testnet

Vaultide supports wallet swaps through the [PancakeSwap V2 test router](https://docs.pancakeswap.finance/welcome-to-pancakeswap/how-to-guides/v3-v2-migration/migration/cake-syrup-pool) at 0xD99D1c33F9fC3444f8101754aBC46c52416550D1. This is a public, owner-operated step outside the vault. Addresses, approvals, paths, amounts and timing are visible. Wallet providers can see quote queries. Vault budgets and asset protections do not apply.

1. Use a test wallet on chain 97 with spare tBNB for gas. Choose tBNB to USDCMock and try 0.001. Check the route and review the pool reserves, estimated output, minimum, wallet and path. Test prices can differ dramatically from market prices. Slippage limits changes after quoting and does not ensure a fair starting price.
2. For a token input, approve exactly the input and check the route again. An unused approval persists after the three-minute quote expires. Revoke it in your wallet if abandoning the swap. The router price already includes pool fees.
3. Swap in the wallet. The app simulates the call before submission, then checks the mined transfer logs and wallet balance differences. Concurrent transfers can cause a reconciliation warning. For any timeout or warning inspect the original transaction and balances before retrying.
4. For confidential payments, use only six-decimal [USDCMock](https://testnet.bscscan.com/address/0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC). Open Private payments with the same wallet, select your personal vault, enter the received amount and use **Approve and wrap**. Skip minting. Check the [wrapper](https://testnet.bscscan.com/address/0xbD875FBC6048461f703691793049Da082CeF9e78) approval and destination, then refresh and decrypt the vault balance. Wrapping discloses the deposit. Neither the 18-decimal USDC nor portfolio vUSDC works here.

## Read-only evidence

Run `node --test apps/web/dex.test.ts` locally and `node scripts/probe-dex.mjs` with network access under Node 24 after npm ci. The probe uses the public portfolio deployment owner as a simulated caller. It needs no key or wallet. Its native simulation requires that address to retain at least 0.001 tBNB. It checks contract code hashes, factory pairs, token decimals, reserves, wrapper underlying and rate at each sampled block. Values change with pool activity.

| Input | USDCMock output | Block | Evidence |
| --- | ---: | ---: | --- |
| 0.001 tBNB | 0.437436 | 149341199 | Router quote and eth_call swap simulation |
| 0.001 USDC (18) | 0.038794 | 149341206 | Router quote only |
| 0.001 BUSD | 0.000931 | 149341206 | Router quote only |

The [output pool](https://testnet.bscscan.com/address/0x728eA9E857F4504daBfF9d97c0b831D9635CB43D) held 0.2 WBNB and 88.1 USDCMock. A 350-unit purchase was impossible at those reserves. The portfolio payment demo uses its own fixed-rate exchange. No live swap or wrap transaction was sent for these checks.

## Stock availability

[Ondo's NVDAon page](https://app.ondo.finance/assets/nvdaon) describes transfers on BNB Chain subject to restrictions. It does not establish a chain 97 deployment or this wallet's eligibility. No issuer-confirmed testnet address, verified transfer eligibility or executable quote was established. NVDAon stays watch-only. Permission to use the separate portfolio mock grants no rights over NVDAon.
