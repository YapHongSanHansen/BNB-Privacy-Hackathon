// Checks the deployment and ACL with public data alone. No decryption or wallet input.
import {readFileSync} from "node:fs";
import assert from "node:assert/strict";
import {Contract, JsonRpcProvider, formatEther, id} from "ethers";
import {bscTestnet} from "@zama-fhe/sdk/chains";
import {TOKEN, checkVault} from "../apps/web/payment.ts";
const read = path => JSON.parse(readFileSync(new URL("../"+path, import.meta.url),"utf8"));
const d = read("deployments/bsc-testnet.json");
const p = read("deployments/payments.json");
const artifact = read("contracts/dist/Vaultide.json");
const rpc = new JsonRpcProvider("https://bsc-testnet-dataseed.bnbchain.org",undefined,{batchMaxCount:1});
try {
  await checkVault(rpc,d.address,artifact.runtime);
  const vault = new Contract(d.address,artifact.abi,rpc);
  const acl = new Contract(bscTestnet.aclContractAddress,[
    "function persistAllowed(bytes32,address) view returns(bool)",
    "function isAllowedForDecryption(bytes32) view returns(bool)"
  ],rpc);
  assert.equal(await vault.TOKEN(),TOKEN);
  assert.equal(await vault.owner(),p.owner);
  assert.equal(p.vault,d.address);
  const deployment = await rpc.getTransactionReceipt(d.transaction);
  assert.equal(deployment?.contractAddress,p.vault);
  assert.equal(deployment.from,p.owner);
  assert.equal(deployment.status,1);
  let gas=deployment.fee;
  const blockTag = await rpc.getBlockNumber();
  const stranger = "0x000000000000000000000000000000000000dEaD";
  console.log("BSC testnet",blockTag,"vault",p.vault,"ACL",bscTestnet.aclContractAddress);
  async function inspect(label,handle,recipientAllowed) {
    const options = {blockTag};
    const [o,r,x,open] = await Promise.all([
      ...[p.owner,p.recipient,stranger].map(a=>acl.persistAllowed(handle,a,options)),
      acl.isAllowedForDecryption(handle,options)
    ]);
    assert.deepEqual([o,r,x,open],[true,recipientAllowed,false,false]);
    console.log(label,"owner",o,"recipient",r,"unrelated",x,"public",open);
  }
  for(const [name,entry] of Object.entries(p.transactions)){
    const receipt=await rpc.getTransactionReceipt(entry.hash);
    assert.equal(receipt?.status,1);
    assert.equal(receipt.from,p.owner);
    assert.equal(receipt.blockNumber,entry.block);
    gas+=receipt.fee;
    if(!["first","second"].includes(name))continue;
    assert.equal(receipt.to,p.vault);
    const event=receipt.logs.filter(log=>log.address===p.vault).map(log=>vault.interface.parseLog(log)).find(e=>e?.name==="Payment");
    assert.equal(event?.args.id,id("Vaultide/97/"+p.vault+"/"+name));
    const [to,actual]=await vault.receipts(event.args.id,{blockTag});
    assert.equal(to,p.recipient);
    assert.equal(event.args.recipient,to);
    assert.equal(event.args.transferred,actual);
    await inspect(name,actual,true);
  }
  await inspect("reserve",await vault.reserve({blockTag}),false);
  await inspect("balance",await vault.balanceSnapshot({blockTag}),false);
  console.log("Deployment and demo gas",formatEther(gas),"tBNB");
} finally { rpc.destroy(); }
