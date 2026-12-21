// Run with the local site on port 4173. No injected wallet, API stubs or signatures.
import {chromium} from "playwright";
import {writeFile, mkdir} from "node:fs/promises";
import assert from "node:assert/strict";
const size={width:1280,height:876};
await mkdir("apps/web/dist/walkthrough",{recursive:true});
const browser=await chromium.launch();
try {
  const page=await browser.newPage({viewport:size,colorScheme:"light",recordVideo:{dir:"apps/web/dist/walkthrough",size}});
  const start=Date.now(), captions=[];
  const video=page.video();
  const wait=n=>page.waitForTimeout(n);
  const caption=line=>captions.push({at:Date.now()-start,line});
  const align=(selector,block="center")=>page.locator(selector).evaluate((el,block)=>el.scrollIntoView({block,behavior:"smooth"}),block);
  const tool=async name=>{
    await align(".tools","center");await wait(780);await page.click('[data-tool="'+name+'"]');
  };
  const fill=async(sel,str)=>{
    await page.focus(sel);await page.keyboard.press("Control+A");
    await page.keyboard.type(str,{delay:120});
  };
  await page.goto("http://127.0.0.1:4173/");
  caption("A 350 USDC bill. Only 100 USDC on hand. Can I keep my ETH?");
  await wait(1400);await fill("#amount","350");await wait(2300);
  await page.click("#marketToggle");
  await page.waitForFunction(()=>document.querySelector("#marketStatus").textContent.includes("6/6"),null,{timeout:14000});
  caption("CoinGecko supplies six live prices. My balances stay in this tab.");
  await wait(1450);
  for(const [asset,qty] of [["USDC","100"],["BNB","0.25"],["SOL","5.5"]])await fill("#qty-"+asset,qty);
  await wait(1800);await fill("#budget","400");await align("#estimate");
  assert.match(await page.innerText("#estimate"),/48.75/);
  caption("Using BNB and SOL leaves 48.75 of my 400 budget after the estimated fee.");
  await wait(6100);
  await page.check("#keep-SOL");await align("#estimate");
  assert.match(await page.innerText("#estimate"),/Insufficient/);
  caption("Protecting SOL as well leaves a shortfall.");
  await wait(4200);await page.uncheck("#keep-SOL");
  await fill("#budget","350");await align("#estimate");
  assert.match(await page.innerText("#estimate"),/Over budget/);
  caption("Even with SOL available, a 350 limit cannot cover the 1.25 fee.");
  await wait(4900);
  await tool("portfolio");
  caption("The separate test portfolio uses fixed rates. Only the spending limits are encrypted.");
  await wait(2900);await align("#pvOrder");await wait(1000);
  await page.check("#pvKeep2");await fill("#pvFloor1","20");
  caption("Here I can protect assets and set a reserve before saving my rules.");
  await wait(4800);await tool("allocation");
  caption("A separate receiving vault can split incoming payments.");
  await wait(2700);await align('[data-output="receiveEstimate"]');await wait(1200);
  caption("At the example rate, a 40% split keeps 300 USDC and buys $199 of test ETH.");
  await wait(5300);await align('[data-output="offerEstimate"]');
  caption("Offering 80 earns 0.12 in fees. A 5% ETH drop still leaves a 3.88 loss.");
  await wait(5700);await tool("routes");
  await page.locator("#routes button").first().click();
  await page.locator("#routes fieldset").waitFor({timeout:13000});
  caption("NEAR lists supported assets. Quotes require authentication. No funds moved.");
  await wait(5700);
  const end=Date.now()-start;
  await page.close();
  await video.saveAs("apps/web/dist/planner.webm");
  await video.delete();
  const stamp=t=>new Date(t).toISOString().slice(11,23).replace(".",",");
  await writeFile("demo/Vaultide-planner.srt",captions.map(({at,line},i)=>
    [i+1,stamp(at)+" --> "+stamp(captions[i+1]?.at??end),line,""].join("\n")).join("\n"));
  console.log("Recorded live planner walkthrough",end,"ms");
} finally {await browser.close()}
