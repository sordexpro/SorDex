# SorDex

[SorDex](https://sordex.io) is a non-custodial spot order-book DEX built on **BNB Smart Chain (BSC)**. This repository contains the web frontend, the public contract addresses and the market-maker integration guide.

Orders lock assets in the on-chain order book, and every fill settles atomically back to the trader's wallet. The platform never holds user funds: every transaction is built in the browser and signed by the user's own wallet.

[中文说明](#中文说明)

## Technology Stack

- **Blockchain**: BNB Smart Chain mainnet
- **Smart contracts**: Solidity 0.8.24, built and tested with Foundry, OpenZeppelin libraries (`Ownable2Step`, `ReentrancyGuard`, EIP-712)
- **Frontend**: plain HTML, CSS and JavaScript (ES modules), no framework and no build step; [viem](https://viem.sh) for wallet and contract calls, shipped as a pre-bundled browser module (`public/viem.js`)
- **Backend** (not in this repository): Node.js and PostgreSQL, serving the API, the signed-quote pool and the matching keeper

## Supported Networks

| Network | Chain ID | Status |
|---|---|---|
| BNB Smart Chain Mainnet | 56 | Live |

SorDex is deployed on BNB Smart Chain only. There is no testnet or other EVM deployment at the moment.

## Contract Addresses

BNB Smart Chain mainnet (chain ID 56). All contracts are verified on BscScan, and the same addresses are in `public/config.js`.

| Contract | Role | Address |
|---|---|---|
| SorDexExchange | Locked-order book, matching and settlement. Token allowances go here | [0xE8aF8F4A1c5d453B03E9135C4Be880C736B3792C](https://bscscan.com/address/0xE8aF8F4A1c5d453B03E9135C4Be880C736B3792C#code) |
| QuoteGuard | Signed-quote cancellation, signing agents, price ranges, custody mode | [0x5b3E3a2549992eC0DE03564aDdd2033896b66291](https://bscscan.com/address/0x5b3E3a2549992eC0DE03564aDdd2033896b66291#code) |
| ListingRegistry | Pair listing, fees and token metadata | [0x0A9BE6D46B6d0D348A0919696B5a1E03440f5caF](https://bscscan.com/address/0x0A9BE6D46B6d0D348A0919696B5a1E03440f5caF#code) |
| MMCollateralVault | Market-maker collateral vault | [0x7D418e10FA4121d95bf778d6ea6D2De69a46f7bC](https://bscscan.com/address/0x7D418e10FA4121d95bf778d6ea6D2De69a46f7bC#code) |
| MarketMakerRegistry | Market-maker registration | [0xF7560A4DC7f3F9043Ebb3Dfd776D3bD96e104399](https://bscscan.com/address/0xF7560A4DC7f3F9043Ebb3Dfd776D3bD96e104399#code) |
| FeeVault | Protocol fee collection and split | [0x62998B9c94Fc503DcfCf52e100bd717AB441Ac64](https://bscscan.com/address/0x62998B9c94Fc503DcfCf52e100bd717AB441Ac64#code) |
| ReferralRegistry | Referral relationships | [0x8d1bBdA93Fb19877122030FdD7bdDBA28e799AdB](https://bscscan.com/address/0x8d1bBdA93Fb19877122030FdD7bdDBA28e799AdB#code) |
| USDT | Quote token (BSC-USD) | [0x55d398326f99059fF775485246999027B3197955](https://bscscan.com/address/0x55d398326f99059fF775485246999027B3197955) |

Governance: all six SorDex contracts are owned by one Safe multisig, [0x62Ef8fccA1C11da70DD1C4F5a6b7878fbBB5Be24](https://bscscan.com/address/0x62Ef8fccA1C11da70DD1C4F5a6b7878fbBB5Be24) (3 of 4 signers).

## Features

- Spot trading with limit and market orders against the on-chain order book and signed market-maker quotes
- Non-custodial by design: orders lock funds in the contract, and fills settle atomically to the wallet
- Quick Trade (swap) with a minimum-received guarantee
- Token listing for project teams, including hosted market making with per-pair strategies and budgets
- Market makers keep funds in their own address and quote through the API; the signing key can never withdraw (see the integration guide)
- Fee-on-transfer token support, with the tax shown before you trade
- Safety controls: a timelock on sensitive parameter changes (48 hours for fund-related, 3 days for address changes, 1 hour for other settings), an immediate pause for emergencies, and a hard cap on protocol fees
- Account overview: balances, open orders, fill history, PnL
- English and Chinese; dark and light themes

## Project structure

```
public/
  index.html            single-page app shell
  app.js                application logic (routing, trading, wallet, i18n)
  app.css, v2.css       styles (v2.css also contains the light theme)
  theme-init.js         applies the saved theme before first paint
  config.js             contract addresses and chain settings
  api.html, api-lang.js public API documentation
  reclaim-legacy.*      asset recovery page for previous contract versions
  viem.js               bundled viem (see "Rebuilding viem.js")
scripts/
  dev-server.mjs        local static server with API proxy
  build-viem.mjs        rebuilds public/viem.js
```

## Run locally

Requires Node.js 18 or later.

```bash
git clone https://github.com/sordexpro/SorDex.git
cd SorDex
npm run dev
```

Open http://localhost:8080. The dev server serves `public/` and proxies `/api`, `/ws` and `/rpc` to the production backend at https://sordex.io. To use another backend, set `UPSTREAM`:

```bash
UPSTREAM=https://your-backend.example PORT=3000 npm run dev
```

Any static web server works in production, as long as:

- unknown paths fall back to `index.html` (the app uses client-side routes such as `/trade` and `/pool`);
- `/api`, `/ws` and `/rpc` are routed to a SorDex backend.

## Rebuilding viem.js

```bash
npm install
npm run build:viem
```

## Market makers

Market makers keep funds in their own address and quote through the API. See [docs/MARKET_MAKER_INTEGRATION.md](docs/MARKET_MAKER_INTEGRATION.md) for the contract calls (allowances, signing address, price range) and how to get an API key.

## Security

Please do not report security vulnerabilities through public issues. See [SECURITY.md](SECURITY.md).

## License

The source code in this repository is licensed under the [GNU General Public License v3.0](LICENSE).

`public/viem.js` bundles [viem](https://github.com/wevm/viem) and its dependencies. Each keeps its own MIT license; the license notices are preserved in the file.

### Trademarks

The SorDex name, the SORDEX logo (`public/logo.png`, `public/logo-dark.png`) and related brand assets are **not** licensed under the GPL. You may not use them to identify a fork, a derivative work or any other product or service. If you deploy your own version of this code, remove or replace them.

---

## 中文说明

SorDex 是 BNB Smart Chain（BSC）上的非托管现货订单簿 DEX，本仓库包含网页前端、公开的合约地址和做市商接入文档。

挂单时资产锁在链上订单簿里，每笔成交都原子结算回用户钱包。平台从不持有用户资金，所有交易都在浏览器里生成，由用户自己的钱包签名。

**本地运行**（需要 Node.js 18 或更高版本）：

```bash
git clone https://github.com/sordexpro/SorDex.git
cd SorDex
npm run dev
```

然后打开 http://localhost:8080。开发服务器默认把 `/api`、`/ws`、`/rpc` 转发到 https://sordex.io；要换成别的后端，设置 `UPSTREAM` 环境变量。

**合约地址**：BSC 主网（链 ID 56），全部已在 BscScan 验证，地址见上方表格和 `public/config.js`。所有合约的所有者是同一个 Safe 多签（3/4）。敏感参数修改有时间锁：和资金有关 48 小时，修改地址 3 天，其他配置 1 小时。

**许可证**：代码采用 GPL-3.0。SorDex 名称和 SORDEX Logo 不在许可范围内，不得用于标识分叉或衍生产品。

**做市商接入**：合约调用参数和 API Key 领取方法见 [docs/MARKET_MAKER_INTEGRATION.md](docs/MARKET_MAKER_INTEGRATION.md)。

**安全问题**：请不要在公开 Issue 里提交，见 [SECURITY.md](SECURITY.md)。
