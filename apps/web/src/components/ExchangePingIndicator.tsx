import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ALL_MARKET_EXCHANGES,
  getExchangeDisplayName,
  type ExchangePingResult,
  type MarketExchangeId,
} from '@tradiya/shared';
import { useAnimatedPresence } from '../hooks/useAnimatedPresence';
import { t } from '../i18n/translations';
import { hybridDatafeed, useWorkspaceStore } from '../stores/workspaceStore';
import { ExchangeIcon } from './ExchangeIcon';

const PING_REFRESH_INTERVAL_MS = 10_000;
const PING_HISTORY_LEN = 5;
const HOVER_STALE_MS = 5_000;
const HOVER_CLOSE_DELAY_MS = 140;

function getLatencyColor(res: ExchangePingResult | undefined): string {
  if (!res) return 'var(--tv-text-sec)';
  if (!res.ok || res.latencyMs === null) return 'var(--tv-down)';
  if (res.latencyMs < 150) return 'var(--tv-up)';
  if (res.latencyMs < 400) return '#F59E0B';
  return 'var(--tv-down)';
}

function formatTimeHHMMSS(epochMs: number): string {
  const d = new Date(epochMs);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function ExchangePingIndicator() {
  const dataSource = useWorkspaceStore((s) => s.dataSource);
  const proxyUrl = useWorkspaceStore((s) => s.appearance.proxyUrl);
  const locale = useWorkspaceStore((s) => s.appearance.locale);

  const [history, setHistory] = useState<
    Partial<Record<MarketExchangeId, ExchangePingResult[]>>
  >({});
  const [pinging, setPinging] = useState(false);
  const [hovered, setHovered] = useState(false);

  const lastCheckedRef = useRef(0);
  const inFlightRef = useRef(false);
  const closeTimerRef = useRef<number | null>(null);
  const mountedRef = useRef(true);

  const { mounted, exiting } = useAnimatedPresence(hovered, 130);

  const runPing = useCallback(async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setPinging(true);
    try {
      const next = await hybridDatafeed.pingExchanges();
      if (!mountedRef.current) return;
      setHistory((prev) => {
        const updated: Partial<Record<MarketExchangeId, ExchangePingResult[]>> = {
          ...prev,
        };
        for (const id of ALL_MARKET_EXCHANGES) {
          const prevList = prev[id] ?? [];
          updated[id] = [...prevList, next[id]].slice(-PING_HISTORY_LEN);
        }
        return updated;
      });
      lastCheckedRef.current = Date.now();
    } catch {
      // Ignore unexpected ping errors
    } finally {
      inFlightRef.current = false;
      if (mountedRef.current) {
        setPinging(false);
      }
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    setHistory({});
    lastCheckedRef.current = 0;
    void runPing();
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'hidden') {
        void runPing();
      }
    }, PING_REFRESH_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [runPing, proxyUrl]);

  const handleEnter = () => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    setHovered(true);
    if (Date.now() - lastCheckedRef.current > HOVER_STALE_MS) {
      void runPing();
    }
  };

  const handleLeave = () => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
    }
    closeTimerRef.current = window.setTimeout(() => {
      setHovered(false);
      closeTimerRef.current = null;
    }, HOVER_CLOSE_DELAY_MS);
  };

  const latestList = ALL_MARKET_EXCHANGES.map((id) => {
    const samples = history[id];
    return samples && samples.length > 0 ? samples[samples.length - 1] : undefined;
  }).filter((item): item is ExchangePingResult => Boolean(item));

  const onlineList = latestList.filter((item) => item.ok && item.latencyMs !== null);
  const hasAnyOnline = onlineList.length > 0;
  const minLatency = hasAnyOnline
    ? Math.min(...onlineList.map((item) => item.latencyMs ?? Infinity))
    : null;

  let dotColor = 'var(--tv-up)';
  let dotGlow = 'rgba(8, 153, 129, 0.45)';
  let statusText = t(locale, 'ping.statusChecking');
  let statusColor = 'var(--tv-text-sec)';

  if (dataSource === 'mock') {
    dotColor = 'var(--tv-accent)';
    dotGlow = 'rgba(41, 98, 255, 0.45)';
    statusText = t(locale, 'ping.statusMock');
    statusColor = 'var(--tv-accent)';
  } else if (latestList.length === 0) {
    dotColor = 'var(--tv-text-sec)';
    dotGlow = 'rgba(138, 147, 165, 0.35)';
    statusText = t(locale, 'ping.statusChecking');
    statusColor = 'var(--tv-text-sec)';
  } else if (!hasAnyOnline) {
    dotColor = 'var(--tv-down)';
    dotGlow = 'rgba(242, 54, 69, 0.45)';
    statusText = t(locale, 'ping.statusError');
    statusColor = 'var(--tv-down)';
  } else if (minLatency !== null && minLatency >= 350) {
    dotColor = '#F59E0B';
    dotGlow = 'rgba(245, 158, 11, 0.45)';
    statusText = t(locale, 'ping.statusOk');
    statusColor = '#F59E0B';
  } else {
    dotColor = 'var(--tv-up)';
    dotGlow = 'rgba(8, 153, 129, 0.45)';
    statusText = t(locale, 'ping.statusOk');
    statusColor = 'var(--tv-text)';
  }

  return (
    <div
      className="relative flex items-center"
      onMouseEnter={handleEnter}
      onMouseLeave={handleLeave}
    >
      <button
        type="button"
        aria-label={t(locale, 'ping.title')}
        onClick={() => void runPing()}
        className="h-7 px-2.5 gap-1.5 rounded-md flex items-center cursor-pointer border-0 bg-transparent hover:bg-[var(--tv-hover)] transition-colors shrink-0"
      >
        <span
          className="w-2 h-2 rounded-full transition-colors duration-200 shrink-0"
          style={{
            backgroundColor: dotColor,
            boxShadow: `0 0 0 3px ${dotGlow.replace('0.45', '0.16').replace('0.35', '0.12')}, 0 0 8px ${dotGlow}`,
          }}
        />
        <span
          className="text-[12px] font-medium whitespace-nowrap leading-none"
          style={{ color: statusColor }}
        >
          {statusText}
        </span>
      </button>

      {mounted && (
        <div
          className={`tv-popover ${
            exiting ? 'tv-animate-popover-out' : 'tv-animate-popover'
          } absolute top-[36px] right-0 w-[278px] p-2 z-50 flex flex-col gap-1`}
          role="tooltip"
        >
          <div className="flex flex-col gap-0.5">
            {ALL_MARKET_EXCHANGES.map((exId) => {
              const samples = history[exId] ?? [];
              const latest = samples.length > 0 ? samples[samples.length - 1] : undefined;
              const latestColor = getLatencyColor(latest);
              const labelText = !latest
                ? t(locale, 'ping.measuring')
                : latest.ok && latest.latencyMs !== null
                  ? `${latest.latencyMs} ms`
                  : t(locale, 'ping.offline');

              // Right-align measured samples so the 5th (rightmost) dot is always the newest test
              const padded: Array<ExchangePingResult | undefined> = new Array(
                Math.max(0, PING_HISTORY_LEN - samples.length),
              )
                .fill(undefined)
                .concat(samples);

              return (
                <div
                  key={exId}
                  className="h-7 px-1.5 rounded flex items-center justify-between gap-2 text-[12px]"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <ExchangeIcon exchange={exId} size={16} />
                    <span
                      className="font-medium truncate"
                      style={{ color: 'var(--tv-text)' }}
                    >
                      {getExchangeDisplayName(exId)}
                    </span>
                  </div>

                  <div className="flex items-center gap-2.5 shrink-0 tabular-nums">
                    <div className="flex items-center gap-1" aria-hidden="true">
                      {padded.map((sample, dotIdx) => {
                        const dotTitle = sample
                          ? sample.ok && sample.latencyMs !== null
                            ? `${sample.latencyMs} ms · ${formatTimeHHMMSS(sample.checkedAt)}`
                            : `${t(locale, 'ping.offline')} · ${formatTimeHHMMSS(sample.checkedAt)}`
                          : undefined;
                        return (
                          <span
                            key={dotIdx}
                            title={dotTitle}
                            className="w-[7px] h-[7px] rounded-full transition-colors duration-200"
                            style={{
                              backgroundColor: sample
                                ? getLatencyColor(sample)
                                : 'rgba(138, 147, 165, 0.22)',
                            }}
                          />
                        );
                      })}
                    </div>

                    <span
                      className="text-[11.5px] font-medium min-w-[46px] text-right"
                      style={{
                        color: !latest ? 'var(--tv-text-sec)' : latestColor,
                        fontFamily: 'var(--tv-font-mono)',
                      }}
                    >
                      {labelText}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          {dataSource === 'mock' && (
            <div
              className="mt-0.5 pt-1.5 px-1.5 text-[11px]"
              style={{
                borderTop: '1px solid var(--tv-glass-border)',
                color: 'var(--tv-accent)',
              }}
            >
              {t(locale, 'ping.mockHint')}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
