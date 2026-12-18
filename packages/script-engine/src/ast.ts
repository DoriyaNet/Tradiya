export interface SourcePos {
  line: number;
  column: number;
}

export interface SourceLocation {
  start: SourcePos;
  end: SourcePos;
}

export type Statement = VarDecl | AssignStmt | IfStmt | ExprStmt;

export interface Program {
  type: 'Program';
  body: Statement[];
}

export interface VarDecl {
  type: 'VarDecl';
  name: string;
  /** Non-empty when destructuring e.g. `[m, s, h] = ta.macd(...)` */
  tupleNames?: string[];
  /** True when declared with `var name = expr` (bar-0 persistent) */
  persistent?: boolean;
  init: Expr;
  loc: SourceLocation;
}

export interface AssignStmt {
  type: 'AssignStmt';
  name: string;
  tupleNames?: string[];
  value: Expr;
  loc: SourceLocation;
}

export interface IfStmt {
  type: 'IfStmt';
  condition: Expr;
  thenBranch: Statement[];
  elseBranch?: Statement[];
  loc: SourceLocation;
}

export interface ExprStmt {
  type: 'ExprStmt';
  expr: Expr;
  loc: SourceLocation;
}

export type Expr =
  | BinaryExpr
  | UnaryExpr
  | TernaryExpr
  | CallExpr
  | IndexExpr
  | IdentExpr
  | LiteralExpr
  | MemberExpr;

export type BinaryOp =
  | '+'
  | '-'
  | '*'
  | '/'
  | '%'
  | '=='
  | '!='
  | '<'
  | '<='
  | '>'
  | '>='
  | 'and'
  | 'or';

export interface BinaryExpr {
  type: 'BinaryExpr';
  op: BinaryOp;
  left: Expr;
  right: Expr;
  loc: SourceLocation;
}

export type UnaryOp = '-' | '+' | 'not';

export interface UnaryExpr {
  type: 'UnaryExpr';
  op: UnaryOp;
  operand: Expr;
  loc: SourceLocation;
}

export interface TernaryExpr {
  type: 'TernaryExpr';
  condition: Expr;
  consequent: Expr;
  alternate: Expr;
  loc: SourceLocation;
}

export interface CallArg {
  name?: string;
  value: Expr;
  loc: SourceLocation;
}

export interface CallExpr {
  type: 'CallExpr';
  callee: Expr;
  args: CallArg[];
  loc: SourceLocation;
}

export interface IndexExpr {
  type: 'IndexExpr';
  object: Expr;
  index: Expr;
  loc: SourceLocation;
}

export interface IdentExpr {
  type: 'IdentExpr';
  name: string;
  loc: SourceLocation;
}

export type LiteralKind = 'number' | 'string' | 'boolean' | 'color' | 'na';

export interface LiteralExpr {
  type: 'LiteralExpr';
  kind: LiteralKind;
  value: number | string | boolean | null;
  loc: SourceLocation;
}

export interface MemberExpr {
  type: 'MemberExpr';
  object: Expr;
  property: string;
  loc: SourceLocation;
}
