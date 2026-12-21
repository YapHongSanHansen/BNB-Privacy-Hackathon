// Dedicated, public test assets only. Resume using saved hashes, never resubmit a missing receipt.
import {readConfig,wallets} from './wallets.mjs';
import {readFileSync,writeFileSync,renameSync,existsSync} from 'node:fs';
import {Contract,ContractFactory,JsonRpcProvider,getCreateAddress,id,keccak256,parseEther,formatEther} from 'ethers';
import {matchRuntime} from '../apps/web/runtime.ts';

const file = 'deployments/allocation-payments.json';
const read = p => JSON.parse(readFileSync(p,'utf8'));
const artifact = name => read(`contracts/dist/${name}.json`);
const mode = process.argv[2], sending = mode === 'send';
const cap = parseEther('0.0015');
const unit = 1_000_000n;
let provider, stage = 'setup';
class Check extends Error {}
function check(valid,message) { if (!valid) throw new Check(message); }
async function main() {
  check(sending || mode === 'verify','Choose send or verify.');
  const env = readConfig();
  check(new URL(env.BSC_TESTNET_RPC_URL).protocol === 'https:','HTTPS required.');
  provider = new JsonRpcProvider(env.BSC_TESTNET_RPC_URL,97,{batchMaxCount:1,cacheTimeout:-1,pollingInterval:1500});
  check(await provider.send('eth_chainId',[]) === '0x61','BSC testnet required.');
  const {sender:owner,recipient:payer} = wallets(env,provider);
  const previous = read('deployments/payments.json');
  check(owner.address === previous.owner && payer.address === previous.recipient,'Expected existing demo wallets.');
  if (!existsSync(file)) {
    check(sending,'Missing evidence record.');
    const now = (await provider.getBlock('latest')).timestamp;
    const nonce = await provider.getTransactionCount(owner.address,'pending');
    const vault = getCreateAddress({from:owner.address,nonce});
    const fresh = {chainId:97,network:'BSC testnet',label:'Public mock tokens; fictional fixed 2000 test USDC/ETH rate',owner:owner.address,payer:payer.address,vault,deadline:now+86400,requestId:id(`Vaultide/97/${vault}/allocation-invoice-500`),transactions:{}};
    writeFileSync(file,JSON.stringify(fresh,null,2)+'\n',{flag:'wx'});
  }
  const state = read(file);
  check(state.chainId===97 && state.owner===owner.address && state.payer===payer.address,'Record/wallet mismatch.');
  const history=state.transactions;
  const save=()=>{if(sending){writeFileSync(file+'.tmp',JSON.stringify(state,null,2)+'\n');renameSync(file+'.tmp',file);}};
  let spent=0n;
  async function step(name,wallet,tx) {
    stage=name;
    if (!history[name]) {
      check(sending,'Missing recorded transaction.');
      const nonce=await provider.getTransactionCount(wallet.address,'pending');
      check(nonce===await provider.getTransactionCount(wallet.address,'latest'),'Wallet has pending transaction.');
      if(!tx.to)check(getCreateAddress({from:wallet.address,nonce})===state.vault,'Deployment nonce changed.');
      const gasLimit=(await provider.estimateGas({...tx,from:wallet.address}))*12n/10n;
      const gasPrice=BigInt(await provider.send('eth_gasPrice',[]));
      check(gasPrice>0n && spent+gasPrice*gasLimit<=cap && gasPrice*gasLimit<=await provider.getBalance(wallet.address),'Total gas cap or wallet balance exceeded.');
      check(await provider.send('eth_chainId',[])==='0x61','Wrong chain.');
      const raw=await wallet.signTransaction({...tx,chainId:97,type:0,value:0n,nonce,gasLimit,gasPrice});
      history[name]={hash:keccak256(raw),status:'pending'}; save();
      console.log(name,history[name].hash);
      await provider.broadcastTransaction(raw);
    }
    const entry=history[name];
    const receipt=await provider.waitForTransaction(entry.hash,2,120000);
    const onchain=await provider.getTransaction(entry.hash);
    check(receipt?.status===1 && onchain?.chainId===97n && onchain.from===wallet.address && receipt.from===wallet.address && receipt.to===(tx.to??null) && onchain.data.toLowerCase()===tx.data.toLowerCase() && onchain.value===0n,'Transaction evidence mismatch. Inspect saved hash.');
    if(!tx.to)check(receipt.contractAddress===state.vault,'Deployment address mismatch.');
    spent+=receipt.fee;
    check(spent<=cap,'Cumulative gas cap exceeded.');
    if(sending){Object.assign(entry,{status:'confirmed',block:receipt.blockNumber,feeWei:String(receipt.fee)});save();}
    console.log(name,'confirmed',receipt.blockNumber,formatEther(receipt.fee),'tBNB');
    return receipt;
  }
  const vaultArtifact=artifact('AllocationVault');
  const factory=new ContractFactory(vaultArtifact.abi,vaultArtifact.bytecode,owner);
  await step('deploy',owner,await factory.getDeployTransaction());
  async function contract(name,address) {
    const a=artifact(name);
    check(matchRuntime(await provider.getCode(address),a),`Unexpected ${name} runtime.`);
    return new Contract(address,a.abi,provider);
  }
  const vault=await contract('AllocationVault',state.vault);
  check(await vault.owner()===owner.address,'Vault owner mismatch.');
  const usdc=await contract('AllocationToken',await vault.usdc());
  const eth=await contract('AllocationToken',await vault.eth());
  const exchange=await contract('AllocationTestExchange',await vault.exchange());
  check(await usdc.decimals()===6n && await eth.decimals()===6n && await exchange.usdc()===usdc.target && await exchange.eth()===eth.target,'Unexpected test token configuration.');
  if(sending){state.tokens={usdc:usdc.target,eth:eth.target,exchange:exchange.target};save();}
  const call=(name,wallet,c,method,args)=>c[method].populateTransaction(...args).then(tx=>step(name,wallet,tx));
  const event=(receipt,c,name)=>receipt.logs.filter(l=>l.address===c.target).map(l=>c.interface.parseLog(l)).find(l=>l?.name===name);
  const transfer=(receipt,c,from,to,amount)=>receipt.logs.filter(l=>l.address===c.target).map(l=>c.interface.parseLog(l)).some(l=>l?.name==='Transfer' && l.args.from===from && l.args.to===to && l.args.value===amount);
  const at=(r)=>({blockTag:r.blockNumber});
  await call('setSplit',owner,vault,'setSplit',[4000]);
  await call('mintExchangeEth',owner,eth,'mint',[unit]);
  await call('seedExchange',owner,eth,'transfer',[exchange.target,unit]);
  await call('mintPayerUsdc',payer,usdc,'mint',[500n*unit+120_000n]);
  await call('approveInvoice',payer,usdc,'approve',[vault.target,500n*unit]);
  const receipt=await call('receive500',payer,vault,'receivePayment',[state.requestId,500n*unit,1,state.deadline]);
  const received=event(receipt,vault,'Received');
  check(received?.args.id===state.requestId && received.args.payer===payer.address && received.args.input===500n*unit && received.args.keptUsdc===300n*unit && received.args.ethReceived===99_500n && received.args.fee===unit && received.args.converted && received.args.roundingCost===0n,'Unexpected allocation event.');
  check(transfer(receipt,usdc,payer.address,vault.target,500n*unit) && transfer(receipt,usdc,vault.target,exchange.target,200n*unit) && transfer(receipt,eth,exchange.target,vault.target,99_500n),'Incorrect receive token transfers.');
  check(await vault.received(payer.address,state.requestId,at(receipt)) && await vault.usdcBalance(at(receipt))===300n*unit && await vault.ethBalance(at(receipt))===99_500n && await usdc.balanceOf(vault.target,at(receipt))===300n*unit && await eth.balanceOf(vault.target,at(receipt))===99_500n && await usdc.balanceOf(exchange.target,at(receipt))===200n*unit && await eth.balanceOf(exchange.target,at(receipt))===900_500n && await usdc.allowance(payer.address,vault.target,at(receipt))===0n,'Incorrect receive balances.');
  const offer=await call('offer80',owner,vault,'setOffer',[80n*unit,20n*unit,1999n*unit,2001n*unit,15,state.deadline]);
  const offered=event(offer,vault,'OfferUpdated');
  check(offered?.args.version===1n && offered.args.amount===80n*unit && offered.args.expiry===BigInt(state.deadline) && await vault.committed(at(offer))===80n*unit && await vault.reserveFloor(at(offer))===20n*unit && await vault.minFeeBps(at(offer))===15n,'Incorrect offer');
  await call('mintPayerEth',payer,eth,'mint',[40_000n]);
  await call('approveFillEth',payer,eth,'approve',[vault.target,40_000n]);
  await call('approveFillFee',payer,usdc,'approve',[vault.target,120_000n]);
  const fill=await call('fill80',payer,vault,'fill',[1,80n*unit,40_000n,120_000n,state.deadline]);
  const filled=event(fill,vault,'Filled');
  check(filled?.args.version===1n && filled.args.taker===payer.address && filled.args.usdcOut===80n*unit && filled.args.ethIn===40_000n && filled.args.fee===120_000n,'Incorrect fill event.');
  check(transfer(fill,usdc,vault.target,payer.address,80n*unit) && transfer(fill,usdc,payer.address,vault.target,120_000n) && transfer(fill,eth,payer.address,vault.target,40_000n),'Incorrect fill token transfers.');
  check(await vault.committed(at(fill))===0n && await vault.usdcBalance(at(fill))===220_120_000n && await vault.ethBalance(at(fill))===139_500n && await usdc.balanceOf(vault.target,at(fill))===220_120_000n && await eth.balanceOf(vault.target,at(fill))===139_500n && await usdc.balanceOf(payer.address,at(fill))===80n*unit && await eth.balanceOf(payer.address,at(fill))===0n && await usdc.allowance(payer.address,vault.target,at(fill))===0n && await eth.allowance(payer.address,vault.target,at(fill))===0n,'Incorrect final balances or allowances.');
  if(sending){state.totalFeeWei=String(spent);state.checks={receive:{inputUsdc:'500',keptUsdc:'300',ethReceived:'0.0995',feeUsdc:'1'},provide:{reservedUsdc:'80',floorUsdc:'20',minimumFeeBps:15,ethReceived:'0.04',feeUsdc:'0.12',paidUsdc:'80',finalUsdc:'220.12',finalEth:'0.1395',remainingCommittedUsdc:'0'},tokenTransfersAndBalancesVerified:true,allowancesConsumed:true};save();}
  console.log('Verified allocation and liquidity',state.vault,'total gas',formatEther(spent),'tBNB');
}
try{await main();}catch(error){console.error(stage,error instanceof Check?error.message:`Failed (${error.code??error.name}). Inspect saved hashes before retrying.`);process.exitCode=1;}finally{provider?.destroy();}
