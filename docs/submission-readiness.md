# Vaultide submission review

19 December 2026 · BSC testnet · Wallet-to-wallet payments

**Current demo** — The [private portfolio walkthrough](../demo/Vaultide-hidden-portfolio.mp4) and [captions](../demo/Vaultide-hidden-portfolio.srt) cover one unified payment flow. The [deployment record](../deployments/hidden-testnet.json) identifies the only vault, exchange and five tokens used by this walkthrough. Previous public portfolio videos show a different product version.

## Evidence

- Two onchain transactions finalized. The sender and recipient independently decrypted 350 cUSDC and zero. The owner verified the private funding split, protected assets, fees and unchanged budget after the second attempt.
- Both payments emitted the same six confidential transfers by token and route. The public payment event contains an encrypted receipt handle. Confirmed transactions can still represent unpaid bills.
- `npm run check:hidden` reads deployed contract code and checks the Zama access list for the owner, payee, one unrelated address and public decryption. This is a reproducible sample, not a formal security audit.
- The browser recording replays the results from each wallet and the public inspector. The transactions were signed separately by the test script. The recording intentionally reveals the demo amounts.

## What to explain

A freelance designer can verify a negotiated bill without learning the client's remaining wealth in the vault. Another client can see public relationships if an address is reused. Separate accounts help reduce that risk. Timing, gas, funding sources and public wallet history can still create links. An invoice URL contains readable data in the fragment. Share it privately.

The dedicated fixed-rate exchange is owner-funded. The four non-USDC tokens are synthetic test assets. These services have no real-market execution or stock custody. Public tools are separate from private settlement.

## Before submission

Review the [HackQuest listing](https://www.hackquest.io/hackathons/BNB-Privacy-Hackathon) and [Zama brief](https://www.zama.org/post/zama-developer-program-mainnet-season-6-build-confidential-finance-on-bnb-chain) for current requirements. The source and [setup guide](../README.md) are local. Public hosting remains paused. Review the video, publish the intended source and hosted app when authorized, verify a clean install and cross-device invoice flow, and prepare the required public write-up and submission links. No submission was made.
