# HackQuest submission: PayVeil

**Track:** Zama, Confidential Onchain Finance (BNB Smart Chain testnet)

**One-liner:** Confidential payroll on BNB Chain. Salaries, payslips and balances stay encrypted with Zama FHEVM. Employees, auditors and lenders each see only what they are allowed to.

**Links**
- Code: _repo URL_
- Live app: _app URL_
- Demo video: _video URL_
- X post: _post URL (posted from the owner's account)_
- Contracts (BSC testnet): MockUSDT _addr_, ConfidentialUSDT _addr_, PayVeilPayroll _addr_

## Problem
Onchain payroll is fast and programmable, but every salary is public. Companies won't put compensation on a public ledger, and employees can't prove their income to a landlord or lender without handing over their whole payslip history.

## Solution
PayVeil runs payroll in cUSDT, an ERC-7984 confidential token, on BSC testnet. The employer encrypts each salary in the browser. The contract adds up totals and pays staff on encrypted values with Zama FHEVM, so no plaintext amount ever reaches the chain. Access control decides who can decrypt what:

- the employee decrypts their own salary and payslips;
- an auditor decrypts the company's monthly total and total paid, never an individual salary;
- an employee can prove "my salary is at least X" to a verifier of their choice, who learns only yes or no.

## What stays encrypted / who can decrypt
- Salary and payslip per employee (`euint64`): the employer and that employee.
- cUSDT balances (ERC-7984): the account owner.
- Monthly payroll total and total paid (`euint64`): the employer and the auditors the employer adds.
- Income attestation result (`ebool`): the employee and the chosen verifier.
- Public: company name, employee addresses, payroll run count.

## How Zama is used
- Contracts: `@fhevm/solidity` (`ZamaBscConfig`, `FHE.add`, `FHE.ge`, ACL calls) and OpenZeppelin `ERC7984ERC20Wrapper` for cUSDT. Payroll uses ERC-7984 operators and `confidentialTransferFrom`.
- Frontend: `@zama-fhe/react-sdk` / `@zama-fhe/sdk` for browser encryption with input proofs, and user-permit decryption through the Zama relayer.

## Testing
10 Hardhat FHEVM tests and 3 Playwright browser E2E tests. The E2E suite covers the full flow plus ACL denial and form validation, and fails on any console error.

## X post draft
> Onchain payroll shouldn't publish everyone's salary.
>
> PayVeil is confidential payroll on @BNBChain, built with @zama FHEVM:
> 🔒 encrypted salaries and cUSDT (ERC-7984) payouts
> 🧾 auditors see totals, not individuals
> ✅ prove "I earn ≥ X" without revealing X
>
> Live on BSC testnet → _app URL_
> #BNBPrivacyHackathon
