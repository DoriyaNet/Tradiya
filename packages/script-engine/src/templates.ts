export interface ScriptTemplate {
  id: string;
  name: string;
  description: string;
  overlay: boolean;
  source: string;
}

export const SCRIPT_TEMPLATES: ScriptTemplate[] = [
  {
    id: 'dual-ema-cross',
    name: 'Dual EMA Cross with Signals',
    description: 'Fast and slow exponential moving averages with crossover buy/sell signals.',
    overlay: true,
    source: `indicator("Dual EMA Cross", overlay=true)
fastLen = input.int(9, "Fast EMA", minval=1, maxval=200)
slowLen = input.int(21, "Slow EMA", minval=1, maxval=500)

fastEma = ta.ema(close, fastLen)
slowEma = ta.ema(close, slowLen)

bullCross = ta.crossover(fastEma, slowEma)
bearCross = ta.crossunder(fastEma, slowEma)

plot(fastEma, title="Fast EMA", color=#2962FF, linewidth=2)
plot(slowEma, title="Slow EMA", color=#FF9800, linewidth=2)
plotshape(bullCross, title="Buy Signal", style=shape.triangleup, location=location.belowbar, color=color.green, text="BUY")
plotshape(bearCross, title="Sell Signal", style=shape.triangledown, location=location.abovebar, color=color.red, text="SELL")`,
  },
  {
    id: 'rsi-ob-os',
    name: 'RSI Overbought / Oversold',
    description: 'Wilder RSI oscillator with 70/30 threshold lines and zone background highlights.',
    overlay: false,
    source: `indicator("RSI Overbought/Oversold", overlay=false)
rsiLen = input.int(14, "RSI Length", minval=2, maxval=100)
obLevel = input.int(70, "Overbought", minval=50, maxval=95)
osLevel = input.int(30, "Oversold", minval=5, maxval=50)

rsiVal = ta.rsi(close, rsiLen)

plot(rsiVal, title="RSI", color=#2962FF, linewidth=2)
hline(obLevel, title="Overbought", color=color.red, linestyle=hline.style_dashed)
hline(50, title="Midline", color=color.gray, linestyle=hline.style_dotted)
hline(osLevel, title="Oversold", color=color.green, linestyle=hline.style_dashed)

bgCol = rsiVal >= obLevel ? color.new(color.red, 85) : (rsiVal <= osLevel ? color.new(color.green, 85) : na)
bgcolor(bgCol)`,
  },
  {
    id: 'bollinger-squeeze',
    name: 'Bollinger Squeeze',
    description: 'Bollinger Bands with shaded channel and squeeze highlight when bandwidth contracts.',
    overlay: true,
    source: `indicator("Bollinger Squeeze", overlay=true)
bbLen = input.int(20, "Length", minval=5, maxval=200)
bbMult = input.float(2.0, "Multiplier", minval=0.5, maxval=5.0, step=0.1)

[basis, upper, lower] = ta.bb(close, bbLen, bbMult)
bandWidth = basis != 0 and not na(basis) ? (upper - lower) / basis : na
avgWidth = ta.sma(bandWidth, bbLen)
isSqueeze = not na(bandWidth) and not na(avgWidth) and bandWidth < avgWidth * 0.85

plot(basis, title="Basis", color=color.orange, linewidth=1)
pUpper = plot(upper, title="Upper Band", color=color.blue, linewidth=1)
pLower = plot(lower, title="Lower Band", color=color.blue, linewidth=1)
fill(pUpper, pLower, color=color.blue, transp=88)
bgcolor(isSqueeze ? color.new(color.orange, 88) : na)`,
  },
  {
    id: 'macd-momentum',
    name: 'MACD Momentum Histogram',
    description: 'MACD line, signal line, and dynamic green/red momentum histogram.',
    overlay: false,
    source: `indicator("MACD Momentum", overlay=false)
fastLen = input.int(12, "Fast Length", minval=1, maxval=100)
slowLen = input.int(26, "Slow Length", minval=1, maxval=200)
sigLen = input.int(9, "Signal Length", minval=1, maxval=100)

[macdLine, signalLine, hist] = ta.macd(close, fastLen, slowLen, sigLen)

histColor = hist >= 0 ? color.green : color.red
plot(hist, title="Histogram", color=histColor, linewidth=2, style=plot.style_histogram)
plot(macdLine, title="MACD", color=color.blue, linewidth=2)
plot(signalLine, title="Signal", color=color.orange, linewidth=2)
hline(0, title="Zero", color=color.gray, linestyle=hline.style_dashed)`,
  },
  {
    id: 'vwap-band',
    name: 'VWAP + 2% Deviation Bands',
    description: 'Volume-weighted rolling mean with configurable percentage upper and lower bands.',
    overlay: true,
    source: `indicator("VWAP + 2% Bands", overlay=true)
vwapLen = input.int(20, "VWAP Length", minval=2, maxval=200)
bandPct = input.float(2.0, "Deviation %", minval=0.2, maxval=10.0, step=0.2)

pv = hlc3 * volume
pvMean = ta.sma(pv, vwapLen)
volMean = ta.sma(volume, vwapLen)
vwapLine = not na(pvMean) and not na(volMean) and volMean > 0 ? pvMean / volMean : na
upperBand = vwapLine * (1 + bandPct / 100)
lowerBand = vwapLine * (1 - bandPct / 100)

plot(vwapLine, title="VWAP", color=#FF9800, linewidth=2)
pUpper = plot(upperBand, title="Upper Band", color=#2962FF, linewidth=1)
pLower = plot(lowerBand, title="Lower Band", color=#2962FF, linewidth=1)
fill(pUpper, pLower, color=#2962FF, transp=90)`,
  },
  {
    id: 'atr-channel',
    name: 'ATR Volatility Channel',
    description: 'EMA centerline with ATR-scaled upper/lower volatility bands and breakout markers.',
    overlay: true,
    source: `indicator("ATR Volatility Channel", overlay=true)
emaLen = input.int(20, "EMA Length", minval=2, maxval=200)
atrLen = input.int(14, "ATR Length", minval=2, maxval=100)
atrMult = input.float(2.0, "ATR Multiplier", minval=0.5, maxval=6.0, step=0.1)

basis = ta.ema(close, emaLen)
atrVal = ta.atr(atrLen)
upperChan = not na(basis) and not na(atrVal) ? basis + atrVal * atrMult : na
lowerChan = not na(basis) and not na(atrVal) ? basis - atrVal * atrMult : na

breakUp = ta.crossover(close, upperChan)
breakDn = ta.crossunder(close, lowerChan)

plot(basis, title="EMA Basis", color=#FF9800, linewidth=2)
pUpper = plot(upperChan, title="Upper ATR", color=#089981, linewidth=1)
pLower = plot(lowerChan, title="Lower ATR", color=#F23645, linewidth=1)
fill(pUpper, pLower, color=#2962FF, transp=90)
plotshape(breakUp, title="Breakout Up", style=shape.triangleup, location=location.belowbar, color=color.green, text="BO")
plotshape(breakDn, title="Breakout Down", style=shape.triangledown, location=location.abovebar, color=color.red, text="BD")`,
  },
];
