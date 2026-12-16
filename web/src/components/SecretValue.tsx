import { useZamaSDK } from '@zama-fhe/react-sdk';
import { useState } from 'react';
import type { Address, Hex } from 'viem';

import { errorMessage } from '../lib/app-context';
import { formatUsdt, isZeroHandle } from '../lib/format';

type Props = {
  handle?: Hex;
  contract: Address;
  kind?: 'usdt' | 'bool';
  testId?: string;
  emptyLabel?: string;
};

export function SecretValue({ handle, contract, kind = 'usdt', testId, emptyLabel = '—' }: Props) {
  const sdk = useZamaSDK();
  const [state, setState] = useState<{ handle?: Hex; value?: string; error?: string; loading?: boolean }>({});
  const current = state.handle === handle ? state : {};

  if (isZeroHandle(handle)) {
    return (
      <span className="secret empty" data-testid={testId}>
        {emptyLabel}
      </span>
    );
  }

  async function reveal() {
    setState({ handle, loading: true });
    try {
      const result = await sdk.decryption.decryptValues([{ encryptedValue: handle!, contractAddress: contract }]);
      const clear = result[handle!];
      const value =
        kind === 'bool' ? (clear === true || clear === 1n ? 'true' : 'false') : `${formatUsdt(BigInt(clear as bigint))} cUSDT`;
      setState({ handle, value });
    } catch (e) {
      const msg = errorMessage(e);
      setState({ handle, error: /not.*(allowed|authori|entitled)|acl|permission/i.test(msg) ? 'No ACL access' : msg });
    }
  }

  if (current.value !== undefined) {
    const label = kind === 'bool' ? (current.value === 'true' ? '✓ Meets threshold' : '✗ Below threshold') : current.value;
    return (
      <span className={`secret revealed ${kind === 'bool' ? current.value : ''}`} data-testid={testId} data-value={current.value}>
        {label}
      </span>
    );
  }

  return (
    <span className="secret" data-testid={testId}>
      <span className="cipher" title={handle}>
        🔒 {handle!.slice(0, 10)}…
      </span>
      <button className="link" onClick={reveal} disabled={current.loading} data-testid={testId ? `${testId}-reveal` : undefined}>
        {current.loading ? 'Decrypting…' : 'Decrypt'}
      </button>
      {current.error && (
        <span className="error-inline" data-testid={testId ? `${testId}-error` : undefined}>
          {current.error}
        </span>
      )}
    </span>
  );
}
