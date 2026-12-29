'use strict';
const test = require('node:test');
const {
  assert,
  tmp,
  fs,
  cli,
  fixture,
  json,
  basePlan,
  synthetic,
  encode,
  decode,
  image,
} = require('./support.cjs');
const { register } = require('../skills/fufupho/scripts/lib/registration.cjs');
const annotation = {
  version: 1,
  view: [500, 300],
  pairs: [
    [20, 20, 140, 120],
    [425, 60, 950, 200],
    [80, 250, 260, 580],
  ],
  checks: [[360, 240, 820, 560]],
  marks: [
    { mode: 'edit', ellipse: [230, 160, 48, 35] },
    { mode: 'protect', rect: [190, 155, 80, 5] },
  ],
};
test('map screenshot scale and crop, preserve protection separately and reject a mismatched check', () => {
  const frame = { width: 1200, height: 800, sourceSha256: 'digest' };
  const { draft, mapping } = register(frame, annotation);
  assert.deepEqual(mapping.scale, [2, 2]);
  assert.deepEqual(mapping.offset, [100, 80]);
  assert.deepEqual(draft.masks.edit[0].ellipse, [560, 400, 96, 70]);
  assert.deepEqual(draft.masks.lock[0].rect, [480, 390, 160, 10]);
  assert.equal(draft.text, 'review');
  assert.deepEqual(draft.steps, []);
  assert.throws(
    () => register(frame, { ...annotation, checks: [[360, 240, 801, 501]] }),
    /disagree/,
  );
  assert.throws(
    () => register(frame, { ...annotation, checks: [annotation.pairs[0]] }),
    /separate/,
  );
  assert.throws(() =>
    register(frame, { ...annotation, marks: [{ mode: 'edit', rect: [490, 20, 100, 10] }] }),
  );
});
test('CLI locate never applies a draft, and gives a bound mask plus a map report', async (t) => {
  const p = tmp(t);
  const an = {
    ...annotation,
    view: [600, 400],
    pairs: [
      [22, 12, 22, 12],
      [500, 101, 500, 101],
      [85, 211, 85, 211],
    ],
    checks: [[90, 70, 90, 70]],
  };
  json(p('a.json'), an);
  await cli.main(['locate', fixture('coffee'), p('a.json'), '--out', p('map')]);
  const plan = JSON.parse(fs.readFileSync(p('map', 'recipe.draft.json'), 'utf8'));
  assert.ok(fs.existsSync(p('map', 'protected.png')));
  assert.ok(!fs.existsSync(p('map', 'master.png')));
  assert.equal(plan.source.width, 600);
  assert.ok(plan.source.sha256);
  await assert.rejects(
    cli.main(['apply', fixture('coffee'), p('map', 'recipe.draft.json'), '--out', p('render')]),
  );
});
test('file masks and small approved replacements replay without the original asset directory', async (t) => {
  const p = tmp(t);
  const f = synthetic(200, 200),
    piece = synthetic(50, 50);
  const mask = Buffer.alloc(200 * 200);
  for (let j = 21; j < 35; j++) mask.fill(255, 200 * j + 22, 200 * j + 36);
  fs.writeFileSync(p('a.png'), await encode(f));
  fs.writeFileSync(p('piece.png'), await encode(piece));
  fs.writeFileSync(p('mask.png'), await image.maskPng(mask, 200, 200));
  const plan = basePlan(
    f,
    [{ op: 'patch', file: 'piece.png', at: [13, 12], feather: 4 }],
    [{ png: 'mask.png' }],
  );
  json(p('p.json'), plan);
  const result = await cli.main([
    'apply',
    p('a.png'),
    p('p.json'),
    '--out',
    p('v1'),
    '--allow-patch',
  ]);
  fs.unlinkSync(p('piece.png'));
  fs.unlinkSync(p('mask.png'));
  const replay = await cli.main([
    'apply',
    p('a.png'),
    p('v1', 'recipe.json'),
    '--out',
    p('v2'),
    '--allow-patch',
  ]);
  assert.equal(result.sha256, replay.sha256);
  assert.deepEqual((await decode(result.master)).pixels, (await decode(replay.master)).pixels);
});
