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
import hljs from "highlight.js";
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

function highlightFence(tokens, index) {
  const token = tokens[index];
  const language = (token.info || "").trim().split(/\s+/)[0].toLowerCase();

  if (language === "mermaid") {
    return '<pre class="mermaid">' + escapeHtml(token.content) + "</pre>\n";
  }

  const safeLanguage = language.replace(/[^a-z0-9_-]/g, "");
  const highlighted = language && hljs.getLanguage(language)
    ? hljs.highlight(token.content, {
        language,
        ignoreIllegals: true,
      }).value
    : escapeHtml(token.content);

  const languageClass = safeLanguage ? ' class="language-' + safeLanguage + '"' : "";
  return "<pre><code" + languageClass + ">" + highlighted + "</code></pre>\n";
}

function markTableOfContents(tokens) {
  let insideTocSection = false;

  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];

    if (token.type === "heading_open") {
      const headingText = tokens[index + 1]?.content || "";
      insideTocSection = /Table of Contents/i.test(headingText);
      continue;
    }

    if (insideTocSection && token.type === "bullet_list_open") {
      token.attrJoin("class", "md-toc");
      insideTocSection = false;
    }
  }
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

  md.renderer.rules.fence = highlightFence;

  const environment = {};
  const tokens = md.parse(markdown, environment);
  markTableOfContents(tokens);
  const articleHtml = md.renderer.render(tokens, md.options, environment);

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
    "        const darkMode = document.body.classList.contains('vscode-dark');",
    "        window.mermaid.initialize({",
    "          startOnLoad: false,",
    '          securityLevel: "loose",',
    '          theme: darkMode ? "base" : "neutral",',
    "          ...(darkMode ? {",
    "            themeVariables: {",
    "              darkMode: true,",
    '              background: "#232923",',
    '              primaryColor: "#354238",',
    '              primaryTextColor: "#E1E5DD",',
    '              primaryBorderColor: "#AFC7B1",',
    '              lineColor: "#B7C7B9",',
    '              secondaryColor: "#3C3A31",',
    '              secondaryTextColor: "#E2DDCE",',
    '              secondaryBorderColor: "#C7B28E",',
    '              tertiaryColor: "#3E3848",',
    '              tertiaryTextColor: "#E2DAEB",',
    '              tertiaryBorderColor: "#BFAED0",',
    '              mainBkg: "#354238",',
    '              secondBkg: "#3C3A31",',
    '              tertiaryBkg: "#3E3848",',
    '              clusterBkg: "#2B332D",',
    '              clusterBorder: "#566B5B",',
    '              edgeLabelBackground: "#303831",',
    '              titleColor: "#D9B6A1",',
    '              fontFamily: "Arial, Noto Sans CJK SC, sans-serif",
        "              fontSize: \"14px\",",',
    "            },",
    "          } : {}),",
    "        });",
    '        await window.mermaid.run({ querySelector: ".mermaid" });',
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

    const frontmatterStyle = await page.evaluate(() => {
      const table = document.querySelector(".markdown-body table.frontmatter");
      const key = table?.querySelector("th");
      const value = table?.querySelector("td");
      if (!table || !key || !value) {
        throw new Error("Native frontmatter table was not rendered.");
      }

      return {
        tagName: table.tagName,
        background: getComputedStyle(table).backgroundColor,
        border: getComputedStyle(table).borderTopColor,
        keyColor: getComputedStyle(key).color,
        valueColor: getComputedStyle(value).color,
        rowCount: table.querySelectorAll("tbody > tr").length,
      };
    });

    if (
      frontmatterStyle.tagName !== "TABLE" ||
      frontmatterStyle.background !== "rgb(245, 247, 244)" ||
      frontmatterStyle.border !== "rgb(216, 222, 216)" ||
      frontmatterStyle.keyColor !== "rgb(102, 115, 106)" ||
      frontmatterStyle.valueColor !== "rgb(80, 90, 82)" ||
      frontmatterStyle.rowCount !== 3
    ) {
      throw new Error("Unexpected light frontmatter style: " + JSON.stringify(frontmatterStyle));
    }

    console.log("Light frontmatter table check passed: " + JSON.stringify(frontmatterStyle));
    await page.locator("table.frontmatter").screenshot({
      path: join(screenshotsDir, "frontmatter-light.png"),
      animations: "disabled",
    });

    // Test the same code-element shape used by VS Code: language-* class, no .hljs root class.
    const codeBlockStyle = await page.evaluate(() => {
      const pre = document.querySelector(".markdown-body pre:not(.mermaid)");
      const code = pre?.querySelector("code");
      if (!pre || !code) {
        throw new Error("No fenced code block was found in the rendered preview.");
      }

      const preStyle = getComputedStyle(pre);
      const codeStyle = getComputedStyle(code);
      return {
        preBorderTopWidth: preStyle.borderTopWidth,
        preBoxShadow: preStyle.boxShadow,
        codePadding: codeStyle.padding,
        codeBorderTopWidth: codeStyle.borderTopWidth,
        codeBackgroundColor: codeStyle.backgroundColor,
        codeClassName: code.className,
      };
    });

    if (
      codeBlockStyle.preBorderTopWidth !== "0px" ||
      codeBlockStyle.preBoxShadow !== "none" ||
      codeBlockStyle.codePadding !== "0px" ||
      codeBlockStyle.codeBorderTopWidth !== "0px" ||
      codeBlockStyle.codeBackgroundColor !== "rgba(0, 0, 0, 0)"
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
      const codeBlock = document.querySelector(".markdown-body pre:not(.mermaid)");

      return {
        bodyBackground: getComputedStyle(body).backgroundColor,
        bodyText: getComputedStyle(body).color,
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
      darkStyle.bodyBackground !== "rgb(35, 41, 35)" ||
      darkStyle.bodyText !== "rgb(220, 225, 217)" ||
      darkStyle.frontmatterBackground !== "rgb(43, 51, 45)" ||
      darkStyle.frontmatterKey !== "rgb(170, 183, 172)" ||
      darkStyle.frontmatterValue !== "rgb(210, 217, 208)" ||
      darkStyle.codeBackground !== "rgb(45, 56, 49)" ||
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

    const darkScreenshotSections = [
      ["06. Code Highlighting", "code-blocks-dark.png"],
      ["07. Mathematical Formulas", "math-dark.png"],
      ["08. Mermaid", "mermaid-dark.png"],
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
