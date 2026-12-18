import type { ScriptDiagnostic } from '@tradiya/shared';
import type { Token, TokenType } from './lexer';
import type {
  BinaryOp,
  CallArg,
  Expr,
  IfStmt,
  Program,
  SourceLocation,
  Statement,
} from './ast';

export interface ParseResult {
  program: Program;
  diagnostics: ScriptDiagnostic[];
}

export function parseTokens(
  tokens: Token[],
  initialDiagnostics: ScriptDiagnostic[] = [],
): ParseResult {
  const diagnostics: ScriptDiagnostic[] = [...initialDiagnostics];
  let idx = 0;

  function current(): Token {
    return tokens[idx] ?? tokens[tokens.length - 1];
  }

  function peek(offset = 1): Token {
    const target = idx + offset;
    return target < tokens.length ? tokens[target] : tokens[tokens.length - 1];
  }

  function isAtEnd(): boolean {
    return current().type === 'EOF';
  }

  function advance(): Token {
    const tok = current();
    if (!isAtEnd()) idx++;
    return tok;
  }

  function check(type: TokenType): boolean {
    return current().type === type;
  }

  function match(...types: TokenType[]): Token | null {
    for (const t of types) {
      if (check(t)) return advance();
    }
    return null;
  }

  function skipNewlines(): void {
    while (check('NEWLINE')) {
      advance();
    }
  }

  function peekNextNonNewline(): Token {
    let i = idx;
    while (i < tokens.length && tokens[i].type === 'NEWLINE') {
      i++;
    }
    return tokens[i] ?? tokens[tokens.length - 1];
  }

  function locFrom(startTok: Token, endTok: Token = startTok): SourceLocation {
    return {
      start: { line: startTok.line, column: startTok.column },
      end: { line: endTok.line, column: endTok.endColumn },
    };
  }

  function reportError(tok: Token, message: string): void {
    diagnostics.push({
      line: tok.line,
      column: tok.column,
      endLine: tok.line,
      endColumn: tok.endColumn,
      severity: 'error',
      message,
    });
  }

  function synchronize(): void {
    while (!isAtEnd()) {
      if (check('NEWLINE')) {
        advance();
        return;
      }
      if (check('RBRACE')) {
        return;
      }
      advance();
    }
  }

  function expect(type: TokenType, message: string): Token | null {
    if (check(type)) return advance();
    reportError(current(), message);
    return null;
  }

  function parseProgram(): Program {
    const body: Statement[] = [];
    skipNewlines();
    while (!isAtEnd()) {
      const prevIdx = idx;
      const stmt = parseStatement();
      if (stmt) body.push(stmt);
      if (idx === prevIdx && !isAtEnd()) {
        // Safety guard against parser stalls
        advance();
      }
      skipNewlines();
    }
    return { type: 'Program', body };
  }

  function parseStatement(): Statement | null {
    skipNewlines();
    if (isAtEnd()) return null;

    if (check('IF')) {
      return parseIfStmt();
    }

    // Tuple destructuring: [a, b, ...] = expr  or  [a, b, ...] := expr
    if (check('LBRACKET')) {
      return parseTupleDeclOrAssign();
    }

    // Persistent `var name = expr` or `var [a, b] = expr`
    if (
      check('IDENT') &&
      current().value === 'var' &&
      ((peek(1).type === 'IDENT' &&
        (peek(2).type === 'ASSIGN' || peek(2).type === 'REASSIGN')) ||
        peek(1).type === 'LBRACKET')
    ) {
      const varKw = advance();
      if (check('LBRACKET')) {
        return parseTupleDeclOrAssign(true, varKw);
      }
      const nameTok = advance();
      const opTok = advance(); // ASSIGN or REASSIGN
      const init = parseExpr();
      if (opTok.type === 'REASSIGN') {
        reportError(opTok, `Cannot use ':=' with 'var' declaration for '${nameTok.value}'`);
      }
      return {
        type: 'VarDecl',
        name: nameTok.value,
        persistent: true,
        init,
        loc: locFrom(varKw, current()),
      };
    }

    // Simple `ident = expr` or `ident := expr`
    if (
      check('IDENT') &&
      (peek(1).type === 'ASSIGN' || peek(1).type === 'REASSIGN')
    ) {
      const nameTok = advance();
      const opTok = advance();
      const expr = parseExpr();
      if (opTok.type === 'ASSIGN') {
        return {
          type: 'VarDecl',
          name: nameTok.value,
          persistent: false,
          init: expr,
          loc: locFrom(nameTok, current()),
        };
      }
      return {
        type: 'AssignStmt',
        name: nameTok.value,
        value: expr,
        loc: locFrom(nameTok, current()),
      };
    }

    // Expression statement
    const startTok = current();
    const expr = parseExpr();
    if (!check('NEWLINE') && !check('EOF') && !check('RBRACE') && !check('ELSE')) {
      reportError(
        current(),
        `Unexpected token '${current().value || current().type}' at end of statement`,
      );
      synchronize();
    }
    return {
      type: 'ExprStmt',
      expr,
      loc: locFrom(startTok, current()),
    };
  }

  function parseTupleDeclOrAssign(
    persistent = false,
    startTokOverride?: Token,
  ): Statement | null {
    const startTok = startTokOverride ?? current();
    advance(); // consume '['
    const names: string[] = [];
    skipNewlines();
    while (!isAtEnd() && !check('RBRACKET')) {
      const idTok = expect('IDENT', 'Expected identifier in tuple destructuring');
      if (!idTok) {
        synchronize();
        return null;
      }
      names.push(idTok.value);
      skipNewlines();
      if (!match('COMMA')) break;
      skipNewlines();
    }
    if (!expect('RBRACKET', "Expected ']' after tuple destructuring targets")) {
      synchronize();
      return null;
    }
    if (names.length === 0) {
      reportError(startTok, 'Tuple destructuring must contain at least one identifier');
    }
    const op = match('ASSIGN', 'REASSIGN');
    if (!op) {
      reportError(current(), "Expected '=' or ':=' after tuple destructuring");
      synchronize();
      return null;
    }
    const rhs = parseExpr();
    if (op.type === 'REASSIGN') {
      return {
        type: 'AssignStmt',
        name: names[0] ?? '',
        tupleNames: names,
        value: rhs,
        loc: locFrom(startTok, current()),
      };
    }
    return {
      type: 'VarDecl',
      name: names[0] ?? '',
      tupleNames: names,
      persistent,
      init: rhs,
      loc: locFrom(startTok, current()),
    };
  }

  function parseBlockAfterCondition(anchorCol: number): {
    stmts: Statement[];
    braced: boolean;
  } {
    if (match('LBRACE')) {
      const stmts: Statement[] = [];
      skipNewlines();
      while (!isAtEnd() && !check('RBRACE')) {
        const prevIdx = idx;
        const s = parseStatement();
        if (s) stmts.push(s);
        if (idx === prevIdx && !isAtEnd()) advance();
        skipNewlines();
      }
      expect('RBRACE', "Expected '}' to close block");
      return { stmts, braced: true };
    }

    if (check('NEWLINE')) {
      const nextTok = peekNextNonNewline();
      if (nextTok.type !== 'EOF' && nextTok.column > anchorCol) {
        skipNewlines();
        const blockCol = current().column;
        const stmts: Statement[] = [];
        while (!isAtEnd()) {
          skipNewlines();
          if (isAtEnd()) break;
          const tok = current();
          if (tok.column < blockCol) break;
          if (tok.type === 'ELSE' && tok.column <= anchorCol) break;
          const prevIdx = idx;
          const s = parseStatement();
          if (s) stmts.push(s);
          if (idx === prevIdx && !isAtEnd()) advance();
        }
        return { stmts, braced: false };
      }
      reportError(
        nextTok,
        'Expected indented block or { ... } after condition',
      );
      return { stmts: [], braced: false };
    }

    // Single inline statement on same line
    const single = parseStatement();
    return { stmts: single ? [single] : [], braced: false };
  }

  function parseIfStmt(): IfStmt {
    const ifTok = advance(); // consume 'if'
    const condition = parseExpr();
    const { stmts: thenBranch, braced } = parseBlockAfterCondition(ifTok.column);

    let elseBranch: Statement[] | undefined;
    const candidateElse = peekNextNonNewline();
    if (
      candidateElse.type === 'ELSE' &&
      (braced || candidateElse.column === ifTok.column)
    ) {
      skipNewlines();
      const elseTok = advance(); // consume 'else'
      if (check('IF')) {
        elseBranch = [parseIfStmt()];
      } else {
        const elseBlock = parseBlockAfterCondition(
          braced ? elseTok.column : ifTok.column,
        );
        elseBranch = elseBlock.stmts;
      }
    }

    return {
      type: 'IfStmt',
      condition,
      thenBranch,
      elseBranch,
      loc: locFrom(ifTok, current()),
    };
  }

  function parseExpr(): Expr {
    return parseTernary();
  }

  function parseTernary(): Expr {
    const cond = parseOr();
    if (match('QUESTION')) {
      skipNewlines();
      const consequent = parseTernary();
      skipNewlines();
      expect('COLON', "Expected ':' in ternary expression");
      skipNewlines();
      const alternate = parseTernary();
      return {
        type: 'TernaryExpr',
        condition: cond,
        consequent,
        alternate,
        loc: { start: cond.loc.start, end: alternate.loc.end },
      };
    }
    return cond;
  }

  function parseOr(): Expr {
    let left = parseAnd();
    while (match('OR')) {
      const right = parseAnd();
      left = {
        type: 'BinaryExpr',
        op: 'or',
        left,
        right,
        loc: { start: left.loc.start, end: right.loc.end },
      };
    }
    return left;
  }

  function parseAnd(): Expr {
    let left = parseEquality();
    while (match('AND')) {
      const right = parseEquality();
      left = {
        type: 'BinaryExpr',
        op: 'and',
        left,
        right,
        loc: { start: left.loc.start, end: right.loc.end },
      };
    }
    return left;
  }

  function parseEquality(): Expr {
    let left = parseComparison();
    while (check('EQ') || check('NEQ')) {
      const opTok = advance();
      const op: BinaryOp = opTok.type === 'EQ' ? '==' : '!=';
      const right = parseComparison();
      left = {
        type: 'BinaryExpr',
        op,
        left,
        right,
        loc: { start: left.loc.start, end: right.loc.end },
      };
    }
    return left;
  }

  function parseComparison(): Expr {
    let left = parseTerm();
    while (check('LT') || check('LTE') || check('GT') || check('GTE')) {
      const opTok = advance();
      const op: BinaryOp =
        opTok.type === 'LT'
          ? '<'
          : opTok.type === 'LTE'
            ? '<='
            : opTok.type === 'GT'
              ? '>'
              : '>=';
      const right = parseTerm();
      left = {
        type: 'BinaryExpr',
        op,
        left,
        right,
        loc: { start: left.loc.start, end: right.loc.end },
      };
    }
    return left;
  }

  function parseTerm(): Expr {
    let left = parseFactor();
    while (check('PLUS') || check('MINUS')) {
      const opTok = advance();
      const op: BinaryOp = opTok.type === 'PLUS' ? '+' : '-';
      const right = parseFactor();
      left = {
        type: 'BinaryExpr',
        op,
        left,
        right,
        loc: { start: left.loc.start, end: right.loc.end },
      };
    }
    return left;
  }

  function parseFactor(): Expr {
    let left = parseUnary();
    while (check('STAR') || check('SLASH') || check('PERCENT')) {
      const opTok = advance();
      const op: BinaryOp =
        opTok.type === 'STAR' ? '*' : opTok.type === 'SLASH' ? '/' : '%';
      const right = parseUnary();
      left = {
        type: 'BinaryExpr',
        op,
        left,
        right,
        loc: { start: left.loc.start, end: right.loc.end },
      };
    }
    return left;
  }

  function parseUnary(): Expr {
    if (check('MINUS') || check('PLUS') || check('NOT')) {
      const opTok = advance();
      const operand = parseUnary();
      return {
        type: 'UnaryExpr',
        op: opTok.type === 'MINUS' ? '-' : opTok.type === 'PLUS' ? '+' : 'not',
        operand,
        loc: { start: { line: opTok.line, column: opTok.column }, end: operand.loc.end },
      };
    }
    return parsePostfix();
  }

  function parsePostfix(): Expr {
    let expr = parsePrimary();

    while (true) {
      if (match('DOT')) {
        const propTok = expect('IDENT', "Expected property name after '.'");
        const propName = propTok ? propTok.value : '';
        expr = {
          type: 'MemberExpr',
          object: expr,
          property: propName,
          loc: {
            start: expr.loc.start,
            end: propTok
              ? { line: propTok.line, column: propTok.endColumn }
              : expr.loc.end,
          },
        };
        continue;
      }

      if (match('LPAREN')) {
        const args: CallArg[] = [];
        skipNewlines();
        while (!isAtEnd() && !check('RPAREN')) {
          const argStart = current();
          if (check('IDENT') && peek(1).type === 'ASSIGN') {
            const nameTok = advance();
            advance(); // '='
            skipNewlines();
            const val = parseExpr();
            args.push({
              name: nameTok.value,
              value: val,
              loc: {
                start: { line: argStart.line, column: argStart.column },
                end: val.loc.end,
              },
            });
          } else {
            const val = parseExpr();
            args.push({
              value: val,
              loc: val.loc,
            });
          }
          skipNewlines();
          if (!match('COMMA')) break;
          skipNewlines();
        }
        const closeParen = expect('RPAREN', "Expected ')' after function arguments");
        expr = {
          type: 'CallExpr',
          callee: expr,
          args,
          loc: {
            start: expr.loc.start,
            end: closeParen
              ? { line: closeParen.line, column: closeParen.endColumn }
              : expr.loc.end,
          },
        };
        continue;
      }

      if (match('LBRACKET')) {
        skipNewlines();
        const indexExpr = parseExpr();
        skipNewlines();
        const closeBracket = expect('RBRACKET', "Expected ']' after index expression");
        expr = {
          type: 'IndexExpr',
          object: expr,
          index: indexExpr,
          loc: {
            start: expr.loc.start,
            end: closeBracket
              ? { line: closeBracket.line, column: closeBracket.endColumn }
              : expr.loc.end,
          },
        };
        continue;
      }

      break;
    }

    return expr;
  }

  function parsePrimary(): Expr {
    const tok = current();

    if (match('NUMBER')) {
      return {
        type: 'LiteralExpr',
        kind: 'number',
        value: Number(tok.value),
        loc: locFrom(tok),
      };
    }

    if (match('STRING')) {
      return {
        type: 'LiteralExpr',
        kind: 'string',
        value: tok.value,
        loc: locFrom(tok),
      };
    }

    if (match('COLOR')) {
      return {
        type: 'LiteralExpr',
        kind: 'color',
        value: tok.value,
        loc: locFrom(tok),
      };
    }

    if (match('BOOL')) {
      return {
        type: 'LiteralExpr',
        kind: 'boolean',
        value: tok.value === 'true',
        loc: locFrom(tok),
      };
    }

    if (match('NA')) {
      // Allow both `na` literal and `na(x)` call
      if (check('LPAREN')) {
        return {
          type: 'IdentExpr',
          name: 'na',
          loc: locFrom(tok),
        };
      }
      return {
        type: 'LiteralExpr',
        kind: 'na',
        value: null,
        loc: locFrom(tok),
      };
    }

    if (match('IDENT')) {
      return {
        type: 'IdentExpr',
        name: tok.value,
        loc: locFrom(tok),
      };
    }

    if (check('LPAREN')) {
      const openParen = advance();
      skipNewlines();
      const inner = parseExpr();
      skipNewlines();
      if (!match('RPAREN')) {
        const errTok = current().line !== openParen.line ? openParen : current();
        reportError(errTok, "Expected ')' after parenthesized expression");
      }
      return inner;
    }

    reportError(tok, `Unexpected token '${tok.value || tok.type}'`);
    if (!isAtEnd() && tok.type !== 'NEWLINE' && tok.type !== 'RPAREN' && tok.type !== 'RBRACKET') {
      advance();
    }
    return {
      type: 'LiteralExpr',
      kind: 'na',
      value: null,
      loc: locFrom(tok),
    };
  }

  const program = parseProgram();
  return { program, diagnostics };
}
