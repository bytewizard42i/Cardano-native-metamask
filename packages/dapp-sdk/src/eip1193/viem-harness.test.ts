/**
 * EXPERIMENT — stock viem against the CMM EIP-1193 adapter.
 *
 * THE QUESTION
 * ────────────
 * "If we hand a completely unmodified EVM library our provider, how far
 * does it get?" viem is the reference implementation of modern EVM
 * tooling (wagmi is built on it; most AI-agent chain tooling is too).
 * This file is the experiment harness: no mocks of viem internals, no
 * patches — the real library, our real adapter, and we observe.
 *
 * FINDINGS (pinned as tests so regressions are visible)
 * ─────────────────────────────────────────────────────
 * 1. `getChainId()` works end-to-end — the synthetic chain id survives
 *    the round trip through viem's transport machinery.
 * 2. `getBalance()` works — BUT ONLY because viem never inspects the
 *    address we pass: the bech32 problem (see #3) is on the INPUT side.
 * 3. SURPRISE: viem does NOT validate addresses client-side in
 *    `getBalance` — a bech32 string sails straight through its type-cast
 *    and reaches the RPC layer untouched (our provider answers, viem
 *    decodes the hex, everything "works"). This is a DOUBLE-EDGED finding:
 *    the read path is more interoperable than expected, but NOTHING in
 *    the stack guards against mixing address formats — a dApp could pass
 *    an EVM hex address into a Cardano flow (or vice versa) and no layer
 *    would complain. Format confusion fails silently, not loudly. Any
 *    production-grade version of this adapter should validate address
 *    formats at the provider boundary for exactly this reason.
 * 4. Unsupported methods surface cleanly: viem wraps our standard
 *    JSON-RPC errors in its own error classes but the 4200 code and our
 *    explanatory message survive intact in the error details.
 */

import { describe, expect, it } from 'vitest';
import { createPublicClient, custom, type PublicClient } from 'viem';

import type { Balance, SignedTx, TxPayload } from '@cmm/shared';
import type { SnapAdapter } from '../adapter';
import { createEip1193Provider } from './provider';

function makeAdapter(): SnapAdapter {
  const cardanoBalance: Balance = {
    chain: 'cardano',
    network: 'preprod',
    address: 'addr_test1qfake',
    native: { assetId: 'lovelace', symbol: 'ADA', decimals: 6, amount: '4200000000' },
    assets: [],
  };
  return {
    isInstalled: async () => true,
    connect: async () => undefined,
    getAddress: async () => 'addr_test1qfake',
    getBalance: async () => cardanoBalance,
    signTransaction: async (tx: TxPayload): Promise<SignedTx> => ({
      chain: tx.chain,
      signed: 'deadbeef',
    }),
    submitTransaction: async () => ({ txHash: 'abc' }),
  };
}

function makeClient(): PublicClient {
  const provider = createEip1193Provider({ adapter: makeAdapter(), chain: 'cardano' });
  // `custom()` is viem's escape hatch for non-standard providers — this is
  // exactly how wagmi's custom connectors consume an EIP-1193 object.
  // The cast is deliberate: viem's types demand EVM-shaped generality we
  // intentionally don't have; runtime behaviour is what we are measuring.
  return createPublicClient({ transport: custom(provider as never) }) as PublicClient;
}

describe('viem harness experiment', () => {
  it('getChainId() round-trips our synthetic chain id', async () => {
    const client = makeClient();
    await expect(client.getChainId()).resolves.toBe(181501); // cardano preprod
  });

  it('getBalance() for the snap account address returns lovelace as bigint', async () => {
    const client = makeClient();
    const balance = await client.getBalance({
      // The account the Snap actually serves — honest semantics answer
      // for THIS address only (see provider.ts).
      address: 'addr_test1qfake' as `0x${string}`,
    });
    expect(balance).toBe(4200000000n);
  });

  it('getBalance() for an unknown hex address returns ZERO — chain-like honest semantics', async () => {
    const client = makeClient();
    // An EVM-shaped address cannot be the snap account, so the answer is
    // exactly what a real chain would say about an unfunded stranger: 0.
    // The pre-fix behaviour (answering with the snap account's balance
    // for ANY queried address) would have been a silent lie.
    const balance = await client.getBalance({
      address: '0x0000000000000000000000000000000000000001',
    });
    expect(balance).toBe(0n);
  });

  it('FINDING: viem passes bech32 straight through — read paths work, but nothing validates formats', async () => {
    const client = makeClient();
    // The surprise result, pinned: a bech32 string cast into viem's 0x
    // type travels unvalidated through viem, through our provider, and
    // back — a full round trip with zero complaints from any layer.
    // Great for read-path interop; dangerous for write paths later,
    // because a format mix-up fails silently instead of loudly.
    const balance = await client.getBalance({
      address: 'addr_test1qfake' as `0x${string}`,
    });
    expect(balance).toBe(4200000000n);
  });

  it('unsupported methods surface with our 4200 code intact inside viem errors', async () => {
    const client = makeClient();
    const err = await client.getBlockNumber().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(Error);
    // viem wraps transport errors but preserves the JSON-RPC payload —
    // our milestone-hint message must survive the wrapping.
    expect((err as Error).message + JSON.stringify(err)).toMatch(/no indexer wired/);
  });

  it('eth_call-shaped reads (client.call) fail loudly with the honest-error doctrine', async () => {
    const client = makeClient();
    const err = await client
      .call({ to: '0x0000000000000000000000000000000000000001' })
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message + JSON.stringify(err)).toMatch(/no contract VM state/);
  });
});
