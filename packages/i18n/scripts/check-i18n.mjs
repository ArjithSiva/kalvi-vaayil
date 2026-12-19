import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const localesDir = join(__dirname, '..', 'locales');

function loadLocale(code) {
  const raw = readFileSync(join(localesDir, `${code}.json`), 'utf8');
  return JSON.parse(raw);
}

function flattenEntries(obj, prefix = '') {
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v !== null && typeof v === 'object' && !Array.isArray(v)) {
      Object.assign(out, flattenEntries(v, key));
    } else {
      out[key] = v;
    }
  }
  return out;
}

function extractVars(value) {
  const matches = value.match(/\{\{([^}]+)\}\}/g) ?? [];
  return [...new Set(matches.map((m) => m.slice(2, -2).trim()))].sort();
}

const en = flattenEntries(loadLocale('en'));
const ta = flattenEntries(loadLocale('ta'));

const enKeys = Object.keys(en);
const taKeys = Object.keys(ta);

const missingInTa = enKeys.filter((k) => !Object.prototype.hasOwnProperty.call(ta, k));
const missingInEn = taKeys.filter((k) => !Object.prototype.hasOwnProperty.call(en, k));

const emptyValues = [];
const varMismatches = [];

for (const key of enKeys) {
  const enVal = en[key];
  if (typeof enVal !== 'string' || enVal.trim().length === 0) {
    emptyValues.push(`en:${key}`);
  }
  if (Object.prototype.hasOwnProperty.call(ta, key)) {
    const taVal = ta[key];
    if (typeof taVal !== 'string' || taVal.trim().length === 0) {
      emptyValues.push(`ta:${key}`);
    } else {
      const enVars = extractVars(enVal);
      const taVars = extractVars(taVal);
      if (enVars.join(',') !== taVars.join(',')) {
        varMismatches.push({ key, enVars, taVars });
      }
    }
  }
}

for (const key of missingInEn) {
  const taVal = ta[key];
  if (typeof taVal !== 'string' || taVal.trim().length === 0) {
    emptyValues.push(`ta:${key}`);
  }
}

let failed = false;
if (missingInTa.length > 0) {
  failed = true;
  console.error(`Missing in ta.json (${missingInTa.length}):`, missingInTa.slice(0, 20));
}
if (missingInEn.length > 0) {
  failed = true;
  console.error(`Missing in en.json (${missingInEn.length}):`, missingInEn.slice(0, 20));
}
if (emptyValues.length > 0) {
  failed = true;
  console.error(`Empty values (${emptyValues.length}):`, emptyValues.slice(0, 20));
}
if (varMismatches.length > 0) {
  failed = true;
  console.error(`Interpolation variable mismatches (${varMismatches.length}):`, varMismatches.slice(0, 20));
}

if (failed) {
  process.exit(1);
}

console.log(`i18n parity OK: ${enKeys.length} leaf keys in en.json and ta.json.`);
