/**
 * Reads one JavaScript literal (object, array, string, number, `!0`, `void 0`) out of a bundle
 * without running it. Anything else, such as a variable name, becomes `undefined`.
 *
 * With `calls`, a call of a named function is kept as `{ $call: name, args }` instead of failing, so
 * that a configuration can point to a table defined elsewhere, and the bundler's helper for a key
 * written twice, `(0,x.A)(object, "key", value)`, gives the object with that key.
 */
export type Literal =
  string | number | boolean | null | undefined | Literal[] | { [key: string]: Literal };

const ESCAPES: Record<string, string> = { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f', v: '\v' };

export function readLiteral(
  source: string,
  start: number,
  { calls = false } = {},
): { value: Literal; end: number } {
  let i = start;
  const fail = (what: string): never => {
    throw new Error(`${what} at ${i}: ${source.slice(i, i + 40)}`);
  };
  const space = () => {
    while (/\s/.test(source[i] ?? '')) i++;
  };

  const string = (): string => {
    const quote = source[i++]!;
    let out = '';
    for (;;) {
      const c = source[i++];
      if (c === undefined) fail('unterminated string');
      if (c === quote) return out;
      if (c !== '\\') {
        if (quote === '`' && c === '$' && source[i] === '{') fail('template expression');
        out += c;
        continue;
      }
      const e = source[i++]!;
      if (e === 'u') {
        const braced = /^\{([0-9a-fA-F]+)\}/.exec(source.slice(i, i + 10));
        const hex = braced?.[1] ?? source.slice(i, i + 4);
        i += braced ? braced[0].length : 4;
        out += String.fromCodePoint(parseInt(hex, 16));
      } else if (e === 'x') {
        out += String.fromCharCode(parseInt(source.slice(i, i + 2), 16));
        i += 2;
      } else if (e !== '\n') out += ESCAPES[e] ?? e;
    }
  };

  const args = (): Literal[] => {
    const out: Literal[] = [];
    i++;
    for (;;) {
      space();
      if (source[i] === ')') {
        i++;
        return out;
      }
      out.push(value());
      space();
      if (source[i] === ',') i++;
      else if (source[i] !== ')') fail('arguments');
    }
  };

  const value = (): Literal => {
    space();
    const c = source[i];
    if (calls && c === '(') {
      const helper = /^\(0,[\w$]+\.A\)(?=\()/.exec(source.slice(i, i + 40));
      if (!helper) fail('call');
      i += helper![0].length;
      const [target, key, v] = args();
      if (!target || typeof target !== 'object' || Array.isArray(target) || typeof key !== 'string')
        return fail('object helper');
      return { ...target, [key]: v };
    }
    if (c === '`' || c === '"' || c === "'") return string();
    if (c === '{') {
      const out: { [key: string]: Literal } = {};
      i++;
      for (;;) {
        space();
        if (source[i] === '}') {
          i++;
          return out;
        }
        if (source.startsWith('...', i)) {
          i += 3;
          value(); // a spread of a variable: its fields are not known here
        } else {
          const key = /["'`]/.test(source[i]!) ? string() : /^[\w$]+/.exec(source.slice(i, i + 80));
          if (!key) fail('object key');
          if (typeof key !== 'string') i += key![0].length;
          space();
          if (source[i] === ':') {
            i++;
            out[typeof key === 'string' ? key : key![0]] = value();
          }
        }
        space();
        if (source[i] === ',') i++;
        else if (source[i] !== '}') fail('object');
      }
    }
    if (c === '[') {
      const out: Literal[] = [];
      i++;
      for (;;) {
        space();
        if (source[i] === ']') {
          i++;
          return out;
        }
        if (source[i] === ',') {
          i++; // a hole in the array
          continue;
        }
        if (source.startsWith('...', i)) {
          i += 3;
          value();
        } else out.push(value());
        space();
        if (source[i] === ',') i++;
        else if (source[i] !== ']') fail('array');
      }
    }
    const word = /^(?:!0|!1|void 0|-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?|[\w$.]+)/i.exec(
      source.slice(i, i + 80),
    )?.[0];
    if (!word) return fail('value');
    i += word.length;
    if (word === '!0' || word === 'true') return true;
    if (word === '!1' || word === 'false') return false;
    if (word === 'null') return null;
    if (calls && source[i] === '(') return { $call: word, args: args() };
    return /^-?[\d.]/.test(word) ? Number(word) : undefined;
  };

  const v = value();
  return { value: v, end: i };
}
