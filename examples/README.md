# 两张照片，两种范围 / Examples and credits

在仓库根目录执行。第一次先运行 `npm ci --prefix skills/fufupho --ignore-scripts --no-audit --no-fund`。所有示例使用独立输出目录。

## 01 · Warm light on porcelain

| 原片 / Source | 调色 / Grade |
|:---:|:---:|
| ![Coffee before](fixtures/coffee.png) | ![Coffee after](../docs/media/coffee-after.png) |

白瓷杯边缘受环境暖光影响，勺子有强高光。[咖啡配方](coffee.json)稍微降低色温、压住高光，保留木纹、杯碟的红色和咖啡油脂的暖色。

```sh
node skills/fufupho/scripts/fufupho.cjs apply examples/fixtures/coffee.png examples/coffee.json --out work/cafe
node skills/fufupho/scripts/fufupho.cjs verify examples/fixtures/coffee.png examples/coffee.json work/cafe/master.png
```

## 02 · Fur and protected irises

| 原片 / Source | 成片 / Result | 差异 / Difference |
|:---:|:---:|:---:|
| ![Chelsea](fixtures/chelsea.png) | ![Coat detail](../docs/media/chelsea-after.png) | ![Changed pixels](../docs/media/chelsea-diff.png) |

[猫咪配方](chelsea.json)把毛发设为修改区，用两个椭圆锁定双眼。开启 `layers.ora` 可检查修复层。黑色差异图区域包含未修改的眼睛。查看 `report.json` 的 `outsideChanged`、`protectedChanged` 和 `alphaChanged`。

```sh
node skills/fufupho/scripts/fufupho.cjs inspect examples/fixtures/chelsea.png --out work/cat-guide
node skills/fufupho/scripts/fufupho.cjs plan examples/fixtures/chelsea.png examples/chelsea.json --out work/cat-mask
node skills/fufupho/scripts/fufupho.cjs apply examples/fixtures/chelsea.png examples/chelsea.json --out work/cat --layers
```

To review both examples in one run use `batch examples/study.json --out work/study`. Job numbers refer to manifest order. The first example adjusts a colour cast on white porcelain. The second lifts fur while locking both eyes.

## 调色草稿 / Looks for review

[银蓝高反差](silver-blue.draft.json)和[暖暮色](dusk.draft.json)只包含可移植的数学调色参数。它们的 `text` 初值为 `review`。先检查原片文字和重要颜色，设置对应的保护区，再将副本改成可执行配方。需要精确保留的虹膜和商标应进入保护区。

The two looks are intentionally incomplete drafts. Review the new subject and add any necessary locks before changing the text review field. Never reuse someone else's geometry as a preset.

## Sources and rights

The two source photographs are CC0, separate from the MIT-licensed project code. Both files are identical to the published scikit-image fixtures. The repository includes no private photographs or real client recipes.

| Photo | Credit and terms | Upstream |
|---|---|---|
| Coffee | Rachel Michetti, courtesy of Pikolo Espresso Bar. [CC0](https://creativecommons.org/publicdomain/zero/1.0/) | [Licence note](https://scikit-image.org/docs/stable/api/skimage.data.html#skimage.data.coffee) · [File](https://github.com/scikit-image/scikit-image/blob/main/src/_skimage2/data/coffee.png) |
| Chelsea | Stefan van der Walt. [CC0](https://creativecommons.org/publicdomain/zero/1.0/) | [Licence note](https://scikit-image.org/docs/stable/api/skimage.data.html#skimage.data.chelsea) · [File](https://github.com/scikit-image/scikit-image/blob/main/src/_skimage2/data/chelsea.png) |

The images in `docs/media` are outputs or local UI captures of these examples. The phở-and-aperture logo was created for fufupho with OpenAI's image generation tool. No generative model edited these example photographs.
