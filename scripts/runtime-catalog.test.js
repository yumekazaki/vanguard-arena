"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const { catalogScriptPaths, loadRuntimeCatalog } = require("./runtime-catalog.js");

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "vanguard-runtime-catalog-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, "assets/cards"), { recursive: true });
  const write = (file, content) => fs.writeFileSync(path.join(root, file), content);
  const html = '<script src="assets/cards/cards.js" defer></script>\n' +
    '<script src="assets/cards/catalog-data.js?v=base" defer></script>\n' +
    '<script defer src="./assets/cards/official-catalog-data.js?v=new"></script>\n' +
    '<script src="assets/cards/art-index.js"></script>';
  write("index.html", html);
  write("assets/cards/cards.js", 'window.USER_CARDS = [{id:"alt-art",text:"[AUTO]: test"}];');
  write("assets/cards/catalog-data.js", 'window.CARD_CATALOG = [{id:"base",text:"original"},{id:"blank",text:""}];');
  write("assets/cards/official-catalog-data.js", `(() => {
    const ids = new Set(window.CARD_CATALOG.map(card => card.id));
    for (const card of [{id:"base",text:"do not replace"},{id:"new",text:"[ACT]: test"}]) {
      if (!ids.has(card.id)) { window.CARD_CATALOG.push(card); ids.add(card.id); }
    }
  })();`);
  return { root, write, html };
}

test("runtime loader reproduces browser composition, order, dedup and user cards", t => {
  const { root, html } = fixture(t);
  const result = loadRuntimeCatalog(root);
  const sandbox = vm.createContext({ window: {} });
  for (const source of ["assets/cards/cards.js","assets/cards/catalog-data.js","assets/cards/official-catalog-data.js"]) {
    vm.runInContext(fs.readFileSync(path.join(root, source), "utf8"), sandbox);
  }
  const actualBrowserCards = JSON.parse(JSON.stringify([...sandbox.window.CARD_CATALOG, ...sandbox.window.USER_CARDS]));
  assert.deepEqual(result.cards, actualBrowserCards);
  assert.deepEqual(result.cards.map(card => card.id), ["base","blank","new","alt-art"]);
  assert.equal(result.cards[0].text, "original");
  assert.equal(result.inventory.baseCards, 2);
  assert.equal(result.inventory.supplementCards, 1);
  assert.equal(result.inventory.userCards, 1);
  assert.equal(result.inventory.totalCards, 4);
  assert.deepEqual(result.inventory.blankTextIds, ["blank"]);
  assert.equal(result.inventory.catalogDigest, loadRuntimeCatalog(root).inventory.catalogDigest);
  assert.equal(catalogScriptPaths(html).length, 3);
});

test("missing catalog script or file must fail rather than undercount", t => {
  const { root, write, html } = fixture(t);
  fs.unlinkSync(path.join(root, "assets/cards/official-catalog-data.js"));
  assert.throws(() => loadRuntimeCatalog(root), /ENOENT/);
  write("index.html", html.replace(/<script defer src="\.\/assets\/cards\/official-catalog-data\.js\?v=new"><\/script>/, ""));
  assert.throws(() => loadRuntimeCatalog(root), /requires exactly one script/);
});

test("incorrect source order and duplicate script are rejected", t => {
  const { root, write, html } = fixture(t);
  const lines = html.split("\n");
  write("index.html", [lines[0],lines[2],lines[1],lines[3]].join("\n"));
  assert.throws(() => loadRuntimeCatalog(root), /must load after/);
  write("index.html", html + lines[2]);
  assert.throws(() => loadRuntimeCatalog(root), /exactly one script/);
});

test("duplicate runtime IDs and destructive supplemental replacements are rejected", t => {
  const { root, write } = fixture(t);
  write("assets/cards/cards.js", 'window.USER_CARDS = [{id:"base",text:"collision"}];');
  assert.throws(() => loadRuntimeCatalog(root), /collides/);
  write("assets/cards/cards.js", 'window.USER_CARDS = [];');
  write("assets/cards/official-catalog-data.js", 'window.CARD_CATALOG = [{id:"new"}];');
  assert.throws(() => loadRuntimeCatalog(root), /removed a base catalog ID/);
  write("assets/cards/official-catalog-data.js", 'window.CARD_CATALOG.push({id:"base"});');
  assert.throws(() => loadRuntimeCatalog(root), /duplicate card ID/);
});

test("inventory digest changes when catalog input changes, no cached stale denominator", t => {
  const { root, write } = fixture(t);
  const before = loadRuntimeCatalog(root).inventory;
  write("assets/cards/official-catalog-data.js", 'window.CARD_CATALOG.push({id:"new",text:"changed"});');
  const after = loadRuntimeCatalog(root).inventory;
  assert.notEqual(before.sourceDigests["assets/cards/official-catalog-data.js"], after.sourceDigests["assets/cards/official-catalog-data.js"]);
  assert.notEqual(before.catalogDigest, after.catalogDigest);
});
