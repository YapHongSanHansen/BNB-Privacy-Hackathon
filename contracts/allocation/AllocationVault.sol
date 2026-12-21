// SPDX-License-Identifier: MIT
pragma solidity ^0.8.30;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @dev Public, freely mintable, six-decimal BSC test assets. No production value.
contract AllocationToken is ERC20 {
    constructor(string memory name_, string memory symbol_) ERC20(name_, symbol_) {}
    function decimals() public pure override returns (uint8) { return 6; }
    function mint(uint256 amount) external { _mint(msg.sender, amount); }
}

/// @dev Fund with mock ETH. Fixed fictional rate of 2,000 USDC per ETH.
contract AllocationTestExchange {
    AllocationToken public immutable usdc;
    AllocationToken public immutable eth;
    constructor(AllocationToken usdc_, AllocationToken eth_) { usdc = usdc_; eth = eth_; }
    function convert(uint256 input, uint256 output) external {
        require(output > 0 && output == (input - (input * 50 + 5000) / 10000) / 2000, "invalid quote");
        require(usdc.transferFrom(msg.sender, address(this), input), "input failed");
        require(eth.transfer(msg.sender, output), "output failed");
    }
}

/// @notice Separate, public-amount test vault for receive splits and bilateral liquidity offers.
contract AllocationVault is ReentrancyGuard {
    address public immutable owner;
    AllocationToken public immutable usdc;
    AllocationToken public immutable eth;
    AllocationTestExchange public immutable exchange;
    uint16 public ethBps;
    uint64 public splitVersion;
    uint256 public usdcBalance;
    uint256 public ethBalance;
    mapping(address => mapping(bytes32 => bool)) public received;
    uint256 public reserved;
    uint256 public reserveFloor;
    uint256 public minPrice;
    uint256 public maxPrice;
    uint16 public minFeeBps;
    uint64 public expiry;
    uint64 public offerVersion;

    event Received(bytes32 indexed id, address indexed payer, uint256 input, uint256 keptUsdc, uint256 ethReceived, uint256 fee, bool converted, uint256 roundingCost);
    event OfferUpdated(uint64 indexed version, uint256 amount, uint64 expiry);
    event Filled(uint64 indexed version, address indexed taker, uint256 usdcOut, uint256 ethIn, uint256 fee);
    event Paid(address indexed recipient, address indexed token, uint256 amount);

    modifier onlyOwner() { require(msg.sender == owner, "owner only"); _; }
    constructor() {
        require(block.chainid == 97 || block.chainid == 31337, "test chain only");
        owner = msg.sender;
        usdc = new AllocationToken("Vaultide Test USDC", "vtUSDC");
        eth = new AllocationToken("Vaultide Test ETH", "vtETH");
        exchange = new AllocationTestExchange(usdc, eth);
    }
    function setSplit(uint16 bps) external onlyOwner {
        require(bps <= 10000, "invalid split");
        ethBps = bps;
        ++splitVersion;
    }
    function fund(uint256 amount) external onlyOwner nonReentrant {
        _pull(usdc, msg.sender, amount);
        usdcBalance += amount;
    }
    function receivePayment(bytes32 id, uint256 input, uint64 version, uint64 deadline) external nonReentrant {
        require(input > 0 && id != bytes32(0) && !received[msg.sender][id], "invalid receipt");
        require(version == splitVersion && block.timestamp <= deadline, "stale receive terms");
        received[msg.sender][id] = true;
        _pull(usdc, msg.sender, input);
        uint256 leg = input * ethBps / 10000;
        uint256 fee = (leg * 50 + 5000) / 10000;
        uint256 output = (leg - fee) / 2000;
        if (output > 0) {
            try this.executeConversion(leg, output) {
                usdcBalance += input - leg;
                ethBalance += output;
                emit Received(id, msg.sender, input, input - leg, output, fee, true, leg - fee - output * 2000);
                return;
            } catch {}
        }
        usdcBalance += input;
        emit Received(id, msg.sender, input, input, 0, 0, false, 0);
    }
    function executeConversion(uint256 input, uint256 output) external {
        require(msg.sender == address(this), "self only");
        uint256 beforeIn = usdc.balanceOf(address(this));
        uint256 beforeOut = eth.balanceOf(address(this));
        usdc.approve(address(exchange), input);
        exchange.convert(input, output);
        usdc.approve(address(exchange), 0);
        require(beforeIn - usdc.balanceOf(address(this)) == input && eth.balanceOf(address(this)) - beforeOut == output, "incorrect settlement");
    }
    function setOffer(uint256 amount, uint256 floor, uint256 low, uint256 high, uint16 fee, uint64 until) external onlyOwner {
        require(floor <= usdcBalance && amount <= usdcBalance - floor, "inventory exceeded");
        require(amount == 0 || (low > 0 && high >= low && fee <= 10000 && until > block.timestamp), "invalid offer");
        reserved = amount;
        reserveFloor = floor;
        minPrice = low;
        maxPrice = high;
        minFeeBps = fee;
        expiry = until;
        ++offerVersion;
        emit OfferUpdated(offerVersion, amount, until);
    }
    function committed() public view returns (uint256) { return block.timestamp <= expiry ? reserved : 0; }
    function fill(uint64 version, uint256 usdcOut, uint256 ethIn, uint256 fee, uint64 deadline) external nonReentrant {
        require(version == offerVersion && block.timestamp <= deadline && block.timestamp <= expiry, "expired offer");
        require(usdcOut > 0 && ethIn > 0 && usdcOut <= reserved, "invalid inventory");
        require(usdcOut * 1e6 >= minPrice * ethIn && usdcOut * 1e6 <= maxPrice * ethIn, "price out of bounds");
        require(fee >= (usdcOut * minFeeBps + 9999) / 10000, "fee too low");
        require(usdcBalance - usdcOut >= reserveFloor, "reserve floor");
        _pull(eth, msg.sender, ethIn);
        if (fee > 0) _pull(usdc, msg.sender, fee);
        reserved -= usdcOut;
        usdcBalance = usdcBalance - usdcOut + fee;
        ethBalance += ethIn;
        _push(usdc, msg.sender, usdcOut);
        emit Filled(version, msg.sender, usdcOut, ethIn, fee);
    }
    function pay(address recipient, bool payEth, uint256 amount) external onlyOwner nonReentrant {
        require(recipient != address(0) && recipient != address(this) && amount > 0, "invalid payment");
        AllocationToken token = payEth ? eth : usdc;
        if (payEth) ethBalance -= amount;
        else {
            require(usdcBalance - amount >= committed() + reserveFloor, "funds reserved");
            usdcBalance -= amount;
        }
        _push(token, recipient, amount);
        emit Paid(recipient, address(token), amount);
    }
    function _pull(AllocationToken token, address from, uint256 amount) internal {
        uint256 before = token.balanceOf(address(this));
        require(token.transferFrom(from, address(this), amount) && token.balanceOf(address(this)) - before == amount, "incorrect input");
    }
    function _push(AllocationToken token, address to, uint256 amount) internal {
        uint256 before = token.balanceOf(to);
        require(token.transfer(to, amount) && token.balanceOf(to) - before == amount, "incorrect output");
    }
}
