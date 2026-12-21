import solc from "solc";
import { readFileSync, mkdirSync, writeFileSync, readdirSync } from "node:fs";

const directory = "contracts/v2";
const sources = Object.fromEntries(readdirSync(directory).filter(name => name.endsWith(".sol"))
  .map(name => [`${directory}/${name}`, { content: readFileSync(`${directory}/${name}`, "utf8") }]));
const result = JSON.parse(solc.compile(JSON.stringify({
  language: "Solidity", sources,
  settings: {
    optimizer: { enabled: true, runs: 200 }, viaIR: true, evmVersion: "cancun",
    outputSelection: { "*": { "*": ["abi", "evm.bytecode.object", "evm.deployedBytecode.object", "evm.deployedBytecode.immutableReferences"] } },
  },
}), { import: name => ({ contents: readFileSync("node_modules/" + name, "utf8") }) }));
for (const error of result.errors ?? []) console.error(error.formattedMessage);
if (result.errors?.some(e => e.severity === "error")) process.exit(1);
mkdirSync("contracts/dist", { recursive: true });
for (const path of Object.keys(sources)) {
  for (const [name, { abi, evm }] of Object.entries(result.contracts[path])) {
    const bytes = evm.deployedBytecode.object.length / 2;
    if (!bytes) continue;
    if (bytes > 24576) throw Error(`${name}: invalid deployed code size`);
    writeFileSync(`contracts/dist/${name}.json`, JSON.stringify({
      abi, compiler: solc.version(), bytecode: "0x" + evm.bytecode.object,
      runtime: "0x" + evm.deployedBytecode.object, immutables: evm.deployedBytecode.immutableReferences
    }));
    console.log(name, solc.version(), bytes, "runtime bytes");
  }
}
