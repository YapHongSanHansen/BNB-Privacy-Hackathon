// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {FHE, euint64, ebool, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaBscConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

interface IPortfolioConfidentialToken {
    function confidentialBalanceOf(address holder) external view returns (euint64);
    function confidentialTransfer(address recipient, euint64 amount) external returns (euint64 transferred);
}

/// @notice Confidential fixed-price test portfolio backed entirely by the official cUSDC test wrapper.
/// @dev BNB/SOL/ETH/stock sleeves are internal value allocations, not custody of native assets.
///      Conversion fees are retained as permanently unspendable backing, excluded from personal shares.
contract ConfidentialPortfolio is ZamaBscConfig, ReentrancyGuard {
    IPortfolioConfidentialToken public constant TOKEN =
        IPortfolioConfidentialToken(0xbD875FBC6048461f703691793049Da082CeF9e78);
    // Bound the invoice before arithmetic, with an encrypted equality check against the original input.
    uint64 public constant MAX_INVOICE = 1_000_000e6;
    address public owner;
    uint8[5] public fundingOrder = [0, 1, 2, 3, 4];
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
    event AllocationUpdated();
    event PolicyUpdated(uint64 expiry);

    modifier onlyOwner() { require(msg.sender == owner, "owner only"); _; }

    constructor() {
        require(block.chainid == 97 && address(TOKEN).code.length > 0, "BSC testnet only");
        owner = msg.sender;
        protectedAssets[3] = true;
    }

    function configureFunding(uint8[5] calldata order, bool[5] calldata protection, bool permitStock)
        external onlyOwner {
        require(order[0] == 0, "USDC first");
        uint8 seen;
        for (uint8 i = 0; i < 5; ++i) {
            require(order[i] < 5, "invalid sleeve");
            uint8 bit = uint8(1 << order[i]);
            require((seen & bit) == 0, "duplicate sleeve");
            seen |= bit;
        }
        fundingOrder = order;
        protectedAssets = protection;
        stockPermitted = permitStock;
    }

    /// @notice Allocate total backing minus accrued fees. Any unallocated amount stays in the USDC sleeve.
    /// @dev Requested sleeve amounts are clamped in BNB, SOL, ETH, stock order to available backing.
    ///      All operations and amounts are encrypted; share value initializes at $1 per six-decimal share.
    function allocate(externalEuint64[4] calldata amounts, bytes calldata proof)
        external onlyOwner nonReentrant {
        require(proof.length != 0, "proof required");
        euint64 backing = _snapshot();
        if (!FHE.isInitialized(accruedFees)) {
            accruedFees = FHE.asEuint64(0);
            _share(accruedFees);
        }
        euint64 fees = accruedFees;
        euint64 remaining = FHE.sub(backing, FHE.min(backing, fees));
        shares = remaining;
        _share(shares);
        for (uint8 i = 1; i < 5; ++i) {
            balances[i] = FHE.min(remaining, FHE.fromExternal(amounts[i - 1], proof));
            remaining = FHE.sub(remaining, balances[i]);
            _share(balances[i]);
        }
        balances[0] = remaining;
        _share(remaining);
        emit AllocationUpdated();
    }

    /// @notice After new cUSDC deposits, credit the increase exclusively to the USDC sleeve.
    function syncBalance() external onlyOwner nonReentrant {
        euint64 prior = _value(balanceSnapshot);
        euint64 backing = _snapshot();
        euint64 increase = FHE.sub(backing, FHE.min(backing, prior));
        shares = FHE.add(_value(shares), increase);
        balances[0] = FHE.add(_value(balances[0]), increase);
        _share(shares);
        _share(balances[0]);
        // All sleeve getters provide decryptable zero handles, even before explicit allocations.
        for (uint8 i = 1; i < 5; ++i) {
            if (!FHE.isInitialized(balances[i])) {
                balances[i] = FHE.asEuint64(0);
                _share(balances[i]);
            }
        }
        if (!FHE.isInitialized(accruedFees)) {
            accruedFees = FHE.asEuint64(0);
            _share(accruedFees);
        }
    }

    function setPolicy(externalEuint64 budget, externalEuint64[5] calldata minimums, uint64 expiry, bytes calldata proof)
        external onlyOwner {
        require(block.timestamp >= periodExpiry && expiry > block.timestamp, "active or invalid period");
        require(proof.length != 0, "proof required");
        remainingBudget = FHE.fromExternal(budget, proof);
        _share(remainingBudget);
        _setReserves(minimums, proof);
        periodExpiry = expiry;
        emit PolicyUpdated(expiry);
    }

    function setReserves(externalEuint64[5] calldata minimums, bytes calldata proof) external onlyOwner {
        require(proof.length != 0, "proof required");
        _setReserves(minimums, proof);
    }

    function _setReserves(externalEuint64[5] calldata minimums, bytes calldata proof) private {
        for (uint8 i = 0; i < 5; ++i) {
            reserves[i] = FHE.fromExternal(minimums[i], proof);
            _share(reserves[i]);
        }
    }

    /// @notice Settle an encrypted invoice using USDC first, then permitted conversion sleeves.
    /// @dev Official confidential transfer returns exactly the selected amount or zero. Ledger debits are
    ///      selected only when the returned amount equals the original nonzero request.
    function pay(bytes32 id, address recipient, externalEuint64 amount, bytes calldata proof)
        external onlyOwner nonReentrant {
        require(id != bytes32(0) && receipts[id].recipient == address(0), "duplicate or empty ID");
        require(recipient != address(0) && recipient != owner && recipient != address(this)
            && recipient != address(TOKEN), "invalid recipient");
        require(block.timestamp < periodExpiry && FHE.isInitialized(shares), "active funded policy required");
        require(proof.length != 0, "proof required");

        euint64 requested = FHE.fromExternal(amount, proof);
        euint64 invoice = FHE.min(requested, MAX_INVOICE);
        euint64[5] memory legs;
        bool[5] memory used;
        euint64 zero = FHE.asEuint64(0);
        euint64 direct = zero;
        if (!protectedAssets[0]) {
            direct = FHE.min(invoice, _available(0));
            used[0] = true;
            legs[0] = direct;
        }

        euint64 shortfall = FHE.sub(invoice, direct);
        // 50 basis points, rounded half up at the smallest cUSDC unit.
        euint64 fee = FHE.div(FHE.add(shortfall, uint64(100)), uint64(200));
        euint64 debit = FHE.add(invoice, fee);
        euint64 needed = FHE.add(shortfall, fee);
        for (uint8 i = 1; i < 5; ++i) {
            uint8 sleeve = fundingOrder[i];
            if (protectedAssets[sleeve] || (sleeve == 4 && !stockPermitted)) continue;
            legs[sleeve] = FHE.min(needed, _available(sleeve));
            needed = FHE.sub(needed, legs[sleeve]);
            used[sleeve] = true;
        }
        ebool allowed = FHE.and(FHE.eq(needed, uint64(0)), FHE.ge(remainingBudget, debit));
        allowed = FHE.and(allowed, FHE.eq(requested, invoice));
        // Internal backing is disjoint from fees and credited only through allocated balances.
        euint64 actual = _transfer(recipient, FHE.select(allowed, invoice, zero));
        ebool paid = FHE.and(allowed, FHE.eq(actual, invoice));

        for (uint8 i = 0; i < 5; ++i) {
            euint64 leg = used[i] ? FHE.select(paid, legs[i], zero) : zero;
            if (used[i]) {
                balances[i] = FHE.sub(balances[i], leg);
                _share(balances[i]);
            }
            fundingLeg[id][i] = leg;
            _share(leg);
        }
        euint64 chargedFee = FHE.select(paid, fee, zero);
        euint64 charged = FHE.select(paid, debit, zero);
        paymentFee[id] = chargedFee;
        _share(chargedFee);
        accruedFees = FHE.add(_value(accruedFees), chargedFee);
        shares = FHE.sub(shares, charged);
        remainingBudget = FHE.sub(remainingBudget, charged);
        _share(accruedFees);
        _share(shares);
        _share(remainingBudget);

        FHE.allow(actual, recipient);
        receipts[id] = Receipt(recipient, actual);
        emit Payment(id, recipient, euint64.unwrap(actual));
    }

    /// @notice The owner can redeem a sleeve independently of payment limits, as actual cUSDC.
    function withdraw(uint8 sleeve, externalEuint64 amount, bytes calldata proof)
        external onlyOwner nonReentrant {
        require(sleeve < 5 && FHE.isInitialized(shares) && proof.length != 0, "invalid withdrawal");
        euint64 requested = FHE.fromExternal(amount, proof);
        euint64 balance = _value(balances[sleeve]);
        euint64 selected = FHE.select(FHE.ge(balance, requested), requested, FHE.asEuint64(0));
        euint64 actual = _transfer(owner, selected);
        balances[sleeve] = FHE.sub(balance, actual);
        shares = FHE.sub(shares, actual);
        _share(balances[sleeve]);
        _share(shares);
        emit Withdrawal(sleeve, euint64.unwrap(actual));
    }

    function _available(uint8 sleeve) private returns (euint64) {
        euint64 balance = _value(balances[sleeve]);
        return FHE.sub(balance, FHE.min(balance, _value(reserves[sleeve])));
    }

    function _transfer(address recipient, euint64 selected) private returns (euint64 actual) {
        FHE.allowTransient(selected, address(TOKEN));
        actual = FHE.add(TOKEN.confidentialTransfer(recipient, selected), uint64(0));
        _share(actual);
        // Adjust the saved snapshot by the actual transfer, retaining any uncredited external deposits.
        balanceSnapshot = FHE.sub(balanceSnapshot, actual);
        _share(balanceSnapshot);
    }

    function _snapshot() private returns (euint64) {
        euint64 actual = TOKEN.confidentialBalanceOf(address(this));
        require(FHE.isInitialized(actual), "fund vault first");
        balanceSnapshot = FHE.add(actual, uint64(0));
        _share(balanceSnapshot);
        return balanceSnapshot;
    }

    function _value(euint64 value) private returns (euint64) {
        return FHE.isInitialized(value) ? value : FHE.asEuint64(0);
    }

    function _share(euint64 value) private {
        FHE.allowThis(value);
        FHE.allow(value, owner);
    }
}
