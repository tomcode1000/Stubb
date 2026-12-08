interface Built { abi: unknown[]; bytecode: string }
export function compileDeposit(): { compiler: string; Deposit: Built; DepositFactory: Built };
