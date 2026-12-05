import { cp, mkdir, readFile, rm, writeFile, copyFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import MarkdownIt from "markdown-it";
import anchor from "markdown-it-anchor";
import footnote from "markdown-it-footnote";
import mark from "markdown-it-mark";
import taskLists from "markdown-it-task-lists";
import texmath from "markdown-it-texmath";
import katex from "katex";
import { codeToHtml } from "shiki";
import {
  transformerNotationDiff,
  transformerNotationHighlight,
  transformerNotationWordHighlight,
} from "@shikijs/transformers";
import { chromium } from "playwright";

const require = createRequire(import.meta.url);
const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const markdownPath = join(rootDir, "test.md");
const stylesheetPath = join(rootDir, "morandi-vscode.css");
const darkStylesheetPath = join(rootDir, "morandi-dark-vscode.css");
const outputDir = join(rootDir, "preview-output");
const assetsDir = join(outputDir, "assets");
const screenshotsDir = join(outputDir, "screenshots");

function escapeHtml(value) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function extractFrontmatter(source) {
  const match = source.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);

  if (!match) {
    return { frontmatter: "", markdown: source, title: "Markdown Preview" };
  }

  const titleMatch = match[1].match(/^title:\s*(.+)$/m);
  const title = titleMatch?.[1]?.trim().replace(/^["']|["']$/g, "") || "Markdown Preview";

  const rows = match[1]
    .split(/\r?\n/)
    .map((line) => line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/))
    .filter(Boolean)
    .map((entry) => {
      const key = escapeHtml(entry[1]);
      const rawValue = entry[2].trim().replace(/^["']|["']$/g, "");
      return "<tr><th>" + key + "</th><td>" + escapeHtml(rawValue) + "</td></tr>";
    })
    .join("");

  return {
    // Match VS Code's current native frontmatter DOM: table.frontmatter > tbody > tr > th + td.
    frontmatter: rows
      ? '<table class="frontmatter" title="Frontmatter"><tbody>' + rows + "</tbody></table>\n"
      : "",
    markdown: source.slice(match[0].length),
    title,
  };
}

const SHIKI_THEMES = {
  light: "min-light",
  dark: "night-owl",
};

function parseFenceInfo(info) {
  const trimmed = (info || "").trim();
  const language = trimmed.split(/\s+/)[0]?.toLowerCase() || "text";
  const fileMatch = trimmed.match(/(?:^|\s)file=(?:"([^"]+)"|'([^']+)'|([^\s]+))/);
  const filename = fileMatch?.[1] || fileMatch?.[2] || fileMatch?.[3] || "";
  const safeLanguage = /^[a-z0-9_+.-]+$/i.test(language) ? language : "text";
  return { language: safeLanguage, filename };
}

function createShikiTransformers() {
  return [
    transformerNotationHighlight(),
    transformerNotationDiff({ matchAlgorithm: "v3" }),
    transformerNotationWordHighlight(),
    {
      name: "strip-visible-shiki-notation-comments",
      enforce: "post",
      postprocess(html) {
        // Some grammars (notably CSS block comments) retain the annotation
        // comment after the notation transformer has already applied its class.
        // Remove only supported Shiki control markers, preserving normal comments.
        return html.replace(
          /(?:\/\*\s*\[!code\s+(?:highlight(?::\d+)?|\+\+|--|word:[^\]]+)\]\s*\*\/|\/\/\s*\[!code\s+(?:highlight(?::\d+)?|\+\+|--|word:[^\]]+)\])/g,
          "",
        );
      },
    },
  ];
}

async function renderCodeFence(token) {
  const { language, filename } = parseFenceInfo(token.info);

  if (language === "mermaid") {
    const source = escapeHtml(token.content.replace(/\n+$/, "").trimStart());
    return '<pre style="all: unset;"><div class="mermaid">' + source + "</div></pre>\n";
  }

  let highlighted;
  try {
    highlighted = await codeToHtml(token.content, {
      lang: language,
      themes: SHIKI_THEMES,
      defaultColor: false,
      transformers: createShikiTransformers(),
    });
  } catch (error) {
    console.warn("Shiki language '" + language + "' is unavailable; rendering as plain text.", error.message);
    highlighted = await codeToHtml(token.content, {
      lang: "text",
      themes: SHIKI_THEMES,
      defaultColor: false,
      transformers: createShikiTransformers(),
    });
  }

  if (!filename) return highlighted + "\n";

  return [
    '<figure class="code-frame" data-language="' + escapeHtml(language) + '">',
    '  <figcaption class="code-frame-header">',
    '    <span class="code-frame-filename">' + escapeHtml(filename) + "</span>",
    '    <span class="code-frame-language">' + escapeHtml(language) + "</span>",
    "  </figcaption>",
    highlighted,
    "</figure>",
    "",
  ].join("\n");
}

async function renderFencedCodeBlocks(tokens) {
  let converted = 0;
  for (const token of tokens) {
    if (token.type !== "fence") continue;

    token.type = "html_block";
    token.tag = "";
    token.nesting = 0;
    token.content = await renderCodeFence(token);
    token.info = "";
    token.markup = "";
    token.children = null;
    token.block = true;
    converted += 1;
  }
  return { converted };
}

function getHeadingText(inlineToken) {
  return (inlineToken.children || [])
    .map((child) => {
      if (child.type === "softbreak" || child.type === "hardbreak") return " ";
      if (child.type === "image") return child.content || "";
      return child.content || "";
    })
    .join("")
    .replace(/\s+/g, " ")
    .trim();
}

function renderTocNodes(nodes) {
  return nodes.map((node) => {
    const children = node.children.length
      ? "<ul>" + renderTocNodes(node.children) + "</ul>"
      : "";
    // markdown-it-anchor stores percent-encoded Unicode directly in the DOM id.
    // Encode it once more for href so URL fragment decoding resolves to that exact id.
    return '<li class="mg-toc-level-' + node.level + '"><a href="#' +
      encodeURIComponent(node.id) + '">' + escapeHtml(node.text) + "</a>" + children + "</li>";
  }).join("");
}

function renderTableOfContents(tokens) {
  const headings = [];

  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (token.type !== "heading_open") continue;

    const inlineToken = tokens[index + 1];
    const text = getHeadingText(inlineToken);
    const id = token.attrGet("id");
    const level = Number((token.tag || "h1").slice(1));

    if (!id || !text || !Number.isInteger(level) || level < 1 || level > 6) continue;
    if (/table of contents/i.test(text)) continue;
    headings.push({ id, text, level, children: [] });
  }

  const roots = [];
  const stack = [];
  for (const heading of headings) {
    while (stack.length && stack[stack.length - 1].level >= heading.level) stack.pop();
    const parent = stack[stack.length - 1];
    if (parent) parent.children.push(heading);
    else roots.push(heading);
    stack.push(heading);
  }

  const tocHtml = '<nav class="md-toc" aria-label="Table of contents">' +
    '<ul class="md-toc-content">' + renderTocNodes(roots) + "</ul></nav>";

  let replacements = 0;
  for (let index = 1; index < tokens.length - 1; index += 1) {
    const token = tokens[index];
    if (token.type !== "inline" || token.content.trim() !== "[TOC]") continue;
    if (tokens[index - 1]?.type !== "paragraph_open" || tokens[index + 1]?.type !== "paragraph_close") continue;

    const htmlBlock = tokens[index - 1];
    htmlBlock.type = "html_block";
    htmlBlock.tag = "";
    htmlBlock.nesting = 0;
    htmlBlock.content = tocHtml;
    htmlBlock.children = null;
    htmlBlock.info = "";
    htmlBlock.markup = "";
    tokens.splice(index, 2);
    replacements += 1;
    index -= 1;
  }

  return { replacements, headingCount: headings.length };
}

const CALLOUT_TITLES = {
  NOTE: "说明",
  TIP: "提示",
  IMPORTANT: "重要",
  WARNING: "警告",
  CAUTION: "注意",
  HIGHLIGHT: "重点",
};

function transformCallouts(tokens, md, environment) {
  let converted = 0;
  let removedParagraphs = 0;

  // Walk backwards so removing a marker-only paragraph never invalidates
  // the indices of an earlier blockquote.
  for (let index = tokens.length - 1; index >= 0; index -= 1) {
    const blockquote = tokens[index];
    if (blockquote.type !== "blockquote_open") continue;

    let depth = 1;
    let paragraphOpen = -1;
    let inlineIndex = -1;
    let paragraphClose = -1;

    for (let cursor = index + 1; cursor < tokens.length; cursor += 1) {
      const token = tokens[cursor];

      if (token.type === "blockquote_open") {
        depth += 1;
        continue;
      }
      if (token.type === "blockquote_close") {
        depth -= 1;
        if (depth === 0) break;
        continue;
      }

      if (depth !== 1) continue;
      if (paragraphOpen < 0 && token.type === "paragraph_open") {
        paragraphOpen = cursor;
        continue;
      }
      if (paragraphOpen >= 0 && inlineIndex < 0 && token.type === "inline") {
        inlineIndex = cursor;
        continue;
      }
      if (inlineIndex >= 0 && token.type === "paragraph_close") {
        paragraphClose = cursor;
        break;
      }
    }

    if (inlineIndex < 0 || paragraphOpen < 0 || paragraphClose < 0) continue;

    const inline = tokens[inlineIndex];
    const raw = inline.content || "";
    const firstLineEnd = raw.indexOf("\n");
    const markerLine = firstLineEnd < 0 ? raw : raw.slice(0, firstLineEnd);
    const match = markerLine.match(/^\s*\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION|HIGHLIGHT)\](?:\s+(.*?))?\s*$/i);
    if (!match) continue;

    const type = match[1].toUpperCase();
    const title = match[2]?.trim() || CALLOUT_TITLES[type];
    const body = firstLineEnd < 0 ? "" : raw.slice(firstLineEnd + 1).replace(/^\s+/, "");

    blockquote.attrJoin("class", "mg-callout mg-callout-" + type.toLowerCase());
    blockquote.attrSet("data-callout-title", title);
    blockquote.attrSet("role", "note");

    if (body.trim()) {
      inline.content = body;
      const parsed = md.parseInline(body, environment).find((token) => token.type === "inline");
      inline.children = parsed?.children || [];
    } else {
      tokens.splice(paragraphOpen, paragraphClose - paragraphOpen + 1);
      removedParagraphs += 1;
    }

    converted += 1;
  }

  return { converted, removedMarkerParagraphs: removedParagraphs };
}

async function main() {
  const source = await readFile(markdownPath, "utf8");
  const { frontmatter, markdown, title } = extractFrontmatter(source);

  const md = new MarkdownIt({
    html: true,
    linkify: true,
    typographer: false,
    breaks: false,
  });

  md.use(anchor)
    .use(taskLists, { enabled: true, label: true })
    .use(footnote)
    .use(mark)
    .use(texmath, {
      engine: katex,
      delimiters: "dollars",
      katexOptions: {
        throwOnError: false,
        strict: "ignore",
      },
    });

  const environment = {};
  const tokens = md.parse(markdown, environment);
  const tocReport = renderTableOfContents(tokens);
  const calloutReport = transformCallouts(tokens, md, environment);
  const codeReport = await renderFencedCodeBlocks(tokens);
  const articleHtml = md.renderer.render(tokens, md.options, environment);
  console.log("Generated custom TOC: " + JSON.stringify(tocReport));
  console.log("Generated callouts: " + JSON.stringify(calloutReport));
  console.log("Generated Shiki code blocks: " + JSON.stringify(codeReport));

  await rm(outputDir, { recursive: true, force: true });
  await mkdir(assetsDir, { recursive: true });
  await mkdir(screenshotsDir, { recursive: true });

  const katexDist = dirname(require.resolve("katex"));
  const mermaidDist = dirname(require.resolve("mermaid"));

  await copyFile(stylesheetPath, join(assetsDir, "morandi-vscode.css"));
  await copyFile(darkStylesheetPath, join(assetsDir, "morandi-dark-vscode.css"));
  await copyFile(join(katexDist, "katex.min.css"), join(assetsDir, "katex.min.css"));
  await cp(join(katexDist, "fonts"), join(assetsDir, "fonts"), { recursive: true });
  await copyFile(join(mermaidDist, "mermaid.min.js"), join(assetsDir, "mermaid.min.js"));

  const html = [
    "<!doctype html>",
    '<html lang="zh-CN">',
    "<head>",
    '  <meta charset="utf-8">',
    '  <meta name="viewport" content="width=device-width, initial-scale=1">',
    '  <meta name="color-scheme" content="light">',
    "  <title>" + escapeHtml(title) + " — MorandiGarden</title>",
    '  <link rel="stylesheet" href="./assets/katex.min.css">',
    '  <link rel="stylesheet" href="./assets/morandi-vscode.css">',
    "</head>",
    '<body class="vscode-body" style="margin: 0">',
    '  <main class="markdown-body">',
    "    " + frontmatter.trim(),
    articleHtml,
    "  </main>",
    '  <script src="./assets/mermaid.min.js"></script>',
    "  <script>",
    "    (async () => {",
    "      try {",
    '        if (!window.mermaid) throw new Error("Mermaid bundle did not load.");',
    "        const darkMode = document.body.classList.contains('vscode-dark') || (document.body.classList.contains('vscode-high-contrast') && !document.body.classList.contains('vscode-high-contrast-light'));",
    "        const readCssVar = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();",
    "        const pickColor = (...names) => names.map(readCssVar).find(Boolean);",
    "        const themeVariables = { darkMode };",
    "        const setThemeColor = (key, ...names) => { const value = pickColor(...names); if (value) themeVariables[key] = value; };",
    "        setThemeColor('background', '--vscode-editor-background');",
    "        setThemeColor('textColor', '--vscode-charts-foreground', '--vscode-editor-foreground', '--vscode-foreground');",
    "        setThemeColor('lineColor', '--vscode-chart-line', '--vscode-charts-lines', '--vscode-editor-foreground', '--vscode-foreground');",
    "        setThemeColor('primaryColor', '--vscode-editorWidget-background');",
    "        setThemeColor('primaryTextColor', '--vscode-charts-foreground', '--vscode-editor-foreground', '--vscode-foreground');",
    "        setThemeColor('primaryBorderColor', '--vscode-chart-line', '--vscode-editorWidget-border', '--vscode-focusBorder');",
    "        setThemeColor('mainBkg', '--vscode-editorWidget-background');",
    "        setThemeColor('nodeBorder', '--vscode-chart-line', '--vscode-editorWidget-border', '--vscode-focusBorder');",
    "        setThemeColor('secondaryColor', '--vscode-input-background', '--vscode-editorWidget-background');",
    "        setThemeColor('secondaryTextColor', '--vscode-input-foreground', '--vscode-foreground');",
    "        setThemeColor('secondaryBorderColor', '--vscode-input-border', '--vscode-editorWidget-border');",
    "        setThemeColor('tertiaryColor', '--vscode-textBlockQuote-background', '--vscode-input-background');",
    "        setThemeColor('tertiaryTextColor', '--vscode-foreground');",
    "        setThemeColor('tertiaryBorderColor', '--vscode-textBlockQuote-border', '--vscode-editorWidget-border');",
    "        setThemeColor('clusterBkg', '--vscode-editor-background');",
    "        setThemeColor('clusterBorder', '--vscode-chart-guide', '--vscode-editorWidget-border');",
    "        setThemeColor('noteBkgColor', '--vscode-textBlockQuote-background', '--vscode-editorWidget-background');",
    "        setThemeColor('noteTextColor', '--vscode-foreground');",
    "        setThemeColor('noteBorderColor', '--vscode-textBlockQuote-border', '--vscode-editorWidget-border');",
    "        setThemeColor('errorBkgColor', '--vscode-inputValidation-errorBackground', '--vscode-editorError-background');",
    "        setThemeColor('errorTextColor', '--vscode-editorError-foreground', '--vscode-foreground');",
    "        setThemeColor('titleColor', '--vscode-charts-foreground', '--vscode-editor-foreground', '--vscode-foreground');",
    "        setThemeColor('edgeLabelBackground', '--vscode-editor-background');",
    "        const chartPalette = ['--vscode-charts-blue', '--vscode-charts-green', '--vscode-charts-orange', '--vscode-charts-red', '--vscode-charts-purple', '--vscode-charts-yellow'];",
    "        chartPalette.forEach((name, index) => { const value = pickColor(name); if (value) { themeVariables['pie' + (index + 1)] = value; themeVariables['cScale' + index] = value; } });",
    "        const fontFamily = readCssVar('--vscode-font-family'); const fontSize = readCssVar('--vscode-font-size');",
    "        if (fontFamily) themeVariables.fontFamily = fontFamily; if (fontSize) themeVariables.fontSize = fontSize;",
    "        for (const mermaidContainer of document.querySelectorAll('.markdown-body .mermaid')) {",
    "          const parent = mermaidContainer.parentElement; if (!parent || parent.classList.contains('mermaid-content')) continue;",
    "          const wrapper = document.createElement('div'); wrapper.className = 'mermaid-wrapper';",
    "          const content = document.createElement('div'); content.className = 'mermaid-content';",
    "          parent.insertBefore(wrapper, mermaidContainer); content.appendChild(mermaidContainer); wrapper.appendChild(content);",
    "        }",
    "        window.mermaid.initialize({ startOnLoad: false, securityLevel: 'loose', theme: 'base', themeVariables, flowchart: { layout: 'dagre' } });",
    '        await window.mermaid.run({ querySelector: ".markdown-body .mermaid" });',
    "        await document.fonts.ready;",
    '        document.documentElement.dataset.previewReady = "true";',
    "      } catch (error) {",
    '        console.error("Markdown preview rendering failed:", error);',
    '        document.documentElement.dataset.previewError = String(error);',
    '        document.documentElement.dataset.previewReady = "true";',
    "      }",
    "    })();",
    "  </script>",
    "</body>",
    "</html>",
    "",
  ].join("\n");

  const htmlPath = join(outputDir, "test-preview.html");
  const darkHtmlPath = join(outputDir, "test-preview-dark.html");
  const pdfPath = join(outputDir, "test-preview.pdf");
  const darkPdfPath = join(outputDir, "test-preview-dark.pdf");
  const darkHtml = html
    .replace("./assets/morandi-vscode.css", "./assets/morandi-dark-vscode.css")
    .replace('<meta name="color-scheme" content="light">', '<meta name="color-scheme" content="dark">')
    .replace('<body class="vscode-body"', '<body class="vscode-body vscode-dark"');
  await writeFile(htmlPath, html, "utf8");
  await writeFile(darkHtmlPath, darkHtml, "utf8");

  const browser = await chromium.launch({
    headless: true,
    args: ["--no-sandbox"],
  });

  try {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 1000 },
      deviceScaleFactor: 1,
    });

    page.on("pageerror", (error) => {
      console.error("Browser page error:", error);
    });

    await page.goto(pathToFileURL(htmlPath).href, {
      waitUntil: "domcontentloaded",
    });

    await page.waitForFunction(
      () => document.documentElement.dataset.previewReady === "true",
      null,
      { timeout: 90_000 },
    );

    const renderError = await page.evaluate(
      () => document.documentElement.dataset.previewError || "",
    );
    if (renderError) {
      throw new Error("Browser renderer reported an error: " + renderError);
    }

    const renderStats = await page.evaluate(() => ({
      katex: document.querySelectorAll(".katex").length,
      katexDisplay: document.querySelectorAll(".katex-display").length,
      mermaidBlocks: document.querySelectorAll(".mermaid").length,
      mermaidSvgs: document.querySelectorAll(".mermaid svg").length,
      listGuideContent: getComputedStyle(
        document.querySelector(".markdown-body ul > li"),
        "::before",
      ).content,
    }));

    if (renderStats.katex < 8 || renderStats.katexDisplay < 5) {
      throw new Error("Math rendering is incomplete: " + JSON.stringify(renderStats));
    }
    if (renderStats.mermaidBlocks !== 2 || renderStats.mermaidSvgs < 2) {
      throw new Error("Mermaid rendering is incomplete: " + JSON.stringify(renderStats));
    }
    if (renderStats.listGuideContent !== "none" && renderStats.listGuideContent !== "normal") {
      throw new Error("List guide pseudo-elements are still present: " + renderStats.listGuideContent);
    }

    console.log("Math / Mermaid / list checks passed: " + JSON.stringify(renderStats));

    const tocReport = await page.evaluate(() => {
      const nav = document.querySelector(".markdown-body nav.md-toc");
      const links = Array.from(nav?.querySelectorAll("a[href^='#']") || []);
      const missing = links
        .filter((link) => !document.getElementById(decodeURIComponent(link.getAttribute("href").slice(1))))
        .map((link) => link.getAttribute("href"));
      const headings = Array.from(document.querySelectorAll(".markdown-body h1, .markdown-body h2, .markdown-body h3, .markdown-body h4, .markdown-body h5, .markdown-body h6"))
        .map((heading) => ({ id: heading.id, text: heading.textContent.trim() }));
      return {
        count: document.querySelectorAll(".markdown-body nav.md-toc").length,
        links: links.length,
        nestedLists: nav?.querySelectorAll(".md-toc-content ul ul").length || 0,
        missingTargets: missing.length,
        missingExamples: missing.slice(0, 12),
        headingExamples: headings.slice(0, 12),
      };
    });
    if (tocReport.count !== 1 || tocReport.links < 20 || tocReport.nestedLists < 3 || tocReport.missingTargets !== 0) {
      throw new Error("Custom [TOC] rendering failed: " + JSON.stringify(tocReport));
    }
    console.log("Custom [TOC] rendering check passed: " + JSON.stringify(tocReport));

    const markdownFeatureReport = await page.evaluate(() => {
      const shikiBlocks = Array.from(document.querySelectorAll(".markdown-body pre.shiki"));
      const codeLines = Array.from(document.querySelectorAll(".markdown-body pre.shiki .line"));
      const highlightedLines = document.querySelectorAll(".markdown-body pre.shiki .line.highlighted").length;
      const addedLines = document.querySelectorAll(".markdown-body pre.shiki .line.diff.add").length;
      const removedLines = document.querySelectorAll(".markdown-body pre.shiki .line.diff.remove").length;
      const highlightedWords = document.querySelectorAll(".markdown-body pre.shiki .highlighted-word").length;
      const tokenCount = document.querySelectorAll('.markdown-body pre.shiki span[style*="--shiki-light"]').length;
      const filename = document.querySelector(".markdown-body .code-frame-filename")?.textContent.trim() || "";
      const leakedBlocks = shikiBlocks
        .filter((block) => block.textContent.includes("[!code"))
        .map((block) => ({
          language: block.getAttribute("data-language") || block.querySelector("code")?.className || "",
          markerLines: block.textContent.split("\\n").filter((line) => line.includes("[!code")),
          text: block.textContent.slice(0, 900),
        }));
      const markerLeaks = leakedBlocks.length > 0;
      const highlightMark = document.querySelectorAll(".markdown-body mark").length;
      const callouts = Array.from(document.querySelectorAll(".markdown-body blockquote.mg-callout"));
      const types = callouts.map((item) =>
        Array.from(item.classList).find((name) => name.startsWith("mg-callout-") && name !== "mg-callout"),
      );
      return {
        shikiBlocks: shikiBlocks.length,
        codeLines: codeLines.length,
        tokenCount,
        highlightedLines,
        addedLines,
        removedLines,
        highlightedWords,
        filename,
        markerLeaks,
        leakedBlocks,
        highlightMark,
        calloutCount: callouts.length,
        calloutTypes: types,
        highlightCalloutBackground: getComputedStyle(document.querySelector(".mg-callout-highlight")).backgroundColor,
      };
    });

    if (
      markdownFeatureReport.shikiBlocks < 10 ||
      markdownFeatureReport.tokenCount < 40 ||
      markdownFeatureReport.highlightedLines < 3 ||
      markdownFeatureReport.addedLines < 3 ||
      markdownFeatureReport.removedLines < 1 ||
      markdownFeatureReport.highlightedWords < 1 ||
      markdownFeatureReport.filename !== "src/styles/typography.css" ||
      markdownFeatureReport.markerLeaks ||
      markdownFeatureReport.highlightMark < 2 ||
      markdownFeatureReport.calloutCount !== 3 ||
      !markdownFeatureReport.calloutTypes.includes("mg-callout-highlight") ||
      !markdownFeatureReport.calloutTypes.includes("mg-callout-note") ||
      !markdownFeatureReport.calloutTypes.includes("mg-callout-tip") ||
      markdownFeatureReport.highlightCalloutBackground === "rgba(0, 0, 0, 0)"
    ) {
      throw new Error("Shiki annotations / callout checks failed: " + JSON.stringify(markdownFeatureReport));
    }
    console.log("Shiki annotations / callout checks passed: " + JSON.stringify(markdownFeatureReport));

    const lightMermaidPalette = await page.evaluate(() => {
      const rootStyle = getComputedStyle(document.documentElement);
      const svg = document.querySelector(".mermaid svg");
      const shapes = Array.from(svg?.querySelectorAll(".node rect, .node polygon, .node path, .node circle, .node ellipse") || []);
      return {
        canvas: rootStyle.getPropertyValue("--vscode-editor-background").trim(),
        primary: rootStyle.getPropertyValue("--vscode-editorWidget-background").trim(),
        secondary: rootStyle.getPropertyValue("--vscode-input-background").trim(),
        tertiary: rootStyle.getPropertyValue("--vscode-textBlockQuote-background").trim(),
        nodeFills: Array.from(new Set(shapes.map((shape) => getComputedStyle(shape).fill))),
        rectFills: Array.from(new Set(Array.from(document.querySelectorAll(".mermaid svg .node rect")).map((shape) => getComputedStyle(shape).fill))),
        polygonFills: Array.from(new Set(Array.from(document.querySelectorAll(".mermaid svg .node polygon")).map((shape) => getComputedStyle(shape).fill))),
        ellipseFills: Array.from(new Set(Array.from(document.querySelectorAll(".mermaid svg .node circle, .mermaid svg .node ellipse")).map((shape) => getComputedStyle(shape).fill))),
      };
    });
    if (
      lightMermaidPalette.canvas.toLowerCase() !== "#fbfdfb" ||
      lightMermaidPalette.primary.toLowerCase() !== "#eaf0eb" ||
      lightMermaidPalette.secondary.toLowerCase() !== "#f5ebd0" ||
      lightMermaidPalette.tertiary.toLowerCase() !== "#eeeaf2" ||
      !lightMermaidPalette.rectFills.includes("rgb(234, 240, 235)") ||
      !lightMermaidPalette.polygonFills.includes("rgb(245, 235, 208)") ||
      !lightMermaidPalette.ellipseFills.includes("rgb(238, 234, 242)")
    ) {
      throw new Error("Light Mermaid Morandi palette was not applied: " + JSON.stringify(lightMermaidPalette));
    }
    console.log("Light Mermaid palette check passed: " + JSON.stringify(lightMermaidPalette));

    const mermaidTypography = await page.evaluate(() => {
      const rootStyle = getComputedStyle(document.documentElement);
      const label = document.querySelector(".markdown-body .mermaid svg foreignObject .nodeLabel, .markdown-body .mermaid svg foreignObject .label");
      const foreignObject = label?.closest("foreignObject");
      const paragraph = label?.querySelector("p") || (label?.tagName === "P" ? label : null);
      const labelStyle = label ? getComputedStyle(label) : null;
      const paragraphStyle = paragraph ? getComputedStyle(paragraph) : null;
      const foreignObjectContainer = foreignObject?.querySelector(":scope > div");
      const containerStyle = foreignObjectContainer ? getComputedStyle(foreignObjectContainer) : null;
      const centerOffsets = Array.from(document.querySelectorAll(".markdown-body .mermaid svg g.node foreignObject .nodeLabel, .markdown-body .mermaid svg g.node foreignObject .label"))
        .map((nodeLabel) => {
          const outer = nodeLabel.closest("foreignObject");
          const range = document.createRange();
          range.selectNodeContents(nodeLabel);
          const textRect = range.getBoundingClientRect();
          const outerRect = outer?.getBoundingClientRect();
          if (!outerRect || !textRect.height) return null;
          return Math.abs((textRect.top + textRect.height / 2) - (outerRect.top + outerRect.height / 2));
        })
        .filter((value) => Number.isFinite(value));
      const foreignObjectHeights = Array.from(document.querySelectorAll(".markdown-body .mermaid svg foreignObject"))
        .map((element) => element.getBoundingClientRect().height);
      const svgHeights = Array.from(document.querySelectorAll(".markdown-body .mermaid svg"))
        .map((element) => element.getBoundingClientRect().height);
      return {
        configuredFontSize: rootStyle.getPropertyValue("--vscode-font-size").trim(),
        labelFontSize: labelStyle?.fontSize || "",
        labelLineHeight: labelStyle?.lineHeight || "",
        paragraphLineHeight: paragraphStyle?.lineHeight || "",
        paragraphMarginTop: paragraphStyle?.marginTop || "",
        paragraphMarginBottom: paragraphStyle?.marginBottom || "",
        foreignObjectOverflow: foreignObject ? getComputedStyle(foreignObject).overflow : "",
        containerDisplay: containerStyle?.display || "",
        containerAlignItems: containerStyle?.alignItems || "",
        containerJustifyContent: containerStyle?.justifyContent || "",
        labelDisplay: labelStyle?.display || "",
        labelAlignItems: labelStyle?.alignItems || "",
        labelJustifyContent: labelStyle?.justifyContent || "",
        paragraphTextAlign: paragraphStyle?.textAlign || "",
        maxVerticalCenterOffset: centerOffsets.length ? Math.max(...centerOffsets) : null,
        maxForeignObjectHeight: foreignObjectHeights.length ? Math.max(...foreignObjectHeights) : null,
        maxSvgHeight: svgHeights.length ? Math.max(...svgHeights) : null,
        labelCount: document.querySelectorAll(".markdown-body .mermaid svg foreignObject .nodeLabel, .markdown-body .mermaid svg foreignObject .label").length,
      };
    });

    if (
      mermaidTypography.configuredFontSize !== "14px" ||
      mermaidTypography.labelFontSize !== "14px" ||
      !mermaidTypography.labelLineHeight ||
      Math.abs(parseFloat(mermaidTypography.labelLineHeight) - 16.8) > 0.3 ||
      mermaidTypography.paragraphMarginTop !== "0px" ||
      mermaidTypography.paragraphMarginBottom !== "0px" ||
      mermaidTypography.foreignObjectOverflow !== "visible" ||
      mermaidTypography.containerDisplay !== "flex" ||
      mermaidTypography.containerAlignItems !== "center" ||
      mermaidTypography.containerJustifyContent !== "center" ||
      mermaidTypography.labelDisplay !== "flex" ||
      mermaidTypography.labelAlignItems !== "center" ||
      mermaidTypography.labelJustifyContent !== "center" ||
      mermaidTypography.paragraphTextAlign !== "center" ||
      mermaidTypography.maxVerticalCenterOffset === null ||
      mermaidTypography.maxVerticalCenterOffset > 4 ||
      mermaidTypography.maxForeignObjectHeight === null ||
      mermaidTypography.maxForeignObjectHeight > 120 ||
      mermaidTypography.maxSvgHeight === null ||
      mermaidTypography.maxSvgHeight > 2500 ||
      mermaidTypography.labelCount < 1
    ) {
      throw new Error("Mermaid typography / descender clipping checks failed: " + JSON.stringify(mermaidTypography));
    }
    console.log("Mermaid typography check passed: " + JSON.stringify(mermaidTypography));

    const frontmatterStyle = await page.evaluate(() => {
      const table = document.querySelector(".markdown-body table.frontmatter");
      const key = table?.querySelector("th");
      const value = table?.querySelector("td");
      if (!table || !key || !value) {
        throw new Error("Native frontmatter table was not rendered.");
      }

      const body = document.querySelector(".markdown-body");
      const bodyStyle = getComputedStyle(body);
      const contentWidth = body.clientWidth - parseFloat(bodyStyle.paddingLeft) - parseFloat(bodyStyle.paddingRight);
      return {
        tagName: table.tagName,
        background: getComputedStyle(table).backgroundColor,
        border: getComputedStyle(table).borderTopColor,
        keyColor: getComputedStyle(key).color,
        valueColor: getComputedStyle(value).color,
        tableWidth: table.getBoundingClientRect().width,
        contentWidth,
        rowCount: table.querySelectorAll("tbody > tr").length,
      };
    });

    if (
      frontmatterStyle.tagName !== "TABLE" ||
      frontmatterStyle.background !== "rgb(245, 247, 244)" ||
      frontmatterStyle.border !== "rgb(216, 222, 216)" ||
      frontmatterStyle.keyColor !== "rgb(102, 115, 106)" ||
      frontmatterStyle.valueColor !== "rgb(80, 90, 82)" ||
      Math.abs(frontmatterStyle.tableWidth - frontmatterStyle.contentWidth) > 1 ||
      frontmatterStyle.rowCount !== 3
    ) {
      throw new Error("Unexpected light frontmatter style: " + JSON.stringify(frontmatterStyle));
    }

    console.log("Light frontmatter table check passed: " + JSON.stringify(frontmatterStyle));
    await page.locator("table.frontmatter").screenshot({
      path: join(screenshotsDir, "frontmatter-light.png"),
      animations: "disabled",
    });

    // Verify Shiki supplies the browser code markup; native VS Code .hljs CSS remains separate.
    const codeBlockStyle = await page.evaluate(() => {
      const pre = document.querySelector(".markdown-body pre.shiki");
      const code = pre?.querySelector("code");
      if (!pre || !code) {
        throw new Error("No Shiki fenced code block was found in the rendered preview.");
      }

      const preStyle = getComputedStyle(pre);
      const codeStyle = getComputedStyle(code);
      return {
        preClassName: pre.className,
        preBorderTopWidth: preStyle.borderTopWidth,
        preBoxShadow: preStyle.boxShadow,
        preBackgroundColor: preStyle.backgroundColor,
        codePadding: codeStyle.padding,
        codeBorderTopWidth: codeStyle.borderTopWidth,
        codeBackgroundColor: codeStyle.backgroundColor,
        dualThemeTokens: pre.querySelectorAll('span[style*="--shiki-light"]').length,
      };
    });

    if (
      codeBlockStyle.preBorderTopWidth !== "0px" ||
      codeBlockStyle.preBoxShadow !== "none" ||
      codeBlockStyle.codePadding !== "0px" ||
      codeBlockStyle.codeBorderTopWidth !== "0px" ||
      codeBlockStyle.codeBackgroundColor !== "rgba(0, 0, 0, 0)" ||
      codeBlockStyle.preBackgroundColor !== "rgb(240, 245, 243)" ||
      codeBlockStyle.dualThemeTokens < 10
    ) {
      throw new Error("Unexpected fenced-code frame or inner style: " + JSON.stringify(codeBlockStyle));
    }

    console.log("Code-block frame check passed: " + JSON.stringify(codeBlockStyle));

    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.race([
        Promise.all(
          Array.from(document.images, (image) =>
            image.decode().catch(() => undefined),
          ),
        ),
        new Promise((resolve) => setTimeout(resolve, 10_000)),
      ]);
    });

    const imageReport = await page.evaluate(() =>
      Array.from(document.images, (image) => ({
        alt: image.alt,
        complete: image.complete,
        naturalWidth: image.naturalWidth,
        naturalHeight: image.naturalHeight,
        aspectRatio: image.naturalHeight ? image.naturalWidth / image.naturalHeight : 0,
      })),
    );
    console.log("Image report: " + JSON.stringify(imageReport));

    const wideImage = imageReport.find((image) => image.alt === "Wide Landscape");
    if (wideImage?.naturalWidth && wideImage.aspectRatio < 2.4) {
      throw new Error("The panoramic test image is not wide enough: " + JSON.stringify(wideImage));
    }

    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({
      path: join(screenshotsDir, "overview.png"),
      fullPage: false,
      animations: "disabled",
    });
    await page.screenshot({
      path: join(screenshotsDir, "full-page.png"),
      fullPage: true,
      animations: "disabled",
    });

    const screenshotSections = [
      ["03. Lists", "lists.png"],
      ["06. Code Highlighting", "code-blocks.png"],
      ["07. Mathematical Formulas", "math.png"],
      ["08. Mermaid", "mermaid.png"],
      ["09. Images", "images.png"],
      ["11. Table of Contents", "toc.png"],
    ];

    for (const [headingText, filename] of screenshotSections) {
      const heading = page.locator(".markdown-body h1").filter({ hasText: headingText }).first();
      if (!(await heading.count())) {
        throw new Error("Screenshot heading not found: " + headingText);
      }

      await heading.evaluate((element) => {
        window.scrollTo({
          top: Math.max(0, element.getBoundingClientRect().top + window.scrollY - 18),
          behavior: "instant",
        });
      });
      await page.screenshot({
        path: join(screenshotsDir, filename),
        fullPage: false,
        animations: "disabled",
      });
    }

    const calloutHeading = page.locator(".markdown-body h2").filter({ hasText: "6.11 行内重点与提示框" }).first();
    if (!(await calloutHeading.count())) throw new Error("Callout showcase heading not found.");
    await calloutHeading.evaluate((element) => {
      window.scrollTo({
        top: Math.max(0, element.getBoundingClientRect().top + window.scrollY - 18),
        behavior: "instant",
      });
    });
    await page.screenshot({
      path: join(screenshotsDir, "callouts.png"),
      fullPage: false,
      animations: "disabled",
    });

    // Simulate VS Code's current-line marker wrapper to verify its theme-aware grayscale CSS.
    await page.addStyleTag({
      content: [
        "body.showEditorSelection .selection-marker-probe { position: relative; }",
        "body.showEditorSelection .selection-marker-probe::before { content: ''; display: block; position: absolute; top: 0; left: -12px; height: 100%; }",
        ".selection-marker-probe { margin: 0.6rem 0; padding: 0.4rem 0.7rem; background: #F0F5F3; }",
      ].join("\n"),
    });

    const markerReport = await page.evaluate(() => {
      const preview = document.querySelector(".markdown-body");
      const sample = document.createElement("p");
      sample.className = "code-active-line selection-marker-probe";
      sample.textContent = "模拟 VSCode 当前行标记（浅色 / 深色主题）";
      preview.append(sample);

      document.body.classList.add("vscode-light", "showEditorSelection");
      const light = getComputedStyle(sample, "::before").borderLeftColor;

      document.body.classList.remove("vscode-light");
      document.body.classList.add("vscode-dark");
      const dark = getComputedStyle(sample, "::before").borderLeftColor;

      return { light, dark };
    });

    if (markerReport.light !== "rgba(82, 82, 82, 0.42)" || markerReport.dark !== "rgba(205, 205, 205, 0.48)") {
      throw new Error("Editor-selection marker colors are not grayscale: " + JSON.stringify(markerReport));
    }

    console.log("Editor-selection marker check passed: " + JSON.stringify(markerReport));
    await page.locator(".selection-marker-probe").first().scrollIntoViewIfNeeded();
    await page.screenshot({
      path: join(screenshotsDir, "selection-marker-dark.png"),
      fullPage: false,
      animations: "disabled",
    });

    await page.evaluate(() => {
      document.body.classList.remove("vscode-dark");
      document.body.classList.add("vscode-light");
    });
    await page.screenshot({
      path: join(screenshotsDir, "selection-marker-light.png"),
      fullPage: false,
      animations: "disabled",
    });

    await page.evaluate(() => {
      document.querySelectorAll(".selection-marker-probe").forEach((element) => element.remove());
      document.body.classList.remove("vscode-light", "vscode-dark", "showEditorSelection");
    });

    await page.pdf({
      path: pdfPath,
      format: "A4",
      printBackground: true,
      preferCSSPageSize: true,
      displayHeaderFooter: false,
    });

    const darkPage = await browser.newPage({
      viewport: { width: 1440, height: 1000 },
      deviceScaleFactor: 1,
    });
    darkPage.on("pageerror", (error) => {
      console.error("Dark preview page error:", error);
    });

    await darkPage.goto(pathToFileURL(darkHtmlPath).href, {
      waitUntil: "domcontentloaded",
    });
    await darkPage.waitForFunction(
      () => document.documentElement.dataset.previewReady === "true",
      null,
      { timeout: 90_000 },
    );

    const darkRenderError = await darkPage.evaluate(
      () => document.documentElement.dataset.previewError || "",
    );
    if (darkRenderError) {
      throw new Error("Dark browser renderer reported an error: " + darkRenderError);
    }

    const darkStyle = await darkPage.evaluate(() => {
      const body = document.body;
      const frontmatter = document.querySelector("table.frontmatter");
      const frontmatterKey = frontmatter?.querySelector("th");
      const frontmatterValue = frontmatter?.querySelector("td");
      const codeBlock = document.querySelector(".markdown-body pre.shiki");

      return {
        bodyBackground: getComputedStyle(body).backgroundColor,
        bodyText: getComputedStyle(body).color,
        mermaidCanvas: getComputedStyle(document.documentElement).getPropertyValue("--vscode-editor-background").trim(),
        mermaidPrimary: getComputedStyle(document.documentElement).getPropertyValue("--vscode-editorWidget-background").trim(),
        mermaidSecondary: getComputedStyle(document.documentElement).getPropertyValue("--vscode-input-background").trim(),
        mermaidTertiary: getComputedStyle(document.documentElement).getPropertyValue("--vscode-textBlockQuote-background").trim(),
        mermaidFontSize: getComputedStyle(document.documentElement).getPropertyValue("--vscode-font-size").trim(),
        mermaidLabelFontSize: (() => { const el = document.querySelector(".mermaid svg foreignObject .nodeLabel, .mermaid svg foreignObject .label"); return el ? getComputedStyle(el).fontSize : ""; })(),
        mermaidLabelLineHeight: (() => { const el = document.querySelector(".mermaid svg foreignObject .nodeLabel, .mermaid svg foreignObject .label"); return el ? getComputedStyle(el).lineHeight : ""; })(),
        mermaidLabelParagraphMargin: (() => { const el = document.querySelector(".mermaid svg foreignObject .nodeLabel p, .mermaid svg foreignObject .label p"); return el ? getComputedStyle(el).marginTop : ""; })(),
        mermaidForeignObjectOverflow: (() => { const label = document.querySelector(".mermaid svg foreignObject .nodeLabel, .mermaid svg foreignObject .label"); const el = label?.closest("foreignObject"); return el ? getComputedStyle(el).overflow : ""; })(),
        mermaidContainerDisplay: (() => { const label = document.querySelector(".mermaid svg foreignObject .nodeLabel, .mermaid svg foreignObject .label"); const parent = label?.closest("foreignObject")?.querySelector(":scope > div"); return parent ? getComputedStyle(parent).display : ""; })(),
        mermaidContainerAlignItems: (() => { const label = document.querySelector(".mermaid svg foreignObject .nodeLabel, .mermaid svg foreignObject .label"); const parent = label?.closest("foreignObject")?.querySelector(":scope > div"); return parent ? getComputedStyle(parent).alignItems : ""; })(),
        mermaidContainerJustifyContent: (() => { const label = document.querySelector(".mermaid svg foreignObject .nodeLabel, .mermaid svg foreignObject .label"); const parent = label?.closest("foreignObject")?.querySelector(":scope > div"); return parent ? getComputedStyle(parent).justifyContent : ""; })(),
        mermaidLabelDisplay: (() => { const el = document.querySelector(".mermaid svg foreignObject .nodeLabel, .mermaid svg foreignObject .label"); return el ? getComputedStyle(el).display : ""; })(),
        mermaidLabelAlignItems: (() => { const el = document.querySelector(".mermaid svg foreignObject .nodeLabel, .mermaid svg foreignObject .label"); return el ? getComputedStyle(el).alignItems : ""; })(),
        mermaidLabelJustifyContent: (() => { const el = document.querySelector(".mermaid svg foreignObject .nodeLabel, .mermaid svg foreignObject .label"); return el ? getComputedStyle(el).justifyContent : ""; })(),
        mermaidParagraphTextAlign: (() => { const el = document.querySelector(".mermaid svg foreignObject .nodeLabel p, .mermaid svg foreignObject .label p"); return el ? getComputedStyle(el).textAlign : ""; })(),
        mermaidVerticalCenterOffset: (() => {
          const offsets = Array.from(document.querySelectorAll(".mermaid svg g.node foreignObject .nodeLabel, .mermaid svg g.node foreignObject .label"))
            .map((nodeLabel) => { const outer = nodeLabel.closest("foreignObject"); const range = document.createRange(); range.selectNodeContents(nodeLabel); const textRect = range.getBoundingClientRect(); const outerRect = outer?.getBoundingClientRect(); return outerRect && textRect.height ? Math.abs((textRect.top + textRect.height / 2) - (outerRect.top + outerRect.height / 2)) : null; })
            .filter((value) => Number.isFinite(value));
          return offsets.length ? Math.max(...offsets) : null;
        })(),
        mermaidMaxForeignObjectHeight: Math.max(...Array.from(document.querySelectorAll(".mermaid svg foreignObject"), (element) => element.getBoundingClientRect().height)),
        mermaidMaxSvgHeight: Math.max(...Array.from(document.querySelectorAll(".mermaid svg"), (element) => element.getBoundingClientRect().height)),
        calloutHighlightBackground: getComputedStyle(document.querySelector(".mg-callout-highlight")).backgroundColor,
        mermaidNodeFills: Array.from(new Set(Array.from(document.querySelectorAll(".mermaid svg .node rect, .mermaid svg .node polygon, .mermaid svg .node circle, .mermaid svg .node ellipse")).map((shape) => getComputedStyle(shape).fill))),
        mermaidRectFills: Array.from(new Set(Array.from(document.querySelectorAll(".mermaid svg .node rect")).map((shape) => getComputedStyle(shape).fill))),
        mermaidPolygonFills: Array.from(new Set(Array.from(document.querySelectorAll(".mermaid svg .node polygon")).map((shape) => getComputedStyle(shape).fill))),
        mermaidEllipseFills: Array.from(new Set(Array.from(document.querySelectorAll(".mermaid svg .node circle, .mermaid svg .node ellipse")).map((shape) => getComputedStyle(shape).fill))),
        frontmatterBackground: frontmatter ? getComputedStyle(frontmatter).backgroundColor : null,
        frontmatterKey: frontmatterKey ? getComputedStyle(frontmatterKey).color : null,
        frontmatterValue: frontmatterValue ? getComputedStyle(frontmatterValue).color : null,
        codeBackground: codeBlock ? getComputedStyle(codeBlock).backgroundColor : null,
        katex: document.querySelectorAll(".katex").length,
        mermaidSvgs: document.querySelectorAll(".mermaid svg").length,
        listGuideContent: getComputedStyle(
          document.querySelector(".markdown-body ul > li"),
          "::before",
        ).content,
      };
    });

    if (
      darkStyle.bodyBackground !== "rgb(20, 20, 20)" ||
      darkStyle.bodyText !== "rgb(228, 223, 216)" ||
      darkStyle.frontmatterBackground !== "rgb(29, 29, 29)" ||
      darkStyle.frontmatterKey !== "rgb(189, 178, 167)" ||
      darkStyle.frontmatterValue !== "rgb(226, 221, 214)" ||
      darkStyle.codeBackground !== "rgb(34, 34, 34)" ||
      darkStyle.mermaidCanvas.toLowerCase() !== "#141414" ||
      darkStyle.mermaidPrimary.toLowerCase() !== "#2b2b2b" ||
      darkStyle.mermaidSecondary.toLowerCase() !== "#332f2a" ||
      darkStyle.mermaidTertiary.toLowerCase() !== "#302b33" ||
      darkStyle.mermaidFontSize !== "14px" ||
      darkStyle.mermaidLabelFontSize !== "14px" ||
      Math.abs(parseFloat(darkStyle.mermaidLabelLineHeight) - 16.8) > 0.3 ||
      darkStyle.mermaidLabelParagraphMargin !== "0px" ||
      darkStyle.mermaidForeignObjectOverflow !== "visible" ||
      darkStyle.mermaidContainerDisplay !== "flex" ||
      darkStyle.mermaidContainerAlignItems !== "center" ||
      darkStyle.mermaidContainerJustifyContent !== "center" ||
      darkStyle.mermaidLabelDisplay !== "flex" ||
      darkStyle.mermaidLabelAlignItems !== "center" ||
      darkStyle.mermaidLabelJustifyContent !== "center" ||
      darkStyle.mermaidParagraphTextAlign !== "center" ||
      darkStyle.mermaidVerticalCenterOffset === null ||
      darkStyle.mermaidVerticalCenterOffset > 4 ||
      darkStyle.mermaidMaxForeignObjectHeight > 120 ||
      darkStyle.mermaidMaxSvgHeight > 2500 ||
      darkStyle.calloutHighlightBackground !== "rgb(48, 43, 34)" ||
      !darkStyle.mermaidRectFills.includes("rgb(43, 43, 43)") ||
      !darkStyle.mermaidPolygonFills.includes("rgb(51, 47, 42)") ||
      !darkStyle.mermaidEllipseFills.includes("rgb(48, 43, 51)") ||
      darkStyle.katex < 8 ||
      darkStyle.mermaidSvgs < 2 ||
      (darkStyle.listGuideContent !== "none" && darkStyle.listGuideContent !== "normal")
    ) {
      throw new Error("Dark theme visual checks failed: " + JSON.stringify(darkStyle));
    }

    console.log("Dark theme / frontmatter / code checks passed: " + JSON.stringify(darkStyle));

    await darkPage.evaluate(async () => {
      await document.fonts.ready;
      await Promise.race([
        Promise.all(
          Array.from(document.images, (image) =>
            image.decode().catch(() => undefined),
          ),
        ),
        new Promise((resolve) => setTimeout(resolve, 10_000)),
      ]);
    });

    await darkPage.evaluate(() => window.scrollTo(0, 0));
    await darkPage.screenshot({
      path: join(screenshotsDir, "overview-dark.png"),
      fullPage: false,
      animations: "disabled",
    });
    await darkPage.screenshot({
      path: join(screenshotsDir, "full-page-dark.png"),
      fullPage: true,
      animations: "disabled",
    });
    await darkPage.locator("table.frontmatter").screenshot({
      path: join(screenshotsDir, "frontmatter-dark.png"),
      animations: "disabled",
    });

    const darkCalloutHeading = darkPage.locator(".markdown-body h2").filter({ hasText: "6.11 行内重点与提示框" }).first();
    if (!(await darkCalloutHeading.count())) throw new Error("Dark callout showcase heading not found.");
    await darkCalloutHeading.evaluate((element) => {
      window.scrollTo({
        top: Math.max(0, element.getBoundingClientRect().top + window.scrollY - 18),
        behavior: "instant",
      });
    });
    await darkPage.screenshot({
      path: join(screenshotsDir, "callouts-dark.png"),
      fullPage: false,
      animations: "disabled",
    });

    const darkScreenshotSections = [
      ["06. Code Highlighting", "code-blocks-dark.png"],
      ["07. Mathematical Formulas", "math-dark.png"],
      ["08. Mermaid", "mermaid-dark.png"],
      ["11. Table of Contents", "toc-dark.png"],
    ];

    for (const [headingText, filename] of darkScreenshotSections) {
      const heading = darkPage.locator(".markdown-body h1").filter({ hasText: headingText }).first();
      if (!(await heading.count())) {
        throw new Error("Dark screenshot heading not found: " + headingText);
      }

      await heading.evaluate((element) => {
        window.scrollTo({
          top: Math.max(0, element.getBoundingClientRect().top + window.scrollY - 18),
          behavior: "instant",
        });
      });
      await darkPage.screenshot({
        path: join(screenshotsDir, filename),
        fullPage: false,
        animations: "disabled",
      });
    }

    await darkPage.pdf({
      path: darkPdfPath,
      format: "A4",
      printBackground: true,
      preferCSSPageSize: true,
      displayHeaderFooter: false,
    });

    await darkPage.close();

    console.log("HTML preview (light): " + htmlPath);
    console.log("PDF preview (light):  " + pdfPath);
    console.log("HTML preview (dark):  " + darkHtmlPath);
    console.log("PDF preview (dark):   " + darkPdfPath);
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
