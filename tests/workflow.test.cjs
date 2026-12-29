'use strict';
const test = require('node:test');
const { spawnSync } = require('node:child_process');
const { crc32 } = require('node:zlib');
const {
  assert,
  fs,
  path,
  tmp,
  cli,
  sharp,
  decode,
  encode,
  fixture,
  json,
  synthetic,
  basePlan,
} = require('./support.cjs');

const binary = path.resolve(__dirname, '../skills/fufupho/scripts/fufupho.cjs');
const exec = (...args) =>
  spawnSync(process.execPath, [binary, ...args], { encoding: 'utf8', windowsHide: true });
const getJSON = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const example = (n) => path.resolve(__dirname, '../examples/' + n + '.json');

function archiveEntries(p) {
  const d = fs.readFileSync(p),
    ans = {};
  for (let i = 0; d.readUInt32LE(i) === 0x04034b50; ) {
    assert.equal(d.readUInt16LE(i + 8), 0);
    const len = d.readUInt32LE(i + 18),
      n = d.readUInt16LE(i + 26),
      head = i + 30 + n;
    const name = d.toString('utf8', i + 30, head),
      payload = d.subarray(head, head + len);
    assert.equal(d.readUInt32LE(i + 14), crc32(payload));
    ans[name] = payload;
    i = head + len;
  }
  return ans;
}

test('CLI handles Unicode paths, masks and a replay, with byte-safe no-overwrite', async (t) => {
  const p = tmp(t);
  const original = fs.readFileSync(fixture('coffee'));
  fs.writeFileSync(p('未改动 1.png'), original);
  const a = exec('inspect', p('未改动 1.png'), '--out', p('inspect'));
  assert.equal(a.status, 0);
  assert.ok(fs.existsSync(p('inspect', 'select.html')));
  const g = JSON.parse(a.stdout);
  assert.equal(g.source.width, 600);
  const plan = {
    version: 1,
    scope: 'target',
    text: 'protected',
    source: g.source,
    protect: ['print'],
    masks: { target: [{ rect: [180, 120, 150, 100] }], print: [{ rect: [193, 137, 43, 13] }] },
    steps: [{ op: 'tone', ev: 0.09, feather: 7 }],
  };
  json(p('修图.json'), plan);
  assert.equal(exec('plan', p('未改动 1.png'), p('修图.json'), '--out', p('mask')).status, 0);
  const b = exec('apply', p('未改动 1.png'), p('修图.json'), '--out', p('version 1'));
  assert.equal(b.status, 0, b.stderr);
  const out = JSON.parse(b.stdout);
  assert.equal(out.audit.ok, true);
  assert.deepEqual(fs.readFileSync(p('未改动 1.png')), original);
  const master = fs.readFileSync(out.master);
  assert.equal(exec('apply', p('未改动 1.png'), p('修图.json'), '--out', p('version 1')).status, 1);
  assert.deepEqual(fs.readFileSync(out.master), master);
  assert.equal(exec('verify', p('未改动 1.png'), p('修图.json'), out.master).status, 0);
  const f = await decode(master);
  f.pixels[3 * (138 * 600 + 204)] ^= 1;
  fs.writeFileSync(p('changed.png'), await encode(f));
  const check = exec('verify', p('未改动 1.png'), p('修图.json'), p('changed.png'));
  assert.equal(check.status, 2);
  assert.equal(JSON.parse(check.stdout).protectedChanged, 1);
  const c = exec(
    'apply',
    p('未改动 1.png'),
    p('version 1', 'recipe.json'),
    '--out',
    p('version 2'),
  );
  assert.equal(c.status, 0);
  assert.equal(JSON.parse(c.stdout).sha256, out.sha256);
  assert.ok(!fs.readFileSync(p('version 1', 'report.json'), 'utf8').includes(p()));
});

test('EXIF rotation is resolved once, file metadata omitted and ICC preserved', async (t) => {
  const p = tmp(t);
  const img = await sharp(fixture('chelsea'))
    .withMetadata({ orientation: 6 })
    .withExif({ IFD0: { Artist: 'private' } })
    .jpeg()
    .toBuffer();
  const f = await decode(img);
  assert.equal(f.width, 300);
  assert.equal(f.height, 451);
  fs.writeFileSync(p('source.jpg'), img);
  json(p('plan.json'), basePlan(f, [{ op: 'tone', ev: -0.2 }]));
  const r = await cli.main(['apply', p('source.jpg'), p('plan.json'), '--out', p('out')]);
  const result = await decode(r.master),
    m = await sharp(r.master).metadata();
  assert.equal(result.orientation, 1);
  assert.ok(!m.exif);
  assert.ok(f.icc && f.icc.equals(result.icc));
  assert.equal(r.audit.outsideChanged, 0);
  assert.ok(r.audit.changed > 0);
  const expected = await sharp(img, { ignoreIcc: true }).rotate(90).raw().toBuffer();
  assert.deepEqual(Buffer.from(f.pixels), expected);
});

test('16-bit PNG and flattened TIFF round-trip exactly, including alpha', async () => {
  for (const n of [3, 4]) {
    const f = synthetic(48, 50, 16, n);
    const png = await encode(f);
    const q = await decode(png);
    assert.deepEqual(q.pixels, f.pixels);
    const tif = await sharp(png).toColourspace('rgb16').tiff({ compression: 'lzw' }).toBuffer();
    const b = await decode(tif);
    assert.equal(b.depth, 16);
    assert.deepEqual(b.pixels, f.pixels);
  }
});

test('lossless proof comparison shows zero spurious changes on protected pixels', async (t) => {
  const p = tmp(t);
  const r = await cli.main(['apply', fixture('chelsea'), example('chelsea'), '--out', p('result')]);
  const page = fs.readFileSync(r.proof, 'utf8');
  const block = JSON.parse(page.match(/const data\s*=\s*(\{.*\});/)[1]);
  const panel = block.panels[0];
  assert.ok(panel.before.startsWith('data:image/png;base64,'));
  const load = async (s) =>
    sharp(Buffer.from(s.split(',')[1], 'base64'))
      .raw()
      .toBuffer();
  const [a, b, m, tags] = await Promise.all(
    [panel.before, panel.after, panel.active, panel.protect].map(load),
  );
  let changed = 0;
  for (let i = 0; i < a.length; i += 3) {
    if (a[i] === b[i] && a[i + 1] === b[i + 1] && a[i + 2] === b[i + 2]) continue;
    assert.equal(m[i], 255);
    assert.equal(tags[i], 0);
    changed++;
  }
  assert.ok(changed > 0);
  assert.ok(!page.includes('https://'));
});

test('OpenRaster contains an exact base, a correctly positioned delta and the verified composite', async (t) => {
  const p = tmp(t);
  const src = fixture('chelsea'),
    f = await decode(src);
  const recipe = basePlan(
    f,
    [{ op: 'tone', shadows: 16, feather: 6 }],
    [{ ellipse: [210, 154, 72, 42] }],
  );
  json(p('plan.json'), recipe);
  const r = await cli.main([
    'apply',
    src,
    p('plan.json'),
    '--out',
    p('out'),
    '--layers',
    '--no-proof',
  ]);
  const files = archiveEntries(p('out', 'layers.ora'));
  assert.equal(files.mimetype.toString(), 'image/openraster');
  assert.deepEqual(files['mergedimage.png'], fs.readFileSync(r.master));
  const [base, overlay, master] = await Promise.all(
    ['data/base.png', 'data/retouch.png', 'mergedimage.png'].map((k) => decode(files[k])),
  );
  assert.deepEqual(base.pixels, f.pixels);
  assert.ok(base.icc.equals(f.icc));
  const [, x, y] = files['stack.xml'].toString().match(/retouch\.png" x="(\d+)" y="(\d+)"/);
  for (let row = 0, k = 0; row < overlay.height; row++)
    for (let u = 0; u < overlay.width; u++, k += 4) {
      if (!overlay.pixels[k + 3]) continue;
      const j = ((row + +y) * base.width + u + +x) * 3;
      base.pixels.set(overlay.pixels.subarray(k, k + 3), j);
    }
  assert.deepEqual(base.pixels, master.pixels);
});

test('distill drops identity, unreviewed geometry and local instructions', async (t) => {
  const p = tmp(t);
  const a = getJSON(example('coffee'));
  a.masks = { private: [{ rect: [0, 0, 12, 12] }] };
  a.steps.push({ op: 'tone', mask: 'private', ev: 1 });
  json(p('private.json'), a);
  const result = await cli.main(['distill', p('private.json'), '--out', p('preset')]);
  assert.equal(result.skipped, 1);
  const draft = getJSON(p('preset', 'preset.draft.json'));
  assert.deepEqual(draft, { version: 1, text: 'review', scope: 'all', steps: a.steps.slice(0, 2) });
  await assert.rejects(
    cli.main(['apply', fixture('coffee'), p('preset', 'preset.draft.json'), '--out', p('bad')]),
    /text/,
  );
  assert.ok(!fs.existsSync(p('bad')));
});

test('batch isolates failures and never reports partial success as a complete job', async (t) => {
  const p = tmp(t);
  fs.copyFileSync(fixture('coffee'), p('photo.png'));
  fs.copyFileSync(example('coffee'), p('plan.json'));
  json(p('broken.json'), { version: 1, text: 'review', scope: 'all', steps: [] });
  json(p('manifest.json'), {
    version: 1,
    jobs: [
      { input: 'photo.png', recipe: 'broken.json' },
      { input: 'photo.png', recipe: 'plan.json' },
    ],
  });
  const result = exec('batch', p('manifest.json'), '--out', p('batch'), '--no-proof');
  assert.equal(result.status, 2, result.stderr);
  assert.ok(!fs.existsSync(p('batch', '001', 'master.png')));
  assert.ok(fs.existsSync(p('batch', '002', 'master.png')));
  assert.equal(getJSON(p('batch', 'batch.json')).results[1].ok, true);
});

test('unknown and duplicated flags, unchanged edits and mismatched colour profiles fail closed', async (t) => {
  const p = tmp(t);
  const src = fixture('chelsea');
  await assert.rejects(cli.main(['inspect', src, '--wrong']));
  await assert.rejects(cli.main(['inspect', src, '--out', p('x'), '--out', p('y')]));
  json(p('same.json'), {
    version: 1,
    text: 'none',
    scope: 'all',
    steps: [
      {
        op: 'curve',
        rgb: [
          [0, 0],
          [255, 255],
        ],
      },
    ],
  });
  await assert.rejects(cli.main(['apply', src, p('same.json'), '--out', p('bad')]), /No pixel/);
  const f = await decode(src);
  f.icc = undefined;
  fs.writeFileSync(p('untagged.png'), await encode(f));
  await assert.rejects(cli.main(['verify', src, p('same.json'), p('untagged.png')]), /ICC/);
});

test('the gallery indexes missing inputs without leaking paths, and still renders valid jobs', async (t) => {
  const p = tmp(t);
  fs.copyFileSync(fixture('coffee'), p('coffee.png'));
  fs.copyFileSync(example('coffee'), p('clean.json'));
  json(p('jobs.json'), {
    version: 1,
    jobs: [
      { input: 'sensitive-input.png', recipe: 'clean.json' },
      { input: 'coffee.png', recipe: 'clean.json' },
    ],
  });
  const run = await cli.main(['batch', p('jobs.json'), '--out', p('out')]);
  assert.equal(run.ok, false);
  assert.equal(run.results[0].ok, false);
  assert.equal(run.results[1].ok, true);
  assert.equal(run.review, p('out', 'review.html'));
  for (const name of ['review.html', 'batch.json']) {
    const content = fs.readFileSync(p('out', name), 'utf8');
    assert.ok(!content.includes('sensitive-input'));
    assert.ok(!content.includes(p()));
  }
  assert.ok(fs.existsSync(p('out', '002', 'proof.html')));
});

test('RGBA layer export stores separate visible and hidden versions without double alpha', async (t) => {
  const p = tmp(t);
  const f = synthetic(67, 59, 16, 4);
  fs.writeFileSync(p('input.png'), await encode(f));
  json(p('recipe.json'), basePlan(f, [{ op: 'tone', ev: 0.26 }]));
  const r = await cli.main([
    'apply',
    p('input.png'),
    p('recipe.json'),
    '--out',
    p('out'),
    '--layers',
    '--no-proof',
  ]);
  const files = archiveEntries(p('out', 'layers.ora'));
  assert.match(files['stack.xml'].toString(), /name="Source".*visibility="hidden"/);
  assert.deepEqual(files['data/retouch.png'], fs.readFileSync(r.master));
  const base = await decode(files['data/base.png']);
  assert.deepEqual(base.pixels, f.pixels);
});
