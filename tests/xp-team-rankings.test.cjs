'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const engine = fs.readFileSync(path.join(__dirname,'..','engine.js'),'utf8');
function load(extra) {
  const heroes = Object.entries({archer:{},ballista:{},veteran:{},rogue:{},warlord:{},...extra})
    .map(([id,hero])=>({id,name:id,milestones:[],synergies:[],...hero}));
  const context = vm.createContext({window:{HERO_DATA:{meta:{statAliases:{}},heroes}}});
  vm.runInContext(engine,context);
  return context.window.HeroEngine;
}
const slot = (id,level=5000,locked=false,tile='normal')=>({id,level,locked,tile});
const bare = {goldSkills:false,damageSkills:false,damageSupportSkills:false,
  snowFort:false,grandMaster:false,accountSynergyBoosts:false,milestoneScale:1,synergyScale:1,
  experienceLeveler:0,experienceAttacker:'best',experienceStyle:'none',experienceSupportLevel:5000,
  experienceArcherBonus:0,experienceBallistaBonus:0,experienceBallistaStacks:0,experienceVeteranStacks:0,
  experienceVeteranSuperChance:0,experienceVeteranShareChance:50};
const milestone = (type,value,global=false)=>({level:1,type,value,global});
const effect = (type,value,tier,requires,global=true)=>({type,value,tier,requires,global});
const rowFor = (result,id)=>result.rows.find(row=>row.id===id);
function near(actual,expected) {
  assert.ok(Math.abs(actual-expected) <= Math.max(1,Math.abs(expected))*1e-10, `${actual} vs ${expected}`);
}

test('a candidate enables Veteran’s directional XP synergy only when it qualifies for the tier',()=>{
  const E=load({veteran:{milestones:[milestone('Boss Exp',900)],
    synergies:[effect('Super Exp Amount',100,4,['warlord','skymage'])]},skymage:{},target:{}});
  const team=[slot('target',1),slot('archer',5000,true),slot('ballista',5000,true),
    slot('veteran',5000,true),slot('skymage',5000,true)];
  const settings={...bare,experienceAttacker:3};
  const before=JSON.stringify(team);
  const rank=level=>E.rankExperienceLevelers(team,settings,['rogue','warlord'],{level});
  const unlocked=rank(100),warlord=rowFor(unlocked,'warlord'),rogue=rowFor(unlocked,'rogue');
  assert.equal(warlord.score,2*rogue.score);
  assert.ok(warlord.rank < rogue.rank);
  assert.equal(warlord.attackerId,'veteran');
  assert.equal(warlord.shared,true);
  assert.equal(warlord.shareChance,0.5);
  const link=warlord.synergies.find(s=>s.ownerId==='veteran' && s.tier===4);
  assert.equal(link.candidateEnabled,true);
  assert.equal(link.candidateOwned,false);
  assert.deepEqual(Array.from(link.requires),['warlord','skymage']);
  assert.equal(rogue.synergies.some(s=>s.ownerId==='veteran'),false);
  const low=rank(50);
  assert.equal(rowFor(low,'warlord').score,rowFor(low,'rogue').score);
  assert.equal(rowFor(low,'warlord').rank,rowFor(low,'rogue').rank);
  assert.equal(rowFor(low,'warlord').synergies.length,0);
  assert.equal(JSON.stringify(team),before);
});

test('core leveler does not block new candidates; all eligible recipients reproduce the detailed boss award',()=>{
  const E=load({mentor:{milestones:[milestone('Super Exp Amount',75,true)]},veteran:{milestones:[milestone('Boss Exp',150)]},omitted:{}});
  const original=[slot('archer',1),slot('ballista'),slot('veteran'),slot('mentor')];
  const settings={...bare,snowFort:true,grandMaster:true,experienceStyle:'auto',experienceOptimizeSupportStyles:true};
  const result=E.rankExperienceLevelers(original,settings,['rogue','warlord'],{level:500});
  assert.equal(result.baseTeam[result.baseLevelerIndex].id,'archer');
  assert.equal(result.baseTeam[result.baseLevelerIndex].level,500);
  assert.ok(!rowFor(result,'omitted'));
  assert.ok(rowFor(result,'mentor'),'an initially selected hero is a candidate even outside the optional roster');
  for(const row of result.rows) {
    assert.equal(row.reason,null);
    assert.equal(row.team[row.levelerIndex].id,row.id);
    for(const id of ['archer','ballista','veteran']) assert.ok(row.team.some(s=>s.id===id));
    assert.ok(row.team.every((s,i)=>s.tile===result.baseTeam[i].tile));
    assert.ok(row.team.every(s=>s.id!==row.id || s.level===500));
    const replay=E.evaluate(row.team,{...settings,experienceLeveler:row.levelerIndex});
    near(row.score,replay.metrics.experience);
    assert.equal(replay.experiencePlan.attackerIndex,row.attackerIndex);
    assert.equal(row.attackerTile,row.team[row.attackerIndex].tile);
    assert.equal(row.styleId,replay.experiencePlan.styleId);
    if(row.id!=='archer') assert.ok(row.team.filter(s=>s.id==='archer').every(s=>s.level===5000));
  }
});

test('preserves unavailable rows, fixed killers, duplicate limits and the levels of locked copies',()=>{
  const E=load({target:{},fixed:{},veteran:{milestones:[milestone('Boss Exp',99)]}});
  const team=[slot('target',100),slot('archer'),slot('ballista'),slot('veteran'),slot('fixed',150,true),
    slot('rogue',100,true),slot('rogue',100,true), slot('rogue',100,true)];
  const result=E.rankExperienceLevelers(team,{...bare,experienceAttacker:3},['warlord','rogue'],{level:100});
  for(const id of ['veteran','fixed']){
    const row=rowFor(result,id);
    assert.equal(row.rank,null);
    assert.equal(row.score,null);
    assert.match(row.reason,/level/);
  }
  const rogue=rowFor(result,'rogue');
  assert.equal(rogue.changedSlot,null);
  assert.equal(rogue.team.filter(s=>s.id==='rogue').length,3);
  assert.equal(rogue.attackerIndex,3);
  assert.equal(rogue.team[4].id,'fixed');
  assert.equal(rogue.team[4].level,150);
  for(const row of result.rows.filter(r=>r.rank!==null)) assert.equal(row.team[3].id,'veteran');
  const allLocked=team.map(s=>({...s,locked:true}));
  const none=E.rankExperienceLevelers(allLocked,{...bare,experienceAttacker:3},['warlord'],{level:100});
  assert.match(rowFor(none,'warlord').reason,/No slot/);
  assert.throws(()=>E.rankExperienceLevelers(team,bare,['rogue'],{level:0}),/comparison level/);
});
