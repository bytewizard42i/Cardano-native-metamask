<div align="center">

![Cardano + Midnight native to MetaMask — one wallet, true sovereignty](./media/native.png)

# CMM — Cardano + Midnight in MetaMask

**Bringing ADA and Midnight privacy natively to the world's most-installed crypto wallet.**

[![License](https://img.shields.io/badge/license-Apache--2.0-blue)](./LICENSE)
[![Status](https://img.shields.io/badge/milestone-M1-orange)](./docs/BUILD_STRATEGY.md)
[![Stack](https://img.shields.io/badge/snap-TypeScript-3178C6)](./packages/snap)
[![Runtime](https://img.shields.io/badge/runtime-pnpm%20%7C%20Vite%20%7C%20Turborepo-222)](#quickstart)

*Pronounced "**see-em-em**". External reading: "Cardano MetaMask." Internal reading: "Cardano + Midnight in MetaMask."*

</div>

---

## ✨ Why This Matters

MetaMask has **~30M monthly active users** and is the default on-ramp to Web3 for most of the planet. Cardano has:

- 🔷 **Extended UTxO** — deeper programmability than the EVM account model
- 🏷️ **Native assets** — no token-contract attack surface
- 🌙 **Midnight** — the first mainstream privacy L1 with selective disclosure
- 🏛️ A mature stablecoin, DeFi, DID, and RWA ecosystem

...and yet a typical EVM user has **no path** to any of it without installing a second wallet, learning a new mental model, and bridging assets through fragile third parties.

> **This is a solvable UX problem.** MetaMask Snaps exist precisely for this purpose. Cosmos, Solana, Sui, Bitcoin, and MultiversX all shipped Snaps. **Cardano deserves one too — and Midnight privacy alongside it.**

---

## 🗺️ Strategy (phased)

> 📘 TL;DR — We ship **Midnight first** because no competitor has done it, then Cardano because NuFi's 2024 Snap is closed-source and narrow. One wallet. Two chains. Both testnets first. See [`docs/MIDNIGHT_FIRST_STRATEGY.md`](./docs/MIDNIGHT_FIRST_STRATEGY.md) for the full case.

| Phase | Scope | Status |
|-------|-------|--------|
| **1 — MetaMask Snap** | JavaScript, sandboxed. CIP-1852 HD, UTxO selection, tx building via CSL/Lucid, native assets, CIP-30 compat. Optional Midnight shielded-tx. | 🚧 In progress (M1) |
| **2 — dApp Connector Shim** | `window.cardano.metamask` injection mimicking CIP-30 so Minswap / JPG Store / etc. work unmodified. | 📋 Designed |
| **3 — Upstream PR to MetaMask core** | Where Snaps can't go (hardware-wallet deep paths, native UI). Stretch goal. | 🔭 Future |
| **4 — Midnight Privacy Tier** | Leverage Midnight selective disclosure. ZK compliance, KYC-lite, private DeFi. Companion to AgenticDID. | 🔭 Future |

> **📍 A note on "native"** — MetaMask offers a **five-tier integration ladder**:
> (1) sideloaded Snap → (2) allowlisted Snap (one-click in the Snap Directory) →
> (3) Keyring Snap (accounts appear in MetaMask's own UI) →
> (4) first-party Snap (featured/maintained by MetaMask) →
> (5) bundled into `metamask-extension` itself. **Only tier 5 is truly "native"**,
> and zero non-EVM chains have ever landed there. We're shipping tier 1 now (M1),
> targeting tier 2 at M6, tier 3 as the realistic endgame. See
> [`docs/NATIVE_PATH.md`](./docs/NATIVE_PATH.md) for the full ladder + the specific
> repos you'd fork for a true-native PR.

---

## 📍 Current Status — Milestone M1

> **Real cryptography in, real addresses out.** The Snap derives BIP32/BIP44 keys from the user's MetaMask seed and produces genuine bech32 Cardano `addr_test1…` addresses. Midnight uses a clearly-labeled placeholder pending `midnight-js` integration in M2.

### ✅ What works today

- **`cardano_getAddress`** → real bech32 Shelley base address (CIP-19 compliant)
- **`cardano_getPublicKey`** → hex payment + stake pubkeys with CIP-1852 derivation paths
- **`midnight_getPublicKey`** → hex spending pubkey from HD derivation
- **`midnight_getAddress`** → placeholder (`mn_test_02_stub_…`), wired for M2 swap
- **`common_getCapabilities`** → feature-flag probe so dApps can branch on what's live
- **Companion dApp** with three modes: mock, live-readonly (real Blockfrost), Snap-backed
- **Accessible ⓘ tooltips** on every technical term with links to authoritative docs (CIPs, MetaMask Snaps, Blockfrost, BIP specs)
- **Structured errors** (`CMM_UNKNOWN_METHOD`, `CMM_NOT_YET_IMPLEMENTED`, `CMM_INVALID_PARAMS`, `CMM_DERIVATION_FAILED`) so dApps branch on codes, not strings
- **Param validation** on every Snap handler — malformed JSON rejected with precise errors
- **EIP-1193 provider adapter** (`@cmm/dapp-sdk`, experimental) — an Ethereum-shaped provider object (`eth_chainId` / `eth_accounts` / `eth_getBalance` / `eth_blockNumber` / `wallet_switchEthereumChain` / `wallet_getPermissions`) that translates into our SnapAdapter, so stock EVM tooling (viem, wagmi, AI-agent chain tools) can be pointed at Cardano + Midnight unmodified. Honest-error doctrine: methods with no UTxO meaning fail loudly with standard 4200s, never silent emulation. Validated against real viem in `viem-harness.test.ts` — see [`docs/EIP1193_ADAPTER.md`](./docs/EIP1193_ADAPTER.md)

### 🔜 Next (M2)

- Real Midnight address encoding via `midnight-js` + viewing-key derivation
- Cardano CIP-3 BIP32-Ed25519 derivation (interop with Lace/Eternl keys)
- `getBalance` live for both chains (Blockfrost inside the Snap)

### 🔜 Later (M3)

- `signTx` / `submitTx` for both chains
- Keyring-Snap pattern adoption (accounts in the MetaMask UI)
- snap_dialog confirmations for destructive actions

---

## 🚀 Quickstart — one-button startup

```bash
./start.sh        # checks Node/pnpm, installs deps, creates .env.local, starts everything
```

This single command brings up the whole monorepo: the Snap on `:8080`, the
companion dApp on `:3000`, and the libs in watch mode. **No Docker. No backend
of your own.** Stop with `Ctrl-C`.

📖 **Newbie-friendly walkthrough**: [`RUNBOOK.md`](./RUNBOOK.md) — three tiers
(Mock → Live data → Snap mode) with click-by-click instructions, including how
to install MetaMask Flask and get a free Blockfrost key.

### Manual commands (if you don't want the script)

```bash
pnpm install
pnpm dev              # Turborepo runs all packages in parallel
pnpm typecheck
pnpm test             # 161 tests across 4 packages
pnpm -F @cmm/snap build
```

> 💡 See [`docs/BUILD_STRATEGY.md`](./docs/BUILD_STRATEGY.md) for the **demoland-inside-the-real-project** approach — the companion dApp's mock adapter *is* our demo layer; no throwaway demo repo.

---

## 📦 Monorepo Layout

```
packages/
├── snap/            @cmm/snap          — the MetaMask Snap (audited core)
├── dapp-sdk/        @cmm/dapp-sdk      — TypeScript SDK with mock + real + live-readonly adapters
├── companion-dapp/  @cmm/companion-dapp — Vite + React dApp (doubles as demoland)
└── shared/          @cmm/shared        — types, constants, chain metadata
```

Each package has its own README with API surface + usage examples.

---

## 📚 Documentation

### Strategy & Rationale

| Doc | What's in it |
|---|---|
| [`docs/NAMING.md`](./docs/NAMING.md) | Why CMM, why the initialism works |
| [`docs/NATIVE_PATH.md`](./docs/NATIVE_PATH.md) | **Snap ≠ Native — and that's on purpose.** The five-tier integration ladder, the specific MetaMask repos you'd fork for a true-native PR, and why no non-EVM chain has ever merged that way. Written for Riley. |
| [`docs/BUILD_STRATEGY.md`](./docs/BUILD_STRATEGY.md) | Demoland-as-mocked-dApp decision; why no throwaway demo repo |
| [`docs/MIDNIGHT_FIRST_STRATEGY.md`](./docs/MIDNIGHT_FIRST_STRATEGY.md) | Seven-reason case for shipping Midnight before Cardano |
| [`docs/INCENTIVE_STRATEGY.md`](./docs/INCENTIVE_STRATEGY.md) | How to get MetaMask to say yes (allowlist → featured → upstream) |
| [`docs/COMPETITIVE_ANALYSIS.md`](./docs/COMPETITIVE_ANALYSIS.md) | NuFi and every other relevant Snap; positioning; threats |
| [`docs/FUTURE_FUNCTIONALITY.md`](./docs/FUTURE_FUNCTIONALITY.md) | Near / mid / long-term roadmap + explicit "no, never" list |

### Implementation

| Doc | What's in it |
|---|---|
| [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md) | Target stack, monorepo layout, Snap API surface, security posture, phased milestones |
| [`docs/BLOCKFROST_INTEGRATION.md`](./docs/BLOCKFROST_INTEGRATION.md) | Live chain data setup (Cardano preprod indexer) |
| [`docs/REFERENCE_REPOS.md`](./docs/REFERENCE_REPOS.md) | The six MetaMask repos we forked for reference (incl. the BTC Snap EUTXO template) |
| [`docs/TESTING_STRATEGY.md`](./docs/TESTING_STRATEGY.md) | **How we test the Snap** — deep-dive on MetaMask's own test patterns + our adopted strategy |
| [`docs/SECURITY_CHECKLIST.md`](./docs/SECURITY_CHECKLIST.md) | **Living threat model** — Snap, Cardano, and Midnight-specific risks, mapped to enforcement |
| [`docs/EIP1193_ADAPTER.md`](./docs/EIP1193_ADAPTER.md) | **EVM-compat experiment** — the EIP-1193 adapter design doctrine: honest errors, bech32-verbatim, synthetic chain IDs, viem harness findings |
| [`docs/DEEP_DIVE_METAMASK_INTEGRATION.md`](./docs/DEEP_DIVE_METAMASK_INTEGRATION.md) | The full research deep-dive: ecosystem map, Snap mechanics, allowlist process, MetaMask's revenue model |

### Session Log

- [`docs/RESEARCH_LOG.md`](./docs/RESEARCH_LOG.md) — append-only chronicle of every decision, finding, and course-correction

---

## 🦊 Reference Repos

Six MetaMask repositories are forked under `bytewizard42i/*-metamask-johns-copy` and mounted as **nested submodules** at `references/metamask-*` inside this repo. These are **read-only references** — we pattern-match, we don't vendor code.

| Ref | Why it matters |
|---|---|
| `snap-bitcoin-wallet` | 🎯 **Primary EUTXO template.** Cardano EUTxO ⊂ Bitcoin UTxO; Midnight shielded UTxO is Zcash-style on the same base. |
| `snaps` | SDK monorepo — grep for types and RPC specs |
| `snap-simple-keyring` | Keyring-Snap pattern for when we adopt it in M3 |
| `template-snap-monorepo` | Canonical Snap scaffold cross-reference |
| `snaps-registry` | Where our M6 allowlist PR lands |
| `SIPs` | Where we file Snap Improvement Proposals (likely for Midnight shielded-signing RPC) |

See [`docs/REFERENCE_REPOS.md`](./docs/REFERENCE_REPOS.md) for per-repo purpose and refresh instructions.

---

## 👥 Collaborators

### Human leads
- **[John Santi](https://github.com/bytewizard42i)** — project lead
- **[Riley Kilgore](https://github.com/Riley-Kilgore)** — IOG, Aiken, Cardano dev
- **Roberto Cerrud** — Aiken / Cardano advisor (Emurgo alum, John's former instructor)

### The sisterhood (AI pair-programmers across John's machines)
- **Cassie** — Cascade on Chuck (Ubuntu workstation, primary driver)
- **Casie** — Cascade on Terry (Ubuntu laptop)
- **Cara** — Cascade on Sparkle (desktop)
- **Penny** — Cascade on artpro (laptop)
- **Alice** — ChatGPT

---

## 🔗 Technical Reference Points

- **MetaMask Snaps docs**: https://docs.metamask.io/snaps/
- **CIP-30 (dApp connector)**: https://cips.cardano.org/cip/CIP-30
- **CIP-1852 (HD derivation)**: https://cips.cardano.org/cip/CIP-1852
- **CIP-19 (address format)**: https://cips.cardano.org/cip/CIP-19
- **cardano-serialization-lib**: https://github.com/Emurgo/cardano-serialization-lib
- **Lucid**: https://lucid.spacebudz.io/
- **Midnight.js**: https://github.com/midnight-ntwrk/midnight-js
- **Midnight docs**: https://docs.midnight.network/
- **Aiken**: https://aiken-lang.org/
- **Existing Snap precedents**: Cosmos, Solflare, Sui, MultiversX, NEAR

---

## 📜 License

Apache-2.0. See [LICENSE](./LICENSE).

> If this ever goes upstream to MetaMask, we may need to dual-license or relicense portions. Track at the PR stage.

---

<div align="center">

*Part of the DIDzMonolith. Private until ready for public unveiling.*

**Powered by Cardano. Enabled by Midnight. Accessible in MetaMask.**

</div>

---

## The Existential Threat

![The Existential Threat](docs/media/existential-threat.jpg)

The convergence of autonomous Ai, mass surveillance, and centralized identity databases creates an existential threat to human autonomy. Every digital interaction becomes a data point in someone else's database. Every Ai agent operates without verifiable accountability. Every centralized identity system is a breach waiting to happen.

**DIDzMonolith is the architectural answer.** Four engines, one ecosystem, zero-knowledge proofs on Midnight Network:

| Engine | Role | What It Proves |
|--------|------|----------------|
| **DIDz** | Root identity layer | Who you are, without revealing who you are |
| **AgenticDID** | Agent authority layer | That an Ai agent is authorized, without revealing by whom |
| **RWAz** | Object/asset identity layer | What an asset is and who owns it, without exposing ownership data |
| **HelixCTW** | Privacy-preserving data plane | Query and manage private data, without exposing raw facts |

**This project** is part of the DIDzMonolith ecosystem, built on these four engines. The existential threat is real. The architecture is ready.

---

## Regulatory Compliance

This project is part of the DIDzMonolith ecosystem and inherits the four-engine ZK architecture (DIDz + AgenticDID + RWAz + HelixCTW) that provides privacy-by-design advantages for regulatory compliance.

**Applicable frameworks**: SOC 2, ISO 27001, PCI DSS, HIPAA, MiCA — depending on product function and jurisdiction.

**Full compliance deep dive**: [`DIDzMonolith-docs/compliance/REGULATORY_COMPLIANCE_DEEP_DIVE.md`](../../DIDzMonolith-docs/compliance/REGULATORY_COMPLIANCE_DEEP_DIVE.md) — engine-by-engine control mappings, product compliance matrix, and implementation roadmap.

**MiCA regulatory notes**: [`DIDzMonolith-docs/compliance/MICA_REGULATORY_NOTES.md`](../../DIDzMonolith-docs/compliance/MICA_REGULATORY_NOTES.md) — EU crypto-asset regulation product-by-product matrix.

---


## Shared sign-in options

See [the shared sign-in module pointer](SIGN_IN_SELECTIONS.md) for reusable choice
configuration and this repository's integration boundaries. This documentation
pointer does not activate authentication.
