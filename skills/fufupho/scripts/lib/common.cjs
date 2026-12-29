'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');

function check(test, why) {
  if (!test) throw new Error(why);
}

function object(v, where) {
  check(v != null && typeof v === 'object' && !Array.isArray(v), where + ' must be an object');
  return v;
}

function fields(v, allowed, where) {
  object(v, where);
  for (const key of Object.keys(v)) {
    check(allowed.includes(key), 'Unknown ' + where + ' field: ' + key);
  }
  return v;
}

function number(v, lo, hi, name = 'value', integer = false) {
  check(
    Number.isFinite(v) && v >= lo && v <= hi && (!integer || Number.isInteger(v)),
    name + ' must be ' + (integer ? 'an integer ' : '') + 'in [' + lo + ', ' + hi + ']',
  );
  return v;
}

function array(a, length, name) {
  check(Array.isArray(a) && a.length === length, name + ' requires ' + length + ' entries');
  return a;
}

function sha(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function readFile(file, limit = 256 * 1024 * 1024) {
  check(typeof file === 'string' && file.length > 0, 'Missing file path');
  const st = fs.statSync(file);
  check(
    st.isFile() && st.size > 0 && st.size <= limit,
    'Expected a regular, nonempty file within size limit',
  );
  return fs.readFileSync(file);
}

function readJSON(file) {
  return JSON.parse(
    readFile(file, 8 * 1024 * 1024)
      .toString('utf8')
      .replace(/^\uFEFF/, ''),
  );
}

// Plans may reference only local, relative files below their own directory.
// Resolve symlinks as well, never fetch a URL or run a recipe as executable code.
function asset(root, name) {
  check(
    typeof name === 'string' &&
      name.trim().length &&
      !/[:\0]/.test(name) &&
      !path.isAbsolute(name) &&
      !/^[\\/]/.test(name) &&
      !name.split(/[\\/]/).includes('..'),
    'Use a local file below the recipe folder',
  );
  const realRoot = fs.realpathSync(root);
  const target = fs.realpathSync(path.resolve(realRoot, name));
  const relative = path.relative(realRoot, target);
  check(
    relative &&
      relative !== '..' &&
      !relative.startsWith('..' + path.sep) &&
      !path.isAbsolute(relative),
    'Asset escapes the recipe folder',
  );
  return target;
}

function outputDir(dir) {
  check(dir, 'Use --out with a new directory');
  const out = path.resolve(dir);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  try {
    fs.mkdirSync(out);
  } catch (err) {
    if (err.code === 'EEXIST')
      throw new Error('Output already exists. Choose a new version directory.');
    throw err;
  }
  return out;
}

function save(dir, name, data) {
  fs.writeFileSync(path.join(dir, name), data, { flag: 'wx' });
}

function json(dir, name, data) {
  save(dir, name, JSON.stringify(data, null, 2) + '\n');
}

function smooth(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

const clamp = (x, max = 1) => Math.max(0, Math.min(max, x));
const lerp = (a, b, t) => a + (b - a) * t;
module.exports = {
  check,
  object,
  fields,
  array,
  number,
  sha,
  readFile,
  readJSON,
  asset,
  outputDir,
  save,
  json,
  smooth,
  clamp,
  lerp,
};
