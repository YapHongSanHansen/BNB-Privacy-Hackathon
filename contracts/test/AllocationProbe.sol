// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;
import {AllocationVault, AllocationToken} from "../allocation/AllocationVault.sol";

contract Counterparty {
    function pay(AllocationVault vault, bytes32 ref) external {
        AllocationToken usdc = vault.usdc();
        usdc.mint(500e6);
        usdc.approve(address(vault),500e6);
        vault.receivePayment(ref,500e6,vault.splitVersion(),uint64(block.timestamp+60));
    }
    function fill(AllocationVault vault,uint64 version) external {
        vault.eth().mint(40000);
        vault.eth().approve(address(vault),40000);
        vault.usdc().mint(120000);
        vault.usdc().approve(address(vault),120000);
        vault.fill(version,80e6,40000,120000,uint64(block.timestamp+60));
    }
    function change(AllocationVault vault) external { vault.setSplit(0); }
}

contract AllocationProbe {
    constructor(){
        AllocationVault vault = new AllocationVault();
        Counterparty payer = new Counterparty();
        vault.setSplit(4000);
        try payer.change(vault) {revert("foreign policy accepted");} catch {}
        payer.pay(vault,bytes32(uint256(1)));
        require(vault.usdcBalance()==500e6 && vault.ethBalance()==0,"missing fallback");
        try payer.pay(vault,bytes32(uint256(1))){revert("replay");} catch {}
        vault.eth().mint(1e6);
        vault.eth().transfer(address(vault.exchange()),1e6);
        payer.pay(vault,bytes32(uint256(2)));
        require(vault.usdcBalance()==800e6 && vault.ethBalance()==99500,"incorrect split");
        require(vault.eth().balanceOf(address(vault))==99500,"incorrect ETH receipt");
        vault.pay(address(this),false,700e6);
        vault.setOffer(80e6,20e6,1999e6,2001e6,15,uint64(block.timestamp+60));
        uint64 version=vault.offerVersion();
        try vault.pay(address(this),false,1){revert("commitment spent");} catch {}
        try payer.fill(vault,version-1){revert("stale offer");} catch {}
        payer.fill(vault,version);
        require(vault.usdcBalance()==20120000 && vault.ethBalance()==139500,"bad inventory");
        require(vault.usdc().balanceOf(address(payer))==80e6,"taker underpaid");
        require(vault.committed()==0,"reservation not released");
        try payer.fill(vault,version){revert("overfill");} catch {}
        vault.setOffer(0,0,0,0,0,0);
        vault.pay(address(this),false,20120000);
        require(vault.usdcBalance()==0,"failed to withdraw");
    }
}
