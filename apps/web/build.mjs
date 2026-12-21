import {build} from "esbuild";
import {copyFile,mkdir,readFile,writeFile} from "node:fs/promises";
const load=name=>readFile("../../contracts/dist/"+name+".json","utf8");
const record=async name=>JSON.parse(await readFile("../../deployments/"+name+".json","utf8"));
const hidden=await record("hidden-testnet"),income=await record("allocation-payments");
if(hidden.chainId!==97 || income.chainId!==97)throw Error("Invalid network");
const confirmed=name=>hidden.transactions[name]?.status==="confirmed"?hidden.transactions[name].hash:"";
const demo={owner:hidden.owner,vault:hidden.vault,exchange:hidden.exchange,first:confirmed("first"),second:confirmed("second")};
await mkdir("dist/site",{recursive:true});
await build({
  entryPoints:["main.ts"],bundle:true,format:"esm",platform:"browser",external:["node:url"],
  target:"es2022",outfile:"dist/site/main.js",minify:true,
  define:{
    HIDDEN_DEMO:JSON.stringify(demo),HIDDEN_ARTIFACT:await load("HiddenPortfolio"),
    HIDDEN_EXCHANGE:await load("HiddenExchange"),HIDDEN_TOKEN:await load("HiddenAsset"),
    TESTNET_DEMO:JSON.stringify({allocation:income.vault}),ALLOCATION_ARTIFACT:await load("AllocationVault"),
    ALLOCATION_TOKEN:await load("AllocationToken"),ALLOCATION_EXCHANGE:await load("AllocationTestExchange")
  }
});
await copyFile("index.html","dist/site/index.html");
const sheets=await Promise.all(["styles","allocation","routes","dex","bridge","privacy","hidden"].map(f=>readFile(f+".css","utf8")));
await writeFile("dist/site/styles.css",sheets.map(css=>css.trimStart()).join("\n"));
await copyFile("../../node_modules/@zama-fhe/sdk/dist/esm/encrypt.worker.js","dist/site/encrypt.worker.js");
console.log("Private payment app built at apps/web/dist/site");
