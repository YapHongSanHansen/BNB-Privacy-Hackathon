// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {FHE, euint64, ebool, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaBscConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

interface IConfidentialUSDC {
    function confidentialBalanceOf(address holder) external view returns (euint64);
    function confidentialTransfer(address recipient, euint64 amount) external returns (euint64 transferred);
}

/// @notice One personal vault per sender. Never takes operator rights over a wallet.
contract Vaultide is ZamaBscConfig, ReentrancyGuard {
    IConfidentialUSDC public constant TOKEN = IConfidentialUSDC(0xbD875FBC6048461f703691793049Da082CeF9e78);
    address public owner;
    euint64 public balanceSnapshot;
    euint64 public reserve;

    struct Receipt {
        address recipient;
        euint64 transferred;
    }

    mapping(bytes32 => Receipt) public receipts;
    event Payment(bytes32 indexed id, address indexed recipient, bytes32 transferred);
    event Withdrawal(bytes32 transferred);
    event ReserveUpdated(bytes32 minimum);

    modifier onlyOwner() {
        require(msg.sender == owner, "owner only");
        _;
    }

    constructor() {
        require(block.chainid == 97 && address(TOKEN).code.length != 0, "BSC testnet only");
        owner = msg.sender;
    }

    /// @dev A missing reserve means zero. Deposit and withdrawal stay independent of the payment rule.
    function setReserve(externalEuint64 minimum, bytes calldata proof) external onlyOwner {
        reserve = _input(minimum, proof);
        _share(reserve);
        emit ReserveUpdated(euint64.unwrap(reserve));
    }

    function pay(bytes32 id, address recipient, externalEuint64 amount, bytes calldata proof)
        external onlyOwner nonReentrant {
        require(id != bytes32(0) && receipts[id].recipient == address(0), "duplicate or empty ID");
        require(recipient != address(0) && recipient != owner && recipient != address(this)
            && recipient != address(TOKEN), "invalid recipient");
        euint64 requested = _input(amount, proof);
        euint64 balance = TOKEN.confidentialBalanceOf(address(this));
        require(FHE.isInitialized(balance), "fund vault first");
        euint64 minimum = FHE.isInitialized(reserve) ? reserve : FHE.asEuint64(0);
        // Both comparisons are necessary because encrypted unsigned subtraction wraps.
        ebool allowed = FHE.and(FHE.ge(balance, requested), FHE.ge(FHE.sub(balance, requested), minimum));
        euint64 debit = FHE.select(allowed, requested, FHE.asEuint64(0));
        euint64 actual = _transfer(recipient, debit);
        FHE.allow(actual, recipient);
        receipts[id] = Receipt(recipient, actual);
        emit Payment(id, recipient, euint64.unwrap(actual));
    }

    function withdraw(externalEuint64 amount, bytes calldata proof) external onlyOwner nonReentrant {
        euint64 actual = _transfer(owner, _input(amount, proof));
        emit Withdrawal(euint64.unwrap(actual));
    }

    /// @notice Refresh after an external deposit. Payment and withdrawal refresh automatically.
    function syncBalance() external onlyOwner { _snapshot(); }

    function _input(externalEuint64 value, bytes calldata proof) private returns (euint64) {
        require(proof.length != 0, "missing proof");
        return FHE.fromExternal(value, proof);
    }

    function _transfer(address recipient, euint64 value) private returns (euint64) {
        FHE.allowTransient(value, address(TOKEN));
        // Copy the wrapper's actual return value into a handle scoped to this vault.
        euint64 actual = FHE.add(TOKEN.confidentialTransfer(recipient, value), uint64(0));
        _share(actual);
        _snapshot();
        return actual;
    }

    function _snapshot() private {
        euint64 balance = TOKEN.confidentialBalanceOf(address(this));
        require(FHE.isInitialized(balance), "no balance");
        balanceSnapshot = FHE.add(balance, uint64(0));
        _share(balanceSnapshot);
    }

    function _share(euint64 value) private {
        FHE.allowThis(value);
        FHE.allow(value, owner);
    }
}
