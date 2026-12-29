'use strict';

// Store-only ZIP for the OpenRaster interchange format. PNG entries are
// already compressed. No original metadata, file paths or user XML fields.
const { crc32 } = require('node:zlib');
const { check } = require('./common.cjs');
const { encode, sharp } = require('./image.cjs');

function archive(entries) {
  const body = [],
    index = [];
  let offset = 0;
  for (const [name, bytes] of entries) {
    const id = Buffer.from(name, 'utf8');
    const info = Buffer.alloc(30);
    info.writeUInt32LE(0x04034b50, 0);
    info.writeUInt16LE(20, 4);
    info.writeUInt16LE(0x800, 6);
    info.writeUInt16LE(33, 12); // 1980-01-01, stable DOS date
    info.writeUInt32LE(crc32(bytes), 14);
    info.writeUInt32LE(bytes.length, 18);
    info.writeUInt32LE(bytes.length, 22);
    info.writeUInt16LE(id.length, 26);
    body.push(info, id, bytes);
    const dir = Buffer.alloc(46);
    dir.writeUInt32LE(0x02014b50, 0);
    dir.writeUInt16LE(20, 4);
    info.copy(dir, 6, 4, 30);
    dir.writeUInt32LE(offset, 42);
    index.push(dir, id);
    offset += info.length + id.length + bytes.length;
    check(offset < 0xffffffff, 'Layer file exceeds the classic ZIP limit');
  }
  const end = Buffer.alloc(22),
    directory = Buffer.concat(index);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...body, directory, end]);
}

async function openRaster(base, output, master, audit) {
  const { width: w, height: h, channels: n, max, pixels: d } = base;
  const [x, y, dx, dy] = audit.changedRect;
  const transparent = n === 4;
  // Stacking non-opaque images would change their opacity. For RGBA, store
  // mutually exclusive complete versions instead of compositing alpha twice.
  let patch = master;
  if (!transparent) {
    const pix = new d.constructor(dx * dy * 4);
    for (let v = 0, j = 0; v < dy; v++)
      for (let u = 0; u < dx; u++, j += 4) {
        const k = ((v + y) * w + u + x) * 3,
          a = output.pixels;
        if (d[k] === a[k] && d[k + 1] === a[k + 1] && d[k + 2] === a[k + 2]) continue;
        pix[j] = a[k];
        pix[j + 1] = a[k + 1];
        pix[j + 2] = a[k + 2];
        pix[j + 3] = max;
      }
    patch = await encode({ ...base, pixels: pix, channels: 4, width: dx, height: dy });
  }
  const xml =
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<image version="0.0.3" w="' +
    w +
    '" h="' +
    h +
    '" name="fufupho"><stack>' +
    '<layer name="Retouch" src="data/retouch.png" x="' +
    (transparent ? 0 : x) +
    '" y="' +
    (transparent ? 0 : y) +
    '" opacity="1.0" visibility="visible" composite-op="svg:src-over"/>' +
    '<layer name="Source" src="data/base.png" x="0" y="0" opacity="1.0" visibility="' +
    (transparent ? 'hidden' : 'visible') +
    '" composite-op="svg:src-over"/>' +
    '</stack></image>';
  const thumb = await sharp(master)
    .resize({ width: 256, height: 256, fit: 'inside', withoutEnlargement: true })
    .png()
    .toBuffer();
  return archive([
    ['mimetype', Buffer.from('image/openraster')],
    ['stack.xml', Buffer.from(xml)],
    ['data/base.png', await encode(base)],
    ['data/retouch.png', patch],
    ['mergedimage.png', master],
    ['Thumbnails/thumbnail.png', thumb],
  ]);
}
module.exports = { openRaster };
