// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {FHE, euint64, ebool, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaBscConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {HiddenAsset, HiddenExchange, IHiddenToken} from "./HiddenAsset.sol";

/// @notice Personal confidential holdings of five distinct tokens at fixed test rates.
contract HiddenPortfolio is ZamaBscConfig, ReentrancyGuard {
    IHiddenToken public constant TOKEN = IHiddenToken(0xbD875FBC6048461f703691793049Da082CeF9e78);
    uint64 public constant MAX_INVOICE = 1_000_000e6;
    uint64 public constant MAX_HOLDING = 1_000_000_000e6;
    address public immutable owner;
    HiddenExchange public immutable exchange;
    IHiddenToken[5] public assets;
    uint8[5] public fundingOrder = [0,1,2,3,4];
    bool[5] public protectedAssets;
    bool public stockPermitted;
    euint64[5] public balances;
    euint64[5] public reserves;
    euint64 public shares;
    euint64 public remainingBudget;
    euint64 public accruedFees;
    euint64 public balanceSnapshot;
    uint64 public periodExpiry;

    struct Receipt { address recipient; euint64 transferred; }
    mapping(bytes32 => Receipt) public receipts;
    mapping(bytes32 => mapping(uint8 => euint64)) public fundingLeg;
    mapping(bytes32 => euint64) public paymentFee;

    event Payment(bytes32 indexed id, address indexed recipient, bytes32 transferred);
    event Withdrawal(uint8 indexed sleeve, bytes32 transferred);
    event PolicyUpdated(uint64 expiry);
    event FundingUpdated();

    modifier onlyOwner() { require(msg.sender == owner, "owner only"); _; }

    constructor(address[4] memory assets_) {
        require(block.chainid == 97 && address(TOKEN).code.length > 0, "BSC testnet only");
        owner = msg.sender;
        assets[0] = TOKEN;
        for (uint8 i = 0; i < 4; ++i) {
            require(assets_[i].codehash == keccak256(type(HiddenAsset).runtimeCode) && HiddenAsset(assets_[i]).owner() == owner, "invalid asset");
            for (uint8 j = 0; j <= i; ++j) require(assets_[i] != address(assets[j]), "duplicate asset");
            assets[i + 1] = IHiddenToken(assets_[i]);
        }
        exchange = new HiddenExchange();

    }

    function configureFunding(uint8[5] calldata order, bool[5] calldata protection, bool permitStock)
        external onlyOwner {
        require(order[0] == 0, "USDC first");
        uint8 seen;
        for (uint8 i = 0; i < 5; ++i) {
            require(order[i] < 5, "invalid asset");
            uint8 bit = uint8(1 << order[i]);
            require((seen & bit) == 0, "duplicate asset");
            seen |= bit;
        }
        fundingOrder = order;
        protectedAssets = protection;
        stockPermitted = permitStock;
    }

    /// @notice Credit actual confidential token balances at $1 per test unit.
    function syncBalance() external onlyOwner nonReentrant {
        euint64 total = FHE.asEuint64(0);
        for (uint8 i = 0; i < 5; ++i) {
            balances[i] = FHE.min(_value(assets[i].confidentialBalanceOf(address(this))), MAX_HOLDING);
            _share(balances[i]);
            total = FHE.add(total, balances[i]);
        }
        _setShares(total);
        if (!FHE.isInitialized(accruedFees)) {
            accruedFees = FHE.asEuint64(0);
            _share(accruedFees);
        }
        emit FundingUpdated();
    }

    function setPolicy(externalEuint64 budget, externalEuint64[5] calldata minimums, uint64 expiry, bytes calldata proof)
        external onlyOwner {
        require(block.timestamp >= periodExpiry && expiry > block.timestamp, "active or invalid period");
        remainingBudget = FHE.fromExternal(budget, proof);
        _share(remainingBudget);
        _setReserves(minimums, proof);
        periodExpiry = expiry;
        emit PolicyUpdated(expiry);
    }

    function setReserves(externalEuint64[5] calldata minimums, bytes calldata proof) external onlyOwner {
        _setReserves(minimums, proof);
    }

    function _setReserves(externalEuint64[5] calldata minimums, bytes calldata proof) private {
        for (uint8 i = 0; i < 5; ++i) {
            reserves[i] = FHE.fromExternal(minimums[i], proof);
            _share(reserves[i]);
        }
    }

    function pay(bytes32 id, address recipient, externalEuint64 amount, bytes calldata proof)
        external onlyOwner nonReentrant {
        require(id != bytes32(0) && receipts[id].recipient == address(0), "duplicate or empty ID");
        require(recipient != address(0) && recipient != owner && recipient != address(this)
            && recipient != address(exchange) && recipient != address(TOKEN), "invalid recipient");
        require(block.timestamp < periodExpiry && FHE.isInitialized(shares), "active funded policy required");

        euint64 requested = FHE.fromExternal(amount, proof);
        euint64 invoice = FHE.min(requested, MAX_INVOICE);
        euint64 zero = FHE.asEuint64(0);
        euint64[5] memory legs;
        legs[0] = protectedAssets[0] ? zero : FHE.min(invoice, _available(0));
        euint64 shortfall = FHE.sub(invoice, legs[0]);
        euint64 fee = FHE.div(FHE.add(shortfall, uint64(100)), uint64(200));
        euint64 debit = FHE.add(invoice, fee);
        euint64 needed = FHE.add(shortfall, fee);
        for (uint8 i = 1; i < 5; ++i) {
            uint8 asset = fundingOrder[i];
            legs[asset] = protectedAssets[asset] || (asset == 4 && !stockPermitted)
                ? zero : FHE.min(needed, _available(asset));
            needed = FHE.sub(needed, legs[asset]);
        }
        ebool allowed = FHE.and(FHE.eq(needed, uint64(0)), FHE.ge(remainingBudget, debit));
        allowed = FHE.and(allowed, FHE.eq(requested, invoice));
        allowed = FHE.and(allowed, FHE.ge(exchange.liquidity(), shortfall));

        // In each transaction the same five token transfers and the exchange payout occur.
        // Prechecked local token balances and exchange liquidity ensure all selected
        // amounts are covered. All transfers execute atomically within this call.
        for (uint8 i = 0; i < 5; ++i) {
            euint64 leg = FHE.select(allowed, legs[i], zero);
            fundingLeg[id][i] = leg;
            _share(leg);
            balances[i] = FHE.sub(balances[i], leg);
            _share(balances[i]);
            if (i > 0) _transfer(assets[i], address(exchange), leg);
        }
        euint64 output = FHE.select(allowed, shortfall, zero);
        FHE.allowTransient(output, address(exchange));
        exchange.payout(address(this), output);
        euint64 actual = _transfer(TOKEN, recipient, FHE.select(allowed, invoice, zero));

        euint64 charged = FHE.select(allowed, debit, zero);
        euint64 chargedFee = FHE.select(allowed, fee, zero);
        paymentFee[id] = chargedFee;
        _share(chargedFee);
        accruedFees = FHE.add(accruedFees, chargedFee);
        _share(accruedFees);
        _setShares(FHE.sub(shares, charged));
        remainingBudget = FHE.sub(remainingBudget, charged);
        _share(remainingBudget);

        FHE.allow(actual, recipient);
        receipts[id] = Receipt(recipient, actual);
        emit Payment(id, recipient, euint64.unwrap(actual));
    }

    function withdraw(uint8 sleeve, externalEuint64 amount, bytes calldata proof)
        external onlyOwner nonReentrant {
        require(sleeve < 5 && FHE.isInitialized(shares), "invalid withdrawal");
        euint64 requested = FHE.fromExternal(amount, proof);
        euint64 selected = FHE.select(FHE.ge(balances[sleeve], requested), requested, FHE.asEuint64(0));
        euint64 actual = _transfer(assets[sleeve], owner, selected);
        balances[sleeve] = FHE.sub(balances[sleeve], actual);
        _share(balances[sleeve]);
        _setShares(FHE.sub(shares, actual));
        emit Withdrawal(sleeve, euint64.unwrap(actual));
    }

    function fundFromExchange(externalEuint64 amount, bytes calldata proof) external onlyOwner nonReentrant {
        euint64 value = FHE.fromExternal(amount, proof);
        FHE.allowTransient(value, address(exchange));
        exchange.payout(address(this), value);
    }

    function withdrawExchange(externalEuint64 amount, bytes calldata proof) external onlyOwner nonReentrant {
        euint64 value = FHE.fromExternal(amount, proof);
        FHE.allowTransient(value, address(exchange));
        exchange.payout(owner, value);
    }

    function _available(uint8 sleeve) private returns (euint64) {
        euint64 balance = balances[sleeve];
        return FHE.sub(balance, FHE.min(balance, _value(reserves[sleeve])));
    }

    function _transfer(IHiddenToken token, address recipient, euint64 selected) private returns (euint64 actual) {
        FHE.allowTransient(selected, address(token));
        actual = FHE.add(token.confidentialTransfer(recipient, selected), uint64(0));
        _share(actual);
    }

    function _setShares(euint64 value) private {
        shares = value;
        balanceSnapshot = value;
        _share(value);
    }

    function _value(euint64 value) private returns (euint64) {
        return FHE.isInitialized(value) ? value : FHE.asEuint64(0);
    }

    function _share(euint64 value) private {
        FHE.allowThis(value);
        FHE.allow(value, owner);
    }
}

