import type {
  Bar,
  BgColorPoint,
  PlotFill,
  PlotHLine,
  PlotSeries,
  PlotShape,
  ScriptDiagnostic,
  ScriptExecutionResult,
  ScriptInputDef,
} from '@tradiya/shared';
import type { CallArg, Expr, Program, Statement } from './ast';
import type { TaRuntime } from './ta';

export interface EvaluateOptions {
  maxOps?: number;
  inputOverrides?: Record<string, number | boolean | string>;
}

export function evaluateProgram(
  program: Program,
  bars: Bar[],
  ta: TaRuntime,
  initialDiagnostics: ScriptDiagnostic[] = [],
  options: EvaluateOptions = {},
  inputOverrides?: Record<string, number | boolean | string>,
): ScriptExecutionResult {
  const startMs = Date.now();
  const maxOps = options?.maxOps ?? 500_000;
  const mergedInputOverrides: Record<string, number | boolean | string> = {
    ...(options?.inputOverrides ?? {}),
    ...(inputOverrides ?? {}),
  };
  const diagnostics: ScriptDiagnostic[] = [...initialDiagnostics];

  const hasInitialErrors = diagnostics.some((d) => d.severity === 'error');
  if (hasInitialErrors) {
    return {
      ok: false,
      title: 'Untitled Script',
      overlay: false,
      inputs: [],
      plots: [],
      hlines: [],
      shapes: [],
      fills: [],
      bgcolors: [],
      diagnostics,
      executionMs: Date.now() - startMs,
    };
  }

  let title = 'Untitled Script';
  let overlay = false;
  const inputs: ScriptInputDef[] = [];
  const inputRegistered = new Set<string>();
  const inputCallIds = new WeakMap<object, string>();

  const plots: PlotSeries[] = [];
  const plotMap = new Map<object, { plot: PlotSeries; perBarColors: (string | null)[] }>();

  const hlines: PlotHLine[] = [];
  const hlineRegistered = new Set<object>();

  const shapes: PlotShape[] = [];
  const shapeMap = new Map<object, PlotShape>();

  const fills: PlotFill[] = [];
  const fillRegistered = new Set<object>();

  const bgcolors: BgColorPoint[] = [];

  // Variable state across bars: varSeries[name][barIndex] = value
  const varSeries = new Map<string, unknown[]>();
  const varCurrent = new Map<string, unknown>();
  const declaredVars = new Set<string>();
  const persistentVars = new Set<string>();

  // Arbitrary expression series cache for `(expr)[offset]`
  const exprSeries = new WeakMap<object, unknown[]>();

  // Call-site IDs for stateful ta.* calls
  const nodeIds = new WeakMap<object, string>();
  let nextNodeId = 1;
  function getNodeKey(node: object): string {
    let key = nodeIds.get(node);
    if (!key) {
      key = `n_${nextNodeId++}`;
      nodeIds.set(node, key);
    }
    return key;
  }

  let ops = 0;
  function tickOp(): void {
    ops++;
    if (ops > maxOps) {
      throw new Error(`Script exceeded maximum operation budget (${maxOps} ops)`);
    }
  }

  function addDiagnostic(
    line: number,
    column: number,
    message: string,
    severity: 'error' | 'warning' = 'error',
  ): void {
    // Avoid spamming duplicate diagnostics on every bar for the same line/col/message
    const exists = diagnostics.some(
      (d) =>
        d.line === line &&
        d.column === column &&
        d.message === message &&
        d.severity === severity,
    );
    if (!exists) {
      diagnostics.push({ line, column, severity, message });
    }
  }

  function getBuiltinSeriesValue(name: string, barIdx: number): number | null {
    if (barIdx < 0 || barIdx >= bars.length) return null;
    const b = bars[barIdx];
    switch (name) {
      case 'open':
        return b.open;
      case 'high':
        return b.high;
      case 'low':
        return b.low;
      case 'close':
        return b.close;
      case 'volume':
        return b.volume;
      case 'hl2':
        return (b.high + b.low) / 2;
      case 'hlc3':
        return (b.high + b.low + b.close) / 3;
      case 'ohlc4':
        return (b.open + b.high + b.low + b.close) / 4;
      case 'bar_index':
        return barIdx;
      case 'time':
        return b.time;
      default:
        return null;
    }
  }

  const BUILTIN_SERIES_NAMES = new Set([
    'open',
    'high',
    'low',
    'close',
    'volume',
    'hl2',
    'hlc3',
    'ohlc4',
    'bar_index',
    'time',
  ]);

  const NAMESPACE_NAMES = new Set([
    'ta',
    'math',
    'color',
    'input',
    'plot',
    'hline',
    'shape',
    'location',
  ]);

  function isTruthy(val: unknown): boolean {
    if (val === null || val === undefined || val === false) return false;
    if (typeof val === 'number') return Number.isFinite(val) && val !== 0;
    if (typeof val === 'string') return val.length > 0;
    return true;
  }

  function toNumberOrNull(val: unknown): number | null {
    if (typeof val === 'number') return Number.isFinite(val) ? val : null;
    if (typeof val === 'boolean') return val ? 1 : 0;
    return null;
  }

  function getMemberChain(expr: Expr): string | null {
    if (expr.type === 'IdentExpr') return expr.name;
    if (expr.type === 'MemberExpr') {
      const left = getMemberChain(expr.object);
      return left ? `${left}.${expr.property}` : null;
    }
    return null;
  }

  function resolveArgs(
    args: CallArg[],
    barIdx: number,
  ): { positional: unknown[]; named: Record<string, unknown> } {
    const positional: unknown[] = [];
    const named: Record<string, unknown> = {};
    for (let i = 0; i < args.length; i++) {
      const arg = args[i];
      const val = evalExpr(arg.value, barIdx);
      if (arg.name) {
        named[arg.name] = val;
      } else {
        positional.push(val);
      }
    }
    return { positional, named };
  }

  function getArg(
    resolved: { positional: unknown[]; named: Record<string, unknown> },
    posIdx: number,
    ...names: string[]
  ): unknown {
    for (let i = 0; i < names.length; i++) {
      if (Object.prototype.hasOwnProperty.call(resolved.named, names[i])) {
        return resolved.named[names[i]];
      }
    }
    return posIdx < resolved.positional.length
      ? resolved.positional[posIdx]
      : undefined;
  }

  function setVariableValue(name: string, barIdx: number, value: unknown): void {
    varCurrent.set(name, value);
    let series = varSeries.get(name);
    if (!series) {
      series = [];
      varSeries.set(name, series);
    }
    series[barIdx] = value;
  }

  function evalCall(
    expr: Extract<Expr, { type: 'CallExpr' }>,
    barIdx: number,
    hintVarName?: string,
  ): unknown {
    const chain = getMemberChain(expr.callee);
    const bar = bars[barIdx];
    const resolved = resolveArgs(expr.args, barIdx);

    if (!chain) {
      addDiagnostic(
        expr.loc.start.line,
        expr.loc.start.column,
        'Unsupported dynamic function call',
      );
      return null;
    }

    // indicator(...)
    if (chain === 'indicator' || chain === 'study') {
      const t = getArg(resolved, 0, 'title');
      const ov = getArg(resolved, 2, 'overlay');
      const ovPos1 =
        typeof resolved.positional[1] === 'boolean'
          ? resolved.positional[1]
          : undefined;
      if (typeof t === 'string' && t.length > 0) {
        title = t;
      }
      if (typeof ov === 'boolean') {
        overlay = ov;
      } else if (typeof ovPos1 === 'boolean') {
        overlay = ovPos1;
      }
      return null;
    }

    // input.int / input.float / input.bool / input.color
    if (chain.startsWith('input.')) {
      const kind = chain.slice('input.'.length);
      if (
        kind === 'int' ||
        kind === 'float' ||
        kind === 'bool' ||
        kind === 'color'
      ) {
        const defval = getArg(resolved, 0, 'defval');
        const rawTitle = getArg(resolved, 1, 'title');
        let inputId = inputCallIds.get(expr);
        if (!inputId) {
          if (hintVarName) {
            inputId = hintVarName;
          } else if (typeof rawTitle === 'string' && rawTitle.trim().length > 0) {
            const sanitized = rawTitle
              .trim()
              .toLowerCase()
              .replace(/[^a-z0-9_]+/g, '_')
              .replace(/^_+|_+$/g, '');
            inputId = sanitized.length > 0 ? sanitized : `input_${inputs.length}`;
            if (inputRegistered.has(inputId)) {
              inputId = `${inputId}_${inputs.length}`;
            }
          } else {
            inputId = `input_${inputs.length}`;
          }
          inputCallIds.set(expr, inputId);
        }

        const inputTitle =
          typeof rawTitle === 'string' && rawTitle.length > 0 ? rawTitle : inputId;
        const min = getArg(resolved, 2, 'minval', 'min') as number | undefined;
        const max = getArg(resolved, 3, 'maxval', 'max') as number | undefined;
        const step = getArg(resolved, 4, 'step') as number | undefined;

        if (!inputRegistered.has(inputId)) {
          inputRegistered.add(inputId);
          inputs.push({
            id: inputId,
            title: inputTitle,
            type: kind,
            defaultValue: defval as number | boolean | string,
            min: typeof min === 'number' ? min : undefined,
            max: typeof max === 'number' ? max : undefined,
            step: typeof step === 'number' ? step : undefined,
          });
        }

        if (
          Object.prototype.hasOwnProperty.call(mergedInputOverrides, inputId) &&
          mergedInputOverrides[inputId] !== undefined
        ) {
          return mergedInputOverrides[inputId];
        }
        if (
          Object.prototype.hasOwnProperty.call(mergedInputOverrides, inputTitle) &&
          mergedInputOverrides[inputTitle] !== undefined
        ) {
          return mergedInputOverrides[inputTitle];
        }
        return defval ?? null;
      }
    }

    // ta.*
    if (chain.startsWith('ta.')) {
      const fnName = chain.slice(3);
      return ta.callTa(getNodeKey(expr), fnName, resolved.positional, bar);
    }

    // math.*
    if (chain.startsWith('math.')) {
      const fnName = chain.slice(5);
      return ta.callMath(fnName, resolved.positional);
    }

    // color.*
    if (chain.startsWith('color.')) {
      const fnName = chain.slice(6);
      return ta.callColor(fnName, resolved.positional);
    }

    // nz / na
    if (chain === 'nz') {
      const val = getArg(resolved, 0, 'source', 'x');
      const rep = getArg(resolved, 1, 'replacement');
      return ta.nz(val, rep === undefined ? 0 : rep);
    }
    if (chain === 'na') {
      return ta.isNa(resolved.positional[0]);
    }

    // plot(series, title?, color?, linewidth?, style?)
    if (chain === 'plot') {
      const rawVal = getArg(resolved, 0, 'series');
      const numVal = toNumberOrNull(rawVal);
      const plotTitle =
        (getArg(resolved, 1, 'title') as string | undefined) ??
        `Plot ${plots.length + 1}`;
      const rawColor = getArg(resolved, 2, 'color');
      const colorStr = typeof rawColor === 'string' ? rawColor : '#2962FF';
      const rawWidth = getArg(resolved, 3, 'linewidth', 'lineWidth');
      const lineWidth = typeof rawWidth === 'number' && rawWidth > 0 ? rawWidth : 2;
      const rawStyle = getArg(resolved, 4, 'style');
      const validStyles = new Set([
        'line',
        'histogram',
        'area',
        'circles',
        'stepline',
      ]);
      const style = (
        typeof rawStyle === 'string' && validStyles.has(rawStyle)
          ? rawStyle
          : 'line'
      ) as PlotSeries['style'];

      let entry = plotMap.get(expr);
      if (!entry) {
        const plotObj: PlotSeries = {
          id: `plot_${plots.length}`,
          title: plotTitle,
          values: new Array(bars.length).fill(null),
          color: colorStr,
          lineWidth,
          style,
        };
        entry = {
          plot: plotObj,
          perBarColors: new Array(bars.length).fill(null),
        };
        plotMap.set(expr, entry);
        plots.push(plotObj);
      }
      entry.plot.values[barIdx] = numVal;
      entry.perBarColors[barIdx] = typeof rawColor === 'string' ? rawColor : null;
      return { __plotId: entry.plot.id };
    }

    // hline(price, title?, color?, linestyle?, linewidth?)
    if (chain === 'hline') {
      if (!hlineRegistered.has(expr)) {
        hlineRegistered.add(expr);
        const price = toNumberOrNull(getArg(resolved, 0, 'price')) ?? 0;
        const hTitle = getArg(resolved, 1, 'title') as string | undefined;
        const rawColor = getArg(resolved, 2, 'color');
        const color = typeof rawColor === 'string' ? rawColor : '#787B86';
        const rawStyle = getArg(resolved, 3, 'linestyle', 'lineStyle');
        const validStyles = new Set(['solid', 'dashed', 'dotted']);
        const lineStyle = (
          typeof rawStyle === 'string' && validStyles.has(rawStyle)
            ? rawStyle
            : 'dashed'
        ) as PlotHLine['lineStyle'];
        const rawWidth = getArg(resolved, 4, 'linewidth', 'lineWidth');
        const lineWidth = typeof rawWidth === 'number' && rawWidth > 0 ? rawWidth : 1;

        hlines.push({
          id: `hline_${hlines.length}`,
          price,
          title: hTitle,
          color,
          lineStyle,
          lineWidth,
        });
      }
      return null;
    }

    // fill(plot1, plot2, color?, transp?)
    if (chain === 'fill') {
      if (!fillRegistered.has(expr)) {
        fillRegistered.add(expr);
        const p1 = getArg(resolved, 0, 'plot1') as { __plotId?: string } | undefined;
        const p2 = getArg(resolved, 1, 'plot2') as { __plotId?: string } | undefined;
        if (p1 && p1.__plotId && p2 && p2.__plotId) {
          const rawColor = getArg(resolved, 2, 'color');
          const color = typeof rawColor === 'string' ? rawColor : '#2962FF';
          const transp = toNumberOrNull(getArg(resolved, 3, 'transp'));
          const explicitOpacity = toNumberOrNull(getArg(resolved, 4, 'opacity'));
          const opacity =
            explicitOpacity !== null
              ? Math.max(0, Math.min(1, explicitOpacity))
              : transp !== null
                ? Math.max(0, Math.min(1, 1 - transp / 100))
                : 0.2;
          fills.push({
            id: `fill_${fills.length}`,
            plot1Id: p1.__plotId,
            plot2Id: p2.__plotId,
            color,
            opacity,
          });
        }
      }
      return null;
    }

    // plotshape(series, title?, style?, location?, color?, text?)
    if (chain === 'plotshape') {
      const condVal = getArg(resolved, 0, 'series');
      const sTitle = getArg(resolved, 1, 'title') as string | undefined;
      const rawStyle = getArg(resolved, 2, 'style');
      const validShapes = new Set([
        'triangleup',
        'triangledown',
        'circle',
        'cross',
        'diamond',
      ]);
      const shape = (
        typeof rawStyle === 'string' && validShapes.has(rawStyle)
          ? rawStyle
          : 'triangleup'
      ) as PlotShape['shape'];

      const rawLoc = getArg(resolved, 3, 'location');
      const validLocs = new Set([
        'abovebar',
        'belowbar',
        'top',
        'bottom',
        'absolute',
      ]);
      const location = (
        typeof rawLoc === 'string' && validLocs.has(rawLoc)
          ? rawLoc
          : 'abovebar'
      ) as PlotShape['location'];

      const rawColor = getArg(resolved, 4, 'color');
      const color = typeof rawColor === 'string' ? rawColor : '#2962FF';
      const text = getArg(resolved, 5, 'text') as string | undefined;

      let shapeObj = shapeMap.get(expr);
      if (!shapeObj) {
        shapeObj = {
          id: `shape_${shapes.length}`,
          title: sTitle,
          indices: [],
          shape,
          location,
          color,
          text,
          ...(location === 'absolute'
            ? { values: new Array<number | null>(bars.length).fill(null) }
            : {}),
        };
        shapeMap.set(expr, shapeObj);
        shapes.push(shapeObj);
      }

      if (isTruthy(condVal)) {
        shapeObj.indices.push(barIdx);
        if (location === 'absolute' && typeof condVal === 'number' && shapeObj.values) {
          shapeObj.values[barIdx] = condVal;
        }
      }
      return null;
    }

    // bgcolor(color, transp?)
    if (chain === 'bgcolor') {
      const rawColor = getArg(resolved, 0, 'color');
      if (typeof rawColor === 'string' && rawColor.length > 0) {
        const transp = toNumberOrNull(getArg(resolved, 1, 'transp'));
        const finalColor =
          transp !== null
            ? (ta.callColor('new', [rawColor, transp]) ?? rawColor)
            : rawColor;
        bgcolors.push({ index: barIdx, color: finalColor });
      }
      return null;
    }

    addDiagnostic(
      expr.loc.start.line,
      expr.loc.start.column,
      `Unknown function '${chain}'`,
    );
    return null;
  }

  function evalExpr(expr: Expr, barIdx: number, hintVarName?: string): unknown {
    tickOp();

    let result: unknown;
    switch (expr.type) {
      case 'LiteralExpr':
        result = expr.value;
        break;

      case 'IdentExpr': {
        if (BUILTIN_SERIES_NAMES.has(expr.name)) {
          result = getBuiltinSeriesValue(expr.name, barIdx);
        } else if (declaredVars.has(expr.name)) {
          result = varCurrent.get(expr.name) ?? null;
        } else if (NAMESPACE_NAMES.has(expr.name)) {
          result = null;
        } else {
          addDiagnostic(
            expr.loc.start.line,
            expr.loc.start.column,
            `Undeclared identifier '${expr.name}'`,
          );
          result = null;
        }
        break;
      }

      case 'MemberExpr': {
        const chain = getMemberChain(expr);
        if (chain && Object.prototype.hasOwnProperty.call(ta.constants, chain)) {
          result = ta.constants[chain];
        } else {
          addDiagnostic(
            expr.loc.start.line,
            expr.loc.start.column,
            `Unknown member '${chain ?? expr.property}'`,
          );
          result = null;
        }
        break;
      }

      case 'IndexExpr': {
        const offsetRaw = evalExpr(expr.index, barIdx);
        const offsetNum = toNumberOrNull(offsetRaw);
        const offset = offsetNum !== null ? Math.floor(offsetNum) : -1;

        if (expr.object.type === 'IdentExpr') {
          const name = expr.object.name;
          if (BUILTIN_SERIES_NAMES.has(name)) {
            result =
              offset >= 0 ? getBuiltinSeriesValue(name, barIdx - offset) : null;
          } else if (declaredVars.has(name)) {
            const hist = varSeries.get(name);
            const targetIdx = barIdx - offset;
            result =
              offset >= 0 && hist && targetIdx >= 0 && targetIdx < hist.length
                ? (hist[targetIdx] ?? null)
                : null;
          } else {
            addDiagnostic(
              expr.object.loc.start.line,
              expr.object.loc.start.column,
              `Undeclared identifier '${name}'`,
            );
            result = null;
          }
        } else {
          // Arbitrary expression lookback `(expr)[offset]`
          const curVal = evalExpr(expr.object, barIdx);
          let hist = exprSeries.get(expr.object);
          if (!hist) {
            hist = [];
            exprSeries.set(expr.object, hist);
          }
          hist[barIdx] = curVal;
          const targetIdx = barIdx - offset;
          result =
            offset >= 0 && targetIdx >= 0 && targetIdx < hist.length
              ? (hist[targetIdx] ?? null)
              : null;
        }
        break;
      }

      case 'UnaryExpr': {
        const val = evalExpr(expr.operand, barIdx);
        if (expr.op === 'not') {
          result = !isTruthy(val);
        } else {
          const n = toNumberOrNull(val);
          if (n === null) {
            result = null;
          } else {
            result = expr.op === '-' ? -n : n;
          }
        }
        break;
      }

      case 'BinaryExpr': {
        if (expr.op === 'and') {
          const l = evalExpr(expr.left, barIdx);
          result = isTruthy(l) ? isTruthy(evalExpr(expr.right, barIdx)) : false;
          break;
        }
        if (expr.op === 'or') {
          const l = evalExpr(expr.left, barIdx);
          result = isTruthy(l) ? true : isTruthy(evalExpr(expr.right, barIdx));
          break;
        }

        const left = evalExpr(expr.left, barIdx);
        const right = evalExpr(expr.right, barIdx);

        if (expr.op === '==') {
          result = left === right;
          break;
        }
        if (expr.op === '!=') {
          result = left !== right;
          break;
        }

        const ln = toNumberOrNull(left);
        const rn = toNumberOrNull(right);
        if (ln === null || rn === null) {
          if (expr.op === '+' && typeof left === 'string' && typeof right === 'string') {
            result = left + right;
          } else {
            result = null;
          }
          break;
        }

        switch (expr.op) {
          case '+':
            result = ln + rn;
            break;
          case '-':
            result = ln - rn;
            break;
          case '*':
            result = ln * rn;
            break;
          case '/':
            result = rn === 0 ? null : ln / rn;
            break;
          case '%':
            result = rn === 0 ? null : ln % rn;
            break;
          case '<':
            result = ln < rn;
            break;
          case '<=':
            result = ln <= rn;
            break;
          case '>':
            result = ln > rn;
            break;
          case '>=':
            result = ln >= rn;
            break;
        }
        break;
      }

      case 'TernaryExpr': {
        const cond = evalExpr(expr.condition, barIdx);
        result = isTruthy(cond)
          ? evalExpr(expr.consequent, barIdx)
          : evalExpr(expr.alternate, barIdx);
        break;
      }

      case 'CallExpr':
        result = evalCall(expr, barIdx, hintVarName);
        break;
    }

    // Record history for any expression so nested lookbacks work seamlessly
    let hist = exprSeries.get(expr);
    if (!hist) {
      hist = [];
      exprSeries.set(expr, hist);
    }
    hist[barIdx] = result;
    return result;
  }

  function execStatement(stmt: Statement, barIdx: number): void {
    tickOp();
    switch (stmt.type) {
      case 'VarDecl': {
        if (stmt.persistent && barIdx > 0 && declaredVars.has(stmt.name)) {
          // Carry forward previous bar's persistent value
          if (stmt.tupleNames && stmt.tupleNames.length > 0) {
            for (const tn of stmt.tupleNames) {
              setVariableValue(tn, barIdx, varCurrent.get(tn) ?? null);
            }
          } else {
            setVariableValue(stmt.name, barIdx, varCurrent.get(stmt.name) ?? null);
          }
          return;
        }

        const val = evalExpr(stmt.init, barIdx, stmt.name);
        if (stmt.persistent) {
          persistentVars.add(stmt.name);
        }

        if (stmt.tupleNames && stmt.tupleNames.length > 0) {
          const tupleArr = Array.isArray(val) ? val : [];
          for (let i = 0; i < stmt.tupleNames.length; i++) {
            const target = stmt.tupleNames[i];
            declaredVars.add(target);
            setVariableValue(target, barIdx, i < tupleArr.length ? tupleArr[i] : null);
          }
        } else {
          declaredVars.add(stmt.name);
          setVariableValue(stmt.name, barIdx, val);
        }
        break;
      }

      case 'AssignStmt': {
        const val = evalExpr(stmt.value, barIdx, stmt.name);
        if (stmt.tupleNames && stmt.tupleNames.length > 0) {
          const tupleArr = Array.isArray(val) ? val : [];
          for (let i = 0; i < stmt.tupleNames.length; i++) {
            const target = stmt.tupleNames[i];
            if (!declaredVars.has(target)) {
              addDiagnostic(
                stmt.loc.start.line,
                stmt.loc.start.column,
                `Cannot reassign undeclared variable '${target}' with ':='`,
              );
              declaredVars.add(target);
            }
            setVariableValue(target, barIdx, i < tupleArr.length ? tupleArr[i] : null);
          }
        } else {
          if (!declaredVars.has(stmt.name)) {
            addDiagnostic(
              stmt.loc.start.line,
              stmt.loc.start.column,
              `Cannot reassign undeclared variable '${stmt.name}' with ':='`,
            );
            declaredVars.add(stmt.name);
          }
          setVariableValue(stmt.name, barIdx, val);
        }
        break;
      }

      case 'IfStmt': {
        const cond = evalExpr(stmt.condition, barIdx);
        const branch = isTruthy(cond) ? stmt.thenBranch : stmt.elseBranch;
        if (branch) {
          for (let i = 0; i < branch.length; i++) {
            execStatement(branch[i], barIdx);
          }
        }
        break;
      }

      case 'ExprStmt':
        evalExpr(stmt.expr, barIdx);
        break;
    }
  }

  try {
    for (let barIdx = 0; barIdx < bars.length; barIdx++) {
      // Carry forward persistent vars at start of bar so `:=` inside `if` works
      for (const pName of persistentVars) {
        setVariableValue(pName, barIdx, varCurrent.get(pName) ?? null);
      }
      for (let sIdx = 0; sIdx < program.body.length; sIdx++) {
        execStatement(program.body[sIdx], barIdx);
      }
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    addDiagnostic(1, 1, msg, 'error');
  }

  // Finalize per-bar plot colors if multiple colors were emitted
  for (const { plot, perBarColors } of plotMap.values()) {
    let firstNonNull: string | null = null;
    let hasVariation = false;
    for (let i = 0; i < perBarColors.length; i++) {
      const c = perBarColors[i];
      if (c !== null) {
        if (firstNonNull === null) firstNonNull = c;
        else if (c !== firstNonNull) hasVariation = true;
      }
    }
    if (firstNonNull !== null) {
      plot.color = firstNonNull;
    }
    if (hasVariation) {
      plot.colors = perBarColors;
    }
  }

  const hasErrors = diagnostics.some((d) => d.severity === 'error');
  return {
    ok: !hasErrors,
    title,
    overlay,
    inputs,
    plots,
    hlines,
    shapes,
    fills,
    bgcolors,
    diagnostics,
    executionMs: Date.now() - startMs,
  };
}
