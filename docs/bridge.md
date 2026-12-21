# Cross-chain transfer

The CCIP wallet transfer is a separate optional **testnet** route. The existing NEAR 1Click preview remains independent. Vaultide does not bridge its confidential vault funds or enforce vault policy on this wallet route.

## Verified configuration

Read-only RPC checks on 19 December 2026 returned chain 97, code for the BSC testnet router and CCIP-BnM token, and a supported Sepolia destination. The router returned a native fee of 0.003336972327438699 tBNB for an example 0.1 CCIP-BnM transfer. This is an observed quote and will vary. A separate Sepolia RPC check confirmed the destination chain and token decimals.

| Parameter | Value |
| --- | --- |
| Source chain | BSC testnet, 97 |
| Source router | 0xE1053aE1857476f36A3C62580FF9b016E8EE8F6f |
| Source CCIP-BnM | 0xbFA2ACd33ED6EEc0ed3Cc06bF1ac38d22b36B9e9 |
| Destination chain | Ethereum Sepolia, 11155111 |
| Destination selector | 16015286601757825753 |
| Destination CCIP-BnM | 0xFd57b4ddBf88a4e07fF4e34C487b99af2Fe82a05 |
| Token decimals | 18 |

The browser validates the source chain and pins verified router/token code hashes. Any code change requires re-verification. It checks route support, fresh chain data, token precision, balances, allowance and the exact quoted fee before executing a new request. The recipient is the same externally owned wallet address on both chains. The token amount is limited to 1 per request, and the fee is bounded by the user's explicit maximum. No private keys are used by the app.

## Try it

1. Connect a test wallet on BSC testnet with tBNB for gas. Choose Cross-chain and the Chainlink CCIP transfer.
2. Mint 1 CCIP-BnM through the test token's public faucet. Confirm in your wallet.
3. Enter 0.1 CCIP-BnM and a maximum CCIP fee in tBNB. Check the route and review the recipient, fee and balance.
4. Approve the exact amount. Recheck the quote and choose Transfer to Sepolia. Confirm the transaction in the wallet.
5. Keep the source hash. Check its receipt and open CCIP Explorer from the transfer panel to follow destination execution. Confirm the recipient and amount in the destination transaction, using the Sepolia CCIP-BnM token's transfer evidence. A source receipt alone cannot establish delivery.
6. If the request times out, look up the original hash before attempting a fresh transfer. Revoke any unused allowance from the panel.

This route was checked by read-only RPC calls. No user-signed cross-chain transaction has yet been submitted or verified end-to-end for this feature. Both test tokens and their fees have no production value. Public observers see sender, receiver, timing, token and transfer amounts. There is no claim of confidential cross-chain settlement.

References:

- [Chainlink CCIP testnet token directory](https://docs.chain.link/ccip/directory/testnet/token/CCIP-BnM)
- [CCIP test faucets](https://docs.chain.link/ccip/getting-started/test-tokens)
- [Chain selectors](https://docs.chain.link/resources/chain-selectors)
- [CCIP testnet lane status](https://ccip.chain.link/status?networkType=all&search=Sepolia)
- [CCIP message tracking](https://docs.chain.link/ccip/tools/sdk/guides/tracking-messages)
