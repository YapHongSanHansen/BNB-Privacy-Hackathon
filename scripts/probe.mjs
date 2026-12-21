// Exercise the real BSC testnet contracts without broadcasting or reading .env.
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import solc from "solc";
import { AbiCoder, ContractFactory, getCreateAddress, JsonRpcProvider, Wallet } from "ethers";
import { ZamaSDK } from "@zama-fhe/sdk";
import { node, bscTestnet } from "@zama-fhe/sdk/node";
import { createConfig } from "@zama-fhe/sdk/ethers";

const path = "contracts/test/PaymentProbe.sol";
const out = JSON.parse(solc.compile(JSON.stringify({
  language: "Solidity", sources: { [path]: { content: readFileSync(path, "utf8") } },
  settings: { viaIR: true, evmVersion: "cancun", optimizer: { enabled:true, runs:200 },
    outputSelection: { "*": { PaymentProbe: ["abi", "evm.bytecode.object"] } } },
}), { import: name => ({ contents: readFileSync((name.startsWith("contracts/") ? "" : "node_modules/") + name, "utf8") }) }));
if (!out.contracts) throw Error(out.errors.map(x => x.formattedMessage).join("\n"));
const artifact = out.contracts[path].PaymentProbe;
const network = "https://bsc-testnet-dataseed.bnbchain.org";
const provider = new JsonRpcProvider(network, undefined, { batchMaxCount: 1 });
const signer = Wallet.createRandom().connect(provider);
const sender = getCreateAddress({from: signer.address, nonce: 0});
const vault = getCreateAddress({from: sender, nonce: 1});
const recipient = Wallet.createRandom().address;
const sdk = new ZamaSDK(createConfig({ signer, chains: [{...bscTestnet, network}], relayers: {97:node()} }));
try {
  if ((await provider.getNetwork()).chainId !== 97n) throw Error("Wrong chain");
  const { encryptedValues, inputProof } = await sdk.encrypt({
    userAddress: sender, contractAddress: vault,
    values: [{type:"euint64", value:350000000n}, {type:"euint64", value:25000000n}, {type:"euint64", value:50000000n}],
  });
  console.log("Zama encrypted inputs verified by relayer. Running BSC eth_call.");
  const factory = new ContractFactory(artifact.abi, artifact.evm.bytecode.object);
  const tx = await factory.getDeployTransaction(recipient, ...encryptedValues, inputProof);
  const block = await provider.getBlockNumber();
  const result = await provider.call({ ...tx, from: signer.address, blockTag: block });
  const [to, receipt, balance, secondReceipt] = AbiCoder.defaultAbiCoder().decode(["address","bytes32","bytes32","bytes32"], result);
  if (to !== recipient || BigInt(receipt) === 0n || BigInt(balance) === 0n || BigInt(secondReceipt) === 0n) throw Error("Missing encrypted result");
  console.log("BSC testnet block", block, "· receipt ACL, reserve isolation, owner and replay checks passed.");
  mkdirSync("contracts/dist", {recursive:true});
  writeFileSync("contracts/dist/probe.json", JSON.stringify({ mode:"eth_call", chainId:97, block, sender, vault, recipient, receipt, secondReceipt, balance, encryptedValues,
    checks: ["Owner and recipient have receipt permission", "Unrelated address denied receipt permission", "Sender reserve and balance hidden from recipient", "Duplicate payment ID rejected", "Second request preserved first receipt", "Both receipt handles protected by ACLs"] }, null, 2));
  console.log("Dry run returned receipt and balance handles. No transaction or decrypted payment.");
} catch (err) {
  console.error(err.shortMessage ?? err.message.slice(0, 280), err.data?.slice(0, 180));
  process.exitCode = 1;
} finally { sdk.terminate(); provider.destroy(); }
// Zama's Node runtime can retain worker resources after the final request.
process.exit(process.exitCode ?? 0);
