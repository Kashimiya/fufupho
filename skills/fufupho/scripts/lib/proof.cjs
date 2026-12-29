'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { sharp, encode, maskPng } = require('./image.cjs');
const { save } = require('./common.cjs');

// Use the actual file's colour profile for proofing only. The edited pixels
// are never reconstructed from an 8-bit JPEG preview or a browser canvas.
async function preview(bytes, side = 1800, box = null, lossless = false) {
  let pipeline = sharp(bytes).autoOrient();
  if (box) pipeline = pipeline.extract(box);
  pipeline
    .resize({
      width: side,
      height: side,
      fit: 'inside',
      withoutEnlargement: true,
      fastShrinkOnLoad: false,
    })
    .flatten({ background: '#303632' })
    .toColourspace('srgb');
  return lossless
    ? pipeline.png().toBuffer()
    : pipeline.jpeg({ quality: 94, chromaSubsampling: '4:4:4' }).toBuffer();
}

const url = (data, mime = 'jpeg') => 'data:image/' + mime + ';base64,' + data.toString('base64');

function page(data) {
  const folder = path.resolve(__dirname, '../../assets');
  const html = fs.readFileSync(path.join(folder, 'studio.html'), 'utf8');
  data.logo = url(fs.readFileSync(path.join(folder, 'icon.png')), 'png');
  // No filenames, prompts or arbitrary plan fields are interpolated into HTML.
  const token = /\/\*FUFUPHO_DATA\*\/\s*null/;
  if (!token.test(html)) throw new Error('Missing studio data slot');
  return html.replace(token, () => JSON.stringify(data).replaceAll('<', '\\u003c'));
}
function sourceInfo(frame) {
  return { width: frame.width, height: frame.height, sha256: frame.sourceSha256 };
}
async function selection(frame, source, dir) {
  const jpeg = await preview(source, 2250);
  save(dir, 'preview.jpg', jpeg);
  save(dir, 'select.html', page({ mode: 'select', src: sourceInfo(frame), before: url(jpeg) }));
}

function focusBox(w, h, b) {
  const [x, y, dx, dy] = b;
  const pad = Math.max(45, Math.round(0.19 * Math.max(dx, dy)));
  const left = Math.max(0, x - pad),
    top = Math.max(0, y - pad);
  return {
    left,
    top,
    width: Math.min(w - left, dx + x + pad - left),
    height: Math.min(h - top, dy + y + pad - top),
  };
}

async function proof(frame, outBytes, out, zones, result, dir) {
  const { width: w, height: h, channels: n, pixels: a, max } = frame;
  const diff = Buffer.alloc(w * h),
    b = out.pixels;
  for (let p = 0, j = 0; p < diff.length; p++, j += n) {
    const gap = Math.max(
      Math.abs(a[j] - b[j]),
      Math.abs(a[j + 1] - b[j + 1]),
      Math.abs(a[j + 2] - b[j + 2]),
    );
    diff[p] = gap ? Math.min(255, 55 + Math.round((1200 * gap) / max)) : 0;
  }
  const data = {
    mode: 'proof',
    src: sourceInfo(frame),
    audit: result,
    sdr: frame.gainMap,
    panels: [],
  };
  // Both panes must enter the same decoder. Different JPEG blocks could
  // otherwise introduce spurious changes just outside a small mask.
  const source = await encode(frame);
  const active = zones.active,
    protect = zones.protect;
  for (const clip of [null, ...(result.changedRect ? [focusBox(w, h, result.changedRect)] : [])]) {
    if (clip && clip.width * clip.height > w * h * 0.72) continue;
    const side = clip ? 1600 : 1840;
    const toMask = async (bytes) => {
      let im = sharp(bytes, { raw: { width: w, height: h, channels: 1 } });
      if (clip) im = im.extract(clip);
      const result = await im
        .resize({ width: side, height: side, fit: 'inside', withoutEnlargement: true })
        .toColourspace('b-w')
        .png()
        .toBuffer();
      return url(result, 'png');
    };
    const panel = {
      before: url(await preview(source, side, clip, true), 'png'),
      after: url(await preview(outBytes, side, clip, true), 'png'),
      diff: await toMask(diff),
      active: await toMask(active),
      protect: await toMask(protect),
    };
    data.panels.push(panel);
  }
  save(dir, 'proof.html', page(data));
}

async function maskFiles(zones, frame, dir) {
  const { width: w, height: h } = frame;
  save(dir, 'editable.png', await maskPng(zones.active, w, h));
  save(dir, 'protected.png', await maskPng(zones.protect, w, h));
}

function gallery(results, dir) {
  const html = fs.readFileSync(path.resolve(__dirname, '../../assets/gallery.html'), 'utf8');
  const token = /\/\*FUFUPHO_BATCH\*\/\s*null/;
  if (!token.test(html)) throw new Error('Missing batch data slot');
  const rows = results.map((r) => ({ ok: r.ok, caution: !!r.audit?.warnings?.length }));
  save(
    dir,
    'review.html',
    html.replace(token, () => JSON.stringify(rows)),
  );
}
module.exports = { selection, proof, preview, maskFiles, sourceInfo, gallery };
