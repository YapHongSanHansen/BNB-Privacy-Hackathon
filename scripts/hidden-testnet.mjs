// One fixed testnet demonstration. Resume by hash. Never resubmit ambiguous transactions.
import {readConfig,wallets} from "./wallets.mjs";
import {readFileSync,existsSync,writeFileSync,renameSync} from "node:fs";
import {TOKEN,UNDERLYING} from "../apps/web/payment.ts";
import {ContractFactory,getCreateAddress,Contract,JsonRpcProvider,ZeroHash,id,keccak256,parseEther,formatEther} from "ethers";
import {setTimeout as delay} from "node:timers/promises";
import {ZamaSDK} from "@zama-fhe/sdk";
import {node,bscTestnet} from "@zama-fhe/sdk/node";
import {createConfig} from "@zama-fhe/sdk/ethers";
import {matchRuntime} from "../apps/web/runtime.ts";

const read=p=>JSON.parse(readFileSync(p,"utf8"));
const deployment=read("deployments/portfolio-testnet.json");
const original=read("deployments/payments.json");
const file="deployments/hidden-testnet.json";
const mode=process.argv[2];
const send=mode==="send";
let provider,sdk,payee,stage="initial checks";
class Check extends Error {}
function check(c,msg){if(!c)throw new Check(msg);}
async function main(){
  check(send||mode==="verify","Choose send or verify.");
  const env=readConfig(), network=env.BSC_TESTNET_RPC_URL;
  check(new URL(network).protocol==="https:" && deployment.chainId===97,"Testnet only.");
  provider=new JsonRpcProvider(network,97,{batchMaxCount:1,cacheTimeout:-1,pollingInterval:1500});
  check(await provider.send("eth_chainId",[])==="0x61","Wrong network.");
  const {sender,recipient}=wallets(env,provider);
  const owner=sender.address, to=recipient.address;
  check(owner===deployment.owner && to===original.recipient,"Use the same two demo wallets.");
  const art=read("contracts/dist/HiddenPortfolio.json");
  const asset=read("contracts/dist/HiddenAsset.json");
  const venue=read("contracts/dist/HiddenExchange.json");
  const token=new Contract(TOKEN,["function underlying() view returns(address)","function rate() view returns(uint256)","function wrap(address,uint256)"],provider);
  const usdc=new Contract(UNDERLYING,["function mint(address,uint256)","function approve(address,uint256) returns(bool)"],provider);
  check(await token.underlying()===UNDERLYING && await token.rate()===1n,"Unexpected wrapper");
  if(!existsSync(file)){
    check(send,"No recorded deployment.");
    const nonce=await provider.getTransactionCount(owner,"pending");
    const assets=Array.from({length:4},(_,i)=>getCreateAddress({from:owner,nonce:nonce+i}));
    const vault=getCreateAddress({from:owner,nonce:nonce+4});
    const exchange=getCreateAddress({from:vault,nonce:1});
    writeFileSync(file,JSON.stringify({chainId:97,vault,exchange,assets,recipient:to,owner,compiler:art.compiler,token:TOKEN,transactions:{}},null,2)+"\n",{flag:"wx"});
  }
  const address=read(file).vault;
  const v=new Contract(address,art.abi,provider);
  const state=read(file), history=state.transactions;
  check(state.vault===address && state.owner===owner && state.recipient===to && state.chainId===97,"Record mismatch.");
  function save(){
    if(!send)return;
    writeFileSync(file+".tmp",JSON.stringify(state,null,2)+"\n");
    renameSync(file+".tmp",file);
  }
  sdk=new ZamaSDK(createConfig({signer:sender,permitTTL:1,chains:[{...bscTestnet,network}],relayers:{97:node()}}));
  payee=new ZamaSDK(createConfig({signer:recipient,permitTTL:1,chains:[{...bscTestnet,network}],relayers:{97:node()}}));
  let spent=0n;
  async function step(name,target,method,args,build,creation){
    stage=name;
    const dest=target?.target??null;
    const init=target?null:await new ContractFactory(build.abi,build.bytecode).getDeployTransaction(...args());
    if(!history[name]){
      check(send,"No recorded transaction.");
      const tx=target?await target[method].populateTransaction(...await args()):init;
      const gasLimit=(await provider.estimateGas({...tx,from:owner}))*13n/10n;
      const gasPrice=BigInt(await provider.send("eth_gasPrice",[]));
      const nonce=await provider.getTransactionCount(owner,"pending");
      check(gasPrice>0n && spent+gasPrice*gasLimit<=parseEther("0.005") &&
        gasPrice*gasLimit<=await provider.getBalance(owner),"Gas cap exceeded.");
      check(await provider.send("eth_chainId",[])==="0x61" && (tx.to??null)===dest && (target || getCreateAddress({from:owner,nonce})===creation) &&
        nonce===await provider.getTransactionCount(owner,"latest"),"Network, vault or nonce changed.");
      const raw=await sender.signTransaction({...tx,chainId:97,nonce,gasLimit,gasPrice,type:0,value:0n});
      history[name]={hash:keccak256(raw),status:"pending"};
      save();
      console.log("Submitting",name,history[name].hash);
      await provider.broadcastTransaction(raw);
    }
    const entry=history[name];
    const receipt=await provider.waitForTransaction(entry.hash,2,90000);
    const tx=await provider.getTransaction(entry.hash);
    check(receipt?.status===1 && receipt.from===owner && receipt.to===dest && tx?.chainId===97n &&
      (target?tx.data.startsWith(target.interface.getFunction(method).selector):tx.data===init.data && receipt.contractAddress===creation),"Wrong transaction or failed receipt.");
    Object.assign(entry,{status:"confirmed",block:receipt.blockNumber,feeWei:String(receipt.fee)});
    spent+=receipt.fee;save();
    console.log(name,"confirmed",receipt.blockNumber);
    return receipt;
  }
  async function retry(work){
    for(let n=0;n<10;n++){
      try{return await work();}catch(e){if(n===9||e instanceof Check)throw e;}
      await delay(3500);
    }
  }
  const holdings=[];
  const labels=["BNB","SOL","ETH","Stock"];
  for(const [i,symbol] of labels.entries()){
    const addr=state.assets[i];
    await step("deploy"+symbol,null,null,()=>["Vaultide confidential test "+symbol,"c"+symbol],asset,addr);
    const t=new Contract(addr,asset.abi,provider);
    check(matchRuntime(await provider.getCode(addr),asset) && await t.owner()===owner && await t.symbol()==="c"+symbol,"Token mismatch.");
    holdings.push(t);
  }
  await step("deploy",null,null,()=>[state.assets],art,address);
  check(await v.exchange()===state.exchange && matchRuntime(await provider.getCode(state.exchange),venue) &&
    await new Contract(state.exchange,venue.abi,provider).vault()===address,"Exchange mismatch.");
  for(const [index,expected] of [TOKEN,...state.assets].entries())check(await v.assets(index)===expected,"Wrong asset.");
  check(matchRuntime(await provider.getCode(address),art)&&await v.owner()===owner&&await v.TOKEN()===TOKEN,"Vault mismatch");
  async function seal(...numbers){
    return sdk.encrypt({userAddress:owner,contractAddress:address,values:numbers.map(value=>({type:"euint64",value}))});
  }
  async function verify(client,handles,expected){
    check(handles.every(h=>h && h!==ZeroHash),"Missing ciphertext");
    const unique=[...new Set(handles)];
    const values=await retry(()=>client.decryption.decryptValues(unique.map(encryptedValue=>({encryptedValue,contractAddress:address}))));
    check(handles.every((h,i)=>(values[h]??values[h.toLowerCase()])===expected[i]),"Encrypted amounts did not match.");
  }
  const liquidity=1100000000n;
  await step("mint",usdc,"mint",()=>[owner,liquidity]);
  await step("approve",usdc,"approve",()=>[TOKEN,liquidity]);
  await step("wrap",token,"wrap",()=>[state.exchange,liquidity]);
  await step("fundUSDC",v,"fundFromExchange",async()=>{
    const {encryptedValues,inputProof}=await seal(100000000n);
    return [encryptedValues[0],inputProof];
  });
  for(const [i,t] of holdings.entries()){
    await step("fund"+labels[i],t,"mint",async()=>{
      const {encryptedValues,inputProof}=await sdk.encrypt({userAddress:owner,contractAddress:t.target,
        values:[{type:"euint64",value:[150000000n,550000000n,800000000n,400000000n][i]}]});
      return [address,encryptedValues[0],inputProof];
    });
  }
  await step("sync",v,"syncBalance",()=>[]);
  if(!history.first)await verify(sdk,[await v.shares(),...await Promise.all([0,1,2,3,4].map(i=>v.balances(i)))],
    [2000000000n,100000000n,150000000n,550000000n,800000000n,400000000n]);
  await step("policy",v,"setPolicy",async()=>{
    const {encryptedValues,inputProof}=await seal(400000000n,0n,0n,0n,18446744073709551615n,18446744073709551615n);
    return [encryptedValues[0],encryptedValues.slice(1),(await provider.getBlock("latest")).timestamp+7200,inputProof];
  });
  const acl=new Contract(bscTestnet.aclContractAddress,["function persistAllowed(bytes32,address) view returns(bool)","function isAllowedForDecryption(bytes32) view returns(bool)"],provider);
  async function permissions(handle,recipientAccess){
    const [o,r,x,p]=await Promise.all([acl.persistAllowed(handle,owner),acl.persistAllowed(handle,to),
      acl.persistAllowed(handle,"0x000000000000000000000000000000000000dEaD"),acl.isAllowedForDecryption(handle)]);
    check(o&&r===recipientAccess&&!x&&!p,"Unexpected ACL permission");
  }
  for(const [name,due,received] of [["first",350000000n,350000000n],["second",50000000n,0n]]){
    const ref=id("Vaultide hidden portfolio 97 "+address+" "+name);
    const result=await step(name,v,"pay",async()=>{
      const {encryptedValues,inputProof}=await seal(due);
      return [ref,to,encryptedValues[0],inputProof];
    });
    stage=name+" receipt";
    const event=result.logs.filter(l=>l.address===address).map(l=>v.interface.parseLog(l)).find(e=>e?.name==="Payment");
    const r=await v.receipts(ref);
    check(event?.args.id===ref && event.args.transferred===r.transferred && event.args.recipient===to && r.recipient===to,"Unexpected receipt");
    await verify(payee,[r.transferred],[received]);
    stage=name+" private accounting";
    const legs=await Promise.all([0,1,2,3,4].map(i=>v.fundingLeg(ref,i)));
    await verify(sdk,[r.transferred,...legs,await v.paymentFee(ref)],received?[received,100000000n,150000000n,101250000n,0n,0n,1250000n]:Array(7).fill(0n));
    await verify(sdk,[await v.shares(),await v.remainingBudget(),await v.accruedFees(),await v.balanceSnapshot()],
      [1648750000n,48750000n,1250000n,1648750000n]);
    await verify(sdk,await Promise.all([0,1,2,3,4].map(i=>v.balances(i))),[0n,0n,448750000n,800000000n,400000000n]);
    stage=name+" permissions";
    await permissions(r.transferred,true);
    await permissions(legs[0],false);
    await permissions(await v.remainingBudget(),false);
    await permissions(await v.balances(3),false);
    Object.assign(history[name],{reference:ref,receipt:r.transferred,checks:["sender and recipient decrypted receipt","owner verified legs, fees, budget, balances and shares","public, recipient and unrelated access checked"]});
    save();console.log(name,"verified both wallets, encrypted balances, budget, legs and ACL");
  }
  state.totalFeeWei=String(spent);save();console.log("Verified",address,"fee",formatEther(spent),"tBNB");
}
try{await main();}catch(e){console.error(stage,e instanceof Check?e.message:e.code??e.name,typeof e.data==="string"?e.data.slice(0,74):"");process.exitCode=1;}
finally{sdk?.terminate();payee?.terminate();provider?.destroy();}
process.exit(process.exitCode??0);
