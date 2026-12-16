import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { network } from 'hardhat';
import { type Address, type Hex, zeroHash } from 'viem';

const USDT = (n: number) => BigInt(n) * 1_000_000n;
const lower = (xs: readonly string[]) => xs.map((x) => x.toLowerCase());

void describe('PayVeil', async function () {
  const connection = await network.create();
  const { fhevm, viem } = connection;
  const [employer, alice, bob, auditor, lender, outsider] = await viem.getWalletClients();
  const publicClient = await viem.getPublicClient();

  async function deploy() {
    const usdt = await viem.deployContract('MockUSDT');
    const cusdt = await viem.deployContract('ConfidentialUSDT', [usdt.address]);
    const payroll = await viem.deployContract('PayVeilPayroll', [cusdt.address]);
    return { usdt, cusdt, payroll };
  }

  async function asUser<T extends { address: Address }>(name: string, address: Address, who: typeof employer) {
    return viem.getContractAt(name as 'PayVeilPayroll', address, { client: { wallet: who } }) as unknown as Promise<T>;
  }

  async function encSalary(payroll: Address, user: Address, value: bigint) {
    return fhevm.helpers.encryptUint64({ value, contractAddress: payroll, userAddress: user });
  }

  async function decrypt64(handle: Hex, contractAddress: Address, userAddress: Address) {
    return fhevm.helpers.decryptUint64({ euint64: handle, contractAddress, userAddress });
  }

  async function fundAndWrap(ctx: Awaited<ReturnType<typeof deploy>>, amount: bigint) {
    await ctx.usdt.write.faucet();
    await ctx.usdt.write.approve([ctx.cusdt.address, amount]);
    await ctx.cusdt.write.wrap([employer.account.address, amount]);
  }

  async function orgWithStaff() {
    const ctx = await deploy();
    await ctx.payroll.write.createOrg(['Acme Labs']);
    const a = await encSalary(ctx.payroll.address, employer.account.address, USDT(4200));
    await ctx.payroll.write.addEmployee([alice.account.address, a.externalEuint64, a.inputProof]);
    const b = await encSalary(ctx.payroll.address, employer.account.address, USDT(3100));
    await ctx.payroll.write.addEmployee([bob.account.address, b.externalEuint64, b.inputProof]);
    return ctx;
  }

  async function enablePayroll(ctx: Awaited<ReturnType<typeof deploy>>) {
    const block = await publicClient.getBlock();
    await ctx.cusdt.write.setOperator([ctx.payroll.address, Number(block.timestamp) + 3600]);
  }

  void describe('MockUSDT', () => {
    void it('drips 10,000 USDT and enforces the cooldown', async () => {
      const { usdt } = await deploy();
      await usdt.write.faucet();
      assert.equal(await usdt.read.balanceOf([employer.account.address]), USDT(10_000));
      await viem.assertions.revertWithCustomError(usdt.write.faucet(), usdt, 'FaucetCooldown');
    });
  });

  void describe('ConfidentialUSDT', () => {
    void it('wraps public USDT into an encrypted balance only the holder can read', async () => {
      const ctx = await deploy();
      await fundAndWrap(ctx, USDT(5000));
      const handle = await ctx.cusdt.read.confidentialBalanceOf([employer.account.address]);
      assert.notEqual(handle, zeroHash);
      assert.equal(await decrypt64(handle, ctx.cusdt.address, employer.account.address), USDT(5000));
      assert.equal(await ctx.usdt.read.balanceOf([ctx.cusdt.address]), USDT(5000));
      await assert.rejects(decrypt64(handle, ctx.cusdt.address, outsider.account.address));
    });
  });

  void describe('PayVeilPayroll', () => {
    void it('creates an org once and rejects empty names', async () => {
      const { payroll } = await deploy();
      await viem.assertions.revertWithCustomError(payroll.write.createOrg(['']), payroll, 'EmptyName');
      await payroll.write.createOrg(['Acme Labs']);
      await viem.assertions.revertWithCustomError(payroll.write.createOrg(['Again']), payroll, 'OrgExists');
      const [name, exists, headcount, runs] = await payroll.read.orgInfo([employer.account.address]);
      assert.deepEqual([name, exists, headcount, runs], ['Acme Labs', true, 0n, 0n]);
    });

    void it('stores salaries encrypted: employer and employee decrypt, outsiders cannot', async () => {
      const { payroll } = await orgWithStaff();
      const [active, salary] = await payroll.read.employeeInfo([employer.account.address, alice.account.address]);
      assert.equal(active, true);
      assert.equal(await decrypt64(salary, payroll.address, employer.account.address), USDT(4200));
      assert.equal(await decrypt64(salary, payroll.address, alice.account.address), USDT(4200));
      await assert.rejects(decrypt64(salary, payroll.address, bob.account.address));
      await assert.rejects(decrypt64(salary, payroll.address, outsider.account.address));
      assert.deepEqual(
        lower(await payroll.read.staffOf([employer.account.address])),
        lower([alice.account.address, bob.account.address]),
      );
      assert.equal(
        (await payroll.read.employerOf([alice.account.address])).toLowerCase(),
        employer.account.address.toLowerCase(),
      );
    });

    void it('tracks the encrypted monthly total across add, update and remove', async () => {
      const { payroll } = await orgWithStaff();
      const total = async () =>
        decrypt64(
          (await payroll.read.orgInfo([employer.account.address]))[4],
          payroll.address,
          employer.account.address,
        );
      assert.equal(await total(), USDT(7300));
      const u = await encSalary(payroll.address, employer.account.address, USDT(5000));
      await payroll.write.updateSalary([alice.account.address, u.externalEuint64, u.inputProof]);
      assert.equal(await total(), USDT(8100));
      await payroll.write.removeEmployee([alice.account.address]);
      assert.equal(await total(), USDT(3100));
      assert.deepEqual(lower(await payroll.read.staffOf([employer.account.address])), lower([bob.account.address]));
      assert.equal(
        await payroll.read.employerOf([alice.account.address]),
        '0x0000000000000000000000000000000000000000',
      );
    });

    void it('guards employer-only actions and double employment', async () => {
      const { payroll } = await orgWithStaff();
      const asOutsider = await asUser<typeof payroll>('PayVeilPayroll', payroll.address, outsider);
      const e = await encSalary(payroll.address, outsider.account.address, USDT(1));
      await viem.assertions.revertWithCustomError(
        asOutsider.write.addEmployee([lender.account.address, e.externalEuint64, e.inputProof]),
        payroll,
        'NoOrg',
      );
      await viem.assertions.revertWithCustomError(asOutsider.write.runPayroll(), payroll, 'NoOrg');
      await asOutsider.write.createOrg(['Rival Co']);
      const e2 = await encSalary(payroll.address, outsider.account.address, USDT(1));
      await viem.assertions.revertWithCustomError(
        asOutsider.write.addEmployee([alice.account.address, e2.externalEuint64, e2.inputProof]),
        payroll,
        'EmployedElsewhere',
      );
      const e3 = await encSalary(payroll.address, employer.account.address, USDT(1));
      await viem.assertions.revertWithCustomError(
        payroll.write.addEmployee([alice.account.address, e3.externalEuint64, e3.inputProof]),
        payroll,
        'EmployeeExists',
      );
      await viem.assertions.revertWithCustomError(
        payroll.write.removeEmployee([lender.account.address]),
        payroll,
        'NotEmployee',
      );
    });

    void it('requires operator approval, then pays encrypted salaries in cUSDT', async () => {
      const ctx = await orgWithStaff();
      await fundAndWrap(ctx, USDT(10_000));
      await viem.assertions.revertWithCustomError(ctx.payroll.write.runPayroll(), ctx.payroll, 'NotOperator');
      await enablePayroll(ctx);
      await ctx.payroll.write.runPayroll();

      const aliceBal = await ctx.cusdt.read.confidentialBalanceOf([alice.account.address]);
      const bobBal = await ctx.cusdt.read.confidentialBalanceOf([bob.account.address]);
      const empBal = await ctx.cusdt.read.confidentialBalanceOf([employer.account.address]);
      assert.equal(await decrypt64(aliceBal, ctx.cusdt.address, alice.account.address), USDT(4200));
      assert.equal(await decrypt64(bobBal, ctx.cusdt.address, bob.account.address), USDT(3100));
      assert.equal(await decrypt64(empBal, ctx.cusdt.address, employer.account.address), USDT(2700));

      const [, , lastPayment, lastPaidAt] = await ctx.payroll.read.employeeInfo([
        employer.account.address,
        alice.account.address,
      ]);
      assert.equal(await decrypt64(lastPayment, ctx.payroll.address, alice.account.address), USDT(4200));
      assert.ok(lastPaidAt > 0n);
      const [, , , runs, , totalPaid] = await ctx.payroll.read.orgInfo([employer.account.address]);
      assert.equal(runs, 1n);
      assert.equal(await decrypt64(totalPaid, ctx.payroll.address, employer.account.address), USDT(7300));
    });

    void it('moves an encrypted zero instead of reverting when the treasury is short', async () => {
      const ctx = await orgWithStaff();
      await fundAndWrap(ctx, USDT(5000));
      await enablePayroll(ctx);
      await ctx.payroll.write.runPayroll();
      const aliceBal = await ctx.cusdt.read.confidentialBalanceOf([alice.account.address]);
      const bobBal = await ctx.cusdt.read.confidentialBalanceOf([bob.account.address]);
      assert.equal(await decrypt64(aliceBal, ctx.cusdt.address, alice.account.address), USDT(4200));
      assert.equal(await decrypt64(bobBal, ctx.cusdt.address, bob.account.address), 0n);
      const [, , lastPayment] = await ctx.payroll.read.employeeInfo([employer.account.address, bob.account.address]);
      assert.equal(await decrypt64(lastPayment, ctx.payroll.address, employer.account.address), 0n);
      const totalPaid = (await ctx.payroll.read.orgInfo([employer.account.address]))[5];
      assert.equal(await decrypt64(totalPaid, ctx.payroll.address, employer.account.address), USDT(4200));
    });

    void it('lets an auditor decrypt aggregates but no individual salary', async () => {
      const ctx = await orgWithStaff();
      await ctx.payroll.write.grantAuditor([auditor.account.address]);
      await ctx.payroll.write.grantAuditor([auditor.account.address]);
      assert.deepEqual(
        lower(await ctx.payroll.read.auditorsOf([employer.account.address])),
        lower([auditor.account.address]),
      );
      const monthly = (await ctx.payroll.read.orgInfo([employer.account.address]))[4];
      assert.equal(await decrypt64(monthly, ctx.payroll.address, auditor.account.address), USDT(7300));
      const [, salary] = await ctx.payroll.read.employeeInfo([employer.account.address, alice.account.address]);
      await assert.rejects(decrypt64(salary, ctx.payroll.address, auditor.account.address));

      // auditor access follows the total as it changes
      const c = await encSalary(ctx.payroll.address, employer.account.address, USDT(900));
      await ctx.payroll.write.addEmployee([lender.account.address, c.externalEuint64, c.inputProof]);
      const monthly2 = (await ctx.payroll.read.orgInfo([employer.account.address]))[4];
      assert.equal(await decrypt64(monthly2, ctx.payroll.address, auditor.account.address), USDT(8200));
    });

    void it('proves salary >= threshold to a verifier without revealing the salary', async () => {
      const { payroll } = await orgWithStaff();
      const asAlice = await asUser<typeof payroll>('PayVeilPayroll', payroll.address, alice);
      await asAlice.write.attestIncome([lender.account.address, USDT(4000)]);
      await asAlice.write.attestIncome([lender.account.address, USDT(5000)]);
      assert.equal(await payroll.read.attestationCount(), 2n);

      const pass = await payroll.read.attestation([0n]);
      const fail = await payroll.read.attestation([1n]);
      assert.equal(pass.verifier.toLowerCase(), lender.account.address.toLowerCase());
      assert.equal(pass.threshold, USDT(4000));
      const decryptBool = (h: Hex, who: Address) =>
        fhevm.helpers.decryptBool({ ebool: h, contractAddress: payroll.address, userAddress: who });
      assert.equal(await decryptBool(pass.meetsThreshold, lender.account.address), true);
      assert.equal(await decryptBool(fail.meetsThreshold, lender.account.address), false);
      assert.equal(await decryptBool(pass.meetsThreshold, alice.account.address), true);
      await assert.rejects(decryptBool(pass.meetsThreshold, outsider.account.address));

      const [, salary] = await payroll.read.employeeInfo([employer.account.address, alice.account.address]);
      await assert.rejects(decrypt64(salary, payroll.address, lender.account.address));

      const asOutsider = await asUser<typeof payroll>('PayVeilPayroll', payroll.address, outsider);
      await viem.assertions.revertWithCustomError(
        asOutsider.write.attestIncome([lender.account.address, 1n]),
        payroll,
        'NotEmployee',
      );
      await viem.assertions.revertWithCustomError(payroll.read.attestation([9n]), payroll, 'UnknownAttestation');
    });
  });
});
