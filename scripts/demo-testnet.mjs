import { readConfig, wallets } from "./wallets.mjs";
// One dedicated vault, one test-only recipient. Resume from the recorded hashes.
import { existsSync, readFileSync, writeFileSync, renameSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { Contract, JsonRpcProvider, ZeroHash, id, keccak256, parseEther } from "ethers";
import { ZamaSDK } from "@zama-fhe/sdk";
import { node, bscTestnet } from "@zama-fhe/sdk/node";
import { createConfig } from "@zama-fhe/sdk/ethers";
import { TOKEN, UNDERLYING, checkVault } from "../apps/web/payment.ts";

const record = "deployments/payments.json";
const deployment = "deployments/bsc-testnet.json";
const read = path => JSON.parse(readFileSync(path, "utf8"));
const mode = process.argv[2];
const requireState = (valid, message) => { if (!valid) throw new DemoError(message); };
class DemoError extends Error {}
const clients = [];
let provider;
let stage = "setup";
async function run() {
  requireState(["send", "verify"].includes(mode), "Choose send or verify.");
  requireState(existsSync(deployment), "No deployment yet. Run deploy:testnet first.");
  const { address, chainId, status, owner, token, transaction } = read(deployment);
  requireState(chainId === 97 && status === "confirmed" && token === TOKEN, "A confirmed testnet deployment is required.");
  const env = readConfig();
  const network = env.BSC_TESTNET_RPC_URL;
  requireState(new URL(network).protocol === "https:", "HTTPS required.");
  provider = new JsonRpcProvider(network, undefined, { batchMaxCount: 1, cacheTimeout: -1 });
  const {sender, recipient} = wallets(env,provider);
  const artifact = read("contracts/dist/Vaultide.json");
  await checkVault(provider, address, artifact.runtime);
  const vault = new Contract(address, artifact.abi, sender);
  const deployed = await provider.getTransactionReceipt(transaction);
  requireState(deployed?.status === 1 && deployed.contractAddress === address && deployed.from === sender.address &&
    sender.address === owner && await vault.owner() === owner && await vault.TOKEN() === TOKEN, "Unexpected vault or owner.");
  const usdc = new Contract(UNDERLYING, ["function mint(address,uint256)", "function approve(address,uint256) returns(bool)"], sender);
  const wrapper = new Contract(TOKEN, ["function underlying() view returns(address)", "function rate() view returns(uint256)",
    "function decimals() view returns(uint8)", "function wrap(address,uint256)"], sender);
  requireState(await wrapper.underlying() === UNDERLYING && await wrapper.rate() === 1n && await wrapper.decimals() === 6n, "Unexpected token.");
  if (!existsSync(record)) {
    requireState(mode === "send", "No previous run to verify.");
    requireState(await vault.balanceSnapshot() === ZeroHash && await vault.reserve() === ZeroHash &&
      await provider.getTransactionCount(owner, "pending") === (await provider.getTransaction(transaction)).nonce + 1,
      "Use a freshly deployed dedicated demo vault.");
  }
  const to = recipient.address;
  requireState(![owner, address, TOKEN, UNDERLYING].includes(to), "Separate recipient required.");
  const fresh = {chainId:97, vault:address, owner, recipient:to, transactions:{}};
  if (!existsSync(record)) writeFileSync(record, JSON.stringify(fresh,null,2) + "\n", {flag:"wx"});
  const state = read(record);
  requireState(state.chainId === 97 && state.vault === address && state.owner === owner && state.recipient === to, "Wallet or vault mismatch.");
  const save = () => {
    writeFileSync(record+".tmp", JSON.stringify(state,null,2) + "\n");
    renameSync(record+".tmp", record);
  };
  function client(signer) {
    const sdk = new ZamaSDK(createConfig({ signer, permitTTL: 1, chains:[{...bscTestnet, network}], relayers:{97:node()} }));
    clients.push(sdk);
    return sdk;
  }
  const payer = client(sender);
  const payee = client(recipient);
  async function seal(value) {
    const {encryptedValues,inputProof} = await payer.encrypt({
      userAddress:owner, contractAddress:address, values:[{type:"euint64", value}],
    });
    return [encryptedValues[0],inputProof];
  }
  async function verify(client, handle, expected, contractAddress = address) {
    requireState(handle && handle !== ZeroHash, "Missing ciphertext.");
    let actual;
    for (let i=0; i<10; i++) {
      try {
        const values = await client.decryption.decryptValues([{encryptedValue:handle,contractAddress}]);
        actual = values[handle] ?? values[handle.toLowerCase()];
        if (typeof actual === "bigint") break;
      } catch (err) { if (i===9) throw err; }
      await delay(5000);
    }
    requireState(actual === expected, "Decrypted amount did not match. Stopped without resending.");
  }
  async function send(name, contract, method, args) {
    stage = name;
    const history = state.transactions;
    const target = await contract.getAddress();
    if (!history[name]) {
      requireState(mode === "send", "Missing transaction. Verification cannot send.");
      const tx = await contract[method].populateTransaction(...await args());
      const gasLimit = (await provider.estimateGas({...tx,from:owner})) * 13n / 10n;
      const gasPrice = (await provider.getFeeData()).gasPrice;
      const nonce = await provider.getTransactionCount(owner,"pending");
      const used = Object.values(history).reduce((sum,x)=>sum+BigInt(x.feeWei),0n);
      requireState(gasPrice && gasLimit*gasPrice+used <= parseEther("0.004") &&
        gasLimit*gasPrice <= await provider.getBalance(owner), "Demo gas limit exceeded or insufficient tBNB.");
      requireState(await provider.send("eth_chainId",[]) === "0x61", "Wrong network.");
      const raw = await sender.signTransaction({...tx,nonce,chainId:97,type:0,gasLimit,gasPrice});
      history[name] = {hash:keccak256(raw), status:"pending"};
      save();
      console.log(name, history[name].hash);
      await provider.broadcastTransaction(raw);
    }
    const entry = history[name];
    const receipt = await provider.waitForTransaction(entry.hash,2,120000);
    const tx = await provider.getTransaction(entry.hash);
    requireState(receipt?.status === 1 && receipt.from === owner && receipt.to === target && tx?.chainId === 97n &&
      tx.data.startsWith(contract.interface.getFunction(method).selector), "Unverified transaction. Inspect recorded hash.");
    if (mode === "send") {
      Object.assign(entry, {status:"confirmed", block:receipt.blockNumber, feeWei:String(receipt.fee)});
      save();
    }
    return receipt;
  }
  const amount = 400000000n;
  await send("mint",usdc,"mint",()=>[owner,amount]);
  await send("approve",usdc,"approve",()=>[TOKEN,amount]);
  await send("wrap",wrapper,"wrap",()=>[address,amount]);
  await send("snapshot",vault,"syncBalance",()=>[]);
  if (!state.transactions.first) await verify(payer,await vault.balanceSnapshot(),amount);
  await send("reserve",vault,"setReserve",()=>seal(25000000n));
  await verify(payer,await vault.reserve(),25000000n);
  for (const [name,request,expected] of [["first",350000000n,350000000n],["second",50000000n,0n]]) {
    const requestId = id("Vaultide/97/"+address+"/"+name);
    const receipt = await send(name,vault,"pay",async()=>[requestId,to,...await seal(request)]);
    const payment = receipt.logs.filter(l=>l.address===address).map(l=>vault.interface.parseLog(l)).find(l=>l?.name==="Payment");
    const result = await vault.receipts(requestId);
    requireState(payment?.args.id === requestId && payment.args.recipient === to && result.recipient === to &&
      payment.args.transferred === result.transferred, "Event does not match stored receipt.");
    stage = name + " recipient decryption";
    await verify(payee,result.transferred,expected);
    stage = name + " sender decryption";
    await verify(payer,result.transferred,expected);
    await verify(payer,await vault.balanceSnapshot(),50000000n);
    console.log(name,"receipt verified by both wallets, remaining balance checked.");
  }
  if (mode === "send") {
    state.checks = ["Both wallets decrypted both token receipts", "First paid in full", "Second transferred zero", "Owner balance and reserve verified"];
    save();
  }
}
try { await run(); }
catch (err) {
  console.error(stage, err instanceof DemoError ? err.message : "Failed (" + (err.code ?? err.name) + "). Inspect saved hashes before resuming.");
  process.exitCode = 1;
} finally { for (const client of clients) client.terminate(); provider?.destroy(); }
process.exit(process.exitCode ?? 0);
