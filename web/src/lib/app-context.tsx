import { useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import type { Hash } from 'viem';

import { type ConnectedWallet, publicClient } from './wallet';

export type TxEntry = { id: number; label: string; status: 'pending' | 'success' | 'error'; hash?: Hash; error?: string };

type Ctx = {
  wallet: ConnectedWallet;
  txs: TxEntry[];
  busy: string | null;
  run: (label: string, fn: () => Promise<Hash | Hash[] | void>) => Promise<boolean>;
};

const AppContext = createContext<Ctx | null>(null);

export function errorMessage(e: unknown): string {
  const parts: string[] = [];
  let cur = e as { shortMessage?: string; message?: string; reason?: string; cause?: unknown } | undefined;
  for (let depth = 0; cur && depth < 4; depth++) {
    const msg = cur.reason ?? cur.shortMessage ?? cur.message;
    if (msg && !parts.includes(msg.split('\n')[0])) parts.push(msg.split('\n')[0]);
    cur = cur.cause as typeof cur;
  }
  return (parts.join(': ') || String(e)).slice(0, 260);
}

let nextId = 1;

export function AppProvider({ wallet, children }: { wallet: ConnectedWallet; children: ReactNode }) {
  const [txs, setTxs] = useState<TxEntry[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const queryClient = useQueryClient();

  const run = useCallback<Ctx['run']>(
    async (label, fn) => {
      const id = nextId++;
      setBusy(label);
      setTxs((t) => [{ id, label, status: 'pending' as const }, ...t].slice(0, 8));
      try {
        const out = await fn();
        const hashes = out ? (Array.isArray(out) ? out : [out]) : [];
        for (const hash of hashes) {
          setTxs((t) => t.map((x) => (x.id === id ? { ...x, hash } : x)));
          const receipt = await publicClient.waitForTransactionReceipt({ hash });
          if (receipt.status !== 'success') throw new Error(`Transaction reverted: ${hash}`);
        }
        setTxs((t) => t.map((x) => (x.id === id ? { ...x, status: 'success' } : x)));
        await queryClient.invalidateQueries();
        return true;
      } catch (e) {
        setTxs((t) => t.map((x) => (x.id === id ? { ...x, status: 'error', error: errorMessage(e) } : x)));
        return false;
      } finally {
        setBusy(null);
      }
    },
    [queryClient],
  );

  return <AppContext.Provider value={{ wallet, txs, busy, run }}>{children}</AppContext.Provider>;
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp outside AppProvider');
  return ctx;
}
