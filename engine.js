(function (root) {
  'use strict';
  const DATA = root.HERO_DATA;
  const heroMap = new Map(DATA.heroes.map(h => [h.id, h]));
  const aliases = {...DATA.meta.statAliases, 'Super Energy': 'Super Energy Chance'};
  const mult = new Set(['Divine Crit Damage', 'Divine Gold Amount', 'Divine Energy Amount', 'Divine Exp Amount',
    'Damage', 'Attack Speed', 'Crit Damage', 'Super Crit Damage', 'Ultra Crit Damage',
    'Kill Gold', 'Boss Gold', 'Super Gold Amount', 'Ultra Gold Amount', 'Super Energy Amount', 'Ultra Energy Amount', 'Power Mage Energy',
    'Super Exp Amount', 'Ultra Exp Amount', 'Boss Damage', 'Boss Exp', 'Ultra Boss Damage', 'Goblin Gold', 'Range', 'Milestone Bonus', 'Synergy Bonus',
    'Tier 5 + 6 Synergy', 'Tier 7 Synergy', 'Mastery Skill Power', 'Skill Power (tile)',
    'Damage Taken', 'Triple Shot Damage', 'Rank Exp Multiplier', 'Exp Reward Multiplier', 'Own Kill Exp Multiplier', 'Energy Income Multiplier', 'Skill Duration Multiplier']);
  const chances = {
    damage: ['Crit Chance', 'Super Crit Chance', 'Ultra Crit Chance', 'Divine Crit Chance'],
    gold: ['Super Gold Chance', 'Ultra Gold Chance', 'Divine Gold Chance'],
    energy: ['Super Energy Chance', 'Ultra Energy Chance', 'Divine Energy Chance'],
    experience: ['Super Exp Chance', 'Ultra Exp Chance', 'Divine Exp Chance']
  };
  // Base Crit Chance from the Windows hero prefabs (Steam build 26180061).
  const innateCritChance = {
    militia: 1, viking: 3, ninja: 8, assassin: 5, peacekeeper: 5, samurai: 5, paladin: 3, gladiator: 1, berserker: 5, chieftain: 5, champion: 3, warlord: 3, praetorian: 5, titan: 5,
    apprentice: 1, druid: 1, sorcerer: 1, witch: 5, wizard: 1, elementalist: 1, battlemage: 5, spelldancer: 1, skymage: 1, warlock: 3, templar: 1, necromancer: 1, sovereign: 1, dicemaster: 5,
    scout: 3, hunter: 3, forester: 3, archer: 1, ranger: 5, arbalest: 1, sniper: 3, rogue: 3, ballista: 3, crusader: 1, captain: 1, warden: 5, deadeye: 5, veteran: 3
  };
  const damageFactors = ['Damage','Attack Speed','Crit Damage','Super Crit Damage','Ultra Crit Damage','Divine Crit Damage','Damage Taken','Triple Shot Damage'];
  const speedStat=damageFactors.indexOf('Attack Speed'),volleyStat=damageFactors.indexOf('Triple Shot Damage');
  const splashStat=damageFactors.length,damageChanceStart=splashStat+1;
  const tagFocuses = Object.freeze({
    archerExperienceTag: {heroId:'archer', name:'Archer Experience Tag', baseSetting:'archerTagBasePower'},
    hunterGoldTag: {heroId:'hunter', name:'Hunter Gold Tag', baseSetting:'hunterTagBasePower'}
  });
  const focusStats = {
    damage: [...damageFactors,'Splash Damage',...chances.damage],
    gold: ['Kill Gold','Super Gold Amount','Ultra Gold Amount','Boss Gold',...chances.gold,'Divine Gold Amount'],
    experience: ['Rank Exp','Super Exp Amount','Ultra Exp Amount',...chances.experience,'Divine Exp Amount'],
    energy: ['Energy Income','Super Energy Amount','Ultra Energy Amount',...chances.energy,'Divine Energy Amount'],
    powerMageEnergy: ['Energy Income','Super Energy Amount','Ultra Energy Amount','Power Mage Energy',...chances.energy,'Divine Energy Amount'],
    archerExperienceTag: ['Skill Power'],
    hunterGoldTag: ['Skill Power']
  };
  // Active-window captures already include the account context. The nine-GM
  // measurements also establish a no-Snow baseline for their personal masteries.
  const damageSkillDefinitions = [
    {id:'praetorian',name:'Ion Blades',duration:20,cooldown:28,fields:[
      ['SuperCritChance','Super Crit Chance',1436,'active',466],['SuperCritDamage','Super Crit Damage',7180,'active',2330],
      ['UltraCritChance','Ultra Crit Chance',124,'mastery',93],['UltraCritDamage','Ultra Crit Damage',6179,'mastery',4646]]},
    {id:'deadeye',name:'Divine Aim',duration:25,cooldown:28,fields:[
      ['Damage','Damage',24210,'active',6990],['AttackSpeed','Attack Speed',16115,'active',4635],['UltraCritChance','Ultra Crit Chance',484.2,'active',139.8],
      ['SuperCritDamage','Super Crit Damage',2060,'mastery',1549],['AdditionalTargets','Additional targets',41,'mastery',31],
      ['Duration','Active duration (s)',25,'timing',20]]},
    {id:'dicemaster',name:'Feeling Lucky',duration:20,cooldown:32,fields:[
      ['CritMin','Crit Chance minimum',5,'active'],['CritMax','Crit Chance maximum',2867,'active',927],
      ['SuperCritMin','Super Crit Chance minimum',3,'active'],['SuperCritMax','Super Crit Chance maximum',1436,'active',466],
      ['UltraCritMin','Ultra Crit Chance minimum',1,'active'],['UltraCritMax','Ultra Crit Chance maximum',718,'active',233],
      ['MaxRollChance','Maximum-roll chance',41.2,'mastery',31]]},
    // At mastery 10 and estimated M=3.097, the game uses +300M% per (1 - 0.225M) m.
    // Keep the unrounded slope behind the nine-GM tooltip's +929% per 0.30 m.
    {id:'warden',name:'Gatling Gun',duration:25,cooldown:24,fields:[
      ['AttackSpeed','Attack Speed',16140,'active',4660],['Damage','Damage',8070,'active',2330],['Range','Range (%)',3233,'active',937],
      ['ReferenceBonus','Damage at reference distance (%)',180249,'mastery',929.1],['ReferenceDistance','Reference distance (m)',10.7,'mastery',0.303175],
      ['Duration','Active duration (s)',25,'timing',20]]},
    {id:'warlord',name:'Avatar',duration:74,cooldown:24,fields:[
      ['Damage','Damage',4660,'active'],['AttackSpeed','Attack Speed',2330,'active'],['SplashDamage','Splash Damage',466,'active'],
      ['SuperCritChance','Super Crit Chance',155,'mastery'],['SuperCritDamage','Super Crit Damage',3097,'mastery']]},
    {id:'champion',name:'Lightning Storm',duration:0,cooldown:24,fields:[
      ['Strikes','Strikes per cast',236,'active'],['StrikeDamage','Damage per strike',4660,'active'],
      ['RepeatDamage','Damage per prior strike',774,'mastery']]},
    {id:'militia',name:'Spin Attack',duration:0,cooldown:24,fields:[
      ['SpinDamage','Spin damage',13980,'active'],['WoundDamage','Wound damage per tick (% of spin)',6194,'mastery']]},
    {id:'gladiator',name:'Killjoy',duration:20,cooldown:24,fields:[
      ['DamagePerKill','Damage per personal kill',1864,'active'],['SuperCritDamagePerKill','Super Crit Damage per personal kill',1084,'mastery']]},
    {id:'assassin',name:'Execute',duration:20,cooldown:32,fields:[
      ['Threshold','Execution HP threshold',60,'active'],['ExtraThreshold','Additional execution threshold (pp)',10,'mastery'],
      ['DamagePerExecution','Damage per execution',1549,'mastery'],['AttackSpeedPerExecution','Attack Speed per execution',50,'mastery']]}
  ].map(def=>{
    const prefix='damage'+def.id[0].toUpperCase()+def.id.slice(1);
    const fields=def.fields.map(([suffix,label,value,stage,nineGmValue=value])=>({key:prefix+suffix,label,value,nineGmValue,stage,type:label.replace(/ (minimum|maximum)$/,'')}));
    return {...def,name:heroMap.get(def.id)?.name||def.id[0].toUpperCase()+def.id.slice(1),skillName:def.name,
      fields,durationKey:fields.find(field=>field.stage==='timing')?.key};
  });
  const damageDefinitionMap=new Map(damageSkillDefinitions.map(def=>[def.id,def]));
  // Mastery level 10. Projection from the common power preserves the precision
  // hidden by the nine integer-rounded tooltips. Historical and edited profiles
  // have no verified map baseline and use their entered values directly.
  const nineGmMasteryPower=3.097;
  const nineGmMasteryPerPower={
    damageChampionRepeatDamage:250, damageMilitiaWoundDamage:2000,
    damageGladiatorSuperCritDamagePerKill:350, damageAssassinDamagePerExecution:500,
    damageWarlordSuperCritChance:50, damageWarlordSuperCritDamage:1000,
    damageDeadeyeSuperCritDamage:500, damageDeadeyeAdditionalTargets:10,
    damageDicemasterMaxRollChance:10, damagePraetorianUltraCritChance:30,
    damagePraetorianUltraCritDamage:1500, damageWardenReferenceBonus:300
  };
  const damageSupportDefinitions = [
    {id:'apprentice',fields:[['DamageTakenPerSecond','Damage Taken per second',41.2,'mastery']]},
    {id:'druid',fields:[['Damage','Damage',7180,'active'],['DamagePerSecond','Damage per second',82.4,'mastery']]},
    {id:'witch',fields:[['DamageTaken','Damage Taken',7180,'active'],['DamageTakenPerSecond','Damage Taken per second',82.4,'mastery']]},
    {id:'wizard',fields:[['AttackSpeed','Attack Speed',7180,'active'],['TripleShotChance','Triple-shot chance',206,'mastery']]},
    {id:'battlemage',fields:[['CritChance','Crit Chance',1619,'active'],['UltraCritChancePerStack','Ultra Crit Chance per stack',8.2,'mastery']]},
    {id:'spelldancer',fields:[['CritDamage','Crit Damage',8070,'active'],['CritDamagePerStack','Crit Damage per stack',123.6,'mastery']]},
    {id:'skymage',fields:[['DamageTakenPerTeleport','Damage Taken per teleport',1236,'mastery']]},
    {id:'templar',fields:[['SplashDamage','Splash Damage',1436,'active'],['SplashDamagePerSecond','Splash Damage per second',41.2,'mastery']]},
    {id:'necromancer',fields:[
      ['DamageMin','Damage minimum',25,'active'],['DamageMax','Damage maximum',8070,'active'],
      ['AttackSpeedMin','Attack Speed minimum',25,'active'],['AttackSpeedMax','Attack Speed maximum',8070,'active'],
      ['CritDamageMin','Crit Damage minimum',5,'mastery'],['CritDamageMax','Crit Damage maximum',1030,'mastery'],
      ['SuperCritDamageMin','Super Crit Damage minimum',3,'mastery'],['SuperCritDamageMax','Super Crit Damage maximum',618,'mastery'],
      ['UltraCritDamageMin','Ultra Crit Damage minimum',1,'mastery'],['UltraCritDamageMax','Ultra Crit Damage maximum',206,'mastery']]},
    {id:'titan',fields:[['SuperCritChance','Super Crit Chance',290.2,'active'],['SuperCritDamage','Super Crit Damage',1451,'active'],
      ['UltraCritChance','Ultra Crit Chance',82,'mastery'],['UltraCritDamage','Ultra Crit Damage',2060,'mastery']]}
  ].map(def=>({...def,name:heroMap.get(def.id)?.name||def.id[0].toUpperCase()+def.id.slice(1),
    skillName:{apprentice:'Slow',druid:'Damage Boost',witch:'Curse',wizard:'Speed Boost',battlemage:'Critical Boost',spelldancer:'Power Boost',skymage:'Teleport',templar:'Splash Boost',necromancer:'Chaos',titan:'Super Aura'}[def.id],
    fields:def.fields.map(([suffix,label,value,stage])=>({key:'damageSupport'+def.id[0].toUpperCase()+def.id.slice(1)+suffix,label,value,stage,type:label}))}));
  const damageSupportDefinitionMap=new Map(damageSupportDefinitions.map(def=>[def.id,def]));
  const defaults = {maxTier: 9, synergyScale: 1, milestoneScale: 1.875, defaultMilestoneLevel: 0, overflowRate: 5, baseOverflow: 0, baseEnergy: 10000,
    requirementReduction: 0, damageHero: null, goldHero: null, experienceHero: null, experienceVeteranStacks: 100, experienceBaseRankXp: 100, milestoneRunLevel: 10000, experienceSupportLevel: 10000, experienceReference: null, chanceReferences: null, requiredHeroes: [], ultraExpMode: 'exclude', grandMaster: true, grandMasterStacking: 'multiply', synergyGrandMasterStacking: 'multiply',
    experienceOptimizeSupportStyles:false, experienceTile:20, experienceMilestoneTilePercent:20, experienceSynergyTilePercent:10,
    experienceUseRunLevel:false, experienceScaleMastery:false, experienceTrainee:false,
    experienceInstantSpellChance:20, experienceTraineeDuration:45, experienceTraineeCooldown:47, experienceTraineeOverlap:false,
    experienceSkills:true, experienceSkillPowerMode:null, experienceSkillPowerProfile:null, experienceSkillPowerSpell:false, accountExperience:null,
    heroAscensionCounts:{}, experienceArcherBonus:13240, experienceArcherMasteryPerWave:0.65, experienceWave:85000, experienceArcherCoverage:100,
    experienceBallistaBonus:3865, experienceBallistaMasteryPerStack:6.5, experienceBallistaStacks:100,
    experienceVeteranSuperChance:149.2, experienceVeteranShareChance:365.5, experienceVeteranSuperAmountPerStack:16.26,
    accountSynergyBoosts: true, tournamentMilestoneBonus: 15, prestigeSynergyBonus: 10, accountEnergy: null, tier12Scale: 6.25, tier34Scale: 2.5,
    archerTagBasePower:0, hunterTagBasePower:0,
    heroSynergyDefault: 0, heroSynergyCrusader: 0, heroSynergyWarden: 0, heroAscensions: {},
    synergyGlobalBonus1: 5, synergyGlobalBonus2: 5, synergyGlobalBonus3: 5,
    mapId:'snowFort', mapT56:115, mapT7:77, mapMastery:33, mapAttackSpeed:-20, accountMapTiles:null, damageCritRanks:null, damageCritAmounts:null,
    astralKillGold:764, astralSuperChance:76, astralSuperAmount:382, astralUltraChance:38, astralUltraAmount:191, astralRankExp:-75, astralTiles:null,
    goldSkills:true, goldKillGoldTile:2475, goldRogueBonus:8070, goldHunterBonus:28720,
    goldSovereignChance:325.8, goldSovereignAmount:1629, goldCrusaderBonus:6420, goldCrusaderMastery:20.6, goldCrusaderAttacks:1,
    goldMimicFarming:false, goldMimicGoldBonus:340, goldWaveBossGoldBonus:0, goldGameProfile:null,
    damageSkills:true, damageTile:2475, damageSkillTileBoost:20, damageMasteryTileBoost:20, damageWardenDistance:10.7,damageKillStacks:1,damageRollPercent:50,damageAttackerKills:20,damageAssassinExecutions:0,
    damageSupportSkills:true, damageSupportMode:'all', damageSupportSeconds:20, damageSupportStacks:0, damageSupportTeleports:3, damageNecromancerRoll:'midpoint'};
  for(const def of [...damageSkillDefinitions,...damageSupportDefinitions]) for(const field of def.fields) defaults[field.key]=field.value;
  const tileTypes = ['normal','milestone','synergy','skill','killGold','damage','experience'];
  const grandMasterEffects = [
    {type:'Damage',value:150,global:true}, {type:'Kill Gold',value:150,global:true},
    {type:'Skill Power',value:5,global:true}, {type:'Mastery Power',value:5,global:true},
    {type:'Milestone Bonus',value:10,global:true}, {type:'Synergy Bonus',value:10,global:true},
    {type:'Attack Speed',value:-90,global:false}
  ];
  // Tier I shows no rank requirement. Every leveling hero starts at level 1.
  const experienceTierLevels = [1,15,50,100,150,250,500,1000,1500];
  const experienceMasteryRanks = [2000,2100,2250,2400,2550,2700,2900,3100,3300,3500];
  const experienceStyles = [
    {id:'none',name:'No combat style',level:1,effects:[]},
    {id:'commander',name:'Commander',level:300,effects:[
      ['Damage',25,true],['Kill Gold',25,true],['Synergy Bonus',4,true],['Skill Power',2,true],['Attack Speed',-50]]},
    {id:'expFactory',name:'Exp Factory',level:500,effects:[
      ['Attack Speed',15,true],['Boss Exp',100],['Super Exp Chance',10],['Ultra Exp Chance',3],['Skill Duration Multiplier',-50]]},
    {id:'tycoon',name:'Tycoon',level:1250,effects:[
      ['Kill Gold',35,true],['Rank Exp Multiplier',5,true],['Synergy Bonus',5,true],['Energy Income',5,true],['Range',3,true],['Damage',-95]]},
    {id:'industrialist',name:'Industrialist',level:2500,effects:[
      ['Rank Exp Multiplier',40],['Boss Exp',100],['Super Exp Chance',15],['Super Exp Amount',75],['Ultra Exp Chance',5],['Kill Gold',-99]]},
    {id:'magnate',name:'Magnate',level:4000,effects:[
      ['Kill Gold',75,true],['Rank Exp Multiplier',12,true],['Energy Income Multiplier',5,true],
      ['Instant Spell',2,true],['Synergy Bonus',8,true],['Damage',-99]]}
  ].map(style => ({...style,effects:style.effects.map(([type,value,global=false]) => ({
    type,value,global,unit:type==='Energy Income'||type==='Skill Power'?'flat':'percent'
  }))}));
  function allowedExperienceStyles(level, requested = 'auto') {
    const unlocked = experienceStyles.filter(style => style.level <= level || style.id === 'none');
    return requested === 'auto' ? unlocked : [unlocked.find(style => style.id === requested) || unlocked[0]];
  }
  function levelerTier(level, maxTier) {
    return Math.min(maxTier,experienceTierLevels.filter(start => start <= level).length);
  }
  const supportStyleIds=['grandMaster','tycoon','magnate'];
  function usesPermanentXpRanks(s) {
    return s.experienceLevelerRank!=null || !!s.accountExperience || s.accountClimb===true ||
      (s.experienceUseRunLevel && s.experienceLeveler!=null);
  }
  // The editor stores rank in the leveler's slots. The account climb already
  // keeps purchased slot levels and passes a separate permanent rank.
  function xpMilestoneLevel(slot,levelerId,s,rank) {
    if (slot.id!==levelerId || s.experienceLevelerRank!=null) return slot.level;
    return s.experienceUseRunLevel ? s.experienceSupportLevel : rank;
  }
  function xpPermanentRank(slot,levelerId,s,levelerRank) {
    if (slot.id===levelerId) return s.experienceLevelerRank ?? levelerRank ?? slot.level;
    return usesPermanentXpRanks(s) ? s.heroRanks?.[slot.id] ?? slot.level : slot.level;
  }
  function xpEligibleCounts(team,levelerId,s) {
    const levelerRank=team[s.experienceLeveler]?.level;
    return experienceTierLevels.slice(0,s.maxTier).map(minimum=>
      countsFor(team.filter(slot=>xpPermanentRank(slot,levelerId,s,levelerRank)>=minimum)));
  }
  function teamSynergyCheck(team,s) {
    const counts=countsFor(team);
    const maxRank=experienceTierLevels[s.maxTier-1]??0;
    if (!s.accountExperience || team.every(slot=>xpPermanentRank(slot,null,s)>=maxRank)) {
      return (slot,effect)=>synergyActive(slot.id,effect,counts,s);
    }
    const eligible=xpEligibleCounts(team,null,s);
    return (slot,effect)=>xpPermanentRank(slot,null,s)>=experienceTierLevels[effect.tier-1]
      && synergyActive(slot.id,effect,eligible[effect.tier-1],s);
  }
  function supportStyleOptions(team,id,s={}) {
    const level=Math.min(...team.filter(slot=>slot.id===id).map(slot=>xpPermanentRank(slot,null,s)));
    const first=usesPermanentXpRanks(s) && level<4500 ? 'none' : 'grandMaster';
    return [first,...(level>=1250?['tycoon']:[]),...(level>=4000?['magnate']:[])];
  }
  function assignSupportStyle(team,id,styleId) {
    for(const slot of team) if(slot.id===id) slot.combatStyle=styleId;
    return team;
  }
  function supportCombatContext(team,s,leveler) {
    const levelerId=team[leveler]?.id,counts={grandMaster:0,tycoon:0,magnate:0,none:0},stylesById={};
    for(const slot of team) {
      if(slot.id===levelerId) continue;
      if(!Object.hasOwn(stylesById,slot.id)) {
        const requested=team.find(other=>other.id===slot.id && supportStyleIds.includes(other.combatStyle))?.combatStyle;
        const options=supportStyleOptions(team,slot.id,s);
        stylesById[slot.id]=options.includes(requested)?requested:options[0];
      }
      counts[stylesById[slot.id]]++;
    }
    return {counts,stylesById,gmCount:s.grandMaster?counts.grandMaster:0};
  }
  function normalizeSupportCombatStyles(team,leveler,s={grandMaster:true}) {
    const context=supportCombatContext(team,s,leveler);
    for(const [id,styleId] of Object.entries(context.stylesById)) {
      const requested=team.find(slot=>slot.id===id && supportStyleIds.includes(slot.combatStyle))?.combatStyle;
      if(!requested) continue;
      if(!supportStyleOptions(team,id,s).includes(requested)) {
        for(const slot of team) if(slot.id===id) delete slot.combatStyle;
      } else assignSupportStyle(team,id,styleId);
    }
    return team;
  }
  function styleFor(s, count, levelerStyle = null, levelerCount = 1, supportCounts = {}, styleOrder) {
    const n = s.grandMaster ? count : 0;
    const bonusScale = s.grandMasterStacking === 'multiply' ? Math.pow(1.1,n) : 1 + n * 0.1;
    const synergyBonus = (levelerStyle?.effects.find(effect => effect.type === 'Synergy Bonus')?.value || 0) / 100;
    const tycoons=supportCounts.tycoon||0,magnates=supportCounts.magnate||0;
    const synergyBonusScale = s.synergyGrandMasterStacking === 'multiply'
      ? Math.pow(1.1,n)*Math.pow(1+synergyBonus,levelerCount)*Math.pow(1.05,tycoons)*Math.pow(1.08,magnates)
      : 1+n*0.1+synergyBonus*levelerCount+0.05*tycoons+0.08*magnates;
    const tournamentScale = 1+s.tournamentMilestoneBonus/100;
    const prestigeScale = s.accountSynergyBoosts ? 1+s.prestigeSynergyBonus/100 : 1;
    // The game accumulates deployed styles in slot order in single precision.
    const f=Math.fround;
    let xpMilestoneStyle=1, xpSynergyStyle=1;
    for(let i=0;i<n;i++) xpMilestoneStyle=f(xpMilestoneStyle*f(1.1));
    if (styleOrder) {
      const factors={grandMaster:s.grandMaster?1.1:1,tycoon:1.05,magnate:1.08,commander:1.04};
      for(const id of styleOrder) {
        xpSynergyStyle=f(xpSynergyStyle*f(factors[id] ?? 1));
      }
    } else xpSynergyStyle=xpMilestoneStyle;
    if(s.grandMasterStacking==='add') xpMilestoneStyle=f(bonusScale);
    if(s.synergyGrandMasterStacking==='add') xpSynergyStyle=f(synergyBonusScale);
    let xpSynergyStrength=f(xpSynergyStyle*f(s.synergyScale));
    if (s.accountSynergyBoosts) for(const percent of [s.synergyGlobalBonus1,s.prestigeSynergyBonus,s.synergyGlobalBonus2,s.synergyGlobalBonus3]) {
      xpSynergyStrength=f(xpSynergyStrength*xpPercentFactor(percent));
    }
    const xpMilestoneStrength=f(f(xpMilestoneStyle*f(tournamentScale))*f(s.milestoneScale));
    return {name:s.grandMaster?'Grand Master':'None',count:n,bonusScale,synergyBonusScale,milestoneScale:s.milestoneScale,
      xpMilestoneStrength,xpSynergyStrength,tournamentScale,prestigeScale,
      effectiveMilestoneScale:s.milestoneScale*bonusScale*tournamentScale,
      effectiveSynergyScale:s.synergyScale*synergyBonusScale*prestigeScale};
  }
  const defaultMapTiles = {milestoneTilePercent:20, synergyTilePercent:10, skillTilePercent:20};
  function normalizeAccountMapTiles(input) {
    if (!input || typeof input !== 'object') return null;
    const {milestoneTilePercent, synergyTilePercent, skillTilePercent} = input;
    if (![milestoneTilePercent, synergyTilePercent, skillTilePercent].every(value => Number.isFinite(value) && value >= 0 && value <= 1e9)) return null;
    return {milestoneTilePercent, synergyTilePercent, skillTilePercent};
  }
  function normalizeAstralTiles(input) {
    const tiles=normalizeAccountMapTiles(input);
    if (!tiles) return null;
    for (const key of ['goldKillGoldTile','damageTile','experienceTile']) {
      if (!Number.isFinite(input[key]) || input[key]<0 || input[key]>1e9) return null;
      tiles[key]=input[key];
    }
    return tiles;
  }
  const mapNames = {snowFort:'Snow Fort',astral:'Astral Battleground',none:'None'};
  function mapIdFor(s) {
    // Setups through v23 used a single Snow Fort checkbox.
    return typeof s.mapId==='string' && Object.hasOwn(mapNames,s.mapId) ? s.mapId : s.snowFort===false?'none':'snowFort';
  }
  function mapFor(s) {
    const id=mapIdFor(s), snow=id==='snowFort', astral=id==='astral';
    const tiles=astral ? normalizeAstralTiles(s.astralTiles) : null;
    const shared=tiles || s.accountMapTiles || defaultMapTiles;
    const value=key=>s[key]??defaults[key];
    const effects = snow ? [
      {type:'Tier 5 + 6 Synergy',value:value('mapT56')}, {type:'Tier 7 Synergy',value:value('mapT7')},
      {type:'Mastery Skill Power',value:value('mapMastery')}, {type:'Attack Speed',value:value('mapAttackSpeed')}
    ] : astral ? [
      {type:'Kill Gold',value:value('astralKillGold')},
      {type:'Super Gold Chance',value:value('astralSuperChance')}, {type:'Super Gold Amount',value:value('astralSuperAmount')},
      {type:'Ultra Gold Chance',value:value('astralUltraChance')}, {type:'Ultra Gold Amount',value:value('astralUltraAmount')},
      {type:'Rank Exp Multiplier',value:value('astralRankExp')}
    ] : [];
    const bonuses={};
    for (const effect of effects) apply(bonuses,effect.type,effect.value);
    return {id,name:mapNames[id],enabled:id!=='none',effects,bonuses,...shared,
      tier56:bonuses['Tier 5 + 6 Synergy']??1,tier7:bonuses['Tier 7 Synergy']??1,
      mastery:bonuses['Mastery Skill Power']??1,attackSpeed:bonuses['Attack Speed']??1,
      goldTiles:tiles || normalizeAccountMapTiles(s.goldGameProfile) || shared,
      goldKillGoldTile:tiles?.goldKillGoldTile??value('goldKillGoldTile'),damageTile:tiles?.damageTile??value('damageTile'),
      damageSkillTileBoost:tiles?.skillTilePercent??value('damageSkillTileBoost'),
      damageMasteryTileBoost:tiles?.skillTilePercent??value('damageMasteryTileBoost'),
      experienceTile:tiles?.experienceTile??value('experienceTile'),
      experienceMilestoneTilePercent:tiles?.milestoneTilePercent??value('experienceMilestoneTilePercent'),
      experienceSynergyTilePercent:tiles?.synergyTilePercent??value('experienceSynergyTilePercent')};
  }
  function scalesFor(slot, style, map, settings) {
    // Each tile multiplies only its owner’s upgrades after the shared style bonuses.
    const ascension = settings.heroAscensions?.[slot.id];
    const milestoneLevel = ascension?.milestoneLevel ?? settings.defaultMilestoneLevel;
    const milestoneRatio = 1 + milestoneLevel / 10;
    const milestoneTile=map.enabled && slot.tile==='milestone';
    const synergyTile=map.enabled && slot.tile==='synergy';
    const milestone=style.effectiveMilestoneScale*milestoneRatio*(milestoneTile?1+map.milestoneTilePercent/100:1);
    const inheritedBonus=slot.id==='crusader'?settings.heroSynergyCrusader
      :slot.id==='warden'?settings.heroSynergyWarden:settings.heroSynergyDefault;
    const ownerBonus=ascension?.synergyLevel === undefined ? inheritedBonus : 5*ascension.synergyLevel;
    const ownerSynergy=settings.accountSynergyBoosts?1+ownerBonus/100:1;
    const accountTier12=settings.accountSynergyBoosts?settings.tier12Scale:1;
    const accountTier34=settings.accountSynergyBoosts?settings.tier34Scale:1;
    const accountGlobalSynergy=settings.accountSynergyBoosts
      ?(1+settings.synergyGlobalBonus1/100)*(1+settings.synergyGlobalBonus2/100)*(1+settings.synergyGlobalBonus3/100):1;
    // Owner bonuses multiply only this owner's emitted effects, regardless of team size.
    const synergy=style.effectiveSynergyScale*ownerSynergy*accountGlobalSynergy*(synergyTile?1+map.synergyTilePercent/100:1);
    const scales = {milestone,synergy,ownerSynergy,accountGlobalSynergy,accountTier12,accountTier34,
      tier12:synergy*accountTier12,tier34:synergy*accountTier34,
      tier56:synergy*map.tier56,tier7:synergy*map.tier7};
    const factors=(tiles)=>({milestone:style.xpMilestoneStrength,synergy:style.xpSynergyStrength,
      ownerMilestone:Math.fround(1+Math.fround(milestoneLevel*Math.fround(0.1))),ownerSynergy:xpPercentFactor(settings.accountSynergyBoosts?ownerBonus:0),
      tier12:Math.fround(accountTier12),tier34:Math.fround(accountTier34),tier56:xpPercentFactor(map.id==='snowFort'?settings.mapT56:0),
      tier7:xpPercentFactor(map.id==='snowFort'?settings.mapT7:0),
      milestoneTile:xpPercentFactor(milestoneTile?tiles.milestoneTilePercent:0),
      synergyTile:xpPercentFactor(synergyTile?tiles.synergyTilePercent:0)});
    scales.game=factors(map);
    scales.gold=settings.goldGameProfile?factors(map.goldTiles):scales.game;
    scales.xp=factors({milestoneTilePercent:map.experienceMilestoneTilePercent,synergyTilePercent:map.experienceSynergyTilePercent});
    return scales;
  }
  const tierScale = (tier, scales) => tier===1 || tier===2 ? scales.tier12
    :tier===3 || tier===4 ? scales.tier34
    :tier===5 || tier===6 ? scales.tier56 : tier===7 ? scales.tier7 : scales.synergy;
  function xpPercentFactor(percent) {
    return Math.fround(1+Math.fround(Math.fround(percent)*Math.fround(0.01)));
  }
  function gameUpgradeValue(base,tier,xp) {
    const f=Math.fround;
    let value=f(base);
    if (tier==null) {
      value=f(value*xp.milestone);
      value=f(value*xp.milestoneTile);
      value=f(value*xp.ownerMilestone);
    } else {
      const tierBonus=tier<=2?xp.tier12:tier<=4?xp.tier34:tier<=6?xp.tier56:tier===7?xp.tier7:1;
      value=f(value*xp.synergy);
      value=f(value*xp.ownerSynergy);
      value=f(value*tierBonus);
      value=f(value*xp.synergyTile);
    }
    // The game floors negative values and rounds nonnegative halves upward.
    return value%1>=0.5 ? Math.ceil(value) : Math.floor(value);
  }
  function upgradeScales(type,scales) {
    if (xpChannel(type)>=0) return scales.xp;
    return chances.gold.includes(type)?scales.gold:scales.game;
  }
  function milestoneValue(type,baseValue,scales) {
    // The records express cooldown reductions as negative, but the game rounds a positive reduction.
    if (type==='Skill Cooldown' && baseValue<0) return -gameUpgradeValue(-baseValue,null,scales.game);
    return gameUpgradeValue(baseValue,null,upgradeScales(type,scales));
  }
  function synergyValue(type,baseValue,tier,scales) {
    if (type==='Skill Cooldown' && baseValue<0) return -gameUpgradeValue(-baseValue,tier,scales.game);
    return gameUpgradeValue(baseValue,tier,upgradeScales(type,scales));
  }
  function canonicalType(type, settings = {}) {
    if (type === 'Ultra Exp') return settings.ultraExpMode === 'amount' ? 'Ultra Exp Amount'
      : settings.ultraExpMode === 'chance' ? 'Ultra Exp Chance' : type;
    return aliases[type] || type;
  }
  function statMode(type) { return mult.has(canonicalType(type)) ? 'multiply' : 'add'; }
  const ascensionLevelCaps = Object.freeze({
    milestoneLevel:5, synergyLevel:5, killGoldLevel:99, damageLevel:99,
    globalDamageLevel:99, globalKillGoldLevel:99, globalRankExpLevel:25, globalEnergyIncomeLevel:5,
    synergyReductionLevel:1, maxAttackSpeedLevel:5, minSkillCooldownLevel:3, freeHeroLevelChanceLevel:5
  });
  const ascensionBonuses = [
    ['damage','Damage',false,'Damage (Multiplicative)'],['killGold','Kill Gold',false,'Kill Gold (Multiplicative)'],
    ['globalDamage','Damage',true,'Damage (Progressive)'],['globalKillGold','Kill Gold',true,'Kill Gold (Progressive)'],
    ['globalRankExp','Rank Exp Multiplier',true,'Rank EXP (%)'],['globalEnergyIncome','Energy Income Multiplier',true,'Energy Income (%)']
  ];
  function normalizeHeroAscensions(input) {
    const result = {};
    if (!input || typeof input !== 'object' || Array.isArray(input)) return result;
    for (const [id, ranks] of Object.entries(input)) {
      if (!heroMap.has(id) || !ranks || typeof ranks !== 'object' || Array.isArray(ranks)) continue;
      const profile = {};
      for (const [key, cap] of Object.entries(ascensionLevelCaps)) {
        if (!Object.hasOwn(ranks,key)) continue;
        const raw = ranks[key];
        if (typeof raw !== 'number' && !(typeof raw === 'string' && raw.trim())) continue;
        const value = Number(raw);
        if (Number.isFinite(value)) profile[key] = Math.max(0,Math.min(cap,Math.floor(value)));
      }
      if (Object.keys(profile).length) result[id] = profile;
    }
    return result;
  }
  function ascensionFactors(id,settings) {
    const ranks=settings.heroAscensions?.[id]||{};
    const progressive=rank=>1+rank*(rank+1)/2;
    return {
      damage:5**(ranks.damageLevel??0), killGold:5**(ranks.killGoldLevel??0),
      globalDamage:progressive(ranks.globalDamageLevel??0), globalKillGold:progressive(ranks.globalKillGoldLevel??0),
      globalRankExp:1+(ranks.globalRankExpLevel??0)/100, globalEnergyIncome:1+(ranks.globalEnergyIncomeLevel??0)/100
    };
  }
  function ascensionEffectsFor(id,s,globalsOnly=false) {
    const ranks=s.heroAscensions[id];
    if (!ranks) return [];
    const factors=ascensionFactors(id,s),effects=[];
    for (const [key,type,global,label] of ascensionBonuses) {
      const multiplier=factors[key], level=ranks[key+'Level'];
      if (multiplier===1 || (globalsOnly && !global)) continue;
      const value=key==='globalRankExp'||key==='globalEnergyIncome'?level:(multiplier-1)*100;
      effects.push({type,global,multiplier,value,level,source:label+' ascension upgrade'});
    }
    return effects;
  }
  function normalizeDamageCritAmounts(input) {
    if (!input || typeof input!=='object' || Array.isArray(input)) return null;
    const out={};
    for (const [id,attr] of Object.entries(input)) {
      if (!heroMap.has(id)) continue;
      if (!attr || typeof attr!=='object' || Array.isArray(attr)) return null;
      const {normal=1,super:superAmount=1,ultra=1}=attr;
      if (![normal,superAmount,ultra].every(n=>Number.isFinite(n)&&n>=1&&n<=1e9)) return null;
      out[id]={normal,super:superAmount,ultra};
    }
    return out;
  }
  function normalizeGoldGameProfile(input) {
    if (!input || typeof input.heroChances !== 'object' || !input.heroChances || Array.isArray(input.heroChances)) return null;
    const heroChances = {};
    for (const [id, pair] of Object.entries(input.heroChances)) {
      if (!heroMap.has(id)) continue;
      if (!Array.isArray(pair) || pair.length !== 2 || !pair.every(value => Number.isSafeInteger(value) && value >= 0 && value <= 1e9)) return null;
      heroChances[id] = pair.slice();
    }
    const {milestoneTilePercent, synergyTilePercent, skillTilePercent = 20} = input;
    const tiles = normalizeAccountMapTiles({milestoneTilePercent,synergyTilePercent,skillTilePercent});
    if (!tiles) return null;
    if (!input.heroAmounts) return {heroChances,...tiles};
    const heroAmounts=normalizeDamageCritAmounts(input.heroAmounts);
    return heroAmounts ? {heroChances,heroAmounts,...tiles} : null;
  }
  function normalizeHeroIntegerMap(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) return {};
    return Object.fromEntries(Object.entries(input).filter(([id,count])=>
      heroMap.has(id) && Number.isSafeInteger(count) && count >= 0));
  }
  function normalizeExperienceSkillPowerProfile(input) {
    if (!input || typeof input!=='object' || !input.heroAttributes || typeof input.heroAttributes!=='object' || Array.isArray(input.heroAttributes)) return null;
    const number=value=>Number.isSafeInteger(value) && value>=0 && value<=1e9;
    if (![input.accountFlat,input.runePercent,input.spellLevel].every(number)) return null;
    const heroAttributes={};
    for(const [id,attrs] of Object.entries(input.heroAttributes)) {
      if (!heroMap.has(id)) continue;
      if (!attrs || !number(attrs.primary) || !number(attrs.secondary)) return null;
      heroAttributes[id]={primary:attrs.primary,secondary:attrs.secondary};
    }
    return {accountFlat:input.accountFlat,runePercent:input.runePercent,spellLevel:input.spellLevel,heroAttributes};
  }
  function normalizeAccountExperience(input) {
    if (!input || typeof input!=='object' || Array.isArray(input)) return null;
    const {superChance,ultraChance,superAmount,ultraAmount,divineChance=0,divineAmount=1} = input;
    if (![superChance,ultraChance,divineChance].every(n=>Number.isFinite(n) && n>=0 && n<=1e9) ||
        ![superAmount,ultraAmount,divineAmount].every(n=>Number.isFinite(n) && n>=1 && n<=1e100)) return null;
    const heroAttributes = {};
    if (input.heroAttributes !== undefined) {
      if (!input.heroAttributes || typeof input.heroAttributes!=='object' || Array.isArray(input.heroAttributes)) return null;
      for (const [id,attributes] of Object.entries(input.heroAttributes)) {
        if (!heroMap.has(id)) continue;
        if (!attributes || typeof attributes!=='object' || Array.isArray(attributes)) return null;
        const {superChance=0,superAmount=0,rankFlat=0,rankProgressive=0,bossExp=0}=attributes;
        if (![superChance,superAmount,rankFlat,rankProgressive,bossExp].every(n=>Number.isSafeInteger(n) && n>=0 && n<=1e9)) return null;
        heroAttributes[id]={superChance,superAmount,rankFlat,rankProgressive,bossExp};
      }
    }
    return {superChance,ultraChance,superAmount,ultraAmount,divineChance,divineAmount,heroAttributes};
  }
  function normalizeAccountEnergy(input) {
    if (!input || typeof input!=='object' || Array.isArray(input)) return null;
    const profile=normalizeAccountExperience({...input,heroAttributes:{}});
    if (!profile) return null;
    const attrs=input.heroAttributes??{};
    if (typeof attrs!=='object' || Array.isArray(attrs)) return null;
    for (const [id,values] of Object.entries(attrs)) {
      if (!heroMap.has(id)) continue;
      if (!values || typeof values!=='object' || Array.isArray(values)) return null;
      const {income=0,superChance=0,superAmount=0}=values;
      if (![income,superChance,superAmount].every(n=>Number.isSafeInteger(n) && n>=0 && n<=1e9)) return null;
      profile.heroAttributes[id]={income,superChance,superAmount};
    }
    return profile;
  }
  function normalizeDamageCritRanks(input) {
    if (!input || typeof input!=='object' || Array.isArray(input)) return null;
    const all={};
    for (const [id,profile] of Object.entries(input)) {
      if (!heroMap.has(id) || !profile || typeof profile!=='object' || Array.isArray(profile)) continue;
      for (const tier of ['normal','super','ultra']) {
        const raw=profile[tier];
        if (typeof raw!=='number' && typeof raw!=='string') continue;
        const rank=Math.floor(Number(raw));
        if (Number.isFinite(rank) && rank>0) (all[id]??={})[tier]=Math.min(rank,10);
      }
    }
    return all;
  }
  function heroCritChances(id,ranks) {
    const hero=ranks[id];
    return [(innateCritChance[id]??0)+(hero?.normal??0),hero?.super??0,hero?.ultra??0];
  }
  function experienceAttributeBonuses(slot,levelerId,s,levelerRank) {
    const attributes=s.accountExperience?.heroAttributes[slot.id];
    if (!attributes) return null;
    const rank=s.heroAscensionCounts[slot.id]?xpPermanentRank(slot,levelerId,s,levelerRank):Infinity;
    const progressive=rank>=50?attributes.rankProgressive:0;
    return {personalRank:2*attributes.rankFlat,globalRank:progressive*(progressive+1)/2,
      bossExp:rank>=1000?10*attributes.bossExp:0,superChance:rank>=500?attributes.superChance:0,
      superAmount:rank>=500?2*attributes.superAmount:0};
  }
  function settingsFor(input = {}) {
    const s = {...defaults, ...input};
    for(const key of ['experienceUseRunLevel','experienceScaleMastery','experienceTrainee','experienceTraineeOverlap']) s[key]=s[key]===true;
    s.accountMapTiles = normalizeAccountMapTiles(s.accountMapTiles);
    if (s.accountMapTiles) {
      s.experienceMilestoneTilePercent = input.experienceMilestoneTilePercent ?? s.accountMapTiles.milestoneTilePercent;
      s.experienceSynergyTilePercent = input.experienceSynergyTilePercent ?? s.accountMapTiles.synergyTilePercent;
      s.damageSkillTileBoost = input.damageSkillTileBoost ?? s.accountMapTiles.skillTilePercent;
    }
    s.heroAscensions = normalizeHeroAscensions(s.heroAscensions);
    s.heroAscensionCounts = normalizeHeroIntegerMap(s.heroAscensionCounts);
    s.experienceSkillPowerProfile=normalizeExperienceSkillPowerProfile(s.experienceSkillPowerProfile);
    s.experienceSkillPowerMode=s.experienceSkillPowerMode==='lineup'||(s.experienceSkillPowerMode!=='captured'&&s.experienceSkillPowerProfile)?'lineup':'captured';
    s.experienceSkillPowerSpell=s.experienceSkillPowerSpell===true;
    s.accountExperience = normalizeAccountExperience(s.accountExperience);
    s.accountEnergy = normalizeAccountEnergy(s.accountEnergy);
    s.damageCritRanks = normalizeDamageCritRanks(s.damageCritRanks);
    s.damageCritAmounts = normalizeDamageCritAmounts(s.damageCritAmounts);
    if (s.experienceLevelerRank!=null && (!Number.isInteger(s.experienceLevelerRank) || s.experienceLevelerRank<1)) {
      throw new Error('Choose a positive permanent rank for the leveling hero.');
    }
    if (usesPermanentXpRanks(s)) {
      s.heroRanks=normalizeHeroIntegerMap(s.heroRanks);
      s.experienceMasteryCompletions=Object.fromEntries(Object.entries(normalizeHeroIntegerMap(s.experienceMasteryCompletions))
        .map(([id,count])=>[id,Math.min(10,count)]));
    }
    s.goldGameProfile = normalizeGoldGameProfile(s.goldGameProfile);
    for (const [key, lo, hi] of [['maxTier',0,9], ['synergyScale',0,100], ['milestoneScale',0,100], ['defaultMilestoneLevel',0,5], ['overflowRate',0,100],
      ['tournamentMilestoneBonus',0,15], ['prestigeSynergyBonus',0,10], ['tier12Scale',0,100], ['tier34Scale',0,100], ['heroSynergyDefault',0,10000], ['heroSynergyCrusader',0,10000], ['heroSynergyWarden',0,10000],
      ['synergyGlobalBonus1',0,10000], ['synergyGlobalBonus2',0,10000], ['synergyGlobalBonus3',0,10000],
      ['baseOverflow',0,1e9], ['baseEnergy',0,1e9], ['mapT56',0,10000], ['mapT7',0,10000], ['mapMastery',0,10000], ['mapAttackSpeed',-99.9,10000],
      ['astralKillGold',0,10000], ['astralSuperChance',0,10000], ['astralSuperAmount',0,10000],
      ['astralUltraChance',0,10000], ['astralUltraAmount',0,10000], ['astralRankExp',-99.9,0],
      ['archerTagBasePower',0,1e9], ['hunterTagBasePower',0,1e9],
      ['damageTile',0,1e9],['damageSkillTileBoost',0,10000],['damageMasteryTileBoost',0,10000],['damageWardenDistance',0,1e6],['damageKillStacks',0,100],['damageRollPercent',0,100],['damageAttackerKills',0,1e6],['damageAssassinExecutions',0,1e6],
      ['damageSupportSeconds',0,1e6],['damageSupportStacks',0,200],['damageSupportTeleports',0,1e6],['experienceVeteranStacks',0,100],['experienceBaseRankXp',1,1e100],['experienceSupportLevel',0,1e6],
      ...['experienceArcherBonus','experienceArcherMasteryPerWave','experienceWave','experienceBallistaBonus','experienceBallistaMasteryPerStack',
        'experienceVeteranSuperChance','experienceVeteranShareChance','experienceVeteranSuperAmountPerStack'].map(key=>[key,0,1e9]),
      ['experienceArcherCoverage',0,100],['experienceBallistaStacks',0,100],['experienceTile',0,1e9],
      ['experienceInstantSpellChance',0,100],['experienceTraineeDuration',0,1e6],['experienceTraineeCooldown',0,1e6],
      ['experienceMilestoneTilePercent',0,1e9],['experienceSynergyTilePercent',0,1e9],
      ...damageSkillDefinitions.flatMap(def=>def.fields.map(field=>[field.key,field.key==='damageWardenReferenceDistance'?0.001:0,field.key==='damageDicemasterMaxRollChance'?100:1e9])),
      ...damageSupportDefinitions.flatMap(def=>def.fields.map(field=>[field.key,0,1e9])),
      ['goldKillGoldTile',0,1e9], ['goldRogueBonus',0,1e9], ['goldHunterBonus',0,1e9], ['goldSovereignChance',0,1e9], ['goldSovereignAmount',0,1e9],
      ['goldMimicGoldBonus',0,1e9], ['goldWaveBossGoldBonus',0,1e9],
      ['goldCrusaderBonus',0,1e9], ['goldCrusaderMastery',0,1e9], ['goldCrusaderAttacks',0,1e6]]) {
      s[key] = Number.isFinite(Number(s[key])) ? Math.max(lo, Math.min(hi, Number(s[key]))) : defaults[key];
    }
    s.maxTier = Math.floor(s.maxTier);
    s.defaultMilestoneLevel = Math.round(s.defaultMilestoneLevel);
    s.requirementReduction = s.requirementReduction ? 1 : 0;
    s.grandMaster = s.grandMaster !== false;
    s.mapId=mapIdFor(input);
    delete s.snowFort;
    s.astralTiles=normalizeAstralTiles(s.astralTiles);
    s.map=mapFor(s);
    s.accountSynergyBoosts = s.accountSynergyBoosts !== false;
    delete s.synergyEvent;
    s.milestoneRunLevel = [15000,20000,25000].includes(Number(s.milestoneRunLevel)) ? Number(s.milestoneRunLevel) : 10000;
    if (input.experienceSupportLevel==null) s.experienceSupportLevel=s.milestoneRunLevel;
    s.goldSkills = s.goldSkills !== false;
    s.goldMimicFarming = s.goldMimicFarming === true;
    s.goldCrusaderAttacks = Math.floor(s.goldCrusaderAttacks);
    s.damageSkills = s.damageSkills !== false;
    s.damageAttackerKills = Math.floor(s.damageAttackerKills);
    s.damageAssassinExecutions = Math.floor(s.damageAssassinExecutions);
    s.damageSupportSkills = s.damageSupportSkills !== false;
    s.damageSupportMode = s.damageSupportMode === 'debuffs' ? 'debuffs' : 'all';
    s.damageSupportStacks = Math.floor(s.damageSupportStacks);
    // Only standard Damage supplies the shared skill assumptions. Other
    // focuses and older recorded profiles keep their original skill settings.
    for (const key of ['damageKillStacks','damageRollPercent']) {
      if (input[key] != null && s.damageSupportMode === 'all') s[key] = Math.floor(s[key]);
      else delete s[key];
    }
    s.damageSupportTeleports = Math.floor(s.damageSupportTeleports);
    s.experienceVeteranStacks = Math.floor(s.experienceVeteranStacks);
    s.experienceSkills = s.experienceSkills !== false;
    s.experienceOptimizeSupportStyles = s.experienceOptimizeSupportStyles === true;
    s.experienceBallistaStacks = Math.floor(s.experienceBallistaStacks);
    s.experienceWave = Math.floor(s.experienceWave);
    s.experienceSupportLevel = Math.floor(s.experienceSupportLevel);
    s.experienceReference = normalizeExperienceReference(s.experienceReference);
    s.chanceReferences = Object.fromEntries(['gold','damage','damageBuffSwap'].map(focus =>
      [focus,normalizeChanceReference(s.chanceReferences?.[focus],focus)]));
    s.damageNecromancerRoll = s.damageNecromancerRoll === 'maximum' ? 'maximum' : 'midpoint';
    s.grandMasterStacking = s.grandMasterStacking === 'add' ? 'add' : 'multiply';
    s.synergyGrandMasterStacking = s.synergyGrandMasterStacking === 'add' ? 'add' : 'multiply';
    return s;
  }
  function cleanTeam(team) {
    if (Array.isArray(team) && team.length>10) throw new Error('A team can contain at most 10 heroes.');
    const cleaned = (Array.isArray(team) ? team : []).filter(x => x && heroMap.has(x.id)).map(x => ({
      id: x.id, level: Math.max(0, Math.min(1000000, Math.floor(Number(x.level) || 0))), locked: !!x.locked,
      tile:tileTypes.includes(x.tile)?x.tile:'normal',
      ...(supportStyleIds.includes(x.combatStyle)?{combatStyle:x.combatStyle}:{})
    }));
    const copies=countsFor(cleaned), tiles={};
    for(const [id,count] of Object.entries(copies)) if(count>3) throw new Error(`At most 3 copies of ${heroMap.get(id).name} can be deployed.`);
    for(const slot of cleaned) if(slot.tile!=='normal') {
      tiles[slot.tile]=(tiles[slot.tile]||0)+1;
      const limit=['killGold','damage','experience'].includes(slot.tile)?1:3;
      if(tiles[slot.tile]>limit) throw new Error(`Only ${limit} ${slot.tile} bonus ${limit===1?'tile is':'tiles are'} available.`);
    }
    return cleaned;
  }
  function countsFor(team) {
    const c = Object.create(null);
    for (const slot of team) c[slot.id] = (c[slot.id] || 0) + 1;
    return c;
  }
  // Reserve the owner first. Each remaining copy can satisfy one listed partner only.
  function synergyPartnersNeeded(ownerId, synergy, settings = defaults.requirementReduction) {
    const reduction = typeof settings === 'object'
      ? settings.assumeAllSynergyReductions === true || (settings.heroAscensions?.[ownerId]?.synergyReductionLevel ?? settings.requirementReduction)
      : settings;
    return synergy.requires.length - (synergy.requires.length >= 2 && reduction ? 1 : 0);
  }
  function synergyActive(ownerId, synergy, counts, settings = defaults.requirementReduction) {
    if (!counts[ownerId]) return false;
    const used = Object.create(null);
    used[ownerId] = 1;
    let matched = 0;
    for (const id of synergy.requires) {
      if ((counts[id] || 0) > (used[id] || 0)) { used[id] = (used[id] || 0) + 1; matched++; }
    }
    return matched >= synergyPartnersNeeded(ownerId, synergy, settings);
  }
  function apply(bucket, type, value, factor) {
    if (statMode(type) === 'multiply') bucket[type] = (bucket[type] ?? 1) * (factor ?? (1 + value / 100));
    else bucket[type] = (bucket[type] || 0) + value;
  }
  function merge(a, b) {
    const out = {...a};
    for (const [type, value] of Object.entries(b)) {
      out[type] = statMode(type) === 'multiply' ? (out[type] ?? 1) * value : (out[type] || 0) + value;
    }
    return out;
  }
  function overflowFor(bucket, s, damageRolls = null) {
    const result={};
    for (const key of Object.keys(chances)) {
      const roll=rollFor(bucket,s,key,damageRolls);
      result[key]=roll.overflowFactor;
    }
    return result;
  }
  function chanceKey(focus,s = {}) {
    return focus === 'damage' && s.damageSupportMode === 'debuffs' ? 'damageBuffSwap' : focus;
  }
  function chanceReferenceFor(s,focus) { return s.chanceReferences?.[chanceKey(focus,s)] || null; }
  function normalizeChanceReference(input,focus) {
    const types = chances[focus==='damageBuffSwap'?'damage':focus];
    if (!['gold','damage','damageBuffSwap'].includes(focus) || !input || typeof input !== 'object' || Array.isArray(input)) return null;
    const mode = input.mode ?? 'recorded';
    if (!['preTeam','recorded'].includes(mode)) return null;
    // Older saved references predate Divine. Their new contribution and chance both start at zero.
    const numbers = values => Array.isArray(values) && [types.length-1,types.length].includes(values.length)
      && values.every(value=>(typeof value==='number'||typeof value==='string'&&value.trim())&&Number.isFinite(Number(value)))
      ? types.map((_,index)=>Math.max(0,Math.min(1e9,Number(values[index]??0)))) : null;
    const totals = numbers(input.totals), contributions = mode==='preTeam'?types.map(()=>0):numbers(input.contributions);
    const extra = input.extraOverflow ?? 0;
    if (!totals || !contributions || typeof extra==='boolean' || extra==='' || !Number.isFinite(Number(extra))) return null;
    const out = {mode,totals,contributions,extraOverflow:Math.max(0,Math.min(1e9,Number(extra))),label:String(input.label||'Chance reference').slice(0,200)};
    for (const key of ['normalAmount','superAmount','ultraAmount','divineAmount']) {
      const amount=input[key]??1;
      if (!Number.isFinite(amount) || amount<1 || amount>1e100) return null;
      out[key]=amount;
    }
    if (Array.isArray(input.team)) {
      try { out.team = cleanTeam(input.team); } catch { return null; }
      out.attackerIndex = selectedIndex(out.team,input.attackerIndex);
    }
    if (input.captureSettings && typeof input.captureSettings==='object') {
      out.captureSettings = Object.fromEntries(
        Object.keys(defaults).filter(key=>!['chanceReferences','experienceReference','heroAscensions'].includes(key)&&Object.hasOwn(input.captureSettings,key))
          .map(key=>[key,input.captureSettings[key]]).filter(([,value])=>['number','string','boolean'].includes(typeof value)));
      if (Object.hasOwn(input.captureSettings,'heroAscensions')) out.captureSettings.heroAscensions =
        normalizeHeroAscensions(input.captureSettings.heroAscensions);
      if (input.captureSettings.goldGameProfile) out.captureSettings.goldGameProfile =
        normalizeGoldGameProfile(input.captureSettings.goldGameProfile);
      out.captureSettings.mapId=mapIdFor(input.captureSettings);
      if (input.captureSettings.astralTiles) out.captureSettings.astralTiles=normalizeAstralTiles(input.captureSettings.astralTiles);
      if (input.captureSettings.accountMapTiles) out.captureSettings.accountMapTiles =
        normalizeAccountMapTiles(input.captureSettings.accountMapTiles);
      if (input.captureSettings.damageCritAmounts) out.captureSettings.damageCritAmounts =
        normalizeDamageCritAmounts(input.captureSettings.damageCritAmounts);
      if (input.captureSettings.damageCritRanks) out.captureSettings.damageCritRanks =
        normalizeDamageCritRanks(input.captureSettings.damageCritRanks);
    }
    return out;
  }
  function defaultChanceReferences() {
    return Object.fromEntries([['gold',[50,50]],['damage',[135,109,48]],['damageBuffSwap',[135,109,48]]]
      .map(([focus,totals])=>[focus,normalizeChanceReference({mode:'preTeam',totals,extraOverflow:0,label:'Account chances with no heroes deployed'},focus)]));
  }
  function captureChanceReference(rawTeam,settings,focus,observed,label) {
    if (!['gold','damage','damageBuffSwap'].includes(focus)) throw new Error('Choose Gold or a Damage focus.');
    const metric = focus==='gold'?'gold':'damage';
    const s = settingsFor({...settings,experienceLeveler:null,
      ...(metric==='damage'?{damageSupportMode:focus==='damageBuffSwap'?'debuffs':'all'}:{})});
    const result = evaluate(rawTeam,s), attackerIndex = metric==='gold'?result.goldIndex:result.attackerIndex;
    if (attackerIndex===null) throw new Error('Choose an attacker before recording chance totals.');
    const reference = normalizeChanceReference({...chanceReferenceFor(s,focus),mode:'recorded',totals:Array.isArray(observed)?observed:observed?.totals,
      extraOverflow:Array.isArray(observed)?0:observed?.extraOverflow??0,
      contributions:chances[metric].map(type=>result.heroes[attackerIndex].bonuses[type]||0),
      label:label||`${heroMap.get(result.heroes[attackerIndex].id).name} · deployed chances`,
      team:cleanTeam(rawTeam),attackerIndex,captureSettings:s},focus);
    if (!reference) throw new Error('Enter a finite displayed chance for every tier.');
    return reference;
  }
  function meanChanceRoll({min,max,ordinary,maxRollProbability:p}) {
    return p*max+(1-p)*(ordinary ?? (min+max)/2);
  }
  function uniformExcess(total,roll) {
    const cut=100-total;
    if (roll.ordinary!==undefined) return Math.max(0,roll.ordinary-cut);
    return cut<=roll.min ? (roll.min+roll.max)/2-cut : cut>=roll.max ? 0 : (roll.max-cut)**2/(2*(roll.max-roll.min));
  }
  const critAmounts=['Crit Damage','Super Crit Damage','Ultra Crit Damage','Divine Crit Damage'];
  // Fold each possible hit from Divine back to the first Crit. A miss pays the
  // preceding tier. For Dicemaster, integrate capped and excess points separately.
  function damageRoll(values,amounts,s,rolls,details=false,ref=chanceReferenceFor(s,'damage')) {
    let expected=1, before=1, maximum=1, maximumBefore=1;
    const totals=details?[]:null, excess=details?[]:null;
    const bases=[2*(ref?.normalAmount??1),3*(ref?.superAmount??1),3*(ref?.ultraAmount??1),3*(ref?.divineAmount??1)];
    // Dicemaster has a single mastery roll that forces all three chances to
    // their maxima together. Mix the two entire hit distributions at the end.
    const mastery=rolls?.['Crit Chance']?.maxRollProbability??0;
    for (let i=3;i>=0;i--) {
      const total=tierTotal(ref,i,values[i],i===3?0:100);
      const roll=rolls?.[chances.damage[i]], amount=bases[i]*amounts[i];
      let ordinary=total, max=total, over=Math.max(0,total-100);
      if (roll) {
        const base=total-meanChanceRoll(roll);
        ordinary=base+(roll.ordinary??(roll.min+roll.max)/2);
        over=uniformExcess(base,roll);
        max=base+roll.max;
      }
      const p=Math.max(0,Math.min(1,(ordinary-over)/100));
      expected=(1-p)+amount*(p+s.overflowRate*over/100)*expected;
      const maxOver=Math.max(0,max-100), maxP=Math.max(0,Math.min(1,max/100));
      if (mastery) maximum=(1-maxP)+amount*(maxP+s.overflowRate*maxOver/100)*maximum;
      if (details) {
        before=(1-p)+amount*p*before;
        maximumBefore=(1-maxP)+amount*maxP*maximumBefore;
        totals[i]=total;
        excess[i]=over*(1-mastery)+maxOver*mastery;
      }
    }
    before=before*(1-mastery)+maximumBefore*mastery;
    const expectedRollFactor=(expected*(1-mastery)+maximum*mastery)*(1+(ref?.extraOverflow??s.baseOverflow)/100)/18;
    return details ? {totals,excess,expectedRollFactor,beforeOverflowRollFactor:before/18,
      overflowFactor:expectedRollFactor/(before/18),belowCap:totals.some(n=>n<100),
      excessPoints:excess.reduce((sum,n)=>sum+n,0)} : expectedRollFactor;
  }
  function rollFor(b,s,metric,rolls,details=true) {
    const added=chances[metric].map(type=>b[type]||0);
    if (metric==='damage') return damageRoll(added,critAmounts.map(type=>b[type]??1),s,rolls,details);
    const label=metric==='energy'?'Energy':metric==='gold'?'Gold':'Exp';
    const superAmount=b['Super '+label+' Amount']??1, ultraAmount=b['Ultra '+label+' Amount']??1, divineAmount=b['Divine '+label+' Amount']??1;
    if (metric==='experience') return experienceChanceFor(added[0],added[1],s,superAmount,ultraAmount,details,added[2],divineAmount,
      traineeUptime(s,(b['Instant Trainee']||0)+(b['Instant Spell']||0)));
    if (metric==='energy') return energyRoll(s,...added,superAmount,ultraAmount,divineAmount,details);
    return goldRoll(s,...added,superAmount,ultraAmount,divineAmount,details,s.goldMimicFarming);
  }
  function chanceDetailsFor(bonuses,settings,focus,rolls=null) {
    const s=settingsFor(settings);
    const metric=focus==='damageBuffSwap'?'damage':focus==='powerMageEnergy'?'energy':focus;
    if (focus==='damageBuffSwap') s.damageSupportMode='debuffs';
    const added=chances[metric].map(type=>bonuses[type]||0);
    const receipt=rollFor(bonuses,s,metric,rolls);
    const totals=receipt.totals??[receipt.totalSuperChance,receipt.totalUltraChance,receipt.totalDivineChance];
    const reference=metric==='experience'?s.experienceReference:chanceReferenceFor(s,focus);
    const account=metric==='energy'?s.accountEnergy:metric==='experience'?s.accountExperience:null;
    const mode=reference?.mode??(reference?'recorded':account?'preTeam':'legacy');
    const baseline=reference?.contributions?Object.fromEntries(chances[metric].map((type,i)=>[type,reference.contributions[i]])):{};
    return {...receipt,types:chances[metric].slice(),totals,added,excess:receipt.excess??totals.map(value=>Math.max(0,value-100)),
      factor:receipt.overflowFactor,baseOverflow:reference?.extraOverflow??s.baseOverflow,mode,reference,
      baselineOverflowFactor:metric==='experience'?experienceBaselineOverflow(s):rollFor(baseline,s,metric).overflowFactor,
      expectedRolls:metric!=='damage'||!!rolls&&Object.keys(rolls).length>0};
  }
  function experienceRankFactor(b,baseRankXp,reference = null) {
    if (reference) {
      const observed = 100 + reference.rankBonus;
      return Math.max(0,observed/reference.rankMultiplier + ((b['Rank Exp']||0) - reference.rankFlat))
        * (b['Rank Exp Multiplier']??1) / observed;
    }
    return (1+(b['Rank Exp']||0)/baseRankXp)*(b['Rank Exp Multiplier']??1);
  }
  // The boss takes the stronger of the primary hit and the pooled splash hit.
  function singleTargetSplash(percent=0) { return Math.max(1,percent/100); }
  function metricsFor(b,s,baseRankXp=100,experienceReference=null,damageRolls=null) {
    const factor=type=>b[type]??1;
    const energy=(s.baseEnergy+(b['Energy Income']||0))*factor('Energy Income Multiplier')*rollFor(b,s,'energy',null,false);
    return {
      damage:factor('Damage')*factor('Attack Speed')*factor('Damage Taken')*factor('Triple Shot Damage')*
        singleTargetSplash(b['Splash Damage'])*rollFor(b,s,'damage',damageRolls,false),
      gold:factor('Kill Gold')*factor('Boss Gold')*rollFor(b,s,'gold',null,false),
      experience:experienceRankFactor(b,baseRankXp,experienceReference)*factor('Exp Reward Multiplier')*rollFor(b,s,'experience',null,false),
      energy, powerMageEnergy:energy*factor('Power Mage Energy')
    };
  }
  function selectedIndex(team, value) {
    if (value === null || value === undefined || value === '' || typeof value === 'boolean') return null;
    const index = Number(value);
    return Number.isInteger(index) && index >= 0 && index < team.length ? index : null;
  }
  function scoredIndex(heroes, value, focus) {
    return value === 'best' && heroes.length
      ? heroes.reduce((best, hero, index) => hero.metrics[focus] > heroes[best].metrics[focus] ? index : best, 0)
      : selectedIndex(heroes, value);
  }
  const focusTarget = (settings, focus) => focus === 'damage' ? settings.damageHero
    : focus === 'gold' ? settings.goldHero : focus === 'experience' ? settings.experienceHero : null;
  function effectiveSkillPower(basePower,flatPower,grandMasterFactor,tileFactor) {
    return Math.max(0,Math.round((basePower+flatPower)*(grandMasterFactor*tileFactor)));
  }
  function strongestTagCaster(heroes,tag,s,global,style) {
    const id=tag.heroId,basePower=s[tag.baseSetting],grandMasterFactor=1.05**style.count;
    // Grand Masters' raw +5 entries in the bonus table represent percentages.
    // Account for them only through their compounded multiplier.
    const globalMilestones=global.milestone['Skill Power']??0;
    const globalSynergies=global.synergy['Skill Power']??0;
    const globalPower=globalSynergies+globalMilestones+((global.style['Skill Power']??0)-5*style.count);
    let strongest=null;
    for(const hero of heroes) {
      if(hero.id!==id) continue;
      const personalMilestones=hero.local.milestone['Skill Power']??0;
      const personalSynergies=hero.local.synergy['Skill Power']??0;
      const personalPower=personalMilestones+personalSynergies;
      const tileFactor=hero.local.placement['Skill Power (tile)']??1;
      const score=effectiveSkillPower(basePower,globalPower+personalPower,grandMasterFactor,tileFactor);
      if(!strongest || score>strongest.score) {
        strongest={index:hero.index,id,basePower,globalPower,personalPower,globalMilestones,globalSynergies,
          personalMilestones,personalSynergies,grandMasterFactor,tileFactor,score};
      }
    }
    return strongest;
  }
  // These are the user's captured active bonuses without a skill-power tile.
  // Their unknown account/lineup context is already included: do not multiply
  // them again by Grand Masters, milestones, synergies or the event.
  function goldSkillTileMultiplier(s) {
    return 1 + s.map.goldTiles.skillTilePercent / 100;
  }
  function goldSkillsFor(team, s) {
    const result={enabled:s.goldSkills,skills:[],killGoldMultiplier:1,superGoldAmountMultiplier:1,superGoldChance:0};
    if(!s.goldSkills) return result;
    for(const id of ['rogue','sovereign','hunter']) {
      let ownerIndex=team.findIndex(slot=>slot.id===id);
      if(ownerIndex<0) continue;
      const boosted=s.map.enabled?team.findIndex(slot=>slot.id===id&&slot.tile==='skill'):-1;
      if(boosted>=0) ownerIndex=boosted;
      const tileBoost=boosted>=0?goldSkillTileMultiplier(s):1;
      const skill={id,name:heroMap.get(id).name,ownerIndex,tileBoost,
        killGold:id==='rogue'?s.goldRogueBonus*tileBoost:id==='hunter'?s.goldHunterBonus*tileBoost:0,
        superGoldChance:id==='sovereign'?s.goldSovereignChance*tileBoost:0,
        superGoldAmount:id==='sovereign'?s.goldSovereignAmount*tileBoost:0};
      if (s.goldGameProfile) skill.superGoldChance = Math.round(Math.fround(skill.superGoldChance));
      result.skills.push(skill);
      result.killGoldMultiplier*=1+skill.killGold/100;
      result.superGoldAmountMultiplier*=1+skill.superGoldAmount/100;
      result.superGoldChance+=skill.superGoldChance;
    }
    return result;
  }
  function crusaderAttackMultiplier(slot,s) {
    if(slot.id!=='crusader'||!s.goldSkills) return 0;
    const tileBoost=s.map.enabled&&slot.tile==='skill'?goldSkillTileMultiplier(s):1;
    const attacks=s.goldCrusaderAttacks,initial=Math.min(attacks,501);
    // Hit one has no prior stacks; each later hit sees at most 500 stacks.
    const stackSum=initial*(initial-1)/2+Math.max(0,attacks-501)*500;
    return s.goldCrusaderBonus*tileBoost/100*0.5*(attacks+s.goldCrusaderMastery*tileBoost/100*stackSum);
  }
  function tierTotal(reference,index,added,base) {
    return Math.max(0,reference ? reference.totals[index]+(added-reference.contributions[index]) : base+added);
  }
  function goldRoll(s,superChance,ultraChance,divineChance,superAmount,ultraAmount,divineAmount,details=false,mimic=false) {
    const ref=chanceReferenceFor(s,'gold');
    return experienceRollPayout(tierTotal(ref,0,superChance,100),tierTotal(ref,1,ultraChance,100),
      superAmount*(ref?.superAmount??1),ultraAmount*(ref?.ultraAmount??1),s.overflowRate,mimic?0:ref?.extraOverflow??s.baseOverflow,details,
      tierTotal(ref,2,divineChance,0),divineAmount*(ref?.divineAmount??1));
  }
  function energyRoll(s,superChance,ultraChance,divineChance,superAmount,ultraAmount,divineAmount,details=false) {
    const a=s.accountEnergy;
    return experienceRollPayout((a?.superChance??100)+superChance,(a?.ultraChance??100)+ultraChance,
      (a?.superAmount??1)*superAmount,(a?.ultraAmount??1)*ultraAmount,s.overflowRate,s.baseOverflow,details,
      (a?.divineChance??0)+divineChance,(a?.divineAmount??1)*divineAmount);
  }
  function mimicKillPayout(s,killGold,bossGold,superAmount,ultraAmount,superChance,ultraChance,divineChance,divineAmount,details=false) {
    const waveBossGoldFactor=10*(1+s.goldWaveBossGoldBonus/100), mimicGoldFactor=3*(1+s.goldMimicGoldBonus/100);
    const normalPayout=killGold*bossGold*waveBossGoldFactor*mimicGoldFactor;
    const roll=goldRoll(s,superChance,ultraChance,divineChance,superAmount,ultraAmount,divineAmount,details,true);
    if (!details) return normalPayout*9*roll;
    const superPayout=normalPayout*3*roll.superAmountFactor*roll.superOverflowFactor;
    const ultraPayout=superPayout*3*roll.ultraAmountFactor*roll.ultraOverflowFactor;
    const divinePayout=ultraPayout*3*roll.divineAmountFactor*roll.divineOverflowFactor;
    return {...roll,normalPayout,superPayout,ultraPayout,divinePayout,
      expectedGold:normalPayout*9*roll.expectedRollFactor,mimicGoldFactor,waveBossGoldFactor};
  }
  function goldSkillFor(slot,s,baseKillGold,killScore,mimic) {
    const enabled=slot.id==='crusader'&&s.goldSkills;
    const tileBoost=s.map.enabled&&slot.tile==='skill'?goldSkillTileMultiplier(s):1;
    const attackMultiplier=crusaderAttackMultiplier(slot,s),attackGold=baseKillGold*attackMultiplier;
    killScore=mimic?.expectedGold??killScore;
    return {id:slot.id,name:slot.id==='crusader'?'Golden Arrows':null,enabled,tileBoost,
      attacks:enabled?s.goldCrusaderAttacks:0,masteryPerStack:enabled?s.goldCrusaderMastery*tileBoost:0,
      maxStacks:500,waveBossEfficiency:0.5,baseKillGold,attackMultiplier,attackGold,mimic,
      killScore,totalScore:killScore+attackGold};
  }
  function damageSkillFor(slot,s) {
    const definition=damageDefinitionMap.get(slot.id);
    const tileBoost=s.map.enabled&&slot.tile==='skill'?1+s.map.damageSkillTileBoost/100:1;
    const masteryTileBoost=s.map.enabled&&slot.tile==='skill'?1+s.map.damageMasteryTileBoost/100:1;
    const result={id:slot.id,name:definition?.skillName||null,known:!!definition,enabled:!!definition&&s.damageSkills,
      tileBoost,masteryTileBoost,mapMasteryFactor:1,duration:s[definition?.durationKey]??definition?.duration??0,cooldown:definition?.cooldown||0,
      activeEffects:[],masteryEffects:[],notes:[],factor:1,nonSplashFactor:1,splashPercent:0,chance:0,chanceByType:{},chanceRolls:{}};
    if(!definition) {result.notes.push('No captured attacker skill is configured for this hero.');return result;}
    if(!s.damageSkills) return result;
    const projectMastery=s.map.id==='snowFort' && s.mapMastery>0 && definition.fields.every(field=>s[field.key]===field.nineGmValue);
    if(projectMastery) {
      result.mapMasteryFactor=1+s.mapMastery/100;
      result.notes.push('Snow Fort applies +'+s.mapMastery+'% Mastery Power to the nine-GM off-map capture.');
    }
    const masteryPower=nineGmMasteryPower*result.mapMasteryFactor;
    const setting=key=>projectMastery && Object.hasOwn(nineGmMasteryPerPower,key)?nineGmMasteryPerPower[key]*masteryPower:s[key];
    const prefix='damage'+slot.id[0].toUpperCase()+slot.id.slice(1),value=suffix=>setting(prefix+suffix);
    function add(type,amount,stage='active') {
      if(!amount) return;
      const effect={type,value:amount,global:false,stage,unit:'percent'};
      result[stage==='active'?'activeEffects':'masteryEffects'].push(effect);
      if(chances.damage.includes(type)) {result.chance+=amount;result.chanceByType[type]=(result.chanceByType[type]||0)+amount;}
      else if(type==='Splash Damage') result.splashPercent+=amount;
      else if(damageFactors.includes(type)) result.nonSplashFactor*=1+amount/100;
    }
    if(slot.id==='champion') {
      result.strikes=Math.max(0,Math.round(skillPowerTileBonus(value('Strikes'),8,0.5,tileBoost)));
      result.strikeDamage=skillPowerTileBonus(value('StrikeDamage'),100,10,tileBoost);
      result.repeatDamage=value('RepeatDamage')*masteryTileBoost;
      const ramp=Math.min(result.strikes,100);
      const priorStacks=ramp*(ramp-1)/2+Math.max(0,result.strikes-ramp)*100;
      result.castFactor=result.strikeDamage/100*(result.strikes+priorStacks*result.repeatDamage/100);
      result.notes.push(result.strikes+' strikes on one target at '+result.strikeDamage+'% damage each. Each prior strike adds '+result.repeatDamage+'% damage up to 100 stacks per cast.');
    } else if(slot.id==='militia') {
      result.spinDamage=skillPowerTileBonus(value('SpinDamage'),300,30,tileBoost);
      result.castFactor=result.spinDamage/100;
      result.woundFactor=value('WoundDamage')*masteryTileBoost/100;
      result.notes.push('Spin deals '+result.spinDamage+'% damage. Each of up to three one-second wound ticks deals '+Number((result.woundFactor*100).toFixed(2))+'% of the spin.');
    } else if(slot.id==='gladiator') {
      result.attackerKills=s.damageKillStacks ?? s.damageAttackerKills;
      add('Damage',skillPowerTileBonus(value('DamagePerKill'),40,4,tileBoost)*result.attackerKills);
      add('Super Crit Damage',value('SuperCritDamagePerKill')*masteryTileBoost*result.attackerKills,'mastery');
      result.notes.push(result.attackerKills+' personal '+(result.attackerKills===1?'kill':'kills')+' during Killjoy. Stacks add within each stat.');
    } else if(slot.id==='assassin') {
      result.attackerKills=s.damageKillStacks ?? s.damageAssassinExecutions;
      result.executeThreshold=Math.min(100,Math.min(60,skillPowerTileBonus(value('Threshold'),10,1,tileBoost))+value('ExtraThreshold'));
      result.bossExecuteThreshold=result.executeThreshold/2;
      add('Damage',value('DamagePerExecution')*masteryTileBoost*result.attackerKills,'mastery');
      add('Attack Speed',value('AttackSpeedPerExecution')*result.attackerKills,'mastery');
      result.notes.push(result.attackerKills+' successful '+(result.attackerKills===1?'execution':'executions')+' in the active window. Execute triggers below '+result.executeThreshold+'% HP ('+result.bossExecuteThreshold+'% on bosses). The damage index counts the buffs earned from executions.');
    } else if(slot.id==='warlord') {
      add('Damage',skillPowerTileBonus(value('Damage'),100,10,tileBoost));
      add('Attack Speed',skillPowerTileBonus(value('AttackSpeed'),50,5,tileBoost));
      add('Splash Damage',skillPowerTileBonus(value('SplashDamage'),10,1,tileBoost));
      add('Super Crit Chance',value('SuperCritChance')*masteryTileBoost,'mastery');
      add('Super Crit Damage',value('SuperCritDamage')*masteryTileBoost,'mastery');
    } else if(slot.id==='deadeye') {
      add('Damage',skillPowerTileBonus(value('Damage'),150,15,tileBoost));
      add('Attack Speed',skillPowerTileBonus(value('AttackSpeed'),75,10,tileBoost));
      add('Ultra Crit Chance',skillPowerTileBonus(value('UltraCritChance'),3,0.3,tileBoost));
      add('Super Crit Damage',value('SuperCritDamage')*masteryTileBoost,'mastery');
      result.notes.push('Multishot can hit '+Math.round(value('AdditionalTargets'))+' additional targets at the captured mastery. This comparison uses one boss.');
    } else if(slot.id==='dicemaster') {
      const p=Math.min(100,value('MaxRollChance')*masteryTileBoost)/100;
      result.maxRollChance=p*100;
      for(const [suffix,type] of [['Crit','Crit Chance'],['SuperCrit','Super Crit Chance'],['UltraCrit','Ultra Crit Chance']]) {
        const min=Math.min(value(suffix+'Min'),value(suffix+'Max'))*tileBoost;
        const max=Math.max(value(suffix+'Min'),value(suffix+'Max'))*tileBoost;
        const roll={min,max,maxRollProbability:p};
        if(s.damageRollPercent!=null) roll.ordinary=min+(max-min)*s.damageRollPercent/100;
        result.chanceRolls[type]=roll;
        add(type,meanChanceRoll(roll));
      }
      result.notes.push(s.damageRollPercent==null?'Maximum-roll mastery applies to a uniform roll between the captured limits.'
        :'Ordinary rolls use '+s.damageRollPercent+'% of each range from minimum to maximum. Mastery grants the maximum on '+Number(result.maxRollChance.toFixed(2))+'% of rolls.');
    } else if(slot.id==='warden') {
      add('Attack Speed',value('AttackSpeed')*tileBoost);
      add('Damage',value('Damage')*tileBoost);
      result.distance=s.damageWardenDistance;
      result.referenceDistance=projectMastery?1-0.225*masteryPower:value('ReferenceDistance');
      result.referenceBonus=value('ReferenceBonus');
      if(result.referenceDistance>0) {
        add('Damage',result.referenceBonus*result.distance/result.referenceDistance*masteryTileBoost,'mastery');
      } else {
        result.referenceDistance=null;
        result.distanceMasteryUnavailable=true;
        result.notes.push('This map bonus makes the modeled mastery distance interval nonpositive. The score includes only Warden’s other damage bonuses.');
      }
      result.notes.push('Distance mastery scales continuously with the distance to the enemy. Gatling Gun also gives +'+value('Range')+'% range at the captured Skill Power.');
    } else {
      for(const field of definition.fields) {
        const stage=field.stage,boost=stage==='mastery'?masteryTileBoost:tileBoost;
        add(field.label,setting(field.key)*boost,stage);
      }
    }
    result.factor=result.nonSplashFactor*singleTargetSplash(result.splashPercent);
    if(slot.id==='warlord') result.notes.push('Avatar adds its splash percentage to Templar’s buffs on ordinary attacks.');
    if(result.castFactor!==undefined) {
      const hero=heroMap.get(slot.id);
      result.baseAttackSpeed=hero?.observedBaseStats?.attackSpeed??hero?.attackSpeed??1;
      result.speedCap=10+(s.heroAscensions[slot.id]?.maxAttackSpeedLevel??0);
    }
    return result;
  }
  // The normalized Damage index already includes attack speed and multi-shot.
  // A cast spends one whole normal volley. Only its share of attack actions
  // gets replaced, and a refreshed wound can tick at most once per second.
  function damageCastMultiplier(skill,speed,normalVolleyFactor,warlock,explain=false) {
    const aps=Math.min(skill.speedCap,skill.baseAttackSpeed*speed);
    if(aps<=0 || normalVolleyFactor<=0) return 1;
    const interval=Math.max(warlock?1:skill.cooldown,1/aps);
    const woundTicks=skill.woundFactor ? Math.min(3,Math.floor(interval)) : 0;
    const hits=skill.castFactor*(1+woundTicks*(skill.woundFactor||0));
    if(explain) {
      skill.attacksPerSecond=aps; skill.castInterval=interval; skill.woundTicks=woundTicks;
      skill.notes.push('One cast replaces a normal volley every '+Number(interval.toFixed(3))+' s at '+Number(aps.toFixed(3))+' attacks/s.'
        +(skill.woundFactor?' The wound delivers '+woundTicks+' ticks before expiry or refresh.':''));
    }
    const castShare=Math.min(1,1/(interval*aps));
    return (1-castShare)+castShare*hits/normalVolleyFactor;
  }
  function damageWarlockActive(s,team) {
    return s.damageSupportSkills && s.damageSupportMode==='all' && team.some(slot=>slot.id==='warlock');
  }
  function damageSupportEnabled(id,s) {
    return s.damageSupportSkills && damageSupportDefinitionMap.has(id)
      && (s.damageSupportMode !== 'debuffs' || id === 'witch' || id === 'apprentice');
  }
  function necromancerRollLabel(s) {
    return s.damageRollPercent==null?s.damageNecromancerRoll:s.damageRollPercent+'%';
  }
  function damageSupportFor(slot,s) {
    const definition=damageSupportDefinitionMap.get(slot.id);
    if(!damageSupportEnabled(slot.id,s)) return null;
    const tileBoost=s.map.enabled&&slot.tile==='skill'?1+s.map.damageSkillTileBoost/100:1;
    const masteryTileBoost=s.map.enabled&&slot.tile==='skill'?1+s.map.damageMasteryTileBoost/100:1;
    const result={id:slot.id,name:definition.name,skillName:definition.skillName,tileBoost,masteryTileBoost,
      activeEffects:[],masteryEffects:[],notes:[],factor:1,nonSplashFactor:1,speedFactor:1,volleyFactor:1,splashPercent:0,chance:0,chanceByType:{}};
    const prefix='damageSupport'+slot.id[0].toUpperCase()+slot.id.slice(1),value=suffix=>s[prefix+suffix];
    const killStacks=s.damageKillStacks ?? s.damageSupportStacks;
    function add(type,amount,stage='active') {
      if(!amount) return;
      result[stage==='mastery'?'masteryEffects':'activeEffects'].push({type,value:amount,global:true,stage,unit:'percent'});
      if(chances.damage.includes(type)) {result.chance+=amount;result.chanceByType[type]=(result.chanceByType[type]||0)+amount;}
      else if(type==='Splash Damage') result.splashPercent+=amount;
      else if(damageFactors.includes(type)) {
        const multiplier=1+amount/100;
        result.nonSplashFactor*=multiplier;
        if(type==='Attack Speed') result.speedFactor*=multiplier;
        if(type==='Triple Shot Damage') result.volleyFactor*=multiplier;
      }
    }
    if(slot.id==='necromancer') {
      const rollPercent=s.damageRollPercent ?? (s.damageNecromancerRoll==='maximum'?100:50);
      for(const [suffix,type,stage] of [['Damage','Damage','active'],['AttackSpeed','Attack Speed','active'],
        ['CritDamage','Crit Damage','mastery'],['SuperCritDamage','Super Crit Damage','mastery'],['UltraCritDamage','Ultra Crit Damage','mastery']]) {
        const lo=Math.min(value(suffix+'Min'),value(suffix+'Max')),hi=Math.max(value(suffix+'Min'),value(suffix+'Max'));
        add(type,(lo+(hi-lo)*rollPercent/100)*(stage==='mastery'?masteryTileBoost:tileBoost),stage);
      }
      result.roll=necromancerRollLabel(s);
      result.notes.push('Each bonus uses '+rollPercent+'% of its range from minimum to maximum.');
    } else for(const field of definition.fields) {
      const stage=field.stage,boost=stage==='mastery'?masteryTileBoost:tileBoost;
      let amount=s[field.key]*boost,type=field.label;
      if(field.key.endsWith('PerSecond')) {amount*=s.damageSupportSeconds;type=type.replace(' per second','');}
      if(field.key.endsWith('PerStack')) {amount*=killStacks;type=type.replace(' per stack','');}
      if(field.key.endsWith('PerTeleport')) {amount*=s.damageSupportTeleports;type=type.replace(' per teleport','');}
      if(field.key.endsWith('TripleShotChance')) {
        result.tripleShotChance=Math.min(100,amount);
        add('Triple Shot Damage',2*result.tripleShotChance,stage);
        result.notes.push('Triple-shot chance is capped at 100%: at most ×3 attacks, with no excess-chance spillover.');
      } else add(type,amount,stage);
    }
    if(['apprentice','druid','witch'].includes(slot.id)) result.notes.push('Mastery uses '+s.damageSupportSeconds+' seconds; accumulated stacks form one additional multiplier.');
    if(['battlemage','spelldancer'].includes(slot.id)) result.notes.push(killStacks===0?'The active buff applies at zero kill stacks.':'Mastery uses '+killStacks+' additive kill '+(killStacks===1?'stack.':'stacks.'));
    if(slot.id==='skymage') result.notes.push('Mastery uses '+s.damageSupportTeleports+' teleports.');
    result.factor=result.nonSplashFactor*singleTargetSplash(result.splashPercent);
    if(slot.id==='templar') result.notes.push('Active and mastery splash add to '+Number(result.splashPercent.toFixed(2))+'% after '+s.damageSupportSeconds+' seconds. Ordinary attacks use the full splash pool when it exceeds 100%.');
    return result;
  }
  function compileDamageSkill(skill) {
    if (!skill) return null;
    const amounts=critAmounts.map(()=>1);
    for (const effect of [...skill.activeEffects,...skill.masteryEffects]) {
      const tier=critAmounts.indexOf(effect.type);
      if (tier!==-1) amounts[tier]*=1+effect.value/100;
    }
    return {...skill,amounts,baseFactor:skill.nonSplashFactor/amounts.reduce((v,a)=>v*a,1)};
  }
  function applyDamageSupportProfile(globals,support) {
    // Speed and extra projectiles enter the cast-vs-normal-volley comparison
    // separately. Other support damage factors can share the product.
    globals[0]*=support.baseFactor/(support.speedFactor*support.volleyFactor);
    for (let i=0;i<4;i++) globals[2+i]*=support.amounts[i];
    globals[speedStat]*=support.speedFactor;
    globals[volleyStat]*=support.volleyFactor;
    globals[splashStat]+=support.splashPercent;
    chances.damage.forEach((type,k)=>{globals[damageChanceStart+k]+=support.chanceByType[type]||0;});
  }
  function damageSupportsFor(team,s) {
    const result={enabled:s.damageSupportSkills,mode:s.damageSupportMode,seconds:s.damageSupportSeconds,stacks:s.damageKillStacks ?? s.damageSupportStacks,
      teleports:s.damageSupportTeleports,necromancerRoll:necromancerRollLabel(s),skills:[],factor:1,chance:0};
    if(!s.damageSupportSkills) return result;
    const seen=new Set();
    team.forEach((slot,ownerIndex)=>{
      if(seen.has(slot.id)) return;
      seen.add(slot.id);
      const skill=damageSupportFor(slot,s);
      if(!skill) return;
      result.skills.push({...skill,ownerIndex});
      result.factor*=skill.factor;result.chance+=skill.chance;
    });
    return result;
  }
  function rankingReferenceNumber(raw, fallback, min = 100, max = 1e9) {
    const value = typeof raw === 'number' || (typeof raw === 'string' && raw.trim()) ? Number(raw) : NaN;
    return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
  }
  function xpRankingReference(input = {}) {
    return {
      rankXp: rankingReferenceNumber(input?.rankXp, 6.98e12, 1, 1e100),
      superChance: rankingReferenceNumber(input?.superChance, 359, 0),
      ultraChance: rankingReferenceNumber(input?.ultraChance, 536, 0),
      divineChance: rankingReferenceNumber(input?.divineChance, 0, 0)
    };
  }
  function damageRankingReference(input = {}) {
    return {
      critChance: rankingReferenceNumber(input?.critChance, 241, 0),
      superChance: rankingReferenceNumber(input?.superChance, 258, 0),
      ultraChance: rankingReferenceNumber(input?.ultraChance, 120, 0),
      divineChance: rankingReferenceNumber(input?.divineChance, 0, 0)
    };
  }
  // Compare one copy's support in a fixed context, without deploying a team.
  // Grand Masters and a milestone tile amplify only milestones. The optional
  // global ascension bonuses come from one deployed copy at its account ranks.
  // A separate Damage column also includes the captured global support skill.
  function rankMilestoneSupport(inputSettings = {}, options = {}) {
    options = options || {};
    const s = settingsFor({...inputSettings,experienceReference:null});
    // Deployed team captures include personal ranks and skills. Keep the ranking
    // context independent while using permanent account multipliers.
    const ref=chanceReferenceFor(s,'damage');
    const damageReference=damageRankingReference(options.damageReference);
    const damageContext=normalizeChanceReference({...ref,mode:'preTeam',extraOverflow:0,team:undefined,
      totals:[damageReference.critChance,damageReference.superChance,damageReference.ultraChance,damageReference.divineChance]},'damage');
    s.chanceReferences.damage=s.chanceReferences.damageBuffSwap=damageContext;
    if (s.chanceReferences.gold?.mode==='recorded') s.chanceReferences.gold=null;
    const bounded = (value, fallback, max) => Number.isFinite(Number(value ?? fallback))
      ? Math.max(0, Math.min(max, Math.floor(Number(value ?? fallback)))) : fallback;
    const level = bounded(options.level, s.milestoneRunLevel, 1000000);
    const grandMasterCount = bounded(options.grandMasterCount, 10, 10);
    const includeGlobalAscensions = options.includeGlobalAscensions !== false;
    // These explicit controls are independent of the team comparison's toggles.
    const tile = ['milestone','skill'].includes(options.tile) ? options.tile : 'normal';
    const style = styleFor({...s, grandMaster: true}, grandMasterCount), map = {...s.map,enabled:true};
    const milestoneScale = scalesFor({tile}, style, map, s).milestone;
    // Astral changes the value of a chance milestone near a tier cap. Score
    // the same map on both sides without crediting its bonuses to the hero.
    const goldBase = Object.fromEntries(Object.entries(map.bonuses).filter(([type])=>focusStats.gold.includes(type)));
    const baseline = metricsFor(goldBase, s);
    const focuses = Object.keys(baseline), warnings = [];
    const allFocuses = Object.keys(focusStats);
    const rankingFocuses = [...focuses,'damageWithSupport'];
    const xpReference = xpRankingReference(options.xpReference ?? s.accountExperience);
    const superAmount = s.accountExperience?.superAmount ?? 1, ultraAmount = s.accountExperience?.ultraAmount ?? 1;
    const divineAmount=s.accountExperience?.divineAmount??1;
    const xpBaseline = experienceRollPayout(xpReference.superChance,xpReference.ultraChance,superAmount,ultraAmount,s.overflowRate,0,true,xpReference.divineChance,divineAmount);
    Object.assign(xpReference,xpBaseline,{spilloverFactor:xpBaseline.overflowFactor});
    const damageBaseline=rollFor({},s,'damage');
    Object.assign(damageReference,damageBaseline,{spilloverFactor:damageBaseline.overflowFactor});
    baseline.damageWithSupport = baseline.damage;
    baseline.experience = xpBaseline.expectedRollFactor;
    const supportSettings = {...s,map};
    const damageSupportContext = {enabled:s.damageSupportSkills,mode:s.damageSupportMode,seconds:s.damageSupportSeconds,
      stacks:s.damageKillStacks ?? s.damageSupportStacks,teleports:s.damageSupportTeleports,necromancerRoll:necromancerRollLabel(s),
      tileBoost:tile==='skill'?1+s.map.damageSkillTileBoost/100:1,
      masteryTileBoost:tile==='skill'?1+s.map.damageMasteryTileBoost/100:1};
    for (const focus of focuses) if (baseline[focus] === 0) warnings.push(
      `${focus === 'energy' ? 'Energy' : focus === 'powerMageEnergy' ? 'Energy + Power Mages' : focus} has a zero baseline. Its support multiplier and rank are undefined; raw outcomes remain available.`);
    const heroes = DATA.heroes.filter(hero => heroCopyLimit(s,hero.id)>0).map(hero => {
      const bonuses = {}, effects = [];
      const scales = scalesFor({id:hero.id,tile},style,map,s);
      const ownerMilestoneScale = scales.milestone;
      for (const m of hero.milestones) if (m.global && m.level <= level) {
        const type = canonicalType(m.type, s), value = milestoneValue(type, m.value, scales);
        const related = allFocuses.filter(focus => focusStats[focus].includes(type));
        apply(bonuses, type, value);
        effects.push({...m, ownerId: hero.id, ownerIndex: 0, ownerName: hero.name,
          kind: 'milestone', type, rawType: m.type, baseValue: m.value, value,
          scored: related.length > 0, focuses: related});
      }
      if (includeGlobalAscensions) for (const effect of ascensionEffectsFor(hero.id,s,true)) {
        const {type,value,multiplier}=effect;
        const related=type==='Rank Exp Multiplier'?['experience']:type==='Energy Income Multiplier'?['energy','powerMageEnergy']
          :allFocuses.filter(focus=>focusStats[focus].includes(type));
        apply(bonuses,type,value,multiplier);
        effects.push({...effect,ownerId:hero.id,ownerIndex:0,ownerName:hero.name,
          kind:'ascension',rawType:type,unit:'percent',scored:true,focuses:related});
      }
      const withMap = merge(goldBase,bonuses);
      const overflow = overflowFor(withMap, s);
      const xpPayout=experienceRollPayout(xpReference.superChance+(bonuses['Super Exp Chance']||0),
        xpReference.ultraChance+(bonuses['Ultra Exp Chance']||0),superAmount*(bonuses['Super Exp Amount']??1),
        ultraAmount*(bonuses['Ultra Exp Amount']??1),s.overflowRate,0,true,
        xpReference.divineChance+(bonuses['Divine Exp Chance']||0),divineAmount*(bonuses['Divine Exp Amount']??1));
      overflow.experience = xpPayout.overflowFactor;
      const metrics = metricsFor(withMap, s);
      const xpFactors = {
        rankXp: 1 + (bonuses['Rank Exp'] || 0) / xpReference.rankXp,
        rankMultiplier: bonuses['Rank Exp Multiplier'] ?? 1,
        superAmount: bonuses['Super Exp Amount'] ?? 1,
        ultraAmount: bonuses['Ultra Exp Amount'] ?? 1,
        divineAmount: bonuses['Divine Exp Amount'] ?? 1,
        spillover: overflow.experience / xpReference.spilloverFactor,
        tierPayout: xpPayout.expectedRollFactor / xpBaseline.expectedRollFactor
      };
      metrics.experience = xpFactors.rankXp * xpFactors.rankMultiplier * xpPayout.expectedRollFactor;
      const damageSupportSkill = damageSupportFor({id:hero.id,tile},supportSettings);
      // Support chance shares the milestone overflow pool. Multiplying a
      // separately scored skill would count that pool and its baseline twice.
      const damageWithSupportBonuses = {...bonuses};
      if(damageSupportSkill) for(const effect of [...damageSupportSkill.activeEffects,...damageSupportSkill.masteryEffects]) {
        if(effect.global) apply(damageWithSupportBonuses,effect.type,effect.value);
      }
      const damageWithSupportOverflow = {...overflow,
        damage: rollFor(damageWithSupportBonuses,s,'damage').overflowFactor};
      const damageSpilloverGain = overflow.damage / damageReference.spilloverFactor;
      const damageWithSupportSpilloverGain = damageWithSupportOverflow.damage / damageReference.spilloverFactor;
      metrics.damageWithSupport = metricsFor(damageWithSupportBonuses,s).damage;
      const multipliers = Object.fromEntries(rankingFocuses.map(focus => [focus,
        baseline[focus] === 0 ? null : metrics[focus] / baseline[focus]]));
      return {id: hero.id, name: hero.name, milestoneScale:ownerMilestoneScale, bonuses, effects, overflow, metrics, multipliers, ranks: {},xpFactors,
        damageSupportSkill,damageWithSupportBonuses,damageWithSupportOverflow,damageSpilloverGain,damageWithSupportSpilloverGain};
    });
    for (const focus of [...rankingFocuses, 'skillPower']) {
      const score = hero => focus === 'skillPower' ? (hero.bonuses['Skill Power'] ?? 0) : hero.multipliers[focus];
      const sorted = heroes.filter(hero => score(hero) !== null)
        .sort((a,b) => score(b) - score(a));
      let anchor = null, rank = 0;
      sorted.forEach((hero, index) => {
        const value = score(hero);
        // Compare with the start of a tie group to avoid chained near-equalities.
        if (anchor === null || Math.abs(value - anchor) > 1e-10 * Math.max(1, Math.abs(value), Math.abs(anchor))) {
          anchor = value; rank = index + 1;
        }
        hero.ranks[focus] = rank;
      });
      for (const hero of heroes) if (hero.multipliers[focus] === null) hero.ranks[focus] = null;
    }
    return {level, grandMasterCount, tile, milestoneScale, includeGlobalAscensions, baseline, warnings, heroes,damageSupportContext,xpReference,damageReference};
  }
  const xpSkillProviders=new Set(['archer','ballista','veteran']);
  const xpGrandMasterPower=[1];
  for(let i=1;i<=10;i++) xpGrandMasterPower.push(Math.fround(xpGrandMasterPower[i-1]*Math.fround(1.05)));
  function lineupSkillOwners(team,s,globalFlat,personalFlat,gmCount,styleFlat,details) {
    const owners={};
    if(!s.experienceSkills) return owners;
    const profile=s.experienceSkillPowerProfile,accountFlat=profile?.accountFlat??0;
    const styleFactor=xpGrandMasterPower[gmCount],runeFactor=xpPercentFactor(profile?.runePercent??0);
    const spell=s.experienceSkillPowerSpell?(profile?.spellLevel??0):0;
    const spellFlat=Math.min(15,spell),spellFactor=Math.fround(1+Math.fround(Math.min(5,Math.max(0,spell-20))*Math.fround(.02)));
    const levelerId=team[s.experienceLeveler]?.id;
    for(let i=0;i<team.length;i++) {
      const slot=team[i];
      if(!xpSkillProviders.has(slot.id)) continue;
      const rank=slot.id===levelerId ? s.experienceLevelerRank??team[s.experienceLeveler].level : s.heroRanks?.[slot.id]??slot.level;
      const attributes=profile?.heroAttributes[slot.id];
      const secondary=(!s.heroAscensionCounts[slot.id] || rank>=500) ? attributes?.secondary??0 : 0;
      const attributeFlat=(attributes?.primary??0)+2*secondary;
      const tileFactor=xpPercentFactor(s.map.enabled&&slot.tile==='skill'?s.map.damageSkillTileBoost:0);
      let power=accountFlat+globalFlat+personalFlat[i]+attributeFlat+styleFlat+spellFlat;
      for(const factor of [styleFactor,runeFactor,tileFactor,spellFactor]) power=Math.fround(power*factor);
      power=Math.round(power);
      // A Veteran replaces the previous caster only on a stronger rounded
      // Super EXP chance. Other identical casts also retain the first owner.
      const strength=slot.id==='veteran'?Math.round(Math.fround(.2*power)):power;
      if(owners[slot.id] && owners[slot.id].strength>=strength) continue;
      owners[slot.id]={index:i,power,strength};
      if(details) owners[slot.id].breakdown={accountFlat,globalFlat,personalFlat:personalFlat[i],attributes:attributeFlat,
        styleFlat,spellFlat,styleFactor,runeFactor,tileFactor,spellFactor,effective:power};
    }
    return owners;
  }
  function veteranShareFor(team,s,owners,masteryScale) {
    const index = owners ? owners.veteran?.index??-1 : experienceSkillOwner(team,'veteran',s);
    if (index < 0) return {index:null,chance:0,superChance:0,superAmount:0};
    const skillTile = s.map.enabled && team[index].tile === 'skill';
    const active = skillTile ? 1+s.map.damageSkillTileBoost/100 : 1;
    const shareChance=owners ? 5+Math.round(.5*owners.veteran.power) : Math.round(skillPowerTileBonus(s.experienceVeteranShareChance,5,0.5,active));
    return {index,chance:Math.min(1,shareChance/100),
      superChance:owners ? 5+owners.veteran.strength : Math.round(skillPowerTileBonus(s.experienceVeteranSuperChance,5,0.2,active)),
      superAmount:s.experienceVeteranSuperAmountPerStack*s.experienceVeteranStacks*xpMasteryFraction(team,index,s)*masteryScale};
  }
  // The captured XP skill fields describe mastery 10. Each restored mastery
  // multiplies the per-wave or per-stack term by one tenth of its full value.
  function xpMasteryFraction(team,ownerIndex,s) {
    if (!usesPermanentXpRanks(s)) return 1;
    const owner=team[ownerIndex], leveler=team[s.experienceLeveler], rank=xpPermanentRank(owner,leveler?.id,s,leveler?.level);
    const completions=s.experienceMasteryCompletions?.[owner.id] ?? 10;
    return Math.min(completions,experienceMasteryRanks.filter(unlock=>unlock<=rank).length)/10;
  }
  function experienceSkillOwner(team,id,s) {
    if (!s.experienceSkills) return -1;
    const tiled = s.map.enabled ? team.findIndex(slot=>slot.id===id && slot.tile==='skill') : -1;
    return tiled>=0 ? tiled : team.findIndex(slot=>slot.id===id);
  }
  // These skill tooltips have a fixed base plus a value per Skill Power.
  // The tile adds rounded Skill Power levels. Preserve the captured value
  // itself, including a manually entered zero or fractional bonus.
  function skillPowerTileBonus(captured,base,perPower,skillPowerFactor) {
    if (skillPowerFactor===1 || captured<=base) return captured;
    const power=(captured-base)/perPower;
    const tileLevels=Math.round(power*skillPowerFactor)-Math.round(power);
    return captured+perPower*tileLevels;
  }
  // Wave mastery scales the whole Archer mark and uses account Mastery Power.
  function archerWaveFactor(s,masteryFraction) {
    return 1+s.experienceWave*s.experienceArcherMasteryPerWave*masteryFraction/100;
  }
  function archerMarkedRewardBonus(s,activePercent,masteryFraction) {
    if (!activePercent || !s.experienceArcherCoverage) return 0;
    const activeFactor=1+activePercent/100;
    return (activeFactor*archerWaveFactor(s,masteryFraction)-1)*s.experienceArcherCoverage;
  }
  function experienceSkillsFor(rawTeam,settings={}) {
    const s=settingsFor(settings);
    if(s.experienceSkillPowerMode==='lineup'||s.experienceScaleMastery) return evaluate(rawTeam,s,true).experienceSkills;
    return experienceSkillsForSettings(rawTeam,s);
  }
  // The captured per-wave and per-stack rates already include a full board.
  // Scale only the mastery terms. Skill Power has its own multiplier.
  const masteryByGmCount=Array.from({length:11},(_,count)=>1.05**(count-10));
  function experienceSkillsForSettings(team,s,details=true,owners=null,gmCount=10) {
    const masteryScale=s.experienceScaleMastery ? masteryByGmCount[gmCount] : 1;
    const veteran=veteranShareFor(team,s,owners,masteryScale), skills=[];
    let rewardFactor=1;
    for(const id of ['archer','ballista']) {
      const ownerIndex=owners ? owners[id]?.index??-1 : experienceSkillOwner(team,id,s);
      if(ownerIndex<0) continue;
      const tiled=s.map.enabled && team[ownerIndex].tile==='skill';
      const active=tiled?1+s.map.damageSkillTileBoost/100:1;
      const masteryFraction=xpMasteryFraction(team,ownerIndex,s)*masteryScale;
      const values=id==='archer'
        ? [archerMarkedRewardBonus(s,owners?200+20*owners[id].power:skillPowerTileBonus(s.experienceArcherBonus,200,20,active),masteryFraction)]
        : [owners?50+5*owners[id].power:skillPowerTileBonus(s.experienceBallistaBonus,50,5,active),s.experienceBallistaMasteryPerStack*s.experienceBallistaStacks*masteryFraction];
      for(const value of values) rewardFactor*=1+value/100;
      if(details) skills.push({id,ownerIndex,skillName:id==='archer'?'Exp Bonus':'Exp Aura',
        effects:values.map((value,index)=>({type:'Exp Reward Multiplier',value,stage:index?'mastery':'active'}))});
    }
    if(details && veteran.index!==null) skills.push({id:'veteran',ownerIndex:veteran.index,skillName:'Exp Share',effects:[
      {type:'Super Exp Chance',value:veteran.superChance,stage:'active'},
      {type:'Super Exp Amount',value:veteran.superAmount,stage:'mastery'}]});
    if(details && owners) for(const skill of skills) {
      skill.skillPower=owners[skill.id].power;
      skill.powerBreakdown=owners[skill.id].breakdown;
    }
    return {veteran,rewardFactor,skills,mode:s.experienceSkillPowerMode,masteryScale};
  }
  function preferredExperienceAttacker(team,leveler,requested) {
    if (requested === 'self') return leveler;
    return selectedIndex(team,requested);
  }
  function recipientFactor(direct,share,copies) {
    return (direct?1:0)+(copies-(direct?1:0))*share;
  }
  function experienceTileFactor(slot,s) {
    return s.map.enabled && slot?.tile==='experience' ? 1+s.map.experienceTile/100 : 1;
  }
  function normalizeExperienceReference(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
    const out = {};
    for (const [key,max] of [['rankBonus',1e100],['superChance',1e9],['ultraChance',1e9],['divineChance',1e9],['modeledDivineChance',1e9],
      ['rankFlat',1e100],['rankMultiplier',1e100],['modeledSuperChance',1e9],['modeledUltraChance',1e9]]) {
      const raw = input[key] ?? (key==='divineChance' || key==='modeledDivineChance'?0:undefined);
      if (typeof raw !== 'number' && !(typeof raw === 'string' && raw.trim())) return null;
      const value = Number(raw);
      if (!Number.isFinite(value) || key === 'rankMultiplier' && value <= 0) return null;
      out[key] = Math.min(max,Math.max(0,value));
    }
    out.label = String(input.label || 'Recorded team').slice(0,200);
    if (Array.isArray(input.team)) {
      try { out.team = cleanTeam(input.team); } catch { return null; }
      out.levelerIndex = selectedIndex(out.team,input.levelerIndex);
      out.attackerIndex = selectedIndex(out.team,input.attackerIndex);
    }
    if (input.styleId==='grandMaster' || experienceStyles.some(style => style.id === input.styleId)) out.styleId = input.styleId;
    if (Number.isInteger(input.grandMasterCount)) out.grandMasterCount = Math.max(0,Math.min(10,input.grandMasterCount));
    return out;
  }
  // These are displayed totals with a deployed reference team. Keep that team's
  // contribution frozen and apply candidate deltas, rather than adding it twice
  // or pretending a negative inferred account baseline is an observed value.
  function captureExperienceReference(rawTeam,settings = {},observed = {},label) {
    let result;
    if (settings.experienceCaptureGrandMaster === true) {
      const s = settingsFor({...settings,experienceReference:null,grandMaster:true}), team = cleanTeam(rawTeam);
      const leveler = selectedIndex(team,s.experienceLeveler);
      if (leveler===null) throw new Error('Choose a hero to level before recording an XP reference.');
      syncLevelingCopies(team,leveler);
      result = evaluateStyle(team,s,false,leveler,{id:'grandMaster',name:'Grand Master',effects:grandMasterEffects});
    } else {
      const displayed = evaluate(rawTeam,settings).experiencePlan;
      if (!displayed) throw new Error('Choose a hero to level before recording an XP reference.');
      const s = settingsFor({...settings,experienceReference:null,
        experienceStyle:displayed.styleId,experienceAttacker:displayed.attackerIndex});
      result = evaluate(rawTeam,s);
    }
    const plan = result.experiencePlan;
    const hero = result.heroes[plan.attackerIndex], b = hero.bonuses;
    const capturedTeam=syncLevelingCopies(cleanTeam(rawTeam),plan.levelerIndex);
    if(settings.experienceCaptureGrandMaster===true) capturedTeam.forEach(slot=>{delete slot.combatStyle;});
    else normalizeSupportCombatStyles(capturedTeam,plan.levelerIndex);
    const reference = normalizeExperienceReference({...observed,
      rankFlat:b['Rank Exp'] || 0,rankMultiplier:b['Rank Exp Multiplier'] ?? 1,
      modeledSuperChance:b['Super Exp Chance'] || 0,modeledUltraChance:b['Ultra Exp Chance'] || 0,modeledDivineChance:b['Divine Exp Chance'] || 0,
      label:label || `${hero.name} at level ${hero.level}`,team:capturedTeam,
      levelerIndex:plan.levelerIndex,attackerIndex:plan.attackerIndex,styleId:plan.styleId,grandMasterCount:result.style.count});
    if (!reference) throw new Error('Enter finite Rank EXP and Super, Ultra and Divine EXP chance totals.');
    return reference;
  }
  function defaultExperienceReference() {
    const team = [['viking','normal'],['archer','normal'],['wizard','synergy'],['veteran','skill'],
      ['ranger','milestone'],['ballista','milestone'],['ballista','milestone'],['veteran','synergy'],
      ['templar','normal'],['veteran','synergy']].map(([id,tile]) => ({id,tile,level:id==='archer'?5000:15000}));
    // Preserve the original measured deltas. New upgrades must never change a historical capture.
    return normalizeExperienceReference({rankBonus:66000000,superChance:260,ultraChance:450,
      rankFlat:175,rankMultiplier:1,modeledSuperChance:269,modeledUltraChance:510,
      team,levelerIndex:1,attackerIndex:1,styleId:'grandMaster',grandMasterCount:10,
      label:'Archer 5,000 + Wizard/Viking · 10 Grand Masters · historical capture'});
  }
  function upgradeExperienceReference(input) {
    const reference = normalizeExperienceReference(input);
    if (!reference) return null;
    const oldLabel = 'Archer 1,500 + Wizard/Viking · supports 15,000 · Exp Factory · event on · Veteran 100 stacks';
    const oldNumbers = {rankBonus:66000000,superChance:300,ultraChance:300,rankFlat:153.4326273210939,
      rankMultiplier:1,modeledSuperChance:220.01931970234375,modeledUltraChance:448.81474860039094};
    const expected = defaultExperienceReference();
    const priorNumbers = {rankBonus:66000000,superChance:260,ultraChance:450,rankFlat:168.35401505320328,
      rankMultiplier:1,modeledSuperChance:218.67725167257814,modeledUltraChance:487.46028596043004};
    const previousSkillNumbers = {...priorNumbers,modeledSuperChance:270.27725167257813};
    const matches = numbers => Object.entries(numbers).every(([key,value])=>Math.abs(reference[key]-value)<1e-9);
    const original = reference.label===oldLabel && reference.styleId==='expFactory' && matches(oldNumbers);
    const prior = (reference.label===expected.label || reference.label==='Archer 5,000 + Wizard/Viking · 10 Grand Masters · supports 15,000, event on, Veteran 100 stacks assumed') && reference.styleId==='grandMaster' && reference.grandMasterCount===10
      && (matches({...priorNumbers,rankFlat:175,modeledSuperChance:269,modeledUltraChance:510}) || matches(priorNumbers) || matches(previousSkillNumbers) || matches({...priorNumbers,modeledSuperChance:269.23725167257817}));
    if ((!original && !prior) || reference.levelerIndex!==1 || reference.attackerIndex!==1) return reference;
    const sameTeam = reference.team?.length===expected.team.length && reference.team.every((slot,i)=>{
      const other=expected.team[i];
      return slot.id===other.id && slot.tile===other.tile && slot.level===(i===1?(original?1500:5000):15000) && !slot.locked && !slot.combatStyle;
    });
    return sameTeam ? expected : reference;
  }
  // Steam build 27529388 rolls Super → Ultra → Divine. Each success retains
  // the previous payout. A tier's own excess chance improves that tier only.
  // Keep the original unit (a guaranteed, unboosted Ultra) for comparisons.
  function experienceRollPayout(totalSuperChance,totalUltraChance,superAmount=1,ultraAmount=1,rate=5,baseOverflow=0,details=false,totalDivineChance=0,divineAmount=1) {
    totalSuperChance=Math.max(0,totalSuperChance);
    totalUltraChance=Math.max(0,totalUltraChance);
    totalDivineChance=Math.max(0,totalDivineChance);
    const superProc=Math.min(1,totalSuperChance/100), ultraProc=Math.min(1,totalUltraChance/100), divineProc=Math.min(1,totalDivineChance/100);
    const normalProbability=1-superProc, superProbability=superProc*(1-ultraProc);
    const ultraProbability=superProc*ultraProc*(1-divineProc), divineProbability=superProc*ultraProc*divineProc;
    const superExcess=Math.max(0,totalSuperChance-100), ultraExcess=Math.max(0,totalUltraChance-100), divineExcess=Math.max(0,totalDivineChance-100);
    const superOverflowFactor=1+rate*superExcess/100, ultraOverflowFactor=1+rate*ultraExcess/100, divineOverflowFactor=1+rate*divineExcess/100;
    const extraOverflowFactor=1+baseOverflow/100;
    const superBase=3*superAmount, ultraBase=3*ultraAmount, divineBase=3*divineAmount;
    const expectedRollFactor=extraOverflowFactor*(normalProbability+superBase*superOverflowFactor*
      (superProbability+ultraBase*ultraOverflowFactor*(ultraProbability+divineProbability*divineBase*divineOverflowFactor)))/9;
    if (!details) return expectedRollFactor;
    const beforeOverflowRollFactor=(normalProbability+superBase*(superProbability+ultraBase*(ultraProbability+divineProbability*divineBase)))/9;
    const overflowFactor=beforeOverflowRollFactor>0?expectedRollFactor/beforeOverflowRollFactor:1;
    return {totalSuperChance,totalUltraChance,totalDivineChance,normalProbability,superProbability,ultraProbability,divineProbability,
      superOverflowFactor,ultraOverflowFactor,divineOverflowFactor,extraOverflowFactor,expectedRollFactor,beforeOverflowRollFactor,
      superAmountFactor:superAmount,ultraAmountFactor:ultraAmount,divineAmountFactor:divineAmount,
      overflowFactor,excessPoints:superExcess+ultraExcess+divineExcess,belowCap:totalSuperChance<100 || totalUltraChance<100 || totalDivineChance<100};
  }
  // Each cast gives one active interval. Only a missed reset incurs the
  // ordinary gap, so average cycle lengths before taking the active fraction.
  function traineeUptime(s,teamPoints,details=false) {
    if(!details && !s.experienceTrainee) return 0;
    const chance=Math.min(1,(s.experienceInstantSpellChance+teamPoints)/100);
    const duration=s.experienceTraineeDuration;
    const gap=Math.max(0,s.experienceTraineeCooldown-(s.experienceTraineeOverlap?duration:0));
    const uptime=s.experienceTrainee && duration>0 ? duration/(duration+(1-chance)*gap+chance*Math.min(.01,gap)) : 0;
    return details ? {enabled:s.experienceTrainee,chance,uptime,gap,duration,teamPoints,accountPoints:s.experienceInstantSpellChance} : uptime;
  }
  function experienceChanceFor(superAdded,ultraAdded,s,superAmount=1,ultraAmount=1,details=false,divineAdded=0,divineAmount=1,uptime=0) {
    const ref=s.experienceReference, account=s.accountExperience;
    const superTotal=ref?ref.superChance+(superAdded-ref.modeledSuperChance):(account?.superChance??100)+superAdded;
    const ultraTotal=ref?ref.ultraChance+(ultraAdded-ref.modeledUltraChance):(account?.ultraChance??100)+ultraAdded;
    const divineTotal=ref?ref.divineChance+(divineAdded-ref.modeledDivineChance):(account?.divineChance??0)+divineAdded;
    superAmount*=account?.superAmount??1;
    ultraAmount*=account?.ultraAmount??1;
    divineAmount*=account?.divineAmount??1;
    const off=experienceRollPayout(superTotal,ultraTotal,superAmount,ultraAmount,s.overflowRate,s.baseOverflow,details,divineTotal,divineAmount);
    if(!uptime) return off;
    // Level 25 Trainee. Roll each state separately across caps and overflow,
    // then multiply only the active kill reward by 1 + 375%.
    const on=experienceRollPayout(superTotal+25,ultraTotal+10,superAmount,ultraAmount,s.overflowRate,s.baseOverflow,details,divineTotal,divineAmount);
    if(!details) return off*(1-uptime)+on*4.75*uptime;
    const activeRollFactor=on.expectedRollFactor*4.75;
    const expectedRollFactor=off.expectedRollFactor*(1-uptime)+activeRollFactor*uptime;
    const beforeOverflowRollFactor=off.beforeOverflowRollFactor*(1-uptime)+on.beforeOverflowRollFactor*4.75*uptime;
    return {...off,inactiveRollFactor:off.expectedRollFactor,activeRollFactor,traineeRoll:on,
      expectedRollFactor,beforeOverflowRollFactor,overflowFactor:beforeOverflowRollFactor>0?expectedRollFactor/beforeOverflowRollFactor:1};
  }
  function experienceBaselineOverflow(s) {
    const account=s.accountExperience;
    return experienceRollPayout(s.experienceReference?.superChance??account?.superChance??100,
      s.experienceReference?.ultraChance??account?.ultraChance??100,
      account?.superAmount??1,account?.ultraAmount??1,s.overflowRate,s.baseOverflow,true,
      s.experienceReference?.divineChance??account?.divineChance??0,account?.divineAmount??1).overflowFactor;
  }
  // Hero progression and combat style belong to the hero identity, while the
  // selected recipient, placements and locks still belong to individual slots.
  function syncLevelingCopies(team,leveler) {
    if (leveler === null || !team[leveler]) return team;
    const target = team[leveler];
    for (const slot of team) if (slot.id === target.id) slot.level = target.level;
    return team;
  }
  function evaluate(rawTeam, input = {}, compact = false) {
    const team = cleanTeam(rawTeam), s = settingsFor(input);
    const leveler = selectedIndex(team,s.experienceLeveler);
    if (leveler === null) return evaluateStyle(team,s,compact,null,null);
    if (s.experienceLevelerRank == null) syncLevelingCopies(team,leveler);
    normalizeSupportCombatStyles(team,leveler,s);
    const styles = allowedExperienceStyles(s.experienceLevelerRank ?? team[leveler].level,s.experienceStyle);
    let best;
    for (const style of styles) {
      const result = evaluateStyle(team,s,compact,leveler,style);
      if (!best || result.metrics.experience > best.metrics.experience) best = result;
    }
    return best;
  }
  function evaluateStyle(team,s,compact,leveler,levelerStyle) {
    const rosterCounts = countsFor(team);
    const levelerId = leveler === null ? null : team[leveler].id;
    const levelerCount = rosterCounts[levelerId] || 0;
    const allGrandMasters = levelerStyle?.id==='grandMaster';
    const supportContext=leveler===null?null:supportCombatContext(team,s,leveler);
    const styleOrder=leveler===null || allGrandMasters ? null :
      team.map(slot=>slot.id===levelerId ? levelerStyle.id : supportContext.stylesById[slot.id]);
    const style = styleFor(s, allGrandMasters||leveler===null?team.length:supportContext.gmCount,
      allGrandMasters?null:levelerStyle,allGrandMasters?0:levelerCount,allGrandMasters?{}:supportContext?.counts,styleOrder), map=s.map;
    const slotScales=team.map(slot=>scalesFor(slot,style,map,s,true));
    const tier = leveler === null ? s.maxTier : levelerTier(s.experienceLevelerRank ?? team[leveler].level,s.maxTier);
    const permanentCounts=usesPermanentXpRanks(s) ? xpEligibleCounts(team,levelerId,s) : null;
    const upperTierCounts = {...rosterCounts};
    if (leveler !== null) upperTierCounts[levelerId] = 0;
    const global = {synergy: {}, milestone: {}, style: {}, map:{}, placement:{}, skill:{}, ascension:{}, rank:{}, total: {}};
    const locals = team.map(() => ({synergy: {}, milestone: {}, style: {}, map:{}, placement:{}, skill:{}, ascension:{}, rank:{}}));
    const effects = [], counts = {synergies: 0, milestones: 0, styles: 0, maps:0, placements:0, skills:0, ascensions:0, ranks:0};
    const lineupPower=s.experienceSkillPowerMode==='lineup' && s.experienceSkills;
    const personalPower=team.map(()=>0);
    let globalPower=0;
    function add(slot, index, hero, effect, kind) {
      const type = canonicalType(effect.type, s);
      const scales=slotScales[index];
      let value = kind === 'synergy' ? synergyValue(type,effect.value,effect.tier,scales)
        : kind === 'milestone' ? milestoneValue(type,effect.value,scales) : effect.value;
      let xpSkillPower;
      if (lineupPower && type==='Skill Power' && (kind==='milestone'||kind==='synergy')) {
        xpSkillPower=gameUpgradeValue(effect.value,kind==='synergy'?effect.tier:null,scales.xp);
        if(leveler!==null) value=xpSkillPower;
        if(effect.global) globalPower+=xpSkillPower; else personalPower[index]+=xpSkillPower;
      }
      apply(effect.global ? global[kind] : locals[index][kind], type, value, effect.multiplier);
      counts[{synergy:'synergies',milestone:'milestones',style:'styles',map:'maps',placement:'placements',skill:'skills',ascension:'ascensions',rank:'ranks'}[kind]]++;
      if (!compact) effects.push({...effect, ownerId: slot.id, ownerIndex: index, ownerName: hero.name,
        kind, type, rawType: effect.type, baseValue: effect.value, value,...(xpSkillPower!==undefined?{xpSkillPower}:{}),
        partnersNeeded: kind === 'synergy' ? synergyPartnersNeeded(slot.id,effect,s) : undefined});
    }
    for(const effect of map.effects) add({id:null},null,map,
      {...effect,global:true,source:'User-provided '+map.name+' screenshot'},'map');
    const placementValues = {killGold:s.map.goldKillGoldTile, damage:s.map.damageTile, experience:s.map.experienceTile,
      milestone:leveler===null?map.milestoneTilePercent:s.map.experienceMilestoneTilePercent,
      synergy:leveler===null?map.synergyTilePercent:s.map.experienceSynergyTilePercent,
      skill:leveler===null?map.skillTilePercent:s.map.damageSkillTileBoost};
    team.forEach((slot, index) => {
      const hero = heroMap.get(slot.id);
      for(const effect of ascensionEffectsFor(slot.id,s)) add(slot,index,hero,effect,'ascension');
      const critAmounts=s.damageCritAmounts?.[slot.id], goldAmounts=s.goldGameProfile?.heroAmounts?.[slot.id];
      if (critAmounts || goldAmounts) for (const [type,multiplier] of [
        ['Crit Damage',critAmounts?.normal],['Super Crit Damage',critAmounts?.super],['Ultra Crit Damage',critAmounts?.ultra],
        ['Super Gold Amount',goldAmounts?.super],['Ultra Gold Amount',goldAmounts?.ultra]
      ]) {
        if (multiplier>1) add(slot,index,hero,{type,multiplier,value:(multiplier-1)*100,global:false,source:'Personal amount from saved ranks'},'rank');
      }
      const energy=s.accountEnergy?.heroAttributes[slot.id];
      if (energy) for (const [type,value] of [['Energy Income',energy.income],['Super Energy Chance',energy.superChance],['Super Energy Amount',2*energy.superAmount]]) {
        if (value) add(slot,index,hero,{type,value,global:true,source:'Energy attributes from saved hero ranks'},'rank');
      }
      if (s.damageCritRanks) heroCritChances(slot.id,s.damageCritRanks).forEach((value,tier)=>{
        if (value) add(slot,index,hero,{type:chances.damage[tier],value,global:false,source:'Hero base and saved personal crit ranks'},'rank');
      });
      const attributes = experienceAttributeBonuses(slot,levelerId,s);
      if (attributes) {
        for (const [type,value,global] of [['Rank Exp',attributes.personalRank,false],['Rank Exp',attributes.globalRank,true],
          ['Boss Exp',attributes.bossExp,false],['Super Exp Chance',attributes.superChance,true],['Super Exp Amount',attributes.superAmount,true]]) {
          if (value) add(slot,index,hero,{type,value,global,source:'Saved '+type+' rank attribute'},'rank');
        }
      }
      s.goldGameProfile?.heroChances[slot.id]?.forEach((value, tier) => {
        if (value) add(slot,index,hero,{type:chances.gold[tier],value,global:false,source:'Personal Gold chance from the saved hero ranks'},'rank');
      });
      if(s.map.enabled && slot.tile!=='normal') add(slot,index,hero,{
        type:{milestone:'Milestone Bonus',synergy:'Synergy Bonus',skill:'Skill Power (tile)',killGold:'Kill Gold',damage:'Damage',experience:'Own Kill Exp Multiplier'}[slot.tile],
        value:placementValues[slot.tile],
        global:false,source:slot.tile==='experience'?'User-tested XP tile on the killer. Veteran shares the boosted kill reward.':map.name+' placement'
      },'placement');
      const supportStyleId=allGrandMasters?'grandMaster':supportContext?.stylesById[slot.id]||'grandMaster';
      const combatStyle = slot.id === levelerId ? levelerStyle : supportStyleId==='grandMaster'
        ? s.grandMaster ? {name:'Grand Master',effects:grandMasterEffects} : null
        : experienceStyles.find(style=>style.id===supportStyleId);
      if (combatStyle) for (const effect of combatStyle.effects) add(slot,index,hero,
        {...effect,styleName:combatStyle.name,source:'User-provided combat style screenshot'},'style');
      const rank=xpPermanentRank(slot,levelerId,s);
      if (leveler !== null && !s.accountExperience && rank >= 1000) add(slot,index,hero,
        {type:'Boss Exp',value:100,global:false,level:1000,source:'Personal level 1,000 boss-kill bonus'},'skill');
      const boughtLevel=xpMilestoneLevel(slot,levelerId,s,rank);
      for (const m of hero.milestones) if (m.level <= boughtLevel) add(slot, index, hero, m, 'milestone');
      for (const synergy of hero.synergies) {
        if (synergy.tier > s.maxTier || (slot.id === levelerId && synergy.tier > tier)) continue;
        if (permanentCounts && rank<experienceTierLevels[synergy.tier-1]) continue;
        const eligible = permanentCounts?.[synergy.tier-1] ?? (synergy.tier > tier ? upperTierCounts : rosterCounts);
        if (synergyActive(slot.id,synergy,eligible,s)) add(slot,index,hero,synergy,'synergy');
      }
      // Personal Super and Ultra Gold amounts also receive a bonus for the
      // attacker's own excess chance, before the total chance roll (cl.bma/bmc).
      for (const tier of ['Super','Ultra']) {
        const chance=tier+' Gold Chance';
        const personal=Object.values(locals[index]).reduce((sum,source)=>sum+(source[chance]||0),0);
        if (personal>100) add(slot,index,hero,{type:tier+' Gold Amount',value:(personal-100)*s.overflowRate,
          global:false,personalOverflow:true,source:'Personal Gold chance above 100%'},'rank');
      }
    });
    if (style.count || levelerStyle) {
      // Milestone and synergy strength have independent Grand Master stacking rules.
      global.style['Milestone Bonus'] = style.bonusScale;
      global.style['Synergy Bonus'] = style.synergyBonusScale;
    }
    const owners=lineupPower?lineupSkillOwners(team,s,globalPower,personalPower,style.count,
      levelerStyle?.id==='commander'?2*levelerCount:0,true):null;
    const experienceSkills=experienceSkillsForSettings(team,s,true,owners,style.count), veteran=experienceSkills.veteran;
    for(const skill of experienceSkills.skills) for(const effect of skill.effects) {
      if(effect.value) add(team[skill.ownerIndex],skill.ownerIndex,heroMap.get(skill.id),{
        ...effect,global:true,source:lineupPower?'XP skill from its strongest qualifying provider and current lineup':'Captured XP skill without a tile; one provider per named skill; placement boost applied once',
        skillId:skill.id,skillName:skill.skillName
      },'skill');
    }
    const goldSkills=goldSkillsFor(team,s);
    for(const skill of goldSkills.skills) for(const [key,type] of [['killGold','Kill Gold'],['superGoldChance','Super Gold Chance'],['superGoldAmount','Super Gold Amount']]) {
      if(!skill[key]) continue;
      add(team[skill.ownerIndex],skill.ownerIndex,heroMap.get(skill.id),{
        type,value:skill[key],global:true,source:'Captured active skill bonus with the owner’s skill tile applied once',
        skillId:skill.id,tileBoost:skill.tileBoost
      },'skill');
    }
    const damageSupportSkills=damageSupportsFor(team,s);
    for(const skill of damageSupportSkills.skills) for(const effect of [...skill.activeEffects,...skill.masteryEffects]) add(team[skill.ownerIndex],skill.ownerIndex,heroMap.get(skill.id),{
      ...effect,source:'Captured global Damage support; first deployed copy only; placement boost applied once',
      skillId:skill.id,skillName:skill.skillName,tileBoost:effect.stage==='mastery'?skill.masteryTileBoost:skill.tileBoost
    },'skill');
    const damageSkills=team.map(slot=>damageSkillFor(slot,s));
    const warlock=damageWarlockActive(s,team);
    damageSkills.forEach((skill,index)=>{
      for(const effect of [...skill.activeEffects,...skill.masteryEffects]) add(team[index],index,heroMap.get(team[index].id),{
        ...effect,source:'User-captured attacker skill during its active window; placement boost applied once',
        skillId:skill.id,skillName:skill.name,tileBoost:effect.stage==='mastery'?skill.masteryTileBoost:skill.tileBoost
      },'skill');
    });
    const passiveGlobal = [global.synergy,global.milestone,global.style,global.map,global.placement,global.ascension,global.rank].reduce(merge,{});
    global.total = merge(passiveGlobal,global.skill);
    const trainee=traineeUptime(s,(global.total['Instant Trainee']||0)+(global.total['Instant Spell']||0),true);
    const passiveGlobalKillGold=passiveGlobal['Kill Gold']??1;
    const heroes = team.map((slot, index) => {
      const passiveLocal=Object.entries(locals[index]).filter(([kind])=>kind!=='skill').map(([,bucket])=>bucket).reduce(merge,{});
      const passiveBonuses=merge(global.total,passiveLocal);
      const passiveScore=metricsFor(passiveBonuses,s).damage;
      const local = Object.values(locals[index]).reduce(merge,{});
      const bonuses = merge(global.total, local);
      // Show tile strength relative to the shared combat style multiplier.
      if(s.map.enabled && slot.tile==='milestone') bonuses['Milestone Bonus']=style.bonusScale*(1+placementValues.milestone/100);
      if(s.map.enabled && slot.tile==='synergy') bonuses['Synergy Bonus']=style.synergyBonusScale*(1+placementValues.synergy/100);
      const overflow = overflowFor(bonuses, s, damageSkills[index].chanceRolls);
      const metrics=metricsFor(bonuses,s,leveler===null && !s.accountExperience?100:s.experienceBaseRankXp,
        leveler===null?null:s.experienceReference,damageSkills[index].chanceRolls);
      if(damageSkills[index].castFactor!==undefined) metrics.damage*=damageCastMultiplier(damageSkills[index],
        bonuses['Attack Speed']??1,(bonuses['Triple Shot Damage']??1)*singleTargetSplash(bonuses['Splash Damage']),warlock,true);
      if (leveler !== null) metrics.experience *= bonuses['Boss Exp'] ?? 1;
      const tileFactor=experienceTileFactor(slot,s);
      metrics.experience*=tileFactor;
      const experienceKillScore=metrics.experience;
      const mimic=s.goldMimicFarming ? mimicKillPayout(s,bonuses['Kill Gold']??1,bonuses['Boss Gold']??1,
        bonuses['Super Gold Amount']??1,bonuses['Ultra Gold Amount']??1,
        bonuses['Super Gold Chance']??0,bonuses['Ultra Gold Chance']??0,bonuses['Divine Gold Chance']??0,bonuses['Divine Gold Amount']??1,true) : null;
      const goldSkill=goldSkillFor(slot,s,passiveGlobalKillGold*(passiveLocal['Kill Gold']??1),metrics.gold,mimic);
      metrics.gold=goldSkill.totalScore;
      const damageSkill={...damageSkills[index],passiveScore,activeScore:metrics.damage,score:metrics.damage};
      return {id: slot.id, index, name: heroMap.get(slot.id).name, level: slot.level, tile:slot.tile, bonuses,
        effectiveScales:slotScales[index],
        local: locals[index], overflow, metrics, damageSkill, goldSkill, experienceKillScore, experienceTileFactor:tileFactor};
    });
    const metrics = {energy: 0, powerMageEnergy: 0, gold: 0, experience: 0, damage: 0};
    for (const h of heroes) for (const key of Object.keys(metrics)) metrics[key] += h.metrics[key] / heroes.length;
    let experiencePlan = null;
    if (leveler !== null) {
      const fixed = preferredExperienceAttacker(team,leveler,s.experienceAttacker);
      let attacker = fixed ?? leveler;
      const pool=s.experienceSkillPowerMode==='lineup',recipientCopies=pool?levelerCount:1;
      const direct=index=>pool?heroes[index].id===levelerId:index===leveler;
      const factor=index=>recipientFactor(direct(index),veteran.chance,recipientCopies);
      const payout = index => heroes[index].experienceKillScore*factor(index);
      if (fixed === null && (veteran.chance > 0 || pool)) {
        for (const h of heroes) if (payout(h.index)>payout(attacker)) attacker=h.index;
      }
      const shared = !direct(attacker), killScore = heroes[attacker].experienceKillScore;
      experiencePlan = {levelerIndex:leveler,levelerCount,recipientCopies,sharedRankPool:pool,recipientFactor:factor(attacker),attackerIndex:attacker,styleId:levelerStyle.id,shared,tier,
        trainee,grandMasterCount:style.count,masteryScale:experienceSkills.masteryScale,
        milestoneLevel:xpMilestoneLevel(team[leveler],levelerId,s,team[leveler].level),
        baseRankXp:s.experienceBaseRankXp,baseOverflow:s.baseOverflow,overflowRate:s.overflowRate,
        reference:s.experienceReference,accountExperience:s.accountExperience,baselineOverflowFactor:experienceBaselineOverflow(s),
        veteranIndex:veteran.index,shareChance:veteran.chance,killScore,attackerTileFactor:heroes[attacker].experienceTileFactor,score:payout(attacker),
        supportStyles:allGrandMasters?Object.fromEntries(Object.keys(supportContext.stylesById).map(id=>[id,'grandMaster'])):supportContext.stylesById};
    }
    const attackerIndex = experiencePlan?.attackerIndex ?? scoredIndex(heroes, s.damageHero, 'damage');
    const goldIndex = experiencePlan?.attackerIndex ?? scoredIndex(heroes, s.goldHero, 'gold');
    const experienceIndex = experiencePlan?.attackerIndex ?? selectedIndex(heroes, s.experienceHero);
    if (attackerIndex !== null) metrics.damage = heroes[attackerIndex].metrics.damage;
    if (goldIndex !== null) metrics.gold = heroes[goldIndex].metrics.gold;
    if (experienceIndex !== null) metrics.experience = experiencePlan?.score ?? heroes[experienceIndex].metrics.experience;
    const tagCasters={};
    for(const [focus,tag] of Object.entries(tagFocuses)) {
      tagCasters[focus]=strongestTagCaster(heroes,tag,s,global,style);
      metrics[focus]=tagCasters[focus]?.score??0;
    }
    return {metrics, global, heroes, effects, counts, style, map, tagCasters, goldSkills, experienceSkills, damageSupportSkills, damageSkills:heroes.map(hero=>hero.damageSkill), attackerIndex, goldIndex, experienceIndex, experiencePlan, overflow: overflowFor(global.total, s)};
  }

  // Compare kills on the same boss with the evaluated lineup, placements and
  // leveler style. Reuse the attacker's actual payout before applying Exp Share.
  function compareExperienceAttackers(evaluation) {
    const {experiencePlan:plan,global,heroes,effects} = evaluation;
    if (!plan) return null;
    const isChance = type => chances.experience.includes(type);
    const personal = heroes.map(() => ({bossSources:[],chanceSources:[]}));
    for (const effect of effects) {
      if (effect.global || (effect.type !== 'Boss Exp' && !isChance(effect.type))) continue;
      const {kind,type,value,styleName,level,tier,source} = effect;
      const sources = type === 'Boss Exp' ? personal[effect.ownerIndex].bossSources : personal[effect.ownerIndex].chanceSources;
      sources.push({kind,type,value,styleName,level,tier,source});
    }
    const globalBossFactor = global.total['Boss Exp'] ?? 1;
    const globalDivineChance = global.total['Divine Exp Chance'] || 0;
    const globalSuperChance = global.total['Super Exp Chance'] || 0, globalUltraChance = global.total['Ultra Exp Chance'] || 0;
    const rows = heroes.map(hero => {
      const {index,id,name,level,bonuses} = hero, shared = plan.sharedRankPool?id!==heroes[plan.levelerIndex].id:index!==plan.levelerIndex;
      const rankFactor = experienceRankFactor(bonuses,plan.baseRankXp,plan.reference);
      const bossFactor = bonuses['Boss Exp'] ?? 1, superAmountFactor = bonuses['Super Exp Amount'] ?? 1;
      const ultraAmountFactor = bonuses['Ultra Exp Amount'] ?? 1;
      const rewardFactor = bonuses['Exp Reward Multiplier'] ?? 1;
      const divineChance = bonuses['Divine Exp Chance'] || 0;
      const superChance = bonuses['Super Exp Chance'] || 0, ultraChance = bonuses['Ultra Exp Chance'] || 0;
      const chance = experienceChanceFor(superChance,ultraChance,{...plan,experienceReference:plan.reference},
        superAmountFactor,ultraAmountFactor,true,divineChance,bonuses['Divine Exp Amount']??1,plan.trainee?.uptime);
      const killScore = hero.experienceKillScore;
      const attackerTileFactor=hero.experienceTileFactor;
      const factor=recipientFactor(!shared,plan.shareChance,plan.recipientCopies);
      return {index,id,name,level,shared,eligible:!shared || plan.shareChance>0,killScore,recipientFactor:factor,recipientCopies:plan.recipientCopies,
        score:killScore*factor,attackerTileFactor,rankFactor,bossFactor,superAmountFactor:superAmountFactor*(plan.accountExperience?.superAmount??1),
        ultraAmountFactor:ultraAmountFactor*(plan.accountExperience?.ultraAmount??1),rewardFactor,
        beforeSpillover:rankFactor*bossFactor*chance.beforeOverflowRollFactor*rewardFactor*attackerTileFactor,
        ...chance,personalBossFactor:bossFactor/globalBossFactor,superChance,ultraChance,
        divineChance,personalDivineChance:divineChance-globalDivineChance,personalSuperChance:superChance-globalSuperChance,personalUltraChance:ultraChance-globalUltraChance,...personal[index]};
    });
    return {levelerIndex:plan.levelerIndex,selectedIndex:plan.attackerIndex,styleId:plan.styleId,shareChance:plan.shareChance,
      baseOverflow:plan.baseOverflow,overflowRate:plan.overflowRate,reference:plan.reference,baselineOverflowFactor:plan.baselineOverflowFactor,
      globalBossFactor,globalSuperChance,globalUltraChance,globalDivineChance,rows};
  }

  // Super and Ultra amounts affect different branches of the boss XP roll.
  function xpChannel(type) {
    if (type === 'Rank Exp') return 0;
    if (type === 'Super Exp Chance') return 2;
    if (type === 'Ultra Exp Chance') return 3;
    if (type === 'Super Exp Amount') return 5;
    if (type === 'Ultra Exp Amount') return 6;
    if (type === 'Divine Exp Chance') return 7;
    if (type === 'Divine Exp Amount') return 8;
    if (type === 'Instant Trainee' || type === 'Instant Spell') return 9;
    if (['Boss Exp','Rank Exp Multiplier','Exp Reward Multiplier'].includes(type)) return 1;
    return -1;
  }
  function accumulateXp(bucket,channel,value) {
    if (channel === 1 || channel === 5 || channel === 6 || channel === 8) bucket[channel] *= 1+value/100;
    else bucket[channel] += value;
  }
  function makeLevelingScorer(s,leveler) {
    s={...s,experienceLeveler:leveler};
    const pooled=s.experienceSkillPowerMode==='lineup', dynamic=pooled && s.experienceSkills;
    const map = s.map;
    const reference = s.experienceReference, observedRank = reference ? 100+reference.rankBonus : 0;
    const records = new Map(DATA.heroes.map(hero => {
      const prepare = records => records.map(effect => ({...effect,channel:dynamic&&effect.type==='Skill Power'?4:xpChannel(canonicalType(effect.type,s))}))
        .filter(effect => effect.channel >= 0);
      return [hero.id,{milestones:prepare(hero.milestones),synergies:prepare(hero.synergies.filter(effect => effect.tier <= s.maxTier)),
        rankExpFactor:ascensionFactors(hero.id,s).globalRankExp}];
    }));
    let previousLevel = -1, previousSize = -1, previousLevelerId, tier, profilesByCount, previousIds, activeLinks;

    function compileStyle(style,size,levelerId,level,levelerCount,supportContext,styleOrder) {
      const strength = styleFor(s,supportContext.gmCount,style,levelerCount,supportContext.counts,
        styleOrder.map(id=>id ?? style.id));
      const supportRankFactor=(map.bonuses['Rank Exp Multiplier']??1)*Math.pow(1.05,supportContext.counts.tycoon)*Math.pow(1.12,supportContext.counts.magnate);
      const profilesBySlot = Array.from({length:size},() => new Map());
      function slotProfile(slot,index) {
        const isLeveling = slot.id === levelerId, effectiveLevel = xpMilestoneLevel(slot,levelerId,s,level);
        const cache = profilesBySlot[index];
        let byTile = cache.get(slot.id);
        if (!byTile) { byTile = Object.create(null); cache.set(slot.id,byTile); }
        const cached = byTile[slot.tile];
        if (cached && cached.level === effectiveLevel) return cached;
        const rank = isLeveling ? level : xpPermanentRank(slot,levelerId,s);
        const globals = [0,1,0,0,0,1,1,0,1,0], personal = [0,!s.accountExperience && rank>=1000?2:1,0,0,0,1,1,0,1,0];
        const scales = scalesFor(slot,strength,map,s,true), hero = records.get(slot.id);
        globals[1]=hero.rankExpFactor;
        const attributes = experienceAttributeBonuses(slot,levelerId,s,level);
        if (attributes) {
          globals[0] = attributes.globalRank;
          personal[0] = attributes.personalRank;
          personal[1] *= 1+attributes.bossExp/100;
          globals[2] = attributes.superChance;
          globals[5] = 1+attributes.superAmount/100;
        }
        for (const m of hero.milestones) if (m.level <= effectiveLevel) accumulateXp(m.global?globals:personal,m.channel,gameUpgradeValue(m.value,null,scales.xp));
        if (isLeveling) for (const effect of style.effects) {
          const channel = xpChannel(effect.type);
          if (channel !== -1) accumulateXp(effect.global?globals:personal,channel,effect.value);
        }
        const values = hero.synergies.map(effect => gameUpgradeValue(effect.value,effect.tier,scales.xp));
        const profile = {globals,personal,values,level:effectiveLevel};
        byTile[slot.tile] = profile;
        return profile;
      }
      const locals = Array.from({length:size},() => [0,1,0,0,0,1,1,0,1]), personalPower=Array(size).fill(0);
      return function scoreStyle(team,links,skills,fixed,placement) {
        const globals = [0,supportRankFactor,0,0,0,1,1,0,1,2*supportContext.counts.magnate];
        for (let i=0; i<team.length; i++) {
          const p = slotProfile(team[i],i), local = locals[i];
          globals[0] += p.globals[0]; globals[1] *= p.globals[1]; globals[2] += p.globals[2]; globals[3] += p.globals[3];
          local[0] = p.personal[0]; local[1] = p.personal[1]; local[2] = p.personal[2]; local[3] = p.personal[3];
          globals[4]+=p.globals[4]; local[4]=p.personal[4];
          globals[5]*=p.globals[5]; local[5]=p.personal[5];
          globals[6]*=p.globals[6]; local[6]=p.personal[6];
          globals[7]+=p.globals[7]; local[7]=p.personal[7];
          globals[9]+=p.globals[9];
          globals[8]*=p.globals[8]; local[8]=p.personal[8];
          for (const link of links[i]) accumulateXp(link.global?globals:local,link.channel,p.values[link.ordinal]);
          personalPower[i]=local[4];
        }
        if(dynamic) {
          const owners=lineupSkillOwners(team,s,globals[4],personalPower,strength.count,style.id==='commander'?2*levelerCount:0,false);
          skills=experienceSkillsForSettings(team,s,false,owners,strength.count);
        } else if(!skills) skills=experienceSkillsForSettings(team,s,false,null,strength.count);
        const uptime=traineeUptime(s,globals[9]);
        const veteran=skills.veteran;
        globals[1]*=skills.rewardFactor;
        globals[5]*=1+veteran.superAmount/100;
        globals[2]+=veteran.superChance;
        // Most attackers have the same global XP chances and amounts.
        // Reuse both Trainee states unless a personal tier bonus changes them.
        let best = 0, sharedTierPayout;
        for (let i=0; i<team.length; i++) {
          const direct=pooled?team[i].id===levelerId:i===leveler;
          if ((fixed !== null && i !== fixed) || (!direct && !veteran.chance)) continue;
          const local = locals[i];
          const common=!(local[2]||local[3]||local[7]) && local[5]===1 && local[6]===1 && local[8]===1;
          let tierPayout=common ? sharedTierPayout : undefined;
          if(tierPayout===undefined) {
            tierPayout=experienceChanceFor(globals[2]+local[2],globals[3]+local[3],s,globals[5]*local[5],globals[6]*local[6],false,globals[7]+local[7],globals[8]*local[8],uptime);
            if(common) sharedTierPayout=tierPayout;
          }
          const rank = reference ? Math.max(0,observedRank/reference.rankMultiplier+(globals[0]+local[0]-reference.rankFlat))/observedRank
            : 1+(globals[0]+local[0])/s.experienceBaseRankXp;
          // During a placement search the single XP tile can go to any free
          // slot. Only the killer's tile enters its payout, so these choices
          // share one pass over the roster, even with automatic attackers.
          const canPlace = placement && team[i].tile==='normal' && s.map.experienceTile>0;
          const tileFactor = canPlace ? 1+s.map.experienceTile/100 : experienceTileFactor(team[i],s);
          const score = rank*globals[1]*local[1]*tierPayout*tileFactor*recipientFactor(direct,veteran.chance,pooled?levelerCount:1);
          best = Math.max(best,score);
          if (placement && score>placement.score) {placement.score=score;placement.index=canPlace?i:null;}
        }
        return best;
      };
    }
    return function score(team,placement,permanentRank) {
      if (!team[leveler]) return 0;
      if (permanentRank!=null) s.experienceLevelerRank=permanentRank;
      const levelerId = team[leveler].id;
      const levelerCount = team.reduce((count,slot) => count + (slot.id === levelerId ? 1 : 0),0);
      const supportContext=supportCombatContext(team,s,leveler);
      const styleOrder=team.map(slot=>slot.id===levelerId?null:supportContext.stylesById[slot.id]);
      const profileKey=styleOrder.join(':');
      const level=s.experienceLevelerRank ?? team[leveler].level;
      if (previousLevel !== level || previousSize !== team.length || previousLevelerId !== levelerId) {
        previousLevel = level; previousSize = team.length;
        previousLevelerId = levelerId;
        tier = levelerTier(previousLevel,s.maxTier);
        profilesByCount = new Map();
        previousIds = null;
      }
      if (!profilesByCount.has(profileKey)) profilesByCount.set(profileKey,
        allowedExperienceStyles(previousLevel,s.experienceStyle).map(style => compileStyle(style,team.length,levelerId,previousLevel,levelerCount,supportContext,styleOrder)));
      const profiles = profilesByCount.get(profileKey);
      // Placement permutations preserve all partner requirements.
      if (!previousIds || team.some((slot,i) => slot.id !== previousIds[i].id ||
          (usesPermanentXpRanks(s) && slot.level!==previousIds[i].level))) {
        previousIds = team.map(slot => ({id:slot.id,level:slot.level}));
        const counts = countsFor(team), upperCounts = {...counts};
        const permanentCounts=usesPermanentXpRanks(s) ? xpEligibleCounts(team,levelerId,s) : null;
        upperCounts[levelerId] = 0;
        activeLinks = team.map((slot,i) => {
          const links = [];
          records.get(slot.id).synergies.forEach((effect,ordinal) => {
            if (slot.id === levelerId && effect.tier > tier) return;
            if (permanentCounts && xpPermanentRank(slot,levelerId,s,level)<experienceTierLevels[effect.tier-1]) return;
            const eligible=permanentCounts?.[effect.tier-1] ?? (effect.tier>tier?upperCounts:counts);
            if (synergyActive(slot.id,effect,eligible,s))
              links.push({ordinal,channel:effect.channel,global:effect.global});
          });
          return links;
        });
      }
      const skills = dynamic||s.experienceScaleMastery?null:experienceSkillsForSettings(team,s,false), fixed = preferredExperienceAttacker(team,leveler,s.experienceAttacker);
      let best = 0;
      for (const scoreStyle of profiles) best = Math.max(best,scoreStyle(team,activeLinks,skills,fixed,placement));
      return best;
    };
  }
  // A compiled objective uses only the focused stats; the formulas match evaluate.
  function makeScorer(settings, focus, template) {
    const s = settingsFor(settings);
    const leveler = selectedIndex(template,s.experienceLeveler);
    if (leveler !== null) return focus === 'experience' ? makeLevelingScorer(s,leveler) : team => evaluate(team,s,true).metrics[focus];
    const style = styleFor(s, template.length), map=s.map;
    const dynamic=focus==='experience' && s.experienceSkills && s.experienceSkillPowerMode==='lineup';
    const names = focus==='experience' ? [...focusStats.experience,'Rank Exp Multiplier','Exp Reward Multiplier','Instant Trainee','Instant Spell',
      ...(dynamic?['Skill Power']:[])] : focusStats[focus];
    const tag=tagFocuses[focus],tagId=tag?.heroId,basePower=tag?s[tag.baseSetting]:0;
    const grandMasterPower=tagId?1.05**style.count:1;
    const modes = names.map(n => statMode(n) === 'multiply');
    const base = modes.map(m => m ? 1 : 0);
    const mapBase = names.map((name,i) => map.bonuses[name] ?? base[i]);
    const globalFactorKey={damage:'globalDamage',gold:'globalKillGold',experience:'globalRankExp',energy:'globalEnergyIncome',powerMageEnergy:'globalEnergyIncome'}[focus];
    const prepared = DATA.heroes.map(hero => {
      const ascension=ascensionFactors(hero.id,s);
      return {id:hero.id, globalFactor:ascension[globalFactorKey]??1, personalFactor:focus==='gold'?ascension.killGold:focus==='damage'?ascension.damage:1,
        critChances:focus==='damage' && s.damageCritRanks?heroCritChances(hero.id,s.damageCritRanks):null,
        milestones:hero.milestones.map(m => ({...m,stat:names.indexOf(canonicalType(m.type,s))})).filter(m => m.stat>=0),
        synergies:hero.synergies.filter(e => e.tier<=s.maxTier).map(e => ({...e,stat:names.indexOf(canonicalType(e.type,s))})).filter(e => e.stat>=0)
      };
    });
    const preparedMap = new Map(prepared.map(h => [h.id, h]));
    const damageProfiles=new Map(DATA.heroes.map(hero=>[hero.id,{
      normal:compileDamageSkill(damageSkillFor({id:hero.id,tile:'normal'},s)),skill:compileDamageSkill(damageSkillFor({id:hero.id,tile:'skill'},s))
    }]));
    const supportProfiles=new Map(damageSupportDefinitions.map(def=>[def.id,{
      normal:compileDamageSkill(damageSupportFor({id:def.id,tile:'normal'},s)),skill:compileDamageSkill(damageSupportFor({id:def.id,tile:'skill'},s))
    }]));
    const crusaderMultipliers={normal:crusaderAttackMultiplier({id:'crusader',tile:'normal'},s),skill:crusaderAttackMultiplier({id:'crusader',tile:'skill'},s)};
    return function score(team,placement) {
      const activeSynergy = teamSynergyCheck(team,s), globals = mapBase.slice(), locals = team.map(() => base.slice());
      let goldSupportMultiplier=1, globalAscensionFactor=1;
      if (s.grandMaster) {
        if (focus === 'damage' || focus === 'gold') globals[0] *= Math.pow(2.5,team.length);
        if (focus === 'damage') for (const local of locals) local[1] = 0.1;
      }
      if(focus==='damage') {
        const seen=new Set();
        for(const slot of team) {
          if(seen.has(slot.id)) continue;
          seen.add(slot.id);
          const profile=supportProfiles.get(slot.id)?.[slot.tile==='skill'?'skill':'normal'];
          if(profile) applyDamageSupportProfile(globals,profile);
        }
      }
      if(focus==='gold') {
        const skills=goldSkillsFor(team,s);
        goldSupportMultiplier=skills.killGoldMultiplier;
        globals[0]*=skills.killGoldMultiplier;
        globals[1]*=skills.superGoldAmountMultiplier;
        globals[4]+=skills.superGoldChance;
      }
      const applyFast = (effect, i, value=effect.value) => {
        const b = effect.global ? globals : locals[i], k = effect.stat;
        if (modes[k]) b[k] *= 1 + value / 100; else b[k] += value;
      };
      for (let i = 0; i < team.length; i++) {
        const hero = preparedMap.get(team[i].id);
        globalAscensionFactor*=hero.globalFactor;
        if(focus==='gold'||focus==='damage') locals[i][0]*=hero.personalFactor;
        if (hero.critChances) hero.critChances.forEach((value,k)=>{locals[i][damageChanceStart+k]+=value;});
        if (focus==='damage' && s.damageCritAmounts?.[hero.id]) {
          const amounts=s.damageCritAmounts[hero.id];
          locals[i][2]*=amounts.normal;
          locals[i][3]*=amounts.super;
          locals[i][4]*=amounts.ultra;
        }
        if (focus === 'gold' && s.goldGameProfile) {
          const amounts=s.goldGameProfile.heroAmounts?.[hero.id];
          if (amounts) {locals[i][1]*=amounts.super;locals[i][2]*=amounts.ultra;}
          const personal = s.goldGameProfile.heroChances[hero.id];
          if (personal) { locals[i][4] += personal[0]; locals[i][5] += personal[1]; }
        }
        if ((focus==='energy'||focus==='powerMageEnergy') && s.accountEnergy) {
          const attrs=s.accountEnergy.heroAttributes[hero.id];
          if (attrs) {
            globals[0]+=attrs.income;
            globals[1]*=1+attrs.superAmount*0.02;
            globals[focus==='energy'?3:4]+=attrs.superChance;
          }
        }
        if (focus === 'experience' && s.accountExperience) {
          const attributes = experienceAttributeBonuses(team[i],null,s);
          if (attributes) {
            globals[0] += attributes.globalRank;
            locals[i][0] += attributes.personalRank;
            globals[3] += attributes.superChance;
            globals[1] *= 1+attributes.superAmount/100;
          }
        }
        if(focus==='gold'&&map.enabled&&team[i].tile==='killGold') locals[i][0]*=1+s.map.goldKillGoldTile/100;
        if(focus==='damage'&&map.enabled&&team[i].tile==='damage') locals[i][0]*=1+s.map.damageTile/100;
        const scales=scalesFor(team[i],style,map,s,focus==='experience');
        for (const m of hero.milestones) if (m.level <= team[i].level) applyFast(m, i,
          dynamic && names[m.stat]==='Skill Power'?gameUpgradeValue(m.value,null,scales.xp):milestoneValue(names[m.stat],m.value,scales));
        for (const e of hero.synergies) if (activeSynergy(team[i],e)) applyFast(e, i,
          dynamic && names[e.stat]==='Skill Power'?gameUpgradeValue(e.value,e.tier,scales.xp):synergyValue(names[e.stat],e.value,e.tier,scales));
      }
      let xpSkills=null;
      if(focus==='experience') {
        const powerIndex=names.length-1;
        const owners=dynamic?lineupSkillOwners(team,s,globals[powerIndex],locals.map(b=>b[powerIndex]),style.count,0,false):null;
        xpSkills=experienceSkillsForSettings(team,s,false,owners,style.count);
        globals[1]*=1+xpSkills.veteran.superAmount/100;
        globals[3]+=xpSkills.veteran.superChance;
      }
      if(tagId) {
        let strongest=0;
        for(const [i,slot] of team.entries()) if(slot.id===tagId) {
          const tileFactor=map.enabled&&slot.tile==='skill'?1+map.skillTilePercent/100:1;
          strongest=Math.max(strongest,effectiveSkillPower(basePower,globals[0]+locals[i][0],grandMasterPower,tileFactor));
        }
        return strongest;
      }
      let sum = 0, best = -Infinity, tileGain = 0;
      const chooseAttacker = (focus === 'damage' || focus === 'gold') && focusTarget(s, focus) === 'best';
      const carry = selectedIndex(team, focusTarget(s, focus));
      for (let i = 0; i < team.length; i++) {
        if (carry !== null && i !== carry) continue;
        const b = globals.map((v,k) => modes[k] ? v * locals[i][k] : v + locals[i][k]);
        const damageProfile=focus==='damage'?damageProfiles.get(team[i].id)[team[i].tile==='skill'?'skill':'normal']:null;
        if(damageProfile) {
          const splash=singleTargetSplash(b[splashStat]+damageProfile.splashPercent);
          b[0]*=damageProfile.baseFactor*splash;
          for (let k=0;k<4;k++) b[2+k]*=damageProfile.amounts[k];
          if(damageProfile.castFactor!==undefined) b[0]*=damageCastMultiplier(damageProfile,b[speedStat],b[volleyStat]*splash,damageWarlockActive(s,team));
          chances.damage.forEach((type,k)=>{b[damageChanceStart+k]+=damageProfile.chanceByType[type]||0;});
        }
        let total;
        if (focus==='damage') {
          total=b[0]*b[speedStat]*b[6]*b[volleyStat]*damageRoll(b.slice(damageChanceStart),b.slice(2,6),s,damageProfile.chanceRolls);
        } else if (focus==='gold') {
          b[1]*=1+Math.max(0,locals[i][4]-100)*s.overflowRate/100;
          b[2]*=1+Math.max(0,locals[i][5]-100)*s.overflowRate/100;
          total=s.goldMimicFarming ? mimicKillPayout(s,b[0],b[3],b[1],b[2],b[4],b[5],b[6],b[7])
            : b[0]*b[3]*goldRoll(s,b[4],b[5],b[6],b[1],b[2],b[7]);
          if(team[i].id==='crusader') total+=b[0]/goldSupportMultiplier*crusaderMultipliers[team[i].tile==='skill'?'skill':'normal'];
        } else if (focus==='experience') {
          const rank=experienceRankFactor({'Rank Exp':b[0],'Rank Exp Multiplier':b[7]},s.accountExperience?s.experienceBaseRankXp:100);
          total=rank*b[8]*xpSkills.rewardFactor*experienceTileFactor(team[i],s)*experienceChanceFor(b[3],b[4],s,b[1],b[2],false,b[5],b[6],traineeUptime(s,b[9]+b[10]));
        } else {
          const mage=focus==='powerMageEnergy', k=mage?4:3;
          total=(s.baseEnergy+b[0])*(mage?b[3]:1)*energyRoll(s,b[k],b[k+1],b[k+2],b[1],b[2],b[k+3]);
        }
        sum += total;
        // The team-average XP objective can give the one tile to the free
        // slot with the largest individual gain. A fixed killer is the sole
        // eligible slot when the caller has selected one.
        if (placement && team[i].tile==='normal' && total*s.map.experienceTile/100>tileGain) {
          tileGain=total*s.map.experienceTile/100;placement.index=i;
        }
        if (chooseAttacker) best = Math.max(best, total);
      }
      if (chooseAttacker) return team.length ? best*globalAscensionFactor : 0;
      return (sum+tileGain) / (carry === null ? team.length || 1 : 1) * globalAscensionFactor;
    };
  }
  const copyTeam = team => team.map(slot=>({...slot}));
  function combinations(items, count) {
    const result=[];
    function visit(start,picked) {
      if(picked.length===count) {result.push(picked.slice());return;}
      for(let i=start;i<=items.length-(count-picked.length);i++) {picked.push(items[i]);visit(i+1,picked);picked.pop();}
    }
    visit(0,[]); return result;
  }
  function assignSkillTiles(team,settings) {
    const out=copyTeam(team);
    const eligible=out.map((s,i)=>s.tile==='normal'||s.tile==='skill'?i:-1).filter(i=>i>=0);
    eligible.forEach(index=>{out[index].tile='normal';});
    const result=evaluate(out,settings),score=makeScorer(settings,'experience',out);
    let best=out,bestValues=[score(out),0,0,0];
    // Named abilities do not stack. Preserve primary placements and use actual
    // XP gains before the Skill Power / damage proxy for other active skills.
    for(let count=1;count<=Math.min(3,eligible.length);count++) for(const indices of combinations(eligible,count)) {
      if(new Set(indices.map(index=>out[index].id)).size!==count) continue;
      const candidate=copyTeam(out);
      indices.forEach(index=>{candidate[index].tile='skill';});
      const values=[score(candidate),indices.reduce((sum,index)=>sum+(result.heroes[index].bonuses['Skill Power']||0),0),
        indices.reduce((sum,index)=>sum+result.heroes[index].metrics.damage,0),count];
      for(let i=0;i<values.length;i++) {
        const tolerance=1e-12*Math.max(1,Math.abs(values[i]),Math.abs(bestValues[i]));
        if(values[i]>bestValues[i]+tolerance) {best=candidate;bestValues=values;break;}
        if(values[i]<bestValues[i]-tolerance) break;
      }
    }
    return best;
  }
  function suggestionResult(team, settings, focus, evaluated, skillMethod) {
    const leveler=selectedIndex(team,settings.experienceLeveler);
    team = copyTeam(team);
    if(settings.experienceLevelerRank==null) syncLevelingCopies(team,leveler);
    if(leveler!==null) normalizeSupportCombatStyles(team,leveler,settings);
    const result = evaluate(team, settings);
    return {team, score: result.metrics[focus], evaluated, skillMethod,
      attackerIndex: result.attackerIndex, goldIndex: result.goldIndex, experienceIndex: result.experienceIndex,
      ...(result.experiencePlan ? {experiencePlan:result.experiencePlan,attackerComparison:compareExperienceAttackers(result)} : {})};
  }
  function goldSkillMethod(s) {
    return s.goldMimicFarming
      ? 'Gold tiles maximize expected gold per Mimic encounter, including the kill drop and any configured Crusader attack gold.'
      : `Gold tiles compare attacker Kill Gold, milestone and synergy benefits, enabled support skills, and Crusader’s separate instant attack payout. Each deployed named support skill is counted once. A skill tile multiplies captured active and mastery bonuses by ${goldSkillTileMultiplier(s).toFixed(2)}.`;
  }
  function tagSkillMethod(focus) {
    const name=heroMap.get(tagFocuses[focus].heroId).name;
    return `The score is the highest Skill Power on a deployed ${name}. Placements compare the caster’s Skill Power tile with milestone and synergy boosts across the team.`;
  }
  // Fixed-roster placement searches reuse per-owner contributions. Rechecking
  // every synergy for every assignment would make the exact Gold search slow.
  function makeGoldPlacementScorer(team,s) {
    const names=focusStats.gold,modes=names.map(type=>statMode(type)==='multiply');
    const base=()=>modes.map(mode=>mode?1:0);
    const globalBase=base(), normal=team.map(slot=>({...slot,tile:'normal'}));
    const context=evaluate(normal,s),parts=team.map(()=>Object.fromEntries(['normal','milestone','synergy'].map(tile=>[tile,{global:base(),local:base()}])));
    const crusaderMultipliers={normal:crusaderAttackMultiplier({id:'crusader',tile:'normal'},s),skill:crusaderAttackMultiplier({id:'crusader',tile:'skill'},s)};
    function put(bucket,index,value,multiplier) {if(modes[index]) bucket[index]*=multiplier??(1+value/100);else bucket[index]+=value;}
    for(const effect of context.effects) {
      const stat=names.indexOf(effect.type);
      if(stat<0||effect.personalOverflow||effect.kind==='skill'||effect.kind==='placement') continue;
      if(effect.ownerIndex===null) {put(globalBase,stat,effect.value);continue;}
      const index=effect.ownerIndex;
      for(const tile of ['normal','milestone','synergy']) {
        const scales=scalesFor({...team[index],tile},context.style,context.map,s);
        const value=effect.kind==='milestone'?milestoneValue(effect.type,effect.baseValue,scales)
          :effect.kind==='synergy'?synergyValue(effect.type,effect.baseValue,effect.tier,scales):effect.value;
        put(parts[index][tile][effect.global?'global':'local'],stat,value,effect.multiplier);
      }
    }
    return trial=>{
      const globals=globalBase.slice(),locals=[];
      for(let i=0;i<trial.length;i++) {
        const part=parts[i][trial[i].tile]||parts[i].normal;
        for(let k=0;k<names.length;k++) if(modes[k]) globals[k]*=part.global[k];else globals[k]+=part.global[k];
        locals.push(part.local);
      }
      const passiveGlobalKillGold=globals[0];
      const skills=goldSkillsFor(trial,s);
      globals[0]*=skills.killGoldMultiplier;globals[1]*=skills.superGoldAmountMultiplier;globals[4]+=skills.superGoldChance;
      const selected=selectedIndex(trial,s.goldHero),bestMode=s.goldHero==='best';
      let sum=0,best=0;
      for(let i=0;i<trial.length;i++) {
        if(selected!==null&&selected!==i) continue;
        const local=locals[i];
        const tile=trial[i].tile==='killGold'?1+s.map.goldKillGoldTile/100:1;
        const attackGold=trial[i].id==='crusader'?passiveGlobalKillGold*local[0]*tile*crusaderMultipliers[trial[i].tile==='skill'?'skill':'normal']:0;
        const kill=globals[0]*local[0]*tile, boss=globals[3]*local[3];
        const sc=globals[4]+local[4],uc=globals[5]+local[5],dc=globals[6]+local[6];
        const sa=globals[1]*local[1]*(1+Math.max(0,local[4]-100)*s.overflowRate/100);
        const ua=globals[2]*local[2]*(1+Math.max(0,local[5]-100)*s.overflowRate/100),da=globals[7]*local[7];
        const value=(s.goldMimicFarming ? mimicKillPayout(s,kill,boss,sa,ua,sc,uc,dc,da)
          : kill*boss*goldRoll(s,sc,uc,dc,sa,ua,da))+attackGold;
        sum+=value;best=Math.max(best,value);
      }
      return bestMode?best:sum/(selected===null?trial.length:1);
    };
  }
  function optimizeGoldPlacements(team,s) {
    const indexes=team.map((_,i)=>i),selected=selectedIndex(team,s.goldHero);
    const killers=selected===null?indexes:[selected];
    const score=makeGoldPlacementScorer(team,s);
    let best=copyTeam(team),high=score(team),evaluated=1;
    // One tile per named support skill is sufficient. Crusader's personal
    // payout competes for the same three skill tiles, on the actual attacker.
    // The legacy average mode can score multiple attacking Crusader copies.
    for(const killer of [null,...killers]) {
      const crusaders=s.goldSkills?killers.filter(i=>i!==killer&&team[i].id==='crusader'):[];
      const maxCrusaders=selected===null&&s.goldHero!=='best'?3:1;
      const skillChoices=['rogue','sovereign','hunter'].map(id=>[
        null,...(s.goldSkills?indexes.filter(i=>i!==killer&&team[i].id===id):[])
      ]);
      for(const rogue of skillChoices[0]) for(const sovereign of skillChoices[1]) for(const hunter of skillChoices[2]) {
        const supportSkills=[rogue,sovereign,hunter].filter(i=>i!==null);
        for(let c=0;c<=Math.min(maxCrusaders,crusaders.length,3-supportSkills.length);c++) {
          for(const personalSkills of combinations(crusaders,c)) {
            const skills=[...supportSkills,...personalSkills];
            const remaining=indexes.filter(i=>i!==killer&&!skills.includes(i));
            const boosted=Math.min(6,remaining.length);
            for(let m=Math.max(0,boosted-3);m<=Math.min(3,boosted);m++) {
              for(const ms of combinations(remaining,m)) {
                const free=remaining.filter(i=>!ms.includes(i));
                for(const ys of combinations(free,boosted-m)) {
                  const trial=team.map((slot,i)=>({...slot,tile:i===killer?'killGold':skills.includes(i)?'skill':ms.includes(i)?'milestone':ys.includes(i)?'synergy':'normal'}));
                  const value=score(trial);evaluated++;
                  if(value>high*(1+1e-12)) {high=value;best=trial;}
                }
              }
            }
          }
        }
      }
    }
    return suggestionResult(best,s,'gold',evaluated,goldSkillMethod(s));
  }
  function compareGoldAttackerTiles(rawTeam,settings={}) {
    const team=cleanTeam(rawTeam),s=settingsFor(settings);
    if(!team.length||!s.map.enabled) return null;
    const attackerIndex=evaluate(team,s,true).goldIndex;
    if(attackerIndex===null) return null;
    const fixed={...s,goldHero:attackerIndex},score=makeScorer(fixed,'gold',team);
    function option(tile) {
      const old=team[attackerIndex].tile,limit=tile==='killGold'?1:3;
      const holders=team.map((slot,i)=>slot.tile===tile&&i!==attackerIndex?i:-1).filter(i=>i>=0);
      const swaps=old===tile||holders.length<limit?[null]:holders;
      let best=null;
      for(const other of swaps) {
        const trial=copyTeam(team);trial[attackerIndex].tile=tile;
        if(other!==null) trial[other].tile=old;
        const value=score(trial);
        if(!best||value>best.score) best={team:trial,score:value,swappedIndex:other};
      }
      return best;
    }
    const milestone=option('milestone'),killGold=option('killGold');
    const skill=team[attackerIndex].id==='crusader'&&s.goldSkills?option('skill'):null;
    const options={milestone,killGold,...(skill?{skill}:{})},availableOptions=Object.keys(options);
    const ranked=availableOptions.slice().sort((a,b)=>options[b].score-options[a].score);
    const high=options[ranked[0]].score,low=options[ranked[1]].score;
    const tie=Math.abs(high-low)<=Math.max(1,high,low)*1e-12;
    return {milestone,killGold,skill,availableOptions,runnerUp:ranked[1],preferred:tie?'tie':ranked[0],
      gain:tie?0:low?high/low-1:null,attackerIndex};
  }
  const damageSkillMethod='Damage tiles compare the selected attacker’s personal active skill and mastery, unique first-copy support skills, Damage, milestone, synergy and up to three skill-power placements. Ordinary attacks pool splash percentages from the attacker and its supports.';
  function makeDamagePlacementScorer(team,s) {
    const names=focusStats.damage,modes=names.map(type=>statMode(type)==='multiply');
    const base=()=>modes.map(mode=>mode?1:0),globalBase=base();
    const context=evaluate(team.map(slot=>({...slot,tile:'normal'})),s);
    const parts=team.map(()=>Object.fromEntries(['normal','milestone','synergy'].map(tile=>[tile,{global:base(),local:base()}])));
    const profiles=team.map(slot=>({normal:compileDamageSkill(damageSkillFor({...slot,tile:'normal'},s)),skill:compileDamageSkill(damageSkillFor({...slot,tile:'skill'},s))}));
    const supportProfiles=team.map((slot,index)=>team.findIndex(other=>other.id===slot.id)===index?{
      normal:compileDamageSkill(damageSupportFor({...slot,tile:'normal'},s)),skill:compileDamageSkill(damageSupportFor({...slot,tile:'skill'},s))
    }:null);
    function put(bucket,index,value,multiplier) {if(modes[index]) bucket[index]*=multiplier??(1+value/100);else bucket[index]+=value;}
    for(const effect of context.effects) {
      const stat=names.indexOf(effect.type);
      if(stat<0||effect.kind==='skill'||effect.kind==='placement') continue;
      if(effect.ownerIndex===null) {put(globalBase,stat,effect.value);continue;}
      const index=effect.ownerIndex;
      for(const tile of ['normal','milestone','synergy']) {
        const scales=scalesFor({...team[index],tile},context.style,context.map,s);
        const value=effect.kind==='milestone'?milestoneValue(effect.type,effect.baseValue,scales)
          :effect.kind==='synergy'?synergyValue(effect.type,effect.baseValue,effect.tier,scales):effect.value;
        put(parts[index][tile][effect.global?'global':'local'],stat,value,effect.multiplier);
      }
    }
    const selected=selectedIndex(team,s.damageHero),bestMode=s.damageHero==='best';
    const warlock=damageWarlockActive(s,team);
    return trial=>{
      const globals=globalBase.slice(),locals=[];
      for(let i=0;i<trial.length;i++) {
        const part=parts[i][trial[i].tile]||parts[i].normal;
        for(let k=0;k<names.length;k++) if(modes[k]) globals[k]*=part.global[k];else globals[k]+=part.global[k];
        const support=supportProfiles[i]?.[trial[i].tile==='skill'?'skill':'normal'];
        if(support) applyDamageSupportProfile(globals,support);
        locals.push(part.local);
      }
      let sum=0,best=0;
      for(let i=0;i<trial.length;i++) {
        if(selected!==null&&selected!==i) continue;
        const local=locals[i],profile=profiles[i][trial[i].tile==='skill'?'skill':'normal'];
        const splash=singleTargetSplash(globals[splashStat]+local[splashStat]+profile.splashPercent);
        let factor=profile.baseFactor*splash*(trial[i].tile==='damage'?1+s.map.damageTile/100:1);
        if(profile.castFactor!==undefined) factor*=damageCastMultiplier(profile,globals[speedStat]*local[speedStat],
          globals[volleyStat]*local[volleyStat]*splash,warlock);
        for(const k of [0,speedStat,6,volleyStat]) factor*=globals[k]*local[k];
        const amounts=profile.amounts.map((v,k)=>v*globals[k+2]*local[k+2]);
        const values=chances.damage.map((type,k)=>globals[damageChanceStart+k]+local[damageChanceStart+k]+(profile.chanceByType[type]||0));
        const value=factor*damageRoll(values,amounts,s,profile.chanceRolls);
        sum+=value;best=Math.max(best,value);
      }
      return bestMode?best:sum/(selected===null?trial.length:1);
    };
  }
  function optimizeDamagePlacements(team,s) {
    const indexes=team.map((_,i)=>i),selected=selectedIndex(team,s.damageHero);
    const score=makeDamagePlacementScorer(team,s);
    let best=copyTeam(team),high=score(team),evaluated=1;
    function place(specials) {
      const assigned=new Map(specials),remaining=indexes.filter(i=>!assigned.has(i)),boosted=Math.min(6,remaining.length);
      for(let m=Math.max(0,boosted-3);m<=Math.min(3,boosted);m++) for(const ms of combinations(remaining,m)) {
        const free=remaining.filter(i=>!ms.includes(i));
        for(const ys of combinations(free,boosted-m)) {
          const trial=team.map((slot,i)=>({...slot,tile:assigned.get(i)||(ms.includes(i)?'milestone':ys.includes(i)?'synergy':'normal')}));
          const value=score(trial);evaluated++;
          if(value>high*(1+1e-12)) {high=value;best=trial;}
        }
      }
    }
    const skillCandidates=indexes.filter(i=>
      damageSupportEnabled(team[i].id,s)&&team.findIndex(slot=>slot.id===team[i].id)===i
      ||s.damageSkills&&damageDefinitionMap.has(team[i].id)&&(selected===null||selected===i));
    const damageCandidates=selected===null?indexes:[selected];
    for(let n=0;n<=Math.min(3,skillCandidates.length);n++) for(const skills of combinations(skillCandidates,n)) {
      const assigned=skills.map(i=>[i,'skill']);
      place(assigned);
      for(const killer of damageCandidates.filter(i=>!skills.includes(i))) place([...assigned,[killer,'damage']]);
    }
    return suggestionResult(best,s,'damage',evaluated,damageSkillMethod);
  }
  function compareDamageAttackerTiles(rawTeam,settings={}) {
    const team=cleanTeam(rawTeam),s=settingsFor(settings);
    if(!team.length||!s.map.enabled) return null;
    const attackerIndex=evaluate(team,s,true).attackerIndex;
    if(attackerIndex===null) return null;
    const fixed={...s,damageHero:attackerIndex},score=makeScorer(fixed,'damage',team);
    const options={};
    for(const tile of ['normal','milestone','synergy','skill','damage']) {
      const old=team[attackerIndex].tile,limit=tile==='normal'?Infinity:tile==='damage'?1:3;
      const holders=team.map((slot,i)=>slot.tile===tile&&i!==attackerIndex?i:-1).filter(i=>i>=0);
      const swaps=old===tile||holders.length<limit?[null]:holders;
      let best=null;
      for(const other of swaps) {
        const trial=copyTeam(team);trial[attackerIndex].tile=tile;
        if(other!==null) trial[other].tile=old;
        const value=score(trial);
        if(!best||value>best.score) best={team:trial,score:value,swappedIndex:other};
      }
      options[tile]=best;
    }
    const ranked=Object.keys(options).sort((a,b)=>options[b].score-options[a].score);
    const high=options[ranked[0]].score,second=options[ranked[1]].score;
    const ties=ranked.filter(tile=>Math.abs(options[tile].score-high)<=Math.max(1,high)*1e-12);
    const preferred=ties.includes(team[attackerIndex].tile)?team[attackerIndex].tile:ranked[0];
    return {attackerIndex,options,preferred,ties,gain:ties.length>1?0:second?high/second-1:null};
  }
  function compareExperienceAttackerTiles(rawTeam,settings={}) {
    const team=cleanTeam(rawTeam),s=settingsFor(settings);
    const levelerIndex=selectedIndex(team,s.experienceLeveler);
    if(levelerIndex===null || !s.map.enabled) return null;
    syncLevelingCopies(team,levelerIndex);
    const attackerIndex=preferredExperienceAttacker(team,levelerIndex,s.experienceAttacker)
      ?? evaluate(team,s,true).experiencePlan.attackerIndex;
    const score=makeScorer(s,'experience',team),options={};
    for(const tile of ['normal','experience','milestone','synergy','skill']) {
      const old=team[attackerIndex].tile,limit=tile==='normal'?Infinity:tile==='experience'?1:3;
      const holders=team.map((slot,i)=>slot.tile===tile&&i!==attackerIndex?i:-1).filter(i=>i>=0);
      const swaps=old===tile||holders.length<limit?[null]:holders;
      let best=null;
      for(const other of swaps) {
        const trial=copyTeam(team);trial[attackerIndex].tile=tile;
        if(other!==null) trial[other].tile=old;
        const value=score(trial);
        if(!best || value>best.score) best={team:trial,score:value,swappedIndex:other};
      }
      options[tile]=best;
    }
    const ranked=Object.keys(options).sort((a,b)=>options[b].score-options[a].score);
    const high=options[ranked[0]].score,second=options[ranked[1]].score;
    const ties=ranked.filter(tile=>Math.abs(options[tile].score-high)<=Math.max(1,high)*1e-12);
    const preferred=ties.includes(team[attackerIndex].tile)?team[attackerIndex].tile:ranked[0];
    return {attackerIndex,levelerIndex,options,preferred,ties,gain:ties.length>1?0:second?high/second-1:null};
  }
  function optimizeExperienceSupportStyles(rawTeam,settings={}) {
    const team=cleanTeam(rawTeam),s=settingsFor(settings),leveler=selectedIndex(team,s.experienceLeveler);
    if(!team.length) throw new Error('Add at least one hero before suggesting support styles.');
    if(s.experienceLevelerRank==null) syncLevelingCopies(team,leveler);
    normalizeSupportCombatStyles(team,leveler,s);
    const score=makeScorer(s,'experience',team);
    let best=team,bestScore=score(team),evaluated=1;
    if(leveler===null) return {team:best,score:bestScore,evaluated};
    const levelerId=team[leveler].id,ids=[...new Set(team.filter(slot=>slot.id!==levelerId).map(slot=>slot.id))];
    // Support styles affect XP through global counts. A hero-ID group moves
    // together, so duplicate copies cannot acquire different combat styles.
    let states=new Map([['0,0,0',{counts:[0,0,0],choices:[],changes:0}]]);
    for(const id of ids) {
      const copies=team.filter(slot=>slot.id===id),current=copies[0].combatStyle||(s.grandMaster?'grandMaster':'none');
      const options=supportStyleOptions(team,id,s),next=new Map();
      for(const state of states.values()) for(const styleId of options) {
        const counts=state.counts.slice(),index=['grandMaster','tycoon','magnate'].indexOf(styleId);
        if(index>=0) counts[index]+=copies.length;
        const key=counts.join(','),changes=state.changes+(styleId===current?0:copies.length);
        if(!next.has(key)||changes<next.get(key).changes) next.set(key,{counts,choices:[...state.choices,styleId],changes});
      }
      states=next;
    }
    for(const state of states.values()) {
      const trial=copyTeam(team);
      ids.forEach((id,index)=>assignSupportStyle(trial,id,state.choices[index]));
      const value=score(trial);evaluated++;
      if(value>bestScore*(1+1e-12)) {best=trial;bestScore=value;}
    }
    return {team:best,score:bestScore,evaluated};
  }
  function optimizePlacements(rawTeam,settings={},focus='energy') {
    if(focus!=='experience'||settings.experienceOptimizeSupportStyles!==true) return optimizePlacementsFixedStyles(rawTeam,settings,focus);
    const s=settingsFor(settings),fixed={...s,experienceOptimizeSupportStyles:false};
    let team=cleanTeam(rawTeam),evaluated=0,result;
    if(selectedIndex(team,s.experienceLeveler)===null) return optimizePlacementsFixedStyles(team,fixed,focus);
    // Alternate two inexpensive count searches with exact tile assignment;
    // never multiply the full placement search by all support-style states.
    for(let pass=0;pass<2;pass++) {
      const styles=optimizeExperienceSupportStyles(team,fixed);evaluated+=styles.evaluated;
      const placements=optimizePlacementsFixedStyles(styles.team,fixed,focus);evaluated+=placements.evaluated;
      const finalStyles=optimizeExperienceSupportStyles(placements.team,fixed);evaluated+=finalStyles.evaluated;
      result=placements;team=finalStyles.team;
      // Another pass would search the same placements unless the new tiles
      // made a different set of support styles stronger.
      if (team.every((slot,i)=>slot.combatStyle===placements.team[i].combatStyle)) break;
    }
    return suggestionResult(team,s,focus,evaluated,`${result.skillMethod} Support styles compare eligible shared Grand Master, Tycoon and Magnate choices.`);
  }
  function optimizePlacementsFixedStyles(rawTeam, settings={}, focus='energy') {
    if(!Object.hasOwn(focusStats,focus)) throw new Error('Choose a valid focus.');
    const team=cleanTeam(rawTeam), s=settingsFor(settings);
    if(!team.length) throw new Error('Add at least one hero before suggesting tiles.');
    const experience = focus==='experience';
    const tagId=tagFocuses[focus]?.heroId;
    if(tagId && !team.some(slot=>slot.id===tagId)) throw new Error(`Add ${heroMap.get(tagId).name} to this team before suggesting Tag tiles.`);
    if(!s.map.enabled) return suggestionResult(team,s,focus,1,'Map disabled');
    if(focus==='gold') return optimizeGoldPlacements(team,s);
    if(focus==='damage') return optimizeDamagePlacements(team,s);
    const score=makeScorer(s,focus,team), indexes=team.map((_,i)=>i);
    let best=copyTeam(team), high=score(team), evaluated=1;
    // Identical copies need just one ordering of their tiles. Keep the fixed
    // attacker separate. Veteran's first tied Super chance can decide the
    // share chance, so its copies are not necessarily interchangeable.
    const previousCopy=new Map(), leveler=selectedIndex(team,s.experienceLeveler);
    if(experience && leveler!==null && s.experienceSkillPowerMode==='lineup') {
      const killer=preferredExperienceAttacker(team,leveler,s.experienceAttacker);
      const target=team[leveler], last=new Map();
      team.forEach((slot,i)=>{
        if(i===killer || slot.id==='veteran') return;
        const rank=xpPermanentRank(slot,target.id,s,target.level);
        const level=xpMilestoneLevel(slot,target.id,s,rank);
        const unlocked=heroMap.get(slot.id).milestones.filter(m=>m.level<=level).length;
        const key=slot.id+':'+rank+':'+unlocked;
        if(last.has(key)) previousCopy.set(i,last.get(key));
        last.set(key,i);
      });
    }
    function skipsEarlierCopy(chosen,available) {
      return previousCopy.size && chosen.some(i=>{
        const earlier=previousCopy.get(i);
        return available.includes(earlier) && !chosen.includes(earlier);
      });
    }
    // The three named XP skills each supply once; enumerate which copy, if any,
    // receives a skill tile jointly with all milestone/synergy assignments.
    let skillChoices=[[]];
    // Only the strongest copy casts the tag, so at most one Skill Power tile
    // is needed. Any copy can be the best after all placements are applied.
    if(tagId) skillChoices.push(...indexes.filter(i=>team[i].id===tagId).map(i=>[i]));
    if(experience && s.experienceSkills) for(const id of ['archer','ballista','veteran']) {
      const owners=indexes.filter(i=>team[i].id===id && !previousCopy.has(i));
      skillChoices=skillChoices.flatMap(chosen=>[chosen,...owners.map(i=>[...chosen,i])]);
    }
    for(const skills of skillChoices) {
      const eligible = indexes.filter(i=>!skills.includes(i)), maxBoosted=Math.min(6,eligible.length);
      // When every remaining slot would take a milestone or synergy tile,
      // compare leaving one free for XP. An XP tile on any other available
      // slot is already considered during the same scorer pass.
      const minBoosted=experience ? Math.min(6,Math.max(0,eligible.length-1)) : maxBoosted;
      for(let totalBoosted=minBoosted;totalBoosted<=maxBoosted;totalBoosted++) {
        for(let m=Math.max(0,totalBoosted-3);m<=Math.min(3,totalBoosted);m++) {
          const y=totalBoosted-m;
          for(const ms of combinations(eligible,m)) {
            if(skipsEarlierCopy(ms,eligible)) continue;
            const remaining=eligible.filter(i=>!ms.includes(i));
            for(const ys of combinations(remaining,y)) {
              if(skipsEarlierCopy(ys,remaining)) continue;
              const trial=team.map((slot,i)=>({...slot,tile:skills.includes(i)?'skill':ms.includes(i)?'milestone':ys.includes(i)?'synergy':'normal'}));
              const placement=experience?{score:-Infinity,index:null}:null;
              const value=score(trial,placement); evaluated++;
              if(value>high*(1+1e-12) || Math.abs(value-high)<=Math.max(1,high)*1e-12 && best.filter(x=>x.tile==='milestone'||x.tile==='synergy').length<totalBoosted) {
                if(placement?.index!=null) trial[placement.index].tile='experience';
                best=trial;high=value;
              }
            }
          }
        }
      }
    }
    if(experience) return suggestionResult(best,s,focus,evaluated,'The killer’s XP tile was compared with milestone, synergy and skill tiles. Veteran shares the boosted kill reward with the team. Each named ability counts once.');
    if(tagId) return suggestionResult(best,s,focus,evaluated,tagSkillMethod(focus));
    best=assignSkillTiles(best,s);
    return suggestionResult(best,s,focus,evaluated,
      'Remaining skill tiles favor XP abilities, then Skill Power and damage; one copy per hero. Skill DPS is not simulated.');
  }
  // A missing card count is unknown in older or partial exports. An explicit
  // zero means the account cannot deploy the hero, even if the focus needs it.
  function heroCopyLimit(settings, id) {
    const count = settings.heroCopies?.[id];
    return Number.isSafeInteger(count) && count >= 0 ? Math.min(3,count) : 3;
  }
  function availableHeroIds(ids, settings, requiredIds = [], fixedCounts = {}) {
    const owned = id => heroCopyLimit(settings,id) > 0;
    const missing = [...new Set(requiredIds)].filter(id => !owned(id));
    if (missing.length) {
      const names = missing.map(id => heroMap.get(id)?.name ?? id);
      throw new Error(`The imported account does not own ${names.join(', ')}. The selected focus, locked slots or attacker require these heroes.`);
    }
    for (const [id,count] of Object.entries(fixedCounts)) if (count > heroCopyLimit(settings,id)) {
      throw new Error(`The fixed slots require ${count} copies of ${heroMap.get(id).name}. The imported account can deploy ${heroCopyLimit(settings,id)}.`);
    }
    return [...new Set(ids)].filter(id => heroMap.has(id) && owned(id));
  }
  function veteranChoice(result) {
    const {team,score,experiencePlan:plan}=result;
    return {team,score,copies:plan.levelerCount,style:plan.styleId,attackerIndex:plan.attackerIndex,
      grandMasterCount:plan.grandMasterCount,masteryScale:plan.masteryScale,
      shareChance:plan.shareChance,traineeUptime:plan.trainee?.uptime??0,instantChance:plan.trainee?.chance??0};
  }
  function optimizeTeam(rawTeam, settings = {}, focus = 'energy', allowedIds = DATA.heroes.map(h => h.id)) {
    if (!Object.hasOwn(focusStats, focus)) throw new Error('Choose a valid focus.');
    const original = cleanTeam(rawTeam), s=settingsFor(settings);
    if (!original.length) throw new Error('Add at least one hero to Team B first.');
    const leveler = focus==='experience' ? selectedIndex(original,s.experienceLeveler) : null;
    const compareVeterans=leveler!==null && original[leveler].id==='veteran' && s.experienceSkillPowerMode==='lineup';
    const optimizeSupportStyles=leveler!==null && s.experienceOptimizeSupportStyles;
    const normalizeCandidateStyles=leveler!==null && (optimizeSupportStyles||original.some(slot=>slot.combatStyle));
    const manualSupportStyles={};
    if(normalizeCandidateStyles&&!optimizeSupportStyles) {
      const initial=normalizeSupportCombatStyles(copyTeam(original),leveler,s);
      for(const slot of initial) if(slot.id!==initial[leveler].id&&slot.combatStyle) manualSupportStyles[slot.id]=slot.combatStyle;
    }
    function prepareCandidateStyles(team) {
      // With style search disabled, choices follow hero identity through roster
      // replacements. A new hero must not inherit the displaced slot's style.
      if(!optimizeSupportStyles) for(const slot of team) if(slot.id!==team[leveler].id) {
        if(Object.hasOwn(manualSupportStyles,slot.id)) slot.combatStyle=manualSupportStyles[slot.id];
        else delete slot.combatStyle;
      }
      return normalizeSupportCombatStyles(team,leveler,s);
    }
    // Keep the support baseline while candidate identities change. A leveling
    // copy is scored at the target level and normalized on output, but replacing
    // it with a support must not leave that support at the target's low level.
    if (leveler !== null && s.experienceLevelerRank==null) for (const [index,slot] of original.entries()) {
      if (index !== leveler && slot.id === original[leveler].id) slot.level = s.experienceSupportLevel;
    }
    const target = leveler ?? selectedIndex(original, focusTarget(s, focus));
    const fixedKiller = leveler===null ? null : selectedIndex(original,s.experienceAttacker);
    const isFixed = (slot, index) => slot.locked || index === target || index === fixedKiller;
    const requiredHeroes = [...new Set(Array.isArray(s.requiredHeroes) ? s.requiredHeroes : [])];
    const tagId=tagFocuses[focus]?.heroId;
    if(tagId && !requiredHeroes.includes(tagId)) requiredHeroes.push(tagId);
    // Explicitly required heroes remain eligible even if the optional roster excludes them.
    if(fixedKiller!==null && fixedKiller!==leveler && !requiredHeroes.includes('veteran')) {
      if(!original.some((slot,i)=>slot.id==='veteran'&&isFixed(slot,i)) && !allowedIds.includes('veteran')) {
        throw new Error('A separate attacker needs Veteran for Exp Share. Include Veteran in the roster or choose the leveler as attacker.');
      }
      requiredHeroes.push('veteran');
    }
    for (const id of requiredHeroes) if (!heroMap.has(id)) throw new Error(`Unknown required hero: ${String(id)}.`);
    const minimum = Object.fromEntries(requiredHeroes.map(id => [id, 1]));
    // A selected attacker or leveling target keeps its hero and level without
    // changing lock flags. Automatic attacker selection leaves unlocked slots free.
    const open = original.map((slot,i) => isFixed(slot,i) ? -1 : i).filter(i => i >= 0);
    const fixedCounts=countsFor(original.filter(isFixed));
    const limit=id=>heroCopyLimit(s,id);
    const allowed=availableHeroIds([...allowedIds,...requiredHeroes],s,[...requiredHeroes,...Object.keys(fixedCounts)],fixedCounts);
    const missingRequired = requiredHeroes.filter(id => !fixedCounts[id]);
    if (missingRequired.length > open.length) {
      const names = missingRequired.map(id => heroMap.get(id).name).join(', ');
      throw new Error(`Required heroes ${names} need ${missingRequired.length} available slots, but only ${open.length} can change. Add slots or unlock support heroes; the selected attacker or leveling target stays fixed.`);
    }
    if (!open.length) {
      const result=optimizePlacements(original,s,focus);
      if(compareVeterans) result.veteranChoices=[veteranChoice(result)];
      return result;
    }
    if (!allowed.length) throw new Error('Include at least one candidate hero.');
    if(allowed.reduce((sum,id)=>sum+limit(id)-(fixedCounts[id]||0),0)<open.length) throw new Error('The allowed roster cannot fill this team with the available cards (at most 3 copies per hero). Include more heroes or reduce the team size.');
    const score = makeScorer(s, focus, original);
    let evaluated = 0;
    const run = team => {
      evaluated++;
      if(!normalizeCandidateStyles) return score(team);
      const candidate=copyTeam(team);
      prepareCandidateStyles(candidate);
      return score(candidate);
    };
    function ensureRequired(team) {
      const counts = countsFor(team);
      for (const id of requiredHeroes) if (!counts[id]) {
        let winner = null, high = -Infinity;
        for (const i of open) {
          const old = team[i].id;
          if ((counts[old] || 0) <= (minimum[old] || 0)) continue;
          team[i].id = id;
          const value = run(team);
          team[i].id = old;
          if (winner === null || value > high) { winner = i; high = value; }
        }
        if (winner === null) throw new Error('Required heroes cannot fit without changing locked heroes or the selected attacker. Add slots or unlock support heroes.');
        counts[team[winner].id]--;
        team[winner].id = id;
        counts[id] = 1;
      }
      return team;
    }
    const start = copyTeam(original);
    const currentCounts=countsFor(start);
    for (const i of open) if (!allowed.includes(start[i].id) || currentCounts[start[i].id]>limit(start[i].id)) {
      currentCounts[start[i].id]--;
      const id=allowed.find(id=>(currentCounts[id]||0)<limit(id));
      start[i].id=id;currentCounts[id]=(currentCounts[id]||0)+1;
    }
    ensureRequired(start);
    if(normalizeCandidateStyles) prepareCandidateStyles(start);
    if(s.map.enabled) {
      const placement=optimizePlacementsFixedStyles(start,s,focus); evaluated+=placement.evaluated;
      placement.team.forEach((slot,i)=>start[i].tile=slot.tile);
    }
    let best = copyTeam(start), bestScore = run(best);
    const compareXpRosters = leveler !== null && s.experienceSkills && s.experienceSkillPowerMode === 'lineup';
    const xpFinalists = new Map();
    const rosterKey = team => team.map(slot => slot.id + ':' + slot.level).sort().join('|');
    let seed = 432194;
    const random = () => { seed = (Math.imul(seed,1664525)+1013904223) >>> 0; return seed / 4294967296; };
    function seedTeam(order,randomize=false) {
      const t=copyTeam(start), counts={...fixedCounts};
      for(const i of open) {
        const available=order.filter(id=>(counts[id]||0)<limit(id));
        const id=available[randomize?Math.floor(random()*available.length):0];
        t[i].id=id;counts[id]=(counts[id]||0)+1;
      }
      return ensureRequired(t);
    }
    const seeds=[start];
    const rankedSeeds=allowed.map((id,index)=>{
      const order=[id,...allowed.slice(index+1),...allowed.slice(0,index)];
      const team=seedTeam(order);return {team,score:run(team)};
    }).sort((a,b)=>b.score-a.score);
    seeds.push(...rankedSeeds.slice(0,3).map(x=>x.team));
    if (tagId || focus === 'powerMageEnergy' || focus === 'damage' && s.damageHero === 'best' || focus === 'gold' && (s.goldHero === 'best' || target !== null) || focus === 'experience' && target !== null) {
      // A strong synergy may need several simultaneous roster changes.
      // Seed its required copies before climbing so a weaker solo attacker or an
      // XP target or Power Mage energy link is not screened out by standalone scores.
      const linkedSeeds = [], seen = new Set();
      const availableOwners = [...new Set([...allowed, ...Object.keys(fixedCounts)])];
      const links=[];
      const linkStats=new Set(focusStats[focus]);
      if(leveler!==null) linkStats.add('Boss Exp');
      if(compareXpRosters) linkStats.add('Skill Power');
      for (const id of availableOwners) for (const effect of heroMap.get(id).synergies) {
        if (effect.tier > s.maxTier || !linkStats.has(canonicalType(effect.type,s))) continue;
        if (tagId && !effect.global && id!==tagId) continue;
        if (effect.type==='Skill Power' && !effect.global && compareXpRosters && !['archer','ballista','veteran'].includes(id)) continue;
        const needed = synergyPartnersNeeded(id,effect,s);
        for (const partners of combinations(effect.requires, needed)) links.push([id,...partners]);
      }
      // Seed Veteran with potential attackers: neither half of a shared-kill
      // setup has to improve self kills on its own to reach the search.
      if(leveler!==null && availableOwners.includes('veteran')) {
        for(const id of availableOwners) links.push(id==='veteran'?['veteran']:['veteran',id]);
      }
      for(const link of links) {
        const required = countsFor(link.map(id=>({id})));
        for (const requiredId of requiredHeroes) required[requiredId] = Math.max(1,required[requiredId]||0);
        const t = copyTeam(start), counts = {...fixedCounts}, free = open.slice().sort((a,b)=>t[b].level-t[a].level||a-b);
        let valid = true;
        for (const [requiredId, count] of Object.entries(required)) {
          let missing = Math.max(0,count-(fixedCounts[requiredId]||0));
          if (missing && !allowed.includes(requiredId) || count > limit(requiredId)) { valid=false; break; }
          while (missing--) {
            const matching = free.findIndex(i=>t[i].id===requiredId);
            const i = free.splice(matching >= 0 ? matching : 0,1)[0];
            if (i === undefined || (counts[requiredId]||0) >= limit(requiredId)) { valid=false; break; }
            t[i].id=requiredId; counts[requiredId]=(counts[requiredId]||0)+1;
          }
          if (!valid) break;
        }
        if (!valid) continue;
        for (const i of free) {
          const fill = allowed.includes(t[i].id) && (counts[t[i].id]||0)<limit(t[i].id) ? t[i].id : allowed.find(id=>(counts[id]||0)<limit(id));
          if (!fill) {valid=false;break;}
          t[i].id=fill;counts[fill]=(counts[fill]||0)+1;
        }
        if (!valid) continue;
        const key=t.map(slot=>slot.id).join('|');
        if (!seen.has(key)) {seen.add(key);linkedSeeds.push({team:t,score:run(t)});}
      }
      linkedSeeds.sort((a,b)=>b.score-a.score);
      seeds.push(...linkedSeeds.slice(0,6).map(x=>x.team));
    }
    for(let n=0;n<4;n++) seeds.push(seedTeam(allowed,true));
    if(optimizeSupportStyles) for(const styleId of ['grandMaster','tycoon','magnate']) {
      const t=copyTeam(start),ids=[...new Set(t.filter(slot=>slot.id!==t[leveler].id).map(slot=>slot.id))];
      for(const id of ids) if(supportStyleOptions(t,id,s).includes(styleId)) assignSupportStyle(t,id,styleId);
      normalizeSupportCombatStyles(t,leveler,s);
      seeds.push(t);
    }
    const veteranFinalists=new Map();
    function climb(input,keepVeterans=false) {
      const t=copyTeam(input);
      if(normalizeCandidateStyles) prepareCandidateStyles(t);
      let current=run(t);
      for(let pass=0;pass<10;pass++) {
        const before=current;
        for(const i of open) {
          if(keepVeterans && t[i].id==='veteran') continue;
          const counts=countsFor(t);counts[t[i].id]--;
          if ((counts[t[i].id] || 0) < (minimum[t[i].id] || 0)) continue;
          let winner=t[i].id,high=current;
          for(const id of allowed) {
            if(keepVeterans && id==='veteran') continue;
            if(id===winner||(counts[id]||0)>=limit(id)) continue;
            t[i].id=id;const value=run(t);
            if(value>high*(1+1e-12)) {high=value;winner=id;}
          }
          t[i].id=winner;current=high;
          if(normalizeCandidateStyles) prepareCandidateStyles(t);
        }
        // Move required copies between slot levels without temporarily breaking
        // the roster minimum. Locks and a selected recipient remain untouched.
        if (requiredHeroes.length) for (let x=0;x<open.length;x++) for (let y=x+1;y<open.length;y++) {
          const i=open[x],j=open[y];
          if (t[i].id===t[j].id || t[i].level===t[j].level) continue;
          [t[i].id,t[j].id]=[t[j].id,t[i].id];const value=run(t);
          if(value>current*(1+1e-12)) current=value;
          else [t[i].id,t[j].id]=[t[j].id,t[i].id];
        }
        if(normalizeCandidateStyles) prepareCandidateStyles(t);
        if(optimizeSupportStyles) {
          const ids=[...new Set(t.filter(slot=>slot.id!==t[leveler].id).map(slot=>slot.id))];
          for(const id of ids) {
            const members=t.filter(slot=>slot.id===id),previous=members.map(slot=>slot.combatStyle);
            let winner=null,high=current;
            for(const styleId of supportStyleOptions(t,id,s)) {
              assignSupportStyle(t,id,styleId);
              const value=run(t);
              if(value>high*(1+1e-12)) {high=value;winner=styleId;}
            }
            members.forEach((slot,index)=>{if(previous[index]===undefined) delete slot.combatStyle;else slot.combatStyle=previous[index];});
            if(winner!==null) assignSupportStyle(t,id,winner);
            current=high;
          }
        }
        if(s.map.enabled) for(let i=0;i<t.length;i++) for(let j=i+1;j<t.length;j++) {
          if(t[i].tile===t[j].tile) continue;
          [t[i].tile,t[j].tile]=[t[j].tile,t[i].tile];const value=run(t);
          if(value>current*(1+1e-12)) current=value;
          else [t[i].tile,t[j].tile]=[t[j].tile,t[i].tile];
        }
        if(current>bestScore*(1+1e-12)) {bestScore=current;best=copyTeam(t);}
        if(current<=before*(1+1e-12)) break;
      }
      if (compareVeterans) {
        const copies=countsFor(t).veteran;
        if(current>(veteranFinalists.get(copies)?.score??-Infinity))
          veteranFinalists.set(copies,{team:t,score:current});
      } else if (compareXpRosters && s.map.enabled) {
        // Equivalent copies can change positions in the final tile search.
        const key = rosterKey(t);
        if (!xpFinalists.has(key) || current > xpFinalists.get(key).score) {
          xpFinalists.set(key, {team:copyTeam(t), score:current});
        }
      }
    }
    for(const t of seeds) climb(t);
    if(compareVeterans) {
      // A third copy can be worthwhile even when a second one is a loss.
      // Walk to each feasible count without requiring those moves to be gains,
      // then optimize its supports while keeping that count fixed.
      function atCount(input,copies) {
        const team=copyTeam(input), counts=countsFor(team);
        while(counts.veteran!==copies) {
          const adding=counts.veteran<copies;
          let high=-Infinity,move;
          for(const i of open) {
            const old=team[i].id;
            if((old==='veteran')===adding || counts[old]<=(minimum[old]||0)) continue;
            for(const id of allowed) {
              if((id==='veteran')!==adding || (counts[id]||0)>=limit(id)) continue;
              team[i].id=id;
              const value=run(team);
              if(value>high) {high=value;move={i,id};}
            }
            team[i].id=old;
          }
          if(!move) return null;
          counts[team[move.i].id]--;
          team[move.i].id=move.id;
          counts[move.id]=(counts[move.id]||0)+1;
        }
        return team;
      }
      const anchor=best;
      // Work downwards as well as from the existing lineup: dropping one
      // Veteran can keep partners that are hard to discover one slot at a time.
      for(let copies=limit('veteran');copies>=fixedCounts.veteran;copies--) {
        const larger=veteranFinalists.get(copies+1)?.team;
        for(const source of larger?[larger,anchor,start]:[anchor,start]) {
          const candidate=atCount(source,copies);
          if(candidate) climb(candidate,true);
        }
      }
      const choices=[];
      // Tile and style optimization are expensive. Use one finalist per count
      // in place of the ordinary three unconstrained roster finalists.
      for(const [copies,entry] of [...veteranFinalists].sort(([a],[b])=>a-b)) {
        let candidate=optimizePlacements(entry.team,s,focus);
        evaluated+=candidate.evaluated;
        const placed=candidate.team.map((slot,i)=>({...slot,level:original[i].level}));
        climb(placed,true);
        const better=veteranFinalists.get(copies);
        if(better.score>candidate.score*(1+1e-12)) {
          candidate=optimizePlacements(better.team,s,focus);
          evaluated+=candidate.evaluated;
        }
        choices.push(veteranChoice(candidate));
      }
      const winner=choices.reduce((a,b)=>b.score>a.score*(1+1e-12)?b:a);
      const result=suggestionResult(winner.team,s,focus,evaluated,'Each feasible Veteran count was compared with its own supports, placements and Exp Share chance.');
      result.veteranChoices=choices;
      return result;
    }
    // The best tile for an aura provider can change when a partner joins.
    // Compare the strongest distinct challengers on their own tiles and styles.
    if(s.map.enabled||optimizeSupportStyles) for(let n=0;n<2;n++) {
      const finalists = [best];
      if (n===0 && xpFinalists.size>1) {
        xpFinalists.delete(rosterKey(best));
        const alternatives = [...xpFinalists.values()].sort((a,b) => b.score-a.score);
        finalists.push(...alternatives.slice(0,2).map(candidate => candidate.team));
      }
      for (const finalist of finalists) {
        const p=optimizePlacements(finalist,s,focus);evaluated+=p.evaluated;
        if (finalist !== best && p.score <= bestScore*(1+1e-12)) continue;
        if (compareXpRosters && p.score < bestScore*(1-1e-12)) continue;
        best=p.team;bestScore=p.score;
        if (leveler !== null) best.forEach((slot,i) => { slot.level = original[i].level; });
      }
      if(n===0) climb(best);
    }
    return suggestionResult(best,s,focus,evaluated,tagId?tagSkillMethod(focus):focus==='gold'?goldSkillMethod(s):focus==='damage'?damageSkillMethod:leveler!==null?
      'Boss XP received by the leveler, including Veteran’s Exp Share when active.':
      'Remaining skill tiles favor XP abilities, then Skill Power and damage; one copy per hero. Skill DPS is not simulated.');
  }
  function experienceRankingDetails(team,s,index,id,changedSlot) {
    const result=evaluate(team,s);
    const plan=result.experiencePlan, attacker=result.heroes[plan.attackerIndex];
    const withoutCandidate={...countsFor(team),[id]:0};
    const otherRanks=usesPermanentXpRanks(s) ? xpEligibleCounts(team.filter(slot=>slot.id!==id),id,s) : null;
    const skillOwners=new Set(result.experienceSkills.skills.map(skill=>skill.ownerIndex));
    const affectsXp=e=>e.xpSkillPower!==undefined
      ? skillOwners.size>0 && (e.global||skillOwners.has(e.ownerIndex))
      : xpChannel(e.type)>=0 && (e.global || e.ownerIndex===plan.attackerIndex);
    const milestones=result.effects.filter(e=>e.kind==='milestone' && e.ownerId===id && affectsXp(e))
      .map(({ownerIndex,level,type,global,unit,baseValue,value})=>({ownerIndex,level,type,global,unit,baseValue,value}));
    const synergies=result.effects.filter(e=>e.kind==='synergy' && affectsXp(e)).map(e=>({
        ownerId:e.ownerId,ownerIndex:e.ownerIndex,tier:e.tier,type:e.type,value:e.xpSkillPower??e.value,global:e.global,
        requires:e.requires.slice(),candidateOwned:e.ownerId===id,
        candidateEnabled:e.ownerId!==id && !synergyActive(e.ownerId,e,otherRanks?.[e.tier-1] ?? withoutCandidate,s)
      }));
    const skill=result.experienceSkills.skills.find(skill=>skill.id===id);
    const mastery=skill ? {fraction:xpMasteryFraction(team,skill.ownerIndex,s)} : null;
    if (mastery && id==='archer' && skill.effects[0].value>0) mastery.waveFactor=archerWaveFactor(s,mastery.fraction);
    return {score:plan.score,team,levelerIndex:index,levelerTile:team[index].tile,changedSlot,milestones,mastery,
      attackerIndex:plan.attackerIndex,attackerId:attacker.id,attackerTile:attacker.tile,
      styleId:plan.styleId,supportStyles:plan.supportStyles,shared:plan.shared,shareChance:plan.shareChance,
      recipientCopies:plan.recipientCopies,recipientFactor:plan.recipientFactor,killScore:plan.killScore,synergies};
  }
  // Compare recipients on the same suggested board. Try each lawful slot, then
  // run the detailed evaluator only for the winning placement of each hero.
  function experienceRankingBoard(rawTeam, settings, allowedIds, startingLevel) {
    const start = cleanTeam(rawTeam), baseLevelerIndex = selectedIndex(start,settings.experienceLeveler);
    if (baseLevelerIndex === null) throw new Error('Choose a hero to level on the Experience team first.');
    const required = [...new Set([...(settings.requiredHeroes || []),
      ...['archer','ballista','veteran'].filter(id=>heroMap.has(id))])];
    const s = settingsFor({...settings,requiredHeroes:required});
    const baseId = start[baseLevelerIndex].id, fixedKiller = selectedIndex(start,s.experienceAttacker);
    const protectedLevel = start.find((slot,i) => slot.id === baseId && (slot.locked || i === fixedKiller))?.level;
    const climbing=s.experienceLevelerRank!=null;
    // The builder stores the selected hero's comparison rank in its level
    // field and its purchased run level in experienceSupportLevel.
    if (climbing) {
      for (const slot of start) if (slot.id===baseId) slot.level=s.experienceSupportLevel;
    } else start[baseLevelerIndex].level = protectedLevel ?? startingLevel;
    const base = optimizeTeam(start,s,'experience',allowedIds);
    const candidates = new Set(availableHeroIds([...allowedIds,...required,...start.map(slot=>slot.id)],s));
    const supportTeam = base.team.map(slot => !climbing && slot.id === baseId
      ? {...slot,level:protectedLevel ?? s.experienceSupportLevel} : {...slot});
    const counts = countsFor(supportTeam);
    const scorers = supportTeam.map((_,index)=>makeLevelingScorer(s,index));
    function compareCandidate({id,name}, level) {
      const row = {id,name,score:null,rank:null,reason:null};
      const protectedCopy = !climbing && supportTeam.find((slot,i) => slot.id === id && (slot.locked || i === fixedKiller) && slot.level !== level);
      if (protectedCopy) {
        row.reason = 'A locked copy or the fixed attacker must keep its level. All copies of a leveling hero share one level.';
      } else {
        let winner = null;
        for (let index = 0; index < supportTeam.length; index++) {
          const slot = supportTeam[index], changed = slot.id !== id;
          if (changed && (slot.locked || index === fixedKiller || counts[id] >= heroCopyLimit(s,id) ||
              (counts[slot.id] === 1 && required.includes(slot.id)))) continue;
          const trial = copyTeam(supportTeam);
          trial[index].id = id;
          if (!climbing) trial[index].level = level;
          if (changed) delete trial[index].combatStyle;
          if (!climbing) syncLevelingCopies(trial,index);
          const score = scorers[index](trial,null,climbing?level:null);
          const tolerance = winner ? Math.max(Math.abs(winner.score),Math.abs(score)) * 1e-12 : 0;
          if (!winner || score > winner.score + tolerance ||
              (Math.abs(score-winner.score) <= tolerance && !changed && winner.changed)) {
            winner = {score,team:trial,index,changed};
          }
        }
        if (winner) {
          const trialSettings={...s,experienceLeveler:winner.index,...(climbing?{experienceLevelerRank:level}:{})};
          Object.assign(row,experienceRankingDetails(winner.team,trialSettings,winner.index,id,winner.changed?winner.index:null));
        } else {
          row.reason = 'No slot can take this hero while keeping the locks, the boss attacker, the required supports and the three-copy limit.';
        }
      }
      return row;
    }
    return {baseTeam:base.team,baseScore:base.score,baseLevelerIndex,basePlan:base.experiencePlan,
      candidates:DATA.heroes.filter(hero=>candidates.has(hero.id)),compareCandidate};
  }
  function rankExperienceLevelers(rawTeam, settings = {}, allowedIds = DATA.heroes.map(h=>h.id), options = {}) {
    const level = Number(options.level ?? settings.milestoneRunLevel ?? defaults.milestoneRunLevel);
    if (!Number.isInteger(level) || level < 1 || level > 1e6) throw new Error('Choose a comparison level between 1 and 1,000,000.');
    const {candidates,compareCandidate,...base} = experienceRankingBoard(rawTeam,settings,allowedIds,level);
    const rows = candidates.map(hero=>compareCandidate(hero,level));
    rankExperienceRows(rows,'score',false);
    return {level,...base,rows};
  }
  function rankExperienceRows(rows, key, ascending) {
    rows.sort((a,b)=>Number(a[key]===null)-Number(b[key]===null) ||
      (ascending ? a[key]-b[key] : b[key]-a[key]) || a.name.localeCompare(b.name));
    let anchor = null, rank = null;
    rows.forEach((row,i)=>{
      const value=row[key];
      if (value === null) return;
      if (anchor === null || Math.abs(anchor-value) > Math.max(Math.abs(anchor),Math.abs(value))*1e-12) {
        anchor = value; rank = i+1;
      }
      row.rank = rank;
    });
  }
  function experienceUnlockRanges(hero, s, lastLevel, possibleOwners=null, firstLevel=1) {
    const powers=s.experienceSkillPowerMode==='lineup' && s.experienceSkills;
    const affectsXp=effect=>xpChannel(canonicalType(effect.type,s))>=0 || powers && effect.type==='Skill Power';
    // In a climb study the full eligible roster is known. A tier can change
    // the XP objective only through an emitter on the candidate, or an emitter
    // that can use the candidate as a partner. Check all eligible owners,
    // including absent heroes which a later search might bring onto the board.
    const tiers=possibleOwners ? possibleOwners.flatMap(owner=>owner.synergies.filter(effect=>
      effect.tier<=s.maxTier && affectsXp(effect) && (owner.id===hero.id ||
      effect.requires.includes(hero.id) && synergyPartnersNeeded(owner.id,effect,s)>0)).map(effect=>experienceTierLevels[effect.tier-1]))
      : experienceTierLevels.slice(0,s.maxTier);
    const styles=possibleOwners && s.experienceStyle!=='auto'
      ? experienceStyles.filter(style=>style.id===s.experienceStyle) : experienceStyles;
    const levels=new Set([firstLevel,1000,...styles.map(style=>style.level),...tiers]);
    if (powers && s.heroAscensionCounts[hero.id]>0 && s.experienceSkillPowerProfile?.heroAttributes[hero.id]?.secondary>0) levels.add(500);
    const attributes = s.accountExperience?.heroAttributes[hero.id];
    if (s.heroAscensionCounts[hero.id]>0 && attributes?.rankProgressive) levels.add(50);
    if (s.heroAscensionCounts[hero.id]>0 && (attributes?.superChance || attributes?.superAmount)) levels.add(500);
    if (usesPermanentXpRanks(s) && s.experienceSkills && ['archer','ballista','veteran'].includes(hero.id)) {
      const completions=s.experienceMasteryCompletions?.[hero.id] ?? 10;
      for(const rank of experienceMasteryRanks.slice(0,completions)) levels.add(rank);
    }
    for(const milestone of s.experienceLevelerRank==null && !s.experienceUseRunLevel ? hero.milestones : []) {
      if(affectsXp(milestone)) levels.add(milestone.level);
    }
    const starts=[...levels].filter(level=>level>=firstLevel && level<=lastLevel).sort((a,b)=>a-b);
    return starts.map((from,i)=>({from,to:i+1<starts.length?starts[i+1]-1:lastLevel}));
  }
  function experienceRanges(rawTeam, settings={}) {
    const team=cleanTeam(rawTeam), s=settingsFor(settings);
    const leveler=selectedIndex(team,s.experienceLeveler);
    if(leveler===null) throw new Error('Choose a hero to level before planning the climb.');
    return experienceUnlockRanges(heroMap.get(team[leveler].id),s,4500);
  }
  // The game checks cumulative permanent-rank XP. The cost from r to r+1 is
  // the difference between the two thresholds, including at bracket edges.
  const rankCostBrackets = [[100,.02],[250,.01],[400,.01],[500,.01],[1000,.01],
    [1500,.02],[2000,.03],[2500,.05],[3000,.07],[3500,.10],[4250,.13]];
  function experienceRankThreshold(rank, ascensions = 0) {
    if (!Number.isInteger(rank) || rank<1 || rank>4500 || !Number.isSafeInteger(ascensions) || ascensions<0) {
      throw new Error('Choose a permanent rank from 1 to 4,500 and a nonnegative ascension count.');
    }
    if (rank === 1) return 0;
    let xp;
    if (ascensions) {
      xp = 8.9e40 / 5000**3 * (rank-1)**3;
      for (let i=0; i<ascensions && Number.isFinite(xp); i++) xp *= 10+i;
    } else {
      xp = 1000 * (rank-1)**3;
      if (rank>2) xp *= 1+0.05*rank;
      for (const [threshold,rate] of rankCostBrackets) if (rank>threshold) xp *= 1+(rank-threshold)*rate;
    }
    // The game's cumulative threshold rounds halves to the nearest even integer.
    const lower = Math.floor(xp);
    if (xp-lower===0.5) return lower + lower%2;
    return Math.round(xp);
  }
  function createExperienceClimb(rawTeam, settings = {}, allowedIds = DATA.heroes.map(h=>h.id), options = {}) {
    const levelMode=options.levelMode ?? 'permanent';
    if (!['suggest','permanent'].includes(levelMode)) throw new Error('Choose Suggest team levels or permanent ranks for the climb.');
    const scope=options.scope ?? 'team', account=scope==='account';
    if (!account && scope!=='team') throw new Error('Choose an account or team XP climb.');
    const standard=options.costMode==='standard';
    if (standard && (!account || options.levelCosts!=null || options.costForLevel!=null)) {
      throw new Error('The standard comparison uses the shared account climb and its post-ascension XP costs.');
    }
    const addedHeroLevel=options.addedHeroLevel ?? settings.milestoneRunLevel ?? defaults.milestoneRunLevel;
    if (!Number.isInteger(addedHeroLevel)||addedHeroLevel<1||addedHeroLevel>1e6) throw new Error('Choose an added hero level between 1 and 1,000,000.');
    const required=[...new Set([...(settings.requiredHeroes||[]),...['archer','ballista','veteran'].filter(id=>heroMap.has(id))])];
    if (account) {
      required.sort();
      for (const id of required) if (!heroMap.has(id)) throw new Error(`Unknown required hero: ${String(id)}.`);
    }
    // Account climbs always restore skills by rank, even with no save and
    // when the candidate's bought level is explicitly set to follow rank.
    const accountRoles=account ? {accountClimb:true,experienceLeveler:0,experienceHero:'best',experienceAttacker:'best',
      experienceStyle:'auto',experienceOptimizeSupportStyles:true,experienceSupportLevel:addedHeroLevel} : {};
    const from=account?1500:1, to=4500, {levelCosts,costForLevel}=options;
    const s=settingsFor({...settings,...accountRoles,requiredHeroes:required,experienceUseRunLevel:false,experienceLevelerRank:levelMode==='permanent'?from:null});
    // A recently reset support should not change how fast every other hero
    // ranks. The candidate still uses the rank at the start of each range.
    if (standard) s.heroRanks=Object.fromEntries(DATA.heroes.map(hero=>[hero.id,to]));
    // A full curve can be shared with the team planner. A local cost table
    // starts at the account study's first rank instead.
    const costTableStart=levelCosts?.length===to-1?1:from;
    if (levelCosts != null && (!Array.isArray(levelCosts) || levelCosts.length !== to-costTableStart ||
        !levelCosts.slice(from-costTableStart).every(cost=>Number.isFinite(cost) && cost>0))) {
      throw new Error(account?'Supply 3,000 positive XP costs starting at rank 1,500 or a full 4,499-entry table.'
        :'Supply one positive XP cost for each of the 4,499 rank transitions.');
    }
    if (costForLevel != null && (typeof costForLevel !== 'function' || levelCosts != null)) {
      throw new Error('Choose either a rank cost function or a table of costs.');
    }
    const baseTeam=account?[]:cleanTeam(rawTeam), baseLevelerIndex=selectedIndex(baseTeam,s.experienceLeveler);
    if (!account && baseLevelerIndex===null) throw new Error('Choose a hero to level on the Experience team first.');
    const originalId=baseTeam[baseLevelerIndex]?.id, fixedKiller=selectedIndex(baseTeam,s.experienceAttacker);
    // The editor temporarily displays the recipient's comparison level on every
    // copy. Restore its configured support level before choosing another hero.
    for (const slot of baseTeam) if (slot.id===originalId) slot.level=s.experienceSupportLevel;
    const fixed=countsFor(baseTeam.filter((slot,i)=>slot.locked || i===fixedKiller));
    const eligible=new Set(availableHeroIds([...allowedIds,...required,...baseTeam.map(slot=>slot.id)],s,[...required,...Object.keys(fixed)],fixed));
    const candidates=DATA.heroes.filter(hero=>eligible.has(hero.id)), candidateIds=candidates.map(hero=>hero.id);
    const ranges=new Map(candidates.map(hero=>[hero.id,experienceUnlockRanges(hero,s,to-1,candidates,from)]));
    const costMode=standard ? 'standard' : costForLevel || levelCosts ? 'custom' : 'game';
    function targetTeam(id) {
      if (account) {
        // The starting placement is reproducible for every account roster.
        // Fill one of each hero before adding copies if the roster is small.
        const seed=[...new Set([id,...required,...candidateIds])], team=[];
        for (let copy=1;copy<=3;copy++) for (const heroId of seed) {
          if (team.length<10 && copy<=heroCopyLimit(s,heroId)) team.push({id:heroId,level:addedHeroLevel,locked:false,tile:'normal'});
        }
        return {team,index:0,changedSlot:null};
      }
      const team=copyTeam(baseTeam);
      let index=id===originalId?baseLevelerIndex:team.findIndex(slot=>slot.id===id);
      if (id!==originalId && index>=0 && !team[index].locked && index!==fixedKiller) {
        // Selecting the first existing copy usually matches the editor. A
        // locked copy can also receive XP when pinning an additional slot
        // would leave no space for one of the required supports.
        const pinned=team.filter((slot,i)=>slot.locked || i===fixedKiller || i===index);
        const missing=required.filter(requiredId=>!pinned.some(slot=>slot.id===requiredId));
        if (missing.length>team.length-pinned.length) {
          const fixedCopy=team.findIndex((slot,i)=>slot.id===id && (slot.locked || i===fixedKiller));
          if (fixedCopy>=0) index=fixedCopy;
        }
      }
      if (index>=0) return {team,index,changedSlot:null};
      // Suggest team adds an undeployed recipient when there is room. A
      // permanent-rank comparison keeps the imported board's purchased slots.
      if (levelMode==='suggest' && team.length<10) {
        index=team.length;
        team.push({id,level:addedHeroLevel,locked:false,tile:'normal'});
      } else {
        index=team.findLastIndex((slot,i)=>!slot.locked && i!==fixedKiller);
        if (index<0) return null;
        team[index]={...team[index],id,level:levelMode==='suggest'?addedHeroLevel:team[index].level};
        delete team[index].combatStyle;
      }
      return {team,index,changedSlot:index};
    }
    function* stagesFor(id) {
      if (!ranges.has(id)) throw new Error('Choose an eligible hero for the XP climb.');
      const ascensionKnown=Object.hasOwn(s.heroAscensionCounts,id), ascensionCount=s.heroAscensionCounts[id] ?? 0;
      // All post-ascension curves have the same shape. Use the first one as
      // a common scale so the ascension multiplier cancels in relative effort.
      const costAscensionCount=standard ? 1 : ascensionCount;
      const row={id,name:heroMap.get(id).name,ascensionCount,ascensionKnown,costAscensionCount,effort:null,relativeEffort:null,
        rank:null,reason:null,stages:[]};
      const target=targetTeam(id);
      if (!target) {
        row.blockedLevel=from;
        row.reason='No slot can take this hero while keeping the locks and the boss attacker.';
        return row;
      }
      const supportLevel=target.team[target.index].level;
      let effort=0;
      for (const {from:first,to:last} of ranges.get(id)) {
        const trial=copyTeam(target.team);
        const trialSettings={...s,experienceLeveler:target.index,experienceSupportLevel:supportLevel,
          experienceLevelerRank:levelMode==='permanent'?first:null};
        if (levelMode==='suggest') trial[target.index].level=first;
        let suggestion;
        try {
          suggestion=optimizeTeam(trial,trialSettings,'experience',account?candidateIds:allowedIds);
        } catch (error) {
          // Pinning this recipient can leave too few editable slots for the
          // required supports, even if the same roster fits for other heroes.
          if (!/Required heroes|allowed roster cannot fill|Include at least one candidate hero/.test(error.message)) throw error;
          row.blockedLevel=first;
          row.reason=error.message;
          return row;
        }
        if (!Number.isFinite(suggestion.score) || suggestion.score<=0) {
          row.blockedLevel=first;
          row.reason=`The leveler receives no usable boss XP at rank ${first}.`;
          return row;
        }
        let xpCost=0;
        if (costMode!=='custom') {
          xpCost=experienceRankThreshold(last+1,costAscensionCount)-experienceRankThreshold(first,costAscensionCount);
        } else {
          for (let level=first;level<=last;level++) {
            const cost=levelCosts ? levelCosts[level-costTableStart] : costForLevel(level,id);
            if (!Number.isFinite(cost) || cost<=0) throw new Error(`Invalid XP cost for rank ${level}.`);
            xpCost+=cost;
          }
        }
        const stageEffort=xpCost/suggestion.score;
        effort+=stageEffort;
        if (!Number.isFinite(effort) || !(stageEffort>0)) {
          row.blockedLevel=first;
          row.reason='The XP cost is outside the supported numerical range.';
          return row;
        }
        const result=experienceRankingDetails(suggestion.team,trialSettings,target.index,id,target.changedSlot);
        const stage={from:first,to:last,xpCost,effort:stageEffort,...result};
        row.stages.push(stage);
        yield stage;
      }
      row.effort=effort;
      return row;
    }
    function report(completedRows) {
      const rows=completedRows.map(row=>({...row,rank:null,relativeEffort:null}));
      rankExperienceRows(rows,'effort',true);
      for (const row of rows) if (row.effort!==null) row.relativeEffort=row.effort/rows[0].effort;
      return {from,to,costMode,levelMode,scope,baseTeam:copyTeam(baseTeam),baseLevelerIndex,rows};
    }
    const totalStages=[...ranges.values()].reduce((sum,stages)=>sum+stages.length,0);
    return {from,to,candidateIds,totalStages,stagesFor,report};
  }
  function rankExperienceClimb(rawTeam,settings={},allowedIds=DATA.heroes.map(h=>h.id),options={}) {
    const climb=createExperienceClimb(rawTeam,settings,allowedIds,options);
    const rows=climb.candidateIds.map(id=>{
      const stages=climb.stagesFor(id);
      let next=stages.next();
      while (!next.done) next=stages.next();
      return next.value;
    });
    return climb.report(rows);
  }
  function suggestExperienceRange(rawTeam,settings={},allowedIds=DATA.heroes.map(h=>h.id),level=1) {
    const team=cleanTeam(rawTeam), stages=experienceRanges(team,settings);
    const stage=stages.find(range=>level>=range.from && level<=range.to);
    if(!stage) throw new Error('Choose a level between 1 and 4,500.');
    const leveler=selectedIndex(team,settings.experienceLeveler);
    team[leveler].level=stage.from;
    const result=optimizeTeam(team,{...settings,experienceStyle:'auto',experienceAttacker:'best'},'experience',allowedIds);
    const plan=result.experiencePlan;
    return {...result,...stage,style:plan.styleId,attackerIndex:plan.attackerIndex};
  }
  const minimumPlanGain=5;
  function normalizeExperienceMinGain(value) {
    if (typeof value==='string' && value.trim()) value=Number(value);
    return Number.isFinite(value)?Math.max(0,value):minimumPlanGain;
  }
  function planGainRatio(value) {
    const gain=normalizeExperienceMinGain(value);
    // Protect strict equality from roundoff at the cutoff. Zero allows any improvement.
    return gain===0 ? 1 : 1+gain/100+8*Number.EPSILON*Math.max(1,gain/100);
  }
  function worthChanging(proposed,kept,ratio) {
    return proposed>kept && (ratio===1 || proposed/kept>ratio);
  }
  const xpRosterKey=team=>team.map(slot=>slot.id).sort().join(',');
  function teamAtRank(previous,rank) {
    const team=copyTeam(previous.team), target=previous.experiencePlan.levelerIndex;
    team[target].level=rank;
    return syncLevelingCopies(team,target);
  }
  // The displayed gain covers every action shown, including changes of
  // attacker and style. Automatic rank unlocks apply to both payouts.
  function withExperienceGain(row,previousScore) {
    if (previousScore==null) return row;
    const xpGain=previousScore>0 ? 100*(row.score/previousScore-1) : row.score>0 ? null : 0;
    return {...row,previousScore,xpGain};
  }
  function experiencePlanStep(previous,proposed,settings,history=[],minimumGain=settings?.experienceMinGain) {
    if (!previous) return proposed;
    const ratio=planGainRatio(minimumGain);
    const {from,to,evaluated,skillMethod}=proposed;
    function replay(stage,style,attacker) {
      const result=suggestionResult(teamAtRank(stage,from),{...settings,experienceStyle:style,
        experienceAttacker:attacker},'experience',evaluated,skillMethod);
      return {...result,from,to,style:result.experiencePlan.styleId,veteranChoices:proposed.veteranChoices};
    }
    const kept=replay(previous,previous.style,previous.attackerIndex);
    if (!worthChanging(proposed.score,kept.score,ratio)) {
      // Interchangeable slots can move without changing the player's setup.
      const equivalent=groupExperienceRanges([previous,proposed]).length===1;
      return withExperienceGain(equivalent ? proposed : kept,kept.score);
    }
    let row=proposed;
    const roster=xpRosterKey(previous.team);
    if (xpRosterKey(proposed.team)!==roster) {
      // Revisit deferred placements too. A newly worthwhile style or tile
      // change must not hide a marginal hero replacement in the same row.
      let sameHeroes=kept;
      const checked=new Set();
      for (const stage of [previous,...history]) {
        if (xpRosterKey(stage.team)!==roster) continue;
        const key=JSON.stringify(teamAtRank(stage,from));
        if (checked.has(key)) continue;
        checked.add(key);
        const alternative=replay(stage,'auto','best');
        if (alternative.score>sameHeroes.score) sameHeroes=alternative;
      }
      if (!worthChanging(proposed.score,sameHeroes.score,ratio))
        row=worthChanging(sameHeroes.score,kept.score,ratio) ? sameHeroes : kept;
    }
    return withExperienceGain(row,kept.score);
  }
  // Re-score the ordinary planner's legal teams at every unlock. A good
  // late-game roster can work earlier too, with a different killer or style.
  function prepareExperienceRoute(stages, settings) {
    const s=settingsFor({...settings,experienceStyle:'auto',experienceAttacker:'best'});
    const target=s.experienceLeveler;
    const templates=new Map();
    for (const stage of stages) for(const candidate of [stage,...(stage.veteranChoices||[])]) {
      const team=copyTeam(candidate.team);
      team[target].level=1;
      syncLevelingCopies(team,target);
      templates.set(JSON.stringify(team),team);
    }
    const teams=[...templates.values()], rosters=teams.map(xpRosterKey);
    // Keep a stable index for each actual setup. An older style/attacker
    // must remain selectable even after it stops being the best choice.
    const setups=new Map();
    const candidates=stages.map(({from,to})=>{
      const bestByRoster=new Map();
      const current=teams.map((template,index)=>{
        const team=copyTeam(template);
        team[target].level=from;
        syncLevelingCopies(team,target);
        const plan=evaluate(team,s,true).experiencePlan;
        const {styleId:style,attackerIndex,score}=plan;
        const key=[index,style,attackerIndex].join(':');
        if (!setups.has(key)) setups.set(key,{index,style,attackerIndex,id:setups.size});
        const roster=rosters[index];
        bestByRoster.set(roster,Math.max(score,bestByRoster.get(roster)??0));
        return {team,score,key};
      });
      const options=Array.from(setups,([key,setup])=>{
        const {index,style,attackerIndex}=setup;
        const best=current[index], team=best.team;
        const score=best.key===key ? best.score : evaluate(team,{...s,experienceStyle:style,
          experienceAttacker:attackerIndex},true).metrics.experience;
        return {...setup,team,score,attacker:team[attackerIndex].id};
      });
      const bestScore=Math.max(...options.map(o=>o.score));
      for (const option of options) {
        const ratio=bestScore>0 ? option.score/bestScore : 1;
        option.loss=ratio>=1-1e-12 ? 0 : 100*(1-ratio);
      }
      return {from,to,bestScore,bestByRoster,options};
    });

    // Multiset distance counts individual replacements, ignoring permutations.
    function unmatched(before,after,key) {
      const pool=before.map(key);
      for (const entry of after.map(key)) {
        const match=pool.indexOf(entry);
        if (match>=0) pool.splice(match,1);
      }
      return pool.length;
    }
    const placement=(slot,i)=>JSON.stringify([slot.id,slot.level,slot.tile,slot.combatStyle||'grandMaster',
      slot.locked || i===target ? i : null]);
    const transitions=teams.map(before=>teams.map(after=>({
      swaps:unmatched(before,after,slot=>slot.id),moves:unmatched(before,after,placement)
    })));
    function preferable(a,b) {
      if (!b) return true;
      if (a.swaps!==b.swaps) return a.swaps<b.swaps;
      if (a.moves!==b.moves) return a.moves<b.moves;
      return a.loss<b.loss;
    }
    // Dynamic programming keeps the cheapest path to each ending setup.
    // Only use level-weighted XP loss to break ties after swaps and moves.
    return function routeForLimit(maxLoss,minimumGain=s.experienceMinGain) {
      const ratio=planGainRatio(minimumGain);
      // Reuse the scores at each unlock when either setting changes.
      function canFollow(stage,id,option) {
        if (id===option.id) return true;
        const before=stage.options[id];
        const baseline=transitions[before.index][option.index].swaps
          ? stage.bestByRoster.get(rosters[before.index]) : before.score;
        return worthChanging(option.score,baseline,ratio);
      }
      // A tight loss budget can conflict with the requested gain. Find
      // the smallest feasible peak loss under this call's change rules.
      let peaks=candidates[0]?.options.map(option=>option.loss)??[];
      for (const stage of candidates.slice(1)) {
        peaks=stage.options.map(option=>{
          let best=Infinity;
          for (let id=0;id<peaks.length;id++) {
            if (peaks[id]<best && canFollow(stage,id,option)) best=peaks[id];
          }
          return Math.max(option.loss,best);
        });
      }
      const minimumLoss=Math.min(...peaks);
      const limit=Math.max(minimumLoss,Number.isFinite(maxLoss)?Math.min(100,Math.max(0,maxLoss)):0);
      let paths=[{option:null,swaps:0,moves:0,loss:0}];
      for (const stage of candidates) {
        const {from,to,options}=stage;
        const next=[];
        for (const option of options) {
          if (option.loss>limit+1e-10) continue;
          let best;
          for (const prev of paths) {
            const before=prev.option;
            if (before && !canFollow(stage,before.id,option)) continue;
            const change=before && transitions[before.index][option.index];
            const path={option,prev,swaps:prev.swaps+(change?.swaps??0),
              moves:prev.moves+(change?.moves??0)+(before && before.attacker!==option.attacker?1:0),
              loss:prev.loss+option.loss*(to-from+1)};
            if (preferable(path,best)) best=path;
          }
          if (best) next.push(best);
        }
        paths=next;
      }
      let winner=paths.reduce((a,b)=>preferable(b,a)?b:a);
      const swaps=winner.swaps;
      const chosen=[];
      while (winner.option) { chosen.push(winner.option); winner=winner.prev; }
      chosen.reverse();
      const rows=[];
      for (const [i,option] of chosen.entries()) {
        const {from,to,bestScore,options}=candidates[i];
        const replay=team=>suggestionResult(team,{...s,experienceStyle:option.style,
          experienceAttacker:team.indexOf(option.team[option.attackerIndex])},'experience',stages[i].evaluated,stages[i].skillMethod);
        let result=replay(option.team);
        if (i>0) {
          // Preserve slots if changing the order does not affect rounding or
          // which copy supplies the active skill. Rebuild the payout details.
          const aligned=alignExperienceSlots(rows[i-1].team,option.team,target);
          const trial=replay(aligned);
          if (Math.abs(trial.score-result.score)<=result.score*1e-12 &&
              trial.experiencePlan.styleId===result.experiencePlan.styleId &&
              aligned[trial.attackerIndex].id===option.attacker) result=trial;
        }
        const row={...result,from,to,style:result.experiencePlan.styleId,bestScore,xpLoss:option.loss,veteranChoices:stages[i].veteranChoices};
        rows.push(withExperienceGain(row,i ? options[chosen[i-1].id].score : null));
      }
      return {rows,swaps,minimumLoss};
    };
  }
  function alignExperienceSlots(previous,team,target) {
    const aligned=team.slice();
    const free=team.map((slot,i)=>i).filter(i=>i!==target && !team[i].locked);
    const pool=free.slice();
    // Only reorder unlocked supports within a bought level.
    for (const exact of [true,false]) for (const i of [...free]) {
      const j=pool.find(j=>team[j].level===team[i].level && previous[i].id===team[j].id &&
        (!exact || previous[i].tile===team[j].tile));
      if (j===undefined) continue;
      aligned[i]=team[j];
      free.splice(free.indexOf(i),1);
      pool.splice(pool.indexOf(j),1);
    }
    for (const i of free) {
      const j=pool.findIndex(j=>team[j].level===team[i].level);
      aligned[i]=team[pool.splice(j,1)[0]];
    }
    return aligned;
  }
  function groupExperienceRanges(stages) {
    const groups = [];
    let previous;
    for (const stage of stages) {
      const roster = [], placements = [];
      let attacker, attackerTile;
      stage.team.forEach((slot, index) => {
        const leveler = index === stage.experiencePlan.levelerIndex;
        const levelingCopy = slot.id === stage.team[stage.experiencePlan.levelerIndex].id;
        // Preserve fixed slots. Unlocked supports with the same build can
        // trade places, including interchangeable copies of the attacker.
        const fixedSlot = leveler || slot.locked ? index : null;
        const copy = JSON.stringify([fixedSlot, !!slot.locked, leveler, slot.id, levelingCopy ? null : slot.level,
          levelingCopy?null:(slot.combatStyle||'grandMaster')]);
        roster.push(copy);
        placements.push(JSON.stringify([copy,slot.tile]));
        if (index === stage.attackerIndex) { attacker = copy; attackerTile = slot.tile; }
      });
      const setup = {style:stage.style, attacker, attackerTile,
        roster:JSON.stringify(roster.sort()), placements:JSON.stringify(placements.sort())};
      const changes = [];
      if (previous) {
        if (previous.style !== setup.style) changes.push('style');
        if (previous.attacker !== attacker || previous.placements === setup.placements && previous.attackerTile !== attackerTile) {
          changes.push('attacker');
        }
        if (previous.roster !== setup.roster) changes.push('lineup');
        else if (previous.placements !== setup.placements) changes.push('tiles');
      }
      const last = groups.at(-1);
      if (last && last.to + 1 === stage.from && !changes.length) {
        last.to = stage.to;
        last.stages.push(stage);
      } else {
        groups.push({from:stage.from, to:stage.to, stages:[stage], changes});
      }
      previous = setup;
    }
    return groups;
  }
  root.HeroEngine = {availableHeroIds,heroCopyLimit,evaluate,experienceRollPayout,rankMilestoneSupport,rankExperienceLevelers,createExperienceClimb,rankExperienceClimb,experienceRankThreshold,normalizeHeroAscensionCounts:normalizeHeroIntegerMap,xpRankingReference,damageRankingReference,optimizeTeam,optimizePlacements,optimizeExperienceSupportStyles,experienceRanges,suggestExperienceRange,experiencePlanStep,minimumPlanGain,normalizeExperienceMinGain,prepareExperienceRoute,groupExperienceRanges,experienceStyles,experienceTierLevels,experienceSkillsFor,compareExperienceAttackers,compareExperienceAttackerTiles,compareExperienceLevelerTiles:compareExperienceAttackerTiles,normalizeExperienceReference,captureExperienceReference,defaultExperienceReference,upgradeExperienceReference,normalizeDamageCritAmounts,normalizeDamageCritRanks,heroCritChances,normalizeAccountExperience,normalizeAccountMapTiles,normalizeAstralTiles,mapIdFor,normalizeGoldGameProfile,normalizeExperienceSkillPowerProfile,normalizeChanceReference,defaultChanceReferences,captureChanceReference,chanceDetailsFor,compareGoldAttackerTiles,compareDamageAttackerTiles,damageSkillDefinitions,damageSupportDefinitions,statMode,canonicalType,teamSynergyCheck,synergyActive,synergyPartnersNeeded,cleanTeam,settingsFor,normalizeHeroAscensions,ascensionLevelCaps,ascensionFactors,makeScorer,defaults,merge,styleFor,mapFor,scalesFor,tierScale,milestoneValue,synergyValue,chances,normalizeAccountEnergy,damageSkillFor,damageSupportFor,tagFocuses,effectiveSkillPower};
})(typeof window !== 'undefined' ? window : globalThis);
