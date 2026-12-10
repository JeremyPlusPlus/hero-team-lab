'use strict';
const assert = require('node:assert/strict');
const {test} = require('node:test');
const {gzipSync} = require('node:zlib');
global.window = {};
require('../plist-save.js');
require('../game-save.js');
const macFixture = require('./fixtures/mac-playerprefs.json');
const read = window.IdleHeroSave.readGoldExport;
const header = '[HKEY_CURRENT_USER\\Software\\Swell Games LLC\\IdleHeroTD]';

function registry(save, {encoding = 'utf16le', key = header, packed} = {}) {
  const base64 = packed ?? gzipSync(JSON.stringify(save)).toString('base64');
  const hex = Array.from(Buffer.from(base64 + '\0'), ch => ch.toString(16).padStart(2, '0'));
  const lines = [];
  for (let i = 0; i < hex.length; i += 20) lines.push(hex.slice(i, i+20).join(','));
  const text = ['\ufeffWindows Registry Editor Version 5.00', '', key,
    '"secret_h123"=hex:ff,ff',
    '"NewUserData_h991587992"=hex:' + lines.join(',\\\r\n  '),
    '[HKEY_CURRENT_USER\\Software\\Other]', '"NewUserData_h991587992"=hex:00'].join('\r\n');
  return Buffer.from(text, encoding);
}

function fixture() {
  const prefabs = Array(34).fill(null);
  prefabs[25] = {heroId:0, activeAttributePreset:1, ascensionLevel:1, rank:249,
    rankSuperGoldChance:10, rankUltraGoldChance:9, presetName_p1:'Gold'};
  prefabs[31] = {heroId:0, activeAttributePreset:1, rank:1, ascensionLevel:0,
    rankSuperGoldChance:2, rankUltraGoldChance:2, presetName_p2:'Gold', presetUnlocked_p2:true,
    rankSuperGoldChance_p2:4, rankUltraGoldChance_p2:5};
  prefabs[33] = {heroId:0, activeAttributePreset:1, ascensionLevel:1, rank:500,
    rankUltraGoldChance:0, rankUltraGoldChance_p2:10, rankSuperGoldChance_p2:7,
    presetName_p2:'Gold', presetUnlocked_p2:true, ascGoldMult:14, ascSynergyBonus:0, ascMilestoneBonus:5,
    preAscensionData:JSON.stringify({ascGoldMult:99}), unrelated:'private-test-marker'};
  const slot = (heroId, placementNum, activeAttributePreset, isSupport) => JSON.stringify({
    heroId, placementNum, activeAttributePreset, targetSkillSupport:isSupport,
    combatStyle:28, level:{fakeValue:1234, fakeValueActive:true}
  });
  return {listHeroDataPrefabs:prefabs.map(h => h && JSON.stringify(h)),
    map1PresetNames:['', '', 'GoldPush'], map1Preset3HeroData:[slot(33,1,2,false),slot(25,0,1,true)],
    map1Slots_equipped:[4,4], map2Slots_equipped:[6,9],
    prestigeBonusGoldChance:15, tournBonusGoldChance:15, ticketSuperGoldChance:10, chalGoldSkillKills:true,
    prestigeUltraGoldChance:10, ultimusUltraGoldChance:10, ticketUltraGoldChance:10,
    runeUltraGoldChance:25, lbIconMastery4:true, prestigeVideoAdUltraGoldChance:5, spellKillGold:25,
    supTechLevelMilestones:10, masteryMilestoneBonus:5, map2Slots_gold:99,
    statHighestWave:50000, map2Slots_milestoneBonus:7, map2Slots_synergyBonus:5, map2Slots_skillPowerPct:6, map2Slots_rankExpPct:8,
    map2Perks_equipped:[9,15], map2Perks_synergy56:2, map2Perks_synergy78:8, map2Perks_masterySkillPower:3,
    masteryMapPerks:3,
    playerName:'private-test-marker', unrelated:'private-test-marker'};
}

test('reads an exact .reg key, resolves Snow Fort slots and stored loadouts, and returns only calculator fields', async () => {
  const result = await read(registry(fixture()));
  assert.deepEqual(result.accountGold, {superChance:45, ultraChance:48, spellSuperChance:25, spellUltraChance:10, adUltraChance:5});
  assert.equal(result.settings.milestoneScale, 1.875);
  assert.equal(result.settings.goldKillGoldTile, 2475);
  assert.deepEqual([result.settings.mapT56, result.settings.mapT7, result.settings.mapMastery], [24,0,7]);
  assert.deepEqual([result.milestoneTilePercent,result.synergyTilePercent,result.skillTilePercent],[14,5,12]);
  assert.deepEqual(result.experienceSettings, {experienceBaseRankXp:100,experienceTile:16, damageSkillTileBoost:12,
    experienceMilestoneTilePercent:14, experienceSynergyTilePercent:5, experienceMasteryCompletions:{}});
  assert.deepEqual(result.heroAscensions.crusader,{killGoldLevel:14,synergyLevel:0,milestoneLevel:5});
  const [preset] = result.presets;
  assert.equal(preset.name, 'GoldPush');
  assert.equal(preset.presetNumber, 3);
  assert.equal(preset.unsupportedReason, null);
  assert.equal(preset.attackerIndex, 1);
  assert.deepEqual(preset.team.map(({id, level, tile}) => [id, level, tile]), [['hunter',1234,'skill'],['crusader',1234,'milestone']]);
  assert.deepEqual(preset.heroChances.crusader, [7,10]);
  assert.deepEqual(preset.heroChances.hunter, [10,0]);
  assert.deepEqual(preset.heroChances.rogue, [2,2], 'a new attacker keeps its active attributes even when another loadout is named Gold');
  assert.ok(!JSON.stringify(result).includes('private-test-marker'));
});

test('binary Mac string and data preferences import the same account and presets as a registry export', async () => {
  const expected = await read(registry(macFixture.account));
  assert.deepEqual(expected.heroCopies, {militia:2});
  assert.equal(expected.accountExperience.superChance, 13);
  assert.equal(expected.experiencePresets[0].team[0].level, 1600);
  // Python plistlib generated these binary plists from the synthetic account.
  // Their top-level save values are a string, raw gzip data, and text data with a terminal NUL.
  for (const kind of ['binaryString', 'binaryGzipData', 'binaryTextData']) {
    const bytes = Buffer.from(macFixture[kind], 'base64');
    const imported = await window.IdleHeroSave.readExport(bytes, 'plist');
    assert.deepEqual(imported, expected, kind);
  }
});

test('Mac imports reject absent top-level saves and damaged binary plist tables', async () => {
  const nested = Buffer.from(macFixture.binaryNestedOnly, 'base64');
  const original = Buffer.from(macFixture.binaryString, 'base64');
  const wrongTop = Buffer.from(original);
  wrongTop.writeBigUInt64BE(0xffffffffffffffffn, wrongTop.length - 16);
  const wrongTable = Buffer.from(original);
  wrongTable.writeBigUInt64BE(BigInt(wrongTable.length), wrongTable.length - 8);
  const badWidth = Buffer.from(original);
  badWidth[badWidth.length - 25] = 0;
  for (const bytes of [nested, original.subarray(0, 18), wrongTop, wrongTable, badWidth]) {
    await assert.rejects(window.IdleHeroSave.readExport(bytes, 'plist'), Error);
  }
});

test('uses actual recorded loadouts, historical numeric levels, automation and an unambiguous attacker', async () => {
  const save = fixture();
  const hunter = JSON.parse(save.listHeroDataPrefabs[25]);
  hunter.presetName_p1 = 'First'; hunter.rank = 99;
  save.listHeroDataPrefabs[25] = hunter;
  const crusader = JSON.parse(save.map1Preset3HeroData[0]);
  crusader.level = 47;
  delete crusader.targetSkillSupport;
  save.map1Preset3HeroData[0] = crusader;
  save.statHighestWave = 24999;
  Object.assign(save, {isAutomationActive:true, functionActive5:2, functionEffectGoldLevel:10, workshopLevelIdleGoldSuper:4});
  const result = await read(registry(save,{encoding:'utf8'}));
  const [preset] = result.presets;
  assert.equal(result.accountGold.superChance, 57);
  assert.equal(result.settings.goldKillGoldTile, 0);
  assert.deepEqual(result.experienceSettings, {experienceBaseRankXp:100,experienceTile:0, damageSkillTileBoost:0,
    experienceMilestoneTilePercent:0, experienceSynergyTilePercent:0, experienceMasteryCompletions:{}});
  assert.ok(preset.team.every(slot => slot.tile === 'normal'));
  assert.equal(preset.attackerIndex, null);
  assert.equal(preset.team[1].level, 47);
  assert.deepEqual(preset.heroChances.hunter, [0,0]);
  assert.deepEqual(preset.heroChances.rogue, [2,2]);
  assert.deepEqual(preset.heroChances.crusader, [7,10]);
});

test('does not import unsupported or partially recognized lineups as complete', async () => {
  for (const changes of [{heroId:75},{combatStyle:1},{placementNum:0},{level:null}]) {
    const save = fixture();
    save.map1Preset3HeroData[0] = {...JSON.parse(save.map1Preset3HeroData[0]), ...changes};
    const {presets:[preset]} = await read(registry(save));
    assert.ok(preset.unsupportedReason);
    assert.equal(preset.attackerIndex, null);
  }
});

test('Experience presets distinguish permanent rank and ascension count from bought levels and upgrade ranks', async () => {
  const save = fixture();
  const hunter = JSON.parse(save.listHeroDataPrefabs[25]);
  hunter.rank = {fakeValueActive:true, fakeValue:250};
  hunter.ascensionLevel = {fakeValueActive:true, fakeValue:8};
  save.listHeroDataPrefabs[25] = hunter;
  save.listHeroDataPrefabs[27] = {skillMasteryTotalCompletions:140};
  save.listHeroDataPrefabs[32] = {skillMasteryTotalCompletions:4};
  save.listHeroDataPrefabs[33] = {...JSON.parse(save.listHeroDataPrefabs[33]), ascensionLevel:undefined};
  save.map1PresetNames[0] = 'XP';
  save.map1Preset1HeroData = save.map1Preset3HeroData.map(record => {
    const slot = JSON.parse(record);
    return {...slot, combatStyle:slot.heroId === 25 ? 28 : 24};
  });
  const result = await window.IdleHeroSave.readExport(registry(save));
  assert.deepEqual(result.heroAscensionCounts, {hunter:8, rogue:0});
  assert.deepEqual(result.heroRanks, {hunter:250, rogue:1, crusader:500});
  assert.deepEqual(result.experienceSettings.experienceMasteryCompletions, {archer:10, ballista:4});
  const xp = result.experiencePresets[0];
  assert.equal(xp.unsupportedReason, null);
  assert.equal(xp.attackerIndex, 1);
  assert.deepEqual(xp.team.map(({id,level,rank,combatStyle}) => [id,level,rank,combatStyle]),
    [['hunter',1234,250,'grandMaster'],['crusader',1234,500,'industrialist']]);
  assert.match(result.presets[0].unsupportedReason, /Grand Master/);
  delete hunter.rank;
  const incomplete = await read(registry(save));
  assert.match(incomplete.experiencePresets[0].unsupportedReason, /permanent rank/);
  assert(!Object.hasOwn(incomplete.heroRanks, 'hunter'));
});

test('each XP preset resolves skill attributes for its providers and keeps purchased ranks for future ranks', async () => {
  const save = fixture();
  Object.assign(save,{prestigeSkillPower:2,prestigeSkillPower2:3,tournSkillPower:4,ticketSkillPower:5,
    gemsSkillPower:6,masterySkillPower:7,chalMageKills:true,chalSkillKills:true,lbIconGems5:true,
    bgChal_totalRanks_100k:true,fontColorChallengeCompleted:Array.from({length:10},(_,i)=>i===9),
    runeMasterSkillPowerPct:9,spellHeroSkillPower:22});
  save.listHeroDataPrefabs[27] = {rank:25,ascensionLevel:1,activeAttributePreset:2,rankSkillPower:2,rankSkillPower2:6,
    rankSkillPower_p1:3,rankSkillPower2_p1:9,rankSkillPower_p2:0,rankSkillPower2_p2:0,rankSkillPower_p3:3,rankSkillPower2_p3:9};
  save.listHeroDataPrefabs[32] = {rank:5000,activeAttributePreset:1,rankSkillPower:1,rankSkillPower2:7};
  const slot = (placementNum,activeAttributePreset) => ({heroId:27,placementNum,level:15000,combatStyle:28,activeAttributePreset});
  save.map1PresetNames = ['Identical stats','Mixed stats','GoldPush'];
  save.map1Preset1HeroData = [slot(0,1),slot(1,3)];
  save.map1Preset2HeroData = [slot(0,1),slot(1,2)];
  const {experiencePresets:[same,mixed,other]} = await read(registry(save));
  assert.deepEqual(same.experienceSkillPowerProfile,{accountFlat:93,runePercent:9,spellLevel:22,
    heroAttributes:{archer:{primary:3,secondary:9},ballista:{primary:1,secondary:7}}});
  assert.deepEqual(other.experienceSkillPowerProfile.heroAttributes.archer,{primary:2,secondary:6});
  assert.equal(mixed.unsupportedReason,null);
  assert.equal(mixed.experienceSkillPowerProfile,null);
  assert.match(mixed.experienceSkillPowerIssue,/different Skill Power attributes/);
});

test('rejects unrelated, empty and damaged exports without including private values in errors', async () => {
  await assert.rejects(read(registry(fixture(), {key:'[HKEY_CURRENT_USER\\Software\\Other]'})), /does not contain/);
  await assert.rejects(read(registry(fixture(), {packed:'private-test-marker'})), /unrecognized encoding/);
  await assert.rejects(read(registry(fixture(), {packed:Buffer.from('private-test-marker').toString('base64')})), /compressed game save/);
  await assert.rejects(read(registry({listHeroDataPrefabs:[], map1PresetNames:[]})), /readable hero data/);
});

test('account import reads active attributes, owned copies and pre-team XP even without Snow Fort presets', async () => {
  const save = fixture();
  delete save.map1PresetNames;
  Object.assign(save,{
    prestigeBonusExpChance:3,tournBonusExpChance:5,isAutomationActive:true,functionActive7:4,
    functionEffectExpLevel:7,workshopLevelIdleExpSuper:3,
    ultimusUltraExpChance:10,ticketUltraExpChance:7,runeUltraExpChance:7,lbIconMastery6:true,
    researchBonusExpAmt:10,tournBonusExpAmt:20,runeBonusExpAmt:40,bgChalSuperExpProcs:true,
    ultimusUltraExpAmount:10,chalUltraExpTrainers:true,bgChalUltraExpProcs:true,
    fontColorChallengeCompleted:Array.from({length:15},(_,i)=>i===14),bpKillExp_double:12345.5,
    techKillExp:2,supTechExp1Bonus:1,ticketRankExp1:2,lbIconPrestige4:true,
    researchCritChance:3,techCritChance:5,runeCritChance:7,ticketCritChance:9,wavePerkCritChance:99,
    prestigeSuperCritChance:2,tournSuperCritChance:4,ticketSuperCritChance:6,gemsSuperCritChance:8,runeSuperCritChance:10,
    functionActive2:1,functionEffectDamageLevel:8,workshopLevelIdleDamageSuper:3,ultimusUltraCritChance:4,runeUltraCritChance:3,
    lbIconMastery2:true,chalKills25mSingleHero:true,
    map2Slots_damage:8
  });
  save.listHeroDataPrefabs[27] = {rank:500, numCards:{inited:true,currentCryptoKey:116,hiddenValue:119}, activeAttributePreset:1,
    rankSuperExpChance:7,rankSuperExpAmount:2,rankSkillPower:5,rankSkillPower2:9,rankKillExp:6,rankKillExp2:140,rankBossExp:4,
    rankAttSpeed:7,rankCritChance:4,rankSuperCritChance:5,rankUltraCritChance:1};
  save.listHeroDataPrefabs[25] = {...JSON.parse(save.listHeroDataPrefabs[25]),rankCritChance:9,rankSuperCritChance:3,rankUltraCritChance:7};
  save.listHeroDataPrefabs[33] = {...JSON.parse(save.listHeroDataPrefabs[33]),numCards:0};
  const result = await read(registry(save));
  assert.deepEqual(result.presets,[]);
  assert.deepEqual(result.experiencePresets,[]);
  assert.deepEqual(result.heroCopies,{archer:3,crusader:0});
  assert.deepEqual(result.heroChances.crusader,[0,0], 'use the active loadout rather than an unrelated saved preset');
  assert.deepEqual(result.experienceSkillPowerProfile.heroAttributes.archer,{primary:5,secondary:9});
  const {heroAttributes,...rolls} = result.accountExperience;
  assert.deepEqual(heroAttributes.archer,{superChance:7,superAmount:2,rankFlat:6,rankProgressive:140,bossExp:4});
  assert.equal(result.immortalAttributes.heroSpeedRanks.archer,7);
  assert.deepEqual(result.immortalAttributes.heroCritRanks.archer,{normal:4,super:5,ultra:1});
  assert.deepEqual(result.immortalAttributes.heroCritRanks.hunter,{normal:9,super:3,ultra:0});
  assert.deepEqual(result.accountDamage,{normalChance:24,superChance:36,ultraChance:21});
  assert.deepEqual([result.immortalAttributes.baseCritChance,result.immortalAttributes.baseSuperChance,
    result.immortalAttributes.baseUltraChance],[24,36,21]);
  assert.deepEqual(rolls,{superChance:14,ultraChance:26,superAmount:1.5*2*3*1.25*1.3,ultraAmount:2*2*1.5*3.5});
  assert.equal(result.experienceSettings.experienceBaseRankXp,100+12345.5+10+6+5);
  assert.equal(result.settings.damageTile,200);
  assert.equal(result.settings.damageMasteryTileBoost,12);
});

test('XP presets use the saved roll attributes for candidate heroes and reject conflicting duplicate loadouts', async () => {
  const save = fixture();
  save.listHeroDataPrefabs[33] = {...JSON.parse(save.listHeroDataPrefabs[33]),rankSuperExpChance_p2:4,rankSuperExpAmount_p2:5};
  const {accountExperience,experiencePresets:[preset]} = await read(registry(save));
  assert.deepEqual(accountExperience.heroAttributes.crusader,{superChance:0,superAmount:0,rankFlat:0,rankProgressive:0,bossExp:0});
  assert.deepEqual(preset.experienceHeroAttributes.crusader,{superChance:4,superAmount:5,rankFlat:0,rankProgressive:0,bossExp:0});
  assert.deepEqual(preset.experienceHeroAttributes.rogue,accountExperience.heroAttributes.rogue);
  save.map1Preset3HeroData.push({...JSON.parse(save.map1Preset3HeroData[0]),placementNum:2,activeAttributePreset:1});
  save.map2Slots_equipped.push(0);
  const mixed=await read(registry(save));
  assert.match(mixed.experiencePresets[0].unsupportedReason,/different XP payout attributes/);
  assert.deepEqual(mixed.accountExperience,accountExperience);
});
