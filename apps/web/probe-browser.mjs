// Optional online test. The isolated EIP-1193 test adapter has no key and refuses all writes.
import { chromium } from "playwright";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { Interface, Wallet, AbiCoder } from "ethers";
import { server } from "../../scripts/serve.mjs";
const { runtime, abi } = JSON.parse(await readFile(new URL("../../contracts/dist/Vaultide.json",import.meta.url)));
const user = Wallet.createRandom().address;
const vault = Wallet.createRandom().address;
const iface = new Interface(abi);
const coder = AbiCoder.defaultAbiCoder();
const wrapper = "0xbD875FBC6048461f703691793049Da082CeF9e78";
const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
server.listen(0,"127.0.0.1");
await once(server,"listening");
try {
  const page = await browser.newPage();
  page.on("pageerror", e => console.log("Page error",e.message.slice(0,140)));
  page.on("requestfailed", r => console.log("Request blocked", new URL(r.url()).hostname, r.failure()?.errorText));
  page.on("response", r => {if(r.status() >= 400)console.log("HTTP",r.status(),new URL(r.url()).hostname)});
  await page.addInitScript(({user, runtime, calls}) => {
    window.ethereum = {request: async ({method, params}) => {
      if (method === "eth_chainId") return "0x61";
      if (method === "eth_accounts" || method === "eth_requestAccounts") return [user];
      if (method === "eth_getCode") return runtime;
      if (method === "eth_call" && calls[params[0].data]) return calls[params[0].data];
      throw Error("Read-only browser test: " + method);
    }};
  },{user, runtime,calls:{
    [iface.encodeFunctionData("owner")]:coder.encode(["address"],[user]),
    [iface.encodeFunctionData("TOKEN")]:coder.encode(["address"],[wrapper]),
  }});
  await page.goto("http://127.0.0.1:"+server.address().port);
  await page.click("#connect");
  await page.click("summary");
  await page.fill("#vaultAddress",vault);
  await page.click("#load button");
  await page.getByText("Personal vault connected.").waitFor({timeout:5000});
  await page.fill("#recipient",Wallet.createRandom().address);
  await page.fill("#amount","10");
  // Stop at the wallet boundary. The real relayer must first return an encrypted input proof.
  await page.evaluate(() => {
    new MutationObserver(() => {
      if (document.getElementById("status").textContent.startsWith("Encrypted.")) window.proofReady = true;
    }).observe(document.getElementById("status"),{childList:true});
  });
  await page.click("#pay button");
  await page.waitForFunction(() => window.proofReady || document.querySelector("#status.bad"),undefined,{timeout:180000});
  if (!await page.evaluate(() => window.proofReady)) throw Error(await page.innerText("#status"));
  console.log("Browser encryption and input proof ready. No transaction sent.");
} finally { await browser.close(); server.close(); }
