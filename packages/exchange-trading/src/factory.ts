import type { ExchangeAccountProfile } from '@tradiya/shared';
import { BinanceBroker } from './adapters/BinanceBroker';
import { BitgetBroker } from './adapters/BitgetBroker';
import { BybitBroker } from './adapters/BybitBroker';
import { GateBroker } from './adapters/GateBroker';
import { OkxBroker } from './adapters/OkxBroker';
import type { BrokerClientOptions, IExchangeBroker } from './types';

export function createExchangeBroker(
  profile: ExchangeAccountProfile,
  options?: BrokerClientOptions,
): IExchangeBroker {
  switch (profile.exchange) {
    case 'binance':
      return new BinanceBroker(profile, options);
    case 'okx':
      return new OkxBroker(profile, options);
    case 'bybit':
      return new BybitBroker(profile, options);
    case 'bitget':
      return new BitgetBroker(profile, options);
    case 'gate':
      return new GateBroker(profile, options);
  }
}
