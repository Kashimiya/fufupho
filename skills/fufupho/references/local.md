# Repair workbench

## Locate the edit

Use the exact base version. If annotation dimensions differ, match at least three stable landmarks across the visible image, estimate scale and crop offset, then test a fourth. Do not transfer a rectangle by simple scaling if the reference was cropped, rotated, stretched or padded. Use the inside of the user's mark as the limit. Constrain masks to actual defects. Protect a crossing strand or inscription independently. Use native pixels, not monitor pixels.

For a simple resized or cropped screenshot run `node CLI locate INPUT ANNOTATION.json --out NEW_MAP`. It takes measured coordinates only. It does not detect the mark automatically. It uses a linear scale and translation per axis, checks the residual on additional landmarks, and writes two mask PNGs, a map report and a non-runnable recipe draft. Inspect that draft on the source and supply actual text status and steps. Example for a 1200 × 800 original:

```json
{
  "version":1,
  "view":[500,300],
  "pairs":[[20,20,140,120],[425,60,950,200],[80,250,260,580]],
  "checks":[[360,240,820,560]],
  "marks":[
    {"mode":"edit","ellipse":[230,160,48,35]},
    {"mode":"protect","rect":[190,155,80,5]}
  ]
}
```

`view` is the size of the screenshot, including any surrounding UI. Coordinates in `pairs` and `checks` are [screen x, screen y, original x, original y]. Use well-spaced landmarks. Shapes take screenshot coordinates in the same formats as [recipes](recipes.md). Account for the width of a pen mark yourself. A residual above two display pixels or an axis scale discrepancy over 8% stops registration. These checks do not prove the selected landmarks are correct. Manually check polygon edges and fine features. Never render the red annotations into the photo.

## Edge and lens repair

Measure the **same** boundary on both sides of the obstruction. Compare several luminance and colour-channel crossings to distinguish a real notch from a cast shadow. A silhouette is usually a gently changing arc, not a ruler line. Preserve cheek volume. Optical displacement of makeup and the hair behind a lens can have opposite signs. Give each its own mask. Keep the solid frame, nose pads, bevel highlights and foreground fingers frozen. Correct geometry first, then substrate brightness and texture only if necessary.

```json
{"op":"contour","axis":"x","anchors":[[140,310,310],[170,316,315],[199,329,322],[230,333,331],[260,341,341]],"radius":38,"feather":3}
```

For `axis: "x"` the triple is [row, observed x, target x]. For `axis: "y"` it is [column, observed y, target y]. Positions must increase and the two end anchors must not move. Use 3–256 anchors. The engine samples the source by an inverse displacement, easing displacements between anchors and across the radius. Keep displacement below 38% of radius. Prevent pulling text or frame colours across boundaries with protection masks. A hard lock can hide a kink at its edge. Check at native size and at ordinary viewing distance. For a very thin rim, use separate short masks on each side and inspect the tangent at both exits.

When the contour crosses a slanted, thin rim, add `"guide":"rim"` to the step. The named mask must also be in `protect` and contain a single additive stroke along the stationary line. The sampler then follows the line's tangent close to it. Measure its centre and width at native resolution and extend the guide past the repair on both sides. For an x displacement, stroke x coordinates must be strictly monotone and its absolute slope at most 2. For a y displacement swap the axes. Keep the lock on the opaque core. A very wide lock or feather can reinstate the original kink. Check both endpoints and the transition just outside the frame.

## Flat surfaces and repairs

- On a table, calm wall or plain backdrop, outline one coherent blemish per step. `surface` fits an affine RGB plane to an outer rectangular ring and adds deterministic fine grain at the measured scale. Keep unlike materials, printed strokes and shadows out of the sample ring using protection. For fine wood grain or fabric use a donor patch.
- `clone` copies an aligned donor with no tone change. `heal` also matches the mean donor and target surrounds. The offset refers to the current step's input. Example `{"op":"heal","offset":[-70,20],"ring":6,"feather":4}`. Use nearby material at the same focus and light. Avoid seams, repeated distinctive marks, hard occlusion boundaries and overlapping donors.
- A cast shadow under a book, specular reflection on metal and texture of paper are physical evidence. Preserve them. For printed cards, try local `deglare` at 0.08–0.2 on the veiled area with a wide inward feather. Lock all labels and text. Reduce or omit the correction if the paper changes hue or letter edges appear.
- `detail` is a range-sensitive luma residual, not a skin replacement. Use small radii and modest amounts. Protect lashes, pores, freckles and individual hair when irrelevant.

## Rare external reconstruction

The CLI never calls an AI service. Exhaust ordinary repairs first. If reconstruction is necessary and specifically authorised, send only the smallest appropriate crop to an approved tool, respecting the user's privacy requirements. Never use a generated full frame even as a base. Keep an exact local mask, protected details and the original colour profile. Treat the return as an untrusted donor. Inspect scale, edges, lighting and grain before compositing.

One `patch` step per local job is allowed with `--allow-patch`. Example `{"op":"patch","file":"piece.png","at":[210,315],"feather":5}`. The PNG must have upright, matching pixel scale, bit depth and profile, fit inside the base, and cover the mask. Alpha attenuates the donor, never changes source alpha. A patch file can occupy up to 35% of the canvas and its allowed edit at most 12%. These ceilings are safety limits, not an editing target. Do not split a larger edit across runs to bypass them. Log and disclose the reconstructed area. Never synthesize text, identities, logos or evidence that the source cannot establish.
