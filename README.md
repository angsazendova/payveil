# PayVeil: confidential payroll on BNB Chain

PayVeil is a payroll app where salaries stay encrypted from start to finish. An employer pays staff in **cUSDT**, a confidential ERC-7984 token, on **BNB Smart Chain testnet**. Zama's **FHEVM** handles the encrypted math: the contract adds up salaries, checks balances and moves tokens without ever seeing an amount in plaintext.

Each person decrypts only what they are allowed to see:

- **Employees** see their own salary and payslips.
- **Auditors** see the company's totals, never a single salary.
- **Lenders and landlords** get a yes/no answer to "earns at least X", never the actual salary.

Built for the BNB Privacy Hackathon, Zama track "Confidential Onchain Finance".

## Why

Onchain payroll today makes every salary public. Anyone can open a block explorer and see who earns what, which no company or employee accepts. PayVeil keeps the useful parts of onchain payroll (instant settlement, a programmable treasury, a public audit trail) and hides the amounts.

## What stays encrypted, and who can decrypt it

| Data | Onchain form | Who can decrypt |
| --- | --- | --- |
| Company name, employee addresses, payroll run count | public | everyone |
| Each employee's salary | `euint64` | the employer and that employee |
| Each payment | `euint64` | the employer and that employee |
| cUSDT balances | ERC-7984 `euint64` | the account owner (plus any ERC-7984 operator the owner approves) |
| Monthly payroll total, total paid to date | `euint64` | the employer and auditors the employer adds |
| Income attestation "salary ≥ threshold" | `ebool` | the employee and the verifier they chose |

Access is enforced by the FHEVM ACL (`FHE.allow`, `FHE.allowThis`, `FHE.allowTransient`). Decryption runs through the Zama relayer and KMS with a signed user permit, so nobody can read a handle they were not granted. That includes the PayVeil contract owner, because there is no admin key.

## How it works

1. **Shield.** The employer takes test USDT from the faucet and wraps it 1:1 into cUSDT (`ConfidentialUSDT`, an OpenZeppelin `ERC7984ERC20Wrapper`).
2. **Authorize.** The employer makes the payroll contract an ERC-7984 operator (`setOperator`) for a limited time.
3. **Add staff.** The browser encrypts each salary with `@zama-fhe/sdk` and sends it with an input proof (`addEmployee(employee, externalEuint64, proof)`). The contract stores the handle and updates the encrypted monthly total.
4. **Run payroll.** `runPayroll()` calls `confidentialTransferFrom` for each employee. ERC-7984 clamps a transfer to zero when the balance is too low, so a short balance never shows on chain. The amount actually sent is recorded as an encrypted payslip and added to the encrypted total paid.
5. **Prove income.** An employee calls `attestIncome(verifier, threshold)`. The contract computes `FHE.ge(salary, threshold)` and lets only the employee and the verifier decrypt the result.
6. **Audit.** `grantAuditor(auditor)` lets an auditor decrypt the two aggregate totals. Individual salaries stay hidden.

## Repository layout

```
contracts/   Hardhat 3 + @fhevm/hardhat-plugin
  contracts/MockUSDT.sol          6-decimal test ERC-20 with a faucet
  contracts/ConfidentialUSDT.sol  ERC-7984 wrapper (cUSDT)
  contracts/PayVeilPayroll.sol    encrypted payroll, auditors, income attestations
  test/                           FHEVM mock-mode tests
  scripts/deploy.ts               deploys all three, writes addresses + ABIs into web/
web/         Vite + React 19 + @zama-fhe/react-sdk + viem
  src/views/                      Employer, Employee, Verifier/Auditor, How it works
  e2e/                            Playwright end-to-end tests
```

## Deployed contracts (BSC testnet, chain 97)

| Contract | Address | Deploy tx |
| --- | --- | --- |
| MockUSDT | [`0x6aF7b2F9361a03485E51Af817dEbC061baBd4B96`](https://testnet.bscscan.com/address/0x6aF7b2F9361a03485E51Af817dEbC061baBd4B96) | [tx](https://testnet.bscscan.com/tx/0xfcdc424f061004d60875cfc6173088091fef870e5f7877aa1a03dde4cb6c0847) |
| ConfidentialUSDT (cUSDT) | [`0xc9c0b73ADdDD5D81707D52BD05896E4042ff4C70`](https://testnet.bscscan.com/address/0xc9c0b73ADdDD5D81707D52BD05896E4042ff4C70) | [tx](https://testnet.bscscan.com/tx/0xf09b975a690d161fd72f157799f331081dd66fbcfa8f7656620fd12fb76a001a) |
| PayVeilPayroll | [`0x4b1641D7acC0937c604A7aEB3A9F722F006803f3`](https://testnet.bscscan.com/address/0x4b1641D7acC0937c604A7aEB3A9F722F006803f3) | [tx](https://testnet.bscscan.com/tx/0x8228943f9e5b2f952fed1a6f843f17d015c8d88485764c9451b3e56e5f23b11f) |

The contracts use Zama's FHEVM deployment on BSC testnet through `ZamaBscConfig` from `@fhevm/solidity`. Addresses are listed in the [protocol registry](https://github.com/zama-ai/protocol-registry).

## Run it locally

Requires Node 22.

```bash
# 1. contracts: build, test, start a local FHEVM node and deploy
cd contracts
npm ci
npx hardhat test
npx hardhat node            # in a second terminal
npm run deploy:localhost

# 2. web app against the local node
cd ../web
npm ci
npm run dev:local           # http://localhost:5173
```

The app comes with three demo wallets (Employer, Employee, Verifier) that live in your browser, so you can try every role without a wallet extension. You can also connect an injected wallet such as MetaMask.

## Deploy to BSC testnet

```bash
cd contracts
npx hardhat keystore set BSC_TESTNET_PRIVATE_KEY   # a testnet-only key funded from a faucet
npm run deploy:bscTestnet
cd ../web && npm run build                         # VITE_NETWORK defaults to bscTestnet
```

`scripts/deploy.ts` writes the new addresses and transaction hashes to `contracts/deployments/97.json` and `web/src/contracts/deployments/97.json`, and exports the ABIs the frontend uses.

## Tests

- `contracts`: 10 Hardhat tests in FHEVM mock mode. They cover org setup, encrypted salaries, updates and removals, payroll transfers (including an underfunded run), auditor access, income attestations and access-control failures.
- `web`: 3 Playwright tests run against a local FHEVM node:
  1. full flow: shield → authorize → encrypted hire → payroll → each role decrypts only its own values;
  2. the ACL refuses to decrypt a value the wallet was not granted;
  3. form validation blocks bad input before any transaction is sent.

  Every test fails on any browser console error or page error.

```bash
cd web && npx playwright install chromium && npm run test:e2e
```

## Limits

- `MockUSDT` is a test token, and cUSDT wraps it 1:1.
- Employee addresses and headcount are public by design, so the company can prove who it pays without revealing how much.
- One organization per employer address.

## License

BSD-3-Clause-Clear. See [LICENSE](LICENSE).
