// The small, safe expression language of condition blocks, as pure functions: a tokenizer, a
// recursive-descent parser and an evaluator over the values `@refs` name. Nothing is ever run
// as code: no `eval`, no `Function`.
//
//   expression := or
//   or         := and ("or" and)*
//   and        := not ("and" not)*
//   not        := "not" not | comparison
//   comparison := value (("==" | "!=" | ">" | ">=" | "<" | "<=" | "contains") value)?
//   value      := number | string | "true" | "false" | "null" | @ref | "(" expression ")"
//
// Strings are in single or double quotes, with `\` escaping the next character. A reference is
// `@<block title>.<field>`. `==` and `!=` compare numbers as numbers (a numeric string counts
// as its number) and anything else by value; `>`, `>=`, `<` and `<=` compare numbers, or two
// strings in code point order. `contains` asks whether a list holds a value (strings compared
// without regard to case: `@Ticket.labels contains "urgent"`) or a string holds another.
// `and`, `or` and `not` take any value: false, null, 0, "" and an
// empty list are false, and everything else is true.

/** A JSON value an expression reads or works out. */
export type ExpressionValue =
    | string
    | number
    | boolean
    | null
    | ExpressionValue[]
    | { [key: string]: ExpressionValue };

/** Why an expression could not be worked out; `message` says it in plain words. */
export class ConditionExpressionError extends Error {
    override readonly name = 'ConditionExpressionError';
}

type ComparisonOperator = '==' | '!=' | '>' | '>=' | '<' | '<=' | 'contains';

type Token =
    | { readonly type: 'number'; readonly value: number }
    | { readonly type: 'string'; readonly value: string }
    | { readonly type: 'ref'; readonly title: string; readonly field: string }
    | { readonly type: 'word'; readonly value: string }
    | { readonly type: 'op'; readonly value: ComparisonOperator }
    | { readonly type: 'paren'; readonly value: '(' | ')' };

/** A parsed expression. */
export type ConditionAst =
    | { readonly type: 'literal'; readonly value: ExpressionValue }
    | { readonly type: 'ref'; readonly title: string; readonly field: string }
    | { readonly type: 'not'; readonly operand: ConditionAst }
    | {
          readonly type: 'and' | 'or';
          readonly left: ConditionAst;
          readonly right: ConditionAst;
      }
    | {
          readonly type: 'compare';
          readonly operator: ComparisonOperator;
          readonly left: ConditionAst;
          readonly right: ConditionAst;
      };

const REF = /@([^@.\r\n]+?)\.([a-z][A-Za-z0-9_]*)/y;
const NUMBER = /-?(?:\d+(?:\.\d+)?|\.\d+)/y;
const WORD = /[A-Za-z_]+/y;
const OPERATORS: readonly ComparisonOperator[] = ['==', '!=', '>=', '<=', '>', '<'];
const WORDS = new Set(['and', 'or', 'not', 'true', 'false', 'null', 'contains']);

/** The tokens of an expression; throws `ConditionExpressionError` at the first it cannot read. */
function tokenize(text: string): Token[] {
    const tokens: Token[] = [];
    let at = 0;
    const matchAt = (pattern: RegExp): RegExpExecArray | null => {
        pattern.lastIndex = at;
        return pattern.exec(text);
    };
    while (at < text.length) {
        const char = text[at] ?? '';
        if (/\s/.test(char)) {
            at += 1;
            continue;
        }
        if (char === '(' || char === ')') {
            tokens.push({ type: 'paren', value: char });
            at += 1;
            continue;
        }
        const operator = OPERATORS.find((op) => text.startsWith(op, at));
        if (operator !== undefined) {
            tokens.push({ type: 'op', value: operator });
            at += operator.length;
            continue;
        }
        if (char === '@') {
            const ref = matchAt(REF);
            if (ref === null) {
                throw new ConditionExpressionError(`A reference at ${at + 1} is not @block.field.`);
            }
            tokens.push({ type: 'ref', title: (ref[1] ?? '').trim(), field: ref[2] ?? '' });
            at += ref[0].length;
            continue;
        }
        if (char === '"' || char === "'") {
            let value = '';
            let end = at + 1;
            for (; end < text.length && text[end] !== char; end += 1) {
                if (text[end] === '\\') end += 1;
                value += text[end] ?? '';
            }
            if (end >= text.length) {
                throw new ConditionExpressionError(`A string at ${at + 1} is not closed.`);
            }
            tokens.push({ type: 'string', value });
            at = end + 1;
            continue;
        }
        const number = matchAt(NUMBER);
        if (number !== null) {
            tokens.push({ type: 'number', value: Number(number[0]) });
            at += number[0].length;
            continue;
        }
        const word = matchAt(WORD);
        if (word !== null && word[0].toLowerCase() === 'contains') {
            tokens.push({ type: 'op', value: 'contains' });
            at += word[0].length;
            continue;
        }
        if (word !== null && WORDS.has(word[0].toLowerCase())) {
            tokens.push({ type: 'word', value: word[0].toLowerCase() });
            at += word[0].length;
            continue;
        }
        throw new ConditionExpressionError(
            `"${word?.[0] ?? char}" at ${at + 1} is not part of the expression language.`,
        );
    }
    return tokens;
}

/** Parses an expression; throws `ConditionExpressionError` when it is not well formed. */
export function parseConditionExpression(text: string): ConditionAst {
    const tokens = tokenize(text);
    let at = 0;
    const peek = (): Token | undefined => tokens[at];
    const isWord = (value: string) => {
        const token = peek();
        return token?.type === 'word' && token.value === value;
    };

    const parseValue = (): ConditionAst => {
        const token = peek();
        at += 1;
        if (token === undefined) throw new ConditionExpressionError('The expression ends early.');
        switch (token.type) {
            case 'number':
            case 'string':
                return { type: 'literal', value: token.value };
            case 'ref':
                return { type: 'ref', title: token.title, field: token.field };
            case 'word':
                if (token.value === 'true') return { type: 'literal', value: true };
                if (token.value === 'false') return { type: 'literal', value: false };
                if (token.value === 'null') return { type: 'literal', value: null };
                throw new ConditionExpressionError(`"${token.value}" needs a value before it.`);
            case 'paren': {
                if (token.value === ')') throw new ConditionExpressionError('A ")" is extra.');
                const inner = parseOr();
                const close = peek();
                if (close?.type !== 'paren' || close.value !== ')') {
                    throw new ConditionExpressionError('A "(" is not closed.');
                }
                at += 1;
                return inner;
            }
            case 'op':
                throw new ConditionExpressionError(`"${token.value}" needs a value before it.`);
        }
    };
    const parseComparison = (): ConditionAst => {
        const left = parseValue();
        const token = peek();
        if (token?.type !== 'op') return left;
        at += 1;
        return { type: 'compare', operator: token.value, left, right: parseValue() };
    };
    const parseNot = (): ConditionAst => {
        if (isWord('not')) {
            at += 1;
            return { type: 'not', operand: parseNot() };
        }
        return parseComparison();
    };
    const parseAnd = (): ConditionAst => {
        let left = parseNot();
        while (isWord('and')) {
            at += 1;
            left = { type: 'and', left, right: parseNot() };
        }
        return left;
    };
    function parseOr(): ConditionAst {
        let left = parseAnd();
        while (isWord('or')) {
            at += 1;
            left = { type: 'or', left, right: parseAnd() };
        }
        return left;
    }

    if (tokens.length === 0) throw new ConditionExpressionError('The expression is empty.');
    const ast = parseOr();
    if (at < tokens.length) {
        throw new ConditionExpressionError('Something follows the end of the expression.');
    }
    return ast;
}

/** Whether a value counts as true for `and`, `or`, `not` and the condition's answer. */
export function isTruthy(value: ExpressionValue): boolean {
    if (value === null || value === false || value === 0 || value === '') return false;
    if (Array.isArray(value)) return value.length > 0;
    return true;
}

/** The number a value stands for, or null: a number, or a string that is one. */
function numberOf(value: ExpressionValue): number | null {
    if (typeof value === 'number') return Number.isFinite(value) ? value : null;
    if (typeof value === 'string' && value.trim() !== '') {
        const number = Number(value.trim());
        return Number.isFinite(number) ? number : null;
    }
    return null;
}

function equal(left: ExpressionValue, right: ExpressionValue): boolean {
    const [a, b] = [numberOf(left), numberOf(right)];
    if (a !== null && b !== null && (typeof left === 'number' || typeof right === 'number')) {
        return a === b;
    }
    return JSON.stringify(left) === JSON.stringify(right);
}

/** Whether a list holds a value, or a string another; strings without regard to case. */
function contains(left: ExpressionValue, right: ExpressionValue): boolean {
    const folded = (value: ExpressionValue) =>
        typeof value === 'string' ? value.trim().toLowerCase() : value;
    if (Array.isArray(left)) return left.some((item) => equal(folded(item), folded(right)));
    if (typeof left === 'string' && typeof right === 'string') {
        return left.toLowerCase().includes(right.toLowerCase());
    }
    if (left === null) return false;
    throw new ConditionExpressionError(
        `${JSON.stringify(left)} is not a list or a text, so "contains" cannot look into it.`,
    );
}

function compare(operator: ComparisonOperator, left: ExpressionValue, right: ExpressionValue) {
    if (operator === 'contains') return contains(left, right);
    if (operator === '==') return equal(left, right);
    if (operator === '!=') return !equal(left, right);
    const [a, b] = [numberOf(left), numberOf(right)];
    let order: number;
    if (a !== null && b !== null) order = a - b;
    else if (typeof left === 'string' && typeof right === 'string') {
        order = left < right ? -1 : left > right ? 1 : 0;
    } else {
        throw new ConditionExpressionError(
            `${JSON.stringify(left)} and ${JSON.stringify(right)} cannot be compared with ${operator}.`,
        );
    }
    if (operator === '>') return order > 0;
    if (operator === '>=') return order >= 0;
    if (operator === '<') return order < 0;
    return order <= 0;
}

/**
 * The value of a reference: `undefined` when the block has not handed that field on, which
 * makes the expression fail.
 */
export type RefResolver = (title: string, field: string) => ExpressionValue | undefined;

/** Works a parsed expression out; throws `ConditionExpressionError` on a value it lacks. */
export function evaluateConditionAst(ast: ConditionAst, resolve: RefResolver): ExpressionValue {
    switch (ast.type) {
        case 'literal':
            return ast.value;
        case 'ref': {
            const value = resolve(ast.title, ast.field);
            if (value === undefined) {
                throw new ConditionExpressionError(
                    `@${ast.title}.${ast.field} has no value on this ticket.`,
                );
            }
            return value;
        }
        case 'not':
            return !isTruthy(evaluateConditionAst(ast.operand, resolve));
        case 'and':
            return (
                isTruthy(evaluateConditionAst(ast.left, resolve)) &&
                isTruthy(evaluateConditionAst(ast.right, resolve))
            );
        case 'or':
            return (
                isTruthy(evaluateConditionAst(ast.left, resolve)) ||
                isTruthy(evaluateConditionAst(ast.right, resolve))
            );
        case 'compare':
            return compare(
                ast.operator,
                evaluateConditionAst(ast.left, resolve),
                evaluateConditionAst(ast.right, resolve),
            );
    }
}

/**
 * Whether a condition's expression is true for the values its references name; throws
 * `ConditionExpressionError` when it is not well formed or a value is missing.
 */
export function evaluateCondition(expression: string, resolve: RefResolver): boolean {
    return isTruthy(evaluateConditionAst(parseConditionExpression(expression), resolve));
}
