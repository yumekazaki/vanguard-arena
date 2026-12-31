"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const Engine=require("./ability-engine.js");
Engine.registerAbilityDefinitions(require("./ability-definitions.js"));
const Reducer=require("./ability-server-reducer.js");
const {loadRuntimeCatalog}=require("./scripts/runtime-catalog.js");
const catalog=loadRuntimeCatalog().cards.filter(card=>card.id.startsWith("official-"));
const seats={hostAuthUid:"auth-host",guestAuthUid:"auth-guest",hostSide:"human",guestSide:"bot"};
const patterns={guard:"auto-gc-protect-then-conditional-discard-v1",soul:"auto-hand-discard-self-optional-to-soul-v1",shield:"cont-gc-opponent-grade-shield-v1"};
const families=Object.fromEntries(Object.entries(patterns).map(([key,pattern])=>[key,catalog.flatMap(card=>Engine.parseCardAbilitiesCached(card).filter(a=>a.definition?.source?.patternId===pattern&&a.definition.source.cardTextVerification==="official-catalog-import-reviewed"))]));
function definition(cardId) {
  const card = cardId === "cfa-2" || cardId === "cfa-3" ? {id:cardId,name:"Fixture unit",grade:1,type:"Unit"} : catalog.find(item => String(item.id) === String(cardId));
  assert.ok(card, `catalog card ${cardId} exists`);
  return card;
}

function instance(card, uid, playerId, overrides = {}) {
  return {
    uid, cardId: String(card.id), cardName: card.name, type: card.type || "Unit",
    grade: Number(card.grade), ownerPlayerId: playerId, controllerPlayerId: playerId,
    ...(card.clan ? { clan: card.clan } : {}), ...overrides
  };
}

function setup(cardId, ownerSide = "bot", handCount = 2) {
  const ownerPlayerId = ownerSide === "human" ? "host" : "guest";
  const attackerSide = ownerSide === "human" ? "bot" : "human";
  const attackerPlayerId = attackerSide === "human" ? "host" : "guest";
  const card = definition(cardId);
  const ability = Engine.parseCardAbilitiesCached(card).find(item => item.definition?.source?.patternId === "auto-gc-protect-then-conditional-discard-v1");
  assert.ok(ability, `${cardId} has the audited conditional-discard family`);

  const source = instance(card, `${ownerSide}-guard-source`, ownerPlayerId, { zone: "guardian", circle: "guardian" });
  const ownHand = Array.from({ length: handCount }, (_, index) => instance(definition("cfa-2"), `${ownerSide}-hand-${index}`, ownerPlayerId));
  const target = instance(definition("cfa-3"), `${ownerSide}-attacked-target`, ownerPlayerId, { circle: "rear-left" });
  const otherSideTarget = instance(definition("cfa-3"), `${attackerSide}-vanguard`, attackerPlayerId);
  const players = {
    human: { playerId: "host", vanguard: ownerSide === "human" ? instance(definition("cfa-3"), "host-vanguard", "host") : otherSideTarget,
      rear: ownerSide === "human" ? [target] : [], hand: ownerSide === "human" ? ownHand : [], soul: [], drop: [], deck: [], damage: [], bind: [], orders: [], guardCircle: ownerSide === "human" ? [source] : [], gDeck: [], gZone: [], triggerZone: [] },
    bot: { playerId: "guest", vanguard: ownerSide === "bot" ? instance(definition("cfa-3"), "guest-vanguard", "guest") : otherSideTarget,
      rear: ownerSide === "bot" ? [target] : [], hand: ownerSide === "bot" ? ownHand : [], soul: [], drop: [], deck: [], damage: [], bind: [], orders: [], guardCircle: ownerSide === "bot" ? [source] : [], gDeck: [], gZone: [], triggerZone: [] }
  };
  const state = {
    matchId: "conditional-discard-guardian-server", stateVersion: 1, turn: 2, side: attackerSide, phase: 3,
    eventSequence: 0, processedEventIds: [], processedActionIds: [], pendingAbilities: [], players,
    pendingAttack: { battleId: "battle-conditional-discard", attackerSide, attackerUid: otherSideTarget.uid,
      attackerZone: "vanguard", defenderSide: ownerSide, targetUid: target.uid, targetZone: "rear-left",
      guardCards: [], power: 18000, targetPower: 10000, critical: 1 }
  };
  const event = Engine.createGameEvent(state, {
    type: "card.placed", actingPlayerId: ownerPlayerId, turnPlayerId: attackerPlayerId,
    sourceCardInstanceId: source.uid, sourceOwnerPlayerId: ownerPlayerId, sourceControllerPlayerId: ownerPlayerId,
    cardInstanceId: source.uid, subjectCardInstanceId: source.uid, subjectOwnerPlayerId: ownerPlayerId,
    subjectControllerPlayerId: ownerPlayerId, previousLocation: "hand", currentLocation: "guardian",
    circle: "guardian", timingWindow: "guard"
  });
  const discovered = Reducer.discoverAutoTriggers(state, [event], Engine);
  assert.equal(discovered.queued.length, 1, `${ability.id} queues from this source's GC placement`);
  return { state, source, ability, ownHand, target, ownerSide, ownerPlayerId };
}

function soulFixture(cardId, side = "human", turnPlayerOverride = null) {
  const card = catalog.find(item => item.id === cardId);
  const ability = Engine.parseCardAbilitiesCached(card).find(item => item.definition?.source?.patternId === "auto-hand-discard-self-optional-to-soul-v1");
  assert.ok(ability, `${cardId} compiles the optional discard AUTO`);
  const playerId = side === "human" ? "player-host" : "player-guest";
  const opponentId = side === "human" ? "player-guest" : "player-host";
  const source = { uid: `discarded-${side}`, cardId, cardName: card.name, ownerPlayerId: playerId, controllerPlayerId: playerId, unitCard: true, grade: 1 };
  const players = {
    human: { playerId: "player-host", hand: [], drop: side === "human" ? [source] : [], soul: [], deck: [], damage: [], rear: [], bind: [], orders: [], guardCircle: [], gDeck: [], gZone: [] },
    bot: { playerId: "player-guest", hand: [], drop: side === "bot" ? [source] : [], soul: [], deck: [], damage: [], rear: [], bind: [], orders: [], guardCircle: [], gDeck: [], gZone: [] }
  };
  const state = { matchId: "discard-self-to-soul-test", stateVersion: 1, turn: 4, side, phase: 4, eventSequence: 0, processedEventIds: [], processedAbilityTriggers: [], pendingAbilities: [], pendingAbility: null, players };
  const turnPlayerId = turnPlayerOverride || playerId;
  const event = Engine.createGameEvent(state, {
    type: "card.discarded", actingPlayerId: playerId, turnPlayerId,
    cardInstanceId: source.uid, subjectCardInstanceId: source.uid, subjectOwnerPlayerId: playerId, subjectControllerPlayerId: playerId,
    previousLocation: "hand", currentLocation: "drop", phase: turnPlayerId === playerId ? "main" : "opponent-turn", timingWindow: "discard-resolution"
  });
  return { state, event, ability, source, side, playerId, opponentId };
}


function decision(f,accept=true,selection={},actorAuthUid=(f.ownerSide||f.side)==="human"?seats.hostAuthUid:seats.guestAuthUid){
 return Reducer.applyAbilityDecision(f.state,{actorAuthUid, actionId:"batch-2-"+f.source.uid,expectedStateVersion:f.state.stateVersion,payload:{type:"ability-response",accept,selection:{instanceUid:f.source.uid,abilityId:f.ability.id,costSelections:{cb:[],sb:[],discard:[],reveal:[]},...selection}}},seats,Engine);
}
function assertPrivatePrompt(f,side){
  const other=side==="human"?"bot":"human";
  assert.equal(Engine.projectPendingAbilitiesForSide(f.state,side).pendingAbility.instance.uid,f.source.uid);
  const foreign=Engine.projectPendingAbilitiesForSide(f.state,other);
  assert.equal(foreign.pendingAbility,null);
  assert.deepEqual(foreign.pendingAbilities,[]);
  const before=JSON.stringify(f.state);
  assert.equal(decision(f,true,{},side==="human"?seats.guestAuthUid:seats.hostAuthUid).ok,false);
  assert.equal(JSON.stringify(f.state),before);
}

test("44 imported abilities have exact catalog and trusted registry definitions",()=>{
  for(const [family,count] of Object.entries({guard:26,soul:9,shield:9})){
    assert.equal(families[family].length,count,family);
    for(const a of families[family]){
      const card=definition(a.cardId);
      assert.ok(card.text.includes(a.printedText),a.id);
      assert.deepEqual(Engine.getReviewedAbilityDefinitionsForCard(a.cardId).find(d=>d.id===a.id),a.definition,a.id);
      assert.equal(a.definition.source.officialReference,card.officialUrl,a.id);
      assert.equal(Engine.parseCardAbilities({...card,text:card.text.replace(a.printedText,a.printedText+" Altered.")}).find(x=>x.id===a.id)?.definition,null,a.id);
      if(family!=="shield")assert.equal(Reducer.supportsServerAbilityEffects(a),true,a.id);
    }
  }
});
test("26 conditional guardians protect and discard only for the defending seat, with atomic rejection and threshold behavior",()=>{
  for(const a of families.guard)for(const side of ["human","bot"]){
    const f=setup(a.cardId,side,2), own=f.state.players[side], other=f.state.players[side==="human"?"bot":"human"];
    assertPrivatePrompt(f,side);
    const before=JSON.stringify(f.state);
    assert.equal(decision(f,true,{effectDiscardUid:"foreign-private-card"}).ok,false,a.id);
    assert.equal(JSON.stringify(f.state),before);
    const uid=f.ownHand[0].uid;
    const result=decision(f,true,{effectDiscardUid:uid});
    assert.equal(result.ok,true,a.id+"/"+side+": "+result.reason);
    assert.equal(f.state.pendingAttack.perfectGuard,true);
    assert.deepEqual(own.drop.map(c=>c.uid),[uid]);
    assert.equal(own.hand.length,1);
    assert.equal(other.drop.length,0);
    const below=setup(a.cardId,side,1);
    assert.equal(decision(below).ok,true,a.id);
    assert.equal(below.state.pendingAttack.perfectGuard,true);
    assert.equal(below.state.players[side].hand.length,1);
  }
});
test("9 optional self-discard skills respect both seats, decline, turn and exact instance",()=>{
 for(const a of families.soul)for(const side of ["human","bot"]){
   const f=soulFixture(a.cardId,side);
   assert.equal(Reducer.discoverAutoTriggers(f.state,[f.event],Engine).queued.length,1,a.id+"/"+side);
   assertPrivatePrompt(f,side);
   assert.equal(f.ability.canDecline,true,a.id);
   const result=decision(f);
   assert.equal(result.ok,true,a.id+"/"+side+": "+result.reason);
   assert.deepEqual(f.state.players[side].soul.map(c=>c.uid),[f.source.uid]);
   assert.equal(f.state.players[side].drop.length,0);
   assert.equal(f.state.players[side==="human"?"bot":"human"].soul.length,0);
   const d=soulFixture(a.cardId,side);
   assert.equal(Reducer.discoverAutoTriggers(d.state,[d.event],Engine).queued.length,1);
   assert.equal(decision(d,false).ok,true);
   assert.equal(d.state.players[side].drop.length,1);
   const wrong=soulFixture(a.cardId,side,side==="human"?"player-guest":"player-host");
   assert.equal(Reducer.discoverAutoTriggers(wrong.state,[wrong.event],Engine).queued.length,0);
   const unrelated=soulFixture(a.cardId,side);
   const ev=Engine.createGameEvent(unrelated.state,{...unrelated.event,eventId:"wrong-"+a.id,cardInstanceId:"wrong",subjectCardInstanceId:"wrong"});
   assert.equal(Reducer.discoverAutoTriggers(unrelated.state,[ev],Engine).queued.length,0);
 }
});
test("nine continuous guardian shields apply only on GC with grade-three or greater opposing Vanguard",()=>{
 for(const a of families.shield){
   assert.equal(Engine.isManuallyActivatable(a),false,a.id);
   assert.equal(Engine.evaluateContinuousShieldEffects([a],{location:"guardian",opponentVanguardGrade:3}).shield,5000,a.id);
   assert.equal(Engine.evaluateContinuousShieldEffects([a],{location:"guardian",opponentVanguardGrade:4}).shield,5000,a.id);
   assert.equal(Engine.evaluateContinuousShieldEffects([a],{location:"guardian",opponentVanguardGrade:2}).shield,0,a.id);
   assert.equal(Engine.evaluateContinuousShieldEffects([a],{location:"rear-guard",opponentVanguardGrade:3}).shield,0,a.id);
 }
});
