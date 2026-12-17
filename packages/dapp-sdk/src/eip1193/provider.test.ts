/**
 * Tests for the EIP-1193 provider adapter.
 *
 * **What we test:** the translation contract — that EVM-shaped calls produce
 * the right SnapAdapter calls, that synthetic chain IDs come back in the
 * right formats, and that unsupported methods fail with the standard
 * numeric codes EVM tooling branches on.
 *
 * **What we don't test:** the Snap itself (covered in packages/snap) or the
 * indexer layer (covered in src/indexers).
 *
 * SECURITY_CHECKLIST relevance: the "honest errors" doctrine is a security
 * property — a dApp must never be misled into thinking a UTxO chain has
 * gas, nonces, or contract storage. These tests pin that behavior.
 */

import { describe, expect, it, vi } from 'vitest';
import type { Balance, ChainId, SignedTx, TxPayload } from '@cmm/shared';
import type { SnapAdapter } from '../adapter';
import { createEip1193Provider } from './provider';
import type { IndexerAdapter } from '../indexers/interface';
import { lookupSyntheticChainId, SYNTHETIC_CHAIN_IDS } from './chain-ids';
import { ProviderRpcError } from './errors';

/** Build a controllable SnapAdapter double — same role as mockAdapter, but scripted per-test. */
function makeAdapter(overrides: Partial<SnapAdapter> = {}): SnapAdapter {
  const cardanoBalance: Balance = {
    chain: 'cardano',
    network: 'preprod',
    address: 'addr_test1qfake',
    native: { assetId: 'lovelace', symbol: 'ADA', decimals: 6, amount: '4200000000' },
    assets: [],
  };
  return {
    isInstalled: vi.fn().mockResolvedValue(true),
    connect: vi.fn().mockResolvedValue(undefined),
    getAddress: vi.fn().mockResolvedValue('addr_test1qfake'),
    getBalance: vi.fn().mockResolvedValue(cardanoBalance),
    signTransaction: vi
      .fn()
      .mockImplementation(async (tx: TxPayload): Promise<SignedTx> => ({
        chain: tx.chain,
        signed: 'deadbeef',
      })),
    submitTransaction: vi.fn().mockResolvedValue({ txHash: 'abc' }),
    ...overrides,
  };
}

describe('synthetic chain ids', () => {
  it('cover every chain + network pair we documented', () => {
    expect(SYNTHETIC_CHAIN_IDS.get('cardano:mainnet')?.decimal).toBe(1815);
    expect(SYNTHETIC_CHAIN_IDS.get('cardano:preprod')?.decimal).toBe(181501);
    expect(SYNTHETIC_CHAIN_IDS.get('cardano:preview')?.decimal).toBe(181502);
    expect(SYNTHETIC_CHAIN_IDS.get('midnight:mainnet')?.decimal).toBe(129600);
    expect(SYNTHETIC_CHAIN_IDS.get('midnight:testnet-02')?.decimal).toBe(129602);
  });

  it('hex form matches decimal form', () => {
    for (const entry of SYNTHETIC_CHAIN_IDS.values()) {
      expect(entry.hex).toBe(`0x${entry.decimal.toString(16)}`);
    }
  });

  it('lookup falls back to default networks (preprod / testnet-02)', () => {
    expect(lookupSyntheticChainId('cardano')?.network).toBe('preprod');
    expect(lookupSyntheticChainId('midnight')?.network).toBe('testnet-02');
  });

  it('lookup returns undefined for unknown networks', () => {
    expect(lookupSyntheticChainId('cardano', 'sanchonet')).toBeUndefined();
  });
});

describe('createEip1193Provider', () => {
  it('eth_chainId returns the synthetic hex id for the chain+network', async () => {
    const provider = createEip1193Provider({ adapter: makeAdapter(), chain: 'cardano' });
    await expect(provider.request({ method: 'eth_chainId' })).resolves.toBe(
      `0x${(181501).toString(16)}`,
    );
  });

  it('net_version returns the decimal id as a string', async () => {
    const provider = createEip1193Provider({ adapter: makeAdapter(), chain: 'cardano' });
    await expect(provider.request({ method: 'net_version' })).resolves.toBe('181501');
  });

  it('respects explicit network selection (midnight testnet-02 → 129602)', async () => {
    const provider = createEip1193Provider({
      adapter: makeAdapter(),
      chain: 'midnight',
      network: 'testnet-02',
    });
    await expect(provider.request({ method: 'eth_chainId' })).resolves.toBe(
      `0x${(129602).toString(16)}`,
    );
  });

  it('throws at construction for unknown chain/network combos', () => {
    expect(() =>
      createEip1193Provider({
        adapter: makeAdapter(),
        chain: 'cardano',
        network: 'sanchonet',
      }),
    ).toThrow(/no synthetic chain id/);
  });

  describe('eth_requestAccounts', () => {
    it('connects when the snap is not installed, then returns the address array', async () => {
      const adapter = makeAdapter({ isInstalled: vi.fn().mockResolvedValue(false) });
      const provider = createEip1193Provider({ adapter, chain: 'cardano' });

      const accounts = (await provider.request({ method: 'eth_requestAccounts' })) as string[];

      expect(adapter.connect).toHaveBeenCalledOnce();
      expect(adapter.getAddress).toHaveBeenCalledWith('cardano');
      expect(accounts).toEqual(['addr_test1qfake']);
    });

    it('skips connect when already installed', async () => {
      const adapter = makeAdapter(); // isInstalled → true
      const provider = createEip1193Provider({ adapter, chain: 'cardano' });
      await provider.request({ method: 'eth_requestAccounts' });
      expect(adapter.connect).not.toHaveBeenCalled();
    });

    it('emits accountsChanged with the new address', async () => {
      const provider = createEip1193Provider({ adapter: makeAdapter(), chain: 'cardano' });
      const seen: unknown[] = [];
      provider.on('accountsChanged', (accounts) => seen.push(accounts));
      await provider.request({ method: 'eth_requestAccounts' });
      expect(seen).toEqual([[['addr_test1qfake']][0]]);
    });

    it('returns bech32 verbatim — no synthetic hex mangling', async () => {
      const provider = createEip1193Provider({ adapter: makeAdapter(), chain: 'cardano' });
      const accounts = (await provider.request({ method: 'eth_requestAccounts' })) as string[];
      expect(accounts[0]).toMatch(/^addr/);
      expect(accounts[0]).not.toMatch(/^0x/);
    });
  });

  describe('eth_accounts (silent read)', () => {
    it('returns the address when installed, without calling connect', async () => {
      const adapter = makeAdapter();
      const provider = createEip1193Provider({ adapter, chain: 'cardano' });
      const accounts = (await provider.request({ method: 'eth_accounts' })) as string[];
      expect(accounts).toEqual(['addr_test1qfake']);
      expect(adapter.connect).not.toHaveBeenCalled();
    });

    it('returns empty array when the snap is not installed', async () => {
      const adapter = makeAdapter({ isInstalled: vi.fn().mockResolvedValue(false) });
      const provider = createEip1193Provider({ adapter, chain: 'cardano' });
      await expect(provider.request({ method: 'eth_accounts' })).resolves.toEqual([]);
    });

    it('returns empty array (never throws) if getAddress fails', async () => {
      const adapter = makeAdapter({
        getAddress: vi.fn().mockRejectedValue(new Error('snap blew up')),
      });
      const provider = createEip1193Provider({ adapter, chain: 'cardano' });
      await expect(provider.request({ method: 'eth_accounts' })).resolves.toEqual([]);
    });
  });

  describe('eth_getBalance', () => {
    it('returns hex-encoded smallest units (lovelace), not wei', async () => {
      const provider = createEip1193Provider({ adapter: makeAdapter(), chain: 'cardano' });
      const balance = await provider.request({
        method: 'eth_getBalance',
        params: ['addr_test1qfake', 'latest'],
      });
      // 4_200_000_000 lovelace in hex — no 18-decimal fiction.
      expect(balance).toBe(`0x${(4200000000).toString(16)}`);
    });

    it('answers 0x0 for any address that is not the snap account (honest semantics)', async () => {
      const provider = createEip1193Provider({ adapter: makeAdapter(), chain: 'cardano' });
      await expect(
        provider.request({
          method: 'eth_getBalance',
          params: ['0x0000000000000000000000000000000000000001', 'latest'],
        }),
      ).resolves.toBe('0x0');
    });

    it('matches the snap account case-insensitively', async () => {
      const provider = createEip1193Provider({ adapter: makeAdapter(), chain: 'cardano' });
      await expect(
        provider.request({
          method: 'eth_getBalance',
          params: ['ADDR_TEST1QFAKE', 'latest'],
        }),
      ).resolves.toBe(`0x${(4200000000).toString(16)}`);
    });

    it('rejects non-latest block tags with -32602', async () => {
      const provider = createEip1193Provider({ adapter: makeAdapter(), chain: 'cardano' });
      const err = await provider
        .request({ method: 'eth_getBalance', params: ['addr', '0x123'] })
        .catch((e) => e);
      expect(err).toBeInstanceOf(ProviderRpcError);
      expect((err as ProviderRpcError).code).toBe(-32602);
    });
  });

  describe('eth_blockNumber', () => {
    function makeIndexer(height: number): IndexerAdapter {
      return {
        name: 'test-indexer',
        chain: 'cardano',
        getBalance: vi.fn(),
        getUtxos: vi.fn(),
        getLatestBlock: vi.fn().mockResolvedValue({
          chain: 'cardano',
          hash: 'deadbeef',
          height,
          time: 1700000000,
        }),
        getNetworkInfo: vi.fn(),
      } as unknown as IndexerAdapter;
    }

    it('returns hex-encoded height when an indexer is wired', async () => {
      const provider = createEip1193Provider({
        adapter: makeAdapter(),
        chain: 'cardano',
        indexer: makeIndexer(1234567),
      });
      await expect(provider.request({ method: 'eth_blockNumber' })).resolves.toBe(
        `0x${(1234567).toString(16)}`,
      );
    });

    it('throws honest 4200 when no indexer is wired', async () => {
      const provider = createEip1193Provider({ adapter: makeAdapter(), chain: 'cardano' });
      const err = await provider.request({ method: 'eth_blockNumber' }).catch((e) => e);
      expect((err as ProviderRpcError).code).toBe(4200);
      expect((err as Error).message).toMatch(/no indexer wired/);
    });
  });

  describe('wagmi-style chain management', () => {
    const preprodHex = `0x${(181501).toString(16)}`;

    it('wallet_switchEthereumChain to the SERVED chain is a null success + emits chainChanged', async () => {
      const provider = createEip1193Provider({ adapter: makeAdapter(), chain: 'cardano' });
      const seen: unknown[] = [];
      provider.on('chainChanged', (id) => seen.push(id));
      await expect(
        provider.request({
          method: 'wallet_switchEthereumChain',
          params: [{ chainId: preprodHex }],
        }),
      ).resolves.toBeNull();
      expect(seen).toEqual([preprodHex]);
    });

    it('wallet_switchEthereumChain to any OTHER chain → 4902 unrecognized', async () => {
      const provider = createEip1193Provider({ adapter: makeAdapter(), chain: 'cardano' });
      const err = await provider
        .request({ method: 'wallet_switchEthereumChain', params: [{ chainId: '0x1' }] })
        .catch((e) => e);
      expect((err as ProviderRpcError).code).toBe(4902);
      expect((err as Error).message).toMatch(/unrecognized chain/);
    });

    it('chainId comparison is case-insensitive (EIP-55 checksum noise)', async () => {
      const provider = createEip1193Provider({ adapter: makeAdapter(), chain: 'cardano' });
      await expect(
        provider.request({
          method: 'wallet_switchEthereumChain',
          params: [{ chainId: preprodHex.toUpperCase() }],
        }),
      ).resolves.toBeNull();
    });

    it('wallet_addEthereumChain for the served chain is idempotent null', async () => {
      const provider = createEip1193Provider({ adapter: makeAdapter(), chain: 'cardano' });
      await expect(
        provider.request({
          method: 'wallet_addEthereumChain',
          params: [{ chainId: preprodHex }],
        }),
      ).resolves.toBeNull();
    });

    it('missing chainId param → -32602', async () => {
      const provider = createEip1193Provider({ adapter: makeAdapter(), chain: 'cardano' });
      const err = await provider
        .request({ method: 'wallet_switchEthereumChain', params: [{}] })
        .catch((e) => e);
      expect((err as ProviderRpcError).code).toBe(-32602);
    });

    it('wallet_getPermissions returns the eth_accounts capability shape', async () => {
      const provider = createEip1193Provider({ adapter: makeAdapter(), chain: 'cardano' });
      const perms = (await provider.request({ method: 'wallet_getPermissions' })) as unknown[];
      expect(perms).toHaveLength(1);
      expect((perms[0] as { parentCapability: string }).parentCapability).toBe('eth_accounts');
    });

    it('wallet_getPermissions empty when snap absent — no leak of account existence', async () => {
      const adapter = makeAdapter({ isInstalled: vi.fn().mockResolvedValue(false) });
      const provider = createEip1193Provider({ adapter, chain: 'cardano' });
      await expect(provider.request({ method: 'wallet_getPermissions' })).resolves.toEqual([]);
    });
  });

  describe('honest errors for unsupported methods', () => {
    const provider = () => createEip1193Provider({ adapter: makeAdapter(), chain: 'cardano' });

    it.each([
      ['eth_call', /no contract VM state/],
      ['eth_estimateGas', /no gas/],
      ['eth_getTransactionCount', /no account nonces/],
      ['eth_signTypedData', /EIP-712/],
      ['eth_sendTransaction', /milestone M3/],
    ])('%s → 4200 with an explanatory message', async (method, pattern) => {
      const err = await provider()
        .request({ method })
        .catch((e) => e);
      expect(err).toBeInstanceOf(ProviderRpcError);
      expect((err as ProviderRpcError).code).toBe(4200);
      expect((err as Error).message).toMatch(pattern);
    });

    it('personal_sign → 4200 with milestone hint (deferred, not impossible)', async () => {
      const err = await provider()
        .request({ method: 'personal_sign' })
        .catch((e) => e);
      expect((err as ProviderRpcError).code).toBe(4200);
      expect((err as Error).message).toMatch(/M3/);
    });

    it('unknown methods → -32601 method not found', async () => {
      const err = await provider()
        .request({ method: 'eth_doSomethingEvil' })
        .catch((e) => e);
      expect((err as ProviderRpcError).code).toBe(-32601);
    });
  });

  describe('event emitter', () => {
    it('removeListener stops delivery', async () => {
      const provider = createEip1193Provider({ adapter: makeAdapter(), chain: 'cardano' });
      const seen: unknown[] = [];
      const listener = (accounts: unknown) => seen.push(accounts);
      provider.on('accountsChanged', listener);
      provider.removeListener('accountsChanged', listener);
      await provider.request({ method: 'eth_requestAccounts' });
      expect(seen).toEqual([]);
    });
  });
});
