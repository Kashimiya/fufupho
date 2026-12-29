# 贡献一条可以复现的经验 / Contributing

一次修图经验要能教会下一次操作，也要说明什么时候不适用。

1. 描述症状和目标。例如镜片上下的脸颊轮廓错位，镜框本身的位置应保持原样。
2. 构造最小测试。优先使用合成色块、倾斜框线、模拟水点或有明确许可的公开照片。用一条受保护的笔画模拟框线，在两侧取点验证校正。参考 [edge.test.cjs](tests/edge.test.cjs)。
3. 说明操作和禁区。记录选区内的目标、需要保持不变的文字或物件、不能使用此办法的反例。
4. 证明效果。检查原尺寸输出、差异图和报告。增加一个在修复前会失败、修复后通过的测试。确认其他用途未退化。
5. 只提交可共享内容。不要提交客户原图、个人版本、聊天记录、坐标标注、EXIF、私有路径、模型密钥、含底图的工程或预览。新样片须明确来源与再分发许可。

## Local checks

Use a clean Node.js 22.12+ checkout. Node.js 24 is recommended.

```sh
npm ci --prefix skills/fufupho --ignore-scripts --no-audit --no-fund
node --test tests/*.test.cjs
node skills/fufupho/scripts/fufupho.cjs batch examples/study.json --out work/regression --layers
```

For an optional browser pass run `node tests/studio.e2e.cjs` in a development environment with Playwright and Chromium available. `FUFUPHO_BROWSER=chrome` selects an already installed Chrome for an isolated, headless test. The test opens only local generated pages. Use a new `FUFUPHO_E2E_DIR` to keep the screenshots. These are development dependencies only.

## Review criteria

- Prefer a measurable, targeted correction over a broader default. Keep the CLI offline, preserve the original and fail closed on ambiguous or unsupported inputs.
- A local operator must never write outside its declared mask. Protection wins, including at antialiased edges. Exact alpha, profile and orientation-aware pixel tests matter more than a high average similarity score.
- Check the aesthetic result at normal scale and native resolution. Include a counterexample, such as a specular highlight that should remain or a protected label crossing an edit.
- A successful look is a candidate for a reviewed colour recipe. Geometry belongs to one image. Never transfer an identity, signature, mask or file digest into reusable presets.
- Do not submit private material or data taken from real assignments. An issue with anonymous measurements and a synthetic fixture is enough. Nothing is sent automatically.
