// SPDX-License-Identifier: MIT
pragma solidity 0.8.33;

interface IERC20 {
    function balanceOf(address owner) external view returns (uint256);
    function approve(address spender, uint256 amount) external returns (bool);
    function transfer(address to, uint256 amount) external returns (bool);
}

interface IERC20Swap {
    function lock(
        bytes32 preimageHash,
        uint256 amount,
        address tokenAddress,
        address claimAddress,
        address refundAddress,
        uint256 timelock
    ) external;
}

/// One entry's deposit address, for buyers who pay by sending USDT from any wallet or exchange instead of
/// connecting a wallet. DepositFactory creates it with CREATE2, so the address is known before anyone pays.
/// Its constructor does one of two things, and nothing else:
///  - before `lockDeadline` (a block number): locks exactly `amount` in Boltz's ERC20Swap under the buyer's
///    payment hash, with the buyer's refund address, and sends anything extra back to the buyer;
///  - from `lockDeadline` on: sends everything back to the buyer.
/// No one, Stubb included, can send the money anywhere else. USDT that arrives later can be swept back to
/// the buyer by anyone.
contract Deposit {
    address public immutable token;
    address public immutable refundAddress;

    constructor(
        address swap,
        address token_,
        bytes32 preimageHash,
        uint256 amount,
        address claimAddress,
        address refundAddress_,
        uint256 timelock,
        uint256 lockDeadline
    ) {
        token = token_;
        refundAddress = refundAddress_;
        uint256 balance = IERC20(token_).balanceOf(address(this));
        if (block.number < lockDeadline) {
            require(balance >= amount, "deposit: not paid in full");
            require(IERC20(token_).approve(swap, amount), "deposit: approve failed");
            IERC20Swap(swap).lock(preimageHash, amount, token_, claimAddress, refundAddress_, timelock);
            balance -= amount;
        }
        if (balance > 0) require(IERC20(token_).transfer(refundAddress_, balance), "deposit: refund failed");
    }

    /// Sends anything that arrives after the deposit was used back to the buyer.
    function sweep() external {
        uint256 balance = IERC20(token).balanceOf(address(this));
        if (balance > 0) require(IERC20(token).transfer(refundAddress, balance), "deposit: refund failed");
    }
}

contract DepositFactory {
    address public immutable swap;

    constructor(address swap_) {
        swap = swap_;
    }

    /// Creates the deposit at its CREATE2 address. Anyone may call it; the parameters fix what it can do.
    function create(
        address token,
        bytes32 preimageHash,
        uint256 amount,
        address claimAddress,
        address refundAddress,
        uint256 timelock,
        uint256 lockDeadline
    ) external returns (address) {
        return address(
            new Deposit{salt: bytes32(0)}(swap, token, preimageHash, amount, claimAddress, refundAddress, timelock, lockDeadline)
        );
    }
}
