"use strict";

const test=require("node:test");
const assert=require("node:assert/strict");
const Engine=require("./ability-engine.js");
Engine.registerAbilityDefinitions(require("./ability-definitions.js"));
const Reducer=require("./ability-server-reducer.js");
const {loadRuntimeCatalog}=require("./scripts/runtime-catalog.js");

const FAMILY=[{"cardId":"official-dz-tb01-070en","abilityId":"official-dz-tb01-070en:2","name":null,"amount":5000,"grade":3,"family":"grade"},{"cardId":"official-dz-ss15-032en","abilityId":"official-dz-ss15-032en:1","name":null,"amount":5000,"grade":3,"family":"grade"},{"cardId":"official-dz-ss15-035en","abilityId":"official-dz-ss15-035en:1","name":null,"amount":5000,"grade":3,"family":"grade"},{"cardId":"official-dz-ss15-039en","abilityId":"official-dz-ss15-039en:1","name":null,"amount":5000,"grade":3,"family":"grade"},{"cardId":"official-dz-ss15-042en","abilityId":"official-dz-ss15-042en:1","name":null,"amount":5000,"grade":3,"family":"grade"},{"cardId":"official-dz-ss15-045en","abilityId":"official-dz-ss15-045en:1","name":null,"amount":5000,"grade":3,"family":"grade"},{"cardId":"official-dz-bt13-145en","abilityId":"official-dz-bt13-145en:1","name":"Magnolia","amount":5000,"grade":3,"family":"named"},{"cardId":"official-dz-bt14-051en","abilityId":"official-dz-bt14-051en:1","name":"Gabwelius","amount":5000,"grade":3,"family":"named"},{"cardId":"official-dz-ss15-ffr03en","abilityId":"official-dz-ss15-ffr03en:2","name":"Nirvana","amount":5000,"grade":3,"family":"named"},{"cardId":"official-dz-ss15-lg02en","abilityId":"official-dz-ss15-lg02en:2","name":"Nirvana","amount":5000,"grade":3,"family":"named"},{"cardId":"official-dz-bt15-025en","abilityId":"official-dz-bt15-025en:4","name":"Amon","amount":5000,"grade":3,"family":"named"},{"cardId":"official-dz-bt15-fr10en","abilityId":"official-dz-bt15-fr10en:4","name":"Amon","amount":5000,"grade":3,"family":"named"},{"cardId":"official-dz-bt15-026en","abilityId":"official-dz-bt15-026en:0","name":"Favrneel","amount":5000,"grade":3,"family":"named"},{"cardId":"official-dz-bt15-fr11en","abilityId":"official-dz-bt15-fr11en:0","name":"Favrneel","amount":5000,"grade":3,"family":"named"},{"cardId":"official-dz-bt15-081en","abilityId":"official-dz-bt15-081en:1","name":"Star-vader","amount":5000,"grade":3,"family":"named"},{"cardId":"official-dz-bt16-062en","abilityId":"official-dz-bt16-062en:1","name":"Enlightening","amount":5000,"grade":3,"family":"named"},{"cardId":"official-dz-bt10-002en","abilityId":"official-dz-bt10-002en:1","name":"Venatiol","amount":5000,"grade":3,"family":"named"},{"cardId":"official-d-pr-1123en","abilityId":"official-d-pr-1123en:1","name":"Messiah","amount":5000,"grade":3,"family":"named"}];
const CATALOG=loadRuntimeCatalog().cards,SEATS={hostAuthUid:"auth-host",guestAuthUid:"auth-guest",hostSide:"human",guestSide:"bot"};
const cardFor=id=>CATALOG.find(card=>String(card.id)===String(id));

function fixture({side="human",entry=FAMILY[0],vanguardGrade=3,vanguardName=null,sourceZone="rear-left",attacker="source",targetZone="vanguard"}={}){
  const card=cardFor(entry.cardId),ability=Engine.parseCardAbilitiesCached(card).find(item=>item.id===entry.abilityId);
  assert.ok(card);assert.ok(ability,`${entry.abilityId}`);
  const ownId=side==="human"?"host-player":"guest-player",otherId=side==="human"?"guest-player":"host-player",otherSide=side==="human"?"bot":"human";
  const source={uid:`source-${side}-${entry.cardId}`,cardId:entry.cardId,cardName:card.name,ownerPlayerId:ownId,controllerPlayerId:ownId,zone:sourceZone,circle:sourceZone,power:Number(card.power||10000),unitCard:true};
  const vg={uid:`vg-${side}`,cardId:"synthetic-vanguard",name:vanguardName||`A grade ${vanguardGrade} ${entry.name} Vanguard`,cardName:vanguardName||`A grade ${vanguardGrade} ${entry.name} Vanguard`,grade:vanguardGrade,ownerPlayerId:ownId,controllerPlayerId:ownId};
  const opposingVg={uid:`op-vg-${side}`,cardId:"cfa-3",name:"Opponent Vanguard",grade:3,ownerPlayerId:otherId,controllerPlayerId:otherId};
  const player=(playerId,vanguard,rear)=>({playerId,vanguard,rear,hand:[],soul:[],drop:[],damage:[],deck:[],bind:[],orders:[],guardCircle:[],triggerZone:[],gDeck:[],gZone:[],usedAbilities:[]});
  const players=side==="human"?{human:player(ownId,vg,[source,null,null,null,null]),bot:player(otherId,opposingVg,Array(5).fill(null))}:{human:player(otherId,opposingVg,Array(5).fill(null)),bot:player(ownId,vg,[source,null,null,null,null])};
  if(sourceZone==="vanguard"){players[side].vanguard=source;players[side].rear[0]=null;}
  const target=targetZone==="vanguard"?players[otherSide].vanguard:{uid:`target-rear-${side}`,cardId:"cfa-4",ownerPlayerId:otherId,controllerPlayerId:otherId,grade:2};
  if(targetZone!=="vanguard")players[otherSide].rear[0]=target;
  const battleId=`grade-name-battle-${side}-${entry.cardId}`;
  const state={matchId:`grade-name-${side}-${entry.cardId}`,stateVersion:1,turn:4,side,phase:5,eventSequence:0,processedActionIds:[],processedEventIds:[],processedAbilityTriggers:[],pendingAbilities:[],pendingAbility:null,pendingTrigger:null,players,pendingAttack:{battleId,attackerSide:side,attackerUid:attacker==="source"?source.uid:"other-attacker",attackerZone:sourceZone,defenderSide:otherSide,targetUid:target.uid,targetZone,power:10000,critical:1}};
  const event=Engine.createGameEvent(state,{type:"unit.attacked",actingPlayerId:ownId,turnPlayerId:ownId,sourceCardInstanceId:attacker==="source"?source.uid:"other-attacker",sourceOwnerPlayerId:ownId,sourceControllerPlayerId:ownId,subjectCardInstanceId:attacker==="source"?source.uid:"other-attacker",subjectOwnerPlayerId:ownId,subjectControllerPlayerId:ownId,attackingCardInstanceIds:[attacker==="source"?source.uid:"other-attacker"],targetCardInstanceIds:[target.uid],targetLocation:targetZone,currentLocation:sourceZone,battleId,phase:"battle",timingWindow:"attack-declared"});
  return{state,event,source,ability,side,ownId,amount:entry.amount};
}

function resolve(f,actionId=`resolve-${f.side}-${f.ability.id}`){const auth=f.side==="human"?SEATS.hostAuthUid:SEATS.guestAuthUid;return Reducer.applyAbilityDecision(f.state,{actorAuthUid:auth,actionId,expectedStateVersion:f.state.stateVersion,payload:{accept:true,selection:{instanceUid:f.source.uid,abilityId:f.ability.id}}},SEATS,Engine)}

const PATTERN = "auto-gc-opponent-second-attack-shield-v1";
const IDS = ["official-d-pr-970en","official-d-pr-972en","official-d-pr-974en","official-d-pr-977en","official-d-pr-979en","official-d-pr-980en","official-d-pr-982en"];
const catalog = CATALOG;
const seats = { hostAuthUid: "auth-host", guestAuthUid: "auth-guest", hostSide: "human", guestSide: "bot" };
const definition = id => { const value = catalog.find(card => String(card.id) === id); assert.ok(value, `catalog card ${id}`); return value; };
const instance = (card, uid, playerId, extra = {}) => ({ uid, cardId: String(card.id), cardName: card.name, type: card.type || "Unit", grade: Number(card.grade), shield: Number(card.shield || 0), ownerPlayerId: playerId, controllerPlayerId: playerId, ...(card.clan ? { clan: card.clan, clans: card.clans || [card.clan] } : {}), ...extra });

function guardFixture(cardId, side = "bot") {
  const card = definition(cardId), ability = Engine.parseCardAbilitiesCached(card).find(item => item.definition?.source?.patternId === PATTERN);
  assert.ok(ability, `${cardId} belongs to the second-attack Intercept family`);
  const ownerId = side === "human" ? "host" : "guest", opponentSide = side === "human" ? "bot" : "human";
  const opponentId = side === "human" ? "guest" : "host", authUid = side === "human" ? seats.hostAuthUid : seats.guestAuthUid;
  const source = instance(card, `${side}-second-attack-guard`, ownerId, { zone: "guardian", circle: "guardian" });
  const vanguard = instance({id:"cfa-3",name:"Synthetic test Vanguard",grade:3,power:10000}, `${side}-vg`, ownerId, { grade: 3 });
  const attacker = instance({id:"cfa-3",name:"Synthetic test Vanguard",grade:3,power:10000}, `${opponentSide}-attacker`, opponentId, { grade: 3 });
  const owner = { playerId: ownerId, vanguard, rear: [null, null, null, null, null], hand: [], soul: [], drop: [], deck: [], damage: [], bind: [], orders: [], guardCircle: [source], gDeck: [], gZone: [], triggerZone: [] };
  const opponent = { playerId: opponentId, vanguard: attacker, rear: [null, null, null, null, null], hand: [], soul: [], drop: [], deck: [], damage: [], bind: [], orders: [], guardCircle: [], gDeck: [], gZone: [], triggerZone: [] };
  const players = side === "human" ? { human: owner, bot: opponent } : { human: opponent, bot: owner };
  const attack = { battleId: "second-attack-intercept-battle", attackerSide: opponentSide, attackerUid: attacker.uid, attackerZone: "vanguard", defenderSide: side, targetUid: vanguard.uid, targetZone: "vanguard", guardCards: [source], power: 18000, targetPower: 10000, critical: 1 };
  const state = { matchId: "second-attack-intercept-match", stateVersion: 2, turn: 2, side: opponentSide, phase: 5, processedEventIds: [], processedActionIds: [], processedAbilityTriggers: [], pendingAbilities: [], players, pendingAttack: attack };
  const event = Engine.createGameEvent(state, { type: "card.placed", actingPlayerId: ownerId, turnPlayerId: opponentId, sourceCardInstanceId: source.uid, sourceOwnerPlayerId: ownerId, sourceControllerPlayerId: ownerId, cardInstanceId: source.uid, subjectCardInstanceId: source.uid, subjectOwnerPlayerId: ownerId, subjectControllerPlayerId: ownerId, previousLocation: "hand", currentLocation: "guardian", circle: "guardian", phase: "battle", timingWindow: "guard", battleId: attack.battleId });
  return { state, event, source, ability, side, owner, opponent, authUid, attacker };
}

function setAttacks(f, count) {
  for (let index = 0; index < count; index++) Engine.recordAttackCount(f.state, f.opponent.playerId, f.attacker.uid);
}
function discover(f) { return Reducer.discoverAutoTriggers(f.state, [f.event], Engine); }
function resolveGuard(f, authUid = f.authUid) {
  return Reducer.applyAbilityDecision(f.state, { actorAuthUid: authUid, actionId: `second-attack-intercept-${f.side}`, expectedStateVersion: f.state.stateVersion, payload: { type: "ability-response", accept: true, selection: { instanceUid: f.source.uid, abilityId: f.ability.id } } }, seats, Engine);
}


const BOOST=[{"cardId":"official-dz-bt11-011en","abilityId":"official-dz-bt11-011en:1","name":"Liael","amount":null,"grade":3,"family":"boost"},{"cardId":"official-dz-tb02-046en","abilityId":"official-dz-tb02-046en:0","name":"Kashuu Kiyomitsu","amount":null,"grade":3,"family":"boost"},{"cardId":"official-dz-bt14-039en","abilityId":"official-dz-bt14-039en:1","name":"Berucrea","amount":null,"grade":3,"family":"boost"},{"cardId":"official-dz-bt15-046en","abilityId":"official-dz-bt15-046en:1","name":"Amon","amount":null,"grade":3,"family":"boost"},{"cardId":"official-dz-bt15-fr14en","abilityId":"official-dz-bt15-fr14en:1","name":"Amon","amount":null,"grade":3,"family":"boost"},{"cardId":"official-dz-bt15-080en","abilityId":"official-dz-bt15-080en:1","name":"Star-vader","amount":null,"grade":3,"family":"boost"},{"cardId":"official-dz-bt10-114en","abilityId":"official-dz-bt10-114en:0","name":"Krysrain","amount":null,"grade":3,"family":"boost"},{"cardId":"official-dz-bt09-027en","abilityId":"official-dz-bt09-027en:2","name":"Daikaiser","amount":null,"grade":3,"family":"boost"},{"cardId":"official-dz-bt08-036en","abilityId":"official-dz-bt08-036en:1","name":"Flagburg","amount":null,"grade":3,"family":"boost"},{"cardId":"official-d-pr-1135en","abilityId":"official-d-pr-1135en:0","name":"Pacifica","amount":null,"grade":3,"family":"boost"}];
test("35 exact imported attack, guardian and keyword definitions preserve identity and reject altered text",()=>{
 for(const entry of [...FAMILY,...BOOST,...IDS.map(cardId=>({cardId,abilityId:cardId+":1"}))]){
 const card=cardFor(entry.cardId); const a=Engine.parseCardAbilitiesCached(card).find(item=>item.id===entry.abilityId);
 assert.ok(a?.definition,entry.abilityId);
 assert.equal(a.definition.source.cardTextVerification,"official-catalog-import-reviewed");
 assert.equal(a.definition.source.officialReference,card.officialUrl);
 assert.ok(card.text.includes(a.printedText));
 assert.equal(Engine.parseCardAbilities({...card,text:card.text.replace(a.printedText,a.printedText+" Altered.")}).find(x=>x.id===a.id)?.definition,null);
 }
});
test("all imported attack AUTO abilities resolve only for their own eligible seat and source",()=>{
 for(const side of ["human","bot"]) for(const entry of FAMILY){
 const f=fixture({side,entry});
 assert.equal(Reducer.discoverAutoTriggers(f.state,[f.event],Engine).queued.length,1,entry.abilityId);
 assert.equal(f.state.pendingAbility.side,side);
 const wrong=Reducer.applyAbilityDecision(f.state,{actorAuthUid:side==="human"?SEATS.guestAuthUid:SEATS.hostAuthUid,actionId:"wrong-seat",expectedStateVersion:f.state.stateVersion,payload:{accept:true,selection:{instanceUid:f.source.uid,abilityId:f.ability.id}}},SEATS,Engine);
 assert.equal(wrong.ok,false);
 assert.equal(resolve(f).ok,true,entry.abilityId);
 assert.equal(f.state.pendingAttack.power,10000+entry.amount);
 assert.equal(resolve(f).ok,false);
 for(const invalid of [{vanguardGrade:2},{attacker:"other"},{sourceZone:"vanguard"},...(entry.name?[{vanguardName:"Unrelated"}]:[])]){
 const n=fixture({side,entry,...invalid}); assert.equal(Reducer.discoverAutoTriggers(n.state,[n.event],Engine).queued.length,0,entry.abilityId+JSON.stringify(invalid));
 }
 }
});
test("both defenders receive the imported second-attack shield only on the qualifying attack",()=>{
 for(const cardId of IDS)for(const side of ["human","bot"]){
 const first=guardFixture(cardId,side);setAttacks(first,1);assert.equal(discover(first).queued.length,0);
 const f=guardFixture(cardId,side);setAttacks(f,2);assert.equal(discover(f).queued.length,1,cardId);
 assert.equal(f.state.pendingAbility.side,side);
 assert.equal(resolveGuard(f,side==="human"?seats.guestAuthUid:seats.hostAuthUid).ok,false);
 assert.equal(resolveGuard(f).ok,true,cardId);
 assert.equal(f.source.battleShieldBoost,15000);
 assert.equal(f.state.pendingAttack.targetPower,25000);
 }
});
test("imported Boost grants require the right face-up rear guard, grade and name",()=>{
 for(const entry of BOOST){
 const a=Engine.parseCardAbilitiesCached(cardFor(entry.cardId)).find(x=>x.id===entry.abilityId);
 const context={sourceInstanceId:"source",sourceCardId:entry.cardId,sourceLocation:"rear-left",sourceFaceUp:true,controllerVanguardGrade:entry.grade,controllerVanguardCardNames:[entry.name]};
 assert.deepEqual(Engine.evaluateContinuousAbilityKeywords([a],context),["boost"],entry.abilityId);
 for(const invalid of [{sourceFaceUp:false},{sourceLocation:"vanguard"},{controllerVanguardGrade:entry.grade-1},{controllerVanguardCardNames:["Unrelated"]}]){
 assert.deepEqual(Engine.evaluateContinuousAbilityKeywords([a],{...context,...invalid}),[],entry.abilityId);
 }
 }
});
