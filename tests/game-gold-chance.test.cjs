'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const context = vm.createContext({window:{}});
for (const name of ['data.js', 'engine.js']) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', name), 'utf8'), context);
}
const E = context.window.HeroEngine;
const ids = ['rogue','hunter','sovereign','rogue','elementalist','rogue','crusader','paladin','sorcerer','paladin'];
const tiles = ['skill','skill','skill','synergy','milestone','synergy','experience','milestone','synergy','milestone'];
const team = ids.map((id,i) => ({id, level:16000, tile:tiles[i]}));
const profile = {heroChances:{crusader:[10,10], hunter:[20,3]}, milestoneTilePercent:20, synergyTilePercent:10};
const settings = {
  goldGameProfile:profile, chanceReferences:{gold:{mode:'preTeam',totals:[50,48]}},
  goldMimicFarming:true, goldHero:6, tournamentMilestoneBonus:15,
  heroAscensions:{rogue:{milestoneLevel:5}, scout:{milestoneLevel:5,synergyLevel:5}}
};

function near(actual, expected) {
  assert.ok(Math.abs(actual - expected) <= 1e-10 * Math.max(1, Math.abs(expected)), `${actual} vs ${expected}`);
}

test('three rounded level-3000 Rogue milestones add to the selected hero’s saved rank', () => {
  const result = E.evaluate(team, settings);
  const ultra = 'Ultra Gold Chance';
  assert.deepEqual(Array.from(result.effects.filter(e => e.ownerId === 'rogue' && e.type === ultra), e => e.value), [8,8,8]);
  assert.equal(result.global.milestone[ultra], 24);
  assert.equal(result.heroes[6].local.rank[ultra], 10);
  assert.equal(result.heroes[6].goldSkill.mimic.totalUltraChance, 82);
  assert.equal(result.heroes[1].goldSkill.mimic.totalUltraChance, 75);
  assert.equal(result.goldSkills.superGoldChance, 391);
  const noSkillBoost = E.evaluate(team,{...settings,goldGameProfile:{...profile,skillTilePercent:0}});
  assert.equal(noSkillBoost.goldSkills.superGoldChance,326);
  const off = E.evaluate(team, {...settings, tournamentMilestoneBonus:0});
  assert.equal(off.heroes[6].goldSkill.mimic.totalUltraChance, 79);
  const smaller = team.slice(0,-1);
  // With nine Grand Masters the same chance still rounds to eight.
  assert.equal(E.evaluate(smaller, settings).heroes[6].goldSkill.mimic.totalUltraChance, 82);
});

test('saved placement percentages multiply the owner’s chance before rounding; both search paths agree', () => {
  const withScout = team.map((slot,i) => i === 8 ? {...slot,id:'scout'} : slot);
  const deployed = E.evaluate(withScout,settings);
  const scout = deployed.effects.filter(e => e.ownerId === 'scout' && e.type === 'Ultra Gold Chance');
  const isMilestone = e => e.kind === 'milestone';
  const milestone = 2 * 1.875 * 1.5 * 1.1**10 * 1.15;
  const synergy = 7 * 1.1**10 * 1.05**3 * 1.1 * 1.25;
  assert.equal(scout.find(isMilestone).value, Math.round(milestone));
  assert.equal(scout.find(e => e.kind === 'synergy').value, Math.round(synergy * 1.1));
  const milestoneTile = withScout.map((slot,i) => i === 8 ? {...slot,tile:'milestone'} : i === 9 ? {...slot,tile:'normal'} : slot);
  const moved = E.evaluate(milestoneTile,settings);
  const movedEffects = moved.effects.filter(e => e.ownerId === 'scout' && e.type === 'Ultra Gold Chance');
  assert.equal(movedEffects.find(isMilestone).value, Math.round(milestone * 1.2));
  assert.equal(movedEffects.find(e => e.kind === 'synergy').value, Math.round(synergy));
  near(E.makeScorer(settings,'gold',team)(withScout), deployed.metrics.gold);
  near(E.makeScorer(settings,'gold',team)(milestoneTile), moved.metrics.gold);
  // The fixed-roster tile scorer has its own cache of per-tile contributions.
  const options = E.compareGoldAttackerTiles(withScout, settings);
  for (const option of options.availableOptions) {
    near(options[option].score,E.evaluate(options[option].team,settings).metrics.gold);
  }
});

test('the account tile and Gold chance profile apply one multiplier to an imported synergy tile', () => {
  const withScout = team.map((slot,i) => i === 8 ? {...slot,id:'scout'} : slot);
  const accountMapTiles = {milestoneTilePercent:4,synergyTilePercent:7,skillTilePercent:0};
  const s = {...settings,accountMapTiles,goldGameProfile:{...profile,...accountMapTiles}};
  const report = E.evaluate(withScout,s);
  const expected = Math.round(7 * 1.1**10 * 1.05**3 * 1.1 * 1.25 * 1.07);
  const chance = report.effects.find(e => e.kind==='synergy' && e.ownerId==='scout' && e.type==='Ultra Gold Chance');
  assert.equal(chance.value,expected);
  near(E.makeScorer(s,'gold',team)(withScout),report.metrics.gold);
  const captured = E.captureChanceReference(withScout,s,'gold',[500,100]);
  assert.equal(captured.captureSettings.accountMapTiles.synergyTilePercent,7);
  assert.equal(captured.captureSettings.accountMapTiles.skillTilePercent,0);
});

test('captured comparisons keep already-counted ranks and all manual calculations stay available', () => {
  const captured = E.captureChanceReference(team,settings,'gold',[500,100]);
  const recorded = {...settings,chanceReferences:{gold:captured}};
  assert.equal(E.evaluate(team,recorded).heroes[6].goldSkill.mimic.totalUltraChance, 100);
  assert.equal(E.evaluate(team,{...recorded,goldHero:1}).heroes[1].goldSkill.mimic.totalUltraChance, 93);
  assert.equal(E.normalizeChanceReference(JSON.parse(JSON.stringify(captured)),'gold').captureSettings.goldGameProfile.heroChances.crusader[1],10);
  const manual = E.evaluate(team,{...settings,goldGameProfile:null});
  near(manual.heroes[6].goldSkill.mimic.totalUltraChance, 48 + 3 * Math.round(1.875 * 1.5 * 1.1**10 * 1.15));
  assert.equal(E.normalizeGoldGameProfile({...profile,heroChances:{crusader:[5,-1]}}),null);
  assert.equal(E.normalizeGoldGameProfile({...profile,milestoneTilePercent:Infinity}),null);
});
