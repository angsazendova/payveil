import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { network } from 'hardhat';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const webContracts = join(root, '..', 'web', 'src', 'contracts');

const { viem } = await network.create();
const publicClient = await viem.getPublicClient();
const [deployer] = await viem.getWalletClients();
const chainId = await publicClient.getChainId();
console.log(`Deploying PayVeil to chain ${chainId} from ${deployer.account.address}`);

const txs: Record<string, string> = {};
async function deploy(name: 'MockUSDT' | 'ConfidentialUSDT' | 'PayVeilPayroll', args: unknown[] = []) {
  const { contract, deploymentTransaction } = await viem.sendDeploymentTransaction(name, args as never);
  const receipt = await publicClient.waitForTransactionReceipt({ hash: deploymentTransaction.hash });
  if (receipt.status !== 'success') throw new Error(`${name} deployment failed`);
  txs[name] = deploymentTransaction.hash;
  console.log(`${name}: ${contract.address} (tx ${deploymentTransaction.hash})`);
  return contract;
}

const usdt = await deploy('MockUSDT');
const cusdt = await deploy('ConfidentialUSDT', [usdt.address]);
const payroll = await deploy('PayVeilPayroll', [cusdt.address]);

const deployment = {
  chainId,
  deployer: deployer.account.address,
  deployedAt: new Date().toISOString(),
  contracts: { MockUSDT: usdt.address, ConfidentialUSDT: cusdt.address, PayVeilPayroll: payroll.address },
  transactions: txs,
};
mkdirSync(join(root, 'deployments'), { recursive: true });
writeFileSync(join(root, 'deployments', `${chainId}.json`), JSON.stringify(deployment, null, 2) + '\n');

mkdirSync(join(webContracts, 'deployments'), { recursive: true });
writeFileSync(join(webContracts, 'deployments', `${chainId}.json`), JSON.stringify(deployment, null, 2) + '\n');
for (const name of ['MockUSDT', 'ConfidentialUSDT', 'PayVeilPayroll']) {
  const artifact = JSON.parse(
    readFileSync(join(root, 'artifacts', 'contracts', `${name}.sol`, `${name}.json`), 'utf8'),
  ) as { abi: unknown };
  writeFileSync(
    join(webContracts, `${name}.ts`),
    `export const ${name}Abi = ${JSON.stringify(artifact.abi, null, 2)} as const;\n`,
  );
}
console.log('Wrote deployments and ABIs.');
