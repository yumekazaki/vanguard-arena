"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const Engine = require("./ability-engine.js");
Engine.registerAbilityDefinitions(require("./ability-definitions.js"));
const Reducer = require("./ability-server-reducer.js");
const { loadRuntimeCatalog } = require("./scripts/runtime-catalog.js");
const catalog = loadRuntimeCatalog().cards.filter(card => card.id.startsWith("official-"));
const PATTERN = "auto-rode-upon-second-player-draw-v1";
const patterns = {
  ride: PATTERN, sentinel: "cont-sentinel-keyword-v1", power: "cont-rc-own-turn-power-v1"
};
const abilities = catalog.flatMap(card => Engine.parseCardAbilitiesCached(card).filter(a => a.definition?.source?.cardTextVerification === "official-catalog-import-reviewed" && Object.values(patterns).includes(a.definition.source.patternId)));
const seats = { hostAuthUid: "auth-host", guestAuthUid: "auth-guest", hostSide: "human", guestSide: "bot" };
const cardDefinition = id => { const card = catalog.find(item => String(item.id) === String(id)); assert.ok(card, `card ${id}`); return card; };
const card = (definition, uid, playerId, extra = {}) => ({ uid, cardId: String(definition.id), cardName: definition.name, type: definition.type || "Unit", grade: Number(definition.grade || 0), ownerPlayerId: playerId, controllerPlayerId: playerId, ...(definition.clan ? { clan: definition.clan, clans: definition.clans || [definition.clan] } : {}), ...extra });

function fixture({ cardId = "official-dz-bt11-092en", side = "bot", wentSecond = true, eventType = "card.ridden", targetUid, timingWindow = "normal-ride" } = {}) {
  const oldVanguardDefinition = cardDefinition(cardId);
  const ability = Engine.parseCardAbilitiesCached(oldVanguardDefinition).find(item => item.definition?.source?.patternId === PATTERN);
  assert.ok(ability, `${cardId} is a reviewed ride-draw card`);
  const ownerId = side === "human" ? "host" : "guest", opponentSide = side === "human" ? "bot" : "human";
  const opponentId = side === "human" ? "guest" : "host";
  const oldVanguard = card(oldVanguardDefinition, `${side}-old-vanguard`, ownerId);
  const rider = card({id:"fixture-rider",name:"Rider",type:"Unit",grade:1}, `${side}-new-rider`, ownerId, { grade: 1 });
  const opponentVanguard = card({id:"fixture-rider",name:"Rider",type:"Unit",grade:1}, `${opponentSide}-vanguard`, opponentId, { grade: 3 });
  const owner = { playerId: ownerId, vanguard: rider, rear: [null, null, null, null, null], hand: [], deck: [{ uid: `${side}-draw`, cardId: "normal-card", ownerPlayerId: ownerId, controllerPlayerId: ownerId }], soul: [oldVanguard], drop: [], damage: [], bind: [], orders: [], guardCircle: [], gDeck: [], gZone: [], triggerZone: [] };
  owner.deck.unshift({ uid: `${side}-draw-spare`, cardId: "normal-card", ownerPlayerId: ownerId, controllerPlayerId: ownerId });
  const opponent = { playerId: opponentId, vanguard: opponentVanguard, rear: [null, null, null, null, null], hand: [], deck: [], soul: [], drop: [], damage: [], bind: [], orders: [], guardCircle: [], gDeck: [], gZone: [], triggerZone: [] };
  const players = side === "human" ? { human: owner, bot: opponent } : { human: opponent, bot: owner };
  const state = { matchId: "ride-draw-match", stateVersion: 3, eventSequence: 0, turn: 1, side, firstSide: wentSecond ? opponentSide : side, phase: 2, players, processedEventIds: [], processedAbilityTriggers: [], processedActionIds: [], pendingAbilities: [], pendingAttack: null };
  const event = Engine.createGameEvent(state, {
    type: eventType, actingPlayerId: ownerId, turnPlayerId: ownerId,
    sourceCardInstanceId: rider.uid, sourceOwnerPlayerId: ownerId, sourceControllerPlayerId: ownerId,
    cardInstanceId: rider.uid, subjectCardInstanceId: rider.uid, subjectOwnerPlayerId: ownerId, subjectControllerPlayerId: ownerId,
    previousLocation: "hand", currentLocation: "vanguard", targetCardInstanceIds: [targetUid || oldVanguard.uid],
    targetOwnerPlayerId: ownerId, targetControllerPlayerId: ownerId,
    targetPreviousLocation: "vanguard", targetCurrentLocation: "soul", targetLocation: "vanguard",
    phase: "ride", timingWindow,
  });
  return { state, event, ability, side, owner, opponent, oldVanguard, rider, ownerId, authUid: side === "human" ? seats.hostAuthUid : seats.guestAuthUid };
}

function discover(f) { return Reducer.discoverAutoTriggers(f.state, [f.event], Engine); }
function resolve(f, authUid = f.authUid) {
  return Reducer.applyAbilityDecision(f.state, { actorAuthUid: authUid, actionId: `ride-draw-${f.side}`, expectedStateVersion: f.state.stateVersion, payload: { type: "ability-response", accept: true, selection: { instanceUid: f.oldVanguard.uid, abilityId: f.ability.id } } }, seats, Engine);
}


test("104 exact reviewed import blocks are bound to the runtime catalog, not inferred from partial matches", () => {
  assert.equal(abilities.length, 104);
  assert.equal(new Set(abilities.map(a => a.id)).size, 104);
  for (const [family, count] of Object.entries({ride:60,sentinel:34,power:10})) {
    const group = abilities.filter(a => a.definition.source.patternId === patterns[family]);
    assert.equal(group.length, count, family);
    for (const ability of group) {
      const card = cardDefinition(ability.cardId);
      assert.ok(card.text.includes(ability.printedText), ability.id);
      const trusted = Engine.getReviewedAbilityDefinitionsForCard(card.id).find(a => a.id === ability.id);
      assert.deepEqual(trusted, ability.definition, ability.id);
      assert.equal(trusted.source.officialReference, card.officialUrl, ability.id);
      assert.equal(Engine.isManuallyActivatable(ability), false, ability.id);
      const altered = Engine.parseCardAbilities({...card, text:card.text.replace(ability.printedText, ability.printedText+" Altered.")});
      assert.equal(altered.find(a => a.id === ability.id)?.definition, null, ability.id);
    }
  }
});

test("every imported starter queues exclusively on the owning seat, draws exactly once and rejects the other seat", () => {
  for (const ability of abilities.filter(a => a.definition.source.patternId === PATTERN)) {
    assert.equal(Reducer.supportsServerAbilityEffects(ability), true, ability.id);
    assert.equal(ability.canDecline, false, ability.id);
    for (const side of ["human","bot"]) {
      const f = fixture({cardId:ability.cardId,side});
      assert.equal(discover(f).queued.length,1,ability.id+"/"+side);
      assert.equal(f.state.pendingAbility.side, side);
      assert.equal(f.state.pendingAbility.instance.uid, f.oldVanguard.uid);
      const otherSide = side === "human" ? "bot" : "human";
      assert.equal(Engine.projectPendingAbilitiesForSide(f.state, side).pendingAbility.instance.uid, f.oldVanguard.uid);
      const foreign = Engine.projectPendingAbilitiesForSide(f.state, otherSide);
      assert.equal(foreign.pendingAbility, null, ability.id+"/hidden foreign prompt");
      assert.deepEqual(foreign.pendingAbilities, [], ability.id+"/hidden foreign queue");
      const otherAuth = side === "human" ? seats.guestAuthUid : seats.hostAuthUid;
      const snapshot = JSON.stringify(f.state);
      assert.equal(resolve(f, otherAuth).ok,false,ability.id+"/foreign seat");
      assert.equal(JSON.stringify(f.state),snapshot,ability.id+"/foreign seat mutation");
      const result=resolve(f);
      assert.equal(result.ok,true,ability.id+"/"+side+": "+result.reason);
      assert.equal(f.owner.hand[0]?.uid,side+"-draw");
      assert.equal(f.opponent.hand.length,0);
      assert.equal(f.owner.deck.length,1);
      assert.equal(discover(f).queued.length,0,ability.id+"/duplicate event");
      assert.equal(discover(fixture({cardId:ability.cardId,side,wentSecond:false})).queued.length,0);
      assert.equal(discover(fixture({cardId:ability.cardId,side,targetUid:"wrong-instance"})).queued.length,0);
      assert.equal(discover(fixture({cardId:ability.cardId,side,timingWindow:"stride"})).queued.length,0);
    }
  }
});

test("passive imported Sentinel and continuous power do not open activation prompts", () => {
  for (const a of abilities.filter(a => a.definition.source.patternId === patterns.sentinel)) {
    assert.equal(Engine.hasAbilityKeyword(cardDefinition(a.cardId),"sentinel"),true,a.id);
    assert.equal(Engine.hasAbilityKeyword(a.cardId,"sentinel"),true,a.id);
  }
  for (const a of abilities.filter(a => a.definition.source.patternId === patterns.power)) {
    const context={sourceLocation:"rear-guard",sourceInstanceId:"source",targetInstanceId:"source",isControllerTurn:true};
    assert.equal(Engine.evaluateContinuousEffects([a],context).power,2000,a.id);
    assert.equal(Engine.evaluateContinuousEffects([a],{...context,isControllerTurn:false}).power,0,a.id);
    assert.equal(Engine.evaluateContinuousEffects([a],{...context,sourceLocation:"vanguard"}).power,0,a.id);
    assert.equal(Engine.evaluateContinuousEffects([a],{...context,targetInstanceId:"other"}).power,0,a.id);
  }
});
