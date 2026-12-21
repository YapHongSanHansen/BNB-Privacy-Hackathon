// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

// Test-only arithmetic double. Used in memory by scripts/test-contracts.mjs only.
// No encryption or proof verification. Cannot be used to establish privacy.
type euint64 is bytes32;
type ebool is bytes32;
type externalEuint64 is bytes32;
library FHE {
    function wrap(uint64 n) internal pure returns(euint64){return euint64.wrap(bytes32(uint256(n)));}
    function read(euint64 n) internal pure returns(uint64){return uint64(uint256(euint64.unwrap(n)));}
    function fromExternal(externalEuint64 n,bytes memory) internal pure returns(euint64){return euint64.wrap(externalEuint64.unwrap(n));}
    function ge(euint64 a,uint64 b) internal pure returns(ebool){return ebool.wrap(bytes32(uint256(read(a)>=b?1:0)));}
    function le(euint64 a,uint64 b) internal pure returns(ebool){return ebool.wrap(bytes32(uint256(read(a)<=b?1:0)));}
    function and(ebool a,ebool b) internal pure returns(ebool){return ebool.wrap(ebool.unwrap(a)&ebool.unwrap(b));}
    function sub(euint64 a,uint64 b) internal pure returns(euint64){return wrap(read(a)-b);}
    function makePubliclyDecryptable(ebool a) internal pure returns(ebool){return a;}
    function allowThis(euint64) internal pure {}
    function allow(euint64,address) internal pure {}
    function checkSignatures(bytes32[] memory handles,bytes memory decision,bytes memory) internal pure {
        require(handles.length==1 && keccak256(abi.encode(handles[0]))==keccak256(decision),"wrong decision");
    }
}
