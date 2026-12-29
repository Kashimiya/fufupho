'use strict';

const {
  fields,
  array,
  number,
  check,
  object,
  asset,
  readFile,
  smooth,
  clamp,
} = require('./common.cjs');
const { sharp, maskPng } = require('./image.cjs');

function box(mask, w, h) {
  let x0 = w,
    y0 = h,
    x1 = -1,
    y1 = -1,
    count = 0;
  for (let y = 0, k = 0; y < h; y++)
    for (let x = 0; x < w; x++, k++) {
      if (!mask[k]) continue;
      if (x < x0) x0 = x;
      if (y < y0) y0 = y;
      if (x > x1) x1 = x;
      y1 = y;
      count++;
    }
  return { x0, y0, x1, y1, count, rect: count ? [x0, y0, x1 - x0 + 1, y1 - y0 + 1] : null };
}

function point(p, w, h) {
  array(p, 2, 'point');
  return [number(p[0], 0, w, 'x'), number(p[1], 0, h, 'y')];
}

function span(mask, y, from, to, w, v) {
  const left = clamp(Math.ceil(from - 0.5), w),
    right = clamp(Math.ceil(to - 0.5), w);
  mask.fill(v, y * w + left, y * w + right);
}

function drawShape(mask, shape, w, h, kind, v) {
  const q = shape[kind];
  if (kind === 'rect') {
    const [x, y, dx, dy] = array(q, 4, 'rect');
    number(x, 0, w - 1, 'left', true);
    number(y, 0, h - 1, 'top', true);
    number(dx, 1, w - x, 'rect width', true);
    number(dy, 1, h - y, 'rect height', true);
    for (let j = y; j < y + dy; j++) mask.fill(v, j * w + x, j * w + x + dx);
  } else if (kind === 'ellipse') {
    const [x, y, rx, ry] = array(q, 4, 'ellipse');
    point([x, y], w, h);
    number(rx, 0.5, w, 'horizontal radius');
    number(ry, 0.5, h, 'vertical radius');
    for (let j = Math.max(0, Math.floor(y - ry)); j < Math.min(h, Math.ceil(y + ry)); j++) {
      const d = rx * Math.sqrt(Math.max(0, 1 - ((j + 0.5 - y) / ry) ** 2));
      span(mask, j, x - d, x + d, w, v);
    }
  } else if (kind === 'polygon') {
    check(Array.isArray(q) && q.length >= 3 && q.length <= 4096, 'A polygon takes 3..4096 points');
    const pts = q.map((p) => point(p, w, h));
    const ys = pts.map((p) => p[1]);
    for (let y = Math.floor(Math.min(...ys)), end = Math.ceil(Math.max(...ys)); y < end; y++) {
      const cross = [];
      for (let k = 0; k < pts.length; k++) {
        const [ax, ay] = pts[k],
          [bx, by] = pts[(k + 1) % pts.length];
        if (ay > y + 0.5 !== by > y + 0.5)
          cross.push(ax + ((bx - ax) * (y + 0.5 - ay)) / (by - ay));
      }
      cross.sort((a, b) => a - b);
      for (let k = 0; k < cross.length; k += 2) span(mask, y, cross[k], cross[k + 1], w, v);
    }
  } else if (kind === 'stroke') {
    check(Array.isArray(q) && q.length > 0 && q.length <= 8192, 'A stroke takes 1..8192 points');
    const pts = q.map((p) => point(p, w, h));
    const radius = number(shape.radius, 0.5, Math.max(w, h), 'stroke radius');
    for (let i = 0; i < pts.length; i++) {
      const [ax, ay] = pts[Math.max(0, i - 1)],
        [bx, by] = pts[i],
        dx = bx - ax,
        dy = by - ay;
      const len = dx * dx + dy * dy || 1;
      const xa = Math.max(0, Math.floor(Math.min(ax, bx) - radius)),
        xb = Math.min(w, Math.ceil(Math.max(ax, bx) + radius));
      const ya = Math.max(0, Math.floor(Math.min(ay, by) - radius)),
        yb = Math.min(h, Math.ceil(Math.max(ay, by) + radius));
      for (let y = ya; y < yb; y++)
        for (let x = xa; x < xb; x++) {
          const t = clamp(((x + 0.5 - ax) * dx + (y + 0.5 - ay) * dy) / len);
          if ((x + 0.5 - ax - t * dx) ** 2 + (y + 0.5 - ay - t * dy) ** 2 <= radius * radius)
            mask[y * w + x] = v;
        }
    }
  }
}

async function loadBitmap(root, name, w, h) {
  const img = sharp(readFile(asset(root, name)), { limitInputPixels: w * h, ignoreIcc: true });
  const meta = await img.metadata();
  check(
    meta.format === 'png' &&
      meta.width === w &&
      meta.height === h &&
      !meta.hasAlpha &&
      (!meta.orientation || meta.orientation === 1) &&
      (!meta.pages || meta.pages === 1) &&
      meta.depth === 'uchar',
    'Mask must be an upright, opaque 8-bit PNG matching the oriented source size',
  );
  const rgb = await img.toColourspace('srgb').raw().toBuffer();
  const a = Buffer.alloc(w * h);
  for (let j = 0, i = 0; i < a.length; i++, j += 3) {
    check(
      rgb[j] === rgb[j + 1] && rgb[j] === rgb[j + 2] && (rgb[j] === 0 || rgb[j] === 255),
      'Bitmap masks must contain only pure black and white. Use feather for an inward blend.',
    );
    a[i] = rgb[j];
  }
  return a;
}

async function raster(shapes, w, h, root) {
  check(
    Array.isArray(shapes) && shapes.length > 0 && shapes.length <= 512,
    'Use 1..512 shapes per mask',
  );
  const mask = Buffer.alloc(w * h);
  for (const shape of shapes) {
    object(shape, 'shape');
    const kinds = ['rect', 'ellipse', 'polygon', 'stroke', 'png'].filter((k) =>
      Object.hasOwn(shape, k),
    );
    check(kinds.length === 1, 'Each shape requires one of rect, ellipse, polygon, stroke, png');
    const kind = kinds[0];
    fields(shape, kind === 'stroke' ? [kind, 'radius', 'subtract'] : [kind, 'subtract'], 'shape');
    if ('subtract' in shape)
      check(typeof shape.subtract === 'boolean', 'subtract must be true or false');
    const v = shape.subtract ? 0 : 255;
    if (kind === 'png') {
      const a = await loadBitmap(root, shape.png, w, h);
      for (let i = 0; i < a.length; i++) if (a[i]) mask[i] = v;
    } else drawShape(mask, shape, w, h, kind, v);
  }
  check(mask.includes(255), 'Empty mask. Check the geometry, dimensions and subtraction order.');
  return mask;
}

function nameOK(s) {
  return typeof s === 'string' && s !== 'all' && /^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/.test(s);
}

async function prepare(frame, plan, root) {
  fields(plan, ['version', 'source', 'text', 'scope', 'masks', 'protect', 'steps'], 'recipe');
  check(plan.version === 1, 'Expected version 1');
  const { width: w, height: h, pixels, channels } = frame;
  const masks = object(plan.masks === undefined ? {} : plan.masks, 'masks');
  const names = Object.keys(masks);
  const protectedNames = plan.protect === undefined ? [] : plan.protect;
  check(
    Array.isArray(protectedNames) && protectedNames.every(nameOK),
    'protect must list mask names',
  );
  check(
    plan.text === 'none' || plan.text === 'protected',
    'Inspect all visible text first. Set text to none or protected.',
  );
  check(
    plan.text !== 'protected' || protectedNames.length > 0,
    'At least one protect mask is required for text',
  );
  check(
    names.length <= 64 && names.every(nameOK),
    'Use up to 64 ASCII mask names. The name all is reserved.',
  );
  if (names.length || plan.source !== undefined) {
    const src = fields(plan.source, ['width', 'height', 'sha256'], 'source');
    check(
      src.width === w && src.height === h,
      'Mask coordinates do not match the oriented source dimensions',
    );
    if ('sha256' in src)
      check(src.sha256 === frame.sourceSha256, 'This plan is bound to another source file');
  }
  check(
    Array.isArray(plan.steps) && plan.steps.length >= 1 && plan.steps.length <= 64,
    'Provide 1..64 ordered steps',
  );
  const used = new Set(protectedNames);
  if (plan.scope !== 'all') used.add(plan.scope);
  for (const step of plan.steps) {
    object(step, 'step');
    if ('mask' in step) used.add(step.mask);
  }
  for (const id of used)
    check(nameOK(id) && Object.hasOwn(masks, id), 'Unknown mask: ' + String(id));
  const protect = Buffer.alloc(w * h);
  if (channels === 4)
    for (let i = 0; i < protect.length; i++) if (!pixels[i * 4 + 3]) protect[i] = 255;
  const allow = Buffer.alloc(w * h, plan.scope === 'all' ? 255 : 0);
  const active = Buffer.alloc(w * h);
  const named = {},
    snapshots = new Map();
  const regions = Object.create(null);
  for (const name of names) {
    check(used.has(name), 'Unused mask: ' + name + '. Add it to scope, protect or a step.');
    let a = await raster(masks[name], w, h, root);
    if (masks[name].some((shape) => 'png' in shape)) {
      snapshots.set(name, await maskPng(a, w, h));
    }
    named[name] = box(a, w, h);
    if (protectedNames.includes(name)) {
      for (let k = 0; k < a.length; k++) if (a[k]) protect[k] = 255;
    }
    if (plan.scope === name) a.copy(allow);
    if (plan.steps.some((t) => t.mask === name)) {
      check(
        (Object.keys(regions).length + 1) * w * h <= 350000000,
        'Too many full-size step masks. Split the job.',
      );
      regions[name] = a;
    }
  }
  for (let p = 0; p < allow.length; p++) if (protect[p]) allow[p] = 0;
  const scope = box(allow, w, h);
  check(scope.count, 'No editable pixels remain');
  if (plan.scope !== 'all')
    check(scope.count < w * h, 'Full-frame edits require an explicit scope of all');
  function selection(step, mark = false) {
    const region = step.mask ? regions[step.mask] : allow;
    const a = region === allow ? allow : Buffer.alloc(w * h);
    for (let i = 0; i < a.length; i++) {
      if (region !== allow && region[i] && allow[i]) a[i] = 255;
      if (mark && a[i]) active[i] = 255;
    }
    const bounds = a === allow ? scope : box(a, w, h);
    check(bounds.count, 'A step has no eligible pixels: ' + step.op);
    return { area: a, bounds };
  }
  for (const step of plan.steps) selection(step, true);
  return {
    allow,
    protect,
    active,
    selection,
    snapshots,
    summary: { scope, active: box(active, w, h), protected: box(protect, w, h), named },
  };
}

// Chamfer distance inside the mask. No blur can spill across a hard boundary.
// Outside the canvas is never sampled, and a mask touching a canvas edge
// does not introduce an artificial dim border.
function inward(area, w, bounds, feather) {
  if (!feather) return () => 1;
  const { x0, x1, y0, y1, rect } = bounds;
  const width = rect[2],
    height = rect[3],
    h = area.length / w;
  const d = new Uint16Array(width * height);
  const off = [
    [-1, 0, 10],
    [-1, -1, 14],
    [0, -1, 10],
    [1, -1, 14],
  ];
  const cap = feather * 10 + 10;
  for (const dir of [1, -1]) {
    for (let y = dir === 1 ? y0 : y1; y >= y0 && y <= y1; y += dir)
      for (let x = dir === 1 ? x0 : x1; x >= x0 && x <= x1; x += dir) {
        if (!area[y * w + x]) continue;
        const p = (y - y0) * width + x - x0;
        let best = dir === 1 ? cap : d[p];
        for (const [dx, dy, c] of off) {
          const u = x + dir * dx,
            v = y + dir * dy;
          if (u < 0 || v < 0 || u >= w || v >= h) continue;
          const n = u < x0 || v < y0 || u > x1 || v > y1 ? 0 : d[(v - y0) * width + u - x0];
          best = Math.min(best, n + c);
        }
        d[p] = best;
      }
  }
  return (x, y) => smooth(0, feather, d[(y - y0) * width + x - x0] * 0.1 - 0.5);
}

module.exports = { box, prepare, raster, inward };
