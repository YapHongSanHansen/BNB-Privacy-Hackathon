import assert from "node:assert/strict";
import test from "node:test";
import {estimateReceipt, estimateOffer, SCALE} from "../src/allocation.ts";

test("receive 500 test USDC with 60/40 split and one fee", () => {
  assert.deepEqual(estimateReceipt(500n*SCALE, 4000n), {usdc:300n*SCALE, eth:99500n, fee:SCALE, rounding:0n});
});
test("failed route retains every input unit; dust is accounted", () => {
  assert.deepEqual(estimateReceipt(500n*SCALE, 4000n, false), {usdc:500n*SCALE, eth:0n, fee:0n, rounding:0n});
  const result = estimateReceipt(4003n, 10000n);
  assert.equal(result.usdc + result.eth*2000n + result.fee + result.rounding, 4003n);
});
test("liquidity example, inventory floor and gain/loss", () => {
  const result = estimateOffer(80n*SCALE, 100n*SCALE, 20n*SCALE, 15n, -500n);
  assert.equal(result.fee, 120000n);
  assert.equal(result.inventoryChange, -4n*SCALE);
  assert.equal(result.netDifference, -3880000n);
  assert.throws(() => estimateOffer(81n*SCALE, 100n*SCALE, 20n*SCALE, 15n, -500n));
});
