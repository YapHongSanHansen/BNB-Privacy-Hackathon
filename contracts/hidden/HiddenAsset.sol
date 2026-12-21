// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {FHE, euint64, ebool, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaBscConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

interface IHiddenToken {
    function confidentialBalanceOf(address holder) external view returns (euint64);
    function confidentialTransfer(address recipient, euint64 amount) external returns (euint64);
}

/// @notice A distinct six-decimal, fixed-test-value confidential token.
/// @dev The supply cap bounds every holder balance and prevents arithmetic overflow.
contract HiddenAsset is ZamaBscConfig, IHiddenToken {
    string public name;
    string public symbol;
    uint8 public constant decimals = 6;
    uint64 public constant MAX_SUPPLY = 1_000_000_000e6;
    address public owner;
    mapping(address => euint64) private balances;
    euint64 public confidentialTotalSupply;
    event ConfidentialTransfer(address indexed from, address indexed to, euint64 amount);

    constructor(string memory name_, string memory symbol_) {
        require(block.chainid == 97, "BSC testnet only");
        owner = msg.sender;
        name = name_;
        symbol = symbol_;
    }

    function confidentialBalanceOf(address holder) external view returns (euint64) {
        return balances[holder];
    }

    function mint(address recipient, externalEuint64 amount, bytes calldata proof) external returns (euint64) {
        require(msg.sender == owner && recipient != address(0), "invalid mint");
        euint64 supply = _value(confidentialTotalSupply);
        euint64 actual = FHE.min(FHE.fromExternal(amount, proof), FHE.sub(FHE.asEuint64(MAX_SUPPLY), supply));
        confidentialTotalSupply = FHE.add(supply, actual);
        FHE.allowThis(confidentialTotalSupply);
        FHE.allow(confidentialTotalSupply, owner);
        _setBalance(recipient, FHE.add(_value(balances[recipient]), actual));
        _receipt(address(0), recipient, actual);
        return actual;
    }

    function confidentialTransfer(address recipient, externalEuint64 amount, bytes calldata proof)
        external returns (euint64) {
        return _transfer(msg.sender, recipient, FHE.fromExternal(amount, proof));
    }

    function confidentialTransfer(address recipient, euint64 amount) external returns (euint64) {
        require(FHE.isSenderAllowed(amount), "ciphertext not authorized");
        return _transfer(msg.sender, recipient, amount);
    }

    function _transfer(address sender, address recipient, euint64 amount) private returns (euint64 actual) {
        require(recipient != address(0) && recipient != sender, "invalid recipient");
        euint64 balance = _value(balances[sender]);
        actual = FHE.select(FHE.ge(balance, amount), amount, FHE.asEuint64(0));
        _setBalance(sender, FHE.sub(balance, actual));
        _setBalance(recipient, FHE.add(_value(balances[recipient]), actual));
        _receipt(sender, recipient, actual);
    }

    function _setBalance(address holder, euint64 amount) private {
        balances[holder] = amount;
        FHE.allowThis(amount);
        FHE.allow(amount, holder);
    }

    function _receipt(address sender, address recipient, euint64 amount) private {
        FHE.allowThis(amount);
        if (sender != address(0)) FHE.allow(amount, sender);
        FHE.allow(amount, recipient);
        emit ConfidentialTransfer(sender, recipient, amount);
    }

    function _value(euint64 amount) private returns (euint64) {
        return FHE.isInitialized(amount) ? amount : FHE.asEuint64(0);
    }
}

/// @notice A vault-specific fixed-value test exchange.
contract HiddenExchange is ZamaBscConfig {
    IHiddenToken public constant TOKEN = IHiddenToken(0xbD875FBC6048461f703691793049Da082CeF9e78);
    address public immutable vault;

    constructor() {
        vault = msg.sender;
    }

    function liquidity() external returns (euint64 amount) {
        require(msg.sender == vault, "vault only");
        amount = TOKEN.confidentialBalanceOf(address(this));
        if (!FHE.isInitialized(amount)) amount = FHE.asEuint64(0);
        FHE.allowTransient(amount, vault);
    }

    function payout(address recipient, euint64 amount) external returns (euint64 actual) {
        require(msg.sender == vault, "vault only");
        FHE.allowTransient(amount, address(TOKEN));
        actual = TOKEN.confidentialTransfer(recipient, amount);
        FHE.allowTransient(actual, vault);
    }
}

