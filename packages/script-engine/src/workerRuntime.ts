import type { Bar, ScriptExecutionResult } from '@tradiya/shared';
import { tokenize } from './lexer';
import { parseTokens } from './parser';
import { createTaRuntime } from './ta';
import { evaluateProgram, type EvaluateOptions } from './evaluator';

export interface WorkerRunOptions extends EvaluateOptions {
  timeoutMs?: number;
}

export function compileAndRunScript(
  source: string,
  bars: Bar[],
  options: EvaluateOptions = {},
  inputOverrides?: Record<string, number | boolean | string>,
): ScriptExecutionResult {
  const lex = tokenize(source);
  const parsed = parseTokens(lex.tokens, lex.diagnostics);
  const ta = createTaRuntime();
  return evaluateProgram(
    parsed.program,
    bars,
    ta,
    parsed.diagnostics,
    options,
    inputOverrides,
  );
}

function makeErrorResult(message: string, executionMs = 0): ScriptExecutionResult {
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
    diagnostics: [
      {
        line: 1,
        column: 1,
        severity: 'error',
        message,
      },
    ],
    executionMs,
  };
}

function buildWorkerScript(): string {
  return `
    var __defProp = Object.defineProperty;
    var __name = function(target, value) {
      try { __defProp(target, 'name', { value: value, configurable: true }); } catch (_) {}
      return target;
    };
    const tokenize = (${tokenize.toString()});
    const parseTokens = (${parseTokens.toString()});
    const createTaRuntime = (${createTaRuntime.toString()});
    const evaluateProgram = (${evaluateProgram.toString()});
    self.onmessage = function(event) {
      try {
        const payload = event.data || {};
        const lex = tokenize(payload.source || '');
        const parsed = parseTokens(lex.tokens, lex.diagnostics);
        const ta = createTaRuntime();
        const result = evaluateProgram(
          parsed.program,
          payload.bars || [],
          ta,
          parsed.diagnostics,
          payload.options || {},
        );
        self.postMessage({ type: 'result', result: result });
      } catch (err) {
        self.postMessage({
          type: 'error',
          message: err && err.message ? err.message : String(err),
        });
      }
    };
  `;
}

export async function runScriptInWorker(
  source: string,
  bars: Bar[],
  options: WorkerRunOptions = {},
  inputOverrides?: Record<string, number | boolean | string>,
): Promise<ScriptExecutionResult> {
  const timeoutMs = options?.timeoutMs ?? 2500;
  const mergedInputOverrides = inputOverrides
    ? { ...(options?.inputOverrides ?? {}), ...inputOverrides }
    : options?.inputOverrides;
  const evalOptions: EvaluateOptions = {
    maxOps: options?.maxOps,
    inputOverrides: mergedInputOverrides,
  };

  const canUseWorker =
    typeof Worker !== 'undefined' &&
    typeof Blob !== 'undefined' &&
    typeof URL !== 'undefined' &&
    typeof URL.createObjectURL === 'function';

  if (!canUseWorker) {
    return Promise.resolve().then(() =>
      compileAndRunScript(source, bars, evalOptions),
    );
  }

  return new Promise<ScriptExecutionResult>((resolve) => {
    const startMs = Date.now();
    let settled = false;
    let worker: Worker | null = null;
    let blobUrl: string | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;

    function cleanup(): void {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      if (worker) {
        try {
          worker.terminate();
        } catch {
          // ignore
        }
        worker = null;
      }
      if (blobUrl) {
        try {
          URL.revokeObjectURL(blobUrl);
        } catch {
          // ignore
        }
        blobUrl = null;
      }
    }

    function fallbackDirect(): void {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(compileAndRunScript(source, bars, evalOptions));
    }

    try {
      const workerCode = buildWorkerScript();
      const blob = new Blob([workerCode], { type: 'application/javascript' });
      blobUrl = URL.createObjectURL(blob);
      worker = new Worker(blobUrl);

      timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(
          makeErrorResult(
            `Script execution timed out after ${timeoutMs}ms`,
            Date.now() - startMs,
          ),
        );
      }, timeoutMs);

      worker.onmessage = (event: MessageEvent) => {
        if (settled) return;
        settled = true;
        cleanup();
        const data = event.data as
          | { type: 'result'; result: ScriptExecutionResult }
          | { type: 'error'; message: string }
          | undefined;
        if (data && data.type === 'result' && data.result) {
          resolve(data.result);
        } else if (data && data.type === 'error') {
          fallbackDirect();
        } else {
          fallbackDirect();
        }
      };

      worker.onerror = () => {
        fallbackDirect();
      };

      worker.postMessage({ source, bars, options: evalOptions });
    } catch {
      fallbackDirect();
    }
  });
}
