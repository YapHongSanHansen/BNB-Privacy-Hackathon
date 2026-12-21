import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ASSETS, FIXTURE_TIME, createDefaultVault, createRequest, submitPayment,
  reservePayment, finalizePayment, setHoldingPolicy, updatePolicy,
  getAgentView, getMerchantReceipt, getOwnerView, portfolioValue, mintShares,
  burnShares, deposit, withdraw, simulateReceipt, simulateLiquidity,
} from '../src/index.ts';

test('default payment and second payment are deterministic', () => {
  const original = createDefaultVault();
  const request = createRequest(original, 'invoice-1', 35_000n);
  const first = submitPayment(original, request);
  assert.equal(first.result.status, 'settled');
  assert.deepEqual(first.result.funding, [
    { asset: ASSETS.USDC, amount: 10_000n },
    { asset: ASSETS.BNB, amount: 15_000n },
    { asset: ASSETS.SOL, amount: 10_125n },
  ]);
  assert.equal(first.result.totalDebit, 35_125n);
  assert.equal(first.result.fee, 125n);
  assert.equal(portfolioValue(first.vault), 164_875n);
  assert.equal(first.vault.shares, 164_875n);
  assert.equal(first.vault.policy.budgetRemaining, 4_875n);
  assert.equal(getMerchantReceipt(first.vault, request.id)?.amount, 35_000n);
  const replay = submitPayment(first.vault, request);
  assert.equal(replay.vault, first.vault);
  const second = submitPayment(first.vault, createRequest(first.vault, 'invoice-2', 5_000n));
  assert.equal(second.result.status, 'declined');
  assert.equal(portfolioValue(second.vault), 164_875n);
  assert.equal(getMerchantReceipt(second.vault, 'invoice-2'), null);
  assert.equal(portfolioValue(original), 200_000n);
});

test('budget cap and protected assets decline without funds moving', () => {
  const original = createDefaultVault();
  const low = updatePolicy(original, { budgetLimit: 35_000n });
  const protectedVault = setHoldingPolicy(original, ASSETS.SOL, { protected: true });
  for (const vault of [low, protectedVault]) {
    const { vault: after, result } = submitPayment(vault, createRequest(vault, 'invoice', 35_000n));
    assert.equal(result.status, 'declined');
    assert.deepEqual(after.holdings, vault.holdings);
    assert.equal(after.shares, vault.shares);
  }
});

test('mock stock requires permission, eligibility and a current route', () => {
  let vault = createDefaultVault();
  vault = { ...vault, holdings: vault.holdings.filter(h => [ASSETS.USDC, ASSETS.STOCK].includes(h.asset)), shares: 50_000n };
  vault = setHoldingPolicy(vault, ASSETS.STOCK, { permitted: true, route: true });
  const paid = submitPayment(vault, createRequest(vault, 'stock', 35_000n));
  assert.equal(paid.result.funding[1].amount, 25_125n);
  for (const patch of [{ permitted: false }, { route: false }, { transferEligible: false }, { quoteExpiresAt: FIXTURE_TIME }]) {
    const blocked = setHoldingPolicy(vault, ASSETS.STOCK, patch);
    assert.equal(submitPayment(blocked, createRequest(blocked, 'stock', 35_000n)).result.status, 'declined');
  }
});

test('reservation prevents overlapping commitment; revocation releases it', () => {
  const vault = createDefaultVault();
  const request = createRequest(vault, 'one', 35_000n);
  const pending = reservePayment(vault, request);
  assert.equal(pending.result.status, 'reserved');
  const concurrent = reservePayment(pending.vault, createRequest(pending.vault, 'two', 5_000n));
  assert.equal(concurrent.result.status, 'declined');
  const revoked = updatePolicy(concurrent.vault, { revoked: true });
  const { vault: after, result } = finalizePayment(revoked, 'one');
  assert.equal(result.status, 'declined');
  assert.deepEqual(after.holdings, vault.holdings);
  assert.equal(after.policy.budgetRemaining, 40_000n);
});

test('request scope, freshness, price and insufficient delivery', () => {
  const vault = createDefaultVault();
  for (const overrides of [
    { recipient: 'wrong' }, { chainId: 1 }, { quoteExpiresAt: FIXTURE_TIME },
    { quoteCommitment: 'changed' }, { agent: 'wrong' },
  ]) assert.notEqual(submitPayment(vault, createRequest(vault, 'wrong', 35_000n, overrides)).result.status, 'settled');
  assert.equal(submitPayment({ ...vault, priceExpiresAt: FIXTURE_TIME }, createRequest(vault, 'wrong', 35_000n)).result.status, 'declined');
  const { vault: pending } = reservePayment(vault, createRequest(vault, 'short', 35_000n));
  const { vault: after, result } = finalizePayment(pending, 'short', FIXTURE_TIME, 34_999n);
  assert.equal(result.status, 'declined');
  assert.deepEqual(after.holdings, vault.holdings);
  assert.equal(after.policy.budgetRemaining, 40_000n);
  assert.equal(getMerchantReceipt(after, 'short'), null);
});

test('share accounting, isolated vaults and last withdrawal', () => {
  assert.equal(mintShares(5_000n, 10_000n, 1_000n), 2_000n);
  assert.equal(burnShares(9_999n, 10_000n, 1_000n), 1_001n);
  assert.throws(() => mintShares(0n, 100n, 1n));
  const original = createDefaultVault();
  const single = { ...original, holdings: original.holdings.slice(0, 1), shares: 10_000n };
  const empty = withdraw(single, ASSETS.USDC, 10_000n);
  assert.equal(empty.shares, 0n);
  assert.equal(portfolioValue(empty), 0n);
  assert.equal(deposit(empty, ASSETS.USDC, 25_000n).shares, 25_000n);
  const alice = { ...original, holdings: [{ ...original.holdings[1], balance: 500_000n }], shares: 1_000_000n };
  const bob = { ...original, id: 'bob', holdings: [{ ...original.holdings[0], balance: 1_000_000n }], shares: 1_000_000n };
  assert.equal(portfolioValue(alice), 500_000n);
  assert.equal(portfolioValue(bob), 1_000_000n);
});

test('local role checks and receipt scope', () => {
  const vault = createDefaultVault();
  assert.throws(() => getOwnerView(vault, 'intruder'));
  assert.throws(() => getAgentView(vault, 'intruder'));
  assert.throws(() => withdraw(vault, ASSETS.USDC, 1n, vault.policy.agent));
  const first = submitPayment(vault, createRequest(vault, 'paid', 35_000n));
  assert.equal(getMerchantReceipt(first.vault, 'paid', 'intruder'), null);
  assert.deepEqual(Object.keys(getAgentView(first.vault)[0]), ['id', 'recipient', 'outputAmount', 'status']);
});

test('receive and liquidity reference examples', () => {
  assert.deepEqual(simulateReceipt(50_000n, 4_000n), { usdc: 30_000n, ethValue: 19_900n, fee: 100n });
  assert.deepEqual(simulateLiquidity(8_000n, 10_000n, 2_000n, -500n), {
    fee: 12n, inventoryChange: -400n, netDifference: -388n,
  });
});

test('budget reductions cannot erase spending or outstanding reservations', () => {
  const initial = createDefaultVault();
  const paid = submitPayment(initial, createRequest(initial, 'paid', 35_000n));
  const reduced = updatePolicy(paid.vault, { budgetLimit: 10_000n });
  const restored = updatePolicy(reduced, { budgetLimit: 40_000n });
  assert.equal(restored.policy.budgetRemaining, 4_875n);
  const pending = reservePayment(initial, createRequest(initial, 'pending', 35_000n));
  const reducedPending = updatePolicy(pending.vault, { budgetLimit: 1_000n });
  const released = finalizePayment(reducedPending, 'pending');
  assert.equal(released.vault.policy.budgetRemaining, 1_000n);
  const reopened = updatePolicy(released.vault, { budgetLimit: 40_000n });
  assert.equal(reopened.policy.budgetRemaining, 40_000n);
});

test('pending requests bind a copied payload and all funding quotes', () => {
  const original = createDefaultVault();
  const vault = { ...original, holdings: original.holdings.map(holding =>
    holding.asset === ASSETS.SOL ? { ...holding, quoteExpiresAt: FIXTURE_TIME + 5 } : holding) };
  const request = createRequest(vault, 'pending', 35_000n);
  const pending = reservePayment(vault, request);
  request.recipient = 'changed';
  assert.equal(pending.vault.requests[0].request.recipient, vault.policy.recipient);
  const expired = finalizePayment(pending.vault, 'pending', FIXTURE_TIME + 5);
  assert.equal(expired.result.status, 'expired');
  assert.deepEqual(expired.vault.holdings, vault.holdings);
  assert.equal(expired.vault.merchantCredits.length, 0);
});

test('receipt requires matching independently recorded merchant credit', () => {
  const original = createDefaultVault();
  const paid = submitPayment(original, createRequest(original, 'paid', 35_000n));
  assert.equal(paid.vault.merchantCredits.length, 1);
  assert.equal(getMerchantReceipt(paid.vault, 'paid')?.amount, 35_000n);
  assert.equal(getMerchantReceipt({ ...paid.vault, merchantCredits: [] }, 'paid'), null);
  assert.equal(getMerchantReceipt({ ...paid.vault, merchantCredits: [{ ...paid.vault.merchantCredits[0], amount: 34_999n }] }, 'paid'), null);
});

test('returned outcomes and role views cannot mutate stored reservation or settlement', () => {
  const initial = createDefaultVault();
  const request = createRequest(initial, 'isolated', 35_000n);
  const pending = reservePayment(initial, request);
  pending.result.funding[0].amount = 0n;
  const replay = reservePayment(pending.vault, request);
  replay.result.funding[1].amount = 0n;
  const ownerView = getOwnerView(pending.vault);
  ownerView.requests[0].result.funding[2].amount = 0n;
  const final = finalizePayment(pending.vault, request.id);
  assert.equal(final.result.status, 'settled');
  assert.equal(portfolioValue(final.vault), 164_875n);
  assert.ok(final.vault.holdings.every(holding => holding.committed === 0n));
  final.result.funding[0].amount = 0n;
  assert.equal(final.vault.requests[0].result.funding[0].amount, 10_000n);
  assert.equal(pending.vault.requests[0].result.funding[0].amount, 10_000n);
  const finalReplay = finalizePayment(final.vault, request.id);
  finalReplay.result.funding[0].amount = 0n;
  assert.equal(final.vault.requests[0].result.funding[0].amount, 10_000n);
});

test('invalid timestamps cannot bypass expiration and stale price checks', () => {
  const initial = createDefaultVault();
  for (const invalidTime of [NaN, Infinity, -1, FIXTURE_TIME + 0.5, Number.MAX_SAFE_INTEGER + 1]) {
    for (const fields of [{ deadline: invalidTime }, { quoteExpiresAt: invalidTime }]) {
      assert.equal(submitPayment(initial, createRequest(initial, 'invalid', 35_000n, fields)).result.status, 'declined');
    }
    const request = createRequest(initial, 'invalid', 35_000n);
    assert.equal(submitPayment(initial, request, invalidTime).result.status, 'declined');
    assert.equal(submitPayment({ ...initial, priceExpiresAt: invalidTime }, request).result.status, 'declined');
    assert.equal(submitPayment({ ...initial, policy: { ...initial.policy, expiresAt: invalidTime } }, request).result.status, 'declined');
    assert.throws(() => withdraw(initial, ASSETS.USDC, 1n, initial.owner, invalidTime));
  }
  const pending = reservePayment(initial, createRequest(initial, 'pending', 35_000n));
  const final = finalizePayment(pending.vault, 'pending', NaN);
  assert.equal(final.result.status, 'declined');
  assert.deepEqual(final.vault.holdings, initial.holdings);
  const invalidQuote = { ...initial, holdings: initial.holdings.map(holding =>
    holding.asset === ASSETS.SOL ? { ...holding, quoteExpiresAt: NaN } : holding) };
  assert.equal(submitPayment(invalidQuote, createRequest(invalidQuote, 'quote', 35_000n)).result.status, 'declined');
});

test('funding order respects owner exclusions and spends USDC first when listed', () => {
  const initial = createDefaultVault();
  const empty = updatePolicy(initial, { fundingOrder: [] });
  assert.equal(submitPayment(empty, createRequest(empty, 'small', 1_000n)).result.status, 'declined');
  const noUSDC = updatePolicy(initial, { fundingOrder: [ASSETS.BNB, ASSETS.SOL] });
  const paid = submitPayment(noUSDC, createRequest(noUSDC, 'small', 1_000n));
  assert.deepEqual(paid.result.funding, [{ asset: ASSETS.BNB, amount: 1_005n }]);
  const usdcLast = updatePolicy(initial, { fundingOrder: [ASSETS.BNB, ASSETS.USDC] });
  assert.deepEqual(submitPayment(usdcLast, createRequest(usdcLast, 'small', 1_000n)).result.funding,
    [{ asset: ASSETS.USDC, amount: 1_000n }]);
});
