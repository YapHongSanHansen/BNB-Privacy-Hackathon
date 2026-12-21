// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @notice Public, valueless test units. Each unit represents $1 of the named asset at a fixed demonstration rate.
contract ValueTestToken is ERC20 {
    constructor(string memory name_, string memory symbol_) ERC20(name_, symbol_) {}
    function decimals() public pure override returns (uint8) { return 6; }
    function mint(address recipient, uint256 amount) external { _mint(recipient, amount); }
}

/// @notice Fixed-rate, inventory-backed test exchange. No real asset or market price is implied.
contract PortfolioExchange is ReentrancyGuard {
    using SafeERC20 for IERC20;
    uint64 public constant FEE_BPS = 50;
    address public immutable owner;
    address[5] public tokens;
    uint64[5] public routeExpiry;
    bool[5] public eligible;
    uint256 public revision;
    event RouteUpdated(uint8 indexed asset, uint64 expiry, bool eligible);
    event Converted(address indexed payer, address indexed recipient, uint64 output, uint64[5] inputs);

    constructor() {
        require(block.chainid == 97, "BSC testnet only");
        owner = msg.sender;
        tokens[0] = address(new ValueTestToken("Vaultide Test USDC Value", "vUSDC"));
        tokens[1] = address(new ValueTestToken("Vaultide Test BNB Value", "vBNB"));
        tokens[2] = address(new ValueTestToken("Vaultide Test SOL Value", "vSOL"));
        tokens[3] = address(new ValueTestToken("Vaultide Test ETH Value", "vETH"));
        tokens[4] = address(new ValueTestToken("Vaultide Mock NVIDIA Value", "vNVDA"));
        for (uint8 i = 1; i < 4; ++i) {
            eligible[i] = true;
            routeExpiry[i] = uint64(block.timestamp + 365 days);
        }
    }

    function setRoute(uint8 asset, uint64 expiry, bool allowed) external {
        require(msg.sender == owner && asset > 0 && asset < 5, "invalid route authority");
        routeExpiry[asset] = expiry;
        eligible[asset] = allowed;
        ++revision;
        emit RouteUpdated(asset, expiry, allowed);
    }

    function routeActive(uint8 asset) public view returns (bool) {
        return eligible[asset] && routeExpiry[asset] >= block.timestamp;
    }

    /// @notice Round the converted portion's 50 bps fee half up to the smallest test token unit.
    function fee(uint64 amount) public pure returns (uint64) {
        return uint64((uint256(amount) * FEE_BPS + 5000) / 10000);
    }

    function convert(uint64[5] calldata inputs, uint64 output, address recipient) external nonReentrant {
        require(inputs[0] == 0 && output > 0 && recipient != address(0), "invalid conversion");
        uint256 total;
        for (uint8 i = 1; i < 5; ++i) {
            if (inputs[i] == 0) continue;
            require(routeActive(i), "route unavailable");
            IERC20(tokens[i]).safeTransferFrom(msg.sender, address(this), inputs[i]);
            total += inputs[i];
        }
        require(total == uint256(output) + fee(output), "incorrect conversion amount");
        IERC20 stable = IERC20(tokens[0]);
        uint256 beforeBalance = stable.balanceOf(recipient);
        stable.safeTransfer(recipient, output);
        require(stable.balanceOf(recipient) == beforeBalance + output, "short output");
        emit Converted(msg.sender, recipient, output, inputs);
    }
}
