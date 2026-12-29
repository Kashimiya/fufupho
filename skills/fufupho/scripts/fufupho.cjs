#!/usr/bin/env node
'use strict';

// Command-line tool. stdout is a single JSON result, stderr a single JSON
// diagnostic on failure. No prompts, network clients, or implicit overwrites.
const path = require('node:path');
const { openRaster } = require('./lib/layers.cjs');
const { register } = require('./lib/registration.cjs');
const {
  check,
  fields,
  readFile,
  readJSON,
  asset,
  outputDir,
  save,
  json,
  sha,
} = require('./lib/common.cjs');
const { sharp, decode, encode, describe, MAX_PIXELS } = require('./lib/image.cjs');
const { validate, render, audit, summary, operators } = require('./lib/engine.cjs');
const { proof, selection, maskFiles, sourceInfo, gallery } = require('./lib/proof.cjs');
const version = require('../package.json').version;
const help = [
  'doctor',
  'inspect INPUT [--out NEW_DIR]',
  'locate INPUT ANNOTATION --out NEW_DIR',
  'plan INPUT RECIPE --out NEW_DIR [--allow-patch]',
  'apply INPUT RECIPE --out NEW_DIR [--sdr] [--layers] [--allow-patch] [--no-proof]',
  'verify INPUT RECIPE MASTER.png',
  'distill APPROVED_RECIPE --out NEW_DIR',
  'batch MANIFEST --out NEW_DIR [--sdr] [--layers] [--no-proof]',
];

function parse(argv) {
  const op = argv[0];
  if (!op || ['-h', '--help', 'help'].includes(op)) return { op: 'help' };
  const signature = {
    doctor: [0],
    inspect: [1, '--out'],
    locate: [2, '--out'],
    plan: [2, '--out', '--allow-patch'],
    apply: [2, '--out', '--sdr', '--allow-patch', '--no-proof', '--layers'],
    verify: [3],
    distill: [1, '--out'],
    batch: [1, '--out', '--sdr', '--no-proof', '--layers'],
  };
  check(Object.hasOwn(signature, op), 'Unknown command. Try --help');
  const args = [],
    flags = new Set();
  let dir;
  for (let i = 1; i < argv.length; i++) {
    const option = argv[i];
    if (!option.startsWith('--')) {
      args.push(option);
      continue;
    }
    check(
      signature[op].includes(option) && !flags.has(option),
      'Unexpected or repeated option: ' + option,
    );
    flags.add(option);
    if (option === '--out') {
      dir = argv[++i];
      check(dir && !dir.startsWith('--'), 'Expected a new output directory');
    }
  }
  check(args.length === signature[op][0], 'Wrong argument count. Try --help');
  if (['apply', 'plan', 'batch', 'distill', 'locate'].includes(op))
    check(dir, 'Missing --out NEW_DIR');
  return {
    op,
    args,
    dir,
    sdr: flags.has('--sdr'),
    allowPatch: flags.has('--allow-patch'),
    noProof: flags.has('--no-proof'),
    layers: flags.has('--layers'),
  };
}

function doctor() {
  return {
    version,
    node: process.versions.node,
    sharp: sharp.versions.sharp,
    libvips: sharp.versions.vips,
    maxPixels: MAX_PIXELS,
    operators: Object.keys(operators),
    network: false,
    externalPatchDefault: false,
  };
}

async function job(input, recipe, output, opts) {
  const source = readFile(input);
  const frame = await decode(source);
  const plan = readJSON(recipe);
  const root = path.dirname(path.resolve(recipe));
  const zones = await validate(frame, plan, root, {
    allowPatch: opts.allowPatch,
    audit: opts.op === 'verify',
    preflight: opts.op === 'plan',
  });
  if (opts.op === 'verify') {
    const candidate = await decode(opts.args[2], { master: true });
    const metrics = audit(frame, candidate, zones);
    return { version, check: 'change boundaries, alpha and colour metadata', ...metrics };
  }
  if (opts.op === 'plan') {
    const dir = outputDir(output);
    await maskFiles(zones, frame, dir);
    const res = {
      source: describe(frame),
      masks: zones.summary,
      operators: plan.steps.map((t) => t.op),
    };
    json(dir, 'regions.json', res);
    return res;
  }
  check(
    !frame.gainMap || opts.sdr,
    'Gain-map JPEG detected. The master is SDR. Keep the HDR original and use --sdr only for an approved SDR derivative.',
  );
  const { edited, steps } = await render(frame, plan, root, zones);
  const master = await encode(edited);
  const decoded = await decode(master, { master: true });
  const metrics = audit(frame, decoded, zones);
  check(metrics.ok, 'Master failed protection checks. No master released.');
  check(
    decoded.pixels.length === edited.pixels.length &&
      Buffer.from(
        decoded.pixels.buffer,
        decoded.pixels.byteOffset,
        decoded.pixels.byteLength,
      ).equals(
        Buffer.from(edited.pixels.buffer, edited.pixels.byteOffset, edited.pixels.byteLength),
      ),
    'Lossless round-trip failed. No master released.',
  );
  check(metrics.changed > 0, 'No pixel changed. Check the mask and amounts. No master released.');
  for (let i = 0; i < steps.length; i++)
    if (steps[i].changed === 0) metrics.warnings.push('Step ' + (i + 1) + ' changed no pixels');
  if (frame.gainMap)
    metrics.warnings.push('SDR rendition only. The original gain-map JPEG is unchanged.');
  const bound = { ...structuredClone(plan), source: sourceInfo(frame) };
  const dir = outputDir(output);
  let serial = 0;
  for (const [name, bytes] of zones.snapshots) {
    const filename = 'mask-' + ++serial + '.png';
    bound.masks[name] = [{ png: filename }];
    save(dir, filename, bytes);
  }
  if (zones.donor) {
    const filename = 'patch.png';
    bound.steps.find((s) => s.op === 'patch').file = filename;
    save(dir, filename, await encode(zones.donor));
  }
  const report = {
    version,
    engine: doctor(),
    source: describe(frame),
    output: describe(decoded),
    recipeSha256: sha(Buffer.from(JSON.stringify(bound))),
    externalPatch: zones.hasPatch,
    masks: zones.summary,
    steps,
    audit: metrics,
    levels: { before: summary(frame), after: summary(decoded) },
  };
  await maskFiles(zones, frame, dir);
  if (!opts.noProof) await proof(frame, master, decoded, zones, metrics, dir);
  if (opts.layers) save(dir, 'layers.ora', await openRaster(frame, decoded, master, metrics));
  json(dir, 'report.json', report);
  json(dir, 'recipe.json', bound);
  // Write the master last. Preserve any existing files, including on failure.
  save(dir, 'master.png', master);
  return {
    version,
    ok: true,
    master: path.join(output, 'master.png'),
    proof: opts.noProof ? null : path.join(output, 'proof.html'),
    audit: metrics,
    sha256: report.output.sourceSha256,
  };
}

async function batch(manifest, opts) {
  const data = fields(readJSON(manifest), ['version', 'jobs'], 'manifest');
  check(
    data.version === 1 &&
      Array.isArray(data.jobs) &&
      data.jobs.length > 0 &&
      data.jobs.length <= 500,
    'Use a version 1 manifest with 1..500 explicit jobs',
  );
  const root = path.dirname(path.resolve(manifest));
  // Validate the manifest structure before writing. Resolve every input
  // independently so an unavailable file does not hide the remaining jobs.
  const jobs = data.jobs.map((item) => {
    fields(item, ['input', 'recipe'], 'job');
    check(
      typeof item.input === 'string' && typeof item.recipe === 'string',
      'Each job needs input and recipe paths',
    );
    return item;
  });
  const out = outputDir(opts.dir);
  const results = [];
  for (const [idx, item] of jobs.entries()) {
    const name = String(idx + 1).padStart(3, '0');
    try {
      const file = asset(root, item.input),
        recipe = asset(root, item.recipe);
      const result = await job(file, recipe, path.join(out, name), {
        ...opts,
        op: 'apply',
        allowPatch: false,
      });
      results.push({ job: name, ok: true, sha256: result.sha256, audit: result.audit });
    } catch (err) {
      // Keep the index portable. Diagnostics for an individual file go to the caller only.
      results.push({
        job: name,
        ok: false,
        reason: err.code || 'invalid job',
        detail: err.message,
      });
    }
  }
  json(out, 'batch.json', { version, results: results.map(({ detail, ...r }) => r) });
  if (!opts.noProof) gallery(results, out);
  return {
    ok: results.every((r) => r.ok),
    review: opts.noProof ? null : path.join(opts.dir, 'review.html'),
    results,
  };
}

async function main(argv) {
  const o = parse(argv);
  if (o.op === 'help') return { name: 'fufupho', version, usage: help };
  if (o.op === 'doctor') return doctor();
  if (o.op === 'locate') {
    const frame = await decode(o.args[0]);
    const { draft, mapping } = register(frame, readJSON(o.args[1]));
    const scaffold = {
      ...draft,
      text: draft.protect.length ? 'protected' : 'none',
      steps: [{ op: 'tone', ev: 0.01 }],
    };
    const zones = await validate(frame, scaffold, '.');
    const dir = outputDir(o.dir);
    await maskFiles(zones, frame, dir);
    json(dir, 'mapping.json', mapping);
    json(dir, 'recipe.draft.json', draft);
    return mapping;
  }
  if (o.op === 'distill') {
    const approved = readJSON(o.args[0]);
    check(
      approved.version === 1 &&
        approved.scope === 'all' &&
        Array.isArray(approved.steps) &&
        approved.steps.length <= 64,
      'Only extract colour parameters from a version 1 global recipe',
    );
    const steps = approved.steps.filter(
      (t) =>
        t && ['tone', 'curve', 'gradient'].includes(t.op) && !('mask' in t) && !('feather' in t),
    );
    check(steps.length, 'No portable, unmasked colour steps');
    // Whitelist operator fields and values before copying anything from a plan.
    const draft = { version: 1, text: 'none', scope: 'all', steps };
    await validate({ width: 1, height: 1, channels: 3 }, draft, '.', { preflight: true });
    draft.text = 'review';
    json(outputDir(o.dir), 'preset.draft.json', draft);
    return {
      ok: true,
      kept: steps.length,
      skipped: approved.steps.length - steps.length,
      note: 'Inspect each new source and protect its text and features before applying this draft.',
    };
  }
  if (o.op === 'inspect') {
    const source = readFile(o.args[0]);
    const frame = await decode(source);
    const report = { ...describe(frame), levels: summary(frame), source: sourceInfo(frame) };
    if (o.dir) {
      const dir = outputDir(o.dir);
      json(dir, 'inspect.json', report);
      await selection(frame, source, dir);
    }
    return report;
  }
  if (o.op === 'batch') return batch(o.args[0], o);
  return job(o.args[0], o.args[1], o.dir, o);
}

if (require.main === module) {
  main(process.argv.slice(2))
    .then((result) => {
      process.stdout.write(JSON.stringify(result, null, 2) + '\n');
      if (result.ok === false) process.exitCode = 2;
    })
    .catch((err) => {
      process.exitCode = 1;
      process.stderr.write(JSON.stringify({ ok: false, error: err.message }) + '\n');
    });
}
module.exports = { main, parse, job, doctor };
