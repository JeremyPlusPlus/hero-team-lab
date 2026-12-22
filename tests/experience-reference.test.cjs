'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function load(heroes) {
  const context = vm.createContext({window: {}});
  if (heroes) context.window.HERO_DATA = {meta: {statAliases: {}}, heroes: heroes.map(hero => ({name: hero.id, milestones: [], synergies: [], ...hero}))};
  else vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'data.js'), 'utf8'), context);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'engine.js'), 'utf8'), context);
  return context.window.HeroEngine;
}
const slot = (id, level = 500, tile = 'normal') => ({id, level, tile});
const milestone = (type, value, global = true) => ({type, value, global, level: 1});
const capturedAscensions = {defaultMilestoneLevel:5,heroSynergyDefault:25,heroSynergyCrusader:25,requirementReduction:1};
const legacyExperienceSkills = {experienceVeteranSuperChance:106.2,experienceVeteranShareChance:258,
  experienceVeteranSuperAmountPerStack:16.3,experienceArcherBonus:0,experienceBallistaBonus:0,experienceBallistaMasteryPerStack:0};
const neutral = {experienceLeveler: 0, experienceStyle: 'none', experienceAttacker: 'self',
  tournamentMilestoneBonus:0, prestigeSynergyBonus:0, milestoneScale: 1, synergyScale: 1, accountSynergyBoosts: false, grandMaster: false, snowFort: false,
  damageSkills: false, damageSupportSkills: false, goldSkills: false, experienceVeteranStacks: 0,
  experienceBaseRankXp: 100, baseOverflow: 0, overflowRate: 5,...legacyExperienceSkills};
const observed = {rankBonus: 66000000, superChance: 300, ultraChance: 300};
function near(actual, expected, label) {
  assert.ok(Math.abs(actual - expected) <= 1e-10 * Math.max(1, Math.abs(expected)),
    `${label}: expected ${expected}, received ${actual}`);
}
function check(engine, team, settings, expected) {
  const result = engine.evaluate(team, settings);
  near(result.metrics.experience, expected, 'detailed reference XP');
  near(engine.makeScorer(settings, 'experience', team)(team), expected, 'search reference XP');
  const comparison = engine.compareExperienceAttackers(result);
  for (const row of comparison.rows) {
    near(row.killScore, row.beforeSpillover * row.overflowFactor, 'comparison breakdown reproduces payout');
    near(row.killScore,row.rankFactor*row.bossFactor*row.rewardFactor*row.attackerTileFactor*row.expectedRollFactor,
      'conditional tier payout enters the boss reward once');
  }
  near(comparison.rows[comparison.selectedIndex].score, expected, 'comparison selected payout');
  return result;
}
function fixture() {
  const E = load([
    {id: 'trainee', milestones: [milestone('Rank Exp', 50, false), milestone('Rank Exp Multiplier', 5, false),
      milestone('Super Exp Chance', 20, false), milestone('Ultra Exp Chance', 10, false)]},
    {id: 'reference', milestones: [milestone('Rank Exp', 200), milestone('Super Exp Chance', 30),
      milestone('Ultra Exp Chance', 40), milestone('Super Exp Amount', 25)]},
    {id: 'candidate', milestones: [milestone('Rank Exp', 500), milestone('Super Exp Chance', 45),
      milestone('Ultra Exp Chance', 69), milestone('Super Exp Amount', 25)]},
    {id: 'amount', milestones: [milestone('Super Exp Amount', 100)]},
    {id: 'percent', milestones: [milestone('Rank Exp Multiplier', 10)]}
  ]);
  const team = [slot('trainee'), slot('reference')];
  const reference = E.captureExperienceReference(team, neutral, observed, 'Observed team');
  return {E, team, reference, settings: {...neutral, experienceReference: reference}};
}

test('imported pre-team XP chances and amounts feed the attacker report, team search and explicit captures', () => {
  const E = load([{id:'trainee',milestones:[milestone('Super Exp Chance',100,false),milestone('Super Exp Amount',50,false)]},{id:'support'}]);
  const team = [slot('trainee'),slot('support')];
  const accountExperience = {superChance:0,ultraChance:50,superAmount:2,ultraAmount:3};
  const s = {...neutral,accountExperience};
  const self = check(E,team,s,5);
  const [trainee,support] = E.compareExperienceAttackers(self).rows;
  assert.equal(trainee.superAmountFactor,3);
  assert.equal(trainee.ultraAmountFactor,3);
  assert.equal(trainee.totalSuperChance,100);
  assert.equal(trainee.totalUltraChance,50);
  near(support.killScore,1/9,'zero Super chance cannot trigger an Ultra roll');
  check(E,team,{...s,experienceLeveler:1},1/9);
  const generic = {...s,experienceLeveler:null};
  near(E.makeScorer(generic,'experience',team)(team),E.evaluate(team,generic).metrics.experience,'standard team scorer');
  const reference = E.captureExperienceReference(team,s,{rankBonus:0,superChance:100,ultraChance:0},'Manual observation');
  const manual = check(E,team,{...s,experienceReference:reference},1);
  assert.equal(E.compareExperienceAttackers(manual).rows[0].totalUltraChance,0);
  assert.equal(E.normalizeAccountExperience({...accountExperience,ultraAmount:-1}),null);
});

test('each deployed copy supplies its saved Super EXP ranks and restores them at rank 500 after ascension', () => {
  const E=load([{id:'trainee'},{id:'support'}]);
  const team=[slot('trainee',499),slot('trainee',15000),slot('support',15000)];
  const attrs={superChance:10,superAmount:5};
  const accountExperience={superChance:0,ultraChance:0,superAmount:1,ultraAmount:1,
    heroAttributes:{trainee:attrs,support:attrs}};
  const settings={...neutral,accountExperience,heroAscensionCounts:{trainee:1,support:1},heroRanks:{trainee:499,support:498}};
  const expected=copies=>(1-0.1*copies+0.1*copies*3*1.1**copies)/9;
  check(E,team,settings,expected(0));
  const unlocked=check(E,team,{...settings,experienceLevelerRank:500},expected(2));
  near(unlocked.global.rank['Super Exp Chance'],20,'two deployed copies add 10 chance points each');
  near(unlocked.global.rank['Super Exp Amount'],1.1**2,'two deployed copies each multiply the amount by 1.1');
  check(E,team,{...settings,heroAscensionCounts:{support:1}},expected(2));
  const generic={...settings,experienceLeveler:null,heroRanks:{trainee:498,support:500}};
  near(E.makeScorer(generic,'experience',team)(team),expected(1),'standard suggestion uses each saved permanent rank');
  near(E.evaluate(team,generic).metrics.experience,expected(1),'standard report agrees');
});

test('saved Rank EXP and boss upgrades use the emitting copy, permanent unlocks and actual purchases', () => {
  const E=load([{id:'trainee'},{id:'support'}]);
  const team=[slot('trainee',50),slot('support',15000)];
  const accountExperience={superChance:100,ultraChance:100,superAmount:1,ultraAmount:1,heroAttributes:{
    trainee:{rankFlat:4,rankProgressive:9,bossExp:3},support:{rankFlat:7,rankProgressive:3,bossExp:0}}};
  const s={...neutral,experienceBaseRankXp:1000,accountExperience,heroAscensionCounts:{trainee:1},heroRanks:{support:4500}};
  check(E,team,{...s,experienceLevelerRank:49},1+(8+6)/1000);
  const restored=check(E,team,s,1+(8+45+6)/1000);
  assert.equal(restored.global.rank['Rank Exp'],51);
  check(E,team,{...s,experienceLevelerRank:1000},(1+(8+45+6)/1000)*1.3);
  const absent=check(E,team,{...s,experienceLeveler:1},1+(14+45+6)/1000);
  assert.equal(E.compareExperienceAttackers(absent).rows[1].bossFactor,1);
  const generic={...s,experienceLeveler:null,heroRanks:{trainee:50,support:4500}};
  near(E.makeScorer(generic,'experience',team)(team),(1.059+1.065)/2,'generic team payout');
  near(E.evaluate(team,generic).metrics.experience,(1.059+1.065)/2,'generic displayed payout');
});

test('imported support rank gates both ends of synergies, combat style and mastery independently of purchased levels', () => {
  const link=(partner,type='Super Exp Amount')=>({type,value:20,tier:7,global:true,requires:[partner]});
  const E=load([{id:'trainee',synergies:[link('veteran'),link('veteran','Energy Income')]},
    {id:'veteran',synergies:[link('trainee'),link('trainee','Energy Income')],milestones:[{...milestone('Rank Exp',5),level:10000}]}]);
  const team=[slot('trainee',1500),{...slot('veteran',15000),combatStyle:'magnate'}];
  const s={...neutral,accountExperience:{superChance:100,ultraChance:100,superAmount:1,ultraAmount:1},
    heroRanks:{veteran:499},experienceMasteryCompletions:{veteran:0},experienceVeteranStacks:10};
  const low=E.evaluate(team,s);
  assert.equal(low.experiencePlan.supportStyles.veteran,'none');
  assert.equal(low.global.milestone['Rank Exp'],5);
  assert.equal(low.counts.synergies,0);
  near(low.metrics.experience,E.makeScorer(s,'experience',team)(team),'low rank search');
  for (const rank of [499,500,5000]) {
    const settings={...s,heroRanks:{veteran:rank}};
    const report=E.evaluate(team,settings);
    assert.equal(report.counts.synergies,rank>=500?4:0);
    assert.equal(report.experienceSkills.veteran.superAmount,0);
    near(E.makeScorer(settings,'experience',team)(team),report.metrics.experience,'XP search steps');
    const standard={...settings,experienceLeveler:null};
    const energy=E.evaluate(team,standard);
    assert.equal(energy.counts.synergies,rank>=500?4:0);
    near(E.makeScorer(standard,'energy',team)(team),energy.metrics.energy,'Energy search steps');
  }
  const training={...s,experienceLeveler:1,heroRanks:{trainee:1500,veteran:499},experienceMasteryCompletions:{veteran:1}};
  assert.ok(E.experienceRanges(team,training).some(stage=>stage.from===2000));
  assert.ok(!E.experienceRanges(team,training).some(stage=>stage.from===2100));
});

test('a captured team reproduces observed Rank XP and total chances without adding its contribution twice', () => {
  const {E, team, reference, settings} = fixture();
  assert.equal(reference.rankBonus, observed.rankBonus);
  assert.equal(reference.superChance, 300);
  assert.equal(reference.ultraChance, 300);
  near(reference.rankFlat, 250, 'captured flat contribution');
  near(reference.rankMultiplier, 1.05, 'captured percent contribution');
  near(reference.modeledSuperChance, 50, 'captured total Super chance contribution');
  near(reference.modeledUltraChance, 50, 'captured total Ultra chance contribution');
  assert.equal(reference.label, 'Observed team');
  const result = check(E, team, settings, 1.25 * 11 * 11);
  const row = E.compareExperienceAttackers(result).rows[0];
  near(row.rankFactor, 1, 'reference rank is normalized');
  near(row.totalSuperChance, 300, 'captured Super total');
  near(row.totalUltraChance, 300, 'captured Ultra total');
  near(row.superOverflowFactor,11,'200 excess Super points');
  near(row.ultraOverflowFactor,11,'200 excess Ultra points');
  check(E, team, {...settings, experienceBaseRankXp: 5000}, 1.25 * 11 * 11);
});

test('300 flat Rank XP on 66 million and 44 extra chance points produce only incremental gains', () => {
  const {E, reference, settings} = fixture();
  const team = [slot('trainee'), slot('candidate')];
  const rankFactor = 1 + 300 * 1.05 / (100 + 66000000);
  const result = check(E, team, settings, rankFactor * 1.25 * 11.75 * 12.45);
  const comparison = E.compareExperienceAttackers(result);
  near(comparison.rows[0].rankFactor, rankFactor, 'small flat reward ratio');
  near(comparison.rows[0].totalSuperChance, 315, 'incremental Super total');
  near(comparison.rows[0].totalUltraChance, 329, 'incremental Ultra total');
  assert.ok(comparison.rows[0].rankFactor < 1.000005);
  near(result.metrics.experience / (1.25 * 121), rankFactor * (11.75 / 11) * (12.45 / 11), 'separate gains on captured tiers');
  assert.equal(reference.rankFlat, 250, 'reference stays anchored to the observed lineup');
});

test('amount and percentage Rank XP bonuses keep multiplying the calibrated payout', () => {
  const {E, team, settings} = fixture();
  check(E, [...team, slot('amount')], settings, 1.25 * 2 * 121);
  check(E, [...team, slot('percent')], settings, 1.1 * 1.25 * 121);
  check(E, [...team, slot('amount'), slot('percent')], settings, 1.1 * 1.25 * 2 * 121);
  check(E, [slot('trainee'),slot('candidate'),slot('amount'),slot('percent')],settings,
    (1+300*1.05/66000100)*1.1*1.25*2*11.75*12.45);
});

test('Ultra XP requires a successful Super roll and multiplies its payout with its own overflow', () => {
  const E = load([{id: 'trainee'}, {id: 'old', milestones: [milestone('Super Exp Chance', 50), milestone('Ultra Exp Chance', 50)]},
    {id: 'shift', milestones: [milestone('Super Exp Chance', 80), milestone('Ultra Exp Chance', 20)]},
    {id: 'cross', milestones: [milestone('Super Exp Chance', 120), milestone('Ultra Exp Chance', -20)]}]);
  const team = [slot('trainee'), slot('old')];
  const reference = E.captureExperienceReference(team, neutral, {...observed, superChance: 50, ultraChance: 300}, 'One uncapped tier');
  const settings = {...neutral, experienceReference: reference};
  check(E, team, settings, (.5 + .5 * 9 * 11) / 9);
  check(E, [slot('trainee'), slot('shift')], settings, (.2 + .8 * 9 * 9.5) / 9);
  check(E, [slot('trainee'), slot('cross')], settings, 2 * 7.5);
  check(E, [slot('trainee'), slot('cross')], {...settings, baseOverflow: 80, overflowRate: 2}, 1.8 * 1.4 * 3.6);
});

test('normal, Super-only and Ultra rewards use conditional probabilities, 3× tier amounts and one extra overflow',()=>{
  const E=load([{id:'trainee'}]), team=[slot('trainee')];
  const config={...neutral,experienceSkills:false};
  const cases=[
    // Super %, Ultra %, normal/Super-only/Ultra odds, and payout before the neutral 9× normalization.
    [0,0,[1,0,0],1], [0,400,[1,0,0],1], [100,0,[0,1,0],3],
    [50,40,[.5,.3,.2],.5+.3*3+.2*9], [100,100,[0,0,1],9],
    [120,40,[0,.6,.4],.6*6+.4*18], [50,130,[.5,0,.5],.5+.5*22.5],
    [120,130,[0,0,1],45]
  ];
  for(const [superChance,ultraChance,probs,reward] of cases) {
    const ref=E.captureExperienceReference(team,config,{...observed,superChance,ultraChance});
    for(const baseOverflow of [0,50]) {
      const s={...config,experienceReference:ref,baseOverflow};
      const expected=reward/9*(1+baseOverflow/100);
      const result=check(E,team,s,expected),row=E.compareExperienceAttackers(result).rows[0];
      for(const [i,key] of ['normalProbability','superProbability','ultraProbability'].entries()) near(row[key],probs[i],key);
      near(E.evaluate(team,{...s,experienceLeveler:null}).metrics.experience,expected,'ordinary team reference');
      near(E.makeScorer({...s,experienceLeveler:null},'experience',team)(team),expected,'ordinary search reference');
    }
  }
  check(E,team,config,1);
});

test('only qualifying XP drops receive their tier amounts and calculated chances stop at zero',()=>{
  const E=load([{id:'trainee'},{id:'super',milestones:[milestone('Super Exp Amount',100)]},
    {id:'ultra',milestones:[milestone('Ultra Exp Amount',100)]},
    {id:'loss',milestones:[milestone('Super Exp Chance',-150),milestone('Ultra Exp Chance',-125)]}]);
  const trainee=slot('trainee'),config={...neutral,experienceSkills:false};
  const reference=E.captureExperienceReference([trainee],config,{...observed,superChance:50,ultraChance:40});
  const s={...config,experienceReference:reference};
  check(E,[trainee,slot('super')],s,(.5+.3*6+.2*18)/9);
  check(E,[trainee,slot('ultra')],s,(.5+.3*3+.2*18)/9);
  check(E,[trainee,slot('super'),slot('ultra')],s,(.5+.3*6+.2*36)/9);
  const best=E.optimizeTeam([trainee,slot('ultra')],s,'experience',['ultra','super']);
  assert.deepEqual(Array.from(best.team,h=>h.id),['trainee','super']);
  near(best.score,(.5+.3*6+.2*18)/9,'optimizer chooses the amount that pays on both qualifying branches');
  check(E,[trainee,slot('loss')],s,1/9);
  check(E,[trainee,slot('loss')],config,1/9);
});

test('candidate evaluation and repeated searches never recapture or mutate the reference', () => {
  const {E, team, reference, settings} = fixture();
  const snapshot = JSON.stringify(reference);
  const candidates = [team, [slot('trainee'), slot('candidate')], [slot('trainee'), slot('reference'), slot('percent')]];
  const score = E.makeScorer(settings, 'experience', team);
  for (const candidate of [...candidates, ...candidates.slice().reverse()]) {
    near(score(candidate), E.evaluate(candidate, settings).metrics.experience, 'reused reference scorer');
    assert.equal(JSON.stringify(reference), snapshot);
  }
  const refrozen = E.captureExperienceReference(team, settings, observed, 'Observed team');
  assert.equal(JSON.stringify(refrozen), snapshot, 'recapture derives modeled contributions independently of the existing reference');
});

test('capturing a new reference follows the displayed automatic style and attacker', () => {
  const E = load([{id:'trainee'},{id:'carrier',milestones:[milestone('Boss Exp',110,false)]},{id:'veteran'}]);
  const team = [slot('trainee',1250),slot('carrier',1000),slot('veteran',500)];
  const config = {...neutral,experienceStyle:'auto',experienceAttacker:'best'};
  const legacy = E.evaluate(team,config);
  assert.equal(legacy.experiencePlan.styleId,'expFactory');
  assert.equal(legacy.experiencePlan.attackerIndex,0);
  const reference = E.captureExperienceReference(team,{...config,experienceStyle:'expFactory',experienceAttacker:'self'},observed,'Initial reference');
  const settings = {...config,experienceReference:reference};
  const current = E.evaluate(team,settings);
  assert.equal(current.experiencePlan.styleId,'tycoon');
  assert.equal(current.experiencePlan.attackerIndex,1);
  const captured = E.captureExperienceReference(team,settings,observed,'Updated reference');
  assert.equal(captured.styleId,'tycoon');
  assert.equal(captured.attackerIndex,1);
  near(captured.rankMultiplier,1.05,'currently displayed Tycoon global bonus');
  near(captured.modeledSuperChance,106,'captured carrier has only the rounded Veteran chance');
  near(captured.modeledUltraChance,0,'carrier does not receive Factory personal chance');
});

test('the XP reference calibrates an ordinary team and leaves its other focus metrics unchanged', () => {
  const {E,team,settings} = fixture();
  const calibrated = E.evaluate(team,settings), legacy = E.evaluate(team,neutral);
  for (const focus of ['energy','powerMageEnergy','gold','damage']) {
    near(calibrated.metrics[focus],legacy.metrics[focus],`${focus} is independent of the XP reference`);
    near(E.makeScorer(settings,focus,team)(team),legacy.metrics[focus],`${focus} search scorer`);
  }
  const ordinary = E.evaluate(team,{...neutral,experienceLeveler:null});
  const ordinaryWithReference = E.evaluate(team,{...settings,experienceLeveler:null});
  for (const focus of ['energy','powerMageEnergy','gold','damage']) {
    near(ordinaryWithReference.metrics[focus],ordinary.metrics[focus],`${focus} without a leveling target`);
  }
  const ordinaryExpected=(3.5*1.05*1.25*11*11+3*1.25*10*10.5)/2;
  near(ordinaryWithReference.metrics.experience,ordinaryExpected,'ordinary card averages both hero-specific tier payouts');
  near(E.makeScorer({...settings,experienceLeveler:null},'experience',team)(team),ordinaryExpected,'ordinary search parity');
});

test('the optimizer prefers multiplicative XP rewards over a negligible flat Rank XP increase', () => {
  const E = load([{id: 'trainee'}, {id: 'flat', milestones: [milestone('Rank Exp', 300)]},
    {id: 'amount', milestones: [milestone('Super Exp Amount', 10)]}]);
  const team = [slot('trainee', 1), slot('flat', 15000)];
  const reference = E.captureExperienceReference(team, neutral, observed, 'Current flat support');
  const settings = {...neutral, experienceReference: reference};
  const result = E.optimizeTeam(team, settings, 'experience', ['flat', 'amount']);
  assert.deepEqual(Array.from(result.team, hero => hero.id), ['trainee', 'amount']);
  near(result.score, (1 - 300 / 66000100) * 1.1 * 121, 'winning calibrated score');
  check(E, result.team, settings, result.score);
});

test('invalid references fall back to legacy scoring and finite negative fields are bounded', () => {
  const {E, team, reference} = fixture();
  assert.equal(E.settingsFor({experienceReference: null}).experienceReference, null);
  assert.equal(E.settingsFor({experienceReference: {rankBonus: 66000000}}).experienceReference, null);
  for (const field of ['rankBonus', 'superChance', 'ultraChance', 'rankFlat', 'rankMultiplier', 'modeledSuperChance', 'modeledUltraChance']) {
    for (const value of [NaN, Infinity, -Infinity, 'not a number']) {
      const config = {...neutral, experienceReference: {...reference, [field]: value}};
      assert.equal(E.settingsFor(config).experienceReference, null, `${field} must be finite`);
      near(E.evaluate(team, config).metrics.experience, E.evaluate(team, neutral).metrics.experience, 'invalid reference uses legacy scoring');
    }
  }
  for (const rankMultiplier of [0, -1]) {
    assert.equal(E.settingsFor({experienceReference: {...reference, rankMultiplier}}).experienceReference, null);
  }
  const bounded = E.settingsFor({experienceReference: {...reference, rankBonus: -100, superChance: -1,
    ultraChance: -10, rankFlat: -1000, modeledSuperChance: -50, modeledUltraChance: -50}}).experienceReference;
  for (const field of ['rankBonus', 'superChance', 'ultraChance', 'rankFlat', 'modeledSuperChance', 'modeledUltraChance']) {
    assert.equal(bounded[field], 0, `${field} is nonnegative`);
  }
});

const archerTeams = () => ({
  previous: [slot('viking',15000),slot('archer',1500),slot('wizard',15000,'synergy'),slot('veteran',15000,'skill'),
    slot('ranger',15000,'milestone'),slot('ballista',15000,'milestone'),slot('ballista',15000,'milestone'),
    slot('veteran',15000,'synergy'),slot('templar',15000),slot('veteran',15000,'synergy')],
  suggested: [slot('veteran',15000,'skill'),slot('archer',1500,'synergy'),slot('ranger',15000,'milestone'),
    slot('forester',15000),slot('ballista',15000),slot('ballista',15000,'milestone'),slot('ballista',15000,'milestone'),
    slot('veteran',15000,'synergy'),slot('templar',15000),slot('veteran',15000,'synergy')]
});

test('the confirmed default XP reference captures Archer at 5000 with all ten Grand Masters and Veteran active',()=>{
  const E=load(),reference=E.defaultExperienceReference();
  assert.equal(reference.rankBonus,66000000);
  assert.equal(reference.superChance,260);
  assert.equal(reference.ultraChance,450);
  assert.equal(reference.styleId,'grandMaster');
  assert.equal(reference.grandMasterCount,10);
  assert.equal(reference.levelerIndex,1);
  assert.equal(reference.attackerIndex,1);
  assert.equal(reference.team[1].id,'archer');
  assert.equal(reference.team[1].level,5000);
  assert.ok(reference.team.every((hero,index)=>index===1||hero.level===15000));
  const normal=E.evaluate(reference.team,{...capturedAscensions,milestoneScale:1.875*1.25,tournamentMilestoneBonus:0,grandMaster:true});
  assert.equal(normal.style.count,10);
  const bonuses=normal.heroes[1].bonuses;
  near(reference.rankFlat,bonuses['Rank Exp']||0,'normal ten-GM flat Rank XP');
  near(reference.rankMultiplier,bonuses['Rank Exp Multiplier']??1,'normal ten-GM Rank XP multiplier');
  near(reference.modeledSuperChance,bonuses['Super Exp Chance']||0,'ordinary team XP includes the same Veteran skill once');
  const skillsOff=E.evaluate(reference.team,{...capturedAscensions,milestoneScale:1.875*1.25,tournamentMilestoneBonus:0,grandMaster:true,experienceSkills:false});
  near(reference.modeledSuperChance-(skillsOff.heroes[1].bonuses['Super Exp Chance']||0),178,
    'Veteran contributes the rounded chance from 865 Skill Power');
  near(reference.modeledUltraChance,bonuses['Ultra Exp Chance']||0,'GM reference has no Factory personal Ultra chance');
  const captured=E.captureExperienceReference(reference.team,
    {...capturedAscensions,milestoneScale:1.875*1.25,tournamentMilestoneBonus:0,experienceLeveler:1,experienceAttacker:'self',experienceCaptureGrandMaster:true},
    {rankBonus:66000000,superChance:260,ultraChance:450},reference.label);
  assert.equal(JSON.stringify(captured),JSON.stringify(reference));
  const current=E.evaluate(reference.team,{milestoneScale:1.875*1.25,tournamentMilestoneBonus:0,experienceLeveler:1,experienceStyle:'expFactory',
    experienceAttacker:'self',experienceCaptureGrandMaster:true});
  assert.equal(current.style.count,9,'capture-only GM flag does not change ordinary leveling play');
  assert.equal(current.experiencePlan.styleId,'expFactory');
});

test('only the exact old built-in XP reference upgrades to the confirmed ten-GM context',()=>{
  const E=load(),{previous}=archerTeams();
  const oldLabel='Archer 1,500 + Wizard/Viking · supports 15,000 · Exp Factory · event on · Veteran 100 stacks';
  // Replay the stored measurement from the previous release.
  const old={...E.captureExperienceReference(previous,
    {...capturedAscensions,...legacyExperienceSkills,experienceLeveler:1,experienceStyle:'expFactory',experienceAttacker:'self',milestoneScale:1.875*1.25,tournamentMilestoneBonus:0},observed,oldLabel),
    rankFlat:153.4326273210939,modeledSuperChance:220.01931970234375,modeledUltraChance:448.81474860039094};
  const upgraded=E.upgradeExperienceReference(old);
  assert.equal(JSON.stringify(upgraded),JSON.stringify(E.defaultExperienceReference()));
  for(const changed of [
    {...old,label:'My measured reference'},
    {...old,rankBonus:65000000},
    {...old,superChance:301},
    {...old,team:old.team.map((hero,index)=>index===1?{...hero,level:2000}:hero)}
  ]) {
    assert.equal(JSON.stringify(E.upgradeExperienceReference(changed)),JSON.stringify(E.normalizeExperienceReference(changed)),'custom reference preserved');
  }
});

test('the earlier ten-GM built-in reference upgrades Veteran contributions without replacing custom measurements',()=>{
  const E=load(),current=E.defaultExperienceReference();
  const prior={...current,rankFlat:168.35401505320328,rankMultiplier:1,
    modeledSuperChance:218.67725167257814,modeledUltraChance:487.46028596043004};
  const beforeTileCorrection={...prior,modeledSuperChance:270.27725167257813};
  const beforeOwnerRounding={...prior,modeledSuperChance:269.23725167257817};
  near(beforeTileCorrection.modeledSuperChance-beforeOwnerRounding.modeledSuperChance,1.04,'previous Veteran tile change');
  assert.deepEqual([current.rankFlat,current.modeledSuperChance,current.modeledUltraChance],[175,269,510]);
  for(const saved of [prior,beforeTileCorrection,beforeOwnerRounding]) {
    assert.equal(JSON.stringify(E.upgradeExperienceReference(saved)),JSON.stringify(current));
    for(const changed of [{...saved,superChance:261},{...saved,label:'My ten-GM observation'},
      {...saved,modeledSuperChance:saved.modeledSuperChance+1},
      {...saved,team:saved.team.map((hero,i)=>i===1?{...hero,level:4999}:hero)}]) {
      assert.equal(JSON.stringify(E.upgradeExperienceReference(changed)),JSON.stringify(E.normalizeExperienceReference(changed)));
    }
  }
});

test('the earlier level-1500 Archer comparison remains reproducible with its explicitly captured reference', () => {
  const E = load(), {previous,suggested} = archerTeams();
  // That capture predates the new 15k unlocks. Replay the old 10k milestone ceiling.
  for (const slot of [...previous,...suggested]) slot.level=Math.min(10000,slot.level);
  const config = {...capturedAscensions,...legacyExperienceSkills,experienceLeveler:1,experienceStyle:'auto',experienceAttacker:'best',milestoneScale:1.875*1.25,tournamentMilestoneBonus:0};
  const reference = E.captureExperienceReference(previous,config,observed,'Previous Archer team');
  const settings = {...config,experienceReference:reference};
  const before = E.evaluate(previous,settings), after = E.evaluate(suggested,settings);
  assert.equal(before.experiencePlan.styleId,'expFactory');
  assert.equal(before.experiencePlan.attackerIndex,1);
  assert.equal(after.experiencePlan.styleId,'expFactory');
  assert.equal(after.experiencePlan.attackerIndex,1);
  const ratio = before.metrics.experience/after.metrics.experience;
  assert.ok(ratio > 1.30 && ratio < 1.31, `the previous team should be about 30.5% stronger, received ${ratio}`);
  check(E,previous,settings,before.metrics.experience);
  check(E,suggested,settings,after.metrics.experience);
  near(before.heroes[1].overflow.experience,121,'300% Super and 300% Ultra each give an 11× amount');
  near(after.heroes[1].overflow.experience,11*17.45,'300% Super and 429% Ultra on the suggested lineup');
  near(E.compareExperienceAttackers(before).rows[1].rankFactor,1,'displayed Rank XP already includes the previous team');
});
