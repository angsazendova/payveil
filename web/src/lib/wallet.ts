import {
  type Address,
  type EIP1193Provider,
  type WalletClient,
  createPublicClient,
  createWalletClient,
  custom,
  http,
  numberToHex,
  parseEther,
} from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';

import { network } from './network';

export const DEMO_ROLES = ['Employer', 'Employee', 'Verifier'] as const;
export type DemoRole = (typeof DEMO_ROLES)[number];

export type WalletChoice = { kind: 'demo'; role: DemoRole } | { kind: 'injected' };

export type ConnectedWallet = {
  choice: WalletChoice;
  address: Address;
  walletClient: WalletClient;
  ethereum?: EIP1193Provider;
};

export const publicClient = createPublicClient({ chain: network.chain, transport: http(network.rpcUrl) });

const STORAGE_KEY = `payveil.demoKeys.${network.name}`;

function demoKeys(): Record<DemoRole, `0x${string}`> {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (raw) return JSON.parse(raw) as Record<DemoRole, `0x${string}`>;
  const keys = Object.fromEntries(DEMO_ROLES.map((r) => [r, generatePrivateKey()])) as Record<DemoRole, `0x${string}`>;
  localStorage.setItem(STORAGE_KEY, JSON.stringify(keys));
  return keys;
}

export function demoAddress(role: DemoRole): Address {
  return privateKeyToAccount(demoKeys()[role]).address;
}

export function demoAddresses(): Record<DemoRole, Address> {
  return Object.fromEntries(DEMO_ROLES.map((r) => [r, demoAddress(r)])) as Record<DemoRole, Address>;
}

/** Local Hardhat only: give demo wallets gas so the whole flow runs without any faucet. */
export async function fundDemoWalletsLocally() {
  if (!network.isLocal) return;
  for (const role of DEMO_ROLES) {
    await publicClient.request({
      method: 'hardhat_setBalance' as never,
      params: [demoAddress(role), numberToHex(parseEther('100'))] as never,
    });
  }
}

declare global {
  interface Window {
    ethereum?: EIP1193Provider;
  }
}

export async function connect(choice: WalletChoice): Promise<ConnectedWallet> {
  if (choice.kind === 'demo') {
    const account = privateKeyToAccount(demoKeys()[choice.role]);
    const walletClient = createWalletClient({ account, chain: network.chain, transport: http(network.rpcUrl) });
    return { choice, address: account.address, walletClient };
  }
  const ethereum = window.ethereum;
  if (!ethereum) throw new Error('No browser wallet found. Install MetaMask or use a demo wallet.');
  const [address] = (await ethereum.request({ method: 'eth_requestAccounts' })) as Address[];
  const chainHex = numberToHex(network.chain.id);
  try {
    await ethereum.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: chainHex }] });
  } catch {
    await ethereum.request({
      method: 'wallet_addEthereumChain',
      params: [
        {
          chainId: chainHex,
          chainName: network.chain.name,
          nativeCurrency: network.chain.nativeCurrency,
          rpcUrls: [network.rpcUrl],
          blockExplorerUrls: network.explorer ? [network.explorer] : undefined,
        },
      ],
    });
  }
  const current = (await ethereum.request({ method: 'eth_chainId' })) as string;
  if (Number(current) !== network.chain.id) throw new Error(`Switch your wallet to ${network.chain.name} and connect again.`);
  const walletClient = createWalletClient({ account: address, chain: network.chain, transport: custom(ethereum) });
  return { choice, address, walletClient, ethereum };
}
