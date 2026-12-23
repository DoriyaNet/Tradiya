import { useEffect, useMemo, useState } from 'react';
import type {
  MarginMode,
  OrderSide,
  OrderType,
  TradingMarketType,
} from '@tradiya/shared';
import {
  getExchangeBrokerMeta,
  normalizeExchangeSymbol,
  splitSymbolParts,
} from '@tradiya/exchange-trading';
import { t } from '../i18n/translations';
import {
  paperEngine,
  useWorkspaceStore,
} from '../stores/workspaceStore';
import { useSkinStore } from '../stores/skinStore';
import { skinAudioEngine } from '../skin/SkinAudioEngine';
import { CustomSelect } from './CustomSelect';
import { IconClose, IconReset } from './Icons';
import {
  OrderConfirmModal,
  type PendingOrderConfirm,
} from './OrderConfirmModal';

function formatMoney(n: number, decimals = 2): string {
  if (!Number.isFinite(n)) return '0.00';
  return n.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

function formatPrice(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '-';
  if (n >= 1000) return n.toFixed(2);
  if (n >= 1) return n.toFixed(4);
  return n.toFixed(6);
}

function formatCompactVol(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '-';
  if (n >= 1e9) return `${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(2)}M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(2)}K`;
  return n.toFixed(2);
}

export function RightTradingPanel({
  onClose,
  embedded = false,
}: {
  onClose: () => void;
  embedded?: boolean;
}) {
  const resolvedSkin = useSkinStore((s) => s.resolved);
  const tradingBgAsset = resolvedSkin.assets.resolveImage('textures/bg-trading-panel');
  const buyBtnAsset = resolvedSkin.assets.resolveImage('textures/btn-buy');
  const sellBtnAsset = resolvedSkin.assets.resolveImage('textures/btn-sell');
  const activeChartId = useWorkspaceStore((s) => s.activeChartId);
  const charts = useWorkspaceStore((s) => s.charts);
  const lastPrices = useWorkspaceStore((s) => s.lastPrices);
  const tickers = useWorkspaceStore((s) => s.tickers);
  const paperAccount = useWorkspaceStore((s) => s.paperAccount);
  const exchangeAccounts = useWorkspaceStore((s) => s.exchangeAccounts);
  const activeTradingAccountId = useWorkspaceStore((s) => s.activeTradingAccountId);
  const activeTradingMarketType = useWorkspaceStore((s) => s.activeTradingMarketType);
  const exchangeSnapshots = useWorkspaceStore((s) => s.exchangeSnapshots);
  const exchangeSyncing = useWorkspaceStore((s) => s.exchangeSyncing);
  const locale = useWorkspaceStore((s) => s.appearance.locale);
  const isZh = locale === 'zh-CN';

  const setActiveTradingAccountId = useWorkspaceStore((s) => s.setActiveTradingAccountId);
  const setActiveTradingMarketType = useWorkspaceStore((s) => s.setActiveTradingMarketType);
  const setExchangeModalOpen = useWorkspaceStore((s) => s.setExchangeModalOpen);
  const setBottomTab = useWorkspaceStore((s) => s.setBottomTab);
  const refreshActiveExchangeSnapshot = useWorkspaceStore((s) => s.refreshActiveExchangeSnapshot);
  const placeExchangeOrder = useWorkspaceStore((s) => s.placeExchangeOrder);
  const setExchangeLeverage = useWorkspaceStore((s) => s.setExchangeLeverage);
  const syncPaperAccount = useWorkspaceStore((s) => s.syncPaperAccount);
  const pushToast = useWorkspaceStore((s) => s.pushToast);

  const activeChart = charts.find((c) => c.id === activeChartId) ?? charts[0];
  const symbol = activeChart.symbol;
  const { base: baseAsset, quote: quoteAsset } = useMemo(
    () => splitSymbolParts(symbol),
    [symbol],
  );
  const ticker = tickers[symbol];
  const markPrice = lastPrices[symbol] ?? ticker?.lastPrice ?? 0;

  const activeExchangeAccount =
    activeTradingAccountId !== 'paper'
      ? exchangeAccounts.find((a) => a.id === activeTradingAccountId) ?? null
      : null;
  const isExchangeMode = activeExchangeAccount !== null;
  const activeSnapshot = activeExchangeAccount
    ? exchangeSnapshots[activeExchangeAccount.id] ?? null
    : null;
  const activeSymbolPosition =
    isExchangeMode && activeTradingMarketType === 'futures'
      ? activeSnapshot?.positions.find(
          (p) => normalizeExchangeSymbol(p.symbol) === normalizeExchangeSymbol(symbol),
        ) ?? null
      : null;

  const [orderType, setOrderType] = useState<OrderType>('limit');
  const [priceText, setPriceText] = useState('');
  const [qtyText, setQtyText] = useState('');
  const [qtyUnit, setQtyUnit] = useState<'base' | 'quote'>('base');
  const [sizePct, setSizePct] = useState(0);
  const [marginMode, setMarginMode] = useState<MarginMode>('cross');
  const [leverage, setLeverage] = useState<number>(20);
  const [leverageDirty, setLeverageDirty] = useState(false);
  const [enableTpSl, setEnableTpSl] = useState(false);
  const [tpText, setTpText] = useState('');
  const [slText, setSlText] = useState('');
  const [reduceOnly, setReduceOnly] = useState(false);
  const [pendingConfirm, setPendingConfirm] = useState<PendingOrderConfirm | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Sync default limit price when symbol changes
  useEffect(() => {
    setLeverageDirty(false);
    setSizePct(0);
    setPriceText('');
  }, [symbol, activeTradingAccountId, activeTradingMarketType]);

  useEffect(() => {
    if (orderType !== 'market' && !priceText && markPrice > 0) {
      setPriceText(formatPrice(markPrice));
    }
  }, [orderType, priceText, markPrice]);

  // Sync displayed leverage & marginMode from open position (never writes back until order submit)
  useEffect(() => {
    if (leverageDirty || !activeSymbolPosition) return;
    if (activeSymbolPosition.leverage && activeSymbolPosition.leverage > 0) {
      setLeverage(activeSymbolPosition.leverage);
    }
    if (activeSymbolPosition.marginMode) {
      setMarginMode(activeSymbolPosition.marginMode);
    }
  }, [leverageDirty, activeSymbolPosition]);

  // Gentle auto-poll (defer initial refresh when cache exists so open anim stays 60fps)
  useEffect(() => {
    if (!activeExchangeAccount) return;
    const snap = useWorkspaceStore.getState().exchangeSnapshots[activeExchangeAccount.id];
    let deferTimer: number | undefined;
    if (!snap) {
      void refreshActiveExchangeSnapshot(activeExchangeAccount.id);
    } else if (Date.now() - snap.fetchedAt > 4000) {
      deferTimer = window.setTimeout(() => {
        void refreshActiveExchangeSnapshot(activeExchangeAccount.id);
      }, 300);
    }
    const timer = window.setInterval(() => {
      const latest = useWorkspaceStore.getState().exchangeSnapshots[activeExchangeAccount.id];
      if (!latest || Date.now() - latest.fetchedAt > 5000) {
        void refreshActiveExchangeSnapshot(activeExchangeAccount.id);
      }
    }, 8000);
    return () => {
      if (deferTimer !== undefined) window.clearTimeout(deferTimer);
      window.clearInterval(timer);
    };
  }, [activeExchangeAccount, activeTradingMarketType, refreshActiveExchangeSnapshot]);

  const available = isExchangeMode
    ? (activeSnapshot?.availableBalance ?? 0)
    : paperAccount.balance;
  const totalEquity = isExchangeMode
    ? (activeSnapshot?.totalEquity ?? 0)
    : paperAccount.equity;
  const unrealizedPnl = isExchangeMode
    ? (activeSnapshot?.unrealizedPnl ?? 0)
    : paperAccount.unrealizedPnl;

  const execPrice =
    orderType === 'market'
      ? markPrice
      : Number(priceText) > 0
        ? Number(priceText)
        : markPrice;

  const parsedQtyInput = Number(qtyText) || 0;
  const baseQty =
    qtyUnit === 'base'
      ? parsedQtyInput
      : execPrice > 0
        ? parsedQtyInput / execPrice
        : 0;
  const orderValue = baseQty * (execPrice > 0 ? execPrice : 0);
  const effLev = isExchangeMode
    ? activeTradingMarketType === 'futures'
      ? Math.max(1, leverage)
      : 1
    : 1;
  const orderCost = effLev > 0 ? orderValue / effLev : orderValue;

  const leverageOptions = useMemo(
    () =>
      Array.from(
        new Set([
          1,
          2,
          3,
          5,
          10,
          20,
          25,
          50,
          75,
          100,
          125,
          150,
          200,
          ...(activeSymbolPosition?.leverage ? [activeSymbolPosition.leverage] : []),
          leverage,
        ]),
      )
        .filter((v) => Number.isFinite(v) && v > 0)
        .sort((a, b) => a - b),
    [activeSymbolPosition?.leverage, leverage],
  );

  const hasLeverageDiff = Boolean(
    isExchangeMode &&
      activeTradingMarketType === 'futures' &&
      activeSymbolPosition?.leverage &&
      leverage !== activeSymbolPosition.leverage &&
      !reduceOnly,
  );

  const accountOptions = [
    { value: 'paper', label: t(locale, 'exchange.paperAccount') },
    ...exchangeAccounts.map((a) => ({
      value: a.id,
      label: `${getExchangeBrokerMeta(a.exchange).name} · ${a.label}${a.testnet ? ' (Test)' : ''}`,
    })),
  ];

  const applyPct = (pct: number) => {
    setSizePct(pct);
    if (available <= 0 || execPrice <= 0) return;
    const notional = available * (pct / 100) * effLev;
    if (qtyUnit === 'quote') {
      setQtyText(notional > 0 ? notional.toFixed(2) : '');
    } else {
      const rawBase = notional / execPrice;
      const dec = execPrice >= 1000 ? 4 : execPrice >= 10 ? 2 : 0;
      setQtyText(rawBase > 0 ? rawBase.toFixed(dec) : '');
    }
  };

  const toggleQtyUnit = (nextUnit: 'base' | 'quote') => {
    if (nextUnit === qtyUnit) return;
    if (parsedQtyInput > 0 && execPrice > 0) {
      if (nextUnit === 'quote') {
        setQtyText((parsedQtyInput * execPrice).toFixed(2));
      } else {
        const dec = execPrice >= 1000 ? 4 : execPrice >= 10 ? 2 : 0;
        setQtyText((parsedQtyInput / execPrice).toFixed(dec));
      }
    }
    setQtyUnit(nextUnit);
  };

  const executeOrder = async (req: PendingOrderConfirm['request']) => {
    setSubmitting(true);
    try {
      if (
        req.marketType === 'futures' &&
        !req.reduceOnly &&
        req.leverage &&
        leverageDirty &&
        req.leverage !== activeSymbolPosition?.leverage
      ) {
        await setExchangeLeverage({
          symbol: req.symbol,
          leverage: req.leverage,
          marginMode: req.marginMode,
        });
      }
      await placeExchangeOrder(req);
      skinAudioEngine.play(req.side === 'buy' ? 'order-filled-buy' : 'order-filled-sell');
      setLeverageDirty(false);
      setSizePct(0);
      pushToast(
        t(locale, 'exchange.orderSubmitted'),
        `${req.side === 'buy' ? (isZh ? '做多/买入' : 'Long/Buy') : isZh ? '做空/卖出' : 'Short/Sell'} ${req.quantity} ${req.symbol}`,
        'trade',
      );
      setPendingConfirm(null);
    } catch (err) {
      skinAudioEngine.play('order-rejected');
      pushToast(
        t(locale, 'exchange.orderFailed'),
        err instanceof Error ? err.message : String(err),
        'alert',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const submitSide = (side: OrderSide) => {
    if (!Number.isFinite(baseQty) || baseQty <= 0 || markPrice <= 0) {
      pushToast(
        t(locale, 'trade.title'),
        isZh ? '请输入有效的下单数量' : 'Please enter a valid quantity',
        'alert',
      );
      return;
    }
    const px = Number(priceText) > 0 ? Number(priceText) : markPrice;
    const tp = enableTpSl && Number(tpText) > 0 ? Number(tpText) : undefined;
    const sl = enableTpSl && Number(slText) > 0 ? Number(slText) : undefined;

    if (activeExchangeAccount) {
      const request = {
        symbol,
        marketType: activeTradingMarketType,
        side,
        type: orderType,
        quantity: Number(baseQty.toFixed(6)),
        price: orderType === 'limit' ? px : undefined,
        stopPrice: orderType === 'stop' ? px : undefined,
        reduceOnly: activeTradingMarketType === 'futures' ? reduceOnly : undefined,
        marginMode: activeTradingMarketType === 'futures' ? marginMode : undefined,
        leverage: activeTradingMarketType === 'futures' ? leverage : undefined,
        takeProfit: tp,
        stopLoss: sl,
      };
      if (activeExchangeAccount.confirmOrders !== false || hasLeverageDiff) {
        setPendingConfirm({
          account: activeExchangeAccount,
          request,
          referencePrice: markPrice,
          existingPositionLeverage: activeSymbolPosition?.leverage,
        });
      } else {
        void executeOrder(request);
      }
      return;
    }

    paperEngine.placeOrder(
      {
        symbol,
        side,
        type: orderType,
        quantity: Number(baseQty.toFixed(6)),
        price: orderType === 'limit' ? px : undefined,
        stopPrice: orderType === 'stop' ? px : undefined,
        takeProfit: tp,
        stopLoss: sl,
      },
      markPrice,
    );
    skinAudioEngine.play(side === 'buy' ? 'order-filled-buy' : 'order-filled-sell');
    syncPaperAccount();
    setSizePct(0);
    pushToast(
      t(locale, 'paper.title'),
      `${side === 'buy' ? (isZh ? '买入/做多' : 'Buy/Long') : isZh ? '卖出/做空' : 'Sell/Short'} ${Number(baseQty.toFixed(4))} ${symbol}`,
      'trade',
    );
  };

  const imRate = activeSnapshot?.initialMarginRate;
  const mmRate = activeSnapshot?.maintenanceMarginRate;

  return (
    <div
      className={`${embedded ? 'w-full h-full' : 'tv-animate-drawer-right flex-1'} flex flex-col min-h-0`}
      style={
        tradingBgAsset
          ? {
              backgroundImage: `url("${tradingBgAsset.url}")`,
              backgroundSize: 'cover',
              backgroundPosition: 'center',
            }
          : undefined
      }
    >
      {/* Header */}
      <div
        className="h-11 px-3.5 flex items-center justify-between shrink-0 gap-2"
        style={{ borderBottom: '1px solid var(--tv-border)' }}
      >
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-semibold text-[14px]">{t(locale, 'trade.title')}</span>
          <span
            className="text-[11px] font-semibold px-1.5 py-0.5 rounded truncate"
            style={{
              backgroundColor: 'var(--tv-hover)',
              color: 'var(--tv-text-sec)',
            }}
          >
            {symbol}
          </span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {isExchangeMode && (
            <button
              type="button"
              disabled={exchangeSyncing}
              onClick={() => void refreshActiveExchangeSnapshot()}
              title={t(locale, 'exchange.refresh')}
              className="tv-modal-close !w-7 !h-7"
            >
              <IconReset size={13} className={exchangeSyncing ? 'animate-spin' : ''} />
            </button>
          )}
          <button
            type="button"
            onClick={() => setExchangeModalOpen(true)}
            className="tv-btn h-6 px-2 text-[11px] font-medium"
            style={{
              backgroundColor: 'var(--tv-accent-soft)',
              border: '1px solid var(--tv-accent)',
              color: 'var(--tv-accent)',
            }}
          >
            API
          </button>
          {!embedded && (
            <button
              type="button"
              onClick={onClose}
              className="tv-modal-close !w-7 !h-7"
              aria-label={t(locale, 'common.close')}
            >
              <IconClose size={15} />
            </button>
          )}
        </div>
      </div>

      {/* Scrollable body */}
      <div className="flex-1 min-h-0 overflow-y-auto p-3 flex flex-col gap-3">
        {/* Account & market bar */}
        <div className="flex flex-col gap-2">
          <CustomSelect<string>
            size="sm"
            value={activeExchangeAccount ? activeExchangeAccount.id : 'paper'}
            onChange={(id) => setActiveTradingAccountId(id)}
            className="w-full"
            ariaLabel="Trading account"
            options={accountOptions}
          />
          {isExchangeMode && activeExchangeAccount && (
            <div className="flex items-center gap-2">
              <CustomSelect<TradingMarketType>
                size="sm"
                value={activeTradingMarketType}
                onChange={setActiveTradingMarketType}
                className="flex-1"
                ariaLabel="Market type"
                options={[
                  { value: 'futures', label: t(locale, 'exchange.marketFutures') },
                  { value: 'spot', label: t(locale, 'exchange.marketSpot') },
                ]}
              />
              <span
                className="text-[10.5px] font-semibold px-2 h-[30px] rounded-[7px] inline-flex items-center shrink-0"
                style={{
                  backgroundColor: activeExchangeAccount.testnet
                    ? 'rgba(41, 98, 255, 0.14)'
                    : 'rgba(242, 54, 69, 0.16)',
                  color: activeExchangeAccount.testnet
                    ? 'var(--tv-accent)'
                    : 'var(--tv-down)',
                }}
              >
                {activeExchangeAccount.testnet
                  ? t(locale, 'exchange.testnet')
                  : t(locale, 'exchange.live')}
              </span>
            </div>
          )}
        </div>

        {/* Margin mode + Leverage (Futures) */}
        {isExchangeMode && activeTradingMarketType === 'futures' && (
          <div className="flex flex-col gap-1.5">
            <div className="grid grid-cols-2 gap-2">
              <CustomSelect<MarginMode>
                size="sm"
                value={marginMode}
                onChange={(m) => {
                  setMarginMode(m);
                  setLeverageDirty(true);
                }}
                ariaLabel="Margin mode"
                options={[
                  { value: 'cross', label: t(locale, 'exchange.marginCross') },
                  { value: 'isolated', label: t(locale, 'exchange.marginIsolated') },
                ]}
              />
              <CustomSelect<number>
                size="sm"
                value={leverage}
                onChange={(lev) => {
                  setLeverage(lev);
                  setLeverageDirty(true);
                }}
                className="tabular-nums font-semibold"
                ariaLabel={t(locale, 'exchange.leverage')}
                options={leverageOptions.map((v) => ({
                  value: v,
                  label: `${v}x`,
                }))}
              />
            </div>
            {hasLeverageDiff && activeSymbolPosition?.leverage && (
              <div
                className="flex items-center justify-between gap-2 px-2 py-1 rounded text-[11px]"
                style={{
                  backgroundColor: 'rgba(245, 158, 11, 0.12)',
                  border: '1px solid rgba(245, 158, 11, 0.35)',
                  color: '#F59E0B',
                }}
              >
                <span className="truncate">
                  {isZh
                    ? `持仓 ${activeSymbolPosition.leverage}x，下单时改倍`
                    : `Pos ${activeSymbolPosition.leverage}x; applied on order`}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setLeverage(activeSymbolPosition.leverage!);
                    if (activeSymbolPosition.marginMode) {
                      setMarginMode(activeSymbolPosition.marginMode);
                    }
                    setLeverageDirty(false);
                  }}
                  className="shrink-0 bg-transparent border-0 p-0 cursor-pointer underline text-[11px] font-medium"
                  style={{ color: '#F59E0B' }}
                >
                  {isZh ? '还原' : 'Reset'}
                </button>
              </div>
            )}
          </div>
        )}

        {/* Order Type Underline Tabs */}
        <div
          className="flex items-center gap-4 text-[13px]"
          style={{ borderBottom: '1px solid var(--tv-border)' }}
        >
          {(['limit', 'market', 'stop'] as OrderType[]).map((tp) => {
            const active = orderType === tp;
            return (
              <button
                key={tp}
                type="button"
                onClick={() => setOrderType(tp)}
                className="pb-2 bg-transparent border-0 cursor-pointer font-medium transition-colors"
                style={{
                  color: active ? 'var(--tv-text)' : 'var(--tv-text-sec)',
                  borderBottom: active ? '2px solid var(--tv-accent)' : '2px solid transparent',
                  marginBottom: '-1px',
                }}
              >
                {t(locale, `paper.${tp}`)}
              </button>
            );
          })}
        </div>

        {/* Available Balance */}
        <div className="flex items-center justify-between text-[12px] tabular-nums">
          <span style={{ color: 'var(--tv-text-sec)' }}>{t(locale, 'trade.available')}</span>
          <span className="font-semibold">
            {formatMoney(available)} {quoteAsset}
          </span>
        </div>

        {/* Price input */}
        {orderType !== 'market' && (
          <div
            className="h-9 px-2.5 rounded-md flex items-center justify-between gap-2"
            style={{
              backgroundColor: 'var(--tv-bg)',
              border: '1px solid var(--tv-border)',
            }}
          >
            <span className="text-[11.5px] shrink-0" style={{ color: 'var(--tv-text-sec)' }}>
              {orderType === 'stop' ? t(locale, 'paper.triggerPrice') : t(locale, 'trade.price')}
            </span>
            <input
              type="text"
              inputMode="decimal"
              value={priceText}
              onChange={(e) => setPriceText(e.target.value)}
              placeholder={formatPrice(markPrice)}
              className="flex-1 min-w-0 bg-transparent border-0 outline-none text-right text-[13px] tabular-nums font-medium"
              style={{ color: 'var(--tv-text)' }}
            />
            <button
              type="button"
              onClick={() => markPrice > 0 && setPriceText(formatPrice(markPrice))}
              className="text-[11px] font-semibold px-1.5 py-0.5 rounded border-0 cursor-pointer shrink-0"
              style={{
                backgroundColor: 'var(--tv-accent-soft)',
                color: 'var(--tv-accent)',
              }}
            >
              {t(locale, 'pos.lastPrice')}
            </button>
          </div>
        )}

        {/* Quantity input with unit toggle */}
        <div
          className="h-9 px-2.5 rounded-md flex items-center justify-between gap-2"
          style={{
            backgroundColor: 'var(--tv-bg)',
            border: '1px solid var(--tv-border)',
          }}
        >
          <span className="text-[11.5px] shrink-0" style={{ color: 'var(--tv-text-sec)' }}>
            {t(locale, 'trade.qty')}
          </span>
          <input
            type="text"
            inputMode="decimal"
            value={qtyText}
            onChange={(e) => {
              setQtyText(e.target.value);
              setSizePct(0);
            }}
            placeholder="0.00"
            className="flex-1 min-w-0 bg-transparent border-0 outline-none text-right text-[13px] tabular-nums font-medium"
            style={{ color: 'var(--tv-text)' }}
          />
          <CustomSelect<'base' | 'quote'>
            size="sm"
            value={qtyUnit}
            onChange={toggleQtyUnit}
            className="!h-6 !px-1.5 !text-[11px] !border-0 !bg-transparent font-semibold shrink-0"
            ariaLabel="Quantity unit"
            options={[
              { value: 'base', label: baseAsset },
              { value: 'quote', label: quoteAsset },
            ]}
          />
        </div>

        {/* 0-100% Milestone Slider */}
        <div className="flex flex-col gap-1.5 px-0.5">
          <input
            type="range"
            min={0}
            max={100}
            step={1}
            value={sizePct}
            onChange={(e) => applyPct(Number(e.target.value))}
            className="w-full h-1.5 accent-[#2962FF] cursor-pointer"
          />
          <div className="flex items-center justify-between text-[10.5px] tabular-nums">
            {[0, 25, 50, 75, 100].map((pct) => {
              const active = sizePct >= pct && pct > 0;
              return (
                <button
                  key={pct}
                  type="button"
                  onClick={() => applyPct(pct)}
                  className="bg-transparent border-0 p-0 cursor-pointer transition-colors"
                  style={{
                    color: active ? 'var(--tv-accent)' : 'var(--tv-text-sec)',
                    fontWeight: active ? 600 : 400,
                  }}
                >
                  {pct}%
                </button>
              );
            })}
          </div>
        </div>

        {/* Value / Cost summary box */}
        <div
          className="px-2.5 py-2 rounded-md flex flex-col gap-1 text-[11.5px] tabular-nums"
          style={{
            backgroundColor: 'var(--tv-bg)',
            border: '1px solid var(--tv-border)',
          }}
        >
          <div className="flex items-center justify-between">
            <span style={{ color: 'var(--tv-text-sec)' }}>{t(locale, 'trade.value')}</span>
            <span>
              {formatMoney(orderValue)} {quoteAsset}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span style={{ color: 'var(--tv-text-sec)' }}>{t(locale, 'trade.cost')}</span>
            <span>
              {formatMoney(orderCost)} {quoteAsset}
            </span>
          </div>
          {isExchangeMode && activeTradingMarketType === 'futures' && activeSymbolPosition?.liquidationPrice && (
            <div className="flex items-center justify-between">
              <span style={{ color: 'var(--tv-text-sec)' }}>{t(locale, 'trade.estLiq')}</span>
              <span style={{ color: '#F59E0B' }}>
                {formatPrice(activeSymbolPosition.liquidationPrice)}
              </span>
            </div>
          )}
        </div>

        {/* TP/SL & Reduce Only */}
        <div className="flex flex-col gap-2 text-[12px]">
          <div className="flex items-center justify-between">
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={enableTpSl}
                onChange={(e) => setEnableTpSl(e.target.checked)}
                className="w-3.5 h-3.5 accent-[#2962FF] cursor-pointer"
              />
              <span>{t(locale, 'trade.tpSlToggle')}</span>
            </label>
            {isExchangeMode && activeTradingMarketType === 'futures' && (
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={reduceOnly}
                  onChange={(e) => setReduceOnly(e.target.checked)}
                  className="w-3.5 h-3.5 accent-[#2962FF] cursor-pointer"
                />
                <span>{t(locale, 'exchange.reduceOnly')}</span>
              </label>
            )}
          </div>

          {enableTpSl && (
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                inputMode="decimal"
                value={tpText}
                onChange={(e) => setTpText(e.target.value)}
                placeholder={t(locale, 'paper.tp')}
                className="tv-input h-8 text-[12px] tabular-nums"
              />
              <input
                type="text"
                inputMode="decimal"
                value={slText}
                onChange={(e) => setSlText(e.target.value)}
                placeholder={t(locale, 'paper.sl')}
                className="tv-input h-8 text-[12px] tabular-nums"
              />
            </div>
          )}
        </div>

        {/* Dual Long / Short buttons */}
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={submitting}
            onClick={() => submitSide('buy')}
            className="h-9 rounded-full border-0 font-semibold text-[13px] text-white cursor-pointer disabled:opacity-50"
            style={{
              backgroundColor: 'var(--tv-up)',
              backgroundImage: buyBtnAsset ? `url("${buyBtnAsset.url}")` : undefined,
              backgroundSize: 'cover',
              backgroundPosition: 'center',
            }}
          >
            {t(locale, 'trade.buyLongShort')}
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => submitSide('sell')}
            className="h-9 rounded-full border-0 font-semibold text-[13px] text-white cursor-pointer disabled:opacity-50"
            style={{
              backgroundColor: 'var(--tv-down)',
              backgroundImage: sellBtnAsset ? `url("${sellBtnAsset.url}")` : undefined,
              backgroundSize: 'cover',
              backgroundPosition: 'center',
            }}
          >
            {t(locale, 'trade.sellShortShort')}
          </button>
        </div>

        {/* Account Overview card */}
        <div
          className="p-3 rounded-lg flex flex-col gap-2 text-[12px] tabular-nums mt-1"
          style={{
            backgroundColor: 'var(--tv-bg)',
            border: '1px solid var(--tv-border)',
          }}
        >
          <div className="flex items-center justify-between">
            <span className="font-semibold text-[12.5px]">
              {t(locale, 'trade.accountOverview')}
            </span>
            <button
              type="button"
              onClick={() => setBottomTab('trading')}
              className="text-[11px] bg-transparent border-0 p-0 cursor-pointer font-medium"
              style={{ color: 'var(--tv-accent)' }}
            >
              {t(locale, 'trade.openPositionsMgr')}
            </button>
          </div>

          {imRate !== undefined && (
            <div className="flex items-center gap-2 text-[11px]">
              <span className="w-16 shrink-0" style={{ color: 'var(--tv-text-sec)' }}>
                {t(locale, 'trade.imRate')}
              </span>
              <div className="flex-1 h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--tv-hover)' }}>
                <div
                  className="h-full rounded-full"
                  style={{
                    width: `${Math.min(100, Math.max(2, imRate))}%`,
                    backgroundColor: imRate > 80 ? 'var(--tv-down)' : 'var(--tv-up)',
                  }}
                />
              </div>
              <span className="w-12 text-right">{imRate.toFixed(1)}%</span>
            </div>
          )}

          {mmRate !== undefined && (
            <div className="flex items-center gap-2 text-[11px]">
              <span className="w-16 shrink-0" style={{ color: 'var(--tv-text-sec)' }}>
                {t(locale, 'trade.mmRate')}
              </span>
              <div className="flex-1 h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--tv-hover)' }}>
                <div
                  className="h-full rounded-full"
                  style={{
                    width: `${Math.min(100, Math.max(2, mmRate))}%`,
                    backgroundColor: mmRate > 75 ? 'var(--tv-down)' : 'var(--tv-up)',
                  }}
                />
              </div>
              <span className="w-12 text-right">{mmRate.toFixed(1)}%</span>
            </div>
          )}

          <div className="flex items-center justify-between">
            <span style={{ color: 'var(--tv-text-sec)' }}>{t(locale, 'paper.equity')}</span>
            <span className="font-semibold">${formatMoney(totalEquity)}</span>
          </div>
          <div className="flex items-center justify-between">
            <span style={{ color: 'var(--tv-text-sec)' }}>{t(locale, 'trade.available')}</span>
            <span>${formatMoney(available)}</span>
          </div>
          <div className="flex items-center justify-between">
            <span style={{ color: 'var(--tv-text-sec)' }}>{t(locale, 'paper.unrealized')}</span>
            <span style={{ color: unrealizedPnl >= 0 ? 'var(--tv-up)' : 'var(--tv-down)' }}>
              {unrealizedPnl >= 0 ? '+' : ''}${formatMoney(unrealizedPnl)}
            </span>
          </div>
        </div>

        {/* Contract Details mini card */}
        <div
          className="p-3 rounded-lg flex flex-col gap-1.5 text-[11.5px] tabular-nums"
          style={{
            backgroundColor: 'var(--tv-bg)',
            border: '1px solid var(--tv-border)',
          }}
        >
          <div className="font-semibold text-[12.5px] mb-0.5">
            {t(locale, 'trade.contractInfo')} · {symbol}
          </div>
          <div className="flex items-center justify-between">
            <span style={{ color: 'var(--tv-text-sec)' }}>{t(locale, 'trade.markPrice')}</span>
            <span>{formatPrice(markPrice)}</span>
          </div>
          <div className="flex items-center justify-between">
            <span style={{ color: 'var(--tv-text-sec)' }}>{t(locale, 'trade.change24h')}</span>
            <span
              style={{
                color: (ticker?.priceChangePercent ?? 0) >= 0 ? 'var(--tv-up)' : 'var(--tv-down)',
              }}
            >
              {ticker
                ? `${ticker.priceChangePercent >= 0 ? '+' : ''}${ticker.priceChangePercent.toFixed(2)}%`
                : '-'}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span style={{ color: 'var(--tv-text-sec)' }}>{t(locale, 'trade.highLow24h')}</span>
            <span>
              {ticker ? `${formatPrice(ticker.high24h)} / ${formatPrice(ticker.low24h)}` : '-'}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span style={{ color: 'var(--tv-text-sec)' }}>{t(locale, 'trade.vol24h')}</span>
            <span>{ticker ? formatCompactVol(ticker.volume24h) : '-'}</span>
          </div>
        </div>
      </div>

      <OrderConfirmModal
        pending={pendingConfirm}
        locale={locale}
        submitting={submitting}
        onCancel={() => setPendingConfirm(null)}
        onConfirm={() => {
          if (pendingConfirm) void executeOrder(pendingConfirm.request);
        }}
      />
    </div>
  );
}
