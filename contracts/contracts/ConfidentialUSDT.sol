// SPDX-License-Identifier: BSD-3-Clause-Clear
pragma solidity ^0.8.27;

import {IERC20} from "@openzeppelin/contracts/interfaces/IERC20.sol";
import {ZamaBscConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {ERC7984} from "@openzeppelin/confidential-contracts/token/ERC7984/ERC7984.sol";
import {ERC7984ERC20Wrapper} from "@openzeppelin/confidential-contracts/token/ERC7984/extensions/ERC7984ERC20Wrapper.sol";

/// @title ConfidentialUSDT (cUSDT)
/// @notice ERC-7984 confidential wrapper around a public USDT. Balances and transfer amounts are FHE-encrypted.
contract ConfidentialUSDT is ZamaBscConfig, ERC7984ERC20Wrapper {
    constructor(IERC20 underlying_)
        ERC7984("Confidential USDT", "cUSDT", "")
        ERC7984ERC20Wrapper(underlying_)
    {}
}
