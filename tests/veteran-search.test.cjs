'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'..','engine.js'),'utf8');
function load() {
  const heroes=[
    {id:'veteran',milestones:[{level:7500,type:'Instant Trainee',global:true,value:15}],
      synergies:[{tier:9,type:'Ultra Exp Amount',global:true,value:1000,requires:['archer','ballista']}]},
    {id:'archer'},{id:'ballista'},{id:'filler'},
    {id:'support',milestones:[{level:5000,type:'Super Exp Amount',global:true,value:500}]}
  ];
  const window={HERO_DATA:{meta:{statAliases:{}},heroes:heroes.map(h=>({name:h.id,milestones:[],synergies:[],...h}))}};
  vm.runInNewContext(source,{window});
  return window.HeroEngine;
}
const slot=(id,level=15000,locked=false)=>({id,level,tile:'normal',locked});
const team=[slot('veteran',1250),slot('archer'),slot('ballista'),slot('support'),slot('filler')];
const settings={experienceLeveler:0,experienceStyle:'auto',experienceAttacker:'best',
  experienceSupportLevel:15000,experienceUseRunLevel:true,experienceScaleMastery:true,
  experienceSkillPowerMode:'lineup',experienceTrainee:true,experienceInstantSpellChance:0,
  experienceSkillPowerProfile:{accountFlat:500,runePercent:0,spellLevel:0,heroAttributes:{}},
  requiredHeroes:['veteran','archer','ballista'],
  heroCopies:{archer:1,ballista:1,support:2,veteran:3},mapId:'snowFort'};

function check(E,result,s,counts) {
  assert.deepEqual(Array.from(result.veteranChoices,row=>row.copies),counts);
  assert.equal(result.score,Math.max(...result.veteranChoices.map(row=>row.score)));
  for(const row of result.veteranChoices) {
    assert.equal(row.team.length,team.length);
    for(const id of settings.requiredHeroes) assert.ok(row.team.some(h=>h.id===id));
    assert.equal(row.team.filter(h=>h.id==='veteran').length,row.copies);
    const replay={...s,experienceStyle:row.style,experienceAttacker:row.attackerIndex};
    const {experiencePlan:plan}=E.evaluate(row.team,replay);
    assert.equal(row.shareChance,1);
    assert.equal(plan.recipientFactor,row.copies);
    assert.equal(row.traineeUptime,plan.trainee.uptime);
    assert.equal(row.instantChance,plan.trainee.chance);
    assert.equal(row.grandMasterCount,plan.grandMasterCount);
    assert.equal(row.masteryScale,plan.masteryScale);
    assert.equal(row.score,plan.score);
    assert.ok(Math.abs(E.makeScorer(replay,'experience',row.team)(row.team)/row.score-1)<1e-10);
  }
}

test('Veteran plan compares each count on its own tiles and can jump directly from one to three',()=>{
  const E=load(), original=JSON.stringify(team);
  const early=E.suggestExperienceRange(team,settings,['support','filler'],1250);
  check(E,early,settings,[1,2,3]);
  assert.equal(early.experiencePlan.levelerCount,1);
  assert.ok(early.veteranChoices[0].instantChance>0,'run level unlocks Instant Trainee');
  const late=E.suggestExperienceRange(early.team,settings,['support','filler'],1500);
  check(E,late,settings,[1,2,3]);
  assert.equal(late.experiencePlan.levelerCount,3);
  assert.ok(late.team.filter(h=>h.id==='veteran').every(h=>h.level===1500));
  assert.ok(late.veteranChoices[2].traineeUptime>late.veteranChoices[0].traineeUptime);
  const back=E.suggestExperienceRange(late.team,settings,['support','filler'],1250);
  check(E,back,settings,[1,2,3]);
  assert.equal(back.experiencePlan.levelerCount,1);
  assert.ok(back.team.slice(1).every(h=>h.level===15000));
  assert.equal(JSON.stringify(team),original);
});

test('a two-copy optimum can win outright, subject to account, attacker and roster constraints',()=>{
  const E=load();
  const s={...settings,heroCopies:{...settings.heroCopies,support:1},experienceAttacker:1};
  const two=E.optimizeTeam(team,s,'experience');
  check(E,two,s,[1,2,3]);
  assert.equal(two.experiencePlan.levelerCount,2);
  for(const choice of two.veteranChoices) {
    assert.equal(choice.attackerIndex,1);
    assert.equal(choice.team[1].id,'archer');
  }
  const restricted={...s,heroCopies:{...s.heroCopies,veteran:2}};
  check(E,E.optimizeTeam(team,restricted,'experience'),restricted,[1,2]);
  const locked=[...team.slice(0,3),slot('veteran',1250,true),slot('support',5200,true)];
  const only=E.optimizeTeam(locked,s,'experience');
  check(E,only,s,[2]);
  assert.equal(only.team[3].locked,true);
  assert.equal(only.team[4].level,5200);
  check(E,E.optimizeTeam(locked.map(h=>({...h,locked:true})),s,'experience'),s,[2]);
  check(E,E.optimizeTeam(team,s,'experience',[]),s,[3]);
  assert.throws(()=>E.optimizeTeam(team,restricted,'experience',[]),/available cards/);
});

test('count search respects optional roster exclusions and leaves captured tooltips in single-recipient mode',()=>{
  const E=load(),s={...settings,requiredHeroes:['archer','ballista']};
  check(E,E.optimizeTeam(team,s,'experience',['support','filler']),s,[1]);
  const result=E.optimizeTeam(team,{...settings,experienceSkillPowerMode:'captured'},'experience');
  assert.equal(result.veteranChoices,undefined);
  assert.equal(result.experiencePlan.recipientCopies,1);
});

test('duplicate tile pruning preserves fixed killers, distinct unlocks and the full placement optimum',()=>{
  const E=load();
  const slots=[slot('veteran',1250,true),slot('archer'),slot('archer'),slot('support',4999),slot('support',5000)];
  const tiles=['normal','milestone','synergy','skill','experience'];
  for(const attacker of [1,2,'best']) {
    const s={...settings,experienceAttacker:attacker,experienceStyle:'tycoon'};
    const score=E.makeScorer(s,'experience',slots), trial=slots.map(h=>({...h}));
    let best=0;
    function visit(i) {
      if(i===trial.length) {best=Math.max(best,score(trial));return;}
      for(const tile of tiles) {
        const used=trial.slice(0,i).filter(h=>h.tile===tile).length;
        if(tile!=='normal' && used>=(tile==='experience'?1:3)) continue;
        trial[i].tile=tile;
        visit(i+1);
      }
    }
    visit(0);
    const result=E.optimizePlacements(slots,s,'experience');
    assert.ok(Math.abs(result.score/best-1)<1e-10);
    if(attacker!=='best') {
      assert.equal(result.team[attacker].tile,'experience');
      assert.equal(result.team[3-attacker].tile,'skill');
    }
  }
});
