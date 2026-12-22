'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname,'..');
function load(heroes, immortal = false) {
  const context = vm.createContext({window:{}});
  if (heroes) context.window.HERO_DATA = {meta:{statAliases:{}},heroes:heroes.map(hero=>({
    name:hero.id,milestones:[],synergies:[],observedBaseStats:{damage:100,attackSpeed:1},...hero}))};
  else vm.runInContext(fs.readFileSync(path.join(root,'data.js'),'utf8'),context);
  for (const file of ['engine.js',...(immortal?['immortal-data.js','immortal.js']:[])]) {
    vm.runInContext(fs.readFileSync(path.join(root,file),'utf8'),context);
  }
  return context.window.HeroEngine;
}
const slot = (id,tile='normal',level=25,locked=false)=>({id,tile,level,locked});
const milestone = (type,value,global=true)=>({type,value,global,level:1});
const plain = {tournamentMilestoneBonus:0, prestigeSynergyBonus:0, milestoneScale:1,synergyScale:1,grandMaster:false,accountSynergyBoosts:false,snowFort:false,
  mapAttackSpeed:0,mapMastery:0,goldHero:0,damageHero:0,goldSkills:false,damageSkills:false,damageSupportSkills:false,
  baseOverflow:0,overflowRate:5};
const reference = (totals,contributions=totals.map(()=>0),mode='preTeam',extraOverflow=0)=>({
  mode,totals,contributions,extraOverflow,label:'Test chance context'});
function near(actual,expected,label='') {
  assert.ok(Number.isFinite(actual),`${label}: nonfinite ${actual}`);
  assert.ok(Math.abs(actual-expected)<=1e-10*Math.max(1,Math.abs(expected)),`${label}: ${actual} vs ${expected}`);
}
// Independent forward expansion of every exclusive outcome through Ultra.
function expectedDamage(crit,superChance,ultra) {
  const p=[crit,superChance,ultra].map(v=>Math.min(v/100,1));
  const [c,s,u]=[crit,superChance,ultra].map((v,i)=>(i===0?2:3)*(1+.05*Math.max(0,v-100)));
  return ((1-p[0])+p[0]*c*(1-p[1])+p[0]*p[1]*c*s*(1-p[2])+p[0]*p[1]*p[2]*c*s*u)/18;
}
function check(E,team,settings,focus,expected) {
  const result=E.evaluate(team,settings);
  near(result.metrics[focus],expected,`${focus} detailed`);
  near(E.makeScorer(settings,focus,team)(team),expected,`${focus} compiled`);
  return result;
}

test('Divine branches retain earlier tiers, and only successful Ultra payouts can roll Divine',()=>{
  const E=load([{id:'a'}]), team=[slot('a')];
  const amounts={superAmount:2,ultraAmount:3,divineAmount:4};
  const account={...amounts,superChance:50,ultraChance:40,divineChance:25};
  const gold={...reference([50,40,25]),...amounts};
  const damage={...reference([80,50,40,25]),...amounts};
  const s={...plain,baseEnergy:1,accountExperience:account,accountEnergy:account,chanceReferences:{gold,damage}};
  // Exclusive payouts are 1, 6, 54 and 648. Only 5% of kills reach Divine.
  const mean=.5+.3*6+.15*54+.05*648;
  for(const focus of ['experience','energy','powerMageEnergy','gold']) check(E,team,s,focus,mean/9);
  check(E,team,s,'damage',(.2+.8*2*mean)/18);
  const mimic=check(E,team,{...s,goldMimicFarming:true,goldMimicGoldBonus:0},'gold',30*mean).heroes[0].goldSkill.mimic;
  near(mimic.ultraProbability,.15);
  near(mimic.divineProbability,.05);
  near(mimic.divinePayout,30*648);
  const xp={...s,experienceLeveler:0,experienceStyle:'none',experienceAttacker:'self',experienceSkills:false};
  const result=check(E,team,xp,'experience',mean/9);
  const row=E.compareExperienceAttackers(result).rows[0];
  near(row.divineProbability,.05);
  near(row.divineAmountFactor,4);
  for(const tier of [0,1,2]) {
    const totals=[100,100,100,400]; totals[tier]=0;
    const noDivine={...s,chanceReferences:{damage:reference(totals)}};
    check(E,team,noDivine,'damage',[1,2,6][tier]/18);
  }
});

test('Divine overflow applies once per tier and personal amounts follow the selected killer',()=>{
  const E=load([{id:'a'},{id:'b'}]),team=[slot('a'),slot('b')];
  const account={superChance:110,ultraChance:120,divineChance:130,superAmount:1,ultraAmount:1,divineAmount:2};
  const s={...plain,baseEnergy:1,accountEnergy:account,accountExperience:account,
    chanceReferences:{gold:{...reference([110,120,130]),divineAmount:2},damage:{...reference([100,110,120,130]),divineAmount:2}},
    goldGameProfile:{heroChances:{},heroAmounts:{b:{super:2,ultra:3}},milestoneTilePercent:20,synergyTilePercent:10},
    damageCritAmounts:{b:{normal:4,super:2,ultra:3}}};
  const payout=1.5*2*2.5*3*2;
  for (const focus of ['energy','powerMageEnergy','experience','gold','damage']) check(E,team,s,focus,payout);
  for (const [focus,key,scale] of [['gold','goldHero',6],['damage','damageHero',24]]) {
    const config={...s,[key]:'best',snowFort:true};
    check(E,team,config,focus,payout*scale);
    const placed=E.optimizePlacements(team,config,focus);
    assert.equal(placed.team[1].tile,focus==='gold'?'killGold':'damage');
    check(E,placed.team,config,focus,payout*scale*25.75);
  }
});

test('a captured Divine chance subtracts the original team once in the optimizer and receipt',()=>{
  const E=load([{id:'a'},{id:'b',milestones:['Gold','Crit','Exp'].map(label=>milestone('Divine '+label+' Chance',10))}]);
  const team=[slot('a'),slot('b')], baseline=[slot('a')];
  for (const [focus,totals] of [['damage',[100,100,100,25]],['gold',[100,100,25]]]) {
    const ref=E.captureChanceReference(team,plain,focus,totals);
    assert.equal(ref.contributions.at(-1),10);
    const s={...plain,chanceReferences:{[focus]:ref}};
    check(E,team,s,focus,1.5);
    check(E,baseline,s,focus,1.3);
  }
  const xp={...plain,experienceLeveler:0,experienceStyle:'none',experienceAttacker:'self',experienceSkills:false};
  xp.experienceReference=E.captureExperienceReference(team,xp,{rankBonus:0,superChance:100,ultraChance:100,divineChance:25});
  assert.equal(xp.experienceReference.modeledDivineChance,10);
  check(E,team,xp,'experience',1.5);
  check(E,baseline,xp,'experience',1.3);
});
function brutePlacements(E,team,settings,focus) {
  const tiles=['normal','milestone','synergy','skill',focus==='gold'?'killGold':'damage'];
  let best=-Infinity;
  function visit(index,trial,counts) {
    if(index===team.length) {best=Math.max(best,E.evaluate(trial,settings).metrics[focus]);return;}
    for(const tile of tiles) {
      const limit=tile==='normal'?10:tile==='killGold'||tile==='damage'?1:3;
      if((counts[tile]||0)>=limit) continue;
      visit(index+1,[...trial,{...team[index],tile}],{...counts,[tile]:(counts[tile]||0)+1});
    }
  }
  visit(0,[],{});
  return best;
}

test('Damage and Buff swap use the selected hero’s innate crit and saved ranks exactly once',()=>{
  const E=load([{id:'assassin'},{id:'archer'}]),team=[slot('assassin'),slot('archer')];
  const pre=reference([95,98,99]),damageCritRanks={assassin:{normal:4,super:3,ultra:5}};
  for (const [focus,damageSupportMode] of [['damage','all'],['damageBuffSwap','debuffs']]) {
    const s={...plain,damageSupportMode,damageCritRanks,chanceReferences:{[focus]:pre}};
    check(E,team,s,'damage',1.2*1.05*1.2);
    check(E,team,{...s,damageHero:1},'damage',expectedDamage(96,98,99));
    const captured=E.captureChanceReference(team,s,focus,[104,101,104]);
    assert.deepEqual(Array.from(captured.contributions),[9,3,5,0]);
    assert.equal(captured.captureSettings.damageCritRanks.assassin.ultra,5);
    const replay={...s,chanceReferences:{[focus]:captured}};
    check(E,team,replay,'damage',1.2*1.05*1.2);
    check(E,team,{...replay,damageHero:1},'damage',expectedDamage(96,98,99));
    const tiles=E.optimizePlacements(team,{...s,snowFort:true},'damage');
    near(tiles.score,E.evaluate(tiles.team,{...s,snowFort:true}).metrics.damage,'fixed-team tile scorer');
  }
});

test('Gold and Damage count only the excess above each separate tier cap',()=>{
  const E=load([{id:'a',milestones:[milestone('Super Gold Chance',30),milestone('Ultra Gold Chance',10),
    milestone('Crit Chance',30),milestone('Super Crit Chance',20),milestone('Ultra Crit Chance',15)]}]);
  const team=[slot('a')],settings={...plain,chanceReferences:{gold:reference([90,300]),damage:reference([50,150,90])}};
  check(E,team,settings,'gold',2*11.5);
  check(E,team,settings,'damage',expectedDamage(80,170,105));
  const gold=E.chanceDetailsFor(E.evaluate(team,settings).heroes[0].bonuses,E.settingsFor(settings),'gold');
  assert.deepEqual(Array.from(gold.totals),[120,310,0]);
  assert.deepEqual(Array.from(gold.excess),[20,210,0]);
  const damage=E.chanceDetailsFor(E.evaluate(team,settings).heroes[0].bonuses,E.settingsFor(settings),'damage');
  assert.deepEqual(Array.from(damage.totals),[80,170,105,0]);
  assert.equal(damage.belowCap,true);
});

test('confirmed undeployed Gold and Damage totals retain their exact cap headroom',()=>{
  const E=load([{id:'empty'},
    {id:'cap',milestones:[milestone('Super Gold Chance',50),milestone('Ultra Gold Chance',50),milestone('Ultra Crit Chance',52)]},
    {id:'excess',milestones:[milestone('Super Gold Chance',51),milestone('Ultra Gold Chance',51),milestone('Ultra Crit Chance',53)]}]);
  const references=E.defaultChanceReferences();
  assert.deepEqual(Array.from(references.gold.totals),[50,50,0]);
  assert.deepEqual(Array.from(references.damage.totals),[135,109,48,0]);
  assert.deepEqual(Array.from(references.damageBuffSwap.totals),[135,109,48,0]);
  const settings={...plain,chanceReferences:references};
  check(E,[slot('empty')],settings,'gold',(.5+.25*3+.25*9)/9);
  check(E,[slot('empty')],settings,'damage',expectedDamage(135,109,48));
  check(E,[slot('cap')],settings,'gold',1);
  check(E,[slot('cap')],settings,'damage',2.75*1.45);
  check(E,[slot('excess')],settings,'gold',1.05**2);
  check(E,[slot('excess')],settings,'damage',2.75*1.45*1.05);
});

test('explicit chance contexts replace the legacy overflow pool and include only their own extra overflow',()=>{
  const E=load([{id:'a'}]),team=[slot('a')];
  for(const [focus,totals] of [['gold',[300,300]],['damage',[300,300,300]]]) {
    const multiplier=5**totals.length;
    const settings={...plain,baseOverflow:100000,overflowRate:2,chanceReferences:{[focus]:reference(totals)}};
    check(E,team,settings,focus,multiplier);
    check(E,team,{...settings,chanceReferences:{[focus]:reference(totals,undefined,'preTeam',80)}},focus,1.8*multiplier);
  }
});

test('a recorded deployed lineup reproduces its displayed totals and candidate changes apply once',()=>{
  const E=load([{id:'a'},
    {id:'old',milestones:[milestone('Super Gold Chance',30),milestone('Ultra Gold Chance',40),milestone('Crit Chance',20),milestone('Super Crit Chance',30),milestone('Ultra Crit Chance',40)]},
    {id:'new',milestones:[milestone('Super Gold Chance',45),milestone('Ultra Gold Chance',69),milestone('Crit Chance',35),milestone('Super Crit Chance',59),milestone('Ultra Crit Chance',50)]}]);
  const team=[slot('a'),slot('old')],candidate=[slot('a'),slot('new')];
  for(const [focus,totals,oldAdded,newAdded] of [
    ['gold',[300,300],[30,40],[45,69]],['damage',[300,300,300],[20,30,40],[35,59,50]]]) {
    const captured=E.captureChanceReference(team,plain,focus,{totals,extraOverflow:0},'Observed team');
    assert.equal(captured.mode,'recorded');
    assert.deepEqual(Array.from(captured.contributions),[...oldAdded,0]);
    const snapshot=JSON.stringify(captured),settings={...plain,chanceReferences:{[focus]:captured}};
    const baseline=11**totals.length;
    check(E,team,settings,focus,baseline);
    check(E,candidate,settings,focus,newAdded.reduce((product,value,index)=>product*(11+.05*(value-oldAdded[index])),1));
    const score=E.makeScorer(settings,focus,team);
    for(const roster of [team,candidate,team,candidate]) near(score(roster),E.evaluate(roster,settings).metrics[focus],'reused frozen reference');
    assert.equal(JSON.stringify(captured),snapshot);
  }
});

test('personal and support damage skills retain their separate Crit, Super and Ultra channels',()=>{
  const E=load([{id:'dicemaster'},{id:'titan'},{id:'battlemage'}]);
  const team=[slot('dicemaster'),slot('titan'),slot('battlemage')];
  const settings={...plain,snowFort:true,damageSkills:true,damageSupportSkills:true,damageSupportStacks:1,
    damageDicemasterCritMin:3,damageDicemasterCritMax:3,damageDicemasterSuperCritMin:9,damageDicemasterSuperCritMax:9,
    damageDicemasterUltraCritMin:13,damageDicemasterUltraCritMax:13,damageDicemasterMaxRollChance:0,
    damageSupportTitanSuperCritChance:7,damageSupportTitanUltraCritChance:18,damageSupportTitanSuperCritDamage:0,damageSupportTitanUltraCritDamage:0,
    damageSupportBattlemageCritChance:6,damageSupportBattlemageUltraCritChancePerStack:5,
    chanceReferences:{damage:reference([90,80,70])}};
  const normal=check(E,team,settings,'damage',expectedDamage(99,96,106));
  const stats=E.chanceDetailsFor(normal.heroes[0].bonuses,E.settingsFor(settings),'damage');
  assert.deepEqual(Array.from(stats.totals),[99,96,106,0]);
  const tiled=team.map(hero=>({...hero,tile:'skill'}));
  check(E,tiled,settings,'damage',expectedDamage(100.8,99.2,113.2));
  // The first Titan supplies the support skill; another copy does not add it again.
  check(E,[...team,slot('titan','skill')],settings,'damage',expectedDamage(99,96,106));
});

test('Dicemaster averages excess after each roll crosses the cap, including the maximum-roll probability',()=>{
  const E=load([{id:'dicemaster'}]),team=[slot('dicemaster')];
  const settings={...plain,snowFort:true,damageSkills:true,damageTile:10,
    damageDicemasterCritMin:0,damageDicemasterCritMax:0,damageDicemasterSuperCritMin:0,damageDicemasterSuperCritMax:0,
    damageDicemasterUltraCritMin:0,damageDicemasterUltraCritMax:104,damageDicemasterMaxRollChance:25,
    chanceReferences:{damage:reference([135,109,48])}};
  const expectedExcess=(high,p)=>p*Math.max(0,high-52)+(1-p)*Math.max(0,high-52)**2/(2*high);
  const weighted=(high,p)=>{
    const excess=expectedExcess(high,p), proc=(48+high*(p+(1-p)/2)-excess)/100;
    return 2.75*1.45*((1-proc)/3+proc+excess*.05);
  };
  const normal=check(E,team,settings,'damage',weighted(104,.25));
  near(normal.heroes[0].overflow.damage,weighted(104,.25)/((.0975/3)+.9025),'conditional overflow multiplier');
  const skillTeam=[slot('dicemaster','skill')];
  const skillExpected=weighted(124.8,.3);
  check(E,skillTeam,settings,'damage',skillExpected);
  const optimized=E.optimizePlacements(team,settings,'damage');
  assert.equal(optimized.team[0].tile,'skill');
  near(optimized.score,skillExpected,'skill tile changes the range and max-roll probability');
  near(optimized.score,brutePlacements(E,team,settings,'damage'),'Dice exact tile search');
});

test('the Damage roll slider sets all three ordinary Dice rolls and applies each cap before averaging mastery', () => {
  const E = load([{id:'dicemaster'}]);
  const ranges = [[0, 200], [20, 40], [10, 90]];
  const background = [25, 70, 15];
  const settings = {...plain, snowFort:true, damageSkills:true, damageDicemasterMaxRollChance:25,
    damageDicemasterCritMin:0, damageDicemasterCritMax:200, damageDicemasterSuperCritMin:40, damageDicemasterSuperCritMax:20,
    damageDicemasterUltraCritMin:10, damageDicemasterUltraCritMax:90, chanceReferences:{damage:reference(background)}};
  for (const tile of ['normal', 'skill']) for (const percent of [0, 25, 50, 75, 100]) {
    const scale = tile === 'skill' ? 1.2 : 1, mastery = .25 * scale;
    const normal = ranges.map(([low, high]) => scale * (low + (high - low) * percent / 100));
    const maximum = ranges.map(([, high]) => high * scale);
    const branch = values=>expectedDamage(...values.map((value,i)=>value+background[i]));
    const expected=(1-mastery)*branch(normal)+mastery*branch(maximum);
    const result = check(E, [slot('dicemaster', tile)], {...settings, damageRollPercent:percent}, 'damage', expected);
    const types = ['Crit Chance', 'Super Crit Chance', 'Ultra Crit Chance'];
    types.forEach((type, i) => near(result.heroes[0].damageSkill.chanceByType[type], (1 - mastery) * normal[i] + mastery * maximum[i], type));
  }
});

test('Sovereign skill chance is capped separately and never enters Crusader generated gold',()=>{
  const E=load([{id:'crusader'},{id:'sovereign'}]),team=[slot('crusader'),slot('sovereign')];
  const settings={...plain,snowFort:true,goldSkills:true,goldSovereignChance:20,goldSovereignAmount:25,
    goldCrusaderBonus:200,goldCrusaderMastery:0,goldCrusaderAttacks:1,chanceReferences:{gold:reference([70,300])}};
  const normal=check(E,team,settings,'gold',(.1/9+.9*1.25*11)+1);
  near(normal.heroes[0].goldSkill.attackGold,1,'generated payout');
  const tiled=check(E,[team[0],{...team[1],tile:'skill'}],settings,'gold',(.06/9+.94*1.3*11)+1);
  near(tiled.heroes[0].goldSkill.attackGold,1,'generated payout unaffected by chance context');
  const other=check(E,team,{...settings,chanceReferences:{gold:reference([300,300])}},'gold',1.25*12*11+1);
  near(other.heroes[0].goldSkill.attackGold,1,'only kill payout uses Gold spillover');
});

test('Gold and Damage placement searches match exhaustive detailed scoring with calibrated caps',()=>{
  const E=load([{id:'praetorian',milestones:[milestone('Ultra Gold Chance',30,false),milestone('Crit Chance',30,false)]},
    {id:'sovereign',milestones:[milestone('Super Gold Chance',10),milestone('Super Crit Chance',10)]},
    {id:'titan',milestones:[milestone('Ultra Gold Chance',20),milestone('Ultra Crit Chance',20)]}]);
  const team=[slot('praetorian'),slot('sovereign'),slot('titan')];
  const settings={...plain,snowFort:true,goldSkills:true,damageSkills:true,damageSupportSkills:true,
    goldSovereignChance:10,goldSovereignAmount:10,goldKillGoldTile:30,damageTile:30,
    damagePraetorianSuperCritChance:10,damagePraetorianUltraCritChance:10,damagePraetorianSuperCritDamage:10,damagePraetorianUltraCritDamage:10,
    damageSupportTitanSuperCritChance:10,damageSupportTitanUltraCritChance:10,damageSupportTitanSuperCritDamage:10,damageSupportTitanUltraCritDamage:10,
    chanceReferences:{gold:reference([79,89]),damage:reference([69,79,69])}};
  for(const focus of ['gold','damage']) for(const selected of [0,'best',null]) {
    const config={...settings,[focus==='gold'?'goldHero':'damageHero']:selected};
    const optimized=E.optimizePlacements(team,config,focus);
    near(optimized.score,brutePlacements(E,team,config,focus),`${focus} exhaustive placements, attacker ${selected}`);
    check(E,optimized.team,config,focus,optimized.score);
    const comparison=focus==='gold'?E.compareGoldAttackerTiles(team,config):E.compareDamageAttackerTiles(team,config);
    if(comparison) {
      const options=focus==='gold'?comparison.availableOptions.map(key=>comparison[key]):Object.values(comparison.options);
      const fixed={...config,[focus==='gold'?'goldHero':'damageHero']:comparison.attackerIndex};
      for(const option of options) near(option.score,E.evaluate(option.team,fixed).metrics[focus],`${focus} tile comparison`);
    }
  }
});

test('team search prefers multiplicative rewards over chance already diluted by a large spillover pool',()=>{
  for(const [focus,amount,chance,totals] of [['gold','Kill Gold','Super Gold Chance',[300,300]],['damage','Damage','Crit Chance',[300,300,300]]]) {
    const E=load([{id:'attacker'},{id:'chance',milestones:[milestone(chance,30)]},{id:'amount',milestones:[milestone(amount,20)]}]);
    const team=[slot('attacker'),slot('chance')],settings={...plain,chanceReferences:{[focus]:reference(totals)}};
    const optimized=E.optimizeTeam(team,settings,focus,['chance','amount']);
    assert.deepEqual(Array.from(optimized.team,hero=>hero.id),['attacker','amount']);
    check(E,optimized.team,settings,focus,1.2*(11**totals.length));
  }
});

test('capture uses the currently selected best attacker under the active chance reference',()=>{
  for(const [focus,amount,chance,totals] of [['gold','Kill Gold','Super Gold Chance',[300,300]],['damage','Damage','Crit Chance',[300,300,300]]]) {
    const E=load([{id:'chance',milestones:[milestone(chance,50,false)]},{id:'amount',milestones:[milestone(amount,100,false)]}]);
    const team=[slot('chance'),slot('amount')],key=focus==='gold'?'goldHero':'damageHero';
    const legacy={...plain,[key]:'best'};
    assert.equal(focus==='gold'?E.evaluate(team,legacy).goldIndex:E.evaluate(team,legacy).attackerIndex,0);
    const settings={...legacy,chanceReferences:{[focus]:reference(totals)}};
    const captured=E.captureChanceReference(team,settings,focus,totals,'Best current attacker');
    assert.equal(captured.attackerIndex,1);
    assert.deepEqual(Array.from(captured.contributions),[...totals,0].map(()=>0));
  }
});

test('regular Damage and buff-swap Damage keep independent chance contexts',()=>{
  const E=load([{id:'a'},{id:'titan'}]),team=[slot('a'),slot('titan')];
  const settings={...plain,damageSupportSkills:true,damageSupportTitanSuperCritChance:20,damageSupportTitanUltraCritChance:10,
    damageSupportTitanSuperCritDamage:0,damageSupportTitanUltraCritDamage:0,
    chanceReferences:{damage:reference([300,300,300]),damageBuffSwap:reference([90,90,90])}};
  check(E,team,settings,'damage',11*12*11.5);
  check(E,team,{...settings,damageSupportMode:'debuffs'},'damage',expectedDamage(90,90,90));
  const captured=E.captureChanceReference(team,settings,'damageBuffSwap',[90,90,90],'Buff swap');
  assert.deepEqual(Array.from(captured.contributions),[0,0,0,0],'capture excludes timed support skills removed in buff swap');
});

test('Gold and Damage references affect their own focus and Gold support ranks only',()=>{
  const E=load(undefined,true),team=[slot('archer','normal',1500),slot('veteran','skill',15000),slot('titan','normal',15000)];
  const settings={...plain,snowFort:true,experienceLeveler:0,experienceAttacker:'self',experienceStyle:'expFactory'};
  const references={gold:reference([300,400]),damage:reference([500,600,700]),damageBuffSwap:reference([200,300,400])};
  const baseline=E.evaluate(team,settings),withReferences=E.evaluate(team,{...settings,chanceReferences:references});
  for(const focus of ['experience','energy','powerMageEnergy']) near(withReferences.metrics[focus],baseline.metrics[focus],`${focus} isolation`);
  const rankings=E.rankMilestoneSupport(settings,{level:15000,grandMasterCount:0});
  const calibratedRankings=E.rankMilestoneSupport({...settings,chanceReferences:references},{level:15000,grandMasterCount:0});
  assert.notEqual(calibratedRankings.baseline.gold,rankings.baseline.gold);
  for(const focus of ['experience','energy','damage']) near(calibratedRankings.baseline[focus],rankings.baseline[focus]);
  const config={mode:'ranged',baseCritChance:50,baseSuperChance:70,baseUltraChance:90};
  const before=E.immortal.evaluate(team,plain,config),after=E.immortal.evaluate(team,{...plain,chanceReferences:references},config);
  near(after.score,before.score,'Immortal damage');
  near(E.immortal.makeScorer({...plain,chanceReferences:references},config)(team),before.score,'Immortal search');
});

test('invalid chance references fall back to legacy and pre-team contexts cannot subtract deployed contributions',()=>{
  const E=load([{id:'a',milestones:[milestone('Super Gold Chance',30),milestone('Crit Chance',30)]}]),team=[slot('a')];
  for(const [focus,totals] of [['gold',[300,300]],['damage',[300,300,300]]]) {
    const valid=reference(totals);
    for(const invalid of [{...valid,totals:[]},{...valid,totals:totals.map(()=>Infinity)},
      {...valid,mode:'recorded',contributions:totals.map(()=>NaN)},{...valid,extraOverflow:Infinity}]) {
      const settings={...plain,chanceReferences:{[focus]:invalid}};
      assert.equal(E.settingsFor(settings).chanceReferences[focus],null);
      check(E,team,settings,focus,2.5);
    }
    const normalized=E.normalizeChanceReference({...valid,contributions:totals.map(()=>999)},focus);
    assert.deepEqual(Array.from(normalized.contributions),[...totals,0].map(()=>0));
  }
});
