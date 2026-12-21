import { createDefaultVault } from '@vaultide/core';
import { createAgentSigner, createLocalSession } from './client.ts';

const fixture = createDefaultVault();
const signer = createAgentSigner(fixture.policy.agent);
const session = createLocalSession(fixture, signer.publicKey);
const showOwner = process.argv.includes('--owner');

console.log('Local simulation · ephemeral Ed25519 request signatures');
for (const [id, amount] of [['supplier-350', 35_000n], ['supplier-50', 5_000n]] as const) {
  const publicRequest = session.createPublicRequest(id, amount);
  const envelope = signer.signRequest(publicRequest);
  const outcome = session.submit(envelope);
  console.log('Agent outcome', outcome);
  if (showOwner) {
    console.log('Owner payment record', session.getOwnerView(fixture.owner).requests.at(-1)?.result);
    console.log('Simulated merchant evidence', session.getMerchantReceipt(id, fixture.policy.recipient));
  }
}
if (showOwner) {
  console.log('Owner remaining budget (cents):', session.getOwnerView(fixture.owner).policy.budgetRemaining);
}
