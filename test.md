---
title: MorandiGarden CSS Showcase
author: CSS Visual Regression Test
date: 2026-12-06
---

！问题：上面这个宽度拉满。

！解决：已将新版 VS Code 的 `table.frontmatter` 设置为 `width: 100%` 和 `table-layout: fixed`，让 YAML 元数据表格铺满预览内容区域。CSS 和 Actions 浏览器预览使用同一宽度规则，并在构建时检查表格宽度与正文内容宽度一致。

！问题：`Markdown All in One: Create Table of Contents` 这个列表太呆了。VSCode的md能内嵌js吗？如果不能，是不是浏览器渲染可以加入针对`[TOC]`标签的渲染，然后你模仿`Original theme: https://github.com/Kitsunee-CN/MorandiGarden`这个仓库硬生生渲染出来一个目录出来？这样css里面就放样式，js把`[TOC]`置换成html代码就行了，js与css分离。不知道是否可行。后面大不了我用浏览器渲染出PDF，不用VSCode插件了。或者VSCode插件有更牛B的目录？我不知道，你自己看着弄吧。

！解决：已在浏览器渲染脚本中实现仓库自己的 `[TOC]` 标记。脚本从 Markdown 标题 token 提取 H1–H6、使用标题锚点建立层级树，再把独立一行的 `[TOC]` 转换为 `.md-toc` HTML；所有视觉样式只写在两份 CSS 中，JS 只负责生成结构。该功能用于 Actions 生成的 HTML/PDF，不依赖 Markdown All in One 生成的呆板列表。VS Code 原生 Markdown Preview 出于安全原因禁止脚本执行，因此不会运行这段转换；在 VS Code 中 `[TOC]` 会作为普通文本显示。若要在原生预览里使用真正的 `[TOC]` 语法，可安装 Markdown Preview Enhanced（`shd101wyy.markdown-preview-enhanced`），其内置 `[TOC]` 和侧边目录；不过它使用自己的预览引擎。另一个轻量选择 Better Markdown Preview 提供 H1–H3 动态目录侧栏。

！问题：暗色主题这个墨绿色背景太草了，一股二战头盔风。背景就弄成浅色背景的明度对立色。你看浅色背景就非常接近白色（虽然我不知道是不是#FFFFFF），所以暗色背景也应该接近黑色对吧。

！解决：暗色主题页面背景已调整为接近黑色的中性 `#141414`，不再使用带明显绿色调的墨绿色。正文表面、代码块、引用块、表格和 Front Matter 一并改为中性炭灰色；原有棕、豆绿、灰紫、蓝灰和玫瑰色只保留在标题、链接及少量强调元素中。

# MorandiGarden
## Markdown Style Showcase

> **CSS Visual Regression Test**
>
> 本文档用于全面展示 MorandiGarden VSCode Markdown 样式。
>
> Typography · Color Palette · Code Highlighting · Components · Layout

---

# 01. Typography — 标题与文字排版

## 1.1 六级标题

# Heading 1 — 一级标题

## Heading 2 — 二级标题

### Heading 3 — 三级标题

#### Heading 4 — 四级标题

##### Heading 5 — 五级标题

###### Heading 6 — 六级标题

**注意观察：**

- H1：暖棕色文字与底部横线。
- H2：灰绿色文字与左侧竖线。
- H3：淡紫色文字。
- H4：灰蓝色文字。
- H5：暖灰棕色斜体。
- H6：灰色文字。

## 1.2 基础文本样式

这是一段普通正文，用于观察字体、字号、行间距、段落间距以及整体文字颜色。

**这是加粗文本（Bold）。**

*这是斜体文本（Italic）。*

~~这是删除线文本（Strikethrough）。~~

这是包含 `inline code` 的正文，用于测试行内代码的背景色、边框、圆角以及字体。

这是一个包含 <mark>高亮标记文本</mark> 的段落。

**加粗与 *斜体* 混合测试。**

这是一个非常长的英文单词测试：
SupercalifragilisticexpialidociousAndExtremelyLongUnbrokenTextForTestingOverflowBehavior。

---

# 02. Color Palette — 配色展示

## 2.1 标题颜色

| Element | Expected Color | Purpose |
|:--|:--|:--|
| H1 | `#7A5F52` | Warm Brown |
| H2 | `#506956` | Sage Green |
| H3 | `#7A6F89` | Muted Purple |
| H4 | `#6F7F88` | Blue Gray |
| H5 | `#8A7A6F` | Warm Gray |
| H6 | `#7D7A71` | Neutral Gray |
| Link | `#DE7487` | Rose Pink |
| Inline Code | `#F0F5F3` | Pale Green |
| Blockquote | `#EEF4EF` | Soft Green |

## 2.2 超链接

普通链接：

[OpenAI](https://openai.com)

[GitHub](https://github.com)

[My Markdown Style Repository](https://github.com/liuxunchenglxc/my_vscode_markdown_style)

悬停在链接上，观察颜色是否变化。

使用键盘 Tab 聚焦链接，观察 `:focus-visible` 的轮廓效果。

---

# 03. Lists — 列表系统

## 3.1 无序列表

- 一级列表项目 A
- 一级列表项目 B
- 一级列表项目 C
  - 二级列表项目 A
  - 二级列表项目 B
    - 三级列表项目 A
    - 三级列表项目 B
      - 四级列表项目 A
      - 四级列表项目 B

## 3.2 有序列表

1. 第一阶段：需求分析
2. 第二阶段：系统设计
3. 第三阶段：功能开发
   1. 前端开发
   2. 后端开发
      1. API 设计
      2. 数据库设计
4. 第四阶段：系统测试
5. 第五阶段：正式发布

## 3.3 混合嵌套列表

- Linux
  1. NixOS
     - Nix Flakes
     - Home Manager
     - Nixpkgs
  2. Arch Linux
     - Pacman
     - AUR
- Windows
  1. Windows 11
  2. Windows Server
- macOS
  1. Apple Silicon
  2. Intel

## 3.4 Task Lists — 任务列表

- [ ] 待完成任务
- [x] 已完成任务
- [ ] 正在进行的任务
- [x] 已通过 CSS 测试
  - [ ] 子任务 A
  - [x] 子任务 B

---

# 04. Blockquotes — 引用块

## 4.1 普通引用

> The details are not the details.
>
> They make the design.
>
> — Charles Eames

## 4.2 多段落引用

> 设计不仅仅是视觉表现。
>
> 它同时涉及结构、信息组织、交互方式以及阅读体验。
>
> 一个优秀的排版系统，应当让内容本身成为视觉层次的一部分。

## 4.3 嵌套引用

> 一级引用：MorandiGarden
>
> > 二级引用：Sage Green
> >
> > > 三级引用：Muted Purple
> > >
> > > 多层引用应当具有不同的左侧边框颜色和背景层次。

## 4.4 引用中的其他元素

> **重点提示**
>
> 这是引用块中的普通正文。
>
> `inline code` 也可以出现在引用块中。
>
> [引用中的链接](https://github.com)

---

# 05. Tables — 表格

## 5.1 基础表格

| Component | Description | Status |
|:--|:--|:--:|
| Typography | 字体排版 | PASS |
| Headings | 六级标题 | PASS |
| Lists | 嵌套列表 | PASS |
| Blockquotes | 引用块 | PASS |
| Tables | 表格样式 | PASS |
| Code Blocks | 代码高亮 | PASS |

## 5.2 对齐测试

| Left Aligned | Center Aligned | Right Aligned |
|:--|:--:|--:|
| Apple | Green | 100 |
| Banana | Yellow | 200 |
| Cherry | Red | 300 |
| Grape | Purple | 400 |

## 5.3 长文本与复杂内容

| Module | Technical Details | Description |
|:--|:--|:--|
| NixOS | Declarative Configuration | 基于声明式配置的 Linux 发行版 |
| Python | Dynamic Programming Language | 广泛用于数据科学与自动化 |
| TypeScript | Static Type Checking | JavaScript 的类型化超集 |
| Markdown | Lightweight Markup Language | 轻量级标记语言 |
| VSCode | Extensible Code Editor | 支持插件扩展的代码编辑器 |

## 5.4 斑马纹与悬停测试

| Row | Value | Description |
|:--|--:|:--|
| 01 | 128 | First row |
| 02 | 256 | Second row |
| 03 | 512 | Third row |
| 04 | 1024 | Fourth row |
| 05 | 2048 | Fifth row |
| 06 | 4096 | Sixth row |

将鼠标移动到表格不同的行，观察悬停背景色。

---

# 06. Code Highlighting — 代码高亮

## 6.1 Python

```python
from dataclasses import dataclass
from typing import Optional

@dataclass
class User:
    name: str
    age: int
    email: Optional[str] = None

def calculate_score(values: list[int]) -> float:
    """Calculate the average score."""
    if not values:
        return 0.0

    total = sum(values)
    return total / len(values)

users = [
    User("Alice", 25, "alice@example.com"),
    User("Bob", 30),
]

for user in users:
    score = calculate_score([90, 85, 95])
    print(f"{user.name}: {score:.2f}")
```

## 6.2 JavaScript

```javascript
const config = {
  name: "MorandiGarden",
  version: "1.0.0",
  enabled: true,
};

async function fetchData(url) {
  try {
    const response = await fetch(url);
    const data = await response.json();

    return data ?? [];
  } catch (error) {
    console.error("Request failed:", error);
    return null;
  }
}

const result = await fetchData("/api/data");
console.log(config.name, result);
```

## 6.3 TypeScript

```typescript
interface Repository {
  name: string;
  stars: number;
  language: string;
}

type Status = "success" | "pending" | "failed";

function describeRepository(repo: Repository): string {
  return `${repo.name} (${repo.language}): ${repo.stars} stars`;
}

const repository: Repository = {
  name: "my_vscode_markdown_style",
  stars: 100,
  language: "CSS",
};

const status: Status = "success";
```

## 6.4 CSS

```css
:root {
  --primary: #506956;
  --secondary: #7A6F89;
  --accent: #DE7487;
}

.markdown-body {
  max-width: 860px;
  margin: 0 auto;
  padding: 2rem;
  color: #403C3C;
  background: #FBFDFB;
}

.markdown-body a:hover {
  color: var(--accent);
  transition: color 0.2s ease;
}
```

## 6.5 Bash

```bash
#!/usr/bin/env bash

set -euo pipefail

PROJECT="MorandiGarden"
BUILD_DIR="./dist"

if [[ -d "$BUILD_DIR" ]]; then
    echo "Build directory exists."
else
    mkdir -p "$BUILD_DIR"
fi

for file in ./*.md; do
    [[ -f "$file" ]] || continue
    echo "Processing: $file"
done

echo "Build completed: $PROJECT"
```

## 6.6 JSON

```json
{
  "name": "morandi-vscode",
  "version": "1.0.0",
  "theme": {
    "background": "#FBFDFB",
    "foreground": "#403C3C",
    "accent": "#DE7487"
  },
  "features": [
    "typography",
    "syntax-highlighting",
    "tables",
    "blockquote"
  ],
  "enabled": true
}
```

## 6.7 YAML

```yaml
project:
  name: MorandiGarden
  version: 1.0.0

theme:
  background: "#FBFDFB"
  foreground: "#403C3C"
  accent: "#DE7487"

features:
  - typography
  - syntax-highlighting
  - responsive-layout

enabled: true
```

## 6.8 SQL

```sql
SELECT
    repository_name,
    stars,
    language,
    created_at
FROM repositories
WHERE stars > 100
ORDER BY stars DESC
LIMIT 20;
```

## 6.9 HTML

```html
<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <title>MorandiGarden</title>
</head>
<body>
  <main class="markdown-body">
    <h1>CSS Showcase</h1>
    <p>Hello, World!</p>
  </main>
</body>
</html>
```

## 6.10 Diff

```diff
- background: #FFFFFF;
- color: #000000;
+ background: #FBFDFB;
+ color: #403C3C;
+ border-radius: 10px;
```

## 6.11 纯文本代码

```text
MorandiGarden
├── Typography
├── Color Palette
├── Code Highlighting
├── Lists
├── Blockquotes
├── Tables
└── Responsive Layout
```

---

# 07. Mathematical Formulas — 数学公式

## 7.1 行内公式

爱因斯坦质能方程：$E = mc^2$。

欧拉公式：$e^{i\pi} + 1 = 0$。

二次方程求根公式：$x = \frac{-b \pm \sqrt{b^2-4ac}}{2a}$。

## 7.2 独立公式

勾股定理：

$$
a^2 + b^2 = c^2
$$

高斯积分：

$$
\int_{-\infty}^{+\infty} e^{-x^2} dx = \sqrt{\pi}
$$

矩阵：

$$
A =
\begin{bmatrix}
1 & 2 & 3 \\
4 & 5 & 6 \\
7 & 8 & 9
\end{bmatrix}
$$

Softmax：

$$
\operatorname{Softmax}(x_i)
=
\frac{e^{x_i}}{\sum_{j=1}^{n} e^{x_j}}
$$

## 7.3 长公式溢出测试

$$
\mathcal{L}(\theta)
=
\frac{1}{N}
\sum_{i=1}^{N}
\left[
-\sum_{c=1}^{C}
y_{i,c}\log p_{i,c}
+
\lambda \|\theta\|_2^2
\right]
$$

---

# 08. Mermaid — 流程图

！问题：这个浅色主题修一下，现在VSCode渲染的黑黢黢的。借助莫兰迪颜色，弄一个浅色的流程图，菱形一个颜色，矩形一个颜色，还有啥块来着？反正你自己看着弄。顺带把成果同步到暗色主题。但是啊，我发现VSCode渲染的颜色和你在浏览器中渲染的颜色不一样。这个暗色主题颜色和浅色主题一样也是黑黢黢的。是不是VSCode的DOM不一样？当然，浏览器渲染你给我弄好，将来我还打算用浏览器渲染弄其他的事情呢。你重新查一下VSCode的渲染DOM，应该是你写的css没有应用到VSCode上。

！解决：已重新核对 VS Code 内置 `Mermaid Markdown Features` 的源码。它将 Mermaid 代码围栏渲染为 `pre[style="all: unset"] > div.mermaid`，再由扩展包装成 `.mermaid-wrapper > .mermaid-content > .mermaid`；决定 SVG 配色的不是 `.mermaid` 背景 CSS，而是扩展从 `:root` 读取的 `--vscode-editor-background`、`--vscode-editorWidget-background`、`--vscode-input-background`、`--vscode-textBlockQuote-background` 和图表颜色等变量。现在浅色 CSS 与暗色 CSS 都显式提供这些变量：浅色使用豆绿、暖沙色、灰紫色区分节点层级；暗色使用近黑画布、炭灰矩形、暖灰棕菱形和灰紫节点。浏览器渲染脚本也逐项读取同一组 CSS 变量，按 VS Code 的 `theme: base` 与 `themeVariables` 映射生成 SVG，不再为浏览器单独写一套颜色。VS Code 中请保持 `markdown-mermaid.lightModeTheme` 和 `markdown-mermaid.darkModeTheme` 均为 `vscode`（默认值），内置扩展才会采用这组变量。

## 8.1 普通流程图

```mermaid
flowchart TD
    A["Start"] --> B["Load Configuration"]
    B --> C{"Configuration Valid?"}
    C -->|Yes| D["Build Project"]
    C -->|No| E["Report Error"]
    D --> F["Generate Output"]
    E --> G["Exit"]
    F --> H["Finish"]
```

## 8.2 系统架构图

```mermaid
flowchart LR
    A["Markdown Source"] --> B["VSCode Renderer"]
    B --> C["HTML DOM"]
    C --> D["Custom CSS"]
    D --> E["Rendered Preview"]

    style A fill:#EEF4EF,stroke:#7A5F52
    style B fill:#EAF0EB,stroke:#506956
    style C fill:#F0F5F3,stroke:#6F7F88
    style D fill:#F5EBD0,stroke:#DE7487
    style E fill:#EEF4EF,stroke:#7A6F89
```

---

# 09. Images — 图片

## 9.1 普通图片

![MorandiGarden Nature](https://images.unsplash.com/photo-1470770841072-f978cf4d019e?w=1200)

## 9.2 图片与文字

观察图片是否自动限制最大宽度、保持原始比例，以及圆角是否生效。

## 9.3 超宽图片

![Wide Landscape](https://images.unsplash.com/photo-1500530855697-b586d89ba3ee?auto=format&fit=crop&w=2400&h=900&q=85)

---

# 10. Footnotes — 脚注

Markdown 是一种轻量级标记语言[^1]。

CSS 可以控制 Markdown 渲染后的视觉表现[^2]。

脚注应当在文档末尾形成独立区域。

[^1]: Markdown 最初由 John Gruber 创建。
[^2]: 本项目通过自定义 CSS 实现 MorandiGarden 视觉风格。

---

# 11. Table of Contents — 目录

以下目录由仓库浏览器渲染器根据本文档标题自动生成，包含多级标题与锚点链接：

[TOC]

> 注意：`[TOC]` 是本仓库 HTML/PDF 构建器提供的标记。VS Code 原生预览不会执行浏览器渲染脚本。

---

# 12. Horizontal Rules — 分割线

第一种分割线：

---

第二种分割线：

***

第三种分割线：

___

---

# 13. Long Content — 长文本与排版压力测试

## 13.1 连续段落

在一个成熟的 Markdown 排版系统中，字体、行距、颜色、标题层级、段落间距以及各种块级元素之间的视觉关系都十分重要。它们共同决定了阅读体验，也决定了内容在不同屏幕尺寸下是否具有足够的可读性。

MorandiGarden 使用低饱和度的自然色彩，尝试在视觉舒适度与信息辨识度之间取得平衡。温暖的棕色、柔和的绿色、灰紫色与淡粉色构成了整体配色体系。相比高对比度的纯色设计，这种配色更强调长期阅读时的视觉舒适性。

## 13.2 中英文混排

NixOS 是一个基于 Nix 包管理器的 Linux 发行版。

Visual Studio Code 是一款功能丰富的代码编辑器，支持 Markdown Preview、语法高亮以及大量扩展。

The quick brown fox jumps over the lazy dog.

ABCDEFGHIJKLMNOPQRSTUVWXYZ

abcdefghijklmnopqrstuvwxyz

0123456789

!@#$%^&*()_+-=[]{}|;':",./<>?

## 13.3 特殊字符

中文：你好，世界！

数学：± × ÷ ≠ ≤ ≥ ∞ ∑ ∏ √ ∫

箭头：← → ↑ ↓ ↔ ⇒ ⇔

符号：© ® ™ § ¶ † ‡

Emoji：🌿 🌸 🍃 ☁️ 🌱

## 13.4 超长链接与路径

https://github.com/liuxunchenglxc/my_vscode_markdown_style/blob/main/morandi-vscode.css

`/home/user/.config/Code/User/settings.json`

`/nix/store/abcdefghijklmnopqrstuvwxyz0123456789abcdef-morandi-vscode.css`

---

# 14. Responsive Layout — 响应式布局

请调整 VSCode Markdown Preview 窗口的宽度，分别观察：

1. 宽屏：窗口宽度大于 1200px。
2. 中等屏幕：窗口宽度约为 900px。
3. 窄屏：窗口宽度小于 720px。

重点观察：

- 内容区域是否保持居中。
- 左右 Padding 是否合理。
- H1、H2、H3 是否自动缩小。
- 表格是否出现横向滚动。
- 长代码块是否保持独立滚动。
- 图片是否超出内容区域。
- 长英文单词是否造成页面横向溢出。

---

# 15. Final Visual Inspection — 最终检查

| Test Item | Expected Result |
|:--|:--:|
| H1–H6 | PASS |
| Paragraph | PASS |
| Bold / Italic | PASS |
| Strikethrough | PASS |
| Mark | PASS |
| Links | PASS |
| Inline Code | PASS |
| Code Blocks | PASS |
| Syntax Highlighting | PASS |
| Nested Lists | PASS |
| Task Lists | PASS |
| Blockquotes | PASS |
| Nested Blockquotes | PASS |
| Tables | PASS |
| Horizontal Rules | PASS |
| Images | PASS |
| VSCode 当前行标记（浅/深色） | PASS（CSS 规则） |
| Front Matter（浅/深色、全宽） | PASS（浏览器计算样式） |
| 暗色主题近黑中性背景 | PASS（浏览器计算样式） |
| 自定义 [TOC]（H1–H6、嵌套锚点） | PASS（浏览器测试） |
| Mermaid（VS Code DOM / CSS 变量映射） | PASS（浅色 / 暗色浏览器测试） |
| 列表竖向引导线 | PASS |
| 代码块绿色边框 | PASS |
| Mermaid SVG 渲染（浅/深色） | PASS（浏览器测试） |
| KaTeX（$ / $$ 分隔符） | PASS（浏览器测试） |
| 超宽图片（8:3） | PASS（加载后检查比例） |
| 浏览器整页与局部截图（浅/深色） | PASS |
| Footnotes | PASS（Actions；VSCode 需扩展） |
| TOC | PASS（Markdown All in One 扩展；非原生语法） |
| Responsive Layout | PASS |
| PDF Print | MANUAL |

---

# End of Showcase

**MorandiGarden — A calm and elegant Markdown reading experience.**

<small>Designed for Visual Studio Code Markdown Preview.</small>