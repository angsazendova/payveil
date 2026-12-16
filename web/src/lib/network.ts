import { bscTestnet as fheBscTestnet, hardhat as fheHardhat, type FheChain } from '@zama-fhe/sdk/chains';
import { cleartext } from '@zama-fhe/sdk';
import { web } from '@zama-fhe/sdk/web';
import type { Address, Chain } from 'viem';
import { bscTestnet, hardhat } from 'viem/chains';

import bscDeployment from '../contracts/deployments/97.json';
import localDeployment from '../contracts/deployments/31337.json';

export type NetworkName = 'bscTestnet' | 'local';

type Deployment = {
  chainId: number;
  contracts: { MockUSDT: Address; ConfidentialUSDT: Address; PayVeilPayroll: Address };
  transactions: Record<string, string>;
};

export type NetworkConfig = {
  name: NetworkName;
  label: string;
  chain: Chain;
  rpcUrl: string;
  fheChain: FheChain;
  relayer: ReturnType<typeof web> | ReturnType<typeof cleartext>;
  contracts: Deployment['contracts'];
  transactions: Record<string, string>;
  explorer?: string;
  isLocal: boolean;
};

const BSC_RPC = import.meta.env.VITE_BSC_TESTNET_RPC_URL ?? 'https://data-seed-prebsc-1-s1.bnbchain.org:8545';

function build(name: NetworkName): NetworkConfig {
  if (name === 'local') {
    const d = localDeployment as Deployment;
    return {
      name,
      label: 'Local Hardhat (cleartext FHEVM)',
      chain: hardhat,
      rpcUrl: 'http://127.0.0.1:8545',
      // EIP-712 domain used by the @fhevm/hardhat-plugin-v3 local node (read via eip712Domain()).
      fheChain: {
        ...fheHardhat,
        gatewayChainId: 100733346448153,
        verifyingContractAddressInputVerification: '0x6189F6c0c3E40B4a3c72ec86262295D78d845297',
        verifyingContractAddressDecryption: '0xEaaA2FC6BC259dF015Aa7Dc8e59e0B67df622721',
      },
      relayer: cleartext(),
      contracts: d.contracts,
      transactions: d.transactions,
      isLocal: true,
    };
  }
  const d = bscDeployment as Deployment;
  return {
    name,
    label: 'BNB Smart Chain Testnet',
    chain: bscTestnet,
    rpcUrl: BSC_RPC,
    fheChain: { ...fheBscTestnet, network: BSC_RPC },
    relayer: web(),
    contracts: d.contracts,
    transactions: d.transactions,
    explorer: 'https://testnet.bscscan.com',
    isLocal: false,
  };
}

export const network: NetworkConfig = build(
  (import.meta.env.VITE_NETWORK as NetworkName | undefined) === 'local' ? 'local' : 'bscTestnet',
);

export function explorerAddress(address: string) {
  return network.explorer ? `${network.explorer}/address/${address}` : undefined;
}

export function explorerTx(hash: string) {
  return network.explorer ? `${network.explorer}/tx/${hash}` : undefined;
}
