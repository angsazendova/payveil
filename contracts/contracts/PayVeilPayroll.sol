// SPDX-License-Identifier: BSD-3-Clause-Clear
pragma solidity ^0.8.27;

import {FHE, ebool, euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaBscConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {IERC7984} from "@openzeppelin/confidential-contracts/interfaces/IERC7984.sol";

/// @title PayVeilPayroll
/// @notice Confidential payroll on an ERC-7984 token.
///         - Salaries are encrypted; only the employer and the employee can decrypt a salary.
///         - Payroll runs move encrypted amounts with confidentialTransferFrom (the payroll is the employer's operator).
///         - The employer can let an auditor decrypt the aggregate payroll total without seeing any single salary.
///         - An employee can prove "salary >= X" to a verifier (e.g. a lender) who learns only that boolean.
contract PayVeilPayroll is ZamaBscConfig {
    struct Employee {
        bool active;
        uint32 index;
        euint64 salary;
        euint64 lastPayment;
        uint64 lastPaidAt;
    }

    struct Org {
        string name;
        bool exists;
        euint64 monthlyTotal;
        euint64 totalPaid;
        uint64 runs;
        address[] staff;
    }

    struct IncomeAttestation {
        address employee;
        address employer;
        address verifier;
        uint64 threshold;
        uint64 createdAt;
        ebool meetsThreshold;
    }

    IERC7984 public immutable token;

    mapping(address employer => Org) private _orgs;
    mapping(address employer => mapping(address employee => Employee)) private _employees;
    mapping(address employee => address employer) public employerOf;
    mapping(address employer => mapping(address auditor => bool)) public isAuditor;
    mapping(address employer => address[]) private _auditors;
    IncomeAttestation[] private _attestations;

    event OrgCreated(address indexed employer, string name);
    event EmployeeAdded(address indexed employer, address indexed employee);
    event SalaryUpdated(address indexed employer, address indexed employee);
    event EmployeeRemoved(address indexed employer, address indexed employee);
    event PayrollRun(address indexed employer, uint64 indexed run, uint256 headcount);
    event AuditorGranted(address indexed employer, address indexed auditor);
    event IncomeAttested(
        uint256 indexed id,
        address indexed employee,
        address indexed verifier,
        uint64 threshold
    );

    error OrgExists();
    error NoOrg();
    error EmployeeExists();
    error NotEmployee();
    error EmployedElsewhere();
    error InvalidAddress();
    error NotOperator();
    error EmptyName();
    error UnknownAttestation();

    constructor(IERC7984 token_) {
        token = token_;
    }

    modifier onlyOrg() {
        if (!_orgs[msg.sender].exists) revert NoOrg();
        _;
    }

    // ---------------------------------------------------------------- employer

    function createOrg(string calldata name) external {
        if (_orgs[msg.sender].exists) revert OrgExists();
        if (bytes(name).length == 0) revert EmptyName();
        Org storage org = _orgs[msg.sender];
        org.name = name;
        org.exists = true;
        org.monthlyTotal = FHE.asEuint64(0);
        org.totalPaid = FHE.asEuint64(0);
        _allowOrgTotals(msg.sender, org);
        emit OrgCreated(msg.sender, name);
    }

    function addEmployee(address employee, externalEuint64 encSalary, bytes calldata proof) external onlyOrg {
        if (employee == address(0) || employee == msg.sender) revert InvalidAddress();
        if (_employees[msg.sender][employee].active) revert EmployeeExists();
        address current = employerOf[employee];
        if (current != address(0) && current != msg.sender) revert EmployedElsewhere();

        euint64 salary = FHE.fromExternal(encSalary, proof);
        Org storage org = _orgs[msg.sender];
        Employee storage e = _employees[msg.sender][employee];
        e.active = true;
        e.index = uint32(org.staff.length);
        e.salary = salary;
        org.staff.push(employee);
        employerOf[employee] = msg.sender;

        _allowSalary(msg.sender, employee, salary);
        org.monthlyTotal = FHE.add(org.monthlyTotal, salary);
        _allowOrgTotals(msg.sender, org);
        emit EmployeeAdded(msg.sender, employee);
    }

    function updateSalary(address employee, externalEuint64 encSalary, bytes calldata proof) external onlyOrg {
        Employee storage e = _employees[msg.sender][employee];
        if (!e.active) revert NotEmployee();
        euint64 salary = FHE.fromExternal(encSalary, proof);
        Org storage org = _orgs[msg.sender];
        org.monthlyTotal = FHE.add(FHE.sub(org.monthlyTotal, e.salary), salary);
        e.salary = salary;
        _allowSalary(msg.sender, employee, salary);
        _allowOrgTotals(msg.sender, org);
        emit SalaryUpdated(msg.sender, employee);
    }

    function removeEmployee(address employee) external onlyOrg {
        Employee storage e = _employees[msg.sender][employee];
        if (!e.active) revert NotEmployee();
        Org storage org = _orgs[msg.sender];
        org.monthlyTotal = FHE.sub(org.monthlyTotal, e.salary);
        _allowOrgTotals(msg.sender, org);

        uint32 idx = e.index;
        address last = org.staff[org.staff.length - 1];
        org.staff[idx] = last;
        _employees[msg.sender][last].index = idx;
        org.staff.pop();

        e.active = false;
        delete employerOf[employee];
        emit EmployeeRemoved(msg.sender, employee);
    }

    /// @notice Pays every active employee their encrypted salary in cUSDT.
    /// @dev Requires `token.setOperator(address(this), until)` by the employer. If the employer's encrypted
    ///      balance is too low for a salary, ERC-7984 transfers an encrypted zero; `lastPayment` records what moved.
    function runPayroll() external onlyOrg {
        if (!token.isOperator(msg.sender, address(this))) revert NotOperator();
        Org storage org = _orgs[msg.sender];
        uint256 n = org.staff.length;
        for (uint256 i; i < n; ++i) {
            address employee = org.staff[i];
            Employee storage e = _employees[msg.sender][employee];
            FHE.allowTransient(e.salary, address(token));
            euint64 sent = token.confidentialTransferFrom(msg.sender, employee, e.salary);
            e.lastPayment = sent;
            e.lastPaidAt = uint64(block.timestamp);
            FHE.allowThis(sent);
            FHE.allow(sent, msg.sender);
            FHE.allow(sent, employee);
            org.totalPaid = FHE.add(org.totalPaid, sent);
        }
        org.runs += 1;
        _allowOrgTotals(msg.sender, org);
        emit PayrollRun(msg.sender, org.runs, n);
    }

    /// @notice Lets `auditor` decrypt the aggregate monthly total and total paid, never individual salaries.
    function grantAuditor(address auditor) external onlyOrg {
        if (auditor == address(0)) revert InvalidAddress();
        if (!isAuditor[msg.sender][auditor]) {
            isAuditor[msg.sender][auditor] = true;
            _auditors[msg.sender].push(auditor);
        }
        _allowOrgTotals(msg.sender, _orgs[msg.sender]);
        emit AuditorGranted(msg.sender, auditor);
    }

    // ---------------------------------------------------------------- employee

    /// @notice Proves to `verifier` whether the caller's salary is at least `threshold` without revealing it.
    function attestIncome(address verifier, uint64 threshold) external returns (uint256 id) {
        address employer = employerOf[msg.sender];
        if (employer == address(0)) revert NotEmployee();
        if (verifier == address(0)) revert InvalidAddress();
        Employee storage e = _employees[employer][msg.sender];
        ebool ok = FHE.ge(e.salary, threshold);
        FHE.allowThis(ok);
        FHE.allow(ok, verifier);
        FHE.allow(ok, msg.sender);
        id = _attestations.length;
        _attestations.push(
            IncomeAttestation({
                employee: msg.sender,
                employer: employer,
                verifier: verifier,
                threshold: threshold,
                createdAt: uint64(block.timestamp),
                meetsThreshold: ok
            })
        );
        emit IncomeAttested(id, msg.sender, verifier, threshold);
    }

    // ---------------------------------------------------------------- views

    function orgInfo(address employer)
        external
        view
        returns (string memory name, bool exists, uint256 headcount, uint64 runs, euint64 monthlyTotal, euint64 totalPaid)
    {
        Org storage org = _orgs[employer];
        return (org.name, org.exists, org.staff.length, org.runs, org.monthlyTotal, org.totalPaid);
    }

    function auditorsOf(address employer) external view returns (address[] memory) {
        return _auditors[employer];
    }

    function staffOf(address employer) external view returns (address[] memory) {
        return _orgs[employer].staff;
    }

    function employeeInfo(address employer, address employee)
        external
        view
        returns (bool active, euint64 salary, euint64 lastPayment, uint64 lastPaidAt)
    {
        Employee storage e = _employees[employer][employee];
        return (e.active, e.salary, e.lastPayment, e.lastPaidAt);
    }

    function attestationCount() external view returns (uint256) {
        return _attestations.length;
    }

    function attestation(uint256 id) external view returns (IncomeAttestation memory) {
        if (id >= _attestations.length) revert UnknownAttestation();
        return _attestations[id];
    }

    // ---------------------------------------------------------------- internal

    function _allowSalary(address employer, address employee, euint64 salary) private {
        FHE.allowThis(salary);
        FHE.allow(salary, employer);
        FHE.allow(salary, employee);
    }

    function _allowOrgTotals(address employer, Org storage org) private {
        FHE.allowThis(org.monthlyTotal);
        FHE.allowThis(org.totalPaid);
        FHE.allow(org.monthlyTotal, employer);
        FHE.allow(org.totalPaid, employer);
        address[] storage auditors = _auditors[employer];
        for (uint256 i; i < auditors.length; ++i) {
            FHE.allow(org.monthlyTotal, auditors[i]);
            FHE.allow(org.totalPaid, auditors[i]);
        }
    }
}
