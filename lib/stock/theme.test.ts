import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

const root = process.cwd();
const read = (file: string) => readFileSync(path.join(root, file), "utf8");
const list = (dir: string, ext: RegExp) =>
  (readdirSync(path.join(root, dir), { recursive: true }) as string[]).filter((file) => ext.test(file)).map((file) => path.join(dir, file));

const tokensIn = (css: string) =>
  Object.fromEntries([...css.matchAll(/--ngc-([a-z0-9-]+):\s*([^;}]+)[;}]/g)].map((match) => [match[1], match[2].trim()]));

const theme = read("styles/ngc-theme.css");
const stockCss = read("app/stock/stock.css");
const worker = read("public/stock-sw.js").replace(/base64,[A-Za-z0-9+/=]+/g, "base64,");
const tokens = tokensIn(theme);

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const value = parseInt(hex.slice(at, at + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [low, high] = [luminance(tokens[a]), luminance(tokens[b])].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
}

describe("house style tokens", () => {
  it("holds the approved colors", () => {
    const approved = {
      navy: "#182b6d",
      green: "#1e6b3a",
      ink: "#1a202c",
      slate: "#4a5568",
      "slate-light": "#718096",
      divider: "#e2e8f0",
      surface: "#f7fafc",
      "ok-text": "#166534",
      "ok-bg": "#e8f5ec",
      "warn-text": "#92400e",
      "warn-bg": "#fef5e7",
      "err-text": "#991b1b",
      "err-bg": "#fdecec",
    };
    for (const [name, value] of Object.entries(approved)) assert.equal(tokens[name], value, name);
  });

  it("meets WCAG AA for every text pairing", () => {
    const pairs: [string, string][] = [
      ["ink", "white"],
      ["ink", "surface"],
      ["ink", "err-bg"],
      ["slate", "white"],
      ["slate", "surface"],
      ["slate", "divider"],
      ["slate", "navy-tint"],
      ["slate", "err-bg"],
      ["navy", "white"],
      ["navy", "surface"],
      ["navy", "navy-tint"],
      ["navy-dark", "white"],
      ["navy-dark", "surface"],
      ["navy-dark", "navy-tint"],
      ["navy-dark", "err-bg"],
      ["white", "navy"],
      ["white", "navy-dark"],
      ["white", "green"],
      ["white", "green-dark"],
      ["navy-border", "navy"],
      ["divider", "navy"],
      ["divider", "navy-dark"],
      ["green", "white"],
      ["green", "surface"],
      ["ok-text", "ok-bg"],
      ["warn-text", "warn-bg"],
      ["warn-text", "white"],
      ["err-text", "err-bg"],
      ["err-text", "white"],
    ];
    for (const [text, background] of pairs) {
      const ratio = contrast(text, background);
      assert.ok(ratio >= 4.5, `${text} on ${background} is ${ratio.toFixed(2)}:1`);
    }
  });

  it("keeps input borders visible and never uses the light slate for text", () => {
    assert.ok(contrast("slate-light", "white") >= 3);
    const users = [...stockCss.matchAll(/([^{}]+)\{[^}]*(?<![-\w])color:\s*var\(--ngc-slate-light\)/g)].map((match) => match[1].trim());
    assert.deepEqual(users.sort(), [".stock-empty-icon", ".stock-row-chevron", ".stock-search-icon"]);
  });

  it("keeps tap targets at 44px and text at 14px or more", () => {
    for (const name of ["tap-min", "tap", "tap-lg"]) assert.ok(parseInt(tokens[name], 10) >= 44, name);
    for (const [name, value] of Object.entries(tokens)) {
      if (name.startsWith("text-")) assert.ok(parseFloat(value) * 16 >= 14, name);
    }
    for (const match of stockCss.matchAll(/font-size:\s*([^;}]+)[;}]/g)) assert.match(match[1], /^var\(--ngc-text-/);
  });

  it("loads the three fonts with swap and system fallbacks", () => {
    const fonts = read("styles/ngc-fonts.ts");
    for (const name of ["Inter", "JetBrains_Mono", "Source_Serif_4"]) assert.match(fonts, new RegExp(`= ${name}\\(`));
    assert.equal(fonts.match(/display: "swap"/g)?.length, 3);
    assert.match(tokens["font-sans"], /sans-serif$/);
    assert.match(tokens["font-mono"], /monospace$/);
    assert.match(tokens["font-serif"], /serif$/);
    assert.doesNotMatch(theme + stockCss + worker, /Arial|Calibri|Times/i);
    assert.doesNotMatch(stockCss, /--ngc-font-serif/);
  });

  it("right-aligns numbers in tables", () => {
    assert.match(stockCss, /\.stock-table \.num \{\s*text-align: right;/);
  });
});

describe("house style scope", () => {
  const screens = [...list("components/stock", /\.tsx$/), ...list("app/stock", /\.tsx$/), "app/tech/login/page.tsx", "app/tech/invite/page.tsx"];

  it("applies only inside .ngc-theme", () => {
    const selectors = [...theme.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{/g)].map((match) => match[1].trim());
    assert.deepEqual(selectors, [".ngc-theme"]);
  });

  it("takes every stock color from the tokens", () => {
    const own = stockCss.replace(/html:has\(\.stock-app\),[\s\S]*?\}/, "");
    assert.doesNotMatch(own, /#[0-9a-f]{3,8}\b|rgba?\(/i);
    assert.ok(stockCss.includes(`background: ${tokens.surface};`));
    assert.ok(stockCss.includes(`color: ${tokens.ink};`));
    for (const match of stockCss.matchAll(/var\(--ngc-([a-z0-9-]+)\)/g)) assert.ok(tokens[match[1]], `unknown token ${match[1]}`);
    for (const file of screens) {
      if (file.endsWith("layout.tsx")) continue;
      assert.doesNotMatch(read(file), /#[0-9a-f]{6}\b/i, file);
    }
  });

  it("defines every stock class the screens use", () => {
    const defined = new Set([...stockCss.matchAll(/\.(stock-[a-z0-9-]+)/g)].map((match) => match[1]));
    for (const file of screens) {
      for (const attr of read(file).matchAll(/className=(?:"([^"]*)"|\{([^}]*)\}|`)/g)) {
        for (const name of (attr[1] ?? attr[2] ?? "").match(/stock-[a-z0-9-]*[a-z0-9](?![a-z0-9-]*\$)/g) ?? []) {
          assert.ok(defined.has(name), `${file}: .${name}`);
        }
      }
    }
    for (const tone of ["ok", "warn", "err", "info"]) {
      assert.ok(defined.has(`stock-chip-${tone}`) && defined.has(`stock-notice-${tone}`));
    }
  });

  it("uses only house style classes on every screen", () => {
    for (const file of screens) {
      if (file.endsWith("layout.tsx")) continue;
      for (const attr of read(file).matchAll(/className="([^"]*)"/g)) {
        for (const name of attr[1].split(/\s+/)) assert.match(name, /^(stock-|num$|hidden$)/, `${file}: ${name}`);
      }
    }
    assert.match(read("app/tech/layout.tsx"), /ngc-theme stock-app \$\{ngcFontVariables\}/);
    assert.match(stockCss, /\.stock-ngc \{[^}]*font-family: var\(--ngc-font-mono\)/);
  });

  it("calls the app NGC Inventory", () => {
    assert.match(worker, /<p class="kicker">NGC Inventory<\/p>/);
    assert.match(worker, /NGC Inventory cannot load/);
    assert.match(read("app/stock/layout.tsx"), /title: STOCK_APP_NAME,/);
    const copy = [...screens, "lib/stock/display.ts"].map(read).concat(worker).join("\n");
    assert.doesNotMatch(copy, /(?<!-)NGC Stock|Shop stock|stock app\b|Stock cannot load|load stock/i);
  });

  it("gives the offline page the same tokens, font, and footer", () => {
    const copied = tokensIn(worker);
    assert.ok(Object.keys(copied).length >= 10);
    for (const [name, value] of Object.entries(copied)) assert.equal(value, tokens[name], name);
    assert.match(worker, /font-display:swap/);
    assert.match(worker, /Neighborhood Golf Carts · Internal/);
    assert.doesNotMatch(worker, /8cf675|14245c/i);
  });
});
