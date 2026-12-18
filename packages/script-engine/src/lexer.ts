import type { ScriptDiagnostic } from '@tradiya/shared';

export type TokenType =
  | 'NUMBER'
  | 'STRING'
  | 'COLOR'
  | 'IDENT'
  | 'BOOL'
  | 'NA'
  | 'IF'
  | 'ELSE'
  | 'AND'
  | 'OR'
  | 'NOT'
  | 'ASSIGN'
  | 'REASSIGN'
  | 'PLUS'
  | 'MINUS'
  | 'STAR'
  | 'SLASH'
  | 'PERCENT'
  | 'EQ'
  | 'NEQ'
  | 'LT'
  | 'LTE'
  | 'GT'
  | 'GTE'
  | 'QUESTION'
  | 'COLON'
  | 'DOT'
  | 'COMMA'
  | 'LPAREN'
  | 'RPAREN'
  | 'LBRACKET'
  | 'RBRACKET'
  | 'LBRACE'
  | 'RBRACE'
  | 'NEWLINE'
  | 'EOF';

export interface Token {
  type: TokenType;
  value: string;
  line: number;
  column: number;
  endColumn: number;
}

export interface LexResult {
  tokens: Token[];
  diagnostics: ScriptDiagnostic[];
}

export function tokenize(source: string): LexResult {
  const tokens: Token[] = [];
  const diagnostics: ScriptDiagnostic[] = [];

  const len = source.length;
  let pos = 0;
  let line = 1;
  let col = 1;

  function peek(offset = 0): string {
    return pos + offset < len ? source[pos + offset] : '';
  }

  function advance(): string {
    const ch = source[pos++];
    if (ch === '\n') {
      line++;
      col = 1;
    } else {
      col++;
    }
    return ch;
  }

  function isDigit(ch: string): boolean {
    return ch >= '0' && ch <= '9';
  }

  function isHexDigit(ch: string): boolean {
    return (
      (ch >= '0' && ch <= '9') ||
      (ch >= 'a' && ch <= 'f') ||
      (ch >= 'A' && ch <= 'F')
    );
  }

  function isIdentStart(ch: string): boolean {
    return (
      (ch >= 'a' && ch <= 'z') ||
      (ch >= 'A' && ch <= 'Z') ||
      ch === '_'
    );
  }

  function isIdentPart(ch: string): boolean {
    return isIdentStart(ch) || isDigit(ch);
  }

  function pushToken(
    type: TokenType,
    value: string,
    startLine: number,
    startCol: number,
    endCol: number,
  ): void {
    tokens.push({
      type,
      value,
      line: startLine,
      column: startCol,
      endColumn: endCol,
    });
  }

  while (pos < len) {
    const ch = peek();

    // Horizontal whitespace
    if (ch === ' ' || ch === '\t' || ch === '\r') {
      advance();
      continue;
    }

    // Newline statement separator
    if (ch === '\n') {
      const startLine = line;
      const startCol = col;
      advance();
      // Collapse consecutive newlines into a single NEWLINE token
      if (tokens.length > 0 && tokens[tokens.length - 1].type !== 'NEWLINE') {
        pushToken('NEWLINE', '\n', startLine, startCol, startCol + 1);
      }
      continue;
    }

    // Single-line comment //
    if (ch === '/' && peek(1) === '/') {
      while (pos < len && peek() !== '\n') {
        advance();
      }
      continue;
    }

    // Block comment /* ... */
    if (ch === '/' && peek(1) === '*') {
      const startLine = line;
      const startCol = col;
      advance();
      advance();
      let closed = false;
      while (pos < len) {
        if (peek() === '*' && peek(1) === '/') {
          advance();
          advance();
          closed = true;
          break;
        }
        advance();
      }
      if (!closed) {
        diagnostics.push({
          line: startLine,
          column: startCol,
          severity: 'error',
          message: 'Unterminated block comment',
        });
      }
      continue;
    }

    const startLine = line;
    const startCol = col;

    // String literals ("..." or '...')
    if (ch === '"' || ch === "'") {
      const quote = advance();
      let strVal = '';
      let terminated = false;
      while (pos < len) {
        const c = peek();
        if (c === '\n') {
          break;
        }
        if (c === '\\') {
          advance();
          if (pos < len) {
            const esc = advance();
            if (esc === 'n') strVal += '\n';
            else if (esc === 't') strVal += '\t';
            else if (esc === 'r') strVal += '\r';
            else strVal += esc;
          }
          continue;
        }
        if (c === quote) {
          advance();
          terminated = true;
          break;
        }
        strVal += advance();
      }
      if (!terminated) {
        diagnostics.push({
          line: startLine,
          column: startCol,
          endLine: line,
          endColumn: col,
          severity: 'error',
          message: 'Unterminated string literal',
        });
      }
      pushToken('STRING', strVal, startLine, startCol, col);
      continue;
    }

    // Hex color literal (#RRGGBB, #RGB, #RRGGBBAA, #RGBA)
    if (ch === '#') {
      let hex = advance();
      while (pos < len && isHexDigit(peek())) {
        hex += advance();
      }
      const hexBodyLen = hex.length - 1;
      if (
        hexBodyLen !== 3 &&
        hexBodyLen !== 4 &&
        hexBodyLen !== 6 &&
        hexBodyLen !== 8
      ) {
        diagnostics.push({
          line: startLine,
          column: startCol,
          endLine: startLine,
          endColumn: col,
          severity: 'error',
          message: `Invalid hex color literal '${hex}'`,
        });
      }
      pushToken('COLOR', hex, startLine, startCol, col);
      continue;
    }

    // Numbers (123, 3.14, .5, 1e-4)
    if (isDigit(ch) || (ch === '.' && isDigit(peek(1)))) {
      let numStr = '';
      if (ch === '.') {
        numStr += advance();
        while (pos < len && isDigit(peek())) {
          numStr += advance();
        }
      } else {
        while (pos < len && isDigit(peek())) {
          numStr += advance();
        }
        if (peek() === '.' && isDigit(peek(1))) {
          numStr += advance();
          while (pos < len && isDigit(peek())) {
            numStr += advance();
          }
        }
      }
      if ((peek() === 'e' || peek() === 'E') && (isDigit(peek(1)) || ((peek(1) === '+' || peek(1) === '-') && isDigit(peek(2))))) {
        numStr += advance();
        if (peek() === '+' || peek() === '-') {
          numStr += advance();
        }
        while (pos < len && isDigit(peek())) {
          numStr += advance();
        }
      }
      pushToken('NUMBER', numStr, startLine, startCol, col);
      continue;
    }

    // Identifiers and keywords
    if (isIdentStart(ch)) {
      let ident = '';
      while (pos < len && isIdentPart(peek())) {
        ident += advance();
      }
      let tokType: TokenType = 'IDENT';
      if (ident === 'if') tokType = 'IF';
      else if (ident === 'else') tokType = 'ELSE';
      else if (ident === 'and') tokType = 'AND';
      else if (ident === 'or') tokType = 'OR';
      else if (ident === 'not') tokType = 'NOT';
      else if (ident === 'true' || ident === 'false') tokType = 'BOOL';
      else if (ident === 'na') tokType = 'NA';
      pushToken(tokType, ident, startLine, startCol, col);
      continue;
    }

    // Two-character operators
    const two = ch + peek(1);
    if (two === ':=') {
      advance();
      advance();
      pushToken('REASSIGN', ':=', startLine, startCol, col);
      continue;
    }
    if (two === '==') {
      advance();
      advance();
      pushToken('EQ', '==', startLine, startCol, col);
      continue;
    }
    if (two === '!=') {
      advance();
      advance();
      pushToken('NEQ', '!=', startLine, startCol, col);
      continue;
    }
    if (two === '<=') {
      advance();
      advance();
      pushToken('LTE', '<=', startLine, startCol, col);
      continue;
    }
    if (two === '>=') {
      advance();
      advance();
      pushToken('GTE', '>=', startLine, startCol, col);
      continue;
    }

    // Single-character operators and punctuation
    advance();
    switch (ch) {
      case '=':
        pushToken('ASSIGN', '=', startLine, startCol, col);
        break;
      case '+':
        pushToken('PLUS', '+', startLine, startCol, col);
        break;
      case '-':
        pushToken('MINUS', '-', startLine, startCol, col);
        break;
      case '*':
        pushToken('STAR', '*', startLine, startCol, col);
        break;
      case '/':
        pushToken('SLASH', '/', startLine, startCol, col);
        break;
      case '%':
        pushToken('PERCENT', '%', startLine, startCol, col);
        break;
      case '<':
        pushToken('LT', '<', startLine, startCol, col);
        break;
      case '>':
        pushToken('GT', '>', startLine, startCol, col);
        break;
      case '?':
        pushToken('QUESTION', '?', startLine, startCol, col);
        break;
      case ':':
        pushToken('COLON', ':', startLine, startCol, col);
        break;
      case '.':
        pushToken('DOT', '.', startLine, startCol, col);
        break;
      case ',':
        pushToken('COMMA', ',', startLine, startCol, col);
        break;
      case '(':
        pushToken('LPAREN', '(', startLine, startCol, col);
        break;
      case ')':
        pushToken('RPAREN', ')', startLine, startCol, col);
        break;
      case '[':
        pushToken('LBRACKET', '[', startLine, startCol, col);
        break;
      case ']':
        pushToken('RBRACKET', ']', startLine, startCol, col);
        break;
      case '{':
        pushToken('LBRACE', '{', startLine, startCol, col);
        break;
      case '}':
        pushToken('RBRACE', '}', startLine, startCol, col);
        break;
      default:
        diagnostics.push({
          line: startLine,
          column: startCol,
          endLine: startLine,
          endColumn: col,
          severity: 'error',
          message: `Unexpected character '${ch}'`,
        });
        break;
    }
  }

  pushToken('EOF', '', line, col, col);
  return { tokens, diagnostics };
}
