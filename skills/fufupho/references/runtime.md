# Local runtime and output policy

Use Node.js 22.12 or newer with the dependency locked in this folder. Run `node scripts/fufupho.cjs doctor` from the installed skill directory. If dependencies are missing, run `npm ci --ignore-scripts --no-audit --no-fund` there using the user's configured npm registry when installation is permitted. In PowerShell use `npm.cmd` if script policy blocks the wrapper. Do not install global tools, use an unrelated copy of the editor or silently upload data. A working copy with dependencies runs offline.

Use absolute user paths. Use a separate, uniquely named job directory. Do not put photographs or private output data into the public source checkout. Never overwrite the master, originals, earlier revisions or an existing output directory. If a run stops midway, retry into a new location. Complete jobs contain `master.png` and `report.json`.

## Inputs and colour

- Single, flattened RGB/RGBA JPEG, PNG and TIFF, 8 or 16 bits per channel, up to 64 million pixels and 256 MiB compressed. Keep adequate memory for multiple uncompressed buffers. Use serial jobs. RAW, CMYK, unsupported HDR PNG, animations and layered inputs require specialist software. Develop RAW once with agreed camera settings and use the same lossless export as the comparison base.
- The reference raster is the decoded, EXIF-oriented source. Colour is edited in its encoded RGB space. Exposure and temperature approximate sRGB transfer functions, which also apply to conventional Display P3. They are creative adjustments, not a calibrated RAW pipeline. Avoid those controls on unusual transfer curves unless tested. ICC profiles are retained without a global RGB conversion. Inspect wide-gamut images in a colour-managed viewer.
- `master.png` is lossless at source dimensions and channel depth. It preserves alpha and RGB values outside edits. EXIF, location, XMP, device notes, embedded thumbnails and other unrelated metadata are not passed through. Pixel identity means decoded channel samples, not identical file bytes. A lossy social JPEG is a derivative, never the reference master.
- Detected gain-map JPEGs require explicit `--sdr` consent for an SDR proof/master. Preserve the HDR original separately. This release does not recreate HDR gain maps, and gain-map detection depends on the decoder. If HDR delivery is required, use a verified HDR-aware pipeline. Never claim a flattened image still carries the camera's HDR rendering.
- Masks use upright coordinates. Review against a native crop, particularly when the effect is smaller than a preview pixel. `proof.html` is scaled for browsing and may hide tiny differences. `editable.png` and `protected.png` contain full-resolution coverage. New clips and high boundary changes are diagnostics, not automatic quality scores.

## Reviewing a series

For a batch, open the local `review.html` next to the numbered output directories. Keep these together when moving the gallery. Each `proof.html` can be opened separately. `--no-proof` omits both the proofs and the gallery.

## Optional layer editor

`--layers` writes a self-contained OpenRaster `layers.ora` with the base, a retouch layer and a merged lossless view. The RGB retouch layer contains changed pixels on transparent surroundings. RGBA files use mutually exclusive full layers to avoid double-compositing alpha. Toggle the retouch layer for RGB. For RGBA switch one layer off and the other on. Some editors change colour profiles or precision on import. Keep the verified PNG as master.

Use PhotoCraft, GIMP or Krita for manual inspection if available. For a hand-made selection export a full-size, opaque black/white PNG, then use the `png` shape. Verify after any external handoff. Do not grant an editor broad file access or change its configuration automatically. No external editor or MCP server is required.
