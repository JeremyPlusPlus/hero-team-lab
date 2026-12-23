'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname,'..','engine.js'),'utf8');
function load(heroes) {
  const window = {HERO_DATA:{meta:{statAliases:{}},heroes:heroes.map(h=>({name:h.id,milestones:[],synergies:[],...h}))}};
  vm.runInNewContext(source,{window});
  return window.HeroEngine;
}
const slot = (id,level,locked=false,tile='normal') => ({id,level,locked,tile});
const neutral = {experienceLeveler:0,grandMaster:false,snowFort:false,accountSynergyBoosts:false,tournamentMilestoneBonus:0, prestigeSynergyBonus:0, milestoneScale:1};
const milestone = (type,value,level,global=false) => ({type,value,level,global});

test('the climb covers every level once and splits on XP milestones, tiers and style unlocks', () => {
  const E=load([{id:'a',milestones:[milestone('Super Exp Amount',20,3000),milestone('Kill Gold',20,3500)]}]);
  const team=[slot('a',32)];
  const ranges=E.experienceRanges(team,neutral);
  assert.deepEqual(Array.from(ranges,r=>r.from),[1,15,50,100,150,250,300,500,1000,1250,1500,2500,3000,4000]);
  for(let i=1;i<ranges.length;i++) assert.equal(ranges[i-1].to+1,ranges[i].from);
  assert.equal(ranges.at(-1).to,4500);
  assert.deepEqual(Array.from(E.experienceRanges(team,{...neutral,maxTier:2}),r=>r.from),[1,15,300,500,1000,1250,2500,3000,4000]);
  assert.throws(()=>E.experienceRanges(team,{}),/Choose a hero/);
});

test('a range recommendation reconsiders style and attacker, retaining locks and support levels', () => {
  const E=load([{id:'target'},{id:'veteran'},{id:'fixed'},{id:'carry',milestones:[milestone('Boss Exp',300,200)]}]);
  const team=[slot('target',50),slot('fixed',350,true),slot('veteran',250),slot('carry',1000)];
  const before=JSON.stringify(team);
  const settings={...neutral,snowFort:true,experienceAttacker:'self',experienceStyle:'none'};
  const result=E.suggestExperienceRange(team,settings,['veteran','carry'],450);
  assert.equal(result.from,300); assert.equal(result.to,499);
  assert.equal(result.experiencePlan.shared,true);
  assert.equal(result.team[result.attackerIndex].id,'carry');
  assert.equal(result.team[result.attackerIndex].tile,'experience');
  assert.equal(result.team[0].id,'target'); assert.equal(result.team[0].level,300);
  assert.equal(result.team[1].id,'fixed'); assert.equal(result.team[1].locked,true);
  assert.deepEqual(Array.from(result.team.slice(1),s=>s.level),[350,250,1000]);
  assert.ok(result.team.some(s=>s.id==='veteran'));
  assert.equal(JSON.stringify(team),before);
  const replay=E.evaluate(result.team,{...settings,experienceStyle:result.style,experienceAttacker:result.attackerIndex});
  assert.equal(replay.metrics.experience,result.score);
  const solo=E.suggestExperienceRange([slot('target',1)],settings,[],4500);
  assert.equal(solo.style,'industrialist'); assert.equal(solo.attackerIndex,0);
});

test('a selected separate attacker stays in its slot and can only share through a legal Veteran', () => {
  const E=load([{id:'target'},{id:'fixed'},{id:'carry'},{id:'veteran'}]);
  const team=[slot('fixed',1000),slot('target',37),slot('carry',5000)];
  const settings={...neutral,experienceLeveler:1,experienceAttacker:2};
  const result=E.optimizeTeam(team,settings,'experience',['veteran']);
  assert.equal(result.team[0].id,'veteran');
  assert.equal(result.team[1].id,'target'); assert.equal(result.team[1].level,37);
  assert.equal(result.team[2].id,'carry'); assert.equal(result.team[2].level,5000);
  assert.equal(result.experiencePlan.shared,true);
  assert.throws(()=>E.optimizeTeam(team,settings,'experience',['fixed']),/needs Veteran/);
  assert.throws(()=>E.optimizeTeam(team.map(s=>({...s,locked:true})),settings,'experience',['veteran']),/need 1 available slots/);
});

test('leveling copies share the protected target level while unlocked copies still follow the roster', () => {
  const E=load([{id:'target'},{id:'veteran'},{id:'other'}]);
  const team=[slot('target',4500),slot('target',1),slot('target',15000,true),slot('other',10000),slot('other',3000)];
  const settings={...neutral,experienceLeveler:1};
  const result=E.suggestExperienceRange(team,settings,['veteran'],500);
  assert.deepEqual(Array.from(result.team,s=>s.id),['veteran','target','target','veteran','veteran']);
  assert.deepEqual(Array.from(result.team,s=>s.level),[10000,500,500,10000,3000]);
  assert.equal(result.experiencePlan.levelerIndex,1);
  const customSupports=E.suggestExperienceRange(team,{...settings,experienceSupportLevel:6000},['veteran'],500);
  assert.deepEqual(Array.from(customSupports.team,s=>s.level),[6000,500,500,10000,3000]);
  assert.throws(()=>E.suggestExperienceRange([...team,slot('other',200)],settings,['veteran'],500),/at most 3 copies/);
  const allLocked=team.map(s=>({...s,locked:true}));
  const fixed=E.suggestExperienceRange(allLocked,settings,[],2500);
  assert.deepEqual(Array.from(fixed.team,s=>s.id),allLocked.map(s=>s.id));
  assert.deepEqual(Array.from(fixed.team.slice(0,3),s=>s.level),[2500,2500,2500]);
  assert.equal(fixed.experiencePlan.shared,false);
});

test('team suggestions cannot borrow high-level milestones from an extra copy of the leveling hero', () => {
  const E=load([{id:'target',milestones:[milestone('Rank Exp',100000,1000,true)]},
    {id:'support',milestones:[milestone('Rank Exp',100,1,true)]}]);
  const team=[slot('target',1),slot('target',15000),slot('support',15000)];
  for(const snowFort of [false,true]) {
    const settings={...neutral,grandMaster:true,snowFort,experienceStyle:'none',experienceAttacker:'self'};
    const result=E.optimizeTeam(team,settings,'experience',['target','support']);
    assert.deepEqual(Array.from(result.team,s=>s.id),['target','support','support']);
    assert.deepEqual(Array.from(result.team,s=>s.level),[1,10000,15000]);
    const flatPerSupport=Math.round(100*1.1**2*(snowFort?1.2:1));
    assert.ok(Math.abs(result.score-(1+2*flatPerSupport/100)*(snowFort?1.2:1))<1e-10);
    if(snowFort) assert.equal(result.team[0].tile,'experience');
    const replay=E.evaluate(result.team,settings);
    assert.equal(replay.style.count,2);
    assert.equal(result.score,replay.metrics.experience);
  }
});

test('tile suggestions return every locked leveling copy at the current level', () => {
  const E=load([{id:'target',milestones:[milestone('Rank Exp',100,25,true)]},{id:'veteran'}]);
  const team=[slot('target',25,true),slot('target',15000,true),slot('veteran',15000,true)];
  const settings={...neutral,grandMaster:true,snowFort:true,experienceStyle:'none',experienceAttacker:'self'};
  const result=E.optimizePlacements(team,settings,'experience');
  assert.deepEqual(Array.from(result.team,s=>s.level),[25,25,15000]);
  assert.ok(result.team.every(s=>s.locked));
  assert.equal(E.evaluate(result.team,settings).style.count,1);
  assert.equal(result.score,E.evaluate(result.team,settings).metrics.experience);
});

test('XP placement searches the Veteran skill tile together with the leveler and attacker tiles', () => {
  const E=load([
    {id:'target',milestones:[milestone('Rank Exp',30,25,true)]},
    {id:'veteran',milestones:[milestone('Rank Exp',5,25,true)]},
    {id:'carry',milestones:[milestone('Boss Exp',250,100)]}
  ]);
  const team=[slot('target',250,true),slot('veteran',1000,true),slot('carry',1000,true)];
  const settings={...neutral,snowFort:true};
  const result=E.optimizePlacements(team,settings,'experience');
  const tiles=['normal','milestone','synergy','skill','experience'];
  let best=0;
  for(const a of tiles) for(const b of tiles) for(const c of tiles) {
    if([a,b,c].filter(tile=>tile==='experience').length>1) continue;
    const candidate=team.map((s,i)=>({...s,tile:[a,b,c][i]}));
    best=Math.max(best,E.evaluate(candidate,settings).metrics.experience);
  }
  assert.ok(Math.abs(result.score-best)<1e-9);
  assert.equal(result.team[1].tile,'skill');
  assert.equal(result.experiencePlan.attackerIndex,2);
  assert.equal(result.team[2].tile,'experience');
});

function marginalSwapPlan() {
  // Both teams double their boss payout at 15. Relative to the incumbent's
  // 100,000 Rank XP, the challenger adds 5,000 at 15 and 5,001 at 50.
  const E=load([{id:'target',milestones:[milestone('Boss Exp',100,15)],synergies:[
    {tier:1,type:'Rank Exp',global:true,value:10000,requires:['early']},
    {tier:2,type:'Rank Exp',global:true,value:15000,requires:['late']},
    {tier:3,type:'Rank Exp',global:true,value:1,requires:['late']},
    {tier:4,type:'Rank Exp',global:true,value:10000,requires:['late']}
  ]},{id:'early'},{id:'late'}]);
  const settings={...neutral,experienceBaseRankXp:90000};
  const start=[slot('target',1),slot('early',10000)];
  const rows=[1,15,50,100].map(rank=>E.suggestExperienceRange(start,settings,['early','late'],rank));
  return {E,settings,rows};
}

test('the minimum XP gain accepts fractional percentages and defaults invalid input to 5%', () => {
  const E=load([]);
  assert.equal(E.minimumPlanGain,5);
  for(const value of [undefined,null,false,'','   ','bad',NaN,Infinity,-Infinity]) {
    assert.equal(E.normalizeExperienceMinGain(value),5);
  }
  for(const [value,expected] of [[-2,0],[0,0],['0',0],[' 0.125 ',0.125],[148.5,148.5]]) {
    assert.equal(E.normalizeExperienceMinGain(value),expected);
  }
});

test('the same searched stages can be replayed at different gain limits and restored independently', () => {
  const {E,settings,rows}=marginalSwapPlan();
  const custom={...settings,experienceMinGain:10};
  const select=E.prepareExperienceRoute(rows,custom);
  const original=select(7);
  const swapAt=stages=>stages.find(row=>row.team[1].id==='late').from;
  // The challenger gains 5%, 5.001%, then 15.001% at the three unlocks.
  for(const [gain,rank] of [[undefined,100],[0,15],[5,50],[5.001,100],[4.999,15],[10,100],[null,50]]) {
    const plan=[];
    for(const row of rows) plan.push(E.experiencePlanStep(plan.at(-1),row,custom,plan,gain));
    assert.equal(swapAt(plan),rank);
    const route=select(7,gain);
    assert.equal(swapAt(route.rows),rank);
    assert.equal(route.minimumLoss===0,rank===15);
    assert.equal(route.swaps,1);
  }
  assert.deepEqual(select(7),original);
  assert.equal(swapAt(E.prepareExperienceRoute(rows,settings)(7).rows),50);
});

test('a zero gain threshold still skips equal payouts', () => {
  const E=load([{id:'target'},{id:'a'},{id:'b'}]);
  const settings={...neutral,experienceMinGain:0};
  const [first,next]=['a','b'].map((id,i)=>E.suggestExperienceRange(
    [slot('target',1),slot(id,1000)],settings,[id],i?15:1));
  assert.equal(first.score,next.score);
  assert.equal(E.experiencePlanStep(first,next,settings).team[1].id,'a');
  assert.equal(E.prepareExperienceRoute([first,next],settings)(0).swaps,0);
});

test('a gain threshold above 100% still applies strictly to a style unlock', () => {
  const E=load([{id:'target'}]);
  const rows=[300,500].map(rank=>E.suggestExperienceRange([slot('target',1)],neutral,[],rank));
  const select=E.prepareExperienceRoute(rows,neutral);
  // Exp Factory takes the leveler from 1 to 3.45 XP per boss.
  for(const [gain,style] of [[245,'none'],[244.99,'expFactory'],[245,'none']]) {
    assert.equal(E.experiencePlanStep(rows[0],rows[1],neutral,[],gain).style,style);
    assert.equal(select(0,gain).rows[1].style,style);
  }
});

test('the plan rejects exactly 5.000% and accepts the same challenger at 5.001% on the next unlock', () => {
  const {E,settings,rows}=marginalSwapPlan();
  const original=JSON.stringify(rows);
  const first=E.experiencePlanStep(null,rows[0],settings);
  assert.equal('previousScore' in first,false);
  assert.equal('xpGain' in first,false);
  assert.deepEqual(first,rows[0]);
  const kept=E.experiencePlanStep(first,rows[1],settings);
  assert.equal(rows[1].team[1].id,'late');
  assert.equal(kept.team[1].id,'early');
  assert.equal(kept.previousScore,2*first.score);
  assert.ok(Math.abs(rows[1].score/kept.previousScore-1.05)<1e-12);
  assert.equal(kept.score,kept.previousScore);
  assert.equal(kept.xpGain,0);
  assert.equal(kept.attackerComparison.rows[kept.attackerIndex].score,kept.score);
  const changed=E.experiencePlanStep(kept,rows[2],settings);
  assert.equal(changed.team[1].id,'late');
  assert.equal(changed.previousScore,kept.score);
  assert.ok(Math.abs(changed.xpGain-5.001)<1e-10);
  const groups=E.groupExperienceRanges([first,kept,changed]);
  assert.deepEqual(Array.from(groups,g=>[g.from,g.to]),[[1,49],[50,99]]);
  assert.equal(JSON.stringify(rows),original);
});

test('a small duplicate swap cannot claim the gain from a newly unlocked style and attacker', () => {
  const E=load([{id:'target'},{id:'veteran'},{id:'old'},{id:'new',milestones:[milestone('Rank Exp',2,1,true)]}]);
  const settings={...neutral,experienceLeveler:1,experienceVeteranStacks:0,experienceVeteranSuperChance:0};
  const team=[slot('veteran',1000,true),slot('target',300),slot('target',300,true),
    slot('old',800),slot('new',770,true),slot('old',760,true)];
  const first=E.suggestExperienceRange(team,settings,['old'],300);
  const proposed=E.suggestExperienceRange(team,settings,['new'],500);
  const kept=E.experiencePlanStep(first,proposed,settings);
  assert.equal(first.attackerIndex,0);
  assert.equal(proposed.team[3].id,'new');
  assert.deepEqual(Array.from(kept.team,s=>[s.id,s.level,s.locked]),team.map(s=>[s.id,s.id==='target'?500:s.level,s.locked]));
  assert.equal(kept.style,'expFactory');
  assert.equal(kept.attackerIndex,1);
  assert.equal(kept.previousScore,first.score);
  assert.ok(Math.abs(kept.xpGain-72.5)<1e-10);
  assert.equal(kept.score,E.evaluate(kept.team,settings).metrics.experience);
  assert.equal(kept.attackerComparison.rows[1].score,kept.score);
  assert.equal(E.experiencePlanStep(first,proposed,settings,[],0).team[3].id,'new');
});

// Each fixture has a small proposed change at the second unlock. The third
// unlock makes switching worthwhile even with a 7% loss budget.
function checkDelayedChange(E,settings,rows,kind,keptScore,finalBaseline) {
  const [first,next,last]=rows;
  const kept=E.experiencePlanStep(first,next,settings);
  const changed=E.experiencePlanStep(kept,last,settings);
  const select=E.prepareExperienceRoute(rows,settings);
  const minimized=select(7), strict=select(0);
  assert.ok(next.score>keptScore && next.score/keptScore<=1.05+1e-12);
  assert.ok(Math.abs(strict.minimumLoss-100*(1-keptScore/next.score))<1e-9);
  for(const plan of [[first,kept,changed],minimized.rows,strict.rows]) {
    const [,middle,end]=plan;
    assert.equal(middle.previousScore,keptScore);
    assert.equal(middle.score,keptScore);
    assert.equal(middle.xpGain,0);
    assert.equal(middle.style,first.style);
    assert.equal(middle.attackerIndex,first.attackerIndex);
    assert.equal(middle.attackerComparison.selectedIndex,first.attackerIndex);
    assert.equal(middle.attackerComparison.rows[middle.attackerIndex].score,keptScore);
    assert.deepEqual(Array.from(middle.team,s=>[s.id,s.level,s.tile,s.locked]),
      Array.from(first.team,s=>[s.id,s.id==='target'?next.from:s.level,s.tile,s.locked]));
    assert.ok(Math.abs(end.previousScore-finalBaseline)<1e-10);
    assert.ok(end.xpGain>5);
    assert.ok(Math.abs(end.xpGain-100*(last.score/finalBaseline-1))<1e-9);
    const groups=E.groupExperienceRanges(plan);
    assert.deepEqual(Array.from(groups,g=>[g.from,g.to]),[[first.from,next.to],[last.from,last.to]]);
    assert.deepEqual(Array.from(groups[1].changes),[kind]);
  }
}

test('a 0.8% style change waits until a worthwhile style unlocks', () => {
  const E=load([{id:'target',synergies:[
    {tier:1,type:'Boss Exp',value:25,global:true,requires:['support']}
  ]},{id:'support'}]);
  const team=[slot('target',250),slot('support',800)];
  const rows=[250,300,500].map(rank=>E.suggestExperienceRange(team,neutral,['support'],rank));
  assert.deepEqual(rows.map(r=>r.style),['none','commander','expFactory']);
  checkDelayedChange(E,neutral,rows,'style',1.25,1.25);
});

test('an attacker-only gain of exactly 5% keeps Veteran sharing while both leveling copies progress', () => {
  const E=load([{id:'target',milestones:[milestone('Boss Exp',26,15),milestone('Boss Exp',10,50)]},
    {id:'veteran',milestones:[milestone('Boss Exp',20,1)]}]);
  const settings={...neutral,experienceVeteranStacks:0,experienceVeteranSuperChance:0,experienceAttacker:'self'};
  const team=[slot('target',1),slot('veteran',900,true),slot('target',1,true)];
  const rows=[1,15,50].map(rank=>E.suggestExperienceRange(team,settings,[],rank));
  assert.deepEqual(rows.map(r=>r.attackerIndex),[1,0,0]);
  assert.equal(rows[1].score,1.26);
  checkDelayedChange(E,settings,rows,'attacker',1.2,1.2);
});

test('a tile-only move compares the same rank with the previous tile even after new milestones', () => {
  const E=load([{id:'target',milestones:[milestone('Boss Exp',150,15),milestone('Boss Exp',200,50)]}]);
  const settings={...neutral,snowFort:true,experienceTile:10};
  const rows=[1,15,50].map(rank=>E.suggestExperienceRange([slot('target',1)],settings,[],rank));
  assert.deepEqual(rows.map(r=>r.team[0].tile),['experience','milestone','milestone']);
  checkDelayedChange(E,settings,rows,'tiles',2.5*1.1,2.5*3*1.1);
});

test('a deferred tile move can later pay off without the proposed 5% hero replacement', () => {
  const E=load([{id:'target',milestones:[milestone('Boss Exp',150,15),milestone('Boss Exp',200,50)],
    synergies:[{tier:3,type:'Rank Exp',value:5,global:true,requires:['new']}]},{id:'old'},{id:'new'}]);
  const settings={...neutral,snowFort:true,experienceTile:10};
  const team=[slot('target',1),slot('old',10000)];
  const [first,next,last]=[1,15,50].map(rank=>E.suggestExperienceRange(team,settings,['old','new'],rank));
  const kept=E.experiencePlanStep(first,next,settings);
  assert.equal(kept.team[0].tile,'experience');
  assert.equal(last.team[1].id,'new');
  const changed=E.experiencePlanStep(kept,last,settings,[first,next]);
  assert.equal(changed.team[0].tile,'milestone');
  assert.equal(changed.team[1].id,'old');
  assert.ok(Math.abs(last.score/changed.score-1.05)<1e-10);
  assert.ok(changed.xpGain>15);
});

test('minimizing changes delays an unavoidable swap until the gain exceeds 5%', () => {
  const {E,settings,rows}=marginalSwapPlan();
  // The 7% loss limit rules out starting with late or ending with early.
  const select=E.prepareExperienceRoute(rows,settings);
  const route=select(7);
  assert.equal(route.swaps,1);
  assert.deepEqual(Array.from(route.rows,row=>row.team[1].id),['early','early','late','late']);
  const kept=route.rows[1];
  assert.equal(kept.bestScore,rows[1].score);
  assert.ok(Math.abs(kept.xpLoss-100*(1-1/1.05))<1e-10);
  assert.ok(Math.abs(route.rows[2].xpGain-5.001)<1e-10);
  // A zero-loss path would require the rejected 5% swap at rank 15.
  const strict=select(0);
  assert.equal(strict.minimumLoss,kept.xpLoss);
  assert.equal(strict.rows[1].team[1].id,'early');
  assert.ok(Math.abs(strict.rows[2].xpGain-5.001)<1e-10);
  assert.equal(Math.max(...strict.rows.map(row=>row.xpLoss)),strict.minimumLoss);
});

test('a later winner can avoid an early swap only if every range meets the XP limit', () => {
  const E=load([{id:'target',synergies:[
    {tier:1,type:'Boss Exp',global:true,value:10,requires:['early']},
    {tier:3,type:'Boss Exp',global:true,value:25,requires:['late']}
  ]},{id:'early'},{id:'late'}]);
  const rows=[
    {from:1,to:49,team:[slot('target',1),slot('early',10000)]},
    {from:50,to:299,team:[slot('target',50),slot('late',10000)]}
  ];
  const original=JSON.stringify(rows);
  const select=E.prepareExperienceRoute(rows,{...neutral,experienceSkills:false});
  const atTen=select(10);
  assert.equal(atTen.swaps,0);
  assert.ok(atTen.rows.every(r=>r.team[1].id==='late'));
  assert.ok(Math.abs(atTen.rows[0].xpLoss-100/11)<1e-9);
  assert.equal(atTen.rows[1].xpLoss,0);
  for(const limit of [9,0]) {
    const exact=select(limit);
    assert.equal(exact.swaps,1);
    assert.ok(exact.rows.every(row=>row.xpLoss===0 && row.score===row.bestScore));
    assert.equal(exact.rows[0].team[1].id,'early');
  }
  assert.equal(JSON.stringify(rows),original);
});

test('a rearrangement of copies is free and applying a route keeps custom levels and locks', () => {
  const E=load([{id:'target'},{id:'other'},{id:'fixed'}]);
  const rows=[1,500,2500].map((from,i)=>({from,to:[499,2499,4500][i],team:[
    slot('target',from),slot('fixed',713,true),slot('target',from,true),
    slot('other',15000,false,i===1?'milestone':'normal'),slot('other',15000,false,i===1?'normal':'milestone')
  ]}));
  const {rows:plan,swaps}=E.prepareExperienceRoute(rows,neutral)(0);
  assert.equal(swaps,0);
  for(const row of plan) {
    assert.equal(row.team[2].level,row.from);
    assert.equal(row.team[2].locked,true);
    assert.deepEqual({...row.team[1]},rows[0].team[1]);
    assert.equal(row.team[3].tile,plan[0].team[3].tile);
    assert.equal(row.team[4].tile,plan[0].team[4].tile);
  }
});

test('every hero can minimize changes with XP, attacker and style that replay at each unlock', () => {
  const window={};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'..','data.js'),'utf8'),{window});
  vm.runInNewContext(source,{window});
  const E=window.HeroEngine;
  const settings={experienceLeveler:1,experienceAttacker:'self',experienceStyle:'none',experienceSkillPowerMode:'lineup',
    experienceSupportLevel:15000,experienceSkills:true,snowFort:true,requirementReduction:1};
  const board=(id,other,level)=>[slot('veteran',15000,true,'skill'),slot(id,level,false,'experience'),
    slot('archer',15000,false,'skill'),slot('ballista',15000,false,'skill'),slot(other,15000,false,'milestone')];
  assert.equal(window.HERO_DATA.heroes.length,42);
  for(const {id} of window.HERO_DATA.heroes) {
    const stages=E.experienceRanges(board(id,'ranger',1),settings).map(({from,to},i)=>({
      from,to,team:board(id,i%2?'wizard':'ranger',from)
    }));
    const chosen=E.prepareExperienceRoute(stages,settings)(7);
    assert.equal(chosen.rows.length,stages.length);
    for(const group of E.groupExperienceRanges(chosen.rows).slice(1)) {
      assert.ok(group.stages[0].xpGain>5,id+' at '+group.from);
    }
    for(const row of chosen.rows) {
      const label=id+' at '+row.from;
      assert.equal(row.team[1].id,id,label);
      assert.equal(row.team[1].level,row.from,label);
      assert.equal(row.team[0].locked,true,label);
      assert.ok(row.xpLoss>=0 && row.xpLoss<=7+1e-9,label);
      assert.ok(Math.abs((1-row.score/row.bestScore)*100-row.xpLoss)<1e-8,label);
      const applied=E.evaluate(row.team,{...settings,experienceAttacker:row.attackerIndex,experienceStyle:row.style});
      assert.equal(applied.metrics.experience,row.score,label);
      assert.equal(row.attackerComparison.rows[row.attackerIndex].score,row.score,label);
    }
  }
});

function stage(from,to) {
  return {from,to,team:[slot('a',from),slot('veteran',1000,false,'skill'),slot('b',1000),slot('b',1000)],
    style:'none',attackerIndex:1,experiencePlan:{levelerIndex:0},score:from};
}

test('consecutive unlocks share a recommendation while retaining the exact payout and slots at each level', () => {
  const E=load([]), first=stage(1,14), second=stage(15,49), third=stage(50,99);
  // Move Veteran and its attack role together among the unlocked slots.
  [second.team[1],second.team[2]]=[second.team[2],second.team[1]];
  second.attackerIndex=2;
  const stages=[first,second,third], before=JSON.stringify(stages);
  const groups=E.groupExperienceRanges(stages);
  assert.equal(groups.length,1);
  assert.deepEqual([groups[0].from,groups[0].to],[1,99]);
  assert.deepEqual(Array.from(groups[0].changes),[]);
  assert.equal(groups[0].stages.length,3);
  groups[0].stages.forEach((entry,i)=>assert.equal(entry,stages[i]));
  assert.equal(groups[0].stages.find(entry=>entry.from<=20 && entry.to>=20).score,15);
  assert.equal(JSON.stringify(stages),before);
});

test('shared progression on duplicate leveling copies does not split otherwise identical ranges', () => {
  const E=load([]), first=stage(1,14), second=stage(15,49);
  for(const row of [first,second]) {
    row.team[2]={...row.team[2],id:'a',level:row.from};
    row.team[3]={...row.team[3],id:'a',level:row.from,locked:true};
  }
  const groups=E.groupExperienceRanges([first,second]);
  assert.equal(groups.length,1);
  assert.deepEqual([groups[0].from,groups[0].to],[1,49]);
});

test('switching styles, heroes, levels, roles, placements or locked positions starts a new recommendation', () => {
  const E=load([]);
  const changes={
    style:row=>{row.style='commander';},
    leveler:row=>{row.team[0].id='b';},
    attacker:row=>{row.attackerIndex=2;},
    self:row=>{row.attackerIndex=0;},
    support:row=>{row.team[2].id='c';},
    level:row=>{row.team[3].level=1200;},
    tile:row=>{row.team[1].tile='milestone';},
    copies:row=>{row.team.pop();},
    lock:row=>{row.team[1].locked=true;}
  };
  for(const [reason,change] of Object.entries(changes)) {
    const a=stage(1,14), b=stage(15,49);
    change(b);
    const groups=E.groupExperienceRanges([a,b]);
    assert.equal(groups.length,2,reason);
    const expected={style:'style',attacker:'attacker',self:'attacker',tile:'tiles'}[reason] || 'lineup';
    assert.ok(groups[1].changes.includes(expected),reason);
  }
  const a=stage(1,14), b=stage(15,49);
  a.team[2].locked=true;
  b.team[3].locked=true;
  assert.equal(E.groupExperienceRanges([a,b]).length,2,'locks identify a specific duplicate slot');
});

test('only interchangeable duplicate attackers coalesce and disconnected ranges stay separate', () => {
  const E=load([]), a=stage(1,14), b=stage(15,49), c=stage(50,99);
  a.attackerIndex=2;
  b.attackerIndex=3;
  assert.equal(E.groupExperienceRanges([a,b]).length,1,'either identical unlocked copy can attack');
  a.team[2].tile=b.team[2].tile='milestone';
  const differentCopy=E.groupExperienceRanges([a,b]);
  assert.equal(differentCopy.length,2,'the attacking copy has a different tile');
  assert.deepEqual(Array.from(differentCopy[1].changes),['attacker']);
  a.team[2].tile=b.team[2].tile='normal';
  a.team[3].id=b.team[3].id='a';
  a.attackerIndex=0;
  assert.equal(E.groupExperienceRanges([a,b]).length,2,'leveler kills differ from shared kills by another copy of the same hero');
  assert.equal(E.groupExperienceRanges([stage(1,14),c]).length,2,'a gap in searched levels ends a group');
  b.style='commander';
  assert.equal(E.groupExperienceRanges([stage(1,14),b,c]).length,3,'returning to a former setup starts a new group');
  assert.equal(E.groupExperienceRanges([]).length,0);
});
