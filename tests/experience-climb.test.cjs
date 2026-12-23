'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const engine=fs.readFileSync(path.join(__dirname,'..','engine.js'),'utf8');
function load(others={}) {
  const heroes=Object.entries({archer:{},ballista:{},veteran:{},target:{},...others})
    .map(([id,hero])=>({id,name:id,milestones:[],synergies:[],...hero}));
  const window={HERO_DATA:{meta:{statAliases:{}},heroes}};
  vm.runInNewContext(engine,{window});
  return window.HeroEngine;
}
function loadGame() {
  const window={};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'..','data.js'),'utf8'),{window});
  vm.runInNewContext(engine,{window});
  return window.HeroEngine;
}
function finishCandidate(climb,id) {
  const stages=climb.stagesFor(id);
  let result=stages.next();
  while (!result.done) result=stages.next();
  assert.ok(result.value.effort>0,result.value.reason);
  return result.value;
}
function accountCandidate(E,id,settings) {
  return finishCandidate(E.createExperienceClimb([],settings,[id],{scope:'account'}),id);
}
const slot=(id,level=5000,locked=false)=>({id,level,locked,tile:'normal'});
const board=[slot('target',1),slot('archer',5000,true),slot('ballista',5000,true),slot('veteran',5000,true)];
const bare={experienceLeveler:0,experienceSupportLevel:3300,experienceAttacker:'self',experienceStyle:'none',
  snowFort:false,experienceSkills:false,goldSkills:false,damageSkills:false,damageSupportSkills:false,
  grandMaster:false,accountSynergyBoosts:false,tournamentMilestoneBonus:0, prestigeSynergyBonus:0, milestoneScale:1,synergyScale:1};
const get=(result,id)=>result.rows.find(row=>row.id===id);
const at=(row,rank)=>row.stages.find(s=>s.from<=rank && rank<=s.to);
function near(actual,expected) {
  assert.ok(Math.abs(actual-expected)<=Math.abs(expected)*1e-12,`${actual} versus ${expected}`);
}

test('cumulative game thresholds and per-hero ascensions determine the cost of all 4,499 transitions',()=>{
  const E=load({a:{},b:{}});
  for (const [rank,count,threshold] of [[1,0,0],[2,0,1000],[3,0,9200],[100,0,5821794000],[101,0,6171000000],
      [4500,0,8.29484313224769e35],[2,1,7.12e30],[3,1,5.696e31],[4500,1,6.4837755611288e41],[4500,10,2.17349958433048e52]]) {
    near(E.experienceRankThreshold(rank,count),threshold);
  }
  const result=E.rankExperienceClimb(board,{...bare,heroAscensionCounts:{a:2,b:1,target:1,archer:-2,other:4}},['a','b']);
  for(const [id,count,known] of [['a',2,true],['b',1,true],['target',1,true],['archer',0,false]]) {
    const row=get(result,id);
    assert.equal(row.ascensionCount,count);
    assert.equal(row.ascensionKnown,known);
    let next=1;
    for(const stage of row.stages) {
      assert.equal(stage.from,next);
      next=stage.to+1;
      near(stage.xpCost,E.experienceRankThreshold(next,count)-E.experienceRankThreshold(stage.from,count));
    }
    assert.equal(next,4500);
    near(row.stages.reduce((sum,s)=>sum+s.xpCost,0),E.experienceRankThreshold(4500,count));
    near(row.effort,row.stages.reduce((sum,s)=>sum+s.xpCost/s.score,0));
  }
  near(get(result,'a').effort/get(result,'b').effort,11);
  assert.equal(get(result,'b').rank,get(result,'target').rank);
  assert.ok(get(result,'a').rank>get(result,'b').rank);
  assert.equal(result.rows[0].relativeEffort,1);
});

test('cost-weighted stages can reverse early and late winners, without charging for rank 4500',()=>{
  const E=load({early:{milestones:[{level:3000,type:'Boss Exp',value:100}]},
    late:{synergies:[{tier:9,requires:['archer'],type:'Boss Exp',value:400}]}});
  const earlyCosts=Array(4499).fill(1);
  earlyCosts[0]=1e12;
  const earlyResult=E.rankExperienceClimb(board,bare,['early','late'],{levelCosts:earlyCosts});
  assert.ok(get(earlyResult,'early').effort<get(earlyResult,'late').effort);
  const seen=[];
  const lateResult=E.rankExperienceClimb(board,bare,['early','late'],{costForLevel:(rank,id)=>{
    if(id==='late') seen.push(rank);
    return rank===4499?1e12:1;
  }});
  assert.equal(seen.length,4499);
  assert.equal(seen[0],1);
  assert.equal(seen.at(-1),4499);
  const early=get(lateResult,'early'),late=get(lateResult,'late');
  assert.ok(late.effort<early.effort);
  assert.equal(at(early,1).score,2);
  assert.equal(at(late,1499).score,2);
  assert.equal(at(late,1500).score,10);
  near(late.effort,late.stages.reduce((sum,s)=>sum+s.xpCost/s.score,0));
  assert.throws(()=>E.rankExperienceClimb(board,bare,['early'],{levelCosts:[0]}),/4,499/);
});

test('each candidate searches its own support pair and tile layout again when a rank unlocks',()=>{
  const E=load({
    target:{synergies:[{tier:4,requires:['lateA','lateB'],type:'Boss Exp',value:3000}]},
    earlyA:{milestones:[{level:1,type:'Super Exp Amount',value:100,global:true}]},
    earlyB:{synergies:[{tier:1,requires:['earlyA'],type:'Boss Exp',value:175,global:true}]},
    lateA:{},lateB:{},
    excluded:{milestones:[{level:1,type:'Boss Exp',value:99999,global:true}]}
  });
  const team=[slot('target',1,true),slot('archer',5000,true),slot('ballista',5000,true),
    slot('veteran',5000,true),slot('earlyA',1900),slot('earlyB',800)];
  const supports=['earlyA','earlyB','lateA','lateB'];
  const settings={...bare,snowFort:true,experienceTile:5,experienceSynergyTilePercent:40,
    experienceMilestoneTilePercent:30,requiredHeroes:['archer','ballista','veteran']};
  const snapshot=JSON.stringify(team);
  const report=E.rankExperienceClimb(team,settings,supports);
  const boughtTeam=team.map((member,i)=>i===0?{...member,level:settings.experienceSupportLevel}:member);
  const supportPair=members=>Array.from(members.slice(4),m=>m.id).sort();
  for(const [id,index] of [['target',0],['archer',1]]) {
    const row=get(report,id);
    for(const rank of [1,100,500]) {
      const stage=at(row,rank);
      const replay={...settings,experienceLeveler:index,experienceLevelerRank:stage.from};
      const direct=E.optimizeTeam(boughtTeam,replay,'experience',supports);
      near(stage.score,direct.score);
      near(stage.score,E.evaluate(stage.team,replay).experiencePlan.score);
      assert.deepEqual(supportPair(stage.team),supportPair(direct.team));
      assert.equal(stage.team[index].tile,direct.team[index].tile);
      assert.equal(stage.levelerIndex,index);
      assert.equal(stage.attackerIndex,index);
      assert.deepEqual(Array.from(stage.team.slice(0,4),m=>m.id),['target','archer','ballista','veteran']);
      assert.deepEqual(Array.from(stage.team,m=>m.level),boughtTeam.map(m=>m.level));
    }
  }
  const before=at(get(report,'target'),99),after=at(get(report,'target'),100);
  assert.deepEqual(supportPair(before.team),['earlyA','earlyB']);
  assert.equal(before.levelerTile,'experience');
  assert.deepEqual(supportPair(after.team),['lateA','lateB']);
  assert.equal(after.levelerTile,'synergy');
  assert.ok(after.score>4*before.score);
  assert.deepEqual(supportPair(at(get(report,'archer'),100).team),['earlyA','earlyB']);
  assert.equal(report.rows.some(row=>row.id==='excluded'),false);
  assert.equal(JSON.stringify(team),snapshot);
});

test('account-wide climbs give the same teams, scores and rank costs with empty or conflicting editors',()=>{
  const E=load({
    target:{milestones:[{level:200,type:'Super Exp Amount',value:150,global:true}]},
    excluded:{milestones:[{level:1,type:'Super Exp Amount',value:99999,global:true}]}
  });
  const account={...bare,maxTier:2,heroAscensionCounts:{target:2,archer:1},
    heroRanks:{archer:122,ballista:130,veteran:155},experienceSkillPowerMode:'lineup'};
  const a=[{...slot('excluded',1,true),combatStyle:'magnate'},slot('target',88,true),
    slot('target',7200),{...slot('veteran',11200),tile:'experience'}];
  const b=[{...slot('ballista',12,true),tile:'synergy'},slot('ballista',29,true),
    {...slot('archer',5000,true),combatStyle:'tycoon'}];
  const configs=[
    [a,{experienceLeveler:1,experienceAttacker:0,experienceHero:0,experienceStyle:'industrialist',
      experienceSupportLevel:73,experienceOptimizeSupportStyles:false}],
    [b,{experienceLeveler:0,experienceAttacker:2,experienceHero:2,experienceStyle:'none',
      experienceSupportLevel:99000,experienceOptimizeSupportStyles:true}]
  ];
  const original=JSON.stringify(configs);
  for(const levelMode of ['suggest','permanent']) {
    const options={scope:'account',levelMode,addedHeroLevel:200};
    const baseline=E.rankExperienceClimb([],{...account,experienceLeveler:null},['target'],options);
    assert.equal(baseline.scope,'account');
    assert.equal(baseline.from,1500);
    assert.equal(baseline.to,4500);
    assert.equal(baseline.baseLevelerIndex,null);
    assert.deepEqual(Array.from(baseline.baseTeam),[]);
    assert.deepEqual(Array.from(baseline.rows,r=>r.id).sort(),['archer','ballista','target','veteran']);
    for(const [editor,overrides] of configs) {
      const result=E.rankExperienceClimb(editor,{...account,...overrides},['target'],options);
      assert.deepEqual(result.rows,baseline.rows);
    }
    for(const row of baseline.rows) {
      assert.ok(row.rank);
      const ascensions=account.heroAscensionCounts[row.id]??0;
      let nextRank=1500;
      for(const stage of row.stages) {
        assert.equal(stage.from,nextRank);
        nextRank=stage.to+1;
        near(stage.xpCost,E.experienceRankThreshold(nextRank,ascensions)-E.experienceRankThreshold(stage.from,ascensions));
      }
      assert.equal(nextRank,4500);
      near(row.stages.reduce((total,stage)=>total+stage.xpCost,0),
        E.experienceRankThreshold(4500,ascensions)-E.experienceRankThreshold(1500,ascensions));
      near(row.effort,row.stages.reduce((total,stage)=>total+stage.xpCost/stage.score,0));
      for(const stage of row.stages) {
        assert.equal(stage.team.length,10);
        assert.equal(stage.team[stage.levelerIndex].id,row.id);
        assert.ok(stage.team.every(m=>!m.locked && m.id!=='excluded'));
        for(const id of ['archer','ballista','veteran','target']) {
          const copies=stage.team.filter(m=>m.id===id);
          if(id!=='target' || row.id===id) assert.ok(copies.length>=1);
          assert.ok(copies.length<=3);
          assert.ok(copies.every(m=>m.level===(levelMode==='suggest'&&id===row.id?stage.from:200)));
        }
      }
    }
  }
  assert.equal(JSON.stringify(configs),original);
});

test('account candidates tied by rank 1500 stay tied unless an unlock changes their XP within the comparison',()=>{
  function compare(laterUnlock) {
    const hero=level=>({milestones:[{level,type:'Boss Exp',value:1000}],
      synergies:[{tier:4,requires:['veteran'],type:'Super Exp Amount',value:20}]});
    const E=load({archer:hero(100),ballista:hero(laterUnlock)});
    return E.rankExperienceClimb([],bare,[],
      {scope:'account',levelMode:'suggest',addedHeroLevel:2500,costForLevel:()=>1});
  }
  const baseline=compare(100),beforeStart=compare(1250),duringClimb=compare(2000);
  const ordered=result=>Array.from(result.rows,r=>[r.id,r.rank,r.effort]);
  assert.deepEqual(ordered(beforeStart),ordered(baseline));
  const early=get(beforeStart,'archer'),late=get(beforeStart,'ballista');
  assert.equal(early.rank,late.rank);
  assert.equal(late.stages[0].from,1500);
  assert.ok(late.stages[0].synergies.some(s=>s.ownerId==='ballista' && s.tier===4 && s.candidateOwned));
  const delayed=get(duringClimb,'ballista');
  assert.equal(at(delayed,1499),undefined);
  assert.ok(at(delayed,1999).score<at(late,1999).score);
  near(at(delayed,2000).score,at(late,2000).score);
  assert.ok(delayed.effort>late.effort);
  assert.ok(delayed.rank>get(duringClimb,'archer').rank);
});

test('account cost inputs use exactly the transitions from 1500 to 4499',()=>{
  const E=load(), options={scope:'account'}, seen=[];
  function consume(extra) {
    const climb=E.createExperienceClimb([],bare,[],{...options,...extra});
    assert.equal(climb.from,1500);
    assert.equal(climb.to,4500);
    const stages=Array.from(climb.stagesFor('archer'));
    assert.equal(stages[0].from,1500);
    assert.equal(stages.at(-1).to,4499);
    return stages.map(s=>s.xpCost);
  }
  const costs=Array.from({length:3000},(_,i)=>100+i);
  const byFunction=consume({costForLevel:(rank,id)=>{
    assert.equal(id,'archer');
    seen.push(rank);
    return costs[rank-1500];
  }});
  assert.deepEqual(seen,Array.from({length:3000},(_,i)=>1500+i));
  assert.deepEqual(consume({levelCosts:costs}),byFunction);
  assert.deepEqual(consume({levelCosts:[...Array(1499).fill(1e12),...costs]}),byFunction);
  assert.equal(byFunction.reduce((sum,n)=>sum+n,0),costs.reduce((sum,n)=>sum+n,0));
  assert.throws(()=>consume({levelCosts:costs.slice(1)}));
});

test('team climb, one-level ranking and the team planner can still start at rank 1',()=>{
  const E=load(),allowed=['target'];
  const teamClimb=E.createExperienceClimb(board,bare,allowed);
  assert.equal(teamClimb.from,1);
  assert.equal(teamClimb.to,4500);
  assert.equal(teamClimb.stagesFor('target').next().value.from,1);
  const oneLevel=E.rankExperienceLevelers(board,bare,allowed,{level:1});
  assert.equal(oneLevel.level,1);
  assert.ok(get(oneLevel,'target').score>0);
  const ranges=E.experienceRanges(board,bare);
  assert.equal(ranges[0].from,1);
  assert.equal(ranges.at(-1).to,4500);
  assert.equal(E.suggestExperienceRange(board,bare,allowed,1).from,1);
});

test('account-wide climbs default to 10,000 bought support levels and respect capacity on small rosters',()=>{
  const E=load({target:{milestones:[{level:200,type:'Boss Exp',value:50,global:true}]}});
  const settings={...bare,experienceSupportLevel:17};
  const first=(allowed,extraSettings={},extraOptions={})=>E.createExperienceClimb([],{...settings,...extraSettings},
    allowed,{scope:'account',levelMode:'permanent',...extraOptions})
    .stagesFor('archer').next().value;
  const full=first(['target']),limited=first([]);
  const savedCards={archer:1,ballista:2,veteran:1,target:0};
  const owned=E.createExperienceClimb([],{...settings,heroCopies:savedCards},['target'],{scope:'account'});
  assert.deepEqual(Array.from(owned.candidateIds),['archer','ballista','veteran']);
  const stage=owned.stagesFor('archer').next().value;
  assert.deepEqual(Array.from(stage.team,slot=>slot.id).sort(),['archer','ballista','ballista','veteran']);
  assert.throws(()=>first(['target'],{heroCopies:{veteran:0}}),/does not own veteran/);
  assert.equal(full.team.length,10);
  assert.ok(full.team.every(m=>m.level===10000));
  assert.equal(limited.team.length,9);
  for(const id of ['archer','ballista','veteran']) assert.equal(limited.team.filter(m=>m.id===id).length,3);
  const before=first(['target'],{},{addedHeroLevel:199});
  const unlocked=first(['target'],{},{addedHeroLevel:200});
  const upgraded=first(['target'],{heroAscensions:{target:{milestoneLevel:5}}},{addedHeroLevel:200});
  assert.ok(unlocked.score>before.score);
  assert.ok(upgraded.score>unlocked.score);
});

test('standard climbs use a shared ascension-1 curve and rank-4500 supports while retaining purchased bonuses',()=>{
  const E=load({target:{milestones:[{level:15000,type:'Super Exp Amount',value:20,global:true}]}});
  const settings={...bare,milestoneRunLevel:15000,experienceSkills:true,experienceWave:85000,
    heroCopies:{archer:1,ballista:1,veteran:1,target:1},heroAscensions:{target:{milestoneLevel:5}},
    experienceMasteryCompletions:{archer:2,ballista:0,veteran:0}};
  const baseline=E.rankExperienceClimb([],{...settings,
    heroRanks:{archer:4500,ballista:4500,veteran:4500,target:4500},
    heroAscensionCounts:{archer:1,ballista:1,veteran:1,target:1}},['target'],{scope:'account'});
  assert.equal(at(get(baseline,'target'),1500).milestones[0].value,30);
  assert.equal(at(get(baseline,'archer'),3500).mastery.fraction,0.2);
  for (const [heroRanks,heroAscensionCounts] of [
    [{archer:1,ballista:5,veteran:50,target:120},{archer:6,ballista:1,veteran:0,target:3}],
    [{archer:5000,ballista:2200,veteran:4600,target:15},{archer:0,ballista:5,veteran:3,target:0}]
  ]) {
    const climb=E.createExperienceClimb([],{...settings,heroRanks,heroAscensionCounts},['target'],
      {scope:'account',costMode:'standard'});
    const report=climb.report(climb.candidateIds.map(id=>finishCandidate(climb,id)));
    assert.equal(report.costMode,'standard');
    assert.deepEqual(report.rows.map(row=>row.id),baseline.rows.map(row=>row.id));
    for (const row of report.rows) {
      const expected=get(baseline,row.id);
      assert.equal(row.ascensionCount,heroAscensionCounts[row.id]);
      assert.equal(row.costAscensionCount,1);
      assert.equal(row.rank,expected.rank);
      near(row.effort,expected.effort);
      near(row.relativeEffort,expected.relativeEffort);
      assert.deepEqual(row.stages,expected.stages);
      for (const stage of row.stages) {
        assert.ok(stage.team.every(slot=>slot.level===15000));
        near(stage.xpCost,E.experienceRankThreshold(stage.to+1,1)-E.experienceRankThreshold(stage.from,1));
      }
    }
  }
});

test('the selected run milestone gives Paladin its 15k Divine XP bonus from the first rank of an account climb',()=>{
  const E=loadGame();
  // Compare each hero with the same three supports. Guaranteed Divine rolls
  // and zero overflow isolate the amount bonus from changes in chance.
  function candidate(id,milestoneRunLevel) {
    const settings={...bare,maxTier:0,overflowRate:0,milestoneRunLevel,
      heroCopies:{archer:1,ballista:1,veteran:1,[id]:1},
      experienceReference:{superChance:100,ultraChance:100,divineChance:100,rankBonus:0,
        rankFlat:0,rankMultiplier:1,modeledSuperChance:0,modeledUltraChance:0}};
    return accountCandidate(E,id,settings);
  }
  for (const level of [10000,14999,15000]) {
    const paladin=candidate('paladin',level),witch=candidate('witch',level);
    const amount=level>=15000?1.5:1;
    assert.equal(paladin.stages[0].from,1500);
    for (const stage of paladin.stages) {
      assert.ok(stage.team.every(slot=>slot.level===level));
      const divine=stage.milestones.find(effect=>effect.type==='Divine Exp Amount');
      assert.equal(divine?.value,level>=15000?50:undefined);
      near(stage.score,at(witch,stage.from).score*amount);
    }
    near(paladin.effort,witch.effort/amount);
  }
});

test('two 15k Archers share one mark whose wave 85k mastery recovers with permanent rank',()=>{
  const E=loadGame();
  const settings={...bare,experienceSkills:true,experienceSkillPowerMode:'lineup',experienceWave:85000,
    experienceArcherMasteryPerWave:0.65,milestoneRunLevel:15000,heroAscensionCounts:{archer:1},
    heroCopies:{archer:2,ballista:1,veteran:1}};
  const row=accountCandidate(E,'archer',settings);
  for (const [rank,factor] of [[1500,1],[1999,1],[2000,56.25],[3499,498.25],[3500,553.5]]) {
    const stage=at(row,rank);
    assert.equal(stage.team.filter(slot=>slot.id==='archer' && slot.level===15000).length,2);
    near(stage.mastery.waveFactor,factor);
    const replay={...settings,experienceLeveler:stage.levelerIndex,experienceLevelerRank:rank,experienceAttacker:'best',
      experienceStyle:stage.styleId,experienceWave:0};
    const baseMark=E.evaluate(stage.team,replay).metrics.experience;
    near(stage.score,baseMark*factor);
  }
  near(row.effort,row.stages.reduce((sum,stage)=>sum+stage.xpCost/stage.score,0));
});

test('following rank for milestones still gates account mastery without an XP save profile',()=>{
  const E=load(),settings={...bare,experienceSkills:true,experienceWave:85000,
    heroCopies:{archer:1,ballista:1,veteran:1},experienceMasteryCompletions:{archer:1}};
  const options={scope:'account',levelMode:'suggest',addedHeroLevel:15000};
  const archer=get(E.rankExperienceClimb([],settings,[],options),'archer');
  assert.equal(at(archer,1999).mastery.fraction,0);
  assert.equal(at(archer,2000).mastery.fraction,0.1);
  assert.equal(at(archer,3500).mastery.fraction,0.1);
  near(at(archer,2000).score/at(archer,1999).score,56.25);
});

test('permanent rank gates both sides of Veteran links while bought levels, locks and fixed attacker stay put',()=>{
  const E=load({warlord:{},rogue:{},veteran:{synergies:[{tier:4,requires:['warlord'],type:'Super Exp Amount',value:100,global:true}]}});
  const settings={...bare,experienceAttacker:3,experienceSkills:true,experienceVeteranShareChance:100,
    experienceArcherCoverage:0,experienceBallistaBonus:0,experienceBallistaStacks:0,
    experienceVeteranStacks:0,experienceVeteranSuperChance:0,heroRanks:{archer:32,ballista:300,veteran:100}};
  const snapshot=JSON.stringify(board);
  const result=E.rankExperienceClimb(board,settings,['warlord','rogue']);
  const warlord=get(result,'warlord');
  assert.equal(at(warlord,99).score,at(get(result,'rogue'),99).score);
  assert.equal(at(warlord,100).score,2*at(get(result,'rogue'),100).score);
  const link=at(warlord,100).synergies.find(s=>s.ownerId==='veteran');
  assert.ok(link.candidateEnabled);
  assert.equal(at(warlord,99).synergies.length,0);
  for(const row of result.rows) for(const stage of row.stages) {
    assert.equal(stage.attackerIndex,3);
    assert.equal(stage.team[0].level,3300);
    assert.deepEqual(Array.from(stage.team.slice(1),s=>s.id),['archer','ballista','veteran']);
    const replay={...settings,experienceLeveler:stage.levelerIndex,experienceLevelerRank:stage.from};
    near(E.makeScorer(replay,'experience',stage.team)(stage.team),stage.score);
    near(E.evaluate(stage.team,replay).metrics.experience,stage.score);
  }
  const low=E.rankExperienceClimb(board,{...settings,heroRanks:{veteran:99}},['warlord']);
  assert.equal(at(get(low,'warlord'),450).synergies.length,0);
  const locked=E.rankExperienceClimb(board.map(s=>({...s,locked:true})),settings,['warlord']);
  assert.equal(get(locked,'warlord').rank,null);
  assert.match(get(locked,'warlord').reason,/No slot/);
  assert.ok(get(locked,'veteran').rank);
  assert.equal(JSON.stringify(board),snapshot);
  const noShare=E.rankExperienceClimb(board,{...settings,experienceSkills:false},['warlord']);
  assert.equal(get(noShare,'warlord').blockedLevel,1);
  assert.match(get(noShare,'warlord').reason,/no usable boss XP/);
});

test('Druid in Match Suggest team follows editor levels while both modes charge the same permanent rank costs',()=>{
  const E=loadGame();
  const team=['druid','archer','ballista','veteran'].map((id,i)=>slot(id,i===0?1:5000,true));
  const settings={...bare,experienceSupportLevel:6000,experienceBaseRankXp:100,
    requiredHeroes:['archer','ballista','veteran'],heroAscensionCounts:{druid:2},
    heroRanks:{druid:1750,archer:5000,ballista:5000,veteran:5000}};
  const allowed=['druid'];
  const suggest=get(E.rankExperienceClimb(team,settings,allowed,{levelMode:'suggest'}),'druid');
  const permanent=get(E.rankExperienceClimb(team,settings,allowed,{levelMode:'permanent'}),'druid');
  for(const rank of [1,100,1000,2500,4000]) {
    for(const [row,editor] of [[suggest,true],[permanent,false]]) {
      const stage=at(row,rank),seed=team.map((m,i)=>i===0?{...m,level:editor?stage.from:6000}:m);
      const replay=editor?settings:{...settings,experienceLevelerRank:stage.from};
      const direct=E.optimizeTeam(seed,replay,'experience',allowed);
      near(stage.score,direct.score);
      assert.deepEqual(stage.supportStyles,direct.experiencePlan.supportStyles);
      assert.equal(stage.team[0].level,seed[0].level);
      assert.deepEqual(Array.from(stage.team,m=>[m.id,m.tile]),Array.from(direct.team,m=>[m.id,m.tile]));
    }
  }
  // Druid's global Rank EXP unlocks at bought level 1,000 and Ultra EXP Amount at 5,000.
  assert.ok(at(permanent,1).score>at(suggest,1).score);
  assert.ok(at(suggest,1000).score>at(suggest,999).score);
  for(const row of [suggest,permanent]) {
    near(row.stages.reduce((n,stage)=>n+stage.xpCost,0),E.experienceRankThreshold(4500,2));
    near(row.effort,row.stages.reduce((n,stage)=>n+stage.xpCost/stage.score,0));
  }
});

test('an undeployed editor candidate can fill a free slot while a permanent climb preserves purchased slots',()=>{
  const E=load({newcomer:{}});
  const team=board.map(m=>({...m,locked:true}));
  const settings={...bare,experienceAttacker:3,experienceSkills:true,experienceVeteranShareChance:100};
  const editor=get(E.rankExperienceClimb(team,settings,['newcomer'],{levelMode:'suggest'}),'newcomer');
  const first=at(editor,1);
  assert.equal(first.levelerIndex,4);
  assert.equal(first.team[4].id,'newcomer');
  assert.equal(first.team[4].level,1);
  assert.equal(first.team[0].level,settings.experienceSupportLevel);
  assert.equal(first.attackerIndex,3);
  assert.deepEqual(Array.from(first.team.slice(0,4),m=>[m.id,m.locked]),team.map(m=>[m.id,true]));
  assert.ok(first.shared);
  const permanent=get(E.rankExperienceClimb(team,settings,['newcomer'],{levelMode:'permanent'}),'newcomer');
  assert.equal(permanent.rank,null);
  assert.match(permanent.reason,/No slot/);
});

test('XP skill providers keep the active skill and recover mastery by permanent rank, once per hero identity',()=>{
  const E=load(),team=[slot('target'),slot('archer'),slot('ballista'),slot('veteran'),slot('veteran')];
  const settings={...bare,experienceSkills:true,experienceArcherBonus:200,experienceWave:100,
    experienceArcherMasteryPerWave:1,experienceBallistaBonus:50,experienceBallistaMasteryPerStack:10,
    experienceBallistaStacks:10,experienceVeteranShareChance:100,experienceVeteranSuperChance:0,
    experienceVeteranSuperAmountPerStack:10,experienceVeteranStacks:10,
    experienceMasteryCompletions:{archer:10,veteran:2,ballista:10}};
  for(const [id,index] of [['archer',1],['ballista',2],['veteran',3]]) {
    const scores=[];
    for(const rank of [1999,2000,2100,3500]) {
      const s={...settings,experienceLeveler:index,experienceLevelerRank:rank};
      const {experienceSkills:skills,metrics}=E.evaluate(team,s);
      scores.push(metrics.experience);
      assert.equal(skills.veteran.chance,1);
      near(E.makeScorer(s,'experience',team)(team),metrics.experience);
    }
    near(scores[1]/scores[0],1.1);
    near(scores[2]/scores[0],1.2);
    near(scores[3]/scores[0],id==='veteran'?1.2:2);
  }
  const climb=E.rankExperienceClimb(board,settings,['target']);
  assert.equal(at(get(climb,'archer'),2250).from,2250);
  assert.equal(at(get(climb,'veteran'),2250).from,2100);
  const low=E.evaluate(team,{...settings,experienceLeveler:0,experienceLevelerRank:100,heroRanks:{veteran:100}});
  assert.equal(low.experienceSkills.veteran.superAmount,0);
  assert.equal(low.experienceSkills.veteran.chance,1);
});

test('support combat styles follow saved ranks and duplicate slots keep independent bought levels',()=>{
  const E=load({target:{milestones:[{level:3300,type:'Super Exp Amount',value:10,global:true}]}});
  const team=[slot('target',1),slot('target',5000),{...slot('archer',5),combatStyle:'magnate'},
    {...slot('ballista'),combatStyle:'magnate'},slot('veteran')];
  const s={...bare,experienceLevelerRank:100,grandMaster:true,heroRanks:{archer:4000,ballista:250,veteran:4500}};
  const result=E.evaluate(team,s);
  assert.equal(result.experiencePlan.supportStyles.archer,'magnate');
  assert.equal(result.experiencePlan.supportStyles.ballista,'none');
  assert.equal(result.experiencePlan.supportStyles.veteran,'grandMaster');
  assert.equal(result.style.count,1);
  assert.equal(result.effects.filter(e=>e.kind==='milestone' && e.ownerId==='target').length,1);
  near(E.makeScorer(s,'experience',team)(team),result.metrics.experience);
});

test('Dicemaster VII adds one owner effect while reduced Ranger and Ballista links stay active',()=>{
  const E=loadGame();
  const team=['dicemaster','archer','ballista','ranger','veteran','templar'].map(id=>slot(id,5000,true));
  const settings={...bare,requirementReduction:1};
  const dice=extra=>get(E.rankExperienceClimb(team,{...settings,...extra},[]),'dicemaster');
  function links(row,rank) {
    return at(row,rank).synergies.filter(s=>s.tier===7&&['dicemaster','ranger','ballista'].includes(s.ownerId));
  }
  const row=dice({});
  assert.deepEqual(Array.from(links(row,499),s=>[s.ownerId,s.candidateEnabled]),[['ballista',false],['ranger',false]]);
  assert.deepEqual(Array.from(links(row,500),s=>[s.ownerId,s.candidateOwned,s.candidateEnabled]),
    [['dicemaster',true,false],['ballista',false,false],['ranger',false,false]]);
  const templar=(result,rank)=>at(result,rank).synergies.filter(s=>s.ownerId==='templar'&&s.tier===5);
  assert.equal(templar(row,149).length,0);
  assert.equal(templar(row,150)[0].candidateEnabled,true);
  const unreduced=dice({heroAscensions:{templar:{synergyReductionLevel:0}}});
  assert.equal(templar(unreduced,150).length,0);
  assert.equal(links(unreduced,500).length,3);
  const stage=at(unreduced,500),replay={...settings,heroAscensions:{templar:{synergyReductionLevel:0}},experienceLeveler:0,experienceLevelerRank:500};
  near(E.makeScorer(replay,'experience',stage.team)(stage.team),stage.score);
});

test('assuming every synergy reduction overrides saved zeroes while preserving ranks and two-hero links',()=>{
  const E=load({archer:{synergies:[
    {tier:1,requires:['absent'],type:'Boss Exp',value:100,global:true},
    {tier:5,requires:['dice','absent'],type:'Boss Exp',value:100,global:true},
    {tier:7,requires:['dice','veteran','absent'],type:'Boss Exp',value:100,global:true}
  ]},dice:{},absent:{}});
  const heroAscensions={archer:{synergyReductionLevel:0}};
  const settings={...bare,requirementReduction:0,heroAscensions};
  const rankDice=s=>get(E.rankExperienceClimb(board,s,['dice']),'dice');
  const saved=rankDice(settings),assumed={...settings,assumeAllSynergyReductions:true};
  const projected=rankDice(assumed);
  for(const [rank,tiers] of [[149,[]],[150,[5]],[499,[5]],[500,[5,7]]]) {
    const stage=at(projected,rank);
    assert.deepEqual(Array.from(stage.synergies,e=>e.tier),tiers);
    assert.ok(stage.synergies.every(e=>e.candidateEnabled));
    assert.equal(at(saved,rank).synergies.length,0);
    const replay={...assumed,experienceLeveler:stage.levelerIndex,experienceLevelerRank:rank};
    near(E.evaluate(stage.team,replay).metrics.experience,stage.score);
    near(E.makeScorer(replay,'experience',stage.team)(stage.team),stage.score);
  }
  assert.ok(projected.effort<saved.effort);
  assert.deepEqual(heroAscensions,{archer:{synergyReductionLevel:0}});
});

test('XP uses the owner tile after style boosts and rounds each emitted effect before combining copies',()=>{
  const E=load({m:{milestones:[{level:1,type:'Super Exp Chance',value:4,global:true},
      {level:1,type:'Ultra Exp Chance',value:0.5,global:true},
      {level:1,type:'Rank Exp',value:-0.1,global:true}]},
    y:{synergies:[{tier:1,requires:['target'],type:'Super Exp Amount',value:10,global:true}]}});
  const team=[slot('target'),{...slot('m'),tile:'milestone'},slot('m'),{...slot('y'),tile:'synergy'},slot('y')];
  const settings={...bare,grandMaster:true,snowFort:true,experienceMilestoneTilePercent:50,experienceSynergyTilePercent:50};
  const done=E.evaluate(team,settings);
  const values=(kind,type)=>Array.from(done.effects.filter(e=>e.kind===kind&&e.type===type),e=>e.value);
  // Four GM give 1.4641. On a 50% tile: 4*1.4641*1.5 rounds to 9 and 10*1.4641*1.5 rounds to 22.
  assert.deepEqual(values('milestone','Super Exp Chance'),[9,6]);
  assert.deepEqual(values('milestone','Ultra Exp Chance'),[1,1]);
  assert.deepEqual(values('milestone','Rank Exp'),[-1,-1]);
  assert.deepEqual(values('synergy','Super Exp Amount'),[22,15]);
  near(done.global.total['Super Exp Amount'],1.22*1.15);
  near(E.makeScorer(settings,'experience',team)(team),done.metrics.experience);
  const noTiles={...settings,experienceMilestoneTilePercent:0,experienceSynergyTilePercent:0};
  const flat=E.evaluate(team,noTiles),unplaced=E.evaluate(team.map(s=>({...s,tile:'normal'})),settings);
  near(flat.metrics.experience,unplaced.metrics.experience);
  near(E.makeScorer(noTiles,'experience',team)(team),flat.metrics.experience);
  const legacyAlias=load({other:{milestones:[{level:1,type:'Ultra Exp',value:5,global:true}]}});
  const aliasTeam=[{...slot('other'),tile:'milestone'},slot('target')];
  for(const ultraExpMode of ['chance','amount']) {
    const aliasSettings={...settings,experienceLeveler:null,ultraExpMode};
    const result=legacyAlias.evaluate(aliasTeam,aliasSettings);
    near(legacyAlias.makeScorer(aliasSettings,'experience',aliasTeam)(aliasTeam),result.metrics.experience);
  }
});
