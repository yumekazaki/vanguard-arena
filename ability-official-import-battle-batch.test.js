"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const Engine=require("./ability-engine.js");
Engine.registerAbilityDefinitions(require("./ability-definitions.js"));
const Reducer=require("./ability-server-reducer.js");
const {loadRuntimeCatalog}=require("./scripts/runtime-catalog.js");
const catalog=loadRuntimeCatalog().cards.filter(c=>c.id.startsWith("official-"));
const seats={hostAuthUid:"auth-host",guestAuthUid:"auth-guest",hostSide:"human",guestSide:"bot"};
const pattern="auto-boosted-battle-close-source-to-soul-power-v1", continuous="cont-rc-gc-damage-threshold-power-shield-v1";
const abilities=catalog.flatMap(card=>Engine.parseCardAbilitiesCached(card).filter(a=>a.definition?.source?.cardTextVerification==="official-catalog-import-reviewed"&&[pattern,continuous].includes(a.definition.source.patternId)));
function fixture(cardId, side = "human", { eventBooster = true } = {}) {
  const card = catalog.find(item => item.id === cardId);
  const ability = Engine.parseCardAbilitiesCached(card).find(item => item.definition?.source?.patternId === "auto-boosted-battle-close-source-to-soul-power-v1");
  assert.ok(ability, `${cardId} has the typo-variant compiler`);
  const ownerId = side === "human" ? "player-host" : "player-guest", opponentId = side === "human" ? "player-guest" : "player-host";
  const source = { uid: "booster", cardId, cardName: card.name, clan: card.clan, ownerPlayerId: ownerId, controllerPlayerId: ownerId, unitCard: true, grade: 1, power: 8000 };
  const target = { uid: "target", cardId: "target", cardName: "Friendly Unit", clan: card.clan, ownerPlayerId: ownerId, controllerPlayerId: ownerId, unitCard: true, grade: 2, power: 10000 };
  const vanguard = { uid: "vg", cardId: "vg", cardName: "Friendly Vanguard", clan: card.clan, ownerPlayerId: ownerId, controllerPlayerId: ownerId, unitCard: true, grade: 3 };
  const opponentVanguard = { uid: "opp-vg", cardId: "opp-vg", cardName: "Opponent Vanguard", clan: "Kagero", ownerPlayerId: opponentId, controllerPlayerId: opponentId, unitCard: true, grade: 3 };
  const players = {
    human: { playerId: "player-host", vanguard: side === "human" ? vanguard : opponentVanguard, rear: side === "human" ? [target, null, source, null, null] : Array(5).fill(null), hand: [], soul: [], drop: [], deck: [], damage: [], bind: [], orders: [], guardCircle: [], gDeck: [], gZone: [], triggerZone: [] },
    bot: { playerId: "player-guest", vanguard: side === "bot" ? vanguard : opponentVanguard, rear: side === "bot" ? [target, null, source, null, null] : Array(5).fill(null), hand: [], soul: [], drop: [], deck: [], damage: [], bind: [], orders: [], guardCircle: [], gDeck: [], gZone: [], triggerZone: [] }
  };
  const state = { matchId: "boosted-close-test", stateVersion: 1, turn: 3, side, phase: 5, eventSequence: 0, processedEventIds: [], processedAbilityTriggers: [], pendingAbilities: [], players,
    pendingAttack: { battleId: "boost-battle", attackerUid: vanguard.uid, attackerSide: side, attackerPlayerId: ownerId,
      attackerZone: "vanguard", defenderSide: side === "human" ? "bot" : "human", defenderPlayerId: opponentId,
      targetUid: opponentVanguard.uid, targetZone: "vanguard", boostUid: source.uid, boostZone: "rear-left", power: 13000 } };
  const event = Engine.createGameEvent(state, {
    type: "battle.close-step", actingPlayerId: ownerId, turnPlayerId: ownerId,
    sourceCardInstanceId: vanguard.uid, sourceOwnerPlayerId: ownerId, sourceControllerPlayerId: ownerId,
    subjectCardInstanceId: vanguard.uid, subjectOwnerPlayerId: ownerId, subjectControllerPlayerId: ownerId,
    attackingUnitInstanceId: vanguard.uid, attackingCardInstanceIds: [vanguard.uid],
    boosterCardInstanceId: eventBooster ? source.uid : "another-booster", boostedCardInstanceId: vanguard.uid,
    previousLocation: "vanguard", currentLocation: "vanguard", targetCardInstanceIds: [opponentVanguard.uid], targetLocation: "vanguard",
    battleId: "boost-battle", phase: "battle", timingWindow: "close-step"
  });
  return { state, event, ability, source, target, ownerId, side };
}


function respond(f,accept=true,targetUid=f.target.uid,auth=(f.side==="human"?seats.hostAuthUid:seats.guestAuthUid)){
return Reducer.applyAbilityDecision(f.state,{actorAuthUid:auth,actionId:"battle-family-"+f.side,expectedStateVersion:f.state.stateVersion,payload:{type:"ability-response",accept,selection:{instanceUid:f.source.uid,abilityId:f.ability.id,targetUid}}},seats,Engine);
}
test("17 exact imported battle skill blocks match stable registry identities and reject altered text",()=>{
  assert.equal(abilities.length,17);
  assert.equal(abilities.filter(a=>a.definition.source.patternId===pattern).length,11);
  assert.equal(abilities.filter(a=>a.definition.source.patternId===continuous).length,6);
  for(const a of abilities){
   const card=catalog.find(c=>c.id===a.cardId);
   assert.ok(card.text.includes(a.printedText),a.id);
   assert.equal(a.definition.source.officialReference,card.officialUrl,a.id);
   assert.deepEqual(Engine.getReviewedAbilityDefinitionsForCard(a.cardId).find(d=>d.id===a.id),a.definition,a.id);
   assert.equal(Engine.parseCardAbilities({...card,text:card.text.replace(a.printedText,a.printedText+" Altered.")}).find(x=>x.id===a.id)?.definition,null,a.id);
  }
});
test("11 boost-close AUTO skills respect exact paid source, target, decline and both online seats",()=>{
 for(const a of abilities.filter(a=>a.definition.source.patternId===pattern))for(const side of ["human","bot"]){
  assert.equal(Reducer.supportsServerAbilityEffects(a),true,a.id);
  assert.deepEqual(a.costs,[{type:"source-to-soul",count:1}],a.id);
  assert.equal(a.canDecline,true,a.id);
  const f=fixture(a.cardId,side);
  assert.equal(Reducer.discoverAutoTriggers(f.state,[f.event],Engine).queued.length,1,a.id);
  assert.equal(Engine.projectPendingAbilitiesForSide(f.state,side).pendingAbility.instance.uid,f.source.uid);
  const other=side==="human"?"bot":"human";
  assert.equal(Engine.projectPendingAbilitiesForSide(f.state,other).pendingAbility,null);
  assert.deepEqual(Engine.projectPendingAbilitiesForSide(f.state,other).pendingAbilities,[]);
  const before=JSON.stringify(f.state);
  assert.equal(respond(f,true,f.target.uid,other==="human"?seats.hostAuthUid:seats.guestAuthUid).ok,false,a.id);
  assert.equal(JSON.stringify(f.state),before);
  assert.equal(respond(f,true,"opp-vg").ok,false,a.id);
  assert.equal(JSON.stringify(f.state),before);
  const result=respond(f);
  assert.equal(result.ok,true,a.id+"/"+side+": "+result.reason);
  assert.deepEqual(f.state.players[side].soul.map(c=>c.uid),[f.source.uid]);
  assert.equal(f.state.players[side].rear.includes(f.source),false);
  assert.equal(f.target.turnPowerBoost,2000);
  assert.equal(f.state.players[other].soul.length,0);
  const d=fixture(a.cardId,side);
  assert.equal(Reducer.discoverAutoTriggers(d.state,[d.event],Engine).queued.length,1);
  assert.equal(respond(d,false).ok,true,a.id);
  assert.ok(d.state.players[side].rear.includes(d.source));
  assert.equal(d.target.turnPowerBoost||0,0);
  const wrong=fixture(a.cardId,side,{eventBooster:false});
  assert.equal(Reducer.discoverAutoTriggers(wrong.state,[wrong.event],Engine).queued.length,0);
 }
});
test("six continuous skills apply RC power or GC shield at four damage on either turn",()=>{
 for(const a of abilities.filter(a=>a.definition.source.patternId===continuous)){
  assert.equal(Engine.isManuallyActivatable(a),false);
  for(const isControllerTurn of [true,false])for(const controllerDamageCount of [3,4,5]){
   const c={controllerDamageCount,isControllerTurn,sourceInstanceId:"s",targetInstanceId:"s"};
   const expected=controllerDamageCount>=4?10000:0;
   assert.equal(Engine.evaluateContinuousEffects([a],{...c,location:"rear-guard"}).power,expected,a.id);
   assert.equal(Engine.evaluateContinuousEffects([a],{...c,location:"guardian"}).power,0,a.id);
   assert.equal(Engine.evaluateContinuousEffects([a],{...c,location:"rear-guard",targetInstanceId:"different"}).power,0,a.id);
   assert.equal(Engine.evaluateContinuousShieldEffects([a],{...c,location:"guardian"}).shield,expected,a.id);
   assert.equal(Engine.evaluateContinuousShieldEffects([a],{...c,location:"rear-guard"}).shield,0,a.id);
  }
 }
});
