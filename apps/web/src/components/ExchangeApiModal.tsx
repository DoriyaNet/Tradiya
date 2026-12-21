import { useEffect, useState } from 'react';
import type {
  ExchangeAccountProfile,
  ExchangeBrokerId,
  ExchangeTestResult,
  TradingMarketType,
} from '@tradiya/shared';
import {
  EXCHANGE_BROKER_CATALOG,
  getExchangeBrokerMeta,
  maskApiKey,
} from '@tradiya/exchange-trading';
import { t } from '../i18n/translations';
import { useAnimatedPresence } from '../hooks/useAnimatedPresence';
import { useWorkspaceStore } from '../stores/workspaceStore';
import { ExchangeIcon } from './ExchangeIcon';
import { IconCheck, IconClose, IconEye, IconEyeOff, IconTrash } from './Icons';

export function ExchangeApiModal() {
  const open = useWorkspaceStore((s) => s.exchangeModalOpen);
  const setOpen = useWorkspaceStore((s) => s.setExchangeModalOpen);
  const accounts = useWorkspaceStore((s) => s.exchangeAccounts);
  const activeTradingAccountId = useWorkspaceStore((s) => s.activeTradingAccountId);
  const addExchangeAccount = useWorkspaceStore((s) => s.addExchangeAccount);
  const updateExchangeAccount = useWorkspaceStore((s) => s.updateExchangeAccount);
  const removeExchangeAccount = useWorkspaceStore((s) => s.removeExchangeAccount);
  const setActiveTradingAccountId = useWorkspaceStore((s) => s.setActiveTradingAccountId);
  const testExchangeAccount = useWorkspaceStore((s) => s.testExchangeAccount);
  const pushToast = useWorkspaceStore((s) => s.pushToast);
  const locale = useWorkspaceStore((s) => s.appearance.locale);
  const isZh = locale === 'zh-CN';

  const { mounted, exiting } = useAnimatedPresence(open, 170);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [exchange, setExchange] = useState<ExchangeBrokerId>('binance');
  const [label, setLabel] = useState('');
  const [testnet, setTestnet] = useState(false);
  const [marketType, setMarketType] = useState<TradingMarketType>('futures');
  const [apiKey, setApiKey] = useState('');
  const [apiSecret, setApiSecret] = useState('');
  const [passphrase, setPassphrase] = useState('');
  const [confirmOrders, setConfirmOrders] = useState(true);
  const [sessionOnly, setSessionOnly] = useState(false);
  const [showSecret, setShowSecret] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<ExchangeTestResult | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const meta = getExchangeBrokerMeta(exchange);

  const resetForm = (nextExchange: ExchangeBrokerId = 'binance') => {
    setEditingId(null);
    setExchange(nextExchange);
    setLabel('');
    setTestnet(false);
    setMarketType('futures');
    setApiKey('');
    setApiSecret('');
    setPassphrase('');
    setConfirmOrders(true);
    setSessionOnly(false);
    setShowSecret(false);
    setTestResult(null);
    setFormError(null);
  };

  const loadAccountIntoForm = (acc: ExchangeAccountProfile) => {
    setEditingId(acc.id);
    setExchange(acc.exchange);
    setLabel(acc.label);
    setTestnet(acc.testnet);
    setMarketType(acc.marketType);
    setApiKey(acc.credentials.apiKey);
    setApiSecret(acc.credentials.apiSecret);
    setPassphrase(acc.credentials.passphrase ?? '');
    setConfirmOrders(acc.confirmOrders ?? true);
    setSessionOnly(Boolean(acc.sessionOnly));
    setShowSecret(false);
    setTestResult(null);
    setFormError(null);
  };

  useEffect(() => {
    if (!open) return;
    setTestResult(null);
    setFormError(null);
    if (accounts.length === 0) {
      resetForm('binance');
    } else if (!editingId) {
      const current = accounts.find((a) => a.id === activeTradingAccountId) ?? accounts[0];
      if (current) loadAccountIntoForm(current);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, setOpen]);

  if (!mounted) return null;

  const buildDraftProfile = (): ExchangeAccountProfile | null => {
    const cleanKey = apiKey.trim();
    const cleanSecret = apiSecret.trim();
    const cleanPass = passphrase.trim();
    if (!cleanKey || !cleanSecret || (meta.requiresPassphrase && !cleanPass)) {
      setFormError(t(locale, 'exchange.fillRequired'));
      return null;
    }
    setFormError(null);
    const id = editingId ?? `ex_${exchange}_${Date.now()}`;
    return {
      id,
      exchange,
      label: label.trim() || `${meta.name} ${testnet ? 'Testnet' : 'Live'}`,
      marketType,
      testnet,
      sessionOnly,
      confirmOrders,
      apiKeyMasked: maskApiKey(cleanKey),
      credentials: {
        apiKey: cleanKey,
        apiSecret: cleanSecret,
        passphrase: meta.requiresPassphrase ? cleanPass : undefined,
      },
      createdAt: editingId
        ? (accounts.find((a) => a.id === editingId)?.createdAt ?? Date.now())
        : Date.now(),
    };
  };

  const handleTest = async () => {
    const draft = buildDraftProfile();
    if (!draft) return;
    setTesting(true);
    setTestResult(null);
    try {
      const res = await testExchangeAccount(draft);
      setTestResult(res);
    } finally {
      setTesting(false);
    }
  };

  const handleSave = async () => {
    const draft = buildDraftProfile();
    if (!draft) return;
    if (editingId) {
      await updateExchangeAccount(editingId, draft);
      setActiveTradingAccountId(editingId);
    } else {
      await addExchangeAccount(draft);
      setEditingId(draft.id);
    }
    pushToast(
      t(locale, 'exchange.modalTitle'),
      `${draft.label} (${draft.testnet ? t(locale, 'exchange.testnet') : t(locale, 'exchange.live')})`,
      'info',
    );
    setOpen(false);
  };

  const handleDelete = async (id: string) => {
    await removeExchangeAccount(id);
    if (editingId === id) {
      resetForm(exchange);
    }
  };

  return (
    <div
      className={`tv-modal-backdrop fixed inset-0 z-50 flex items-center justify-center p-4 ${
        exiting ? 'tv-animate-backdrop-out' : 'tv-animate-backdrop'
      }`}
      onMouseDown={() => {
        if (open) setOpen(false);
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t(locale, 'exchange.modalTitle')}
        className={`tv-modal-glass w-[860px] max-w-[96vw] h-[min(680px,88vh)] overflow-hidden flex flex-col ${
          exiting ? 'tv-animate-modal-out' : 'tv-animate-modal'
        }`}
        onMouseDown={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className="h-14 px-6 flex items-center justify-between shrink-0"
          style={{ borderBottom: '1px solid var(--tv-glass-border)' }}
        >
          <div className="flex items-center gap-3">
            <span className="font-semibold text-[18px] tracking-tight">
              {t(locale, 'exchange.modalTitle')}
            </span>
            <span
              className="text-[11.5px] px-2 py-0.5 rounded-full tabular-nums"
              style={{
                backgroundColor: 'var(--tv-glass-subtle)',
                border: '1px solid var(--tv-glass-border)',
                color: 'var(--tv-text-sec)',
              }}
            >
              {accounts.length} {t(locale, 'exchange.connectedCount')}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="tv-modal-close"
            aria-label={t(locale, 'common.close')}
          >
            <IconClose size={18} />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 flex">
          {/* Left sidebar: saved accounts */}
          <aside
            className="w-[240px] shrink-0 p-3 flex flex-col gap-2 overflow-y-auto"
            style={{ borderRight: '1px solid var(--tv-glass-border)' }}
          >
            <button
              type="button"
              onClick={() => resetForm(exchange)}
              className="tv-btn h-9 w-full justify-center text-[12.5px] font-medium"
              style={{
                backgroundColor: editingId === null ? 'var(--tv-accent-soft)' : 'var(--tv-glass-subtle)',
                border: editingId === null ? '1px solid var(--tv-accent)' : '1px solid var(--tv-glass-border)',
                color: editingId === null ? 'var(--tv-accent)' : 'var(--tv-text)',
              }}
            >
              + {t(locale, 'exchange.addAccount')}
            </button>

            <div className="flex flex-col gap-1.5 mt-1">
              {accounts.length === 0 ? (
                <div
                  className="px-2.5 py-6 text-center text-[12px]"
                  style={{ color: 'var(--tv-text-sec)' }}
                >
                  {t(locale, 'exchange.noAccounts')}
                </div>
              ) : (
                accounts.map((acc) => {
                  const isEditing = editingId === acc.id;
                  const isActive = activeTradingAccountId === acc.id;
                  const accMeta = getExchangeBrokerMeta(acc.exchange);
                  return (
                    <button
                      key={acc.id}
                      type="button"
                      onClick={() => loadAccountIntoForm(acc)}
                      className={`tv-option-card p-2.5 flex flex-col gap-1 text-left ${
                        isEditing ? 'is-selected' : ''
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <div className="flex items-center gap-2 min-w-0">
                          <ExchangeIcon exchange={acc.exchange} size={22} />
                          <span className="text-[12.5px] font-semibold truncate">
                            {acc.label}
                          </span>
                        </div>
                        {isActive && (
                          <span
                            className="text-[10px] font-semibold px-1.5 py-0.5 rounded shrink-0"
                            style={{
                              backgroundColor: 'var(--tv-accent-soft)',
                              color: 'var(--tv-accent)',
                            }}
                          >
                            {t(locale, 'exchange.activeTag')}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center justify-between gap-1 text-[11px]">
                        <span className="font-medium" style={{ color: 'var(--tv-text-sec)' }}>
                          {accMeta.name}
                        </span>
                        <span
                          className="px-1.5 py-0.2 rounded font-semibold"
                          style={{
                            fontSize: '10px',
                            backgroundColor: acc.testnet
                              ? 'rgba(41, 98, 255, 0.14)'
                              : 'rgba(242, 54, 69, 0.16)',
                            color: acc.testnet ? 'var(--tv-accent)' : 'var(--tv-down)',
                          }}
                        >
                          {acc.testnet ? t(locale, 'exchange.testnet') : t(locale, 'exchange.live')}
                        </span>
                      </div>
                      <div
                        className="text-[10.5px] font-mono truncate"
                        style={{ color: 'var(--tv-text-sec)' }}
                      >
                        {acc.apiKeyMasked}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </aside>

          {/* Right form */}
          <div className="flex-1 min-w-0 p-6 overflow-y-auto flex flex-col gap-4">
            {/* Exchange selector */}
            <div className="flex flex-col gap-2">
              <span className="text-[12.5px] font-medium" style={{ color: 'var(--tv-text-sec)' }}>
                {t(locale, 'exchange.selectExchange')}
              </span>
              <div className="grid grid-cols-5 gap-2">
                {EXCHANGE_BROKER_CATALOG.map((item) => {
                  const selected = exchange === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setExchange(item.id);
                        setTestResult(null);
                      }}
                      className={`tv-option-card py-3 px-2 flex flex-col items-center gap-1.5 ${
                        selected ? 'is-selected' : ''
                      }`}
                    >
                      <ExchangeIcon exchange={item.id} size={38} />
                      <span className="text-[12px] font-semibold truncate max-w-full">
                        {item.name}
                      </span>
                    </button>
                  );
                })}
              </div>
              <p className="text-[11.5px] m-0" style={{ color: 'var(--tv-text-sec)' }}>
                {isZh ? meta.apiKeyHintZh : meta.apiKeyHintEn}
              </p>
            </div>

            {/* Label + Env + Market */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="flex flex-col gap-1.5 text-[12.5px]">
                <span style={{ color: 'var(--tv-text-sec)' }}>
                  {t(locale, 'exchange.label')}
                </span>
                <input
                  type="text"
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  placeholder={t(locale, 'exchange.labelPlaceholder')}
                  className="tv-input"
                />
              </label>

              <div className="flex flex-col gap-1.5 text-[12.5px]">
                <span style={{ color: 'var(--tv-text-sec)' }}>
                  {t(locale, 'exchange.environment')}
                </span>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setTestnet(false)}
                    className={`tv-option-card h-[34px] text-[12px] font-medium flex items-center justify-center ${
                      !testnet ? 'is-selected' : ''
                    }`}
                    style={!testnet ? { borderColor: 'var(--tv-down)', color: 'var(--tv-down)' } : undefined}
                  >
                    {t(locale, 'exchange.live')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setTestnet(true)}
                    className={`tv-option-card h-[34px] text-[12px] font-medium flex items-center justify-center ${
                      testnet ? 'is-selected' : ''
                    }`}
                  >
                    {t(locale, 'exchange.testnet')}
                  </button>
                </div>
              </div>

              <div className="flex flex-col gap-1.5 text-[12.5px]">
                <span style={{ color: 'var(--tv-text-sec)' }}>
                  {t(locale, 'exchange.defaultMarket')}
                </span>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setMarketType('futures')}
                    className={`tv-option-card h-[34px] text-[12px] font-medium flex items-center justify-center ${
                      marketType === 'futures' ? 'is-selected' : ''
                    }`}
                  >
                    {isZh ? '合约' : 'Futures'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setMarketType('spot')}
                    className={`tv-option-card h-[34px] text-[12px] font-medium flex items-center justify-center ${
                      marketType === 'spot' ? 'is-selected' : ''
                    }`}
                  >
                    {isZh ? '现货' : 'Spot'}
                  </button>
                </div>
              </div>
            </div>

            {/* Credentials */}
            <div className="flex flex-col gap-3">
              <label className="flex flex-col gap-1.5 text-[12.5px]">
                <span style={{ color: 'var(--tv-text-sec)' }}>
                  {t(locale, 'exchange.apiKey')}
                </span>
                <input
                  type="text"
                  autoComplete="off"
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder="API Key"
                  className="tv-input font-mono text-[12.5px]"
                />
              </label>

              <label className="flex flex-col gap-1.5 text-[12.5px]">
                <span style={{ color: 'var(--tv-text-sec)' }}>
                  {t(locale, 'exchange.apiSecret')}
                </span>
                <div className="relative flex items-center">
                  <input
                    type={showSecret ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={apiSecret}
                    onChange={(e) => setApiSecret(e.target.value)}
                    placeholder="Secret Key"
                    className="tv-input font-mono text-[12.5px] w-full pr-10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowSecret((v) => !v)}
                    className="absolute right-2 p-1 rounded border-0 bg-transparent cursor-pointer"
                    style={{ color: 'var(--tv-text-sec)' }}
                    aria-label={showSecret ? 'Hide secret' : 'Show secret'}
                  >
                    {showSecret ? <IconEyeOff size={15} /> : <IconEye size={15} />}
                  </button>
                </div>
              </label>

              {meta.requiresPassphrase && (
                <label className="flex flex-col gap-1.5 text-[12.5px]">
                  <span style={{ color: 'var(--tv-text-sec)' }}>
                    {t(locale, 'exchange.passphrase')}
                  </span>
                  <input
                    type={showSecret ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={passphrase}
                    onChange={(e) => setPassphrase(e.target.value)}
                    placeholder="Passphrase"
                    className="tv-input font-mono text-[12.5px]"
                  />
                </label>
              )}
            </div>

            {/* Guard toggles */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmOrders((v) => !v)}
                className={`tv-option-card px-3 py-2.5 flex items-center justify-between gap-2 text-[12.5px] ${
                  confirmOrders ? 'is-selected' : ''
                }`}
              >
                <span className="text-left">{t(locale, 'exchange.confirmOrders')}</span>
                {confirmOrders && (
                  <span style={{ color: 'var(--tv-accent)' }} className="shrink-0">
                    <IconCheck size={14} />
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => setSessionOnly((v) => !v)}
                className={`tv-option-card px-3 py-2.5 flex items-center justify-between gap-2 text-[12.5px] ${
                  sessionOnly ? 'is-selected' : ''
                }`}
              >
                <span className="text-left">{t(locale, 'exchange.sessionOnly')}</span>
                {sessionOnly && (
                  <span style={{ color: 'var(--tv-accent)' }} className="shrink-0">
                    <IconCheck size={14} />
                  </span>
                )}
              </button>
            </div>

            {/* Security notice */}
            <div
              className="px-3.5 py-2.5 rounded-lg text-[11.5px] leading-relaxed"
              style={{
                backgroundColor: 'var(--tv-glass-subtle)',
                border: '1px solid var(--tv-glass-border)',
                color: 'var(--tv-text-sec)',
              }}
            >
              {t(locale, 'exchange.securityNote')}
            </div>

            {formError && (
              <div
                className="px-3 py-2 rounded-lg text-[12px]"
                style={{
                  backgroundColor: 'rgba(242, 54, 69, 0.12)',
                  border: '1px solid rgba(242, 54, 69, 0.45)',
                  color: 'var(--tv-down)',
                }}
              >
                {formError}
              </div>
            )}

            {testResult && (
              <div
                className="px-3.5 py-2.5 rounded-lg text-[12px] flex flex-col gap-0.5"
                style={{
                  backgroundColor: testResult.ok
                    ? 'rgba(8, 153, 129, 0.12)'
                    : 'rgba(242, 54, 69, 0.12)',
                  border: `1px solid ${
                    testResult.ok ? 'rgba(8, 153, 129, 0.45)' : 'rgba(242, 54, 69, 0.45)'
                  }`,
                  color: testResult.ok ? 'var(--tv-up)' : 'var(--tv-down)',
                }}
              >
                <div className="font-semibold flex items-center justify-between">
                  <span>
                    {testResult.ok
                      ? t(locale, 'exchange.testOk')
                      : t(locale, 'exchange.testFail')}
                  </span>
                  <span className="tabular-nums opacity-80">{testResult.latencyMs} ms</span>
                </div>
                <div className="text-[11.5px] opacity-90 break-words">
                  {testResult.message}
                  {testResult.ok && testResult.equityPreview !== undefined
                    ? ` · Equity: $${testResult.equityPreview.toLocaleString('en-US', {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}`
                    : ''}
                </div>
              </div>
            )}

            {/* Footer actions */}
            <div
              className="mt-auto pt-3 flex items-center justify-between gap-2"
              style={{ borderTop: '1px solid var(--tv-glass-border)' }}
            >
              <div className="flex items-center gap-2">
                {editingId && (
                  <button
                    type="button"
                    onClick={() => void handleDelete(editingId)}
                    className="tv-btn h-9 px-3 text-[12.5px] inline-flex items-center gap-1.5"
                    style={{
                      color: 'var(--tv-down)',
                      border: '1px solid rgba(242, 54, 69, 0.35)',
                    }}
                  >
                    <IconTrash size={14} />
                    <span>{t(locale, 'exchange.deleteBtn')}</span>
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  disabled={testing}
                  onClick={() => void handleTest()}
                  className="tv-btn h-9 px-4 text-[12.5px]"
                  style={{ border: '1px solid var(--tv-glass-border)' }}
                >
                  {testing ? t(locale, 'exchange.testing') : t(locale, 'exchange.testBtn')}
                </button>
                <button
                  type="button"
                  onClick={() => void handleSave()}
                  className="h-9 px-4 rounded-md border-0 font-semibold text-[13px] text-white cursor-pointer"
                  style={{ backgroundColor: 'var(--tv-accent)' }}
                >
                  {t(locale, 'exchange.saveBtn')}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
