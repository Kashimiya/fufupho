'use strict';

// Fit crop + independent display scales, with held-out checkpoints.
// Coordinates in the reference screenshot never become image data.
const { check, fields, array, number } = require('./common.cjs');
const { sourceInfo } = require('./proof.cjs');

function fit(points, axis) {
  let mx = 0,
    my = 0;
  for (const p of points) {
    mx += p[axis];
    my += p[axis + 2];
  }
  mx /= points.length;
  my /= points.length;
  let xx = 0,
    xy = 0;
  for (const p of points) {
    xx += (p[axis] - mx) ** 2;
    xy += (p[axis] - mx) * (p[axis + 2] - my);
  }
  check(xx > 1, 'Use well-separated landmarks on both axes');
  const scale = xy / xx,
    offset = my - scale * mx;
  check(scale > 0 && Number.isFinite(offset), 'Rotation or mirroring needs a different mapping');
  return { scale, offset, at: (t) => scale * t + offset };
}

function register(frame, annotation) {
  fields(annotation, ['version', 'view', 'pairs', 'checks', 'marks'], 'annotation');
  check(annotation.version === 1, 'Use annotation version 1');
  const [vw, vh] = array(annotation.view, 2, 'view');
  number(vw, 2, 100000, 'view width', true);
  number(vh, 2, 100000, 'view height', true);
  const src = sourceInfo(frame);
  function verifyXY(x, y, w, h) {
    number(x, 0, w, 'horizontal position');
    number(y, 0, h, 'vertical position');
  }
  for (const [name, min] of [
    ['pairs', 3],
    ['checks', 1],
  ]) {
    const list = annotation[name];
    check(
      Array.isArray(list) && list.length >= min && list.length <= 256,
      'Supply ' + min + ' or more ' + name,
    );
    for (const p of list) {
      const [x, y, u, v] = array(p, 4, 'landmark');
      verifyXY(x, y, vw, vh);
      verifyXY(u, v, src.width, src.height);
    }
  }
  const { pairs, checks } = annotation;
  for (const c of checks)
    check(
      !pairs.some((p) => Math.hypot(p[0] - c[0], p[1] - c[1]) < 2),
      'Use a separate check point',
    );
  const x = fit(pairs, 0),
    y = fit(pairs, 1);
  const err = (p) => Math.hypot((x.at(p[0]) - p[2]) / x.scale, (y.at(p[1]) - p[3]) / y.scale);
  const maxError = Math.max(...pairs.concat(checks).map(err));
  check(
    maxError <= 2,
    'Landmarks disagree by more than two preview pixels. Recheck cropping, scale or rotation.',
  );
  const spread = Math.abs(x.scale / y.scale - 1);
  check(spread <= 0.08, 'Check nonuniform scaling or rotation before transferring the selection');
  check(
    Array.isArray(annotation.marks) &&
      annotation.marks.length > 0 &&
      annotation.marks.length <= 256,
    'Provide 1..256 marks',
  );
  function map(p) {
    const [a, b] = array(p, 2, 'point');
    verifyXY(a, b, vw, vh);
    const u = x.at(a),
      v = y.at(b);
    verifyXY(u, v, src.width, src.height);
    return [u, v].map((n) => Math.round(n * 1000) / 1000);
  }
  const draft = {
    version: 1,
    source: src,
    text: 'review',
    scope: 'edit',
    protect: [],
    masks: { edit: [] },
    steps: [],
  };
  for (const mark of annotation.marks) {
    fields(mark, ['mode', 'ellipse', 'rect', 'polygon', 'stroke', 'radius'], 'mark');
    check(mark.mode === 'edit' || mark.mode === 'protect', 'Each mark needs mode edit or protect');
    const lock = mark.mode === 'protect';
    const shapes = ['rect', 'ellipse', 'stroke', 'polygon'].filter((k) => Object.hasOwn(mark, k));
    check(shapes.length === 1, 'Specify one geometry per mark');
    const type = shapes[0],
      q = mark[type];
    let shape;
    // Inset edit bounds and expand locks by the observed registration error.
    const e = (lock ? -1 : 1) * (maxError < 1e-7 ? 0 : maxError);
    if (type === 'rect' || type === 'ellipse') {
      const [a, b, c, d] = array(q, 4, type);
      number(c, 0.5, vw, 'horizontal extent');
      number(d, 0.5, vh, 'vertical extent');
      if (type === 'rect') {
        const first = map([a, b]),
          last = map([a + c, b + d]);
        const roundMin = lock ? Math.floor : Math.ceil,
          roundMax = lock ? Math.ceil : Math.floor;
        const left = Math.max(0, roundMin(first[0] + e * x.scale)),
          top = Math.max(0, roundMin(first[1] + e * y.scale));
        const width = Math.min(src.width, roundMax(last[0] - e * x.scale)) - left;
        const height = Math.min(src.height, roundMax(last[1] - e * y.scale)) - top;
        check(width > 0 && height > 0, 'Selection smaller than the mapping uncertainty');
        shape = { rect: [left, top, width, height] };
      } else {
        const [u, v] = map([a, b]);
        const rx = (c - e) * x.scale,
          ry = (d - e) * y.scale;
        check(
          rx >= 0.5 &&
            ry >= 0.5 &&
            u - rx >= 0 &&
            v - ry >= 0 &&
            u + rx <= src.width &&
            v + ry <= src.height,
          'Ellipse is outside the canvas or too small',
        );
        shape = { ellipse: [u, v, rx, ry] };
      }
    } else {
      check(
        Array.isArray(q) && q.length >= (type === 'polygon' ? 3 : 1) && q.length <= 4096,
        'Bad marked path',
      );
      shape = { [type]: q.map(map) };
      if (type === 'stroke') {
        const r = number(mark.radius, 0.5, Math.max(vw, vh), 'radius');
        shape.radius = (r - e) * (lock ? Math.max(x.scale, y.scale) : Math.min(x.scale, y.scale));
        check(shape.radius >= 0.5, 'Stroke smaller than the mapping uncertainty');
      }
    }
    if (lock) {
      draft.protect = ['lock'];
      (draft.masks.lock ??= []).push(shape);
    } else draft.masks.edit.push(shape);
  }
  check(draft.masks.edit.length, 'Add at least one edit mark');
  return {
    draft,
    mapping: {
      scale: [x.scale, y.scale],
      offset: [x.offset, y.offset],
      maxErrorPreviewPx: maxError,
      maxResidualNativePx: Math.max(
        ...pairs.concat(checks).map((p) => Math.hypot(x.at(p[0]) - p[2], y.at(p[1]) - p[3])),
      ),
      note: 'Draft only. Inspect the projected mask and all boundaries at native size before editing.',
    },
  };
}

module.exports = { register };
