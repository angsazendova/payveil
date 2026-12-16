import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { ZamaProvider } from '@zama-fhe/react-sdk';
import { createConfig } from '@zama-fhe/sdk/viem';
import { useEffect, useMemo, useState } from 'react';
import { formatEther } from 'viem';

import { Addr, TxLink } from './components/ui';
import { AppProvider, errorMessage, useApp } from './lib/app-context';
import { network } from './lib/network';
import {
  type ConnectedWallet,
  DEMO_ROLES,
  type DemoRole,
  type WalletChoice,
  connect,
  demoAddresses,
  fundDemoWalletsLocally,
  publicClient,
} from './lib/wallet';
import { EmployeeView } from './views/Employee';
import { EmployerView } from './views/Employer';
import { HowItWorks } from './views/HowItWorks';
import { VerifierView } from './views/Verifier';

const queryClient = new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: false, retry: 1 } } });

type Tab = 'Employer' | 'Employee' | 'Verifier' | 'How it works';
const TABS: Tab[] = ['Employer', 'Employee', 'Verifier', 'How it works'];

export default function App() {
  const [choice, setChoice] = useState<WalletChoice>({ kind: 'demo', role: 'Employer' });
  const [wallet, setWallet] = useState<ConnectedWallet | null>(null);
  const [error, setError] = useState<string | null>(null);
  const demos = useMemo(() => demoAddresses(), []);

  useEffect(() => {
    void fundDemoWalletsLocally().catch((e) => setError(errorMessage(e)));
  }, []);

  const pick = (next: WalletChoice) => {
    setError(null);
    setChoice(next);
  };

  useEffect(() => {
    let cancelled = false;
    connect(choice)
      .then((w) => !cancelled && setWallet(w))
      .catch((e) => {
        if (cancelled) return;
        setError(errorMessage(e));
        setChoice({ kind: 'demo', role: 'Employer' });
      });
    return () => {
      cancelled = true;
    };
  }, [choice]);

  useEffect(() => {
    const ethereum = wallet?.ethereum;
    if (!ethereum) return;
    const reconnect = () => setChoice((c) => ({ ...c }));
    ethereum.on('accountsChanged', reconnect);
    ethereum.on('chainChanged', reconnect);
    return () => {
      ethereum.removeListener('accountsChanged', reconnect);
      ethereum.removeListener('chainChanged', reconnect);
    };
  }, [wallet]);

  const zamaConfig = useMemo(() => {
    if (!wallet) return null;
    return createConfig({
      chains: [network.fheChain],
      publicClient,
      walletClient: wallet.walletClient,
      ethereum: wallet.ethereum,
      relayers: { [network.fheChain.id]: network.relayer },
      // Static hosts such as GitHub Pages cannot send COOP/COEP headers.
      runtime: { singleThread: !globalThis.crossOriginIsolated },
    });
  }, [wallet]);

  return (
    <QueryClientProvider client={queryClient}>
      <div className="app">
        <header className="topbar">
          <div className="brand">
            <span className="logo">◈</span>
            <div>
              <h1>PayVeil</h1>
              <p className="muted">Confidential payroll on BNB Chain · Zama FHEVM</p>
            </div>
          </div>
          <div className="wallet-picker" data-testid="wallet-picker">
            <span className="net" data-testid="network">
              {network.label}
            </span>
            <div className="seg">
              {DEMO_ROLES.map((role: DemoRole) => (
                <button
                  key={role}
                  className={choice.kind === 'demo' && choice.role === role ? 'active' : ''}
                  onClick={() => pick({ kind: 'demo', role })}
                  data-testid={`wallet-${role}`}
                  title={demos[role]}
                >
                  {role}
                </button>
              ))}
              <button className={choice.kind === 'injected' ? 'active' : ''} onClick={() => pick({ kind: 'injected' })} data-testid="wallet-injected">
                Browser wallet
              </button>
            </div>
          </div>
        </header>
        {error && (
          <p className="error banner" role="alert">
            {error}
          </p>
        )}
        {wallet && zamaConfig ? (
          <ZamaProvider key={wallet.address} config={zamaConfig}>
            <AppProvider wallet={wallet}>
              <Main key={wallet.address} demos={demos} />
            </AppProvider>
          </ZamaProvider>
        ) : (
          <p className="muted center">Connecting wallet…</p>
        )}
        <footer className="foot muted">
          Testnet demo. Demo wallets are throwaway keys kept in this browser's localStorage — never use them for real funds.
        </footer>
      </div>
    </QueryClientProvider>
  );
}

function Main({ demos }: { demos: Record<DemoRole, `0x${string}`> }) {
  const { wallet, txs } = useApp();
  const defaultTab: Tab = wallet.choice.kind === 'demo' ? wallet.choice.role : 'Employer';
  const [tab, setTab] = useState<Tab>(defaultTab);

  const gas = useQuery({
    queryKey: ['gas', wallet.address],
    queryFn: () => publicClient.getBalance({ address: wallet.address }),
    refetchInterval: 15_000,
  });

  return (
    <main>
      <div className="whoami">
        <span>
          Signed in as <strong>{wallet.choice.kind === 'demo' ? `demo ${wallet.choice.role}` : 'browser wallet'}</strong>{' '}
          <Addr value={wallet.address} size={6} />
        </span>
        <span className={gas.data === 0n ? 'warn' : 'muted'} data-testid="gas-balance">
          {gas.data === undefined ? '…' : `${Number(formatEther(gas.data)).toFixed(4)} ${network.chain.nativeCurrency.symbol}`}
          {gas.data === 0n && !network.isLocal && (
            <>
              {' — '}
              <a href="https://www.bnbchain.org/en/testnet-faucet" target="_blank" rel="noreferrer">
                get free testnet BNB
              </a>{' '}
              for this address to transact
            </>
          )}
        </span>
      </div>
      <nav className="tabs">
        {TABS.map((t) => (
          <button key={t} className={tab === t ? 'active' : ''} onClick={() => setTab(t)} data-testid={`tab-${t}`}>
            {t}
          </button>
        ))}
      </nav>
      <div className="layout">
        <div className="content">
          {tab === 'Employer' && <EmployerView suggestedEmployee={demos.Employee} suggestedAuditor={demos.Verifier} />}
          {tab === 'Employee' && <EmployeeView suggestedVerifier={demos.Verifier} />}
          {tab === 'Verifier' && <VerifierView suggestedEmployer={demos.Employer} />}
          {tab === 'How it works' && <HowItWorks />}
        </div>
        <aside className="activity" data-testid="activity">
          <h4>Activity</h4>
          {txs.length === 0 && <p className="muted">Transactions appear here.</p>}
          {txs.map((t) => (
            <div key={t.id} className={`tx ${t.status}`} data-testid="tx" data-status={t.status}>
              <span className="dot" />
              <div>
                <div>{t.label}</div>
                {t.hash && <TxLink hash={t.hash} />}
                {t.error && <div className="error-inline">{t.error}</div>}
              </div>
            </div>
          ))}
        </aside>
      </div>
    </main>
  );
}
