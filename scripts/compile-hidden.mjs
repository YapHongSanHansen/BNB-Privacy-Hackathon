import solc from "solc";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
const paths = ["contracts/hidden/HiddenAsset.sol", "contracts/hidden/HiddenPortfolio.sol"];
const output = JSON.parse(solc.compile(JSON.stringify({
    language: "Solidity",
    sources: Object.fromEntries(paths.map(path => [path, { content: readFileSync(path,"utf8").replace(/^\uFEFF/, "") }])),
    settings: {
        optimizer: { enabled: true, runs: 200 }, viaIR: true, evmVersion: "cancun",
        outputSelection: { "*": { "*": ["abi", "evm.bytecode.object", "evm.deployedBytecode.object", "evm.deployedBytecode.immutableReferences"] } }
    }
}), { import: name => ({ contents: readFileSync("node_modules/" + name, "utf8") }) }));
for (const error of output.errors ?? []) console.error(error.formattedMessage);
if (output.errors?.some(error => error.severity === "error")) process.exit(1);
mkdirSync("contracts/dist", { recursive: true });
for (const path of paths) {
    for (const [name, {abi, evm}] of Object.entries(output.contracts[path])) {
        const bytes = evm.deployedBytecode.object.length / 2;
        if (!bytes) continue;
        if (bytes > 24576) throw Error(name + " exceeds deployed code limit");
        writeFileSync("contracts/dist/" + name + ".json", JSON.stringify({
            abi, compiler: solc.version(), bytecode: "0x" + evm.bytecode.object,
            runtime: "0x" + evm.deployedBytecode.object, immutables: evm.deployedBytecode.immutableReferences
        }));
        console.log(name, solc.version(), bytes, "runtime bytes");
    }
}
