import {createVM} from "@ethereumjs/vm";
import {createCustomCommon,Mainnet,Hardfork} from "@ethereumjs/common";
import {hexToBytes,bytesToHex} from "@ethereumjs/util";
import {createBlock} from "@ethereumjs/block";
import {readFileSync} from "node:fs";
import solc from "solc";
import {Interface} from "ethers";
const common=createCustomCommon({chainId:97},Mainnet,{hardfork:Hardfork.Cancun});
const vm=await createVM({common});
const block=createBlock({header:{timestamp:1800000000n,gasLimit:60000000n}}, {common});
const read=path=>readFileSync(path,"utf8");
const path="contracts/test/AllocationProbe.sol";
const compiled=JSON.parse(solc.compile(JSON.stringify({language:"Solidity",sources:{[path]:{content:read(path)}},settings:{
  optimizer:{enabled:true,runs:200},viaIR:true,evmVersion:"cancun",outputSelection:{"*":{"AllocationProbe":["evm.bytecode.object"]}}
}}),{import:name=>({contents:read((name.startsWith("contracts/")?"":"node_modules/")+name)})}));
if(!compiled.contracts) throw Error(compiled.errors.map(e=>e.formattedMessage).join("\n"));
// Compile a separate economic test in memory. The actual build and PortfolioProbe use the real Zama imports.
const settlementPath="contracts/test/SettlementProbe.sol";
const policy=JSON.parse(solc.compile(JSON.stringify({language:"Solidity",sources:{
  [settlementPath]:{content:read(settlementPath)},
  "@fhevm/solidity/lib/FHE.sol":{content:read("contracts/test/PolicyArithmetic.sol")},
  "@fhevm/solidity/config/ZamaConfig.sol":{content:"pragma solidity 0.8.30; abstract contract ZamaBscConfig {}"}
},settings:{optimizer:{enabled:true,runs:200},viaIR:true,evmVersion:"cancun",outputSelection:{"*":{"SettlementProbe":["evm.bytecode.object"]}}}}),
{import:name=>({contents:read((name.startsWith("contracts/")?"":"node_modules/")+name)})}));
if(!policy.contracts) throw Error(policy.errors.map(e=>e.formattedMessage).join("\n"));
const probes={
  "SettlementProbe (plaintext policy unit test only)": "0x"+policy.contracts[settlementPath].SettlementProbe.evm.bytecode.object,
  AllocationProbe:"0x"+compiled.contracts[path].AllocationProbe.evm.bytecode.object,
  PortfolioProbe:JSON.parse(read("contracts/dist/PortfolioProbe.json")).bytecode
};
for(const [name,code] of Object.entries(probes)){
  const result=await vm.evm.runCall({block,data:hexToBytes(code),gasLimit:50000000n});
  if(result.execResult.exceptionError||!result.createdAddress){
    const reason=new Interface([]).parseError(bytesToHex(result.execResult.returnValue));
    throw Error(name+" failed "+(reason?.args[0]??result.execResult.exceptionError));
  }
  console.log(name,"passed in local EVM, gas",String(result.execResult.executionGasUsed));
}
