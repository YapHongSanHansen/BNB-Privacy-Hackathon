import solc from "solc";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";

const path = "contracts/Vaultide.sol";
const result = JSON.parse(solc.compile(JSON.stringify({
  language: "Solidity",
  sources: { [path]: { content: readFileSync(path, "utf8") } },
  settings: {
    optimizer: { enabled: true, runs: 200 },
    viaIR: true, evmVersion: "cancun",
    outputSelection: { "*": { Vaultide: ["abi", "evm.bytecode.object", "evm.deployedBytecode.object", "evm.deployedBytecode.immutableReferences"] } },
  },
}), { import: name => ({ contents: readFileSync("node_modules/" + name, "utf8") }) }));
for (const error of result.errors ?? []) console.error(error.formattedMessage);
if (result.errors?.some(e => e.severity === "error")) process.exit(1);
const { abi, evm } = result.contracts[path].Vaultide;
const bytes = evm.deployedBytecode.object.length / 2;
if (!bytes || bytes > 24576) throw Error("Invalid deployed code size");
mkdirSync("contracts/dist", { recursive: true });
writeFileSync("contracts/dist/Vaultide.json", JSON.stringify({
  abi, compiler: solc.version(), bytecode: "0x" + evm.bytecode.object,
  runtime: "0x" + evm.deployedBytecode.object, immutables: evm.deployedBytecode.immutableReferences
}));
console.log("Vaultide", solc.version(), bytes, "runtime bytes");
