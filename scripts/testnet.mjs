import { readConfig, wallets } from "./wallets.mjs";
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { Contract, ContractFactory, JsonRpcProvider, formatEther, getCreateAddress, keccak256 } from "ethers";
import { bscTestnet } from "@zama-fhe/sdk/chains";

const env = readConfig();
const target = "deployments/bsc-testnet.json";
const token = "0xbD875FBC6048461f703691793049Da082CeF9e78";
const underlying = "0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC";
const rpc = new URL(env.BSC_TESTNET_RPC_URL);
if (rpc.protocol !== "https:") throw Error("HTTPS testnet RPC required");
const provider = new JsonRpcProvider(rpc.href, undefined, { batchMaxCount: 1 });
async function run() {
  const {sender:owner,recipient} = wallets(env,provider);
  console.log('Recipient', recipient.address);
  if (await provider.send("eth_chainId", []) !== "0x61") throw Error("Wrong network. Require BSC testnet chain 97");
  const block = await provider.getBlockNumber();
  const addresses = [token, underlying, bscTestnet.aclContractAddress, bscTestnet.kmsContractAddress,
    bscTestnet.inputVerifierContractAddress, "0x24f6bBCd97E2FE90E43cb9C32B89A9828d8Ece08"];
  for (const address of addresses) {
    if (await provider.getCode(address) === "0x") throw Error("No code at " + address);
  }
  const wrapper = new Contract(token, ["function underlying() view returns(address)", "function decimals() view returns(uint8)", "function rate() view returns(uint256)"], provider);
  if (await wrapper.underlying() !== underlying || await wrapper.decimals() !== 6n || await wrapper.rate() !== 1n)
    throw Error("Unexpected testnet wrapper");
  const balance = await provider.getBalance(owner.address);
  console.log("BSC testnet block", block, "Zama configuration and wrapper checked");
  console.log("Owner", owner.address, "tBNB", formatEther(balance));
  const artifact = JSON.parse(readFileSync("contracts/dist/Vaultide.json", "utf8"));
  const factory = new ContractFactory(artifact.abi, artifact.bytecode, owner);
  const tx = await factory.getDeployTransaction();
  const code = await provider.call({ ...tx, from: owner.address });
  if (code.length !== artifact.runtime.length) throw Error("Constructor dry run failed");
  console.log("Constructor eth_call passed");
  const gas = await provider.estimateGas({ ...tx, from: owner.address });
  const gasPrice = (await provider.getFeeData()).gasPrice;
  const gasLimit = gas * 120n / 100n;
  if (gasPrice) {
    console.log("Deployment estimate", formatEther(gas * gasPrice), "tBNB");
    console.log("CLI gas cap including 20% buffer", formatEther(gasLimit * gasPrice), "tBNB (deployment only)");
  }
  if (process.argv[2] !== "deploy") return;
  if (existsSync(target)) throw Error("A deployment record already exists. Inspect it before deploying again.");
  if (!balance) throw Error("Fund the deployer with testnet tBNB");
  if (!gasPrice || gasLimit * gasPrice > balance) throw Error("Insufficient tBNB or no gas price");
  const nonce = await provider.getTransactionCount(owner.address, "pending");
  const address = getCreateAddress({ from: owner.address, nonce });
  const signed = await owner.signTransaction({ ...tx, type: 0, chainId: 97, nonce, gasLimit, gasPrice });
  const record = { network: "BSC testnet", chainId: 97, address, token, owner: owner.address,
    transaction: keccak256(signed), compiler: artifact.compiler, status: "pending" };
  mkdirSync("deployments", {recursive:true});
  writeFileSync(target, JSON.stringify(record, null, 2) + "\n", { flag: "wx" });
  console.log("Deployment hash", record.transaction);
  const sent = await provider.broadcastTransaction(signed);
  const receipt = await sent.wait(2, 120000);
  if (receipt?.status !== 1 || receipt.contractAddress !== address || await provider.getCode(address) !== artifact.runtime)
    throw Error("Deployment not verified. Check the recorded transaction before retrying");
  const vault = new Contract(address, artifact.abi, provider);
  if (await vault.owner() !== owner.address || await vault.TOKEN() !== token) throw Error("Unexpected deployment");
  writeFileSync(target, JSON.stringify({ ...record, status: "confirmed", block: receipt.blockNumber }, null, 2) + "\n");
  console.log("Confirmed", address);
}
try { await run(); }
catch (err) {
  // Never serialize provider exceptions, private key input, or signed transaction data.
  console.error(err.code ? "Testnet check failed (" + err.code + ")" : err.message.slice(0, 150));
  process.exitCode = 1;
} finally { provider.destroy(); }
