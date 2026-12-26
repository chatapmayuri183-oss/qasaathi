import { Validator } from '@cfworker/json-schema';

export const getPath = (obj, path) => path.replace(/^\$\.?/, '').split(/[.[\]]+/).filter(Boolean)
  .reduce((node, key) => (node != null && Object.hasOwn(Object(node), key) ? node[key] : undefined), obj);

// User-supplied regexes could freeze the server (ReDoS).
const hasRegex = (node) => node && typeof node === 'object' &&
  Object.entries(node).some(([k, v]) => k === 'pattern' || k === 'patternProperties' || hasRegex(v));

function check({ type, path = '', expected = '' }, response, json) {
  switch (type) {
    case 'status': return [response.status === Number(expected), `Status is ${expected}`, `got ${response.status}`];
    case 'time': return [response.durationMs < Number(expected), `Response time under ${expected} ms`, `took ${response.durationMs} ms`];
    case 'contains': return [response.body.includes(expected), `Body contains "${expected}"`, 'text not found'];
    case 'json': {
      const actual = getPath(json, path);
      const printed = typeof actual === 'string' ? actual : JSON.stringify(actual);
      return [printed === expected, `${path} equals ${expected}`, `got ${printed}`];
    }
    case 'schema': {
      let schema;
      try { schema = JSON.parse(expected); } catch { return [false, 'Matches JSON Schema', 'schema is not valid JSON']; }
      if (hasRegex(schema)) return [false, 'Matches JSON Schema', '"pattern" keywords are not supported'];
      if (json === undefined) return [false, 'Matches JSON Schema', 'body is not JSON'];
      try {
        const result = new Validator(schema, '2020-12', false).validate(json);
        const why = result.errors.map((e) => `${e.instanceLocation}: ${e.error}`).slice(-3).join('; ');
        return [result.valid, 'Matches JSON Schema', why];
      } catch (e) { return [false, 'Matches JSON Schema', e.message]; }
    }
    default: return [false, type, 'unknown assertion'];
  }
}

export function runAssertions(assertions, response) {
  let json;
  try { json = JSON.parse(response.body); } catch { json = undefined; }
  return assertions.map((a) => {
    const [passed, label, detail] = check(a, response, json);
    return { passed, label, detail: passed ? '' : detail };
  });
}
