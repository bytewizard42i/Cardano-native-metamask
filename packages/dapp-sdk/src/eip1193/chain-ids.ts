/**
 * Synthetic EIP-155-style chain IDs for Cardano + Midnight.
 *
 * WHY THIS FILE EXISTS
 * ────────────────────
 * Every piece of EVM tooling (wagmi, viem, ethers, AI agent frameworks)
 * insists on a *numeric* chain identity (`eth_chainId` returns hex like
 * "0x1" for Ethereum mainnet). Cardano and Midnight are not EVM chains and
 * have no registered EIP-155 IDs — so we mint stable, documented,
 * CMM-private numbers derived from each chain's SLIP-44 coin type:
 *
 *   Cardano  coin type 1815 → 1815 (mainnet), 181501/181502 (testnets)
 *   Midnight coin type 1296 → 129600 (mainnet), 129602 (testnet-02)
 *
 * ⚠️ These numbers are NOT EIP-155 registrations and must never be used
 * as real EVM chain IDs. They exist only so EVM-shaped tooling has a
 * stable key to branch on. See docs/EIP1193_ADAPTER.md §3.
 */

import type { ChainId } from '@cmm/shared';

/** Networks the adapter knows how to name for each chain. */
export interface SyntheticChainIdEntry {
  chain: ChainId;
  network: string;
  /** Decimal form (what `net_version` returns as a string). */
  decimal: number;
  /** Hex form with `0x` prefix (what `eth_chainId` returns). */
  hex: string;
}

function entry(chain: ChainId, network: string, decimal: number): SyntheticChainIdEntry {
  return { chain, network, decimal, hex: `0x${decimal.toString(16)}` };
}

/**
 * The full synthetic chain-ID table. Keyed `${chain}:${network}` because
 * the same chain means different things on mainnet vs testnet.
 */
export const SYNTHETIC_CHAIN_IDS: ReadonlyMap<string, SyntheticChainIdEntry> = new Map(
  [
    entry('cardano', 'mainnet', 1815),
    entry('cardano', 'preprod', 181501),
    entry('cardano', 'preview', 181502),
    entry('midnight', 'mainnet', 129600),
    entry('midnight', 'testnet-02', 129602),
  ].map((e) => [`${e.chain}:${e.network}`, e]),
);

/** Default network per chain when the caller doesn't specify one. */
export const DEFAULT_NETWORK: Record<ChainId, string> = {
  // preprod is the sane default for a pre-production snap: it is the
  // stable testnet that mirrors mainnet parameters.
  cardano: 'preprod',
  midnight: 'testnet-02',
};

/**
 * Look up the synthetic chain ID entry for a chain+network pair.
 * Falls back to the chain's default network when `network` is omitted.
 * Returns `undefined` for combinations we have no entry for — callers
 * turn that into a proper error, never a silent wrong answer.
 */
export function lookupSyntheticChainId(
  chain: ChainId,
  network?: string,
): SyntheticChainIdEntry | undefined {
  const net = network ?? DEFAULT_NETWORK[chain];
  return SYNTHETIC_CHAIN_IDS.get(`${chain}:${net}`);
}
