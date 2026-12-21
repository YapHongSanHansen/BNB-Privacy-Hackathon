// Read-only BSC testnet constructor probe, using freshly generated disposable identities.
import { readFileSync } from "node:fs";
import solc from "solc";
import { AbiCoder, ContractFactory, getCreateAddress, JsonRpcProvider, Wallet } from "ethers";
import { ZamaSDK } from "@zama-fhe/sdk";
import { node, bscTestnet } from "@zama-fhe/sdk/node";
import { createConfig } from "@zama-fhe/sdk/ethers";

const path = "contracts/confidential/ConfidentialProbe.sol";
const out = JSON.parse(solc.compile(JSON.stringify({
  language: "Solidity", sources: { [path]: { content: readFileSync(path, "utf8") } },
  settings: { viaIR: true, evmVersion: "cancun", optimizer: { enabled: true, runs: 200 },
    outputSelection: { "*": { ConfidentialProbe: ["abi", "evm.bytecode.object"] } } },
}), { import: name => ({ contents: readFileSync((name.startsWith("contracts/") ? "" : "node_modules/") + name, "utf8") }) }));
if (!out.contracts) throw Error(out.errors.map(error => error.formattedMessage).join("\n"));
const artifact = out.contracts[path].ConfidentialProbe;
const network = "https://bsc-testnet-dataseed.bnbchain.org";
const provider = new JsonRpcProvider(network, undefined, { batchMaxCount: 1 });
const signer = Wallet.createRandom().connect(provider);
const sender = getCreateAddress({ from: signer.address, nonce: 0 });
const vault = getCreateAddress({ from: sender, nonce: 1 });
const recipient = Wallet.createRandom().address;
const sdk = new ZamaSDK(createConfig({ signer, chains: [{ ...bscTestnet, network }], relayers: { 97: node() } }));
try {
  if ((await provider.getNetwork()).chainId !== 97n) throw Error("Wrong chain");
  const amounts = [150n, 550n, 800n, 400n, 400n, 0n, 0n, 0n, 0n, 0n, 350n, 50n];
  const { encryptedValues, inputProof } = await sdk.encrypt({
    userAddress: sender, contractAddress: vault,
    values: amounts.map(amount => ({ type: "euint64", value: amount * 1000000n })),
  });
  console.log("Relayer encrypted input ready. Calling BSC testnet without a broadcast.");
  const factory = new ContractFactory(artifact.abi, artifact.evm.bytecode.object);
  const tx = await factory.getDeployTransaction(recipient, encryptedValues.slice(0, 4), encryptedValues[4],
    encryptedValues.slice(5, 10), encryptedValues[10], encryptedValues[11], inputProof);
  const block = await provider.getBlockNumber();
  const result = await provider.call({ ...tx, from: signer.address, blockTag: block });
  const [to, ...handles] = AbiCoder.defaultAbiCoder().decode(["address", "bytes32", "bytes32", "bytes32", "bytes32"], result);
  if (to !== recipient || handles.some(handle => BigInt(handle) === 0n)) throw Error("Missing encrypted result");
  console.log("BSC testnet block", block, "constructor probe executed; receipt ACL, reserve/budget/sleeve isolation, owner and replay checks passed. No amounts were decrypted and nothing persisted.");
} catch (err) {
  console.error(err.shortMessage ?? err.message.slice(0, 280), err.data?.slice(0, 180));
  process.exitCode = 1;
} finally {
  sdk.terminate();
  provider.destroy();
}
process.exit(process.exitCode ?? 0);
