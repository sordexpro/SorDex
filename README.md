# SorDex

[SorDex](https://sordex.io) is a non-custodial spot order-book DEX built on **BNB Smart Chain (BSC)**. This repository contains the web frontend, the public contract addresses, the whitepaper page and the market-maker integration guide.

Orders lock assets in the on-chain order book, and every fill settles atomically back to the trader's wallet. The platform never holds user funds: every transaction is built in the browser and signed by the user's own wallet.

On top of the main spot order book, SorDex provides an on-chain limit-order and swap suite for major tokens, an IEO launchpad, Token Studio for token issuance, staking dividends, trading mining, a non-withdrawable market-making treasury and a public transaction API.

[中文说明](#中文说明) · [Whitepaper](https://sordex.io/whitepaper.html) · [API reference](https://sordex.io/api.html)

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

BNB Smart Chain mainnet (chain ID 56). All contracts listed below are verified on BscScan. The addresses used by the main trading UI are also in `public/config.js`; the full per-module list is in `https://sordex.io/api.html`.

### Exchange (core spot order book)

| Contract | Role | Address |
|---|---|---|
| SorDexExchange | Locked-order book, matching and settlement. Token allowances go here | [0x00b22f9D45238D24015Bafc4034F73d7b916589F](https://bscscan.com/address/0x00b22f9D45238D24015Bafc4034F73d7b916589F#code) |
| QuoteGuard | Signed-quote cancellation, signing agents, price ranges, custody mode | [0x0E12Cb87Fb1c5Ec2E8b95E939E6D2f210fA9d423](https://bscscan.com/address/0x0E12Cb87Fb1c5Ec2E8b95E939E6D2f210fA9d423#code) |
| ListingRegistry | Pair listing, fees and token metadata | [0xd272476c7AB05804a0057F1bcddF03Fe72315400](https://bscscan.com/address/0xd272476c7AB05804a0057F1bcddF03Fe72315400#code) |
| MarketMakerRegistry | Market-maker registration | [0x687E0885500546927c55E8a1D34abAd17289C719](https://bscscan.com/address/0x687E0885500546927c55E8a1D34abAd17289C719#code) |
| FeeVault | Protocol fee collection and split | [0x981cE91c6934027A95bF7F029536cb7a2681B91a](https://bscscan.com/address/0x981cE91c6934027A95bF7F029536cb7a2681B91a#code) |
| ReferralRegistry | Referral relationships | [0x615FE43d3eCa679adC924c30e81345A4505f49D6](https://bscscan.com/address/0x615FE43d3eCa679adC924c30e81345A4505f49D6#code) |
| USDT | Quote token (BSC-USD) | [0x55d398326f99059fF775485246999027B3197955](https://bscscan.com/address/0x55d398326f99059fF775485246999027B3197955#code) |

### Major tokens: on-chain limit orders and swaps

Shared settlement layer for limit orders on 63 major pairs, routed to PancakeSwap V2/V3 through allowlisted adapters.

| Contract | Role | Address |
|---|---|---|
| FeeManager | Protocol fee and fixed execution fee settings, keeper surplus share | [0x2a159de62a62b12a05a95b471f44984a4aef45f0](https://bscscan.com/address/0x2a159de62a62b12a05a95b471f44984a4aef45f0#code) |
| AdapterRegistry | Allowlist of DEX adapters | [0xc31b6a0c0cebd59671d942b8922a94819da9b577](https://bscscan.com/address/0xc31b6a0c0cebd59671d942b8922a94819da9b577#code) |
| PancakeV2Adapter | PancakeSwap V2 adapter | [0x045866186e28083c0fa9394eb50fc6f10bcdd7d1](https://bscscan.com/address/0x045866186e28083c0fa9394eb50fc6f10bcdd7d1#code) |
| PancakeV3Adapter | PancakeSwap V3 adapter | [0x1e007d207371c17270834b88d39493dd1a7fb571](https://bscscan.com/address/0x1e007d207371c17270834b88d39493dd1a7fb571#code) |
| Settlement | Shared settlement: minimum output, balance checks, fee split | [0x26dbfa31ad975e4625f290b9d84f72e2686d8669](https://bscscan.com/address/0x26dbfa31ad975e4625f290b9d84f72e2686d8669#code) |
| EscrowOrderBook | Limit orders with funds locked in the contract | [0x096b54bab803fdab3d6df39361bf22d1c5f06142](https://bscscan.com/address/0x096b54bab803fdab3d6df39361bf22d1c5f06142#code) |
| SignatureOrderBook | Signed limit orders (EIP-712, funds stay in the wallet) | [0x806c2a34d3cb3e247b4cdaceef7681562d467337](https://bscscan.com/address/0x806c2a34d3cb3e247b4cdaceef7681562d467337#code) |
| SwapRouter | Direct and split-route swaps with native BNB support | [0xc87e01cf1c95324d7856edf84efb40e4e39f0102](https://bscscan.com/address/0xc87e01cf1c95324d7856edf84efb40e4e39f0102#code) |

### IEO launchpad

| Contract | Role | Address |
|---|---|---|
| SorDexIEO | Token launch, sale rounds, claims, tax vaults and dividends | [0x0b18102Fa10f6a8F1e0d8085E1E02642cCb401db](https://bscscan.com/address/0x0b18102Fa10f6a8F1e0d8085E1E02642cCb401db#code) |
| IEO PoolManager | Holds and seeds the post-sale liquidity on SorDexExchange | [0x9f23FeCb438e95Ee14C5d26e5F96Db8C358C699f](https://bscscan.com/address/0x9f23FeCb438e95Ee14C5d26e5F96Db8C358C699f#code) |

### Token Studio, staking, trading mining and treasury

| Contract | Role | Address |
|---|---|---|
| TokenStudio | Token creation (standard and tax tokens) and binding of IEO, staking, mining and treasury buckets | [0xd1F733134CEA3dd4Ff6017aBcFB6c3D4bC42B3eE](https://bscscan.com/address/0xd1F733134CEA3dd4Ff6017aBcFB6c3D4bC42B3eE#code) |
| StakingFactory | Creates staking dividend campaigns | [0xc559fd352f8f5b9b80112598db286106c137f73b](https://bscscan.com/address/0xc559fd352f8f5b9b80112598db286106c137f73b#code) |
| StakingOracle | PancakeSwap V2 reserve price source for USD thresholds | [0x88db5720f9b0cb882e4923a239c3e2d14f3e9866](https://bscscan.com/address/0x88db5720f9b0cb882e4923a239c3e2d14f3e9866#code) |
| MiningFactory | Creates and registers trading mining campaigns | [0x1aaa55f814d25f5b042ea738d99f2467c6a2e36a](https://bscscan.com/address/0x1aaa55f814d25f5b042ea738d99f2467c6a2e36a#code) |
| TreasuryFactory | Creates non-withdrawable market-making treasuries | [0x8a3c07f6bb4eb53bdc4472268800a670682f2499](https://bscscan.com/address/0x8a3c07f6bb4eb53bdc4472268800a670682f2499#code) |

Governance: the platform contracts are controlled by one Safe multisig, [0x62Ef8fccA1C11da70DD1C4F5a6b7878fbBB5Be24](https://bscscan.com/address/0x62Ef8fccA1C11da70DD1C4F5a6b7878fbBB5Be24) (3 of 4 signers). ReferralRegistry and the IEO PoolManager have no owner: each is bound once to its contract and cannot be changed afterwards. Sensitive parameters are timelocked (48 hours for fund-related settings, 3 days for address changes, 1 hour for other settings) and hard caps are enforced in the contracts.

## Whitepaper

The complete platform mechanics are described in the bilingual whitepaper: https://sordex.io/whitepaper.html (also `public/whitepaper.html`). It covers spot trading, limit orders and swaps for major tokens, IEO, Token Studio, staking dividends, trading mining, market making and treasury, referrals and campaigns, the public API, security and risks.

## Public API

Every action on SorDex, including spot orders, listing, market-making books, the IEO launchpad, Token Studio, staking, trading mining and treasury operations, can be built through the public transaction API. The API returns ready-to-sign calls (also as a Safe batch or EIP-5792 bundle) and simulates them first, so a failing call comes back with a readable reason instead of a reverted transaction. The API never signs or holds funds. Full reference: https://sordex.io/api.html (also `public/api.html`).

## Features

- Spot trading with limit and market orders against the on-chain order book and signed market-maker quotes
- On-chain limit orders and split-route swaps for 63 major tokens, settled through PancakeSwap V2/V3 adapters
- Non-custodial by design: orders lock funds in the contract, and fills settle atomically to the wallet
- Quick Trade (swap) with a minimum-received guarantee
- Token listing for project teams, including hosted market making with per-pair strategies and budgets
- IEO launchpad: launch a token with sale rounds, whitelists, vesting and optional transfer tax, then go straight to trading on SorDex
- Token Studio: create a standard or tax token and bind it to IEO, staking, trading mining and treasury
- Staking dividends: daily settlements from a project-funded pool, with withdrawal requests and optional USD thresholds
- Trading mining: project-funded campaigns with volume-rebate or fixed daily pool rules, daily Merkle roots, challenge windows and on-chain claims
- Non-withdrawable market-making treasury with allowlisted outflow modules and per-trader sub-accounts
- Public transaction API with simulation for every action
- Market makers run separate books per pair, keep funds in their own wallet or deposit them, and quote through the API; signing keys can never withdraw (see the integration guide)
- Fee-on-transfer token support, with the tax shown before you trade
- Safety controls: timelocks on sensitive parameter changes and hard caps on protocol fees and taxes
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
  whitepaper.html, whitepaper-lang.js  platform whitepaper (Chinese and English)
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

Market makers quote through the API from books they set up on chain. See [docs/MARKET_MAKER_INTEGRATION.md](docs/MARKET_MAKER_INTEGRATION.md) for the overview and https://sordex.io/api.html for every contract call and how to get an API key.

## Security

Please do not report security vulnerabilities through public issues. See [SECURITY.md](SECURITY.md).

## License

The source code in this repository is licensed under the [GNU General Public License v3.0](LICENSE).

`public/viem.js` bundles [viem](https://github.com/wevm/viem) and its dependencies. Each keeps its own MIT license; the license notices are preserved in the file.

### Trademarks

The SorDex name, the SORDEX logo (`public/logo.png`, `public/logo-dark.png`) and related brand assets are **not** licensed under the GPL. You may not use them to identify a fork, a derivative work or any other product or service. If you deploy your own version of this code, remove or replace them.

---

## 中文说明

SorDex 是 BNB Smart Chain（BSC）上的非托管现货订单簿 DEX，本仓库包含网页前端、公开的合约地址、白皮书页面和做市商接入文档。

挂单时资产锁在链上订单簿里，每笔成交都原子结算回用户钱包。平台从不持有用户资金，所有交易都在浏览器里生成，由用户自己的钱包签名。

除主站现货订单簿外，SorDex 还提供主流币链上限价单与聚合兑换、IEO 发射台、发币工坊（Token Studio）、质押分红、交易挖矿、不可提现的做市金库和公开交易 API。

**白皮书**：完整平台玩法见中英文白皮书 https://sordex.io/whitepaper.html（本仓库 `public/whitepaper.html`），内容包括现货交易、主流币限价单与兑换、IEO、发币工坊、质押分红、交易挖矿、做市与做市金库、返佣与活动、开放 API、安全治理和风险提示。

**本地运行**（需要 Node.js 18 或更高版本）：

```bash
git clone https://github.com/sordexpro/SorDex.git
cd SorDex
npm run dev
```

然后打开 http://localhost:8080。开发服务器默认把 `/api`、`/ws`、`/rpc` 转发到 https://sordex.io；要换成别的后端，设置 `UPSTREAM` 环境变量。

**合约地址**：BSC 主网（链 ID 56），全部已在 BscScan 验证，地址见上方各表、`public/config.js` 和 https://sordex.io/api.html。

- 主站现货订单簿：SorDexExchange、QuoteGuard、ListingRegistry、FeeVault、ReferralRegistry、MarketMakerRegistry，计价币为真实 USDT。
- 主流币限价单与兑换：FeeManager、AdapterRegistry、PancakeSwap V2/V3 适配器、Settlement、EscrowOrderBook、SignatureOrderBook、SwapRouter，覆盖 63 个主流币对。
- IEO 发射台：SorDexIEO 与 IEO PoolManager，支持多种定价玩法、白名单、线性释放和可选转账税，募集结束后由 PoolManager 在主站建立流动性。当前主网基础玩法服务费为募集额的 1%，失败退款的轮次不收费。
- 发币工坊、质押、挖矿、金库：TokenStudio、StakingFactory、StakingOracle、MiningFactory、TreasuryFactory。

**治理**：平台合约的管理员统一为同一个 Safe 多签（3/4，`0x62Ef8fccA1C11da70DD1C4F5a6b7878fbBB5Be24`）。ReferralRegistry 和 IEO PoolManager 没有所有者，部署时一次性绑定，之后不可更改。敏感参数修改有时间锁：和资金有关 48 小时，修改地址 3 天，其他配置 1 小时；协议费率和税率在合约中有硬上限。

**公开 API**：所有操作（现货下单撤单、上币、做市行配置、IEO 的发币、认购、撤回、结算、领取、税费和分红，以及发币工坊、质押、交易挖矿、做市金库操作）都能通过公开交易 API 生成待签名的调用，支持 Safe 批量和 EIP-5792 格式，并先做模拟，失败时直接返回可读的原因。API 不签名、不碰资金。完整文档见 https://sordex.io/api.html。

**许可证**：代码采用 GPL-3.0。SorDex 名称和 SORDEX Logo 不在许可范围内，不得用于标识分叉或衍生产品。

**做市商接入**：合约调用参数和 API Key 领取方法见 [docs/MARKET_MAKER_INTEGRATION.md](docs/MARKET_MAKER_INTEGRATION.md)。

**安全问题**：请不要在公开 Issue 里提交，见 [SECURITY.md](SECURITY.md)。
