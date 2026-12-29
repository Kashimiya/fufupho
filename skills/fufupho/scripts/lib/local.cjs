'use strict';

const { check, number, array, smooth, lerp, asset } = require('./common.cjs');
const { value } = require('./adjust.cjs');
const { decode } = require('./image.cjs');

function sourceSamples(frame, frozen, x, y) {
  if (x < 0 || y < 0 || x >= frame.width || y >= frame.height) return false;
  const k = y * frame.width + x;
  return !frozen[k] && (frame.channels === 3 || frame.pixels[k * 4 + 3] === frame.max);
}

// Return a deterministic, same-sized pixel field. The target never samples
// the current stroke's already-written pixels.
function copyFrom(step, frame, area, bounds, frozen) {
  const { width: w, height: h, pixels: d, channels: n, max } = frame;
  const [dx, dy] = array(step.offset, 2, 'offset');
  number(dx, -w, w, 'offset x', true);
  number(dy, -h, h, 'offset y', true);
  check(dx || dy, 'Donor offset cannot be zero');
  const { x0, y0, x1, y1 } = bounds;
  check(x0 + dx >= 0 && y0 + dy >= 0 && x1 + dx < w && y1 + dy < h, 'Donor leaves the canvas');
  const heal = step.op === 'heal',
    shift = (dy * w + dx) * n;
  const correction = [0, 0, 0];
  const ring = heal ? value(step, 'ring', 1, 96, 7) : 0;
  number(ring, 0, 96, 'ring', true);
  let count = 0;
  for (let y = Math.max(0, y0 - ring); y <= Math.min(h - 1, y1 + ring); y++) {
    for (let x = Math.max(0, x0 - ring); x <= Math.min(w - 1, x1 + ring); x++) {
      const pos = y * w + x,
        src = pos * n;
      const donor = sourceSamples(frame, frozen, x + dx, y + dy);
      if (area[pos]) {
        check(donor, 'Donor intersects a protected or transparent region');
        check(!heal || !area[pos + dy * w + dx], 'Heal donor overlaps the target');
      } else if (
        heal &&
        donor &&
        !area[pos + dy * w + dx] &&
        sourceSamples(frame, frozen, x, y) &&
        (x < x0 || x > x1 || y < y0 || y > y1)
      ) {
        for (let c = 0; c < 3; c++) correction[c] += d[src + c] - d[src + shift + c];
        count++;
      }
    }
  }
  check(!heal || count >= 8, 'Insufficient clean context for colour matching');
  return (p, x, y, j) => {
    for (let c = 0; c < 3; c++)
      p[c] = (d[j + shift + c] + correction[c] / Math.max(count, 1)) / max;
  };
}

function sample(d, w, n, x, y, c) {
  const u = Math.floor(x),
    v = Math.floor(y),
    j = (v * w + u) * n + c,
    k = w * n;
  return lerp(lerp(d[j], d[j + n], x - u), lerp(d[j + k], d[j + k + n], x - u), y - v);
}

// When a moving contour passes behind a narrow, stationary feature (for
// example the lower rim of a lens), sample along its local tangent. This
// preserves distance to the protected line instead of pulling it sideways.
function guideField(step, plan, horizontal, w, h, r) {
  if (!('guide' in step)) return null;
  const id = step.guide;
  check(typeof id === 'string' && plan.protect?.includes(id), 'guide must name a protected stroke');
  const mask = plan.masks[id];
  check(
    mask.length === 1 && mask[0].stroke && !mask[0].subtract,
    'Use exactly one stroke as the guide',
  );
  const points = mask[0].stroke.map(([x, y]) => (horizontal ? [x, y] : [y, x]));
  if (points[0][0] > points[points.length - 1][0]) points.reverse();
  check(points.length >= 2, 'Guide needs at least two points');
  const size = horizontal ? w : h,
    profile = new Float64Array(size + 1);
  let left = points[0][0],
    right = points[points.length - 1][0];
  for (let i = 1; i < points.length; i++) {
    const [a, u] = points[i - 1],
      [b, v] = points[i];
    check(
      b > a && Math.abs(v - u) <= 2 * (b - a),
      'Guide must progress across the displacement axis without steep turns',
    );
    for (let z = Math.ceil(a); z <= b; z++) profile[z] = lerp(u, v, (z - a) / (b - a));
  }
  left = Math.ceil(left);
  right = Math.floor(right);
  check(right - left >= 4, 'Guide is too short');
  const span = mask[0].radius;
  const at = (t) => lerp(profile[Math.floor(t)], profile[Math.ceil(t)], t - Math.floor(t));
  return (pos, to, line) => {
    if (pos < left || pos > right || to < left || to > right) return 0;
    const d = Math.abs(line - profile[pos]);
    const band = 1 - smooth(span + 3, span + Math.max(9, r * 0.68), d);
    const edge = smooth(
      0,
      Math.max(4, r * 0.32),
      Math.min(pos - left, right - pos, to - left, right - to),
    );
    return (at(to) - profile[pos]) * band * edge;
  };
}

function contour(step, frame, area, bounds, frozen, plan) {
  const { width: w, height: h, pixels: d, channels: n, max } = frame;
  check(step.axis === 'x' || step.axis === 'y', 'Contour axis must be x or y');
  const horizontal = step.axis === 'x',
    long = horizontal ? h : w,
    across = horizontal ? w : h;
  const r = number(step.radius, 2, across, 'radius');
  const guide = guideField(step, plan, horizontal, w, h, r);
  const pts = step.anchors;
  check(
    Array.isArray(pts) && pts.length >= 3 && pts.length <= 256,
    'Provide 3..256 ordered anchors',
  );
  let prior = -1;
  for (let i = 0; i < pts.length; i++) {
    const [pos, old, goal] = array(pts[i], 3, 'anchor');
    number(pos, 0, long - 1, 'anchor position', true);
    number(old, 0, across - 1, 'old edge');
    number(goal, 0, across - 1, 'goal edge');
    check(pos > prior, 'Anchor positions must increase');
    check(
      Math.abs(old - goal) <= r * 0.38,
      'Reduce the movement or increase radius to avoid a fold',
    );
    if (i === 0 || i === pts.length - 1) check(old === goal, 'End anchors must be fixed');
    prior = pos;
  }
  // C1 piecewise Hermite field. Zero displacement slope at either end and
  // at direction reversals, harmonic mean where consecutive slopes agree.
  const trace = new Float64Array(long),
    delta = new Float64Array(long);
  const shifts = pts.map(([, old, goal]) => old - goal);
  const tangent = pts.map(([pos], i) => {
    if (i === 0 || i === pts.length - 1) return 0;
    const left = (shifts[i] - shifts[i - 1]) / (pos - pts[i - 1][0]);
    const right = (shifts[i + 1] - shifts[i]) / (pts[i + 1][0] - pos);
    return left * right > 0 ? (2 * left * right) / (left + right) : 0;
  });
  for (let i = 1; i < pts.length; i++) {
    const [a, u, v] = pts[i - 1],
      [b, j, k] = pts[i];
    for (let y = a; y <= b; y++) {
      const t = (y - a) / (b - a);
      trace[y] = lerp(v, k, t);
      delta[y] =
        lerp(u - v, j - k, smooth(0, 1, t)) +
        (b - a) * t * (1 - t) * ((1 - t) * tangent[i - 1] - t * tangent[i]);
    }
  }
  return (p, x, y) => {
    const line = horizontal ? y : x;
    const bend = delta[line] * (1 - smooth(0, r, Math.abs((horizontal ? x : y) - trace[line])));
    if (Math.abs(bend) < 0.0001) return;
    const along = horizontal ? x : y;
    const carry = guide ? guide(along, along + bend, line) : 0;
    const a = horizontal ? x + bend : x + carry,
      b = horizontal ? y + carry : y + bend;
    const u = Math.floor(a),
      v = Math.floor(b);
    if (u < 0 || v < 0 || u >= w - 1 || v >= h - 1) return;
    for (let j = 0; j <= 1; j++)
      for (let k = 0; k <= 1; k++) {
        if (!sourceSamples(frame, frozen, u + k, v + j)) return;
      }
    for (let c = 0; c < 3; c++) p[c] = sample(d, w, n, a, b, c) / max;
  };
}

// Local detail: edge-aware luminance residual. Exclude neighbouring
// protected pixels, specular discontinuities and unassociated alpha.
function detail(step, frame, area, bounds, frozen) {
  const { width: w, height: h, pixels: d, channels: n, max } = frame;
  const radius = number(step.radius === undefined ? 2 : step.radius, 1, 9, 'detail radius', true);
  const limit = (value(step, 'range', 1, 128, 24) * max) / 255;
  const amount = number(step.amount, -1, 1, 'detail amount');
  check(amount !== 0, 'detail amount cannot be zero');
  const kernel = [];
  for (let y = -radius; y <= radius; y++)
    for (let x = -radius; x <= radius; x++) {
      const rr = x * x + y * y;
      if (rr > 0 && rr <= radius * radius)
        kernel.push([x, y, Math.exp((-rr * 1.5) / (radius * radius))]);
    }
  return (p, x, y, j) => {
    const l = 0.2126 * d[j] + 0.7152 * d[j + 1] + 0.0722 * d[j + 2];
    let sum = 0,
      total = 1;
    for (const [a, b, weight] of kernel) {
      const xx = x + a,
        yy = y + b;
      if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
      const pos = yy * w + xx,
        k = pos * n;
      if (frozen[pos] || (n === 4 && d[k + 3] !== max)) continue;
      const diff = l - (0.2126 * d[k] + 0.7152 * d[k + 1] + 0.0722 * d[k + 2]);
      const z = weight / (1 + (diff / limit) ** 4);
      sum += diff * z;
      total += z;
    }
    let change = (amount * sum) / (max * total);
    // Compress the residual near the first channel's gamut boundary.
    // No detail pass should introduce a new black or blown pixel.
    const room = Math.max(
      0,
      (change < 0 ? Math.min(...p) : 1 - Math.max(...p)) - 1 / max,
    );
    change = room ? room * Math.tanh(change / room) : 0;
    for (let c = 0; c < 3; c++) p[c] += change;
  };
}

// Robust affine surface fitted to surrounding material. Keep the residual
// grain scale of the clean ring. Intended for dust on untextured surfaces.
function surface(step, frame, area, bounds, frozen) {
  const { width: w, height: h, pixels: d, channels: n, max } = frame;
  const { x0, y0, x1, y1 } = bounds;
  const radius = number(step.ring === undefined ? 10 : step.ring, 2, 150, 'ring', true);
  const grain = value(step, 'grain', 0, 1, 0.55);
  const cx = (x0 + x1) * 0.5,
    cy = (y0 + y1) * 0.5;
  const scale = Math.max(1, x1 - x0, y1 - y0);
  const data = [];
  const stride = Math.max(
    1,
    Math.ceil(Math.sqrt(((x1 - x0 + radius * 2) * (y1 - y0 + radius * 2)) / 160000)),
  );
  for (let y = Math.max(0, y0 - radius); y <= Math.min(h - 1, y1 + radius); y += stride) {
    for (let x = Math.max(0, x0 - radius); x <= Math.min(w - 1, x1 + radius); x += stride) {
      if (x >= x0 && x <= x1 && y >= y0 && y <= y1) continue;
      if (!sourceSamples(frame, frozen, x, y)) continue;
      const pos = (y * w + x) * n;
      data.push([
        (x - cx) / scale,
        (y - cy) / scale,
        d[pos] / max,
        d[pos + 1] / max,
        d[pos + 2] / max,
      ]);
    }
  }
  check(data.length >= 18, 'Need more unprotected, opaque samples around the defect');
  let fit, sigma;
  for (let iter = 0; iter < 5; iter++) {
    const rows = Array.from({ length: 3 }, () => new Float64Array(6));
    for (const [x, y, r, g, b] of data) {
      const wt = fit
        ? 1 /
          (1 +
            (Math.abs(r - fit[0](x, y)) +
              Math.abs(g - fit[1](x, y)) +
              Math.abs(b - fit[2](x, y))) **
              2 /
              0.075 ** 2)
        : 1;
      const v = [1, x, y, r, g, b];
      for (let i = 0; i < 3; i++) for (let j = 0; j < 6; j++) rows[i][j] += wt * v[i] * v[j];
    }
    for (let i = 0; i < 3; i++) {
      const t = rows[i][i];
      check(t > 1e-7, 'Insufficient variation in sample locations');
      for (let j = i; j < 6; j++) rows[i][j] /= t;
      for (let k = 0; k < 3; k++)
        if (k !== i) {
          const a = rows[k][i];
          for (let j = i; j < 6; j++) rows[k][j] -= a * rows[i][j];
        }
    }
    fit = [3, 4, 5].map((c) => (x, y) => rows[0][c] + rows[1][c] * x + rows[2][c] * y);
  }
  const errors = data.map(([x, y, , g]) => Math.abs(fit[1](x, y) - g)).sort((a, b) => a - b);
  sigma = Math.min(0.016, 1.4826 * errors[errors.length >> 1]);
  check(
    errors[errors.length >> 1] < 0.09,
    'Context is too varied for surface repair. Use a clean donor instead.',
  );
  return (p, x, y) => {
    let seed = Math.imul(x + 3, 83789) ^ Math.imul(y + 19, 36979);
    let noise = 0;
    for (let k = 0; k < 3; k++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      noise += seed / 4294967296 - 0.5;
    }
    for (let c = 0; c < 3; c++)
      p[c] = fit[c]((x - cx) / scale, (y - cy) / scale) + noise * 2 * sigma * grain;
  };
}

async function patch(step, frame, area, bounds, root, zones) {
  const p = await decode(asset(root, step.file), { master: true });
  if (zones) zones.donor = p;
  const [x0, y0] = array(step.at, 2, 'at');
  number(x0, 0, frame.width - p.width, 'left', true);
  number(y0, 0, frame.height - p.height, 'top', true);
  check(
    p.depth === frame.depth && p.colorId === frame.colorId,
    'Patch depth and colour profile must match the base',
  );
  check(
    p.width * p.height <= frame.width * frame.height * 0.35,
    'Use a small native-resolution patch (up to 35% of the canvas)',
  );
  check(
    bounds.x0 >= x0 && bounds.x1 < x0 + p.width && bounds.y0 >= y0 && bounds.y1 < y0 + p.height,
    'Patch does not cover the editable area',
  );
  return (rgb, x, y) => {
    const k = ((y - y0) * p.width + x - x0) * p.channels;
    const t = p.channels === 4 ? p.pixels[k + 3] / p.max : 1;
    for (let c = 0; c < 3; c++) rgb[c] = lerp(rgb[c], p.pixels[k + c] / p.max, t);
  };
}

module.exports = { copyFrom, contour, detail, surface, patch };
