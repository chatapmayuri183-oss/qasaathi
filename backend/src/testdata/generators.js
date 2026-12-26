// Fictional test data. Emails use reserved example domains and card numbers are the public test numbers,
// so nothing generated here belongs to a real person or a real card.
import { Faker, base, en, en_GB, en_IN, en_US } from '@faker-js/faker';

export const LOCALES = { en_IN: [en_IN, en, base], en_US: [en_US, en, base], en_GB: [en_GB, en, base] };
const DOMAINS = ['example.com', 'example.org', 'example.net', 'test.example'];
const TEST_CARDS = [
  ['Visa', '4111111111111111'], ['Visa', '4012888888881881'], ['Mastercard', '5555555555554444'],
  ['Mastercard', '5105105105105100'], ['American Express', '378282246310005'], ['Discover', '6011111111111117'],
];
const two = (n) => String(n).padStart(2, '0');

function phone(f, locale) {
  if (locale === 'en_IN') return `+91 ${f.helpers.arrayElement(['6', '7', '8', '9'])}${f.string.numeric(4)} ${f.string.numeric(5)}`;
  if (locale === 'en_GB') return `+44 7${f.string.numeric(3)} ${f.string.numeric(6)}`;
  return `+1 (${f.number.int({ min: 2, max: 9 })}${f.string.numeric(2)}) ${f.number.int({ min: 2, max: 9 })}${f.string.numeric(2)}-${f.string.numeric(4)}`;
}
function strongPassword(f) {
  const pick = (set, n) => Array.from({ length: n }, () => f.helpers.arrayElement([...set]));
  return f.helpers.shuffle([...pick('ABCDEFGHJKLMNPQRSTUVWXYZ', 3), ...pick('abcdefghijkmnopqrstuvwxyz', 5), ...pick('23456789', 2), ...pick('!@#$%&*?', 2)]).join('');
}

/** Each type: label, optional options, valid(f, opts, ctx), invalid list [value, reason] (function of opts). */
export const TYPES = {
  firstName: { label: 'First name', valid: (f, o, c) => c.person.firstName },
  lastName: { label: 'Last name', valid: (f, o, c) => c.person.lastName },
  fullName: { label: 'Full name', valid: (f, o, c) => `${c.person.firstName} ${c.person.lastName}`,
    invalid: () => [['', 'empty'], ['   ', 'only spaces'], ['A', 'too short'], ['X'.repeat(256), '256 characters'], ['<script>alert(1)</script>', 'HTML/script'], ["Robert'); DROP TABLE users;--", 'SQL characters'], ['12345', 'digits only']] },
  username: { label: 'Username', valid: (f, o, c) => f.internet.username({ firstName: c.person.firstName, lastName: c.person.lastName }).toLowerCase(),
    invalid: () => [['', 'empty'], ['ab', 'too short'], ['user name', 'contains a space'], ['user@name!', 'special characters'], ['u'.repeat(65), '65 characters']] },
  email: { label: 'Email', valid: (f, o, c) => f.internet.email({ firstName: c.person.firstName, lastName: c.person.lastName, provider: f.helpers.arrayElement(DOMAINS) }).toLowerCase(),
    invalid: () => [['plainaddress', 'missing @'], ['@example.com', 'missing local part'], ['user@', 'missing domain'], ['user@example', 'missing top-level domain'], ['user@@example.com', 'two @'], ['user name@example.com', 'space'], ['user@exa_mple.com', 'underscore in domain'], [`${'a'.repeat(65)}@example.com`, 'local part over 64 characters'], ['', 'empty']] },
  phone: { label: 'Phone', valid: (f, o, c) => phone(f, c.locale),
    invalid: () => [['12345', 'too short'], ['+91 00000 00000', 'invalid starting digit'], ['98765abcde', 'letters'], ['+91 98765 432109876', 'too long'], ['', 'empty']] },
  password: { label: 'Password (strong)', valid: (f) => strongPassword(f),
    invalid: () => [['short1!', 'under 8 characters'], ['alllowercase', 'no digit or capital'], ['12345678', 'digits only'], ['PASSWORD123', 'no lowercase'], ['', 'empty']] },
  street: { label: 'Street address', valid: (f) => f.location.streetAddress() },
  city: { label: 'City', valid: (f) => f.location.city() },
  state: { label: 'State / region', valid: (f) => f.location.state() },
  postalCode: { label: 'PIN / postal code', valid: (f, o, c) => (c.locale === 'en_IN' ? `${f.number.int({ min: 1, max: 8 })}${f.string.numeric(5)}` : f.location.zipCode()),
    invalid: (o, c) => (c.locale === 'en_IN' ? [['01234', '5 digits'], ['012345', 'starts with 0'], ['4110AB', 'letters'], ['1234567', '7 digits']] : [['ABCDE', 'letters only'], ['1', 'too short']]) },
  country: { label: 'Country', valid: (f, o, c) => ({ en_IN: 'India', en_US: 'United States', en_GB: 'United Kingdom' })[c.locale] },
  company: { label: 'Company', valid: (f) => f.company.name() },
  jobTitle: { label: 'Job title', valid: (f) => f.person.jobTitle() },
  integer: { label: 'Whole number', options: ['min', 'max'], valid: (f, o) => f.number.int({ min: num(o.min, 0), max: num(o.max, 100) }),
    invalid: (o) => [[num(o.min, 0) - 1, 'below minimum'], [num(o.max, 100) + 1, 'above maximum'], ['abc', 'not a number'], [1.5, 'not a whole number'], ['', 'empty']] },
  decimal: { label: 'Decimal number', options: ['min', 'max'], valid: (f, o) => f.number.float({ min: num(o.min, 0), max: num(o.max, 1000), fractionDigits: 2 }),
    invalid: (o) => [[num(o.min, 0) - 0.01, 'below minimum'], [num(o.max, 1000) + 0.01, 'above maximum'], ['12,34.5', 'bad format'], ['', 'empty']] },
  date: { label: 'Date (YYYY-MM-DD)', options: ['from', 'to'], valid: (f, o) => f.date.between({ from: o.from || '2020-01-01', to: o.to || '2026-12-31' }).toISOString().slice(0, 10),
    invalid: () => [['2026-02-30', 'day does not exist'], ['2026-13-01', 'month 13'], ['31/12/2026', 'wrong format'], ['', 'empty'], ['tomorrow', 'not a date']] },
  dob: { label: 'Date of birth (18–80 years)', valid: (f) => f.date.birthdate({ mode: 'age', min: 18, max: 80 }).toISOString().slice(0, 10),
    invalid: () => [[new Date(Date.now() + 86_400_000).toISOString().slice(0, 10), 'in the future'], [new Date(Date.now() - 17 * 365 * 86_400_000).toISOString().slice(0, 10), 'under 18'], ['1800-01-01', 'unrealistic age']] },
  boolean: { label: 'True / false', valid: (f) => f.datatype.boolean() },
  uuid: { label: 'UUID', valid: (f) => f.string.uuid(), invalid: () => [['1234', 'too short'], ['zzzzzzzz-zzzz-zzzz-zzzz-zzzzzzzzzzzz', 'not hexadecimal']] },
  url: { label: 'URL', valid: (f) => `https://${f.helpers.arrayElement(DOMAINS)}/${f.lorem.slug(2)}`,
    invalid: () => [['example.com', 'missing scheme'], ['htp://example.com', 'bad scheme'], ['https://', 'missing host'], ['javascript:alert(1)', 'dangerous scheme']] },
  ipv4: { label: 'IPv4 address', valid: (f) => f.internet.ipv4(), invalid: () => [['256.1.1.1', 'octet over 255'], ['1.2.3', 'three octets'], ['a.b.c.d', 'letters']] },
  cardNumber: { label: 'Card number (test numbers)', valid: (f, o, c) => c.card[1],
    invalid: () => [['4111111111111112', 'fails checksum'], ['411111111111', 'too short'], ['4111-1111-1111-111a', 'letters'], ['', 'empty']] },
  cardBrand: { label: 'Card brand', valid: (f, o, c) => c.card[0] },
  cardExpiry: { label: 'Card expiry (MM/YY)', valid: (f) => `${two(f.number.int({ min: 1, max: 12 }))}/${two((new Date().getFullYear() % 100) + f.number.int({ min: 1, max: 6 }))}`,
    invalid: () => [['13/30', 'month 13'], [`${two(new Date().getMonth() + 1)}/${two((new Date().getFullYear() % 100) - 1)}`, 'expired'], ['1/2030', 'wrong format']] },
  cvv: { label: 'CVV', valid: (f) => f.string.numeric(3), invalid: () => [['12', 'too short'], ['12a', 'letter'], ['', 'empty']] },
  sentence: { label: 'Sentence', valid: (f) => f.lorem.sentence() },
  paragraph: { label: 'Paragraph', valid: (f) => f.lorem.paragraph() },
  oneOf: { label: 'One of a list', options: ['values'], valid: (f, o) => f.helpers.arrayElement(list(o.values)),
    invalid: () => [['not-in-list', 'not an allowed value'], ['', 'empty']] },
  sequence: { label: 'Sequence (1, 2, 3…)', options: ['start'], valid: (f, o, c) => num(o.start, 1) + c.index },
};

const num = (v, fallback) => (v === '' || v === undefined || v === null || Number.isNaN(Number(v)) ? fallback : Number(v));
const list = (v) => { const items = String(v || '').split(',').map((s) => s.trim()).filter(Boolean); return items.length ? items : ['A', 'B', 'C']; };

/**
 * fields: [{ name, type, variant: 'valid' | 'invalid' | 'mixed', options }]
 * Returns rows; adds "expected" and "invalidReason" columns when any field can be invalid.
 * The same seed always produces the same rows.
 */
export function generateRows({ fields, count, locale = 'en_IN', seed }) {
  const f = new Faker({ locale: LOCALES[locale] || LOCALES.en_IN });
  f.seed(seed);
  const tracksValidity = fields.some((x) => x.variant !== 'valid' && TYPES[x.type].invalid);
  const rows = [];
  for (let index = 0; index < count; index += 1) {
    const ctx = { index, locale, person: { firstName: f.person.firstName(), lastName: f.person.lastName() }, card: f.helpers.arrayElement(TEST_CARDS) };
    const row = {};
    const reasons = [];
    for (const field of fields) {
      const type = TYPES[field.type];
      const opts = field.options || {};
      const bad = type.invalid && (field.variant === 'invalid' || (field.variant === 'mixed' && f.number.float() < 0.3));
      if (bad) {
        const [value, reason] = f.helpers.arrayElement(type.invalid(opts, ctx));
        row[field.name] = value;
        reasons.push(`${field.name}: ${reason}`);
      } else {
        row[field.name] = type.valid(f, opts, ctx);
      }
    }
    if (tracksValidity) Object.assign(row, { expected: reasons.length ? 'invalid' : 'valid', invalidReason: reasons.join('; ') });
    rows.push(row);
  }
  return rows;
}

/** Boundary value analysis for a numeric range or a text length range. */
export function boundaries({ kind, min, max, step = 1 }) {
  const lo = Number(min);
  const hi = Number(max);
  const decimals = String(step).split('.')[1]?.length || 0;
  const r = (v) => Number(v.toFixed(decimals));
  const mid = r(lo + Math.floor((hi - lo) / 2 / step) * step);
  const points = [
    ['Just below minimum (min − 1)', r(lo - step), 'invalid'], ['Minimum', lo, 'valid'], ['Just above minimum (min + 1)', r(lo + step), 'valid'],
    ['Nominal (middle)', mid, 'valid'], ['Just below maximum (max − 1)', r(hi - step), 'valid'], ['Maximum', hi, 'valid'], ['Just above maximum (max + 1)', r(hi + step), 'invalid'],
  ];
  // Remove duplicates that appear when the range is very small.
  const seen = new Set();
  const unique = points.filter(([, v]) => !seen.has(v) && seen.add(v));
  if (kind === 'length') {
    return [...(lo > 0 ? [['Empty', '', 'invalid', 0]] : []), ...unique.filter(([, v]) => v >= 0)]
      .map(([labelText, length, expected, forced]) => {
        const n = forced ?? length;
        return { label: labelText, length: n, value: 'a'.repeat(n), expected };
      });
  }
  return unique.map(([labelText, value, expected]) => ({ label: labelText, value, expected }));
}
