import { generateKeyPairSync, sign, verify } from 'node:crypto';
import type { KeyObject } from 'node:crypto';
import { createRequest, getMerchantReceipt, getOwnerView, submitPayment } from '@vaultide/core';
import type { PaymentRequest, Vault } from '@vaultide/core';

export type SignedRequest = { request: PaymentRequest; signature: string };

function requestBytes(request: PaymentRequest): Buffer {
  // A versioned, ordered encoding binds every request field to the signature.
  const fields = [
    request.chainId, request.vaultId, request.agent, request.policyVersion,
    request.period, request.id, request.recipient, request.outputToken,
    request.outputAmount.toString(), request.maxTotalDebit.toString(),
    request.quoteCommitment, request.deadline, request.quoteExpiresAt,
  ];
  const numeric = [request.chainId, request.policyVersion, request.period,
    request.deadline, request.quoteExpiresAt];
  const strings = [request.vaultId, request.agent, request.id, request.recipient,
    request.outputToken, request.quoteCommitment];
  if (!numeric.every(Number.isSafeInteger) || !strings.every(field => typeof field === 'string') ||
    typeof request.outputAmount !== 'bigint' || typeof request.maxTotalDebit !== 'bigint' ||
    Object.keys(request).length !== fields.length) throw new Error('Invalid signed request fields');
  return Buffer.from(JSON.stringify(['vaultide-local-payment-v1', ...fields]), 'utf8');
}

export function createAgentSigner(agent: string) {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  return {
    agent,
    publicKey,
    signRequest(request: PaymentRequest): SignedRequest {
      if (request.agent !== agent) throw new Error('Request belongs to another agent');
      const signature = sign(null, requestBytes(request), privateKey).toString('base64url');
      return { request: { ...request }, signature };
    },
  };
}

export function createLocalSession(initialVault: Vault, authorizedAgentKey: KeyObject) {
  let vault = initialVault;
  const authorizedAgent = initialVault.policy.agent;
  return {
    // The fixture supplies the public invoice and policy scope to the agent.
    createPublicRequest(id: string, amount: bigint): PaymentRequest {
      return createRequest(vault, id, amount);
    },
    submit(envelope: SignedRequest) {
      const request = { ...envelope.request };
      try {
        if (request.agent !== authorizedAgent || !verify(null, requestBytes(request), authorizedAgentKey,
          Buffer.from(envelope.signature, 'base64url'))) throw new Error('Invalid request signature');
      } catch {
        throw new Error('Invalid request signature');
      }
      const outcome = submitPayment(vault, request);
      vault = outcome.vault;
      return { id: request.id, status: outcome.result.status };
    },
    getOwnerView(owner: string) {
      return getOwnerView(vault, owner);
    },
    getMerchantReceipt(id: string, recipient: string) {
      return getMerchantReceipt(vault, id, recipient);
    },
  };
}
