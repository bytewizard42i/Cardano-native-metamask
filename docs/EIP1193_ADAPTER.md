# EIP-1193 Adapter — Making EVM Tooling Talk to Cardano + Midnight

> **Status**: M2-adjacent experiment — read-only subset implemented in `@cmm/dapp-sdk`.
> **Scope rule**: zero changes to the audit-critical Snap. No new permissions,
> no manifest edits. The adapter is a pure dApp-side translation layer.

---

## 🎯 The idea in one paragraph

Millions of developers already know how to build against an **EIP-1193
provider** — the `window.ethereum.request({ method, params })` interface that
MetaMask made the industry standard. Every piece of EVM tooling (wagmi, viem,
ethers, web3modal, and increasingly **AI agent frameworks** — see
`mcpdotdirect/evm-mcp-server`, which exposes chain access to LLM agents through
exactly this dialect) assumes it. CMM's EIP-1193 adapter is a TypeScript object
that implements that interface on the outside, but internally translates every
call into our existing `SnapAdapter` interface (`wallet_invokeSnap` →
`cardano_*` / `midnight_*`). **EVM tooling thinks it is talking to Ethereum. It
is actually talking to Cardano and Midnight.**

## 🧭 Design principles

### 1. Honest errors beat silent impedance mismatch

Cardano is not an account-model chain. There is no nonce, no gas, no
`eth_call` against contract state. Where a method has **no meaningful
translation**, we throw a standard `4200 Unsupported Method` error with a
message that says exactly why and what to use instead. A dApp that half-works
in mysterious ways is worse than a dApp that fails loudly and informatively.

### 2. Bech32 goes through the pipe verbatim

`eth_accounts` returns bech32 (`addr_test1…`) or Midnight address strings,
**not** synthetic 20-byte hex. Tooling that insists on checksummed hex will
fail — visibly, immediately, at the boundary — rather than corrupting an
address silently downstream. This is the anti-pattern warning from the
research session, encoded as policy.

### 3. Chain IDs are synthetic, documented, and collision-checked

Cardano and Midnight have no EIP-155 chain IDs (they are not EVM chains).
We use a **CMM-private numbering scheme** derived from SLIP-44 coin types,
documented here so integrators can match on them:

| Chain    | Network     | Decimal | Hex      | Derivation              |
|----------|-------------|---------|----------|-------------------------|
| cardano  | mainnet     | 1815    | `0x717`  | SLIP-44 coin type       |
| cardano  | preprod     | 181501  | `0x2c58d`| coin type + `01` suffix |
| cardano  | preview     | 181502  | `0x2c58e`| coin type + `02` suffix |
| midnight | mainnet     | 129600  | `0x1fa40`| coin type 1296 + `00`   |
| midnight | testnet-02  | 129602  | `0x1fa42`| coin type 1296 + `02`   |

> ⚠️ These are **not EIP-155 registrations** — they exist so EVM tooling
> (which demands a numeric chain identity) has something stable to key on.
> They must never be registered or reused as actual EVM chain IDs.

### 4. Smallest units, hex-encoded

`eth_getBalance` returns the native balance in the chain's smallest units
(lovelace for Cardano — **not** wei; there is no 18-decimal fiction here)
hex-encoded per JSON-RPC convention. Consumers must read decimals out of
chain metadata (6, not 18). The doc-comments say this at every site.

## 🗺️ Method map (MVP — read-only subset)

| EIP-1193 method          | Translation                                    | Status |
|--------------------------|------------------------------------------------|--------|
| `eth_chainId`            | synthetic table above                          | ✅ live |
| `net_version`            | decimal chain id as string                     | ✅ live |
| `eth_requestAccounts`    | `adapter.connect()` then `getAddress`          | ✅ live |
| `eth_accounts`           | `getAddress` if snap installed, else `[]`      | ✅ live |
| `eth_getBalance`         | `getBalance` → hex(lovelace smallest units); honest account semantics — unknown addresses answer `0x0`, exactly as a real chain answers for strangers | ✅ live |
| `eth_blockNumber`        | indexer `getLatestBlock().height`, hex-encoded | ✅ live (when `indexer` wired; else 4200) |
| `personal_sign`          | future `cardano_signData` (CIP-8)              | 🚧 M3 — throws 4200 with milestone hint |
| `eth_sendTransaction`    | future `cardano_signTx`+`submitTx`, UTxO rules | 🚧 M3 — throws 4200 |
| `eth_signTypedData`      | no meaningful translation (EVM-specific)       | ❌ 4200 permanently |
| `eth_call`               | no contract-VM state on Cardano L1             | ❌ 4200 permanently |

> **Finding from the viem harness** (`packages/dapp-sdk/src/eip1193/viem-harness.test.ts`):
> viem does **not** validate address formats client-side on read paths — a bech32
> string round-trips through viem untouched. That makes read interop easier than
> expected, but it means *no layer* guards against mixing address formats. The
> honest-account-semantics rule above is the containment: worst case, a confused
> dApp reads `0x0` for a stranger's address — never a wrong positive balance.
| `eth_estimateGas`        | no gas on Cardano (ex-unit budget ≠ gas)       | ❌ 4200 permanently |
| `eth_getTransactionCount`| no nonces in the UTxO model                    | ❌ 4200 permanently |

Events: `on`/`removeListener` are implemented per spec; `accountsChanged` /
`chainChanged` fire when the integrator re-points the provider at a different
chain or reconnects. MetaMask itself does not push events for Snap accounts,
so there is no upstream source to forward — documented in code.

## 🔮 Where this goes

- **wagmi/viem harness** — the experiment target: point a stock wagmi app at
  this provider and see how far the UI gets before hitting an honest 4200.
- **AI agent surface** — `evm-mcp-server`-style tooling speaks exactly this
  dialect; the adapter means *any* LLM agent with EVM tooling can read Cardano
  state through CMM without learning anything new. That is the strategic prize.
- **Milkomeda/WSC escape hatch** — if real EVM execution is ever needed, the
  honest architecture is dcSpark's wrapped-smartcontracts `Actor` pattern, not
  fake `eth_call` emulation. Documented so future-us doesn't take the shortcut.

## ⚠️ Explicit non-goals

- No synthetic hex addresses for Cardano accounts (see principle 2).
- No fake gas estimation — we will not invent numbers.
- No interception of real `window.ethereum` — the adapter is an *object you
  hand to tooling*, never a monkey-patch of the user's actual MetaMask provider.
