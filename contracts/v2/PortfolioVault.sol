// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {FHE, euint64, ebool, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaBscConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {PortfolioExchange, ValueTestToken} from "./PortfolioExchange.sol";

/// @notice Owner-only portfolio vault; public test transfers, private cumulative budget and portfolio floor.
contract PortfolioVault is ZamaBscConfig, ReentrancyGuard {
    using SafeERC20 for IERC20;
    address public immutable owner;
    PortfolioExchange public immutable exchange;
    uint8[5] public fundingOrder = [0,1,2,3,4];
    bool[5] public protectedAssets;
    uint64[5] public reserves;
    bool public stockPermitted;
    uint256 public shares;
    uint64[5] private accounted;
    bool public exampleFunded;
    uint256 public version;
    uint64 public periodExpiry;
    euint64 public remainingBudget;
    euint64 public minimumRemaining;

    enum Status { None, Requested, Settled, Declined, Expired }
    struct Request {
        address recipient;
        uint64 amount;
        uint64 debit;
        uint64 deadline;
        uint256 version;
        uint256 exchangeRevision;
        ebool authorized;
        Status status;
        uint64[5] legs;
    }
    mapping(bytes32 => Request) private _requests;
    bytes32 public activeRequest;
    event PaymentRequested(bytes32 indexed id, address indexed recipient, uint64 amount, bytes32 authorized);
    event PaymentFinalized(bytes32 indexed id, address indexed recipient, uint64 received, uint64 debit, Status status);
    event Deposit(uint8 indexed asset, uint64 amount, uint256 sharesMinted);
    event Withdrawal(uint8 indexed asset, uint64 amount, uint256 sharesBurned);
    event PolicyUpdated(uint64 expiry);

    modifier onlyOwner() { require(msg.sender == owner, "owner only"); _; }
    modifier idle() { require(activeRequest == bytes32(0), "payment pending"); _; }

    constructor(address exchange_) {
        require(block.chainid == 97 && exchange_.code.length > 0, "testnet exchange required");
        exchange = PortfolioExchange(exchange_);
        owner = msg.sender;
        protectedAssets[3] = true;
    }

    function requestInfo(bytes32 id) external view returns (Request memory) { return _requests[id]; }
    function token(uint8 asset) public view returns (IERC20) { return IERC20(exchange.tokens(asset)); }
    function balances() public view returns (uint64[5] memory) { return accounted; }

    /// @notice Recover unsolicited token transfers without affecting portfolio backing or shares.
    function rescueGift(uint8 asset, uint256 amount) external onlyOwner idle nonReentrant {
        require(asset < 5 && amount <= token(asset).balanceOf(address(this)) - accounted[asset], "insufficient gift");
        token(asset).safeTransfer(owner, amount);
    }

    /// @notice One-shot test-only funding fixture, using the unrestricted valueless token faucets.
    function fundExample() external onlyOwner idle nonReentrant {
        require(!exampleFunded && shares == 0 && portfolioValue() == 0, "example already funded or vault not empty");
        uint64[5] memory amounts = [uint64(100e6), 150e6, 550e6, 800e6, 400e6];
        exampleFunded = true;
        for (uint8 i = 0; i < 5; ++i) {
            ValueTestToken(address(token(i))).mint(address(this), amounts[i]);
            accounted[i] = amounts[i];
            emit Deposit(i, amounts[i], amounts[i]);
        }
        shares = portfolioValue();
        ValueTestToken(address(token(0))).mint(address(exchange), 1000e6);
        ++version;
    }
    function portfolioValue() public view returns (uint64) {
        uint64[5] memory amounts = balances();
        uint64 total;
        for (uint8 i = 0; i < 5; ++i) total += amounts[i];
        return total;
    }

    function deposit(uint8 asset, uint64 amount) external onlyOwner idle nonReentrant {
        require(asset < 5 && amount > 0, "invalid deposit");
        uint256 backing = portfolioValue();
        if (shares != 0) require(backing > 0, "zero backing");
        uint256 minted = shares == 0 ? backing + amount : Math.mulDiv(amount, shares, backing);
        require(minted != 0, "deposit dust");
        uint256 beforeBalance = token(asset).balanceOf(address(this));
        token(asset).safeTransferFrom(owner, address(this), amount);
        require(token(asset).balanceOf(address(this)) == beforeBalance + amount, "short deposit");
        accounted[asset] += amount;
        require(portfolioValue() == backing + amount, "short deposit");
        shares += minted;
        ++version;
        emit Deposit(asset, amount, minted);
    }

    function withdraw(uint8 asset, uint64 amount) external onlyOwner idle nonReentrant {
        require(asset < 5 && amount > 0, "invalid withdrawal");
        require(amount <= accounted[asset], "insufficient asset");
        uint256 burned = _burnFor(amount);
        accounted[asset] -= amount;
        token(asset).safeTransfer(owner, amount);
        ++version;
        emit Withdrawal(asset, amount, burned);
    }

    function _burnFor(uint64 amount) private returns (uint256 burned) {
        uint256 backing = portfolioValue();
        require(amount <= backing, "insufficient backing");
        require(shares != 0, "no shares");
        burned = Math.mulDiv(amount, shares, backing, Math.Rounding.Ceil);
        require(burned < shares || amount == backing, "redeem all remaining backing");
        shares -= burned;
    }

    function configureFunding(uint8[5] calldata order, bool[5] calldata protection, uint64[5] calldata reserveAmounts, bool permitStock)
        external onlyOwner idle {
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
        reserves = reserveAmounts;
        stockPermitted = permitStock;
        ++version;
    }

    function setPolicy(externalEuint64 budget, externalEuint64 minRemaining, uint64 expiry, bytes calldata proof)
        external onlyOwner idle {
        require(block.timestamp >= periodExpiry && expiry > block.timestamp, "active or invalid period");
        require(proof.length != 0, "proof required");
        remainingBudget = FHE.fromExternal(budget, proof);
        minimumRemaining = FHE.fromExternal(minRemaining, proof);
        _share(remainingBudget);
        _share(minimumRemaining);
        periodExpiry = expiry;
        ++version;
        emit PolicyUpdated(expiry);
    }

    function setMinimum(externalEuint64 minRemaining, bytes calldata proof) external onlyOwner idle {
        require(proof.length != 0 && block.timestamp < periodExpiry, "active period required");
        minimumRemaining = FHE.fromExternal(minRemaining, proof);
        _share(minimumRemaining);
        ++version;
    }

    function _eligible(uint8 asset, uint64 balance) private view returns (uint64) {
        if (protectedAssets[asset] || balance <= reserves[asset]) return 0;
        if (asset > 0 && !exchange.routeActive(asset)) return 0;
        if (asset == 4 && !stockPermitted) return 0;
        return balance - reserves[asset];
    }

    function previewPayment(uint64 amount) public view returns (uint64[5] memory legs, uint64 debit, bool fundable) {
        uint64[5] memory holdings = balances();
        uint64 available = _eligible(0, holdings[0]);
        legs[0] = available < amount ? available : amount;
        uint64 shortfall = amount - legs[0];
        uint64 fee = exchange.fee(shortfall);
        debit = amount + fee;
        uint64 needed = shortfall + fee;
        for (uint8 i = 1; i < 5; ++i) {
            uint8 asset = fundingOrder[i];
            available = _eligible(asset, holdings[asset]);
            legs[asset] = available < needed ? available : needed;
            needed -= legs[asset];
        }
        fundable = amount > 0 && needed == 0 && token(0).balanceOf(address(exchange)) >= shortfall;
    }

    function requestPayment(bytes32 id, address recipient, uint64 amount, uint64 maxDebit, uint64 deadline)
        external onlyOwner idle nonReentrant {
        require(id != bytes32(0) && _requests[id].status == Status.None, "duplicate or empty ID");
        require(recipient != address(0) && recipient != owner && recipient != address(this) && recipient != address(exchange), "invalid recipient");
        for (uint8 i = 0; i < 5; ++i) require(recipient != address(token(i)), "token recipient");
        require(amount > 0 && deadline > block.timestamp && deadline <= periodExpiry, "invalid payment deadline");
        (uint64[5] memory legs, uint64 debit, bool fundable) = previewPayment(amount);
        Request storage req = _requests[id];
        req.recipient = recipient;
        req.amount = amount;
        req.debit = debit;
        req.deadline = deadline;
        req.version = version;
        req.exchangeRevision = exchange.revision();
        req.legs = legs;
        if (!fundable || debit > maxDebit) {
            _finish(id, Status.Declined, 0, 0);
            return;
        }
        ebool allowed = FHE.and(
            FHE.ge(remainingBudget, debit),
            FHE.le(minimumRemaining, portfolioValue() - debit)
        );
        req.authorized = FHE.makePubliclyDecryptable(allowed);
        req.status = Status.Requested;
        activeRequest = id;
        emit PaymentRequested(id, recipient, amount, ebool.unwrap(req.authorized));
    }

    function finalizePayment(bytes32 id, bool allowed, bytes calldata proof) external onlyOwner nonReentrant {
        Request storage req = _requests[id];
        require(id != bytes32(0) && activeRequest == id && req.status == Status.Requested, "request not pending");
        if (block.timestamp > req.deadline || block.timestamp >= periodExpiry) {
            _finish(id, Status.Expired, 0, 0);
            return;
        }
        bytes32[] memory handles = new bytes32[](1);
        handles[0] = ebool.unwrap(req.authorized);
        FHE.checkSignatures(handles, abi.encode(allowed), proof);
        (uint64[5] memory legs, uint64 debit, bool fundable) = previewPayment(req.amount);
        if (!allowed || !fundable || req.version != version || req.exchangeRevision != exchange.revision()
            || debit != req.debit || keccak256(abi.encode(legs)) != keccak256(abi.encode(req.legs))) {
            _finish(id, Status.Declined, 0, 0);
            return;
        }
        _burnFor(debit);
        for (uint8 i = 0; i < 5; ++i) accounted[i] -= legs[i];
        IERC20 stable = token(0);
        uint256 beforeBalance = stable.balanceOf(req.recipient);
        uint64 direct = legs[0];
        if (direct > 0) stable.safeTransfer(req.recipient, direct);
        if (req.amount > direct) {
            legs[0] = 0;
            for (uint8 i = 1; i < 5; ++i) if (legs[i] > 0) token(i).forceApprove(address(exchange), legs[i]);
            exchange.convert(legs, req.amount - direct, req.recipient);
            for (uint8 i = 1; i < 5; ++i) if (legs[i] > 0) token(i).forceApprove(address(exchange), 0);
        }
        require(stable.balanceOf(req.recipient) == beforeBalance + req.amount, "short merchant receipt");
        remainingBudget = FHE.sub(remainingBudget, debit);
        _share(remainingBudget);
        ++version;
        _finish(id, Status.Settled, req.amount, debit);
    }

    function cancelPayment(bytes32 id) external onlyOwner {
        require(id != bytes32(0) && activeRequest == id, "request not pending");
        _finish(id, Status.Expired, 0, 0);
    }

    function expirePayment(bytes32 id) external {
        require(id != bytes32(0) && activeRequest == id && block.timestamp > _requests[id].deadline, "not expired");
        _finish(id, Status.Expired, 0, 0);
    }

    function _finish(bytes32 id, Status status, uint64 received, uint64 debit) private {
        Request storage req = _requests[id];
        req.status = status;
        activeRequest = bytes32(0);
        emit PaymentFinalized(id, req.recipient, received, debit, status);
    }

    function _share(euint64 value) private {
        FHE.allowThis(value);
        FHE.allow(value, owner);
    }
}
