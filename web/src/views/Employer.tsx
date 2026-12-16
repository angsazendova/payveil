import { useZamaSDK } from '@zama-fhe/react-sdk';
import { useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { type Address, type Hex, isAddress } from 'viem';

import { SecretValue } from '../components/SecretValue';
import { Addr, Card, Stat } from '../components/ui';
import { useApp } from '../lib/app-context';
import { cusdt, payroll, usdt } from '../lib/contracts';
import { formatTime, formatUsdt, parseUsdt } from '../lib/format';
import { network } from '../lib/network';
import { publicClient } from '../lib/wallet';

const OPERATOR_TTL = 30 * 24 * 60 * 60;

export function EmployerView({ suggestedEmployee, suggestedAuditor }: { suggestedEmployee?: Address; suggestedAuditor?: Address }) {
  const { wallet, run, busy } = useApp();
  const sdk = useZamaSDK();
  const me = wallet.address;
  const write = wallet.walletClient;

  const org = useQuery({
    queryKey: ['org', me],
    queryFn: () => publicClient.readContract({ ...payroll, functionName: 'orgInfo', args: [me] }),
  });
  const staff = useQuery({
    queryKey: ['staff', me],
    queryFn: async () => {
      const list = await publicClient.readContract({ ...payroll, functionName: 'staffOf', args: [me] });
      return Promise.all(
        list.map(async (employee) => {
          const [active, salary, lastPayment, lastPaidAt] = await publicClient.readContract({
            ...payroll,
            functionName: 'employeeInfo',
            args: [me, employee],
          });
          return { employee, active, salary, lastPayment, lastPaidAt };
        }),
      );
    },
  });
  const treasury = useQuery({
    queryKey: ['treasury', me],
    queryFn: async () => {
      const [publicBalance, confidentialBalance, operator, auditors] = await Promise.all([
        publicClient.readContract({ ...usdt, functionName: 'balanceOf', args: [me] }),
        publicClient.readContract({ ...cusdt, functionName: 'confidentialBalanceOf', args: [me] }),
        publicClient.readContract({ ...cusdt, functionName: 'isOperator', args: [me, payroll.address] }),
        publicClient.readContract({ ...payroll, functionName: 'auditorsOf', args: [me] }),
      ]);
      return { publicBalance, confidentialBalance, operator, auditors };
    },
  });

  const [orgName, setOrgName] = useState('Acme Labs');
  const [employee, setEmployee] = useState<string>('');
  const [salary, setSalary] = useState('4200');
  const [shieldAmount, setShieldAmount] = useState('10000');
  const [auditor, setAuditor] = useState<string>('');
  const [formError, setFormError] = useState<string | null>(null);

  const tx = { account: wallet.walletClient.account!, chain: network.chain };

  async function encryptSalary(value: bigint) {
    const { encryptedValues, inputProof } = await sdk.encrypt({
      values: [{ value, type: 'euint64' }],
      contractAddress: payroll.address,
      userAddress: me,
    });
    return { handle: encryptedValues[0] as Hex, proof: inputProof as Hex };
  }

  function guard(fn: () => void) {
    return (e: FormEvent) => {
      e.preventDefault();
      setFormError(null);
      try {
        fn();
      } catch (err) {
        setFormError((err as Error).message);
      }
    };
  }

  if (org.isLoading) return <p className="muted">Loading organization…</p>;
  const [name, exists, headcount, runs, monthlyTotal, totalPaid] = org.data ?? ['', false, 0n, 0n, undefined, undefined];

  if (!exists) {
    return (
      <Card title="Create your organization" subtitle="One payroll per employer wallet. The name and headcount are public; every salary is encrypted.">
        <form
          className="row"
          onSubmit={guard(() => {
            if (!orgName.trim()) throw new Error('Name your organization');
            void run('Create organization', async () => write.writeContract({ ...payroll, ...tx, functionName: 'createOrg', args: [orgName.trim()] }));
          })}
        >
          <input value={orgName} onChange={(e) => setOrgName(e.target.value)} placeholder="Organization name" data-testid="org-name" />
          <button className="primary" disabled={!!busy} data-testid="create-org">
            Create organization
          </button>
        </form>
        {formError && <p className="error">{formError}</p>}
      </Card>
    );
  }

  const t = treasury.data;
  return (
    <div className="grid">
      <Card title={name} subtitle="Organization overview" actions={<span className="pill">{String(headcount)} employees</span>}>
        <div className="stats">
          <Stat label="Monthly payroll (encrypted)">
            <SecretValue handle={monthlyTotal} contract={payroll.address} testId="monthly-total" />
          </Stat>
          <Stat label="Total paid (encrypted)">
            <SecretValue handle={totalPaid} contract={payroll.address} testId="total-paid" emptyLabel="0.00 cUSDT" />
          </Stat>
          <Stat label="Payroll runs">
            <span data-testid="runs">{String(runs)}</span>
          </Stat>
        </div>
      </Card>

      <Card title="Treasury" subtitle="Shield public test USDT into confidential cUSDT (ERC-7984). After shielding, your balance is a ciphertext.">
        <div className="stats">
          <Stat label="Public USDT">
            <span data-testid="usdt-balance">{t ? formatUsdt(t.publicBalance) : '…'}</span>
          </Stat>
          <Stat label="Confidential cUSDT">
            <SecretValue handle={t?.confidentialBalance} contract={cusdt.address} testId="cusdt-balance" emptyLabel="0.00 cUSDT" />
          </Stat>
          <Stat label="Payroll operator">
            <span className={t?.operator ? 'ok' : 'warn'} data-testid="operator-status">
              {t?.operator ? 'Authorized' : 'Not authorized'}
            </span>
          </Stat>
        </div>
        <div className="actions">
          <button
            disabled={!!busy}
            data-testid="faucet"
            onClick={() => run('Claim 10,000 test USDT', async () => write.writeContract({ ...usdt, ...tx, functionName: 'faucet' }))}
          >
            Get 10,000 test USDT
          </button>
          <form
            className="row compact"
            onSubmit={guard(() => {
              const amount = parseUsdt(shieldAmount);
              void run(`Shield ${shieldAmount} USDT`, async () => {
                const approve = await write.writeContract({ ...usdt, ...tx, functionName: 'approve', args: [cusdt.address, amount] });
                await publicClient.waitForTransactionReceipt({ hash: approve });
                return write.writeContract({ ...cusdt, ...tx, functionName: 'wrap', args: [me, amount] });
              });
            })}
          >
            <input value={shieldAmount} onChange={(e) => setShieldAmount(e.target.value)} data-testid="shield-amount" aria-label="Amount to shield" />
            <button disabled={!!busy} data-testid="shield">
              Shield → cUSDT
            </button>
          </form>
          {!t?.operator && (
            <button
              disabled={!!busy}
              data-testid="authorize"
              onClick={() =>
                run('Authorize payroll contract (30 days)', async () => {
                  const until = Math.floor(Date.now() / 1000) + OPERATOR_TTL;
                  return write.writeContract({ ...cusdt, ...tx, functionName: 'setOperator', args: [payroll.address, until] });
                })
              }
            >
              Authorize payroll
            </button>
          )}
        </div>
      </Card>

      <Card title="Add employee" subtitle="The salary is encrypted in your browser before it leaves the page. Only you and the employee can decrypt it.">
        <form
          className="row"
          onSubmit={guard(() => {
            if (!isAddress(employee)) throw new Error('Enter a valid employee address');
            const value = parseUsdt(salary);
            void run(`Add employee (${salary} USDT/month, encrypted)`, async () => {
              const { handle, proof } = await encryptSalary(value);
              return write.writeContract({ ...payroll, ...tx, functionName: 'addEmployee', args: [employee as Address, handle, proof] });
            });
          })}
        >
          <input value={employee} onChange={(e) => setEmployee(e.target.value)} placeholder="0x employee address" data-testid="employee-address" />
          <input value={salary} onChange={(e) => setSalary(e.target.value)} placeholder="Monthly salary" className="narrow" data-testid="employee-salary" />
          <button className="primary" disabled={!!busy} data-testid="add-employee">
            Encrypt & add
          </button>
        </form>
        {suggestedEmployee && employee !== suggestedEmployee && (
          <button className="link" onClick={() => setEmployee(suggestedEmployee)} data-testid="use-demo-employee">
            Use demo Employee wallet ({suggestedEmployee.slice(0, 8)}…)
          </button>
        )}
        {formError && <p className="error">{formError}</p>}
      </Card>

      <Card
        title="Staff"
        subtitle="What everyone else sees on-chain: addresses and ciphertext handles."
        actions={
          <button
            className="primary"
            disabled={!!busy || !staff.data?.length}
            data-testid="run-payroll"
            onClick={() => run('Run payroll (confidential transfers)', async () => write.writeContract({ ...payroll, ...tx, functionName: 'runPayroll' }))}
          >
            Run payroll
          </button>
        }
      >
        {staff.data?.length ? (
          <table data-testid="staff-table">
            <thead>
              <tr>
                <th>Employee</th>
                <th>Salary</th>
                <th>Last payment</th>
                <th>Paid at</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {staff.data.map((s) => (
                <tr key={s.employee}>
                  <td>
                    <Addr value={s.employee} />
                  </td>
                  <td>
                    <SecretValue handle={s.salary} contract={payroll.address} testId={`salary-${s.employee.toLowerCase()}`} />
                  </td>
                  <td>
                    <SecretValue handle={s.lastPayment} contract={payroll.address} testId={`payment-${s.employee.toLowerCase()}`} />
                  </td>
                  <td className="muted">{formatTime(BigInt(s.lastPaidAt))}</td>
                  <td>
                    <button
                      className="link danger"
                      disabled={!!busy}
                      onClick={() => run('Remove employee', async () => write.writeContract({ ...payroll, ...tx, functionName: 'removeEmployee', args: [s.employee] }))}
                    >
                      Remove
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="muted">No employees yet.</p>
        )}
      </Card>

      <Card title="Auditors" subtitle="Auditors can decrypt aggregate totals — never an individual salary.">
        <form
          className="row"
          onSubmit={guard(() => {
            if (!isAddress(auditor)) throw new Error('Enter a valid auditor address');
            void run('Grant auditor access', async () => write.writeContract({ ...payroll, ...tx, functionName: 'grantAuditor', args: [auditor as Address] }));
          })}
        >
          <input value={auditor} onChange={(e) => setAuditor(e.target.value)} placeholder="0x auditor address" data-testid="auditor-address" />
          <button disabled={!!busy} data-testid="grant-auditor">
            Grant access
          </button>
        </form>
        {suggestedAuditor && auditor !== suggestedAuditor && (
          <button className="link" onClick={() => setAuditor(suggestedAuditor)} data-testid="use-demo-auditor">
            Use demo Verifier wallet ({suggestedAuditor.slice(0, 8)}…)
          </button>
        )}
        {t?.auditors.length ? (
          <ul className="list" data-testid="auditor-list">
            {t.auditors.map((a) => (
              <li key={a}>
                <Addr value={a} size={6} />
              </li>
            ))}
          </ul>
        ) : null}
      </Card>
    </div>
  );
}
