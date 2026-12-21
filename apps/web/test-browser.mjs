import income from "../../deployments/allocation-payments.json" with {type:"json"};
import assert from "node:assert/strict";
import { once } from "node:events";
import { chromium } from "playwright";
import { server } from "../../scripts/serve.mjs";

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
server.listen(0, "127.0.0.1");
await once(server, "listening");
const url = "http://127.0.0.1:" + server.address().port;
try {
  for (const path of ["/.env", "/../.env", "/contracts", "/scripts/testnet.mjs", "/package.json"]) {
    assert.equal((await fetch(url + path)).status, 404);
  }
  const js = await (await fetch(url + "/main.js")).text();
  assert.doesNotMatch(js, /DEPLOYER_PRIVATE_KEY|RECIPIENT_PRIVATE_KEY|AGENT_PRIVATE_KEY|COINGECKO_API_KEY|NEAR_1CLICK_JWT|createDefaultVault|FIXTURE_TIME/);
  for (const width of [1280, 768, 375]) {
    const page = await browser.newPage({ viewport: { width, height: 960 }, colorScheme: width === 768 ? "dark" : "light" });
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    await page.goto(url);
    assert.deepEqual(errors, []);
    if (process.env.SCREENSHOTS) await page.screenshot({path: "dist/pay-" + width + ".png", fullPage:true});

    for(const [i,action] of ["Pay","Request","Read","Verify"].entries()){
      await page.click('nav [data-hp-tab="'+i+'"]');
      assert.ok(await page.isVisible('[data-hp-panel="'+i+'"]'));
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),action+" overflow "+width);
      await page.click("#hp"+action);
      assert.match(await page.innerText("#hpStatus"), /Connect your BSC/);
    }
    assert.equal(await page.locator(".hp-overview").evaluate(el=>getComputedStyle(el).backgroundColor),"rgb(19, 46, 38)");
    assert.ok(await page.isVisible("#hpDemo"));
    await page.click("#hpSecond");
    assert.match(await page.inputValue("#hpHash"),/^0x[0-9a-f]{64}$/);
    assert.ok(await page.isHidden("#hpReceipt"));
    assert.equal(await page.locator("#hpOrder option").count(),24);
    await page.click('[data-tool="privacy"]');
    await page.fill("#hpPublicHash","invalid");
    await page.click("#checkPrivacy");
    assert.match(await page.innerText("#checkState"),/32-byte/);
    assert.ok(await page.isHidden("#payments"));
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),"privacy overflow "+width);
    await page.click('[data-tool="publicTools"]');
    await page.locator("#publicTools summary").first().click();
    await page.route("**/api/prices",route=>route.fulfill({json:{source:"demo",rates:Object.fromEntries([
      ["usd-coin",1],["binancecoin",300],["solana",100],["ethereum",2000],["nvidia-ondo-tokenized-stock",140],["pax-gold",3000]
    ].map(([id,price])=>[id,{usd:String(price),updated:Math.floor(Date.now()/1000)}]))}}));
    await page.fill("#amount","350");
    await page.click("#marketToggle");
    await page.fill("#qty-USDC","100");
    await page.fill("#qty-BNB","0.5");
    await page.fill("#qty-SOL","5.5");
    await page.fill("#budget","400");
    assert.match(await page.innerText("#estimate"),/351.25/);
    assert.match(await page.innerText("#estimate"),/48.75/);
    await page.check("#keep-SOL");
    assert.match(await page.innerText("#estimate"),/Insufficient/);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    await page.click("#marketToggle");

    await page.locator("#publicTools summary").filter({hasText:"Receive and provide"}).click();
    await page.click('[data-action="demo"]');
    assert.equal(await page.inputValue('[data-field="address"]'),income.vault);
    assert.match(await page.innerText('[data-output="offerEstimate"]'),/-3.88/);
    assert.match(await page.innerText('[data-output="receiveEstimate"]'),/300.0 USDC/);
    await page.click("#connect");
    assert.match(await page.innerText("#toolMessage"),/wallet that supports/);
    assert.deepEqual(errors, []);
    await page.close();
    console.log(width + "px wallet gate, public tools and navigation passed");
  }
  // A test-only EIP-1193 boundary checks connection, never signs or submits.
  const walletPage = await browser.newPage({ viewport: {width:375, height:870} });
  const errors = [];
  walletPage.on("pageerror", e => errors.push(e.message));
  await walletPage.addInitScript(() => {
    window.ethereum = {request: async ({method}) => {
      if (method === "eth_chainId") return "0x61";
      if (method === "eth_getBalance") return "0x0";
      if (method === "eth_accounts" || method === "eth_requestAccounts") return ["0x1111111111111111111111111111111111111111"];
      throw Error("Unexpected " + method);
    }};
  });
  await walletPage.goto(url);
  await walletPage.click("#connect");

  await walletPage.getByText(/Disconnect/).waitFor({timeout:4000});
  await walletPage.click('nav [data-hp-tab="1"]');
  await walletPage.context().grantPermissions(["clipboard-read","clipboard-write"]);
  await walletPage.fill("#hpRequestAmount","350.123456");
  await walletPage.click("#hpRequest");
  await walletPage.click("#hpCopy");
  await walletPage.getByText("Payment link copied.").waitFor({timeout:4000});
  const link=await walletPage.evaluate(()=>navigator.clipboard.readText());
  assert.ok(link.startsWith(url+"/#request/"));
  const sender=await browser.newPage();
  const requests=[];
  sender.on("request",req=>requests.push([req.url(),req.postData()]));
  await sender.goto(link);
  assert.equal(sender.url(),url+"/");
  assert.equal(await sender.inputValue("#hpDue"),"350.123456");
  assert.equal(await sender.inputValue("#hpRecipient"),"0x1111111111111111111111111111111111111111");
  await sender.click('[data-tool="privacy"]');
  assert.doesNotMatch(await sender.innerText("body"),/350\.123456/);
  assert.doesNotMatch(JSON.stringify(requests),/350\.123456|1111111111111111111111111111111111111111|#request/);
  await sender.click('[data-tool="payments"]');
  await sender.click("#hpNew");
  assert.equal(await sender.inputValue("#hpDue"),"");
  assert.equal(await sender.inputValue("#hpRecipient"),"");
  assert.deepEqual(errors,[]);
  console.log("Request link import, network privacy and reset passed");
} finally {
  await browser.close();
  server.close();
}
