// Public RPC only. No SDK client, wallet, dotenv, signing or decryption.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Contract, JsonRpcProvider, ZeroHash, getAddress, id, isHexString } from "ethers";
import { bscTestnet } from "@zama-fhe/sdk/chains";
import { matchRuntime } from "../apps/web/runtime.ts";
import { TOKEN } from "../apps/web/payment.ts";

const read = path => JSON.parse(readFileSync(new URL("../" + path, import.meta.url), "utf8"));
const d = read("deployments/hidden-testnet.json");
const rpc = new JsonRpcProvider(process.env.BSC_TESTNET_RPC_URL || "https://bsc-testnet-dataseed.bnbchain.org", undefined, { batchMaxCount: 1 });
const outsider = getAddress("0x000000000000000000000000000000000000dead");
const acl = new Contract(bscTestnet.aclContractAddress, [
  "function persistAllowed(bytes32,address) view returns(bool)",
  "function isAllowedForDecryption(bytes32) view returns(bool)"
], rpc);

try {
  assert.equal((await rpc.getNetwork()).chainId, 97n);
  assert.equal(d.chainId, 97);
  assert.equal(getAddress(d.token), TOKEN);
  const [owner, recipient, vault, exchange] = [d.owner,d.recipient,d.vault,d.exchange].map(getAddress);
  const tokens = [TOKEN, ...d.assets.map(getAddress)];
  assert.equal(tokens.length, 5);
  assert.equal(new Set([owner,recipient,vault,exchange,outsider,...tokens]).size,10);
  const blockTag = await rpc.getBlockNumber();
  const at = { blockTag };
  console.log("BSC testnet block",blockTag,"ACL",acl.target);
  async function verified(address, name) {
    const artifact = read("contracts/dist/" + name + ".json");
    assert(matchRuntime(await rpc.getCode(address,blockTag),artifact), name+" runtime mismatch");
    return new Contract(address,artifact.abi,rpc);
  }
  const v = await verified(vault,"HiddenPortfolio");
  const market = await verified(exchange,"HiddenExchange");
  assert.equal(await market.vault(at),vault);
  assert.equal(await market.TOKEN(at),TOKEN);
  assert.equal(await v.owner(at),owner);
  assert.equal(await v.exchange(at),exchange);
  for (const [i,address] of tokens.entries()) {
    assert.equal(await v.assets(i,at),address);
    if (i) {
      const asset = await verified(address,"HiddenAsset");
      assert.equal(await asset.owner(at),owner);
    }
  }

  async function inspect(label, handle, ownerAccess, recipientAccess) {
    assert(isHexString(handle,32) && handle !== ZeroHash,label+" missing handle");
    const permissions = await Promise.all([
      ...[owner, recipient, outsider].map(addr=>acl.persistAllowed(handle,addr,at)),
      acl.isAllowedForDecryption(handle,at)
    ]);
    assert.deepEqual(permissions,[ownerAccess,recipientAccess,false,false],label+" unexpected permissions");
    console.log(label, handle, "owner / recipient / outsider / public", permissions);
  }

  const { first, second } = d.transactions;
  assert.notEqual(first.hash,second.hash);
  assert.notEqual(first.reference,second.reference);
  assert.notEqual(first.receipt,second.receipt);
  const participants = new Set([vault,exchange,...tokens]);
  const transferTopic = id("ConfidentialTransfer(address,address,bytes32)");
  const handles = new Set();
  let shape;
  for (const [name, payment] of Object.entries({first,second})) {
    const r = await rpc.getTransactionReceipt(payment.hash);
    assert.equal(r?.status,1);
    assert.equal(r.to,vault);
    assert.equal(r.from,owner);
    assert(r.blockNumber<=blockTag);
    const logs = r.logs.filter(l=>participants.has(l.address));
    const layout = logs.map(l=>[l.address,l.topics[0],l.topics.length,l.data.length]);
    if (shape) assert.deepEqual(layout,shape,"Application log layouts differ");
    shape = layout;
    assert(!logs.some(l=>l.topics[0]===id("Transfer(address,address,uint256)")),"Transparent transfer");
    const transfers = logs.filter(l=>l.topics[0]===transferTopic).map(l=>{
      const [,from,to,indexed] = l.topics;
      const handle = indexed ?? l.data;
      assert(isHexString(handle,32) && handle !== ZeroHash && !handles.has(handle),"Invalid/repeated transfer handle");
      handles.add(handle);
      return {token:l.address, from:getAddress(from.slice(-40)), to:getAddress(to.slice(-40)),handle};
    });
    function transfer(token,from,to) {
      const matches = transfers.filter(t=>t.token===token && t.from===from && t.to===to);
      assert.equal(matches.length,1,name+" expected one transfer of "+token+" from "+from+" to "+to);
      return matches[0].handle;
    }
    assert.equal(transfers.length,6);
    for(const asset of tokens.slice(1)) transfer(asset,vault,exchange);
    transfer(TOKEN,exchange,vault);
    const actual = transfer(TOKEN,vault,recipient);
    assert.notEqual(actual,payment.receipt,"Expected a freshly copied receipt");
    const events = logs.filter(l=>l.address===vault).map(l=>v.interface.parseLog(l));
    assert.deepEqual(events.map(e=>e?.name),["Payment"]);
    const {args} = events[0];
    assert.equal(args.id,payment.reference);
    assert.equal(args.recipient,recipient);
    assert.equal(args.transferred,payment.receipt);
    const recorded = await v.receipts(args.id,at);
    assert.equal(recorded.recipient,recipient);
    assert.equal(recorded.transferred,args.transferred);
    console.log(name,r.hash,"six confidential transfers");
    for(const t of transfers) {
      await inspect(name+" token "+t.token,t.handle,false,t.handle===actual);
    }
    // The vault can refresh the returned token handle with an encrypted add-zero.
    // Separate handles cannot be compared for equal plaintext by this public reader.
    await inspect(name+" receipt",args.transferred,true,true);
    assert(await acl.persistAllowed(args.transferred,vault,at));
    for (let i=0;i<5;i++) {
      await inspect(name+" leg "+i,await v.fundingLeg(args.id,i,at),true,false);
    }
    await inspect(name+" fee",await v.paymentFee(args.id,at),true,false);
  }
  for(const field of ["shares","remainingBudget","accruedFees"]) {
    await inspect(field,await v[field](at),true,false);
  }
  for(let i=0;i<5;i++) {
    const token = new Contract(tokens[i],["function confidentialBalanceOf(address) view returns(bytes32)"],rpc);
    const raw = await token.confidentialBalanceOf(vault,at);
    await inspect("token balance "+i,raw,false,false);
    assert(await acl.persistAllowed(raw,vault,at));
    await inspect("holding "+i,await v.balances(i,at),true,false);
    await inspect("reserve "+i,await v.reserves(i,at),true,false);
  }
  console.log("Matching application event layouts. ACL checks sample three addresses and public access at the indicated block. No amount or payment outcome was decrypted.");
} finally { rpc.destroy(); }
