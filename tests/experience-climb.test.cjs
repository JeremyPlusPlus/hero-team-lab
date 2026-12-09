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
const slot=(id,level=5000,locked=false)=>({id,level,locked,tile:'normal'});
const board=[slot('target',1),slot('archer',5000,true),slot('ballista',5000,true),slot('veteran',5000,true)];
const bare={experienceLeveler:0,experienceSupportLevel:3300,experienceAttacker:'self',experienceStyle:'none',
  snowFort:false,experienceSkills:false,goldSkills:false,damageSkills:false,damageSupportSkills:false,
  grandMaster:false,accountSynergyBoosts:false,milestoneScale:1,synergyScale:1};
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
  const window={};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'..','data.js'),'utf8'),{window});
  vm.runInNewContext(engine,{window});
  const E=window.HeroEngine;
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
