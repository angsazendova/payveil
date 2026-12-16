import { useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { type Address, isAddress } from 'viem';

import { SecretValue } from '../components/SecretValue';
import { Addr, Card, Stat } from '../components/ui';
import { useApp } from '../lib/app-context';
import { cusdt, payroll } from '../lib/contracts';
import { ZERO_ADDRESS, formatTime, parseUsdt } from '../lib/format';
import { network } from '../lib/network';
import { publicClient } from '../lib/wallet';

export function EmployeeView({ suggestedVerifier }: { suggestedVerifier?: Address }) {
  const { wallet, run, busy } = useApp();
  const me = wallet.address;
  const tx = { account: wallet.walletClient.account!, chain: network.chain };

  const data = useQuery({
    queryKey: ['employee', me],
    queryFn: async () => {
      const employer = await publicClient.readContract({ ...payroll, functionName: 'employerOf', args: [me] });
      const balance = await publicClient.readContract({ ...cusdt, functionName: 'confidentialBalanceOf', args: [me] });
      if (employer === ZERO_ADDRESS) return { employer, balance };
      const [info, org] = await Promise.all([
        publicClient.readContract({ ...payroll, functionName: 'employeeInfo', args: [employer, me] }),
        publicClient.readContract({ ...payroll, functionName: 'orgInfo', args: [employer] }),
      ]);
      return { employer, balance, info, orgName: org[0] };
    },
  });

  const [verifier, setVerifier] = useState('');
  const [threshold, setThreshold] = useState('3000');
  const [formError, setFormError] = useState<string | null>(null);

  if (data.isLoading) return <p className="muted">Loading…</p>;
  const d = data.data;

  if (!d || d.employer === ZERO_ADDRESS || !d.info) {
    return (
      <Card title="You're not on a payroll yet" subtitle="Share your address with your employer. They will add you with an encrypted salary.">
        <p className="mono big" data-testid="my-address">
          {me}
        </p>
        <Stat label="cUSDT balance">
          <SecretValue handle={d?.balance} contract={cusdt.address} testId="employee-balance" emptyLabel="0.00 cUSDT" />
        </Stat>
      </Card>
    );
  }

  const [, salary, lastPayment, lastPaidAt] = d.info;

  function submit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    try {
      if (!isAddress(verifier)) throw new Error('Enter a valid verifier address');
      const raw = parseUsdt(threshold);
      void run(`Prove salary ≥ ${threshold} USDT`, async () =>
        wallet.walletClient.writeContract({ ...payroll, ...tx, functionName: 'attestIncome', args: [verifier as Address, raw] }),
      );
    } catch (err) {
      setFormError((err as Error).message);
    }
  }

  return (
    <div className="grid">
      <Card title={`Employed at ${d.orgName}`} subtitle={<>Employer <Addr value={d.employer} /></>}>
        <div className="stats">
          <Stat label="My salary (encrypted)">
            <SecretValue handle={salary} contract={payroll.address} testId="my-salary" />
          </Stat>
          <Stat label="Last payment (encrypted)">
            <SecretValue handle={lastPayment} contract={payroll.address} testId="my-payment" />
          </Stat>
          <Stat label="Paid at">
            <span className="muted">{formatTime(BigInt(lastPaidAt))}</span>
          </Stat>
          <Stat label="My cUSDT balance">
            <SecretValue handle={d.balance} contract={cusdt.address} testId="employee-balance" emptyLabel="0.00 cUSDT" />
          </Stat>
        </div>
      </Card>

      <Card
        title="Prove income without revealing it"
        subtitle="The contract computes salary ≥ threshold under FHE. The verifier can decrypt only the yes/no answer — never your salary."
      >
        <form className="row" onSubmit={submit}>
          <input value={verifier} onChange={(e) => setVerifier(e.target.value)} placeholder="0x verifier (landlord, lender…)" data-testid="verifier-address" />
          <input value={threshold} onChange={(e) => setThreshold(e.target.value)} className="narrow" data-testid="threshold" aria-label="Threshold" />
          <button className="primary" disabled={!!busy} data-testid="attest">
            Create proof
          </button>
        </form>
        {suggestedVerifier && verifier !== suggestedVerifier && (
          <button className="link" onClick={() => setVerifier(suggestedVerifier)} data-testid="use-demo-verifier">
            Use demo Verifier wallet ({suggestedVerifier.slice(0, 8)}…)
          </button>
        )}
        {formError && <p className="error">{formError}</p>}
      </Card>
    </div>
  );
}
