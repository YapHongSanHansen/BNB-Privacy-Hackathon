import solc from "solc";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
const path = "contracts/allocation/AllocationVault.sol";
const result = JSON.parse(solc.compile(JSON.stringify({
  language: "Solidity", sources: { [path]: { content: readFileSync(path, "utf8") } },
  settings: { optimizer: { enabled: true, runs: 200 }, viaIR: true, evmVersion: "cancun", outputSelection: { "*": { "*": ["abi", "evm.bytecode.object", "evm.deployedBytecode.object", "evm.deployedBytecode.immutableReferences"] } } }
}), { import: name => ({ contents: readFileSync("node_modules/" + name, "utf8") }) }));
for (const error of result.errors ?? []) console.error(error.formattedMessage);
if (result.errors?.some(error => error.severity === "error")) process.exit(1);
mkdirSync("contracts/dist", { recursive: true });
for (const [name, {abi, evm}] of Object.entries(result.contracts[path])) {
  if (evm.deployedBytecode.object.length / 2 > 24576) throw Error("Contract exceeds deployed code limit");
  writeFileSync(`contracts/dist/${name}.json`, JSON.stringify({ abi, compiler: solc.version(), bytecode: "0x" + evm.bytecode.object, runtime: "0x" + evm.deployedBytecode.object, immutables: evm.deployedBytecode.immutableReferences }));
}

