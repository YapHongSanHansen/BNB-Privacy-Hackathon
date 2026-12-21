// Read-only integration smoke test of a freshly deployed demo. No signed transactions.
import { readFileSync } from "node:fs";
import { Contract, JsonRpcProvider } from "ethers";
import { ZamaSDK } from "@zama-fhe/sdk";
import { node, bscTestnet } from "@zama-fhe/sdk/node";
import { createConfig } from "@zama-fhe/sdk/ethers";
import { readConfig, wallets } from "./wallets.mjs";
import { matchRuntime } from "../apps/web/runtime.ts";

const read = path => JSON.parse(readFileSync(path,"utf8"));
const deployment=read("deployments/portfolio-testnet.json");
let sdk,provider,stage="configuration";
try {
  const env=readConfig();
  const network=env.BSC_TESTNET_RPC_URL;
  if(new URL(network).protocol!=="https:" || deployment.chainId!==97)throw Error();
  provider=new JsonRpcProvider(network,97,{batchMaxCount:1,cacheTimeout:-1});
  if(await provider.send("eth_chainId",[])!=="0x61")throw Error();
  const {sender}=wallets(env,provider);
  const owner=sender.address;
  if(owner!==deployment.owner)throw Error();
  const load=async name=>{
    const artifact=read("contracts/dist/"+name+".json");
    const {address,status}=deployment.contracts[name];
    if(status!=="confirmed" || !matchRuntime(await provider.getCode(address),artifact))throw Error();
    const contract=new Contract(address,artifact.abi,provider);
    if(await contract.owner()!==owner)throw Error();
    return contract;
  };
  const vault=await load("PortfolioVault");
  const allocation=await load("AllocationVault");
  const block=await provider.getBlock("latest");
  console.log("BSC testnet eth_call at block",block.number);
  const overrides={from:owner,blockTag:block.number};
  stage="allocation split";
  await allocation.setSplit.staticCall(4000,overrides);
  console.log("Allocation 40% split simulation passed.");
  if(!await vault.exampleFunded() && await vault.portfolioValue()===0n){
    stage="portfolio funding";
    await vault.fundExample.staticCall(overrides);
    console.log("Portfolio example funding simulation passed.");
  }
  if(await vault.periodExpiry()<=block.timestamp){
    stage="Zama encryption";
    sdk=new ZamaSDK(createConfig({signer:sender,permitTTL:1,chains:[{...bscTestnet,network}],relayers:{97:node()}}));
    const {encryptedValues,inputProof}=await sdk.encrypt({
      userAddress:owner,contractAddress:vault.target,
      values:[{type:"euint64",value:400000000n},{type:"euint64",value:0n}]
    });
    stage="encrypted policy verification";
    await vault.setPolicy.staticCall(encryptedValues[0],encryptedValues[1],block.timestamp+86400,inputProof,overrides);
    console.log("Encrypted policy simulation passed with real Zama inputs and proof.");
  }else console.log("Active period, skipping policy simulation.");
  console.log("No transactions broadcast.");
}catch(e){
  console.error(stage,"failed",e.code??e.name);
  process.exitCode=1;
}finally{sdk?.terminate();provider?.destroy();}
process.exit(process.exitCode??0);
