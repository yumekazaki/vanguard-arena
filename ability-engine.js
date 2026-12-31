/* Shared ability-definition boundary. Runtime game rules are added in stages. */
(function attachAbilityEngine(root, factory) {
  const engine = factory();
  if (typeof module === "object" && module.exports) module.exports = engine;
  if (root) root.VanguardAbilityEngine = engine;
})(typeof globalThis === "undefined" ? this : globalThis, function createAbilityEngine() {
  /**
   * @typedef {object} AbilityDefinition
   * @property {string} id Stable definition ID for this printed ability.
   * @property {string} cardId Card definition ID; the owning in-game instance is separate.
   * @property {"AUTO"|"ACT"|"CONT"} kind Printed ability category.
   * @property {string} raw Original ability text, preserved verbatim after the label.
   * @property {number} gb Parsed Generation Break threshold, or zero.
   * @property {boolean} once Whether this text includes a once-per-turn phrase.
   * @property {"unreviewed"} implementationStatus Needs structured rules validation before being called fully supported.
   */
  const abilityDefinitions = new Map();
  const abilityDefinitionsByCardId = new Map();
  const cardAbilityKeywordIndex = new Map();
  const RIDE_PHASE_DISCARD_BOTTOM_DECK_DRAW_IMPLICIT_HAND_TEXT_IDS = new Set(["cfa-12029", "cfa-13484"]);
  const searchableAbilityKeywords = Object.freeze(["harmony", "engorge", "charge", "bloom", "brave", "hollow", "magia", "rush", "burst", "blaze", "darkness", "success", "shadowstitch", "dark device", "wave", "thunderstrike", "ritual", "oracle", "contest", "vote"]);
  let abilityDefinitionRevision = 0;
  const parsedCardAbilityCache = new WeakMap();
  function createCardInstance(cardId, ownerPlayerId, uid = null, state = {}) {
    if (cardId === undefined || cardId === null || !ownerPlayerId) throw new TypeError("Card instances require a definition ID and owner player ID.");
    if (!state || typeof state !== "object" || Array.isArray(state)) throw new TypeError("Card instance state must be an object.");
    const instanceUid = uid || `${cardId}-${Math.random().toString(36).slice(2, 11)}`;
    if (state.legionMateInstanceId !== undefined && (typeof state.legionMateInstanceId !== "string" || !state.legionMateInstanceId || state.legionMateInstanceId === instanceUid || state.legionMateInstanceId.length > 180)) throw new TypeError("Legion state requires a distinct, stable mate instance ID.");
    return {
      uid: instanceUid,
      cardId, ownerPlayerId, controllerPlayerId: state.controllerPlayerId || ownerPlayerId,
      ...(typeof state.legionMateInstanceId === "string" ? { legionMateInstanceId: state.legionMateInstanceId } : {}),
      ...(typeof state.legionLeaderInstanceId === "string" ? { legionLeaderInstanceId: state.legionLeaderInstanceId } : {}),
      ...(state.everLegioned === true ? { everLegioned: true } : {}),
      ...(state.grade != null && Number.isInteger(Number(state.grade)) && Number(state.grade) >= 0 ? { grade: Number(state.grade) } : {}),
      ...(state.gDeckCard === true ? { gDeckCard: true } : {}),
      ...(state.gGuardian === true ? { gGuardian: true } : {}),
      ...(state.ultimateStride === true ? { ultimateStride: true } : {}),
      ...(typeof state.cardName === "string" ? { cardName: state.cardName } : {}),
      ...(typeof state.hasAbilities === "boolean" ? { hasAbilities: state.hasAbilities } : {}),
      ...(typeof state.hasLimitBreak4 === "boolean" ? { hasLimitBreak4: state.hasLimitBreak4 } : {}),
      ...(typeof state.type === "string" ? { type: state.type } : {}),
      ...(typeof state.clan === "string" ? { clan: state.clan } : {}),
      ...(Array.isArray(state.clans) && state.clans.every(value => typeof value === "string") ? { clans: [...state.clans] } : {}),
      ...(typeof state.nation === "string" ? { nation: state.nation } : {}),
      ...(Array.isArray(state.nations) && state.nations.every(value => typeof value === "string") ? { nations: [...state.nations] } : {}),
      ...(typeof state.race === "string" ? { race: state.race } : {}),
      ...(Array.isArray(state.races) && state.races.every(value => typeof value === "string") ? { races: [...state.races] } : {}),
      ...(typeof state.triggerType === "string" && ["critical", "draw", "stand", "heal", "front", "over"].includes(state.triggerType.toLowerCase()) ? { triggerType: state.triggerType.toLowerCase() } : {}),
      ...(state.unitCard === true ? { unitCard: true } : {}),
      ...(state.cannotBeRidden === true ? { cannotBeRidden: true } : {}),
      ...(state.sameNameRideRestriction === true ? { sameNameRideRestriction: true } : {}),
      ...(typeof state.stoodTurnKey === "string" ? { stoodTurnKey: state.stoodTurnKey } : {}),
      ...(Array.isArray(state.temporaryGrantedAbilities) ? { temporaryGrantedAbilities: state.temporaryGrantedAbilities.map(grant => ({ ...grant })) } : {}),
      ...(state.power != null && Number.isFinite(Number(state.power)) ? { power: Number(state.power) } : {}),
      ...(state.shield != null && Number.isFinite(Number(state.shield)) ? { shield: Number(state.shield) } : {}),
      ...(state.critical != null && Number.isFinite(Number(state.critical)) ? { critical: Number(state.critical) } : {}),
      ...(state.drive != null && Number.isInteger(Number(state.drive)) ? { drive: Number(state.drive) } : {}),
      ...(state.triggerPower != null && Number.isFinite(Number(state.triggerPower)) && Number(state.triggerPower) >= 0 ? { triggerPower: Number(state.triggerPower) } : {}),
      ...(state.boostAbility === true ? { boostAbility: true } : {}),
      ...(state.sentinel === true ? { sentinel: true } : {}),
      ...(state.canAttackBackRow === true ? { canAttackBackRow: true } : {}),
      ...(state.cannotDriveChecksThisTurn === true ? { cannotDriveChecksThisTurn: true, cannotDriveChecksExpiry: state.cannotDriveChecksExpiry || null } : {}),
      zone: state.zone || null, circle: state.circle || null, position: state.position || "stand",
      faceUp: state.faceUp !== false, rested: state.rested === true,
      modifiers: { ...(state.modifiers || {}) }, statuses: [...(state.statuses || [])], abilityUses: { ...(state.abilityUses || {}) }
    };
  }
  function recordFightRide(player, cardDefinition) {
    if (!player || !cardDefinition || !Number.isFinite(Number(cardDefinition.grade)) || Number(cardDefinition.grade) < 3) return false;
    player.rodeGradeThreePlusThisFight = true;
    return true;
  }
  function recordOpponentTriggerCheck(players,checkerPlayerId,revealedTrigger,checkType){if(!players||!checkerPlayerId||!revealedTrigger||!(["drive","damage"].includes(String(checkType).toLowerCase())))return false;const checker=Object.values(players).find(player=>player?.playerId===checkerPlayerId);if(!checker)return false;const opponent=Object.values(players).find(player=>player&&player!==checker);if(!opponent)return false;opponent.opponentTriggerRevealedThisTurn=true;return true}
  function clearOpponentTriggerFacts(players){if(!players||typeof players!=="object")return false;for(const player of Object.values(players))if(player&&typeof player==="object")player.opponentTriggerRevealedThisTurn=false;return true}
  function locateCardInstance(state,uid){
    if(!state||typeof uid!=="string"||!uid)return null;
    const matches=[],zones=["deck","hand","damage","drop","soul","bind","rear","orders","crests","guardCircle","triggerZone","extra","gDeck","gZone","removed","equipGauges"];
    const descriptors={deck:{zone:"deck"},hand:{zone:"hand"},damage:{zone:"damage"},drop:{zone:"drop"},soul:{zone:"soul"},bind:{zone:"bind"},orders:{zone:"order"},crests:{zone:"crest"},guardCircle:{zone:"guardian",circle:"guardian"},triggerZone:{zone:"trigger"},extra:{zone:"extra"},gDeck:{zone:"g-deck"},gZone:{zone:"g-zone"},removed:{zone:"removed"},equipGauges:{zone:"equip-gauge"}};
    for(const[side,player]of Object.entries(state.players||{})){
      const playerId=player?.playerId||side;
      if(player?.vanguard?.uid===uid)matches.push({instance:player.vanguard,side,playerId,ownerPlayerId:player.vanguard.ownerPlayerId||playerId,controllerPlayerId:player.vanguard.controllerPlayerId||playerId,zone:"vanguard",circle:"vanguard",index:null});
      if(player?.vanguard?.legionMate?.uid===uid)matches.push({instance:player.vanguard.legionMate,side,playerId,ownerPlayerId:player.vanguard.legionMate.ownerPlayerId||playerId,controllerPlayerId:player.vanguard.legionMate.controllerPlayerId||playerId,zone:"vanguard",circle:"vanguard",index:null,legionRole:"mate",legionLeaderInstanceId:player.vanguard.uid});
      const strideHearts=player?.vanguard?(Array.isArray(player.vanguard.strideHearts)&&player.vanguard.strideHearts.length?player.vanguard.strideHearts:player.vanguard.strideHeart?[player.vanguard.strideHeart]:[]):[];
      const uniqueHearts=[...new Map(strideHearts.filter(card=>card?.uid).map(card=>[card.uid,card])).values()];
      for(const heart of uniqueHearts){if(heart.uid===uid)matches.push({instance:heart,side,playerId,ownerPlayerId:heart.ownerPlayerId||playerId,controllerPlayerId:heart.controllerPlayerId||playerId,zone:"vanguard-heart",circle:"vanguard-heart",index:null,strideLeaderInstanceId:player.vanguard.uid});if(heart.legionMate?.uid===uid)matches.push({instance:heart.legionMate,side,playerId,ownerPlayerId:heart.legionMate.ownerPlayerId||playerId,controllerPlayerId:heart.legionMate.controllerPlayerId||playerId,zone:"vanguard-heart",circle:"vanguard-heart",index:null,legionRole:"mate",legionLeaderInstanceId:heart.uid,strideLeaderInstanceId:player.vanguard.uid});}
      for(const zone of zones){const list=player?.[zone];if(!Array.isArray(list))continue;for(let index=0;index<list.length;index++){const instance=list[index];if(instance?.uid!==uid)continue;let descriptor=descriptors[zone];if(zone==="rear"){const circles=["rear-left","rear-right","rear-back-left","rear-back-center","rear-back-right"];descriptor=index<circles.length?{zone:"rear-guard",circle:circles[index]}:{zone:"rear-guard",circle:`accel-${index-circles.length+1}`}}matches.push({instance,side,playerId,ownerPlayerId:instance.ownerPlayerId||playerId,controllerPlayerId:instance.controllerPlayerId||playerId,zone:descriptor.zone,circle:descriptor.circle||null,index});}}
    }
    if(Array.isArray(state.revealed?.cards))for(let index=0;index<state.revealed.cards.length;index++){const instance=state.revealed.cards[index];if(instance?.uid===uid)matches.push({instance,side:state.revealed.owner||null,playerId:null,ownerPlayerId:instance.ownerPlayerId||null,controllerPlayerId:instance.controllerPlayerId||null,zone:"revealed",circle:null,index})}
    if(matches.length!==1)return matches.length?{ambiguous:true,matches}:null;
    return matches[0];
  }
  function harmonyColumn(zone){if(zone==="vanguard"||zone==="rear-back-center"||zone==="rear-3")return"center";if(["rear-left","rear-back-left","rear-0","rear-2"].includes(zone))return"left";if(["rear-right","rear-back-right","rear-1","rear-4"].includes(zone))return"right";if(String(zone||"").startsWith("accel-"))return String(zone);return null}
  function harmonyFieldPair(state,pair){const first=locateCardInstance(state,pair?.firstUid),second=locateCardInstance(state,pair?.secondUid);return Boolean(first&&second&&!first.ambiguous&&!second.ambiguous&&["vanguard","rear-guard"].includes(first.zone)&&["vanguard","rear-guard"].includes(second.zone)&&first.side===second.side&&first.controllerPlayerId===second.controllerPlayerId)}
  function removeHarmonyAssociationsForInstance(state,uid){if(!Array.isArray(state?.harmonyAssociations))return 0;const before=state.harmonyAssociations.length;state.harmonyAssociations=state.harmonyAssociations.filter(pair=>pair?.firstUid!==uid&&pair?.secondUid!==uid);return before-state.harmonyAssociations.length}
  function createHarmonyAssociation(state,firstUid,secondUid,turnKey,allowMovedSinceTrigger=false){if(!state||!firstUid||!secondUid||firstUid===secondUid||!turnKey)return false;const first=locateCardInstance(state,firstUid),second=locateCardInstance(state,secondUid);if(!first||!second||first.ambiguous||second.ambiguous||!["vanguard","rear-guard"].includes(first.zone)||!["vanguard","rear-guard"].includes(second.zone)||first.side!==second.side||first.controllerPlayerId!==second.controllerPlayerId||!allowMovedSinceTrigger&&(!harmonyColumn(first.circle||first.zone)||harmonyColumn(first.circle||first.zone)!==harmonyColumn(second.circle||second.zone)))return false;const active=(state.harmonyAssociations||[]).filter(pair=>pair?.turnKey===turnKey&&harmonyFieldPair(state,pair));state.harmonyAssociations=active;if(active.some(pair=>pair.firstUid===firstUid&&pair.secondUid===secondUid||pair.firstUid===secondUid&&pair.secondUid===firstUid))return true;state.harmonyAssociations.push({firstUid,secondUid,controllerPlayerId:first.controllerPlayerId,turnKey});return true}
  function isCardInHarmony(state,uid,turnKey){if(!state||!uid||!turnKey)return false;let found=false;for(const pair of state.harmonyAssociations||[]){if(pair?.turnKey!==turnKey||!harmonyFieldPair(state,pair))continue;if(pair.firstUid===uid||pair.secondUid===uid)found=true}return found}
  function expireHarmonyAssociations(state,endingTurnKey){if(!Array.isArray(state?.harmonyAssociations))return 0;const before=state.harmonyAssociations.length;state.harmonyAssociations=state.harmonyAssociations.filter(pair=>pair?.turnKey!==endingTurnKey&&harmonyFieldPair(state,pair));return before-state.harmonyAssociations.length}
  function normalizeRetiredRearGuard(card){if(!card||typeof card!=="object")return card;card.zone="drop";card.circle=null;card.position="stand";card.rested=false;card.locked=false;card.isLocked=false;card.faceUp=true;return card}
  const effectOperations = new Set(["draw","modify-power","modify-power-target","modify-critical","grant-temporary-boost","continuous-power","continuous-power-adjustment","continuous-power-per-soul-card","continuous-power-per-clan-rearguard","continuous-power-per-dragontree-marker","continuous-power-per-controller-rearguard","continuous-power-per-named-face-up-damage-card","continuous-critical","continuous-shield","continuous-grade","modify-drive","modify-drive-target","counter-charge","counter-charge-up-to","conditional-counter-charge","soul-charge","energy-charge","soul-charge-and-return-source-to-deck","counter-charge-and-return-source-to-deck","revelation-choice","rest-target","engorge","g-guardian-discard-charge-choice","g-guardian-grade-three-replacement-choice","set-blazing","set-hollowed","set-charging","set-successful","deck-to-damage","schedule-damage-return-at-turn-end","schedule-source-return-to-deck-at-turn-end","schedule-boosted-battle-end-source-soul-draw","return-chosen-damage-to-deck","return-trigger-discard-to-hand","reorder-deck-card","retire-target","stand-target","unlock-target","protect-target","protect-attacked-source","move-source-to-soul","move-filtered-hand-card-to-soul","move-source-to-hand","modify-defending-source-power","rest-source","stand-source","create-token","create-crest","discard-from-hand","draw-then-discard","conditional-draw-then-discard","opponent-discard-hand-shield-power-draw","persona-shield-ticket","search-top-grade-three-to-hand-then-discard","search-top-up-to-one-grade-to-hand","search-top-up-to-one-filtered-to-hand","put-top-up-to-one-filtered-in-order-zone","search-deck-up-to-one-filtered-to-memory","search-deck-named-grade-three-then-discard","search-deck-same-name-to-hand","search-deck-or-drop-named-to-hand","search-deck-named-call-to-rearguard","ride-top-five-named-card","ride-revoldress-source-from-soul-rested","call-top-to-guardian","call-filtered-top-to-guardian-drop","call-checked-card-locked","call-source-from-drop-rested","call-source-from-soul","call-named-drop-card-to-rearguard","associate-harmony-units","modify-shield-source","seek-mate","place-circle-marker","grant-battle-gc-retire-to-soul","grant-vanguard-break-ride-ability","grant-temporary-ability","retire-up-to-targets","stand-clan-rearguards","return-clan-rearguards-and-call-up-to-two","pacifica-soul-cycle"]);
  const continuousGrantKeywords = new Set(["boost","intercept","back-row-intercept","resist"]);
  effectOperations.add("call-drop-trigger-to-guardian");
  effectOperations.add("put-chosen-normal-drop-to-deck-bottom");
  effectOperations.add("put-target-to-owner-deck-bottom");
  effectOperations.add("put-target-to-zone-controller-deck-bottom");
  effectOperations.add("continuous-power-per-face-up-g-zone-card");
  effectOperations.add("continuous-original-power-set");
  effectOperations.add("source-power-per-count");
  effectOperations.add("stride-source-from-g-zone");
  effectOperations.add("flip-same-name-g-zone-face-up");
  effectOperations.add("grant-imaginary-gifts");
  effectOperations.add("move-source-order-to-hand");
  effectOperations.add("search-top-up-to-one-filtered-to-memory");
  effectOperations.add("search-top-up-to-two-filtered-one-to-hand-rest-to-memory");
  effectOperations.add("move-rearguard-to-guardian-bind-instead");
  effectOperations.add("attach-top-card-as-equip-gauge");
  effectOperations.add("retire-all-opponent-rearguards");
  const SOURCE_POWER_PER_COUNT_RULES = Object.freeze({
    "controller-rear-guards": Object.freeze({ divisor: 1 }),
    "controller-drop": Object.freeze({ divisor: 5 }),
    "controller-soul": Object.freeze({ divisor: 3 }),
    "opponent-rear-guards": Object.freeze({ divisor: 1 }),
    "controller-set-orders": Object.freeze({ divisor: 1 }),
    "opponent-open-rear-guards": Object.freeze({ divisor: 1 })
  });
  const SOURCE_POWER_PER_COUNT_TEXT_RULES = Object.freeze({
    "each of your rear-guards": Object.freeze({ countBy: "controller-rear-guards", divisor: 1 }),
    "every five cards in your drop": Object.freeze({ countBy: "controller-drop", divisor: 5 }),
    "every three cards in your soul": Object.freeze({ countBy: "controller-soul", divisor: 3 }),
    "each of your opponent's rear-guards": Object.freeze({ countBy: "opponent-rear-guards", divisor: 1 }),
    "each set order in your order zone": Object.freeze({ countBy: "controller-set-orders", divisor: 1 }),
    "each of your opponent's open rc": Object.freeze({ countBy: "opponent-open-rear-guards", divisor: 1 })
  });
  const positiveInteger = value => Number.isInteger(Number(value)) && Number(value) > 0;
  function isValidSourcePowerPerCountEffect(step) {
    const rule = SOURCE_POWER_PER_COUNT_RULES[String(step?.countBy || "")];
    return Boolean(rule && Object.keys(step).sort().join(",") === "amountPerCount,countBy,divisor,duration,op,target" &&
      step.op === "source-power-per-count" && step.target === "source" && positiveInteger(step.amountPerCount) &&
      step.duration === "battle" && Number(step.divisor) === rule.divisor);
  }
  function isSupportedEffectCondition(condition) {
    if (!condition || typeof condition !== "object" || Array.isArray(condition)) return false;
    const keys = Object.keys(condition).sort().join(",");
    if (keys === "count,op") return ["controller-face-up-g-zone-count-at-least", "controller-soul-distinct-grades-at-least"].includes(condition.op) && positiveInteger(condition.count);
    return keys === "cardName,op" && condition.op === "controller-drop-has-card-name" && typeof condition.cardName === "string" && Boolean(condition.cardName.trim());
  }
  function evaluateEffectCondition(condition, context = {}) {
    if (condition == null) return true;
    if (!isSupportedEffectCondition(condition)) return false;
    if (condition.op === "controller-drop-has-card-name") {
      const drop = context.player?.drop;
      return Array.isArray(drop) && typeof context.cardDefinitionForInstance === "function" &&
        drop.some(card => cardHasName(context.cardDefinitionForInstance(card), condition.cardName));
    }
    if (condition.op === "controller-face-up-g-zone-count-at-least") {
      return Number(context.controllerFaceUpGZoneCount || 0) >= Number(condition.count);
    }
    const soul = context.player?.soul;
    if (!Array.isArray(soul) || typeof context.cardDefinitionForInstance !== "function") return false;
    const grades = new Set();
    for (const card of soul) {
      const grade = Number(context.cardDefinitionForInstance(card)?.grade);
      if (!Number.isInteger(grade) || grade < 0) return false;
      grades.add(grade);
    }
    return grades.size >= Number(condition.count);
  }
  const isTriggerUnit = (instance, cardDefinitionForInstance) => {
    const definition=typeof cardDefinitionForInstance==="function"?cardDefinitionForInstance(instance):null;
    const trigger=String(definition?.trigger||instance?.triggerType||instance?.trigger||"").trim().toLocaleLowerCase().replace(/\s+trigger$/i,"");
    return /^(draw|critical|heal|front|stand)$/.test(trigger);
  };
  function validTopSearchFilter(filter) {
    if (!filter || typeof filter !== "object" || Array.isArray(filter)) return false;
    const keys = Object.keys(filter).sort().join(",");
    if (keys === "minGrade") return Number.isInteger(Number(filter.minGrade)) && Number(filter.minGrade) >= 0;
    if (keys === "clan,minGrade") return Number.isInteger(Number(filter.minGrade)) && Number(filter.minGrade) >= 0 && typeof filter.clan === "string" && Boolean(filter.clan.trim());
    if (keys === "cardType,clan,minGrade") return Number.isInteger(Number(filter.minGrade)) && Number(filter.minGrade) >= 0 && filter.cardType === "unit" && typeof filter.clan === "string" && Boolean(filter.clan.trim());
    if (keys === "abilityKeyword") return typeof filter.abilityKeyword === "string" && Boolean(filter.abilityKeyword.trim());
    if (keys === "abilityKeywordsAny") return Array.isArray(filter.abilityKeywordsAny) && filter.abilityKeywordsAny.length > 0 && filter.abilityKeywordsAny.length <= 8 && filter.abilityKeywordsAny.every(keyword => typeof keyword === "string" && Boolean(keyword.trim()));
    if (keys === "cardNamesAny") return Array.isArray(filter.cardNamesAny) && filter.cardNamesAny.length >= 2 && filter.cardNamesAny.length <= 8 && filter.cardNamesAny.every(name => typeof name === "string" && Boolean(name.trim()));
    if (keys === "cardNameContains") return typeof filter.cardNameContains === "string" && Boolean(filter.cardNameContains.trim());
    if (keys === "race") return typeof filter.race === "string" && Boolean(filter.race.trim());
    return false;
  }
  function isExactGradeTwoUnitSearchFilter(filter) {
    return Boolean(filter && typeof filter === "object" && !Array.isArray(filter) &&
      Object.keys(filter).sort().join(",") === "cardType,maxGrade,minGrade" &&
      filter.cardType === "unit" && filter.minGrade === 2 && filter.maxGrade === 2);
  }
  function continuousConditionSupported(condition,depth=0){if(!condition||typeof condition!=="object"||Array.isArray(condition)||depth>4)return false;if(condition.op==="not")return continuousConditionSupported(condition.condition,depth+1);if(["any","all"].includes(condition.op))return Array.isArray(condition.conditions)&&condition.conditions.length>=1&&condition.conditions.length<=8&&condition.conditions.every(child=>continuousConditionSupported(child,depth+1));if(condition.op==="always"||condition.op==="source-attacked-this-battle"||condition.op==="source-boosted-this-battle"||condition.op==="opponent-g-zone-has-card-and-no-face-up-card"||condition.op==="opponent-g-zone-has-card"||condition.op==="opponent-g-zone-has-face-up-card"||condition.op==="any-field-card-is-locked")return true;if(condition.op==="controller-vanguard-card-name-equals"||condition.op==="controller-vanguard-card-name-contains"||condition.op==="controller-field-lacks-other-card-name"||condition.op==="controller-rearguard-has-card-name"||condition.op==="controller-rearguard-card-name-contains")return typeof condition.name==="string"&&condition.name.trim().length>0;if(condition.op==="controller-field-has-non-clan"||condition.op==="controller-field-lacks-other-card-of-clan")return typeof condition.clan==="string"&&condition.clan.trim().length>0;if(condition.op==="controller-rearguard-clan-count-at-least")return typeof condition.clan==="string"&&condition.clan.trim().length>0&&positiveInteger(condition.count);if(condition.op==="soul-has-card-name")return typeof condition.name==="string"&&condition.name.trim().length>0;if(condition.op==="soul-card-name-contains-count-at-least")return typeof condition.name==="string"&&condition.name.trim().length>0&&positiveInteger(condition.count);if(["controller-turn","normal-order-played-this-turn","order-played-this-turn","attacking-vanguard","opponent-trigger-revealed-this-turn"].includes(condition.op))return true;if(["opponent-vanguard-grade-at-least","controller-vanguard-grade-at-least","controller-vanguard-grade-less-than-opponent"].includes(condition.op))return condition.op==="controller-vanguard-grade-less-than-opponent"||Number.isInteger(Number(condition.grade))&&Number(condition.grade)>=0;if(condition.op==="generation-break"||condition.op==="controller-damage-at-least"||condition.op==="controller-drop-count-at-least")return positiveInteger(condition.count);return false}
  function controllerFieldLacksOtherCardOfClan(condition,context){
    const expected=String(condition.clan||"").trim().toLocaleLowerCase(),controllerId=String(context.controllerPlayerId||""),sourceId=String(context.sourceInstanceId||""),cards=context.controllerFieldCards;
    if(!expected||!controllerId||!sourceId||!Array.isArray(cards))return false;
    const seen=new Set();let sourceFound=false;
    for(const card of cards){
      if(!card||typeof card.uid!=="string"||!card.uid)return false;
      const cardControllerId=String(card.controllerPlayerId||"");
      if(!cardControllerId)return false;
      if(cardControllerId!==controllerId)continue;
      if(!["vanguard","rear-guard"].includes(card.zone)||seen.has(card.uid))return false;
      seen.add(card.uid);
      if(card.uid===sourceId){sourceFound=true;continue;}
      if(card.allClansAndNations===true)return false;
      const clans=contextCardClans(card,context).map(value=>String(value||"").trim().toLocaleLowerCase()).filter(Boolean);
      if(!clans.length||clans.includes(expected))return false;
    }
    return sourceFound;
  }
  function continuousConditionMatches(condition,context={}){if(!continuousConditionSupported(condition))return false;if(condition.op==="always")return true;if(condition.op==="source-attacked-this-battle")return context.sourceAttackedThisBattle===true;if(condition.op==="any-field-card-is-locked")return context.anyFieldCardIsLocked===true;if(condition.op==="not")return !continuousConditionMatches(condition.condition,context);if(condition.op==="any")return condition.conditions.some(child=>continuousConditionMatches(child,context));if(condition.op==="all")return condition.conditions.every(child=>continuousConditionMatches(child,context));if(condition.op==="controller-vanguard-card-name-equals")return(context.controllerVanguardCardNames||[]).some(name=>String(name).toLocaleLowerCase()===String(condition.name).toLocaleLowerCase());if(condition.op==="controller-vanguard-card-name-contains")return(context.controllerVanguardCardNames||[]).some(name=>String(name).toLocaleLowerCase().includes(String(condition.name).toLocaleLowerCase()));if(condition.op==="controller-rearguard-has-card-name"||condition.op==="controller-rearguard-card-name-contains"){if(!Array.isArray(context.controllerFieldCards))return false;const phrase=String(condition.name).toLocaleLowerCase();return context.controllerFieldCards.some(card=>card?.zone==="rear-guard"&&(card?.names||[]).some(name=>condition.op==="controller-rearguard-has-card-name"?String(name).toLocaleLowerCase()===phrase:String(name).toLocaleLowerCase().includes(phrase)))}if(condition.op==="controller-rearguard-clan-count-at-least"){if(!Array.isArray(context.controllerFieldCards))return false;const expected=String(condition.clan).trim().toLocaleLowerCase(),matchingIds=new Set();for(const card of context.controllerFieldCards){if(card?.zone!=="rear-guard"||typeof card.uid!=="string")continue;const values=contextCardClans(card,context);if(card.allClansAndNations===true||values.some(value=>String(value||"").trim().toLocaleLowerCase()===expected))matchingIds.add(card.uid)}return matchingIds.size>=Number(condition.count)}if(condition.op==="controller-field-lacks-other-card-name"){if(!context.sourceInstanceId||!Array.isArray(context.controllerFieldCards))return false;const phrase=String(condition.name).toLocaleLowerCase();return context.controllerFieldCards.every(card=>card?.uid===context.sourceInstanceId||!(card?.names||[]).some(name=>String(name).toLocaleLowerCase().includes(phrase)))}if(condition.op==="controller-field-lacks-other-card-of-clan")return controllerFieldLacksOtherCardOfClan(condition,context);if(condition.op==="controller-field-has-non-clan"){const expected=String(condition.clan).trim().toLowerCase();if(!Array.isArray(context.controllerFieldCards))return false;return context.controllerFieldCards.some(card=>{const values=contextCardClans(card,context),clans=[...new Set(values.map(value=>String(value||"").trim().toLowerCase()).filter(Boolean))];return clans.length===1&&clans[0]!==expected})}if(condition.op==="soul-has-card-name")return(condition.controllerTurn!==true||context.isControllerTurn===true)&&(context.soulCardNames||[]).some(name=>String(name).toLowerCase()===String(condition.name).toLowerCase());if(condition.op==="soul-card-name-contains-count-at-least")return(context.soulCardNames||[]).filter(name=>String(name).toLowerCase().includes(String(condition.name).toLowerCase())).length>=Number(condition.count);if(condition.op==="controller-turn")return context.isControllerTurn===true;if(condition.op==="normal-order-played-this-turn")return context.normalOrderPlayedThisTurn===true;if(condition.op==="order-played-this-turn")return context.isControllerTurn===true&&context.orderPlayedThisTurn===true;if(condition.op==="attacking-vanguard")return context.attackingVanguard===true;if(condition.op==="source-boosted-this-battle")return context.sourceWasBooster===true;if(condition.op==="opponent-g-zone-has-card-and-no-face-up-card")return Number(context.opponentGZoneCardCount||0)>0&&Number(context.opponentFaceUpGZoneCardCount||0)===0;if(condition.op==="opponent-g-zone-has-card")return Number(context.opponentGZoneCardCount||0)>0;if(condition.op==="opponent-g-zone-has-face-up-card")return Number(context.opponentFaceUpGZoneCardCount||0)>0;if(condition.op==="opponent-trigger-revealed-this-turn")return context.opponentTriggerRevealedThisTurn===true;if(condition.op==="opponent-vanguard-grade-at-least")return Number(context.opponentVanguardGrade??-1)>=Number(condition.grade)&&(condition.controllerTurn!==true||context.isControllerTurn===true);if(condition.op==="controller-vanguard-grade-at-least")return Number(context.controllerVanguardGrade??-1)>=Number(condition.grade);if(condition.op==="controller-vanguard-grade-less-than-opponent")return Number.isFinite(Number(context.controllerVanguardGrade))&&Number.isFinite(Number(context.opponentVanguardGrade))&&Number(context.controllerVanguardGrade)<Number(context.opponentVanguardGrade);if(condition.op==="generation-break")return Number(context.generationBreakCount||0)>=Number(condition.count);if(condition.op==="controller-drop-count-at-least")return Number(context.controllerDropCount??-1)>=Number(condition.count);if(condition.op==="controller-damage-at-least")return Number(context.controllerDamageCount||context.damageCount||0)>=Number(condition.count);return false}
  const baseContinuousConditionSupported = continuousConditionSupported;
  continuousConditionSupported = function(condition, depth = 0) {
    if (condition?.op === "source-circle-has-protect-marker") return depth <= 4 && Object.keys(condition).join(",") === "op";
    if (condition?.op === "controller-hand-size-at-least") return depth <= 4 && Object.keys(condition).sort().join(",") === "count,op" && positiveInteger(condition.count);
    if (condition?.op === "controller-memory-has-at-least-n-different-card-names-of-race") {
      return depth <= 4 && Object.keys(condition).sort().join(",") === "count,op,race" &&
        typeof condition.race === "string" && Boolean(condition.race.trim()) && positiveInteger(condition.count);
    }
    return baseContinuousConditionSupported(condition, depth);
  };
  function controllerMemoryHasDistinctRaceNames(condition, context) {
    const controllerId = String(context.controllerPlayerId || "").trim();
    const cards = context.controllerMemoryCards;
    const race = String(condition.race || "").trim().toLocaleLowerCase();
    if (!controllerId || !race || !Array.isArray(cards) || !positiveInteger(condition.count)) return false;
    const seenIds = new Set(), candidates = [];
    for (const card of cards) {
      if (!card || typeof card.uid !== "string" || !card.uid || typeof card.controllerPlayerId !== "string" || !card.controllerPlayerId) return false;
      if (seenIds.has(card.uid)) return false;
      seenIds.add(card.uid);
      if (card.controllerPlayerId !== controllerId || card.zone !== "memory" || card.faceDown === true || card.faceUp === false) continue;
      const races = [card.race, ...(Array.isArray(card.races) ? card.races : [])].filter(value => typeof value === "string").map(value => value.trim().toLocaleLowerCase()).filter(Boolean);
      if (!races.includes(race)) continue;
      if (!Array.isArray(card.names) || !card.names.length || card.names.some(name => typeof name !== "string" || !name.trim())) return false;
      candidates.push([...new Set(card.names.map(name => name.trim().toLocaleLowerCase()))]);
    }
    if (candidates.length < Number(condition.count)) return false;
    // Each card instance can contribute at most one distinct name. This also
    // handles cards with authoritative name aliases without counting one card twice.
    candidates.sort((left, right) => left.length - right.length);
    const ownerByName = new Map();
    function assignName(cardIndex, visitedNames) {
      for (const name of candidates[cardIndex]) {
        if (visitedNames.has(name)) continue;
        visitedNames.add(name);
        const priorCard = ownerByName.get(name);
        if (priorCard === undefined || assignName(priorCard, visitedNames)) {
          ownerByName.set(name, cardIndex);
          return true;
        }
      }
      return false;
    }
    let matched = 0;
    for (let index = 0; index < candidates.length; index++) {
      if (assignName(index, new Set()) && ++matched >= Number(condition.count)) return true;
    }
    return false;
  }
  const baseContinuousConditionMatches = continuousConditionMatches;
  continuousConditionMatches = function(condition, context = {}) {
    if (condition?.op === "controller-hand-size-at-least") {
      const handCount = Number(context.controllerHandCount);
      return continuousConditionSupported(condition) && Number.isSafeInteger(handCount) && handCount >= Number(condition.count);
    }
    if (condition?.op === "source-circle-has-protect-marker") return continuousConditionSupported(condition) && context.sourceCircleHasProtectMarker === true;
    if (condition?.op === "controller-memory-has-at-least-n-different-card-names-of-race") {
      return continuousConditionSupported(condition) && controllerMemoryHasDistinctRaceNames(condition, context);
    }
    return baseContinuousConditionMatches(condition, context);
  };
  const baseContinuousConditionSupportedWithMemory = continuousConditionSupported;
  continuousConditionSupported = function(condition, depth = 0) {
    if (condition?.op === "soul-clan-count-at-least") {
      return depth <= 4 && typeof condition.clan === "string" && Boolean(condition.clan.trim()) && positiveInteger(condition.count);
    }
    return baseContinuousConditionSupportedWithMemory(condition, depth);
  };
  function controllerSoulHasClanCount(condition, context = {}) {
    const controllerId = String(context.controllerPlayerId || "").trim();
    const cards = context.controllerSoulCards;
    const clan = String(condition.clan || "").trim().toLocaleLowerCase();
    if (!controllerId || !clan || !Array.isArray(cards) || !positiveInteger(condition.count)) return false;
    const seenIds = new Set();
    let matched = 0;
    for (const card of cards) {
      if (!card || typeof card.uid !== "string" || !card.uid || typeof card.controllerPlayerId !== "string" || !card.controllerPlayerId || card.zone !== "soul" || !Array.isArray(card.clans)) return false;
      if (seenIds.has(card.uid) || card.controllerPlayerId !== controllerId) return false;
      seenIds.add(card.uid);
      if (card.clans.some(value => typeof value !== "string")) return false;
      if (card.clans.some(value => value.trim().toLocaleLowerCase() === clan)) matched++;
    }
    return matched >= Number(condition.count);
  }
  const baseContinuousConditionMatchesWithMemory = continuousConditionMatches;
  continuousConditionMatches = function(condition, context = {}) {
    if (condition?.op === "soul-clan-count-at-least") {
      return continuousConditionSupported(condition) && controllerSoulHasClanCount(condition, context);
    }
    return baseContinuousConditionMatchesWithMemory(condition, context);
  };
  const sourceModifierHandler = (property, expiryProperty, attackProperty = null) => Object.freeze({
    validate(step, context) {
      const attack=context?.match?.pendingAttack,setup=context?.match?.pendingAttackSetup,source=context?.source,eventBattleId=context?.battleId||context?.eventContext?.battleId,battleId=eventBattleId||attack?.battleId||setup?.battleId;
      const attackMatches=eventBattleId?Boolean(attack?.battleId&&attack.battleId===eventBattleId):Boolean(attack?.attackerUid&&(!attack?.battleId||attack.battleId===battleId)),setupMatches=eventBattleId?Boolean(setup?.battleId&&setup.battleId===eventBattleId):Boolean(setup?.attackerUid&&(!setup?.battleId||setup.battleId===battleId));
      const attackStepSourceCritical=property==="turnCriticalBoost"&&context?.abilityPatternId==="auto-attack-step-source-power-critical-battle-v1"&&context?.triggerEvent?.type==="attack.step-started"&&context.triggerEvent.timingWindow==="attack-step-start"&&Boolean(eventBattleId)&&context.triggerEvent.battleId===eventBattleId;
      const autoPlacementMayResolveAfterExit = step.noOpIfSourceNotInPlay === true && property === "turnPowerBoost" &&
        step.duration === "turn" && ["auto-rc-placement-self-power-v1", "auto-generation-break-rc-placement-self-power-turn-v1"].includes(context?.abilityPatternId) &&
        context?.triggerEvent?.type === "card.placed" && context.triggerEvent.subjectCardInstanceId === source?.uid &&
        context.triggerEvent.sourceCardInstanceId === source?.uid && context?.sourceInPlay === false;
      return step.target === "source" && positiveInteger(step.amount) && ["turn", "battle"].includes(step.duration) && (step.expiry == null || step.expiry === "active-turn" && property === "turnPowerBoost" && step.duration === "turn") && Boolean(source) && (context?.sourceInPlay === true || autoPlacementMayResolveAfterExit) && (step.duration !== "battle" || (attackMatches&&(attack.attackerUid===source.uid||attackStepSourceCritical) || setupMatches&&(setup.attackerUid===source.uid||attackStepSourceCritical) || (property === "turnPowerBoost" && attackMatches && attack?.boostUid === source.uid)));
    },
    apply(step, context) {
      if (step.noOpIfSourceNotInPlay === true && context?.sourceInPlay === false) return true;
      const amount = Number(step.amount), attack=context.match?.pendingAttack;
      const beforePower=property==="turnPowerBoost"?Number(context.source.power||0)+Number(context.source.powerBoost||0)+Number(context.source.turnPowerBoost||0):null;
      if(step.duration === "battle") { const setup=context.match?.pendingAttackSetup,eventBattleId=context.battleId||context.eventContext?.battleId,battleId=eventBattleId||attack?.battleId||setup?.battleId,attackMatches=eventBattleId?Boolean(attack?.battleId&&attack.battleId===eventBattleId):Boolean(attack?.attackerUid&&(!attack?.battleId||attack.battleId===battleId)),setupMatches=eventBattleId?Boolean(setup?.battleId&&setup.battleId===eventBattleId):Boolean(setup?.attackerUid&&(!setup?.battleId||setup.battleId===battleId));if(attackProperty==="critical"&&battleId){context.source.battleCriticalBoost=Number(context.source.battleCriticalBoost||0)+amount;context.source.battleCriticalExpiryBattleId=battleId;}if(attackProperty&&attackMatches&&attack?.attackerUid===context.source.uid){attack[attackProperty]=Number(attack[attackProperty]||0)+amount;if(attackProperty==="critical")attack.abilityCriticalBoost=Number(attack.abilityCriticalBoost||0)+amount;if(attackProperty==="driveChecksRemaining"){attack.maxDriveChecks=Number(attack.maxDriveChecks||0)+amount;attack.awaitingDrive=true;attack.driveChecksComplete=false;}}else if(attackProperty==="critical"&&setupMatches&&setup?.attackerUid===context.source.uid){setup.battleCriticalBoost=Number(setup.battleCriticalBoost||0)+amount;}else if(attackProperty==="power"&&attackMatches&&attack?.boostUid===context.source.uid){attack.boostPower=Number(attack.boostPower||0)+amount;attack.power=Number(attack.power||0)+amount;}if(property==="turnPowerBoost")context.emitEvent?.({type:"characteristic.changed",cardInstanceId:context.source.uid,targetLocation:context.sourceCircle||context.sourceZone,reason:"power-modified",before:{power:beforePower},after:{power:beforePower+amount},battleId});return true; }
      context.source[property] = Number(context.source[property] || 0) + amount;
      const activeTurnPlayerId = context.turnPlayerId || context.match?.players?.[context.turnSide || context.match?.side]?.playerId;
      context.source[expiryProperty] = (step.expiry === "active-turn" ? activeTurnPlayerId : null) || context.actorPlayerId || context.player?.playerId || context.side;
      if (property === "turnCriticalBoost") {
        context.source.turnCriticalAbilityBoost = Number(context.source.turnCriticalAbilityBoost || 0) + amount;
        context.source.turnCriticalAbilityExpiry = context.actorPlayerId || context.player?.playerId || context.side;
      }
      if (attackProperty && attack?.attackerUid === context.source.uid) { attack[attackProperty] += amount; if(attackProperty==="critical")attack.abilityCriticalBoost=Number(attack.abilityCriticalBoost||0)+amount; if (attackProperty === "driveChecksRemaining") { attack.maxDriveChecks = Number(attack.maxDriveChecks || 0) + amount; attack.awaitingDrive = true; attack.driveChecksComplete = false; } } else if(attackProperty==="power"&&attack?.boostUid===context.source.uid){attack.boostPower=Number(attack.boostPower||0)+amount;attack.power=Number(attack.power||0)+amount;}
      if(property==="turnPowerBoost")context.emitEvent?.({type:"characteristic.changed",cardInstanceId:context.source.uid,targetLocation:context.sourceCircle||context.sourceZone,reason:"power-modified",before:{power:beforePower},after:{power:Number(context.source.power||0)+Number(context.source.powerBoost||0)+Number(context.source.turnPowerBoost||0)},battleId:attack?.battleId||null});
      return true;
    }
  });
  const EFFECT_HANDLERS = Object.freeze({
    "attach-top-card-as-equip-gauge": Object.freeze({
      validate(step, context) {
        const source=context?.source,player=context?.player,event=context?.triggerEvent,match=context?.match;
        if(step?.target!=="source"||step.from!=="deck"||step.destination!=="equip-gauge"||step.faceDown!==true||
          !source?.uid||!player||player.playerId!==context.actorPlayerId||source.ownerPlayerId!==context.actorPlayerId||
          source.controllerPlayerId!==context.actorPlayerId||!Array.isArray(player.deck)||!Array.isArray(player.equipGauges))return false;
        const located=locateCardInstance(match,source.uid),attack=match?.pendingAttack,check=match?.pendingCheckCard;
        const checked=event?.checkedCardInstanceId&&player.triggerZone?.find(card=>card?.uid===event.checkedCardInstanceId);
        const checkedDefinition=checked&&context.cardDefinitionForInstance?.(checked);
        const actualTrigger=String(checked?.triggerType||checkedDefinition?.trigger||"").trim().toLowerCase();
        return Boolean(located&&!located.ambiguous&&located.instance===source&&located.zone==="rear-guard"&&located.playerId===context.actorPlayerId&&
          located.ownerPlayerId===context.actorPlayerId&&located.controllerPlayerId===context.actorPlayerId&&source.locked!==true&&source.isLocked!==true&&
          event?.type==="drive.checked"&&event.eventId&&event.checkKind==="drive"&&event.phase==="battle"&&event.timingWindow==="drive-check"&&
          event.actingPlayerId===context.actorPlayerId&&event.turnPlayerId===context.actorPlayerId&&event.sourceControllerPlayerId===context.actorPlayerId&&
          event.battleId&&attack?.battleId===event.battleId&&attack.attackerPlayerId===context.actorPlayerId&&attack.attackerSide===located.side&&
          event.sourceCardInstanceId===attack.attackerUid&&attack.attackerZone==="vanguard"&&match.side===located.side&&Number(match.phase)===5&&
          event.checkedCardInstanceId===event.cardInstanceId&&event.checkedCardInstanceId===event.subjectCardInstanceId&&
          event.previousLocation==="deck"&&event.currentLocation==="trigger"&&event.checkedCardTriggerType&&actualTrigger===String(event.checkedCardTriggerType).toLowerCase()&&
          check?.side===located.side&&check?.uid===event.checkedCardInstanceId&&check?.checkKind==="drive"&&check?.battleId===event.battleId&&
          checked&&checkedDefinition?.trigger&&checked.ownerPlayerId===context.actorPlayerId&&checked.controllerPlayerId===context.actorPlayerId&&
          (!player.deck.length||player.deck.at(-1)?.ownerPlayerId===context.actorPlayerId));
      },
      apply(step, context) {
        const player=context.player,source=context.source,top=player.deck.at(-1);
        if(!top)return null;
        if(top.ownerPlayerId!==context.actorPlayerId||player.equipGauges.some(card=>card?.uid===top.uid))return false;
        const [gauge]=player.deck.splice(player.deck.length-1,1);
        gauge.zone="equip-gauge";gauge.circle=null;gauge.faceUp=false;gauge.faceDown=true;gauge.rested=false;
        gauge.controllerPlayerId=gauge.ownerPlayerId;gauge.attachedToInstanceId=source.uid;
        player.equipGauges.push(gauge);
        context.emitEvent?.({type:"card.moved",actingPlayerId:context.actorPlayerId,turnPlayerId:context.actorPlayerId,
          sourceCardInstanceId:source.uid,sourceOwnerPlayerId:source.ownerPlayerId,sourceControllerPlayerId:context.actorPlayerId,
          sourceAbilityId:context.ability?.id||null,abilitySourceInstanceId:source.uid,abilitySourceOwnerPlayerId:source.ownerPlayerId,
          abilitySourceControllerPlayerId:context.actorPlayerId,abilitySourceLocation:context.abilitySourceLocation||null,
          cardInstanceId:gauge.uid,subjectCardInstanceId:gauge.uid,subjectOwnerPlayerId:gauge.ownerPlayerId,
          subjectControllerPlayerId:gauge.controllerPlayerId,previousLocation:"deck",currentLocation:"equip-gauge",
          targetCardInstanceIds:[source.uid],targetLocation:"equip-gauge",attachedToInstanceId:source.uid,
          reason:"card-attached-as-equip-gauge",phase:"battle",timingWindow:"ability-resolution",battleId:context.triggerEvent?.battleId||null});
        return gauge.uid;
      }
    }),
    "place-circle-marker": Object.freeze({
      validate(step, context) { const zone = String(context.circleZone || ""), rearIndex = ({ "rear-left": 0, "rear-right": 1, "rear-back-left": 2, "rear-back-center": 3, "rear-back-right": 4 })[zone], accel = zone.match(/^accel-(\d+)$/), validConfiguration = step.markerType === "Treasures" && JSON.stringify(step.circleTypes) === JSON.stringify(["vanguard","rear-guard"]) || step.markerType === "Dragontree" && JSON.stringify(step.circleTypes) === JSON.stringify(["rear-guard"]), circleType = zone === "vanguard" ? "vanguard" : rearIndex != null || accel ? "rear-guard" : null, zoneExists = zone === "vanguard" ? Boolean(context.player?.vanguard) : rearIndex != null ? rearIndex < (context.player?.rear || []).length : Boolean(accel && Number(accel[1]) <= Number(context.player?.accelZones || 0)); return step.target === "chosen-controller-circle" && validConfiguration && step.circleTypes.includes(circleType) && zoneExists && context.player?.playerId === context.actorPlayerId && !(context.player.giftZones || []).some(marker => marker?.zone === zone && marker?.type === step.markerType); },
      apply(step, context) { context.player.giftZones ||= []; context.player.giftZones.push({ type: step.markerType, zone: context.circleZone }); context.emitEvent?.({ type: "circle.marker_placed", controllerSide: context.side, controllerPlayerId: context.actorPlayerId, targetLocation: context.circleZone, markerType: step.markerType }); return true; }
    }),
    "stride-source-from-g-zone": Object.freeze({
      validate(step, context) {
        const match = context?.match, player = context?.player, source = context?.source;
        const opponent = Object.values(match?.players || {}).find(candidate => candidate && candidate !== player);
        const grade = card => Number(context?.cardDefinitionForInstance?.(card)?.grade ?? card?.grade ?? -1);
        const startGrade = Number(match?.turnStartGrades?.[context?.side] ?? -1);
        const sourceCount = (player?.gZone || []).filter(card => card?.uid === source?.uid).length;
        const heartCards = (player?.vanguard?.strideHearts || (player?.vanguard?.strideHeart ? [player.vanguard.strideHeart] : [])).filter(Boolean);
        const priorVanguard = player?.vanguard;
        const eligibleHeart = Boolean(priorVanguard?.uid && [...heartCards, priorVanguard].some(card => card?.gDeckCard !== true && card?.gGuardian !== true));
        const rules = context?.cardDefinitionForInstance?.(source) || {};
        return step.target === "source" && step.requireFaceDown === true && Boolean(match && player && source?.uid) &&
          sourceCount === 1 && source.faceUp === false && String(rules.type || source.type || "").toLowerCase() === "g unit" &&
          source.ownerPlayerId === context.actorPlayerId && source.controllerPlayerId === context.actorPlayerId &&
          player.playerId === context.actorPlayerId && Number(match.phase) === 3 && match.side === context.side &&
          match.stridePerformed !== true && !match.pendingAttack && !match.pendingAbility && !match.pendingTrigger &&
          grade(player.vanguard) >= 3 && (grade(opponent?.vanguard) >= 3 || startGrade >= 3) && eligibleHeart;
      },
      apply(step, context) {
        const player = context.player, match = context.match, source = context.source;
        const previousVanguard = player.vanguard;
        const hearts = (previousVanguard.strideHearts || (previousVanguard.strideHeart ? [previousVanguard.strideHeart] : [])).map(card => ({ ...card }));
        const previousHeart = { ...previousVanguard };
        delete previousHeart.strideHeart;
        delete previousHeart.strideHearts;
        hearts.push(previousHeart);
        const heart = hearts.find(card => card?.gDeckCard !== true && card?.gGuardian !== true);
        if (!heart) return false;
        const strideIndex = player.gZone.findIndex(card => card?.uid === source.uid);
        if (strideIndex < 0 || player.gZone.filter(card => card?.uid === source.uid).length !== 1) return false;
        const [striddenCard] = player.gZone.splice(strideIndex, 1);
        const stridden = { ...striddenCard, faceUp: true, rested: Boolean(previousVanguard.rested), circle: "vanguard", strideHeart: heart, strideHearts: hearts };
        player.vanguard = stridden;
        match.stridePerformed = true;
        for (const uid of context.costSelections?.discard || []) {
          const discarded = player.drop.find(card => card?.uid === uid);
          if (!discarded) return false;
          context.emitEvent?.({ type: "card.discarded", cardInstanceId: uid, subjectCardInstanceId: uid,
            subjectOwnerPlayerId: discarded.ownerPlayerId, subjectControllerPlayerId: discarded.controllerPlayerId,
            previousLocation: "hand", currentLocation: "drop", discardReason: "ability-cost", timingWindow: "stride-cost" });
        }
        context.emitEvent?.({ type: "card.placed", cardInstanceId: stridden.uid, previousLocation: "g-zone", currentLocation: "vanguard", circle: "vanguard", timingWindow: "stride-ability" });
        context.emitEvent?.({ type: "card.stridden", cardInstanceId: stridden.uid, previousLocation: "g-zone", currentLocation: "vanguard", circle: "vanguard", timingWindow: "stride-ability", isGUnitStride: true,
          strideSourceControllerPlayerId: context.actorPlayerId,
          strideSources: [{ cardInstanceId: previousVanguard.uid, ownerPlayerId: previousVanguard.ownerPlayerId || context.actorPlayerId, controllerPlayerId: previousVanguard.controllerPlayerId || context.actorPlayerId, locationAtTrigger: "vanguard" }] });
        return { striddenCardInstanceId: stridden.uid, heartCardInstanceId: heart.uid };
      }
    }),
    "flip-same-name-g-zone-face-up": Object.freeze({
      validate(step, context) {
        const player=context?.player, source=context?.source, uid=context?.effectUid;
        if(step.target!=="selected-g-zone-card"||step.requireFaceDown!==true||!player||!source?.uid||typeof uid!=="string"||uid===source.uid||!Array.isArray(player.gZone))return false;
        const copies=player.gZone.filter(card=>card?.uid===uid),selected=copies.length===1?copies[0]:null;
        const sourceDefinition=context.cardDefinitionForInstance?.(source),selectedDefinition=selected&&context.cardDefinitionForInstance?.(selected);
        return Boolean(selected&&selected.faceUp===false&&selected.gDeckCard===true&&selected.ownerPlayerId===context.actorPlayerId&&selected.controllerPlayerId===context.actorPlayerId&&
          String(selectedDefinition?.type||selected.type||"").toLowerCase()==="g unit"&&sourceDefinition&&selectedDefinition&&
          cardsShareName(sourceDefinition,selectedDefinition,{leftLocation:"g-zone",rightLocation:"g-zone"}));
      },
      apply(step, context) {
        const player=context.player,card=player?.gZone?.find(item=>item?.uid===context.effectUid);
        if(!card||card.faceUp!==false)return false;
        card.faceUp=true;
        context.emitEvent?.({type:"characteristic.changed",cardInstanceId:card.uid,sourceCardInstanceId:context.source?.uid||null,
          sourceOwnerPlayerId:context.source?.ownerPlayerId||context.actorPlayerId,sourceControllerPlayerId:context.actorPlayerId,
          subjectCardInstanceId:card.uid,subjectOwnerPlayerId:card.ownerPlayerId||context.actorPlayerId,subjectControllerPlayerId:card.controllerPlayerId||context.actorPlayerId,
          previousLocation:"g-zone",currentLocation:"g-zone",reason:"g-zone-card-turned-face-up",before:{faceUp:false},after:{faceUp:true},timingWindow:"stride-ability-cost"});
        return true;
      }
    }),
    "grant-imaginary-gifts": Object.freeze({
      validate(step, context) {
        const player=context?.player,choices=context?.giftChoices;
        if(step.target!=="controller"||!Number.isInteger(Number(step.count))||Number(step.count)!==2||!(["Force","Accel"].includes(step.giftType))||!player||player.playerId!==context.actorPlayerId||!Array.isArray(choices)||choices.length!==2)return false;
        if(step.giftType==="Force"){
          const validZones=new Set([...(player.vanguard?["vanguard"]:[]),...["rear-left","rear-right","rear-back-left","rear-back-center","rear-back-right"].slice(0,(player.rear||[]).length),...Array.from({length:Number(player.accelZones||0)},(_,i)=>`accel-${i+1}`)]);
          return choices.every(choice=>choice&&["Force I","Force II"].includes(choice.type)&&validZones.has(choice.zone));
        }
        return choices.every(choice=>choice&&["Accel I","Accel II"].includes(choice.type)&&choice.zone==null);
      },
      apply(step, context) {
        const player=context.player,choices=context.giftChoices;
        player.giftZones||=[];player.accelTypes||=[];player.rear||=[];
        for(const choice of choices){
          if(step.giftType==="Force"){
            player.giftZones.push({type:choice.type,zone:choice.zone});
          }else{
            player.accelZones=Number(player.accelZones||0)+1;player.accelTypes.push(choice.type);player.rear.push(null);
          }
          player.gifts=Number(player.gifts||0)+1;
          context.emitEvent?.({type:"characteristic.changed",cardInstanceId:context.source?.uid||null,sourceCardInstanceId:context.source?.uid||null,
            sourceOwnerPlayerId:context.source?.ownerPlayerId||context.actorPlayerId,sourceControllerPlayerId:context.actorPlayerId,
            controllerSide:context.side,controllerPlayerId:context.actorPlayerId,reason:"imaginary-gift-acquired",giftType:choice.type,
            targetLocation:choice.zone||`accel-${player.accelZones}`,before:{gifts:player.gifts-1},after:{gifts:player.gifts,accelZones:Number(player.accelZones||0)}});
          if(step.giftType==="Accel"&&choice.type==="Accel II")EFFECT_HANDLERS.draw.apply({op:"draw",count:1},context);
        }
        return true;
      }
    }),
    "set-successful": Object.freeze({
      validate(step) { return step.target === "source" && positiveInteger(step.threshold); },
      apply(step, context) { context.source.successfulTurnKey = `${context.match.turn}:${context.match.side}`; context.emitEvent?.({ type: "unit.became_successful", cardInstanceId: context.source.uid, targetLocation: context.sourceCircle || context.sourceZone }); return true; }
    }),
    "associate-harmony-units": Object.freeze({
      validate(step,context){const source=context?.source,other=context?.eventSubjectUid?locateCardInstance(context.match,context.eventSubjectUid):null,located=source?.uid?locateCardInstance(context.match,source.uid):null;return step.target==="source-and-event-subject"&&step.duration==="turn"&&context.sourceInPlay===true&&context.harmonySameColumnAtTrigger===true&&Boolean(source?.uid)&&Boolean(other)&&Boolean(located)&&!other.ambiguous&&!located.ambiguous&&source.uid!==context.eventSubjectUid&&["vanguard","rear-guard"].includes(other.zone)&&["vanguard","rear-guard"].includes(located.zone)&&other.side===located.side&&other.controllerPlayerId===located.controllerPlayerId&&Boolean(context.harmonyTurnKey)},
      apply(step,context){const sourceWasInHarmony=isCardInHarmony(context.match,context.source.uid,context.harmonyTurnKey),otherWasInHarmony=isCardInHarmony(context.match,context.eventSubjectUid,context.harmonyTurnKey);if(!createHarmonyAssociation(context.match,context.source.uid,context.eventSubjectUid,context.harmonyTurnKey,true))return false;if(!sourceWasInHarmony)context.emitEvent?.({type:"unit.became_harmony",cardInstanceId:context.source.uid,controllerSide:context.side});if(!otherWasInHarmony)context.emitEvent?.({type:"unit.became_harmony",cardInstanceId:context.eventSubjectUid,controllerSide:context.side});return true}
    }),
    "modify-power": sourceModifierHandler("turnPowerBoost", "turnPowerExpiry", "power"),
    "source-power-per-count": Object.freeze({
      validate(step, context) {
        if (!isValidSourcePowerPerCountEffect(step)) return false;
        const source = context?.source, event = context?.triggerEvent, attack = context?.match?.pendingAttack;
        const located = source?.uid ? locateCardInstance(context.match, source.uid) : null;
        const actorPlayerId = context?.actorPlayerId;
        return context?.sourceInPlay === true && Boolean(source?.uid) && Boolean(located) && !located.ambiguous &&
          located.instance === source && located.zone === "rear-guard" && located.side === context.side &&
          located.controllerPlayerId === actorPlayerId && source.controllerPlayerId === actorPlayerId &&
          context.player?.playerId === actorPlayerId && context.match?.side === located.side &&
          event?.type === "unit.attacked" && event.phase === "battle" && event.timingWindow === "attack-declared" &&
          event.actingPlayerId === actorPlayerId && event.turnPlayerId === actorPlayerId &&
          event.sourceCardInstanceId === source.uid && event.subjectCardInstanceId === source.uid &&
          event.cardInstanceId === source.uid && (event.attackingCardInstanceIds || []).includes(source.uid) &&
          event.sourceOwnerPlayerId === located.ownerPlayerId && event.subjectOwnerPlayerId === located.ownerPlayerId &&
          event.sourceControllerPlayerId === actorPlayerId && event.subjectControllerPlayerId === actorPlayerId &&
          event.previousLocation === located.circle && event.currentLocation === located.circle &&
          Boolean(event.eventId && event.battleId && attack?.battleId === event.battleId) &&
          attack.attackerUid === source.uid && attack.attackerSide === located.side && attack.attackerPlayerId === actorPlayerId &&
          attack.attackerZone === located.circle && attack.defenderSide !== located.side &&
          Array.isArray(event.targetCardInstanceIds) && event.targetCardInstanceIds.length === 1 &&
          event.targetCardInstanceIds[0] === attack.targetUid;
      },
      apply(step, context) {
        const attack = context.match.pendingAttack, player = context.player;
        const opponent = Object.values(context.match.players || {}).find(candidate => candidate && candidate.playerId && candidate.playerId !== player?.playerId);
        let count = 0;
        if (step.countBy === "controller-rear-guards") count = (player.rear || []).filter(card => card && card.locked !== true && card.isLocked !== true).length;
        else if (step.countBy === "controller-drop") count = (player.drop || []).length;
        else if (step.countBy === "controller-soul") count = (player.soul || []).length;
        else if (step.countBy === "opponent-rear-guards") count = (opponent?.rear || []).filter(card => card && card.locked !== true && card.isLocked !== true).length;
        else if (step.countBy === "controller-set-orders") {
          count = (player.orders || []).filter(card => {
            if (!card || card.controllerPlayerId && card.controllerPlayerId !== player.playerId) return false;
            const definition = context.cardDefinitionForInstance?.(card);
            return /^\s*set order\b/i.test(String(definition?.type || card.type || card.cardType || card.orderType || ""));
          }).length;
        } else if (step.countBy === "opponent-open-rear-guards") {
          const rear = Array.isArray(opponent?.rear) ? opponent.rear : [];
          const accelZones = Math.max(0, Number.isInteger(Number(opponent?.accelZones)) ? Number(opponent.accelZones) : 0);
          const circleCount = Math.max(5 + accelZones, rear.length);
          for (let index = 0; index < circleCount; index++) if (!rear[index]) count++;
        }
        const amount = Math.floor(count / Number(step.divisor)) * Number(step.amountPerCount);
        const before = Number(attack.power || 0);
        attack.power = before + amount;
        if (amount) context.emitEvent?.({
          type: "characteristic.changed", cardInstanceId: context.source.uid,
          controllerSide: context.side, controllerPlayerId: context.actorPlayerId,
          targetLocation: context.sourceCircle || context.sourceZone, reason: "power-modified",
          before: { power: before }, after: { power: attack.power }, battleId: attack.battleId
        });
        return amount;
      }
    }),
    "grant-temporary-boost": Object.freeze({
      validate(step,context){
        if(step.duration!=="turn"||typeof context.actorPlayerId!=="string"||context.source?.controllerPlayerId!==context.actorPlayerId)return false;
        if(step.target==="source"){
          const circle=String(context.sourceCircle||context.sourceZone||"");
          return context.sourceInPlay===true&&/^(?:rear-(?:left|right|back-left|back-center|back-right)|accel-\d+)$/i.test(circle);
        }
        return step.target==="chosen"&&context.targetInPlay===true&&Boolean(context.target?.uid)&&context.target.uid!==context.source?.uid&&context.targetControllerPlayerId===context.actorPlayerId&&matchesTargetFilter(step.targetFilter||{},context);
      },
      apply(step,context){const target=step.target==="chosen"?context.target:context.source;if(!target)return false;if(target.temporaryBoostAbility!==true)target.temporaryBoostAbilityPrevious=target.boostAbility===true;target.boostAbility=true;target.temporaryBoostAbility=true;target.temporaryBoostAbilityExpiry=context.actorPlayerId;return true;}
    }),
      "modify-power-target": Object.freeze({
      validate(step, context) { if(step.optionalTarget===true&&context?.optionalNoTarget===true)return step.target==="chosen"&&positiveInteger(step.amount)&&step.duration==="turn"&&!context.target;if(step.noOpIfNoLegalTargets&&context?.noLegalTarget===true)return ["chosen","boosted-unit"].includes(step.target)&&positiveInteger(step.amount)&&step.duration==="turn";return ["chosen","boosted-unit"].includes(step.target) && positiveInteger(step.amount) && ["turn","battle"].includes(step.duration) && Boolean(context?.target) && context.targetInPlay === true && matchesTargetFilter(step.targetFilter || {}, context) && (step.duration !== "battle" || context.match?.pendingAttack?.attackerUid === context.target.uid); },
      apply(step, context) { if(step.optionalTarget===true&&context?.optionalNoTarget===true)return 0;if(step.noOpIfNoLegalTargets&&context?.noLegalTarget===true)return 0;const attack=context.match?.pendingAttack,battleTarget=attack?.attackerUid===context.target.uid,beforePower=step.duration==="battle"&&battleTarget?Number(attack.power||0):Number(context.target.power||0)+Number(context.target.powerBoost||0)+Number(context.target.turnPowerBoost||0);if(step.duration==="battle"){attack.power=Number(attack.power||0)+Number(step.amount);}else{context.target.turnPowerBoost=Number(context.target.turnPowerBoost||0)+Number(step.amount);context.target.turnPowerExpiry=context.actorPlayerId||context.player?.playerId||context.side;if(battleTarget)attack.power=Number(attack.power||0)+Number(step.amount);}const afterPower=step.duration==="battle"||battleTarget?Number(attack?.power||beforePower):Number(context.target.power||0)+Number(context.target.powerBoost||0)+Number(context.target.turnPowerBoost||0);context.emitEvent?.({type:"characteristic.changed",cardInstanceId:context.target.uid,targetLocation:context.targetZone||context.target.circle||null,reason:"power-modified",before:{power:beforePower},after:{power:afterPower},battleId:attack?.battleId||null});return true; }
    }),
    "modify-critical": sourceModifierHandler("turnCriticalBoost", "turnCriticalExpiry", "critical"),
    "g-guardian-grade-three-replacement-choice": Object.freeze({
      validate(step,context){const choice=step.choices?.find(item=>item.id===context.effectChoice);return step.target==="controller"&&Array.isArray(step.choices)&&step.choices.length===2&&Boolean(choice)&&Boolean(context.match?.pendingAttack?.battleId)&&context.match.pendingAttack.defenderSide===context.side&&context.match.pendingAttack.battleId===context.battleId&&Boolean(context.target?.uid)&&context.targetInPlay===true&&matchesTargetFilter(choice.targetFilter||{},context)},
      apply(step,context){const choice=step.choices.find(item=>item.id===context.effectChoice),target=context.target;if(!choice||!target)return false;if(choice.id==="vanguard-power"){target.turnPowerBoost=Number(target.turnPowerBoost||0)+Number(choice.amount);target.turnPowerExpiry=context.actorPlayerId||context.player?.playerId||context.side;if(context.match.pendingAttack?.attackerUid===target.uid)context.match.pendingAttack.power=Number(context.match.pendingAttack.power||0)+Number(choice.amount);return true}if(choice.id==="opponent-critical"){target.battleCriticalBoost=Number(target.battleCriticalBoost||0)+Number(choice.amount);target.battleCriticalExpiryBattleId=context.battleId;if(context.match.pendingAttack?.attackerUid===target.uid)context.match.pendingAttack.critical=Math.max(1,Number(context.match.pendingAttack.critical||1)+Number(choice.amount));return true}return false}
    }),
    "modify-drive": sourceModifierHandler("turnDriveBoost", "turnDriveExpiry", "driveChecksRemaining"),
    "modify-drive-target": Object.freeze({
      validate(step,context){const attack=context?.match?.pendingAttack;return step.target==="attacking-vanguard"&&positiveInteger(step.amount)&&step.duration==="battle"&&Boolean(attack)&&context.player?.vanguard?.uid===attack.attackerUid&&attack.attackerZone==="vanguard";},
      apply(step,context){const attack=context.match.pendingAttack;attack.driveChecksRemaining=Number(attack.driveChecksRemaining||0)+Number(step.amount);attack.maxDriveChecks=Number(attack.maxDriveChecks||0)+Number(step.amount);attack.awaitingDrive=true;attack.driveChecksComplete=false;return true;}
    }),
    draw: Object.freeze({
      validate(step, context) { return positiveInteger(step.count) && Array.isArray(context?.player?.deck) && Array.isArray(context?.player?.hand); },
      apply(step, context) { const drawn=[];for(let i=0;i<Number(step.count)&&context.player.deck.length;i++){const card=context.player.deck.pop();if(!card)break;drawn.push(card);}context.player.hand.push(...drawn);for(const card of drawn)context.emitEvent?.({type:"card.drawn",cardInstanceId:card.uid});if(context.player.deck.length===0)context.effectDeckOut={side:context.side||null,playerId:context.player?.playerId||context.actorPlayerId||null,requested:Number(step.count),drawn:drawn.length};return drawn.length; }
    }),
    "counter-charge": Object.freeze({
      validate(step, context) { const ids=context.selectedDamageUids||[],damage=context.player?.damage||[],available=damage.filter(card=>card?.faceDown),expected=Math.min(Number(step.count),available.length);return positiveInteger(step.count)&&Array.isArray(ids)&&new Set(ids).size===ids.length&&ids.length===expected&&ids.every(uid=>available.some(card=>card.uid===uid)); },
      apply(step, context) { const ids=new Set(context.selectedDamageUids);for(const card of context.player.damage)if(ids.has(card.uid))card.faceDown=false;return ids.size; }
    }),
    "counter-charge-up-to": Object.freeze({
      validate(step, context) { const ids=context.selectedDamageUids||[],damage=context.player?.damage||[],available=damage.filter(card=>card?.faceDown),maximum=Math.min(Number(step.count),available.length);return step.target==="controller"&&positiveInteger(step.count)&&Array.isArray(ids)&&new Set(ids).size===ids.length&&ids.length<=maximum&&ids.every(uid=>available.some(card=>card.uid===uid)); },
      apply(step, context) { const ids=new Set(context.selectedDamageUids||[]);for(const card of context.player.damage)if(ids.has(card.uid))card.faceDown=false;return ids.size; }
    }),
    "conditional-counter-charge": Object.freeze({
      validate(step,context){return step.target==="controller"&&positiveInteger(step.count)&&step.condition?.type==="controller-drop-has-card-name"&&typeof step.condition.cardName==="string"&&step.condition.cardName.trim().length>0&&Array.isArray(context.player?.drop)&&Array.isArray(context.player?.damage)&&typeof context.cardDefinitionForInstance==="function"},
      apply(step,context){const present=context.player.drop.some(card=>cardHasName(context.cardDefinitionForInstance(card),step.condition.cardName));if(!present)return 0;let charged=0;for(const card of context.player.damage){if(charged>=Number(step.count))break;if(card?.faceDown){card.faceDown=false;charged++}}return charged}
    }),
    "soul-charge": Object.freeze({
      validate(step, context) { return positiveInteger(step.count)&&Array.isArray(context.player?.deck)&&Array.isArray(context.player?.soul); },
      apply(step, context) { const cards=[];for(let i=0;i<Number(step.count)&&context.player.deck.length;i++){const card=context.player.deck.pop();if(!card)break;card.zone="soul";card.circle=null;card.position=null;card.faceUp=true;card.faceDown=false;if(context.player.playerId)card.controllerPlayerId=context.player.playerId;cards.push(card);}context.player.soul.push(...cards);for(const card of cards)context.emitEvent?.({type:"card.moved",cardInstanceId:card.uid,controllerPlayerId:context.player.playerId||context.actorPlayerId||null,previousLocation:"deck",currentLocation:"soul",reason:"soul-charge"});if(context.player.deck.length===0)context.effectDeckOut={side:context.side||null,playerId:context.player?.playerId||context.actorPlayerId||null,reason:"deck-empty-after-soul-charge"};return cards.length; }
    }),
    "energy-charge": Object.freeze({
      validate(step, context) {
        return step.target === "controller" && positiveInteger(step.count) && Boolean(context.player) &&
          context.player.playerId === context.actorPlayerId;
      },
      apply(step, context) {
        const player = context.player;
        const hasEnergyGenerator = context.hasEnergyGenerator === true || (player.crests || []).some(crest =>
          /energy generator/i.test(String(context.cardDefinitionForInstance?.(crest)?.name || crest?.crestName || crest?.cardName || crest?.name || "")));
        if (!hasEnergyGenerator) return 0;
        const before = Math.min(10, Math.max(0, Math.floor(Number(player.energy) || 0)));
        player.energy = Math.min(10, before + Number(step.count));
        return player.energy - before;
      }
    }),
    "soul-charge-and-return-source-to-deck": Object.freeze({
      validate(step, context) {
        const source=context?.source, player=context?.player, ownerId=source?.ownerPlayerId;
        const owner=ownerId?Object.values(context?.match?.players||{}).find(candidate=>candidate?.playerId===ownerId):player;
        const sourceIndex=Array.isArray(player?.rear)?player.rear.findIndex(card=>card?.uid===source?.uid):-1;
        return step.target==="source"&&step.count===1&&step.shuffle===true&&Boolean(source?.uid)&&Boolean(source?.controllerPlayerId)&&source.controllerPlayerId===context.actorPlayerId&&
          context.sourceInPlay===true&&context.sourceZone&&/^(?:rear-(?:left|right|back-left|back-center|back-right)|accel-\d+)$/.test(String(context.sourceZone))&&
          sourceIndex>=0&&player?.rear[sourceIndex]===source&&owner&&Array.isArray(owner.deck)&&Array.isArray(player.soul)&&typeof context.shuffleDeck==="function";
      },
      apply(_step, context) {
        const source=context.source, player=context.player, sourceIndex=player.rear.findIndex(card=>card?.uid===source.uid);
        if(sourceIndex<0||player.rear[sourceIndex]!==source)return false;
        if(!player.deck.length)return 0;
        const charged=player.deck.pop();
        if(!charged)return 0;
        player.soul.push(charged);
        context.emitEvent?.({type:"card.moved",cardInstanceId:charged.uid,controllerSide:context.side,previousLocation:"deck",currentLocation:"soul",reason:"soul-charge"});
        const ownerId=source.ownerPlayerId||player.playerId,owner=Object.values(context.match?.players||{}).find(candidate=>candidate?.playerId===ownerId)||player;
        player.rear[sourceIndex]=null;
        source.zone="deck";source.circle=null;delete source.position;source.faceUp=false;source.rested=false;source.locked=false;source.isLocked=false;source.controllerPlayerId=owner.playerId||ownerId;
        owner.deck.push(source);context.shuffleDeck(owner.deck);
        context.emitEvent?.({type:"card.moved",cardInstanceId:source.uid,controllerSide:context.side,previousLocation:context.sourceZone,currentLocation:"deck",destinationPlayerId:owner.playerId||ownerId,reason:"ability-return-source-to-owner-deck"});
        return 1;
      }
    }),
    "counter-charge-and-return-source-to-deck": Object.freeze({
      validate(step, context) {
        const source=context?.source,player=context?.player,ownerId=source?.ownerPlayerId;
        const owner=ownerId?Object.values(context?.match?.players||{}).find(candidate=>candidate?.playerId===ownerId):null;
        const sourceIndex=Array.isArray(player?.rear)?player.rear.findIndex(card=>card?.uid===source?.uid):-1;
        const chosen=context?.selectedDamageUids||[],faceDown=(player?.damage||[]).filter(card=>card?.faceDown);
        return step.target==="source"&&step.count===1&&step.shuffle===true&&chosen.length===1&&new Set(chosen).size===1&&faceDown.some(card=>card.uid===chosen[0])&&
          Boolean(source?.uid&&source.controllerPlayerId===context.actorPlayerId&&context.sourceInPlay===true&&context.sourceZone&&/^(?:rear-(?:left|right|back-left|back-center|back-right)|accel-\d+)$/.test(String(context.sourceZone)))&&
          sourceIndex>=0&&player.rear[sourceIndex]===source&&owner&&Array.isArray(owner.deck)&&typeof context.shuffleDeck==="function";
      },
      apply(_step, context) {
        const source=context.source,player=context.player,selected=new Set(context.selectedDamageUids||[]),owner=Object.values(context.match.players||{}).find(candidate=>candidate?.playerId===source.ownerPlayerId);
        const sourceIndex=player.rear.findIndex(card=>card?.uid===source.uid),damage=player.damage.find(card=>selected.has(card?.uid));
        if(sourceIndex<0||player.rear[sourceIndex]!==source||!damage?.faceDown||!owner||!Array.isArray(owner.deck))return false;
        damage.faceDown=false;
        player.rear[sourceIndex]=null;
        source.zone="deck";source.circle=null;delete source.position;source.faceUp=false;source.rested=false;source.locked=false;source.isLocked=false;source.controllerPlayerId=owner.playerId;
        owner.deck.push(source);context.shuffleDeck(owner.deck);
        context.emitEvent?.({type:"card.moved",cardInstanceId:source.uid,controllerSide:context.side,previousLocation:context.sourceZone,currentLocation:"deck",destinationPlayerId:owner.playerId,reason:"ability-return-source-to-owner-deck"});
        return 1;
      }
    }),
    "g-guardian-discard-charge-choice": Object.freeze({
      validate(step, context) {
        const player=context.player,source=context.source,targetUid=context.effectUid,choice=context.chargeChoice,drop=player?.drop||[],bound=player?.bind||[];
        if(step.target!=="controller"||!["counter-charge","soul-charge"].includes(choice)||!Array.isArray(player?.deck)||!Array.isArray(player?.damage)||!Array.isArray(player?.soul)||!Array.isArray(player?.bind))return false;
        const sourceInDrop=drop.some(card=>card?.uid===source?.uid),targetInDrop=drop.some(card=>card?.uid===targetUid&&card.uid!==source?.uid),sourceBound=bound.some(card=>card?.uid===source?.uid),targetBound=bound.some(card=>card?.uid===targetUid&&card.uid!==source?.uid);
        if(!(sourceInDrop&&targetInDrop)&&!(sourceBound&&targetBound))return false;
        const target=(sourceInDrop?drop:bound).find(card=>card?.uid===targetUid);
        if(!target||typeof context.cardDefinitionForInstance!=="function"||String(context.cardDefinitionForInstance(target)?.trigger||"").toLowerCase()!=="heal")return false;
        const ids=context.selectedDamageUids||[],faceDown=player.damage.filter(card=>card?.faceDown),needed=choice==="counter-charge"?Math.min(1,faceDown.length):0;
        return Array.isArray(ids)&&new Set(ids).size===ids.length&&ids.length===needed&&ids.every(uid=>faceDown.some(card=>card.uid===uid));
      },
      apply(_step,context) {
        if(context.chargeChoice==="counter-charge"){const ids=new Set(context.selectedDamageUids||[]);for(const card of context.player.damage)if(ids.has(card.uid))card.faceDown=false;return ids.size}
        const card=context.player.deck.pop();if(!card)return 0;context.player.soul.push(card);context.emitEvent?.({type:"card.moved",cardInstanceId:card.uid,controllerSide:context.side,previousLocation:"deck",currentLocation:"soul"});return 1;
      }
    }),
    "set-blazing": Object.freeze({validate(step,context){return step.target==="vanguard"&&context.turnSide===context.side&&Number(context.controllerRearGuards)>Number(context.opponentRearGuards)&&Boolean(context.player?.vanguard?.uid)},apply(step,context){context.player.vanguard.blazing=true;context.player.vanguard.blazingExpiry=context.player.playerId||context.side;return true}}),
    "set-hollowed": Object.freeze({validate(step,context){return step.target==="source"&&context.sourceInPlay===true&&/^(?:rear-|accel-)/i.test(String(context.sourceZone||""))&&Boolean(context.source?.uid)&&context.player?.playerId===context.sidePlayerId},apply(step,context){context.source.hollowed=true;context.source.hollowedExpiry=context.player.playerId;return true}}),
    "set-charging": Object.freeze({validate(step,context){return step.target==="source"&&context.sourceInPlay===true&&/^(?:rear-|accel-)/i.test(String(context.sourceZone||""))&&Boolean(context.source?.uid)&&context.player?.playerId===context.sidePlayerId},apply(step,context){context.source.charging=true;context.source.chargingExpiry=context.player.playerId;return true}}),
    "deck-to-damage": Object.freeze({
      validate(step, context) { return step.target === "controller" && positiveInteger(step.count) && Array.isArray(context?.player?.deck) && Array.isArray(context?.player?.damage); },
      apply(step, context) { const cards=[];for(let i=0;i<Number(step.count)&&context.player.deck.length;i++){const card=context.player.deck.pop();card.faceDown=false;context.player.damage.push(card);cards.push(card);}for(const card of cards)context.emitEvent?.({type:"card.damage_moved",cardInstanceId:card.uid,controllerSide:context.side,previousLocation:"deck",currentLocation:"damage"});return cards.length; }
    }),
    "schedule-damage-return-at-turn-end": Object.freeze({
      validate(step, context) { return step.target === "controller" && step.due === "end-phase-start" && Boolean(context.match) && typeof context.eventId === "string" && Boolean(context.eventId) && typeof context.sourceAbilityId === "string" && Boolean(context.source?.uid) && Boolean(context.player?.playerId); },
      apply(_step, context) { context.match.scheduledEffects ||= []; const id = `${context.eventId}:${context.source.uid}:${context.sourceAbilityId}`; if (context.match.scheduledEffects.some(item => item?.id === id)) return false; context.match.scheduledEffects.push({ id, kind: "return-chosen-damage-to-deck", sourceCardInstanceId: context.source.uid, sourceCardId: String(context.source.cardId), sourceOwnerPlayerId: context.source.ownerPlayerId || context.player.playerId, sourceAbilityId: context.sourceAbilityId, abilitySourceLocation: context.abilitySourceLocation || null, controllerPlayerId: context.player.playerId, turn: Number(context.turnId), status: "scheduled" }); return id; }
    }),
    "schedule-boosted-battle-end-source-soul-draw": Object.freeze({
      validate(step, context) {
        const event=context.triggerEvent,attack=context.match?.pendingAttack,source=context.source;
        return step.target==="source"&&step.due==="battle-close-step"&&context.sourceInPlay===true&&
          event?.type==="unit.boosted"&&Boolean(event.eventId)&&Boolean(event.battleId)&&
          event.sourceCardInstanceId===source?.uid&&event.subjectCardInstanceId===source?.uid&&event.boosterCardInstanceId===source?.uid&&
          event.boostedCardInstanceId===attack?.attackerUid&&attack?.battleId===event.battleId&&attack?.boostUid===source?.uid&&
          attack?.attackerSide===context.side&&context.player?.playerId===context.actorPlayerId&&source?.controllerPlayerId===context.actorPlayerId&&
          /^rear-(?:left|right|back-left|back-center|back-right)$|^accel-\d+$/.test(String(context.sourceCircle||""))&&
          Boolean(context.match)&&Boolean(context.sourceAbilityId);
      },
      apply(_step, context) {
        context.match.scheduledEffects||=[];
        const event=context.triggerEvent,id=`${event.eventId}:${context.source.uid}:${context.sourceAbilityId}:battle-end-soul-draw`;
        const prior=context.match.scheduledEffects.find(item=>item?.id===id);
        if(prior)return prior.kind==="boosted-battle-end-source-soul-draw"?id:false;
        context.match.scheduledEffects.push({id,kind:"boosted-battle-end-source-soul-draw",sourceCardInstanceId:context.source.uid,
          sourceCardId:String(context.source.cardId),sourceOwnerPlayerId:context.source.ownerPlayerId||context.player.playerId,
          controllerPlayerId:context.player.playerId,sourceCircle:context.sourceCircle,sourceAbilityId:context.sourceAbilityId,
          abilitySourceLocation:context.abilitySourceLocation||null,battleId:event.battleId,turn:Number(context.turnId),
          boostedCardInstanceId:event.boostedCardInstanceId,status:"scheduled"});
        return id;
      }
    }),
    "schedule-source-return-to-deck-at-turn-end": Object.freeze({
      validate(step, context) {
        const attack = context.match?.pendingAttack, source = context.source;
        return step.target === "source" && step.due === "end-phase-start" && step.shuffle === true && context.sourceInPlay === true &&
          /^(?:rear-(?:left|right|back-left|back-center|back-right)|accel-\d+)$/.test(String(context.sourceCircle || "")) &&
          Boolean(context.match) && typeof context.eventId === "string" && Boolean(context.eventId) && typeof context.sourceAbilityId === "string" &&
          Boolean(source?.uid && source.cardId && source.controllerPlayerId === context.actorPlayerId && context.player?.playerId === context.actorPlayerId) &&
          Boolean(attack?.battleId && attack.battleId === context.battleId && attack.boostUid === source.uid && attack.attackerSide === context.side);
      },
      apply(_step, context) {
        context.match.scheduledEffects ||= [];
        const id = `${context.eventId}:${context.source.uid}:${context.sourceAbilityId}`;
        const prior = context.match.scheduledEffects.find(item => item?.id === id);
        if (prior) return prior.kind === "return-boosting-source-to-deck" ? id : false;
        context.match.scheduledEffects.push({
          id, kind: "return-boosting-source-to-deck", sourceCardInstanceId: context.source.uid,
          sourceCardId: String(context.source.cardId), sourceOwnerPlayerId: context.source.ownerPlayerId || context.player.playerId,
          controllerPlayerId: context.player.playerId, sourceCircle: context.sourceCircle, sourceAbilityId: context.sourceAbilityId,
          abilitySourceLocation: context.abilitySourceLocation || null,
          battleId: context.battleId, turn: Number(context.turnId), status: "scheduled"
        });
        return id;
      }
    }),
    "return-chosen-damage-to-deck": Object.freeze({
      validate(step, context) { return step.target === "controller" && step.shuffle === true && typeof context.effectUid === "string" && Boolean(context.match?.players?.[context.side]?.damage?.some(card => card?.uid === context.effectUid)) && Array.isArray(context.player?.damage) && Array.isArray(context.player?.deck) && typeof context.shuffleDeck === "function"; },
      apply(_step, context) { const index = context.player.damage.findIndex(card => card?.uid === context.effectUid); if (index < 0) return false; const [card] = context.player.damage.splice(index, 1); context.player.deck.push(card); context.shuffleDeck(context.player.deck); context.emitEvent?.({ type: "card.moved", cardInstanceId: card.uid, controllerSide: context.side, previousLocation: "damage", currentLocation: "deck", reason: "delayed-damage-return" }); return card.uid; }
    }),
    "return-trigger-discard-to-hand": Object.freeze({
      validate(step,context) {
        const event=context.triggerEvent,source=context.source,player=context.player,uid=event?.subjectCardInstanceId||event?.cardInstanceId;
        const sourceInLegalZone=Boolean(source?.uid&&(player?.rear||[]).some(card=>card?.uid===source.uid)||(player?.drop||[]).some(card=>card?.uid===source?.uid));
        const sourceBound=Boolean(context.sourceBindCostPaid===true&&(player?.bind||[]).some(card=>card?.uid===source?.uid));
        return step.target==="event-discarded-card"&&Boolean(context.eventId)&&event?.eventId===context.eventId&&event?.type==="card.discarded"&&
          event.previousLocation==="hand"&&event.currentLocation==="drop"&&event.actingPlayerId===context.actorPlayerId&&event.turnPlayerId===context.actorPlayerId&&
          event.sourceControllerPlayerId===context.actorPlayerId&&event.subjectControllerPlayerId===context.actorPlayerId&&event.sourceOwnerPlayerId===context.actorPlayerId&&event.subjectOwnerPlayerId===context.actorPlayerId&&
          typeof uid==="string"&&uid!==source?.uid&&context.effectUid===uid&&Array.isArray(player?.drop)&&player.drop.some(card=>card?.uid===uid&&card?.ownerPlayerId===context.actorPlayerId&&card?.controllerPlayerId===context.actorPlayerId)&&
          Boolean(sourceBound||(!context.sourceBindCostPaid&&sourceInLegalZone&&context.source?.controllerPlayerId===context.actorPlayerId&&context.source?.ownerPlayerId===context.actorPlayerId));
      },
      apply(_step,context) {
        if(context.sourceBindCostPaid!==true)return false;
        const uid=context.triggerEvent?.subjectCardInstanceId||context.triggerEvent?.cardInstanceId,index=context.player.drop.findIndex(card=>card?.uid===uid);
        if(index<0)return false;const [card]=context.player.drop.splice(index,1);context.player.hand.push(card);
        context.emitEvent?.({type:"card.moved",cardInstanceId:card.uid,controllerSide:context.side,previousLocation:"drop",currentLocation:"hand",reason:"discard-trigger-return"});return card.uid;
      }
    }),
    "modify-shield-source": Object.freeze({
      validate(step,context) { const attack=context.match?.pendingAttack;return step.target==="source"&&step.duration==="battle"&&positiveInteger(step.amount)&&context.player?.guardCircle?.some(card=>card?.uid===context.source?.uid)&&attack?.defenderSide===context.side&&attack?.battleId===context.battleId&&Array.isArray(attack.guardCards)&&attack.guardCards.some(card=>card?.uid===context.source.uid); },
      apply(step,context) { const attack=context.match.pendingAttack;context.source.battleShieldBoost=Number(context.source.battleShieldBoost||0)+Number(step.amount);context.source.battleShieldExpiryBattleId=attack.battleId;attack.targetPower+=Number(step.amount);return true; }
    }),
    "grant-battle-gc-retire-to-soul": Object.freeze({
      validate(step,context) { const attack=context.match?.pendingAttack,playerId=context.player?.playerId;return step.target==="source"&&step.duration==="battle"&&step.abilityText==="AUTO: When this unit is retired from GC, you may put this card into soul."&&Boolean(context.source?.uid)&&Boolean(context.battleId)&&attack?.battleId===context.battleId&&attack?.defenderSide===context.side&&context.match?.players?.[context.side]===context.player&&context.source?.controllerPlayerId===playerId&&(context.player?.giftZones||[]).some(marker=>marker?.type==="Dragontree"&&/^(?:rear-|accel-)/.test(String(marker.zone||"")))&&context.player?.guardCircle?.some(card=>card?.uid===context.source.uid)&&attack.guardCards?.some(card=>card?.uid===context.source.uid); },
      apply(_step,context) { context.source.gcDragontreeRetireToSoulBattleId=context.battleId;return true; }
    }),
    "grant-vanguard-break-ride-ability": Object.freeze({
      validate(step, context) {
        const event=context.triggerEvent,source=context.source,match=context.match,spec=getBreakRideSpec(step.parentCardId);
        if(!spec||step.target!=="controller"||Number(step.amount)!==10000||String(step.parentAbilityId)!==`${step.parentCardId}:0`||source?.cardId!==step.parentCardId||!event?.eventId||event.type!=="card.ridden")return false;
        const old=locateCardInstance(match,source.uid),riderUid=event.sourceCardInstanceId,rider=riderUid&&locateCardInstance(match,riderUid),controllerId=context.actorPlayerId||context.player?.playerId;
        const clans=instance=>{const card=typeof context.cardDefinitionForInstance==="function"?context.cardDefinitionForInstance(instance):null;return[card?.clan,...(card?.clans||[])].filter(Boolean).map(value=>String(value).trim().toLowerCase())};
        return Boolean(old&&!old.ambiguous&&old.zone==="soul"&&old.controllerPlayerId===controllerId&&rider&&!rider.ambiguous&&rider.zone==="vanguard"&&rider.instance.uid===match.players?.[rider.side]?.vanguard?.uid&&rider.controllerPlayerId===controllerId&&rider.side===context.side&&event.actingPlayerId===controllerId&&event.turnPlayerId===controllerId&&event.targetLocation==="vanguard"&&event.targetCurrentLocation==="soul"&&event.targetPreviousLocation==="vanguard"&&(event.targetCardInstanceIds||[]).includes(source.uid)&&Number(context.player?.damage?.length||0)>=4&&clans(rider.instance).includes(spec.clan.toLowerCase())&&match.players?.[context.side]===context.player);
      },
      apply(step, context) {
        const event=context.triggerEvent,rider=locateCardInstance(context.match,event.sourceCardInstanceId),spec=getBreakRideSpec(step.parentCardId);
        if(!rider||rider.ambiguous||!spec)return false;
        const instance=rider.instance,player=context.match.players[rider.side],turn=Number(context.match.turn||0),controllerId=context.actorPlayerId||player.playerId;
        instance.turnPowerBoost=Number(instance.turnPowerBoost||0)+10000;instance.turnPowerExpiry=controllerId;
        const grants=instance.temporaryGrantedAbilities||=[];
        if(!grants.some(grant=>grant?.grantId===event.eventId))grants.push({grantId:event.eventId,parentCardId:step.parentCardId,parentAbilityId:step.parentAbilityId,parentInstanceId:context.source.uid,riderInstanceId:instance.uid,controllerPlayerId:controllerId,turnId:turn});
        context.emitEvent?.({type:"characteristic.changed",cardInstanceId:instance.uid,targetLocation:"vanguard",reason:"break-ride-power",before:{power:Number(instance.power||0)+Number(instance.powerBoost||0)+Number(instance.turnPowerBoost||0)-10000},after:{power:Number(instance.power||0)+Number(instance.powerBoost||0)+Number(instance.turnPowerBoost||0)}});
        return true;
      }
    }),
    "stand-clan-rearguards": Object.freeze({
      validate(step, context) { return step.target==="controller"&&typeof step.clan==="string"&&Boolean(step.clan.trim())&&context.player?.playerId===(context.actorPlayerId||context.player?.playerId)&&Array.isArray(context.player?.rear)&&typeof context.cardDefinitionForInstance==="function"; },
      apply(step, context) { const turnKey=`${Number(context.match?.turn||0)}:${context.actorPlayerId||context.player.playerId}`;for(let i=0;i<context.player.rear.length;i++){const unit=context.player.rear[i];if(!unit)continue;const card=context.cardDefinitionForInstance(unit),clans=[card?.clan,...(card?.clans||[])].filter(Boolean).map(value=>String(value).toLowerCase());if(!clans.includes(step.clan.toLowerCase())||unit.rested!==true)continue;unit.rested=false;unit.position="stand";unit.stoodTurnKey=turnKey;context.emitEvent?.({type:"unit.stood",cardInstanceId:unit.uid,controllerSide:context.side,controllerPlayerId:context.actorPlayerId||context.player.playerId,targetLocation:i<5?["rear-left","rear-right","rear-back-left","rear-back-center","rear-back-right"][i]:`accel-${i-4}`,reason:"ability"});}return true; }
    }),
    "return-clan-rearguards-and-call-up-to-two": Object.freeze({
      validate(step, context) {
        const player=context.player,selected=context.callCardUids,zones=context.callZoneByUid,available=player?.rear||[],zoneNames=["rear-left","rear-right","rear-back-left","rear-back-center","rear-back-right",...Array.from({length:player?.accelZones||0},(_,i)=>`accel-${i+1}`)];
        if(step.target!=="controller"||step.destination!=="rear-guard"||step.position!=="stand"||step.maximum!==2||typeof step.clan!=="string"||!step.clan.trim()||!Array.isArray(selected)||selected.length>2||new Set(selected).size!==selected.length||!zones||typeof zones!=="object"||Array.isArray(zones)||!Array.isArray(player?.hand)||typeof context.cardDefinitionForInstance!=="function"||player?.playerId!==(context.actorPlayerId||player?.playerId))return false;
        const clanMatch=card=>{const values=[card?.clan,...(card?.clans||[])].filter(Boolean).map(value=>String(value).toLowerCase());return values.includes(step.clan.toLowerCase())&&/\bunit\b/i.test(String(card?.type||"Unit"))};
        const actorId=context.actorPlayerId||player?.playerId;
        const returning=new Set(available.filter(Boolean).filter(unit=>clanMatch(context.cardDefinitionForInstance(unit))&&(!unit.controllerPlayerId||unit.controllerPlayerId===actorId)).map(unit=>unit.uid));
        const chosen=selected.map(uid=>player.hand.find(card=>card?.uid===uid)||available.find(card=>card?.uid===uid&&returning.has(uid)&&(!card.ownerPlayerId||card.ownerPlayerId===actorId))).filter(Boolean);
        if(chosen.length!==selected.length||chosen.some(card=>!clanMatch(context.cardDefinitionForInstance(card))||card.ownerPlayerId&&card.ownerPlayerId!==actorId||card.controllerPlayerId&&card.controllerPlayerId!==actorId))return false;
        const zoneKeys=Object.keys(zones);if(zoneKeys.length!==selected.length||zoneKeys.some(uid=>!selected.includes(uid))||new Set(Object.values(zones)).size!==Object.values(zones).length)return false;
        return selected.every(uid=>{const index=zoneNames.indexOf(zones[uid]);return index>=0&&index<available.length&&(!available[index]||returning.has(available[index].uid));});
      },
      apply(step, context) {
        const player=context.player,actorId=context.actorPlayerId||player.playerId,clan=step.clan.toLowerCase(),clanMatch=card=>[card?.clan,...(card?.clans||[])].filter(Boolean).some(value=>String(value).toLowerCase()===clan),returned=[];
        for(let i=0;i<player.rear.length;i++){const unit=player.rear[i];if(!unit||unit.controllerPlayerId&&unit.controllerPlayerId!==actorId||!clanMatch(context.cardDefinitionForInstance(unit)))continue;player.rear[i]=null;const ownerId=unit.ownerPlayerId||actorId,owner=Object.values(context.match?.players||{}).find(candidate=>candidate?.playerId===ownerId)||player;unit.zone="hand";unit.circle=null;unit.rested=false;unit.position="stand";unit.controllerPlayerId=owner.playerId||ownerId;(owner.hand||=([])).push(unit);returned.push(unit);context.emitEvent?.({type:"card.moved",cardInstanceId:unit.uid,controllerSide:context.side,controllerPlayerId:actorId,destinationPlayerId:owner.playerId||ownerId,previousLocation:"rear-guard",currentLocation:"hand",reason:"ability"});}
        const zoneNames=["rear-left","rear-right","rear-back-left","rear-back-center","rear-back-right",...Array.from({length:player.accelZones||0},(_,i)=>`accel-${i+1}`)],called=[];
        for(const uid of context.callCardUids||[]){const index=player.hand.findIndex(card=>card?.uid===uid),zoneIndex=zoneNames.indexOf(context.callZoneByUid?.[uid]);if(index<0||zoneIndex<0||zoneIndex>=player.rear.length||player.rear[zoneIndex])return false;const [unit]=player.hand.splice(index,1);unit.zone="rear-guard";unit.circle=zoneNames[zoneIndex];unit.position="stand";unit.rested=false;unit.locked=false;unit.faceUp=true;unit.controllerPlayerId=unit.controllerPlayerId||player.playerId;player.rear[zoneIndex]=unit;called.push(unit);context.emitEvent?.({type:"card.moved",cardInstanceId:unit.uid,controllerSide:context.side,controllerPlayerId:context.actorPlayerId||player.playerId,previousLocation:"hand",currentLocation:"rear-guard",circle:zoneNames[zoneIndex],reason:"ability"});context.emitEvent?.({type:"card.placed",cardInstanceId:unit.uid,controllerSide:context.side,previousLocation:"hand",currentLocation:"rear-guard",circle:zoneNames[zoneIndex],position:"stand"});}
        return{returned:returned.map(unit=>unit.uid),called:called.map(unit=>unit.uid)};
      }
    }),
    "pacifica-soul-cycle": Object.freeze({
      validate(step, context) {
        const player=context.player,source=context.source,costUid=context.effectUid,targetUid=context.targetUid,definitionFor= context.cardDefinitionForInstance;
        const actorId=context.actorPlayerId||player?.playerId;
        if(step.target!=="controller"||step.requiredName!=="Top Idol, Pacifica"||step.returnClan!=="Bermuda Triangle"||!source?.uid||source.cardId!=="cfa-1954"||context.sourceZone!=="soul"||!Array.isArray(player?.soul)||!Array.isArray(player?.rear)||!Array.isArray(player?.hand)||typeof definitionFor!=="function"||player.playerId!==actorId||source.controllerPlayerId!==actorId||source.ownerPlayerId&&source.ownerPlayerId!==actorId||!player.soul.some(card=>card?.uid===source.uid))return false;
        const cost=player.rear.find(card=>card?.uid===costUid),costDef=cost&&definitionFor(cost),validName=cost&&cardHasName(costDef,step.requiredName,{location:"rear-guard"});
        if(!validName||cost.controllerPlayerId&&cost.controllerPlayerId!==actorId||cost.ownerPlayerId&&cost.ownerPlayerId!==actorId)return false;
        if(targetUid==null)return true;
        const target=player.rear.find(card=>card?.uid===targetUid),targetDef=target&&definitionFor(target),clans=[targetDef?.clan,...(targetDef?.clans||[])].filter(Boolean).map(value=>String(value).toLowerCase());
        return Boolean(target&&target.uid!==costUid&&clans.includes(step.returnClan.toLowerCase())&&(!target.controllerPlayerId||target.controllerPlayerId===actorId)&&(!target.ownerPlayerId||target.ownerPlayerId===actorId));
      },
      apply(step, context) {
        const player=context.player,source=context.source,actorId=context.actorPlayerId||player.playerId,costIndex=player.rear.findIndex(card=>card?.uid===context.effectUid),soulIndex=player.soul.findIndex(card=>card?.uid===source.uid);if(costIndex<0||soulIndex<0)return false;
        const cost=player.rear[costIndex],costCircle=cost.circle||(["rear-left","rear-right","rear-back-left","rear-back-center","rear-back-right"][costIndex]||`accel-${costIndex-4}`);player.rear[costIndex]=null;cost.zone="soul";cost.circle=null;cost.rested=false;cost.position="stand";player.soul.push(cost);context.emitEvent?.({type:"card.moved",cardInstanceId:cost.uid,controllerSide:context.side,controllerPlayerId:actorId,previousLocation:"rear-guard",currentLocation:"soul",circle:costCircle,reason:"ability-cost"});
        const sourceIndex=player.soul.findIndex(card=>card?.uid===source.uid);if(sourceIndex<0)return false;player.soul.splice(sourceIndex,1);source.zone="hand";source.circle=null;source.rested=false;source.position="stand";source.controllerPlayerId=actorId;player.hand.push(source);context.emitEvent?.({type:"card.moved",cardInstanceId:source.uid,controllerSide:context.side,controllerPlayerId:actorId,previousLocation:"soul",currentLocation:"hand",reason:"ability"});
        if(context.targetUid){const index=player.rear.findIndex(card=>card?.uid===context.targetUid);if(index<0)return false;const target=player.rear[index],circle=target.circle||(["rear-left","rear-right","rear-back-left","rear-back-center","rear-back-right"][index]||`accel-${index-4}`);player.rear[index]=null;target.zone="hand";target.circle=null;target.rested=false;target.position="stand";target.controllerPlayerId=actorId;player.hand.push(target);context.emitEvent?.({type:"card.moved",cardInstanceId:target.uid,controllerSide:context.side,controllerPlayerId:actorId,previousLocation:"rear-guard",currentLocation:"hand",circle,reason:"ability"});}
        return true;
      }
    }),
    "move-rearguard-to-guardian-bind-instead": Object.freeze({
      validate(step, context) {
        const attack=context.match?.pendingAttack,source=context.source,target=context.target,player=context.player;
        if(step.target!=="chosen"||step.destination!=="guardian"||step.duration!=="battle"||step.replacement!=="bind-instead-of-retiring"||
          JSON.stringify(step.targetFilter)!==JSON.stringify({controller:"source-controller",cardType:"unit",zone:"rear-guard",notBeingAttacked:true})||
          !attack?.battleId||attack.battleId!==context.battleId||attack.defenderSide!==context.side||context.match?.players?.[context.side]!==player||
          !source?.uid||source.controllerPlayerId!==context.actorPlayerId||!player?.orders?.some(card=>card?.uid===source.uid)||source.faceUp===false||source.faceDown===true||
          !target?.uid||target.uid===attack.targetUid||!context.targetInPlay||context.targetControllerPlayerId!==context.actorPlayerId||!Array.isArray(player.rear)||!Array.isArray(player.guardCircle)||!Array.isArray(attack.guardCards)||
          !Number.isFinite(Number(attack.targetPower))||typeof context.shieldValueForInstance!=="function"||typeof context.cardDefinitionForInstance!=="function")return false;
        const located=locateCardInstance(context.match,target.uid),definition=context.cardDefinitionForInstance(target),rearIndex=player.rear.findIndex(card=>card?.uid===target.uid);
        if(!located||located.ambiguous||located.side!==context.side||located.zone!=="rear-guard"||located.controllerPlayerId!==context.actorPlayerId||rearIndex<0||player.rear[rearIndex]!==target||
          target.locked===true||target.isLocked===true||!(/\bunit\b/i.test(String(definition?.type||"")))||attack.guardCards.some(card=>card?.uid===target.uid))return false;
        return matchesTargetFilter(step.targetFilter,{source,target,targetCard:definition,targetZone:located.circle||located.zone,targetPlayer:player,sourceControllerPlayerId:context.actorPlayerId,targetControllerPlayerId:located.controllerPlayerId,opponentPlayerId:context.match.players?.[attack.attackerSide]?.playerId,isBeingAttacked:target.uid===attack.targetUid});
      },
      apply(_step,context) {
        const attack=context.match.pendingAttack,player=context.player,target=context.target,index=player.rear.findIndex(card=>card?.uid===target?.uid);
        if(index<0||player.rear[index]!==target||attack?.battleId!==context.battleId||attack.guardCards.some(card=>card?.uid===target.uid))return false;
        const previousLocation=target.circle||["rear-left","rear-right","rear-back-left","rear-back-center","rear-back-right"][index]||`accel-${index-4}`;
        const beforePower=Number(attack.targetPower||0),shield=Number(context.shieldValueForInstance(target,"rear-guard"));
        if(!Number.isFinite(shield)||shield<0)return false;
        player.rear[index]=null;target.zone="guardian";target.circle="guardian";target.position="stand";target.rested=false;target.faceUp=true;
        target.gcBindInsteadOfRetireBattleId=attack.battleId;target.gcBindInsteadOfRetireAbilitySourceUid=context.source.uid;
        player.guardCircle.push(target);attack.guardCards.push(target);attack.targetPower=beforePower+shield;
        context.emitEvent?.({type:"card.placed",sourceCardInstanceId:target.uid,sourceOwnerPlayerId:target.ownerPlayerId||context.actorPlayerId,sourceControllerPlayerId:target.controllerPlayerId||context.actorPlayerId,cardInstanceId:target.uid,subjectCardInstanceId:target.uid,subjectOwnerPlayerId:target.ownerPlayerId||context.actorPlayerId,subjectControllerPlayerId:target.controllerPlayerId||context.actorPlayerId,previousLocation,currentLocation:"guardian",circle:"guardian",targetCardInstanceIds:[attack.targetUid],targetLocation:attack.targetZone,attackingUnitInstanceId:attack.attackerUid,boosterCardInstanceId:attack.boostUid||null,battleId:attack.battleId,phase:"battle",timingWindow:"effect-guardian-call",before:{location:previousLocation,targetPower:beforePower},after:{location:"guardian",targetPower:attack.targetPower}});
        return {guardianCardInstanceId:target.uid,shieldAdded:shield};
      }
    }),
    "call-top-to-guardian": Object.freeze({
      validate(step, context) { const attack=context.match?.pendingAttack;if(step.target!=="controller"||step.destination!=="guardian"||step.position!=="rest"||!Number.isInteger(Number(step.count))||Number(step.count)<1||Number(step.count)>10||!Array.isArray(context.player?.deck)||!Array.isArray(context.player?.guardCircle)||!Array.isArray(attack?.guardCards)||attack.defenderSide!==context.side||context.match?.players?.[context.side]!==context.player||typeof context.shieldValueForInstance!=="function"||typeof context.cardDefinitionForInstance!=="function")return false;const cards=context.player.deck.slice(-Math.min(Number(step.count),context.player.deck.length));return cards.every(card=>{const definition=context.cardDefinitionForInstance(card),shield=context.shieldValueForInstance(card);return Boolean(definition)&&/\bunit\b/i.test(String(definition.type||""))&&Number.isFinite(Number(definition.shield))&&Number.isFinite(Number(shield))}); },
      apply(step, context) { const attack=context.match.pendingAttack,cards=context.player.deck.splice(-Math.min(Number(step.count),context.player.deck.length)).reverse();for(const card of cards){card.zone="guardian";card.circle="guardian";card.position="rest";card.rested=true;card.faceUp=true;context.player.guardCircle.push(card);attack.guardCards.push(card);attack.targetPower+=Number(context.shieldValueForInstance(card)||0);context.emitEvent?.({type:"card.placed",cardInstanceId:card.uid,controllerSide:context.side,previousLocation:"deck",currentLocation:"guardian",position:"rest"});}return cards.length; }
    }),
    "call-filtered-top-to-guardian-drop": Object.freeze({
      validate(step,context){const attack=context.match?.pendingAttack;if(step.target!=="controller"||step.count!==5||step.destination!=="guardian"||step.position!=="rest"||step.remainder!=="drop"||typeof step.filter?.clan!=="string"||!step.filter.clan.trim()||!Array.isArray(context.player?.deck)||!Array.isArray(context.player?.guardCircle)||!Array.isArray(context.player?.drop)||!Array.isArray(attack?.guardCards)||attack.defenderSide!==context.side||context.match?.players?.[context.side]!==context.player||typeof context.shieldValueForInstance!=="function"||typeof context.cardDefinitionForInstance!=="function")return false;const cards=context.player.deck.slice(-Math.min(5,context.player.deck.length));return cards.filter(card=>{const def=context.cardDefinitionForInstance(card),clans=[def?.clan,...(def?.clans||[])].filter(Boolean).map(value=>String(value).toLocaleLowerCase());return clans.includes(step.filter.clan.toLocaleLowerCase())}).every(card=>{const def=context.cardDefinitionForInstance(card),shield=context.shieldValueForInstance(card);return Boolean(def&&/\bunit\b/i.test(String(def.type||""))&&Number.isFinite(Number(def.shield))&&Number.isFinite(Number(shield)))});},
      apply(step,context){const attack=context.match.pendingAttack,cards=context.player.deck.splice(-Math.min(5,context.player.deck.length)).reverse();for(const card of cards){const def=context.cardDefinitionForInstance(card),clans=[def?.clan,...(def?.clans||[])].filter(Boolean).map(value=>String(value).toLocaleLowerCase()),matches=clans.includes(step.filter.clan.toLocaleLowerCase());if(matches){card.zone="guardian";card.circle="guardian";card.position="rest";card.rested=true;card.faceUp=true;context.player.guardCircle.push(card);attack.guardCards.push(card);attack.targetPower+=Number(context.shieldValueForInstance(card)||0);context.emitEvent?.({type:"card.placed",cardInstanceId:card.uid,controllerSide:context.side,previousLocation:"deck",currentLocation:"guardian",position:"rest"})}else{context.player.drop.push(card);context.emitEvent?.({type:"card.moved",cardInstanceId:card.uid,controllerSide:context.side,previousLocation:"deck",currentLocation:"drop",reason:"guardian-clan-reveal"})}}return cards.length}
    }),
    "call-drop-trigger-to-guardian": Object.freeze({
      validate(step, context) {
        const attack=context.match?.pendingAttack,card=context.selectedCard,drop=context.player?.drop||[];
        if(step.target!=="controller"||step.destination!=="guardian"||step.position!=="rest"||step.filter?.cardType!=="unit"||step.filter?.triggerUnit!==true||step.filter?.excludeOverTrigger!==true||!Array.isArray(context.player?.drop)||!Array.isArray(context.player?.guardCircle)||!Array.isArray(attack?.guardCards)||attack.defenderSide!==context.side||context.match?.players?.[context.side]!==context.player||typeof context.shieldValueForInstance!=="function"||typeof context.cardDefinitionForInstance!=="function")return false;
        const legal=drop.filter(item=>isTriggerUnit(item,context.cardDefinitionForInstance)&&(!item.ownerPlayerId||item.ownerPlayerId===context.player?.playerId)&&(!item.controllerPlayerId||item.controllerPlayerId===context.player?.playerId));
        if(!legal.length)return card==null;
        if(!card?.uid||!legal.some(item=>item.uid===card.uid)||card.ownerPlayerId&&card.ownerPlayerId!==context.player?.playerId||card.controllerPlayerId&&card.controllerPlayerId!==context.player?.playerId)return false;
        const definition=context.cardDefinitionForInstance(card),shield=context.shieldValueForInstance(card);
        return Boolean(definition)&&/\b(?:unit|trigger)\b/i.test(String(definition.type||""))&&isTriggerUnit(card,context.cardDefinitionForInstance)&&Number.isFinite(Number(shield));
      },
      apply(_step,context) {
        const card=context.selectedCard;if(!card)return true;
        const index=context.player.drop.findIndex(item=>item?.uid===card.uid&&(!item.ownerPlayerId||item.ownerPlayerId===context.player?.playerId)&&(!item.controllerPlayerId||item.controllerPlayerId===context.player?.playerId));if(index<0)return false;
        const [called]=context.player.drop.splice(index,1),attack=context.match.pendingAttack;
        called.zone="guardian";called.circle="guardian";called.position="rest";called.rested=true;called.faceUp=true;
        context.player.guardCircle.push(called);attack.guardCards.push(called);attack.targetPower+=Number(context.shieldValueForInstance(called)||0);
        context.emitEvent?.({type:"card.placed",cardInstanceId:called.uid,controllerSide:context.side,previousLocation:"drop",currentLocation:"guardian",circle:"guardian",position:"rest",battleId:attack.battleId,timingWindow:"effect-guardian-call"});
        return called;
      }
    }),
    "reorder-deck-card": Object.freeze({
      validate(step, context) {
        const deck = context.player?.deck;
        if (step.target !== "chosen" || step.destination !== "player-choice" || !Array.isArray(deck)) return false;
        if (!deck.length) return step.allowEmptyDeck === true && context.selectedCard == null && context.deckDestination == null;
        if (!context.selectedCard || !deck.some(card => card.uid === context.selectedCard.uid) || !["top", "bottom"].includes(context.deckDestination)) return false;
        return step.requireTopCard !== true || deck.at(-1)?.uid === context.selectedCard.uid;
      },
      apply(step, context) {
        if (!context.player?.deck?.length && step.allowEmptyDeck === true) return 0;
        const index=context.player.deck.findIndex(card=>card.uid===context.selectedCard?.uid);if(index<0)return false;const [card]=context.player.deck.splice(index,1);if(context.deckDestination==="top")context.player.deck.push(card);else context.player.deck.unshift(card);context.emitEvent?.({type:"card.moved",cardInstanceId:card.uid,previousLocation:"deck",currentLocation:"deck"});return true;
      }
    }),
    "put-chosen-normal-drop-to-deck-bottom": Object.freeze({
      validate(step, context) {
        if (step.target !== "chosen" || step.destination !== "deck-bottom" || step.optionalTarget !== true ||
            step.filter?.cardType !== "normal-unit" || step.filter?.excludeSentinel !== true ||
            context.match?.players?.[context.side] !== context.player || !Array.isArray(context.player?.drop) ||
            !Array.isArray(context.player?.deck) || typeof context.cardDefinitionForInstance !== "function") return false;
        const eligible = context.player.drop.filter(card => {
          const definition = context.cardDefinitionForInstance(card);
          const normalUnit = definition && String(definition.type || "").toLowerCase() === "unit" &&
            !String(definition.trigger || card.triggerType || card.trigger || "").trim();
          return normalUnit && (!card.ownerPlayerId || card.ownerPlayerId === context.actorPlayerId) &&
            !cardHasAbilityKeyword(definition, "Sentinel");
        });
        if (context.optionalNoTarget === true) return context.effectUid == null;
        if (context.effectUid == null) return true;
        return eligible.some(card => card.uid === context.effectUid);
      },
      apply(_step, context) {
        if (context.optionalNoTarget === true || context.effectUid == null) return 0;
        const index = context.player.drop.findIndex(card => card?.uid === context.effectUid);
        if (index < 0) return false;
        const [card] = context.player.drop.splice(index, 1);
        card.zone = "deck"; card.circle = null; card.position = null; card.faceUp = false; card.rested = false;
        context.player.deck.unshift(card);
        context.emitEvent?.({ type: "card.moved", cardInstanceId: card.uid, previousLocation: "drop", currentLocation: "deck", destinationPosition: "bottom", reason: "ability-put-on-bottom-deck" });
        return card.uid;
      }
    }),
    "call-checked-card-locked": Object.freeze({
      validate(step, context) {
        const zones=["rear-left","rear-right","rear-back-left","rear-back-center","rear-back-right",...Array.from({length:context.player?.accelZones||0},(_,i)=>`accel-${i+1}`)];
        const hasUsableCircle=zones.some((_,i)=>context.player?.rear?.[i]?.locked!==true);
        const card=context.checkedCard;
        if(step.target!=="checked-card"||step.position!=="locked"||!card?.uid||card.uid!==context.checkedCardInstanceId||!Array.isArray(context.player?.hand)||!Array.isArray(context.player?.rear)||!Array.isArray(context.player?.drop)||!context.player.hand.some(item=>item?.uid===card.uid))return false;
        if(!hasUsableCircle)return true;
        const index=zones.indexOf(context.callZone);
        return index>=0&&index<context.player.rear.length&&context.player.rear[index]?.locked!==true;
      },
      apply(_step, context) {
        const player=context.player,card=context.checkedCard;
        const zones=["rear-left","rear-right","rear-back-left","rear-back-center","rear-back-right",...Array.from({length:player.accelZones||0},(_,i)=>`accel-${i+1}`)];
        if(!zones.some((_,i)=>player.rear[i]?.locked!==true))return 0;
        const index=zones.indexOf(context.callZone),handIndex=player.hand.findIndex(item=>item?.uid===card.uid);
        if(index<0||index>=player.rear.length||player.rear[index]?.locked===true||handIndex<0)return false;
        player.hand.splice(handIndex,1);
        const displaced=player.rear[index];
        if(displaced){player.rear[index]=null;player.drop.push(normalizeRetiredRearGuard(displaced));context.emitEvent?.({type:"card.retired",cardInstanceId:displaced.uid,controllerSide:context.side,previousLocation:context.callZone,currentLocation:"drop"});}
        player.rear[index]={...card,rested:false,locked:true,zone:"rear-guard",circle:context.callZone};
        context.emitEvent?.({type:"card.placed",cardInstanceId:card.uid,controllerSide:context.side,previousLocation:"hand",currentLocation:context.callZone,position:"locked"});
        return true;
      }
    }),
    "call-source-from-drop-rested": Object.freeze({
      validate(step,context){
        const player=context.player,zones=["rear-left","rear-right","rear-back-left","rear-back-center","rear-back-right",...Array.from({length:player?.accelZones||0},(_,i)=>`accel-${i+1}`)],source=context.source,definition=source&&context.cardDefinitionForInstance?.(source);
        if(step.target!=="source"||!['rest','stand'].includes(step.position)||!source?.uid||!Array.isArray(player?.drop)||!Array.isArray(player?.rear)||!player.drop.some(card=>card?.uid===source.uid)||!definition||!/\b(?:unit|trigger)\b/i.test(String(definition.type||"")))return false;
        if(!zones.some((_,i)=>player.rear[i]?.locked!==true))return true;
        const index=zones.indexOf(context.callZone);return index>=0&&index<player.rear.length&&player.rear[index]?.locked!==true;
      },
      apply(_step,context){
        const player=context.player,source=context.source,zones=["rear-left","rear-right","rear-back-left","rear-back-center","rear-back-right",...Array.from({length:player.accelZones||0},(_,i)=>`accel-${i+1}`)];
        if(!zones.some((_,i)=>player.rear[i]?.locked!==true))return 0;
        const index=zones.indexOf(context.callZone),dropIndex=player.drop.findIndex(card=>card?.uid===source.uid);if(index<0||index>=player.rear.length||player.rear[index]?.locked===true||dropIndex<0)return false;
        player.drop.splice(dropIndex,1);const displaced=player.rear[index];if(displaced){player.rear[index]=null;player.drop.push(normalizeRetiredRearGuard(displaced));context.emitEvent?.({type:"card.retired",cardInstanceId:displaced.uid,controllerSide:context.side,previousLocation:context.callZone,currentLocation:"drop"})}
        const called={...source,rested:_step.position==="rest",position:_step.position,locked:false,isLocked:false,faceUp:true,zone:"rear-guard",circle:context.callZone};if(_step.cannotAttackTurnKeyWhenBattlePhase===true&&Number(context.match?.phase)===5)called.cannotAttackTurnKey=context.turnKey;player.rear[index]=called;context.emitEvent?.({type:"card.placed",cardInstanceId:source.uid,controllerSide:context.side,previousLocation:"drop",currentLocation:context.callZone,position:_step.position});return true;
      }
    }),
    "call-named-drop-card-to-rearguard": Object.freeze({
      validate(step,context){
        const player=context.player,card=context.selectedCard||player?.drop?.find(item=>item?.uid===context.effectUid),definition=card&&context.cardDefinitionForInstance?.(card),zones=["rear-left","rear-right","rear-back-left","rear-back-center","rear-back-right",...Array.from({length:player?.accelZones||0},(_,i)=>`accel-${i+1}`)],index=zones.indexOf(context.callZone),expectedName=String(step.cardName||"").trim();
        return step.target==="controller"&&step.destination==="rear-guard"&&step.position==="stand"&&step.requireOpenCircle===true&&Boolean(expectedName)&&Boolean(card?.uid)&&Boolean(definition)&&/\bunit\b/i.test(String(definition.type||""))&&String(definition.name||"").trim().toLocaleLowerCase()===expectedName.toLocaleLowerCase()&&
          card.ownerPlayerId===context.actorPlayerId&&(!card.controllerPlayerId||card.controllerPlayerId===context.actorPlayerId)&&Array.isArray(player?.drop)&&player.drop.some(item=>item?.uid===card.uid&&item===card)&&Array.isArray(player?.rear)&&index>=0&&index<player.rear.length&&player.rear[index]==null&&
          (!card.cardId||String(definition.id||card.cardId)===String(card.cardId));
      },
      apply(step,context){
        const player=context.player,card=context.selectedCard||player?.drop?.find(item=>item?.uid===context.effectUid),zones=["rear-left","rear-right","rear-back-left","rear-back-center","rear-back-right",...Array.from({length:player?.accelZones||0},(_,i)=>`accel-${i+1}`)],index=zones.indexOf(context.callZone);
        if(index<0||index>=player.rear.length||player.rear[index]!=null)return false;
        const dropIndex=player.drop.findIndex(item=>item===card&&item?.uid===context.effectUid);if(dropIndex<0)return false;
        player.drop.splice(dropIndex,1);card.zone="rear-guard";card.circle=context.callZone;card.rested=false;card.locked=false;card.isLocked=false;delete card.position;
        player.rear[index]=card;context.emitEvent?.({type:"card.placed",cardInstanceId:card.uid,controllerSide:context.side,previousLocation:"drop",currentLocation:context.callZone,circle:context.callZone,position:"stand"});return true;
      }
    }),
    "call-source-from-soul": Object.freeze({
      validate(step,context){const player=context.player,zones=["rear-left","rear-right","rear-back-left","rear-back-center","rear-back-right",...Array.from({length:player?.accelZones||0},(_,i)=>`accel-${i+1}`)],source=context.source,definition=source&&context.cardDefinitionForInstance?.(source),index=zones.indexOf(context.callZone),occupant=player?.rear?.[index];return step.target==="source"&&step.position==="stand"&&Boolean(source?.uid)&&Array.isArray(player?.soul)&&Array.isArray(player?.rear)&&player.soul.some(card=>card?.uid===source.uid)&&Boolean(definition)&&/\b(?:unit|trigger)\b/i.test(String(definition.type||""))&&index>=0&&index<player.rear.length&&occupant?.locked!==true&&occupant?.isLocked!==true&&(step.requireOpenCircle!==true||!occupant)},
      apply(step,context){const player=context.player,source=context.source,zones=["rear-left","rear-right","rear-back-left","rear-back-center","rear-back-right",...Array.from({length:player.accelZones||0},(_,i)=>`accel-${i+1}`)],index=zones.indexOf(context.callZone),soulIndex=player.soul.findIndex(card=>card?.uid===source.uid);if(index<0||index>=player.rear.length||player.rear[index]?.locked===true||player.rear[index]?.isLocked===true||step.requireOpenCircle===true&&player.rear[index]||soulIndex<0)return false;const displaced=player.rear[index];player.soul.splice(soulIndex,1);if(displaced){player.rear[index]=null;player.drop||=[];player.drop.push(normalizeRetiredRearGuard(displaced));context.emitEvent?.({type:"card.retired",cardInstanceId:displaced.uid,subjectCardInstanceId:displaced.uid,subjectOwnerPlayerId:displaced.ownerPlayerId||player.playerId||context.actorPlayerId||null,subjectControllerPlayerId:displaced.controllerPlayerId||player.playerId||context.actorPlayerId||null,controllerSide:context.side,previousLocation:context.callZone,currentLocation:"drop",circle:context.callZone,abilitySourceInstanceId:source.uid,reason:"call-replacement"});}player.rear[index]={...source,rested:false,locked:false,isLocked:false,zone:"rear-guard",circle:context.callZone};context.emitEvent?.({type:"card.placed",cardInstanceId:source.uid,controllerSide:context.side,previousLocation:"soul",currentLocation:context.callZone,position:"stand"});return true}
    }),
    "ride-revoldress-source-from-soul-rested": Object.freeze({
      validate(step, context) {
        const player=context.player, source=context.source, uid=context.effectUid;
        const target=(player?.soul||[]).find(card=>card?.uid===uid);
        const definition=target&&context.cardDefinitionForInstance?.(target);
        return step.target==="controller"&&step.rested===true&&Boolean(target&&source?.uid)&&
          player?.vanguard?.uid===source.uid&&Array.isArray(player.soul)&&Array.isArray(player.deck)&&
          typeof context.cardDefinitionForInstance==="function"&&definition?.hasRevolDress===true&&
          /\bunit\b/i.test(String(definition?.type||""))&&target.cannotBeRidden!==true&&
          (typeof context.canRideCard!=="function"||context.canRideCard(target,player.vanguard));
      },
      apply(_step,context) {
        const player=context.player, source=context.source, index=player.soul.findIndex(card=>card?.uid===context.effectUid);
        if(index<0||player.vanguard?.uid!==source.uid)return false;
        const rider=player.soul.splice(index,1)[0], previous=player.vanguard, riderDefinition=context.cardDefinitionForInstance?.(rider)||{}, previousDefinition=context.cardDefinitionForInstance?.(previous)||{}, previousRaces=cardDefinitionRaceValues(previousDefinition);
        previous.zone="soul";previous.circle=null;delete previous.position;
        player.soul.push(previous);
        player.vanguard={...rider,controllerPlayerId:player.playerId||context.actorPlayerId,rested:true,zone:"vanguard",circle:"vanguard"};
        if(Number(rider.grade)>=3)context.recordFightRide?.(player,{grade:Number(rider.grade)});
        context.emitEvent?.({type:"card.moved",cardInstanceId:previous.uid,previousLocation:"vanguard",currentLocation:"soul",reason:"revoldress-ride"});
        context.emitEvent?.({type:"card.ridden",cardInstanceId:rider.uid,subjectCardInstanceId:rider.uid,sourceCardName:riderDefinition.name||rider.cardName||null,sourceCardGrade:Number(riderDefinition.grade??rider.grade??-1),sourceCardClan:riderDefinition.clan||null,sourceCardClans:riderDefinition.clans||[],sourceCardText:riderDefinition.text||"",targetCardInstanceIds:[previous.uid],targetCardName:previousDefinition.name||previous.cardName||previous.name||null,targetCardGrade:Number(previousDefinition.grade??previous.grade??-1),targetCardRace:previousRaces[0]||null,targetCardRaces:previousRaces,targetOwnerPlayerId:previous.ownerPlayerId||player.playerId,targetControllerPlayerId:previous.controllerPlayerId||player.playerId,previousLocation:"soul",currentLocation:"vanguard",targetPreviousLocation:"vanguard",targetCurrentLocation:"soul",targetLocation:"vanguard",reason:"revoldress-ride"});
        context.emitEvent?.({type:"card.placed",cardInstanceId:rider.uid,subjectCardInstanceId:rider.uid,previousLocation:"soul",currentLocation:"vanguard",circle:"vanguard",position:"rest",reason:"revoldress-ride"});
        return true;
      }
    }),
    "call-checked-card-locked": Object.freeze({
      validate(step, context) {
        const zones=["rear-left","rear-right","rear-back-left","rear-back-center","rear-back-right",...Array.from({length:context.player?.accelZones||0},(_,i)=>`accel-${i+1}`)];
        const checked=context.checkedCard, index=zones.indexOf(context.callZone), hasOpenCircle=zones.some((_,i)=>!context.player?.rear?.[i]||context.player.rear[i]?.locked!==true);
        const inHand=Array.isArray(context.player?.hand)&&context.player.hand.some(card=>card?.uid===checked?.uid);
        const inPendingCheck=Boolean(context.checkedCardInTrigger===true&&context.match?.pendingCheckCard?.uid===checked?.uid&&context.match?.pendingCheckCard?.side===context.side&&context.player?.triggerZone?.some(card=>card?.uid===checked?.uid));
        if(step.target!=="checked-card"||step.position!=="locked"||!checked?.uid||checked.uid!==context.checkedCardInstanceId||!Array.isArray(context.player?.rear)||(!inHand&&!inPendingCheck))return false;
        if(!hasOpenCircle)return true;
        return index>=0&&index<context.player.rear.length&&context.player.rear[index]?.locked!==true;
      },
      apply(step, context) {
        const player=context.player,checked=context.checkedCard;
        if(!player.rear.some((_,i)=>i<(5+(player.accelZones||0))&&(!player.rear[i]||player.rear[i]?.locked!==true)))return 0;
        const zones=["rear-left","rear-right","rear-back-left","rear-back-center","rear-back-right",...Array.from({length:player.accelZones||0},(_,i)=>`accel-${i+1}`)],index=zones.indexOf(context.callZone);
        if(index<0||index>=player.rear.length||player.rear[index]?.locked===true)return false;
        const triggerIndex=context.checkedCardInTrigger===true?player.triggerZone?.findIndex(card=>card?.uid===checked.uid)??-1:-1;
        const handIndex=player.hand.findIndex(card=>card?.uid===checked.uid);
        if(triggerIndex>=0){player.triggerZone.splice(triggerIndex,1);if(context.match?.pendingCheckCard?.uid===checked.uid)context.match.pendingCheckCard=null}
        else {if(handIndex<0)return false;player.hand.splice(handIndex,1)}
        const displaced=player.rear[index];if(displaced){player.rear[index]=null;player.drop.push(normalizeRetiredRearGuard(displaced));context.emitEvent?.({type:"card.retired",cardInstanceId:displaced.uid,controllerSide:context.side,previousLocation:context.callZone,currentLocation:"drop"});}
        player.rear[index]={...checked,rested:false,locked:true,zone:"rear-guard",circle:context.callZone};
        context.emitEvent?.({type:"card.placed",cardInstanceId:checked.uid,controllerSide:context.side,previousLocation:triggerIndex>=0?"trigger":"hand",currentLocation:context.callZone,position:"locked"});
        return true;
      }
    }),
    "revelation-choice": Object.freeze({
      validate(step,context){return step.target==="controller"&&["soul","keep-top"].includes(context.effectChoice)&&Array.isArray(context.player?.deck)&&Array.isArray(context.player?.soul)&&(context.player.deck.at(-1)?.uid??null)===(context.revelationTopUid??null)&&(context.effectChoice!=="soul"||context.player.deck.length>0);},
      apply(_step,context){if(context.effectChoice!=="soul")return true;const card=context.player.deck.pop();if(!card)return false;context.player.soul.push(card);context.emitEvent?.({type:"card.moved",cardInstanceId:card.uid,controllerSide:context.side,previousLocation:"deck",currentLocation:"soul",reason:"revelation"});return true;}
    }),
    "rest-target": Object.freeze({
      validate(step,context){if(step.target!=="chosen"||step.targetFilter?.controller!=="source-controller"||step.targetFilter?.zone!=="rear-guard")return false;if(context.effectChoice!=="soul")return true;if(context.noLegalTarget===true&&!context.target)return step.noOpIfNoLegalTargets===true;return Boolean(context.target&&context.target.rested!==true&&context.targetInPlay&&matchesTargetFilter(step.targetFilter,context)&&Array.isArray(context.targetPlayer?.rear)&&context.targetPlayer.rear.some(card=>card?.uid===context.target.uid));},
      apply(_step,context){if(context.effectChoice!=="soul"||context.noLegalTarget===true&&!context.target)return true;if(!context.target||context.target.rested)return false;context.target.rested=true;context.emitEvent?.({type:"unit.rested",cardInstanceId:context.target.uid,controllerSide:context.targetSide,zone:context.targetZone});return true;}
    }),
    "engorge": Object.freeze({
      validate(step,context){const ids=context.engorgeTargetUids,player=context.player,attack=context.match?.pendingAttack;if(step.target!=="source"||!context.source?.uid||context.sourceInPlay!==true||!Array.isArray(ids)||!ids.length||new Set(ids).size!==ids.length||!Array.isArray(player?.rear)||!attack||attack.attackerUid!==context.source.uid||attack.attackerSide!==context.side)return false;return ids.every(uid=>uid!==context.source.uid&&player.rear.some(card=>card?.uid===uid));},
      apply(_step,context){const player=context.player,ids=new Set(context.engorgeTargetUids),turnOwner=player.playerId||context.side;let retired=0;for(let index=0;index<player.rear.length;index++){const card=player.rear[index];if(!card||!ids.has(card.uid))continue;player.rear[index]=null;player.drop.push(card);retired++;context.emitEvent?.({type:"card.retired",cardInstanceId:card.uid,controllerSide:context.side,previousLocation:context.engorgeTargetZones?.[card.uid]||`rear-${index}`,currentLocation:"drop",reason:"engorge",abilitySourceInstanceId:context.source.uid});}if(!retired)return false;context.source.engorged=true;context.source.engorgedExpiry=turnOwner;context.source.engorgeRetiredCount=Number(context.source.engorgeRetiredCount||0)+retired;context.source.engorgeRetiredCountExpiry=turnOwner;context.emitEvent?.({type:"unit.became_engorged",cardInstanceId:context.source.uid,controllerSide:context.side,retiredCount:retired,totalRetiredCount:context.source.engorgeRetiredCount});return true;}
    }),
    "stand-target": Object.freeze({
      validate(step, context) { if(context.noLegalTarget===true&&!context.target)return step.target==="chosen"&&step.noOpIfNoLegalTargets===true;return step.target === "chosen" && Boolean(context.target && context.targetInPlay && (context.target.rested === true || step.allowAlreadyStanding === true)) && matchesTargetFilter(step.targetFilter || {}, context); },
      apply(step, context) { if(context.noLegalTarget===true&&!context.target)return true;if(!context.target)return false;if(context.target.rested!==true)return step.allowAlreadyStanding===true;context.target.rested=false;context.target.position="stand";context.target.stoodTurnKey=`${Number(context.match?.turn||0)}:${context.targetControllerPlayerId||context.actorPlayerId||context.targetSide||context.side}`;context.emitEvent?.({type:"unit.stood",cardInstanceId:context.target.uid,controllerSide:context.targetSide,controllerPlayerId:context.targetControllerPlayerId||null,zone:context.targetZone});return true; }
    }),
    "unlock-target": Object.freeze({
      validate(step,context){const player=context.targetPlayer,uid=context.target?.uid;return step.target==="chosen"&&Boolean(uid&&context.targetInPlay&&context.target?.locked===true&&matchesTargetFilter(step.targetFilter||{},context))&&Boolean(player?.vanguard?.uid===uid||(player?.rear||[]).some(card=>card?.uid===uid));},
      apply(_step,context){if(context.target?.locked!==true)return false;context.target.locked=false;context.emitEvent?.({type:"unit.unlocked",cardInstanceId:context.target.uid,controllerSide:context.targetSide,zone:context.targetZone});return true;}
    }),
    "retire-target": Object.freeze({
      validate(step, context) { return step.target === "chosen" && step.targetFilter?.controller === "opponent" && step.targetFilter?.zone === "rear-guard" && Boolean(context.target && context.targetSide && context.targetInPlay) && matchesTargetFilter(step.targetFilter, context) && Array.isArray(context.targetPlayer?.rear) && context.targetPlayer.rear.some(card => card?.uid === context.target.uid); },
      apply(_step, context) { const player=context.targetPlayer,index=player.rear.findIndex(card=>card?.uid===context.target.uid);if(index<0)return false;const [card]=player.rear.splice(index,1,null);player.drop.push(normalizeRetiredRearGuard(card));context.emitEvent?.({type:"card.retired",cardInstanceId:card.uid,subjectCardInstanceId:card.uid,subjectOwnerPlayerId:context.targetOwnerPlayerId||card.ownerPlayerId||null,subjectControllerPlayerId:context.targetControllerPlayerId||card.controllerPlayerId||null,controllerSide:context.targetSide,previousLocation:context.targetZone,currentLocation:"drop"});return true; }
    }),
    "retire-all-opponent-rearguards": Object.freeze({
      validate(step, context) {
        const opponent=context.opponentPlayer,matchPlayers=Object.values(context.match?.players||{}),seen=new Set();
        if(step.target!=="opponent-rear-guards"||!context.source?.uid||!context.actorPlayerId||context.player?.playerId!==context.actorPlayerId||!opponent?.playerId||opponent.playerId===context.actorPlayerId||!Array.isArray(opponent.rear))return false;
        for(const card of opponent.rear){
          if(!card||card.locked===true||card.isLocked===true)continue;
          if(typeof card.uid!=="string"||!card.uid||seen.has(card.uid))return false;
          seen.add(card.uid);
          const ownerId=card.ownerPlayerId||opponent.playerId,owner=matchPlayers.find(candidate=>candidate?.playerId===ownerId);
          if(!owner||!Array.isArray(owner.drop))return false;
          if(card.controllerPlayerId&&card.controllerPlayerId!==opponent.playerId)return false;
        }
        return true;
      },
      apply(_step, context) {
        const opponent=context.opponentPlayer,players=Object.values(context.match?.players||{}),locations=["rear-left","rear-right","rear-back-left","rear-back-center","rear-back-right"];
        let retired=0;
        for(let index=0;index<opponent.rear.length;index++){
          const card=opponent.rear[index];
          if(!card||card.locked===true||card.isLocked===true)continue;
          const ownerId=card.ownerPlayerId||opponent.playerId,owner=players.find(candidate=>candidate?.playerId===ownerId);
          if(!owner||!Array.isArray(owner.drop)||opponent.rear[index]?.uid!==card.uid)return false;
          opponent.rear[index]=null;
          normalizeRetiredRearGuard(card);
          card.controllerPlayerId=ownerId;
          owner.drop.push(card);
          const location=index<locations.length?locations[index]:`accel-${index-locations.length+1}`;
          context.emitEvent?.({type:"card.retired",cardInstanceId:card.uid,subjectCardInstanceId:card.uid,subjectOwnerPlayerId:ownerId,subjectControllerPlayerId:opponent.playerId,sourceCardInstanceId:context.source.uid,sourceOwnerPlayerId:context.source.ownerPlayerId||context.actorPlayerId,sourceControllerPlayerId:context.actorPlayerId,controllerSide:context.opponentSide||null,previousLocation:location,currentLocation:"drop",reason:"ability",abilityId:context.abilityId||null,abilitySourceInstanceId:context.source.uid});
          retired++;
        }
        return retired;
      }
    }),
    "retire-up-to-targets": Object.freeze({
      validate(step, context) {
        const maximum=Number(step.maximum),targets=context.targets;
        if(step.target!=="chosen"||!positiveInteger(maximum)||maximum>5||!Array.isArray(targets)||targets.length>maximum)return false;
        const ids=targets.map(item=>item?.instance?.uid);
        if(ids.some(uid=>typeof uid!=="string"||!uid)||new Set(ids).size!==ids.length)return false;
        const sourceControllerPlayerId=context.sourceControllerPlayerId||context.actorPlayerId||context.player?.playerId||null;
        const opponentPlayerId=context.opponentPlayerId||Object.values(context.match?.players||{}).find(player=>player?.playerId&&player.playerId!==sourceControllerPlayerId)?.playerId||null;
        return targets.every(item=>item.targetInPlay===true&&/^(?:rear-(?:left|right|back-(?:left|center|right))|accel-\d+|rear-guard)$/.test(String(item.targetZone||""))&&Array.isArray(item.targetPlayer?.rear)&&item.targetPlayer.rear.some(card=>card?.uid===item.instance.uid)&&matchesTargetFilter(step.targetFilter||{}, {...context,target:item.instance,targetPlayer:item.targetPlayer,targetSide:item.targetSide,targetZone:item.targetZone,targetOwnerPlayerId:item.targetOwnerPlayerId,targetControllerPlayerId:item.targetControllerPlayerId,targetCard:item.targetCard,sourceControllerPlayerId,opponentPlayerId}));
      },
      apply(_step, context) {
        for(const item of context.targets){
          const player=item.targetPlayer,index=player?.rear?.findIndex(card=>card?.uid===item.instance.uid)??-1;
          if(index<0)return false;
          const [card]=player.rear.splice(index,1,null);player.drop.push(normalizeRetiredRearGuard(card));
          context.emitEvent?.({type:"card.retired",cardInstanceId:card.uid,subjectCardInstanceId:card.uid,subjectOwnerPlayerId:item.targetOwnerPlayerId||card.ownerPlayerId||null,subjectControllerPlayerId:item.targetControllerPlayerId||card.controllerPlayerId||null,controllerSide:item.targetSide,previousLocation:item.targetZone,currentLocation:"drop",abilitySourceInstanceId:context.source?.uid||null});
        }
        return context.targets.length;
      }
    }),
    "grant-temporary-ability": Object.freeze({
      validate(step, context) {
        const granted=step.grantedAbility,source=context.source,controllerId=context.actorPlayerId||context.player?.playerId;
        return step.target==="source"&&step.duration==="turn"&&Boolean(source?.uid&&source?.cardId&&context.sourceInPlay===true&&controllerId&&source.controllerPlayerId===controllerId&&Number.isFinite(Number(context.turnId))&&context.ability?.id===step.parentAbilityId&&context.ability?.cardId===source.cardId&&granted?.kind==="AUTO"&&typeof granted.printedText==="string"&&granted.printedText.length>0&&Array.isArray(granted.requiredLocation)&&granted.requiredLocation.includes("vanguard")&&granted.trigger?.status==="recognized-trigger"&&typeof granted.trigger.eventType==="string"&&typeof granted.trigger.subject==="string"&&Array.isArray(granted.costs)&&granted.costs.length===0&&Array.isArray(granted.conditions)&&granted.conditions.length===0&&Array.isArray(granted.effects)&&granted.effects.length>0&&granted.effects.every(effect=>effectOperations.has(effect?.op)&&typeof EFFECT_HANDLERS[effect.op]?.validate==="function"&&typeof EFFECT_HANDLERS[effect.op]?.apply==="function"));
      },
      apply(step, context) {
        const source=context.source,controllerId=context.actorPlayerId||context.player?.playerId,turnId=Number(context.turnId),grantId=`${source.uid}:${step.parentAbilityId}:${turnId}`;
        source.temporaryGrantedAbilities||=[];
        if(source.temporaryGrantedAbilities.some(grant=>grant?.grantId===grantId))return false;
        source.temporaryGrantedAbilities.push({grantId,parentCardId:String(source.cardId),parentAbilityId:String(step.parentAbilityId),parentInstanceId:String(source.uid),instanceId:String(source.uid),controllerPlayerId:String(controllerId),turnId,grantedAbility:JSON.parse(JSON.stringify(step.grantedAbility))});
        context.emitEvent?.({type:"characteristic.changed",cardInstanceId:source.uid,targetLocation:"vanguard",reason:"temporary-ability-granted",abilityId:step.parentAbilityId});
        return true;
      }
    }),
    "put-target-to-owner-deck-bottom": Object.freeze({
      validate(step, context) {
        const target=context.target, filter=step.targetFilter, ownerId=context.targetOwnerPlayerId||target?.ownerPlayerId;
        const owner=Object.values(context.match?.players||{}).find(player=>player?.playerId===ownerId);
        return step.target==="chosen"&&step.destination==="owner-deck-bottom"&&filter?.controller==="opponent"&&filter?.zone==="rear-guard"&&filter?.cardType==="unit"&&filter?.minGrade===0&&filter?.maxGrade===2&&filter?.locked===false&&
          Boolean(target?.uid&&context.targetInPlay===true&&ownerId&&owner&&Array.isArray(owner.deck)&&Array.isArray(context.targetPlayer?.rear)&&context.targetPlayer.rear.some(card=>card?.uid===target.uid))&&matchesTargetFilter(filter,context);
      },
      apply(_step, context) {
        const player=context.targetPlayer, target=context.target, ownerId=context.targetOwnerPlayerId||target?.ownerPlayerId;
        const owner=Object.values(context.match?.players||{}).find(candidate=>candidate?.playerId===ownerId);
        const index=player?.rear?.findIndex(card=>card?.uid===target?.uid)??-1;
        if(index<0||!owner||!Array.isArray(owner.deck))return false;
        const [card]=player.rear.splice(index,1,null);
        card.zone="deck";card.circle=null;card.position=null;card.faceUp=false;card.rested=false;card.locked=false;card.controllerPlayerId=ownerId;
        owner.deck.unshift(card);
        context.emitEvent?.({type:"card.moved",cardInstanceId:card.uid,subjectCardInstanceId:card.uid,subjectOwnerPlayerId:ownerId,subjectControllerPlayerId:context.targetControllerPlayerId||null,controllerSide:context.targetSide,previousLocation:context.targetZone,currentLocation:"deck",destinationPosition:"bottom",reason:"ability-put-on-bottom-deck"});
        return true;
      }
    }),
    "put-target-to-zone-controller-deck-bottom": Object.freeze({
      validate(step, context) {
        const target = context.target, filter = step.targetFilter;
        const targetZonePlayer = context.targetPlayer;
        const zoneControllerId = context.targetZoneControllerPlayerId || targetZonePlayer?.playerId;
        return step.target === "chosen" && step.destination === "target-zone-controller-deck-bottom" &&
          filter?.controller === "opponent" && filter?.zone === "bind" && Object.keys(filter).sort().join(",") === "controller,zone" &&
          Boolean(target?.uid && zoneControllerId && zoneControllerId === context.opponentPlayerId &&
            targetZonePlayer?.playerId === zoneControllerId && Array.isArray(targetZonePlayer.bind) &&
            targetZonePlayer.bind.some(card => card?.uid === target.uid) && Array.isArray(targetZonePlayer.deck)) &&
          matchesTargetFilter(filter, context);
      },
      apply(_step, context) {
        const player = context.targetPlayer, target = context.target;
        const index = player?.bind?.findIndex(card => card?.uid === target?.uid) ?? -1;
        if (index < 0 || !Array.isArray(player?.deck)) return false;
        const [card] = player.bind.splice(index, 1);
        const priorControllerPlayerId = context.targetActualControllerPlayerId || target.controllerPlayerId || player.playerId;
        card.zone = "deck";
        card.circle = null;
        card.position = null;
        card.faceUp = false;
        card.rested = false;
        card.locked = false;
        card.controllerPlayerId = player.playerId;
        player.deck.unshift(card);
        context.emitEvent?.({
          type: "card.moved",
          cardInstanceId: card.uid,
          subjectCardInstanceId: card.uid,
          subjectOwnerPlayerId: context.targetOwnerPlayerId || card.ownerPlayerId || null,
          subjectControllerPlayerId: player.playerId,
          previousControllerPlayerId: priorControllerPlayerId,
          controllerSide: context.targetSide,
          previousLocation: "bind",
          currentLocation: "deck",
          destinationPosition: "bottom",
          reason: "ability-put-bind-card-on-zone-controller-deck-bottom"
        });
        return true;
      }
    }),
    "protect-target": Object.freeze({
      validate(step, context) { if(step.optionalTarget===true&&context?.optionalNoTarget===true)return step.target==="chosen"&&step.duration==="battle"&&!context.target&&Boolean(context.match?.pendingAttack);return step.target === "chosen" && step.duration === "battle" && Boolean(context.target && context.targetInPlay && context.match?.pendingAttack) && (!step.requiresAttackedTarget || context.match.pendingAttack.targetUid===context.target.uid) && matchesTargetFilter(step.targetFilter || {}, context); },
      apply(step, context) { if(step.optionalTarget===true&&context?.optionalNoTarget===true)return 0;if(step.requiresAttackedTarget&&context.match.pendingAttack.targetUid!==context.target.uid)return false;if(context.match.pendingAttack.targetUid!==context.target.uid)return true;context.match.pendingAttack.perfectGuard=true;context.match.pendingAttack.blocked=true;return true; }
    }),    "protect-attacked-source": Object.freeze({
      validate(step, context) { const attack=context?.match?.pendingAttack;return step.target === "source" && step.duration === "battle" && Boolean(context.source?.uid && attack && attack.targetUid === context.source.uid && !attack.boostUid); },
      apply(_step, context) { context.match.pendingAttack.perfectGuard=true;context.match.pendingAttack.blocked=true;return true; }
    }),    "move-filtered-hand-card-to-soul": Object.freeze({
      validate(step,context){const player=context.player,filter=step.filter;if(step.target!=="controller"||step.maximum!==1||!filter||Object.keys(filter).length!==1||typeof filter.clan!=="string"||!filter.clan.trim()||!Array.isArray(player?.hand)||!Array.isArray(player?.soul)||typeof context.cardDefinitionForInstance!=="function")return false;if(!context.effectUid)return true;const card=player.hand.find(item=>item?.uid===context.effectUid);return Boolean(card&&matchesTargetFilter(filter,{...context,target:card,targetCard:context.cardDefinitionForInstance(card),targetZone:"hand"}));},
      apply(_step,context){if(!context.effectUid)return true;const index=context.player.hand.findIndex(card=>card?.uid===context.effectUid);if(index<0)return false;const [card]=context.player.hand.splice(index,1);context.player.soul.push(card);context.emitEvent?.({type:"card.moved",cardInstanceId:card.uid,controllerSide:context.side,previousLocation:"hand",currentLocation:"soul",reason:"ability"});return true;}
    }), "move-source-to-soul": Object.freeze({
      validate(step, context) {
        const player=context?.player,source=context?.source;
        if(step.target!=="source"||!source?.uid||!Array.isArray(player?.soul))return false;
        if(step.from==="drop")return Array.isArray(player.drop)&&player.drop.some(card=>card?.uid===source.uid);
        return step.from==="rear-guard"&&context.sourceInPlay===true&&context.sourceZone!=="vanguard"&&
          Array.isArray(player.rear)&&player.rear.some(card=>card?.uid===source.uid)&&
          (!source.controllerPlayerId||source.controllerPlayerId===player.playerId);
      },
      apply(step, context) {
        const player=context.player,source=context.source;
        if(step.from==="drop"){
          const index=player.drop.findIndex(card=>card?.uid===source.uid);if(index<0)return false;
          const [card]=player.drop.splice(index,1);player.soul.push(card);
          context.emitEvent?.({type:"card.moved",cardInstanceId:card.uid,controllerSide:context.side,previousLocation:"drop",currentLocation:"soul"});
          return true;
        }
        const index=player.rear.findIndex(card=>card?.uid===source.uid);if(index<0)return false;
        const previousLocation=context.sourceCircle||context.sourceZone||"rear-guard";
        const [card]=player.rear.splice(index,1,null);player.soul.push(card);
        context.emitEvent?.({type:"card.moved",cardInstanceId:card.uid,controllerSide:context.side,previousLocation,currentLocation:"soul",reason:"ability"});
        return true;
      }
    }), "move-source-to-hand": Object.freeze({
      validate(step,context){return step.target==="source"&&step.from==="rear-guard"&&context.sourceInPlay===true&&context.sourceZone!=="vanguard"&&Boolean(context.source?.uid)&&Array.isArray(context.player?.rear)&&Array.isArray(context.player?.hand)&&context.player.rear.some(card=>card?.uid===context.source.uid);},
      apply(_step,context){const index=context.player.rear.findIndex(card=>card?.uid===context.source.uid);if(index<0)return false;const [card]=context.player.rear.splice(index,1,null);context.player.hand.push(card);const playerId=context.player.playerId||context.sidePlayerId||null,circle=context.sourceCircle||context.sourceZone,ownerPlayerId=card.ownerPlayerId||playerId,controllerPlayerId=card.controllerPlayerId||playerId;context.emitEvent?.({type:"card.moved",actingPlayerId:playerId,turnPlayerId:context.match?.players?.[context.match?.side]?.playerId||null,sourceCardInstanceId:card.uid,sourceOwnerPlayerId:ownerPlayerId,sourceControllerPlayerId:controllerPlayerId,cardInstanceId:card.uid,subjectCardInstanceId:card.uid,subjectOwnerPlayerId:ownerPlayerId,subjectControllerPlayerId:controllerPlayerId,controllerSide:context.side,previousLocation:context.sourceZone,currentLocation:"hand",circle,phase:context.phase,timingWindow:"effect-return-to-hand"});return true;}
    }), "move-source-order-to-hand": Object.freeze({
      validate(step, context) {
        const player = context?.player, source = context?.source;
        const actorPlayerId = context?.actorPlayerId || context?.sidePlayerId || player?.playerId;
        return step?.target === "source" && step?.from === "order" && context?.sourceZone === "order" &&
          Boolean(source?.uid && actorPlayerId && player?.playerId === actorPlayerId && (source.controllerPlayerId || player.playerId) === actorPlayerId) &&
          Array.isArray(player.orders) && Array.isArray(player.hand) &&
          player.orders.some(card => card?.uid === source.uid && card?.cardId === source.cardId && (card?.controllerPlayerId || player.playerId) === actorPlayerId);
      },
      apply(_step, context) {
        const player = context.player, source = context.source;
        const actorPlayerId = context.actorPlayerId || context.sidePlayerId || player?.playerId;
        const index = player.orders.findIndex(card => card?.uid === source.uid && card?.cardId === source.cardId && (card?.controllerPlayerId || player.playerId) === actorPlayerId);
        if (index < 0) return false;
        const [card] = player.orders.splice(index, 1);
        player.hand.push(card);
        const playerId = actorPlayerId;
        const ownerPlayerId = card.ownerPlayerId || playerId;
        const controllerPlayerId = card.controllerPlayerId || playerId;
        context.emitEvent?.({
          type: "card.moved", actingPlayerId: playerId,
          turnPlayerId: context.match?.players?.[context.match?.side]?.playerId || null,
          sourceCardInstanceId: card.uid, sourceOwnerPlayerId: ownerPlayerId, sourceControllerPlayerId: controllerPlayerId,
          cardInstanceId: card.uid, subjectCardInstanceId: card.uid,
          subjectOwnerPlayerId: ownerPlayerId, subjectControllerPlayerId: controllerPlayerId,
          controllerSide: context.side, previousLocation: "order", currentLocation: "hand", circle: "order",
          phase: context.phase, timingWindow: "effect-order-to-hand"
        });
        return true;
      }
    }), "modify-defending-source-power": Object.freeze({
      validate(step, context) { const attack=context?.match?.pendingAttack;return step.target === "source" && step.duration === "battle" && positiveInteger(step.amount) && Boolean(context.source?.uid && attack && attack.targetUid === context.source.uid); },
      apply(step, context) { context.match.pendingAttack.targetPower=Number(context.match.pendingAttack.targetPower||0)+Number(step.amount);return true; }
    }),    "rest-source": Object.freeze({
      validate(step, context) { return step.target === "source"&&context.sourceInPlay===true&&Boolean(context.source)&&!context.source.rested; },
      apply(step, context) { context.source.rested=true;return true; }
    }),
    "stand-source": Object.freeze({
      validate(step, context) { return step.target === "source"&&context.sourceInPlay===true&&Boolean(context.source); },
      apply(step, context) { if(!context.source.rested)return true;context.source.rested=false;context.source.position="stand";context.source.stoodTurnKey=`${Number(context.match?.turn||0)}:${context.actorPlayerId||context.source.controllerPlayerId||context.player?.playerId||context.side}`;context.emitEvent?.({type:"unit.stood",cardInstanceId:context.source.uid,controllerSide:context.side,controllerPlayerId:context.actorPlayerId||context.source.controllerPlayerId||context.player?.playerId||null,zone:context.sourceZone});return true; }
    }),
    "persona-shield-ticket": Object.freeze({
      validate(step, context) {
        const player = context?.player, actorPlayerId = context?.actorPlayerId;
        if (step.target !== "controller" || !actorPlayerId || player?.playerId !== actorPlayerId ||
            !Array.isArray(player.rideDeck) || !Array.isArray(player.hand) || !Array.isArray(player.soul) ||
            typeof context.cardDefinitionForInstance !== "function" || typeof context.personaShieldTicketUid !== "string" ||
            typeof context.createPersonaShieldTicket !== "function") return false;
        if (context.effectUid == null) return true;
        const selected = player.rideDeck.find(card => card?.uid === context.effectUid);
        const definition = selected && context.cardDefinitionForInstance(selected);
        return Boolean(selected && selected.ownerPlayerId === actorPlayerId && selected.controllerPlayerId === actorPlayerId && definition?.personaRide === true);
      },
      apply(_step, context) {
        const player = context.player, actorPlayerId = context.actorPlayerId;
        const selected = context.effectUid == null ? null : player.rideDeck.find(card => card?.uid === context.effectUid);
        const vanguardPersonaRide = player.vanguard?.ownerPlayerId === actorPlayerId && player.vanguard?.controllerPlayerId === actorPlayerId && context.cardDefinitionForInstance(player.vanguard)?.personaRide === true;
        if (selected) {
          const definition = context.cardDefinitionForInstance(selected);
          context.emitEvent?.({
            type: "card.revealed", cardInstanceId: selected.uid, controllerSide: context.side,
            subjectOwnerPlayerId: selected.ownerPlayerId, subjectControllerPlayerId: selected.controllerPlayerId,
            previousLocation: "ride-deck", currentLocation: "ride-deck", reason: "persona-shield",
            revealedCardId: String(selected.cardId || ""), revealedCardName: definition?.name || selected.cardName || selected.name || null
          });
        }
        if (!selected && !vanguardPersonaRide) return { ticketCreated: false };
        if (context.personaShieldTicketCostPaid !== true) return false;
        if (player.hand.some(card => card?.uid === context.personaShieldTicketUid)) return false;
        const ticket = context.createPersonaShieldTicket(context.personaShieldTicketUid, actorPlayerId);
        if (!ticket || ticket.uid !== context.personaShieldTicketUid || String(ticket.cardId) !== "cfa-13708" ||
            ticket.ownerPlayerId !== actorPlayerId || ticket.controllerPlayerId !== actorPlayerId || ticket.personaShieldTicket !== true) return false;
        player.hand.push(ticket);
        context.emitEvent?.({
          type: "card.created", cardInstanceId: ticket.uid, controllerPlayerId: actorPlayerId,
          subjectOwnerPlayerId: actorPlayerId, subjectControllerPlayerId: actorPlayerId,
          previousLocation: "outside", currentLocation: "hand", reason: "persona-shield-ticket"
        });
        return { ticketCreated: true, cardInstanceId: ticket.uid };
      }
    }),
    "draw-then-discard": Object.freeze({
      validate(step,context){const hand=context.player?.hand,deck=context.player?.deck,drop=context.player?.drop;if(step.target!=="controller"||step.drawCount!==1||step.discardCount!==1||!Array.isArray(hand)||!Array.isArray(deck)||!Array.isArray(drop)||!deck.length||typeof context.effectDiscardUid!=="string")return false;return hand.some(card=>card?.uid===context.effectDiscardUid)||deck.at(-1)?.uid===context.effectDiscardUid;},
      apply(_step,context){const drawn=context.player.deck.pop();if(!drawn)return false;context.player.hand.push(drawn);context.emitEvent?.({type:"card.drawn",cardInstanceId:drawn.uid});const index=context.player.hand.findIndex(card=>card?.uid===context.effectDiscardUid);if(index<0)return false;const [discarded]=context.player.hand.splice(index,1);context.player.drop.push(discarded);context.emitEvent?.({type:"card.discarded",cardInstanceId:discarded.uid,controllerSide:context.side,previousLocation:"hand",currentLocation:"drop"});return{drawn:drawn.uid,discarded:discarded.uid};}
    }),
    "conditional-draw-then-discard": Object.freeze({
      validate(step, context) {
        if (step.target !== "controller" || step.drawCount !== 1 || step.discardCount !== 1 ||
            !isSupportedEffectCondition(step.condition) || step.condition.op !== "controller-drop-has-card-name" ||
            !Array.isArray(context.player?.drop) || typeof context.cardDefinitionForInstance !== "function") return false;
        return !evaluateEffectCondition(step.condition, context) || EFFECT_HANDLERS["draw-then-discard"].validate(step, context);
      },
      apply(step, context) {
        if (!evaluateEffectCondition(step.condition, context)) return null;
        return EFFECT_HANDLERS["draw-then-discard"].apply(step, context);
      }
    }),
    "search-top-grade-three-to-hand-then-discard": Object.freeze({
      validate(step,context){const p=context.player,deck=p?.deck,hand=p?.hand;if(step.target!=="controller"||step.lookCount!==5||step.minGrade!==3||step.discardCount!==1||!Array.isArray(deck)||!Array.isArray(hand)||!Array.isArray(p?.drop)||typeof context.cardDefinitionForInstance!=="function"||typeof context.shuffleDeck!=="function")return false;const top=deck.slice(-Math.min(step.lookCount,deck.length)),chosen=top.find(card=>card?.uid===context.effectUid);if(context.effectUid&&(!chosen||Number(context.cardDefinitionForInstance(chosen)?.grade)<step.minGrade))return false;if(chosen){const discard=hand.find(card=>card?.uid===context.effectDiscardUid)||chosen;if(!context.effectDiscardUid||discard.uid!==chosen.uid&&!hand.some(card=>card?.uid===context.effectDiscardUid))return false;}else if(context.effectDiscardUid)return false;return true;},
      apply(step,context){const deck=context.player.deck,topCount=Math.min(step.lookCount,deck.length),top=deck.splice(deck.length-topCount,topCount),chosen=top.find(card=>card.uid===context.effectUid)||null;if(chosen){context.player.hand.push(chosen);const revealed=context.cardDefinitionForInstance?.(chosen)||{};context.emitEvent?.({type:"card.revealed",cardInstanceId:chosen.uid,controllerSide:context.side,previousLocation:"deck",currentLocation:"hand",reason:"search",revealedCardId:String(chosen.cardId||""),revealedCardName:revealed.name||chosen.cardName||chosen.name||null,revealedCardGrade:Number.isInteger(Number(revealed.grade))?Number(revealed.grade):null});}deck.push(...top.filter(card=>card.uid!==chosen?.uid));context.shuffleDeck(deck);let discardedUid=null;if(chosen){const index=context.player.hand.findIndex(card=>card.uid===context.effectDiscardUid);if(index<0)return false;const [discarded]=context.player.hand.splice(index,1);context.player.drop.push(discarded);discardedUid=discarded.uid;context.emitEvent?.({type:"card.discarded",cardInstanceId:discarded.uid,controllerSide:context.side,previousLocation:"hand",currentLocation:"drop"});}return{revealedCardId:chosen?.cardId||null,revealedCardUid:chosen?.uid||null,discardedUid,lookedCount:topCount};}
    }),
    "search-top-up-to-one-grade-to-hand": Object.freeze({
      validate(step,context){const p=context.player,deck=p?.deck;if(step.target!=="controller"||!positiveInteger(step.lookCount)||!Number.isInteger(Number(step.maximumGrade))||Number(step.maximumGrade)<0||!Array.isArray(deck)||!Array.isArray(p.hand)||typeof context.cardDefinitionForInstance!=="function"||typeof context.shuffleDeck!=="function")return false;const top=deck.slice(-Math.min(step.lookCount,deck.length)),chosen=top.find(card=>card?.uid===context.effectUid);return !context.effectUid||Boolean(chosen&&Number(context.cardDefinitionForInstance(chosen)?.grade)<=Number(step.maximumGrade));},
      apply(step,context){const deck=context.player.deck,looked=deck.splice(deck.length-Math.min(step.lookCount,deck.length)),chosen=looked.find(card=>card.uid===context.effectUid)||null;if(chosen){context.player.hand.push(chosen);const revealed=context.cardDefinitionForInstance?.(chosen)||{};context.emitEvent?.({type:"card.revealed",cardInstanceId:chosen.uid,controllerSide:context.side,previousLocation:"deck",currentLocation:"hand",reason:"search",revealedCardId:String(chosen.cardId||""),revealedCardName:revealed.name||chosen.cardName||chosen.name||null,revealedCardGrade:Number.isInteger(Number(revealed.grade))?Number(revealed.grade):null});}deck.push(...looked.filter(card=>card.uid!==chosen?.uid));context.shuffleDeck(deck);return{revealedCardId:chosen?.cardId||null,revealedCardUid:chosen?.uid||null,lookedCount:looked.length};}
    }),
    "search-top-up-to-one-filtered-to-hand": Object.freeze({
      validate(step,context){const p=context.player,deck=p?.deck,filter=step.filter;if(step.target!=="controller"||!positiveInteger(step.lookCount)||step.maximum!==1||!filter||typeof filter!=="object"||!Array.isArray(deck)||!Array.isArray(p.hand)||typeof context.cardDefinitionForInstance!=="function"||typeof context.shuffleDeck!=="function")return false;const top=deck.slice(-Math.min(step.lookCount,deck.length)),chosen=top.find(card=>card?.uid===context.effectUid);return !context.effectUid||Boolean(chosen&&matchesTargetFilter(filter,{...context,target:chosen,targetCard:context.cardDefinitionForInstance(chosen),targetZone:"deck"}));},
      apply(step,context){const deck=context.player.deck,looked=deck.splice(deck.length-Math.min(step.lookCount,deck.length)),chosen=looked.find(card=>card.uid===context.effectUid)||null;if(chosen){context.player.hand.push(chosen);const revealed=context.cardDefinitionForInstance?.(chosen)||{};context.emitEvent?.({type:"card.revealed",cardInstanceId:chosen.uid,controllerSide:context.side,previousLocation:"deck",currentLocation:"hand",reason:"search",revealedCardId:String(chosen.cardId||""),revealedCardName:revealed.name||chosen.cardName||chosen.name||null,revealedCardGrade:Number.isInteger(Number(revealed.grade))?Number(revealed.grade):null});}deck.push(...looked.filter(card=>card.uid!==chosen?.uid));context.shuffleDeck(deck);return{revealedCardId:chosen?.cardId||null,revealedCardUid:chosen?.uid||null,lookedCount:looked.length};}
    }),
    "opponent-discard-hand-shield-power-draw": Object.freeze({
      validate(step,context){const opponent=context.opponentPlayer,source=context.source;if(step.target!=="opponent"||step.powerTarget!=="source"||step.powerValue!=="discarded-card-shield"||step.duration!=="turn"||step.drawCount!==1||!opponent?.playerId||opponent.playerId!==context.opponentPlayerId||!Array.isArray(opponent.hand)||!Array.isArray(opponent.drop)||!source?.uid||!context.match||typeof context.cardDefinitionForInstance!=="function")return false;if(!context.effectChoiceUid)return opponent.hand.length===0||Boolean(context.allowEffectChoiceSuspension===true);const chosen=opponent.hand.find(card=>card?.uid===context.effectChoiceUid);return Boolean(chosen&&chosen.ownerPlayerId===opponent.playerId&&chosen.controllerPlayerId===opponent.playerId&&Number.isFinite(Number(context.cardDefinitionForInstance(chosen)?.shield))&&Number(context.cardDefinitionForInstance(chosen).shield)>=0);},
      apply(step,context){const opponent=context.opponentPlayer;if(!context.effectChoiceUid&&opponent.hand.length){const chooserSide=context.opponentSide,controllerSide=context.side,source=context.source,turn=Number(context.turnId);if(!chooserSide||!controllerSide||!Number.isSafeInteger(turn)||!context.abilityId||!context.eventId)return false;context.match.pendingEffectChoice={resolutionId:`${context.eventId}:${context.abilityId}:${source.uid}`,choiceType:"opponent-discard-from-hand",chooserPlayerId:opponent.playerId,chooserSide,controllerPlayerId:context.actorPlayerId,controllerSide,sourceCardInstanceId:source.uid,sourceCardId:String(source.cardId),abilityId:context.abilityId,eventId:context.eventId,turnId:turn,effectIndex:Number(context.effectIndex||0),priorEffectResults:Array.isArray(context.priorEffectResults)?context.priorEffectResults:[],abilitySourceLocation:context.abilitySourceLocation||null,ability:context.abilityForContinuation||null};return{suspendEffectChoice:true};}let discarded=null,shield=0;if(context.effectChoiceUid){const index=opponent.hand.findIndex(card=>card?.uid===context.effectChoiceUid);if(index<0)return false;[discarded]=opponent.hand.splice(index,1);shield=Number(context.cardDefinitionForInstance(discarded)?.shield||0);discarded.zone="drop";discarded.circle=null;opponent.drop.push(discarded);context.emitEvent?.({type:"card.discarded",cardInstanceId:discarded.uid,sourceCardInstanceId:context.source.uid,sourceOwnerPlayerId:context.source.ownerPlayerId||context.actorPlayerId,sourceControllerPlayerId:context.actorPlayerId,subjectCardInstanceId:discarded.uid,subjectOwnerPlayerId:opponent.playerId,subjectControllerPlayerId:opponent.playerId,actingPlayerId:opponent.playerId,turnPlayerId:context.turnPlayerId,controllerSide:context.opponentSide,previousLocation:"hand",currentLocation:"drop",reason:"opponent-choice"});}const source=context.source,beforePower=Number(source.power||0)+Number(source.powerBoost||0)+Number(source.turnPowerBoost||0);if(shield){source.turnPowerBoost=Number(source.turnPowerBoost||0)+shield;source.turnPowerExpiry=context.actorPlayerId;context.emitEvent?.({type:"characteristic.changed",cardInstanceId:source.uid,sourceCardInstanceId:source.uid,sourceControllerPlayerId:context.actorPlayerId,actingPlayerId:context.actorPlayerId,turnPlayerId:context.turnPlayerId,controllerSide:context.side,targetLocation:context.sourceCircle||context.sourceZone,reason:"power-modified",before:{power:beforePower},after:{power:beforePower+shield}});}const drawn=opponent.deck.length?opponent.deck.pop():null;if(drawn){drawn.zone="hand";drawn.circle=null;opponent.hand.push(drawn);context.emitEvent?.({type:"card.drawn",cardInstanceId:drawn.uid,sourceCardInstanceId:source.uid,sourceControllerPlayerId:context.actorPlayerId,subjectCardInstanceId:drawn.uid,subjectOwnerPlayerId:opponent.playerId,subjectControllerPlayerId:opponent.playerId,actingPlayerId:context.actorPlayerId,turnPlayerId:context.turnPlayerId,controllerSide:context.opponentSide,previousLocation:"deck",currentLocation:"hand"});}else context.effectDeckOut={side:context.opponentSide,playerId:opponent.playerId,requested:1,drawn:0};return{discardedCardInstanceId:discarded?.uid||null,shield,powerAdded:shield,drawnCardInstanceId:drawn?.uid||null};}
    }),
    "search-top-up-to-one-filtered-to-memory": Object.freeze({
      validate(step,context){
        const player=context?.player,deck=player?.deck,filter=step?.filter;
        if(step?.target!=="controller"||!positiveInteger(step.lookCount)||step.maximum!==1||step.destination!=="memory"||step.shuffle!==true||!validTopSearchFilter(filter)||!Array.isArray(deck)||!Array.isArray(player?.orders)||typeof context.cardDefinitionForInstance!=="function"||typeof context.shuffleDeck!=="function"||player.playerId!==context.actorPlayerId)return false;
        const looked=deck.slice(-Math.min(step.lookCount,deck.length)),chosen=looked.find(card=>card?.uid===context.effectUid);
        return !context.effectUid||Boolean(chosen&&matchesTargetFilter(filter,{...context,target:chosen,targetCard:context.cardDefinitionForInstance(chosen),targetZone:"deck"}));
      },
      apply(step,context){
        const player=context.player,deck=player.deck,looked=deck.splice(deck.length-Math.min(step.lookCount,deck.length)),chosen=looked.find(card=>card?.uid===context.effectUid)||null;
        if(chosen){chosen.zone="order";chosen.circle=null;chosen.faceDown=false;chosen.faceUp=true;chosen.controllerPlayerId=chosen.controllerPlayerId||player.playerId;player.orders.push(chosen);context.emitEvent?.({type:"card.placed",cardInstanceId:chosen.uid,previousLocation:"deck",currentLocation:"order",circle:"order",reason:"memory",controllerSide:context.side});}
        deck.push(...looked.filter(card=>card?.uid!==chosen?.uid));context.shuffleDeck(deck);
        return{placedInMemory:Boolean(chosen),cardInstanceId:chosen?.uid||null,lookedCount:looked.length};
      }
    }),
    "search-top-up-to-two-filtered-one-to-hand-rest-to-memory": Object.freeze({
      validate(step,context){
        const player=context?.player,deck=player?.deck,selected=context?.effectUids,handUid=context?.handChoiceUid;
        if(step?.target!=="controller"||!positiveInteger(step.lookCount)||step.maximum!==2||step.destination!=="memory"||step.shuffle!==true||!validTopSearchFilter(step.filter)||!Array.isArray(deck)||!Array.isArray(player?.hand)||!Array.isArray(player?.orders)||typeof context.cardDefinitionForInstance!=="function"||typeof context.shuffleDeck!=="function"||player.playerId!==context.actorPlayerId||!Array.isArray(selected)||selected.some(uid=>typeof uid!=="string"||!uid||uid.length>180)||new Set(selected).size!==selected.length||selected.length>step.maximum||handUid!=null&&(typeof handUid!=="string"||handUid.length>180))return false;
        const looked=deck.slice(-Math.min(step.lookCount,deck.length)),eligible=looked.filter(card=>matchesTargetFilter(step.filter,{...context,target:card,targetCard:context.cardDefinitionForInstance(card),targetZone:"deck"})),selectedCards=selected.map(uid=>looked.find(card=>card?.uid===uid));
        if(selectedCards.some(card=>!card||!eligible.some(candidate=>candidate.uid===card.uid)))return false;
        if(!selected.length)return handUid==null;
        return eligible.length>0&&selected.includes(handUid);
      },
      apply(step,context){
        const player=context.player,deck=player.deck,looked=deck.splice(deck.length-Math.min(step.lookCount,deck.length)),selectedUids=new Set(context.effectUids),selected=looked.filter(card=>selectedUids.has(card.uid)),handCard=selected.find(card=>card.uid===context.handChoiceUid)||null;
        if(selected.length!==selectedUids.size||selected.length>step.maximum||selected.length>0&&!handCard||selected.length===0&&context.handChoiceUid!=null)return false;
        for(const card of selected){
          const definition=context.cardDefinitionForInstance(card)||{};
          context.emitEvent?.({type:"card.revealed",cardInstanceId:card.uid,controllerSide:context.side,previousLocation:"deck",currentLocation:card.uid===handCard?.uid?"hand":"order",reason:"search",revealedCardId:String(card.cardId||""),revealedCardName:definition.name||card.cardName||card.name||null,revealedCardGrade:Number.isInteger(Number(definition.grade))?Number(definition.grade):null});
          if(card===handCard){card.zone="hand";card.circle=null;player.hand.push(card);context.emitEvent?.({type:"card.moved",cardInstanceId:card.uid,controllerSide:context.side,previousLocation:"deck",currentLocation:"hand",reason:"search"});}
          else{card.zone="order";card.circle=null;card.faceDown=false;card.faceUp=true;card.controllerPlayerId=card.controllerPlayerId||player.playerId;player.orders.push(card);context.emitEvent?.({type:"card.placed",cardInstanceId:card.uid,previousLocation:"deck",currentLocation:"order",circle:"order",reason:"memory",controllerSide:context.side});}
        }
        deck.push(...looked.filter(card=>!selectedUids.has(card.uid)));context.shuffleDeck(deck);
        return{lookedCount:looked.length,selectedCardInstanceIds:selected.map(card=>card.uid),handCardInstanceId:handCard?.uid||null,memoryCardInstanceIds:selected.filter(card=>card!==handCard).map(card=>card.uid)};
      }
    }),
    "put-top-up-to-one-filtered-in-order-zone": Object.freeze({
      validate(step,context){const p=context?.player,deck=p?.deck,filter=step?.filter;if(step?.target!=="controller"||step.lookCount!==3||step.maximum!==1||step.destination!=="memory"||step.shuffle!==true||!filter||Object.keys(filter).length!==1||typeof filter.race!=="string"||!filter.race.trim()||!Array.isArray(deck)||!Array.isArray(p?.orders)||typeof context.cardDefinitionForInstance!=="function"||typeof context.shuffleDeck!=="function"||p.playerId!==context.actorPlayerId)return false;const looked=deck.slice(-Math.min(step.lookCount,deck.length)),chosen=looked.find(card=>card?.uid===context.effectUid);if(!context.effectUid)return true;return Boolean(chosen&&matchesTargetFilter(filter,{...context,target:chosen,targetCard:context.cardDefinitionForInstance(chosen),targetZone:"deck"}));},
      apply(step,context){const p=context.player,deck=p.deck,looked=deck.splice(deck.length-Math.min(step.lookCount,deck.length)),chosen=looked.find(card=>card?.uid===context.effectUid)||null;if(chosen){chosen.zone="order";chosen.circle=null;chosen.faceDown=false;chosen.controllerPlayerId=chosen.controllerPlayerId||p.playerId;p.orders.push(chosen);context.emitEvent?.({type:"card.placed",cardInstanceId:chosen.uid,previousLocation:"deck",currentLocation:"order",circle:"order",reason:"memory",controllerSide:context.side});}deck.push(...looked.filter(card=>card?.uid!==chosen?.uid));context.shuffleDeck(deck);return{placedInMemory:Boolean(chosen),cardInstanceId:chosen?.uid||null,lookedCount:looked.length};}
    }),
    "search-deck-same-name-to-hand": Object.freeze({
      validate(step,context){const player=context.player,source=context.source,deck=player?.deck;if(step.target!=="controller"||step.maximum!==1||(!source&&!step.cardName)||!Array.isArray(deck)||!Array.isArray(player.hand)||typeof context.cardDefinitionForInstance!=="function"||typeof context.shuffleDeck!=="function")return false;const selected=deck.find(card=>card?.uid===context.effectUid);if(!context.effectUid)return true;if(!selected)return false;const selectedCard=context.cardDefinitionForInstance(selected);return Boolean(step.cardName?cardHasName(selectedCard,step.cardName):cardsShareName(context.cardDefinitionForInstance(source),selectedCard));},
      apply(_step,context){const deck=context.player.deck;let chosen=null;if(context.effectUid){const index=deck.findIndex(card=>card?.uid===context.effectUid);if(index<0)return false;[chosen]=deck.splice(index,1);context.player.hand.push(chosen);context.emitEvent?.({type:"card.revealed",cardInstanceId:chosen.uid,controllerSide:context.side,reason:"search"});}context.shuffleDeck(deck);return{revealedCardId:chosen?.cardId||null,revealedCardUid:chosen?.uid||null};}
    }),
    "search-deck-or-drop-named-to-hand": Object.freeze({
      validate(step,context){const p=context.player,zone=context.effectSourceZone,list=zone==="deck"?p?.deck:zone==="drop"?p?.drop:null,hasExactName=typeof step.cardName==="string"&&Boolean(step.cardName.trim()),hasNameFragment=typeof step.cardNameContains==="string"&&Boolean(step.cardNameContains.trim());if(step.target!=="controller"||step.maximum!==1||hasExactName===hasNameFragment||step.grade!==undefined&&(!Number.isInteger(step.grade)||step.grade<0)||step.reveal!==true||step.shuffleIfDeckSearched!==true||!Array.isArray(list)||!Array.isArray(p?.hand)||typeof context.cardDefinitionForInstance!=="function"||zone==="deck"&&typeof context.shuffleDeck!=="function")return false;if(!context.effectUid)return true;const selected=list.find(card=>card?.uid===context.effectUid),definition=selected&&context.cardDefinitionForInstance(selected);return Boolean(selected&&definition&&(step.grade===undefined||Number(definition.grade)===step.grade)&&cardHasName(definition,hasExactName?step.cardName:step.cardNameContains,{contains:hasNameFragment}));},
      apply(step,context){const p=context.player,zone=context.effectSourceZone,list=zone==="deck"?p.deck:p.drop;let chosen=null;if(context.effectUid){const index=list.findIndex(card=>card?.uid===context.effectUid);if(index<0)return false;[chosen]=list.splice(index,1);p.hand.push(chosen);const definition=context.cardDefinitionForInstance?.(chosen)||{};context.emitEvent?.({type:"card.revealed",cardInstanceId:chosen.uid,controllerSide:context.side,previousLocation:zone,currentLocation:"hand",reason:"search",revealedCardId:String(chosen.cardId||""),revealedCardName:definition.name||null});context.emitEvent?.({type:"card.moved",cardInstanceId:chosen.uid,controllerSide:context.side,previousLocation:zone,currentLocation:"hand",reason:"search"});}if(zone==="deck")context.shuffleDeck(p.deck);return{searchedZone:zone,revealedCardId:chosen?.cardId||null,revealedCardUid:chosen?.uid||null};}
    }),
    "ride-top-five-named-card": Object.freeze({
      validate(step,context){const p=context.player,m=context.match,source=context.source,deck=p?.deck;if(step.target!=="controller"||step.lookCount!==5||typeof step.cardName!=="string"||!step.cardName.trim()||step.bottomOrder!=="chosen-rest"||!Array.isArray(deck)||!Array.isArray(p?.soul)||!source?.uid||p.vanguard?.uid!==source.uid||context.sourceZone!=="vanguard"||context.sourceInPlay!==true||m?.side!==context.side||Number(m.phase)!==2||!Array.isArray(context.deckBottomUids)||typeof context.cardDefinitionForInstance!=="function")return false;const looked=deck.slice(-Math.min(step.lookCount,deck.length)),selected=context.effectUid?looked.find(card=>card?.uid===context.effectUid):null;if(context.effectUid&&!selected)return false;if(selected){const definition=context.cardDefinitionForInstance(selected)||{},oldDefinition=context.cardDefinitionForInstance(source)||{},grade=Number(definition.grade),oldGrade=Number(oldDefinition.grade);if(!/unit/i.test(String(definition.type||""))||definition.gDeckCard===true||selected.gDeckCard===true||selected.cannotBeRidden===true||!Number.isInteger(grade)||!Number.isInteger(oldGrade)||grade<oldGrade||grade>oldGrade+1||!cardHasName(definition,step.cardName)||!canRideCard(definition,{vanguardCard:oldDefinition,crests:p.crests||[]}))return false;const sameNameRestricted=(p.crests||[]).some(card=>card?.sameNameRideRestriction===true);if(sameNameRestricted&&(!cardsShareName(definition,oldDefinition)))return false;}const remaining=looked.filter(card=>card?.uid!==selected?.uid),order=context.deckBottomUids;if(order.length!==remaining.length||new Set(order).size!==order.length||order.some(uid=>!remaining.some(card=>card?.uid===uid)))return false;return true;},
      apply(step,context){const p=context.player,deck=p.deck,looked=deck.slice(-Math.min(step.lookCount,deck.length)),selected=context.effectUid?looked.find(card=>card?.uid===context.effectUid):null,remaining=looked.filter(card=>card?.uid!==selected?.uid),order=context.deckBottomUids;if(order.length!==remaining.length||new Set(order).size!==order.length||order.some(uid=>!remaining.some(card=>card?.uid===uid)))return false;deck.splice(deck.length-looked.length,looked.length);if(selected){const previous=p.vanguard,grade=Number(context.cardDefinitionForInstance(selected)?.grade);if(grade>=3)recordFightRide(p,{grade});p.soul.push(previous);p.vanguard={...selected,rested:false,circle:"vanguard"};if(context.match)context.match.ridePerformed=true;const oldDefinition=context.cardDefinitionForInstance(previous)||{},newDefinition=context.cardDefinitionForInstance(selected)||{},previousRaces=cardDefinitionRaceValues(oldDefinition);context.emitEvent?.({type:"card.moved",cardInstanceId:previous.uid,sourceCardInstanceId:previous.uid,subjectCardInstanceId:previous.uid,previousLocation:"vanguard",currentLocation:"soul",controllerSide:context.side,reason:"ride"});context.emitEvent?.({type:"card.ridden",cardInstanceId:selected.uid,sourceCardInstanceId:selected.uid,subjectCardInstanceId:selected.uid,sourceCardName:newDefinition.name||null,sourceOwnerPlayerId:selected.ownerPlayerId||p.playerId,sourceControllerPlayerId:selected.controllerPlayerId||p.playerId,previousLocation:"deck",currentLocation:"vanguard",targetCardInstanceIds:[previous.uid],targetCardName:oldDefinition.name||previous.cardName||previous.name||null,targetCardGrade:Number(oldDefinition.grade??previous.grade??-1),targetCardRace:previousRaces[0]||null,targetCardRaces:previousRaces,targetOwnerPlayerId:previous.ownerPlayerId||p.playerId,targetControllerPlayerId:previous.controllerPlayerId||p.playerId,targetPreviousLocation:"vanguard",targetCurrentLocation:"soul",targetLocation:"vanguard",controllerSide:context.side,phase:"ride",timingWindow:"ability-ride"});context.emitEvent?.({type:"card.placed",cardInstanceId:selected.uid,sourceCardInstanceId:selected.uid,subjectCardInstanceId:selected.uid,sourceCardName:newDefinition.name||null,sourceOwnerPlayerId:selected.ownerPlayerId||p.playerId,sourceControllerPlayerId:selected.controllerPlayerId||p.playerId,previousLocation:"deck",currentLocation:"vanguard",circle:"vanguard",controllerSide:context.side,phase:"ride",timingWindow:"ability-ride"});}const byUid=new Map(remaining.map(card=>[card.uid,card])),bottom=order.map(uid=>byUid.get(uid));deck.unshift(...bottom);for(const card of bottom)context.emitEvent?.({type:"card.moved",cardInstanceId:card.uid,sourceCardInstanceId:card.uid,subjectCardInstanceId:card.uid,previousLocation:"deck",currentLocation:"deck",destinationPosition:"bottom",reason:"put-on-bottom",controllerSide:context.side,phase:"ride",timingWindow:"ability-ride-bottom"});return{rode:Boolean(selected),riddenCardUid:selected?.uid||null,bottomCardUids:order.slice()};}
    }),
    "search-deck-named-call-to-rearguard": Object.freeze({
      validate(step,context){const p=context.player,deck=p?.deck,rear=p?.rear,zones=["rear-left","rear-right","rear-back-left","rear-back-center","rear-back-right",...Array.from({length:p?.accelZones||0},(_,i)=>`accel-${i+1}`)],hasName=typeof step.cardName==="string"&&Boolean(step.cardName.trim()),hasClan=typeof step.clan==="string"&&Boolean(step.clan.trim()),hasGradeFilter=isExactGradeTwoUnitSearchFilter(step.filter);if(step.target!=="controller"||step.maximum!==1||step.destination!=="rear-guard"||step.position!=="stand"||[hasName,hasClan,hasGradeFilter].filter(Boolean).length!==1||step.opensSourceCircle!==true||!Array.isArray(deck)||!Array.isArray(rear)||typeof context.cardDefinitionForInstance!=="function"||typeof context.shuffleDeck!=="function")return false;const selected=deck.find(card=>card?.uid===context.effectUid);if(!context.effectUid)return !context.callZone;if(!selected||typeof context.callZone!=="string")return false;const zoneIndex=zones.indexOf(context.callZone),sourceIndex=rear.findIndex(card=>card?.uid===context.source?.uid),opensSourceCircle=sourceIndex>=0&&sourceIndex===zoneIndex&&context.sourceInPlay===true;if(zoneIndex<0||zoneIndex>=rear.length||rear[zoneIndex]&&!(step.opensSourceCircle&&opensSourceCircle))return false;const definition=context.cardDefinitionForInstance(selected),clans=[definition?.clan,...(definition?.clans||[])].filter(Boolean).map(value=>String(value).toLowerCase());return(hasName?cardHasName(definition,step.cardName,{location:"deck"}):hasClan?clans.includes(step.clan.toLowerCase()):matchesTargetFilter(step.filter,{...context,target:selected,targetCard:definition,targetZone:"deck"}))&&/\bunit\b/i.test(String(definition?.type||""));},
      apply(step,context){const p=context.player,deck=p.deck,zones=["rear-left","rear-right","rear-back-left","rear-back-center","rear-back-right",...Array.from({length:p.accelZones||0},(_,i)=>`accel-${i+1}`)];let called=null;if(context.effectUid){const index=deck.findIndex(card=>card?.uid===context.effectUid),zoneIndex=zones.indexOf(context.callZone);if(index<0||zoneIndex<0||zoneIndex>=p.rear.length)return false;const sourceIndex=p.rear.findIndex(card=>card?.uid===context.source?.uid);if(p.rear[zoneIndex]&&!(step.opensSourceCircle&&zoneIndex===sourceIndex&&context.sourceInPlay===true))return false;[called]=deck.splice(index,1);const definition=context.cardDefinitionForInstance(called)||{};called.zone="rear-guard";called.circle=context.callZone;called.position="stand";called.rested=false;called.locked=false;called.faceUp=true;called.controllerPlayerId=called.controllerPlayerId||p.playerId;p.rear[zoneIndex]=called;context.emitEvent?.({type:"card.revealed",cardInstanceId:called.uid,controllerSide:context.side,previousLocation:"deck",currentLocation:"rear-guard",reason:"search",revealedCardId:String(called.cardId||""),revealedCardName:definition.name||called.cardName||called.name||null});context.emitEvent?.({type:"card.moved",cardInstanceId:called.uid,controllerSide:context.side,previousLocation:"deck",currentLocation:"rear-guard",circle:context.callZone});context.emitEvent?.({type:"card.placed",cardInstanceId:called.uid,controllerSide:context.side,previousLocation:"deck",currentLocation:"rear-guard",circle:context.callZone,position:"stand"});}context.shuffleDeck(deck);return{calledCardId:called?.cardId||null,calledCardInstanceId:called?.uid||null,callZone:called?context.callZone:null};}
    }),
    "seek-mate": Object.freeze({
      validate(step,context){const player=context.player,leader=context.source,dropUids=context.legionDropUids,opponentGrade=Number(context.opponentVanguardGrade??-1);if(step.target!=="controller"||Number(step.dropCount)!==4||!positiveInteger(step.power)||typeof step.mateName!=="string"||!step.mateName.trim()||!leader?.uid||context.sourceZone!=="vanguard"||player?.vanguard?.uid!==leader.uid||leader.legionMate||leader.legionMateInstanceId||leader.everLegioned===true||context.sourceInPlay!==true||opponentGrade<3||!Array.isArray(player.drop)||!Array.isArray(player.deck)||!Array.isArray(dropUids)||dropUids.length!==4||new Set(dropUids).size!==4||typeof context.cardDefinitionForInstance!=="function"||typeof context.shuffleDeck!=="function")return false;const selected=dropUids.map(uid=>player.drop.find(card=>card?.uid===uid));if(selected.some(card=>!card||card.ownerPlayerId&&card.ownerPlayerId!==player.playerId))return false;if(!context.effectUid)return true;const mate=player.deck.find(card=>card?.uid===context.effectUid)||selected.find(card=>card?.uid===context.effectUid);return Boolean(mate&&mate.uid!==leader.uid&&cardHasName(context.cardDefinitionForInstance(mate),step.mateName));},
      apply(step,context){const player=context.player,leader=context.source,selected=context.legionDropUids.map(uid=>player.drop.find(card=>card?.uid===uid));if(selected.length!==4||selected.some(card=>!card||card.ownerPlayerId&&card.ownerPlayerId!==player.playerId))return false;const indices=selected.map(card=>player.drop.findIndex(item=>item?.uid===card.uid));if(indices.some(index=>index<0))return false;let mate=null;const mateIndex=context.effectUid?player.deck.findIndex(card=>card?.uid===context.effectUid):-1;if(context.effectUid&&mateIndex>=0)[mate]=player.deck.splice(mateIndex,1);else if(context.effectUid&&!selected.some(card=>card.uid===context.effectUid))return false;for(const index of indices.sort((a,b)=>b-a))player.drop.splice(index,1);player.deck.push(...selected.slice().reverse());if(context.effectUid&&!mate){const returnedMateIndex=player.deck.findIndex(card=>card?.uid===context.effectUid);if(returnedMateIndex<0)return false;[mate]=player.deck.splice(returnedMateIndex,1)}if(mate){mate.rested=leader.rested===true;mate.position=leader.position||(mate.rested?"rest":"stand");mate.faceUp=leader.faceUp!==false;mate.controllerPlayerId=leader.controllerPlayerId||player.playerId;mate.legionLeaderInstanceId=leader.uid;leader.legionMate=mate;leader.legionMateInstanceId=mate.uid;leader.everLegioned=true}context.shuffleDeck(player.deck);for(const card of selected)context.emitEvent?.({type:"card.moved",cardInstanceId:card.uid,controllerSide:context.side,previousLocation:"drop",currentLocation:"deck",reason:"seek-mate-cost",abilitySourceInstanceId:leader.uid});if(mate)context.emitEvent?.({type:"unit.legioned",cardInstanceId:leader.uid,subjectCardInstanceId:leader.uid,legionLeaderInstanceId:leader.uid,legionMateInstanceId:mate.uid,controllerSide:context.side,previousLocation:"vanguard",currentLocation:"vanguard",timingWindow:"seek-mate-resolution"});return{legioned:Boolean(mate),mateInstanceId:mate?.uid||null,returnedInstanceIds:selected.map(card=>card.uid)};}
    }),
    "search-deck-up-to-one-filtered-to-memory": Object.freeze({
      validate(step,context){const p=context?.player,deck=p?.deck,filter=step?.filter;if(step?.target!=="controller"||step.maximum!==1||step.destination!=="memory"||step.shuffle!==true||!filter||Object.keys(filter).length!==1||typeof filter.race!=="string"||!filter.race.trim()||!Array.isArray(deck)||!Array.isArray(p?.orders)||typeof context.cardDefinitionForInstance!=="function"||typeof context.shuffleDeck!=="function"||p.playerId!==context.actorPlayerId)return false;const chosen=deck.find(card=>card?.uid===context.effectUid);return !context.effectUid||Boolean(chosen&&matchesTargetFilter(filter,{...context,target:chosen,targetCard:context.cardDefinitionForInstance(chosen),targetZone:"deck"}));},
      apply(step,context){const p=context.player,deck=p.deck;let chosen=null;if(context.effectUid){const index=deck.findIndex(card=>card?.uid===context.effectUid);if(index<0)return false;[chosen]=deck.splice(index,1);chosen.zone="order";chosen.circle=null;chosen.faceDown=false;chosen.controllerPlayerId=chosen.controllerPlayerId||p.playerId;p.orders.push(chosen);const definition=context.cardDefinitionForInstance?.(chosen)||{};context.emitEvent?.({type:"card.revealed",cardInstanceId:chosen.uid,controllerSide:context.side,previousLocation:"deck",currentLocation:"order",reason:"search",revealedCardId:String(chosen.cardId||""),revealedCardName:definition.name||chosen.cardName||chosen.name||null});context.emitEvent?.({type:"card.placed",cardInstanceId:chosen.uid,previousLocation:"deck",currentLocation:"order",circle:"order",reason:"memory",controllerSide:context.side});}context.shuffleDeck(deck);return{placedInMemory:Boolean(chosen),cardInstanceId:chosen?.uid||null};}
    }),
    "search-deck-named-grade-three-then-discard": Object.freeze({
      validate(step,context){const p=context.player,deck=p?.deck;if(step.target!=="controller"||Number(step.grade)!==3||typeof step.nameContains!=="string"||!step.nameContains||step.discardCount!==1||!Array.isArray(deck)||!Array.isArray(p.hand)||!Array.isArray(p.drop)||typeof context.cardDefinitionForInstance!=="function"||typeof context.shuffleDeck!=="function")return false;const selected=deck.find(card=>card?.uid===context.effectUid);if(context.effectUid&&(!selected||Number(context.cardDefinitionForInstance(selected)?.grade)!==3||!String(context.cardDefinitionForInstance(selected)?.name||"").toLowerCase().includes(step.nameContains.toLowerCase())))return false;const discard=context.effectDiscardUid?(p.hand.find(card=>card?.uid===context.effectDiscardUid)|| (selected?.uid===context.effectDiscardUid?selected:null)):null;return Boolean(discard&&((p.hand||[]).some(card=>card?.uid===discard.uid)||selected?.uid===discard.uid));},
      apply(step,context){const deck=context.player.deck;let chosen=null;if(context.effectUid){const index=deck.findIndex(card=>card?.uid===context.effectUid);if(index<0)return false;[chosen]=deck.splice(index,1);context.player.hand.push(chosen);const revealed=context.cardDefinitionForInstance?.(chosen)||{};context.emitEvent?.({type:"card.revealed",cardInstanceId:chosen.uid,controllerSide:context.side,previousLocation:"deck",currentLocation:"hand",reason:"search",revealedCardId:String(chosen.cardId||""),revealedCardName:revealed.name||chosen.cardName||chosen.name||null,revealedCardGrade:Number.isInteger(Number(revealed.grade))?Number(revealed.grade):null})}context.shuffleDeck(deck);const discardUid=context.effectDiscardUid,index=context.player.hand.findIndex(card=>card?.uid===discardUid);if(index<0)return false;const [discarded]=context.player.hand.splice(index,1);context.player.drop.push(discarded);context.emitEvent?.({type:"card.discarded",cardInstanceId:discarded.uid,controllerSide:context.side,previousLocation:"hand",currentLocation:"drop"});return{revealedCardId:chosen?.cardId||null,revealedCardUid:chosen?.uid||null,discardedUid:discarded.uid};}
    }),    "discard-from-hand": Object.freeze({
      validate(step,context){const threshold=step.condition?.op==="hand-count-at-least"?Number(step.condition.count):0;if(step.target!=="controller"||step.count!==1||!Array.isArray(context.player?.hand)||!Array.isArray(context.player?.drop)||!Number.isInteger(threshold)||threshold<0)return false;if(context.player.hand.length<threshold)return true;const selected=context.player.hand.find(card=>card?.uid===context.effectDiscardUid);return typeof context.effectDiscardUid==="string"&&Boolean(selected)&&(!step.cardFilter||matchesTargetFilter(step.cardFilter,{...context,target:selected,targetCard:context.cardDefinitionForInstance?.(selected),targetZone:"hand"}));},
      apply(step,context){const threshold=Number(step.condition?.count||0);if(step.condition?.op==="hand-count-at-least"&&context.player.hand.length<threshold)return true;const index=context.player.hand.findIndex(card=>card?.uid===context.effectDiscardUid);if(index<0)return false;const [card]=context.player.hand.splice(index,1);context.player.drop.push(card);context.emitEvent?.({type:"card.discarded",cardInstanceId:card.uid,controllerSide:context.side,previousLocation:"hand",currentLocation:"drop"});return true;}
    }),
    "create-token": Object.freeze({
      validate(step,context){return step.target==="controller"&&typeof step.tokenId==="string"&&positiveInteger(step.count)&&step.count<=10&&Array.isArray(context.player?.hand)&&typeof context.cardDefinitionForId==="function"&&Boolean(context.cardDefinitionForId(step.tokenId))&&(!step.condition||(step.condition.op==="opponent-vanguard-grade-at-least"&&Number.isInteger(Number(step.condition.grade))&&Number(step.condition.grade)>=0));},
      apply(step,context){if(step.condition?.op==="opponent-vanguard-grade-at-least"&&Number(context.opponentVanguardGrade??-1)<Number(step.condition.grade))return 0;const playerId=context.player.playerId;if(!playerId)return false;const cards=[];for(let i=0;i<Number(step.count);i++){const uid=typeof context.createTokenUid==="function"?context.createTokenUid(step,i):`${step.tokenId}-${Date.now()}-${Math.random().toString(36).slice(2,10)}-${i}`,instance=typeof context.createTokenInstance==="function"?context.createTokenInstance(step,uid,playerId):{...createCardInstance(step.tokenId,playerId,uid,{zone:"hand"}),isToken:true};if(!instance||instance.uid!==uid||instance.cardId!==step.tokenId||instance.ownerPlayerId!==playerId||instance.controllerPlayerId!==playerId)return false;instance.isToken=true;cards.push(instance);}context.player.hand.push(...cards);for(const card of cards){context.onTokenCreated?.(card,step,context);context.emitEvent?.({type:"card.created",cardInstanceId:card.uid,controllerPlayerId:playerId,previousLocation:"outside",currentLocation:"hand"});}return cards.length;}
    }),
    "create-crest": Object.freeze({
      validate(step, context) {
        const definition = typeof context.cardDefinitionForId === "function" ? context.cardDefinitionForId(step?.cardId) : null;
        return step?.target === "controller" && typeof step.cardId === "string" && typeof step.cardName === "string" &&
          context.player?.playerId && context.player.playerId === context.actorPlayerId && Array.isArray(context.player.crests) &&
          typeof context.createCrestUid === "function" && typeof context.createCrestInstance === "function" && typeof context.locateCardInstance === "function" &&
          definition?.id === step.cardId && definition?.name === step.cardName &&
          (/\bcrest\b/i.test(String(definition.type || "")) || /^\s*crest\b/i.test(String(definition.text || "")));
      },
      apply(step, context) {
        const playerId = context.player.playerId, uid = context.createCrestUid(step, context);
        if (typeof uid !== "string" || !uid || uid.length > 180 || context.locateCardInstance(context.match, uid)) return false;
        const instance = context.createCrestInstance(step, uid, playerId);
        if (!instance || instance.uid !== uid || String(instance.cardId) !== step.cardId ||
            instance.ownerPlayerId !== playerId || instance.controllerPlayerId !== playerId) return false;
        context.player.crests.push(instance);
        context.onCrestCreated?.(instance, step, context);
        context.emitEvent?.({ type: "card.created", cardInstanceId: uid, controllerPlayerId: playerId, previousLocation: "outside", currentLocation: "crest" });
        return { crestCardId: step.cardId, crestCardUid: uid };
      }
    })
  });
  function hasActiveAbilityKeyword(card,keyword,location){
    const expected=String(keyword||"").trim().toLowerCase();if(!card||!expected)return false;
    const zone=String(location||"").toLowerCase(),circle=zone==="vanguard"?"vanguard":zone==="guardian"||zone==="guardian circle"?"guardian":/^(?:rear-|accel-)/.test(zone)?"rear-guard":zone==="hand"?"hand":zone==="soul"?"soul":zone==="drop"?"drop":zone==="bind"?"bind":zone==="damage"?"damage":null;
    return parseCardAbilitiesCached(card).some(ability=>ability.kind==="CONT"&&(ability.definition?.keywords||[]).some(value=>String(typeof value==="string"?value:value?.name||"").trim().toLowerCase()===expected)&&(!ability.requiredLocation?.length||Boolean(circle&&ability.requiredLocation.includes(circle))));
  }
  function matchesTargetFilter(filter = {}, context = {}) {
    const targetActiveKeywords = new Set((context.targetActiveKeywords || []).map(value => String(typeof value === "string" ? value : value?.name || "").trim().toLowerCase()).filter(Boolean));
    if((hasActiveAbilityKeyword(context.targetCard,"resist",context.targetZone)||targetActiveKeywords.has("resist"))&&(!context.sourceControllerPlayerId||!context.targetControllerPlayerId||context.sourceControllerPlayerId!==context.targetControllerPlayerId))return false;
    if (filter.controller === "source-controller" && (!context.targetControllerPlayerId || !context.sourceControllerPlayerId || context.targetControllerPlayerId !== context.sourceControllerPlayerId)) return false;
    if (filter.excludeSource && context.target?.uid === context.source?.uid) return false;
    if (filter.locked === true && context.target?.locked !== true) return false;
    if (filter.locked === false && context.target?.locked === true) return false;
    if (filter.cardType === "unit" && !/\b(?:unit|trigger)\b/i.test(String(context.targetCard?.type||""))) return false;
    if (filter.cardType === "normal-unit" && (String(context.targetCard?.type||"").toLowerCase() !== "unit" || String(context.targetCard?.trigger||context.target?.triggerType||context.target?.trigger||"").trim())) return false;
    if (filter.trigger && String(context.targetCard?.trigger||"").toLowerCase() !== String(filter.trigger).toLowerCase()) return false;
    if (filter.controller === "opponent" && (!context.targetControllerPlayerId || !context.opponentPlayerId || context.targetControllerPlayerId !== context.opponentPlayerId)) return false;
    if (filter.maxGrade !== undefined && (!Number.isFinite(Number(context.targetCard?.grade)) || Number(context.targetCard.grade) > Number(filter.maxGrade))) return false;
    if (filter.minGrade !== undefined && (!Number.isFinite(Number(context.targetCard?.grade)) || Number(context.targetCard.grade) < Number(filter.minGrade))) return false;
    const targetLocation=context.targetZone==="vanguard"?"vanguard":/^(?:rear-(?:left|right|back-(?:left|center|right))|accel-\d+)$/.test(String(context.targetZone||""))?"rear-guard":undefined;
    if (filter.cardName && !cardHasName(context.targetCard, filter.cardName,{location:targetLocation})) return false;
    if (Array.isArray(filter.cardNamesAny) && !filter.cardNamesAny.some(name => cardHasName(context.targetCard, name, { location: targetLocation }))) return false;
    if (filter.cardNameContains && !cardHasName(context.targetCard, filter.cardNameContains, { contains: true,location:targetLocation })) return false;
    if(filter.abilityKeyword&&!cardHasAbilityKeyword(context.targetCard,filter.abilityKeyword))return false;
    if(Array.isArray(filter.abilityKeywordsAny)&&!filter.abilityKeywordsAny.some(keyword=>cardHasAbilityKeyword(context.targetCard,keyword)))return false;
    if (filter.clan) {
      if (!hasAbilityKeyword(context.targetCard,"all-clans-and-nations")) {
      const clan=normalizeClanName(filter.clan),declared=getCardClans(context.targetCard,{...context,location:targetLocation});
      if(!declared.some(value=>normalizeClanName(value)===clan))return false; }
    }
    if(filter.nation){const nation=String(filter.nation).trim().toLowerCase(),declared=[context.targetCard?.nation,...(context.targetCard?.nations||[])].filter(Boolean).map(value=>String(value).trim().toLowerCase());if(!hasAbilityKeyword(context.targetCard,"all-clans-and-nations")&&!declared.includes(nation))return false}
    if(filter.race){const race=String(filter.race).trim().toLowerCase(),declared=[context.targetCard?.race,...(context.targetCard?.races||[])].filter(Boolean).map(value=>String(value).trim().toLowerCase()),printed=String(context.targetCard?.text||"").split(/\r?\n/)[0].split("/").slice(1).map(value=>value.trim().toLowerCase());if(!declared.includes(race)&&!printed.includes(race))return false}
    if (filter.mustBeAttacked && context.isBeingAttacked !== true) return false;
    if (filter.notBeingAttacked && context.isBeingAttacked === true) return false;
    if (filter.zone === "rear-guard" && !/^(?:rear-(?:left|right|back-(?:left|center|right))|accel-\d+)$/.test(String(context.targetZone || ""))) return false;
    if (filter.zone === "vanguard" && context.targetZone !== "vanguard") return false;
    if (filter.zone === "bind" && context.targetZone !== "bind") return false;
    if (filter.row === "front" && !["vanguard","rear-left","rear-right"].includes(String(context.targetZone||"")) && !/^accel-\d+$/.test(String(context.targetZone||""))) return false;
    if (filter.row === "back" && !["rear-back-left","rear-back-center","rear-back-right"].includes(String(context.targetZone||""))) return false;
    return true;
  }
  function normalizePrintedText(text) { return String(text || "").replace(/\s+/g, " ").trim(); }
  function stripKnownCardCatalogControlHints(text) {
    return String(text || "").replace(/\r?\n\s*\(SHIFT \+ left click to count up attacks\.\)\s*\r?\n\s*\(SHIFT \+ right click to count down attacks\.\)\s*\r?\n\s*\(Middle click or hover and press SPACE to set number of attacks\.\)\s*$/i, "").replace(/\r?\n\s*\(SHIFT \+ left click to create Accel gift\.\)\s*$/i, "").trim();
  }
  function normalizeClanName(value){return String(value||"").trim().replace(/^the\s+/i,"").toLocaleLowerCase()}
  function uniqueClanNames(values){const seen=new Set(),result=[];for(const value of Array.isArray(values)?values:[]){const name=String(value||"").trim(),key=normalizeClanName(name);if(name&&key&&!seen.has(key)){seen.add(key);result.push(name)}}return result}
  function getDeclaredCardClans(card){
    if(!card||typeof card!=="object")return[];
    const declared=uniqueClanNames([card.clan,...(Array.isArray(card.clans)?card.clans:[])]);if(declared.length)return declared;
    // Newer cards store a Nation separately; their first text-header field is not a Clan.
    if(String(card.nation||"").trim()||(Array.isArray(card.nations)&&card.nations.length))return[];
    const printedHeader=String(card.text||"").split(/\r?\n/)[0].split("/")[0].trim();return printedHeader?[printedHeader]:[];
  }
  function controllerVanguardClansFromContext(context={}){
    for(const key of ["targetControllerVanguardClans","controllerVanguardClans","vanguardClans"])if(Array.isArray(context[key]))return uniqueClanNames(context[key]);
    const player=context.targetPlayer||context.controllerPlayer||context.player||null;
    const instance=context.targetControllerVanguard||context.controllerVanguard||context.vanguard||player?.vanguard||null;
    if(!instance)return[];
    const definition=typeof context.cardDefinitionForInstance==="function"?context.cardDefinitionForInstance(instance):null;
    return getDeclaredCardClans(definition||instance.definition||instance);
  }
  function vanguardHasOnlyClan(clans,clan){const actual=uniqueClanNames(clans).map(normalizeClanName),expected=normalizeClanName(clan);return Boolean(expected&&actual.length===1&&actual[0]===expected)}
  function getCardClans(card,context={}){
    const staticClans=getDeclaredCardClans(card);if(!card||typeof card!=="object")return staticClans;
    const abilities=[...getReviewedAbilityDefinitionsForCard(card.cardId||card.id),...parseCardAbilitiesCached(card).map(item=>item.definition).filter(Boolean)],seen=new Set(),vanguardClans=controllerVanguardClansFromContext(context);
    for(const ability of abilities){
      const effect=(ability?.clanIdentityEffects||[]).find(item=>item?.type==="conditional-clan-only"&&item.duration==="continuous");
      if(!effect||ability.kind!=="CONT"||ability.requiredLocation?.length)continue;
      const clan=String(effect.clan||"").trim(),key=normalizeClanName(clan);if(!key||seen.has(key))continue;seen.add(key);
      if(vanguardHasOnlyClan(vanguardClans,clan))return[clan];
    }
    return staticClans;
  }
  function contextCardClans(card,context={}){
    const definition=typeof context.cardDefinitionForInstance==="function"?context.cardDefinitionForInstance(card):null;
    return getCardClans(definition||card?.definition||card,{...context,location:card?.zone||context.location});
  }
  function compileConditionalClanOnlyIdentityDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="CONT")return null;
    const match=normalizePrintedText(printedText).match(/^CONT:\s*If you have a vanguard with only [«<]([^»>]+)[»>] for its clan, this card is only from [«<]([^»>]+)[»>]\.$/i);
    if(!match||!match[1].trim()||normalizeClanName(match[1])!==normalizeClanName(match[2]))return null;
    const clan=match[1].trim(),condition={type:"controller-vanguard-has-only-clan",value:clan},cardReferences={"cfa-12845":"DZ-BT03/FR33EN","cfa-12914":"DZ-BT03/023EN","cfa-12924":"DZ-BT03/024EN","cfa-12926":"DZ-BT03/FR31EN","cfa-13603":"DZ-BT06/039EN","cfa-13634":"DZ-BT06/SR05EN"},cardNumber=cardReferences[String(cardId)],officialReference=cardNumber?`https://en.cf-vanguard.com/cardlist/?cardno=${encodeURIComponent(cardNumber)}`:"https://en.cf-vanguard.com/cardlist/";
    return{id:abilityId,cardId:String(cardId),kind,printedText,requiredLocation:[],conditions:[condition],conditionsReviewed:true,costs:[],costsReviewed:true,choicesReviewed:true,clanIdentityEffects:[{type:"conditional-clan-only",clan,condition,duration:"continuous"}],source:{dataset:"Bushiroad official card list",snapshotDate:"2026-10-30",officialReference,rulesReference:"https://en.cf-vanguard.com/howto/",rulesSection:"Comprehensive Rules 4.59 §11.1.1.3.1",patternId:"cont-conditional-clan-only-identity-v1",review:"Exact, zone-unspecified CONT template. The card's effective clan is this single clan only while its controller has a Vanguard whose effective clan set contains exactly this clan. The condition is evaluated from the controller's current Vanguard, not ownership or the card's printed nation; without a matching Vanguard the effect is inactive. This is continuous identity metadata, not an AUTO/ACT prompt."}};
  }
  function compileContinuousCardNameAliasDefinition(cardId,abilityId,kind,printedText){
    const match=normalizePrintedText(printedText).match(/^(?:CONT:\s*)?This (?:card|unit) is (?:also )?regarded as ["“]([^"”]+)["”]\.?(?![\s\S])/i);
    if(kind!=="CONT"||!match)return null;
    return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",officialReference:"https://en.cf-vanguard.com/wordpress/wp-content/uploads/Cardfight-Vanguard-Comprehensive-Rules-4.52.pdf",patternId:"cont-card-name-alias-v1",review:"Exact zone-unspecified CONT name-alias wording. Comprehensive Rules 4.52 section 2.1.2 says this ability is active in all zones."},keywords:[{name:"card-name-alias",value:match[1]}]};
  }
  function compileContinuousVanguardCardNameAliasDefinition(cardId,abilityId,kind,printedText){
    const match=normalizePrintedText(printedText).match(/^CONT \[VC\]: This (?:unit|card) is (?:also )?regarded as ["“]([^"”]+)["”]\.?(?![\s\S])/i);
    if(kind!=="CONT"||!match)return null;
    return{id:abilityId,cardId,kind,printedText,requiredLocation:["vanguard"],source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",officialReference:"https://en.cf-vanguard.com/wordpress/wp-content/uploads/Cardfight-Vanguard-Comprehensive-Rules-4.52.pdf",patternId:"cont-vanguard-card-name-alias-v1",review:"Exact VC-only CONT alias wording. The alias is active only while this exact source is on a Vanguard Circle; it is not a general card-name property in hand, deck, or other circles."},keywords:[{name:"card-name-alias",value:match[1]}]};
  }
  function compileContinuousVanguardRearGuardCardNameAliasDefinition(cardId,abilityId,kind,printedText){
    const match=normalizePrintedText(printedText).match(/^CONT \[VC\/RC\]: This (?:unit|card) is (?:also )?regarded as ["“]([^"”]+)["”]\.?(?![\s\S])/i);
    if(kind!=="CONT"||!match)return null;
    return{id:abilityId,cardId,kind,printedText,requiredLocation:["vanguard","rear-guard"],source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",officialReference:"https://en.cf-vanguard.com/wordpress/wp-content/uploads/Cardfight-Vanguard-Comprehensive-Rules-4.52.pdf",patternId:"cont-vc-rc-card-name-alias-v1",review:"Exact VC/RC-only CONT name alias. It is active only while this exact source instance is on a Vanguard or Rear-Guard Circle; it does not change the name in hand, deck, soul, drop, or other zones."},keywords:[{name:"card-name-alias",value:match[1]}]};
  }
  function compileContinuousNamedDeckLimitDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="CONT")return null;
    const match=normalizePrintedText(printedText).match(/^CONT:\s*You may (?:only )?have up to (\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve) (?:(?:cards?\s+named)\s+)?["“]([^"”]+)["”] in (?:a|your) deck\.?$/i);
    if(!match)return null;
    const words={one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10,eleven:11,twelve:12},maximum=Number.isInteger(Number(match[1]))?Number(match[1]):words[match[1].toLowerCase()],cardName=match[2].trim();
    if(!Number.isSafeInteger(maximum)||maximum<1||maximum>50||!cardName)return null;
    return{id:abilityId,cardId,kind,printedText,choicesReviewed:true,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"cont-named-deck-copy-limit-v1",review:"Exact named deck construction restriction. Applies across same-name prints in the main deck and is evaluated by trusted deck validation; this CONT ability is never manually activated."},continuousRestrictions:[{type:"named-deck-copy-limit",cardName,maximum}]};
  }
  function compileAutoVanguardGradeClanPlacementPowerDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;
    const text=normalizePrintedText(printedText),match=text.match(/^AUTO\s*\[RC\]:\s*When (?:(?:a grade (\d+) [«<]([^»>]+)[»>] is placed on your VC)|(?:your grade (\d+) [«<]([^»>]+)[»>] is placed on VC)), this unit gets power \+(\d+) until (?:the )?end of turn\.$/i);
    if(!match)return null;
    const grade=Number(match[1]||match[3]),clan=(match[2]||match[4]).trim(),amount=Number(match[5]);
    if(!Number.isSafeInteger(grade)||grade<0||!clan||!positiveInteger(amount))return null;
    return{id:abilityId,cardId,kind,printedText,requiredLocation:["rear-guard"],trigger:{status:"recognized-trigger",eventType:"card.placed",subject:"vanguard",circles:["vanguard"]},conditions:[{type:"event-subject-grade-equals",count:grade},{type:"event-subject-has-clan",value:clan}],source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-rc-own-vanguard-grade-clan-placement-power-v1",review:"Exact cross-unit AUTO template: the source must already be the controller's Rear-Guard when that controller's exact Vanguard instance is placed on VC; the placed Vanguard's printed grade and clan are matched from the event subject before granting only the source the printed end-of-turn power."},effects:[{op:"modify-power",target:"source",amount,duration:"turn"}]};
  }
  function compileAutoDamageZoneClanVanguardSourcePowerDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;
    const text=normalizePrintedText(printedText);
    if(text!=="AUTO [VC/RC]: When a card is put into your damage zone, if you have an «Angel Feather» vanguard, this unit gets power +2000 until end of turn.")return null;
    return{id:abilityId,cardId,kind,printedText,requiredLocation:["vanguard","rear-guard"],trigger:{status:"recognized-trigger",eventType:"card.damage_moved",subject:"any",destinationLocation:"damage",subjectControllerRelation:"source-controller"},conditions:[{type:"controller-vanguard-has-clan",value:"Angel Feather"}],conditionsReviewed:true,costs:[],costsReviewed:true,optional:false,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-vc-rc-own-damage-zone-angel-feather-vanguard-power-turn-v1",review:"Exact AUTO family on Thousand Ray Pegasus, Million Ray Pegasus, and The Phoenix, Calamity Flame. Only a card entering this controller's Damage Zone triggers the exact VC/RC source instance; its controller must have an Angel Feather Vanguard, and the +2000 expires at the active turn's end even when this trigger occurs during the opponent's turn."},effects:[{op:"modify-power",target:"source",amount:2000,duration:"turn",expiry:"active-turn"}]};
  }
  function compileOtherRearGuardPlacementPowerDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;
    const text=normalizePrintedText(printedText),match=text.match(/^AUTO \[VC\/RC\]: When your other rear-guard is placed, this unit gets power \+(\d+) until end of turn\.$/i);
    if(!match)return null;
    const amount=Number(match[1]);if(!positiveInteger(amount))return null;
    return{id:abilityId,cardId,kind,printedText,requiredLocation:["vanguard","rear-guard"],trigger:{status:"recognized-trigger",eventType:"card.placed",subject:"any",circles:["rear-guard"],excludeSourceAsSubject:true,subjectControllerRelation:"source-controller"},source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-other-friendly-rearguard-placement-source-power-turn-v1",review:"Exact cross-unit placement AUTO. The exact source remains on its VC or RC; a different card instance controlled by the same player must actually enter an RC. Only that source receives the printed power until turn end."},effects:[{op:"modify-power",target:"source",amount,duration:"turn"}]};
  }
  function compileSameNameVanguardRideRestrictionDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="CONT"||!/^CONT:\s*You cannot ride a unit with a different card name from your vanguard\.$/i.test(normalizePrintedText(printedText)))return null;
    return{id:abilityId,cardId,kind,printedText,requiredLocation:["crest"],source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"cont-crest-ride-same-name-vanguard-v1",review:"Exact Crest CONT wording. The restriction is active for its controller while this card is in their Crest zone and compares the candidate ride with the current Vanguard, including structured card-name aliases."},continuousRestrictions:[{type:"ride-same-name-as-vanguard"}]};
  }
  function compileCrestNamedRideRestrictionDefinition(cardId,abilityId,kind,printedText){
    const id=String(cardId),name=CREST_NAMED_ORIGINAL_POWER_FRAGMENTS[id];
    if(!name||kind!=="CONT"||abilityId!==`${id}:0`)return null;
    const text=normalizePrintedText(printedText).replace(/[’‘]/g,"'").replace(/[“”]/g,'"').replace(/\s+/g," ").trim();
    const match=id==="cfa-10476"
      ? text.match(/^CONT:\s*You can Stride, and cannot ride any grade 3 or greater card without "([^"]+)" in its card name\.$/i)
      : text.match(/^CONT:\s*You can perform Stride, and cannot ride grade 3 or greater cards without "([^"]+)" in their card names\.$/i);
    if(!match||match[1]!==name)return null;
    const source=CREST_NAMED_ORIGINAL_POWER_SOURCES[id];
    return{id:String(abilityId),cardId:id,kind,printedText,requiredLocation:["crest"],conditionsReviewed:true,costsReviewed:true,choicesReviewed:true,
      source:{dataset:"Bushiroad official card text",snapshotDate:"2026-11-06",...source,officialTextVerified:true,rulesReference:"https://en.cf-vanguard.com/wordpress/wp-content/uploads/Cardfight-Vanguard-Comprehensive-Rules-4.52.pdf",patternId:"cont-crest-grade-three-named-ride-restriction-v1",review:`Bushiroad's exact Crest text allows Stride and restricts rides: Grade 3 or greater cards ridden by this Crest's controller must have "${name}" in their card names. The restriction is checked against the exact candidate ride and is active only while this source is in the Crest zone.`},
      continuousRestrictions:[{type:"ride-grade-three-name-restricted",minimumGrade:3,name}]};
  }
  function compileRestraintRestrictionDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="CONT")return null;
    const text=normalizePrintedText(printedText);
    if(/^CONT \[RC\]: Restraint\.$/i.test(text))return{id:abilityId,cardId,kind,printedText,requiredLocation:["rear-guard"],source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"cont-rc-restraint-cannot-attack-v1",review:"Exact RC Restraint keyword ability. The source cannot attack only while it is on a Rear-Guard Circle; moving it to another zone ends this location-scoped restriction. It is continuous, not manually activated."},keywords:["restraint"],continuousRestrictions:[{type:"restraint"}]};
    if(!/^CONT \[VC\/RC\]: Restraint \(This unit cannot attack\.\)$/i.test(text))return null;
    return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"cont-vc-rc-restraint-cannot-attack-v1",review:"Exact Restraint keyword reminder text. This continuous restriction prevents this exact unit from attacking while it is on VC or RC; it is not a manual activation."},keywords:["restraint"],continuousRestrictions:[{type:"restraint"}]};
  }
  function compileContinuousVanguardCannotBeBoostedDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="CONT"||!/^CONT \[VC\]: Your units cannot boost this unit\.$/i.test(normalizePrintedText(printedText)))return null;
    return{id:abilityId,cardId,kind,printedText,requiredLocation:["vanguard"],source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"cont-vanguard-cannot-be-boosted-v1",review:"Exact VC restriction wording. It prevents a controlled back-row unit from boosting this specific Vanguard; it does not prohibit the Vanguard from attacking."},continuousRestrictions:[{type:"cannot-be-boosted"}]};
  }
  function compileContinuousRearGuardCannotBeBoostedDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="CONT"||!/^CONT \[RC\]: This unit cannot be boosted\.$/i.test(normalizePrintedText(printedText)))return null;
    return{id:abilityId,cardId,kind,printedText,requiredLocation:["rear-guard"],source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"cont-rear-guard-cannot-be-boosted-v1",review:"Exact RC continuous restriction wording. It prevents another unit from boosting this exact source while it is on a Rear-Guard Circle; it does not restrict the unit from attacking."},continuousRestrictions:[{type:"cannot-be-boosted"}]};
  }
  function compileContinuousInterceptKeywordDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="CONT")return null;
    const match=normalizePrintedText(printedText).match(/^CONT \[RC\/GC\]: This unit gets ["“]Intercept["”], and it gets shield \+(\d+)\.$/i);
    if(!match)return null;
    const amount=Number(match[1]);if(!positiveInteger(amount))return null;
    return{id:abilityId,cardId,kind,printedText,requiredLocation:["rear-guard","guardian"],source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",officialReference:"https://en.cf-vanguard.com/wordpress/wp-content/uploads/Cardfight-Vanguard-Comprehensive-Rules-4.52.pdf",patternId:"cont-rc-gc-grant-intercept-shield-v1",review:"Exact dual-circle CONT wording. Grants Intercept while on RC and shield while on RC or GC; intercept timing and front-row/untargeted restrictions are checked by the shared intercept legality path."},keywords:["intercept"],effects:[{op:"continuous-shield",target:"source",amount,duration:"continuous",condition:{op:"always"}}]};
  }
  function compileContinuousFrontRowInterceptAbilitySuppressionDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="CONT")return null;
    const text=normalizePrintedText(printedText).replace(/[’‘]/g,"'").replace(/[“”]/g,'"').replace(/\s+/g," ").trim();
    const exactTextVariants=[
      "CONT [Front Row RC]: During your turn, AUTO abilities cannot activate from your opponent's intercepts, and all of your opponent's units that were put on GC from RC lose all of their CONT and AUTO abilities.",
      "[CONT]Front Row (RC):During your turn, your opponent's intercept does not activate [AUTO] abilities, and all of your opponent's units put on (GC) from (RC) lose all of their [CONT] and [AUTO] abilities.",
      "[CONT](Front Row RC):During your turn, the [AUTO] abilities cannot activate by your opponent's intercepts, and all of your opponent's units put on (GC) from (RC) lose all of their [CONT] abilities and [AUTO] abilities."
    ];
    if(!exactTextVariants.some(expected=>text.toLocaleLowerCase()===expected.toLocaleLowerCase()))return null;
    return{id:abilityId,cardId:String(cardId),kind,printedText,requiredLocation:["rear-guard"],conditionsReviewed:true,costsReviewed:true,choicesReviewed:true,optional:false,
      source:{dataset:"Bushiroad official card list plus Cardfight Area catalog snapshot",snapshotDate:"2026-11-03",officialReference:"https://en.cf-vanguard.com/cardlist/cardsearch/?expansion=229",rulesReference:"https://en.cf-vanguard.com/wordpress/wp-content/uploads/Cardfight-Vanguard-Comprehensive-Rules-4.52.pdf",officialReferences:["https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT04%2FFR33EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT04%2F020EN&expansion=229&view=text","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT04%2F040EN","https://en.cf-vanguard.com/cardlist/cardsearch/?expansion=229&s_param=d-Keter+Sanctuary&sort=no&view=text","https://en.cf-vanguard.com/cardlist/cardsearch/?expansion=229&s_param=d-Dark+States&sort=no&view=text"],patternId:"cont-front-row-opponent-intercept-ability-negation-v1",review:"Bushiroad's official English card-list text confirms the five verified variants in this family; the exact legacy catalog variant and the exact Guncannon wording variant are separately accepted without fuzzy text matching. During its controller's turn, while this exact face-up source remains on a front-row Rear-Guard Circle, its opponent's units moved from RC to GC have their AUTO and CONT abilities suppressed. The source controller, target controller, target's previous location, and current GC location are checked from authoritative instance state."},
      continuousEffects:[{type:"suppress-abilities",target:"opponent-intercepted-guardian-unit",abilityKinds:["AUTO","CONT"],duration:"continuous",sourceCircle:"front-row",targetZone:"guardian",targetEntryLocation:"rear-guard",condition:{op:"controller-turn"}}],effects:[]};
  }
  function compileContinuousNamedVanguardBackRowInterceptDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="CONT")return null;
    const text=normalizePrintedText(printedText).replace(/[“”]/g,'"').replace(/\s+/g," ").trim();
    const match=text.match(/^CONT \[RC\/GC\]: If you have a grade (\d+) or greater vanguard with "([^"]+)" in its card name, this unit gets "Intercept", can intercept from the back row, and gets shield \+(\d+)\.$/i);
    if(!match)return null;
    const minimumGrade=Number(match[1]),vanguardName=match[2].trim(),shield=Number(match[3]);
    if(!Number.isInteger(minimumGrade)||minimumGrade<0||!vanguardName||!positiveInteger(shield))return null;
    const condition={op:"all",conditions:[{op:"controller-vanguard-grade-at-least",grade:minimumGrade},{op:"controller-vanguard-card-name-contains",name:vanguardName}]};
    return{id:abilityId,cardId:String(cardId),kind,printedText,requiredLocation:["rear-guard","guardian"],conditionsReviewed:true,costsReviewed:true,choicesReviewed:true,costs:[],optional:false,
      source:{dataset:"Bushiroad official card list",snapshotDate:"2026-11-01",officialReference:"https://en.cf-vanguard.com/cardlist/",rulesReference:"https://en.cf-vanguard.com/wordpress/wp-content/uploads/Cardfight-Vanguard-Comprehensive-Rules-4.52.pdf",patternId:"cont-rc-gc-named-vanguard-back-row-intercept-shield-v1",review:"Exact conditional dual-circle CONT family. The current controller Vanguard must meet the printed minimum grade and contain the printed card-name phrase. Only then does this source gain Intercept and back-row Intercept while on RC, and +shield while on RC or GC. Conditions are re-evaluated from current instance and controller state; the reducer separately validates the opposing attack, target exclusion, and guard-step timing."},
      conditions:[{type:"controller-vanguard-grade-at-least",count:minimumGrade},{type:"controller-vanguard-name-contains",value:vanguardName}],
      continuousEffects:[{type:"grant-keyword",target:"source",keyword:"intercept",duration:"continuous",condition},{type:"grant-keyword",target:"source",keyword:"back-row-intercept",duration:"continuous",condition}],
      effects:[{op:"continuous-shield",target:"source",amount:shield,duration:"continuous",condition}]};
  }
  function cardDefinitionRaceValues(definition) {
    const textRaceLabels=String(definition?.text||"").split(/\r?\n/,1)[0].split("/").slice(1).map(value=>value.trim()).filter(Boolean);
    return [...new Set([definition?.race,...(Array.isArray(definition?.races)?definition.races:[]),...textRaceLabels].filter(value=>typeof value==="string"&&value.trim()).map(value=>value.trim()))];
  }
  function getControllerMemoryCards(player, cardDefinitionForId) {
    if (!player || typeof player.playerId !== "string" || !player.playerId || !Array.isArray(player.orders)) return [];
    return player.orders
      .filter(card => card && typeof card.uid === "string" && card.uid && (!card.controllerPlayerId || card.controllerPlayerId === player.playerId))
      .map(card => {
        const definition = typeof cardDefinitionForId === "function" ? cardDefinitionForId(String(card.cardId || "")) : null;
        const races = cardDefinitionRaceValues(definition);
        return {
          uid: card.uid,
          ownerPlayerId: card.ownerPlayerId || null,
          controllerPlayerId: player.playerId,
          zone: "memory",
          faceDown: card.faceDown === true || card.faceUp === false,
          faceUp: card.faceDown !== true && card.faceUp !== false,
          names: getCardNames(definition, { location: "memory" }),
          race: races[0] || "",
          races
        };
      });
  }  function getCardNames(card,{location}={}){
    const names=new Set();const printed=String(card?.name||card?.cardName||"").trim();if(printed)names.add(printed);
    if(!card)return[];
    const reviewed=getReviewedAbilityDefinitionsForCard(card.cardId||card.id);
    for(const ability of [...reviewed,...parseCardAbilities(card).map(item=>item.definition).filter(Boolean)])if(ability.kind==="CONT"&&(!ability.requiredLocation?.length||location&&ability.requiredLocation.includes(location)))for(const keyword of ability.keywords||[])if(keyword?.name==="card-name-alias"&&typeof keyword.value==="string"&&keyword.value.trim())names.add(keyword.value.trim());
    return [...names];
  }
  function cardHasName(card,name,{contains=false,location}={}){const expected=String(name||"").trim().toLocaleLowerCase();if(!expected)return false;return getCardNames(card,{location}).some(value=>contains?value.toLocaleLowerCase().includes(expected):value.toLocaleLowerCase()===expected)}
  function cardsShareName(left,right,{leftLocation,rightLocation}={}){const names=new Set(getCardNames(right,{location:rightLocation}).map(name=>name.toLocaleLowerCase()));return getCardNames(left,{location:leftLocation}).some(name=>names.has(name.toLocaleLowerCase()))}
  function cardHasLimitBreakFourAbility(card){return Boolean(card&&typeof card==="object"&&parseCardAbilitiesCached(card).some(ability=>(ability.conditions||[]).some(condition=>condition?.type==="limit-break-active"&&Number(condition.count)===4)))}
  function cardHasAbilityKeyword(card,keyword){
    const expected=String(keyword||"").trim().toLocaleLowerCase();if(!card||!expected)return false;
    if(expected==="glitter"){
      const cardId=typeof card==="string"||typeof card==="number"?String(card):String(card.id||card.cardId||"");
      const authoritative=cardAbilityKeywordIndex.get(cardId);
      if(authoritative)return authoritative.includes("glitter");
      return Boolean(typeof card==="object"&&typeof card.text==="string"&&/^\s*glitter\s*\(\s*this card is a glitter\b/im.test(card.text));
    }
    if (getCardAbilityKeywords(card).includes(expected)) return true;
    const direct=String(card.text||"").split(/\r?\n/).some(line=>line.trim().toLocaleLowerCase().startsWith(expected+" - ")&&/\b(?:AUTO|ACT|CONT)\b/i.test(line));if(direct)return true;
    return parseCardAbilities(card).some(ability=>{const raw=String(ability.raw||"").trim().replace(/^\s*\[[^\]]+\]\s*:?\s*/,""),prefix=raw.split(/:\s*/)[0].trim().toLocaleLowerCase(),normalized=prefix.replace(/[^a-z0-9]+/g," ").trim();return normalized===expected||normalized.startsWith(expected+" ")||(/^generation break\b/.test(normalized)&&(" "+normalized+" ").includes(" "+expected+" "));});
  }
  function isValidStructuredTriggerSchema(trigger) {
    if (trigger == null) return true;
    if (typeof trigger !== "object" || Array.isArray(trigger)) return false;
    if (Object.hasOwn(trigger, "destinationPosition") && !["top", "bottom"].includes(trigger.destinationPosition)) return false;
    if (Object.hasOwn(trigger, "effectCause") && !["card-effect", "card-ability"].includes(trigger.effectCause)) return false;
    if (Object.hasOwn(trigger, "effectSourceControllerRelation") && !["source-controller", "opponent"].includes(trigger.effectSourceControllerRelation)) return false;
    if (Object.hasOwn(trigger, "abilitySourceLocation")) {
      const location = trigger.abilitySourceLocation;
      const zones = new Set(["vanguard", "rear-guard", "hand", "deck", "damage", "drop", "soul", "bind", "order", "crest", "guardian", "trigger", "extra", "g-deck", "g-zone", "removed"]);
      const circles = new Set(["vanguard", "guardian", "rear-left", "rear-right", "rear-back-left", "rear-back-center", "rear-back-right"]);
      if (!location || typeof location !== "object" || Array.isArray(location) ||
          Object.keys(location).some(key => !["zone", "circle"].includes(key)) ||
          !zones.has(location.zone) || Object.hasOwn(location, "circle") && location.circle != null &&
            !(circles.has(location.circle) || /^accel-\d+$/i.test(String(location.circle)))) return false;
    }
    if (trigger.effectSourceControllerRelation != null && !["card-effect", "card-ability"].includes(trigger.effectCause)) return false;
    if (trigger.anyOf != null) {
      if (!Array.isArray(trigger.anyOf) || trigger.anyOf.length === 0) return false;
      for (const branch of trigger.anyOf) {
        if (!branch || typeof branch !== "object" || Array.isArray(branch)) return false;
        if (!isValidStructuredTriggerSchema({ ...trigger, ...branch, anyOf: branch.anyOf })) return false;
      }
    }
    return true;
  }
  function registerAbilityDefinitions(definitions) {
    if (!Array.isArray(definitions)) throw new TypeError("Ability definitions must be an array.");
    for (const definition of definitions) {
      const keywordOnly=definition?.kind==="CONT"&&(Array.isArray(definition.keywords)&&definition.keywords.length>0||Array.isArray(definition.continuousRestrictions)&&definition.continuousRestrictions.length>0||Array.isArray(definition.continuousEffects)&&definition.continuousEffects.length>0||Array.isArray(definition.clanIdentityEffects)&&definition.clanIdentityEffects.length>0);
      if (!definition?.id || !definition.cardId || !definition.kind || !definition.printedText || ((!Array.isArray(definition.effects) || !definition.effects.length) && !keywordOnly)) throw new TypeError("A reviewed ability definition is incomplete.");
      if (!isValidStructuredTriggerSchema(definition.trigger)) throw new TypeError("A reviewed ability definition contains invalid structured trigger fields.");
      if((definition.clanIdentityEffects||[]).some(effect=>definition.kind!=="CONT"||effect?.type!=="conditional-clan-only"||typeof effect.clan!=="string"||!effect.clan.trim()||effect.duration!=="continuous"||effect.condition?.type!=="controller-vanguard-has-only-clan"||String(effect.condition.value||"").trim().toLocaleLowerCase()!==effect.clan.trim().toLocaleLowerCase()))throw new TypeError("A CONT ability contains an unsupported or invalid clan identity effect.");
      if((definition.continuousRestrictions||[]).some(restriction=>restriction?.type==="ride-grade-three-name-restricted"&&(definition.kind!=="CONT"||definition.source?.patternId!=="cont-crest-grade-three-named-ride-restriction-v1"||definition.requiredLocation?.length!==1||definition.requiredLocation[0]!=="crest"||Number(restriction.minimumGrade)!==3||restriction.name!==CREST_NAMED_ORIGINAL_POWER_FRAGMENTS[String(definition.cardId)])))throw new TypeError("A named Crest ride restriction must match its exact card and rules template.");
      if((definition.continuousEffects||[]).some(effect=>{
        if(definition.kind!=="CONT"||effect?.duration!=="continuous"||!continuousConditionSupported(effect.condition))return true;
        if(effect.type==="grant-keyword"){
          if(effect.target==="controller-rear-guards-of-grade")return effect.keyword!=="boost"||!Number.isInteger(Number(effect.grade))||Number(effect.grade)<0||Number(effect.grade)>4||effect.duration!=="continuous"||effect.condition?.op!=="always"||definition.source?.patternId!=="cont-order-zone-grade-rearguards-grant-boost-v1"||definition.requiredLocation?.length!==1||definition.requiredLocation[0]!=="order";
          return !(["source","other-friendly-rear-guards-same-column"].includes(effect.target)||effect.target==="other-friendly-rear-guards-same-column")||!continuousGrantKeywords.has(String(effect.keyword||"").trim().toLowerCase())||(effect.target==="other-friendly-rear-guards-same-column"&&(effect.keyword!=="resist"||definition.requiredLocation?.length!==1||definition.requiredLocation[0]!=="rear-guard"));
        }
        if(effect.type==="suppress-abilities")return effect.target!=="opponent-intercepted-guardian-unit"||JSON.stringify(effect.abilityKinds)!==JSON.stringify(["AUTO","CONT"])||effect.sourceCircle!=="front-row"||effect.targetZone!=="guardian"||effect.targetEntryLocation!=="rear-guard"||definition.requiredLocation?.length!==1||definition.requiredLocation[0]!=="rear-guard";
        return true;
      }))throw new TypeError("A CONT ability contains an unsupported or invalid continuous effect.");
      if ((definition.effects||[]).some(effect => {
        if (!effectOperations.has(effect.op)) return true;
        if (effect.op === "create-crest") return effect.target !== "controller" || typeof effect.cardId !== "string" || !effect.cardId || typeof effect.cardName !== "string" || !effect.cardName.trim();
        if (effect.op === "move-source-order-to-hand") {
          const trigger = definition.trigger || {};
          const printed = normalizePrintedText(definition.printedText).replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim();
          return definition.kind !== "AUTO" || definition.source?.patternId !== "auto-order-zone-grade-one-placement-return-source-hand-v1" ||
            !/^AUTO \[Order Zone\]: When your grade 1 card is put into your order zone, put this card into your hand\. \(This effect is mandatory\)$/i.test(printed) ||
            effect.target !== "source" || effect.from !== "order" || JSON.stringify(definition.requiredLocation || []) !== JSON.stringify(["order"]) ||
            trigger.status !== "recognized-trigger" || trigger.eventType !== "card.placed" || trigger.subject !== "any" ||
            JSON.stringify(trigger.circles || []) !== JSON.stringify(["order"]) || trigger.destinationLocation !== "order" ||
            trigger.subjectControllerRelation !== "source-controller" ||
            JSON.stringify(definition.conditions || []) !== JSON.stringify([{ type: "event-subject-grade-equals", count: 1 }]) ||
            definition.conditionsReviewed !== true || definition.costsReviewed !== true || definition.choicesReviewed !== true ||
            definition.optional !== false || definition.canDecline !== false || (definition.costs || []).length !== 0;
        }
        if (effect.op === "attach-top-card-as-equip-gauge") {
          const trigger=definition.trigger||{},printed=normalizePrintedText(definition.printedText).replace(/[’‘]/g,"'").toLowerCase();
          return definition.kind!=="AUTO"||definition.source?.patternId!=="auto-rc-drive-trigger-equip-gauge-v1"||
            printed!=="auto [rc] 1/turn: when your drive check reveals a trigger unit, put the top card of your deck face down as an equip gauge for this unit."||
            effect.target!=="source"||effect.from!=="deck"||effect.destination!=="equip-gauge"||effect.faceDown!==true||
            JSON.stringify(definition.requiredLocation||[])!==JSON.stringify(["rear-guard"])||
            trigger.status!=="recognized-trigger"||trigger.eventType!=="drive.checked"||trigger.subject!=="controller"||trigger.checkKind!=="drive"||trigger.checkedCardHasTriggerUnit!==true||
            definition.usageRestriction?.type!=="once-per-turn"||definition.usageRestriction?.scope!=="ability-instance"||definition.usageRestriction?.reset!=="turn"||
            definition.once!==true||definition.optional!==false||definition.canDecline!==false||definition.conditionsReviewed!==true||definition.costsReviewed!==true||definition.choicesReviewed!==true||
            (definition.conditions||[]).length!==0||(definition.costs||[]).length!==0;
        }
        if (effect.op === "source-power-per-count") return definition.kind !== "AUTO" || !isValidSourcePowerPerCountEffect(effect);
        if (effect.op === "modify-power-target" && effect.condition !== undefined && !isSupportedEffectCondition(effect.condition)) return true;
        if (effect.op === "continuous-power") return !["source","all-controller-units"].includes(effect.target) || !positiveInteger(effect.amount) || effect.duration !== "continuous" || !continuousConditionSupported(effect.condition) || (effect.target==="all-controller-units"&&(effect.condition?.op!=="controller-turn"||effect.condition.sourceFaceUp!==true||effect.condition.targetHasNoAbilities!==true));
        if (effect.op === "continuous-power-adjustment") return effect.target !== "source" || !Number.isSafeInteger(Number(effect.amount)) || Number(effect.amount) === 0 || effect.duration !== "continuous" || !continuousConditionSupported(effect.condition);
        if (effect.op === "continuous-original-power-set") {
          const cardId=String(definition.cardId||""),namedFragment=CREST_NAMED_ORIGINAL_POWER_FRAGMENTS[cardId];
          const shared=definition.kind==="CONT"&&Number(effect.power)===13000&&Number(effect.grade)===3&&effect.duration==="continuous"&&effect.includeHeartCards===true&&definition.requiredLocation?.length===1&&definition.requiredLocation[0]==="crest";
          const limitBreak=shared&&effect.target==="controller-grade-three-limit-break-cards"&&definition.source?.patternId==="cont-crest-set-grade-three-limit-break-original-power-v1"&&CREST_LIMIT_BREAK_ORIGINAL_POWER_IDS.has(cardId);
          const named=shared&&effect.target==="controller-grade-three-named-cards"&&effect.cardNameContains===namedFragment&&definition.source?.patternId==="cont-crest-set-grade-three-named-original-power-v1"&&Boolean(namedFragment);
          return !(limitBreak||named);
        }
        if (effect.op === "continuous-power-per-soul-card") { const hasExactName=effect.cardName!=null,hasNameFragment=effect.cardNameContains!=null;return effect.target !== "source" || !positiveInteger(effect.amount) || effect.duration !== "continuous" || !continuousConditionSupported(effect.condition) || hasExactName&&hasNameFragment || hasExactName&&(typeof effect.cardName!=="string"||!effect.cardName.trim()) || hasNameFragment&&(typeof effect.cardNameContains!=="string"||!effect.cardNameContains.trim()); }
        if (effect.op === "continuous-power-per-clan-rearguard") return effect.target !== "source" || !positiveInteger(effect.amount) || effect.duration !== "continuous" || !continuousConditionSupported(effect.condition) || typeof effect.clan !== "string" || !effect.clan.trim();
        if (effect.op === "continuous-power-per-dragontree-marker") return effect.target !== "source" || !positiveInteger(effect.amount) || effect.duration !== "continuous" || !continuousConditionSupported(effect.condition);
        if (effect.op === "continuous-power-per-controller-rearguard") return effect.target !== "source" || !positiveInteger(effect.amount) || effect.duration !== "continuous" || !continuousConditionSupported(effect.condition);
        if (effect.op === "continuous-power-per-named-face-up-damage-card") return effect.target !== "source" || !positiveInteger(effect.amount) || effect.duration !== "continuous" || typeof effect.cardName !== "string" || !effect.cardName.trim() || !continuousConditionSupported(effect.condition);
        if (effect.op === "continuous-power-per-face-up-g-zone-card") return definition.kind !== "CONT" || effect.target !== "all-controller-front-row-units" || !positiveInteger(effect.amount) || effect.duration !== "continuous" || !continuousConditionSupported(effect.condition) || effect.condition?.op !== "all" || !Array.isArray(effect.condition.conditions) || !effect.condition.conditions.some(condition => condition?.op === "controller-turn") || !effect.condition.conditions.some(condition => condition?.op === "controller-vanguard-grade-at-least" && Number(condition.grade) >= 3) || !effect.condition.conditions.some(condition => condition?.op === "controller-vanguard-card-name-contains" && typeof condition.name === "string" && condition.name.trim());
        if (effect.op === "continuous-critical") return effect.target !== "source" || !positiveInteger(effect.amount) || effect.duration !== "continuous" || !continuousConditionSupported(effect.condition);
        if (effect.op === "continuous-shield") return effect.target !== "source" || !positiveInteger(effect.amount) || effect.duration !== "continuous" || !continuousConditionSupported(effect.condition);
        if (effect.op === "continuous-grade") {
          const condition=effect.condition;
          const namedStrideCost=condition?.op==="all"&&Array.isArray(condition.conditions)&&condition.conditions.length===2&&condition.conditions[0]?.op==="paying-stride-cost"&&Object.keys(condition.conditions[0]).join(",")==="op"&&condition.conditions[1]?.op==="controller-vanguard-card-name-contains"&&Object.keys(condition.conditions[1]).sort().join(",")==="name,op"&&typeof condition.conditions[1].name==="string"&&Boolean(condition.conditions[1].name.trim());
          const strideCost = effect.duration === "stride-payment" && (condition?.op === "paying-stride-cost" || namedStrideCost) && !effect.location && [undefined,"add","treat-as-grade-three"].includes(effect.mode) && (effect.mode !== "treat-as-grade-three" || Number(effect.amount) === 3);
          const triggerZoneGrade = effect.duration === "continuous" && effect.location === "trigger" && effect.condition?.op === "generation-break" && positiveInteger(effect.condition.count) && effect.mode == null;
          return effect.target !== "source" || !positiveInteger(effect.amount) || !(strideCost || triggerZoneGrade);
        }
        if (effect.op === "modify-shield-source") return effect.target !== "source" || !positiveInteger(effect.amount) || effect.duration !== "battle";
        if (effect.op === "conditional-counter-charge") return effect.target !== "controller" || !positiveInteger(effect.count) || effect.condition?.type !== "controller-drop-has-card-name" || typeof effect.condition.cardName !== "string" || !effect.condition.cardName.trim();
        if (effect.op === "modify-drive-target") return effect.target !== "attacking-vanguard" || !positiveInteger(effect.amount) || effect.duration !== "battle";
        if (effect.op === "grant-temporary-boost") return effect.duration !== "turn" || !(effect.target === "source" || effect.target === "chosen" && effect.targetFilter?.controller === "source-controller" && effect.targetFilter?.cardType === "unit" && effect.targetFilter?.excludeSource === true || definition.kind === "AUTO" && definition.source?.patternId === "auto-order-zone-battle-phase-grant-back-row-boost-v1" && JSON.stringify(effect.targetFilter) === JSON.stringify({ controller: "source-controller", cardType: "unit", zone: "rear-guard", row: "back" }));
        if (effect.op === "call-top-to-guardian") return effect.target !== "controller" || !Number.isInteger(Number(effect.count)) || Number(effect.count)<1 || Number(effect.count)>10 || effect.destination !== "guardian" || effect.position !== "rest";
        if (effect.op === "call-filtered-top-to-guardian-drop") return effect.target !== "controller" || effect.count !== 5 || effect.destination !== "guardian" || effect.position !== "rest" || effect.remainder !== "drop" || typeof effect.filter?.clan !== "string" || !effect.filter.clan.trim();
        if (effect.op === "call-drop-trigger-to-guardian") return effect.target !== "controller" || effect.destination !== "guardian" || effect.position !== "rest" || effect.filter?.cardType !== "unit" || effect.filter?.triggerUnit !== true || effect.filter?.excludeOverTrigger !== true;
        if (effect.op === "call-checked-card-locked") return effect.target !== "checked-card" || effect.position !== "locked";
        if (effect.op === "call-source-from-drop-rested") return effect.target !== "source" || !["rest", "stand"].includes(effect.position) || effect.cannotAttackTurnKeyWhenBattlePhase !== undefined && effect.cannotAttackTurnKeyWhenBattlePhase !== true;
        if (effect.op === "energy-charge") return effect.target !== "controller" || !positiveInteger(effect.count) || effect.ifPreviousEffectSucceeded !== undefined && (!Number.isInteger(effect.ifPreviousEffectSucceeded) || effect.ifPreviousEffectSucceeded < 0);
        if (effect.op === "ride-revoldress-source-from-soul-rested") return effect.target !== "controller" || effect.rested !== true;
        if (effect.op === "search-top-up-to-one-filtered-to-hand") return effect.target !== "controller" || !positiveInteger(effect.lookCount) || effect.maximum !== 1 || !validTopSearchFilter(effect.filter);
        if (effect.op === "search-top-up-to-one-filtered-to-memory") return effect.target !== "controller" || !positiveInteger(effect.lookCount) || effect.maximum !== 1 || effect.destination !== "memory" || effect.shuffle !== true || !validTopSearchFilter(effect.filter);
        if (effect.op === "search-top-up-to-two-filtered-one-to-hand-rest-to-memory") return definition.kind !== "AUTO" || effect.target !== "controller" || !positiveInteger(effect.lookCount) || effect.maximum !== 2 || effect.destination !== "memory" || effect.shuffle !== true || !validTopSearchFilter(effect.filter);
        if (effect.op === "put-top-up-to-one-filtered-in-order-zone") return effect.target !== "controller" || effect.lookCount !== 3 || effect.maximum !== 1 || effect.destination !== "memory" || effect.shuffle !== true || !effect.filter || Object.keys(effect.filter).length !== 1 || typeof effect.filter.race !== "string" || !effect.filter.race.trim();
        if (effect.op === "search-deck-up-to-one-filtered-to-memory") return effect.target !== "controller" || effect.maximum !== 1 || effect.destination !== "memory" || effect.shuffle !== true || !effect.filter || Object.keys(effect.filter).length !== 1 || typeof effect.filter.race !== "string" || !effect.filter.race.trim();
        if (effect.op === "move-filtered-hand-card-to-soul") return effect.target !== "controller" || effect.maximum !== 1 || !effect.filter || Object.keys(effect.filter).length !== 1 || typeof effect.filter.clan !== "string" || !effect.filter.clan.trim();
        if (effect.op === "search-top-up-to-one-grade-to-hand") return effect.target !== "controller" || !positiveInteger(effect.lookCount) || !Number.isInteger(Number(effect.maximumGrade)) || Number(effect.maximumGrade) < 0;
        if (effect.op === "search-deck-named-call-to-rearguard") return effect.target !== "controller" || effect.maximum !== 1 || [typeof effect.cardName === "string" && Boolean(effect.cardName.trim()), typeof effect.clan === "string" && Boolean(effect.clan.trim()), isExactGradeTwoUnitSearchFilter(effect.filter)].filter(Boolean).length !== 1 || effect.destination !== "rear-guard" || effect.position !== "stand" || effect.opensSourceCircle !== true;
        if (effect.op === "put-target-to-owner-deck-bottom") return effect.target !== "chosen" || effect.destination !== "owner-deck-bottom" || JSON.stringify(effect.targetFilter) !== JSON.stringify({ controller: "opponent", cardType: "unit", zone: "rear-guard", minGrade: 0, maxGrade: 2, locked: false });
        if (effect.op === "put-target-to-zone-controller-deck-bottom") return effect.target !== "chosen" || effect.destination !== "target-zone-controller-deck-bottom" || JSON.stringify(effect.targetFilter) !== JSON.stringify({ controller: "opponent", zone: "bind" });
        if (effect.op === "grant-vanguard-break-ride-ability") return effect.target !== "controller" || getBreakRideSpec(effect.parentCardId) == null || effect.parentAbilityId !== `${effect.parentCardId}:0` || Number(effect.amount) !== 10000;
        if (effect.op === "stand-clan-rearguards") return effect.target !== "controller" || typeof effect.clan !== "string" || !effect.clan.trim();
        if (effect.op === "return-clan-rearguards-and-call-up-to-two") return effect.target !== "controller" || typeof effect.clan !== "string" || !effect.clan.trim() || effect.maximum !== 2 || effect.destination !== "rear-guard" || effect.position !== "stand";
        if (effect.op === "pacifica-soul-cycle") return effect.target !== "controller" || effect.requiredName !== "Top Idol, Pacifica" || effect.returnClan !== "Bermuda Triangle";
        if (effect.op === "search-deck-or-drop-named-to-hand") { const hasExactName=typeof effect.cardName==="string"&&Boolean(effect.cardName.trim()),hasNameFragment=typeof effect.cardNameContains==="string"&&Boolean(effect.cardNameContains.trim()); return effect.target!=="controller"||effect.maximum!==1||hasExactName===hasNameFragment||effect.grade!==undefined&&(!Number.isInteger(effect.grade)||effect.grade<0)||effect.reveal!==true||effect.shuffleIfDeckSearched!==true; }
        if (effect.op === "ride-top-five-named-card") return effect.target !== "controller" || effect.lookCount !== 5 || typeof effect.cardName !== "string" || !effect.cardName.trim() || effect.bottomOrder !== "chosen-rest";
        if (effect.op === "schedule-damage-return-at-turn-end") return effect.target !== "controller" || effect.due !== "end-phase-start";
        if (effect.op === "schedule-source-return-to-deck-at-turn-end") return effect.target !== "source" || effect.due !== "end-phase-start" || effect.shuffle !== true;
        if (effect.op === "return-chosen-damage-to-deck") return effect.target !== "controller" || effect.shuffle !== true;
        if (effect.op === "reorder-deck-card") return effect.target !== "chosen" || effect.destination !== "player-choice" || effect.requireTopCard === true && effect.allowEmptyDeck !== true;
        if (effect.op === "seek-mate") return effect.target !== "controller" || !positiveInteger(effect.power) || Number(effect.dropCount) !== 4 || typeof effect.mateName !== "string" || !effect.mateName.trim();
        if (effect.op === "retire-target") return effect.target !== "chosen" || effect.targetFilter?.controller !== "opponent" || effect.targetFilter?.zone !== "rear-guard";
        if (effect.op === "retire-all-opponent-rearguards") return effect.target !== "opponent-rear-guards";
        if (effect.op === "revelation-choice") return effect.target !== "controller";
        if (effect.op === "engorge") return effect.target !== "source";
        if (effect.op === "rest-target") return effect.target !== "chosen" || effect.targetFilter?.controller !== "source-controller" || effect.targetFilter?.zone !== "rear-guard" || effect.noOpIfNoLegalTargets !== true;
        if (effect.op === "stand-target") return effect.target !== "chosen" || !effect.targetFilter || typeof effect.targetFilter !== "object" || effect.noOpIfNoLegalTargets !== true;
        if (effect.op === "unlock-target") return effect.target !== "chosen" || effect.targetFilter?.controller !== "source-controller" || effect.targetFilter?.locked !== true;
        if (effect.op === "protect-target") return effect.target !== "chosen" || effect.duration !== "battle" || !effect.targetFilter || effect.targetFilter.controller !== "source-controller" || effect.targetFilter.cardType !== "unit";
        if (effect.op === "g-guardian-grade-three-replacement-choice") return effect.target !== "controller" || !Array.isArray(effect.choices) || effect.choices.length !== 2 || JSON.stringify(effect.choices.map(choice=>choice.id))!==JSON.stringify(["vanguard-power","opponent-critical"]) || effect.choices[0].amount!==10000 || JSON.stringify(effect.choices[0].targetFilter)!==JSON.stringify({controller:"source-controller",cardType:"unit",zone:"vanguard"}) || effect.choices[1].amount!==-2 || JSON.stringify(effect.choices[1].targetFilter)!==JSON.stringify({controller:"opponent",cardType:"unit"});
        if (effect.op === "place-circle-marker") return effect.target !== "chosen-controller-circle" || !(effect.markerType === "Treasures" && JSON.stringify(effect.circleTypes) === JSON.stringify(["vanguard","rear-guard"]) || effect.markerType === "Dragontree" && JSON.stringify(effect.circleTypes) === JSON.stringify(["rear-guard"]));
        if (effect.op === "stride-source-from-g-zone") return effect.target !== "source" || effect.requireFaceDown !== true;
        if (effect.op === "flip-same-name-g-zone-face-up") return effect.target !== "selected-g-zone-card" || effect.requireFaceDown !== true;
        if (effect.op === "grant-imaginary-gifts") return effect.target !== "controller" || !["Force","Accel"].includes(effect.giftType) || Number(effect.count) !== 2;
        if (effect.op === "grant-battle-gc-retire-to-soul") return effect.target !== "source" || effect.duration !== "battle" || effect.abilityText !== "AUTO: When this unit is retired from GC, you may put this card into soul.";
        if (effect.op === "move-rearguard-to-guardian-bind-instead") return definition.kind !== "AUTO" || definition.source?.patternId !== "auto-order-zone-attacked-rearguard-to-guardian-bind-v1" || !["cfa-12754", "cfa-12756", "cfa-12758"].includes(String(definition.cardId)) || effect.target !== "chosen" || JSON.stringify(effect.targetFilter) !== JSON.stringify({ controller: "source-controller", cardType: "unit", zone: "rear-guard", notBeingAttacked: true }) || effect.destination !== "guardian" || effect.duration !== "battle" || effect.replacement !== "bind-instead-of-retiring";
        if (effect.op === "protect-attacked-source") return effect.target !== "source" || effect.duration !== "battle";
        if (effect.op === "persona-shield-ticket") return effect.target !== "controller";
        if (effect.op === "move-source-to-soul") return effect.target !== "source" || !["drop", "rear-guard"].includes(effect.from);
        if (effect.op === "modify-defending-source-power") return effect.target !== "source" || !positiveInteger(effect.amount) || effect.duration !== "battle";
        if (effect.op === "modify-power-target") return !["chosen","boosted-unit"].includes(effect.target) || !positiveInteger(effect.amount) || !["turn","battle"].includes(effect.duration) || !effect.targetFilter || typeof effect.targetFilter !== "object" || effect.optionalTarget != null && (typeof effect.optionalTarget !== "boolean" || effect.target !== "chosen" || effect.duration !== "turn");
        if (effect.op.startsWith("modify-")) return effect.target !== "source" || !positiveInteger(effect.amount) || !["turn","battle"].includes(effect.duration);
        if (["draw", "counter-charge", "counter-charge-up-to", "soul-charge"].includes(effect.op)) return !positiveInteger(effect.count) || effect.op === "counter-charge-up-to" && effect.target !== "controller";
        if (effect.op === "soul-charge-and-return-source-to-deck" || effect.op === "counter-charge-and-return-source-to-deck") return effect.target !== "source" || effect.count !== 1 || effect.shuffle !== true;
        if (["rest-source", "stand-source"].includes(effect.op)) return effect.target !== "source";
        return false;
      })) throw new TypeError("An ability definition contains an unsupported or invalid effect operation.");
      const prior = abilityDefinitions.get(definition.id);
      if (prior && JSON.stringify(prior) !== JSON.stringify(definition)) throw new Error("Conflicting ability definition: " + definition.id);
      if (!prior) {
        abilityDefinitionRevision++;
        const storedDefinition = Object.freeze(JSON.parse(JSON.stringify(definition)));
        abilityDefinitions.set(definition.id, storedDefinition);
        const cardId = String(storedDefinition.cardId);
        let definitionsForCard = abilityDefinitionsByCardId.get(cardId);
        if (!definitionsForCard) abilityDefinitionsByCardId.set(cardId, definitionsForCard = []);
        definitionsForCard.push(storedDefinition);
      }
    }
    abilityKeywordCache = new WeakMap();
    return abilityDefinitions.size;
  }
  function getAbilityDefinition(id, printedText) {
    const definition = abilityDefinitions.get(id);
    return definition && normalizePrintedText(definition.printedText) === normalizePrintedText(printedText) ? definition : null;
  }
  function getReviewedAbilityDefinitionsForCard(cardId) {
    const expected = String(cardId || "");
    if (!expected) return [];
    return (abilityDefinitionsByCardId.get(expected) || []).map(definition => JSON.parse(JSON.stringify(definition)));
  }
  function compileActSelfPowerDefinition(cardId, abilityId, kind, printedText) {
    if (kind !== "ACT") return null;
    const text=normalizePrintedText(printedText).replace(/[’‘]/g,"'");
    const match = text.match(/^ACT\s*\[(VC\/RC|VC|RC)\]:\s*\[Counter Blast (\d+)\]\s*This unit gets power \+(\d+) until end of turn\.$/i)||text.match(/^ACT\s*\[(VC\/RC|VC|RC)\]:\s*\[Counter Blast (\d+)\]\s*During this turn, this unit gets power \+(\d+)\.$/i);
    if (!match) return null;
    return { id: abilityId, cardId, kind, printedText,
      source: { dataset: "Cardfight Area snapshot", patternId: /During this turn,/i.test(text)?"act-counter-blast-source-power-during-turn-v1":"act-counter-blast-source-power-turn-v1", review: "Exact ACT template: circle, Counter Blast amount, source target, modifier amount, and turn duration are parsed from printed text." },
      effects: [{ op: "modify-power", target: "source", amount: Number(match[3]), duration: "turn" }] };
  }
  function compileActFilteredCounterBlastSourcePowerDefinition(cardId, abilityId, kind, printedText) {
    if (kind !== "ACT") return null;
    const text = normalizePrintedText(printedText).replace(/[’‘]/g, "'");
    const match = text.match(/^ACT \[VC\]: \[Counter Blast (\d+)-card with ["“]([^"”]+)["”] in its card name\] This unit gets power \+(\d+) until end of turn\.$/i);
    if (!match || !match[2].trim()) return null;
    return {
      id: abilityId, cardId, kind, printedText, requiredLocation: ["vanguard"],
      costs: [{ type: "counter-blast", count: Number(match[1]), filter: { cardNameContains: match[2].trim() } }],
      costsReviewed: true,
      source: { dataset: "Cardfight Area snapshot", snapshotDate: "2025-05-09", patternId: "act-vanguard-filtered-counter-blast-source-power-turn-v1", review: "Exact VC ACT pattern. The source must be the controller's Vanguard; each paid face-up damage card must have the printed name fragment, then only the source gets the printed power through turn end." },
      effects: [{ op: "modify-power", target: "source", amount: Number(match[3]), duration: "turn" }]
    };
  }
  function compileSeekMateDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="ACT")return null;
    const text=normalizePrintedText(printedText);
    const match=text.match(/^ACT \[VC\]: Legion (\d{5}) \"(.+)\"(?: \(If your opponent[’']s vanguard is grade 3 or greater, this unit may return four cards from your drop zone into your deck once, search your deck for the specified card, and Legion\.?\))?\.?$/i);
    if(!match)return null;
    return{id:abilityId,cardId,kind,printedText,once:true,usageRestriction:{type:"once-per-game",scope:"ability-instance",reset:"game"},requiredLocation:["vanguard"],conditions:[{type:"source-never-legioned"},{type:"opponent-vanguard-grade-at-least",count:3},{type:"controller-drop-count-at-least",count:4}],choicesReviewed:true,costs:[],source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",officialReference:"https://en.cf-vanguard.com/wordpress/wp-content/uploads/Cardfight-Vanguard-Comprehensive-Rules-4.48.pdf",patternId:"act-seek-mate-legion-v1",review:"Exact ACT Seek Mate icon family. Comprehensive Rules 4.48 sections 14.11.2–14.11.2.1 supply the once-per-game restriction, opponent Grade 3 condition, four-card Drop cost and chosen top-deck order, up-to-one named mate search, Legion association, and shuffle."},effects:[{op:"seek-mate",target:"controller",power:Number(match[1]),mateName:match[2].trim(),dropCount:4}]};
  }
  function compileActNamedSoulPowerCriticalDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="ACT")return null;
    const match=normalizePrintedText(printedText).match(/^ACT \[(VC\/RC|VC|RC)\]: \[Counter Blast (\d+)\] If you have a card named ["“]([^"”]+)["”] in your soul, this unit gets power \+(\d+) \/ critical \+(\d+) until end of turn\.$/i);
    if(!match)return null;
    return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"act-counter-blast-named-soul-power-critical-turn-v1",review:"Exact ACT wording: the named-card-in-controller-Soul condition gates visibility and activation; printed circle, Counter-Blast, power, critical, and turn duration are preserved."},effects:[{op:"modify-power",target:"source",amount:Number(match[4]),duration:"turn"},{op:"modify-critical",target:"source",amount:Number(match[5]),duration:"turn"}]};
  }
  function compileActSoulBlastSelfPowerDefinition(cardId, abilityId, kind, printedText) {
    if (kind !== "ACT") return null;
    const match = String(printedText || "").match(/^ACT\s*\[(VC\/RC|VC|RC)\]:\s*(?:COST\s*)?\[Soul Blast (\d+)\],?\s*(?:and\s+)?This unit gets power \+(\d+) until end of turn\.$/i);
    if (!match) return null;
    return { id: abilityId, cardId, kind, printedText,
      source: { dataset: "Cardfight Area snapshot", patternId: "act-soul-blast-source-power-turn-v1", review: "Exact ACT template: circle, Soul Blast amount, source target, modifier amount, and duration are parsed from printed text." },
      effects: [{ op: "modify-power", target: "source", amount: Number(match[3]), duration: "turn" }] };
  }
  function compileActRestDiscardDrawDefinition(cardId, abilityId, kind, printedText) {
    if (kind !== "ACT") return null;
    if (!/^ACT\s*\[(VC\/RC|VC|RC)\]:\s*\[Rest this unit & Choose a card from your hand, and discard it\] Draw a card\.$/i.test(String(printedText || ""))) return null;
    return { id: abilityId, cardId, kind, printedText,
      source: { dataset: "Cardfight Area snapshot", patternId: "act-rest-discard-draw-v1", review: "Exact ACT template: circle restriction, rest cost, one-card hand discard, and draw effect are parsed from printed text." },
      effects: [{ op: "draw", count: 1 }] };
  }
  function compileActSoulCostDrawDefinition(cardId, abilityId, kind, printedText) {
    if (kind !== "ACT") return null;
    if (!/^ACT\s*\[RC\]:\s*(?:COST\s*)?\[Put this unit into your soul\],?\s*draw a card\.$/i.test(String(printedText || ""))) return null;
    return { id: abilityId, cardId, kind, printedText,
      source: { dataset: "Cardfight Area snapshot", patternId: "act-source-to-soul-draw-v1", review: "Exact ACT template: RC source-to-Soul cost and one-card draw are parsed from printed text." },
      effects: [{ op: "draw", count: 1 }] };
  }
  function compileActSoulCounterChargeDefinition(cardId, abilityId, kind, printedText) {
    if (kind !== "ACT") return null;
    const match = String(printedText || "").match(/^ACT\s*\[RC\]:\s*\[Put this unit into your soul\]\s*Counter Charge (\d+)\.$/i);
    if (!match) return null;
    return { id: abilityId, cardId, kind, printedText,
      source: { dataset: "Cardfight Area snapshot", patternId: "act-source-to-soul-counter-charge-v1", review: "Exact ACT template: RC placement, source-to-Soul cost, and Counter Charge amount are parsed from printed text." },
      effects: [{ op: "counter-charge", count: Number(match[1]) }] };
  }
  function compileActSoulClanCounterChargeDefinition(cardId, abilityId, kind, printedText) {
    if (kind !== "ACT") return null;
    const text = normalizePrintedText(printedText);
    const match = text.match(/^ACT \[RC\]: \[Put this unit into your soul\] If you have a [«<]([^»>]+)[»>] vanguard, choose a card from your damage zone, and turn it face up\. \(Counter Charge 1\)$/i);
    if (!match) return null;
    const clan = match[1].trim();
    return { id: abilityId, cardId, kind, printedText, requiredLocation: ["rear-guard"], conditions: [{ type: "controller-vanguard-has-clan", value: clan }], conditionsReviewed: true, choicesReviewed: true,
      costs: [{ type: "source-to-soul", count: 1 }],
      source: { dataset: "Cardfight Area snapshot", snapshotDate: "2025-05-09", patternId: "act-source-to-soul-clan-counter-charge-v1", review: "Exact RC ACT. The controller needs the printed clan's Vanguard, then pays by moving this exact source from RC to Soul and chooses one face-down Damage card to turn face up." },
      effects: [{ op: "counter-charge", count: 1 }] };
  }
  function compileActRcDropBottomNamedGradePowerDefinition(cardId, abilityId, kind, printedText) {
    if (kind !== "ACT") return null;
    const reviewedCards = {
      "cfa-1698": { name: "Regalia", clan: "Genesis", cardNumber: "BT14/074EN" },
      "cfa-1705": { name: "Gancelot", clan: "Gold Paladin", cardNumber: "BT14/061EN" },
      "cfa-1708": { name: "Ashlei", clan: "Royal Paladin", cardNumber: "BT14/048EN" }
    };
    const reviewed = reviewedCards[String(cardId)];
    if (!reviewed || abilityId !== `${cardId}:0`) return null;
    const text = normalizePrintedText(printedText).replace(/[“”]/g, '"');
    const match = text.match(/^ACT \[RC\]: \[Choose a grade (\d+) card with "([^"]+)" in its card name from your drop zone, and put it on the bottom of your deck\] If you have a [«<]([^»>]+)[»>] vanguard, choose one of your grade (\d+) units with "([^"]+)" in its card name, and that unit gets power \+(\d+) until end of turn\.$/i);
    if (!match) return null;
    const costGrade = Number(match[1]), costName = match[2].trim(), clan = match[3].trim();
    const targetGrade = Number(match[4]), targetName = match[5].trim(), power = Number(match[6]);
    if (!costName || !clan || costGrade !== targetGrade || costName.toLocaleLowerCase() !== targetName.toLocaleLowerCase() ||
      costName !== reviewed.name || clan !== reviewed.clan || costGrade !== 3 || power !== 5000) return null;
    return {
      id: abilityId, cardId: String(cardId), kind, printedText, requiredLocation: ["rear-guard"],
      conditions: [{ type: "controller-vanguard-has-clan", value: clan }], conditionsReviewed: true,
      costs: [{ type: "return-filtered-drop-to-deck-bottom", count: 1, filter: { minGrade: costGrade, maxGrade: costGrade, cardNameContains: costName } }],
      costsReviewed: true, choicesReviewed: true,
      source: { dataset: "Bushiroad official card list and Cardfight Area snapshot", snapshotDate: "2025-05-09", officialCardNumber: reviewed.cardNumber, officialReference: `https://en.cf-vanguard.com/cardlist/?cardno=${encodeURIComponent(reviewed.cardNumber)}`, patternId: "act-rc-return-named-grade-from-drop-to-deck-bottom-named-grade-power-v1", review: "Exact official text verified for this card. During the controller's Main Phase, return a matching Grade 3 card from that controller's Drop Zone to the bottom of their Deck, then choose a matching Grade 3 unit they control and give it +5000 until end of turn. The authoritative reducer rechecks the Vanguard clan, source circle, selected cost card, target and player identity before payment." },
      effects: [{ op: "modify-power-target", target: "chosen", amount: power, duration: "turn", targetFilter: { controller: "source-controller", cardType: "unit", minGrade: targetGrade, maxGrade: targetGrade, cardNameContains: targetName } }]
    };
  }
  function compileActSoulCostBuffDefinition(cardId, abilityId, kind, printedText) {
    if (kind !== "ACT") return null;
    const match = String(printedText || "").match(/^ACT\s*\[RC\]:\s*(?:COST\s*)?\[Put this unit into your soul\],?\s*Choose one of your units,\s*(?:and\s+)?(?:(?:it|that unit) gets power \+(\d+) until end of turn|until end of turn,\s*(?:it|that unit) gets power \+(\d+))\.$/i);
    if (!match) return null;
    const amount = Number(match[1] || match[2]);
    const cardSources = {
      "cfa-4731": { cardNumber: "G-CHB03/059EN", officialReference: "https://en.cf-vanguard.com/cardlist/?cardno=G-CHB03%2F059EN" },
      "cfa-5052": { cardNumber: "G-BT12/060EN", officialReference: "https://en.cf-vanguard.com/cardlist/?cardno=G-BT12%2F060EN" }
    };
    const cardSource = cardSources[String(cardId)] || null;
    return { id: abilityId, cardId, kind, printedText,
      requiredLocation: ["rear-guard"], choicesReviewed: true,
      source: { dataset: "Cardfight Area snapshot", ...(cardSource ? { snapshotDate: "2025-05-09", officialCardNumber: cardSource.cardNumber, officialReference: cardSource.officialReference } : {}), patternId: "act-source-to-soul-choose-friendly-power-turn-v1", review: cardSource
        ? "Exact source-to-Soul ACT family. The local snapshot preserves this card's source text. Its official card-list entry confirms this source pays by moving from RC to Soul, then its controller chooses one of their units to receive the printed +power until end of turn; the snapshot has a minor word-order difference."
        : "Exact ACT template: RC source pays by moving to Soul, then chooses a different friendly unit for the printed turn power modifier; accepts optional COST keyword, the listed word-order variants, and comma as printed." },
      effects: [{ op: "modify-power-target", target: "chosen", amount, duration: "turn", targetFilter: { controller: "source-controller", cardType: "unit", excludeSource: true } }] };
  }
  function compileActSoulCostGrantBoostDefinition(cardId, abilityId, kind, printedText) {
    const cardKey=String(cardId),expectedCards=new Set(["cfa-4622","cfa-4628"]);
    if(kind!=="ACT"||!expectedCards.has(cardKey)||abilityId!==`${cardKey}:1`) return null;
    const text=normalizePrintedText(printedText).replace(/[“”]/g,'"').replace(/[’‘]/g,"'").replace(/\s+/g," ").trim();
    if(text!=='ACT [RC]: [Put this unit into your soul] Choose one of your units, and it gets "Boost" until end of turn.')return null;
    const officialCardNumber=cardKey==="cfa-4622"?"G-BT10/047EN":"G-BT10/104EN";
    return{id:abilityId,cardId:cardKey,kind,printedText,requiredLocation:["rear-guard"],conditionsReviewed:true,costs:[{type:"source-to-soul",count:1}],costsReviewed:true,choicesReviewed:true,
      source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",officialCardNumbers:[officialCardNumber],officialReference:`https://en.cf-vanguard.com/cardlist/?cardno=${encodeURIComponent(officialCardNumber)}`,patternId:"act-rc-source-soul-grant-friendly-boost-turn-v1",review:"Exact ACT text is matched for Plasgal and Ringer Paprika. During the controller's Main Phase, move this exact Rear-Guard from RC to Soul as the cost, then choose a different unit that player controls on VC or RC and grant it Boost through the turn. The target must remain a unit in play and the grant expires through the shared turn cleanup."},
      effects:[{op:"grant-temporary-boost",target:"chosen",duration:"turn",targetFilter:{controller:"source-controller",cardType:"unit",excludeSource:true}}]};
  }
  function compileActSourceToSoulDiscardDrawClanDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="ACT")return null;
    const match=normalizePrintedText(printedText).match(/^(?:ACT\s*)?\[RC\]:\s*\[Put this unit into your soul\s*&\s*Choose a card from your hand, and discard it\]\s*If you have a [«<]([^»>]+)[»>] vanguard, draw a card\.$/i);
    if(!match)return null;
    return{id:abilityId,cardId,kind,printedText,requiredLocation:["rear-guard"],conditionsReviewed:true,choicesReviewed:true,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",officialReference:"https://en.cf-vanguard.com/wordpress/wp-content/uploads/Cardfight-Vanguard-Comprehensive-Rules-4.52.pdf",patternId:"act-rc-source-to-soul-discard-draw-clan-v1",review:"Exact ACT template. The source must be on RC and its controller must have the printed clan's Vanguard; activation pays both printed costs by moving this exact source to Soul and discarding one chosen hand card, then draws one card."},effects:[{op:"draw",count:1}]};
  }
  function compileActSourceToSoulOptionalFriendlyPowerDefinition(cardId, abilityId, kind, printedText) {
    if (kind !== "ACT") return null;
    const match = normalizePrintedText(printedText).match(/^ACT\s*\[RC\]:\s*\[Put this unit into your soul\]\s*Choose up to one of your (?:[«<]([^»>]+)[»>](?: units?)?|units?), and (?:that unit|it) gets power \+(\d+) until end of turn\.$/i);
    if (!match) return null;
    const clan = match[1] || null;
    return { id: abilityId, cardId, kind, printedText,
      requiredLocation: ["rear-guard"],choicesReviewed: true,
      source: { dataset: "Cardfight Area snapshot", snapshotDate: "2025-05-09", patternId: "act-source-to-soul-optional-up-to-one-friendly-power-v1", review: "Exact ACT family: pay by moving this Rear-Guard into Soul, then optionally choose zero or one legal friendly field unit matching the printed clan filter and give it the printed turn power." },
      effects: [{ op: "modify-power-target", target: "chosen", amount: Number(match[2]), duration: "turn", optionalTarget: true, targetFilter: { controller: "source-controller", cardType: "unit", excludeSource: true, ...(clan ? { clan } : {}) } }] };
  }
  function compileActRcSourceSoulNormalDiscardLookDrawGZonePowerDefinition(cardId, abilityId, kind, printedText) {
    const variantAIds = new Set(["cfa-3801", "cfa-4074", "cfa-4097", "cfa-4229", "cfa-4314", "cfa-4540"]);
    const variantBIds = new Set(["cfa-3870", "cfa-4060"]);
    if (kind !== "ACT" || !(variantAIds.has(String(cardId)) || variantBIds.has(String(cardId))) || abilityId !== `${cardId}:1`) return null;
    const text = normalizePrintedText(printedText).replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, " ").trim();
    const variantA = "ACT [RC]: [Put this unit into your soul & Choose a normal unit from your hand, and discard it] Look at the top card of your deck, put it on the top or bottom of your deck, and draw a card. If the number of face up cards in your G zone is one or more, choose one of your units, and it gets power +5000 until end of turn.";
    const variantB = "ACT [RC]: [Put this unit into your soul & Choose a normal unit from your hand, and discard it] Look at the top card of your deck, put it on the top or bottom of your deck, draw a card, and if the number of face up cards in your G zone is one or more, choose one of your units, and it gets power +5000 until end of turn.";
    if (variantAIds.has(String(cardId)) ? text !== variantA : text !== variantB) return null;
    return {
      id: abilityId, cardId, kind, printedText, requiredLocation: ["rear-guard"],
      costsReviewed: true, conditionsReviewed: true, choicesReviewed: true,
      costs: [{ type: "source-to-soul", count: 1 }, { type: "discard", count: 1, filter: { cardType: "normal-unit" } }],
      source: { dataset: ["cfa-4074", "cfa-4097"].includes(String(cardId)) ? "Bushiroad official card list" : "Cardfight Area snapshot", snapshotDate: ["cfa-4074", "cfa-4097"].includes(String(cardId)) ? "2026-11-03" : "2025-05-09", officialReference: String(cardId) === "cfa-4074" ? "https://en.cf-vanguard.com/cardlist/?cardno=G-BT08%2F093EN" : String(cardId) === "cfa-4097" ? "https://en.cf-vanguard.com/cardlist/?cardno=G-BT08%2F071EN" : "https://en.cf-vanguard.com/wordpress/wp-content/uploads/Cardfight-Vanguard-Comprehensive-Rules-4.52.pdf", patternId: "act-rc-source-soul-normal-discard-look-draw-gzone-power-v1", review: "Exact eight-card ACT family with two punctuation/order variants. The controller may activate only from this exact source on RC during Main Phase, pays by moving that source to Soul and discarding one normal unit, chooses the exact deck top to remain on top or move to bottom, then draws one. The +5000 choice is available only if the controller has at least one face-up card in G zone at resolution; the target must be a friendly unit." },
      effects: [
        { op: "reorder-deck-card", target: "chosen", destination: "player-choice", requireTopCard: true, allowEmptyDeck: true },
        { op: "draw", count: 1 },
        { op: "modify-power-target", target: "chosen", amount: 5000, duration: "turn", targetFilter: { controller: "source-controller", cardType: "unit" }, condition: { op: "controller-face-up-g-zone-count-at-least", count: 1 } }
      ]
    };
  }
  function compileRevoldressEndTurnRideDefinition(cardId,abilityId,kind,printedText) {
    const exact="AUTO [VC]: At the end of your turn, choose a card with the RevolDress ability from your soul, and ride it as rest.";
    if(kind!=="AUTO"||normalizePrintedText(printedText)!==exact)return null;
    return {id:abilityId,cardId,kind,printedText,requiredLocation:["vanguard"],choicesReviewed:true,
      trigger:{status:"recognized-trigger",eventType:"turn.ended",subject:"controller",turnRelation:"controller"},
      source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",officialReference:"https://en.cf-vanguard.com/cardlist/?cardno=D-BT07%2F011EN",patternId:"auto-vc-end-turn-revoldress-ride-from-soul-rest-v1",review:"Exact AUTO [VC] end-of-controller-turn text. The controller chooses a card in their Soul whose printed card text grants RevolDress, rides that exact instance to VC rested, and emits normal card.moved/card.ridden/card.placed events so ride-trigger processing continues."},
      effects:[{op:"ride-revoldress-source-from-soul-rested",target:"controller",rested:true}]};
  }
  function compileAutoRcEndTurnFourAttacksSoulDrawDefinition(cardId,abilityId,kind,printedText) {
    const cardIds={
      "cfa-6764":{abilityId:"cfa-6764:1",dataset:"Bushiroad official card list",officialReference:"https://en.cf-vanguard.com/cardlist/?cardno=V-EB08%2F008EN"},
      "cfa-9379":{abilityId:"cfa-9379:1",dataset:"Bushiroad official card list",officialReference:"https://en.cf-vanguard.com/cardlist/?cardno=D-BT04%2F014EN"},
      "cfa-13771":{abilityId:"cfa-13771:2",dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09"}
    };
    const exact="AUTO [RC]: At the end of your turn, if the total number of attacks this turn is four or more, COST [put this unit into your soul], and draw a card.";
    const source=cardIds[String(cardId)];
    if(kind!=="AUTO"||!source||abilityId!==source.abilityId||normalizePrintedText(printedText)!==exact)return null;
    return{id:abilityId,cardId,kind,printedText,optional:true,requiredLocation:["rear-guard"],
      conditionsReviewed:true,costsReviewed:true,choicesReviewed:true,
      trigger:{status:"recognized-trigger",eventType:"turn.ended",subject:"controller",turnRelation:"controller"},
      conditions:[{type:"total-attack-count-this-turn-at-least",count:4}],
      costs:[{type:"source-to-soul",count:1}],
      source:{dataset:source.dataset,...(source.snapshotDate?{snapshotDate:source.snapshotDate}:{}),...(source.officialReference?{officialReference:source.officialReference}:{}),patternId:"auto-rc-end-turn-four-attacks-source-to-soul-draw-v1",review:source.officialReference
        ?"Exact official AUTO [RC] family for Coral Assault and Blue Artillery Dragon, Inlet Pulse Dragon. It triggers only on its controller's authenticated end-turn event while this exact source remains on RC. The condition counts all recorded attacks in the current turn; the controller may decline the [COST], and paying moves this source instance from RC into its controller's Soul before drawing one card."
        :"Exact ability text is from the Cardfight Area snapshot; no official individual card-list entry was located for this Valentine's Day catalog record. Its end-of-controller-turn condition, four-total-attacks threshold, source-to-Soul cost, and draw effect use the shared tested mechanics. Keep whole-card verification pending because the card has another unresolved AUTO ability."},
      effects:[{op:"draw",count:1}]};
  }
  function compileApatheticUsurperDragontreeEndTurnSoulChargeDefinition(cardId, abilityId, kind, printedText) {
    const exact = "AUTO [RC]: At the end of your turn, if this unit is on a RC with a Dragontree marker, you may Soul Charge 1.";
    if (String(cardId) !== "cfa-11564" || abilityId !== "cfa-11564:0" || kind !== "AUTO" || normalizePrintedText(printedText) !== exact) return null;
    return {
      id: abilityId, cardId, kind, printedText, optional: true, requiredLocation: ["rear-guard"],
      conditionsReviewed: true, costsReviewed: true, choicesReviewed: true,
      trigger: { status: "recognized-trigger", eventType: "turn.ended", subject: "controller", turnRelation: "controller" },
      conditions: [{ type: "source-circle-has-dragontree-marker" }],
      source: {
        dataset: "Bushiroad official card list",
        officialReference: "https://en.cf-vanguard.com/cardlist/cardsearch/?expansion=212&s_param=d-Dark+States&sort=no&view=text",
        patternId: "auto-rc-end-turn-source-circle-dragontree-soul-charge-v1",
        review: "Exact AUTO [RC] from Apathetic Usurper (D-BT12/069EN). The controller may Soul Charge 1 only at their own turn end, while this exact source instance remains on a Rear-Guard Circle that has a Dragontree marker. A marker on any other circle does not satisfy the condition."
      },
      effects: [{ op: "soul-charge", count: 1 }]
    };
  }
  function compileAbyssalOwlRitualEndTurnBindCounterChargeDefinition(cardId,abilityId,kind,printedText) {
    const exact='AUTO [Drop] Ritual 3 (Active if there are three or more grade 1 cards in your drop): At the end of your turn, if you have a vanguard with "Luard" in its card name, COST [bind two cards with the same card name as this card from drop], and Counter Charge 1.';
    if(String(cardId)!=="cfa-12202"||abilityId!=="cfa-12202:1"||kind!=="AUTO"||normalizePrintedText(printedText)!==exact)return null;
    return{id:abilityId,cardId,kind,printedText,optional:false,requiredLocation:["drop"],conditionsReviewed:true,costsReviewed:true,choicesReviewed:true,
      trigger:{status:"recognized-trigger",eventType:"turn.ended",subject:"controller",turnRelation:"controller"},
      conditions:[{type:"controller-drop-grade-count-at-least",grade:1,count:3},{type:"controller-vanguard-name-contains",value:"Luard"}],
      costs:[{type:"bind-same-name-from-drop",count:2}],
      source:{dataset:"Bushiroad official card list",snapshotDate:"2026-11-03",officialReference:"https://en.cf-vanguard.com/cardlist/cardsearch/?expansion=217&sort=no&view=text",patternId:"auto-drop-ritual-three-end-turn-bind-same-name-counter-charge-v1",review:"Exact mandatory Abyssal Owl AUTO. The source must be this instance in its controller's Drop when that controller ends their turn; Ritual 3 counts grade 1 cards in that Drop and the Vanguard must contain Luard. The controller must bind two cards sharing this source's card name from that same Drop (including the source when selected), then Counter Charge 1 resolves."},
      effects:[{op:"counter-charge",count:1}]};
  }
  function compileAutoRcPlacementSelfPowerDefinition(cardId,abilityId,kind,printedText) {
    const cards={
      "cfa-8754":{abilityId:"cfa-8754:0",amount:10000,reference:"https://en.cf-vanguard.com/cardlist/?cardno=D-LTD01%2F005EN"},
      "cfa-8759":{abilityId:"cfa-8759:1",amount:2000,reference:"https://en.cf-vanguard.com/cardlist/?cardno=D-LTD01%2F003EN"},
      "cfa-9151":{abilityId:"cfa-9151:0",amount:5000,reference:"https://en.cf-vanguard.com/cardlist/?cardno=D-BT03%2F013EN"}
    };
    const spec=cards[String(cardId)];
    if(kind!=="AUTO"||!spec||abilityId!==spec.abilityId)return null;
    const exact=`AUTO: When this unit is placed on RC, this unit gets power +${spec.amount} until end of turn.`;
    if(normalizePrintedText(printedText)!==exact)return null;
    return{id:abilityId,cardId,kind,printedText,requiredLocation:["rear-guard"],
      conditionsReviewed:true,costsReviewed:true,choicesReviewed:true,
      trigger:{status:"recognized-trigger",eventType:"card.placed",subject:"source",circles:["rear-guard"]},
      source:{dataset:"Bushiroad official card list",snapshotDate:"2026-11-02",officialReference:spec.reference,patternId:"auto-rc-placement-self-power-v1",review:"Exact three-card official family: only the card instance that is placed on its controller's Rear-Guard Circle receives its printed power bonus until end of turn. The event must record this exact source as the placed subject and must represent a placement from outside the Rear-Guard Circle; moving an existing Rear-Guard between circles is not a placement trigger."},
      effects:[{op:"modify-power",target:"source",amount:spec.amount,duration:"turn",noOpIfSourceNotInPlay:true}]};
  }
  function compileGenerationBreakRcPlacementSelfPowerDefinition(cardId,abilityId,kind,printedText) {
    if(kind!=="AUTO")return null;
    const text=normalizePrintedText(printedText).replace(/[’‘]/g,"'");
    const match=text.match(/^AUTO\s+Generation Break (\d+) \(This ability is active if you have one or more face up G units in total on your VC or G zone\): When this unit is placed on RC, this unit gets power \+(\d+) until end of turn\.$/i);
    if(!match)return null;
    const generationBreak=Number(match[1]),amount=Number(match[2]);
    if(!positiveInteger(generationBreak)||!positiveInteger(amount))return null;
    const cardTextEvidence={
      "cfa-2950":{officialCardNumber:"G-BT03/049EN",officialReference:"https://en.cf-vanguard.com/cardlist/?cardno=G-BT03%2F049EN",officialTextVerified:false},
      "cfa-3294":{officialCardNumber:"G-TD06/006EN",officialReference:"https://en.cf-vanguard.com/cardlist/cardsearch/?expansion=67&sort=no&view=text",officialTextVerified:true}
    }[String(cardId)]||{};
    return{id:abilityId,cardId,kind,printedText,requiredLocation:["rear-guard"],conditions:[{type:"generation-break",count:generationBreak}],conditionsReviewed:true,costs:[],costsReviewed:true,choicesReviewed:true,optional:false,canDecline:false,
      trigger:{status:"recognized-trigger",eventType:"card.placed",subject:"source",circles:["rear-guard"]},
      source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",...cardTextEvidence,patternId:"auto-generation-break-rc-placement-self-power-turn-v1",review:"Exact Generation Break placement template. Only the source card instance entering its controller's Rear-Guard Circle qualifies; placement on Vanguard Circle or movement from another Rear-Guard Circle does not. The controller must have the printed number of face-up G units across Vanguard Circle and G zone when the AUTO is checked, and only this source receives the printed power until turn end."},
      effects:[{op:"modify-power",target:"source",amount,duration:"turn",noOpIfSourceNotInPlay:true}]};
  }
  function compileDudleyBattlePhasePlacementPowerDefinition(cardId,abilityId,kind,printedText) {
    const specs={
      "cfa-607":{index:0,cardNumber:"EB03/009EN",reference:"https://en.cf-vanguard.com/cardlist/cardsearch/?expansion=10&sort=no&view=text"},
      "cfa-614":{index:0,cardNumber:"EB03/018EN",reference:"https://en.cf-vanguard.com/cardlist/cardsearch/?expansion=10&sort=no&view=text"}
    };
    const id=String(cardId||""),spec=specs[id];
    const text=normalizePrintedText(printedText).replace(/[«<]/g,"<").replace(/[»>]/g,">");
    const exact="AUTO: [Counter Blast 1] During your battle phase, when this unit is placed on RC, if you have a <Spike Brothers> vanguard, you may pay the cost. If you do, this unit gets power +5000 until end of turn.";
    if(kind!=="AUTO"||!spec||abilityId!==`${id}:${spec.index}`||text!==exact)return null;
    return{id:abilityId,cardId:id,kind,printedText,optional:true,canDecline:true,requiredLocation:["rear-guard"],
      trigger:{status:"recognized-trigger",eventType:"card.placed",subject:"source",circles:["rear-guard"],requiredPhase:"battle",turnRelation:"controller"},
      conditions:[{type:"controller-vanguard-has-clan",value:"Spike Brothers"}],conditionsReviewed:true,
      costs:[{type:"counter-blast",count:1}],costsReviewed:true,choicesReviewed:true,
      source:{dataset:"Bushiroad official card list",snapshotDate:"2026-11-07",officialCardNumber:spec.cardNumber,officialReference:spec.reference,
        officialReferences:[spec.reference],officialTextVerified:true,patternId:"auto-dudley-battle-phase-rc-placement-counter-blast-power-turn-v1",
        review:"Exact EB03/009EN and EB03/018EN AUTO family, confirmed against Bushiroad's official EB03 card list. The controller may pay Counter Blast 1 only when this exact source instance enters an RC during its own Battle Phase and its current Vanguard is Spike Brothers; payment grants this same unit +5000 until the turn ends."},
      effects:[{op:"modify-power",target:"source",amount:5000,duration:"turn",noOpIfSourceNotInPlay:true}]};
  }
  function compileOwnAttackHitCounterBlastDrawWithClanDefinition(cardId, abilityId, kind, printedText) {
    if (kind !== "AUTO") return null;
    const match = normalizePrintedText(printedText).match(/^AUTO\s*\[(VC\/RC|VC|RC)\]:\s*\[Counter Blast (\d+)\]\s*When this unit(?:’|'|’)s attack hits, if you have an? [«<]([^»>]+)[»>] vanguard, you may pay the cost\. If you do, draw a card\.$/i);
    if (!match) return null;
    const circle = match[1].toUpperCase();
    return { id: abilityId, cardId, kind, printedText, optional: true,
      requiredLocation: circle === "VC" ? ["vanguard"] : circle === "RC" ? ["rear-guard"] : ["vanguard", "rear-guard"],
      trigger: { status: "recognized-trigger", eventType: "attack.hit", subject: "source", ...(circle === "VC" ? { circles: ["vanguard"] } : circle === "RC" ? { circles: ["rear-guard"] } : {}) },
      source: { dataset: "Cardfight Area snapshot", snapshotDate: "2025-05-09", patternId: "auto-own-attack-hit-counter-blast-draw-v1", review: "Exact AUTO family: this exact source unit's attack must hit; printed VC/RC restriction, Counter Blast amount, optional payment, printed Vanguard-clan condition, and one-card draw are preserved." },
      effects: [{ op: "draw", count: 1 }] };
  }
  function compilePlacedVanguardOrRearGuardClanSoulChargeDefinition(cardId, abilityId, kind, printedText) {
    if (kind !== "AUTO") return null;
    const match = normalizePrintedText(printedText).match(/^AUTO:\s*When this unit is placed on VC or RC, if you have a [«<]([^»>]+)[»>] vanguard, you may Soul Charge (\d+)\.$/i);
    if (!match) return null;
    return { id: abilityId, cardId, kind, printedText, optional: true,
      requiredLocation: ["vanguard", "rear-guard"],
      trigger: { status: "recognized-trigger", eventType: "card.placed", subject: "source", circles: ["vanguard", "rear-guard"] },
      source: { dataset: "Cardfight Area snapshot", snapshotDate: "2025-05-09", patternId: "auto-vanguard-or-rearguard-placement-clan-soul-charge-v1", review: "Exact placement AUTO family: only this source instance entering VC or RC may trigger it; the printed Vanguard clan is a live condition, and Soul Charge count is parsed from the optional effect." },
      choicesReviewed: true,
      effects: [{ op: "soul-charge", count: Number(match[2]) }] };
  }
  function compileRcPlacementSoulChargeOneDefinition(cardId, abilityId, kind, printedText) {
    if (kind !== "AUTO" || !/^AUTO:\s*When this unit is placed on RC, Soul Charge 1\.$/i.test(normalizePrintedText(printedText))) return null;
    return { id: abilityId, cardId, kind, printedText, requiredLocation: ["rear-guard"],
      trigger: { status: "recognized-trigger", eventType: "card.placed", subject: "source", circles: ["rear-guard"] },
      choicesReviewed: true,
      source: { dataset: "Cardfight Area snapshot", snapshotDate: "2025-05-09", patternId: "auto-rc-placement-soul-charge-one-v1", review: "Exact mandatory Rear-Guard placement AUTO. Only the same card instance entering an RC can queue this ability; its controller Soul Charges one." },
      effects: [{ op: "soul-charge", count: 1 }] };
  }
  function compileRcPlacementOptionalSoulChargeTwoDefinition(cardId, abilityId, kind, printedText) {
    const supportedCards = new Set(["cfa-11778", "cfa-11780"]);
    if (kind !== "AUTO" || !supportedCards.has(String(cardId)) || abilityId !== `${cardId}:0` ||
        !/^AUTO \[RC\]: When placed, you may Soul Charge 2\.$/i.test(normalizePrintedText(printedText))) return null;
    return { id: abilityId, cardId, kind, printedText, optional: true, canDecline: true,
      requiredLocation: ["rear-guard"],
      trigger: { status: "recognized-trigger", eventType: "card.placed", subject: "source", circles: ["rear-guard"] },
      choicesReviewed: true,
      source: { dataset: "Cardfight Area snapshot", snapshotDate: "2025-05-09", officialTextVerified: false,
        patternId: "auto-rc-placement-optional-soul-charge-two-v1",
        review: "Exact optional Rear-Guard placement AUTO for the two matching local catalog records. The source instance must enter an RC; its controller may decline or Soul Charge two. Official card text is not independently confirmed, so the ability remains unverified." },
      effects: [{ op: "soul-charge", count: 2 }] };
  }
  function compileRcPlacementSoulBlastCounterChargeTwoDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO"||!/^AUTO: \[Soul Blast 2\] When this unit is placed on RC, you may pay the cost\. If you do, Counter Charge 2\.$/i.test(normalizePrintedText(printedText)))return null;
    return{id:abilityId,cardId,kind,printedText,optional:true,requiredLocation:["rear-guard"],trigger:{status:"recognized-trigger",eventType:"card.placed",subject:"source",circles:["rear-guard"]},costs:[{type:"soul-blast",count:2}],costsReviewed:true,choicesReviewed:true,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-rc-placement-soul-blast-counter-charge-two-v1",review:"Exact optional RC placement AUTO. The exact source Rear-Guard controller may pay Soul Blast 2; if paid, Counter Charge 2 flips up to two face-down cards in that controller's damage zone."},effects:[{op:"counter-charge",count:2}]};
  }
  function compileRcPlacementClanSoulBlastCounterChargeTwoDefinition(cardId,abilityId,kind,printedText){
    const specs={
      "cfa-1576":{clan:"Oracle Think Tank",article:"an",cardNumber:"EB07/027EN",officialReference:"https://en.cf-vanguard.com/cardlist/?cardno=EB07%2F027EN",officialTextVerified:false},
      "cfa-1884":{clan:"Kagero",article:"a",cardNumber:"BT15/063EN",officialReference:"https://en.cf-vanguard.com/cardlist/?cardno=BT15%2F063EN",officialTextVerified:true,officialPrintedText:"[AUTO]:[Soul-Blast 2] When this unit is placed on (RC), if you have a <Kagero> vanguard, you may pay the cost. If you do, choose up to two cards from your damage zone, and turn them face up."},
      "cfa-1914":{clan:"Aqua Force",article:"an",cardNumber:"BT15/089EN",officialReference:"https://en.cf-vanguard.com/cardlist/?cardno=BT15%2F089EN",officialTextVerified:false},
      "cfa-1966":{clan:"Bermuda Triangle",article:"an",cardNumber:"EB10/026EN-W",officialReference:"https://en.cf-vanguard.com/cardlist/?cardno=EB10%2F026EN-W",officialTextVerified:true,officialPrintedText:"[AUTO]:[Soul-Blast 2] When this unit is placed on (RC), if you have a <Bermuda Triangle> vanguard, you may pay the cost. If you do, choose up to two cards from your damage zone, and turn those cards face up."}
    };
    const id=String(cardId||""),spec=specs[id],text=normalizePrintedText(printedText).replace(/[’‘]/g,"'").replace(/[«<]/g,"<").replace(/[»>]/g,">").replace(/\s+/g," ").trim();
    const expected=`AUTO: [Soul Blast 2] When this unit is placed on RC, if you have ${spec?.article||"a"} <${spec?.clan||"__unsupported__"}> vanguard, you may pay the cost. If you do, choose up to two cards from your damage zone, and turn them face up. (Counter Charge 2)`;
    if(kind!=="AUTO"||!spec||abilityId!==`${id}:0`||text!==expected)return null;
    return{id:abilityId,cardId:id,kind,printedText,optional:true,canDecline:true,requiredLocation:["rear-guard"],trigger:{status:"recognized-trigger",eventType:"card.placed",subject:"source",circles:["rear-guard"]},conditions:[{type:"controller-vanguard-has-clan",value:spec.clan}],conditionsReviewed:true,costs:[{type:"soul-blast",count:2}],costsReviewed:true,choicesReviewed:true,source:{dataset:"Bushiroad official card list and source catalog",snapshotDate:"2026-11-06",officialCardNumber:spec.cardNumber,officialReference:spec.officialReference,officialTextVerified:spec.officialTextVerified,...(spec.officialPrintedText?{officialPrintedText:spec.officialPrintedText}:{}),rulesReference:"https://en.cf-vanguard.com/howto/question/?id=term",patternId:"auto-rc-placement-clan-soul-blast-counter-charge-two-v1",review:`Exact clan-gated RC placement AUTO from the catalog snapshot. Only this card instance's placement on an RC can trigger it, and the controller's Vanguard must have the printed ${spec.clan} clan. The controller may decline; accepting pays Soul Blast 2, then chooses up to two face-down Damage cards to turn face up. Official card-list text was confirmed for this printing: ${spec.officialTextVerified?"yes":"pending direct card-list text confirmation"}.`},effects:[{op:"counter-charge-up-to",target:"controller",count:2}]};
  }
  function compileVanguardOrRearGuardPlacementOptionalSoulChargeOneDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO"||!/^AUTO \[VC\/RC\]: When placed, you may Soul Charge 1\.$/i.test(normalizePrintedText(printedText)))return null;
    return{id:abilityId,cardId,kind,printedText,optional:true,requiredLocation:["vanguard","rear-guard"],trigger:{status:"recognized-trigger",eventType:"card.placed",subject:"source",circles:["vanguard","rear-guard"]},choicesReviewed:true,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-vanguard-or-rearguard-placement-optional-soul-charge-one-v1",review:"Exact optional placement AUTO. The ability is eligible only when this exact source instance is placed on its Vanguard or Rear-Guard circle; its controller may decline or Soul Charge exactly one."},effects:[{op:"soul-charge",count:1}]};
  }
  function compileVanguardOtherClanRearGuardPlacementSoulChargeOneDefinition(cardId,abilityId,kind,printedText){
    const cards={
      "cfa-479":{clan:"Dark Irregulars",reference:"https://en.cf-vanguard.com/cardlist/?cardno=BT03%2F043EN",dataset:"Bushiroad official card list"},
      "cfa-763":{clan:"Tachikaze",dataset:"Cardfight Area snapshot"},
      "cfa-809":{clan:"Pale Moon",dataset:"Cardfight Area snapshot"}
    };
    const spec=cards[String(cardId)],match=normalizePrintedText(printedText).match(/^AUTO \[VC\]: When another of your [«<]([^»>]+)[»>] is placed on RC, you may Soul Charge (\d+)\.$/i);
    if(kind!=="AUTO"||!spec||abilityId!==`${cardId}:0`||!match||match[1]!==spec.clan||Number(match[2])!==1)return null;
    return{id:abilityId,cardId,kind,printedText,optional:true,requiredLocation:["vanguard"],conditions:[{type:"event-subject-has-clan",value:spec.clan}],conditionsReviewed:true,costsReviewed:true,choicesReviewed:true,
      trigger:{status:"recognized-trigger",eventType:"card.placed",subject:"any",circles:["rear-guard"],excludeSourceAsSubject:true,subjectControllerRelation:"source-controller"},
      source:{dataset:spec.dataset,snapshotDate:"2025-05-09",...(spec.reference?{officialReference:spec.reference}:{}),patternId:"auto-vc-another-clan-rearguard-placement-soul-charge-one-v1",review:spec.reference
        ?"Exact Decadent Succubus AUTO checked against Bushiroad's official card list. While this exact source remains on VC, another Dark Irregulars card controlled by the same player must actually enter an RC; the Vanguard controller may decline or Soul Charge one. The source itself, unrelated clans, other circles, and opponent-controlled placements do not qualify."
        :"Exact catalog-text family from the 2025-05-09 Cardfight Area snapshot. While this exact source remains on VC, another card of the printed clan controlled by the same player must actually enter an RC; the Vanguard controller may decline or Soul Charge one. Official individual-card text was not retrieved for this entry, so whole-card verification remains pending."},
      effects:[{op:"soul-charge",count:1}]};
  }
  function compileAutoRcReturnToHandCounterSoulBlastDrawDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO"||!/^AUTO: \[Counter Blast 1 & Soul Blast 1\] When this unit is returned to your hand from RC, you may pay the cost\. If you do, draw a card\.$/i.test(normalizePrintedText(printedText)))return null;
    return{id:abilityId,cardId,kind,printedText,optional:true,requiredLocation:[],trigger:{status:"recognized-trigger",eventType:"card.moved",subject:"source",sourceLocation:"rear-guard",destinationLocation:"hand"},costs:[{type:"counter-blast",count:1},{type:"soul-blast",count:1}],costsReviewed:true,choicesReviewed:true,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-rc-return-to-hand-counter-soul-blast-draw-v1",review:"Exact AUTO wording. This ability triggers only from the exact source instance moving from an RC to its controller's hand; the controller may pay Counter Blast 1 and Soul Blast 1 to draw one card. The ability resolves from hand, so it has no current-location requirement."},effects:[{op:"draw",count:1}]};
  }
  function compileAutoRcToSoulCounterBlastDrawDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;
    const match=normalizePrintedText(printedText).match(/^AUTO:\s*When this unit is put into soul from RC, COST \[Counter[- ]?Blast (\d+)\], and draw a card\.$/i);
    if(!match||!positiveInteger(Number(match[1])))return null;
    const count=Number(match[1]);
    return{id:abilityId,cardId,kind,printedText,optional:true,requiredLocation:[],conditionsReviewed:true,costsReviewed:true,choicesReviewed:true,trigger:{status:"recognized-trigger",eventType:"card.moved",subject:"event-subject",sourceLocation:"rear-guard",destinationLocation:"soul"},costs:[{type:"counter-blast",count}],source:{dataset:"Bushiroad official card list",officialReference:"https://en.cf-vanguard.com/cardlist/cardsearch/?expansion=212&s_param=d-Dark+States&sort=no&view=text",patternId:"auto-rc-to-soul-counter-blast-draw-v1",review:"Exact source-movement AUTO grammar. The event subject must be this exact card instance moving from its controller's Rear-Guard Circle into Soul; the card or effect causing that movement may be a different instance. Its controller may pay the printed Counter-Blast, then draws one card; an unrelated card moving to Soul cannot satisfy it."},effects:[{op:"draw",count:1}]};
  }
  function compileRcPlacementNamedVanguardSoulChargeDefinition(cardId, abilityId, kind, printedText) {
    if (kind !== "AUTO") return null;
    const match = normalizePrintedText(printedText).match(/^AUTO:\s*When this unit is placed on RC, if you have a vanguard with ["“]([^"”]+)["”] in its card name, you may Soul Charge (\d+)\.$/i);
    if (!match) return null;
    return { id: abilityId, cardId, kind, printedText, optional: true, requiredLocation: ["rear-guard"], choicesReviewed: true,
      trigger: { status: "recognized-trigger", eventType: "card.placed", subject: "source", circles: ["rear-guard"] },
      conditions: [{ type: "controller-vanguard-name-contains", value: match[1] }],
      source: { dataset: "Cardfight Area snapshot", snapshotDate: "2025-05-09", patternId: "auto-rc-placement-named-vanguard-soul-charge-v1", review: "Exact three-record family. Only this source instance entering an RC is eligible; the live controller Vanguard must contain the printed name phrase, and only that controller may accept the optional Soul Charge." },
      effects: [{ op: "soul-charge", count: Number(match[2]) }] };
  }
  function compileRcPlacementNamedVanguardSoulChargePowerDefinition(cardId, abilityId, kind, printedText) {
    if (kind !== "AUTO") return null;
    const match = normalizePrintedText(printedText).match(/^AUTO:\s*When this unit is placed on RC, if you have a vanguard with ["“]([^"”]+)["”] in its card name, Soul Charge (\d+), and this unit gets power \+(\d+) until end of turn\.$/i);
    if (!match) return null;
    return { id: abilityId, cardId, kind, printedText, requiredLocation: ["rear-guard"], choicesReviewed: true,
      trigger: { status: "recognized-trigger", eventType: "card.placed", subject: "source", circles: ["rear-guard"] },
      conditions: [{ type: "controller-vanguard-name-contains", value: match[1] }],
      source: { dataset: "Cardfight Area snapshot", snapshotDate: "2025-05-09", patternId: "auto-rc-placement-named-vanguard-soul-charge-power-v1", review: "Exact four-record AUTO family. The exact source must enter RC, its live controller Vanguard must contain the printed name phrase, then Soul Charge resolves before the source receives the printed end-of-turn power modifier." },
      effects: [{ op: "soul-charge", count: Number(match[2]) }, { op: "modify-power", target: "source", amount: Number(match[3]), duration: "turn" }] };
  }
  function compileDiscardSelfOptionalSoulDefinition(cardId, abilityId, kind, printedText) {
    if (kind !== "AUTO" || !/^AUTO:\s*When this card is discarded from hand during your turn, you may put this card into (?:your )?soul\.$/i.test(normalizePrintedText(printedText))) return null;
    const officialSource = {
      "cfa-12815": {
        officialCardNumber: "DZ-BT03/031EN",
        officialReference: "https://en.cf-vanguard.com/cardlist/cardsearch/?expansion=227&s_param=d-Brandt+Gate&sort=no&view=text"
      },
      "cfa-13992": {
        officialCardNumber: "DZ-SS11/008EN",
        officialReference: "https://en.cf-vanguard.com/cardlist/?cardno=DZ-SS11%2F008EN&cnt=&expansion=250&view=text"
      }
    }[String(cardId)];
    return { id: abilityId, cardId, kind, printedText, optional: true, choicesReviewed: true, requiredLocation: ["hand"],
      trigger: { status: "recognized-trigger", eventType: "card.discarded", subject: "event-subject", sourceLocation: "hand", destinationLocation: "drop", turnRelation: "controller" },
      source: officialSource ? { dataset: "Bushiroad official card list", ...officialSource, officialTextVerified: true, patternId: "auto-hand-discard-self-optional-to-soul-v1", review: "Official text confirms the optional self-discard AUTO. Only this exact card instance discarded from its controller's hand to Drop during that controller's turn becomes eligible; if its controller accepts, that same instance moves from Drop to Soul." } : { dataset: "Cardfight Area snapshot", snapshotDate: "2025-05-09", patternId: "auto-hand-discard-self-optional-to-soul-v1", review: "Exact optional discard AUTO. The exact card must leave its controller's hand for Drop during that controller's turn; if accepted, only that instance moves from Drop to Soul." },
      effects: [{ op: "move-source-to-soul", target: "source", from: "drop" }] };
  }
  function compileVanguardAttackSoulChargePowerDefinition(cardId, abilityId, kind, printedText) {
    if (kind !== "AUTO" || !/^AUTO \[VC\]: When this unit attacks a vanguard, Soul Charge 1, and this unit gets power \+1000 until end of that battle\.$/i.test(normalizePrintedText(printedText))) return null;
    return { id: abilityId, cardId, kind, printedText, requiredLocation: ["vanguard"], choicesReviewed: true,
      trigger: { status: "recognized-trigger", eventType: "unit.attacked", subject: "source", circles: ["vanguard"], targetLocation: "vanguard" },
      source: { dataset: "Cardfight Area snapshot", snapshotDate: "2025-05-09", patternId: "auto-vanguard-own-attack-soul-charge-power-battle-v1", review: "Exact VC AUTO: the source Vanguard must be the exact declared attacker and must attack a Vanguard. Resolve Soul Charge before adding +1000 to that battle." },
      effects: [{ op: "soul-charge", count: 1 }, { op: "modify-power", target: "source", amount: 1000, duration: "battle" }] };
  }
  function compileActRestSourceFrontRowPowerDefinition(cardId,abilityId,kind,printedText){
    const text=normalizePrintedText(printedText);
    if(kind!=="ACT"||!/^ACT\s*\[RC\]:\s*\[Rest this unit\]\s*Choose one of your other units in the front row, and it gets power \+\d+ until end of turn\.$/i.test(text))return null;
    const amount=Number(text.match(/power \+(\d+) until end of turn\.$/i)?.[1]);
    return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",patternId:"act-rest-source-front-row-ally-power-v1",review:"Exact ACT template: RC source rests as cost, excludes itself from target selection, restricts the target to the front row, and applies the printed turn modifier."},effects:[{op:"modify-power-target",target:"chosen",amount,duration:"turn",targetFilter:{controller:"source-controller",cardType:"unit",excludeSource:true,row:"front"}}]};
  }
  function compileActRestSourceVanguardPowerDefinition(cardId,abilityId,kind,printedText){
    const text=normalizePrintedText(printedText).replace(/[’‘]/g,"'").replace(/[“”]/g,'"');
    const match=text.match(/^ACT\s*\[RC\]:\s*COST\s*\[Rest this unit\],\s*choose one of your vanguards, and it gets power \+(\d+) until end of turn\.$/i);
    if(kind!=="ACT"||!match)return null;
    const officialSource=String(cardId)==="cfa-9214"?{dataset:"Bushiroad official card list",officialCardNumber:"D-PR/042EN",officialReference:"https://en.cf-vanguard.com/cardlist/?cardno=D-PR%2F042EN",officialTextVerified:true}:null;
    return{id:abilityId,cardId:String(cardId),kind,printedText,activationWindow:"main",requiredLocation:["rear-guard"],optional:false,conditions:[],conditionsReviewed:true,costs:[{type:"rest-source",count:1}],costsReviewed:true,choicesReviewed:true,
      source:officialSource?{...officialSource,patternId:"act-rc-rest-source-choose-vanguard-power-turn-v1",review:"Exact ACT wording checked against the Bushiroad official card-list entry. The controller must activate this from RC, rest this exact source as cost, choose one of their own Vanguards, and grant only that Vanguard the printed power until the end of the turn."}:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",officialTextVerified:false,patternId:"act-rc-rest-source-choose-vanguard-power-turn-v1",review:"Exact local catalog wording. The controller must activate this from RC, rest this exact source as cost, choose one of their own Vanguards, and grant only that Vanguard the printed power until the end of the turn. Official card-list confirmation remains pending."},
      effects:[{op:"modify-power-target",target:"chosen",amount:Number(match[1]),duration:"turn",targetFilter:{controller:"source-controller",cardType:"unit",zone:"vanguard"}}]};
  }
  function compileActRestSourceClanUnitPowerDefinition(cardId,abilityId,kind,printedText){
    const match=normalizePrintedText(printedText).match(/^ACT\s*\[RC\]:\s*\[Rest this unit\]\s*Choose another of your [«<]([^»>]+)[»>], and that unit gets power \+(\d+) until end of turn\.$/i);
    if(kind!=="ACT"||!match)return null;
    return{id:abilityId,cardId,kind,printedText,requiredLocation:["rear-guard"],choicesReviewed:true,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"act-rest-source-other-clan-unit-power-v1",review:"Exact ACT wording. The source must be on RC and rest as cost; target must be a different friendly Unit of the printed clan anywhere on the field (including VC), and only the printed turn power is applied."},effects:[{op:"modify-power-target",target:"chosen",amount:Number(match[2]),duration:"turn",targetFilter:{controller:"source-controller",cardType:"unit",excludeSource:true,clan:match[1].trim()}}]};
  }
  function compileActCounterBlastUnlockLockedDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="ACT"||!/^ACT\s*\[VC\]:\s*\[Counter Blast 1\]\s*Choose one of your locked cards, and unlock it\.$/i.test(normalizePrintedText(printedText)))return null;
    return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"act-vanguard-counter-blast-unlock-friendly-locked-v1",review:"Exact VC ACT template: pay Counter-Blast 1, then choose an exact friendly locked field instance and unlock it."},effects:[{op:"unlock-target",target:"chosen",targetFilter:{controller:"source-controller",locked:true}}]};
  }
  function compileActCounterBlastSameNameSearchPowerDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="ACT"||!/^ACT\s*\[VC\]\s*1\/Turn:\s*COST\s*\[Counter Blast 1\],\s*search your deck for up to one card with the same card name as this unit, reveal it and put it into hand, shuffle the deck, and this unit gets power \+10000 until end of turn\.$/i.test(normalizePrintedText(printedText)))return null;
    return{id:abilityId,cardId,kind,printedText,once:true,usageRestriction:{scope:"ability",reset:"turn"},source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"act-counter-blast-same-name-search-power-v1",review:"Exact ACT template: once per turn on VC; pay Counter Blast 1, optionally search a same-name card, reveal and add it, shuffle, then grant the source +10000 for the turn."},effects:[{op:"search-deck-same-name-to-hand",target:"controller",maximum:1},{op:"modify-power",target:"source",amount:10000,duration:"turn"}]};
  }
  function compileActCounterBlastVanguardPowerDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="ACT")return null;
    const match=normalizePrintedText(printedText).match(/^ACT\s*\[RC\]\s*1\/Turn:\s*COST\s*\[Counter Blast (\d+)\],\s*choose one of your vanguards, and it gets power \+(\d+) until end of turn\.$/i);
    if(!match)return null;
    return{id:abilityId,cardId,kind,printedText,requiredLocation:["rear-guard"],once:true,usageRestriction:{type:"once-per-turn",scope:"ability-instance",reset:"turn"},costs:[{type:"counter-blast",count:Number(match[1])}],costsReviewed:true,conditions:[],conditionsReviewed:true,choicesReviewed:true,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"act-rc-counter-blast-choose-vanguard-power-turn-v1",review:"Exact Rear-Guard ACT template. Its controller pays the printed Counter Blast once per turn, chooses their own Vanguard, and grants only that Vanguard the printed power until turn end."},effects:[{op:"modify-power-target",target:"chosen",amount:Number(match[2]),duration:"turn",targetFilter:{controller:"source-controller",cardType:"unit",zone:"vanguard"}}]};
  }
  function compileMainPhaseSoulChargePowerDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;
    const match=String(printedText||"").match(/^AUTO\s*\[VC\]:\s*At the beginning of your main phase, Soul Charge (\d+), and this unit gets power \+(\d+) until (?:the )?end of (?:this )?turn\.$/i);
    if(!match)return null;
    return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-vanguard-main-phase-soul-charge-power-v1",review:"Exact Vanguard-circle AUTO. It is queued only on this controller entering Main, then Soul Charges before applying the source power modifier through turn end."},effects:[{op:"soul-charge",count:Number(match[1])},{op:"modify-power",target:"source",amount:Number(match[2]),duration:"turn"}]};
  }
  function compileMainPhaseSourceSoulNamedCallDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;
    const match=normalizePrintedText(printedText).match(/^AUTO \[RC\]: At the beginning of your main phase, COST \[put this unit into your soul\], search your deck for up to one ["“]([^"”]+)["”], call it to RC, and shuffle your deck\.$/i);
    if(!match||!match[1].trim())return null;
    return{id:abilityId,cardId,kind,printedText,optional:true,choicesReviewed:true,requiredLocation:["rear-guard"],costs:[{type:"source-to-soul",count:1}],source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-main-phase-source-to-soul-search-named-call-v1",review:"Exact RC AUTO template. The controller is prompted only when their Main Phase begins and this exact source is on RC; paying moves this source to Soul, then the controller may search for up to one Unit with the exact printed name, call it standing to a legal open RC, and shuffle."},effects:[{op:"search-deck-named-call-to-rearguard",target:"controller",cardName:match[1].trim(),maximum:1,destination:"rear-guard",position:"stand",opensSourceCircle:true}]};
  }
  function compileLordAttackRestrictionDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="CONT")return null;const text=normalizePrintedText(printedText);if(!/^CONT\s*\[VC\/RC\]:\s*Lord(?:\s*\(If you have a unit without a same clan as this unit, this unit cannot attack\))?\.?$/i.test(text))return null;return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"cont-lord-attack-restriction-v1",review:"Exact Lord keyword variants on VC/RC compile as a continuous attack restriction; no activation prompt is created."},keywords:["lord"],continuousRestrictions:[{type:"lord"}]};
  }  function compileAllClansNationsDefinition(cardId,abilityId,kind,printedText){if(kind!=="CONT"||!/^CONT:\s*This card is from all clans and nations\.$/i.test(normalizePrintedText(printedText)))return null;return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"cont-all-clans-and-nations-v1",review:"Exact CONT identity wording. This is a continuous clan/nation identity property, not a manually activated skill."},keywords:["all-clans-and-nations"]};
  }  function compileMissedAttackHitEffectsDefinition(cardId,abilityId,kind,printedText){if(kind!=="CONT"||!/^CONT\s*\[VC\]:\s*This unit\u2019s "when attack hits" effects activate even if the attack did not hit\.$/i.test(normalizePrintedText(printedText)))return null;return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"cont-vanguard-missed-attack-hit-effects-v1",review:"Exact VC CONT template. On a missed attack by this exact Vanguard, only that Vanguard\x27s own AUTO effects with hit triggers are considered; no damage, hit-to-retire, or opponent hit effects are synthesized."},keywords:["missed-attack-hit-effects"]};
  }  function compileMissedAttackVanguardRetireDefinition(cardId,abilityId,kind,printedText){
    const text=normalizePrintedText(printedText).replace(/\s*\(SHIFT \+ left click to create (?:Force|Accel|Protect) gifts\.\)$/i,"");
    if(kind!=="AUTO"||!/^AUTO\s*\[VC\]:\s*When this unit(?:'|’|’)s attack hits a vanguard, choose one of your opponent(?:'|’|’)s rear-guards, and retire it\.$/i.test(text))return null;
    return{id:abilityId,cardId,kind,printedText,requiredLocation:["vanguard"],trigger:{status:"recognized-trigger",eventType:"attack.hit",subject:"source",targetLocation:"vanguard",circles:[]},conditions:[],conditionsReviewed:true,costs:[],costsReviewed:true,choicesReviewed:true,optional:false,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",officialReference:"https://en.cf-vanguard.com/wordpress/wp-content/uploads/Cardfight-Vanguard-Comprehensive-Rules-4.52.pdf",patternId:"auto-vanguard-own-attack-hit-opponent-rear-retire-v1",review:"Exact Vanguard AUTO wording. The exact Vanguard must attack and hit the opposing Vanguard; its controller chooses one opposing Rear-Guard to retire. When paired with the exact missed-attack CONT on that same Vanguard, the AUTO may resolve only for that source's missed Vanguard attack."},effects:[{op:"retire-target",target:"chosen",targetFilter:{controller:"opponent",zone:"rear-guard"}}]};
  }
  function compileSuseiAttackHitFrontRowRetireDefinition(cardId,abilityId,kind,printedText){
    const text=normalizePrintedText(printedText).replace(/[’‘]/g,"'");
    const expected=`AUTO [VC/RC]: [Counter Blast 2] When this unit's attack hits a vanguard, if you have a vanguard with "Eradicator" in its card name, you may pay the cost. If you do, choose one of your opponent's rear-guards in the front row, and retire it.`;
    if(kind!=="AUTO"||String(cardId)!=="cfa-1075"||abilityId!=="cfa-1075:0"||text!==expected)return null;
    return{id:abilityId,cardId,kind,printedText,requiredLocation:["vanguard","rear-guard"],trigger:{status:"recognized-trigger",eventType:"attack.hit",subject:"source",targetLocation:"vanguard",circles:[]},conditions:[{type:"controller-vanguard-name-contains",value:"Eradicator"}],conditionsReviewed:true,costs:[{type:"counter-blast",count:2}],costsReviewed:true,choicesReviewed:true,optional:true,source:{dataset:"Bushiroad official card list",snapshotDate:"2025-05-09",officialCardNumber:"TD09/006EN",officialReference:"https://en.cf-vanguard.com/cardlist/?cardno=TD09%2F006EN",patternId:"auto-own-attack-hit-counter-blast-retire-front-row-v1",review:"Exact Susei AUTO. This exact VC or RC source must hit the opposing Vanguard while its controller has an Eradicator Vanguard. Its controller may Counter Blast 2, then chooses an unlocked opposing front-row Rear-Guard to retire. The attack event ID prevents the AUTO from being paid twice for one hit."},effects:[{op:"retire-target",target:"chosen",targetFilter:{controller:"opponent",zone:"rear-guard",row:"front",locked:false}}]};
  }
  function compileMessiahAnyPlayerLockedPowerDefinition(cardId,abilityId,kind,printedText){
    const id=String(cardId||""),text=normalizePrintedText(printedText).replace(/[’‘]/g,"'").replace(/\s+/g," ").trim();
    const astrolabe="CONT [RC] Generation Break 2 (Active if you have two or more face up G units in total on your VC or G zone): During your turn, if any player has a locked card, this unit gets power +10000.";
    const kaluzar="CONT [RC]: During your turn, if any player has a locked card, this unit gets power +5000.";
    if(kind!=="CONT"||!((id==="cfa-10775"&&abilityId==="cfa-10775:0"&&text===astrolabe)||(id==="cfa-10777"&&abilityId==="cfa-10777:0"&&text===kaluzar)))return null;
    const isAstrolabe=id==="cfa-10775",condition={op:"all",conditions:[{op:"controller-turn"},{op:"any-field-card-is-locked"},...(isAstrolabe?[{op:"generation-break",count:2}]:[])]};
    return{id:abilityId,cardId:id,kind,printedText,requiredLocation:["rear-guard"],conditionsReviewed:true,choicesReviewed:true,source:{dataset:"Bushiroad official card list",snapshotDate:"2026-11-02",officialCardNumber:isAstrolabe?"D-SS04/005EN":"D-SS04/006EN",officialReference:isAstrolabe?"https://en.cf-vanguard.com/cardlist/?cardno=D-SS04%2F005EN&expansion=204":"https://en.cf-vanguard.com/cardlist/cardsearch/?expansion=204&sort=no&view=text",patternId:"cont-rc-own-turn-any-player-locked-power-v1",review:"Exact Messiah Stride Deckset CONT family. Only the source on RC gets its printed power during its controller's turn while any player's field has a locked card. Astrolabe additionally requires Generation Break 2, counted as face-up G units on VC/G zone. This is continuous and creates no activation prompt."},effects:[{op:"continuous-power",target:"source",amount:isAstrolabe?10000:5000,duration:"continuous",location:"rear-guard",condition}]};
  }
  function compileLahbartDragontreeMarkerDrawDefinition(cardId,abilityId,kind,printedText){
    const id=String(cardId||""),text=normalizePrintedText(printedText);
    const expected="AUTO: When this unit is placed on RC, if you have three or more Dragontree markers on your RC, COST [Counter Blast 1 & Soul Blast 1], and draw a card.";
    if(kind!=="AUTO"||id!=="cfa-10873"||abilityId!=="cfa-10873:0"||text!==expected)return null;
    return{id:abilityId,cardId:id,kind,printedText,requiredLocation:["rear-guard"],trigger:{status:"recognized-trigger",eventType:"card.placed",subject:"source",circles:["rear-guard"]},conditions:[{type:"controller-dragontree-marker-count-at-least",count:3}],conditionsReviewed:true,costs:[{type:"counter-blast",count:1},{type:"soul-blast",count:1}],costsReviewed:true,choicesReviewed:true,optional:true,canDecline:true,source:{dataset:"Bushiroad official card list",snapshotDate:"2026-11-02",officialCardNumber:"D-BT10/053EN",officialReference:"https://en.cf-vanguard.com/cardlist/?cardno=D-BT10%2F053EN&expansion=203&s_param=d-Stoicheia&view=image",patternId:"auto-rc-three-dragontree-markers-counter-soul-draw-v1",review:"Exact Lahbart AUTO. Only this source instance's placement on an RC triggers it; the controller must have at least three Dragontree markers on existing Rear-Guard Circles (including Accel Circles). The controller may decline the AUTO cost; if accepted, Counter-Blast 1 and Soul-Blast 1 are paid before drawing one card."},effects:[{op:"draw",count:1}]};
  }
  function compileWtaterSorceressGuardianTopDeckOrderDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO"||String(cardId)!=="cfa-10883"||abilityId!=="cfa-10883:0")return null;
    const text=normalizePrintedText(printedText).replace(/[“”]/g,'"').replace(/\s+/g," ").trim();
    const expected='AUTO: When this unit is put on GC, if you have a vanguard with "Sorceress" in its card name, look at the top card of your deck, and put it on the top or bottom of your deck.';
    if(text!==expected)return null;
    return{id:abilityId,cardId,kind,printedText,requiredLocation:["guardian"],trigger:{status:"recognized-trigger",eventType:"card.placed",subject:"source",circles:["guardian"]},conditions:[{type:"controller-vanguard-name-contains",value:"Sorceress"}],conditionsReviewed:true,costs:[],costsReviewed:true,choicesReviewed:true,optional:false,source:{dataset:"Bushiroad official card list",snapshotDate:"2026-11-02",officialCardNumber:"D-BT10/051EN",officialReference:"https://en.cf-vanguard.com/cardlist/cardsearch/?expansion=203&s_param=d-Keter+Sanctuary&sort=no&view=text",patternId:"auto-gc-sorceress-top-deck-order-v1",review:"Exact Wtater AUTO. Only this source instance being placed on GC can trigger it; its controller must have a Vanguard whose name contains Sorceress. The mandatory AUTO lets that controller put the exact top card on top or bottom. No cost or decline choice is printed."},effects:[{op:"reorder-deck-card",target:"chosen",destination:"player-choice",requireTopCard:true,allowEmptyDeck:true}]};
  }
  function compilePlacementGradeThreeSearchDefinition(cardId,abilityId,kind,printedText){
    const text=normalizePrintedText(printedText),prefix=text.match(/^AUTO \[VC\/RC\]: When placed from hand, look at five cards from the top of your deck, reveal up to one grade (3)(?: or greater)?(?: card)? from among them\b/i);
    if(kind!=="AUTO"||!prefix)return null;const rest=text.slice(prefix[0].length);if(!/\bput it into your hand\b/i.test(rest)||!/\bshuffle your deck\b/i.test(rest)||!/\bif you put a card(?: into your hand)?, discard a card(?: from your hand)?\.$/i.test(rest)&&!/\bif you put a card into your hand, discard a card(?: from your hand)?\.$/i.test(rest))return null;
    if(rest.search(/\bput it into your hand\b/i)>rest.search(/\bshuffle your deck\b/i)||rest.search(/\bshuffle your deck\b/i)>rest.search(/\bif you put a card/i))return null;
    return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-placement-top-five-grade-three-search-discard-v1",review:"Exact VC/RC placement-from-hand templates across the catalog wording variants. Source must enter its listed circle from hand; up to one qualifying Grade 3 (or greater where printed) is revealed, put into hand, then the deck is shuffled and a discard is required only if a card was added."},effects:[{op:"search-top-grade-three-to-hand-then-discard",target:"controller",lookCount:5,minGrade:Number(prefix[1]),discardCount:1}]};
  }
  function compileVanguardBoostDrawDiscardDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO"||!/^AUTO \[RC\]: When this unit boosts a vanguard, draw a card, choose a card from your hand, and discard it\.$/i.test(normalizePrintedText(printedText)))return null;
    return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-rc-vanguard-boost-draw-discard-v1",review:"Exact booster source event, Vanguard target, and ordered draw-then-discard effect. The controller chooses privately after drawing; other boost actions cannot satisfy the Vanguard target restriction."},effects:[{op:"draw-then-discard",target:"controller",drawCount:1,discardCount:1}]};
  }
  function compileVanguardBoostSoulBlastDrawDiscardDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO"||!/^AUTO \[RC\]: \[Soul Blast 1\] When this unit boosts a vanguard, you may pay the cost\. If you do, draw a card, choose a card from your hand, and discard it\.$/i.test(normalizePrintedText(printedText)))return null;
    return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-rc-vanguard-boost-soul-blast-draw-discard-v1",review:"Exact RC AUTO template. The exact source must boost a Vanguard; its controller may pay Soul Blast 1, then privately chooses and discards after drawing."},effects:[{op:"draw-then-discard",target:"controller",drawCount:1,discardCount:1}]};
  }
  function compileVanguardPlacedNamedSearchDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;
    const match=normalizePrintedText(printedText).match(/^AUTO:\s*\[Counter Blast 1 & Soul Blast 1\] When this unit is placed on VC, you may pay the cost\. If you do, search your deck for up to one card named ["“]([^"”]+)["”], reveal it to your opponent, put it into your hand, and shuffle your deck\.$/i);
    if(!match)return null;
    return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-vanguard-placement-counter-soul-named-search-v1",review:"Exact VC placement AUTO. The exact source must enter VC; the controller may pay Counter Blast 1 and Soul Blast 1, then may search for up to one exact-name card, reveal it, add it, and shuffle."},effects:[{op:"search-deck-same-name-to-hand",target:"controller",maximum:1,cardName:match[1]}]};
  }
  function compileRcPlacementGradeThreeClanNamedSearchDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;
    const text=normalizePrintedText(printedText),match=text.match(/^AUTO:\s*\[Choose a grade 3 [«<]([^»>]+)[»>] from your hand, and discard it\] When this unit is placed on RC, you may pay the cost\. If you do, search your deck for up to one card named ["“]([^"”]+)["”], reveal it to your opponent, put it into your hand, and shuffle your deck\.$/i);
    if(!match||!match[1].trim()||!match[2].trim())return null;
    return{id:abilityId,cardId,kind,printedText,optional:true,requiredLocation:["rear-guard"],conditionsReviewed:true,choicesReviewed:true,costs:[{type:"discard",count:1,filter:{clan:match[1].trim(),minGrade:3,maxGrade:3}}],costsReviewed:true,trigger:{status:"recognized-trigger",eventType:"card.placed",subject:"source",circles:["rear-guard"]},source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-rc-grade-three-clan-discard-named-search-v1",review:"Exact AUTO template: this source must be placed on RC. Its controller may discard a Grade 3 card of the printed clan from hand, then may search the controller's Deck for up to one exact-name card, reveal it, add it to hand, and shuffle. The shared filtered-discard and exact-name Deck-search handlers enforce costs and choices."},effects:[{op:"search-deck-same-name-to-hand",target:"controller",maximum:1,cardName:match[2].trim()}]};
  }
  function compileRcPlacementDeckOrDropNamedSearchDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;
    const match=normalizePrintedText(printedText).match(/^AUTO: When this unit is placed on RC, COST \[Counter Blast 1\], search your deck or drop for up to one ["“]([^"”]+)["”], reveal it and put it into hand, and if you searched the deck, shuffle the deck\.$/i);
    if(!match)return null;
    return{id:abilityId,cardId,kind,printedText,optional:true,requiredLocation:["rear-guard"],conditionsReviewed:true,choicesReviewed:true,trigger:{status:"recognized-trigger",eventType:"card.placed",subject:"source",circles:["rear-guard"]},costs:[{type:"counter-blast",count:1}],costsReviewed:true,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-rc-placement-counter-blast-deck-or-drop-named-search-v1",review:"Exact RC placement AUTO. The controller may pay Counter Blast 1, choose their deck or Drop as the search zone, take up to one card with the exact printed name, reveal it and put it into hand; shuffle only when the deck was searched."},effects:[{op:"search-deck-or-drop-named-to-hand",target:"controller",maximum:1,cardName:match[1],reveal:true,shuffleIfDeckSearched:true}]};
  }
  const END_PHASE_RC_NAMED_SEARCH_TARGETS=Object.freeze({"cfa-273":"Ruler Chameleon","cfa-284":"Pencil Squire, Hammsuke","cfa-301":"Pencil Knight, Hammsuke","cfa-309":"Pencil Hero, Hammsuke"});
  function compileEndPhaseRcNamedSearchDefinition(cardId,abilityId,kind,printedText){
    const targetName=END_PHASE_RC_NAMED_SEARCH_TARGETS[String(cardId)];
    if(kind!=="AUTO"||!targetName||abilityId!==`${cardId}:0`)return null;
    const expected=`AUTO: [Counter Blast 1] During your end phase, when this unit is put into the drop zone from RC, if you have a «Great Nature» vanguard, you may pay the cost. If you do, search your deck for up to one card name "${targetName}", reveal it to your opponent, put it into your hand, and shuffle your deck.`;
    if(normalizePrintedText(printedText)!==expected)return null;
    const movedBranch={eventType:"card.moved",subject:"event-subject",circles:[],sourceLocation:"rear-guard",destinationLocation:"drop",requiredPhase:"end",turnRelation:"controller"};
    const retiredBranch={...movedBranch,eventType:"card.retired"};
    return{id:abilityId,cardId,kind,printedText,optional:true,requiredLocation:[],conditions:[{type:"controller-vanguard-has-clan",value:"Great Nature"}],conditionsReviewed:true,choicesReviewed:true,trigger:{status:"recognized-trigger",eventType:"card.moved",subject:"event-subject",circles:[],sourceLocation:"rear-guard",destinationLocation:"drop",requiredPhase:"end",turnRelation:"controller",anyOf:[movedBranch,retiredBranch]},costs:[{type:"counter-blast",count:1}],costsReviewed:true,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-end-phase-rc-drop-counter-blast-same-name-search-v1",review:"Exact four-card Great Nature AUTO family. During the controller's End Phase, the exact source must move from its own RC to Drop and its controller must have a Great Nature Vanguard. Its controller may pay Counter Blast 1, then searches the controller's Deck for up to one card with the exact printed source name, reveals it, adds it to hand, and shuffles."},effects:[{op:"search-deck-same-name-to-hand",target:"controller",maximum:1,cardName:targetName}]};
  }
  function compileRidePhaseTopFiveNamedRideDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;
    const match=normalizePrintedText(printedText).match(/^AUTO \[VC\]: At the beginning of your ride phase, look at five cards from the top of your deck, search for up to one card named ["“]([^"”]+)["”] from among them, ride it, and put the rest on the bottom of your deck in any order\. If you rode, you cannot normal ride during that ride phase\.$/i);
    if(!match)return null;
    return{id:abilityId,cardId,kind,printedText,requiredLocation:["vanguard"],conditionsReviewed:true,choicesReviewed:true,trigger:{status:"recognized-trigger",eventType:"phase.changed",subject:"controller",circles:[],requiredPhase:"ride",turnRelation:"controller"},source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-ride-phase-top-five-named-ride-bottom-deck-v1",review:"Exact VC AUTO template. At this controller's Ride Phase start, inspect up to five deck-top cards; optionally ride one exact-name card subject to ride restrictions, then put every remaining looked-at card on the bottom in the controller's chosen order. Consume the Ride Phase normal-ride permission only if a card was actually ridden."},effects:[{op:"ride-top-five-named-card",target:"controller",lookCount:5,cardName:match[1],bottomOrder:"chosen-rest"}]};
  }
  function compileDriveTriggerUnitPowerDefinition(cardId, abilityId, kind, printedText) {
    if (kind !== "AUTO") return null;
    const match = normalizePrintedText(printedText).match(/^AUTO \[RC\]: When your drive check reveals a trigger unit, this unit gets power \+(\d+) until end of turn\.$/i);
    if (!match) return null;
    return { id: abilityId, cardId, kind, printedText, requiredLocation: ["rear-guard"],
      trigger: { status: "recognized-trigger", eventType: "drive.checked", subject: "controller", checkKind: "drive", checkedCardHasTriggerUnit: true },
      source: { dataset: "Cardfight Area snapshot", snapshotDate: "2025-05-09", patternId: "auto-rc-drive-check-trigger-unit-power-turn-v1", review: "Exact trigger-unit drive-check AUTO. It matches the controller's actual drive-check event only when the checked card has a trigger type, then grants this exact source Rear-Guard the printed turn power." },
      effects: [{ op: "modify-power", target: "source", amount: Number(match[1]), duration: "turn" }] };
  }
  function compileBoostSetOrderCounterChargeDefinition(cardId,abilityId,kind,printedText){if(kind!=="AUTO")return null;const ids={"cfa-11833":1,"cfa-12552":1,"cfa-13453":1,"cfa-8353":0};if(ids[cardId]!==Number(String(abilityId).split(":").at(-1)))return null;const text=normalizePrintedText(printedText);if(text!=="AUTO [RC]: At the end of the battle this unit boosted, if your Order Zone has a Set Order, COST [put this unit into your soul], and Counter Charge 1.")return null;return{id:abilityId,cardId,kind,printedText,requiredLocation:["rear-guard"],conditions:[{type:"controller-has-set-order"}],conditionsReviewed:true,costs:[{type:"source-to-soul",count:1}],costsReviewed:true,choicesReviewed:true,optional:true,trigger:{status:"recognized-trigger",eventType:"battle.close-step",subject:"booster",circles:[]},source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",officialReference:"https://en.cf-vanguard.com/wordpress/wp-content/uploads/Cardfight-Vanguard-Comprehensive-Rules-4.52.pdf",patternId:"auto-boosted-close-set-order-counter-charge-v1",review:"Exact four-record AUTO [RC] family. At the end of the battle this exact Rear-Guard boosted, and only if its controller's Order Zone contains a Set Order, its controller may decline the [COST]; paying moves that exact booster into Soul before Counter Charge 1. This uses the rules permission to decline paying an AUTO ability's [COST]."},effects:[{op:"counter-charge",count:1}]};}
  function compileBoostedBattleEndSourceToSoulPowerDefinition(cardId,abilityId,kind,printedText){if(kind!=="AUTO")return null;const match=normalizePrintedText(printedText).match(/^AUTO \[RC\]: At the end of the batt?le this unit boosted, COST \[put this unit into (?:your )?soul\], choose one of your units, and it gets power \+(\d+) until end of turn\.$/i);if(!match)return null;return{id:abilityId,cardId,kind,printedText,requiredLocation:["rear-guard"],choicesReviewed:true,costs:[{type:"source-to-soul",count:1}],trigger:{status:"recognized-trigger",eventType:"battle.close-step",subject:"booster",circles:[]},source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-boosted-battle-close-source-to-soul-power-v1",review:"Exact RC AUTO wording, including the five source records' printed 'batle' typo. A close-step event must name this exact booster; its Soul cost is paid before choosing a friendly unit for the printed turn modifier."},effects:[{op:"modify-power-target",target:"chosen",amount:Number(match[1]),duration:"turn",targetFilter:{controller:"source-controller",cardType:"unit"}}]};
  }
  function compileBoostPowerThenBattleEndSoulDrawDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;
    const sources={
      "cfa-12036":{index:0,cardNumber:"DZ-SS09/010EN",officialReference:"https://en.cf-vanguard.com/cardlist/?cardno=DZ-SS09%2F010EN",officialTextVerified:true},
      "cfa-13328":{index:0,cardNumber:"D-PR/722EN",officialReference:"https://en.cf-vanguard.com/cardlist/?cardno=D-PR%2F722EN",officialTextVerified:true},
      "cfa-13400":{index:1,cardNumber:"DZ-SS04/CR02",officialReference:"https://cf-vanguard.com/cardlist/?cardno=DZ-SS04%2FCR02",officialCrossReference:"https://en.cf-vanguard.com/cardlist/?cardno=DZ-SS09%2F010EN",officialLanguage:"ja",officialTextVerified:true}
    },source=sources[String(cardId)];
    const expected="AUTO [RC]: When this unit boosts, if your opponent has one or less rear-guards, or you played an order this turn, this unit gets power +5000 until end of that battle, and at the end of that battle, COST [put this unit into soul], and draw a card.";
    if(!source||abilityId!==`${cardId}:${source.index}`||normalizePrintedText(printedText).replace(/[’‘]/g,"'").replace(/\s+/g," ").trim()!==expected)return null;
    return{id:abilityId,cardId,kind,printedText,requiredLocation:["rear-guard"],trigger:{status:"recognized-trigger",eventType:"unit.boosted",subject:"source",circles:[]},
      conditions:[{type:"any-of",conditions:[{type:"opponent-rear-guards-at-most",count:1},{type:"order-played-this-turn"}]}],conditionsReviewed:true,
      costs:[],costsReviewed:true,choicesReviewed:true,optional:false,canDecline:false,
       source:{dataset:source.officialTextVerified?"Bushiroad official card list":"Cardfight Area snapshot",snapshotDate:source.officialTextVerified?"2026-11-07":"2026-11-07",...(source.cardNumber?{officialCardNumber:source.cardNumber}:{}),...(source.officialReference?{officialReference:source.officialReference}:{}),...(source.officialCrossReference?{officialCrossReference:source.officialCrossReference}:{}),...(source.officialLanguage?{officialLanguage:source.officialLanguage}:{}),officialTextVerified:source.officialTextVerified,
         patternId:"auto-boost-power-and-battle-end-source-soul-draw-v1",review:source.officialLanguage==="ja"?"The official Japanese Bushiroad listing for this exact Suzume printing confirms the ability text. Its CONT ability identifies it as Stealth Fiend, Shenryi; the matching English Shenryi ability is cross-checked against Bushiroad's DZ-SS09/010EN listing. The precise Rear-Guard instance must be the booster in this battle. The condition is an OR: the opponent has at most one Rear-Guard, or this controller played an Order this turn. It receives +5000 for this battle; at that battle's close, its controller must pay by moving that same source from its Rear-Guard Circle to Soul, then draws one card.":"Exact AUTO [RC] text confirmed against the cited Bushiroad listing for this card. The precise Rear-Guard instance must be the booster in this battle. The condition is an OR: the opponent has at most one Rear-Guard, or this controller played an Order this turn. It receives +5000 for this battle; at that battle's close, its controller must pay by moving that same source from its Rear-Guard Circle to Soul, then draws one card."},
      effects:[{op:"modify-power",target:"source",amount:5000,duration:"battle"},{op:"schedule-boosted-battle-end-source-soul-draw",target:"source",due:"battle-close-step"}]};
  }
  function compileRidePhaseHandSearchDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;const text=normalizePrintedText(printedText);if(!/^AUTO \[Hand\]: At the beginning of your ride phase, if your vanguard is grade 1 or less, COST \[discard this card\], look at the top five cards of your deck, choose up to one grade 2 or less card from among them, reveal it and put it into (?:your )?hand, and shuffle (?:(?:your|the) )?deck\.(?:\s*\(SHIFT[^\n]*\))*$/i.test(text))return null;
    return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-hand-ride-phase-discard-self-search-top-five-grade-two-v1",review:"Exact Hand AUTO: controller Ride Phase start, controller Vanguard grade 1 or less, exact source discarded from hand as cost, then optional top-five grade-2-or-less search and shuffle."},effects:[{op:"search-top-up-to-one-grade-to-hand",target:"controller",lookCount:5,maximumGrade:2}]};
  }  function compilePlacedCounterBlastTwoRetireLowGradeDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;const text=normalizePrintedText(printedText),match=text.match(/^AUTO\s*:?\s*\[Counter Blast 2\] When this unit is placed on (VC|RC|VC or RC), (?:if you have an? [«<]([^»>]+)[»>] vanguard, )?you may pay the cost\. If you do, choose one of your opponent’s grade 2 or less rear-guards, and retire it\.$/i);if(!match)return null;
    return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-placed-vc-rc-counter-blast-two-retire-opponent-grade-two-v1",review:"Exact VC, RC, or VC/RC placement AUTO with optional Counter-Blast 2 and an opponent Grade 2-or-lower Rear-Guard target. Existing structured target validation enforces controller, zone, grade, and exact selected target."},effects:[{op:"retire-target",target:"chosen",targetFilter:{controller:"opponent",zone:"rear-guard",maxGrade:2}}]};
  }  function compilePlacedRcRevealGradeThreeSearchDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;const text=normalizePrintedText(printedText),match=text.match(/^AUTO\s*:?\s*When this unit is placed on RC from hand, COST \[reveal a grade 3 card from hand\], search your deck for up to one grade 3 card with ["“]([^"”]+)["”] in its card name, reveal it and put it into your hand, shuffle your deck, choose a card from your hand, and discard it\.$/i);if(!match)return null;
    return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-rc-from-hand-reveal-grade-three-search-name-discard-v1",review:"Exact RC-from-hand AUTO: source-specific placement, reveal an exact Grade 3 hand card as cost, optionally search the full deck for a Grade 3 card matching the printed name fragment, shuffle, then choose and discard from hand."},effects:[{op:"search-deck-named-grade-three-then-discard",target:"controller",grade:3,nameContains:match[1],discardCount:1}]};
  }  function compilePlacedVcPaidDrawDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;const text=normalizePrintedText(printedText),match=text.match(/^AUTO\s*:?[ ]*\[([^\]]+)\] When this unit is placed on (VC|RC|VC or RC), you may pay the cost\. If you do, draw (?:a|one|(\d+)) cards?\.$/i);if(!match)return null;
    const costs=parseAbilityCosts(`[${match[1]}]`);if(costs.status!=="supported-cost"||!costs.costs.some(cost=>cost.type==="counter-blast")||!costs.costs.some(cost=>cost.type==="soul-blast")||costs.costs.some(cost=>!["counter-blast","soul-blast"].includes(cost.type)))return null;
    return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-placed-circle-counter-soul-draw-v1",review:"Structured exact placement AUTO with parsed Counter-Blast/Soul-Blast costs and a draw effect. The trigger parser retains the printed circle and exact source instance; costs are optional as written and are validated before drawing."},effects:[{op:"draw",count:match[3]?Number(match[3]):1}]};
  }  function compileVanguardPlacementDiscardDrawDefinition(cardId,abilityId,kind,printedText){
    const text=normalizePrintedText(printedText);
    if(kind!=="AUTO"||!/^AUTO\s+\[VC\]\s*:\s*When placed, COST \[discard a card from your hand\], and draw a card\.$/i.test(text))return null;
    return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-vanguard-placement-discard-draw-v1",review:"Exact [VC] AUTO. Only this source's Vanguard placement triggers; the required one-card hand discard is validated and paid before one card is drawn."},effects:[{op:"draw",count:1}]};
  }
  function compileVanguardPlacementDrawDiscardDefinition(cardId,abilityId,kind,printedText){if(kind!=="AUTO")return null;const text=normalizePrintedText(printedText);if(!/^AUTO \[(?:VC|VC\/RC)\]: When placed, draw a card, and discard a card(?: from your hand)?\.(?: This ability may only be used by a card with the same card name once a turn\.)?$/i.test(text))return null;return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-vanguard-placement-draw-discard-v1",review:"Exact AUTO text in 28 catalog records, including the concise discard wording. The source must actually enter its printed VC or VC/RC circle; the controller privately chooses a card after the draw, and draw then discard resolve in order. Same-name once-per-turn wording uses a shared name-and-ability usage key across all copies."},effects:[{op:"draw-then-discard",target:"controller",drawCount:1,discardCount:1}]};
  }  function compileContinuousLimitBreakAtThreeOrLessDefinition(cardId,abilityId,kind,printedText){if(kind!=="CONT"||!/^CONT \[RC\]: Your vanguard\u2019s "Limit Break 4" is active even when you have three or less damage\.$/i.test(normalizePrintedText(printedText)))return null;return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"cont-vanguard-limit-break-4-active-at-three-or-less-v1",review:"Exact RC CONT wording; this keyword enables the actual Vanguard's Limit Break 4 condition at three or less damage, without prompting or altering other damage thresholds."},keywords:["vanguard-limit-break-4-active-at-three-or-less"]};
  }
  function compileCrestLimitBreakAtThreeOrLessDefinition(cardId,abilityId,kind,printedText,cardContext){
    if(kind!=="CONT"||!/^\s*Crest\b/i.test(String(cardContext?.text||"")))return null;
    const text=normalizePrintedText(printedText).replace(/[’‘]/g,"'").replace(/[“”]/g,'"');
    if(!/^CONT:\s*Your vanguard's Limit Break 4 abilities are active even if your damage zone has three or less cards\.$/i.test(text))return null;
    return{id:abilityId,cardId,kind,printedText,requiredLocation:["crest"],conditionsReviewed:true,
      source:{dataset:"Bushiroad Comprehensive Rules 4.52",officialTextVerified:true,cardTextVerification:"confirmed",officialReference:"https://en.cf-vanguard.com/wordpress/wp-content/uploads/Cardfight-Vanguard-Comprehensive-Rules-4.52.pdf",patternId:"cont-crest-vanguard-limit-break-4-active-at-three-or-less-v1",review:"Exact passive Crest text listed in the official Comprehensive Rules 4.52 crest reference. It enables the controller's Vanguard Limit Break 4 abilities while this Crest is in that controller's Crest zone; no prompt or manual activation is created."},
      keywords:["vanguard-limit-break-4-active-at-three-or-less"]};
  }
  const OFFICIAL_SENTINEL_CARD_TEXT = Object.freeze({
    "cfa-1222": { cardNumber: "BT10/010EN", reference: "https://en.cf-vanguard.com/cardlist/?cardno=BT10%2F010EN", abilityTexts: {
      "cont-sentinel-keyword-v1": "[CONT]:Sentinel (You may only have up to four cards with \"[CONT]:Sentinel\" in a deck.)",
      "auto-gc-discard-protect-attacked-unit-v1": "[AUTO]:[Choose a <Royal Paladin> from your hand, and discard it] When this unit is placed on (GC), you may pay the cost. If you do, choose one of your <Royal Paladin> that is being attacked, and that unit cannot be hit until end of that battle."
    } },
    "cfa-11933": { cardNumber: "DZ-BT01/EX10EN", reference: "https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT01%2FEX10EN", abilityTexts: {
      "cont-sentinel-keyword-v1": "[CONT]:Sentinel (You may only have up to four cards with \"[CONT]:Sentinel\" in a deck)",
      "auto-gc-protect-then-conditional-discard-v1": "[AUTO]:When this unit is put on (GC), choose one of your units, and it cannot be hit until end of that battle. If your hand has two or more cards, choose a card from your hand, and discard it."
    } },
    "cfa-12005": { cardNumber: "DZ-BT01/EX21EN", reference: "https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT01%2FEX21EN", abilityTexts: {
      "cont-sentinel-keyword-v1": "[CONT]:Sentinel (You may only have up to four cards with \"[CONT]:Sentinel\" in a deck)",
      "auto-gc-protect-then-conditional-discard-v1": "[AUTO]:When this unit is put on (GC), choose one of your units, and it cannot be hit until end of that battle. If your hand has two or more cards, choose a card from your hand, and discard it."
    } },
    "cfa-12188": { cardNumber: "D-PR/759EN", reference: "https://en.cf-vanguard.com/cardlist/?cardno=D-PR%2F759EN", abilityTexts: {
      "cont-sentinel-keyword-v1": "[CONT]:Sentinel (You may only have up to four cards with \"[CONT]:Sentinel\" in a deck)",
      "auto-gc-protect-then-conditional-discard-v1": "[AUTO]:When this unit is put on (GC), choose one of your units, and it cannot be hit until end of that battle. If your hand has two or more cards, choose a card from hand, and discard it."
    } },
    "cfa-8370": { cardNumber: "D-BT01/049EN", reference: "https://en.cf-vanguard.com/cardlist/?cardno=D-BT01%2F049EN", abilityTexts: {
      "cont-sentinel-keyword-v1": "[CONT]:Sentinel (You may only have up to four cards with \"[CONT]:Sentinel\" in a deck)",
      "auto-gc-protect-then-conditional-discard-v1": "[AUTO]:When this unit is put on (GC), choose one of your units, and it cannot be hit until end of that battle. If your hand has two or more cards, choose a card from your hand, and discard it."
    } },
    "cfa-8342": { cardNumber: "D-TD03/010EN", reference: "https://en.cf-vanguard.com/cardlist/?cardno=D-TD03%2F010EN", abilityTexts: {
      "cont-sentinel-keyword-v1": "[CONT]:Sentinel (You may only have up to four cards with \"[CONT]:Sentinel\" in a deck.)",
      "auto-gc-sentinel-protect-friendly-unit-v1": "[AUTO]:When this unit is put on (GC), [COST][discard a card from hand], choose one of your units, and it cannot be hit until end of that battle."
    } },
    "cfa-12413": { cardNumber: "DZ-BT07/070EN", reference: "https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT07%2F070EN", abilityTexts: {
      "cont-sentinel-keyword-v1": "[CONT]:Sentinel (You may only have up to four cards with \"[CONT]:Sentinel\" in a deck)",
      "auto-gc-protect-then-conditional-discard-v1": "[AUTO]:When this unit is put on (GC), choose one of your units, and it cannot be hit until end of that battle. If your hand has two or more cards, choose a card from hand, and discard it."
    } },
    "cfa-12830": { cardNumber: "D-PR/794EN", reference: "https://en.cf-vanguard.com/cardlist/?cardno=D-PR%2F794EN", abilityTexts: {
      "cont-sentinel-keyword-v1": "[CONT]:Sentinel (You may only have up to four cards with \"[CONT]:Sentinel\" in a deck)",
      "auto-gc-protect-then-conditional-discard-v1": "[AUTO]:When this unit is put on (GC), choose one of your units, and it cannot be hit until end of that battle. If your hand has two or more cards, choose a card from your hand, and discard it."
    } }
  });
  function officialSentinelCardSource(cardId,patternId,review){
    const printing=OFFICIAL_SENTINEL_CARD_TEXT[String(cardId)],officialAbilityText=printing?.abilityTexts?.[patternId];
    if(!printing||!officialAbilityText)return null;
    return{dataset:"Bushiroad official card list",snapshotDate:"2026-11-07",officialCardNumber:printing.cardNumber,officialReference:printing.reference,officialTextVerified:true,officialAbilityText,patternId,review:`${review} Official card-list ability text recorded for this exact printing.`};
  }
  function compileSentinelKeywordDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="CONT")return null;
    const text=normalizePrintedText(printedText);
    if(!/^CONT:\s*Sentinel(?:\s*\((?:You may only have|You can only have) up to four cards with ["“]?(?:CONT:\s*)?Sentinel["”]? in (?:a|your) deck\.?\))?\.?$/i.test(text))return null;
    const review="Exact standalone Sentinel keyword and four-copy reminder variants compile as a CONT keyword; the deck-limit reminder is a construction restriction, not an activation choice, and no manual activation or effect prompt is created.";
    return{id:abilityId,cardId,kind,printedText,choicesReviewed:true,source:officialSentinelCardSource(cardId,"cont-sentinel-keyword-v1",review)||{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"cont-sentinel-keyword-v1",review},keywords:["sentinel"]};
  }  function compileRideFromGradeNamedVanguardDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="CONT")return null;
    const text=normalizePrintedText(printedText);
    const match=text.match(/^CONT:\s*This card can only (?:be ridden from|ride on) a grade (\d+)(?:\s+(?:card|unit))? with ["“]([^"”]+)["”] in its card name\.$/i);
    if(!match)return null;
    // This Cardfight Area row disagrees with the available card-text sources
    // about the required Faust name. Keep it unsupported until Bushiroad text
    // confirms the exact condition; compiling the local wording could reject a
    // legal ride or allow an illegal one.
    if(String(abilityId)==="cfa-9748:0"&&match[2]==="Faust VII")return null;
    const yohSource=String(cardId)==="cfa-9601"&&match[2]==="Yoh Asakura"?{
      officialCardNumber:"D-TB03/001EN",
      officialReference:"https://en.cf-vanguard.com/cardlist/?cardno=D-TB03%2F001EN",
      cardTextVerification:"official-text-confirmed"
    }:{cardTextVerification:"pending-official-source"};
    return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",...yohSource,patternId:"cont-ride-from-grade-and-named-vanguard-v1",review:yohSource.cardTextVerification==="official-text-confirmed"?"Bushiroad's official card list confirms the exact named Grade 3 ride restriction for Spirit of Sword, Yoh Asakura. The local wording 'can only ride on' is normalized to the equivalent ride-candidate restriction; no activation prompt is created.":"Exact local CONT ride-restriction template. The candidate may be ridden only when its controller's current Vanguard has the printed grade and matching name fragment. Official text review is pending, so this is ability-level implementation evidence only."},continuousRestrictions:[{type:"ride-from-grade-and-name",grade:Number(match[1]),name:match[2]}]};
  }  function compileCannotBeRiddenDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="CONT"||!/^CONT:\s*This card cannot be ridden\.$/i.test(normalizePrintedText(printedText)))return null;
    return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"cont-card-cannot-be-ridden-v1",review:"Exact standalone CONT restriction in six catalog records. This card is not a legal ride candidate from any zone; it remains usable for calls or other non-ride movements."},keywords:["cannot-be-ridden"]};
  }
  function compileDivineSkillRequiredAttackDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="CONT"||!/^CONT:\s*This unit cannot be ridden, and if you did not use \[Divine Skill\] this fight, this unit cannot attack\.$/i.test(normalizePrintedText(printedText)))return null;
    return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",officialReference:"https://en.cf-vanguard.com/about-cardfight-vanguard/",patternId:"cont-cannot-ride-until-divine-skill-used-v1",review:"Exact continuous restriction from six catalog cards. The unit is never a legal ride candidate. This location-unrestricted CONT prevents this unit from attacking until its controller has successfully used a Divine Skill this fight; declining or leaving a cost unpaid does not satisfy the condition."},keywords:["cannot-be-ridden"],continuousRestrictions:[{type:"requires-divine-skill-this-fight"}]};
  }
  function compileDragontreeRestrictedCallDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="CONT"||!/^CONT:\s*This card cannot be ridden, and cannot be normal called to RC without any Dragontree markers\.$/i.test(normalizePrintedText(printedText)))return null;
    return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"cont-no-ride-normal-call-requires-dragontree-marker-v1",review:"Exact CONT restriction across five catalog records. This card cannot be ridden; its normal call from hand to RC is legal only while its controller already has a Dragontree marker on a Rear-Guard Circle. Superior calls are not restricted by this wording."},keywords:["cannot-be-ridden"],continuousRestrictions:[{type:"normal-call-requires-dragontree-marker"}]};
  }
  function compileHarmonyDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO"||!/^AUTO\s*\[(?:VC|RC|VC\/RC)\]:\s*Harmony(?:\s*\(When (?:another of your units is placed on the same column as this unit, both units are in Harmony state until end of turn\.|your other unit is placed in the same column as this unit, both units become in harmony until end of turn\.?))?\)?\.?$/i.test(normalizePrintedText(printedText)))return null;
    return{id:abilityId,cardId,kind,printedText,trigger:{eventType:"card.placed",subject:"any"},source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-harmony-same-column-association-v1",officialReference:"https://en.cf-vanguard.com/wordpress/wp-content/uploads/Cardfight-Vanguard-Comprehensive-Rules-4.45.pdf",review:"Exact Harmony keyword and reminder templates. The AUTO source must be a different unit controlled by the same player as the exact unit placed on the same column. The association lasts to turn end while both units remain on the field; it persists if they later move columns."},effects:[{op:"associate-harmony-units",target:"source-and-event-subject",duration:"turn"}]};
  }  function compileForerunnerDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;
    const text=normalizePrintedText(printedText);
    if(!/^AUTO:\s*Forerunner(?:\s*\(When (?:(?:another|a) )?(?:unit|card) (?:(?:of|from) the same clan|with the same clan) rides this unit, you may (?:call (?:this unit|this card|it)|it) to (?:a )?\(?RC\)?\.?\))?\.?$/i.test(text))return null;
    return{id:abilityId,cardId,kind,printedText,optional:true,trigger:{eventType:"card.ridden",subject:"ridden-unit",circles:["vanguard"]},source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-forerunner-same-clan-ride-call-source-v1",officialReference:"https://en.cf-vanguard.com/wordpress/wp-content/uploads/Cardfight-Vanguard-Comprehensive-Rules-4.52.pdf",review:"Comprehensive Rules 4.52 §14.8 defines Forerunner as an optional AUTO when a unit of the same clan rides this exact unit. Rider clan and source instance are checked before queuing; accepting calls this source from Soul to an open Rear-Guard circle standing."},effects:[{op:"call-source-from-soul",target:"source",position:"stand"}]};
  }  function compileRideUponCallSoulDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO"||!/^AUTO:\s*When rode upon, you may call this card to RC\.$/i.test(normalizePrintedText(printedText)))return null;
    return{id:abilityId,cardId,kind,printedText,optional:true,trigger:{eventType:"card.ridden",subject:"event-subject",circles:["vanguard"]},source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-rode-upon-optional-source-call-v1",review:"Exact optional ride-trigger wording in seven catalog abilities. The exact prior Vanguard instance is called from Soul to an open Rear-Guard circle standing; no Forerunner same-clan condition is inferred."},effects:[{op:"call-source-from-soul",target:"source",position:"stand"}]};
  }  function compileRideClanCallSourceDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;
    const text=normalizePrintedText(printedText);
    const match=text.match(/^(?:AUTO:\s*)?When another [<«]([^>»]+)[>»] rides this unit, you may call this card to RC\.$/i);
    const excluding=text.match(/^(?:AUTO:\s*)?When a [<«]([^>»]+)[>»] other than a card named ["“]([^"”]+)["”] rides this unit, you may call this card to RC\.$/i);
    if(!match&&!excluding)return null;
    return{id:abilityId,cardId,kind,printedText,optional:true,choicesReviewed:true,trigger:{status:"recognized-trigger",eventType:"card.ridden",subject:"ridden-unit",riderClan:(match||excluding)[1],...(excluding?{excludedRiderName:excluding[2]}:{})},source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-ridden-unit-clan-optional-source-call-v1",review:excluding?"Exact clan-and-excluded-name ride wording. Matches the ridden-upon source instance, rider clan, and excluded card name; accepting calls this source from Soul to an open Rear-Guard circle standing.":"Exact 14-card catalog family. Matches the ridden-upon source instance and the rider's printed clan separately; accepting calls this exact source from Soul to an open Rear-Guard circle standing."},effects:[{op:"call-source-from-soul",target:"source",position:"stand"}]};
  }
  function compileRideNamedGradeCallSourceDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;
    const text=normalizePrintedText(printedText);
    const exact=text.match(/^AUTO:\s*When this unit is rode upon by ["“]([^"”]+)["”], call this card to RC\.$/i);
    const grade=text.match(/^AUTO:\s*When this unit is rode upon by a grade (\d+) card with ["“]([^"”]+)["”] in its card name, call this card to RC\.$/i);
    if(!exact&&!grade)return null;
    const riderCondition=exact?{riderCardNameEquals:exact[1].trim()}:{riderGrade:Number(grade[1]),riderCardNameContains:grade[2].trim()};
    return{id:abilityId,cardId,kind,printedText,choicesReviewed:true,trigger:{status:"recognized-trigger",eventType:"card.ridden",subject:"ridden-unit",circles:["vanguard"],...riderCondition},source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-rode-upon-named-grade-source-call-v1",review:exact?"Exact mandatory exact-name ride trigger. The ridden source must be the exact prior Vanguard instance now in Soul; the actual rider must be controlled by the same player and have the exact printed card name. The source is called standing to a legal Rear-Guard circle.":"Exact mandatory ride-trigger wording. The ridden source must be the exact prior Vanguard instance now in Soul; the actual rider must be controlled by the same player, have the exact printed grade, and contain the printed phrase in its card name. The source is called standing to a legal Rear-Guard circle."},effects:[{op:"call-source-from-soul",target:"source",position:"stand"}]};
  }
  function compileNamedRideDeckSearchDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;
    const match=normalizePrintedText(printedText).match(/^AUTO:\s*When a card named ["“]([^"”]+)["”] rides this unit, search your deck for up to one card named ["“]([^"”]+)["”], reveal it to your opponent, put it into your hand, and shuffle your deck\.$/i);
    if(!match)return null;
    return{id:abilityId,cardId,kind,printedText,choicesReviewed:true,trigger:{status:"recognized-trigger",eventType:"card.ridden",subject:"ridden-unit",circles:["vanguard"],riderCardNameEquals:match[1].trim()},source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-named-rider-ride-source-search-v1",review:"Exact named-rider ride AUTO. Matches the exact previous Vanguard instance and exact named rider controlled by the same player, then permits a private choice of zero or one exact-name card from Deck, reveals any selected card, adds it to hand, and shuffles."},effects:[{op:"search-deck-same-name-to-hand",target:"controller",maximum:1,cardName:match[2].trim()}]};
  }
  function compileRideSourceTopSevenTwoNameSearchDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;
    const match=normalizePrintedText(printedText).match(/^AUTO:\s*When a card named ["“]([^"”]+)["”] rides this unit, look at up to seven cards from the top of your deck, search for up to one card name(?:d)? ["“]([^"”]+)["”] or (?:card name(?:d)? )?["“]([^"”]+)["”] from among them, reveal it to your opponent, put it into your hand, and shuffle your deck\.$/i);
    if(!match)return null;
    const rider=match[1].trim(),names=[match[2].trim(),match[3].trim()];
    return{id:abilityId,cardId,kind,printedText,choicesReviewed:true,trigger:{status:"recognized-trigger",eventType:"card.ridden",subject:"ridden-unit",circles:["vanguard"],riderCardNameEquals:rider},source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-ridden-source-top-seven-two-name-search-v1",review:"Exact ride-trigger search template. The exact previous Vanguard instance and exact named rider are matched; the controller may choose zero or one of the two exact-name cards among the top seven, reveal it, add it to hand, and shuffle the deck."},effects:[{op:"search-top-up-to-one-filtered-to-hand",target:"controller",lookCount:7,maximum:1,filter:{cardNamesAny:names}}]};
  }
  function compileResistKeywordDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="CONT")return null;
    const text=normalizePrintedText(printedText);
    const exact=text.match(/^CONT\s*\[((?:VC|RC|GC)(?:\/(?:VC|RC|GC))*)\]:\s*Resist(?:\s*\(This unit cannot be chosen by the effects? of your opponent[’']s cards?\.\))?\.?$/i);
    if(!exact)return null;
    const circleLocations={VC:"vanguard",RC:"rear-guard",GC:"guardian"};
    const requiredLocation=[...new Set(exact[1].toUpperCase().split("/").map(circle=>circleLocations[circle]))];
    const official=RESIST_KEYWORD_OFFICIAL_CARD_SOURCES[String(cardId||"")];
    return{id:abilityId,cardId,kind,printedText,requiredLocation,source:{dataset:official?"Bushiroad Official Card List":"Cardfight Area snapshot",...(official?{officialTextVerified:true,cardNumber:official.cardNumber,officialReference:official.officialReference}:{snapshotDate:"2025-05-09"}),rulesReference:"https://en.cf-vanguard.com/wordpress/wp-content/uploads/Cardfight-Vanguard-Comprehensive-Rules-4.52.pdf",patternId:"cont-resist-keyword-v1",review:"Exact standalone Resist CONT keyword variants. The active circles are taken from the printed VC/RC/GC selector. Opponent effect target legality rejects this unit only while it is in a listed circle; this does not prevent non-targeting effects or targeting by its controller."},keywords:["resist"]};
  }
  const RESIST_KEYWORD_OFFICIAL_CARD_SOURCES = Object.freeze({
    "cfa-3195": Object.freeze({cardNumber:"G-CB02/020EN",officialReference:"https://en.cf-vanguard.com/cardlist/?cardno=G-CB02%2F020EN&expansion=66&view=text"}),
    "cfa-3255": Object.freeze({cardNumber:"G-CB02/030EN",officialReference:"https://en.cf-vanguard.com/cardlist/?cardno=G-CB02%2F030EN"})
  });
  const RC_CANNOT_CHOOSE_OFFICIAL_CARD_SOURCES = Object.freeze({
    "cfa-3088": Object.freeze({ cardNumber: "G-TB01/012EN", officialReference: "https://en.cf-vanguard.com/cardlist/cardsearch/?expansion=64&sort=no&view=text" }),
    "cfa-4205": Object.freeze({ cardNumber: "G-TB02/019EN", officialReference: "https://en.cf-vanguard.com/cardlist/cardsearch/?expansion=88&view=text" })
  });
  function compileRcCannotBeChosenDefinition(cardId,abilityId,kind,printedText){
    const text=normalizePrintedText(printedText),id=String(cardId||"");
    if(kind!=="CONT"||!/^CONT\s*\[RC\]:\s*This unit cannot be chosen by (?:(?:the )?effects? of )?your opponent[’']s cards?(?: effects?)?\.$/i.test(text))return null;
    const official=RC_CANNOT_CHOOSE_OFFICIAL_CARD_SOURCES[id];
    return{id:abilityId,cardId:id,kind,printedText,requiredLocation:["rear-guard"],source:{dataset:official?"Bushiroad Official Card List":"Cardfight Area snapshot",...(official?{officialTextVerified:true,cardNumber:official.cardNumber,officialReference:official.officialReference}:{snapshotDate:"2025-05-09"}),rulesReference:"https://en.cf-vanguard.com/wordpress/wp-content/uploads/Cardfight-Vanguard-Comprehensive-Rules-4.52.pdf",patternId:"cont-rc-cannot-be-chosen-by-opponent-v1",review:"Exact Rear-Guard CONT phrasing for the same Resist rule. Opponent card effects cannot choose this unit while this exact source is on RC; controller choices remain legal, and non-choosing area effects are unaffected."},keywords:["resist"]};
  }
  function compileGGuardianHealCostSubstituteDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="CONT"||!/^CONT\s*\[Hand\]:\s*You may discard this card as a ["“]HEAL["”] for the cost of calling a G guardian\.$/i.test(normalizePrintedText(printedText)))return null;
    return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"cont-hand-g-guardian-heal-cost-substitute-v1",review:"Exact Hand CONT substitution. It makes only this card instance an eligible G-Guardian Heal cost while it is in hand; it creates no activation prompt."},keywords:["g-guardian-heal-cost-substitute"]};
  }
  function compileLegacyLimitBreakAttackPowerDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;
    const text=String(printedText||""),reminder=text.match(/^(?:AUTO\s*)?(?:\[(VC|RC|VC\/RC)\]\s*)?Limit Break\s+(\d+)\s*\(This ability is active if you have\s+(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+or more damage\):\s*When this unit attacks a vanguard, this unit gets power \+(\d+) until end of (?:that )?battle\.$/i);
    const shorthand=text.match(/^AUTO\s*\[(VC|RC|VC\/RC)\]\s*Limit Break\s+(\d+)\s*:\s*When this unit attacks a vanguard, this unit gets power \+(\d+) until end of that battle\.$/i);
    const circle=reminder?.[1]||shorthand?.[1],locations=circle==="VC"?["vanguard"]:circle==="RC"?["rear-guard"]:circle==="VC/RC"?["vanguard","rear-guard"]:[];
    if(reminder&&printedNumberValue(reminder[2])===printedNumberValue(reminder[3])){return{id:abilityId,cardId,kind,printedText,requiredLocation:locations,conditions:[{type:"limit-break-active",count:printedNumberValue(reminder[2])}],source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-legacy-limit-break-vanguard-attack-power-v1",review:"Exact legacy reminder Limit Break attack template; source circle, damage threshold, target circle, and source instance are separately enforced."},effects:[{op:"modify-power",target:"source",amount:Number(reminder[4]),duration:"battle"}]}}
    if(!shorthand)return null;
    return{id:abilityId,cardId,kind,printedText,requiredLocation:locations,conditions:[{type:"limit-break-active",count:Number(shorthand[2])}],source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-legacy-limit-break-vanguard-attack-power-v1",review:"Exact shorthand Limit Break template; threshold comes from the printed shorthand and uses the rules damage count, with exact source circle, Vanguard target, and instance checks."},effects:[{op:"modify-power",target:"source",amount:Number(shorthand[3]),duration:"battle"}]};
  }
  function compileEmptyDamageZonePlacementDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;
    if(!/^AUTO\s*(?:\[RC\])?:\s*When this unit is placed on RC from hand, if your damage zone has no cards, put the top card of your deck into the damage zone\.$/i.test(String(printedText||"")))return null;
    return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-rc-from-hand-empty-damage-deck-to-damage-v1",review:"Exact catalog wording checked across matching records; source-only RC placement from hand, empty damage-zone condition, and face-up movement are modeled. This does not create a damage-check event."},effects:[{op:"deck-to-damage",target:"controller",count:1}]};
  }
  function compileAutoRcPlacementChooseFriendlyPowerDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;
    const match=normalizePrintedText(printedText).match(/^AUTO\s*(?:\[RC\])?:\s*(?:\[Counter Blast (\d+)\]\s*)?When this unit is placed on RC( from your deck)?, (?:you may pay the cost\. If you do, )?choose another of your (?:(?:grade (\d+) )?(?:[«<]([^»>]+)[»>]|units? with ["“]([^"”]+)["”] in its card name))(?: units?)?(?: [<]([^>]+)>)?, and that unit gets power \+(\d+) until end of turn\.$/i);
    if(!match)return null;
    const targetFilter={controller:"source-controller",cardType:"unit",excludeSource:true};
    if(match[3]){targetFilter.minGrade=Number(match[3]);targetFilter.maxGrade=Number(match[3]);}
    if(match[4])targetFilter.clan=match[4];if(match[5])targetFilter.cardNameContains=match[5];if(match[6])targetFilter.race=match[6];
    return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-rc-placement-choose-friendly-clan-power-turn-v1",review:"Exact RC placement AUTO: source instance must be placed on RC (and from deck where printed); optional Counter-Blast, source-excluding friendly unit target, clan/name/grade/race filters, and turn power are structured."},effects:[{op:"modify-power-target",target:"chosen",amount:Number(match[7]),duration:"turn",targetFilter,noOpIfNoLegalTargets:true}]};
  }
  function compileAutoRcPlacementSoulBlastFriendlyPowerDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;
    const match=normalizePrintedText(printedText).match(/^AUTO: \[Soul Blast (\d+)\] When this unit is placed on RC, you may pay the cost\. If you do, choose one of your other units, and that(?: unit)? gets power \+(\d+) until end of turn\.$/i);
    if(!match)return null;
    return{id:abilityId,cardId,kind,printedText,requiredLocation:["rear-guard"],optional:true,costs:[{type:"soul-blast",count:Number(match[1])}],costsReviewed:true,choicesReviewed:true,trigger:{status:"recognized-trigger",eventType:"card.placed",subject:"source",circles:["rear-guard"]},source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-rc-placement-soul-blast-choose-friendly-power-turn-v1",review:"Exact RC-placement AUTO, including both printed 'that unit gets' and 'that gets' variants. The exact source must be placed on an RC; its controller may decline or pay the printed Soul Blast, then choose another friendly Unit for the printed power until end of turn. Targeting excludes the source and opponent-controlled Units."},effects:[{op:"modify-power-target",target:"chosen",amount:Number(match[2]),duration:"turn",targetFilter:{controller:"source-controller",cardType:"unit",excludeSource:true},noOpIfNoLegalTargets:true}]};
  }
  function compileExactTemplateDefinition(cardId, abilityId, kind, printedText) {
    if (kind !== "AUTO") return null;
    const match = String(printedText || "").match(/^(?:AUTO\s*)?(?:\[(VC|RC|VC\/RC)\])?:\s*When this unit attacks, this unit gets power \+(\d+) until (?:the )?end of (?:that|the) battle\.$/i);
    if (!match) return null;
    return {
      id: abilityId, cardId, kind, printedText,
      source: { dataset: "Cardfight Area snapshot", patternId: "auto-own-attack-power-battle-v1", review: "Exact own-attack text, including legacy lines without an AUTO label and the printed 'the end of the battle' variant; source identity, optional circle restriction, and battle-duration power are validated." },
      effects: [{ op: "modify-power", target: "source", amount: Number(match[2]), duration: "battle" }]
    };
  }
  function compileAutoLegionOwnAttackHitDrawDefinition(cardId, abilityId, kind, printedText) {
    if (kind !== "AUTO") return null;
    const text = normalizePrintedText(printedText);
    if (!/^AUTO \[RC\]: When this unit(?:'|’)s attack hits a vanguard, if your vanguard is Legion, draw a card\.$/i.test(text)) return null;
    return {
      id: abilityId, cardId, kind, printedText, requiredLocation: ["rear-guard"],
      optional: false, choicesReviewed: true,
      trigger: { status: "recognized-trigger", eventType: "attack.hit", subject: "source", targetLocation: "vanguard", circles: [] },
      conditions: [{ type: "controller-vanguard-is-legion" }],
      source: { dataset: "Cardfight Area snapshot", snapshotDate: "2025-05-09", patternId: "auto-rc-own-attack-hit-legion-draw-v1", review: "Exact five-card AUTO family. Only this exact Rear-Guard's attack hitting the opposing Vanguard qualifies; the controller's current Vanguard must be Legioned at eligibility and resolution. Draw resolves for the source controller." },
      effects: [{ op: "draw", target: "controller", count: 1 }]
    };
  }
  function compileAutoOwnAttackHitClanPowerDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;
    const match=normalizePrintedText(printedText).match(/^(?:AUTO\s*)?\[(RC|VC\/RC)\]:\s*When this unit(?:'|’|’)s attack hits a vanguard, choose one of your [«<]([^»>]+)[»>]\s*,?\s*and that unit gets power \+(\d+) until end of turn\.$/i);
    if(!match)return null;
    const zoneScope=match[1].toUpperCase(),clan=match[2].trim(),amount=Number(match[3]),requiredLocation=zoneScope==="VC/RC"?["vanguard","rear-guard"]:["rear-guard"];
    return{id:abilityId,cardId,kind,printedText,requiredLocation,choicesReviewed:true,trigger:{status:"recognized-trigger",eventType:"attack.hit",subject:"source",targetLocation:"vanguard",circles:[]},source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",officialReference:"https://en.cf-vanguard.com/wordpress/wp-content/uploads/Cardfight-Vanguard-Comprehensive-Rules-4.52.pdf",patternId:zoneScope==="VC/RC"?"auto-vc-rc-own-attack-hit-clan-power-turn-v1":"auto-rc-own-attack-hit-clan-power-turn-v1",review:`Exact ${zoneScope} AUTO wording. Only this exact source's attack hitting the opposing Vanguard qualifies; its controller chooses a friendly unit of the printed clan and applies the printed power until end of turn.`},effects:[{op:"modify-power-target",target:"chosen",amount,duration:"turn",noOpIfNoLegalTargets:true,targetFilter:{controller:"source-controller",cardType:"unit",clan}}]};
  }
  function compileRcAttackHitClanLowGradeStandDefinition(cardId, abilityId, kind, printedText) {
    if (kind !== "AUTO") return null;
    const match = normalizePrintedText(printedText).match(/^AUTO \[RC\]: \[Counter Blast 2\] When this unit(?:'|’)s attack hits a vanguard, you may pay the cost\. If you do, choose one of your grade 1 or less [«<]([^»>]+)[»>] rear-guards, and stand it\.$/i);
    if (!match) return null;
    const clan = match[1].trim();
    return { id: abilityId, cardId, kind, printedText, requiredLocation: ["rear-guard"], optional: true, choicesReviewed: true,
      trigger: { status: "recognized-trigger", eventType: "attack.hit", subject: "source", targetLocation: "vanguard", circles: [] },
      costs: [{ type: "counter-blast", count: 2 }],
      source: { dataset: "Cardfight Area snapshot", snapshotDate: "2025-05-09", patternId: "auto-rc-own-attack-hit-clan-grade-one-stand-v1", review: "Exact RC source attack-hit AUTO. Requires this exact Rear-Guard's attack to hit the opposing Vanguard; the controller may Counter Blast 2, then chooses a friendly Rear-Guard of the printed clan and Grade 1 or lower to stand." },
      effects: [{ op: "stand-target", target: "chosen", allowAlreadyStanding: true, noOpIfNoLegalTargets: true, targetFilter: { controller: "source-controller", cardType: "unit", zone: "rear-guard", clan, maxGrade: 1 } }] };
  }
  function compileOpponentAbilityRetirementSoulBlastDrawDefinition(cardId, abilityId, kind, printedText) {
    if (kind !== "AUTO") return null;
    const text = normalizePrintedText(printedText).replace(/[’‘]/g, "'");
    const match = text.match(/^AUTO:\s*When this unit is retired from RC by your opponent's card's ability, COST \[Soul Blast (\d+)\], and draw a card\.$/i);
    if (!match) return null;
    return {
      id: abilityId, cardId, kind, printedText, requiredLocation: ["rear-guard"],optional: true, choicesReviewed: true,
      trigger: { status: "recognized-trigger", eventType: "card.retired", subject: "event-subject", sourceLocation: "rear-guard", destinationLocation: "drop", abilitySourceControllerRelation: "opponent", circles: [] },
      source: { dataset: "Cardfight Area snapshot", snapshotDate: "2025-05-09", patternId: "auto-rc-retired-by-opponent-ability-soul-blast-draw-v1", review: "Exact four-card AUTO family. The exact source must leave RC by retirement into Drop, and structured event provenance must identify a different controller's card ability as the cause. Soul Blast is paid by the retired card's controller before that player draws." },
      effects: [{ op: "draw", target: "controller", count: 1 }]
    };
  }
  function compileAutoAttackSoulBlastPowerDefinition(cardId, abilityId, kind, printedText) {
    if(kind!=="AUTO")return null;
    const match=String(printedText||"").match(/^AUTO\s*\[(VC\/RC|VC|RC)\]:\s*\[Soul Blast (\d+)\]\s*When this unit attacks a vanguard, you may pay the cost\. If you do, this unit gets power \+(\d+) until end of that battle\.$/i);
    if(!match)return null;
    const officialCard = String(cardId) === "cfa-2438" ? {
      officialCardNumber: "BT17/123EN",
      officialReference: "https://en.cf-vanguard.com/cardlist/?cardno=BT17%2F123EN&expansion=50&s_param=Link+Joker&view=text",
      officialTextVerified: true
    } : {};
    const circle = match[1].toUpperCase();
    const requiredLocation = circle === "VC" ? ["vanguard"] : circle === "RC" ? ["rear-guard"] : ["vanguard", "rear-guard"];
    return{id:abilityId,cardId,kind,printedText,requiredLocation,optional:true,canDecline:true,conditions:[],conditionsReviewed:true,costs:[{type:"soul-blast",count:Number(match[2])}],costsReviewed:true,choicesReviewed:true,trigger:{status:"recognized-trigger",eventType:"unit.attacked",subject:"source",circles:[],targetLocation:"vanguard"},source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",...officialCard,patternId:"auto-own-attack-soul-blast-power-battle-v1",review:"Exact own-source attack to the opponent's Vanguard, printed Soul Blast cost, optional decision, and battle-only power modifier."},effects:[{op:"modify-power",target:"source",amount:Number(match[3]),duration:"battle"}]};
  }
  function compileMandatoryAttackCounterBlastPowerDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;
    const match=String(printedText||"").match(/^AUTO\s*\[(VC\/RC|VC|RC)\]:\s*When this unit attacks, COST \[Counter Blast (\d+)\],\s*this unit gets power \+(\d+) until end of that battle\.$/i);
    if(!match)return null;
    return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-own-attack-counter-blast-power-mandatory-battle-v1",review:"Exact source attack and circle are required. The printed Counter Blast is mandatory, checked before queueing, and paid before the battle-only power modifier."},effects:[{op:"modify-power",target:"source",amount:Number(match[3]),duration:"battle"}]};
  }
  function compileAutoOwnAttackEmptySoulPowerDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;
    const match=normalizePrintedText(printedText).match(/^AUTO \[(VC\/RC|VC|RC)\]: When this unit attacks, (?:if you have an? [<«]([^>»]+)[>»] vanguard, )?if you do not have any cards in your soul, this unit gets power \+(\d+) until end of that battle\.$/i);
    if(!match)return null;
    return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-own-attack-empty-soul-power-battle-v1",review:"Exact AUTO text: the exact source instance must attack; the controller's Soul must be empty, and the optional printed Vanguard clan condition is parsed separately before resolution."},effects:[{op:"modify-power",target:"source",amount:Number(match[3]),duration:"battle"}]};
  }
  function compileAutoOwnAttackHandConditionPowerDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;
    const match=normalizePrintedText(printedText).match(/^AUTO \[(VC\/RC|VC|RC)\](?: Generation Break (\d+))?: When this unit attacks(?: a vanguard)?, if (the number of cards in your hand is (?:\d+|one|two|three|four|five|six|seven|eight|nine|ten) or (?:more|greater)|the number of cards in your hand is (?:less than|greater than) your opponent[’']s), this unit gets power \+(\d+)(?: \/ critical \+(\d+))? until end of that battle\.$/i);
    if(!match)return null;
    const effects=[{op:"modify-power",target:"source",amount:Number(match[4]),duration:"battle"}];if(match[5])effects.push({op:"modify-critical",target:"source",amount:Number(match[5]),duration:"battle"});
    return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-own-attack-hand-condition-power-battle-v1",review:"Exact AUTO attack template: source identity, printed attack target/circle, GB threshold, hand-size condition, and battle-scoped power/critical effects are modeled independently."},effects};
  }
  function compileAutoOwnAttackFieldGradeClanPowerDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;
    const id=String(cardId||""),verifiedCards={
      "cfa-679":{cardNumber:"BT03/066EN",officialReference:"https://en.cf-vanguard.com/cardlist/?cardno=BT03%2F066EN"},
      "cfa-696":{cardNumber:"BT03/005EN",officialReference:"https://en.cf-vanguard.com/cardlist/?cardno=BT03%2F005EN"}
    };
    const official=verifiedCards[id];if(!official||abilityId!==`${id}:0`)return null;
    const text=normalizePrintedText(printedText).replace(/[’‘]/g,"'").replace(/[“”]/g,'"');
    const match=text.match(/^AUTO \[(VC\/RC|VC|RC)\]: When this unit attacks, if the number of grade (\d+) [«<]([^»>]+)[»>] vanguards and\/or rear-guards you have is (\d+|one|two|three|four|five|six|seven|eight|nine|ten) or more, this unit gets power \+(\d+) until end of that battle\.$/i);
    if(!match)return null;
    const number=value=>({one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10}[String(value).toLowerCase()]||Number(value));
    const circle=match[1].toUpperCase(),locations=circle==="VC"?["vanguard"]:circle==="RC"?["rear-guard"]:["vanguard","rear-guard"];
    const grade=number(match[2]),count=number(match[4]),power=number(match[5]),clan=match[3].trim();
    if(!Number.isInteger(grade)||grade<0||!positiveInteger(count)||!positiveInteger(power)||clan!=="Royal Paladin")return null;
    return{id:abilityId,cardId:id,kind,printedText,requiredLocation:locations,trigger:{status:"recognized-trigger",eventType:"unit.attacked",subject:"source",circles:[]},conditions:[{type:"controller-field-grade-clan-count-at-least",grade,clan,count}],conditionsReviewed:true,costsReviewed:true,choicesReviewed:true,optional:false,canDecline:false,source:{dataset:"Bushiroad official card list",officialCardNumber:official.cardNumber,officialReference:official.officialReference,officialTextVerified:true,rulesReference:"https://en.cf-vanguard.com/wordpress/wp-content/uploads/Cardfight-Vanguard-Comprehensive-Rules-4.52.pdf",patternId:"auto-own-attack-field-grade-clan-count-power-battle-v1",review:"Exact Palamedes own-attack ability confirmed against Bushiroad's BT03 card-list entries. The controller counts grade 3 Royal Paladin units on VC and RC, including this source when it qualifies; only this exact source's declared attack receives +3000 until that battle ends."},effects:[{op:"modify-power",target:"source",amount:power,duration:"battle"}]};
  }
  function compileAutoOwnAttackOtherNamedUnitsPowerDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO"||String(cardId)!=="cfa-2149"||abilityId!=="cfa-2149:0")return null;
    const text=normalizePrintedText(printedText).replace(/[’‘]/g,"'").replace(/[“”]/g,'"').replace(/\s+/g," ").trim();
    const expected='AUTO [VC/RC]: When this unit attacks a vanguard, if the number of other units you have with "Seeker" in its card name is four or more, this unit gets power +3000 until end of that battle.';
    if(text!==expected)return null;
    return{id:abilityId,cardId:String(cardId),kind,printedText,requiredLocation:["vanguard","rear-guard"],trigger:{status:"recognized-trigger",eventType:"unit.attacked",subject:"source",circles:[],targetLocation:"vanguard"},conditions:[{type:"controller-field-other-card-name-contains-count-at-least",name:"Seeker",count:4}],conditionsReviewed:true,costsReviewed:true,choicesReviewed:true,optional:false,canDecline:false,costs:[],source:{dataset:"Bushiroad official card list",officialCardNumber:"BT16/062EN",officialReference:"https://en.cf-vanguard.com/cardlist/?cardno=BT16%2F062EN",officialTextVerified:true,rulesReference:"https://en.cf-vanguard.com/wordpress/wp-content/uploads/Cardfight-Vanguard-Comprehensive-Rules-4.52.pdf",patternId:"auto-own-attack-other-named-units-power-battle-v1",review:"Exact official BT16/062EN text. The exact source must attack the opponent's Vanguard from VC or RC. Count four or more other face-up, unlocked units on the controller's VC/RC whose card names contain Seeker; exclude the attacking source instance. Give only that attacker +3000 until that battle ends."},effects:[{op:"modify-power",target:"source",amount:3000,duration:"battle"}]};
  }
  function compileAutoOwnVanguardFourthBattlePowerDefinition(cardId,abilityId,kind,printedText){
    const id=String(cardId||""),specs={"cfa-1612":{index:1,cardNumber:"BT13/018EN",officialReference:"https://en.cf-vanguard.com/cardlist/?cardno=BT13%2F018EN"}},spec=specs[id];
    if(kind!=="AUTO"||!spec||abilityId!==`${id}:${spec.index}`)return null;
    const text=normalizePrintedText(printedText).replace(/[’‘]/g,"'").replace(/[“”]/g,'"').replace(/\s+/g," ").trim();
    const expected="AUTO [VC]: When this unit attacks a vanguard, if it is the fourth battle of that turn or more, this unit gets power +5000 until end of that battle.";
    if(text!==expected)return null;
    return{id:abilityId,cardId:id,kind,printedText,requiredLocation:["vanguard"],trigger:{status:"recognized-trigger",eventType:"unit.attacked",subject:"source",circles:["vanguard"],targetLocation:"vanguard",turnRelation:"controller"},conditions:[{type:"total-attack-count-this-turn-at-least",count:4}],conditionsReviewed:true,costs:[],costsReviewed:true,choicesReviewed:true,optional:false,canDecline:false,source:{dataset:"Bushiroad official card list",snapshotDate:"2026-11-07",officialCardNumber:spec.cardNumber,officialReference:spec.officialReference,officialTextVerified:true,rulesReference:"https://en.cf-vanguard.com/wordpress/wp-content/uploads/Cardfight-Vanguard-Comprehensive-Rules-4.52.pdf",patternId:"auto-own-vanguard-attack-fourth-battle-power-v1",review:"Exact official AUTO [VC] wording. Only this exact Vanguard source attacking the opponent's Vanguard qualifies. The current-turn attack count is recorded before trigger detection, and the condition is four or more (inclusive); Official FAQ Q627 confirms an attack at the stated ordinal is included. This source gets +5000 only for that battle."},effects:[{op:"modify-power",target:"source",amount:5000,duration:"battle"}]};
  }
  function compileAutoVanguardRearGuardThirdBattleLimitBreakPowerCriticalDefinition(cardId,abilityId,kind,printedText){
    const id=String(cardId||""),specs={"cfa-1612":{index:0,cardNumber:"BT13/018EN",officialReference:"https://en.cf-vanguard.com/cardlist/?cardno=BT13%2F018EN"}},spec=specs[id];
    if(kind!=="AUTO"||!spec||abilityId!==`${id}:${spec.index}`)return null;
    const text=normalizePrintedText(printedText).replace(/[’‘]/g,"'").replace(/[“”]/g,'"').replace(/\s+/g," ").trim();
    const expected="AUTO [VC] Limit Break 4 (This ability is active if you have four or more damage): When one of your rear-guards attacks a vanguard, if it is the third battle of that turn or more, this unit gets power +2000 / critical +1 until end of turn.";
    if(text!==expected)return null;
    return{id:abilityId,cardId:id,kind,printedText,requiredLocation:["vanguard"],trigger:{status:"recognized-trigger",eventType:"unit.attacked",subject:"any",circles:[],targetLocation:"vanguard"},conditions:[{type:"limit-break-active",count:4},{type:"total-attack-count-this-turn-at-least",count:3}],conditionsReviewed:true,costs:[],costsReviewed:true,choicesReviewed:true,optional:false,canDecline:false,source:{dataset:"Bushiroad official card list",snapshotDate:"2026-11-07",officialCardNumber:spec.cardNumber,officialReference:spec.officialReference,officialTextVerified:true,rulesReference:"https://en.cf-vanguard.com/wordpress/wp-content/uploads/Cardfight-Vanguard-Comprehensive-Rules-4.52.pdf",patternId:"auto-vanguard-own-rear-guard-third-battle-limit-break-power-critical-turn-v1",review:"Exact official BT13/018EN Limit Break AUTO. It belongs to this exact Vanguard but triggers only when one of its controller's Rear-Guards attacks the opponent's Vanguard on the third or a later battle. Both Limit Break 4 and the current-turn battle count are checked, and each qualifying event grants this Vanguard +2000 power and +1 critical until end of turn. Official FAQ Q626 confirms the critical increase on a fourth-or-later Rear-Guard attack."},effects:[{op:"modify-power",target:"source",amount:2000,duration:"turn"},{op:"modify-critical",target:"source",amount:1,duration:"turn"}]};
  }
  function compileAutoRcPlacementNormalDropBottomPowerDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;
    const text=normalizePrintedText(printedText);
    const match=text.match(/^AUTO:\s*When this unit is placed on RC from hand, if (?:you have|your vanguard is) a grade 3 or greater vanguard, choose up to one normal unit without sentinel from your drop, and put it on the bottom of (?:the|your) deck\. If you chose a card, this unit gets power \+(\d+) until end of turn\.$/i);
    if(!match)return null;
    return{id:abilityId,cardId,kind,printedText,requiredLocation:["rear-guard"],trigger:{status:"recognized-trigger",eventType:"card.placed",subject:"source",circles:["rear-guard"],sourceLocation:"hand"},conditions:[{type:"controller-vanguard-grade-at-least",count:3}],conditionsReviewed:true,choicesReviewed:true,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-rc-placement-hand-normal-drop-bottom-power-v1",review:"Exact five-card AUTO wording. This exact source must enter an RC from hand while its controller has a grade 3 or greater Vanguard. Its controller may choose up to one owned normal unit without Sentinel from their Drop and put it on the bottom of their Deck; the source receives the printed power only if a card was chosen and moved."},effects:[{op:"put-chosen-normal-drop-to-deck-bottom",target:"chosen",destination:"deck-bottom",optionalTarget:true,filter:{cardType:"normal-unit",excludeSentinel:true}},{op:"modify-power",target:"source",amount:Number(match[1]),duration:"turn",ifPreviousEffectSucceeded:0}]};
  }
  function compileAutoAttackCounterBlastPowerDefinition(cardId, abilityId, kind, printedText) {
    if (kind !== "AUTO") return null;
    const match = String(printedText || "").match(/^AUTO\s*\[(VC\/RC|VC|RC)\]:\s*\[Counter Blast (\d+)\]\s*When this unit attacks, you may pay the cost\. If you do, this unit gets power \+(\d+) until (?:the )?end of (that battle|this turn)\.$/i);
    if (!match) return null;
    return { id: abilityId, cardId, kind, printedText,
      source: { dataset: "Cardfight Area snapshot", patternId: "auto-own-attack-counter-blast-power-battle-v1", review: "Exact AUTO template: source circle, Counter Blast amount, optional payment, exact attacking source, and battle power modifier are parsed from printed text." },
      effects: [{ op: "modify-power", target: "source", amount: Number(match[3]), duration: match[4].toLowerCase() === "this turn" ? "turn" : "battle" }] };
  }
  function compilePaidOwnVanguardAttackPowerDefinition(cardId, abilityId, kind, printedText) {
    if (kind !== "AUTO") return null;
    const text = normalizePrintedText(printedText);
    const match = text.match(/^AUTO \[(VC\/RC|VC|RC)\](?:(?: (Shinken Hissatsu)(?: \(This ability is active if you have (\d+|one|two|three|four|five|six|seven|eight|nine|ten) or more damage\))?)|(?: (Generation Break) (\d+))|(?: (Brave)))?: \[Counter Blast (\d+)(?: & Soul Blast (\d+))?\] When this unit attacks a vanguard, you may pay the cost\. If you do, this unit gets power \+(\d+) until end of that battle\.$/i);
    if (!match) return null;
    const number = value => { if (value == null) return 0; if (/^\d+$/.test(value)) return Number(value); const names = {one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10}; return names[String(value).toLowerCase()] || 0; };
    const circle = match[1].toUpperCase(), keyword = match[2] ? "Shinken Hissatsu" : match[4] ? "Generation Break" : match[6] ? "Brave" : null;
    const damage = match[2] ? (match[3] ? number(match[3]) : 3) : 0;
    const generationBreak = match[4] ? number(match[5]) : 0;
    const counterBlast = number(match[7]), soulBlast = number(match[8]), power = number(match[9]);
    if (!counterBlast || !power || keyword === "Shinken Hissatsu" && damage !== 3 || keyword === "Generation Break" && !generationBreak || keyword !== "Generation Break" && generationBreak) return null;
    const requiredLocation = circle === "VC" ? ["vanguard"] : circle === "RC" ? ["rear-guard"] : ["vanguard", "rear-guard"];
    const conditions = keyword === "Shinken Hissatsu" ? [{ type: "damage-at-least", count: 3 }] : keyword === "Brave" ? [{ type: "controller-hand-size-at-most", count: 3 }] : [];
    const costs = [{ type: "counter-blast", count: counterBlast }];
    if (soulBlast) costs.push({ type: "soul-blast", count: soulBlast });
    return { id: abilityId, cardId: String(cardId), kind, printedText, optional: true, requiredLocation,
      trigger: { status: "recognized-trigger", eventType: "unit.attacked", subject: "source", circles: requiredLocation, targetLocation: "vanguard" },
      conditions, conditionsReviewed: true, costs, costsReviewed: true, choicesReviewed: true,
      source: { dataset: "Cardfight Area snapshot", snapshotDate: "2025-05-09", patternId: "auto-own-vanguard-attack-paid-power-battle-v1", review: "Reusable exact grammar for optional cost-paid power when this exact VC/RC unit attacks a Vanguard. Shinken Hissatsu uses the live three-Damage condition, Generation Break uses the printed face-up G-unit count, and Brave uses the live three-or-fewer-card hand condition." },
      generationBreak, effects: [{ op: "modify-power", target: "source", amount: power, duration: "battle" }] };
  }
  function compileAutoAnyTargetAttackCounterSoulPowerDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;
    const text=normalizePrintedText(printedText);
    const match=text.match(/^AUTO \[(VC\/RC|VC|RC)\]: \[Counter Blast 1 & Soul Blast 1\] When this unit attacks, you may pay the cost\. If you do, this unit gets power \+5000 until end of that battle\.$/i);
    if(!match)return null;
    const circle=match[1].toUpperCase(),requiredLocation=circle==="VC"?["vanguard"]:circle==="RC"?["rear-guard"]:["vanguard","rear-guard"];
    const officialCard=String(cardId)==="cfa-2432"?{officialCardNumber:"BT17/117EN",officialReference:"https://en.cf-vanguard.com/cardlist/?cardno=BT17%2F117EN&expansion=50&s_param=Link+Joker&view=text",officialTextVerified:true}:{};
    return{id:abilityId,cardId:String(cardId),kind,printedText,requiredLocation,optional:true,canDecline:true,
      trigger:{status:"recognized-trigger",eventType:"unit.attacked",subject:"source",circles:requiredLocation},
      conditions:[],conditionsReviewed:true,costs:[{type:"counter-blast",count:1},{type:"soul-blast",count:1}],costsReviewed:true,choicesReviewed:true,
      source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",officialTextVerified:false,...officialCard,patternId:"auto-own-attack-paid-counter-soul-power-battle-v1",review:"Exact repeated catalog template. The source must be this exact VC/RC attacker; because its text does not restrict the attack target, either a legal opposing Vanguard or Rear-Guard target qualifies. The controller may pay Counter Blast 1 and Soul Blast 1, then this source gets +5000 for that battle. Official text was directly confirmed for Railstar Dragon only; remaining printings need official-source review."},
      effects:[{op:"modify-power",target:"source",amount:5000,duration:"battle"}]};
  }
  function compileFriendlyRearGuardRetireVanguardAttackDefinition(cardId, abilityId, kind, printedText) {
    if (kind !== "AUTO") return null;
    const text = normalizePrintedText(printedText);
    const match = text.match(/^AUTO \[VC\]: \[Choose one of your rear-guards, and retire it\] When this unit attacks a vanguard, (?:(if this unit is Legion), )?you may pay the cost\. If you do, this unit gets (?:power \+(\d+)|critical \+(\d+)) until end of that battle\.$/i);
    if (!match) return null;
    const amount = Number(match[2] || match[3]);
    if (!positiveInteger(amount)) return null;
    const effect = match[2]
      ? { op: "modify-power", target: "source", amount, duration: "battle" }
      : { op: "modify-critical", target: "source", amount, duration: "battle" };
    return { id: abilityId, cardId: String(cardId), kind, printedText, optional: true,
      requiredLocation: ["vanguard"],
      trigger: { status: "recognized-trigger", eventType: "unit.attacked", subject: "source", circles: ["vanguard"], targetLocation: "vanguard" },
      conditions: match[1] ? [{ type: "controller-vanguard-is-legion" }] : [],
      conditionsReviewed: true,
      costs: [{ type: "retire-rear-guard", count: 1, targetFilter: { controller: "source-controller", zone: "rear-guard" } }],
      costsReviewed: true, choicesReviewed: true,
      source: { dataset: "Cardfight Area snapshot", snapshotDate: "2025-05-09", patternId: "auto-vanguard-attack-retire-friendly-rearguard-cost-battle-modifier-v1", review: "Exact AUTO [VC] grammar. The exact source Vanguard must attack a Vanguard; when printed, the Legion condition is checked on that same controller Vanguard. Its controller may pay by choosing one currently controlled Rear-Guard and retiring that exact instance, then the printed source modifier lasts only for that battle." },
      effects: [effect] };
  }
  function compileClanCounterBlastAttackPowerDefinition(cardId, abilityId, kind, printedText) {
    if (kind !== "AUTO") return null;
    const text = normalizePrintedText(printedText);
    const match = text.match(/^AUTO\s*\[VC\/RC\]:\s*\[Counter Blast (\d+)\s*-\s*«([^»]+)»\]\s*When this unit attacks, if you have an? «([^»]+)» vanguard, you may pay the cost\. If you do, this unit gets power \+(\d+) until (?:the )?end of that battle\.$/i);
    if (!match || match[2].trim().toLowerCase() !== match[3].trim().toLowerCase()) return null;
    const clan = match[2].trim();
    return { id: abilityId, cardId, kind, printedText, optional: true, conditionsReviewed: true, costsReviewed: true, choicesReviewed: true,
      requiredLocation: ["vanguard", "rear-guard"],
      trigger: { status: "recognized-trigger", eventType: "unit.attacked", subject: "source", turnRelation: "any", circles: ["vanguard", "rear-guard"] },
      conditions: [{ type: "controller-vanguard-has-clan", value: clan }],
      costs: [{ type: "counter-blast", count: Number(match[1]), filter: { clan } }],
      source: { dataset: "Cardfight Area snapshot", patternId: "auto-own-attack-clan-counter-blast-power-battle-v1", review: "Exact printed clan cost and Vanguard condition are preserved. The source instance must attack from VC/RC; a distinct face-up Damage card of the printed clan must be paid before applying battle-only power." },
      effects: [{ op: "modify-power", target: "source", amount: Number(match[4]), duration: "battle" }] };
  }
  function compileClanDiscardOwnAttackPowerDefinition(cardId, abilityId, kind, printedText) {
    if (kind !== "AUTO") return null;
    const text = normalizePrintedText(printedText);
    const match = text.match(/^AUTO \[(VC\/RC|VC|RC)\]:?\s*(?:\[Choose a [«<]([^»>]+)[»>] from your hand, and discard it\]\s*)When this unit attacks(?: a vanguard)?, (?:you may pay the cost\. If you do, |COST \[Choose a [«<]([^»>]+)[»>] from your hand, and discard it\], and )this unit gets power \+(\d+)(?: \/ critical \+(\d+))? until end of that battle\.$/i);
    if (!match) return null;
    const clan = (match[2] || match[3] || "").trim();
    if (!clan) return null;
    const effects = [{ op: "modify-power", target: "source", amount: Number(match[4]), duration: "battle" }];
    if (match[5]) effects.push({ op: "modify-critical", target: "source", amount: Number(match[5]), duration: "battle" });
    const circle = match[1].toUpperCase();
    const locations = circle === "VC" ? ["vanguard"] : circle === "RC" ? ["rear-guard"] : ["vanguard", "rear-guard"];
    return { id: abilityId, cardId, kind, printedText, optional: /you may pay the cost/i.test(text), choicesReviewed: true, requiredLocation: locations,
      trigger: { status: "recognized-trigger", eventType: "unit.attacked", subject: "source", turnRelation: "any", circles: locations },
      costs: [{ type: "discard", count: 1, filter: { clan } }],
      source: { dataset: "Cardfight Area snapshot", snapshotDate: "2025-05-09", patternId: "auto-own-attack-clan-discard-power-battle-v1", review: "Exact own-unit attack template. The printed source circle, clan-filtered hand discard, optionality, power/critical amount and battle duration are represented; the attack event must identify this exact source instance." }, effects };
  }
  function compileBoostedAttackHitDiscardDrawDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;
    if(!/^AUTO\s*\[RC\]:\s*\[Choose a card from your hand, and discard it\]\s*When an attack hits during the battle that this unit boosted, you may pay the cost\. If you do, draw a card\.$/i.test(normalizePrintedText(printedText)))return null;
    return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-boosting-unit-attack-hit-discard-draw-v1",review:"Exact booster instance and battle-hit event are matched; the optional one-card hand discard is paid before drawing one card."},effects:[{op:"draw",count:1}]};
  }
  function compileBoostedVanguardAttackCounterBlastDrawDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;
    const pattern=/^AUTO\s*\[RC\]\s*Generation Break (\d+) \(This ability is active if you have one or more face up G units(?: in total)? (?:on your VC and\/or G Zone|in total on your VC or G zone)\): \[Counter Blast 1\] When this unit attacks a vanguard, if this unit is boosted, you may pay the cost\. If you do, draw a card\.$/i;
    const match=String(printedText||"").match(pattern);
    if(!match||Number(match[1])!==1)return null;
    return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-gb-boosted-vanguard-attack-counter-blast-draw-v1",review:"Exact Diviner, Kuroikazuchi catalog text. Own attack to Vanguard, exact booster evidence, GB1, Counter Blast 1, optional cost, and one-card draw are modeled."},effects:[{op:"draw",count:1}]};
  }
  function compileBoostedVanguardAttackCounterBlastSoulChargePowerDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;
    const pattern=/^AUTO\s*\[RC\]\s*Generation Break (\d+) \(This ability is active if you have one or more face up G units(?: in total)? (?:on your VC and\/or G Zone|in total on your VC or G zone)\): \[Counter Blast (\d+)\] When this unit attacks a vanguard, if this unit is boosted, you may pay the cost\. If you do, Soul Charge (\d+), and this unit gets power \+(\d+) until end of that battle\.$/i;
    const match=String(printedText||"").match(pattern);
    if(!match||match.slice(1).some(value=>!positiveInteger(Number(value))))return null;
    return{id:abilityId,cardId,kind,printedText,requiredLocation:["rear-guard"],trigger:{status:"recognized-trigger",eventType:"unit.attacked",subject:"source",targetLocation:"vanguard"},conditions:[{type:"generation-break",count:Number(match[1])},{type:"source-was-boosted"}],costs:[{type:"counter-blast",count:Number(match[2])}],canDecline:true,conditionsReviewed:true,costsReviewed:true,choicesReviewed:true,optional:true,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-gb-boosted-vanguard-attack-counter-blast-soul-charge-power-battle-v1",review:"Exact Squallmaker Vampir text template. The source must be this Rear-Guard's own boosted attack to a Vanguard with the printed Generation Break active; optional Counter Blast is paid before Soul Charge, then only the same source receives the printed battle power."},effects:[{op:"soul-charge",count:Number(match[3])},{op:"modify-power",target:"source",amount:Number(match[4]),duration:"battle"}]};
  }
  function compilePlacedOnRearGuardSoulBlastDrawDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;
    const match=String(printedText||"").match(/^AUTO:\s*\[Soul Blast (\d+)\] When this unit is placed on RC, you may pay the cost\. If you do, draw a card\.$/i);
    if(!match)return null;
    return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-place-rc-soul-blast-draw-v1",review:"Exact AUTO template checked against six matching card records. Placement must be on RC, this unit must be the event source, Soul Blast cost must be payable, and the optional resolution draws one card."},effects:[{op:"draw",count:1}]};
  }
  function compilePlacedOnRearGuardSoulBlastClanDrawDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;
    const match=normalizePrintedText(printedText).match(/^AUTO:\s*\[Soul Blast (\d+)\] When this unit is placed on RC, if you have a [«<]([^»>]+)[»>] vanguard, you may pay the cost\. If you do, draw a card\.$/i);
    if(!match)return null;
    return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-place-rc-soul-blast-clan-draw-v1",review:"Exact RC placement AUTO with a printed controller-Vanguard clan gate, optional Soul Blast cost, and one-card draw. The trigger must be the exact source instance entering RC; the clan condition is evaluated against the controller's current Vanguard."},effects:[{op:"draw",count:1}]};
  }
  function compilePlacedOnRearGuardFromDeckSoulBlastClanDrawDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;
    const match=normalizePrintedText(printedText).match(/^AUTO:\s*\[Soul Blast (\d+)\] When this unit is placed on RC from your deck, if you have a [«<]([^»>]+)[»>] vanguard, you may pay the cost\. If you do, draw a card\.$/i);
    if(!match||!positiveInteger(Number(match[1])))return null;
    const clan=String(match[2]).trim(),count=Number(match[1]);
    return{id:abilityId,cardId,kind,printedText,requiredLocation:["rear-guard"],trigger:{status:"recognized-trigger",eventType:"card.placed",subject:"source",circles:["rear-guard"],sourceLocation:"deck",destinationLocation:"rear-guard"},conditions:[{type:"controller-vanguard-has-clan",value:clan}],costs:[{type:"soul-blast",count}],canDecline:true,optional:true,conditionsReviewed:true,costsReviewed:true,choicesReviewed:true,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-place-rc-from-deck-soul-blast-clan-draw-v1",review:"Exact AUTO requires this exact source instance to move from the deck to a Rear-Guard Circle. Calls from hand or Drop and placements on other circles do not qualify. The controller's current Vanguard must match the printed clan; Soul Blast is optional and drawing one card follows payment."},effects:[{op:"draw",count:1}]};
  }
  function compileOwnAttackHitCounterBlastTopFiveClanGradeSearchDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;
    const text=normalizePrintedText(printedText).replace(/[’‘]/g,"'");
    const match=text.match(/^AUTO \[VC\/RC\]: \[Counter Blast (\d+)\] When this unit's attack hits a vanguard, you may pay the cost\. If you do, look at up to five cards from the top of your deck, search for up to one grade (\d+) or greater [«<]([^»>]+)[»>] from among them, reveal it to your opponent, put it into your hand, and shuffle your deck\.$/i);
    if(!match||!positiveInteger(Number(match[1]))||!Number.isInteger(Number(match[2]))||Number(match[2])<0)return null;
    const count=Number(match[1]),minGrade=Number(match[2]),clan=String(match[3]).trim();
    return{id:abilityId,cardId,kind,printedText,requiredLocation:["vanguard","rear-guard"],trigger:{status:"recognized-trigger",eventType:"attack.hit",subject:"source",targetLocation:"vanguard",circles:[]},costs:[{type:"counter-blast",count}],canDecline:true,optional:true,conditionsReviewed:true,costsReviewed:true,choicesReviewed:true,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-own-attack-hit-counter-blast-top-five-clan-grade-search-v1",review:"Exact AUTO: only this source instance's own attack hitting the opposing Vanguard makes it eligible. Its controller may pay the printed Counter-Blast, then may add up to one card of the printed minimum grade and clan from the top five, reveal it, and shuffle. The printed text does not add a card-type restriction."},effects:[{op:"search-top-up-to-one-filtered-to-hand",target:"controller",lookCount:5,maximum:1,filter:{minGrade,clan}}]};
  }
  function compileRearGuardAdvantageAttackPowerDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;
    const match=String(printedText||"").match(/^(?:AUTO\s*)?\[(VC|RC|VC\/RC)\]:\s*When this unit attacks, (?:if the number of rear-guards (?:you have is more than your opponent[’']s|you have is greater than your opponent[’']s)|(?:if|and) you have more rear-guards than your opponent), this unit gets power \+(\d+) until end of that battle\.$/i);
    if(!match)return null;
    return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-own-attack-rear-guard-advantage-power-battle-v1",review:"Exact own-attack wording, including legacy lines without an AUTO label; source attack, VC/RC header, parsed live Rear-Guard comparison, and battle-duration power are separately validated."},effects:[{op:"modify-power",target:"source",amount:Number(match[2]),duration:"battle"}]};
  }
  function compileBoostSelfPowerOnBoostDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;
    const match=String(printedText||"").match(/^AUTO\s*\[RC\]:\s*When this unit boosts, this unit gets power \+(\d+) until end of turn\.$/i);
    if(!match)return null;
    return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-own-boost-turn-power-v1",review:"Exact RC source-boost event and own-source turn power. Battle aggregation includes the exact booster when the boost trigger resolves."},effects:[{op:"modify-power",target:"source",amount:Number(match[1]),duration:"turn"}]};
  }
  function compileBoostThenDeckReturnDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;
    const text=normalizePrintedText(printedText),match=text.match(/^AUTO \[RC\]: When this unit boosts, the boosted unit gets power \+(\d+) until end of that battle, and at the beginning of the end phase of that turn, return this unit to your deck, and shuffle your deck\.$/i);
    if(!match)return null;
    const amount=Number(match[1]);
    if(!positiveInteger(amount))return null;
    return{id:abilityId,cardId,kind,printedText,requiredLocation:["rear-guard"],trigger:{status:"recognized-trigger",eventType:"unit.boosted",subject:"source",circles:[]},conditions:[],costs:[],conditionsReviewed:true,costsReviewed:true,choicesReviewed:true,optional:false,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-boost-power-battle-then-return-self-end-phase-v1",review:"Exact AUTO [RC] source-boost wording. The exact booster grants the attack target +the printed power until battle end, then schedules this same instance to return to its owner's deck at the beginning of this turn's End Phase and shuffle."},effects:[{op:"modify-power-target",target:"boosted-unit",amount,duration:"battle",targetFilter:{controller:"source-controller",cardType:"unit"}},{op:"schedule-source-return-to-deck-at-turn-end",target:"source",due:"end-phase-start",shuffle:true}]};
  }
  function compileLegionVanguardBoostPowerDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;
    const match=normalizePrintedText(printedText).match(/^AUTO \[RC\]: When this unit boosts a vanguard, if your vanguard is Legion, the boosted unit gets power \+(\d+) until end of that battle\.$/i);
    if(!match)return null;
    return{id:abilityId,cardId,kind,printedText,conditions:[{type:"controller-vanguard-is-legion"}],source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-rc-boost-vanguard-legion-power-battle-v1",review:"Exact 14-record boost AUTO family. Requires this exact RC instance to be the booster, the actual boosted target to be the controller's Vanguard, and the live Vanguard instance to carry a Legion mate link; the power increase lasts only for that battle."},effects:[{op:"modify-power-target",target:"boosted-unit",amount:Number(match[1]),duration:"battle",targetFilter:{controller:"source-controller",cardType:"unit",zone:"vanguard"}}]};
  }
  function compileLegionOwnVanguardAttackPowerDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;
    const match=normalizePrintedText(printedText).match(/^AUTO \[VC\]: When this unit attacks a vanguard, if this unit is Legion, this unit gets power \+(\d+) until end of that battle\.$/i);
    if(!match)return null;
    return{id:abilityId,cardId,kind,printedText,requiredLocation:["vanguard"],conditions:[{type:"source-is-legion"}],source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-vc-own-attack-legion-power-battle-v1",review:"Exact VC AUTO family. The exact Vanguard instance must attack a Vanguard and currently have a Legion mate association; the printed power applies only for that battle."},effects:[{op:"modify-power",target:"source",amount:Number(match[1]),duration:"battle"}]};
  }
  function compileRearGuardOnLegionTurnPowerDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;
    const match=normalizePrintedText(printedText).match(/^AUTO \[RC\]: When your vanguard Legion, this unit gets power \+(\d+) until end of turn\.$/i);
    if(!match)return null;
    return{id:abilityId,cardId,kind,printedText,requiredLocation:["rear-guard"],source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-rc-vanguard-legions-source-turn-power-v1",review:"Exact RC AUTO template. The event must identify the controller's exact Vanguard becoming Legioned; only this Rear-Guard source receives the printed power through turn end."},effects:[{op:"modify-power",target:"source",amount:Number(match[1]),duration:"turn"}]};
  }
  function compileRearGuardOwnAttackLegionPowerDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;
    const match=normalizePrintedText(printedText).match(/^AUTO \[RC\]: When this unit attacks, if your vanguard is Legion, this unit gets power \+(\d+) until end of that battle\.$/i);
    if(!match)return null;
    return{id:abilityId,cardId,kind,printedText,requiredLocation:["rear-guard"],conditions:[{type:"controller-vanguard-is-legion"}],source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-rc-own-attack-legion-power-battle-v1",review:"Exact RC AUTO family. This exact Rear-Guard must attack, its controller's current Vanguard must be Legioned, and the printed power applies only for that attack's battle."},effects:[{op:"modify-power",target:"source",amount:Number(match[1]),duration:"battle"}]};
  }
  function compileAutoBoostedByQualifiedUnitPowerDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;
    const match=normalizePrintedText(printedText).match(/^AUTO(?: \[(VC\/RC|VC|RC)\])?:\s*When this unit is boosted by (?:a |an )?(?:[«<]([^»>]+)[»>]|a unit with ["“]([^"”]+)["”] in its card name), this unit gets power \+(\d+) until end of (?:that )?(battle|turn)\.$/i);
    if(!match)return null;
    const qualifier=match[2]||null,nameFragment=match[3]||null,amount=Number(match[4]),duration=match[5].toLowerCase()==="turn"?"turn":"battle";
    return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-boosted-by-qualified-unit-power-v1",review:"Exact AUTO belongs to the boosted source instance. The boost event must identify that exact target, while the separate booster instance is checked against the printed clan/race/name qualifier; power duration is parsed from the text."},effects:[{op:"modify-power",target:"source",amount,duration}]};
  }
  function compileBoostedByPowerThresholdCriticalDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;
    const match=normalizePrintedText(printedText).match(/^AUTO \[RC\] Generation Break (\d+): When this unit is boosted by a unit with power of (\d+) or greater, this unit gets critical \+(\d+) until end of that battle\.$/i);
    if(!match)return null;
    return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-boosted-by-power-threshold-critical-battle-v1",review:"Exact catalog wording ties the source to Rear-Guard, checks Generation Break, compares the actual booster instance power captured at the boost event, and applies critical only for that battle."},effects:[{op:"modify-critical",target:"source",amount:Number(match[3]),duration:"battle"}]};
  }
  function compileBoostedLimitBreakClanCounterBlastPowerDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;
    const match=normalizePrintedText(printedText).match(/^AUTO \[RC\]: \[Counter Blast (\d+)\] When this unit boosts a [«]([^»]+)[»] with Limit Break (\d+), you may pay the cost\. If you do, the boosted unit gets power \+(\d+) until end of that battle\.$/i);
    if(!match)return null;
    return{id:abilityId,cardId,kind,printedText,optional:true,choicesReviewed:true,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-rc-boosts-clan-limit-break-counter-blast-power-v1",review:"Exact 15-card clan-specific AUTO family. The exact booster instance and boosted unit are bound by the boost event; the target must have the printed clan and an actual Limit Break ability of the printed threshold. Counter Blast is optional and the target receives battle-only power."},effects:[{op:"modify-power-target",target:"boosted-unit",amount:Number(match[4]),duration:"battle",targetFilter:{controller:"source-controller",cardType:"unit"}}]};
  }
  function compileBoostedLimitBreakHitSoulDrawDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;
    const match=normalizePrintedText(printedText).match(/^(?:AUTO\s*)?\[RC\]: \[Put this unit into your soul\] When an attack hits a vanguard during the battle that this unit boosted a [«<]([^»]+)[»>] with Limit Break (\d+), you may pay the cost\. If you do, draw a card\.$/i);
    if(!match)return null;
    return{id:abilityId,cardId,kind,printedText,requiredLocation:["rear-guard"],optional:true,choicesReviewed:true,trigger:{status:"recognized-trigger",eventType:"attack.hit",subject:"booster",targetLocation:"vanguard",boostedUnitClan:match[1],boostedUnitLimitBreak:Number(match[2]),requiresBoostedBattle:true},source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-boosted-limit-break-vanguard-hit-source-soul-draw-v1",review:"Exact RC AUTO family across 14 clan variants. The exact source must be the booster from the same battle; its boosted attacker must have the printed clan and Limit Break threshold, and that attack must hit a Vanguard. The optional cost moves only the source from RC to Soul before drawing one card."},effects:[{op:"draw",count:1}]};
  }
  function compileOwnAttackLimitBreakClanFieldPowerDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;
    const match=normalizePrintedText(printedText).match(/^(?:AUTO\s*)?\[(VC\/RC|VC|RC)\]: When this unit attacks, if you have an? [«<]([^»>]+)[»>] vanguard or rear-guard with Limit Break (\d+), this unit gets power \+(\d+) until end of that battle\.$/i);
    if(!match)return null;
    const circle=match[1].toUpperCase(),clan=match[2],threshold=Number(match[3]);
    return{id:abilityId,cardId,kind,printedText,requiredLocation:circle==="VC"?["vanguard"]:circle==="RC"?["rear-guard"]:["vanguard","rear-guard"],conditions:[{type:"controller-field-has-clan-limit-break",clan,count:threshold}],source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-own-attack-clan-limit-break-field-power-battle-v1",review:"Exact 16-record own-attack AUTO family. The exact source instance must attack from its printed VC/RC circle; another field unit controlled by that player must have the printed clan and Limit Break threshold. The printed source power lasts only for this battle."},effects:[{op:"modify-power",target:"source",amount:Number(match[4]),duration:"battle"}]};
  }
  function compileBoostedClanVanguardHitReturnHandDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;
    const match=normalizePrintedText(printedText).match(/^(?:AUTO\s*)?\[RC\]: When an attack hits a vanguard during the battle that this unit boosted an? [«<]([^»>]+)[»>], you may return this unit to your hand\.$/i);
    if(!match)return null;
    return{id:abilityId,cardId,kind,printedText,requiredLocation:["rear-guard"],optional:true,choicesReviewed:true,trigger:{status:"recognized-trigger",eventType:"attack.hit",subject:"booster",targetLocation:"vanguard",boostedUnitClan:match[1],requiresBoostedBattle:true},source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-boosted-clan-vanguard-hit-return-source-hand-v1",review:"Exact twelve-card clan-variant AUTO family. The exact source must be the booster in the same battle, its attacker must match the printed clan, and that attack must hit a Vanguard. Accepting returns only this Rear-Guard source to its controller's hand."},effects:[{op:"move-source-to-hand",target:"source",from:"rear-guard"}]};
  }
  function compileAttackHitClanVanguardCounterChargeDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;
    const match=normalizePrintedText(printedText).match(/^(?:AUTO\s*)?\[(VC\/RC|VC|RC)\]: When this unit[’']s attack hits a vanguard, if you have a [«<]([^»>]+)[»>] vanguard, choose a card from your damage zone, and turn it face up\. \(Counter Charge (\d+)\)$/i);
    if(!match)return null;
    const circle=match[1].toUpperCase();
    return{id:abilityId,cardId,kind,printedText,requiredLocation:circle==="VC"?["vanguard"]:circle==="RC"?["rear-guard"]:["vanguard","rear-guard"],choicesReviewed:true,trigger:{status:"recognized-trigger",eventType:"attack.hit",subject:"source",targetLocation:"vanguard",circles:[]},conditions:[{type:"controller-vanguard-has-clan",value:match[2]}],source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-own-attack-hit-clan-vanguard-counter-charge-v1",review:"Exact eight-record clan-gated AUTO family. The ability source's own attack must hit the opposing Vanguard, its controller's current Vanguard must match the printed clan, and the controller chooses a face-down Damage card for the printed Counter Charge amount."},effects:[{op:"counter-charge",count:Number(match[3])}]};
  }
  function compileAttackHitCounterChargeDefinition(cardId, abilityId, kind, printedText) {
    if (kind !== "AUTO") return null;
    const match = normalizePrintedText(printedText).match(/^AUTO \[(VC\/RC)\]: When this unit(?:'|’)s attack hits a vanguard, choose a card from your damage zone, and turn it face up\. \(Counter Charge 1\)\.?$/i);
    if (!match) return null;
    return { id: abilityId, cardId, kind, printedText, requiredLocation: ["vanguard", "rear-guard"], choicesReviewed: true,
      trigger: { status: "recognized-trigger", eventType: "attack.hit", subject: "source", targetLocation: "vanguard", circles: [] },
      source: { dataset: "Cardfight Area snapshot", snapshotDate: "2025-05-09", patternId: "auto-own-attack-hit-counter-charge-v1", review: "Exact mandatory AUTO. The exact source unit's attack must hit the opposing Vanguard; its controller chooses one of their face-down Damage cards to turn face up." },
      effects: [{ op: "counter-charge", count: 1 }] };
  }
  function compileBoostedAttackHitCounterChargeReturnDefinition(cardId,abilityId,kind,printedText) {
    const id=String(cardId||""),ids=new Set(["cfa-11783","cfa-11784","cfa-11785"]);
    const text="AUTO [RC]: When the attack it boosted hits, you may Counter Charge 1. If you do, return this unit to your deck, and shuffle your deck.";
    if(kind!=="AUTO"||!ids.has(id)||abilityId!==`${id}:0`||normalizePrintedText(printedText)!==text)return null;
    return{id:abilityId,cardId:id,kind,printedText,requiredLocation:["rear-guard"],optional:true,canDecline:true,
      trigger:{status:"recognized-trigger",eventType:"attack.hit",subject:"booster",requiresBoostedBattle:true},
      conditionsReviewed:true,costsReviewed:true,choicesReviewed:true,costs:[],
      source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",cardTextVerification:"local-catalog-only",patternId:"auto-boosted-attack-hit-counter-charge-return-source-v1",review:"Exact three-card repeated-text family from the local catalog. The exact Rear-Guard booster may Counter Charge one of its controller's face-down damage cards only when the unit it actually boosted hits; if chosen, that same source returns to its owner's deck and that deck is shuffled. Official card-text confirmation remains pending."},
      effects:[{op:"counter-charge-and-return-source-to-deck",target:"source",count:1,shuffle:true}]};
  }
  function compileOwnAttackHitSoulChargeOneDefinition(cardId, abilityId, kind, printedText) {
    if (kind !== "AUTO" || String(cardId) !== "cfa-10069" || abilityId !== "cfa-10069:0" ||
        !/^AUTO \[VC\/RC\]: When this unit(?:'|’)s attack hits a vanguard, Soul Charge 1\.$/i.test(normalizePrintedText(printedText))) return null;
    return { id: abilityId, cardId, kind, printedText, requiredLocation: ["vanguard", "rear-guard"], choicesReviewed: true,
      trigger: { status: "recognized-trigger", eventType: "attack.hit", subject: "source", targetLocation: "vanguard", circles: [] },
      source: { dataset: "Bushiroad official card list", snapshotDate: "2025-05-09", officialCardNumbers: ["D-TD02/002EN", "D-SS05/037EN", "DZ-SS07/002EN"], patternId: "auto-own-attack-hit-soul-charge-one-v1", review: "Exact mandatory AUTO for Demonic Stone Dragon, Jewelneel. The exact VC or RC source must make its own attack hit the opposing Vanguard; its controller Soul Charges one card." },
      effects: [{ op: "soul-charge", count: 1 }] };
  }
  function compileOwnRcAttackHitSoulChargeOneDefinition(cardId, abilityId, kind, printedText) {
    const id = String(cardId || "");
    const official = id === "cfa-8404";
    if (kind !== "AUTO" || !["cfa-8404", "cfa-13158"].includes(id) || abilityId !== `${id}:${id === "cfa-8404" ? 0 : 1}` ||
        !/^AUTO \[RC\]: When this unit(?:'|’|‘)s attack hits, Soul Charge 1\.$/i.test(normalizePrintedText(printedText))) return null;
    return { id: abilityId, cardId: id, kind, printedText, requiredLocation: ["rear-guard"], optional: false,
      trigger: { status: "recognized-trigger", eventType: "attack.hit", subject: "source", circles: ["rear-guard"] },
      conditionsReviewed: true, costsReviewed: true, choicesReviewed: true,
      source: { dataset: "Cardfight Area snapshot", snapshotDate: "2025-05-09",
        ...(official ? { officialCardNumbers: ["D-BT01/069EN", "D-PR/731EN"], officialReference: "https://en.cf-vanguard.com/cardlist/?cardno=D-BT01%2F069EN", officialTextVerified: true } : { cardTextVerification: "local-catalog-only" }),
        patternId: "auto-rc-own-attack-hit-soul-charge-one-v1",
        review: "Exact mandatory Rear-Guard AUTO family. Only this source instance's own attack must hit; no target circle is printed, so an opposing Vanguard or Rear-Guard can be hit. Its controller Soul Charges one card. The alternate card's imported text still awaits direct official confirmation." },
      effects: [{ op: "soul-charge", target: "controller", count: 1 }] };
  }
  function compileOwnAttackHitClanSoulChargeOneDefinition(cardId, abilityId, kind, printedText) {
    const specs = {
      "cfa-467": { clan: "Dark Irregulars", verification: "official", cardNumber: "BT01/071EN", reference: "https://en.cf-vanguard.com/cardlist/cardsearch/?expansion=5&s_param=Dark+Irregulars&sort=&view=text" },
      "cfa-535": { clan: "Kagero", verification: "secondary-source-cross-check", reference: "https://cardfight.fandom.com/wiki/Flame_Edge_Dragon" },
      "cfa-811": { clan: "Pale Moon", verification: "secondary-source-cross-check", reference: "https://cardfight.fandom.com/wiki/Hungry_Clown" }
    };
    const id = String(cardId || ""), spec = specs[id];
    const normalized = normalizePrintedText(printedText).replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim();
    const expected = spec && `AUTO [VC/RC]: When this unit's attack hits, if you have a «${spec.clan}» vanguard, you may Soul Charge 1.`;
    if (!spec || kind !== "AUTO" || abilityId !== `${id}:0` || normalized !== expected) return null;
    const officialSource = spec.verification === "official";
    return {
      id: abilityId, cardId: id, kind, printedText, requiredLocation: ["vanguard", "rear-guard"],
      trigger: { status: "recognized-trigger", eventType: "attack.hit", subject: "source", circles: [] },
      conditions: [{ type: "controller-vanguard-has-clan", value: spec.clan }], costs: [],
      conditionsReviewed: true, costsReviewed: true, choicesReviewed: true, optional: true, canDecline: true,
      source: {
        dataset: "Cardfight Area snapshot", snapshotDate: "2025-05-09",
        ...(officialSource ? { officialCardNumber: spec.cardNumber, officialReference: spec.reference, officialTextVerified: true } : { cardTextVerification: spec.verification, reference: spec.reference }),
        patternId: "auto-own-attack-hit-clan-soul-charge-one-v1",
        review: officialSource
          ? "Blue Dust's wording and card number match the Bushiroad official card list. Its exact VC or RC instance must make its own attack hit; the controller must still have a Dark Irregulars Vanguard when resolving the optional Soul Charge 1. The printed wording does not restrict which opposing unit is hit."
          : "The local catalog wording and clan condition match the cited archival card reference; primary Bushiroad text confirmation is still pending. The exact VC or RC source must make its own attack hit, and the controller must still have the printed-clan Vanguard when resolving the optional Soul Charge 1. The printed wording does not restrict which opposing unit is hit."
      },
      effects: [{ op: "soul-charge", target: "controller", count: 1 }]
    };
  }
  function compileJewelneelRodeUponSoulChargeDrawDefinition(cardId, abilityId, kind, printedText) {
    const id = String(cardId || "");
    const normalized = normalizePrintedText(printedText).replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, " ").trim();
    const expected = 'AUTO: When this unit is rode upon by a unit with "Drajeweled" in its card name, Soul Charge 1, and if your soul has three or more cards with different grades, draw a card.';
    if (kind !== "AUTO" || id !== "cfa-10069" || abilityId !== "cfa-10069:1" || normalized !== expected) return null;
    return {
      id: abilityId, cardId: id, kind, printedText, choicesReviewed: true, conditionsReviewed: true, costsReviewed: true, optional: false,
      trigger: { status: "recognized-trigger", eventType: "card.ridden", subject: "ridden-unit", circles: ["vanguard"], riderCardNameContains: "Drajeweled" },
      source: { dataset: "Bushiroad official card list", snapshotDate: "2025-05-09", officialCardNumbers: ["D-TD02/002EN", "D-SS05/037EN", "DZ-SS07/002EN"], officialReference: "https://en.cf-vanguard.com/cardlist/?cardno=DZ-SS07%2F002EN", patternId: "auto-jewelneel-rode-upon-drajeweled-soul-charge-distinct-grade-draw-v1", review: "Exact mandatory AUTO for Demonic Stone Dragon, Jewelneel. It requires this exact Vanguard instance to be ridden by a current Vanguard whose trusted card name contains Drajeweled. Soul Charge resolves first; only then does the draw effect check whether Soul has at least three distinct trusted grades." },
      effects: [
        { op: "soul-charge", target: "controller", count: 1 },
        { op: "draw", count: 1, condition: { op: "controller-soul-distinct-grades-at-least", count: 3 } }
      ]
    };
  }
  function compileUnboostedAttackSelfProtectionDefinition(cardId,abilityId,kind,printedText){
    const text=normalizePrintedText(printedText);
    if(kind!=="AUTO"||!/^AUTO\s*\[RC\]:\s*When this unit is attacked without being boosted, this unit cannot be hit until (?:the end of )?that battle\.?$/i.test(text))return null;
    return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-rc-attacked-unboosted-cannot-be-hit-v1",review:"Exact RC source as attacked target, unboosted-attacker event requirement, and current battle only."},effects:[{op:"protect-attacked-source",target:"source",duration:"battle"}]};
  }
  function compileRearGuardVanguardAttackSacrificeDrawPowerDefinition(cardId,abilityId,kind,printedText){
    const match=normalizePrintedText(printedText).match(/^AUTO \[RC\] Generation Break 1: When your vanguard attacks, COST \[put this unit into your soul\], draw a card, and one of your vanguards gets power \+(\d+) until end of that battle\.$/i);if(kind!=="AUTO"||!match)return null;return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-rc-gb-vanguard-attack-sacrifice-draw-power-v1",review:"Exact RC/GB1 AUTO in 24 catalog records. The player's Vanguard attack is the trigger, the exact Rear-Guard pays by moving into Soul, then draw resolves before power is applied to the attacking friendly Vanguard."},effects:[{op:"draw",count:1},{op:"modify-power-target",target:"chosen",amount:Number(match[1]),duration:"battle",targetFilter:{controller:"source-controller",cardType:"unit",zone:"vanguard"}}]};
  }
  function compileOwnVanguardNameAttackSourceSoulDrawPowerDefinition(cardId,abilityId,kind,printedText){
    const names={"cfa-3842":"Gavrail","cfa-3959":"Bigbelly","cfa-3980":"Yasuie","cfa-3998":"Darkface"},name=names[String(cardId)];
    if(kind!=="AUTO"||!name||abilityId!==`${cardId}:0`)return null;
    const exact=`AUTO [RC]: [Put this unit into your soul] When your vanguard attacks, if you have a vanguard with "${name}" in its card name, you may pay the cost. If you do, draw a card, choose one of your vanguards, and it gets power +5000 until end of that battle.`;
    if(String(printedText)!==exact)return null;
    return{id:abilityId,cardId,kind,printedText,requiredLocation:["rear-guard"],optional:true,conditions:[{type:"controller-vanguard-name-contains",value:name}],conditionsReviewed:true,costs:[{type:"source-to-soul",count:1}],costsReviewed:true,choicesReviewed:true,trigger:{status:"recognized-trigger",eventType:"unit.attacked",subject:"vanguard",circles:[]},source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-vanguard-name-attack-source-soul-draw-power-battle-v1",review:"Exact four-card AUTO family. The controller's exact Vanguard attack triggers this Rear-Guard's optional source-to-Soul cost; the live Vanguard must contain its card's printed name fragment. If paid, draw one, then select the friendly Vanguard to receive +5000 for that same battle."},effects:[{op:"draw",count:1},{op:"modify-power-target",target:"chosen",amount:5000,duration:"battle",targetFilter:{controller:"source-controller",cardType:"unit",zone:"vanguard"}}]};
  }
  function compileNamedGradeVanguardAttackSacrificeDrawPowerDefinition(cardId,abilityId,kind,printedText){
    const text=normalizePrintedText(printedText);
    const match=text.match(/^AUTO \[RC\]: \[Put this unit into your soul\] When your vanguard attacks, if you have a grade (\d+) or greater vanguard with ["“]([^"”]+)["”] in its card name, you may pay the cost\. If you do, draw a card, choose one of your vanguards, and it gets power \+(\d+) until end of that battle\.$/i);
    if(kind!=="AUTO"||!match)return null;
    return{id:abilityId,cardId,kind,printedText,optional:true,choicesReviewed:true,conditions:[{type:"controller-vanguard-grade-at-least",count:Number(match[1])},{type:"controller-vanguard-name-contains",value:match[2]}],source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-rc-named-grade-vanguard-attack-source-soul-draw-power-v1",review:"Exact Rear-Guard AUTO in 17 catalog records. The controller's Vanguard attack triggers it; current Vanguard grade and name are checked from live state, and only the exact source Rear-Guard may pay its optional source-to-Soul cost before draw and chosen Vanguard battle power."},effects:[{op:"draw",count:1},{op:"modify-power-target",target:"chosen",amount:Number(match[3]),duration:"battle",targetFilter:{controller:"source-controller",cardType:"unit",zone:"vanguard"}}]};
  }
  function compileGradeNamedVanguardAttackSacrificeDrawPowerDefinition(cardId,abilityId,kind,printedText){
    const match=normalizePrintedText(printedText).match(/^AUTO \[RC\]: When your grade (\d+) or greater vanguard with ["“]([^"”]+)["”] in its card name attacks, COST \[put this unit into (?:your )?soul\], draw a card, choose one of your vanguards, and it gets power \+(\d+) until end of that battle\.$/i);
    if(kind!=="AUTO"||!match)return null;
    return{id:abilityId,cardId,kind,printedText,optional:true,choicesReviewed:true,conditions:[{type:"controller-vanguard-grade-at-least",count:Number(match[1])},{type:"controller-vanguard-name-contains",value:match[2]}],source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-rc-grade-named-vanguard-attack-sacrifice-draw-power-v1",review:"Exact 24-record family. The controller's exact Vanguard attack is the trigger; the live Vanguard must meet the printed minimum grade and name substring. The source RC pays its optional Soul cost before drawing and selecting a friendly Vanguard for battle-only power."},effects:[{op:"draw",count:1},{op:"modify-power-target",target:"chosen",amount:Number(match[3]),duration:"battle",targetFilter:{controller:"source-controller",cardType:"unit",zone:"vanguard"}}]};
  }
  function compileOwnAttackHitClanRearGuardDrawDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;
    const match=normalizePrintedText(printedText).match(/^AUTO \[VC\/RC\]: When this unit[’']s attack hits a vanguard, if you have four or more other [«<]([^»>]+)[»>] rear-guards, draw a card\.$/i);
    if(!match)return null;
    return{id:abilityId,cardId,kind,printedText,choicesReviewed:true,conditions:[{type:"controller-other-rear-guards-of-clan-at-least",count:4,clan:match[1]}],source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-own-vanguard-hit-clan-rear-guards-draw-v1",review:"Exact nine-card AUTO family. The exact source instance must be the attacker, the attack must hit a Vanguard, and four other current controller Rear-Guards must each match the printed clan before the mandatory draw."},effects:[{op:"draw",count:1}]};
  }
  function compileGuardianConditionalHandDiscardProtectionDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO"||!/^AUTO:\s*When this unit is put on GC, choose one of your units, and it cannot be hit until end of that battle\. If your hand has two or more cards, choose a card from (?:your )?hand, and discard it\.$/i.test(normalizePrintedText(printedText)))return null;return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-gc-protect-then-conditional-discard-v1",review:"Exact AUTO variants in 63 catalog records. The GC source's protection resolves first; a separate hand-discard effect occurs only if the controller has at least two cards when that effect resolves."},effects:[{op:"protect-target",target:"chosen",duration:"battle",requiresAttackedTarget:true,targetFilter:{controller:"source-controller",cardType:"unit",mustBeAttacked:true}},{op:"discard-from-hand",target:"controller",count:1,condition:{op:"hand-count-at-least",count:2}}]};
  }
  function compileGuardianPlacedDiscardProtectionDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO"||!/^AUTO\s*\[GC\]:\s*When placed, COST \[discard a card from your hand\], and one of your units cannot be hit until end of that battle\.$/i.test(normalizePrintedText(printedText)))return null;return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-gc-when-placed-discard-protect-unit-v1",review:"Exact [GC] shorthand template in 92 catalog records. Trigger requires this source instance to enter Guardian Circle; the controller pays one discard and selects a friendly unit for battle-duration protection."},effects:[{op:"protect-target",target:"chosen",duration:"battle",targetFilter:{controller:"source-controller",cardType:"unit"}}]};
  }
  function compileGuardianNoGradeThreeRideChoiceDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;const text=normalizePrintedText(printedText);if(!/^AUTO:\s*When this unit is put on GC from hand, if you did not ride a grade 3 or greater unit this fight, perform one of the following\. • Choose one of your vanguards, and it gets power \+10000 until end of turn\. • Choose one of your opponent[’']s units, and it gets critical -2 until end of that battle\.$/i.test(text))return null;
    return{id:abilityId,cardId,kind,printedText,conditions:[{type:"controller-has-not-ridden-grade-three-plus-this-fight"}],source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-gc-no-grade-three-ride-choice-v1",review:"Exact 27-card GC AUTO wording. Requires the exact source to be placed on GC from hand and the controller's fight-level ride history to explicitly show no Grade 3+ ride. The controller chooses exactly one effect: +10000 to a friendly Vanguard until end of turn, or -2 critical to one opponent unit for this battle."},effects:[{op:"g-guardian-grade-three-replacement-choice",target:"controller",choices:[{id:"vanguard-power",amount:10000,targetFilter:{controller:"source-controller",cardType:"unit",zone:"vanguard"}},{id:"opponent-critical",amount:-2,targetFilter:{controller:"opponent",cardType:"unit"}}]}]};
  }
  function compileGuardianAttackedUnitProtectionDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;const text=normalizePrintedText(printedText),match=text.match(/^AUTO(?:\s*\[GC\])?:\s*\[([^\]]+)\]\s*When this unit is placed on GC(?: from hand)?,\s*you may pay the cost\. If you do, choose (?:one|up to one) of your (.+?) that (?:is|are) being attacked, and (?:that unit|it) cannot be hit until end of that battle\.$/i);if(!match)return null;const cost=parseAbilityCosts(`[${match[1]}]`);if(cost.status!=="supported-cost"||cost.costs.reduce((sum,item)=>sum+item.count,0)!==1)return null;const description=match[2].trim(),clan=description.match(/^[«<]([^»>]+)[»>]$/)?.[1]?.trim()||null,vanguard=/^vanguards?$/i.test(description),optionalTarget=/\bchoose up to one of your\b/i.test(text);if(!clan&&!/^(?:units?|vanguards?)$/i.test(description))return null;const targetFilter={controller:"source-controller",cardType:"unit",...(clan?{clan}:{}),...(vanguard?{zone:"vanguard"}:{}),mustBeAttacked:true};return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-gc-discard-protect-attacked-unit-v1",review:"Exact Guardian Circle variant. The source must be placed on GC, its printed discard cost is validated (including any clan filter), and target selection is restricted to the actual attacked friendly unit for this battle."},effects:[{op:"protect-target",target:"chosen",...(optionalTarget?{optionalTarget:true}:{}),duration:"battle",requiresAttackedTarget:true,targetFilter}]};
  }
  // Recompile the same exact template with the source card's printed type line
  // available. A bracketed trait is a clan when it matches the card's clan;
  // otherwise a trait printed after the clan/nation is a race (for example,
  // Zodiac Time Beast). Keep the typed filter in both its payment and target.
  function compileGuardianAttackedUnitProtectionDefinition(cardId,abilityId,kind,printedText,cardContext){
    if(kind!=="AUTO")return null;
    const text=normalizePrintedText(printedText),match=text.match(/^AUTO(?:\s*\[GC\])?:\s*\[([^\]]+)\]\s*When this unit is placed on GC(?: from hand)?,\s*you may pay the cost\. If you do, choose (?:one|up to one) of your (.+?) that (?:is|are) being attacked, and (?:that unit|it) cannot be hit until end of that battle\.$/i);
    if(!match)return null;
    const parsedCost=parseAbilityCosts(`[${match[1]}]`);
    if(parsedCost.status!=="supported-cost"||parsedCost.costs.reduce((sum,item)=>sum+item.count,0)!==1)return null;
    const trait=match[2].trim().match(/^[«<]([^»>]+)[»>]$/)?.[1]?.trim()||null,vanguard=/^vanguards?$/i.test(match[2].trim()),optionalTarget=/\bchoose up to one of your\b/i.test(text);
    if(!trait&&!/^(?:units?|vanguards?)$/i.test(match[2].trim()))return null;
    const header=(String(cardContext?.text||"").split(/\r?\n/).map(item=>item.trim()).find(Boolean)||"").split("/").map(item=>item.trim().toLocaleLowerCase());
    const clans=[cardContext?.clan,...(cardContext?.clans||[])].filter(Boolean).map(item=>String(item).trim().toLocaleLowerCase());
    const traitKey=value=>clans.includes(value.toLocaleLowerCase())||header[0]===value.toLocaleLowerCase()?"clan":header.slice(1).includes(value.toLocaleLowerCase())?"race":"clan";
    const costs=parsedCost.costs.map(cost=>cost.filter?.clan?{...cost,filter:{[traitKey(cost.filter.clan)]:cost.filter.clan}}:cost);
    const targetFilter={controller:"source-controller",cardType:"unit",...(trait?{[traitKey(trait)]:trait}:{}),...(vanguard?{zone:"vanguard"}:{}),mustBeAttacked:true};
    return{id:abilityId,cardId,kind,printedText,costs,costsReviewed:true,optional:true,choicesReviewed:true,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-gc-discard-protect-attacked-unit-v1",review:"Exact Guardian Circle variant. The source must be placed on GC, its printed clan or race discard cost is validated, and target selection is restricted to the actual attacked friendly unit for this battle."},effects:[{op:"protect-target",target:"chosen",...(optionalTarget?{optionalTarget:true}:{}),duration:"battle",requiresAttackedTarget:true,targetFilter}]};
  }
  function compileGuardianNamedDropCounterChargeDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;const text=normalizePrintedText(printedText),match=text.match(/^AUTO:\s*When this unit is placed on GC from hand, COST \[discard a card from hand\], choose one of your vanguards being attacked, and it cannot be hit until end of that battle\. If your drop has (?:a card named\s*|a\s*)["“]([^"”]+)["”], Counter Charge 1\.$/i);if(!match)return null;
    return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-gc-protect-attacked-vanguard-named-drop-counter-charge-v1",review:"Exact named-drop GC family. Requires this source to enter GC from hand, pays the printed discard, protects only the controller's Vanguard currently being attacked, and resolves Counter Charge afterward only when the named card is in the Drop."},requiredLocation:["guardian"],trigger:{status:"recognized-trigger",eventType:"card.placed",subject:"source",circles:["guardian"],sourceLocation:"hand"},effects:[{op:"protect-target",target:"chosen",duration:"battle",requiresAttackedTarget:true,targetFilter:{controller:"source-controller",cardType:"unit",zone:"vanguard",mustBeAttacked:true}},{op:"conditional-counter-charge",target:"controller",count:1,condition:{type:"controller-drop-has-card-name",cardName:match[1]}}]};
  }
  function compileGuardianNamedDropDrawDiscardDefinition(cardId,abilityId,kind,printedText){
    const cardIdText=String(cardId),known={
      "cfa-2841":{cardName:"Little Skull Witch, Nemain",cardNumber:"G-LD01/010EN",officialReference:"https://en.cf-vanguard.com/cardlist/?cardno=G-LD01%2F010EN",optionalTarget:false},
      "cfa-3701":{cardName:"Flame of Tranquility, Aermo",cardNumber:"G-LD02/011EN",officialReference:"https://en.cf-vanguard.com/cardlist/?cardno=G-LD02%2F011EN",optionalTarget:true},
      "cfa-5742":{cardName:"Pancake Mask",optionalTarget:false}
    }[cardIdText];
    if(kind!=="AUTO"||!known||abilityId!==`${cardIdText}:1`)return null;
    const text=normalizePrintedText(printedText),match=text.match(/^AUTO:\s*\[choose a card from your hand, and discard it\]\s*When this unit is placed on GC from hand, you may pay the cost\. If you do, choose (?:up to )?one of your vanguards that is being attacked, and that unit cannot be hit until end of that battle\. Then, if you have a card named ["“]([^"”]+)["”] in your drop zone, draw a card, choose a card from your hand, and discard it\.$/i);
    if(!match||match[1]!==known.cardName)return null;
    const source={dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-gc-named-drop-protect-draw-discard-v1",review:known.officialReference
      ?`Exact Guardian Circle ability, cross-checked against Bushiroad ${known.cardNumber}. The exact source must enter GC from hand, its controller may pay one hand discard, and it can protect only that controller's vanguard currently being attacked. The later draw-then-discard happens only if a same-name card is in that controller's Drop after cost payment. ${known.optionalTarget?"Bushiroad's official Aermo wording says up to one target; the local snapshot omits up to, so resolution follows the official optional-target wording.":"The printed target is required."}`
      :"Exact Guardian Circle ability from the local Cardfight Area snapshot. The exact source must enter GC from hand, its controller may pay one hand discard, and it can protect only that controller's vanguard currently being attacked. The later draw-then-discard happens only if a same-name card is in that controller's Drop after cost payment. No official listing was located; whole-card verification stays pending."};
    if(known.cardNumber){source.officialCardNumber=known.cardNumber;source.officialReference=known.officialReference;}
    return{id:abilityId,cardId:cardIdText,kind,printedText,costs:[{type:"discard",count:1}],costsReviewed:true,optional:true,choicesReviewed:true,conditionsReviewed:true,requiredLocation:["guardian"],trigger:{status:"recognized-trigger",eventType:"card.placed",subject:"source",circles:["guardian"],sourceLocation:"hand"},source,effects:[{op:"protect-target",target:"chosen",...(known.optionalTarget?{optionalTarget:true}:{}),duration:"battle",requiresAttackedTarget:true,targetFilter:{controller:"source-controller",cardType:"unit",zone:"vanguard",mustBeAttacked:true}},{op:"conditional-draw-then-discard",target:"controller",drawCount:1,discardCount:1,condition:{op:"controller-drop-has-card-name",cardName:known.cardName}}]};
  }
  function compileGuardianSentinelProtectionDefinition(cardId,abilityId,kind,printedText){
    const text=normalizePrintedText(printedText);
    if(kind!=="AUTO"||!/^AUTO\b/i.test(text)||!/\bwhen this unit (?:is )?(?:placed on|put (?:on|into)) (?:your )?(?:GC|guardian circle)\b/i.test(text))return null;
    const costClan=text.match(/\[choose (?:a|one) [«<]([^»>]+)[»>] from (?:your )?hand, and discard it\]/i)?.[1]?.trim()||null;
    const costAllowed=/\[(?:discard a card from (?:your )?hand|choose a card from (?:your )?hand, and discard it)\]/i.test(text)||Boolean(costClan);
    const target=text.match(/choose one of your (?:[«<]([^»>]+)[»>]|units?), and (?:(?:that unit|it) )?cannot be hit until end of (?:that )?battle\.?$/i);
    const namedTarget=text.match(/choose one of your units with ["“]([^"”]+)["”] in its card name, and (?:that unit|it) cannot be hit until end of that battle\.?$/i);
    if(!costAllowed||(!target&&!namedTarget))return null;
    const targetClan=target?.[1]?.trim()||null,targetNameContains=namedTarget?.[1]?.trim()||null;
    if(targetNameContains&&!/^AUTO:\s*\[choose a card from your hand, and discard it\]\s*When this unit is placed on GC from hand, you may pay the cost\. If you do, choose one of your units with ["“][^"”]+["”] in its card name, and it cannot be hit until end of that battle\.$/i.test(text))return null;
    const targetFilter={controller:"source-controller",cardType:"unit",...(targetClan?{clan:targetClan}:{}),...(targetNameContains?{cardNameContains:targetNameContains}:{})};
    if(!targetNameContains)return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-gc-sentinel-protect-friendly-unit-v1",review:"Exact self-placement on Guardian Circle, validated one-card discard and target clan filters, and chosen friendly unit protected for this battle."},effects:[{op:"protect-target",target:"chosen",duration:"battle",targetFilter}]};
    return{id:abilityId,cardId,kind,printedText,optional:true,choicesReviewed:true,requiredLocation:["guardian"],trigger:{status:"recognized-trigger",eventType:"card.placed",subject:"source",circles:["guardian"],sourceLocation:"hand"},costs:[{type:"discard",count:1}],source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-gc-sentinel-protect-friendly-unit-name-filter-v1",review:"Exact Guardian Circle sentinel protection. The exact source must be placed on GC from hand, its optional one-card hand discard is paid by its controller, and the chosen friendly target must contain the printed card-name substring before it is protected for the battle."},effects:[{op:"protect-target",target:"chosen",duration:"battle",targetFilter}]};
  }
  function compileAttackedSelfBattlePowerDefinition(cardId,abilityId,kind,printedText){
    const match=String(printedText||"").match(/^AUTO\s*\[(VC|RC|VC\/RC)\]:\s*When this unit is attacked, this unit gets power \+(\d+) until the end of that battle\.$/i);
    if(kind!=="AUTO"||!match)return null;
    return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-attacked-source-battle-power-v1",review:"Exact attacked unit, its printed VC/RC scope, and a battle-only increase to the active attack's defending target power."},effects:[{op:"modify-defending-source-power",target:"source",amount:Number(match[2]),duration:"battle"}]};
  }
  function compileAttackGradeThresholdPowerDefinition(cardId,abilityId,kind,printedText){
    const match=normalizePrintedText(printedText).match(/^AUTO\s*\[(VC|RC|VC\/RC)\]:\s*When this unit attacks a grade (\d+) or greater unit, this unit gets power \+(\d+) until end of that battle\.(?: \(SHIFT \+ left click to get a Persona Shield ticket\))?$/i);
    if(kind!=="AUTO"||!match)return null;
    const circle=match[1].toUpperCase(),requiredLocation=circle==="VC"?["vanguard"]:circle==="RC"?["rear-guard"]:["vanguard","rear-guard"];
    return{id:abilityId,cardId,kind,printedText,requiredLocation,trigger:{status:"recognized-trigger",eventType:"unit.attacked",subject:"source",circles:requiredLocation},conditions:[{type:"attack-target-grade-at-least",count:Number(match[2])}],conditionsReviewed:true,costsReviewed:true,choicesReviewed:true,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-own-attack-target-grade-power-battle-v1",review:"Exact own attacker and target-unit grade threshold are checked at trigger time; UI-only Persona Shield reminder text is retained and ignored mechanically."},effects:[{op:"modify-power",target:"source",amount:Number(match[3]),duration:"battle"}]};
  }
  function compileOwnAttackOpponentRearGuardCapPowerDefinition(cardId,abilityId,kind,printedText){
    const match=String(printedText||"").match(/^AUTO\s*\[(VC|RC|VC\/RC)\]:\s*When this unit attacks, if the number of rear-guards your opponent has is two or less, this unit gets power \+(\d+) until end of that battle\.$/i);
    if(kind!=="AUTO"||!match)return null;
    return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-own-attack-opponent-rearguard-cap-power-battle-v1",review:"Exact own-source attack text; the opponent's live Rear-Guard count is checked and only this attacker receives the battle power."},effects:[{op:"modify-power",target:"source",amount:Number(match[2]),duration:"battle"}]};
  }
  function compileOwnAttackHandAdvantagePowerDefinition(cardId,abilityId,kind,printedText){
    const match=String(printedText||"").match(/^AUTO\s*\[(VC|RC|VC\/RC)\]:\s*When this unit attacks, if the number of cards in your hand is greater than your opponent[’']s, this unit gets power \+(\d+) until end of that battle\.$/i);
    if(kind!=="AUTO"||!match)return null;
    return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-own-attack-hand-advantage-power-battle-v1",review:"Exact own-source attack template; live hand counts are compared at trigger time and the battle modifier is applied to the attacking source."},effects:[{op:"modify-power",target:"source",amount:Number(match[2]),duration:"battle"}]};
  }
  function compileOwnAttackPowerPerCountDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;
    const normalized=normalizePrintedText(printedText).replace(/[’]/g,"'");
    const match=normalized.match(/^AUTO \[RC\]: When this unit attacks, this unit gets power \+(\d+) until end of that battle for (each of your rear-guards|every five cards in your drop|every three cards in your soul|each of your opponent's rear-guards|each set order in your order zone|each of your opponent's open RC)\.$/i);
    if(!match)return null;
    const rule=SOURCE_POWER_PER_COUNT_TEXT_RULES[match[2].toLowerCase()];
    if(!rule)return null;
    return{id:abilityId,cardId,kind,printedText,requiredLocation:["rear-guard"],conditions:[],conditionsReviewed:true,costs:[],costsReviewed:true,choicesReviewed:true,optional:false,trigger:{status:"recognized-trigger",eventType:"unit.attacked",subject:"source",circles:["rear-guard"]},source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-rc-own-attack-power-per-count-battle-v1",review:"Exact Rear-Guard own-attack template. The battle bonus is computed from the controller's or opponent's live authoritative zone count when this exact source attacks; locked cards are excluded from Rear-Guard counts, drop and Soul thresholds round down, and the modifier applies only to the current battle."},effects:[{op:"source-power-per-count",target:"source",amountPerCount:Number(match[1]),duration:"battle",countBy:rule.countBy,divisor:rule.divisor}]};
  }
  function compileRidePhaseDiscardSoulBlastDrawDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO"||!/^AUTO:\s*When this card is discarded from hand during your ride phase, COST \[Soul Blast 2\], and draw a card\.$/i.test(normalizePrintedText(printedText)))return null;
    return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-ride-phase-discard-soul-blast-draw-v1",review:"Exact discarded card, hand source, Ride phase, Soul Blast 2, and one draw."},effects:[{op:"draw",count:1}]};
  }
  function compileRidePhaseDiscardSourceToSoulDefinition(cardId,abilityId,kind,printedText){
    const expected="AUTO: When this card is discarded from hand during your ride phase, you may put this card into your soul.";
    if(kind!=="AUTO"||String(cardId)!=="cfa-10071"||abilityId!=="cfa-10071:0"||normalizePrintedText(printedText)!==expected)return null;
    return{id:abilityId,cardId:String(cardId),kind,printedText,optional:true,requiredLocation:[],conditionsReviewed:true,costsReviewed:true,choicesReviewed:true,
      trigger:{status:"recognized-trigger",eventType:"card.discarded",subject:"source",sourceLocation:"hand",destinationLocation:"drop",requiredPhase:"ride",turnRelation:"controller"},
      source:{dataset:"Bushiroad official card list",snapshotDate:"2025-05-09",officialCardNumbers:["D-TD02/007EN"],officialReference:"https://en.cf-vanguard.com/cardlist/?cardno=D-TD02%2F007EN&expansion=194&view=text",patternId:"auto-ride-phase-discard-source-to-soul-v1",review:"Exact optional AUTO for Mystic Accordionist. It only follows this exact card being discarded from its controller's hand during that controller's Ride Phase; accepting moves that same card from Drop to Soul."},
      effects:[{op:"move-source-to-soul",target:"source",from:"drop"}]};
  }
  function compileGuardianOrRideDeckDiscardAltCostDrawDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO"||!/^AUTO:\s*When this unit is put on GC from hand or discarded from hand while riding from the ride deck, COST \[Counter Blast 1 or Energy Blast 3\], and draw a card\.$/i.test(normalizePrintedText(printedText)))return null;
    return{id:abilityId,cardId,kind,printedText,requiredLocation:[],costAlternatives:[[{type:"counter-blast",count:1}],[{type:"energy-blast",count:3}]],conditionsReviewed:true,costsReviewed:true,choicesReviewed:true,optional:false,trigger:{status:"recognized-trigger",circles:[],anyOf:[{status:"recognized-trigger",eventType:"card.placed",subject:"source",circles:["guardian"],sourceLocation:"hand"},{status:"recognized-trigger",eventType:"card.discarded",subject:"source",sourceLocation:"hand",destinationLocation:"drop",requiredPhase:"ride",requiredTimingWindow:"ride-deck-cost",discardReason:"ride-deck-cost"}]},source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-gc-or-ride-deck-discard-alt-cost-draw-v1",review:"Exact five-card AUTO family. It triggers only when this exact card enters GC from hand or is discarded as the Ride Deck ride cost during Ride Phase. The controller selects exactly one payable printed cost branch, then draws one card; neither an unrelated hand discard nor an unrelated GC move qualifies."},effects:[{op:"draw",count:1}]};
  }
  function compileRidePhaseDiscardBottomDeckDrawDefinition(cardId,abilityId,kind,printedText){
    const text=normalizePrintedText(printedText),match=text.match(/^AUTO:?\s*When this card is discarded from hand during your ride phase, COST \[Soul Blast (\d+)\s*&\s*put this card on the bottom of (?:your )?deck\], and draw a card\.$/i);
    const implicitHandMatch=!match&&RIDE_PHASE_DISCARD_BOTTOM_DECK_DRAW_IMPLICIT_HAND_TEXT_IDS.has(String(cardId))?text.match(/^AUTO:?\s*When this card is discarded during your ride phase, COST \[Soul Blast (\d+)\s*&\s*put this card on the bottom of (?:your )?deck\], and draw a card\.$/i):null;
    const soulBlastCount=Number(match?.[1]||implicitHandMatch?.[1]||0);
    if(kind!=="AUTO"||soulBlastCount<1)return null;
    return{id:abilityId,cardId,kind,printedText,trigger:{status:"recognized-trigger",eventType:"card.discarded",subject:"source",sourceLocation:"hand",destinationLocation:"drop",requiredPhase:"ride",turnRelation:"controller"},source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-ride-phase-discard-soul-blast-bottom-deck-draw-v1",review:"Exact Ride Phase discard trigger. Requires this exact instance discarded from hand during its controller's Ride Phase, pays Soul Blast and returns that source from Drop to deck bottom as costs before drawing one card."},effects:[{op:"draw",count:1}]};
  }
  function compileGuardianSecondAttackShieldDefinition(cardId,abilityId,kind,printedText){
    const text=normalizePrintedText(printedText),match=text.match(/^AUTO:?\s*When this unit is put on GC, if your opponent.{0,2}s attacking unit has attacked two or more times this turn, this unit gets shield \+(\d+) until end of that battle\. \(Active if this battle is its second attack this turn or more\)$/i);
    if(kind!=="AUTO"||!match||!positiveInteger(match[1]))return null;
    return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-gc-opponent-second-attack-shield-v1",review:"Exact AUTO trigger on Guardian Circle placement. Eligibility checks the current opposing attacker’s per-turn count before resolving; the shield modifier applies only to the current battle."},effects:[{op:"modify-shield-source",target:"source",amount:Number(match[1]),duration:"battle"}]};
  }
  function compileGuardianCallTopFiveDefinition(cardId,abilityId,kind,printedText){
    const text=normalizePrintedText(printedText),match=text.match(/^AUTO:?\s*(?:\[GC\]\s*)?(?:\[Counter Blast (\d+)\]\s*)?When this unit is placed on GC from (?:your )?hand, you may pay the cost\. If you do, call (\d+|one|two|three|four|five|six|seven|eight|nine|ten) cards from the top of your deck to GC at rest\.$/i);
    if(kind!=="AUTO"||!match||printedNumberValue(match[2])<1||printedNumberValue(match[2])>10||Number(match[1]||1)!==1)return null;
    return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-gc-counter-blast-call-top-to-guardian-v1",review:"Exact GC placement-from-hand trigger and optional Counter Blast 1; calls up to the printed number of top deck cards at rest, adds their shield to the current defense, and emits an exact placement event for each called card."},effects:[{op:"call-top-to-guardian",target:"controller",count:printedNumberValue(match[2]),destination:"guardian",position:"rest"}]};
  }
  function compileGuardianClanTopFiveDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;
    const text=normalizePrintedText(printedText),match=text.match(/^AUTO:?\s*\[Counter Blast (\d+)\]\s*When this unit is placed on GC from (?:your )?hand, if you have (?:a|an) [«<]([^»>]+)[»>] vanguard, you may pay the cost\. If you do, reveal five cards from the top of your deck(?:,|\.)\s*call all [«<]([^»>]+)[»>] (?:from among them )?to GC (?:at rest|as rest),? and put the rest into (?:(?:your|the) )?drop zone\.$/i);
    if(!match||Number(match[1])<1||match[2].trim().toLocaleLowerCase()!==match[3].trim().toLocaleLowerCase())return null;
    const clan=match[2].trim();
    return{id:abilityId,cardId,kind,printedText,optional:true,requiredLocation:["guardian"],trigger:{status:"recognized-trigger",eventType:"card.placed",subject:"source",circles:["guardian"],sourceLocation:"hand"},conditions:[{type:"controller-vanguard-has-clan",value:clan}],costs:[{type:"counter-blast",count:Number(match[1])}],conditionsReviewed:true,costsReviewed:true,choicesReviewed:true,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-gc-clan-top-five-to-guardian-rest-drop-v1",review:"Exact optional Counter-Blast AUTO on the exact source card placed from hand on GC. It checks the controller's Vanguard clan, reveals up to five cards, calls every Unit of that exact clan to Guardian at rest, and puts the remaining revealed cards into Drop; clan wording must match between condition and effect."},effects:[{op:"call-filtered-top-to-guardian-drop",target:"controller",count:5,destination:"guardian",position:"rest",filter:{clan},remainder:"drop"}]};
  }
  function compileGuardianNameFilteredTopFiveDefinition(cardId,abilityId,kind,printedText){
    const specs={
      "cfa-4791":{nameFragment:"Witch",officialCardNumber:"G-BT11/031EN"},
      "cfa-4903":{nameFragment:"Amon",officialCardNumber:"G-BT11/044EN"},
      "cfa-4910":{nameFragment:"Seal Dragon",officialCardNumber:"G-BT11/035EN"}
    };
    const id=String(cardId||""),spec=specs[id],text=normalizePrintedText(printedText).replace(/[“”]/g,'"').replace(/[’‘]/g,"'").replace(/\s+/g," ").trim();
    const expected=spec&&`AUTO: [Counter Blast 1-card with "${spec.nameFragment}" in its card name] When this unit is placed on GC from hand, you may pay the cost. If you do, call five cards from the top of your deck to GC.`;
    if(kind!=="AUTO"||!spec||abilityId!==`${id}:1`||text!==expected)return null;
    const officialReference=`https://en.cf-vanguard.com/cardlist/?cardno=${encodeURIComponent(spec.officialCardNumber)}`;
    return{id:abilityId,cardId:id,kind,printedText,optional:true,requiredLocation:["guardian"],trigger:{status:"recognized-trigger",eventType:"card.placed",subject:"source",circles:["guardian"],sourceLocation:"hand"},conditions:[],conditionsReviewed:true,costs:[{type:"counter-blast",count:1,filter:{cardNameContains:spec.nameFragment}}],costsReviewed:true,choicesReviewed:true,source:{dataset:"Bushiroad official card list",snapshotDate:"2026-11-06",officialCardNumber:spec.officialCardNumber,officialReference,officialTextVerified:true,patternId:"auto-gc-named-counter-blast-call-top-five-v1",review:"Exact optional Sentinel AUTO checked against this card's Bushiroad official card-list entry. The exact source instance must be placed on Guardian Circle from hand during the defending player's guard-placement window. Its controller may Counter-Blast one face-up damage card whose name contains the printed fragment, then call the top five deck cards to Guardian Circle at rest; no clan condition or deck-card filter is added."},effects:[{op:"call-top-to-guardian",target:"controller",count:5,destination:"guardian",position:"rest"}]};
  }
  function compileGuardianDropTriggerCallDefinition(cardId,abilityId,kind,printedText){
    const cardIds=new Set(["cfa-13854","cfa-13875","cfa-13894","cfa-13913","cfa-13997"]),text=normalizePrintedText(printedText);
    const exact="AUTO: When this unit is placed on GC from hand, COST [Counter Blast 1], choose a trigger unit from your drop other than over trigger, and call it to GC.";
    if(kind!=="AUTO"||!cardIds.has(String(cardId))||abilityId!==`${cardId}:0`||text!==exact)return null;
    return{id:abilityId,cardId,kind,printedText,requiredLocation:["guardian"],trigger:{status:"recognized-trigger",eventType:"card.placed",subject:"source",circles:["guardian"],sourceLocation:"hand"},optional:false,costs:[{type:"counter-blast",count:1}],costsReviewed:true,choicesReviewed:true,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",officialReference:"https://en.cf-vanguard.com/wordpress/wp-content/uploads/Cardfight-Vanguard-Comprehensive-Rules-4.52.pdf",patternId:"auto-gc-counter-blast-call-trigger-from-drop-v1",review:"Exact five-card AUTO family. The exact source must be placed from hand on GC during a battle and its controller pays Counter Blast 1, then chooses one of their Trigger units in Drop other than an Over Trigger. The called card enters GC rested, as required for Guardian Circle placement by Comprehensive Rules 4.52 §4.9.2.4.1."},effects:[{op:"call-drop-trigger-to-guardian",target:"controller",destination:"guardian",position:"rest",filter:{cardType:"unit",triggerUnit:true,excludeOverTrigger:true}}]};
  }
  function compileGuardianDropToSoulDefinition(cardId,abilityId,kind,printedText){
    const text=normalizePrintedText(printedText);
    if(kind!=="AUTO"||!/^AUTO:\s*When this unit is put into the drop zone from GC, put this card into your soul\.$/i.test(text))return null;
    return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-gc-drop-self-to-soul-v1",review:"Exact source instance moves from GC to Drop; the effect only moves that same card from its controller's Drop to Soul."},effects:[{op:"move-source-to-soul",target:"source",from:"drop"}]};
  }
  function compileOptionalGuardianRetireToSoulDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO"||!/^(?:AUTO:\s*)?When (?:this unit is )?retired from GC, you may put this card into (?:your )?soul\.$/i.test(normalizePrintedText(printedText)))return null;
    return{id:abilityId,cardId,kind,printedText,optional:true,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-gc-retire-optional-source-to-soul-v1",review:"Exact optional AUTO wording in six catalog records. It requires this exact unit to move from Guardian Circle to Drop by retirement; declining leaves it in Drop, while accepting moves only that instance to Soul."},effects:[{op:"move-source-to-soul",target:"source",from:"drop"}]};
  }
  function compileDamageCheckRevealDrawDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO"||!/^AUTO:\s*When this card is revealed during your damage check, draw a card\.$/i.test(String(printedText||"")))return null;
    return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-self-revealed-damage-check-draw-v1",review:"Exact real-card trigger/effect text. The revealed card is the event subject, so other cards and copies do not trigger from the same check."},effects:[{op:"draw",count:1}]};
  }
  function compileHandStrideCostTreatedGradeThreeDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="CONT")return null;
    const text=normalizePrintedText(printedText),match=/^CONT \[Hand\]: While (?:you are )?paying the cost for \[?Stride\]?, this card may be discarded as a grade 3\.$/i.test(text)||/^CONT \[Hand\]: When this card would be discarded, it may be discarded as a grade 3\.$/i.test(text);
    if(!match)return null;
    return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"cont-hand-stride-cost-treated-grade-three-v1",review:"Exact Hand CONT replacement variants; the card may count as grade 3 only when selected as a Stride cost, not for ordinary grade checks."},effects:[{op:"continuous-grade",target:"source",amount:3,duration:"stride-payment",condition:{op:"paying-stride-cost"},mode:"treat-as-grade-three"}]};
  }
  function compileHandStrideCostGradeBoostDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="CONT")return null;
    const match=String(printedText||"").match(/^CONT \[Hand\]: While (?:you are )?paying the cost for Stride, this card gets grade \+(\d+)\.$/i);
    if(!match)return null;
    return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"cont-hand-stride-cost-grade-boost-v1",review:"Exact Hand CONT ability applies only during the player's Stride cost payment; the modifier does not affect ordinary grade checks."},effects:[{op:"continuous-grade",target:"source",amount:Number(match[1]),duration:"stride-payment",condition:{op:"paying-stride-cost"}}]};
  }
  function compileHandStrideCostNamedVanguardGradeBoostDefinition(cardId,abilityId,kind,printedText){
    const id=String(cardId||""),specs={
      "cfa-3622":{abilityId:"cfa-3622:0",name:"Maiden of",amount:1,reference:"https://en.cf-vanguard.com/cardlist/?cardno=PR%2F0429EN",verified:true},
      "cfa-4405":{abilityId:"cfa-4405:0",name:"Alfred",amount:1,reference:"https://en.cf-vanguard.com/cardlist/?cardno=G-CHB01%2F027EN&expansion=91&s_param=Royal+Paladin&view=text",verified:true},
      "cfa-5067":{abilityId:"cfa-5067:1",name:"Eradicator",amount:2,reference:"https://en.cf-vanguard.com/cardlist/cardsearch/?expansion=101&sort=no&view=text",verification:"local-catalog-plus-secondary-source"}
    };
    const spec=specs[id],normalized=normalizePrintedText(printedText).replace(/[“”]/g,'"');
    const match=normalized.match(/^CONT \[Hand\]: While (?:you are )?paying the cost for Stride, if you have a vanguard with "([^"]+)" in its card name, this card gets grade \+(\d+)\.$/i);
    if(kind!=="CONT"||!match||spec&&(abilityId!==spec.abilityId||match[1]!==spec.name||Number(match[2])!==spec.amount))return null;
    const name=match[1],amount=Number(match[2]),verified=spec?.verified===true;
    return{id:abilityId,cardId:id,kind,printedText,requiredLocation:["hand"],conditionsReviewed:true,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",...(verified?{officialReference:spec.reference,officialTextVerified:true}:spec?{cardTextVerification:spec.verification,officialReference:spec.reference}:{cardTextVerification:"local-catalog-only"}),patternId:"cont-hand-stride-cost-named-vanguard-grade-boost-v1",review:verified?"Exact official Hand CONT text; the printed Vanguard-name fragment and grade increase apply only while this exact hand card is selected to pay a Stride cost.":spec?"Exact local catalog text is corroborated by a secondary listing; direct official card text remains unconfirmed.":"Generic Hand CONT grammar match. Preserve the exact printed Vanguard-name fragment and grade amount; source text still requires card-specific validation."},effects:[{op:"continuous-grade",target:"source",amount,duration:"stride-payment",condition:{op:"all",conditions:[{op:"paying-stride-cost"},{op:"controller-vanguard-card-name-contains",name}]}}]};
  }
  function compileRideDeckStrideDiscardDrawDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO"||!/^AUTO: When this card is discarded from hand while riding a grade 3 from the ride deck or paying the cost for Stride, draw a card\.$/i.test(normalizePrintedText(printedText)))return null;
    return{id:abilityId,cardId,kind,printedText,optional:false,conditions:[],conditionsReviewed:true,costsReviewed:true,choicesReviewed:true,costs:[],trigger:{status:"recognized-trigger",eventType:"card.discarded",subject:"source",sourceLocation:"hand",destinationLocation:"drop",discardReasons:["ride-deck-grade-three-cost","stride-cost"],turnRelation:"controller"},source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-ride-deck-or-stride-cost-discard-draw-v1",review:"Exact six-record AUTO wording. Requires this exact hand card to be discarded for one of the two printed costs by its controller; the trigger effect draws one card. Ride Deck cost event generation is not implemented by the current authoritative server and remains an explicit coverage gap."},effects:[{op:"draw",count:1}]};
  }
  function compileStrideCostDiscardDrawDefinition(cardId,abilityId,kind,printedText){
    const normalized=normalizePrintedText(printedText),astrolabe=String(cardId)==="cfa-10775"&&abilityId==="cfa-10775:1"&&normalized==="AUTO: When this card is discarded from hand for the cost of Stride, draw a card.";
    if(kind!=="AUTO"||!astrolabe&&!/^AUTO: When this card is discarded from hand while paying the cost for Stride, draw a card\.$/i.test(normalized))return null;
    const source=astrolabe?{dataset:"Bushiroad official card list",snapshotDate:"2025-05-09",officialCardNumber:"D-SS04/005EN",officialReference:"https://en.cf-vanguard.com/cardlist/?cardno=D-SS04%2F005EN&expansion=204",patternId:"auto-stride-cost-discard-draw-v1",review:"Exact Astrolabe Dragon AUTO wording. Only this card instance discarded from its controller's hand to pay Stride during that controller's Stride phase triggers; the mandatory effect draws one card."}:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-stride-cost-discard-draw-v1",review:"Exact Stride-cost AUTO. The exact source instance must move from its controller's hand to Drop because it was discarded while paying Stride; it resolves for that same controller and draws one card. Other discard causes, phases, copies, and players do not qualify."};
    return{id:abilityId,cardId,kind,printedText,optional:false,conditions:[],conditionsReviewed:true,costsReviewed:true,choicesReviewed:true,costs:[],trigger:{status:"recognized-trigger",eventType:"card.discarded",subject:"source",sourceLocation:"hand",destinationLocation:"drop",discardReason:"stride-cost",requiredPhase:"stride",turnRelation:"controller"},source,effects:[{op:"draw",count:1}]};
  }
  function compileGZoneUnflipFreeStrideDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="CONT"||!/^CONT \[G Zone\]: This card cannot be turned face up by abilities\. If this card is face up, you can Stride without paying the Stride cost\.$/i.test(normalizePrintedText(printedText)))return null;
    return{id:abilityId,cardId,kind,printedText,requiredLocation:["g-zone"],choicesReviewed:true,freeStrideWhenFaceUp:true,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"cont-gzone-unflip-free-stride-v1",review:"Exact CONT G Zone wording. Ability-originated face-up changes are prohibited and this exact face-up G-zone instance permits its controller to Stride without a cost."},continuousRestrictions:[{type:"g-zone-cannot-turn-face-up-by-abilities"}]};
  }
  function compileGuardianCircleOpponentGradeShieldDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="CONT")return null;
    const match=String(printedText||"").match(/^CONT \[GC\]: If your opponent[’']s vanguard is grade (\d+) or greater, this unit gets shield \+(\d+)\.$/i);
    if(!match)return null;
    const grade=Number(match[1]),amount=Number(match[2]);
    if(!Number.isInteger(grade)||grade<0||!positiveInteger(amount))return null;
    return{id:abilityId,cardId,kind,printedText,requiredLocation:["guardian"],source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"cont-gc-opponent-grade-shield-v1",review:"Exact GC continuous text; only the defending player's opponent Vanguard grade is checked while the exact card is on GC."},effects:[{op:"continuous-shield",target:"source",amount,duration:"continuous",condition:{op:"opponent-vanguard-grade-at-least",grade}}]};
  }
  function compileGuardianCircleHandSizeShieldDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;
    const match=normalizePrintedText(printedText).match(/^AUTO:\s*When this unit is placed on GC, if the number of cards in your hand is (\d+|one|two|three|four|five|six|seven|eight|nine|ten) or more, this unit gets shield \+(\d+) until (?:the )?end of that battle\.$/i);
    if(!match)return null;
    const minimumHandSize=printedNumberValue(match[1]),amount=Number(match[2]);
    if(!Number.isInteger(minimumHandSize)||minimumHandSize<0||!positiveInteger(amount))return null;
    return{id:abilityId,cardId,kind,printedText,requiredLocation:["guardian"],conditions:[{type:"controller-hand-size-at-least",count:minimumHandSize}],conditionsReviewed:true,costs:[],costsReviewed:true,choicesReviewed:true,optional:false,trigger:{status:"recognized-trigger",eventType:"card.placed",subject:"source",circles:["guardian"]},source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-gc-hand-size-shield-battle-v1",review:"Exact Guardian Circle placement AUTO. It checks the controller's hand after the source has entered Guardian Circle, then gives only that exact guardian the printed shield through the current battle. The trigger does not require an intercept; exact source placement, current controller, legal guard circle, battle ID, and the hand-size threshold are revalidated by the event and effect handlers."},effects:[{op:"modify-shield-source",target:"source",amount,duration:"battle"}]};
  }
  function compileRcProtectMarkerResistDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="CONT"||!/^CONT\s*\[RC\]:\s*If the circle this unit is on has a Protect marker, this unit cannot be chosen by your opponent[’']s card effects?\.$/i.test(normalizePrintedText(printedText)))return null;
    return{id:abilityId,cardId,kind,printedText,requiredLocation:["rear-guard"],source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"cont-rc-protect-marker-grants-resist-v1",review:"Exact Rear-Guard CONT. Only while this exact unit is on a circle with its controller's Protect marker, it gains Resist against opponent card-effect choices. Non-targeting effects and the controller's own choices are unaffected."},continuousEffects:[{type:"grant-keyword",target:"source",keyword:"resist",duration:"continuous",condition:{op:"source-circle-has-protect-marker"}}]};
  }
  function compileGuardianCircleLowerGradeShieldAutoDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;
    const match=normalizePrintedText(printedText).match(/^AUTO:\s*When this unit is put on GC, if your vanguard[’']s grade is less than your opponent[’']s vanguard[’']s grade, this unit gets shield \+(\d+) until end of that battle\.$/i);
    if(!match)return null;
    return{id:abilityId,cardId,kind,printedText,requiredLocation:["guardian"],source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-gc-controller-vanguard-lower-grade-shield-v1",review:"Exact GC placement AUTO in six catalog records. The source instance must enter Guardian Circle; eligibility compares the controller and opponent Vanguard grades and the shield applies only to the current battle."},trigger:{status:"recognized-trigger",eventType:"card.placed",subject:"source",circles:["guardian"]},conditions:[{type:"controller-vanguard-grade-lower-than-opponent"}],effects:[{op:"modify-shield-source",target:"source",amount:Number(match[1]),duration:"battle"}]};
  }
  function compileGuardianQualifyingCriticalShieldDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;
    const text=normalizePrintedText(printedText).replace(/[’‘]/g,"'");
    if(!/^AUTO:\s*When this unit is put on GC, if the attacking unit's critical is 2 or greater, and its critical is increased by an ability other than trigger effect or its original critical is 2 or greater, this unit gets shield \+15000 until end of that battle\.$/i.test(text))return null;
    return{id:abilityId,cardId,kind,printedText,requiredLocation:["guardian"],conditionsReviewed:true,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-gc-qualifying-critical-shield-battle-v1",review:"Exact Guardian Circle AUTO template. The current attacker must have critical at least two and that value must come from a non-trigger ability modifier or original critical of two or more."},trigger:{status:"recognized-trigger",eventType:"card.placed",subject:"source",circles:["guardian"]},effects:[{op:"modify-shield-source",target:"source",amount:15000,duration:"battle"}]};
  }
  function compileContinuousGcGenerationBreakShieldDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="CONT")return null;
    const match=normalizePrintedText(printedText).match(/^CONT \[GC\] Generation Break (\d+): This unit gets shield \+(\d+)\.$/i);
    if(!match)return null;
    const generationBreak=Number(match[1]),amount=Number(match[2]);if(!positiveInteger(generationBreak)||!positiveInteger(amount))return null;
    return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"cont-gc-generation-break-shield-v1",review:"Exact Guardian Circle Generation Break shield template in four catalog records. The printed GB threshold is checked against the controller's current face-up G units, and the modifier applies only while the exact card is a guardian."},effects:[{op:"continuous-shield",target:"source",amount,duration:"continuous",condition:{op:"generation-break",count:generationBreak}}]};
  }
  function compileOpponentCheckTriggerPowerShieldDefinition(cardId,abilityId,kind,printedText){if(kind!=="CONT")return null;const text=normalizePrintedText(printedText);if(!/^CONT \[RC\/GC\]: If your opponent[’']s drive check or damage check revealed a trigger unit this turn, this unit gets power \+10000 \/ shield \+10000\.$/i.test(text))return null;const condition={op:"opponent-trigger-revealed-this-turn"};return{id:abilityId,cardId,kind,printedText,requiredLocation:["rear-guard","guardian"],source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"cont-rc-gc-opponent-check-trigger-power-shield-v1",review:"Exact dual-circle CONT wording in seven catalog ability blocks. A structured drive- or damage-check event marks only the checking player's opponent for the active turn; power applies only on RC, shield only on GC, and the fact expires at turn transition."},effects:[{op:"continuous-power",target:"source",amount:10000,duration:"continuous",location:"rear-guard",condition},{op:"continuous-shield",target:"source",amount:10000,duration:"continuous",location:"guardian",condition}]};}
  function compileContinuousOpponentGradeOrDamagePowerShieldDefinition(cardId,abilityId,kind,printedText){if(kind!=="CONT")return null;const text=normalizePrintedText(printedText),match=text.match(/^CONT \[RC\/GC\]: If your vanguard[’']s grade is less than your opponent[’']s vanguard[’']s grade, or your damage zone has four or more cards, this unit gets power \+(\d+) \/ shield \+(\d+)\. \(Active on opponent[’']s turn too\)$/i);if(!match)return null;const condition={op:"any",conditions:[{op:"controller-vanguard-grade-less-than-opponent"},{op:"controller-damage-at-least",count:4}]};return{id:abilityId,cardId,kind,printedText,requiredLocation:["rear-guard","guardian"],source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"cont-rc-gc-vanguard-grade-or-damage-power-shield-v1",review:"Exact OR-condition dual-circle CONT template in six catalog abilities. A reusable condition tree checks controller-versus-opponent Vanguard grade or damage count independently; power and shield effects are separately scoped to RC and GC."},effects:[{op:"continuous-power",target:"source",amount:Number(match[1]),duration:"continuous",location:"rear-guard",condition},{op:"continuous-shield",target:"source",amount:Number(match[2]),duration:"continuous",location:"guardian",condition}]};}
  function compileContinuousOpponentGradePowerDefinition(cardId,abilityId,kind,printedText){
    const match=normalizePrintedText(printedText).match(/^CONT \[RC\]: During your turn, if your opponent[’']s vanguard is grade (\d+) or greater, this unit gets power \+(\d+)\.$/i);
    if(kind!=="CONT"||!match)return null;
    return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"cont-rc-opponent-vanguard-grade-power-v1",review:"Exact RC CONT requirement; opponent Vanguard grade threshold and controller-turn restriction are checked independently."},effects:[{op:"continuous-power",target:"source",amount:Number(match[2]),duration:"continuous",condition:{op:"opponent-vanguard-grade-at-least",grade:Number(match[1]),controllerTurn:true}}]};
  }
  function compileContinuousControllerGradePowerDefinition(cardId,abilityId,kind,printedText){
    const match=normalizePrintedText(printedText).match(/^CONT \[RC\]: If your vanguard is grade (\d+) or greater, this unit gets power \+(\d+)\.$/i);
    if(kind!=="CONT"||!match)return null;
    return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"cont-rc-controller-vanguard-grade-power-v1",review:"Exact RC CONT requirement; uses controller Vanguard grade continuously on either player's turn, without an added turn restriction."},effects:[{op:"continuous-power",target:"source",amount:Number(match[2]),duration:"continuous",condition:{op:"controller-vanguard-grade-at-least",grade:Number(match[1])}}]};
  }
  function compileContinuousOwnTurnNamedGradeVanguardPowerDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="CONT")return null;
    const match=normalizePrintedText(printedText).match(/^CONT \[RC\]: During your turn, if you have a (?:grade (\d+) or greater )?vanguard with ["“]([^"”]+)["”] in its card name, this unit gets power \+(\d+)\.$/i);
    if(!match)return null;
    const conditions=[{op:"controller-turn"}];if(match[1])conditions.push({op:"controller-vanguard-grade-at-least",grade:Number(match[1])});conditions.push({op:"controller-vanguard-card-name-contains",name:match[2]});const condition={op:"all",conditions};
    return{id:abilityId,cardId,kind,printedText,requiredLocation:["rear-guard"],source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"cont-rc-own-turn-named-grade-vanguard-power-v1",review:"Exact RC CONT template. Requires the controller's turn and printed Vanguard name substring, plus the printed grade threshold where stated; the source receives only the printed continuous power."},effects:[{op:"continuous-power",target:"source",amount:Number(match[3]),duration:"continuous",condition}]};
  }
  function compileContinuousOwnTurnNamedVanguardPowerBothCirclesDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="CONT")return null;
    const match=normalizePrintedText(printedText).match(/^CONT \[VC\/RC\]: During your turn, if you have a vanguard with ["“]([^"”]+)["”] in its card name, this unit gets power \+(\d+)\.$/i);
    if(!match)return null;
    const name=match[1].trim(),amount=Number(match[2]);
    if(!name||!positiveInteger(amount))return null;
    return{id:abilityId,cardId,kind,printedText,requiredLocation:["vanguard","rear-guard"],conditionsReviewed:true,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",officialCardNumber:"V-BT10/062EN",officialReference:"https://en.cf-vanguard.com/cardlist/?cardno=V-BT10%2F062EN",officialTextVerified:false,rulesReference:"https://en.cf-vanguard.com/wordpress/wp-content/uploads/Cardfight-Vanguard-Comprehensive-Rules-4.52.pdf",patternId:"cont-vc-rc-own-turn-named-vanguard-power-v1",review:"Exact VC/RC CONT wording in the local catalog. Its controller-turn restriction and Vanguard-name substring are evaluated continuously; the source receives only the printed power while it remains on VC or RC. The official card-list entry was not retrievable during this pass, so this is ability-level implementation evidence and not card-text or whole-card verification."},effects:[{op:"continuous-power",target:"source",amount,duration:"continuous",condition:{op:"all",conditions:[{op:"controller-turn"},{op:"controller-vanguard-card-name-contains",name}]}}]};
  }
  function compileContinuousNamedVanguardPowerDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="CONT")return null;
    const match=normalizePrintedText(printedText).match(/^CONT \[RC\]: If you have a vanguard with ["“]([^"”]+)["”] in its card name, this unit gets power \+(\d+)\.$/i);
    if(!match)return null;
    return{id:abilityId,cardId,kind,printedText,requiredLocation:["rear-guard"],conditionsReviewed:true,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",officialReference:"https://en.cf-vanguard.com/wordpress/wp-content/uploads/Cardfight-Vanguard-Comprehensive-Rules-4.52.pdf",patternId:"cont-rc-named-vanguard-power-v1",review:"Exact RC CONT template. The modifier applies on either player's turn only while the source remains on RC and its controller's Vanguard name contains the exact printed phrase; no grade or turn restriction is added."},effects:[{op:"continuous-power",target:"source",amount:Number(match[2]),duration:"continuous",condition:{op:"controller-vanguard-card-name-contains",name:match[1]}}]};
  }
  function compileContinuousNamedGradeThreeVanguardPowerDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="CONT")return null;
    const text=normalizePrintedText(printedText).replace(/[’‘]/g,"'");
    const match=text.match(/^CONT \[RC\]: If you have a grade (\d+) or greater vanguard with ["“]([^"”]+)["”] in its card name, this unit gets power \+(\d+)\. \(Active on opponent's turn too\)$/i);
    if(!match||!match[2].trim())return null;
    const grade=Number(match[1]),amount=Number(match[3]);
    if(!Number.isInteger(grade)||grade<0||!positiveInteger(amount))return null;
    const condition={op:"all",conditions:[{op:"controller-vanguard-grade-at-least",grade},{op:"controller-vanguard-card-name-contains",name:match[2].trim()}]};
    return{id:abilityId,cardId,kind,printedText,requiredLocation:["rear-guard"],conditionsReviewed:true,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",officialReference:"https://en.cf-vanguard.com/wordpress/wp-content/uploads/Cardfight-Vanguard-Comprehensive-Rules-4.52.pdf",patternId:"cont-rc-named-grade-vanguard-power-both-turns-v1",review:"Exact RC CONT condition tree. Both the printed minimum Vanguard grade and quoted name substring must hold continuously; the explicit opponent-turn reminder means no controller-turn restriction is added."},effects:[{op:"continuous-power",target:"source",amount,duration:"continuous",condition}]};
  }
  function compileContinuousBoostedNamedVanguardPowerDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="CONT")return null;
    const match=normalizePrintedText(printedText).match(/^CONT \[RC\]: During the battle this unit boosted, if you have a grade (\d+) or greater vanguard with ["“]([^"”]+)["”] in its card name, this unit gets power \+(\d+)\.$/i);
    if(!match)return null;
    const condition={op:"all",conditions:[{op:"source-boosted-this-battle"},{op:"controller-vanguard-grade-at-least",grade:Number(match[1])},{op:"controller-vanguard-card-name-contains",name:match[2]}]};
    return{id:abilityId,cardId,kind,printedText,requiredLocation:["rear-guard"],source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"cont-rc-boosted-named-grade-vanguard-power-battle-v1",review:"Exact RC CONT text. The power applies only to this exact booster during the battle in which it boosted; controller Vanguard name substring and minimum grade are both checked from current match state."},effects:[{op:"continuous-power",target:"source",amount:Number(match[3]),duration:"continuous",condition}]};
  }
  function compileContinuousBoostedSourcePowerDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="CONT")return null;
    const match=normalizePrintedText(printedText).match(/^CONT \[RC\]: During the battle it boosted, this unit gets power \+(\d+)\.$/i);
    if(!match)return null;
    return{id:abilityId,cardId,kind,printedText,requiredLocation:["rear-guard"],conditionsReviewed:true,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",officialReference:"https://en.cf-vanguard.com/wordpress/wp-content/uploads/Cardfight-Vanguard-Comprehensive-Rules-4.52.pdf",patternId:"cont-rc-boosted-source-power-battle-v1",review:"Exact RC CONT template. This exact Rear-Guard gains the printed power only when it is the booster in the current battle; its power bonus contributes to the boosted unit's attack."},effects:[{op:"continuous-power",target:"source",amount:Number(match[1]),duration:"continuous",condition:{op:"source-boosted-this-battle"}}]};
  }
  function compileContinuousNamedVanguardGuardianShieldDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="CONT")return null;
    const match=normalizePrintedText(printedText).match(/^CONT \[GC\]: If you have a vanguard with ["“]([^"”]+)["”] in its card name, this unit gets shield \+(\d+)\.$/i);
    if(!match)return null;
    return{id:abilityId,cardId,kind,printedText,requiredLocation:["guardian"],source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",officialReference:"https://en.cf-vanguard.com/wordpress/wp-content/uploads/Cardfight-Vanguard-Comprehensive-Rules-4.52.pdf",patternId:"cont-gc-named-vanguard-shield-v1",review:"Exact Guardian Circle CONT template. The shield modifier applies only while this exact card is on GC and the defending player's Vanguard name contains the printed phrase; it has no extra grade or turn restriction."},effects:[{op:"continuous-shield",target:"source",amount:Number(match[2]),duration:"continuous",condition:{op:"controller-vanguard-card-name-contains",name:match[1]}}]};
  }
  function compileContinuousNamedGradeVanguardPowerShieldDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="CONT")return null;
    const match=normalizePrintedText(printedText).match(/^CONT \[RC\/GC\]: If you have a grade (\d+) or greater vanguard with ["“]([^"”]+)["”] in its card name, this unit gets power \+(\d+) \/ shield \+\s*(\d+)\. \(Active on opponent[’']s turn too\)$/i);
    if(!match)return null;
    const grade=Number(match[1]),power=Number(match[3]),shield=Number(match[4]);if(!Number.isInteger(grade)||grade<0||!positiveInteger(power)||!positiveInteger(shield))return null;
    const condition={op:"all",conditions:[{op:"controller-vanguard-grade-at-least",grade},{op:"controller-vanguard-card-name-contains",name:match[2]}]};
    return{id:abilityId,cardId,kind,printedText,requiredLocation:["rear-guard","guardian"],source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"cont-rc-gc-named-grade-vanguard-power-shield-v1",review:"Exact dual-circle CONT family. Preserves the printed grade threshold, Vanguard name substring, distinct RC power and GC shield values, and opponent-turn activity."},effects:[{op:"continuous-power",target:"source",amount:power,duration:"continuous",location:"rear-guard",condition},{op:"continuous-shield",target:"source",amount:shield,duration:"continuous",location:"guardian",condition}]};
  }
  function compileContinuousOpponentGZonePowerShieldDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="CONT")return null;
    const text=normalizePrintedText(printedText).replace(/[’‘]/g,String.fromCharCode(39));
    const match=text.match(/^CONT \[RC\/GC\]: If your opponent's G zone has a card, this unit gets power \+(\d+) \/ shield \+(\d+)\. If your opponent's G zone has a face up card, this unit gets power \+(\d+) \/ shield \+(\d+) instead of power \+\d+ \/ shield \+\d+\. \(Active on opponent's turn too\)$/i);
    if(!match)return null;
    const [basePower,baseShield,faceUpPower,faceUpShield]=match.slice(1,5).map(Number);
    if(![basePower,baseShield,faceUpPower,faceUpShield].every(positiveInteger))return null;
    const shared={op:"opponent-g-zone-has-card-and-no-face-up-card"},faceUp={op:"opponent-g-zone-has-face-up-card"};
    return{id:abilityId,cardId,kind,printedText,requiredLocation:["rear-guard","guardian"],conditionsReviewed:true,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",officialReference:"https://en.cf-vanguard.com/wordpress/wp-content/uploads/Cardfight-Vanguard-Comprehensive-Rules-4.52.pdf",patternId:"cont-rc-gc-opponent-g-zone-power-shield-v1",review:"Exact dual-circle CONT template. On RC, power is +5000-equivalent when the opponent G zone is nonempty, upgraded to the printed face-up amount instead when any face-up card exists; on GC the same mutually exclusive state check grants shield. The text explicitly applies during both turns."},effects:[{op:"continuous-power",target:"source",amount:basePower,duration:"continuous",location:"rear-guard",condition:shared},{op:"continuous-power",target:"source",amount:faceUpPower,duration:"continuous",location:"rear-guard",condition:faceUp},{op:"continuous-shield",target:"source",amount:baseShield,duration:"continuous",location:"guardian",condition:shared},{op:"continuous-shield",target:"source",amount:faceUpShield,duration:"continuous",location:"guardian",condition:faceUp}]};
  }
  function compileAutoVanguardClanPlacementHandToSoulDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;
    const text=normalizePrintedText(printedText);
    const match=text.match(/^AUTO:\s*When this unit is placed on VC or RC, if you have an? [«<]([^»>]+)[»>] vanguard, choose up to one [«<]([^»>]+)[»>] from your hand, and put it into your soul\.$/i);
    if(!match)return null;
    const vanguardClan=match[1].trim(),handClan=match[2].trim();
    if(!vanguardClan||!handClan||vanguardClan.toLocaleLowerCase()!==handClan.toLocaleLowerCase())return null;
    return{id:abilityId,cardId,kind,printedText,requiredLocation:["vanguard","rear-guard"],conditions:[{type:"controller-vanguard-has-clan",value:vanguardClan}],conditionsReviewed:true,choicesReviewed:true,optional:false,trigger:{status:"recognized-trigger",eventType:"card.placed",subject:"source",circles:["vanguard","rear-guard"]},source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",officialReference:"https://en.cf-vanguard.com/wordpress/wp-content/uploads/Cardfight-Vanguard-Comprehensive-Rules-4.52.pdf",patternId:"auto-vc-rc-clan-vanguard-placement-hand-to-soul-v1",review:"Exact six-record placement AUTO. The exact source instance must be placed on VC or RC, the controller's Vanguard must have the printed clan, and the controller may choose zero or one matching-clan card from their own hand to move into Soul. The selected instance and hand zone are revalidated at resolution."},effects:[{op:"move-filtered-hand-card-to-soul",target:"controller",maximum:1,filter:{clan:handClan}}]};
  }
  function officialCardTextEvidence(cardId){
    const evidence={
      "cfa-260":{cardNumber:"BT04/004EN",url:"https://en.cf-vanguard.com/cardlist/?cardno=BT04%2F004EN&expansion=15&view=image"}
    }[String(cardId||"")];
    return evidence?{officialCardNumber:evidence.cardNumber,officialReference:evidence.url,officialTextVerified:true}:null;
  }
  function compileContinuousNamedSoulPowerDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="CONT")return null;
    const text=normalizePrintedText(printedText);
    const match=text.match(/^CONT \[(VC|RC|VC\/RC)\]: (?:During your turn, )?If you have (?:(a card named) )?["“]([^"”]+)["”] in your soul, this unit gets power \+(\d+)\.$/i);
    if(!match)return null;
    if(!match[2]&&match[1].toUpperCase()!=="VC")return null;
    const official=officialCardTextEvidence(cardId);
    return{id:abilityId,cardId,kind,printedText,requiredLocation:parseAbilityLocation(`[${match[1]}]`),source:{dataset:official?"Bushiroad official card list":"Cardfight Area snapshot",snapshotDate:official?"2026-11-07":"2025-05-09",...(official||{}),patternId:"cont-named-soul-card-power-v1",review:"Exact CONT wording: checks the controller's Soul for the exact printed card name, any printed own-turn restriction, and only the printed Vanguard or Rear-guard circle."},effects:[{op:"continuous-power",target:"source",amount:Number(match[4]),duration:"continuous",condition:{op:"soul-has-card-name",name:match[3],controllerTurn:/During your turn/i.test(text)}}]};
  }
  function compileGreatDaiyushaLimitBreakDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="CONT"||String(cardId)!=="cfa-264")return null;
    const text=normalizePrintedText(printedText);
    if(!/^CONT \[VC\] Limit Break 4 \(This ability is active if you have four or more damage\): During your turn, if the number of cards named "Dimensional Robo" in your soul is three or more, this unit gets power \+2000 \/ critical \+1\.$/i.test(text))return null;
    const condition={op:"all",conditions:[{op:"controller-turn"},{op:"controller-damage-at-least",count:4},{op:"soul-card-name-contains-count-at-least",name:"Dimensional Robo",count:3}]};
    return{id:abilityId,cardId,kind,printedText,requiredLocation:["vanguard"],source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",cardNumber:"cfa-264",patternId:"cont-great-daiyusha-limit-break-critical-v1",review:"Exact Great Daiyusha Limit Break 4 ability. Applies only on VC during its controller's turn with four damage and at least three matching Dimensional Robo cards in Soul; power and critical are evaluated together."},effects:[{op:"continuous-power",target:"source",amount:2000,duration:"continuous",condition},{op:"continuous-critical",target:"source",amount:1,duration:"continuous",condition}]};
  }
  function compileContinuousSoulCountPowerDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="CONT")return null;
    const match=normalizePrintedText(printedText).match(/^CONT \[(VC|RC|VC\/RC)\]: (?:During your turn, )?this unit gets power \+(\d+) for each card (?:in your soul(?: with ["“]([^"”]+)["”] in its card name)?|named ["“]([^"”]+)["”] in your soul)\.$/i);
    if(!match)return null;
    const condition=/During your turn/i.test(normalizePrintedText(printedText))?{op:"controller-turn"}:{op:"always"};
    const exactName=match[4],nameFragment=match[3],patternId=exactName?"cont-soul-card-count-exact-name-power-v1":"cont-soul-card-count-power-v1";
    return{id:abilityId,cardId,kind,printedText,requiredLocation:parseAbilityLocation(`[${match[1]}]`),source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId,review:exactName?"Exact CONT wording says 'each card named [name] in your soul'. Count each matching Soul card instance by full, case-insensitive card-name equality; similarly named cards do not count. Preserve the printed circle and own-turn restriction.":"Exact CONT power-per-Soul-card template. The shared effect counts current controller Soul cards, optionally by the printed card-name substring, and preserves the printed circle and turn condition."},effects:[{op:"continuous-power-per-soul-card",target:"source",amount:Number(match[2]),duration:"continuous",...(exactName?{cardName:exactName}:nameFragment?{cardNameContains:nameFragment}:{}),condition}]};
  }
  function compileContinuousClanSoulThresholdPowerDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="CONT")return null;
    const match=normalizePrintedText(printedText).match(/^CONT \[(VC\/RC|VC|RC)\]: (During your turn, )?(?:if the number of [«<]([^»>]+)[»>] in your soul is (one|two|three|four|five|six|seven|eight|nine|ten|\d+) or more|if you have (one|two|three|four|five|six|seven|eight|nine|ten|\d+) or more [«<]([^»>]+)[»>] in your soul), this unit gets power \+(\d+)\.$/i);
    if(!match)return null;
    const ownTurn=Boolean(match[2]),clan=String(match[3]||match[6]||"").trim(),count=printedNumberValue(match[4]||match[5]),amount=Number(match[7]);
    if(!clan||!positiveInteger(count)||!positiveInteger(amount))return null;
    const requiredLocation=match[1].toUpperCase()==="VC/RC"?["vanguard","rear-guard"]:[match[1].toUpperCase()==="VC"?"vanguard":"rear-guard"];
    const condition=ownTurn?{op:"all",conditions:[{op:"controller-turn"},{op:"soul-clan-count-at-least",clan,count}]}:{op:"soul-clan-count-at-least",clan,count};
    const patternId=ownTurn?"cont-vc-rc-turn-clan-soul-threshold-power-v1":"cont-vc-rc-clan-soul-threshold-power-v1";
    return{id:abilityId,cardId,kind,printedText,requiredLocation,conditionsReviewed:true,costsReviewed:true,choicesReviewed:true,source:{dataset:"Cardfight Area snapshot; Bushiroad official Card List and Q&A rules cross-check",snapshotDate:"2025-05-09",patternId,officialReference:!ownTurn&&String(cardId)==="cfa-487"?"https://en.cf-vanguard.com/cardlist/?cardno=BT05%2FS07EN":!ownTurn&&String(cardId)==="cfa-822"?"https://en.cf-vanguard.com/cardlist/?cardno=BT05%2F008EN":!ownTurn&&String(cardId)==="cfa-489"?"https://en.cf-vanguard.com/cardlist/cardsearch/?expansion=0&s_param=Dark+Irregulars&sort=no&view=text":undefined,review:ownTurn?"Exact own-turn CONT clan Soul threshold family. Count distinct Soul instances with authoritative printed Clan metadata and apply power only at the printed circle(s), during the controller's turn.":"Exact CONT wording for Beelzebub, Death Anchor, and Mistress Hurricane. This text has no own-turn restriction: count distinct Soul instances controlled by this source's controller whose printed clan matches the stated clan, and apply +1000 only while the exact source is on VC."},effects:[{op:"continuous-power",target:"source",amount,duration:"continuous",condition}]};
  }
  function compileContinuousRearGuardDropThresholdPowerDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="CONT")return null;
    const match=normalizePrintedText(printedText).match(/^CONT \[RC\]: During your turn, if your drop has (one|two|three|four|five|six|seven|eight|nine|ten|\d+) or more cards, this unit gets power \+(\d+)\.$/i);
    if(!match)return null;
    const count=printedNumberValue(match[1]),amount=Number(match[2]);
    if(!positiveInteger(count)||!positiveInteger(amount))return null;
    return{id:abilityId,cardId,kind,printedText,requiredLocation:["rear-guard"],conditionsReviewed:true,costsReviewed:true,choicesReviewed:true,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"cont-rc-own-turn-drop-count-power-v1",review:"Exact RC CONT drop-count template. During the source controller's turn, check only that controller's current Drop count; the source receives the printed power only while it remains on a Rear-Guard Circle."},effects:[{op:"continuous-power",target:"source",amount,duration:"continuous",condition:{op:"all",conditions:[{op:"controller-turn"},{op:"controller-drop-count-at-least",count}]}}]};
  }
  function compileContinuousDragontreeMarkerPowerDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="CONT")return null;
    const match=normalizePrintedText(printedText).match(/^CONT \[RC\]: During your turn, this unit gets power \+(\d+) for each Dragontree marker on your RC\.$/i);
    if(!match)return null;
    return{id:abilityId,cardId,kind,printedText,requiredLocation:["rear-guard"],source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"cont-rc-during-turn-power-per-dragontree-marker-v1",review:"Exact Rear-Guard CONT template confirmed across five catalog records. During its controller's turn, this source gets the printed power for each Dragontree marker on that controller's Rear-Guard Circles; markers on Vanguard Circles are excluded."},effects:[{op:"continuous-power-per-dragontree-marker",target:"source",amount:Number(match[1]),duration:"continuous",condition:{op:"controller-turn"}}]};
  }
  function compileContinuousPowerPerControllerRearGuardDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="CONT")return null;
    const match=normalizePrintedText(printedText).match(/^CONT \[(VC|RC)\]: During your turn, this unit gets power \+(\d+) for each of your rear-guards\.$/i);
    if(!match)return null;
    return{id:abilityId,cardId,kind,printedText,requiredLocation:[match[1]==="VC"?"vanguard":"rear-guard"],source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"cont-vc-rc-during-turn-power-per-rearguard-v1",review:"Exact own-turn power-per-Rear-Guard CONT template. Count distinct Rear-Guard card instances controlled by this ability's controller, including the source when it is itself on RC; preserve the printed source circle."},effects:[{op:"continuous-power-per-controller-rearguard",target:"source",amount:Number(match[2]),duration:"continuous",condition:{op:"controller-turn"}}]};
  }
  function compileContinuousOwnAttackPowerDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="CONT")return null;
    const match=normalizePrintedText(printedText).match(/^CONT \[VC\/RC\]: During the battle this unit attacked, this unit gets power \+(\d+)\.$/i);
    if(!match)return null;
    return{id:abilityId,cardId,kind,printedText,requiredLocation:["vanguard","rear-guard"],source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"cont-vc-rc-own-attack-battle-power-v1",review:"Exact CONT battle power template. This exact source instance gains its printed power only while it is the attacking unit in the current battle; attacks by another unit do not satisfy it."},effects:[{op:"continuous-power",target:"source",amount:Number(match[1]),duration:"continuous",condition:{op:"source-attacked-this-battle"}}]};
  }
  function compileContinuousNamedFaceUpDamagePowerDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="CONT")return null;
    const match=normalizePrintedText(printedText).match(/^CONT \[VC\/RC\]: During your turn, this unit gets power \+(\d+) for each card named ["“]([^"”]+)["”] face up in your damage zone\.$/i);
    if(!match)return null;
    return{id:abilityId,cardId,kind,printedText,requiredLocation:["vanguard","rear-guard"],source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"cont-vc-rc-own-turn-named-face-up-damage-power-v1",review:"Exact own-turn CONT power template. Counts distinct face-up cards with the exact printed name in this controller's Damage Zone; preserves source VC/RC scope and excludes face-down cards and the opponent's Damage Zone."},effects:[{op:"continuous-power-per-named-face-up-damage-card",target:"source",amount:Number(match[1]),cardName:match[2].trim(),duration:"continuous",condition:{op:"controller-turn"}}]};
  }
  function compileContinuousMissingOtherNamePowerDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="CONT")return null;
    const match=normalizePrintedText(printedText).match(/^CONT \[(VC|RC|VC\/RC)\]: If you do not have another card with ["“]([^"”]+)["”] in its card name on your VC or RC, this unit gets power -(\d+)\.$/i);
    if(!match)return null;
    return{id:abilityId,cardId,kind,printedText,requiredLocation:parseAbilityLocation(printedText),source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"cont-no-other-field-card-name-power-v1",review:"Exact CONT wording; evaluates the controller's Vanguard and Rear-Guard instances and excludes this source by stable instance ID."},effects:[{op:"continuous-power-adjustment",target:"source",amount:-Number(match[3]),duration:"continuous",condition:{op:"controller-field-lacks-other-card-name",name:match[2]}}]};
  }
  function compileContinuousNonClanFieldPowerPenaltyDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="CONT")return null;
    const match=normalizePrintedText(printedText).match(/^CONT \[VC\/RC\]: If you have a non-[<«]([^>»]+)[>»] vanguard or rear-guard, this unit gets power -(\d+)\.$/i);
    if(!match)return null;
    const amount=Number(match[2]);if(!positiveInteger(amount))return null;
    return{id:abilityId,cardId,kind,printedText,requiredLocation:["vanguard","rear-guard"],source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"cont-vc-rc-non-clan-field-power-penalty-v1",review:"Exact VC/RC CONT wording across 11 catalog records. Checks the controller's Vanguard and Rear-Guards only; a field card qualifies only when its structured single-clan identity is known and differs from the printed clan. Unavailable or ambiguous clan data fails closed."},effects:[{op:"continuous-power-adjustment",target:"source",amount:-amount,duration:"continuous",condition:{op:"controller-field-has-non-clan",clan:match[1]}}]};
  }
  function compileVanguardSoulNameThresholdCriticalDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="CONT")return null;
    const match=normalizePrintedText(printedText).match(/^CONT \[VC\]: During your turn, if the number of cards in your soul with ["“]([^"”]+)["”] in its card name is (\d+) or more, this unit gets critical \+(\d+)\.$/i);
    if(!match)return null;
    return{id:abilityId,cardId,kind,printedText,requiredLocation:["vanguard"],source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"cont-vanguard-soul-name-threshold-critical-v1",review:"Exact VC CONT template: checks controller turn and counts Soul cards whose card names contain the printed phrase, then applies the printed critical amount."},effects:[{op:"continuous-critical",target:"source",amount:Number(match[3]),duration:"continuous",condition:{op:"all",conditions:[{op:"controller-turn"},{op:"soul-card-name-contains-count-at-least",name:match[1],count:Number(match[2])}]}}]};
  }
  function compileContinuousAttackedVanguardPowerDefinition(cardId,abilityId,kind,printedText){
    const match=normalizePrintedText(printedText).match(/^CONT \[RC\]: During the battle it attacked a vanguard, this unit gets power \+(\d+)\.$/i);
    if(kind!=="CONT"||!match)return null;
    return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"cont-rc-attacks-vanguard-battle-power-v1",review:"Exact RC CONT text in five records. The condition is battle-scoped and applies only while this exact source is attacking a Vanguard; the target circle is passed before attack power is locked."},effects:[{op:"continuous-power",target:"source",amount:Number(match[1]),duration:"continuous",condition:{op:"attacking-vanguard"}}]};
  }
  function compileContinuousNormalOrderPowerDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="CONT"||!/^CONT \[RC\]: If you played a normal order this turn, this unit gets power \+5000\.$/i.test(normalizePrintedText(printedText)))return null;
    return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"cont-rc-normal-order-power-v1",review:"Exact RC CONT template. It grants 5000 while the controller's normal-order-played counter is nonzero; order count resets at the controller's turn end."},effects:[{op:"continuous-power",target:"source",amount:5000,duration:"continuous",condition:{op:"normal-order-played-this-turn"}}]};
  }
  function compileContinuousOrderPlayedPowerDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="CONT")return null;
    const match=normalizePrintedText(printedText).match(/^CONT \[RC\]: If you played an order this turn, this unit gets power \+(\d+)\.$/i);
    if(!match)return null;
    const amount=Number(match[1]);if(!positiveInteger(amount))return null;
    return{id:abilityId,cardId,kind,printedText,requiredLocation:["rear-guard"],source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"cont-rc-order-played-power-v1",review:"Exact RC CONT wording across five real records. The bonus is active only during the controller's turn after an order has been played in that turn; it retains the printed per-card amount and does not treat the ability as manually activatable."},effects:[{op:"continuous-power",target:"source",amount,duration:"continuous",condition:{op:"order-played-this-turn"}}]};
  }
  function compileContinuousExactVanguardNamePowerDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="CONT")return null;
    const match=normalizePrintedText(printedText).match(/^CONT \[RC\]: If your vanguard is ["“]([^"”]+)["”], this unit gets power \+(\d+)\.$/i);
    if(!match)return null;
    return{id:abilityId,cardId,kind,printedText,requiredLocation:["rear-guard"],source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"cont-rc-exact-vanguard-name-power-v1",review:"Exact RC CONT text: compares the controller's current Vanguard card name for exact equality, including official card-name aliases, then grants the printed power continuously while the source remains on RC."},effects:[{op:"continuous-power",target:"source",amount:Number(match[2]),duration:"continuous",condition:{op:"controller-vanguard-card-name-equals",name:match[1]}}]};
  }
  const CONDITIONAL_NAMED_VANGUARD_KEYWORD_GRANTS=Object.freeze({
    "cfa-12062":Object.freeze({name:"Drajeweled",keyword:"boost"}),
    "cfa-12719":Object.freeze({name:"FLДMMe-Glam",keyword:"boost"}),
    "cfa-13689":Object.freeze({name:"Argo Siren",keyword:"boost"}),
    "cfa-7528":Object.freeze({name:"Blaster",keyword:"boost"}),
    "cfa-12547":Object.freeze({name:"Varga",keyword:"boost",minimumVanguardGrade:3}),
    "cfa-12862":Object.freeze({name:"Vyrgilla",keyword:"boost",minimumVanguardGrade:3}),
    "cfa-13727":Object.freeze({name:"Cristianos",keyword:"boost",minimumVanguardGrade:3}),
    "cfa-13759":Object.freeze({name:"Veissrugr",keyword:"boost",minimumVanguardGrade:3})
  });
  function compileContinuousNamedVanguardKeywordGrantDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="CONT"||String(abilityId)!==String(cardId)+":1")return null;
    const expected=CONDITIONAL_NAMED_VANGUARD_KEYWORD_GRANTS[String(cardId)];if(!expected)return null;
    const text=normalizePrintedText(printedText).replace(/[’‘]/g,"'").replace(/[“”]/g,'"').replace(/\s+/g," ").trim();
    const vanguardRequirement=expected.minimumVanguardGrade?`a grade ${expected.minimumVanguardGrade} or greater vanguard with "${expected.name}" in its card name`:`a vanguard with "${expected.name}" in its card name`;
    const exact=`CONT [RC]: If you have ${vanguardRequirement}, this unit gets "Boost".`;
    if(text!==exact)return null;
    const nameCondition={op:"controller-vanguard-card-name-contains",name:expected.name};
    const condition=expected.minimumVanguardGrade?{op:"all",conditions:[{op:"controller-vanguard-grade-at-least",grade:expected.minimumVanguardGrade},nameCondition]}:nameCondition;
    const patternId=expected.minimumVanguardGrade?"cont-rc-grade-named-vanguard-grants-keyword-v1":"cont-rc-named-vanguard-grants-keyword-v1";
    return{id:abilityId,cardId:String(cardId),kind,printedText,requiredLocation:["rear-guard"],conditionsReviewed:true,costsReviewed:true,choicesReviewed:true,
      source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId,review:expected.minimumVanguardGrade?"Exact conditional Boost CONT text and card identity verified against the local catalog. Boost is active only while this exact source instance is face-up on RC and its controller's current Vanguard is grade 3 or greater and has the printed name phrase (including an active official heart name). The grade and name are recomputed from live state.":"Exact named Boost CONT text and card identity verified against the local catalog. Boost is active only while this source instance is face-up on RC and its controller's current Vanguard card name (including active official aliases) contains the printed phrase. It is recomputed from live state and expires immediately when either condition stops being true."},
      continuousEffects:[{type:"grant-keyword",target:"source",keyword:expected.keyword,duration:"continuous",condition}]};
  }
  function compileOrderZoneGradeRearguardsBoostDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="CONT")return null;
    const text=normalizePrintedText(printedText).replace(/[“”]/g,'"').replace(/\s+/g," ").trim();
    const match=text.match(/^CONT \[Order Zone\]: All of your grade ([0-4]) rear-guards get "Boost"\.$/i);
    if(!match)return null;
    const grade=Number(match[1]);
    const officialReference={"cfa-9115":"https://en.cf-vanguard.com/cardlist/?cardno=D-BT03%2F093EN","cfa-9042":"https://en.cf-vanguard.com/cardlist/?cardno=D-BT03%2F049EN"}[String(cardId)]||null;
    return{id:String(abilityId),cardId:String(cardId),kind,printedText,requiredLocation:["order"],conditionsReviewed:true,costsReviewed:true,choicesReviewed:true,optional:false,
      source:{dataset:"curated card catalog exact-text family",...(officialReference?{officialReference}:{}),rulesReference:"https://en.cf-vanguard.com/howto/",patternId:"cont-order-zone-grade-rearguards-grant-boost-v1",review:`Exact Order Zone CONT wording. The order must remain face up in its controller's Order Zone; only that controller's Rear-guards of the printed grade gain Boost. The effect is continuous, applies during either player's turn, and is re-evaluated from the current card instances and locations. ${officialReference?"This exact card text was checked against its linked Bushiroad card listing.":"Per-card official text provenance and whole-card verification remain required."}`},
      conditions:[],costs:[],continuousEffects:[{type:"grant-keyword",target:"controller-rear-guards-of-grade",keyword:"boost",grade,duration:"continuous",condition:{op:"always"}}],effects:[]};
  }
  function compileOrderZoneBattlePhaseBackRowBoostDefinition(cardId,abilityId,kind,printedText){
    const cards={
      "cfa-12760":{name:"Dust Storm Killing Field",cardNumber:"DZ-SS01/017EN"},
      "cfa-12762":{name:"Game of Underworld",cardNumber:"DZ-SS01/019EN"},
      "cfa-12764":{name:"Only My Stage!",cardNumber:"DZ-SS01/027EN",officialReference:"https://cf-vanguard.com/cardlist/?cardno=DZ-SS01%2F027"}
    };
    const card=cards[String(cardId)],expected='AUTO [Order Zone]: At the beginning of your battle phase, choose one of your back row rear-guards, and it gets "Boost" until end of turn.';
    const text=normalizePrintedText(printedText).replace(/[“”]/g,'"').replace(/\s+/g,' ').trim();
    if(kind!=="AUTO"||abilityId!==`${cardId}:0`||!card||text!==expected)return null;
    return{id:abilityId,cardId:String(cardId),kind,printedText,requiredLocation:["order"],trigger:{status:"recognized-trigger",eventType:"phase.changed",subject:"controller",circles:[],requiredPhase:"battle",requiredTimingWindow:"phase-start",turnRelation:"controller"},conditionsReviewed:true,costs:[],costsReviewed:true,choicesReviewed:true,optional:false,
      source:{dataset:"Bushiroad official card list",snapshotDate:"2026-11-03",officialCardNumber:card.cardNumber,officialReference:card.officialReference||`https://en.cf-vanguard.com/cardlist/?cardno=${encodeURIComponent(card.cardNumber)}`,rulesReference:"https://en.cf-vanguard.com/wordpress/wp-content/uploads/Cardfight-Vanguard-Comprehensive-Rules-4.52.pdf",patternId:"auto-order-zone-battle-phase-grant-back-row-boost-v1",review:`Exact Order Zone AUTO for ${card.name}, confirmed against Bushiroad's card list. At the start of its controller's Battle Phase, while this exact face-up Order remains in that player's Order Zone, that player chooses one of their back-row Rear-Guards and grants it Boost through turn end. The chosen instance must still be a friendly back-row Rear-Guard when the private choice resolves; no target means the ability is consumed without a prompt.`},
      effects:[{op:"grant-temporary-boost",target:"chosen",duration:"turn",targetFilter:{controller:"source-controller",cardType:"unit",zone:"rear-guard",row:"back"}}]};
  }
  const CREST_FRONT_ROW_G_ZONE_POWER_CARDS=Object.freeze({"cfa-10476":"Chronojet","cfa-10668":"Messiah","cfa-12183":"Luard","cfa-13177":"Nightrose","cfa-13186":"Harri"});
  function resolveCrestAbilityCardId(instance){
    if(!instance||!(instance.isCrest===true||typeof instance.crestName==="string"&&instance.crestName.trim()))return null;
    const name=String(instance.crestName||"").trim().toLocaleLowerCase();
    const match=Object.entries(CREST_FRONT_ROW_G_ZONE_POWER_CARDS).find(([,phrase])=>name.includes(phrase.toLocaleLowerCase()));
    if(!match)return null;
    const [cardId]=match;
    return instance.crestAbilityCardId&&String(instance.crestAbilityCardId)!==cardId?null:cardId;
  }
  function compileCrestFrontRowFaceUpGZonePowerDefinition(cardId,abilityId,kind,printedText){
    const expected=CREST_FRONT_ROW_G_ZONE_POWER_CARDS[String(cardId)];
    if(!expected||kind!=="CONT"||abilityId!==`${cardId}:2`)return null;
    const text=normalizePrintedText(printedText).replace(/[’‘]/g,"'").replace(/[“”]/g,'"').replace(/\s+/g," ").trim();
    const match=text.match(/^CONT:\s*During your turn, if you have a grade 3 or greater vanguard with "([^"]+)" in its card name, all of your front row units get power \+(\d+) for each face up card in your G Zone\.$/i);
    if(!match||match[1]!==expected||Number(match[2])!==5000)return null;
    const condition={op:"all",conditions:[{op:"controller-turn"},{op:"controller-vanguard-grade-at-least",grade:3},{op:"controller-vanguard-card-name-contains",name:expected}]};
    return{id:String(abilityId),cardId:String(cardId),kind,printedText,requiredLocation:["crest"],conditionsReviewed:true,costsReviewed:true,choicesReviewed:true,
      source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",rulesReference:"https://en.cf-vanguard.com/wordpress/wp-content/uploads/Cardfight-Vanguard-Comprehensive-Rules-4.45.pdf",patternId:"cont-crest-own-turn-named-vanguard-front-row-power-per-face-up-g-zone-v1",review:`Exact CONT text and ID-specific name match verified against the local catalog. While this exact crest is controlled in the crest area, its controller's turn is active, and that controller has a Grade 3+ Vanguard (including the selected heart card's name during Stride) containing "${expected}", each of that player's front-row units gets +5000 for each distinct face-up card in that player's G Zone. The continuous modifier is recomputed from current state; only VC, front RC, and Accel circles qualify.`},
      effects:[{op:"continuous-power-per-face-up-g-zone-card",target:"all-controller-front-row-units",amount:5000,duration:"continuous",condition}]};
  }
  const CREST_LIMIT_BREAK_ORIGINAL_POWER_IDS=Object.freeze(new Set(["cfa-12577","cfa-12580","cfa-12591"]));
  const CREST_NAMED_ORIGINAL_POWER_FRAGMENTS=Object.freeze({
    "cfa-10476":"Chronojet",
    "cfa-10668":"Messiah",
    "cfa-12182":"Demon Stealth Dragon, Shiranui",
    "cfa-12183":"Luard",
    "cfa-13177":"Nightrose",
    "cfa-13186":"Harri"
  });
  const CREST_LIMIT_BREAK_ORIGINAL_POWER_SOURCES=Object.freeze({
    "cfa-12577":{officialReference:"https://en.cf-vanguard.com/wordpress/wp-content/uploads/Cardfight-Vanguard-Comprehensive-Rules-4.43.pdf",officialReferences:["https://en.cf-vanguard.com/wordpress/wp-content/uploads/Cardfight-Vanguard-Comprehensive-Rules-4.43.pdf"]},
    "cfa-12580":{officialCardNumber:"DZ-PS01/T01EN",officialReference:"https://en.cf-vanguard.com/cardlist/?cardno=DZ-PS01%2FT01EN",officialReferences:["https://en.cf-vanguard.com/cardlist/?cardno=DZ-PS01%2FT01EN"]},
    "cfa-12591":{officialCardNumber:"DZ-PS02/T01EN",officialReference:"https://en.cf-vanguard.com/cardlist/?cardno=DZ-PS02%2FT01EN",officialReferences:["https://en.cf-vanguard.com/cardlist/?cardno=DZ-PS02%2FT01EN"]}
  });
  function compileCrestLimitBreakOriginalPowerDefinition(cardId,abilityId,kind,printedText){
    const id=String(cardId);
    if(!CREST_LIMIT_BREAK_ORIGINAL_POWER_IDS.has(id)||kind!=="CONT"||abilityId!==`${id}:1`)return null;
    const text=normalizePrintedText(printedText).replace(/[’‘]/g,"'").replace(/[“”]/g,'"').replace(/\s+/g," ").trim();
    if(!/^CONT:\s*The original power of your grade 3 cards with the Limit Break 4 ability become 13000\. \(Including heart cards\)$/i.test(text))return null;
    const source=CREST_LIMIT_BREAK_ORIGINAL_POWER_SOURCES[id];
    return{id:abilityId,cardId:id,kind,printedText,requiredLocation:["crest"],conditionsReviewed:true,costsReviewed:true,choicesReviewed:true,
      source:{dataset:"Bushiroad official card text",snapshotDate:"2026-11-06",...source,officialTextVerified:true,rulesReference:"https://en.cf-vanguard.com/wordpress/wp-content/uploads/Cardfight-Vanguard-Comprehensive-Rules-4.43.pdf",patternId:"cont-crest-set-grade-three-limit-break-original-power-v1",review:"Bushiroad primary text confirms this exact Crest CONT. While the exact Crest instance is in its controller's Crest zone, the controller's grade 3 cards with a Limit Break 4 ability have original power 13000, including any stride heart. The calculation changes original power only; other modifiers remain separate."},
      effects:[{op:"continuous-original-power-set",target:"controller-grade-three-limit-break-cards",power:13000,grade:3,duration:"continuous",includeHeartCards:true}]};
  }
  const CREST_NAMED_ORIGINAL_POWER_SOURCES=Object.freeze({
    "cfa-10476":{officialReference:"https://en.cf-vanguard.com/wordpress/wp-content/uploads/Cardfight-Vanguard-Comprehensive-Rules-4.52.pdf",officialReferences:["https://en.cf-vanguard.com/wordpress/wp-content/uploads/Cardfight-Vanguard-Comprehensive-Rules-4.52.pdf"]},
    "cfa-10668":{officialCardNumber:"D-SS04/T01EN",officialReference:"https://en.cf-vanguard.com/cardlist/?cardno=D-SS04%2FT01EN"},
    "cfa-12182":{officialCardNumber:"D-SS09/T01EN",officialReference:"https://en.cf-vanguard.com/cardlist/?cardno=D-SS09%2FT01EN"},
    "cfa-12183":{officialCardNumber:"D-SS10/T01EN",officialReference:"https://en.cf-vanguard.com/cardlist/?cardno=D-SS10%2FT01EN"},
    "cfa-13177":{officialCardNumber:"DZ-SS03/T01EN",officialReference:"https://en.cf-vanguard.com/cardlist/?cardno=DZ-SS03%2FT01EN"},
    "cfa-13186":{officialCardNumber:"DZ-SS02/T01EN",officialReference:"https://en.cf-vanguard.com/cardlist/?cardno=DZ-SS02%2FT01EN"}
  });
  function compileCrestNamedOriginalPowerDefinition(cardId,abilityId,kind,printedText){
    const id=String(cardId),name=CREST_NAMED_ORIGINAL_POWER_FRAGMENTS[id];
    if(!name||kind!=="CONT"||abilityId!==`${id}:1`)return null;
    const text=normalizePrintedText(printedText).replace(/[’‘]/g,"'").replace(/[“”]/g,'"').replace(/\s+/g," ").trim();
    const match=text.match(/^CONT:\s*The original power of your grade 3 cards with "([^"]+)" in their card names (become|becomes) 13000\. \(Including heart cards\)$/i);
    const expectedVerb=id==="cfa-10476"?"becomes":"become";
    if(!match||match[1]!==name||match[2]!==expectedVerb)return null;
    const source=CREST_NAMED_ORIGINAL_POWER_SOURCES[id];
    return{id:String(abilityId),cardId:id,kind,printedText,requiredLocation:["crest"],conditionsReviewed:true,costsReviewed:true,choicesReviewed:true,
      source:{dataset:"Bushiroad official card text",snapshotDate:"2026-11-06",...source,officialTextVerified:true,rulesReference:"https://en.cf-vanguard.com/wordpress/wp-content/uploads/Cardfight-Vanguard-Comprehensive-Rules-4.52.pdf",patternId:"cont-crest-set-grade-three-named-original-power-v1",review:`Bushiroad's official text confirms this exact Crest CONT. While this exact Crest is in its controller's Crest zone, the original power of that controller's Grade 3 cards whose card names contain "${name}" becomes 13000, including matching Heart cards. It does not require Limit Break.`},
      effects:[{op:"continuous-original-power-set",target:"controller-grade-three-named-cards",cardNameContains:name,power:13000,grade:3,duration:"continuous",includeHeartCards:true}]};
  }
  function compileContinuousOwnTurnRearGuardPowerDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="CONT")return null;
    const match=String(printedText||"").match(/^CONT \[RC\]: During your turn, this unit gets power \+(\d+)\.$/i);
    if(!match)return null;
    return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"cont-rc-own-turn-power-v1",review:"Exact RC continuous text; the source contributes power only while its controller turn is active and the instance remains on RC."},effects:[{op:"continuous-power",target:"source",amount:Number(match[1]),duration:"continuous",condition:{op:"controller-turn"}}]};
  }
  function compileContinuousVanguardOwnTurnHandSizePowerDefinition(cardId,abilityId,kind,printedText,cardContext){
    const specs={
      "cfa-1563":{index:1,cardName:"Hexagonal Magus",amount:2000,cardNumber:"EB07/001EN",reference:"https://en.cf-vanguard.com/cardlist/?cardno=EB07%2F001EN&expansion=35&view=image",printed:"CONT [VC]: During your turn, if the number of cards in your hand is four or greater, this unit gets power +2000.",officialTextStatus:"equivalent wording: Bushiroad says four or more; the catalog says four or greater."},
      "cfa-1933":{index:1,cardName:"Floral Magus",amount:2000,cardNumber:"FC02/005EN",reference:"https://en.cf-vanguard.com/cardlist/?cardno=FC02%2F005EN",printed:"CONT [VC]: During your turn, if the number of cards in your hand is four or greater, this unit gets power +2000.",officialTextStatus:"equivalent wording: Bushiroad says four or more; the catalog says four or greater."},
      "cfa-427":{index:0,cardName:"CEO Amaterasu",amount:4000,cardNumber:"EB05/001EN",reference:"https://en.cf-vanguard.com/cardlist/?cardno=EB05%2F001EN&expansion=25&view=text",printed:"CONT [VC]: During your turn, if the number of cards in your hand is four or greater, this unit gets power +4000.",officialTextStatus:"exact catalog wording confirmed by the official EB05 listing."},
      "cfa-429":{index:0,cardName:"Goddess of Flower Divination, Sakuya",amount:4000,cardNumber:"EB05/004EN",reference:"https://en.cf-vanguard.com/cardlist/?cardno=EB05%2F004EN",printed:"CONT [VC]: During your turn, if the number of cards in your hand is four or more, this unit gets power +4000.",officialTextStatus:"exact wording confirmed by the official EB05 listing."}
    };
    const id=String(cardId||""),spec=specs[id];
    if(!spec||kind!=="CONT"||abilityId!==`${id}:${spec.index}`)return null;
    if(String(printedText||"").replace(/\s+/g," ").trim()!==spec.printed)return null;
    if(cardContext&&String(cardContext.name||cardContext.cardName||"")!==spec.cardName)return null;
    const condition={op:"all",conditions:[{op:"controller-turn"},{op:"controller-hand-size-at-least",count:4}]};
    return{id:String(abilityId),cardId:id,kind,printedText,requiredLocation:["vanguard"],conditionsReviewed:true,costsReviewed:true,choicesReviewed:true,source:{dataset:"Cardfight Area catalog snapshot cross-checked against Bushiroad official card list",snapshotDate:"2026-11-06",officialCardNumber:spec.cardNumber,officialReference:spec.reference,officialReferences:[spec.reference],officialTextVerified:true,officialTextStatus:spec.officialTextStatus,rulesReference:"https://en.cf-vanguard.com/wordpress/wp-content/uploads/Cardfight-Vanguard-Comprehensive-Rules-4.52.pdf",patternId:"cont-vc-own-turn-hand-size-power-v1",review:`Exact VC CONT ability for ${spec.cardName}. The controller's own hand must contain at least four cards, and this must be that controller's turn. The exact Vanguard instance gets +${spec.amount}; the condition is evaluated continuously as hand size and turn change. Official Bushiroad text is recorded with wording status: ${spec.officialTextStatus}`},effects:[{op:"continuous-power",target:"source",amount:spec.amount,duration:"continuous",condition}]};
  }
  function compileTriggerZoneGenerationBreakGradeDefinition(cardId,abilityId,kind,printedText){
    const eligibleIds=new Set(["cfa-11592","cfa-11593","cfa-11594","cfa-5501","cfa-5513","cfa-5567"]);
    if(kind!=="CONT"||!eligibleIds.has(String(cardId))||abilityId!==`${cardId}:0`)return null;
    const text=normalizePrintedText(printedText).replace(/[’‘]/g,"'").replace(/[“”]/g,'"').replace(/\s+/g," ").trim();
    if(text!=="CONT [Trigger Zone] Generation Break 1: This card gets grade +1.")return null;
    return{id:abilityId,cardId,kind,printedText,requiredLocation:["trigger"],conditionsReviewed:true,costsReviewed:true,choicesReviewed:true,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"cont-trigger-zone-generation-break-grade-plus-one-v1",review:"Exact text and six-record family match the local catalog snapshot only; official English card text was not independently located because these Mask Collection cards are Thai-exclusive. This is a passive continuous +1 grade modifier for this exact card instance only while it is in the Trigger Zone and its controller has Generation Break 1."},effects:[{op:"continuous-grade",target:"source",amount:1,duration:"continuous",location:"trigger",condition:{op:"generation-break",count:1}}]};
  }
  function compileContinuousVanguardOwnTurnRearGuardClanCountPowerDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="CONT")return null;
    const match=normalizePrintedText(printedText).match(/^CONT \[VC\]: During your turn, if the number of [«<]([^»>]+)[»>] rear-guards you have is (one|two|three|four|five|six|seven|eight|nine|ten|\d+) or more, this unit gets power \+(\d+)\.$/i);
    if(!match)return null;
    const clan=match[1].trim(),count=printedNumberValue(match[2]),amount=Number(match[3]);
    if(!clan||!positiveInteger(count)||!positiveInteger(amount))return null;
    return{id:abilityId,cardId,kind,printedText,requiredLocation:["vanguard"],conditionsReviewed:true,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"cont-vanguard-own-turn-rearguard-clan-count-power-v1",review:"Exact VC CONT template. The controller-turn condition and distinct friendly Rear-Guard instances of the exact printed clan are checked continuously; the Vanguard is not counted, and the source receives only the printed power."},effects:[{op:"continuous-power",target:"source",amount,duration:"continuous",condition:{op:"all",conditions:[{op:"controller-turn"},{op:"controller-rearguard-clan-count-at-least",clan,count}]}}]};
  }
  function compileContinuousVanguardOwnTurnPowerPerClanRearGuardDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="CONT")return null;
    const match=normalizePrintedText(printedText).match(/^CONT \[VC\]: During your turn, this unit gets power \+(\d+) for each of your [«<]([^»>]+)[»>] rear-guards\.$/i);
    if(!match)return null;
    const amount=Number(match[1]),clan=match[2].trim();
    if(!positiveInteger(amount)||!clan)return null;
    return{id:abilityId,cardId,kind,printedText,requiredLocation:["vanguard"],conditionsReviewed:true,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"cont-vanguard-own-turn-power-per-clan-rearguard-v1",review:"Exact VC CONT scaling template. While its controller's turn is active, count each distinct friendly Rear-Guard instance whose current clan information includes the exact printed clan; do not count Vanguard or opponent units."},effects:[{op:"continuous-power-per-clan-rearguard",target:"source",amount,clan,duration:"continuous",condition:{op:"controller-turn"}}]};
  }
  function compileContinuousRearGuardNamedUnitPowerDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="CONT")return null;
    const text=normalizePrintedText(printedText);
    const withName=text.match(/^CONT \[RC\]: (?:During your turn, )?If you(?:r)? have a unit with ["“]([^"”]+)["”] in its card name, this unit gets power \+(\d+)\.$/i);
    const onCircle=text.match(/^CONT \[RC\]: (?:During your turn, )?If you(?:r)? have a ["“]([^"”]+)["”] on (?:a|your) RC, this unit gets power \+(\d+)\.$/i);
    const match=withName||onCircle;
    if(!match)return null;
    const name=match[1].trim(),amount=Number(match[2]);
    if(!name||!positiveInteger(amount))return null;
    const nameCondition=withName?{op:"controller-rearguard-card-name-contains",name}:{op:"controller-rearguard-has-card-name",name};
    const condition=/During your turn/i.test(text)?{op:"all",conditions:[{op:"controller-turn"},nameCondition]}:nameCondition;
    return{id:abilityId,cardId,kind,printedText,requiredLocation:["rear-guard"],source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",officialReference:"https://en.cf-vanguard.com/wordpress/wp-content/uploads/Cardfight-Vanguard-Comprehensive-Rules-4.52.pdf",patternId:"cont-rc-controlled-rearguard-named-unit-power-v1",review:"Exact rear-guard CONT wording. The named unit must be on the controller's RC; exact quoted-name wording uses equality, while 'in its card name' wording uses a substring match. Controller-turn scope is retained only where printed."},effects:[{op:"continuous-power",target:"source",amount,duration:"continuous",condition}]};
  }
  function compileCenterColumnAttackPowerDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;
    const match=String(printedText||"").match(/^AUTO\s*\[VC\]:\s*When this unit attacks a vanguard, if you have another unit in (?:the )?(?:center|middle) column, this unit gets power \+(\d+) until end of (?:that )?battle\.$/i);
    if(!match)return null;
    return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-vanguard-attack-center-column-power-battle-v1",review:"Exact VC attack template. The condition checks the rear back-center slot, not any rear unit, and source/target identity remains tied to the declared attack."},effects:[{op:"modify-power",target:"source",amount:Number(match[1]),duration:"battle"}]};
  }
  function compileGenerationBreakVanguardAttackPowerDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;
    const match=String(printedText||"").match(/^AUTO\s*\[(VC\/RC|VC|RC)\]\s*Generation Break\s+(\d+)(?:\s*\(([^)]*)\))?:\s*When this unit attacks a vanguard, (?:this unit|it) gets power \+(\d+) until end of (?:that )?battle\.$/i);
    if(!match)return null;
    const required=Number(match[2]),parsed=parseAbilityConditions(printedText),reminder=parsed.conditions.find(condition=>condition.type==="generation-break");
    if(!Number.isInteger(required)||required<1||parsed.status==="needs-review"||(match[3]&&(!reminder||reminder.count!==required)))return null;
    return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-generation-break-own-vanguard-attack-power-battle-v1",review:"Exact own-source attack wording and circle are matched; GB thresholds and printed reminder thresholds are cross-checked before compilation."},effects:[{op:"modify-power",target:"source",amount:Number(match[4]),duration:"battle"}]};
  }
  function compileGenerationBreakRearGuardAttackPowerDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;
    const match=normalizePrintedText(printedText).match(/^AUTO \[RC\] Generation Break (\d+)(?: \(([^)]*)\))?: When this unit attacks, this unit gets power \+(\d+) until end of that battle\.$/i);
    if(!match)return null;
    const required=Number(match[1]),parsed=parseAbilityConditions(printedText),reminder=parsed.conditions.find(condition=>condition.type==="generation-break");
    if(!Number.isInteger(required)||required<1||parsed.status==="needs-review"||(match[2]&&(!reminder||reminder.count!==required)))return null;
    return{id:abilityId,cardId,kind,printedText,requiredLocation:["rear-guard"],conditions:[{type:"generation-break",count:required}],conditionsReviewed:true,trigger:{status:"recognized-trigger",eventType:"unit.attacked",subject:"source",circles:[]},source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",officialReference:"https://en.cf-vanguard.com/wordpress/wp-content/uploads/Cardfight-Vanguard-Comprehensive-Rules-4.52.pdf",patternId:"auto-generation-break-rearguard-own-attack-power-battle-v1",review:"Exact RC own-attack AUTO. The exact Rear-Guard source must attack; its controller must meet the printed face-up G-unit threshold, and only that battle receives the printed power."},effects:[{op:"modify-power",target:"source",amount:Number(match[3]),duration:"battle"}]};
  }
  function compileGenerationBreakOwnAttackCounterBlastPowerDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;
    const sources={
      "cfa-3377":{index:0,cardNumber:"G-TD07/002EN",reference:"https://en.cf-vanguard.com/cardlist/?cardno=G-TD07%2F002EN"},
      "cfa-3393":{index:0,cardNumber:"G-TD06/004EN",reference:"https://en.cf-vanguard.com/cardlist/?cardno=G-TD06%2F004EN"},
      "cfa-3650":{index:0,cardNumber:"G-TD08/003EN",reference:"https://en.cf-vanguard.com/cardlist/?cardno=G-TD08%2F003EN"}
    };
    const id=String(cardId||""),spec=sources[id],text=normalizePrintedText(printedText);
    const match=text.match(/^AUTO \[(VC\/RC|VC|RC)\] Generation Break (\d+)(?: \(([^)]*)\))?: \[Counter Blast (\d+)\] When this unit attacks, you may pay the cost\. If you do, this unit gets power \+(\d+) until the end of that battle\.$/i);
    if(!spec||abilityId!==`${id}:${spec.index}`||!match)return null;
    const location=match[1].toUpperCase(),generationBreak=Number(match[2]),counterBlast=Number(match[4]),power=Number(match[5]);
    const reminder=match[3]||"";
    if(!Number.isInteger(generationBreak)||generationBreak<1||!Number.isInteger(counterBlast)||counterBlast<1||!Number.isInteger(power)||power<1||
      (reminder&&!/^This ability is active if you have one or more face up G units in total on your VC or G zone$/i.test(reminder)))return null;
    const conditions=[{type:"generation-break",count:generationBreak}],requiredLocation=location==="VC"?["vanguard"]:location==="RC"?["rear-guard"]:["vanguard","rear-guard"];
    return{id:abilityId,cardId:id,kind,printedText,requiredLocation,optional:true,canDecline:true,
      trigger:{status:"recognized-trigger",eventType:"unit.attacked",subject:"source",circles:[]},
      conditions,conditionsReviewed:true,costs:[{type:"counter-blast",count:counterBlast}],costsReviewed:true,choicesReviewed:true,
      source:{dataset:"Bushiroad official card list",snapshotDate:"2026-11-07",officialCardNumber:spec.cardNumber,officialReference:spec.reference,officialReferences:[spec.reference],officialTextVerified:true,
        patternId:"auto-gb-own-attack-counter-blast-power-battle-v1",
        review:"Exact official G-TD07/002EN, G-TD06/004EN, and G-TD08/003EN family. This exact VC/RC source must declare an attack; its controller must meet the printed face-up G-unit Generation Break threshold and may pay the printed Counter Blast. Payment grants only this attacking source the printed power until that battle ends."},
      effects:[{op:"modify-power",target:"source",amount:power,duration:"battle"}]};
  }
  function compileGenerationBreakVanguardBoostPowerDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;
    const match=String(printedText||"").match(/^AUTO\s*\[RC\]\s*Generation Break\s+(\d+)(?:\s*\(([^)]*)\))?:\s*When this unit boosts a vanguard, the boosted unit gets power \+(\d+) until end of (?:that )?battle\.$/i);
    if(!match)return null;
    const required=Number(match[1]),parsed=parseAbilityConditions(printedText),reminder=parsed.conditions.find(condition=>condition.type==="generation-break");
    if(!Number.isInteger(required)||required<1||parsed.status==="needs-review"||(match[2]&&(!reminder||reminder.count!==required)))return null;
    return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-generation-break-own-vanguard-boost-power-battle-v1",review:"Exact RC booster, exact Vanguard target, and exact GB/reminder threshold are validated; the effect targets the Vanguard instance boosted in this battle."},effects:[{op:"modify-power-target",target:"boosted-unit",amount:Number(match[3]),duration:"battle",targetFilter:{controller:"source-controller",cardType:"unit",zone:"vanguard"}}]};
  }
  function compileGenerationBreakBoostPowerDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;
    const match=String(printedText||"").match(/^AUTO\s*\[RC\]\s*Generation Break\s+(\d+):\s*When this unit boosts, the boosted unit gets power \+(\d+) until end of that battle\.$/i);
    if(!match)return null;
    const required=Number(match[1]),parsed=parseAbilityConditions(printedText);
    if(!Number.isInteger(required)||required<1||parsed.status==="needs-review")return null;
    return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-generation-break-boost-unit-power-battle-v1",review:"Exact Rear-Guard boost AUTO without a target-circle restriction. The source must be the actual booster, its controller must meet the printed Generation Break threshold, and only the exact unit boosted by this source receives battle-duration power."},effects:[{op:"modify-power-target",target:"boosted-unit",amount:Number(match[2]),duration:"battle",targetFilter:{controller:"source-controller",cardType:"unit"}}]};
  }
  function compileBoostGradeThresholdSoulBlastPowerDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;
    const match=normalizePrintedText(printedText).match(/^AUTO\s*\[RC\]:\s*When this unit boosts a grade (\d+) or greater unit, if your opponent[’']s vanguard is grade (\d+) or greater, COST \[Soul Blast (\d+)\], and this unit gets power \+(\d+) until end of that battle\.$/i);
    if(!match)return null;
    return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-boost-grade-opponent-vanguard-grade-soul-blast-power-battle-v1",review:"Exact booster and boosted-unit grade are matched from the boost event; opponent Vanguard grade is evaluated live; Soul Blast is required before the battle-only booster power modifier."},effects:[{op:"modify-power",target:"source",amount:Number(match[4]),duration:"battle"}]};
  }
  function compileNamedBoostPowerTemplateDefinition(cardId, abilityId, kind, printedText) {
    if(kind!=="AUTO")return null;
    const text=normalizePrintedText(printedText);
    const match=text.match(/^AUTO\s*\[RC\]:\s*When this unit boosts (?:a|an) (?:unit|card) named ["“]([^"”]+)["”], the boosted unit gets power \+(\d+) until end of that battle\.$/i);
    if(!match)return null;
    return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-boosts-named-unit-power-battle-v1",review:"Exact named boost target checked against the battle's boosted instance; exact name, source circle, and duration are validated."},effects:[{op:"modify-power-target",target:"boosted-unit",amount:Number(match[2]),duration:"battle",targetFilter:{controller:"source-controller",cardType:"unit",cardName:match[1]}}]};
  }
  function compileSoulBlastNamedBoostPowerDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;
    const text=normalizePrintedText(printedText);
    const exact=text.match(/^AUTO\s*\[RC\]:\s*\[Soul Blast (\d+)\]\s*When this unit boosts (?:(?:a|an) )?(?:unit|card) named ["“]([^"”]+)["”], you may pay the cost\. If you do, the boosted unit gets power \+(\d+) until end of that battle\.$/i)
      ||text.match(/^AUTO\s*\[RC\]:\s*\[Soul Blast (\d+)\]\s*When this unit boosts ["“]([^"”]+)["”], you may pay the cost\. If you do, the boosted unit gets power \+(\d+) until end of that battle\.$/i);
    const contains=text.match(/^AUTO\s*\[RC\]:\s*\[Soul Blast (\d+)\]\s*When this unit boosts (?:a|an) (?:unit|card) with ["“]([^"”]+)["”] in its card name, you may pay the cost\. If you do, the boosted unit gets power \+(\d+) until end of that battle\.$/i);
    const chosen=exact||contains;if(!chosen)return null;
    const cardIdText=String(cardId),overlordCorrection=cardIdText==="cfa-513"&&String(chosen[2]).toLowerCase()==="overlord",prismCorrection=cardIdText==="cfa-1239"&&String(chosen[2]).toLowerCase()==="pr<3ism-p labrador";
    const correctedTarget=overlordCorrection?{cardNameContains:"Overlord"}:prismCorrection?{cardName:"PR<3ISM-Promise, Labrador"}:null;
    const filter={controller:"source-controller",cardType:"unit",...(contains?{cardNameContains:chosen[2]}:correctedTarget||{cardName:chosen[2]})};
    const sourceReview=overlordCorrection?{officialReference:"https://en.cf-vanguard.com/cardlist/?cardno=BT05%2F039EN",review:"The local catalog snapshot omits 'in its card name'; the official card text specifies a unit with Overlord in its card name. Use substring matching per the official card list while preserving the source snapshot text."}:prismCorrection?{officialReference:"https://en.cf-vanguard.com/cardlist/?cardno=EB06%2F023EN",review:"The local snapshot abbreviates the boosted card name. The official card text requires PR♥ISM-Promise, Labrador; match its exact canonical catalog name PR<3ISM-Promise, Labrador."}:{review:"Exact booster, Soul Blast cost, optional payment, exact or substring card-name target, and boosted battle target are represented separately."};
    return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",...sourceReview,patternId:"auto-soul-blast-named-boost-power-battle-v1"},effects:[{op:"modify-power-target",target:"boosted-unit",amount:Number(chosen[3]),duration:"battle",targetFilter:filter}]};
  }
  function compileVanguardAttackPowerTemplateDefinition(cardId, abilityId, kind, printedText) {
    if (kind !== "AUTO") return null;
    const match = String(printedText || "").match(/^(?:AUTO\s*)?(?:\[(VC|RC|VC\/RC)\])?:\s*When this unit attacks a vanguard, (?:this unit|it) gets power \+(\d+) until (?:the )?end of (?:(?:that|the) )?battle\.$/i);
    if (!match) return null;
    const officialSource={
      "cfa-523":{cardNumber:"BT04/018EN",reference:"https://en.cf-vanguard.com/cardlist/cardsearch/?expansion=15&view=text"},
      "cfa-1246":{cardNumber:"BT11/007EN",reference:"https://en.cf-vanguard.com/cardlist/?cardno=BT11%2F007EN&expansion=28&view=text"},
      "cfa-1256":{cardNumber:"BT11/001EN",reference:"https://en.cf-vanguard.com/cardlist/?cardno=BT11%2F001EN"}
    }[String(cardId)]||null;
    return {
      id: abilityId, cardId, kind, printedText,
      source: { dataset: officialSource ? "Bushiroad official card list" : "Cardfight Area snapshot", ...(officialSource ? { snapshotDate: "2026-11-07", officialCardNumber: officialSource.cardNumber, officialReference: officialSource.reference, officialTextVerified: true } : {}), patternId: "auto-own-attack-vanguard-power-battle-v1", review: officialSource ? `Exact ${officialSource.cardNumber} official AUTO text confirms that only this unit's own Vanguard attack gives it +${Number(match[2])} until that battle ends. Circle, target, power, and duration match the printed text.` : "Exact own-attack-to-Vanguard wording, including legacy omitted AUTO labels and common end-of-battle phrasing; source identity, printed circle, Vanguard target, and battle duration are validated." },
      effects: [{ op: "modify-power", target: "source", amount: Number(match[2]), duration: "battle" }]
    };
  }
  function compileClanVanguardAttackPowerTemplateDefinition(cardId, abilityId, kind, printedText) {
    if (kind !== "AUTO") return null;
    const match = String(printedText || "").match(/^AUTO\s*(?:\[(VC|RC|VC\/RC)\])?:\s*When this unit attacks(?: a vanguard)?, if you have (?:a|an)\s+[<«]([^>»]+)[>»] vanguard, this unit gets power \+(\d+) until end of that battle\.$/i);
    if (!match) return null;
    return {
      id: abilityId, cardId, kind, printedText,
      source: { dataset: "Cardfight Area snapshot", patternId: "auto-own-attack-vanguard-clan-power-battle-v1", review: "Exact text template validated against real catalog samples; source, target circle, clan condition, and duration have regression coverage." },
      effects: [{ op: "modify-power", target: "source", amount: Number(match[3]), duration: "battle" }]
    };
  }
  function compileRcNarukamiVanguardOwnAttackPowerDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;
    const text=normalizePrintedText(printedText);
    if(!/^AUTO \[RC\]: When this unit attacks, if you have a [«<]Narukami[»>] vanguard, this unit gets power \+2000 until the end of the battle\.$/i.test(text))return null;
    return{id:abilityId,cardId,kind,printedText,requiredLocation:["rear-guard"],conditionsReviewed:true,trigger:{status:"recognized-trigger",eventType:"unit.attacked",subject:"source",circles:["rear-guard"]},conditions:[{type:"controller-vanguard-has-clan",value:"Narukami"}],source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-rc-narukami-own-attack-power-battle-v1",review:"Exact RC own-attack AUTO for the three Djinn of the Lightning cards. The source itself must attack from RC while its controller has a Narukami Vanguard; power lasts only for that attack's battle."},effects:[{op:"modify-power",target:"source",amount:2000,duration:"battle"}]};
  }
  function compileOwnAttackAgainstVanguardNamedVanguardPowerDefinition(cardId, abilityId, kind, printedText) {
    if (kind !== "AUTO") return null;
    const match = normalizePrintedText(printedText).match(/^AUTO\s*\[(VC|RC|VC\/RC)\]:\s*When this unit attacks a vanguard, if you have a vanguard with ["“]([^"”]+)["”] in its card name, this unit gets power \+(\d+) until end of that battle\.$/i);
    if (!match) return null;
    const circle = match[1].toUpperCase();
    const requiredLocation = circle === "VC" ? ["vanguard"] : circle === "RC" ? ["rear-guard"] : ["vanguard", "rear-guard"];
    return {
      id: abilityId, cardId, kind, printedText, requiredLocation,
      trigger: { status: "recognized-trigger", eventType: "unit.attacked", subject: "source", targetLocation: "vanguard", circles: requiredLocation },
      conditions: [{ type: "controller-vanguard-name-contains", value: match[2] }],
      source: { dataset: "Cardfight Area snapshot", snapshotDate: "2025-05-09", patternId: "auto-own-attack-vanguard-named-vanguard-power-battle-v1", review: "Exact AUTO family: only this source instance attacking a Vanguard qualifies; its printed circle and named-Vanguard condition are required, and power lasts only for that battle." },
      effects: [{ op: "modify-power", target: "source", amount: Number(match[3]), duration: "battle" }]
    };
  }
  function compileAutoRcGradeNamedVanguardAttackPowerDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;
    const match=normalizePrintedText(printedText).match(/^AUTO \[RC\]: When this unit attacks, if you have a grade (\d+) or greater vanguard with ["“]([^"”]+)["”] in its card name, this unit gets power \+(\d+) until (?:the )?end of (that battle|battle|this turn|the turn|turn)\.$/i);
    if(!match||!match[2].trim())return null;
    const grade=Number(match[1]),name=match[2].trim(),amount=Number(match[3]),duration=/battle$/i.test(match[4])?"battle":"turn";
    if(!Number.isInteger(grade)||grade<0||!positiveInteger(amount))return null;
    const patternId=duration==="battle"?"auto-rc-own-attack-grade-named-vanguard-power-battle-v1":"auto-rc-own-attack-grade-named-vanguard-power-turn-v1";
    return{id:abilityId,cardId,kind,printedText,requiredLocation:["rear-guard"],trigger:{status:"recognized-trigger",eventType:"unit.attacked",subject:"source",circles:["rear-guard"]},conditions:[{type:"controller-vanguard-grade-at-least",count:grade},{type:"controller-vanguard-name-contains",value:name}],conditionsReviewed:true,costs:[],costsReviewed:true,choicesReviewed:true,optional:false,source:{dataset:"Cardfight Area catalog snapshot; exact grammar cross-checked against Bushiroad's official card list",snapshotDate:"2026-11-03",officialReferences:["https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT03%2F004EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-SS05%2F010EN"],rulesReference:"https://en.cf-vanguard.com/wordpress/wp-content/uploads/Cardfight-Vanguard-Comprehensive-Rules-4.52.pdf",patternId,review:"Exact Rear-Guard AUTO template. Only this source instance's own attack from RC qualifies. Its controller's Vanguard must satisfy both printed conditions when the trigger is checked; the source receives the printed power for the exact printed duration. No cost, target, or once-per-turn restriction is printed. Official examples confirm the end-of-turn wording; card-specific source review remains separate from this reusable implementation."},effects:[{op:"modify-power",target:"source",amount,duration}]};
  }
  function compileAutoRcNamedVanguardAttackPowerDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;
    const text=normalizePrintedText(printedText);
    const match=text.match(/^AUTO \[RC\]: When your vanguard with ["“]([^"”]+)["”] in its card name attacks, this unit gets power \+(\d+) until end of turn\.$/i);
    if(!match)return null;
    const name=match[1].trim(),amount=Number(match[2]);
    if(!name||!positiveInteger(amount))return null;
    const officialReferences={
      "cfa-4410":"https://en.cf-vanguard.com/cardlist/?cardno=G-CHB01%2F007EN&expansion=91&view=text",
      "cfa-9696":"https://en.cf-vanguard.com/cardlist/?cardno=D-BT05%2F002EN",
      "cfa-10769":"https://en.cf-vanguard.com/cardlist/?cardno=D-SS12%2F063EN"
    };
    const officialReference=officialReferences[String(cardId)];
    return{id:abilityId,cardId,kind,printedText,requiredLocation:["rear-guard"],trigger:{status:"recognized-trigger",eventType:"unit.attacked",subject:"vanguard",circles:["vanguard"]},conditions:[{type:"controller-vanguard-name-contains",value:name}],conditionsReviewed:true,costs:[],costsReviewed:true,choicesReviewed:true,optional:false,source:{dataset:"Cardfight Area catalog snapshot; exact grammar cross-checked against Bushiroad's official card list",snapshotDate:"2026-11-03",...(officialReference?{officialReferences:[officialReference]}:{}),rulesReference:"https://en.cf-vanguard.com/wordpress/wp-content/uploads/Cardfight-Vanguard-Comprehensive-Rules-4.52.pdf",patternId:"auto-rc-named-vanguard-attack-power-turn-v1",review:"Exact Rear-Guard AUTO template. It becomes eligible only when this controller's own Vanguard attacks and its card name matches the printed requirement. The exact source rear-guard receives its printed power until end of turn. No cost, target, optional payment, or once-per-turn restriction is printed. Only card-specific definitions with verified source references are trusted by the server."},effects:[{op:"modify-power",target:"source",amount,duration:"turn"}]};
  }
  function compileAutoOpponentRearGuardDropMainPhasePowerDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;
    const text=normalizePrintedText(printedText);
    const match=text.match(/^AUTO \[RC\]: During your main phase, when an opponent[’']s rear-guard is put into the drop zone, this unit gets power \+(\d+) until end of turn\.$/i);
    if(!match)return null;
    const amount=Number(match[1]);
    if(!positiveInteger(amount))return null;
    const officialReferences={
      "cfa-493":"https://en.cf-vanguard.com/cardlist/?cardno=TD02%2F016EN",
      "cfa-506":"https://en.cf-vanguard.com/cardlist/?cardno=BT05%2F040EN",
      "cfa-507":"https://en.cf-vanguard.com/cardlist/?cardno=TD02%2F010EN"
    };
    const officialReference=officialReferences[String(cardId)];
    return{id:abilityId,cardId,kind,printedText,requiredLocation:["rear-guard"],trigger:{status:"recognized-trigger",eventType:"card.retired",subject:"different-card",circles:[],sourceLocation:"rear-guard",destinationLocation:"drop",subjectControllerRelation:"opponent",requiredPhase:"main",turnRelation:"controller"},conditions:[],conditionsReviewed:true,costs:[],costsReviewed:true,choicesReviewed:true,optional:false,source:{dataset:"Cardfight Area catalog snapshot; exact text verified against Bushiroad's official card list",snapshotDate:"2026-11-03",...(officialReference?{officialReferences:[officialReference]}:{}),rulesReference:"https://en.cf-vanguard.com/wordpress/wp-content/uploads/Cardfight-Vanguard-Comprehensive-Rules-4.52.pdf",patternId:"auto-opponent-rearguard-drop-main-phase-power-turn-v1",review:"Exact RC AUTO template. During this controller's Main Phase, only a different, opponent-controlled Rear-Guard card instance that is retired into Drop qualifies. A friendly card, a card from another zone, a non-retirement move, another phase, or the ability source itself does not qualify. The exact source receives the printed power until turn end."},effects:[{op:"modify-power",target:"source",amount,duration:"turn"}]};
  }
  function compileAutoVcRcOpponentRearGuardRetiredTurnPowerDefinition(cardId,abilityId,kind,printedText,cardContext){
    const specs={
      "cfa-5676":{index:1,cardName:"Vortex Dragon",cardNumber:"V-BT01/033EN",reference:"https://en.cf-vanguard.com/cardlist/?cardno=V-BT01%2F033EN"},
      "cfa-5733":{index:0,cardName:"Bellicosity Dragon",cardNumber:"V-BT01/035EN",reference:"https://en.cf-vanguard.com/cardlist/?cardno=V-BT01%2F035EN"},
      "cfa-5734":{index:0,cardName:"Lizard Soldier, Raopia",cardNumber:"V-BT01/036EN",reference:"https://en.cf-vanguard.com/cardlist/?cardno=V-BT01%2F036EN"}
    },cardKey=String(cardId||""),spec=specs[cardKey];
    if(!spec||kind!=="AUTO"||abilityId!==`${cardKey}:${spec.index}`)return null;
    const printed=normalizePrintedText(printedText).replace(/[’‘]/g,"'").replace(/[“”]/g,'"').replace(/\s+/g," ").trim();
    if(printed!=="AUTO [VC/RC]: When your opponent's rear-guard is retired during your turn, this unit gets power +5000 until end of turn.")return null;
    if(cardContext&&String(cardContext.name||cardContext.cardName||"")!==spec.cardName)return null;
    return{id:abilityId,cardId:cardKey,kind,printedText,requiredLocation:["vanguard","rear-guard"],trigger:{status:"recognized-trigger",eventType:"card.retired",subject:"different-card",circles:[],sourceLocation:"rear-guard",destinationLocation:"drop",subjectControllerRelation:"opponent",turnRelation:"controller"},conditions:[],conditionsReviewed:true,costs:[],costsReviewed:true,choicesReviewed:true,optional:false,source:{dataset:"Cardfight Area catalog snapshot cross-checked against Bushiroad official card list",snapshotDate:"2026-11-06",officialCardNumber:spec.cardNumber,officialReference:spec.reference,officialReferences:[spec.reference],rulesReference:"https://en.cf-vanguard.com/wordpress/wp-content/uploads/Cardfight-Vanguard-Comprehensive-Rules-4.52.pdf",patternId:"auto-vc-rc-opponent-rearguard-retired-turn-power-v1",review:"Exact three-card VC/RC AUTO family. The catalog card name matches its Bushiroad printing and the exact AUTO sentence is confirmed by that official card list entry. The source must be this exact unit instance on VC or RC when a different, opponent-controlled Rear-Guard is actually retired into Drop during the source controller's turn. The text has no Main Phase restriction, cost, choice, or once-per-turn limit, so each distinct qualifying retirement grants the source +5000 until that turn ends."},effects:[{op:"modify-power",target:"source",amount:5000,duration:"turn"}]};
  }
  function compileAutoVanguardStridePowerDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO"||!["cfa-2661","cfa-2668","cfa-3102"].includes(String(cardId))||abilityId!==`${cardId}:1`)return null;
    const text=normalizePrintedText(printedText);
    if(!/^AUTO \[VC\]: During your turn, when your G unit Stride, choose one of your vanguards, and it gets power \+5000 until end of turn\.$/i.test(text))return null;
    const officialReferences={
      "cfa-2661":"https://en.cf-vanguard.com/cardlist/?cardno=G-SD01%2F002EN",
      "cfa-2668":"https://en.cf-vanguard.com/cardlist/?cardno=PR%2F0186EN",
      "cfa-3102":"https://en.cf-vanguard.com/cardlist/?cardno=G-BT04%2F029EN"
    };
    return{id:abilityId,cardId:String(cardId),kind,printedText,requiredLocation:["vanguard"],trigger:{status:"recognized-trigger",eventType:"card.stridden",subject:"stride-source",circles:["vanguard"],destinationLocation:"vanguard",requiredPhase:"stride",requiredTimingWindow:"normal-stride",turnRelation:"controller"},conditions:[],conditionsReviewed:true,costs:[],costsReviewed:true,choicesReviewed:true,optional:false,source:{dataset:"Cardfight Area catalog snapshot; exact text verified against Bushiroad's official card lists",snapshotDate:"2026-11-03",officialReferences:[officialReferences[String(cardId)]],rulesReference:"https://en.cf-vanguard.com/wordpress/wp-content/uploads/Cardfight-Vanguard-Comprehensive-Rules-4.52.pdf",patternId:"auto-vanguard-own-g-unit-stride-choose-vanguard-power-turn-v1",review:"Exact VC AUTO template. It triggers only when this exact card was a Vanguard source at the moment its controller strides a G unit during that controller's turn. The trigger event records the pre-Stride Vanguard instance even after it becomes a heart. The controller chooses a currently controlled Vanguard and grants it +5000 until turn end. It has no cost, optional payment, or usage restriction."},effects:[{op:"modify-power-target",target:"chosen",amount:5000,duration:"turn",targetFilter:{controller:"source-controller",cardType:"unit",zone:"vanguard"}}]};
  }
  function compileAutoVanguardAttackHitGbCounterBlastDefinition(cardId,abilityId,kind,printedText){
    const specs={
      "cfa-2661":{printed:"AUTO [VC] Generation Break 1 (This ability is active if you have one or more face up G units in total on your VC or G zone): [Counter Blast 1] When this unit’s attack hits a vanguard, you may pay the cost. If you do, choose one of your opponent’s grade 2 or less rear-guards, and your opponent puts that unit on the bottom of his or her deck.",cardNumber:"G-SD01/002EN",reference:"https://en.cf-vanguard.com/cardlist/?cardno=G-SD01%2F002EN",patternId:"auto-vanguard-hit-gb-counter-blast-opponent-grade-two-to-owner-deck-bottom-v1",effect:{op:"put-target-to-owner-deck-bottom",target:"chosen",destination:"owner-deck-bottom",targetFilter:{controller:"opponent",cardType:"unit",zone:"rear-guard",minGrade:0,maxGrade:2,locked:false}}},
      "cfa-2668":{printed:"AUTO [VC] Generation Break 1 (This ability is active if you have one or more face up G units in total on your VC or G zone): [Counter Blast 1] When this unit’s attack hits a vanguard, you may pay the cost. If you do, search your deck for up to one grade 2 unit, call it to RC, and shuffle your deck.",cardNumber:"PR/0186EN",reference:"https://en.cf-vanguard.com/cardlist/?cardno=PR%2F0186EN",patternId:"auto-vanguard-hit-gb-counter-blast-grade-two-search-call-v1",effect:{op:"search-deck-named-call-to-rearguard",target:"controller",maximum:1,destination:"rear-guard",position:"stand",opensSourceCircle:true,filter:{cardType:"unit",minGrade:2,maxGrade:2}}}
    };
    const card=String(cardId),spec=specs[card];
    if(kind!=="AUTO"||!spec||abilityId!==`${card}:0`||normalizePrintedText(printedText)!==normalizePrintedText(spec.printed))return null;
    return{id:abilityId,cardId:card,kind,printedText,requiredLocation:["vanguard"],trigger:{status:"recognized-trigger",eventType:"attack.hit",subject:"source",circles:[],targetLocation:"vanguard",requiredTimingWindow:"attack-hit",turnRelation:"controller"},conditions:[{type:"generation-break",count:1}],conditionsReviewed:true,costs:[{type:"counter-blast",count:1}],costsReviewed:true,choicesReviewed:true,optional:true,source:{dataset:"Bushiroad official card list",snapshotDate:"2026-11-04",officialCardNumber:spec.cardNumber,officialReferences:[spec.reference],rulesReference:"https://en.cf-vanguard.com/wordpress/wp-content/uploads/Cardfight-Vanguard-Comprehensive-Rules-4.52.pdf",patternId:spec.patternId,review:"Exact card-specific Vanguard AUTO. The source must be this card instance on VC, its own attack must hit the opposing Vanguard during its controller's turn, Generation Break 1 must remain satisfied, and the controller may pay Counter Blast 1. The effect handler validates the legal target or grade-2 deck search at resolution; Divergence returns a chosen unit to its owner's deck bottom, while Knight of Sincerity may call up to one grade-2 unit and then shuffles."},effects:[spec.effect]};
  }
  function compileNamedVanguardAttackPowerTemplateDefinition(cardId, abilityId, kind, printedText) {
    if (kind !== "AUTO") return null;
    const match = String(printedText || "").match(/^AUTO\s*(?:\[(VC|RC|VC\/RC)\])?:\s*When this unit attacks, if you have a vanguard with ["“]([^"”]+)["”] in its card name, this unit gets power \+(\d+) until end of that battle\.$/i);
    if (!match) return null;
    return { id: abilityId, cardId, kind, printedText, source: { dataset: "Cardfight Area snapshot", patternId: "auto-own-attack-named-vanguard-power-battle-v1", review: "Exact sentence template validated against 83 catalog records; source identity, name condition, target timing, and battle duration have regression coverage." }, effects: [{ op: "modify-power", target: "source", amount: Number(match[3]), duration: "battle" }] };
  }
  function compileRcDeckPlacementPowerDefinition(cardId, abilityId, kind, printedText) {
    if (kind !== "AUTO") return null;
    const match = normalizePrintedText(printedText).match(/^AUTO:\s*When this unit is placed on RC from deck, this unit gets power \+(\d+) until end of turn\.$/i);
    if (!match) return null;
    return {
      id: abilityId, cardId, kind, printedText, requiredLocation: ["rear-guard"],
      trigger: { status: "recognized-trigger", eventType: "card.placed", subject: "source", circles: ["rear-guard"], sourceLocation: "deck" },
      conditionsReviewed: true, costsReviewed: true, choicesReviewed: true,
      source: { dataset: "Cardfight Area snapshot", snapshotDate: "2025-05-09", patternId: "auto-rc-deck-placement-power-turn-v1", review: "Exact four-record AUTO template. Only the exact source instance entering an RC from the Deck qualifies; placement from hand or another zone and placement on other circles do not. The source receives the printed power until end of turn." },
      effects: [{ op: "modify-power", target: "source", amount: Number(match[1]), duration: "turn" }]
    };
  }
  function compileRcDeckPlacementVanguardAbilityBoostPowerDefinition(cardId, abilityId, kind, printedText) {
    if (kind !== "AUTO") return null;
    const match = normalizePrintedText(printedText).match(/^AUTO:\s*When this unit is placed on RC from deck by your vanguard(?:['’]s|s)? ability, until end of turn, this unit gets ["“]Boost["”], and power \+(\d+)\.$/i);
    if (!match) return null;
    const officialReference = String(cardId) === "cfa-10593" ? "https://en.cf-vanguard.com/cardlist/?cardno=D-BT08%2F080EN" : null;
    return {
      id: abilityId, cardId, kind, printedText, requiredLocation: ["rear-guard"],
      trigger: {
        status: "recognized-trigger", eventType: "card.placed", subject: "source", circles: ["rear-guard"], sourceLocation: "deck",
        effectCause: "card-ability", effectSourceControllerRelation: "source-controller",
        abilitySourceLocation: { zone: "vanguard", circle: "vanguard" }
      },
      conditions: [], costs: [], optional: false, conditionsReviewed: true, costsReviewed: true, choicesReviewed: true,
      source: {
        dataset: officialReference ? "Bushiroad official card list" : "Cardfight Area snapshot",
        snapshotDate: officialReference ? "2026-11-04" : "2025-05-09",
        ...(officialReference ? {
          officialCardNumber: "D-BT08/080EN", officialReference,
          officialPrintedText: "[AUTO]: When this unit is placed on (RC) from deck by your vanguard's ability, until end of turn, this unit gets \"Boost\", and [Power] +5000."
        } : {}),
        patternId: "auto-rc-deck-placement-by-vanguard-ability-boost-power-turn-v1",
        review: "Exact AUTO template: the exact source instance must enter RC from the Deck through a card ability controlled by its own Vanguard while that ability source is on VC. Deck origin, destination circle, causal ability identity, and captured Vanguard source location are mandatory; then the placed source gains Boost and the printed power until turn end."
      },
      effects: [
        { op: "grant-temporary-boost", target: "source", duration: "turn" },
        { op: "modify-power", target: "source", amount: Number(match[1]), duration: "turn" }
      ]
    };
  }
  function compileNamedVanguardAttackPowerEndOfBattleDefinition(cardId, abilityId, kind, printedText) {
    if (kind !== "AUTO") return null;
    const match = normalizePrintedText(printedText).match(/^AUTO\s*\[(VC|RC|VC\/RC)\]:\s*When this unit attacks, if you have a vanguard with ["“]([^"”]+)["”] in its card name, this unit gets power \+(\d+) until end of battle\.$/i);
    if (!match) return null;
    const circle = match[1].toUpperCase();
    const requiredLocation = circle === "VC" ? ["vanguard"] : circle === "RC" ? ["rear-guard"] : ["vanguard", "rear-guard"];
    return { id: abilityId, cardId, kind, printedText, requiredLocation,
      trigger: { status: "recognized-trigger", eventType: "unit.attacked", subject: "source", circles: requiredLocation },
      conditions: [{ type: "controller-vanguard-name-contains", value: match[2] }],
      source: { dataset: "Cardfight Area snapshot", snapshotDate: "2025-05-09", patternId: "auto-own-attack-named-vanguard-power-battle-v2", review: "Exact own-attack AUTO family with the printed 'until end of battle' duration. The exact source attack and circle are required; this unit's controller must have the named Vanguard, and the printed power expires with that battle." },
      effects: [{ op: "modify-power", target: "source", amount: Number(match[3]), duration: "battle" }] };
  }
  function compileDrawTurnSoulBlastPowerDefinition(cardId, abilityId, kind, printedText) {
    if (kind !== "AUTO") return null;
    const match = String(printedText || "").match(/^AUTO\s*\[RC\]\s*1\s*\/\s*Turn:\s*When you draw a card during your turn, COST \[Soul Blast 1\], this unit gets power \+(\d+) until end of turn\.$/i);
    if (!match) return null;
    return { id: abilityId, cardId, kind, printedText, source: { dataset: "Cardfight Area snapshot", patternId: "auto-draw-during-turn-soul-blast-power-v1", review: "Exact text matches Weather Girl, Saft (cfa-5759); controller-turn condition, Soul Blast cost, once-per-turn restriction, RC location, and turn modifier have regression coverage." }, effects: [{ op: "modify-power", target: "source", amount: Number(match[1]), duration: "turn" }] };
  }
  function compileDrawPowerDefinition(cardId, abilityId, kind, printedText) {
    if (kind !== "AUTO") return null;
    if (/^AUTO\s*\[VC\]:\s*When its attack hits, draw a card\.$/i.test(String(printedText || ""))) return { id: abilityId, cardId, kind, printedText, source: { dataset: "Cardfight Area snapshot", snapshotDate: "2025-05-09", patternId: "auto-vanguard-own-attack-hit-draw-v1", review: "Exact Vanguard-only wording; the attack-hit event must identify this source instance as attacker, and the source must still be on VC. No other unit's hit can trigger this ability." }, effects: [{ op: "draw", count: 1 }] };
    const match = String(printedText || "").match(/^AUTO\s*\[(VC|RC|VC\/RC)\]:\s*When you draw a card, this unit gets power \+(\d+) until end of turn\.$/i);
    if (!match) return null;
    return { id: abilityId, cardId, kind, printedText, source: { dataset: "Cardfight Area snapshot", patternId: "auto-when-you-draw-power-turn-v1", review: "Exact text matches the catalog record for Sword Dancer Angel (cfa-425); draw-event identity, VC/RC restriction, and turn modifier are regression-tested." }, effects: [{ op: "modify-power", target: "source", amount: Number(match[2]), duration: "turn" }] };
  }
  function compileOrderZonePlacementDrawDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO"||!/^(?:AUTO:\s*)?When this card is put into (?:(?:your|the) )?Order Zone, draw a card\.$/i.test(String(printedText||"")))return null;
    return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-order-zone-placement-draw-v1",review:"Exact Order Zone placement wording, including legacy 'your Order Zone' variants. A structured placement event must identify this same card instance entering the Order Zone; draw uses the normal draw effect handler."},effects:[{op:"draw",count:1}]};
  }
  function compileOrderZoneGradeOneReturnToHandDefinition(cardId, abilityId, kind, printedText, cardContext) {
    if (kind !== "AUTO" || Number(cardContext?.grade) !== 1) return null;
    const text = normalizePrintedText(printedText).replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim();
    if (!/^AUTO \[Order Zone\]: When your grade 1 card is put into your order zone, put this card into your hand\. \(This effect is mandatory\)$/i.test(text)) return null;
    return {
      id: abilityId, cardId: String(cardId), kind, printedText,
      requiredLocation: ["order"],
      trigger: { status: "recognized-trigger", eventType: "card.placed", subject: "any", circles: ["order"], destinationLocation: "order", subjectControllerRelation: "source-controller" },
      conditions: [{ type: "event-subject-grade-equals", count: 1 }], conditionsReviewed: true,
      costs: [], costsReviewed: true, choicesReviewed: true, optional: false, canDecline: false,
      source: {
        dataset: "Cardfight Area snapshot", snapshotDate: "2025-05-09",
        patternId: "auto-order-zone-grade-one-placement-return-source-hand-v1",
        review: "Exact mandatory Order Zone AUTO template. The source must be this exact Grade 1 card in its controller's Order Zone; it triggers when a Grade 1 card controlled by the same player is newly placed in that Order Zone, including when the source itself is placed. Resolution moves only the source instance from that Order Zone to its controller's hand. No turn, phase, or previous-zone restriction is printed."
      },
      effects: [{ op: "move-source-order-to-hand", target: "source", from: "order" }]
    };
  }
  function compileInterceptShieldDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;
    const text=normalizePrintedText(printedText),generationBreak=text.match(/^AUTO Generation Break (\d+): When this unit intercepts, this (?:unit|card) gets shield \+(\d+) until end of that battle\.$/i)||text.match(/^AUTO Generation Break (\d+) \(This ability is active if you have one or more face up G units in total on your VC or G zone\): When this unit intercepts, this (?:unit|card) gets shield \+(\d+) until end of that battle\.$/i);
    if(generationBreak)return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-intercept-generation-break-shield-battle-v1",review:"Exact Generation Break Intercept shield text. The trigger must be this exact Rear-Guard moved to Guardian Circle; the existing live Generation Break count gates eligibility, and the shield applies only for that battle."},effects:[{op:"modify-shield-source",target:"source",amount:Number(generationBreak[2]),duration:"battle"}]};
    const match=text.match(/^AUTO:\s*When this unit intercepts, this (?:unit|card) gets shield \+(\d+) until end of (?:that )?battle\.$/i);
    if(!match)return null;
    return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-intercept-shield-battle-v1",review:"Exact unconditional intercept shield wording across nine catalog cards. The source must be the exact card moved from a Rear-Guard Circle to Guardian Circle for the current battle."},effects:[{op:"modify-shield-source",target:"source",amount:Number(match[1]),duration:"battle"}]};
  }
  function compileClanInterceptShieldDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;
    const match=normalizePrintedText(printedText).match(/^AUTO:\s*When this unit intercepts(?:, if you have| and you have) an? [«<]([^»>]+)[»>] vanguard, this (?:unit|card) gets shield \+(\d+) until (?:the )?end of (?:that )battle\.$/i);
    if(!match)return null;
    return{id:abilityId,cardId,kind,printedText,conditions:[{type:"controller-vanguard-has-clan",value:match[1]}],conditionsReviewed:true,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-intercept-clan-vanguard-shield-battle-v1",review:"Exact conditional intercept shield wording. The controller's live Vanguard must have the printed clan before this exact intercepting source receives shield for this battle."},effects:[{op:"modify-shield-source",target:"source",amount:Number(match[2]),duration:"battle"}]};
  }
  function compileConditionedInterceptShieldDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;
    const match=normalizePrintedText(printedText).match(/^AUTO:\s*When this unit intercepts, if .+?, this (?:unit|card) gets shield \+(\d+) until (?:the )?end of (?:that )battle\.(?:\s*\(Includes your opponent[’']s cards\))?$/i);
    if(!match)return null;
    const conditionInfo=parseAbilityConditions(printedText),supported=new Set(["controller-back-row-rear-guards-at-most","controller-back-row-grade-rear-guards-at-least","controller-soul-count-at-least","controller-damage-count-at-least","controller-damage-count-more-than-opponent","all-order-zones-count-at-least","any-field-card-is-locked","opponent-rear-guards-at-most","opponent-vanguard-grade-at-least"]);
    if(conditionInfo.status!=="modeled"||conditionInfo.conditions.length!==1||!supported.has(conditionInfo.conditions[0].type))return null;
    return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-intercept-shield-structured-condition-battle-v1",review:"Exact shield-effect template with one of nine structured, regression-tested live-state conditions. Unknown or additional conditions remain unsupported and fail closed."},effects:[{op:"modify-shield-source",target:"source",amount:Number(match[1]),duration:"battle"}]};
  }
  function compileVanguardAttackedInterceptShieldDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;const match=normalizePrintedText(printedText).match(/^AUTO:\s*When this unit intercepts during the battle that your vanguard (?:was|is) attacked, this unit gets shield \+(\d+) until end of that battle\.$/i);if(!match)return null;
    return{id:abilityId,cardId,kind,printedText,conditions:[{type:"controller-vanguard-is-attacked-unit"}],conditionsReviewed:true,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-intercept-controller-vanguard-attacked-shield-battle-v1",review:"Exact intercept timing text. The attacking battle target must be this controller's exact Vanguard instance; a Rear-Guard attack cannot satisfy the condition."},effects:[{op:"modify-shield-source",target:"source",amount:Number(match[1]),duration:"battle"}]};
  }
  function compileDriveCheckFrontTriggerCriticalDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO"||!/^AUTO \[(VC\/RC|VC|RC)\] 1\/Turn: When your drive check reveals a front trigger, you may have this unit get critical \+1 until end of turn\.$/i.test(normalizePrintedText(printedText)))return null;
    return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-drive-check-front-trigger-critical-turn-v1",review:"Exact once-per-turn AUTO. Only the controller's own drive-check event revealing a Front trigger qualifies; a damage check, another player's check, or another trigger type does not."},effects:[{op:"modify-critical",target:"source",amount:1,duration:"turn"}]};
  }
  function compileVanguardDriveCheckClanPowerDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;const match=normalizePrintedText(printedText).match(/^AUTO \[VC\]: When this unit[’']s drive check reveals (?:a )?(?:grade (\d+) )?[«<]([^»>]+)[»>], this unit gets power \+(\d+) until end of (?:that )battle\.$/i);if(!match)return null;
    return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-vanguard-drive-check-revealed-clan-power-battle-v1",review:"Exact Vanguard source-drive-check AUTO. It checks the revealed instance's exact grade when printed and its declared clan, and applies power only to this same Vanguard's current battle."},effects:[{op:"modify-power",target:"source",amount:Number(match[3]),duration:"battle"}]};
  }
  function compileVanguardGradeClanDriveCheckStandDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO"||!/^AUTO \[RC\]: When your vanguards? drive check reveals a grade (\d+) [«<]([^»>]+)[»>], stand this unit\.$/i.test(normalizePrintedText(printedText)))return null;const match=normalizePrintedText(printedText).match(/^AUTO \[RC\]: When your vanguards? drive check reveals a grade (\d+) [«<]([^»>]+)[»>], stand this unit\.$/i);
    return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-rc-vanguard-drive-check-grade-clan-stand-source-v1",review:"Exact Rear-Guard AUTO wording. Only a drive check by the controller's Vanguard, revealing the printed Grade and clan, matches; standing the source is idempotent when it is already standing."},effects:[{op:"stand-source",target:"source"}]};
  }
  function compileNormalUnitDriveCheckSourcePowerDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;const match=normalizePrintedText(printedText).match(/^AUTO \[(VC\/RC|VC|RC)\]: When your drive check reveals a normal unit, this unit gets power \+(\d+) until end of turn\.$/i);if(!match)return null;
    return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-drive-check-normal-unit-source-power-turn-v1",review:"Exact AUTO wording. Only the controller's drive check qualifies, and the checked-card metadata must explicitly identify a normal unit before the source receives its turn power modifier."},effects:[{op:"modify-power",target:"source",amount:Number(match[2]),duration:"turn"}]};
  }
  function compileNormalUnitDriveCheckSoulCostDrawDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO"||!/^AUTO \[RC\] Generation Break 1: \[Put this unit into your soul\] When your drive check reveals a normal unit, you may pay the cost\. If you do, draw a card\.$/i.test(normalizePrintedText(printedText)))return null;
    return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-rc-drive-check-normal-unit-source-soul-draw-v1",review:"Exact GB1 AUTO wording. The controller's drive check must reveal a normal unit; paying the optional source-to-Soul cost moves this exact RC instance before drawing one card."},effects:[{op:"draw",count:1}]};
  }
  function compileNormalUnitDriveCheckSoulCostPowerDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO"||!/^AUTO \[RC\]: When your drive check reveals a normal unit, COST \[put this card into your soul\], and one of your rear-guards gets power \+(\d+) until end of turn\.$/i.test(normalizePrintedText(printedText)))return null;
    const match=normalizePrintedText(printedText).match(/^AUTO \[RC\]: When your drive check reveals a normal unit, COST \[put this card into your soul\], and one of your rear-guards gets power \+(\d+) until end of turn\.$/i);
    return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-rc-drive-check-normal-unit-source-soul-rearguard-power-v1",review:"Exact RC AUTO wording. Only the controller's drive check revealing a normal unit qualifies; pay by moving this exact source to Soul, then choose a currently legal friendly Rear-Guard other than this source, which is no longer on RC after paying the cost."},effects:[{op:"modify-power-target",target:"chosen",amount:Number(match[1]),duration:"turn",targetFilter:{controller:"source-controller",zone:"rear-guard",cardType:"unit",excludeSource:true}}]};
  }
  function compileNormalDriveCheckNamedVanguardDriveDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;const match=normalizePrintedText(printedText).match(/^AUTO \[RC\]: When your drive check reveals a normal unit, if your vanguard is ["“]([^"”]+)["”], COST \[Counter Blast 1 & retire this unit\], and your vanguard gets drive \+(\d+) until end of that battle\.$/i);if(!match)return null;
    return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-rc-normal-drive-check-named-vanguard-retire-source-drive-v1",review:"Exact RC AUTO wording. It requires the controller's exact drive-check event revealing a normal unit, the named Vanguard, and a pending battle by that Vanguard. Counter-Blast and retiring this exact source are atomic costs; the drive increase applies to that battle's attack."},effects:[{op:"modify-drive-target",target:"attacking-vanguard",amount:Number(match[2]),duration:"battle"}]};
  }
  function compileAbilitylessNormalDriveCheckVanguardStandDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO"||!/^AUTO \[VC\]: When your drive check reveals a normal unit with no CONT, ACT, or AUTO abilities during the battle this unit attacked, stand one of your rear-guards\.$/i.test(normalizePrintedText(printedText)))return null;
    return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-vanguard-drive-check-abilityless-normal-stand-rearguard-v1",review:"Exact VC AUTO. Matches only this exact Vanguard's active attack and its controller's normal drive check; checked-card ability text is parsed before the skill becomes eligible. The controller chooses a rested friendly Rear-Guard to stand."},effects:[{op:"stand-target",target:"chosen",noOpIfNoLegalTargets:true,targetFilter:{controller:"source-controller",zone:"rear-guard",cardType:"unit"}}]};
  }
  function compileAbilitylessUnitContinuousPowerDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="CONT"||!/^CONT \[VC\/G zone\]: During your turn, if this card is face up, all of your units with no CONT, ACT, or AUTO abilities get power \+5000\.$/i.test(normalizePrintedText(printedText)))return null;
    return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"cont-vc-gzone-abilityless-controller-units-power-v1",review:"Exact VC/G-zone CONT wording. The source must remain in VC or G zone face up, during its controller's turn; the continuous bonus is evaluated on each friendly field unit only while that target has no parsed AUTO, ACT, or CONT abilities."},effects:[{op:"continuous-power",target:"all-controller-units",amount:5000,duration:"continuous",condition:{op:"controller-turn",sourceFaceUp:true,targetHasNoAbilities:true}}]};
  }
  function compileBlazeDefinition(cardId,abilityId,kind,printedText){if(kind!=="AUTO")return null;const text=normalizePrintedText(printedText);const match=text.match(/^AUTO \[(VC\/RC|VC|RC)\]: Blaze(?: \(At the beginning of (?:your (?:first|each)|each of your) attack, if the number of rear-guards you have is greater than your opponent[’']s, your vanguard becomes blazing until end of turn\.\))?\.?$/i);if(!match)return null;const circle=match[1].toUpperCase(),firstAttack=/beginning of your first attack/i.test(text);return{id:abilityId,cardId,kind,printedText,conditions:[{type:"controller-has-more-rear-guards-than-opponent"}],source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",officialReference:"https://en.cf-vanguard.com/wordpress/wp-content/uploads/Cardfight-Vanguard-Comprehensive-Rules-4.52.pdf",patternId:"auto-blaze-own-attack-more-rearguards-v1",review:"Exact Blaze reminder-text family; checked against Comprehensive Rules 4.52 section 14.23. Fires only in its printed circle at a structured attack-step-start timing, requires strictly more controlled Rear-Guards, and marks the exact controller Vanguard blazing until that controller's turn ends. Legion Mate propagation is unsupported because the match model has no Legion mate instance."},requiredLocation:circle==="VC"?["vanguard"]:circle==="RC"?["rear-guard"]:["vanguard","rear-guard"],trigger:{status:"recognized-trigger",eventType:"attack.step-started",subject:"controller",...(firstAttack?{firstAttackOnly:true}:{})},effects:[{op:"set-blazing",target:"vanguard"}]};}
  function compileHollowKeywordDefinition(cardId,abilityId,kind,printedText){if(kind!=="AUTO")return null;const text=normalizePrintedText(printedText);if(!/^AUTO:\s*Hollow(?:\s*\(When this unit is placed on\s*\(?RC\)?, you may have (?:this unit|it) become hollowed\. If you do, retire it at the end of turn\.?\))?\.?$/i.test(text))return null;return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",officialReference:"https://en.cf-vanguard.com/wordpress/wp-content/uploads/Cardfight-Vanguard-Comprehensive-Rules-4.45.pdf",patternId:"auto-hollow-placement-retire-turn-end-v1",review:"Exact Hollow keyword and reminder-text variants. The source must enter an RC; accepting the optional AUTO marks that exact unit hollowed for its controller's turn, and turn cleanup retires only marked rear-guards through the normal retirement event path."},trigger:{status:"recognized-trigger",eventType:"card.placed",subject:"source",circles:["rear-guard"]},effects:[{op:"set-hollowed",target:"source"}],keywords:["hollow"]};}
  function compileAfterimageKeywordDefinition(cardId,abilityId,kind,printedText){if(kind!=="AUTO")return null;const text=normalizePrintedText(printedText);if(!/^AUTO \[RC\]: Afterimage(?: \(When your opponent puts a bound card into (?:his or her|their) hand, if your hand has six or less cards, you may return this unit to your hand\.?\))?\.?$/i.test(text))return null;return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",officialReference:"https://en.cf-vanguard.com/wordpress/wp-content/uploads/Cardfight-Vanguard-Comprehensive-Rules-4.52.pdf",patternId:"auto-afterimage-opponent-bound-card-to-hand-return-source-v1",review:"Exact Afterimage keyword/reminder, whose official definition is AUTO: when a card is put into your opponent's hand from bind, if your hand has six or less cards, you may return this unit to your hand (Comprehensive Rules 4.52 §14.24). Requires an exact bind-to-hand movement event owned by the opponent, this source on RC, and rechecks hand size when resolving."},trigger:{status:"recognized-trigger",eventType:"card.moved",subject:"any",sourceLocation:"bind",destinationLocation:"hand",movedCardOwnerRelation:"opponent"},conditions:[{type:"controller-hand-size-at-most",count:6}],effects:[{op:"move-source-to-hand",target:"source",from:"rear-guard"}],keywords:["afterimage"]};}
  function compileChargeKeywordDefinition(cardId,abilityId,kind,printedText){if(kind!=="AUTO")return null;const text=normalizePrintedText(printedText);const concise=/^AUTO \[RC\]: Charge\.?$/i.test(text),keywordOnly=/^AUTO:\s*Charge\.?$/i.test(text);const mandatory=/^AUTO: Charge \(During the turn that this unit is placed on RC by an effect, it becomes in Charge, and put it on the bottom of you deck at the end of the battle in which it participated\.\)$/i.test(text);const optionalDuring=/^AUTO: Charge \(During the turn that this unit is placed on RC by an effect, you may have this unit become in Charge\. If you do, put it on the bottom of your deck at the end of a battle in which it participated\.\)$/i.test(text);const optionalWhen=/^AUTO: Charge \(When this unit is placed on RC due to an effect, you may have (?:this unit|it) become charging for that turn\. If you do, put it on the bottom of your deck at the end of its battle\.\)$/i.test(text);if(!concise&&!keywordOnly&&!mandatory&&!optionalDuring&&!optionalWhen)return null;return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",officialReference:"https://en.cf-vanguard.com/wordpress/wp-content/uploads/Cardfight-Vanguard-Comprehensive-Rules-4.45.pdf",patternId:"auto-charge-effect-placement-bottom-deck-after-battle-v1",review:"Exact Charge keyword and reminder variants. The keyword rules define its trigger as this exact unit entering RC by an effect; optional variants may decline, and accepting marks it charging until turn end. Comprehensive Rules 4.45 §11.21 states a charging unit is put on the bottom of the deck at the end of a battle it participated in."},requiredLocation:["rear-guard"],trigger:{status:"recognized-trigger",eventType:"card.placed",subject:"source",circles:["rear-guard"],effectPlacementOnly:true},effects:[{op:"set-charging",target:"source"}],keywords:["charge"],optional:!mandatory};}
  function compileEngorgeDefinition(cardId,abilityId,kind,printedText){if(kind!=="AUTO")return null;const text=normalizePrintedText(printedText);if(!/^AUTO \[(?:VC\/RC|VC|RC)\]: Engorge(?:\.|$| \(When this unit attacks, you may retire one or more of your other rear-guards\. If you do, it is engorged until end of turn\.\))$/i.test(text))return null;return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",officialReference:"https://en.cf-vanguard.com/wordpress/wp-content/uploads/Cardfight-Vanguard-Comprehensive-Rules-4.45.pdf",patternId:"auto-engorge-retire-other-rearguards-v1",review:"Exact Engorge keyword/reminder variants. Comprehensive Rules 4.45 §14.26 defines the exact-source attack trigger, optional retirement of one or more other friendly Rear-Guards as an effect, and engorged status until end of turn."},trigger:{status:"recognized-trigger",eventType:"unit.attacked",subject:"source"},effects:[{op:"engorge",target:"source"}],optional:true};}
  function compileRevelationDefinition(cardId,abilityId,kind,printedText){if(kind!=="AUTO")return null;const text=normalizePrintedText(printedText).replace(/^AUTO:\s*/i,"");const match=text.match(/^Revelation - (VC\/RC|VC|RC)(?:\s*\(When this unit is placed on the specified circle, look at the top card of your deck, and you may put that card into your soul\. If you do, rest one of your rear-guards\.\))?\.?$/i);if(!match)return null;const circles=match[1].toUpperCase()==="VC"?["vanguard"]:match[1].toUpperCase()==="RC"?["rear-guard"]:["vanguard","rear-guard"];return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",officialReference:"https://en.cf-vanguard.com/wordpress/wp-content/uploads/Cardfight-Vanguard-Comprehensive-Rules-4.45.pdf",patternId:"auto-revelation-keyword-v1",review:"Exact Revelation keyword/reminder templates. Placement circle is exact; the AUTO is mandatory while putting the top card into Soul is optional. If moved into Soul, its controller rests one standing friendly Rear-Guard when available."},trigger:{status:"recognized-trigger",eventType:"card.placed",subject:"source",circles},effects:[{op:"revelation-choice",target:"controller"},{op:"rest-target",target:"chosen",noOpIfNoLegalTargets:true,targetFilter:{controller:"source-controller",zone:"rear-guard"}}],optional:false};}
  function compileRodeUponDrawQuickShieldDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO"||!/^AUTO:\s*When rode upon, draw a card\. Then, if your opponent[’\x27]s vanguard is grade 1 or greater, put a Quick Shield ticket into your hand\.$/i.test(normalizePrintedText(printedText)))return null;return{id:abilityId,cardId,kind,printedText,requiredLocation:["vanguard"],trigger:{status:"recognized-trigger",eventType:"card.ridden",subject:"event-target",circles:["vanguard"]},choicesReviewed:true,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-rode-upon-draw-quick-shield-v1",review:"Exact AUTO wording on the 115 matching catalog records. The exact ridden Vanguard instance is matched from the ride event target; draw resolves first, and a Quick Shield token is generated only when the opponent Vanguard grade is at least one."},effects:[{op:"draw",count:1},{op:"create-token",target:"controller",tokenId:"token-quick-shield",count:1,condition:{op:"opponent-vanguard-grade-at-least",grade:1}}]};
  }
  const RODE_UPON_NAMED_CREST_CARDS = Object.freeze({
    "cfa-10475": Object.freeze({ riderName: "Chrono Dran", crestName: "Chronojet Dragon", crestCardId: "cfa-10476" }),
    "cfa-10764": Object.freeze({ riderName: "Neon Messiah", crestName: "Alter Ego Messiah", crestCardId: "cfa-10668" }),
    "cfa-12185": Object.freeze({ riderName: "Dragprince, Rute", crestName: "Dragheart, Luard", crestCardId: "cfa-12183" }),
    "cfa-13174": Object.freeze({ riderName: "Undying Departed, Grenache", crestName: "Vampire Princess of Night Fog, Nightrose", crestCardId: "cfa-13177" }),
    "cfa-13188": Object.freeze({ riderName: "Happiness Collector", crestName: "Masked Magician, Harri", crestCardId: "cfa-13186" })
  });
  function compileRodeUponNamedVanguardDrawCrestDefinition(cardId, abilityId, kind, printedText) {
    const id = String(cardId || ""), spec = RODE_UPON_NAMED_CREST_CARDS[id];
    const match = normalizePrintedText(printedText).match(/^AUTO:\s*When this unit is placed by riding from ["“]([^"”]+)["”], draw a card, and you get a ["“]([^"”]+)["”] crest\.(?:\s*\(You will be prompted to get the crest upon ride\.\))?$/i);
    if (kind !== "AUTO" || !spec || abilityId !== `${id}:0` || !match || match[1] !== spec.riderName || match[2] !== spec.crestName) return null;
    return {
      id: abilityId, cardId: id, kind, printedText, optional: false, requiredLocation: ["vanguard"],
      trigger: { status: "recognized-trigger", eventType: "card.ridden", subject: "source", circles: ["vanguard"], targetCardNameEquals: spec.riderName },
      conditionsReviewed: true, costsReviewed: true, choicesReviewed: true,
      source: { dataset: "Vanguard Arena reviewed catalog", snapshotDate: "2026-10-31", patternId: "auto-ride-from-named-vanguard-draw-get-crest-v1", review: "Exact catalog text for this five-card batch. The triggering source is the exact incoming Vanguard instance; its prior Vanguard must be the named card and must actually move from Vanguard to Soul in the same ride event. Draw one, then add the actual named Crest card to the same controller's Crest zone." },
      effects: [{ op: "draw", count: 1 }, { op: "create-crest", target: "controller", cardId: spec.crestCardId, cardName: spec.crestName }]
    };
  }
  const RODE_UPON_NAMED_VANGUARD_CREST_ONLY_CARDS = Object.freeze({
    "cfa-11522": Object.freeze({ riderName: "The Quintessential Quintuplets", crestName: "The Quintuplets’ Memories", crestCardId: "cfa-11531" }),
    "cfa-11542": Object.freeze({ riderName: "The Quintessential Quintuplets", crestName: "The Quintuplets’ Memories", crestCardId: "cfa-11531" }),
    "cfa-11554": Object.freeze({ riderName: "The Quintessential Quintuplets", crestName: "The Quintuplets’ Memories", crestCardId: "cfa-11531" }),
    "cfa-11667": Object.freeze({ riderName: "The Quintessential Quintuplets", crestName: "The Quintuplets’ Memories", crestCardId: "cfa-11531" })
  });
  function compileRodeUponNamedVanguardCrestOnlyDefinition(cardId, abilityId, kind, printedText) {
    const id = String(cardId || ""), spec = RODE_UPON_NAMED_VANGUARD_CREST_ONLY_CARDS[id];
    const match = normalizePrintedText(printedText).match(/^AUTO:\s*When this unit is placed by riding from ["“]([^"”]+)["”], you get a ["“]([^"”]+)["”] crest\.$/i);
    const normalizeName = value => String(value || "").replace(/[’‘]/g, "'");
    if (kind !== "AUTO" || !spec || abilityId !== `${id}:0` || !match || match[1] !== spec.riderName ||
        normalizeName(match[2]) !== normalizeName(spec.crestName)) return null;
    return {
      id: abilityId, cardId: id, kind, printedText, optional: false, requiredLocation: ["vanguard"],
      trigger: { status: "recognized-trigger", eventType: "card.ridden", subject: "source", circles: ["vanguard"], targetCardNameEquals: spec.riderName },
      conditionsReviewed: true, costsReviewed: true, choicesReviewed: true,
      source: { dataset: "Cardfight Area snapshot", snapshotDate: "2025-05-09", patternId: "auto-ride-from-named-vanguard-get-crest-v1", review: "Exact ride-from-named-Vanguard Crest grant for the four listed card instances. The source must be the incoming Vanguard in an actual ride event whose exact prior Vanguard moves from VC to Soul; create only the named Crest for that controller." },
      effects: [{ op: "create-crest", target: "controller", cardId: spec.crestCardId, cardName: spec.crestName }]
    };
  }
  function compileRodeUponNamedVanguardCrestAndMemorySearchDefinition(cardId, abilityId, kind, printedText) {
    const id = String(cardId || "");
    if (id !== "cfa-11603" || abilityId !== `${id}:0` || kind !== "AUTO") return null;
    const match = normalizePrintedText(printedText).match(/^AUTO:\s*When this unit is placed by riding from ["“]The Quintessential Quintuplets["”], you get a ["“]The Quintuplets[’'] Memories["”] crest, search your deck for up to one <Quintuplet>, put it into the memory, and shuffle the deck\.$/i);
    if (!match) return null;
    return {
      id: abilityId, cardId: id, kind, printedText, optional: false, requiredLocation: ["vanguard"],
      trigger: { status: "recognized-trigger", eventType: "card.ridden", subject: "source", circles: ["vanguard"], targetCardNameEquals: "The Quintessential Quintuplets" },
      conditionsReviewed: true, costsReviewed: true, choicesReviewed: true,
      source: { dataset: "Cardfight Area snapshot", snapshotDate: "2025-05-09", rulesReference: "https://en.cf-vanguard.com/wordpress/wp-content/uploads/Cardfight-Vanguard-Comprehensive-Rules-4.52.pdf", patternId: "auto-ride-from-named-vanguard-get-crest-search-memory-v1", review: "Exact Yotsuba AUTO sequence: first create the named Crest, then privately choose up to one Quintuplet from the full deck, put it face-up into the Order Zone (Memory), and shuffle the remaining deck. Comprehensive Rules 4.52 §17.14.1 treats the Order Zone as memory for card effects. The exact previous Vanguard and ride event are validated by the server." },
      effects: [
        { op: "create-crest", target: "controller", cardId: "cfa-11531", cardName: "The Quintuplets’ Memories" },
        { op: "search-deck-up-to-one-filtered-to-memory", target: "controller", maximum: 1, filter: { race: "Quintuplet" }, destination: "memory", shuffle: true }
      ]
    };
  }
  const RIDE_FROM_GRADE_ONE_QUINTUPLET_MEMORY_SOURCES = Object.freeze({
    "cfa-11543": Object.freeze({ cardNumber: "DZ-BT02/EX15EN", officialReference: "https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT02%2FEX15EN" }),
    "cfa-11555": Object.freeze({ cardNumber: "DZ-BT02/EX19EN", officialReference: "https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT02%2FEX19EN" }),
    "cfa-11668": Object.freeze({ cardNumber: "DZ-BT02/EX27EN", officialReference: "https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT02%2FEX27EN" })
  });
  function compileRideFromGradeOneQuintupletMemoryDefinition(cardId, abilityId, kind, printedText) {
    const id = String(cardId || ""), source = RIDE_FROM_GRADE_ONE_QUINTUPLET_MEMORY_SOURCES[id];
    if (!source || abilityId !== `${id}:0` || kind !== "AUTO") return null;
    const match = normalizePrintedText(printedText).match(/^AUTO:\s*When this unit is placed by riding from a grade 1 <([^<>]+)>, look at the top seven cards of your deck, choose up to one <([^<>]+)> from among them, put it into memory, and shuffle the deck\.$/i);
    if (!match || match[1].trim().toLocaleLowerCase() !== match[2].trim().toLocaleLowerCase() || match[1].trim().toLocaleLowerCase() !== "quintuplet") return null;
    const race = match[1].trim();
    return {
      id: abilityId, cardId: id, kind, printedText, optional: false, canDecline: false, requiredLocation: ["vanguard"],
      trigger: { status: "recognized-trigger", eventType: "card.ridden", subject: "source", circles: ["vanguard"], riddenFromGrade: 1, riddenFromRace: race },
      conditionsReviewed: true, costsReviewed: true, choicesReviewed: true, costs: [], conditions: [],
      source: {
        dataset: "Bushiroad official card list", snapshotDate: "2026-11-05", officialCardNumber: source.cardNumber, officialReference: source.officialReference,
        rulesReference: "https://en.cf-vanguard.com/wordpress/wp-content/uploads/Cardfight-Vanguard-Comprehensive-Rules-4.52.pdf",
        patternId: "auto-ride-grade-one-race-top-seven-memory-v1",
        review: "Official text requires this exact source unit to be placed by riding from a grade 1 Quintuplet. The previous Vanguard is checked as the unique ride target at trigger and resolution. The controller privately looks at the top seven, may choose zero or one matching race, puts a chosen card into Memory (represented by the Order Zone), and shuffles the remaining looked cards into the deck. Only the three listed Bushiroad-verified printings are included; matching catalog text alone does not expand this family."
      },
      effects: [{ op: "search-top-up-to-one-filtered-to-memory", target: "controller", lookCount: 7, maximum: 1, filter: { race }, destination: "memory", shuffle: true }]
    };
  }
  function compileRodeUponSecondPlayerDrawDefinition(cardId, abilityId, kind, printedText) {
    if (kind !== "AUTO" || !/^AUTO:\s*When this unit is rode upon, if you went second, draw a card\.(?:\s*\((?:You will be prompted to get the "Energy Generator" crest upon ride\.|Hold TAB to view the related card\.)\))*$/i.test(String(printedText || ""))) return null;
    return { id: abilityId, cardId, kind, printedText, requiredLocation: ["vanguard"], trigger: { status: "recognized-trigger", eventType: "card.ridden", subject: "event-target", circles: ["vanguard"] }, conditions: [{ type: "controller-went-second" }], source: { dataset: "Cardfight Area snapshot", snapshotDate: "2025-05-09", patternId: "auto-rode-upon-second-player-draw-v1", review: "Exact sentence plus the catalog’s exact Energy Generator reminder are accepted. The prior Vanguard is the ride event target; only an actual Ride from hand into Vanguard, controlled by the same player, enables the draw when that controller went second." }, effects: [{ op: "draw", count: 1 }] };
  }
  function compileRidePhaseDiscardCallRestDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO"||!/^AUTO\s*:?\s*When this card is discarded from hand during your ride phase, you may call this card to RC as rest\.$/i.test(String(printedText||"")))return null;
    return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-ride-phase-discard-source-call-rested-v1",officialReference:"https://en.cf-vanguard.com/cardlist/cardsearch/?expansion=220&s_param=d-Dark+States&sort=no&view=text",review:"The source itself must be the exact card discarded from hand during its controller's Ride Phase. It calls from Drop to a legal RC rested; a locked RC is invalid and a replaced unit is retired."},effects:[{op:"call-source-from-drop-rested",target:"source",position:"rest"}]};
  }
  function compileRidePhaseDiscardCallStandDefinition(cardId,abilityId,kind,printedText){
    const entries={"cfa-10054":{number:"D-TD03/011EN",expansion:195},"cfa-10093":{number:"D-TD01/011EN",expansion:193}};
    const id=String(cardId||""),entry=entries[id],expected="AUTO: When this card is discarded from hand during your ride phase, you may call this card to RC.";
    if(kind!=="AUTO"||!entry||abilityId!==`${id}:0`||normalizePrintedText(printedText)!==expected)return null;
    return{id:abilityId,cardId:id,kind,printedText,optional:true,requiredLocation:[],conditionsReviewed:true,costsReviewed:true,choicesReviewed:true,
      trigger:{status:"recognized-trigger",eventType:"card.discarded",subject:"source",circles:[],sourceLocation:"hand",destinationLocation:"drop",requiredPhase:"ride",turnRelation:"controller"},
      source:{dataset:"Bushiroad official card list",snapshotDate:"2025-05-09",officialCardNumbers:[entry.number],officialReference:`https://en.cf-vanguard.com/cardlist/?cardno=${encodeURIComponent(entry.number)}&expansion=${entry.expansion}&view=text`,patternId:"auto-ride-phase-discard-source-call-standing-v1",review:"Exact optional AUTO for this card. The exact source is discarded from its controller's hand during that controller's Ride Phase. The official wording does not say to call it rested, so the called Rear-Guard stands; the controller chooses a legal RC and the existing unit there is retired."},
      effects:[{op:"call-source-from-drop-rested",target:"source",position:"stand"}]};
  }
  function compileRidePhaseDropCallEnergyChargeDefinition(cardId, abilityId, kind, printedText) {
    if (kind !== "AUTO") return null;
    const text = normalizePrintedText(printedText).replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, " ").trim();
    const match = text.match(/^AUTO\s+\[Drop\]\s*:\s*When your grade 3 or greater vanguard with "([^"]+)" in its card name is placed during your ride phase, if you do not have (?:(?:another|a) )?rear-guard with the same card name as this (?:unit|card), COST \[Soul[- ]Blast 1\], and call this card to RC\. If you called a card, Energy[- ]Charge 1\s*\.$/i);
    const idMatch = String(abilityId || "").match(/^(.+):(\d+)$/);
    if (!match || !idMatch || idMatch[1] !== String(cardId)) return null;
    const officialSources = {
      "cfa-12961": { number: "DZ-SS08/Re35EN", reference: "https://en.cf-vanguard.com/cardlist/?cardno=DZ-SS08%2FRe35EN" },
      "cfa-12962": { number: "DZ-SS08/Re03EN", reference: "https://en.cf-vanguard.com/cardlist/cardsearch/?expansion=240&s_param=d-Dragon+Empire&sort=no&view=text" },
      "cfa-12963": { number: "D-PR/564EN", reference: "https://en.cf-vanguard.com/cardlist/?cardno=D-PR%2F564EN" },
      "cfa-13194": { number: "DZ-SS08/Re31EN", reference: "https://en.cf-vanguard.com/cardlist/cardsearch/?expansion=240&s_param=d-Stoicheia&sort=no&view=text" }
    };
    const official = officialSources[String(cardId)];
    return {
      id: abilityId, cardId: String(cardId), kind, printedText, requiredLocation: ["drop"], optional: true,
      trigger: { status: "recognized-trigger", eventType: "card.ridden", subject: "vanguard", circles: ["vanguard"], requiredPhase: "ride", turnRelation: "controller" },
      conditions: [
        { type: "controller-vanguard-grade-at-least", count: 3 },
        { type: "controller-vanguard-name-contains", value: match[1] },
        { type: "controller-has-no-other-rear-guard-with-source-name" }
      ],
      costs: [{ type: "soul-blast", count: 1 }],
      conditionsReviewed: true, costsReviewed: true, choicesReviewed: true,
      source: {
        dataset: official ? "Bushiroad official card list" : "Cardfight Area snapshot",
        snapshotDate: "2025-05-09",
        ...(official ? { officialCardNumbers: [official.number], officialReference: official.reference } : {}),
        patternId: "auto-ride-phase-drop-source-call-energy-charge-v1",
        review: official
          ? "Exact Ride Phase Drop AUTO cross-checked against the official card list. Validate the actual Ride event and current Grade 3+ Vanguard name, check for another controlled same-name Rear-Guard, pay Soul Blast 1, call this exact Drop instance to a legal RC, and Energy Charge 1 only after the call succeeds. Companion printed abilities remain independently reviewed."
          : "Exact text from the local Cardfight Area snapshot. The same strict event, name, cost, source-instance, and resolution checks apply; this source has not been independently confirmed on an official listing, and whole-card verification remains pending."
      },
      effects: [
        { op: "call-source-from-drop-rested", target: "source", position: "stand" },
        { op: "energy-charge", target: "controller", count: 1, ifPreviousEffectSucceeded: 0 }
      ]
    };
  }
  function compileDiscardGradeCallRestDefinition(cardId,abilityId,kind,printedText){
    const ids=new Set(["cfa-12806","cfa-12807","cfa-12808","cfa-12817","cfa-12818","cfa-13028"]);
    const text=normalizePrintedText(printedText);
    if(kind!=="AUTO"||!ids.has(String(cardId))||abilityId!==`${cardId}:0`||!/^AUTO: When this card is discarded from hand during your turn, if your vanguard is grade 2 or greater, COST \[Soul Blast 1\], and call this card to RC\. If it is your battle phase, this unit cannot attack until end of turn\.$/i.test(text))return null;
    return{id:abilityId,cardId,kind,printedText,optional:true,choicesReviewed:true,requiredLocation:["hand"],trigger:{status:"recognized-trigger",eventType:"card.discarded",subject:"event-subject",sourceLocation:"hand",destinationLocation:"drop",turnRelation:"controller"},conditions:[{type:"controller-turn"},{type:"controller-vanguard-grade-at-least",count:2}],costs:[{type:"soul-blast",count:1}],source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-turn-discard-grade-two-soul-blast-call-rested-v1",review:"Exact six-card family. The source is the exact card discarded from its controller's hand during that controller's turn; the live Vanguard must be grade 2 or greater when offered and resolved. Soul Blast 1 pays the cost, then the exact source is called rested from Drop to RC. When resolving during the battle phase, a turn-key restriction prevents the called unit from attacking even if it is later stood. No general discard or another copy can satisfy this trigger."},effects:[{op:"call-source-from-drop-rested",target:"source",position:"rest",cannotAttackTurnKeyWhenBattlePhase:true}]};
  }
  function compileGGuardianDiscardChargeChoiceDefinition(cardId,abilityId,kind,printedText){
    const text=normalizePrintedText(printedText);
    if(kind!=="AUTO"||!/^AUTO\s*:/i.test(text)||!/\bwhen (?:this card )?(?:is )?discarded(?: from hand)? for the cost of calling a G guardian\b/i.test(text)||!/\bCounter Charge 1 or Soul Charge 1\.$/i.test(text)||!/\bbind this card\b/i.test(text)||!/\banother[\s\S]{0,80}heal[\s\S]{0,55}drop/i.test(text))return null;
    return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-g-guardian-discard-bind-heal-charge-choice-v1",review:"Exact 48-record wording family. The source must be the exact Heal discarded from hand as a G-Guardian cost. Paying binds that source and a different Heal trigger from Drop face up, then the controller chooses Counter Charge 1 or Soul Charge 1; all selected instances and costs are revalidated."},costs:[{type:"source-bind",count:1},{type:"bind-heal-from-drop",count:1,filter:{trigger:"Heal"}}],effects:[{op:"g-guardian-discard-charge-choice",target:"controller"}]};
  }
  function compileGGuardianNamedCallDiscardDrawDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;
    const text=normalizePrintedText(printedText),match=text.match(/^AUTO:\s*\[Choose a grade (\d+) or less card from your hand, and discard it\]\s*When this card is discarded from your hand for a cost to call ["“]([^"”]+)["”] from your G zone, you may pay the cost\. If you do, draw a card\.$/i);
    if(!match)return null;
    const maximumGrade=Number(match[1]),calledGUnitName=match[2].trim();
    return{id:abilityId,cardId,kind,printedText,optional:true,calledGUnitName,conditionsReviewed:true,costsReviewed:true,choicesReviewed:true,costs:[{type:"discard",count:1,filter:{maxGrade:maximumGrade}}],trigger:{status:"recognized-trigger",eventType:"card.discarded",subject:"source",sourceLocation:"hand",destinationLocation:"drop",discardReason:"g-guardian-cost",actingPlayerRelation:"source-controller",calledGUnitName,calledGUnitPreviousLocation:"g-deck"},source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",officialReference:"https://en.cf-vanguard.com/wordpress/wp-content/uploads/Cardfight-Vanguard-Comprehensive-Rules-4.52.pdf",patternId:"auto-g-guardian-named-call-discard-grade-one-draw-v1",review:"Exact optional G-Guardian cost ability. It triggers only when this exact instance is discarded from hand as the controller's cost to call the exact named card from G zone. The controller may then discard a distinct Grade 1 or lower card from hand to draw one card."},effects:[{op:"draw",count:1}]};
  }
  function compileGGuardianNamedCallSoulBlastCounterChargeDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;
    const text=normalizePrintedText(printedText),match=text.match(/^AUTO: \[Soul Blast (\d+)\] When this card is discarded from your hand for a cost to call ["“]([^"”]+)["”] from your G zone, if the number of face up cards in your damage zone is one or less, you may pay the cost\. If you do, Counter Charge (\d+)\.$/i);
    if(!match)return null;
    const soul=Number(match[1]),calledGUnitName=match[2].trim(),counterCharge=Number(match[3]);
    if(!positiveInteger(soul)||!calledGUnitName||!positiveInteger(counterCharge))return null;
    return{id:abilityId,cardId,kind,printedText,optional:true,calledGUnitName,conditions:[{type:"controller-face-up-damage-at-most",count:1}],conditionsReviewed:true,costs:[{type:"soul-blast",count:soul}],costsReviewed:true,choicesReviewed:true,trigger:{status:"recognized-trigger",eventType:"card.discarded",subject:"source",sourceLocation:"hand",destinationLocation:"drop",discardReason:"g-guardian-cost",actingPlayerRelation:"source-controller",calledGUnitName,calledGUnitPreviousLocation:"g-deck"},source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",officialReference:"https://en.cf-vanguard.com/wordpress/wp-content/uploads/Cardfight-Vanguard-Comprehensive-Rules-4.52.pdf",patternId:"auto-g-guardian-named-call-soul-blast-counter-charge-v1",review:"Exact G-Guardian cost AUTO. The exact source must be discarded from its controller's hand to call the printed G Guardian from G zone; at trigger and resolution, the controller must have at most one face-up Damage card. The controller may pay the printed Soul Blast, then Counter Charge the printed amount."},effects:[{op:"counter-charge",count:counterCharge}]};
  }
  const AUTO_SAME_NAME_DROP_CALL_TARGETS=Object.freeze({"cfa-8541":"Honebami Toushirou","cfa-8571":"Chiganemaru","cfa-8577":"Chiyoganemaru","cfa-8585":"Namazuo Toushirou"});
  function compileAutoRcPlacementNamedDropCallDefinition(cardId,abilityId,kind,printedText){
    const id=String(cardId||""),target=AUTO_SAME_NAME_DROP_CALL_TARGETS[id],text=normalizePrintedText(printedText);
    if(kind!=="AUTO"||!target||abilityId!==`${id}:0`||text!==`AUTO: When this unit is placed on RC from hand, COST [Counter Blast 1], choose a "${target}" from your drop, and call it to an open RC.`)return null;
    return{id:abilityId,cardId:id,kind,printedText,requiredLocation:["rear-guard"],trigger:{status:"recognized-trigger",eventType:"card.placed",subject:"source",circles:["rear-guard"],sourceLocation:"hand"},conditions:[],conditionsReviewed:true,costs:[{type:"counter-blast",count:1}],costsReviewed:true,optional:false,choicesReviewed:true,source:{dataset:"Bushiroad Cardfight Area card-text snapshot",snapshotDate:"2025-05-09",officialReference:"https://en.cf-vanguard.com/cardlist/",patternId:"auto-rc-placement-counter-blast-call-named-drop-to-open-rearguard-v1",review:"Four exact Touken Ranbu AUTO records. Only this exact source instance entering its controller's RC from hand triggers. Its controller pays Counter Blast 1, selects the exact printed-name Unit from their own Drop, and calls it standing to an empty, unlocked RC. No circle is replaced, and no trigger is offered if the cost, named card, or open RC is unavailable."},effects:[{op:"call-named-drop-card-to-rearguard",target:"controller",cardName:target,destination:"rear-guard",position:"stand",requireOpenCircle:true}]};
  }
  function compileVanguardTopFiveKeywordSearchDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;const text=normalizePrintedText(printedText).replace(/\s*\(SHIFT \+ left click to count up attacks\.\)\s*\(SHIFT \+ right click to count down attacks\.\)\s*\(Middle click or hover and press SPACE to set number of attacks\.\)/i,"");
    const match=text.match(/^AUTO:\s*(?:COST\s*)?\[Counter Blast (\d+)(?: & Soul Blast (\d+))?\]\s*When this unit is placed on (VC(?:\/RC| or RC)?), you may pay the cost\. If you do, look at five cards from the top of your deck, (?:search for|reveal) up to one (?:card with (?:the )?(.+?) ability|<([^>]+)>)(?: from among them)?,?\s*(?:(?:reveal it to your opponent|show it to your opponent|reveal it),\s*)?put it into your hand, and shuffle your deck\.$/i);
    if(!match)return null;const keyword=String(match[4]||"").trim(),filter=match[5]?{race:match[5].trim()}:keyword.toLowerCase().includes(" or ")?{abilityKeywordsAny:keyword.split(/\s+or\s+/i).map(value=>value.trim().toLowerCase())}:{abilityKeyword:keyword.toLowerCase()};if(!filter.race&&!filter.abilityKeyword&&!filter.abilityKeywordsAny?.length)return null;
    return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-vanguard-placement-top-five-filtered-search-hand-v1",review:"Exact AUTO: pay printed Counter-Blast/Soul-Blast after this source is placed on VC; inspect the top five; optionally select up to one matching ability-keyword or race card; reveal/add it and shuffle. The typed filter is validated against the exact top-five instances."},effects:[{op:"search-top-up-to-one-filtered-to-hand",target:"controller",lookCount:5,maximum:1,filter}]};
  }
  function compileAutoVanguardPlacementTopSevenTwoNameSearchDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;
    const text=normalizePrintedText(printedText);
    const match=text.match(/^AUTO\s*\[VC\]:\s*When placed, look at seven cards from the top of your deck, reveal up to one ["“]([^"”]+)["”] or ["“]([^"”]+)["”] from among them and put it into your hand, and shuffle your deck\.$/i);
    if(!match)return null;
    const names=[match[1].trim(),match[2].trim()];
    if(names.some(name=>!name)||names[0].toLowerCase()===names[1].toLowerCase())return null;
    return{id:abilityId,cardId,kind,printedText,requiredLocation:["vanguard"],choicesReviewed:true,optional:false,trigger:{status:"recognized-trigger",eventType:"card.placed",subject:"source",circles:["vanguard"]},source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-vanguard-placement-top-seven-two-name-search-v1",review:"Exact two-name top-seven AUTO. Only this source instance's successful placement on VC triggers it. The controller must resolve the triggered search and may reveal zero or one exact-name card among the top seven, add it to hand, and shuffle."},effects:[{op:"search-top-up-to-one-filtered-to-hand",target:"controller",lookCount:7,maximum:1,filter:{cardNamesAny:names}}]};
  }
  function compileAutoVanguardPlacementTopSevenNameFragmentSearchDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;
    const text=normalizePrintedText(printedText);
    const match=text.match(/^AUTO\s*\[VC\]:\s*When placed, look at seven cards from the top of your deck, reveal up to one card with ["“]([^"”]+)["”] in its card name from among them and put it into your hand, and shuffle your deck\.$/i);
    if(!match)return null;
    const cardNameContains=match[1].trim();
    if(!cardNameContains)return null;
    return{id:abilityId,cardId,kind,printedText,requiredLocation:["vanguard"],choicesReviewed:true,optional:false,trigger:{status:"recognized-trigger",eventType:"card.placed",subject:"source",circles:["vanguard"]},source:{dataset:"Cardfight Area card database (snapshot)",snapshotDate:"2025-05-09",patternId:"auto-vanguard-placement-top-seven-card-name-search-v1",review:"Parsed exact single-name-fragment top-seven AUTO template. The parser does not assign official card provenance; only a card-specific reviewed definition can authorize server resolution."},effects:[{op:"search-top-up-to-one-filtered-to-hand",target:"controller",lookCount:7,maximum:1,filter:{cardNameContains}}]};
  }
  function compileActRearGuardTopFiveGradeThreeSearchDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="ACT")return null;
    const text=normalizePrintedText(printedText);
    const match=text.match(/^ACT\s*\[RC\]:\s*\[Counter Blast 1\s*&\s*put this unit into your soul\]\s*Look at up to five cards from the top of your deck, search for up to one grade 3 or greater (?:«([^»]+)»|<([^>]+)>|card) from among them, reveal it(?: to your opponent)?, put it (?:to|into) your hand, and shuffle your deck\.$/i);
    if(!match)return null;
    const clan=String(match[1]||match[2]||"").trim();
    return{id:abilityId,cardId,kind,printedText,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"act-rc-counter-blast-source-to-soul-top-five-grade-three-search-v1",review:"Exact Rear-Guard ACT family. The controller must legally activate this ACT during their turn, pay Counter Blast 1 and move this exact source from RC to Soul, then may select up to one Grade 3+ card from the top five. Printed clan qualifiers are enforced; unqualified 'card' wording adds no Unit restriction."},effects:[{op:"search-top-up-to-one-filtered-to-hand",target:"controller",lookCount:5,maximum:1,filter:{minGrade:3,...(clan?{cardType:"unit",clan}:{})}}]};
  }
  function compileActRcSoulBlastThreeDrawDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="ACT")return null;
    const text=normalizePrintedText(printedText);
    if(!/^ACT\s*\[RC\]\s*1\/Turn:\s*COST\s*\[Soul Blast 3\],\s*and draw a card\.$/i.test(text))return null;
    return{id:abilityId,cardId,kind,printedText,requiredLocation:["rear-guard"],once:true,usageRestriction:{type:"once-per-turn",scope:"ability-instance",reset:"turn"},conditionsReviewed:true,costs:[{type:"soul-blast",count:3}],costsReviewed:true,choicesReviewed:true,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",officialReference:"https://en.cf-vanguard.com/wordpress/wp-content/uploads/Cardfight-Vanguard-Comprehensive-Rules-4.52.pdf",patternId:"act-rc-soul-blast-three-draw-v1",review:"Exact ACT wording on the two catalog records. This source must be controlled on RC during its controller's Main Phase; Soul Blast 3 is paid atomically, one card is drawn, and this exact ability instance is once per turn."},effects:[{op:"draw",count:1}]};
  }
  function compileActEnergyBlastTemporaryBoostDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="ACT"||!/^ACT \[RC\] 1\/Turn: COST \[Energy Blast 3\], until end of turn, this unit gets "Boost" and power \+5000\.$/i.test(normalizePrintedText(printedText)))return null;
    return{id:abilityId,cardId,kind,printedText,requiredLocation:["rear-guard"],once:true,usageRestriction:{type:"once-per-turn",scope:"ability-instance",reset:"turn"},conditionsReviewed:true,costs:[{type:"energy-blast",count:3}],costsReviewed:true,choicesReviewed:true,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"act-energy-blast-temporary-boost-power-v1",review:"Exact ACT family on five Grade 2 Rear-Guards. During its controller's Main Phase, pay Energy Blast 3 once per ability per turn; the source gains Boost and +5000 only through that turn. The granted Boost is removed by authoritative turn cleanup."},effects:[{op:"modify-power",target:"source",amount:5000,duration:"turn"},{op:"grant-temporary-boost",target:"source",duration:"turn"}]};
  }
  function expireTurnModifiers(state, endingPlayerId) {
    const endingIdentities=new Set([String(endingPlayerId||"")]);
    const playerMap=state?.players&&typeof state.players==="object"?state.players:state;
    for(const [side,player] of Object.entries(playerMap||{}))if(player&&typeof player==="object"&&(String(side)===String(endingPlayerId)||String(player.playerId||side)===String(endingPlayerId))){endingIdentities.add(String(side));endingIdentities.add(String(player.playerId||side));}
    const endsThisTurn=value=>endingIdentities.has(String(value||""));
    const seen=new Set(),walk=value=>{
      if(!value||typeof value!=="object"||seen.has(value))return;seen.add(value);
      for(const [property,expiry] of [["turnPowerBoost","turnPowerExpiry"],["turnCriticalBoost","turnCriticalExpiry"],["turnCriticalAbilityBoost","turnCriticalAbilityExpiry"],["turnDriveBoost","turnDriveExpiry"]]){
        if(endsThisTurn(value[expiry])||value[expiry]==null){if(Object.hasOwn(value,property))value[property]=0;delete value[expiry];}
      }
      if(endsThisTurn(value.temporaryBoostAbilityExpiry)){if(value.temporaryBoostAbilityPrevious!==true)delete value.boostAbility;delete value.temporaryBoostAbility;delete value.temporaryBoostAbilityExpiry;delete value.temporaryBoostAbilityPrevious;}
      if(endsThisTurn(value.cannotDriveChecksExpiry)||value.cannotDriveChecksExpiry==null){delete value.cannotDriveChecksThisTurn;delete value.cannotDriveChecksExpiry;}
      if(endsThisTurn(value.blazingExpiry)||value.blazingExpiry==null){if(Object.hasOwn(value,"blazing"))delete value.blazing;delete value.blazingExpiry;}
      if(endsThisTurn(value.hollowedExpiry)||value.hollowedExpiry==null){if(Object.hasOwn(value,"hollowed"))delete value.hollowed;delete value.hollowedExpiry;}
      if(endsThisTurn(value.chargingExpiry)||value.chargingExpiry==null){if(Object.hasOwn(value,"charging"))delete value.charging;delete value.chargingExpiry;}
      if(endsThisTurn(value.engorgedExpiry)||value.engorgedExpiry==null){if(Object.hasOwn(value,"engorged"))delete value.engorged;delete value.engorgedExpiry;}
      if(endsThisTurn(value.engorgeRetiredCountExpiry)||value.engorgeRetiredCountExpiry==null){if(Object.hasOwn(value,"engorgeRetiredCount"))delete value.engorgeRetiredCount;delete value.engorgeRetiredCountExpiry;}
      if(Array.isArray(value.temporaryGrantedAbilities)){value.temporaryGrantedAbilities=value.temporaryGrantedAbilities.filter(grant=>!endsThisTurn(grant?.controllerPlayerId));if(!value.temporaryGrantedAbilities.length)delete value.temporaryGrantedAbilities;}
      Object.values(value).forEach(walk);
    };
    walk(state);return state;
  }  function evaluateContinuousEffects(abilities, context = {}) {
    const result={power:0,critical:0,drive:0};
    for(const ability of abilities||[]){
      if(ability?.kind!=="CONT"||!ability.definition)continue;
      const abilityLocation=context.sourceLocation||context.location;if(ability.requiredLocation?.length&&(!abilityLocation||!ability.requiredLocation.includes(abilityLocation)))continue;
      for(const effect of ability.definition.effects||[]){
        const sourceTargetMismatch=Boolean(context.sourceInstanceId&&context.targetInstanceId&&context.sourceInstanceId!==context.targetInstanceId);
        if(effect.target==="source"&&sourceTargetMismatch)continue;
        if(effect.op==="continuous-original-power-set"){
          const sourceCardId=String(ability.cardId||""),circle=String(context.targetCircle||"");
          const legalCircle=circle==="vanguard"||/^rear-(?:left|right|back-left|back-center|back-right|\d+)$/.test(circle)||/^accel-\d+$/.test(circle);
          const expectedName=CREST_NAMED_ORIGINAL_POWER_FRAGMENTS[sourceCardId];
          const isNamed=Boolean(expectedName)&&ability.definition.source?.patternId==="cont-crest-set-grade-three-named-original-power-v1"&&effect.target==="controller-grade-three-named-cards"&&effect.cardNameContains===expectedName;
          const isLimitBreak=CREST_LIMIT_BREAK_ORIGINAL_POWER_IDS.has(sourceCardId)&&ability.definition.source?.patternId==="cont-crest-set-grade-three-limit-break-original-power-v1"&&effect.target==="controller-grade-three-limit-break-cards";
          if(abilityLocation!=="crest"||!(isNamed||isLimitBreak)||ability.id!==`${sourceCardId}:1`||ability.definition.id!==ability.id||String(ability.definition.cardId)!==sourceCardId||context.sourceCardId!==sourceCardId||typeof context.sourceInstanceId!=="string"||!context.sourceInstanceId||typeof context.targetInstanceId!=="string"||!context.targetInstanceId||context.sourceInstanceId===context.targetInstanceId||!context.controllerPlayerId||!legalCircle||Number(effect.power)!==13000||Number(effect.grade)!==3||effect.duration!=="continuous"||effect.includeHeartCards!==true||!Array.isArray(context.targetCards))continue;
          const targetRecords=context.targetCards.filter(card=>card&&card.instanceId===context.targetInstanceId&&card.isHeart!==true&&card.controllerPlayerId===context.controllerPlayerId);
          if(!targetRecords.length)continue;
          const seenTargetIds=new Set();
          for(const target of context.targetCards){
            const isEvaluatedCard=target?.instanceId===context.targetInstanceId&&target.isHeart!==true;
            const isEvaluatedHeart=target?.isHeart===true&&target.heartOfInstanceId===context.targetInstanceId&&effect.includeHeartCards;
            const nameMatches=!isNamed||String(target.cardName||"").toLocaleLowerCase().includes(expectedName.toLocaleLowerCase());
            if((!isEvaluatedCard&&!isEvaluatedHeart)||typeof target.instanceId!=="string"||!target.instanceId||seenTargetIds.has(target.instanceId)||target.controllerPlayerId!==context.controllerPlayerId||Number(target.grade)!==3||!nameMatches||isLimitBreak&&target.hasLimitBreak4!==true||!Number.isSafeInteger(Number(target.originalPower)))continue;
            seenTargetIds.add(target.instanceId);result.power+=Number(effect.power)-Number(target.originalPower);
          }
          continue;
        }
        if(effect.op==="continuous-power-adjustment"&&effect.duration==="continuous"&&effect.target==="source"&&Number.isSafeInteger(Number(effect.amount))&&Number(effect.amount)!==0){
          if(effect.location&&effect.location!==abilityLocation)continue;
          if(continuousConditionMatches(effect.condition,context))result.power+=Number(effect.amount);continue;
        }
        if(effect.op==="continuous-power-per-soul-card"&&effect.duration==="continuous"&&effect.target==="source"&&positiveInteger(effect.amount)){
          if(effect.location&&effect.location!==abilityLocation)continue;
          if(!continuousConditionMatches(effect.condition,context))continue;
          const exactName=effect.cardName==null?null:String(effect.cardName).toLocaleLowerCase(),phrase=String(effect.cardNameContains||"").toLocaleLowerCase(),count=(context.soulCardNames||[]).filter(name=>exactName!==null?String(name).toLocaleLowerCase()===exactName:!phrase||String(name).toLocaleLowerCase().includes(phrase)).length;
          result.power+=Number(effect.amount)*count;continue;
        }
        if(effect.op==="continuous-power-per-clan-rearguard"&&effect.duration==="continuous"&&effect.target==="source"&&positiveInteger(effect.amount)&&typeof effect.clan==="string"){
          if(effect.location&&effect.location!==abilityLocation)continue;
          if(!continuousConditionMatches(effect.condition,context)||!Array.isArray(context.controllerFieldCards))continue;
          const clan=effect.clan.trim().toLocaleLowerCase(),matchingIds=new Set();
          for(const card of context.controllerFieldCards){if(card?.zone!=="rear-guard"||typeof card.uid!=="string")continue;const clans=Array.isArray(card.clans)?card.clans:card.clan?[card.clan]:[];if(card.allClansAndNations===true||clans.some(value=>String(value||"").trim().toLocaleLowerCase()===clan))matchingIds.add(card.uid);}
          result.power+=Number(effect.amount)*matchingIds.size;continue;
        }
        if(effect.op==="continuous-power-per-dragontree-marker"&&effect.duration==="continuous"&&effect.target==="source"&&positiveInteger(effect.amount)){
          if(effect.location&&effect.location!==abilityLocation)continue;
          if(!continuousConditionMatches(effect.condition,context))continue;
          const count=Number(context.dragontreeMarkerCount);
          if(Number.isInteger(count)&&count>0)result.power+=Number(effect.amount)*count;continue;
        }
        if(effect.op==="continuous-power-per-controller-rearguard"&&effect.duration==="continuous"&&effect.target==="source"&&positiveInteger(effect.amount)){
          if(effect.location&&effect.location!==abilityLocation)continue;
          if(!continuousConditionMatches(effect.condition,context)||!Array.isArray(context.controllerFieldCards))continue;
          const ids=new Set(context.controllerFieldCards.filter(card=>card?.zone==="rear-guard"&&typeof card.uid==="string").map(card=>card.uid));
          result.power+=Number(effect.amount)*ids.size;continue;
        }
        if(effect.op==="continuous-power-per-named-face-up-damage-card"&&effect.duration==="continuous"&&effect.target==="source"&&positiveInteger(effect.amount)&&typeof effect.cardName==="string"){
          if(effect.location&&effect.location!==abilityLocation)continue;
          if(!continuousConditionMatches(effect.condition,context)||!Array.isArray(context.controllerDamageCards))continue;
          const expected=effect.cardName.trim().toLocaleLowerCase(),ids=new Set(context.controllerDamageCards.filter(card=>typeof card?.uid==="string"&&card.faceDown!==true&&(card.names||[]).some(name=>String(name).trim().toLocaleLowerCase()===expected)).map(card=>card.uid));
          result.power+=Number(effect.amount)*ids.size;continue;
        }
        if(effect.op==="continuous-power-per-face-up-g-zone-card"&&effect.duration==="continuous"&&effect.target==="all-controller-front-row-units"&&positiveInteger(effect.amount)){
          const sourceCardId=String(ability.cardId||"");
          if(abilityLocation!=="crest"||!/^cfa-(?:10476|10668|12183|13177|13186)$/.test(sourceCardId)||ability.id!==`${sourceCardId}:2`||ability.definition.id!==ability.id||String(ability.definition.cardId)!==sourceCardId||context.sourceCardId!==sourceCardId||typeof context.sourceInstanceId!=="string"||!context.sourceInstanceId||typeof context.targetInstanceId!=="string"||!context.targetInstanceId||context.sourceInstanceId===context.targetInstanceId||!continuousConditionMatches(effect.condition,context))continue;
          const circle=String(context.targetCircle||"");if(!(circle==="vanguard"||circle==="rear-left"||circle==="rear-right"||circle==="rear-0"||circle==="rear-1"||/^accel-\d+$/.test(circle)))continue;
          if(!Array.isArray(context.controllerGZoneCards))continue;
          const faceUpIds=new Set(context.controllerGZoneCards.filter(card=>card?.faceUp===true&&typeof card.uid==="string"&&card.uid).map(card=>card.uid));
          result.power+=Number(effect.amount)*faceUpIds.size;continue;
        }
        if(!["continuous-power","continuous-critical"].includes(effect.op)||effect.duration!=="continuous"||!positiveInteger(effect.amount))continue;
        if(effect.location&&effect.location!==(context.sourceLocation||context.location))continue;
        if(effect.target==="all-controller-units"){if(effect.op==="continuous-power"&&effect.condition?.op==="controller-turn"&&effect.condition.sourceFaceUp===true&&effect.condition.targetHasNoAbilities===true&&context.isControllerTurn===true&&context.sourceFaceUp===true&&context.targetHasNoAbilities===true)result.power+=Number(effect.amount);continue}
        if(effect.target!=="source")continue;
        if(continuousConditionMatches(effect.condition,context))result[effect.op==="continuous-critical"?"critical":"power"]+=Number(effect.amount);
      }
    }
    return result;
  }
  function evaluateContinuousAbilityKeywords(abilities,context={}){
    const granted=new Set(),rawLocation=String(context.sourceLocation||context.location||"").toLowerCase(),location=rawLocation==="vanguard"?"vanguard":/^(?:rear-|accel-)/.test(rawLocation)?"rear-guard":rawLocation==="order-zone"?"order":rawLocation;
    if(typeof context.sourceInstanceId!=="string"||!context.sourceInstanceId||typeof context.sourceCardId!=="string"||!context.sourceCardId||context.sourceFaceUp===false)return[];
    for(const ability of abilities||[]){
      if(ability?.kind!=="CONT"||!ability.definition||String(ability.cardId)!==context.sourceCardId||String(ability.definition.cardId)!==context.sourceCardId||ability.definition.id!==ability.id)continue;
      if(ability.requiredLocation?.length&&(!location||!ability.requiredLocation.includes(location)))continue;
      for(const effect of ability.definition.continuousEffects||[]){
        const keyword=String(effect?.keyword||"").trim().toLowerCase();
        if(effect?.type!=="grant-keyword"||effect.duration!=="continuous"||!continuousGrantKeywords.has(keyword)||!continuousConditionMatches(effect.condition,context))continue;
        if(effect.target==="source"){granted.add(keyword);continue;}
        if(effect.target==="controller-rear-guards-of-grade"){
          const sourceControllerPlayerId=context.sourceControllerPlayerId||context.controllerPlayerId;
          if(location==="order"&&context.targetLocation==="rear-guard"&&typeof context.targetInstanceId==="string"&&context.targetInstanceId&&context.targetInstanceId!==context.sourceInstanceId&&context.targetFaceUp!==false&&context.targetLocked!==true&&sourceControllerPlayerId&&context.targetControllerPlayerId===sourceControllerPlayerId&&Number(context.targetGrade)===Number(effect.grade))granted.add(keyword);
          continue;
        }
        if(effect.target!=="other-friendly-rear-guards-same-column"||keyword!=="resist"||location!=="rear-guard"||context.targetLocation!=="rear-guard"||
          typeof context.targetInstanceId!=="string"||!context.targetInstanceId||context.targetInstanceId===context.sourceInstanceId||context.targetFaceUp===false||context.targetLocked===true)continue;
        const controllerPlayerId=context.sourceControllerPlayerId||context.controllerPlayerId;
        const sourceColumn=harmonyColumn(context.sourceCircle||rawLocation),targetColumn=harmonyColumn(context.targetCircle||context.targetLocation);
        if(!controllerPlayerId||context.targetControllerPlayerId!==controllerPlayerId||!sourceColumn||sourceColumn!==targetColumn)continue;
        granted.add(keyword);
      }
    }
    return[...granted];
  }
  function strideCostConditionMatches(condition,context={}){
    if(condition?.op==="paying-stride-cost")return context.isPayingStrideCost===true;
    if(condition?.op==="controller-vanguard-card-name-contains")return(context.controllerVanguardCardNames||[]).some(name=>String(name).toLocaleLowerCase().includes(String(condition.name||"").toLocaleLowerCase()));
    if(condition?.op==="all")return Array.isArray(condition.conditions)&&condition.conditions.every(child=>strideCostConditionMatches(child,context));
    return false;
  }
  function evaluateStrideCostGrade(abilities,context={}){
    let grade=0,treatedAsGradeThree=false;if(context.isPayingStrideCost!==true||context.location!=="hand")return{grade};
    for(const ability of abilities||[]){if(ability?.kind!=="CONT"||!ability.definition||!ability.requiredLocation?.includes("hand"))continue;for(const effect of ability.definition.effects||[])if(effect.op==="continuous-grade"&&effect.target==="source"&&effect.duration==="stride-payment"&&strideCostConditionMatches(effect.condition,context)&&positiveInteger(effect.amount)){if(effect.mode==="treat-as-grade-three")treatedAsGradeThree=true;else grade+=Number(effect.amount)}}
    return treatedAsGradeThree?{grade,treatedAsGradeThree}: {grade};
  }
  function evaluateContinuousGrade(abilities,context={}){
    let grade=0;const location=context.sourceLocation||context.location;
    if(location!=="trigger"||!context.sourceInstanceId||!context.targetInstanceId||context.sourceInstanceId!==context.targetInstanceId)return grade;
    for(const ability of abilities||[]){
      if(ability?.kind!=="CONT"||!ability.definition||!ability.requiredLocation?.includes(location))continue;
      for(const effect of ability.definition.effects||[]){
        if(effect.op!=="continuous-grade"||effect.target!=="source"||effect.duration!=="continuous"||effect.location!==location||!positiveInteger(effect.amount))continue;
        if(continuousConditionMatches(effect.condition,context))grade+=Number(effect.amount);
      }
    }
    return grade;
  }
  function evaluateContinuousRestrictions(abilities,context={}){
    const restrictions=[];
    const targetZone=String(context.targetZone||"").toLowerCase();
    const targetsRearGuard=context.action==="attack"&&(targetZone==="rear-guard"||targetZone.startsWith("rear-")||targetZone.startsWith("accel-"));
    for(const ability of abilities||[]){
      if(ability?.kind!=="CONT"||!ability.definition)continue;
      if(ability.requiredLocation?.length&&(!context.location||!ability.requiredLocation.includes(context.location)))continue;
      for(const restriction of ability.definition.continuousRestrictions||[]){
        if(restriction.type==="restraint"){
          restrictions.push({type:"restraint",abilityId:ability.id,legal:false,reason:"unit-with-restraint-cannot-attack"});
          continue;
        }
        if(restriction.type==="cannot-attack-rear-guard"){
          if(targetsRearGuard)restrictions.push({type:restriction.type,abilityId:ability.id,legal:false,reason:"unit-cannot-attack-rear-guard"});
          continue;
        }
        if(restriction.type==="cannot-be-boosted"){
          if(context.action==="boost")restrictions.push({type:restriction.type,abilityId:ability.id,legal:false,reason:"unit-cannot-be-boosted"});
          continue;
        }
        if(restriction.type==="g-zone-cannot-turn-face-up-by-abilities"){
          if(context.action==="turn-face-up-by-ability"&&context.location==="g-zone")restrictions.push({type:restriction.type,abilityId:ability.id,legal:false,reason:"g-zone-card-cannot-be-turned-face-up-by-ability"});
          continue;
        }
        if(restriction.type==="requires-divine-skill-this-fight"){
          if(context.divineSkillUsedThisFight!==true)restrictions.push({type:restriction.type,abilityId:ability.id,legal:false,reason:"divine-skill-required-to-attack"});
          continue;
        }
        if(restriction.type!=="lord")continue;
        const sourceHasAllClans=hasAbilityKeyword(context.sourceCard,"all-clans-and-nations"),clans=Array.isArray(context.sourceCard?.clans)?context.sourceCard.clans:context.sourceCard?.clan?[context.sourceCard.clan]:[];
        if(!sourceHasAllClans&&!clans.length)continue;
        const foreign=(context.controlledUnits||[]).filter(unit=>unit?.uid!==context.sourceInstanceId&&unit?.card).some(unit=>{
          if(sourceHasAllClans||hasAbilityKeyword(unit.card,"all-clans-and-nations"))return false;
          const other=Array.isArray(unit.card.clans)?unit.card.clans:unit.card.clan?[unit.card.clan]:[];
          return !other.length||!other.some(clan=>clans.includes(clan));
        });
        if(foreign)restrictions.push({type:"lord",abilityId:ability.id,legal:false,reason:"lord-requires-all-other-units-to-share-a-clan"});
      }
    }
    return{legal:restrictions.length===0,restrictions};
  }  function evaluateContinuousAbilitySuppression(abilities,context={}){
    const abilityKind=String(context.abilityKind||"").toUpperCase();
    if(!["AUTO","CONT"].includes(abilityKind))return{suppressed:false,abilityIds:[]};
    const abilityIds=[];
    for(const ability of abilities||[]){
      if(ability?.kind!=="CONT"||!ability.definition||ability.requiredLocation?.length&&(!context.sourceLocation||!ability.requiredLocation.includes(context.sourceLocation)))continue;
      for(const effect of ability.definition.continuousEffects||[]){
        if(effect?.type!=="suppress-abilities"||effect.target!=="opponent-intercepted-guardian-unit"||effect.duration!=="continuous"||!effect.abilityKinds?.includes(abilityKind))continue;
        if(effect.sourceCircle==="front-row"&&context.sourceIsFrontRow!==true||context.sourceFaceUp!==true)continue;
        if(effect.targetZone!==context.targetLocation||effect.targetEntryLocation!==context.targetEntryLocation)continue;
        if(!context.sourceControllerPlayerId||!context.targetControllerPlayerId||context.sourceControllerPlayerId===context.targetControllerPlayerId||context.turnPlayerId!==context.sourceControllerPlayerId)continue;
        if(!continuousConditionMatches(effect.condition,{...context,isControllerTurn:true}))continue;
        abilityIds.push(String(ability.id||ability.definition.id||""));
      }
    }
    return{suppressed:abilityIds.length>0,abilityIds};
  }
  function evaluateContinuousShieldEffects(abilities,context={}){
    let shield=0;
    for(const ability of abilities||[]){
      if(ability?.kind!=="CONT"||!ability.definition)continue;
      if(ability.requiredLocation?.length&&(!context.location||!ability.requiredLocation.includes(context.location)))continue;
      for(const effect of ability.definition.effects||[]){
        if(effect.op!=="continuous-shield"||effect.target!=="source"||effect.duration!=="continuous"||!positiveInteger(effect.amount))continue;
        if(effect.location&&effect.location!==context.location)continue;
        if(continuousConditionMatches(effect.condition,context))shield+=Number(effect.amount);
      }
    }
    return{shield};
  }
  function validateEffectProgram(program, handlers, context = {}) {
    if (!Array.isArray(program) || !program.length) return { ok: false, reason: "empty-effect-program" };
    for (let index = 0; index < program.length; index++) {
      const step = program[index], handler = handlers?.[step?.op];
      if (!step || !effectOperations.has(step.op) || !handler || typeof handler.validate !== "function" || typeof handler.apply !== "function") return { ok: false, reason: "unsupported-effect", index };
      if (step.ifPreviousEffectSucceeded !== undefined && (!Number.isInteger(step.ifPreviousEffectSucceeded) || step.ifPreviousEffectSucceeded < 0 || step.ifPreviousEffectSucceeded >= index)) return { ok: false, reason: "invalid-effect-dependency", index };
      if (step.ifPreviousEffectResult !== undefined) {
        const dependency=step.ifPreviousEffectResult,keys=dependency&&typeof dependency==="object"&&!Array.isArray(dependency)?Object.keys(dependency).sort().join(","):"";
        const resultProducer=Number.isInteger(dependency?.effectIndex)?program[dependency.effectIndex]:null;
        if(step.ifPreviousEffectSucceeded!==undefined||keys!=="effectIndex,predicate,property"||!Number.isInteger(dependency.effectIndex)||dependency.effectIndex<0||dependency.effectIndex>=index||dependency.property!=="revealedCardUid"||dependency.predicate!=="nonempty-string"||resultProducer?.op!=="search-top-up-to-one-filtered-to-hand")return{ok:false,reason:"invalid-effect-result-dependency",index};
      }
      if (["modify-power-target", "draw", "conditional-draw-then-discard"].includes(step.op) && step.condition !== undefined && !isSupportedEffectCondition(step.condition)) return { ok: false, reason: "unsupported-effect-condition", index };
      if (step.op === "modify-power-target" && step.condition && !evaluateEffectCondition(step.condition, context)) continue;
      if (step.op === "conditional-draw-then-discard" && !evaluateEffectCondition(step.condition, context)) continue;
      let valid = false;
      try { valid = handler.validate(step, context) === true; } catch { valid = false; }
      if (!valid) return { ok: false, reason: "invalid-effect", index };
    }
    return { ok: true };
  }
  function cloneEffectState(value, forward = new WeakMap(), reverse = new WeakMap(), trackMutable = true) {
    if (!value || typeof value !== "object") return value;
    if (forward.has(value)) return forward.get(value);
    const trackOriginal = trackMutable && !Object.isFrozen(value);
    const copy = Array.isArray(value) ? [] : {};
    forward.set(value, copy);
    if (trackOriginal) reverse.set(copy, value);
    for (const key of Object.keys(value)) copy[key] = cloneEffectState(value[key], forward, reverse, trackOriginal);
    return copy;
  }
  function commitEffectState(target, draft, reverse, seen = new WeakSet()) {
    if (!target || !draft || typeof target !== "object" || typeof draft !== "object" || seen.has(target)) return;
    seen.add(target);
    if (Array.isArray(target) && Array.isArray(draft)) {
      const values = draft.map(value => {
        if (!value || typeof value !== "object") return value;
        const original = reverse.get(value);
        if (!original) return cloneEffectState(value);
        commitEffectState(original, value, reverse, seen); return original;
      });
      target.splice(0, target.length, ...values); return;
    }
    for (const key of Object.keys(target)) if (!Object.hasOwn(draft, key)) delete target[key];
    for (const key of Object.keys(draft)) {
      const value = draft[key], original = value && typeof value === "object" ? reverse.get(value) : null;
      if (original) { commitEffectState(original, value, reverse, seen); target[key] = original; }
      else target[key] = value && typeof value === "object" ? cloneEffectState(value) : value;
    }
  }
  function resolveEffectProgram(program, handlers, context = {}, beforeEffects = null) {
    const validation = validateEffectProgram(program, handlers, context);
    if (!validation.ok) return { ...validation, applied: 0 };
    const reverse = new WeakMap(), events = [], emitEvent = context.emitEvent, draft = cloneEffectState(context, new WeakMap(), reverse);
    if (typeof emitEvent === "function") draft.emitEvent = event => events.push(event);
    if (beforeEffects) {
      try { if (beforeEffects(draft) === false) return { ok: false, reason: "cost-payment-rejected", applied: 0 }; } catch { return { ok: false, reason: "cost-payment-failed", applied: 0 }; }
      const postCostValidation = validateEffectProgram(program, handlers, draft);
      if (!postCostValidation.ok) return { ...postCostValidation, applied: 0 };
    }
    const resumeIndex=Number.isInteger(context.effectResumeIndex)&&context.effectResumeIndex>=0?context.effectResumeIndex:0;
    const results=Array.isArray(context.effectPriorResults)?cloneEffectState(context.effectPriorResults):[];
    try {
      for (let index=resumeIndex;index<program.length;index++) {
        const step=program[index];
        draft.effectIndex=index;draft.priorEffectResults=results;draft.currentEffectStep=step;
        if (step.ifPreviousEffectSucceeded !== undefined && !results[step.ifPreviousEffectSucceeded]) { results.push(null); continue; }
        if(step.ifPreviousEffectResult!==undefined){
          const dependency=step.ifPreviousEffectResult,value=results[dependency.effectIndex]?.[dependency.property];
          if(!(dependency.predicate==="nonempty-string"&&typeof value==="string"&&value.length>0)){results.push(null);continue;}
          let valid=false;try{valid=handlers[step.op].validate(step,draft)===true}catch{valid=false;}
          if(!valid)return{ok:false,reason:"invalid-effect",index,applied:0,results};
        }
        if (step.op === "modify-power-target" && step.condition && !evaluateEffectCondition(step.condition, draft)) { results.push(null); continue; }
        if (step.op === "conditional-draw-then-discard" && !evaluateEffectCondition(step.condition, draft)) { results.push(null); continue; }
        if (step.op === "draw" && step.condition && !evaluateEffectCondition(step.condition, draft)) { results.push(null); continue; }
        const result = handlers[step.op].apply(step, draft);
        if (result === false) return { ok: false, reason: "effect-handler-rejected", applied: 0, results };
        if(result?.suspendEffectChoice===true){const continuation={effectIndex:index,priorEffectResults:cloneEffectState(results)};commitEffectState(context,draft,reverse);if(typeof emitEvent==="function"){context.emitEvent=emitEvent;for(const event of events)context.emitEvent(event);}return{ok:true,applied:index,suspended:true,continuation,results};}
        results.push(result);
      }
    } catch {
      return { ok: false, reason: "effect-handler-failed", applied: 0, results };
    }
    commitEffectState(context, draft, reverse);
    if (typeof emitEvent === "function") { context.emitEvent = emitEvent; for (const event of events) context.emitEvent(event); }
    const deckOut = draft.effectDeckOut ? { ...draft.effectDeckOut } : null;
    if (deckOut && typeof context.onEffectDeckOut === "function") context.onEffectDeckOut(deckOut);
    return { ok: true, applied: results.length, results, ...(deckOut ? { deckOut } : {}) };
  }
  function parseAbilityLocation(raw) {
    const header=String(raw||"").match(/^(?:\(([^)]*)\)|\[([^\]]*)\])\s*:?\s*/);
    if(!header)return [];
    const text=(header[1]||header[2]).trim().toUpperCase(),locations=[];
    if(!/^(?:VC\/RC|VC|RC|GC|SC|DROP|SOUL|HAND|BIND|DAMAGE(?: ZONE)?|ORDER ZONE|VC\/G ZONE|G ZONE)$/.test(text))return locations;
    if(text==="VC"||text==="VC/RC")locations.push("vanguard");
    if(text==="VC/G ZONE")locations.push("vanguard","g-zone");if(text==="G ZONE")locations.push("g-zone");
    if(text==="RC"||text==="VC/RC")locations.push("rear-guard");
    if(text==="GC")locations.push("guardian");
    if(text==="ORDER ZONE")locations.push("order");
    if(text==="DAMAGE"||text==="DAMAGE ZONE")locations.push("damage");
    if(text==="HAND")locations.push("hand");
    if(text==="SC"||text==="SOUL")locations.push("soul");
    return locations;
  }
  function compileAutoTrigger(raw) {
    const text=String(raw||"").replace(/^(?:\([^)]*\)|\[[^\]]*\])\s*:?\s*/,"").replace(/^(?:\[[^\]]+\]\s*)+/,"");
    const result=(eventType,subject,circles=[])=>({status:"recognized-trigger",eventType,subject,circles});
    if(/^when (?:this card )?(?:is )?discarded(?: from hand)? for the cost of calling a G guardian\b/i.test(text))return {...result("card.discarded","source"),sourceLocation:"hand",destinationLocation:"drop",discardReason:"g-guardian-cost"};
    if(/^Blaze\.?$/i.test(text))return{...result("attack.step-started","controller"),turnRelation:"controller"};const blaze=text.match(/^Blaze \(At the beginning of (?:your (?:first|each)|each of your) attack, if the number of rear-guards you have is greater than your opponent[’']s, your vanguard becomes blazing until end of turn\.\)$/i);if(blaze)return{...result("attack.step-started","controller"),turnRelation:"controller",...(/beginning of your first attack/i.test(text)?{firstAttackOnly:true}:{})};
    if(/^Engorge\.?$/i.test(text)||/^Engorge \(When this unit attacks, you may retire one or more of your other rear-guards\. If you do, it is engorged until end of turn\.\)$/i.test(text))return result("unit.attacked","source");
    if(/^when(?:ever)? this unit becomes engorged\b/i.test(text))return result("unit.became_engorged","source");
    if(/^when(?:ever)? this unit (?:becomes? )?legion\b/i.test(text))return result("unit.legioned","source");
    if(/^when(?:ever)? your vanguard (?:becomes? )?legion\b/i.test(text))return result("unit.legioned","vanguard");
    const revelation=text.match(/^Revelation - (VC\/RC|VC|RC)(?:\s*\(When this unit is placed on the specified circle, look at the top card of your deck, and you may put that card into your soul\. If you do, rest one of your rear-guards\.\))?\.?$/i);if(revelation){const circles=revelation[1].toUpperCase()==="VC"?["vanguard"]:revelation[1].toUpperCase()==="RC"?["rear-guard"]:["vanguard","rear-guard"];return result("card.placed","source",circles)}
    if(/^Hollow\.?$/i.test(text))return result("card.placed","source",["rear-guard"]);const hollow=text.match(/^Hollow \(When this unit is placed on RC, you may have (?:this unit|it) become hollowed\. If you do, retire it at the end of turn\.?\)$/i);if(hollow)return result("card.placed","source",["rear-guard"]);
    if(/^Afterimage\.?$/i.test(text))return{...result("card.moved","any"),sourceLocation:"bind",destinationLocation:"hand",movedCardOwnerRelation:"opponent"};const afterimage=text.match(/^Afterimage \(When your opponent puts a bound card into (?:his or her|their) hand, if your hand has six or less cards, you may return this unit to your hand\.?\)$/i);if(afterimage)return{...result("card.moved","any"),sourceLocation:"bind",destinationLocation:"hand",movedCardOwnerRelation:"opponent"};
    if(/^Charge\.?$/i.test(text))return{...result("card.placed","source",["rear-guard"]),effectPlacementOnly:true};if(/^Charge \((?:During the turn that this unit is placed on RC by an effect, (?:it becomes in Charge, and put it on the bottom of you deck at the end of the battle in which it participated\.|you may have this unit become in Charge\. If you do, put it on the bottom of your deck at the end of a battle in which it participated\.)|When this unit is placed on RC due to an effect, you may have (?:this unit|it) become charging for that turn\. If you do, put it on the bottom of your deck at the end of its battle\.)\)$/i.test(text))return{...result("card.placed","source",["rear-guard"]),effectPlacementOnly:true};
    const placedHeader=String(raw||"").match(/^\[(VC|RC|VC\/RC)\]\s*:?\s*When placed\b/i);if(placedHeader){const circles=placedHeader[1].toUpperCase()==="VC"?["vanguard"]:placedHeader[1].toUpperCase()==="RC"?["rear-guard"]:["vanguard","rear-guard"];return {...result("card.placed","source",circles),...( /\bwhen placed from hand\b/i.test(String(raw||""))?{sourceLocation:"hand"}:{})}}
    if(/^\[GC\]\s*:?[\s]*When placed\b/i.test(String(raw||"")))return result("card.placed","source",["guardian"]);
    if(/^at the end of the battle this unit boosted\b/i.test(text))return result("battle.close-step","booster");
    const ridePhase=text.match(/\bat the beginning of your ride phase\b/i);if(ridePhase)return {...result("phase.changed","controller"),requiredPhase:"ride",turnRelation:"controller"};const mainPhase=text.match(/\bat the beginning of your main phase\b/i);if(mainPhase)return {...result("phase.changed","controller"),requiredPhase:"main",turnRelation:"controller"};if(/\bwhen this card is revealed during your damage check\b/i.test(text))return result("damage.checked","event-subject");
    const normalUnitDriveCheck=text.match(/^(?:Generation Break \d+(?:\s*\([^)]*\))?:\s*)?(?:\[[^\]]+\]\s*)*when your drive check reveals a normal unit\b/i);if(normalUnitDriveCheck){const abilityless=/\bwith no (?:CONT,?\s*)?ACT,?\s*or AUTO abilities\b/i.test(text),sourceAttack=/\bduring the battle this unit attacked\b/i.test(text);return{...result("drive.checked",sourceAttack?"source":"controller"),checkKind:"drive",checkedCardTriggerType:"",...(abilityless?{checkedCardHasNoAbilities:true}:{}),...(sourceAttack?{requiresBattleSourceMatch:true}:{})}}
    const triggerUnitDriveCheck=text.match(/^(?:\d+\s*\/\s*turn\s*:\s*)?when your drive check reveals (?:a )?trigger unit\b/i);if(triggerUnitDriveCheck)return{...result("drive.checked","controller"),checkKind:"drive",checkedCardHasTriggerUnit:true};
    const controllerVanguardDriveCheck=text.match(/^when your vanguards? drive check reveals a grade (\d+) [«<]([^»>]+)[»>]/i);if(controllerVanguardDriveCheck)return{...result("drive.checked","controller"),checkKind:"drive",checkSourceLocation:"vanguard",revealedGrade:Number(controllerVanguardDriveCheck[1]),revealedClan:controllerVanguardDriveCheck[2]};
    const vanguardDriveCheck=text.match(/^when this unit[’']s drive check reveals (?:a )?(?:grade (\d+) )?[«<]([^»>]+)[»>]/i);if(vanguardDriveCheck)return{...result("drive.checked","source"),checkKind:"drive",revealedGrade:vanguardDriveCheck[1]?Number(vanguardDriveCheck[1]):null,revealedClan:vanguardDriveCheck[2]};
    const driveCheckFront=text.match(/^(?:\d+\/turn:\s*)?when your drive check reveals a front trigger\b/i);if(driveCheckFront)return{...result("drive.checked","controller"),checkKind:"drive",revealedTrigger:"front"};
    const driveCheckHeal=text.match(/^(?:\d+\/turn:\s*)?when your drive check reveals a heal trigger\b/i);if(driveCheckHeal)return{...result("drive.checked","controller"),checkKind:"drive",revealedTrigger:"heal",turnRelation:"controller"};
    if(/^Success\s+\d+\s*(?:\(When your rear-guards power becomes \d+ or greater, this unit becomes successful until end of turn\.\))?\.?$/i.test(text))return{...result("characteristic.changed","controller"),turnRelation:"controller"};
    const turnEnd=text.match(/\bat the end of (your|your opponent.{0,2}s) turn\b/i)||text.match(/\bwhen (your|your opponent.{0,2}s) turn ends\b/i);if(turnEnd){const relation=/opponent/i.test(turnEnd[1])?"opponent":"controller";return {...result("turn.ended",relation==="opponent"?"any":"controller"),turnRelation:relation}}
    const turnStart=text.match(/\bat the beginning of (your|your opponent.{0,2}s) turn\b/i)||text.match(/\bwhen (your|your opponent.{0,2}s) turn begins\b/i);if(turnStart){const relation=/opponent/i.test(turnStart[1])?"opponent":"controller";return {...result("turn.started",relation==="opponent"?"any":"controller"),turnRelation:relation}}
    const orderZoneUnitAttacked=/^1\s*\/\s*turn\s*:\s*when your unit is attacked, choose one of your rear-guards not being attacked, move it to GC, and it gets "\[CONT\]: when this unit would be retired from GC, bind it instead of retiring\." until end of that battle\.$/i.test(text);if(orderZoneUnitAttacked)return {...result("attack.declared","event-subject"),subjectControllerRelation:"source-controller",turnRelation:"opponent",requiredPhase:"battle",requiredTimingWindow:"attack-declared"};
    const attacked=text.match(/\bwhen(?:ever)?\s+(this unit|this card|your vanguard|another unit|a unit|your unit|any unit)\s+(?:is\s+)?attacked\b/i);if(attacked){const phrase=attacked[1].toLowerCase(),subject=/^this (?:unit|card)$/.test(phrase)?"event-subject":phrase==="your vanguard"?"vanguard":/^another unit$/.test(phrase)?"any":"any";return {...result("attack.declared",subject),...(phrase==="your unit"?{subjectControllerRelation:"source-controller",turnRelation:"opponent"}:{}),excludeSourceAsSubject:/^another unit$/.test(phrase),requiresUnboostedAttacker:/^this (?:unit|card)$/.test(phrase)&&/\bwithout being boosted\b/i.test(text)}}
    const standSelf=text.match(/\bwhen(?:ever)?\s+(this unit|this card)\s+(?:is\s+)?(?:stood|stands?)\b/i);if(standSelf)return result("unit.stood","event-subject");    const drawSelf=text.match(/\bwhen(?:ever)?\s+(this unit|this card)\s+(?:is\s+)?drawn\b/i);if(drawSelf)return result("card.drawn","event-subject");if(/\bwhen(?:ever)?\s+you\s+draws?\s+(?:a|one|\d+)?\s*cards?\b/i.test(text))return result("card.drawn","controller");if(/\bwhen(?:ever)?\s+a player\s+draws?\s+(?:a|one|\d+)?\s*cards?\b/i.test(text))return result("card.drawn","any");
    if(/^(?:Generation Break \d+(?:\s*\([^)]*\))?:\s*)?when this unit intercepts\b/i.test(text))return {...result("card.placed","source",["guardian"]),sourceLocation:"rear-guard"};
    if(/\bwhen(?:ever)?\s+your grade \d+ or greater vanguard with ["“][^"”]+["”] in its card name attacks?\b/i.test(text))return result("unit.attacked","vanguard");
    if(/\bwhen(?:ever)?\s+your vanguard\s+attacks?\b/i.test(text))return result("unit.attacked","vanguard");
    if(/\bwhen(?:ever)?\s+(?:this unit|this card)\s+attacks?\b/i.test(text)){const target=text.match(/\battacks?\s+(?:a|an|the)\s+(vanguard|rear[- ]guard)\b/i)?.[1];return {...result("unit.attacked","source"),targetLocation:target?/rear/i.test(target)?"rear-guard":"vanguard":null};}
    const boostedBy=text.match(/\bwhen(?:ever)?\s+(?:this unit|this card)\s+(?:is\s+)?boosted by (?:a |an )?[«]([^»]+)[»]/i);if(boostedBy)return {...result("unit.boosted","boosted-unit"),boosterClan:boostedBy[1]};const boostedByRace=text.match(/\bwhen(?:ever)?\s+(?:this unit|this card)\s+(?:is\s+)?boosted by (?:a |an )?[<]([^>]+)[>]/i);if(boostedByRace)return {...result("unit.boosted","boosted-unit"),boosterRace:boostedByRace[1]};const boostedByName=text.match(/\bwhen(?:ever)?\s+(?:this unit|this card)\s+(?:is\s+)?boosted by (?:a |an )?unit with ["“]([^"”]+)["”] in its card name/i);if(boostedByName)return {...result("unit.boosted","boosted-unit"),boosterCardNameContains:boostedByName[1]};const boostedByPower=text.match(/\bwhen(?:ever)?\s+(?:this unit|this card)\s+(?:is\s+)?boosted by (?:a |an )?unit with power of (\d+) or greater/i);if(boostedByPower)return {...result("unit.boosted","boosted-unit"),boosterPowerAtLeast:Number(boostedByPower[1])};
    const namedBoost=text.match(/\bwhen(?:ever)?\s+(?:this unit|this card)\s+boosts?\s+(?:(?:a|an)\s+)?(?:unit|card) named ["“]([^"”]+)["”]/i)||text.match(/\bwhen(?:ever)?\s+(?:this unit|this card)\s+boosts?\s+["“]([^"”]+)["”]/i);
    if(namedBoost)return {...result("unit.boosted","source"),boostedUnitName:namedBoost[1]};
    const limitBreakBoost=text.match(/\bwhen(?:ever)?\s+(?:this unit|this card)\s+boosts?\s+(?:a|an)\s+[«]([^»]+)[»]\s+with Limit Break\s+(\d+)\b/i);
    if(limitBreakBoost)return {...result("unit.boosted","source"),boostedUnitClan:limitBreakBoost[1],boostedUnitLimitBreak:Number(limitBreakBoost[2])};
    const namedSubstringBoost=text.match(/\bwhen(?:ever)?\s+(?:this unit|this card)\s+boosts?\s+(?:a|an)\s+(?:unit|card) with ["“]([^"”]+)["”] in its card name/i);
    if(namedSubstringBoost)return {...result("unit.boosted","source"),boostedUnitNameContains:namedSubstringBoost[1]};
    const boostGrade=text.match(/\bwhen(?:ever)?\s+(?:this unit|this card)\s+boosts?\s+a grade (\d+) or greater unit\b/i);
    if(boostGrade)return {...result("unit.boosted","source"),boostedUnitGradeAtLeast:Number(boostGrade[1])};
    if(/\bwhen(?:ever)?\s+(?:this unit|this card)\s+boosts?\b/i.test(text)){const target=text.match(/\bboosts?\s+(?:a|an|the)\s+(vanguard|rear[- ]guard)\b/i)?.[1];return {...result("unit.boosted","source"),targetLocation:target?/rear/i.test(target)?"rear-guard":"vanguard":null}}
    if(/^Harmony(?:\s*\(When (?:another of your units is placed on the same column as this unit, both units are in Harmony state until end of turn\.|your other unit is placed in the same column as this unit, both units become in harmony until end of turn\.?))?\)?\.?$/i.test(text))return result("card.placed","any");
    if(/\bwhen(?:ever)?\s+this unit becomes in harmony(?: state)?\b/i.test(text))return result("unit.became_harmony","source");
    const rideByClan=text.match(/^when another [<«]([^>»]+)[>»] rides this unit, you may call this card to RC\.$/i);if(rideByClan)return {...result("card.ridden","ridden-unit"),riderClan:rideByClan[1]};
    const rideExceptNamed=text.match(/^when a [<«]([^>»]+)[>»] other than a card named ["“]([^"”]+)["”] rides this unit, you may call this card to RC\.$/i);if(rideExceptNamed)return {...result("card.ridden","ridden-unit"),riderClan:rideExceptNamed[1],excludedRiderName:rideExceptNamed[2]};
    if(/^forerunner\b/i.test(text))return result("card.ridden","event-subject");
    if(/\bwhen(?:ever)?\s+(?:an|the) attack hits?[^.]*\bthis unit boosted\b/i.test(text))return result("attack.hit","booster");
    if(/\bwhen(?:ever)?\s+its attack hits?\b/i.test(text))return result("attack.hit","source");
    const sourceHitTarget=text.match(/\bwhen(?:ever)?\s+(?:this unit|this card)(?:\x27s|\u2019s) attack hits?\s+(?:a |an |the )?(vanguard|rear[- ]guard)\b/i);if(sourceHitTarget)return {...result("attack.hit","source"),targetLocation:/rear/i.test(sourceHitTarget[1])?"rear-guard":"vanguard"};
    if(/\bwhen(?:ever)?\s+this card\s+(?:is\s+)?put into (?:(?:your|the) )?Order Zone\b/i.test(text))return result("card.placed","source",["order"]);
    if(/\bwhen(?:ever)?\s+(?:this unit|this card)(?:\x27s|\u2019s)? attack hits?\b|\bwhen(?:ever)?\s+(?:this unit|this card) hits?\b/i.test(text))return result("attack.hit","source");
    if(/\bwhen(?:ever)?\s+(?:another unit|a unit)\s+(?:is\s+)?placed\s+on\s+\(?\s*VC\b[^.]*\bby riding this unit\b/i.test(text))return result("card.ridden","event-target",["vanguard"]);
    if(/\bwhen(?:ever)?\s+rode upon\b/i.test(text)||/\bwhen(?:ever)?\s+(?:this unit|this card)\s+(?:is\s+)?(?:rode|ridden) upon\b/i.test(text))return result("card.ridden","event-subject",["vanguard"]);
    const guardianPut=text.match(/\bwhen(?:ever)?\s+(this unit|this card)\s+(?:is\s+)?put\s+(?:on|into)\s+(?:your\s+)?(?:GC|guardian circle)(?:\s+(from hand))?\b/i);if(guardianPut)return {...result("card.placed","source",["guardian"]),sourceLocation:guardianPut[2]?"hand":null};
    if(/^when retired from GC\b/i.test(text))return {...result("card.retired","source"),sourceLocation:"guardian",destinationLocation:"drop"};
    const placement=text.match(/\bwhen(?:ever)?\s+(this unit|this card|your vanguard|another unit|a unit|any unit)\s+(?:is\s+)?(?:placed|called)\s+(?:on|onto)\s+([^,.;]+)/i);
    if(placement){const place=placement[2],circles=[];if(/\bVC\b|vanguard circle/i.test(place))circles.push("vanguard");if(/\bRC\b|rear[- ]guard circle/i.test(place))circles.push("rear-guard");if(/\bGC\b|guardian circle/i.test(place))circles.push("guardian");const sameSourceCircle=/\b(?:this unit|this card)(?:\x27|’)?s (?:circle|VC|RC)\b|\b(?:the )?same circle as this (?:unit|card)\b/i.test(place),subject=/^this (?:unit|card)$/i.test(placement[1])?"source":/^your vanguard$/i.test(placement[1])?"vanguard":"any";if(circles.length||sameSourceCircle)return {...result("card.placed",subject,circles),sameSourceCircle,excludeSourceAsSubject:/^another unit$/i.test(placement[1]),sourceLocation:/\bfrom (?:your )?hand\b/i.test(place)?"hand":/\bfrom (?:your )?deck\b/i.test(place)?"deck":null}}
    if(/^when retired from GC\b/i.test(text))return {...result("card.retired","source"),sourceLocation:"guardian",destinationLocation:"drop"};
    const movementRules = [
      [/\bwhen(?:ever)?\s+(this unit|this card|another unit|another card|a unit|a card|another rear-guard|a rear-guard)\s+(?:is\s+)?retired\b/i, "card.retired", "drop"],
      [/\bwhen(?:ever)?\s+(this unit|this card|another unit|another card|a unit|a card|another rear-guard|a rear-guard)\s+(?:is\s+)?bound\b/i, "card.bound", "bind"],
      [/\bwhen(?:ever)?\s+(this unit|this card|another unit|another card|a unit|a card|another rear-guard|a rear-guard)\s+(?:is\s+)?discarded\b/i, "card.discarded", "drop"],
      [/\bwhen(?:ever)?\s+this (?:unit|card)\s+(?:is\s+)?(?:put|moved|placed)\s+(?:into|to)\s+(?:the )?drop zone\b/i, "card.moved", "drop"],
      [/\bwhen(?:ever)?\s+this (?:unit|card)\s+(?:is\s+)?(?:put|moved|placed)\s+(?:into|to)\s+(?:your )?soul\b/i, "card.moved", "soul"],
      [/\bwhen(?:ever)?\s+this (?:unit|card)\s+(?:is\s+)?returned\s+to\s+(?:your )?hand\b/i, "card.moved", "hand"],
      [/\bwhen(?:ever)?\s+this (?:unit|card)\s+(?:is\s+)?returned\s+to\s+(?:your )?(?:the )?(?:top of the |bottom of the )?deck\b/i, "card.moved", "deck"],
      [/\bwhen(?:ever)?\s+this (?:unit|card)\s+(?:is\s+)?(?:put|moved|placed)\s+(?:into|to)\s+(?:your )?(?:the )?deck\b/i, "card.moved", "deck"],
    ];
    for (const [pattern, eventType, destinationLocation] of movementRules) {
      const movementMatch=text.match(pattern);if(!movementMatch)continue;
      const from = text.match(/\bfrom\s+(?:(?:your|the|a|an) )?(hand|soul|deck|damage zone|bind zone|drop zone|guardian circle|GC|rear-guard circle|RC|vanguard circle|VC)\b/i)?.[1];
      const sourceLocation = from ? (/rear-guard circle|\bRC\b/i.test(from) ? "rear-guard" : /vanguard circle|\bVC\b/i.test(from) ? "vanguard" : /guardian circle|\bGC\b/i.test(from) ? "guardian" : from.toLowerCase().replace(/ zone$/, "")) : null;
      const phrase=String(movementMatch[1]||"this unit").toLowerCase(),subject=phrase==="this unit"||phrase==="this card"?"source":"any";
      const discardReason=/discarded(?: from hand)? for the cost of calling a g guardian/i.test(text)?"g-guardian-cost":null;
      if(discardReason)return { ...result(eventType, subject), destinationLocation, sourceLocation, excludeSourceAsSubject:/^another /.test(phrase), requiredPhase:/during your ride phase/i.test(text)?"ride":null, discardReason };
      return { ...result(eventType, subject), destinationLocation, sourceLocation, excludeSourceAsSubject:/^another /.test(phrase), requiredPhase:/\bduring your ride phase\b/i.test(text)?"ride":null };
    }
    return {status:"needs-review",eventType:null,subject:null,circles:[]};
  }
  function parseAbilityCosts(raw) {
    // This phrase is a condition about Energy Blast already paid for card
    // abilities during the turn, not a cost paid to activate this AUTO.
    const text = String(raw || ""), costText=text
      .replace(/\bwhile (?:you are )?paying the cost for \[?Stride\]?/gi," ")
      .replace(/\bif you Energy Blast \d+ or more at the same time for the cost of your card[’']s ability this turn\b/gi," ");
    const explicit = [...costText.matchAll(/\bCOST\s*\[([^\]]+)\]|\[((?:CB|SB|E\s*BLAST|Counter[- ]Blast|Soul[- ]Blast|Energy[- ]Blast|discard|choose (?:a|one) (?:card|«[^»]+»|<[^>]+>) from (?:your )?hand[^\]]*discard it|choose one of your (?:other )?rear-guards?, and retire it|rest this unit|put this (?:unit|card) into (?:your )?soul|turn this (?:unit|card) from face up to face down)[^\]]*)\]/gi)];
    const mentionsCost = /\bCOST\b|\b(?:CB|SB|E\s*BLAST|Counter[- ]Blast|Soul[- ]Blast|Energy[- ]Blast|discard|retire this unit|choose one of your (?:other )?rear-guards?, and retire it|rest this unit|put this unit into your soul|turn this (?:unit|card) from face up to face down)\b/i.test(costText);
    if (!explicit.length) return { status: mentionsCost ? "needs-review" : "no-cost", costs: [] };
    const clause = explicit.map(match => match[1] || match[2]).join(" & ");
    // Preserve explicit alternative cost branches. Only split top-level `or`
    // clauses here; each branch must independently parse as a complete cost.
    if (/\beither\b|\s+or\s+(?!greater\b|more\b)/i.test(clause)) {
      const branches = clause.split(/\s+or\s+(?!greater\b|more\b)/i).map(value => value.trim());
      if (branches.length < 2 || branches.some(value => /\beither\b/i.test(value))) return { status: "needs-review", costs: [] };
      const costAlternatives = branches.map(branch => {
        const parsed = [];
        let rest = branch;
        for (const [type, pattern] of [
          ["counter-blast", /(?:CB|Counter[- ]Blast)\s*\(?\s*(\d+)/gi],
          ["energy-blast", /(?:E\s*Blast|Energy[- ]Blast)\s*\(?\s*(\d+)/gi],
          ["soul-blast", /(?:SB|Soul[- ]Blast)\s*\(?\s*(\d+)/gi]
        ]) {
          for (const match of branch.matchAll(pattern)) parsed.push({ type, count: Number(match[1]) });
          rest = rest.replace(pattern, " ");
        }
        const residue = rest.replace(/[\s&+(),.;:[\]0-9-]/g, "").toLowerCase();
        return residue || !parsed.length ? null : parsed;
      });
      if (costAlternatives.some(branch => !branch)) return { status: "needs-review", costs: [] };
      return { status: "supported-cost-alternatives", costs: [], costAlternatives };
    }
    const costs = [];
    const patterns = [
      ["counter-blast", /(?:CB|Counter[- ]Blast)\s*\(?\s*(\d+)/gi],
      ["soul-blast", /(?:SB|Soul[- ]Blast)\s*\(?\s*(\d+)/gi],
      ["energy-blast", /(?:E\s*Blast|Energy[- ]Blast)\s*\(?\s*(\d+)/gi],
      ["source-retire", /retire\s+this\s+(?:unit|card)/gi],
      ["source-discard", /discard\s+this\s+(?:unit|card)/gi],
      ["discard", /discard(?:ing)?\s+(?:a|one|(\d+))\s+cards?(?:\s+from\s+(?:your\s+)?hand)?/gi],
      ["discard", /choose\s+(?:a|one)\s+card\s+from\s+(?:your\s+)?hand,?\s+and\s+discard\s+it/gi],
      ["source-to-soul", /put\s+this\s+(?:unit|card)\s+into\s+(?:your\s+)?soul/gi],
      ["source-to-bottom-deck", /put\s+this\s+(?:unit|card)\s+on\s+(?:the\s+)?bottom\s+of\s+(?:your\s+)?deck/gi],
      ["source-turn-face-down", /turn\s+this\s+(?:unit|card)\s+from\s+face\s+up\s+to\s+face\s+down/gi]
    ];
    let remainder = clause;
    const clanCounterBlast = /(?:CB|Counter[- ]Blast)\s*\(?\s*(\d+)\s*-\s*(?:«([^»]+)»|<([^>]+)>)/gi;
    for (const match of clause.matchAll(clanCounterBlast)) costs.push({ type: "counter-blast", count: Number(match[1]), filter: { clan: String(match[2] || match[3]).trim() } });
    remainder = remainder.replace(clanCounterBlast, " ");
    for (const match of clause.matchAll(/reveal\s+a\s+grade\s+(\d+)\s+card\s+from\s+(?:your\s+)?hand/gi)) costs.push({type:"reveal-grade-from-hand",count:1,grade:Number(match[1])});
    remainder=remainder.replace(/reveal\s+a\s+grade\s+\d+\s+card\s+from\s+(?:your\s+)?hand/gi," ");
    const clanDiscard=/choose\s+(?:a|one)\s+(?:«([^»]+)»|<([^>]+)>)\s+from\s+(?:your\s+)?hand,?\s+and\s+discard\s+it/gi;
    for(const match of clause.matchAll(clanDiscard)){costs.push({type:"discard",count:1,filter:{clan:String(match[1]||match[2]).trim()}})}
    remainder=remainder.replace(clanDiscard," ");
    const gradeSumDiscard=/choose\s+one\s+or\s+more\s+cards\s+from\s+(?:your\s+)?hand\s+with\s+the\s+sum\s+of\s+their\s+grades\s+being\s+(\d+)\s+or\s+greater,\s+and\s+discard\s+them/gi;
    for(const match of clause.matchAll(gradeSumDiscard))costs.push({type:"discard-grade-sum",minimumGrade:Number(match[1])});
    remainder=remainder.replace(gradeSumDiscard," ");
    const rearGuardRetire=/choose\s+one\s+of\s+your\s+(other\s+)?rear-guards?,\s+and\s+retire\s+it/gi;
    for(const match of clause.matchAll(rearGuardRetire))costs.push({type:"retire-rear-guard",count:1,targetFilter:{controller:"source-controller",zone:"rear-guard",...(match[1]?{excludeSource:true}:{})}});
    remainder=remainder.replace(rearGuardRetire," ");
    for (const [type, pattern] of patterns) {
      for (const match of remainder.matchAll(pattern)) costs.push({ type, count: Number(match[1] || 1) });
      remainder = remainder.replace(pattern, " ");
    }
    if (/rest this unit/i.test(remainder)) { costs.push({ type: "rest-source", count: 1 }); remainder = remainder.replace(/rest this unit/i, " "); }
    const residue = remainder.replace(/[\s&+(),.;:[\]0-9-]/g, "").toLowerCase();
    if (residue || !costs.length) return { status: "needs-review", costs: [] };
    const costPositionPatterns = [
      ["counter-blast", /(?:CB|Counter[- ]Blast)\s*\(?\s*\d+/gi], ["soul-blast", /(?:SB|Soul[- ]Blast)\s*\(?\s*\d+/gi],
      ["energy-blast", /(?:E\s*Blast|Energy[- ]Blast)\s*\(?\s*\d+/gi], ["reveal-grade-from-hand", /reveal\s+a\s+grade\s+\d+\s+card\s+from\s+(?:your\s+)?hand/gi],
      ["retire-rear-guard", /choose\s+one\s+of\s+your\s+(?:other\s+)?rear-guards?,\s+and\s+retire\s+it/gi],
      ["source-retire", /retire\s+this\s+(?:unit|card)/gi], ["source-discard", /discard\s+this\s+(?:unit|card)/gi],
      ["discard-grade-sum", /choose\s+one\s+or\s+more\s+cards\s+from\s+(?:your\s+)?hand\s+with\s+the\s+sum\s+of\s+their\s+grades\s+being\s+\d+\s+or\s+greater,\s+and\s+discard\s+them/gi],
      ["discard", /(?:choose\s+(?:a|one)\s+card\s+from\s+(?:your\s+)?hand,?\s+and\s+discard\s+it|discard(?:ing)?\s+(?:a|one|\d+)\s+cards?(?:\s+from\s+(?:your\s+)?hand)?)/gi],
      ["source-to-soul", /put\s+this\s+(?:unit|card)\s+into\s+(?:your\s+)?soul/gi],
      ["source-to-bottom-deck", /put\s+this\s+(?:unit|card)\s+on\s+(?:the\s+)?bottom\s+of\s+(?:your\s+)?deck/gi],
      ["source-turn-face-down", /turn\s+this\s+(?:unit|card)\s+from\s+face\s+up\s+to\s+face\s+down/gi],
      ["rest-source", /rest\s+this\s+unit/gi]
    ];
    const positions = new Map();
    for (const [type, pattern] of costPositionPatterns) positions.set(type, [...clause.matchAll(pattern)].map(match => match.index));
    const usedPosition = new Map();
    const orderedCosts = costs.map((cost, originalIndex) => {
      const index = usedPosition.get(cost.type) || 0;
      usedPosition.set(cost.type, index + 1);
      return { cost, originalIndex, position: positions.get(cost.type)?.[index] ?? Number.MAX_SAFE_INTEGER };
    }).sort((left, right) => left.position - right.position || left.originalIndex - right.originalIndex).map(entry => entry.cost);
    costs.splice(0, costs.length, ...orderedCosts);
    return { status: "supported-cost", costs };
  }
  function canPayAbilityCosts(ability, resources = {}) {
    if (!ability || ability.costStatus === "needs-review") return false;
    if (Array.isArray(ability.costAlternatives)) return ability.costAlternatives.some(costs => canPayAbilityCosts({ ...ability, costs, costAlternatives: undefined }, resources));
    const costs = ability.costs || [];
    for (const cost of costs) {
      if (cost.type === "counter-blast" && Number(resources.faceUpDamage || 0) < cost.count) return false;
      if (cost.type === "counter-blast" && cost.filter) {
        const cards = resources.faceUpDamageCards;
        if (!Array.isArray(cards) || typeof resources.cardDefinitionForInstance !== "function") return false;
        const matches = cards.filter(card => !card.faceDown && matchesTargetFilter(cost.filter, { ...resources,target:card,targetCard: resources.cardDefinitionForInstance(card),targetZone:"damage" }));
        if (matches.length < Number(cost.count)) return false;
      }
      if (cost.type === "soul-blast" && Number(resources.soulCount || 0) < cost.count) return false;
      if (cost.type === "energy-blast" && (resources.hasEnergyGenerator !== true || Number(resources.energy ?? 0) < Number(cost.count))) return false;
      if (cost.type === "discard") {
        if (Number(resources.discardableHand ?? resources.discardableHandCards?.length ?? 0) < cost.count) return false;
        if (cost.filter) {
          const cards = resources.discardableHandCards;
          if (!Array.isArray(cards) || typeof resources.cardDefinitionForInstance !== "function") return false;
          const matches = cards.filter(card => matchesTargetFilter(cost.filter, { ...resources,target:card,targetCard: resources.cardDefinitionForInstance(card),targetZone:cost.type==="soul-blast"?"soul":"hand" }));
          if (matches.length < Number(cost.count)) return false;
        }
      }
      if (cost.type === "return-filtered-drop-to-deck-bottom") {
        const cards = resources.dropCards;
        const actorPlayerId = resources.actorPlayerId || resources.player?.playerId || null;
        if (!Array.isArray(cards) || typeof resources.cardDefinitionForInstance !== "function") return false;
        const matches = cards.filter(card => card?.uid &&
          (!card.ownerPlayerId || !actorPlayerId || card.ownerPlayerId === actorPlayerId) &&
          (!card.controllerPlayerId || !actorPlayerId || card.controllerPlayerId === actorPlayerId) &&
          matchesTargetFilter(cost.filter || {}, { ...resources, target: card, targetCard: resources.cardDefinitionForInstance(card), targetZone: "drop" }));
        if (matches.length < Number(cost.count)) return false;
      }
      if (cost.type === "bind-same-name-from-drop") {
        const cards=resources.dropCards,actorPlayerId=resources.actorPlayerId||resources.player?.playerId||null;
        const source=Array.isArray(cards)?cards.find(card=>card?.uid===resources.sourceInstanceId):null;
        if(!source||typeof resources.cardDefinitionForInstance!=="function")return false;
        const sourceDefinition=resources.cardDefinitionForInstance(source);
        const matching=cards.filter(card=>card?.uid&&(!card.ownerPlayerId||!actorPlayerId||card.ownerPlayerId===actorPlayerId)&&(!card.controllerPlayerId||!actorPlayerId||card.controllerPlayerId===actorPlayerId)&&cardsShareName(sourceDefinition,resources.cardDefinitionForInstance(card),{leftLocation:"drop",rightLocation:"drop"}));
        if(matching.length<Number(cost.count))return false;
      }
      if (cost.type === "discard-grade-sum") {
        const minimumGrade = Number(cost.minimumGrade), cards = resources.discardableHandCards;
        if (!Number.isInteger(minimumGrade) || minimumGrade < 1 || !Array.isArray(cards) || typeof resources.cardDefinitionForInstance !== "function") return false;
        const used = new Set();
        let totalGrade = 0;
        for (const card of cards) {
          if (!card?.uid || used.has(card.uid) || card.uid === resources.sourceInstanceId) continue;
          used.add(card.uid);
          const grade = Number(resources.cardDefinitionForInstance(card)?.grade);
          if (!Number.isInteger(grade) || grade < 0) continue;
          totalGrade += grade;
          if (totalGrade >= minimumGrade) break;
        }
        if (totalGrade < minimumGrade) return false;
      }
      if (cost.type === "reveal-grade-from-hand" && Number(resources.revealableHandByGrade?.[cost.grade] || (cost.grade===3?resources.revealableGradeThreeHand:0) || 0) < cost.count) return false;
      if (cost.type === "source-discard" && resources.sourceCanDiscard !== true) return false;
      if (cost.type === "source-turn-face-down" && resources.sourceCanTurnFaceDown !== true) return false;
      if (cost.type === "rest-source" && resources.sourceRested) return false;
      if (cost.type === "source-to-soul" && resources.sourceCanMoveToSoul !== true) return false;
      if (cost.type === "source-to-bottom-deck" && resources.sourceCanMoveToBottomDeck !== true) return false;
      if (cost.type === "source-retire" && resources.sourceCanRetire !== true) return false;
      if (cost.type === "source-bind" && resources.sourceCanBind !== true) return false;
      if (cost.type === "source-bind-from-field-or-drop" && resources.sourceCanBindFromFieldOrDrop !== true) return false;
      if (cost.type === "bind-heal-from-drop" && Number(resources.bindableHealInDrop || 0) < cost.count) return false;
      if (cost.type === "retire-rear-guard") {
        const cards = resources.retirableRearGuards;
        if (!Array.isArray(cards)) return false;
        const eligible = cards.filter(card => card?.uid &&
          (!cost.targetFilter?.excludeSource || card.uid !== resources.sourceInstanceId) &&
          (!card.controllerPlayerId || !resources.actorPlayerId || card.controllerPlayerId === resources.actorPlayerId));
        if (eligible.length < Number(cost.count)) return false;
      }
    }
    return true;
  }
  function evaluateAutoCostPayment(ability,resources={},decision=null){
    if(!ability||ability.kind!=="AUTO")return{ok:false,reason:"not-auto-ability"};
    if(!Array.isArray(ability.costs))return{ok:false,reason:"invalid-cost-definition"};
    if(Array.isArray(ability.costAlternatives)){
      if(decision!==null&&typeof decision!=="boolean")return{ok:false,reason:"invalid-cost-decision"};
      if(decision===false)return{ok:true,payCost:false,applyEffects:false,reason:"cost-not-paid"};
      if(!canPayAbilityCosts(ability,resources))return{ok:true,payCost:false,applyEffects:false,reason:"unpayable-cost"};
      return{ok:true,payCost:true,applyEffects:true};
    }
    if(!ability.costs.length)return{ok:true,payCost:true,applyEffects:true};
    if(decision!==null&&typeof decision!=="boolean")return{ok:false,reason:"invalid-cost-decision"};
    if(decision===false)return{ok:true,payCost:false,applyEffects:false,reason:"cost-not-paid"};
    if(!canPayAbilityCosts(ability,resources))return{ok:true,payCost:false,applyEffects:false,reason:"unpayable-cost"};
    return{ok:true,payCost:true,applyEffects:true};
  }
  function printedNumberValue(value){const text=String(value||"").toLowerCase();if(/^\d+$/.test(text))return Number(text);return({one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10})[text]||0}
  function parseAbilityConditions(raw) {
    let remaining = String(raw || "").replace(/\bif you do\b(?!\s+not)/gi, " ").replace(/\bif you put (?:(?:that|a) )?card\b/gi," ").replace(/\bwhile (?:you are )?paying the cost for \[?Stride\]?\b/gi," ");
    const conditions = [];
    const interceptVanguardAttack=/\bwhen this unit intercepts during the battle that your vanguard (?:was|is) attacked\b/i;if(interceptVanguardAttack.test(remaining)){conditions.push({type:"controller-vanguard-is-attacked-unit"});remaining=remaining.replace(interceptVanguardAttack," ")}
    const backRowRearGuards=remaining.match(/\bif the number of rear-guards you have in your back row is (one|\d+) or less\b/i);if(backRowRearGuards){conditions.push({type:"controller-back-row-rear-guards-at-most",count:printedNumberValue(backRowRearGuards[1])});remaining=remaining.replace(backRowRearGuards[0]," ")}
    const backRowGradeRearGuards=remaining.match(/\bif you have (two|\d+) or more grade (one|\d+) or less back row rear-guards\b/i);if(backRowGradeRearGuards){conditions.push({type:"controller-back-row-grade-rear-guards-at-least",count:printedNumberValue(backRowGradeRearGuards[1]),maxGrade:printedNumberValue(backRowGradeRearGuards[2])});remaining=remaining.replace(backRowGradeRearGuards[0]," ")}
    const opponentRearGuards=remaining.match(/\bif your opponent has (two|\d+) or less rear-guards?\b/i);if(opponentRearGuards){conditions.push({type:"opponent-rear-guards-at-most",count:printedNumberValue(opponentRearGuards[1])});remaining=remaining.replace(opponentRearGuards[0]," ")}
    const controllerRearGuards=remaining.match(/\bif you have (one|two|three|four|five|six|seven|eight|nine|ten|\d+) or more rear-guards?\b/i);if(controllerRearGuards){conditions.push({type:"controller-rear-guards-at-least",count:printedNumberValue(controllerRearGuards[1])});remaining=remaining.replace(controllerRearGuards[0]," ")}
    const clanRearGuards=remaining.match(/\bif you have (four|\d+) or more other [«<]([^»>]+)[»>] rear-guards?\b/i);if(clanRearGuards){conditions.push({type:"controller-other-rear-guards-of-clan-at-least",count:printedNumberValue(clanRearGuards[1]),clan:clanRearGuards[2]});remaining=remaining.replace(clanRearGuards[0]," ")}
    const soulCount=remaining.match(/\bif your soul has (five|\d+) or more cards\b/i);if(soulCount){conditions.push({type:"controller-soul-count-at-least",count:printedNumberValue(soulCount[1])});remaining=remaining.replace(soulCount[0]," ")}
    const damageCount=remaining.match(/\bif your damage zone has (three|\d+) or more cards\b/i);if(damageCount){conditions.push({type:"controller-damage-count-at-least",count:printedNumberValue(damageCount[1])});remaining=remaining.replace(damageCount[0]," ")}
    if(/\bif your damage zone has more cards than your opponent\b/i.test(remaining)){conditions.push({type:"controller-damage-count-more-than-opponent"});remaining=remaining.replace(/\bif your damage zone has more cards than your opponent\b/i," ")}
    const setOrderCount=remaining.match(/\bif your order zone has (one|two|three|four|five|six|seven|eight|nine|ten|\d+) or more set orders?\b/i);if(setOrderCount){conditions.push({type:"controller-set-order-count-at-least",count:printedNumberValue(setOrderCount[1])});remaining=remaining.replace(setOrderCount[0]," ")}
    const orderCount=remaining.match(/\bif your order zone has (two|\d+) or more cards\b/i);if(orderCount){conditions.push({type:"all-order-zones-count-at-least",count:printedNumberValue(orderCount[1])});remaining=remaining.replace(orderCount[0]," ")}
    if(/\bif there is a locked card\b/i.test(remaining)){conditions.push({type:"any-field-card-is-locked"});remaining=remaining.replace(/\bif there is a locked card\b/i," ")}
    const namedGradeVanguard=remaining.match(/\bif you have a grade (\d+) or greater vanguard with ["“]([^"”]+)["”] in its card name(?=\s|,|\.)/i);if(namedGradeVanguard){conditions.push({type:"controller-vanguard-grade-at-least",count:Number(namedGradeVanguard[1])},{type:"controller-vanguard-name-contains",value:namedGradeVanguard[2]});remaining=remaining.replace(namedGradeVanguard[0]," ")}
    const limitBreak=remaining.match(/\bLimit Break\s+(\d+)\s*\(This ability is active if you have\s+(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+or more damage\)/i);
    if(limitBreak){const required=printedNumberValue(limitBreak[1]),threshold=printedNumberValue(limitBreak[2]);if(required>0&&required===threshold){conditions.push({type:"limit-break-active",count:required});remaining=remaining.replace(limitBreak[0]," ")}}
    else {const shorthandLimitBreak=remaining.match(/\bLimit Break\s+(\d+)\s*:/i);if(shorthandLimitBreak){const threshold=Number(shorthandLimitBreak[1]);if(threshold>0){conditions.push({type:"limit-break-active",count:threshold});remaining=remaining.replace(shorthandLimitBreak[0]," ")}}}
    if(/\bif your damage zone has no cards\b/i.test(remaining)){conditions.push({type:"damage-zone-empty"});remaining=remaining.replace(/\bif your damage zone has no cards\b/i," ")}
    remaining=remaining.replace(/\(Active if this battle is its second attack this turn or more\)/gi," ");const opponentAttacks=remaining.match(/\bif your opponent.{0,2}s attacking unit has attacked (\d+|one|two|three|four|five|six|seven|eight|nine|ten) or more times this turn\b/i);if(opponentAttacks){conditions.push({type:"opponent-attacking-unit-attacked-at-least",count:printedNumberValue(opponentAttacks[1])});remaining=remaining.replace(opponentAttacks[0]," ")}
    if(/\bplaced on RC from hand\b/i.test(remaining)){conditions.push({type:"source-placed-from-hand"});remaining=remaining.replace(/\bplaced on RC from hand\b/i," ")}
    const generationBreak=remaining.match(/\bGeneration Break\s+(\d+)\s+\(((?:This ability is )?active if you have\s+(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+or more\s+(?:face up G units|G units face up)(?:\s+in total)?\s+(?:on your (?:V?C|V)\s+(?:and\/or|or)\s+G zone|in total on your V?C\s+or G zone))\)/i);
    if(generationBreak){const threshold=Number(generationBreak[1]),stated=printedNumberValue(generationBreak[3]);if(threshold===stated){conditions.push({type:"generation-break",count:threshold});remaining=remaining.replace(generationBreak[0]," ")}}
    const controllerVanguardGrade=remaining.match(/\bif your vanguard is grade (\d+) or less\b/i);if(controllerVanguardGrade){conditions.push({type:"controller-vanguard-grade-at-most",count:Number(controllerVanguardGrade[1])});remaining=remaining.replace(controllerVanguardGrade[0]," ")}
    const controllerVanguardGradeAtLeast=remaining.match(/\bif your vanguard is grade (\d+) or greater\b/i);if(controllerVanguardGradeAtLeast){conditions.push({type:"controller-vanguard-grade-at-least",count:Number(controllerVanguardGradeAtLeast[1])});remaining=remaining.replace(controllerVanguardGradeAtLeast[0]," ")}
    if(/\bif your vanguard is Legion\b/i.test(remaining)){conditions.push({type:"controller-vanguard-is-legion"});remaining=remaining.replace(/\bif your vanguard is Legion\b/i," ")}
    const exactControllerVanguard=remaining.match(/\bif your vanguard is ["“]([^"”]+)["”]/i);if(exactControllerVanguard){conditions.push({type:"controller-vanguard-name-contains",value:exactControllerVanguard[1],exact:true});remaining=remaining.replace(exactControllerVanguard[0]," ")}
    const opponentVanguardGrade=remaining.match(/\bif your opponent[’']s vanguard is grade (\d+) or greater\b/i);
    const attackTargetGrade=remaining.match(/\bwhen this unit attacks a grade (\d+) or greater unit\b/i);if(attackTargetGrade){conditions.push({type:"attack-target-grade-at-least",count:Number(attackTargetGrade[1])});remaining=remaining.replace(attackTargetGrade[0]," ")}
    if(opponentVanguardGrade){conditions.push({type:"opponent-vanguard-grade-at-least",count:Number(opponentVanguardGrade[1])});remaining=remaining.replace(opponentVanguardGrade[0]," ")}
    const patterns = [
      [/\bif you went second\b/i, { type: "controller-went-second" }],
      [/\bif the number of rear-guards you have is (?:more|greater) than your opponent[’']s\b/i, { type: "controller-has-more-rear-guards-than-opponent" }],
      [/\b(?:if|and) you have more rear-guards than your opponent\b/i, { type: "controller-has-more-rear-guards-than-opponent" }],
      [/\bif the number of cards in your hand is greater than your opponent[’']s\b/i, { type: "controller-has-more-cards-in-hand-than-opponent" }],
      [/\bif the number of cards in your hand is less than your opponent[’']s\b/i, { type: "controller-has-fewer-cards-in-hand-than-opponent" }],
      [/\bif the number of cards in your hand is (\d+|one|two|three|four|five|six|seven|eight|nine|ten) or (?:more|greater)\b/i, { type: "controller-hand-size-at-least" }],
      [/\bif (?:the number of cards in your hand is|your hand has) (\d+|one|two|three|four|five|six|seven|eight|nine|ten) or less cards?\b/i, { type: "controller-hand-size-at-most" }],
      [/\bif the number of rear-guards your opponent has is two or less\b/i, { type: "opponent-rear-guards-at-most", count: 2 }],
      [/\b(?:during|on) your turn\b/i, { type: "controller-turn" }],
      [/\b(?:during|on) your opponent.{0,2}s turn\b/i, { type: "opponent-turn" }],
      [/\bif you have another unit in (?:the )?(?:center|middle) column\b/i, { type: "controller-has-center-column-rear-guard" }],
      [/\bif your opponent has no rear[- ]guards?\b/i, { type: "opponent-has-no-rear-guards" }],
      [/\bif you have no rear[- ]guards?\b/i, { type: "controller-has-no-rear-guards" }],
      [/\bif this (?:unit|card) is hollowed\b/i, { type: "source-is-hollowed" }],
      [/\bif the circle this unit is on has a protect marker\b/i, { type: "source-circle-has-protect-marker" }],
      [/\bif this (?:unit|card) is in harmony(?: state)?\b/i, { type: "source-is-in-harmony" }],
      [/\bif your vanguard is blazing\b/i, { type: "controller-vanguard-is-blazing" }],
      [/\bif this (?:card|unit) is face up\b/i, { type: "source-face-up" }],
      [/\bif you do not have any cards in your soul\b/i, { type: "controller-has-empty-soul" }],
      [/\bif you have a vanguard with ["“]([^"”]+)["”] in its card name\b/i, { type: "controller-vanguard-name-contains" }],
      [/\bif you have a card named ["“]([^"”]+)["”] in your soul\b/i, { type: "controller-soul-has-card-name" }],
      [/\bif you have an? [<«]([^>»]+)[>»] vanguard\b/i, null],
      [/\bif (?:this unit|this card) (?:was|is) boosted\b/i, { type: "source-was-boosted" }],
      [/\bif (?:this unit|it) attacks? a vanguard\b/i, { type: "attack-target-location", location: "vanguard" }]
    ];
    for (const [pattern, definition] of patterns) {
      const regex = new RegExp(pattern.source, pattern.flags.includes("g") ? pattern.flags : pattern.flags + "g");
      for (const match of [...remaining.matchAll(regex)]) {
        conditions.push(definition ? { ...definition, ...(definition.type === "controller-vanguard-name-contains" ? { value: match[1] } : {}) } : { type: "controller-vanguard-has-clan", value: match[1] });
        if(definition?.type==="controller-hand-size-at-least")conditions.at(-1).count=printedNumberValue(match[1]);
        if(definition?.type==="controller-hand-size-at-most")conditions.at(-1).count=printedNumberValue(match[1]);
        if(definition?.type==="controller-soul-has-card-name")conditions.at(-1).value=match[1];
        remaining = remaining.replace(match[0], " ");
      }
    }
    return { conditions, status: /\b(?:if|unless|while)\b/i.test(remaining) ? "needs-review" : "modeled" };
  }
  function evaluateAbilityConditions(ability, context = {}, depth = 0) {

    if (!ability || ability.conditionStatus === "needs-review" || depth > 4) return false;
    if (Number(ability.gb || 0) > Number(context.generationBreakCount || 0)) return false;
    for (const condition of ability.conditions || []) {
      if (condition.type === "any-of") {
        if (!Array.isArray(condition.conditions) || condition.conditions.length < 1 || condition.conditions.length > 8 ||
            !condition.conditions.some(child => evaluateAbilityConditions({ conditions: [child] }, context, depth + 1))) return false;
        continue;
      }
      if (condition.type === "order-played-this-turn" && context.orderPlayedThisTurn !== true) return false;
      if (condition.type === "damage-at-least" && Number(context.damageCount || 0) < condition.count) return false;
      if (condition.type === "total-attack-count-this-turn-at-least" && Number(context.totalAttackCountThisTurn ?? -1) < Number(condition.count)) return false;
      if (condition.type === "limit-break-active" && Number(context.damageCount || 0) < condition.count && context.vanguardLimitBreakActive !== true) return false;
      if (condition.type === "damage-zone-empty" && Number(context.damageCount || 0) !== 0) return false;
      if (condition.type === "opponent-attacking-unit-attacked-at-least" && Number(context.opponentAttackingUnitAttackCount || 0) < condition.count) return false;
      if (condition.type === "source-placed-from-hand" && context.eventPreviousLocation !== "hand") return false;
      if (condition.type === "source-power-at-least") {
        const power = Number(context.eventSourcePower);
        if (!Number.isFinite(power) || power < Number(condition.count)) return false;
      }
      if (condition.type === "generation-break" && Number(context.generationBreakCount || 0) < condition.count) return false;
      if (condition.type === "controller-went-second" && context.controllerWentSecond !== true) return false;
      if (condition.type === "controller-turn" && context.isControllerTurn !== true) return false;
      if (condition.type === "source-face-up" && context.sourceFaceUp !== true) return false;
      if (condition.type === "source-circle-has-protect-marker" && context.sourceCircleHasProtectMarker !== true) return false;
      if (condition.type === "source-circle-has-dragontree-marker" && context.sourceCircleHasDragontreeMarker !== true) return false;
      if (condition.type === "opponent-turn" && context.isOpponentTurn !== true) return false;
      if (condition.type === "opponent-vanguard-grade-at-least" && Number(context.opponentVanguardGrade ?? -1) < condition.count) return false;
      if (condition.type === "controller-vanguard-grade-lower-than-opponent" && !(Number.isFinite(Number(context.controllerVanguardGrade)) && Number.isFinite(Number(context.opponentVanguardGrade)) && Number(context.controllerVanguardGrade) < Number(context.opponentVanguardGrade))) return false;
      if (condition.type === "controller-vanguard-grade-at-most" && (Number(context.controllerVanguardGrade ?? Infinity) > condition.count || Number(context.controllerVanguardGrade ?? -1) < 0)) return false;
      if (condition.type === "controller-vanguard-grade-at-least" && Number(context.controllerVanguardGrade ?? -1) < condition.count) return false;
      if (condition.type === "controller-vanguard-grade-equals" && Number(context.controllerVanguardGrade ?? -1) !== Number(condition.count)) return false;
      if (condition.type === "controller-can-stride" && context.controllerCanStride !== true) return false;
      if (condition.type === "controller-has-no-imaginary-gift-this-fight" && context.controllerHasNoImaginaryGiftThisFight !== true) return false;
      if (condition.type === "controller-has-same-name-face-down-g-unit-in-g-zone" && context.controllerHasSameNameFaceDownGUnitInGZone !== true) return false;
      if (condition.type === "controller-has-no-other-rear-guard-with-source-name" && context.controllerHasNoOtherRearGuardWithSourceName !== true) return false;
      if (condition.type === "controller-vanguard-has-only-clan" && !vanguardHasOnlyClan(controllerVanguardClansFromContext(context), condition.value)) return false;
      if (condition.type === "controller-has-no-rear-guards" && Number(context.controllerRearGuards || 0) !== 0) return false;
      if (condition.type === "controller-rear-guards-at-least" && Number(context.controllerRearGuards ?? -1) < Number(condition.count || 0)) return false;
      if(condition.type==="controller-field-grade-clan-count-at-least"){
        const clan=String(condition.clan||"").trim().toLowerCase(),grade=Number(condition.grade),required=Number(condition.count);
        if(!clan||!Number.isInteger(grade)||grade<0||!positiveInteger(required)||!Array.isArray(context.controllerFieldCards))return false;
        const count=context.controllerFieldCards.filter(card=>card?.locked!==true&&["vanguard","rear-guard"].includes(String(card?.zone||""))&&Number(card?.grade)===grade&&contextCardClans(card,context).some(value=>String(value||"").trim().toLowerCase()===clan)).length;
        if(count<required)return false;
      }
      if(condition.type==="controller-field-other-card-name-contains-count-at-least"){
        const phrase=String(condition.name||"").trim().toLocaleLowerCase(),required=Number(condition.count);
        if(!phrase||!positiveInteger(required)||!context.sourceInstanceId||!Array.isArray(context.controllerFieldCards))return false;
        const count=context.controllerFieldCards.filter(card=>card?.uid!==context.sourceInstanceId&&card?.locked!==true&&card?.faceUp!==false&&["vanguard","rear-guard"].includes(String(card?.zone||""))&&Array.isArray(card?.names)&&card.names.some(name=>String(name||"").toLocaleLowerCase().includes(phrase))).length;
        if(count<required)return false;
      }
      if (condition.type === "controller-other-rear-guards-of-clan-at-least") {
        const clan=String(condition.clan||"").trim().toLowerCase();
        if(!clan||!Array.isArray(context.controllerRearGuardClans))return false;
        const count=context.controllerRearGuardClans.filter(card=>card?.uid!==context.sourceInstanceId&&contextCardClans(card,context).some(value=>String(value||"").trim().toLowerCase()===clan)).length;
        if(count<Number(condition.count||0))return false;
      }
      if (condition.type === "source-is-hollowed" && context.sourceHollowed !== true) return false;
      if (condition.type === "source-is-in-harmony" && context.sourceInHarmony !== true) return false;
      if (condition.type === "controller-vanguard-is-blazing" && context.controllerVanguardIsBlazing !== true) return false;
      if (condition.type === "controller-vanguard-is-legion" && context.controllerVanguardIsLegion !== true) return false;
      if (condition.type === "controller-field-has-clan-limit-break" && !(context.controllerFieldCards || []).some(card => card?.hasLimitBreak4 === true && contextCardClans(card,context).some(clan => String(clan || "").trim().toLowerCase() === String(condition.clan || "").trim().toLowerCase()) && Number(card.limitBreak || 4) >= Number(condition.count || 0))) return false;
      if (condition.type === "source-is-legion" && context.sourceInLegion !== true) return false;
      if (condition.type === "source-never-legioned" && (context.sourceEverLegioned !== false || context.sourceInLegion !== false)) return false;
      if (condition.type === "controller-drop-count-at-least" && Number(context.controllerDropCount ?? -1) < Number(condition.count || 0)) return false;
      if (condition.type === "controller-drop-grade-count-at-least" && Number(context.controllerDropGradeCounts?.[Number(condition.grade)] ?? 0) < Number(condition.count || 0)) return false;
      if (condition.type === "controller-has-empty-soul" && Number(context.controllerSoulCount ?? Infinity) !== 0) return false;
      if (condition.type === "opponent-has-no-rear-guards" && Number(context.opponentRearGuards || 0) !== 0) return false;
      if (condition.type === "controller-has-center-column-rear-guard" && context.controllerCenterColumnRearGuard !== true) return false;
      if (condition.type === "controller-has-not-ridden-grade-three-plus-this-fight" && context.rodeGradeThreePlusThisFight !== false) return false;
      if (condition.type === "controller-back-row-rear-guards-at-most" && Number(context.controllerBackRowRearGuards ?? Infinity) > condition.count) return false;
      if (condition.type === "controller-back-row-grade-rear-guards-at-least" && Number(context.controllerBackRowGradeRearGuards?.[condition.maxGrade] ?? 0) < condition.count) return false;
      if (condition.type === "controller-vanguard-is-attacked-unit" && context.controllerVanguardIsAttackedUnit !== true) return false;
      if (condition.type === "controller-soul-count-at-least" && Number(context.controllerSoulCount ?? -1) < condition.count) return false;
      if (condition.type === "controller-damage-count-at-least" && Number(context.controllerDamageCount ?? -1) < condition.count) return false;
      if (condition.type === "controller-face-up-damage-at-most" && Number(context.controllerFaceUpDamageCount ?? Infinity) > condition.count) return false;
      if (condition.type === "controller-damage-count-more-than-opponent" && Number(context.controllerDamageCount ?? -1) <= Number(context.opponentDamageCount ?? Infinity)) return false;
      if (condition.type === "all-order-zones-count-at-least" && Number(context.allOrderZonesCount ?? -1) < condition.count) return false;
      if (condition.type === "controller-set-order-count-at-least" && Number(context.controllerSetOrderCount ?? -1) < Number(condition.count || 0)) return false;
      if (condition.type === "controller-has-set-order" && context.controllerHasSetOrder !== true) return false;
      if (condition.type === "controller-has-dragontree-marker-on-rear-guard" && context.controllerHasDragontreeMarkerOnRearGuard !== true) return false;
      if (condition.type === "controller-dragontree-marker-count-at-least" && Number(context.controllerDragontreeMarkerCountOnRearGuard ?? -1) < Number(condition.count || 0)) return false;
      if (condition.type === "any-field-card-is-locked" && context.anyFieldCardIsLocked !== true) return false;
      if (condition.type === "controller-has-more-rear-guards-than-opponent" && Number(context.controllerRearGuards || 0) <= Number(context.opponentRearGuards || 0)) return false;
      if (condition.type === "controller-has-more-cards-in-hand-than-opponent" && Number(context.controllerHandCount || 0) <= Number(context.opponentHandCount || 0)) return false;
      if (condition.type === "controller-has-fewer-cards-in-hand-than-opponent" && Number(context.controllerHandCount || 0) >= Number(context.opponentHandCount || 0)) return false;
      if (condition.type === "controller-hand-size-at-least" && Number(context.controllerHandCount || 0) < Number(condition.count || 0)) return false;
      if (condition.type === "controller-hand-size-at-most" && Number(context.controllerHandCount ?? Infinity) > Number(condition.count)) return false;
      if (condition.type === "opponent-rear-guards-at-most" && Number(context.opponentRearGuards ?? Infinity) > condition.count) return false;
      if (condition.type === "attack-target-grade-at-least" && Number(context.attackTargetGrade ?? -1) < condition.count) return false;
      if (condition.type === "controller-vanguard-has-ability-keyword") {
        const keyword=String(condition.value||"").trim();
        const vanguard=context.controllerVanguardCard||context.vanguardCard||context.controllerVanguardCardId||context.vanguardCardId;
        if(!keyword||!cardHasAbilityKeyword(vanguard,keyword))return false;
      }
      if (condition.type === "controller-has-crest" && !(context.controllerCrestNames || []).some(name => String(name || "").trim().toLocaleLowerCase() === String(condition.cardName || "").trim().toLocaleLowerCase())) return false;
      if (condition.type === "controller-vanguard-name-contains" && !(context.vanguardNames||[context.vanguardName]).filter(Boolean).some(name=>condition.exact?String(name).toLowerCase()===String(condition.value||"").toLowerCase():String(name).toLowerCase().includes(String(condition.value || ability.raw.match(/vanguard with ["“]([^"”]+)["”] in its card name/i)?.[1] || "").toLowerCase()))) return false;
      if (condition.type === "controller-soul-has-card-name" && !(context.controllerSoulCardNames||[]).some(name=>String(name).toLowerCase()===String(condition.value||"").toLowerCase())) return false;
      if (condition.type === "controller-vanguard-has-race") { const race=String(condition.value||"").trim().toLowerCase(),races=[context.vanguardRace,...(context.vanguardRaces||[])].filter(Boolean).map(value=>String(value).trim().toLowerCase());if(!race||!races.includes(race))return false; }
      if (condition.type === "controller-vanguard-has-clan") {
        const clan = String(condition.value || "").toLowerCase();
        const names = [context.vanguardClan, ...(context.vanguardClans || []), context.vanguardText].filter(Boolean).map(value => String(value).toLowerCase());
        if (!names.some(value => value.includes(clan))) return false;
      }
      if (condition.type === "event-subject-grade-equals" && Number(context.eventSubjectGrade ?? -1) !== Number(condition.count)) return false;
      if (condition.type === "event-subject-has-clan" && !(context.eventSubjectClans || []).some(value => String(value || "").trim().toLowerCase() === String(condition.value || "").trim().toLowerCase())) return false;
      if (condition.type === "source-was-boosted" && !(context.boosterInstanceId && (context.boostedInstanceId === context.sourceInstanceId || context.eventSubjectInstanceId === context.sourceInstanceId))) return false;
      if (condition.type === "source-has-not-stood-this-turn" && context.sourceHasNotStoodThisTurn !== true) return false;
      if (condition.type === "attack-target-location" && context.eventTargetLocation !== condition.location) return false;
    }
    return true;
  }
  function parseAbilityUsageRestriction(raw){const text=String(raw||"");if(thisAbilityHasSeekMateIcon(text))return{type:"once-per-game",scope:"ability-instance",reset:"game"};if(/this ability may only be used by a card with the same card name once a turn/i.test(text))return{type:"once-per-turn",scope:"card-name-and-ability",reset:"turn"};if(/\b(?:once per game|once per match|once (?:during|this) (?:the )?(?:game|match)|only once (?:during|for) (?:the )?(?:rest of )?(?:this )?(?:game|match)|cannot be used again (?:for|during) (?:the )?(?:rest of )?(?:this )?(?:game|match))\b/i.test(text))return{type:"once-per-game",scope:"ability-instance",reset:"game"};if(/\b1\s*\/\s*turn\b|\bonce per turn\b/i.test(text))return{type:"once-per-turn",scope:"ability-instance",reset:"turn"};return null}
  function thisAbilityHasSeekMateIcon(text){return /^ACT\s*\[VC\]:\s*Legion\s+\d{5}\s+["“]/i.test(String(text||""))}
  // Keep the exact-text compilers in one auditable list. First match wins, preserving legacy precedence.
  const abilityDefinitionCompilers = Object.freeze([
    compileDragontreeGcRetireToSoulShieldDefinition,
    compileCrestLimitBreakOriginalPowerDefinition,
    compileCrestNamedOriginalPowerDefinition,
    compileCrestNamedRideRestrictionDefinition,
    compileContinuousMemoryDistinctRaceDefinition,
    compileAutoRcMainPhaseRaceTopThreeMemoryDefinition,
    compileContinuousOrderPlayedPowerDefinition,
    compileClanPlacementDamageReturnDefinition,
    compileRodeUponNamedVanguardCrestOnlyDefinition,
    compileRodeUponNamedVanguardCrestAndMemorySearchDefinition,
    compileDudleyBattlePhasePlacementPowerDefinition,
    compileRideFromGradeOneQuintupletMemoryDefinition,
    compileSeekMateDefinition,
    compileOwnAttackStepPowerCriticalDefinition,
    compileBlazeDefinition,
    compileHollowKeywordDefinition,
    compileAfterimageKeywordDefinition,
    compileChargeKeywordDefinition,
    compileEngorgeDefinition,
    compileRevelationDefinition,
    compileUnboostedAttackSelfProtectionDefinition,
    compileGuardianSentinelProtectionDefinition,
    compileGuardianAttackedUnitProtectionDefinition,
    compileGuardianNamedDropCounterChargeDefinition,
    compileGuardianNamedDropDrawDiscardDefinition,
    compileGuardianConditionalHandDiscardProtectionDefinition,
    compileGuardianPlacedDiscardProtectionDefinition,
    compileGuardianCallTopFiveDefinition,
    compileGuardianClanTopFiveDefinition,
    compileGuardianNameFilteredTopFiveDefinition,
    compileGuardianDropTriggerCallDefinition,
    compileGuardianSecondAttackShieldDefinition,
    compileGuardianNoGradeThreeRideChoiceDefinition,
    compileRidePhaseDiscardBottomDeckDrawDefinition,
    compileRidePhaseDiscardSourceToSoulDefinition,
    compileRidePhaseDropCallEnergyChargeDefinition,
    compileGuardianOrRideDeckDiscardAltCostDrawDefinition,
    compileRearGuardVanguardAttackSacrificeDrawPowerDefinition,
    compileOwnVanguardNameAttackSourceSoulDrawPowerDefinition,
    compileNamedGradeVanguardAttackSacrificeDrawPowerDefinition,
    compileGradeNamedVanguardAttackSacrificeDrawPowerDefinition,
    compileOwnAttackHitClanRearGuardDrawDefinition,
    compileContinuousOpponentGradePowerDefinition,
    compileContinuousControllerGradePowerDefinition,
    compileContinuousOwnTurnNamedGradeVanguardPowerDefinition,
    compileContinuousOwnTurnNamedVanguardPowerBothCirclesDefinition,
    compileContinuousNamedVanguardPowerDefinition,
    compileContinuousNamedGradeThreeVanguardPowerDefinition,
    compileContinuousBoostedNamedVanguardPowerDefinition,
    compileContinuousBoostedSourcePowerDefinition,
    compileContinuousNamedVanguardGuardianShieldDefinition,
    compileContinuousNamedGradeVanguardPowerShieldDefinition,
    compileAutoVanguardClanPlacementHandToSoulDefinition,
    compileContinuousNamedSoulPowerDefinition,
    compileContinuousOpponentGZonePowerShieldDefinition,
    compileGreatDaiyushaLimitBreakDefinition,
    compileContinuousSoulCountPowerDefinition,
    compileContinuousClanSoulThresholdPowerDefinition,
    compileContinuousRearGuardDropThresholdPowerDefinition,
    compileContinuousDragontreeMarkerPowerDefinition,
    compileContinuousPowerPerControllerRearGuardDefinition,
    compileContinuousOwnAttackPowerDefinition,
    compileContinuousNamedFaceUpDamagePowerDefinition,
    compileContinuousMissingOtherNamePowerDefinition,
    compileContinuousNonClanFieldPowerPenaltyDefinition,
    compileVanguardSoulNameThresholdCriticalDefinition,
    compileContinuousAttackedVanguardPowerDefinition,
    compileContinuousNormalOrderPowerDefinition,
    compileContinuousNamedVanguardKeywordGrantDefinition,
    compileOrderZoneGradeRearguardsBoostDefinition,
    compileOrderZoneBattlePhaseBackRowBoostDefinition,
    compileContinuousNamedVanguardBackRowInterceptDefinition,
    compileContinuousExactVanguardNamePowerDefinition,
    compileContinuousOwnTurnRearGuardPowerDefinition,
    compileContinuousVanguardOwnTurnHandSizePowerDefinition,
    compileTriggerZoneGenerationBreakGradeDefinition,
    compileContinuousVanguardOwnTurnRearGuardClanCountPowerDefinition,
    compileContinuousVanguardOwnTurnPowerPerClanRearGuardDefinition,
    compileContinuousRearGuardNamedUnitPowerDefinition,
    compileGuardianCircleOpponentGradeShieldDefinition,
    compileGuardianCircleHandSizeShieldDefinition,
    compileGuardianCircleLowerGradeShieldAutoDefinition,
    compileGuardianQualifyingCriticalShieldDefinition,
    compileContinuousGcGenerationBreakShieldDefinition,
    compileOpponentCheckTriggerPowerShieldDefinition,
    compileContinuousOpponentGradeOrDamagePowerShieldDefinition,
    compileHandStrideCostGradeBoostDefinition,
    compileHandStrideCostNamedVanguardGradeBoostDefinition,
    compileHandStrideCostTreatedGradeThreeDefinition,
    compileRideDeckStrideDiscardDrawDefinition,
    compileStrideCostDiscardDrawDefinition,
    compileGZoneUnflipFreeStrideDefinition,
    compileAttackGradeThresholdPowerDefinition,
    compileAttackedSelfBattlePowerDefinition,
    compileOwnAttackOpponentRearGuardCapPowerDefinition,
    compileOwnAttackHandAdvantagePowerDefinition,
    compileOwnAttackPowerPerCountDefinition,
    compileRidePhaseDiscardSoulBlastDrawDefinition,
    compileOptionalGuardianRetireToSoulDefinition,
    compileGuardianDropToSoulDefinition,
    compileDamageCheckRevealDrawDefinition,
    compileContinuousLimitBreakAtThreeOrLessDefinition,
    compileCrestLimitBreakAtThreeOrLessDefinition,
    compileGGuardianHealCostSubstituteDefinition,
    compileSentinelKeywordDefinition,
    compileCannotBeRiddenDefinition,
    compileDivineSkillRequiredAttackDefinition,
    compileDragontreeRestrictedCallDefinition,
    compileRideFromGradeNamedVanguardDefinition,
    compileHarmonyDefinition,
    compileForerunnerDefinition,
    compileRideUponCallSoulDefinition,
    compileRideNamedGradeCallSourceDefinition,
    compileNamedRideDeckSearchDefinition,
    compileRideSourceTopSevenTwoNameSearchDefinition,
    compileRideClanCallSourceDefinition,
    compileResistKeywordDefinition,
    compileRcCannotBeChosenDefinition,
    compileRcProtectMarkerResistDefinition,
    compileLordAttackRestrictionDefinition,
    compileAllClansNationsDefinition,
    compileConditionalClanOnlyIdentityDefinition,
    compilePlacementGradeThreeSearchDefinition,
    compileVanguardBoostSoulBlastDrawDiscardDefinition,
    compileVanguardBoostDrawDiscardDefinition,
    compileBoostedBattleEndSourceToSoulPowerDefinition,
    compileBoostSetOrderCounterChargeDefinition,
    compileDriveTriggerUnitPowerDefinition,
    compileRidePhaseHandSearchDefinition,
    compilePlacedCounterBlastTwoRetireLowGradeDefinition,
    compilePlacedRcRevealGradeThreeSearchDefinition,
    compilePlacedVcPaidDrawDefinition,
    compileVanguardPlacementDiscardDrawDefinition,
    compileVanguardPlacedNamedSearchDefinition,
    compileRcPlacementGradeThreeClanNamedSearchDefinition,
    compileRcPlacementDeckOrDropNamedSearchDefinition,
    compileEndPhaseRcNamedSearchDefinition,
    compileRidePhaseTopFiveNamedRideDefinition,
    compileVanguardPlacementDrawDiscardDefinition,
    compileMissedAttackHitEffectsDefinition,
    compileMissedAttackVanguardRetireDefinition,
    compileSuseiAttackHitFrontRowRetireDefinition,
    compileMessiahAnyPlayerLockedPowerDefinition,
    compileLahbartDragontreeMarkerDrawDefinition,
    compileWtaterSorceressGuardianTopDeckOrderDefinition,
    compileRodeUponDrawQuickShieldDefinition,
    compileMainPhaseSoulChargePowerDefinition,
    compileMainPhaseSourceSoulNamedCallDefinition,
    compileLegacyLimitBreakAttackPowerDefinition,
    compileAutoRcPlacementChooseFriendlyPowerDefinition,
    compileAutoRcPlacementSoulBlastFriendlyPowerDefinition,
    compileEmptyDamageZonePlacementDefinition,
    compileBoostedAttackHitDiscardDrawDefinition,
    compileBoostedVanguardAttackCounterBlastDrawDefinition,
    compileBoostedVanguardAttackCounterBlastSoulChargePowerDefinition,
    compilePlacedOnRearGuardSoulBlastDrawDefinition,
    compilePlacedOnRearGuardSoulBlastClanDrawDefinition,
    compilePlacedOnRearGuardFromDeckSoulBlastClanDrawDefinition,
    compileActNamedSoulPowerCriticalDefinition,
    compileActSelfPowerDefinition,
    compileActFilteredCounterBlastSourcePowerDefinition,
    compileActSoulBlastSelfPowerDefinition,
    compileActCounterBlastUnlockLockedDefinition,
    compileActCounterBlastSameNameSearchPowerDefinition,
    compileActCounterBlastVanguardPowerDefinition,
    compileActRestSourceFrontRowPowerDefinition,
    compileActRestSourceVanguardPowerDefinition,
    compileActRestSourceClanUnitPowerDefinition,
    compileActSoulCostBuffDefinition,
    compileActSoulCostGrantBoostDefinition,
    compileActSourceToSoulDiscardDrawClanDefinition,
    compileActSourceToSoulOptionalFriendlyPowerDefinition,
    compileActRcSourceSoulNormalDiscardLookDrawGZonePowerDefinition,
    compileRevoldressEndTurnRideDefinition,
    compileAutoRcEndTurnFourAttacksSoulDrawDefinition,
    compileApatheticUsurperDragontreeEndTurnSoulChargeDefinition,
    compileAbyssalOwlRitualEndTurnBindCounterChargeDefinition,
    compileAutoRcPlacementSelfPowerDefinition,
    compileOwnAttackHitCounterBlastDrawWithClanDefinition,
    compileAutoLegionOwnAttackHitDrawDefinition,
    compileAutoOwnAttackHitClanPowerDefinition,
    compileRcAttackHitClanLowGradeStandDefinition,
    compileOpponentAbilityRetirementSoulBlastDrawDefinition,
    compileOpponentAbilityRetirementSoulBlastDrawDefinition,
    compilePlacedVanguardOrRearGuardClanSoulChargeDefinition,
    compileRcPlacementSoulChargeOneDefinition,
    compileRcPlacementOptionalSoulChargeTwoDefinition,
    compileRcPlacementSoulBlastCounterChargeTwoDefinition,
    compileRcPlacementClanSoulBlastCounterChargeTwoDefinition,
    compileVanguardOrRearGuardPlacementOptionalSoulChargeOneDefinition,
    compileVanguardOtherClanRearGuardPlacementSoulChargeOneDefinition,
    compileAutoRcReturnToHandCounterSoulBlastDrawDefinition,
    compileAutoRcToSoulCounterBlastDrawDefinition,
    compileRcPlacementNamedVanguardSoulChargeDefinition,
    compileRcPlacementNamedVanguardSoulChargePowerDefinition,
    compileDiscardSelfOptionalSoulDefinition,
    compileVanguardAttackSoulChargePowerDefinition,
    compileActSoulCounterChargeDefinition,
    compileActSoulClanCounterChargeDefinition,
    compileActRcDropBottomNamedGradePowerDefinition,
    compileActRestDiscardDrawDefinition,
    compileActSoulCostDrawDefinition,
    compileExactTemplateDefinition,
    compileVanguardAttackPowerTemplateDefinition,
    compileClanVanguardAttackPowerTemplateDefinition,
    compileFriendlyRearGuardRetireVanguardAttackDefinition,
    compilePaidOwnVanguardAttackPowerDefinition,
    compileRcNarukamiVanguardOwnAttackPowerDefinition,
    compileOwnAttackAgainstVanguardNamedVanguardPowerDefinition,
    compileAutoRcGradeNamedVanguardAttackPowerDefinition,
    compileAutoRcNamedVanguardAttackPowerDefinition,
    compileAutoOpponentRearGuardDropMainPhasePowerDefinition,
    compileAutoVcRcOpponentRearGuardRetiredTurnPowerDefinition,
    compileAutoVanguardStridePowerDefinition,
    compileAutoVanguardAttackHitGbCounterBlastDefinition,
    compileRearGuardAdvantageAttackPowerDefinition,
    compileCenterColumnAttackPowerDefinition,
    compileAutoBoostedByQualifiedUnitPowerDefinition,
    compileBoostedByPowerThresholdCriticalDefinition,
    compileBoostedLimitBreakClanCounterBlastPowerDefinition,
    compileBoostedLimitBreakHitSoulDrawDefinition,
    compileOwnAttackLimitBreakClanFieldPowerDefinition,
    compileBoostedClanVanguardHitReturnHandDefinition,
    compileAttackHitClanVanguardCounterChargeDefinition,
    compileAttackHitCounterChargeDefinition,
    compileBoostedAttackHitCounterChargeReturnDefinition,
    compileOwnAttackHitSoulChargeOneDefinition,
    compileOwnRcAttackHitSoulChargeOneDefinition,
    compileOwnAttackHitClanSoulChargeOneDefinition,
    compileJewelneelRodeUponSoulChargeDrawDefinition,
    compileBoostSelfPowerOnBoostDefinition,
    compileBoostThenDeckReturnDefinition,
    compileLegionVanguardBoostPowerDefinition,
    compileLegionOwnVanguardAttackPowerDefinition,
    compileRearGuardOnLegionTurnPowerDefinition,
    compileRearGuardOwnAttackLegionPowerDefinition,
    compileGenerationBreakVanguardAttackPowerDefinition,
    compileGenerationBreakRearGuardAttackPowerDefinition,
    compileGenerationBreakOwnAttackCounterBlastPowerDefinition,
    compileGenerationBreakVanguardBoostPowerDefinition,
    compileGenerationBreakBoostPowerDefinition,
    compileNamedVanguardAttackPowerTemplateDefinition,
    compileRcDeckPlacementPowerDefinition,
    compileRcDeckPlacementVanguardAbilityBoostPowerDefinition,
    compileNamedVanguardAttackPowerEndOfBattleDefinition,
    compileDrawTurnSoulBlastPowerDefinition,
    compileDrawPowerDefinition,
    compileOrderZonePlacementDrawDefinition,
    compileOrderZoneGradeOneReturnToHandDefinition,
    compileInterceptShieldDefinition,
    compileClanInterceptShieldDefinition,
    compileConditionedInterceptShieldDefinition,
    compileVanguardAttackedInterceptShieldDefinition,
    compileDriveCheckFrontTriggerCriticalDefinition,
    compileVanguardDriveCheckClanPowerDefinition,
    compileVanguardGradeClanDriveCheckStandDefinition,
    compileNormalUnitDriveCheckSourcePowerDefinition,
    compileNormalUnitDriveCheckSoulCostDrawDefinition,
    compileNormalUnitDriveCheckSoulCostPowerDefinition,
    compileNormalDriveCheckNamedVanguardDriveDefinition,
    compileAbilitylessNormalDriveCheckVanguardStandDefinition,
    compileAbilitylessUnitContinuousPowerDefinition,
    compileRidePhaseDiscardCallRestDefinition,
    compileRidePhaseDiscardCallStandDefinition,
    compileDiscardGradeCallRestDefinition,
    compileGGuardianDiscardChargeChoiceDefinition,
    compileGGuardianNamedCallDiscardDrawDefinition,
    compileGGuardianNamedCallSoulBlastCounterChargeDefinition,
    compileAutoRcPlacementNamedDropCallDefinition,
    compileVanguardTopFiveKeywordSearchDefinition,
    compileAutoVanguardPlacementTopSevenTwoNameSearchDefinition,
    compileAutoVanguardPlacementTopSevenNameFragmentSearchDefinition,
    compileActRearGuardTopFiveGradeThreeSearchDefinition,
    compileActRcSoulBlastThreeDrawDefinition,
    compileActEnergyBlastTemporaryBoostDefinition,
    compileRodeUponSecondPlayerDrawDefinition,
    compileContinuousCardNameAliasDefinition,
    compileContinuousVanguardCardNameAliasDefinition,
    compileContinuousVanguardRearGuardCardNameAliasDefinition,
    compileContinuousNamedDeckLimitDefinition,
    compileAutoVanguardGradeClanPlacementPowerDefinition,
    compileAutoDamageZoneClanVanguardSourcePowerDefinition,
    compileOtherRearGuardPlacementPowerDefinition,
    compileGenerationBreakRcPlacementSelfPowerDefinition,
    compileSameNameVanguardRideRestrictionDefinition,
    compileRestraintRestrictionDefinition,
    compileContinuousVanguardCannotBeBoostedDefinition,
    compileContinuousRearGuardCannotBeBoostedDefinition,
    compileContinuousInterceptKeywordDefinition,
    compileContinuousNamedVanguardBackRowInterceptDefinition,
    compileAutoOwnAttackHandConditionPowerDefinition,
    compileAutoOwnAttackFieldGradeClanPowerDefinition,
    compileAutoOwnAttackOtherNamedUnitsPowerDefinition,
    compileAutoOwnVanguardFourthBattlePowerDefinition,
    compileAutoVanguardRearGuardThirdBattleLimitBreakPowerCriticalDefinition,
    compileAutoRcPlacementNormalDropBottomPowerDefinition,
    compileAutoOwnAttackEmptySoulPowerDefinition,
    compileMandatoryAttackCounterBlastPowerDefinition,
    compileAutoAttackSoulBlastPowerDefinition,
    compileAutoAttackCounterBlastPowerDefinition,
    compileClanCounterBlastAttackPowerDefinition,
    compileClanDiscardOwnAttackPowerDefinition,
    compileBoostGradeThresholdSoulBlastPowerDefinition,
    compileSoulBlastNamedBoostPowerDefinition,
    compileNamedBoostPowerTemplateDefinition
  ]);
  function compileOwnAttackStepPowerCriticalDefinition(cardId, abilityId, kind, printedText) {
    if (kind !== "AUTO") return null;
    const text = normalizePrintedText(printedText);
    const match = text.match(/^AUTO \[(VC\/RC|VC|RC)\]: At the beginning of your attack step, if this unit(?:'s|’s) power is (\d+) or greater, this unit gets critical \+(\d+) until end of that battle\.$/i);
    if (!match) return null;
    const circle = match[1].toUpperCase();
    const circles = circle === "VC" ? ["vanguard"] : circle === "RC" ? ["rear-guard"] : ["vanguard", "rear-guard"];
    const threshold = Number(match[2]), critical = Number(match[3]);
    if (!positiveInteger(threshold) || !positiveInteger(critical)) return null;
    const official = officialCardTextEvidence(cardId);
    return {
      id: abilityId, cardId: String(cardId), kind, printedText,
      requiredLocation: circles,
      trigger: { status: "recognized-trigger", eventType: "attack.step-started", subject: "controller", turnRelation: "controller", requiredTimingWindow: "attack-step-start" },
      conditions: [{ type: "source-power-at-least", count: threshold }],
      conditionsReviewed: true, costs: [], costsReviewed: true, choicesReviewed: true, optional: false,
      source: {
        dataset: official ? "Bushiroad official card list" : "Cardfight Area snapshot", snapshotDate: official ? "2026-11-07" : "2025-05-09",
        ...(official || {}),
        officialReference: official?.officialReference || "https://en.cf-vanguard.com/wordpress/wp-content/uploads/Cardfight-Vanguard-Comprehensive-Rules-4.52.pdf",
        rulesReference: "Comprehensive Rules 4.52 §10.4.1.2; Official FAQ Q52",
        patternId: "auto-attack-step-source-power-critical-battle-v1",
        review: "Exact printed-template family. At the beginning of each modeled battle attack step, the source's own power is read from the authoritative pre-boost event snapshot; a booster or a different unit's power cannot satisfy the threshold. The AUTO belongs to the controller's attack step and applies critical to this exact source through that battle only."
      },
      effects: [{ op: "modify-critical", target: "source", amount: critical, duration: "battle" }]
    };
  }
  function compileContinuousMemoryDistinctRaceDefinition(cardId, abilityId, kind, printedText) {
    if (kind !== "CONT") return null;
    const text = normalizePrintedText(printedText).replace(/\s+\(Hold TAB to view the related card\.\)$/i, "");
    const match = text.match(/^CONT \[(GC|RC)\]: If your memory has ([\w-]+) or more <([^<>]+)> with different card names, this unit gets (shield|power) \+(\d+)\.(?: \(Active on opponent[’']s turn too\))?$/i);
    if (!match) return null;
    const circle = match[1].toUpperCase(), countToken = match[2].toLowerCase(), race = match[3].trim(), stat = match[4].toLowerCase(), amount = Number(match[5]);
    const count = ({one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10})[countToken] ?? Number(countToken);
    if (!positiveInteger(count) || !race || !positiveInteger(amount) || (circle === "GC" && stat !== "shield") || (circle === "RC" && stat !== "power")) return null;
    const condition = { op: "controller-memory-has-at-least-n-different-card-names-of-race", count, race };
    const location = circle === "GC" ? "guardian" : "rear-guard";
    return {
      id: abilityId, cardId, kind, printedText, requiredLocation: [location],
      source: {
        dataset: "Bushiroad official card list", snapshotDate: "2026-11-01",
        officialReference: "https://en.cf-vanguard.com/cardlist/",
        rulesReference: "https://en.cf-vanguard.com/wordpress/wp-content/uploads/Cardfight-Vanguard-Comprehensive-Rules-4.52.pdf",
        patternId: "cont-memory-distinct-race-power-or-shield-v1",
        review: "Exact circle-specific CONT wording: count distinct card names among qualifying race cards in the controller's Memory. The implementation represents Memory with that player's Order Zone, as Comprehensive Rules 4.52 §17.14.1–17.14.1.1 specify for The Quintessential Quintuplets effects. GC grants shield only; RC grants power only and remains active during the opponent's turn. The reminder sentence 'Active on opponent's turn too' does not add a separate turn restriction."
      },
      effects: [{ op: stat === "shield" ? "continuous-shield" : "continuous-power", target: "source", amount, duration: "continuous", condition }]
    };
  }

  function compileAutoRcMainPhaseRaceTopThreeMemoryDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;
    const match=normalizePrintedText(printedText).match(/^AUTO:\s*When this unit is placed on RC during your main phase, if you have a <([^<>]+)> vanguard, look at the top three cards of your deck, choose up to one <([^<>]+)> from among them, put it into memory, and shuffle the deck\.$/i);
    if(!match||!match[1].trim()||match[1].trim().toLocaleLowerCase()!==match[2].trim().toLocaleLowerCase())return null;
    const race=match[1].trim();
    return{id:abilityId,cardId,kind,printedText,requiredLocation:[],trigger:{status:"recognized-trigger",eventType:"card.placed",subject:"event-subject",circles:["rear-guard"],requiredPhase:"main",turnRelation:"controller"},conditions:[{type:"controller-vanguard-has-race",value:race}],conditionsReviewed:true,costs:[],costsReviewed:true,optional:false,choicesReviewed:true,source:{dataset:"Bushiroad official card list",snapshotDate:"2026-10-30",officialReference:"https://en.cf-vanguard.com/cardlist/",rulesReference:"https://en.cf-vanguard.com/wordpress/wp-content/uploads/Cardfight-Vanguard-Comprehensive-Rules-4.52.pdf",patternId:"auto-rc-main-phase-race-top-three-memory-v1",review:"Exact grammar: the event must be this exact card entering RC during its controller's Main Phase. Comprehensive Rules 4.52 §11.2.1.2 says a When-event AUTO with an if requirement triggers even when that requirement is false; §11.2 checks requirements during resolution. Keep a false-requirement trigger internally pending while higher-priority abilities resolve, but suppress its player prompt; if the requirement is still false when no other pending ability can change it, consume it as a no-op. At resolution, the controller privately chooses zero or one matching race among the top three; a chosen card enters the existing Order Zone, which §17.14.1/17.14.1.1 treats as memory for card effects, then the remaining looked cards are shuffled back. This definition covers only the AUTO; other printed abilities are validated separately."},effects:[{op:"put-top-up-to-one-filtered-in-order-zone",target:"controller",lookCount:3,maximum:1,filter:{race},destination:"memory",shuffle:true}]};
  }
  const DRAGONTREE_GC_SHIELD_CARD_IDS=new Set(["cfa-13498","cfa-13566","cfa-13607","cfa-13609","cfa-13638"]);
  function compileDragontreeGcRetireToSoulShieldDefinition(cardId,abilityId,kind,printedText){
    const text=normalizePrintedText(printedText),match=text.match(/^AUTO: When this unit is put on GC, if your RC has a Dragontree marker, until end of that battle, this unit gets "(AUTO: When this unit is retired from GC, you may put this card into soul\.)" and shield \+(\d+)\.$/i);
    if(kind!=="AUTO"||!DRAGONTREE_GC_SHIELD_CARD_IDS.has(String(cardId))||abilityId!==`${cardId}:0`||!match||match[1]!=="AUTO: When this unit is retired from GC, you may put this card into soul."||!positiveInteger(match[2]))return null;
    return{id:abilityId,cardId:String(cardId),kind,printedText,requiredLocation:["guardian"],trigger:{status:"recognized-trigger",eventType:"card.placed",subject:"source",circles:["guardian"]},conditions:[{type:"controller-has-dragontree-marker-on-rear-guard"}],conditionsReviewed:true,costs:[],costsReviewed:true,choicesReviewed:true,optional:false,source:{dataset:"Bushiroad official card list",snapshotDate:"2026-10-30",officialReference:"https://en.cf-vanguard.com/cardlist/",patternId:"auto-gc-dragontree-grant-retire-to-soul-shield-battle-v1",review:"Exact five-card family. The exact source must be placed on Guardian Circle during the current battle while its controller has a Dragontree marker on a Rear-Guard Circle. It gains +5000 shield for that battle and a temporary optional AUTO; only that exact instance's retirement from GC to Drop in the same battle can queue the granted AUTO."},effects:[{op:"modify-shield-source",target:"source",amount:Number(match[2]),duration:"battle"},{op:"grant-battle-gc-retire-to-soul",target:"source",duration:"battle",abilityText:match[1]}]};
  }
  function createDragontreeGcGrantedRetireToSoulAbility(cardId,battleId){
    const sourceCardId=String(cardId||""),battle=String(battleId||"");if(!DRAGONTREE_GC_SHIELD_CARD_IDS.has(sourceCardId)||!battle)return null;
    const id=`${sourceCardId}:gc-dragontree-retire-to-soul`,printedText="AUTO: When this unit is retired from GC, you may put this card into soul.",trigger={status:"recognized-trigger",eventType:"card.retired",subject:"source",circles:[],sourceLocation:"guardian",destinationLocation:"drop"},effects=[{op:"move-source-to-soul",target:"source",from:"drop"}],definition={id,cardId:sourceCardId,kind:"AUTO",printedText,optional:true,conditionsReviewed:true,costsReviewed:true,choicesReviewed:true,trigger,source:{dataset:"temporary granted ability",patternId:"auto-dragontree-gc-granted-retire-to-soul-v1",review:"Granted only to this card instance until its recorded battle closes. Trigger is bound to this exact instance moving by retirement from GC to Drop in the same battle; the controller may move only that instance from Drop to Soul."},effects,grantBattleId:battle};
    return{id,cardId:sourceCardId,kind:"AUTO",raw:printedText,printedText,definition,trigger,conditions:[],costs:[],canDecline:true,conditionStatus:"no-explicit-condition-detected",costStatus:"no-cost",choiceStatus:"modeled",effects};
  }
  function compileClanPlacementDamageReturnDefinition(cardId,abilityId,kind,printedText){
    if(kind!=="AUTO")return null;
    const text=normalizePrintedText(printedText),match=text.match(/^AUTO:\s*\[Counter Blast 1\]\s*When this unit is placed on VC or RC, if you have an? [«<]([^»>]+)[»>] vanguard, you may pay the cost\. If you do, put the top card of your deck into your damage zone,?\s*(?:and )?(?:at the beginning of (?:the end phase of that turn|your end phase)|at the end of that turn), choose a card from your damage zone, return it to your deck, and shuffle your deck\.$/i);
    if(!match)return null;
    const clan=match[1].trim();
    return{id:abilityId,cardId,kind,printedText,requiredLocation:["vanguard","rear-guard"],trigger:{status:"recognized-trigger",eventType:"card.placed",subject:"source",circles:["vanguard","rear-guard"]},conditions:[{type:"controller-vanguard-has-clan",value:clan}],costs:[{type:"counter-blast",count:1}],optional:true,conditionsReviewed:true,choicesReviewed:true,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-vc-rc-clan-placement-delayed-damage-return-v1",review:"Exact clan-gated VC/RC source-placement template. The exact source instance must be placed on VC or RC while its controller has a Vanguard of the printed clan. It offers Counter Blast 1; after payment it puts the deck top into Damage (without a damage check), then at that turn's End Phase start the controller chooses any Damage card, returns it to Deck, and shuffles. The delayed schedule is created only if the AUTO cost is accepted."},effects:[{op:"deck-to-damage",target:"controller",count:1},{op:"schedule-damage-return-at-turn-end",target:"controller",due:"end-phase-start"}]};
  }
  const PERSONA_SHIELD_AUTO_IDS = new Set(["cfa-13707", "cfa-13709", "cfa-13710", "cfa-13711", "cfa-13712", "cfa-13713"]);
  const PERSONA_SHIELD_AUTO_TEXT = "AUTO: When this card is placed on RC from hand other than by a unit card's ability or discarded from hand while riding from the ride deck, choose a card with persona ride from your ride deck, and you may reveal it. If you revealed a card or have a vanguard with persona ride, COST [Soul Blast 1], and put a Persona Shield ticket into hand.";
  const PERSONA_SHIELD_CONT_TEXT = "CONT [Hand]: During your turn, when you would discard a card while riding from ride deck or choose a card from hand by your card's ability, this card cannot be chosen or discarded.";
  function compilePersonaShieldTicketDefinition(cardId, abilityId, kind, printedText) {
    if (kind !== "AUTO" || !PERSONA_SHIELD_AUTO_IDS.has(String(cardId)) || abilityId !== `${cardId}:0`) return null;
    if (normalizePrintedText(printedText).replace(/[’‘]/g, "'") !== PERSONA_SHIELD_AUTO_TEXT) return null;
    const place = { status: "recognized-trigger", eventType: "card.placed", subject: "event-subject", circles: ["rear-guard"], sourceLocation: "hand", destinationLocation: "rear-guard" };
    const rideDiscard = { status: "recognized-trigger", eventType: "card.discarded", subject: "event-subject", sourceLocation: "hand", destinationLocation: "drop", requiredPhase: "ride", requiredTimingWindow: "ride-deck-cost", discardReason: "ride-deck-cost" };
    return { id: abilityId, cardId: String(cardId), kind, printedText, requiredLocation: [],
      trigger: { status: "recognized-trigger", circles: [], anyOf: [place, rideDiscard] }, conditionsReviewed: true,
      costs: [{ type: "soul-blast", count: 1 }], costsReviewed: true, choicesReviewed: true, optional: false,
      source: { dataset: "Cardfight Area snapshot", snapshotDate: "2025-05-09", patternId: "auto-hand-rc-or-ride-deck-discard-persona-shield-ticket-v1",
        review: "Exact six-card AUTO. It triggers for this exact card placed on RC from hand by normal call or a non-Unit card ability, or for this exact card discarded as the Ride Deck ride cost. The controller may reveal one Persona Ride card from their own Ride Deck. Soul Blast 1 and one Persona Shield ticket are required only if that reveal happened or their authoritative Vanguard has Persona Ride." },
      effects: [{ op: "persona-shield-ticket", target: "controller" }] };
  }
  function compilePersonaShieldHandProtectionDefinition(cardId, abilityId, kind, printedText) {
    if (String(cardId) !== "cfa-13708" || abilityId !== "cfa-13708:0" || kind !== "CONT") return null;
    if (normalizePrintedText(printedText).replace(/[’‘]/g, "'") !== PERSONA_SHIELD_CONT_TEXT) return null;
    return { id: abilityId, cardId: String(cardId), kind, printedText, requiredLocation: ["hand"], conditionsReviewed: true,
      choicesReviewed: true, continuousRestrictions: [{ type: "persona-shield-hand-protection", ownTurnOnly: true, protectRideDeckDiscard: true, protectCardAbilityChoices: true }],
      source: { dataset: "Cardfight Area snapshot", snapshotDate: "2025-05-09", patternId: "cont-persona-shield-ticket-hand-protection-v1",
        review: "Exact Hand CONT on the Persona Shield ticket. During its owner's turn, it cannot be discarded for a Ride Deck ride or selected from that owner's hand by that owner's card ability." } };
  }
  const BREAK_RIDE_SPECS = Object.freeze({
    "cfa-1251": Object.freeze({ clan:"Kagero", abilityText:"AUTO [VC]: [Choose three cards from your hand, and discard them] At the end of the battle that this unit attacked, if this unit has not become stand during that turn, you may pay the cost. If you do, stand this unit.", childTrigger:{eventType:"battle.close-step",subject:"source",circles:["vanguard"]}, childConditions:[{type:"source-has-not-stood-this-turn"}], childCosts:[{type:"discard",count:3}], childEffects:[{op:"stand-source",target:"source"}] }),
    "cfa-1671": Object.freeze({ clan:"Nova Grappler", abilityText:"AUTO [VC]: [Counter Blast 1] When this unit attacks a vanguard, you may pay the cost. If you do, stand all of your «Nova Grappler» rear-guards.", childTrigger:{eventType:"unit.attacked",subject:"source",circles:["vanguard"],targetLocation:"vanguard"}, childCosts:[{type:"counter-blast",count:1}], childEffects:[{op:"stand-clan-rearguards",target:"controller",clan:"Nova Grappler"}] }),
    "cfa-1879": Object.freeze({ clan:"Kagero", abilityText:"AUTO [VC]: [Counter Blast 1 & Choose one «Kagero» from your hand, and discard it] At the end of the battle that this unit attacked a rear-guard, you may pay the cost. If you do, stand this unit. This ability cannot be used for the rest of that turn. (This ability cannot be used even if the cost is not paid.)", childTrigger:{eventType:"battle.close-step",subject:"source",circles:["vanguard"],targetLocation:"rear-guard"}, childCosts:[{type:"counter-blast",count:1},{type:"discard",count:1,filter:{clan:"Kagero"}}], childEffects:[{op:"stand-source",target:"source"}], usageRestriction:{type:"once-per-turn",scope:"ability-instance",reset:"turn"}, consumeUsageOnTrigger:true }),
    "cfa-1945": Object.freeze({ clan:"Bermuda Triangle", abilityText:"AUTO [VC]: [Counter Blast 1] When this unit attacks a vanguard, you may pay the cost. If you do, return all of your «Bermuda Triangle» rear-guards to your hand, then choose up to two «Bermuda Triangle» from your hand, and call them to separate RC.", childTrigger:{eventType:"unit.attacked",subject:"source",circles:["vanguard"],targetLocation:"vanguard"}, childCosts:[{type:"counter-blast",count:1}], childEffects:[{op:"return-clan-rearguards-and-call-up-to-two",target:"controller",clan:"Bermuda Triangle",maximum:2,destination:"rear-guard",position:"stand"}] }),
    "cfa-1954": Object.freeze({ clan:"Bermuda Triangle", abilityText:"AUTO [VC]: When your «Bermuda Triangle» is returned to your hand from RC, search your deck for up to one «Bermuda Triangle», call it to RC, and shuffle your deck. This ability cannot be used for the rest of that turn.", childTrigger:{eventType:"card.moved",subject:"any",sourceLocation:"rear-guard",destinationLocation:"hand",subjectControllerRelation:"source-controller",subjectClan:"Bermuda Triangle"}, childCosts:[], childEffects:[{op:"search-deck-named-call-to-rearguard",target:"controller",maximum:1,clan:"Bermuda Triangle",destination:"rear-guard",position:"stand",opensSourceCircle:true}], usageRestriction:{type:"once-per-turn",scope:"ability-instance",reset:"turn"} })
  });
  function getBreakRideSpec(cardId){return BREAK_RIDE_SPECS[String(cardId)]||null;}
  function compileBreakRideAbilityDefinition(cardId,abilityId,kind,printedText){
    const spec=getBreakRideSpec(cardId);if(!spec||kind!=="AUTO"||abilityId!==`${cardId}:0`)return null;
    const text=normalizePrintedText(printedText).replace(/[“”]/g,'"');
    const match=text.match(/^AUTO Limit Break 4 \(This ability is active if you have four or more damage\): When a [«<]([^»>]+)[»>] rides this unit, choose your vanguard, and until end of turn, that unit gets power \+10000 and "([^"]+)"\.$/i);
    if(!match||match[1].trim().toLowerCase()!==spec.clan.toLowerCase()||match[2]!==spec.abilityText)return null;
    const officialSource={
      "cfa-1251":{cardNumber:"BT11/005EN",reference:"https://en.cf-vanguard.com/cardlist/?cardno=BT11%2F005EN"},
      "cfa-1671":{cardNumber:"EB08/003EN",reference:"https://en.cf-vanguard.com/cardlist/?cardno=EB08%2F003EN&expansion=37&view=text"},
      "cfa-1879":{cardNumber:"BT15/004EN",reference:"https://en.cf-vanguard.com/cardlist/?cardno=BT15%2F004EN"},
      "cfa-1945":{cardNumber:"EB10/003EN-W",reference:"https://en.cf-vanguard.com/cardlist/cardsearch/?expansion=41&sort=no&view=text"},
      "cfa-1954":{cardNumber:"PR/0215EN",reference:"https://en.cf-vanguard.com/cardlist/?cardno=PR%2F0215EN"}
    }[String(cardId)]||null;
    const source={dataset:officialSource?"Bushiroad official card list":"Cardfight Area snapshot",snapshotDate:officialSource?"2026-11-07":"2025-05-09",...(officialSource?{officialCardNumber:officialSource.cardNumber,officialReference:officialSource.reference,officialTextVerified:true}:{}),rulesReference:"https://en.cf-vanguard.com/wordpress/wp-content/uploads/Cardfight-Vanguard-Comprehensive-Rules-4.52.pdf",patternId:"auto-limit-break-clan-break-ride-grant-v1",review:officialSource?`Exact ${officialSource.cardNumber} Limit Break ride ability and its quoted AUTO checked against Bushiroad's official card list. Only the exact source instance ridden from VC triggers, by a same-controller rider of the printed clan, while that controller has four or more damage. The rider gains +10000 and receives this card's distinct quoted AUTO through turn end; each quoted effect is modeled separately in BREAK_RIDE_SPECS. Comprehensive Rules 4.52 §11.9.6.1.4 preserves the ridden card's triggered ability through resolution.`:"Exact catalog text for the five-card Limit Break break-ride family. Official card-list text is not confirmed for this record. The old Vanguard's exact ridden instance, same-controller printed-clan Rider, Vanguard Circle ride, and Limit Break 4 are required. The Rider gains +10000 and receives this card's distinct quoted AUTO through turn end."};
    return{id:abilityId,cardId:String(cardId),kind,printedText,requiredLocation:["vanguard"],trigger:{status:"recognized-trigger",eventType:"card.ridden",subject:"ridden-unit",circles:["vanguard"],riderClan:spec.clan},conditions:[{type:"limit-break-active",count:4}],conditionsReviewed:true,costs:[],costsReviewed:true,choicesReviewed:true,optional:false,effects:[{op:"grant-vanguard-break-ride-ability",target:"controller",parentCardId:String(cardId),parentAbilityId:abilityId,amount:10000}],source};
  }
  function createBreakRideGrantedAbility(grant,rider,currentTurnId){
    const spec=getBreakRideSpec(grant?.parentCardId),riderId=String(rider?.uid||""),controllerId=String(rider?.controllerPlayerId||"");
    if(!spec||!grant?.grantId||!grant?.parentInstanceId||!riderId||riderId!==String(grant.riderInstanceId||"")||!controllerId||controllerId!==String(grant.controllerPlayerId||"")||Number(grant.turnId)!==Number(currentTurnId)||!String(rider?.cardId||""))return null;
    const id=`${riderId}:break-ride:${grant.grantId}`,source={dataset:"temporary granted ability",parentCardId:String(grant.parentCardId),parentAbilityId:`${grant.parentCardId}:0`,grantId:String(grant.grantId),patternId:"auto-break-ride-instance-grant-v1",review:"Temporary AUTO copied from the exact prior Vanguard to this exact Rider instance until end of the current turn."};
    const definition={id,cardId:String(rider.cardId),kind:"AUTO",printedText:spec.abilityText,requiredLocation:["vanguard"],trigger:{status:"recognized-trigger",...spec.childTrigger},conditions:spec.childConditions||[],conditionsReviewed:true,costs:spec.childCosts, costsReviewed:true,choicesReviewed:true,optional:(spec.childCosts||[]).length>0,once:spec.usageRestriction?.type==="once-per-turn",usageRestriction:spec.usageRestriction||null,consumeUsageOnTrigger:spec.consumeUsageOnTrigger===true,source,effects:spec.childEffects,grantParentCardId:String(grant.parentCardId),grantParentInstanceId:String(grant.parentInstanceId),grantId:String(grant.grantId),grantRiderInstanceId:riderId};
    return{id,cardId:String(rider.cardId),kind:"AUTO",raw:spec.abilityText,printedText:spec.abilityText,definition,trigger:definition.trigger,conditions:definition.conditions,costs:definition.costs,requiredLocation:definition.requiredLocation,once:definition.once,usageRestriction:definition.usageRestriction,consumeUsageOnTrigger:definition.consumeUsageOnTrigger,canDecline:definition.optional,conditionStatus:"modeled",costStatus:definition.costs.length?"supported-cost":"no-cost",choiceStatus:"modeled",effects:definition.effects};
  }
  function createTemporaryGrantedAbility(grant,instance,currentTurnId){
    const controllerId=String(instance?.controllerPlayerId||""),parentCardId=String(grant?.parentCardId||""),parentAbilityId=String(grant?.parentAbilityId||""),grantId=String(grant?.grantId||""),granted=grant?.grantedAbility;
    if(!controllerId||!instance?.uid||String(grant?.instanceId||"")!==String(instance.uid)||String(grant?.parentInstanceId||"")!==String(instance.uid)||String(grant?.controllerPlayerId||"")!==controllerId||Number(grant?.turnId)!==Number(currentTurnId)||parentCardId!==String(instance.cardId||"")||!parentAbilityId||!grantId||granted?.kind!=="AUTO"||!Array.isArray(granted.effects)||!Array.isArray(granted.requiredLocation)||!Array.isArray(granted.costs)||!Array.isArray(granted.conditions))return null;
    const id=`${instance.uid}:temporary:${grantId}`,source={dataset:"temporary granted ability",parentCardId,parentAbilityId,parentInstanceId:String(instance.uid),instanceId:String(instance.uid),grantId,controllerPlayerId:controllerId,turnId:Number(currentTurnId),patternId:"auto-temporary-instance-grant-v1",review:"Temporary AUTO is copied from the exact reviewed ability definition to one source-card instance and expires at the controller's turn end."};
    const definition={...JSON.parse(JSON.stringify(granted)),id,cardId:String(instance.cardId),source,grantParentCardId:parentCardId,grantParentAbilityId:parentAbilityId,grantParentInstanceId:String(instance.uid),grantInstanceId:String(instance.uid),grantControllerPlayerId:controllerId,grantTurnId:Number(currentTurnId),grantId};
    return{id,cardId:String(instance.cardId),kind:"AUTO",raw:definition.printedText,printedText:definition.printedText,definition,trigger:definition.trigger,conditions:definition.conditions,costs:definition.costs,requiredLocation:definition.requiredLocation,once:definition.once===true,usageRestriction:definition.usageRestriction||null,consumeUsageOnTrigger:definition.consumeUsageOnTrigger===true,canDecline:definition.optional===true,conditionStatus:"modeled",costStatus:definition.costs.length?"supported-cost":"no-cost",choiceStatus:"modeled",effects:definition.effects};
  }
  function compilePacificaSoulCycleDefinition(cardId,abilityId,kind,printedText){
    if(String(cardId)!=="cfa-1954"||abilityId!=="cfa-1954:1"||kind!=="ACT")return null;
    const expected="ACT [Soul]: [Counter Blast 1 & Choose a unit named \"Top Idol, Pacifica\" from your RC, and put it into your soul] Put this card into your hand, choose up to one of your «Bermuda Triangle» rear-guards, and return it to your hand.";
    if(normalizePrintedText(printedText).replace(/[“”]/g,'"')!==expected)return null;
    return{id:abilityId,cardId:String(cardId),kind,printedText,activationWindow:"main",requiredLocation:["soul"],costs:[{type:"counter-blast",count:1}],costsReviewed:true,conditionsReviewed:true,choicesReviewed:true,optional:false,effects:[{op:"pacifica-soul-cycle",target:"controller",requiredName:"Top Idol, Pacifica",returnClan:"Bermuda Triangle"}],source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",officialReference:"https://en.cf-vanguard.com/cardlist/",patternId:"act-soul-counter-blast-named-unit-soul-source-hand-clan-return-v1",review:"Exact Pacifica ACT. The source must be this controller's Pacifica instance in Soul during Main Phase; Counter Blast 1 is paid, an exact Top Idol, Pacifica instance is moved from that controller's RC to Soul, then this source moves from Soul to hand, and the controller may return up to one different Bermuda Triangle Rear-Guard to hand. The server revalidates all three instance identities before committing."}};
  }
  function compileActDamageZoneAngelFeatherVanguardPowerDefinition(cardId,abilityId,kind,printedText){
    const card=String(cardId),cardNumber={"cfa-911":"BT09/083EN","cfa-913":"BT09/078EN","cfa-916":"BT09/076EN"}[card];
    if(!cardNumber||abilityId!==`${card}:0`||kind!=="ACT")return null;
    const text=normalizePrintedText(printedText).replace(/[“”]/g,'"');
    const expected="ACT [Damage Zone]: [Turn this card from face up to face down] Choose your «Angel Feather» vanguard, and that unit gets power +3000 until end of turn.";
    if(text!==expected)return null;
    return{id:abilityId,cardId:card,kind,printedText,activationWindow:"main",requiredLocation:["damage"],costs:[{type:"source-turn-face-down",count:1}],costsReviewed:true,conditionsReviewed:true,choicesReviewed:true,optional:false,effects:[{op:"modify-power-target",target:"chosen",amount:3000,duration:"turn",targetFilter:{controller:"source-controller",cardType:"unit",zone:"vanguard",clan:"Angel Feather"}}],source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",officialReference:`https://en.cf-vanguard.com/cardlist/?cardno=${encodeURIComponent(cardNumber)}`,officialCardNumber:cardNumber,setCode:"BT09",patternId:"act-damage-zone-turn-self-face-down-angel-feather-vanguard-power-turn-v1",review:"Exact ACT template. Only this exact face-up source instance in its controller's Damage Zone can pay by turning itself face down; it then targets that controller's Angel Feather Vanguard for +3000 until end of turn. The server revalidates the source instance, location, face-up state, player, timing, and target before committing."}};
  }
  const DRAGONTREE_MASQUE_SEARCH_CARD_IDS = new Set(["cfa-10830", "cfa-10850", "cfa-11627", "cfa-11952"]);
  const DRAGONTREE_MASQUE_SEARCH_TEXT = 'AUTO: When this unit is placed on RC, COST [Counter Blast 1 & Soul Blast 1], choose one of your RC without any Dragontree markers, and put a Dragontree marker. Search your deck for up to one "Masque of Hydragrum", reveal it and put it into your hand, and shuffle your deck.';
  function compileDragontreeMasqueSearchDefinition(cardId, abilityId, kind, printedText) {
    const card = String(cardId || "");
    if (!DRAGONTREE_MASQUE_SEARCH_CARD_IDS.has(card) || abilityId !== `${card}:0` || kind !== "AUTO") return null;
    const normalized = normalizePrintedText(printedText).replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, " ").trim();
    const abilityText = normalized.replace(/\s*\(SHIFT \+ left click to get a Dragontree Marker\)\s*$/i, "").trim();
    if (abilityText !== DRAGONTREE_MASQUE_SEARCH_TEXT) return null;
    return {
      id: abilityId,
      cardId: card,
      kind,
      printedText,
      requiredLocation: ["rear-guard"],
      trigger: { status: "recognized-trigger", eventType: "card.placed", subject: "source", circles: ["rear-guard"] },
      costs: [{ type: "counter-blast", count: 1 }, { type: "soul-blast", count: 1 }],
      conditionsReviewed: true,
      costsReviewed: true,
      choicesReviewed: true,
      optional: false,
      effects: [
        { op: "place-circle-marker", target: "chosen-controller-circle", markerType: "Dragontree", circleTypes: ["rear-guard"] },
        { op: "search-deck-same-name-to-hand", target: "controller", maximum: 1, cardName: "Masque of Hydragrum" }
      ],
      source: {
        dataset: "Cardfight Area snapshot",
        snapshotDate: "2025-05-09",
        patternId: "auto-rc-placement-counter-soul-blast-dragontree-marker-masque-search-v1",
        review: "Exact four-card catalog template. Only this source instance's RC placement triggers; its controller pays Counter Blast 1 and Soul Blast 1, chooses an unmarked own Rear-Guard Circle for a Dragontree marker, then may search up to one exact-name Masque of Hydragrum, reveal and add it, and shuffle."
      }
    };
  }
  function compileAutoOwnBoostSoulChargeDefinition(cardId,abilityId,kind,printedText){
    const cardKey=String(cardId||""),specs={
      "cfa-3042":{index:0,generationBreak:true,printed:"AUTO [RC] Generation Break 1 (This ability is active if you have one or more face up G units in total on your VC or G zone): When this unit boosts, Soul Charge 1."},
      "cfa-3392":{index:0,generationBreak:true,printed:"AUTO [RC] Generation Break 1 (This ability is active if you have one or more face up G units in total on your VC or G zone): When this unit boosts, Soul Charge 1."},
      "cfa-4535":{index:0,generationBreak:true,printed:"AUTO [RC] Generation Break 1: When this unit boosts, Soul Charge 1."},
      "cfa-6022":{index:0,generationBreak:false,printed:"AUTO [RC]: When it boosts, Soul Charge 1."},
      "cfa-1691":{index:1,generationBreak:false,optional:true,boostedUnitClan:"Genesis",boostedUnitGradeEquals:3,printed:"AUTO [RC]: When this unit boosts a grade 3 «Genesis», you may Soul Charge 1."},
      "cfa-10081":{index:0,generationBreak:false,optional:true,boostedUnitGradeAtLeast:2,printed:"AUTO [RC]: When this unit boosts a grade 2 or greater unit, you may Soul Charge 1."}
    },spec=specs[cardKey],normalized=normalizePrintedText(printedText).replace(/[’‘]/g,"'").replace(/[“”]/g,'"').replace(/\s+/g," ").trim();
    if(!spec||kind!=="AUTO"||abilityId!==`${cardKey}:${spec.index}`||normalized!==spec.printed)return null;
    const trigger={status:"recognized-trigger",eventType:"unit.boosted",subject:"source",circles:[]};
    for(const key of ["boostedUnitClan","boostedUnitGradeEquals","boostedUnitGradeAtLeast"])if(spec[key]!=null)trigger[key]=spec[key];
    return{id:abilityId,cardId:cardKey,kind,printedText,requiredLocation:["rear-guard"],trigger,conditions:spec.generationBreak?[{type:"generation-break",count:1}]:[],costs:[],conditionsReviewed:true,costsReviewed:true,choicesReviewed:true,optional:spec.optional===true,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",patternId:"auto-own-boost-soul-charge-v1",review:"Exact catalog wording for six records. Only the exact Rear-Guard instance that actually boosted can trigger; Generation Break, boosted-unit grade/clan filters, and optionality are preserved. The effect Soul Charges one card."},effects:[{op:"soul-charge",target:"controller",count:1}]};
  }
  function compileAutoBoostedClanVanguardHitSoulChargeDefinition(cardId,abilityId,kind,printedText){
    const cardKey=String(cardId||""),specs={
      "cfa-1353":{clan:"Genesis",cardNumber:"TD13/010EN",officialReference:"https://en.cf-vanguard.com/cardlist/?cardno=TD13%2F010EN&expansion=39&view=text",officialTextVerified:true},
      "cfa-454":{clan:"Dark Irregulars",cardNumber:"BT07/036EN",officialReference:"https://en.cf-vanguard.com/cardlist/?cardno=BT07%2F036EN&expansion=13&view=text",officialTextVerified:false},
      "cfa-788":{clan:"Pale Moon",cardNumber:"BT07/031EN",officialReference:"https://en.cf-vanguard.com/cardlist/?cardno=BT07%2F031EN&expansion=13&view=text",officialTextVerified:false}
    },spec=specs[cardKey],normalized=normalizePrintedText(printedText).replace(/[’‘]/g,"'").replace(/[“”]/g,'"').replace(/\s+/g," ").trim();
    const exactPrinted=spec&&`AUTO [RC]: When an attack hits a vanguard during the battle that this unit boosted a «${spec.clan}», you may Soul Charge 1.`;
    if(!spec||kind!=="AUTO"||abilityId!==`${cardKey}:0`||normalized!==exactPrinted)return null;
    return{id:abilityId,cardId:cardKey,kind,printedText,requiredLocation:["rear-guard"],trigger:{status:"recognized-trigger",eventType:"attack.hit",subject:"booster",targetLocation:"vanguard",requiresBoostedBattle:true,boostedUnitClan:spec.clan,circles:[]},conditions:[],costs:[],conditionsReviewed:true,costsReviewed:true,choicesReviewed:true,optional:true,canDecline:true,source:{dataset:"Cardfight Area snapshot",snapshotDate:"2025-05-09",officialCardNumber:spec.cardNumber,officialReference:spec.officialReference,patternId:"auto-boosted-clan-vanguard-hit-soul-charge-v1",review:spec.officialTextVerified?"Exact ability text and card number checked against the Bushiroad official card list. The controller may Soul Charge 1 only when this exact Rear-Guard instance boosted a unit of the printed clan and that attack hit the opposing Vanguard in the same battle.":"Exact text is from the local Cardfight Area snapshot; the official individual card-list page is recorded but its text could not be retrieved during review. Keep whole-card verification pending primary-text confirmation. The controller may Soul Charge 1 only when this exact Rear-Guard instance boosted a unit of the printed clan and that attack hit the opposing Vanguard in the same battle."},effects:[{op:"soul-charge",target:"controller",count:1}]};
  }
  const VANGUARD_TOP_SEVEN_QUINTUPLET_HAND_MEMORY_SOURCES=Object.freeze({
    "cfa-11524":{cardNumber:"DZ-BT02/EX01EN",officialReference:"https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT02%2FEX01EN",officialTextVerified:false},
    "cfa-11544":{cardNumber:"DZ-BT02/EX03EN",officialReference:"https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT02%2FEX03EN",officialTextVerified:true},
    "cfa-11556":{cardNumber:"DZ-BT02/EX05EN",officialReference:"https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT02%2FEX05EN",officialTextVerified:true},
    "cfa-11605":{cardNumber:"DZ-BT02/EX07EN",officialReference:"https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT02%2FEX07EN",officialTextVerified:true},
    "cfa-11669":{cardNumber:"DZ-BT02/EX09EN",officialReference:"https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT02%2FEX09EN",officialTextVerified:true}
  });
  function compileVanguardTopSevenQuintupletHandMemoryDefinition(cardId,abilityId,kind,printedText){
    const id=String(cardId||""),source=VANGUARD_TOP_SEVEN_QUINTUPLET_HAND_MEMORY_SOURCES[id];
    if(!source||kind!=="AUTO"||abilityId!==`${id}:0`)return null;
    const text=normalizePrintedText(printedText).replace(/[’‘]/g,"'").replace(/\s+/g," ").trim();
    const expected="AUTO: When this unit is placed on VC, look at the top seven cards of your deck, choose up to two <Quintuplet> from among them, reveal them, choose a card from among the revealed cards, put it into hand, put the rest of the revealed cards into memory, and shuffle the deck.";
    if(text!==expected)return null;
    return{id:abilityId,cardId:id,kind,printedText,requiredLocation:["vanguard"],trigger:{status:"recognized-trigger",eventType:"card.placed",subject:"source",circles:["vanguard"]},conditions:[],conditionsReviewed:true,costs:[],costsReviewed:true,choicesReviewed:true,optional:false,canDecline:false,source:{dataset:"Bushiroad official card list",snapshotDate:"2026-11-06",officialCardNumber:source.cardNumber,officialReference:source.officialReference,officialTextVerified:source.officialTextVerified,rulesReference:"https://en.cf-vanguard.com/wordpress/wp-content/uploads/Cardfight-Vanguard-Comprehensive-Rules-4.52.pdf",patternId:"auto-vanguard-placement-top-seven-two-quintuplets-to-hand-memory-v1",review:source.officialTextVerified?"Exact shared AUTO checked against this card's Bushiroad official card-list entry. Only placement of this exact source instance on VC triggers it. The controller may choose zero, one, or two matching Quintuplet cards from the top seven. If any are selected, they are revealed and one is chosen for hand; any other selected card goes to the Order Zone as Memory. The remaining looked-at cards are shuffled back. If zero are selected, no card is moved by the subsequent choice instructions, and the looked-at cards are shuffled back, consistent with Comprehensive Rules 4.52 sections 1.3.2 and 1.3.5.1.":"The local catalog text matches this five-card family. The official card-list page is recorded, but this card's entry was not retrievable for text comparison during this pass; keep this ability compiled and tested, but unverified pending primary-text confirmation. Resolution follows the common exact text verified on the four companion Bushiroad entries.",},effects:[{op:"search-top-up-to-two-filtered-one-to-hand-rest-to-memory",target:"controller",lookCount:7,maximum:2,filter:{race:"Quintuplet"},destination:"memory",shuffle:true}]};
  }
  function compileAbilityDefinition(cardId, abilityId, kind, printedText, cardContext) {
    const anyTargetPaidAttack=compileAutoAnyTargetAttackCounterSoulPowerDefinition(cardId,abilityId,kind,printedText);if(anyTargetPaidAttack)return anyTargetPaidAttack;
    const boostPowerBattleEndSoulDraw=compileBoostPowerThenBattleEndSoulDrawDefinition(cardId,abilityId,kind,printedText);if(boostPowerBattleEndSoulDraw)return boostPowerBattleEndSoulDraw;
    const interceptShield=compileInterceptShieldDefinition(cardId,abilityId,kind,printedText);if(interceptShield)return interceptShield;
    const quintupletSearch=compileVanguardTopSevenQuintupletHandMemoryDefinition(cardId,abilityId,kind,printedText);if(quintupletSearch)return quintupletSearch;
    const orderZoneAttackedBindInstead=compileOrderZoneAttackedBindInsteadDefinition(cardId,abilityId,kind,printedText);if(orderZoneAttackedBindInstead)return orderZoneAttackedBindInstead;
    const namedImaginaryGiftStride=compileNamedImaginaryGiftStrideDefinition(cardId,abilityId,kind,printedText);if(namedImaginaryGiftStride)return namedImaginaryGiftStride;
    const interceptAbilitySuppression=compileContinuousFrontRowInterceptAbilitySuppressionDefinition(cardId,abilityId,kind,printedText);if(interceptAbilitySuppression)return interceptAbilitySuppression;
    const boostedClanHitSoulCharge=compileAutoBoostedClanVanguardHitSoulChargeDefinition(cardId,abilityId,kind,printedText);if(boostedClanHitSoulCharge)return boostedClanHitSoulCharge;
    const ownBoostSoulCharge=compileAutoOwnBoostSoulChargeDefinition(cardId,abilityId,kind,printedText);if(ownBoostSoulCharge)return ownBoostSoulCharge;
    const breakRide = compileBreakRideAbilityDefinition(cardId, abilityId, kind, printedText);
    if (breakRide) return breakRide;
    const pacificaSoulCycle = compilePacificaSoulCycleDefinition(cardId, abilityId, kind, printedText);
    if (pacificaSoulCycle) return pacificaSoulCycle;
    const damageZoneAngelFeatherPower = compileActDamageZoneAngelFeatherVanguardPowerDefinition(cardId, abilityId, kind, printedText);
    if (damageZoneAngelFeatherPower) return damageZoneAngelFeatherPower;
    const dragontreeMasqueSearch = compileDragontreeMasqueSearchDefinition(cardId, abilityId, kind, printedText);
    if (dragontreeMasqueSearch) return dragontreeMasqueSearch;
    const personaShieldTicket = compilePersonaShieldTicketDefinition(cardId, abilityId, kind, printedText);
    if (personaShieldTicket) return personaShieldTicket;
    const personaShieldProtection = compilePersonaShieldHandProtectionDefinition(cardId, abilityId, kind, printedText);
    if (personaShieldProtection) return personaShieldProtection;
    const treasureHitIds = new Set(["cfa-7622", "cfa-7623", "cfa-7624", "cfa-7625", "cfa-7626", "cfa-7627"]);
    const treasureHitText = "AUTO [VC/RC]: When its attack hits, choose one of your VC or RC without any Treasures markers, and put a Treasures marker.";
    const normalizedTreasureText = normalizePrintedText(printedText).replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, " ").trim();
    if (treasureHitIds.has(String(cardId)) && kind === "AUTO" && normalizedTreasureText === treasureHitText && abilityId === `${cardId}:0`) {
      return { id: abilityId, cardId, kind, printedText, requiredLocation: ["vanguard", "rear-guard"],
        trigger: { status: "recognized-trigger", eventType: "attack.hit", subject: "source", circles: [] },
        conditionsReviewed: true, costsReviewed: true, choicesReviewed: true,
        source: { dataset: "Bushiroad official card list", patternId: "auto-own-attack-hit-place-treasures-marker-v1", review: "Exact six-card AUTO family. Requires this exact source's attack to hit; the controller privately chooses one of their VC/RC circles without a Treasures marker." },
        effects: [{ op: "place-circle-marker", target: "chosen-controller-circle", markerType: "Treasures", circleTypes: ["vanguard", "rear-guard"] }] };
    }
    for (const compiler of abilityDefinitionCompilers) {
      const definition = compiler(cardId, abilityId, kind, printedText, cardContext);
      if (definition) return definition;
    }
    return null;
  }
  function compileOrderZoneAttackedBindInsteadDefinition(cardId,abilityId,kind,printedText){
    const specs={"cfa-12754":{cardNumber:"DZ-SS01/025EN",officialReference:"https://en.cf-vanguard.com/cardlist/?cardno=DZ-SS01%2F025EN"},"cfa-12756":{cardNumber:"DZ-SS01/021EN",officialReference:"https://en.cf-vanguard.com/cardlist/?cardno=DZ-SS01%2F021EN"},"cfa-12758":{cardNumber:"DZ-SS01/023EN",officialReference:"https://en.cf-vanguard.com/cardlist/?cardno=DZ-SS01%2F023EN"}},cardKey=String(cardId||""),spec=specs[cardKey],printed="AUTO [Order Zone] 1/Turn: When your unit is attacked, choose one of your rear-guards not being attacked, move it to GC, and it gets \"[CONT]: When this unit would be retired from GC, bind it instead of retiring.\" until end of that battle.",normalized=normalizePrintedText(printedText).replace(/[’‘]/g,"'").replace(/[“”]/g,'"').replace(/\s+/g," ").trim().replace(/\[cont\]/ig,"[CONT]").replace(/\[order zone\]/ig,"[Order Zone]");
    if(!spec||kind!=="AUTO"||abilityId!==`${cardKey}:0`||normalized!==printed)return null;
    return{id:abilityId,cardId:cardKey,kind,printedText,requiredLocation:["order"],trigger:{status:"recognized-trigger",eventType:"attack.declared",subject:"any",subjectControllerRelation:"source-controller",turnRelation:"opponent",requiredPhase:"battle",requiredTimingWindow:"attack-declared",circles:[]},conditions:[],costs:[],usageRestriction:{type:"once-per-turn",scope:"ability-instance",reset:"turn"},once:true,consumeUsageOnTrigger:true,conditionsReviewed:true,costsReviewed:true,choicesReviewed:true,optional:false,source:{dataset:"Bushiroad official card list",officialCardNumber:spec.cardNumber,officialReference:spec.officialReference,patternId:"auto-order-zone-attacked-rearguard-to-guardian-bind-v1",review:"Exact wording and card number verified against Bushiroad official card-list entries. It triggers from an opponent's declared attack on one of this order's controller's units, once per turn. The controller chooses a different friendly Rear-Guard and moves that exact instance to Guardian Circle; the battle-scoped replacement binds it instead of retiring it from GC."},effects:[{op:"move-rearguard-to-guardian-bind-instead",target:"chosen",targetFilter:{controller:"source-controller",cardType:"unit",zone:"rear-guard",notBeingAttacked:true},destination:"guardian",duration:"battle",replacement:"bind-instead-of-retiring"}]};
  }
  function compileNamedImaginaryGiftStrideDefinition(cardId,abilityId,kind,printedText){
    const specs={
      "cfa-10780":{vanguard:"Blue Sky Knight, Altmile",giftType:"Force",cardNumber:"D-PV01/002EN"},
      "cfa-11106":{vanguard:"Supremacy Dragon, Claret Sword Dragon",giftType:"Force",cardNumber:"D-PV01/005EN"},
      "cfa-11108":{vanguard:"Sunrise Ray Knight, Gurguit",giftType:"Accel",cardNumber:"D-PV01/006EN"},
      "cfa-11110":{vanguard:"Mythic Beast, Fenrir",giftType:"Force",cardNumber:"D-PV01/007EN"},
      "cfa-11112":{vanguard:"Dragonic Blademaster",giftType:"Force",cardNumber:"D-PV01/008EN"},
      "cfa-11116":{vanguard:"Emperor Dragon, Gaia Emperor",giftType:"Accel",cardNumber:"D-PV01/010EN"},
      "cfa-11118":{vanguard:"Stealth Rogue of Revelation, Yasuie",giftType:"Accel",cardNumber:"D-PV01/011EN"},
      "cfa-11120":{vanguard:"Dragonic Vanquisher",giftType:"Accel",cardNumber:"D-PV01/012EN"},
      "cfa-11122":{vanguard:"Exxtreme Battler, Victor",giftType:"Accel",cardNumber:"D-PV01/013EN"},
      "cfa-11124":{vanguard:"Great Cosmic Hero, Grandgallop",giftType:"Force",cardNumber:"D-PV01/014EN"},
      "cfa-11126":{vanguard:"Alter Ego Messiah",giftType:"Force",cardNumber:"D-PV01/015EN"},
      "cfa-11128":{vanguard:"Exceptional Expertise, Rising Nova",giftType:"Force",cardNumber:"D-PV01/016EN"},
      "cfa-11132":{vanguard:"Masked Magician, Harri",giftType:"Accel",cardNumber:"D-PV01/018EN"},
      "cfa-11136":{vanguard:"Miracle Voice, Lauris",giftType:"Force",cardNumber:"D-PV01/021EN"},
      "cfa-11138":{vanguard:"One Who Surpasses the Storm, Thavas",giftType:"Accel",cardNumber:"D-PV01/022EN"},
      "cfa-11142":{vanguard:"Famous Professor, Bigbelly",giftType:"Accel",cardNumber:"D-PV01/024EN"},
      "cfa-11144":{vanguard:"Ranunculus Flower Maiden, Ahsha",giftType:"Force",cardNumber:"G-TD03/001EN"},
      "cfa-11146":{vanguard:"Chronojet Dragon",giftType:"Force",cardNumber:"D-PV01/019EN"}
    };
    const spec=specs[String(cardId)],normalized=normalizePrintedText(printedText).replace(/[’‘]/g,"'").replace(/[“”]/g,'"');
    if(!spec||kind!=="ACT"||abilityId!==`${cardId}:0`)return null;
    const match=normalized.match(/^ACT\s*\[G Zone\]:\s*If your vanguard is a grade 3 ["']([^"']+)["'], and you did not get an Imaginary Gift this fight, COST \[choose one or more cards from hand with the sum of their grades being 3 or greater, and discard them\], and Stride this card on your VC from face down\. Then, COST \[turn a card(?: from G zone)? with the same card name as this unit face up\], and get two Imaginary Gift:(Force|Accel)\.$/i);
    if(!match||match[1]!==spec.vanguard||match[2]!==spec.giftType)return null;
    const reference=`https://en.cf-vanguard.com/cardlist/?cardno=${encodeURIComponent(spec.cardNumber)}`;
    return{id:abilityId,cardId:String(cardId),kind,printedText,requiredLocation:["g-zone"],activationWindow:"stride",optional:false,
      conditions:[{type:"controller-vanguard-grade-equals",count:3},{type:"controller-vanguard-name-contains",value:spec.vanguard,exact:true},{type:"controller-has-no-imaginary-gift-this-fight"},{type:"controller-can-stride"},{type:"controller-has-same-name-face-down-g-unit-in-g-zone"}],
      costs:[{type:"discard-grade-sum",minimumGrade:3}],conditionsReviewed:true,costsReviewed:true,choicesReviewed:true,
      source:{dataset:"Bushiroad official card list",officialCardNumber:spec.cardNumber,officialReference:reference,officialReferences:[reference],patternId:"act-gzone-named-vanguard-double-imaginary-gift-stride-v1",review:"Exact 18-card G-zone ACT family. Requires the controller's exact grade-3 named Vanguard, no Imaginary Gift acquired this fight, a legal Stride timing window, and another face-down same-name G Unit in G zone. The controller discards a hand selection with total grade at least 3, Strides this exact source, turns one other same-name G Unit face up, then chooses and receives two printed Force or Accel gifts."},
      effects:[{op:"stride-source-from-g-zone",target:"source",requireFaceDown:true},{op:"flip-same-name-g-zone-face-up",target:"selected-g-zone-card",requireFaceDown:true},{op:"grant-imaginary-gifts",target:"controller",giftType:spec.giftType,count:2}]};
  }
  function parseCardAbilities(card) {
    const text=String(card?.text||"");
    const starts=[...text.matchAll(/(?:^|\n)\s*(?:\[(Divine Skill)\]\s*-\s*)?(?:\[(AUTO|ACT|CONT)\]|(AUTO|ACT|CONT))\s*:?/gi)].map(match=>{const labelOffset=match[0].search(/(?:\[(?:AUTO|ACT|CONT)\]|AUTO|ACT|CONT)/i);return{index:match.index,rawStart:match.index+match[0].length,printedStart:match.index+Math.max(labelOffset,0),kind:String(match[2]||match[3]).toUpperCase(),divineSkill:Boolean(match[1]),inferred:false}});
    const legacyLimitBreak=/(?:^|\n)\s*((?:\[(?:VC|RC|VC\/RC)\]\s*)?Limit Break\s+\d+\s*\(This ability is active if you have\s+(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+or more damage\)\s*:\s*)/gi;
    for(const match of text.matchAll(legacyLimitBreak)){
      const prefix=match[1],offset=match[0].lastIndexOf(prefix),index=match.index+offset;
      if(starts.some(item=>index>=item.index&&index<item.rawStart))continue;
      starts.push({index,rawStart:index,printedStart:index,kind:"AUTO",inferred:true});
    }
    starts.sort((a,b)=>a.index-b.index);
    const parsed = starts.map((item,index)=>{
      const end=starts[index+1]?.index??text.length,raw=stripKnownCardCatalogControlHints(text.slice(item.rawStart,end)),printedText=stripKnownCardCatalogControlHints(text.slice(item.printedStart,end)),kind=item.kind,abilityId=String(card.id||"")+":"+index;
      const trigger=kind==="AUTO"?compileAutoTrigger(raw):null,costInfo=parseAbilityCosts(raw),conditionInfo=parseAbilityConditions(raw),divineSkillPrintedText=item.divineSkill?stripKnownCardCatalogControlHints(text.slice(item.index,end)).trim():printedText,compiledDefinition=getAbilityDefinition(String(card.id||"")+":"+index,divineSkillPrintedText)||getAbilityDefinition(String(card.id||"")+":"+index,printedText)||compileAbilityDefinition(String(card.id||""),abilityId,kind,printedText,card),officialSentinelSource=compiledDefinition?officialSentinelCardSource(String(card.id||""),compiledDefinition.source?.patternId,compiledDefinition.source?.review||"Exact card ability text"):null,annotatedDefinition=officialSentinelSource?{...compiledDefinition,source:officialSentinelSource}:compiledDefinition,definition=item.divineSkill&&annotatedDefinition?{...annotatedDefinition,printedText:divineSkillPrintedText,divineSkill:true,once:true,usageRestriction:{type:"once-per-fight",scope:"divine-skill-player",reset:"fight"}}:annotatedDefinition,usageRestriction=item.divineSkill?{type:"once-per-fight",scope:"divine-skill-player",reset:"fight"}:parseAbilityUsageRestriction(raw)||definition?.usageRestriction||null,hasUnparsedConditions=conditionInfo.status==="needs-review"&&!definition?.conditionsReviewed&&!definition?.conditions?.length&&! ["cont-rc-normal-order-power-v1","cont-rc-order-played-power-v1","cont-rc-opponent-vanguard-grade-power-v1","cont-rc-controller-vanguard-grade-power-v1","cont-rc-own-turn-named-grade-vanguard-power-v1","cont-named-soul-card-power-v1","cont-rc-gc-opponent-check-trigger-power-shield-v1","cont-rc-vanguard-grade-or-damage-power-shield-v1","cont-great-daiyusha-limit-break-critical-v1","cont-vanguard-soul-name-threshold-critical-v1","auto-ride-deck-or-stride-cost-discard-draw-v1"].includes(definition?.source?.patternId),hasUnparsedChoices=definition?.choicesReviewed!==true&&(/\b(?:choose|select|target)\b/i.test(raw)||(/\bmay\b/i.test(raw)&&!/\bmay pay the cost\b/i.test(raw))||Boolean(definition?.effects?.some(step=>step.op==="draw-then-discard"||step.op==="discard-from-hand"))||definition?.source?.patternId==="auto-placement-top-five-grade-three-search-discard-v1")&&definition?.source?.patternId!=="act-source-to-soul-choose-friendly-power-turn-v1"&&definition?.source?.patternId!=="auto-rc-placement-choose-friendly-clan-power-turn-v1"&&definition?.source?.patternId!=="auto-hollow-placement-retire-turn-end-v1"&&definition?.source?.patternId!=="auto-afterimage-opponent-bound-card-to-hand-return-source-v1"&&definition?.source?.patternId!=="auto-charge-effect-placement-bottom-deck-after-battle-v1"&&definition?.source?.patternId!=="auto-gc-retire-optional-source-to-soul-v1"&&definition?.source?.patternId!=="auto-gc-protect-attacked-vanguard-named-drop-counter-charge-v1"&&![ "auto-forerunner-same-clan-ride-call-source-v1","auto-gc-discard-protect-attacked-unit-v1","auto-gc-protect-then-conditional-discard-v1","auto-gc-sentinel-protect-friendly-unit-v1","auto-vanguard-placement-draw-discard-v1","auto-placement-top-five-grade-three-search-discard-v1","auto-boosted-battle-close-source-to-soul-power-v1","auto-hand-ride-phase-discard-self-search-top-five-grade-two-v1","auto-boosting-unit-attack-hit-discard-draw-v1","auto-rode-upon-optional-source-call-v1","auto-drive-check-front-trigger-critical-turn-v1","auto-revelation-keyword-v1","auto-ride-phase-discard-source-call-rested-v1","auto-rc-vanguard-boost-soul-blast-draw-discard-v1","auto-rc-vanguard-boost-draw-discard-v1","act-rest-discard-draw-v1","act-vanguard-counter-blast-unlock-friendly-locked-v1","act-rest-source-front-row-ally-power-v1" ].includes(definition?.source?.patternId),hasUnparsedCosts=costInfo.status==="needs-review"&&!definition?.keywords?.includes("g-guardian-heal-cost-substitute")&&definition?.source?.patternId!=="auto-rc-vanguard-boost-draw-discard-v1"&&definition?.source?.patternId!=="auto-placement-top-five-grade-three-search-discard-v1"&&definition?.source?.patternId!=="auto-g-guardian-discard-bind-heal-charge-choice-v1"&&definition?.source?.patternId!=="auto-g-guardian-named-call-discard-grade-one-draw-v1";
      return {id:abilityId,cardId:String(card.id||""),kind,raw,printedText:item.divineSkill?divineSkillPrintedText:printedText,divineSkill:item.divineSkill===true,definition,effects:definition?.effects||null,gb:Number(raw.match(/(?:Generation\s*Break|GB)\s*[-( ]?\s*(\d+)/i)?.[1]||0),once:Boolean(usageRestriction||definition?.once),usageRestriction,consumeUsageOnTrigger:definition?.consumeUsageOnTrigger===true,requiredLocation:definition?.requiredLocation||parseAbilityLocation(raw),requiredCircle:definition?.requiredCircle||[],costAlternatives:definition?.costAlternatives||costInfo.costAlternatives,trigger:definition?.trigger?{...trigger,...definition.trigger,circles:definition.trigger.circles||trigger?.circles||[]}:definition?.source?.patternId==="auto-ride-phase-discard-soul-blast-bottom-deck-draw-v1"?{...trigger,turnRelation:"controller"}:trigger,costs:["auto-g-guardian-discard-bind-heal-charge-choice-v1","auto-g-guardian-named-call-discard-grade-one-draw-v1","act-rc-return-named-grade-from-drop-to-deck-bottom-named-grade-power-v1"].includes(definition?.source?.patternId)?definition.costs:["auto-gc-protect-then-conditional-discard-v1","auto-vanguard-placement-draw-discard-v1","auto-placement-top-five-grade-three-search-discard-v1"].includes(definition?.source?.patternId)?[]:costInfo.costs,conditions:["cont-rc-opponent-vanguard-grade-power-v1","cont-rc-controller-vanguard-grade-power-v1","auto-rode-upon-draw-quick-shield-v1","auto-gc-protect-then-conditional-discard-v1","cont-vanguard-missed-attack-hit-effects-v1","cont-vanguard-limit-break-4-active-at-three-or-less-v1","cont-crest-vanguard-limit-break-4-active-at-three-or-less-v1","auto-placement-top-five-grade-three-search-discard-v1","auto-hollow-placement-retire-turn-end-v1","auto-gc-protect-attacked-vanguard-named-drop-counter-charge-v1","cont-rc-gc-opponent-check-trigger-power-shield-v1"].includes(definition?.source?.patternId)?[]:definition?.source?.patternId==="auto-afterimage-opponent-bound-card-to-hand-return-source-v1"?(definition.conditions||[]):(definition?.conditions||conditionInfo.conditions),conditionStatus:definition?.conditions?.length?"modeled":["cont-memory-distinct-race-power-or-shield-v1","cont-vc-rc-turn-clan-soul-threshold-power-v1","cont-vc-rc-clan-soul-threshold-power-v1","cont-rc-own-turn-drop-count-power-v1","cont-rc-order-played-power-v1","cont-rc-opponent-vanguard-grade-power-v1","cont-rc-controller-vanguard-grade-power-v1","cont-vanguard-soul-name-power-critical-v1","auto-g-guardian-discard-bind-heal-charge-choice-v1","auto-gc-protect-attacked-vanguard-named-drop-counter-charge-v1","cont-no-other-field-card-name-power-v1","cont-rc-controlled-rearguard-named-unit-power-v1","cont-gc-named-grade-vanguard-shield-v1","cont-vc-rc-non-clan-field-power-penalty-v1","cont-rc-gc-named-grade-vanguard-power-shield-v1"].includes(definition?.source?.patternId)?"modeled":["auto-rode-upon-draw-quick-shield-v1","auto-gc-protect-then-conditional-discard-v1","cont-vanguard-missed-attack-hit-effects-v1","cont-vanguard-limit-break-4-active-at-three-or-less-v1","cont-crest-vanguard-limit-break-4-active-at-three-or-less-v1","auto-placement-top-five-grade-three-search-discard-v1","auto-hollow-placement-retire-turn-end-v1","cont-rc-gc-opponent-check-trigger-power-shield-v1","cont-rc-gc-vanguard-grade-or-damage-power-shield-v1","auto-ride-deck-or-stride-cost-discard-draw-v1"].includes(definition?.source?.patternId)?"no-explicit-condition-detected":definition?.source?.patternId==="auto-afterimage-opponent-bound-card-to-hand-return-source-v1"?"modeled":hasUnparsedConditions?(definition?.continuousRestrictions?.length?"modeled":"needs-review"):conditionInfo.conditions.length?"modeled":"no-explicit-condition-detected",choiceStatus:definition?.choicesReviewed===true||["auto-engorge-retire-other-rearguards-v1","auto-g-guardian-discard-bind-heal-charge-choice-v1","auto-hollow-placement-retire-turn-end-v1","auto-rc-from-hand-reveal-grade-three-search-name-discard-v1","auto-placed-vc-rc-counter-blast-two-retire-opponent-grade-two-v1","act-counter-blast-same-name-search-power-v1","auto-rc-placement-choose-friendly-clan-power-turn-v1","auto-vanguard-placement-counter-soul-named-search-v1","auto-rc-drive-check-normal-unit-source-soul-draw-v1","auto-rc-drive-check-normal-unit-source-soul-rearguard-power-v1","auto-vanguard-placement-top-five-filtered-search-hand-v1","auto-gc-no-grade-three-ride-choice-v1","act-rc-counter-blast-source-to-soul-top-five-grade-three-search-v1","auto-afterimage-opponent-bound-card-to-hand-return-source-v1","auto-charge-effect-placement-bottom-deck-after-battle-v1","auto-gc-retire-optional-source-to-soul-v1","auto-gc-protect-attacked-vanguard-named-drop-counter-charge-v1","auto-forerunner-same-clan-ride-call-source-v1","auto-gc-discard-protect-attacked-unit-v1","auto-gc-protect-then-conditional-discard-v1","auto-gc-sentinel-protect-friendly-unit-v1","auto-vanguard-placement-draw-discard-v1","auto-placement-top-five-grade-three-search-discard-v1","auto-boosted-battle-close-source-to-soul-power-v1","auto-hand-ride-phase-discard-self-search-top-five-grade-two-v1","auto-boosting-unit-attack-hit-discard-draw-v1","auto-rode-upon-optional-source-call-v1","auto-drive-check-front-trigger-critical-turn-v1","auto-revelation-keyword-v1","auto-ride-phase-discard-source-call-rested-v1","auto-rc-vanguard-boost-soul-blast-draw-discard-v1","auto-rc-vanguard-boost-draw-discard-v1","act-rest-discard-draw-v1","act-vanguard-counter-blast-unlock-friendly-locked-v1","act-rest-source-front-row-ally-power-v1"].includes(definition?.source?.patternId)?"modeled":hasUnparsedChoices?"needs-review":"no-explicit-choice-detected",costStatus:definition?.costsReviewed===true&&(Array.isArray(definition.costAlternatives)||Array.isArray(definition.costs))?((Array.isArray(definition.costAlternatives)&&definition.costAlternatives.length>0)||(Array.isArray(definition.costs)&&definition.costs.length>0)?"supported-cost":"no-cost"):["auto-g-guardian-discard-bind-heal-charge-choice-v1","auto-g-guardian-named-call-discard-grade-one-draw-v1"].includes(definition?.source?.patternId)?"supported-cost":["auto-gc-protect-then-conditional-discard-v1","auto-vanguard-placement-draw-discard-v1","auto-placement-top-five-grade-three-search-discard-v1","cont-hand-g-guardian-heal-cost-substitute-v1","auto-rc-vanguard-boost-draw-discard-v1","auto-placement-top-five-grade-three-search-discard-v1","cont-gzone-unflip-free-stride-v1","auto-ride-deck-or-stride-cost-discard-draw-v1"].includes(definition?.source?.patternId)?"no-cost":hasUnparsedCosts?"needs-review":costInfo.status,canDecline:kind!=="AUTO"||definition?.optional===true||definition?.keywords?.includes("afterimage")||definition?.source?.patternId!=="auto-revelation-keyword-v1"&&/\bmay\b|\boptional\b/i.test(raw.replace(/\bmay only be used\b/gi,"")),implementationStatus:definition?"structured-effect-definition":kind==="AUTO"?(trigger.status==="needs-review"||hasUnparsedConditions||hasUnparsedCosts?"needs-review":"trigger-definition-pending-validation"):kind==="ACT"?"manual-definition-pending-validation":"continuous-definition-pending-validation"};
    });
    return parsed.map(original => {
      const ability = original.definition?.source?.patternId === "auto-gc-dragontree-grant-retire-to-soul-shield-battle-v1"
        ? { ...original, canDecline: false }
        : original;
      return Array.isArray(ability.definition?.costAlternatives) && ability.definition.costAlternatives.length > 1
        ? { ...ability, costs: [], costAlternatives: ability.definition.costAlternatives, costStatus: "supported-cost", implementationStatus: "structured-effect-definition" }
        : ability.definition?.costsReviewed === true && Array.isArray(ability.definition.costs)
        ? { ...ability, costs: ability.definition.costs, costAlternatives: Array.isArray(ability.definition.costAlternatives)&&ability.definition.costAlternatives.length ? ability.definition.costAlternatives : undefined, costStatus: ability.definition.costs.length||ability.definition.costAlternatives?.length ? "supported-cost" : "no-cost", implementationStatus: "structured-effect-definition" }
        : ability;
    });
  }
  function countGenerationBreakUnits(player, isGUnit = () => false) {
    const faceUpVanguardGUnit = player?.vanguard && player.vanguard.faceUp !== false && player.vanguard.faceDown !== true && isGUnit(player.vanguard) ? 1 : 0;
    return (player?.gZone || []).filter(card => card?.faceUp === true && isGUnit(card)).length + faceUpVanguardGUnit;
  }
  function freezeParsedValue(value){if(!value||typeof value!=="object")return value;for(const child of Object.values(value))freezeParsedValue(child);return Object.isFrozen(value)?value:Object.freeze(value)}
  function parseCardAbilitiesCached(card){if(!card||typeof card!=="object")return parseCardAbilities(card);const id=String(card.id||""),text=String(card.text||""),cached=parsedCardAbilityCache.get(card);if(cached&&cached.id===id&&cached.text===text&&cached.revision===abilityDefinitionRevision)return cached.abilities;const abilities=freezeParsedValue(JSON.parse(JSON.stringify(parseCardAbilities(card))));parsedCardAbilityCache.set(card,{id,text,revision:abilityDefinitionRevision,abilities});return abilities}
  function prunePendingAbilitiesWithConsumedUsage(state,isUsed){if(!state||typeof isUsed!=="function")return 0;const queue=state.pendingAbilities||[],remaining=[];let removed=0;for(const pending of queue){if((pending?.ability?.once||pending?.ability?.usageRestriction)&&isUsed(pending)){removed++;continue}remaining.push(pending)}state.pendingAbilities=remaining;return removed}
  function abilityUsageKey(turnId,playerId,cardInstanceId,abilityId,restriction=null,cardName=null,abilityText=null){if(turnId==null||!playerId||!cardInstanceId||!abilityId)throw new TypeError("Ability usage records require turn, player, card, and ability identities.");if(restriction?.scope==="divine-skill-player")return String(playerId)+":divine-skill:fight";if(restriction?.scope==="card-name-and-ability"){const name=String(cardName||"").trim().toLocaleLowerCase(),text=String(abilityText||"").replace(/\s+/g," ").trim().toLocaleLowerCase();if(!name||!text)throw new TypeError("Shared-name usage records require the card name and ability text.");return restriction.reset==="game"?`${playerId}:shared-name:${name}:${text}:game`:`${turnId}:${playerId}:shared-name:${name}:${text}`}if(restriction?.reset==="game")return `${playerId}:${cardInstanceId}:${abilityId}:game`;return `${turnId}:${playerId}:${cardInstanceId}:${abilityId}`;}
  function hasUsedDivineSkillThisFight(player){const playerId=player?.playerId;return Boolean(playerId&&(player?.usedAbilities||[]).includes(String(playerId)+":divine-skill:fight"))}
  function canDeclineAbility(ability) { return Boolean(ability) && (ability.kind === "AUTO" ? ability.canDecline === true : ability.kind === "ACT"); }
  function isManuallyActivatable(ability) { return ability?.kind === "ACT"; }
  function autoAbilityReadiness(ability) {
    if (ability?.kind !== "AUTO") return { ok: false, reason: "not-automatic" };
    if (ability.trigger?.status !== "recognized-trigger") return { ok: false, reason: "unrecognized-trigger" };
    if (!ability.definition || ability.definition.kind !== "AUTO" || !Array.isArray(ability.definition.effects) || !ability.definition.effects.length) return { ok: false, reason: "unsupported-effect" };
    if (ability.conditionStatus === "needs-review") return { ok: false, reason: "unmodeled-condition" };
    if (ability.costStatus === "needs-review") return { ok: false, reason: "unmodeled-cost" };
    if (ability.choiceStatus === "needs-review") return { ok: false, reason: "unmodeled-choice" };
    return { ok: true };
  }
  function canActivateManualAbility(ability, context = {}) {
    if (!isManuallyActivatable(ability)) return { ok: false, reason: "not-manual" };
    if (!ability.definition || ability.definition.kind !== "ACT" || !Array.isArray(ability.definition.effects) || !ability.definition.effects.length) return { ok: false, reason: "unsupported-effect" };
    if (ability.conditionStatus === "needs-review") return { ok: false, reason: "unmodeled-condition" };
    if (ability.costStatus === "needs-review") return { ok: false, reason: "unmodeled-cost" };
    if (ability.choiceStatus === "needs-review") return { ok: false, reason: "unmodeled-choice" };
    if ((ability.conditions || []).length && !context.conditions) return { ok: false, reason: "conditions-not-verified" };
    if (!context.cardInstanceId || !context.controllerPlayerId || context.actorPlayerId !== context.controllerPlayerId) return { ok: false, reason: "not-controller" };
    if (context.turnPlayerId !== context.actorPlayerId) return { ok: false, reason: "not-turn-player" };
    if (context.resolutionBlocked) return { ok: false, reason: "resolution-in-progress" };
    if (context.sourceLocked === true) return { ok: false, reason: "source-locked" };
    const activationWindow = ability.definition.activationWindow || "main";
    if (context.phase !== activationWindow) return { ok: false, reason: "wrong-timing-window" };
    if (context.inPermittedZone !== true) return { ok: false, reason: "wrong-zone" };
    if ((ability.once || ability.usageRestriction) && context.alreadyUsed) return { ok: false, reason: "usage-restriction" };
    if (!canPayAbilityCosts(ability, context.resources || {})) return { ok: false, reason: "unpayable-cost" };
    if (!evaluateAbilityConditions(ability, context.conditions || {})) return { ok: false, reason: "condition-not-met" };
    return { ok: true };
  }
  function hasLegalAbilityTargets(ability, targetCount) {
    if (typeof targetCount !== "function") return false;
    const targetEffects=(ability?.definition?.effects||[]).filter(step=>step?.target==="chosen"&&["modify-power-target","grant-temporary-boost","retire-target","put-target-to-owner-deck-bottom","put-target-to-zone-controller-deck-bottom","stand-target","rest-target","unlock-target","protect-target"].includes(step.op));
    return targetEffects.every(step=>step.noOpIfNoLegalTargets===true||step.optionalTarget===true||Number(targetCount(step))>0);
  }
  function validateAbilityChoices(abilityText, selection = {}, context = {}) {
    const text = String(abilityText || "");
    const poolIds = context.choicePoolCardIds || [];
    if (context.choiceRequired && !selection.effectUid) return { ok: false, reason: "missing-card-choice" };
    if (selection.effectUid && !poolIds.includes(selection.effectUid)) return { ok: false, reason: "invalid-card-choice" };
    if (context.callEffect) {
      if (!selection.callZone || !(context.allowedCallZones || []).includes(selection.callZone)) return { ok: false, reason: "invalid-call-zone" };
      if (/\bforerunner\b/i.test(text) && context.callZoneOccupied) return { ok: false, reason: "occupied-forerunner-circle" };
      if (context.selectedCallCardLegal === false) return { ok: false, reason: "illegal-call-card" };
    }
    if (context.targetRequired && !selection.targetUid && !context.optionalNoTarget) return { ok: false, reason: "missing-target" };
    if (selection.targetUid && context.targetRequired) {
      const target = context.target;
      if (!target || target.side !== context.expectedTargetSide) return { ok: false, reason: "invalid-target-owner" };
      if (/\brear-guards?\b/i.test(text) && target.zone === "vanguard") return { ok: false, reason: "invalid-target-zone" };
      if (/\bvanguard\b/i.test(text) && target.zone !== "vanguard") return { ok: false, reason: "invalid-target-zone" };
      if (/\bsame column\b/i.test(text) && context.sameColumnMatches === false) return { ok: false, reason: "invalid-target-column" };
    }
    return { ok: true };
  }
  function structuredTriggerProvenanceMatches(trigger, event, sourceControllerPlayerId) {
    if (trigger.destinationPosition != null && event?.destinationPosition !== trigger.destinationPosition) return false;
    const needsProvenance = trigger.effectCause != null || trigger.effectSourceControllerRelation != null || trigger.abilitySourceLocation != null;
    if (!needsProvenance) return true;
    const provenance = event?.effectProvenance;
    if (!["card-effect", "card-ability"].includes(trigger.effectCause) || !provenance || typeof provenance !== "object" || Array.isArray(provenance)) return false;
    if (provenance.cause !== "card-effect" ||
        typeof provenance.sourceCardInstanceId !== "string" || !provenance.sourceCardInstanceId || provenance.sourceCardInstanceId !== event.sourceCardInstanceId ||
        typeof provenance.sourceControllerPlayerId !== "string" || !provenance.sourceControllerPlayerId || provenance.sourceControllerPlayerId !== event.sourceControllerPlayerId ||
        typeof provenance.abilitySourceInstanceId !== "string" || !provenance.abilitySourceInstanceId || provenance.abilitySourceInstanceId !== event.abilitySourceInstanceId ||
        typeof provenance.abilitySourceControllerPlayerId !== "string" || !provenance.abilitySourceControllerPlayerId || provenance.abilitySourceControllerPlayerId !== event.abilitySourceControllerPlayerId ||
        typeof provenance.actingPlayerId !== "string" || provenance.actingPlayerId !== event.actingPlayerId ||
        provenance.actingPlayerId !== provenance.sourceControllerPlayerId || provenance.actingPlayerId !== provenance.abilitySourceControllerPlayerId) return false;
    if (trigger.effectCause === "card-ability" &&
        (typeof event.sourceAbilityId !== "string" || !event.sourceAbilityId || provenance.sourceAbilityId !== event.sourceAbilityId)) return false;
    if (trigger.effectSourceControllerRelation === "source-controller" && (!sourceControllerPlayerId || provenance.sourceControllerPlayerId !== sourceControllerPlayerId)) return false;
    if (trigger.effectSourceControllerRelation === "opponent" && (!sourceControllerPlayerId || provenance.sourceControllerPlayerId === sourceControllerPlayerId)) return false;
    if (trigger.abilitySourceLocation != null) {
      const expected = trigger.abilitySourceLocation, actual = provenance.abilitySourceLocation, eventLocation = event?.abilitySourceLocation;
      if (!actual || !eventLocation || JSON.stringify(actual) !== JSON.stringify(eventLocation) ||
          Object.entries(expected).some(([key, value]) => actual[key] !== value)) return false;
    }
    return true;
  }
  function eventMatchesAbilityTrigger(ability,eventName,event,sourceUid,sourceZone,subjectZone,sourceControllerPlayerId=null) {
    const trigger=ability?.trigger;
    if (Array.isArray(trigger?.anyOf)) return trigger.anyOf.some(branch => eventMatchesAbilityTrigger({ ...ability, trigger: { ...trigger, ...branch, anyOf: undefined } }, eventName, event, sourceUid, sourceZone, subjectZone, sourceControllerPlayerId));
    const expectedEventType=({ride:"card.ridden",place:"card.placed",stride:"card.stridden",attack:"unit.attacked",attackStep:"attack.step-started",attacked:"attack.declared",draw:"card.drawn",boost:"unit.boosted",hit:"attack.hit",drop:"card.moved",retire:"card.retired",rest:"unit.rested",stand:"unit.stood",bind:"card.bound",discard:"card.discarded",move:"card.moved",soulMove:"card.moved",damagePlace:"card.damage_moved",damageLeave:"card.moved",battleEnd:"battle.close-step",driveCheck:"drive.checked",damageCheck:"damage.checked",triggerCheck:"trigger.checked",characteristic:"characteristic.changed",success:"unit.became_successful",harmony:"unit.became_harmony",engorge:"unit.became_engorged",legion:"unit.legioned",phase:"phase.changed",start:"turn.started",end:"turn.ended"})[eventName];
    if(ability?.kind!=="AUTO"||trigger?.status!=="recognized-trigger"||trigger.eventType!==expectedEventType||event?.type!==expectedEventType)return false;
    if(["drive.checked","damage.checked","trigger.checked"].includes(expectedEventType)&&(!event.checkedCardInstanceId||event.subjectCardInstanceId!==event.checkedCardInstanceId))return false;
    if(ability.conditionStatus==="needs-review"||ability.costStatus==="needs-review")return false;
    const normalizeLocation=value=>value==="vanguard"?"vanguard":value==="soul"?"soul":value==="drop"?"drop":value==="damage"?"damage":value==="bind"?"bind":value==="hand"?"hand":value==="deck"?"deck":value==="guardian"?"guardian":/^(?:order|orders|order-zone)$/i.test(String(value||""))?"order":/^(?:rear-|accel-|rear\d)/.test(String(value||""))?"rear-guard":null;
    if(ability.requiredLocation.length&&!ability.requiredLocation.includes(normalizeLocation(sourceZone)))return false;
    if(trigger.circles.length&&!trigger.circles.includes(normalizeLocation(subjectZone)))return false;
    if(trigger.requiresUnboostedAttacker&&event?.boosterCardInstanceId)return false;
    if(trigger.targetLocation&&normalizeLocation(event?.targetLocation)!==trigger.targetLocation)return false;
    if(trigger.checkKind&&event?.checkKind!==trigger.checkKind)return false;
    if(trigger.checkSourceLocation&&event?.checkSourceLocation!==trigger.checkSourceLocation)return false;
    if(trigger.discardReason&&event?.discardReason!==trigger.discardReason)return false;
    if(trigger.requiredTimingWindow&&event?.timingWindow!==trigger.requiredTimingWindow)return false;
    if(trigger.riddenFromGrade!=null||trigger.riddenFromRace){
      if(expectedEventType!=="card.ridden"||event?.phase!=="ride"||!(["normal-ride","ride-deck","ability-ride","superior-ride"].includes(String(event?.timingWindow)))||event?.currentLocation!=="vanguard"||event?.targetLocation!=="vanguard"||event?.targetPreviousLocation!=="vanguard"||event?.targetCurrentLocation!=="soul"||!Array.isArray(event?.targetCardInstanceIds)||event.targetCardInstanceIds.length!==1)return false;
      if(trigger.riddenFromGrade!=null&&Number(event?.targetCardGrade)!==Number(trigger.riddenFromGrade))return false;
      if(trigger.riddenFromRace){const targetRaces=[event?.targetCardRace,...(event?.targetCardRaces||[])].filter(value=>typeof value==="string").map(value=>value.trim().toLocaleLowerCase());if(!targetRaces.includes(String(trigger.riddenFromRace).trim().toLocaleLowerCase()))return false;}
    }
    if(!structuredTriggerProvenanceMatches(trigger,event,sourceControllerPlayerId))return false;
    if(expectedEventType==="card.stridden"){
      const strideSource=(event.strideSources||[]).find(item=>item?.cardInstanceId===sourceUid);
      if(trigger.subject!=="stride-source"||!strideSource||strideSource.locationAtTrigger!=="vanguard"||sourceZone!=="vanguard"||strideSource.controllerPlayerId!==sourceControllerPlayerId||event.strideSourceControllerPlayerId!==sourceControllerPlayerId||event.actingPlayerId!==sourceControllerPlayerId||event.turnPlayerId!==sourceControllerPlayerId||event.previousLocation!=="g-zone"&&event.previousLocation!=="g-deck"||event.currentLocation!=="vanguard"||event.circle!=="vanguard"||event.phase!=="stride"||event.timingWindow!=="normal-stride"||event.isGUnitStride!==true||!event.cardInstanceId||event.cardInstanceId!==event.subjectCardInstanceId||event.cardInstanceId!==event.sourceCardInstanceId||event.subjectControllerPlayerId!==sourceControllerPlayerId)return false;
    }else if(trigger.subject==="stride-source")return false;
    if(Object.hasOwn(trigger,"checkedCardTriggerType")&&event?.checkedCardTriggerType!==trigger.checkedCardTriggerType)return false;
    if(trigger.checkedCardHasTriggerUnit===true&&!String(event?.checkedCardTriggerType||"").trim())return false;
    if(trigger.requiresBattleSourceMatch&&(!event?.battleId||event?.sourceCardInstanceId!==sourceUid))return false;
    if(trigger.checkedCardHasNoAbilities&&(!String(event?.checkedCardText||"").trim()||parseCardAbilities({id:"checked-event-card",text:event.checkedCardText}).length>0))return false;
    if(trigger.revealedTrigger&&String(event?.revealedTrigger||"").toLowerCase()!==trigger.revealedTrigger)return false;
    if(trigger.revealedGrade!=null&&Number(event?.checkedCardGrade??-1)!==Number(trigger.revealedGrade))return false;
    if(trigger.revealedClan){const clans=[event?.checkedCardClan,...(event?.checkedCardClans||[])].filter(Boolean).map(value=>String(value).toLowerCase()),fallback=String(event?.checkedCardText||"").split(/\r?\n/)[0].split("/")[0].trim().toLowerCase();if(!clans.includes(String(trigger.revealedClan).toLowerCase())&&fallback!==String(trigger.revealedClan).toLowerCase())return false}
    if(trigger.boosterClan){const declared=[event?.boosterCardClan,...(event?.boosterCardClans||[])].filter(Boolean).map(value=>String(value).toLowerCase()),fallback=String(event?.boosterCardText||"").split(/\r?\n/)[0].split("/")[0].trim().toLowerCase();if(!declared.includes(String(trigger.boosterClan).toLowerCase())&&fallback!==String(trigger.boosterClan).toLowerCase())return false}
    if(trigger.riderClan){const clans=[event?.sourceCardClan,...(event?.sourceCardClans||[])].filter(Boolean).map(value=>String(value).trim().toLowerCase());if(!clans.includes(String(trigger.riderClan).trim().toLowerCase()))return false}
    if(trigger.riderGrade!=null&&Number(event?.sourceCardGrade)!==Number(trigger.riderGrade))return false;
    if(trigger.riderCardNameContains&&!String(event?.sourceCardName||"").toLocaleLowerCase().includes(String(trigger.riderCardNameContains).toLocaleLowerCase()))return false;
    if(trigger.riderCardNameEquals&&String(event?.sourceCardName||"")!==String(trigger.riderCardNameEquals))return false;
    if(trigger.targetCardNameEquals&&String(event?.targetCardName||"")!==String(trigger.targetCardNameEquals))return false;
    if(trigger.excludedRiderName){const normalizeName=value=>String(value||"").normalize("NFKD").toLocaleLowerCase().replace(/[^a-z0-9]/g,"");if(!event?.sourceCardName||normalizeName(event.sourceCardName)===normalizeName(trigger.excludedRiderName))return false}
    if(trigger.boosterRace){const declared=[event?.boosterCardRace,...(event?.boosterCardRaces||[])].filter(Boolean).map(value=>String(value).toLowerCase()),fallback=String(event?.boosterCardText||"").split(/\r?\n/)[0].split("/").slice(1).map(value=>value.trim().toLowerCase());if(!declared.includes(String(trigger.boosterRace).toLowerCase())&&!fallback.includes(String(trigger.boosterRace).toLowerCase()))return false}
    if(trigger.boosterCardNameContains&&!String(event?.boosterCardName||"").toLowerCase().includes(String(trigger.boosterCardNameContains).toLowerCase()))return false;
    if(trigger.boosterPowerAtLeast&&Number(event?.boosterPower??-1)<trigger.boosterPowerAtLeast)return false;
    if(trigger.boostedUnitName&&String(event?.boostedCardName||"").toLowerCase()!==trigger.boostedUnitName.toLowerCase())return false;
    if(trigger.boostedUnitClan||trigger.boostedUnitLimitBreak){const boostMatchesEvent=expectedEventType==="unit.boosted"&&event?.boostedCardInstanceId&&(event.targetCardInstanceIds||[]).includes(event.boostedCardInstanceId)&&normalizeLocation(event.targetLocation)==="vanguard",hitMatchesEvent=expectedEventType==="attack.hit"&&event?.boostedCardInstanceId&&event.boostedCardInstanceId===event.attackingUnitInstanceId&&event.boosterCardInstanceId&&normalizeLocation(event.targetLocation)==="vanguard"&&(!trigger.requiresBoostedBattle||Boolean(event.battleId));if(!boostMatchesEvent&&!hitMatchesEvent)return false}
    if(trigger.boostedUnitClan){const clans=[event?.boostedCardClan,...(event?.boostedCardClans||[])].filter(Boolean).map(value=>String(value).trim().toLowerCase());if(!clans.includes(String(trigger.boostedUnitClan).trim().toLowerCase()))return false}
    if(trigger.boostedUnitLimitBreak&&(!Array.isArray(event?.boostedCardLimitBreaks)||!event.boostedCardLimitBreaks.includes(Number(trigger.boostedUnitLimitBreak))))return false;
    if(trigger.boostedUnitNameContains&&!String(event?.boostedCardName||"").toLowerCase().includes(trigger.boostedUnitNameContains.toLowerCase()))return false;
    if(trigger.boostedUnitGradeAtLeast&&Number(event?.boostedCardGrade??-1)<trigger.boostedUnitGradeAtLeast)return false;
    if(trigger.boostedUnitGradeEquals!=null&&Number(event?.boostedCardGrade??-1)!==Number(trigger.boostedUnitGradeEquals))return false;
    if(trigger.sourceLocation&&normalizeLocation(event?.previousLocation)!==trigger.sourceLocation)return false;
    if(trigger.requiredPhase){const phaseName=value=>{const names=["stand","draw","ride","stride","main","battle","end"],number=Number(value);if(Number.isInteger(number)&&String(value).trim()!==""&&number>=0&&number<names.length)return names[number];return String(value||"").trim().toLowerCase()};if(phaseName(event?.phase)!==phaseName(trigger.requiredPhase))return false}
    if(trigger.discardReason&&event?.discardReason!==trigger.discardReason)return false;
    if(Array.isArray(trigger.discardReasons)&&!trigger.discardReasons.includes(event?.discardReason))return false;
    if(trigger.actingPlayerRelation==="source-controller"&&(!sourceControllerPlayerId||event?.actingPlayerId!==sourceControllerPlayerId||event?.sourceControllerPlayerId!==sourceControllerPlayerId))return false;
    if(trigger.calledGUnitName&&String(event?.calledGUnitCardName||"").trim().toLocaleLowerCase()!==String(trigger.calledGUnitName).trim().toLocaleLowerCase())return false;
    if(trigger.calledGUnitPreviousLocation&&String(event?.calledGUnitPreviousLocation||"").toLowerCase()!==String(trigger.calledGUnitPreviousLocation).toLowerCase())return false;
    if(trigger.destinationLocation&&normalizeLocation(event?.currentLocation)!==trigger.destinationLocation)return false;
    if(trigger.abilitySourceControllerRelation==="opponent"&&(!sourceControllerPlayerId||!event?.abilitySourceInstanceId||!event?.abilitySourceControllerPlayerId||event.abilitySourceControllerPlayerId===sourceControllerPlayerId))return false;
    if(trigger.movedCardOwnerRelation==="opponent"&&(!sourceControllerPlayerId||event?.subjectOwnerPlayerId===sourceControllerPlayerId||!event?.subjectOwnerPlayerId))return false;
    if(trigger.effectPlacementOnly&&!String(event?.timingWindow||"").startsWith("effect-"))return false;
    if(trigger.sameSourceCircle&&(!sourceZone||!subjectZone||String(sourceZone)!==String(subjectZone)))return false;
    if(expectedEventType==="card.placed"){
      const enteredCircle=normalizeLocation(event?.currentLocation);
      if(!enteredCircle||trigger.subject==="source"&&trigger.circles.length&&!trigger.circles.includes(enteredCircle))return false;
      if(subjectZone&&normalizeLocation(subjectZone)!==enteredCircle)return false;
    }
    if(trigger.turnRelation==="controller"&&event?.turnPlayerId!==sourceControllerPlayerId)return false;
    if(trigger.firstAttackOnly&&Number(event?.playerAttackCount)!==1)return false;
    if(trigger.turnRelation==="opponent"&&(!sourceControllerPlayerId||event?.turnPlayerId===sourceControllerPlayerId))return false;
    if(trigger.excludeSourceAsSubject&&event?.subjectCardInstanceId===sourceUid)return false;
    if(trigger.subject==="different-card"&&(!event?.subjectCardInstanceId||event.subjectCardInstanceId===sourceUid||event.cardInstanceId!==event.subjectCardInstanceId))return false;
    if(trigger.subject==="source"&&expectedEventType==="card.placed"&&!eventSubjectMatches(event,sourceUid,"event-subject"))return false;
    if(trigger.subject==="source"&&expectedEventType!=="card.placed"&&!eventSubjectMatches(event,sourceUid,"source"))return false;
    if(trigger.subject==="source"&&expectedEventType==="unit.attacked"&&event?.subjectCardInstanceId!=null&&event.subjectCardInstanceId!==sourceUid&&!(event.attackingCardInstanceIds||[]).includes(sourceUid))return false;
    if(trigger.subject==="source"&&expectedEventType==="attack.hit"&&event?.attackHitOverride===true&&event?.subjectCardInstanceId!=null&&event.subjectCardInstanceId!==sourceUid)return false;
    if(trigger.eventType==="card.placed"&&trigger.subject==="source"&&event?.cardInstanceId!=null&&event.cardInstanceId!==sourceUid)return false;
    if(trigger.subject==="event-subject"&&!eventSubjectMatches(event,sourceUid,"event-subject"))return false;
    if(trigger.subjectControllerRelation==="source-controller"&&(!sourceControllerPlayerId||event?.subjectControllerPlayerId!==sourceControllerPlayerId))return false;
    if(trigger.subjectControllerRelation==="opponent"&&(!sourceControllerPlayerId||!event?.subjectControllerPlayerId||event.subjectControllerPlayerId===sourceControllerPlayerId))return false;
    if(trigger.subjectClan){const clans=[event?.subjectCardClan,...(event?.subjectCardClans||[])].filter(Boolean).map(value=>String(value).trim().toLowerCase());if(!clans.includes(String(trigger.subjectClan).trim().toLowerCase()))return false}
    if(trigger.subject==="event-target"&&!(event?.targetCardInstanceIds||[]).includes(sourceUid))return false;
    if(trigger.subject==="ridden-unit"&&!eventSubjectMatches(event,sourceUid,"ridden-unit"))return false;
    if(trigger.subject==="booster"&&!eventSubjectMatches(event,sourceUid,"booster"))return false;
    if(trigger.subject==="boosted-unit"&&!eventSubjectMatches(event,sourceUid,"boosted-unit"))return false;
    if(trigger.subject==="controller"&&(!sourceControllerPlayerId||(expectedEventType==="card.drawn"?event?.subjectControllerPlayerId!==sourceControllerPlayerId:event?.actingPlayerId!==sourceControllerPlayerId)))return false;
    if(trigger.subject==="vanguard"&&(normalizeLocation(subjectZone)!=="vanguard"||!sourceControllerPlayerId||event?.subjectControllerPlayerId!==sourceControllerPlayerId))return false;
    return true;
  }


  const GAME_EVENT_TYPES = Object.freeze([
    "card.placed", "card.ridden", "card.stridden", "unit.attacked", "attack.step-started", "attack.declared", "unit.boosted", "attack.hit", "attack.defended", "unit.became_harmony", "unit.became_engorged", "unit.legioned",
    "card.retired", "card.moved", "card.bound", "card.discarded", "card.drawn", "card.created", "card.damage_moved", "unit.rested", "unit.unlocked",
    "drive.checked", "damage.checked", "trigger.checked", "card.revealed", "unit.stood", "unit.became_successful", "battle.close-step", "turn.started", "turn.ended", "phase.changed", "characteristic.changed", "game.ended"
  ]);

  function snapshotEventValue(value) {
    if (value === null || typeof value !== "object") return value;
    if (Array.isArray(value)) return Object.freeze(value.map(snapshotEventValue));
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) throw new TypeError("Game event snapshots must contain only serializable plain data.");
    const copy = {};
    for (const [key, item] of Object.entries(value)) {
      if (item === undefined || typeof item === "function" || typeof item === "symbol") continue;
      copy[key] = snapshotEventValue(item);
    }
    return Object.freeze(copy);
  }

  /** Create an immutable serializable event envelope; player sides are temporary fallbacks until player IDs exist. */
  function createGameEvent(state, input) {
    if (!state || !input?.type || !input?.actingPlayerId) throw new TypeError("Game events require match state, type, and acting player.");
    state.eventSequence = Number(state.eventSequence || 0) + 1;
    const eventId = input.eventId || `${state.matchId || "match"}:${state.eventSequence}`;
    const subjectUid = input.subjectCardInstanceId || input.cardInstanceId;
    const subjectLocation = subjectUid ? locateCardInstance(state, subjectUid) : null;
    const subjectInstance = subjectLocation && !subjectLocation.ambiguous ? subjectLocation.instance : null;
    const sourceUid = input.sourceCardInstanceId || null;
    const sourceLocation = sourceUid ? locateCardInstance(state, sourceUid) : null;
    const subjectClans = Array.isArray(subjectInstance?.clans) && subjectInstance.clans.length ? subjectInstance.clans : subjectInstance?.clan ? [subjectInstance.clan] : [];
    return Object.freeze({
      eventId,
      type: String(input.type),
      actingPlayerId: String(input.actingPlayerId),
      turnPlayerId: String(input.turnPlayerId || ""),
      sourceCardInstanceId: sourceUid,
      sourceCardName: input.sourceCardName || null,
      sourceCardGrade: input.sourceCardGrade != null && Number.isInteger(Number(input.sourceCardGrade)) ? Number(input.sourceCardGrade) : null,
      sourceOwnerPlayerId: input.sourceOwnerPlayerId ?? sourceLocation?.ownerPlayerId ?? null,
      sourceControllerPlayerId: input.sourceControllerPlayerId ?? sourceLocation?.controllerPlayerId ?? null,
      sourceCardClan: input.sourceCardClan || null,
      sourceCardClans: Object.freeze(Array.isArray(input.sourceCardClans) ? [...input.sourceCardClans] : []),
      cardInstanceId: input.cardInstanceId || null,
      abilitySourceInstanceId: input.abilitySourceInstanceId || null,
      abilitySourceOwnerPlayerId: input.abilitySourceOwnerPlayerId || null,
      abilitySourceControllerPlayerId: input.abilitySourceControllerPlayerId || null,
      abilitySourceLocation: input.abilitySourceLocation == null ? null : snapshotEventValue(input.abilitySourceLocation),
      sourceAbilityId: typeof input.sourceAbilityId === "string" && input.sourceAbilityId ? input.sourceAbilityId : null,
      reason: input.reason || input.discardReason || null,
      winnerPlayerId: input.winnerPlayerId || null,
      loserPlayerId: input.loserPlayerId || null,
      winnerSide: input.winnerSide || null,
      loserSide: input.loserSide || null,
      powerIncludesContinuous: input.powerIncludesContinuous === true,
      sourcePowerByCardInstanceId: Object.freeze(Object.fromEntries(Object.entries(input.sourcePowerByCardInstanceId || {}).filter(([uid, power]) => typeof uid === "string" && uid.length > 0 && Number.isFinite(Number(power))).map(([uid, power]) => [uid, Number(power)]))),
      position: input.position || null,
      subjectCardInstanceId: subjectUid || null,
      subjectOwnerPlayerId: input.subjectOwnerPlayerId ?? subjectLocation?.ownerPlayerId ?? null,
      subjectControllerPlayerId: input.subjectControllerPlayerId ?? subjectLocation?.controllerPlayerId ?? null,
      subjectCardName: input.subjectCardName || subjectInstance?.cardName || subjectInstance?.name || null,
      subjectCardGrade: Number.isInteger(Number(input.subjectCardGrade ?? subjectInstance?.grade)) ? Number(input.subjectCardGrade ?? subjectInstance?.grade) : null,
      subjectCardClan: input.subjectCardClan || subjectInstance?.clan || null,
      subjectCardClans: Object.freeze(Array.isArray(input.subjectCardClans) ? [...input.subjectCardClans] : [...subjectClans]),
      boosterCardInstanceId: input.boosterCardInstanceId || null,
      boosterCardName: input.boosterCardName || null,
      boosterCardClan: input.boosterCardClan || null,
      boosterCardClans: Object.freeze(Array.isArray(input.boosterCardClans) ? [...input.boosterCardClans] : []),
      boosterCardRace: input.boosterCardRace || null,
      boosterCardRaces: Object.freeze(Array.isArray(input.boosterCardRaces) ? [...input.boosterCardRaces] : []),
      boosterPower: Number.isFinite(Number(input.boosterPower)) ? Number(input.boosterPower) : null,
      boosterCardText: input.boosterCardText || null,
      boostedCardInstanceId: input.boostedCardInstanceId || null,
      boostedCardName: input.boostedCardName || null,
      boostedCardGrade: Number.isInteger(Number(input.boostedCardGrade)) ? Number(input.boostedCardGrade) : null,
      boostedCardClan: input.boostedCardClan || null,
      boostedCardClans: Object.freeze(Array.isArray(input.boostedCardClans) ? [...input.boostedCardClans] : []),
      boostedCardLimitBreaks: Object.freeze(Array.isArray(input.boostedCardLimitBreaks) ? input.boostedCardLimitBreaks.filter(Number.isInteger) : []),
      targetCardInstanceIds: Object.freeze(Array.isArray(input.targetCardInstanceIds) ? [...input.targetCardInstanceIds] : []),
      targetCardName: input.targetCardName || null,
      targetCardGrade: input.targetCardGrade != null && Number.isInteger(Number(input.targetCardGrade)) ? Number(input.targetCardGrade) : null,
      targetCardRace: typeof input.targetCardRace === "string" && input.targetCardRace.trim() ? input.targetCardRace.trim() : null,
      targetCardRaces: Object.freeze(Array.isArray(input.targetCardRaces) ? [...new Set(input.targetCardRaces.filter(value => typeof value === "string" && value.trim()).map(value => value.trim()))] : []),
      targetOwnerPlayerId: input.targetOwnerPlayerId || null,
      targetControllerPlayerId: input.targetControllerPlayerId || null,
      targetLocation: input.targetLocation || null,
      targetPreviousLocation: input.targetPreviousLocation || null,
      targetCurrentLocation: input.targetCurrentLocation || null,
      previousLocation: input.previousLocation || null,
      currentLocation: input.currentLocation || null,
      isGUnitStride: input.isGUnitStride === true,
      strideSourceControllerPlayerId: input.strideSourceControllerPlayerId || null,
      strideSources: Object.freeze(Array.isArray(input.strideSources) ? input.strideSources.filter(item => item && typeof item.cardInstanceId === "string" && item.cardInstanceId).map(item => Object.freeze({ cardInstanceId: item.cardInstanceId, ownerPlayerId: item.ownerPlayerId || null, controllerPlayerId: item.controllerPlayerId || null, locationAtTrigger: item.locationAtTrigger || null })) : []),
      destinationPosition: input.destinationPosition || null,
      discardReason: input.discardReason || input.reason || null,
      calledGUnitCardId: input.calledGUnitCardId || null,
      calledGUnitInstanceId: input.calledGUnitInstanceId || null,
      calledGUnitCardName: input.calledGUnitCardName || null,
      calledGUnitPreviousLocation: input.calledGUnitPreviousLocation || null,
      circle: input.circle || null,
      battleId: input.battleId || null,
      attackingUnitInstanceId: input.attackingUnitInstanceId || null,
      attackingCardInstanceIds: Object.freeze(Array.isArray(input.attackingCardInstanceIds) ? [...new Set(input.attackingCardInstanceIds.filter(id => typeof id === "string" && id))] : []),
      attackingUnitAttackCount: Number.isInteger(Number(input.attackingUnitAttackCount)) ? Number(input.attackingUnitAttackCount) : null,
      playerAttackCount: Number.isInteger(Number(input.playerAttackCount)) ? Number(input.playerAttackCount) : null,
      phase: input.phase ?? null,
      timingWindow: input.timingWindow || null,
      effectProvenance: input.effectProvenance == null ? null : snapshotEventValue(input.effectProvenance),
      attackHitOverride: input.attackHitOverride === true,
      didNotHit: input.didNotHit === true,
      checkKind: input.checkKind || null,
      checkSourceLocation: input.checkSourceLocation || null,
      checkIndex: Number.isInteger(input.checkIndex) ? input.checkIndex : null,
      checkedCardInstanceId: input.checkedCardInstanceId || null,
      checkedCardOwnerPlayerId: input.checkedCardOwnerPlayerId || null,
      checkedCardControllerPlayerId: input.checkedCardControllerPlayerId || null,
      checkedCardName: input.checkedCardName || null,
      checkedCardGrade: input.checkedCardGrade != null && Number.isInteger(Number(input.checkedCardGrade)) ? Number(input.checkedCardGrade) : null,
      checkedCardClan: input.checkedCardClan || null,
      checkedCardClans: Object.freeze(Array.isArray(input.checkedCardClans) ? [...input.checkedCardClans] : []),
      checkedCardText: input.checkedCardText || null,
      checkedCardTriggerType: typeof input.checkedCardTriggerType === "string" ? input.checkedCardTriggerType.toLowerCase() : null,
      revealedTrigger: input.revealedTrigger || null,
      ...(input.revealedCardId ? {
        revealedCardId: String(input.revealedCardId),
        revealedCardName: input.revealedCardName || null,
        revealedCardGrade: Number.isInteger(Number(input.revealedCardGrade)) ? Number(input.revealedCardGrade) : null
      } : {}),
      before: input.before == null ? null : snapshotEventValue(input.before),
      after: input.after == null ? null : snapshotEventValue(input.after)
    });
  }

  function createRideGameEvent(state, { rider, ridden, riddenDefinition = null, actingPlayerId, turnPlayerId, previousLocation = "hand", timingWindow = "normal-ride", eventId } = {}) {
    if (!rider?.uid || !ridden?.uid || !actingPlayerId) throw new TypeError("Ride events require the exact rider, ridden Vanguard, and acting player.");
    const definition = riddenDefinition || {}, targetRaces = [...new Set([...cardDefinitionRaceValues(definition), ...cardDefinitionRaceValues(ridden)])];
    return createGameEvent(state, {
      eventId,
      type: "card.ridden",
      actingPlayerId,
      turnPlayerId: turnPlayerId || actingPlayerId,
      sourceCardInstanceId: rider.uid,
      sourceCardName: rider.cardName || rider.name || null,
      sourceCardGrade: rider.grade,
      sourceOwnerPlayerId: rider.ownerPlayerId || actingPlayerId,
      sourceControllerPlayerId: rider.controllerPlayerId || actingPlayerId,
      sourceCardClan: rider.clan || null,
      sourceCardClans: rider.clans || [],
      subjectCardInstanceId: rider.uid,
      subjectOwnerPlayerId: rider.ownerPlayerId || actingPlayerId,
      subjectControllerPlayerId: rider.controllerPlayerId || actingPlayerId,
      subjectCardName: rider.cardName || rider.name || null,
      subjectCardGrade: rider.grade,
      subjectCardClan: rider.clan || null,
      subjectCardClans: rider.clans || [],
      targetCardInstanceIds: [ridden.uid],
      targetCardName: definition.name || ridden.cardName || ridden.name || null,
      targetCardGrade: definition.grade ?? ridden.grade,
      targetCardRace: targetRaces[0] || null,
      targetCardRaces: targetRaces,
      targetOwnerPlayerId: ridden.ownerPlayerId || actingPlayerId,
      targetControllerPlayerId: ridden.controllerPlayerId || actingPlayerId,
      targetLocation: "vanguard",
      targetPreviousLocation: "vanguard",
      targetCurrentLocation: "soul",
      previousLocation,
      currentLocation: "vanguard",
      phase: "ride",
      timingWindow
    });
  }

  /** Return false for event IDs already consumed by this match. */
  function attackCountKey(state,playerId,cardInstanceId){if(!state||!playerId||!cardInstanceId)throw new TypeError("Attack counts require match, controller, and card instance identities.");return `${Number(state.turn||0)}:${playerId}:${cardInstanceId}`}
  function recordAttackCount(state,playerId,cardInstanceId){const key=attackCountKey(state,playerId,cardInstanceId),counts=state.attacksByUnitTurn||=(Object.create(null));counts[key]=Number(counts[key]||0)+1;const playerKey=`${Number(state.turn||0)}:${playerId}`,playerCounts=state.attacksByPlayerTurn||=(Object.create(null));playerCounts[playerKey]=Number(playerCounts[playerKey]||0)+1;return counts[key]}
  function getAttackCount(state,playerId,cardInstanceId){if(!state||!playerId||!cardInstanceId)return 0;return Number(state.attacksByUnitTurn?.[attackCountKey(state,playerId,cardInstanceId)]||0)}
  function getPlayerAttackCount(state,playerId){return Number(state?.attacksByPlayerTurn?.[`${Number(state.turn||0)}:${playerId}`]||0)}
  function getTotalAttackCountThisTurn(state){const prefix=`${Number(state?.turn||0)}:`;return Object.entries(state?.attacksByPlayerTurn||{}).reduce((total,[key,count])=>key.startsWith(prefix)?total+Math.max(0,Number(count)||0):total,0)}
  function retireHollowedUnitsAtTurnEnd(players,endingPlayerId){if(!players||!endingPlayerId)return[];const retired=[];for(const[side,player]of Object.entries(players)){if(!Array.isArray(player?.rear))continue;for(let index=0;index<player.rear.length;index++){const instance=player.rear[index];if(!instance?.uid||instance.hollowed!==true||instance.hollowedExpiry!==endingPlayerId)continue;player.rear[index]=null;(player.drop||=([])).push(instance);delete instance.hollowed;delete instance.hollowedExpiry;retired.push({side,instance,zone:index<5?["rear-left","rear-right","rear-back-left","rear-back-center","rear-back-right"][index]:`accel-${index-4}`,index})}}return retired}

  function retireChargingUnitsAtBattleEnd(players,battleId,participantInstanceIds){if(!players||!battleId||!Array.isArray(participantInstanceIds))return[];const state={players},ids=new Set(participantInstanceIds.filter(Boolean)),retired=[],zoneArrays={deck:"deck",hand:"hand",damage:"damage",drop:"drop",soul:"soul",bind:"bind","rear-guard":"rear","g-deck":"gDeck","g-zone":"gZone",guardian:"guardCircle",extra:"extra",order:"orders",crest:"crests",removed:"removed"};for(const uid of ids){const location=locateCardInstance(state,uid);if(!location||location.ambiguous||location.instance.charging!==true)continue;const ownerEntry=Object.entries(players).find(([,candidate])=>candidate?.playerId&&candidate.playerId===location.instance.ownerPlayerId),ownerSide=ownerEntry?.[0]||location.side,owner=ownerEntry?.[1]||players[ownerSide];if(!owner)continue;const source=players[location.side],arrayName=zoneArrays[location.zone],previousLocation=location.circle||location.zone;if(location.zone==="vanguard"){if(source.vanguard?.uid!==uid)continue;source.vanguard=null}else if(arrayName&&Array.isArray(source[arrayName])){if(location.zone==="rear-guard")source.rear[location.index]=null;else source[arrayName].splice(location.index,1)}else continue;(owner.deck||=[]).push(location.instance);delete location.instance.charging;delete location.instance.chargingExpiry;retired.push({side:location.side,ownerSide,instance:location.instance,zone:previousLocation,battleId,previousLocation})}return retired}

  function claimGameEvent(state, eventId) {
    if (!state || !eventId) return false;
    const processed = state.processedEventIds ||= [];
    if (processed.includes(eventId)) return false;
    processed.push(eventId);
    return true;
  }

  /** Claim one ability for one event exactly once, including after a prompt is declined. */
  function claimAbilityTrigger(state, eventId, cardInstanceId, abilityId, limit = 2048) {
    if (!state || !eventId || !cardInstanceId || !abilityId) return false;
    const claimed = state.processedAbilityTriggers ||= [];
    const key = `${eventId}:${cardInstanceId}:${abilityId}`;
    if (claimed.includes(key)) return false;
    claimed.push(key);
    if (claimed.length > limit) claimed.splice(0, claimed.length - limit);
    return true;
  }  function validateRemoteRequest(state, request, expectedActorPlayerId = null) {
    if (!state || !request || typeof request.actionId !== "string" || !request.actionId.trim()) return { ok: false, reason: "missing-action-id" };
    if (expectedActorPlayerId && (!request.matchId || request.matchId !== state.matchId)) return { ok: false, reason: "wrong-match" };
    if (expectedActorPlayerId && request.actorPlayerId !== expectedActorPlayerId) return { ok: false, reason: "wrong-actor" };
    if ((state.processedActionIds || []).includes(request.actionId)) return { ok: false, reason: "duplicate-action" };
    const expected = Number(request.expectedStateVersion);
    const current = Number(state.stateVersion || 0);
    if (!Number.isInteger(expected) || expected !== current) return { ok: false, reason: "stale-state-version", expected, current };
    return { ok: true };
  }
  function playerContainsInstance(player,uid){if(!player||typeof uid!=="string")return false;const seen=new WeakSet(),stack=[player];while(stack.length){const value=stack.pop();if(!value||typeof value!=="object"||seen.has(value))continue;seen.add(value);if(value.uid===uid)return true;for(const child of Object.values(value))if(child&&typeof child==="object")stack.push(child)}return false}
  function stateContainsInstance(state,uid){const located=locateCardInstance(state,uid);return Boolean(located&&!located.ambiguous)}
  const remoteGameActions = new Set(["draw","ride","call","attack","guard","noGuard","finishAttack","endTurn","advance"]);
  const remoteManualActions = new Set("ability activate-skill add-critical add-damage alter-power attack-choice bind crest-add crest-place crest-skip counter-blast counter-charge damage-action damage-check deck-action deck-view draw-card drop-action drive-check field-to-g flip-g-unit g-assist g-assist-discard g-assist-finish g-assist-none g-assist-pick g-guard gdeck-flip-up gdeck-reveal gdeck-to-g gzone-flip-up gift-accel gift-force guard-perfect guardian-shield hand-to-bottom hand-to-damage hand-to-order hand-to-top heal-damage intercept lock mill minus move-rear-to move-select open-skills order-to-bottom order-to-drop order-to-hand order-to-soul order-rest order-flip order-to-top place play-order protect-to-hand public-reveal public-reveal-close quick-shield rest-selected reveal-action reveal-done reveal-top look-top return-g-vanguard reveal-top-cards selected-to-bottom selected-to-drop selected-to-hand selected-to-soul selected-to-top set-power shuffle soul-blast soul-charge stand-selected stride stride-confirm stride-cost stride-cancel superior-ride top-to-drop trigger-check trigger-pick trigger-skip view-gdeck view-selected-soul zone-move".split(" "));
  function validateRemoteActionRequest(state, request, expectedActorPlayerId = null) {
    const replay=validateRemoteRequest(state,request,expectedActorPlayerId);if(!replay.ok)return replay;const requestActorSide=Object.keys(state.players||{}).find(side=>state.players[side]?.playerId===request.actorPlayerId),triggerDecision=state.pendingTrigger?.side===requestActorSide&&/^manual:trigger-(?:pick|skip)(?::|$)/.test(request.action||"");
    // Trigger target choices are the active resolution. Drive/damage-check AUTO
    // abilities and additional damage checks can already be queued behind it;
    // those queues must not reject the joining player's trigger choice.
    if(!triggerDecision&&(state.pendingTurnEnd||state.pendingAbility||(state.pendingAbilities||[]).length||state.pendingTrigger||state.pendingHitResolution||state.pendingBattleEnd||(state.pendingDamageQueue||[]).length))return{ok:false,reason:"resolution-in-progress"};
    if(request.type==="setup-roll")return state.preMatch?.stage==="roll"&&state.preMatch.rolls?.bot===null?{ok:true}:{ok:false,reason:"setup-window-closed"};
    if(request.type==="setup-choice")return state.preMatch?.stage==="roll"&&state.preMatch.winner==="bot"&&["human","bot"].includes(request.firstSide)?{ok:true}:{ok:false,reason:"invalid-first-player-choice"};
    if(request.type==="setup-mulligan"){const hand=state.players?.bot?.hand||[],uids=request.handUids;if(state.preMatch?.stage!=="mulligan"||state.preMatch.mulliganDone?.bot||!Array.isArray(uids)||new Set(uids).size!==uids.length||uids.some(uid=>typeof uid!=="string"||!hand.some(card=>card?.uid===uid)))return{ok:false,reason:"invalid-mulligan-selection"};return{ok:true}}
    if(request.type==="select"){if(request.selected!==null&&(typeof request.selected!=="string"||request.selected.length>180))return{ok:false,reason:"invalid-selection"};if(request.selected!==null){const actorSide=Object.keys(state.players||{}).find(side=>state.players[side]?.playerId===request.actorPlayerId);if(!actorSide||!playerContainsInstance(state.players[actorSide],request.selected))return{ok:false,reason:"selected-card-not-controlled"}}return{ok:true}}
    if(request.type!=="action"||typeof request.action!=="string")return{ok:false,reason:"invalid-action-type"};
    if(request.selected!==undefined&&request.selected!==null&&(typeof request.selected!=="string"||request.selected.length>180))return{ok:false,reason:"invalid-selection"};
    if(typeof request.selected==="string"&&!stateContainsInstance(state,request.selected))return{ok:false,reason:"selected-card-not-found"};
    if(remoteGameActions.has(request.action)){
      const actorSide=Object.keys(state.players||{}).find(side=>state.players[side]?.playerId===request.actorPlayerId);
      if(!actorSide)return{ok:false,reason:"actor-not-in-match"};
      const actor=state.players[actorSide],isActorTurn=state.side===actorSide;
      const requiredPhase={draw:1,ride:2,call:4,attack:5,endTurn:6}[request.action];
      if(requiredPhase!==undefined&&(!isActorTurn||Number(state.phase)!==requiredPhase))return{ok:false,reason:!isActorTurn?"not-actor-turn":"wrong-phase"};
      if(request.action==="advance"&&!isActorTurn)return{ok:false,reason:"not-actor-turn"};
      const inHand=uid=>typeof uid==="string"&&(actor.hand||[]).some(card=>card?.uid===uid);
      const onField=uid=>typeof uid==="string"&&(actor.vanguard?.uid===uid||(actor.rear||[]).some(card=>card?.uid===uid));
      if((request.action==="ride"||request.action==="call")&&!inHand(request.selected))return{ok:false,reason:"selected-card-not-in-hand"};
      if(request.action==="attack"&&!onField(request.selected))return{ok:false,reason:"attacker-not-on-field"};
      if((request.action==="guard"||request.action==="noGuard")&&state.pendingAttack?.defenderSide!==actorSide)return{ok:false,reason:"not-defending-player"};
      if(request.action==="guard"&&!inHand(request.selected))return{ok:false,reason:"guard-card-not-in-hand"};
      if(request.action==="finishAttack"){
        const attack=state.pendingAttack;
        if(attack?.attackerSide!==actorSide)return{ok:false,reason:"not-attacking-player"};
        if(!attack.defenderDone||attack.driveCountPrompt||Number(attack.driveChecksRemaining||0)>0)return{ok:false,reason:"attack-resolution-incomplete"};
      }
      return{ok:true};
    }
    if(/^manual:[A-Za-z0-9:_ -]{1,180}$/.test(request.action)&&remoteManualActions.has(request.action.slice(7).split(":")[0])){
      const [command,...args]=request.action.slice(7).split(":"),actorSide=Object.keys(state.players||{}).find(side=>state.players[side]?.playerId===request.actorPlayerId),actor=state.players?.[actorSide];
      if(!actorSide)return{ok:false,reason:"actor-not-in-match"};
      if(command==="gift-force"){const[type,zone]=args,zones=["vanguard","rear-left","rear-right","rear-back-left","rear-back-center","rear-back-right",...Array.from({length:Number(actor.accelZones)||0},(_,i)=>`accel-${i+1}`)];if(!["Force I","Force II"].includes(type)||!zones.includes(zone))return{ok:false,reason:"invalid-force-marker-placement"};}
      if(command==="trigger-pick"){
        const pending=state.pendingTrigger,uid=args[0];
        if(!pending||pending.side!==actorSide||typeof uid!=="string")return{ok:false,reason:"no-owned-trigger-choice"};
        if(pending.stage==="heal-target"){
          if(!(actor.damage||[]).some(card=>card?.uid===uid))return{ok:false,reason:"invalid-heal-target"};
        }else{
          const target=locateCardInstance(state,uid);
          if(!target||target.ambiguous||target.side!==actorSide||!["vanguard","rear-guard"].includes(target.zone))return{ok:false,reason:"invalid-trigger-unit-target"};
          if(pending.stage==="stand-target"&&(target.zone==="vanguard"||!target.instance.rested))return{ok:false,reason:"invalid-stand-target"};
        }
      }
      if(command==="trigger-skip"&&(state.pendingTrigger?.side!==actorSide||state.pendingTrigger?.stage!=="heal-target"))return{ok:false,reason:"no-skippable-heal-choice"};
      if(command==="gdeck-reveal"||command==="gdeck-flip-up"){
        const item=(actor.gDeck||[]).find(card=>card?.uid===args[0]);
        if(!item)return{ok:false,reason:"gdeck-card-not-owned"};
        if(command==="gdeck-flip-up"&&item.faceUp)return{ok:false,reason:"gdeck-card-already-face-up"};
      }
      if(["stride","stride-cost","stride-confirm","stride-cancel"].includes(command)){
        if(state.side!==actorSide)return{ok:false,reason:"not-actor-turn"};
        if(command==="stride"&&(Number(state.phase)!==3||state.stridePerformed||state.pendingStride||typeof args[0]!=="string"||!(actor.gDeck||[]).some(card=>card?.uid===args[0]&&!card.faceUp)))return{ok:false,reason:"invalid-stride-selection"};
        if(command==="stride-cost"&&(!state.pendingStride||state.pendingStride.ownerSide!==actorSide||typeof args[0]!=="string"||!(actor.hand||[]).some(card=>card?.uid===args[0])))return{ok:false,reason:"invalid-stride-cost-selection"};
        if(command==="stride-confirm"){
          const pending=state.pendingStride,costUids=pending?.costUids;
          if(!pending||pending.ownerSide!==actorSide||state.stridePerformed||!(actor.gDeck||[]).some(card=>card?.uid===pending.unitUid&&!card.faceUp)||!Array.isArray(costUids)||!costUids.length||new Set(costUids).size!==costUids.length||costUids.some(uid=>!(actor.hand||[]).some(card=>card?.uid===uid)))return{ok:false,reason:"invalid-stride-payment"};
        }
        if(command==="stride-cancel"&&state.pendingStride?.ownerSide!==actorSide)return{ok:false,reason:"no-owned-stride-pending"};
      }
      if(command==="activate-skill"){
        const [sourceUid]=args,source=typeof sourceUid==="string"?locateCardInstance(state,sourceUid):null,abilityId=args.slice(1).join(":"),separator=abilityId.lastIndexOf(":"),cardId=separator>0?abilityId.slice(0,separator):"",rawIndex=separator>0?abilityId.slice(separator+1):"";
        if(state.side!==actorSide)return{ok:false,reason:"not-actor-turn"};
        if(!source||source.ambiguous||source.side!==actorSide||!(source.zone==="vanguard"||source.zone==="rear-guard"||source.zone==="g-deck"||source.zone==="g-zone"))return{ok:false,reason:"skill-source-not-controlled-on-field"};
        const isGZoneSource=source.zone==="g-deck"||source.zone==="g-zone";
        if(isGZoneSource&&(source.instance.faceUp!==false||(source.zone==="g-deck"&&source.instance.gDeckCard!==true)))return{ok:false,reason:"g-zone-act-source-must-be-face-down"};
        const definition=getReviewedAbilityDefinitionsForCard(String(source.instance.cardId)).find(item=>item?.id===abilityId&&item.kind==="ACT"&&String(item.cardId)===String(source.instance.cardId));
        const activationWindow=definition?.activationWindow||(isGZoneSource?"stride":"main");
        if(!["main","stride"].includes(activationWindow))return{ok:false,reason:"unsupported-activation-window"};
        const expectedPhase=activationWindow==="stride"?3:4;
        if(Number(state.phase)!==expectedPhase)return{ok:false,reason:"wrong-phase"};
        if(request.selected!==sourceUid)return{ok:false,reason:"skill-source-selection-mismatch"};
        if(!source||cardId!==String(source.instance.cardId)||!/^\d{1,2}$/.test(rawIndex)||Number(rawIndex)>63)return{ok:false,reason:"invalid-skill-selection"};
        if(state.pendingAbility||state.pendingTrigger||state.pendingAttack||state.pendingTurnEnd||(state.pendingAbilities||[]).length)return{ok:false,reason:"resolution-in-progress"};
      }
      if(command==="guard-perfect"){
        const [markerUid,costUid]=args,attack=state.pendingAttack;
        if(attack?.defenderSide!==actorSide||attack.defenderDone||typeof markerUid!=="string"||typeof costUid!=="string"||markerUid===costUid||!(actor.hand||[]).some(card=>card?.uid===markerUid)||!(actor.hand||[]).some(card=>card?.uid===costUid))return{ok:false,reason:"invalid-perfect-guard-payment"};
      }
      if(command==="g-guard"){
        const [guardianUid,healUid]=args,attack=state.pendingAttack;
        if(attack?.defenderSide!==actorSide||attack.defenderDone||typeof guardianUid!=="string"||typeof healUid!=="string"||!(actor.gDeck||[]).some(card=>card?.uid===guardianUid&&!card.faceUp)||!(actor.hand||[]).some(card=>card?.uid===healUid))return{ok:false,reason:"invalid-g-guard-payment"};
      }
      return{ok:true};
    }
    return{ok:false,reason:"unsupported-action"};
  }
  function payAbilityCosts(ability,context={},selection={}) {
    if (Array.isArray(ability?.costAlternatives)) {
      const index = selection.costAlternativeIndex;
      if (!Number.isInteger(index) || index < 0 || index >= ability.costAlternatives.length) return { ok: false, reason: "invalid-cost-alternative" };
      return payAbilityCosts({ ...ability, costs: ability.costAlternatives[index], costAlternatives: undefined }, context, selection);
    }
    const player=context.player,source=context.source,costs={"counter-blast":0,"soul-blast":0,"energy-blast":0,discard:0,"discard-grade-sum":0,"reveal-grade-from-hand":0,"source-discard":0,"source-retire":0,"source-to-soul":0,"source-to-bottom-deck":0,"return-filtered-drop-to-deck-bottom":0,"bind-same-name-from-drop":0,"source-turn-face-down":0,"rest-source":0,"source-bind":0,"source-bind-from-field-or-drop":0,"bind-heal-from-drop":0,"retire-rear-guard":0};
    if(!ability||!player||!source||ability.costStatus==="needs-review"||!Array.isArray(player.damage)||!Array.isArray(player.soul)||!Array.isArray(player.hand)||!Array.isArray(player.drop)||!Array.isArray(player.rear))return{ok:false,reason:"invalid-cost-context"};
    for(const cost of ability.costs||[]){if(cost.type==="discard-grade-sum"){const minimumGrade=Number(cost.minimumGrade);if(costs[cost.type]||!Number.isInteger(minimumGrade)||minimumGrade<1||cost.count!==undefined)return{ok:false,reason:"invalid-cost-definition"};costs[cost.type]=minimumGrade;continue}if(!Object.hasOwn(costs,cost.type))return{ok:false,reason:"unsupported-cost"};if(!Number.isInteger(Number(cost.count))||Number(cost.count)<1)return{ok:false,reason:"invalid-cost-definition"};costs[cost.type]+=Number(cost.count)}
    if(costs["energy-blast"]&&(context.hasEnergyGenerator!==true||!Number.isInteger(Number(player.energy))||Number(player.energy)<costs["energy-blast"]))return{ok:false,reason:"insufficient-energy"};
    const selected={"counter-blast":selection.cb||[],"soul-blast":selection.sb||[],discard:selection.discard||[],"discard-grade-sum":selection.gradeSumDiscard||[],"retire-rear-guard":selection.retireRearGuard||[],"return-filtered-drop-to-deck-bottom":selection.dropToDeckBottom||[],"bind-same-name-from-drop":selection.bindSameName||[]},chosen={};
    for(const type of Object.keys(selected)){
      const ids=selected[type];if(type==="discard-grade-sum"){
        const aggregateCosts=(ability.costs||[]).filter(cost=>cost.type===type);
        if(!Array.isArray(ids)||ids.some(uid=>typeof uid!=="string"||!uid)||new Set(ids).size!==ids.length)return{ok:false,reason:"invalid-cost-selection"};
        if(!aggregateCosts.length){if(ids.length)return{ok:false,reason:"unexpected-cost-selection"};chosen[type]=[];continue}
        if(aggregateCosts.length!==1||!ids.length)return{ok:false,reason:"invalid-cost-selection"};
        chosen[type]=ids.map(uid=>player.hand.find(card=>card?.uid===uid)).filter(Boolean);
        if(chosen[type].length!==ids.length)return{ok:false,reason:"cost-card-unavailable"};
        if(chosen[type].some(card=>card.uid===source.uid))return{ok:false,reason:"cannot-discard-source"};
        let totalGrade=0;
        for(const card of chosen[type]){const grade=Number(context.cardDefinitionForInstance?.(card)?.grade);if(!Number.isInteger(grade)||grade<0)return{ok:false,reason:"invalid-cost-card-grade"};totalGrade+=grade}
        if(totalGrade<costs[type])return{ok:false,reason:"discard-grade-sum-not-met"};
        continue;
      }
      if(!Array.isArray(ids)||new Set(ids).size!==ids.length||ids.length!==costs[type])return{ok:false,reason:"invalid-cost-selection"};
      const zone=type==="counter-blast"?player.damage:type==="soul-blast"?player.soul:type==="retire-rear-guard"?player.rear:type==="return-filtered-drop-to-deck-bottom"||type==="bind-same-name-from-drop"?player.drop:player.hand;
      chosen[type]=ids.map(uid=>zone.find(card=>card?.uid===uid)).filter(Boolean);
      if(chosen[type].length!==ids.length)return{ok:false,reason:"cost-card-unavailable"};
      if(type==="counter-blast"&&chosen[type].some(card=>card.faceDown))return{ok:false,reason:"damage-not-face-up"};
      if(type==="counter-blast")for(const cost of ability.costs||[])if(cost.type==="counter-blast"&&cost.filter){const matching=chosen[type].filter(card=>typeof context.cardDefinitionForInstance==="function"&&matchesTargetFilter(cost.filter,{...context,target:card,targetCard:context.cardDefinitionForInstance(card),targetZone:"damage"}));if(matching.length<Number(cost.count||0))return{ok:false,reason:"counter-blast-filter-not-met"}}
      if(type==="discard"&&chosen[type].some(card=>card.uid===source.uid))return{ok:false,reason:"cannot-discard-source"};
      if(type==="discard")for(const cost of ability.costs||[])if(cost.type==="discard"&&cost.filter){const matching=chosen[type].filter(card=>typeof context.cardDefinitionForInstance==="function"&&matchesTargetFilter(cost.filter,{...context,target:card,targetCard:context.cardDefinitionForInstance(card),targetZone:"hand"}));if(matching.length<Number(cost.count||0))return{ok:false,reason:"discard-filter-not-met"}}
      if(type==="retire-rear-guard"){
        const costsOfType=(ability.costs||[]).filter(cost=>cost.type===type);
        if(ids.length!==costsOfType.reduce((sum,cost)=>sum+Number(cost.count||0),0))return{ok:false,reason:"invalid-cost-selection"};
        const actorPlayerId=context.actorPlayerId||player.playerId||null;
        if(chosen[type].some(card=>!card?.uid||card.controllerPlayerId&&actorPlayerId&&card.controllerPlayerId!==actorPlayerId))return{ok:false,reason:"invalid-cost-target"};
        let cursor=0;
        for(const cost of costsOfType){
          for(let count=0;count<Number(cost.count);count++){
            const target=chosen[type][cursor++];
            if(!target||cost.targetFilter?.excludeSource&&target.uid===source.uid||!matchesTargetFilter(cost.targetFilter||{controller:"source-controller",zone:"rear-guard"},{...context,target,targetCard:context.cardDefinitionForInstance?.(target),targetZone:target.circle||target.zone||"rear-guard",targetControllerPlayerId:target.controllerPlayerId||actorPlayerId,sourceControllerPlayerId:actorPlayerId}))return{ok:false,reason:"invalid-cost-target"};
          }
        }
      }
      if(type==="return-filtered-drop-to-deck-bottom"){
        const filteredCosts=(ability.costs||[]).filter(cost=>cost.type===type);
        if(!filteredCosts.length) continue;
        const actorPlayerId=context.actorPlayerId||player.playerId||null;
        if(!Array.isArray(player.deck)||filteredCosts.length!==1||chosen[type].some(card=>
          card.ownerPlayerId&&actorPlayerId&&card.ownerPlayerId!==actorPlayerId||
          card.controllerPlayerId&&actorPlayerId&&card.controllerPlayerId!==actorPlayerId)||
          chosen[type].filter(card=>matchesTargetFilter(filteredCosts[0].filter||{},{...context,target:card,targetCard:context.cardDefinitionForInstance?.(card),targetZone:"drop"})).length!==Number(filteredCosts[0].count)) return {ok:false,reason:"filtered-drop-bottom-cost-not-met"};
      }
      if(type==="bind-same-name-from-drop"){
        const matchingCosts=(ability.costs||[]).filter(cost=>cost.type===type),actorPlayerId=context.actorPlayerId||player.playerId||null,sourceInDrop=player.drop.some(card=>card?.uid===source.uid);
        if(!matchingCosts.length)continue;
        if(!sourceInDrop||matchingCosts.length!==1||chosen[type].some(card=>card.ownerPlayerId&&actorPlayerId&&card.ownerPlayerId!==actorPlayerId||card.controllerPlayerId&&actorPlayerId&&card.controllerPlayerId!==actorPlayerId||!cardsShareName(context.cardDefinitionForInstance?.(source),context.cardDefinitionForInstance?.(card),{leftLocation:"drop",rightLocation:"drop"})))return{ok:false,reason:"same-name-bind-cost-not-met"};
      }
    }
    if(chosen.discard.some(card=>chosen["discard-grade-sum"].some(aggregateCard=>aggregateCard.uid===card.uid)))return{ok:false,reason:"duplicate-discard-cost-card"};
    if(costs["source-discard"]&&(costs["source-discard"]!==1||!player.hand.some(card=>card?.uid===source.uid)))return{ok:false,reason:"source-not-in-hand"};
    const revealedCostUids=selection.reveal||[],revealCosts=(ability.costs||[]).filter(cost=>cost.type==="reveal-grade-from-hand");if(!Array.isArray(revealedCostUids)||new Set(revealedCostUids).size!==revealedCostUids.length||revealedCostUids.length!==costs["reveal-grade-from-hand"])return{ok:false,reason:"invalid-reveal-cost-selection"};const revealedCostCards=revealedCostUids.map(uid=>player.hand.find(card=>card?.uid===uid)).filter(Boolean);if(revealedCostCards.length!==revealedCostUids.length||revealCosts.some((cost,index)=>Number(context.cardDefinitionForInstance?.(revealedCostCards[index])?.grade)!==Number(cost.grade)))return{ok:false,reason:"reveal-cost-filter-not-met"};
    const sourceZone=context.sourceZone,sourceIndex=sourceZone==="vanguard"?(player.vanguard?.uid===source.uid?-2:-1):player.rear.findIndex(card=>card?.uid===source.uid),rearCircle=/^(?:rear-(?:left|right|back-(?:left|center|right))|accel-\d+)$/.test(String(sourceZone||"")),sourceInPlay=sourceZone==="vanguard"?sourceIndex===-2:rearCircle&&sourceIndex>=0;
    if(costs["source-turn-face-down"]&&(costs["source-turn-face-down"]!==1||sourceZone!=="damage"||!player.damage.some(card=>card===source&&card.uid===source.uid&&!card.faceDown)||source.ownerPlayerId&&source.ownerPlayerId!==(context.actorPlayerId||player.playerId)||source.controllerPlayerId&&source.controllerPlayerId!==(context.actorPlayerId||player.playerId)))return{ok:false,reason:"source-not-face-up-in-damage"};
    if((costs["source-to-soul"]||costs["rest-source"])&&!sourceInPlay)return{ok:false,reason:"source-not-in-play"};
    if(costs["source-retire"]&&(costs["source-retire"]!==1||!sourceInPlay||sourceZone==="vanguard"))return{ok:false,reason:"source-not-retirable"};
    if(costs["source-to-bottom-deck"]&&(!player.drop.some(card=>card?.uid===source.uid)||costs["source-to-soul"]||costs["rest-source"]))return{ok:false,reason:"source-not-in-drop"};
    if(costs["source-bind"]&&(costs["source-bind"]!==1||!player.drop.some(card=>card?.uid===source.uid)))return{ok:false,reason:"source-not-in-drop"};
    const bindAnyZoneCount=costs["source-bind-from-field-or-drop"],sourceOnRear=rearCircle&&sourceIndex>=0,sourceInDrop=player.drop.some(card=>card?.uid===source.uid);
    if(bindAnyZoneCount&&(bindAnyZoneCount!==1||!(sourceOnRear||sourceZone==="drop"&&sourceInDrop)||source.ownerPlayerId!==player.playerId&&source.ownerPlayerId!==context.actorPlayerId||source.controllerPlayerId!==player.playerId&&source.controllerPlayerId!==context.actorPlayerId))return{ok:false,reason:"source-not-in-field-or-drop"};
    const bindHealCosts=(ability.costs||[]).filter(cost=>cost.type==="bind-heal-from-drop"),bindHealUid=selection.effectUid,bindHeal=player.drop.find(card=>card?.uid===bindHealUid&&card.uid!==source.uid);
    if(costs["bind-heal-from-drop"]&&(costs["bind-heal-from-drop"]!==1||!bindHeal||bindHealCosts.some(cost=>String(context.cardDefinitionForInstance?.(bindHeal)?.trigger||"").toLowerCase()!==String(cost.filter?.trigger||"heal").toLowerCase())))return{ok:false,reason:"invalid-bind-heal-target"};
    if(costs["retire-rear-guard"]>0){
      if(!Array.isArray(player.rear))return{ok:false,reason:"invalid-cost-definition"};
      const retireCosts=(ability.costs||[]).filter(cost=>cost.type==="retire-rear-guard"),selectedRetire=chosen["retire-rear-guard"]||[];
      if(!retireCosts.length||selectedRetire.length!==costs["retire-rear-guard"]||selectedRetire.some(target=>!player.rear.some(card=>card?.uid===target.uid)||target.controllerPlayerId&&context.actorPlayerId&&target.controllerPlayerId!==context.actorPlayerId||retireCosts.some(cost=>cost.targetFilter?.excludeSource&&target.uid===source.uid)))return{ok:false,reason:"invalid-cost-target"};
    }
    if(costs["rest-source"]&&source.rested)return{ok:false,reason:"source-already-rested"};
    let usageKey=null;
    if(ability.once||ability.usageRestriction){try{const cardName=context.cardDefinitionForInstance?.(source)?.name;usageKey=abilityUsageKey(context.turnId,player.playerId||context.actorPlayerId,source.uid,ability.id,ability.usageRestriction,cardName,ability.printedText||ability.raw)}catch{return{ok:false,reason:"missing-usage-identity"}};player.usedAbilities||=[];if(player.usedAbilities.includes(usageKey))return{ok:false,reason:"usage-restriction"}}
    if(usageKey)player.usedAbilities.push(usageKey);
    for(const card of revealedCostCards)context.emitEvent?.({type:"card.revealed",cardInstanceId:card.uid,controllerSide:context.side,reason:"ability-cost"});
    if(costs["source-discard"]){player.hand=player.hand.filter(card=>card.uid!==source.uid);player.drop.push(source);context.emitEvent?.({type:"card.discarded",cardInstanceId:source.uid,controllerSide:context.side,previousLocation:"hand",currentLocation:"drop"})}
    chosen["counter-blast"].forEach(card=>{card.faceDown=true});
    if(costs["source-turn-face-down"]){source.faceDown=true;context.emitEvent?.({type:"characteristic.changed",cardInstanceId:source.uid,targetLocation:"damage",reason:"ability-cost",before:{faceDown:false},after:{faceDown:true}})}
    if(costs["energy-blast"]){player.energy-=costs["energy-blast"];player.energySpentThisTurn=Number(player.energySpentThisTurn||0)+costs["energy-blast"]}
    if(chosen["soul-blast"].length){const ids=new Set(chosen["soul-blast"].map(card=>card.uid));player.soul=player.soul.filter(card=>!ids.has(card.uid));player.drop.push(...chosen["soul-blast"]);for(const card of chosen["soul-blast"])context.emitEvent?.({type:"card.moved",cardInstanceId:card.uid,controllerSide:context.side,previousLocation:"soul",currentLocation:"drop"})}
    const discardedCostCards=[...chosen.discard,...chosen["discard-grade-sum"]];if(discardedCostCards.length){const ids=new Set(discardedCostCards.map(card=>card.uid));player.hand=player.hand.filter(card=>!ids.has(card.uid));player.drop.push(...discardedCostCards);for(const card of discardedCostCards)context.emitEvent?.({type:"card.discarded",cardInstanceId:card.uid,controllerSide:context.side,previousLocation:"hand",currentLocation:"drop"})}
    if(costs["source-to-soul"]){if(sourceZone==="vanguard")player.vanguard=null;else player.rear[sourceIndex]=null;player.soul.push(source);context.emitEvent?.({type:"card.moved",cardInstanceId:source.uid,controllerSide:context.side,previousLocation:sourceZone,currentLocation:"soul"})}
    if(costs["source-retire"]){player.rear[sourceIndex]=null;player.drop.push(source);context.emitEvent?.({type:"card.retired",cardInstanceId:source.uid,controllerSide:context.side,previousLocation:sourceZone,currentLocation:"drop"})}
    if(costs["retire-rear-guard"]){for(const target of chosen["retire-rear-guard"]){const targetIndex=player.rear.findIndex(card=>card?.uid===target.uid),located=context.match&&locateCardInstance(context.match,target.uid),previousLocation=located&&!located.ambiguous?located.circle||located.zone:target.circle||target.zone||(["rear-left","rear-right","rear-back-left","rear-back-center","rear-back-right"][targetIndex]||`accel-${targetIndex-4}`);if(targetIndex<0)return{ok:false,reason:"invalid-cost-target"};player.rear[targetIndex]=null;player.drop.push(target);context.emitEvent?.(context.match?createGameEvent(context.match,{type:"card.retired",actingPlayerId:context.actorPlayerId||player.playerId||null,turnPlayerId:context.turnPlayerId||null,sourceCardInstanceId:source.uid,sourceOwnerPlayerId:source.ownerPlayerId||null,sourceControllerPlayerId:context.actorPlayerId||player.playerId||null,cardInstanceId:target.uid,subjectCardInstanceId:target.uid,subjectOwnerPlayerId:target.ownerPlayerId||null,subjectControllerPlayerId:context.actorPlayerId||player.playerId||null,previousLocation,currentLocation:"drop",circle:previousLocation,phase:context.phase||null,timingWindow:context.timingWindow||"ability-cost",reason:"ability-cost"}):{type:"card.retired",cardInstanceId:target.uid,controllerSide:context.side,previousLocation,currentLocation:"drop",circle:previousLocation})}}
    if(costs["source-to-bottom-deck"]){const index=player.drop.findIndex(card=>card?.uid===source.uid);if(index<0)return{ok:false,reason:"source-not-in-drop"};player.drop.splice(index,1);player.deck.unshift(source);context.emitEvent?.({type:"card.moved",cardInstanceId:source.uid,controllerSide:context.side,previousLocation:"drop",currentLocation:"deck"})}
    if(chosen["return-filtered-drop-to-deck-bottom"]?.length){const ids=new Set(chosen["return-filtered-drop-to-deck-bottom"].map(card=>card.uid));const cards=player.drop.filter(card=>ids.has(card?.uid));if(cards.length!==ids.size)return{ok:false,reason:"filtered-drop-bottom-cost-not-met"};player.drop=player.drop.filter(card=>!ids.has(card?.uid));for(const card of cards){card.zone="deck";card.circle=null;card.position=null;card.faceUp=false;card.rested=false;player.deck.unshift(card);context.emitEvent?.(context.match?createGameEvent(context.match,{type:"card.moved",actingPlayerId:context.actorPlayerId||player.playerId||null,turnPlayerId:context.turnPlayerId||null,sourceCardInstanceId:source.uid,sourceOwnerPlayerId:source.ownerPlayerId||null,sourceControllerPlayerId:context.actorPlayerId||player.playerId||null,cardInstanceId:card.uid,subjectCardInstanceId:card.uid,subjectOwnerPlayerId:card.ownerPlayerId||null,subjectControllerPlayerId:context.actorPlayerId||player.playerId||null,previousLocation:"drop",currentLocation:"deck",destinationPosition:"bottom",phase:context.phase||null,timingWindow:context.timingWindow||"ability-cost",reason:"ability-cost"}):{type:"card.moved",cardInstanceId:card.uid,previousLocation:"drop",currentLocation:"deck",destinationPosition:"bottom",reason:"ability-cost"})}}
    if(costs["source-bind"]){const index=player.drop.findIndex(card=>card?.uid===source.uid);if(index<0)return{ok:false,reason:"source-not-in-drop"};player.drop.splice(index,1);source.faceUp=true;player.bind||=[];player.bind.push(source);context.emitEvent?.({type:"card.bound",cardInstanceId:source.uid,controllerSide:context.side,previousLocation:"drop",currentLocation:"bind"})}
    if(bindAnyZoneCount){const oldLocation=sourceZone;let removed=false;if(sourceOnRear){player.rear[sourceIndex]=null;removed=true}else if(sourceZone==="drop"){const index=player.drop.findIndex(card=>card?.uid===source.uid);if(index>=0){player.drop.splice(index,1);removed=true}}if(!removed)return{ok:false,reason:"source-not-in-field-or-drop"};source.faceUp=true;player.bind||=[];player.bind.push(source);context.sourceBindCostPaid=true;context.emitEvent?.({type:"card.bound",cardInstanceId:source.uid,controllerSide:context.side,previousLocation:oldLocation,currentLocation:"bind"})}
    if(costs["bind-heal-from-drop"]){const index=player.drop.findIndex(card=>card?.uid===bindHealUid);if(index<0)return{ok:false,reason:"invalid-bind-heal-target"};const [card]=player.drop.splice(index,1);card.faceUp=true;player.bind||=[];player.bind.push(card);context.emitEvent?.({type:"card.bound",cardInstanceId:card.uid,controllerSide:context.side,previousLocation:"drop",currentLocation:"bind"})}
    if(chosen["bind-same-name-from-drop"]?.length){const ids=new Set(chosen["bind-same-name-from-drop"].map(card=>card.uid)),cards=player.drop.filter(card=>ids.has(card?.uid));if(cards.length!==ids.size)return{ok:false,reason:"same-name-bind-cost-not-met"};player.drop=player.drop.filter(card=>!ids.has(card?.uid));player.bind||=[];for(const card of cards){card.faceUp=true;card.zone="bind";card.circle=null;card.position=null;card.rested=false;player.bind.push(card);context.emitEvent?.(context.match?createGameEvent(context.match,{type:"card.bound",actingPlayerId:context.actorPlayerId||player.playerId||null,turnPlayerId:context.turnPlayerId||null,sourceCardInstanceId:source.uid,sourceOwnerPlayerId:source.ownerPlayerId||null,sourceControllerPlayerId:context.actorPlayerId||player.playerId||null,cardInstanceId:card.uid,subjectCardInstanceId:card.uid,subjectOwnerPlayerId:card.ownerPlayerId||null,subjectControllerPlayerId:context.actorPlayerId||player.playerId||null,previousLocation:"drop",currentLocation:"bind",phase:context.phase||null,timingWindow:context.timingWindow||"ability-cost",reason:"ability-cost"}):{type:"card.bound",cardInstanceId:card.uid,previousLocation:"drop",currentLocation:"bind",reason:"ability-cost"})}}
    if(costs["rest-source"])source.rested=true;
    return{ok:true,usageKey,paid:{counterBlast:chosen["counter-blast"].length,soulBlast:chosen["soul-blast"].length,discard:chosen.discard.length+chosen["discard-grade-sum"].length,retiredRearGuard:chosen["retire-rear-guard"].length,sourceToSoul:costs["source-to-soul"],sourceToBottomDeck:costs["source-to-bottom-deck"],returnDropToDeckBottom:chosen["return-filtered-drop-to-deck-bottom"].length,bindSameNameFromDrop:chosen["bind-same-name-from-drop"].length,restSource:costs["rest-source"],sourceBind:costs["source-bind"],bindHealFromDrop:costs["bind-heal-from-drop"]}};
  }  function abilitySourceZoneAtResolution(ability, pending, currentLocation) {
    if (ability?.kind === "AUTO" && pending?.eventContext?.eventId && pending?.field) return pending.field;
    return currentLocation || pending?.field || null;
  }

  function canResolveAbilitySource(ability, pending, actorPlayerId, sourceInstance, sourceIsInPlay) {
    if (!ability || !pending || !actorPlayerId || !sourceInstance) return false;
    const triggerOwner = pending.triggerControllerPlayerId || sourceInstance.controllerPlayerId;
    if (triggerOwner !== actorPlayerId) return false;
    if (sourceIsInPlay) return true;
    if (ability.kind === "ACT") {
      const currentZone=String(pending.field||pending.zone||"").toLowerCase();
      return (ability.requiredLocation||ability.definition?.requiredLocation||[]).some(zone=>String(zone).toLowerCase()===currentZone||zone==="g-zone"&&currentZone==="g-deck");
    }
    return ability.kind === "AUTO" && Boolean(pending.eventContext?.eventId);
  }
  function validateAbilityDecision(state, request, expectedPlayerId, pending, resourceContext = {}) {
    const replay = validateRemoteRequest(state, request, expectedPlayerId);
    if (!replay.ok) return replay;
    if (!request.matchId || request.matchId !== state.matchId) return { ok: false, reason: "wrong-match" };
    if (!expectedPlayerId || request.actorPlayerId !== expectedPlayerId) return { ok: false, reason: "wrong-actor" };
    const selection=request.selection;
    if (!pending || !selection || typeof selection !== "object" || Array.isArray(selection) || pending.instance?.uid !== selection.instanceUid || pending.ability?.id !== selection.abilityId) return { ok: false, reason: "wrong-ability" };
    if ((pending.triggerControllerPlayerId || pending.instance?.controllerPlayerId) !== expectedPlayerId) return { ok: false, reason: "source-not-controlled" };
    if (typeof request.accept !== "boolean") return { ok: false, reason: "invalid-decision" };
    if (!request.accept) return canDeclineAbility(pending.ability) ? { ok: true } : { ok: false, reason: "mandatory-ability" };
    if(selection.payCost!==undefined&&typeof selection.payCost!=="boolean")return{ok:false,reason:"invalid-cost-decision"};
    if(selection.payCost===false){const selectedCosts=selection.costSelections??{};if(pending.ability.kind!=="AUTO"||pending.ability.costStatus==="needs-review"||!((Array.isArray(pending.ability.costs)&&pending.ability.costs.length)||(Array.isArray(pending.ability.costAlternatives)&&pending.ability.costAlternatives.length))||selection.costAlternativeIndex!==undefined||!selectedCosts||typeof selectedCosts!=="object"||Array.isArray(selectedCosts)||Object.keys(selectedCosts).some(key=>!(["cb","sb","discard","gradeSumDiscard","reveal","retireRearGuard","dropToDeckBottom","bindSameName"].includes(key)))||Object.values(selectedCosts).some(ids=>!Array.isArray(ids)||ids.length))return{ok:false,reason:"cost-not-skipped"};return{ok:true}}
    const costs=selection.costSelections ?? {};
    const alternatives=pending.ability.costAlternatives;
    if(alternatives!==undefined&&!Array.isArray(alternatives))return{ok:false,reason:"invalid-cost-definition"};
    if(Array.isArray(alternatives)&&(!Number.isInteger(selection.costAlternativeIndex)||selection.costAlternativeIndex<0||selection.costAlternativeIndex>=alternatives.length))return{ok:false,reason:"invalid-cost-alternative"};
    if(!Array.isArray(alternatives)&&selection.costAlternativeIndex!==undefined)return{ok:false,reason:"unexpected-cost-alternative"};
    const selectedAbilityCosts=Array.isArray(alternatives)?alternatives[selection.costAlternativeIndex]:pending.ability.costs||[];
    if (!costs || typeof costs !== "object" || Array.isArray(costs) || Object.keys(costs).some(key=>!(["cb","sb","discard","gradeSumDiscard","reveal","retireRearGuard","dropToDeckBottom","bindSameName"].includes(key)))) return { ok: false, reason: "invalid-cost-selection" };
    const expected={cb:0,sb:0,discard:0,reveal:0,retireRearGuard:0,dropToDeckBottom:0,bindSameName:0},automaticCosts=new Set(["source-discard","source-retire","source-to-soul","source-to-bottom-deck","rest-source","source-bind","source-bind-from-field-or-drop","bind-heal-from-drop","retire-rear-guard"]);
    let aggregateGradeMinimum=null;
    for(const cost of selectedAbilityCosts){if(cost.type==="discard-grade-sum"){const minimumGrade=Number(cost.minimumGrade);if(aggregateGradeMinimum!==null||!Number.isInteger(minimumGrade)||minimumGrade<1||cost.count!==undefined)return{ok:false,reason:"invalid-cost-definition"};aggregateGradeMinimum=minimumGrade;continue}if(!Number.isInteger(Number(cost.count))||Number(cost.count)<1)return{ok:false,reason:"invalid-cost-definition"};const key=cost.type==="counter-blast"?"cb":cost.type==="soul-blast"?"sb":cost.type==="discard"?"discard":cost.type==="reveal-grade-from-hand"?"reveal":cost.type==="retire-rear-guard"?"retireRearGuard":cost.type==="return-filtered-drop-to-deck-bottom"?"dropToDeckBottom":cost.type==="bind-same-name-from-drop"?"bindSameName":null;if(key)expected[key]+=Number(cost.count);else if(cost.type==="energy-blast")continue;else if(!automaticCosts.has(cost.type))return{ok:false,reason:"unsupported-cost"};else if(Number(cost.count)!==1)return{ok:false,reason:"invalid-cost-definition"}}
    const revealSelections=costs.reveal??[];if(!Array.isArray(revealSelections)||revealSelections.some(uid=>typeof uid!=="string"||!uid||uid.length>180)||new Set(revealSelections).size!==revealSelections.length||revealSelections.length!==expected.reveal)return{ok:false,reason:"invalid-cost-selection"};
    for(const key of Object.keys(expected)){
      const ids=costs[key]??[];
      if(!Array.isArray(ids)||ids.some(uid=>typeof uid!=="string"||!uid||uid.length>180)||new Set(ids).size!==ids.length||ids.length!==expected[key])return{ok:false,reason:"invalid-cost-selection"};
    }
    const aggregateIds=costs.gradeSumDiscard??[];
    if(!Array.isArray(aggregateIds)||aggregateIds.some(uid=>typeof uid!=="string"||!uid||uid.length>180)||new Set(aggregateIds).size!==aggregateIds.length)return{ok:false,reason:"invalid-cost-selection"};
    if(aggregateGradeMinimum===null?aggregateIds.length>0:aggregateIds.length===0)return{ok:false,reason:"invalid-cost-selection"};
    if(Array.isArray(alternatives)){const optionActor=Object.values(state.players||{}).find(player=>player?.playerId===expectedPlayerId);if(!optionActor)return{ok:false,reason:"actor-not-in-match"};const optionDamage=(optionActor.damage||[]).filter(card=>!card.faceDown);if(!canPayAbilityCosts({...pending.ability,costs:selectedAbilityCosts,costAlternatives:undefined},{faceUpDamage:optionDamage.length,faceUpDamageCards:optionDamage,energy:optionActor.energy,hasEnergyGenerator:resourceContext.hasEnergyGenerator===true||(optionActor.crests||[]).some(card=>/energy generator/i.test(String(card?.cardName||card?.crestName||card?.name||""))),discardableHandCards:(optionActor.hand||[]).filter(card=>card?.uid!==pending.instance?.uid),cardDefinitionForInstance:resourceContext.cardDefinitionForInstance,dropCards:optionActor.drop||[],actorPlayerId:expectedPlayerId,sourceInstanceId:pending.instance?.uid}))return{ok:false,reason:"unpayable-cost"};}
    if(Object.values(expected).some(count=>count>0)||aggregateGradeMinimum!==null||aggregateIds.length>0){
      const actor=Object.values(state.players||{}).find(player=>player?.playerId===expectedPlayerId);
      if(!actor)return{ok:false,reason:"actor-not-in-match"};
      const inZone=(zone,uid)=>(actor[zone]||[]).some(card=>card?.uid===uid);
      if((costs.cb||[]).some(uid=>!inZone("damage",uid)))return{ok:false,reason:"cost-card-unavailable"};
      if((costs.cb||[]).some(uid=>actor.damage.find(card=>card?.uid===uid)?.faceDown))return{ok:false,reason:"damage-not-face-up"};
      const selectedDamageCards=(costs.cb||[]).map(uid=>actor.damage.find(card=>card?.uid===uid)).filter(Boolean);
      for(const cost of selectedAbilityCosts.filter(item=>item.type==="counter-blast"&&item.filter)){
        const matches=selectedDamageCards.filter(card=>matchesTargetFilter(cost.filter,{...resourceContext,target:card,targetCard:resourceContext.cardDefinitionForInstance?.(card),targetZone:"damage",targetControllerPlayerId:card.controllerPlayerId||expectedPlayerId,sourceControllerPlayerId:expectedPlayerId}));
        if(matches.length<Number(cost.count))return{ok:false,reason:"counter-blast-filter-not-met"};
      }
      if((costs.sb||[]).some(uid=>!inZone("soul",uid)))return{ok:false,reason:"cost-card-unavailable"};if((costs.dropToDeckBottom||[]).some(uid=>!inZone("drop",uid))||(costs.bindSameName||[]).some(uid=>!inZone("drop",uid)))return{ok:false,reason:"cost-card-unavailable"};
      if((costs.discard||[]).some(uid=>!inZone("hand",uid)))return{ok:false,reason:"cost-card-unavailable"};
      if((costs.discard||[]).includes(pending.instance?.uid))return{ok:false,reason:"cannot-discard-source"};
      if(aggregateIds.includes(pending.instance?.uid))return{ok:false,reason:"cannot-discard-source"};
      if(aggregateIds.some(uid=>!inZone("hand",uid)))return{ok:false,reason:"cost-card-unavailable"};
      if(aggregateIds.some(uid=>(costs.discard||[]).includes(uid)))return{ok:false,reason:"duplicate-discard-cost-card"};
      if(aggregateGradeMinimum!==null){const aggregateCards=aggregateIds.map(uid=>actor.hand.find(card=>card?.uid===uid)).filter(Boolean);let totalGrade=0;for(const card of aggregateCards){const grade=Number(resourceContext.cardDefinitionForInstance?.(card)?.grade);if(!Number.isInteger(grade)||grade<0)return{ok:false,reason:"invalid-cost-card-grade"};totalGrade+=grade}if(totalGrade<aggregateGradeMinimum)return{ok:false,reason:"discard-grade-sum-not-met"}}
      if((costs.reveal||[]).some(uid=>!inZone("hand",uid)))return{ok:false,reason:"cost-card-unavailable"};
      const retireSelections=costs.retireRearGuard??[];
      if(!Array.isArray(retireSelections)||retireSelections.some(uid=>typeof uid!=="string"||!uid||uid.length>180)||new Set(retireSelections).size!==retireSelections.length||retireSelections.length!==expected.retireRearGuard)return{ok:false,reason:"invalid-cost-selection"};
      let retireCursor=0;
      for(const cost of selectedAbilityCosts.filter(item=>item.type==="retire-rear-guard"))for(let count=0;count<Number(cost.count);count++){
        const uid=retireSelections[retireCursor++],target=(actor.rear||[]).find(card=>card?.uid===uid);
        if(!target)return{ok:false,reason:"cost-card-unavailable"};
        const opponentId=Object.values(state.players||{}).find(player=>player&&player.playerId!==expectedPlayerId)?.playerId||null,targetZone=target.circle||target.zone||"rear-guard";
        if(target.controllerPlayerId&&target.controllerPlayerId!==expectedPlayerId||cost.targetFilter?.excludeSource&&uid===pending.instance?.uid||!matchesTargetFilter(cost.targetFilter||{controller:"source-controller",zone:"rear-guard"},{source:pending.instance,target,targetCard:resourceContext.cardDefinitionForInstance?.(target),targetZone,targetControllerPlayerId:target.controllerPlayerId||expectedPlayerId,sourceControllerPlayerId:expectedPlayerId,opponentPlayerId:opponentId}))return{ok:false,reason:"invalid-cost-target"};
      }
      if(selectedAbilityCosts.some(cost=>cost.type==="source-retire")&&(!Array.isArray(actor.rear)||!actor.rear.some(card=>card?.uid===pending.instance?.uid)))return{ok:false,reason:"source-not-retirable"};
      if(selectedAbilityCosts.some(cost=>cost.type==="source-bind-from-field-or-drop")&&!([...((actor.rear)||[]).filter(Boolean),...(actor.drop||[])].some(card=>card?.uid===pending.instance?.uid)))return{ok:false,reason:"source-not-in-field-or-drop"};
    }
    for(const key of ["effectUid","targetUid","effectDiscardUid","callZone","circleZone","deckDestination","effectChoice","revelationTopUid"]){const value=selection[key];if(value!=null&&(typeof value!=="string"||value.length>180))return{ok:false,reason:"invalid-ability-selection"}}
    const multiMemoryStep=pending.ability.definition?.effects?.find(step=>step?.op==="search-top-up-to-two-filtered-one-to-hand-rest-to-memory"),multiMemoryUids=selection.effectUids;
    if(multiMemoryStep){if(!Array.isArray(multiMemoryUids)||multiMemoryUids.some(uid=>typeof uid!=="string"||!uid||uid.length>180)||new Set(multiMemoryUids).size!==multiMemoryUids.length||multiMemoryUids.length>2||selection.handChoiceUid!=null&&(typeof selection.handChoiceUid!=="string"||selection.handChoiceUid.length>180))return{ok:false,reason:"invalid-memory-search-selection"}}
    else if(selection.effectUids!==undefined||selection.handChoiceUid!==undefined)return{ok:false,reason:"unexpected-memory-search-selection"};
    const multiTargetStep=pending.ability.definition?.effects?.find(step=>step.op==="retire-up-to-targets"),targetUids=selection.targetUids;
    if(multiTargetStep&&!Array.isArray(targetUids))return{ok:false,reason:"missing-multi-target-selection"};
    if(targetUids!==undefined&&(!multiTargetStep||!Array.isArray(targetUids)||targetUids.length>Number(multiTargetStep.maximum)||targetUids.some(uid=>typeof uid!=="string"||!uid||uid.length>180)||new Set(targetUids).size!==targetUids.length))return{ok:false,reason:"invalid-ability-target-selection"};
    const circleMarkerStep=pending.ability.definition?.effects?.find(step=>step.op==="place-circle-marker");
    if(circleMarkerStep){const actor=Object.values(state.players||{}).find(player=>player?.playerId===expectedPlayerId),zone=selection.circleZone,rearIndex=({"rear-left":0,"rear-right":1,"rear-back-left":2,"rear-back-center":3,"rear-back-right":4})[zone],accel=typeof zone==="string"?zone.match(/^accel-(\d+)$/):null,zoneType=zone==="vanguard"?"vanguard":rearIndex!=null||accel?"rear-guard":null,configuration=circleMarkerStep.markerType==="Treasures"&&JSON.stringify(circleMarkerStep.circleTypes)===JSON.stringify(["vanguard","rear-guard"])||circleMarkerStep.markerType==="Dragontree"&&JSON.stringify(circleMarkerStep.circleTypes)===JSON.stringify(["rear-guard"]),zoneExists=zone==="vanguard"?Boolean(actor?.vanguard):rearIndex!=null?rearIndex<(actor?.rear||[]).length:Boolean(accel&&Number(accel[1])<=Number(actor?.accelZones||0));if(selection.targetUid!==undefined||selection.effectChoice!==undefined||!actor||!configuration||!circleMarkerStep.circleTypes.includes(zoneType)||!zoneExists)return{ok:false,reason:"invalid-marker-circle"};if((actor.giftZones||[]).some(marker=>marker?.zone===zone&&marker?.type===circleMarkerStep.markerType))return{ok:false,reason:"marker-already-present"}}
    else if(selection.circleZone!=null)return{ok:false,reason:"invalid-ability-selection"};
    const revelationStep=pending.ability.definition?.effects?.find(step=>step.op==="revelation-choice");
    if(revelationStep){if(!["soul","keep-top"].includes(selection.effectChoice))return{ok:false,reason:"invalid-ability-choice"};const actor=Object.values(state.players||{}).find(player=>player?.playerId===expectedPlayerId),target=selection.targetUid?locateCardInstance(state,selection.targetUid):null,standing=(actor?.rear||[]).filter(card=>card&&card.rested!==true);if(!Object.hasOwn(selection,"revelationTopUid")||(actor?.deck?.at(-1)?.uid??null)!==(selection.revelationTopUid??null))return{ok:false,reason:"stale-revelation-top-card"};if(selection.effectChoice==="keep-top"&&selection.targetUid)return{ok:false,reason:"unexpected-ability-target"};if(selection.effectChoice==="soul"&&!selection.targetUid&&standing.length)return{ok:false,reason:"missing-ability-target"};if(selection.effectChoice==="soul"&&selection.targetUid){const card=target?.instance,controller=target?.controllerPlayerId;if(!actor||!target||target.ambiguous||controller!==expectedPlayerId||target.zone!=="rear-guard"||card?.rested===true||!standing.some(unit=>unit.uid===card?.uid))return{ok:false,reason:"invalid-ability-target"}}}
    const engorgeStep=pending.ability.definition?.effects?.find(step=>step.op==="engorge");
    if(engorgeStep){const actor=Object.values(state.players||{}).find(player=>player?.playerId===expectedPlayerId),ids=selection.engorgeTargetUids,attack=state.pendingAttack;if(!actor||!Array.isArray(ids)||!ids.length||new Set(ids).size!==ids.length||ids.some(uid=>typeof uid!=="string"||!uid||uid===pending.instance?.uid||!(actor.rear||[]).some(card=>card?.uid===uid))||attack?.attackerUid!==pending.instance?.uid||attack?.attackerSide!==pending.side)return{ok:false,reason:"invalid-engorge-selection"}}else if(selection.engorgeTargetUids!==undefined&&selection.engorgeTargetUids!==null&&(!Array.isArray(selection.engorgeTargetUids)||selection.engorgeTargetUids.length))return{ok:false,reason:"unexpected-engorge-selection"}
    const choiceStep=pending.ability.definition?.effects?.find(step=>step.op==="g-guardian-grade-three-replacement-choice");
    if(choiceStep){const choice=choiceStep.choices.find(item=>item.id===selection.effectChoice),actor=Object.values(state.players||{}).find(player=>player?.playerId===expectedPlayerId),target=selection.targetUid?locateCardInstance(state,selection.targetUid):null,opponent=Object.values(state.players||{}).find(player=>player&&player!==actor);if(!choice||!actor||!target||target.ambiguous||!target.controllerPlayerId||!target.zone||!["vanguard","rear-guard"].includes(target.zone))return{ok:false,reason:"invalid-ability-target"};const wantedController=choice.targetFilter.controller==="opponent"?opponent?.playerId:actor.playerId;if(target.controllerPlayerId!==wantedController||(choice.targetFilter.zone==="vanguard"&&target.zone!=="vanguard"))return{ok:false,reason:"invalid-ability-target"}}
    else if(!revelationStep&&selection.effectChoice!=null)return{ok:false,reason:"invalid-ability-selection"};
    const gGuardianStep=pending.ability.definition?.effects?.find(step=>step.op==="g-guardian-discard-charge-choice");
    if(gGuardianStep){
      if(!["counter-charge","soul-charge"].includes(selection.chargeChoice))return{ok:false,reason:"invalid-charge-choice"};
      const actor=Object.values(state.players||{}).find(player=>player?.playerId===expectedPlayerId),sourceInDrop=(actor?.drop||[]).some(card=>card?.uid===pending.instance?.uid),sourceBound=(actor?.bind||[]).some(card=>card?.uid===pending.instance?.uid);
      if(!sourceInDrop&&!sourceBound)return{ok:false,reason:"source-not-in-drop"};
      const heal=(actor?.drop||[]).find(card=>card?.uid===selection.effectUid&&card.uid!==pending.instance?.uid);
      if(!heal||String(heal.triggerType||heal.trigger||"").toLowerCase()!=="heal")return{ok:false,reason:"invalid-bind-heal-target"};
      if(selection.chargeChoice==="counter-charge"){const down=(actor?.damage||[]).filter(card=>card?.faceDown),need=Math.min(1,down.length),ids=selection.damageUids??[];if(!Array.isArray(ids)||new Set(ids).size!==ids.length||ids.length!==need||ids.some(uid=>!down.some(card=>card.uid===uid)))return{ok:false,reason:"invalid-counter-charge-selection"}}
    }
    if(selection.chargeChoice!=null&&(!gGuardianStep||!["counter-charge","soul-charge"].includes(selection.chargeChoice)))return{ok:false,reason:"invalid-charge-choice"};
    if(selection.damageUids!==undefined&&(!Array.isArray(selection.damageUids)||selection.damageUids.some(uid=>typeof uid!=="string"||!uid||uid.length>180)||new Set(selection.damageUids).size!==selection.damageUids.length))return{ok:false,reason:"invalid-ability-selection"};
    if(selection.optionalNoTarget!==undefined&&typeof selection.optionalNoTarget!=="boolean")return{ok:false,reason:"invalid-ability-selection"};
    return { ok: true };
  }
  /** Promote only a pending ability controlled by the local player. Sides are remapped
   * between host and guest snapshots, so player identity is the authorization key. */
  function promotePendingAbilityForPlayer(state, playerId, localSide = "human") {
    if (!state || !playerId) return null;
    const queue = state.pendingAbilities ||= [];
    const current = state.pendingAbility;
    const candidates=[current,...queue].filter(item=>item?.ability?.kind==="AUTO"&&!item?.suppressPromptUntilRequirementMet);
    const turnPlayerId=candidates.map(item=>item.eventContext?.turnPlayerId).find(Boolean)||state.players?.[state.side]?.playerId||null;
    if(turnPlayerId&&playerId!==turnPlayerId&&(state.pendingAbilityPriorityPlayerId===turnPlayerId||candidates.some(item=>(item.triggerControllerPlayerId||item.instance?.controllerPlayerId)===turnPlayerId)))return null;
    if (current?.side === localSide && (current.triggerControllerPlayerId || current.instance?.controllerPlayerId) === playerId) return current;
    if (current) {
      const duplicate = queue.some(item => item.side === current.side && item.instance?.uid === current.instance?.uid && item.ability?.id === current.ability?.id);
      if (!duplicate) queue.unshift(current);
      state.pendingAbility = null;
    }
    const index = queue.findIndex(item => item?.side === localSide && !item?.suppressPromptUntilRequirementMet && (item.triggerControllerPlayerId || item.instance?.controllerPlayerId) === playerId);
    if (index < 0) return null;
    state.pendingAbility = queue.splice(index, 1)[0];
    return state.pendingAbility;
  }
  /** Return only AUTO abilities that became standby for the same exact event and controller. */
  function simultaneousAbilityGroup(state, pending) {
    const eventId = pending?.eventContext?.eventId, windowId=pending?.eventContext?.simultaneousWindowId, controllerId = pending?.triggerControllerPlayerId || pending?.instance?.controllerPlayerId;
    if ((!eventId && !windowId) || !controllerId) return [pending].filter(Boolean);
    const candidates = [state?.pendingAbility, ...(state?.pendingAbilities || [])].filter(item=>Boolean(item)&&!item?.suppressPromptUntilRequirementMet);
    const group = candidates.filter(item => item.ability?.kind === "AUTO" && (windowId ? item.eventContext?.simultaneousWindowId === windowId : item.eventContext?.eventId === eventId) && (item.triggerControllerPlayerId || item.instance?.controllerPlayerId) === controllerId);
    return group.includes(pending) ? group : [pending];
  }
  /** Project private ability decisions only to the player entitled to make them. */
  function projectPendingAbilitiesForSide(state, side) {
    const candidates=[state?.pendingAbility,...(state?.pendingAbilities||[])].filter(item=>item?.ability?.kind==="AUTO"&&!item?.suppressPromptUntilRequirementMet);
    const turnPlayerId=candidates.map(item=>item.eventContext?.turnPlayerId).find(Boolean)||state?.players?.[state?.side]?.playerId||null;
    const turnPlayerHasPending=Boolean(turnPlayerId&&candidates.some(item=>(item.triggerControllerPlayerId||item.instance?.controllerPlayerId)===turnPlayerId));
    const localPlayerId=state?.players?.[side]?.playerId||null,isOwnedByLocalPlayer=item=>item?.side===side&&(!localPlayerId||(item.triggerControllerPlayerId||item.instance?.controllerPlayerId)===localPlayerId);
    return { pendingAbility: isOwnedByLocalPlayer(state?.pendingAbility)&&!state.pendingAbility?.suppressPromptUntilRequirementMet ? state.pendingAbility : null, pendingAbilities: (state?.pendingAbilities || []).filter(item=>isOwnedByLocalPlayer(item)&&!item?.suppressPromptUntilRequirementMet), ...(turnPlayerHasPending?{pendingAbilityPriorityPlayerId:turnPlayerId}:{}) };
  }
  function registerCardAbilityKeywordIndex(entries) {
    if (!entries || typeof entries !== "object" || Array.isArray(entries)) throw new TypeError("Card keyword index must be a card-ID map.");
    const staged = [];
    for (const [cardId, keywords] of Object.entries(entries)) {
      if (!cardId || !Array.isArray(keywords) || keywords.length > 64 || keywords.some(keyword => typeof keyword !== "string" || !keyword.trim() || keyword.length > 64)) throw new TypeError(`Invalid keyword metadata for card ${cardId}.`);
      staged.push([String(cardId), [...new Set(keywords.map(keyword => keyword.trim().toLowerCase()))].sort()]);
    }
    for (const [cardId, keywords] of staged) {
      const current = cardAbilityKeywordIndex.get(cardId);
      if (current && JSON.stringify(current) !== JSON.stringify(keywords)) throw new Error(`Conflicting card keyword metadata for ${cardId}.`);
    }
    for (const [cardId, keywords] of staged) cardAbilityKeywordIndex.set(cardId, keywords);
    return { cards: staged.length, keywords: staged.reduce((count, [, values]) => count + values.length, 0) };
  }
  function getCardAbilityKeywords(cardOrId) {
    const cardId = typeof cardOrId === "string" || typeof cardOrId === "number" ? String(cardOrId) : String(cardOrId?.id || cardOrId?.cardId || "");
    const keywords = new Set(cardAbilityKeywordIndex.get(cardId) || []);
    if (Array.isArray(cardOrId?.abilityKeywords)) for (const keyword of cardOrId.abilityKeywords) if (typeof keyword === "string" && keyword.trim()) keywords.add(keyword.trim().toLowerCase());
    if (cardOrId && typeof cardOrId === "object" && typeof cardOrId.text === "string") {
      const cardText = cardOrId.text.toLowerCase();
      if (/^\s*glitter\s*\(\s*this card is a glitter\b/im.test(cardOrId.text)) keywords.add("glitter");
      for (const keyword of searchableAbilityKeywords) {
        const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        if (new RegExp(`\\b${escaped}\\b\\s*(?:[-–—]\\s*(?:AUTO|ACT|CONT|\\d+(?:st|nd|rd|th)\\s+time\\s+only)|[:(])`, "i").test(cardText)) keywords.add(keyword);
      }
      for (const ability of parseCardAbilities(cardOrId)) {
        for (const value of ability.definition?.keywords || []) {
          const keyword = typeof value === "string" ? value : value?.name;
          if (typeof keyword === "string" && keyword.trim()) keywords.add(keyword.trim().toLowerCase());
        }
        const body = String(ability.raw || "").replace(/^\s*\[[^\]]+\]\s*:\s*/, "").replace(/^\s*(?:AUTO|ACT|CONT)\s*:\s*/i, "").trim().toLowerCase();
        for (const keyword of searchableAbilityKeywords) if (body.startsWith(keyword) && (!body[keyword.length] || /[\s.(\d]/.test(body[keyword.length]))) keywords.add(keyword);
      }
    }
    return [...keywords].sort();
  }
  let abilityKeywordCache = new WeakMap();
  function hasAbilityKeyword(cardOrAbilities, keyword) {
    const expected=String(keyword||"").trim().toLowerCase();if(!expected)return false;
    if (typeof cardOrAbilities === "string" || typeof cardOrAbilities === "number") return (cardAbilityKeywordIndex.get(String(cardOrAbilities)) || []).includes(expected) || (expected === "sentinel" && (abilityDefinitionsByCardId.get(String(cardOrAbilities)) || []).some(definition => definition.kind === "CONT" && definition.source?.patternId === "cont-sentinel-keyword-v1" && (definition.keywords || []).includes("sentinel")));
    if(!Array.isArray(cardOrAbilities)&&cardOrAbilities&&typeof cardOrAbilities==="object"){if(getCardAbilityKeywords(cardOrAbilities).includes(expected))return true;let cached=abilityKeywordCache.get(cardOrAbilities);if(!cached){cached=new Map();abilityKeywordCache.set(cardOrAbilities,cached)}if(cached.has(expected))return cached.get(expected);const result=parseCardAbilities(cardOrAbilities).some(ability=>(ability.definition?.keywords||[]).some(value=>String(typeof value==="string"?value:value?.name||"").trim().toLowerCase()===expected));cached.set(expected,result);return result}
    return Array.isArray(cardOrAbilities)&&cardOrAbilities.some(ability=>(ability.definition?.keywords||[]).some(value=>String(typeof value==="string"?value:value?.name||"").trim().toLowerCase()===expected));
  }
  function hasActiveVanguardLimitBreakEnabler(player,{side,playerId,locateCardInstance:locate,cardDefinitionForInstance=instance=>instance}={}){
    if(!player||!side||!playerId||typeof locate!=="function")return false;
    const keyword="vanguard-limit-break-4-active-at-three-or-less";
    const active=(instance,zone)=>{
      if(!instance?.uid||instance.faceUp===false||instance.faceDown===true||instance.locked===true||instance.isLocked===true||instance.controllerPlayerId&&instance.controllerPlayerId!==playerId)return false;
      const location=locate(instance.uid);
      return Boolean(location&&!location.ambiguous&&location.instance===instance&&location.zone===zone&&location.side===side&&location.controllerPlayerId===playerId&&hasAbilityKeyword(cardDefinitionForInstance(instance),keyword));
    };
    return(player.rear||[]).some(instance=>active(instance,"rear-guard"))||(player.crests||[]).some(instance=>active(instance,"crest"));
  }
  function rideCandidateDefinitions(cardOrAbilities){const parsed=Array.isArray(cardOrAbilities)?cardOrAbilities:parseCardAbilities(cardOrAbilities),definitions=parsed.map(ability=>ability.definition).filter(Boolean),cardId=String(cardOrAbilities?.id||cardOrAbilities?.cardId||"");if(cardId)definitions.push(...getReviewedAbilityDefinitionsForCard(cardId));return definitions}
  function canRideCard(cardOrAbilities,context={}){
    const currentVanguard=context.vanguardCard,definitions=rideCandidateDefinitions(cardOrAbilities);
    if(hasAbilityKeyword(cardOrAbilities,"cannot-be-ridden")||definitions.some(definition=>(definition.keywords||[]).includes("cannot-be-ridden")))return false;
    for(const restriction of definitions.flatMap(definition=>definition.continuousRestrictions||[])){
      if(restriction.type==="ride-from-grade-and-name"&&(!currentVanguard||Number(currentVanguard.grade)!==Number(restriction.grade)||!cardHasName(currentVanguard,restriction.name,{contains:true,location:"vanguard"})))return false;
    }
    let activeSameNameRestriction=false;
    const candidateGrade=Number(cardOrAbilities?.grade??definitions[0]?.grade);
    for(const crest of context.crests||[]){
      const parsedCrestAbilities=parseCardAbilities(crest),crestAbilities=parsedCrestAbilities.length?parsedCrestAbilities:getReviewedAbilityDefinitionsForCard(String(crest?.cardId||crest?.id||""));
      for(const ability of crestAbilities){
        const definition=ability.definition||ability,kind=ability.kind||definition.kind,abilityId=ability.id||definition.id,cardId=ability.cardId||definition.cardId,requiredLocation=ability.requiredLocation||definition.requiredLocation;
        if(kind!=="CONT"||requiredLocation?.length!==1||requiredLocation[0]!=="crest"||String(definition.cardId)!==String(cardId)||definition.id!==abilityId)continue;
        for(const restriction of definition.continuousRestrictions||[]){
          if(restriction.type==="ride-same-name-as-vanguard")activeSameNameRestriction=true;
          if(restriction.type==="ride-grade-three-name-restricted"&&Number.isFinite(candidateGrade)&&candidateGrade>=Number(restriction.minimumGrade)&&!cardHasName(cardOrAbilities,restriction.name,{contains:true,location:"hand"}))return false;
        }
      }
    }
    return !activeSameNameRestriction||cardsShareName(context.vanguardCard,cardOrAbilities,{leftLocation:"vanguard",rightLocation:"hand"});
  }
  function canCallCard(cardOrAbilities,context={}){const definitions=rideCandidateDefinitions(cardOrAbilities);for(const restriction of definitions.flatMap(definition=>definition.continuousRestrictions||[])){if(restriction.type==="normal-call-requires-dragontree-marker"&&(!Number.isInteger(Number(context.dragontreeMarkerCount))||Number(context.dragontreeMarkerCount)<1))return false}return true}
  function claimRemoteRequest(state, actionId, limit = 512) {
    if (!state || !actionId || (state.processedActionIds || []).includes(actionId)) return false;
    const processed = state.processedActionIds ||= [];
    processed.push(actionId);
    if (processed.length > limit) processed.splice(0, processed.length - limit);
    return true;
  }

  /** Match explicit ability subject semantics against stable card-instance IDs. */
  function eventSubjectMatches(event, abilitySourceInstanceId, subject = "source") {
    if (!event || !abilitySourceInstanceId) return false;
    if (subject === "source") return event.sourceCardInstanceId === abilitySourceInstanceId || (event.type === "unit.attacked" && (event.attackingCardInstanceIds || []).includes(abilitySourceInstanceId));
    if (subject === "event-subject") return event.subjectCardInstanceId === abilitySourceInstanceId;
    if (subject === "event-target") return (event.targetCardInstanceIds || []).includes(abilitySourceInstanceId);
    if (subject === "ridden-unit") {
      // Structured ride events identify the old Vanguard as the target and the new
      // Vanguard as the event subject. Never let the rider satisfy a ridden-upon
      // trigger when the event includes its authoritative target IDs. Keep the
      // subject fallback for older event producers that did not record targets.
      const riddenTargets = Array.isArray(event.targetCardInstanceIds) ? event.targetCardInstanceIds : [];
      return riddenTargets.length ? riddenTargets.includes(abilitySourceInstanceId) : event.subjectCardInstanceId === abilitySourceInstanceId;
    }
    if (subject === "booster") return event.boosterCardInstanceId === abilitySourceInstanceId;
    if (subject === "boosted-unit") return event.boostedCardInstanceId === abilitySourceInstanceId;
    if (subject === "any") return true;
    return false;
  }

  // Exact official-import skill batches. Only the recorded card/index and full printed text
  // activate these shared handlers; unrelated sibling abilities remain unsupported.
  {
    const officialCoreFamilies = [
      { family: "ride", printedText: "[AUTO]:When this unit is rode upon, if you went second, draw a card.", rows: [
        ["official-dz-bt11-092en",0,"DZ-BT11/092EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT11/092EN&expansion=246&view=text"],
        ["official-dz-bt11-111en",0,"DZ-BT11/111EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT11/111EN&expansion=246&view=text"],
        ["official-dz-bt11-ex25en",0,"DZ-BT11/EX25EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT11/EX25EN&expansion=246&view=text"],
        ["official-dz-bt11-ex26en",0,"DZ-BT11/EX26EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT11/EX26EN&expansion=246&view=text"],
        ["official-dz-lbt02-091en",0,"DZ-LBT02/091EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-LBT02/091EN&expansion=247&view=text"],
        ["official-dz-lbt02-093en",0,"DZ-LBT02/093EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-LBT02/093EN&expansion=247&view=text"],
        ["official-dz-bt12-074en",0,"DZ-BT12/074EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT12/074EN&expansion=248&view=text"],
        ["official-dz-bt12-075en",0,"DZ-BT12/075EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT12/075EN&expansion=248&view=text"],
        ["official-dz-bt12-085en",0,"DZ-BT12/085EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT12/085EN&expansion=248&view=text"],
        ["official-dz-bt12-111en",0,"DZ-BT12/111EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT12/111EN&expansion=248&view=text"],
        ["official-dz-tb02-127en",0,"DZ-TB02/127EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-TB02/127EN&expansion=249&view=text"],
        ["official-dz-tb02-145en",0,"DZ-TB02/145EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-TB02/145EN&expansion=249&view=text"],
        ["official-dz-tb02-151en",0,"DZ-TB02/151EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-TB02/151EN&expansion=249&view=text"],
        ["official-dz-bt13-112en",0,"DZ-BT13/112EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT13/112EN&expansion=252&view=text"],
        ["official-dz-bt13-127en",0,"DZ-BT13/127EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT13/127EN&expansion=252&view=text"],
        ["official-dz-bt13-135en",0,"DZ-BT13/135EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT13/135EN&expansion=252&view=text"],
        ["official-dz-bt13-140en",0,"DZ-BT13/140EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT13/140EN&expansion=252&view=text"],
        ["official-dz-bt13-150en",0,"DZ-BT13/150EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT13/150EN&expansion=252&view=text"],
        ["official-dz-bt13-ex21en",0,"DZ-BT13/EX21EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT13/EX21EN&expansion=252&view=text"],
        ["official-dz-bt13-ex22en",0,"DZ-BT13/EX22EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT13/EX22EN&expansion=252&view=text"],
        ["official-dz-bt14-080en",0,"DZ-BT14/080EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT14/080EN&expansion=255&view=text"],
        ["official-dz-bt14-089en",0,"DZ-BT14/089EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT14/089EN&expansion=255&view=text"],
        ["official-dz-bt14-098en",0,"DZ-BT14/098EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT14/098EN&expansion=255&view=text"],
        ["official-dz-bt14-107en",0,"DZ-BT14/107EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT14/107EN&expansion=255&view=text"],
        ["official-dz-bt14-113en",0,"DZ-BT14/113EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT14/113EN&expansion=255&view=text"],
        ["official-dz-bt14-125en",0,"DZ-BT14/125EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT14/125EN&expansion=255&view=text"],
        ["official-dz-ss15-15thsp04en",0,"DZ-SS15/15thSP04EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-SS15/15thSP04EN&expansion=256&view=text"],
        ["official-dz-ss15-15thsp12en",0,"DZ-SS15/15thSP12EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-SS15/15thSP12EN&expansion=256&view=text"],
        ["official-dz-bt15-077en",0,"DZ-BT15/077EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT15/077EN&expansion=257&view=text"],
        ["official-dz-bt15-085en",0,"DZ-BT15/085EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT15/085EN&expansion=257&view=text"],
        ["official-dz-bt15-092en",0,"DZ-BT15/092EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT15/092EN&expansion=257&view=text"],
        ["official-dz-tbp01-069en",0,"DZ-TBP01/069EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-TBP01/069EN&expansion=258&view=text"],
        ["official-dz-tbp01-072en",0,"DZ-TBP01/072EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-TBP01/072EN&expansion=258&view=text"],
        ["official-dz-tbp01-075en",0,"DZ-TBP01/075EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-TBP01/075EN&expansion=258&view=text"],
        ["official-dz-tbp01-078en",0,"DZ-TBP01/078EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-TBP01/078EN&expansion=258&view=text"],
        ["official-dz-tbp01-081en",0,"DZ-TBP01/081EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-TBP01/081EN&expansion=258&view=text"],
        ["official-dz-tbp01-084en",0,"DZ-TBP01/084EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-TBP01/084EN&expansion=258&view=text"],
        ["official-dz-tbp01-087en",0,"DZ-TBP01/087EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-TBP01/087EN&expansion=258&view=text"],
        ["official-dz-tbp01-090en",0,"DZ-TBP01/090EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-TBP01/090EN&expansion=258&view=text"],
        ["official-dz-bt16-080en",0,"DZ-BT16/080EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT16/080EN&expansion=259&view=text"],
        ["official-dz-bt16-089en",0,"DZ-BT16/089EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT16/089EN&expansion=259&view=text"],
        ["official-dz-bt16-098en",0,"DZ-BT16/098EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT16/098EN&expansion=259&view=text"],
        ["official-dz-bt16-105en",0,"DZ-BT16/105EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT16/105EN&expansion=259&view=text"],
        ["official-dz-bt16-106en",0,"DZ-BT16/106EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT16/106EN&expansion=259&view=text"],
        ["official-dz-bt16-116en",0,"DZ-BT16/116EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT16/116EN&expansion=259&view=text"],
        ["official-dz-bt16-125en",0,"DZ-BT16/125EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT16/125EN&expansion=259&view=text"],
        ["official-dz-bt10-075en",0,"DZ-BT10/075EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT10/075EN&expansion=244&view=text"],
        ["official-dz-bt10-084en",0,"DZ-BT10/084EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT10/084EN&expansion=244&view=text"],
        ["official-dz-bt10-111en",0,"DZ-BT10/111EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT10/111EN&expansion=244&view=text"],
        ["official-dz-bt10-120en",0,"DZ-BT10/120EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT10/120EN&expansion=244&view=text"],
        ["official-dz-bt09-073en",0,"DZ-BT09/073EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT09/073EN&expansion=242&view=text"],
        ["official-dz-bt09-088en",0,"DZ-BT09/088EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT09/088EN&expansion=242&view=text"],
        ["official-dz-bt09-097en",0,"DZ-BT09/097EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT09/097EN&expansion=242&view=text"],
        ["official-dz-bt09-105en",0,"DZ-BT09/105EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT09/105EN&expansion=242&view=text"],
        ["official-dz-bt09-ex04en",0,"DZ-BT09/EX04EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT09/EX04EN&expansion=242&view=text"],
        ["official-dz-bt09-ex18en",0,"DZ-BT09/EX18EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT09/EX18EN&expansion=242&view=text"],
        ["official-dz-ss05-032en",0,"DZ-SS05/032EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-SS05/032EN&expansion=236&view=text"],
        ["official-dz-ss05-077en",0,"DZ-SS05/077EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-SS05/077EN&expansion=236&view=text"],
        ["official-dz-ss14-004en",0,"DZ-SS14/004EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-SS14/004EN&expansion=254&view=text"],
        ["official-dz-ss13-004en",0,"DZ-SS13/004EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-SS13/004EN&expansion=253&view=text"]
      ] },
      { family: "sentinel", printedText: "[CONT]:Sentinel (You may only have up to four cards with \"[CONT]:Sentinel\" in a deck)", rows: [
        ["official-dz-tb01-050en",0,"DZ-TB01/050EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-TB01/050EN&expansion=245&view=text"],
        ["official-dz-tb01-051en",0,"DZ-TB01/051EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-TB01/051EN&expansion=245&view=text"],
        ["official-dz-tb01-058en",0,"DZ-TB01/058EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-TB01/058EN&expansion=245&view=text"],
        ["official-dz-tb01-064en",0,"DZ-TB01/064EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-TB01/064EN&expansion=245&view=text"],
        ["official-dz-bt11-ex24en",0,"DZ-BT11/EX24EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT11/EX24EN&expansion=246&view=text"],
        ["official-dz-ss15-lg34en",0,"DZ-SS15/LG34EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-SS15/LG34EN&expansion=256&view=text"],
        ["official-dz-bt15-057en",0,"DZ-BT15/057EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT15/057EN&expansion=257&view=text"],
        ["official-dz-tbp01-091aen",0,"DZ-TBP01/091aEN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-TBP01/091aEN&expansion=258&view=text"],
        ["official-dz-bt16-ex36en",0,"DZ-BT16/EX36EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT16/EX36EN&expansion=259&view=text"],
        ["official-dz-ss05-098en",0,"DZ-SS05/098EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-SS05/098EN&expansion=236&view=text"],
        ["official-dz-ss05-099en",0,"DZ-SS05/099EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-SS05/099EN&expansion=236&view=text"],
        ["official-dz-ss05-100en",0,"DZ-SS05/100EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-SS05/100EN&expansion=236&view=text"],
        ["official-dz-ss05-101en",0,"DZ-SS05/101EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-SS05/101EN&expansion=236&view=text"],
        ["official-dz-ss05-102en",0,"DZ-SS05/102EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-SS05/102EN&expansion=236&view=text"],
        ["official-dz-ss05-cr30en",1,"DZ-SS05/CR30EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-SS05/CR30EN&expansion=236&view=text"],
        ["official-dz-ss12-019en",0,"DZ-SS12/019EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-SS12/019EN&expansion=251&view=text"],
        ["official-dz-ss11-011en",0,"DZ-SS11/011EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-SS11/011EN&expansion=250&view=text"],
        ["official-dz-ss14-012en",0,"DZ-SS14/012EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-SS14/012EN&expansion=254&view=text"],
        ["official-dz-ss13-012en",0,"DZ-SS13/012EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-SS13/012EN&expansion=253&view=text"]
      ] },
      { family: "sentinel", printedText: "[CONT]:Sentinel (You may only have up to four cards with sentinel in a deck)", rows: [
        ["official-dz-lbt02-064en",0,"DZ-LBT02/064EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-LBT02/064EN&expansion=247&view=text"],
        ["official-dz-tb02-065en",0,"DZ-TB02/065EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-TB02/065EN&expansion=249&view=text"],
        ["official-dz-bt13-078en",0,"DZ-BT13/078EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT13/078EN&expansion=252&view=text"],
        ["official-dz-bt13-083en",0,"DZ-BT13/083EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT13/083EN&expansion=252&view=text"],
        ["official-dz-bt13-088en",0,"DZ-BT13/088EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT13/088EN&expansion=252&view=text"],
        ["official-dz-bt13-093en",0,"DZ-BT13/093EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT13/093EN&expansion=252&view=text"],
        ["official-dz-bt13-097en",0,"DZ-BT13/097EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT13/097EN&expansion=252&view=text"],
        ["official-dz-bt13-102en",0,"DZ-BT13/102EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT13/102EN&expansion=252&view=text"],
        ["official-dz-bt13-ex20en",0,"DZ-BT13/EX20EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT13/EX20EN&expansion=252&view=text"]
      ] },
      { family: "sentinel", printedText: "[CONT]:Sentinel", rows: [
        ["official-dz-bt15-fr34en",0,"DZ-BT15/FR34EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT15/FR34EN&expansion=257&view=text"],
        ["official-dz-ss11-019en-r",0,"DZ-SS11/019EN-R","https://en.cf-vanguard.com/cardlist/?cardno=DZ-SS11/019EN-R&expansion=250&view=text"],
        ["official-bcs2425-vgv01",0,"BCS2425/VGV01","https://en.cf-vanguard.com/cardlist/?cardno=BCS2425/VGV01&expansion=0&view=text"],
        ["official-bcs2425-vgv02",0,"BCS2425/VGV02","https://en.cf-vanguard.com/cardlist/?cardno=BCS2425/VGV02&expansion=0&view=text"],
        ["official-bsf2026-vgs01a",0,"BSF2026/VGS01a","https://en.cf-vanguard.com/cardlist/?cardno=BSF2026/VGS01a&expansion=0&view=text"],
        ["official-d-pr-1010en",0,"D-PR/1010EN","https://en.cf-vanguard.com/cardlist/?cardno=D-PR/1010EN&expansion=0&view=text"]
      ] },
      { family: "power", printedText: "[CONT](RC):During your turn, this unit gets [Power]+2000.", rows: [
        ["official-dz-tb02-128en",2,"DZ-TB02/128EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-TB02/128EN&expansion=249&view=text"],
        ["official-dz-tb02-129en",2,"DZ-TB02/129EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-TB02/129EN&expansion=249&view=text"],
        ["official-dz-tb02-131en",2,"DZ-TB02/131EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-TB02/131EN&expansion=249&view=text"],
        ["official-dz-tb02-132en",2,"DZ-TB02/132EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-TB02/132EN&expansion=249&view=text"],
        ["official-dz-tb02-134en",2,"DZ-TB02/134EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-TB02/134EN&expansion=249&view=text"],
        ["official-dz-tb02-135en",2,"DZ-TB02/135EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-TB02/135EN&expansion=249&view=text"],
        ["official-dz-tb02-137en",2,"DZ-TB02/137EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-TB02/137EN&expansion=249&view=text"],
        ["official-dz-tb02-138en",2,"DZ-TB02/138EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-TB02/138EN&expansion=249&view=text"],
        ["official-dz-tb02-140en",2,"DZ-TB02/140EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-TB02/140EN&expansion=249&view=text"],
        ["official-dz-tb02-141en",2,"DZ-TB02/141EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-TB02/141EN&expansion=249&view=text"]
      ] },
    ];
    for (const {family, printedText, rows} of officialCoreFamilies) {
      registerAbilityDefinitions(rows.map(([cardId, index, officialCardNumber, officialReference]) => {
        const id = `${cardId}:${index}`;
        const base = {id, cardId, printedText, choicesReviewed: true, costsReviewed: true, conditionsReviewed: true,
          source: {dataset: "Bushiroad official card list", officialCardNumber, officialReference,
            cardTextVerification: "official-catalog-import-reviewed"}};
        if (family === "ride") return {...base, kind: "AUTO", requiredLocation: ["vanguard"],
          source: {...base.source, patternId: "auto-rode-upon-second-player-draw-v1", review: "Exact imported AUTO. The controller of the prior Vanguard draws only when going second."},
          trigger: {status: "recognized-trigger", eventType: "card.ridden", subject: "event-target", circles: ["vanguard"]},
          conditions: [{type: "controller-went-second"}], effects: [{op: "draw", count: 1}]};
        if (family === "sentinel") return {...base, kind: "CONT", keywords: ["sentinel"],
          source: {...base.source, patternId: "cont-sentinel-keyword-v1", review: "Exact imported passive Sentinel keyword, not the separate guarding ability."}};
        return {...base, kind: "CONT", requiredLocation: ["rear-guard"],
          source: {...base.source, patternId: "cont-rc-own-turn-power-v1", review: "Exact imported RC continuous power, limited to its controller turn."},
          effects: [{op: "continuous-power", target: "source", amount: 2000, duration: "continuous", condition: {op: "controller-turn"}}]};
      }));
    }
  }

  // Reviewed exact official-import optional and guardian skill families.
  {
    const officialGuardianFamilies = [
      {family:"guard",printedText:"[AUTO]:When this unit is put on (GC), choose one of your units, and it cannot be hit until end of that battle. If your hand has two or more cards, choose a card from hand, and discard it.",rows:[
        ["official-dz-tb01-050en",1,"DZ-TB01/050EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-TB01/050EN&expansion=245&view=text"],
        ["official-dz-tb01-051en",1,"DZ-TB01/051EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-TB01/051EN&expansion=245&view=text"],
        ["official-dz-tb01-058en",1,"DZ-TB01/058EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-TB01/058EN&expansion=245&view=text"],
        ["official-dz-tb01-064en",1,"DZ-TB01/064EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-TB01/064EN&expansion=245&view=text"],
        ["official-dz-bt11-ex24en",1,"DZ-BT11/EX24EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT11/EX24EN&expansion=246&view=text"],
        ["official-dz-ss11-011en",1,"DZ-SS11/011EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-SS11/011EN&expansion=250&view=text"]
      ]},
      {family:"soul",printedText:"[AUTO]:When this card is discarded from hand during your turn, you may put this card into soul.",rows:[
        ["official-dz-bt11-042en",0,"DZ-BT11/042EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT11/042EN&expansion=246&view=text"],
        ["official-dz-lbt02-040en",0,"DZ-LBT02/040EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-LBT02/040EN&expansion=247&view=text"],
        ["official-dz-lbt02-059en",0,"DZ-LBT02/059EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-LBT02/059EN&expansion=247&view=text"],
        ["official-dz-lbt02-085en",0,"DZ-LBT02/085EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-LBT02/085EN&expansion=247&view=text"],
        ["official-dz-lbt02-fr37en",0,"DZ-LBT02/FR37EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-LBT02/FR37EN&expansion=247&view=text"],
        ["official-dz-bt12-027en",0,"DZ-BT12/027EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT12/027EN&expansion=248&view=text"],
        ["official-dz-bt13-085en",0,"DZ-BT13/085EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT13/085EN&expansion=252&view=text"],
        ["official-dz-ss15-re14en",0,"DZ-SS15/Re14EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-SS15/Re14EN&expansion=256&view=text"],
        ["official-dz-bt10-041en",0,"DZ-BT10/041EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT10/041EN&expansion=244&view=text"]
      ]},
      {family:"guard",printedText:"[AUTO]:When this unit is put on (GC), choose one of your units, and it cannot be hit until end of that battle. If your hand has two or more cards, choose a card from your hand, and discard it.",rows:[
        ["official-dz-lbt02-064en",1,"DZ-LBT02/064EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-LBT02/064EN&expansion=247&view=text"],
        ["official-dz-tb02-065en",1,"DZ-TB02/065EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-TB02/065EN&expansion=249&view=text"],
        ["official-dz-bt13-078en",1,"DZ-BT13/078EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT13/078EN&expansion=252&view=text"],
        ["official-dz-bt13-083en",1,"DZ-BT13/083EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT13/083EN&expansion=252&view=text"],
        ["official-dz-bt13-088en",1,"DZ-BT13/088EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT13/088EN&expansion=252&view=text"],
        ["official-dz-bt13-093en",1,"DZ-BT13/093EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT13/093EN&expansion=252&view=text"],
        ["official-dz-bt13-097en",1,"DZ-BT13/097EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT13/097EN&expansion=252&view=text"],
        ["official-dz-bt13-102en",1,"DZ-BT13/102EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT13/102EN&expansion=252&view=text"],
        ["official-dz-bt13-ex20en",1,"DZ-BT13/EX20EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT13/EX20EN&expansion=252&view=text"],
        ["official-dz-ss15-lg34en",1,"DZ-SS15/LG34EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-SS15/LG34EN&expansion=256&view=text"],
        ["official-dz-bt15-057en",1,"DZ-BT15/057EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT15/057EN&expansion=257&view=text"],
        ["official-dz-bt15-fr34en",1,"DZ-BT15/FR34EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT15/FR34EN&expansion=257&view=text"],
        ["official-dz-tbp01-091aen",1,"DZ-TBP01/091aEN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-TBP01/091aEN&expansion=258&view=text"],
        ["official-dz-bt16-ex36en",1,"DZ-BT16/EX36EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT16/EX36EN&expansion=259&view=text"],
        ["official-dz-ss05-098en",1,"DZ-SS05/098EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-SS05/098EN&expansion=236&view=text"],
        ["official-dz-ss05-099en",1,"DZ-SS05/099EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-SS05/099EN&expansion=236&view=text"],
        ["official-dz-ss05-100en",1,"DZ-SS05/100EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-SS05/100EN&expansion=236&view=text"],
        ["official-dz-ss05-101en",1,"DZ-SS05/101EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-SS05/101EN&expansion=236&view=text"],
        ["official-dz-ss05-102en",1,"DZ-SS05/102EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-SS05/102EN&expansion=236&view=text"],
        ["official-d-pr-1010en",1,"D-PR/1010EN","https://en.cf-vanguard.com/cardlist/?cardno=D-PR/1010EN&expansion=0&view=text"]
      ]},
      {family:"shield",printedText:"[CONT](GC):If your opponent's vanguard is grade 3 or greater, this unit gets [Shield]+5000.",rows:[
        ["official-dz-bt12-003en",2,"DZ-BT12/003EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT12/003EN&expansion=248&view=text"],
        ["official-dz-tb02-067en",1,"DZ-TB02/067EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-TB02/067EN&expansion=249&view=text"],
        ["official-dz-tb02-068en",1,"DZ-TB02/068EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-TB02/068EN&expansion=249&view=text"],
        ["official-dz-tbp01-093aen",0,"DZ-TBP01/093aEN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-TBP01/093aEN&expansion=258&view=text"],
        ["official-dz-tbp01-094aen",0,"DZ-TBP01/094aEN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-TBP01/094aEN&expansion=258&view=text"],
        ["official-d-pr-1047en",1,"D-PR/1047EN","https://en.cf-vanguard.com/cardlist/?cardno=D-PR/1047EN&expansion=251&view=text"],
        ["official-d-pr-1049en",1,"D-PR/1049EN","https://en.cf-vanguard.com/cardlist/?cardno=D-PR/1049EN&expansion=251&view=text"],
        ["official-d-pr-1041en",1,"D-PR/1041EN","https://en.cf-vanguard.com/cardlist/?cardno=D-PR/1041EN&expansion=250&view=text"],
        ["official-d-pr-1043en",1,"D-PR/1043EN","https://en.cf-vanguard.com/cardlist/?cardno=D-PR/1043EN&expansion=250&view=text"]
      ]},
    ];
    for (const {family, printedText, rows} of officialGuardianFamilies) {
      registerAbilityDefinitions(rows.map(([cardId,index,officialCardNumber,officialReference]) => {
        const id = `${cardId}:${index}`;
        const base = {id,cardId,printedText,choicesReviewed:true,costsReviewed:true,conditionsReviewed:true,
          source:{dataset:"Bushiroad official card list",officialCardNumber,officialReference,cardTextVerification:"official-catalog-import-reviewed"}};
        if (family === "soul") return {...base,kind:"AUTO",optional:true,requiredLocation:["hand"],
          trigger:{status:"recognized-trigger",eventType:"card.discarded",subject:"event-subject",sourceLocation:"hand",destinationLocation:"drop",turnRelation:"controller"},
          conditions:[{type:"controller-turn"}],
          source:{...base.source,patternId:"auto-hand-discard-self-optional-to-soul-v1",review:"Exact imported optional discard. Only the exact discarded source may move from Drop to Soul on its owner's turn."},
          effects:[{op:"move-source-to-soul",target:"source",from:"drop"}]};
        if (family === "shield") return {...base,kind:"CONT",requiredLocation:["guardian"],
          source:{...base.source,patternId:"cont-gc-opponent-grade-shield-v1",review:"Exact imported continuous guardian shield, against an opposing grade three or greater Vanguard."},
          effects:[{op:"continuous-shield",target:"source",amount:5000,duration:"continuous",condition:{op:"opponent-vanguard-grade-at-least",grade:3}}]};
        return {...base,kind:"AUTO",trigger:{status:"recognized-trigger",eventType:"card.placed",subject:"source",circles:["guardian"]},
          source:{...base.source,patternId:"auto-gc-protect-then-conditional-discard-v1",review:"Exact imported guardian protection then conditional discard. Only the defending player chooses their own discard, if required."},
          effects:[{op:"protect-target",target:"chosen",duration:"battle",requiresAttackedTarget:true,targetFilter:{controller:"source-controller",cardType:"unit",mustBeAttacked:true}},
            {op:"discard-from-hand",target:"controller",count:1,condition:{op:"hand-count-at-least",count:2}}]};
      }));
    }
  }

  // Exact imported boost-close and dual-circle continuous power/shield families.
  {
    const importedBattleFamilies = [
      {family:"boost",printedText:"[AUTO](RC):At the end of the battle this unit boosted, [COST][put this unit into soul], choose one of your units, and it gets [Power]+2000 until end of turn.",rows:[
        ["official-dz-lbt02-tgr04en",0,"DZ-LBT02/TGR04EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-LBT02/TGR04EN&expansion=247&view=text"],
        ["official-dz-tb02-066en",1,"DZ-TB02/066EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-TB02/066EN&expansion=249&view=text"],
        ["official-dz-bt13-056en",0,"DZ-BT13/056EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT13/056EN&expansion=252&view=text"],
        ["official-dz-bt13-059en",0,"DZ-BT13/059EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT13/059EN&expansion=252&view=text"],
        ["official-dz-bt13-062en",0,"DZ-BT13/062EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT13/062EN&expansion=252&view=text"],
        ["official-dz-bt13-065en",0,"DZ-BT13/065EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT13/065EN&expansion=252&view=text"],
        ["official-dz-bt13-068en",0,"DZ-BT13/068EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT13/068EN&expansion=252&view=text"],
        ["official-d-pr-1045en",1,"D-PR/1045EN","https://en.cf-vanguard.com/cardlist/?cardno=D-PR/1045EN&expansion=251&view=text"],
        ["official-d-pr-1039en",1,"D-PR/1039EN","https://en.cf-vanguard.com/cardlist/?cardno=D-PR/1039EN&expansion=250&view=text"],
        ["official-d-pr-796en",1,"D-PR/796EN","https://en.cf-vanguard.com/cardlist/?cardno=D-PR/796EN&expansion=0&view=text"],
        ["official-d-pr-799en",1,"D-PR/799EN","https://en.cf-vanguard.com/cardlist/?cardno=D-PR/799EN&expansion=0&view=text"]
      ]},
      {family:"damage",printedText:"[CONT](RC)/(GC):If your damage zone has four or more cards, this unit gets [Power]+10000/[Shield]+10000. (Active on opponent's turn too)",rows:[
        ["official-dz-bt10-067en",0,"DZ-BT10/067EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT10/067EN&expansion=244&view=text"],
        ["official-dz-bt10-076en",0,"DZ-BT10/076EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT10/076EN&expansion=244&view=text"],
        ["official-dz-bt10-085en",0,"DZ-BT10/085EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT10/085EN&expansion=244&view=text"],
        ["official-dz-bt10-095en",0,"DZ-BT10/095EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT10/095EN&expansion=244&view=text"],
        ["official-dz-bt10-103en",0,"DZ-BT10/103EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT10/103EN&expansion=244&view=text"],
        ["official-dz-bt10-112en",0,"DZ-BT10/112EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT10/112EN&expansion=244&view=text"]
      ]},
    ];
    for (const {family,printedText,rows} of importedBattleFamilies) {
      registerAbilityDefinitions(rows.map(([cardId,index,officialCardNumber,officialReference])=>{
        const id=`${cardId}:${index}`;
        const base={id,cardId,printedText,choicesReviewed:true,costsReviewed:true,conditionsReviewed:true,
          source:{dataset:"Bushiroad official card list",officialCardNumber,officialReference,cardTextVerification:"official-catalog-import-reviewed"}};
        if(family==="boost")return {...base,kind:"AUTO",optional:true,requiredLocation:["rear-guard"],
          trigger:{status:"recognized-trigger",eventType:"battle.close-step",subject:"booster",circles:[]},costs:[{type:"source-to-soul",count:1}],
          source:{...base.source,patternId:"auto-boosted-battle-close-source-to-soul-power-v1",review:"Exact printed booster end-of-battle timing. The exact source pays its Soul cost; the controller selects a legal friendly unit."},
          effects:[{op:"modify-power-target",target:"chosen",amount:2000,duration:"turn",targetFilter:{controller:"source-controller",cardType:"unit"}}]};
        const condition={op:"controller-damage-at-least",count:4};
        return {...base,kind:"CONT",requiredLocation:["rear-guard","guardian"],
          source:{...base.source,patternId:"cont-rc-gc-damage-threshold-power-shield-v1",review:"Exact four-damage condition; power on RC and shield on GC, active on either turn."},
          effects:[{op:"continuous-power",target:"source",amount:10000,duration:"continuous",location:"rear-guard",condition},
            {op:"continuous-shield",target:"source",amount:10000,duration:"continuous",location:"guardian",condition}]};
      }));
    }
  }

  // Exact reviewed imported Vanguard-name-based CONT effects. Each row preserves the full text and printing.
  {
    const namedVanguardImportFamilies = [
      {...{"family":"dual","printed":"[CONT](RC)/(GC):If you have a grade 3 or greater vanguard with \"Kyoya\" in its card name, this unit gets [Power]+5000/[Shield]+5000. (Active on opponent's turn too)","grade":3,"name":"Kyoya","power":5000,"shield":5000},rows:[["official-dz-tb01-072en",0,"DZ-TB01/072EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-TB01/072EN&expansion=245&view=text"]]},
      {...{"family":"dual","printed":"[CONT](RC)/(GC):If you have a grade 3 or greater vanguard with \"Kyoya\" in its card name, this unit gets [Power]+5000/[Shield]+5000.","grade":3,"name":"Kyoya","power":5000,"shield":5000},rows:[["official-dz-tb01-h73en",0,"DZ-TB01/H73EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-TB01/H73EN&expansion=245&view=text"]]},
      {...{"family":"dual","printed":"[CONT](RC)/(GC):If you have a grade 3 or greater vanguard with \"Wirbel\" in its card name, this unit gets [Power]+5000/[Shield]+5000. (Active on opponent's turn too)","grade":3,"name":"Wirbel","power":5000,"shield":5000},rows:[["official-dz-bt11-071en",0,"DZ-BT11/071EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT11/071EN&expansion=246&view=text"]]},
      {...{"family":"guard","printed":"[CONT](GC):If you have a vanguard with \"RaiZ:BlaZ\" in its card name, this unit gets [Shield]+5000.","name":"RaiZ:BlaZ","shield":5000},rows:[["official-dz-lbt02-022en",1,"DZ-LBT02/022EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-LBT02/022EN&expansion=247&view=text"]]},
      {...{"family":"power","printed":"[CONT](RC):During your turn, if you have a grade 3 or greater vanguard with \"Avantgarda\" in its card name, this unit gets [Power]+5000.","grade":3,"name":"Avantgarda","power":5000},rows:[["official-dz-bt12-031en",1,"DZ-BT12/031EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT12/031EN&expansion=248&view=text"]]},
      {...{"family":"dual","printed":"[CONT](RC)/(GC):If you have a grade 3 or greater vanguard with \"Leuhan\" in its card name, this unit gets [Power]+5000/[Shield]+5000. (Active on opponent's turn too)","grade":3,"name":"Leuhan","power":5000,"shield":5000},rows:[["official-dz-bt12-035en",0,"DZ-BT12/035EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT12/035EN&expansion=248&view=text"]]},
      {...{"family":"guard","printed":"[CONT](GC):If you have a vanguard with \"Deeplands\" in its card name, this unit gets [Shield]+5000.","name":"Deeplands","shield":5000},rows:[["official-dz-bt12-039en",1,"DZ-BT12/039EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT12/039EN&expansion=248&view=text"]]},
      {...{"family":"guard","printed":"[CONT](GC):If you have a vanguard with \"Nebula Knight\" in its card name, this unit gets [Shield]+5000.","name":"Nebula Knight","shield":5000},rows:[["official-dz-bt12-058en",1,"DZ-BT12/058EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT12/058EN&expansion=248&view=text"]]},
      {...{"family":"power","printed":"[CONT](RC):During your turn, if you have a grade 3 or greater vanguard with \"Brawler\" in its card name, this unit gets [Power]+2000.","grade":3,"name":"Brawler","power":2000},rows:[["official-dz-bt12-069en",1,"DZ-BT12/069EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT12/069EN&expansion=248&view=text"]]},
      {...{"family":"dual","printed":"[CONT](RC)/(GC):If you have a grade 3 or greater vanguard with \"Leuhan\" in its card name, this unit gets [Power]+5000/[Shield]+5000.","grade":3,"name":"Leuhan","power":5000,"shield":5000},rows:[["official-dz-bt12-fr29en",0,"DZ-BT12/FR29EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT12/FR29EN&expansion=248&view=text"]]},
      {...{"family":"power","printed":"[CONT](RC):During your turn, if you have a grade 3 or greater vanguard with \"Masamune\" in its card name, this unit gets [Power]+5000.","grade":3,"name":"Masamune","power":5000},rows:[["official-dz-tb02-150en",1,"DZ-TB02/150EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-TB02/150EN&expansion=249&view=text"]]},
      {...{"family":"dual","printed":"[CONT](RC)/(GC):If you have a grade 3 or greater vanguard with \"Triumph Dragon\" in its card name, this unit gets [Power]+5000/[Shield]+5000. (Active on opponent's turn too)","grade":3,"name":"Triumph Dragon","power":5000,"shield":5000},rows:[["official-dz-bt13-108en",0,"DZ-BT13/108EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT13/108EN&expansion=252&view=text"]]},
      {...{"family":"dual","printed":"[CONT](RC)/(GC):If you have a grade 3 or greater vanguard with \"Oselargest\" in its card name, this unit gets [Power]+5000/[Shield]+5000. (Active on opponent's turn too)","grade":3,"name":"Oselargest","power":5000,"shield":5000},rows:[["official-dz-bt13-115en",0,"DZ-BT13/115EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT13/115EN&expansion=252&view=text"]]},
      {...{"family":"dual","printed":"[CONT](RC)/(GC):If you have a grade 3 or greater vanguard with \"Asturm\" in its card name, this unit gets [Power]+5000/[Shield]+5000. (Active on opponent's turn too)","grade":3,"name":"Asturm","power":5000,"shield":5000},rows:[["official-dz-bt13-124en",0,"DZ-BT13/124EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT13/124EN&expansion=252&view=text"]]},
      {...{"family":"dual","printed":"[CONT](RC)/(GC):If you have a grade 3 or greater vanguard with \"Sarevsael\" in its card name, this unit gets [Power]+5000/[Shield]+5000. (Active on opponent's turn too)","grade":3,"name":"Sarevsael","power":5000,"shield":5000},rows:[["official-dz-bt13-133en",0,"DZ-BT13/133EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT13/133EN&expansion=252&view=text"]]},
      {...{"family":"dual","printed":"[CONT](RC)/(GC):If you have a grade 3 or greater vanguard with \"Cristianos\" in its card name, this unit gets [Power]+5000/[Shield]+5000. (Active on opponent's turn too)","grade":3,"name":"Cristianos","power":5000,"shield":5000},rows:[["official-dz-bt13-138en",0,"DZ-BT13/138EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT13/138EN&expansion=252&view=text"]]},
      {...{"family":"dual","printed":"[CONT](RC)/(GC):If you have a grade 3 or greater vanguard with \"Marlean\" in its card name, this unit gets [Power]+5000/[Shield]+5000. (Active on opponent's turn too)","grade":3,"name":"Marlean","power":5000,"shield":5000},rows:[["official-dz-bt13-147en",0,"DZ-BT13/147EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT13/147EN&expansion=252&view=text"]]},
      {...{"family":"power","printed":"[CONT](RC):During your turn, if you have a grade 3 or greater vanguard with \"Magnolia\" in its card name, this unit gets [Power]+2000.","grade":3,"name":"Magnolia","power":2000},rows:[["official-dz-bt13-149en",1,"DZ-BT13/149EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT13/149EN&expansion=252&view=text"]]},
      {...{"family":"power","printed":"[CONT](RC):During your turn, if you have a grade 3 or greater vanguard with \"Bel-Fiore\" in its card name, this unit gets [Power]+5000.","grade":3,"name":"Bel-Fiore","power":5000},rows:[["official-dz-bt14-015en",1,"DZ-BT14/015EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT14/015EN&expansion=255&view=text"]]},
      {...{"family":"guard","printed":"[CONT](GC):If you have a vanguard with \"Direful Doll\" in its card name, this unit gets [Shield]+5000.","name":"Direful Doll","shield":5000},rows:[["official-dz-bt14-027en",0,"DZ-BT14/027EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT14/027EN&expansion=255&view=text"]]},
      {...{"family":"power","printed":"[CONT](RC):During your turn, if you have a grade 3 or greater vanguard with \"Alphard\" in its card name, this unit gets [Power]+5000.","grade":3,"name":"Alphard","power":5000},rows:[["official-dz-bt14-047en",0,"DZ-BT14/047EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT14/047EN&expansion=255&view=text"]]},
      {...{"family":"guard","printed":"[CONT](GC):If you have a vanguard with \"Youth\" in its card name, this unit gets [Shield]+5000.","name":"Youth","shield":5000},rows:[["official-dz-bt14-049en",1,"DZ-BT14/049EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT14/049EN&expansion=255&view=text"]]},
      {...{"family":"guard","printed":"[CONT](GC):If you have a vanguard with \"Zerith\" in its card name, this unit gets [Shield]+5000.","name":"Zerith","shield":5000},rows:[["official-dz-bt14-064en",1,"DZ-BT14/064EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT14/064EN&expansion=255&view=text"]]},
      {...{"family":"dual","printed":"[CONT](RC)/(GC):If you have a grade 3 or greater vanguard with \"Youthberk\" in its card name, this unit gets [Power]+5000/[Shield]+5000. (Active on opponent's turn too)","grade":3,"name":"Youthberk","power":5000,"shield":5000},rows:[["official-dz-bt14-073en",1,"DZ-BT14/073EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT14/073EN&expansion=255&view=text"]]},
      {...{"family":"power","printed":"[CONT](RC):During your turn, if you have a grade 3 or greater vanguard with \"Gabwelius\" in its card name, this unit gets [Power]+5000.","grade":3,"name":"Gabwelius","power":5000},rows:[["official-dz-bt14-082en",1,"DZ-BT14/082EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT14/082EN&expansion=255&view=text"]]},
      {...{"family":"power","printed":"[CONT](RC):During your turn, if you have a grade 3 or greater vanguard with \"Gabwelius\" in its card name, this unit gets [Power]+2000.","grade":3,"name":"Gabwelius","power":2000},rows:[["official-dz-bt14-088en",1,"DZ-BT14/088EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT14/088EN&expansion=255&view=text"]]},
      {...{"family":"dual","printed":"[CONT](RC)/(GC):If you have a grade 3 or greater vanguard with \"Aelquilibra\" in its card name, this unit gets [Power]+5000/[Shield]+5000. (Active on opponent's turn too)","grade":3,"name":"Aelquilibra","power":5000,"shield":5000},rows:[["official-dz-bt14-096en",0,"DZ-BT14/096EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT14/096EN&expansion=255&view=text"]]},
      {...{"family":"guard","printed":"[CONT](GC):If you have a vanguard with \"Bel-Fiore\" in its card name, this unit gets [Shield]+5000.","name":"Bel-Fiore","shield":5000},rows:[["official-dz-bt14-102en",1,"DZ-BT14/102EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT14/102EN&expansion=255&view=text"],["official-dz-bt14-103en",1,"DZ-BT14/103EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT14/103EN&expansion=255&view=text"]]},
      {...{"family":"dual","printed":"[CONT](RC)/(GC):If you have a grade 3 or greater vanguard with \"Zerith\" in its card name, this unit gets [Power]+5000/[Shield]+5000. (Active on opponent's turn too)","grade":3,"name":"Zerith","power":5000,"shield":5000},rows:[["official-dz-bt14-111en",0,"DZ-BT14/111EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT14/111EN&expansion=255&view=text"]]},
      {...{"family":"guard","printed":"[CONT](GC):If you have a vanguard with \"Vyrgilla\" in its card name, this unit gets [Shield]+5000.","name":"Vyrgilla","shield":5000},rows:[["official-dz-ss15-re02en",1,"DZ-SS15/Re02EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-SS15/Re02EN&expansion=256&view=text"]]},
      {...{"family":"guard","printed":"[CONT](GC):If you have a vanguard with \"Brawler\" in its card name, this unit gets [Shield]+5000.","name":"Brawler","shield":5000},rows:[["official-dz-bt15-022en",3,"DZ-BT15/022EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT15/022EN&expansion=257&view=text"],["official-dz-bt15-fr03en",3,"DZ-BT15/FR03EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT15/FR03EN&expansion=257&view=text"]]},
      {...{"family":"dual","printed":"[CONT](RC)/(GC):If you have a grade 3 or greater vanguard with \"Star-vader\" in its card name, this unit gets [Power]+5000/[Shield]+5000. (Active on opponent's turn too)","grade":3,"name":"Star-vader","power":5000,"shield":5000},rows:[["official-dz-bt15-052en",1,"DZ-BT15/052EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT15/052EN&expansion=257&view=text"]]},
      {...{"family":"dual","printed":"[CONT](RC)/(GC):If you have a grade 3 or greater vanguard with \"Maelstrom\" in its card name, this unit gets [Power]+5000/[Shield]+5000.","grade":3,"name":"Maelstrom","power":5000,"shield":5000},rows:[["official-dz-bt15-ffr18en",1,"DZ-BT15/FFR18EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT15/FFR18EN&expansion=257&view=text"]]},
      {...{"family":"dual","printed":"[CONT](RC)/(GC):If you have a grade 3 or greater vanguard with \"Wirbel\" in its card name, this unit gets [Power]+5000/[Shield]+5000.","grade":3,"name":"Wirbel","power":5000,"shield":5000},rows:[["official-dz-bt15-fr01en",1,"DZ-BT15/FR01EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT15/FR01EN&expansion=257&view=text"]]},
      {...{"family":"dual","printed":"[CONT](RC)/(GC):If you have a grade 3 or greater vanguard with \"Star-vader\" in its card name, this unit gets [Power]+5000/[Shield]+5000.","grade":3,"name":"Star-vader","power":5000,"shield":5000},rows:[["official-dz-bt15-fr24en",1,"DZ-BT15/FR24EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT15/FR24EN&expansion=257&view=text"]]},
      {...{"family":"power","printed":"[CONT](RC):During your turn, if you have a grade 3 or greater vanguard with \"Lisciafael\" in its card name, this unit gets [Power]+5000.","grade":3,"name":"Lisciafael","power":5000},rows:[["official-dz-bt16-003en",1,"DZ-BT16/003EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT16/003EN&expansion=259&view=text"]]},
      {...{"family":"guard","printed":"[CONT](GC):If you have a vanguard with \"Enlightening\" in its card name, this unit gets [Shield]+5000.","name":"Enlightening","shield":5000},rows:[["official-dz-bt16-012en",1,"DZ-BT16/012EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT16/012EN&expansion=259&view=text"],["official-dz-bt16-104en",1,"DZ-BT16/104EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT16/104EN&expansion=259&view=text"]]},
      {...{"family":"dual","printed":"[CONT](RC)/(GC):If you have a grade 3 or greater vanguard with \"Lisciafael\" in its card name, this unit gets [Power]+5000/[Shield]+5000. (Active on opponent's turn too)","grade":3,"name":"Lisciafael","power":5000,"shield":5000},rows:[["official-dz-bt16-021en",0,"DZ-BT16/021EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT16/021EN&expansion=259&view=text"],["official-dz-bt16-047en",0,"DZ-BT16/047EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT16/047EN&expansion=259&view=text"],["official-dz-bt16-049en",0,"DZ-BT16/049EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT16/049EN&expansion=259&view=text"]]},
      {...{"family":"dual","printed":"[CONT](RC)/(GC):If you have a grade 3 or greater vanguard with \"Artisaria\" in its card name, this unit gets [Power]+5000/[Shield]+5000. (Active on opponent's turn too)","grade":3,"name":"Artisaria","power":5000,"shield":5000},rows:[["official-dz-bt16-053en",1,"DZ-BT16/053EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT16/053EN&expansion=259&view=text"]]},
      {...{"family":"guard","printed":"[CONT](GC):If you have a vanguard with \"X-CeeDaNCe\" in its card name, this unit gets [Shield]+5000.","name":"X-CeeDaNCe","shield":5000},rows:[["official-dz-bt16-069en",0,"DZ-BT16/069EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT16/069EN&expansion=259&view=text"]]},
      {...{"family":"dual","printed":"[CONT](RC)/(GC):If you have a grade 3 or greater vanguard with \"Tokkoumaru\" in its card name, this unit gets [Power]+5000/[Shield]+5000. (Active on opponent's turn too)","grade":3,"name":"Tokkoumaru","power":5000,"shield":5000},rows:[["official-dz-bt16-090en",1,"DZ-BT16/090EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT16/090EN&expansion=259&view=text"]]},
      {...{"family":"dual","printed":"[CONT](RC)/(GC):If you have a grade 3 or greater vanguard with \"Lisciafael\" in its card name, this unit gets [Power]+5000/[Shield]+5000.","grade":3,"name":"Lisciafael","power":5000,"shield":5000},rows:[["official-dz-bt16-fr01en",0,"DZ-BT16/FR01EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT16/FR01EN&expansion=259&view=text"],["official-dz-bt16-fr05en",0,"DZ-BT16/FR05EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT16/FR05EN&expansion=259&view=text"],["official-dz-bt16-fr07en",0,"DZ-BT16/FR07EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT16/FR07EN&expansion=259&view=text"]]},
      {...{"family":"dual","printed":"[CONT](RC)/(GC):If you have a grade 3 or greater vanguard with \"Artisaria\" in its card name, this unit gets [Power]+5000/[Shield]+5000.","grade":3,"name":"Artisaria","power":5000,"shield":5000},rows:[["official-dz-bt16-fr16en",1,"DZ-BT16/FR16EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT16/FR16EN&expansion=259&view=text"]]},
      {...{"family":"guard","printed":"[CONT](GC):If you have a vanguard with \"Blitz\" in its card name, this unit gets [Shield]+5000.","name":"Blitz","shield":5000},rows:[["official-dz-ss08-re19en",1,"DZ-SS08/Re19EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-SS08/Re19EN&expansion=240&view=text"]]},
      {...{"family":"guard","printed":"[CONT](GC):If you have a vanguard with \"Rorowa\" in its card name, this unit gets [Shield]+5000.","name":"Rorowa","shield":5000},rows:[["official-dz-ss08-re32en",1,"DZ-SS08/Re32EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-SS08/Re32EN&expansion=240&view=text"]]},
      {...{"family":"power","printed":"[CONT](RC):During your turn, if you have a grade 3 or greater vanguard with \"Sorceress\" in its card name, this unit gets [Power]+5000.","grade":3,"name":"Sorceress","power":5000},rows:[["official-dz-bt08-034en",0,"DZ-BT08/034EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT08/034EN&expansion=237&view=text"]]},
      {...{"family":"power","printed":"[CONT](RC):During your turn, if you have a grade 3 or greater vanguard with \"Magnolia\" in its card name, this unit gets [Power]+5000.","grade":3,"name":"Magnolia","power":5000},rows:[["official-dz-bt08-102en",1,"DZ-BT08/102EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT08/102EN&expansion=237&view=text"]]},
      {...{"family":"dual","printed":"[CONT](RC)/(GC):If you have a grade 3 or greater vanguard with \"Varga\" in its card name, this unit gets [Power]+10000/[Shield]+10000.","grade":3,"name":"Varga","power":10000,"shield":10000},rows:[["official-dz-bt08-fr01en",0,"DZ-BT08/FR01EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-BT08/FR01EN&expansion=237&view=text"]]},
      {...{"family":"dual","printed":"[CONT](RC)/(GC):If you have a grade 3 or greater vanguard with \"Liael\" in its card name, this unit gets [Power]+5000/[Shield]+5000. (Active on opponent's turn too)","grade":3,"name":"Liael","power":5000,"shield":5000},rows:[["official-dz-ss12-009en",0,"DZ-SS12/009EN","https://en.cf-vanguard.com/cardlist/?cardno=DZ-SS12/009EN&expansion=251&view=text"]]},
      {...{"family":"power","printed":"[CONT](RC):During your turn, if you have a grade 3 or greater vanguard with \"Varga\" in its card name, this unit gets [Power]+5000.","grade":3,"name":"Varga","power":5000},rows:[["official-d-pr-1072en",1,"D-PR/1072EN","https://en.cf-vanguard.com/cardlist/?cardno=D-PR/1072EN&expansion=0&view=text"]]},
    ];
    for (const {family,printed,grade,name,power,shield,rows} of namedVanguardImportFamilies) {
      registerAbilityDefinitions(rows.map(([cardId,index,officialCardNumber,officialReference])=>{
        const id=`${cardId}:${index}`, nameCondition={op:"controller-vanguard-card-name-contains",name};
        const base={id,cardId,kind:"CONT",printedText:printed,choicesReviewed:true,costsReviewed:true,conditionsReviewed:true,
          source:{dataset:"Bushiroad official card list",officialCardNumber,officialReference,cardTextVerification:"official-catalog-import-reviewed"}};
        if(family==="guard")return {...base,requiredLocation:["guardian"],
          source:{...base.source,patternId:"cont-gc-named-vanguard-shield-v1",review:"Exact imported GC shield; controller Vanguard name must contain the printed phrase."},
          effects:[{op:"continuous-shield",target:"source",amount:shield,duration:"continuous",condition:nameCondition}]};
        const gradeCondition={op:"controller-vanguard-grade-at-least",grade};
        if(family==="power")return {...base,requiredLocation:["rear-guard"],
          source:{...base.source,patternId:"cont-rc-own-turn-named-grade-vanguard-power-v1",review:"Exact imported RC own-turn power; both printed grade and Vanguard name must match."},
          effects:[{op:"continuous-power",target:"source",amount:power,duration:"continuous",condition:{op:"all",conditions:[{op:"controller-turn"},gradeCondition,nameCondition]}}]};
        const condition={op:"all",conditions:[gradeCondition,nameCondition]};
        return {...base,requiredLocation:["rear-guard","guardian"],
          source:{...base.source,patternId:"cont-rc-gc-named-grade-vanguard-power-shield-v1",review:"Exact imported continuous dual-circle power and shield; printed Vanguard grade and name, each effect in its printed circle."},
          effects:[{op:"continuous-power",target:"source",amount:power,duration:"continuous",location:"rear-guard",condition},
            {op:"continuous-shield",target:"source",amount:shield,duration:"continuous",location:"guardian",condition}]};
      }));
    }
  }
  return Object.freeze({ createCardInstance, recordFightRide, recordOpponentTriggerCheck, clearOpponentTriggerFacts, locateCardInstance, countGenerationBreakUnits, parseCardAbilities, parseCardAbilitiesCached, getCardNames, getControllerMemoryCards, getCardClans, cardHasName, cardsShareName, cardHasAbilityKeyword, cardHasLimitBreakFourAbility, parseAbilityCosts, parseAbilityConditions, evaluateAbilityConditions, evaluateEffectCondition, canPayAbilityCosts, evaluateAutoCostPayment, registerAbilityDefinitions, getReviewedAbilityDefinitionsForCard, registerCardAbilityKeywordIndex, getCardAbilityKeywords, compileVanguardTopFiveKeywordSearchDefinition, compileAutoVanguardPlacementTopSevenTwoNameSearchDefinition, compileAutoVanguardPlacementTopSevenNameFragmentSearchDefinition, compileActRcSoulBlastThreeDrawDefinition, compileAutoRcPlacementChooseFriendlyPowerDefinition, compileRearGuardVanguardAttackSacrificeDrawPowerDefinition, compileContinuousNamedVanguardKeywordGrantDefinition, compileConditionalClanOnlyIdentityDefinition, compileBreakRideAbilityDefinition, createBreakRideGrantedAbility, createTemporaryGrantedAbility, getBreakRideSpec: cardId => { const spec=getBreakRideSpec(cardId); return spec ? JSON.parse(JSON.stringify(spec)) : null; }, compilePacificaSoulCycleDefinition, compileActDamageZoneAngelFeatherVanguardPowerDefinition, compileCrestFrontRowFaceUpGZonePowerDefinition, compileCrestNamedOriginalPowerDefinition, resolveCrestAbilityCardId, compileOwnAttackStepPowerCriticalDefinition, compileOrderZoneAttackedBindInsteadDefinition, EFFECT_HANDLERS, validateEffectProgram, resolveEffectProgram, evaluateContinuousEffects, evaluateContinuousAbilityKeywords, evaluateContinuousRestrictions, evaluateContinuousAbilitySuppression, hasUsedDivineSkillThisFight, evaluateContinuousShieldEffects, evaluateStrideCostGrade, evaluateContinuousGrade, expireTurnModifiers, compileAutoTrigger, isManuallyActivatable, autoAbilityReadiness, canActivateManualAbility, abilityUsageKey, validateAbilityChoices, canDeclineAbility, matchesTargetFilter, eventMatchesAbilityTrigger, GAME_EVENT_TYPES, createGameEvent, createRideGameEvent, claimGameEvent, claimAbilityTrigger, validateRemoteRequest, validateRemoteActionRequest, canResolveAbilitySource, abilitySourceZoneAtResolution, payAbilityCosts, validateAbilityDecision, promotePendingAbilityForPlayer, simultaneousAbilityGroup, projectPendingAbilitiesForSide, claimRemoteRequest, eventSubjectMatches, recordAttackCount, getAttackCount, getPlayerAttackCount, getTotalAttackCountThisTurn, retireHollowedUnitsAtTurnEnd, retireChargingUnitsAtBattleEnd, hasLegalAbilityTargets, hasAbilityKeyword, hasActiveVanguardLimitBreakEnabler, canRideCard, canCallCard, createHarmonyAssociation, isCardInHarmony, expireHarmonyAssociations, removeHarmonyAssociationsForInstance, prunePendingAbilitiesWithConsumedUsage, compileDragontreeGcRetireToSoulShieldDefinition, createDragontreeGcGrantedRetireToSoulAbility, compileGuardianCircleOpponentGradeShieldDefinition, compileAutoRcPlacementNamedDropCallDefinition, compileAutoVanguardStridePowerDefinition, compileRodeUponNamedVanguardDrawCrestDefinition, compileRideSourceTopSevenTwoNameSearchDefinition, compileEndPhaseRcNamedSearchDefinition });});
