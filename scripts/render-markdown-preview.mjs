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
const outputDir = join(rootDir, "preview-output");
const assetsDir = join(outputDir, "assets");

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

  return {
    frontmatter: '<pre class="frontmatter"><code>' + escapeHtml(match[1]) + "</code></pre>\n",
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
      delimiters: "brackets",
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

  const katexDist = dirname(require.resolve("katex"));
  const mermaidDist = dirname(require.resolve("mermaid"));

  await copyFile(stylesheetPath, join(assetsDir, "morandi-vscode.css"));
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
    "        window.mermaid.initialize({",
    "          startOnLoad: false,",
    '          securityLevel: "loose",',
    '          theme: "neutral",',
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
  const pdfPath = join(outputDir, "test-preview.pdf");
  await writeFile(htmlPath, html, "utf8");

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

    // Test the same code-element shape used by VS Code: language-* class, no .hljs root class.
    const codeBlockStyle = await page.evaluate(() => {
      const code = document.querySelector(".markdown-body pre:not(.mermaid) > code");
      if (!code) {
        throw new Error("No fenced code block was found in the rendered preview.");
      }

      const style = getComputedStyle(code);
      return {
        padding: style.padding,
        borderTopWidth: style.borderTopWidth,
        backgroundColor: style.backgroundColor,
        className: code.className,
      };
    });

    if (
      codeBlockStyle.padding !== "0px" ||
      codeBlockStyle.borderTopWidth !== "0px" ||
      codeBlockStyle.backgroundColor !== "rgba(0, 0, 0, 0)"
    ) {
      throw new Error("Unexpected inner style on fenced code element: " + JSON.stringify(codeBlockStyle));
    }

    console.log("Code-block CSS check passed: " + JSON.stringify(codeBlockStyle));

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

    await page.pdf({
      path: pdfPath,
      format: "A4",
      printBackground: true,
      preferCSSPageSize: true,
      displayHeaderFooter: false,
    });

    console.log("HTML preview: " + htmlPath);
    console.log("PDF preview:  " + pdfPath);
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
