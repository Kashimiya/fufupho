'use strict';
const test = require('node:test');
const { assert, synthetic, basePlan, apply } = require('./support.cjs');

test('a protected slanted frame guides sampling on its tangent', async () => {
  const f = synthetic(190, 160);
  const rail = (x) => 48 + x * 0.4;
  for (let y = 0; y < f.height; y++)
    for (let x = 0; x < f.width; x++) {
      const distance = y + 0.5 - rail(x + 0.5),
        j = (y * f.width + x) * 3;
      f.pixels.set(
        Math.abs(distance) < 2.5 ? [10, 10, 12] : x < 95 ? [21, 68, 97] : [201, 149, 138],
        j,
      );
    }
  const op = {
    op: 'contour',
    axis: 'x',
    anchors: [
      [16, 95, 95],
      [75, 95, 79],
      [136, 95, 95],
    ],
    radius: 60,
  };
  const plan = basePlan(f, [op], [{ rect: [10, 10, 156, 140] }]);
  plan.protect = ['frame'];
  plan.masks.frame = [
    {
      stroke: [
        [25, 58],
        [155, 110],
      ],
      radius: 2.5,
    },
  ];
  const plain = await apply(f, plan);
  const guided = await apply(f, { ...plan, steps: [{ ...op, guide: 'frame' }] });
  const at = (r, x, y) => r.output.pixels[(y * f.width + x) * 3];
  assert.ok(at(plain, 84, 88) < 40);
  assert.ok(at(guided, 84, 88) > 180);
  assert.equal(at(guided, 84, 82), 10);
  await assert.rejects(apply(f, { ...plan, steps: [{ ...op, guide: 'unknown' }] }), /guide/);
  plan.masks.frame = [
    {
      stroke: [
        [25, 58],
        [10, 89],
        [155, 110],
      ],
      radius: 2.5,
    },
  ];
  await assert.rejects(apply(f, { ...plan, steps: [{ ...op, guide: 'frame' }] }), /Guide/);
});

test('an antialiased source alpha channel survives a local contour edit', async () => {
  const f = synthetic(104, 120, 16, 4);
  const plan = basePlan(
    f,
    [
      {
        op: 'contour',
        axis: 'y',
        anchors: [
          [15, 48, 48],
          [47, 53, 57],
          [84, 61, 61],
        ],
        radius: 26,
      },
    ],
    [{ rect: [6, 0, 91, 116] }],
  );
  const { output, stats } = await apply(f, plan);
  assert.ok(stats.changed > 0);
  for (let k = 3; k < f.pixels.length; k += 4) assert.equal(output.pixels[k], f.pixels[k]);
});
