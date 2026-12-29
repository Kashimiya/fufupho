'use strict';
const test = require('node:test');
const { assert, engine, masks, sharp, tmp, synthetic, basePlan, apply } = require('./support.cjs');

test('shape combinations use pixel centres and inward feathering', async () => {
  const a = await masks.raster(
    [{ rect: [2, 1, 5, 6] }, { rect: [4, 3, 1, 1], subtract: true }],
    9,
    8,
    '.',
  );
  const bounds = masks.box(a, 9, 8);
  assert.equal(bounds.count, 29);
  assert.deepEqual(bounds.rect, [2, 1, 5, 6]);
  assert.equal(a[3 * 9 + 4], 0);
  const f = masks.inward(a, 9, bounds, 4);
  assert.ok(f(2, 2) > 0 && f(2, 2) < f(3, 5));
  assert.ok(f(3, 3) < f(3, 5));
  const b = await masks.raster(
    [
      {
        polygon: [
          [1, 1],
          [7, 1],
          [7, 7],
          [1, 7],
        ],
      },
    ],
    9,
    8,
    '.',
  );
  assert.deepEqual(b, await masks.raster([{ rect: [1, 1, 6, 6] }], 9, 8, '.'));
  const c = await masks.raster([{ stroke: [[4, 4]], radius: 2 }], 9, 8, '.');
  assert.deepEqual(c, await masks.raster([{ ellipse: [4, 4, 2, 2] }], 9, 8, '.'));
});

test('no leaked colour in protected text, margins or alpha for curved masks', async () => {
  const frame = synthetic(200, 114, 8, 4);
  const plan = basePlan(
    frame,
    [
      { op: 'tone', ev: 0.6, feather: 8 },
      { op: 'detail', radius: 3, amount: 0.7, mask: 'small' },
    ],
    [{ ellipse: [79, 51, 78, 46] }, { rect: [90, 49, 52, 24], subtract: true }],
  );
  plan.text = 'protected';
  plan.protect = ['text'];
  plan.masks.text = [
    {
      stroke: [
        [18, 8],
        [52, 63],
        [132, 63],
      ],
      radius: 10,
    },
  ];
  plan.masks.small = [
    {
      polygon: [
        [25, 15],
        [89, 22],
        [190, 103],
      ],
    },
  ];
  const { output, stats } = await apply(frame, plan);
  assert.ok(stats.changed > 2200);
  for (let y = 0; y < 114; y++)
    for (let x = 0; x < 200; x++) {
      const inText = x >= 51 && x <= 131 && y >= 53 && y <= 72;
      if (x < 8 || inText || x >= 157 || y < 5 || (x >= 90 && x <= 141 && y >= 49 && y <= 72)) {
        const p = (200 * y + x) * 4;
        for (let c = 0; c < 4; c++) assert.equal(output.pixels[p + c], frame.pixels[p + c]);
      }
    }
});

test('lock the whole page, including the punctuation, even under a global curve', async () => {
  const frame = synthetic();
  const plan = basePlan(frame, [
    {
      op: 'curve',
      rgb: [
        [0, 0],
        [84, 130],
        [255, 246],
      ],
      feather: 5,
    },
  ]);
  plan.scope = 'all';
  plan.masks = { page: [{ rect: [22, 0, 41, 50] }] };
  plan.text = 'protected';
  plan.protect = ['page'];
  const { output, stats } = await apply(frame, plan);
  assert.ok(stats.changed > 100);
  for (let y = 0; y < 50; y++) {
    const i = (72 * y + 22) * 3;
    assert.deepEqual(frame.pixels.subarray(i, i + 41 * 3), output.pixels.subarray(i, i + 41 * 3));
  }
});

test('strict bitmap masks accept 0/255 only and do not allow traversal', async (t) => {
  const p = tmp(t),
    d = Buffer.alloc(60 * 70);
  d.fill(255, 120, 180);
  const save = async (f) =>
    sharp(d, { raw: { width: 60, height: 70, channels: 1 } })
      .toColourspace('b-w')
      .png()
      .toFile(p(f));
  await save('mask.png');
  assert.deepEqual(await masks.raster([{ png: 'mask.png' }], 60, 70, p()), d);
  d[100] = 93;
  await save('soft.png');
  await assert.rejects(masks.raster([{ png: 'soft.png' }], 60, 70, p()), /pure black/);
  await assert.rejects(masks.raster([{ png: 'mask.png' }], 61, 70, p()), /upright/);
  for (const name of [
    '../test.png',
    'https://example.invalid/x.png',
    'C:\\a.png',
    '/tmp/mask.png',
  ]) {
    await assert.rejects(masks.raster([{ png: name }], 60, 70, p()), /local file/);
  }
});

test('misspellings, mask omissions and wrong bases cannot silently broaden scope', async () => {
  const f = synthetic(),
    p = basePlan(f, [{ op: 'tone', ev: 1 }]);
  const invalid = [
    { ...p, scope: 'missing' },
    { ...p, text: null },
    { ...p, text: 'protected' },
    { ...p, version: 2 },
    { ...p, protcet: ['page'] },
    { ...p, protect: ['unknown'] },
    { ...p, source: { width: 73, height: 50 } },
    { ...p, source: { ...p.source, sha256: 'changed' } },
    { ...p, steps: [{ op: 'delete' }] },
    { ...p, steps: [{ op: 'tone', ev: 0.1, alpha: 0.6 }] },
    { ...p, steps: [{ op: 'tone', mask: 'other', ev: 0.1 }] },
    { ...p, masks: { edit: [{ rect: [-1, 22, 3, 3] }] } },
    { ...p, masks: { edit: [{ ellipse: [34, 22, 5, -1] }] } },
    { ...p, masks: { edit: [{ rect: [0, 0, 72, 50] }] } },
    { ...p, protect: ['edit'] },
    { ...p, masks: { ...p.masks, forgotten: [{ rect: [25, 23, 4, 3] }] } },
    { ...p, scope: 'all', masks: {}, steps: [{ op: 'surface' }] },
    {
      ...p,
      steps: [
        {
          op: 'curve',
          red: [
            [0, 255],
            [255, 0],
          ],
        },
      ],
    },
    { ...p, steps: [{ op: 'tone', contrast: 1234 }] },
  ];
  for (const recipe of invalid)
    await assert.rejects(engine.validate(f, recipe, '.', { preflight: true }));
});

test('independent audit rejects one changed sample outside the selected step or in alpha', async () => {
  const f = synthetic(72, 50, 8, 4),
    p = basePlan(f, [{ op: 'tone', ev: 1, mask: 'dot' }]);
  p.protect = ['text'];
  p.masks.text = [{ rect: [27, 18, 3, 5] }];
  p.masks.dot = [{ rect: [25, 15, 9, 10] }];
  const { output, zones } = await apply(f, p);
  output.pixels[4 * (20 * 72 + 28)] += 1;
  output.pixels[4 * (14 * 72 + 19) + 2]++;
  output.pixels[4 * (16 * 72 + 27) + 3]--;
  const r = engine.audit(f, output, zones);
  assert.equal(r.ok, false);
  assert.equal(r.outsideChanged, 2);
  assert.equal(r.protectedChanged, 1);
  assert.equal(r.alphaChanged, 1);
});
