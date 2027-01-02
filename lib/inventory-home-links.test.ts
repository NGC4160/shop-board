import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { PathnameContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { createElement as h, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ManagerShell } from "../components/manager/manager-shell";
import { PartsApp } from "../components/parts/parts-app";
import { TechShell } from "../components/tech/tech-shell";
import { PasteInvite } from "../components/stock/paste-invite";
import { STOCK_INSTALL } from "./stock/app-install.ts";
import { afterSignIn, inviteFromPaste } from "./tech/invite-link.ts";

const noop = () => undefined;
const render = (element: ReactElement, path = "/tech") =>
  renderToStaticMarkup(h(AppRouterContext.Provider, { value: { push: noop, replace: noop, refresh: noop, prefetch: noop } as never }, h(PathnameContext.Provider, { value: path }, element)));

const pngSize = (url: string) => {
  const bytes = readFileSync(path.join("public", url));
  return `${bytes.readUInt32BE(16)}x${bytes.readUInt32BE(20)}`;
};

describe("links to NGC Inventory", () => {
  const link = /<a href="\/stock"[^>]*>[\s\S]*?NGC Inventory/;

  it("shows on the manager, office, and tech home screens", () => {
    assert.match(render(h(ManagerShell, { title: "Open work", area: "manager", children: null }), "/manager"), link);
    assert.match(render(h(ManagerShell, { title: "Front desk", area: "office", children: null }), "/office"), link);
    assert.match(render(h(TechShell, { title: "My jobs today", children: null }), "/tech"), link);
  });

  it("stays off inner screens", () => {
    assert.doesNotMatch(render(h(ManagerShell, { title: "Thread", area: "manager", children: null }), "/manager/threads/1"), link);
    assert.doesNotMatch(render(h(TechShell, { title: "SOPs", children: null }), "/tech/sops"), link);
  });

  it("shows on the parts board", () => {
    assert.match(render(h(PartsApp), "/parts"), /href="\/stock"[^>]*>(<svg[\s\S]*?<\/svg>)?Open NGC Inventory</);
  });
});

describe("home screen install", () => {
  it("names the app and supplies icons", () => {
    const manifest = JSON.parse(readFileSync(path.join("public", String(STOCK_INSTALL.manifest)), "utf8"));
    assert.deepEqual([manifest.name, manifest.short_name, manifest.start_url], ["NGC Inventory", "NGC Inventory", "/stock"]);
    for (const icon of manifest.icons) assert.equal(pngSize(icon.src), icon.sizes);
    assert.equal((STOCK_INSTALL.appleWebApp as { title: string }).title, "NGC Inventory");
    const apple = (STOCK_INSTALL.icons as { apple: { url: string }[] }).apple[0];
    assert.equal(pngSize(apple.url), "180x180");
    assert.match(readFileSync("app/stock/layout.tsx", "utf8"), /\.\.\.STOCK_INSTALL/);
  });

  it("signs in the installed app with a pasted invite link", () => {
    assert.equal(inviteFromPaste(" https://shop.example/tech/invite?token=ab_C-9\n"), "ab_C-9");
    assert.equal(inviteFromPaste("Here you go: https://shop.example/tech/invite?x=1&token=abc."), "abc");
    for (const bad of ["", "abc", "https://shop.example/stock?token=abc", "https://shop.example/tech/invite?token="]) assert.equal(inviteFromPaste(bad), "");
    assert.equal(afterSignIn("/stock/low"), "/stock/low");
    for (const bad of [null, "", "https://example.com", "//example.com", "/\\example.com"]) assert.equal(afterSignIn(bad), "/tech");
    assert.match(render(h(PasteInvite, { next: "/stock" })), /for="invite-link">Invite link</);
  });
});

describe("home screen icon", () => {
  it("is served only for NGC Inventory", () => {
    const manifest = JSON.parse(readFileSync("public/ngc-inventory.webmanifest", "utf8"));
    assert.deepEqual(manifest.icons.map((icon: { sizes: string; purpose: string }) => `${icon.sizes} ${icon.purpose}`), ["192x192 any", "512x512 any", "512x512 maskable"]);
    const users = (readdirSync("app", { recursive: true }) as string[]).filter((file) => /\.tsx?$/.test(file) && /STOCK_INSTALL|apple-touch-icon|apple:/.test(readFileSync(path.join("app", file), "utf8")));
    assert.deepEqual(users, [path.join("stock", "layout.tsx")]);
  });
});
