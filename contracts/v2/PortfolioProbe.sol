// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {PortfolioExchange, ValueTestToken} from "./PortfolioExchange.sol";
import {PortfolioVault} from "./PortfolioVault.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

/// @notice Run as a contract-creation eth_call on chain 97. No tokens or state survive the call.
contract PortfolioProbe {
    constructor() {
        PortfolioExchange exchange = new PortfolioExchange();
        PortfolioVault vault = new PortfolioVault(address(exchange));
        vault.fundExample();
        require(vault.portfolioValue() == 2000e6 && vault.shares() == 2000e6, "initial fixture");
        (uint64[5] memory legs, uint64 debit, bool fundable) = vault.previewPayment(350e6);
        require(fundable && debit == 351250000 && legs[0] == 100e6 && legs[1] == 150e6
            && legs[2] == 101250000 && legs[3] == 0 && legs[4] == 0, "default allocation");
        uint8[5] memory order = [uint8(0),1,2,3,4];
        bool[5] memory protection = [false,false,true,true,false];
        uint64[5] memory reserves;
        vault.configureFunding(order, protection, reserves, false);
        (,,fundable) = vault.previewPayment(350e6);
        require(!fundable, "protection not enforced");
        vault.withdraw(1,150e6);
        vault.withdraw(2,550e6);
        vault.withdraw(3,800e6);
        vault.configureFunding(order, protection, reserves, true);
        (,,fundable) = vault.previewPayment(350e6);
        require(!fundable, "stock issuer gate ignored");
        exchange.setRoute(4, uint64(block.timestamp + 600), true);
        (legs,debit,fundable) = vault.previewPayment(350e6);
        require(fundable && debit == 351250000 && legs[4] == 251250000, "stock allocation");
        vault.configureFunding(order, protection, reserves, false);
        (,,fundable) = vault.previewPayment(350e6);
        require(!fundable, "stock permission ignored");
        vault.configureFunding(order, protection, reserves, true);
        exchange.setRoute(4, 1, true);
        (,,fundable) = vault.previewPayment(350e6);
        require(!fundable, "expired stock quote accepted");
        ValueTestToken(address(vault.token(0))).mint(address(vault), uint256(type(uint64).max) + 1);
        require(vault.portfolioValue() == 500e6, "gifts counted as deposits");
        vault.rescueGift(0, uint256(type(uint64).max) + 1);
        vault.withdraw(4,400e6);
        vault.withdraw(0,100e6);
        require(vault.portfolioValue() == 0 && vault.shares() == 0, "final redemption");
        IERC20 stable = vault.token(0);
        stable.approve(address(vault),100e6);
        vault.deposit(0,100e6);
        require(vault.portfolioValue() == 100e6 && vault.shares() == 100e6, "reinitialized");
        // Exchange requires actual inventory and exact input and recipient balance delta.
        exchange.setRoute(1,uint64(block.timestamp + 600),true);
        ValueTestToken(address(vault.token(1))).mint(address(this),100500000);
        vault.token(1).approve(address(exchange),100500000);
        uint64[5] memory inputs;
        inputs[1] = 100500000;
        address recipient = address(0xBEEF);
        exchange.convert(inputs,100e6,recipient);
        require(stable.balanceOf(recipient) == 100e6,"short receipt");
    }
}
