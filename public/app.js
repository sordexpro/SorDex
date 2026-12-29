import {
  createPublicClient, createWalletClient, custom, http, parseUnits, formatUnits,
  parseAbi, privateKeyToAccount, generatePrivateKey, encodeFunctionData,
} from '/viem.js';

const CONFIG = {
  rpc: window.__SORDEX__.rpc,
  book: window.__SORDEX__.book,
  listing: window.__SORDEX__.listing,
  feeVault: window.__SORDEX__.feeVault,
  settler: window.__SORDEX__.settler,
  router: window.__SORDEX__.router,

  exchange: window.__SORDEX__.exchange || window.__SORDEX__.book,
  vault: window.__SORDEX__.vault,
  mmRegistry: window.__SORDEX__.mmRegistry,
  quoteToken: window.__SORDEX__.quoteToken,
  mmHost: window.__SORDEX__.mmHost,
  chainId: window.__SORDEX__.chainId,

  apiBase: window.__SORDEX__.apiBase || '/api',
};

const CHAIN = {
  id: CONFIG.chainId,
  name: CONFIG.chainId === 56 ? 'BNB Smart Chain' : CONFIG.chainId === 97 ? 'BSC Testnet' : ('Chain ' + CONFIG.chainId),
  nativeCurrency: { name: 'BNB', symbol: 'BNB', decimals: 18 },
  rpcUrls: { default: { http: [ (typeof location !== 'undefined' ? location.origin : '') + CONFIG.rpc ] } },
};

const api = (path) => CONFIG.apiBase + path;

const QUOTE_T = '(address maker,uint32 book,uint256 pairId,uint8 side,uint256 priceNum,uint256 priceDen,uint256 baseQty,uint64 issuedAt,uint64 epoch,uint64 expiry,uint256 salt,bool postOnly)';
const REF_T = `(uint8 kind,uint256 id,${QUOTE_T} q,bytes sig)`;
const bookAbi = parseAbi([
  `function placeOrder((uint256 pairId,uint8 side,uint256 qty,uint256 priceNum,uint256 priceDen,uint64 expiry,uint256 deadline,uint256 minTakeOut) pp,${REF_T}[] takeFirst) returns (uint256 id, uint256 filled)`,
  `function take((uint256 pairId,bool takerBuys,uint256 maxBaseQty,uint256 limitNum,uint256 limitDen,uint256 minTakerOut,uint256 deadline,uint256 minBaseFill,uint256 maxPayIn) tp,${REF_T}[] refs) returns (uint256)`,

  `function placeOrderNative((uint256 pairId,uint8 side,uint256 qty,uint256 priceNum,uint256 priceDen,uint64 expiry,uint256 deadline,uint256 minTakeOut) pp,${REF_T}[] takeFirst) payable returns (uint256 id, uint256 filled)`,
  `function takeNative((uint256 pairId,bool takerBuys,uint256 maxBaseQty,uint256 limitNum,uint256 limitDen,uint256 minTakerOut,uint256 deadline,uint256 minBaseFill,uint256 maxPayIn) tp,${REF_T}[] refs) payable returns (uint256)`,
  'function cancelOrder(uint256 id)',
  'function amendOrder(uint256 id, uint256 newPriceNum, uint256 newPriceDen, uint256 newQty, uint256 deadline)',
  'function getOrder(uint256 id) view returns ((uint256 id, address owner, uint256 pairId, uint8 side, uint256 priceNum, uint256 priceDen, uint256 originalBaseQty, uint256 remainingBaseQty, uint256 lockedQuote, uint64 createdSeq, uint64 expiry, uint16 feeBps, uint16 makerFeeBps, uint16 buyTaxBps, uint16 sellTaxBps, address taxRecipient, uint8 status))',
  'function orderCount() view returns (uint256)',
  'function requiredQuoteLock(uint256 baseQty, uint256 priceNum, uint256 priceDen, uint16 feeBps, uint16 buyTaxBps) pure returns (uint256)',
]);
const ZERO_ADDR = '0x0000000000000000000000000000000000000000';
const EMPTY_QUOTE = { maker: ZERO_ADDR, book: 0, pairId: 0n, side: 0, priceNum: 0n, priceDen: 0n, baseQty: 0n, issuedAt: 0n, epoch: 0n, expiry: 0n, salt: 0n, postOnly: false };
const erc20Abi = parseAbi([
  'function balanceOf(address) view returns (uint256)',
  'function allowance(address,address) view returns (uint256)',
  'function approve(address,uint256) returns (bool)',
  'function decimals() view returns (uint8)',
]);

const vaultAbi = parseAbi([
  'function deposit(uint256 pairId, address token, uint256 amount)',
  'function deposit2(uint256 pairId, address tokenA, uint256 amtA, address tokenB, uint256 amtB)',
  'function availableOf(address mm, uint256 pairId, address token) view returns (uint256)',
  'function withdraw(uint256 pairId, address token, uint256 amount)',
  'function withdraw2(uint256 pairId, address tokenA, uint256 amtA, address tokenB, uint256 amtB)',
]);

const quotingPauseAbi = parseAbi([
  'function quotingPaused(address maker) view returns (bool)',
  'function setQuotingPaused(address maker, bool paused)',
]);

const settlerCancelAbi = parseAbi([
  'function cancelQuoteUpTo(uint256 newMinNonce)',
  'function minValidNonce(address) view returns (uint256)',
]);

const settlerAgentAbi = parseAbi([
  'function setAgent(address agent, uint64 expiry)',
  'function setHost(address host, uint64 expiry)',
  'function makerHost(address) view returns (address host, uint64 expiry)',
  'function isAuthorizedAgent(address maker, address agent) view returns (bool)',
  'function agentExpiry(address, address) view returns (uint64)',
]);

const settlerCustodyAbi = parseAbi([
  'function setCustody(uint8 mode)',
  'function makerCustody(address) view returns (uint8)',
]);
const settlerBandAbi = parseAbi([
  'function setPriceBand(uint256 pairId, uint256 minNum, uint256 minDen, uint256 maxNum, uint256 maxDen)',
  'function makerBand(address, uint256) view returns (uint256 minNum, uint256 minDen, uint256 maxNum, uint256 maxDen, bool set)',
]);

const settlerCapAbi = parseAbi([
  'function setAgentCap(uint256 pairId, uint128 maxSellBase, uint128 maxBuyQuote, uint32 window)',
  'function agentCap(address, uint256) view returns (uint128 maxSellBase, uint128 maxBuyQuote, uint128 usedSellBase, uint128 usedBuyQuote, uint32 window, uint64 windowStart)',
]);

let POOL_CAP_ENABLED = false;
let POOL_BAND_ON_LIST = false;
let POOL_CAP_BPS = 500n;
let POOL_CAP_WINDOW = 900;
let MARKET_SLIP_BPS = 100;
let TX_DEADLINE_SEC = 600;
let POOL_MIN_QUOTE = 0.001;

async function loadWebParams() {
  try {
    const p = await fetch(api('/params'), { cache: 'no-store' }).then((r) => (r.ok ? r.json() : {}));

    const num = (v, d, lo = 0, hi = Infinity, key = '') => {
      if (v === undefined || v === null) return d;
      const n = Number(v);
      if (Number.isFinite(n) && n > 0 && n >= lo && n <= hi) return n;
      console.error('[params] 参数超出允许范围，已用默认值：', key, v);
      return d;
    };
    if (typeof p.poolCapEnabled === 'boolean') POOL_CAP_ENABLED = p.poolCapEnabled;
    if (typeof p.poolBandOnList === 'boolean') POOL_BAND_ON_LIST = p.poolBandOnList;
    POOL_CAP_BPS = BigInt(Math.floor(num(p.poolCapBps, Number(POOL_CAP_BPS), 1, 10000, 'poolCapBps')));
    POOL_CAP_WINDOW = Math.floor(num(p.poolCapWindowSec, POOL_CAP_WINDOW, 60, 2592000, 'poolCapWindowSec'));
    POOL_BAND_FACTOR = num(p.poolBandFactor, POOL_BAND_FACTOR, 1.1, 1000, 'poolBandFactor');
    if (Number.isInteger(Number(p.agentTtlDays)) && Number(p.agentTtlDays) >= 0 && Number(p.agentTtlDays) <= 3650) AGENT_TTL_DAYS = Number(p.agentTtlDays);
    else if (p.agentTtlDays !== undefined) console.error('[params] 参数超出允许范围，已用默认值：', 'agentTtlDays', p.agentTtlDays);
    MARKET_SLIP_BPS = num(p.marketSlipBps, MARKET_SLIP_BPS, 1, 5000, 'marketSlipBps');
    TX_DEADLINE_SEC = Math.floor(num(p.txDeadlineSec, TX_DEADLINE_SEC, 60, 3600, 'txDeadlineSec'));
    POOL_MIN_QUOTE = num(p.poolMinQuoteNotional, POOL_MIN_QUOTE, 0.001, 1000, 'poolMinQuoteNotional');
    const sd = num(p.swapDefaultSlipBps, 0, 1, 5000, 'swapDefaultSlipBps');
    if (sd) {
      swapSlipBps = sd;
      for (const b of document.querySelectorAll('#swapSlip button')) b.classList.toggle('on', Number(b.dataset.slip) === sd);
    }
  } catch {}
}

async function agentCapWindow(pairId) {
  try { const c = await pub.readContract({ address: CONFIG.settler, abi: settlerCapAbi, functionName: 'agentCap', args: [account, BigInt(pairId)] }); return Number(c[4]); } catch { return 0; }
}

const listingCreateAbi = parseAbi([
  'function createPair(address base, uint256 tickNum, uint256 tickDen, uint256 minBaseQty, uint256 minNotional, uint64 openTime) payable returns (uint256)',
  'function pairCount() view returns (uint256)',
  'function createFee() view returns (uint256)',
  'function quoteToken() view returns (address)',
  'event PairCreated(uint256 indexed pairId, address indexed base, address indexed creator, uint64 openTime)',

  'error PairExists()',
  'error NotContract()',
  'error BadFee()',
  'error ZeroAddress()',
  'error BadTick()',
  'error OpenTooFar()',
  'error BadParams()',
]);

const LISTING_ERR_KEY = {
  PairExists: 'wiz.errExists', NotContract: 'wiz.errNotContract', BadFee: 'wiz.errBadFee',
  ZeroAddress: 'wiz.errZeroAddr', BadTick: 'wiz.errBadTick', OpenTooFar: 'wiz.errOpenTooFar', BadParams: 'wiz.errBadParams',
};

const LISTING_ERR_SELECTOR = {
  '0x3d77e891': 'wiz.errExists', '0x6f7c43f1': 'wiz.errNotContract', '0x917f1a53': 'wiz.errBadFee',
  '0xd92e233d': 'wiz.errZeroAddr', '0xbad690b4': 'wiz.errBadTick', '0x8f012ea9': 'wiz.errOpenTooFar', '0x019af637': 'wiz.errBadParams',
};
function listingErrMsg(e) {
  const name = e?.cause?.data?.errorName || e?.cause?.cause?.data?.errorName || e?.data?.errorName || '';
  if (LISTING_ERR_KEY[name]) return t(LISTING_ERR_KEY[name]);
  const hay = (() => { try { return JSON.stringify(e?.cause ?? ''); } catch { return ''; } })()
    + ' ' + (e?.details || '') + ' ' + (e?.shortMessage || '') + ' ' + (e?.message || '');
  const sels = hay.match(/0x[0-9a-fA-F]{8}/g);
  if (sels) for (const s of sels) { const k = LISTING_ERR_SELECTOR[s.toLowerCase()]; if (k) return t(k); }
  return t('wiz.errSimFail');
}

function txErrMsg(e, fallback) {
  if (e?.userMsg) return e.userMsg;
  const hay = ((e?.shortMessage || '') + ' ' + (e?.message || '') + ' ' + (e?.details || '') + ' ' + (e?.code || '')).toLowerCase();
  if (/user rejected|user denied|rejected the request|4001|denied transaction/.test(hay)) return t('pool.userRejected');
  if (hay.includes('0x3482428a') || hay.includes('nothingfilled')) return t('order.noFill');
  if (hay.includes('0xbb2875c3') || hay.includes('insufficientoutput')) return t('order.slippage');
  if (hay.includes('0xbd750b82') || hay.includes('excessiveinput')) return t('order.slippage');
  return fallback || t('pool.opFail');
}

function mmxErrMsg(status, j) {
  if (j && j.code === 'HOST_NOT_AUTHORIZED') return t('mmx.errHostAuth');
  if (j && j.code === 'HOST_SIGNER_NOT_REGISTERED') return t('mmx.errHostDown');
  if (j && j.code === 'CAP_REQUIRED') return t('mmx.errCapRequired');
  if (j && j.code === 'BAND_REQUIRED') return t('mmx.errBandRequired');
  if (lang === 'zh' && j && typeof j.error === 'string' && /[\u4e00-\u9fa5]/.test(j.error)) return j.error;
  if (status === 403) return t('mmx.errBanned');
  if (status === 429) return t('mmx.errLimit');
  if (status === 401 || status === 409) return t('mmx.errSig');
  if (status === 400) return t('mmx.errBadInput');
  return t('mmx.issueFail');
}

async function waitOk(hash) {
  const rc = await pub.waitForTransactionReceipt({ hash });
  if (rc.status !== 'success') throw Object.assign(new Error('tx-reverted'), { userMsg: t('tx.reverted') });
  return rc;
}

async function sendContractTx({ address, abi, functionName, args, account: from, gas, value }) {
  if (!wallet) throw Object.assign(new Error('wallet not connected'), { userMsg: t('pool.needWallet') });
  const data = encodeFunctionData({ abi, functionName, args: args ?? [] });
  const tx = { account: from || account, to: address, data };
  if (gas !== undefined) tx.gas = gas;
  if (value !== undefined && value !== 0n) tx.value = value;
  return await wallet.sendTransaction(tx);
}

const I18N = {
  zh: {
    'nav.trade': '交易', 'nav.markets': '行情', 'nav.home': '首页', 'title.home': '非托管现货订单簿',
    'nav.account': '账户', 'nav.poolList': '做市与 API · 上币', 'nav.apiDocs': 'API 文档', 'nav.mmKey': '做市商 · API Key',
    'chart.toggle': 'K线', 'acct.greenUpS': '绿涨', 'acct.redUpS': '红涨',
    'wallet.viewAccount': '查看我的资产', 'wallet.notConnected': '未连接钱包',
    'acct.guestTitle': '你的资产，始终在你自己的钱包里',
    'acct.guestDesc': 'SORDEX 不托管资金：没有充值和提现，挂单和做市资金锁在合约里，随时可以取回。连接钱包后，这里会汇总你的余额、委托和流动性。',
    'acct.p1': '资金不经过平台，成交一笔原子交割', 'acct.p2': '随时撤单、随时取回做市资金', 'acct.p3': '所有记录都可以在区块浏览器上核对',
    'acct.viewScan': '浏览器查看', 'acct.orders': '我的委托', 'acct.ordersN': '{n} 笔进行中', 'acct.apiKey': '做市商 API Key',
    'acct.colors': '涨跌颜色', 'theme.label': '外观', 'theme.dark': '深色', 'theme.light': '浅色', 'theme.toggle': '切换深色/浅色', 'acct.greenUp': '绿涨红跌', 'acct.redUp': '红涨绿跌',
    'home.badge': '无许可 · 链上订单簿', 'home.recommend2': '推荐行情', 'tk.fee': '手续费', 'tk.tx': '交易哈希',
    'mkt.lhPair': '交易对 / 24h 成交额', 'mkt.lhPrice': '价格 / 24h 涨跌', 'mkt.fee': '协议手续费', 'mkt.metaVal': '{n} 个交易对 · 计价 USDT',
    'mkt.note': '所有交易对协议手续费：吃单 0.30% · 挂单 0.10%。点一个交易对查看详情。', 'home.title1': '非托管', 'home.title2': '现货订单簿 DEX',
    'home.chk1': '非托管', 'home.chk2': '原子交割', 'home.chk3': '无充值提现',
    'home.qkPool': '添加流动性', 'home.qkSwap': '一步买卖，自动聚合最优价', 'home.qkPoolD': '一键上币，平台自动做市', 'home.qkMm': '零审核领取 API Key', 'home.qkApi': '行情与做市接口',
    'home.factTaker': '吃单手续费', 'home.factMaker': '挂单手续费', 'home.factQuote': '统一计价币', 'home.factDep': '充值和提现', 'home.factTx': '原子交割',
    'home.eyebrow': '为什么选 SORDEX', 'home.whyTitle': '无许可交易，不交出资产托管',
    'mkt.sub': '现货交易对，统一以 USDT 计价', 'mkt.dimFav': '自选', 'mkt.favEmpty': '还没有自选。在币种详情页点名称旁的星标即可加入自选。',
    'mkt.favAdd': '已加入自选', 'mkt.favDel': '已取消自选',
    'pp.title': '选择交易对', 'order.summary': '订单摘要', 'order.moreDetails': '更多明细', 'order.lessDetails': '收起明细', 'order.lPrice': '价格', 'order.lQty': '数量', 'order.lTotal': '成交额',
    't.vol24s': '24h量', 'book.lockedTag': '链上锁仓单', 'order.avbl': '可用', 'mkt.tapHint': '点一行切换交易对',
    'tab.assets': '资产', 'tab.lockNote': '挂单资产锁在合约里，成交或撤单前不会动',
    'pa.wallet': '钱包可用', 'pa.locked': '挂单锁定', 'pa.vault': '待提回', 'pa.book': '做市中',
    'acct.bookDeposit': '存在合约里，随时可取回', 'acct.bookWallet': '留在钱包里，已计入钱包可用', 'acct.bookN': '第 {n} 行', 'pa.needWallet': '连接钱包后查看本交易对的资产。',
    'ord.reprice': '改价', 'ord.cancel': '撤单', 'ord.repriceTitle': '修改委托', 'ord.newPrice': '新价格', 'ord.newQty': '数量（只能减少）',
    'ord.confirm': '确认修改', 'ord.amended': '委托已修改', 'ord.badQty': '数量需要大于 0，且不能超过剩余数量 {n}。', 'ord.samePx': '价格和数量都没有变化。', 'ord.amendCrossAsk': '新价格已经能和盘口上的对手单（{p}）直接成交了。改价不会先按盘口价成交，会按你的新价格成交，拿不到更好的价格。建议撤掉这一单再按新价格重新下单。仍要直接改价吗？', 'order.crossNoPlanAsk': '这笔限价单本来可以马上按盘口价成交，但盘口刚刚更新，这次没拿到可成交的对手单。继续的话会按你的限价直接挂单，可能按你的限价成交、拿不到更好的价格。要继续吗？', 'order.crossNoPlan': '已取消。盘口刚更新，请稍后再试。', 'book.srcBoth': '用户挂单 + 做市商报价', 'book.srcMm': '做市商报价', 'ord.wouldCross': '新价格已经能和盘口上的对手单直接成交了。改价不会先按盘口价成交，可能吃亏。请先撤掉这一单，再按新价格重新下单，系统会自动先按盘口的更优价格成交。',
    'ord.time': '时间', 'ord.remain': '剩余', 'ord.partial': '部分成交', 'ord.partialRefunded': '部分成交，剩余已退回', 'st.expiredOpen': '已到期，撤单取回',
    'swap.recent': '最近快捷交易', 'swap.route': '成交路径', 'swap.routeVal': '吃 {n} 档 · {src}', 'swap.srcMm': '做市商报价', 'swap.srcBook': '链上挂单', 'swap.srcBoth': '做市商报价 + 链上挂单',
    'acct.value': '资产估值 (USDT)', 'acct.today': '今日盈亏', 'acct.total': '累计盈亏',
    'acct.sTotal': '总收益', 'acct.sTrading': '交易', 'acct.sMm': '做市', 'acct.all': '全部',
    'acct.pnlNote': '按你在 SORDEX 的成交和做市记录计算，不含钱包外的转入转出。交易收益按平均成本法，做市收益 = 做市资金现值 − 净投入。',
    'acct.pnlEmpty': '还没有交易或做市记录，第一笔成交后这里会出现收益曲线。', 'acct.pnlSyncing': '正在同步做市记录，做市收益稍后更新。',
    'acct.tAssets': '资产', 'acct.tTrades': '成交', 'acct.tLiq': '流动性',
    'acct.colToken': '币种', 'acct.colTotal': '合计', 'acct.colValue': '估值',
    'acct.noOrders': '没有进行中的委托。', 'acct.noTrades': '还没有成交记录。', 'acct.noLiq': '还没有做市中的交易对。',
    'acct.roleTaker': '吃单', 'acct.roleMaker': '挂单', 'acct.roleMm': '做市', 'acct.vaultAvail': '以前存入、可提回', 'acct.vaultPending': '待提取',
    'acct.manage': '管理', 'acct.trade': '交易', 'acct.loading': '加载中…',
    'foot.product': '产品', 'foot.dev': '开发者', 'foot.reclaim': '历史合约资产取回', 'foot.terms': '计价币 USDT · 挂单 0.10% · 吃单 0.30%',
    'nf.title': '页面不存在', 'nf.desc': '你访问的页面不存在，可能是链接写错了，或者页面已经下线。', 'nf.home': '返回首页',
    'foot.api': 'API 文档', 'foot.mm': '成为做市商',
    'swap.balShort': '钱包里的 {sym} 不够，当前余额 {n}（买入还需加 {fee}% 手续费）。请减少金额。', 'swap.balShortSell': '钱包里的 {sym} 不够，当前余额 {n}。请减少数量。',
    'nav.list': '上币', 'nav.mm': '做市', 'nav.pool': '做市与 API', 'nav.mmpro': '做市商', 'nav.futures': '合约', 'nav.launchpad': '发射台', 'soon.toast': '敬请期待，功能正在开发中', 'nav.referral': '返佣', 'nav.api': 'API', 'nav.swap': '快捷交易', 'nav.whitepaper': '白皮书', 'nav.lang': '语言',
    'mmx.heroTitle': '成为 SORDEX 做市商', 'mmx.heroSub': '非托管、零审核、即时开通。用自己的资金地址签名领取 API Key，自建策略对接订单簿。',
    'mmx.f1t': '非托管', 'mmx.f1d': '资金始终锁在你自己的做市金库或钱包授权额度内，平台零提现权，撤回随时。',
    'mmx.f2t': 'maker 费率 0', 'mmx.f2d': '认证做市商挂单免协议费，只有吃单按普通费率。盘口越好，激励越高。',
    'mmx.f3t': '零审核即时开通', 'mmx.f3d': '资金地址签名即时领取 API Key，无需等待人工审核。随时自助轮换、更新 IP。',
    'mmx.f4t': '自建策略', 'mmx.f4d': '用 API 提交你自己的签名报价，完全掌控价格与节奏；也可用平台公开自动做市规则一键托管。',
    'mmx.flowTitle': '接入流程',
    'mmx.s1t': '准备资金', 'mmx.s1d': '资金放在 EOA 钱包，或放在合约金库 / 多签（无私钥）。',
    'mmx.s2t': '签名领取 Key', 'mmx.s2d': 'EOA 直接本地址签名；合约金库先 setAgent 授权一个签名地址，再用该地址代签。',
    'mmx.s3t': '配置 IP 白名单', 'mmx.s3d': '填入你的做市程序出口 IP 或网段，只有白名单内的 IP 能用这把 Key 报价。',
    'mmx.s4t': '对接 API 报价', 'mmx.s4d': '请求头带 x-mm-key 提交签名报价。接口文档见 API 页。',
    'mmx.applyTitle': '领取 API Key',
    'mmx.connectFirst': '请先连接钱包，再领取或管理你的 API Key。', 'mmx.connectBtn': '连接钱包',
    'mmx.maker': '资金地址（做市资金所在地址）',
    'mmx.tipContract': '检测到这是合约地址（金库 / 多签）。请先用冷钱包对它 setAgent 授权一个签名地址，再用该签名地址连接本页签名领取。',
    'mmx.tipEoaSelf': '这是你当前连接的钱包地址，可直接签名领取。',
    'mmx.tipEoaOther': '这是一个外部钱包地址。若要为它领取，请用该地址本人连接签名；若它是合约金库，请改用其授权的签名地址。',
    'mmx.ips': '允许的 IP / 网段（每行一个，支持 1.2.3.4 或 1.2.3.0/24）', 'mmx.myip': '填入我的当前出口 IP',
    'mmx.labelName': '名称（可选）', 'mmx.email': '邮箱（可选）',
    'mmx.issueBtn': '签名并领取 API Key',
    'mmx.keyWarn': '请立刻复制保存，这把 Key 只显示这一次，关闭后无法再次查看。', 'mmx.copy': '复制',
    'mmx.curStatus': '当前状态', 'mmx.curIps': '当前白名单', 'mmx.stActive': '已启用',
    'mmx.ipsHidden': '出于安全考虑不公开显示。如需修改，请在下方重新填写完整的白名单后提交。',
    'mmx.updateIpBtn': '更新 IP 白名单', 'mmx.rotateTip': '重新点「签名并领取」会轮换 Key，旧 Key 立即失效。',
    'mmx.needWallet': '请先连接钱包。', 'mmx.badMaker': '请填写有效的资金地址。', 'mmx.needIp': '请至少填写一个允许的 IP 或网段。',
    'mmx.signing': '请在钱包中完成签名…', 'mmx.submitting': '正在提交…', 'mmx.issued': 'API Key 已生成，请复制保存。',
    'mmx.ipUpdated': 'IP 白名单已更新。', 'mmx.issueFail': '领取失败，请稍后再试。', 'mmx.myipFail': '获取出口 IP 失败，请手动填写。',
    'pool.addTitle': '添加流动性', 'pool.quoteFixed': '计价币 USDT',
    'pool.tabAdd': '添加流动性', 'pool.tabMine': '我的流动性', 'pool.curToken': '代币',
    'pool.youPayBase': '投入代币', 'pool.youPayQuote': '投入 USDT', 'pool.bal': '余额 {n}', 'ui.max': '最大',
    'pool.addIntro': '填入代币合约地址，投入代币和等值 USDT，平台按公开规则自动把盘口铺好并长期维持。两边金额的比值就是开盘价；已上线的币则按当前盘口价自动配比。资金锁在你自己名下的做市金库，成交原子交割；平台托管方只能按规则替你挂单，转不走资金。',
    'pool.pmAuto': 'Pancake 价', 'pool.pmCustom': '自定义价格', 'pool.pmRatio': '按投入比例', 'pool.customPh': '输入你想要的价格', 'pool.refSrc': '已读取 PancakeSwap 上的价格：{p} USDT（池内约 {d} USDT），另一边数量会按这个价格自动配比。', 'pool.noRef': '没有找到可信的 PancakeSwap 价格。你可以按两边投入的比例定价，也可以自己输入一个价格。', 'pool.bookRef': '这个币在 SorDex 上已有盘口价，价格已锁定。PancakeSwap 参考价：{p} USDT。', 'pool.devWarn': '你设的价格与 PancakeSwap 价相差约 {p}%，价差过大容易被套利，请再确认一下。', 'pool.devConfirm': '你设的价格与 PancakeSwap 价相差约 {p}%。价差过大会被套利者低买高卖，让你的资金受损。确定要继续吗？', 'wrap.short': '你的 BNB 不够，需要保留一小部分 BNB 用来付网络手续费，请先充值 BNB。', 'wrap.wrapping': '正在把 BNB 换成交易用的 WBNB，请在钱包里确认…', 'wrap.unwrap': '换回 BNB', 'wrap.unwrapping': '正在换回 BNB…', 'wrap.unwrapFail': '换回 BNB 没有成功，请稍后再试。', 'pool.myTokens': '我的代币', 'pool.myTokensLoading': '正在读取你钱包里的代币…', 'pool.myTokensEmpty': '没有在你的钱包里找到可选的代币，可以直接粘贴合约地址。', 'pool.myTokensNeedWallet': '请先连接钱包，再选择钱包里的代币。', 'pool.myTokensFail': '暂时读不到钱包里的代币，请稍后再试，或直接粘贴合约地址。', 'pool.token': '代币合约地址', 'pool.detect': '识别', 'pool.tokenPh': '0x… 代币合约地址', 'pool.namePh': '名称',
    'pool.name': '名称', 'pool.symbol': '符号', 'pool.decimals': '精度', 'pool.quote': '计价币', 'pool.logo': 'Logo 链接',
    'pool.detecting': '正在识别币种…', 'pool.badAddr': '请填写有效的 BSC（BNB 智能链）代币合约地址。',
    'pool.modeCreate': '这是新币，你填入的代币与 USDT 数量的比值将作为开盘价。',
    'pool.modeAdd': '这个币已经上线，将按当前盘口价为它追加流动性。',
    'pool.tagNew': '新币上币', 'pool.tagAdd': '追加流动性', 'pool.tagResume': '待完成上币',
    'pool.priceInput': '上币价格（1 代币 = ? USDT）', 'pool.priceConfirm': '我已核对这个价格。托管做市会按它挂单，价格错了会被人低价买走。',
    'pool.refPancake': 'PancakeSwap 价 {p}', 'pool.refBook': '盘口参考价 {p}', 'pool.refTrade': '最近成交价 {p}', 'pool.refSep': '；', 'pool.refNone': '这个币暂时没有可参考的盘口价和成交价，请按你掌握的真实价格填写。',
    'pool.priceFar': '你填的价格和参考价相差超过 20%，请再核对一遍。盘口里也可能有人故意挂了偏离的单子，请以你掌握的真实价格为准。',
    'pool.priceNeed': '请先填写上币价格。', 'pool.priceConfirmNeed': '请先核对上币价格，并勾选下方的确认框。',
    'pool.subPriceTitle': '确认托管做市价格', 'pool.subPriceIntro': '这个交易对的上币还没走完。托管做市会按你确认的价格双边挂单。默认值取自你金库里两种币的存量比值，盘口价只作参考，盘口上可能有人故意挂了偏离的单子。', 'pool.subPriceOk': '确认价格，继续', 'pool.refVault': '金库存量比值 {p}',
    'pool.hostDiscTitle': '授权平台托管做市', 'pool.hostDiscIntro': '这一步授权平台托管方替你在盘口挂单。签名前请确认授权范围：', 'pool.hostDiscHost': '托管方地址', 'pool.hostDiscScope': '生效范围', 'pool.hostDiscScopeAll': '这个钱包地址名下的全部交易对',
    'pool.hostDiscTtl': '有效期', 'pool.hostDiscForever': '长期有效，直到你撤销', 'pool.hostDiscDays': '{d} 天', 'pool.hostDiscCap': '动用额度', 'pool.hostDiscCapOn': '每 {w} 分钟最多动用授权额度的 {p}%', 'pool.hostDiscCapOff': '按你给每个交易对设的预算和授权额度挂单',
    'pool.hostDiscBand': '价格范围', 'pool.hostDiscBandOn': '上币价的 1/{f} 到 {f} 倍', 'pool.hostDiscBandOff': '不限制价格',
    'pool.hostDiscNote': '托管方只能按报价规则替你挂单，转不走你的资金。你可以随时在"我的流动性"里暂停报价、重设价格范围或撤销授权。', 'pool.hostDiscCheck': '我已了解上面的授权范围', 'pool.hostDiscNeed': '请先勾选确认框。', 'pool.hostDiscOk': '继续签名', 'pool.hostDiscCancel': '取消',
    'pool.doneNoHost': '资金已注入，但托管做市暂时不可用，盘口还没有铺好。请稍后回到本页点"完成上币"。', 'mmx.errCapRequired': '平台要求先设置托管额度才能开启托管做市，请联系平台或稍后再试。', 'mmx.errBandRequired': '你是直接授权代理做市的，需要先为这个交易对设置价格带，代理签的报价才能成交。请先在做市商页设置价格带。', 'pool.setupCanceled': '已取消，没有发出任何交易。',
    'pool.rebandTitle': '确认价带中心价', 'pool.rebandIntro': '价带会设为这个价格的 1/{f} 到 {f} 倍，托管做市只会在这个范围内挂单。请按真实价格确认，不要直接照搬盘口价。', 'pool.rebandConfirm': '确认并重设价带', 'pool.rebandCancel': '取消',
    'pool.price': '中间价（1 代币 = ? USDT）', 'pool.createFee': '建对费（防止抢注，付给平台）',
    'pool.createFeeShort': '新币上币需要支付 {fee} BNB 建对费，另外还要少量 BNB 付网络手续费。你钱包里的 BNB 不够，请先充值。', 'pool.vaultBase': '池内代币可用', 'pool.vaultQuote': '池内 USDT 可用',
    'pool.baseAmt': '代币数量', 'pool.quoteAmt': 'USDT 数量',
    'pool.ratioHint': '填任一边，另一边按开盘价/当前盘口价自动算出。首次上币时，你填的两边金额比值就是开盘价。',
    'pool.pvLevels': '每侧铺单档数', 'pool.pvWidth': '盘口覆盖范围', 'pool.pvDepth': '双边投入（折 USDT）',
    'pool.pvHint': '档数、覆盖范围、每档厚度由投入金额按平台公开规则自动决定：投得越多盘口越厚、覆盖越宽。预览只是本地计算，不花 gas。',
    'pool.tooThin': '投入金额太小，撑不起有效盘口。请增加代币和 USDT 的投入数量。',
    'pool.balShortBase': '钱包里的 {sym} 不够，当前余额 {n}。请减少投入数量。',
    'pool.balShortQuote': '钱包里的 USDT 不够，当前余额 {n}。请减少投入数量。',
    'pool.levelsVal': '每侧 {n} 档', 'pool.widthVal': '±{p}%',
    'pool.needWallet': '请先连接钱包，再添加流动性。', 'pool.needToken': '请先填写并识别代币。',
    'pool.needAmt': '请输入要投入的代币和 USDT 数量。', 'pool.noContract': '上币合约未配置，暂时无法添加流动性。',
    'pool.notConfigured': '做市相关合约尚未配置，暂时无法添加流动性，请稍后再试或联系平台。',
    'pool.addBtn': '添加流动性并上币', 'pool.adding': '正在添加流动性，请在钱包中依次确认…',
    'pool.stCreating': '正在建对，请在钱包中确认…', 'pool.stCreated': '建对完成',
    'pool.stDepositing': '正在注入做市资金，请在钱包中确认…', 'pool.stDeposited': '资金已注入金库',
    'pool.stAuthorizing': '正在授权平台做市代理，请在钱包中确认…',
    'pool.stBanding': '正在设置做市价格带，请在钱包中确认…',
    'pool.stSigning': '钱包会依次自动弹出每一步，请逐一确认…', 'pool.stConfirming': '已提交，等待各笔上链确认…',
    'pool.bandFail': '做市价格带没能设置成功，上币尚未完成。资金已在金库里，请稍后在「我的流动性」里重试。',
    'pool.stSubscribing': '正在启动自动做市…', 'pool.done': '已完成，盘口即将铺好并长期维持。',
    'pool.stIndexing': '正在登记上币信息…', 'pool.subFail': '自动做市没能启动，上币尚未完成。资金已在金库里，请稍后在「我的流动性」里重试。', 'pool.metaFail': '上币信息登记失败，请稍后重试。', 'err.noWallet': '没有检测到浏览器钱包，请先安装钱包插件。', 'err.wrongNet': '请在钱包里切换到正确的网络。', 'err.connectFail': '钱包连接没有成功，请稍后再试。',
    'wallet.getIt': '前往官网下载', 'wallet.openingSite': '还没检测到 {n}，已为你打开官网，安装后刷新本页即可连接。', 'wallet.pickTitle': '选择钱包', 'wallet.pickHint': '连接即表示你同意使用该钱包签名交易。SorDex 不会保管你的私钥。', 'wallet.detected': '已检测到', 'wallet.injected': '浏览器钱包', 'wallet.scanQr': '手机扫码', 'wallet.switch': '切换钱包', 'wallet.wcOpening': '正在打开 WalletConnect…',
    'err.walletMissing': '没有检测到这个钱包，请先安装后再试。', 'err.walletRejected': '你在钱包里取消了连接，点“连接钱包”可以重新发起。', 'err.wcLib': '钱包连接组件还没加载好，请刷新页面后再试。', 'err.wcTimeout': '网络有点慢，连接超时了，请稍后再试。',
    'wallet.disconnected': '已断开钱包连接', 'book.clickFill': '点击填入价格', 'chart.source': '数据来源：链上成交', 'chart.candles': '根',
    'tax.buy': '买', 'tax.sell': '卖', 'order.noBookForMarket': '当前盘口没有报价，无法按市价成交，请改用限价单。', 'order.noCrossable': '当前盘口没有可成交的对手单。',
    'punct.comma': '，', 'ref.bindOk': '绑定成功', 'ref.claimOk': '领取成功', 'order.sizeUnit': '数量', 'order.failGeneric': '交易没有成功，请稍后再试。',
    'pool.detectFail': '暂时无法识别这个代币，请检查地址后再试。',
    'mmx.errBanned': '该做市地址已被平台停用，请联系平台处理。', 'mmx.errHostAuth': '还没有授权平台托管做市，请先完成"授权平台托管做市"这一步。', 'mmx.errHostDown': '平台托管服务正在维护，暂时无法开启托管做市，请稍后再试。', 'mmx.errLimit': '领取次数已达上限，请稍后再试或联系平台。', 'mmx.errSig': '签名没有通过，请重新签名。', 'mmx.errBadInput': '填写的信息有误，请检查后再提交。', 'pool.metaNotCreator': '只有创建这个交易对的钱包才能登记名称和图标。', 'pool.metaSkip': '名称和图标暂未登记，不影响做市，之后可以联系平台补登。',
    'ob.title': '上币进度', 'ob.needSign': '还需在钱包确认 {n} 次',
    'ob.stepCreate': '创建交易对', 'ob.stepIndex': '等待交易对上线',
    'info.section': '币种资料', 'info.edit': '编辑资料', 'info.editLink': '编辑币种资料', 'info.back': '币种详情', 'info.title': '币种资料',
    'info.newBanner': '上币已完成。现在可以补充币种资料，填写的内容会显示在币种详情页。也可以先跳过，之后随时回来填写。',
    'info.hint': '只有创建这个交易对的钱包可以修改。保存时会请你在钱包里签名，不花 gas。留空的项不会显示。',
    'info.name': '显示名称', 'info.namePh': '例如 Token Finance', 'info.logo': 'Logo 链接', 'info.desc': '项目简介',
    'info.descPh': '介绍项目做什么、代币用途、团队与路线图', 'info.website': '官网', 'info.twitter': 'X（Twitter）', 'info.telegram': 'Telegram',
    'info.discord': 'Discord', 'info.whitepaper': '白皮书', 'info.email': '联系邮箱', 'info.emailPh': '不公开，只有平台能看到，方便联系项目方',
    'info.xPh': 'https://x.com/… 或 @用户名', 'info.tgPh': 'https://t.me/… 或 @用户名',
    'info.emailKept': '已经填过邮箱。留空表示不修改。', 'info.save': '保存', 'info.later': '稍后再填',
    'info.logoUpload': '上传图片', 'info.logoUploading': '正在处理图片…', 'info.logoTip': '上传后会自动裁成正方形并缩放到 256x256，也可以直接填图片链接。', 'info.logoBadType': '只支持 PNG、JPG、WebP 图片，请重新选择。', 'info.logoTooBig': '图片太大了，请选择 5MB 以内的图片。', 'info.logoUploadFail': '图片上传没有成功，请换一张图片或稍后再试。', 'info.autoFilled': '名称和 Logo 已根据链上信息和公开代币库自动填入，请确认无误后再保存。', 'info.signing': '请在钱包里签名…', 'info.saving': '正在保存…', 'info.saved': '币种资料已更新',
    'info.empty': '项目方还没有填写币种资料。',
    'info.needWallet': '请先连接创建这个交易对的钱包，连接后才能修改。',
    'info.platformListed': '这个交易对由平台直接上架，资料由平台维护。如需修改，请联系平台。',
    'info.notCreator': '当前钱包不是这个交易对的创建钱包（创建钱包 {a}），只能查看。请切换到创建钱包后再修改。',
    'info.notCreatorShort': '只有创建这个交易对的钱包才能修改资料，请切换到创建钱包后再试。',
    'info.sigAgain': '签名已经失效，请再点一次保存重新签名。', 'info.tooFast': '操作太频繁，请稍等一分钟再试。',
    'info.badField': '有一项填写的格式不对，请检查后再保存。', 'info.saveFail': '保存没有成功，请稍后再试。', 'info.rejected': '你在钱包里取消了签名，资料没有保存。',
    'info.bad.logo': 'Logo 要填 https 开头的图片链接。', 'info.bad.website': '官网要填 https 开头的链接。', 'info.bad.whitepaper': '白皮书要填 https 开头的链接。',
    'info.bad.twitter': 'X（Twitter）要填 x.com 链接或 @用户名。', 'info.bad.contactTg': 'Telegram 要填 t.me 链接或 @用户名。',
    'info.bad.discord': 'Discord 要填 discord.gg 开头的邀请链接。', 'info.bad.contactEmail': '邮箱格式不对，请检查一下。', 'info.bad.description': '项目简介不能超过 2000 字。', 'ob.stepApproveBase': '授权代币', 'ob.stepApproveQuote': '授权 USDT', 'ob.stepDeposit': '注入做市资金', 'ob.stepAgent': '授权平台托管做市', 'ob.stepBand': '设置价格带', 'ob.stepCap': '设置托管额度', 'ob.stepSubscribe': '启动自动做市',
    'ob.pending': '待处理', 'ob.doing': '进行中', 'ob.done': '完成', 'ob.skip': '已就绪', 'ob.signBtn': '签名下一步',
    'ob.signHint': '每一步会自动弹出钱包，请逐一确认，中途别关页面。某一步没完成时，点按钮可以手动继续。', 'ob.autoWait': '正在等待钱包确认（{i}/{n}）· {s}…', 'ob.retryBtn': '继续签名（{i}/{n}）· {s}', 'ob.stuckBtn': '钱包没有弹出？重新发起（{i}/{n}）· {s}', 'ob.stuckHint': '钱包好像没有弹出确认窗口。可以先打开钱包看看有没有待确认的请求；如果有这一步的旧请求，请先拒绝它，再点下面的按钮重新发起，避免重复提交。', 'ob.stoppedRejected': '你在钱包里取消了这一步，点下面的按钮可以继续。', 'ob.stoppedError': '这一步没有成功发出，请检查钱包后点下面的按钮继续。',
    'ob.resumeTitle': '上次上币未完成', 'ob.resumeDesc': '你上次 {sym} 的上币没走完。已充入金库的资金是安全的，可以接续完成，或取消本次（资金仍在金库，可随时在「我的流动性」里提取）。', 'ob.resume': '接续完成', 'ob.cancel': '取消本次',
    'pool.exists': '这个代币已经上线了，已切换为「追加流动性」。',
    'pool.mineTitle': '我的做市', 'pool.mineSrc': '资金锁在做市金库',
    'pool.mineIntro': '你在各交易对投入的做市资金与当前盘口。撤资就是按比例撤掉这些挂单并把资金取回金库；从金库提现走安全锁定窗口，窗口内可随时取消。',
    'pool.mineEmpty': '还没有做市中的交易对。在上方添加流动性即可开始。',
    'pool.mineLoading': '正在加载你的做市仓位…',
    'pool.cardBase': '代币库存', 'pool.cardQuote': 'USDT 库存', 'pool.cardPending': '待提现', 'pool.reqAt': '申请', 'pool.unlockAt': '解锁', 'pool.leftMin': '还剩 {n} 分钟', 'pool.unlocked': '已解锁，可以执行提现',
    'pool.cardAvail': '可用',
    'pool.removeLabel': '撤资比例', 'pool.removeBtn': '撤资',
    'pool.removeAmt': '将赎回 {n} {sym}', 'pool.removeAmtPair': '将按比例取出：{list}', 'pool.removeConfirm': '确认取出',
    'pool.execBtn': '执行提现', 'pool.cancelBtn': '取消提现',
    'pool.hostTitle': '托管做市', 'pool.hostAgent': '平台托管授权', 'pool.hostOn': '已授权，{d} 到期', 'pool.hostOnForever': '已授权，长期有效', 'pool.hostOff': '未授权（托管做市已停）', 'pool.hostExpired': '授权已过期（托管做市已停）',
    'pool.hostBand': '价格保护带', 'pool.hostBandNone': '未设置（不限价格）', 'pool.hostBandRange': '{lo} ~ {hi} USDT',
    'pool.hostBandOut': '当前价格 {p} 已超出保护带，托管做市会暂停，请按当前价重设。',
    'pool.hostRebandBtn': '按当前价重设价带', 'pool.hostRevokeBtn': '撤销平台托管',
    'pool.hostRevokeAsk': '撤销后，平台将无法再替你挂单，已发出的报价也会立即作废。确定撤销吗？',
    'pool.hostNoMid': '这个交易对现在没有可参考的价格，暂时无法重设价带。', 'pool.hostBadPrice': '价格太小，无法换算成有效的价带，请联系平台处理。',
    'pool.hostBusy': '请在钱包中确认…', 'pool.hostRebandOk': '价带已更新为当前价的 1/{f} ~ {f} 倍。', 'pool.hostRevokeOk': '已撤销平台托管，旧报价已全部作废。',
    'pool.hostFail': '操作没有成功，请稍后再试。',
    'pool.removing': '正在取出，请在钱包中确认…', 'pool.removed': '已取出，资金回到你的钱包。', 'pool.quoteState': '报价状态', 'pool.quoteLive': '正在报价', 'pool.quotePaused': '已暂停报价', 'pool.pauseHint': '暂停后，你在所有交易对上的报价立即停止成交，平台托管做市也会停。资金一直在你自己的钱包里，不受影响。', 'pool.resumeHint': '恢复后，平台托管做市会按你的设置自动重新挂单。暂停前签过的托管报价已全部作废，不会再成交。', 'pool.pauseBtn': '暂停报价', 'pool.resumeBtn': '恢复报价', 'pool.pauseAsk': '暂停后你在所有交易对上的报价都会立即停止成交。确定暂停吗？',
    'pool.execOk': '提现已到账。', 'pool.cancelOk': '已取消提现。',
    'pool.noPending': '当前没有待执行的提现。', 'pool.notUnlocked': '提现还在锁定窗口内，解锁时间：',
    'pool.advTitle': '我是专业做市商 / 想要自定义做市策略',
    'pool.advIntro': '上面的一键做市适合绝大多数发币方。如果你是专业做市商、或需要自定义策略（手动布单、资金不入金库只授权的额度做市等），留下邮箱，我们会与你联系接入。',
    'pool.advEmail': '邮箱', 'pool.advToken': '代币合约地址（可选）', 'pool.advNote': '需求说明（可选）',
    'pool.advBtn': '提交申请', 'pool.advSubmitting': '正在提交…',
    'pool.advBadEmail': '请填写有效的邮箱地址。', 'pool.advOk': '已收到，我们会尽快通过邮箱与你联系。',
    'pool.advFail': '提交失败，请稍后再试。',
    'pool.advTooMany': '提交太频繁了，请过一会儿再试。',
    'pool.detectFail': '识别币种失败，请检查代币合约地址是否正确，或稍后再试。',
    'pool.addFail': '添加流动性没有成功，请稍后再试。', 'pool.needCustomPx': '你选了自定义价格，请先填写开盘价格。',
    'pool.txReverted': '「{step}」这一步在链上没有执行成功，资金没有损失。请再点一次「添加流动性并上币」，已完成的步骤会自动跳过，从这一步接着做。',
    'pool.rebandReverted': '重设价格带的交易在链上没有执行成功，请稍后再试。',
    'pool.opFail': '操作没有成功，请稍后再试。',
    'pool.userRejected': '你在钱包里取消了这次操作。',
    'swap.title': '快捷交易', 'swap.sub': '选币种与数量，按当前盘口市价成交',
    'swap.buy': '买入', 'swap.sell': '卖出', 'swap.youPay': '支付', 'swap.youGet': '预计获得',
    'swap.token': '币种', 'swap.slip': '滑点上限', 'swap.avgPrice': '均价', 'swap.impact': '价格影响',
    'num.noNegative': '只能输入正数，已恢复成原来的数值。', 'num.noExp': '请直接输入数字，不支持 1e5 这种写法，已恢复成原来的数值。', 'num.digitsOnly': '只能输入数字和小数点，已恢复成原来的数值。', 'num.maxDec': '最多 {n} 位小数，多出的位数已去掉。', 'num.noDec': '这里只能输入整数。',
    'err.decMismatch': '这个代币的精度信息和链上不一致，为了你的资金安全已停止操作，请刷新页面后再试或联系平台。', 'swap.minGet': '最少获得', 'swap.maxPay': '最多支付', 'swap.fee': '手续费', 'swap.btnBuy': '市价买入', 'swap.btnSell': '市价卖出',
    'swap.transferTax': '代币转账税', 'swap.taxUnknown': '该代币可能收取转账税，实际到账以钱包为准。',
    'swap.submitting': '提交中…', 'swap.done': '交易已提交，等待上链确认。',
    'swap.badAmount': '请输入有效的数量。', 'swap.selectToken': '请先选择要交易的币种。',
    'swap.noLiq': '当前盘口没有可成交的对手单，请稍后再试或改用交易页限价单。',
    'swap.insufficient': '当前盘口深度不足，只能部分成交。',
    'swap.enterAmount': '输入数量后自动显示预估成交。', 'swap.flip': '切换买卖方向',
    'mkt.hint': '点任意一行看币种详情', 'mkt.depth': '盘口深度', 'mkt.open': '挂单数',
    'mkt.chg': '24h涨跌', 'mkt.vol': '24h成交额', 'mkt.notOpen': '未开盘', 'dl.tag': '已下架', 'dl.hint': '这个交易对已下架，不能再交易。留在里面的资金和挂单可以随时取回、撤单。', 'dl.reason': '下架原因：', 'dl.vault': '做市资金', 'dl.withdraw': '全部取回到钱包', 'dl.orders': '未成交挂单', 'dl.cancel': '全部撤单', 'mkt.paused': '已暂停交易', 'tn.paused': '这个交易对已暂停交易：现在不能下单和成交，可以撤单，做市资金可以随时取回。', 'tn.hidden': '这个交易对流动性不足，已从行情列表隐藏。如果流动性一直没有恢复，将于 {d} 下架；下架后仍可撤单、取回资金。', 'tn.notice': '平台公告：',
    'mkt.dimVol': '成交额', 'mkt.dimGain': '涨幅榜', 'mkt.dimNew': '新币', 'mkt.dimAll': '全部',
    'mkt.topVol': '成交额榜', 'mkt.topGain': '涨幅榜', 'mkt.topNew': '新上线', 'mkt.pairsCount': '个交易对 · 计价 USDT',
    'home.title': '非托管现货订单簿 DEX', 'home.sub': '挂单即把资产锁进合约，成交一笔原子交割，资产直接回你钱包。平台没有充值提现，也无权动用你的资金。',
    'home.ctaTrade': '开始交易', 'home.ctaList': '添加流动性 · 上币', 'home.recommend': '热门行情', 'home.viewAll': '查看全部',
    'home.tvl': '总锁仓 TVL', 'home.vol24': '24h 交易量', 'home.listed': '上线币种',
    'home.ctaCardTitle': '现在就开始交易，或几分钟内发行你的代币', 'home.ctaCardSub': '计价币固定 USDT，一键添加流动性即完成上币并开放交易。',
    'home.f1t': '非托管订单簿', 'home.f1d': '链上锁仓挂单、无许可撮合，成交原子交割，平台碰不到你的本金。',
    'home.f2t': '无许可上币', 'home.f2d': '任何人用自己的钱包一键添加流动性即完成上币，计价币固定 USDT，建好立即开放交易。',
    'home.f3t': '项目方自管税', 'home.f3d': '交易税写在代币自己的合约里，成交时按代币自己的规则扣一次，和 AMM 一样，平台不额外加税。',
    'home.f4t': '聚合商可收录', 'home.f4d': '提供 CoinGecko/CMC 标准数据接口，第三方行情站可直接收录。',
    'tk.goTrade': '去交易', 'tk.chart': '价格走势', 'tk.info': '交易对信息',
    'tk.base': '基础币合约', 'tk.quote': '计价币', 'tk.vol24': '24h成交额', 'tk.bestBid': '买一价',
    'tk.bestAsk': '卖一价', 'tk.spread': '买卖价差', 'tk.open': '开放交易', 'tk.openNow': '已开放', 'tk.lastPrice': '最新价',
    'tk.backMkt': '行情', 'tk.price': '价格', 'tk.high': '24h最高', 'tk.low': '24h最低', 'tk.trades24': '24h成交数',
    'tk.contract': '合约地址', 'tk.decimals': '精度', 'tk.takerFee': '吃单费', 'tk.makerFee': '挂单费', 'tk.projTax': '项目方税', 'tk.opened': '开盘时间',
    'tk.website': '官网', 'tk.telegram': 'Telegram', 'tk.explorer': '区块浏览器', 'tax.none': '无（sordexTax）',
    'tk.tf1h': '1H', 'tk.tf24h': '24H', 'tk.tf7d': '7D', 'tk.tf30d': '30D', 'tk.tfall': '全部',
    'mkt.tax': '项目方税', 'mkt.empty': '还没有已上线的交易对。', 'mkt.enter': '去交易',
    'list.title': '上币前自查', 'list.intro': '输入代币合约地址，先做一次链上安全检测。检测只读、不花 gas。通过检测不等于安全，上币仍需人工复核。',
    'list.token': '代币地址', 'list.scan': '开始检测', 'list.scanning': '正在检测…',
    'list.apply': '提交上币申请', 'list.applyHint': '上币由审核制：提交代币地址、交易对、tick 与最小下单量后，由平台多签审批。审核通过才会开放交易。',
    'list.base': '基础币', 'list.quote': '计价币', 'list.email': '联系方式', 'list.submit': '提交申请',
    'list.badAddress': '请输入有效的代币合约地址', 'list.applied': '申请已提交，我们会尽快联系你。',
    'list.mmTitle': '冷启动做市', 'list.mmIntro': '新交易对上线后往往没有深度。在这里存入做市保证金，按 AMM 曲线一次性布一排限价报价，把盘口铺起来。资金锁在做市金库，成交原子交割，不托管。',
    'list.mmPair': '做市交易对', 'list.mmConnectFirst': '请先连接钱包，再进行做市。',
    'list.mmDeposit': '第一步：存入做市保证金', 'list.mmDepositHint': '卖单消耗金库 base、买单消耗金库 quote，是两种不同的币，各自计算、互不借用。所有报价总量不会超过对应币种的金库余额。',
    'list.mmVaultBase': '金库可用 base', 'list.mmVaultQuote': '金库可用 quote',
    'list.mmBaseAmt': '存入 base 数量', 'list.mmQuoteAmt': '存入 quote 数量',
    'list.mmDepBase': '存入 base', 'list.mmDepQuote': '存入 quote',
    'list.mmWithdraw': '撤回保证金', 'list.mmWithdrawHint': '提现分两步：先提交申请，经过锁定期后再执行到账；锁定期内可随时取消。锁定期是为了保证在途的签名报价仍能正常结算。',
    'list.mmPendBase': 'base 待提现', 'list.mmPendQuote': 'quote 待提现', 'list.mmNone': '无',
    'list.mmUnlockAt': '解锁时间', 'list.mmUnlocked': '可执行', 'list.mmNoPair': '请先选择一个交易对。',
    'list.mmWdBaseAmt': '提现 base 数量', 'list.mmWdQuoteAmt': '提现 quote 数量', 'list.mmWdReq': '申请提现',
    'list.mmWdExecBase': '执行 base 提现', 'list.mmWdExecQuote': '执行 quote 提现', 'list.mmWdCancelBase': '取消 base 提现', 'list.mmWdCancelQuote': '取消 quote 提现',
    'list.mmWdRequesting': '正在提交提现申请，请在钱包中确认…', 'list.mmWdRequested': '提现申请已提交。锁定期结束后点"执行提现"即可到账。',
    'list.mmWdExecuting': '正在执行提现，请在钱包中确认…', 'list.mmWdDone': '提现成功，资金已回到你的钱包。',
    'list.mmWdCancelling': '正在取消提现…', 'list.mmWdCancelled': '已取消提现申请。',
    'list.mmNoPending': '当前没有待执行的提现申请。', 'list.mmNotUnlocked': '还没到解锁时间，请在此时间后再执行：',
    'list.mmLadder': '第二步：曲线布单参数', 'list.mmLadderHint': '沿 AMM 曲线把保证金离散成一排限价单：中间价两侧各布若干档，离中间价越远每档量越小。这是机器人的布单算法在浏览器里跑一次。',
    'list.mmMid': '中间价', 'list.mmLevels': '每侧档数', 'list.mmHalfSpread': '半价差 (bps)', 'list.mmWidth': '区间宽度 (bps)',
    'list.mmPreview': '预览布单', 'list.mmPreviewHint': '预览只是本地计算，不花 gas、不提交。确认后再签名布单。',
    'list.mmSide': '方向', 'list.mmPrice': '价格', 'list.mmQty': '数量', 'list.mmSell': '卖', 'list.mmBuy': '买',
    'list.mmTotalBase': '卖单合计 base', 'list.mmTotalQuote': '买单合计付出 quote',
    'list.mmPlace': '第三步：签名并布单', 'list.mmPlaceHint': '用你的钱包对每一档报价做 EIP-712 签名并提交到撮合层。签名不花 gas。行情变化时重新签名改价、同样零 gas，资金始终锁在金库。',
    'list.agentState': '代理状态：', 'list.agentTitle': '做市免签授权（推荐）', 'list.agentHint': '授权一个"只能挂单、不能提现"的本地代理密钥（一次链上签名，默认 30 天有效）。授权后，下面的布单由代理在本地自动签名，不再逐笔弹钱包；随时可撤销、到期自动失效，资金始终锁在你的金库。',
    'list.agentOn': '已授权，有效至', 'list.agentOff': '未授权（布单将逐笔用钱包签名）',
    'list.agentAuth': '授权做市代理', 'list.agentRevoke': '撤销授权',
    'list.agentAuthorizing': '正在授权，请在钱包中确认…', 'list.agentAuthorized': '已授权。现在布单将自动签名、无需逐笔确认。',
    'list.agentRevoking': '正在撤销授权…', 'list.agentRevoked': '已撤销代理授权。',
    'list.agentNoKey': '无法在本浏览器创建代理密钥，请检查浏览器存储设置。',
    'list.botTitle': '托管做市机器人（可选）',
    'list.botHint': '把做市交给平台的常驻机器人：第一步授权它的代理地址（只能挂单、不能提现，默认 30 天）；第二步按上面选的交易对和参数启动托管。机器人会按你金库里的资金持续挂单、自动增量调价，无需你一直开着网页。随时可撤销/停止、到期自动失效。',
    'list.botAddr': '机器人代理地址：', 'list.botAuthState': '授权状态：', 'list.botSubState': '托管状态：',
    'list.botAuth': '授权托管机器人', 'list.botRevoke': '撤销授权', 'list.botStart': '启动托管做市', 'list.botStop': '停止托管',
    'list.botAuthorizing': '正在授权，请在钱包中确认…', 'list.botAuthorized': '已授权。现在可以启动托管做市了。',
    'list.botRevoking': '正在撤销…', 'list.botRevoked': '已撤销托管机器人授权。',
    'list.botAuthOn': '已授权，有效至', 'list.botAuthOff': '未授权',
    'list.botNeedAuth': '请先授权托管机器人代理。', 'list.botStarting': '正在启动托管…', 'list.botStarted': '托管做市已启动，机器人会持续挂单。',
    'list.botStopping': '正在停止托管…', 'list.botStopped': '已停止托管做市。',
    'list.botSubOn': '托管中（交易对 #', 'list.botSubOff': '未托管',
    'list.botUnavail': '本网络未开通托管做市。',
    'list.mmPlaceBtn': '签名并布单', 'list.mmClearBtn': '撤回全部报价',
    'list.mmBotTitle': '托管做市机器人', 'list.mmBotHint': '机器人在服务器 7x24 持续按行情重算这排曲线布单、零 gas 自动改价，并带库存偏移与波动加宽。本页的"签名并布单"是在浏览器里一次性跑同一套算法的非托管版；需要全天候自动改价时再启用托管机器人。机器人只持签名私钥，碰不到提现。',
    'list.mmNeedParams': '请填写有效的做市参数（中间价、档数、价差）', 'list.mmNoLadder': '当前金库余额与参数算不出任何档位，请先存入保证金或调整参数。',
    'list.mmSigning': '正在签名第', 'list.mmOf': '/', 'list.mmPlaced': '档报价已提交，盘口已更新。', 'list.mmPlacedUnit': '档，其中成功',
    'list.mmCleared': '已撤回全部报价。', 'list.mmDepositing': '正在存入，请在钱包中确认…', 'list.mmDeposited': '存入成功。',
    'list.mmBadAmt': '请输入有效的存入数量',
    'wiz.title': '发行上币', 'wiz.quoteFixed': '计价币固定 USDT',
    'wiz.s1': '发行币种', 'wiz.s2': '充值流动性', 'wiz.s3': '开盘设置', 'wiz.s4': '确认上币', 'wiz.s5': '完成',
    'wiz.s1hint': '填入代币合约地址，自动识别名称、符号与 logo（可手动修改）。计价币固定为 USDT。这一步只读链上数据，不花 gas。',
    'wiz.token': '代币合约地址', 'wiz.detect': '识别币种', 'wiz.name': '名称', 'wiz.symbol': '符号', 'wiz.decimals': '精度', 'wiz.quote': '计价币', 'wiz.logo': 'Logo 链接',
    'wiz.next': '下一步', 'wiz.back': '上一步',
    'wiz.s2hint': '设定开盘价，并把做市资金充入做市金库池。卖单消耗池里的代币、买单消耗池里的 USDT，两种币各自计量、互不借用。资金锁在金库，成交原子交割，平台不托管。',
    'wiz.price': '开盘价（1 代币 = ? USDT）', 'wiz.deposit': '充值做市资金',
    'wiz.vaultBase': '池内代币可用', 'wiz.vaultQuote': '池内 USDT 可用',
    'wiz.baseAmt': '代币数量', 'wiz.quoteAmt': '对应 USDT 数量', 'wiz.depBoth': '充值做市资金（两种币）', 'wiz.depBothHint': '按开盘价等值充入两种币：填任一边，另一边会自动算出。点击后钱包会先按需授权两种币，再一笔同时充入。', 'wiz.depositingBoth': '正在充值两种币，请在钱包中确认…',
    'wiz.autoTitle': '自动布单', 'wiz.auto': '开盘后按 AMM 曲线自动布一排限价单（浏览器逐档签名，非托管）',
    'wiz.s3mm': '开盘做市', 'wiz.s3mmHint': '开盘后按 AMM 曲线在开盘价两侧布一排限价单，交给平台托管代理常驻维持：价格固定不随行情移动，被吃掉的档会自动补回，长期维持你的盘口。资金始终锁在做市金库，代理只能替你挂单、无法提现（非托管），你随时可在做市页停止。这一步是必须的。',
    'wiz.needMMParams': '请填写有效的做市参数：每侧档数≥1、半价差>0、区间宽度须大于半价差。',
    'wiz.sumMM': '开盘做市', 'wiz.mmAgentUnavail': '平台托管代理暂不可用，请稍后再试或联系平台。',
    'wiz.mmAuthorizing': '正在授权平台托管代理，请在钱包中确认…', 'wiz.mmSubscribing': '正在启动固定网格做市…',
    'wiz.mmStarted': '固定网格做市已启动', 'wiz.mmSubFailed': '启动做市失败，请稍后在做市页重试。',
    'wiz.levels': '每侧档数', 'wiz.half': '半价差 (bps)', 'wiz.width': '区间宽度 (bps)', 'wiz.preview': '预览布单',
    'wiz.previewEmpty': '当前充值额与参数算不出任何档位，请先充值或调整参数。',
    'wiz.s3hint': '设定交易对开放交易的时间。开盘前你可以先把报价铺好（挂进池子但没人能吃），到点自动开放，无需任何人操作。留下联系方式方便平台在异常时联系你。',
    'wiz.openDelay': '开盘时间', 'wiz.now': '立即', 'wiz.in10': '10 分钟后', 'wiz.in30': '30 分钟后', 'wiz.custom': '自定义', 'wiz.customMin': '自定义（分钟）',
    'wiz.tg': 'Telegram', 'wiz.email': '邮箱',
    'wiz.s4hint': '确认信息后，用你的钱包完成上币：先发一笔建对交易（你自付 gas），建对后授权平台托管代理并启动固定网格做市（一次授权交易 + 一次签名），平台代理随即替你把盘口铺好并长期维持。',
    'wiz.sumOpen': '开放交易时间', 'wiz.yes': '是', 'wiz.no': '否', 'wiz.create': '确认并上币',
    'wiz.creating': '正在建对，请在钱包中确认…', 'wiz.created': '建对成功，交易对',
    'wiz.checking': '正在做建对前的检查，请稍候…',
    'wiz.errExists': '这个代币已经上过币了，无需重复建对。你可以直接在交易页里找到它开始交易。',
    'wiz.errNotContract': '这个地址不是有效的代币合约，请确认你填写的是 BSC（BNB 智能链）主网上的代币合约地址。',
    'wiz.errZeroAddr': '代币地址无效，或者填成了计价币 USDT 本身，请重新填写要上币的代币合约地址。',
    'wiz.errBadFee': '建对手续费和当前设置对不上，请刷新页面后重试。',
    'wiz.errBadTick': '价格精度参数不合法，请返回上一步重新设置开盘价。',
    'wiz.errOpenTooFar': '开盘时间最多只能设在 7 天以内，请把开盘时间调得近一些。',
    'wiz.errBadParams': '最小下单量或最小下单额设置得太大了，请返回检查参数。',
    'wiz.errSimFail': '建对前的检查没有通过，可能是这个代币已经上过币，或参数不符合要求，请核对后再试。',
    'wiz.needToken': '请先识别代币', 'wiz.needPrice': '请填写有效的开盘价', 'wiz.noContract': '上币合约未配置，暂时无法建对。',
    'wiz.pairId': '交易对编号', 'wiz.doneTitle': '上币完成', 'wiz.nowOpen': '已开放交易',
    'wiz.doneTip': '交易对已建好。到开盘时间后自动开放交易，无需任何人操作。你可以在做市页随时补充或调整盘口。',
    'wiz.another': '再上一个币', 'wiz.goMM': '前往做市',
    'mm.title': '做市指标', 'mm.src': '来自链上订单簿', 'mm.mid': '中间价', 'mm.spread': '买卖价差',
    'mm.bidDepth': '买盘深度', 'mm.askDepth': '卖盘深度', 'mm.twoSided': '双边报价', 'mm.mine': '我的挂单',
    'mm.hint': '做市考核看双边深度、价差与在线率。挂单费 0.1%、吃单费 0.3%；认证做市商的挂单费在成交后全额返还，可在返佣页领取。',
    'mm.modeHosted': '托管机器人', 'mm.modeManual': '手动布单', 'mm.recommended': '推荐', 'mm.step3': '第三步：开始做市',
    'mm.hostedDesc': '交给平台常驻机器人替你全天候按行情挂单、自动改价，无需一直开着网页。资金锁在你的金库，机器人只能挂单、碰不到提现。',
    'mm.manualDesc': '你自己在浏览器里按曲线签名布单。可选授权一个本地免签代理，之后改价不再逐笔弹钱包。适合一次性铺盘或高级用户。',
    'cust.title': '资金托管方式', 'cust.vault': '存入金库', 'cust.allowance': '钱包授权',
    'mmkey.title': '做市资格', 'mmkey.status': '资格状态：',
    'mmkey.intro': '做市报价需先申请资格：用你的做市地址签名提交申请，平台审核通过后领取一把 API Key，网页会自动带上它提交报价。API Key 只是准入凭证，不托管资金、不能提现、也不能替别的地址报价。',
    'mmkey.applyBtn': '申请做市资格', 'mmkey.fetchBtn': '领取 API Key',
    'mmkey.stNone': '未申请', 'mmkey.stPending': '审核中', 'mmkey.stApproved': '已通过', 'mmkey.stRejected': '已拒绝', 'mmkey.stRevoked': '已撤销',
    'mmkey.haveKey': '已通过，API Key 已保存在本机', 'mmkey.notRequired': '当前无需申请',
    'mmkey.applied': '申请已提交，请等待平台审核', 'mmkey.fetched': 'API Key 已领取并保存在本机，现在可以正常报价了',
    'mmkey.needApprove': '申请尚未通过审核，暂时无法领取', 'mmkey.connectFirst': '请先连接钱包',
    'cust.vaultDesc': '把做市资金存入平台的做市金库合约，成交时从金库扣款。适合愿意把资金托管在合约里的普通做市商。',
    'cust.allowanceDesc': '资金留在你自己的钱包或金库合约里，只对结算合约授权一个可动用额度；成交时直接从你钱包按额度划扣，随时可加额或撤销。适合不愿把资金转入平台的项目方和专业做市商。',
    'cust.enableTitle': '启用授权做市', 'cust.state': '授权做市状态：', 'cust.on': '已启用', 'cust.off': '未启用',
    'cust.enableHint': '把你的做市模式切换为“钱包授权”。启用后，你（或你授权的代理）签名的报价成交时，直接从你钱包按授权额度划扣，不经过平台金库。随时可切回金库模式。',
    'cust.enableBtn': '启用授权做市', 'cust.disableBtn': '切回金库模式',
    'cust.switching': '正在切换，请在钱包中确认…', 'cust.enabled': '已启用授权做市。', 'cust.disabled': '已切回金库模式。',
    'cust.approveTitle': '授权做市额度',
    'cust.approveHint': '分别对结算合约授权 base 和 quote 的可动用额度：卖单动用 base 授权、买单动用 quote 授权。授权额就是这个模式下的成交上限，也是最坏情况的亏损上限——建议只授权你愿意用于做市的数量，不要无限授权；随时可再授权加额，或一键撤销归零。',
    'cust.budgetBase': '可做市 base 额度', 'cust.budgetQuote': '可做市 quote 额度',
    'cust.budgetNote': '额度取“授权额”与“钱包余额”的较小值。',
    'cust.baseAmt': '授权 base 额度', 'cust.quoteAmt': '授权 quote 额度',
    'cust.approveBase': '授权 base', 'cust.approveQuote': '授权 quote', 'cust.revokeAll': '撤销全部授权',
    'cust.approving': '正在授权，请在钱包中确认…', 'cust.approved': '授权成功。',
    'cust.revoking': '正在撤销授权，请在钱包中确认…', 'cust.revoked': '已撤销全部做市授权。',
    'cust.bandTitle': '价格带保护（可选，强烈推荐）',
    'cust.bandHint': '用你的主钱包为这个交易对设定可成交价带：成交价低于下限或高于上限的报价一律被拒绝。这样即使代理 key 泄露或被滥用，也只能在你划定的价带内成交，把坏价损失锁死。某一侧留空即该侧不设限。',
    'cust.bandFloor': '最低成交价（1 base = ? quote）', 'cust.bandCeil': '最高成交价（1 base = ? quote）',
    'cust.bandSet': '设置价格带', 'cust.bandClear': '清除价格带',
    'cust.bandSetting': '正在提交价格带，请在钱包中确认…', 'cust.bandDone': '价格带已更新。',
    'cust.bandBad': '最低成交价不能高于最高成交价。', 'cust.bandCurLabel': '当前价带：', 'cust.bandNone': '未设置',
    'mm.strategy': '曲线布单', 'mm.strategyHint': '按 AMM 曲线把资金离散成一排限价单，随价格平移用改价而不是撤单重挂。这不是 AMM 池，产物就是普通限价单。',
    'mm.yes': '有', 'mm.no': '无',
    'ref.title': '返佣', 'ref.src': '以实收手续费为基数', 'ref.inviter': '邀请人地址',
    'ref.bind': '绑定邀请关系', 'ref.bindHint': '绑定只能在首次成交前完成，绑定后不可更改。',
    'ref.claimable': '可领取手续费返佣', 'ref.myAddress': '我的地址', 'ref.claimableAmt': '累计可领取',
    'ref.claim': '领取', 'ref.hint': '分账比例：平台 50%、一级邀请 30%、二级邀请 10%、安全储备 10%。返佣是手续费的子集，刷量无法获利。',
    'ref.needWallet': '请先连接钱包', 'ref.badInviter': '请输入有效的邀请人地址',
    'scan.pass': '通过', 'scan.review': '需人工复核', 'scan.block': '拒绝', 'scan.address': '地址', 'scan.owner': '所有者', 'scan.none': '未发现风险项',
    'wallet.connect': '连接钱包', 'wallet.connectShort': '连接', 'wallet.connected': '已连接', 'wallet.title': '钱包',
    'status.connecting': '正在连接网络…', 'status.ok': '已连接钱包', 'status.fail': 'BSC 网络连接失败',
    'tx.pending': '交易已提交，等待上链确认…', 'tx.success': '交易成功，已上链。', 'tx.failed': '交易失败或被拒绝，请重试。', 'tx.reverted': '交易在链上没有成功，资产没有变化。请稍后再试，如果一直失败请联系平台。', 'tx.placed': '挂单成功，已上链。',
    'book.title': '订单簿', 'book.src': '用户锁仓单',
    'book.price': '价格', 'book.qty': '数量', 'book.total': '合计',
    'order.buy': '买入', 'order.sell': '卖出', 'order.limit': '限价', 'order.market': '市价(聚合吃单)', 'order.type': '类型',
    'order.price': '价格', 'order.qty': '数量', 'order.percent': '仓位比例', 'order.total': '成交额 (USDT)',
    'order.notional': '成交额', 'order.fee': '协议手续费', 'order.feeMode': '收费方式',
    'order.feeModeVal': '挂单 0.1% / 吃单 0.3%（认证做市商挂单费全额返还）', 'order.available': '可用余额', 'order.locked': '挂单锁定',
    'order.tax': '项目方税', 'order.sdxWarn': '注意：这个币的交易税由代币合约自己设定，项目方可以随时调整。挂单按成交那一刻的税率扣，可能和你现在看到的不同。平台暂不自动撮合这个币的挂单。',
    'order.youPay': '你将付出', 'order.youGet': '你将到手',
    'order.estMarket': '以上为按当前盘口估算，实际成交价可能在你设定的滑点范围内浮动。',
    'order.estLimit': '以上为该委托完全成交后的收支（含手续费），未成交前不会扣款。',
    'order.gasNote': '挂单、撤单、改价都需要你支付链上手续费（gas）。平台不代付。',
    'order.submitBuy': '买入', 'order.submitSell': '卖出', 'order.submitBusy': '请在钱包中确认…',
    'order.needWallet': '请先连接钱包', 'order.badInput': '请输入有效的价格和数量',
    'order.insufficientQuote': '钱包里的可用余额不够这笔订单（含手续费），请减少数量或先充值。', 'order.insufficientBase': '钱包里可卖出的代币数量不够，请减少数量。',
    'order.selfTrade': '盘口上能成交的都是你自己的挂单或做市报价，不能和自己成交。请换一个钱包来吃单，或等其他用户/做市商的报价。',
    'order.slippage': '成交量比预期少很多（盘口在你确认的瞬间被别人吃掉了），为保护你，这笔已被取消，没有扣款。请刷新后重试。',
    'order.noFill': '这笔没有成交：对手报价可能刚被吃掉或已过期，请刷新后重试。',
    'order.tooSmallQty': '这笔限价单的数量太少了：每笔至少 {b} {s}。请增加数量后再下单，或改用市价单。',
    'order.tooSmall': '这笔限价单太小了：每笔至少 {n} {qs}，按这个价格至少要买卖 {b} {s}。请增加数量后再下单，或改用市价单。', 'order.minQty': '低于最小下单量，至少需要', 'order.minNotional': '低于最小下单额，本单金额至少需要',
    'order.restTooSmall': '能成交的部分已经成交。剩下的数量太小，没有挂到盘口上，挂单金额至少需要',
    'order.approving': '正在授权该代币（仅首次需要）…', 'order.stuckHint': '这笔交易等了很久还没有收到钱包的回复，按钮已恢复。如果你已经在钱包里确认，请稍后在“我的委托”或区块浏览器里核对，不要重复提交。',
    'order.approveSync': '授权已确认，正在等待网络同步…',
    'order.quotesMoved': '盘口报价刚刚更新，这一单按当前价格已经无法成交。请看一下最新盘口后再下单。',
    'tab.orders': '当前委托', 'tab.trades': '最近成交', 'tab.myTrades': '我的成交',
    't.emptyMyTrades': '你在这个交易对还没有成交。', 't.connectMyTrades': '连接钱包后，这里会显示你在这个交易对的成交。',
    't.time': '时间', 't.pair': '交易对', 't.side': '方向', 't.price': '价格',
    't.qty': '数量', 't.filled': '已成交', 't.status': '状态', 't.action': '操作', 't.total': '成交额',
    't.notional': '成交额', 't.fee': '手续费', 't.tx': '交易哈希',
    't.emptyOrders': '还没有委托。挂单后，资产会锁定在合约里，直到成交、撤单或到期。',
    't.emptyTrades': '这个交易对还没有成交记录。',
    't.cancel': '撤单', 't.none': '无',
    'st.open': '挂单中', 'st.filled': '已成交', 'st.cancelled': '已撤销', 'st.expired': '已过期',

    'ticker.vol': '24h成交额', 'ticker.bid': '买一', 'ticker.ask': '卖一', 'ticker.spread': '价差', 'ticker.fee': '手续费',
    'ticker.spot': '现货', 'ticker.details': '币种详情',
    'chart.chart': '图表', 'chart.live': '实时价格', 'chart.liveWait': '正在等待实时价格…', 'chart.depth': '深度', 'chart.candle': '蜡烛', 'chart.line': '折线',
    'chart.tf1m': '1m', 'chart.tf5m': '5m', 'chart.tf15m': '15m', 'chart.tf1h': '1H', 'chart.tf4h': '4H', 'chart.tf1d': '1D',

    'mtab.chart': '图表', 'mtab.book': '盘口', 'mtab.trades': '成交',
    'chart.src': '链上成交聚合',
    'chart.noTrades': '暂无成交，第一笔成交后这里会显示 K 线', 'chart.noOrders': '暂无挂单和成交',
    'chart.depthLegend': '订单簿累计深度', 'chart.depthFallback': '暂无成交，显示订单簿深度',
    'mkt.trend': '走势',

    'wallet.copy': '复制', 'wallet.copied': '已复制', 'wallet.network': '网络', 'wallet.quote': '可用 USDT',
    'wallet.base': '可用基础币', 'wallet.disconnect': '断开连接', 'wallet.search': '搜索交易对', 'wallet.availPrefix': '可用',
    'wallet.noResult': '没有匹配的交易对',

    'order.qtyUnit': '数量单位', 'order.crossNote': '该价格可立即成交，将优先按对手方更优价撮合，剩余部分才挂单。',
    'order.sheetClose': '关闭',
    'foot.note': 'SorDex 是非托管订单簿。挂单即把资产锁进合约，成交一笔原子交割，资产直接回到你的钱包。平台没有充值提现，也没有权力动用你的资金。',
  },
  en: {
    'nav.trade': 'Trade', 'nav.markets': 'Markets', 'nav.home': 'Home', 'title.home': 'Non-custodial spot order book',
    'nav.account': 'Account', 'nav.poolList': 'Market making & API · Listing', 'nav.apiDocs': 'API docs', 'nav.mmKey': 'Market maker · API key',
    'chart.toggle': 'Chart', 'acct.greenUpS': 'Green up', 'acct.redUpS': 'Red up',
    'wallet.viewAccount': 'View my assets', 'wallet.notConnected': 'Wallet not connected',
    'acct.guestTitle': 'Your assets always stay in your own wallet',
    'acct.guestDesc': "SORDEX never holds your funds: there are no deposits or withdrawals, and order and market-making funds stay locked in the contract, ready to take back at any time. Connect your wallet to see your balances, orders and liquidity in one place.",
    'acct.p1': 'Funds never pass through the platform; every fill settles atomically', 'acct.p2': 'Cancel orders or take back market-making funds any time', 'acct.p3': 'Every record can be checked on the block explorer',
    'acct.viewScan': 'View on explorer', 'acct.orders': 'My orders', 'acct.ordersN': '{n} open', 'acct.apiKey': 'Market maker API key',
    'acct.colors': 'Price colors', 'theme.label': 'Appearance', 'theme.dark': 'Dark', 'theme.light': 'Light', 'theme.toggle': 'Switch dark / light', 'acct.greenUp': 'Green up / red down', 'acct.redUp': 'Red up / green down',
    'home.badge': 'Permissionless · On-chain order book', 'home.recommend2': 'Recommended markets', 'tk.fee': 'Fee', 'tk.tx': 'Tx hash',
    'mkt.lhPair': 'Pair / 24h vol', 'mkt.lhPrice': 'Price / 24h', 'mkt.fee': 'Protocol fee', 'mkt.metaVal': '{n} pairs · Quote USDT',
    'mkt.note': 'Protocol fee on every pair: taker 0.30% · maker 0.10%. Tap a pair to see its details.', 'home.title1': 'Non-custodial', 'home.title2': 'spot order-book DEX',
    'home.chk1': 'Non-custodial', 'home.chk2': 'Atomic settlement', 'home.chk3': 'No deposits or withdrawals',
    'home.qkPool': 'Add liquidity', 'home.qkSwap': 'Buy or sell in one step at the best price', 'home.qkPoolD': 'List in one step, auto market making', 'home.qkMm': 'Get an API key, no review', 'home.qkApi': 'Market data and maker APIs',
    'home.factTaker': 'Taker fee', 'home.factMaker': 'Maker fee', 'home.factQuote': 'Quote asset', 'home.factDep': 'Deposits or withdrawals', 'home.factTx': 'Atomic settlement',
    'home.eyebrow': 'Why SORDEX', 'home.whyTitle': 'Permissionless trading, without giving up custody',
    'mkt.sub': 'Spot pairs, always quoted in USDT', 'mkt.dimFav': 'Favorites', 'mkt.favEmpty': "No favorites yet. Tap the star next to a pair's name on its detail page to add it.",
    'mkt.favAdd': 'Added to favorites', 'mkt.favDel': 'Removed from favorites',
    'pp.title': 'Select a pair', 'order.summary': 'Order summary', 'order.moreDetails': 'More details', 'order.lessDetails': 'Hide details', 'order.lPrice': 'Price', 'order.lQty': 'Size', 'order.lTotal': 'Total',
    't.vol24s': '24h vol', 'book.lockedTag': 'Locked orders', 'order.avbl': 'Avbl', 'mkt.tapHint': 'Tap a row to switch pairs',
    'tab.assets': 'Assets', 'tab.lockNote': 'Assets in open orders stay locked in the contract until filled or cancelled',
    'pa.wallet': 'In wallet', 'pa.locked': 'In orders', 'pa.vault': 'To withdraw', 'pa.book': 'Market making',
    'acct.bookDeposit': 'Held in the contract, withdraw any time', 'acct.bookWallet': 'Kept in your wallet, already counted as in wallet', 'acct.bookN': 'Book {n}', 'pa.needWallet': 'Connect your wallet to see your assets for this pair.',
    'ord.reprice': 'Reprice', 'ord.cancel': 'Cancel', 'ord.repriceTitle': 'Edit order', 'ord.newPrice': 'New price', 'ord.newQty': 'Amount (can only go down)',
    'ord.confirm': 'Confirm', 'ord.amended': 'Order updated', 'ord.badQty': 'The amount must be above 0 and no more than the remaining {n}.', 'ord.samePx': 'Neither the price nor the amount has changed.', 'ord.amendCrossAsk': 'The new price would trade straight away against an order already on the book ({p}). Editing does not fill at the better book price first; it fills at your new price. We suggest canceling this order and placing a new one instead. Edit the price anyway?', 'order.crossNoPlanAsk': 'This limit order could fill right away at book prices, but the book just changed and we could not fetch the orders to fill against. If you continue, it will be placed at your limit price and may fill there instead of at a better price. Continue?', 'order.crossNoPlan': 'Canceled. The book just changed, please try again in a moment.', 'book.srcBoth': 'User orders + market-maker quotes', 'book.srcMm': 'Market-maker quotes', 'ord.wouldCross': 'The new price would trade straight away against orders already on the book. Editing an order does not fill at the better book price first, so you could lose out. Please cancel this order and place a new one at the new price instead; a new order fills at the best book prices first.',
    'ord.time': 'Time', 'ord.remain': 'Remaining', 'ord.partial': 'Partially filled', 'ord.partialRefunded': 'Partially filled, rest refunded', 'st.expiredOpen': 'Expired, cancel to get funds back',
    'swap.recent': 'Recent quick trades', 'swap.route': 'Route', 'swap.routeVal': '{n} levels · {src}', 'swap.srcMm': 'market maker quotes', 'swap.srcBook': 'on-chain orders', 'swap.srcBoth': 'market maker quotes + on-chain orders',
    'acct.value': 'Asset value (USDT)', 'acct.today': "Today's P&L", 'acct.total': 'Total P&L',
    'acct.sTotal': 'Total', 'acct.sTrading': 'Trading', 'acct.sMm': 'Market making', 'acct.all': 'All',
    'acct.pnlNote': 'Based on your trades and market making on SORDEX; transfers in or out of your wallet elsewhere are not included. Trading P&L uses average cost; market-making P&L is the current value of your market-making funds minus your net deposits.',
    'acct.pnlEmpty': 'No trading or market-making activity yet. Your P&L curve will appear after your first trade.', 'acct.pnlSyncing': 'Syncing your market-making history; that part will update shortly.',
    'acct.tAssets': 'Assets', 'acct.tTrades': 'Trades', 'acct.tLiq': 'Liquidity',
    'acct.colToken': 'Token', 'acct.colTotal': 'Total', 'acct.colValue': 'Value',
    'acct.noOrders': 'No open orders.', 'acct.noTrades': 'No trades yet.', 'acct.noLiq': 'No pairs with liquidity yet.',
    'acct.roleTaker': 'Taker', 'acct.roleMaker': 'Maker', 'acct.roleMm': 'Market making', 'acct.vaultAvail': 'Deposited earlier, can be withdrawn', 'acct.vaultPending': 'Pending withdrawal',
    'acct.manage': 'Manage', 'acct.trade': 'Trade', 'acct.loading': 'Loading…',
    'foot.product': 'Product', 'foot.dev': 'Developers', 'foot.reclaim': 'Recover assets from earlier contracts', 'foot.terms': 'Quote asset USDT · maker 0.10% · taker 0.30%',
    'nf.title': 'Page not found', 'nf.desc': "The page you're looking for doesn't exist. The link may be wrong, or the page has been taken down.", 'nf.home': 'Back to home',
    'foot.api': 'API docs', 'foot.mm': 'Become a market maker',
    'swap.balShort': "You don't have enough {sym} in your wallet (balance: {n}; buying also needs a {fee}% fee). Please lower the amount.", 'swap.balShortSell': "You don't have enough {sym} in your wallet (balance: {n}). Please lower the amount.",
    'nav.list': 'List', 'nav.mm': 'Market making', 'nav.pool': 'Market making & API', 'nav.mmpro': 'Market maker', 'nav.futures': 'Futures', 'nav.launchpad': 'Launchpad', 'soon.toast': "Coming soon. We're still building this.", 'nav.referral': 'Referral', 'nav.api': 'API', 'nav.swap': 'Quick Trade', 'nav.whitepaper': 'Whitepaper', 'nav.lang': 'Language',
    'mmx.heroTitle': 'Become a SORDEX market maker', 'mmx.heroSub': 'Non-custodial, no review, instant onboarding. Sign with your funding address to get an API Key and run your own strategy against the order book.',
    'mmx.f1t': 'Non-custodial', 'mmx.f1d': 'Funds stay locked in your own market-making vault or wallet allowance; the platform can never withdraw, and you can pull out anytime.',
    'mmx.f2t': 'Zero maker fee', 'mmx.f2d': 'Verified makers pay no protocol fee on resting orders; only takers pay the normal fee. Better quotes, better rewards.',
    'mmx.f3t': 'Instant, no review', 'mmx.f3d': 'Sign with your funding address and get an API Key instantly — no manual approval. Rotate the key or update IPs yourself anytime.',
    'mmx.f4t': 'Your own strategy', 'mmx.f4d': 'Submit your own signed quotes via the API with full control of price and timing; or use the public auto market-making rules for one-click hosting.',
    'mmx.flowTitle': 'How it works',
    'mmx.s1t': 'Prepare funds', 'mmx.s1d': 'Keep funds in an EOA wallet, or in a contract vault / multisig (no private key).',
    'mmx.s2t': 'Sign for a key', 'mmx.s2d': 'An EOA signs with its own address; a contract vault first authorizes a signer via setAgent, then that signer signs on its behalf.',
    'mmx.s3t': 'Set IP allowlist', 'mmx.s3d': 'Add your bot egress IPs or ranges — only allowlisted IPs can quote with this key.',
    'mmx.s4t': 'Quote via API', 'mmx.s4d': 'Submit signed quotes with the x-mm-key header. See the API page for docs.',
    'mmx.applyTitle': 'Get your API Key',
    'mmx.connectFirst': 'Connect your wallet to get or manage your API Key.', 'mmx.connectBtn': 'Connect wallet',
    'mmx.maker': 'Funding address (where your market-making funds sit)',
    'mmx.tipContract': 'This is a contract address (vault / multisig). First authorize a signer on it via setAgent from your cold wallet, then connect with that signer address to sign and claim.',
    'mmx.tipEoaSelf': 'This is your connected wallet address — you can sign and claim directly.',
    'mmx.tipEoaOther': 'This is an external wallet address. To claim for it, connect as that address and sign; if it is a contract vault, use its authorized signer instead.',
    'mmx.ips': 'Allowed IPs / ranges (one per line, e.g. 1.2.3.4 or 1.2.3.0/24)', 'mmx.myip': 'Fill in my current egress IP',
    'mmx.labelName': 'Name (optional)', 'mmx.email': 'Email (optional)',
    'mmx.issueBtn': 'Sign and get API Key',
    'mmx.keyWarn': 'Copy and save it now — this key is shown only once and cannot be viewed again after you leave.', 'mmx.copy': 'Copy',
    'mmx.curStatus': 'Status', 'mmx.curIps': 'Allowlist', 'mmx.stActive': 'Active',
    'mmx.ipsHidden': 'Hidden for security. To change it, enter the full allowlist below and submit.',
    'mmx.updateIpBtn': 'Update IP allowlist', 'mmx.rotateTip': 'Clicking "Sign and get API Key" again rotates the key; the old key stops working immediately.',
    'mmx.needWallet': 'Please connect your wallet first.', 'mmx.badMaker': 'Enter a valid funding address.', 'mmx.needIp': 'Add at least one allowed IP or range.',
    'mmx.signing': 'Please complete the signature in your wallet…', 'mmx.submitting': 'Submitting…', 'mmx.issued': 'API Key generated — copy and save it.',
    'mmx.ipUpdated': 'IP allowlist updated.', 'mmx.issueFail': 'Could not get the key, please try again later.', 'mmx.myipFail': 'Could not fetch egress IP, please enter it manually.',
    'pool.addTitle': 'Add liquidity', 'pool.quoteFixed': 'Quote USDT',
    'pool.tabAdd': 'Add liquidity', 'pool.tabMine': 'My liquidity', 'pool.curToken': 'Token',
    'pool.youPayBase': 'Token in', 'pool.youPayQuote': 'USDT in', 'pool.bal': 'Balance {n}', 'ui.max': 'Max',
    'pool.addIntro': 'Enter the token contract address, put in your token and an equal value of USDT, and the platform lays out and maintains the order book automatically under a public rule set. The ratio of the two amounts is the opening price; for already-listed tokens the pairing follows the current book price. Funds stay in a market-making vault under your own address and settle atomically on each fill; the platform host can only place quotes for you under the rules and cannot move your funds out.',
    'pool.pmAuto': 'Pancake price', 'pool.pmCustom': 'Custom price', 'pool.pmRatio': 'By amounts', 'pool.customPh': 'Enter the price you want', 'pool.refSrc': 'Price read from PancakeSwap: {p} USDT (about {d} USDT in the pool). The other side is matched to this price automatically.', 'pool.noRef': "We could not find a reliable PancakeSwap price. You can set the price by the amounts you put in, or enter a price yourself.", 'pool.bookRef': 'This token already has a SorDex order-book price, so the price is locked. PancakeSwap reference: {p} USDT.', 'pool.devWarn': 'Your price is about {p}% away from the PancakeSwap price. A gap this large is easy to arbitrage, so please double-check.', 'pool.devConfirm': 'Your price is about {p}% away from the PancakeSwap price. Arbitrageurs can buy low and sell high against you and your funds will lose value. Continue anyway?', 'wrap.short': 'Not enough BNB. A small amount of BNB must stay in your wallet for network fees, so please top up BNB first.', 'wrap.wrapping': 'Converting BNB to WBNB for trading. Please confirm in your wallet…', 'wrap.unwrap': 'Convert back to BNB', 'wrap.unwrapping': 'Converting back to BNB…', 'wrap.unwrapFail': 'Could not convert back to BNB. Please try again later.', 'pool.myTokens': 'My tokens', 'pool.myTokensLoading': 'Loading the tokens in your wallet…', 'pool.myTokensEmpty': 'No selectable tokens found in your wallet. You can paste a contract address instead.', 'pool.myTokensNeedWallet': 'Please connect your wallet first to pick a token from it.', 'pool.myTokensFail': 'Could not load the tokens in your wallet right now. Please try again later, or paste a contract address.', 'pool.token': 'Token contract address', 'pool.detect': 'Detect', 'pool.tokenPh': '0x… token contract address', 'pool.namePh': 'Name',
    'pool.name': 'Name', 'pool.symbol': 'Symbol', 'pool.decimals': 'Decimals', 'pool.quote': 'Quote', 'pool.logo': 'Logo URL',
    'pool.detecting': 'Detecting token…', 'pool.badAddr': 'Enter a valid BSC (BNB Smart Chain) token contract address.',
    'pool.modeCreate': 'New token: the ratio between your token and USDT amounts sets the opening price.',
    'pool.modeAdd': 'This token is already listed; liquidity will be added at the current book price.',
    'pool.tagNew': 'New listing', 'pool.tagAdd': 'Add to pool', 'pool.tagResume': 'Finish listing',
    'pool.priceInput': 'Listing price (1 token = ? USDT)', 'pool.priceConfirm': 'I have checked this price. Hosted market making will quote around it, so a wrong price could let someone buy your tokens cheaply.',
    'pool.refPancake': 'PancakeSwap price {p}', 'pool.refBook': 'Order book reference {p}', 'pool.refTrade': 'recent trade price {p}', 'pool.refSep': '; ', 'pool.refNone': "There's no order book or trade price to go by yet. Please enter the real price you know.",
    'pool.priceFar': "Your price is more than 20% away from the reference. Please double-check it. Someone may also have placed an off-market order on purpose, so go by the real price you know.",
    'pool.priceNeed': 'Please enter a listing price first.', 'pool.priceConfirmNeed': 'Please check the listing price and tick the confirmation box below.',
    'pool.subPriceTitle': 'Confirm the market-making price', 'pool.subPriceIntro': 'Listing for this pair is not finished yet. Hosted market making will quote both sides around the price you confirm. The default comes from the ratio of the two tokens in your vault; the order book is only a reference, since someone may have placed an off-market order on purpose.', 'pool.subPriceOk': 'Confirm price and continue', 'pool.refVault': 'Vault ratio {p}',
    'pool.hostDiscTitle': 'Authorize platform hosting', 'pool.hostDiscIntro': 'This step lets the platform host place orders on the book for you. Please review what you are authorizing before you sign:', 'pool.hostDiscHost': 'Host address', 'pool.hostDiscScope': 'Applies to', 'pool.hostDiscScopeAll': 'Every pair under this wallet address',
    'pool.hostDiscTtl': 'Valid for', 'pool.hostDiscForever': 'No expiry, until you revoke it', 'pool.hostDiscDays': '{d} days', 'pool.hostDiscCap': 'Spending limit', 'pool.hostDiscCapOn': 'Up to {p}% of your allowance every {w} minutes', 'pool.hostDiscCapOff': 'Quotes stay within the budget you set for each pair and your allowance',
    'pool.hostDiscBand': 'Price range', 'pool.hostDiscBandOn': 'From 1/{f} to {f} times the listing price', 'pool.hostDiscBandOff': 'No price limit',
    'pool.hostDiscNote': 'The host can only place quotes under the quoting rules and cannot move your funds out. You can pause quoting, reset the price range or revoke this at any time under "My liquidity".', 'pool.hostDiscCheck': 'I understand what I am authorizing', 'pool.hostDiscNeed': 'Please tick the confirmation box first.', 'pool.hostDiscOk': 'Continue to sign', 'pool.hostDiscCancel': 'Cancel',
    'pool.doneNoHost': 'Your funds are in, but hosted market making is unavailable right now, so the book is not set up yet. Please come back later and click "Finish listing".', 'mmx.errCapRequired': 'The platform requires a hosting limit before market making can start. Please contact us or try again later.', 'mmx.errBandRequired': 'You authorized an agent directly, so you need to set a price range for this pair first; otherwise none of the agent-signed quotes can fill. Please set the price range on the market maker page.', 'pool.setupCanceled': 'Canceled. No transaction was sent.',
    'pool.rebandTitle': 'Confirm the band center price', 'pool.rebandIntro': 'The band will be set from 1/{f} to {f} times this price, and hosted market making will only quote inside it. Please confirm the real price rather than copying the order book.', 'pool.rebandConfirm': 'Confirm and reset band', 'pool.rebandCancel': 'Cancel',
    'pool.price': 'Mid price (1 token = ? USDT)', 'pool.createFee': 'Listing fee (deters squatting, paid to the platform)',
    'pool.createFeeShort': "Listing a new token costs a {fee} BNB listing fee, plus a little BNB for network gas. Your wallet doesn't have enough BNB, so please top up first.", 'pool.vaultBase': 'Token available in pool', 'pool.vaultQuote': 'USDT available in pool',
    'pool.baseAmt': 'Token amount', 'pool.quoteAmt': 'USDT amount',
    'pool.ratioHint': 'Enter either side and the other is filled in at the opening / current book price. On a first listing, the ratio of your two amounts is the opening price.',
    'pool.pvLevels': 'Levels per side', 'pool.pvWidth': 'Book coverage', 'pool.pvDepth': 'Total committed (in USDT)',
    'pool.pvHint': 'The number of levels, coverage and per-level size are decided automatically from your amounts under the platform rules: the more you put in, the deeper and wider the book. The preview is computed locally and costs no gas.',
    'pool.tooThin': 'The amount is too small to support a usable book. Please increase both your token and USDT amounts.',
    'pool.balShortBase': "You don't have enough {sym} in your wallet (balance: {n}). Please lower the amount.",
    'pool.balShortQuote': "You don't have enough USDT in your wallet (balance: {n}). Please lower the amount.",
    'pool.levelsVal': '{n} per side', 'pool.widthVal': '±{p}%',
    'pool.needWallet': 'Connect your wallet before adding liquidity.', 'pool.needToken': 'Enter and detect a token first.',
    'pool.needAmt': 'Enter the token and USDT amounts to commit.', 'pool.noContract': 'The listing contract is not configured; adding liquidity is unavailable.',
    'pool.notConfigured': 'The market-making contracts are not configured yet; adding liquidity is unavailable. Please try again later or contact the platform.',
    'pool.addBtn': 'Add liquidity & list', 'pool.adding': 'Adding liquidity, confirm each step in your wallet…',
    'pool.stCreating': 'Creating the pair, confirm in your wallet…', 'pool.stCreated': 'Pair created',
    'pool.stDepositing': 'Depositing market-making funds, confirm in your wallet…', 'pool.stDeposited': 'Funds deposited to the vault',
    'pool.stAuthorizing': 'Authorizing the platform market-making agent, confirm in your wallet…',
    'pool.stBanding': 'Setting the market-making price band, confirm in your wallet…',
    'pool.stSigning': 'Your wallet will open for each step in turn. Please confirm each one…', 'pool.stConfirming': 'Submitted; waiting for each to confirm on-chain…',
    'pool.bandFail': 'The market-making price band could not be set, so the listing is not complete yet. Your funds are in the vault — please retry from “My liquidity” shortly.',
    'pool.stSubscribing': 'Starting automated market making…', 'pool.done': 'Done. Your book is being laid out and will be maintained over time.',
    'pool.stIndexing': 'Registering the listing…', 'pool.subFail': 'Market making did not start, so the listing is not complete yet. Your funds are in the vault — please retry from “My liquidity” shortly.', 'pool.metaFail': 'Registering the listing failed, please try again shortly.', 'err.noWallet': 'No browser wallet detected. Please install a wallet extension first.', 'err.wrongNet': 'Please switch to the correct network in your wallet.', 'err.connectFail': 'Could not connect your wallet. Please try again.',
    'wallet.getIt': 'Get it', 'wallet.openingSite': '{n} was not detected. We opened its official site — install it, then refresh this page to connect.', 'wallet.pickTitle': 'Select a wallet', 'wallet.pickHint': 'By connecting you agree to sign transactions with this wallet. SorDex never holds your private keys.', 'wallet.detected': 'Detected', 'wallet.injected': 'Browser wallet', 'wallet.scanQr': 'Scan QR', 'wallet.switch': 'Switch wallet', 'wallet.wcOpening': 'Opening WalletConnect…',
    'err.walletMissing': 'This wallet was not detected. Please install it and try again.', 'err.walletRejected': 'You cancelled the connection in your wallet. Tap “Connect wallet” to try again.', 'err.wcLib': 'The wallet connector is still loading. Please refresh the page and try again.', 'err.wcTimeout': 'The network is slow and the connection timed out. Please try again shortly.',
    'wallet.disconnected': 'Wallet disconnected', 'book.clickFill': 'Click to fill price', 'chart.source': 'Source: on-chain fills', 'chart.candles': 'candles',
    'tax.buy': 'buy', 'tax.sell': 'sell', 'order.noBookForMarket': 'There are no quotes on the book to market-fill against, so please place a limit order instead.', 'order.noCrossable': 'There are no crossable orders on the book right now.',
    'punct.comma': ', ', 'ref.bindOk': 'Bound successfully', 'ref.claimOk': 'Claimed successfully', 'order.sizeUnit': 'Size', 'order.failGeneric': 'The transaction did not go through. Please try again.',
    'pool.detectFail': 'We could not recognize this token right now. Please check the address and try again.',
    'mmx.errBanned': 'This market-maker address has been suspended by the platform. Please contact us.', 'mmx.errHostAuth': 'Platform-hosted market making is not authorized yet. Please complete the "Authorize platform hosting" step first.', 'mmx.errHostDown': 'Platform hosting is under maintenance and cannot be turned on right now. Please try again later.', 'mmx.errLimit': 'You have reached the limit for claiming keys. Please try later or contact us.', 'mmx.errSig': 'The signature was not accepted. Please sign again.', 'mmx.errBadInput': 'Some of the details are invalid. Please check and submit again.', 'pool.metaNotCreator': 'Only the wallet that created this pair can register its name and logo.', 'pool.metaSkip': 'The name and logo were not registered. Market making is not affected, and you can ask the platform to add them later.',
    'ob.title': 'Listing progress', 'ob.needSign': '{n} wallet confirmation(s) left',
    'ob.stepCreate': 'Create pair', 'ob.stepIndex': 'Wait for the pair to go live',
    'info.section': 'About this token', 'info.edit': 'Edit details', 'info.editLink': 'Edit token details', 'info.back': 'Token details', 'info.title': 'Token details',
    'info.newBanner': 'Your token is listed. Now you can add its details, which will appear on the token page. You can also skip this and come back any time.',
    'info.hint': 'Only the wallet that created this pair can edit these details. Saving asks you to sign a message in your wallet, which costs no gas. Blank fields are not shown.',
    'info.name': 'Display name', 'info.namePh': 'e.g. Token Finance', 'info.logo': 'Logo URL', 'info.desc': 'About the project',
    'info.descPh': 'What the project does, what the token is used for, the team and the roadmap', 'info.website': 'Website', 'info.twitter': 'X (Twitter)', 'info.telegram': 'Telegram',
    'info.discord': 'Discord', 'info.whitepaper': 'Whitepaper', 'info.email': 'Contact email', 'info.emailPh': 'Kept private. Only the platform sees it, so we can reach your team',
    'info.xPh': 'https://x.com/… or @handle', 'info.tgPh': 'https://t.me/… or @handle',
    'info.emailKept': 'An email is already on file. Leave this blank to keep it.', 'info.save': 'Save', 'info.later': 'Fill in later',
    'info.logoUpload': 'Upload image', 'info.logoUploading': 'Processing the image…', 'info.logoTip': 'The image is cropped to a square and resized to 256x256 automatically. You can also paste an image link.', 'info.logoBadType': 'Only PNG, JPG and WebP images are supported. Please pick another file.', 'info.logoTooBig': 'That image is too large. Please choose one under 5 MB.', 'info.logoUploadFail': 'The image could not be uploaded. Please try another image or try again later.', 'info.autoFilled': 'The name and logo were filled in from on-chain data and public token lists. Please check them before saving.', 'info.signing': 'Please sign in your wallet…', 'info.saving': 'Saving…', 'info.saved': 'Token details updated',
    'info.empty': "The project hasn't added any details yet.",
    'info.needWallet': 'Please connect the wallet that created this pair. You can edit once it is connected.',
    'info.platformListed': 'This pair was listed directly by the platform, so its details are maintained by the platform. Please contact us if anything needs changing.',
    'info.notCreator': "The connected wallet didn't create this pair (it was created by {a}), so you can only view these details. Switch to that wallet to edit them.",
    'info.notCreatorShort': 'Only the wallet that created this pair can edit its details. Please switch to that wallet and try again.',
    'info.sigAgain': 'That signature has expired. Please click Save again to sign a new one.', 'info.tooFast': "You're doing that too often. Please wait a minute and try again.",
    'info.badField': "One of the fields isn't in the right format. Please check and save again.", 'info.saveFail': "The details couldn't be saved. Please try again shortly.", 'info.rejected': 'You cancelled the signature in your wallet, so nothing was saved.',
    'info.bad.logo': 'The logo needs to be an image link starting with https.', 'info.bad.website': 'The website needs to be a link starting with https.', 'info.bad.whitepaper': 'The whitepaper needs to be a link starting with https.',
    'info.bad.twitter': 'For X (Twitter), enter an x.com link or an @handle.', 'info.bad.contactTg': 'For Telegram, enter a t.me link or an @handle.',
    'info.bad.discord': 'For Discord, enter an invite link starting with discord.gg.', 'info.bad.contactEmail': "That email address doesn't look right. Please check it.", 'info.bad.description': 'The project description can be at most 2000 characters.', 'ob.stepApproveBase': 'Approve token', 'ob.stepApproveQuote': 'Approve USDT', 'ob.stepDeposit': 'Deposit funds', 'ob.stepAgent': 'Authorize platform hosting', 'ob.stepBand': 'Set price band', 'ob.stepCap': 'Set hosting limit', 'ob.stepSubscribe': 'Start market making',
    'ob.pending': 'Pending', 'ob.doing': 'In progress', 'ob.done': 'Done', 'ob.skip': 'Ready', 'ob.signBtn': 'Sign next step',
    'ob.signHint': 'Your wallet opens automatically for each step. Confirm them one by one and keep this page open. If a step does not finish, tap the button to continue it yourself.', 'ob.autoWait': 'Waiting for wallet confirmation ({i}/{n}) · {s}…', 'ob.retryBtn': 'Continue signing ({i}/{n}) · {s}', 'ob.stuckBtn': 'Wallet did not open? Try again ({i}/{n}) · {s}', 'ob.stuckHint': 'Your wallet does not seem to have opened. Check your wallet for a pending request first; if there is an old request for this step, reject it, then tap the button below to try again so it is not submitted twice.', 'ob.stoppedRejected': 'You cancelled this step in your wallet. Tap the button below to continue.', 'ob.stoppedError': 'This step was not sent. Please check your wallet, then tap the button below to continue.',
    'ob.resumeTitle': 'Previous listing unfinished', 'ob.resumeDesc': 'Your previous {sym} listing did not finish. Any funds already deposited are safe in the vault. You can resume, or cancel this (funds stay in the vault and can be withdrawn anytime from “My liquidity”).', 'ob.resume': 'Resume', 'ob.cancel': 'Cancel',
    'pool.exists': 'This token is already listed; switched to adding liquidity.',
    'pool.mineTitle': 'My market making', 'pool.mineSrc': 'Funds locked in the vault',
    'pool.mineIntro': 'Your market-making funds and current book per pair. Removing liquidity pulls the quotes proportionally and returns funds to the vault; withdrawing from the vault goes through a safe lock-up window you can cancel anytime.',
    'pool.mineEmpty': 'No active market-making pairs yet. Add liquidity above to begin.',
    'pool.mineLoading': 'Loading your positions…',
    'pool.cardBase': 'Token balance', 'pool.cardQuote': 'USDT balance', 'pool.cardPending': 'Pending withdrawal', 'pool.reqAt': 'Requested', 'pool.unlockAt': 'Unlocks', 'pool.leftMin': '{n} min left', 'pool.unlocked': 'Unlocked, ready to withdraw',
    'pool.cardAvail': 'Available',
    'pool.removeLabel': 'Remove', 'pool.removeBtn': 'Remove',
    'pool.removeAmt': 'You will redeem {n} {sym}', 'pool.removeAmtPair': 'You will withdraw proportionally: {list}', 'pool.removeConfirm': 'Confirm withdrawal',
    'pool.execBtn': 'Execute withdrawal', 'pool.cancelBtn': 'Cancel withdrawal',
    'pool.hostTitle': 'Hosted market making', 'pool.hostAgent': 'Platform hosting', 'pool.hostOn': 'Authorized until {d}', 'pool.hostOnForever': 'Authorized, no expiry', 'pool.hostOff': 'Not authorized (hosted quoting is off)', 'pool.hostExpired': 'Authorization expired (hosted quoting is off)',
    'pool.hostBand': 'Price guard band', 'pool.hostBandNone': 'Not set (no price limit)', 'pool.hostBandRange': '{lo} to {hi} USDT',
    'pool.hostBandOut': 'The current price {p} is outside your guard band, so hosted quoting is paused. Reset the band to the current price.',
    'pool.hostRebandBtn': 'Reset band to current price', 'pool.hostRevokeBtn': 'Revoke platform hosting',
    'pool.hostRevokeAsk': 'Once revoked, the platform can no longer quote for you, and every quote it already sent is cancelled right away. Revoke now?',
    'pool.hostNoMid': 'There is no reference price for this pair right now, so the band cannot be reset yet.', 'pool.hostBadPrice': 'The price is too small to turn into a valid band. Please contact the platform.',
    'pool.hostBusy': 'Please confirm in your wallet…', 'pool.hostRebandOk': 'Band updated to 1/{f}x to {f}x of the current price.', 'pool.hostRevokeOk': 'Platform hosting revoked. All earlier quotes are now void.',
    'pool.hostFail': 'That did not go through. Please try again in a moment.',
    'pool.removing': 'Withdrawing, confirm in your wallet…', 'pool.removed': 'Withdrawn. The funds are back in your wallet.', 'pool.quoteState': 'Quoting', 'pool.quoteLive': 'Live', 'pool.quotePaused': 'Paused', 'pool.pauseHint': 'Pausing stops every quote you have on every pair right away, including platform-hosted market making. Your funds stay in your own wallet and are not affected.', 'pool.resumeHint': 'After you resume, hosted market making re-quotes automatically with your settings. Hosted quotes signed before the pause have all been cancelled and can no longer fill.', 'pool.pauseBtn': 'Pause quoting', 'pool.resumeBtn': 'Resume quoting', 'pool.pauseAsk': 'Pausing stops every quote you have on every pair right away. Pause now?',
    'pool.execOk': 'Withdrawal received.', 'pool.cancelOk': 'Withdrawal cancelled.',
    'pool.noPending': 'No pending withdrawal to execute.', 'pool.notUnlocked': 'The withdrawal is still within the lock-up window, unlocks at:',
    'pool.advTitle': 'I am a professional market maker / want a custom strategy',
    'pool.advIntro': 'The one-click market making above suits most token issuers. If you are a professional market maker or need a custom strategy (manual quoting, allowance-based market making where funds stay in your own wallet, etc.), leave your email and we will reach out to onboard you.',
    'pool.advEmail': 'Email', 'pool.advToken': 'Token contract address (optional)', 'pool.advNote': 'What you need (optional)',
    'pool.advBtn': 'Submit', 'pool.advSubmitting': 'Submitting…',
    'pool.advBadEmail': 'Please enter a valid email address.', 'pool.advOk': 'Got it. We will reach out to you by email shortly.',
    'pool.advFail': 'Submission failed, please try again later.',
    'pool.advTooMany': 'Too many submissions, please try again in a moment.',
    'pool.detectFail': 'Could not detect the token. Please check the contract address and try again.',
    'pool.addFail': 'Adding liquidity did not go through, please try again later.', 'pool.needCustomPx': 'You chose a custom price. Please enter the opening price first.',
    'pool.txReverted': 'The step "{step}" did not go through on-chain, and no funds were lost. Click "Add liquidity & list" again: finished steps are skipped and it picks up from here.',
    'pool.rebandReverted': 'Resetting the price band did not go through on-chain. Please try again shortly.',
    'pool.opFail': 'The operation did not go through, please try again later.',
    'pool.userRejected': 'You cancelled the request in your wallet.',
    'swap.title': 'Quick Trade', 'swap.sub': 'Pick a token and amount, fill at market against the live book',
    'swap.buy': 'Buy', 'swap.sell': 'Sell', 'swap.youPay': 'You pay', 'swap.youGet': 'You receive (est.)',
    'swap.token': 'Token', 'swap.slip': 'Max slippage', 'swap.avgPrice': 'Avg price', 'swap.impact': 'Price impact',
    'num.noNegative': 'Only positive numbers are allowed, so the previous value was kept.', 'num.noExp': 'Please type the number in full; formats like 1e5 are not supported, so the previous value was kept.', 'num.digitsOnly': 'Only digits and a decimal point are allowed, so the previous value was kept.', 'num.maxDec': 'Up to {n} decimal places; the extra digits were removed.', 'num.noDec': 'Only whole numbers are allowed here.',
    'err.decMismatch': 'The decimals reported for this token do not match the chain, so we stopped to keep your funds safe. Please refresh the page and try again, or contact us.', 'swap.minGet': 'Min received', 'swap.maxPay': 'Max you pay', 'swap.fee': 'Fee', 'swap.btnBuy': 'Market buy', 'swap.btnSell': 'Market sell',
    'swap.transferTax': 'Token transfer tax', 'swap.taxUnknown': 'This token may charge a transfer tax; the amount you actually receive can be lower.',
    'swap.submitting': 'Submitting…', 'swap.done': 'Trade submitted, waiting for on-chain confirmation.',
    'swap.badAmount': 'Please enter a valid amount.', 'swap.selectToken': 'Please pick a token to trade first.',
    'swap.noLiq': 'There are no crossable orders on the book right now. Try again later or use a limit order on the Trade page.',
    'swap.insufficient': 'Not enough depth on the book; only a partial fill is possible.',
    'swap.enterAmount': 'Enter an amount to see the estimated fill.', 'swap.flip': 'Flip buy/sell',
    'mkt.hint': 'Tap any row for token details', 'mkt.depth': 'Book depth', 'mkt.open': 'Open orders',
    'mkt.chg': '24h change', 'mkt.vol': '24h volume', 'mkt.notOpen': 'Not open', 'dl.tag': 'Delisted', 'dl.hint': 'This pair has been delisted and can no longer be traded. You can withdraw the funds and cancel the orders left in it at any time.', 'dl.reason': 'Reason: ', 'dl.vault': 'Market-making funds', 'dl.withdraw': 'Withdraw all to wallet', 'dl.orders': 'Open orders', 'dl.cancel': 'Cancel all', 'mkt.paused': 'Trading paused', 'tn.paused': 'Trading on this pair is paused. You cannot place orders or trade right now, but you can cancel orders, and market-making funds can be withdrawn at any time.', 'tn.hidden': 'This pair has too little liquidity and has been hidden from the market list. If liquidity does not recover, it will be delisted on {d}. After delisting you can still cancel orders and withdraw funds.', 'tn.notice': 'Notice: ',
    'mkt.dimVol': 'Volume', 'mkt.dimGain': 'Gainers', 'mkt.dimNew': 'New', 'mkt.dimAll': 'All',
    'mkt.topVol': 'Top volume', 'mkt.topGain': 'Top gainers', 'mkt.topNew': 'New listings', 'mkt.pairsCount': 'pairs · Quote USDT',
    'home.title': 'Non-custodial spot order-book DEX', 'home.sub': 'Placing an order locks assets in the contract; each fill settles atomically back to your wallet. No deposits or withdrawals, and the platform can never touch your funds.',
    'home.ctaTrade': 'Start trading', 'home.ctaList': 'List a token', 'home.recommend': 'Recommended markets', 'home.viewAll': 'View all',
    'home.tvl': 'Total value locked', 'home.vol24': '24h volume', 'home.listed': 'Listed tokens',
    'home.ctaCardTitle': 'Start trading, or list your token in minutes', 'home.ctaCardSub': 'Quote is always USDT; add liquidity once and your token is listed and open for trading.',
    'home.f1t': 'Non-custodial order book', 'home.f1d': 'On-chain escrowed orders, permissionless matching, atomic settlement — the platform never holds your principal.',
    'home.f2t': 'Permissionless listing', 'home.f2d': 'Anyone lists a token straight from their wallet — add liquidity once and it is live. Quote is always USDT and trading opens right away.',
    'home.f3t': 'Self-managed token tax', 'home.f3d': 'Transfer tax lives in the token’s own contract and is charged once per fill by its own rules, just like an AMM — the platform adds none of its own.',
    'home.f4t': 'Aggregator-ready', 'home.f4d': 'Standard CoinGecko/CMC data endpoints so third-party trackers can list SorDex directly.',
    'tk.goTrade': 'Trade', 'tk.chart': 'Price', 'tk.info': 'Pair info',
    'tk.base': 'Base token', 'tk.quote': 'Quote', 'tk.vol24': '24h volume', 'tk.bestBid': 'Best bid',
    'tk.bestAsk': 'Best ask', 'tk.spread': 'Spread', 'tk.open': 'Opens', 'tk.openNow': 'Open', 'tk.lastPrice': 'Last price',
    'tk.backMkt': 'Markets', 'tk.price': 'Price', 'tk.high': '24h high', 'tk.low': '24h low', 'tk.trades24': 'Trades (24h)',
    'tk.contract': 'Contract', 'tk.decimals': 'Decimals', 'tk.takerFee': 'Taker fee', 'tk.makerFee': 'Maker fee', 'tk.projTax': 'Project tax', 'tk.opened': 'Opened',
    'tk.website': 'Website', 'tk.telegram': 'Telegram', 'tk.explorer': 'Explorer', 'tax.none': 'None (sordexTax)',
    'tk.tf1h': '1H', 'tk.tf24h': '24H', 'tk.tf7d': '7D', 'tk.tf30d': '30D', 'tk.tfall': 'All',
    'mkt.tax': 'Project tax', 'mkt.empty': 'No pairs listed yet.', 'mkt.enter': 'Trade',
    'list.title': 'Pre-listing check', 'list.intro': 'Enter a token address to run an on-chain safety scan. The scan is read-only and costs no gas. Passing does not mean the token is safe; listing still requires manual review.',
    'list.token': 'Token address', 'list.scan': 'Run scan', 'list.scanning': 'Scanning…',
    'list.apply': 'Submit listing request', 'list.applyHint': 'Listing is reviewed: submit the token, pair, tick and minimum order size; the platform multisig approves. Trading opens only after approval.',
    'list.base': 'Base token', 'list.quote': 'Quote token', 'list.email': 'Contact', 'list.submit': 'Submit',
    'list.badAddress': 'Enter a valid token contract address', 'list.applied': 'Request received. We will contact you shortly.',
    'list.mmTitle': 'Bootstrap market making', 'list.mmIntro': 'A newly listed pair usually has no depth. Deposit market-making collateral here and place a row of limit quotes along an AMM curve to seed the book. Funds stay locked in the market-making vault, settlement is atomic, and nothing is custodial.',
    'list.mmPair': 'Market-making pair', 'list.mmConnectFirst': 'Connect your wallet before market making.',
    'list.mmDeposit': 'Step 1: deposit collateral', 'list.mmDepositHint': 'Sell quotes consume vault base, buy quotes consume vault quote. They are two different currencies, each accounted separately and never borrowing from the other. Total quotes on each side never exceed that currency vault balance.',
    'list.mmVaultBase': 'Vault base available', 'list.mmVaultQuote': 'Vault quote available',
    'list.mmBaseAmt': 'Base amount to deposit', 'list.mmQuoteAmt': 'Quote amount to deposit',
    'list.mmDepBase': 'Deposit base', 'list.mmDepQuote': 'Deposit quote',
    'list.mmWithdraw': 'Withdraw collateral', 'list.mmWithdrawHint': 'Withdrawing takes two steps: submit a request, then execute it after a lock-up window; you can cancel anytime during the window. The lock-up lets in-flight signed quotes settle safely.',
    'list.mmPendBase': 'Base pending', 'list.mmPendQuote': 'Quote pending', 'list.mmNone': 'None',
    'list.mmUnlockAt': 'unlocks at', 'list.mmUnlocked': 'ready', 'list.mmNoPair': 'Select a trading pair first.',
    'list.mmWdBaseAmt': 'Base amount to withdraw', 'list.mmWdQuoteAmt': 'Quote amount to withdraw', 'list.mmWdReq': 'Request withdrawal',
    'list.mmWdExecBase': 'Execute base withdrawal', 'list.mmWdExecQuote': 'Execute quote withdrawal', 'list.mmWdCancelBase': 'Cancel base', 'list.mmWdCancelQuote': 'Cancel quote',
    'list.mmWdRequesting': 'Submitting withdrawal request, confirm in your wallet…', 'list.mmWdRequested': 'Withdrawal requested. After the lock-up ends, click Execute to receive funds.',
    'list.mmWdExecuting': 'Executing withdrawal, confirm in your wallet…', 'list.mmWdDone': 'Withdrawal complete; funds are back in your wallet.',
    'list.mmWdCancelling': 'Cancelling withdrawal…', 'list.mmWdCancelled': 'Withdrawal request cancelled.',
    'list.mmNoPending': 'No pending withdrawal to execute.', 'list.mmNotUnlocked': 'Not unlocked yet; execute after:',
    'list.mmLadder': 'Step 2: curve ladder parameters', 'list.mmLadderHint': 'Discretize the collateral into a row of limit orders along an AMM curve: several levels on each side of the mid, with smaller size the further from the mid. This runs the bot ladder algorithm once in your browser.',
    'list.mmMid': 'Mid price', 'list.mmLevels': 'Levels per side', 'list.mmHalfSpread': 'Half spread (bps)', 'list.mmWidth': 'Range width (bps)',
    'list.mmPreview': 'Preview ladder', 'list.mmPreviewHint': 'Preview is a local calculation only. It costs no gas and submits nothing. Sign and place once it looks right.',
    'list.mmSide': 'Side', 'list.mmPrice': 'Price', 'list.mmQty': 'Size', 'list.mmSell': 'Sell', 'list.mmBuy': 'Buy',
    'list.mmTotalBase': 'Total sell base', 'list.mmTotalQuote': 'Total buy quote spent',
    'list.mmPlace': 'Step 3: sign and place', 'list.mmPlaceHint': 'Sign each quote with your wallet via EIP-712 and submit it to the matching layer. Signing costs no gas. When the market moves, re-signing to reprice is also gasless, and funds stay locked in the vault.',
    'list.agentState': 'Agent status: ', 'list.agentTitle': 'Gasless market-making approval (recommended)', 'list.agentHint': 'Authorize a local agent key that can only place quotes and can never withdraw (one on-chain signature, valid 30 days by default). After that, the ladder below is signed locally by the agent with no per-quote wallet pop-ups. Revoke anytime; it also expires automatically, and funds always stay locked in your vault.',
    'list.agentOn': 'Authorized, valid until', 'list.agentOff': 'Not authorized (the ladder will be signed per quote with your wallet)',
    'list.agentAuth': 'Authorize market-making agent', 'list.agentRevoke': 'Revoke',
    'list.agentAuthorizing': 'Authorizing, confirm in your wallet…', 'list.agentAuthorized': 'Authorized. The ladder will now sign automatically with no per-quote confirmations.',
    'list.agentRevoking': 'Revoking authorization…', 'list.agentRevoked': 'Agent authorization revoked.',
    'list.agentNoKey': 'Could not create an agent key in this browser; check your browser storage settings.',
    'list.botTitle': 'Hosted market-making bot (optional)',
    'list.botHint': 'Let the platform bot market-make for you: first authorize its agent address (quote-only, never withdraws, 30 days by default); then start it on the pair and parameters selected above. The bot keeps quoting from your vault funds and repricing incrementally, with no need to keep this page open. Revoke/stop anytime; it also auto-expires.',
    'list.botAddr': 'Bot agent address: ', 'list.botAuthState': 'Authorization: ', 'list.botSubState': 'Hosting: ',
    'list.botAuth': 'Authorize hosted bot', 'list.botRevoke': 'Revoke', 'list.botStart': 'Start hosted market-making', 'list.botStop': 'Stop hosting',
    'list.botAuthorizing': 'Authorizing, confirm in your wallet…', 'list.botAuthorized': 'Authorized. You can start hosted market-making now.',
    'list.botRevoking': 'Revoking…', 'list.botRevoked': 'Hosted bot authorization revoked.',
    'list.botAuthOn': 'Authorized, valid until', 'list.botAuthOff': 'Not authorized',
    'list.botNeedAuth': 'Authorize the hosted bot agent first.', 'list.botStarting': 'Starting…', 'list.botStarted': 'Hosted market-making started; the bot will keep quoting.',
    'list.botStopping': 'Stopping…', 'list.botStopped': 'Hosted market-making stopped.',
    'list.botSubOn': 'Hosting (pair #', 'list.botSubOff': 'Not hosting',
    'list.botUnavail': 'Hosted market-making is not enabled on this network.',
    'list.mmPlaceBtn': 'Sign and place', 'list.mmClearBtn': 'Withdraw all quotes',
    'list.mmBotTitle': 'Managed market-making bot', 'list.mmBotHint': 'The bot runs on the server around the clock, recomputing this curve ladder as the market moves, repricing gaslessly, with inventory skew and volatility widening. The "Sign and place" above is the non-custodial version that runs the same algorithm once in your browser; enable the managed bot when you need continuous repricing. The bot holds only a signing key and cannot withdraw.',
    'list.mmNeedParams': 'Enter valid market-making parameters (mid, levels, spread)', 'list.mmNoLadder': 'The current vault balance and parameters produce no levels. Deposit collateral or adjust the parameters first.',
    'list.mmSigning': 'Signing quote', 'list.mmOf': 'of', 'list.mmPlaced': 'quotes submitted; the book is updated.', 'list.mmPlacedUnit': 'placed, succeeded',
    'list.mmCleared': 'All quotes withdrawn.', 'list.mmDepositing': 'Depositing, confirm in your wallet…', 'list.mmDeposited': 'Deposit confirmed.',
    'list.mmBadAmt': 'Enter a valid amount to deposit',
    'wiz.title': 'List a token', 'wiz.quoteFixed': 'Quote fixed to USDT',
    'wiz.s1': 'Token', 'wiz.s2': 'Liquidity', 'wiz.s3': 'Opening', 'wiz.s4': 'Confirm', 'wiz.s5': 'Done',
    'wiz.s1hint': 'Enter the token contract address. Name, symbol and logo are detected automatically and can be edited. The quote currency is fixed to USDT. This step only reads on-chain data and costs no gas.',
    'wiz.token': 'Token contract address', 'wiz.detect': 'Detect token', 'wiz.name': 'Name', 'wiz.symbol': 'Symbol', 'wiz.decimals': 'Decimals', 'wiz.quote': 'Quote', 'wiz.logo': 'Logo URL',
    'wiz.next': 'Next', 'wiz.back': 'Back',
    'wiz.s2hint': 'Set the opening price and deposit market-making funds into the vault pool. Sell quotes draw on the pool’s tokens and buy quotes on its USDT; the two are counted separately and never borrow from each other. Funds stay locked in the vault, settled atomically on each fill, never custodied.',
    'wiz.price': 'Opening price (1 token = ? USDT)', 'wiz.deposit': 'Deposit market-making funds',
    'wiz.vaultBase': 'Token available in pool', 'wiz.vaultQuote': 'USDT available in pool',
    'wiz.baseAmt': 'Token amount', 'wiz.quoteAmt': 'USDT amount', 'wiz.depBoth': 'Deposit market-making funds (both)', 'wiz.depBothHint': 'Both sides are funded at the opening price: enter either amount and the other is filled in automatically. Your wallet will approve each token as needed, then deposit both in a single transaction.', 'wiz.depositingBoth': 'Depositing both tokens, confirm in your wallet…',
    'wiz.autoTitle': 'Auto-place quotes', 'wiz.auto': 'Place a ladder of limit quotes along the AMM curve at open (signed per level in your browser, non-custodial)',
    'wiz.s3mm': 'Opening market-making', 'wiz.s3mmHint': 'At open, a ladder of limit quotes is placed around the opening price along the AMM curve and kept alive by the platform hosted agent: the price is fixed and does not move with the market, filled levels are automatically replenished, and your book is maintained over time. Funds always stay locked in the market-making vault; the agent can only place quotes for you and can never withdraw (non-custodial). You can stop it anytime on the market-making page. This step is required.',
    'wiz.needMMParams': 'Enter valid market-making parameters: levels per side ≥ 1, half spread > 0, and range width greater than the half spread.',
    'wiz.sumMM': 'Opening market-making', 'wiz.mmAgentUnavail': 'The platform hosted agent is unavailable right now; please try again later or contact the platform.',
    'wiz.mmAuthorizing': 'Authorizing the platform hosted agent, confirm in your wallet…', 'wiz.mmSubscribing': 'Starting fixed-grid market-making…',
    'wiz.mmStarted': 'Fixed-grid market-making started', 'wiz.mmSubFailed': 'Failed to start market-making; please retry on the market-making page.',
    'wiz.levels': 'Levels per side', 'wiz.half': 'Half spread (bps)', 'wiz.width': 'Range width (bps)', 'wiz.preview': 'Preview ladder',
    'wiz.previewEmpty': 'The current deposits and parameters produce no levels. Deposit more or adjust the parameters.',
    'wiz.s3hint': 'Choose when the pair opens for trading. Before it opens you can lay out your quotes (they sit in the pool but no one can take them); at the opening time it opens automatically, with no action from anyone. Leave a contact so the platform can reach you if something goes wrong.',
    'wiz.openDelay': 'Opening time', 'wiz.now': 'Immediately', 'wiz.in10': 'In 10 minutes', 'wiz.in30': 'In 30 minutes', 'wiz.custom': 'Custom', 'wiz.customMin': 'Custom (minutes)',
    'wiz.tg': 'Telegram', 'wiz.email': 'Email',
    'wiz.s4hint': 'After you confirm, your wallet completes the listing: first one transaction to create the pair (you pay the gas), then you authorize the platform hosted agent and start fixed-grid market-making (one approval transaction + one signature); the agent then lays out and maintains your book.',
    'wiz.sumOpen': 'Opens for trading', 'wiz.yes': 'Yes', 'wiz.no': 'No', 'wiz.create': 'Confirm and list',
    'wiz.creating': 'Creating the pair, please confirm in your wallet…', 'wiz.created': 'Pair created,',
    'wiz.checking': 'Running pre-flight checks, please wait…',
    'wiz.errExists': 'This token already has a trading pair, so there is no need to create it again. You can find it on the Trade page and start trading.',
    'wiz.errNotContract': 'This address is not a valid token contract. Please make sure you entered a token contract address on BNB Smart Chain (BSC) mainnet.',
    'wiz.errZeroAddr': 'The token address is invalid, or it is the USDT quote token itself. Please enter the contract address of the token you want to list.',
    'wiz.errBadFee': 'The listing fee does not match the current on-chain setting. Please refresh the page and try again.',
    'wiz.errBadTick': 'The price precision is invalid. Please go back and set the opening price again.',
    'wiz.errOpenTooFar': 'The opening time can be at most 7 days from now. Please choose an earlier opening time.',
    'wiz.errBadParams': 'The minimum order size or value is set too large. Please go back and check the parameters.',
    'wiz.errSimFail': 'The pre-flight check for creating this pair did not pass. The token may already be listed, or a parameter may be invalid. Please check and try again.',
    'wiz.needToken': 'Please detect the token first', 'wiz.needPrice': 'Please enter a valid opening price', 'wiz.noContract': 'Listing contract is not configured, cannot create a pair right now.',
    'wiz.pairId': 'Pair ID', 'wiz.doneTitle': 'Listing complete', 'wiz.nowOpen': 'Open for trading',
    'wiz.doneTip': 'The pair is created. It opens for trading automatically at the opening time, with no action from anyone. You can add to or adjust the book any time on the market-making page.',
    'wiz.another': 'List another', 'wiz.goMM': 'Go to market-making',
    'mm.title': 'Market making metrics', 'mm.src': 'From the on-chain book', 'mm.mid': 'Mid price', 'mm.spread': 'Spread',
    'mm.bidDepth': 'Bid depth', 'mm.askDepth': 'Ask depth', 'mm.twoSided': 'Two-sided', 'mm.mine': 'My orders',
    'mm.hint': 'Market makers are assessed on two-sided depth, spread and uptime. Maker fee is 0.1% and taker fee 0.3%; a certified market maker’s maker fee is fully rebated after each fill and claimable on the referral page.',
    'mm.modeHosted': 'Managed bot', 'mm.modeManual': 'Manual', 'mm.recommended': 'Recommended', 'mm.step3': 'Step 3 · Start market-making',
    'mm.hostedDesc': 'Hand it to the platform’s always-on bot: it quotes around the clock and reprices automatically — no need to keep the page open. Funds stay locked in your vault; the bot can only place orders, never withdraw.',
    'mm.manualDesc': 'Place the ladder yourself by signing in the browser. Optionally authorize a local gasless agent so repricing no longer prompts each time. Best for one-off seeding or advanced users.',
    'cust.title': 'Fund custody', 'cust.vault': 'Deposit to vault', 'cust.allowance': 'Wallet allowance',
    'mmkey.title': 'Market-maker access', 'mmkey.status': 'Access status: ',
    'mmkey.intro': 'Market making requires approval first: sign an application with your market-making address, and once the platform approves it you can claim an API key. The page attaches it to your quotes automatically. The key is an access credential only — it is non-custodial, cannot withdraw, and cannot quote for any other address.',
    'mmkey.applyBtn': 'Apply for access', 'mmkey.fetchBtn': 'Claim API key',
    'mmkey.stNone': 'Not applied', 'mmkey.stPending': 'Under review', 'mmkey.stApproved': 'Approved', 'mmkey.stRejected': 'Rejected', 'mmkey.stRevoked': 'Revoked',
    'mmkey.haveKey': 'Approved — API key saved on this device', 'mmkey.notRequired': 'No application needed right now',
    'mmkey.applied': 'Application submitted, please wait for review', 'mmkey.fetched': 'API key claimed and saved on this device — you can quote now',
    'mmkey.needApprove': 'Your application is not approved yet', 'mmkey.connectFirst': 'Please connect your wallet first',
    'cust.vaultDesc': 'Deposit market-making funds into the platform vault contract; fills are debited from the vault. Best for ordinary market makers who are fine custodying funds in the contract.',
    'cust.allowanceDesc': 'Keep funds in your own wallet or treasury contract and only grant the settlement contract a spending allowance; fills debit your wallet directly up to that allowance, which you can raise or revoke anytime. Best for project teams and pro market makers who will not move funds onto the platform.',
    'cust.enableTitle': 'Enable allowance market-making', 'cust.state': 'Allowance mode: ', 'cust.on': 'On', 'cust.off': 'Off',
    'cust.enableHint': 'Switch your market-making mode to wallet allowance. Once on, quotes you (or your authorized agent) sign settle straight from your wallet up to the allowance, bypassing the platform vault. You can switch back to vault mode anytime.',
    'cust.enableBtn': 'Enable allowance mode', 'cust.disableBtn': 'Switch back to vault',
    'cust.switching': 'Switching, confirm in your wallet…', 'cust.enabled': 'Allowance market-making enabled.', 'cust.disabled': 'Switched back to vault mode.',
    'cust.approveTitle': 'Approve market-making allowance',
    'cust.approveHint': 'Grant the settlement contract a spending allowance for base and quote separately: sell quotes draw on the base allowance, buy quotes on the quote allowance. The allowance is the fill ceiling in this mode, and your worst-case loss ceiling — approve only what you are willing to market-make with, never unlimited; you can top it up anytime, or revoke it to zero in one click.',
    'cust.budgetBase': 'Base available to quote', 'cust.budgetQuote': 'Quote available to quote',
    'cust.budgetNote': 'Each is the lesser of your allowance and your wallet balance.',
    'cust.baseAmt': 'Base allowance amount', 'cust.quoteAmt': 'Quote allowance amount',
    'cust.approveBase': 'Approve base', 'cust.approveQuote': 'Approve quote', 'cust.revokeAll': 'Revoke all allowances',
    'cust.approving': 'Approving, confirm in your wallet…', 'cust.approved': 'Approved.',
    'cust.revoking': 'Revoking allowances, confirm in your wallet…', 'cust.revoked': 'All market-making allowances revoked.',
    'cust.bandTitle': 'Price-band protection (optional, strongly recommended)',
    'cust.bandHint': 'Use your main wallet to set an acceptable price band for this pair: any quote filling below the floor or above the ceiling is rejected. Even if an agent key leaks or is misused, fills can only happen inside the band you set, capping bad-price losses. Leave a side blank to leave it unbounded.',
    'cust.bandFloor': 'Minimum fill price (1 base = ? quote)', 'cust.bandCeil': 'Maximum fill price (1 base = ? quote)',
    'cust.bandSet': 'Set price band', 'cust.bandClear': 'Clear price band',
    'cust.bandSetting': 'Submitting price band, confirm in your wallet…', 'cust.bandDone': 'Price band updated.',
    'cust.bandBad': 'The minimum fill price cannot be higher than the maximum.', 'cust.bandCurLabel': 'Current band: ', 'cust.bandNone': 'Not set',
    'mm.strategy': 'Curve laddering', 'mm.strategyHint': 'Discretize capital into a row of limit orders along an AMM curve, and shift them by amending prices instead of cancelling and re-placing. This is not an AMM pool; the output is ordinary limit orders.',
    'mm.yes': 'Yes', 'mm.no': 'No',
    'ref.title': 'Referral', 'ref.src': 'Based on fees actually collected', 'ref.inviter': 'Referrer address',
    'ref.bind': 'Bind referrer', 'ref.bindHint': 'Binding is only possible before your first trade and cannot be changed afterwards.',
    'ref.claimable': 'Claimable fee rebate', 'ref.myAddress': 'My address', 'ref.claimableAmt': 'Total claimable',
    'ref.claim': 'Claim', 'ref.hint': 'Split: platform 50%, level-1 referrer 30%, level-2 referrer 10%, safety reserve 10%. Rebates are a subset of fees, so volume farming cannot profit.',
    'ref.needWallet': 'Connect your wallet first', 'ref.badInviter': 'Enter a valid referrer address',
    'scan.pass': 'Pass', 'scan.review': 'Manual review', 'scan.block': 'Rejected', 'scan.address': 'Address', 'scan.owner': 'Owner', 'scan.none': 'No risks found',
    'wallet.connect': 'Connect wallet', 'wallet.connectShort': 'Connect', 'wallet.connected': 'Connected', 'wallet.title': 'Wallet',
    'status.connecting': 'Connecting to the network…', 'status.ok': 'Wallet connected', 'status.fail': 'BSC network unreachable',
    'tx.pending': 'Transaction submitted, waiting for confirmation…', 'tx.success': 'Transaction confirmed on-chain.', 'tx.failed': 'Transaction failed or rejected, please try again.', 'tx.reverted': "The transaction didn't go through on-chain and nothing changed. Please try again later, and contact us if it keeps failing.", 'tx.placed': 'Limit order placed on-chain.',
    'book.title': 'Order book', 'book.src': 'Locked orders',
    'book.price': 'Price', 'book.qty': 'Size', 'book.total': 'Total',
    'order.buy': 'Buy', 'order.sell': 'Sell', 'order.limit': 'Limit', 'order.market': 'Market (mixed)', 'order.type': 'Type',
    'order.price': 'Price', 'order.qty': 'Size', 'order.percent': 'Percent', 'order.total': 'Total (USDT)',
    'order.notional': 'Notional', 'order.fee': 'Protocol fee', 'order.feeMode': 'Paid by',
    'order.feeModeVal': 'Maker 0.1% / taker 0.3% (certified MM maker fee fully rebated)', 'order.available': 'Available', 'order.locked': 'Locked in orders',
    'order.tax': 'Project tax', 'order.sdxWarn': "Heads up: this token sets its own trading tax in its contract, and the project can change it at any time. Orders are taxed at the rate in effect when they fill, which may differ from what you see now. The platform doesn't auto-match resting orders on this token for now.",
    'order.youPay': 'You pay', 'order.youGet': 'You receive',
    'order.estMarket': 'Estimated from the current book; the actual fill price may vary within your slippage limit.',
    'order.estLimit': 'Amounts shown are the settlement (fees included) once this order fully fills; nothing is charged until it does.',
    'order.gasNote': 'Placing, cancelling and repricing all cost network fees (gas), paid by you. The platform does not cover them.',
    'order.submitBuy': 'Buy', 'order.submitSell': 'Sell', 'order.submitBusy': 'Confirm in your wallet…',
    'order.needWallet': 'Connect your wallet first', 'order.badInput': 'Enter a valid price and size',
    'order.insufficientQuote': 'Your wallet balance is not enough for this order (fees included). Lower the size or add funds first.', 'order.insufficientBase': 'You do not have enough of this token to sell. Please lower the size.',
    'order.selfTrade': 'Everything you could fill on the book is your own orders or market-making quotes, and you cannot trade against yourself. Use a different wallet to take the order, or wait for quotes from other users or market makers.',
    'order.slippage': 'The fill would have been much smaller than expected because the book moved while you were confirming. To protect you, the order was cancelled and nothing was charged. Please refresh and try again.',
    'order.noFill': 'This order did not fill: the matching quotes may have just been taken or expired. Please refresh and try again.',
    'order.tooSmallQty': 'The amount is too small. Each order must be at least {b} {s}. Please increase the amount, or use a market order instead.',
    'order.tooSmall': 'This limit order is too small. Each order must be at least {n} {qs}, which at this price means at least {b} {s}. Please increase the amount, or use a market order instead.', 'order.minQty': 'Below the minimum order size; you need at least', 'order.minNotional': 'Below the minimum order value; this order must be at least',
    'order.restTooSmall': 'The fillable part of your order went through. The rest was too small to post on the book; a resting order must be at least',
    'order.approving': 'Approving this token (first time only)…', 'order.stuckHint': 'This transaction has been waiting a long time for a reply from your wallet, so the button is available again. If you already confirmed it in your wallet, please check My orders or the block explorer shortly before submitting again.',
    'order.approveSync': 'Approval confirmed, waiting for the network to catch up…',
    'order.quotesMoved': 'The quotes on the book just changed, so this order can no longer fill at the current price. Please check the latest book and try again.',
    'tab.orders': 'Open orders', 'tab.trades': 'Recent trades', 'tab.myTrades': 'My trades',
    't.emptyMyTrades': "You haven't traded this pair yet.", 't.connectMyTrades': 'Connect your wallet to see your trades on this pair.',
    't.time': 'Time', 't.pair': 'Pair', 't.side': 'Side', 't.price': 'Price',
    't.qty': 'Size', 't.filled': 'Filled', 't.status': 'Status', 't.action': 'Action', 't.total': 'Total',
    't.notional': 'Notional', 't.fee': 'Fee', 't.tx': 'Tx hash',
    't.emptyOrders': 'No orders yet. Once you place one, the assets stay locked in the contract until it fills, is cancelled, or expires.',
    't.emptyTrades': 'No trades on this pair yet.',
    't.cancel': 'Cancel', 't.none': 'None',
    'st.open': 'Open', 'st.filled': 'Filled', 'st.cancelled': 'Cancelled', 'st.expired': 'Expired',

    'ticker.vol': '24h volume', 'ticker.bid': 'Best bid', 'ticker.ask': 'Best ask', 'ticker.spread': 'Spread', 'ticker.fee': 'Taker fee',
    'ticker.spot': 'Spot', 'ticker.details': 'Token details',
    'chart.chart': 'Chart', 'chart.live': 'Live price', 'chart.liveWait': 'Waiting for the live price…', 'chart.depth': 'Depth', 'chart.candle': 'Candles', 'chart.line': 'Line',
    'chart.tf1m': '1m', 'chart.tf5m': '5m', 'chart.tf15m': '15m', 'chart.tf1h': '1H', 'chart.tf4h': '4H', 'chart.tf1d': '1D',

    'mtab.chart': 'Chart', 'mtab.book': 'Order book', 'mtab.trades': 'Trades',
    'chart.src': 'On-chain fills',
    'chart.noTrades': 'No trades yet. The candlestick chart will appear after the first trade.', 'chart.noOrders': 'No orders or trades yet',
    'chart.depthLegend': 'Cumulative order book depth', 'chart.depthFallback': 'No trades yet, showing order book depth',
    'mkt.trend': 'Trend',

    'wallet.copy': 'Copy', 'wallet.copied': 'Copied', 'wallet.network': 'Network', 'wallet.quote': 'Available USDT',
    'wallet.base': 'Available base', 'wallet.disconnect': 'Disconnect', 'wallet.search': 'Search pairs', 'wallet.availPrefix': 'Available',
    'wallet.noResult': 'No matching pair',

    'order.qtyUnit': 'Size unit', 'order.crossNote': 'This price can fill immediately. It will match against the better resting price first and only the remainder rests.',
    'order.sheetClose': 'Close',
    'foot.note': 'SorDex is a non-custodial order book. Placing an order locks your assets in the contract; settlement happens atomically in one transaction and the assets go straight back to your wallet. There is no deposit or withdrawal, and the platform cannot touch your funds.',
  },
};

Object.assign(I18N.zh, {
  'pool.subRejected': '你取消了开启自动做市的签名。资金已在金库里，可以稍后在「我的流动性」里继续。',
  'mmw.heroSub': '资金留在你自己的钱包或多签里，只授权额度。可以交给平台自动做市，也可以用自己的程序报价。',
  'mmw.tabOnboard': '开始做市', 'mmw.tabKey': 'API Key',
  'mmw.s1': '资金放在哪个地址', 'mmw.s2': '谁来报价', 'mmw.s3': '选交易对，设额度', 'mmw.s4': '链上授权',
  'mmw.s5hosted': '开启自动做市', 'mmw.s5self': '领取 API Key',
  'mmw.makerTip': '填做市资金所在的地址：普通钱包、Safe 多签或其他合约钱包都可以。',
  'mmw.kindEoa': '普通钱包', 'mmw.kindSafe': 'Safe 多签（{m}/{n}）', 'mmw.kindContract': '合约钱包',
  'mmw.tipEoaSelf': '这就是你当前连接的钱包，后面的每一步都在本页签名。',
  'mmw.tipEoaOther': '这个地址不是你当前连接的钱包。链上授权需要切换到这个地址的钱包来签。',
  'mmw.tipSafe': '链上授权会合成一笔多签交易：点「在 Safe 中打开」，签名人确认一次即可。',
  'mmw.tipSafeIn': '你正在 Safe 里使用本页，链上授权会合成一笔交易提交给 Safe。',
  'mmw.tipContract': '这是合约钱包。页面会给出每一笔交易的参数，请用这个合约自己的方式执行。',
  'mmw.hostedT': '平台自动做市', 'mmw.hostedD': '不用写代码。平台程序按你设的价格在盘口两边挂单，只能在你授权的额度和价格范围内成交。',
  'mmw.selfT': '我自己的做市程序', 'mmw.selfD': '你用自己的程序通过 API 报价。需要指定一个签名钱包，并领取 API Key。',
  'mmw.pair': '交易对', 'mmw.pairPick': '请选择交易对', 'mmw.price': '当前价格（USDT）', 'mmw.priceFromLast': '已自动取最近成交价，可修改', 'mmw.priceFromBook': '已自动取盘口中间价，可修改', 'mmw.priceManual': '这个币还没有成交和挂单，请手动填写',
  'mmw.priceNeed': '这个币还没有价格，请手动填一个当前价格。它用来设定允许成交的价格范围，平台自动做市也从这个价格开始挂单。',
  'mmw.bandTip': '允许成交的价格范围：{lo} 到 {hi} USDT（当前价的 1/3 到 3 倍）。超出这个范围的报价不会成交，用来防止签名钱包泄露后被按离谱价格成交。',
  'mmw.bandExists': '这个交易对已经设过价格范围，沿用现有设置。',
  'mmw.baseAmt': '授权代币数量', 'mmw.quoteAmt': '授权 USDT 数量', 'mmw.bal': '余额 {n} {sym}',
  'mmw.amtTip': '只授权你打算用来做市的数量。卖单最多卖出授权的代币，买单最多花掉授权的 USDT，资金一直留在你的地址里。',
  'mmw.amtBad': '数量格式不对，请填写数字。', 'mmw.amtNone': '还没填授权数量，至少填一边才能挂单。',
  'mmw.signer': '签名钱包（你的做市程序用它签报价）',
  'mmw.signerTip': '建议用一个只放少量 BNB 的新钱包，不要用资金地址本身。它只能签报价，不能转走资金。',
  'mmw.signerNeed': '请填写签名钱包地址。',
  'mmw.planTitle': '需要完成的链上授权', 'mmw.revokeTitle': '撤销授权', 'mmw.planLeft': '还剩 {n} 项',
  'mmw.stApproveBase': '授权 {n} {sym} 用于做市', 'mmw.stApproveQuote': '授权 {n} USDT 用于做市',
  'mmw.stCustody': '切换为「资金留在自己地址」的做市方式',
  'mmw.stAgentHosted': '允许平台程序代你报价（到 {date}）', 'mmw.stAgentSigner': '指定签名钱包（到 {date}）',
  'mmw.stAgentRenew': '报价授权快到期了，续期到 {date}',
  'mmw.stBand': '设定允许成交的价格范围（{lo} 到 {hi} USDT）', 'mmw.stBandSet': '价格范围已设定',
  'mmw.stRevokeBase': '{sym} 授权额度归零', 'mmw.stRevokeQuote': 'USDT 授权额度归零',
  'mmw.stRevokeHosted': '取消平台程序的报价授权', 'mmw.stRevokeSigner': '取消签名钱包的报价授权',
  'mmw.blockVault': '这个地址正在用「资金存入金库」的方式做市。切换后金库里的做市会失效。请换一个地址，或先在「我的流动性」里撤出金库资金。',
  'mmw.warnCustody': '切换做市方式后，这个地址之前签过的报价会全部作废。',
  'mmw.signNext': '签名第 {i} 步，共 {n} 步：{label}', 'mmw.waiting': '请在钱包里确认…',
  'mmw.confirming': '已全部签名，正在等待链上确认…', 'mmw.chainOk': '链上授权已完成。',
  'mmw.txFailed': '「{step}」没有成功，请检查后重试。', 'mmw.txFail': '交易没有发出去，请重试。',
  'mmw.switchWallet': '请在钱包里切换到资金地址 {a} 后再操作。',
  'mmw.safeSend': '提交到 Safe（{n} 项合成 1 笔交易）', 'mmw.safeSent': '已提交到 Safe。签名人确认并执行后，点「刷新状态」。',
  'mmw.safeFail': '提交到 Safe 没有成功，请重试。',
  'mmw.safeBar': '正在 Safe 中使用：{a}', 'mmw.safeWrongChain': '请在 Safe 里切换到 BNB Chain 后再使用。',
  'mmw.openInSafe': '在 Safe 中打开（推荐）', 'mmw.openInSafeTip': '会在 Safe 网页里打开本页，选好交易对后链上授权合成一笔交易。',
  'mmw.contractManual': '请按下面的参数，用这个合约钱包自己的方式逐笔执行。',
  'mmw.download': '下载 Safe 批量交易文件', 'mmw.showParams': '查看每笔交易的参数', 'mmw.refresh': '刷新状态',
  'mmw.chainDone': '链上授权已全部完成。', 'mmw.revokeDone': '授权已全部撤销。', 'mmw.revokeNothing': '没有需要撤销的授权。',
  'mmw.revokeEntry': '撤销授权', 'mmw.back': '返回',
  'mmw.finishWait': '完成上面的链上授权后进行这一步。',
  'mmw.signOutside': '这一步需要用钱包签名。请用 Safe 任一签名人的钱包，在新窗口打开下面的链接完成。',
  'mmw.openSignPage': '在新窗口打开签名页', 'mmw.needSafeOwner': '当前连接的钱包不是这个 Safe 的签名人，请换用签名人的钱包。',
  'mmw.needSigner': '当前连接的钱包没有被这个地址授权，请换用资金地址授权的签名钱包。',
  'mmw.hostedPrice': '做市价格', 'mmw.hostedNote': '签名只是确认做市参数，不花 gas，也不会动你的资金。',
  'mmw.hostedStart': '签名开启自动做市', 'mmw.hostedStarted': '自动做市已开启，盘口会在一分钟内出现。',
  'mmw.hostedOn': '自动做市运行中。', 'mmw.hostedStop': '停止自动做市', 'mmw.hostedStopped': '自动做市已停止。',
  'mmw.hostedFail': '没有成功，请稍后重试。', 'mmw.signing': '请在钱包里签名…',
  'mmw.keyHave': '这个地址已经有 API Key。', 'mmw.keyManage': '去管理 API Key',
  'mmw.keyIntro': '自己的做市程序报价需要 API Key。平台自动做市不需要。',
  'mmw.stFail': '暂时读不到这个地址的状态，请稍后再试。',
  'mmw.f1d': '资金始终在你自己的地址里，只授权额度。平台没有提现权，随时可以撤销授权。',
  'mmw.f2t': '签名地址可分开', 'mmw.f2d': '授权在你自己的钱包里完成，另指定的签报价地址只能报价。',
  'mmw.f3t': '风险有上限', 'mmw.f3d': '成交只在你设的价格范围和授权额度内发生，签名钱包泄露也越不过这两道线。',
  'mmw.f4d': '专业团队可以用自己的程序通过 API 报价，完全掌控价格和节奏。',
});
Object.assign(I18N.en, {
  'pool.subRejected': 'You cancelled the signature that starts market making. Your funds are in the vault; you can continue later from "My liquidity".',
  'mmw.heroSub': 'Your funds stay in your own wallet or multisig; you only grant an allowance. Let the platform make markets for you, or quote with your own bot.',
  'mmw.tabOnboard': 'Start market making', 'mmw.tabKey': 'API key',
  'mmw.s1': 'Where are your funds?', 'mmw.s2': 'Who quotes?', 'mmw.s3': 'Pick a pair and set allowances', 'mmw.s4': 'On-chain approvals',
  'mmw.s5hosted': 'Start market making', 'mmw.s5self': 'Get an API key',
  'mmw.makerTip': 'Enter the address that holds your market-making funds: a regular wallet, a Safe multisig or another contract wallet.',
  'mmw.kindEoa': 'Regular wallet', 'mmw.kindSafe': 'Safe multisig ({m} of {n})', 'mmw.kindContract': 'Contract wallet',
  'mmw.tipEoaSelf': 'This is your connected wallet. You will sign each step on this page.',
  'mmw.tipEoaOther': 'This is not your connected wallet. Switch to this address in your wallet to sign the approvals.',
  'mmw.tipSafe': 'The approvals are bundled into one multisig transaction. Tap "Open in Safe" and your signers confirm once.',
  'mmw.tipSafeIn': 'You are using this page inside Safe. The approvals will be sent to Safe as one transaction.',
  'mmw.tipContract': 'This is a contract wallet. The page lists the parameters of each transaction for you to execute with that contract.',
  'mmw.hostedT': 'Platform market making', 'mmw.hostedD': 'No code needed. The platform bot quotes both sides at your price, and can only trade within your allowance and price range.',
  'mmw.selfT': 'My own bot', 'mmw.selfD': 'Your bot quotes through the API. You choose a signing wallet and get an API key.',
  'mmw.pair': 'Trading pair', 'mmw.pairPick': 'Choose a pair', 'mmw.price': 'Current price (USDT)', 'mmw.priceFromLast': 'Filled from the last trade; you can edit it', 'mmw.priceFromBook': 'Filled from the order book mid price; you can edit it', 'mmw.priceManual': 'No trades or orders yet for this token; please enter a price',
  'mmw.priceNeed': 'This token has no price yet. Please enter the current price. It sets the allowed trading range, and platform market making starts quoting from it.',
  'mmw.bandTip': 'Allowed trading range: {lo} to {hi} USDT (1/3x to 3x the current price). Quotes outside it will not fill, which protects you if a signing wallet leaks.',
  'mmw.bandExists': 'A price range is already set for this pair and will be kept.',
  'mmw.baseAmt': 'Token allowance', 'mmw.quoteAmt': 'USDT allowance', 'mmw.bal': 'Balance {n} {sym}',
  'mmw.amtTip': 'Approve only what you plan to use. Sell orders can sell at most the approved tokens and buy orders can spend at most the approved USDT. Funds stay in your address.',
  'mmw.amtBad': 'Please enter a valid number.', 'mmw.amtNone': 'No allowance entered yet. Fill in at least one side so orders can be placed.',
  'mmw.signer': 'Signing wallet (your bot signs quotes with it)',
  'mmw.signerTip': 'Use a fresh wallet with a little BNB, not the funding address itself. It can only sign quotes; it cannot move funds.',
  'mmw.signerNeed': 'Please enter the signing wallet address.',
  'mmw.planTitle': 'On-chain approvals to complete', 'mmw.revokeTitle': 'Revoke approvals', 'mmw.planLeft': '{n} left',
  'mmw.stApproveBase': 'Approve {n} {sym} for market making', 'mmw.stApproveQuote': 'Approve {n} USDT for market making',
  'mmw.stCustody': 'Switch to "funds stay in my address" mode',
  'mmw.stAgentHosted': 'Let the platform bot quote for you (until {date})', 'mmw.stAgentSigner': 'Set the signing wallet (until {date})',
  'mmw.stAgentRenew': 'Quoting permission expires soon; renew until {date}',
  'mmw.stBand': 'Set the allowed price range ({lo} to {hi} USDT)', 'mmw.stBandSet': 'Price range is set',
  'mmw.stRevokeBase': 'Set the {sym} allowance to zero', 'mmw.stRevokeQuote': 'Set the USDT allowance to zero',
  'mmw.stRevokeHosted': 'Remove the platform bot\'s quoting permission', 'mmw.stRevokeSigner': 'Remove the signing wallet\'s quoting permission',
  'mmw.blockVault': 'This address is market making with funds in the vault. Switching would stop that. Use a different address, or first withdraw the vault funds under "My liquidity".',
  'mmw.warnCustody': 'Switching mode cancels every quote this address has signed before.',
  'mmw.signNext': 'Sign step {i} of {n}: {label}', 'mmw.waiting': 'Confirm in your wallet…',
  'mmw.confirming': 'All signed. Waiting for on-chain confirmation…', 'mmw.chainOk': 'On-chain approvals are done.',
  'mmw.txFailed': '"{step}" did not succeed. Please check and try again.', 'mmw.txFail': 'The transaction was not sent. Please try again.',
  'mmw.switchWallet': 'Switch your wallet to the funding address {a} to continue.',
  'mmw.safeSend': 'Send to Safe ({n} steps in 1 transaction)', 'mmw.safeSent': 'Sent to Safe. After your signers confirm and execute it, tap "Refresh status".',
  'mmw.safeFail': 'Could not send to Safe. Please try again.',
  'mmw.safeBar': 'Using inside Safe: {a}', 'mmw.safeWrongChain': 'Please switch Safe to BNB Chain first.',
  'mmw.openInSafe': 'Open in Safe (recommended)', 'mmw.openInSafeTip': 'Opens this page inside Safe. After you pick the pair, the approvals are bundled into one transaction.',
  'mmw.contractManual': 'Execute each transaction below with your contract wallet.',
  'mmw.download': 'Download Safe batch file', 'mmw.showParams': 'Show transaction parameters', 'mmw.refresh': 'Refresh status',
  'mmw.chainDone': 'All on-chain approvals are done.', 'mmw.revokeDone': 'All approvals are revoked.', 'mmw.revokeNothing': 'There is nothing to revoke.',
  'mmw.revokeEntry': 'Revoke approvals', 'mmw.back': 'Back',
  'mmw.finishWait': 'Complete the on-chain approvals above first.',
  'mmw.signOutside': 'This step needs a wallet signature. Open the link below in a new window with the wallet of any Safe signer.',
  'mmw.openSignPage': 'Open the signing page', 'mmw.needSafeOwner': 'The connected wallet is not a signer of this Safe. Please switch to a signer\'s wallet.',
  'mmw.needSigner': 'The connected wallet is not authorized by this address. Please use the signing wallet it authorized.',
  'mmw.hostedPrice': 'Market-making price', 'mmw.hostedNote': 'This signature only confirms the settings. It costs no gas and does not move your funds.',
  'mmw.hostedStart': 'Sign to start market making', 'mmw.hostedStarted': 'Market making is on. Quotes will appear on the book within a minute.',
  'mmw.hostedOn': 'Market making is running.', 'mmw.hostedStop': 'Stop market making', 'mmw.hostedStopped': 'Market making has stopped.',
  'mmw.hostedFail': 'That did not work. Please try again later.', 'mmw.signing': 'Please sign in your wallet…',
  'mmw.keyHave': 'This address already has an API key.', 'mmw.keyManage': 'Manage API key',
  'mmw.keyIntro': 'Your own bot needs an API key to quote. Platform market making does not.',
  'mmw.stFail': 'Could not read this address right now. Please try again shortly.',
  'mmw.f1d': 'Funds always stay in your own address; you only grant an allowance. The platform cannot withdraw, and you can revoke at any time.',
  'mmw.f2t': 'Separate signing address', 'mmw.f2d': 'Authorization is done in your own wallet; a separate signing address can only quote.',
  'mmw.f3t': 'Bounded risk', 'mmw.f3d': 'Trades only happen within your price range and allowance. Even a leaked signing wallet cannot cross those limits.',
  'mmw.f4d': 'Professional teams can quote through the API with their own bot and keep full control of price and timing.',
});

Object.assign(I18N.zh, {
  'mmw.s3': '交易对、价格区间和额度', 'mmw.s4': '选择做市策略', 'mmw.s5': '链上授权', 'mmw.s6strat': '开启做市', 'mmw.s6self': '领取 API Key',
  'mmw.stratT': '平台做市策略', 'mmw.stratD': '不用写代码。从策略库里选一个策略，平台按策略在你设的价格区间和授权额度内报价。',
  'mmw.selfD': '你用自己的程序通过 API 报价，可以跟任何价格源。需要指定一个签名钱包，并领取 API Key。',
  'mmw.pairNone': '还没有上币完成的交易对，请先上币', 'mmw.live': '实时价格', 'mmw.liveLast': '最近成交价', 'mmw.liveBook': '盘口中间价', 'mmw.liveNone': '暂时读不到',
  'mmw.lo': '最低价（USDT）', 'mmw.hi': '最高价（USDT）',
  'mmw.rangeNeed': '请填写价格区间：做市只在最低价和最高价之间成交。签名钱包万一泄露，也不会在这个区间之外成交。',
  'mmw.rangeTip': '做市只在这个区间内成交。价格走出区间后，可以随时在这里调整区间（链上签 1 笔）。',
  'mmw.rangeBad': '最高价要大于最低价。', 'mmw.rangeOut': '当前价格 {p} 不在这个区间内，做市只会在区间一侧挂单。',
  'mmw.stAgentStrat': '允许平台做市策略代你报价（到 {date}）', 'mmw.stRevokeStrat': '取消平台做市策略的报价授权',
  'mmw.stBand': '设定价格区间（{lo} 到 {hi} USDT）', 'mmw.stBandChange': '调整价格区间为 {lo} 到 {hi} USDT',
  'mmw.stratLoading': '正在读取策略…', 'mmw.stratPick': '请先选择一个做市策略。', 'mmw.stratOff': '平台做市策略暂未开放，请稍后再试。',
  'mmw.paramRange': '可填 {min} 到 {max}。', 'mmw.paramBad': '「{name}」需要填 {min} 到 {max} 之间的数。',
  'mmw.stratNote': '签名只是确认策略和参数，不花 gas，也不会动你的资金。', 'mmw.stratStart': '签名开启做市', 'mmw.stratUpdate': '签名更新策略',
  'mmw.stratStop': '停止做市', 'mmw.stratStarted': '做市已开启，挂单会在一分钟内出现。', 'mmw.stratStopped': '做市已停止，挂单会在一分钟内撤下。',
  'mmw.stratFail': '没有成功，请稍后重试。',
  'mmw.runStrat': '当前策略', 'mmw.runState': '运行状态', 'mmw.runOrders': '在挂单', 'mmw.runOrdersV': '卖 {a} 笔 · 买 {b} 笔', 'mmw.runMid': '策略用的价格',
  'mmw.outHint': '价格已经走出你设的区间，只能在区间一侧挂单。可以在上面改价格区间，再在第 5 步签名调整。',
  'mmw.rs.ok': '运行中', 'mmw.rs.out_of_range': '价格超出区间', 'mmw.rs.no_band': '还没设价格区间', 'mmw.rs.no_funds': '可用资金为 0',
  'mmw.rs.no_price': '暂时取不到价格', 'mmw.rs.price_jump': '价格大幅波动，确认中', 'mmw.rs.thin': '资金不够挂出最小金额的单',
  'mmw.rs.rejected': '报价被拒绝', 'mmw.rs.bad_params': '参数不对，请重新设置', 'mmw.rs.not_listed': '交易对还没上币完成', 'mmw.rs.starting': '正在启动',
});
Object.assign(I18N.en, {
  'mmw.s3': 'Pair, price range and allowances', 'mmw.s4': 'Choose a strategy', 'mmw.s5': 'On-chain approvals', 'mmw.s6strat': 'Start market making', 'mmw.s6self': 'Get an API key',
  'mmw.stratT': 'Platform strategies', 'mmw.stratD': 'No code needed. Pick a strategy and the platform quotes for you within your price range and allowance.',
  'mmw.selfD': 'Your bot quotes through the API and can follow any price source. You choose a signing wallet and get an API key.',
  'mmw.pairNone': 'No listed pairs yet. Please list the token first', 'mmw.live': 'Current price', 'mmw.liveLast': 'last trade', 'mmw.liveBook': 'order book mid', 'mmw.liveNone': 'Not available right now',
  'mmw.lo': 'Lowest price (USDT)', 'mmw.hi': 'Highest price (USDT)',
  'mmw.rangeNeed': 'Enter a price range. Market making only trades between the lowest and highest price, so even a leaked signing wallet cannot trade outside it.',
  'mmw.rangeTip': 'Market making only trades inside this range. If the price leaves it, you can adjust the range here at any time (one on-chain transaction).',
  'mmw.rangeBad': 'The highest price must be above the lowest price.', 'mmw.rangeOut': 'The current price {p} is outside this range, so orders will only be placed on one side.',
  'mmw.stAgentStrat': 'Let platform strategies quote for you (until {date})', 'mmw.stRevokeStrat': 'Remove the platform strategies\' quoting permission',
  'mmw.stBand': 'Set the price range ({lo} to {hi} USDT)', 'mmw.stBandChange': 'Change the price range to {lo} to {hi} USDT',
  'mmw.stratLoading': 'Loading strategies…', 'mmw.stratPick': 'Please choose a strategy first.', 'mmw.stratOff': 'Platform strategies are not available yet. Please try again later.',
  'mmw.paramRange': 'Allowed: {min} to {max}.', 'mmw.paramBad': '"{name}" must be a number between {min} and {max}.',
  'mmw.stratNote': 'This signature only confirms the strategy and its settings. It costs no gas and does not move your funds.', 'mmw.stratStart': 'Sign to start', 'mmw.stratUpdate': 'Sign to update the strategy',
  'mmw.stratStop': 'Stop market making', 'mmw.stratStarted': 'Market making is on. Orders will appear within a minute.', 'mmw.stratStopped': 'Market making has stopped. Orders will be removed within a minute.',
  'mmw.stratFail': 'That did not work. Please try again later.',
  'mmw.runStrat': 'Strategy', 'mmw.runState': 'Status', 'mmw.runOrders': 'Open orders', 'mmw.runOrdersV': '{a} sell · {b} buy', 'mmw.runMid': 'Price used',
  'mmw.outHint': 'The price has left your range, so orders can only sit on one side. Change the range above, then sign the update in step 5.',
  'mmw.rs.ok': 'Running', 'mmw.rs.out_of_range': 'Price outside range', 'mmw.rs.no_band': 'No price range set', 'mmw.rs.no_funds': 'No funds available',
  'mmw.rs.no_price': 'Price unavailable', 'mmw.rs.price_jump': 'Large price move, confirming', 'mmw.rs.thin': 'Funds too small for minimum order size',
  'mmw.rs.rejected': 'Quotes rejected', 'mmw.rs.bad_params': 'Invalid settings, please set again', 'mmw.rs.not_listed': 'Pair not fully listed yet', 'mmw.rs.starting': 'Starting',
});

Object.assign(I18N.zh, {
  "mmw.tabAuth": "① 授权签名",
  "mmw.tabKey2": "② 获取 API Key",
  "mmw.heroSub2": "资金留在你自己的钱包或多签里，只授权额度。两步接入：先授权签名，再获取 API Key，用自己的程序报价。",
  "mmw.max": "全部",
  "mmw.signerTipEoa": "选填。你的做市程序用哪个钱包签报价：不填就用资金地址自己签；建议另用一个只放少量 BNB 的新钱包，它只能签报价，不能转走资金。",
  "mmw.signerTipContract": "必填。Safe 和合约钱包不能直接签报价，需要指定一个普通钱包替它签。它只能签报价，不能转走资金。",
  "mmw.signerBad": "签名钱包地址格式不对。",
  "mmw.amtOver": "授权的 {sym} 超过了钱包余额，最多可授权 {n}。",
  "mmw.s6next": "下一步：获取 API Key",
  "mmw.authDone": "授权签名已完成。",
  "mmw.keyNextSelf": "下一步：用资金地址 {a} 连接钱包，到「获取 API Key」签一次名领取（不花 gas）。",
  "mmw.keyNextAgent": "下一步：用签名钱包 {a} 连接钱包，到「获取 API Key」签一次名领取（不花 gas，不需要多签）。",
  "mmw.keyGo": "去获取 API Key",
  "mmw.keyIntro2": "做市程序报价时带上 API Key。领取不花 gas，只需要签一次名。",
  "mmw.signBatch": "一次签名完成全部 {n} 项",
  "mmw.batchSlow": "钱包还没有返回结果，请稍后点「刷新状态」查看。",
  "mmw.batchFailed": "这批授权没有全部成功，请点「刷新状态」查看哪一项还没完成，再重试。",
  "mmw.batchUnsupported": "你的钱包不支持一次签名多笔，已改为逐笔签名。",
  "mmx.kWho": "由谁签名领取",
  "mmx.kSelfT": "资金地址自己领",
  "mmx.kSelfD": "当前连接的钱包就是资金地址，用它签名领取。",
  "mmx.kAgentT": "授权地址代领",
  "mmx.kAgentD": "资金地址已在「授权签名」里授权了一个签名钱包，用这个签名钱包签名领取，不需要多签。",
  "mmx.kGoAuth": "去「授权签名」",
  "mmx.kSelfOk": "当前钱包可以创建 API Key。",
  "mmx.kSelfNo": "当前钱包不是资金地址。请在钱包里切换到 {a}，或改用「授权地址代领」。",
  "mmx.kAgentIsMaker": "当前钱包就是资金地址本身，请选「资金地址自己领」。",
  "mmx.kAgentOk": "当前钱包已被资金地址授权为签名钱包（到 {date}），可以签名领取。",
  "mmx.kAgentNo": "当前钱包还没有被这个资金地址授权。请先在「授权签名」里把它设为签名钱包，或换成已授权的钱包。",
  "mmx.kAgentExpect": "授权签名里填的签名钱包是 {a}，请切换到这个钱包。",
});
Object.assign(I18N.en, {
  "mmw.tabAuth": "1. Authorize",
  "mmw.tabKey2": "2. Get API key",
  "mmw.heroSub2": "Your funds stay in your own wallet or multisig; you only grant an allowance. Two steps: authorize, then get an API key and quote with your own bot.",
  "mmw.max": "Max",
  "mmw.signerTipEoa": "Optional. The wallet your bot uses to sign quotes. Leave empty to sign with the funding address itself; a fresh wallet with a little BNB is recommended. It can only sign quotes, not move funds.",
  "mmw.signerTipContract": "Required. A Safe or contract wallet cannot sign quotes itself, so choose a regular wallet to sign for it. It can only sign quotes, not move funds.",
  "mmw.signerBad": "The signing wallet address is not valid.",
  "mmw.amtOver": "The {sym} allowance is more than your wallet balance. You can approve at most {n}.",
  "mmw.s6next": "Next: get an API key",
  "mmw.authDone": "Authorization is complete.",
  "mmw.keyNextSelf": "Next: connect the funding address {a} and sign once under \"Get API key\" (no gas).",
  "mmw.keyNextAgent": "Next: connect the signing wallet {a} and sign once under \"Get API key\" (no gas, no multisig).",
  "mmw.keyGo": "Get API key",
  "mmw.keyIntro2": "Your bot sends this API key with its quotes. Getting it costs no gas and takes one signature.",
  "mmw.signBatch": "Sign all {n} steps at once",
  "mmw.batchSlow": "Your wallet has not returned a result yet. Tap \"Refresh status\" shortly to check.",
  "mmw.batchFailed": "Not every step in the batch succeeded. Tap \"Refresh status\" to see what is left, then try again.",
  "mmw.batchUnsupported": "Your wallet cannot sign several transactions at once, so you will sign them one by one.",
  "mmx.kWho": "Who signs to get the key",
  "mmx.kSelfT": "Funding address itself",
  "mmx.kSelfD": "The connected wallet is the funding address and signs for the key.",
  "mmx.kAgentT": "Authorized signing wallet",
  "mmx.kAgentD": "The funding address has authorized a signing wallet under \"Authorize\". That wallet signs for the key, with no multisig needed.",
  "mmx.kGoAuth": "Go to \"Authorize\"",
  "mmx.kSelfOk": "This wallet can create an API key.",
  "mmx.kSelfNo": "The connected wallet is not the funding address. Switch to {a} in your wallet, or choose \"Authorized signing wallet\".",
  "mmx.kAgentIsMaker": "The connected wallet is the funding address itself. Choose \"Funding address itself\".",
  "mmx.kAgentOk": "The connected wallet is authorized as a signing wallet (until {date}). You can sign for the key.",
  "mmx.kAgentNo": "The connected wallet is not authorized by this funding address yet. Set it as the signing wallet under \"Authorize\" first, or switch to an authorized wallet.",
  "mmx.kAgentExpect": "The signing wallet set under \"Authorize\" is {a}. Please switch to that wallet.",
});

Object.assign(I18N.zh, {
  "mmc.heroSub": "资金留在你自己的钱包里，只授权额度。连接钱包、点一下授权，再领取 API Key，就可以用自己的程序报价。",
  "mmc.f1t": "配置授权",
  "mmc.f1d": "连接做市钱包，填好授权额度，点「一键授权」，在钱包里依次确认即可。如果想用另一个地址签报价，再填它的地址和价格区间。",
  "mmc.f2t": "私钥地址领取 API Key",
  "mmc.f2d": "用签报价的私钥地址连接钱包，签一次名领取（不花 gas）。资金地址本身就是签报价的地址时，用它领取即可。",
  "mmc.genTitle": "① 授权挂单地址",
  "mmc.genIntro": "把替你签报价的钱包（挂单地址）授权给做市钱包，并为交易对设好价格带：挂单地址签的报价只在价格带内成交。挂单地址只能签报价，动不了资金。做市资金的授权请到「项目方中心 · 资金授权」里设置。",
  "mmc.maker": "做市钱包（当前连接的钱包，下面领取 API Key 也用它）",
  "mmc.keyMaker": "资金地址",
  "mmc.keyMakerHint": "资金地址在上面「① 配置授权」里填写，两处共用同一个地址。",
  "mmc.signer": "挂单地址（替你签报价的钱包）",
  "mmc.signerTip": "建议用只放少量 BNB 的新钱包当挂单地址：它只能签报价，不能转走资金。可以授权多个挂单地址，每个单独设有效期。",
  "mmc.days": "签报价地址的授权有效期（天）",
  "mmc.check": "查询当前授权状态",
  "mmc.copyAll": "复制全部调用（JSON）",
  "mmc.copied": "已复制",
  "mmc.revokeTitle": "撤销授权的调用",
  "mmc.keyTitle": "② 私钥地址领取 API Key",
  "mmc.keyConnect": "请用签报价的私钥地址连接钱包，再领取或管理 API Key。",
  "mmc.feat2": "授权在你自己的钱包里完成；另指定的签报价地址只能报价，动不了资金。",
  "mmc.rvBase": "{sym} 授权额度归零",
  "mmc.rvQuote": "USDT 授权额度归零",
  "mmc.rvBaseD": "把授权额度设为 0，结算合约就不能再从资金地址划走这个币。",
  "mmc.rvAgent": "取消签报价地址",
  "mmc.rvAgentD": "这个私钥地址签的报价立即全部作废，之后签的也不能成交。",
  "mmc.aSettler": "结算合约地址（SignedQuoteSettler）",
  "mmc.aZero": "0 = 取消授权",
  "mmc.aSigner": "签报价的私钥地址",
  "mmc.aExpiry0": "0 = 立即撤销",
  "mmc.cBase": "授权代币 {sym}",
  "mmc.cQuote": "授权 USDT",
  "mmc.cBaseD": "允许结算合约在成交时从资金地址划走最多这么多。只授权打算用来做市的数量，资金一直留在资金地址里。",
  "mmc.aAmount": "{n} {sym}，按 {d} 位小数换算成最小单位",
  "mmc.cCustody": "改为「资金留在自己地址」",
  "mmc.cCustodyD": "成交时直接从资金地址按授权额度划转。注意：这一项对资金地址的所有交易对生效，执行后它之前签过的报价全部作废。",
  "mmc.aMode": "1 = 资金留在自己地址（0 = 存入做市金库）",
  "mmc.cAgent": "指定签报价的私钥地址",
  "mmc.cAgentD": "允许这个私钥地址替资金地址签报价。它只能签报价，不能转走资金；到期后自动失效，可随时用撤销调用取消。",
  "mmc.aExpiry": "到期时间（Unix 秒）：{date}",
  "mmc.cBand": "设定价格区间",
  "mmc.cBandD": "私钥地址代签的报价只在这个区间内成交，私钥泄露也不会按离谱的价格成交。链上用分数表示价格（分子 / 分母，按代币和 USDT 的最小单位），已按你填的价格算好。",
  "mmc.aPair": "交易对编号",
  "mmc.aMin": "最低价 {p} USDT",
  "mmc.aMax": "最高价 {p} USDT",
  "mmc.kTo": "调用合约",
  "mmc.kFn": "函数",
  "mmc.kData": "调用数据（data）",
  "mmc.noAgentTip": "没有填另一个签报价的地址，就由当前钱包自己签报价，不需要设置价格区间。",
  "mmc.rangeNeed": "请填写价格区间：私钥地址代签的报价只在这个区间内成交。",
  "mmc.pickPair": "请先选择交易对。",
  "mmc.callsTitle": "需要调用 {n} 次，按顺序执行（Safe 可以用批量文件一次执行）：",
  "mmc.revokeIntro": "停止做市或更换签报价地址时，按需执行下面的调用。",
  "mmc.makerNeed": "请先连接钱包。",
  "mk.title": "API 管理", "mk.docs": "API 文档", "mk.tabCreate": "创建 API Key", "mk.tabKeys": "我的 API Key",
  "mk.createTitle": "② 创建 API Key", "mk.connectCreate": "连接钱包后创建 API Key。", "mk.connectKeys": "连接钱包后查看和管理你的 API Key。",
  "mk.createBtn": "签名并创建 API Key", "mk.createReplaceBtn": "签名并创建新 Key（替换旧的）",
  "mk.hasKeyNote": "这个钱包已经有一个 API Key。再创建会替换掉旧的，旧 Key 立即失效。只想改 IP 白名单或名称，请到「我的 API Key」里编辑。",
  "mk.empty": "这个钱包还没有 API Key。", "mk.goCreate": "去创建",
  "mk.keyOf": "我的 API Key", "mk.noName": "未命名", "mk.viewBtn": "签名查看详情", "mk.editBtn": "编辑", "mk.regenBtn": "重新生成", "mk.deleteBtn": "删除",
  "mk.lockedTip": "为了保护你的服务器信息，名称、IP 白名单等详情要用钱包签名一次才能查看，不花 gas。",
  "mk.needView": "签名后可见", "mk.never": "还没有用过",
  "mk.kKey": "API Key", "mk.keyOnce": "只在创建时显示一次", "mk.kMaker": "做市地址", "mk.kPerm": "权限", "mk.permVal": "提交做市报价（不能提现、不能转账）",
  "mk.kIps": "IP 白名单", "mk.kEmail": "联系邮箱", "mk.kCreated": "创建时间", "mk.kSeen": "最近使用",
  "mk.editTitle": "编辑 API Key", "mk.saveBtn": "签名并保存", "mk.cancelBtn": "取消",
  "mk.saved": "已保存，新的设置立即生效，Key 不变。", "mk.saveFail": "保存没有成功，请稍后再试。", "mk.viewFail": "没能读取 Key 详情，请稍后再试。",
  "mk.badEmail": "邮箱格式不对，请检查一下，或者留空。",
  "mk.regenTitle": "重新生成 API Key", "mk.regenText": "重新生成后，旧 Key 立即失效，用旧 Key 提交的报价也会被清掉。新 Key 只显示一次，请准备好马上保存。名称、邮箱和 IP 白名单保持不变。", "mk.regenOk": "确认重新生成", "mk.regenDone": "已生成新的 API Key，旧 Key 已失效。",
  "mk.delTitle": "删除 API Key", "mk.delText": "删除后这把 Key 立即失效，用它提交的报价也会被清掉。之后需要时可以重新创建。", "mk.delOk": "确认删除", "mk.deleted": "API Key 已删除。", "mk.delFail": "删除没有成功，请稍后再试。",
  "mk.newKeyTitle": "你的新 API Key", "mk.savedKey": "我已保存好",
  "pc.firstTime": "首次设置需要在钱包里多确认一次。",
  "pc.stMode": "请在钱包里确认开启钱包授权做市（只需要一次）…",
  "pc.sub": "上币、给做市资金授权、开启托管做市，三步都在这里。",
  "pc.listQ": "要上哪个币？",
  "pc.tokenPh": "粘贴代币合约地址 0x…",
  "pc.pickMine": "从我的钱包里选",
  "pc.listHint": "上币不需要准备做市资金；开启做市后，交易对才会出现在行情里。",
  "pc.needToken": "请先粘贴代币合约地址。",
  "pc.fRef": "参考价",
  "pc.fDepth": "PancakeSwap 深度",
  "pc.fDec": "精度",
  "pc.noRefShort": "暂无",
  "pc.bListed": "已上币",
  "pc.bNotListed": "未上币",
  "pc.edit": "修改",
  "pc.priceAuto": "按 PancakeSwap 价格 {p} USDT 设定价格最小变动单位",
  "pc.priceNeedNote": "PancakeSwap 上没有这个币的价格，请填一个大致的当前价格，用来设定价格最小变动单位（不是开盘价）。",
  "pc.moreTitle": "完善币种资料",
  "pc.moreHint": "选填，上币后也可以在资料页补充",
  "pc.descPh": "这个币是做什么的",
  "pc.links": "链接",
  "pc.linkWeb": "官网",
  "pc.listBtnFee": "上币 · 支付 {f} BNB",
  "pc.feeNote": "上币费 {f} BNB，另需少量 BNB 付网络手续费。钱包会先弹出建交易对，再弹出签名保存资料。",
  "pc.feeNoteFree": "上币免费，只需少量 BNB 付网络手续费。",
  "pc.s1": "在钱包里确认建交易对",
  "pc.s2": "等交易对同步上线",
  "pc.s3": "签名保存名称和 logo",
  "pc.listedId": "交易对编号 #{id}",
  "pc.nextFund": "下一步：授权做市资金",
  "pc.fundEmptyTitle": "做市资金额度",
  "pc.fundEmptyText": "连接项目方的钱包，查看和调整给交易合约的做市额度。",
  "pc.hostEmptyTitle": "托管做市",
  "pc.hostEmptyText": "连接项目方的钱包，让平台机器人按你的策略和预算自动挂单。",
  "pc.fundTitle": "做市资金额度",
  "pc.fundSub": "资金一直在你的钱包里，只给交易合约一个可以动用的额度。",
  "pc.legacyShort": "不再用于挂单，可以提回钱包",
  "pc.hostTitle": "交易对",
  "pc.hostSub": "平台机器人只能挂单，动不了你的钱，随时可以暂停或停止。",
  "pc.usedBy": "用于 {p}",
  "pc.usedByN": "{n} 个交易对共用",
  "pc.notApproved": "还没有授权",
  "pc.setAllow": "设置额度",
  "pc.adjust": "调整额度",
  "pc.zeroHint": "给交易合约授权一个额度后，做市才能用这个币挂单。",
  "pc.barTip": "深色：挂单占用；浅色：还可以用",
  "pc.newAllow": "新的授权额度（替换原额度）",
  "pc.fillBudget": "各交易对预算之和 {n}",
  "pc.fillWallet": "钱包全部余额",
  "pc.cancel": "取消",
  "pc.until": "有效期到 {t}",
  "pc.hostOkShort": "已授权平台托管",
  "pc.allPaused": "全部报价已暂停",
  "pc.pauseAll": "暂停全部报价",
  "pc.hostB1": "平台机器人只能按你的设置挂单，转不走你的钱。",
  "pc.hostB2": "授权一次，这个钱包的所有交易对都能用。",
  "pc.hostB3": "随时可以暂停、停止，或者撤销授权。",
  "pc.allPausedMsg": "已暂停全部报价。",
  "pc.allResumedMsg": "已恢复报价。",
  "pc.noCapShort": "不设上限",
  "pc.kAllocShort": "当前可用",
  "pc.budgetOf": "{sym} 预算剩余",
  "pc.srcBinanceShort": "币安价格",
  "pc.srcOkxShort": "OKX 价格",
  "pc.srcFixedShort": "固定开盘价",
  "pc.bAttention": "需要处理",
  "pc.notStarted": "还没开启托管",
  "pc.resume": "恢复",
  "pc.editBtn": "编辑",
  "pc.setupBtn": "开启托管",
  "pc.sd.auto": "按预算自动决定挂几档、铺多宽，新币首选",
  "pc.sd.spread": "贴着实时价格两边挂单，适合主流币",
  "pc.sd.grid": "在你设的价格区间里均匀挂单，适合震荡行情",
  "pc.fixedPricePh": "开盘价格",
  "pc.budget": "预算",
  "pc.advanced": "高级参数",
  "pc.advancedHint": "默认值就能用，一般不用改",
  "mmc.needSigner": "请填写要授权的挂单地址（替你签报价的钱包），不能和做市钱包相同。",
  "pc.title": "项目方中心",
  "pc.toMm": "自有机器人与 API Key",
  "pc.tabList": "① 上币",
  "pc.tabFund": "② 资金授权",
  "pc.tabHost": "③ 托管做市",
  "pc.listIntro": "填代币合约地址，付上币费，一笔交易就能上链建交易对。上币不需要准备做市资金；开启做市后，交易对才会出现在行情里。",
  "pc.fundIntro": "做市资金一直留在你自己的钱包里，只给交易合约一个可以动用的额度。成交时直接从钱包划扣，随时可以调低或撤销。",
  "pc.hostIntro": "授权平台托管后，平台机器人按你给每个交易对选的策略和预算挂单。机器人只能挂单，动不了你的钱；随时可以暂停或停止。",
  "pc.needWallet": "请先连接钱包。",
  "pc.loading": "正在读取…",
  "pc.loadFail": "暂时读不到数据，请稍后再试。",
  "pc.needSign": "为了保护你的做市数据，查看前需要用钱包签名一次（不花 gas），24 小时内不用再签。",
  "pc.signBtn": "签名查看",
  "pc.signRejected": "你在钱包里取消了签名。",
  "pc.sessFail": "签名没有成功，请稍后再试。",
  "pc.badToken": "请输入正确的代币合约地址（0x 开头，共 42 位）。",
  "pc.isQuote": "USDT 是计价币，不能作为上币的代币。",
  "pc.notToken": "没有读到这个合约的代币信息，请确认地址是 BNB Chain 上的代币合约。",
  "pc.exists": "{p} 已经上过了（#{id}），可以直接授权资金、开启做市。",
  "pc.goFund": "去资金授权",
  "pc.goHost": "去托管做市",
  "pc.name": "显示名称",
  "pc.logo": "Logo",
  "pc.logoUp": "更换 logo",
  "pc.logoNote": "已自动找到公开代币库的 logo，也可以自己上传（会自动裁成正方形）。",
  "pc.logoNone": "公开代币库里没有这个币的 logo，建议上传一张。",
  "pc.logoMine": "已使用你上传的 logo。",
  "pc.desc": "一句话介绍",
  "pc.web": "官网（选填）",
  "pc.x": "X / Twitter（选填）",
  "pc.tg": "Telegram（选填）",
  "pc.price": "当前价格",
  "pc.priceNote": "只用来设定价格最小变动单位，不是开盘价。",
  "pc.priceFromPcs": "已按 PancakeSwap 上的价格自动填入，只用来确定价格的最小变动单位。",
  "pc.fee": "上币费",
  "pc.free": "免费",
  "pc.listBtn": "上币",
  "pc.needPrice": "请填写当前价格。",
  "pc.needName": "请填写名称。",
  "pc.stCreating": "正在上链建交易对，请在钱包里确认…",
  "pc.stConfirming": "已提交，正在等待链上确认…",
  "pc.stIndexing": "正在等交易对同步上线…",
  "pc.stMeta": "请在钱包里签名，保存名称和 logo…",
  "pc.metaRejected": "你取消了资料签名，名称和 logo 没有保存，可以之后在币种资料页补上。",
  "pc.listed": "{s} 上币成功",
  "pc.listedNext": "开启做市后，交易对才会出现在行情里。先给做市资金授权一个额度，再到托管做市里选策略开启。",
  "pc.listedNoMeta": "交易对已经建好，但名称和 logo 还没保存，可以在币种资料页补上。开启做市后，交易对才会出现在行情里。",
  "pc.listFail": "上币没有成功，请稍后再试。",
  "pc.modeOk": "当前是钱包授权模式：做市资金留在你的钱包里，只授权给交易合约。",
  "pc.modeVaultTitle": "这个钱包还是金库模式",
  "pc.modeVaultHint": "切换后，做市资金改为留在钱包里、只给交易合约授权；金库里的旧资金不再用于挂单，可以在下面提回钱包。这个设置对这个钱包的所有交易对生效。",
  "pc.modeBtn": "切换为钱包授权模式",
  "pc.modeDone": "已切换为钱包授权模式。",
  "pc.stWallet": "请在钱包里确认…",
  "pc.txFail": "操作没有成功，请稍后再试。",
  "pc.kBal": "钱包余额",
  "pc.kAllow": "当前授权额度",
  "pc.kApproved": "本站授权总额",
  "pc.kUsed": "授权后已使用",
  "pc.kInQuotes": "挂单占用",
  "pc.kAvail": "还可以用",
  "pc.unlimited": "无限",
  "pc.noNote": "没有在本站授权过",
  "pc.wbnbNote": "BNB 需要换成 WBNB 才能做市，授权时会自动换",
  "pc.sharedUsdt": "USDT 的授权额度由 {n} 个交易对共用：设了预算的交易对按预算用，没设预算的平分剩下的部分。",
  "pc.budgetsList": "各交易对的预算：",
  "pc.suggest": "建议 {n}（各交易对预算之和）",
  "pc.amountPh": "输入授权数量",
  "pc.approveBtn": "签名确认授权",
  "pc.revokeBtn": "撤销授权",
  "pc.overwrite": "授权是覆盖，不是累加：确认后，额度就是这里填的数。",
  "pc.noTokens": "还没有需要授权的币。先上币，或在托管做市里添加交易对。",
  "pc.needAmount": "请填写正确的数量。",
  "pc.revokeAsk": "撤销后，这个币的做市挂单都会成交失败、很快从盘口消失。确定要撤销吗？",
  "pc.stWrap": "钱包里的 WBNB 不够，正在把 BNB 换成 WBNB，请在钱包里确认…",
  "pc.approved": "授权额度已更新。",
  "pc.revoked": "已撤销授权。",
  "pc.legacyTitle": "以前存入的做市资金",
  "pc.legacyHint": "这些是以前存入的做市资金。现在做市资金都留在你自己的钱包里，这部分不再用于挂单，可以在这里提回钱包。",
  "pc.forever": "永久",
  "pc.hostOk": "已授权平台托管，有效期：{t}。",
  "pc.hostRevoke": "撤销托管授权",
  "pc.hostNo": "授权平台托管",
  "pc.hostNoHint": "授权一次，这个钱包的所有交易对都能用平台托管。平台机器人只能挂单，转不走你的钱。",
  "pc.hostBtn": "授权平台托管",
  "pc.hostNeedMode": "开启托管前，请先在「资金授权」里把钱包切换为钱包授权模式。",
  "pc.hostDown": "平台托管服务正在维护，暂时不能开启或修改托管，请稍后再试。",
  "pc.hostAuthed": "已授权平台托管。",
  "pc.hostRevokeAsk": "撤销后，平台机器人签的报价会全部失效，所有交易对的托管都会停止挂单。确定要撤销吗？",
  "pc.hostRevoked": "已撤销平台托管授权。",
  "pc.noPairs": "还没有交易对。先在「上币」里上一个币，或在下面添加交易对。",
  "pc.addPick": "选择一个交易对",
  "pc.addPair": "添加交易对",
  "pc.bNone": "未开启",
  "pc.bOn": "运行中",
  "pc.bPaused": "已暂停",
  "pc.kStatus": "当前状态",
  "pc.kTraded": "已成交",
  "pc.tradedVal": "卖出 {sold} {sym}，买入 {bought} {sym}",
  "pc.kQuoteFlow": "USDT 进出",
  "pc.quoteFlowVal": "花费 {spent}，收到 {recv}",
  "pc.kLeft": "预算剩余",
  "pc.noCap": "不设上限",
  "pc.kAlloc": "分到的可用额度",
  "pc.strategy": "挂单策略",
  "pc.priceSrc": "价格来源",
  "pc.srcBinance": "币安实时价格",
  "pc.srcOkx": "OKX 实时价格",
  "pc.srcFixed": "固定开盘价（跟随本站成交）",
  "pc.symbol": "币种代码",
  "pc.fixedPrice": "开盘价格（USDT）",
  "pc.srcExtTip": "主流币建议用外部交易所价格，价格跟着市场走，不容易被套利。一家取不到时会自动换另一家。",
  "pc.srcFixedTip": "适合外部交易所没有的新币：先按开盘价挂单，之后跟随本站的真实成交价，小单拉不动价格。",
  "pc.budgetBase": "{sym} 预算",
  "pc.budgetQuote": "USDT 预算",
  "pc.noCapPh": "不填表示不设上限",
  "pc.budgetHint": "预算是这个交易对最多能动用的数量：卖出会减少、买入会增加。不填表示不设上限，和其它没设预算的交易对平分授权额度。",
  "pc.start": "签名并开启托管",
  "pc.save": "签名并保存",
  "pc.saveResume": "签名并恢复",
  "pc.pause": "暂停",
  "pc.stop": "停止托管",
  "pc.stSign": "请在钱包里签名…",
  "pc.stSubmit": "正在提交…",
  "pc.hostFail": "没有保存成功，请稍后再试。",
  "pc.hostSaved": "托管设置已保存，机器人会在几秒内按新设置挂单。",
  "pc.hostPausedMsg": "已暂停托管，挂单会在几秒内撤掉。",
  "pc.stopAsk": "停止后，这个交易对的托管挂单会全部撤掉。确定要停止吗？",
  "pc.stopped": "已停止托管。",
  "pc.needStrategy": "请选择挂单策略。",
  "pc.badParam": "请正确填写「{p}」。",
  "pc.needSymbol": "请填写外部交易所的币种代码，例如 BNB。",
  "pc.needFixed": "请填写开盘价格。",
  "pc.badBudget": "预算数量填得不对，请检查一下。",
  "pc.stNone": "还没有开启托管",
  "pc.stPaused": "已暂停",
  "pc.stStarting": "正在启动，几秒后开始挂单",
  "pc.hs.ok": "正常挂单中（{n} 档）",
  "pc.hs.no_funds": "可用额度是 0：请在资金授权里授权，或检查钱包余额",
  "pc.hs.thin": "资金太少，按当前设置挂不出单",
  "pc.hs.rejected": "报价被拒绝",
  "pc.hs.price_jump": "价格突然大幅变化，正在确认",
  "pc.hs.no_anchor": "暂时取不到外部价格",
  "pc.hs.out_of_range": "当前价格不在网格区间内",
  "pc.hs.maker_paused": "你暂停了全部报价",
  "pc.hs.pair_paused": "交易对暂停交易中",
  "pc.hs.paused": "平台暂停了托管做市",
  "pc.hs.drift_limited": "价格一小时内变化太大，暂停挂单",
  "pc.hs.rate_limited": "成交太快、亏损超限，暂停挂单",
  "pc.hs.no_band": "缺少价格带，暂停挂单",
  "pc.hs.no_cap": "这一行还没设速率限额，暂停挂单",
  "mmc.authBtn": "一键授权", "mmc.revokeBtn": "撤销全部授权",
  "mmc.stepsTip": "点「一键授权」后，钱包会依次弹出 {n} 笔确认：授权挂单地址、设置价格带。",
  "mmc.amtNeed": "请填写要授权的代币数量或 USDT 数量。",
  "mmc.stSigning": "第 {i}/{n} 步：{t}，请在钱包中确认…", "mmc.stConfirming": "第 {i}/{n} 步已发出，正在等待链上确认…",
  "mmc.stReverted": "「{t}」这一步在链上没有成功，请重试。",
  "mmc.authDone": "授权完成，已在链上生效。", "mmc.revokeDone": "已撤销授权。", "mmc.authFail": "授权没有完成，请检查钱包后重试。",
  "mmc.sKind": "地址类型",
  "mmc.sCustody": "资金模式",
  "mmc.sAllowance": "钱包授权（资金留在自己钱包）",
  "mmc.sVault": "还没有开始用钱包授权（第一次设置额度时会自动开启）",
  "mmc.sBase": "{sym} 授权 / 余额",
  "mmc.sQuote": "USDT 授权 / 余额",
  "mmc.sSigner": "签报价地址",
  "mmc.sUntil": "已授权，到 {d}",
  "mmc.sNo": "未设置",
  "mmc.sBand": "价格区间",
  "mmc.sKey": "API Key",
  "mmc.kSafeOwner": "当前钱包是这个 Safe 的签名人，可以签名领取。",
  "mmc.kNo": "当前钱包不是做市钱包，也没有被它授权为签报价地址。请先在上面填写签报价地址并完成授权，或换用做市钱包。",
});
Object.assign(I18N.en, {
  "mmc.heroSub": "Your funds stay in your own wallet and you only grant an allowance. Connect your wallet, authorize with one click, then get an API key and quote with your own bot.",
  "mmc.f1t": "Authorize",
  "mmc.f1d": "Connect your market-making wallet, enter the allowance amounts and tap \"Authorize\", then confirm each step in your wallet. If another address should sign your quotes, also enter its address and a price range.",
  "mmc.f2t": "Get an API key with the signing address",
  "mmc.f2d": "Connect the private-key address that signs your quotes and sign once (no gas). If the funding address signs its own quotes, use it.",
  "mmc.genTitle": "1. Authorize a quoting address",
  "mmc.genIntro": "Authorize the wallet that signs quotes for you (the quoting address) and set a price band for the pair: quotes signed by that address only fill inside the band. The quoting address can only sign quotes and cannot move funds. To authorize market-making funds, go to \"Project hub · Funding\".",
  "mmc.maker": "Market-making wallet (the connected wallet; also used for the API Key below)",
  "mmc.keyMaker": "Funding address",
  "mmc.keyMakerHint": "Set the funding address in step 1 above. Both steps use the same address.",
  "mmc.signer": "Quoting address (the wallet that signs quotes for you)",
  "mmc.signerTip": "Use a fresh wallet with a little BNB as the quoting address: it can only sign quotes and cannot move funds. You can authorize several quoting addresses, each with its own expiry.",
  "mmc.days": "Authorization period for the signing address (days)",
  "mmc.check": "Check authorization status",
  "mmc.copyAll": "Copy all calls (JSON)",
  "mmc.copied": "Copied",
  "mmc.revokeTitle": "Calls to revoke",
  "mmc.keyTitle": "2. Get an API key with the signing address",
  "mmc.keyConnect": "Connect the private-key address that signs your quotes to get or manage the API key.",
  "mmc.feat2": "Authorization is done in your own wallet; a separate signing address can only quote and cannot move funds.",
  "mmc.rvBase": "Set the {sym} allowance to zero",
  "mmc.rvQuote": "Set the USDT allowance to zero",
  "mmc.rvBaseD": "With a zero allowance the settlement contract can no longer move this token from the funding address.",
  "mmc.rvAgent": "Remove the signing address",
  "mmc.rvAgentD": "Every quote signed by this address is cancelled immediately, and new ones cannot trade.",
  "mmc.aSettler": "Settlement contract (SignedQuoteSettler)",
  "mmc.aZero": "0 = revoke",
  "mmc.aSigner": "Private-key address that signs quotes",
  "mmc.aExpiry0": "0 = revoke now",
  "mmc.cBase": "Approve token {sym}",
  "mmc.cQuote": "Approve USDT",
  "mmc.cBaseD": "Lets the settlement contract move at most this amount from the funding address when trades fill. Approve only what you plan to use; funds stay in the funding address.",
  "mmc.aAmount": "{n} {sym}, in smallest units ({d} decimals)",
  "mmc.cCustody": "Switch to \"funds stay in my address\"",
  "mmc.cCustodyD": "Fills are paid directly from the funding address within the allowance. Note: this applies to every pair of the funding address, and cancels every quote it signed before.",
  "mmc.aMode": "1 = funds stay in my address (0 = market maker vault)",
  "mmc.cAgent": "Set the signing address",
  "mmc.cAgentD": "Lets this private-key address sign quotes for the funding address. It can only sign quotes, not move funds. It expires automatically and can be revoked at any time.",
  "mmc.aExpiry": "Expiry (Unix seconds): {date}",
  "mmc.cBand": "Set the price range",
  "mmc.cBandD": "Quotes signed by the signing address only fill inside this range, so a leaked key cannot trade at absurd prices. On chain the price is a fraction (numerator / denominator in the smallest units of the token and USDT), already computed from your input.",
  "mmc.aPair": "Pair ID",
  "mmc.aMin": "Lowest price {p} USDT",
  "mmc.aMax": "Highest price {p} USDT",
  "mmc.kTo": "Contract",
  "mmc.kFn": "Function",
  "mmc.kData": "Call data",
  "mmc.noAgentTip": "No separate signing address, so this wallet signs its own quotes and no price range is needed.",
  "mmc.rangeNeed": "Enter a price range: quotes signed by the signing address only fill inside it.",
  "mmc.pickPair": "Please choose a pair first.",
  "mmc.callsTitle": "{n} calls, executed in order (a Safe can run them all at once with the batch file):",
  "mmc.revokeIntro": "Run these when you stop market making or change the signing address.",
  "mmc.makerNeed": "Please connect your wallet first.",
  "mk.title": "API management", "mk.docs": "API docs", "mk.tabCreate": "Create API key", "mk.tabKeys": "My API keys",
  "mk.createTitle": "2. Create an API key", "mk.connectCreate": "Connect your wallet to create an API key.", "mk.connectKeys": "Connect your wallet to view and manage your API key.",
  "mk.createBtn": "Sign and create API key", "mk.createReplaceBtn": "Sign and create a new key (replaces the old one)",
  "mk.hasKeyNote": "This wallet already has an API key. Creating another one replaces it, and the old key stops working right away. To change only the IP whitelist or the name, edit it under \"My API keys\".",
  "mk.empty": "This wallet does not have an API key yet.", "mk.goCreate": "Create one",
  "mk.keyOf": "My API key", "mk.noName": "Unnamed", "mk.viewBtn": "Sign to view details", "mk.editBtn": "Edit", "mk.regenBtn": "Regenerate", "mk.deleteBtn": "Delete",
  "mk.lockedTip": "To protect your server details, the name, IP whitelist and other details are shown only after you sign once with your wallet. No gas is needed.",
  "mk.needView": "Visible after signing", "mk.never": "Not used yet",
  "mk.kKey": "API key", "mk.keyOnce": "Shown only once, when created", "mk.kMaker": "Market-making address", "mk.kPerm": "Permissions", "mk.permVal": "Submit market-making quotes (no withdrawals, no transfers)",
  "mk.kIps": "IP whitelist", "mk.kEmail": "Contact email", "mk.kCreated": "Created", "mk.kSeen": "Last used",
  "mk.editTitle": "Edit API key", "mk.saveBtn": "Sign and save", "mk.cancelBtn": "Cancel",
  "mk.saved": "Saved. The new settings take effect right away and the key stays the same.", "mk.saveFail": "Your changes were not saved. Please try again later.", "mk.viewFail": "We could not load your key details. Please try again later.",
  "mk.badEmail": "That email address does not look right. Please check it, or leave it empty.",
  "mk.regenTitle": "Regenerate API key", "mk.regenText": "After you regenerate, the old key stops working right away and quotes sent with it are cleared. The new key is shown only once, so be ready to save it. The name, email and IP whitelist stay the same.", "mk.regenOk": "Regenerate", "mk.regenDone": "A new API key has been created. The old key no longer works.",
  "mk.delTitle": "Delete API key", "mk.delText": "Once deleted, this key stops working right away and quotes sent with it are cleared. You can create a new one whenever you need it.", "mk.delOk": "Delete", "mk.deleted": "Your API key has been deleted.", "mk.delFail": "The key was not deleted. Please try again later.",
  "mk.newKeyTitle": "Your new API key", "mk.savedKey": "I have saved it",
  "pc.firstTime": "The first time, your wallet asks for one extra confirmation.",
  "pc.stMode": "Please confirm in your wallet to turn on wallet-allowance market making (one time only)…",
  "pc.sub": "List a token, authorize market-making funds, and turn on hosted market making, all in one place.",
  "pc.listQ": "Which token do you want to list?",
  "pc.tokenPh": "Paste the token contract address 0x…",
  "pc.pickMine": "Pick from my wallet",
  "pc.listHint": "You do not need market-making funds to list. The pair shows up in Markets once market making is on.",
  "pc.needToken": "Please paste the token contract address first.",
  "pc.fRef": "Reference price",
  "pc.fDepth": "PancakeSwap depth",
  "pc.fDec": "Decimals",
  "pc.noRefShort": "None",
  "pc.bListed": "Listed",
  "pc.bNotListed": "Not listed",
  "pc.edit": "Change",
  "pc.priceAuto": "The smallest price step is set from the PancakeSwap price of {p} USDT",
  "pc.priceNeedNote": "PancakeSwap has no price for this token. Enter a rough current price; it only sets the smallest price step and is not the opening price.",
  "pc.moreTitle": "Token details",
  "pc.moreHint": "Optional; you can also add them after listing",
  "pc.descPh": "What this token is for",
  "pc.links": "Links",
  "pc.linkWeb": "Website",
  "pc.listBtnFee": "List token · pay {f} BNB",
  "pc.feeNote": "The listing fee is {f} BNB, plus a little BNB for network fees. Your wallet asks you to create the pair first, then to sign to save the details.",
  "pc.feeNoteFree": "Listing is free; you only need a little BNB for network fees.",
  "pc.s1": "Confirm creating the pair in your wallet",
  "pc.s2": "Wait for the pair to go live",
  "pc.s3": "Sign to save the name and logo",
  "pc.listedId": "Pair number #{id}",
  "pc.nextFund": "Next: authorize market-making funds",
  "pc.fundEmptyTitle": "Market-making allowance",
  "pc.fundEmptyText": "Connect the project wallet to view and adjust the allowance the exchange contract can use for market making.",
  "pc.hostEmptyTitle": "Hosted market making",
  "pc.hostEmptyText": "Connect the project wallet so the platform bot can quote with your strategy and budget.",
  "pc.fundTitle": "Market-making allowance",
  "pc.fundSub": "Your funds stay in your wallet; the exchange contract only gets an allowance it can spend.",
  "pc.legacyShort": "No longer used for quotes; withdraw to your wallet",
  "pc.hostTitle": "Pairs",
  "pc.hostSub": "The platform bot can only place quotes and cannot move your funds. You can pause or stop it at any time.",
  "pc.usedBy": "Used by {p}",
  "pc.usedByN": "Shared by {n} pairs",
  "pc.notApproved": "Not approved yet",
  "pc.setAllow": "Set allowance",
  "pc.adjust": "Adjust",
  "pc.zeroHint": "Give the exchange contract an allowance so market making can quote with this token.",
  "pc.barTip": "Dark: in open quotes. Light: still available",
  "pc.newAllow": "New allowance (replaces the current one)",
  "pc.fillBudget": "Sum of pair budgets {n}",
  "pc.fillWallet": "Whole wallet balance",
  "pc.cancel": "Cancel",
  "pc.until": "valid until {t}",
  "pc.hostOkShort": "Platform hosting authorized",
  "pc.allPaused": "All quotes paused",
  "pc.pauseAll": "Pause all quotes",
  "pc.hostB1": "The platform bot only quotes with your settings and cannot move your funds.",
  "pc.hostB2": "Authorize once and every pair of this wallet can use it.",
  "pc.hostB3": "Pause, stop or revoke at any time.",
  "pc.allPausedMsg": "All quotes paused.",
  "pc.allResumedMsg": "Quoting resumed.",
  "pc.noCapShort": "No limit",
  "pc.kAllocShort": "available now",
  "pc.budgetOf": "{sym} budget left",
  "pc.srcBinanceShort": "Binance price",
  "pc.srcOkxShort": "OKX price",
  "pc.srcFixedShort": "Fixed opening price",
  "pc.bAttention": "Needs attention",
  "pc.notStarted": "Hosting not started",
  "pc.resume": "Resume",
  "pc.editBtn": "Edit",
  "pc.setupBtn": "Start hosting",
  "pc.sd.auto": "Works out levels and width from the budget. Best for new tokens",
  "pc.sd.spread": "Quotes both sides close to the live price. Suits major coins",
  "pc.sd.grid": "Spreads orders evenly across your price range. Suits sideways markets",
  "pc.fixedPricePh": "Opening price",
  "pc.budget": "Budget",
  "pc.advanced": "Advanced settings",
  "pc.advancedHint": "The defaults work; usually no need to change",
  "mmc.needSigner": "Enter the quoting address to authorize (the wallet that signs quotes for you). It must be different from the market-making wallet.",
  "pc.title": "Project hub",
  "pc.toMm": "Your own bots and API keys",
  "pc.tabList": "1. List",
  "pc.tabFund": "2. Funding",
  "pc.tabHost": "3. Hosted market making",
  "pc.listIntro": "Enter the token contract address and pay the listing fee to create the pair on-chain in one transaction. You do not need market-making funds to list. The pair shows up in Markets once market making is on.",
  "pc.fundIntro": "Your market-making funds stay in your own wallet. You only give the exchange contract an allowance it can spend; fills are taken straight from your wallet, and you can lower or revoke the allowance at any time.",
  "pc.hostIntro": "Once you authorize platform hosting, the platform bot quotes each pair with the strategy and budget you choose. The bot can only place quotes and cannot move your funds. You can pause or stop it at any time.",
  "pc.needWallet": "Please connect your wallet first.",
  "pc.loading": "Loading…",
  "pc.loadFail": "We could not load this right now. Please try again later.",
  "pc.needSign": "To protect your market-making data, sign once with your wallet to view it (no gas). You will not need to sign again for 24 hours.",
  "pc.signBtn": "Sign to view",
  "pc.signRejected": "You cancelled the signature in your wallet.",
  "pc.sessFail": "The signature did not go through. Please try again later.",
  "pc.badToken": "Enter a valid token contract address (starts with 0x, 42 characters).",
  "pc.isQuote": "USDT is the quote currency and cannot be listed as a token.",
  "pc.notToken": "We could not read token details for this contract. Please make sure it is a token contract on BNB Chain.",
  "pc.exists": "{p} is already listed (#{id}). You can go straight to funding and market making.",
  "pc.goFund": "Go to funding",
  "pc.goHost": "Go to hosted market making",
  "pc.name": "Display name",
  "pc.logo": "Logo",
  "pc.logoUp": "Change logo",
  "pc.logoNote": "We found a logo in the public token lists. You can also upload your own; it will be cropped to a square.",
  "pc.logoNone": "The public token lists have no logo for this token. We recommend uploading one.",
  "pc.logoMine": "Using the logo you uploaded.",
  "pc.desc": "One-line description",
  "pc.web": "Website (optional)",
  "pc.x": "X / Twitter (optional)",
  "pc.tg": "Telegram (optional)",
  "pc.price": "Current price",
  "pc.priceNote": "Only sets the smallest price step; it is not the opening price.",
  "pc.priceFromPcs": "Filled in from the PancakeSwap price. It is only used to set the smallest price step.",
  "pc.fee": "Listing fee",
  "pc.free": "Free",
  "pc.listBtn": "List token",
  "pc.needPrice": "Please enter the current price.",
  "pc.needName": "Please enter a name.",
  "pc.stCreating": "Creating the pair on-chain. Please confirm in your wallet…",
  "pc.stConfirming": "Submitted. Waiting for on-chain confirmation…",
  "pc.stIndexing": "Waiting for the pair to go live…",
  "pc.stMeta": "Please sign in your wallet to save the name and logo…",
  "pc.metaRejected": "You cancelled the signature, so the name and logo were not saved. You can add them later on the token info page.",
  "pc.listed": "{s} is listed",
  "pc.listedNext": "The pair shows up in Markets once market making is on. First give your market-making funds an allowance, then pick a strategy under hosted market making.",
  "pc.listedNoMeta": "The pair is created, but the name and logo were not saved yet. You can add them on the token info page. The pair shows up in Markets once market making is on.",
  "pc.listFail": "Listing did not go through. Please try again later.",
  "pc.modeOk": "This wallet uses wallet allowance: your market-making funds stay in your wallet and only an allowance is given to the exchange contract.",
  "pc.modeVaultTitle": "This wallet is still in vault mode",
  "pc.modeVaultHint": "After switching, your market-making funds stay in your wallet with an allowance to the exchange contract. Old funds in the vault are no longer used for quotes, and you can withdraw them below. This setting applies to every pair of this wallet.",
  "pc.modeBtn": "Switch to wallet allowance",
  "pc.modeDone": "Switched to wallet allowance.",
  "pc.stWallet": "Please confirm in your wallet…",
  "pc.txFail": "That did not go through. Please try again later.",
  "pc.kBal": "Wallet balance",
  "pc.kAllow": "Current allowance",
  "pc.kApproved": "Approved on this site",
  "pc.kUsed": "Used since approval",
  "pc.kInQuotes": "In open quotes",
  "pc.kAvail": "Still available",
  "pc.unlimited": "Unlimited",
  "pc.noNote": "Not approved on this site",
  "pc.wbnbNote": "BNB has to be converted to WBNB for market making; this happens automatically when you approve",
  "pc.sharedUsdt": "The USDT allowance is shared by {n} pairs: pairs with a budget use their budget, and pairs without one split the rest equally.",
  "pc.budgetsList": "Budgets by pair:",
  "pc.suggest": "Suggested {n} (sum of pair budgets)",
  "pc.amountPh": "Enter the amount to approve",
  "pc.approveBtn": "Sign and approve",
  "pc.revokeBtn": "Revoke allowance",
  "pc.overwrite": "Approving replaces the old allowance rather than adding to it: after you confirm, the allowance is exactly the amount here.",
  "pc.noTokens": "Nothing to approve yet. List a token first, or add a pair under hosted market making.",
  "pc.needAmount": "Please enter a valid amount.",
  "pc.revokeAsk": "After revoking, quotes for this token will fail to fill and soon disappear from the order book. Revoke anyway?",
  "pc.stWrap": "Not enough WBNB in your wallet. Converting BNB to WBNB; please confirm in your wallet…",
  "pc.approved": "Allowance updated.",
  "pc.revoked": "Allowance revoked.",
  "pc.legacyTitle": "Market-making funds deposited earlier",
  "pc.legacyHint": "These market-making funds were deposited earlier. Market-making funds now stay in your own wallet, so this part is no longer used for quotes. You can withdraw it to your wallet here.",
  "pc.forever": "no expiry",
  "pc.hostOk": "Platform hosting is authorized ({t}).",
  "pc.hostRevoke": "Revoke hosting",
  "pc.hostNo": "Authorize platform hosting",
  "pc.hostNoHint": "Authorize once and every pair of this wallet can use platform hosting. The platform bot can only place quotes and cannot move your funds.",
  "pc.hostBtn": "Authorize platform hosting",
  "pc.hostNeedMode": "Before turning on hosting, switch this wallet to wallet allowance under \"Funding\".",
  "pc.hostDown": "Platform hosting is under maintenance, so hosting cannot be started or changed right now. Please try again later.",
  "pc.hostAuthed": "Platform hosting authorized.",
  "pc.hostRevokeAsk": "After revoking, every quote signed by the platform bot stops working and hosting stops quoting on all pairs. Revoke anyway?",
  "pc.hostRevoked": "Platform hosting revoked.",
  "pc.noPairs": "No pairs yet. List a token under \"List\" first, or add a pair below.",
  "pc.addPick": "Choose a pair",
  "pc.addPair": "Add pair",
  "pc.bNone": "Off",
  "pc.bOn": "Running",
  "pc.bPaused": "Paused",
  "pc.kStatus": "Status",
  "pc.kTraded": "Filled",
  "pc.tradedVal": "Sold {sold} {sym}, bought {bought} {sym}",
  "pc.kQuoteFlow": "USDT in and out",
  "pc.quoteFlowVal": "Spent {spent}, received {recv}",
  "pc.kLeft": "Budget left",
  "pc.noCap": "no limit",
  "pc.kAlloc": "Allowance assigned",
  "pc.strategy": "Quoting strategy",
  "pc.priceSrc": "Price source",
  "pc.srcBinance": "Binance live price",
  "pc.srcOkx": "OKX live price",
  "pc.srcFixed": "Fixed opening price (then follows trades here)",
  "pc.symbol": "Coin ticker",
  "pc.fixedPrice": "Opening price (USDT)",
  "pc.srcExtTip": "For major coins we recommend an exchange price: quotes follow the market and are hard to arbitrage. If one exchange is unavailable, the other is used automatically.",
  "pc.srcFixedTip": "For new tokens not traded on other exchanges: quotes start at the opening price, then follow real trades on this site. Tiny orders cannot move the price.",
  "pc.budgetBase": "{sym} budget",
  "pc.budgetQuote": "USDT budget",
  "pc.noCapPh": "Leave empty for no limit",
  "pc.budgetHint": "The budget is the most this pair may use: selling lowers it and buying raises it. Leave it empty for no limit; the pair then splits the allowance with other pairs that have no budget.",
  "pc.start": "Sign and start hosting",
  "pc.save": "Sign and save",
  "pc.saveResume": "Sign and resume",
  "pc.pause": "Pause",
  "pc.stop": "Stop hosting",
  "pc.stSign": "Please sign in your wallet…",
  "pc.stSubmit": "Submitting…",
  "pc.hostFail": "Your settings were not saved. Please try again later.",
  "pc.hostSaved": "Hosting settings saved. The bot will quote with the new settings within a few seconds.",
  "pc.hostPausedMsg": "Hosting paused. Quotes will be removed within a few seconds.",
  "pc.stopAsk": "Stopping removes all hosted quotes for this pair. Stop anyway?",
  "pc.stopped": "Hosting stopped.",
  "pc.needStrategy": "Please choose a quoting strategy.",
  "pc.badParam": "Please fill in \"{p}\" correctly.",
  "pc.needSymbol": "Enter the coin ticker used on the exchange, for example BNB.",
  "pc.needFixed": "Please enter the opening price.",
  "pc.badBudget": "The budget amount is not valid. Please check it.",
  "pc.stNone": "Hosting is not on yet",
  "pc.stPaused": "Paused",
  "pc.stStarting": "Starting; quotes appear in a few seconds",
  "pc.hs.ok": "Quoting normally ({n} levels)",
  "pc.hs.no_funds": "Nothing available: approve funds under Funding, or check your wallet balance",
  "pc.hs.thin": "Not enough funds to quote with the current settings",
  "pc.hs.rejected": "Quotes were rejected",
  "pc.hs.price_jump": "The price jumped sharply; confirming",
  "pc.hs.no_anchor": "Cannot get the exchange price right now",
  "pc.hs.out_of_range": "The current price is outside the grid range",
  "pc.hs.maker_paused": "You paused all quotes",
  "pc.hs.pair_paused": "Trading is paused for this pair",
  "pc.hs.paused": "The platform paused hosted market making",
  "pc.hs.drift_limited": "The price moved too much within an hour; quoting paused",
  "pc.hs.rate_limited": "Fills came too fast and losses passed the limit; quoting paused",
  "pc.hs.no_band": "No price band set; quoting paused",
  "pc.hs.no_cap": "No rate limit set on this book; quoting paused",
  "mmc.authBtn": "Authorize", "mmc.revokeBtn": "Revoke all",
  "mmc.stepsTip": "After you tap \"Authorize\", your wallet will ask you to confirm {n} transactions in turn: authorize the quoting address, then set the price band.",
  "mmc.amtNeed": "Please enter the token amount or the USDT amount to authorize.",
  "mmc.stSigning": "Step {i} of {n}: {t}. Please confirm in your wallet…", "mmc.stConfirming": "Step {i} of {n} sent. Waiting for on-chain confirmation…",
  "mmc.stReverted": "The step \"{t}\" did not succeed on-chain. Please try again.",
  "mmc.authDone": "Authorization is complete and active on-chain.", "mmc.revokeDone": "Authorization revoked.", "mmc.authFail": "Authorization did not finish. Please check your wallet and try again.",
  "mmc.sKind": "Address type",
  "mmc.sCustody": "Funds mode",
  "mmc.sAllowance": "Wallet allowance (funds stay in your wallet)",
  "mmc.sVault": "Wallet allowance not turned on yet (it turns on the first time you set an allowance)",
  "mmc.sBase": "{sym} allowance / balance",
  "mmc.sQuote": "USDT allowance / balance",
  "mmc.sSigner": "Signing address",
  "mmc.sUntil": "Authorized until {d}",
  "mmc.sNo": "Not set",
  "mmc.sBand": "Price range",
  "mmc.sKey": "API key",
  "mmc.kSafeOwner": "The connected wallet is a signer of this Safe and can sign for the key.",
  "mmc.kNo": "The connected wallet is neither the market-making wallet nor authorized as its signing address. Enter a signing address above and authorize it first, or switch to the market-making wallet.",
});
let lang = localStorage.getItem('sordex.lang') || (navigator.language.startsWith('zh') ? 'zh' : 'en');
const t = (k) => I18N[lang][k] ?? k;

let nodeOk = null;

function renderStatus() {
  const dot = $('statusDot');
  const txt = $('statusText');
  if (!dot || !txt) return;
  if (nodeOk === true) {
    dot.className = account ? 'dot ok' : 'dot';
    txt.textContent = account ? t('status.ok') : t('wallet.notConnected');
  } else if (nodeOk === false) {
    dot.className = 'dot bad';
    txt.textContent = t('status.fail');
  } else {
    dot.className = 'dot';
    txt.textContent = t('status.connecting');
  }
}

function applyLang() {
  document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
  for (const el of document.querySelectorAll('[data-i18n]')) {
    const k = el.dataset.i18n;

    if (k === 'status.connecting' || k === 'status.ok' || k === 'status.fail') continue;
    if (el.id === 'connectTxt' && account) { el.textContent = short(account); continue; }
    el.textContent = t(k);
  }
  for (const b of document.querySelectorAll('#lang button, #langDw button, #langAcct button')) b.classList.toggle('on', b.dataset.lang === lang);
  for (const el of document.querySelectorAll('[data-i18n-title]')) el.title = t(el.dataset.i18nTitle);

  for (const el of document.querySelectorAll('[data-i18n-ph]')) el.placeholder = t(el.dataset.i18nPh);

  const ps = $('pairSearch'); if (ps) ps.placeholder = t('wallet.search');
  renderStatus();
  refreshSubmitLabel();
  renderOrders();
  renderTrades();
  updateSummary();
  setTitle();

  if (view === 'token' && curPair) { renderToken(curPair.pairId).catch(() => {}); renderTokenAbout(curPair.pairId).catch(() => {}); }
}

const TITLE_KEYS = { home: 'title.home', markets: 'nav.markets', swap: 'nav.swap', pool: 'nav.pool', mm: 'nav.mmpro', notfound: 'nf.title', account: 'nav.account' };
function setTitle() {
  let head;
  if ((view === 'trade' || view === 'token') && curPair) {
    const px = book?.asks?.[0]?.price && book?.bids?.[0]?.price ? (book.asks[0].price + book.bids[0].price) / 2 : 0;
    head = `${curPair.baseSymbol || '?'}/${curPair.quoteSymbol || 'USDT'}` + (px > 0 ? ' ' + fmt(px, priceDp() + 1) : '');
  } else head = t(TITLE_KEYS[view] || 'title.home');
  document.title = `${head} · SORDEX`;
}

Object.assign(I18N.zh, {
  "mk.stepBook": "登记机器人的钱包",
  "mk.stepBookTip": "在「做市」里新建一行时选「我的机器人 / API」，填机器人的钱包地址和价格带；已有的行，展开设置也能登记。这把钥匙只能为这一行签报价、下单，不能提现，也碰不到别的行。",
  "mk.toBooks": "去登记",
  "bk.pageTitle": "做市与 API",
  "bk.pageSub": "上币，然后按交易对开做市：谁来报价、投入多少，每一行各管各的。",
  "bk.toKeys": "API Key",
  "bk.tab": "② 做市",
  "bk.owner": "资金地址",
  "bk.new": "新建一行",
  "bk.none": "还没有做市。点“新建一行”，选交易对和谁来报价就能开始。",
  "bk.danger": "紧急",
  "bk.dangerHint": "冻结这个钱包的全部做市",
  "pc.booksEmptyTitle": "我的做市",
  "pc.booksEmptyText": "连接钱包后，在这里按交易对开做市、设投入、选谁来报价。",
  "bk.whoPlatform": "平台托管",
  "bk.whoOther": "委托做市商",
  "bk.whoBot": "我的机器人",
  "bk.whoSelf": "我自己签",
  "bk.who.platform": "平台托管",
  "bk.who.bot": "我的机器人 / API",
  "bk.who.self": "我自己签",
  "bk.stFrozen": "钱包已冻结",
  "bk.stPausedMe": "已暂停",
  "bk.stPausedHost": "平台已暂停",
  "bk.stQuoting": "报价中 · {n} 张",
  "bk.stNoFunds": "没有投入",
  "bk.stIdle": "没有报价",
  "bk.short": "钱包余额不够",
  "bk.pause": "暂停",
  "bk.resume": "恢复",
  "bk.settings": "设置",
  "bk.pausing": "请在钱包里确认暂停…",
  "bk.resuming": "请在钱包里确认恢复…",
  "bk.paused": "已暂停这一行，其它行不受影响。",
  "bk.resumed": "已恢复。暂停前签的报价已作废，报价程序会用新报价接着挂。",
  "bk.warnBalance": "钱包里的 {sym} 比分配给各行的少 {n}，部分报价会成交失败。请补回 {sym}，或减少某一行的投入。",
  "bk.warnAllowance": "{sym} 给交易合约的授权比分配给各行的少 {n}，部分报价会成交失败。请在任意一行点“保存投入”补授权。",
  "bk.multOn": "你是登记的做市商，挂单倍数 {x} 倍：盘口展示量放大，成交仍按真实资金。",
  "bk.secInvWallet": "投入（钱留在钱包）",
  "bk.secInvDeposit": "投入（钱存在合约里）",
  "bk.walletHint": "这一行最多能花的数。来回成交不会用完；赚到的价差留在这一行。",
  "bk.depositHint": "存进来的钱只给这一行用，随时可以取回到钱包。",
  "bk.saveInv": "保存投入",
  "bk.useAll": "钱包剩余全部",
  "bk.deposit": "存入",
  "bk.withdraw": "取回",
  "bk.secWho": "谁来报价",
  "bk.platformHint": "交给平台托管后，平台程序替这一行挂单。它只能挂单，不能动你的钱。",
  "bk.toPlatform": "交给平台托管",
  "bk.platformOn": "这一行已交给平台托管，接着选策略开启。",
  "bk.noSigner": "还没有登记下单钥匙。",
  "bk.signerPh": "机器人或 API 钱包地址 0x…",
  "bk.days": "天",
  "bk.addSigner": "登记",
  "bk.until": "{d} 到期",
  "bk.revoke": "撤销",
  "bk.bandNewHint": "机器人只能在这个价格区间内报价，防止钥匙泄露后被人按离谱价格挂单。已按当前价的 1/10 到 10 倍预填，可以改成更窄的区间。",
  "bk.needBand": "请填写价格带的下限和上限。",
  "bk.curPrice": "当前价格：{p} {q}",
  "bk.curPriceNone": "暂时没有当前价格，请自己确认后再填。",
  "bk.bandHint": "机器人和平台托管只能在这个区间内报价，防止钥匙泄露后被人按离谱价格挂单。不设就不限制价格，之后可以随时修改。",
  "bk.noBand": "这一行还没设价格带，机器人和平台托管的报价没有价格限制。建议在下面设好并保存，防止钥匙泄露后被按离谱价格挂单。",
  "bk.botNewHint": "填你的机器人用来签报价的钱包地址（不是资金地址）。创建时会一并登记，这把钥匙只能为这一行签报价，不能提现，也碰不到别的行。",
  "bk.botHint": "这把钥匙只能为这一行签报价、下单，不能提现，也碰不到别的行。用它领 API Key：",
  "bk.toApi": "去领 API Key",
  "bk.otherOp": "这一行委托给了 {a}。",
  "bk.selfHint": "用资金地址本人的钱包给报价签名（适合自己写程序）。",
  "bk.advHint": "速率限额、作废在途报价",
  "bk.band": "价带",
  "bk.low": "最低价",
  "bk.high": "最高价",
  "bk.noLimit": "不限",
  "bk.saveBand": "保存价带",
  "bk.limit": "速率限额（净流出）",
  "bk.limitHint": "每个时间段最多净流出多少。来回成交互相抵扣，正常做市不会触发；钥匙泄露时能限制损失。代签的人用这一行吃单，必须先设它。",
  "bk.hours": "小时",
  "bk.saveLimit": "保存限额",
  "bk.clearLimit": "取消限额",
  "bk.void": "作废在途报价",
  "bk.voidHint": "这一行此刻之前签出的报价全部失效，约 6 秒后新签的报价才有效。",
  "bk.voidBtn": "全部作废",
  "bk.revokeHost": "撤销平台托管",
  "bk.unhostAsk": "停止后平台不再给这一行挂单，钱不动。确定停止吗？",
  "bk.unopAsk": "撤销后这一行之前签的报价全部作废，平台（或委托的做市商）不能再为这一行报价。确定撤销吗？",
  "bk.opRevoked": "已撤销，这一行之前签的报价已作废。",
  "bk.unsignAsk": "撤销后这把钥匙不能再为这一行报价，这一行之前签的报价一并作废。确定撤销吗？",
  "bk.signerAdded": "已登记下单钥匙。",
  "bk.signerRevoked": "已撤销下单钥匙。",
  "bk.badSigner": "请填写正确的钱包地址（0x 开头，42 位）。",
  "bk.signerSelf": "资金地址本人签报价不需要登记。",
  "bk.badDays": "有效天数请填 1 到 3650。",
  "bk.badAmount": "请输入正确的数量。",
  "bk.needAmount": "请填写要投入的数量。",
  "bk.overWithdraw": "取回的数量不能超过这一行持有的数量。",
  "bk.badBand": "最低价不能高于最高价。",
  "bk.badWindow": "时间段请填 1 分钟到 30 天之间（按小时填，例如 1 或 0.5）。",
  "bk.invSaved": "已保存这一行的投入。",
  "bk.deposited": "已存入。",
  "bk.withdrawn": "已取回到钱包。",
  "bk.bandSaved": "已保存价带。",
  "bk.limitSaved": "已保存速率限额。",
  "bk.limitCleared": "已取消速率限额。",
  "bk.voided": "已作废这一行之前签的报价。",
  "bk.stApprove": "请在钱包里确认 {sym} 授权…",
  "bk.stConfirm": "请在钱包里确认…",
  "bk.stCreate": "请在钱包里确认新建这一行…",
  "bk.stDeposit": "请在钱包里确认存入…",
  "bk.freeze": "冻结全部做市",
  "bk.unfreeze": "解冻",
  "bk.freezeHint": "钥匙泄露或资金异常时用：这个钱包的所有行立刻停止，包括你自己的机器人。只有本人能解冻，解冻后之前签的报价全部作废。",
  "bk.frozenNow": "这个钱包的全部做市已冻结。",
  "bk.freezeAsk": "冻结后这个钱包的所有做市立刻停止，包括你自己的机器人。确定冻结吗？",
  "bk.frozenDone": "已冻结全部做市。",
  "bk.unfrozenDone": "已解冻。之前签的报价已作废，报价程序会用新报价接着挂。",
  "bk.newTitle": "新建一行",
  "bk.pair": "交易对",
  "bk.funding": "钱放在哪",
  "bk.fundWallet": "留在钱包",
  "bk.fundDeposit": "存进合约",
  "bk.fundWalletTip": "钱不离开钱包，只授权给交易合约。你自己转走钱，超出的报价会成交失败。",
  "bk.fundDepositTip": "钱存进交易合约，只给这一行用，成交一定成功，随时可以取回。",
  "bk.amount": "投入",
  "bk.walletHas": "钱包里有 {b} {sym}、{q} USDT",
"bk.idRace": "这一行建好了，但编号和预期的不一样，可能你在另一个页面同时新建了一行。请刷新页面，检查每一行的投入和谁来报价是否正确。",
"bk.guardNoFunds": "这一行还没有投入资金，这次不会设速率限额。投入资金后请在高级参数里设一个，否则下单钥匙和平台托管签的报价不能成交。",
"bk.guardNoRef": "暂时取不到这个币的参考价，这次不会设价格带。请之后在高级参数里手动设置。",
"bk.guardNote": "交给平台托管或登记下单钥匙时，会一起设上默认保护：每小时最多净流出投入的一半，价格只能在参考价的 1/10 到 10 倍之间。可以在高级参数里改。",
"bk.noCeil": "这一行还没设速率限额，下单钥匙和平台托管签的报价现在都不能成交。请在高级参数里设一个。",
"pc.srcCurveShort": "库存曲线",
"pc.srcCexShort": "交易所价格",
"pc.srcPancakeShort": "PancakeSwap 均价",
"pc.srcCurveTip": "适合新币。从开盘价开始，只有这一行真的成交了价格才会动：有人买走币就涨，卖给你就跌。别人挂单、刷小单都拉不动价格。",
"pc.srcCexTip": "跟随币安、OKX、Bybit、Gate 的价格，取几家的中间值，单家插针不受影响。取不到价格超过 1 分钟会自动撤单。",
"pc.srcPancakeTip": "跟随 PancakeSwap 池子最近 10 分钟的平均价格，一个区块里的砸盘拉盘拖不动。取不到价格超过 1 分钟会自动撤单。",
"bk.report": "做市报告",
"bk.rpDays": "{n} 天",
"bk.dataTitle": "做市数据",
"pc.tabApi": "③ API",
"pc.tabData": "④ 数据",
"mk.bindTitle": "这个 API Key 怎么用",
"mk.bind1": "Key 绑定签名申领的那个钱包地址。资金地址申领的 Key，可以为这个地址下所有行报价，不是按行单独领。",
"mk.bind2": "每个钱包地址只有一个 Key。重新创建会替换旧 Key，旧 Key 立即失效。",
"mk.bind3": "Key 只负责让机器人连上报价接口，并且只认你填的 IP，不能提现，也不能动资金。",
"mk.bind4": "想让机器人不碰资金钱包的私钥：在「做市」里新建一行，选「我的机器人 / API」，填机器人钱包地址。然后连接机器人钱包，在本页用它自己申领 Key。这个 Key 只能为登记过它的那几行报价。",
"mk.bind5": "机器人钱包的报价要能成交，这一行必须设好速率限额。价带是可选的保护，建议也设上，见下面的接入状态。",
"mk.readyTitle": "各行接入状态",
"mk.colSigner": "谁来签名",
"mk.selfSign": "资金地址本人",
"mk.yes": "已设置",
"mk.no": "未设置",
"mk.readyHint": "机器人和平台托管的报价，必须设了速率限额才能成交；价带是可选保护，不设就不限制价格。",
"bk.dataAvg": "各行平均",
"bk.rpPnlShort": "多赚",
"bk.rpPnl": "比一直拿着多赚",
"bk.rpVolume": "成交额",
"bk.rpFills": "{n} 笔",
"bk.rpUptime": "在线率",
"bk.rpSpread": "平均价差 {v}%",
"bk.rpFees": "手续费",
"bk.rpHint": "多赚的钱 = 每笔成交按现在的价格重新算，和一直拿着币不动相比的差额，已扣手续费；和中途追加、撤出多少钱无关。",
"bk.rpFail": "做市报告暂时读不到，请稍后再试。",
"bk.multDown": "你的挂单倍数暂时降回了 1 倍：最近被吃到的报价里，约 {p}% 的展示量按真实资金吃不到。补足资金后联系平台即可恢复 {x} 倍。",
"bk.rbTitle": "{m} 做市返还",
"bk.rbTier": "已达到{n}，返还 {p}% 挂单费",
"bk.rbNone": "还未达标",
"bk.rbUptime": "在线率 {v}% / 需要 {g}%",
"bk.rbSpread": "平均价差 {v}% / 不超过 {g}%",
"bk.rbDepth": "平均深度 {v} U / 需要 {g} U",
"bk.rbNext": "三条都达到就是{n}，返还当月 {p}% 的挂单费。月底统计，次月发放。",
"bk.rbTop": "已经是最高档（{n}，返还 {p}%），保持到月底即可。",
"bk.wbnbNew": "做市用的是 WBNB。确认时会自动把不够的部分从 BNB 换成 WBNB（多签一次），并给手续费留 0.003 BNB。",
"bk.wbnbWallet": "这一行用的是钱包里的 WBNB。投入额超过 WBNB 余额时，会自动从 BNB 换出不够的部分。",
"bk.wbnbDeposit": "存入的是 WBNB，钱包里 WBNB 不够时会自动从 BNB 换。取回到账的是 WBNB，可以在账户页一键换回 BNB。",
  "bk.openPrice": "参考价",
  "bk.openPriceHint": "平台托管按这个价格开始报价，之后可以改成跟随币安或 OKX。",
  "bk.create": "创建",
  "bk.created": "已新建这一行。",
  "bk.needPair": "请先选交易对。",
  "bk.startMM": "开始做市",
  "pc.hs.not_hosted": "这一行已不是平台托管",
});
Object.assign(I18N.en, {
  "mk.stepBook": "Register your bot's wallet",
  "mk.stepBookTip": "When you create a book under Market making, choose My bot / API and enter the bot's wallet address and a price band. For an existing book, open its settings to register it. The key can only sign quotes and orders for that book. It cannot withdraw or touch other books.",
  "mk.toBooks": "Register",
  "bk.pageTitle": "Market making & API",
  "bk.pageSub": "List a token, then run market making per pair: who quotes and how much to put in. Each book is managed on its own.",
  "bk.toKeys": "API keys",
  "bk.tab": "② Market making",
  "bk.owner": "Funding wallet",
  "bk.new": "New book",
  "bk.none": "No market making yet. Click \"New book\", pick a pair and who quotes to get started.",
  "bk.danger": "Emergency",
  "bk.dangerHint": "Freeze all market making for this wallet",
  "pc.booksEmptyTitle": "My books",
  "pc.booksEmptyText": "Connect your wallet to run market making per pair, set funds and choose who quotes.",
  "bk.whoPlatform": "Platform hosted",
  "bk.whoOther": "Delegated maker",
  "bk.whoBot": "My bot",
  "bk.whoSelf": "I sign myself",
  "bk.who.platform": "Platform hosted",
  "bk.who.bot": "My bot / API",
  "bk.who.self": "I sign myself",
  "bk.stFrozen": "Wallet frozen",
  "bk.stPausedMe": "Paused",
  "bk.stPausedHost": "Paused by platform",
  "bk.stQuoting": "Quoting · {n} quotes",
  "bk.stNoFunds": "No funds",
  "bk.stIdle": "No quotes",
  "bk.short": "Wallet balance short",
  "bk.pause": "Pause",
  "bk.resume": "Resume",
  "bk.settings": "Settings",
  "bk.pausing": "Please confirm the pause in your wallet…",
  "bk.resuming": "Please confirm in your wallet…",
  "bk.paused": "This book is paused. Your other books are not affected.",
  "bk.resumed": "Resumed. Quotes signed before the pause are void; the quoting program will post new ones.",
  "bk.warnBalance": "Your wallet holds {n} less {sym} than you assigned to your books, so some quotes will fail to fill. Add {sym} back or lower one book's funds.",
  "bk.warnAllowance": "The {sym} allowance to the exchange is {n} below what you assigned to your books, so some quotes will fail to fill. Click \"Save funds\" on any book to top up the allowance.",
  "bk.multOn": "You are a registered market maker with a {x}x quote multiplier: displayed depth is scaled up, fills still use real funds.",
  "bk.secInvWallet": "Funds (kept in your wallet)",
  "bk.secInvDeposit": "Funds (held in the contract)",
  "bk.walletHint": "The most this book can spend. Round trips do not use it up, and the spread you earn stays in the book.",
  "bk.depositHint": "Funds deposited here are used only by this book. You can withdraw them to your wallet at any time.",
  "bk.saveInv": "Save funds",
  "bk.useAll": "Use all remaining",
  "bk.deposit": "Deposit",
  "bk.withdraw": "Withdraw",
  "bk.secWho": "Who quotes",
  "bk.platformHint": "Once hosted, the platform program posts quotes for this book. It can only quote; it cannot move your funds.",
  "bk.toPlatform": "Hand over to the platform",
  "bk.platformOn": "This book is now hosted by the platform. Pick a strategy to start.",
  "bk.noSigner": "No signing key registered yet.",
  "bk.signerPh": "Bot or API wallet address 0x…",
  "bk.days": "days",
  "bk.addSigner": "Register",
  "bk.until": "Expires {d}",
  "bk.revoke": "Revoke",
  "bk.bandNewHint": "Your bot can only quote inside this price range, so a leaked key cannot be used to post absurd prices. It is pre-filled with 1/10 to 10 times the current price; you can narrow it.",
  "bk.needBand": "Please enter both a lower and an upper price for the band.",
  "bk.curPrice": "Current price: {p} {q}",
  "bk.curPriceNone": "No current price is available yet. Please check it yourself before filling in the band.",
  "bk.bandHint": "Bots and platform hosting can only quote inside this range, so a leaked key cannot be used to post absurd prices. Without it there is no price restriction. You can change it any time.",
  "bk.noBand": "This book has no price band, so quotes from your bot or platform hosting have no price restriction. We recommend setting and saving one below, in case a key is leaked.",
  "bk.botNewHint": "Enter the wallet address your bot uses to sign quotes (not the funding wallet). It is registered when the book is created, and can only sign quotes for this book. It cannot withdraw or touch other books.",
  "bk.botHint": "This key can only sign quotes and orders for this book. It cannot withdraw and cannot touch other books. Use it to get an API key:",
  "bk.toApi": "Get an API key",
  "bk.otherOp": "This book is delegated to {a}.",
  "bk.selfHint": "Sign quotes with the funding wallet itself (for your own programs).",
  "bk.advHint": "Rate limit, void open quotes",
  "bk.band": "Price band",
  "bk.low": "Low",
  "bk.high": "High",
  "bk.noLimit": "No limit",
  "bk.saveBand": "Save band",
  "bk.limit": "Rate limit (net outflow)",
  "bk.limitHint": "The most that can flow out, net, in each period. Round trips offset each other, so normal market making does not hit it; if a key leaks it caps the loss. Required before a delegated key can take orders with this book.",
  "bk.hours": "hours",
  "bk.saveLimit": "Save limit",
  "bk.clearLimit": "Remove limit",
  "bk.void": "Void open quotes",
  "bk.voidHint": "Every quote this book has signed up to now stops working. New quotes are valid after about 6 seconds.",
  "bk.voidBtn": "Void all",
  "bk.revokeHost": "Revoke platform hosting",
  "bk.unhostAsk": "Once stopped, the platform no longer quotes for this book. Your funds stay where they are. Stop now?",
  "bk.unopAsk": "Revoking voids every quote this book signed before, and the platform (or delegated maker) can no longer quote for it. Revoke now?",
  "bk.opRevoked": "Revoked. Earlier quotes for this book are void.",
  "bk.unsignAsk": "Once revoked, this key can no longer quote for this book, and the book's earlier quotes are voided too. Revoke now?",
  "bk.signerAdded": "Signing key registered.",
  "bk.signerRevoked": "Signing key revoked.",
  "bk.badSigner": "Enter a valid wallet address (0x followed by 40 characters).",
  "bk.signerSelf": "The funding wallet can sign quotes without registering.",
  "bk.badDays": "Enter a validity between 1 and 3650 days.",
  "bk.badAmount": "Enter a valid amount.",
  "bk.needAmount": "Enter how much to put in.",
  "bk.overWithdraw": "You cannot withdraw more than this book holds.",
  "bk.badBand": "The low price cannot be above the high price.",
  "bk.badWindow": "Enter a period between 1 minute and 30 days, in hours (for example 1 or 0.5).",
  "bk.invSaved": "Funds for this book saved.",
  "bk.deposited": "Deposited.",
  "bk.withdrawn": "Withdrawn to your wallet.",
  "bk.bandSaved": "Price band saved.",
  "bk.limitSaved": "Rate limit saved.",
  "bk.limitCleared": "Rate limit removed.",
  "bk.voided": "Earlier quotes for this book are void.",
  "bk.stApprove": "Please confirm the {sym} approval in your wallet…",
  "bk.stConfirm": "Please confirm in your wallet…",
  "bk.stCreate": "Please confirm the new book in your wallet…",
  "bk.stDeposit": "Please confirm the deposit in your wallet…",
  "bk.freeze": "Freeze all market making",
  "bk.unfreeze": "Unfreeze",
  "bk.freezeHint": "Use this if a key leaks or funds look wrong: every book of this wallet stops at once, including your own bots. Only you can unfreeze, and quotes signed before that become void.",
  "bk.frozenNow": "All market making for this wallet is frozen.",
  "bk.freezeAsk": "Freezing stops every book of this wallet at once, including your own bots. Freeze now?",
  "bk.frozenDone": "All market making frozen.",
  "bk.unfrozenDone": "Unfrozen. Earlier quotes are void; the quoting programs will post new ones.",
  "bk.newTitle": "New book",
  "bk.pair": "Pair",
  "bk.funding": "Where the funds stay",
  "bk.fundWallet": "In my wallet",
  "bk.fundDeposit": "In the contract",
  "bk.fundWalletTip": "Funds never leave your wallet; you only approve the exchange contract. If you move funds out, quotes beyond what is left will fail to fill.",
  "bk.fundDepositTip": "Funds are deposited into the exchange contract for this book only, so fills always succeed. Withdraw at any time.",
  "bk.amount": "Funds to put in",
  "bk.walletHas": "Wallet: {b} {sym}, {q} USDT",
"bk.idRace": "The book was created, but its number is not the one we expected. You may have created another book in a second tab at the same time. Please refresh and check the funds and quoting setup of each book.",
"bk.guardNoFunds": "This book has no funds yet, so no rate limit will be set this time. After you add funds, please set one under advanced settings, otherwise quotes signed by a signer key or by platform hosting cannot fill.",
"bk.guardNoRef": "We cannot get a reference price for this token right now, so no price band will be set this time. Please set one later under advanced settings.",
"bk.guardNote": "When you hand a book to platform hosting or add a signer key, default protection is set at the same time: at most half of the funds can flow out per hour, and prices must stay between 1/10 and 10 times the reference price. You can change this under advanced settings.",
"bk.noCeil": "This book has no rate limit yet, so quotes signed by a signer key or by platform hosting cannot fill. Please set one under advanced settings.",
"pc.srcCurveShort": "Inventory curve",
"pc.srcCexShort": "Exchange price",
"pc.srcPancakeShort": "PancakeSwap average",
"pc.srcCurveTip": "Best for new tokens. Starts at the opening price and only moves when this book actually trades: the price rises when people buy from you and falls when they sell to you. Other orders and tiny trades cannot move it.",
"pc.srcCexTip": "Follows Binance, OKX, Bybit and Gate and uses the middle value, so a spike on one exchange does not matter. If no price is available for more than a minute, your orders are pulled automatically.",
"pc.srcPancakeTip": "Follows the PancakeSwap pool's average price over the last 10 minutes, so a pump or dump inside one block cannot drag it. If no price is available for more than a minute, your orders are pulled automatically.",
"bk.report": "Market-making report",
"bk.rpDays": "{n}d",
"bk.dataTitle": "Market-making data",
"pc.tabApi": "③ API",
"pc.tabData": "④ Data",
"mk.bindTitle": "How this API key works",
"mk.bind1": "The key is tied to the wallet that signed to issue it. A key issued by the funding address can quote for every book under that address; you do not get one per book.",
"mk.bind2": "Each wallet address has one key. Creating a new one replaces the old key, which stops working immediately.",
"mk.bind3": "The key only lets your bot reach the quote interface, and only from the IPs you list. It cannot withdraw or move funds.",
"mk.bind4": "To keep your bot away from the funding wallet's private key: in Market making, create a book, choose My bot / API and enter the bot wallet address. Then connect the bot wallet and issue its own key on this page. That key can only quote for the books that registered it.",
"mk.bind5": "For a bot wallet's quotes to fill, the book must have a rate limit set. A price band is an optional safeguard that we recommend; see the status below.",
"mk.readyTitle": "Status of each book",
"mk.colSigner": "Signer",
"mk.selfSign": "Funding address",
"mk.yes": "Set",
"mk.no": "Not set",
"mk.readyHint": "Quotes from a bot or platform hosting only fill once a rate limit is set. The price band is optional; without it there is no price restriction.",
"bk.dataAvg": "Average across books",
"bk.rpPnlShort": "Gain",
"bk.rpPnl": "Gain vs just holding",
"bk.rpVolume": "Volume",
"bk.rpFills": "{n} fills",
"bk.rpUptime": "Uptime",
"bk.rpSpread": "Avg spread {v}%",
"bk.rpFees": "Fees",
"bk.rpHint": "Gain vs holding revalues every fill at today's price and compares it with simply keeping the tokens, after fees. Adding or withdrawing funds does not change it.",
"bk.rpFail": "The report is not available right now. Please try again later.",
"bk.multDown": "Your quote multiplier is back to 1x for now: about {p}% of the size shown in your recent filled quotes could not be filled with your real funds. Top up and contact us to restore {x}x.",
"bk.rbTitle": "Market-making rebate for {m}",
"bk.rbTier": "{n} reached: {p}% of maker fees back",
"bk.rbNone": "Not qualified yet",
"bk.rbUptime": "Uptime {v}% / need {g}%",
"bk.rbSpread": "Avg spread {v}% / at most {g}%",
"bk.rbDepth": "Avg depth {v} U / need {g} U",
"bk.rbNext": "Meet all three to reach {n} and get {p}% of this month's maker fees back. Counted at month end and paid the following month.",
"bk.rbTop": "You are at the top tier ({n}, {p}% back). Keep it up until month end.",
"bk.wbnbNew": "Market making uses WBNB. When you confirm, any shortfall is converted from BNB to WBNB automatically (one extra signature), and 0.003 BNB is kept for network fees.",
"bk.wbnbWallet": "This row uses the WBNB in your wallet. If the amount you set is more than your WBNB balance, the difference is converted from BNB automatically.",
"bk.wbnbDeposit": "Deposits are made in WBNB. If you do not have enough WBNB, the difference is converted from BNB automatically. Withdrawals arrive as WBNB, which you can convert back to BNB on the Account page.",
  "bk.openPrice": "Reference price",
  "bk.openPriceHint": "Platform hosting starts quoting around this price. You can switch to Binance or OKX prices later.",
  "bk.create": "Create",
  "bk.created": "New book created.",
  "bk.needPair": "Pick a pair first.",
  "bk.startMM": "Start market making",
  "pc.hs.not_hosted": "This book is no longer platform hosted",
});

const pub = createPublicClient({ transport: http(CONFIG.rpc), pollingInterval: 1000 });
let wallet = null;
let account = null;
let pairs = [];
let allPairs = [];
let curPair = null;
let side = 'buy';
let orderType = 'limit';
let book = { bids: [], asks: [] };
let myOrders = [];
let trades = [];
let decimalsBase = 18;
let decimalsQuote = 18;
let lastPrice = null;

let mmPair = null;

const $ = (id) => document.getElementById(id);

const fmt = (v, d = 4) => (v === null || v === undefined || Number.isNaN(v) ? '-' : Number(v).toFixed(d));

const fmtTiny = (v, d = 4) => { const n = Number(v); return n > 0 && n < 10 ** -d ? '<' + (10 ** -d).toFixed(d) : fmt(v, d); };

let chainClockSkew = 0, chainClockAt = 0;
async function syncChainClock() {
  try { const b = await pub.getBlock(); chainClockSkew = Number(b.timestamp) - Date.now() / 1000; chainClockAt = Date.now(); } catch {}
}
const chainNow = () => Date.now() / 1000 + chainClockSkew;

async function ensureChainClock() {
  if (Date.now() - chainClockAt > 60_000) await syncChainClock();
}

function fmtLocalTs(sec) {
  if (!(Number(sec) > 0)) return '';
  const d = new Date(Number(sec) * 1000);
  const p2 = (n) => String(n).padStart(2, '0');
  const off = -d.getTimezoneOffset();
  const tz = 'UTC' + (off >= 0 ? '+' : '-') + Math.floor(Math.abs(off) / 60) + (Math.abs(off) % 60 ? ':' + p2(Math.abs(off) % 60) : '');
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())} (${tz})`;
}

function unlockLeftText(unlockSec) {
  const left = Number(unlockSec) - chainNow();
  return left <= 0 ? t('pool.unlocked') : t('pool.leftMin').replace('{n}', String(Math.max(1, Math.ceil(left / 60))));
}

function fmtLocalTime(ts) {
  if (!ts) return '';
  try { return new Date(Number(ts)).toLocaleTimeString(lang === 'zh' ? 'zh-CN' : 'en-US', { hour12: false }); }
  catch { return ''; }
}
const short = (a) => (a ? a.slice(0, 6) + '…' + a.slice(-4) : '');

function toast(msg, type = 'info', ms = 3200) {
  const host = $('toastHost');
  if (!host || !msg) return;
  const el = document.createElement('div');
  el.className = 'toast ' + type;
  el.innerHTML = `<span class="tico"></span><span>${esc(msg)}</span>`;
  host.appendChild(el);
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 200); }, ms);
}

function bscscanTx(hash) {
  const base = CONFIG.chainId === 56 ? 'https://bscscan.com/tx/' : 'https://testnet.bscscan.com/tx/';
  return base + hash;
}

let lastTxBlock = 0n, lastTxAt = 0;

async function readFresh(params) {
  const pinned = lastTxBlock > 0n && Date.now() - lastTxAt < 30_000;
  for (let i = 0; ; i++) {
    try {
      if (!pinned) return await pub.readContract(params);
      const head = await pub.getBlockNumber();
      return await pub.readContract({ ...params, blockNumber: head > lastTxBlock ? head : lastTxBlock });
    } catch (e) {
      if (!pinned || i >= 5) throw e;
      await new Promise((r) => setTimeout(r, 800));
    }
  }
}

async function trackTx(hash, opts = {}) {
  const host = $('toastHost');
  let el = null;
  if (host) {
    el = document.createElement('div');
    el.className = 'toast info tx';
    el.innerHTML = `<span class="tico spin"></span><span class="txmsg">${esc(opts.pending || t('tx.pending'))}</span><a class="txlink" href="${esc(bscscanTx(hash))}" target="_blank" rel="noopener">${esc(short(hash))}</a>`;
    host.appendChild(el);
  }
  const finish = (cls, msg) => {
    if (!el) return;
    el.className = 'toast ' + cls + ' tx';
    const ic = el.querySelector('.tico'); if (ic) ic.className = 'tico';
    const m = el.querySelector('.txmsg'); if (m) m.textContent = msg;
    setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 200); }, 4000);
  };
  try {
    const rcpt = await pub.waitForTransactionReceipt({ hash });
    if (rcpt.status === 'success') { lastTxBlock = rcpt.blockNumber; lastTxAt = Date.now(); }
    if (rcpt.status === 'success') finish('ok', opts.success || t('tx.success'));
    else finish('bad', t('tx.failed'));
    return rcpt;
  } catch (e) {
    finish('bad', t('tx.failed'));
    throw e;
  }
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove();
      return true;
    } catch { return false; }
  }
}

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

function alignPrice(price, pair, dir) {
  const tickNum = BigInt(pair?.tickNum ?? '1');
  const tickDen = BigInt(pair?.tickDen ?? '100');
  const shift = Number(pair?.quoteDecimals ?? 18) - Number(pair?.baseDecimals ?? 18);
  const x = price * 10 ** shift * Number(tickDen) / Number(tickNum);
  const eps = Math.abs(x) * 1e-12 + 1e-9;
  const k = Math.max(1, dir === 'down' ? Math.floor(x + eps) : dir === 'up' ? Math.ceil(x - eps) : Math.round(x));
  return { num: tickNum * BigInt(k), den: tickDen, human: price, shift };
}

const sideCls = (v) => (v === 'buy' ? 'buy' : v === 'sell' ? 'sell' : '');

function inputToWei(raw, dec) {
  let v = String(raw ?? '').trim().replace(/,/g, '');
  if (!/^\d*\.?\d*$/.test(v) || v === '' || v === '.') throw Object.assign(new Error('bad amount'), { userMsg: t('order.badInput') });
  const [i, f = ''] = v.split('.');
  return parseUnits(`${i || '0'}.${(f + '').slice(0, dec) || '0'}`, dec);
}

function priceDp(pair = curPair) {
  const tn = Number(pair?.tickNum), td = Number(pair?.tickDen);
  if (!(tn > 0 && td > 0)) return 6;
  const shift = Number(pair?.quoteDecimals ?? 18) - Number(pair?.baseDecimals ?? 18);
  const tick = tn / td / 10 ** shift;
  return Math.max(0, Math.min(10, Math.ceil(-Math.log10(tick) - 1e-9)));
}

function priceTick(pair = curPair) {
  const tn = Number(pair?.tickNum), td = Number(pair?.tickDen);
  if (!(tn > 0 && td > 0)) return 0;
  return tn / td / 10 ** (Number(pair?.quoteDecimals ?? 18) - Number(pair?.baseDecimals ?? 18));
}

const fmtQty = (v) => { const n = Number(v) || 0; const d = n >= 1000 ? 1 : n >= 1 ? 2 : 4; if (n > 0 && n < 10 ** -d) return '<' + (10 ** -d).toFixed(d); return n.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }); };

const fmtCompact = (v) => { const n = Number(v) || 0; return n >= 1e9 ? (n / 1e9).toFixed(2) + 'B' : n >= 1e6 ? (n / 1e6).toFixed(2) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(1) + 'K' : n.toFixed(2); };
const fmtPx = (p) => (!(p > 0) ? '-' : p >= 1 ? fmt(p, 4) : poolPriceStr(p));

function chgView(pct) {
  if (pct === null || pct === undefined || !Number.isFinite(pct)) return { txt: '-', cls: '' };
  return { txt: `${pct > 0 ? '+' : ''}${pct.toFixed(2)}%`, cls: pct > 0 ? 'up' : pct < 0 ? 'down' : '' };
}

const isMobile = () => !!(window.matchMedia && window.matchMedia('(max-width:640px)').matches);

function navPair(pairId) { navTo((isMobile() ? '/token/' : '/trade/') + pairId); }

function getFavs() { try { return new Set(JSON.parse(localStorage.getItem('sordex.favs') || '[]').map(String)); } catch { return new Set(); } }
function toggleFav(pairId) {
  const f = getFavs(); const id = String(pairId);
  const on = !f.has(id); if (on) f.add(id); else f.delete(id);
  try { localStorage.setItem('sordex.favs', JSON.stringify([...f])); } catch {}
  toast(t(on ? 'mkt.favAdd' : 'mkt.favDel'), 'ok', 1400);
  return on;
}
const STAR = '<svg class="star-ic" viewBox="0 0 24 24"><path d="m12 3.6 2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.2-4.1 5.8-.8z"/></svg>';

function openModal(title, html) {
  $('modalTitle').textContent = title; $('modalBody').innerHTML = html;
  $('modal').hidden = false; $('modalScrim').hidden = false;
}
function closeModal() { if ($('modal')) $('modal').hidden = true; if ($('modalScrim')) $('modalScrim').hidden = true; }
const pairById = (pid) => (pairs || []).find((p) => String(p.pairId) === String(pid));
const pairSym = (pid) => { const p = pairById(pid); return p ? `${p.baseSymbol || '?'}/${p.quoteSymbol || 'USDT'}` : `#${pid}`; };
const fmtTime = (ms) => { if (!ms) return '-'; const d = new Date(ms); const p = (n) => String(n).padStart(2, '0'); return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`; };

function readPct(x) {
  return Number(x) / 100;
}

function syncDrawerWallet() {
  const conn = null, btn = $('dwConnect'), out = $('dwDisconnect');
  if (account) {
    if (conn) conn.hidden = false;
    if (btn) btn.hidden = true;
    if (out) out.hidden = false;
    if ($('dwAddr')) $('dwAddr').textContent = short(account);
    if ($('dwNet')) $('dwNet').textContent = CONFIG.chainId === 56 ? 'BNB Chain' : `Chain ${CONFIG.chainId}`;
  } else {
    if (conn) conn.hidden = true;
    if (btn) btn.hidden = false;
    if (out) out.hidden = true;
  }
}

async function refreshWalletMenu() {
  syncDrawerWallet();
  syncStatusBar();
  const menu = $('walletMenu');
  if (!menu) return;
  if (!account) { menu.hidden = true; return; }
  if ($('wmAddr')) $('wmAddr').textContent = short(account);
  const netLabel = CONFIG.chainId === 56 ? 'BNB Chain' : `Chain ${CONFIG.chainId}`;
  if ($('wmNet')) $('wmNet').textContent = netLabel;
  if ($('dwNet')) $('dwNet').textContent = netLabel;
  if (curPair) {
    try {
      let [bq, bb] = await Promise.all([
        pub.readContract({ address: curPair.quote, abi: erc20Abi, functionName: 'balanceOf', args: [account] }),
        pub.readContract({ address: curPair.base, abi: erc20Abi, functionName: 'balanceOf', args: [account] }),
      ]);
      const q = fmt(Number(bq) / 10 ** decimalsQuote, 2);
      bb = await withSpare(curPair.base, bb);
      const b = `${fmt(Number(bb) / 10 ** decimalsBase, 4)} ${curPair.baseSymbol || ''}`;
      if ($('wmQuote')) $('wmQuote').textContent = q;
      if ($('wmBase')) $('wmBase').textContent = b;
      if ($('dwQuote')) $('dwQuote').textContent = q;
      if ($('dwBase')) $('dwBase').textContent = fmt(Number(bb) / 10 ** decimalsBase, 4);
      for (const id of ['dwBaseK', 'wmBaseK']) if ($(id)) $(id).textContent = `${t('wallet.availPrefix')} ${curPair.baseSymbol || ''}`;
      if ($('sbQuote')) $('sbQuote').textContent = q;
      if ($('sbBase')) $('sbBase').textContent = fmt(Number(bb) / 10 ** decimalsBase, 4);
    } catch {}
  }
}

function syncStatusBar() {
  const on = !!account;
  if ($('sbAddrWrap')) $('sbAddrWrap').hidden = !on;
  if ($('sbDisconnect')) $('sbDisconnect').hidden = !on;
  if (!on) { if ($('sbQuote')) $('sbQuote').textContent = '-'; if ($('sbBase')) $('sbBase').textContent = '-'; }
  if ($('sbBaseK')) $('sbBaseK').textContent = curPair?.baseSymbol ? `${t('wallet.availPrefix')} ${curPair.baseSymbol}` : t('wallet.base');
  if ($('sbNet')) $('sbNet').textContent = CONFIG.chainId === 56 ? 'BNB Chain' : `Chain ${CONFIG.chainId}`;
  renderStatus();
}

function bscscanAddr(a) {
  return (CONFIG.chainId === 56 ? 'https://bscscan.com/address/' : 'https://testnet.bscscan.com/address/') + a;
}
async function initAccount() {
  const on = !!account;
  if ($('acctGuest')) $('acctGuest').hidden = on;
  if ($('acctMain')) $('acctMain').hidden = !on;
  if ($('acctDisconnect')) $('acctDisconnect').hidden = !on;
  syncColorSeg();
  if (!on) return;
  if ($('acctAddr')) $('acctAddr').textContent = short(account);
  if ($('acctNet')) $('acctNet').textContent = CONFIG.chainId === 56 ? 'BNB Chain' : `Chain ${CONFIG.chainId}`;
  if ($('acctScan')) $('acctScan').href = bscscanAddr(account);

  if (!_marketCache) await fetchMarketData().catch(() => {});
  await refreshOrders().catch(() => {});
  setAcctTab(acctTab);
  loadAcctAssets();
  loadPnl();
}

let acctTab = 'assets';
let acctVault = [];
function setAcctTab(tab) {
  acctTab = tab;
  for (const b of document.querySelectorAll('#acctTabs button')) b.classList.toggle('on', b.dataset.atab === tab);
  for (const pnl of document.querySelectorAll('.acct-pane')) pnl.hidden = pnl.dataset.apane !== tab;
  if (tab === 'orders') renderAcctOrders();
  else if (tab === 'trades') loadAcctTrades();
  else if (tab === 'liq') renderAcctLiq();
}
const midOf = (pid) => { const m = (_marketCache || []).find((r) => String(r.pairId) === String(pid)); return m ? m.price : 0; };

function visiblePairs(list, keepId) {
  const shown = (list || []).filter((p) => p.hidden !== true || String(p.pairId) === String(keepId ?? ''));
  return shown.length ? shown : (list || []);
}

async function loadAcctAssets() {
  const el = $('acctAssets'); if (!el || !account) return;
  el.innerHTML = `<p class="empty">${esc(t('acct.loading'))}</p>`;
  const list = (pairs || []).filter((p) => p.listingComplete !== false);
  const qDec = await usdtDecimals();
  const rd = (address, abi, functionName, args) => pub.readContract({ address, abi, functionName, args }).catch(() => 0n);
  const [bnbW, usdtW, ...per] = await Promise.all([
    pub.getBalance({ address: account }).catch(() => 0n),
    rd(CONFIG.quoteToken, erc20Abi, 'balanceOf', [account]),
    ...list.map(async (p) => {
      const pid = BigInt(p.pairId);
      const [w, vb, vq, pb, pq] = await Promise.all([
        rd(p.base, erc20Abi, 'balanceOf', [account]),
        CONFIG.vault ? rd(CONFIG.vault, vaultAbi, 'availableOf', [account, pid, p.base]) : Promise.resolve(0n),
        CONFIG.vault ? rd(CONFIG.vault, vaultAbi, 'availableOf', [account, pid, CONFIG.quoteToken]) : Promise.resolve(0n),
        Promise.resolve(0n), Promise.resolve(0n),
      ]);
      const bd = Number(p.baseDecimals ?? 18);
      return { p, bd, wallet: Number(isWbnb(p.base) ? w + bnbW : w) / 10 ** bd, vb: Number(vb) / 10 ** bd, vq: Number(vq) / 10 ** qDec, pb: Number(pb) / 10 ** bd, pq: Number(pq) / 10 ** qDec };
    }),
  ]);

  const books = [];
  if (CONFIG.settler) try {
    const n = Math.min(50, Number(await pub.readContract({ address: CONFIG.settler, abi: guardBookAbi, functionName: 'bookCount', args: [account] })));
    for (let i = 1; i <= n; i += 10) {
      const ids = Array.from({ length: Math.min(10, n - i + 1) }, (_, k) => i + k);
      const got = await Promise.all(ids.map((id) => pub.readContract({ address: CONFIG.settler, abi: acctBookAbi, functionName: 'getBook', args: [account, id] }).then((b) => ({ id, b })).catch(() => null)));
      for (const x of got) if (x && BigInt(x.b.pairId) > 0n && (x.b.invBase > 0n || x.b.invQuote > 0n)) books.push(x);
    }
  } catch {}
  const bookDep = new Map();
  let usdtBook = 0;
  const open = myOrders.filter((o) => o.status === 'open');
  const lockOf = (pid, side) => open.filter((o) => String(o.pairId) === String(pid) && o.side === side);

  const rows = [];
  let usdtLock = 0, usdtVault = 0;
  acctVault = [];
  for (const { id, b } of books) {

    const pid = String(b.pairId), p = pairById(pid) || (allPairs || []).find((x) => String(x.pairId) === pid);
    if (!p) continue;
    const bd = Number(p.baseDecimals ?? 18);
    const base = Number(b.invBase) / 10 ** bd, quote = Number(b.invQuote) / 10 ** qDec;
    const dep = Number(b.funding) === 0;
    if (dep) { bookDep.set(pid, (bookDep.get(pid) ?? 0) + base); usdtBook += quote; }
    acctVault.push({ pairId: pid, sym: pairById(pid) ? pairSym(pid) : `${p.baseSymbol || '?'}/${p.quoteSymbol || 'USDT'}`, base, quote, pb: 0, pq: 0, bs: p.baseSymbol || '', kind: dep ? 'deposit' : 'wallet', book: id });
  }
  for (const x of per) {
    const pid = x.p.pairId, price = midOf(pid);
    const lockB = lockOf(pid, 'sell').reduce((a, o) => a + Number(o.remainingBaseQty) / 10 ** x.bd, 0);
    usdtLock += lockOf(pid, 'buy').reduce((a, o) => a + (Number(o.remainingBaseQty) / 10 ** x.bd) * o.price * (1 + (x.p.takerFeeBps ?? 30) / 10000), 0);
    usdtVault += x.vq + x.pq;
    const inBook = bookDep.get(String(pid)) ?? 0;
    const tot = x.wallet + lockB + x.vb + x.pb + inBook;
    if (x.vb + x.vq + x.pb + x.pq > 0) acctVault.push({ pairId: pid, sym: pairSym(pid), base: x.vb, quote: x.vq, pb: x.pb, pq: x.pq, bs: x.p.baseSymbol || '' });
    if (tot > 0) rows.push({ sym: x.p.baseSymbol || '?', pid, wallet: x.wallet, lock: lockB, vault: x.vb + x.pb, book: inBook, tot, value: tot * price, dp: 4, logo: { baseSym: x.p.baseSymbol, logo: (_marketCache || []).find((r) => String(r.pairId) === String(pid))?.logo } });
  }
  const uw = Number(usdtW) / 10 ** qDec;
  const ut = uw + usdtLock + usdtVault + usdtBook;
  rows.unshift({ sym: 'USDT', pid: null, wallet: uw, lock: usdtLock, vault: usdtVault, book: usdtBook, tot: ut, value: ut, dp: 2, logo: { baseSym: 'U' } });

  if (!list.some((p) => isWbnb(p.base))) {
    const bw = Number(bnbW) / 1e18, bp = 0;
    rows.splice(1, 0, { sym: 'BNB', pid: null, wallet: bw, lock: 0, vault: 0, tot: bw, value: bw * bp, noVal: !(bp > 0), dp: 4, logo: { baseSym: 'B' } });
  }
  const total = rows.reduce((a, r) => a + r.value, 0);
  if ($('acctValue')) $('acctValue').textContent = fmt(total, 2);
  el.innerHTML = rows.map((r) => `<div class="as-row">
    <div class="as-id">${logoHtml(r.logo)}<div><b>${esc(r.sym)}</b><span>${r.noVal ? '' : `≈ ${fmt(r.value, 2)} USDT`}</span></div><b class="as-tot">${fmt(r.tot, r.dp)}</b></div>
    <div class="as-break"><span><i>${esc(t('pa.wallet'))}</i>${fmt(r.wallet, r.dp)}</span><span><i>${esc(t('pa.locked'))}</i>${fmt(r.lock, r.dp)}</span>${r.vault > 0 ? `<span><i>${esc(t('pa.vault'))}</i>${fmt(r.vault, r.dp)}</span>` : ''}${r.book > 0 ? `<span><i>${esc(t('pa.book'))}</i>${fmt(r.book, r.dp)}</span>` : ''}</div>
    ${r.sym === 'BNB' && WBNB_ADDR ? `<div class="as-act"><a href="#" data-unwrap="1">${esc(t('wrap.unwrap'))}</a></div>` : ''}
    ${r.pid ? `<div class="as-act"><a href="/trade/${esc(pairSlug(r.pid))}" data-route>${esc(t('acct.trade'))}</a><a href="/swap" data-route>${esc(t('nav.swap'))}</a><a href="/pool" data-route>${esc(t('home.qkPool'))}</a></div>` : ''}
  </div>`).join('');
  bindRoutes(el);
  el.querySelectorAll('[data-unwrap]').forEach((a) => a.addEventListener('click', async (e) => {
    e.preventDefault(); const old = a.textContent; a.textContent = t('wrap.unwrapping');
    try { await unwrapAllWbnb(); await loadAcctAssets(); } catch (err) { a.textContent = old; alert(txErrMsg(err, t('wrap.unwrapFail'))); }
  }));
  if (acctTab === 'liq') renderAcctLiq();
}

function renderAcctOrders() {
  const el = $('acctOrders'); if (!el) return;
  const open = myOrders.filter((o) => o.status === 'open').sort((a, b) => (b.ts || 0) - (a.ts || 0));
  el.innerHTML = open.length
    ? (isMobile() ? `<div class="t-ocards">${open.map(orderCardHtml).join('')}</div>` : `<table class="t-otable"><tbody>${open.map(orderRowHtml).join('')}</tbody></table>`)
    : `<p class="empty">${esc(t('acct.noOrders'))}</p>`;
  bindOrderActions(el);
}

async function loadAcctTrades() {
  const el = $('acctTrades'); if (!el || !account) return;
  el.innerHTML = `<p class="empty">${esc(t('acct.loading'))}</p>`;
  try {
    const j = await fetch(api(`/my-trades?addr=${account}&limit=100`)).then((r) => r.json());
    const a = j.trades || [];
    el.innerHTML = a.length ? a.map((x) => {
      const p = pairById(x.pairId);
      const role = x.role === 'mm' ? t('acct.roleMm') : x.role === 'maker' ? t('acct.roleMaker') : t('acct.roleTaker');
      return `<div class="mt-row">
        <div class="mt-l"><b>${esc(pairSym(x.pairId))}</b> <span class="side-tag ${sideCls(x.side)}">${x.side === 'buy' ? t('order.buy') : t('order.sell')}</span> <span class="role-tag">${esc(role)}</span>
          <span class="mt-t">${esc(fmtTime(x.ts))}</span></div>
        <div class="mt-r"><span>${fmt(x.price, p ? priceDp(p) : 6)}</span><span>${fmtTiny(x.qty, 4)} ${esc(p?.baseSymbol || '')}</span><span>${fmtTiny(x.cost, 2)} USDT${x.fee ? ` · ${esc(t('order.fee'))} ${fmtTiny(x.fee, 4)}` : ''}</span>
          <a href="${esc(bscscanTx(x.txHash))}" target="_blank" rel="noopener">${esc(short(x.txHash))}</a></div>
      </div>`;
    }).join('') : `<p class="empty">${esc(t('acct.noTrades'))}</p>`;
  } catch { el.innerHTML = `<p class="empty">${esc(t('acct.noTrades'))}</p>`; }
}

function renderAcctLiq() {
  const el = $('acctLiq'); if (!el) return;
  el.innerHTML = acctVault.length ? acctVault.map((v) => `<div class="as-row">
    <div class="as-id"><div><b>${esc(v.sym)}</b><span>≈ ${fmt(v.base * midOf(v.pairId) + v.quote + v.pb * midOf(v.pairId) + v.pq, 2)} USDT</span></div></div>
    <div class="as-break"><span><i>${esc(v.kind ? `${t('acct.bookN').replace('{n}', v.book)} · ${t(v.kind === 'deposit' ? 'acct.bookDeposit' : 'acct.bookWallet')}` : t('acct.vaultAvail'))}</i>${fmt(v.base, 4)} ${esc(v.bs)} · ${fmt(v.quote, 2)} USDT</span>
      ${v.pb + v.pq > 0 ? `<span><i>${esc(t('acct.vaultPending'))}</i>${fmt(v.pb, 4)} ${esc(v.bs)} · ${fmt(v.pq, 2)} USDT</span>` : ''}</div>
    <div class="as-act"><a href="/pool/fund" data-route>${esc(t('acct.manage'))}</a><a href="/trade/${esc(pairSlug(v.pairId))}" data-route>${esc(t('acct.trade'))}</a></div>
  </div>`).join('') : `<p class="empty">${esc(t('acct.noLiq'))} <a href="/pool" data-route>${esc(t('home.qkPool'))}</a></p>`;
  bindRoutes(el);
}

function bindRoutes(root) {
  for (const a of root.querySelectorAll('a[data-route]')) a.onclick = (e) => { e.preventDefault(); navTo(a.getAttribute('href')); };
}

let pnlData = null, pnlSeriesKey = 'total', pnlRange = 30;
async function loadPnl() {
  if (!account) return;
  try {
    pnlData = await fetch(api(`/my-pnl?addr=${account}`)).then((r) => r.json());
  } catch { pnlData = { points: [] }; }
  renderPnl();
}
function renderPnl() {
  const pts = pnlData?.points || [];
  const last = pts[pts.length - 1];
  const setV = (id, v) => { const el = $(id); if (!el) return; if (v == null) { el.textContent = '-'; el.className = 'v'; return; }
    el.textContent = `${v > 0 ? '+' : ''}${fmt(v, 2)}`; el.className = 'v ' + (v > 0 ? 'up' : v < 0 ? 'down' : ''); };

  const day0 = Math.floor(Date.now() / 86_400_000) * 86_400_000;
  const prev = pts.filter((p) => p.t <= day0).pop();
  setV('acctTotal', last ? last.total : null);
  setV('acctToday', last ? last.total - (prev ? prev.total : 0) : null);
  drawPnl();
  const note = document.querySelector('.pnl-note');
  if (note) note.textContent = pnlData && pnlData.synced === false ? t('acct.pnlSyncing') : t('acct.pnlNote');
}
function drawPnl(hoverX) {
  const c = $('pnlChart'); if (!c) return;
  const dpr = window.devicePixelRatio || 1, w = c.clientWidth || 600, h = 180;
  c.width = w * dpr; c.height = h * dpr; c.style.height = h + 'px';
  const ctx = c.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
  let pts = (pnlData?.points || []).slice();
  if (pnlRange > 0) { const from = Date.now() - pnlRange * 86_400_000; const before = pts.filter((p) => p.t < from).pop(); pts = pts.filter((p) => p.t >= from); if (before) pts.unshift({ ...before, t: from }); }
  const tip = $('pnlTip');
  if (pts.length < 2) {
    ctx.fillStyle = cv('--c-t3', '#6e7889'); ctx.font = '12.5px sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(t('acct.pnlEmpty'), w / 2, h / 2); ctx.textAlign = 'left'; if (tip) tip.hidden = true; return;
  }
  const k = pnlSeriesKey;
  const vals = pts.map((p) => p[k]);
  let lo = Math.min(0, ...vals), hi = Math.max(0, ...vals); if (hi - lo < 1e-9) { hi += 1; lo -= 1; }
  const padT = 14, padB = 22, padL = 6, padR = 56;
  const t0 = pts[0].t, t1 = pts[pts.length - 1].t;
  const X = (tt) => padL + ((tt - t0) / (t1 - t0 || 1)) * (w - padL - padR);
  const Y = (v) => padT + (1 - (v - lo) / (hi - lo)) * (h - padT - padB);
  const css = getComputedStyle(document.body);
  const up = vals[vals.length - 1] >= 0;
  const col = (up ? css.getPropertyValue('--buy') : css.getPropertyValue('--sell')).trim() || '#0cc595';

  ctx.strokeStyle = cv('--c-b1', '#1c232f'); ctx.lineWidth = 1;
  for (let i = 0; i <= 3; i++) { const yy = padT + (i / 3) * (h - padT - padB); ctx.beginPath(); ctx.moveTo(padL, yy); ctx.lineTo(w - padR, yy); ctx.stroke(); }
  ctx.setLineDash([3, 3]); ctx.strokeStyle = cv('--c-b2', '#2a3342'); ctx.beginPath(); ctx.moveTo(padL, Y(0)); ctx.lineTo(w - padR, Y(0)); ctx.stroke(); ctx.setLineDash([]);

  const g = ctx.createLinearGradient(0, padT, 0, h - padB); g.addColorStop(0, col + '40'); g.addColorStop(1, col + '00');
  ctx.beginPath(); ctx.moveTo(X(pts[0].t), Y(0));
  for (const p of pts) ctx.lineTo(X(p.t), Y(p[k]));
  ctx.lineTo(X(t1), Y(0)); ctx.closePath(); ctx.fillStyle = g; ctx.fill();
  ctx.beginPath(); pts.forEach((p, i) => (i ? ctx.lineTo(X(p.t), Y(p[k])) : ctx.moveTo(X(p.t), Y(p[k])))); ctx.strokeStyle = col; ctx.lineWidth = 2; ctx.stroke();

  ctx.fillStyle = cv('--c-t3', '#6e7889'); ctx.font = '10.5px "Roboto Mono",monospace';
  ctx.fillText(fmt(hi, 2), w - padR + 6, padT + 4); ctx.fillText(fmt(lo, 2), w - padR + 6, h - padB);
  const dd = (ms) => { const d = new Date(ms); return `${d.getMonth() + 1}/${d.getDate()}`; };
  ctx.fillText(dd(t0), padL, h - 6); ctx.textAlign = 'right'; ctx.fillText(dd(t1), w - padR, h - 6); ctx.textAlign = 'left';

  if (hoverX != null && tip) {
    let best = pts[0]; for (const p of pts) if (Math.abs(X(p.t) - hoverX) < Math.abs(X(best.t) - hoverX)) best = p;
    const xx = X(best.t);
    ctx.strokeStyle = cv('--c-t2', '#a3acbb'); ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(xx, padT); ctx.lineTo(xx, h - padB); ctx.stroke();
    ctx.fillStyle = col; ctx.beginPath(); ctx.arc(xx, Y(best[k]), 3.5, 0, Math.PI * 2); ctx.fill();
    const d = new Date(best.t);
    tip.innerHTML = `<span>${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}</span>
      <b>${best.total > 0 ? '+' : ''}${fmt(best.total, 2)}</b><i>${esc(t('acct.sTrading'))} ${fmt(best.trading, 2)} · ${esc(t('acct.sMm'))} ${fmt(best.mm, 2)}</i>`;
    tip.hidden = false; tip.style.left = Math.min(Math.max(xx - 70, 0), w - 150) + 'px';
  } else if (tip) tip.hidden = true;
}

function getColors() { try { return localStorage.getItem('sordex.colors') === 'red-up' ? 'red-up' : 'green-up'; } catch { return 'green-up'; } }
function applyColors() { document.body.classList.toggle('red-up', getColors() === 'red-up'); syncColorSeg(); }

function getTheme() { try { return localStorage.getItem('sordex.theme') === 'light' ? 'light' : 'dark'; } catch { return 'dark'; } }
function applyTheme() {
  const light = getTheme() === 'light';
  document.documentElement.classList.toggle('light', light);
  const m = document.querySelector('meta[name=theme-color]'); if (m) m.content = light ? '#ffffff' : '#07090d';

  for (const im of document.querySelectorAll('.brand img')) im.src = light ? '/logo-dark.png?v=1' : '/logo.png?v=1';
  for (const b of document.querySelectorAll('#themeSeg button')) b.classList.toggle('on', b.dataset.theme === getTheme());
}
function setTheme(v) {
  try { localStorage.setItem('sordex.theme', v); } catch {}
  applyTheme();
  try { if (view === 'token') drawChart('tkChart', 'tkLegend'); else drawChart(); } catch {}
  try { if (view === 'account') drawPnl(); } catch {}
  try { renderBook(); } catch {}
  try { lwApplyTheme(); } catch {}
}

function cv(name, fb) { return getComputedStyle(document.body).getPropertyValue(name).trim() || fb; }
function syncColorSeg() { for (const b of document.querySelectorAll('#colorSeg button')) b.classList.toggle('on', b.dataset.colors === getColors()); }

let EP = null;
const eip6963 = [];
window.addEventListener('eip6963:announceProvider', (e) => {
  if (e.detail && e.detail.info && !eip6963.find((w) => w.info.uuid === e.detail.info.uuid)) eip6963.push(e.detail);
});
try { window.dispatchEvent(new Event('eip6963:requestProvider')); } catch {}
const prov = () => EP || window.ethereum || null;
const WALLET_KEY = 'sordex.wallet';
const saveWalletId = (id) => { try { localStorage.setItem(WALLET_KEY, id || ''); } catch {} };
const savedWalletId = () => { try { return localStorage.getItem(WALLET_KEY) || ''; } catch { return ''; } };

const WALLET_LIST = [
  { id: 'metamask', name: 'MetaMask', site: 'https://metamask.io/download/', rdns: 'io.metamask', flag: (p) => p && p.isMetaMask && !p.isBraveWallet },
  { id: 'okx', name: 'OKX Wallet', site: 'https://www.okx.com/web3', rdns: 'com.okex.wallet', flag: (p) => p && (p.isOkxWallet || p.isOKExWallet), win: () => window.okxwallet },
  { id: 'bitget', name: 'Bitget Wallet', site: 'https://web3.bitget.com/', rdns: 'com.bitget.web3', flag: (p) => p && (p.isBitKeep || p.isBitget), win: () => window.bitkeep && window.bitkeep.ethereum },
  { id: 'binance', name: 'Binance Wallet', site: 'https://www.binance.com/en/web3wallet', rdns: 'com.binance.wallet', flag: (p) => p && p.isBinance, win: () => window.BinanceChain },
  { id: 'tokenpocket', name: 'TokenPocket', site: 'https://www.tokenpocket.pro/', rdns: 'pro.tokenpocket', flag: (p) => p && p.isTokenPocket, win: () => window.tokenpocket && window.tokenpocket.ethereum },
  { id: 'trust', name: 'Trust Wallet', site: 'https://trustwallet.com/download', rdns: 'com.trustwallet.app', flag: (p) => p && p.isTrust, win: () => window.trustwallet },
];
const normName = (x) => String(x || '').toLowerCase().replace(/\s/g, '');

function findWalletProvider(w) {
  const hit = eip6963.find((x) => x.info.rdns === w.rdns || normName(x.info.name).includes(w.id));
  if (hit) return hit.provider;
  const e = window.ethereum;
  if (e && w.flag) {
    try { if (w.flag(e)) return e; } catch {}
    if (Array.isArray(e.providers)) { const m = e.providers.find((p) => { try { return w.flag(p); } catch { return false; } }); if (m) return m; }
  }
  try { const x = w.win && w.win(); if (x) return x; } catch {}
  return null;
}

async function requestAccountsCompat(p) {

  let stop = false;
  const polled = (async () => {
    while (!stop) {
      await new Promise((r) => setTimeout(r, 1000));
      if (stop) return null;
      try { const a = await p.request({ method: 'eth_accounts' }); if (a && a.length) return a; } catch {}
    }
    return null;
  })();
  try {
    const a = await Promise.race([
      p.request({ method: 'eth_requestAccounts' }),
      polled.then((x) => x || new Promise(() => {})),
    ]);
    if (a && a.length) return a;
  }
  catch (e) { if (e && e.code === 4001) throw e; }
  finally { stop = true; }
  if (typeof p.enable === 'function') { try { const a = await p.enable(); if (a && a.length) return a; } catch (e) { if (e && e.code === 4001) throw e; } }
  return (await p.request({ method: 'eth_accounts' })) || [];
}

let _wc = null;
async function getWalletConnect(fresh) {
  const pid = window.__SORDEX__ && window.__SORDEX__.wcProjectId;
  if (!pid) throw Object.assign(new Error('no wc project'), { sxCode: 'wc_off' });
  const mod = window['@walletconnect/ethereum-provider'] || {};
  const EthereumProvider = mod.EthereumProvider || mod.default;
  if (!EthereumProvider) throw Object.assign(new Error('wc lib missing'), { sxCode: 'wc_lib' });
  if (_wc && !fresh) return _wc;
  _wc = await EthereumProvider.init({
    projectId: pid,
    chains: [CONFIG.chainId], optionalChains: [CONFIG.chainId],
    showQrModal: true, qrModalOptions: { themeMode: document.documentElement.dataset.theme === 'light' ? 'light' : 'dark' },
    metadata: { name: 'SorDex', description: 'SorDex', url: location.origin, icons: [location.origin + '/logo.png'] },
    methods: ['eth_sendTransaction', 'personal_sign', 'eth_signTypedData_v4', 'wallet_switchEthereumChain', 'wallet_addEthereumChain'],
    events: ['chainChanged', 'accountsChanged'],
  });
  return _wc;
}

function openWalletPicker() {
  const rows = [];
  const seen = new Set();
  for (const w of WALLET_LIST) {
    const got = findWalletProvider(w);
    seen.add(w.rdns);
    rows.push(`<button class="wpick-row" data-wid="${w.id}"><img src="/wallets/${w.id}.png" alt="" onerror="this.style.visibility='hidden'"><span class="wpick-name">${esc(w.name)}</span>${got ? `<span class="wpick-tag on">${esc(t('wallet.detected'))}</span>` : `<span class="wpick-tag">${esc(t('wallet.getIt'))}</span>`}</button>`);
  }
  for (const x of eip6963) {
    if (seen.has(x.info.rdns)) continue;
    if (WALLET_LIST.some((w) => normName(x.info.name).includes(w.id))) continue;
    rows.push(`<button class="wpick-row" data-uuid="${esc(x.info.uuid)}"><img src="${esc(x.info.icon || '')}" alt=""><span class="wpick-name">${esc(x.info.name)}</span><span class="wpick-tag on">${esc(t('wallet.detected'))}</span></button>`);
  }
  if (window.ethereum && !eip6963.some((x) => x.provider === window.ethereum)) {
    rows.push(`<button class="wpick-row" data-wid="__injected"><span class="wpick-ic">W</span><span class="wpick-name">${esc(t('wallet.injected'))}</span><span class="wpick-tag on">${esc(t('wallet.detected'))}</span></button>`);
  }
  if (window.__SORDEX__ && window.__SORDEX__.wcProjectId) {
    rows.push(`<button class="wpick-row" data-wid="__wc"><span class="wpick-ic">WC</span><span class="wpick-name">WalletConnect</span><span class="wpick-tag">${esc(t('wallet.scanQr'))}</span></button>`);
  }
  openModal(t('wallet.pickTitle'), `<div class="wpick">${rows.join('')}<div class="wpick-hint">${esc(t('wallet.pickHint'))}</div></div>`);
  for (const b of document.querySelectorAll('#modalBody .wpick-row')) {
    b.onclick = () => { closeModal(); pickWallet(b.dataset.wid, b.dataset.uuid); };
  }
}

async function pickWallet(wid, uuid) {
  try {
    if (wid === '__wc') return await connectWithWalletConnect();
    let p = null, id = wid;
    if (uuid) { const x = eip6963.find((y) => y.info.uuid === uuid); p = x && x.provider; id = 'eip6963:' + uuid; }
    else if (wid === '__injected') p = window.ethereum;
    else { const w = WALLET_LIST.find((y) => y.id === wid); p = w && findWalletProvider(w); }
    if (!p) {

      const w = WALLET_LIST.find((y) => y.id === wid);
      if (w && w.site) { window.open(w.site, '_blank', 'noopener'); toast(t('wallet.openingSite').replace('{n}', w.name), 'info', 3000); return; }
      setErr(t('err.walletMissing')); toast(t('err.walletMissing'), 'warn'); return;
    }
    await connectWith(p, id);
  } catch (e) { reportConnectError(e); }
}

function reportConnectError(e) {
  console.error('[wallet]', e);
  const m = String((e && (e.message || e)) || '').toLowerCase();
  if (e && (e.code === 4001 || /reject|denied|cancel|closed|user/.test(m))) { setErr(t('err.walletRejected')); return; }
  if (e && e.sxCode === 'wc_lib') { setErr(t('err.wcLib')); return; }
  if (/timeout|timed out|network|fetch|relay|websocket/.test(m)) { setErr(t('err.wcTimeout')); return; }
  setErr(t('err.connectFail'));
}

async function connectWithWalletConnect() {
  toast(t('wallet.wcOpening'), 'info', 2000);
  let wc = null;
  try {
    wc = await getWalletConnect(false);

    const pairing = wc.session ? wc.enable() : wc.connect();
    await Promise.race([pairing, new Promise((_, rej) => setTimeout(() => rej(new Error('wc timeout')), 45000))]);
    await connectWith(wc, 'walletconnect');
  } catch (e) {
    try { wc && wc.disconnect && await wc.disconnect(); } catch {}
    _wc = null;
    reportConnectError(e);
  }
}

let _connecting = false;
let _lastChainId = null;

function connectWallet() {
  if (_connecting) return;
  openWalletPicker();
}

async function connectWith(p, id) {
  p = p || prov();
  if (!p) { setErr(t('err.noWallet')); return; }
  if (_connecting) return;
  _connecting = true;
  try {
    if (EP && EP !== p && typeof EP.disconnect === 'function' && EP === _wc) { try { await EP.disconnect(); } catch {} }
    wallet = createWalletClient({ chain: CHAIN, transport: custom(p) });
    bindWalletEvents(p);
    const accts = await requestAccountsCompat(p);
    if (!accts || !accts.length) throw new Error('no account');
    account = accts[0];
    EP = p;
    if (id) saveWalletId(id);
    setErr('');

    if ($('connectTxt')) $('connectTxt').textContent = short(account);
    $('connect').classList.add('on');
    $('acctText').textContent = short(account);
    syncStatusBar();
    refreshWalletMenu();

    let curChain = null;
    try { curChain = await Promise.race([wallet.getChainId(), new Promise((_, rej) => setTimeout(() => rej(new Error('chainId timeout')), 5000))]); } catch {}
    if (curChain != null && Number(curChain) !== Number(CONFIG.chainId)) {

      wallet.switchChain({ id: CONFIG.chainId }).catch(() => setErr(t('err.wrongNet')));
    }
    _lastChainId = curChain == null ? null : Number(curChain);
    try { if (view === 'account') await initAccount(); } catch {}
    await refreshBalances();
    await refreshOrders();

    await refreshReferral();
    try { if (view === 'pool') await initPool(pcTab); } catch {}
    try { if (view === 'mm') await initMM(); } catch {}
    try { if (view === 'swap') await refreshSwapBal(); } catch {}
    try { if (view === 'info' && _infoPair) await renderInfoPage(_infoPair.pairId); } catch {}
    try { if (view === 'token' && curPair) await renderTokenAbout(curPair.pairId); } catch {}
  } catch (e) {
    reportConnectError(e);
  } finally {
    _connecting = false;
  }
}

function bindWalletEvents(p) {
  if (!p || typeof p.on !== 'function' || p.__sxBound) return;
  p.__sxBound = true;
  p.on('accountsChanged', (accts) => {
    if (p !== EP || !account) return;
    if (!accts || !accts.length) { disconnectWallet(); return; }
    if (String(accts[0]).toLowerCase() === String(account).toLowerCase()) return;
    connectWith(p);
  });
  p.on('chainChanged', (cid) => {
    if (p !== EP || !account) return;
    const n = Number(cid);
    if (n === _lastChainId) return;
    _lastChainId = n;
    if (n !== Number(CONFIG.chainId)) { setErr(t('err.wrongNet')); return; }
    connectWith(p);
  });
  p.on('disconnect', () => { if (p === EP && account) disconnectWallet(); });
}

async function restoreWallet() {
  const id = savedWalletId();
  try {
    if (id === 'walletconnect') {
      const wc = await getWalletConnect(false).catch(() => null);
      if (wc && wc.session && wc.accounts && wc.accounts.length) { EP = wc; await connectWith(wc, 'walletconnect'); }
      return;
    }
    let p = null;
    if (id.startsWith('eip6963:')) { const x = eip6963.find((y) => y.info.uuid === id.slice(8)); p = x && x.provider; }
    else if (id && id !== '__injected') { const w = WALLET_LIST.find((y) => y.id === id); p = w && findWalletProvider(w); }
    if (!p) p = window.ethereum;
    if (!p) return;
    const accts = await p.request({ method: 'eth_accounts' }).catch(() => []);
    if (accts && accts.length) await connectWith(p, id || '__injected');
  } catch {}
}

function disconnectWallet() {
  const old = EP;
  account = null; wallet = null; EP = null; saveWalletId('');
  if (old && old === _wc && typeof old.disconnect === 'function') { _wc = null; Promise.resolve(old.disconnect()).catch(() => {}); }
  if ($('connectTxt')) $('connectTxt').textContent = t('wallet.connect');
  if ($('connect')) $('connect').classList.remove('on');
  if ($('acctText')) $('acctText').textContent = '';
  closeWalletMenu();
  syncDrawerWallet();
  syncStatusBar();
  if (view === 'account') initAccount();
  myOrders = []; renderOrders();
  refreshMyTrades();

  lastBal = { base: 0, quote: 0, pairId: null };
  for (const id of ['avail', 'availM', 'locked', 'sbQuote', 'sbBase']) if ($(id)) $(id).textContent = '-';
  updateSummary();
  toast(t('wallet.disconnected'), 'info', 2000);
}

function openDrawer() {
  syncDrawerWallet();
  const d = $('drawer'), s = $('scrim');
  if (s) s.hidden = false;
  if (d) d.hidden = false;
  document.body.style.overflow = 'hidden';
}
function closeDrawer() {
  const d = $('drawer'), s = $('scrim');
  if (d) d.hidden = true;
  if (s) s.hidden = true;
  document.body.style.overflow = '';
}
function closeWalletMenu() {
  const m = $('walletMenu'); if (m) m.hidden = true;
  const s = $('walletScrim'); if (s) s.hidden = true;
}

let pairsLoaded = false;
async function loadPairs() {
  const res = await fetch(api('/pairs'));

  allPairs = aliasPairs(await res.json());
  pairs = allPairs.filter((p) => p.listingComplete === true);
  pairsLoaded = true;
  const sel = $('pairSel');
  sel.innerHTML = '';
  for (const p of pairs) {
    const o = document.createElement('option');
    o.value = p.pairId;

    const b = p.baseSymbol || p.base.slice(0, 6);
    const q = p.quoteSymbol || p.quote.slice(0, 6);
    o.textContent = `${b}/${q}`;
    sel.appendChild(o);
  }

  const best = pairs.find((p) => (p.openOrders ?? 0) > 0) ?? pairs[0];
  if (best) {
    sel.value = best.pairId;
    await selectPair(best.pairId);
  }
}

function renderTradeNotice() {
  const el = $('tradeNotice'); if (!el) return;
  const p = curPair, lines = [];
  if (p?.paused) lines.push(t('tn.paused'));
  else if (p?.hidden && p.delistAt) lines.push(t('tn.hidden').replace('{d}', new Date(Number(p.delistAt)).toLocaleDateString()));
  if (p?.delistNotice) lines.push(t('tn.notice') + p.delistNotice);
  el.hidden = !lines.length;
  el.innerHTML = lines.map((l) => `<p>${esc(l)}</p>`).join('');
}

let selectSeq = 0;
async function selectPair(pairId) {
  const seq = ++selectSeq;
  curPair = pairs.find((p) => p.pairId === pairId) ?? pairs[0];
  if (!curPair) return;
  renderTradeNotice();
  liveTicks = []; liveTickPair = null;
  depthStep = null;

  for (const id of ['price', 'qty', 'total']) { const el = $(id); if (el) el.value = ''; }

  for (const f of [loadDecimals, refreshBook, refreshTrades, refreshCandles, refreshBalances, refreshOrders, refreshReferral]) {
    if (seq !== selectSeq) return;
    await f();
  }
  if (seq === selectSeq) renderTradeMkts();
}

const _chainDec = new Map();
async function chainDecimals(token) {
  const k = String(token || '').toLowerCase();
  if (_chainDec.has(k)) return _chainDec.get(k);
  const d = Number(await pub.readContract({ address: token, abi: erc20Abi, functionName: 'decimals' }));
  _chainDec.set(k, d);
  return d;
}
async function pairDecOk(pair) {
  if (!pair || !pair.base || !pair.quote) return true;
  try {
    const [b, q] = await Promise.all([chainDecimals(pair.base), chainDecimals(pair.quote)]);
    const ok = b === Number(pair.baseDecimals ?? 18) && q === Number(pair.quoteDecimals ?? 18);
    pair.decMismatch = !ok;
    if (!ok) console.error('[decimals] 接口给的代币精度与链上不一致，已停止操作', pair.pairId, pair.baseDecimals, b, pair.quoteDecimals, q);
    return ok;
  } catch { return true; }
}

async function loadDecimals() {

  const p = curPair;
  let b, q;
  try {
    [b, q] = await Promise.all([chainDecimals(p.base), chainDecimals(p.quote)]);
    p.decUnverified = false;
  } catch {
    b = Number(p.baseDecimals ?? 18); q = Number(p.quoteDecimals ?? 18);
    p.decUnverified = true;
  }
  if (curPair !== p) return;
  decimalsBase = b;
  decimalsQuote = q;

  p.sdxBuyBps = 0;
  p.sdxSellBps = 0;
  p.sdxDeclared = false;
  try {
    const r = await pub.readContract({
      address: p.base,
      abi: parseAbi(['function sordexTax() view returns (uint16,uint16,address)']),
      functionName: 'sordexTax',
    });
    p.sdxBuyBps = Number(r[0]) || 0;
    p.sdxSellBps = Number(r[1]) || 0;
    p.sdxDeclared = true;
  } catch {}
}

async function tradeDecOk(pair) {
  if (!(await pairDecOk(pair))) return false;
  try {
    const [b, q] = await Promise.all([chainDecimals(pair.base), chainDecimals(pair.quote)]);
    if (pair === curPair) { decimalsBase = b; decimalsQuote = q; pair.decUnverified = false; }
    return true;
  } catch {
    return pair !== curPair || (decimalsBase === Number(pair.baseDecimals) && decimalsQuote === Number(pair.quoteDecimals));
  }
}

async function refreshBook() {
  try {

    const r = await fetch(`${CONFIG.apiBase}/mixed-book?pairId=${curPair.pairId}`);
    book = await r.json();
    renderBook();
    if (view === 'trade' || view === 'token') setTitle();
  } catch {

    try {
      const r = await fetch(`${CONFIG.apiBase}/book?pairId=${curPair.pairId}`);
      book = await r.json();
      renderBook();
    } catch {}
  }
}

let candles = [];
let chartBucket = 120;
let lwTfSec = 900;
let chartMode = 'live';
let liveTicks = [];
let liveTickPair = null;
let candleStyle = 'candle';
let chartCollapsed = false;
function applyChartCollapsed() {
  const c = $('chartPanel');
  if (c) c.classList.toggle('collapsed', chartCollapsed);
  const t = document.getElementById('chartToggleTop');
  if (t) t.classList.toggle('on', !chartCollapsed);
  if ($('viewTrade')) $('viewTrade').classList.toggle('chart-off', chartCollapsed);
}

let _headBlock = 0, _headAt = 0;
async function getHeadBlock() {
  if (Date.now() - _headAt < 5000 && _headBlock) return _headBlock;
  try {
    const j = await (await fetch(`${CONFIG.apiBase}/health`)).json();
    const b = Number(j.lastBlock);
    if (b > 0) { _headBlock = b; _headAt = Date.now(); }
  } catch {}
  return _headBlock;
}
async function fillCandleGaps(list, bucket, limit) {
  if (!list.length || !(bucket > 0)) return list;
  const head = await getHeadBlock();
  const lastIdx = Math.floor(list[list.length - 1].t / bucket);
  const endIdx = head ? Math.floor(head / bucket) : lastIdx;
  const gap = endIdx - lastIdx;
  if (gap <= 0) return list;

  const lastClose = list[list.length - 1].c;
  const tail = Math.min(gap, 15);
  const out = list.slice();
  for (let i = endIdx - tail + 1; i <= endIdx; i++) {
    out.push({ t: i * bucket, o: lastClose, h: lastClose, l: lastClose, c: lastClose, v: 0, flat: true });
  }
  return out.slice(-limit);
}

let lwChart = null, lwSeries = null, lwVol = null, lwPairId = null, lwDataKey = '';
let lwBlockSec = 0.45, lwHeadBlock = 0, lwHeadTs = 0, lwClockRef = 0;

async function lwSyncClock() {
  if (lwHeadBlock) return;
  try {
    const j = await (await fetch(`${CONFIG.apiBase}/health`)).json();
    const head = Number(j.lastBlock);
    if (!(head > 0)) return;
    const b = await pub.getBlock({ blockNumber: BigInt(head) });
    const old = await pub.getBlock({ blockNumber: BigInt(Math.max(1, head - 20000)) });
    const sec = (Number(b.timestamp) - Number(old.timestamp)) / 20000;
    if (sec > 0.1 && sec < 5) lwBlockSec = sec;
    lwHeadBlock = head; lwHeadTs = Number(b.timestamp);
    lwClockRef = Date.now() / 1000;
  } catch {}
}
const lwBlockToTs = (blk) => Math.round(lwHeadTs - (lwHeadBlock - blk) * lwBlockSec);

function lwTheme() {
  const light = getTheme() === 'light';
  const css = getComputedStyle(document.body);
  const up = css.getPropertyValue('--c-up').trim() || '#0cc595';
  const down = css.getPropertyValue('--c-down').trim() || '#f6465d';
  return {
    up, down,
    layout: { background: { type: 'solid', color: 'transparent' }, textColor: light ? '#5b6573' : '#8b95a5', fontFamily: 'Inter, sans-serif', fontSize: 12 },
    grid: { vertLines: { color: light ? '#eef1f5' : '#161c26' }, horzLines: { color: light ? '#eef1f5' : '#161c26' } },
    border: light ? '#e1e5eb' : '#1f2733',
  };
}

const _p2 = (n) => String(n).padStart(2, '0');
function lwTickFmt(time, type) {
  const d = new Date(time * 1000);
  if (type === 0) return String(d.getFullYear());
  if (type === 1) return `${_p2(d.getMonth() + 1)}-01`;
  if (type === 2) return `${_p2(d.getMonth() + 1)}-${_p2(d.getDate())}`;
  return `${_p2(d.getHours())}:${_p2(d.getMinutes())}` + (lwTfSec < 60 ? `:${_p2(d.getSeconds())}` : '');
}
function lwCrossFmt(time) {
  const d = new Date(time * 1000);
  const day = `${_p2(d.getMonth() + 1)}-${_p2(d.getDate())}`;
  if (lwTfSec >= 86400) return `${d.getFullYear()}-${day}`;
  return `${day} ${_p2(d.getHours())}:${_p2(d.getMinutes())}` + (lwTfSec < 60 ? `:${_p2(d.getSeconds())}` : '');
}

function lwEnsure() {
  const host = $('lwChart');
  if (!host || !window.LightweightCharts) return false;
  if (lwChart) return true;
  const th = lwTheme();
  lwChart = LightweightCharts.createChart(host, {
    autoSize: true,
    layout: th.layout, grid: th.grid,
    rightPriceScale: { borderColor: th.border, scaleMargins: { top: 0.08, bottom: 0.22 } },
    timeScale: { borderColor: th.border, timeVisible: true, secondsVisible: false, rightOffset: 6, tickMarkFormatter: lwTickFmt },
    crosshair: { mode: LightweightCharts.CrosshairMode.Normal },
    localization: { locale: lang === 'zh' ? 'zh-CN' : 'en-US', timeFormatter: lwCrossFmt },
  });
  lwSeries = lwChart.addCandlestickSeries({
    upColor: th.up, downColor: th.down, borderUpColor: th.up, borderDownColor: th.down, wickUpColor: th.up, wickDownColor: th.down,
    priceLineVisible: true,
  });
  lwVol = lwChart.addHistogramSeries({ priceFormat: { type: 'volume' }, priceScaleId: 'vol', lastValueVisible: false, priceLineVisible: false });
  lwChart.priceScale('vol').applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
  return true;
}

function lwApplyTheme() {
  if (!lwChart) return;
  const th = lwTheme();
  lwChart.applyOptions({ layout: th.layout, grid: th.grid, rightPriceScale: { borderColor: th.border }, timeScale: { borderColor: th.border } });
  lwSeries.applyOptions({ upColor: th.up, downColor: th.down, borderUpColor: th.up, borderDownColor: th.down, wickUpColor: th.up, wickDownColor: th.down });
}

function lwPriceFormat() {
  const tk = Number(curPair?.tick);
  const dp = tk > 0 ? Math.min(12, Math.max(2, Math.ceil(-Math.log10(tk) - 1e-9))) : 6;
  return { type: 'price', precision: dp, minMove: tk > 0 ? tk : 1 / 10 ** dp };
}

let lwLastSigs = null, lwLastCtx = '';
async function refreshLwChart() {
  const plot = document.querySelector('#chartPanel .t-plot');
  if (!plot) return;
  const wantLw = chartMode === 'chart';
  if (chartMode === 'live') refreshLiveHist();
  if (!wantLw) { plot.classList.remove('lw-on'); drawChart(); return; }
  if (!curPair || !lwEnsure()) return;

  if (lwPairId !== curPair.pairId && lwSeries) {
    try { lwSeries.setData([]); lwSeries.setMarkers([]); lwVol.setData([]); } catch {}
    lwLastSigs = null; lwLastCtx = '';
    plot.classList.remove('lw-on');
  }
  await lwSyncClock();

  let raw = [];
  try {
    const r = await fetch(`${CONFIG.apiBase}/candles?pairId=${curPair.pairId}&limit=5000&bucketBlocks=20`);
    raw = (await r.json()).candles ?? [];
  } catch { return; }
  if (!raw.length) {
    lwDataKey = ''; lwLastSigs = null; lwLastCtx = '';
    try { lwSeries.setData([]); lwSeries.setMarkers([]); lwVol.setData([]); } catch {}
    if (plot.classList.contains('lw-on')) { plot.classList.remove('lw-on'); drawChart(); }
    return;
  }
  plot.classList.add('lw-on');
  const step = lwTfSec;
  const m = new Map();
  for (const k of raw) {
    const ts = lwBlockToTs(k.t);
    const bt = Math.floor(ts / step) * step;
    const c = m.get(bt);
    if (!c) m.set(bt, { time: bt, open: k.o, high: k.h, low: k.l, close: k.c, v: Number(k.v) || 0 });
    else { c.high = Math.max(c.high, k.h); c.low = Math.min(c.low, k.l); c.close = k.c; c.v += Number(k.v) || 0; }
  }
  const bars = [...m.values()].sort((a, b) => a.time - b.time);

  const filled = bars.slice();
  if (bars.length && lwHeadTs) {
    const nowBt = Math.floor((lwHeadTs + (Date.now() / 1000 - lwClockRef)) / step) * step;
    const pc = bars[bars.length - 1].close;
    for (let t0 = bars[bars.length - 1].time + step, n = 0; t0 <= nowBt && n < 30; t0 += step, n++) filled.push({ time: t0, open: pc, high: pc, low: pc, close: pc, v: 0 });
  }
  if (lwPairId !== curPair.pairId) { lwSeries.applyOptions({ priceFormat: lwPriceFormat() }); }
  const th = lwTheme();
  const flatCol = getTheme() === 'light' ? '#c3cad4' : '#3a4352';
  const flatBar = (b) => b.v === 0 && b.open === b.close && b.high === b.low;
  const candleOf = (b) => (flatBar(b)
    ? { time: b.time, open: b.open, high: b.high, low: b.low, close: b.close, color: flatCol, borderColor: flatCol, wickColor: flatCol }
    : { time: b.time, open: b.open, high: b.high, low: b.low, close: b.close });
  const volOf = (b) => ({ time: b.time, value: b.v, color: (b.close >= b.open ? th.up : th.down) + '66' });
  const sigOf = (b) => `${b.time}|${b.open}|${b.high}|${b.low}|${b.close}|${b.v}`;
  const sigs = filled.map(sigOf);
  const prev = lwLastSigs, sameCtx = lwLastCtx === `${curPair.pairId}:${step}:${getTheme()}`;
  lwLastCtx = `${curPair.pairId}:${step}:${getTheme()}`;
  lwLastSigs = sigs;

  let tail = -1;
  if (sameCtx && prev && prev.length > 0 && sigs.length >= prev.length) {
    let k = 0; while (k < prev.length && prev[k] === sigs[k]) k++;
    if (k === prev.length && prev.length === sigs.length) tail = sigs.length;
    else if (k >= prev.length - 1) tail = k;
  }
  if (tail === sigs.length) {

  } else if (tail >= 0) {
    for (let n = tail; n < filled.length; n++) { lwSeries.update(candleOf(filled[n])); lwVol.update(volOf(filled[n])); }
  } else {
    lwSeries.setData(filled.map(candleOf));
    lwVol.setData(filled.map(volOf));
  }
  const key = curPair.pairId + ':' + step;
  if (lwDataKey !== key) { lwChart.timeScale().fitContent(); lwDataKey = key; }
  lwPairId = curPair.pairId;
  const lg = $('chartLegend'); if (lg) lg.textContent = '';
}

async function refreshCandles() {
  try {
    const r = await fetch(`${CONFIG.apiBase}/candles?pairId=${curPair.pairId}&limit=200&bucketBlocks=${chartBucket}`);
    const j = await r.json();
    candles = await fillCandleGaps(j.candles ?? [], chartBucket, 200);
    drawChart();
    if (view === 'trade') refreshLwChart();
  } catch {}
}

function mergeSrc(a, b) {
  const s = new Set([...(a || '').split('+'), ...(b || '').split('+')].filter(Boolean));
  return [...s].sort().join('+') || 'onchain';
}

function aggregateDepth(levels, step, roundUp) {
  const m = new Map();
  for (const l of levels) {

    const k = roundUp ? Math.ceil(l.price / step - 1e-9) : Math.floor(l.price / step + 1e-9);
    const price = k * step;
    const key = String(k);
    const cur = m.get(key);
    if (cur) { cur.qty += l.qty; cur.src = mergeSrc(cur.src, l.src); }
    else m.set(key, { price, qty: l.qty, src: l.src || 'onchain' });
  }
  const out = [...m.values()];
  out.sort((a, b) => (roundUp ? a.price - b.price : b.price - a.price));
  return out;
}

let depthStep = null;

function depthSteps(ref, tick = 0) {
  let arr = !(ref > 0) ? [0.0001, 0.0002, 0.0005, 0.001, 0.002]
    : [1, 2, 5, 10, 20].map((m) => Math.pow(10, Math.floor(Math.log10(ref)) - 2) * m);

  if (tick > 0) { arr = arr.filter((s) => s > tick * (1 + 1e-9)); arr.unshift(tick); }
  return arr;
}

function stepDp(step) {
  if (!(step > 0)) return 4;
  return Math.max(0, Math.min(10, Math.ceil(-Math.log10(step) - 1e-9)));
}

function stepLabel(step) { return fmt(step, stepDp(step)); }

function renderBook() {
  const bestBidRaw = book.bids?.[0]?.price, bestAskRaw = book.asks?.[0]?.price;
  const ref = (bestBidRaw && bestAskRaw) ? (bestBidRaw + bestAskRaw) / 2 : (bestBidRaw || bestAskRaw || trades[0]?.price || 0);
  const steps = depthSteps(ref, priceTick());

  if (depthStep == null || !steps.some((s) => Math.abs(s - depthStep) < s * 1e-9)) depthStep = steps[0];
  const dp = stepDp(depthStep);
  const midDp = dp + 1;

  const groupEl = $('depthGroup');
  if (groupEl) {
    groupEl.innerHTML = steps.map((s) =>
      `<option value="${s}"${Math.abs(s - depthStep) < s * 1e-9 ? ' selected' : ''}>${esc(stepLabel(s))}</option>`
    ).join('');
    groupEl.value = String(depthStep);
  }

  const asks = aggregateDepth(book.asks ?? [], depthStep, true).slice(0, 13);
  const bids = aggregateDepth(book.bids ?? [], depthStep, false).slice(0, 13);
  const maxQty = Math.max(1e-12, ...[...asks, ...bids].map((l) => l.qty));

  const draw = (arr, el) => {
    el.innerHTML = arr
      .map((l) => {
        const pct = Math.min(100, (l.qty / maxQty) * 100);

        const src = l.src || 'onchain';
        const dot = src.includes('signed')
          ? `<i class="srcdot ${src.includes('onchain') ? 'both' : 'mm'}" title="${esc(t(src.includes('onchain') ? 'book.srcBoth' : 'book.srcMm'))}"></i>`
          : '';
        return `<div class="row" data-price="${esc(String(l.price))}" title="${t('book.clickFill')}"><span class="bar" style="width:${pct}%"></span>
          <span>${fmt(l.price, dp)}${dot}</span><span>${fmtQty(l.qty)}</span><span>${fmtQty(l.price * l.qty)}</span></div>`;
      })
      .join('');
  };
  draw(asks.slice().reverse(), $('asks'));
  draw(bids, $('bids'));

  {
    const bq = bids.reduce((a, l) => a + l.qty, 0), sq = asks.reduce((a, l) => a + l.qty, 0), tot = bq + sq;
    const bp = tot > 0 ? Math.round((bq / tot) * 100) : 50;
    if ($('brB')) $('brB').textContent = tot > 0 ? `B ${bp}%` : 'B -';
    if ($('brS')) $('brS').textContent = tot > 0 ? `${100 - bp}% S` : '- S';
    if ($('brBar')) $('brBar').style.width = bp + '%';
  }

  const bestBid = bids[0]?.price;
  const bestAsk = asks[0]?.price;
  let mid = bestBid && bestAsk ? (bestBid + bestAsk) / 2 : bestBid ?? bestAsk ?? null;

  if (mid === null && trades.length) mid = trades[0].price;

  const midEl = $('mid');
  if (midEl) {
    const spreadBps = (bestBid && bestAsk)
      ? (((bestAsk - bestBid) / ((bestAsk + bestBid) / 2)) * 10000).toFixed(1)
      : null;
    const dirUp = lastPrice === null || !mid || mid >= lastPrice;
    const arrow = `<svg class="t-arrow ${dirUp ? 'up' : 'down'}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="${dirUp ? 'M12 19V5M6 11l6-6 6 6' : 'M12 5v14M6 13l6 6 6-6'}"/></svg>`;
    const spreadAbs = (bestBid && bestAsk) ? `${t('ticker.spread')} ${fmt(bestAsk - bestBid, dp)}` : '';
    midEl.className = 't-mid ' + (dirUp ? 'up' : 'down');
    midEl.innerHTML = `<b>${mid ? fmt(mid, midDp) : '-'}</b>${arrow}<span class="t-sp"></span><span class="t-mid-sp">${spreadAbs}</span>`;
    if ($('bookSpread')) $('bookSpread').textContent = spreadAbs;
  }

  if ($('barBid')) $('barBid').textContent = bestBid ? fmt(bestBid, dp) : '-';
  if ($('barAsk')) $('barAsk').textContent = bestAsk ? fmt(bestAsk, dp) : '-';
  if ($('barSpread')) $('barSpread').textContent = (bestBid && bestAsk) ? fmt(bestAsk - bestBid, dp) : '-';
  if ($('qBid')) $('qBid').textContent = $('barBid')?.textContent || '-';
  if ($('qAsk')) $('qAsk').textContent = $('barAsk')?.textContent || '-';
  if ($('qSpread')) $('qSpread').textContent = $('barSpread')?.textContent || '-';
  if ($('colPxU')) $('colPxU').textContent = ` (${curPair?.quoteSymbol || 'USDT'})`;
  if ($('colQtyU')) $('colQtyU').textContent = ` (${curPair?.baseSymbol || ''})`;
  for (const el of document.querySelectorAll('#viewTrade .bsym')) el.textContent = curPair?.baseSymbol || '-';
  for (const el of document.querySelectorAll('#viewTrade .qsym')) el.textContent = curPair?.quoteSymbol || 'USDT';
  {
    const m = (_marketCache || []).find((r) => String(r.pairId) === String(curPair?.pairId));
    const cv = chgView(m ? m.changePct : null);
    if ($('barChg')) { $('barChg').textContent = cv.txt; $('barChg').className = cv.cls; }
    if ($('chgPct')) { $('chgPct').textContent = cv.txt; $('chgPct').className = 't-chgpill ' + cv.cls; }
    if ($('barHigh')) $('barHigh').textContent = m && m.high ? fmt(m.high, dp) : '-';
    if ($('barLow')) $('barLow').textContent = m && m.low ? fmt(m.low, dp) : '-';
    if ($('barVolM')) $('barVolM').textContent = m && Number.isFinite(m.vol) ? `${fmtCompact(m.vol)} ${curPair?.quoteSymbol || 'USDT'}` : '-';
  }
  if ($('barPair')) {
    $('barPair').textContent = `${curPair?.baseSymbol || '?'}/${curPair?.quoteSymbol || 'USDT'}`;
  }
  if ($('barSub')) {
    $('barSub').textContent = curPair?.quoteSymbol
      ? `${curPair.baseSymbol || '?'} / ${curPair.quoteSymbol}`
      : '';
  }
  if ($('barLogo')) {
    const ml = (_marketCache || []).find((r) => String(r.pairId) === String(curPair?.pairId));
    const lh = logoHtml({ baseSym: curPair?.baseSymbol, logo: ml?.logo });
    if ($('barLogo').dataset.lh !== lh) { $('barLogo').innerHTML = lh; $('barLogo').dataset.lh = lh; }
  }
  if ($('tokenDetailsBtn') && curPair) $('tokenDetailsBtn').setAttribute('href', '/token/' + pairSlug(curPair.pairId));

  if ($('barFee')) {
    $('barFee').textContent = ((curPair?.takerFeeBps ?? 0) / 100).toFixed(2) + '%';
  }
  if ($('qFee')) $('qFee').textContent = $('barFee')?.textContent || '-';
  setQtyUnit();

  if ($('barVol')) {
    const m = (_marketCache || []).find((r) => String(r.pairId) === String(curPair?.pairId));
    $('barVol').textContent = m && Number.isFinite(m.vol) ? `${fmt(m.vol, 2)} ${curPair?.quoteSymbol || 'USDT'}` : '-';
  }

  if (mid) {
    const lp = $('lastPrice');
    if (lp) {

      if (lastPrice !== null && mid !== lastPrice) {
        lp.classList.remove('flash-up', 'flash-down');
        void lp.offsetWidth;
        lp.classList.add(mid > lastPrice ? 'flash-up' : 'flash-down');
      }
      lp.textContent = fmt(mid, midDp);
      lp.classList.toggle('down', mid < (lastPrice ?? mid));
      if ($('barUsd')) $('barUsd').textContent = `≈ $${fmt(mid, midDp)}`;
    }
    lastPrice = mid;
    const pid = curPair?.pairId;
    if (liveTickPair !== pid) { liveTicks = []; liveTickPair = pid; }
    const now = Date.now(), lt = liveTicks[liveTicks.length - 1];
    if (!lt || lt.p !== mid || now - lt.t > 5000) {
      liveTicks.push({ t: now, p: mid });
      if (liveTicks.length > 600) liveTicks.shift();
    }
  }
  drawChart();
  prefillPrice();
  refreshSubmitLabel();
  if (view === 'trade') setTitle();
}

function drawChart(cid, legendId) {
  cid = cid || 'chart'; legendId = legendId || 'chartLegend';
  const c = $(cid);
  if (!c) return;
  const dpr = window.devicePixelRatio || 1;
  const w = c.clientWidth || 600;

  let h = 260;
  if ((cid === 'chart' || cid === 'tkChart') && c.parentElement) {
    const cs = getComputedStyle(c.parentElement);
    const ph = c.parentElement.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
    if (ph > 120) h = Math.round(ph);
  }
  c.width = w * dpr;
  c.height = h * dpr;
  c.style.height = h + 'px';
  const ctx = c.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  if (cid === 'chart' && chartMode === 'live') {
    drawLive(ctx, w, h, legendId);
    return;
  }
  if (chartMode === 'depth' || (!candles.length && cid !== 'chart')) {
    drawDepth(ctx, w, h, legendId);
    return;
  }
  if (!candles.length) {

    ctx.fillStyle = cv('--c-t3', '#8b95a5');
    ctx.font = '13px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(t('chart.noTrades'), w / 2, h / 2);
    ctx.textAlign = 'left';
    $(legendId).textContent = '';
    return;
  }

  const padL = 8, padR = 58, padT = 12, padB = 22;
  const iw = w - padL - padR;
  const ih = h - padT - padB;

  let lo = Infinity, hi = -Infinity;
  const lineMode = candleStyle === 'line' || cid === 'tkChart';
  if (lineMode) {
    for (const k of candles) { lo = Math.min(lo, k.c); hi = Math.max(hi, k.c); }
  } else {
    for (const k of candles) { lo = Math.min(lo, k.l); hi = Math.max(hi, k.h); }
  }
  const pad = (hi - lo) * 0.08 || 1;
  lo -= pad; hi += pad;

  const ph = cid === 'tkChart' ? ih : ih * 0.8;
  const y = (p) => padT + ph - ((p - lo) / (hi - lo)) * ph;
  const cw = Math.max(1, Math.min(12, iw / candles.length));
  const bw = Math.max(1, cw * 0.62);
  const x0 = padL + iw - cw * candles.length;

  const axisDec = hi >= 1000 ? 0 : hi >= 1 ? 2 : hi >= 0.01 ? 4 : hi >= 0.0001 ? 6 : 8;

  const cssv = getComputedStyle(document.body);
  const cUp = cssv.getPropertyValue('--c-up').trim() || '#0cc595', cDown = cssv.getPropertyValue('--c-down').trim() || '#f6465d';
  ctx.strokeStyle = cv('--c-b1', '#1c232f');
  ctx.fillStyle = cv('--c-t3', '#6e7889');
  ctx.font = '11px "Roboto Mono",monospace';
  ctx.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    const py = padT + (ph / 4) * i;
    const price = hi - ((hi - lo) / 4) * i;
    ctx.beginPath();
    ctx.moveTo(padL, py);
    ctx.lineTo(padL + iw, py);
    ctx.stroke();
    ctx.fillText(price.toFixed(axisDec), padL + iw + 6, py + 3);
  }

  if (lineMode) {

    const grad = ctx.createLinearGradient(0, padT, 0, padT + ih);
    grad.addColorStop(0, 'rgba(12,197,149,0.28)');
    grad.addColorStop(1, 'rgba(12,197,149,0)');
    const px = (i) => x0 + cw * i + cw / 2;
    ctx.beginPath();
    candles.forEach((k, i) => { const cx = px(i), cy = y(k.c); i ? ctx.lineTo(cx, cy) : ctx.moveTo(cx, cy); });
    ctx.lineTo(px(candles.length - 1), padT + ih);
    ctx.lineTo(px(0), padT + ih);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.beginPath();
    candles.forEach((k, i) => { const cx = px(i), cy = y(k.c); i ? ctx.lineTo(cx, cy) : ctx.moveTo(cx, cy); });
    ctx.strokeStyle = cUp;
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    ctx.stroke();
  } else {

    for (const [i, k] of candles.entries()) {
      const cx = x0 + cw * i + cw / 2;
      const up = k.c >= k.o;
      const color = up ? cUp : cDown;
      ctx.strokeStyle = color;
      ctx.fillStyle = color;

      ctx.beginPath();
      ctx.moveTo(cx, y(k.h));
      ctx.lineTo(cx, y(k.l));
      ctx.lineWidth = 1;
      ctx.stroke();

      const yo = y(k.o), yc = y(k.c);
      const top = Math.min(yo, yc);
      const bh = Math.max(1, Math.abs(yc - yo));
      ctx.fillRect(cx - bw / 2, top, bw, bh);
    }
  }

  if (cid === 'tkChart') { $(legendId).textContent = ''; return; }

  const vmax = Math.max(1e-12, ...candles.map((k) => Number(k.v) || 0));
  const vh = ih * 0.18;
  ctx.globalAlpha = 0.28;
  for (const [i, k] of candles.entries()) {
    const cx = x0 + cw * i + cw / 2, hv = ((Number(k.v) || 0) / vmax) * vh;
    ctx.fillStyle = k.c >= k.o ? cUp : cDown;
    ctx.fillRect(cx - bw / 2, padT + ih - hv, bw, hv);
  }
  ctx.globalAlpha = 1;

  const last = candles[candles.length - 1].c;
  const ly = y(last);
  ctx.strokeStyle = cUp; ctx.globalAlpha = 0.5;
  ctx.setLineDash([4, 4]);
  ctx.beginPath(); ctx.moveTo(padL, ly); ctx.lineTo(padL + iw, ly); ctx.stroke();
  ctx.setLineDash([]); ctx.globalAlpha = 1;
  const lt = fmt(last, axisDec);
  ctx.font = '500 12px "Roboto Mono",monospace';
  const tw = ctx.measureText(lt).width + 12;
  ctx.fillStyle = cUp;
  ctx.beginPath(); ctx.roundRect ? ctx.roundRect(padL + iw + 2, ly - 11, tw, 22, 4) : ctx.rect(padL + iw + 2, ly - 11, tw, 22); ctx.fill();
  ctx.fillStyle = '#04110e'; ctx.fillText(lt, padL + iw + 8, ly + 4);

  $(legendId).textContent =
    t('chart.source') + ` · ${candles.length} ` + t('chart.candles');
}

let liveWin = 86400;
const LIVE_STEP = { 900: 60, 3600: 60, 14400: 60, 86400: 300, 604800: 1800 };
let liveHist = [], liveHistKey = '', liveHistAt = 0, liveBefore = null;
async function refreshLiveHist(force) {
  if (!curPair) return;
  const key = `${curPair.pairId}:${liveWin}`;
  if (!force && key === liveHistKey && Date.now() - liveHistAt < 20000) return;
  if (key !== liveHistKey) { liveHist = []; liveBefore = null; }
  liveHistKey = key; liveHistAt = Date.now();
  const pid = curPair.pairId, stale = () => key !== `${curPair?.pairId}:${liveWin}`;
  try {
    const step = LIVE_STEP[liveWin] || 300, to = Math.floor(Date.now() / 1000), from = to - liveWin;
    const r = await fetch(`${CONFIG.apiBase}/price-history?pairId=${pid}&from=${from}&to=${to}&step=${step}`);
    const j = r.ok ? await r.json() : null;
    if (stale()) return;
    if (j && ((j.points ?? []).length || j.before != null)) {

      const nowMs = Date.now();
      liveHist = j.points.map((k) => ({ t: Math.min((k.t + step) * 1000, nowMs), p: k.c }));
      liveBefore = j.before ?? null;
    } else {

      await lwSyncClock();
      if (!lwHeadTs || stale()) return;
      const r2 = await fetch(`${CONFIG.apiBase}/candles?pairId=${pid}&limit=5000&bucketBlocks=20`);
      const raw = (await r2.json()).candles ?? [];
      if (stale()) return;
      liveHist = raw.map((k) => ({ t: lwBlockToTs(k.t) * 1000, p: k.c }));
      liveBefore = null;
    }
  } catch {}
  if (chartMode === 'live') drawChart();
}
function drawLive(ctx, w, h, legendId) {
  const el = $(legendId); if (el) el.textContent = '';
  const now = Date.now(), t0 = now - liveWin * 1000;

  let pts = [];
  const firstTick = liveTicks.length ? liveTicks[0].t : Infinity;
  const hist = liveHist.filter((q) => q.t < firstTick);
  const before = hist.filter((q) => q.t < t0).pop();
  const p0 = before ? before.p : liveBefore;
  if (p0 != null) pts.push({ t: t0, p: p0 });
  pts.push(...hist.filter((q) => q.t >= t0), ...liveTicks.filter((q) => q.t >= t0));
  if (pts.length) pts.push({ t: now, p: pts[pts.length - 1].p });
  if (pts.length < 2) {
    ctx.fillStyle = '#8b95a5'; ctx.font = '13px sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(t('chart.liveWait'), w / 2, h / 2); ctx.textAlign = 'left';
    return;
  }
  const padL = 8, padR = 70, padT = 14, padB = 22;
  const iw = w - padL - padR, ih = h - padT - padB;
  let lo = Math.min(...pts.map((q) => q.p)), hi = Math.max(...pts.map((q) => q.p));
  const span = (hi - lo) || hi * 0.002 || 1;
  lo -= span * 0.15; hi += span * 0.15;
  const tMin = Math.min(t0, pts[0].t);
  const x = (q) => padL + ((q.t - tMin) / (now - tMin)) * iw;
  const y = (v) => padT + (1 - (v - lo) / (hi - lo)) * ih;
  const cs = getComputedStyle(document.body);
  const up = pts[pts.length - 1].p >= pts[0].p;
  const col = (cs.getPropertyValue(up ? '--c-up' : '--c-down') || '').trim() || (up ? '#0cc595' : '#f6465d');
  const dp = priceDp();
  ctx.font = '11px monospace'; ctx.fillStyle = '#8b95a5'; ctx.strokeStyle = 'rgba(139,149,165,.18)'; ctx.lineWidth = 1;
  ctx.textAlign = 'right';
  for (let i = 0; i < 4; i++) {
    const v = lo + ((hi - lo) * i) / 3, yy = y(v);
    ctx.beginPath(); ctx.moveTo(padL, yy); ctx.lineTo(w - padR, yy); ctx.stroke();
    ctx.fillText(fmt(v, dp), w - 6, yy + 4);
  }

  ctx.fillStyle = '#8b95a5';
  for (let i = 0; i < 5; i++) {
    const tt = tMin + ((now - tMin) * i) / 4, d = new Date(tt);
    const hm = `${_p2(d.getHours())}:${_p2(d.getMinutes())}`;
    const s = liveWin > 86400 ? `${_p2(d.getMonth() + 1)}-${_p2(d.getDate())} ${hm}` : hm;
    ctx.textAlign = i === 0 ? 'left' : i === 4 ? 'right' : 'center';
    ctx.fillText(s, padL + (iw * i) / 4 + (i === 0 ? 0 : i === 4 ? 0 : 0), h - 6);
  }
  ctx.textAlign = 'left';
  const g = ctx.createLinearGradient(0, padT, 0, padT + ih);
  g.addColorStop(0, 'rgba(139,149,165,.28)'); g.addColorStop(1, 'rgba(139,149,165,0)');
  ctx.beginPath(); pts.forEach((q, i) => (i ? ctx.lineTo(x(q), y(q.p)) : ctx.moveTo(x(q), y(q.p))));
  ctx.lineTo(x(pts[pts.length - 1]), padT + ih); ctx.lineTo(x(pts[0]), padT + ih); ctx.closePath();
  ctx.fillStyle = g; ctx.fill();
  ctx.beginPath(); pts.forEach((q, i) => (i ? ctx.lineTo(x(q), y(q.p)) : ctx.moveTo(x(q), y(q.p))));
  ctx.strokeStyle = col; ctx.lineWidth = 1.8; ctx.lineJoin = 'round'; ctx.stroke();
  const last = pts[pts.length - 1], lx = x(last), ly = y(last.p);
  ctx.setLineDash([3, 3]); ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(padL, ly); ctx.lineTo(w - padR, ly); ctx.stroke(); ctx.setLineDash([]);
  ctx.fillStyle = col; ctx.beginPath(); ctx.arc(lx, ly, 3.5, 0, Math.PI * 2); ctx.fill();
  const label = fmt(last.p, dp), lw = ctx.measureText(label).width + 10;
  ctx.fillRect(w - padR + 2, ly - 9, lw, 18);
  ctx.fillStyle = '#fff'; ctx.fillText(label, w - padR + 7, ly + 4);
}

function drawDepth(ctx, w, h, legendId) {
  legendId = legendId || 'chartLegend';
  const bids = (book.bids ?? []).slice(0, 9);
  const asks = (book.asks ?? []).slice(0, 9);
  const all = [...bids.map((b) => b.price), ...asks.map((a) => a.price)];
  if (!all.length) {
    ctx.fillStyle = cv('--c-t3', '#8b95a5');
    ctx.font = '12px sans-serif';
    ctx.fillText(t('chart.noOrders'), 14, 28);
    $(legendId).textContent = '';
    return;
  }

  const minP = Math.min(...all);
  const maxP = Math.max(...all);
  const pad = (maxP - minP) * 0.08 || 1;
  const lo = minP - pad;
  const hi = maxP + pad;
  const x = (p) => ((p - lo) / (hi - lo)) * (w - 20) + 10;

  let cum = 0;
  const cumBids = bids.map((b) => (cum += b.qty, { price: b.price, cum }));
  cum = 0;
  const cumAsks = asks.map((a) => (cum += a.qty, { price: a.price, cum }));
  const maxCum = Math.max(1e-12, cumBids.at(-1)?.cum ?? 0, cumAsks.at(-1)?.cum ?? 0);
  const y = (v) => h - 24 - (v / maxCum) * (h - 44);

  const drawArea = (pts, color) => {
    if (!pts.length) return;
    ctx.beginPath();
    ctx.moveTo(x(pts[0].price), y(0));
    for (const p of pts) ctx.lineTo(x(p.price), y(p.cum));
    ctx.lineTo(x(pts.at(-1).price), y(0));
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.globalAlpha = 0.18;
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (const [i, p] of pts.entries()) {
      if (i === 0) ctx.moveTo(x(p.price), y(p.cum));
      else ctx.lineTo(x(p.price), y(p.cum));
    }
    ctx.stroke();
  };

  drawArea(cumBids.slice().reverse(), '#2fa870');
  drawArea(cumAsks, '#c4553f');

  ctx.fillStyle = cv('--c-t3', '#8b95a5');
  ctx.font = '11px monospace';

  const adp = priceDp();
  ctx.fillText(fmt(minP, adp), 10, h - 6);
  ctx.textAlign = 'right';
  ctx.fillText(fmt(maxP, adp), w - 10, h - 6);
  ctx.textAlign = 'left';
  $(legendId).textContent = candles.length ? t('chart.depthLegend') : t('chart.depthFallback');
}

async function refreshTrades() {
  try {
    const r = await fetch(`${CONFIG.apiBase}/trades?pairId=${curPair.pairId}&limit=30`);
    const j = await r.json();

    trades = (j.trades ?? []).slice().sort((a, b) => (Number(b.ts || 0) - Number(a.ts || 0)) || (Number(b.block || 0) - Number(a.block || 0)) || (Number(b.logIndex || 0) - Number(a.logIndex || 0)));
    renderTrades();
  } catch {}
}

function renderTrades(bodyId, emptyId) {
  bodyId = bodyId || 'tradesBody'; emptyId = emptyId || 'tradesEmpty';
  if (bodyId === 'tkTradesBody') { renderTkTrades(); return; }
  if (view === 'token') renderTkTrades();
  const tb = $(bodyId);
  if (!tb) return;

  const pairLbl = curPair ? `${curPair.baseSymbol || '?'}/${curPair.quoteSymbol || 'USDT'}` : '';
  for (const id of ['tradesPair', 'tkTradesPair']) { const el = $(id); if (el) el.textContent = pairLbl; }

  refreshMyTrades();
}

let myPairTrades = [];
let _myTradesKey = '', _myTradesAt = 0, _myTradesBusy = false;

async function refreshMyTrades(force) {
  if (!account || !curPair) { myPairTrades = []; _myTradesKey = ''; renderMyTrades(); return; }
  const key = `${account.toLowerCase()}:${curPair.pairId}`;
  const tabOpen = !$('tabTrades') || !$('tabTrades').classList.contains('hide');
  if (key !== _myTradesKey) { myPairTrades = []; _myTradesAt = 0; renderMyTrades(); }
  if (!tabOpen && !force) return;
  if (!force && key === _myTradesKey && Date.now() - _myTradesAt < 4000) return;
  if (_myTradesBusy) return;
  _myTradesBusy = true;
  try {
    const r = await fetch(api(`/my-trades?addr=${account}&limit=200`));
    if (!r.ok) return;
    const j = await r.json();
    if (`${account.toLowerCase()}:${curPair.pairId}` !== key) return;
    myPairTrades = (j.trades ?? []).filter((x) => String(x.pairId) === String(curPair.pairId));
    _myTradesKey = key; _myTradesAt = Date.now();
    renderMyTrades();
  } catch {} finally { _myTradesBusy = false; }
}

function renderMyTrades() {
  const tb = $('tradesBody'); if (!tb) return;
  tb.innerHTML = myPairTrades
    .map((x) => {
      const buy = x.side === 'buy';
      return `<tr title="${esc(x.txHash || '')}">`
        + `<td class="${buy ? 'trade-up' : 'trade-down'}">${buy ? t('order.buy') : t('order.sell')}</td>`
        + `<td>${fmt(x.price, 4)}</td>`
        + `<td class="t-qty">${fmtTiny(Number(x.qty), 4)}</td>`
        + `<td class="t-total">${fmtTiny(Number(x.cost), 2)}</td>`
        + `<td class="t-time">${x.ts ? fmtLocalTime(x.ts) : '-'}</td></tr>`;
    })
    .join('');
  const e = $('tradesEmpty');
  if (e) {
    e.textContent = account ? t('t.emptyMyTrades') : t('t.connectMyTrades');
    e.classList.toggle('hide', myPairTrades.length > 0);
  }
}

function renderTkTrades() {
  const tb = $('tkTradesBody'), ml = $('tkTradesM'); if (!tb) return;
  const dp = priceDp(), qs = curPair?.quoteSymbol || 'USDT';
  const rows = trades.slice(0, 30).map((x, i) => {
    const older = trades[i + 1];
    const cls = older && Number(x.price) < Number(older.price) ? 'down' : 'up';
    const qty = Number(x.qty) / 10 ** decimalsBase, cost = Number(x.cost) / 10 ** decimalsQuote, fee = Number(x.fee || 0) / 10 ** decimalsQuote;
    const tm = x.ts ? new Date(x.ts).toTimeString().slice(0, 8) : '#' + (Number(x.block) || '');
    const tx = x.txHash ? `<a href="${esc(bscscanTx(x.txHash))}" target="_blank" rel="noopener">${esc(short(x.txHash))}</a>` : '-';
    return { cls, qty, cost, fee, tm, tx, px: fmt(x.price, dp) };
  });
  tb.innerHTML = rows.map((r) => `<tr><td>${r.tm}</td><td class="${r.cls}">${r.px}</td><td>${fmtQty(r.qty)}</td><td>${fmtQty(r.cost)} ${esc(qs)}</td><td>${fmtQty(r.fee)}</td><td class="r">${r.tx}</td></tr>`).join('');
  if (ml) ml.innerHTML = rows.map((r) => `<div class="pd-mt"><div class="pd-l1"><span>${r.tm}</span><span class="${r.cls}">${r.px}</span><span>${fmtQty(r.qty)}</span></div>
    <div class="pd-l2"><span>${fmtQty(r.cost)} ${esc(qs)} · ${esc(t('tk.fee'))} ${fmtQty(r.fee)}</span><span class="t-sp"></span>${r.tx}</div></div>`).join('');
  const e = $('tkTradesEmpty'); if (e) e.classList.toggle('hide', rows.length > 0);
  document.querySelector('.pd-trades')?.classList.toggle('is-empty', rows.length === 0);
}

async function refreshOrders() {
  if (!account) {
    myOrders = [];
    renderOrders();
    return;
  }
  try {
    const r = await fetch(`${CONFIG.apiBase}/orders?owner=${account}`);
    const j = await r.json();
    myOrders = j.orders ?? [];
    renderOrders();
  } catch {}
}

function orderView(o) {
  const p = pairById(o.pairId);
  const bd = Number(p?.baseDecimals ?? decimalsBase);
  const orig = Number(o.originalBaseQty) / 10 ** bd, rem = Number(o.remainingBaseQty) / 10 ** bd;
  const filledPct = orig > 0 ? ((orig - rem) / orig) * 100 : 0;
  const open = o.status === 'open';

  const expiredOpen = open && Number(o.expiry) > 0 && Number(o.expiry) * 1000 <= Date.now();
  const refunded = (o.status === 'cancelled' || o.status === 'expired') && filledPct > 0;
  const st = expiredOpen ? 'expired' : open && filledPct > 0 ? 'partial' : refunded ? 'partial' : o.status;
  const stTxt = expiredOpen ? t('st.expiredOpen') : refunded ? t('ord.partialRefunded') : st === 'partial' ? t('ord.partial') : t('st.' + o.status);
  return { p, orig, filledPct, open, st, stTxt,
    px: fmt(o.price, p ? priceDp(p) : 6), sideTxt: o.side === 'buy' ? t('order.buy') : t('order.sell') };
}
function orderRowHtml(o) {
  const v = orderView(o);
  return `<tr>
      <td class="mono">${esc(fmtTime(o.ts))}</td>
      <td class="pair">${esc(pairSym(o.pairId))}</td>
      <td class="side ${sideCls(o.side)}">${v.sideTxt}</td>
      <td class="mono">${v.px}</td>
      <td class="mono">${fmtQty(v.orig)}</td>
      <td class="mono">${v.filledPct.toFixed(1)}%</td>
      <td><span class="t-st ${esc(String(v.st))}">${esc(v.stTxt)}</span></td>
      <td class="r">${v.open ? `<button class="t-btn" data-amend="${esc(o.id)}">${t('ord.reprice')}</button><button class="t-btn ghost" data-cancel="${esc(o.id)}">${t('ord.cancel')}</button>` : ''}</td>
    </tr>`;
}

function orderCardHtml(o) {
  const v = orderView(o);
  const tm = o.ts ? new Date(o.ts).toTimeString().slice(0, 8) : '-';
  return `<div class="t-ocard">
      <div class="t-oc-top"><b>${esc(pairSym(o.pairId))}</b><span class="t-sidetag ${sideCls(o.side)}">${v.sideTxt}</span><span class="t-sp"></span><span class="t-oc-st ${esc(v.st)}">${esc(v.stTxt)}</span></div>
      <div class="t-oc-grid">
        <div><span>${esc(t('t.price'))}</span><b>${v.px}</b></div>
        <div><span>${esc(t('t.qty'))}</span><b>${fmtQty(v.orig)}</b></div>
        <div><span>${esc(t('t.filled'))}</span><b>${v.filledPct.toFixed(0)}%</b></div>
        <div><span>${esc(t('t.time'))}</span><b>${tm}</b></div>
      </div>
      ${v.open ? `<div class="t-oc-act"><button class="t-btn" data-amend="${esc(o.id)}">${t('ord.reprice')}</button><button class="t-btn ghost" data-cancel="${esc(o.id)}">${t('ord.cancel')}</button></div>` : ''}
    </div>`;
}
function bindOrderActions(root) {
  for (const b of root.querySelectorAll('[data-cancel]')) b.onclick = () => cancelOrder(b.dataset.cancel);
  for (const b of root.querySelectorAll('[data-amend]')) b.onclick = () => openAmend(b.dataset.amend);
}
function renderOrders() {
  const tb = $('ordersBody');
  if (!tb) return;

  const list = myOrders.filter((o) => o.status === 'open').sort((a, b) => (b.ts || 0) - (a.ts || 0));
  tb.innerHTML = list.map(orderRowHtml).join('');
  if ($('ordersCards')) { $('ordersCards').innerHTML = list.map(orderCardHtml).join(''); bindOrderActions($('ordersCards')); }
  $('ordersEmpty').classList.toggle('hide', list.length > 0);
  if ($('tabOrders')) $('tabOrders').classList.toggle('is-empty', list.length === 0);
  bindOrderActions(tb);
  const nOpen = myOrders.filter((o) => o.status === 'open').length;
  const ob = document.querySelector('#bottomTabs button[data-tab="orders"]');
  if (ob) ob.textContent = `${t('tab.orders')} (${nOpen})`;
}

function openAmend(id) {
  const o = myOrders.find((x) => String(x.id) === String(id)); if (!o) return;
  const p = pairById(o.pairId); if (!p) return;
  const bd = Number(p.baseDecimals ?? 18);
  const rem = Number(o.remainingBaseQty) / 10 ** bd;
  openModal(t('ord.repriceTitle'), `
    <div class="md-sub">${esc(pairSym(o.pairId))} · <span class="side-tag ${sideCls(o.side)}">${o.side === 'buy' ? t('order.buy') : t('order.sell')}</span></div>
    <label class="md-l">${esc(t('ord.newPrice'))}</label>
    <div class="md-in"><input id="amPx" inputmode="decimal" value="${fmt(o.price, priceDp(p))}"><span>${esc(p.quoteSymbol || 'USDT')}</span></div>
    <label class="md-l">${esc(t('ord.newQty'))}</label>
    <div class="md-in"><input id="amQty" inputmode="decimal" value="${floorFix(rem, Math.min(8, bd))}"><span>${esc(p.baseSymbol || '')}</span></div>
    <p class="md-err" id="amErr"></p>
    <button class="submit" id="amGo">${esc(t('ord.confirm'))}</button>`);
  $('amGo').onclick = async () => {
    const err = $('amErr'); err.textContent = '';
    const px = Number($('amPx').value), qty = Number($('amQty').value);
    if (!(px > 0)) { err.textContent = t('order.badInput'); return; }
    if (!(qty > 0) || qty > rem * (1 + 1e-9)) { err.textContent = t('ord.badQty').replace('{n}', fmt(rem, 4)); return; }
    const lim = alignPrice(px, p, o.side === 'buy' ? 'down' : 'up');
    let qtyWei = parseUnits(floorFix(qty, Math.min(8, bd)), bd);

    try {
      const bk = await fetch(api(`/mixed-book?pairId=${o.pairId}`)).then((r) => r.json());
      const opp = o.side === 'buy' ? bk.asks?.[0]?.price : bk.bids?.[0]?.price;
      if (opp > 0 && (o.side === 'buy' ? px >= opp : px <= opp) && !window.confirm(t('ord.amendCrossAsk').replace('{p}', fmt(opp, priceDp(p))))) return;
    } catch {}
    if (qtyWei > BigInt(o.remainingBaseQty)) qtyWei = BigInt(o.remainingBaseQty);
    if (Math.abs(px - o.price) < 1e-15 && qtyWei === BigInt(o.remainingBaseQty)) { err.textContent = t('ord.samePx'); return; }
    const btn = $('amGo'); btn.disabled = true; btn.textContent = t('order.submitBusy');
    try {
      if (o.side === 'buy') {

        const od = await pub.readContract({ address: CONFIG.book, abi: bookAbi, functionName: 'getOrder', args: [BigInt(o.id)] });
        const need = await pub.readContract({ address: CONFIG.book, abi: parseAbi(['function requiredQuoteLock(uint256,uint256,uint256,uint16,uint16) view returns (uint256)']),
          functionName: 'requiredQuoteLock', args: [qtyWei, lim.num, lim.den, Math.max(Number(od.feeBps), Number(od.makerFeeBps)), od.buyTaxBps] });
        if (need > od.lockedQuote) await ensureAllowance(p.quote, need - od.lockedQuote);
      }
      const dl = BigInt(Math.floor(chainNow()) + TX_DEADLINE_SEC);
      await pub.simulateContract({ address: CONFIG.book, abi: bookAbi, functionName: 'amendOrder', args: [BigInt(o.id), lim.num, lim.den, qtyWei, dl], account });
      const hash = await sendContractTx({ address: CONFIG.book, abi: bookAbi, functionName: 'amendOrder', args: [BigInt(o.id), lim.num, lim.den, qtyWei, dl], account });
      closeModal();
      await trackTx(hash, { success: t('ord.amended') });
      await refreshOrders(); await refreshBalances().catch(() => {}); await refreshBook();
      if (view === 'account') renderAcctOrders();
    } catch (e) {
      err.textContent = txErrMsg(e, t('tx.failed'));
    } finally { btn.disabled = false; btn.textContent = t('ord.confirm'); }
  };
}

async function renderPairAssets() {
  const el = $('pairAssets'); if (!el) return;
  if (!account || !curPair) { el.innerHTML = `<p class="empty">${esc(t('pa.needWallet'))}</p>`; return; }
  const bs = curPair.baseSymbol || '', qs = curPair.quoteSymbol || 'USDT';
  const open = myOrders.filter((o) => o.status === 'open' && String(o.pairId) === String(curPair.pairId));
  const lockB = open.filter((o) => o.side === 'sell').reduce((a, o) => a + Number(o.remainingBaseQty) / 10 ** decimalsBase, 0);
  const lockQ = open.filter((o) => o.side === 'buy').reduce((a, o) => a + (Number(o.remainingBaseQty) / 10 ** decimalsBase) * o.price * (1 + (curPair.takerFeeBps ?? 30) / 10000), 0);
  let vB = 0, vQ = 0;
  if (CONFIG.vault) try {
    const [a, b] = await Promise.all([
      pub.readContract({ address: CONFIG.vault, abi: vaultAbi, functionName: 'availableOf', args: [account, BigInt(curPair.pairId), curPair.base] }),
      pub.readContract({ address: CONFIG.vault, abi: vaultAbi, functionName: 'availableOf', args: [account, BigInt(curPair.pairId), curPair.quote] }),
    ]);
    vB = Number(a) / 10 ** decimalsBase; vQ = Number(b) / 10 ** decimalsQuote;
  } catch {}
  const row = (sym, w, l, v, d) => `<div class="pa-row"><b>${esc(sym)}</b>
    <span><i>${esc(t('pa.wallet'))}</i>${fmt(w, d)}</span><span><i>${esc(t('pa.locked'))}</i>${fmt(l, d)}</span>${v > 0 ? `<span><i>${esc(t('pa.vault'))}</i>${fmt(v, d)}</span>` : ''}</div>`;
  el.innerHTML = row(bs, lastBal.pairId === curPair.pairId ? lastBal.base : 0, lockB, vB, 4) + row(qs, lastBal.pairId === curPair.pairId ? lastBal.quote : 0, lockQ, vQ, 2);
}

let lastBal = { base: 0, quote: 0, pairId: null };
async function refreshBalances() {
  if (!account || !curPair) return;
  const [b, q] = await Promise.all([
    readFresh({ address: curPair.base, abi: erc20Abi, functionName: 'balanceOf', args: [account] }),
    readFresh({ address: curPair.quote, abi: erc20Abi, functionName: 'balanceOf', args: [account] }),
  ]);
  const balBase = Number(await withSpare(curPair.base, b)) / 10 ** decimalsBase;
  const balQuote = Number(q) / 10 ** decimalsQuote;
  lastBal = { base: balBase, quote: balQuote, pairId: curPair.pairId };
  if ($('tabAssets') && !$('tabAssets').classList.contains('hide')) renderPairAssets();

  if ($('sbQuote')) $('sbQuote').textContent = fmt(balQuote, 2);
  if ($('sbBase')) $('sbBase').textContent = fmt(balBase, 4);
  if ($('sbBaseK')) $('sbBaseK').textContent = `${t('wallet.availPrefix')} ${curPair.baseSymbol || ''}`;
  const baseSym = curPair.baseSymbol || '', quoteSym = curPair.quoteSymbol || 'USDT';
  const locked = myOrders.filter((o) => o.status === 'open').reduce((s, o) => s + Number(o.remainingBaseQty) / 10 ** decimalsBase, 0);
  $('avail').textContent = side === 'buy' ? `${fmt(balQuote, 2)} ${quoteSym}` : `${fmt(balBase, 4)} ${baseSym}`;
  if ($('availM')) $('availM').textContent = $('avail').textContent;
  $('locked').textContent = `${fmt(locked, 4)} ${baseSym}`;
  updateSummary();
}

function isTakerOrder(price) {
  if (orderType === 'market') return true;
  if (!(price > 0)) return false;
  const bestAsk = book?.asks?.[0]?.price, bestBid = book?.bids?.[0]?.price;
  return side === 'buy' ? (bestAsk > 0 && price >= bestAsk) : (bestBid > 0 && price <= bestBid);
}

function balanceShortfall(price, qty) {
  if (!account || !curPair || lastBal.pairId !== curPair.pairId) return null;
  if (!(qty > 0)) return null;
  const EPS = 1e-6;
  if (side === 'buy') {
    if (!(price > 0)) return null;

    const feeBps = orderType === 'market' ? (curPair.takerFeeBps ?? 0) : Math.max(curPair.takerFeeBps ?? 0, curPair.makerFeeBps ?? 0);
    const need = price * qty * (1 + (feeBps + (curPair.buyTaxBps ?? 0)) / 10000);
    return need > lastBal.quote + EPS ? 'quote' : null;
  }
  return qty > lastBal.base + EPS * Math.max(1, lastBal.base) ? 'base' : null;
}

function updateSummary() {

  const price = orderType === 'market' ? (effPrice() || 0) : Number($('price').value || 0);
  const qty = Number($('qty').value || 0);
  const notional = price * qty;
  $('notional').textContent = notional ? fmt(notional, 2) : '-';

  const feeBps = isTakerOrder(price) ? (curPair?.takerFeeBps ?? 0) : (curPair?.makerFeeBps ?? 0);

  const xferTax = curPair?.taxProbed ? (curPair?.baseTransferTaxBps ?? 0) : 0;
  const buyTax = Math.max(curPair?.buyTaxBps ?? 0, curPair?.sdxBuyBps ?? 0) + xferTax;
  const sellTax = Math.max(curPair?.sellTaxBps ?? 0, curPair?.sdxSellBps ?? 0) + xferTax;
  const baseSym = curPair?.baseSymbol || '';
  const quoteSym = curPair?.quoteSymbol || 'USDT';

  const fee = (notional * feeBps) / 10000;
  $('feeView').textContent = notional ? `${fmt(fee, 4)} ${quoteSym} (${(feeBps / 100).toFixed(2)}%)` : '-';

  let pay = '-', get = '-';
  if (notional > 0) {
    if (side === 'buy') {

      pay = `${fmt(notional + fee, 6)} ${quoteSym}`;
      get = `${fmt(qty * (1 - buyTax / 10000), 6)} ${baseSym}`;
    } else {

      pay = `${fmt(qty, 6)} ${baseSym}`;
      get = `${fmt(notional * (1 - sellTax / 10000) - fee, 6)} ${quoteSym}`;
    }
  }
  $('youPay').textContent = pay;
  $('youGet').textContent = get;
  const note = $('estNote');
  if (note) note.textContent = notional > 0 ? t(orderType === 'market' ? 'order.estMarket' : 'order.estLimit') : '';

  {
    const sf = balanceShortfall(price, qty);
    const msgs = [t('order.insufficientQuote'), t('order.insufficientBase')];
    const cur = $('err').textContent;
    if (sf) setErr(t(sf === 'quote' ? 'order.insufficientQuote' : 'order.insufficientBase'));
    else if (msgs.includes(cur)) setErr('');
  }

  $('taxView').textContent =
    buyTax || sellTax
      ? `${t('tax.buy')} ${(buyTax / 100).toFixed(2)}% / ${t('tax.sell')} ${(sellTax / 100).toFixed(2)}%`
      : t('t.none');

  { const row = $('taxRow'), dst = $(buyTax || sellTax ? 'sumMain' : 'sumExtra'); if (row && dst && row.parentNode !== dst) dst.appendChild(row); }

  { const w = $('sdxWarn'); if (w) { w.hidden = !curPair?.sdxDeclared; w.textContent = curPair?.sdxDeclared ? t('order.sdxWarn') : ''; } }

  const ch = $('crossHint');
  if (ch) {
    let cross = false;
    if (orderType === 'limit' && price > 0) {
      const ba = bestAsk(), bb = bestBid();
      cross = side === 'buy' ? (ba > 0 && price >= ba) : (bb > 0 && price <= bb);
    }
    ch.textContent = cross ? t('order.crossNote') : '';
  }
}

function bestAsk() { return (book?.asks ?? [])[0]?.price || 0; }
function bestBid() { return (book?.bids ?? [])[0]?.price || 0; }

function effPrice() {
  const p = Number($('price').value || 0);
  if (p > 0) return p;
  return side === 'buy' ? bestAsk() : bestBid();
}

function linkPrice() {
  return orderType === 'market' ? effPrice() : Number($('price').value || 0);
}

function recalcTotalFromQty() {
  const p = linkPrice(), q = Number($('qty').value || 0);
  const tot = $('total');

  if (tot) { const v = p * q; tot.value = (p > 0 && q > 0) ? v.toFixed(v >= 1 ? 2 : 6).replace(/(\.\d*?[1-9])0+$|\.0+$/, '$1') : ''; }
  updateSummary();
}

function recalcQtyFromTotal() {
  const p = linkPrice(), tt = Number($('total').value || 0);

  if (p > 0 && tt > 0) $('qty').value = orderType === 'market' ? floorFix(tt / p, Math.min(8, decimalsBase)) : (tt / p).toFixed(Math.min(8, decimalsBase));
  else if (!(tt > 0)) $('qty').value = '';
  updateSummary();
}

function prefillPrice() {
  const el = $('price');
  if (!el || document.activeElement === el) return;
  if (orderType === 'market') return;
  if (Number(el.value) > 0) return;
  const ref = side === 'buy' ? (bestAsk() || bestBid()) : (bestBid() || bestAsk());
  if (ref > 0) { el.value = fmt(ref, priceDp()); recalcTotalFromQty(); }
}

function fillPriceFromBook(price) {
  if (!(price > 0)) return;
  $('price').value = fmt(price, priceDp());
  if (Number($('total').value) > 0 && !(Number($('qty').value) > 0)) recalcQtyFromTotal();
  else recalcTotalFromQty();
}

function cleanNumInput(el, maxDec) {
  const raw = el.value;

  if (!el.dataset.biBound) { el.dataset.biBound = '1'; el.addEventListener('beforeinput', () => { el.dataset.lastOk = el.value; }); }
  const bad = /-/.test(raw) ? 'num.noNegative' : /[eE]/.test(raw) ? 'num.noExp' : /[^0-9.,]/.test(raw) ? 'num.digitsOnly' : '';
  if (bad) { el.value = el.dataset.lastOk ?? ''; el.dataset.badKey = bad; el.dataset.badAt = String(Date.now()); return t(bad); }
  let msg = '';
  let v = raw.replace(/,/g, '.').replace(/(\..*)\./g, '$1');
  const m = v.match(/^(\d*)\.(\d*)$/);
  if (m && maxDec >= 0 && m[2].length > maxDec) {
    v = maxDec > 0 ? m[1] + '.' + m[2].slice(0, maxDec) : m[1];
    if (!msg) msg = maxDec > 0 ? t('num.maxDec').replace('{n}', String(maxDec)) : t('num.noDec');
  }
  if (v !== raw) el.value = v;
  el.dataset.lastOk = v;

  if (!msg && el.dataset.badKey && Date.now() - Number(el.dataset.badAt || 0) < 5000) msg = t(el.dataset.badKey);
  return msg;
}

function setErr(msg) {
  $('err').textContent = msg || '';
}

function refreshSubmitLabel() {
  const b = $('submit');
  if (!b) return;
  const sym = curPair?.baseSymbol || '';
  b.textContent = (side === 'buy' ? t('order.submitBuy') : t('order.submitSell')) + (sym ? ' ' + sym : '');
  b.classList.toggle('sell', side === 'sell');
}

function busyWatchdog(restore, setMsg, ms = 90000) {
  const id = setTimeout(() => { try { restore(); setMsg(t('order.stuckHint')); } catch {} }, ms);
  return () => clearTimeout(id);
}

const settleWithin = (p, ms = 15000) => Promise.race([Promise.resolve(p).catch(() => {}), new Promise((r) => setTimeout(r, ms))]);

const WBNB_ADDR = { 56: '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c', 97: '0xae13d989daC2f0dEbFf460aC112a837C89BAa7cd' }[CONFIG.chainId] || '';
const isWbnb = (a) => !!WBNB_ADDR && !!a && String(a).toLowerCase() === WBNB_ADDR.toLowerCase();
const wbnbAbi = parseAbi(['function deposit() payable', 'function withdraw(uint256 wad)']);
const BNB_GAS_RESERVE = 3n * 10n ** 15n;

async function nativeSpare() {
  if (!account) return 0n;
  try { const n = await pub.getBalance({ address: account }); return n > BNB_GAS_RESERVE ? n - BNB_GAS_RESERVE : 0n; } catch { return 0n; }
}

function aliasPairs(list) {
  if (!Array.isArray(list)) return list;
  for (const p of list) if (p && isWbnb(p.base) && p.baseSymbol !== 'BNB') { p.wrappedSymbol = p.baseSymbol; p.baseSymbol = 'BNB'; }
  return list;
}

async function withSpare(token, bal) { return isWbnb(token) ? bal + (await nativeSpare()) : bal; }

async function ensureWrapped(token, amount, say) {
  if (!isWbnb(token)) return;
  const have = await pub.readContract({ address: token, abi: erc20Abi, functionName: 'balanceOf', args: [account] });
  if (have >= amount) return;
  const need = amount - have;
  if ((await nativeSpare()) < need) throw Object.assign(new Error('bnb-short'), { userMsg: t('wrap.short') });
  try { (say || setErr)(t('wrap.wrapping')); } catch {}
  const h = await sendContractTx({ address: WBNB_ADDR, abi: wbnbAbi, functionName: 'deposit', args: [], value: need, account });
  await waitOk(h);
}

const NATIVE_TRADE = !!WBNB_ADDR && CONFIG.nativeTrade === true;
async function nativeMode(payToken, outToken, need) {
  if (!NATIVE_TRADE || !account) return null;
  if (isWbnb(payToken)) {
    const have = await pub.readContract({ address: payToken, abi: erc20Abi, functionName: 'balanceOf', args: [account] }).catch(() => 0n);
    if (have >= need) return null;
    return (await nativeSpare()) >= need ? { value: need } : null;
  }
  return isWbnb(outToken) ? { value: 0n } : null;
}

async function unwrapAllWbnb() {
  const bal = await pub.readContract({ address: WBNB_ADDR, abi: erc20Abi, functionName: 'balanceOf', args: [account] });
  if (bal <= 0n) return false;
  const h = await sendContractTx({ address: WBNB_ADDR, abi: wbnbAbi, functionName: 'withdraw', args: [bal], account });
  await waitOk(h);
  return true;
}

async function ensureAllowance(token, amount) {
  return ensureAllowanceTo(token, CONFIG.exchange, amount);
}

function orderMinMsg(qtyWei, notionalWei, minBaseQty, minNotional, price) {
  const sym = curPair.baseSymbol || '';
  const qs = curPair.quoteSymbol || 'USDT';
  const minQtyH = Number(minBaseQty) / 10 ** decimalsBase;
  const minNotH = Number(minNotional) / 10 ** decimalsQuote;

  if (qtyWei < minBaseQty) {
    return t('order.tooSmallQty').replace('{b}', fmtPx(minQtyH)).replace('{s}', sym);
  }
  if (notionalWei < minNotional) {
    const needQty = price > 0 ? Math.max(minQtyH, minNotH / price * 1.0001) : minQtyH;
    return t('order.tooSmall').replace('{n}', fmtPx(minNotH)).replace('{qs}', qs).replace('{b}', fmtPx(needQty)).replace('{s}', sym);
  }
  return '';
}

async function submitOrder() {
  setErr('');
  if (!account) return setErr(t('order.needWallet'));

  const price = Number($('price').value);
  const qty = Number($('qty').value);
  if (!(price > 0) || !(qty > 0)) return setErr(t('order.badInput'));
  if (!(await tradeDecOk(curPair))) return setErr(t('err.decMismatch'));
  await refreshBalances().catch(() => {});
  const sf = balanceShortfall(price, qty);
  if (sf) return setErr(t(sf === 'quote' ? 'order.insufficientQuote' : 'order.insufficientBase'));

  const lim = alignPrice(price, curPair, side === 'buy' ? 'down' : 'up');
  const { num, den } = lim;
  let qtyWei;
  try { qtyWei = inputToWei($('qty').value, decimalsBase); } catch { return setErr(t('order.badInput')); }
  if (qtyWei === 0n) return setErr(t('order.badInput'));

  const asks = book?.asks ?? [], bids = book?.bids ?? [];
  const crossDepth = side === 'buy'
    ? asks.filter((l) => l.price <= price).reduce((s, l) => s + l.qty, 0)
    : bids.filter((l) => l.price >= price).reduce((s, l) => s + l.qty, 0);

  const _minBaseQty = BigInt(curPair.minBaseQty ?? '0');
  const _minNotional = BigInt(curPair.minNotional ?? '0');
  const ceilNotional = (w) => (w * num + den - 1n) / den;
  const _notionalWei = ceilNotional(qtyWei);
  const restTooSmall = (w) => w < _minBaseQty || ceilNotional(w) < _minNotional;
  { const m = orderMinMsg(qtyWei, _notionalWei, _minBaseQty, _minNotional, price); if (m) return setErr(m); }

  const btn = $('submit');
  const prev = btn.textContent;
  btn.disabled = true;
  btn.textContent = t('order.submitBusy');
  const clearDog = busyWatchdog(() => { btn.disabled = false; btn.textContent = prev; refreshSubmitLabel(); }, setErr);

  try {

    let takeFirst = [], minTakeOut = 0n, planned = 0n, skippedRest = false;
    if (crossDepth > 0) {
      const plan = await planTake(side === 'buy', qtyWei, lim, curPair);

      if (plan.ok) { takeFirst = plan.refs; planned = plan.planned; minTakeOut = fullQtyMinOut(plan.minOut, plan.planned, qtyWei); }
      else if (plan.reason === 'self') {
        if (CONFIG.selfTradeCancel && plan.ownRefs?.length) {

          takeFirst = plan.ownRefs;
        } else {

          return setErr(t('order.selfTrade'));
        }
      } else if (!window.confirm(t('order.crossNoPlanAsk'))) {

        return setErr(t('order.crossNoPlan'));
      }
    }
    const restWei = qtyWei > planned ? qtyWei - planned : 0n;
    if (takeFirst.length && restWei > 0n && restTooSmall(restWei)) skippedRest = true;

    let need;
    if (side === 'buy') {
      const notional = (qtyWei * num + den - 1n) / den;
      const taxBps = BigInt(curPair.buyTaxBps ?? 0);
      const feeBps = BigInt(Math.max(Number(curPair.takerFeeBps ?? 0), Number(curPair.makerFeeBps ?? 0)));
      need = notional + (notional * (taxBps + feeBps) + 9999n) / 10000n + 1000n;
    } else {
      need = qtyWei;
    }
    const payTok = side === 'buy' ? curPair.quote : curPair.base;
    const nm = await nativeMode(payTok, side === 'buy' ? curPair.base : curPair.quote, need);
    if (!nm || nm.value === 0n) await ensureAllowance(payTok, need);
    const fn = nm ? 'placeOrderNative' : 'placeOrder';
    const value = nm ? nm.value : 0n;
    await ensureChainClock();
    const pp = { pairId: BigInt(curPair.pairId), side: side === 'buy' ? 0 : 1, qty: qtyWei, priceNum: num, priceDen: den,
      expiry: 0n, deadline: BigInt(Math.floor(chainNow()) + TX_DEADLINE_SEC), minTakeOut };

    if (takeFirst.length) {
      for (let attempt = 0; ; attempt++) {
        try {
          await pub.simulateContract({ address: CONFIG.exchange, abi: bookAbi, functionName: fn, args: [pp, takeFirst], account, value });
          break;
        } catch (e) {
          const msg = ((e?.shortMessage || '') + ' ' + (e?.message || '')).toLowerCase();
          if (!msg.includes('insufficientoutput') && !msg.includes('nothingfilled')) break;
          if (attempt >= 1) throw Object.assign(new Error('quotes moved'), { userMsg: t('order.quotesMoved') });
          const re = await planTake(side === 'buy', qtyWei, lim, curPair);
          if (!re.ok) { takeFirst = (CONFIG.selfTradeCancel && re.ownRefs?.length) ? re.ownRefs : []; pp.minTakeOut = 0n; break; }
          takeFirst = re.refs; pp.minTakeOut = fullQtyMinOut(re.minOut, re.planned, qtyWei);
        }
      }
    }
    const hash = await sendContractTx({ address: CONFIG.exchange, abi: bookAbi, functionName: fn, args: [pp, takeFirst], account, value });
    const rc = await trackTx(hash, { success: t(takeFirst.length ? 'tx.success' : 'tx.placed') });
    if (rc && rc.status !== 'success') throw Object.assign(new Error('place-reverted'), { userMsg: t('order.failGeneric') });
    $('qty').value = '';
    await settleWithin(Promise.all([refreshBook(), refreshOrders(), refreshBalances()]));
    if (skippedRest) setErr(t('order.restTooSmall') + ' ' + fmtPx(Number(_minNotional) / 10 ** decimalsQuote) + ' ' + (curPair.quoteSymbol || 'USDT'));
  } catch (e) {
    setErr(txErrMsg(e, t('order.failGeneric')));
  } finally {
    clearDog();
    btn.disabled = false;
    btn.textContent = prev;
    refreshSubmitLabel();
  }
}

function fullQtyMinOut(minOut, planned, qty) {
  if (!(minOut > 0n) || !(planned > 0n)) return 0n;
  return (minOut * qty) / planned;
}

async function cancelOrder(id) {
  if (!account) return;
  try {
    const hash = await sendContractTx({
      address: CONFIG.book, abi: bookAbi, functionName: 'cancelOrder', args: [BigInt(id)], account,
    });
    await trackTx(hash);
    await refreshOrders();
    await refreshBalances();
    await refreshBook();
  } catch (e) {
    setErr(txErrMsg(e, t('order.failGeneric')));
  }
}

async function executeTake(takerBuys, qtyWei, lim, limitPriceForReserve, pair = curPair, opts = {}) {
  let plan = await planTake(takerBuys, qtyWei, lim, pair, opts);
  if (!plan.ok) return { executed: false, reason: plan.reason };
  const outToken = takerBuys ? pair.base : pair.quote;

  const nm = await nativeMode(plan.payToken, outToken, plan.reserve);
  const fn = nm ? 'takeNative' : 'take';
  const payNative = !!nm && nm.value > 0n;
  const valueOf = (p) => (payNative ? p.reserve : 0n);

  if (!payNative && await ensureAllowanceTo(plan.payToken, CONFIG.exchange, plan.reserve)) {
    plan = await planTake(takerBuys, qtyWei, lim, pair, opts);
    if (!plan.ok) return { executed: false, reason: plan.reason };
  }

  for (let attempt = 0; ; attempt++) {
    try {
      await pub.simulateContract({ address: CONFIG.exchange, abi: bookAbi, functionName: fn, args: [plan.tp, plan.refs], account, value: valueOf(plan) });
      break;
    } catch (e) {
      const msg = ((e?.shortMessage || '') + ' ' + (e?.message || '')).toLowerCase();
      const stale = msg.includes('nothingfilled') || msg.includes('insufficientoutput');
      const expired = msg.includes('expired');
      if (!stale && !expired) break;
      if (expired) chainClockAt = 0;
      if (attempt >= 1) throw Object.assign(new Error('quotes moved'), { userMsg: t('order.quotesMoved') });
      plan = await planTake(takerBuys, qtyWei, lim, pair, opts);
      if (!plan.ok) return { executed: false, reason: plan.reason };
    }
  }

  let outBefore = null;
  if (!(nm && isWbnb(outToken))) {
    try { outBefore = await pub.readContract({ address: outToken, abi: erc20Abi, functionName: 'balanceOf', args: [account] }); } catch {}
  }
  if (payNative && (await nativeSpare()) < plan.reserve) throw Object.assign(new Error('bnb-short'), { userMsg: t('wrap.short') });
  const hash = await sendContractTx({ address: CONFIG.exchange, abi: bookAbi, functionName: fn, args: [plan.tp, plan.refs], account, value: valueOf(plan) });
  const rc = await trackTx(hash);
  if (rc?.status !== 'success') throw Object.assign(new Error('take-reverted'), { userMsg: t('order.noFill') });
  let received = null;
  if (outBefore !== null) {
    try {
      const after = await pub.readContract({ address: outToken, abi: erc20Abi, functionName: 'balanceOf', args: [account], blockNumber: rc.blockNumber });

      if (after >= outBefore && !(plan.selfCancel > 0)) received = after - outBefore;
    } catch {}
  }
  return { executed: true, hash, received };
}

async function planTake(takerBuys, qtyWei, lim, pair, opts = {}) {
  const [aRes, bRes] = await Promise.all([
    fetch(`${CONFIG.apiBase}/open-orders?pairId=${pair.pairId}`).then((r) => r.json()).catch(() => ({ orders: [] })),
    fetch(`${CONFIG.apiBase}/signed-quotes?pairId=${pair.pairId}`).then((r) => r.json()).catch(() => ({ quotes: [] })),
  ]);
  const wantMakerSide = takerBuys ? 'sell' : 'buy';
  const me = (account || '').toLowerCase();
  const limNum = BigInt(lim.num), limDen = BigInt(lim.den);
  const rawOk = (pn, pd) => takerBuys ? pn * limDen <= limNum * pd : pn * limDen >= limNum * pd;
  const lv = [];
  let selfSkipped = 0, selfCancel = 0;
  for (const o of aRes.orders ?? []) {
    if (o.side !== wantMakerSide) continue;
    const pn = BigInt(o.priceNum ?? 0), pd = BigInt(o.priceDen ?? 0);
    if (pd === 0n || !rawOk(pn, pd)) continue;
    const own = (o.owner || '').toLowerCase() === me;

    if (own && !CONFIG.selfTradeCancel) { selfSkipped++; continue; }
    if (own) selfCancel++;
    lv.push({ pn, pd, own, avail: own ? 0n : BigInt(o.remainingBaseQty), ref: { kind: 0, id: BigInt(o.id), q: EMPTY_QUOTE, sig: '0x' } });
  }
  for (const q of bRes.quotes ?? []) {
    if ((q.side === 1 ? 'sell' : 'buy') !== wantMakerSide) continue;
    const pn = BigInt(q.quote.priceNum), pd = BigInt(q.quote.priceDen);
    if (pd === 0n || !rawOk(pn, pd)) continue;
    if ((q.quote.maker || '').toLowerCase() === me) { selfSkipped++; continue; }
    lv.push({ pn, pd, avail: BigInt(q.availableBase), ref: { kind: 1, id: 0n, sig: q.signature, q: {
      maker: q.quote.maker, book: Number(q.quote.book), pairId: BigInt(q.quote.pairId), side: Number(q.quote.side), priceNum: pn, priceDen: pd,
      baseQty: BigInt(q.quote.baseQty), issuedAt: BigInt(q.quote.issuedAt), epoch: BigInt(q.quote.epoch ?? 0), expiry: BigInt(q.quote.expiry), salt: BigInt(q.quote.salt), postOnly: q.quote.postOnly === true } } });
  }

  if (!lv.some((x) => !x.own)) {
    const ownRefs = lv.filter((x) => x.own).sort((x, y) => { const a = x.pn * y.pd, b = y.pn * x.pd; return a === b ? 0 : ((a < b) === takerBuys ? -1 : 1); }).map((x) => x.ref);
    return { ok: false, reason: selfSkipped + selfCancel > 0 ? 'self' : 'empty', ownRefs };
  }

  lv.sort((x, y) => { const a = x.pn * y.pd, b = y.pn * x.pd; return a === b ? 0 : ((a < b) === takerBuys ? -1 : 1); });

  let need = qtyWei, planned = 0n, cut = lv.length;
  for (let i = 0; i < lv.length; i++) {
    if (need === 0n) { cut = opts.noBackup ? i : Math.min(lv.length, i + 10); break; }
    if (lv[i].own) continue;
    const take = lv[i].avail < need ? lv[i].avail : need;
    need -= take; planned += take;
  }
  const refs = lv.slice(0, cut).map((x) => x.ref);

  const payToken = takerBuys ? pair.quote : pair.base;

  let reserve;
  if (takerBuys) {
    const notional = (qtyWei * limNum + limDen - 1n) / limDen;
    const feeBps = BigInt(Math.floor(Number(pair?.takerFeeBps ?? 30)));
    const buyTax = BigInt(Math.floor(Number(pair?.buyTaxBps ?? 0)));
    reserve = notional + (notional * (feeBps + buyTax) + 9999n) / 10000n + 1000n;
  } else {
    reserve = qtyWei;
  }
  await ensureChainClock();
  const deadline = BigInt(Math.floor(chainNow()) + TX_DEADLINE_SEC);

  const xferTax = pair?.taxProbed ? Number(pair?.baseTransferTaxBps ?? 0) : 0;
  const buyTaxBps = Math.max(Number(pair?.buyTaxBps ?? 0), Number(pair?.sdxBuyBps ?? 0)) + xferTax;
  const sellTaxBps = Math.max(Number(pair?.sellTaxBps ?? 0), Number(pair?.sdxSellBps ?? 0)) + xferTax;
  const takerFee = Number(pair?.takerFeeBps ?? 0);
  const keepBps = BigInt(Math.max(0, Math.floor((10000 - (takerBuys ? buyTaxBps : sellTaxBps + takerFee)) * 0.99)));
  let minOut = (takerBuys
    ? (planned * keepBps) / 10000n
    : (((planned * limNum) / limDen) * keepBps) / 10000n) || 1n;
  if (opts.expectedGross != null && opts.slipBps != null) {
    const keepRaw = BigInt(Math.max(0, Math.floor(10000 - (takerBuys ? buyTaxBps : sellTaxBps + takerFee))));
    const strict = (BigInt(opts.expectedGross) * keepRaw * BigInt(10000 - Math.floor(opts.slipBps))) / 100000000n;
    if (strict > minOut) minOut = strict;
  }

  const maxPayIn = opts.maxPayIn != null ? BigInt(opts.maxPayIn) : reserve;
  const tp = { pairId: BigInt(pair.pairId), takerBuys, maxBaseQty: qtyWei, limitNum: limNum, limitDen: limDen, minTakerOut: fullQtyMinOut(minOut, planned, qtyWei) || 1n, deadline, minBaseFill: 0n, maxPayIn };
  return { ok: true, refs, tp, payToken, reserve, deadline, planned, minOut, selfSkipped, selfCancel };
}

async function marketTake() {
  setErr('');
  if (!account) return setErr(t('order.needWallet'));
  const qty = Number($('qty').value);
  if (!(qty > 0)) return setErr(t('order.badInput'));

  const takerBuys = side === 'buy';
  if (!(await tradeDecOk(curPair))) return setErr(t('err.decMismatch'));
  let qtyWei;
  try { qtyWei = inputToWei($('qty').value, decimalsBase); } catch { return setErr(t('order.badInput')); }
  if (qtyWei === 0n) return setErr(t('order.badInput'));

  const bestOpp = takerBuys ? book.asks?.[0]?.price : book.bids?.[0]?.price;
  if (!(bestOpp > 0)) return setErr(t('order.noBookForMarket'));
  await refreshBalances().catch(() => {});
  { const sf = balanceShortfall(bestOpp, qty); if (sf) return setErr(t(sf === 'quote' ? 'order.insufficientQuote' : 'order.insufficientBase')); }
  const effPrice = takerBuys ? bestOpp * (1 + MARKET_SLIP_BPS / 10000) : bestOpp * (1 - MARKET_SLIP_BPS / 10000);
  const lim = alignPrice(effPrice, curPair);

  const btn = $('submit');
  const prev = btn.textContent;
  btn.disabled = true;
  btn.textContent = t('order.submitBusy');
  const clearDog = busyWatchdog(() => { btn.disabled = false; btn.textContent = prev; refreshSubmitLabel(); }, setErr);
  try {
    const r = await executeTake(takerBuys, qtyWei, lim, effPrice);
    if (!r.executed) return setErr(r.reason === 'self' ? t('order.selfTrade') : t('order.noCrossable'));
    $('qty').value = ''; if ($('total')) $('total').value = '';
    await settleWithin(Promise.all([refreshBook(), refreshOrders(), refreshBalances(), refreshTrades()]));
  } catch (e) {
    setErr(txErrMsg(e, t('tx.failed')));
  } finally {
    clearDog();
    btn.disabled = false;
    btn.textContent = prev;
    refreshSubmitLabel();
  }
}

async function mmAllocated(token) {
  if (!CONFIG.settler || !account) return 0n;
  try { return BigInt(await pub.readContract({ address: CONFIG.settler, abi: guardBookAbi, functionName: 'allocated', args: [account, token] })); }
  catch { return 0n; }
}
async function ensureAllowanceTo(token, spender, need0) {
  await ensureWrapped(token, need0);

  const amount = spender === CONFIG.exchange ? need0 + (await mmAllocated(token)) : need0;
  const cur = await pub.readContract({ address: token, abi: erc20Abi, functionName: 'allowance', args: [account, spender] });
  if (cur >= amount) return false;
  setErr(t('order.approving'));

  let hash = null, rcpt = null, sendErr = null, stop = false;
  const sending = sendContractTx({
    address: token, abi: erc20Abi, functionName: 'approve', args: [spender, amount], account,
  }).then((h) => { hash = h; }, (e) => { sendErr = e; });
  const sawAllowance = (async () => {
    const t0 = Date.now();
    while (!stop && Date.now() - t0 < 600_000) {
      await new Promise((r) => setTimeout(r, 2500));
      if (stop) return false;
      try {
        const now = await pub.readContract({ address: token, abi: erc20Abi, functionName: 'allowance', args: [account, spender] });
        if (now >= amount) return true;
      } catch {}
    }
    return false;
  })();
  await Promise.race([sending, sawAllowance]);
  stop = true;
  if (sendErr) throw sendErr;
  if (hash) rcpt = await waitOk(hash);
  else await new Promise((r) => setTimeout(r, 3000));
  setErr(t('order.approveSync'));
  const until = Date.now() + 20_000;
  while (Date.now() < until) {
    try {
      const head = await pub.getBlockNumber();
      if (!rcpt || head >= rcpt.blockNumber + 2n) {
        const now = await pub.readContract({ address: token, abi: erc20Abi, functionName: 'allowance', args: [account, spender], blockNumber: head });
        if (now >= amount) break;
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 700));
  }
  setErr('');
  return true;
}

let swapSide = 'buy';
let swapSlipBps = 100;
let swapPair = null;
let swapBook = { bids: [], asks: [] };
let _swapBookPair = null;

function initSwap() {
  const sel = $('swapToken');
  if (sel && pairs.length) {
    const cur = sel.value || (swapPair && swapPair.pairId);
    sel.innerHTML = pairs.map((p) => `<option value="${esc(p.pairId)}">${esc(p.baseSymbol)} / USDT</option>`).join('');
    if (cur && pairs.some((p) => p.pairId === cur)) sel.value = cur;
    swapPair = pairs.find((p) => p.pairId === sel.value) ?? pairs[0];
  } else if (pairs.length && !swapPair) {
    swapPair = pairs[0];
  }
  renderSwapSide();
  setSwapErr('');
  swapPreview();
}

function renderSwapSide() {
  for (const b of document.querySelectorAll('#swapSideTabs button')) b.classList.toggle('on', b.dataset.sside === swapSide);
  const sym = swapPair?.baseSymbol || '—';
  if ($('swapPayLabel')) $('swapPayLabel').textContent = swapSide === 'buy' ? 'USDT' : sym;
  if ($('swapGetLabel')) $('swapGetLabel').textContent = swapSide === 'buy' ? sym : 'USDT';
  if ($('swapSubmit')) $('swapSubmit').textContent = swapSide === 'buy' ? t('swap.btnBuy') : t('swap.btnSell');
  if ($('swapFlip')) $('swapFlip').title = t('swap.flip');
  for (const b of document.querySelectorAll('#swapSlip button')) b.classList.toggle('on', Number(b.dataset.slip) === swapSlipBps);
  refreshSwapBal();
  renderSwapRecent();
}

let swapPayBal = 0, swapBalLoaded = false;

let swapBalAt = 0;
async function refreshSwapBal(silent) {
  const el = $('swapPayBal'); if (!el) return;
  if (!silent) { swapPayBal = 0; swapBalLoaded = false; el.innerHTML = ''; }
  if (!account || !swapPair) return;
  try {
    const buy = swapSide === 'buy';
    const tok = buy ? (CONFIG.quoteToken || swapPair.quote) : swapPair.base;
    const dec = buy ? await usdtDecimals() : Number(swapPair.baseDecimals ?? 18);
    const bal = await readFresh({ address: tok, abi: erc20Abi, functionName: 'balanceOf', args: [account] });
    swapPayBal = Number(await withSpare(tok, bal)) / 10 ** dec;
    swapBalLoaded = true; swapBalAt = Date.now();
    swapPreview();
    el.innerHTML = `${esc(t('pool.bal').replace('{n}', fmt(swapPayBal, buy ? 2 : 4)))} <a class="bal-max" id="swapMax">${esc(t('ui.max'))}</a>`;
  } catch { if (!silent) el.innerHTML = ''; }
}

async function loadSwapBook() {
  if (!swapPair) return;
  if (_swapBookPair !== swapPair.pairId) swapBook = { bids: [], asks: [] };
  try {
    const r = await fetch(api(`/mixed-book?pairId=${swapPair.pairId}`)).then((x) => x.json());
    swapBook = { bids: r.bids ?? [], asks: r.asks ?? [] };
    _swapBookPair = swapPair.pairId;
  } catch {}
}

function walkSwap(sideBuy, amount, bids, asks) {
  const levels = sideBuy ? asks : bids;
  if (!levels.length || !(amount > 0)) return null;
  let base = 0, quote = 0, worst = 0, rem = amount, insufficient = false;
  if (sideBuy) {
    for (const lv of levels) {
      const cost = lv.price * lv.qty;
      if (rem >= cost) { base += lv.qty; quote += cost; rem -= cost; worst = lv.price; }
      else { base += rem / lv.price; quote += rem; worst = lv.price; rem = 0; break; }
    }
    if (rem > 1e-9) insufficient = true;
  } else {
    for (const lv of levels) {
      const take = Math.min(lv.qty, rem);
      base += take; quote += take * lv.price; worst = lv.price; rem -= take;
      if (rem <= 1e-9) { rem = 0; break; }
    }
    if (rem > 1e-9) insufficient = true;
  }
  if (!(base > 0)) return null;

  let used = 0, srcM = false, srcB = false;
  for (const lv of levels) { if (!(sideBuy ? lv.price <= worst * (1 + 1e-12) : lv.price >= worst * (1 - 1e-12))) break; used++; const sr = lv.src || 'onchain'; if (sr.includes('signed')) srcM = true; if (sr.includes('onchain')) srcB = true; }
  return { base, quote, avg: quote / base, best: levels[0].price, worst, impact: levels[0].price > 0 ? Math.abs(quote / base - levels[0].price) / levels[0].price : 0, insufficient, levels: used, src: srcM && srcB ? 'both' : srcM ? 'mm' : 'book' };
}

const _swapFmt = (n, d) => Number(n).toLocaleString('en-US', { maximumFractionDigits: d });

let swapPreviewSeq = 0;
async function swapPreview() {
  const seq = ++swapPreviewSeq;
  const amt = Number($('swapPay') && $('swapPay').value);
  if ($('swapSubmit')) $('swapSubmit').disabled = !!(amt > 0 && swapBalShort(amt));

  if (amt > 0 && swapBalShort(amt) && Date.now() - swapBalAt > 3000) { swapBalAt = Date.now(); refreshSwapBal(true); }
  const g = $('swapGet'), st = $('swapStats');
  if (!swapPair || !(amt > 0)) {
    if (g) g.value = '';
    if (st) { st.hidden = false; st.innerHTML = `<div class="swap-note">${t('swap.enterAmount')}</div>`; }
    return;
  }
  await loadSwapBook();
  if (seq !== swapPreviewSeq) return;
  const r = walkSwap(swapSide === 'buy', amt, swapBook.bids, swapBook.asks);
  if (!r) {
    if (g) g.value = '';
    if (st) { st.hidden = false; st.innerHTML = `<div class="swap-warn">${t('swap.noLiq')}</div>`; }
    return;
  }
  const getSym = swapSide === 'buy' ? (swapPair.baseSymbol || '') : 'USDT';
  const feeBps = Number(swapPair.takerFeeBps ?? 30);
  const short = swapBalShort(amt);

  const xferTax = swapPair.taxProbed ? Number(swapPair.baseTransferTaxBps ?? 0) : 0;
  const getAmt = (swapSide === 'buy' ? r.base : r.quote) * swapKeepBps(swapPair, swapSide === 'buy') / 10000;
  const minGet = getAmt * (1 - swapSlipBps / 10000);
  if (g) g.value = _swapFmt(getAmt, 6);
  if (st) {
    st.hidden = false;
    st.innerHTML =
      `<div><span>${t('swap.avgPrice')}</span><b>${_swapFmt(r.avg, 8)} USDT</b></div>` +
      `<div><span>${t('swap.impact')}</span><b class="${r.impact > 0.05 ? 'swap-hi' : ''}">${(r.impact * 100).toFixed(2)}%</b></div>` +
      `<div><span>${t('swap.minGet')}</span><b>${_swapFmt(minGet, 6)} ${esc(getSym)}</b></div>` +
      (swapSide === 'buy' ? `<div><span>${t('swap.maxPay')}</span><b>${_swapFmt(swapMaxPay(r, swapPair), 6)} USDT</b></div>` : '') +
      `<div><span>${t('swap.route')}</span><b>${esc(t('swap.routeVal').replace('{n}', String(r.levels)).replace('{src}', t(r.src === 'both' ? 'swap.srcBoth' : r.src === 'mm' ? 'swap.srcMm' : 'swap.srcBook')))}</b></div>` +
      `<div><span>${t('swap.fee')}</span><b>${(feeBps / 100).toFixed(2)}%</b></div>` +
      (xferTax > 0 ? `<div><span>${t('swap.transferTax')}</span><b class="swap-hi">${(xferTax / 100).toFixed(2)}%</b></div>` : (!swapPair.taxProbed ? `<div class="swap-note">${t('swap.taxUnknown')}</div>` : '')) +
      (r.insufficient ? `<div class="swap-warn">${t('swap.insufficient')}</div>` : '') +
      (short ? `<div class="swap-warn">${esc(short)}</div>` : '') +
      `<div class="swap-note">${t('order.estMarket')}</div>`;
  }
}

function swapMaxPay(r, pair, amt) {
  const fee = Number(pair?.takerFeeBps ?? 30), tax = Number(pair?.buyTaxBps ?? 0);
  const spend = amt != null ? Math.min(amt, r.quote) : r.quote;
  return spend * (1 + (fee + tax) / 10000) * (1 + swapSlipBps / 10000);
}

function swapKeepBps(pair, buy) {
  const xfer = pair?.taxProbed ? Number(pair?.baseTransferTaxBps ?? 0) : 0;
  const tax = buy ? Math.max(Number(pair?.buyTaxBps ?? 0), Number(pair?.sdxBuyBps ?? 0))
    : Math.max(Number(pair?.sellTaxBps ?? 0), Number(pair?.sdxSellBps ?? 0)) + Number(pair?.takerFeeBps ?? 0);
  return Math.max(0, 10000 - xfer - tax);
}

function swapBalShort(amt) {
  if (!account || !swapBalLoaded || !swapPair) return '';
  const buy = swapSide === 'buy';
  const feeBps = Number(swapPair.takerFeeBps ?? 30);
  const need = buy ? amt * (1 + feeBps / 10000) : amt;
  if (need <= swapPayBal * (1 + 1e-9)) return '';
  return buy
    ? t('swap.balShort').replace('{sym}', 'USDT').replace('{n}', fmt(swapPayBal, 2)).replace('{fee}', (feeBps / 100).toFixed(2))
    : t('swap.balShortSell').replace('{sym}', swapPair.baseSymbol || '').replace('{n}', fmt(swapPayBal, 4));
}

async function doSwap() {
  setSwapErr('');
  if (!account) return setSwapErr(t('order.needWallet'));
  if (!swapPair) return setSwapErr(t('swap.selectToken'));
  if (!(await pairDecOk(swapPair))) return setSwapErr(t('err.decMismatch'));
  const amt = Number($('swapPay').value);
  if (!(amt > 0)) return setSwapErr(t('swap.badAmount'));
  if (swapBalShort(amt)) await refreshSwapBal(true);
  { const short = swapBalShort(amt); if (short) return setSwapErr(short); }
  await loadSwapBook();
  const r = walkSwap(swapSide === 'buy', amt, swapBook.bids, swapBook.asks);
  if (!r) return setSwapErr(t('swap.noLiq'));

  const takerBuys = swapSide === 'buy';
  const bd = Number(swapPair.baseDecimals ?? 18);
  const slip = swapSlipBps / 10000;

  const effPrice = takerBuys ? r.worst * (1 + slip) : r.worst * (1 - slip);
  const lim = alignPrice(effPrice, swapPair);

  const baseAmt = takerBuys ? r.base : amt;
  const qtyWei = parseUnits(baseAmt.toFixed(Math.min(bd, 8)), bd);

  const btn = $('swapSubmit'); const prev = btn.textContent;
  btn.disabled = true; btn.textContent = t('swap.submitting');
  const restoreSwap = () => { btn.disabled = false; btn.textContent = swapSide === 'buy' ? t('swap.btnBuy') : t('swap.btnSell'); };
  const clearDog = busyWatchdog(restoreSwap, setSwapErr);
  try {
    const qd = Number(swapPair.quoteDecimals ?? 18);
    const gross = takerBuys ? qtyWei : parseUnits(r.quote.toFixed(Math.min(qd, 8)), qd);

    const maxPayIn = takerBuys ? parseUnits(swapMaxPay(r, swapPair, amt).toFixed(Math.min(qd, 8)), qd) : qtyWei;
    const res = await executeTake(takerBuys, qtyWei, lim, effPrice, swapPair, { expectedGross: gross, slipBps: swapSlipBps, noBackup: true, maxPayIn });
    if (!res.executed) return setSwapErr(res.reason === 'self' ? t('order.selfTrade') : t('swap.noLiq'));
    const gotDec = takerBuys ? bd : qd;
    const got = res.received != null ? Number(res.received) / 10 ** gotDec : (takerBuys ? r.base : r.quote);
    addSwapRecent({ ts: Date.now(), side: swapSide, pay: amt, paySym: takerBuys ? 'USDT' : (swapPair.baseSymbol || ''),
      get: got, getSym: takerBuys ? (swapPair.baseSymbol || '') : 'USDT', hash: res.hash || '' });
    $('swapPay').value = ''; if ($('swapGet')) $('swapGet').value = '';
    setSwapErr(t('swap.done'), true);
    swapPreview();
    settleWithin(refreshSwapBal(true));
  } catch (e) {
    setSwapErr(txErrMsg(e, t('tx.failed')));
  } finally {
    clearDog();
    restoreSwap();
  }
}

const swapKey = () => `sordex.swaps.${(account || '').toLowerCase()}`;
function getSwapRecent() { try { return JSON.parse(localStorage.getItem(swapKey()) || '[]'); } catch { return []; } }
function addSwapRecent(x) {
  const a = [x, ...getSwapRecent()].slice(0, 5);
  try { localStorage.setItem(swapKey(), JSON.stringify(a)); } catch {}
  renderSwapRecent();
}
function renderSwapRecent() {
  const box = $('swapRecent'), el = $('swapRecentList'); if (!box || !el) return;
  const a = account ? getSwapRecent() : [];
  box.hidden = a.length === 0;
  el.innerHTML = a.map((x) => `<div class="sr-row">
    <span class="side-tag ${sideCls(x.side)}">${x.side === 'buy' ? t('swap.buy') : t('swap.sell')}</span>
    <span class="sr-amt">${_swapFmt(x.pay, 6)} ${esc(x.paySym)} → ${_swapFmt(x.get, 6)} ${esc(x.getSym)}</span>
    <span class="sr-t">${esc(fmtTime(x.ts))}</span>
    ${x.hash ? `<a class="sr-link" href="${esc(bscscanTx(x.hash))}" target="_blank" rel="noopener">${esc(short(x.hash))}</a>` : ''}
  </div>`).join('');
}

function setSwapErr(msg, ok) {
  const el = $('swapErr'); if (!el) return;
  el.textContent = msg || ''; el.hidden = !msg; el.className = 'swap-err' + (ok ? ' ok' : '');
}

function bindSwap() {
  if ($('swapToken')) $('swapToken').addEventListener('change', () => {
    swapPair = pairs.find((p) => p.pairId === $('swapToken').value) ?? swapPair;
    renderSwapSide(); setSwapErr(''); swapPreview();
  });
  if ($('swapPay')) $('swapPay').addEventListener('input', (e) => {

    const msg = cleanNumInput(e.target, swapSide === 'buy' ? 6 : Math.min(8, Number(swapPair?.baseDecimals ?? 18)));
    setSwapErr(msg);
    swapPreview();
  });
  for (const b of document.querySelectorAll('#swapSideTabs button')) b.onclick = () => { swapSide = b.dataset.sside; renderSwapSide(); setSwapErr(''); swapPreview(); };
  for (const b of document.querySelectorAll('#swapSlip button')) b.onclick = () => { swapSlipBps = Number(b.dataset.slip); renderSwapSide(); swapPreview(); };
  if ($('swapFlip')) $('swapFlip').onclick = () => { swapSide = swapSide === 'buy' ? 'sell' : 'buy'; renderSwapSide(); setSwapErr(''); swapPreview(); };
  if ($('swapSubmit')) $('swapSubmit').onclick = () => doSwap();

  if ($('depthGroup')) $('depthGroup').addEventListener('change', (e) => {
    depthStep = Number(e.target.value);
    renderBook();
  });

  document.addEventListener('click', (e) => {
    if (e.target.closest('#swapMax') && $('swapPay')) {

      const fee = Number(swapPair?.takerFeeBps ?? 30) / 10000;
      $('swapPay').value = swapSide === 'buy' ? floorFix(swapPayBal / (1 + fee), 2) : floorFix(swapPayBal, 4);
      swapPreview();
    }
  });
}

const ROUTES = {
  home: 'viewHome', markets: 'viewMarkets', token: 'viewToken', info: 'viewInfo',
  trade: 'viewTrade', swap: 'viewSwap', pool: 'viewPool', mm: 'viewMM', referral: 'viewReferral', notfound: 'viewNotFound',
  account: 'viewAccount',
};
let view = 'home';
let marketDim = 'volume';
let pendingSide = null;
let tradeMktDim = 'volume';

function parseRoute() {
  if (/^\/(m\/)?mm\/?$/.test(location.pathname || '')) { try { history.replaceState(history.state, '', location.pathname.replace(/mm\/?$/, 'pool/api') + location.search); } catch {} }
  const path = location.pathname || '/';
  const base = (path === '/m' || path.startsWith('/m/')) ? '/m' : '';
  const rest = base ? (path.slice(base.length) || '/') : path;
  const seg = rest.split('/').filter(Boolean);
  return { base, name: seg[0] || 'home', arg: seg[1] || null };
}

function pairSlug(pairId) {
  const p = pairs.find((x) => String(x.pairId) === String(pairId)) || allPairs.find((x) => String(x.pairId) === String(pairId));
  return p?.base || String(pairId);
}

function pairIdFromSlug(slug) {
  if (!slug) return null;
  if (/^0x[0-9a-fA-F]{40}$/.test(slug)) {
    const s = slug.toLowerCase();
    const p = pairs.find((x) => (x.base || '').toLowerCase() === s) || allPairs.find((x) => (x.base || '').toLowerCase() === s);
    return p ? String(p.pairId) : null;
  }
  return String(slug);
}

function navTo(path) {
  const { base } = parseRoute();

  path = String(path).replace(/^\/(trade|token|info)\/([^/?#]+)/, (m, v, slug) => (/^0x/i.test(slug) ? m : `/${v}/${pairSlug(slug)}`));
  history.pushState({}, '', (base && path[0] === '/') ? base + path : path);
  router();
}

async function router() {
  let { base, name, arg } = parseRoute();

  if (name === 'list') {
    history.replaceState({}, '', (base ? base : '') + '/pool');
    return router();
  }

  if (name === 'referral') {
    history.replaceState({}, '', (base ? base : '') + '/');
    return router();
  }

  let pid = null;
  if ((name === 'trade' || name === 'token' || name === 'info') && arg) {
    pid = pairIdFromSlug(arg);
    if (pairs.length && pid && !/^0x/i.test(arg)) {
      const slug = pairSlug(pid);
      if (/^0x/i.test(slug)) history.replaceState({}, '', `${base || ''}/${name}/${slug}`);
    }
  }

  view = (ROUTES[name] && name !== 'notfound') ? name : 'notfound';
  document.body.className = document.body.className.replace(/\bv-[a-z]+\b/g, '').trim() + ' v-' + view;
  for (const [k, id] of Object.entries(ROUTES)) {
    const el = $(id); if (el) el.hidden = k !== view;
  }
  const navKey = view === 'token' ? 'markets' : view;
  for (const a of document.querySelectorAll('.nav a, .mnav a, .dw-menu a')) {
    a.classList.toggle('active', a.dataset.view === navKey);
  }

  const navEl = $('nav');
  if (navEl) navEl.classList.remove('open');
  closeDrawer();
  window.scrollTo({ top: 0 });
  if (view === 'home') renderHome();
  else if (view === 'markets') refreshMarkets();
  else if (view === 'token') {

    if (arg && pairsLoaded && !pairs.some((p) => String(p.pairId) === String(pid))) showNotFound();
    else if (pairs.length || !arg) Promise.resolve(renderToken(pid)).finally(setTitle);
  }
  else if (view === 'info') { if (pairsLoaded || !arg) renderInfoPage(pid); }
  else if (view === 'trade') {
    if (arg) {
      if (pairs.length) {
        if ($('pairSel')) $('pairSel').value = pid;
        await selectPair(pid);
        if (curPair && $('pairSel')) $('pairSel').value = curPair.pairId;

        if (curPair && pairSlug(curPair.pairId).toLowerCase() !== String(arg).toLowerCase()) history.replaceState({}, '', `${base || ''}/trade/${pairSlug(curPair.pairId)}`);
      }
    }
    else if (!curPair && pairs.length) await selectPair(pairs[0].pairId);
    if (pendingSide) { const b = document.querySelector(`#sideTabs button[data-side="${pendingSide}"]`); pendingSide = null; if (b) b.click(); }
    syncTradeFav();

    applyChartCollapsed();
    requestAnimationFrame(() => drawChart());

    if (!_marketCache) { fetchMarketData().then(() => renderBook()); }
    else renderBook();

    if (account && curPair && !arg) { refreshBalances().catch(() => {}); refreshOrders(); refreshTrades(); }
  }
  else if (view === 'swap') initSwap();
  else if (view === 'pool') initPool(arg || 'list');
  else if (view === 'account') initAccount();
  else if (view === 'mm') initMM();
  else if (view === 'referral') refreshReferral();
  setTitle();
}

const scrollToView = (v) => navTo('/' + (v === 'home' ? '' : v));

let _marketCache = null;
async function fetchMarketData() {
  const [tk, pr] = await Promise.all([
    fetch(api('/public/tickers')).then((r) => r.json()).catch(() => []),
    fetch(api('/pairs')).then((r) => r.json()).then(aliasPairs).catch(() => []),
  ]);
  const byId = {};
  for (const p of pr) byId[String(p.pairId)] = p;

  const completeIds = new Set(visiblePairs(pr.filter((p) => p.listingComplete === true)).map((p) => String(p.pairId)));
  const rows = [];
  for (const tkr of tk) {
    if (!completeIds.has(String(tkr.pool_id))) continue;
    const p = byId[String(tkr.pool_id)] || {};
    rows.push({
      pairId: String(tkr.pool_id),

      sym: `${p.baseSymbol || tkr.base_currency || '?'}/${p.quoteSymbol || tkr.target_currency || 'USDT'}`,
      baseSym: p.baseSymbol || tkr.base_currency || '?',
      logo: p.logo || null, displayName: p.displayName || null,
      price: Number(tkr.last_price) || 0,
      changePct: tkr.price_change_ready === false ? null : (Number(tkr.price_change_percent) || 0),
      high: Number(tkr.high) || 0, low: Number(tkr.low) || 0,
      vol: Number(tkr.target_volume) || 0,
      feeBps: p.takerFeeBps ?? 10, openOrders: Number(p.openOrders ?? 0),
      isOpen: p.isOpen !== false, openTime: Number(p.openTime ?? 0), paused: p.paused === true,
    });
  }
  if (!rows.length && pr.length) {
    for (const p of pr) { if (!completeIds.has(String(p.pairId))) continue; rows.push({
      pairId: String(p.pairId), sym: `${p.baseSymbol || '?'}/${p.quoteSymbol || 'USDT'}`, baseSym: p.baseSymbol || '?',
      logo: p.logo || null, displayName: p.displayName || null, price: 0, changePct: null, vol: 0,
      feeBps: p.takerFeeBps ?? 10, openOrders: Number(p.openOrders ?? 0), isOpen: p.isOpen !== false, openTime: Number(p.openTime ?? 0), paused: p.paused === true,
    }); }
  }
  _marketCache = rows;
  return rows;
}

let mktSort = null;
function sortMarket(rows, dim) {
  let a = rows.slice();
  if (dim === 'fav') { const f = getFavs(); a = a.filter((r) => f.has(String(r.pairId))); dim = 'volume'; }
  if (dim === 'gainers') a.sort((x, y) => (y.changePct ?? -Infinity) - (x.changePct ?? -Infinity));
  else if (dim === 'new') a.sort((x, y) => Number(y.pairId) - Number(x.pairId));
  else if (dim === 'all') a.sort((x, y) => Number(x.pairId) - Number(y.pairId));
  else a.sort((x, y) => y.vol - x.vol);
  return a;
}
function applyMktSort(rows) {
  if (!mktSort) return rows;
  const k = mktSort.key, d = mktSort.dir;
  return rows.slice().sort((x, y) => ((x[k] ?? -Infinity) - (y[k] ?? -Infinity)) * d);
}

function logoHtml(row) {
  const letter = esc((row.baseSym || '?').slice(0, 1).toUpperCase());
  const img = row.logo
    ? `<img class="mk-logo" src="${esc(row.logo)}" referrerpolicy="no-referrer" loading="lazy" data-logo-fb="1">`
    : '';
  return `${img}<span class="mk-logo mk-logo-fb"${row.logo ? ' style="display:none"' : ''}>${letter}</span>`;
}

document.addEventListener('error', (e) => {
  const img = e.target;
  if (!(img instanceof HTMLImageElement) || !img.dataset.logoFb) return;
  img.style.display = 'none';
  const fb = img.nextElementSibling;
  if (fb) fb.style.display = 'inline-flex';
}, true);

function renderMarketRows(rows, tbodyId) {
  const tb = $(tbodyId);
  if (!tb) return;

  tb.innerHTML = rows.map((r) => {
    const { txt: chg, cls: chgCls } = chgView(r.changePct);
    const [base, quote] = r.sym.split('/');
    const soon = r.paused ? ` <span class="mk-soon mk-paused">${esc(t('mkt.paused'))}</span>` : r.isOpen ? '' : ` <span class="mk-soon">${esc(t('mkt.notOpen'))}</span>`;
    return `<tr data-token="${esc(r.pairId)}">
      <td class="m-pc">${logoHtml(r)}<span class="m-pn"><span><b>${esc(base)}</b><i>/${esc(quote || 'USDT')}</i>${soon}</span><em>Vol ${fmtCompact(r.vol)}</em></span></td>
      <td class="m-px">${fmtPx(r.price)}</td>
      <td class="m-chgc"><span class="m-chg ${chgCls}">${chg}</span></td>
      <td class="m-vol">${fmt(r.vol, 2)} USDT</td>
      <td class="m-trend">${sparkSlot(r.pairId)}</td>
      <td class="m-fee">${(r.feeBps / 100).toFixed(2)}%</td>
      <td class="m-act"><button class="m-trade" data-trade="${esc(r.pairId)}">${esc(t('nav.trade'))}</button></td>
    </tr>`;
  }).join('');
  for (const row of tb.querySelectorAll('tr[data-token]')) {
    row.onclick = (e) => {
      const tbtn = e.target.closest('[data-trade]');
      if (tbtn) { navTo('/trade/' + tbtn.dataset.trade); return; }
      navPair(row.dataset.token);
    };
  }
  fillSparks(tb, rows);
}

const _sparkCache = new Map();

function sparkSlot(pairId) {
  const s = _sparkCache.get(String(pairId));
  if (!s || s.length < 2) return '<span class="mk-spark-ph">-</span>';
  return sparkSvg(s);
}

function sparkSvg(series) {
  const w = 70, h = 24, pad = 2;
  const lo = Math.min(...series), hi = Math.max(...series);
  const span = hi - lo || 1;
  const x = (i) => pad + (i / (series.length - 1)) * (w - pad * 2);
  const y = (v) => h - pad - ((v - lo) / span) * (h - pad * 2);
  const pts = series.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const up = series[series.length - 1] >= series[0];
  const color = up ? 'var(--buy)' : 'var(--sell)';
  return `<svg class="mk-spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true">
    <polyline points="${pts}" fill="none" stroke="${color}" stroke-width="1.2" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
}

async function fillSparks(tbody, rows) {
  const todo = rows.slice(0, 10).filter((r) => !_sparkCache.has(String(r.pairId)));
  for (const r of rows.slice(0, 10)) {
    const td = tbody.querySelector(`tr[data-token="${r.pairId}"] td .mk-spark-ph, tr[data-token="${r.pairId}"] td .mk-spark`);
    if (td && _sparkCache.has(String(r.pairId))) td.outerHTML = sparkSlot(r.pairId);
  }
  for (const r of todo) {
    try {
      const res = await fetch(`${CONFIG.apiBase}/candles?pairId=${r.pairId}&limit=30&bucketBlocks=120`);
      const j = await res.json();
      const series = (j.candles ?? []).map((k) => Number(k.c)).filter((v) => Number.isFinite(v));
      _sparkCache.set(String(r.pairId), series);
      const cell = tbody.querySelector(`tr[data-token="${r.pairId}"] .mk-spark-ph`);
      if (cell) cell.outerHTML = sparkSlot(r.pairId);
    } catch {
      _sparkCache.set(String(r.pairId), []);
    }
  }
}

let homeDim = 'volume';
async function renderHome() {
  const all = await fetchMarketData();
  renderHomeList(all);
  const hr = $('homeRecommend'); if (hr) hr.hidden = all.length === 0;
  refreshHomeStats();
}

function renderHomeList(all) {
  const el = $('homeMarketsBody'); if (!el) return;
  const rows = sortMarket(all, 'volume').slice(0, 5);
  el.innerHTML = rows.map((r) => {
    const { txt, cls } = chgView(r.changePct);
    const [base, quote] = r.sym.split('/');
    return `<div class="h-tr" data-token="${esc(r.pairId)}">
      <span class="h-pc">${logoHtml(r)}<span class="h-pn"><b>${esc(base)}</b><i>/${esc(quote || 'USDT')}</i></span></span>
      <span class="h-px">${fmtPx(r.price)}</span>
      <span><span class="h-chg ${cls}">${txt}</span></span>
      <span class="h-act"><button class="h-trade" data-trade="${esc(r.pairId)}">${esc(t('nav.trade'))}</button></span>
    </div>`;
  }).join('');
  const e = $('homeMarketsEmpty'); if (e) e.classList.toggle('hide', rows.length > 0);
  for (const row of el.querySelectorAll('[data-token]')) row.onclick = (ev) => {
    const b = ev.target.closest('[data-trade]');
    if (b) { navTo('/trade/' + b.dataset.trade); return; }
    navPair(row.dataset.token);
  };
}

async function renderHeroCard(r) {
  const card = $('heroCard'); if (!card) return;
  if (!r) { card.hidden = true; return; }
  try {
    const [bk, cd] = await Promise.all([
      fetch(api(`/mixed-book?pairId=${r.pairId}`)).then((x) => x.json()),
      fetch(`${CONFIG.apiBase}/candles?pairId=${r.pairId}&limit=40&bucketBlocks=120`).then((x) => x.json()).catch(() => ({ candles: [] })),
    ]);
    const p = pairById(r.pairId);
    const dp = p ? priceDp(p) : 6;
    const asks = (bk.asks || []).slice(0, 4), bids = (bk.bids || []).slice(0, 4);
    const maxQ = Math.max(1e-12, ...[...asks, ...bids].map((l) => l.qty));
    const row = (l, side) => `<div class="ht-row ${side}"><i style="width:${Math.min(100, l.qty / maxQ * 100)}%"></i><span>${fmt(l.price, dp)}</span><span>${fmtQty(l.qty)}</span><span>${fmtQty(l.price * l.qty)}</span></div>`;
    $('hcAsks').innerHTML = asks.slice().reverse().map((l) => row(l, 'ask')).join('');
    $('hcBids').innerHTML = bids.map((l) => row(l, 'bid')).join('');
    card.querySelector('.ht-book')?.toggleAttribute('hidden', !asks.length && !bids.length);
    const mid = asks[0] && bids[0] ? (asks[0].price + bids[0].price) / 2 : (asks[0]?.price || bids[0]?.price || r.price);
    $('hcMid').innerHTML = `<b>${fmt(mid, dp + 1)}</b>` + (asks[0] && bids[0] ? `<span>${t('ticker.spread')} ${fmt(asks[0].price - bids[0].price, dp)}</span>` : '');
    const [b] = r.sym.split('/');
    $('hcSym').textContent = r.sym; $('hcSub').textContent = r.sym.replace('/', ' / ');
    { const lh = logoHtml(r); if ($('hcLogo').dataset.lh !== lh) { $('hcLogo').innerHTML = lh; $('hcLogo').dataset.lh = lh; } }
    $('hcPrice').textContent = fmt(mid, dp + 1);
    const cv = chgView(r.changePct); $('hcChg').textContent = cv.txt; $('hcChg').className = 'ht-chg ' + cv.cls;
    for (const el of card.querySelectorAll('.bsymh')) el.textContent = b;
    const series = (cd.candles || []).map((k) => Number(k.c)).filter(Number.isFinite);
    $('hcSpark').innerHTML = series.length >= 2 ? areaSvg(series) : '';
    $('hcSpark').hidden = series.length < 2;
    $('hcBuy').textContent = `${t('order.buy')} ${b}`; $('hcSell').textContent = `${t('order.sell')} ${b}`;
    $('hcBuy').onclick = () => { pendingSide = 'buy'; navTo('/trade/' + r.pairId); };
    $('hcSell').onclick = () => { pendingSide = 'sell'; navTo('/trade/' + r.pairId); };
    card.hidden = false;
  } catch { card.hidden = true; }
}

function areaSvg(series) {
  const w = 300, h = 70, pad = 3;
  const lo = Math.min(...series), hi = Math.max(...series), span = hi - lo || 1;
  const x = (i) => (i / (series.length - 1)) * w;
  const y = (v) => h - pad - ((v - lo) / span) * (h - pad * 2);
  const pts = series.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" class="hc-area"><defs><linearGradient id="hcf" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0cc595" stop-opacity=".28"/><stop offset="1" stop-color="#0cc595" stop-opacity="0"/></linearGradient></defs>
    <polygon points="0,${h} ${pts} ${w},${h}" fill="url(#hcf)"/><polyline points="${pts}" fill="none" stroke="#0cc595" stroke-width="2" stroke-linejoin="round" vector-effect="non-scaling-stroke"/></svg>`;
}

function fmtUsd(n) {
  const v = Number(n) || 0;
  const sign = v < 0 ? '-' : '';
  const a = Math.abs(v);
  if (a >= 1e9) return `${sign}$${(a / 1e9).toFixed(2)}B`;
  if (a >= 1e6) return `${sign}$${(a / 1e6).toFixed(2)}M`;
  if (a >= 1e3) return `${sign}$${(a / 1e3).toFixed(1)}K`;
  return `${sign}$${a.toFixed(a < 1 ? 2 : 0)}`;
}

async function refreshHomeStats() {

  try {
    const j = await fetch(api('/public/stats')).then((r) => r.json());
    if ($('statTvl')) $('statTvl').textContent = fmtUsd(j.tvl);
    if ($('statVol')) $('statVol').textContent = fmtUsd(j.volume24h);
    if ($('statPairs')) $('statPairs').textContent = String(j.pairs ?? '-');
  } catch {
    for (const id of ['statTvl', 'statVol', 'statPairs']) if ($(id)) $(id).textContent = '-';
  }
}

const INFO_RULES = {
  logo: (v) => /^https:\/\/[^\s"'<>]{4,290}$/.test(v),
  website: (v) => /^https:\/\/[^\s"'<>]{4,196}$/.test(v),
  whitepaper: (v) => /^https:\/\/[^\s"'<>]{4,296}$/.test(v),
  twitter: (v) => /^(?:https:\/\/(?:www\.)?(?:x|twitter)\.com\/|@)?[A-Za-z0-9_]{1,15}\/?$/.test(v),
  contactTg: (v) => /^(https:\/\/(t\.me|telegram\.me)\/[A-Za-z0-9_+/-]{1,64}|@?[A-Za-z0-9_]{4,32})$/.test(v),
  discord: (v) => /^https:\/\/(discord\.gg|discord\.com\/invite)\/[A-Za-z0-9-]{2,40}$/.test(v),
  contactEmail: (v) => /^[^@\s<>"']{1,64}@[^@\s<>"']{1,180}\.[A-Za-z]{2,24}$/.test(v),
};
const tgUrlOf = (v) => (/^https:\/\//.test(v) ? v : `https://t.me/${String(v).replace(/^@/, '')}`);
async function fetchPairInfo(pairId) {
  try { const r = await fetch(api(`/pair-info?pairId=${encodeURIComponent(pairId)}`), { cache: 'no-store' }); return r.ok ? await r.json() : null; } catch { return null; }
}

async function renderTokenAbout(pairId) {
  const box = $('tkAbout'); if (!box) return;
  const info = await fetchPairInfo(pairId);
  if (!curPair || String(curPair.pairId) !== String(pairId)) return;
  const ext = (k, u) => `<a class="pd-link" href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(k)}<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M14 5h5v5M19 5l-8 8M19 13v6H5V5h6"/></svg></a>`;
  const links = [];
  if (info?.website && INFO_RULES.website(info.website)) links.push(ext(t('tk.website'), info.website));
  if (info?.whitepaper && INFO_RULES.whitepaper(info.whitepaper)) links.push(ext(t('info.whitepaper'), info.whitepaper));
  if (info?.twitter && /^https:\/\/x\.com\/[A-Za-z0-9_]{1,15}$/.test(info.twitter)) links.push(ext('X', info.twitter));
  if (info?.contactTg && INFO_RULES.contactTg(info.contactTg)) links.push(ext(t('tk.telegram'), tgUrlOf(info.contactTg)));
  if (info?.discord && INFO_RULES.discord(info.discord)) links.push(ext('Discord', info.discord));
  $('tkAboutDesc').textContent = info?.description || (links.length ? '' : t('info.empty'));
  $('tkAboutLinks').innerHTML = links.join('');
  const edit = $('tkAboutEdit');
  const mine = !!(account && info?.creator && account.toLowerCase() === String(info.creator).toLowerCase());
  edit.hidden = !mine;
  edit.setAttribute('href', `/info/${pairSlug(pairId)}`);
}

let _infoPair = null;

async function renderInfoPage(pairId) {

  const p = pairs.find((x) => String(x.pairId) === String(pairId)) || allPairs.find((x) => String(x.pairId) === String(pairId));
  if (!p) { navTo('/markets'); return; }
  _infoPair = p;
  const slug = pairSlug(p.pairId);
  $('infoPair').textContent = `${p.baseSymbol || '?'} / ${p.quoteSymbol || 'USDT'}`;
  $('infoBack').setAttribute('href', `/token/${slug}`);
  $('infoSkip').setAttribute('href', `/token/${slug}`);
  $('infoNew').hidden = !/[?&]new=1\b/.test(location.search);
  $('infoErr').textContent = '';
  const info = (await fetchPairInfo(p.pairId)) || {};
  if (_infoPair !== p) return;
  const set = (id, v) => { $(id).value = v || ''; };
  set('infoName', info.displayName); set('infoLogo', info.logo); set('infoDesc', info.description); set('infoWeb', info.website);
  set('infoX', info.twitter); set('infoTg', info.contactTg); set('infoDc', info.discord); set('infoWp', info.whitepaper); set('infoEmail', '');
  $('infoEmailNote').textContent = info.hasEmail ? t('info.emailKept') : '';
  const syncLogo = () => { const v = $('infoLogo').value.trim(); $('infoLogoImg').src = INFO_RULES.logo(v) ? v : ''; };
  $('infoLogo').oninput = syncLogo; syncLogo();
  $('infoLogoUp').onclick = () => $('infoLogoFile').click();
  $('infoLogoFile').onchange = (e) => { const f = e.target.files && e.target.files[0]; e.target.value = ''; if (f) infoUploadLogo(f, syncLogo); };

  $('infoAuto').hidden = true;
  if (!info.displayName || !info.logo) infoAutoFill(p, info, syncLogo);
  const cnt = () => { $('infoDescCount').textContent = `${$('infoDesc').value.length} / 2000`; };
  $('infoDesc').oninput = cnt; cnt();

  const lock = $('infoLock'), form = $('infoForm');
  const creator = String(info.creator || '').toLowerCase();
  let msg = '';
  if (!creator) msg = t('info.platformListed');
  else if (!account) msg = t('info.needWallet');
  else if (account.toLowerCase() !== creator) msg = t('info.notCreator').replace('{a}', short(creator));
  lock.hidden = !msg; lock.textContent = msg;
  form.classList.toggle('ro', !!msg);
  $('infoSave').disabled = !!msg;
  $('infoSave').onclick = () => saveInfo(p, slug);
}

async function infoAutoFill(p, info, syncLogo) {
  let meta = null;
  try { const r = await fetch(api(`/token-meta?token=${p.base}`)); if (r.ok) meta = await r.json(); } catch {}
  if (!meta || _infoPair !== p) return;
  let filled = false;
  if (!info.displayName && meta.name && !$('infoName').value) { $('infoName').value = String(meta.name).slice(0, 60); filled = true; }
  if (!info.logo && !$('infoLogo').value) {
    for (const url of meta.logoCandidates || []) {
      const ok = await new Promise((res) => { const im = new Image(); im.onload = () => res(true); im.onerror = () => res(false); im.src = url; });
      if (_infoPair !== p) return;
      if (ok && !$('infoLogo').value) { $('infoLogo').value = url; syncLogo(); filled = true; break; }
    }
  }
  if (filled) { $('infoAuto').hidden = false; $('infoAuto').textContent = t('info.autoFilled'); }
}

async function uploadLogoFile(file) {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) throw Object.assign(new Error('type'), { userMsg: t('info.logoBadType') });
  if (file.size > 5 * 1024 * 1024) throw Object.assign(new Error('size'), { userMsg: t('info.logoTooBig') });
  const bmp = await createImageBitmap(file);
  const side = Math.min(bmp.width, bmp.height);
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 256;
  const cx = cv.getContext('2d');
  cx.imageSmoothingQuality = 'high';
  cx.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, 256, 256);
  const blob = await new Promise((res) => cv.toBlob(res, 'image/png'));
  if (!blob) throw Object.assign(new Error('encode'), { userMsg: t('info.logoUploadFail') });
  const b64 = await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1]); fr.onerror = rej; fr.readAsDataURL(blob); });
  const r = await fetch(api('/listing-meta/logo'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ image: b64 }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.url) throw Object.assign(new Error('upload'), { userMsg: r.status === 429 ? t('info.tooFast') : t('info.logoUploadFail') });
  return j.url;
}

async function infoUploadLogo(file, syncLogo) {
  const err = $('infoErr'); err.textContent = '';
  const btn = $('infoLogoUp'), prev = btn.textContent;
  btn.disabled = true; btn.textContent = t('info.logoUploading');
  try {
    $('infoLogo').value = await uploadLogoFile(file); syncLogo();
  } catch (e) { err.textContent = e?.userMsg || t('info.logoUploadFail'); }
  finally { btn.disabled = false; btn.textContent = prev; }
}
async function saveInfo(p, slug) {
  const err = $('infoErr'); err.textContent = '';
  const val = (id) => $(id).value.trim();
  const f = { displayName: val('infoName'), logo: val('infoLogo'), description: $('infoDesc').value.trim(), website: val('infoWeb'),
    twitter: val('infoX'), contactTg: val('infoTg'), discord: val('infoDc'), whitepaper: val('infoWp'), contactEmail: val('infoEmail') };
  for (const [k, ok] of Object.entries(INFO_RULES)) if (f[k] && !ok(f[k])) { err.textContent = t('info.bad.' + k); return; }
  if (f.description.length > 2000) { err.textContent = t('info.bad.description'); return; }
  const btn = $('infoSave'); const prev = btn.textContent;
  btn.disabled = true; btn.textContent = t('info.signing');
  try {
    const r = await postListingInfo(p.pairId, f, () => { btn.textContent = t('info.saving'); });
    if (!r.ok) { err.textContent = r.msg; return; }
    toast(t('info.saved'), 'ok', 2000);
    try { await loadPairs(); } catch {}
    navTo(`/token/${slug}`);
  } catch (e) {
    err.textContent = /user rejected|user denied|4001/i.test(String(e?.message || '') + String(e?.code || '')) ? t('info.rejected') : t('info.saveFail');
  } finally {
    btn.disabled = false; btn.textContent = prev;
  }
}

async function postListingInfo(pairId, f, onSigned) {
  {
    await ensureChainClock();
    const deadline = Math.floor(chainNow()) + 600;
    const typedData = {
      types: {
        EIP712Domain: [{ name: 'name', type: 'string' }, { name: 'version', type: 'string' }, { name: 'chainId', type: 'uint256' }, { name: 'verifyingContract', type: 'address' }],
        ListingInfo: [
          { name: 'pairId', type: 'uint256' }, { name: 'displayName', type: 'string' }, { name: 'logo', type: 'string' },
          { name: 'description', type: 'string' }, { name: 'website', type: 'string' }, { name: 'twitter', type: 'string' },
          { name: 'telegram', type: 'string' }, { name: 'discord', type: 'string' }, { name: 'whitepaper', type: 'string' },
          { name: 'contactEmail', type: 'string' }, { name: 'deadline', type: 'uint256' },
        ],
      },
      domain: { name: 'SorDexListingMeta', version: '1', chainId: CONFIG.chainId, verifyingContract: CONFIG.listing },
      primaryType: 'ListingInfo',
      message: { pairId: String(pairId), displayName: f.displayName, logo: f.logo, description: f.description, website: f.website, twitter: f.twitter,
        telegram: f.contactTg, discord: f.discord, whitepaper: f.whitepaper, contactEmail: f.contactEmail, deadline: String(deadline) },
    };
    const signature = await prov().request({ method: 'eth_signTypedData_v4', params: [account, JSON.stringify(typedData)] });
    if (onSigned) onSigned();
    const r = await fetch(api('/listing-meta/update'), { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pairId: String(pairId), ...f, deadline, signature }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      const code = j.code || '';
      return { ok: false, msg: t(code === 'NOT_CREATOR' ? 'info.notCreatorShort' : code === 'SIG_EXPIRED' || code === 'SIG_USED' || code === 'SIG_TOO_LONG' ? 'info.sigAgain' : code === 'RATE_LIMITED' ? 'info.tooFast' : code === 'BAD_FIELD' ? 'info.badField' : 'info.saveFail') };
    }
    return { ok: true };
  }
}

function showNotFound() {
  view = 'notfound';
  document.body.className = document.body.className.replace(/\bv-[a-z]+\b/g, '').trim() + ' v-notfound';
  for (const [k, id] of Object.entries(ROUTES)) { const el = $(id); if (el) el.hidden = k !== 'notfound'; }
  setTitle();
}

async function renderToken(pairId) {
  if (!pairId) { navTo('/markets'); return; }
  if (!pairs.some((p) => String(p.pairId) === String(pairId))) { showNotFound(); return; }
  await selectPair(pairId);
  if (!curPair) return;
  const data = (_marketCache || await fetchMarketData()).find((r) => r.pairId === String(pairId)) || {};
  $('tkLogo').innerHTML = logoHtml({ baseSym: curPair.baseSymbol, logo: data.logo });
  $('tkSym').textContent = `${curPair.baseSymbol || '?'}/${curPair.quoteSymbol || 'USDT'}`;
  $('tkName').textContent = `${curPair.baseSymbol || '?'} / ${curPair.quoteSymbol || 'USDT'}` + (data.displayName && data.displayName !== curPair.baseSymbol ? ` · ${data.displayName}` : '');
  if ($('tkFav')) { $('tkFav').classList.toggle('on', getFavs().has(String(pairId))); $('tkFav').onclick = () => $('tkFav').classList.toggle('on', toggleFav(pairId)); }
  const price = data.price || trades[0]?.price || 0;
  $('tkPrice').textContent = price ? fmt(price, priceDp() + 1) : '-';
  const chgEl = $('tkChg');
  { const cv = chgView(data.changePct); chgEl.textContent = cv.txt; chgEl.className = 'pd-chg ' + cv.cls; }
  drawChart('tkChart', 'tkLegend');
  renderTkTrades();

  let hi = -Infinity, lo = Infinity;
  for (const k of candles) { hi = Math.max(hi, k.h); lo = Math.min(lo, k.l); }
  if ($('tkHigh')) $('tkHigh').textContent = data.high ? fmt(data.high, priceDp()) : (candles.length ? fmt(hi, priceDp()) : '-');
  if ($('tkLow')) $('tkLow').textContent = data.low ? fmt(data.low, priceDp()) : (candles.length ? fmt(lo, priceDp()) : '-');
  if ($('tkVol')) $('tkVol').textContent = `${Number(data.vol || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USDT`;
  if ($('tkTrades')) { const since = Date.now() - 86_400_000; $('tkTrades').textContent = String(trades.filter((x) => x.ts && x.ts >= since).length); }

  const taker = ((curPair.takerFeeBps ?? 10) / 100).toFixed(2) + '%';
  const maker = ((curPair.makerFeeBps ?? 10) / 100).toFixed(2) + '%';

  const xfer = curPair.taxProbed ? (curPair.baseTransferTaxBps || 0) : 0;
  const effB = (curPair.sdxBuyBps || 0) + xfer, effS = (curPair.sdxSellBps || 0) + xfer;
  const tax = (effB || effS)
    ? `${t('order.buy')} ${(effB / 100).toFixed(2)}% / ${t('order.sell')} ${(effS / 100).toFixed(2)}%`
    : (curPair.taxProbed ? t('tax.none') : t('swap.taxUnknown'));
  const openTxt = data.openTime && data.openTime * 1000 > Date.now()
    ? new Date(data.openTime * 1000).toLocaleString()
    : (data.openTime ? new Date(data.openTime * 1000).toLocaleString() : t('tk.openNow'));
  const dec = curPair.baseDecimals ?? (typeof decimalsBase !== 'undefined' ? decimalsBase : null);
  const rows = [
    [t('tk.base'), esc(curPair.baseSymbol || '?')],
    [t('tk.quote'), 'USDT'],
    [t('tk.contract'), `<span class="mono">${esc(short(curPair.base))}</span><button class="pd-copy" data-copy="${esc(curPair.base)}" title="${esc(t('wallet.copy'))}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/></svg></button>`],
    [t('tk.decimals'), dec != null ? `<span class="mono">${esc(String(dec))}</span>` : '-'],
    [t('tk.takerFee'), taker],
    [t('tk.makerFee'), maker],
    [t('tk.projTax'), esc(tax)],
    [t('tk.opened'), esc(openTxt)],
  ];
  $('tkInfo').innerHTML = rows.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${v}</dd></div>`).join('');
  const copyBtn = $('tkInfo').querySelector('.pd-copy');
  if (copyBtn) copyBtn.onclick = async () => { if (await copyText(copyBtn.dataset.copy)) toast(t('wallet.copied'), 'ok', 1400); };

  const ext = (k, u) => `<a class="pd-link" href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(k)}<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M14 5h5v5M19 5l-8 8M19 13v6H5V5h6"/></svg></a>`;
  if ($('tkLinks')) $('tkLinks').innerHTML = ext(t('tk.explorer'), `https://bscscan.com/token/${curPair.base}`);
  renderTokenAbout(pairId);

  $('tkTradeBtn').onclick = () => navTo('/trade/' + pairId);
  if ($('tkBuy')) $('tkBuy').onclick = () => { pendingSide = 'buy'; navTo('/trade/' + pairId); };
  if ($('tkSell')) $('tkSell').onclick = () => { pendingSide = 'sell'; navTo('/trade/' + pairId); };
}

async function refreshMarkets() {
  const all = await fetchMarketData();
  renderMktCards(all);
  const q = ($('mktSearch')?.value || '').trim().toLowerCase();
  let rows = applyMktSort(sortMarket(all, marketDim));
  if (q) rows = rows.filter((r) => r.sym.toLowerCase().includes(q) || (r.baseSym || '').toLowerCase().includes(q));
  renderMarketRows(rows, 'marketsBody', false);
  const empty = $('marketsEmpty');
  if (empty) { empty.classList.toggle('hide', rows.length > 0); empty.textContent = marketDim === 'fav' ? t('mkt.favEmpty') : t('mkt.empty'); }
  for (const th of document.querySelectorAll('#marketsTable th.sortable')) {
    th.classList.toggle('asc', mktSort?.key === th.dataset.sort && mktSort.dir === 1);
    th.classList.toggle('desc', mktSort?.key === th.dataset.sort && mktSort.dir === -1);
  }
  const meta = $('mktMeta'); if (meta) meta.textContent = t('mkt.metaVal').replace('{n}', String(all.length));
  for (const b of document.querySelectorAll('#mktDims button')) b.classList.toggle('on', b.dataset.dim === marketDim);
}

function renderMktCards(all) {
  const card = (id, rows) => {
    const el = $(id); if (!el) return;
    el.innerHTML = rows.map((r) => {
      const { txt: chg, cls } = chgView(r.changePct);
      const [base, quote] = r.sym.split('/');
      return `<div class="m-hr" data-token="${esc(r.pairId)}">
        <span class="m-hn"><b>${esc(base)}</b><i>/${esc(quote || 'USDT')}</i></span>
        <span class="m-hp">${fmtPx(r.price)}</span>
        <span class="m-hchg ${cls}">${chg}</span>
      </div>`;
    }).join('') || `<div class="m-hr-empty">-</div>`;
    for (const row of el.querySelectorAll('[data-token]')) row.onclick = () => navPair(row.dataset.token);
  };
  card('mktCardVol', sortMarket(all, 'volume').slice(0, 3));
  card('mktCardGain', sortMarket(all, 'gainers').slice(0, 3));
  card('mktCardNew', sortMarket(all, 'new').slice(0, 3));
}

async function renderTradeMkts() {
  const el = $('tradeMktBody'); if (!el) return;
  const all = _marketCache || await fetchMarketData();
  const rows = sortMarket(all, tradeMktDim).slice(0, 12);
  el.innerHTML = rows.map((r) => {
    const cv = chgView(r.changePct);
    const [b, q] = r.sym.split('/');
    return `<div class="t-mk-row${curPair && String(curPair.pairId) === String(r.pairId) ? ' on' : ''}" data-token="${esc(r.pairId)}">
      <span><b>${esc(b)}</b><i>/${esc(q || 'USDT')}</i></span><span class="mono">${fmtPx(r.price)}</span><span class="mono ${cv.cls}">${cv.txt}</span></div>`;
  }).join('') || `<p class="t-empty">${esc(t('mkt.empty'))}</p>`;
  for (const row of el.querySelectorAll('[data-token]')) row.onclick = () => navTo('/trade/' + row.dataset.token);
}

async function refreshReferral() {

  return;
  $('refAddr').textContent = account ? short(account) : '-';
  if (!account) {
    $('refClaimable').textContent = '-';
    return;
  }
  try {

    const amount = await pub.readContract({
      address: CONFIG.feeVault,
      abi: parseAbi(['function claimable(address,address) view returns (uint256)']),
      functionName: 'claimable',
      args: [account, curPair?.quote ?? '0x0000000000000000000000000000000000000000'],
    });
    $('refClaimable').textContent = `${fmt(Number(amount) / 10 ** (curPair?.quoteDecimals ?? 18), 6)}`;
  } catch {
    $('refClaimable').textContent = '-';
  }
}

const mmAccessTypes = {
  EIP712Domain: [
    { name: 'name', type: 'string' }, { name: 'version', type: 'string' },
    { name: 'chainId', type: 'uint256' }, { name: 'verifyingContract', type: 'address' },
  ],
  MMAccess: [
    { name: 'maker', type: 'address' }, { name: 'action', type: 'string' },
    { name: 'label', type: 'string' }, { name: 'deadline', type: 'uint256' }, { name: 'nonce', type: 'uint256' },
  ],
};
let AGENT_TTL_DAYS = 0;
const AGENT_FOREVER = 18446744073709551615n;

function agentExpiryWanted() { return AGENT_TTL_DAYS > 0 ? BigInt(Math.floor(Date.now() / 1000) + AGENT_TTL_DAYS * 86400) : AGENT_FOREVER; }

function agentAuthOk(exp) { return AGENT_TTL_DAYS > 0 ? Number(exp) > Math.floor(Date.now() / 1000) : BigInt(exp) >= 2n ** 63n; }

let POOL_BAND_FACTOR = 100;

function priceToFraction(price, baseDec, quoteDec) {
  const p = Number(price);
  if (!(p > 0) || !Number.isFinite(p)) return null;
  const [mant, exp] = p.toExponential(5).split('e');
  let num = BigInt(mant.replace('.', ''));
  let e = Number(exp) - 5 + (quoteDec - baseDec);
  let den = 1n;
  if (e >= 0) num *= 10n ** BigInt(e); else den *= 10n ** BigInt(-e);
  if (num <= 0n) return null;
  return { num, den };
}
let mmBotAgent = null;
async function fetchBotAgent() {
  if (mmBotAgent !== null) return mmBotAgent;
  try {
    const j = await fetch(`${CONFIG.apiBase}/mm/agent`).then((r) => r.json());
    const got = j && j.enabled ? String(j.agent || '') : '';

    const host = String(CONFIG.mmHost || ''), gotHost = String((j && j.host) || '');
    const hostOk = !!host && gotHost.toLowerCase() === host.toLowerCase();
    mmBotAgent = got && hostOk && /^0x[0-9a-fA-F]{40}$/.test(got) ? got : '';
    if (got && !mmBotAgent) console.error('[mm] host mismatch', gotHost, host);
  } catch { mmBotAgent = ''; }
  return mmBotAgent;
}

async function hostAuthExpiry() {
  try {
    const [h, exp] = await pub.readContract({ address: CONFIG.settler, abi: settlerAgentAbi, functionName: 'makerHost', args: [account] });
    return String(h).toLowerCase() === String(CONFIG.mmHost || '').toLowerCase() ? BigInt(exp) : 0n;
  } catch { return 0n; }
}

function syncTradeFav() {
  const b = $('tradeFav'); if (b && curPair) b.classList.toggle('on', getFavs().has(String(curPair.pairId)));
}

let ppDim = 'all';
function renderTradePicker(filter = '') {
  const list = $('tradePairList'); if (!list) return;
  const q = (filter || '').trim().toLowerCase();
  const favs = getFavs();
  const items = visiblePairs((pairs || []).filter((p) => p.listingComplete !== false), curPair && curPair.pairId).filter((p) => ppDim !== 'fav' || favs.has(String(p.pairId))).filter((p) => !q
    || (p.baseSymbol || '').toLowerCase().includes(q)
    || (p.quoteSymbol || '').toLowerCase().includes(q)
    || String(p.pairId) === q);
  for (const b of document.querySelectorAll('#ppDims button')) b.classList.toggle('on', b.dataset.ppdim === ppDim);
  if (!items.length) { list.innerHTML = `<div class="pp-empty">${esc(ppDim === 'fav' ? t('mkt.favEmpty') : t('wallet.noResult'))}</div>`; return; }
  list.innerHTML = items.map((p) => {
    const m = (_marketCache || []).find((r) => String(r.pairId) === String(p.pairId));
    const px = m ? fmtPx(m.price) : '';
    const cv = chgView(m?.changePct);
    return `<div class="pp-item${curPair && String(curPair.pairId) === String(p.pairId) ? ' on' : ''}" data-pid="${esc(p.pairId)}">
      <span class="pp-sym">${favs.has(String(p.pairId)) ? '<i class="pp-fav"></i>' : ''}<b>${esc(p.baseSymbol || '?')}</b><i>/${esc(p.quoteSymbol || 'USDT')}</i></span>
      <span class="pp-px">${esc(px)}</span><span class="pp-chg ${cv.cls}">${cv.txt}</span></div>`;
  }).join('');
  for (const it of list.querySelectorAll('.pp-item')) {
    it.onclick = () => { closeTradePicker(); navTo('/trade/' + it.dataset.pid); };
  }
}
function openTradePicker() {
  const pk = $('tradePairPicker'); if (!pk) return;
  renderTradePicker('');
  const s = $('tradePairSearch'); if (s) s.value = '';
  pk.hidden = false;
  if (s) setTimeout(() => s.focus(), 30);
}
function closeTradePicker() { const pk = $('tradePairPicker'); if (pk) pk.hidden = true; }

let mmMode = 'hosted';

async function signMMAction(primaryType, pairId, params, deadline, nonce, maker = account) {
  const domain = { name: 'SorDexHostedMM', version: primaryType === 'MMSubscribe' ? '2' : '1', chainId: CONFIG.chainId, verifyingContract: CONFIG.settler };
  let typeFields, message;
  if (primaryType === 'MMSubscribe') {
    typeFields = [
      { name: 'maker', type: 'address' }, { name: 'pairId', type: 'uint256' },
      { name: 'priceSource', type: 'string' }, { name: 'fixedPrice', type: 'string' },
      { name: 'binanceSymbol', type: 'string' }, { name: 'levels', type: 'uint256' },
      { name: 'halfSpreadBps', type: 'uint256' }, { name: 'rangeWidthBps', type: 'uint256' },
      { name: 'deadline', type: 'uint256' }, { name: 'nonce', type: 'uint256' },
    ];
    message = {
      maker, pairId: String(pairId),
      priceSource: String(params.priceSource || ''),
      fixedPrice: String(Number(params.fixedPrice || 0)),
      binanceSymbol: String(params.binanceSymbol || ''),
      levels: String(Math.floor(Number(params.levels || 0))),
      halfSpreadBps: String(Math.floor(Number(params.halfSpreadBps || 0))),
      rangeWidthBps: String(Math.floor(Number(params.rangeWidthBps || 0))),
      deadline: String(deadline), nonce: String(nonce),
    };
  } else {
    typeFields = [
      { name: 'maker', type: 'address' }, { name: 'pairId', type: 'uint256' },
      { name: 'deadline', type: 'uint256' }, { name: 'nonce', type: 'uint256' },
    ];
    message = { maker, pairId: String(pairId || '0'), deadline: String(deadline), nonce: String(nonce) };
  }
  const typedData = {
    types: {
      EIP712Domain: [
        { name: 'name', type: 'string' }, { name: 'version', type: 'string' },
        { name: 'chainId', type: 'uint256' }, { name: 'verifyingContract', type: 'address' },
      ],
      [primaryType]: typeFields,
    },
    domain, primaryType, message,
  };
  return await prov().request({ method: 'eth_signTypedData_v4', params: [account, JSON.stringify(typedData)] });
}

const wiz = { step: 1, token: '', name: '', symbol: '', decimals: 18, logo: '', openDelaySec: 600, pairId: null };
let _usdtDec = null;

async function usdtDecimals() {
  if (_usdtDec != null) return _usdtDec;
  _usdtDec = 18;
  try {
    _usdtDec = Number(await pub.readContract({ address: CONFIG.quoteToken, abi: erc20Abi, functionName: 'decimals' }));
  } catch {}
  return _usdtDec;
}

function priceTickDecimals(priceStr) {
  const p = Number(priceStr);
  if (!(p > 0)) return 2;
  return Math.min(8, Math.max(0, 4 - Math.floor(Math.log10(p))));
}

function rawTick(tickDecimals, baseDec, quoteDec) {
  const shift = Number(quoteDec) - Number(baseDec);
  let tickNum = 10n ** BigInt(Math.max(0, shift));
  let tickDen = 10n ** BigInt(tickDecimals + Math.max(0, -shift));
  const g = (a, b) => (b === 0n ? a : g(b, a % b));
  const d = g(tickNum, tickDen);
  return { tickNum: tickNum / d, tickDen: tickDen / d };
}

const clamp3 = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);

function strat3(V, minNotional) {
  const safeV = V > 0 ? V : 0;

  const safeMin = Math.max(minNotional > 0 ? minNotional : 1, POOL_MIN_QUOTE);
  const Vs = safeV / 2;
  const lg = safeV > 0 ? Math.log10(safeV / 1000) : -Infinity;
  const nBase = clamp3(Math.round(5 + 5 * lg), safeV >= 100 ? 5 : 3, 20);
  const nDepth = Math.floor(Vs / safeMin);
  const levels = clamp3(Math.min(nBase, nDepth), 0, 20);
  const tooThin = levels < 3;
  const rangeWidthBps = clamp3(300 * (1 + 0.5 * lg), 300, 800);
  return { levels, rangeWidthBps, baseHalfSpreadBps: 30, tooThin };
}

async function signMmKeyAction(maker, action, ips, deadline, nonce) {
  const typedData = {
    types: {
      EIP712Domain: [
        { name: 'name', type: 'string' }, { name: 'version', type: 'string' },
        { name: 'chainId', type: 'uint256' }, { name: 'verifyingContract', type: 'address' },
      ],
      MMAccess: [
        { name: 'maker', type: 'address' }, { name: 'action', type: 'string' },
        { name: 'ips', type: 'string' }, { name: 'deadline', type: 'uint256' }, { name: 'nonce', type: 'uint256' },
      ],
    },
    domain: { name: 'SorDexMMAccess', version: '1', chainId: CONFIG.chainId, verifyingContract: CONFIG.settler },
    primaryType: 'MMAccess',
    message: { maker, action, ips, deadline: String(deadline), nonce: String(nonce) },
  };
  return await prov().request({ method: 'eth_signTypedData_v4', params: [account, JSON.stringify(typedData)] });
}

function mmxReadIps(id = 'mmxIps') {
  const out = [];
  for (const x of ($(id)?.value || '').split(/[\n,]+/).map((v) => v.trim()).filter(Boolean)) if (!out.includes(x)) out.push(x);
  return out;
}

async function initMM() {
  mkSetTab(new URLSearchParams(location.search).get('tab') === 'keys' ? 'keys' : 'create');
  await initMMWizard();
  await mmxInitKey();
}

function mmxMakerAddr() { return (account || '').trim(); }
function mmxShowMaker() { const el = $('mmxMakerShow'); if (el) el.textContent = isAddr(mmxMakerAddr()) ? mmxMakerAddr() : '-'; }

async function mmxInitKey() {
  const connectHint = $('mmxConnectHint'), form = $('mmxForm');
  if (!connectHint || !form) return;
  if (!account) { connectHint.classList.remove('hide'); form.classList.add('hide'); return; }
  connectHint.classList.add('hide'); form.classList.remove('hide');
  if ($('mmcMaker') && $('mmcMaker').value !== account) { $('mmcMaker').value = account; mmcRender(); }
  mmxShowMaker();
  await mmxDetectVault();
  await mmxLoadStatus();
  await mmxCheckEligible();
}

async function mmxDetectVault() {
  const tip = $('mmxMakerTip'); if (!tip) return;
  const maker = mmxMakerAddr();
  if (!/^0x[0-9a-fA-F]{40}$/.test(maker)) { tip.textContent = ''; return; }
  try {
    const code = await pub.getBytecode({ address: maker });
    if (code && code !== '0x') tip.textContent = t('mmx.tipContract');
    else tip.textContent = maker.toLowerCase() === (account || '').toLowerCase() ? t('mmx.tipEoaSelf') : t('mmx.tipEoaOther');
  } catch { tip.textContent = ''; }
}

let mmxHasKey = false;
async function mmxLoadStatus() {
  mmxHasKey = false;
  const maker = mmxMakerAddr();
  if (isAddr(maker)) {

    const tk = pcSession();
    try { const j = await fetch(api(`/mm/key-status?maker=${maker}`), { headers: tk ? { 'x-mm-session': tk } : {} }).then((r) => r.json()); mmxHasKey = !!(j && j.hasKey && j.status === 'active'); } catch {}
  }
  const n = $('mkHasKeyNote'); if (n) n.hidden = !mmxHasKey;
  const btn = $('mmxIssueBtn'); if (btn) btn.textContent = t(mmxHasKey ? 'mk.createReplaceBtn' : 'mk.createBtn');
  return mmxHasKey;
}

async function mmxFillMyIp(target = 'mmxIps') {
  try {

    const ip = (await (await fetch(api('/myip'))).json()).ip;
    if (ip && !mmxReadIps(target).includes(ip)) {
      const cur = $(target).value.trim();
      $(target).value = cur ? cur + '\n' + ip : ip;
    }
  } catch { const s = $('mmxStatus'); if (s) { s.style.color = 'var(--sell)'; s.textContent = t('mmx.myipFail'); } }
}

async function mmxIssue() {
  const err = $('mmxErr'), status = $('mmxStatus');
  err.textContent = ''; status.textContent = '';
  if (!account || !prov()) { err.textContent = t('mmx.needWallet'); return; }
  const maker = mmxMakerAddr();
  if (!/^0x[0-9a-fA-F]{40}$/.test(maker)) { err.textContent = t('mmx.badMaker'); return; }
  const ips = mmxReadIps();
  if (ips.length === 0) { err.textContent = t('mmx.needIp'); return; }
  if (mmxHasKey && !(await mkConfirm(t('mk.regenTitle'), t('mk.regenText'), t('mk.regenOk'), true))) return;
  try {
    status.style.color = 'var(--muted)'; status.textContent = t('mmx.signing');
    await ensureChainClock();
    const deadline = Math.floor(chainNow()) + 600;
    const nonce = String(Date.now());
    const sig = await signMmKeyAction(maker, 'issue', ips.join(';'), deadline, nonce);
    status.textContent = t('mmx.submitting');
    const r = await fetch(api('/mm/issue'), {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ maker, ips, label: ($('mmxName').value || '').trim(), contactEmail: ($('mmxEmail').value || '').trim(), signature: sig, deadline, nonce }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { status.textContent = ''; err.textContent = mmxErrMsg(r.status, j); return; }
    status.style.color = 'var(--buy)'; status.textContent = t('mmx.issued');
    mk.info = null;
    mkShowNewKey(j.apiKey || '');
    await mmxLoadStatus();
  } catch (e) { status.textContent = ''; err.textContent = txErrMsg(e, t('mmx.issueFail')); }
}

const mk = { info: null, maker: '' };
function mkSetTab(name) {
  for (const b of document.querySelectorAll('.mk-tab[data-mktab]')) b.classList.toggle('on', b.dataset.mktab === name);
  for (const p of document.querySelectorAll('.mk-pane[data-mk-pane]')) p.classList.toggle('hide', p.dataset.mkPane !== name);
  try { const u = new URL(location.href); if (name === 'keys') u.searchParams.set('tab', 'keys'); else u.searchParams.delete('tab'); history.replaceState(history.state, '', u); } catch {}
  if (name === 'keys') mkLoad();
}
function mkMsg(text, ok) { const st = $('mkStatus'), er = $('mkErr'); if (st) st.textContent = ''; if (er) er.textContent = ''; if (!text) return; if (ok === false) { er.style.color = 'var(--sell)'; er.textContent = text; } else { st.style.color = ok ? 'var(--buy)' : 'var(--muted)'; st.textContent = text; } }

async function mkSign(action, payload) {
  await ensureChainClock();
  const deadline = Math.floor(chainNow()) + 600, nonce = String(Date.now());
  const signature = await signMmKeyAction(account, action, payload, deadline, nonce);
  return { maker: account, signature, deadline, nonce };
}
async function mkPost(path, body) {
  const r = await fetch(api(path), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error('mk-fail'), { userMsg: mmxErrMsg(r.status, j) });
  return j;
}

async function mkLoad() {
  const show = (id) => { for (const x of ['mkConnect', 'mkEmpty', 'mkList']) $(x)?.classList.toggle('hide', x !== id); };
  mkMsg('');
  if (!account) { show('mkConnect'); return; }
  if (!eqAddr(mk.maker, account)) { mk.info = null; mk.maker = account; $('mkEdit')?.classList.add('hide'); }
  const has = await mmxLoadStatus();
  if (!has) { mk.info = null; show('mkEmpty'); return; }
  show('mkList');
  mkRender();
}
function mkRender() {
  const box = $('mkCard'); if (!box) return;
  const i = mk.info;
  const row = (k, v, mono) => `<div class="mk-kv"><span>${esc(t(k))}</span><span${mono ? ' class="mono"' : ''}>${v}</span></div>`;
  const hidden = `<span class="mk-dim">${esc(t('mk.needView'))}</span>`;
  const when = (ms) => (ms ? esc(fmtLocalTs(Math.floor(Number(ms) / 1000))) : '-');
  const ips = i ? (i.allowedIps || []).map((x) => `<code class="mk-ip">${esc(x)}</code>`).join('') : hidden;
  const seen = i ? (i.lastSeenAt ? `${when(i.lastSeenAt)}${i.lastSeenIp ? ' · ' + esc(i.lastSeenIp) : ''}` : esc(t('mk.never'))) : hidden;
  box.innerHTML = `<div class="mk-card">
    <div class="mk-card-h">
      <b class="mk-name">${i ? esc(i.label || t('mk.noName')) : esc(t('mk.keyOf'))}</b><span class="mk-badge">${esc(t('mmx.stActive'))}</span><span class="mk-sp"></span>
      <div class="mk-acts">${i ? '' : `<button class="mmx-mini" data-mk="view">${esc(t('mk.viewBtn'))}</button>`}<button class="mmx-mini" data-mk="edit">${esc(t('mk.editBtn'))}</button><button class="mmx-mini" data-mk="regen">${esc(t('mk.regenBtn'))}</button><button class="mmx-mini mk-danger" data-mk="delete">${esc(t('mk.deleteBtn'))}</button></div>
    </div>
    ${i ? '' : `<p class="mmx-tip">${esc(t('mk.lockedTip'))}</p>`}
    <div class="mk-grid">
      ${row('mk.kKey', `<span class="mono">sdx_mk_••••••••••••</span> <span class="mk-dim">${esc(t('mk.keyOnce'))}</span>`)}
      ${row('mk.kMaker', esc(account), true)}
      ${row('mk.kPerm', esc(t('mk.permVal')))}
      ${row('mk.kIps', ips)}
      ${row('mk.kEmail', i ? esc(i.contactEmail || '-') : hidden)}
      ${row('mk.kCreated', i ? when(i.createdAt) : hidden)}
      ${row('mk.kSeen', seen)}
    </div></div>`;
  for (const b of box.querySelectorAll('[data-mk]')) b.onclick = () => ({ view: mkView, edit: mkEditOpen, regen: mkRegen, delete: mkDelete })[b.dataset.mk]();
}

async function mkView() {
  if (!account || !prov()) { mkMsg(t('mmx.needWallet'), false); return false; }
  try {
    mkMsg(t('mmx.signing'));
    const j = await mkPost('/mm/key-info', await mkSign('view', ''));
    if (!j.hasKey) { mk.info = null; await mkLoad(); return false; }
    mk.info = j; mk.maker = account; mkMsg(''); mkRender();
    return true;
  } catch (e) { mkMsg(txErrMsg(e, t('mk.viewFail')), false); return false; }
}
async function mkEditOpen() {
  if (!mk.info && !(await mkView())) return;
  $('mkName').value = mk.info.label || ''; $('mkEmail').value = mk.info.contactEmail || ''; $('mkIps').value = (mk.info.allowedIps || []).join('\n');
  $('mkEdit').classList.remove('hide'); $('mkName').focus();
}
async function mkSave() {
  const label = ($('mkName').value || '').trim(), email = ($('mkEmail').value || '').trim(), ips = mmxReadIps('mkIps');
  if (!ips.length) { mkMsg(t('mmx.needIp'), false); return; }
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { mkMsg(t('mk.badEmail'), false); return; }
  const btn = $('mkSaveBtn'); btn.disabled = true;
  try {
    mkMsg(t('mmx.signing'));
    const sig = await mkSign('update-key', ips.join(';') + '|' + label + '|' + email);
    mkMsg(t('mmx.submitting'));
    const j = await mkPost('/mm/key-update', { ...sig, label, contactEmail: email, ips });
    mk.info = j; $('mkEdit').classList.add('hide'); mkRender(); mkMsg(t('mk.saved'), true);
  } catch (e) { mkMsg(txErrMsg(e, t('mk.saveFail')), false); }
  finally { btn.disabled = false; }
}
async function mkRegen() {
  if (!mk.info && !(await mkView())) return;
  if (!(await mkConfirm(t('mk.regenTitle'), t('mk.regenText'), t('mk.regenOk'), true))) return;
  try {
    const ips = mk.info.allowedIps || [];
    mkMsg(t('mmx.signing'));
    const sig = await mkSign('issue', ips.join(';'));
    mkMsg(t('mmx.submitting'));
    const j = await mkPost('/mm/issue', { ...sig, ips, label: mk.info.label || '', contactEmail: mk.info.contactEmail || '' });
    mk.info = { ...mk.info, createdAt: Date.now(), lastSeenAt: null, lastSeenIp: null };
    mkRender(); mkMsg(t('mk.regenDone'), true);
    mkShowNewKey(j.apiKey || '');
  } catch (e) { mkMsg(txErrMsg(e, t('mmx.issueFail')), false); }
}
async function mkDelete() {
  if (!(await mkConfirm(t('mk.delTitle'), t('mk.delText'), t('mk.delOk'), true))) return;
  try {
    mkMsg(t('mmx.signing'));
    await mkPost('/mm/key-delete', await mkSign('delete', ''));
    mk.info = null; $('mkEdit')?.classList.add('hide');
    await mkLoad(); mkMsg(t('mk.deleted'), true);
  } catch (e) { mkMsg(txErrMsg(e, t('mk.delFail')), false); }
}

function mkConfirm(title, text, okLabel, danger) {
  return new Promise((resolve) => {
    openModal(title, `<div class="reband-box"><p class="pool-hint" style="margin-top:0">${esc(text)}</p>
      <div class="field two" style="margin-top:14px"><button class="submit slim${danger ? ' mk-danger-btn' : ''}" id="mkcOk">${esc(okLabel)}</button><button class="submit slim ghost" id="mkcCancel">${esc(t('mk.cancelBtn'))}</button></div></div>`);
    let done = false;
    const finish = (v) => { if (done) return; done = true; closeModal(); resolve(v); };
    $('mkcOk').onclick = () => finish(true); $('mkcCancel').onclick = () => finish(false);
    const x = $('modalClose'); if (x) { const prev = x.onclick; x.onclick = (e) => { finish(false); if (prev) prev(e); }; }
  });
}

function mkShowNewKey(key) {
  openModal(t('mk.newKeyTitle'), `<div class="reband-box"><p class="pool-hint pool-hint-warn" style="margin-top:0">${esc(t('mmx.keyWarn'))}</p>
    <div class="mmx-keyrow"><code id="mkNewKey">${esc(key)}</code><button class="mmx-mini" id="mkNewCopy">${esc(t('mmx.copy'))}</button></div>
    <button class="submit slim" id="mkNewOk" style="margin-top:14px;width:100%">${esc(t('mk.savedKey'))}</button></div>`);
  $('mkNewCopy').onclick = () => { if (navigator.clipboard) navigator.clipboard.writeText(key); $('mkNewCopy').textContent = t('mmc.copied'); setTimeout(() => { const b = $('mkNewCopy'); if (b) b.textContent = t('mmx.copy'); }, 1200); };
  $('mkNewOk').onclick = () => closeModal();
}

const PC_TABS = ['list', 'books', 'api', 'data'];
let pcTab = 'list';
let _pcStrategies = null;

function setPoolTab(name) {
  if (name === 'fund' || name === 'host' || name === 'mine') name = 'books';
  pcTab = PC_TABS.includes(name) ? name : 'list';
  for (const b of document.querySelectorAll('.pc-tab')) b.classList.toggle('on', b.dataset.pctab === pcTab);
  for (const p of document.querySelectorAll('.pc-pane')) p.classList.toggle('hide', p.dataset.pcPane !== pcTab);
  try {
    const want = pcTab === 'list' ? '/pool' : `/pool/${pcTab}`;
    const base = location.pathname.replace(/\/pool(\/.*)?$/, '');
    if (location.pathname !== base + want) history.replaceState(history.state, '', base + want + location.search);
  } catch {}
  if (pcTab === 'books') bkRender();
  if (pcTab === 'api') { initMM(); apiReadyRender(); }
  if (pcTab === 'data') dataRender();
}
async function initPool(tab = 'list') {
  setPoolTab(tab);
}

const pcAmt = (raw, dec, dp = 4) => { try { return raw == null ? '-' : fmt(Number(formatUnits(BigInt(raw), Number(dec))), dp); } catch { return '-'; } };
const pcNum = (raw, dec) => { try { return raw == null ? 0 : Number(formatUnits(BigInt(raw), Number(dec))); } catch { return 0; } };

const pcSym = (p) => `${isWbnb(p.base) ? 'BNB' : (p.baseSymbol || '?')}/${p.quoteSymbol || 'USDT'}`;

const pcApiErr = (j, fb) => (lang === 'en' ? (j && j.errorEn) : (j && j.error && /[一-龥]/.test(j.error) ? j.error : null)) || fb;
const isRejected = (e) => /user rejected|user denied|rejected the request|4001|denied transaction/i.test(String(e?.message || '') + ' ' + String(e?.code || ''));
const pcLang = (o) => (o ? o[lang === 'en' ? 'en' : 'zh'] : '');

const pcAva = (sym) => `<span class="pc-ava">${esc(String(sym || '?').slice(0, 1).toUpperCase())}</span>`;

function pcLogo(sym, pairId, small) {
  const pid = String(pairId ?? '');
  const p = (allPairs || []).find((x) => String(x.pairId) === pid);
  const logo = p?.logo || (_marketCache || []).find((r) => String(r.pairId) === pid)?.logo || null;
  return `<span class="pc-logo${small ? ' sm' : ''}">${logoHtml({ baseSym: sym, logo })}</span>`;
}

const pcSessKey = () => `sordex.mmsess.${String(account || '').toLowerCase()}`;
function pcSession() {
  try { const v = JSON.parse(localStorage.getItem(pcSessKey()) || 'null'); return v && v.exp > Date.now() + 60_000 ? v.token : null; } catch { return null; }
}
async function pcSignSession() {
  await ensureChainClock();
  const deadline = Math.floor(chainNow()) + 600, nonce = String(Date.now());
  const signature = await signMmKeyAction(account, 'session', '', deadline, nonce);
  const r = await fetch(api('/mm/session'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ maker: account, signature, deadline, nonce }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.token) throw Object.assign(new Error('session'), { userMsg: pcApiErr(j, t('pc.sessFail')) });
  try { localStorage.setItem(pcSessKey(), JSON.stringify({ token: j.token, exp: j.exp })); } catch {}
  return j.token;
}

async function pcGate(gateId, bodyId, render, kind) {
  const gate = $(gateId), body = $(bodyId);
  const empty = (title, text, btn, act) => {
    body.classList.add('hide');
    gate.innerHTML = `<div class="pc-empty"><h3>${esc(title)}</h3><p>${esc(text)}</p><button class="pool-cta pc-empty-btn" data-pc="${act}">${esc(btn)}</button><p class="pool-err"></p></div>`;
    return gate.querySelector(`[data-pc=${act}]`);
  };
  if (!account) { empty(t(`pc.${kind}EmptyTitle`), t(`pc.${kind}EmptyText`), t('mmx.connectBtn'), 'connect').onclick = connectWallet; return; }
  gate.innerHTML = `<div class="pc-empty"><p class="pc-dim">${esc(t('pc.loading'))}</p></div>`;
  let ov = null;
  try { ov = await bkLoad(); } catch (e) { gate.innerHTML = `<div class="pc-empty"><p class="pool-err">${esc(e?.userMsg || t('pc.loadFail'))}</p></div>`; return; }
  if (!ov) {
    const btn = empty(t(`pc.${kind}EmptyTitle`), t('pc.needSign'), t('pc.signBtn'), 'sign');
    btn.onclick = async () => {
      btn.disabled = true;
      try { await pcSignSession(); await pcGate(gateId, bodyId, render, kind); }
      catch (e) { gate.querySelector('.pool-err').textContent = isRejected(e) ? t('pc.signRejected') : (e?.userMsg || t('pc.sessFail')); btn.disabled = false; }
    };
    return;
  }
  gate.innerHTML = '';
  body.classList.remove('hide');
  await render(ov);
}
function pcRefresh() { if (view !== 'pool') return; if (pcTab === 'books') bkRender(); if (pcTab === 'api') apiReadyRender(); if (pcTab === 'data') dataRender(); }

const ls = { token: '', decimals: 18, symbol: '', name: '', exists: null, ref: 0 };

function lsPickLogo(cands) {
  const list = (cands || []).filter(Boolean);
  const set = (url) => { for (const id of ['lsLogoImg', 'lsLogoPrev']) { const el = $(id); if (!el) continue; if (url) el.src = url; else el.removeAttribute('src'); el.classList.toggle('ls-logo-none', !url); } $('lsLogo').value = url || ''; };
  const tryAt = (i) => {
    if (i >= list.length) { set(''); $('lsLogoNote').textContent = t('pc.logoNone'); return; }
    const probe = new Image();
    probe.onload = () => { set(list[i]); $('lsLogoNote').textContent = t('pc.logoNote'); };
    probe.onerror = () => tryAt(i + 1);
    probe.src = list[i];
  };
  tryAt(0);
}
function lsStep(key, state) {
  const li = document.querySelector(`#lsSteps [data-s="${key}"]`); if (!li) return;
  li.classList.remove('doing', 'done', 'fail'); if (state) li.classList.add(state);
}
async function lsDetect() {
  const err = $('lsErr1'); err.textContent = '';
  for (const id of ['lsToken', 'lsExisting', 'lsForm', 'lsDone']) $(id).classList.add('hide');
  const raw = ($('poolToken').value || '').trim();
  if (!raw) { err.textContent = t('pc.needToken'); return; }
  if (!/^0x[0-9a-fA-F]{40}$/.test(raw)) { err.textContent = t('pc.badToken'); return; }
  if (raw.toLowerCase() === String(CONFIG.quoteToken).toLowerCase()) { err.textContent = t('pc.isQuote'); return; }
  const btn = $('poolDetectBtn'); btn.disabled = true;
  try {
    let meta;
    try { meta = await (await fetch(api(`/token-meta?token=${raw}`))).json(); } catch {}
    if (!meta || !meta.symbol) { err.textContent = t('pc.notToken'); return; }
    Object.assign(ls, { token: raw, decimals: Number(meta.decimals ?? 18), symbol: isWbnb(raw) ? 'BNB' : meta.symbol, name: meta.name || '', exists: null, ref: 0 });
    $('lsSym').textContent = ls.symbol;
    $('lsNameShow').textContent = ls.name && ls.name !== ls.symbol ? ls.name : '';
    $('lsAddr').textContent = raw.slice(0, 10) + '…' + raw.slice(-8); $('lsAddr').title = raw;
    $('lsDec').textContent = String(ls.decimals);
    $('lsRef').textContent = '-'; $('lsDepth').textContent = '-';
    let all = [];
    try { all = aliasPairs(await (await fetch(api('/pairs'))).json()); } catch {}
    const ex = (Array.isArray(all) ? all : []).find((p) => String(p.base).toLowerCase() === raw.toLowerCase());
    lsPickLogo(ex?.logo ? [ex.logo, ...(meta.logoCandidates || [])] : meta.logoCandidates);
    try {
      const j = await (await fetch(api(`/ref-price?token=${raw}`))).json();
      if (j && j.price > 0) { ls.ref = Number(j.price); $('lsRef').textContent = `${poolPriceStr(ls.ref)} USDT`; $('lsDepth').textContent = j.depthUsdt ? `$${Math.round(Number(j.depthUsdt)).toLocaleString('en-US')}` : '-'; }
      else { $('lsRef').textContent = t('pc.noRefShort'); }
    } catch {}
    const badge = $('lsBadge');
    $('lsToken').classList.remove('hide');
    if (ex) {
      ls.exists = ex;
      badge.className = 'pc-pill ok'; badge.textContent = t('pc.bListed');
      const mine = account && String(ex.creator || '').toLowerCase() === account.toLowerCase();
      const box = $('lsExisting');
      box.innerHTML = `<div class="pc-callout"><p>${esc(t('pc.exists').replace('{p}', pcSym(ex)).replace('{id}', ex.pairId))}</p>
        <div class="pc-actions"><button class="pool-cta slim" data-go="fund">${esc(t('pc.goFund'))}</button><button class="pc-btn2" data-go="host">${esc(t('pc.goHost'))}</button>
        ${mine ? `<a class="pc-textbtn" data-route href="/info/${esc(ex.base)}">${esc(t('info.editLink'))}</a>` : ''}</div></div>`;
      for (const b of box.querySelectorAll('[data-go]')) b.onclick = () => setPoolTab(b.dataset.go);
      bindRoutes(box);
      box.classList.remove('hide');
      return;
    }
    badge.className = 'pc-pill'; badge.textContent = t('pc.bNotListed');

    $('lsName').value = ls.name || ls.symbol;
    for (const id of ['lsDesc', 'lsWeb', 'lsX', 'lsTg']) $(id).value = '';
    $('lsMore').open = false;

    if (ls.ref > 0) {
      $('lsPrice').value = poolPriceStr(ls.ref);
      $('lsPriceText').textContent = t('pc.priceAuto').replace('{p}', poolPriceStr(ls.ref));
      $('lsPriceFixed').classList.remove('hide'); $('lsPriceEditBox').classList.add('hide');
      $('lsPriceNote').textContent = t('pc.priceNote');
    } else {
      $('lsPrice').value = '';
      $('lsPriceFixed').classList.add('hide'); $('lsPriceEditBox').classList.remove('hide');
      $('lsPriceNote').textContent = t('pc.priceNeedNote');
    }
    $('lsSteps').classList.add('hide');
    for (const k of ['create', 'index', 'meta']) lsStep(k, '');
    $('lsErr').textContent = '';
    await lsRenderFee();
    $('lsForm').classList.remove('hide');
  } finally { btn.disabled = false; }
}
async function lsRenderFee() {
  const btn = $('lsSubmit'), note = $('lsFeeNote');
  let fee = null;
  try { fee = await pub.readContract({ address: CONFIG.listing, abi: listingCreateAbi, functionName: 'createFee' }); } catch {}
  const f = fee != null && fee > 0n ? formatUnits(fee, 18) : '';
  btn.textContent = f ? t('pc.listBtnFee').replace('{f}', f) : t('pc.listBtn');
  note.textContent = f ? t('pc.feeNote').replace('{f}', f) : t('pc.feeNoteFree');
}
async function lsSubmit() {
  const err = $('lsErr');
  err.textContent = '';
  if (!account || !wallet) { err.textContent = t('pool.needWallet'); return; }
  if (!ls.token || ls.exists) return;
  const price = Number(String($('lsPrice').value).replace(/,/g, ''));
  if (!(price > 0) || !Number.isFinite(price)) { $('lsPriceFixed').classList.add('hide'); $('lsPriceEditBox').classList.remove('hide'); $('lsPrice').focus(); err.textContent = t('pc.needPrice'); return; }
  const f = { displayName: $('lsName').value.trim() || ls.symbol, logo: $('lsLogo').value.trim(), description: $('lsDesc').value.trim(), website: $('lsWeb').value.trim(),
    twitter: $('lsX').value.trim(), contactTg: $('lsTg').value.trim(), discord: '', whitepaper: '', contactEmail: '' };
  for (const [k, ok] of Object.entries(INFO_RULES)) if (f[k] && !ok(f[k])) { $('lsMore').open = true; err.textContent = t('info.bad.' + k); return; }
  const btn = $('lsSubmit'); btn.disabled = true;
  const steps = $('lsSteps');
  try {
    try { const d = await chainDecimals(ls.token); if (d !== ls.decimals) { err.textContent = t('err.decMismatch'); return; } } catch {}
    const qDec = await usdtDecimals();
    const { tickNum, tickDen } = rawTick(priceTickDecimals(String(price)), ls.decimals, qDec);
    const minBaseQty = 10n ** BigInt(Math.max(ls.decimals - 3, 0));
    const minNotional = 10n ** BigInt(Math.max(qDec - 3, 0));
    let fee = 0n;
    try { fee = await pub.readContract({ address: CONFIG.listing, abi: listingCreateAbi, functionName: 'createFee' }); } catch {}
    if (fee > 0n) {
      let bnb = null; try { bnb = await pub.getBalance({ address: account }); } catch {}
      if (bnb !== null && bnb < fee) { err.textContent = t('pool.createFeeShort').replace('{fee}', formatUnits(fee, 18)); return; }
    }
    const args = [ls.token, tickNum, tickDen, minBaseQty, minNotional, 0n];
    try { await pub.simulateContract({ address: CONFIG.listing, abi: listingCreateAbi, functionName: 'createPair', args, value: fee, account }); }
    catch (e) {
      const hay = (JSON.stringify(e?.cause ?? '') + ' ' + (e?.message || '')).toLowerCase();
      if (e?.cause?.data?.errorName === 'PairExists' || hay.includes('0x3d77e891')) { await lsDetect(); return; }
      err.textContent = listingErrMsg(e); return;
    }
    steps.classList.remove('hide');
    lsStep('create', 'doing');
    const hash = await sendContractTx({ address: CONFIG.listing, abi: listingCreateAbi, functionName: 'createPair', args, value: fee, account });
    const rc = await waitOk(hash);
    let pairId = null;
    for (const log of rc.logs) {
      if (log.address.toLowerCase() !== CONFIG.listing.toLowerCase()) continue;
      if (log.topics && log.topics.length >= 2) { pairId = String(BigInt(log.topics[1])); break; }
    }
    if (!pairId) { try { pairId = String(await pub.readContract({ address: CONFIG.listing, abi: listingCreateAbi, functionName: 'pairCount' })); } catch {} }
    lsStep('create', 'done'); lsStep('index', 'doing');
    await waitForPairIndexed(pairId);
    lsStep('index', 'done'); lsStep('meta', 'doing');
    let metaOk = true;
    try { const r = await postListingInfo(pairId, f); metaOk = r.ok; if (!r.ok) err.textContent = r.msg; }
    catch (e) { metaOk = false; err.textContent = isRejected(e) ? t('pc.metaRejected') : t('info.saveFail'); }
    lsStep('meta', metaOk ? 'done' : 'fail');
    try { await loadPairs(); } catch {}
    $('lsToken').classList.add('hide');
    const done = $('lsDone');
    done.innerHTML = `<div class="pc-done-mark"></div>
      <h3>${esc(t('pc.listed').replace('{s}', ls.symbol))}</h3>
      <p class="pc-dim">${esc(t('pc.listedId').replace('{id}', pairId))}</p>
      <p>${esc(t(metaOk ? 'pc.listedNext' : 'pc.listedNoMeta'))}</p>
      <div class="pc-actions pc-actions-c"><button class="pool-cta" data-go="books" data-pair="${esc(pairId)}">${esc(t('bk.startMM'))}</button>
      <a class="pc-textbtn" data-route href="/info/${esc(ls.token)}">${esc(t('info.editLink'))}</a></div>`;
    for (const b of done.querySelectorAll('[data-go]')) b.onclick = () => { _bkNewPair = b.dataset.pair || null; setPoolTab(b.dataset.go); };
    bindRoutes(done);
    done.classList.remove('hide');
  } catch (e) {
    for (const k of ['create', 'index', 'meta']) { const li = document.querySelector(`#lsSteps [data-s="${k}"]`); if (li && li.classList.contains('doing')) lsStep(k, 'fail'); }
    err.textContent = isRejected(e) ? t('pool.userRejected') : txErrMsg(e, t('pc.listFail'));
  } finally { btn.disabled = false; }
}

async function pcStrategies() {
  if (_pcStrategies) return _pcStrategies;
  try { _pcStrategies = (await (await fetch(api('/mm/strategies'))).json()).strategies || []; } catch { _pcStrategies = []; }
  return _pcStrategies;
}

function canonicalParams(params) {
  const o = {};
  for (const k of Object.keys(params).sort()) o[k] = String(params[k]);
  return JSON.stringify(o);
}
const HOST_STATE_KEYS = ['ok', 'no_funds', 'thin', 'rejected', 'price_jump', 'no_anchor', 'out_of_range', 'maker_paused', 'pair_paused', 'paused', 'drift_limited', 'rate_limited', 'no_cap', 'not_hosted'];
function pcStatusText(h) {
  if (!h) return t('pc.stNone');
  if (!h.enabled) return t('pc.stPaused');
  const st = h.status?.state;
  if (!st) return t('pc.stStarting');
  let s = HOST_STATE_KEYS.includes(st) ? t('pc.hs.' + st) : st;
  if (st === 'ok') s = s.replace('{n}', String(h.live || 0));
  if (lang !== 'en' && h.status?.note && st !== 'ok') s += `（${h.status.note}）`;
  return s;
}

const MAJOR_TICKERS = { BNB: 'BNB', WBNB: 'BNB', BTCB: 'BTC', BTC: 'BTC', ETH: 'ETH', SOL: 'SOL', DOGE: 'DOGE', XRP: 'XRP', LINK: 'LINK', LTC: 'LTC', ADA: 'ADA', TRX: 'TRX',
  CAKE: 'CAKE', DOT: 'DOT', AVAX: 'AVAX', UNI: 'UNI', TWT: 'TWT', SHIB: 'SHIB', PEPE: 'PEPE', FIL: 'FIL', BCH: 'BCH', ATOM: 'ATOM', XVS: 'XVS', TON: 'TON', SUI: 'SUI', FDUSD: 'FDUSD' };
const majorTicker = (sym) => MAJOR_TICKERS[String(sym || '').toUpperCase()] || '';

const baseTickerOf = (s) => { const u = String(s || '').toUpperCase(); return /USDT$/.test(u) && u.length > 4 ? u.slice(0, -4) : u; };

const MAIN_PARAMS = { grid: ['lo', 'hi'] };

const MAX_U64 = 18446744073709551615n;

const acctBookAbi = parseAbi([
  'function getBook(address owner, uint32 book) view returns ((uint256 pairId, uint8 funding, bool paused, bool pausedByOwner, uint64 validFrom, address operator, uint64 opExpiry, uint128 invBase, uint128 invQuote, address exchange, uint32 epoch))',
]);
const guardBookAbi = parseAbi([
  'function bookCount(address) view returns (uint32)',
  'function createBook(uint256 pairId, uint8 funding) returns (uint32)',
  'function setWalletInventory(uint32 book, uint256 newBase, uint256 newQuote)',
  'function setBookSigner(uint32 book, address signer, uint64 expiry)',
  'function setBookOperator(uint32 book, address operator, uint64 expiry)',
  'function setBand(uint32 book, uint256 minNum, uint256 minDen, uint256 maxNum, uint256 maxDen)',
  'function setLimit(uint32 book, uint128 maxBaseOut, uint128 maxQuoteOut, uint32 window)',
  'function pauseBook(address owner_, uint32 book, bool paused)',
  'function voidBook(address owner_, uint32 book)',
  'function freeze(bool on)',
  'function allocated(address, address) view returns (uint256)',
  'function multicall(bytes[] data) returns (bytes[])',
]);
const exBookAbi = parseAbi([
  'function depositToBook(uint32 book, uint256 baseAmt, uint256 quoteAmt)',
  'function withdrawFromBook(uint32 book, uint256 baseAmt, uint256 quoteAmt)',
]);
let _bk = null;
const _bkOpen = new Set();
let _bkNewPair = null;

async function bkLoad() {
  const tk = pcSession(); if (!tk) return null;
  const r = await fetch(api(`/mm/books?owner=${account}`), { headers: { 'x-mm-session': tk } });
  if (r.status === 401) { try { localStorage.removeItem(pcSessKey()); } catch {} return null; }
  const j = await r.json().catch(() => null);
  if (!r.ok || !j) throw Object.assign(new Error('books'), { userMsg: pcApiErr(j, t('pc.loadFail')) });
  return j;
}
async function bkRender() { await pcGate('bkGate', 'bkBody', bkBody, 'books'); }

const bkSymOf = (b) => (isWbnb(b.base) ? 'BNB' : (b.baseSymbol || '?'));
const bkShort = (a) => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : '-');
const bkHuman = (raw, d) => { try { return raw == null ? '' : formatUnits(BigInt(raw), Number(d)); } catch { return ''; } };

function bkPriceFrac(str, bd, qd) {
  const n = parseUnits(str, 18); if (n === 0n) return [0n, 0n];
  let num = n * 10n ** BigInt(qd), den = 10n ** 18n * 10n ** BigInt(bd);
  let a = num, c = den; while (c) { [a, c] = [c, a % c]; }
  return [num / a, den / a];
}
const bkRaw = (v, d) => { const s = String(v || '').replace(/,/g, '').trim(); if (!s) return 0n; return parseUnits(s, Number(d)); };
const bkDate = (ts) => new Date(Number(ts) * 1000).toLocaleDateString(lang === 'en' ? 'en-US' : 'zh-CN');

function bkWho(b) {
  if (b.operatorKind === 'platform') return { k: 'platform', text: t('bk.whoPlatform') };
  if (b.operatorKind === 'other') return { k: 'other', text: t('bk.whoOther') };
  if (b.signers && b.signers.length) return { k: 'bot', text: t('bk.whoBot') };
  return { k: 'self', text: t('bk.whoSelf') };
}
function bkStatus(b, frozen) {
  if (frozen) return { cls: 'warn', text: t('bk.stFrozen') };
  if (b.paused) return { cls: 'warn', text: t(b.pausedByOwner ? 'bk.stPausedMe' : 'bk.stPausedHost') };
  if (b.hosted && b.operatorKind === 'platform') {
    if (!b.hosted.enabled) return { cls: 'warn', text: t('pc.stPaused') };
    const st = b.hosted.status?.state;
    return { cls: !st || st === 'ok' ? 'ok' : 'warn', text: pcStatusText(b.hosted) };
  }
  if (b.quotes.shown > 0) return { cls: 'ok', text: t('bk.stQuoting').replace('{n}', b.quotes.shown) };
  if (BigInt(b.invBase) === 0n && BigInt(b.invQuote) === 0n) return { cls: 'warn', text: t('bk.stNoFunds') };
  return { cls: '', text: t('bk.stIdle') };
}

async function bkBody(d) {
  _bk = d;
  $('bkErr').textContent = '';
  $('bkOwner').textContent = bkShort(account);

  const warns = [];
  for (const [tok, w] of Object.entries(d.wallet || {})) {
    const avail = BigInt(w.balance) < BigInt(w.allowance) ? BigInt(w.balance) : BigInt(w.allowance);
    if (BigInt(w.allocated) > avail) {
      const b = d.books.find((x) => x.base?.toLowerCase() === tok || x.quote?.toLowerCase() === tok);
      if (!b) continue;
      const isBase = b.base.toLowerCase() === tok, dec = isBase ? b.baseDecimals : b.quoteDecimals;
      const sym = isBase ? bkSymOf(b) : (b.quoteSymbol || 'USDT');
      const key = BigInt(w.balance) < BigInt(w.allocated) ? 'bk.warnBalance' : 'bk.warnAllowance';
      warns.push(t(key).replaceAll('{sym}', sym).replace('{n}', pcAmt(BigInt(w.allocated) - avail, dec)));
    }
  }
  $('bkWarn').innerHTML = warns.map((x) => `<p class="bk-warn">${esc(x)}</p>`).join('');
  if (d.multiplier > 1) $('bkWarn').insertAdjacentHTML('beforeend', `<p class="pc-dim bk-mult">${esc(t('bk.multOn').replace('{x}', d.multiplier))}</p>`);
  if (d.cert?.down) $('bkWarn').insertAdjacentHTML('beforeend', `<p class="bk-warn">${esc(t('bk.multDown').replace('{x}', d.cert.multiplier).replace('{p}', fmt(d.cert.down.ratioBps / 100, 1)))}</p>`);
  if (d.cert) bkRebate($('bkWarn'));
  const list = $('bkList');
  list.innerHTML = '';
  if (!d.books.length) list.innerHTML = `<div class="pc-empty bk-none"><p>${esc(t('bk.none'))}</p></div>`;
  for (const b of d.books) if (!b.error) list.appendChild(bkRow(b, d.frozen));

  $('bkDanger').innerHTML = d.frozen
    ? `<p class="bk-warn">${esc(t('bk.frozenNow'))}</p><button class="pool-cta slim" data-act="unfreeze">${esc(t('bk.unfreeze'))}</button>`
    : `<p class="pc-help">${esc(t('bk.freezeHint'))}</p><button class="pc-btn2 pc-danger" data-act="freeze">${esc(t('bk.freeze'))}</button>`;
  for (const btn of $('bkDanger').querySelectorAll('[data-act]')) btn.onclick = () => bkFreeze(btn.dataset.act === 'freeze');
  $('bkNewBtn').onclick = () => bkOpenNew(null);
  if (_bkNewPair) { const p = _bkNewPair; _bkNewPair = null; bkOpenNew(p); }
}

async function bkRebate(host) {
  const tk = pcSession();
  let r = null;
  try { const res = await fetch(api(`/mm/rebate?owner=${account}`), { headers: tk ? { 'x-mm-session': tk } : {} }); if (res.ok) r = await res.json(); } catch {}
  if (!r || !r.certified || !host) return;
  const s = r.stats || { uptimePct: 0, avgSpreadBps: null, avgDepth: 0 };
  const cur = r.tier ? r.tiers[r.tier - 1] : null;

  const next = r.tiers.filter((x) => x.pct > (cur ? cur.pct : -1)).sort((a, b) => a.pct - b.pct)[0] || null;
  const chk = (ok) => `<i class="bk-rb-dot${ok ? ' ok' : ''}"></i>`;
  const goal = next || cur;
  const el = document.createElement('div');
  el.className = 'bk-rebate';
  el.innerHTML = `<div class="bk-rb-head"><b>${esc(t('bk.rbTitle').replace('{m}', r.month))}</b><span class="pc-pill ${cur ? 'ok' : ''}">${esc(cur ? t('bk.rbTier').replace('{n}', cur.name).replace('{p}', cur.pct) : t('bk.rbNone'))}</span></div>
    ${goal ? `<div class="bk-rb-items">
      <span>${chk(s.uptimePct >= goal.uptimePct)}${esc(t('bk.rbUptime').replace('{v}', fmt(s.uptimePct, 1)).replace('{g}', goal.uptimePct))}</span>
      <span>${chk(s.avgSpreadBps !== null && s.avgSpreadBps <= goal.maxSpreadBps)}${esc(t('bk.rbSpread').replace('{v}', s.avgSpreadBps === null ? '-' : fmt(s.avgSpreadBps / 100, 2)).replace('{g}', fmt(goal.maxSpreadBps / 100, 2)))}</span>
      <span>${chk(s.avgDepth >= goal.minDepthUsdt)}${esc(t('bk.rbDepth').replace('{v}', fmt(s.avgDepth, 0)).replace('{g}', fmt(goal.minDepthUsdt, 0)))}</span>
    </div><p class="pc-help">${esc(t(next ? 'bk.rbNext' : 'bk.rbTop').replace('{n}', goal.name).replace('{p}', goal.pct))}</p>` : ''}`;
  host.appendChild(el);
}

function bkRow(b, frozen) {
  const sym = bkSymOf(b), bd = b.baseDecimals, qd = b.quoteDecimals;
  const who = bkWho(b), st = bkStatus(b, frozen);
  const short = b.effBase !== null && (BigInt(b.effBase) < BigInt(b.invBase) || BigInt(b.effQuote) < BigInt(b.invQuote));
  const row = document.createElement('div');
  row.className = 'bk-row';
  row.dataset.bk = String(b.book);
  row.innerHTML = `<div class="bk-sum">
      <div class="bk-pair">${pcLogo(sym, b.pairId)}<b>${esc(sym)}/${esc(b.quoteSymbol || 'USDT')}</b><span class="pc-dim">#${esc(b.book)}</span></div>
      <div class="bk-who"><span class="pc-pill">${esc(who.text)}</span></div>
      <div class="bk-inv"><span class="bk-where ${b.funding === 'deposit' ? 'dep' : 'wal'}">${esc(t(b.funding === 'deposit' ? 'bk.fundDeposit' : 'bk.fundWallet'))}</span><span>${esc(pcAmt(b.invBase, bd))} ${esc(sym)}</span><span>${esc(pcAmt(b.invQuote, qd, 2))} ${esc(b.quoteSymbol || 'USDT')}</span>${short ? `<span class="pc-pill warn">${esc(t('bk.short'))}</span>` : ''}</div>
      <div class="bk-st"><span class="pc-pill ${st.cls}">${esc(st.text)}</span></div>
      <div class="bk-acts">
        <button class="pc-textbtn" data-act="${b.paused ? 'resume' : 'pause'}">${esc(t(b.paused ? 'bk.resume' : 'bk.pause'))}</button>
        <button class="pc-btn2" data-act="toggle">${esc(t('bk.settings'))}</button>
      </div>
    </div>
    <div class="bk-edit${_bkOpen.has(String(b.book)) ? '' : ' hide'}"></div>`;
  const ed = row.querySelector('.bk-edit');
  if (_bkOpen.has(String(b.book))) bkEditor(b, ed);
  for (const btn of row.querySelectorAll('.bk-sum [data-act]')) {
    btn.onclick = () => {
      const a = btn.dataset.act;
      if (a === 'toggle') {
        const open = ed.classList.toggle('hide') === false;
        if (open) { _bkOpen.add(String(b.book)); bkEditor(b, ed); } else _bkOpen.delete(String(b.book));
        return;
      }
      bkTx(row, t(a === 'pause' ? 'bk.pausing' : 'bk.resuming'), [{ address: CONFIG.settler, abi: guardBookAbi, functionName: 'pauseBook', args: [account, b.book, a === 'pause'], gas: 150000n }], t(a === 'pause' ? 'bk.paused' : 'bk.resumed'));
    };
  }
  return row;
}

function bkEditor(b, ed) {
  const sym = bkSymOf(b), qsym = b.quoteSymbol || 'USDT', bd = b.baseDecimals, qd = b.quoteDecimals;
  const who = bkWho(b);
  const view = ed.dataset.who || (who.k === 'other' ? 'bot' : who.k);
  const fundHtml = b.funding === 'wallet'
    ? `<p class="pc-help">${esc(t('bk.walletHint'))}</p>
       <div class="pc-grid2">
         <div class="pc-input-unit"><input data-f="ib" inputmode="decimal" value="${esc(bkHuman(b.invBase, bd))}"><span>${esc(sym)}</span></div>
         <div class="pc-input-unit"><input data-f="iq" inputmode="decimal" value="${esc(bkHuman(b.invQuote, qd))}"><span>${esc(qsym)}</span></div>
       </div>
       <div class="pc-actions"><button class="pool-cta slim" data-act="inv">${esc(t('bk.saveInv'))}</button><button class="pc-textbtn" data-act="invAll">${esc(t('bk.useAll'))}</button></div>`
    : `<p class="pc-help">${esc(t('bk.depositHint'))}</p>
       <div class="pc-grid2">
         <div class="pc-input-unit"><input data-f="db" inputmode="decimal" placeholder="0"><span>${esc(sym)}</span></div>
         <div class="pc-input-unit"><input data-f="dq" inputmode="decimal" placeholder="0"><span>${esc(qsym)}</span></div>
       </div>
       <div class="pc-actions"><button class="pool-cta slim" data-act="deposit">${esc(t('bk.deposit'))}</button><button class="pc-btn2" data-act="withdraw">${esc(t('bk.withdraw'))}</button></div>`;
  const seg = (v) => `<button type="button" data-v="${v}"${view === v ? ' class="on"' : ''}>${esc(t('bk.who.' + v))}</button>`;
  const signers = (b.signers || []).map((s) => `<div class="bk-signer"><span class="mono">${esc(bkShort(s.signer))}</span><span class="pc-dim">${esc(t('bk.until').replace('{d}', bkDate(s.expiry)))}</span><button class="pc-textbtn pc-danger" data-act="unsign" data-a="${esc(s.signer)}">${esc(t('bk.revoke'))}</button></div>`).join('');
  const lim = b.limit;
  const wbnbNote = isWbnb(b.base) ? `<p class="pc-help">${esc(t(b.funding === 'wallet' ? 'bk.wbnbWallet' : 'bk.wbnbDeposit'))}</p>` : '';
  ed.innerHTML = `
    <div class="bk-sec"><div class="pc-label">${esc(t(b.funding === 'wallet' ? 'bk.secInvWallet' : 'bk.secInvDeposit'))}</div>${fundHtml}${wbnbNote}</div>
    <div class="bk-sec"><div class="pc-label">${esc(t('bk.secWho'))}</div>
      ${(b.operatorKind || (b.signers || []).length) && !b.band?.set ? `<p class="bk-warn">${esc(t('bk.noBand'))}</p>` : ''}
      ${(b.operatorKind || (b.signers || []).length) && !b.limit?.ceilSet ? `<p class="bk-warn">${esc(t('bk.noCeil'))}</p>` : ''}
      <div class="pc-seg" data-f="who">${seg('platform')}${seg('bot')}${seg('self')}</div>
      <div data-f="whoBody"></div>
    </div>
    <div class="bk-sec">
      <div class="pc-label">${esc(t('bk.band'))}</div>
      <p class="pc-help"><b data-f="curPx">${esc(bkRefPrice(b) > 0 ? t('bk.curPrice').replace('{p}', poolPriceStr(bkRefPrice(b))).replace('{q}', qsym) : t('bk.curPriceNone'))}</b></p>
      <p class="pc-help">${esc(t('bk.bandHint'))}</p>
      <div class="pc-grid2">
        <div class="pc-input-unit"><input data-f="lo" inputmode="decimal" placeholder="${esc(t('bk.noLimit'))}" value="${b.band.lo ? esc(poolPriceStr(b.band.lo)) : ''}"><span>${esc(t('bk.low'))}</span></div>
        <div class="pc-input-unit"><input data-f="hi" inputmode="decimal" placeholder="${esc(t('bk.noLimit'))}" value="${b.band.hi ? esc(poolPriceStr(b.band.hi)) : ''}"><span>${esc(t('bk.high'))}</span></div>
      </div>
      <div class="pc-actions"><button class="pc-btn2" data-act="band">${esc(t('bk.saveBand'))}</button></div>
    </div>
    <details class="pc-more"><summary><b>${esc(t('pc.advanced'))}</b><span class="pc-dim">${esc(t('bk.advHint'))}</span></summary><div class="pc-more-body">
      <div class="pc-label">${esc(t('bk.limit'))}</div>
      <p class="pc-help">${esc(t('bk.limitHint'))}</p>
      <div class="pc-grid3">
        <div class="pc-input-unit"><input data-f="lb" inputmode="decimal" placeholder="${esc(t('bk.noLimit'))}" value="${lim.window ? esc(bkHuman(lim.maxBaseOut, bd)) : ''}"><span>${esc(sym)}</span></div>
        <div class="pc-input-unit"><input data-f="lq" inputmode="decimal" placeholder="${esc(t('bk.noLimit'))}" value="${lim.window ? esc(bkHuman(lim.maxQuoteOut, qd)) : ''}"><span>${esc(qsym)}</span></div>
        <div class="pc-input-unit"><input data-f="lw" inputmode="numeric" value="${lim.window ? esc(String(Math.round(lim.window / 3600 * 100) / 100)) : '1'}"><span>${esc(t('bk.hours'))}</span></div>
      </div>
      <div class="pc-actions"><button class="pc-btn2" data-act="limit">${esc(t('bk.saveLimit'))}</button><button class="pc-textbtn" data-act="nolimit">${esc(t('bk.clearLimit'))}</button></div>
      <div class="pc-label">${esc(t('bk.void'))}</div>
      <p class="pc-help">${esc(t('bk.voidHint'))}</p>
      <div class="pc-actions"><button class="pc-btn2" data-act="void">${esc(t('bk.voidBtn'))}</button></div>
    </div></details>
    <p class="mmx-status" data-f="prog"></p>
    <p class="pool-err" data-f="err"></p>`;
  const q = (k) => ed.querySelector(`[data-f="${k}"]`);
  if (!(bkRefPrice(b) > 0)) {
    fetch(api(`/ref-price?token=${b.base}`)).then((r) => r.json()).then((j) => {
      const el = q('curPx');
      if (el && j && j.price > 0) el.textContent = t('bk.curPrice').replace('{p}', poolPriceStr(Number(j.price))).replace('{q}', qsym);
    }).catch(() => {});
  }
  const renderWho = () => {
    const v = ed.dataset.who || view;
    for (const x of q('who').querySelectorAll('button')) x.classList.toggle('on', x.dataset.v === v);
    const box = q('whoBody');
    if (v === 'platform') {
      if (b.operatorKind !== 'platform') {
        box.innerHTML = `<p class="pc-help">${esc(t('bk.platformHint'))}</p><p class="pc-help">${esc(t('bk.guardNote'))}</p>${bkGuardWarn(b)}<div class="pc-actions"><button class="pool-cta slim" data-act="toPlatform">${esc(t('bk.toPlatform'))}</button></div>`;
      } else {
        box.innerHTML = '';
        bkHostEditor(b, box);
      }
    } else if (v === 'bot') {
      box.innerHTML = `${signers ? `<div class="bk-signers">${signers}</div>` : `<p class="pc-dim">${esc(t('bk.noSigner'))}</p>`}
        <div class="bk-add-signer">
          <input data-f="sa" placeholder="${esc(t('bk.signerPh'))}" spellcheck="false">
          <div class="pc-input-unit"><input data-f="sd" inputmode="numeric" value="90"><span>${esc(t('bk.days'))}</span></div>
          <button class="pc-btn2" data-act="sign">${esc(t('bk.addSigner'))}</button>
        </div>
        <p class="pc-help">${esc(t('bk.botHint'))} <a class="pc-textbtn" data-route href="/pool/api">${esc(t('bk.toApi'))}</a></p>
        ${b.operatorKind === 'other' ? `<p class="pc-help">${esc(t('bk.otherOp').replace('{a}', bkShort(b.operator)))} <button class="pc-textbtn pc-danger" data-act="unop">${esc(t('bk.revoke'))}</button></p>` : ''}`;
      bindRoutes(box);
    } else {
      box.innerHTML = `<p class="pc-help">${esc(t('bk.selfHint'))} <a class="pc-textbtn" href="/api.html">${esc(t('nav.apiDocs'))}</a></p>`;
    }
    bkBindActs(b, ed, box);
  };
  for (const x of q('who').querySelectorAll('button')) x.onclick = () => { ed.dataset.who = x.dataset.v; renderWho(); };
  renderWho();
  bkBindActs(b, ed, ed);
}

let _bkDataDays = 7, _bkDataSeq = 0;
async function dataRender() { await pcGate('dataGate', 'dataBody', (d) => bkData(d, _bkDataDays), 'books'); }

async function apiReadyRender() {
  await pcGate('apiReadyGate', 'apiReadyBody', (d) => {
    const books = (d.books || []).filter((b) => !b.error);
    const ok = (v) => `<b class="${v ? 'up' : 'down'}">${esc(t(v ? 'mk.yes' : 'mk.no'))}</b>`;
    $('apiReadyBody').innerHTML = !books.length ? `<p class="pc-dim">${esc(t('bk.none'))}</p>` : `
      <div class="bk-data-table bk-ready">
        <div class="bk-data-row bk-data-hd"><span>${esc(t('bk.pair'))}</span><span>${esc(t('mk.colSigner'))}</span><span>${esc(t('bk.band'))}</span><span>${esc(t('bk.limit'))}</span></div>
        ${books.map((b) => `<div class="bk-data-row"><span class="bk-data-name">${esc(bkSymOf(b))}/${esc(b.quoteSymbol || 'USDT')} <i class="pc-dim">#${esc(b.book)}</i></span><span>${esc(b.operatorKind === 'platform' ? t('bk.whoPlatform') : (b.signers || []).length ? (b.signers || []).map((s) => bkShort(s.signer)).join(', ') : t('mk.selfSign'))}</span>${ok(b.band?.set)}${ok(b.limit?.ceilSet)}</div>`).join('')}
      </div>
      <p class="pc-help">${esc(t('mk.readyHint'))} <a class="pc-textbtn" data-route href="/pool/books">${esc(t('mk.toBooks'))}</a></p>`;
    bindRoutes($('apiReadyBody'));
  }, 'books');
}

async function bkData(d, days) {
  const box = $('bkData'); if (!box) return;
  _bkDataDays = days;
  const seq = ++_bkDataSeq;
  const books = (d.books || []).filter((b) => !b.error);
  if (!books.length) { box.innerHTML = ''; return; }
  const tabs = [1, 7, 30].map((n) => `<button type="button" data-d="${n}"${n === days ? ' class="on"' : ''}>${esc(t('bk.rpDays').replace('{n}', n))}</button>`).join('');
  const head = `<div class="bk-rp-head"><div class="pc-label">${esc(t('bk.dataTitle'))}</div><div class="pc-seg pc-seg-sm">${tabs}</div></div>`;
  box.innerHTML = `${head}<p class="pc-dim">${esc(t('pc.loading'))}</p>`;
  const bind = () => { for (const x of box.querySelectorAll('[data-d]')) x.onclick = () => bkData(d, Number(x.dataset.d)); };
  bind();
  const tk = pcSession();
  const rows = [];
  let next = 0;
  const work = async () => {
    while (next < books.length) {
      const b = books[next++];
      try {
        const res = await fetch(api(`/mm/books/report?owner=${account}&book=${b.book}&days=${days}`), { headers: tk ? { 'x-mm-session': tk } : {} });
        const r = await res.json().catch(() => null);
        if (res.ok && r) rows.push({ b, r });
      } catch {}
    }
  };
  await Promise.all([work(), work(), work()]);
  if (seq !== _bkDataSeq) return;
  if (!rows.length) { box.innerHTML = `${head}<p class="pc-dim">${esc(t('bk.rpFail'))}</p>`; bind(); return; }
  rows.sort((x, y) => Number(x.b.book) - Number(y.b.book));
  const qs = new Set(rows.map((x) => x.b.quoteSymbol || 'USDT'));
  const unit = qs.size === 1 ? ` ${[...qs][0]}` : '';
  const money = (v) => (v === null || v === undefined ? '-' : `${v < 0 ? '-' : ''}${fmt(Math.abs(v), Math.abs(v) >= 100 ? 2 : 4)}`);
  const pct = (v) => (v === null || v === undefined ? '-' : `${fmt(v, 1)}%`);
  const sum = (f) => rows.reduce((a, x) => a + (Number(f(x.r)) || 0), 0);
  const pnls = rows.filter((x) => x.r.pnlVsHold !== null);
  const pnl = pnls.length ? pnls.reduce((a, x) => a + x.r.pnlVsHold, 0) : null;
  const ups = rows.filter((x) => x.r.uptimePct !== null);
  const up = ups.length ? ups.reduce((a, x) => a + x.r.uptimePct, 0) / ups.length : null;
  const cls = (v) => (v === null ? '' : v >= 0 ? 'up' : 'down');
  const line = (x) => `<div class="bk-data-row"><span class="bk-data-name">${pcLogo(bkSymOf(x.b), x.b.pairId, true)}${esc(bkSymOf(x.b))}/${esc(x.b.quoteSymbol || 'USDT')} <i class="pc-dim">#${esc(x.b.book)}</i></span><b class="${cls(x.r.pnlVsHold)}">${esc(x.r.pnlVsHold === null ? '-' : (x.r.pnlVsHold > 0 ? '+' : '') + money(x.r.pnlVsHold))}</b><span>${esc(money(x.r.volume))}</span><span>${esc(pct(x.r.uptimePct))}</span><span>${esc(money(x.r.fees))}</span></div>`;
  box.innerHTML = `${head}
    <div class="bk-rp-grid">
      <div class="bk-rp-main"><span class="pc-dim">${esc(t('bk.rpPnl'))}</span><b class="${cls(pnl)}">${esc(pnl === null ? '-' : (pnl > 0 ? '+' : '') + money(pnl) + unit)}</b></div>
      <div><span class="pc-dim">${esc(t('bk.rpVolume'))}</span><b>${esc(money(sum((r) => r.volume)) + unit)}</b><span class="pc-dim">${esc(t('bk.rpFills').replace('{n}', sum((r) => r.fills)))}</span></div>
      <div><span class="pc-dim">${esc(t('bk.rpUptime'))}</span><b>${esc(pct(up))}</b><span class="pc-dim">${esc(t('bk.dataAvg'))}</span></div>
      <div><span class="pc-dim">${esc(t('bk.rpFees'))}</span><b>${esc(money(sum((r) => r.fees)) + unit)}</b></div>
    </div>
    <div class="bk-data-table">
      <div class="bk-data-row bk-data-hd"><span>${esc(t('bk.pair'))}</span><span>${esc(t('bk.rpPnlShort'))}</span><span>${esc(t('bk.rpVolume'))}</span><span>${esc(t('bk.rpUptime'))}</span><span>${esc(t('bk.rpFees'))}</span></div>
      ${rows.map(line).join('')}
    </div>
    <p class="pc-help">${esc(t('bk.rpHint'))}</p>`;
  bind();
}

async function bkHostEditor(b, box) {
  const strategies = await pcStrategies();
  const h = b.hosted;
  const sym = bkSymOf(b), major = majorTicker(sym);

  const srcOf = (v) => (v === 'binance' || v === 'okx' || v === 'cex' ? 'cex' : v === 'pancake' ? 'pancake' : v ? 'curve' : '');
  const st = { strategy: h?.strategy && strategies.some((s) => s.id === h.strategy) ? h.strategy : 'auto', src: srcOf(h?.priceSource) || (major ? 'cex' : 'curve') };
  const tiles = strategies.map((s) => `<button type="button" class="hs-tile${s.id === st.strategy ? ' on' : ''}" data-s="${esc(s.id)}"><b>${esc(pcLang(s.name))}</b><span>${esc(pcLang(s.desc))}</span></button>`).join('');
  const segBtn = (v, k) => `<button type="button" data-v="${v}"${st.src === v ? ' class="on"' : ''}>${esc(t(k))}</button>`;
  box.innerHTML = `${h ? `<p class="hs-status">${esc(pcStatusText(h))}</p>` : ''}
    <div class="hs-tiles">${tiles}</div>
    <div data-h="mainParams"></div>
    <div class="pc-label">${esc(t('pc.priceSrc'))}</div>
    <div class="pc-seg" data-h="src">${segBtn('curve', 'pc.srcCurveShort')}${segBtn('cex', 'pc.srcCexShort')}${segBtn('pancake', 'pc.srcPancakeShort')}</div>
    <p class="pc-help" data-h="srcTip"></p>
    <div class="hs-src-in">
      <div data-h="symBox" class="pc-input-pre"><span>${esc(t('pc.symbol'))}</span><input data-h="symbol" value="${esc(h?.symbol ? baseTickerOf(h.symbol) : (major || sym))}"></div>
      <div data-h="fixBox" class="pc-input-unit"><input data-h="fixed" inputmode="decimal" placeholder="${esc(t('pc.fixedPricePh'))}" value="${esc(h?.fixedPrice ? String(h.fixedPrice) : '')}"><span>USDT</span></div>
    </div>
    <details class="pc-more" data-h="adv"><summary><b>${esc(t('pc.advanced'))}</b><span class="pc-dim">${esc(t('pc.advancedHint'))}</span></summary><div class="pc-more-body" data-h="advParams"></div></details>
    <div class="pc-actions">
      <button class="pool-cta slim" data-act="host">${esc(t(!h ? 'pc.start' : h.enabled ? 'pc.save' : 'pc.saveResume'))}</button>
      ${h && h.enabled ? `<button class="pc-textbtn" data-act="hostPause">${esc(t('pc.pause'))}</button>` : ''}
      <span class="pc-sp"></span>
      ${h ? `<button class="pc-textbtn" data-act="unhost">${esc(t('pc.stop'))}</button>` : ''}
      <button class="pc-textbtn pc-danger" data-act="unop">${esc(t('bk.revokeHost'))}</button>
    </div>`;
  const q = (k) => box.querySelector(`[data-h="${k}"]`);
  const renderParams = () => {
    const def = strategies.find((s) => s.id === st.strategy) || { params: [] };
    const cur = h && h.strategy === def.id ? (h.strategyParams || {}) : {};
    const main = MAIN_PARAMS[def.id] || [];
    const field = (ps) => {
      const v = cur[ps.key] ?? ps.default;
      const unit = ps.unit ? pcLang(ps.unit) : '';
      if (ps.type === 'bool') return `<label class="pc-check"><input type="checkbox" data-p="${esc(ps.key)}"${v ? ' checked' : ''}><span><b>${esc(pcLang(ps.label))}</b><span class="pc-dim">${esc(pcLang(ps.help))}</span></span></label>`;
      let input;
      if (ps.type === 'select') input = `<div class="pc-seg pc-seg-sm" data-p="${esc(ps.key)}" data-val="${esc(String(v))}">${ps.options.map((o) => `<button type="button" data-v="${esc(o.value)}"${String(o.value) === String(v) ? ' class="on"' : ''}>${esc(pcLang(o.label))}</button>`).join('')}</div>`;
      else {
        const val = (ps.key === 'lo' || ps.key === 'hi') ? (Number(v) > 0 ? String(v) : '') : String(v);
        input = unit ? `<div class="pc-input-unit"><input data-p="${esc(ps.key)}" inputmode="decimal" value="${esc(val)}"><span>${esc(unit)}</span></div>` : `<input data-p="${esc(ps.key)}" inputmode="decimal" value="${esc(val)}">`;
      }
      return `<div class="pc-field"><label class="pc-label">${esc(pcLang(ps.label))}</label>${input}<p class="pc-help">${esc(pcLang(ps.help))}</p></div>`;
    };
    const mainPs = def.params.filter((ps) => main.includes(ps.key)), advPs = def.params.filter((ps) => !main.includes(ps.key));
    q('mainParams').innerHTML = mainPs.length ? `<div class="pc-grid2">${mainPs.map(field).join('')}</div>` : '';
    q('advParams').innerHTML = advPs.map(field).join('');
    q('adv').hidden = !advPs.length;
    for (const sg of box.querySelectorAll('.pc-seg[data-p]')) for (const x of sg.querySelectorAll('button')) x.onclick = () => { sg.dataset.val = x.dataset.v; for (const y of sg.querySelectorAll('button')) y.classList.toggle('on', y === x); };
  };
  const renderSrc = () => {
    for (const x of q('src').querySelectorAll('button')) x.classList.toggle('on', x.dataset.v === st.src);
    q('symBox').hidden = st.src !== 'cex'; q('fixBox').hidden = st.src !== 'curve';
    q('srcTip').textContent = t(st.src === 'cex' ? 'pc.srcCexTip' : st.src === 'pancake' ? 'pc.srcPancakeTip' : 'pc.srcCurveTip');
    if (st.src === 'curve' && !q('fixed').value) {
      const p = allPairs.find((x) => String(x.pairId) === String(b.pairId));
      if (p && Number(p.lastPrice) > 0) q('fixed').value = poolPriceStr(Number(p.lastPrice));
      else fetch(api(`/ref-price?token=${b.base}`)).then((r) => r.json()).then((j) => { if (j && j.price > 0 && !q('fixed').value) q('fixed').value = poolPriceStr(Number(j.price)); }).catch(() => {});
    }
  };
  for (const tl of box.querySelectorAll('.hs-tile')) tl.onclick = () => { st.strategy = tl.dataset.s; for (const x of box.querySelectorAll('.hs-tile')) x.classList.toggle('on', x === tl); renderParams(); };
  for (const x of q('src').querySelectorAll('button')) x.onclick = () => { st.src = x.dataset.v; renderSrc(); };
  renderParams(); renderSrc();
  box._hostState = st;
  bkBindActs(b, box.closest('.bk-edit'), box);
}

async function bkSubmitHost(b, box, enabled, say) {
  const strategies = await pcStrategies();
  const st = box._hostState || { strategy: 'auto', src: 'curve' };
  const def = strategies.find((s) => s.id === st.strategy);
  if (!def) throw Object.assign(new Error('strategy'), { userMsg: t('pc.needStrategy') });
  const params = {};
  for (const ps of def.params) {
    const el = box.querySelector(`[data-p="${ps.key}"]`); if (!el) continue;
    if (ps.type === 'bool') params[ps.key] = el.checked;
    else if (ps.type === 'select') params[ps.key] = el.dataset.val;
    else { const n = Number(String(el.value).replace(/,/g, '')); if (!Number.isFinite(n) || String(el.value).trim() === '') throw Object.assign(new Error('param'), { userMsg: t('pc.badParam').replace('{p}', pcLang(ps.label)) }); params[ps.key] = n; }
  }
  const priceSource = st.src;
  const symbol = priceSource === 'cex' ? String(box.querySelector('[data-h="symbol"]')?.value || '').trim().toUpperCase() : '';

  const fixedPrice = priceSource === 'curve' ? String(box.querySelector('[data-h="fixed"]')?.value || '').replace(/,/g, '').trim() : '';
  if (priceSource === 'cex' && !/^[A-Z0-9]{2,15}$/.test(symbol)) throw Object.assign(new Error('symbol'), { userMsg: t('pc.needSymbol') });
  if (priceSource === 'curve' && !(Number(fixedPrice) > 0)) throw Object.assign(new Error('price'), { userMsg: t('pc.needFixed') });
  await bkPostHost(b.book, st.strategy, params, priceSource, symbol, fixedPrice, enabled, say);
}
async function bkPostHost(book, strategy, params, priceSource, symbol, fixedPrice, enabled, say) {
  say(t('pc.stSign'));
  await ensureChainClock();
  const deadline = Math.floor(chainNow()) + 600, nonce = String(Date.now());
  const typedData = {
    types: {
      EIP712Domain: [{ name: 'name', type: 'string' }, { name: 'version', type: 'string' }, { name: 'chainId', type: 'uint256' }, { name: 'verifyingContract', type: 'address' }],
      MMHost: [
        { name: 'maker', type: 'address' }, { name: 'book', type: 'uint32' }, { name: 'strategy', type: 'string' }, { name: 'params', type: 'string' },
        { name: 'priceSource', type: 'string' }, { name: 'symbol', type: 'string' }, { name: 'fixedPrice', type: 'string' },
        { name: 'enabled', type: 'bool' }, { name: 'deadline', type: 'uint256' }, { name: 'nonce', type: 'uint256' },
      ],
    },
    domain: { name: 'SorDexHostedMM', version: '15', chainId: CONFIG.chainId, verifyingContract: CONFIG.settler },
    primaryType: 'MMHost',
    message: { maker: account, book: String(book), strategy, params: canonicalParams(params), priceSource, symbol, fixedPrice, enabled, deadline: String(deadline), nonce },
  };
  const signature = await prov().request({ method: 'eth_signTypedData_v4', params: [account, JSON.stringify(typedData)] });
  say(t('pc.stSubmit'));
  const r = await fetch(api('/mm/host'), { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ maker: account, book: String(book), strategy, params, priceSource, symbol, fixedPrice, enabled, signature, deadline, nonce }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error('host'), { userMsg: pcApiErr(j, t('pc.hostFail')) });
}
async function bkUnhost(book, say) {
  say(t('pc.stSign'));
  await ensureChainClock();
  const deadline = Math.floor(chainNow()) + 600, nonce = String(Date.now());
  const typedData = {
    types: {
      EIP712Domain: [{ name: 'name', type: 'string' }, { name: 'version', type: 'string' }, { name: 'chainId', type: 'uint256' }, { name: 'verifyingContract', type: 'address' }],
      MMUnhost: [{ name: 'maker', type: 'address' }, { name: 'book', type: 'uint32' }, { name: 'deadline', type: 'uint256' }, { name: 'nonce', type: 'uint256' }],
    },
    domain: { name: 'SorDexHostedMM', version: '15', chainId: CONFIG.chainId, verifyingContract: CONFIG.settler },
    primaryType: 'MMUnhost',
    message: { maker: account, book: String(book), deadline: String(deadline), nonce },
  };
  const signature = await prov().request({ method: 'eth_signTypedData_v4', params: [account, JSON.stringify(typedData)] });
  const r = await fetch(api('/mm/unhost'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ maker: account, book: String(book), signature, deadline, nonce }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok && r.status !== 404) throw Object.assign(new Error('unhost'), { userMsg: pcApiErr(j, t('pc.hostFail')) });
}

async function bkEnsureAllowance(token, need, say, sym, reserve = 0n) {
  if (need <= 0n) return;
  await ensureWrapped(token, need, say);
  const want = need + reserve;
  const cur = await pub.readContract({ address: token, abi: erc20Abi, functionName: 'allowance', args: [account, CONFIG.exchange] });
  if (cur >= want) return;
  say(t('bk.stApprove').replace('{sym}', sym));
  const h = await sendContractTx({ address: token, abi: erc20Abi, functionName: 'approve', args: [CONFIG.exchange, want], account });
  await waitOk(h);
}

async function bkTx(scope, startMsg, txs, doneMsg) {
  const prog = scope.querySelector('[data-f="prog"]') || $('bkProg'), err = scope.querySelector('[data-f="err"]') || $('bkErr');
  err.textContent = '';
  const btns = [...scope.querySelectorAll('button')];
  btns.forEach((x) => { x.disabled = true; });
  try {
    prog.style.color = 'var(--muted)'; prog.textContent = startMsg;
    for (const tx of txs) { const h = await sendContractTx({ ...tx, account }); await waitOk(h); }
    prog.textContent = '';
    toast(doneMsg, 'ok', 2500);
    await bkRender();
  } catch (e) {
    prog.textContent = '';
    err.textContent = isRejected(e) ? t('pool.userRejected') : (e?.userMsg || txErrMsg(e, t('pc.txFail')));
    btns.forEach((x) => { x.disabled = false; });
  }
}

async function bkRun(scope, fn, doneMsg) {
  const prog = scope.querySelector('[data-f="prog"]') || $('bkProg'), err = scope.querySelector('[data-f="err"]') || $('bkErr');
  err.textContent = '';
  const btns = [...scope.querySelectorAll('button')];
  btns.forEach((x) => { x.disabled = true; });
  const say = (m) => { prog.style.color = 'var(--muted)'; prog.textContent = m; };
  try {
    if (!account || !wallet) throw Object.assign(new Error('wallet'), { userMsg: t('pool.needWallet') });
    await fn(say);
    prog.textContent = '';
    toast(doneMsg, 'ok', 2500);
    await bkRender();
  } catch (e) {
    prog.textContent = '';
    err.textContent = isRejected(e) ? t('pool.userRejected') : (e?.userMsg || txErrMsg(e, t('pc.txFail')));
    btns.forEach((x) => { x.disabled = false; });
  }
}

function bkBindActs(b, ed, scope) {
  const q = (k) => ed.querySelector(`[data-f="${k}"]`);
  const sym = bkSymOf(b), qsym = b.quoteSymbol || 'USDT', bd = b.baseDecimals, qd = b.quoteDecimals;
  const bad = (k) => { throw Object.assign(new Error(k), { userMsg: t(k) }); };
  const num = (k, d) => { try { return bkRaw(q(k)?.value, d); } catch { return bad('bk.badAmount'); } };
  for (const btn of scope.querySelectorAll('[data-act]')) {
    if (btn.closest('.bk-sum')) continue;
    const a = btn.dataset.act;
    btn.onclick = async () => {
      if (a === 'inv') return bkRun(ed, async (say) => {
        const nb = num('ib', bd), nq = num('iq', qd);
        const w = _bk?.wallet || {};
        const allocAfter = (tok, cur, next) => BigInt(w[tok.toLowerCase()]?.allocated ?? '0') - BigInt(cur) + next;
        await bkEnsureAllowance(b.base, allocAfter(b.base, b.invBase, nb), say, sym);
        await bkEnsureAllowance(b.quote, allocAfter(b.quote, b.invQuote, nq), say, qsym);
        say(t('bk.stConfirm'));
        await waitOk(await sendContractTx({ address: CONFIG.settler, abi: guardBookAbi, functionName: 'setWalletInventory', args: [b.book, nb, nq], account }));
      }, t('bk.invSaved'));
      if (a === 'invAll') {
        const [bb, bq] = await Promise.all([
          pub.readContract({ address: b.base, abi: erc20Abi, functionName: 'balanceOf', args: [account] }).catch(() => null),
          pub.readContract({ address: b.quote, abi: erc20Abi, functionName: 'balanceOf', args: [account] }).catch(() => null),
        ]);
        const w = _bk?.wallet || {};
        const others = (tok, cur) => BigInt(w[tok.toLowerCase()]?.allocated ?? '0') - BigInt(cur);
        if (bb !== null) { const v = (await withSpare(b.base, bb)) - others(b.base, b.invBase); q('ib').value = formatUnits(v > 0n ? v : 0n, bd); }
        if (bq !== null) { const v = bq - others(b.quote, b.invQuote); q('iq').value = formatUnits(v > 0n ? v : 0n, qd); }
        return;
      }
      if (a === 'deposit') return bkRun(ed, async (say) => {
        const db = num('db', bd), dq = num('dq', qd);
        if (db === 0n && dq === 0n) bad('bk.needAmount');

        if (db > 0n) await bkEnsureAllowance(b.base, db, say, sym, await mmAllocated(b.base));
        if (dq > 0n) await bkEnsureAllowance(b.quote, dq, say, qsym, await mmAllocated(b.quote));
        say(t('bk.stConfirm'));
        await waitOk(await sendContractTx({ address: CONFIG.exchange, abi: exBookAbi, functionName: 'depositToBook', args: [b.book, db, dq], account }));
      }, t('bk.deposited'));
      if (a === 'withdraw') return bkRun(ed, async (say) => {
        const db = num('db', bd), dq = num('dq', qd);
        if (db === 0n && dq === 0n) bad('bk.needAmount');
        if (db > BigInt(b.invBase) || dq > BigInt(b.invQuote)) bad('bk.overWithdraw');
        say(t('bk.stConfirm'));
        await waitOk(await sendContractTx({ address: CONFIG.exchange, abi: exBookAbi, functionName: 'withdrawFromBook', args: [b.book, db, dq], account }));
      }, t('bk.withdrawn'));
      if (a === 'toPlatform') return bkRun(ed, async (say) => {
        if (!CONFIG.mmHost) bad('pc.hostDown');
        say(t('bk.stConfirm'));
        const calls = [encodeFunctionData({ abi: guardBookAbi, functionName: 'setBookOperator', args: [b.book, CONFIG.mmHost, MAX_U64] }), ...bkGuardCalls(b.book, bkGuardState(b), bkRefPrice(b))];
        await waitOk(await sendContractTx({ address: CONFIG.settler, abi: guardBookAbi, functionName: 'multicall', args: [calls], account }));
      }, t('bk.platformOn'));
      if (a === 'host' || a === 'hostPause') return bkRun(ed, (say) => bkSubmitHost(b, scope, a === 'host', say), t(a === 'host' ? 'pc.hostSaved' : 'pc.hostPausedMsg'));
      if (a === 'unhost') { if (!window.confirm(t('bk.unhostAsk'))) return; return bkRun(ed, (say) => bkUnhost(b.book, say), t('pc.stopped')); }
      if (a === 'unop') {
        if (!window.confirm(t('bk.unopAsk'))) return;
        return bkRun(ed, async (say) => {
          if (b.hosted) { try { await bkUnhost(b.book, say); } catch {} }
          say(t('bk.stConfirm'));
          await waitOk(await sendContractTx({ address: CONFIG.settler, abi: guardBookAbi, functionName: 'setBookOperator', args: [b.book, b.operator || CONFIG.mmHost, 0n], account, gas: 200000n }));
        }, t('bk.opRevoked'));
      }
      if (a === 'sign') return bkRun(ed, async (say) => {
        const addr = String(q('sa')?.value || '').trim();
        const days = Math.floor(Number(q('sd')?.value || 0));
        if (!/^0x[0-9a-fA-F]{40}$/.test(addr)) bad('bk.badSigner');
        if (addr.toLowerCase() === account.toLowerCase()) bad('bk.signerSelf');
        if (!(days >= 1 && days <= 3650)) bad('bk.badDays');
        await ensureChainClock();
        say(t('bk.stConfirm'));
        const calls = [encodeFunctionData({ abi: guardBookAbi, functionName: 'setBookSigner', args: [b.book, addr, BigInt(Math.floor(chainNow()) + days * 86400)] }), ...bkGuardCalls(b.book, bkGuardState(b), bkRefPrice(b))];
        await waitOk(await sendContractTx({ address: CONFIG.settler, abi: guardBookAbi, functionName: 'multicall', args: [calls], account }));
      }, t('bk.signerAdded'));
      if (a === 'unsign') {
        if (!window.confirm(t('bk.unsignAsk'))) return;
        return bkTx(ed, t('bk.stConfirm'), [{ address: CONFIG.settler, abi: guardBookAbi, functionName: 'setBookSigner', args: [b.book, btn.dataset.a, 0n], gas: 150000n }], t('bk.signerRevoked'));
      }
      if (a === 'band') return bkRun(ed, async (say) => {
        const frac = (x) => { const s = String(x || '').replace(/,/g, '').trim(); if (!s) return [0n, 0n]; try { return bkPriceFrac(s, bd, qd); } catch { bad('bk.badAmount'); } };
        const [minNum, minDen] = frac(q('lo').value), [maxNum, maxDen] = frac(q('hi').value);
        if (minDen && maxDen && minNum * maxDen > maxNum * minDen) bad('bk.badBand');
        say(t('bk.stConfirm'));
        await waitOk(await sendContractTx({ address: CONFIG.settler, abi: guardBookAbi, functionName: 'setBand', args: [b.book, minNum, minDen, maxNum, maxDen], account, gas: 200000n }));
      }, t('bk.bandSaved'));
      if (a === 'limit' || a === 'nolimit') return bkRun(ed, async (say) => {
        let lb = 0n, lq = 0n, win = 0;
        if (a === 'limit') {
          lb = num('lb', bd); lq = num('lq', qd);
          const hours = Number(q('lw').value);
          if (!(hours > 0)) bad('bk.badWindow');
          win = Math.round(hours * 3600);
          if (win < 60 || win > 30 * 86400) bad('bk.badWindow');
        }
        say(t('bk.stConfirm'));
        await waitOk(await sendContractTx({ address: CONFIG.settler, abi: guardBookAbi, functionName: 'setLimit', args: [b.book, lb, lq, win], account, gas: 200000n }));
      }, t(a === 'limit' ? 'bk.limitSaved' : 'bk.limitCleared'));
      if (a === 'void') return bkTx(ed, t('bk.stConfirm'), [{ address: CONFIG.settler, abi: guardBookAbi, functionName: 'voidBook', args: [account, b.book], gas: 120000n }], t('bk.voided'));
    };
  }
}

async function bkFreeze(on) {
  if (on && !window.confirm(t('bk.freezeAsk'))) return;
  await bkTx($('bkDanger'), t('bk.stConfirm'), [{ address: CONFIG.settler, abi: guardBookAbi, functionName: 'freeze', args: [on], gas: 120000n }], t(on ? 'bk.frozenDone' : 'bk.unfrozenDone'));
}

function bkOpenNew(preset) {
  const box = $('bkNew');
  const opts = allPairs.filter((p) => p.approved !== false && !p.paused);
  const sel = preset ? String(preset) : (opts[0] ? String(opts[0].pairId) : '');
  const pname = (p) => `${isWbnb(p.base) ? 'BNB' : (p.baseSymbol || '?')}/${p.quoteSymbol || 'USDT'}`;
  box.innerHTML = `<div class="pc-card bk-new">
      <div class="bk-new-head"><h3>${esc(t('bk.newTitle'))}</h3><button class="pc-textbtn" data-n="close">${esc(t('pc.cancel'))}</button></div>
      <label class="pc-label" for="bkNewPair">${esc(t('bk.pair'))}</label>
      <select id="bkNewPair">${opts.map((p) => `<option value="${esc(p.pairId)}"${String(p.pairId) === sel ? ' selected' : ''}>${esc(pname(p))} · #${esc(p.pairId)}</option>`).join('')}</select>
      <div class="pc-label">${esc(t('bk.secWho'))}</div>
      <div class="pc-seg" id="bkNewWho"><button type="button" data-v="platform" class="on">${esc(t('bk.who.platform'))}</button><button type="button" data-v="bot">${esc(t('bk.who.bot'))}</button><button type="button" data-v="self">${esc(t('bk.who.self'))}</button></div>
      <div id="bkNewBotBox" hidden>
        <div class="bk-add-signer">
          <input id="bkNewSa" placeholder="${esc(t('bk.signerPh'))}" spellcheck="false">
          <div class="pc-input-unit"><input id="bkNewSd" inputmode="numeric" value="90"><span>${esc(t('bk.days'))}</span></div>
        </div>
        <p class="pc-help">${esc(t('bk.botNewHint'))}</p>
        <div class="pc-label">${esc(t('bk.band'))}</div>
        <div class="pc-grid2">
          <div class="pc-input-unit"><input id="bkNewLo" inputmode="decimal"><span>${esc(t('bk.low'))}</span></div>
          <div class="pc-input-unit"><input id="bkNewHi" inputmode="decimal"><span>${esc(t('bk.high'))}</span></div>
        </div>
        <p class="pc-help"><b id="bkNewCur"></b></p>
        <p class="pc-help">${esc(t('bk.bandNewHint'))}</p>
      </div>
      <div class="pc-label">${esc(t('bk.funding'))}</div>
      <div class="pc-seg" id="bkNewFund"><button type="button" data-v="wallet" class="on">${esc(t('bk.fundWallet'))}</button><button type="button" data-v="deposit">${esc(t('bk.fundDeposit'))}</button></div>
      <p class="pc-help" id="bkNewFundTip"></p>
      <div class="pc-label">${esc(t('bk.amount'))}</div>
      <div class="pc-grid2">
        <div class="pc-input-unit"><input id="bkNewB" inputmode="decimal" placeholder="0"><span id="bkNewBSym">-</span></div>
        <div class="pc-input-unit"><input id="bkNewQ" inputmode="decimal" placeholder="0"><span>USDT</span></div>
      </div>
      <p class="pc-help" id="bkNewBal"></p>
      <p class="pc-help" id="bkNewWbnb" hidden>${esc(t('bk.wbnbNew'))}</p>
      <div id="bkNewPriceBox">
        <label class="pc-label" for="bkNewPrice">${esc(t('bk.openPrice'))}</label>
        <div class="pc-input-unit"><input id="bkNewPrice" inputmode="decimal"><span>USDT</span></div>
        <p class="pc-help">${esc(t('bk.openPriceHint'))}</p>
      </div>
      <div class="pc-actions"><button class="pool-cta" id="bkNewGo">${esc(t('bk.create'))}</button></div>
      <p class="mmx-status" data-f="prog"></p>
      <p class="pool-err" data-f="err"></p>
    </div>`;
  box.classList.remove('hide');
  const st = { who: 'platform', fund: 'wallet' };
  const pairOf = () => allPairs.find((p) => String(p.pairId) === $('bkNewPair').value);
  const refresh = async () => {
    for (const x of $('bkNewWho').querySelectorAll('button')) x.classList.toggle('on', x.dataset.v === st.who);
    for (const x of $('bkNewFund').querySelectorAll('button')) x.classList.toggle('on', x.dataset.v === st.fund);
    $('bkNewFundTip').textContent = t(st.fund === 'wallet' ? 'bk.fundWalletTip' : 'bk.fundDepositTip');
    $('bkNewPriceBox').hidden = st.who !== 'platform';
    $('bkNewBotBox').hidden = st.who !== 'bot';
    if (st.who === 'bot' && !$('bkNewLo').value && !$('bkNewHi').value) {
      const fillBand = (px) => { if (px > 0 && !$('bkNewLo').value && !$('bkNewHi').value) { $('bkNewLo').value = poolPriceStr(px / 10); $('bkNewHi').value = poolPriceStr(px * 10); } };
      const pp = pairOf();
      if (pp && Number(pp.lastPrice) > 0) fillBand(Number(pp.lastPrice));
      else if (pp) fetch(api(`/ref-price?token=${pp.base}`)).then((r) => r.json()).then((j) => { if (j && j.price > 0) fillBand(Number(j.price)); }).catch(() => {});
    }
    if (st.who === 'bot') {
      const pp = pairOf(), cur = $('bkNewCur'), qn = (pp && pp.quoteSymbol) || 'USDT';
      const show = (px) => { cur.textContent = px > 0 ? t('bk.curPrice').replace('{p}', poolPriceStr(px)).replace('{q}', qn) : t('bk.curPriceNone'); };
      if (pp && Number(pp.lastPrice) > 0) show(Number(pp.lastPrice));
      else if (pp) { show(0); fetch(api(`/ref-price?token=${pp.base}`)).then((r) => r.json()).then((j) => { if (j && j.price > 0) show(Number(j.price)); }).catch(() => {}); }
    }
    const p = pairOf(); if (!p) return;
    $('bkNewBSym').textContent = isWbnb(p.base) ? 'BNB' : (p.baseSymbol || '?');
    $('bkNewWbnb').hidden = !isWbnb(p.base);
    if (st.who === 'platform' && !$('bkNewPrice').value) {
      if (Number(p.lastPrice) > 0) $('bkNewPrice').value = poolPriceStr(Number(p.lastPrice));
      else fetch(api(`/ref-price?token=${p.base}`)).then((r) => r.json()).then((j) => { if (j && j.price > 0 && !$('bkNewPrice').value) $('bkNewPrice').value = poolPriceStr(Number(j.price)); }).catch(() => {});
    }
    try {
      const [bb, bq] = await Promise.all([
        pub.readContract({ address: p.base, abi: erc20Abi, functionName: 'balanceOf', args: [account] }),
        pub.readContract({ address: p.quote, abi: erc20Abi, functionName: 'balanceOf', args: [account] }),
      ]);
      $('bkNewBal').textContent = t('bk.walletHas').replace('{b}', fmt(Number(formatUnits(await withSpare(p.base, bb), Number(p.baseDecimals ?? 18))), 4)).replace('{sym}', $('bkNewBSym').textContent).replace('{q}', fmt(Number(formatUnits(bq, Number(p.quoteDecimals ?? 18))), 2));
    } catch { $('bkNewBal').textContent = ''; }
  };
  for (const x of $('bkNewWho').querySelectorAll('button')) x.onclick = () => { st.who = x.dataset.v; refresh(); };
  for (const x of $('bkNewFund').querySelectorAll('button')) x.onclick = () => { st.fund = x.dataset.v; refresh(); };
  $('bkNewPair').onchange = () => { $('bkNewPrice').value = ''; refresh(); };
  box.querySelector('[data-n="close"]').onclick = () => { box.classList.add('hide'); box.innerHTML = ''; };
  $('bkNewGo').onclick = () => bkCreate(box, st, pairOf());
  refresh();
  box.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function bkGuardCalls(book, b, refPrice, bandOverride) {
  const calls = [];
  if (!b.limitSet) {

    const half = (x) => BigInt(x || 0) / 2n;
    let lb = half(b.invBase), lq = half(b.invQuote);
    const ref = Number(refPrice) > 0 ? bkPriceFrac(poolPriceStr(Number(refPrice)), b.bd, b.qd) : null;
    if (ref && ref[0] > 0n && ref[1] > 0n) {
      if (lb === 0n && lq > 0n) lb = (lq * ref[1]) / ref[0];
      if (lq === 0n && lb > 0n) lq = (lb * ref[0]) / ref[1];
    }
    if (lb > 0n && lq > 0n) calls.push(encodeFunctionData({ abi: guardBookAbi, functionName: 'setLimit', args: [book, lb, lq, 3600] }));
  }
  if (!b.bandSet && (bandOverride || Number(refPrice) > 0)) {
    const raw = (p) => bkPriceFrac(poolPriceStr(p), b.bd, b.qd);
    const [ln, ld] = bandOverride ? raw(bandOverride.lo) : raw(Number(refPrice) / 10), [hn, hd] = bandOverride ? raw(bandOverride.hi) : raw(Number(refPrice) * 10);
    if (ln > 0n) calls.push(encodeFunctionData({ abi: guardBookAbi, functionName: 'setBand', args: [book, ln, ld, hn, hd] }));
  }
  return calls;
}
const bkRefPrice = (b) => {
  if (b.hosted?.mid > 0) return Number(b.hosted.mid);
  const p = allPairs.find((x) => String(x.pairId) === String(b.pairId));
  return p && Number(p.lastPrice) > 0 ? Number(p.lastPrice) : 0;
};

const BOOK_CREATED_TOPIC = '0x0cc6a34e140f5d44e92af8b24d8e51c0e4ede08a67fe7dcb7ceb9bd698d8450f';
function bkCreatedId(rc) {
  try {
    for (const lg of rc?.logs || []) {
      if (String(lg.address).toLowerCase() !== String(CONFIG.settler).toLowerCase()) continue;
      const tp = lg.topics || [];
      if (String(tp[0]).toLowerCase() !== BOOK_CREATED_TOPIC || tp.length < 3) continue;
      if (('0x' + String(tp[1]).slice(-40)).toLowerCase() !== account.toLowerCase()) continue;
      return Number(BigInt(tp[2]));
    }
  } catch {}
  return null;
}

function bkGuardWarn(b) {
  const out = [];
  if (!b.limit?.ceilSet && !(BigInt(b.invBase || 0) > 0n) && !(BigInt(b.invQuote || 0) > 0n)) out.push(t('bk.guardNoFunds'));
  if (!b.band?.set && !(bkRefPrice(b) > 0)) out.push(t('bk.guardNoRef'));
  return out.map((x) => `<p class="bk-warn">${esc(x)}</p>`).join('');
}
const bkGuardState = (b) => ({ limitSet: !!b.limit?.ceilSet, bandSet: !!b.band?.set, invBase: b.invBase, invQuote: b.invQuote, bd: b.baseDecimals, qd: b.quoteDecimals });

async function bkCreate(box, st, p) {
  const prog = box.querySelector('[data-f="prog"]'), err = box.querySelector('[data-f="err"]');
  err.textContent = '';
  const fail = (k) => { err.textContent = t(k); };
  if (!account || !wallet) return fail('pool.needWallet');
  if (!p) return fail('bk.needPair');
  const bd = Number(p.baseDecimals ?? 18), qd = Number(p.quoteDecimals ?? 18);
  let nb, nq;
  try { nb = bkRaw($('bkNewB').value, bd); nq = bkRaw($('bkNewQ').value, qd); } catch { return fail('bk.badAmount'); }
  if (nb === 0n && nq === 0n) return fail('bk.needAmount');
  const price = String($('bkNewPrice').value || '').replace(/,/g, '').trim();
  if (st.who === 'platform' && !(Number(price) > 0)) return fail('pc.needFixed');
  if (st.who === 'platform' && !CONFIG.mmHost) return fail('pc.hostDown');
  let botAddr = '', botDays = 0, botBand = null;
  if (st.who === 'bot') {
    botAddr = String($('bkNewSa').value || '').trim();
    botDays = Math.floor(Number($('bkNewSd').value || 0));
    if (!/^0x[0-9a-fA-F]{40}$/.test(botAddr)) return fail('bk.badSigner');
    if (botAddr.toLowerCase() === account.toLowerCase()) return fail('bk.signerSelf');
    if (!(botDays >= 1 && botDays <= 3650)) return fail('bk.badDays');
    const lo = Number(String($('bkNewLo').value || '').replace(/,/g, '')), hi = Number(String($('bkNewHi').value || '').replace(/,/g, ''));
    if (!(lo > 0 && hi > 0)) return fail('bk.needBand');
    if (lo >= hi) return fail('bk.badBand');
    botBand = { lo, hi };
  }
  const sym = isWbnb(p.base) ? 'BNB' : (p.baseSymbol || '?');
  await bkRun(box, async (say) => {
    const id = Number(await pub.readContract({ address: CONFIG.settler, abi: guardBookAbi, functionName: 'bookCount', args: [account] })) + 1;
    const wallet1 = st.fund === 'wallet';
    if (wallet1) {
      const allocB = await pub.readContract({ address: CONFIG.settler, abi: guardBookAbi, functionName: 'allocated', args: [account, p.base] });
      const allocQ = await pub.readContract({ address: CONFIG.settler, abi: guardBookAbi, functionName: 'allocated', args: [account, p.quote] });
      if (nb > 0n) await bkEnsureAllowance(p.base, allocB + nb, say, sym);
      if (nq > 0n) await bkEnsureAllowance(p.quote, allocQ + nq, say, 'USDT');
    }
    const calls = [encodeFunctionData({ abi: guardBookAbi, functionName: 'createBook', args: [BigInt(p.pairId), wallet1 ? 1 : 0] })];
    if (wallet1) calls.push(encodeFunctionData({ abi: guardBookAbi, functionName: 'setWalletInventory', args: [id, nb, nq] }));
    if (st.who === 'platform') {
      calls.push(encodeFunctionData({ abi: guardBookAbi, functionName: 'setBookOperator', args: [id, CONFIG.mmHost, MAX_U64] }));

      const refP = Number(price) > 0 ? Number(price) : (Number(p.lastPrice) || 0);
      calls.push(...bkGuardCalls(id, { limitSet: false, bandSet: false, invBase: nb, invQuote: nq, bd, qd }, refP));
    }
    if (st.who === 'bot') {
      await ensureChainClock();
      calls.push(encodeFunctionData({ abi: guardBookAbi, functionName: 'setBookSigner', args: [id, botAddr, BigInt(Math.floor(chainNow()) + botDays * 86400)] }));
      calls.push(...bkGuardCalls(id, { limitSet: false, bandSet: false, invBase: nb, invQuote: nq, bd, qd }, 0, botBand));
    }
    say(t('bk.stCreate'));
    const rc = await waitOk(await sendContractTx({ address: CONFIG.settler, abi: guardBookAbi, functionName: 'multicall', args: [calls], account }));

    const made = bkCreatedId(rc);
    if (made !== null && made !== id) throw Object.assign(new Error('book-id'), { userMsg: t('bk.idRace') });
    if (!wallet1) {
      if (nb > 0n) await bkEnsureAllowance(p.base, nb, say, sym, await mmAllocated(p.base));
      if (nq > 0n) await bkEnsureAllowance(p.quote, nq, say, 'USDT', await mmAllocated(p.quote));
      say(t('bk.stDeposit'));
      await waitOk(await sendContractTx({ address: CONFIG.exchange, abi: exBookAbi, functionName: 'depositToBook', args: [id, nb, nq], account }));
    }
    if (st.who === 'platform') await bkPostHost(id, 'auto', {}, 'curve', '', price, true, say);
    _bkOpen.add(String(id));
    box.classList.add('hide'); box.innerHTML = '';
  }, t('bk.created'));
}

async function poolOpenMyTokens() {
  const box = $('poolMyTokList');
  if (!box) return;
  if (!box.classList.contains('hide')) { box.classList.add('hide'); return; }
  box.classList.remove('hide');
  if (!account) { box.innerHTML = `<div class="pool-mytok-empty">${esc(t('pool.myTokensNeedWallet'))}</div>`; return; }
  box.innerHTML = `<div class="pool-mytok-empty">${esc(t('pool.myTokensLoading'))}</div>`;
  try {
    const r = await fetch(api(`/wallet-tokens?address=${account}`));
    const j = await r.json();
    if (!r.ok || j.error) throw new Error('load');
    const list = (j.tokens || []).filter((x) => (x.token || '').toLowerCase() !== (CONFIG.quoteToken || '').toLowerCase());
    if (!list.length) { box.innerHTML = `<div class="pool-mytok-empty">${esc(t('pool.myTokensEmpty'))}</div>`; return; }
    box.innerHTML = list.map((x) => `<button type="button" class="pool-mytok-item" data-tok="${esc(x.token)}"><span>${esc(x.symbol || x.token.slice(0, 8))}</span><small>${esc(fmt(Number(x.balance) / 10 ** x.decimals, 4))}</small></button>`).join('');
  } catch { box.innerHTML = `<div class="pool-mytok-empty">${esc(t('pool.myTokensFail'))}</div>`; }
}

function poolPriceStr(v) {
  if (!(v > 0)) return '-';
  if (v >= 1) return v.toFixed(4);
  const s = v.toPrecision(6);
  return /e/i.test(s) ? v.toFixed(Math.min(30, Math.ceil(-Math.log10(v)) + 5)).replace(/0+$/, '') : s.replace(/0+$/, '');
}
const POOL_DEV_WARN = 0.2;

let _createFee = null;

const floorFix = (v, d) => (Math.floor(v * 10 ** d) / 10 ** d).toFixed(d);

async function waitForPairIndexed(pairId, tries = 15, gapMs = 2500) {
  for (let i = 0; i < tries; i++) {
    try {
      const list = await (await fetch(api('/pairs'))).json();
      if (Array.isArray(list) && list.some((p) => String(p.pairId) === String(pairId))) return true;
    } catch {}
    await new Promise((r) => setTimeout(r, gapMs));
  }
  return false;
}

const MMC_RPC = 'https://bsc-dataseed.binance.org';
const mmc = { pairs: [], live: 0, st: null };
const eqAddr = (a, b) => !!a && !!b && String(a).toLowerCase() === String(b).toLowerCase();
const isAddr = (a) => /^0x[0-9a-fA-F]{40}$/.test(String(a || '').trim());
const mmwNow = () => Math.floor(chainNow());

const mmwPx = (p) => { if (!(p > 0)) return '-'; if (p >= 1) return fmt(p, 4); const d = Math.min(20, -Math.floor(Math.log10(p)) + 4); return p.toFixed(d).replace(/0+$/, '').replace(/\.$/, ''); };
const mmcVal = (id) => ($(id)?.value || '').trim();
const mmcAddr = (id) => (isAddr(mmcVal(id)) ? mmcVal(id) : '');
const mmcPair = () => mmc.pairs.find((p) => String(p.pairId) === mmcVal('mmcPair')) || null;
const mmcNum = (id) => { const v = Number(mmcVal(id)); return v > 0 && Number.isFinite(v) ? v : 0; };
function mmcWei(id, dec) { const v = mmcVal(id); if (!v || !(Number(v) > 0)) return null; try { return parseUnits(v, dec); } catch { return null; } }

const mmcNeedAgent = () => { const s = mmcAddr('mmcSigner'); return !!s && !eqAddr(s, mmcAddr('mmcMaker')); };

async function mmcLoadPairs() {
  try {
    const list = aliasPairs(await (await fetch(api('/pairs'))).json());
    mmc.pairs = aliasPairs(Array.isArray(list) ? list : []).filter((p) => p.listingComplete === true);
  } catch { mmc.pairs = []; }
  const sel = $('mmcPair'); if (!sel) return;
  const cur = sel.value || new URLSearchParams(location.search).get('pair') || '';
  sel.innerHTML = `<option value="">${esc(t(mmc.pairs.length ? 'mmw.pairPick' : 'mmw.pairNone'))}</option>` + mmc.pairs.map((p) =>
    `<option value="${esc(p.pairId)}">${esc((p.baseSymbol || p.base.slice(0, 8)) + '/' + (p.quoteSymbol || 'USDT'))} · #${esc(p.pairId)} · ${esc(p.base.slice(0, 6) + '…' + p.base.slice(-4))}</option>`).join('');
  if (cur && mmc.pairs.some((p) => String(p.pairId) === String(cur))) sel.value = cur;
}
async function mmcLoadLive() {
  const pr = mmcPair(); mmc.live = 0; if (!pr) return;
  await pairDecOk(pr);
  try {
    const tk = await fetch(api('/public/tickers')).then((r) => r.json());
    const row = (Array.isArray(tk) ? tk : []).find((x) => String(x.pool_id) === String(pr.pairId));
    if (row && Number(row.last_price) > 0) mmc.live = Number(row.last_price);
  } catch {}
  if (!(mmc.live > 0)) {
    try {
      const b = await fetch(api(`/mixed-book?pairId=${pr.pairId}`)).then((r) => r.json());
      const bid = Number(b?.bids?.[0]?.price || 0), ask = Number(b?.asks?.[0]?.price || 0);
      mmc.live = bid > 0 && ask > 0 ? (bid + ask) / 2 : (bid || ask);
    } catch {}
  }
}

function mmcBuildCalls(revoke = false) {
  const pr = mmcPair(); if (!pr) return [];
  if (pr.decMismatch && !revoke) { const e = $('mmcErr'); if (e) e.textContent = t('err.decMismatch'); return []; }
  const S = CONFIG.settler, X = CONFIG.exchange, bd = pr.baseDecimals ?? 18, qd = pr.quoteDecimals ?? 18, sym = pr.baseSymbol || t('pool.curToken');
  const calls = [];
  const push = (key, title, desc, to, sig, args, abi, fn, argv) => calls.push({ key, title, desc, to, sig, args, data: encodeFunctionData({ abi, functionName: fn, args: argv }) });
  const signer = mmcAddr('mmcSigner');

  if (revoke) {
    if (isAddr(signer)) push('revokeAgent', t('mmc.rvAgent'), t('mmc.rvAgentD'), S, 'setAgent(address agent, uint64 expiry)',
      [['agent', signer, t('mmc.aSigner')], ['expiry', '0', t('mmc.aExpiry0')]], settlerAgentAbi, 'setAgent', [signer, 0n]);
    return calls;
  }
  if (mmcNeedAgent()) {
    const days = Math.max(1, Math.min(3650, Math.floor(mmcNum('mmcDays') || 180)));
    const until = mmwNow() + days * 86400;
    push('agent', t('mmc.cAgent'), t('mmc.cAgentD'), S, 'setAgent(address agent, uint64 expiry)',
      [['agent', signer, t('mmc.aSigner')], ['expiry', String(until), t('mmc.aExpiry').replace('{date}', fmtLocalTs(until))]], settlerAgentAbi, 'setAgent', [signer, BigInt(until)]);
    const lo = mmcNum('mmcLo'), hi = mmcNum('mmcHi');
    const flo = lo > 0 ? priceToFraction(lo, bd, qd) : null, fhi = hi > 0 ? priceToFraction(hi, bd, qd) : null;
    if (flo && fhi && hi > lo) push('band', t('mmc.cBand'), t('mmc.cBandD'), S, 'setPriceBand(uint256 pairId, uint256 minNum, uint256 minDen, uint256 maxNum, uint256 maxDen)',
      [['pairId', String(pr.pairId), t('mmc.aPair')], ['minNum', flo.num.toString(), t('mmc.aMin').replace('{p}', mmwPx(lo))], ['minDen', flo.den.toString(), ''],
       ['maxNum', fhi.num.toString(), t('mmc.aMax').replace('{p}', mmwPx(hi))], ['maxDen', fhi.den.toString(), '']], settlerBandAbi, 'setPriceBand', [BigInt(pr.pairId), flo.num, flo.den, fhi.num, fhi.den]);
  }
  return calls;
}

function mmcRender() {
  const pr = mmcPair();
  if ($('mmcLive')) $('mmcLive').textContent = pr ? (mmc.live > 0 ? `${mmwPx(mmc.live)} USDT` : t('mmw.liveNone')) : '-';
  const need = mmcNeedAgent();
  if ($('mmcAgentBox')) $('mmcAgentBox').hidden = !need;
  const lo = mmcNum('mmcLo'), hi = mmcNum('mmcHi'), tip = $('mmcRangeTip');
  if (tip) {
    tip.classList.remove('pool-hint-warn');
    if (!need) tip.textContent = t('mmc.needSigner');
    else if (!(lo > 0) || !(hi > 0)) { tip.textContent = t('mmc.rangeNeed'); tip.classList.add('pool-hint-warn'); }
    else if (hi <= lo) { tip.textContent = t('mmw.rangeBad'); tip.classList.add('pool-hint-warn'); }
    else if (mmc.live > 0 && (mmc.live < lo || mmc.live > hi)) { tip.textContent = t('mmw.rangeOut').replace('{p}', mmwPx(mmc.live)); tip.classList.add('pool-hint-warn'); }
    else tip.textContent = t('mmw.rangeTip');
  }
  const box = $('mmcCalls');
  if (!pr) { if (box) box.textContent = t('mmc.pickPair'); return; }
  const n = mmcBuildCalls().length;
  if (box) box.textContent = n ? t('mmc.stepsTip').replace('{n}', n) : t('mmc.needSigner');
}

async function mmcCheck() {
  const maker = mmcAddr('mmcMaker'), pr = mmcPair(), box = $('mmcStatus'), err = $('mmcErr');
  err.textContent = '';
  if (!maker) { err.textContent = t('mmc.makerNeed'); return; }
  if (!pr) { err.textContent = t('mmc.pickPair'); return; }
  const q = new URLSearchParams({ maker, pairId: String(pr.pairId), fresh: '1' });
  const sg = mmcAddr('mmcSigner'); if (sg) q.set('signer', sg);
  try {
    const r = await fetch(api('/mm/onboard-status?' + q)); const st = await r.json();
    if (!r.ok) { err.textContent = mmxErrMsg(r.status, st); return; }
    const p = st.pair, bd = pr.baseDecimals ?? 18, qd = pr.quoteDecimals ?? 18;
    const n = (x, d) => (x == null ? '-' : fmt(Number(formatUnits(BigInt(x), d)), 4));
    const row = (k, v, ok) => `<div class="pool-info-row"><span>${esc(k)}</span><span class="${ok === undefined ? '' : ok ? 'up' : 'down'}">${esc(v)}</span></div>`;
    const b = p.bandHuman;
    box.innerHTML = row(t('mmc.sCustody'), st.custody === 'allowance' ? t('mmc.sAllowance') : t('mmc.sVault'), st.custody === 'allowance') +
      row(t('mmc.sBase').replace('{sym}', pr.baseSymbol || ''), `${n(p.base.allowance, bd)} / ${n(p.base.balance, bd)}`) +
      row(t('mmc.sQuote'), `${n(p.quote.allowance, qd)} / ${n(p.quote.balance, qd)}`) +
      (sg ? row(t('mmc.sSigner'), Number(st.signerExpiry) > st.now ? t('mmc.sUntil').replace('{d}', fmtLocalTs(st.signerExpiry).split(' ')[0]) : t('mmc.sNo'), Number(st.signerExpiry) > st.now) : '') +
      row(t('mmc.sBand'), b && b.lo > 0 && b.hi > 0 ? `${mmwPx(b.lo)} ~ ${mmwPx(b.hi)}` : t('mmc.sNo'), b && b.lo > 0 && b.hi > 0) +
      row(t('mmc.sKey'), st.key?.hasKey ? t('mmx.stActive') : t('mmc.sNo'), !!st.key?.hasKey);
    box.hidden = false;
  } catch { err.textContent = t('mmw.stFail'); }
}

const MMC_GAS = { approveBase: 80000n, approveQuote: 80000n, revokeBase: 80000n, revokeQuote: 80000n, custody: 100000n, agent: 150000n, revokeAgent: 150000n, band: 250000n };
let _mmcBusy = false;
async function mmcSend(calls, doneKey) {
  const err = $('mmcErr'), st = $('mmcProg');
  err.textContent = ''; err.style.color = 'var(--sell)';
  if (_mmcBusy) return;
  if (!account || !wallet) { err.textContent = t('mmc.makerNeed'); return; }
  if (!calls.length) { err.textContent = t(mmcPair() ? 'mmc.needSigner' : 'mmc.pickPair'); return; }
  _mmcBusy = true;
  for (const b of ['mmcAuth', 'mmcRevokeBtn', 'mmcCheck']) if ($(b)) $(b).disabled = true;
  try {
    for (let i = 0; i < calls.length; i++) {
      const c = calls[i];
      st.style.color = 'var(--muted)'; st.textContent = t('mmc.stSigning').replace('{i}', i + 1).replace('{n}', calls.length).replace('{t}', c.title);
      const hash = await wallet.sendTransaction({ account, to: c.to, data: c.data, gas: MMC_GAS[c.key] });
      st.textContent = t('mmc.stConfirming').replace('{i}', i + 1).replace('{n}', calls.length);
      const rc = await pub.waitForTransactionReceipt({ hash });
      if (rc.status !== 'success') { err.textContent = t('mmc.stReverted').replace('{t}', c.title); st.textContent = ''; return; }
    }
    st.style.color = 'var(--buy)'; st.textContent = t(doneKey);
    await mmcCheck();
  } catch (e) {
    st.textContent = '';
    err.textContent = txErrMsg(e, t('mmc.authFail'));
  } finally {
    _mmcBusy = false;
    for (const b of ['mmcAuth', 'mmcRevokeBtn', 'mmcCheck']) if ($(b)) $(b).disabled = false;
  }
}
function mmcAuthorize() {
  const err = $('mmcErr'); err.textContent = '';
  if (!mmcNeedAgent()) { err.textContent = t('mmc.needSigner'); return; }
  {
    const lo = mmcNum('mmcLo'), hi = mmcNum('mmcHi');
    if (!(lo > 0) || !(hi > lo)) { err.textContent = t('mmc.rangeNeed'); return; }
  }
  return mmcSend(mmcBuildCalls(), 'mmc.authDone');
}
function mmcRevokeAll() { return mmcSend(mmcBuildCalls(true), 'mmc.revokeDone'); }

let _mmcBound = false;
async function initMMWizard() {
  if (!$('mmcPair')) return;
  if (!_mmcBound) {
    _mmcBound = true;
    for (const id of ['mmcMaker', 'mmcSigner', 'mmcBase', 'mmcQuote', 'mmcLo', 'mmcHi', 'mmcDays']) $(id)?.addEventListener('input', () => { $('mmcStatus').hidden = true; mmcRender(); });
    $('mmcPair')?.addEventListener('change', async () => { $('mmcStatus').hidden = true; await mmcLoadLive(); mmcRender(); });
    if ($('mmcCheck')) $('mmcCheck').onclick = mmcCheck;
    if ($('mmcAuth')) $('mmcAuth').onclick = mmcAuthorize;
    if ($('mmcRevokeBtn')) $('mmcRevokeBtn').onclick = mmcRevokeAll;
  }
  const qs = new URLSearchParams(location.search);
  if ($('mmcMaker')) $('mmcMaker').value = account || '';
  await mmcLoadPairs(); await mmcLoadLive(); mmcRender();
}

async function mmxCheckEligible() {
  const tip = $('mmxModeTip'), btn = $('mmxIssueBtn');
  const maker = mmxMakerAddr();
  let ok = false, msg = '';
  if (!account) msg = t('mmx.needWallet');
  else if (!isAddr(maker)) msg = t('mmx.badMaker');
  else if (eqAddr(account, maker)) { ok = true; msg = t('mmx.kSelfOk'); }
  else {
    try {
      const j = await fetch(api(`/mm/onboard-status?maker=${maker}&signer=${account}`)).then((r) => r.json());
      if (Number(j?.signerExpiry || 0) > Number(j?.now || mmwNow())) { ok = true; msg = t('mmx.kAgentOk').replace('{date}', fmtLocalTs(j.signerExpiry).split(' ')[0]); }
      else msg = t('mmc.kNo');
    } catch { msg = t('mmw.stFail'); }
  }
  if (tip) { tip.textContent = msg; tip.style.color = ok ? 'var(--buy)' : 'var(--sell)'; }
  if (btn) btn.disabled = !ok;
}
function mmSwitchTab() {}

async function renderMyPools() {
  const list = $('poolMineList'), empty = $('poolMineEmpty');
  if (!list) return;
  if (!account) { list.innerHTML = ''; if (empty) { empty.hidden = false; empty.textContent = t('pool.needWallet'); } return; }
  if (empty) { empty.hidden = false; empty.textContent = t('pool.mineLoading'); }
  list.innerHTML = '';
  let all = [];
  try { all = aliasPairs(await (await fetch(api('/pairs'))).json()); } catch {}
  if (!Array.isArray(all)) all = [];
  const qDec = await usdtDecimals();

  const assets = [];
  for (const p of all) {
    const pid = String(p.pairId);
    const pairSym = p.baseSymbol || (p.base || '').slice(0, 6);
    if (p.base) assets.push({ pairId: pid, pairSym, addr: p.base, sym: pairSym, dec: Number(p.baseDecimals ?? 18), isQuote: false });
    if (p.quote) assets.push({ pairId: pid, pairSym, addr: p.quote, sym: p.quoteSymbol || 'USDT', dec: Number(p.quoteDecimals ?? qDec), isQuote: true });
  }

  const rd = (pid, token, fn) => pub.readContract({ address: CONFIG.vault, abi: vaultAbi, functionName: fn, args: [account, BigInt(pid), token] }).then((x) => Number(x)).catch(() => NaN);
  const rows = await Promise.all(assets.map(async (as) => {
    const a = await rd(as.pairId, as.addr, 'availableOf');
    if (Number.isNaN(a)) return null;
    return { as, avail: a / 10 ** as.dec };
  }));

  rows.sort((x, y) => (!x || !y) ? 0 : (Number(x.as.pairId) - Number(y.as.pairId)) || (Number(x.as.isQuote) - Number(y.as.isQuote)));

  const byPair = new Map();
  for (const row of rows) {
    if (!row) continue;
    const pid = row.as.pairId;
    if (!byPair.has(pid)) byPair.set(pid, { pairId: pid, pairSym: row.as.pairSym, base: null, quote: null });
    const g = byPair.get(pid);
    if (row.as.isQuote) g.quote = row; else g.base = row;
  }
  let shown = 0;
  for (const g of [...byPair.values()].sort((a, b) => Number(a.pairId) - Number(b.pairId))) {
    const base = g.base, quote = g.quote;
    const bAvail = base?.avail || 0, qAvail = quote?.avail || 0;
    if (!(bAvail > 0) && !(qAvail > 0)) continue;
    shown++;
    const bSym = esc(base?.as.sym || g.pairSym), qSym = esc(quote?.as.sym || 'USDT');
    const card = document.createElement('div');
    card.className = 'pool-card-inner';
    card.dataset.pair = g.pairId;
    if (base) { card.dataset.baseAddr = base.as.addr; card.dataset.baseDec = String(base.as.dec); card.dataset.baseAvail = String(bAvail); card.dataset.baseSym = base.as.sym; }
    if (quote) { card.dataset.quoteAddr = quote.as.addr; card.dataset.quoteDec = String(quote.as.dec); card.dataset.quoteAvail = String(qAvail); card.dataset.quoteSym = quote.as.sym; }
    const head = `<div class="panel-head sub"><span>${bSym} / ${qSym}</span><span class="src">#${esc(g.pairId)}</span></div>`;
    const balRows = `<div class="pool-row"><span>${bSym}</span><span>${fmt(bAvail, 4)}</span></div>
      <div class="pool-row"><span>${qSym}</span><span>${fmt(qAvail, 4)}</span></div>`;
    const removeBox = `<div class="pool-remove"><span>${t('pool.removeLabel')}</span>
        <div class="seg">
          <button data-act="remove" data-pct="25">25%</button>
          <button data-act="remove" data-pct="50">50%</button>
          <button data-act="remove" data-pct="75">75%</button>
          <button data-act="remove" data-pct="100">100%</button>
        </div>
      </div>
      <div class="pool-remove-confirm hide">
        <div class="pool-remove-amt"></div>
        <button class="pool-cta slim" data-act="confirm">${t('pool.removeConfirm')}</button>
      </div>`;
    const infoLink = `<a class="pool-info-link" data-route href="/info/${esc(pairSlug(g.pairId))}">${esc(t('info.editLink'))}</a>`;
    card.innerHTML = `${head}${balRows}${removeBox}${infoLink}<p class="err pool-card-err"></p>`;
    bindRoutes(card);
    list.appendChild(card);
  }
  const dl = await renderDelistedAssets(list, qDec);
  if (empty) empty.hidden = shown + dl > 0 ? true : (empty.textContent = t('pool.mineEmpty'), false);
}

async function renderDelistedAssets(list, qDec) {
  let dl = [];
  try { dl = aliasPairs(await (await fetch(api('/delisted-pairs'))).json()); } catch {}
  if (!Array.isArray(dl) || !dl.length || !account) return 0;
  let n = 0;
  for (const p of dl) {
    const pid = BigInt(p.pairId);
    const rd = (tok) => pub.readContract({ address: CONFIG.vault, abi: vaultAbi, functionName: 'availableOf', args: [account, pid, tok] }).catch(() => 0n);
    const [vb, vq] = await Promise.all([rd(p.base), rd(p.quote)]);
    let orders = [];
    try { const j = await (await fetch(api(`/open-orders?pairId=${encodeURIComponent(p.pairId)}`))).json(); orders = (j.orders || []).filter((o) => String(o.owner).toLowerCase() === account.toLowerCase()); } catch {}
    if (!(vb > 0n) && !(vq > 0n) && !orders.length) continue;
    n++;
    const bd = Number(p.baseDecimals ?? 18), qd = Number(p.quoteDecimals ?? qDec);
    const card = document.createElement('div');
    card.className = 'pool-card-inner pool-delisted';
    card.innerHTML = `<div class="panel-head sub"><span>${esc(p.baseSymbol || '?')} / ${esc(p.quoteSymbol || 'USDT')}</span><span class="src">#${esc(p.pairId)} · ${esc(t('dl.tag'))}</span></div>
      <p class="pool-hint">${esc(t('dl.hint'))}${p.reason ? ' ' + esc(t('dl.reason')) + esc(p.reason) : ''}</p>
      ${vb > 0n || vq > 0n ? `<div class="pool-row"><span>${esc(t('dl.vault'))}</span><span>${fmt(Number(vb) / 10 ** bd, 4)} ${esc(p.baseSymbol || '')} · ${fmt(Number(vq) / 10 ** qd, 4)} ${esc(p.quoteSymbol || 'USDT')}</span></div>
        <button class="submit slim" data-dlw="1">${esc(t('dl.withdraw'))}</button>` : ''}
      ${orders.length ? `<div class="pool-row"><span>${esc(t('dl.orders'))}</span><span>${orders.length}</span></div><button class="submit slim ghost" data-dlc="1">${esc(t('dl.cancel'))}</button>` : ''}
      <p class="err pool-card-err"></p>`;
    const err = card.querySelector('.pool-card-err');
    const run = async (fn) => {
      if (!wallet) { err.textContent = t('pool.needWallet'); return; }
      try { err.style.color = 'var(--muted)'; err.textContent = t('pool.hostBusy'); await fn(); renderMyPools(); }
      catch (x) { err.style.color = 'var(--sell)'; err.textContent = txErrMsg(x, t('pool.opFail')); }
    };
    card.querySelector('[data-dlw]')?.addEventListener('click', () => run(async () => {
      const h = await sendContractTx({ address: CONFIG.vault, abi: vaultAbi, functionName: 'withdraw2', args: [pid, p.base, vb, p.quote, vq], account });
      await waitOk(h);
    }));
    card.querySelector('[data-dlc]')?.addEventListener('click', () => run(async () => {
      for (const o of orders) { const h = await sendContractTx({ address: CONFIG.book, abi: bookAbi, functionName: 'cancelOrder', args: [BigInt(o.id)], account }); await waitOk(h); }
    }));
    list.appendChild(card);
  }
  return n;
}

function poolConfirmHost() {
  return new Promise((resolve) => {
    const ttl = AGENT_TTL_DAYS > 0 ? t('pool.hostDiscDays').replace('{d}', String(AGENT_TTL_DAYS)) : t('pool.hostDiscForever');
    const cap = POOL_CAP_ENABLED ? t('pool.hostDiscCapOn').replace('{p}', String(Number(POOL_CAP_BPS) / 100)).replace('{w}', String(Math.round(POOL_CAP_WINDOW / 60))) : t('pool.hostDiscCapOff');
    const band = POOL_BAND_ON_LIST ? t('pool.hostDiscBandOn').replaceAll('{f}', String(POOL_BAND_FACTOR)) : t('pool.hostDiscBandOff');
    const row = (k, v, mono) => `<div class="pool-row"><span>${esc(t(k))}</span><span${mono ? ' class="mono"' : ''} style="text-align:right;word-break:break-all">${esc(v)}</span></div>`;
    openModal(t('pool.hostDiscTitle'), `<div class="reband-box">
      <p class="pool-hint" style="margin-top:0">${esc(t('pool.hostDiscIntro'))}</p>
      ${row('pool.hostDiscHost', CONFIG.mmHost, true)}${row('pool.hostDiscScope', t('pool.hostDiscScopeAll'))}${row('pool.hostDiscTtl', ttl)}${row('pool.hostDiscCap', cap)}${row('pool.hostDiscBand', band)}
      <p class="pool-hint">${esc(t('pool.hostDiscNote'))}</p>
      <p class="pool-hint pool-hint-warn" id="hostDiscWarn" hidden></p>
      <label class="pool-hint" style="display:flex;gap:8px;align-items:flex-start"><input type="checkbox" id="hostDiscChk"><span>${esc(t('pool.hostDiscCheck'))}</span></label>
      <div class="field two" style="margin-top:12px"><button class="submit slim" id="hostDiscOk">${esc(t('pool.hostDiscOk'))}</button><button class="submit slim ghost" id="hostDiscCancel">${esc(t('pool.hostDiscCancel'))}</button></div></div>`);
    let done = false;
    const finish = (v) => { if (done) return; done = true; closeModal(); resolve(v); };
    $('hostDiscOk').onclick = () => { if (!$('hostDiscChk').checked) { const w = $('hostDiscWarn'); w.hidden = false; w.textContent = t('pool.hostDiscNeed'); return; } finish(true); };
    $('hostDiscCancel').onclick = () => finish(false);
    const x = $('modalClose'); if (x) { const prev = x.onclick; x.onclick = (e) => { finish(false); if (prev) prev(e); }; }
  });
}

function poolCardErr(card) { return card ? card.querySelector('.pool-card-err') : null; }

function poolCardSides(card) {
  const sides = [];
  if (card.dataset.baseAddr && Number(card.dataset.baseAvail) > 0) sides.push({ addr: card.dataset.baseAddr, sym: card.dataset.baseSym, avail: Number(card.dataset.baseAvail) });
  if (card.dataset.quoteAddr && Number(card.dataset.quoteAvail) > 0) sides.push({ addr: card.dataset.quoteAddr, sym: card.dataset.quoteSym, avail: Number(card.dataset.quoteAvail) });
  return sides;
}

function poolRemovePreview(card, pct) {
  if (!card) return;
  card.dataset.pct = String(pct);
  for (const b of card.querySelectorAll('.pool-remove .seg button')) b.classList.toggle('on', Number(b.dataset.pct) === pct);
  const parts = poolCardSides(card).map((s) => `${fmt(s.avail * pct / 100, 4)} ${esc(s.sym)}`);
  const amt = card.querySelector('.pool-remove-amt');
  if (amt) amt.innerHTML = t('pool.removeAmtPair').replace('{list}', parts.join('  +  '));
  card.querySelector('.pool-remove-confirm')?.classList.remove('hide');
  const err = poolCardErr(card); if (err) err.textContent = '';
}

async function poolRemovePair(card, pct) {
  const pairId = card.dataset.pair;
  const err = poolCardErr(card);
  if (err) { err.style.color = 'var(--sell)'; err.textContent = ''; }
  if (!account || !wallet) { if (err) err.textContent = t('pool.needWallet'); return; }
  if (!(pct > 0) || !pairId) return;
  const sides = poolCardSides(card);
  try {
    if (err) { err.style.color = 'var(--muted)'; err.textContent = t('pool.removing'); }
    const amts = [];
    for (const s of sides) {
      const bal = await pub.readContract({ address: CONFIG.vault, abi: vaultAbi, functionName: 'availableOf', args: [account, BigInt(pairId), s.addr] });
      const amt = (BigInt(bal) * BigInt(pct)) / 100n;
      if (amt > 0n) amts.push([s.addr, amt]);
    }
    if (!amts.length) { if (err) { err.style.color = 'var(--sell)'; err.textContent = t('pool.opFail'); } return; }
    const [a0, a1] = [amts[0], amts[1] || [ZERO_ADDR, 0n]];
    const h = await sendContractTx({ address: CONFIG.vault, abi: vaultAbi, functionName: 'withdraw2', args: [BigInt(pairId), a0[0], a0[1], a1[0], a1[1]], account });
    await waitOk(h);
    if (err) { err.style.color = 'var(--buy)'; err.textContent = t('pool.removed'); }
    renderMyPools();
  } catch (e) { if (err) { err.style.color = 'var(--sell)'; err.textContent = txErrMsg(e, t('pool.opFail')); } }
}

async function bindReferrer() {
  const err = $('refErr');
  err.textContent = '';
  if (!account) {
    err.textContent = t('ref.needWallet');
    return;
  }
  const inviter = ($('refInviter').value || '').trim();
  if (!/^0x[0-9a-fA-F]{40}$/.test(inviter)) {
    err.textContent = t('ref.badInviter');
    return;
  }
  try {
    if (!wallet) throw new Error(t('ref.needWallet'));
    const hash = await sendContractTx({
      address: window.__SORDEX__.referral,
      abi: parseAbi(['function bind(address)']),
      functionName: 'bind',
      args: [inviter],
      account,
    });
    await waitOk(hash);
    err.style.color = 'var(--buy)';
    err.textContent = t('ref.bindOk');
  } catch (e) {
    err.style.color = 'var(--sell)';
    err.textContent = txErrMsg(e, t('pool.opFail'));
  }
}

async function claimRebate() {
  const err = $('refErr');
  err.textContent = '';
  if (!account) {
    err.textContent = t('ref.needWallet');
    return;
  }
  try {
    const hash = await sendContractTx({
      address: CONFIG.feeVault,
      abi: parseAbi(['function claim(address token, address receiver) returns (uint256)']),
      functionName: 'claim',
      args: [curPair.quote, account],
      account,
    });
    await waitOk(hash);
    err.style.color = 'var(--buy)';
    err.textContent = t('ref.claimOk');
    await refreshReferral();
  } catch (e) {
    err.style.color = 'var(--sell)';
    err.textContent = txErrMsg(e, t('pool.opFail'));
  }
}

function pendText(amt, unlockSec) {
  if (!(amt > 0)) return t('list.mmNone');
  const ready = unlockSec * 1000 <= Date.now();
  return ready
    ? `${fmt(amt, 4)}（${t('list.mmUnlocked')}）`
    : `${fmt(amt, 4)}（${t('list.mmUnlockAt')} ${new Date(unlockSec * 1000).toLocaleString()}）`;
}

function bind() {

  for (const a of document.querySelectorAll('a[data-route]')) {
    a.onclick = (ev) => {
      ev.preventDefault();
      navTo(a.getAttribute('href'));
    };
  }
  window.addEventListener('popstate', () => router());

  bindSwap();

  for (const b of document.querySelectorAll('#mktDims button')) {
    b.onclick = () => { marketDim = b.dataset.dim; refreshMarkets(); };
  }
  if ($('mktSearch')) $('mktSearch').addEventListener('input', () => refreshMarkets());

  for (const b of document.querySelectorAll('#chTabs button')) {
    b.onclick = () => {
      chartMode = b.dataset.cmode;
      for (const x of document.querySelectorAll('#chTabs button')) x.classList.toggle('on', x === b);
      if ($('chTf')) $('chTf').style.display = chartMode === 'live' ? 'none' : '';
      if ($('lvTf')) $('lvTf').style.display = chartMode === 'live' ? '' : 'none';
      refreshLwChart();
    };
  }

  for (const b of document.querySelectorAll('[data-cstyle]')) {
    b.onclick = () => {
      candleStyle = b.dataset.cstyle;
      for (const x of document.querySelectorAll('[data-cstyle]')) x.classList.toggle('on', x.dataset.cstyle === candleStyle);
      if (view === 'token') drawChart('tkChart', 'tkLegend'); else drawChart();
    };
  }

  chartCollapsed = isMobile();
  applyChartCollapsed();
  if ($('chartToggleTop')) $('chartToggleTop').onclick = () => {
    chartCollapsed = !chartCollapsed;
    applyChartCollapsed();
    if (!chartCollapsed) requestAnimationFrame(() => drawChart());
  };

  const tkId = $('tkId');
  if (tkId) tkId.onclick = (e) => {
    if (e.target.closest('#tradePairBtn') || e.target.closest('#tradePairPicker')) return;
    const href = $('tokenDetailsBtn')?.getAttribute('href');
    if (href && href !== '#') navTo(href);
  };

  if ($('tradePairBtn')) $('tradePairBtn').onclick = (e) => {
    e.stopPropagation();
    const pk = $('tradePairPicker');
    if (pk && pk.hidden) openTradePicker(); else closeTradePicker();
  };
  if ($('tradePairSearch')) $('tradePairSearch').oninput = (e) => renderTradePicker(e.target.value);
  document.addEventListener('click', (e) => {
    if (!e.target.closest('#tradePairPicker') && !e.target.closest('#tradePairBtn')) closeTradePicker();
  });

  for (const b of document.querySelectorAll('#lvTf button')) {
    b.onclick = () => {
      liveWin = Number(b.dataset.lw) || 86400;
      for (const x of document.querySelectorAll('#lvTf button')) x.classList.toggle('on', x === b);
      drawChart();
      refreshLiveHist(true);
    };
  }

  for (const b of document.querySelectorAll('#chTf button')) {
    b.onclick = () => {
      lwTfSec = Number(b.dataset.tf) || 900;
      for (const x of document.querySelectorAll('#chTf button')) x.classList.toggle('on', x === b);
      if (curPair) refreshLwChart();
    };
  }

  for (const b of document.querySelectorAll('#tradeMktDims button')) {
    b.onclick = () => {
      tradeMktDim = b.dataset.tdim;
      for (const x of document.querySelectorAll('#tradeMktDims button')) x.classList.toggle('on', x === b);
      renderTradeMkts();
    };
  }

  for (const b of document.querySelectorAll('#tkTf button')) {
    b.onclick = async () => {
      chartBucket = Number(b.dataset.tf) || 120;
      for (const x of document.querySelectorAll('#tkTf button')) x.classList.toggle('on', x === b);
      if (!curPair) return;
      await refreshCandles();
      drawChart('tkChart', 'tkLegend');
      let hi = -Infinity, lo = Infinity;
      for (const k of candles) { hi = Math.max(hi, k.h); lo = Math.min(lo, k.l); }
      if ($('tkHigh')) $('tkHigh').textContent = candles.length ? fmt(hi, 4) : '-';
      if ($('tkLow')) $('tkLow').textContent = candles.length ? fmt(lo, 4) : '-';
    };
  }

  if ($('bindBtn')) $('bindBtn').onclick = bindReferrer;
  if ($('claimBtn')) $('claimBtn').onclick = claimRebate;

  for (const b of document.querySelectorAll('.pc-tab')) b.onclick = () => setPoolTab(b.dataset.pctab);
  if ($('poolDetectBtn')) $('poolDetectBtn').onclick = lsDetect;
  if ($('lsSubmit')) $('lsSubmit').onclick = lsSubmit;
  if ($('lsPriceEdit')) $('lsPriceEdit').onclick = () => { $('lsPriceFixed').classList.add('hide'); $('lsPriceEditBox').classList.remove('hide'); $('lsPrice').focus(); };
  if ($('lsLogoUp')) $('lsLogoUp').onclick = () => $('lsLogoFile').click();
  if ($('lsLogoFile')) $('lsLogoFile').onchange = async (e) => {
    const f = e.target.files && e.target.files[0]; e.target.value = ''; if (!f) return;
    const btn = $('lsLogoUp'), prev = btn.textContent; btn.disabled = true; btn.textContent = t('info.logoUploading');
    try { const url = await uploadLogoFile(f); $('lsLogo').value = url; $('lsLogoPrev').src = url; $('lsLogoImg').src = url; $('lsLogoNote').textContent = t('pc.logoMine'); }
    catch (x) { $('lsErr').textContent = x?.userMsg || t('info.logoUploadFail'); }
    finally { btn.disabled = false; btn.textContent = prev; }
  };
  if ($('poolMyTokBtn')) $('poolMyTokBtn').addEventListener('click', (e) => { e.stopPropagation(); poolOpenMyTokens(); });
  if ($('poolMyTokList')) $('poolMyTokList').addEventListener('click', (e) => {
    const b = e.target.closest('[data-tok]'); if (!b) return;
    $('poolToken').value = b.dataset.tok; $('poolMyTokList').classList.add('hide'); lsDetect();
  });
  document.addEventListener('click', (e) => { const l = $('poolMyTokList'); if (l && !l.contains(e.target)) l.classList.add('hide'); });
  if ($('poolToken')) $('poolToken').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); lsDetect(); } });
  if ($('poolMineList')) $('poolMineList').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-act]');
    if (!b) return;
    const card = b.closest('[data-pair]');
    if (!card) return;
    if (b.dataset.act === 'remove') { const pct = Number(b.dataset.pct || 0); if (pct > 0) poolRemovePreview(card, pct); }
    else if (b.dataset.act === 'confirm') { const pct = Number(card.dataset.pct || 0); if (pct > 0) poolRemovePair(card, pct); }
  });

  if ($('mmxConnectBtn')) $('mmxConnectBtn').onclick = connectWallet;
  if ($('mmcMaker')) $('mmcMaker').addEventListener('input', () => { mmxShowMaker(); mmxDetectVault(); mmxLoadStatus(); mmxCheckEligible(); });
  for (const b of document.querySelectorAll('[data-kmode]')) b.onclick = () => { mmxKeyMode = b.dataset.kmode; mmxCheckEligible(); };
  if ($('mmxGoAuth')) $('mmxGoAuth').onclick = () => mmSwitchTab('onboard');
  if ($('mmxMyIpBtn')) $('mmxMyIpBtn').onclick = () => mmxFillMyIp('mmxIps');
  if ($('mmxIssueBtn')) $('mmxIssueBtn').onclick = mmxIssue;
  for (const b of document.querySelectorAll('.mk-tab[data-mktab]')) b.onclick = () => mkSetTab(b.dataset.mktab);
  if ($('mkConnectBtn')) $('mkConnectBtn').onclick = connectWallet;
  if ($('mkGoCreate')) $('mkGoCreate').onclick = () => mkSetTab('create');
  if ($('mkMyIpBtn')) $('mkMyIpBtn').onclick = () => mmxFillMyIp('mkIps');
  if ($('mkSaveBtn')) $('mkSaveBtn').onclick = mkSave;
  if ($('mkCancelBtn')) $('mkCancelBtn').onclick = () => { $('mkEdit').classList.add('hide'); mkMsg(''); };

  $('connect').onclick = connectWallet;
  $('pairSel').onchange = (e) => selectPair(e.target.value);

  for (const b of document.querySelectorAll('#lang button, #langDw button, #langAcct button')) {
    b.onclick = () => {
      lang = b.dataset.lang;
      localStorage.setItem('sordex.lang', lang);
      applyLang();
      if (view === 'home') renderHome();
    };
  }

  for (const b of document.querySelectorAll('#sideTabs button')) {
    b.onclick = () => {
      side = b.dataset.side;
      for (const x of document.querySelectorAll('#sideTabs button')) x.classList.toggle('on', x === b);
      setErr('');
      refreshSubmitLabel();

      if (lastBal.pairId === curPair?.pairId && $('avail')) $('avail').textContent = side === 'buy' ? `${fmt(lastBal.quote, 2)} ${curPair.quoteSymbol || 'USDT'}` : `${fmt(lastBal.base, 4)} ${curPair.baseSymbol || ''}`;
      prefillPrice();
      if (orderType === 'market' && Number($('total').value) > 0) recalcQtyFromTotal();
      updateSummary();
      refreshBalances();
    };
  }

  for (const b of document.querySelectorAll('#pcts button')) {
    b.onclick = async () => {
      if (!account) return;
      const p = readPct(b.dataset.pct);
      await refreshBalances().catch(() => {});
      if (lastBal.pairId !== curPair.pairId) return;
      if (side === 'buy') {

        const bal = lastBal.quote * p * (1 - 1e-6);
        const buyTax = curPair?.buyTaxBps ?? 0;
        let q = 0;
        if (orderType === 'market') {

          const k = 1 + ((curPair?.takerFeeBps ?? 0) + buyTax) / 10000;
          let left = bal;
          for (const l of book?.asks || []) {
            const per = Number(l.price) * k;
            if (!(per > 0) || left <= 0) break;
            const take = Math.min(Number(l.qty) || 0, left / per);
            q += take; left -= take * per;
          }
        } else {

          const fee = Math.max(curPair?.takerFeeBps ?? 0, curPair?.makerFeeBps ?? 0);
          const per = effPrice() * (1 + (fee + buyTax) / 10000);
          if (per > 0) q = bal / per;
        }
        if (q > 0) $('qty').value = floorFix(q, Math.min(8, decimalsBase));
      } else {

        const bal = lastBal.base;
        $('qty').value = floorFix(bal * p, Math.min(8, decimalsBase));
      }
      recalcTotalFromQty();
    };
  }

  const tickDec = () => { const tk = Number(curPair?.tick); return tk > 0 ? Math.min(18, Math.max(0, Math.ceil(-Math.log10(tk) - 1e-9))) : 8; };
  $('price').oninput = (e) => { setErr(cleanNumInput(e.target, tickDec())); recalcTotalFromQty(); };
  $('qty').oninput = (e) => { setErr(cleanNumInput(e.target, Math.min(18, decimalsBase ?? 18))); recalcTotalFromQty(); };
  if ($('total')) $('total').oninput = (e) => { setErr(cleanNumInput(e.target, Math.min(18, decimalsQuote ?? 18))); recalcQtyFromTotal(); };

  for (const id of ['asks', 'bids']) {
    const el = $(id);
    if (el) el.addEventListener('click', (e) => {
      const row = e.target.closest('.row');
      if (row && row.dataset.price) fillPriceFromBook(Number(row.dataset.price));
    });
  }

  for (const b of document.querySelectorAll('#typeSeg button[data-type]')) {
    b.onclick = () => {
      orderType = b.dataset.type;
      if ($('typeSel')) $('typeSel').value = orderType;
      setErr('');
      for (const x of document.querySelectorAll('#typeSeg button[data-type]')) x.classList.toggle('on', x === b);

      const priceField = $('priceField');
      if (priceField) priceField.hidden = orderType === 'market';
      if (orderType === 'market') { if ($('price')) $('price').value = ''; }
      else prefillPrice();
      if (orderType === 'market' && Number($('total').value) > 0) recalcQtyFromTotal();
      else if (orderType === 'market') recalcTotalFromQty();
      updateSummary();
    };
  }

  $('submit').onclick = () => (orderType === 'market' ? marketTake() : submitOrder());

  for (const b of document.querySelectorAll('#bottomTabs button')) {
    b.onclick = () => {
      const tab = b.dataset.tab;
      for (const x of document.querySelectorAll('#bottomTabs button')) x.classList.toggle('on', x === b);
      $('tabOrders').classList.toggle('hide', tab !== 'orders');
      $('tabTrades').classList.toggle('hide', tab !== 'trades');
      if (tab === 'trades') refreshMyTrades(true);
      if ($('viewTrade')) $('viewTrade').dataset.otab = tab;
      if (tab === 'markets') renderTradeMkts();
      if ($('tabAssets')) $('tabAssets').classList.toggle('hide', tab !== 'assets');
      if (tab === 'assets') renderPairAssets();
    };
  }

  if ($('hamb')) $('hamb').onclick = (e) => { e.stopPropagation(); openDrawer(); };
  if ($('dwClose')) $('dwClose').onclick = closeDrawer;
  if ($('scrim')) $('scrim').onclick = closeDrawer;
  if ($('dwConnect')) $('dwConnect').onclick = () => { closeDrawer(); connectWallet(); };
  if ($('dwCopy')) $('dwCopy').onclick = async () => {
    if (await copyText(account || '')) toast(t('wallet.copied'), 'ok', 1600);
  };
  if ($('dwDisconnect')) $('dwDisconnect').onclick = () => { closeDrawer(); disconnectWallet(); };

  const copyAddr = async () => { if (await copyText(account || '')) toast(t('wallet.copied'), 'ok', 1600); };
  if ($('sbCopy')) $('sbCopy').onclick = copyAddr;
  if ($('acctCopy')) $('acctCopy').onclick = copyAddr;
  if ($('sbDisconnect')) $('sbDisconnect').onclick = () => disconnectWallet();
  if ($('acctDisconnect')) $('acctDisconnect').onclick = () => disconnectWallet();
  if ($('acctConnect')) $('acctConnect').onclick = () => connectWallet();
  if ($('walletMenu')) $('walletMenu').addEventListener('click', (e) => { if (e.target.closest('.wm-acct')) closeWalletMenu(); });

  for (const b of document.querySelectorAll('#homeDims button')) b.onclick = () => { homeDim = b.dataset.hdim; if (_marketCache) renderHomeList(_marketCache); };

  for (const th of document.querySelectorAll('#marketsTable th.sortable')) th.onclick = () => {
    const k = th.dataset.sort;
    mktSort = !mktSort || mktSort.key !== k ? { key: k, dir: -1 } : mktSort.dir === -1 ? { key: k, dir: 1 } : null;
    refreshMarkets();
  };

  if ($('tradeFav')) $('tradeFav').onclick = (e) => { e.stopPropagation(); if (curPair) $('tradeFav').classList.toggle('on', toggleFav(curPair.pairId)); };
  for (const b of document.querySelectorAll('#ppDims button')) b.onclick = (e) => { e.stopPropagation(); ppDim = b.dataset.ppdim; renderTradePicker($('tradePairSearch')?.value || ''); };
  if ($('ppClose')) $('ppClose').onclick = (e) => { e.stopPropagation(); closeTradePicker(); };

  {
    const btn = $('sumMore'), wrap = $('sumWrap');
    const setMore = (open) => {
      if (!btn || !wrap) return;
      wrap.classList.toggle('more-open', open);
      btn.setAttribute('aria-expanded', open ? 'true' : 'false');
      const lbl = btn.querySelector('span'); if (lbl) { lbl.dataset.i18n = open ? 'order.lessDetails' : 'order.moreDetails'; lbl.textContent = t(lbl.dataset.i18n); }
    };
    let open0 = false; try { open0 = localStorage.getItem('sordex.sumMore') === '1'; } catch {}
    setMore(open0);
    if (btn) btn.onclick = () => { const o = !wrap.classList.contains('more-open'); setMore(o); try { localStorage.setItem('sordex.sumMore', o ? '1' : '0'); } catch {} };
  }

  const placeSummary = () => {
    const w = $('sumWrap'); if (!w) return;
    const dst = isMobile() ? $('sumSlot') : $('orderForm');
    if (!dst) return;
    if (isMobile()) { if (w.parentNode !== dst) dst.appendChild(w); }
    else if (w.parentNode !== dst) dst.insertBefore(w, $('submit'));
  };
  placeSummary();
  window.matchMedia && window.matchMedia('(max-width:640px)').addEventListener('change', () => { placeSummary(); renderOrders(); requestAnimationFrame(() => drawChart()); });

  document.addEventListener('click', (e) => { const a = e.target.closest && e.target.closest('[data-soon]'); if (!a) return; e.preventDefault(); toast(t('soon.toast'), 'info', 2200); });

  if ($('modalClose')) $('modalClose').onclick = closeModal;
  if ($('modalScrim')) $('modalScrim').onclick = closeModal;
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeModal(); });

  for (const b of document.querySelectorAll('#acctTabs button')) b.onclick = () => setAcctTab(b.dataset.atab);
  for (const b of document.querySelectorAll('#pnlSeries button')) b.onclick = () => {
    pnlSeriesKey = b.dataset.series; for (const x of document.querySelectorAll('#pnlSeries button')) x.classList.toggle('on', x === b); drawPnl();
  };
  for (const b of document.querySelectorAll('#pnlRange button')) b.onclick = () => {
    pnlRange = Number(b.dataset.range); for (const x of document.querySelectorAll('#pnlRange button')) x.classList.toggle('on', x === b); drawPnl();
  };
  const pc = $('pnlChart');
  if (pc) {
    const at = (e) => { const r = pc.getBoundingClientRect(); const cx = (e.touches ? e.touches[0].clientX : e.clientX) - r.left; drawPnl(cx); };
    pc.addEventListener('mousemove', at);
    pc.addEventListener('mouseleave', () => drawPnl());
    pc.addEventListener('touchstart', at, { passive: true });
    pc.addEventListener('touchmove', at, { passive: true });
    pc.addEventListener('touchend', () => drawPnl());
  }
  window.addEventListener('resize', () => { if (view === 'account') drawPnl(); });
  for (const b of document.querySelectorAll('#colorSeg button')) b.onclick = () => {
    try { localStorage.setItem('sordex.colors', b.dataset.colors); } catch {}
    applyColors();
    try { renderBook(); } catch {}
  };
  for (const b of document.querySelectorAll('#themeSeg button')) b.onclick = () => setTheme(b.dataset.theme);
  const tb = $('themeBtn'); if (tb) tb.onclick = () => setTheme(getTheme() === 'light' ? 'dark' : 'light');

  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeDrawer(); });

  for (const b of document.querySelectorAll('#mtabs button')) {
    b.onclick = () => {
      const v = $('viewTrade');
      if (v) v.dataset.mtab = b.dataset.mtab;
      for (const x of document.querySelectorAll('#mtabs button')) x.classList.toggle('on', x === b);

      if (b.dataset.mtab === 'chart') requestAnimationFrame(() => drawChart());
    };
  }

  const openSheet = (s, keepSide) => {
    const el = $('orderSheet');
    if (!el) return;
    el.classList.add('open');
    document.body.style.overflow = 'hidden';
    if (s && s !== side) {
      side = s;
      for (const x of document.querySelectorAll('#sideTabs button')) x.classList.toggle('on', x.dataset.side === side);
      setErr(''); refreshSubmitLabel(); prefillPrice(); updateSummary(); refreshBalances();
    }
  };
  const closeSheet = () => {
    $('orderSheet')?.classList.remove('open');
    document.body.style.overflow = '';
  };
  if ($('tbBuy')) $('tbBuy').onclick = () => openSheet('buy');
  if ($('tbSell')) $('tbSell').onclick = () => openSheet('sell');
  if ($('sheetBackdrop')) $('sheetBackdrop').onclick = closeSheet;
  if ($('sheetClose')) $('sheetClose').onclick = closeSheet;

  const searchInput = $('pairSearch');
  const searchList = $('pairSearchList');
  let searchIdx = -1;
  const renderSearch = () => {
    if (!searchList) return;
    const q = (searchInput?.value || '').trim().toLowerCase();
    if (!q) { searchList.hidden = true; searchList.innerHTML = ''; return; }
    const hits = pairs.filter((p) => {
      const b = (p.baseSymbol || '').toLowerCase(), q2 = (p.quoteSymbol || '').toLowerCase();
      return b.includes(q) || q2.includes(q) || String(p.pairId) === q;
    }).slice(0, 8);
    if (!hits.length) {
      searchList.innerHTML = `<div class="sempty">${esc(t('wallet.noResult'))}</div>`;
    } else {
      searchList.innerHTML = hits.map((p, i) => `<div class="sitem" data-pid="${esc(p.pairId)}" data-i="${i}">
        <span class="sym">${esc((p.baseSymbol || p.base.slice(0, 6)) + '/' + (p.quoteSymbol || 'USDT'))}</span>
        <span class="px">#${esc(p.pairId)}</span></div>`).join('');
      searchIdx = -1;
      for (const it of searchList.querySelectorAll('.sitem')) {
        it.onclick = () => { searchInput.value = ''; searchList.hidden = true; navTo('/trade/' + it.dataset.pid); };
      }
    }
    searchList.hidden = false;
  };
  if (searchInput) {
    searchInput.oninput = renderSearch;
    searchInput.onfocus = renderSearch;
    searchInput.onkeydown = (e) => {
      const items = [...(searchList?.querySelectorAll('.sitem') || [])];
      if (!items.length) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        searchIdx = (searchIdx + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
        items.forEach((it, i) => it.classList.toggle('on', i === searchIdx));
      } else if (e.key === 'Enter') {
        const target = items[searchIdx >= 0 ? searchIdx : 0];
        if (target) target.click();
      } else if (e.key === 'Escape') {
        searchList.hidden = true; searchInput.blur();
      }
    };
  }
  document.addEventListener('click', (e) => {
    if (searchList && !e.target.closest('.searchwrap')) searchList.hidden = true;
  });

  if ($('connect')) {
    const orig = $('connect').onclick;
    $('connect').onclick = (e) => {
      if (account) {
        e.stopPropagation();
        const m = $('walletMenu'); if (!m) return;
        const willShow = m.hidden;
        m.hidden = !willShow;
        const s = $('walletScrim'); if (s) s.hidden = !willShow;
        if (willShow) refreshWalletMenu();
      } else orig?.();
    };
  }
  if ($('walletScrim')) $('walletScrim').onclick = closeWalletMenu;
  document.addEventListener('click', (e) => {
    const m = $('walletMenu');
    if (m && !m.hidden && !e.target.closest('#walletMenu') && !e.target.closest('#connect')) closeWalletMenu();
  });
  if ($('wmCopy')) $('wmCopy').onclick = async () => {
    if (await copyText(account || '')) toast(t('wallet.copied'), 'ok', 1600);
  };
  if ($('wmDisconnect')) $('wmDisconnect').onclick = () => disconnectWallet();
  if ($('wmSwitch')) $('wmSwitch').onclick = () => { closeWalletMenu(); openWalletPicker(); };

  for (const b of document.querySelectorAll('[data-pxstep]')) {
    b.onclick = () => {
      const dir = Number(b.dataset.pxstep);
      let p = Number($('price').value || 0);
      if (!(p > 0)) p = effPrice();

      const tick = Math.max(Number(curPair?.tick) || 0, 10 ** -priceTickDecimals(String(p))) || 0.0001;
      const np = Math.max(0, p + dir * tick);
      $('price').value = fmt(np, priceDp());
      recalcTotalFromQty();
    };
  }

  for (const b of document.querySelectorAll('[data-qtystep]')) {
    b.onclick = () => {
      const dir = Number(b.dataset.qtystep);
      const q = Number($('qty').value || 0);
      const step = q > 0 ? Math.pow(10, Math.floor(Math.log10(q)) - 1) : 1;
      const nq = Math.max(0, q + dir * step);
      $('qty').value = nq > 0 ? String(Number(nq.toFixed(Math.min(8, decimalsBase)))) : '';
      setErr(''); recalcTotalFromQty();
    };
  }

  if ($('typeSel')) $('typeSel').onchange = (e) => document.querySelector(`#typeSeg button[data-type="${e.target.value}"]`)?.click();

  setQtyUnit();
}

function setQtyUnit() {
  const u = $('qtyUnit');
  if (u) u.textContent = curPair?.baseSymbol || t('order.sizeUnit');
}

async function boot() {
  await Promise.race([loadWebParams(), new Promise((r) => setTimeout(r, 800))]);
  bind();
  applyColors();
  applyTheme();
  applyLang();
  syncStatusBar();
  refreshSubmitLabel();
  renderStatus();

  router();

  pub.getBlockNumber()
    .then(() => { nodeOk = true; })
    .catch(() => { nodeOk = false; })
    .finally(() => renderStatus());

  await loadPairs();
  router();

  let lastRefreshAt = 0, liveOk = false, liveWs = null, liveRetry = 0, lastLiveMsg = 0, liveDebounce = null;

  let acctAt = 0, acctTimer = null, lastOrdSig = null, lastBalAt = 0, lastBalAcct = '';
  const ordSig = () => (myOrders || []).map((o) => `${o.id}:${o.status}:${o.remainingBaseQty}`).join('|');
  const refreshAccountData = () => {
    if (!account || !['trade', 'token', 'account'].includes(view)) return;
    const wait = 2000 - (Date.now() - acctAt);
    if (wait > 0) { if (!acctTimer) acctTimer = setTimeout(() => { acctTimer = null; refreshAccountData(); }, wait); return; }
    acctAt = Date.now();
    refreshOrders().then(() => {
      if (view === 'account') renderAcctOrders();
      const sg = ordSig();
      if (sg !== lastOrdSig || lastBalAcct !== account || Date.now() - lastBalAt > 60_000) {
        lastOrdSig = sg; lastBalAcct = account; lastBalAt = Date.now();
        refreshBalances().catch(() => {});
      }
    }).catch(() => {});
  };
  const refreshView = () => {
    lastRefreshAt = Date.now();
    refreshAccountData();
    if (view === 'trade') { refreshBook(); refreshTrades(); refreshCandles(); }
    else if (view === 'token') {
      refreshBook(); refreshTrades();
      refreshCandles().then(() => { drawChart('tkChart', 'tkLegend'); renderTkTrades(); });
    }
  };
  const scheduleRefresh = () => {
    if (liveDebounce || document.hidden) return;
    liveDebounce = setTimeout(() => { liveDebounce = null; refreshView(); }, 150);
  };
  const scheduleReconnect = () => {
    const d = Math.min(30000, 1000 * 2 ** Math.min(liveRetry++, 5)) * (0.7 + Math.random() * 0.6);
    setTimeout(connectLive, d);
  };
  function connectLive() {
    if (typeof WebSocket === 'undefined') return;
    let ws;
    try { ws = new WebSocket((location.protocol === 'https:' ? 'wss:' : 'ws:') + '//' + location.host + CONFIG.apiBase + '/ws'); }
    catch { scheduleReconnect(); return; }
    liveWs = ws;
    ws.onopen = () => { liveRetry = 0; lastLiveMsg = Date.now(); };
    ws.onmessage = (ev) => {
      lastLiveMsg = Date.now();
      let m; try { m = JSON.parse(ev.data); } catch { return; }
      if (m.type === 'hello') { liveOk = true; scheduleRefresh(); return; }
      if (m.type !== 'update') return;
      if (Array.isArray(m.pairs) && curPair && !m.pairs.includes(String(curPair.pairId))) return;
      scheduleRefresh();
    };
    ws.onclose = () => { if (liveWs === ws) { liveOk = false; liveWs = null; scheduleReconnect(); } };
    ws.onerror = () => { try { ws.close(); } catch {} };
  }
  connectLive();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshView(); });

  let balFocusAt = 0;
  const refreshOnReturn = () => {
    if (document.hidden || !account || Date.now() - balFocusAt < 2000) return;
    balFocusAt = Date.now();
    refreshBalances().catch(() => {});
    if (view === 'swap') refreshSwapBal(true);
  };
  window.addEventListener('focus', refreshOnReturn);
  document.addEventListener('visibilitychange', refreshOnReturn);
  setInterval(() => {
    if (document.hidden) return;

    if (liveOk && liveWs && Date.now() - lastLiveMsg > 70000) { try { liveWs.close(); } catch {} return; }
    const every = liveOk ? 60000 : 3000;
    if (Date.now() - lastRefreshAt >= every - 500) refreshView();
  }, 3000);

  await restoreWallet();
}

boot();
