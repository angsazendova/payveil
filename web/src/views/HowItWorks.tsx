import { Addr, Card, TxLink } from '../components/ui';
import { network } from '../lib/network';

const rows = [
  ['Organization name, headcount, payroll run count', 'Public', 'Everyone'],
  ['Employee addresses', 'Public', 'Everyone'],
  ['Individual salary', 'Encrypted (euint64)', 'Employer + that employee'],
  ['Each payroll payment', 'Encrypted (euint64)', 'Employer + that employee'],
  ['cUSDT balances (ERC-7984)', 'Encrypted (euint64)', 'Balance owner'],
  ['Monthly payroll total, total paid', 'Encrypted (euint64)', 'Employer + granted auditors'],
  ['Income proof "salary ≥ X"', 'Encrypted (ebool)', 'Employee + chosen verifier'],
];

export function HowItWorks() {
  return (
    <div className="grid">
      <Card title="What stays encrypted, and who can decrypt it" subtitle="Enforced on-chain by the Zama FHEVM access-control list (ACL), not by this website.">
        <table>
          <thead>
            <tr>
              <th>Data</th>
              <th>On-chain form</th>
              <th>Who can decrypt</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([a, b, c]) => (
              <tr key={a}>
                <td>{a}</td>
                <td>{b.startsWith('Public') ? <span className="pill public">{b}</span> : <span className="pill sealed">{b}</span>}</td>
                <td>{c}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      <Card title="Flow">
        <ol className="flow">
          <li>The employer shields public USDT into cUSDT, an ERC-7984 confidential token.</li>
          <li>Salaries are encrypted in the browser with the Zama SDK and stored as FHE ciphertext handles.</li>
          <li>The employer authorizes the payroll contract as a time-limited ERC-7984 operator.</li>
          <li>Run payroll: the contract moves each encrypted salary with confidentialTransferFrom. If the treasury is short, the transfer moves 0 instead of reverting, so balances never leak.</li>
          <li>Employees decrypt their pay; auditors decrypt only the totals; verifiers decrypt only a yes/no income proof.</li>
        </ol>
      </Card>
      <Card title="Contracts" subtitle={network.label}>
        <ul className="list">
          {Object.entries(network.contracts).map(([name, address]) => (
            <li key={name}>
              <span>{name}</span> <Addr value={address} size={8} />
              {network.transactions[name] && (
                <span className="muted">
                  {' '}
                  · deploy tx <TxLink hash={network.transactions[name]} />
                </span>
              )}
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
