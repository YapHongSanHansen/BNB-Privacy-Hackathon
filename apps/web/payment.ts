import { ZeroAddress, ZeroHash, isHexString, formatUnits, getAddress, parseUnits, type Provider } from "ethers";
export const TOKEN = "0xbD875FBC6048461f703691793049Da082CeF9e78";
export const UNDERLYING = "0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC";

export function amount6(value: string, allowZero = false) {
  if (!/^\d{1,14}(\.\d{1,6})?$/.test(value)) throw Error("Use a token amount with up to six decimals.");
  const units = parseUnits(value, 6);
  if ((!allowZero && units === 0n) || units >= 2n ** 64n) throw Error("Amount outside the permitted range.");
  return units;
}

export async function checkVault(provider: Provider, address: string, runtime: string) {
  if ((await provider.getNetwork()).chainId !== 97n) throw Error("Select BSC testnet (97).");
  if (await provider.getCode(getAddress(address)) !== runtime) throw Error("Vault code does not match this build.");
}

export interface Invoice { recipient: string; id: string; amount: bigint }

export function parseInvoice(fragment: string): Invoice {
  const [kind, address, id, amount, ...rest] = fragment.split("/");
  if (kind !== "#request" || rest.length || !isHexString(id, 32) || id === ZeroHash ||
      !address || !amount || getAddress(address) === ZeroAddress || getAddress(address) === TOKEN)
    throw Error("Invalid request link.");
  return { recipient: getAddress(address), id: id.toLowerCase(), amount: amount6(amount) };
}
export function invoiceFragment(invoice: Invoice) {
  return ["#request", invoice.recipient, invoice.id, formatUnits(invoice.amount,6)].join("/");
}
export function matchInvoice(invoice: Invoice, recipient: string, id: string, actual: bigint) {
  if (invoice.recipient !== recipient || invoice.id !== id.toLowerCase())
    throw Error("This receipt belongs to a different request.");
  if (actual !== invoice.amount)
    throw Error("Invoice mismatch. Received " + formatUnits(actual,6) + " cUSDCMock.");
}
