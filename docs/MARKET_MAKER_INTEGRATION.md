# Market Maker Integration

This guide gives the overview and the contract addresses. Every contract call, request format and error code is in the API reference: https://sordex.io/api.html (also `public/api.html` in this repository), under "Market making".

[中文](#做市商接入)

## Contracts (BNB Chain mainnet, chainId 56)

| Contract | Address |
|---|---|
| SorDexExchange (matching and settlement; token allowances go here) | `0x00b22f9D45238D24015Bafc4034F73d7b916589F` |
| QuoteGuard (books, signing keys, price ranges, limits; `verifyingContract` of quote signatures) | `0x0E12Cb87Fb1c5Ec2E8b95E939E6D2f210fA9d423` |
| ListingRegistry (pairs) | `0xd272476c7AB05804a0057F1bcddF03Fe72315400` |
| USDT (quote token) | `0x55d398326f99059fF775485246999027B3197955` |

Pair IDs and base token addresses come from `GET /api/pairs`. Only pairs with `listingComplete: true` are open for market making.

## How it works

Market making is organised in books. A book is one trading pair, plus who quotes it, plus how much money is in it. It is identified by the funding address and a book number, and one funding address can run many books side by side.

1. **Create a book** with `createBook(pairId, funding)` on QuoteGuard. Choose where the money sits:
   - keep it in your wallet: approve SorDexExchange and set how much this book may use with `setWalletInventory`;
   - or deposit it into the exchange under this book with `depositToBook`, and take it back any time with `withdrawFromBook`.
2. **Choose who quotes.** The funding address itself, a signing key registered with `setBookSigner` (with an expiry, for your own bot), or an operator set with `setBookOperator` (for example platform hosting). Signing keys and operators can only sign quotes. They can never withdraw or change the book's money.
3. **Set the guard rails** with `setBand` (allowed price range) and `setLimit` (maximum outflow per time window).
4. **Get an API key** by signing with the funding address, then submit signed quotes through the API.

Each book only uses its own money. `pauseBook` or `voidBook` invalidates that book's earlier quotes without touching the others, and `freeze` stops every book of the address at once.

The public transaction API can build all of these calls for you (`POST /api/v1/tx/build`), simulate them first, and return them as plain calls, a Safe batch or an EIP-5792 bundle.

---

## 做市商接入

本文只讲概要和合约地址。每个合约调用、请求格式和错误码都在 API 文档里：https://sordex.io/api.html（本仓库 `public/api.html`）的"做市"部分。

**合约地址**（BSC 主网，链 ID 56）：

- 撮合结算合约 SorDexExchange（代币授权给它）：`0x00b22f9D45238D24015Bafc4034F73d7b916589F`
- 报价守卫 QuoteGuard（做市行、下单钥匙、价格范围、限额，也是报价签名的 `verifyingContract`）：`0x0E12Cb87Fb1c5Ec2E8b95E939E6D2f210fA9d423`
- 上币合约 ListingRegistry：`0xd272476c7AB05804a0057F1bcddF03Fe72315400`
- 计价币 USDT：`0x55d398326f99059fF775485246999027B3197955`

**流程**：做市按"行"管理，一行 = 一个交易对 + 谁来报价 + 投入多少钱。

1. 在 QuoteGuard 上 `createBook(pairId, funding)` 建一行，选钱放在哪：留在钱包（授权给撮合合约，再用 `setWalletInventory` 设这一行最多能用多少），或用 `depositToBook` 存进合约，随时 `withdrawFromBook` 取回。
2. 选谁来报价：资金地址本人、`setBookSigner` 登记的下单钥匙（带到期时间，适合自己的机器人），或 `setBookOperator` 设置的下单方（比如平台托管）。下单钥匙和下单方只能签报价，不能提现，也不能改投入。
3. 用 `setBand` 设价格范围，`setLimit` 设每个时间窗口最多流出多少。
4. 用资金地址签名领取 API Key，然后通过 API 提交签名报价。

每一行只用自己的钱。`pauseBook` / `voidBook` 只作废这一行之前的报价，`freeze` 一键冻结该地址的全部行。

这些调用都可以用公开交易 API（`POST /api/v1/tx/build`）直接生成，先模拟再返回，支持普通调用、Safe 批量和 EIP-5792 格式。
