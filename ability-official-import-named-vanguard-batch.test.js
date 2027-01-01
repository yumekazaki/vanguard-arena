"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const Engine=require("./ability-engine.js");
Engine.registerAbilityDefinitions(require("./ability-definitions.js"));
const {loadRuntimeCatalog}=require("./scripts/runtime-catalog.js");
const patterns={dual:"cont-rc-gc-named-grade-vanguard-power-shield-v1",guard:"cont-gc-named-vanguard-shield-v1",power:"cont-rc-own-turn-named-grade-vanguard-power-v1"};
const cards=loadRuntimeCatalog().cards.filter(c=>c.id.startsWith("official-"));
const abilities=cards.flatMap(card=>Engine.parseCardAbilitiesCached(card).filter(a=>a.definition?.source?.cardTextVerification==="official-catalog-import-reviewed"&&Object.values(patterns).includes(a.definition.source.patternId)).map(ability=>({card,ability})));
function evaluate(a,location,context){
  return {power:Engine.evaluateContinuousEffects([a],{...context,location}).power,shield:Engine.evaluateContinuousShieldEffects([a],{...context,location}).shield};
}
test("57 named-Vanguard CONT blocks retain exact text, name, grade, values and identity",()=>{
 const count={dual:0,guard:0,power:0};
 for(const {card,ability:a} of abilities){
  const family=Object.keys(patterns).find(f=>patterns[f]===a.definition.source.patternId);
  count[family]++;
  assert.ok(card.text.includes(a.printedText),a.id);
  assert.equal(a.definition.source.officialReference,card.officialUrl,a.id);
  assert.deepEqual(Engine.getReviewedAbilityDefinitionsForCard(card.id).find(d=>d.id===a.id),a.definition,a.id);
  assert.equal(Engine.isManuallyActivatable(a),false,a.id);
  assert.equal(Engine.parseCardAbilities({...card,text:card.text.replace(a.printedText,a.printedText+" Altered.")}).find(x=>x.id===a.id)?.definition,null,a.id);
 }
 assert.deepEqual(count,{dual:29,guard:16,power:12});
});
test("all named-Vanguard CONTs apply only the printed amount, zone, name, grade and turn",()=>{
 for(const {ability:a} of abilities){
  const text=a.printedText, pattern=a.definition.source.patternId;
  const name=text.match(/vanguard with "([^"]+)" in its card name/i)[1];
  const grade=Number(text.match(/grade (\d+) or greater/)?.[1]||0);
  const power=Number(text.match(/\[Power\]\+(\d+)/)?.[1]||0),shield=Number(text.match(/\[Shield\]\+(\d+)/)?.[1]||0);
  const context={controllerVanguardGrade:grade,controllerVanguardCardNames:["prefix "+name+" suffix"],sourceInstanceId:"s",targetInstanceId:"s",isControllerTurn:true};
  for(const turn of [true,false]){
   const c={...context,isControllerTurn:turn},p=pattern===patterns.power&&!turn?0:power;
   assert.deepEqual(evaluate(a,"rear-guard",c),{power:p,shield:0},a.id+"/RC");
   assert.deepEqual(evaluate(a,"guardian",c),{power:0,shield},a.id+"/GC");
   assert.deepEqual(evaluate(a,"vanguard",c),{power:0,shield:0},a.id+"/VC");
   assert.deepEqual(evaluate(a,"rear-guard",{...c,sourceInstanceId:"other-source"}),{power:0,shield:0},a.id+"/other instance");
   for(const zone of ["rear-guard","guardian"]){
     assert.deepEqual(evaluate(a,zone,{...c,controllerVanguardCardNames:["unrelated"]}),{power:0,shield:0},a.id+"/wrong name");
     if(grade>0)assert.deepEqual(evaluate(a,zone,{...c,controllerVanguardGrade:grade-1}),{power:0,shield:0},a.id+"/wrong grade");
   }
  }
 }
});
