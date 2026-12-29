# Recipes and commands

A recipe is UTF-8 JSON. File paths inside a recipe are relative to its directory. Referenced assets must stay below that directory. Inputs and outputs are separate arguments. A new output directory is required for each run. The CLI never writes to the input.

## One local edit

```json
{
  "version": 1,
  "source": { "width": 1200, "height": 800 },
  "text": "protected",
  "scope": "card",
  "protect": ["lettering", "rim"],
  "masks": {
    "card": [{"polygon": [[120,220],[740,230],[680,660],[90,600]]}],
    "lettering": [{"rect": [188,334,260,95]}],
    "rim": [{"stroke": [[112,300],[109,360],[105,450]], "radius": 6}]
  },
  "steps": [
    {"op":"deglare","strength":0.18,"white":"#fff4dc","feather":18},
    {"op":"tone","contrast":5,"opacity":0.7,"feather":14}
  ]
}
```

Use the actual `source` object from `inspect`, including its SHA-256 to prevent reuse on a different photo. Only omit the digest for a deliberately reusable recipe. Named masks require matching `width` and `height`. Pixels are measured **after** EXIF orientation, with (0,0) at the top left. Test at pixel centres. Explicitly set `text` to `none` after verifying no writing is present, or `protected` with at least one hard protection mask. There is no automatic text recognition. A draft with `text: "review"` cannot run.

`scope` is a single mask name or the explicit value `all` for an authorised global adjustment. `protect` is a list of mask names. Mask names start with an ASCII letter. Use letters, digits, underscores and dashes, up to 64 characters. Every mask needs a purpose. The effective region of each step is its own mask intersected with scope, minus protection and fully transparent pixels. A wide scope cannot cancel a narrow step mask.

Shapes in an array are combined in order. Add `"subtract":true` on a shape to remove that area from the current mask. For hard locks, use independent `protect` masks.

| Shape | Form |
|---|---|
| Rectangle | `{"rect":[left,top,width,height]}` with integer dimensions and exclusive right/bottom edges |
| Ellipse | `{"ellipse":[cx,cy,rx,ry]}` with radii, clipped at the canvas |
| Polygon | `{"polygon":[[x,y],[x,y],[x,y]]}` or more points, even-odd fill |
| Brush | `{"stroke":[[x,y],[x,y]],"radius":7}` with round ends, one point for a dab |
| Bitmap | `{"png":"mask.png"}`, opaque 8-bit PNG, same upright size. Pure white includes, pure black excludes |

## Steps in processing order

Every step supports `mask`, `opacity` from 0.0001 to 1 (default 1), and integer `feather` from 0 to 2048 pixels (default 0). Feathering works inward using a chamfer distance field. Keep it smaller than the feature. Opacity is applied after the operation. Work in small increments. Local repair parameters are in [local.md](local.md).

| op | Parameters |
|---|---|
| `tone` | `ev` −4…4. `shadows`, `highlights`, `contrast`, `warmth`, `tint`, `saturation`, `vibrance` are −100…100. Positive raises a range, warms, pushes magenta or increases intensity. Defaults are 0. |
| `curve` | One or more of `rgb`, `red`, `green`, `blue`. Master then channel. Each is an array of 2–256 [input,output] pairs on 0…255. Increasing integer input, nondecreasing output, first input 0 and last 255. Smooth monotone cubic interpolation. |
| `gradient` | `stops` such as `[[0,"#061629"],[116,"#63789b"],[255,"#fffef7"]]`. Strictly increasing positions from 0 through 255, at most 64 stops. `retainChroma` 0…1, default 0. Affects original hues. Use subject locks and low opacity. |
| `detail` | Edge-aware luminance detail. `amount` −1…1, negative for attenuation. `radius` 1…9 px, default 2. `range` 1…128, default 24 intensity units. Local use is fastest. |
| `deglare` | Local only. `strength` 0.001…0.6 and optional `white`, default `"#ffffff"`. Estimate a local reflective veil. Does not recover clipped print. |
| `surface` | Local flat material. `ring` 2…150 px, default 10. `grain` 0…1, default 0.55. |
| `clone`, `heal` | Local donor. `offset` [dx,dy] from target to donor, integer pixels. `heal` accepts `ring` 1…96 px, default 7. |
| `contour` | Local only. `axis` "x" or "y", `radius` in px and `anchors` as ordered triples. Optional `guide` names a protected stroke to follow through the crossing. See [local.md](local.md). |
| `patch` | Disabled by default. Scoped PNG with `file` and `at` [left,top]. See [local.md](local.md). |

## Running jobs

- `inspect INPUT [--out NEW_SCAN]` prints input metadata, oriented size, hash and encoded brightness statistics. The optional selection page exports a draft. Add operations to its empty `steps` list.
- `plan INPUT RECIPE --out NEW_PLAN` preflights parameters and writes binary masks plus geometry statistics.
- `apply INPUT RECIPE --out NEW_VERSION` supports `--layers`, `--sdr`, `--no-proof` and `--allow-patch`. Patch preflight also requires that last flag.
- `verify INPUT RECIPE MASTER.png` compares decoded pixels, shape, ICC/colour tags and alpha. Exit 0 means scope checks passed, 2 means out-of-bounds or alpha changes, 1 means invalid input or metadata mismatch. A scope check alone cannot prove the intended edit happened.
- `batch LIST.json --out NEW_RUN` runs sequentially in separate numbered directories. List only reviewed files. Example `{"version":1,"jobs":[{"input":"input.jpg","recipe":"local.json"},{"input":"second.png","recipe":"second.json"}]}`. Each path is relative to the manifest. Use `--layers`, `--sdr` or `--no-proof` as needed. External patches are disabled. Failure of any job yields a nonzero exit. Read `batch.json` and retry failed jobs in a fresh directory.
- `distill APPROVED_RECIPE --out NEW_PRESET` prepares a review-only draft from confirmed global colour steps. See [learning.md](learning.md).

The bound recipe is saved for replay. Bitmap-based selections are baked into mask PNGs and an approved patch, if used, is saved as a metadata-stripped local PNG in the result folder. Keep these assets beside the recipe. Proofs, patches, masks, reports and layers are private working files by default.
