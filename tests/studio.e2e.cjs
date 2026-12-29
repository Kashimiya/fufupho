'use strict';
/* global document, innerWidth */
// Optional browser check. Only uses bundled public fixtures and offline pages.
const { chromium } = require('playwright');
const { path, fs, fixture, cli, assert } = require('./support.cjs');
const { pathToFileURL } = require('node:url');
const os = require('node:os');

(async () => {
  const root = process.env.FUFUPHO_E2E_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'fufupho-ui-'));
  fs.mkdirSync(root, { recursive: true });
  const p = (...s) => path.resolve(root, ...s);
  const img = fixture('coffee');
  await cli.main(['inspect', img, '--out', p('guide')]);
  const browser = await chromium.launch({
    headless: true,
    channel: process.env.FUFUPHO_BROWSER || undefined,
  });
  try {
    const ctx = await browser.newContext({
      acceptDownloads: true,
      locale: 'zh-CN',
      viewport: { width: 1240, height: 890 },
    });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (err) => errors.push(err.message));
    page.on('request', (req) => {
      if (!/^(file|data|blob):/.test(req.url())) errors.push('Unexpected network request');
    });
    const show = async (url) => {
      await page.goto(pathToFileURL(url).href);
      await page.locator('#stage').waitFor({ state: 'visible', timeout: 5000 });
      await page.evaluate(async () => {
        await Promise.all([...document.images].filter((s) => s.src).map((s) => s.decode()));
      });
    };
    await show(p('guide', 'select.html'));
    const rect = await page.locator('#stage').boundingBox();
    async function drag(ax, ay, bx, by) {
      await page.mouse.move(rect.x + rect.width * ax, rect.y + rect.height * ay);
      await page.mouse.down();
      await page.mouse.move(rect.x + rect.width * bx, rect.y + rect.height * by, { steps: 14 });
      await page.mouse.up();
    }
    await drag(0.15, 0.1, 0.73, 0.85);
    await page.click('#m-lock');
    await page.click('#s-rect');
    await drag(0.34, 0.32, 0.61, 0.51);
    await page.click('#s-stroke');
    await drag(0.25, 0.7, 0.35, 0.76);
    await page.click('#undo');
    await page.click('#redo');
    await page.click('#download');
    assert.ok((await page.locator('#status').textContent()).length > 0);
    await page.selectOption('#text', 'none');
    await page.screenshot({ path: p('select.png') });
    const wait = page.waitForEvent('download', { timeout: 4000 });
    await page.click('#download');
    const file = await wait;
    await file.saveAs(p('draft.json'));
    const recipe = JSON.parse(fs.readFileSync(p('draft.json'), 'utf8'));
    assert.deepEqual(recipe.masks.edit[0].ellipse.map(Math.round), [264, 190, 174, 150]);
    assert.equal(recipe.masks.lock.length, 2);
    recipe.steps = [{ op: 'tone', ev: 0.5, feather: 10 }];
    fs.writeFileSync(p('plan.json'), JSON.stringify(recipe));
    const out = await cli.main(['apply', img, p('plan.json'), '--out', p('render')]);
    assert.ok(out.audit.ok);
    await show(out.proof);
    await page.screenshot({ path: p('proof.png') });
    for (const id of ['before', 'after', 'protect', 'active', 'diff', 'slide'])
      await page.click('#m-' + id);
    await page.click('#in');
    await page.click('#pan');
    await page.click('#fit');
    await page.click('#pan');
    await page.click('#lang');
    assert.equal(await page.locator('html').getAttribute('lang'), 'en');
    await page.setViewportSize({ width: 390, height: 810 });
    await page.screenshot({ path: p('mobile.png') });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    const jobs = await cli.main([
      'batch',
      path.resolve(__dirname, '../examples/study.json'),
      '--out',
      p('series'),
    ]);
    await page.setViewportSize({ width: 1240, height: 890 });
    await page.goto(pathToFileURL(jobs.review).href);
    const pane = page.frameLocator('#review');
    await pane.locator('#stage').waitFor({ state: 'visible', timeout: 5000 });
    assert.match(await pane.locator('#size').textContent(), /600 × 400/);
    await page.click('#next');
    await pane.getByText(/451 × 300/).waitFor({ timeout: 5000 });
    await pane.locator('#m-protect').click({ timeout: 5000 });
    assert.equal(await page.locator('#file').getAttribute('href'), '002/master.png');
    await page.click('#lang');
    await pane.getByRole('button', { name: 'Before', exact: true }).waitFor({ timeout: 5000 });
    assert.equal(await page.locator('html').getAttribute('lang'), 'en');
    assert.equal(await pane.locator('html').getAttribute('lang'), 'en');
    await page.click('#lang');
    await pane
      .getByText('原图', { exact: true })
      .first()
      .waitFor({ state: 'attached', timeout: 5000 });
    await page.screenshot({ path: p('gallery.png') });
    assert.deepEqual(errors, []);
    console.log(
      'Studio passed: draft, projection, mask locks, render, proof, zoom, offline, mobile.',
    );
  } finally {
    await browser.close();
    if (!process.env.FUFUPHO_E2E_DIR) fs.rmSync(root, { recursive: true, force: true });
  }
})().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});
