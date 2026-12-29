'use strict';

const { number, check, array, lerp, smooth, clamp } = require('./common.cjs');

function rgbHex(str) {
  check(typeof str === 'string' && /^#[\da-f]{6}$/i.test(str), 'Use a six-digit #rrggbb colour');
  return [1, 3, 5].map((i) => parseInt(str.slice(i, i + 2), 16) / 255);
}

function value(step, key, min, max, fallback) {
  return key in step ? number(step[key], min, max, key) : fallback;
}

// Interpolate a sequence of nondecreasing samples without overshoot.
function pchip(knots) {
  check(
    Array.isArray(knots) && knots.length >= 2 && knots.length <= 256,
    'Curve requires 2..256 knots',
  );
  let prev = -1,
    last = -1;
  for (const pt of knots) {
    const [x, y] = array(pt, 2, 'curve knot');
    number(x, 0, 255, 'curve input', true);
    number(y, 0, 255, 'curve output');
    check(x > prev && y >= last, 'Curve inputs must increase and outputs cannot fall');
    prev = x;
    last = y;
  }
  check(knots[0][0] === 0 && prev === 255, 'Curve must span 0 to 255');
  const sec = (i) => (knots[i + 1][1] - knots[i][1]) / (knots[i + 1][0] - knots[i][0]);
  function slope(i) {
    if (i === 0) return sec(0);
    if (i === knots.length - 1) return sec(i - 1);
    const a = sec(i - 1),
      b = sec(i);
    if (a * b === 0) return 0;
    const x = knots[i][0] - knots[i - 1][0],
      y = knots[i + 1][0] - knots[i][0];
    return (3 * (x + y)) / ((x + 2 * y) / a + (2 * x + y) / b);
  }
  const slopes = knots.map((_, i) => slope(i));
  return (value) => {
    let i = 0;
    while (i < knots.length - 2 && value > knots[i + 1][0]) i++;
    const [x, a] = knots[i],
      [x1, b] = knots[i + 1],
      h = x1 - x,
      t = clamp((value - x) / h),
      u = 1 - t;
    return (
      a * u * u * (1 + 2 * t) +
      b * t * t * (1 + 2 * u) +
      h * t * u * (u * slopes[i] - t * slopes[i + 1])
    );
  };
}

function curve(step) {
  const keys = ['rgb', 'red', 'green', 'blue'];
  check(
    keys.some((k) => k in step),
    'Specify at least one channel curve',
  );
  const [master, ...channels] = keys.map((k) => (k in step ? pchip(step[k]) : null));
  const size = 4096;
  const tables = channels.map((fn) =>
    Float64Array.from({ length: size + 1 }, (_, i) => {
      let v = (i * 255) / size;
      if (master) v = master(v);
      return (fn ? fn(v) : v) / 255;
    }),
  );
  return (p) => {
    for (let c = 0; c < 3; c++) {
      const pos = p[c] * size,
        i = pos | 0,
        t = tables[c];
      p[c] = i === size ? t[i] : lerp(t[i], t[i + 1], pos - i);
    }
  };
}

function stops(step) {
  const a = step.stops;
  check(Array.isArray(a) && a.length >= 2 && a.length <= 64, 'Choose 2..64 gradient stops');
  let prev = -1;
  const palette = a.map((v) => {
    const [x, col] = array(v, 2, 'gradient stop');
    number(x, 0, 255, 'stop position', true);
    check(x > prev, 'Stops must increase');
    prev = x;
    return [x, rgbHex(col)];
  });
  check(a[0][0] === 0 && prev === 255, 'Stops must span 0 to 255');
  const chroma = value(step, 'retainChroma', 0, 1, 0);
  return (p) => {
    const l = luma(p),
      x = l * 255;
    let i = 0;
    while (i < palette.length - 2 && x > palette[i + 1][0]) i++;
    const u = palette[i],
      v = palette[i + 1],
      t = (x - u[0]) / (v[0] - u[0]);
    for (let c = 0; c < 3; c++) p[c] = lerp(u[1][c], v[1][c], t) + (p[c] - l) * chroma;
  };
}

const luma = (p) => 0.2126 * p[0] + 0.7152 * p[1] + 0.0722 * p[2];
const linear = (x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
const encoded = (x) => (x <= 0.0031308 ? x * 12.92 : 1.055 * x ** (1 / 2.4) - 0.055);
function tone(step) {
  const ev = value(step, 'ev', -4, 4, 0);
  const percent = (k) => value(step, k, -100, 100, 0) / 100;
  const contrast = percent('contrast'),
    warm = percent('warmth'),
    tint = percent('tint');
  const hi = percent('highlights'),
    lo = percent('shadows'),
    sat = percent('saturation'),
    vib = percent('vibrance');
  check(
    ev || contrast || warm || tint || hi || lo || sat || vib,
    'tone needs a nonzero adjustment',
  );
  const gains = [
    ev + 0.28 * warm + 0.085 * tint,
    ev - 0.055 * warm - 0.12 * tint,
    ev - 0.28 * warm + 0.085 * tint,
  ];
  const size = 4096;
  const table = gains.map((e) =>
    Float64Array.from({ length: size + 1 }, (_, i) => encoded(linear(i / size) * 2 ** e)),
  );
  return (p) => {
    for (let c = 0; c < 3; c++) {
      const t = table[c],
        y = p[c] * size,
        i = y | 0;
      p[c] = i === size ? t[i] : lerp(t[i], t[i + 1], y - i);
    }
    const l = luma(p),
      x = clamp(l);
    // Pivot contrast smoothly. The range masks meet without a hard tonal break.
    const shoulder = smooth(0.38, 0.97, x),
      toe = 1 - smooth(0.04, 0.62, x);
    const delta =
      contrast * (2 * x - 1) * x * (1 - x) * 1.35 +
      lo * toe * Math.min(x * 1.28, 0.32) +
      hi * shoulder * Math.min((1 - x) * 1.2 + 0.055, 0.31);
    const chroma = Math.max(...p) - Math.min(...p);
    const k = 1 + sat + vib * (1 - clamp(chroma * 1.85)) * (1 - Math.abs(sat));
    for (let c = 0; c < 3; c++) p[c] = l + delta + (p[c] - l) * k;
  };
}

function deglare(step) {
  // Estimate an additive local veil in encoded working RGB. Smooth knees
  // avoid hard black clipping. Fully clipped detail cannot be recovered.
  const color = rgbHex(step.white === undefined ? '#ffffff' : step.white);
  const amount = number(step.strength, 0.001, 0.6, 'strength');
  return (p) => {
    const a = amount * smooth(0, 0.42, luma(p));
    for (let i = 0; i < 3; i++) {
      const correction = (a * Math.max(color[i] - p[i], 0)) / (1 - a);
      const v = p[i];
      p[i] = v - (correction * v) / (v + correction + 0.000001);
    }
  };
}
module.exports = { pchip, curve, stops, tone, deglare, luma, value };
