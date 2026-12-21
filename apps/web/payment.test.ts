import {test} from "node:test";
import assert from "node:assert/strict";
import { amount6, checkVault, parseInvoice, invoiceFragment, matchInvoice } from "./payment.ts";
import type { Provider } from "ethers";

test("testnet amounts are six-decimal uint64 units", () => {
  assert.equal(amount6("350"), 350000000n);
  assert.equal(amount6("0.000001"), 1n);
  assert.equal(amount6("0", true), 0n);
  assert.equal(amount6("18446744073709.551615"), (1n << 64n) - 1n);
  for (const invalid of ["", "0", "-1", "1e3", "0.0000001", "18446744073709.551616"])
    assert.throws(() => amount6(invalid));
});

test("reject unrelated chains and foreign runtime bytecode", async () => {
  const address = "0x1111111111111111111111111111111111111111";
  const provider = (chainId: bigint, code: string) => ({
    getNetwork: async () => ({chainId}), getCode: async () => code,
  }) as unknown as Provider;
  await assert.rejects(checkVault(provider(56n,"0x1234"),address,"0x1234"));
  await assert.rejects(checkVault(provider(97n,"0x5678"),address,"0x1234"));
  await checkVault(provider(97n,"0x1234"),address,"0x1234");
});

test("a payment link keeps exact units and a unique invoice reference", () => {
  const inv = { recipient: "0x1111111111111111111111111111111111111111", amount: 350000001n, id: "0x"+"a1".repeat(32) };
  const fragment = invoiceFragment(inv);
  assert.deepEqual(parseInvoice(fragment), inv);
  for (const invalid of [fragment + "/x",fragment.replace("350.000001","0"),fragment.replace(inv.id,"0x"+"00".repeat(32)),fragment.replace(inv.recipient,"invalid")])
    assert.throws(()=>parseInvoice(invalid));
  matchInvoice(inv,inv.recipient,inv.id,inv.amount);
  assert.throws(()=>matchInvoice(inv,inv.recipient,inv.id,0n));
  assert.throws(()=>matchInvoice(inv,inv.recipient,inv.id,inv.amount-1n));
  assert.throws(()=>matchInvoice(inv,inv.recipient,"0x"+"33".repeat(32),inv.amount));
  assert.throws(()=>matchInvoice(inv,"0x2222222222222222222222222222222222222222",inv.id,inv.amount));
});
