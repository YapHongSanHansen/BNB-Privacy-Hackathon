export const SCALE = 1_000_000n;
export const TEST_PRICE = 2000n * SCALE;
const BPS = 10_000n;

export function estimateReceipt(input: bigint, ethBps: bigint, routeAvailable = true) {
  if (input <= 0n || ethBps < 0n || ethBps > BPS) throw Error("Invalid amount or allocation");
  const conversion = input * ethBps / BPS;
  const fee = (conversion * 50n + 5000n) / BPS;
  const eth = (conversion - fee) / 2000n;
  if (!routeAvailable || eth === 0n) return { usdc: input, eth: 0n, fee: 0n, rounding: 0n };
  return { usdc: input - conversion, eth, fee, rounding: conversion - fee - eth * 2000n };
}

export function estimateOffer(amount: bigint, balance: bigint, floor: bigint, feeBps: bigint, changeBps: bigint) {
  if (amount <= 0n || floor < 0n || amount > balance - floor || feeBps < 0n || feeBps > BPS || changeBps < -BPS) throw Error("Invalid inventory, fee or price change");
  const fee = (amount * feeBps + BPS - 1n) / BPS;
  const eth = amount / 2000n;
  if (!eth) throw Error("Offer below minimum test ETH unit");
  const inventoryChange = eth * 2000n * (BPS + changeBps) / BPS - amount;
  return { eth, fee, inventoryChange, executionCost: 0n, netDifference: inventoryChange + fee };
}
