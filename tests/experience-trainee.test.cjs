'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const window={};
for (const file of ['data.js','engine.js'])
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'..',file),'utf8'),{window});
const E=window.HeroEngine;
const slot=(id,level=15000,tile='normal')=>({id,level,tile});
const supports=['archer','ballista','wizard','templar','viking','ranger','forester','scout','ranger'];
const board=(copies,rank=1250)=>[...Array.from({length:copies},()=>slot('veteran',rank)),
  ...supports.slice(0,10-copies).map(id=>slot(id))];
const settings={experienceLeveler:0,experienceStyle:'tycoon',experienceAttacker:'self',
  experienceTrainee:true,experienceScaleMastery:true,experienceSkillPowerMode:'lineup',
  experienceUseRunLevel:true,experienceSupportLevel:15000,defaultMilestoneLevel:5};
function near(a,b) {
  assert.ok(Math.abs(a-b)<=1e-10*Math.max(1,Math.abs(b)),a+' vs '+b);
}
function check(team,options={}) {
  const s={...settings,...options};
  const result=E.evaluate(team,s);
  near(E.makeScorer(s,'experience',team)(team),result.metrics.experience);
  if(result.experiencePlan) {
    const table=E.compareExperienceAttackers(result);
    const row=table.rows[table.selectedIndex];
    near(row.beforeSpillover * row.overflowFactor,row.killScore);
    near(row.score,result.metrics.experience);
  }
  return result;
}

test('account instant chance applies once alongside rounded Veteran milestones on each board',()=>{
  for(const [copies,teamPoints] of [[1,38],[2,70],[3,96]]) {
    const {experiencePlan:plan}=check(board(copies));
    const p=Math.min(1,(teamPoints+20)/100);
    assert.equal(plan.trainee.accountPoints,20);
    assert.equal(plan.trainee.teamPoints,teamPoints);
    assert.equal(plan.trainee.chance,p);
    near(plan.trainee.uptime,45/(45+(1-p)*47+.01*p));
    assert.equal(plan.milestoneLevel,15000);
    assert.equal(plan.recipientFactor,copies);
    assert.equal(plan.grandMasterCount,10-copies);
    near(plan.masteryScale,1.05**-copies);
  }
});

test('purchased levels unlock Instant Trainee independently from rank, with tile and Magnate bonuses',()=>{
  const team=board(2,4000);
  const spell=options=>check(team,{experienceStyle:'magnate',...options}).experiencePlan.trainee;
  assert.equal(spell({experienceSupportLevel:7499}).chance,.24);
  assert.equal(spell({experienceSupportLevel:7500}).chance,.94);
  assert.equal(spell({experienceUseRunLevel:false}).chance,.24);
  team[2].combatStyle='magnate';
  assert.equal(spell({experienceSupportLevel:7499}).chance,.26);
  delete team[2].combatStyle;
  team[1].tile='milestone';
  assert.equal(spell({mapId:'snowFort'}).chance,1);
});

test('zero, capped and overlapping cooldowns work without Veteran or XP skills',()=>{
  const team=[slot('militia',1)];
  const spell=opts=>check(team,{experienceStyle:'none',experienceSkills:false,...opts}).experiencePlan.trainee;
  near(spell({experienceInstantSpellChance:0}).uptime,45/92);
  near(spell({experienceInstantSpellChance:130}).uptime,45/45.01);
  near(spell({experienceTraineeOverlap:true}).uptime,45/(45+.8*2+.2*.01));
  assert.equal(spell({experienceTraineeOverlap:true,experienceTraineeCooldown:44}).uptime,1);
  assert.equal(spell({experienceTraineeDuration:0}).uptime,0);
  assert.equal(spell({experienceTrainee:false}).uptime,0);
});

test('Trainee crosses both caps, preserving Divine probability and weighting the two complete payouts',()=>{
  const team=[slot('militia',1)];
  const options={grandMaster:false,experienceStyle:'none',experienceSkills:false,experienceSupportLevel:1,accountExperience:{
    superChance:86,ultraChance:96,divineChance:70,superAmount:2,ultraAmount:3,divineAmount:4,heroAttributes:{}}};
  const off=E.experienceRollPayout(86,96,2,3,5,0,false,70,4);
  const on=4.75*E.experienceRollPayout(111,106,2,3,5,0,false,70,4);
  const uptime=45/(45+.8*47+.2*.01);
  const actual=check(team,options), row=E.compareExperienceAttackers(actual).rows[0];
  near(row.activeRollFactor,on);
  near(row.inactiveRollFactor,off);
  near(actual.metrics.experience,(1-uptime)*off+uptime*on);
  near(check(team,{...options,experienceTrainee:false}).metrics.experience,off);
  near(check(team,{...options,experienceLeveler:null,experienceHero:0}).metrics.experience,actual.metrics.experience);
});

test('Grand Master losses scale only the mastery portion of each captured ability',()=>{
  const options={experienceSkillPowerMode:'captured',experienceWave:1000};
  const team=board(3,3500);
  const {experienceSkills:skills}=check(team,options);
  const m=1.05**-3;
  near(skills.rewardFactor,(1+13240/100)*(1+1000*.65*m/100)*(1+3865/100)*(1+6.5*m));
  near(skills.veteran.superAmount,1626*m);
  const fixed=check(team,{...options,experienceScaleMastery:false}).experienceSkills;
  near(fixed.veteran.superAmount,1626);
  assert.equal(skills.veteran.superChance,fixed.veteran.superChance);
  assert.equal(skills.veteran.chance,fixed.veteran.chance);
  near(check(board(3,1999),options).experienceSkills.veteran.superAmount,0);
  near(check(board(3,2000),options).experienceSkills.veteran.superAmount,162.6*m);
  team[3].combatStyle='tycoon';
  near(E.experienceSkillsFor(team,{...settings,...options}).masteryScale,1.05**-4);
  near(check(team,{...options,grandMaster:false}).experienceSkills.masteryScale,1.05**-10);
});
