export const FIXTURE_TIME = 1_800_000_000;
export const CHAIN_ID = 97;
const mockAddress = (suffix: string) => '0x' + suffix.padStart(40, '0');
const assetId = (suffix: string) => CHAIN_ID + ':' + mockAddress(suffix);

export const ASSETS = {
  USDC: assetId('1001'),
  BNB: assetId('1002'),
  SOL: assetId('1003'),
  ETH: assetId('1004'),
  STOCK: assetId('1005'),
} as const;

export const ASSET_METADATA = Object.fromEntries(
  Object.entries(ASSETS).map(([symbol, id]) => [id, {
    symbol: symbol === 'STOCK' ? 'NVDA' : symbol,
    name: symbol === 'STOCK' ? 'Mock tokenized NVIDIA' : 'Mock ' + symbol,
    decimals: 2,
    chainId: CHAIN_ID,
    address: id.split(':')[1],
  }]),
);

export type Holding = {
  asset: string; balance: bigint; reserve: bigint; committed: bigint;
  permitted: boolean; route: boolean; protected: boolean;
  transferEligible: boolean; quoteExpiresAt: number;
};

export type Policy = {
  agent: string; recipient: string; budgetRemaining: bigint;
  budgetLimit: bigint; version: number; period: number;
  expiresAt: number; paused: boolean; revoked: boolean;
  maxFeeBps: bigint; fundingOrder: string[];
};

export type PaymentRequest = {
  chainId: number; vaultId: string; agent: string; policyVersion: number;
  period: number; id: string; recipient: string; outputToken: string;
  outputAmount: bigint; maxTotalDebit: bigint;
  quoteCommitment: string; deadline: number; quoteExpiresAt: number;
};

export type Status = 'requested' | 'reserved' | 'executing' | 'settled' |
  'declined' | 'expired' | 'recovery pending' | 'refunded';

export type Funding = { asset: string; amount: bigint };
export type PaymentResult = {
  id: string; status: Status; reason?: string; outputAmount: bigint;
  fee: bigint; totalDebit: bigint; funding: Funding[]; shareBurn: bigint;
  recipient: string;
};

export type Record = { request: PaymentRequest; result: PaymentResult };

export type Vault = {
  chainId: number; id: string; owner: string; holdings: Holding[];
  shares: bigint; policy: Policy; requests: Record[];
  priceExpiresAt: number;
  merchantCredits: { requestId: string; recipient: string; asset: string; amount: bigint }[];
};

const min = (a: bigint, b: bigint) => a < b ? a : b;
const nonnegative = (amount: bigint) => amount < 0n ? 0n : amount;
const validTime = (time: number) => Number.isSafeInteger(time) && time >= 0;
const copyResult = (result: PaymentResult): PaymentResult => ({
  ...result, funding: result.funding.map(leg => ({ ...leg })),
});
export const roundHalfUp = (number: bigint, denominator: bigint) => {
  if (number < 0n || denominator <= 0n) throw new Error('Invalid rounding inputs');
  return (number + denominator / 2n) / denominator;
};
const ceilDiv = (number: bigint, denominator: bigint) => (number + denominator - 1n) / denominator;

export const portfolioValue = (vault: Vault) => vault.holdings.reduce(
  (sum, holding) => sum + holding.balance, 0n,
);

export function mintShares(currentValue: bigint, outstanding: bigint, deposit: bigint): bigint {
  if (deposit <= 0n || outstanding < 0n || currentValue < 0n) throw new Error('Invalid share inputs');
  if (outstanding === 0n) {
    if (currentValue !== 0n) throw new Error('Unclaimed assets');
    return deposit; // One share equals 100 share units and $1 at initialization.
  }
  if (currentValue === 0n) throw new Error('Vault has shares without backing');
  const minted = deposit * outstanding / currentValue;
  if (minted === 0n) throw new Error('Deposit too small to issue a share unit');
  return minted;
}

export function burnShares(currentValue: bigint, outstanding: bigint, debit: bigint): bigint {
  if (debit <= 0n || debit > currentValue || currentValue <= 0n || outstanding <= 0n) {
    throw new Error('Invalid share redemption');
  }
  const burned = ceilDiv(debit * outstanding, currentValue);
  // Reject a partial debit that would leave assets without any outstanding claim.
  if (burned === outstanding && debit < currentValue) throw new Error('Redemption leaves unclaimed dust');
  return burned;
}

export function createDefaultVault(): Vault {
  const holding = (asset: string, balance: bigint, isProtected = false, route = true): Holding => ({
    asset, balance, reserve: 0n, committed: 0n, permitted: true,
    route, protected: isProtected, transferEligible: true, quoteExpiresAt: FIXTURE_TIME + 3_600,
  });
  return {
    chainId: CHAIN_ID, id: mockAddress('2001'), owner: mockAddress('3001'),
    holdings: [
      holding(ASSETS.USDC, 10_000n),
      holding(ASSETS.BNB, 15_000n),
      holding(ASSETS.SOL, 55_000n),
      holding(ASSETS.ETH, 80_000n, true),
      { ...holding(ASSETS.STOCK, 40_000n, false, false), permitted: false },
    ],
    shares: 200_000n, requests: [], merchantCredits: [], priceExpiresAt: FIXTURE_TIME + 3_600,
    policy: {
      agent: mockAddress('3002'), recipient: mockAddress('3003'),
      budgetLimit: 40_000n, budgetRemaining: 40_000n, version: 1, period: 1,
      expiresAt: FIXTURE_TIME + 3_600, paused: false, revoked: false,
      maxFeeBps: 50n, fundingOrder: Object.values(ASSETS),
    },
  };
}

export function createRequest(vault: Vault, id: string, amount: bigint, overrides: Partial<PaymentRequest> = {}): PaymentRequest {
  return {
    chainId: vault.chainId, vaultId: vault.id, agent: vault.policy.agent,
    policyVersion: vault.policy.version, period: vault.policy.period, id,
    recipient: vault.policy.recipient, outputToken: ASSETS.USDC, outputAmount: amount,
    maxTotalDebit: amount + roundHalfUp(amount * 50n, 10_000n),
    quoteCommitment: 'fixture:50-bps:fixed-rates', deadline: FIXTURE_TIME + 600,
    quoteExpiresAt: FIXTURE_TIME + 600, ...overrides,
  };
}

export function updatePolicy(vault: Vault, patch: Partial<Policy>, owner = vault.owner): Vault {
  if (owner !== vault.owner) throw new Error('Owner permission required');
  if (patch.period !== undefined && patch.period < vault.policy.period) throw new Error('Cannot reopen previous period');
  const budgetLimit = patch.budgetLimit ?? vault.policy.budgetLimit;
  if (budgetLimit < 0n) throw new Error('Negative budget');
  const period = patch.period ?? vault.policy.period;
  const budgetRemaining = remainingBudget(vault.requests, period, budgetLimit);
  const policy = { ...vault.policy, ...patch, budgetLimit, budgetRemaining,
    fundingOrder: [...(patch.fundingOrder ?? vault.policy.fundingOrder)], version: vault.policy.version + 1 };
  return { ...vault, policy };
}

function remainingBudget(requests: Record[], period: number, budgetLimit: bigint): bigint {
  const consumed = requests.reduce((sum, record) => sum + (
    record.request.period === period && ['settled', 'reserved'].includes(record.result.status)
      ? record.result.totalDebit : 0n
  ), 0n);
  return nonnegative(budgetLimit - consumed);
}

export function setHoldingPolicy(vault: Vault, asset: string, patch: Partial<Pick<Holding,
  'reserve' | 'permitted' | 'protected' | 'route' | 'transferEligible' | 'quoteExpiresAt'>>, owner = vault.owner): Vault {
  if (owner !== vault.owner) throw new Error('Owner permission required');
  if (!vault.holdings.some(holding => holding.asset === asset)) throw new Error('Unknown asset');
  if (patch.reserve !== undefined && patch.reserve < 0n) throw new Error('Negative reserve');
  return { ...vault, policy: { ...vault.policy, version: vault.policy.version + 1 },
    holdings: vault.holdings.map(holding => holding.asset === asset ? { ...holding, ...patch } : holding) };
}

export function deposit(vault: Vault, asset: string, amount: bigint, owner = vault.owner, now = FIXTURE_TIME): Vault {
  if (owner !== vault.owner) throw new Error('Owner permission required');
  if (!validTime(now) || !validTime(vault.priceExpiresAt) || now >= vault.priceExpiresAt) throw new Error('Stale prices');
  if (!vault.holdings.some(holding => holding.asset === asset)) throw new Error('Unknown asset');
  const shares = mintShares(portfolioValue(vault), vault.shares, amount);
  return { ...vault, shares: vault.shares + shares, holdings: vault.holdings.map(holding =>
    holding.asset === asset ? { ...holding, balance: holding.balance + amount } : holding) };
}

export function withdraw(vault: Vault, asset: string, amount: bigint, owner = vault.owner, now = FIXTURE_TIME): Vault {
  if (owner !== vault.owner) throw new Error('Owner permission required');
  if (!validTime(now) || !validTime(vault.priceExpiresAt) || now >= vault.priceExpiresAt) throw new Error('Stale prices');
  const target = vault.holdings.find(holding => holding.asset === asset);
  if (!target || amount > target.balance - target.committed) throw new Error('Insufficient uncommitted assets');
  const shares = burnShares(portfolioValue(vault), vault.shares, amount);
  return { ...vault, shares: vault.shares - shares, holdings: vault.holdings.map(holding =>
    holding.asset === asset ? { ...holding, balance: holding.balance - amount } : holding) };
}

function requestMatches(first: PaymentRequest, second: PaymentRequest): boolean {
  return Object.keys(first).every(key => first[key as keyof PaymentRequest] === second[key as keyof PaymentRequest]);
}

function rejected(request: PaymentRequest, reason: string, status: Status = 'declined'): PaymentResult {
  return { id: request.id, status, reason, recipient: request.recipient,
    outputAmount: request.outputAmount, fee: 0n, totalDebit: 0n, funding: [], shareBurn: 0n };
}

function validateRequest(vault: Vault, request: PaymentRequest, now: number): string | null {
  const policy = vault.policy;
  if (![now, policy.expiresAt, request.deadline, request.quoteExpiresAt, vault.priceExpiresAt].every(validTime)) {
    return 'Invalid timestamp';
  }
  if (!request.id || request.chainId !== vault.chainId || request.vaultId !== vault.id ||
    request.agent !== policy.agent || request.recipient !== policy.recipient ||
    request.policyVersion !== policy.version || request.period !== policy.period ||
    request.outputToken !== ASSETS.USDC) return 'Invalid authorization';
  if (policy.revoked || policy.paused) return 'Agent unavailable';
  if (now >= policy.expiresAt || now >= request.deadline || now >= request.quoteExpiresAt) return 'Expired authorization';
  if (now >= vault.priceExpiresAt) return 'Stale prices';
  if (request.quoteCommitment !== 'fixture:50-bps:fixed-rates' ||
    request.outputAmount <= 0n || request.maxTotalDebit < request.outputAmount) return 'Invalid payment terms';
  return null;
}

const available = (holding: Holding | undefined, now: number) => holding &&
  holding.permitted && !holding.protected && holding.transferEligible && holding.route &&
  validTime(holding.quoteExpiresAt) && now < holding.quoteExpiresAt
  ? nonnegative(holding.balance - holding.reserve - holding.committed) : 0n;

export function planPayment(vault: Vault, request: PaymentRequest, now = FIXTURE_TIME): PaymentResult {
  const invalid = validateRequest(vault, request, now);
  if (invalid) return rejected(request, invalid, invalid === 'Expired authorization' ? 'expired' : 'declined');
  const direct = vault.policy.fundingOrder.includes(ASSETS.USDC)
    ? min(available(vault.holdings.find(holding => holding.asset === ASSETS.USDC), now), request.outputAmount)
    : 0n;
  const shortfall = request.outputAmount - direct;
  const fee = roundHalfUp(shortfall * 50n, 10_000n);
  const debit = request.outputAmount + fee;
  if (shortfall > 0n && vault.policy.maxFeeBps < 50n) return rejected(request, 'Fee ceiling exceeded');
  if (debit > vault.policy.budgetRemaining || debit > request.maxTotalDebit) return rejected(request, 'Budget or debit ceiling exceeded');
  const funding: Funding[] = direct > 0n ? [{ asset: ASSETS.USDC, amount: direct }] : [];
  let remaining = shortfall + fee;
  for (const asset of new Set(vault.policy.fundingOrder)) {
    if (asset === ASSETS.USDC || remaining === 0n) continue;
    const amount = min(remaining, available(vault.holdings.find(holding => holding.asset === asset), now));
    if (amount > 0n) funding.push({ asset, amount });
    remaining -= amount;
  }
  if (remaining > 0n) return rejected(request, 'Insufficient eligible liquidity');
  let shareBurn: bigint;
  try { shareBurn = burnShares(portfolioValue(vault), vault.shares, debit); }
  catch { return rejected(request, 'Share redemption unavailable'); }
  return { id: request.id, status: 'reserved', outputAmount: request.outputAmount, recipient: request.recipient,
    fee, totalDebit: debit, funding, shareBurn };
}

export function reservePayment(vault: Vault, request: PaymentRequest, now = FIXTURE_TIME): { vault: Vault; result: PaymentResult } {
  const existing = vault.requests.find(record => record.request.id === request.id);
  if (existing) return { vault, result: requestMatches(existing.request, request) ? copyResult(existing.result) : rejected(request, 'Request ID already used') };
  const result = planPayment(vault, request, now);
  const requests = [...vault.requests, { request: { ...request }, result: copyResult(result) }];
  if (result.status !== 'reserved') return { vault: { ...vault, requests }, result };
  const holdings = vault.holdings.map(holding => ({
    ...holding, committed: holding.committed + (result.funding.find(leg => leg.asset === holding.asset)?.amount ?? 0n),
  }));
  return { vault: { ...vault, holdings, requests, policy: { ...vault.policy,
    budgetRemaining: vault.policy.budgetRemaining - result.totalDebit } }, result };
}

export function finalizePayment(vault: Vault, id: string, now = FIXTURE_TIME, actualOutput?: bigint): { vault: Vault; result: PaymentResult } {
  const record = vault.requests.find(record => record.request.id === id);
  if (!record) throw new Error('Unknown request');
  if (record.result.status !== 'reserved') return { vault, result: copyResult(record.result) };
  const invalid = validateRequest(vault, record.request, now) ??
    (record.result.funding.some(leg => {
      const holding = vault.holdings.find(item => item.asset === leg.asset);
      return !holding || !validTime(holding.quoteExpiresAt) || now >= holding.quoteExpiresAt;
    }) ? 'Expired funding quote' : null);
  const output = actualOutput ?? record.request.outputAmount;
  let result: PaymentResult;
  if (!invalid && output === record.request.outputAmount) {
    try {
      result = { ...copyResult(record.result), status: 'settled', shareBurn: burnShares(portfolioValue(vault), vault.shares, record.result.totalDebit) };
    } catch {
      result = rejected(record.request, 'Share redemption unavailable');
    }
  } else {
    result = rejected(record.request, invalid ?? 'Atomic exchange reverted',
      invalid?.startsWith('Expired') ? 'expired' : 'declined');
  }
  const approved = result.status === 'settled';
  const holdings = vault.holdings.map(holding => {
    const debit = record.result.funding.find(leg => leg.asset === holding.asset)?.amount ?? 0n;
    return { ...holding, committed: holding.committed - debit, balance: holding.balance - (approved ? debit : 0n) };
  });
  const requests = vault.requests.map(item => item.request.id === id ? { ...item, result: copyResult(result) } : item);
  const merchantCredits = approved ? [...vault.merchantCredits, {
    requestId: id, recipient: record.request.recipient, asset: record.request.outputToken, amount: output,
  }] : vault.merchantCredits;
  return { vault: {
    ...vault, holdings, shares: vault.shares - result.shareBurn,
    policy: { ...vault.policy, budgetRemaining: remainingBudget(requests, vault.policy.period, vault.policy.budgetLimit) },
    requests, merchantCredits,
  }, result };
}

export function submitPayment(vault: Vault, request: PaymentRequest, now = FIXTURE_TIME): { vault: Vault; result: PaymentResult } {
  const reserved = reservePayment(vault, request, now);
  if (reserved.result.status !== 'reserved') return reserved;
  return finalizePayment(reserved.vault, request.id, now);
}

export function getOwnerView(vault: Vault, owner = vault.owner): Vault {
  if (owner !== vault.owner) throw new Error('Owner permission required');
  return structuredClone(vault);
}

export function getAgentView(vault: Vault, agent = vault.policy.agent) {
  if (agent !== vault.policy.agent) throw new Error('Agent permission required');
  return vault.requests.filter(record => record.request.agent === agent).map(({ request, result }) => ({
    id: request.id, recipient: request.recipient, outputAmount: request.outputAmount, status: result.status,
  }));
}

export function getMerchantReceipt(vault: Vault, requestId: string, recipient = vault.policy.recipient) {
  const record = vault.requests.find(item => item.request.id === requestId);
  if (!record || record.result.status !== 'settled' || record.request.recipient !== recipient) return null;
  const credit = vault.merchantCredits.find(item => item.requestId === requestId && item.recipient === recipient &&
    item.asset === record.request.outputToken && item.amount === record.request.outputAmount);
  if (!credit) return null;
  return { ...credit,
    status: 'settled' as const, evidence: 'simulated' as const };
}

export function simulateReceipt(amount: bigint, ethBps: bigint) {
  if (amount < 0n || ethBps < 0n || ethBps > 10_000n) throw new Error('Invalid receive split');
  const converted = amount * ethBps / 10_000n;
  const fee = roundHalfUp(converted * 50n, 10_000n);
  return { usdc: amount - converted, ethValue: converted - fee, fee };
}

export function simulateLiquidity(offered: bigint, availableUSDC: bigint, reserve: bigint, priceChangeBps: bigint) {
  if (offered < 0n || reserve < 0n || offered > availableUSDC - reserve || priceChangeBps < -10_000n) {
    throw new Error('Liquidity exceeds permitted inventory or price range');
  }
  const fee = roundHalfUp(offered * 15n, 10_000n);
  const inventoryChange = (priceChangeBps < 0n ? -1n : 1n) *
    roundHalfUp(offered * (priceChangeBps < 0n ? -priceChangeBps : priceChangeBps), 10_000n);
  return { fee, inventoryChange, netDifference: fee + inventoryChange };
}
