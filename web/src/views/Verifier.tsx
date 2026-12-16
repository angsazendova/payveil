import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { type Address, isAddress } from 'viem';

import { SecretValue } from '../components/SecretValue';
import { Addr, Card, Stat } from '../components/ui';
import { useApp } from '../lib/app-context';
import { payroll } from '../lib/contracts';
import { formatTime, formatUsdt } from '../lib/format';
import { publicClient } from '../lib/wallet';

export function VerifierView({ suggestedEmployer }: { suggestedEmployer?: Address }) {
  const { wallet } = useApp();
  const me = wallet.address.toLowerCase();

  const attestations = useQuery({
    queryKey: ['attestations', me],
    queryFn: async () => {
      const count = await publicClient.readContract({ ...payroll, functionName: 'attestationCount' });
      const all = await Promise.all(
        Array.from({ length: Number(count) }, (_, i) =>
          publicClient.readContract({ ...payroll, functionName: 'attestation', args: [BigInt(i)] }).then((a) => ({ id: i, ...a })),
        ),
      );
      return all.filter((a) => a.verifier.toLowerCase() === me).reverse();
    },
  });

  const [employer, setEmployer] = useState('');
  const audited = useQuery({
    queryKey: ['audit', employer, me],
    enabled: isAddress(employer),
    queryFn: async () => {
      const [org, allowed] = await Promise.all([
        publicClient.readContract({ ...payroll, functionName: 'orgInfo', args: [employer as Address] }),
        publicClient.readContract({ ...payroll, functionName: 'isAuditor', args: [employer as Address, wallet.address] }),
      ]);
      return { org, allowed };
    },
  });

  return (
    <div className="grid">
      <Card title="Income proofs shared with me" subtitle="Each proof is an encrypted boolean. You learn yes/no for the threshold — nothing else.">
        {attestations.data?.length ? (
          <table data-testid="attestation-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Employee</th>
                <th>Employer</th>
                <th>Threshold</th>
                <th>Created</th>
                <th>Result</th>
              </tr>
            </thead>
            <tbody>
              {attestations.data.map((a) => (
                <tr key={a.id}>
                  <td>{a.id}</td>
                  <td>
                    <Addr value={a.employee} />
                  </td>
                  <td>
                    <Addr value={a.employer} />
                  </td>
                  <td>≥ {formatUsdt(a.threshold)} USDT</td>
                  <td className="muted">{formatTime(BigInt(a.createdAt))}</td>
                  <td>
                    <SecretValue handle={a.meetsThreshold} contract={payroll.address} kind="bool" testId={`attestation-${a.id}`} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="muted">No proofs shared with this wallet yet.</p>
        )}
      </Card>

      <Card title="Audit an organization" subtitle="If the employer granted you auditor access, decrypt payroll totals. Individual salaries stay sealed.">
        <div className="row">
          <input value={employer} onChange={(e) => setEmployer(e.target.value.trim())} placeholder="0x employer address" data-testid="audit-employer" />
          {suggestedEmployer && employer !== suggestedEmployer && (
            <button className="link" onClick={() => setEmployer(suggestedEmployer)} data-testid="use-demo-employer">
              Use demo Employer
            </button>
          )}
        </div>
        {audited.data &&
          (audited.data.org[1] ? (
            <>
              <p>
                <strong>{audited.data.org[0]}</strong> · {String(audited.data.org[2])} employees · {String(audited.data.org[3])} runs ·{' '}
                <span className={audited.data.allowed ? 'ok' : 'warn'} data-testid="auditor-status">
                  {audited.data.allowed ? 'You are an auditor' : 'Not an auditor'}
                </span>{' '}
                · <Addr value={employer} />
              </p>
              <div className="stats">
                <Stat label="Monthly payroll">
                  <SecretValue handle={audited.data.org[4]} contract={payroll.address} testId="audit-monthly" />
                </Stat>
                <Stat label="Total paid">
                  <SecretValue handle={audited.data.org[5]} contract={payroll.address} testId="audit-paid" emptyLabel="0.00 cUSDT" />
                </Stat>
              </div>
            </>
          ) : (
            <p className="muted">No organization at that address.</p>
          ))}
      </Card>
    </div>
  );
}
