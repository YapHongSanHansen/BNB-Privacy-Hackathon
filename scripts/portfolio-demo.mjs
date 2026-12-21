// One fixed testnet demonstration. Resume by hash. Never resubmit ambiguous transactions.
import {readConfig,wallets} from "./wallets.mjs";
import {readFileSync,existsSync,writeFileSync,renameSync} from "node:fs";
import {Contract,JsonRpcProvider,ZeroHash,id,keccak256,parseEther,formatEther} from "ethers";
import {setTimeout as delay} from "node:timers/promises";
import {ZamaSDK} from "@zama-fhe/sdk";
import {node,bscTestnet} from "@zama-fhe/sdk/node";
import {createConfig} from "@zama-fhe/sdk/ethers";
import {matchRuntime} from "../apps/web/runtime.ts";

const read=p=>JSON.parse(readFileSync(p,"utf8"));
const deployment=read("deployments/portfolio-testnet.json");
const original=read("deployments/payments.json");
const file="deployments/portfolio-payments.json";
const mode=process.argv[2];
const send=mode==="send";
let provider,sdk,stage="initial checks";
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
  async function contract(name,address){
    const a=read("contracts/dist/"+name+".json");
    check(matchRuntime(await provider.getCode(address),a),"Wrong deployed runtime.");
    return new Contract(address,a.abi,provider);
  }
  const address=deployment.contracts.PortfolioVault.address;
  const v=await contract("PortfolioVault",address);
  const exchange=await contract("PortfolioExchange",deployment.contracts.PortfolioExchange.address);
  const token=await contract("ValueTestToken",deployment.tokens.vUSDC);
  check(await v.owner()===owner && await v.exchange()===exchange.target && await v.token(0)===token.target &&
    await exchange.owner()===owner && await v.protectedAssets(3),"Unexpected demo configuration.");
  if(!existsSync(file)){
    check(send && !await v.exampleFunded() && await v.version()===0n && await v.portfolioValue()===0n &&
      await token.balanceOf(to)===0n,"Expected a new, empty portfolio.");
    writeFileSync(file,JSON.stringify({chainId:97,vault:address,recipient:to,owner,transactions:{}},null,2)+"\n",{flag:"wx"});
  }
  const state=read(file), history=state.transactions;
  check(state.vault===address && state.owner===owner && state.recipient===to && state.chainId===97,"Record mismatch.");
  function save(){
    if(!send)return;
    writeFileSync(file+".tmp",JSON.stringify(state,null,2)+"\n");
    renameSync(file+".tmp",file);
  }
  sdk=new ZamaSDK(createConfig({signer:sender,permitTTL:1,chains:[{...bscTestnet,network}],relayers:{97:node()}}));
  let spent=0n;
  async function step(name,method,args){
    stage=name;
    if(!history[name]){
      check(send,"No recorded transaction.");
      const tx=await v[method].populateTransaction(...await args());
      const gasLimit=(await provider.estimateGas({...tx,from:owner}))*13n/10n;
      const gasPrice=BigInt(await provider.send("eth_gasPrice",[]));
      const nonce=await provider.getTransactionCount(owner,"pending");
      check(gasPrice>0n && spent+gasPrice*gasLimit+BigInt(deployment.totalFeeWei)<=parseEther("0.005") &&
        gasPrice*gasLimit<=await provider.getBalance(owner),"Gas cap exceeded.");
      check(await provider.send("eth_chainId",[])==="0x61" && tx.to===address &&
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
    check(receipt?.status===1 && receipt.from===owner && receipt.to===address && tx?.chainId===97n &&
      tx.data.startsWith(v.interface.getFunction(method).selector),"Wrong transaction or failed receipt.");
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
  await step("fund","fundExample",()=>[]);
  await step("policy","setPolicy",async()=>{
    const {encryptedValues,inputProof}=await sdk.encrypt({userAddress:owner,contractAddress:address,
      values:[{type:"euint64",value:400000000n},{type:"euint64",value:0n}]});
    return [...encryptedValues,(await provider.getBlock("latest")).timestamp+1800,inputProof];
  });
  for (const [label,amount,cap,allowed] of [["first",350000000n,351250000n,true],["second",50000000n,50250000n,false]]){
    const ref=id("Vaultide portfolio demo 97 "+address+" "+label);
    await step(label+"Request","requestPayment",async()=>{
      const now=(await provider.getBlock("latest")).timestamp;
      check(await v.periodExpiry()>now+120,"Insufficient remaining period.");
      return [ref,to,amount,cap,Math.min(now+900,Number(await v.periodExpiry())-1)];
    });
    const receipt=await step(label+"Result","finalizePayment",async()=>{
      const request=await v.requestInfo(ref);
      check(request.status===1n && request.amount===amount && request.recipient===to && request.debit===cap &&
        request.authorized!==ZeroHash && await v.activeRequest()===ref,"Unexpected pending request.");
      const {clearValues,decryptionProof}=await retry(()=>sdk.decryption.decryptPublicValues([request.authorized]));
      const ok=clearValues[request.authorized]??clearValues[request.authorized.toLowerCase()];
      check(ok===allowed,"Unexpected Zama decision. Stopped before finalization.");
      return [ref,ok,decryptionProof];
    });
    stage=label+" receipt";
    const request=await v.requestInfo(ref);
    const event=receipt.logs.filter(l=>l.address===address).map(l=>v.interface.parseLog(l)).find(e=>e?.name==="PaymentFinalized");
    const received=receipt.logs.filter(l=>l.address===token.target).map(l=>token.interface.parseLog(l))
      .filter(e=>e?.name==="Transfer" && e.args.to===to && [address,exchange.target].includes(e.args.from))
      .reduce((n,e)=>n+e.args.value,0n);
    check(event?.args.id===ref && event.args.status===(allowed?2n:3n) && request.status===event.args.status &&
      event.args.recipient===to && request.amount===amount && received===(allowed?amount:0n) &&
      event.args.received===received && event.args.debit===(allowed?cap:0n),"Unexpected transfer evidence.");
    if(allowed)check(request.legs.join(",")==="100000000,150000000,101250000,0,0","Wrong funding legs.");
    check(await v.activeRequest()===ZeroHash && await v.shares()===1648750000n && await v.portfolioValue()===1648750000n &&
      await token.balanceOf(to)===350000000n,"Portfolio or recipient discrepancy.");
    stage=label+" owner decryption";
    const handle=await v.remainingBudget();
    const values=await retry(()=>sdk.decryption.decryptValues([{contractAddress:address,encryptedValue:handle}]));
    check((values[handle]??values[handle.toLowerCase()])===48750000n,"Unexpected decrypted budget.");
    console.log(label,"verified recipient, shares and encrypted budget.");
    Object.assign(history[label+"Result"],{reference:ref,outcome:allowed?"settled":"declined",receivedUnits:String(received)});
    save();
  }
  state.totalFeeWei=String(spent);save();
  console.log("Complete. Demo gas",formatEther(spent),"tBNB");
}
try{await main();}catch(e){console.error(stage,e instanceof Check?e.message:e.code??e.name);process.exitCode=1;}
finally{sdk?.terminate();provider?.destroy();}
process.exit(process.exitCode??0);
