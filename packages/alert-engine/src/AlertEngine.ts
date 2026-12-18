import type {
  AlertCondition,
  AlertFrequency,
  AlertRule,
  AlertTriggerEvent,
  Bar,
  Interval,
} from '@tradiya/shared';

export interface CreateAlertRuleInput {
  id?: string;
  symbol: string;
  interval: Interval;
  condition: AlertCondition;
  targetValue: number;
  frequency: AlertFrequency;
  active?: boolean;
  note?: string;
  lastBarTimeTriggered?: number;
  triggerCount?: number;
  createdAt?: number;
}

export class AlertEngine {
  private rules: AlertRule[] = [];
  private history: AlertTriggerEvent[] = [];
  private nextIdSeq = 1;

  private generateId(): string {
    return `alert_${Date.now()}_${this.nextIdSeq++}`;
  }

  public getRules(): AlertRule[] {
    return this.rules.map((r) => ({ ...r }));
  }

  public setRules(rules: AlertRule[]): void {
    this.rules = rules.map((r) => ({ ...r }));
  }

  public addRule(input: CreateAlertRuleInput): AlertRule {
    const rule: AlertRule = {
      id: input.id ?? this.generateId(),
      symbol: input.symbol,
      interval: input.interval,
      condition: input.condition,
      targetValue: input.targetValue,
      frequency: input.frequency,
      active: input.active ?? true,
      note: input.note,
      lastBarTimeTriggered: input.lastBarTimeTriggered,
      triggerCount: input.triggerCount ?? 0,
      createdAt: input.createdAt ?? Date.now(),
    };
    this.rules.push(rule);
    return { ...rule };
  }

  public removeRule(id: string): boolean {
    const idx = this.rules.findIndex((r) => r.id === id);
    if (idx === -1) return false;
    this.rules.splice(idx, 1);
    return true;
  }

  public toggleRule(id: string, active?: boolean): AlertRule | undefined {
    const rule = this.rules.find((r) => r.id === id);
    if (!rule) return undefined;
    rule.active = active !== undefined ? active : !rule.active;
    return { ...rule };
  }

  public getTriggerHistory(): AlertTriggerEvent[] {
    return this.history.map((e) => ({ ...e }));
  }

  public clearHistory(): void {
    this.history = [];
  }

  private matchesCondition(
    rule: AlertRule,
    bar: Bar,
    prevBar?: Bar,
  ): boolean {
    const target = rule.targetValue;
    const prevClose = prevBar ? prevBar.close : bar.open;

    switch (rule.condition) {
      case 'price_above':
        return bar.close > target;
      case 'price_below':
        return bar.close < target;
      case 'crossing_up':
        return (
          prevClose <= target && (bar.high >= target || bar.close > target)
        );
      case 'crossing_down':
        return (
          prevClose >= target && (bar.low <= target || bar.close < target)
        );
      case 'percent_change': {
        if (bar.open === 0) return false;
        const pct = Math.abs((bar.close - bar.open) / bar.open) * 100;
        return pct >= target;
      }
      default:
        return false;
    }
  }

  public evaluateBar(
    symbol: string,
    interval: Interval,
    bar: Bar,
    prevBar?: Bar,
  ): AlertTriggerEvent[] {
    const emitted: AlertTriggerEvent[] = [];
    const now = Date.now();

    for (const rule of this.rules) {
      if (!rule.active) continue;
      if (rule.symbol !== symbol || rule.interval !== interval) continue;

      if (rule.frequency === 'once' && rule.triggerCount > 0) {
        rule.active = false;
        continue;
      }
      if (
        rule.frequency === 'once_per_bar' &&
        rule.lastBarTimeTriggered === bar.time
      ) {
        continue;
      }

      if (!this.matchesCondition(rule, bar, prevBar)) continue;

      rule.triggerCount += 1;
      rule.lastBarTimeTriggered = bar.time;
      if (rule.frequency === 'once') {
        rule.active = false;
      }

      const event: AlertTriggerEvent = {
        alertId: rule.id,
        symbol,
        interval,
        condition: rule.condition,
        targetValue: rule.targetValue,
        actualPrice: bar.close,
        barTime: bar.time,
        triggeredAt: now,
        note: rule.note,
      };
      this.history.push(event);
      emitted.push({ ...event });
    }

    return emitted;
  }
}
