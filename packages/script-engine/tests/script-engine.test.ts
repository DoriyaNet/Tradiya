import { describe, expect, it } from 'vitest';
import type { Bar } from '@tradiya/shared';
import {
  SCRIPT_TEMPLATES,
  compileAndRunScript,
  createTaRuntime,
  evaluateProgram,
  parseTokens,
  runScriptInWorker,
  tokenize,
} from '../src/index';

function makeBars(closes: number[]): Bar[] {
  return closes.map((c, i) => ({
    time: 1_700_000_000 + i * 60,
    open: i === 0 ? c : closes[i - 1],
    high: c + 2,
    low: c - 2,
    close: c,
    volume: 100 + i * 10,
  }));
}

describe('script-engine: lexer & parser', () => {
  it('tokenizes numbers, strings, hex colors, operators, and accurate line/column', () => {
    const src = `// comment line\nx = 42.5\ncol = #2962FF\nmsg = 'ok'`;
    const { tokens, diagnostics } = tokenize(src);
    expect(diagnostics).toHaveLength(0);

    const nonNewline = tokens.filter((t) => t.type !== 'NEWLINE' && t.type !== 'EOF');
    expect(nonNewline[0]).toMatchObject({ type: 'IDENT', value: 'x', line: 2, column: 1 });
    expect(nonNewline[1]).toMatchObject({ type: 'ASSIGN', value: '=', line: 2, column: 3 });
    expect(nonNewline[2]).toMatchObject({ type: 'NUMBER', value: '42.5', line: 2, column: 5 });
    expect(nonNewline[5]).toMatchObject({ type: 'COLOR', value: '#2962FF', line: 3, column: 7 });
    expect(nonNewline[8]).toMatchObject({ type: 'STRING', value: 'ok', line: 4, column: 7 });
  });

  it('reports lexer diagnostics with exact line/column for invalid color or unterminated string', () => {
    const src = `a = #12\nb = "unterminated`;
    const { diagnostics } = tokenize(src);
    expect(diagnostics.length).toBeGreaterThanOrEqual(2);
    expect(diagnostics[0]).toMatchObject({ line: 1, column: 5, severity: 'error' });
    expect(diagnostics[1]).toMatchObject({ line: 2, column: 5, severity: 'error' });
  });

  it('parses tuple destructuring, multi-line calls, member access, and if/else blocks', () => {
    const src = [
      'indicator("Test", overlay=true)',
      '[m, s, h] = ta.macd(close, 12, 26, 9)',
      'var count = 0',
      'if close > open and not na(m)',
      '    count := count + 1',
      'else',
      '    count := count - 1',
      'plot(',
      '    m,',
      '    title="MACD"',
      ')',
    ].join('\n');

    const lex = tokenize(src);
    const parsed = parseTokens(lex.tokens, lex.diagnostics);
    expect(parsed.diagnostics).toHaveLength(0);
    expect(parsed.program.body).toHaveLength(5);
    expect(parsed.program.body[1]).toMatchObject({
      type: 'VarDecl',
      tupleNames: ['m', 's', 'h'],
    });
    expect(parsed.program.body[2]).toMatchObject({
      type: 'VarDecl',
      name: 'count',
      persistent: true,
    });
    expect(parsed.program.body[3].type).toBe('IfStmt');
  });

  it('produces parser diagnostics with exact line/column for syntax errors', () => {
    const src = `a = 1 + 2\nb = (3 + 4\nc = 5`;
    const res = compileAndRunScript(src, makeBars([10, 11, 12]));
    expect(res.ok).toBe(false);
    expect(res.diagnostics.length).toBeGreaterThan(0);
    expect(res.diagnostics[0].line).toBe(2);
    expect(res.diagnostics[0].severity).toBe('error');
  });
});

describe('script-engine: ta, math, color & evaluator', () => {
  it('computes ta.sma, ta.ema, ta.wma, and ta.crossover accurately', () => {
    const bars = makeBars([10, 11, 12, 13, 14, 15, 16]);
    const src = `
indicator("TA Check", overlay=true)
s = ta.sma(close, 3)
e = ta.ema(close, 3)
w = ta.wma(close, 3)
prevClose = close[1]
plot(s, title="SMA")
plot(e, title="EMA")
plot(w, title="WMA")
plot(prevClose, title="Prev")
`;
    const res = compileAndRunScript(src, bars);
    expect(res.ok).toBe(true);
    expect(res.title).toBe('TA Check');
    expect(res.overlay).toBe(true);

    const sma = res.plots[0].values;
    expect(sma[0]).toBeNull();
    expect(sma[1]).toBeNull();
    expect(sma[2]).toBeCloseTo(11, 6);
    expect(sma[6]).toBeCloseTo(15, 6);

    const ema = res.plots[1].values;
    expect(ema[2]).toBeCloseTo(11, 6); // seeded by SMA(3)
    expect(ema[3]).toBeCloseTo(0.5 * 13 + 0.5 * 11, 6); // alpha = 2/(3+1) = 0.5

    const wma = res.plots[2].values;
    // (10*1 + 11*2 + 12*3) / 6 = 68 / 6 = 11.333333
    expect(wma[2]).toBeCloseTo(68 / 6, 6);

    const prev = res.plots[3].values;
    expect(prev[0]).toBeNull();
    expect(prev[1]).toBe(10);
    expect(prev[6]).toBe(15);
  });

  it('computes ta.rsi and triggers ta.crossover / ta.crossunder with plotshape', () => {
    const bars = makeBars([
      10, 11, 12, 13, 14, 15, 16, 17, 16, 15, 14, 13, 12, 11, 12, 14, 16, 18, 20, 15, 10,
    ]);
    const src = `
indicator("Cross Test", overlay=false)
fast = ta.ema(close, 3)
slow = ta.ema(close, 6)
r = ta.rsi(close, 5)
up = ta.crossover(fast, slow)
dn = ta.crossunder(fast, slow)
plot(r, title="RSI")
hline(70, title="OB", color=color.red, linestyle=hline.style_dashed)
plotshape(up, title="Up", style=shape.triangleup, location=location.belowbar, color=color.green)
plotshape(dn, title="Dn", style=shape.triangledown, location=location.abovebar, color=color.red)
`;
    const res = compileAndRunScript(src, bars);
    expect(res.ok).toBe(true);
    expect(res.hlines).toHaveLength(1);
    expect(res.hlines[0]).toMatchObject({ price: 70, lineStyle: 'dashed', color: '#F23645' });

    const rsiVals = res.plots[0].values;
    expect(rsiVals[4]).toBeNull();
    expect(typeof rsiVals[5]).toBe('number');
    expect(rsiVals[5]!).toBeGreaterThan(0);
    expect(rsiVals[5]!).toBeLessThanOrEqual(100);

    // Expect at least one crossunder during downturn and one crossover during rebound
    expect(res.shapes[0].indices.length).toBeGreaterThan(0);
    expect(res.shapes[1].indices.length).toBeGreaterThan(0);
  });

  it('supports tuple destructuring with ta.macd and ta.bb plus fill and conditional plot colors', () => {
    const closes = Array.from({ length: 45 }, (_, i) => 100 + Math.sin(i / 3) * 10 + i * 0.4);
    const bars = makeBars(closes);
    const src = `
indicator("MACD & BB", overlay=false)
[m, s, h] = ta.macd(close, 5, 10, 4)
[mid, upper, lower] = ta.bb(close, 10, 2.0)
col = h >= 0 ? color.green : color.red
plot(h, title="Hist", color=col, style=plot.style_histogram)
p1 = plot(upper, title="Upper", color=color.blue)
p2 = plot(lower, title="Lower", color=color.blue)
fill(p1, p2, color=color.blue, transp=80)
`;
    const res = compileAndRunScript(src, bars);
    expect(res.ok).toBe(true);
    expect(res.plots).toHaveLength(3);
    expect(res.plots[0].style).toBe('histogram');
    expect(res.plots[0].colors).toBeDefined();
    expect(res.plots[0].values[30]).not.toBeNull();
    expect(res.fills).toHaveLength(1);
    expect(res.fills[0].opacity).toBeCloseTo(0.2, 4);
  });

  it('supports (expr)[offset], var persistence, math.*, color.new, nz, and input overrides', () => {
    const bars = makeBars([10, 12, 11, 15, 14]);
    const src = `
mult = input.int(2, "Multiplier")
var wins = 0
if close > open
    wins := wins + 1
rng = (high - low)[1]
val = nz(rng, 0) * mult + math.abs(-3)
bg = close > open ? color.new(#2962FF, 50) : na
plot(wins, title="Wins")
plot(val, title="Val")
bgcolor(bg)
`;
    const res = compileAndRunScript(src, bars, { inputOverrides: { mult: 3 } });
    expect(res.ok).toBe(true);
    expect(res.inputs).toHaveLength(1);
    expect(res.inputs[0]).toMatchObject({ id: 'mult', type: 'int', defaultValue: 2 });
    // wins should monotonically increase when close > open
    expect(res.plots[0].values).toEqual([0, 1, 1, 2, 2]);
    // bar 0: nz(null, 0) * 3 + 3 = 3; bar 1: rng=4 -> 4*3+3 = 15
    expect(res.plots[1].values[0]).toBe(3);
    expect(res.plots[1].values[1]).toBe(15);
    expect(res.bgcolors.length).toBe(2);
    expect(res.bgcolors[0].color).toBe('rgba(41,98,255,0.5)');
  });

  it('enforces the step/operation budget guard', () => {
    const bars = makeBars(Array.from({ length: 100 }, (_, i) => 100 + i));
    const res = compileAndRunScript(`x = close + 1\nplot(x)`, bars, { maxOps: 50 });
    expect(res.ok).toBe(false);
    expect(res.diagnostics[0].message).toContain('budget');
  });

  it('compiles and runs all 6 built-in SCRIPT_TEMPLATES cleanly', () => {
    const closes = Array.from({ length: 60 }, (_, i) => 100 + Math.sin(i / 4) * 15 + i * 0.3);
    const bars = makeBars(closes);
    expect(SCRIPT_TEMPLATES).toHaveLength(6);
    expect(SCRIPT_TEMPLATES.map((t) => t.id)).toEqual(
      expect.arrayContaining(['vwap-band', 'atr-channel']),
    );
    for (const tpl of SCRIPT_TEMPLATES) {
      const res = compileAndRunScript(tpl.source, bars);
      expect(res.ok).toBe(true);
      expect(res.overlay).toBe(tpl.overlay);
      expect(res.diagnostics.filter((d) => d.severity === 'error')).toHaveLength(0);
      expect(res.plots.length).toBeGreaterThan(0);
    }

    const vwapRes = compileAndRunScript(
      SCRIPT_TEMPLATES.find((t) => t.id === 'vwap-band')!.source,
      bars,
    );
    expect(vwapRes.ok).toBe(true);
    expect(vwapRes.overlay).toBe(true);
    expect(vwapRes.plots).toHaveLength(3);
    expect(vwapRes.fills).toHaveLength(1);

    const atrRes = compileAndRunScript(
      SCRIPT_TEMPLATES.find((t) => t.id === 'atr-channel')!.source,
      bars,
    );
    expect(atrRes.ok).toBe(true);
    expect(atrRes.overlay).toBe(true);
    expect(atrRes.plots).toHaveLength(3);
    expect(atrRes.fills).toHaveLength(1);
  });

  it('overrides input.int length via inputOverrides across evaluateProgram, compileAndRunScript, and runScriptInWorker', async () => {
    const bars = makeBars([10, 12, 14, 16, 18, 20, 22]);
    const src = `
indicator("Override SMA", overlay=true)
len = input.int(3, "SMA Length", minval=1, maxval=50)
plot(ta.sma(close, len), title="SMA")
`;

    const defaultRes = compileAndRunScript(src, bars);
    expect(defaultRes.ok).toBe(true);
    expect(defaultRes.inputs).toEqual([
      {
        id: 'len',
        title: 'SMA Length',
        type: 'int',
        defaultValue: 3,
        min: 1,
        max: 50,
        step: undefined,
      },
    ]);
    // At index 4: SMA(3) of [14, 16, 18] = 16
    expect(defaultRes.plots[0].values[4]).toBeCloseTo(16, 6);

    // Override via direct parameter on compileAndRunScript
    const overrideRes = compileAndRunScript(src, bars, {}, { len: 5 });
    expect(overrideRes.ok).toBe(true);
    expect(overrideRes.inputs[0].defaultValue).toBe(3);
    // Warmup extends to 5 bars, so index 3 is null and index 4 is SMA(5) of [10, 12, 14, 16, 18] = 14
    expect(overrideRes.plots[0].values[3]).toBeNull();
    expect(overrideRes.plots[0].values[4]).toBeCloseTo(14, 6);
    expect(overrideRes.plots[0].values[4]).not.toBeCloseTo(defaultRes.plots[0].values[4]!, 6);

    // Override via direct parameter on evaluateProgram
    const lex = tokenize(src);
    const parsed = parseTokens(lex.tokens, lex.diagnostics);
    const evalRes = evaluateProgram(
      parsed.program,
      bars,
      createTaRuntime(),
      parsed.diagnostics,
      {},
      { len: 5 },
    );
    expect(evalRes.ok).toBe(true);
    expect(evalRes.plots[0].values[4]).toBeCloseTo(14, 6);

    // Override via direct parameter on runScriptInWorker
    const workerRes = await runScriptInWorker(src, bars, {}, { len: 5 });
    expect(workerRes.ok).toBe(true);
    expect(workerRes.plots[0].values[4]).toBeCloseTo(14, 6);

    // Deterministic ID when input.int is inline (not assigned to a variable)
    const inlineSrc = `plot(ta.sma(close, input.int(3, "Inline Length")), title="Inline SMA")`;
    const inlineDefault = compileAndRunScript(inlineSrc, bars);
    expect(inlineDefault.inputs).toHaveLength(1);
    expect(inlineDefault.inputs[0].id).toBe('inline_length');
    expect(inlineDefault.plots[0].values[4]).toBeCloseTo(16, 6);

    const inlineOverride = compileAndRunScript(inlineSrc, bars, {}, { inline_length: 5 });
    expect(inlineOverride.inputs).toHaveLength(1);
    expect(inlineOverride.inputs[0].defaultValue).toBe(3);
    expect(inlineOverride.plots[0].values[4]).toBeCloseTo(14, 6);
  });

  it('executes cleanly via runScriptInWorker fallback in Node/Vitest', async () => {
    const bars = makeBars([10, 11, 12, 13, 14]);
    const res = await runScriptInWorker(`plot(ta.sma(close, 3), title="SMA")`, bars);
    expect(res.ok).toBe(true);
    expect(res.plots[0].values[4]).toBeCloseTo(13, 6);
  });

  it('computes ta.atr, ta.highest, ta.lowest, ta.stdev, ta.change, ta.barssince, and math.*', () => {
    const bars = makeBars([10, 12, 15, 11, 14, 18]);
    const src = `
a = ta.atr(3)
h = ta.highest(close, 3)
l = ta.lowest(close, 3)
sd = ta.stdev(close, 3)
chg = ta.change(close, 2)
bs = ta.barssince(close >= 15)
mVal = math.round(math.sqrt(math.pow(3, 2) + math.pow(4, 2)) + math.avg(2, 4), 2)
plot(a, title="ATR")
plot(h, title="High")
plot(l, title="Low")
plot(sd, title="SD")
plot(chg, title="Chg")
plot(bs, title="BarsSince")
plot(mVal, title="Math")
`;
    const res = compileAndRunScript(src, bars);
    expect(res.ok).toBe(true);
    expect(res.plots[0].values[2]).not.toBeNull(); // ATR(3)
    expect(res.plots[1].values[3]).toBe(15); // highest of [12, 15, 11]
    expect(res.plots[2].values[3]).toBe(11); // lowest of [12, 15, 11]
    expect(res.plots[3].values[2]).toBeGreaterThan(0); // stdev
    expect(res.plots[4].values[2]).toBe(5); // 15 - 10
    expect(res.plots[5].values).toEqual([null, null, 0, 1, 2, 0]);
    expect(res.plots[6].values[0]).toBe(8); // sqrt(9+16)=5 + avg(2,4)=3 => 8
  });

  it('terminates hung Web Worker on timeout in runScriptInWorker', async () => {
    let terminated = false;
    class MockWorker {
      onmessage: ((e: MessageEvent) => void) | null = null;
      onerror: (() => void) | null = null;
      postMessage(): void {
        // intentionally never respond to trigger timeout
      }
      terminate(): void {
        terminated = true;
      }
    }
    const origWorker = globalThis.Worker;
    const origBlob = globalThis.Blob;
    const origCreateObjectURL = globalThis.URL.createObjectURL;
    const origRevokeObjectURL = globalThis.URL.revokeObjectURL;

    (globalThis as unknown as { Worker: unknown }).Worker = MockWorker;
    (globalThis as unknown as { Blob: unknown }).Blob = class MockBlob {};
    globalThis.URL.createObjectURL = () => 'blob:mock-script';
    globalThis.URL.revokeObjectURL = () => {};

    try {
      const res = await runScriptInWorker(`plot(close)`, makeBars([10, 11]), {
        timeoutMs: 30,
      });
      expect(terminated).toBe(true);
      expect(res.ok).toBe(false);
      expect(res.diagnostics[0].message).toContain('timed out');
    } finally {
      (globalThis as unknown as { Worker: unknown }).Worker = origWorker;
      (globalThis as unknown as { Blob: unknown }).Blob = origBlob;
      globalThis.URL.createObjectURL = origCreateObjectURL;
      globalThis.URL.revokeObjectURL = origRevokeObjectURL;
    }
  });
});
