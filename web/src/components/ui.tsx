import type { ReactNode } from 'react';

import { explorerAddress, explorerTx } from '../lib/network';
import { short } from '../lib/format';

export function Card({ title, subtitle, children, actions }: { title: string; subtitle?: ReactNode; children: ReactNode; actions?: ReactNode }) {
  return (
    <section className="card">
      <header className="card-head">
        <div>
          <h3>{title}</h3>
          {subtitle && <p className="muted">{subtitle}</p>}
        </div>
        {actions}
      </header>
      {children}
    </section>
  );
}

export function Addr({ value, size = 4 }: { value?: string; size?: number }) {
  if (!value) return null;
  const href = explorerAddress(value);
  return href ? (
    <a className="mono" href={href} target="_blank" rel="noreferrer" title={value}>
      {short(value, size)}
    </a>
  ) : (
    <span className="mono" title={value}>
      {short(value, size)}
    </span>
  );
}

export function TxLink({ hash }: { hash: string }) {
  const href = explorerTx(hash);
  return href ? (
    <a className="mono" href={href} target="_blank" rel="noreferrer">
      {short(hash, 6)}
    </a>
  ) : (
    <span className="mono">{short(hash, 6)}</span>
  );
}

export function Stat({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="stat">
      <span className="stat-label">{label}</span>
      <span className="stat-value">{children}</span>
    </div>
  );
}
