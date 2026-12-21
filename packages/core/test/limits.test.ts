import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ASSETS, createDefaultVault, createRequest, finalizePayment, reservePayment,
  setHoldingPolicy, submitPayment, updatePolicy, withdraw,
} from "../src/index.ts";

test("fees round half up once, even when the shortfall spans two assets", () => {
  const original = createDefaultVault();
  const vault = setHoldingPolicy(original, ASSETS.BNB, { reserve: 14_950n });
  const low = submitPayment(vault, createRequest(vault, "low", 10_099n));
  assert.equal(low.result.fee, 0n);
  const half = submitPayment(vault, createRequest(vault, "half", 10_100n));
  assert.equal(half.result.fee, 1n);
  assert.deepEqual(half.result.funding, [
    { asset: ASSETS.USDC, amount: 10_000n },
    { asset: ASSETS.BNB, amount: 50n },
    { asset: ASSETS.SOL, amount: 51n },
  ]);
});

test("policy fee ceiling and request ceiling each constrain conversion", () => {
  const vault = createDefaultVault();
  const restricted = updatePolicy(vault, { maxFeeBps: 49n });
  const direct = submitPayment(restricted, createRequest(restricted, "cash", 10_000n));
  assert.equal(direct.result.status, "settled");
  const fee = submitPayment(restricted, createRequest(restricted, "swap", 35_000n));
  const debit = submitPayment(vault, createRequest(vault, "cap", 35_000n, { maxTotalDebit: 35_124n }));
  for (const outcome of [fee, debit]) {
    assert.equal(outcome.result.status, "declined");
    assert.deepEqual(outcome.vault.holdings, vault.holdings);
    assert.equal(outcome.vault.merchantCredits.length, 0);
  }
});

test("pending inventory cannot be withdrawn or spent twice, even with ample budget", () => {
  const vault = updatePolicy(createDefaultVault(), { budgetLimit: 200_000n });
  const first = reservePayment(vault, createRequest(vault, "one", 35_000n));
  assert.throws(() => withdraw(first.vault, ASSETS.USDC, 1n, vault.owner));
  const second = reservePayment(first.vault, createRequest(first.vault, "two", 45_000n));
  assert.equal(second.result.status, "declined");
  assert.deepEqual(second.vault.holdings, first.vault.holdings);
  const changed = submitPayment(second.vault, { ...first.vault.requests[0].request, outputAmount: 1n });
  assert.equal(changed.result.status, "declined");
  assert.equal(changed.vault.requests[0].result.status, "reserved");
});

test("releasing an old reservation cannot increase the new period's budget", () => {
  const vault = createDefaultVault();
  const first = reservePayment(vault, createRequest(vault, "old", 35_000n));
  const next = updatePolicy(first.vault, { period: 2 });
  const second = submitPayment(next, createRequest(next, "new", 1_000n));
  assert.equal(second.result.status, "settled");
  const released = finalizePayment(second.vault, "old");
  assert.equal(released.result.status, "declined");
  assert.equal(released.vault.policy.budgetRemaining, 38_995n);
  assert.equal(released.vault.merchantCredits.length, 1);
  assert.ok(released.vault.holdings.every(h => h.committed === 0n));
});
