const SKIN_SCOPE_PREFIX = '[data-skin-active="true"]';

function stripCssComments(css: string): string {
  let out = '';
  let i = 0;
  let quote: string | null = null;
  while (i < css.length) {
    const ch = css[i];
    if (quote !== null) {
      out += ch;
      if (ch === '\\' && i + 1 < css.length) {
        out += css[i + 1];
        i += 2;
        continue;
      }
      if (ch === quote) {
        quote = null;
      }
      i += 1;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      out += ch;
      i += 1;
      continue;
    }
    if (ch === '/' && css[i + 1] === '*') {
      const endIdx = css.indexOf('*/', i + 2);
      if (endIdx === -1) break;
      i = endIdx + 2;
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}

function stripExtension(path: string): string {
  const slashIdx = path.lastIndexOf('/');
  const dotIdx = path.lastIndexOf('.');
  if (dotIdx > slashIdx) {
    return path.slice(0, dotIdx);
  }
  return path;
}

function normalizeRelativeAssetPath(raw: string): string {
  let cleaned = raw.replace(/\\/g, '/').split('?')[0].split('#')[0].trim();
  const segments: string[] = [];
  for (const part of cleaned.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (segments.length > 0) {
        segments.pop();
      }
      continue;
    }
    segments.push(part);
  }
  return segments.join('/');
}

function resolveCssUrl(rawUrl: string, assetUrls: Map<string, string>): string {
  const trimmed = rawUrl.trim();
  const unquoted =
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
      ? trimmed.slice(1, -1).trim()
      : trimmed;

  if (!unquoted) {
    return 'none';
  }

  const lower = unquoted.toLowerCase();

  // Block dangerous or remote URL schemes
  if (
    lower.startsWith('http://') ||
    lower.startsWith('https://') ||
    lower.startsWith('//') ||
    lower.startsWith('javascript:') ||
    lower.startsWith('vbscript:') ||
    /^data:\s*text\/html/.test(lower) ||
    (/^data:\s*image\/svg\+xml/.test(lower) && /<\s*script/.test(lower))
  ) {
    return 'none';
  }

  // Allow safe inline data URLs and existing blob URLs
  if (lower.startsWith('data:') || lower.startsWith('blob:')) {
    return `url("${unquoted.replace(/"/g, '\\"')}")`;
  }

  const normalized = normalizeRelativeAssetPath(unquoted);
  const candidates = [
    normalized,
    normalized.toLowerCase(),
    stripExtension(normalized),
    stripExtension(normalized).toLowerCase(),
    unquoted.replace(/^(\.\/)+/, ''),
    unquoted.replace(/^(\.\/)+/, '').toLowerCase(),
  ];

  for (const key of candidates) {
    const matched = assetUrls.get(key);
    if (matched) {
      return `url("${matched.replace(/"/g, '\\"')}")`;
    }
  }

  // Prevent falling through to accidental origin-relative network fetches
  return 'none';
}

function sanitizeValue(rawValue: string, assetUrls: Map<string, string>): string {
  let value = rawValue;

  // Strip IE CSS expressions and script pseudo-protocols
  value = value.replace(/expression\s*\([^)]*\)/gi, '');
  value = value.replace(/javascript\s*:[^;})]*/gi, '');
  value = value.replace(/vbscript\s*:[^;})]*/gi, '');

  // Rewrite every url(...) occurrence safely
  value = value.replace(/url\s*\(\s*([^)]*)\s*\)/gi, (_match, inner: string) =>
    resolveCssUrl(inner, assetUrls),
  );

  return value.trim();
}

function sanitizeDeclarations(
  body: string,
  assetUrls: Map<string, string>,
): string {
  const decls: string[] = [];
  let current = '';
  let quote: string | null = null;
  let parenDepth = 0;

  const flush = () => {
    const raw = current.trim();
    current = '';
    if (!raw) return;
    const colonIdx = raw.indexOf(':');
    if (colonIdx <= 0) return;

    const prop = raw.slice(0, colonIdx).trim();
    const rawVal = raw.slice(colonIdx + 1).trim();
    const propLower = prop.toLowerCase();

    if (
      propLower === 'behavior' ||
      propLower === '-moz-binding' ||
      /expression\s*\(/i.test(rawVal) ||
      /javascript\s*:/i.test(rawVal) ||
      /vbscript\s*:/i.test(rawVal)
    ) {
      return;
    }

    const sanitizedVal = sanitizeValue(rawVal, assetUrls);
    if (!sanitizedVal) return;

    decls.push(`${prop}: ${sanitizedVal}`);
  };

  for (let i = 0; i < body.length; i += 1) {
    const ch = body[i];
    if (quote !== null) {
      current += ch;
      if (ch === '\\' && i + 1 < body.length) {
        current += body[i + 1];
        i += 1;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === '(') {
      parenDepth += 1;
      current += ch;
      continue;
    }
    if (ch === ')' && parenDepth > 0) {
      parenDepth -= 1;
      current += ch;
      continue;
    }
    if (ch === ';' && parenDepth === 0) {
      flush();
      continue;
    }
    current += ch;
  }
  flush();

  return decls.join('; ');
}

function splitSelectorList(selectorText: string): string[] {
  const parts: string[] = [];
  let current = '';
  let quote: string | null = null;
  let parenDepth = 0;
  let bracketDepth = 0;

  for (let i = 0; i < selectorText.length; i += 1) {
    const ch = selectorText[i];
    if (quote !== null) {
      current += ch;
      if (ch === '\\' && i + 1 < selectorText.length) {
        current += selectorText[i + 1];
        i += 1;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === '(') {
      parenDepth += 1;
      current += ch;
      continue;
    }
    if (ch === ')' && parenDepth > 0) {
      parenDepth -= 1;
      current += ch;
      continue;
    }
    if (ch === '[') {
      bracketDepth += 1;
      current += ch;
      continue;
    }
    if (ch === ']' && bracketDepth > 0) {
      bracketDepth -= 1;
      current += ch;
      continue;
    }
    if (ch === ',' && parenDepth === 0 && bracketDepth === 0) {
      const trimmed = current.trim();
      if (trimmed) parts.push(trimmed);
      current = '';
      continue;
    }
    current += ch;
  }

  const tail = current.trim();
  if (tail) parts.push(tail);
  return parts;
}

function scopeSelector(selector: string): string {
  const trimmed = selector.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith(SKIN_SCOPE_PREFIX)) {
    return trimmed;
  }
  if (
    trimmed === ':root' ||
    trimmed === 'html' ||
    trimmed === 'body' ||
    trimmed === ':host'
  ) {
    return SKIN_SCOPE_PREFIX;
  }
  if (/^(:root|html|body)(?=[\s.:#\[>+~]|$)/.test(trimmed)) {
    return trimmed.replace(/^(:root|html|body)/, SKIN_SCOPE_PREFIX);
  }
  return `${SKIN_SCOPE_PREFIX} ${trimmed}`;
}

function findMatchingBrace(input: string, openIdx: number): number {
  let depth = 0;
  let quote: string | null = null;
  for (let i = openIdx; i < input.length; i += 1) {
    const ch = input[i];
    if (quote !== null) {
      if (ch === '\\' && i + 1 < input.length) {
        i += 1;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '{') {
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        return i;
      }
    }
  }
  return -1;
}

function sanitizeKeyframeBlock(
  inner: string,
  assetUrls: Map<string, string>,
): string {
  const out: string[] = [];
  let cursor = 0;

  while (cursor < inner.length) {
    while (cursor < inner.length && /\s/.test(inner[cursor])) {
      cursor += 1;
    }
    if (cursor >= inner.length) break;

    const openIdx = inner.indexOf('{', cursor);
    if (openIdx === -1) break;
    const closeIdx = findMatchingBrace(inner, openIdx);
    if (closeIdx === -1) break;

    const stopSelector = inner.slice(cursor, openIdx).trim();
    const declBody = inner.slice(openIdx + 1, closeIdx);
    const sanitizedDecls = sanitizeDeclarations(declBody, assetUrls);
    if (stopSelector && sanitizedDecls) {
      out.push(`${stopSelector} { ${sanitizedDecls}; }`);
    }
    cursor = closeIdx + 1;
  }

  return out.join('\n');
}

function processBlock(css: string, assetUrls: Map<string, string>): string {
  const out: string[] = [];
  let cursor = 0;
  let quote: string | null = null;

  while (cursor < css.length) {
    // Skip leading whitespace
    while (cursor < css.length && /\s/.test(css[cursor])) {
      cursor += 1;
    }
    if (cursor >= css.length) break;

    // Scan prelude until `;` or `{`
    let scan = cursor;
    quote = null;
    while (scan < css.length) {
      const ch = css[scan];
      if (quote !== null) {
        if (ch === '\\' && scan + 1 < css.length) {
          scan += 2;
          continue;
        }
        if (ch === quote) quote = null;
        scan += 1;
        continue;
      }
      if (ch === '"' || ch === "'") {
        quote = ch;
        scan += 1;
        continue;
      }
      if (ch === ';' || ch === '{') {
        break;
      }
      scan += 1;
    }

    if (scan >= css.length) {
      break;
    }

    if (css[scan] === ';') {
      // Statement at-rule such as `@import ...;` or `@charset ...;` -> drop
      cursor = scan + 1;
      continue;
    }

    const prelude = css.slice(cursor, scan).trim();
    const closeIdx = findMatchingBrace(css, scan);
    if (closeIdx === -1) {
      break;
    }

    const body = css.slice(scan + 1, closeIdx);
    cursor = closeIdx + 1;

    if (!prelude) continue;

    if (prelude.startsWith('@')) {
      const atName = prelude.slice(1).split(/[\s(]/)[0].toLowerCase();
      if (
        atName === 'import' ||
        atName === 'charset' ||
        atName === 'namespace'
      ) {
        continue;
      }
      if (atName === 'font-face') {
        const sanitized = sanitizeDeclarations(body, assetUrls);
        if (sanitized) {
          out.push(`@font-face { ${sanitized}; }`);
        }
        continue;
      }
      if (atName === 'keyframes' || atName === '-webkit-keyframes') {
        const sanitizedFrames = sanitizeKeyframeBlock(body, assetUrls);
        if (sanitizedFrames) {
          out.push(`${prelude} {\n${sanitizedFrames}\n}`);
        }
        continue;
      }
      if (
        atName === 'media' ||
        atName === 'supports' ||
        atName === 'container' ||
        atName === 'layer'
      ) {
        const nested = processBlock(body, assetUrls);
        if (nested) {
          out.push(`${prelude} {\n${nested}\n}`);
        }
        continue;
      }
      // Unknown at-rule: drop for safety
      continue;
    }

    const sanitizedDecls = sanitizeDeclarations(body, assetUrls);
    if (!sanitizedDecls) continue;

    const scopedSelectors = splitSelectorList(prelude)
      .map(scopeSelector)
      .filter(Boolean);
    if (scopedSelectors.length === 0) continue;

    out.push(`${scopedSelectors.join(', ')} { ${sanitizedDecls}; }`);
  }

  return out.join('\n');
}

/**
 * Sanitize and scope custom skin CSS under `[data-skin-active="true"]`.
 * Strips `@import`, `@charset`, `expression(...)`, `javascript:`, remote URLs, and
 * rewrites local relative `url(...)` references to matching blob/data URLs from `assetUrls`.
 * Preserves `@keyframes`, `@font-face`, and `@media` wrappers without prefixing keyframe stops.
 */
export function sanitizeAndScopeSkinCss(
  rawCss: string,
  assetUrls: Map<string, string>,
): string {
  if (!rawCss || !rawCss.trim()) {
    return '';
  }
  const withoutComments = stripCssComments(rawCss);
  return processBlock(withoutComments, assetUrls);
}
