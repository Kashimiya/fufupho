'use strict';
const test = require('node:test');
const { assert, fs, tmp, synthetic, basePlan, apply, encode } = require('./support.cjs');
const { pchip } = require('../skills/fufupho/scripts/lib/adjust.cjs');

test('monotone curves hit every knot and never overshoot', () => {
  const pts = [
    [0, 6],
    [3, 52],
    [127, 72],
    [157, 72],
    [198, 216],
    [255, 250],
  ];
  const g = pchip(pts);
  for (const [x, y] of pts) assert.equal(g(x), y);
  for (let x = 0.25; x <= 255; x += 0.25) assert.ok(g(x) >= g(x - 0.25) - 1e-10 && g(x) <= 250);
});

test('all colour controls and detail are bounded for RGB and RGBA, 8- and 16-bit', async () => {
  const ops = [
    {
      op: 'tone',
      ev: 0.5,
      warmth: -12,
      tint: 4,
      contrast: 8,
      shadows: 12,
      highlights: -13,
      saturation: 5,
      vibrance: 16,
    },
    {
      op: 'gradient',
      stops: [
        [0, '#0b203e'],
        [110, '#577690'],
        [255, '#faf6f0'],
      ],
      retainChroma: 0.4,
      opacity: 0.5,
    },
    {
      op: 'curve',
      red: [
        [0, 2],
        [150, 168],
        [255, 250],
      ],
    },
    { op: 'deglare', strength: 0.33, white: '#ffe6d4' },
    { op: 'detail', amount: -0.5, radius: 3 },
  ];
  for (const bits of [8, 16])
    for (const channels of [3, 4]) {
      const f = synthetic(72, 50, bits, channels);
      for (const step of ops) {
        const { stats } = await apply(f, basePlan(f, [step]));
        assert.ok(stats.changed > 0, step.op);
      }
    }
});

test('a donor clone uses the specified offset and heal corrects surrounding light', async () => {
  const f = synthetic(100, 65);
  const shapes = [{ rect: [55, 20, 15, 12] }];
  for (let y = 20; y < 32; y++)
    for (let x = 55; x < 70; x++) f.pixels.fill(255, (100 * y + x) * 3, (100 * y + x + 1) * 3);
  const clone = await apply(f, basePlan(f, [{ op: 'clone', offset: [-34, 0] }], shapes));
  const heal = await apply(f, basePlan(f, [{ op: 'heal', offset: [-34, 0] }], shapes));
  assert.equal(clone.output.pixels[(26 * 100 + 60) * 3], f.pixels[(26 * 100 + 26) * 3]);
  assert.ok(
    heal.output.pixels[(26 * 100 + 60) * 3] > clone.output.pixels[(26 * 100 + 60) * 3] + 30,
  );
  assert.ok(heal.output.pixels[(26 * 100 + 60) * 3] < 150);
  await assert.rejects(apply(f, basePlan(f, [{ op: 'heal', offset: [-1, 0] }], shapes)), /overlap/);
  await assert.rejects(apply(f, basePlan(f, [{ op: 'clone', offset: [200, 0] }], shapes)));
  const p = basePlan(f, [{ op: 'clone', offset: [-34, 0] }], shapes);
  p.masks.lock = [{ rect: [21, 20, 4, 4] }];
  p.protect = ['lock'];
  await assert.rejects(apply(f, p), /protected/);
});

test('robust plane removes a white stain on a sloped table with a protected printed stripe', async () => {
  const f = synthetic(144, 94),
    wanted = f.pixels.slice();
  for (let y = 23; y < 61; y++)
    for (let x = 52; x < 86; x++) {
      const j = (144 * y + x) * 3;
      f.pixels.fill(x === 63 ? 0 : 255, j, j + 3);
    }
  const p = basePlan(f, [{ op: 'surface', grain: 0.6, ring: 12 }], [{ rect: [52, 23, 34, 38] }]);
  p.text = 'protected';
  p.masks.ink = [{ rect: [63, 23, 1, 38] }];
  p.protect = ['ink'];
  const { output, stats } = await apply(f, p);
  const second = await apply(f, p);
  assert.deepEqual(output.pixels, second.output.pixels);
  assert.ok(stats.changed >= 1200);
  for (let y = 23; y < 61; y++)
    for (let x = 52; x < 86; x++) {
      const j = (144 * y + x) * 3;
      if (x === 63) assert.equal(output.pixels[j], 0);
      else assert.ok(Math.abs(output.pixels[j] - wanted[j]) < 11);
    }
});

test('undistort a lens crossing, preserving a fine frame and source endpoints', async () => {
  const f = synthetic(180, 154);
  for (let y = 0; y < f.height; y++)
    for (let x = 0; x < f.width; x++) {
      const face = x >= 70 + Math.round(Math.max(0, 12 - Math.abs(y - 77) * 0.2));
      const j = (f.width * y + x) * 3;
      f.pixels.set(y === 69 ? [8, 8, 10] : face ? [210, 159, 133] : [18, 60, 108], j);
    }
  const step = {
    op: 'contour',
    axis: 'x',
    radius: 51,
    anchors: [
      [17, 70, 70],
      [77, 82, 70],
      [137, 70, 70],
    ],
  };
  const p = basePlan(f, [step], [{ rect: [12, 8, 120, 136] }]);
  p.protect = ['rim'];
  p.masks.rim = [{ rect: [4, 69, 160, 1] }];
  const { output } = await apply(f, p);
  assert.deepEqual(
    output.pixels.subarray(69 * 180 * 3, 70 * 180 * 3),
    f.pixels.subarray(69 * 180 * 3, 70 * 180 * 3),
  );
  assert.ok(output.pixels[(77 * 180 + 70) * 3] > 180);
  assert.ok(output.pixels[(77 * 180 + 68) * 3] < 35);
  for (const y of [17, 137])
    assert.deepEqual(
      output.pixels.subarray(y * 540, (y + 1) * 540),
      f.pixels.subarray(y * 540, (y + 1) * 540),
    );
  await assert.rejects(apply(f, { ...p, steps: [{ ...step, radius: 10 }] }), /fold/);
});

test('external patches require explicit opt-in and cannot replace a frame', async (t) => {
  const path = tmp(t),
    root = path(),
    f = synthetic(180, 130),
    g = synthetic(47, 43, 8, 4);
  fs.writeFileSync(path('spot.png'), await encode(g));
  const p = basePlan(f, [{ op: 'patch', file: 'spot.png', at: [14, 9] }]);
  await assert.rejects(apply(f, p, { root }), /approval/);
  const { stats } = await apply(f, p, { root, allowPatch: true });
  assert.ok(stats.changed > 10);
  fs.writeFileSync(path('full.png'), await encode(f));
  await assert.rejects(
    apply(
      f,
      { ...p, steps: [{ op: 'patch', file: 'full.png', at: [0, 0] }] },
      { root, allowPatch: true },
    ),
    /35%/,
  );
  await assert.rejects(
    apply(f, { ...p, steps: [...p.steps, ...p.steps] }, { root, allowPatch: true }),
    /one external/,
  );
  await assert.rejects(apply(f, { ...p, scope: 'all', masks: {} }, { root, allowPatch: true }));
});
