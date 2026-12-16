import { ConfidentialUSDTAbi } from '../contracts/ConfidentialUSDT';
import { MockUSDTAbi } from '../contracts/MockUSDT';
import { PayVeilPayrollAbi } from '../contracts/PayVeilPayroll';
import { network } from './network';

export const payroll = { address: network.contracts.PayVeilPayroll, abi: PayVeilPayrollAbi } as const;
export const cusdt = { address: network.contracts.ConfidentialUSDT, abi: ConfidentialUSDTAbi } as const;
export const usdt = { address: network.contracts.MockUSDT, abi: MockUSDTAbi } as const;
