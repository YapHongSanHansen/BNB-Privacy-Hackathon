import assert from 'node:assert/strict';
import test from 'node:test';
import { createDefaultVault, portfolioValue } from '@vaultide/core';
import { createAgentSigner, createLocalSession } from '../reference/client.ts';

test('approved signer can pay once and replay the exact request safely', () => {
  const fixture = createDefaultVault();
  const agent = createAgentSigner(fixture.policy.agent);
  const session = createLocalSession(fixture, agent.publicKey);
  const signed = agent.signRequest(session.createPublicRequest('invoice', 35_000n));
  assert.deepEqual(session.submit(signed), { id: 'invoice', status: 'settled' });
  assert.deepEqual(session.submit(signed), { id: 'invoice', status: 'settled' });
  const ownerView = session.getOwnerView(fixture.owner);
  assert.equal(ownerView.merchantCredits.length, 1);
  assert.equal(portfolioValue(ownerView), 164_875n);
  assert.equal(ownerView.policy.budgetRemaining, 4_875n);
  assert.equal(session.getMerchantReceipt('invoice', fixture.policy.recipient)?.amount, 35_000n);
  const second = agent.signRequest(session.createPublicRequest('next', 5_000n));
  assert.deepEqual(session.submit(second), { id: 'next', status: 'declined' });
});

test('wrong signer and tampered fields cannot authorize a transaction', () => {
  const fixture = createDefaultVault();
  const agent = createAgentSigner(fixture.policy.agent);
  const intruder = createAgentSigner(fixture.policy.agent);
  const session = createLocalSession(fixture, agent.publicKey);
  const request = session.createPublicRequest('invoice', 35_000n);
  const signed = agent.signRequest(request);
  assert.throws(() => session.submit(intruder.signRequest(request)));
  for (const patch of [
    { recipient: 'attacker' }, { chainId: 1 }, { vaultId: 'attacker' }, { agent: 'attacker' },
    { policyVersion: 2 }, { period: 2 }, { id: 'other' }, { outputToken: 'other' },
    { outputAmount: 30_000n }, { maxTotalDebit: 40_000n }, { quoteCommitment: 'other' },
    { deadline: request.deadline + 1 }, { quoteExpiresAt: request.quoteExpiresAt + 1 },
  ]) assert.throws(() => session.submit({ ...signed, request: { ...signed.request, ...patch } }));
  assert.equal(session.getOwnerView(fixture.owner).requests.length, 0);
  assert.equal(portfolioValue(session.getOwnerView(fixture.owner)), 200_000n);
});

test('a valid signature over a different payload cannot reuse an existing request ID', () => {
  const fixture = createDefaultVault();
  const agent = createAgentSigner(fixture.policy.agent);
  const session = createLocalSession(fixture, agent.publicKey);
  session.submit(agent.signRequest(session.createPublicRequest('invoice', 35_000n)));
  const altered = agent.signRequest(session.createPublicRequest('invoice', 1n));
  assert.deepEqual(session.submit(altered), { id: 'invoice', status: 'declined' });
  assert.equal(session.getOwnerView(fixture.owner).merchantCredits.length, 1);
});
