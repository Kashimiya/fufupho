'use strict';

const { check, fields, number, clamp } = require('./common.cjs');
const adjust = require('./adjust.cjs');
const local = require('./local.cjs');
const { prepare, inward } = require('./mask.cjs');
const { sameSpace } = require('./image.cjs');

const operators = {
  tone: { keys: 'ev contrast shadows highlights warmth tint saturation vibrance', fn: adjust.tone },
  curve: { keys: 'rgb red green blue', fn: adjust.curve },
  gradient: { keys: 'stops retainChroma', fn: adjust.stops },
  deglare: { keys: 'white strength', fn: adjust.deglare, local: true },
  clone: { keys: 'offset', fn: local.copyFrom, local: true },
  heal: { keys: 'offset ring', fn: local.copyFrom, local: true },
  surface: { keys: 'ring grain', fn: local.surface, local: true },
  contour: { keys: 'axis anchors radius guide', fn: local.contour, local: true },
  detail: { keys: 'amount radius range', fn: local.detail },
  patch: { keys: 'file at', local: true },
};

async function validate(frame, plan, root, options = {}) {
  const zones = await prepare(frame, plan, root);
  let hasPatch = false;
  for (const step of plan.steps) {
    check(
      typeof step.op === 'string' && Object.hasOwn(operators, step.op),
      'Unknown operator: ' + String(step.op),
    );
    const op = operators[step.op];
    fields(step, ['op', 'opacity', 'feather', 'mask', ...op.keys.split(' ')], step.op);
    if ('opacity' in step) number(step.opacity, 0.0001, 1, 'opacity');
    if ('feather' in step) number(step.feather, 0, 2048, 'feather', true);
    const { bounds, area } = zones.selection(step);
    if (op.local) {
      check(
        (plan.scope !== 'all' || step.mask) && bounds.count < frame.width * frame.height,
        step.op + ' requires an explicit partial mask',
      );
    }
    if (step.op === 'patch') {
      check(
        !hasPatch && plan.scope !== 'all' && bounds.count <= 0.12 * frame.width * frame.height,
        'Only one external patch, confined to a local scope and at most 12% editable area, is allowed',
      );
      check(
        options.audit || options.allowPatch,
        'External patch is off. Only use --allow-patch with explicit approval.',
      );
      check(typeof step.file === 'string' && Array.isArray(step.at), 'patch needs file and at');
      if (options.preflight) await local.patch(step, frame, area, bounds, root);
      hasPatch = true;
    } else if (options.preflight || options.audit)
      op.fn(step, frame, area, bounds, zones.protect, plan);
  }
  zones.hasPatch = hasPatch;
  return zones;
}

async function render(frame, plan, root, zones) {
  const { width: w, channels: n, max } = frame;
  let working = frame;
  const stats = [];
  const rgb = [0, 0, 0];
  for (const step of plan.steps) {
    const { area, bounds } = zones.selection(step);
    const { x0, x1, y0, y1, count } = bounds;
    const feather = step.feather || 0,
      opacity = step.opacity ?? 1;
    const falloff = inward(area, w, bounds, feather);
    const transform =
      step.op === 'patch'
        ? await local.patch(step, working, area, bounds, root, zones)
        : operators[step.op].fn(step, working, area, bounds, zones.protect, plan);
    const source = working.pixels;
    const pixels = source.slice();
    let changed = 0,
      peak = 0;
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const k = y * w + x,
          j = n * k;
        if (!area[k]) continue;
        const a = opacity * falloff(x, y);
        for (let c = 0; c < 3; c++) rgb[c] = source[j + c] / max;
        transform(rgb, x, y, j);
        let delta = 0;
        for (let c = 0; c < 3; c++) {
          check(Number.isFinite(rgb[c]), 'Non-finite result in ' + step.op);
          const old = source[j + c];
          const fresh = Math.round(old + a * (clamp(rgb[c]) * max - old));
          pixels[j + c] = fresh;
          delta = Math.max(delta, Math.abs(fresh - old));
        }
        if (delta > 0) changed++;
        peak = Math.max(peak, delta);
      }
    stats.push({
      op: step.op,
      region: step.mask || plan.scope,
      eligible: count,
      changed,
      peak,
      feather,
      opacity,
    });
    working = { ...working, pixels };
  }
  return { edited: working, steps: stats };
}

// Verify the pixels decoded from the actual encoded master, before delivery.
function audit(frame, result, zones) {
  sameSpace(frame, result);
  const { width: w, height: h, channels: n, pixels: a, max } = frame;
  const b = result.pixels;
  const { active, protect } = zones;
  let x0 = w,
    y0 = h,
    x1 = -1,
    y1 = -1,
    changed = 0,
    outside = 0,
    locked = 0,
    alpha = 0,
    peak = 0,
    sum = 0;
  let newBlack = 0,
    newWhite = 0,
    highBoundary = 0;
  for (let y = 0, i = 0, j = 0; y < h; y++)
    for (let x = 0; x < w; x++, i++, j += n) {
      if (n === 4 && a[j + 3] !== b[j + 3]) alpha++;
      const diff = Math.max(
        Math.abs(a[j] - b[j]),
        Math.abs(a[j + 1] - b[j + 1]),
        Math.abs(a[j + 2] - b[j + 2]),
      );
      if (!diff) continue;
      if (!active[i]) outside++;
      if (protect[i]) locked++;
      if (a[j] && a[j + 1] && a[j + 2] && (!b[j] || !b[j + 1] || !b[j + 2])) newBlack++;
      if (
        a[j] < max &&
        a[j + 1] < max &&
        a[j + 2] < max &&
        (b[j] === max || b[j + 1] === max || b[j + 2] === max)
      )
        newWhite++;
      if (
        diff > max * 0.08 &&
        active[i] &&
        ((x > 0 && !active[i - 1]) ||
          (x < w - 1 && !active[i + 1]) ||
          (y > 0 && !active[i - w]) ||
          (y < h - 1 && !active[i + w]))
      )
        highBoundary++;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      y1 = y;
      changed++;
      sum += diff;
      peak = Math.max(peak, diff);
    }
  const warnings = [];
  if (!changed) warnings.push('No visible pixel changes. Check the selection and settings.');
  if (highBoundary)
    warnings.push(
      'Strong changes at the mask edge. Check the seam at 100% or increase inward feather.',
    );
  if (newWhite > changed * 0.01 || newBlack > changed * 0.01)
    warnings.push('Check newly clipped channels, especially specular light and dark fabric.');
  return {
    ok: !outside && !locked && !alpha,
    changed,
    changedRect: changed ? [x0, y0, x1 - x0 + 1, y1 - y0 + 1] : null,
    outsideChanged: outside,
    protectedChanged: locked,
    alphaChanged: alpha,
    peak,
    meanPeakOnChanged: changed ? +(sum / changed).toFixed(3) : 0,
    newBlack,
    newWhite,
    highBoundary,
    profileMatch: true,
    dimensionsMatch: true,
    warnings,
    visualReviewRequired: true,
  };
}

function summary(frame) {
  const { pixels: d, channels: n, max, width: w, height: h } = frame;
  const hist = new Uint32Array(256);
  let count = 0,
    lo = 0,
    hi = 0;
  for (let j = 0; j < d.length; j += n) {
    if (n === 4 && !d[j + 3]) continue;
    const y = (0.2126 * d[j] + 0.7152 * d[j + 1] + 0.0722 * d[j + 2]) / max;
    hist[Math.round(255 * y)]++;
    count++;
    if (y <= 0.01) lo++;
    if (y >= 0.99) hi++;
  }
  function pct(f) {
    let seen = 0;
    for (let i = 0; i < hist.length; i++) {
      seen += hist[i];
      if (seen >= count * f) return i;
    }
    return 255;
  }
  return {
    samples: count,
    pixels: w * h,
    shadowsBelow1pct: lo,
    lightsAbove99pct: hi,
    encodedLumaPercentiles8bit: [pct(0.01), pct(0.1), pct(0.5), pct(0.9), pct(0.99)],
  };
}

module.exports = { operators, validate, render, audit, summary };
