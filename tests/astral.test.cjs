'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const slot = (id, tile='normal') => ({id, tile, level:25});
const heroes = [
  {id:'attacker'}, {id:'rogue'}, {id:'crusader'},
  {id:'boost',milestones:[{level:1,global:true,type:'Ultra Gold Chance',value:10}]},
  {id:'choice', milestones:[{level:1,global:true,type:'Kill Gold',value:40}],
    synergies:[{tier:1,requires:['attacker'],global:true,type:'Ultra Gold Chance',value:10}]},
  {id:'support', synergies:[5,6,7].map(tier => ({
    tier, requires:['attacker'], global:true, type:'Super Gold Chance', value:10
  }))}
].map(hero => ({name:hero.id, milestones:[], synergies:[], ...hero}));
const context = vm.createContext({window:{HERO_DATA:{meta:{statAliases:{}}, heroes}}});
vm.runInContext(fs.readFileSync(path.join(__dirname,'..','engine.js'),'utf8'),context);
const E = context.window.HeroEngine;
const plain = {grandMaster:false, accountSynergyBoosts:false, milestoneScale:1, tournamentMilestoneBonus:0, goldHero:0, goldSkills:false,
  damageSkills:false, damageSupportSkills:false, experienceSkills:false};
const astral = {...plain, mapId:'astral', goldMimicGoldBonus:0,
  chanceReferences:{gold:{mode:'preTeam', totals:[40,70,25]}}};
const astralTiles = {milestoneTilePercent:12, synergyTilePercent:20, skillTilePercent:10,
  goldKillGoldTile:150, damageTile:50, experienceTile:16};
function near(actual, expected) {
  assert.ok(Math.abs(actual-expected) <= 1e-10*Math.max(1,Math.abs(expected)), `${actual} vs ${expected}`);
}
function check(team, settings, focus, expected) {
  const result = E.evaluate(team,settings);
  near(result.metrics[focus], expected);
  near(E.makeScorer(settings,focus,team)(team), expected);
  return result;
}

test('Astral replaces Snow Fort tier, mastery and speed perks while retaining tile boosts', () => {
  const team = [slot('attacker'),slot('support','synergy')];
  for (const [mapId, enabled] of [['snowFort',true],['none',false]]) {
    const current = E.evaluate(team,{...plain,mapId});
    const legacy = E.evaluate(team,{...plain,snowFort:enabled});
    near(current.metrics.gold,legacy.metrics.gold);
    assert.equal(current.map.enabled,enabled);
    near(current.map.attackSpeed,enabled ? .8 : 1);
    near(current.global.synergy['Super Gold Chance'],enabled ? 24+24+19 : 30);
  }
  const result = E.evaluate(team,{...astral,astralTiles,
    accountMapTiles:{milestoneTilePercent:20,synergyTilePercent:10,skillTilePercent:20},
    goldGameProfile:{heroChances:{},milestoneTilePercent:20,synergyTilePercent:10,skillTilePercent:20}});
  assert.equal(result.map.enabled,true);
  for (const key of ['tier56','tier7','mastery','attackSpeed']) near(result.map[key],1);
  near(result.global.synergy['Super Gold Chance'],36);
  near(result.heroes[0].bonuses['Super Gold Chance'],36+76);
  near(result.metrics.damage,1);
});

test('Astral applies once globally and spills each chance into its own tier before Divine', () => {
  // Super 116%, Ultra 108%, Divine 25%. The last roll triples the Ultra payout on one in four kills.
  const team = [slot('attacker'),slot('attacker')];
  const index = 8.64 * 4.82 * 1.8 * 2.91 * 1.4 * (.75 + .25*3);
  const result = check(team,astral,'gold',index);
  for (const [type,value] of Object.entries({'Kill Gold':8.64,'Super Gold Amount':4.82,
    'Ultra Gold Amount':2.91,'Super Gold Chance':76,'Ultra Gold Chance':38,'Rank Exp Multiplier':.25})) {
    near(result.global.map[type],value);
  }
  const mimic = check(team,{...astral,goldMimicFarming:true},'gold',index*9*30).heroes[0].goldSkill.mimic;
  near(mimic.superOverflowFactor,1.8);
  near(mimic.ultraOverflowFactor,1.4);
  near(mimic.divineProbability,.25);
});

test('Gold support rankings include Astral on both sides of the comparison', () => {
  const report = E.rankMilestoneSupport(astral,{level:25,grandMasterCount:0});
  const boost = report.heroes.find(h => h.id==='boost');
  near(boost.bonuses['Ultra Gold Chance'],10);
  near(boost.multipliers.gold,1.9/1.4);
  near(report.heroes.find(h => h.id==='attacker').multipliers.gold,1);
});

test('recording on Astral keeps the observed totals and removes its contributions on Snow', () => {
  const team = [slot('attacker')];
  const gold = E.captureChanceReference(team,astral,'gold',[86,58,0]);
  assert.deepEqual(Array.from(gold.contributions),[76,38,0]);
  const replay = {...astral,chanceReferences:{gold}};
  check(team,replay,'gold',8.64*(.14 + .86*3*4.82*(.42 + .58*3*2.91))/9);
  check(team,{...replay,mapId:'snowFort'},'gold',(.9 + .1*3*(.8 + .2*3))/9);
});

test('Astral Gold suggestions use the map’s own skill and killer tiles and keep Golden Arrows separate', () => {
  const team = [slot('crusader'),slot('rogue')];
  const kill = 8.64*2.5;
  for (const goldMimicFarming of [false,true]) {
    const settings = {...astral,astralTiles,goldMimicFarming,goldSkills:true,goldRogueBonus:100,
      goldCrusaderBonus:200,goldCrusaderAttacks:1};
    const placed = E.optimizePlacements(team,settings,'gold');
    assert.deepEqual(Array.from(placed.team,s => s.tile),['killGold','skill']);
    const expected = kill*2.1*4.82*1.8*2.91*1.4*1.5*(goldMimicFarming ? 9*30 : 1) + kill;
    near(placed.score,expected);
    near(check(placed.team,settings,'gold',expected).heroes[0].goldSkill.attackGold,kill);
    near(E.compareGoldAttackerTiles(placed.team,settings).killGold.score,expected);
  }
});

test('placement search can favor an Ultra synergy over Kill Gold when Astral reaches the cap', () => {
  const team = [slot('attacker'),slot('choice')];
  const settings = {...astral,astralTiles:{...astralTiles,milestoneTilePercent:20},
    goldMimicFarming:true,chanceReferences:{gold:{mode:'preTeam',totals:[100,52,0]}}};
  // 52 + 38 + 10 = 100. Two more synergy points give ×1.10, beating the milestone’s 1.48 / 1.40.
  const placed = E.optimizePlacements(team,settings,'gold');
  assert.equal(placed.team[1].tile,'synergy');
  const expected = 30*9 * 8.64*2.5*1.4 * 4.82*4.8 * 2.91*1.1;
  near(placed.score,expected);
  check(placed.team,settings,'gold',expected);
});

test('the Astral Rank XP penalty scales the killer’s reward once with and without a leveler', () => {
  const team = [slot('attacker')];
  for (const experienceLeveler of [null,0]) {
    const settings = {...astral,astralTiles,experienceLeveler,experienceStyle:'none',experienceAttacker:'self'};
    check(team,settings,'experience',.25);
    const placed = E.optimizePlacements(team,settings,'experience');
    assert.equal(placed.team[0].tile,'experience');
    near(placed.score,.25*1.16);
    check(placed.team,settings,'experience',.25*1.16);
  }
});
