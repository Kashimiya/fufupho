<p align="center">
  <img src="skills/fufupho/assets/pho.png" width="134" alt="一碗越南河粉，碗身是一枚相机光圈">
</p>
<h1 align="center">fufupho</h1>
<p align="center"><strong>原片自然修图，改动范围可核对。</strong></p>
<p align="center"><a href="README.en.md">English</a> · <a href="#安装">安装</a> · <a href="examples">样片与配方</a> · <a href="skills/fufupho/references/recipes.md">参数手册</a> · <a href="LICENSE">MIT</a></p>

fufupho 是一套可以离线运行的修图工具，也是一项 Codex Skill。用自然语言告诉 Codex 要修什么，或直接用本地命令行运行配方。每次从指定原片或版本出发，保留原文件，另存成片和可复核的修改记录。

> “把猫脸上的毛发提亮一点，眼睛的颜色和细节不要动。”

| 原片 | 局部调整 | 差异图，黑色表示未改变 |
|:---:|:---:|:---:|
| ![猫咪原片](examples/fixtures/chelsea.png) | ![调整毛发后的照片](docs/media/chelsea-after.png) | ![双眼被排除在修改区之外](docs/media/chelsea-diff.png) |

[这份可运行的配方](examples/chelsea.json)把双眼单独锁定。在随附样片上，79,341 个像素发生变化，**保护区、选区外、透明度的变化均为 0**。工具会把成片重新解码后再比较。数字能说明哪里变了，边缘是否自然还要看图。

## 安装

需要 Node.js 22.12+ 和 npm。在安装时下载锁定版本的 [Sharp](https://github.com/lovell/sharp) 与平台依赖，修图命令本身不联网。

```sh
git clone https://github.com/Kashimiya/fufupho.git
cd fufupho
node tools/install.cjs
```

安装器在 `$CODEX_HOME/skills/fufupho` 创建独立副本，未设置时使用 `~/.codex/skills/fufupho`。遇到已存在的目录会停止。需要指定技能父目录时用 `node tools/install.cjs --parent ./my-skills`。在新 Codex 对话中附上原片即可使用。

```text
$fufupho 只去掉桌面的水点。书页、文字、卡片和阴影全部保留。
给我原尺寸 PNG 和前后对比，检查修改区域之外有没有变动。
```

或让 Codex 从本仓库的 [skills/fufupho](skills/fufupho) 安装，随后在安装目录运行 `npm ci --ignore-scripts --no-audit --no-fund`。

## 先试两张公开样片

以下命令在仓库根目录运行，独立于上面的 Codex 安装。不需要账号、API 密钥或图像模型。

```sh
npm ci --prefix skills/fufupho --ignore-scripts --no-audit --no-fund
node skills/fufupho/scripts/fufupho.cjs doctor
node skills/fufupho/scripts/fufupho.cjs batch examples/study.json --out work/first-look --layers
```

打开 `work/first-look/review.html` 就能切换照片、拖动对比、查看局部差异和保护区。单张对比页 `002/proof.html` 也可以独立打开。重复运行时换一个输出目录。Windows PowerShell 如阻止 npm 的脚本包装器，可改用 `npm.cmd`。

![fufupho 离线验收页](docs/media/studio.webp)

## 怎么保护原片

1. **选定底图。** 区分原片、调色参考、圈选截图与已认可版本。`inspect` 读取方向、尺寸、位深和 ICC，生成一个本地标注页。`locate` 可从截图与原片的对应点换算选区。
2. **写清边界。** 修改区向内羽化，独立保护区优先。文字、标点、商标、虹膜、镜框和遮挡关系需要人或代理先检查并标注。工具不会凭空识别所有文字。整图调色也要绕开硬保护区。
3. **先用可控算法。** 支持曝光、曲线、渐变映射、局部细节、压反光、平面去渍、仿制、修复和轮廓校正。窄边缘可沿受保护的线条校正，适合脸颊穿过镜片的场景。**禁止整图 AI 重绘**。没有内置生图或上传功能。难以修复的小块可在明确同意后导入外部局部素材，默认关闭。
4. **复核并留版本。** 输出无损 PNG、修改及保护蒙版、绑定原图指纹的配方和报告。原尺寸检查不通过就不交付母版。`--layers` 可输出 OpenRaster 分层文件，用 PhotoCraft、GIMP 或 Krita 继续检查。

## 常用场景

| 任务 | 做法 |
|---|---|
| 人像、Cos、舞台照 | 固定眼神、瞳色、妆线和镜框，分开处理反光与轮廓。参考[局部修复](skills/fufupho/references/local.md)。 |
| 商品、书页、收藏品 | 锁定文字和印刷图案，分别选择表面瑕疵与反光。 |
| 咖啡、食物、家居 | 控制色偏、保留质感与接触阴影。见[咖啡示例](examples/coffee.json)。 |
| 旅行、风光、夜景、建筑 | 用曲线控制明暗，检查天际线、灯牌和高光。 |
| 宠物、微距和一组照片 | 只增强在焦纹理。组照可复用光色，每张单独检查构图、文字和蒙版。 |

可直接阅读[场景判断](skills/fufupho/references/scenes.md)、[操作参数](skills/fufupho/references/recipes.md)和[文件与色彩说明](skills/fufupho/references/runtime.md)。

## 边界与隐私

- 首版支持单张 RGB/RGBA JPEG、PNG 和扁平 TIFF，8/16 位整数通道，最大 6400 万像素、256 MiB 压缩文件。输出按 EXIF 方向转正。保留 ICC 与透明度，去除 EXIF、GPS、设备信息和内嵌缩略图。像素检查以解码并转正后的通道数据为准。
- RAW 需要先显影。识别出增益图 JPEG 时会阻止默认导出，只有明确选择 `--sdr` 才生成 SDR 版。首版不写回手机 HDR 增益图。请保留原片。
- 外部补片需 `--allow-patch`。单次限一块，文件最多占画幅 35%，实际可修改区域最多 12%。批处理禁用。不要用分块方式绕过整图重绘禁令。
- 对比页含图像预览，分层文件含完整底图。私密照片、选区、报告和工程请留在本机。命令行离线，使用云端助手时仍应遵循相应的数据和授权设置。

## 如何积累经验

`distill` 从认可的整图配方中提取可复用的光色参数，丢弃图片、文件指纹和局部坐标，生成需要重新检查文字的草稿。新的修图经验通过匿名案例、可复现样片和回归测试沉淀。没有后台训练、照片收集或自动提交。详见[贡献指南](CONTRIBUTING.md)。

[MIT 许可](LICENSE) · [样片版权与来源](examples/README.md) · [English](README.en.md)
