// Records the PayVeil demo walkthrough as a WebM video with on-screen captions.
// Usage: BASE_URL=http://localhost:5173 node demo/record.mjs
import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';

const BASE_URL = process.env.BASE_URL ?? 'http://localhost:5173';
const OUT = process.env.OUT ?? 'demo/raw';
const PAUSE = Number(process.env.PAUSE ?? 1400);
const SIZE = { width: 1280, height: 720 };
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: SIZE, recordVideo: { dir: OUT, size: SIZE }, deviceScaleFactor: 1 });
if (process.env.DEMO_KEYS) {
  await context.addInitScript(([k, v]) => localStorage.setItem(k, v), [process.env.DEMO_KEYS_STORAGE, process.env.DEMO_KEYS]);
}
const page = await context.newPage();
const videoStart = Date.now();
const waits = [];
async function timed(fn) {
  const start = (Date.now() - videoStart) / 1000;
  const result = await fn();
  waits.push([start, (Date.now() - videoStart) / 1000]);
  return result;
}
const errors = [];
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
page.on('pageerror', (e) => errors.push(e.message));

const sleep = (ms) => page.waitForTimeout(ms);
const tid = (id) => page.getByTestId(id);

async function caption(text) {
  await page.evaluate((t) => {
    let el = document.getElementById('demo-caption');
    if (!el) {
      el = document.createElement('div');
      el.id = 'demo-caption';
      Object.assign(el.style, {
        position: 'fixed', left: '50%', bottom: '28px', transform: 'translateX(-50%)', zIndex: 99999,
        maxWidth: '1000px', padding: '14px 26px', borderRadius: '14px', background: 'rgba(10,10,14,.92)',
        color: '#fff', font: '600 22px/1.35 Inter, system-ui, sans-serif', textAlign: 'center',
        border: '1px solid rgba(240,185,11,.65)', boxShadow: '0 10px 40px rgba(0,0,0,.5)', pointerEvents: 'none',
      });
      document.body.appendChild(el);
    }
    el.textContent = t;
    el.style.display = t ? 'block' : 'none';
  }, text);
}

async function card(title, lines, ms) {
  await page.evaluate(([t, ls]) => {
    const el = document.createElement('div');
    el.id = 'demo-card';
    el.innerHTML = `<div style="font:800 64px/1.1 Inter,system-ui,sans-serif;color:#F0B90B;margin-bottom:24px">${t}</div>` +
      ls.map((l) => `<div style="font:500 28px/1.5 Inter,system-ui,sans-serif;color:#e8e8ee">${l}</div>`).join('');
    Object.assign(el.style, {
      position: 'fixed', inset: 0, zIndex: 100000, display: 'flex', flexDirection: 'column', alignItems: 'center',
      justifyContent: 'center', textAlign: 'center', background: 'radial-gradient(circle at 50% 30%, #1d1a10, #08080b 70%)',
    });
    document.body.appendChild(el);
  }, [title, lines]);
  await sleep(ms);
  await page.evaluate(() => document.getElementById('demo-card')?.remove());
}

async function waitForTx() {
  return timed(waitForTxInner);
}

async function waitForTxInner() {
  const latest = tid('tx').first();
  await latest.waitFor();
  await page.waitForFunction(() => /success|error/.test(document.querySelector('[data-testid="tx"]')?.getAttribute('data-status') ?? ''), null, { timeout: 180_000 });
  const status = await latest.getAttribute('data-status');
  if (status !== 'success') throw new Error(`Transaction failed: ${await latest.innerText()}`);
}

async function reveal(id) {
  await tid(`${id}-reveal`).click();
  await timed(() => page.waitForFunction((i) => document.querySelector(`[data-testid="${i}"]`)?.getAttribute('data-value'), id, { timeout: 120_000 }));
  await sleep(PAUSE);
}

async function type(id, text) {
  await tid(id).click();
  await tid(id).fill('');
  await tid(id).pressSequentially(text, { delay: 60 });
}

await page.goto(BASE_URL);
await tid('network').waitFor();
await card('PayVeil', ['Confidential payroll on BNB Chain', 'Encrypted salaries with Zama FHEVM · ERC-7984 cUSDT'], 4000);

await caption('Onchain payroll is fast, but today every salary is public. PayVeil encrypts them.');
await sleep(PAUSE * 2);

await caption('Employer: create the company on BNB Smart Chain testnet');
await type('org-name', 'Acme Labs');
await tid('create-org').click();
await waitForTx();
await sleep(PAUSE);

await caption('Get test USDT, then shield it 1:1 into confidential cUSDT (ERC-7984)');
await tid('faucet').click();
await waitForTx();
await type('shield-amount', '10000');
await tid('shield').click();
await waitForTx();
await caption('The cUSDT balance is an encrypted handle. Only the owner can decrypt it.');
await reveal('cusdt-balance');

await caption('Let the payroll contract move cUSDT as an ERC-7984 operator');
await tid('authorize').click();
await waitForTx();

await caption('Hire: the salary is encrypted in the browser before it is sent');
await tid('use-demo-employee').click();
const employee = (await tid('employee-address').inputValue()).toLowerCase();
await type('employee-salary', '4200');
await tid('add-employee').click();
await waitForTx();
await caption('On chain the salary is only a ciphertext. The employer can decrypt it.');
await reveal(`salary-${employee}`);

await caption('Run payroll: FHEVM moves encrypted amounts. No plaintext reaches the chain.');
await tid('run-payroll').click();
await waitForTx();
await reveal(`payment-${employee}`);

await caption('Add an auditor: they can decrypt company totals, never a single salary');
await tid('use-demo-auditor').click();
await tid('grant-auditor').click();
await waitForTx();

await page.getByTestId('wallet-Employee').click();
await caption('Employee: decrypts their own salary and payslip');
await sleep(PAUSE);
await reveal('my-salary');
await reveal('employee-balance');

await caption('Prove "I earn at least 3,000" to a landlord without revealing the salary');
await tid('use-demo-verifier').click();
await type('threshold', '3000');
await tid('attest').click();
await waitForTx();

await page.getByTestId('wallet-Verifier').click();
await caption('Verifier: decrypts only an encrypted yes/no');
await sleep(PAUSE);
const proof = page.locator('[data-testid^="attestation-"][data-testid$="-reveal"]').first();
await reveal((await proof.getAttribute('data-testid')).replace('-reveal', ''));

await caption('As auditor: aggregate payroll totals decrypt, individual salaries stay sealed');
await tid('use-demo-employer').click();
await reveal('audit-monthly');
await reveal('audit-paid');

await caption('Every rule above is enforced by the FHEVM ACL on chain');
await page.getByTestId('tab-How it works').click().catch(() => {});
await sleep(PAUSE * 2.5);
await caption('');
await card('PayVeil', ['Private salaries · public settlement', 'BNB Privacy Hackathon · Zama track'], 3500);

await context.close();
await browser.close();
const result = { video: await page.video()?.path(), waits, consoleErrors: errors };
writeFileSync(`${OUT}/result.json`, JSON.stringify(result, null, 2));
console.log(JSON.stringify(result));
