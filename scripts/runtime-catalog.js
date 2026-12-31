"use strict";

const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { createHash } = require("node:crypto");

const BASE = "assets/cards/catalog-data.js";
const SUPPLEMENT = "assets/cards/official-catalog-data.js";
const USER = "assets/cards/cards.js";
const SOURCES = new Set([BASE, SUPPLEMENT, USER]);

// Follow the browser's deferred catalog-script order, stripping only its
// cache-busting query string. A missing source is an audit failure, not an
// invitation to silently report the old catalog as complete.
function catalogScriptPaths(html) {
  const scripts = [...html.matchAll(/<script\b[^>]*\bsrc\s*=\s*["']([^"']+)["'][^>]*>/gi)]
    .map(match => match[1].split(/[?#]/, 1)[0].replace(/^\.\//, ""))
    .filter(source => SOURCES.has(source));
  for (const source of SOURCES) {
    if (scripts.filter(item => item === source).length !== 1) {
      throw new Error("Runtime catalog requires exactly one script: " + source);
    }
  }
  if (scripts.indexOf(BASE) > scripts.indexOf(SUPPLEMENT)) {
    throw new Error("Runtime catalog supplement must load after the base catalog.");
  }
  return scripts;
}

function requireCardArray(value, label) {
  if (!Array.isArray(value)) throw new Error(label + " did not expose a card array.");
  const ids = new Set();
  for (const card of value) {
    if (typeof card?.id !== "string" || !card.id.trim()) throw new Error(label + " contains a missing card ID.");
    if (ids.has(card.id)) throw new Error(label + " contains a duplicate card ID: " + card.id);
    ids.add(card.id);
  }
  return ids;
}

function loadRuntimeCatalog(root = path.resolve(__dirname, "..")) {
  const sources = catalogScriptPaths(fs.readFileSync(path.join(root, "index.html"), "utf8"));
  const sandbox = vm.createContext({ window: {} });
  let baseIds;
  const sourceDigests = {};
  for (const source of sources) {
    const contents = fs.readFileSync(path.join(root, source), "utf8");
    sourceDigests[source] = createHash("sha256").update(contents).digest("hex");
    vm.runInContext(contents, sandbox, { filename: source, timeout: 15_000 });
    if (source === BASE) baseIds = requireCardArray(sandbox.window.CARD_CATALOG, BASE);
  }
  const imported = sandbox.window.CARD_CATALOG;
  const users = sandbox.window.USER_CARDS;
  const importedIds = requireCardArray(imported, "Browser CARD_CATALOG");
  const userIds = requireCardArray(users, "Browser USER_CARDS");
  for (const id of baseIds) {
    if (!importedIds.has(id)) throw new Error("Supplement removed a base catalog ID: " + id);
  }
  for (const id of userIds) {
    if (importedIds.has(id)) throw new Error("User catalog ID collides with imported ID: " + id);
  }
  // app.js concatenates imported cards with user cards. Preserve their order
  // and original fields. UI-only display defaults and synthetic tokens do not
  // belong in the collectible-card denominator.
  const cards = JSON.parse(JSON.stringify([...imported, ...users]));
  if (!baseIds.size || !imported.length) throw new Error("Runtime imported catalog is empty.");
  const supplementCards = imported.filter(card => !baseIds.has(card.id));
  const blankTextIds = cards.filter(card => typeof card.text !== "string" || !card.text.trim())
    .map(card => card.id);
  const inventory = {
    scope: "browser-collectible-catalog",
    sources,
    sourceDigests,
    catalogDigest: createHash("sha256").update(JSON.stringify(cards)).digest("hex"),
    baseCards: baseIds.size,
    supplementCards: supplementCards.length,
    userCards: users.length,
    totalCards: cards.length,
    blankTextCards: blankTextIds.length,
    blankTextIds,
    notes: [
      "Blank text needs source review; it is not proof of an abilityless card.",
      "Explicit ability-block counts do not cover all non-icon trigger/order/rule mechanics.",
      "Internal synthetic game tokens are tracked as mechanics, not collectible catalog entries.",
      "This read-only inventory does not migrate assignments or promote verification evidence."
    ]
  };
  return { cards, inventory };
}

module.exports = { catalogScriptPaths, loadRuntimeCatalog };
