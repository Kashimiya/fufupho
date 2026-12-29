<p align="center"><img src="skills/fufupho/assets/pho.png" alt="A bowl of phở with a camera aperture on its side" width="134"></p>
<h1 align="center">fufupho</h1>
<p align="center"><strong>Local photo retouching with verifiable edit boundaries.</strong></p>
<p align="center"><a href="README.md">中文</a> · <a href="examples">Examples</a> · <a href="skills/fufupho/references/recipes.md">Recipe guide</a> · <a href="LICENSE">MIT</a></p>

Use fufupho as a Codex skill or a local command-line tool. Start from a specific source, mark what should change and what must survive, apply a repeatable edit, then check the decoded full-size PNG. Keep the source intact.

> “Lift the detail in the cat's fur and leave both eyes exactly as they are.”

| Source | Result | Amplified difference |
|:---:|:---:|:---:|
| ![Chelsea](examples/fixtures/chelsea.png) | ![Lifted coat](docs/media/chelsea-after.png) | ![Eyes excluded from the edit](docs/media/chelsea-diff.png) |

The [included example](examples/chelsea.json) changes 79,341 pixels with zero changes outside the selection, inside the protected regions or to alpha. Review the actual image as well. The checks can enforce a supplied mask, but cannot decide which details matter.

## Install the Codex skill

Use Node.js 22.12 or newer with npm. The installer fetches locked packages with lifecycle scripts disabled. Rendering is local.

```sh
git clone https://github.com/Kashimiya/fufupho.git
cd fufupho
node tools/install.cjs
```

A new copy goes under `$CODEX_HOME/skills/fufupho`, defaulting to `~/.codex/skills/fufupho`. Existing folders are left intact. Use `--parent PATH` for a custom skills folder. Open a fresh Codex chat and attach an original image to try the skill.

```text
$fufupho Remove only the spots on the desk. Protect every page,
label and shadow. Deliver a full-size PNG and compare the result.
```

If a skill manager installed only the [skill directory](skills/fufupho), run `npm ci --ignore-scripts --no-audit --no-fund` inside the installed directory once.

## Run the examples from a checkout

The checkout and installed skill have separate dependencies. These commands need no AI model, account or API key.

```sh
npm ci --prefix skills/fufupho --ignore-scripts --no-audit --no-fund
node skills/fufupho/scripts/fufupho.cjs doctor
node skills/fufupho/scripts/fufupho.cjs batch examples/study.json --out work/first-look --layers
```

Open `work/first-look/review.html` locally. Switch frames or languages, compare before and after, zoom in and inspect changed or protected areas. Each numbered folder also has a standalone `proof.html`. Choose a fresh output directory for each run. On Windows, use `npm.cmd` if PowerShell restricts npm scripts.

## Workflow

- **Inspect and mark.** `inspect` produces source metadata, an upright preview and an offline brush/shape selector. `locate` maps measured screenshot landmarks to the source. Review text, punctuation, faces, lens edges, logos and foreground occlusion. Text protection requires explicit masks. There is no automatic OCR.
- **Edit with real operators.** Apply tone controls, monotone curves, gradient mapping, local detail, glare attenuation, surface fits, cloning, healing and constrained contour corrections. Use a protected stroke as a guide across a frame. The [scene notes](skills/fufupho/references/scenes.md) cover people, cosplay, still life, products, interiors, food, landscapes, animals and more.
- **Keep the source.** No full-image AI redraws. No image-generation client or uploads in the CLI. A difficult, approved local repair can use one small external crop with `--allow-patch`. The file is limited to 35% of the canvas and the editable area to 12%. Batch jobs cannot use it.
- **Audit.** A job produces a lossless master, binary masks, a bound recipe, machine-readable report and an offline review. `--layers` adds an OpenRaster project for editors such as PhotoCraft, GIMP and Krita. `verify` can check another PNG against the same scope. Use `distill` to extract colour steps from accepted edits without sharing coordinates or image identifiers.

Follow [recipe syntax](skills/fufupho/references/recipes.md), [local repair](skills/fufupho/references/local.md) and [colour handling](skills/fufupho/references/runtime.md).

## Limits

Single-frame 8/16-bit integer RGB or RGBA JPEG, PNG and flattened TIFF, up to 64 million pixels and 256 MiB of compressed input. The reference raster is decoded and EXIF-oriented. ICC profiles and alpha are retained. The output omits EXIF, GPS, device notes and embedded thumbnails. Develop RAW separately. Detected gain-map JPEGs require explicit `--sdr` for SDR delivery. This release does not write new HDR gain maps.

Proof pages contain previews and layer files include the source. Keep them private. The CLI is offline after setup. A cloud assistant's data policy is separate.

[Contributing](CONTRIBUTING.md) · [Sample licences](examples/README.md) · [MIT](LICENSE)
