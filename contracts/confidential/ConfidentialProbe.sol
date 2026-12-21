// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {FHE, euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaBscConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {ConfidentialPortfolio} from "./ConfidentialPortfolio.sol";

interface IFaucet {
    function mint(address recipient, uint256 amount) external;
    function approve(address spender, uint256 amount) external returns (bool);
}
interface IWrap {
    function wrap(address recipient, uint256 amount) external;
}
contract ProbeStranger {
    function attempt(ConfidentialPortfolio vault) external {
        try vault.syncBalance() { revert("non-owner accepted"); } catch {}
    }
}

/// @notice Constructor-only read-only test. No private key, no persistent tokens, no broadcast.
contract ConfidentialProbe is ZamaBscConfig {
    constructor(address recipient, externalEuint64[4] memory allocation,
        externalEuint64 budget, externalEuint64[5] memory minimums,
        externalEuint64 firstAmount, externalEuint64 secondAmount, bytes memory proof) {
        ConfidentialPortfolio vault = new ConfidentialPortfolio();
        IFaucet usdc = IFaucet(0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC);
        usdc.mint(address(this), 2000e6);
        usdc.approve(address(vault.TOKEN()), 2000e6);
        IWrap(address(vault.TOKEN())).wrap(address(vault), 2000e6);
        vault.allocate(allocation, proof);
        vault.setPolicy(budget, minimums, uint64(block.timestamp + 600), proof);
        vault.pay(bytes32(uint256(1)), recipient, firstAmount, proof);
        (address firstRecipient, euint64 first) = vault.receipts(bytes32(uint256(1)));
        require(firstRecipient == recipient && euint64.unwrap(first) != 0, "missing first receipt");
        require(FHE.isAllowed(first, address(this)) && FHE.isAllowed(first, recipient), "receipt ACL");
        ProbeStranger stranger = new ProbeStranger();
        stranger.attempt(vault);
        require(!FHE.isAllowed(first, address(stranger)), "unrelated receipt ACL");
        require(!FHE.isAllowed(vault.remainingBudget(), recipient), "budget leak");
        require(!FHE.isAllowed(vault.shares(), recipient), "shares leak");
        require(!FHE.isAllowed(vault.fundingLeg(bytes32(uint256(1)), 1), recipient), "funding leg leak");
        require(!FHE.isAllowed(vault.balances(3), recipient), "sleeve leak");
        try vault.pay(bytes32(uint256(1)), recipient, firstAmount, proof) { revert("duplicate accepted"); } catch {}
        vault.pay(bytes32(uint256(2)), recipient, secondAmount, proof);
        (address secondRecipient, euint64 second) = vault.receipts(bytes32(uint256(2)));
        require(secondRecipient == recipient && euint64.unwrap(second) != 0, "missing second receipt");
        require(FHE.isAllowed(second, address(this)) && FHE.isAllowed(second, recipient), "second receipt ACL");
        require(!FHE.isAllowed(second, address(stranger)), "second receipt leaked");
        (, euint64 original) = vault.receipts(bytes32(uint256(1)));
        require(euint64.unwrap(original) == euint64.unwrap(first), "changed first receipt");
        bytes memory result = abi.encode(firstRecipient, euint64.unwrap(first), euint64.unwrap(second),
            euint64.unwrap(vault.shares()), euint64.unwrap(vault.remainingBudget()));
        assembly { return(add(result, 32), mload(result)) }
    }
}
