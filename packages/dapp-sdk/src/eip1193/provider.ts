/**
 * EIP-1193 provider adapter — the centerpiece of the experiment.
 *
 * WHAT THIS IS
 * ────────────
 * An object that walks and quacks like MetaMask's injected provider
 * (`window.ethereum`): it has `request({ method, params })`, `on()`, and
 * `removeListener()`. But every method is translated into calls on our
 * existing {@link SnapAdapter}, which ultimately reaches the CMM Snap via
 * `wallet_invokeSnap`. EVM tooling thinks it's talking to Ethereum; it's
 * talking to Cardano and Midnight.
 *
 * WHAT THIS IS NOT
 * ────────────────
 * - Not a monkey-patch of the real `window.ethereum`. You hand this object
 *   TO your tooling (e.g. wagmi's custom connector, viem's `custom()`
 *   transport). The user's actual MetaMask stays untouched.
 * - Not an EVM emulator. Methods with no honest meaning on a UTxO chain
 *   throw standard 4200 errors explaining why. See
 *   docs/EIP1193_ADAPTER.md for the full method map.
 *
 * MVP SCOPE (read-only)
 * ─────────────────────
 *   eth_chainId, net_version, eth_requestAccounts, eth_accounts, eth_getBalance
 * Everything else fails loudly with guidance.
 */

import type { ChainId } from '@cmm/shared';
import type { SnapAdapter } from '../adapter';
import type { IndexerAdapter } from '../indexers/interface';
import {
  lookupSyntheticChainId,
  type SyntheticChainIdEntry,
} from './chain-ids';
import {
  invalidParams,
  methodNotFound,
  ProviderRpcError,
  unsupportedMethod,
} from './errors';

/** The slice of EIP-1193 we implement. `request` is the only mandatory member. */
export interface Eip1193Provider {
  request(args: { method: string; params?: unknown }): Promise<unknown>;
  on(event: string, listener: (...args: unknown[]) => void): void;
  removeListener(event: string, listener: (...args: unknown[]) => void): void;
}

export interface CreateEip1193ProviderOptions {
  /** The CMM snap adapter to translate into. Usually `createSnapAdapter(...)`. */
  adapter: SnapAdapter;
  /** Which chain this provider instance serves. One provider = one chain. */
  chain: ChainId;
  /** Network within the chain (e.g. 'preprod'). Defaults per chain-ids.ts. */
  network?: string;
  /**
   * Optional chain indexer. When provided, `eth_blockNumber` answers with
   * the real latest block height. When omitted, `eth_blockNumber` throws
   * the honest 4200 error. Wire with `createIndexer(chain, cfg)` from
   * this package — mock indexers work fine for demoland/tests.
   */
  indexer?: IndexerAdapter;
}

/**
 * Methods that can NEVER translate to a UTxO chain, with the reason each
 * integrator needs to hear. Keyed by exact method name.
 */
const PERMANENTLY_UNSUPPORTED: Record<string, string> = {
  eth_call:
    'Cardano L1 has no contract VM state to call against — eUTxO validators are pure functions over transaction inputs, not mutable contracts. Read chain state via an indexer (Blockfrost/Koios) instead.',
  eth_estimateGas:
    'Cardano has no gas — script execution is metered in ex-units with deterministic, pre-submission cost. Build the tx and read its exact fee instead of estimating.',
  eth_gasPrice:
    'Cardano has no gas market. Fees are a deterministic linear function of tx size, fixed by protocol parameters.',
  eth_getTransactionCount:
    'The UTxO model has no account nonces — each transaction consumes specific outputs. Ordering is enforced by the ledger, not a counter.',
  eth_signTypedData:
    'EIP-712 typed data is an EVM-specific signature scheme. Cardano message signing is CIP-8/CIP-30 signData, landing in CMM milestone M3.',
  eth_sendTransaction:
    'transaction signing lands in CMM milestone M3 — and even then, UTxO transactions are built by the wallet (coin selection, change outputs), never blind-forwarded from dApp params.',
  eth_subscribe:
    'pub/sub is not part of the CMM adapter surface; poll chain state via an indexer.',
  eth_getCode:
    'Cardano validators are not deployed at addresses — there is no bytecode to fetch. Native scripts live inside transactions.',
  eth_getStorageAt:
    'no contract storage exists on Cardano — eUTxO state lives in datums attached to individual outputs.',
};

/** Methods we recognize but deliberately defer, with milestone hints. */
const DEFERRED: Record<string, string> = {
  personal_sign:
    'Cardano message signing (CIP-8/CIP-30 signData) is planned for CMM milestone M3 — follow docs/BUILD_STRATEGY.md.',
  eth_sign:
    'raw key signing is never exposed; Cardano message signing (CIP-8) lands in milestone M3.',
};

/**
 * Create an EIP-1193-shaped provider backed by a CMM {@link SnapAdapter}.
 *
 * Usage with viem (the exact shape wagmi's custom connector expects):
 *
 *   const provider = createEip1193Provider({ adapter, chain: 'cardano' });
 *   const client = createPublicClient({ transport: custom(provider) });
 */
export function createEip1193Provider(
  options: CreateEip1193ProviderOptions,
): Eip1193Provider {
  const { adapter, chain, indexer } = options;

  const maybeEntry: SyntheticChainIdEntry | undefined = lookupSyntheticChainId(
    chain,
    options.network,
  );
  if (!maybeEntry) {
    throw new Error(
      `CMM: no synthetic chain id for ${chain} network "${options.network}" — see eip1193/chain-ids.ts`,
    );
  }
  // Non-undefined from here on — captured as a fresh const because
  // TypeScript cannot narrow variables captured by closures below.
  const chainIdEntry: SyntheticChainIdEntry = maybeEntry;

  // Minimal event emitter. NOTE: MetaMask pushes no events for Snap-owned
  // accounts, so nothing upstream exists to forward — events fire only
  // when the integrator's own actions change state (connect, chain switch).
  const listeners = new Map<string, Set<(...args: unknown[]) => void>>();
  const emit = (event: string, ...args: unknown[]) => {
    listeners.get(event)?.forEach((fn) => fn(...args));
  };

  async function request(args: { method: string; params?: unknown }): Promise<unknown> {
    const { method, params } = args;

    switch (method) {
      /* ---------- chain identity ---------- */
      case 'eth_chainId':
        return chainIdEntry.hex;

      case 'net_version':
        return String(chainIdEntry.decimal);

      /* ---------- accounts ---------- */
      case 'eth_requestAccounts': {
        // The EIP-1193 "please connect" flow. Our connect() is the
        // wallet_requestSnaps install/authorize prompt.
        if (!(await adapter.isInstalled())) {
          await adapter.connect();
        }
        const address = await adapter.getAddress(chain);
        // Integrators listening for account changes get the standard event.
        emit('accountsChanged', [address]);
        return [address];
      }

      case 'eth_accounts': {
        // Silent read: no prompts allowed in this method per EIP-1193.
        // If the snap isn't installed/authorized we return the empty
        // array — exactly what MetaMask does for unauthorized sites.
        if (!(await adapter.isInstalled())) return [];
        try {
          return [await adapter.getAddress(chain)];
        } catch {
          return [];
        }
      }

      /* ---------- read-only chain state ---------- */
      case 'eth_getBalance': {
        const tuple = params as [string?, string?] | undefined;
        const blockTag = tuple?.[1];
        if (blockTag !== undefined && blockTag !== 'latest') {
          throw invalidParams(
            method,
            `block tag "${blockTag}" unsupported — UTxO indexers answer current state only; pass "latest"`,
          );
        }
        // HONEST ACCOUNT SEMANTICS (added after the viem-harness finding):
        // on a real chain, eth_getBalance answers for the address you ask
        // about — not for "the wallet's account". The Snap serves exactly
        // one account, so: asking about THAT address yields the real
        // balance; asking about anything else yields 0x0, exactly as an
        // unknown account would on any chain. Silently answering for the
        // wrong address would let a confused dApp believe some random
        // EVM hex account is funded on Cardano — the failure mode the
        // design doc's "no silent impedance mismatch" principle exists
        // to prevent.
        const queried = tuple?.[0];
        const own = await adapter.getAddress(chain);
        if (queried !== undefined && queried.toLowerCase() !== own.toLowerCase()) {
          return '0x0';
        }
        const balance = await adapter.getBalance(chain);
        // Smallest native units (lovelace), hex-encoded per JSON-RPC
        // convention. NOT wei — consumers must read decimals=6, not 18.
        return `0x${BigInt(balance.native.amount).toString(16)}`;
      }

      case 'eth_blockNumber': {
        // Only honest when backed by a real indexer — height hex-encoded
        // per JSON-RPC convention. Without one, fail loudly below.
        if (indexer) {
          const latest = await indexer.getLatestBlock();
          return `0x${latest.height.toString(16)}`;
        }
        throw unsupportedMethod(
          method,
          'no indexer wired — pass `indexer: createIndexer(chain, cfg)` to createEip1193Provider for live block height',
        );
      }

      /* ---------- wagmi-style chain management ---------- */
      // Multi-chain connectors (wagmi et al.) probe these before anything
      // else. One provider instance serves exactly ONE chain, so the
      // honest semantics are: asking for the chain we already serve is a
      // success no-op; asking for anything else is the standard
      // "unrecognized chain" error — never a silent wrong-chain answer.
      case 'wallet_switchEthereumChain':
      case 'wallet_addEthereumChain': {
        const tuple = params as [{ chainId?: string }?] | undefined;
        const requestedHex = tuple?.[0]?.chainId;
        if (requestedHex === undefined) {
          throw invalidParams(method, 'missing { chainId } param');
        }
        if (requestedHex.toLowerCase() === chainIdEntry.hex.toLowerCase()) {
          // Already serving this chain — switching/adding is a no-op.
          // EIP-3326/EIP-3085 both specify null as the success result.
          if (method === 'wallet_switchEthereumChain') emit('chainChanged', chainIdEntry.hex);
          return null;
        }
        throw new ProviderRpcError(
          4902,
          `CMM: unrecognized chain ${requestedHex} — this provider serves ${chainIdEntry.hex} (${chain}/${chainIdEntry.network}) only. ` +
            'Create a separate provider instance per chain; there is no multi-chain mux in the MVP.',
          { requestedChainId: requestedHex },
        );
      }

      // Common wallet probes that tooling uses for capability detection.
      // Answering truthfully ("the account is the only permission") keeps
      // connectors from falling into unknown-method failure paths.
      case 'wallet_getPermissions':
      case 'wallet_requestPermissions': {
        // EIP-2255 shape. We expose exactly one capability: the account.
        // requestPermissions does not prompt beyond what connect() does.
        if (!(await adapter.isInstalled())) return [];
        const address = await adapter.getAddress(chain).catch(() => undefined);
        if (!address) return [];
        return [
          {
            id: 'cmm-account',
            parentCapability: 'eth_accounts',
            caveats: [{ type: 'restrictReturnedAccounts', value: [address] }],
          },
        ];
      }

      /* ---------- everything else: fail loudly ---------- */
      default: {
        const permanentWhy = PERMANENTLY_UNSUPPORTED[method];
        if (permanentWhy !== undefined) {
          throw unsupportedMethod(method, permanentWhy);
        }
        const deferredWhy = DEFERRED[method];
        if (deferredWhy !== undefined) {
          throw unsupportedMethod(method, deferredWhy);
        }
        throw methodNotFound(method);
      }
    }
  }

  return {
    request,
    on(event, listener) {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event)!.add(listener);
    },
    removeListener(event, listener) {
      listeners.get(event)?.delete(listener);
    },
  };
}

export { ProviderRpcError };
