'use strict';

const zlib = require('node:zlib');
const { check, readFile, sha } = require('./common.cjs');
let sharp;
try {
  sharp = require('sharp');
} catch (err) {
  throw new Error(
    'Sharp is missing or incompatible. In the fufupho skill folder run npm ci --ignore-scripts --no-audit --no-fund. ' +
      err.message,
  );
}

const MAX_PIXELS = 64000000;
const SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const opts = { ignoreIcc: true, limitInputPixels: MAX_PIXELS, failOn: 'error' };

function chunk(type, payload) {
  const b = Buffer.allocUnsafe(12 + payload.length);
  b.writeUInt32BE(payload.length);
  b.write(type, 4, 4, 'ascii');
  payload.copy(b, 8);
  b.writeUInt32BE(zlib.crc32(b.subarray(4, b.length - 4)), b.length - 4);
  return b;
}

function colorChunks(bytes) {
  const keep = [];
  if (!bytes.subarray(0, 8).equals(SIG)) return keep;
  for (let p = 8; p + 12 <= bytes.length; ) {
    const len = bytes.readUInt32BE(p);
    const type = bytes.toString('ascii', p + 4, p + 8);
    check(p + len + 12 <= bytes.length, 'Truncated PNG');
    if (type === 'IDAT') break;
    check(
      !['cICP', 'mDCV', 'cLLI', 'acTL'].includes(type),
      'HDR-signalled or animated PNG requires a specialist workflow',
    );
    if (['sRGB', 'cHRM', 'gAMA'].includes(type)) {
      check(len === { sRGB: 1, cHRM: 32, gAMA: 4 }[type], 'Invalid PNG colour tag');
      keep.push(chunk(type, bytes.subarray(p + 8, p + 8 + len)));
    }
    p += len + 12;
  }
  return keep;
}

async function decode(file, { master = false } = {}) {
  const bytes = Buffer.isBuffer(file) ? file : readFile(file);
  const img = sharp(bytes, opts);
  const m = await img.metadata();
  const tags = colorChunks(bytes);
  check(
    ['jpeg', 'png', 'tiff'].includes(m.format) && (!m.pages || m.pages === 1),
    'Use a single RGB JPEG, PNG or flattened TIFF. Develop RAW separately.',
  );
  check(
    !master || (m.format === 'png' && (!m.orientation || m.orientation === 1)),
    'Verification requires a lossless, upright PNG master',
  );
  check(
    (m.space === 'srgb' || m.space === 'rgb16') && [3, 4].includes(m.channels),
    'Input must be RGB or RGBA. Convert grayscale or CMYK explicitly before editing.',
  );
  check(
    ['uchar', 'ushort'].includes(m.depth) &&
      (!m.bitsPerSample || [8, 16].includes(m.bitsPerSample)),
    'Only 8- and 16-bit integer channels are supported',
  );
  check(!m.hasProfile || m.icc?.length, 'Could not read the embedded colour profile');
  if (m.icc) check(m.icc.toString('ascii', 16, 20) === 'RGB ', 'Expected an RGB ICC profile');
  const depth = m.depth === 'ushort' ? 16 : 8;
  const space = depth === 16 ? 'rgb16' : 'srgb';
  const decoded = await img
    .autoOrient()
    .toColourspace(space)
    .raw({ depth: m.depth })
    .toBuffer({ resolveWithObject: true });
  const { width, height, channels } = decoded.info;
  check(
    channels === m.channels && width * height <= MAX_PIXELS,
    'Unexpected decoded channel count or size',
  );
  const pixels =
    depth === 16
      ? new Uint16Array(decoded.data.buffer, decoded.data.byteOffset, decoded.data.length / 2)
      : new Uint8Array(decoded.data.buffer, decoded.data.byteOffset, decoded.data.length);
  check(pixels.length === width * height * channels, 'Decoded buffer size mismatch');
  return {
    width,
    height,
    channels,
    depth,
    pixels,
    max: depth === 16 ? 65535 : 255,
    icc: m.icc,
    tags,
    orientation: m.orientation || 1,
    format: m.format,
    gainMap: !!m.gainMap?.image,
    sourceSha256: sha(bytes),
    colorId: m.icc ? sha(m.icc) : tags.length ? sha(Buffer.concat(tags)) : null,
  };
}

function raw(frame) {
  const { pixels, width, height, channels } = frame;
  return sharp(pixels, { raw: { width, height, channels }, limitInputPixels: MAX_PIXELS });
}

async function encode(frame) {
  const output = await raw(frame)
    .toColourspace(frame.depth === 16 ? 'rgb16' : 'srgb')
    .png({ compressionLevel: 5, adaptiveFiltering: true, palette: false })
    .toBuffer();
  // Attach the original profile without transforming the byte values.
  // Keep standard PNG transfer/primary tags when present. Drop EXIF/XMP,
  // GPS, previews and unrelated metadata rather than leaking it to exports.
  const tags = frame.tags.slice();
  if (frame.icc) {
    check(
      !tags.some((c) => c.toString('ascii', 4, 8) === 'sRGB'),
      'Conflicting PNG ICC and sRGB tags',
    );
    tags.unshift(
      chunk('iCCP', Buffer.concat([Buffer.from('RGB\0\0'), zlib.deflateSync(frame.icc)])),
    );
  }
  return Buffer.concat([output.subarray(0, 33), ...tags, output.subarray(33)]);
}

function describe(f) {
  const { width, height, channels, depth, orientation, format, gainMap, colorId, sourceSha256 } = f;
  return {
    width,
    height,
    channels,
    depth,
    orientation,
    format,
    gainMap,
    sourceSha256,
    iccBytes: f.icc?.length || 0,
    colorId,
    coordinateSpace: 'upright pixels, origin top left',
  };
}

async function maskPng(binary, width, height) {
  return sharp(binary, { raw: { width, height, channels: 1 } })
    .toColourspace('b-w')
    .png()
    .toBuffer();
}

function sameSpace(src, dst) {
  check(src.width === dst.width && src.height === dst.height, 'Dimensions differ');
  check(
    src.channels === dst.channels && src.depth === dst.depth,
    'Channel count or bit depth differs',
  );
  check(
    src.colorId === dst.colorId && (src.icc?.length || 0) === (dst.icc?.length || 0),
    'Colour tags or ICC profile differ',
  );
}

module.exports = { sharp, MAX_PIXELS, decode, raw, encode, describe, maskPng, sameSpace };
