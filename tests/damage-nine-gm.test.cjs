'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const context = vm.createContext({window:{}});
for (const file of ['data.js','engine.js']) {
  vm.runInContext(fs.readFileSync(path.join(__dirname,'..',file),'utf8'),context);
}
const E = context.window.HeroEngine;
const profiles = Object.fromEntries(E.damageSkillDefinitions.flatMap(def => def.fields.map(field => [field.key,field.nineGmValue])));
const supports = ['wizard','titan','battlemage','templar','druid','witch','apprentice','warlock'];
// Version 17.10 projections using the original skill captures, permanent
// tournament/prestige upgrades, rounded owner bonuses and separate crit tiers.
const expectedPercent = {
  warden:[688.925065,2889.71785], deadeye:[100,100], warlord:[10.3220595,11.8701626],
  praetorian:[4.95116248,5.85570955], gladiator:[.60960735,.618376929], dicemaster:[3.78100569,5.58959546],
  champion:[.0533479133,.054173753], militia:[.0050166235,.00499406602], assassin:[6.23887591e-7,4.76401137e-7]
};
for (const snowFort of [false,true]) {
  test('nine-GM ordinary boss ranking with additive splash and Snow Fort '+(snowFort?'on':'off'), () => {
    const settings = {...profiles,grandMaster:true,snowFort,mapMastery:33,
      damageHero:0,damageWardenDistance:10.7,damageAttackerKills:20,damageAssassinExecutions:0,
      damageSupportSeconds:20,tournamentMilestoneBonus:15,prestigeSynergyBonus:10,
      chanceReferences:{damage:{mode:'preTeam',totals:[135,109,48,0]}}};
    const scores = {};
    for (const id of Object.keys(expectedPercent)) {
      const team = [id,...supports].map((id,i) => ({id,level:5000,tile:i===0?'damage':'normal'}));
      const hero = E.evaluate(team,settings).heroes[0];
      scores[id] = hero.metrics.damage;
      assert.ok(Math.abs(E.makeScorer(settings,'damage',team)(team)/scores[id]-1)<1e-10,id+' search parity');
      assert.equal(hero.bonuses['Splash Damage'],id==='warlord'?2726:2260);
      if (id==='champion') {
        const skill = hero.damageSkill;
        assert.equal(skill.strikes/skill.castInterval,236);
        const expectedStorm = snowFort?8912487.13575:6701685.8;
        assert.ok(Math.abs(skill.castFactor/skill.castInterval-expectedStorm)<.01);
      }
    }
    for (const [id,comparison] of Object.entries(expectedPercent)) {
      const actual = scores[id]/scores.deadeye*100, expected = comparison[Number(snowFort)];
      assert.ok(Math.abs(actual/expected-1)<.00001,id+' expected '+expected+'% of Deadeye, got '+actual+'%');
    }
  });
}

test('an edited Snow-powered mastery keeps its entered value and switching maps preserves capture inputs', () => {
  const settings = {...profiles,snowFort:true,mapMastery:33};
  const champion = {id:'champion',tile:'normal'};
  const skill = changes => E.damageSkillFor(champion,E.settingsFor({...settings,...changes}));
  assert.equal(skill({damageChampionRepeatDamage:1030}).repeatDamage,1030);
  assert.equal(skill({snowFort:false}).repeatDamage,774);
  assert.equal(skill({mapMastery:0}).repeatDamage,774);
  assert.equal(settings.damageChampionRepeatDamage,774);
  const extreme = E.damageSkillFor({id:'warden',tile:'normal'},E.settingsFor({...settings,mapMastery:100}));
  assert.equal(extreme.distanceMasteryUnavailable,true);
  assert.ok(Number.isFinite(extreme.factor));
});
