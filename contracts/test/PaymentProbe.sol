// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {FHE, euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaBscConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {Vaultide} from "../Vaultide.sol";

interface ITestUSDC {
    function mint(address recipient, uint256 amount) external;
    function approve(address spender, uint256 amount) external returns (bool);
}
interface IWrapper {
    function wrap(address recipient, uint256 amount) external;
}

contract Stranger {
    function attempt(Vaultide vault) external {
        try vault.syncBalance() { revert("non-owner accepted"); } catch {}
    }
}

/// @dev Only used as eth_call creation input. Never publish or persist this contract.
contract PaymentProbe is ZamaBscConfig {
    constructor(address recipient, externalEuint64 amount, externalEuint64 minimum, externalEuint64 second, bytes memory proof) {
        Vaultide vault = new Vaultide();
        ITestUSDC usdc = ITestUSDC(0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC);
        usdc.mint(address(this), 400e6);
        usdc.approve(address(vault.TOKEN()), 400e6);
        IWrapper(address(vault.TOKEN())).wrap(address(vault), 400e6);
        vault.syncBalance();
        vault.setReserve(minimum, proof);
        vault.pay(bytes32(uint256(1)), recipient, amount, proof);
        (address to, euint64 actual) = vault.receipts(bytes32(uint256(1)));
        require(to == recipient && euint64.unwrap(actual) != 0, "no encrypted receipt");
        try vault.pay(bytes32(uint256(1)), recipient, amount, proof) { revert("duplicate accepted"); } catch {}
        Stranger stranger = new Stranger();
        stranger.attempt(vault);
        require(FHE.isAllowed(actual, address(this)) && FHE.isAllowed(actual, recipient), "party missing");
        require(!FHE.isAllowed(actual, address(stranger)), "unrelated reader");
        require(!FHE.isAllowed(vault.balanceSnapshot(), recipient), "recipient can read sender balance");
        require(!FHE.isAllowed(vault.reserve(), recipient), "recipient can read reserve");
        vault.pay(bytes32(uint256(2)), recipient, second, proof);
        (address next, euint64 other) = vault.receipts(bytes32(uint256(2)));
        require(next == recipient && euint64.unwrap(other) != 0, "missing second receipt");
        require(FHE.isAllowed(other, address(this)) && FHE.isAllowed(other, recipient), "second party missing");
        require(!FHE.isAllowed(other, address(stranger)), "second receipt leak");
        require(!FHE.isAllowed(vault.balanceSnapshot(), recipient), "second balance leak");
        (, euint64 original) = vault.receipts(bytes32(uint256(1)));
        require(euint64.unwrap(original) == euint64.unwrap(actual), "changed first receipt");
        bytes memory result = abi.encode(to, euint64.unwrap(actual), euint64.unwrap(vault.balanceSnapshot()), euint64.unwrap(other));
        assembly { return(add(result, 32), mload(result)) }
    }
}
