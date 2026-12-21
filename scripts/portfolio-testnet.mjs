import { existsSync, readFileSync, writeFileSync, renameSync } from "node:fs";
import { Contract, ContractFactory, JsonRpcProvider, getCreateAddress, formatEther, keccak256, parseEther } from "ethers";
import { bscTestnet } from "@zama-fhe/sdk/chains";
import { readConfig, wallets } from "./wallets.mjs";
import { matchRuntime } from "../apps/web/runtime.ts";

const file = "deployments/portfolio-testnet.json";
const read = path => JSON.parse(readFileSync(path, "utf8"));
const artifact = name => read("contracts/dist/"+name+".json");
const mode = process.argv[2];
const cap = parseEther("0.005");
class Check extends Error {}
function requireOk(value, reason) { if (!value) throw new Check(reason); }
let provider, stage = "startup";
async function run() {
  requireOk(["deploy","verify"].includes(mode),"Choose deploy or verify.");
  const send = mode==="deploy";
  const env = existsSync(".env") ? readConfig() : {};
  const url = new URL(env.BSC_TESTNET_RPC_URL || "https://bsc-testnet-dataseed.bnbchain.org");
  requireOk(url.protocol==="https:","HTTPS required.");
  provider = new JsonRpcProvider(url.href,97,{batchMaxCount:1,cacheTimeout:-1,pollingInterval:1500});
  const signer = send ? wallets(env,provider).sender : undefined;
  const owner = read("deployments/bsc-testnet.json").owner;
  requireOk(!send || signer.address===owner,"Deployer differs from the original testnet owner.");
  requireOk(await provider.send("eth_chainId",[])==="0x61","Only BSC testnet allowed.");
  for (const a of [bscTestnet.aclContractAddress,bscTestnet.kmsContractAddress,bscTestnet.inputVerifierContractAddress])
    requireOk(await provider.getCode(a)!=="0x","Zama contract missing.");
  if (!existsSync(file)) {
    requireOk(send,"Missing deployment record.");
    writeFileSync(file,JSON.stringify({chainId:97,network:"BSC testnet",owner,contracts:{}},null,2)+"\n",{flag:"wx"});
  }
  const state = read(file);
  requireOk(state.chainId===97 && state.owner===owner,"Deployment file mismatch.");
  const save=()=>{
    if(!send)return;
    writeFileSync(file+".tmp",JSON.stringify(state,null,2)+"\n");
    renameSync(file+".tmp",file);
  };
  let spent=0n;
  async function checkRuntime(name,address){
    requireOk(matchRuntime(await provider.getCode(address),artifact(name)),"Unexpected bytecode for "+name);
  }
  async function deploy(name,...args) {
    stage=name;
    const build=artifact(name);
    const init=await new ContractFactory(build.abi,build.bytecode).getDeployTransaction(...args);
    if(!state.contracts[name]){
      requireOk(send,"Missing deployment for "+name);
      const gas=await provider.estimateGas({...init,from:owner});
      const gasPrice=BigInt(await provider.send("eth_gasPrice",[]));
      const gasLimit=gas*12n/10n;
      requireOk(gasPrice>0n && spent+gasLimit*gasPrice<=cap && gasPrice*gasLimit<=await provider.getBalance(owner),"Gas cap or balance exceeded.");
      console.log(name,"estimated gas in tBNB",formatEther(gas*gasPrice));
      const nonce=await provider.getTransactionCount(owner,"pending");
      requireOk(nonce===await provider.getTransactionCount(owner,"latest"),"Another owner transaction is pending.");
      requireOk(await provider.send("eth_chainId",[])==="0x61","Network changed.");
      const raw=await signer.signTransaction({...init,nonce,type:0,gasPrice,gasLimit,chainId:97,value:0n});
      const address=getCreateAddress({from:owner,nonce});
      state.contracts[name]={address,transaction:keccak256(raw),compiler:build.compiler,status:"pending"};
      save();
      console.log("Submitting",state.contracts[name].transaction);
      await provider.broadcastTransaction(raw);
    }
    const entry=state.contracts[name];
    const receipt=await provider.waitForTransaction(entry.transaction,2,90000);
    const tx=await provider.getTransaction(entry.transaction);
    requireOk(receipt?.status===1 && receipt.contractAddress===entry.address && receipt.from===owner &&
      tx?.chainId===97n && tx.to===null && tx.value===0n && tx.data===init.data,"Creation receipt or constructor mismatch.");
    await checkRuntime(name,entry.address);
    const contract=new Contract(entry.address,build.abi,provider);
    requireOk(await contract.owner()===owner,"Unexpected contract owner.");
    spent+=receipt.fee;
    Object.assign(entry,{status:"confirmed",block:receipt.blockNumber,feeWei:String(receipt.fee)});
    save();
    console.log(name,"confirmed",entry.address,"block",receipt.blockNumber);
    return contract;
  }
  const exchange=await deploy("PortfolioExchange");
  const vault=await deploy("PortfolioVault",exchange.target);
  requireOk(await vault.exchange()===exchange.target,"Wrong portfolio exchange.");
  const allocation=await deploy("AllocationVault");
  stage="child contract checks";
  const tokens={};
  for(const [i,symbol] of ["vUSDC","vBNB","vSOL","vETH","vNVDA"].entries()){
    const address=await exchange.tokens(i);
    await checkRuntime("ValueTestToken",address);
    const token=new Contract(address,artifact("ValueTestToken").abi,provider);
    requireOk(await vault.token(i)===address && await token.symbol()===symbol && await token.decimals()===6n,"Unexpected portfolio token.");
    tokens[symbol]=address;
  }
  const route=await allocation.exchange();
  await checkRuntime("AllocationTestExchange",route);
  const adapter=new Contract(route,artifact("AllocationTestExchange").abi,provider);
  for(const field of ["usdc","eth"]){
    const address=await allocation[field]();
    await checkRuntime("AllocationToken",address);
    const token=new Contract(address,artifact("AllocationToken").abi,provider);
    const symbol=field==="usdc"?"vtUSDC":"vtETH";
    requireOk(await token.symbol()===symbol && await token.decimals()===6n && await adapter[field]()===address,"Allocation asset mismatch.");
    tokens[symbol]=address;
  }
  requireOk(new Set(Object.values(tokens)).size===7,"Duplicate assets.");
  if (!send) requireOk(state.allocationExchange===route && Object.entries(tokens).every(([k,v])=>state.tokens?.[k]===v),"Unexpected deployment manifest.");
  Object.assign(state,{tokens,allocationExchange:route,totalFeeWei:String(spent)});
  save();
  console.log("All creation transactions, owner addresses, runtimes and seven test tokens confirmed. Gas",formatEther(spent),"tBNB.");
}
try {await run();}
catch(e){console.error(stage,e instanceof Check?e.message:e.code||"Verification incomplete. Inspect saved hashes before retrying.");process.exitCode=1;}
finally{provider?.destroy();}
