import { describe, expect, it, vi } from 'vitest';
import type { ExchangeAccountProfile } from '@tradiya/shared';
import {
  createExchangeBroker,
  decryptVaultPayload,
  encryptVaultPayload,
  generateVaultKeyBytes,
  hmacSha256Base64,
  hmacSha256Hex,
  hmacSha512Hex,
  maskApiKey,
  normalizeExchangeSymbol,
  sha512Hex,
  splitSymbolParts,
} from '../src';

function makeProfile(
  exchange: ExchangeAccountProfile['exchange'],
  overrides?: Partial<ExchangeAccountProfile>,
): ExchangeAccountProfile {
  return {
    id: `acc_${exchange}`,
    exchange,
    label: exchange.toUpperCase(),
    marketType: 'futures',
    testnet: true,
    apiKeyMasked: 'test••••1234',
    credentials: {
      apiKey: 'test-api-key-1234',
      apiSecret: 'test-api-secret-5678',
      passphrase: 'test-passphrase',
    },
    createdAt: 1700000000000,
    ...overrides,
  };
}

function mockJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('crypto & helpers', () => {
  it('masks api keys cleanly', () => {
    expect(maskApiKey('abcdefghijklmnop')).toBe('abcd••••mnop');
    expect(maskApiKey('123456')).toBe('12••56');
    expect(maskApiKey('1234')).toBe('••••');
    expect(maskApiKey('')).toBe('');
  });

  it('splits and normalizes exchange symbols', () => {
    expect(splitSymbolParts('BTCUSDT')).toEqual({ base: 'BTC', quote: 'USDT' });
    expect(splitSymbolParts('BTC-USDT-SWAP')).toEqual({ base: 'BTC', quote: 'USDT' });
    expect(splitSymbolParts('ETH_USDT')).toEqual({ base: 'ETH', quote: 'USDT' });
    expect(splitSymbolParts('XAUUSDT')).toEqual({ base: 'XAU', quote: 'USDT' });
    expect(splitSymbolParts('ETHBTC')).toEqual({ base: 'ETH', quote: 'BTC' });
    expect(normalizeExchangeSymbol('BTC-USDT-SWAP')).toBe('BTCUSDT');
    expect(normalizeExchangeSymbol('SOL_USDT')).toBe('SOLUSDT');
  });

  it('round-trips AES-256-GCM vault payload and rejects tampered ciphertext', async () => {
    const key = generateVaultKeyBytes();
    const secretJson = JSON.stringify([makeProfile('binance'), makeProfile('okx')]);
    const encrypted = await encryptVaultPayload(secretJson, key);
    expect(encrypted.startsWith('v1:')).toBe(true);
    expect(encrypted).not.toContain('test-api-secret-5678');

    const decrypted = await decryptVaultPayload(encrypted, key);
    expect(decrypted).toBe(secretJson);

    const wrongKey = generateVaultKeyBytes();
    await expect(decryptVaultPayload(encrypted, wrongKey)).rejects.toThrow();

    const parts = encrypted.split(':');
    const tamperedCipher =
      parts[2][0] === 'A' ? `B${parts[2].slice(1)}` : `A${parts[2].slice(1)}`;
    await expect(
      decryptVaultPayload(`${parts[0]}:${parts[1]}:${tamperedCipher}`, key),
    ).rejects.toThrow();
  });
});

describe('exchange adapters signing & operations', () => {
  it('BinanceBroker signs HMAC-SHA256 query and handles snapshot/order/error', async () => {
    const nowMs = 1700000001234;
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const fetchFn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, init });
      if (url.includes('/fapi/v2/account')) {
        return mockJsonResponse({
          canTrade: true,
          totalMarginBalance: '12500.5',
          availableBalance: '10000',
          totalUnrealizedProfit: '250.5',
          assets: [
            {
              asset: 'USDT',
              walletBalance: '12250',
              availableBalance: '10000',
              unrealizedProfit: '250.5',
            },
          ],
        });
      }
      if (url.includes('/fapi/v2/positionRisk')) {
        return mockJsonResponse([
          {
            symbol: 'BTCUSDT',
            positionAmt: '0.25',
            entryPrice: '60000',
            markPrice: '61002',
            unRealizedProfit: '250.5',
            liquidationPrice: '48000',
            leverage: '5',
            marginType: 'cross',
          },
        ]);
      }
      if (url.includes('/fapi/v1/openOrders')) {
        return mockJsonResponse([]);
      }
      if (url.includes('/fapi/v1/userTrades')) {
        return mockJsonResponse([]);
      }
      if (url.includes('/fapi/v1/order') && init?.method === 'POST') {
        return mockJsonResponse({
          orderId: 9001,
          symbol: 'BTCUSDT',
          side: 'BUY',
          type: 'LIMIT',
          origQty: '0.1',
          executedQty: '0',
          price: '59000',
          status: 'NEW',
        });
      }
      if (url.includes('/fapi/v1/marginType')) {
        return mockJsonResponse({ code: -4046, msg: 'No need to change margin type.' }, 400);
      }
      if (url.includes('/fapi/v1/leverage')) {
        return mockJsonResponse({ leverage: 10 });
      }
      return mockJsonResponse({ msg: 'Unexpected' }, 404);
    }) as unknown as typeof fetch;

    const broker = createExchangeBroker(makeProfile('binance'), {
      fetchFn,
      now: () => nowMs,
    });

    const testRes = await broker.testConnection();
    expect(testRes.ok).toBe(true);
    expect(testRes.equityPreview).toBe(12500.5);

    const expectedSig = await hmacSha256Hex(
      'test-api-secret-5678',
      `recvWindow=5000&timestamp=${nowMs}`,
    );
    expect(calls[0].url).toContain(`signature=${expectedSig}`);
    expect((calls[0].init?.headers as Record<string, string>)['X-MBX-APIKEY']).toBe(
      'test-api-key-1234',
    );

    const snap = await broker.fetchSnapshot('futures');
    expect(snap.positions).toHaveLength(1);
    expect(snap.positions[0].symbol).toBe('BTCUSDT');
    expect(snap.positions[0].side).toBe('long');

    const placed = await broker.placeOrder({
      symbol: 'BTCUSDT',
      marketType: 'futures',
      side: 'buy',
      type: 'limit',
      quantity: 0.1,
      price: 59000,
    });
    expect(placed.id).toBe('9001');

    // -4046 marginType error should be ignored silently
    await expect(
      broker.setLeverage({ symbol: 'BTCUSDT', leverage: 10, marginMode: 'cross' }),
    ).resolves.toBeUndefined();
  });

  it('OkxBroker signs base64 prehash and sends simulated-trading header', async () => {
    const nowMs = 1700000002000;
    const iso = new Date(nowMs).toISOString();
    let capturedHeaders: Record<string, string> = {};
    let capturedBody = '';

    const fetchFn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      capturedHeaders = (init?.headers ?? {}) as Record<string, string>;
      capturedBody = typeof init?.body === 'string' ? init.body : '';
      if (url.includes('/api/v5/account/balance')) {
        return mockJsonResponse({
          code: '0',
          data: [{ totalEq: '5432.1', availEq: '5000', upl: '10', details: [] }],
        });
      }
      if (url.includes('/api/v5/trade/order')) {
        return mockJsonResponse({
          code: '0',
          data: [{ ordId: 'okx-101', sCode: '0' }],
        });
      }
      return mockJsonResponse({ code: '50000', msg: 'boom' }, 400);
    }) as unknown as typeof fetch;

    const broker = createExchangeBroker(makeProfile('okx'), {
      fetchFn,
      now: () => nowMs,
    });

    const testRes = await broker.testConnection();
    expect(testRes.ok).toBe(true);
    expect(testRes.equityPreview).toBe(5432.1);

    const expectedSign = await hmacSha256Base64(
      'test-api-secret-5678',
      `${iso}GET/api/v5/account/balance`,
    );
    expect(capturedHeaders['OK-ACCESS-SIGN']).toBe(expectedSign);
    expect(capturedHeaders['OK-ACCESS-PASSPHRASE']).toBe('test-passphrase');
    expect(capturedHeaders['x-simulated-trading']).toBe('1');

    const ord = await broker.placeOrder({
      symbol: 'BTCUSDT',
      marketType: 'futures',
      side: 'buy',
      type: 'market',
      quantity: 1,
    });
    expect(ord.id).toBe('okx-101');
    expect(ord.exchangeSymbol).toBe('BTC-USDT-SWAP');
  });

  it('BybitBroker signs V5 payload and ignores 110043 leverage error', async () => {
    const nowMs = 1700000003000;
    let capturedHeaders: Record<string, string> = {};
    let capturedBody = '';

    const fetchFn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      capturedHeaders = (init?.headers ?? {}) as Record<string, string>;
      capturedBody = typeof init?.body === 'string' ? init.body : '';
      if (url.includes('/v5/account/wallet-balance')) {
        return mockJsonResponse({
          retCode: 0,
          retMsg: 'OK',
          result: { list: [{ totalEquity: '8888.8' }] },
        });
      }
      if (url.includes('/v5/position/set-leverage')) {
        return mockJsonResponse({
          retCode: 110043,
          retMsg: 'leverage not modified',
          result: {},
        });
      }
      if (url.includes('/v5/position/trading-stop')) {
        return mockJsonResponse({
          retCode: 0,
          retMsg: 'OK',
          result: {},
        });
      }
      if (url.includes('/v5/order/create')) {
        return mockJsonResponse({
          retCode: 0,
          retMsg: 'OK',
          result: { orderId: 'bybit-close-1' },
        });
      }
      if (url.includes('/v5/position/list')) {
        return mockJsonResponse({
          retCode: 0,
          retMsg: 'OK',
          result: {
            list: [
              {
                symbol: 'BTCUSDT',
                side: 'Sell',
                size: '0.1',
                avgPrice: '46755',
                markPrice: '46500',
                liqPrice: '48270',
                leverage: '150',
                tradeMode: 0,
                positionValue: '4650',
                positionIM: '35.27',
                positionMM: '18.83',
                unrealisedPnl: '25.5',
                curRealisedPnl: '-0.48',
              },
            ],
          },
        });
      }
      if (url.includes('/v5/position/closed-pnl')) {
        return mockJsonResponse({
          retCode: 0,
          retMsg: 'OK',
          result: {
            list: [
              {
                orderId: 'bybit-hist-1',
                symbol: 'CLUSDT',
                side: 'Buy',
                closedSize: '10',
                avgEntryPrice: '102.765',
                avgExitPrice: '100.324',
                closedPnl: '24.41',
                leverage: '100',
                openFee: '0.5',
                closeFee: '0.5',
                createdTime: '1700000000000',
                updatedTime: '1700000002000',
              },
            ],
          },
        });
      }
      if (url.includes('/v5/order/realtime') || url.includes('/v5/execution/list')) {
        return mockJsonResponse({ retCode: 0, retMsg: 'OK', result: { list: [] } });
      }
      return mockJsonResponse({ retCode: 10001, retMsg: 'bad param', result: {} }, 400);
    }) as unknown as typeof fetch;

    const broker = createExchangeBroker(makeProfile('bybit'), {
      fetchFn,
      now: () => nowMs,
    });

    const testRes = await broker.testConnection();
    expect(testRes.ok).toBe(true);
    expect(testRes.equityPreview).toBe(8888.8);

    const expectedSign = await hmacSha256Hex(
      'test-api-secret-5678',
      `${nowMs}test-api-key-12345000accountType=UNIFIED`,
    );
    expect(capturedHeaders['X-BAPI-SIGN']).toBe(expectedSign);
    await expect(
      broker.setLeverage({ symbol: 'ETHUSDT', leverage: 5 }),
    ).resolves.toBeUndefined();

    await expect(
      broker.setLeverage({ symbol: 'BTCUSDT', leverage: 150 }),
    ).resolves.toBeUndefined();
    expect(JSON.parse(capturedBody)).toMatchObject({
      category: 'linear',
      symbol: 'BTCUSDT',
      buyLeverage: '150',
      sellLeverage: '150',
    });

    const snap = await broker.fetchSnapshot('futures');
    expect(snap.positions).toHaveLength(1);
    expect(snap.positions[0]).toMatchObject({
      symbol: 'BTCUSDT',
      side: 'short',
      positionValue: 4650,
      initialMargin: 35.27,
      maintenanceMargin: 18.83,
      realizedPnl: -0.48,
      leverage: 150,
    });
    expect(snap.closedPositions).toHaveLength(1);
    expect(snap.closedPositions?.[0]).toMatchObject({
      id: 'bybit-hist-1',
      symbol: 'CLUSDT',
      side: 'short',
      quantity: 10,
      entryPrice: 102.765,
      closePrice: 100.324,
      realizedPnl: 24.41,
      leverage: 100,
    });
    expect(snap.closedPositions?.[0].roiPercent).toBeCloseTo(237.53, 1);

    await expect(
      broker.setPositionTpSl({
        position: snap.positions[0],
        takeProfit: 44000,
        stopLoss: 47400,
      }),
    ).resolves.toBeUndefined();
    expect(JSON.parse(capturedBody)).toMatchObject({
      category: 'linear',
      symbol: 'BTCUSDT',
      takeProfit: '44000',
      stopLoss: '47400',
    });

    const closeOrd = await broker.closePosition({
      position: snap.positions[0],
      type: 'limit',
      price: 46000,
      quantity: 0.05,
    });
    expect(closeOrd.id).toBe('bybit-close-1');
    expect(JSON.parse(capturedBody)).toMatchObject({
      side: 'Buy',
      orderType: 'Limit',
      price: '46000',
      qty: '0.05',
      reduceOnly: true,
    });
  });

  it('BitgetBroker signs v2 base64 header and parses error responses', async () => {
    const nowMs = 1700000004000;
    let capturedHeaders: Record<string, string> = {};
    let capturedBody = '';

    const fetchFn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      capturedHeaders = (init?.headers ?? {}) as Record<string, string>;
      capturedBody = typeof init?.body === 'string' ? init.body : '';
      if (url.includes('/api/v2/mix/account/accounts')) {
        return mockJsonResponse({
          code: '00000',
          msg: 'success',
          data: [{ marginCoin: 'USDT', accountEquity: '3200.5' }],
        });
      }
      return mockJsonResponse({ code: '40009', msg: 'Invalid sign' }, 401);
    }) as unknown as typeof fetch;

    const broker = createExchangeBroker(makeProfile('bitget'), {
      fetchFn,
      now: () => nowMs,
    });

    const testRes = await broker.testConnection();
    expect(testRes.ok).toBe(true);
    expect(testRes.equityPreview).toBe(3200.5);

    const expectedSign = await hmacSha256Base64(
      'test-api-secret-5678',
      `${nowMs}GET/api/v2/mix/account/accounts?productType=USDT-FUTURES`,
    );
    expect(capturedHeaders['ACCESS-SIGN']).toBe(expectedSign);
    expect(capturedHeaders.paptrading).toBe('1');
  });

  it('GateBroker signs API v4 SHA-512 / HMAC-SHA512 request', async () => {
    const nowMs = 1700000005000;
    const tsSec = String(Math.floor(nowMs / 1000));
    let capturedHeaders: Record<string, string> = {};
    let capturedBody = '';

    const fetchFn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      capturedHeaders = (init?.headers ?? {}) as Record<string, string>;
      capturedBody = typeof init?.body === 'string' ? init.body : '';
      if (url.includes('/api/v4/futures/usdt/accounts')) {
        return mockJsonResponse({
          total: '1500',
          available: '1200',
          unrealised_pnl: '45',
        });
      }
      return mockJsonResponse({ label: 'INVALID_KEY', message: 'Invalid key' }, 401);
    }) as unknown as typeof fetch;

    const broker = createExchangeBroker(makeProfile('gate'), {
      fetchFn,
      now: () => nowMs,
    });

    const testRes = await broker.testConnection();
    expect(testRes.ok).toBe(true);
    expect(testRes.equityPreview).toBe(1545);

    const emptyHash = await sha512Hex('');
    const expectedSign = await hmacSha512Hex(
      'test-api-secret-5678',
      `GET\n/api/v4/futures/usdt/accounts\n\n${emptyHash}\n${tsSec}`,
    );
    expect(capturedHeaders.SIGN).toBe(expectedSign);
    expect(capturedHeaders.Timestamp).toBe(tsSec);
    expect(capturedHeaders.KEY).toBe('test-api-key-1234');
  });
});
