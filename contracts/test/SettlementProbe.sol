// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;
import {PortfolioExchange} from "../v2/PortfolioExchange.sol";
import {PortfolioVault} from "../v2/PortfolioVault.sol";
import {externalEuint64,euint64} from "@fhevm/solidity/lib/FHE.sol";

// Run in the local VM only, against a test-only plaintext arithmetic replacement.
contract SettlementProbe {
    function input(uint256 n) private pure returns(externalEuint64){return externalEuint64.wrap(bytes32(n));}
    constructor() {
        PortfolioExchange ex=new PortfolioExchange();
        PortfolioVault v=new PortfolioVault(address(ex));
        v.fundExample();
        uint64 deadline=uint64(block.timestamp+600);
        v.setPolicy(input(400e6),input(0),deadline+600,hex"01");
        address to=address(0xBEEF);
        bytes32 a=bytes32(uint256(1));
        bytes32 b=bytes32(uint256(2));
        v.requestPayment(a,to,350e6,351250000,deadline);
        try v.requestPayment(b,to,50e6,51e6,deadline){revert("concurrent");}catch{}
        try v.withdraw(0,1){revert("withdrew pending funds");}catch{}
        v.finalizePayment(a,true,hex"01");
        require(v.token(0).balanceOf(to)==350e6 && v.portfolioValue()==1648750000 && v.shares()==1648750000,"receipt or shares");
        uint64[5] memory bal=v.balances();
        require(bal[0]==0 && bal[1]==0 && bal[2]==448750000 && bal[3]==800e6 && bal[4]==400e6,"allocation");
        require(uint256(euint64.unwrap(v.remainingBudget()))==48750000,"debit not charged");
        try v.requestPayment(a,to,350e6,351250000,deadline){revert("replay");}catch{}
        try v.setPolicy(input(400e6),input(0),deadline,hex"01"){revert("reset period");}catch{}
        v.requestPayment(b,to,50e6,51e6,deadline);
        v.finalizePayment(b,false,hex"01");
        require(v.requestInfo(b).status==PortfolioVault.Status.Declined && v.shares()==1648750000,"second bill");
        v.requestPayment(bytes32(uint256(3)),to,10e6,11e6,deadline);
        ex.setRoute(2,0,false);
        v.finalizePayment(bytes32(uint256(3)),true,hex"01");
        require(v.token(0).balanceOf(to)==350e6 && v.shares()==1648750000,"route changed");
        require(uint256(euint64.unwrap(v.remainingBudget()))==48750000,"double charge");
    }
}
