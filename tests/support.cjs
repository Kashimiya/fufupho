'use strict';
const fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path');
const assert = require('node:assert/strict');
const cli = require('../skills/fufupho/scripts/fufupho.cjs');
const image = require('../skills/fufupho/scripts/lib/image.cjs');
const engine = require('../skills/fufupho/scripts/lib/engine.cjs');
const masks = require('../skills/fufupho/scripts/lib/mask.cjs');
const { sharp, decode, encode } = image;
const fixture = (name) => path.resolve(__dirname, '../examples/fixtures', name + '.png');
function tmp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fufupho-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return (...names) => path.join(dir, ...names);
}
function json(file, obj) {
  fs.writeFileSync(file, JSON.stringify(obj, null, 2));
}
function synthetic(width = 72, height = 50, depth = 8, channels = 3) {
  const max = 2 ** depth - 1,
    ctor = depth === 8 ? Uint8Array : Uint16Array;
  const pixels = new ctor(width * height * channels);
  for (let y = 0, p = 0; y < height; y++)
    for (let x = 0; x < width; x++, p += channels) {
      for (let c = 0; c < 3; c++)
        pixels[p + c] =
          Math.round(max * (0.1 + c * 0.08 + (0.15 * y) / height + (0.44 * x) / width)) +
          ((x * y) % 7);
      if (channels === 4) pixels[p + 3] = x < 8 ? 0 : x < 13 ? Math.floor(max * 0.6) : max;
    }
  return { width, height, depth, channels, pixels, max, tags: [], colorId: null };
}
const basePlan = (frame, steps, shapes) => ({
  version: 1,
  source: { width: frame.width, height: frame.height },
  scope: 'edit',
  text: 'none',
  masks: { edit: shapes || [{ rect: [18, 11, 23, 24] }] },
  steps,
});
async function apply(frame, plan, opts = {}) {
  const zones = await engine.validate(frame, plan, opts.root || '.', opts);
  const { edited } = await engine.render(frame, plan, opts.root || '.', zones);
  const output = await decode(await encode(edited), { master: true });
  const stats = engine.audit(frame, output, zones);
  assert.ok(stats.ok);
  assert.deepEqual(output.pixels, edited.pixels);
  assert.equal(stats.outsideChanged + stats.protectedChanged + stats.alphaChanged, 0);
  return { zones, output, stats };
}
module.exports = {
  fs,
  path,
  assert,
  cli,
  image,
  engine,
  masks,
  sharp,
  decode,
  encode,
  fixture,
  tmp,
  json,
  synthetic,
  basePlan,
  apply,
};
