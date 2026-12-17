/**
 * EIP-1193 / EIP-1474 standard provider errors.
 *
 * EVM tooling branches on these numeric codes, exactly the way our own
 * dApp branches on `CMM_*` string codes from the Snap. We implement the
 * standard faithfully so stock tooling (wagmi, viem) degrades gracefully:
 *
 *   4001  user rejected the request        (EIP-1193)
 *   4100  requested method/account not authorized (EIP-1193)
 *   4200  unsupported method               (EIP-1193) ← our workhorse
 *   4900  disconnected from chain          (EIP-1193)
 *  -32601 method not found                 (JSON-RPC, EIP-1474)
 *  -32602 invalid params                   (JSON-RPC, EIP-1474)
 *  -32603 internal error                   (JSON-RPC, EIP-1474)
 */
export class ProviderRpcError extends Error {
  public readonly code: number;
  public readonly data?: unknown;

  constructor(code: number, message: string, data?: unknown) {
    super(message);
    this.name = 'ProviderRpcError';
    this.code = code;
    this.data = data;
  }
}

/** 4001 — the user said no in a confirmation dialog. */
export function userRejected(message: string): ProviderRpcError {
  return new ProviderRpcError(4001, message);
}

/** 4100 — the dApp hasn't been granted access to these accounts yet. */
export function unauthorized(message: string): ProviderRpcError {
  return new ProviderRpcError(4100, message);
}

/**
 * 4200 — this method has no honest translation on Cardano/Midnight.
 *
 * This is the centerpiece of the adapter's "honest errors" doctrine
 * (docs/EIP1193_ADAPTER.md §1): every unsupported method carries a
 * message explaining WHY there's no translation and, where one exists,
 * what milestone or alternative the caller should look at.
 */
export function unsupportedMethod(method: string, why: string): ProviderRpcError {
  return new ProviderRpcError(
    4200,
    `CMM: "${method}" is not supported — ${why}`,
    { method },
  );
}

/** -32601 — the method name is not even recognized (typo, unknown RPC). */
export function methodNotFound(method: string): ProviderRpcError {
  return new ProviderRpcError(-32601, `CMM: unknown method "${method}"`, { method });
}

/** -32602 — params were present but malformed. */
export function invalidParams(method: string, detail: string): ProviderRpcError {
  return new ProviderRpcError(-32602, `CMM: invalid params for "${method}": ${detail}`, {
    method,
  });
}
