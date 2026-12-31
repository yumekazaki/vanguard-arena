"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const app = fs.readFileSync(require.resolve("./app.js"), "utf8");
const extract = (from,to) => {
  const start = app.indexOf("function "+from+"("), end = app.indexOf("function "+to+"(", start+1);
  assert.ok(start>=0&&end>start);
  return app.slice(start,end);
};

function callHarness({ occupied=true, collecting=false, effectDepth=0 }={}){
  const player={rear:[occupied?{uid:"old",cardId:"old-card"}:null,null,null,null,null],drop:[],accelZones:0};
  const match={matchId:"match",collectingAbilityTriggers:collecting,effectResolutionDepth:effectDepth,pendingAbilities:[]};
  const events=[],flushes=[];
  const record=(kind,uid,context)=>{
    events.push({kind,uid,context,collecting:match.collectingAbilityTriggers});
    match.pendingAbilities.push({kind,resolveAfterEventScan:kind==="retire"});
  };
  const globals={match,cardMap:new Map([["old-card",{name:"Old",type:"Unit"}],["new-card",{name:"New",type:"Unit"}]]),isUnitCard:card=>card?.type==="Unit",addLog(){},queueMovedCardAbility:(card,side,kind,zone,context)=>record(kind,card.uid,context),queueAbilityPrompts:(kind,side,uid,context)=>record(kind,uid,context),flushCollectedAbilityTriggers(items){flushes.push({items,placed:player.rear[0]?.uid,drop:player.drop.map(card=>card.uid)})}};
  const fn=vm.runInNewContext(extract("callUnitToRear","rearColumn")+"\ncallUnitToRear",globals);
  return {player,match,events,flushes,call:(context={})=>fn(player,"human",{uid:"new",cardId:"new-card"},0,context)};
}

test("call over delays prompt/automatic retirement resolution until replacement placement",()=>{
  const h=callHarness();
  assert.equal(h.call(),true);
  assert.deepEqual(h.events.map(e=>[e.kind,e.uid,e.collecting]),[["retire","old",true],["place","new",true]]);
  assert.equal(h.events[0].context.placementUid,"new");
  assert.equal(h.events[1].context.displacedUid,"old");
  assert.equal(h.events[0].context.simultaneousWindowId,h.events[1].context.simultaneousWindowId);
  assert.ok(h.events[0].context.simultaneousWindowId);
  assert.equal(h.flushes.length,1);
  assert.equal(h.flushes[0].placed,"new");
  assert.deepEqual(h.flushes[0].drop,["old"]);
  assert.equal(h.flushes[0].items.length,1);
  assert.equal(h.match.pendingAbilities.length,1);
  assert.equal(h.match.collectingAbilityTriggers,false);
});
test("nested call-over preserves outer check window without prematurely flushing",()=>{
  const h=callHarness({collecting:true});
  h.call({simultaneousWindowId:"outer"});
  assert.ok(h.events.every(e=>e.context.simultaneousWindowId==="outer"));
  assert.equal(h.flushes.length,0);
  assert.equal(h.match.collectingAbilityTriggers,true);
  assert.equal(h.match.pendingAbilities.length,2);
});
test("empty circle still produces only the existing placement path",()=>{
  const h=callHarness({occupied:false});
  h.call();
  assert.equal(h.events.length,1);
  assert.equal(h.events[0].kind,"place");
  assert.equal(h.events[0].context.displacedUid,null);
  assert.equal(h.flushes.length,0);
});
test("movement AUTO scanner preserves active outer collection and does not flush it",()=>{
  const instance={uid:"displaced",cardId:"old",ownerPlayerId:"player",controllerPlayerId:"player"};
  const player={playerId:"player",drop:[instance]};
  const match={side:"human",phase:3,players:{human:player,bot:{playerId:"opponent",drop:[]}},collectingAbilityTriggers:true,pendingAbilities:[{resolveAfterEventScan:true}]};
  let flushed=0;
  const Engine={removeHarmonyAssociationsForInstance(){},createGameEvent:(state,event)=>({...event,eventId:"retire-event"}),claimGameEvent:()=>true};
  const globals={match,window:{VanguardAbilityEngine:Engine},phases:["Stand","Draw","Ride","Main"],abilityFieldUnits:()=>[],cardAbilities:()=>[],cardMap:new Map(),flushCollectedAbilityTriggers(){flushed++}};
  const fn=vm.runInNewContext(extract("queueMovedCardAbility","flushCollectedAbilityTriggers")+"\nqueueMovedCardAbility",globals);
  fn(instance,"human","retire","rear-left",{simultaneousWindowId:"outer"});
  assert.equal(match.collectingAbilityTriggers,true);
  assert.equal(match.pendingAbilities.length,1);
  assert.equal(flushed,0);
});
