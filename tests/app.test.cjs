'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const storageKey = 'hero-team-lab-v1';
const focuses = ['energy', 'gold', 'experience', 'damage', 'powerMageEnergy', 'damageBuffSwap'];
const tagCases = [
  {focus:'archerExperienceTag', name:'Archer Experience Tag', hero:'archer'},
  {focus:'hunterGoldTag', name:'Hunter Gold Tag', hero:'hunter'}
];
const allFocuses = [...focuses, ...tagCases.map(tag => tag.focus)];
const immortalModes = ['skill','melee','mage','ranged'];
const experienceRequired = ['archer','ballista','veteran'];
const requiredByFocus = {experience:experienceRequired,gold:['hunter','rogue','sovereign'],powerMageEnergy:['captain']};
const clone = value => JSON.parse(JSON.stringify(value));
const slot = (id, level = 15000, locked = false, tile = 'normal') => ({id, level, locked, tile});

// Exercise the production event handlers and serialization without a browser dependency.
// This deliberately models only the DOM surface the calculator uses; layout is not tested.
class Element {
  constructor(tag = 'div', dataset = {}) {
    this.tagName = tag.toUpperCase(); this.dataset = dataset; this.listeners = new Map();
    this.value = ''; this.checked = false; this.disabled = false; this.hidden = false;
    this.innerHTML = ''; this.textContent = ''; this.children = []; this.attributes = {}; this.style = {};
    this.classList = {toggle() {}, add() {}, remove() {}};
  }
  addEventListener(type, fn) { this.listeners.set(type, [...(this.listeners.get(type) || []), fn]); }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  getAttribute(name) { return this.attributes[name]; }
  hasAttribute(name) { return Object.hasOwn(this.attributes, name); }
  removeAttribute(name) { delete this.attributes[name]; }
  closest(selector) {
    if (selector === 'button') return this.tagName === 'BUTTON' ? this : null;
    if (selector === '.hero-picker-field' && this.dataset.heroSearch) return this;
    const match = selector.match(/^\[data-([\w-]+)\]$/);
    const key = match?.[1].replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
    return key && Object.hasOwn(this.dataset, key) ? this : null;
  }
  focus() {}
  querySelectorAll() { return []; }
  select() {}
  getBoundingClientRect() { return {left:0,top:0,bottom:36,width:140}; }
  scrollIntoView() {}
  click() { return this.dispatch('click'); }
  async dispatch(type, target = this, event = {}) {
    for (const listener of this.listeners.get(type) || []) await listener({target, preventDefault() {}, ...event});
  }
}

function load(candidate, rankLevelers, rankClimb, {WorkerClass, stepThroughClimb = false} = {}) {
  const template = fs.readFileSync(path.join(root, 'index.template.html'), 'utf8');
  const elements = new Map([...template.matchAll(/\bid="([^"]+)"/g)].map(match => [match[1], new Element()]));
  elements.get('all-level').value = '10000';
  const detailButtons = ['a', 'b'].map(detailTeam => new Element('button', {detailTeam}));
  const tabButtons = ['bonuses', 'synergies', 'milestones', 'styles', 'map'].map(tab => new Element('button', {tab}));
  const reportPanels = [...template.matchAll(/<section\b[^>]*\bdata-report-tab="([^"]+)"[^>]*>/g)].map(([tag, label]) => {
    const id = tag.match(/\bid="([^"]+)"/)[1];
    const panel = elements.get(id);
    panel.id = id;
    panel.dataset.reportTab = label;
    panel.hidden = /\shidden\b/.test(tag);
    return panel;
  });
  const reportTabs = elements.get('focus-report-tabs');
  reportTabs.appendChild = button => {
    reportTabs.children.push(button);
    elements.set(button.id, button);
    return button;
  };
  const teams = elements.get('teams');
  let teamMarkup = '';
  Object.defineProperty(teams, 'innerHTML', {
    get() { return teamMarkup; },
    set(markup) {
      teamMarkup = markup;
      elements.delete('optimize-a');
      elements.delete('optimize');
      for (const [tag, key] of markup.matchAll(/<button\b[^>]*\bdata-suggest-team="([ab])"[^>]*>/g)) {
        const button = new Element('button', {suggestTeam:key});
        button.id = tag.match(/\bid="([^"]+)"/)[1];
        button.hidden = /\shidden\b/.test(tag);
        button.disabled = /\sdisabled\b/.test(tag);
        button.addEventListener('click', () => {
          assert.ok(!button.hidden && !button.disabled, `Suggest team ${key.toUpperCase()} must be available to click`);
          return teams.dispatch('click', button);
        });
        elements.set(button.id, button);
      }
    }
  });
  const stored = new Map(candidate === undefined ? [] : [[storageKey, JSON.stringify(candidate)]]);
  const timers = [], downloads = [], evaluationCalls = [], optimizationCalls = [], immortalOptimizationCalls = [];
  const xpRankingCalls = [], xpClimbCalls = [];
  let exportBlob, nextSuggestion;
  const document = {
    documentElement: {clientWidth:1200,clientHeight:900},
    querySelector(selector) {
      if (WorkerClass && selector==='script[data-source="engine.js"]') return {textContent:'/* controlled test worker */'};
      return null;
    },
    getElementById(id) {
      if (id === 'optimize' || id === 'optimize-a') return elements.get(id) || null;
      assert.ok(elements.has(id), `Unknown template element #${id}`);
      return elements.get(id);
    },
    querySelectorAll(selector) {
      if (selector === '[data-detail-team]') return detailButtons;
      if (selector === '[data-tab]') return tabButtons;
      if (selector === '#focus-analysis > [data-report-tab]') return reportPanels;
      return [];
    },
    createElement(tag) {
      const element = new Element(tag);
      if (tag === 'a') element.click = () => downloads.push({name: element.download, blob: exportBlob});
      return element;
    }
  };
  const list = elements.get('hero-picker-list');
  list.querySelector = selector => selector.startsWith('#') && list.innerHTML.includes('id="' + selector.slice(1) + '"') ? new Element() : null;
  const window = {setTimeout(fn) { timers.push(fn); }, addEventListener() {}};
  const context = vm.createContext({window, document, Blob, Worker:WorkerClass,
    URL: {createObjectURL(blob) { exportBlob = blob; return 'blob:test'; }, revokeObjectURL() {}},
    localStorage: {getItem(key) { return stored.get(key) ?? null; }, setItem(key, value) { stored.set(key, value); }}
  });
  for (const file of ['data.js','engine.js','immortal-data.js','immortal.js','immortal-search.js']) {
    vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), context);
  }
  const engine = window.HeroEngine;
  engine.rankExperienceLevelers = (team, settings, allowed, options) => {
    xpRankingCalls.push({team:clone(team), settings:clone(settings), allowed:clone(allowed), level:options.level});
    return rankLevelers ? rankLevelers(team, settings, allowed, options)
      : {level:options.level, baseTeam:clone(team), baseScore:0, baseLevelerIndex:settings.experienceLeveler, rows:[]};
  };
  engine.createExperienceClimb = (team, settings, allowed, options = {}) => {
    xpClimbCalls.push({team:clone(team), settings:clone(settings), allowed:clone(allowed),options:clone(options)});
    const report=rankClimb ? rankClimb(team, settings, allowed, options)
      : {from:1500, to:4500, baseTeam:clone(team), baseLevelerIndex:settings.experienceLeveler, rows:[]};
    const staged = WorkerClass || stepThroughClimb;
    return {
      from:report.from,
      candidateIds: staged ? report.rows.map(row=>row.id) : [],
      report: rows => staged ? {...report, rows} : report,
      *stagesFor(id) {
        const row=report.rows.find(row=>row.id===id);
        yield* row.stages;
        return row;
      }
    };
  };
  const realOptimizeTeam = engine.optimizeTeam;
  const realOptimizeImmortalTeam = engine.optimizeImmortalTeam;
  engine.optimizeImmortalTeam = (team,settings,config,allowed) => {
    immortalOptimizationCalls.push({team:clone(team),settings:clone(settings),config:clone(config),allowed:clone(allowed || [])});
    return realOptimizeImmortalTeam(team,settings,config,allowed);
  };
  const evaluate = engine.evaluate;
  engine.evaluate = (team, settings, ...rest) => {
    const result = evaluate(team, settings, ...rest);
    evaluationCalls.push({team: clone(team), settings: clone(settings || {}), result});
    return result;
  };
  // Search behavior is covered by engine.test.cjs; here verify UI passes the right team context.
  for (const method of ['optimizeTeam', 'optimizePlacements']) engine[method] = (team, settings, focus, allowed) => {
    optimizationCalls.push({method, team: clone(team), settings: clone(settings), focus, allowed: clone(allowed || [])});
    const suggested = nextSuggestion || team; nextSuggestion = null;
    return {team: clone(suggested), score: evaluate(suggested, settings).metrics[focus], evaluated: 1};
  };
  vm.runInContext(fs.readFileSync(path.join(root, 'app.js'), 'utf8'), context);
  return {
    elements, engine, realOptimizeTeam, evaluationCalls, optimizationCalls, immortalOptimizationCalls, downloads, xpRankingCalls, xpClimbCalls,
    state() { return JSON.parse(stored.get(storageKey)); },
    suggest(team) { nextSuggestion = clone(team); },
    async step() { assert.ok(timers.length, 'expected a scheduled callback'); await timers.shift()(); },
    async flush() { while (timers.length) await timers.shift()(); },
    async click(id, dataset) { await document.getElementById(id).dispatch('click', dataset ? new Element('button', dataset) : undefined); },
    async change(id, dataset, value) { const target = dataset ? new Element('select', dataset) : document.getElementById(id); target.value = String(value); await document.getElementById(id).dispatch('change', target); },
    async searchHero(address, text) {
      const input = new Element('input',{heroSearch:address});
      input.id = 'hero-picker-' + address.replace(':','-');
      const tagged = elements.get('teams').innerHTML.match(new RegExp('<input[^>]*id="' + input.id + '"[^>]+>'));
      assert.ok(tagged, 'visible hero search field ' + address);
      input.defaultValue = tagged[0].match(/ value="([^"]+)"/)[1];
      elements.set(input.id,input);
      input.value=text;
      await elements.get('teams').dispatch('input',input);
      return input;
    },
    async pickHero(address, id) {
      await this.searchHero(address,id);
      await this.click('hero-picker-popup',{heroId:id});
    },
    async check(id, checked, dataset) { const target = dataset ? new Element('input',dataset) : document.getElementById(id); target.checked = checked; await document.getElementById(id).dispatch('change',target); },
    async focus(focus) { await this.click('focus-controls', {focus}); },
    async import(candidate) {
      const text = JSON.stringify(candidate);
      const target = new Element('input'); target.files = [{size: Buffer.byteLength(text), async text() { return text; }}];
      await document.getElementById('import-file').dispatch('change', target);
    },
    async openGameSave(parsed) {
      const read = async () => parsed;
      window.IdleHeroSave = {readExport:read, readGoldExport:read};
      const target = new Element('input');
      target.files = [{name:'game.reg', size:1, async arrayBuffer() { return new ArrayBuffer(1); }}];
      await document.getElementById('import-file').dispatch('change', target);
    },
    async openGameSaveFile(bytes, name = 'test.reg') {
      Object.assign(context,{TextDecoder,DecompressionStream,atob});
      for (const file of ['plist-save.js','game-save.js']) {
        vm.runInContext(fs.readFileSync(path.join(root,file),'utf8'),context);
      }
      const target = new Element('input');
      target.files = [{name,size:bytes.length,async arrayBuffer(){return Uint8Array.from(bytes).buffer;}}];
      await document.getElementById('import-file').dispatch('change',target);
    },
    async export() { await this.click('export'); return JSON.parse(await downloads.at(-1).blob.text()); }
  };
}

// Preserve the scoring assumptions of the fixed XP replays and isolated roll tests.
const fixedXpSettings = {experienceTrainee:false,experienceScaleMastery:false,experienceUseRunLevel:false};
function fixture() {
  const saved = load().state();
  saved.settings = {...saved.settings, goldMimicFarming:false, milestoneScale: 1, synergyScale: 1, accountSynergyBoosts: false,
    grandMaster: false, mapId: 'none', maxTier: 1, tournamentMilestoneBonus:0, prestigeSynergyBonus:0, experienceReference: null, chanceReferences: {gold:null,damage:null,damageBuffSwap:null},
    ...fixedXpSettings,
    experienceSkills:true,experienceSkillPowerMode:'captured',experienceArcherBonus:0,experienceArcherMasteryPerWave:0,experienceArcherCoverage:0,
    experienceBallistaBonus:0,experienceBallistaMasteryPerStack:0,experienceBallistaStacks:0,
    experienceVeteranSuperChance:106.2,experienceVeteranShareChance:258,experienceVeteranSuperAmountPerStack:16.3};
  for (const focus of focuses) saved.focusTeams[focus] = {
    teams: {a: [slot('militia', 25), slot('scout', 25), slot('apprentice', 25)],
      b: [slot('apprentice', 25), slot('militia', 25)]},
    names: {a: `${focus} A`, b: `${focus} B`}, attackers: {a: 2, b: 0},
    chooseAttacker: false, levelingTargets: focus === 'experience' ? {a: 2, b: 0} : {a: null, b: null}
  };
  saved.focusTeams.experience.experienceOptions = {
    a: {style: 'auto', attacker: 'best', supportLevel: 25, optimizeSupportStyles:true},
    b: {style: 'auto', attacker: 'best', supportLevel: 25, optimizeSupportStyles:true}
  };
  saved.focusTeams.damage.damageKillStacks = 1;
  saved.focusTeams.damage.damageRollPercent = 50;
  saved.focusTeams.damage.damageSupportSeconds = 20;
  for (const panel of [...Object.values(saved.focusTeams), ...Object.values(saved.immortal.teams)]) {
    panel.teamAReady = true;
    panel.showTeamB = true;
  }
  return saved;
}

function registryExport(save) {
  const packed = require('node:zlib').gzipSync(JSON.stringify(save)).toString('base64');
  const hex = Array.from(Buffer.from(packed + '\0'), byte => byte.toString(16).padStart(2, '0')).join(',');
  return Buffer.from('\ufeffWindows Registry Editor Version 5.00\r\n[HKEY_CURRENT_USER\\Software\\Swell Games LLC\\IdleHeroTD]\r\n"NewUserData"=hex:' + hex, 'utf16le');
}

function legacySettingsAfterMigration(settings) {
  return {...settings, milestoneScale: settings.milestoneScale / 1.5, defaultMilestoneLevel: 5};
}

function migratedFocusTeams(candidate) {
  const teams = clone(candidate.focusTeams);
  if (candidate.version < 11) {
    teams.damageBuffSwap = clone(teams.damage);
    delete teams.damageBuffSwap.damageKillStacks;
    delete teams.damageBuffSwap.damageRollPercent;
    delete teams.damageBuffSwap.damageSupportSeconds;
  }
  return teams;
}


function bestIndex(engine, team, settings, metric) {
  const heroes = engine.evaluate(team, settings).heroes;
  return heroes.length ? heroes.reduce((best, hero) => hero.metrics[metric] > best.metrics[metric] ? hero : best).index : null;
}
function assertSingleAttacker(call, index) {
  for (const metric of ['damage', 'gold', 'experience']) {
    assert.equal(call.settings[metric === 'experience' ? 'experienceHero' : metric + 'Hero'], index);
    assert.equal(call.result.metrics[metric], index === null ? 0 : call.result.heroes[index].metrics[metric]);
  }
}

const tests = [];
const test = (name, run) => tests.push({name, run});

function assertFocusReports(app, reportIds, selectedId = reportIds[0]) {
  const tabs = app.elements.get('focus-report-tabs');
  assert.equal(app.elements.get('focus-analysis').hidden, false);
  assert.equal(tabs.hidden, reportIds.length === 1);
  assert.deepEqual(tabs.children.filter(tab => !tab.hidden).map(tab => tab.getAttribute('aria-controls')), reportIds);
  for (const tab of tabs.children) {
    const panel = app.elements.get(tab.getAttribute('aria-controls'));
    const selected = panel.id === selectedId;
    assert.equal(panel.getAttribute('aria-labelledby'), tab.id);
    assert.equal(tab.hidden, panel.hidden);
    assert.equal(tab.getAttribute('aria-selected'), String(selected));
    assert.equal(tab.tabIndex, selected ? 0 : -1);
    assert.equal(!panel.hidden && !panel.hasAttribute('data-inactive'), selected);
  }
}

test('focus explanations offer only the applicable reports and show one pane at a time', async () => {
  const app = load();
  const damage = ['damage-skill-breakdown','damage-support-breakdown','damage-placement-comparison','chance-reference'];
  const immortal = ['immortal-hero-report','immortal-settings-report'];
  for (const [focus, reports] of [
    ['energy', ['wave-energy-report']],
    ['powerMageEnergy', ['power-mage-comparison','wave-energy-report']],
    ['experience', ['experience-placement-comparison','experience-roadmap']],
    ['damage', damage], ['damageBuffSwap', damage],
    ...tagCases.map(({focus}) => [focus, ['tag-power-report']]),
    ['immortal', immortal]
  ]) {
    await app.focus(focus);
    assertFocusReports(app, reports);
    assert.match(app.elements.get('focus-explanations-heading').textContent, /explanations/i);
  }
  await app.click('tab-immortal-settings-report');
  for (const mode of immortalModes) {
    await app.click('immortal-modes', {immortalMode:mode});
    assertFocusReports(app, immortal, 'immortal-settings-report');
  }
  await app.focus('experience');
  await app.click('tab-experience-roadmap');
  await app.change('xp-veteran-stacks', null, 7);
  assertFocusReports(app, ['experience-placement-comparison','experience-roadmap'], 'experience-roadmap');
  await app.focus('immortal');
  assertFocusReports(app, immortal, 'immortal-settings-report');
});

test('Gold explanations handle keyboard navigation, payout mode changes, and separate focus selections', async () => {
  const app = load();
  await app.focus('gold');
  const gold = ['gold-mimic-report','gold-skill-breakdown','gold-attacker-skill-breakdown','gold-placement-comparison','chance-reference'];
  assertFocusReports(app, gold);
  const tabs = app.elements.get('focus-report-tabs');
  let focused;
  for (const tab of tabs.children) tab.focus = () => { focused = tab; };
  async function press(from, key, to) {
    await tabs.dispatch('keydown', app.elements.get('tab-' + from), {key});
    assertFocusReports(app, gold, to);
    assert.equal(focused, app.elements.get('tab-' + to));
  }
  await press(gold[0], 'ArrowLeft', gold.at(-1));
  await press(gold.at(-1), 'ArrowRight', gold[0]);
  await press(gold[0], 'End', gold.at(-1));
  await press(gold.at(-1), 'Home', gold[0]);

  await app.check('gold-mimic-farming', false);
  const boss = ['gold-comparison', ...gold.slice(1)];
  assertFocusReports(app, boss);
  await app.click('tab-chance-reference');
  await app.focus('damage');
  await app.click('tab-damage-support-breakdown');
  await app.focus('gold');
  assertFocusReports(app, boss, 'chance-reference');
  await app.check('gold-mimic-farming', true);
  assertFocusReports(app, gold, 'chance-reference');
});

function assertComparisonView(app, open) {
  const elements = app.elements;
  const editors = elements.get('teams').innerHTML;
  assert.match(editors, /id="lineup-editor-a"/);
  assert.equal(editors.includes('id="lineup-editor-b"'), open);
  const headers = [...editors.matchAll(/<article\b[^>]*id="lineup-editor-([ab])"[^>]*>\s*<header\b[^>]*>([\s\S]*?)<\/header>/g)];
  const actions = Object.fromEntries(headers.map(([, key, header]) => [
    key, [...header.matchAll(/\bdata-suggest-team="([ab])"/g)].map(match => match[1])
  ]));
  assert.deepEqual(actions, open ? {a:['a'], b:['b']} : {a:['a', 'b']});
  assert.equal((editors.match(/\bdata-suggest-team=/g) || []).length, 2);
  assert.equal(elements.get('mobile-team-switch').hidden, !open);
  assert.equal(elements.get('copy-team').hidden, !open);
  assert.equal(elements.get('swap-teams').hidden, !open);
}

test('Tag teams start with A and open a separate challenger only when Suggest team B succeeds', async () => {
  const app = load();
  const focus = 'archerExperienceTag';
  await app.change('phone-focus', null, focus);
  const original = app.state().focusTeams[focus];
  assertComparisonView(app, false);
  assert.equal(app.elements.get('optimize-a').hidden, false);
  assert.equal(app.elements.get('optimize').hidden, true);
  assert.doesNotMatch(app.elements.get('tag-power-report').innerHTML, /Team B/);
  const nextA = clone(original.teams.a);
  nextA[1].id = 'viking';
  app.suggest(nextA);
  await app.click('optimize-a'); await app.flush();
  const a = app.state().focusTeams[focus], call = app.optimizationCalls.at(-1);
  assert.deepEqual(call.team, original.teams.a);
  assert.equal(call.focus, focus);
  assert.deepEqual(call.settings.requiredHeroes, ['archer']);
  assert.deepEqual(a.teams, {a:nextA, b:original.teams.b});
  assert.equal(a.teamAReady, true);
  assert.equal(app.elements.get('optimize').hidden, false);
  assertComparisonView(app, false);
  const reopened = load(await app.export());
  assertComparisonView(reopened, false);
  assert.equal(reopened.elements.get('optimize').hidden, false);

  const nextB = clone(nextA);
  nextB[2].id = 'wizard';
  reopened.suggest(nextB);
  await reopened.click('optimize');
  assert.equal(reopened.elements.get('optimize-a').disabled, true);
  assert.equal(reopened.elements.get('optimize').disabled, true);
  await reopened.flush();
  assert.deepEqual(reopened.optimizationCalls.at(-1).team, nextA);
  assert.deepEqual(reopened.state().focusTeams[focus].teams, {a:nextA, b:nextB});
  assertComparisonView(reopened, true);
  assert.equal(reopened.elements.get('optimize-a').disabled, false);
  assert.equal(reopened.elements.get('optimize').disabled, false);
  assert.match(reopened.elements.get('tag-power-report').innerHTML, /Team B/);
  assert.equal(reopened.elements.get('mobile-editor-b').checked, true);
  await reopened.click('optimize-a'); await reopened.flush();
  assert.deepEqual(reopened.optimizationCalls.at(-1).team, nextA);
  assert.deepEqual(reopened.state().focusTeams[focus].teams.b, nextB);
  await reopened.click('optimize'); await reopened.flush();
  assert.deepEqual(reopened.optimizationCalls.at(-1).team, nextB);

  await reopened.focus('hunterGoldTag');
  assertComparisonView(reopened, false);
  assert.equal(reopened.elements.get('optimize').hidden, true);
  await reopened.change('phone-focus', null, focus);
  assertComparisonView(reopened, true);
  const imported = load(); await imported.import(await reopened.export());
  assertComparisonView(imported, true);
  assert.deepEqual(imported.state().focusTeams[focus].teams, {a:nextA, b:nextB});
});

test('manual A edits unlock the B search and a failed first B suggestion preserves single-team mode', async () => {
  const app = load();
  const hiddenB = app.state().focusTeams.energy.teams.b;
  await app.change('teams', {level:'a:0'}, 8777);
  await app.click('teams', {lock:'a:0'});
  const edited = app.state();
  assert.equal(edited.focusTeams.energy.teamAReady, true);
  assertComparisonView(app, false);
  assert.equal(app.elements.get('optimize').hidden, false);
  const optimize = app.engine.optimizeTeam;
  app.engine.optimizeTeam = () => { throw new Error('No legal lineup'); };
  await app.click('optimize'); await app.flush();
  assert.match(app.elements.get('alert').textContent, /No legal lineup/);
  assertComparisonView(app, false);
  assert.equal(app.elements.get('optimize').disabled, false);
  assert.deepEqual(app.state(), edited);
  app.engine.optimizeTeam = optimize;
  const reopened = load(app.state());
  await reopened.click('optimize'); await reopened.flush();
  assert.deepEqual(reopened.optimizationCalls.at(-1).team, edited.focusTeams.energy.teams.a);
  assert.deepEqual(reopened.state().focusTeams.energy.teams.a, edited.focusTeams.energy.teams.a);
  assert.notDeepEqual(reopened.state().focusTeams.energy.teams.b, hiddenB);
  assertComparisonView(reopened, true);
});

test('legacy lineups reopen a customized B and an A-only build offers a challenger', async () => {
  const legacy = load().state();
  for (const panel of [...Object.values(legacy.focusTeams), ...Object.values(legacy.immortal.teams)]) {
    delete panel.showTeamB;
    delete panel.teamAReady;
  }
  legacy.focusTeams.energy.teams.a[0].level = 8765;
  legacy.focusTeams.gold.names.b = 'My saved gold challenger';
  legacy.immortal.teams.ranged.teams.b[0].locked = true;
  const app = load(legacy);
  assertComparisonView(app, false);
  assert.equal(app.elements.get('optimize').hidden, false);
  await app.focus('gold');
  assertComparisonView(app, true);
  assert.equal(app.state().focusTeams.gold.names.b, 'My saved gold challenger');
  await app.focus('damage');
  assertComparisonView(app, false);
  assert.equal(app.elements.get('optimize').hidden, true);
  await app.focus('immortal');
  await app.click('immortal-modes', {immortalMode:'ranged'});
  assertComparisonView(app, true);
  assert.deepEqual(app.state().immortal.teams.ranged.teams, legacy.immortal.teams.ranged.teams);
});

test('the first Experience challenger inherits A’s leveler, support choices and ascension trial', async () => {
  const saved = fixture(), xp = saved.focusTeams.experience;
  saved.focus = 'experience';
  xp.showTeamB = false;
  xp.teams.a = [slot('archer',500,true), slot('ballista',8000), slot('veteran',9000)];
  xp.levelingTargets.a = xp.attackers.a = 0;
  xp.experienceOptions.a = {style:'expFactory',attacker:'self',supportLevel:8000,optimizeSupportStyles:false};
  xp.ascensionOverrides = {a:{archer:{milestoneLevel:4}}};
  const app = load(saved);
  const before = app.state().focusTeams.experience;
  await app.click('optimize'); await app.flush();
  const call = app.optimizationCalls.at(-1), after = app.state().focusTeams.experience;
  assert.equal(call.focus, 'experience');
  assert.deepEqual(call.team, before.teams.a);
  assert.equal(call.settings.experienceLeveler, 0);
  assert.equal(call.settings.experienceStyle, 'expFactory');
  assert.equal(call.settings.experienceAttacker, 'self');
  assert.equal(call.settings.experienceSupportLevel, 8000);
  assert.equal(call.settings.experienceOptimizeSupportStyles, false);
  assert.equal(call.settings.heroAscensions.archer.milestoneLevel, 4);
  assert.deepEqual(after.teams.a, before.teams.a);
  assert.deepEqual(after.ascensionOverrides.b, before.ascensionOverrides.a);
  assert.deepEqual(after.experienceOptions.b, before.experienceOptions.a);
  assert.equal(after.levelingTargets.b, before.levelingTargets.a);
  assertComparisonView(app, true);
});

test('the phone focus menu uses the same saved lineups and focus as the desktop buttons', async () => {
  const app = load(fixture());
  const menu = app.elements.get('phone-focus');
  for (const focus of [...allFocuses, 'immortal']) assert.ok(menu.innerHTML.includes(`value="${focus}"`));
  await app.change('phone-focus', null, 'gold');
  assert.equal(app.state().focus, 'gold');
  await app.change('teams', {level:'b:0'}, 777);
  await app.focus('damage');
  assert.equal(menu.value, 'damage');
  await app.change('phone-focus', null, 'gold');
  assert.equal(app.state().focusTeams.gold.teams.b[0].level, 777);
  const reopened = load(app.state());
  assert.equal(reopened.elements.get('phone-focus').value, 'gold');
  assert.equal(reopened.state().focusTeams.gold.teams.b[0].level, 777);
});

test('mobile lineup shortcuts change editors without changing teams and reveal the copied challenger', async () => {
  const app = load(fixture()), saved = app.state();
  await app.click('teams', {openEditor:'b'});
  assert.equal(app.elements.get('mobile-editor-b').checked, true);
  assert.deepEqual(app.state(), saved);
  await app.change('teams', {name:'b'}, 'Hunter trial');
  assert.equal(app.elements.get('mobile-team-name-b').textContent, 'Hunter trial');
  app.elements.get('mobile-editor-b').checked = false;
  await app.click('copy-team');
  assert.equal(app.elements.get('mobile-editor-b').checked, true);
  assert.deepEqual(app.state().focusTeams.energy.teams.b, saved.focusTeams.energy.teams.a);
});

test('hero search previews substring matches on either team and commits only the chosen hero', async () => {
  const initial = fixture();
  initial.focusTeams.energy.teams.b[0] = slot('apprentice', 213, true, 'synergy');
  const app = load(initial), teams = app.elements.get('teams'), popup = app.elements.get('hero-picker-popup');
  const list = app.elements.get('hero-picker-list'), before = app.state().focusTeams.energy;
  const input = await app.searchHero('b:0', 'bAl');
  assert.equal(popup.hidden, false);
  assert.match(list.innerHTML, />Ballista</);
  assert.match(list.innerHTML, />Arbalest</);
  assert.doesNotMatch(list.innerHTML, />Hunter</);
  assert.equal(input.getAttribute('aria-activedescendant'), 'hero-option-ballista');
  assert.deepEqual(app.state().focusTeams.energy, before);
  await teams.dispatch('keydown', input, {key:'ArrowDown'});
  assert.equal(input.getAttribute('aria-activedescendant'), 'hero-option-arbalest');
  await teams.dispatch('keydown', input, {key:'ArrowUp'});
  await teams.dispatch('keydown', input, {key:'Enter'});
  assert.equal(popup.hidden, true);
  assert.equal(input.getAttribute('aria-expanded'), 'false');
  assert.deepEqual(app.state().focusTeams.energy.teams.b[0], {...before.teams.b[0], id:'ballista'});
  assert.deepEqual(app.state().focusTeams.energy.teams.a, before.teams.a);

  const invalid = await app.searchHero('a:0', 'no such hero');
  assert.equal(list.innerHTML, '');
  assert.match(app.elements.get('hero-picker-status').textContent, /No heroes match/);
  await teams.dispatch('keydown', invalid, {key:'Enter'});
  await teams.dispatch('keydown', invalid, {key:'Escape'});
  assert.equal(popup.hidden, true);
  assert.equal(invalid.value, 'Militia');
  const partial = await app.searchHero('a:0', 'ter');
  assert.match(list.innerHTML, />Hunter</);
  await teams.dispatch('focusout', partial);
  assert.equal(partial.value, 'Militia');
  assert.deepEqual(app.state().focusTeams.energy.teams.a, before.teams.a);
});

test('hero search shows the three-copy limit and preserves an existing third copy', async () => {
  const initial = fixture();
  initial.focusTeams.energy.teams.a = ['ballista','ballista','ballista','apprentice'].map(id => slot(id,25));
  const app = load(initial), list = app.elements.get('hero-picker-list');
  assert.match(app.elements.get('teams').innerHTML, /id="hero-picker-a-0-class">Ranged</);
  assert.match(app.elements.get('teams').innerHTML, /id="hero-picker-a-3-class">Mage</);
  const input = await app.searchHero('a:3', 'bal');
  assert.match(list.innerHTML, /data-hero-id="ballista"[^>]+aria-disabled="true"/);
  assert.match(list.innerHTML, /Ranged · 3 in team/);
  assert.equal(input.getAttribute('aria-activedescendant'), 'hero-option-arbalest');
  await app.click('hero-picker-popup',{heroId:'ballista'});
  assert.equal(app.state().focusTeams.energy.teams.a[3].id, 'apprentice');
  await app.click('hero-picker-popup',{heroId:'arbalest'});
  assert.equal(app.state().focusTeams.energy.teams.a[3].id, 'arbalest');
  await app.searchHero('a:0', 'bal');
  assert.match(list.innerHTML, /data-hero-id="ballista"[^>]+aria-selected="true" aria-disabled="false"/);
});

test('new setups keep independent teams for each standard focus and default to 10,000 base energy', async () => {
  const app = load(), state = app.state();
  assert.equal(state.version, 24);
  assert.equal(state.settings.baseEnergy, 10000);
  assert.equal(app.engine.defaults.baseEnergy, 10000);
  assert.deepEqual(Object.keys(state.focusTeams).sort(), [...allFocuses].sort());
  for (const focus of focuses) for (const key of ['a', 'b']) {
    assert.equal(state.focusTeams[focus].teams[key].length, 10);
    assert.ok(Number.isInteger(state.focusTeams[focus].attackers[key]));
    assert.equal(state.focusTeams[focus].chooseAttacker, false);
    assert.equal(state.focusTeams[focus].levelingTargets[key], focus === 'experience' ? state.focusTeams[focus].attackers[key] : null);
    for (const id of requiredByFocus[focus] || []) assert.ok(state.focusTeams[focus].teams[key].some(hero => hero.id === id), `${focus} starts with ${id}`);
  }
  await app.change('teams', {level: 'a:0'}, 1234);
  assert.equal(app.state().focusTeams.energy.teams.a[0].level, 1234);
  assert.equal(app.state().focusTeams.energy.teams.b[0].level, 10000);
  for (const focus of focuses.slice(1)) assert.deepEqual(app.state().focusTeams[focus], state.focusTeams[focus]);
  for (const key of ['a', 'b']) {
    const panel = state.focusTeams.experience;
    assert.equal(panel.teams[key][panel.levelingTargets[key]].level, 1);
    assert.deepEqual(panel.experienceOptions[key], {style: 'auto', attacker: 'best', supportLevel: 10000, optimizeSupportStyles:true});
  }
});

test('requirements stay focus-specific and notices never rewrite existing saved lineups', async () => {
  const initial = fixture(), app = load(initial);
  for (const focus of [...focuses,'immortal']) {
    await app.focus(focus);
    const expected = requiredByFocus[focus] || [];
    for (const call of app.evaluationCalls.slice(-2)) assert.deepEqual(call.settings.requiredHeroes, expected);
    const notice = app.elements.get('universal-required-roster');
    assert.equal(notice.hidden, focus !== 'experience');
    if (focus === 'experience') {
      assert.match(notice.textContent, /at least one Archer, Ballista and Veteran/);
      assert.match(notice.textContent, /Team B: missing/);
    }
    assert.deepEqual(app.state().focusTeams, initial.focusTeams);
    assert.deepEqual(app.state().immortal.teams, initial.immortal.teams);
    if (focus !== 'immortal') {
      await app.click('optimize'); await app.flush();
      assert.deepEqual(app.optimizationCalls.at(-1).settings.requiredHeroes, expected);
    }
  }
});

test('actual Experience suggestions include XP heroes outside the roster and keep duplicate locked levelers', async () => {
  const initial = fixture(); initial.focus = 'experience'; initial.allowed = [];
  const panel = initial.focusTeams.experience;
  panel.teams.b = [slot('archer',100,true),slot('archer',100,true),slot('scout',300),slot('scout',400)];
  panel.attackers.b = panel.levelingTargets.b = 0;
  panel.experienceOptions.b = {style:'none',attacker:0,supportLevel:15000, optimizeSupportStyles:true};
  const app = load(initial);
  app.engine.optimizeTeam = app.realOptimizeTeam;
  await app.click('optimize'); await app.flush();
  const team = app.state().focusTeams.experience.teams.b;
  assert.equal(app.elements.get('alert').hidden, true);
  assert.deepEqual(team.slice(0,2), panel.teams.b.slice(0,2));
  assert.equal(team.filter(hero => hero.id === 'archer').length, 2, 'at least one does not forbid duplicates');
  assert.ok(team.some(hero => hero.id === 'ballista'));
  assert.ok(team.some(hero => hero.id === 'veteran'));
  assert.equal(app.state().focusTeams.experience.attackers.b, 0);
  const veteran = team.findIndex(hero => hero.id === 'veteran');
  await app.pickHero('b:' + veteran, 'scout');
  for (let i=2;i<4;i++) await app.click('teams', {lock:'b:' + i});
  const before = app.state();
  await app.click('optimize'); await app.flush();
  assert.equal(app.elements.get('alert').hidden, false);
  assert.match(app.elements.get('alert').textContent, /Veteran|slots|locked/i);
  assert.deepEqual(app.state(), before);
});

test('the actual Energy search changes the best hero when a newly reached milestone changes the ranking', async () => {
  const setup = fixture();
  setup.allowed = ['arbalest','ninja'];
  const energy = setup.focusTeams.energy;
  energy.teams.a = [slot('arbalest', 10000)];
  energy.attackers.a = 0;
  const app = load(setup);
  app.engine.optimizeTeam = app.realOptimizeTeam;
  assert.equal(app.elements.get('suggest-on-milestone-change').checked, false);
  await app.check('suggest-on-milestone-change', true);
  const otherFocus = app.state().focusTeams.gold.teams.a.map(slot => slot.id);
  const otherTeam = app.state().focusTeams.energy.teams.b.map(slot => slot.id);
  for (const [level, expected] of [[10,'ninja'], [15,'arbalest'], [25,'arbalest'], [10,'ninja']]) {
    if (level === 10) await app.click('milestone-10k');
    else await app.check('milestone-' + level + 'k', true);
    await app.flush();
    assert.equal(app.elements.get('alert').hidden, true);
    const [selected] = app.state().focusTeams.energy.teams.a;
    assert.equal(selected.level, level * 1000);
    assert.equal(selected.id, expected);
    assert.deepEqual(app.state().focusTeams.gold.teams.a.map(slot => slot.id), otherFocus);
    assert.deepEqual(app.state().focusTeams.energy.teams.b.map(slot => slot.id), otherTeam);
  }
  const restored = load(await app.export());
  assert.equal(restored.elements.get('suggest-on-milestone-change').checked, true);
  await restored.check('suggest-on-milestone-change', false);
  await restored.check('milestone-15k',true);
  await restored.flush();
  assert.equal(restored.optimizationCalls.length, 0);
});

test('actual Gold search uses only its Gold roster and does not insert the XP trio', async () => {
  const initial=fixture(); initial.focus='gold'; initial.allowed=['hunter','rogue','sovereign'];
  const panel=initial.focusTeams.gold;
  panel.teams.b=[slot('hunter',10000,true),slot('rogue',9000),slot('scout',8000)]; panel.attackers.b=0;
  const app=load(initial); app.engine.optimizeTeam=app.realOptimizeTeam;
  await app.click('optimize'); await app.flush();
  assert.equal(app.elements.get('alert').hidden,true);
  const result=app.state().focusTeams.gold;
  assert.deepEqual(result.teams.b.map(hero=>hero.id).sort(),['hunter','rogue','sovereign']);
  assert.deepEqual(result.teams.b.map(hero=>hero.level),[10000,9000,8000]);
  assert.equal(result.teams.b[0].locked,true);
  assert.equal(result.attackers.b,0);
  assert.ok(result.teams.b.every(hero=>!experienceRequired.includes(hero.id)));
  assert.equal(app.elements.get('universal-required-roster').hidden,true);
});

test('switching focuses and reloading preserve each lineup, name, level, tile and lock', async () => {
  const app = load(fixture()), expected = {};
  for (const [index, focus] of allFocuses.entries()) {
    await app.focus(focus);
    await app.change('teams', {name: 'a'}, `Saved ${focus}`);
    await app.pickHero('a:0', ['titan', 'ninja', 'ballista', 'samurai', 'captain', 'warden', 'archer', 'hunter'][index]);
    await app.change('teams', {level: 'a:0'}, 1000 + index);
    await app.change('teams', {tile: 'a:0'}, ['normal', 'milestone', 'synergy', 'skill', 'normal', 'damage', 'normal', 'normal'][index]);
    await app.click('teams', {lock: 'a:0'});
    if (focus === 'damage' || focus === 'damageBuffSwap') await app.change('teams', {attacker: 'a'}, 1);
    expected[focus] = app.state().focusTeams[focus];
  }
  for (const focus of allFocuses) {
    await app.focus(focus);
    assert.deepEqual(app.state().focusTeams[focus], expected[focus]);
    assert.match(app.elements.get('teams').innerHTML, new RegExp(`Saved ${focus}`));
  }
  const reloaded = load(app.state());
  assert.deepEqual(reloaded.state().focusTeams, expected);
  assert.equal(reloaded.state().focus, 'hunterGoldTag');
});

test('pre-Tag saves and imports gain named Tag teams while preserving every existing comparison', async () => {
  const previous = fixture();
  previous.focus = 'gold';
  for (const {focus, hero} of tagCases) {
    delete previous.focusTeams[focus];
    delete previous.settings[hero + 'TagBasePower'];
  }
  const imported = load();
  await imported.import(previous);
  for (const app of [load(previous), imported]) {
    const saved = app.state();
    assert.equal(saved.focus, 'gold');
    assert.deepEqual(saved.immortal, previous.immortal);
    for (const focus of focuses) assert.deepEqual(saved.focusTeams[focus], previous.focusTeams[focus]);
    for (const {focus, name, hero} of tagCases) {
      assert.ok(app.elements.get('focus-controls').innerHTML.includes(name));
      assert.ok(app.elements.get('phone-focus').innerHTML.includes(name));
      assert.equal(saved.settings[hero + 'TagBasePower'], 0);
      for (const key of ['a', 'b']) {
        assert.ok(saved.focusTeams[focus].names[key].includes(name));
        assert.ok(saved.focusTeams[focus].teams[key].some(slot => slot.id === hero));
      }
    }
  }
});

test('the Tag breakdown shows each caster’s own unlocked milestones for Team A and Team B', async () => {
  const initial = fixture();
  for (const {focus, hero} of tagCases) {
    initial.focusTeams[focus].teams = {a:[slot(hero,4999)], b:[slot(hero,5000)]};
  }
  const app = load(initial);
  for (const {focus, hero} of tagCases) {
    await app.focus(focus);
    const total = hero === 'archer' ? 22 : 25;
    const report = app.elements.get('tag-power-report');
    const milestoneRow = (a, b) => new RegExp(hero + '’s personal milestones</th><td class="numeric">' + a + '</td><td class="numeric">' + b + '</td>', 'i');
    assert.match(report.innerHTML, milestoneRow(total - 15, total));
    await app.change('teams', {level:'a:0'}, 5000);
    assert.match(report.innerHTML, milestoneRow(total, total));
  }
});

test('Tag scores, settings and suggestions follow the chosen caster on desktop and phone', async () => {
  const initial = fixture();
  initial.settings.mapId = 'snowFort';
  initial.allowed = ['viking'];
  for (const {focus, hero} of tagCases) {
    initial.focusTeams[focus].teams = {
      a: [slot(hero, 0), slot(hero, 0, false, 'skill')],
      b: [slot('scout', 20, true), slot('militia', 25), slot('apprentice', 50)]
    };
    initial.focusTeams[focus].attackers = {a:0, b:1};
  }
  const app = load(initial);
  for (const [i, {focus, hero}] of tagCases.entries()) {
    if (i) await app.change('phone-focus', null, focus);
    else await app.focus(focus);
    const before = app.state(), base = 100 + i * 50;
    await app.change('tag-base-power', null, base);
    assert.equal(app.state().settings[hero + 'TagBasePower'], base);
    const [a, b] = app.evaluationCalls.slice(-2).map(call => call.result);
    assert.equal(a.metrics[focus], Math.round(base * 1.2));
    assert.equal(a.tagCasters[focus].index, 1);
    assert.equal(b.metrics[focus], 0);
    assert.equal(b.tagCasters[focus], null);
    assert.match(app.elements.get('tag-power-report').innerHTML, /Slot 2/i);
    assert.match(app.elements.get('metrics').innerHTML, /Skill Power/i);
    assert.doesNotMatch(app.elements.get('teams').innerHTML, /data-attacker="/);
    assert.equal(app.elements.get('attacker-search-option').hidden, true);
    const rows = supportRankingRows(app);
    assert.equal(rows.length, 42);
    assert.equal(rows[0].rank, 1);
    assert.ok(rows[0].score > rows.at(-1).score);
    await app.click('teams', {suggestTiles:'a'}); await app.flush();
    assert.equal(app.optimizationCalls.at(-1).focus, focus);
    assert.deepEqual(app.optimizationCalls.at(-1).settings.requiredHeroes, [hero]);
    app.engine.optimizeTeam = app.realOptimizeTeam;
    await app.click('optimize'); await app.flush();
    assert.equal(app.elements.get('alert').hidden, true);
    const after = app.state();
    const team = after.focusTeams[focus].teams.b;
    assert.equal(team[0].id, 'scout');
    assert.equal(team[0].locked, true);
    assert.deepEqual(team.map(slot => slot.level), [20, 25, 50]);
    assert.ok(team.some(slot => slot.id === hero));
    assert.ok(team.slice(1).every(slot => [hero,'viking'].includes(slot.id)));
    assert.ok(app.evaluationCalls.at(-1).result.metrics[focus] >= base);
    assert.deepEqual(after.focusTeams[focus].teams.a, before.focusTeams[focus].teams.a);
    for (const other of allFocuses.filter(f => f !== focus)) assert.deepEqual(after.focusTeams[other], before.focusTeams[other]);
  }
  const exported = await app.export(), imported = load();
  await imported.import(exported);
  assert.deepEqual(imported.state(), exported);
  assert.deepEqual(load(exported).state(), exported);
  assert.equal(imported.state().settings.archerTagBasePower, 100);
  assert.equal(imported.state().settings.hunterTagBasePower, 150);
});

function immortalFixture() {
  const saved = fixture();
  saved.focus = 'immortal';
  saved.immortal.buffTeams=Object.fromEntries(immortalModes.map(mode=>[mode,'warlock']));
  saved.immortal.config.buffTeam='warlock';
  saved.immortal.meleePriority='damage';
  saved.allowed = ['champion','wizard','archer','witch'];
  for (const panel of Object.values(saved.immortal.teams)) {
    panel.teams.a = [slot('champion'),slot('wizard'),slot('archer'),slot('witch')];
    panel.teams.b = clone(panel.teams.a);
  }
  return saved;
}

test('Immortal mode totals sum eligible damage and keep off-type global support buffs', async () => {
  const app = load(immortalFixture()), model = app.engine.immortal;
  for (const mode of immortalModes) {
    await app.click('immortal-modes',{immortalMode:mode});
    const state = app.state(), config = state.immortal.config;
    assert.equal(config.mode,mode);
    assert.equal(app.elements.get('immortal-panel').hidden,false);
    assert.equal(app.elements.get('metrics').hidden,true);
    assert.doesNotMatch(app.elements.get('teams').innerHTML,/data-attacker=/);
    const team = state.immortal.teams[mode].teams.b;
    const report = model.evaluate(team,state.settings,config);
    assert.match(app.elements.get('immortal-breakdown').innerHTML,/Hero Stats<br>Crit \/ Super \/ Ultra/);
    assert.ok(app.elements.get('immortal-totals').innerHTML.includes(
      `${report.guaranteedPassiveUltraHeroes}/${report.attackingHeroes} attackers at 100% Ultra without temporary buffs`), mode);
    const rows = [...app.elements.get('immortal-breakdown').innerHTML.matchAll(/<tr><td>B · (\d+)<\/td>([\s\S]*?)<\/tr>/g)];
    assert.equal(rows.length,team.length);
    for (const [i,hero] of report.heroes.entries()) {
      const eligible = mode==='skill' ? hero.id==='champion' : model.typeOf(hero.id)===mode;
      assert.equal(rows[i][2].includes('<td>Support</td>'),!eligible,`${mode} / ${hero.id}`);
      if (!eligible) assert.equal(hero.score,0);
    }
    const shown = Number(app.elements.get('immortal-totals').innerHTML.match(/Team B[^<]*<\/span><strong>([^<]+) <small>/)[1].replace(/,/g,''));
    const primary=config.priority==='hits'?report.totalHitRate:config.priority==='attacks'?report.attacksPerSecond:report.score;
    assert.ok(Math.abs(shown-primary)<=0.0051,`${mode} total should match the sum of eligible slots`);
    if (mode==='skill') {
      const withoutWitch = model.evaluate(team.filter(s=>s.id!=='witch'),state.settings,config);
      assert.ok(report.score>withoutWitch.score,'a mage support can increase Champion’s skill payout');
    }
  }
  await app.focus('damage');
  assert.equal(app.elements.get('immortal-panel').hidden,true);
  assert.equal(app.elements.get('metrics').hidden,false);
});

test('the four Immortal modes retain independent A/B setups and share calibrated boss settings', async () => {
  const app = load(immortalFixture()), standard = app.state().focusTeams, expected = {};
  for (const [index,mode] of immortalModes.entries()) {
    await app.click('immortal-modes',{immortalMode:mode});
    await app.change('teams',{name:'a'},mode+' reference');
    await app.change('teams',{name:'b'},mode+' candidate');
    await app.change('teams',{level:'a:0'},201+index);
    await app.change('teams',{level:'b:0'},500+index);
    await app.click('teams',{lock:'b:1'});
    expected[mode] = app.state().immortal.teams[mode];
  }
  await app.change('immortal-fields',{immortalField:'baseDamageExponent'},60);
  await app.focus('gold'); await app.focus('immortal');
  for (const mode of immortalModes) {
    await app.click('immortal-modes',{immortalMode:mode});
    const saved = app.state();
    assert.equal(saved.immortal.config.baseDamageExponent,60);
    assert.deepEqual(saved.immortal.teams[mode],expected[mode]);
    assert.match(app.elements.get('teams').innerHTML,new RegExp(mode+' candidate'));
    assert.deepEqual(saved.focusTeams,standard);
  }
  const exported=await app.export(), imported=load();
  await imported.import(exported);
  for (const restored of [load(exported),imported]) assert.deepEqual(restored.state(),exported);
});

test('Immortal suggestions use the active boss and allowed heroes and improve tiles without replacing a locked support', async () => {
  const saved = immortalFixture(), panel = saved.immortal.teams.skill;
  saved.settings.mapId = 'snowFort';
  panel.teams.b = [slot('ranger',700),slot('witch',6000,true)];
  saved.allowed = ['champion','ranger'];
  const app = load(saved), model = app.engine.immortal;
  await app.click('optimize'); await app.flush();
  const after = app.state(), result = after.immortal.teams.skill;
  assert.equal(app.elements.get('alert').hidden,true);
  assert.deepEqual(result.teams.b.map(s=>s.id),['champion','witch']);
  assert.deepEqual(app.immortalOptimizationCalls.at(-1).settings.requiredHeroes,[]);
  assert.deepEqual(result.teams.b.map(s=>[s.level,s.locked]),[[700,false],[6000,true]]);
  assert.deepEqual(result.teams.a,panel.teams.a);
  for (const mode of immortalModes.slice(1)) assert.deepEqual(after.immortal.teams[mode],saved.immortal.teams[mode]);
  for (let i=0;i<2;i++) await app.change('teams',{tile:'b:'+i},'normal');
  const score = () => {
    const state=app.state();
    return model.evaluate(state.immortal.teams.skill.teams.b,state.settings,state.immortal.config).score;
  };
  const before = score();
  await app.click('teams',{suggestTiles:'b'}); await app.flush();
  assert.ok(score()>before);
  assert.equal(app.state().immortal.teams.skill.teams.b[0].id,'champion');
  assert.equal(app.state().immortal.teams.skill.teams.b[1].locked,true);
  assert.equal(app.elements.get('alert').hidden,true);
});

test('Suggest team A uses the Immortal roster and keeps the second boss team closed', async () => {
  const saved = immortalFixture(), panel = saved.immortal.teams.skill;
  panel.teamAReady = false;
  panel.showTeamB = false;
  saved.allowed = ['champion','ranger'];
  panel.teams.a = [slot('ranger',700),slot('witch',6000,true)];
  const app = load(saved);
  assertComparisonView(app, false);
  assert.doesNotMatch(app.elements.get('immortal-totals').innerHTML, /Team B/);
  await app.click('optimize-a'); await app.flush();
  const state = app.state().immortal.teams.skill;
  assert.deepEqual(app.immortalOptimizationCalls.at(-1).team, panel.teams.a);
  assert.deepEqual(state.teams.a.map(s => s.id), ['champion','witch']);
  assert.deepEqual(state.teams.b, panel.teams.b);
  assertComparisonView(app, false);
  await app.click('optimize'); await app.flush();
  assert.deepEqual(app.immortalOptimizationCalls.at(-1).team, state.teams.a);
  assertComparisonView(app, true);
  assert.match(app.elements.get('immortal-totals').innerHTML, /Team B/);
});

test('version 12 setups migrate to eight independent Immortal lineups on load and import', async () => {
  const old = fixture(); old.version = 12;
  delete old.immortal;
  const imported = load();
  await imported.import(old);
  for (const app of [load(old),imported]) {
    const saved = app.state();
    assert.equal(saved.version, 24);
    assert.deepEqual(saved.focusTeams,old.focusTeams);
    assert.deepEqual(saved.allowed,old.allowed);
    assert.deepEqual(Object.keys(saved.immortal.teams).sort(),[...immortalModes].sort());
    assert.equal(saved.immortal.config.mode,'skill');
    assert.deepEqual(saved.immortal.buffTeams,{skill:'deploy',melee:'swap',mage:'warlock',ranged:'warlock'});
    assert.equal(saved.immortal.meleePriority,'strikes');
    for (const mode of immortalModes) for (const key of ['a','b']) assert.equal(saved.immortal.teams[mode].teams[key].length,10);
  }
});

test('each boss mode remembers its buffs and search priority through export, reload and import', async () => {
  const app=load(); await app.focus('immortal');
  const config=()=>app.state().immortal.config;
  assert.equal(config().buffTeam,'deploy');
  await app.change('immortal-buff-preset',null,'warlock');
  await app.click('immortal-modes',{immortalMode:'melee'});
  assert.deepEqual([config().buffTeam,config().priority],['swap','strikes']);
  assert.equal(app.elements.get('immortal-priority-field').hidden,false);
  assert.match(app.elements.get('immortal-totals').innerHTML,/Champion strikes\/s/);
  assert.match(app.elements.get('immortal-preset-note').textContent,/Apprentice.*deployed/i);
  await app.change('immortal-priority',null,'damage');
  await app.change('immortal-buff-preset',null,'deploy');
  for (const mode of ['mage','ranged','skill']) {
    await app.click('immortal-modes',{immortalMode:mode});
    assert.equal(config().buffTeam,'warlock');
    assert.equal(app.elements.get('immortal-priority-field').hidden,mode==='skill');
    assert.equal(config().priority,mode==='skill'?'damage':'hits');
    if(mode==='mage') await app.change('immortal-priority',null,'attacks');
  }
  const exported=await app.export(),restored=load(exported);
  await restored.click('immortal-modes',{immortalMode:'melee'});
  assert.deepEqual([restored.state().immortal.config.buffTeam,restored.state().immortal.config.priority],['deploy','damage']);
  const imported=load();
  await imported.import(exported);
  for (const mode of ['mage','ranged']) {
    await restored.click('immortal-modes',{immortalMode:mode});
    await imported.click('immortal-modes',{immortalMode:mode});
    assert.equal(restored.state().immortal.config.priority,mode==='mage'?'attacks':'hits');
    assert.equal(imported.state().immortal.config.priority,restored.state().immortal.config.priority);
  }
});

test('legacy damage-only Mage saves gain hit priority, and speed calibration follows the hero across modes', async () => {
  const legacy=immortalFixture();
  delete legacy.immortal.priorities;
  legacy.immortal.config={...legacy.immortal.config,mode:'mage',priority:'damage'};
  const app=load(legacy), config=()=>app.state().immortal.config;
  assert.equal(config().priority,'hits');
  await app.change('immortal-speed-hero',null,'hunter');
  await app.change('immortal-speed-rank',null,9);
  await app.change('immortal-super-rank',null,4);
  await app.change('immortal-ultra-rank',null,7);
  await app.change('immortal-account-speed',null,25);
  await app.click('immortal-modes',{immortalMode:'ranged'});
  assert.equal(config().heroSpeedRanks.hunter,9);
  assert.equal(config().heroCritRanks.hunter.super,4);
  assert.equal(config().heroCritRanks.hunter.ultra,7);
  assert.equal(config().accountAttackSpeedBonus,25);
  const other=load();
  await other.import(await app.export());
  assert.equal(other.state().immortal.config.heroSpeedRanks.hunter,9);
  assert.deepEqual(other.state().immortal.config.heroCritRanks,config().heroCritRanks);
  assert.equal(other.state().immortal.config.accountAttackSpeedBonus,25);
});

test('Mage and Ranged keep custom crit inputs and import an undeployed Damage reference on request',async()=>{
  const saved=immortalFixture();
  saved.immortal.config={...saved.immortal.config,mode:'mage',baseCritChance:100,baseSuperChance:100,baseUltraChance:100};
  saved.settings.chanceReferences.damage={mode:'preTeam',totals:[135,109,48],contributions:[0,0,0],extraOverflow:0,label:'My chances'};
  const app=load(saved);
  assert.equal(app.state().immortal.config.baseUltraChance,100);
  assert.equal(app.elements.get('immortal-use-damage-chances').hidden,false);
  await app.click('immortal-use-damage-chances');
  const config=app.state().immortal.config;
  assert.deepEqual([config.baseCritChance,config.baseSuperChance,config.baseUltraChance],[135,109,48]);
  assert.match(app.elements.get('immortal-totals').innerHTML,/Ultra/i);
  const empty=immortalFixture();
  empty.immortal.config.mode='ranged';
  const noReference=load(empty);
  assert.equal(noReference.elements.get('immortal-use-damage-chances').hidden,true);
});

test('Ranged shows the Sniper lineup’s passive Ultra shortfall even when swapped buffs cap combat Ultra', async () => {
  const saved = load().state();
  saved.focus = 'immortal';
  saved.immortal.config.mode = 'ranged';
  saved.immortal.buffTeams.ranged = 'swap';
  const panel = saved.immortal.teams.ranged;
  const ids = ['sniper','sniper','sniper','forester','forester','warden','wizard','warden','warden','forester'];
  const tiles = ['milestone','milestone','milestone','synergy','synergy','synergy','skill','skill','skill','damage'];
  panel.teams.a = ids.map((id,i) => slot(id,15000,i !== 0,tiles[i]));
  panel.showTeamB = false;
  saved.allowed = ['sniper','titan'];
  const app = load(saved);
  const totals = () => app.elements.get('immortal-totals').innerHTML;
  const sniperRow = () => app.elements.get('immortal-breakdown').innerHTML.match(/<tr><td>A · 1<\/td>([\s\S]*?)<\/tr>/)[1];
  assert.match(totals(), /3\/9 attackers at 100% Ultra without temporary buffs · lowest 48%/);
  assert.match(sniperRow(), /Sniper[\s\S]*48% effective Ultra[\s\S]*<td>100%/);
  await app.click('optimize-a');
  await app.flush();
  assert.equal(app.state().immortal.teams.ranged.teams.a[0].id, 'titan');
  assert.match(totals(), /8\/8 attackers at 100% Ultra without temporary buffs/);
  assert.match(app.elements.get('suggestion-note').textContent, /8\/8 attackers at 100%/);
});

test('a locked Champion can be joined by only the required buff heroes with an empty optional roster', async () => {
  const saved=immortalFixture(), team=saved.immortal.teams.skill;
  saved.immortal.buffTeams.skill='deploy';
  saved.immortal.config.buffTeam='deploy';
  saved.allowed=[];
  team.teams.b=[slot('champion',900,true),...['ranger','witch','militia','ranger'].map(id=>slot(id))];
  const app=load(saved); await app.click('optimize'); await app.flush();
  assert.equal(app.elements.get('alert').hidden,true);
  assert.deepEqual(app.state().immortal.teams.skill.teams.b.map(slot=>slot.id).sort(),['apprentice','champion','titan','warlock','wizard']);
});

test('Suggest all four searches each mode with its own locked slots and levels and only updates the B teams', async () => {
  const saved = immortalFixture();
  saved.immortal.config.mode='mage';
  saved.immortal.buffTeams.skill='deploy'; saved.immortal.buffTeams.melee='swap';
  saved.immortal.meleePriority='strikes';
  const lockedSupports=['witch','skymage','scout','militia'];
  for (const [i,mode] of immortalModes.entries()) {
    saved.immortal.teams[mode].teams.b=[slot(lockedSupports[i],1000+i,true),slot('witch',600+i)];
  }
  saved.immortal.teams.skill.teams.b.push(...['wizard','champion','ranger','wizard'].map(id=>slot(id)));
  saved.immortal.teams.melee.teams.b.push(slot('champion'),slot('wizard'),slot('champion'));
  const app=load(saved), before=app.state(), expected=clone(before);
  for (const mode of immortalModes) {
    const panel=expected.immortal.teams[mode], config={...expected.immortal.config,mode,
      buffTeam:expected.immortal.buffTeams[mode],priority:mode==='melee'?'strikes':mode==='skill'?'damage':'hits'};
    const result=app.engine.optimizeImmortalTeam(panel.teams.b,{...expected.settings,requiredHeroes:[]},config,expected.allowed);
    assert.ok(result.score>0,mode);
    panel.teams.b=clone(result.team);
  }
  app.immortalOptimizationCalls.length=0;
  await app.click('immortal-all'); await app.flush();
  assert.equal(app.elements.get('alert').hidden,true);
  assert.equal(app.immortalOptimizationCalls.length,4);
  assert.equal(app.elements.get('immortal-search-status').textContent.match(/attackers at 100% Ultra without temporary buffs/g)?.length,4);
  assert.ok(app.immortalOptimizationCalls.every(call=>call.settings.requiredHeroes.length===0));
  assert.deepEqual(app.state(),expected);
  for (const id of ['warlock','wizard','titan','apprentice']) {
    assert.ok(app.state().immortal.teams.skill.teams.b.some(s=>s.id===id),id);
  }
  assert.ok(app.state().immortal.teams.melee.teams.b.some(s=>s.id==='champion'));
  for (const mode of immortalModes) assert.ok(app.state().immortal.teams[mode].teams.b.every(s=>!['ballista','veteran'].includes(s.id)));
});

test('an impossible final Immortal mode leaves all four candidate lineups untouched', async () => {
  const saved=immortalFixture();
  saved.allowed=['champion','wizard'];
  for (const mode of immortalModes) saved.immortal.teams[mode].teams.b=[slot('witch',700,true),slot('wizard',600),slot('champion')];
  saved.immortal.buffTeams.ranged='deploy';
  saved.immortal.teams.ranged.teams.b=[slot('witch',700,true),slot('wizard',600,true)];
  const app=load(saved), before=app.state();
  await app.click('immortal-all'); await app.flush();
  assert.equal(app.elements.get('alert').hidden,false);
  assert.match(app.elements.get('alert').textContent,/ranged/i);
  assert.deepEqual(app.state(),before);
});

test('account settings remain shared while bulk levels affect only the active pair', async () => {
  const app = load(fixture());
  await app.focus('gold');
  await app.change('base-energy', null, 12000);
  app.elements.get('all-level').value = '7654';
  await app.click('apply-level');
  for (const key of ['a', 'b']) assert.ok(app.state().focusTeams.gold.teams[key].every(hero => hero.level === 7654));
  await app.focus('energy');
  assert.equal(app.state().settings.baseEnergy, 12000);
  assert.ok(app.state().focusTeams.energy.teams.a.every(hero => hero.level === 25));
});

test('version 1 and 2 setups migrate old teams into all focuses without shared references', async () => {
  for (const version of [1, 2]) {
    const old = {version, focus: 'gold', teams: {a: [slot('militia', 4321, true)], b: [slot('scout', 1234)]},
      names: {a: 'Old A', b: 'Old B'}, settings: {baseEnergy: 1, damageHero: 0, grandMasterStacking: 'add'}};
    const app = load(old), migrated = app.state();
    assert.equal(migrated.version, 24);
    assert.equal(migrated.focus, 'gold');
    assert.equal(migrated.settings.baseEnergy, 10000);
    assert.equal(migrated.settings.grandMasterStacking, version === 1 ? 'multiply' : 'add');
    for (const focus of focuses) {
      assert.deepEqual(migrated.focusTeams[focus].teams, old.teams);
      assert.deepEqual(migrated.focusTeams[focus].names, old.names);
      assert.deepEqual(migrated.focusTeams[focus].attackers, {a: 0, b: 0});
    }
    await app.change('teams', {level: 'a:0'}, 9999);
    await app.focus('damage');
    assert.equal(app.state().focusTeams.damage.teams.a[0].level, 4321);
  }
});

test('energy migration updates the old default while preserving custom and version 3 values', () => {
  for (const value of [undefined, 1, 8000, 12500]) {
    const old = {version: 2, teams: {a: [slot('militia')], b: []}, settings: {baseEnergy: value}};
    assert.equal(load(old).state().settings.baseEnergy, value == null || value === 1 ? 10000 : value);
  }
  for (const version of [3, 4, 5]) {
    const current = fixture(); current.version = version; current.settings.baseEnergy = 1;
    assert.equal(load(current).state().settings.baseEnergy, 1);
  }
});

test('damage scoring routes independent attacker slots into each team evaluation', async () => {
  const app = load(fixture());
  await app.focus('damage');
  await app.change('teams', {attacker: 'a'}, 1);
  await app.change('teams', {attacker: 'b'}, 0);
  const [a, b] = app.evaluationCalls.slice(-2);
  assert.equal(a.settings.damageHero, 1);
  assert.equal(b.settings.damageHero, 0);
  assert.equal(a.result.metrics.damage, a.result.heroes[1].metrics.damage);
  assert.equal(b.result.metrics.damage, b.result.heroes[0].metrics.damage);
  assert.deepEqual(app.state().focusTeams.damage.attackers, {a: 1, b: 0});
  await app.focus('energy');
  for (const [index, call] of app.evaluationCalls.slice(-2).entries()) assertSingleAttacker(call, app.state().focusTeams.energy.attackers[index ? 'b' : 'a']);
  await app.focus('damage');
  assert.deepEqual(app.state().focusTeams.damage.attackers, {a: 1, b: 0});
});

test('copy and swap carry attacker selections with their own teams', async () => {
  const app = load(fixture()); await app.focus('damage');
  const before = app.state().focusTeams.damage;
  await app.click('swap-teams');
  const swapped = app.state().focusTeams.damage;
  assert.deepEqual(swapped.teams.a, before.teams.b);
  assert.deepEqual(swapped.teams.b, before.teams.a);
  assert.equal(swapped.attackers.a, before.attackers.b);
  assert.equal(swapped.attackers.b, before.attackers.a);
  assert.equal(swapped.names.a, before.names.b);
  await app.click('copy-team');
  let copied = app.state().focusTeams.damage;
  assert.deepEqual(copied.teams.b, copied.teams.a);
  assert.equal(copied.attackers.b, copied.attackers.a);
  await app.change('teams', {level: 'b:0'}, 777);
  copied = app.state().focusTeams.damage;
  assert.notEqual(copied.teams.a[0].level, copied.teams.b[0].level);
  assert.deepEqual(app.state().focusTeams.energy, fixture().focusTeams.energy);
});

test('removing heroes tracks the attacker and handles empty teams and new heroes', async () => {
  const app = load(fixture()); await app.focus('damage');
  await app.click('teams', {remove: 'a:0'});
  let saved = app.state().focusTeams.damage;
  assert.equal(saved.attackers.a, 1);
  assert.equal(saved.teams.a[saved.attackers.a].id, 'apprentice');
  await app.click('teams', {remove: 'a:1'});
  saved = app.state().focusTeams.damage;
  assert.equal(saved.attackers.a, 0);
  assert.equal(saved.teams.a[0].id, 'scout');
  await app.click('teams', {remove: 'a:0'});
  saved = app.state().focusTeams.damage;
  assert.deepEqual(saved.teams.a, []);
  assert.equal(saved.attackers.a, null);
  assert.equal(saved.attackers.b, 0);
  await app.click('teams', {add: 'a'});
  assert.equal(app.state().focusTeams.damage.attackers.a, 0);
});

test('team and tile suggestions receive the selected attacker for the intended team', async () => {
  const app = load(fixture()); await app.focus('damage');
  await app.click('teams', {suggestTiles: 'a'}); await app.flush();
  await app.click('teams', {suggestTiles: 'b'}); await app.flush();
  await app.click('optimize'); await app.flush();
  assert.deepEqual(app.optimizationCalls.map(call => [call.method, call.focus, call.settings.damageHero]),
    [['optimizePlacements', 'damage', 2], ['optimizePlacements', 'damage', 0], ['optimizeTeam', 'damage', 0]]);
  assert.equal(app.elements.get('alert').hidden, true);
});

test('export and import round-trip all six focus pairs including inactive attackers', async () => {
  const original = fixture(); original.focus = 'experience'; original.focusTeams.damage.attackers = {a: 1, b: 1};
  const source = load(original), exported = await source.export();
  assert.equal(source.downloads[0].name, 'hero-team-lab-setup.json');
  assert.equal(exported.version, 24);
  const target = load(); await target.import(exported);
  assert.deepEqual(target.state(), exported);
  assert.equal(target.elements.get('alert').hidden, true);
  await target.focus('damage');
  assert.deepEqual(target.state().focusTeams.damage.attackers, {a: 1, b: 1});
});

test('import validates inactive focus teams before replacing a working setup', async () => {
  for (const corrupt of [
    state => { state.focusTeams.damage.teams.a[0].id = 'unknown-hero'; },
    state => { state.focusTeams.damage.teams.a = Array.from({length: 11}, () => slot('militia')); },
    state => { state.focusTeams.damage.teams.a = Array.from({length: 4}, () => slot('militia')); },
    state => { state.focusTeams.damage.teams.a = ['militia', 'scout', 'apprentice', 'titan'].map(id => slot(id, 25, false, 'milestone')); },
    state => { delete state.focusTeams.gold; },
    state => { delete state.focusTeams.powerMageEnergy; },
    state => { state.focusTeams.powerMageEnergy.teams.b[0].id = 'unknown-hero'; },
    state => { delete state.focusTeams.damageBuffSwap; },
    state => { state.focusTeams.damageBuffSwap.teams.a[0].id = 'unknown-hero'; },
    state => { state.focusTeams.archerExperienceTag.teams.a[0].id = 'unknown-hero'; },
    state => { state.focusTeams.hunterGoldTag = null; },
    state => { delete state.immortal.teams.mage; },
    state => { state.immortal.teams.ranged.teams.a[0].id = 'unknown-hero'; },
    state => { state.immortal.teams.skill.teams.b = Array.from({length:4},()=>slot('champion')); },
    state => { state.version++; }
  ]) {
    const app = load(fixture()), before = app.state(), invalid = clone(before); corrupt(invalid);
    await app.import(invalid);
    assert.equal(app.elements.get('alert').hidden, false);
    assert.match(app.elements.get('alert').textContent, /Could not import setup/);
    assert.deepEqual(app.state(), before);
  }
});

test('missing or out-of-range attackers recover to the strongest remaining slot independently', () => {
  const initial = fixture(); initial.focus = 'damage';
  initial.focusTeams.damage.teams.a = [slot('scout', 25), slot('militia', 25)];
  initial.focusTeams.damage.teams.b = [];
  initial.focusTeams.damage.attackers = {a: 99, b: 7};
  const app = load(initial), saved = app.state().focusTeams.damage;
  assert.equal(saved.attackers.a, 1);
  assert.equal(saved.attackers.b, null);
});

test('existing version 3 setups safely default new targeting controls', () => {
  const old = fixture(); old.version = 3;
  for (const focus of focuses) {
    delete old.focusTeams[focus].chooseAttacker;
    delete old.focusTeams[focus].levelingTargets;
  }
  const app = load(old);
  for (const focus of focuses) {
    const panel = app.state().focusTeams[focus];
    assert.equal(panel.chooseAttacker, false);
    if (focus === 'experience') assert.deepEqual(panel.levelingTargets, panel.attackers);
    else assert.deepEqual(panel.levelingTargets, {a: null, b: null});
    const sourceFocus = focus === 'powerMageEnergy' ? 'energy' : focus === 'damageBuffSwap' ? 'damage' : focus;
    assert.deepEqual(panel.teams, old.focusTeams[sourceFocus].teams);
    if (!['gold', 'experience'].includes(focus)) assert.deepEqual(panel.attackers, old.focusTeams[sourceFocus].attackers);
  }
});

test('automatic attacker search changes only Team B suggestion objective and selects the resulting best attacker', async () => {
  const app = load(fixture()); await app.focus('damage');
  const original = app.state().focusTeams.damage;
  assert.equal(app.elements.get('attacker-search-option').hidden, false);
  await app.check('choose-attacker', true);
  assert.equal(app.state().focusTeams.damage.chooseAttacker, true);
  assert.deepEqual(app.state().focusTeams.damage.attackers, original.attackers, 'enabling search must not silently change the compared attacker');
  assert.equal(app.evaluationCalls.at(-1).settings.damageHero, original.attackers.b);
  await app.click('teams', {suggestTiles: 'b'}); await app.flush();
  assert.equal(app.optimizationCalls.at(-1).settings.damageHero, original.attackers.b, 'tile-only suggestions retain the selected attacker');
  app.suggest([slot('scout', 25), slot('militia', 25)]);
  await app.click('optimize'); await app.flush();
  assert.equal(app.optimizationCalls.at(-1).settings.damageHero, 'best');
  const suggested = app.state().focusTeams.damage;
  assert.equal(suggested.attackers.b, 1);
  assert.equal(suggested.teams.b[suggested.attackers.b].id, 'militia');
  assert.deepEqual(suggested.teams.a, original.teams.a);
  assert.equal(suggested.attackers.a, original.attackers.a);
  const evaluated = app.evaluationCalls.at(-1);
  assert.equal(evaluated.settings.damageHero, 1);
  assert.equal(evaluated.result.metrics.damage, evaluated.result.heroes[1].metrics.damage);
  await app.check('choose-attacker', false);
  await app.click('optimize'); await app.flush();
  assert.equal(app.optimizationCalls.at(-1).settings.damageHero, 1, 'fixed-attacker mode preserves the newly selected attacker');
  await app.focus('experience');
  assert.equal(app.elements.get('attacker-search-option').hidden, true);
});

test('without Veteran the leveler attacks and clearing selection recovers a valid leveler', async () => {
  const app = load(fixture()); await app.focus('experience');
  await app.change('teams', {levelingTarget: 'a'}, 2);
  await app.change('teams', {levelingTarget: 'b'}, 1);
  const [a, b] = app.evaluationCalls.slice(-2);
  assert.equal(a.settings.experienceHero, 2);
  assert.equal(b.settings.experienceHero, 1);
  assert.equal(a.result.metrics.experience, a.result.heroes[2].metrics.experience);
  assert.equal(b.result.metrics.experience, b.result.heroes[1].metrics.experience);
  assert.deepEqual(app.state().focusTeams.experience.levelingTargets, {a: 2, b: 1});
  assert.deepEqual(app.state().focusTeams.experience.attackers, {a: 2, b: 1});
  const expected = bestIndex(app.engine, app.state().focusTeams.experience.teams.b, app.state().settings, 'experience');
  await app.change('teams', {levelingTarget: 'b'}, '');
  assert.equal(app.state().focusTeams.experience.levelingTargets.b, expected);
  assert.equal(app.state().focusTeams.experience.attackers.b, expected);
  assertSingleAttacker(app.evaluationCalls.at(-1), expected);
  assert.doesNotMatch(app.elements.get('teams').innerHTML, /Whole team.*average XP/);
  await app.focus('energy');
  for (const [index, call] of app.evaluationCalls.slice(-2).entries()) assertSingleAttacker(call, app.state().focusTeams.energy.attackers[index ? 'b' : 'a']);
  await app.focus('experience');
  assert.deepEqual(app.state().focusTeams.experience.levelingTargets, {a: 2, b: expected});
});

test('choosing a new leveler starts at one and restores the former target’s support level', async () => {
  const app = load(fixture()); await app.focus('experience');
  const original = app.state().focusTeams.experience;
  app.elements.get('all-level').value = '4321';
  await app.change('teams', {levelingTarget: 'b'}, 'hero:titan');
  let panel = app.state().focusTeams.experience;
  assert.equal(panel.teams.b.length, original.teams.b.length + 1);
  assert.equal(panel.levelingTargets.b, 2);
  assert.deepEqual(panel.teams.b[2], slot('titan', 1));
  assert.deepEqual(panel.teams.a, original.teams.a);
  await app.change('teams', {levelingLevel: 'b'}, 750);
  panel = app.state().focusTeams.experience;
  assert.equal(panel.teams.b[2].level, 750);
  await app.change('teams', {levelingTarget: 'b'}, 'hero:titan');
  assert.deepEqual(app.state().focusTeams.experience, panel, 'choosing an existing hero must not add another copy or reset its level');
  await app.change('teams', {levelingTarget: 'b'}, 'hero:militia');
  panel = app.state().focusTeams.experience;
  assert.equal(panel.levelingTargets.b, 1);
  assert.equal(panel.teams.b.length, 3);
  assert.equal(panel.teams.b[1].level, 1);
  assert.equal(panel.teams.b[2].level, 4321);
});

test('leveling target keeps a specific recipient while all copies share level and style', async () => {
  const initial = fixture(); initial.focus = 'experience';
  initial.focusTeams.experience.teams.b = [slot('militia', 25), slot('militia', 1000)];
  const app = load(initial);
  assert.deepEqual(app.state().focusTeams.experience.teams.b.map(hero => hero.level), [25, 25]);
  await app.change('teams', {levelingTarget: 'b'}, 1);
  assert.deepEqual(app.state().focusTeams.experience.teams.b.map(hero => hero.level), [25, 25], 'changing recipient preserves progression');
  await app.change('teams', {levelingLevel: 'b'}, 1500);
  const panel = app.state().focusTeams.experience;
  assert.equal(panel.levelingTargets.b, 1);
  assert.deepEqual(panel.teams.b.map(hero => hero.level), [1500, 1500]);
  assert.equal(app.evaluationCalls.at(-1).settings.experienceHero, 1);
});

test('duplicate leveler edits, replacements, bulk support levels and persistence stay synchronized', async () => {
  const initial = fixture(), panel = initial.focusTeams.experience;
  initial.focus = 'energy';
  panel.teams.b = [slot('militia', 500), slot('militia', 15000, true), slot('scout', 7500)];
  panel.experienceOptions.b = {style:'expFactory', attacker:'self', supportLevel:15000, optimizeSupportStyles:true};
  const app = load(initial);
  assert.deepEqual(app.state().focusTeams.experience.teams.b.map(hero => hero.level), [500, 500, 7500], 'inactive XP teams normalize on import too');
  await app.focus('experience');
  await app.change('teams', {level:'b:1'}, 2500);
  await app.change('teams', {xpStyle:'b'}, 'industrialist');
  assert.deepEqual(app.state().focusTeams.experience.teams.b.map(hero => hero.level), [2500, 2500, 7500]);
  app.elements.get('all-level').value = '9000';
  await app.click('apply-level');
  assert.deepEqual(app.state().focusTeams.experience.teams.b.map(hero => hero.level), [2500, 2500, 9000]);
  assert.equal(app.evaluationCalls.at(-1).settings.experienceSupportLevel, 9000);
  await app.pickHero('b:2', 'militia');
  assert.deepEqual(app.state().focusTeams.experience.teams.b.map(hero => hero.level), [2500, 2500, 2500]);
  await app.pickHero('b:2', 'scout');
  assert.equal(app.state().focusTeams.experience.teams.b[2].level, 9000, 'a former duplicate returns to the support level');
  for (const restored of [load(app.state()), load(await app.export())]) {
    const restoredPanel = restored.state().focusTeams.experience;
    assert.deepEqual(restoredPanel.teams.b.map(hero => hero.level), [2500, 2500, 9000]);
    assert.equal(restoredPanel.experienceOptions.b.style, 'industrialist');
  }
  await app.change('teams', {levelingTarget:'b'}, 2);
  assert.deepEqual(app.state().focusTeams.experience.teams.b.map(hero => hero.level), [9000, 9000, 1], 'switching hero restores every former copy');
});

test('removing the selected duplicate preserves the remaining leveling hero and replacing it restores former copies', async () => {
  const initial = fixture(), panel = initial.focusTeams.experience;
  initial.focus = 'experience';
  panel.teams.b = [slot('militia', 1500), slot('militia', 15000), slot('scout', 8000)];
  panel.experienceOptions.b = {style:'tycoon', attacker:'self', supportLevel:15000, optimizeSupportStyles:true};
  const app = load(initial);
  await app.click('teams', {remove:'b:0'});
  let updated = app.state().focusTeams.experience;
  assert.equal(updated.levelingTargets.b, 0);
  assert.equal(updated.teams.b[0].id, 'militia');
  assert.equal(updated.teams.b[0].level, 1500);
  assert.equal(updated.experienceOptions.b.style, 'tycoon');
  await app.pickHero('b:1', 'militia');
  await app.pickHero('b:0', 'scout');
  updated = app.state().focusTeams.experience;
  assert.deepEqual(updated.teams.b.map(hero => [hero.id,hero.level]), [['scout',1],['militia',15000]]);
});

test('a new leveling hero replaces the last unlocked full-team slot and retains its tile', async () => {
  const initial = load().state(); initial.focus = 'experience';
  initial.focusTeams.experience.showTeamB = true;
  const team = initial.focusTeams.experience.teams.b;
  team.forEach((hero, index) => { hero.locked = ![2, 7].includes(index); });
  const before = clone(team), app = load(initial);
  app.elements.get('all-level').value = '600';
  await app.change('teams', {levelingTarget: 'b'}, 'hero:ninja');
  const panel = app.state().focusTeams.experience;
  assert.equal(panel.teams.b.length, 10);
  assert.equal(panel.levelingTargets.b, 7);
  assert.deepEqual(panel.teams.b[7], slot('ninja', 1, false, before[7].tile));
  const previous = initial.focusTeams.experience.levelingTargets.b;
  before[previous].level = initial.focusTeams.experience.experienceOptions.b.supportLevel;
  for (let index = 0; index < team.length; index++) if (index !== 7) assert.deepEqual(panel.teams.b[index], before[index]);
});

test('full locked teams and unknown heroes cannot be changed by a leveling target choice', async () => {
  const initial = load().state(); initial.focus = 'experience';
  initial.focusTeams.experience.showTeamB = true;
  initial.focusTeams.experience.teams.b.forEach(hero => { hero.locked = true; });
  const app = load(initial), before = app.state();
  for (const value of ['hero:ninja', 'hero:unknown-hero']) {
    await app.change('teams', {levelingTarget: 'b'}, value);
    assert.deepEqual(app.state(), before);
    assert.equal(app.elements.get('alert').hidden, false);
  }
  await app.change('teams', {levelingTarget: 'b'}, 0);
  assert.equal(app.state().focusTeams.experience.levelingTargets.b, 0, 'an already deployed locked hero can be the leveling target');
});

test('copy, swap and removal carry leveling targets without accidentally targeting a different hero', async () => {
  const initial = fixture(); initial.focus = 'experience';
  initial.focusTeams.experience.levelingTargets = {a: 2, b: 0};
  const app = load(initial), original = app.state().focusTeams.experience;
  await app.click('swap-teams');
  let panel = app.state().focusTeams.experience;
  assert.deepEqual(panel.levelingTargets, {a: 0, b: 2});
  assert.equal(panel.teams.b[panel.levelingTargets.b].id, original.teams.a[2].id);
  await app.click('copy-team');
  panel = app.state().focusTeams.experience;
  assert.deepEqual(panel.levelingTargets, {a: 0, b: 0});
  await app.change('teams', {levelingTarget: 'b'}, 1);
  await app.click('teams', {remove: 'b:0'});
  panel = app.state().focusTeams.experience;
  assert.equal(panel.levelingTargets.b, 0);
  assert.equal(panel.teams.b[0].id, 'militia');
  await app.click('teams', {remove: 'b:0'});
  assert.equal(app.state().focusTeams.experience.levelingTargets.b, null);
  await app.click('teams', {add: 'b'});
  assert.equal(app.state().focusTeams.experience.levelingTargets.b, 0, 'a nonempty team must have one attacker');
  assert.equal(app.state().focusTeams.experience.attackers.b, 0);
});

test('Experience roster and tile suggestions receive their attacker and other focuses use their own', async () => {
  const app = load(fixture()); await app.focus('experience');
  await app.change('teams', {levelingTarget: 'a'}, 2);
  await app.change('teams', {levelingTarget: 'b'}, 1);
  await app.click('teams', {suggestTiles: 'a'}); await app.flush();
  await app.click('teams', {suggestTiles: 'b'}); await app.flush();
  await app.click('optimize'); await app.flush();
  assert.deepEqual(app.optimizationCalls.map(call => [call.method, call.focus, call.settings.experienceHero]),
    [['optimizePlacements', 'experience', 2], ['optimizePlacements', 'experience', 1], ['optimizeTeam', 'experience', 1]]);
  assert.deepEqual(app.state().focusTeams.experience.levelingTargets, {a: 2, b: 1});
  await app.focus('gold');
  await app.click('optimize'); await app.flush();
  assert.equal(app.optimizationCalls.at(-1).settings.experienceHero, app.state().focusTeams.gold.attackers.b);
});

test('automatic attacker mode and leveling targets survive focus switches, reload, export and import', async () => {
  const app = load(fixture()); await app.focus('damage');
  await app.check('choose-attacker', true);
  await app.focus('experience');
  await app.change('teams', {levelingTarget: 'a'}, 1);
  await app.change('teams', {levelingTarget: 'b'}, 0);
  await app.change('teams', {levelingLevel: 'b'}, 875);
  await app.focus('energy');
  const exported = await app.export(), reloaded = load(exported), imported = load();
  await imported.import(exported);
  for (const saved of [reloaded, imported]) {
    assert.deepEqual(saved.state(), exported);
    await saved.focus('damage');
    assert.equal(saved.elements.get('choose-attacker').checked, true);
    assert.equal(saved.state().focusTeams.damage.chooseAttacker, true);
    await saved.focus('experience');
    assert.deepEqual(saved.state().focusTeams.experience.levelingTargets, {a: 1, b: 0});
    assert.equal(saved.state().focusTeams.experience.teams.b[0].level, 875);
  }
});

test('legacy missing leveling targets select a single XP attacker without changing teams', () => {
  for (const targets of [undefined, {a: 99, b: -1}, {a: '1', b: 0.5}, {a: null, b: null}]) {
    const initial = fixture(); initial.version = 4; initial.focus = 'experience';
    initial.focusTeams.experience.levelingTargets = targets;
    const app = load(initial);
    const expected = Object.fromEntries(['a','b'].map(key => [key, bestIndex(app.engine, initial.focusTeams.experience.teams[key], initial.settings, 'experience')]));
    assert.deepEqual(app.state().focusTeams.experience.levelingTargets, expected);
    assert.deepEqual(app.state().focusTeams.experience.attackers, expected);
    assert.deepEqual(app.state().focusTeams.experience.teams, initial.focusTeams.experience.teams);
  }
});

function levelingFixture() {
  const saved = fixture(), panel = saved.focusTeams.experience;
  saved.focus = 'experience';
  saved.allowed = ['militia', 'veteran'];
  for (const key of ['a','b']) panel.experienceOptions[key].optimizeSupportStyles = false;
  panel.teams.b = [slot('militia', 1), slot('veteran', 1000, true), slot('archer',0,true), slot('ballista',0,true)];
  return saved;
}

const xpProfileDefaults = {experienceSkills:true,experienceArcherBonus:13240,experienceArcherMasteryPerWave:0.65,
  experienceWave:85000,experienceArcherCoverage:100,experienceBallistaBonus:3865,experienceBallistaMasteryPerStack:6.5,
  experienceBallistaStacks:100,experienceVeteranSuperChance:149.2,experienceVeteranShareChance:365.5,
  experienceVeteranSuperAmountPerStack:16.26,experienceVeteranStacks:100};

function xpTileFixture(shared=false) {
  const saved=levelingFixture();
  saved.settings.mapId = 'snowFort';
  saved.settings.experienceSkills=shared;
  const panel=saved.focusTeams.experience;
  panel.teams.b=[slot('militia',1,true),slot('veteran',shared?1000:0,true),slot('archer',0,true),slot('ballista',0,true)];
  panel.teams.a=clone(panel.teams.b);
  panel.attackers={a:0,b:0}; panel.levelingTargets={a:0,b:0};
  panel.experienceOptions={a:{style:'none',attacker:shared?1:'self',supportLevel:15000, optimizeSupportStyles:true},b:{style:'none',attacker:shared?1:'self',supportLevel:15000, optimizeSupportStyles:true}};
  return saved;
}

test('every Experience slot offers the XP tile and one occupied tile boosts the killer once', async () => {
  const app=load(xpTileFixture()), result=()=>app.evaluationCalls.at(-1).result;
  const baseline=result().metrics.experience;
  await app.change('teams',{tile:'b:0'},'experience');
  assert.equal(app.state().focusTeams.experience.teams.b[0].tile,'experience');
  assert.ok(Math.abs(result().metrics.experience/baseline-1.2)<1e-12);
  assert.equal(result().experiencePlan.attackerTileFactor,1.2);
  assert.match(app.elements.get('teams').innerHTML,/XP \+20%/);
  const selectors=[...app.elements.get('teams').innerHTML.matchAll(/<select class="tile-select"[^>]*data-tile="([^"]+)"[^>]*>(.*?)<\/select>/g)];
  assert.equal(selectors.length,8);
  for (const [,key,html] of selectors) assert.ok(html.includes('value="experience"'),key);
  const before=app.state(); await app.change('teams',{tile:'b:1'},'experience');
  assert.deepEqual(app.state(),before); assert.match(app.elements.get('alert').textContent,/one XP tile/i);
  await app.focus('gold'); const goldBefore=app.state();
  await app.change('teams',{tile:'b:0'},'experience');
  assert.deepEqual(app.state(),goldBefore);
  assert.ok(!app.elements.get('teams').innerHTML.includes('value="experience"'));
  assert.equal(app.elements.get('experience-placement-comparison').hidden,true);
  await app.focus('experience'); await app.change('map-choice',null,'none');
  assert.equal(result().metrics.experience,baseline);
  assert.equal(app.state().focusTeams.experience.teams.b[0].tile,'experience');
  assert.match(app.elements.get('experience-placement-comparison').innerHTML,/Choose a map/);
});

test('Veteran shares the tiled killer’s XP and the placement comparison applies only to the chosen team', async () => {
  const shared=load(xpTileFixture(true)), baseline=shared.evaluationCalls.at(-1).result.metrics.experience;
  await shared.change('teams',{tile:'b:0'},'experience');
  assert.equal(shared.evaluationCalls.at(-1).result.metrics.experience,baseline);
  assert.equal(shared.evaluationCalls.at(-1).result.experiencePlan.attackerTileFactor,1);
  await shared.change('teams',{tile:'b:0'},'normal');
  await shared.change('teams',{tile:'b:1'},'experience');
  assert.ok(Math.abs(shared.evaluationCalls.at(-1).result.metrics.experience/baseline-1.2)<1e-12);
  assert.equal(shared.evaluationCalls.at(-1).result.experiencePlan.attackerTileFactor,1.2);
  assert.match(shared.elements.get('experience-placement-comparison').innerHTML,/Attacker slot 2/i);
  const alternate=xpTileFixture(true);
  alternate.settings.experienceVeteranSuperChance=0;
  alternate.settings.experienceVeteranSuperAmountPerStack=0;
  const app=load(alternate), before=app.state().focusTeams.experience;
  const table=app.elements.get('experience-placement-comparison');
  for (const key of ['a','b']) for (const tile of ['normal','experience','milestone','synergy','skill']) assert.ok(table.innerHTML.includes(`data-xp-placement="${key}:${tile}"`));
  assert.match(table.innerHTML,/data-xp-tile-swap="b"/);
  await app.click('experience-placement-comparison',{xpTileSwap:'b'});
  const after=app.state().focusTeams.experience;
  assert.equal(after.teams.b[1].tile,'experience');
  assert.equal(after.teams.b[0].tile,'normal');
  assert.deepEqual(after.teams.a,before.teams.a);
  assert.deepEqual(after.teams.b.map(({id,level,locked})=>({id,level,locked})),before.teams.b.map(({id,level,locked})=>({id,level,locked})));
  assert.deepEqual(after.experienceOptions,before.experienceOptions);
  assert.deepEqual(after.levelingTargets,before.levelingTargets);
});

test('the XP tile stays in its slot through save, copy, swap, leveler changes and hero replacement', async () => {
  const app=load(xpTileFixture());
  await app.change('teams',{tile:'a:0'},'experience'); await app.click('copy-team');
  await app.click('swap-teams');
  const exported=await app.export(), imported=load(); await imported.import(exported);
  assert.equal(exported.version, 24);
  for (const restored of [load(exported),imported]) for (const key of ['a','b']) assert.equal(restored.state().focusTeams.experience.teams[key][0].tile,'experience');
  await app.change('teams',{levelingTarget:'b'},'1');
  assert.equal(app.state().focusTeams.experience.teams.b[0].tile,'experience');
  assert.equal(app.state().focusTeams.experience.teams.b[1].tile,'normal');
  await app.change('teams',{tile:'b:0'},'normal');
  await app.change('teams',{tile:'b:1'},'experience');
  await app.pickHero('b:1','scout');
  assert.equal(app.state().focusTeams.experience.teams.b[1].tile,'experience');
  const duplicate=xpTileFixture(); duplicate.focusTeams.experience.teams.b.push(slot('militia',1));
  const copies=load(duplicate); await copies.change('teams',{tile:'b:0'},'experience');
  await copies.change('teams',{levelingTarget:'b'},'4');
  assert.equal(copies.state().focusTeams.experience.teams.b[0].tile,'experience');
  assert.equal(copies.state().focusTeams.experience.teams.b[4].tile,'normal');
});

test('XP tile imports preserve a support placement and reject duplicate and inactive-focus placements', async () => {
  const app=load(xpTileFixture()), before=app.state();
  before.focusTeams.experience.teams.b[1].tile='experience';
  await app.import(before);
  assert.deepEqual(app.state(),before);
  assert.equal(load(await app.export()).state().focusTeams.experience.teams.b[1].tile,'experience');
  const mutations=[
    state=>{state.focusTeams.experience.teams.b[0].tile='experience';state.focusTeams.experience.teams.b[1].tile='experience';},
    state=>{state.focusTeams.gold.teams.a[0].tile='experience';},
    state=>{state.immortal.teams.skill.teams.b[0].tile='experience';}
  ];
  for (const mutate of mutations) {
    const invalid=clone(before); mutate(invalid); await app.import(invalid);
    assert.deepEqual(app.state(),before); assert.equal(app.elements.get('alert').hidden,false);
    assert.match(app.elements.get('alert').textContent,/XP/);
  }
  const old=clone(before);old.version=16;delete old.settings.experienceTile;
  const migrated=load(old).state();
  assert.equal(migrated.version, 24);assert.equal(migrated.settings.experienceTile,20);
  assert.deepEqual(migrated.focusTeams,old.focusTeams);assert.deepEqual(migrated.immortal.teams,old.immortal.teams);
});

test('version 18 adds support-style search without changing current saved lineups', async () => {
  const old=levelingFixture();old.version=17;
  for(const key of ['a','b']) delete old.focusTeams.experience.experienceOptions[key].optimizeSupportStyles;
  const app=load(old),state=app.state();
  assert.equal(state.version, 24);
  assert.deepEqual(state.focusTeams.experience.teams,old.focusTeams.experience.teams);
  for(const key of ['a','b']) assert.equal(state.focusTeams.experience.experienceOptions[key].optimizeSupportStyles,true);
  assert.ok(state.focusTeams.experience.teams.b.every(slot=>!slot.combatStyle));
  assert.match(app.elements.get('teams').innerHTML,/data-xp-optimize-support-styles="b"/);
  assert.match(app.elements.get('teams').innerHTML,/Locks preserve hero and level/);
});

test('manual support styles synchronize duplicate heroes and enforce the lowest copy unlock level', async () => {
  const saved=xpTileFixture();saved.settings.grandMaster=true;
  saved.focusTeams.experience.teams.b=[slot('militia',1),slot('archer',15000,true),slot('archer',15000,true),slot('ballista',15000),slot('veteran',15000)];
  const app=load(saved),team=()=>app.state().focusTeams.experience.teams.b;
  assert.equal(app.evaluationCalls.at(-1).result.style.count,4);
  await app.change('teams',{xpSupportStyle:'b:1'},'magnate');
  assert.deepEqual(team().filter(slot=>slot.id==='archer').map(slot=>slot.combatStyle),['magnate','magnate']);
  assert.equal(app.evaluationCalls.at(-1).result.style.count,2);
  assert.match(app.elements.get('teams').innerHTML,/2 Magnate/);
  await app.change('teams',{level:'b:2'},3999);
  assert.ok(team().filter(slot=>slot.id==='archer').every(slot=>!slot.combatStyle));
  const before=app.state();await app.change('teams',{xpSupportStyle:'b:1'},'magnate');
  assert.deepEqual(app.state(),before);assert.match(app.elements.get('alert').textContent,/not unlocked on every copy/);
  await app.change('teams',{xpSupportStyle:'b:1'},'tycoon');
  assert.ok(team().filter(slot=>slot.id==='archer').every(slot=>slot.combatStyle==='tycoon'));
  await app.pickHero('b:1','scout');
  assert.equal(team()[1].combatStyle,undefined);assert.equal(team()[2].combatStyle,'tycoon');
  await app.pickHero('b:1','archer');
  assert.equal(team()[1].combatStyle,'tycoon');
  await app.change('teams',{xpSupportStyle:'b:1'},'');
  assert.ok(team().filter(slot=>slot.id==='archer').every(slot=>!slot.combatStyle));
});

test('support style choices and per-team search preference persist and reach each XP search', async () => {
  const saved=xpTileFixture();saved.focusTeams.experience.teams.b[1].level=15000;
  const app=load(saved);
  await app.change('teams',{xpSupportStyle:'b:1'},'magnate');
  await app.check('teams',false,{xpOptimizeSupportStyles:'b'});
  for(const action of ['team','tiles']) {
    if(action==='team') await app.click('optimize');else await app.click('teams',{suggestTiles:'b'});
    await app.flush(); const call=app.optimizationCalls.at(-1);
    assert.equal(call.settings.experienceOptimizeSupportStyles,false);assert.equal(call.team[1].combatStyle,'magnate');
  }
  const before=app.state();
  assert.equal(before.focusTeams.experience.experienceOptions.a.optimizeSupportStyles,true);
  assert.equal(before.focusTeams.experience.experienceOptions.b.optimizeSupportStyles,false);
  const exported=await app.export(),imported=load();await imported.import(exported);
  for(const restored of [load(exported),imported]) assert.deepEqual(restored.state(),exported);
  await app.change('teams',{levelingTarget:'b'},'1');
  assert.equal(app.state().focusTeams.experience.teams.b[1].combatStyle,'magnate','leveler keeps dormant support assignment');
  assert.equal(app.state().focusTeams.experience.experienceOptions.b.optimizeSupportStyles,false);
  await app.change('teams',{levelingTarget:'b'},'0');
  assert.equal(app.state().focusTeams.experience.teams.b[1].combatStyle,'magnate');
  await app.click('swap-teams');
  assert.equal(app.state().focusTeams.experience.teams.a[1].combatStyle,'magnate');
  assert.equal(app.state().focusTeams.experience.experienceOptions.a.optimizeSupportStyles,false);
  await app.click('copy-team');
  assert.deepEqual(app.state().focusTeams.experience.experienceOptions.a,app.state().focusTeams.experience.experienceOptions.b);
  await app.focus('gold');assert.ok(!app.elements.get('teams').innerHTML.includes('data-xp-support-style'));
});

test('support-style imports reject conflicting copies normalize unlocks and clear non-XP metadata', async () => {
  const app=load(xpTileFixture()),before=app.state(),conflict=clone(before);
  conflict.focusTeams.experience.teams.b[2]={...slot('archer',15000),combatStyle:'tycoon'};
  conflict.focusTeams.experience.teams.b.push({...slot('archer',15000),combatStyle:'magnate'});
  await app.import(conflict);assert.deepEqual(app.state(),before);assert.match(app.elements.get('alert').textContent,/share a support combat style/);
  const valid=clone(before);valid.focusTeams.experience.teams.b[2]={...slot('archer',3999),combatStyle:'magnate'};
  valid.focusTeams.experience.teams.b[1]={...slot('veteran',15000),combatStyle:'tycoon'};
  valid.focusTeams.experience.teams.b.push(slot('veteran',15000));
  valid.focusTeams.gold.teams.a[0].combatStyle='magnate';
  valid.immortal.teams.skill.teams.b[0].combatStyle='magnate';
  await app.import(valid);const result=app.state();
  assert.equal(result.focusTeams.experience.teams.b[2].combatStyle,undefined);
  assert.ok(result.focusTeams.experience.teams.b.filter(slot=>slot.id==='veteran').every(slot=>slot.combatStyle==='tycoon'));
  assert.equal(result.focusTeams.gold.teams.a[0].combatStyle,undefined);
  assert.equal(result.immortal.teams.skill.teams.b[0].combatStyle,undefined);
});

test('new and older setups default to lineup Skill Power and keep editable captures available', () => {
  const app = load();
  for (const [key,value] of Object.entries(xpProfileDefaults)) assert.equal(app.state().settings[key], value, key);
  assert.match(app.elements.get('xp-skill-fields').innerHTML, /experienceWave/);
  assert.match(app.elements.get('xp-skill-fields').innerHTML, /value="85000"/);
  assert.equal(app.elements.get('xp-skills').checked, true);
  assert.equal(app.state().settings.experienceSkillPowerMode, 'lineup');
  const old = fixture(); old.version = 15;
  delete old.settings.experienceSkillPowerMode;
  for (const key of Object.keys(xpProfileDefaults)) delete old.settings[key];
  const upgraded = load(old).state();
  assert.equal(upgraded.version, 24);
  for (const [key,value] of Object.entries(xpProfileDefaults)) assert.equal(upgraded.settings[key], value, key);
  assert.equal(upgraded.settings.experienceSkillPowerMode, 'lineup');
  assert.deepEqual(upgraded.focusTeams, old.focusTeams);
  assert.deepEqual(upgraded.immortal.teams, old.immortal.teams);
});

test('Trainee and mastery defaults apply to new and older setups and respect a zero reset chance', async () => {
  const defaults={experienceTrainee:true,experienceInstantSpellChance:20,experienceTraineeDuration:45,experienceTraineeCooldown:47,
    experienceTraineeOverlap:false,experienceScaleMastery:true,experienceUseRunLevel:true};
  const old=levelingFixture();
  for(const key of Object.keys(defaults)) delete old.settings[key];
  const fresh=load(), restored=load(old);
  for(const app of [fresh,restored]) {
    const {settings}=app.state();
    for(const [key,value] of Object.entries(defaults)) assert.equal(settings[key],value,key);
    assert.equal(Number(app.elements.get('xp-instant-spell-chance').value),20);
    assert.equal(app.elements.get('xp-trainee').checked,true);
    assert.equal(app.elements.get('xp-scale-mastery').checked,true);
    assert.equal(app.elements.get('xp-use-run-level').checked,true);
    assert.match(app.elements.get('xp-trainee-gap').textContent,/47 s/);
  }
  await restored.check('xp-trainee-overlap',true);
  assert.match(restored.elements.get('xp-trainee-gap').textContent,/2 s/);
  await restored.change('xp-trainee-duration',null,50);
  assert.match(restored.elements.get('xp-trainee-gap').textContent,/0 s/);
  await restored.change('xp-instant-spell-chance',null,110);
  assert.equal(restored.state().settings.experienceInstantSpellChance,100);
  await restored.change('xp-instant-spell-chance',null,0);
  await restored.change('xp-trainee-duration',null,'');
  const reloaded=load(restored.state());
  assert.equal(reloaded.state().settings.experienceInstantSpellChance,0);
  assert.equal(reloaded.state().settings.experienceTraineeDuration,45);
});

test('Tycoon Veterans at rank 1250 share one account spell bonus and each replace one Grand Master', async () => {
  const saved=load().state(), panel=saved.focusTeams.experience;
  saved.focus='experience';
  saved.settings.defaultMilestoneLevel=5;
  panel.showTeamB=panel.teamAReady=true;
  panel.attackers.b=panel.levelingTargets.b=0;
  Object.assign(panel.experienceOptions.b,{style:'tycoon',supportLevel:15000});
  for(const copies of [1,2,3]) {
    const supports=['archer','ballista','wizard','templar','viking','ranger','forester','scout','ranger'];
    panel.teams.b=[slot('veteran',1250), ...supports.map((id,i)=>i<10-copies?slot(id,15000):slot('veteran',1250))];
    const app=load(saved), plan=()=>app.evaluationCalls.at(-1).result.experiencePlan;
    assert.equal(plan().recipientCopies,copies);
    assert.equal(plan().grandMasterCount,10-copies);
    assert.equal(plan().masteryScale,1.05**(-copies));
    assert.equal(plan().trainee.chance,[0.58,0.90,1][copies-1]);
    assert.match(app.elements.get('teams').innerHTML,/20% account/);
    await app.check('xp-use-run-level',false);
    assert.equal(plan().trainee.chance,0.20);
    await app.check('xp-scale-mastery',false);
    assert.equal(plan().masteryScale,1);
  }
});

test('Veteran switch summary, payout comparison and minimized route retain the legal copy choices', async () => {
  const saved=levelingFixture(), panel=saved.focusTeams.experience;
  Object.assign(saved.settings,{experienceTrainee:true,experienceUseRunLevel:true,experienceScaleMastery:true,
    experienceSkillPowerMode:'lineup',experienceReference:null,defaultMilestoneLevel:5});
  panel.teams.b=[slot('veteran',1250),slot('archer',15000,true),slot('ballista',15000,true),
    slot('militia',15000),slot('militia',15000)];
  panel.levelingTargets.b=0;
  panel.experienceOptions.b.supportLevel=15000;
  const app=load(saved), switches=app.elements.get('xp-veteran-switches'), results=app.elements.get('xp-plan-results');
  await app.click('xp-plan-build'); await app.flush();
  assert.equal(switches.hidden,false);
  assert.match(switches.innerHTML,/Rank 1–/);
  assert.match(switches.innerHTML,/–4,500/);
  assert.equal((switches.innerHTML.match(/aria-current="step"/g)||[]).length,1);
  for (const minimize of [false,true]) {
    if (minimize) await app.check('xp-minimize-changes',true);
    await app.click('xp-plan-results',{xpCompare:'0'});
    assert.match(results.innerHTML,/Veteran copies at rank /);
    assert.match(results.innerHTML,/Mastery power/);
    assert.match(results.innerHTML,/Tier payout with Trainee/);
    for (const copies of [1,2,3]) assert.ok(results.innerHTML.includes('<th scope="row">'+copies+'× Veteran</th>'));
  }
  await app.change('xp-instant-spell-chance',null,0);
  assert.equal(switches.hidden,true);
});

test('Trainee settings invalidate plans, remain independent of XP skills and survive setup exchange', async () => {
  const app=load(levelingFixture());
  const result=()=>app.evaluationCalls.at(-1).result;
  await app.click('xp-plan-build'); await app.flush();
  assert.match(app.elements.get('xp-plan-results').innerHTML,/data-xp-apply/);
  await app.check('xp-trainee',true);
  assert.equal(app.elements.get('xp-plan-results').innerHTML,'');
  await app.check('xp-skills',false);
  await app.change('xp-instant-spell-chance',null,17.5);
  await app.change('xp-trainee-duration',null,40);
  await app.change('xp-trainee-cooldown',null,50);
  const before=result().metrics.experience;
  await app.check('xp-trainee-overlap',true);
  assert.ok(result().metrics.experience>before);
  assert.equal(app.elements.get('xp-trainee-fields').hidden,false);
  await app.check('xp-scale-mastery',true);
  await app.check('xp-use-run-level',true);
  const expected={experienceSkills:false,experienceTrainee:true,experienceTraineeOverlap:true,experienceInstantSpellChance:17.5,
    experienceTraineeDuration:40,experienceTraineeCooldown:50,experienceScaleMastery:true,experienceUseRunLevel:true};
  await app.click('teams',{suggestTiles:'b'}); await app.flush();
  const exported=await app.export(), imported=load(); await imported.import(exported);
  for(const settings of [app.optimizationCalls.at(-1).settings,imported.state().settings,load(exported).state().settings]){
    for(const [key,value] of Object.entries(expected)) assert.equal(settings[key],value,key);
  }
  await app.check('xp-trainee',false);
  assert.equal(app.elements.get('xp-trainee-fields').hidden,true);
  assert.equal(app.state().settings.experienceInstantSpellChance,17.5);
  assert.equal(app.state().settings.experienceScaleMastery,true);
});

test('XP profile edits persist globally and reach current-level team and tile suggestions', async () => {
  const app = load(levelingFixture());
  const edits = {experienceArcherBonus:12000,experienceArcherMasteryPerWave:0.5,experienceWave:12345,experienceArcherCoverage:75,
    experienceBallistaBonus:3000,experienceBallistaMasteryPerStack:4.5,experienceBallistaStacks:68,
    experienceVeteranSuperChance:125,experienceVeteranShareChance:50,experienceVeteranSuperAmountPerStack:15,experienceVeteranStacks:80};
  for (const [key,value] of Object.entries(edits)) await app.change('xp-skill-fields', {xpSkillField:key}, value);
  assert.equal(Number(app.elements.get('xp-veteran-stacks').value), 80);
  for (const control of ['tile','team']) {
    if (control === 'tile') await app.click('teams', {suggestTiles:'b'}); else await app.click('optimize');
    await app.flush();
    for (const [key,value] of Object.entries(edits)) assert.equal(app.optimizationCalls.at(-1).settings[key], value);
    assert.deepEqual(app.optimizationCalls.at(-1).settings.requiredHeroes, experienceRequired);
  }
  await app.focus('gold');
  assert.match(app.elements.get('xp-skill-fields').innerHTML, /value="12345"/);
  await app.focus('experience');
  await app.check('xp-skills', false);
  assert.equal(app.evaluationCalls.at(-1).result.experiencePlan.attackerIndex, 0, 'disabling XP skills also disables EXP Share');
  assert.deepEqual(app.evaluationCalls.at(-1).settings.requiredHeroes, experienceRequired);
  const exported = await app.export(), imported = load(); await imported.import(exported);
  for (const restored of [load(exported),imported]) {
    assert.equal(restored.state().settings.experienceSkills, false);
    for (const [key,value] of Object.entries(edits)) assert.equal(restored.state().settings[key], value);
  }
});

test('XP contribution summary identifies one ability copy and leaves duplicates as supports', async () => {
  const initial = levelingFixture(); Object.assign(initial.settings,xpProfileDefaults,{mapId:'snowFort'});
  initial.focusTeams.experience.teams.b = [slot('militia',1),slot('archer'),slot('archer',15000,false,'skill'),
    slot('ballista'),slot('ballista',15000,false,'skill'),slot('veteran'),slot('veteran',15000,false,'skill')];
  const app = load(initial), text = app.elements.get('xp-skill-summary').textContent;
  for (const [name,index] of [['Archer',3],['Ballista',5],['Veteran',7]]) {
    assert.ok(text.includes(`${name} (ability: slot ${index})`));
    assert.equal((text.match(new RegExp(name + ' \\(ability:', 'g')) || []).length, 1);
  }
  assert.match(app.elements.get('universal-required-roster').textContent, /Each named XP ability applies once.*every leveling copy in range/);
  assert.equal(app.evaluationCalls.at(-1).result.experienceSkills.skills.length, 3);
  await app.check('xp-skills', false);
  assert.match(app.elements.get('xp-skill-summary').textContent, /XP skills are disabled/);
  assert.equal(app.evaluationCalls.at(-1).result.experienceSkills.skills.length, 0);
});

test('XP settings, pinned choices and both suggestion controls use the selected boss attacker', async () => {
  const app = load(levelingFixture());
  const result = () => app.evaluationCalls.at(-1).result;
  const plan = () => result().experiencePlan;
  assert.deepEqual([plan().styleId, plan().attackerIndex, plan().shared], ['none', 1, true]);
  assert.match(app.elements.get('teams').innerHTML, /Receives XP from Veteran/);

  await app.change('teams', {xpStyle: 'b'}, 'industrialist');
  assert.equal(app.state().focusTeams.experience.experienceOptions.b.style, 'auto', 'a locked style cannot be selected');
  await app.change('teams', {levelingLevel: 'b'}, 2500);
  await app.change('teams', {xpStyle: 'b'}, 'industrialist');
  await app.change('teams', {xpAttacker: 'b'}, 'self');
  const self = result().metrics.experience;
  assert.deepEqual([plan().styleId, plan().attackerIndex, plan().shared], ['industrialist', 0, false]);
  await app.change('teams', {xpAttacker: 'b'}, 1);
  assert.equal(plan().shared, true);
  assert.equal(result().metrics.experience, result().heroes[1].metrics.experience);
  assert.ok(result().metrics.experience < self, 'the support does not inherit Industrialist’s personal factors');
  await app.change('xp-veteran-stacks', null, 3);
  await app.change('xp-rank-base', null, '6.98T');
  for (const control of ['tiles', 'team']) {
    if (control === 'tiles') await app.click('teams', {suggestTiles: 'b'}); else await app.click('optimize');
    await app.flush();
    const call = app.optimizationCalls.at(-1);
    assert.equal(call.focus, 'experience');
    assert.equal(call.settings.experienceLeveler, 0);
    assert.equal(call.settings.experienceAttacker, 1);
    assert.equal(call.settings.experienceStyle, 'industrialist');
    assert.equal(call.settings.experienceBaseRankXp, 6.98e12);
    assert.equal(call.settings.experienceVeteranStacks, 3);
  }
  const exported = await app.export(), imported = load();
  await imported.import(exported);
  for (const restored of [load(exported), imported]) {
    assert.deepEqual(restored.state(), exported);
    const p = restored.evaluationCalls.at(-1).result.experiencePlan;
    assert.deepEqual([p.levelerIndex, p.attackerIndex, p.styleId, p.shared], [0, 1, 'industrialist', true]);
  }
  await app.change('teams', {levelingLevel: 'b'}, 249);
  assert.equal(plan().styleId, 'none');
  assert.equal(app.state().focusTeams.experience.experienceOptions.b.style, 'auto');
  app.elements.get('all-level').value = '7500';
  await app.click('apply-level');
  assert.deepEqual(app.state().focusTeams.experience.teams.b.map(s => s.level), [249, 7500, 7500, 7500]);
});

test('old Exp Factory picks reset at level 250 and the editor enforces Commander at 300 and Exp Factory at 500', async () => {
  const saved = levelingFixture(), panel = saved.focusTeams.experience;
  panel.teams.b[0].level = 250;
  panel.experienceOptions.b.style = 'expFactory';
  const app = load(saved);
  const style = () => app.state().focusTeams.experience.experienceOptions.b.style;
  assert.equal(style(), 'auto');
  assert.equal(app.evaluationCalls.at(-1).result.experiencePlan.styleId, 'none');
  await app.change('teams', {levelingLevel:'b'}, 299);
  await app.change('teams', {xpStyle:'b'}, 'commander');
  assert.equal(style(), 'auto');
  await app.change('teams', {levelingLevel:'b'}, 300);
  await app.change('teams', {xpStyle:'b'}, 'commander');
  assert.equal(style(), 'commander');
  await app.change('teams', {levelingLevel:'b'}, 499);
  await app.change('teams', {xpStyle:'b'}, 'expFactory');
  assert.equal(style(), 'commander');
  await app.change('teams', {levelingLevel:'b'}, 500);
  await app.change('teams', {xpStyle:'b'}, 'expFactory');
  assert.equal(style(), 'expFactory');
  await app.change('teams', {levelingLevel:'b'}, 499);
  assert.equal(style(), 'auto');
});

test('Magnate unlocks at 4000 and pinned styles persist in exported setups', async () => {
  const app=load(levelingFixture()), option=()=>app.elements.get('teams').innerHTML.match(/data-xp-style="b"[^>]*>(.*?)<\/select>/)[1].match(/<option value="magnate"([^>]*)>/)?.[1];
  await app.change('teams',{levelingLevel:'b'},3999);
  assert.ok(option()?.includes('disabled'));
  await app.change('teams',{xpStyle:'b'},'magnate');
  assert.equal(app.state().focusTeams.experience.experienceOptions.b.style,'auto');
  await app.change('teams',{levelingLevel:'b'},4000);
  assert.ok(option()!==undefined && !option().includes('disabled'));
  await app.change('teams',{xpStyle:'b'},'magnate');
  assert.equal(app.evaluationCalls.at(-1).result.experiencePlan.styleId,'magnate');
  for (const action of ['team','tile']) {
    if(action==='team') await app.click('optimize'); else await app.click('teams',{suggestTiles:'b'});
    await app.flush(); assert.equal(app.optimizationCalls.at(-1).settings.experienceStyle,'magnate');
  }
  const exported=await app.export(),imported=load();await imported.import(exported);
  assert.equal(exported.version, 24);
  for(const restored of [load(exported),imported]) {
    assert.equal(restored.state().focusTeams.experience.experienceOptions.b.style,'magnate');
    assert.equal(restored.evaluationCalls.at(-1).result.experiencePlan.styleId,'magnate');
  }
  await app.change('teams',{levelingLevel:'a'},4000);await app.change('teams',{xpStyle:'a'},'magnate');
  await app.check('focus-only',false);
  assert.match(app.elements.get('detail-content').innerHTML,/<td>Energy Income Multiplier<\/td>/);
  await app.change('teams',{levelingLevel:'b'},3999);
  assert.equal(app.state().focusTeams.experience.experienceOptions.b.style,'auto');
  const underleveled=clone(exported);underleveled.focusTeams.experience.teams.b[0].level=3999;
  assert.equal(load(underleveled).state().focusTeams.experience.experienceOptions.b.style,'auto');
});

test('the leveling plan renders and applies a Magnate recommendation beginning at 4000', async () => {
  const saved=levelingFixture();saved.focusTeams.experience.teams.b[1].level=15000;
  const app=load(saved),initial=app.state(),panel=initial.focusTeams.experience;
  const settings={...initial.settings,experienceLeveler:0};
  assert.ok(app.engine.experienceRanges(panel.teams.b,settings).some(range=>range.from===4000 && range.to===4500));
  // Isolate plan rendering/application from optimizer quality, covered by engine tests.
  app.engine.suggestExperienceRange=(raw,config,allowed,level)=>{
    const range=app.engine.experienceRanges(raw,config).find(range=>range.from===level);
    const team=clone(raw);team[config.experienceLeveler].level=level;
    const style=level>=4000?'magnate':'none';
    if (level>=4000) team[1].combatStyle='magnate';
    const evaluated=app.engine.evaluate(team,{...config,experienceStyle:style,experienceAttacker:'self'});
    return {...range,team,style,attackerIndex:config.experienceLeveler,experiencePlan:evaluated.experiencePlan,score:evaluated.metrics.experience,evaluated:1};
  };
  await app.click('xp-plan-build');await app.flush();
  const table=app.elements.get('xp-plan-results').innerHTML;
  assert.match(table,/4,000–4,500/);assert.match(table,/Magnate/);
  assert.deepEqual(app.state(),initial);
  await app.click('xp-plan-results',{xpApply:'1'});
  const after=app.state().focusTeams.experience;
  assert.equal(after.teams.b[0].level,4000);
  assert.equal(after.experienceOptions.b.style,'magnate');
  assert.equal(after.teams.b[1].combatStyle,'magnate');
  assert.deepEqual(after.teams.a,panel.teams.a);
  assert.equal(app.evaluationCalls.at(-1).result.experiencePlan.styleId,'magnate');
});

test('v11 imports keep the selected leveler and current level and introduce automatic XP choices', async () => {
  const old = levelingFixture();
  old.version = 11;
  old.focusTeams.experience.teams.b[0].level = 1499;
  delete old.focusTeams.experience.experienceOptions;
  delete old.settings.experienceBaseRankXp;
  delete old.settings.experienceVeteranStacks;
  const imported = load();
  await imported.import(old);
  for (const restored of [load(old), imported]) {
    const state = restored.state(), panel = state.focusTeams.experience;
    assert.equal(state.version, 24);
    assert.deepEqual(panel.teams, old.focusTeams.experience.teams);
    assert.deepEqual(panel.levelingTargets, old.focusTeams.experience.levelingTargets);
    assert.deepEqual(panel.experienceOptions.b, {style: 'auto', attacker: 'best', supportLevel: 1499, optimizeSupportStyles:true});
    assert.equal(state.settings.experienceBaseRankXp, 100);
    assert.equal(state.settings.experienceVeteranStacks, 100);
  }
});

test('Experience defaults and old default saves use captured account totals while manual overrides remain explicit', async () => {
  const app = load(); await app.focus('experience');
  const reference = app.state().settings.experienceReference;
  assert.deepEqual([reference.rankBonus, reference.superChance, reference.ultraChance], [66000000, 260, 450]);
  assert.match(reference.label, /Wizard|Viking/);
  assert.equal(app.elements.get('xp-reference-mode').value, 'reference');
  assert.equal(app.elements.get('xp-rank-base').disabled, true);
  assert.match(app.elements.get('xp-reference-context').textContent, /Super 260% \(overflow ×9\)/);
  assert.match(app.elements.get('xp-reference-context').textContent, /Ultra 450% \(overflow ×18\.5\)/);
  assert.match(app.elements.get('xp-reference-warning').textContent, /Ultra: modeled team/);
  assert.match(app.elements.get('xp-reference-warning').textContent, /check support levels, upgrades and skill settings/);
  for (const base of [undefined, 100, 66000000]) {
    const old = fixture(); old.version = 13;
    delete old.settings.experienceReference;
    if (base === undefined) delete old.settings.experienceBaseRankXp; else old.settings.experienceBaseRankXp = base;
    const migrated = load(old).state();
    assert.equal(migrated.version, 24);
    assert.equal(!!migrated.settings.experienceReference, base !== 66000000);
    assert.deepEqual(migrated.focusTeams, old.focusTeams);
  }
  const explicit = fixture(); explicit.version = 13; explicit.settings.experienceReference = null;
  assert.equal(load(explicit).state().settings.experienceReference, null);
  await app.change('xp-reference-mode', null, 'manual');
  await app.change('xp-rank-base', null, '6.98T');
  const exported = await app.export();
  assert.equal(load(exported).state().settings.experienceReference, null);
  assert.equal(load(exported).state().settings.experienceBaseRankXp, 6.98e12);
});

test('capturing displayed XP totals preserves the measured team and routes the account reference to every XP search', async () => {
  const app = load(levelingFixture());
  await app.change('xp-reference-mode', null, 'reference');
  await app.change('xp-reference-rank', null, '+66,000,000');
  await app.change('xp-reference-super', null, '350');
  await app.change('xp-reference-ultra', null, '325');
  await app.change('teams', {levelingLevel:'b'}, 1500);
  await app.change('teams', {xpStyle:'b'}, 'expFactory');
  await app.change('teams', {xpAttacker:'b'}, 'self');
  await app.check('xp-reference-all-gm', false);
  await app.click('xp-reference-b');
  const captured = app.state().settings.experienceReference;
  assert.match(captured.label, /Team B/);
  assert.equal(captured.styleId, 'expFactory');
  assert.equal(captured.attackerIndex, 0);
  assert.deepEqual([captured.rankBonus,captured.superChance,captured.ultraChance], [66000000,350,325]);
  assert.deepEqual(captured.team, app.state().focusTeams.experience.teams.b);
  assert.ok(Number.isFinite(captured.rankFlat) && Number.isFinite(captured.modeledSuperChance));
  await app.change('teams', {levelingLevel:'b'}, 2500);
  assert.deepEqual(app.state().settings.experienceReference, captured, 'changing the candidate does not move the recorded baseline');
  for (const control of ['tiles', 'team']) {
    if (control === 'tiles') await app.click('teams', {suggestTiles:'b'}); else await app.click('optimize');
    await app.flush();
    assert.deepEqual(app.optimizationCalls.at(-1).settings.experienceReference, captured);
  }
  const rangeSettings = [], suggestRange = app.engine.suggestExperienceRange;
  app.engine.suggestExperienceRange = (team, settings, ...rest) => {
    rangeSettings.push(clone(settings));
    return suggestRange(team, settings, ...rest);
  };
  await app.click('xp-plan-build'); await app.flush();
  assert.ok(rangeSettings.length > 1);
  for (const settings of rangeSettings) assert.deepEqual(settings.experienceReference, captured);
  await app.click('xp-plan-results', {xpCompare:'0'});
  assert.match(app.elements.get('xp-plan-results').innerHTML, /Total Super \/ Ultra \/ Divine EXP chance/);
  assert.match(app.elements.get('xp-plan-results').innerHTML, /Super \/ Ultra \/ Divine overflow/);
  const exported = await app.export(), imported = load(); await imported.import(exported);
  for (const restored of [load(exported), imported]) assert.deepEqual(restored.state().settings.experienceReference, captured);
  await app.click('xp-reference-a');
  assert.match(app.state().settings.experienceReference.label, /Team A/);
  assert.deepEqual(app.state().settings.experienceReference.team, app.state().focusTeams.experience.teams.a);
});

test('XP reference edits reject invalid totals and malformed imported captures without replacing the working setup', async () => {
  const app = load(); await app.focus('experience');
  const reference = app.state().settings.experienceReference;
  for (const [id, value] of [['xp-reference-rank','nope'], ['xp-reference-super',-1], ['xp-reference-ultra','Infinity']]) {
    await app.change(id, null, value);
    assert.deepEqual(app.state().settings.experienceReference, reference);
    assert.equal(app.elements.get('alert').hidden, false);
  }
  const invalid = app.state(); invalid.settings.experienceReference = {rankBonus:66000000};
  const before = app.state(); await app.import(invalid);
  assert.deepEqual(app.state(), before);
  assert.match(app.elements.get('alert').textContent, /reference is invalid/);
});

test('a below-cap XP capture shows the nested rolls and probability-weighted boss payout', async () => {
  const app = load(xpTileFixture(false));
  await app.change('xp-reference-mode', null, 'reference');
  await app.change('xp-reference-super', null, 50);
  await app.change('xp-reference-ultra', null, 50);
  await app.check('xp-reference-all-gm', false);
  await app.click('xp-reference-b');
  const capture = app.state().settings.experienceReference;
  await app.click('xp-plan-build');
  await app.flush();
  await app.click('xp-plan-results', {xpCompare:'0'});
  const payouts = app.elements.get('xp-plan-results').innerHTML.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  assert.match(payouts, /Total Super \/ Ultra \/ Divine EXP chance 50% \/ 50%/);
  assert.match(payouts, /Super \/ Ultra \/ Divine overflow ×1 \/ ×1/);
  assert.match(payouts, /Normal \/ Super only \/ Ultra only \/ Divine 50% \/ 25% \/ 25% \/ 0%/);
  // (0.5 × 1 + 0.25 × 3 + 0.25 × 9) / 9, then ×1.20 for the killer’s tile.
  const tierFactor = Number(payouts.match(/Expected tier payout ×([\d.]+)/)?.[1]);
  assert.ok(Math.abs(tierFactor - 3.5 / 9) < 1e-7);
  assert.match(payouts, /XP received per boss 0\.47/);
  assert.deepEqual(app.state().settings.experienceReference, capture);
});

test('reported pre-team Gold and Damage chance defaults migrate once and keep independent references', async () => {
  const app = load(), references = app.state().settings.chanceReferences;
  assert.deepEqual(references.gold.totals, [50,50,0]);
  assert.deepEqual(references.damage.totals, [135,109,48,0]);
  assert.deepEqual(references.damageBuffSwap.totals, [135,109,48,0]);
  for (const ref of Object.values(references)) {
    assert.equal(ref.mode, 'preTeam'); assert.equal(ref.extraOverflow, 0);
    assert.ok(ref.contributions.every(value => value === 0));
  }
  const old = fixture(); old.version = 14;
  assert.deepEqual(load(old).state().settings.chanceReferences, references);
  const custom = fixture(); custom.version = 14;
  custom.settings.chanceReferences.gold = {mode:'preTeam',totals:[222,333],contributions:[0,0],extraOverflow:25,label:'Custom'};
  assert.deepEqual(load(custom).state().settings.chanceReferences.gold, {
    ...custom.settings.chanceReferences.gold, totals:[222,333,0], contributions:[0,0,0],
    normalAmount:1,superAmount:1,ultraAmount:1,divineAmount:1
  });
  assert.equal(load(fixture()).state().settings.chanceReferences.gold, null, 'an explicit v15 assumed-mode choice persists');
  await app.focus('gold');
  assert.equal(app.elements.get('chance-reference').hidden, false);
  assert.equal(app.elements.get('chance-reference-mode').value, 'preTeam');
  assert.equal(app.elements.get('chance-reference-super').value, '50');
  assert.equal(app.elements.get('chance-reference-crit-field').hidden, true);
  await app.focus('damage');
  assert.equal(app.elements.get('chance-reference-crit').value, '135');
  assert.equal(app.elements.get('chance-reference-crit-field').hidden, false);
  await app.focus('experience'); assert.equal(app.elements.get('chance-reference').hidden, true);
});

test('a Mac preferences file opens the same account preview and applies the same upgrades as a Windows export', async () => {
  const samples = require('./fixtures/mac-playerprefs.json');
  const mac = load(), windows = load();
  const before = mac.state();
  await mac.openGameSaveFile(Buffer.from(samples.binaryString, 'base64'), 'com.Swell-Games.IdleHeroTD.PLIST');
  assert.equal(mac.elements.get('gold-save-import').hidden, false);
  assert.deepEqual(mac.state(), before);
  await mac.click('game-save-account-apply');
  assert.equal(mac.elements.get('game-save-result').hidden, false);
  assert.ok(Object.keys(mac.state().settings.heroRanks).length > 0);
  await windows.openGameSaveFile(registryExport(samples.account));
  await windows.click('game-save-account-apply');
  assert.deepEqual(mac.state(), windows.state());
  const imported = mac.state();
  await mac.openGameSaveFile(Buffer.from('bplist00broken'), 'damaged.plist');
  assert.equal(mac.elements.get('gold-save-import').hidden, true);
  assert.equal(mac.elements.get('alert').hidden, false);
  assert.deepEqual(mac.state(), imported);
});

test('importing account stats works without a Snow Fort preset and feeds existing teams, suggestions and XP rankings', async () => {
  const initial = fixture();
  initial.focus = 'damage';
  initial.settings.milestoneRunLevel=15000;
  Object.assign(initial.supportRanking,{xpMode:'team',xpClimbCycle:'nextEligible',xpClimbLevelMode:'suggest',xpClimbSupportLevel:9000});
  initial.settings.experienceReference = load().state().settings.experienceReference;
  const app = load(initial);
  const before = app.state();
  const prefabs = Array(28).fill(null);
  prefabs[27] = {rank:3200, numCards:2, ascensionLevel:2, ascMilestoneBonus:3, rankSkillPower:4,
    rankSkillPower2:1, rankSuperGoldChance:6, rankUltraGoldChance:2, rankSuperExpChance:3,
    rankSuperExpAmount:4, rankKillExp:3, rankKillExp2:5, rankBossExp:1, skillMasteryTotalCompletions:5,
    rankAttSpeed:4, rankCritChance:3, rankSuperCritChance:2, rankUltraCritChance:1};
  const save = {listHeroDataPrefabs:prefabs, supTechLevelMilestones:4, prestigeSkillPower:9,
    techCritChance:16, researchCritChance:5, tournSuperCritChance:12, runeUltraCritChance:5,
    statHighestWave:26000, map2Slots_milestoneBonus:4, map2Slots_synergyBonus:3, map2Slots_skillPowerPct:7,
    prestigeBonusExpChance:1, tournBonusExpChance:4, ultimusUltraExpChance:2, ticketUltraExpChance:3,
    runeUltraExpChance:5, lbIconMastery6:true, researchBonusExpAmt:10, ultimusUltraExpAmount:4, researchKillExp:37,
    runeMasterSkillPowerPct:12, spellHeroSkillPower:6, prestigeBonusGoldChance:15, prestigeUltraGoldChance:4};
  const file = registryExport(save);
  await app.openGameSaveFile(file);
  assert.equal(app.elements.get('gold-save-import').hidden, false);
  await app.click('gold-save-cancel');
  assert.deepEqual(app.state(), before);
  await app.openGameSaveFile(file);
  await app.click('game-save-account-apply');
  const imported = app.state();
  assert.equal(imported.focus, 'damage');
  assert.deepEqual(imported.focusTeams, before.focusTeams);
  assert.deepEqual(imported.immortal.teams, before.immortal.teams);
  assert.equal(imported.immortal.config.heroSpeedRanks.archer,4);
  assert.deepEqual(imported.immortal.config.heroCritRanks.archer,{normal:3,super:2,ultra:1});
  assert.deepEqual(imported.settings.damageCritRanks.archer,{normal:3,super:2,ultra:1});
  const damageReference={critChance:21,superChance:12,ultraChance:3,divineChance:0};
  for (const focus of ['damage','damageBuffSwap']) {
    assert.deepEqual(imported.settings.chanceReferences[focus].totals,[21,12,3,0]);
  }
  assert.deepEqual(imported.supportRanking.damageReference,damageReference);
  assert.equal(Number(app.elements.get('support-ultra-crit-chance').value),3);
  assert.deepEqual(imported.allowed, before.allowed);
  assert.equal(before.supportRanking.xpAssumeReduction, true);
  assert.equal(imported.supportRanking.xpAssumeReduction, false);
  assert.equal(imported.settings.milestoneScale, 1.2);
  assert.deepEqual(imported.settings.heroCopies, {archer:2});
  assert.deepEqual(imported.settings.accountMapTiles, {milestoneTilePercent:8, synergyTilePercent:3, skillTilePercent:14});
  assert.deepEqual(imported.settings.heroRanks, {archer:3200});
  assert.deepEqual(imported.settings.heroAscensionCounts, {archer:2});
  assert.equal(imported.settings.heroAscensions.archer.milestoneLevel, 3);
  assert.deepEqual(imported.settings.chanceReferences.gold.totals, [15,4,0]);
  assert.deepEqual(imported.settings.goldGameProfile.heroChances.archer, [6,2]);
  assert.equal(imported.settings.experienceReference, null);
  const experience = {superChance:5, ultraChance:13, superAmount:1.5, ultraAmount:1.4,divineChance:0,divineAmount:1,
    heroAttributes:{archer:{superChance:3,superAmount:4,rankFlat:3,rankProgressive:5,bossExp:1}}};
  assert.deepEqual(imported.settings.accountExperience, experience);
  assert.equal(imported.settings.experienceBaseRankXp,137);
  const skillPower = {accountFlat:9, runePercent:12, spellLevel:6, heroAttributes:{archer:{primary:4,secondary:1}}};
  assert.deepEqual(imported.settings.experienceSkillPowerProfile, skillPower);
  assert.deepEqual(imported.settings.experienceMasteryCompletions, {archer:5});
  assert.equal(app.evaluationCalls.at(-1).settings.milestoneScale, 1.2);
  await app.click('optimize-a'); await app.flush();
  assert.equal(app.optimizationCalls.at(-1).settings.heroAscensions.archer.milestoneLevel, 3);
  await app.focus('gold');
  await app.click('optimize-a'); await app.flush();
  assert.deepEqual(app.optimizationCalls.at(-1).settings.goldGameProfile.heroChances.archer, [6,2]);
  const reopened = load(await app.export());
  assert.deepEqual(reopened.state().supportRanking.damageReference,damageReference);
  assert.deepEqual(reopened.state().settings.damageCritRanks.archer,{normal:3,super:2,ultra:1});
  assert.deepEqual(reopened.state().settings.chanceReferences.damageBuffSwap.totals,[21,12,3,0]);
  await reopened.focus('experience'); await settleRankings();
  const climb = reopened.xpClimbCalls.at(-1);
  assert.equal(climb.options.costMode,'standard');
  assert.equal(climb.options.levelMode,'permanent');
  assert.equal(climb.options.addedHeroLevel,15000);
  assert.deepEqual(climb.settings.accountExperience, experience);
  assert.equal(climb.settings.experienceReference, null);
  assert.deepEqual(climb.settings.experienceSkillPowerProfile, skillPower);
  assert.equal(climb.settings.assumeAllSynergyReductions, false);
  assert.deepEqual(climb.settings.heroAscensionCounts, {archer:2});
  assert.deepEqual(climb.settings.heroCopies, {archer:2});
  await reopened.click('optimize-a'); await reopened.flush();
  assert.deepEqual(reopened.optimizationCalls.at(-1).settings.experienceMasteryCompletions, {archer:5});

  const nextAccount = {listHeroDataPrefabs:[{rank:1, numCards:0, ascensionLevel:0}],
    map1PresetNames:['Unsupported style'],
    map1Preset1HeroData:[{heroId:0, placementNum:0, level:8, combatStyle:999}]};
  const beforeReplacement = reopened.state().focusTeams;
  await reopened.openGameSaveFile(registryExport(nextAccount));
  assert.equal(reopened.elements.get('gold-save-apply').disabled, true);
  await reopened.click('game-save-account-apply'); await settleRankings();
  assert.deepEqual(reopened.state().focusTeams, beforeReplacement);
  assert.deepEqual(reopened.state().settings.heroRanks, {militia:1});
  assert.deepEqual(reopened.state().settings.heroAscensionCounts, {militia:0});
  assert.deepEqual(reopened.state().settings.chanceReferences.gold.totals, [0,0,0]);
  assert.deepEqual(reopened.state().settings.chanceReferences.damage.totals,[0,0,0,0]);
  assert.deepEqual(reopened.state().supportRanking.damageReference,{critChance:0,superChance:0,ultraChance:0,divineChance:0});
  assert.equal(reopened.state().settings.damageCritRanks.archer,undefined);
  assert.deepEqual(reopened.state().settings.goldGameProfile.heroChances, {militia:[0,0]});
  assert.deepEqual(reopened.state().settings.accountMapTiles, {milestoneTilePercent:0, synergyTilePercent:0, skillTilePercent:0});
  const refreshed = reopened.xpClimbCalls.at(-1).settings;
  assert.deepEqual(refreshed.accountExperience, {superChance:0,ultraChance:0,superAmount:1,ultraAmount:1,divineChance:0,divineAmount:1,
    heroAttributes:{militia:{superChance:0,superAmount:0,rankFlat:0,rankProgressive:0,bossExp:0}}});
  assert.deepEqual(refreshed.heroRanks, {militia:1});
  assert.deepEqual(refreshed.heroCopies, {militia:0});
  assert.deepEqual(refreshed.experienceSkillPowerProfile, {accountFlat:0,runePercent:0,spellLevel:0,heroAttributes:{}});
  assert.deepEqual(refreshed.experienceMasteryCompletions, {});
});

test('Divine account stats and permanent upgrades feed all focuses, respect edits and survive a setup export', async () => {
  const app = load();
  const save = {listHeroDataPrefabs:[{rank:5000, numCards:3, ascensionLevel:1,rankSuperEnergyAmount:8,
    rankCritDmg:6, rankSuperCritDmg:4, rankUltraCritDmg:3, rankSuperGoldAmount:7, rankUltraGoldAmount:8}],
    prestigeEnergyIncome:789,
    tournMilestoneBonus:5, prestigeSynergyBonus:5,
    researchDivineCritChance:11, prestigeDivineCritDmg:3,
    techDivineGoldChance:12, ticketDivineGoldAmount:4,
    gemsDivineExpChance:13, supTechDivineExpAmount:5,
    ultimusDivineEnergyChance:14, ultimusDivineEnergyAmt:6};
  await app.openGameSaveFile(registryExport(save));
  await app.click('game-save-account-apply');
  const {settings, immortal, supportRanking} = app.state();
  assert.equal(settings.tournamentMilestoneBonus, 15);
  assert.equal(settings.prestigeSynergyBonus, 10);
  assert.equal(settings.baseEnergy, 790);
  assert.deepEqual(settings.damageCritAmounts.militia, {normal:1.3, super:1.4, ultra:1.3});
  assert.equal(settings.goldGameProfile.heroAmounts.militia.super, 1.7);
  assert.equal(settings.goldGameProfile.heroAmounts.militia.ultra, 1.8);
  assert.match(app.elements.get('detail-content').innerHTML, /Hero attributes/);
  assert.equal(settings.accountEnergy.divineChance, 14);
  assert.equal(settings.accountEnergy.divineAmount, 1.6);
  assert.equal(settings.accountExperience.divineChance, 13);
  assert.equal(settings.accountExperience.divineAmount, 1.5);
  assert.equal(immortal.config.baseDivineChance, 11);
  assert.equal(immortal.config.baseDivineAmount, 1.3);
  assert.equal(supportRanking.damageReference.divineChance, 11);
  assert.equal(supportRanking.xpReference.divineChance, 13);
  for (const focus of ['damage', 'damageBuffSwap', 'gold']) {
    assert.equal(settings.chanceReferences[focus].totals.at(-1), focus === 'gold' ? 12 : 11);
    assert.equal(settings.chanceReferences[focus].divineAmount, focus === 'gold' ? 1.4 : 1.3);
  }
  await app.change('account-divineChance', null, 25);
  await app.change('account-divineAmount', null, 1.75);
  await app.focus('powerMageEnergy');
  assert.equal(Number(app.elements.get('account-divineChance').value), 25);
  assert.match(app.elements.get('wave-energy-report').innerHTML, /Divine Energy chance/);
  await app.focus('experience');
  assert.equal(Number(app.elements.get('account-divineChance').value), 13);
  await app.change('account-divineChance', null, 23);
  await app.change('xp-reference-mode', null, 'reference');
  await app.change('xp-reference-divine', null, 85);
  await app.click('xp-reference-a');
  await app.focus('gold');
  assert.match(app.elements.get('gold-mimic-results').innerHTML, /Divine payout index/);
  await app.change('chance-reference-divine', null, 42);
  await app.change('chance-divineAmount', null, 2.5);
  await app.click('chance-reference-apply');
  await app.focus('damage');
  assert.equal(Number(app.elements.get('chance-reference-divine').value), 11);
  await app.change('chance-reference-divine', null, 99);
  await app.click('chance-reference-apply');
  const restored = load(await app.export()).state().settings;
  assert.deepEqual(restored.damageCritAmounts, settings.damageCritAmounts);
  assert.deepEqual(restored.goldGameProfile.heroAmounts, settings.goldGameProfile.heroAmounts);
  assert.equal(restored.baseEnergy, settings.baseEnergy);
  assert.equal(restored.accountEnergy.divineAmount, 1.75);
  assert.equal(restored.accountEnergy.heroAttributes.militia.superAmount, 8);
  assert.equal(restored.accountExperience.divineChance, 23);
  assert.equal(restored.experienceReference.divineChance, 85);
  assert.equal(restored.chanceReferences.gold.totals.at(-1), 42);
  assert.equal(restored.chanceReferences.gold.divineAmount, 2.5);
  assert.equal(restored.chanceReferences.damage.totals.at(-1), 99);
  assert.equal(restored.chanceReferences.damage.divineAmount, 1.3);
  assert.equal(restored.chanceReferences.damageBuffSwap.totals.at(-1), 11);
});

test('a registry import populates Gold A and keeps the recalculated chances across reload and export', async () => {
  const app = load();
  await app.focus('gold');
  const initial = app.state();
  const ids = ['rogue','hunter','sovereign','rogue','elementalist','rogue','crusader','paladin','sorcerer','paladin'];
  const team = ids.map(id => slot(id, 16000));
  team[6].tile = 'experience';
  const preset = {name:'GoldPush', team, attackerIndex:6, heroChances:{crusader:[10,10], scout:[0,0]}, heroAmounts:{crusader:{super:1.7,ultra:1.8}}};
  const skillPower = {accountFlat:7, runePercent:3, spellLevel:1, heroAttributes:{}};
  const data = {presets:[{name:'Other', team:[], unsupportedReason:'Unsupported style'}, preset],
    astralTiles:{milestoneTilePercent:20,synergyTilePercent:10,skillTilePercent:20,goldKillGoldTile:1250,damageTile:200,experienceTile:8},
    accountGold:{superChance:45, ultraChance:48}, heroAscensions:{rogue:{milestoneLevel:5}},
    accountExperience:{superChance:7,ultraChance:0,superAmount:1,ultraAmount:1,heroAttributes:{}},
    heroChances:{crusader:[3,3]}, heroAmounts:{crusader:{super:1.1,ultra:1.3}}, experienceSkillPowerProfile:skillPower,
    heroAscensionCounts:{rogue:2}, heroRanks:{rogue:5000},
    settings:{milestoneScale:1.875}, milestoneTilePercent:20, synergyTilePercent:10, skillTilePercent:20};
  await app.openGameSave(data);
  assert.equal(app.elements.get('gold-save-preset').value, '1');
  assert.equal(app.elements.get('gold-save-import').hidden, false);
  await app.click('gold-save-cancel');
  assert.deepEqual(app.state(), initial);
  await app.openGameSave(data);
  await app.click('gold-save-apply');
  const saved = await app.export();
  assert.equal(saved.focus, 'gold');
  assert.equal(saved.focusTeams.gold.attackers.a, 6);
  assert.equal(saved.focusTeams.gold.names.a, 'GoldPush');
  assert.deepEqual(saved.settings.heroAscensionCounts,{rogue:2});
  assert.deepEqual(saved.settings.heroRanks,{rogue:5000});
  assert.deepEqual(saved.focusTeams.gold.teams.b, initial.focusTeams.gold.teams.b);
  assert.deepEqual(saved.settings.chanceReferences.gold.totals, [45,48,0]);
  assert.deepEqual(saved.settings.goldGameProfile.heroChances.crusader, [10,10]);
  assert.equal(saved.settings.goldGameProfile.heroAmounts.crusader.super, 1.7);
  assert.equal(saved.settings.goldGameProfile.heroAmounts.crusader.ultra, 1.8);
  assert.deepEqual(saved.settings.experienceSkillPowerProfile, skillPower);
  const report = instance => instance.elements.get('chance-reference-report').innerHTML;
  assert.match(report(app), /data-chance-total-1="a" title="82">82%/);
  const reopened = load(saved);
  assert.equal(reopened.state().focusTeams.gold.teams.a[6].tile, 'experience');
  assert.match(report(reopened), /data-chance-total-1="a" title="82">82%/);
  await reopened.change('map-choice',null,'astral');
  assert.match(report(reopened), /data-chance-total-1="a" title="120">120%/);
  assert.equal(reopened.elements.get('gold-kill-tile').value,1250);
  await reopened.change('map-choice',null,'snowFort');
  assert.equal(reopened.elements.get('gold-kill-tile').value,2475);
  await reopened.change('tournament-milestone', null, 0);
  await reopened.change('prestige-synergy', null, 0);
  assert.match(report(reopened), /data-chance-total-1="a" title="79">79%/);
});

test('chance inputs keep zero totals, separate caps and reference-specific extra spillover', async () => {
  const initial = fixture(); initial.focus = 'gold'; initial.settings.baseOverflow = 200;
  initial.settings.goldSkills = initial.settings.damageSkills = initial.settings.damageSupportSkills = false;
  for (const focus of ['gold','damage']) {
    initial.focusTeams[focus].teams = {a:[slot('archer',0)],b:[slot('archer',0)]};
    initial.focusTeams[focus].attackers = {a:0,b:0};
  }
  const app = load(initial);
  await app.change('chance-reference-mode', null, 'preTeam');
  assert.equal(app.state().settings.chanceReferences.gold, null, 'pending inputs do not invent a baseline');
  await app.change('chance-reference-super', null, 0);
  await app.change('chance-reference-ultra', null, 0);
  await app.change('chance-reference-extra', null, 25);
  await app.click('chance-reference-apply');
  let call = app.evaluationCalls.at(-1);
  assert.ok(Math.abs(call.result.heroes[0].overflow.gold - 1.25) < 1e-10, 'the shared +200% does not add again');
  assert.match(app.elements.get('chance-reference-report').innerHTML, /data-chance-total-0="b" title="0"/);
  assert.match(app.elements.get('chance-reference-report').innerHTML, /Expected tier payout/);
  assert.deepEqual(app.state().settings.chanceReferences.gold.totals, [0,0,0]);
  await app.focus('damage');
  await app.change('chance-reference-mode', null, 'preTeam');
  for (const [id,value] of [['crit',135],['super',109],['ultra',48]]) await app.change('chance-reference-' + id, null, value);
  await app.click('chance-reference-apply');
  call = app.evaluationCalls.at(-1);
  assert.ok(Math.abs(call.result.heroes[0].overflow.damage - 2.75 * 1.45) < 1e-10, 'independent spillover on 35 and 9 excess points');
  assert.match(app.elements.get('chance-reference-report').innerHTML, /data-chance-excess="b" title="44"/);
  assert.deepEqual(app.state().settings.chanceReferences.gold.totals, [0,0,0]);
  assert.equal(app.state().settings.chanceReferences.gold.extraOverflow, 25);
  await app.change('chance-reference-mode', null, 'legacy');
  assert.equal(app.state().settings.chanceReferences.damage, null);
  assert.match(app.elements.get('chance-reference-context').textContent, /100% through Ultra and 0% Divine/);
  assert.equal(app.evaluationCalls.at(-1).result.heroes[0].overflow.damage, 3);
});

test('recorded chance captures freeze contributions and persist separately for Gold, Damage and Buff swap', async () => {
  const initial = fixture(); initial.focus = 'gold';
  initial.focusTeams.gold.teams.b = ['hunter','rogue','sovereign','crusader'].map(id => slot(id));
  initial.focusTeams.gold.attackers.b = 3;
  const app = load(initial), captures = {};
  for (const [focus,totals] of [['gold',[600,700,80]],['damage',[140,160,190,45]],['damageBuffSwap',[240,260,290,70]]]) {
    await app.focus(focus);
    if (focus === 'damage') await app.change('damage-roll-percent', null, 70);
    await app.change('chance-reference-mode', null, 'recorded');
    const ids = focus === 'gold' ? ['super','ultra','divine'] : ['crit','super','ultra','divine'];
    for (let i=0;i<ids.length;i++) await app.change('chance-reference-' + ids[i], null, totals[i]);
    await app.click('chance-reference-b');
    captures[focus] = app.state().settings.chanceReferences[focus];
    assert.equal(captures[focus].mode, 'recorded');
    assert.deepEqual(captures[focus].totals, totals);
    assert.deepEqual(captures[focus].team, app.state().focusTeams[focus].teams.b);
    assert.equal(captures[focus].attackerIndex, app.state().focusTeams[focus].attackers.b);
    assert.equal(captures[focus].captureSettings.damageRollPercent, focus === 'damage' ? 70 : undefined);
    if (focus !== 'gold') assert.equal(captures[focus].captureSettings.damageSupportMode, focus === 'damage' ? 'all' : 'debuffs');
    await app.change('teams', {level:'b:0'}, 1234);
    assert.deepEqual(app.state().settings.chanceReferences[focus], captures[focus]);
    await app.click('teams', {suggestTiles:'b'}); await app.flush();
    assert.deepEqual(app.optimizationCalls.at(-1).settings.chanceReferences[focus], captures[focus]);
  }
  await app.focus('gold'); await app.click('optimize'); await app.flush();
  assert.deepEqual(app.optimizationCalls.at(-1).settings.chanceReferences.gold, captures.gold);
  const exported = await app.export(), imported = load(); await imported.import(exported);
  for (const restored of [load(exported), imported]) assert.deepEqual(restored.state().settings.chanceReferences, captures);
  await app.change('chance-reference-super', null, 650); await app.click('chance-reference-apply');
  const edited = app.state().settings.chanceReferences.gold;
  assert.deepEqual(edited.team, captures.gold.team);
  assert.deepEqual(edited.contributions, captures.gold.contributions);
  assert.deepEqual(edited.totals, [650,700,80]);
});

test('chance reference inputs and imports reject missing or malformed captures without changing applied values', async () => {
  const app = load(fixture()); await app.focus('gold');
  await app.change('chance-reference-mode', null, 'preTeam');
  await app.click('chance-reference-apply');
  assert.match(app.elements.get('alert').textContent, /Enter every chance/);
  assert.equal(app.state().settings.chanceReferences.gold, null);
  await app.change('chance-reference-super', null, -1);
  await app.change('chance-reference-ultra', null, 200);
  await app.click('chance-reference-apply');
  assert.equal(app.state().settings.chanceReferences.gold, null);
  const before = app.state(), invalid = clone(before);
  invalid.settings.chanceReferences.damageBuffSwap = {mode:'recorded',totals:[135,109,48]};
  await app.import(invalid);
  assert.deepEqual(app.state(), before);
  assert.match(app.elements.get('alert').textContent, /chance reference is invalid/);
});

test('drafting another chance mode keeps the active baseline and best attacker until apply or capture', async () => {
  const initial = fixture(); initial.focus = 'damage';
  initial.settings.chanceReferences.damage = {mode:'preTeam',totals:[135,109,48],contributions:[0,0,0],extraOverflow:0,label:'Before heroes'};
  initial.focusTeams.damage.teams.b = [slot('praetorian'),slot('deadeye')];
  initial.focusTeams.damage.attackers.b = null;
  const app = load(initial), before = app.state(), baseline = before.settings.chanceReferences.damage;
  const score = app.evaluationCalls.at(-1).result.metrics.damage;
  const best = bestIndex(app.engine,before.focusTeams.damage.teams.b,before.settings,'damage');
  assert.equal(before.focusTeams.damage.attackers.b, best);
  await app.change('chance-reference-mode', null, 'recorded');
  assert.deepEqual(app.state().settings.chanceReferences.damage, baseline);
  assert.equal(app.evaluationCalls.at(-1).result.metrics.damage, score);
  assert.match(app.elements.get('chance-reference-context').textContent, /Current pre-team reference remains active/);
  for (const [id,value] of [['crit',200],['super',250],['ultra',300]]) await app.change('chance-reference-' + id, null, value);
  await app.focus('gold'); await app.focus('damage');
  assert.equal(app.elements.get('chance-reference-crit').value, '200', 'draft survives focus changes');
  assert.deepEqual(app.state().settings.chanceReferences.damage, baseline);
  assert.equal(app.evaluationCalls.at(-1).result.metrics.damage, score);
  await app.click('chance-reference-b');
  const captured = app.state().settings.chanceReferences.damage;
  assert.equal(captured.mode, 'recorded'); assert.equal(captured.attackerIndex, best);
  assert.deepEqual(captured.totals, [200,250,300,0]);
  await app.change('chance-reference-mode', null, 'preTeam');
  assert.deepEqual(app.state().settings.chanceReferences.damage, captured);
  assert.match(app.elements.get('chance-reference-context').textContent, /Current recorded team reference remains active/);
  await app.click('chance-reference-apply');
  assert.equal(app.state().settings.chanceReferences.damage.mode, 'preTeam');
  assert.deepEqual(app.state().settings.chanceReferences.damage.contributions, [0,0,0,0]);
});

test('XP can capture all heroes on Grand Master without changing the leveling plan combat style', async () => {
  const app = load(levelingFixture());
  await app.change('xp-reference-mode', null, 'reference');
  await app.change('teams', {levelingLevel:'b'}, 1500);
  await app.change('teams', {xpStyle:'b'}, 'expFactory');
  await app.check('xp-reference-all-gm', true);
  const before = app.state().focusTeams.experience.experienceOptions.b;
  await app.click('xp-reference-b');
  const reference = app.state().settings.experienceReference;
  assert.equal(reference.styleId, 'grandMaster');
  assert.equal(reference.grandMasterCount, app.state().focusTeams.experience.teams.b.length);
  assert.deepEqual(app.state().focusTeams.experience.experienceOptions.b, before);
  assert.equal(app.evaluationCalls.at(-1).result.experiencePlan.styleId, 'expFactory');
  assert.equal(load(await app.export()).state().settings.experienceReference.styleId, 'grandMaster');
});

test('only the original default XP capture upgrades to the confirmed Archer 5000 ten-GM context', () => {
  const seed = load(), initial = fixture(); initial.version = 14;
  const team = [['viking','normal'],['archer','normal'],['wizard','synergy'],['veteran','skill'],
    ['ranger','milestone'],['ballista','milestone'],['ballista','milestone'],['veteran','synergy'],
    ['templar','normal'],['veteran','synergy']].map(([id,tile]) => slot(id,id === 'archer' ? 1500 : 15000,false,tile));
  const original = clone(seed.engine.captureExperienceReference(team,
    {defaultMilestoneLevel:5,heroSynergyDefault:25,heroSynergyCrusader:25,requirementReduction:1,experienceLeveler:1,experienceAttacker:'self',experienceStyle:'expFactory',synergyEvent:true,experienceVeteranSuperChance:106.2,experienceVeteranShareChance:258,experienceVeteranSuperAmountPerStack:16.3},
    {rankBonus:66000000,superChance:300,ultraChance:300},
    'Archer 1,500 + Wizard/Viking · supports 15,000 · Exp Factory · event on · Veteran 100 stacks'));
  Object.assign(original, {rankFlat:153.4326273210939, modeledSuperChance:220.01931970234375,
    modeledUltraChance:448.81474860039094});
  initial.settings.experienceReference = original;
  const upgraded = load(initial).state().settings.experienceReference;
  assert.equal(upgraded.styleId, 'grandMaster');
  assert.deepEqual([upgraded.superChance,upgraded.ultraChance], [260,450]);
  initial.settings.experienceReference = {...original,rankBonus:66000001};
  assert.deepEqual(load(initial).state().settings.experienceReference, initial.settings.experienceReference);
});

test('Damage chance report applies the cap separately to the selected Dice roll and mastery maximum', async () => {
  const initial = fixture(); initial.focus = 'damage';
  Object.assign(initial.settings,{damageSkills:true,damageSupportSkills:false,damageDicemasterCritMin:0,damageDicemasterCritMax:200,
    damageDicemasterSuperCritMin:0,damageDicemasterSuperCritMax:0,damageDicemasterUltraCritMin:0,damageDicemasterUltraCritMax:0,damageDicemasterMaxRollChance:25});
  initial.settings.chanceReferences.damage = {mode:'preTeam',totals:[0,0,0],contributions:[0,0,0],extraOverflow:0,label:'Zero baseline'};
  initial.focusTeams.damage.teams = {a:[slot('dicemaster',0)],b:[slot('dicemaster',0)]};
  initial.focusTeams.damage.attackers = {a:0,b:0};
  const app = load(initial);
  const report = app.elements.get('chance-reference-report');
  assert.equal(app.evaluationCalls.at(-1).result.heroes[0].overflow.damage, 2.25);
  assert.match(report.innerHTML, /data-chance-factor="b" title="2.25"/);
  assert.match(report.innerHTML, /data-chance-excess="b" title="25"/);
  await app.change('damage-roll-percent', null, 75);
  assert.equal(app.evaluationCalls.at(-1).result.heroes[0].overflow.damage, 4.125);
  assert.match(report.innerHTML, /data-chance-factor="b" title="4.125"/);
  assert.match(report.innerHTML, /data-chance-excess="b" title="62.5"/);
});

test('a fixed Veteran attacker and fixed leveler permit a suggestion with no optional supports', async () => {
  const initial = levelingFixture();
  initial.focusTeams.experience.teams.b[1].locked = false;
  const app = load(initial);
  await app.change('teams', {xpAttacker: 'b'}, 1);
  await app.click('roster-none');
  await app.click('optimize'); await app.flush();
  assert.equal(app.elements.get('alert').hidden, true);
  const call = app.optimizationCalls.at(-1);
  assert.equal(call.method, 'optimizeTeam');
  assert.deepEqual(call.allowed, []);
  assert.equal(call.settings.experienceLeveler, 0);
  assert.equal(call.settings.experienceAttacker, 1);
  assert.deepEqual(app.state().focusTeams.experience.teams.b, initial.focusTeams.experience.teams.b);
});

test('the route groups score-only changes and applies a recommendation outside the current levels at its start', async () => {
  const app = load(levelingFixture());
  await app.change('teams', {xpStyle: 'b'}, 'none');
  await app.change('teams', {xpAttacker: 'b'}, 'self');
  const initial = app.state(), panel = initial.focusTeams.experience, leveler = panel.levelingTargets.b;
  const config = {...initial.settings, experienceLeveler: leveler};
  const ranges = app.engine.experienceRanges(panel.teams.b, config);
  assert.equal(ranges[0].from,1,'the Team B leveling plan includes ranks below the account comparison');
  assert.equal(ranges.at(-1).to,4500);
  const expected = app.engine.suggestExperienceRange(panel.teams.b, config, initial.allowed, 2500);
  await app.click('xp-plan-build');
  await app.flush();
  const table = app.elements.get('xp-plan-results').innerHTML;
  assert.deepEqual(app.state(), initial, 'previewing the route leaves the teams as configured');
  assert.ok(ranges.length > 3, 'this fixture has internal unlocks without a new action');
  assert.equal((table.match(/data-xp-apply=/g) || []).length, 3);
  for (const span of ['1–499','500–2,499','2,500–4,500']) assert.ok(table.includes(span), span);
  assert.match(table,/292\.22–584\.44/,'a payout change appears within its recommendation');
  assert.match(app.elements.get('xp-plan-status').textContent, /3 recommendations/);
  assert.match(table, /Via Veteran’s Exp Share/);
  assert.match(table, /Industrialist/);
  // Previewing a later payout inside the final recommendation does not change
  // the level used when adopting it from an earlier part of the climb.
  await app.click('xp-plan-results', {xpCompare: '2'});
  await app.change('xp-plan-results', {xpPreview: '2'}, 4499);
  await app.click('xp-plan-results', {xpApply: '2'});
  const updated = app.state().focusTeams.experience;
  assert.deepEqual(updated.teams.b, clone(expected.team));
  assert.deepEqual(updated.teams.a, panel.teams.a);
  assert.equal(updated.teams.b[leveler].level, 2500);
  assert.equal(updated.experienceOptions.b.style, expected.style);
  assert.equal(updated.attackers.b, expected.attackerIndex);
  assert.equal(updated.levelingTargets.b, leveler);
  assert.equal(app.evaluationCalls.at(-1).result.metrics.experience, expected.score);
});

test('the leveling plan carries a skipped swap into previews and Apply, then shows the gain against the retained team', async () => {
  const saved=levelingFixture(), panel=saved.focusTeams.experience;
  Object.assign(saved.settings,{experienceSkills:false,experienceBaseRankXp:100,defaultMilestoneLevel:0});
  const team=(rank,id)=>[slot('militia',rank),slot(id,500),slot('archer',0,true),slot('ballista',0,true),slot('veteran',0,true)];
  panel.teams.b=team(30,'wizard');
  const app=load(saved), results=app.elements.get('xp-plan-results');
  const stages=[
    {from:1,to:14,id:'scout'}, {from:15,to:49,id:'wizard'},
    {from:50,to:499,id:'templar'}, {from:500,to:999,id:'templar'}
  ];
  app.engine.experienceRanges=()=>stages;
  app.engine.suggestExperienceRange=(_seed,settings,_allowed,rank)=>{
    const {from,to,id}=stages.find(s=>s.from===rank);
    const lineup=team(rank,id);
    const result=app.engine.evaluate(lineup,{...settings,experienceStyle:'none',experienceAttacker:'self'});
    return {from,to,team:lineup,attackerIndex:0,style:'none',score:result.metrics.experience,
      experiencePlan:result.experiencePlan,attackerComparison:app.engine.compareExperienceAttackers(result)};
  };
  await app.click('xp-plan-build');
  await app.step(); await app.step();
  assert.match(results.innerHTML,/1–49/);
  assert.doesNotMatch(results.innerHTML,/Wizard|xp-change-gain/);
  await app.change('xp-min-gain',null,0);
  assert.match(results.innerHTML,/Scout → Wizard.*\+2% XP at 15/);
  await app.change('xp-min-gain',null,2);
  assert.doesNotMatch(results.innerHTML,/Wizard|xp-change-gain/,'exactly 2% does not clear 2%');
  await app.flush();
  assert.match(app.elements.get('xp-plan-intro').textContent,/more than 2%/);
  await app.change('xp-min-gain',null,8);
  assert.doesNotMatch(results.innerHTML,/xp-change-gain|Templar|Wizard/);
  await app.change('xp-min-gain',null,7.999);
  assert.equal((results.innerHTML.match(/xp-change-gain/g)||[]).length,1);
  assert.match(results.innerHTML,/Scout → Templar/);
  assert.match(results.innerHTML,/\+8% XP at 50</);
  await app.click('xp-plan-results',{xpCompare:'1'});
  await app.change('xp-plan-results',{xpPreview:'1'},600);
  assert.match(results.innerHTML,/At rank 50, keeping the previous setup earns/);
  assert.match(results.innerHTML,/Boss kills at levels 500–999/);
  assert.match(results.innerHTML,/\+8% XP at 50</);
  await app.click('xp-plan-results',{xpApply:'0'});
  assert.deepEqual(app.state().focusTeams.experience.teams.b,team(30,'scout'));
});

test('Ballista keeps the previous Veteran and Wizard tiles when a move gains less than 5% at 3500', async () => {
  const saved=load().state(), panel=saved.focusTeams.experience;
  Object.assign(saved.settings,fixedXpSettings);
  saved.focus='experience';
  panel.showTeamB=panel.teamAReady=true;
  panel.attackers.b=panel.levelingTargets.b=6;
  const team=level=>['viking','veteran','veteran','templar','wizard','ranger','ballista','archer','veteran','ranger']
    .map((id,i)=>slot(id,i===6?level:15000,false,
      ['synergy','skill','milestone','normal','synergy','milestone','experience','skill','synergy','milestone'][i]));
  panel.teams.b=team(3600);
  const app=load(saved), results=app.elements.get('xp-plan-results');
  const ranges=[{from:2500,to:3499},{from:3500,to:4500}];
  app.engine.experienceRanges=()=>ranges;
  app.engine.suggestExperienceRange=(_seed,s,_allowed,rank)=>{
    const lineup=team(rank), settings={...s,experienceStyle:'industrialist',experienceAttacker:'self'};
    const keep=app.engine.evaluate(lineup,settings).metrics.experience;
    if (rank===3500) { lineup[2].tile='synergy'; lineup[4].tile='milestone'; }
    const result=app.engine.evaluate(lineup,settings);
    if (rank===3500) assert.ok(result.metrics.experience>keep && result.metrics.experience<1.05*keep);
    return {...ranges.find(r=>r.from===rank),team:lineup,attackerIndex:6,style:'industrialist',
      score:result.metrics.experience,experiencePlan:result.experiencePlan,attackerComparison:app.engine.compareExperienceAttackers(result)};
  };
  await app.click('xp-plan-build'); await app.flush();
  assert.match(results.innerHTML,/2,500–4,500/);
  assert.doesNotMatch(results.innerHTML,/xp-change-gain|Changed · Tiles/);
  await app.click('xp-plan-results',{xpCompare:'0'});
  assert.match(results.innerHTML,/Boss kills at levels 3,500–4,500/);
  await app.click('xp-plan-results',{xpApply:'0'});
  const applied=app.state().focusTeams.experience.teams.b;
  assert.equal(applied[6].level,3600);
  assert.equal(applied[2].tile,'milestone');
  assert.equal(applied[4].tile,'synergy');
});

test('minimum XP gain defaults to 5 for new and older setups, accepts zero and decimals, and survives reload and import', async () => {
  const old=levelingFixture();
  delete old.settings.experienceMinGain;
  assert.equal(load().state().settings.experienceMinGain,5);
  const app=load(old), field=app.elements.get('xp-min-gain');
  assert.equal(Number(field.value),5);
  assert.equal(field.disabled,false);
  assert.match(app.elements.get('xp-plan-intro').textContent,/more than 5%/);
  for (const value of [0,2.75,125]) {
    await app.change('xp-min-gain',null,value);
    const saved=await app.export(), imported=load();
    await imported.import(saved);
    assert.equal(saved.settings.experienceMinGain,value);
    for (const restored of [load(saved),imported]) {
      assert.equal(Number(restored.elements.get('xp-min-gain').value),value);
      assert.equal(restored.state().settings.experienceMinGain,value);
      assert.equal(restored.state().settings.experienceMaxLoss,7);
    }
  }
  await app.change('xp-min-gain',null,-1);
  assert.equal(Number(field.value),0);
  await app.change('xp-min-gain',null,'');
  assert.equal(Number(field.value),5);
});

test('fewer lineup changes starts off for existing setups and preserves a custom XP loss limit on export and import', async () => {
  const saved = levelingFixture();
  delete saved.settings.experienceMinimizeChanges;
  delete saved.settings.experienceMaxLoss;
  const app = load(saved);
  assert.equal(app.elements.get('xp-minimize-changes').checked, false);
  assert.equal(app.elements.get('xp-max-loss').disabled, true);
  assert.equal(Number(app.elements.get('xp-max-loss').value), 7);
  await app.check('xp-minimize-changes', true);
  assert.equal(app.elements.get('xp-max-loss').disabled, false);
  await app.change('xp-max-loss', null, 2.5);
  const exported = await app.export();
  assert.equal(exported.settings.experienceMinimizeChanges, true);
  assert.equal(exported.settings.experienceMaxLoss, 2.5);
  const imported = load();
  await imported.import(exported);
  for (const restored of [load(exported), imported]) {
    assert.equal(restored.elements.get('xp-minimize-changes').checked, true);
    assert.equal(Number(restored.elements.get('xp-max-loss').value), 2.5);
    await restored.check('xp-minimize-changes', false);
    assert.equal(restored.state().settings.experienceMaxLoss, 2.5);
    assert.equal(restored.state().settings.experienceMinimizeChanges, false);
  }
});

test('Viking shows the loss for each unlock, reuses the search, and applies the reduced-change team for the current level', async () => {
  // Replay the 15k support case at wave 75,000. Only the search is stubbed. The engine scores
  // the actual supports and tiles and chooses the style and killer at each level.
  const saved = load().state(), panel = saved.focusTeams.experience;
  saved.focus = 'experience';
  Object.assign(saved.settings, fixedXpSettings, {heroSynergyDefault:25, defaultMilestoneLevel:5, requirementReduction:1, milestoneRunLevel:15000, experienceWave:75000});
  const support = (id, tile) => slot(id,15000,false,tile);
  const start = [
    support('ballista','skill'), slot('viking',350), support('ranger','milestone'), support('ranger','milestone'),
    support('veteran','synergy'), support('veteran','synergy'), support('templar','experience'),
    support('archer','skill'), support('ranger','milestone'), support('veteran','synergy')
  ];
  panel.teams.b = start;
  panel.showTeamB = panel.teamAReady = true;
  panel.attackers.b = panel.levelingTargets.b = 1;
  panel.experienceOptions.b.supportLevel = 15000;
  const tiles = clone(start), forester = clone(start), ballista = clone(start);
  tiles[1].tile = 'synergy'; tiles[4].tile = 'skill';
  forester[2] = support('forester','experience');
  forester[4].tile = 'milestone'; forester[6].tile = 'synergy';
  ballista[2] = support('ballista','milestone');
  const stages = [
    {from:1,to:249,team:start}, {from:250,to:299,team:tiles},
    {from:300,to:499,team:forester}, {from:500,to:999,team:ballista}
  ];
  const app = load(saved), results = app.elements.get('xp-plan-results');
  const original = app.state().focusTeams.experience;
  let searches = 0;
  app.engine.experienceRanges = () => stages.map(({from,to})=>({from,to}));
  app.engine.suggestExperienceRange = (_seed, settings, _allowed, level) => {
    searches++;
    const row = clone(stages.find(stage => stage.from === level));
    row.team[1].level = level;
    const evaluation = app.engine.evaluate(row.team,{...settings,experienceStyle:'auto',experienceAttacker:'best'});
    const plan = evaluation.experiencePlan;
    return {...row,score:plan.score,style:plan.styleId,attackerIndex:plan.attackerIndex,
      experiencePlan:plan,attackerComparison:app.engine.compareExperienceAttackers(evaluation)};
  };
  await app.click('xp-plan-build'); await app.flush();
  const baseline = results.innerHTML;
  assert.doesNotMatch(baseline, /Forester/,'the marginal swap at 300 stays hidden');
  assert.match(baseline,/Ranger → Ballista.*\+6\.48% XP at 500/);
  assert.doesNotMatch(baseline, /XP loss/i);
  await app.check('xp-minimize-changes',true); await app.flush();
  const losses = results.innerHTML.replace(/<[^>]*>/g,' ').replace(/\s+/g,' ');
  assert.match(losses, /XP loss/i);
  assert.match(losses, /250–299 0\.28%/);
  assert.match(losses, /300–499 3\.26%/);
  assert.match(losses, /500–999 6\.09%/);
  assert.match(app.elements.get('xp-plan-status').textContent,/0 hero swaps/);
  assert.equal((results.innerHTML.match(/data-xp-apply=/g)||[]).length, 2);
  await app.change('xp-max-loss',null,0); await app.flush();
  assert.doesNotMatch(results.innerHTML, /Forester|6\.09%/);
  assert.match(results.innerHTML, /3\.26%/);
  assert.match(results.innerHTML,/Ranger → Ballista.*\+6\.48% XP at 500/);
  assert.match(app.elements.get('xp-plan-status').textContent,/above 5% conflicts/);
  await app.change('xp-min-gain',null,0);
  assert.match(results.innerHTML,/Forester/);
  assert.doesNotMatch(app.elements.get('xp-plan-status').textContent,/conflicts/);
  await app.change('xp-min-gain',null,10);
  assert.doesNotMatch(results.innerHTML,/Forester|Ranger → Ballista/);
  assert.match(app.elements.get('xp-plan-status').textContent,/above 10% conflicts/);
  await app.change('xp-min-gain',null,5);
  await app.check('xp-minimize-changes',false); await app.flush();
  assert.equal(results.innerHTML,baseline);
  await app.check('xp-minimize-changes',true);
  await app.change('xp-max-loss',null,7); await app.flush();
  assert.equal(searches,stages.length,'changing either threshold uses already searched candidates');
  assert.deepEqual(app.state().focusTeams.experience,original);
  await app.click('xp-plan-results',{xpCompare:'1'});
  assert.match(results.innerHTML,/Boss kills at levels 300–499/);
  assert.match(results.innerHTML,/This plan 7\.05e\+23 .*Best found 7\.28e\+23 .*XP loss 3\.26%/);
  await app.change('xp-plan-results',{xpPreview:'1'},650);
  assert.match(results.innerHTML,/Boss kills at levels 500–999/);
  assert.match(results.innerHTML,/This plan 2\.09e\+25 .*Best found 2\.22e\+25 .*XP loss 6\.09%/);
  await app.click('xp-plan-results',{xpApply:'1'});
  const applied = app.state().focusTeams.experience;
  assert.deepEqual(applied.teams.a,original.teams.a);
  assert.deepEqual(applied.teams.b,start);
  assert.equal(applied.experienceOptions.b.style,'commander');
  assert.equal(applied.experienceOptions.b.attacker,6);
  assert.equal(app.evaluationCalls.at(-1).result.metrics.experience.toPrecision(3),'7.05e+23');
});

test('Team A can apply a no-loss leveling plan with locked supports and no challenger', async () => {
  const saved = levelingFixture(), panel = saved.focusTeams.experience;
  panel.showTeamB = false;
  panel.teams.a = clone(panel.teams.b);
  panel.attackers.a = panel.levelingTargets.a = 0;
  const app = load(saved);
  await app.check('xp-minimize-changes',true);
  await app.change('xp-max-loss',null,0);
  await app.click('xp-plan-build'); await app.flush();
  const table = app.elements.get('xp-plan-results').innerHTML;
  assert.match(table,/XP loss/i);
  assert.match(table,/0%/);
  assert.match(table,/Use in A/);
  await app.click('xp-plan-results',{xpApply:'1'});
  const updated = app.state().focusTeams.experience;
  assert.equal(updated.teams.a[0].level,500);
  assert.deepEqual(updated.teams.a.slice(1),panel.teams.a.slice(1));
  assert.deepEqual(updated.teams.b,panel.teams.b);
  assert.equal(updated.showTeamB,false);
});

test('grouped comparisons use the current stage, allow payout previews, and apply at the actual level', async () => {
  const initial = levelingFixture();
  initial.focusTeams.experience.teams.b[0].level = 1200;
  const app = load(initial);
  const saved = app.state(), panel = saved.focusTeams.experience;
  const index = 1;
  await app.click('xp-plan-build');
  await app.flush();
  const results = app.elements.get('xp-plan-results');
  assert.ok(results.innerHTML.includes(`data-xp-compare="${index}"`));
  const detail = `data-xp-comparison="${index}"`;
  assert.ok(!results.innerHTML.includes(detail));
  await app.click('xp-plan-results', {xpCompare: String(index)});
  assert.ok(results.innerHTML.includes(detail));
  const expanded = () => results.innerHTML.split(detail)[1].split('</table>')[0];
  const text = html => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  assert.match(text(expanded()), /Level 1,000 unlock \+100%/);
  assert.match(text(expanded()), /Boss kills at levels 1,000–1,249/);
  assert.match(text(expanded()), /584\.44/,'level 1,200 receives both Boss XP bonuses');
  assert.match(results.innerHTML, /data-xp-preview="1"/);
  await app.change('xp-plan-results', {xpPreview: String(index)}, 560);
  const comparison = expanded();
  assert.match(text(comparison), /Boss kills at levels 500–999/);
  const factors = Object.fromEntries(Array.from(comparison.matchAll(/<tr><th scope="row">([^<]+)<\/th>(.*?)<\/tr>/gs),
    ([, label, row]) => [label, Array.from(row.matchAll(/<td>(.*?)<\/td>/gs), cell => text(cell[1]))]));
  // Militia contributes +8 flat Rank XP. Both boss sources double the kill,
  // and Veteran supplies ×17.3 Super XP Amount to either attacker.
  assert.match(text(comparison), /Militia · Slot 1 Leveler attacks Veteran · Slot 2 Via Exp Share/);
  assert.deepEqual(factors['Personal Boss XP'], ['×2 Exp Factory +100%', '×2 Level 1,000 unlock +100%']);
  assert.deepEqual(factors['Personal EXP chance'], ['Super +10 pp · Ultra +3 pp · Divine +0 pp', 'Super +0 pp · Ultra +0 pp · Divine +0 pp']);
  assert.deepEqual(factors['Super / Ultra / Divine overflow'], ['×6.8 / ×1.15 / ×1', '×6.3 / ×1 / ×1']);
  assert.deepEqual(factors['Normal / Super only / Ultra only / Divine'], ['0% / 0% / 100% / 0%', '0% / 0% / 100% / 0%']);
  assert.deepEqual(factors['Expected tier payout'], ['×135.286', '×108.99']);
  assert.deepEqual(factors['XP received per boss'], ['292.22', '235.42'],
    'self and shared XP both receive one complete kill payout with Veteran’s 258% share chance capped at 100%');
  assert.deepEqual(app.state(), saved, 'inspecting payouts leaves levels and teams intact');
  await app.click('xp-plan-results', {xpApply: String(index)});
  const applied = app.state().focusTeams.experience;
  assert.equal(applied.teams.b[0].level, 1200, 'applying while previewing 560 preserves the leveler’s current progress');
  assert.equal(applied.teams.b[1].locked,true);
  assert.deepEqual(applied.teams.a, panel.teams.a);
  assert.equal(applied.experienceOptions.b.style,'expFactory');
  assert.equal(applied.attackers.b,0);
  const expected = app.engine.suggestExperienceRange(panel.teams.b,{...saved.settings,experienceLeveler:0},saved.allowed,1200);
  assert.equal(app.evaluationCalls.at(-1).result.metrics.experience,expected.score);
});

test('canceling a partial plan or editing its inputs prevents queued ranges from reappearing', async () => {
  const app = load(levelingFixture());
  for (const action of ['cancel', 'edit']) {
    await app.click('xp-plan-build');
    await app.step();
    assert.match(app.elements.get('xp-plan-results').innerHTML, /data-xp-apply="0"/);
    if (action === 'cancel') await app.click('xp-plan-build');
    else await app.change('teams', {level: 'b:1'}, 812);
    await app.flush();
    assert.equal(app.elements.get('xp-plan-results').innerHTML, '');
    assert.match(app.elements.get('xp-plan-build').textContent, /Plan levels/);
  }
  await app.click('xp-plan-build'); await app.flush();
  assert.match(app.elements.get('xp-plan-status').textContent, /3 recommendations/);
  await app.change('xp-veteran-stacks', null, 0);
  assert.equal(app.elements.get('xp-plan-results').innerHTML, '');
  const before = app.state();
  await app.click('xp-plan-results', {xpApply: '0'});
  assert.deepEqual(app.state(), before);
});

test('streaming extends an open recommendation and applies the matching underlying lineup and attacker', async () => {
  const saved = levelingFixture();
  const panel = saved.focusTeams.experience;
  panel.teams.b = [slot('militia',150),slot('veteran',1000),slot('scout',1000)];
  const app = load(saved), results = app.elements.get('xp-plan-results');
  // At level 100 the solver changes only the slot order. At 300 the support
  // changes to Templar, whose Rank XP bonus clears the 5% threshold.
  const stages = [
    {from:1,to:99,supports:['veteran','scout']},
    {from:100,to:299,supports:['scout','veteran']},
    {from:300,to:4500,supports:['templar','veteran']}
  ];
  app.engine.experienceRanges = () => stages.map(({from,to})=>({from,to}));
  app.engine.suggestExperienceRange = (_previousTeam,settings,_allowed,level) => {
    const {from,to,supports} = stages.find(stage=>stage.from===level);
    const team = [slot('militia',level),...supports.map(id=>slot(id,1000))];
    const attackerIndex = team.findIndex(member=>member.id==='veteran');
    const evaluation = app.engine.evaluate(team,{...settings,experienceAttacker:attackerIndex,experienceStyle:'none'});
    return {from,to,team,attackerIndex,style:'none',score:evaluation.metrics.experience,
      experiencePlan:evaluation.experiencePlan,attackerComparison:app.engine.compareExperienceAttackers(evaluation)};
  };
  await app.click('xp-plan-build');
  await app.step();
  await app.click('xp-plan-results',{xpCompare:'0'});
  assert.ok(results.innerHTML.includes('data-xp-comparison="0"'));
  await app.step();
  assert.equal((results.innerHTML.match(/data-xp-apply=/g)||[]).length,1);
  assert.ok(results.innerHTML.includes('1–299'));
  assert.ok(results.innerHTML.includes('data-xp-comparison="0"'),'new stages keep the comparison open');
  await app.flush();
  assert.equal((results.innerHTML.match(/data-xp-apply=/g)||[]).length,2);
  assert.match(app.elements.get('xp-plan-status').textContent,/2 recommendations/);
  await app.click('xp-plan-results',{xpApply:'0'});
  const updated = app.state().focusTeams.experience;
  assert.deepEqual(updated.teams.b,[slot('militia',150),slot('scout',1000),slot('veteran',1000)]);
  assert.equal(updated.attackers.b,2,'the Veteran moves with the stage-specific slot order');
  assert.equal(updated.experienceOptions.b.attacker,2);
});


test('version 3 Gold migration chooses the strongest Hunter copy for A and best Gold attacker for B', () => {
  const old = fixture(); old.version = 3; old.focus = 'gold'; old.settings.baseEnergy = 1;
  old.focusTeams.gold.teams = {
    a: [slot('hunter', 5999), slot('paladin', 15000), slot('hunter', 6000)],
    b: [slot('hunter', 6000), slot('militia', 6000), slot('paladin', 6000)]
  };
  old.focusTeams.gold.attackers = {a: 1, b: 1}; old.focusTeams.gold.chooseAttacker = true;
  const app = load(old), saved = app.state(), gold = saved.focusTeams.gold;
  assert.equal(saved.version, 24);
  assert.equal(saved.settings.baseEnergy, 1, 'version 3 explicit base energy must survive Gold migration');
  assert.equal(gold.attackers.a, 2, 'Hunter is preferred and the copy with unlocked personal Gold milestone wins');
  assert.equal(gold.attackers.b, 0, 'B selects highest Gold index, not its previously unused damage-based slot');
  assert.equal(gold.chooseAttacker, false, 'an old unused Gold option must not silently enable replacement');
  assert.deepEqual(gold.teams, old.focusTeams.gold.teams);
  assert.deepEqual(gold.names, old.focusTeams.gold.names);
  for (const focus of ['energy', 'damage']) assert.deepEqual(saved.focusTeams[focus], old.focusTeams[focus]);
  assert.deepEqual(saved.focusTeams.experience.teams, old.focusTeams.experience.teams);
  assert.deepEqual(saved.focusTeams.experience.levelingTargets, saved.focusTeams.experience.attackers);
  assert.equal(app.elements.get('migration-notice').hidden, false);
});

test('Gold migration without Hunter uses the strongest Gold recipient and version 4 preserves explicit choices', () => {
  const old = fixture(); old.version = 3; old.focus = 'gold';
  old.focusTeams.gold.teams = {a: [slot('militia', 25), slot('paladin', 25)], b: []};
  old.focusTeams.gold.attackers = {a: 0, b: 1};
  const migrated = load(old).state();
  assert.deepEqual(migrated.focusTeams.gold.attackers, {a: 1, b: null});
  const current = fixture(); current.version = 4; current.focus = 'gold';
  current.focusTeams.gold.teams.a = [slot('hunter', 6000), slot('paladin', 6000)];
  current.focusTeams.gold.attackers.a = 1;
  current.focusTeams.gold.chooseAttacker = true;
  const app = load(current);
  assert.equal(app.state().focusTeams.gold.attackers.a, 1, 'a deliberate version 4 choice must not be reset to Hunter');
  assert.equal(app.state().focusTeams.gold.chooseAttacker, true);
});

test('Gold uses the same attacker for all kill stats and other focuses retain their own selection', async () => {
  const initial = fixture(); initial.focus = 'gold';
  initial.focusTeams.gold.teams = {
    a: [slot('hunter', 6000), slot('scout', 6000)],
    b: [slot('paladin', 6000), slot('hunter', 6000)]
  };
  initial.focusTeams.gold.attackers = {a: 0, b: 1};
  const app = load(initial);
  const [a, b] = app.evaluationCalls.slice(-2);
  assert.equal(a.settings.goldHero, 0); assert.equal(b.settings.goldHero, 1);
  for (const call of [a, b]) {
    assertSingleAttacker(call, call.settings.goldHero);
  }
  assert.notEqual(a.result.metrics.gold, a.result.heroes.reduce((sum, hero) => sum + hero.metrics.gold / 2, 0));
  assert.match(app.elements.get('teams').innerHTML, /data-attacker="a"/);
  assert.match(app.elements.get('teams').innerHTML, /data-attacker="b"/);
  await app.change('teams', {attacker: 'a'}, 1);
  assert.equal(app.state().focusTeams.gold.attackers.a, 1);
  assert.equal(app.evaluationCalls.at(-2).settings.goldHero, 1);
  for (const focus of ['energy', 'damage', 'experience']) {
    await app.focus(focus);
    for (const [index, call] of app.evaluationCalls.slice(-2).entries()) assertSingleAttacker(call, app.state().focusTeams[focus].attackers[index ? 'b' : 'a']);
  }
  await app.focus('gold');
  assert.deepEqual(app.state().focusTeams.gold.attackers, {a: 1, b: 1});
});

test('Gold fixed and automatic suggestions route the right objective and choose by Gold rather than Damage', async () => {
  const initial = fixture(); initial.focus = 'gold';
  initial.focusTeams.gold.teams = {
    a: [slot('hunter', 6000), slot('scout', 6000)],
    b: [slot('militia', 6000), slot('hunter', 6000)]
  };
  initial.focusTeams.gold.attackers = {a: 0, b: 1};
  const app = load(initial), before = app.state().focusTeams.gold;
  assert.equal(app.elements.get('attacker-search-option').hidden, false);
  await app.click('teams', {suggestTiles: 'a'}); await app.flush();
  await app.click('optimize'); await app.flush();
  assert.deepEqual(app.optimizationCalls.map(call => [call.method, call.focus, call.settings.goldHero]),
    [['optimizePlacements', 'gold', 0], ['optimizeTeam', 'gold', 1]]);
  await app.check('choose-attacker', true);
  assert.deepEqual(app.state().focusTeams.gold.attackers, before.attackers);
  await app.click('teams', {suggestTiles: 'b'}); await app.flush();
  assert.equal(app.optimizationCalls.at(-1).settings.goldHero, 1, 'auto mode affects lineup search, not tile-only search');
  app.suggest([slot('militia', 25), slot('paladin', 25)]);
  await app.click('optimize'); await app.flush();
  assert.equal(app.optimizationCalls.at(-1).settings.goldHero, 'best');
  assert.equal(app.optimizationCalls.at(-1).settings.damageHero, before.attackers.b);
  const gold = app.state().focusTeams.gold;
  assert.equal(gold.attackers.b, 1);
  assert.equal(gold.teams.b[gold.attackers.b].id, 'paladin');
  assert.deepEqual(gold.teams.a, before.teams.a);
  assert.equal(gold.attackers.a, before.attackers.a);
  const scored = app.evaluationCalls.at(-1);
  assert.equal(scored.settings.goldHero, 1);
  assert.equal(scored.result.metrics.gold, scored.result.heroes[1].metrics.gold);
  assert.ok(scored.result.heroes[0].metrics.damage > scored.result.heroes[1].metrics.damage, 'fixture distinguishes Gold from Damage choice');
  await app.focus('damage');
  assert.equal(app.elements.get('choose-attacker').checked, false, 'Gold automatic choice is independent of Damage');
});

test('Gold attacker copy, swap, removal and fallback preserve the intended recipient', async () => {
  const initial = fixture(); initial.focus = 'gold';
  initial.focusTeams.gold.teams = {
    a: [slot('militia', 25), slot('hunter', 6000), slot('paladin', 25)],
    b: [slot('paladin', 25), slot('militia', 25)]
  };
  initial.focusTeams.gold.attackers = {a: 1, b: 0};
  const app = load(initial);
  await app.click('swap-teams');
  assert.deepEqual(app.state().focusTeams.gold.attackers, {a: 0, b: 1});
  await app.click('teams', {remove: 'b:0'});
  assert.equal(app.state().focusTeams.gold.attackers.b, 0);
  assert.equal(app.state().focusTeams.gold.teams.b[0].id, 'hunter');
  await app.click('teams', {remove: 'b:0'});
  assert.equal(app.state().focusTeams.gold.attackers.b, 0);
  assert.equal(app.state().focusTeams.gold.teams.b[0].id, 'paladin');
  await app.click('copy-team');
  assert.deepEqual(app.state().focusTeams.gold.attackers, {a: 0, b: 0});
  assert.deepEqual(app.state().focusTeams.gold.teams.a, app.state().focusTeams.gold.teams.b);
  await app.click('teams', {remove: 'b:0'});
  assert.equal(app.state().focusTeams.gold.teams.b[app.state().focusTeams.gold.attackers.b].id, 'militia');
  await app.click('teams', {remove: 'b:0'});
  assert.equal(app.state().focusTeams.gold.attackers.b, null);
});

test('Gold attacker removal and invalid saved slots recover by Gold score rather than Damage score', async () => {
  const initial = fixture(); initial.focus = 'gold';
  initial.focusTeams.gold.teams = {
    a: [slot('hunter', 6000), slot('militia', 25), slot('paladin', 25)],
    b: [slot('militia', 25), slot('paladin', 25)]
  };
  initial.focusTeams.gold.attackers = {a: 0, b: 99};
  const app = load(initial);
  assert.equal(app.state().focusTeams.gold.attackers.b, 1);
  await app.click('teams', {remove: 'a:0'});
  assert.equal(app.state().focusTeams.gold.attackers.a, 1);
  assert.equal(app.state().focusTeams.gold.teams.a[1].id, 'paladin');
});

test('Gold attacker selections and automatic search survive focus changes, reload and export/import', async () => {
  const initial = fixture(); initial.focus = 'gold';
  initial.focusTeams.gold.teams.a = [slot('hunter', 6000), slot('paladin', 25)];
  initial.focusTeams.gold.attackers = {a: 0, b: 0};
  const app = load(initial);
  await app.change('teams', {attacker: 'a'}, 1);
  await app.change('teams', {attacker: 'b'}, 1);
  await app.check('choose-attacker', true);
  await app.focus('experience');
  const exported = await app.export();
  assert.equal(exported.version, 24);
  const reloaded = load(exported), imported = load(); await imported.import(exported);
  for (const saved of [reloaded, imported]) {
    assert.deepEqual(saved.state(), exported);
    await saved.focus('gold');
    assert.deepEqual(saved.state().focusTeams.gold.attackers, {a: 1, b: 1});
    assert.equal(saved.elements.get('choose-attacker').checked, true);
    assert.equal(saved.evaluationCalls.at(-2).settings.goldHero, 1);
    assert.equal(saved.evaluationCalls.at(-1).settings.goldHero, 1);
  }
});

test('Gold comparison explains selected attacker factors and hides outside the Gold focus', async () => {
  const initial = fixture(); initial.focus = 'gold'; initial.settings.maxTier = 9; initial.settings.requirementReduction = 1;
  initial.focusTeams.gold.teams = {
    a: [slot('hunter', 10000), slot('rogue', 10000), slot('scout', 10000)],
    b: [slot('paladin', 10000), slot('hunter', 10000), slot('rogue', 10000)]
  };
  initial.focusTeams.gold.attackers = {a: 0, b: 0};
  const app = load(initial), table = app.elements.get('gold-comparison');
  assert.equal(table.hidden, false);
  for (const label of ['Hunter', 'Paladin', 'Kill Gold', 'Boss Gold', 'Super Gold Amount', 'Ultra Gold Amount']) assert.ok(table.innerHTML.includes(label), `Gold breakdown should include ${label}`);
  assert.match(table.innerHTML, /spillover/i);
  for (const [index, call] of app.evaluationCalls.slice(-2).entries()) {
    const hero = call.result.heroes[call.settings.goldHero], key = index ? 'b' : 'a';
    const expected = (hero.bonuses['Kill Gold'] ?? 1) * (hero.bonuses['Boss Gold'] ?? 1) * (hero.bonuses['Super Gold Amount'] ?? 1)
      * (hero.bonuses['Ultra Gold Amount'] ?? 1) * hero.overflow.gold;
    assert.ok(Math.abs(call.result.metrics.gold - expected) <= 1e-12 * Math.max(1, expected));
    assert.ok(hero.bonuses['Boss Gold'] > 1, 'fixture must activate a genuine global Boss Gold multiplier');
    const payouts = [(hero.bonuses['Kill Gold'] ?? 1) * (hero.bonuses['Boss Gold'] ?? 1)];
    payouts.push(payouts[0] * (hero.bonuses['Super Gold Amount'] ?? 1));
    payouts.push(payouts[1] * (hero.bonuses['Ultra Gold Amount'] ?? 1));
    for (const [tier, actual] of payouts.entries()) {
      const cell = table.innerHTML.match(new RegExp(`data-gold-payout="${key}:${tier}" title="([^"]+)"`));
      assert.ok(cell, `${key} tier ${tier} should expose its cumulative payout index`);
      const shown = Number(cell[1].replaceAll(',', ''));
      assert.ok(Math.abs(shown - actual) <= 1e-6 * Math.max(1, Math.abs(actual)), `${key} tier ${tier} includes preceding payout tiers but not chance spillover`);
    }
    assert.ok(Math.abs(payouts[2] * hero.overflow.gold - expected) <= 1e-12 * Math.max(1, expected));
    for (const type of ['Kill Gold', 'Boss Gold', 'Super Gold Amount', 'Ultra Gold Amount', 'spillover']) {
      const cell = table.innerHTML.match(new RegExp(`data-gold-factor="${key}:${type}" title="([^"]+)"`));
      assert.ok(cell, `${key} ${type} should expose its factor for inspection`);
      const shown = Number(cell[1].replaceAll(',', ''));
      const actual = type === 'spillover' ? hero.overflow.gold : hero.bonuses[type] ?? 1;
      assert.ok(Math.abs(shown - actual) <= 1e-6 * Math.max(1, Math.abs(actual)), `${key} ${type} displays the selected attacker's factor`);
    }
  }
  await app.focus('damage');
  assert.equal(table.hidden, true);
});


test('every focus uses exactly one attacker for Damage, Gold and XP while wave Energy is independent', async () => {
  const initial = fixture();
  for (const focus of focuses) {
    initial.focusTeams[focus].teams = {
      a: [slot('hunter', 10000), slot('paladin', 10000), slot('scout', 10000)],
      b: [slot('hunter', 10000), slot('paladin', 10000), slot('scout', 10000)]
    };
    initial.focusTeams[focus].attackers = {a: 0, b: 1};
    if (focus === 'experience') initial.focusTeams[focus].levelingTargets = {a: 0, b: 1};
  }
  const app = load(initial);
  for (const focus of focuses) {
    await app.focus(focus);
    const [a,b] = app.evaluationCalls.slice(-2);
    assertSingleAttacker(a, 0); assertSingleAttacker(b, 1);
    assert.equal(a.result.metrics.energy, b.result.metrics.energy);
  }
  await app.focus('energy');
  const previous = app.evaluationCalls.at(-2).result.metrics;
  assert.match(app.elements.get('teams').innerHTML, /data-attacker="a"/);
  await app.change('teams', {attacker: 'a'}, 2);
  const changed = app.evaluationCalls.at(-2);
  assertSingleAttacker(changed, 2);
  assert.equal(changed.result.metrics.energy, previous.energy, 'the attacker must not change passive wave energy');
  await app.click('optimize'); await app.flush();
  assert.equal(app.optimizationCalls.at(-1).focus, 'energy');
  assert.deepEqual(app.optimizationCalls.at(-1).settings.requiredHeroes, []);
});

test('version 4 Experience targets become attackers while explicit Gold choices and lineup data survive', () => {
  const initial = fixture(); initial.version = 4;
  initial.focusTeams.experience.attackers = {a: 0, b: 0};
  initial.focusTeams.experience.levelingTargets = {a: 2, b: 1};
  initial.focusTeams.gold.teams.a = [slot('hunter', 6000), slot('paladin', 6000)];
  initial.focusTeams.gold.attackers.a = 1;
  initial.focusTeams.gold.chooseAttacker = true;
  const app = load(initial), migrated = app.state();
  assert.equal(migrated.version, 24);
  assert.deepEqual(migrated.focusTeams.experience.attackers, {a: 2, b: 1});
  assert.deepEqual(migrated.focusTeams.experience.levelingTargets, {a: 2, b: 1});
  assert.equal(migrated.focusTeams.gold.attackers.a, 1, 'v4 Gold selections must not be reset by Hunter migration');
  assert.equal(migrated.focusTeams.gold.chooseAttacker, true);
  for (const focus of focuses) {
    const sourceFocus = focus === 'powerMageEnergy' ? 'energy' : focus === 'damageBuffSwap' ? 'damage' : focus;
    assert.deepEqual(migrated.focusTeams[focus].teams, initial.focusTeams[sourceFocus].teams);
    assert.deepEqual(migrated.focusTeams[focus].names, initial.focusTeams[sourceFocus].names);
  }
});

test('Experience removal chooses the strongest remaining XP attacker and keeps both target fields synchronized', async () => {
  const initial = fixture(); initial.focus = 'experience';
  initial.focusTeams.experience.teams.a = [slot('militia', 25), slot('ballista', 10000), slot('hunter', 10000)];
  initial.focusTeams.experience.attackers.a = 0;
  initial.focusTeams.experience.levelingTargets.a = 0;
  const app = load(initial);
  await app.click('teams', {remove: 'a:0'});
  const panel = app.state().focusTeams.experience;
  const expected = bestIndex(app.engine, panel.teams.a, app.state().settings, 'experience');
  assert.equal(panel.attackers.a, expected);
  assert.equal(panel.levelingTargets.a, expected);
  await app.click('copy-team');
  assert.deepEqual(app.state().focusTeams.experience.attackers, app.state().focusTeams.experience.levelingTargets);
  await app.click('swap-teams');
  assert.deepEqual(app.state().focusTeams.experience.attackers, app.state().focusTeams.experience.levelingTargets);
});

test('Gold suggestions require Hunter Rogue and Sovereign even when optional support roster is empty', async () => {
  const initial = fixture(); initial.focus = 'gold'; initial.allowed = [];
  initial.focusTeams.gold.teams = {
    a: [slot('hunter', 10000), slot('rogue', 10000), slot('sovereign', 10000)],
    b: [slot('hunter', 10000), slot('rogue', 10000), slot('scout', 10000)]
  };
  initial.focusTeams.gold.attackers = {a: 0, b: 0};
  const app = load(initial), required = ['hunter', 'rogue', 'sovereign'];
  for (const call of app.evaluationCalls.slice(-2)) assert.deepEqual(call.settings.requiredHeroes, required);
  const notice = app.elements.get('gold-required-roster');
  assert.equal(notice.hidden, false);
  assert.match(notice.innerHTML + notice.textContent, /Sovereign/);
  app.suggest(initial.focusTeams.gold.teams.a);
  await app.click('optimize'); await app.flush();
  const call = app.optimizationCalls.at(-1);
  assert.ok(call, 'the app must let the engine fill mandatory heroes even with no optional candidates');
  assert.deepEqual(call.settings.requiredHeroes, required);
  assert.deepEqual(call.allowed, []);
  assert.equal(app.elements.get('alert').hidden, true);
  assert.ok(required.every(id => app.state().focusTeams.gold.teams.b.some(hero => hero.id === id)));
  await app.focus('damage');
  assert.equal(notice.hidden, true);
  for (const other of app.evaluationCalls.slice(-2)) assert.deepEqual(other.settings.requiredHeroes, []);
});

test('new accounts inherit zero ascensions while a legacy build retains its effective ranks through reload', async () => {
  const fresh = load(), defaults = fresh.state().settings;
  const inherited = ['defaultMilestoneLevel','heroSynergyDefault','heroSynergyCrusader','heroSynergyWarden','requirementReduction'];
  assert.deepEqual(inherited.map(key => defaults[key]), [0,0,0,0,0]);
  assert.equal(defaults.milestoneScale, 1.875);
  assert.deepEqual(defaults.heroAscensions, {});
  assert.match(fresh.elements.get('ascension-milestone').innerHTML, /Inherit · \+0%/);
  assert.match(fresh.elements.get('ascension-synergy').innerHTML, /Inherit · \+0%/);
  assert.equal(fresh.elements.get('ascension-zero-defaults').hidden, true);

  const old = fixture();
  old.version = 20;
  const savedRanks = {militia:{milestoneLevel:0,synergyLevel:0}, crusader:{synergyLevel:3}};
  Object.assign(old.settings, {milestoneScale:3, synergyEvent:false, heroSynergyCrusader:15, heroSynergyWarden:0, heroAscensions:savedRanks});
  for (const key of ['defaultMilestoneLevel','heroSynergyDefault','requirementReduction']) delete old.settings[key];
  old.focusTeams.energy.ascensionOverrides = {a:{}, b:{militia:{milestoneLevel:2}}};
  const app = load(old), migrated = app.state();
  assert.deepEqual(inherited.map(key => migrated.settings[key]), [5,25,15,0,1]);
  assert.equal(migrated.settings.milestoneScale, 2);
  assert.deepEqual(migrated.settings.heroAscensions, savedRanks);
  assert.equal(app.elements.get('ascension-zero-defaults').hidden, false);
  const scales = () => app.evaluationCalls.slice(-2).map(call =>
    Array.from(call.result.heroes, hero => hero.effectiveScales.milestone));
  assert.deepEqual(scales(), [[2,3,3],[3,2.4]]);
  assert.deepEqual(load(await app.export()).state(), migrated);

  await app.click('ascension-zero-defaults');
  const cleared = await app.export();
  assert.deepEqual(inherited.map(key => cleared.settings[key]), [0,0,0,0,0]);
  assert.deepEqual(cleared.settings.heroAscensions, savedRanks);
  assert.deepEqual(cleared.focusTeams, migrated.focusTeams);
  assert.deepEqual(scales(), [[2,2,2],[2,2.4]]);
  assert.deepEqual(load(cleared).state(), cleared);
});

test('permanent account upgrades replace the old event in new and migrated setups', async () => {
  const fresh = load();
  assert.equal(fresh.state().settings.heroSynergyCrusader, 0);
  assert.equal(fresh.elements.has('synergy-event'), false);
  assert.equal(fresh.elements.has('gold-save-event'), false);
  for (const enabled of [true, false]) {
    const old = fixture(); old.version = 21; old.settings.synergyEvent = enabled;
    delete old.settings.tournamentMilestoneBonus; delete old.settings.prestigeSynergyBonus;
    const app = load(old), migrated = app.state();
    assert.equal(migrated.settings.synergyEvent, undefined);
    assert.equal(migrated.settings.tournamentMilestoneBonus, 15);
    assert.equal(migrated.settings.prestigeSynergyBonus, 10);
    assert.deepEqual(migrated.focusTeams, old.focusTeams);
    await app.check('account-synergy-boosts', true);
    for (const call of app.evaluationCalls.slice(-2)) {
      assert.equal(call.result.style.tournamentScale, 1.15);
      assert.equal(call.result.style.prestigeScale, 1.1);
      assertSingleAttacker(call, call.settings.damageHero);
    }
    await app.change('prestige-synergy', null, 0);
    await app.change('tournament-milestone', null, 3);
    const saved = load(await app.export());
    assert.equal(saved.state().settings.tournamentMilestoneBonus, 3);
    assert.equal(saved.state().settings.prestigeSynergyBonus, 0);
  }
  const old = fixture(); old.version = 20; old.settings.heroSynergyCrusader = 15;
  assert.equal(load(old).state().settings.heroSynergyCrusader, 25);
  old.settings.synergyEvent = false;
  assert.equal(load(old).state().settings.heroSynergyCrusader, 15);
});

test('10k review separates screenshot estimates from the game base', async () => {
  const app = load();
  const table = () => app.elements.get('review-table').innerHTML;
  await app.change('review-hero', null, 'gladiator');
  assert.match(table(), /10,000<\/td><td>Ultra Crit Damage<\/td>.*?\+350%<\/strong>.*?\+984%<\/td>/);
  assert.doesNotMatch(table(), /Earlier estimate/);
  for (const id of ['battlemage','spelldancer','forester','sovereign']) {
    await app.change('review-hero', null, id);
    assert.match(table(), /10,000<\/td><td>Skill Power<\/td>.*?\+25<\/strong>.*?Earlier estimate \+30.*?\+84<\/td>/);
  }
});

test('milestone presets apply cumulatively to suggestions and rankings without changing locks or XP targets', async () => {
  const setup = load().state();
  assert.equal(setup.settings.milestoneRunLevel, 10000);
  setup.focusTeams.energy.teams.a[0] = slot('militia', 4200, true);
  setup.focusTeams.experience.teams.a[0] = slot('archer', 4300);
  setup.focusTeams.experience.teams.a[1] = slot('archer', 4300);
  setup.focusTeams.experience.levelingTargets.a = 0;
  const app = load(setup);
  const controls = instance => [15, 20, 25].map(level => instance.elements.get('milestone-' + level + 'k').checked);
  assert.deepEqual(controls(app), [false,false,false]);
  await app.check('milestone-25k', true);
  assert.deepEqual(controls(app), [true,true,true]);
  assert.equal(app.optimizationCalls.length, 0);
  const updated = app.state();
  assert.equal(updated.focusTeams.energy.teams.a[0].level, 4200);
  assert.deepEqual(updated.focusTeams.experience.teams.a.slice(0,3).map(slot => slot.level), [4300,4300,25000]);
  assert.equal(updated.focusTeams.experience.experienceOptions.b.supportLevel,25000);
  assert.equal(updated.immortal.teams.ranged.teams.b[1].level, 25000);
  assert.equal(updated.supportRanking.xpClimbSupportLevel,25000);
  assert.equal(updated.supportRanking.level,25000);
  assert.match(app.elements.get('support-context').textContent,/25,000/);
  assert.match(app.elements.get('review-table').innerHTML,/25,000/);
  await app.click('optimize-a'); await app.flush();
  assert.deepEqual(app.optimizationCalls.at(-1).team.map(slot => slot.level),[4200,...Array(9).fill(25000)]);
  await app.check('milestone-20k',false);
  assert.deepEqual(controls(app), [true,false,false]);
  await app.focus('gold');
  await app.check('milestone-20k',true);
  await app.click('optimize-a'); await app.flush();
  assert.ok(app.optimizationCalls.at(-1).team.every(slot => slot.level === 20000));
  const restored = load(await app.export());
  assert.deepEqual(controls(restored), [true,true,false]);
  assert.equal(Number(restored.elements.get('all-level').value),20000);
  await restored.click('milestone-10k');
  assert.deepEqual(controls(restored), [false,false,false]);
  assert.ok(restored.state().focusTeams.gold.teams.a.every(slot => slot.level === 10000));
  assert.equal(restored.state().focusTeams.energy.teams.a[0].level,4200);
  await restored.check('suggest-on-milestone-change',true);
  await restored.focus('experience');
  await restored.check('milestone-25k',true);
  await restored.flush();
  const search = restored.optimizationCalls.at(-1);
  assert.equal(search.focus,'experience');
  assert.equal(search.settings.experienceSupportLevel,25000);
  assert.deepEqual(search.team.slice(0,3).map(slot=>slot.level),[4300,4300,25000]);
});

test('versions 3–5 independently copy Energy A/B into Power Mage focus without changing existing lineups', async () => {
  for (const version of [3, 4, 5]) {
    const old = fixture(); old.version = version; old.focus = 'energy';
    delete old.focusTeams.powerMageEnergy;
    old.focusTeams.energy.teams = {
      a: [slot('captain', 10000, true, 'milestone'), slot('arbalest', 4321, false, 'synergy')],
      b: [slot('militia', 75, false, 'skill')]
    };
    old.focusTeams.energy.names = {a: 'My wave A', b: 'My wave B'};
    old.focusTeams.energy.attackers = {a: 1, b: 0};
    const app = load(old), saved = app.state();
    assert.equal(saved.version, 24);
    assert.deepEqual(saved.focusTeams.powerMageEnergy, saved.focusTeams.energy);
    for (const focus of focuses.filter(key => !['powerMageEnergy', 'damageBuffSwap'].includes(key))) {
      assert.deepEqual(saved.focusTeams[focus].teams, old.focusTeams[focus].teams);
      assert.deepEqual(saved.focusTeams[focus].names, old.focusTeams[focus].names);
      if (version === 5) assert.deepEqual(saved.focusTeams[focus], old.focusTeams[focus]);
    }
    assert.equal(app.elements.get('migration-notice').hidden, false);
    assert.match(app.elements.get('migration-description').textContent, /independent copies/);
    await app.focus('powerMageEnergy');
    await app.change('teams', {level: 'a:0'}, 9876);
    await app.change('teams', {name: 'b'}, 'Power Mage B');
    await app.click('teams', {lock: 'a:0'});
    await app.focus('energy');
    assert.deepEqual(app.state().focusTeams.energy, saved.focusTeams.energy);
    await app.focus('powerMageEnergy');
    const exported = await app.export(), reloaded = load(exported), imported = load();
    await imported.import(exported);
    assert.deepEqual(reloaded.state(), exported);
    assert.deepEqual(imported.state(), exported);
    assert.equal(reloaded.elements.get('migration-notice').hidden, true);
  }
});

test('wave income shows the factors behind an Energy score and handles an empty comparison lineup', () => {
  const initial = fixture();
  initial.focus = 'energy';
  initial.settings.baseEnergy = 250;
  initial.settings.baseOverflow = 20;
  initial.focusTeams.energy.teams = {a:[slot('ninja'), slot('arbalest'), slot('militia')], b:[]};
  const app = load(initial);
  const wave = app.elements.get('wave-energy-report').innerHTML;
  const cells = [...wave.matchAll(/data-wave-energy-factor="a:\d+" title="([^"]+)"/g)]
    .map(([, value]) => Number(value.replaceAll(',', '')));
  const [base, income, incomeFactor, superChance, superAmount, superSpill, ultraChance, ultraAmount, ultraSpill,
    divineChance, divineAmount, divineSpill, payout, score] = cells;
  assert.equal(cells.length, 14);
  assert.equal(base, 250);
  assert.ok(income > 0 && superAmount > 1 && ultraAmount > 1 && payout > 1);
  assert.ok(superChance >= 100 && ultraChance >= 100 && divineChance >= 0);
  const divine = 1 + Math.min(1, divineChance/100) * (3 * divineAmount * divineSpill - 1);
  assert.ok(Math.abs(payout - 1.2 * superAmount * superSpill * ultraAmount * ultraSpill * divine) < 1e-5 * payout);
  const expected = app.evaluationCalls.at(-2).result.metrics.energy;
  assert.ok(Math.abs(score - expected) < expected * 1e-6);
  assert.ok(Math.abs((base + income) * incomeFactor * payout - expected) < expected * 1e-5);
  assert.match(wave, /data-wave-energy-factor="b:13" title="0"/);
  assert.match(wave, /empty lineup scores zero/i);
});

test('Power Mage focus shows global factors and routes team and tile suggestions without attacker search', async () => {
  const initial = fixture(); initial.focus = 'powerMageEnergy';
  initial.settings.maxTier = 9;
  initial.focusTeams.powerMageEnergy.teams = {
    a: [slot('captain', 10000, true), slot('arbalest', 10000)],
    b: [slot('captain', 10000), slot('militia', 10000)]
  };
  initial.focusTeams.powerMageEnergy.attackers = {a: 0, b: 0};
  const app = load(initial), beforeEnergy = clone(app.state().focusTeams.energy);
  assert.match(app.elements.get('focus-controls').innerHTML, /Energy \+ Power Mages/);
  assert.doesNotMatch(app.elements.get('teams').innerHTML, /data-attacker=|data-leveling-target=|attacker-row/);
  assert.equal(app.elements.get('attacker-search-option').hidden, true);
  const table = app.elements.get('power-mage-comparison');
  assert.equal(table.hidden, false);
  assert.match(table.innerHTML, /Wave energy index × Power Mage Energy factor/);
  assert.match(table.innerHTML, /relative index/);
  for (const [index, call] of app.evaluationCalls.slice(-2).entries()) {
    const key = index ? 'b' : 'a', factor = call.result.global.total['Power Mage Energy'];
    assert.ok(factor > 1, 'fixture should have a real global Power Mage Energy bonus');
    assert.equal(call.result.metrics.powerMageEnergy, call.result.metrics.energy * factor);
    for (const [row, value] of [call.result.metrics.energy, factor, call.result.metrics.powerMageEnergy].entries()) {
      const cell = table.innerHTML.match(new RegExp(`data-power-mage-factor="${key}:${row}" title="([^"]+)"`));
      assert.ok(cell);
      const shown = Number(cell[1].replaceAll(',', ''));
      assert.ok(Math.abs(shown - value) <= 1e-6 * Math.max(1, Math.abs(value)));
    }
  }
  await app.click('teams', {suggestTiles: 'a'}); await app.flush();
  const suggestion = [slot('captain', 9000), slot('arbalest', 8000)];
  app.suggest(suggestion); await app.click('optimize'); await app.flush();
  assert.deepEqual(app.optimizationCalls.map(call => [call.method, call.focus]),
    [['optimizePlacements', 'powerMageEnergy'], ['optimizeTeam', 'powerMageEnergy']]);
  assert.ok(app.optimizationCalls.every(call => call.settings.damageHero !== 'best' && call.settings.goldHero !== 'best'));
  assert.ok(app.optimizationCalls.every(call => JSON.stringify(call.settings.requiredHeroes) === JSON.stringify(['captain'])));
  assert.deepEqual(app.state().focusTeams.powerMageEnergy.teams.b, suggestion);
  assert.deepEqual(app.state().focusTeams.energy, beforeEnergy);
  assert.equal(app.elements.get('alert').hidden, true);
  await app.focus('energy');
  assert.equal(table.hidden, true);
});

test('one top-level focus drives the support results and comparison without modifying any lineup', async () => {
  const app = load();
  await app.focus('experience'); // Let the XP planner choose its initial attacker.
  const original = app.state();
  for (const focus of [...focuses, 'immortal']) {
    await app.focus(focus);
    const saved = app.state(), buttons = app.elements.get('focus-controls').innerHTML;
    assert.equal(saved.focus, focus);
    const active = [...buttons.matchAll(/<button\b[^>]*aria-pressed="true"[^>]*>/g)].map(match => match[0]);
    assert.equal(active.length, 1);
    assert.ok(active[0].includes(`data-focus="${focus}"`));
    assert.doesNotMatch(app.elements.get('support-sort')?.innerHTML || '', /data-support-sort=/);
    assert.deepEqual(saved.focusTeams, original.focusTeams);
    assert.deepEqual(saved.immortal.teams, original.immortal.teams);
  }
});

// Let pending Promise-based rankings finish without running the simulated suggestion timers.
const settleRankings = () => new Promise(resolve => setImmediate(resolve));

function supportRankingRows(app) {
  const table = app.elements.get('support-table').innerHTML;
  return [...table.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/g)].flatMap(([, row]) => {
    const hero = row.match(/data-support-hero="([^"]+)"/);
    if (!hero) return [];
    const rank = row.match(/class="numeric support-rank">([^<]+)/);
    const score = row.match(/class="numeric support-sorted-value"[^>]*title="([^"]+)"/);
    const numericRank = Number(rank?.[1].replaceAll(',', ''));
    const numericScore = Number(score?.[1].replaceAll(',', ''));
    return [{id: hero[1], rank: Number.isFinite(numericRank) ? numericRank : null,
      score: Number.isFinite(numericScore) ? numericScore : null}];
  });
}

function assertSupportRankingValues(app) {
  const state = app.state(), panel = state.focusTeams[state.focus];
  const key = app.elements.get('support-team').value;
  const heroAscensions = {...state.settings.heroAscensions};
  for (const [id, values] of Object.entries(panel.ascensionOverrides?.[key] || {}))
    heroAscensions[id] = {...heroAscensions[id], ...values};
  const damage = ['damage','damageBuffSwap'].includes(state.focus);
  const metric = damage ? 'damageWithSupport' : state.focus;
  const report = app.engine.rankMilestoneSupport({...state.settings, heroAscensions,
    ...(state.focus === 'damage' ? {damageKillStacks:panel.damageKillStacks, damageRollPercent:panel.damageRollPercent, damageSupportSeconds:panel.damageSupportSeconds} : {}),
    damageSupportMode: state.focus === 'damageBuffSwap' ? 'debuffs' : 'all'}, state.supportRanking);
  const rows = supportRankingRows(app);
  assert.ok(rows.length > 0);
  const all = Array.from(report.heroes).sort((a,b) => b.multipliers[metric] - a.multipliers[metric] || a.name.localeCompare(b.name));
  assert.deepEqual(rows.map(row => row.id), all.filter(hero => rows.some(row => row.id === hero.id)).map(hero => hero.id));
  for (const row of rows) {
    const hero = all.find(item => item.id === row.id);
    assert.equal(row.rank, hero.ranks[metric]);
    assert.ok(Math.abs(row.score / hero.multipliers[metric] - 1) < 1e-6, `${row.id} should display ${metric} for Team ${key}`);
  }
  return report;
}

test('the focus filters all support candidates down to one score and exposes Power Mage milestone contributions', async () => {
  const app = load();
  await app.focus('experience');
  await app.change('support-xp-mode', null, 'milestones');
  const teams = app.state().focusTeams;
  for (const focus of focuses) {
    await app.focus(focus);
    const rows = supportRankingRows(app);
    assert.equal(rows.length, 42);
    assert.equal(new Set(rows.map(row => row.id)).size, 42);
    const header = app.elements.get('support-table').innerHTML.match(/<thead>([\s\S]*?)<\/thead>/)[1];
    assert.equal((header.match(/<th\b/g) || []).length, 3, 'only rank, hero and the active score belong in the table');
    assertSupportRankingValues(app);
  }
  await app.focus('powerMageEnergy');
  await app.click('support-rankings', {supportHero: 'captain'});
  assert.match(app.elements.get('support-hero-details').innerHTML, /Power Mage Energy/);
  assert.deepEqual(app.state().focusTeams, teams);
});

test('the lineup filter includes each deployed hero once, keeps full-pool ranks and follows Team A or B', async () => {
  const saved = fixture(), panel = saved.focusTeams.energy;
  panel.teams = {a:[slot('hunter'),slot('hunter'),slot('druid')], b:[slot('hunter'),slot('wizard')]};
  panel.ascensionOverrides = {b:{hunter:{globalEnergyIncomeLevel:5}}};
  saved.supportRanking.sort = 'damage';
  const app = load(saved);
  const pool = supportRankingRows(app);
  const lookup = (rows,id) => rows.find(row => row.id===id);
  assert.equal(pool.length,42);
  assert.equal(app.elements.get('support-team').value,'a');
  await app.check('support-lineup-only',true);
  const a = supportRankingRows(app);
  assert.deepEqual(a.map(r=>r.id).sort(),['druid','hunter']);
  assert.deepEqual(lookup(a,'hunter'),lookup(pool,'hunter'));
  await app.change('support-team',null,'b');
  const b = supportRankingRows(app);
  assert.deepEqual(b.map(r=>r.id).sort(),['hunter','wizard']);
  assert.ok(lookup(b,'hunter').score>lookup(a,'hunter').score);
  assertSupportRankingValues(app);
  await app.check('support-global-ascensions', false);
  assert.equal(lookup(supportRankingRows(app), 'hunter').score, lookup(a, 'hunter').score);
  await app.check('support-global-ascensions', true);
  await app.click('support-rankings',{supportHero:'hunter'});
  app.elements.get('support-search').value='Wiz';
  await app.elements.get('support-search').dispatch('input');
  assert.deepEqual(supportRankingRows(app).map(r=>r.id),['wizard']);
  app.elements.get('support-search').value='absent';
  await app.elements.get('support-search').dispatch('input');
  assert.equal(supportRankingRows(app).length,0);
  assert.match(app.elements.get('support-table').innerHTML,/no|empty/i);
  assert.deepEqual(app.state().focusTeams.energy.teams,panel.teams);
  assert.deepEqual(app.state().focusTeams.energy.ascensionOverrides,panel.ascensionOverrides);
  app.elements.get('support-search').value='';
  await app.elements.get('support-search').dispatch('input');
  const exported=await app.export(), imported=load(); await imported.import(exported);
  for (const restored of [load(exported),imported]) {
    assert.equal(restored.elements.get('support-team').value,'b');
    assert.equal(restored.elements.get('support-lineup-only').checked,true);
    assert.deepEqual(supportRankingRows(restored),b);
  }
});

test('both XP team rankings default to the all-hero partner reduction and remember the saved-level alternative', async () => {
  const saved=fixture();
  delete saved.supportRanking.xpAssumeReduction;
  saved.supportRanking.xpMode='climb';
  saved.settings.requirementReduction=0;
  saved.settings.heroAscensions={templar:{synergyReductionLevel:0},ranger:{synergyReductionLevel:1}};
  const original=clone(saved.settings.heroAscensions);
  const app=load(saved), control='support-xp-assume-reduction';
  await app.focus('experience');
  await settleRankings();
  const partners={requires:['dicemaster','sniper']};
  function checkRanking(view, calls, enabled) {
    const {settings}=calls.at(-1);
    assert.equal(view.elements.get(control+'-field').hidden,false);
    assert.equal(view.elements.get(control).checked,enabled);
    assert.equal(settings.assumeAllSynergyReductions===true,enabled);
    assert.equal(view.engine.synergyPartnersNeeded('templar',partners,settings),enabled?1:2);
    assert.equal(view.engine.synergyPartnersNeeded('ranger',partners,settings),1);
    assert.equal(view.engine.synergyPartnersNeeded('wizard',partners,settings),enabled?1:2);
  }
  checkRanking(app,app.xpClimbCalls,true);
  assert.equal(app.state().supportRanking.xpAssumeReduction,true);
  await app.change('support-xp-mode',null,'team');
  await settleRankings();
  checkRanking(app,app.xpRankingCalls,true);
  await app.check(control,false);
  await settleRankings();
  checkRanking(app,app.xpRankingCalls,false);
  const exported=await app.export();
  assert.equal(exported.supportRanking.xpAssumeReduction,false);
  assert.deepEqual(exported.settings.heroAscensions,original);
  assert.equal(exported.settings.requirementReduction,0);
  assert.equal(exported.settings.assumeAllSynergyReductions,undefined);

  const restored=load(exported);
  await settleRankings();
  checkRanking(restored,restored.xpRankingCalls,false);
  await restored.change('support-xp-mode',null,'climb');
  await settleRankings();
  checkRanking(restored,restored.xpClimbCalls,false);
  await restored.check(control,true);
  await settleRankings();
  checkRanking(restored,restored.xpClimbCalls,true);
  const reenabled=await restored.export();
  assert.equal(reenabled.supportRanking.xpAssumeReduction,true);
  assert.deepEqual(reenabled.settings.heroAscensions,original);
  assert.equal(reenabled.settings.assumeAllSynergyReductions,undefined);
  await restored.change('support-xp-mode',null,'milestones');
  assert.equal(restored.elements.get(control+'-field').hidden,true);
  await restored.focus('gold');
  assert.equal(restored.elements.get(control+'-field').hidden,true);
  for(const view of [app,restored]) {
    const ordinary=view.evaluationCalls.filter(call=>call.settings.experienceLeveler!=null);
    assert.ok(ordinary.length,'normal Experience A/B evaluations ran');
    for(const {settings} of ordinary) {
      assert.notEqual(settings.assumeAllSynergyReductions,true);
      assert.equal(view.engine.synergyPartnersNeeded('templar',partners,settings),2);
    }
  }
});

test('Experience ranks who to level on the selected team and keeps ranking previews out of saved lineups', async () => {
  const saved = fixture(), panel = saved.focusTeams.experience;
  panel.teams = {a:[slot('archer'),slot('ballista'),slot('veteran')], b:[slot('viking'),slot('archer'),slot('veteran')]};
  panel.levelingTargets = {a:0, b:1};
  panel.ascensionOverrides = {b:{archer:{milestoneLevel:2}}};
  const lineups = clone(panel.teams);
  const ranked = (team, settings, allowed, {level}) => {
    const rows = ['wizard','archer'].map((id,i) => {
      const trial = team.map((s,j) => j === 0 ? {...s,id,level} : {...s});
      return {id, name:i ? 'Archer' : 'Wizard', rank:i+1, score:level*(i ? 2 : 3), team:trial,
        levelerIndex:0, attackerIndex:1, attackerId:trial[1].id, attackerTile:trial[1].tile,
        levelerTile:trial[0].tile, styleId:'expFactory', shared:true, shareChance:1,
        changedSlot:0, reason:null, synergies:[{ownerId:id,ownerIndex:0,tier:2,type:'Super Exp Amount',
          value:40,global:true,requires:['veteran'],candidateOwned:true,candidateEnabled:true}]};
    });
    return {level,baseTeam:team,baseScore:1000,baseLevelerIndex:settings.experienceLeveler,rows};
  };
  const app = load(saved, ranked);
  await app.focus('experience');
  await app.change('support-xp-mode',null,'team');
  await settleRankings();
  assert.equal(app.elements.get('support-xp-mode').value, 'team');
  assert.match(app.elements.get('support-heading').textContent, /who to level next/i);
  assert.match(app.elements.get('support-table').innerHTML, /XP per boss/i);
  assert.equal(app.elements.get('support-xp-settings').hidden, true);
  assert.deepEqual(supportRankingRows(app).map(row => [row.id, row.rank, row.score]),
    [['wizard',1,30000],['archer',2,20000]]);
  const first = app.xpRankingCalls.at(-1);
  assert.equal(first.level, 10000);
  assert.deepEqual(first.team.map(s => s.id),lineups.a.map(s => s.id));
  assert.deepEqual(first.allowed.slice().sort(),saved.allowed.slice().sort());
  assert.equal(app.elements.get('support-xp-base').hidden, false);
  assert.match(app.elements.get('support-xp-base-lineup').innerHTML, /archer/i);
  const count = app.xpRankingCalls.length;
  await app.click('support-rankings',{supportHero:'wizard'});
  const details = app.elements.get('support-hero-details').innerHTML;
  assert.match(details,/ballista/i);
  assert.match(details,/super (?:exp|xp) amount/i);
  await app.check('support-lineup-only',true);
  assert.deepEqual(supportRankingRows(app).map(row => row.id),['archer']);
  app.elements.get('support-search').value='missing';
  await app.elements.get('support-search').dispatch('input');
  assert.equal(supportRankingRows(app).length,0);
  app.elements.get('support-search').value='';
  await app.elements.get('support-search').dispatch('input');
  await app.check('support-lineup-only',false);
  await settleRankings();
  assert.equal(app.xpRankingCalls.length, count, 'selecting, searching and filtering reuse the computed report');

  await app.change('support-team',null,'b');
  await settleRankings();
  const second = app.xpRankingCalls.at(-1);
  assert.deepEqual(second.team.map(s => s.id),lineups.b.map(s => s.id));
  assert.equal(second.settings.heroAscensions.archer.milestoneLevel,2);
  await app.change('support-xp-team-level',null,1);
  await settleRankings();
  assert.equal(app.xpRankingCalls.at(-1).level,1);
  assert.deepEqual(supportRankingRows(app).map(row=>row.score),[3,2]);
  await app.change('support-xp-team-level',null,2750);
  await settleRankings();
  assert.equal(app.xpRankingCalls.at(-1).level,2750);
  assert.deepEqual(supportRankingRows(app).map(row => row.score),[8250,5500]);
  assert.deepEqual(app.state().focusTeams.experience.teams, lineups);
  await app.change('support-xp-mode',null,'milestones');
  assert.equal(app.elements.get('support-xp-settings').hidden,false);
  const exported = await app.export(), restored = load(exported, ranked);
  assert.equal(restored.elements.get('support-xp-mode').value,'milestones');
  await restored.change('support-xp-mode',null,'team');
  await settleRankings();
  assert.equal(restored.elements.get('support-team').value,'b');
  assert.equal(restored.xpRankingCalls.at(-1).level,2750);
  assert.deepEqual(restored.state().focusTeams.experience.teams,lineups);
});

test('Experience registry imports use the selected preset, permanent rank and bought support level for the climb', async () => {
  const app = load(fixture());
  await app.focus('experience');
  const initial = app.state();
  const team = [
    {...slot('archer',16025,false,'normal'),rank:5100,combatStyle:'grandMaster'},
    {...slot('veteran',15012,false,'milestone'),rank:4501,combatStyle:'tycoon'},
    {...slot('ballista',14575,false,'experience'),rank:1075,combatStyle:'expFactory'}
  ];
  const preset = {name:'XP Team',team,attackerIndex:0};
  const data = {presets:[{name:'GoldPush',team:[],unsupportedReason:'Unsupported style'}],
    experiencePresets:[{name:'Other Snow Fort team',team:[],unsupportedReason:'Unknown style'},preset],
    accountGold:{superChance:11,ultraChance:8}, heroChances:{archer:[3,2]},
    accountExperience:{superChance:0,ultraChance:0,superAmount:1,ultraAmount:1,heroAttributes:{}},
    experienceSkillPowerProfile:{accountFlat:0,runePercent:0,spellLevel:0,heroAttributes:{}},
    heroAscensions:{archer:{milestoneLevel:2}},heroAscensionCounts:{archer:2,veteran:4,ballista:3},
    heroRanks:{archer:5100,veteran:4501,ballista:1075},settings:{milestoneScale:1.875},
    experienceSettings:{experienceMilestoneTilePercent:14,experienceSynergyTilePercent:0},
    milestoneTilePercent:20,synergyTilePercent:10,skillTilePercent:20};
  await app.openGameSave(data);
  assert.equal(app.elements.get('gold-save-preset').value,'1');
  assert.equal(app.elements.get('save-xp-leveler-field').hidden,false);
  assert.equal(Number(app.elements.get('save-xp-leveler').value),2,'the only dedicated leveling style identifies Ballista');
  await app.change('save-xp-leveler',null,0);
  assert.equal(app.elements.get('gold-save-apply').disabled,true,'Ballista cannot keep its leveling style as a support');
  await app.change('save-xp-leveler',null,2);
  assert.equal(app.elements.get('gold-save-apply').disabled,false);
  await app.click('gold-save-apply');
  const saved=app.state(), panel=saved.focusTeams.experience;
  assert.equal(saved.focus,'experience');
  assert.equal(panel.names.a,'XP Team');
  assert.deepEqual(saved.settings.goldGameProfile.heroChances.archer,[3,2]);
  assert.deepEqual(saved.settings.chanceReferences.gold.totals,[11,8,0]);
  assert.equal(panel.levelingTargets.a,2);
  assert.equal(panel.experienceOptions.a.supportLevel,14575);
  assert.equal(panel.experienceOptions.a.attacker,'best');
  assert.equal(panel.experienceOptions.a.style,'auto');
  assert.deepEqual(panel.teams.a.map(s=>[s.id,s.level,s.tile]),
    [['archer',16025,'normal'],['veteran',15012,'milestone'],['ballista',1075,'experience']]);
  assert.equal(panel.teams.a[1].combatStyle,'tycoon');
  assert.deepEqual(panel.teams.b,initial.focusTeams.experience.teams.b);
  assert.deepEqual(saved.focusTeams.gold,initial.focusTeams.gold);
  assert.deepEqual(saved.settings.heroAscensionCounts,data.heroAscensionCounts);
  assert.deepEqual(saved.settings.heroRanks,data.heroRanks);
  assert.equal(Number(app.elements.get('xp-milestone-tile-percent').value),14);
  assert.equal(Number(app.elements.get('xp-synergy-tile-percent').value),0);

  await app.change('xp-climb-cycle',null,'nextEligible');
  await settleRankings();
  assert.deepEqual(app.xpClimbCalls.at(-1).settings.heroAscensionCounts,{archer:3,veteran:4,ballista:3});
  assert.deepEqual(app.state().settings.heroAscensionCounts,data.heroAscensionCounts);
  const restored=load(await app.export());
  await settleRankings();
  assert.equal(restored.elements.get('xp-climb-cycle').value,'nextEligible');
  assert.deepEqual(restored.xpClimbCalls.at(-1).settings.heroAscensionCounts,{archer:3,veteran:4,ballista:3});
  assert.equal(restored.xpClimbCalls.at(-1).settings.experienceMilestoneTilePercent,14);
  assert.equal(restored.xpClimbCalls.at(-1).settings.experienceSynergyTilePercent,0);
  assert.deepEqual(restored.state().focusTeams.experience.teams.a,panel.teams.a);
  await restored.change('support-xp-mode',null,'team');
  await settleRankings();
  assert.equal(restored.elements.get('xp-climb-cycle-field').hidden,true);
  assert.deepEqual(restored.xpRankingCalls.at(-1).settings.heroAscensionCounts,data.heroAscensionCounts);
});

test('Experience milestone and synergy tile inputs migrate, update both teams, and round-trip an explicit zero', async () => {
  const input=fixture();
  delete input.settings.experienceMilestoneTilePercent;
  delete input.settings.experienceSynergyTilePercent;
  const app=load(input);
  await app.focus('experience');
  assert.equal(Number(app.elements.get('xp-milestone-tile-percent').value),20);
  assert.equal(Number(app.elements.get('xp-synergy-tile-percent').value),10);
  await app.change('xp-milestone-tile-percent',null,0);
  await app.change('xp-synergy-tile-percent',null,6);
  await settleRankings();
  const tilePercents = settings => [settings.experienceMilestoneTilePercent,settings.experienceSynergyTilePercent];
  assert.deepEqual(app.evaluationCalls.slice(-2).map(call=>tilePercents(call.settings)),[[0,6],[0,6]]);
  assert.deepEqual(tilePercents(app.xpClimbCalls.at(-1).settings),[0,6]);
  const exported=await app.export();
  assert.deepEqual(tilePercents(exported.settings),[0,6]);
  const imported=load(); await imported.import(exported);
  assert.deepEqual(tilePercents(imported.state().settings),[0,6]);
  assert.equal(Number(imported.elements.get('xp-milestone-tile-percent').value),0);
  assert.equal(Number(imported.elements.get('xp-synergy-tile-percent').value),6);
  assert.deepEqual(imported.state().focusTeams.experience.teams,exported.focusTeams.experience.teams);
});

test('a registry preset loads Skill Power attributes into XP evaluations, rankings and saved settings', async () => {
  const app=load(fixture());
  await app.focus('experience');
  assert.equal(app.elements.get('xp-skill-power-mode').value,'captured');
  const prefabs=Array(28).fill(null);
  prefabs[13]={rank:1,ascensionLevel:1};
  prefabs[27]={rank:5000,ascensionLevel:1,activeAttributePreset:1,rankSkillPower:2,rankSkillPower2:1,
    rankSkillPower_p2:7,rankSkillPower2_p2:4};
  const slotData=(heroId,placementNum,activeAttributePreset,combatStyle)=>({
    heroId,placementNum,activeAttributePreset,combatStyle,level:15000,targetSkillSupport:heroId===27
  });
  const archer=slotData(27,0,2,28),druid=slotData(13,1,1,0);
  const save={listHeroDataPrefabs:prefabs,map1PresetNames:['XP','XP conflicting'],
    map1Preset1HeroData:[archer,druid],map1Preset2HeroData:[archer,druid,slotData(27,2,1,28)],
    prestigeSkillPower:12,runeMasterSkillPowerPct:10,spellHeroSkillPower:25};
  const registry=registryExport(save);
  await app.openGameSaveFile(registry);
  await app.click('gold-save-apply'); await settleRankings();
  const profile={accountFlat:12,runePercent:10,spellLevel:25,heroAttributes:{archer:{primary:7,secondary:4}}};
  assert.deepEqual(app.state().settings.experienceSkillPowerProfile,profile);
  assert.equal(app.elements.get('xp-skill-power-mode').value,'lineup');
  assert.equal(app.elements.get('xp-skill-power-spell').checked,false);
  await app.check('xp-skill-power-spell',true); await settleRankings();
  const applied=app.xpClimbCalls.at(-1).settings;
  assert.deepEqual(applied.experienceSkillPowerProfile,profile);
  assert.equal(applied.experienceSkillPowerSpell,true);
  assert.equal(applied.experienceSkillPowerMode,'lineup');
  const reloaded=load(await app.export());
  assert.equal(reloaded.elements.get('xp-skill-power-spell').checked,true);
  assert.deepEqual(reloaded.state().settings.experienceSkillPowerProfile,profile);
  await reloaded.change('xp-skill-power-mode',null,'captured');
  await reloaded.change('xp-skill-fields',{xpSkillField:'experienceArcherBonus'},7500);
  const manual=load(await reloaded.export());
  assert.equal(manual.elements.get('xp-skill-power-mode').value,'captured');
  assert.equal(manual.state().settings.experienceArcherBonus,7500);
  await manual.openGameSaveFile(registry);
  await manual.change('gold-save-preset',null,1);
  await manual.click('gold-save-apply');
  assert.equal(manual.state().settings.experienceSkillPowerMode,'captured','conflicting Archer attributes need the captured mode');
  assert.equal(manual.state().settings.experienceSkillPowerProfile,null);
  assert.equal(manual.state().settings.experienceArcherBonus,7500);
});

test('Suggest team A evaluates live Skill Power for Druid and another selected XP recipient',async()=>{
  const saved=fixture();
  saved.focus='experience';
  delete saved.settings.experienceSkillPowerMode;
  Object.assign(saved.settings,{experienceArcherCoverage:100,experienceVeteranStacks:0,
    experienceSkillPowerProfile:{accountFlat:12,runePercent:0,spellLevel:0,heroAttributes:{}}});
  saved.allowed=['archer','ballista','veteran','viking','templar','druid'];
  saved.focusTeams.experience.teams.a=['archer','ballista','veteran','viking','druid'].map(id=>slot(id,id==='druid'?1:15000));
  saved.focusTeams.experience.levelingTargets.a=4;
  saved.focusTeams.experience.experienceOptions.a.supportLevel=15000;
  const app=load(saved);
  app.engine.optimizeTeam=app.realOptimizeTeam;
  for(const id of ['druid','templar']){
    await app.change('teams',{levelingTarget:'a'},'hero:'+id);
    await app.click('optimize-a'); await app.flush();
    const panel=app.state().focusTeams.experience;
    const team=panel.teams.a;
    assert.equal(team[panel.levelingTargets.a].id,id);
    const call=app.evaluationCalls.slice(-2)[0];
    assert.deepEqual(call.team,team);
    assert.equal(call.settings.experienceSkillPowerMode,'lineup');
    assert.deepEqual(Array.from(call.result.experienceSkills.skills,x=>x.id).sort(),['archer','ballista','veteran']);
    assert.ok(call.result.experienceSkills.skills.every(x=>Number.isFinite(x.skillPower)));
    const score=app.engine.makeScorer(call.settings,'experience',team)(team);
    assert.ok(Math.abs(score/call.result.metrics.experience-1)<1e-10);
  }
});

test('account climbs migrate to equal XP costs at the checked milestone and can still use saved ascensions', async () => {
  const old=load().state();
  old.version=22;
  old.focus='experience';
  old.allowed=['paladin','witch'];
  Object.assign(old.settings,{milestoneRunLevel:15000,experienceWave:75000,mapId:'none',
    heroAscensionCounts:{paladin:3,witch:7,archer:5,ballista:2,veteran:0},
    heroCopies:{paladin:1,witch:1,archer:1,ballista:1,veteran:1}});
  Object.assign(old.supportRanking,{xpClimbCycle:'current',xpClimbLevelMode:'suggest',xpClimbSupportLevel:10000,selectedHero:'archer'});
  const engine=load().engine;
  const app=load(old,null,engine.rankExperienceClimb);
  await settleRankings();
  const details=app.elements.get('support-hero-details'), context=app.elements.get('support-context');
  const last=()=>app.xpClimbCalls.at(-1);
  assert.deepEqual(last().options,{scope:'account',levelMode:'permanent',addedHeroLevel:15000,costMode:'standard'});
  assert.deepEqual(last().settings.heroAscensionCounts,old.settings.heroAscensionCounts);
  assert.equal(last().settings.experienceWave,85000);
  assert.match(context.textContent,/15,000/);
  assert.match(context.textContent,/85,000/);
  assert.equal(app.elements.get('xp-climb-cycle').value,'standard');
  assert.doesNotMatch(app.elements.get('support-table').innerHTML,/Ascension count/);
  assert.match(details.innerHTML,/Same XP cost for every hero/);
  assert.match(details.innerHTML,/Share of XP/);
  assert.match(details.innerHTML,/5\.27%/);
  assert.match(details.innerHTML,/Mastery 0\/10/);
  assert.match(details.innerHTML,/Mastery 10\/10 · Mark ×553\.5/);
  const baseline=supportRankingRows(app);
  await app.change('ascension-hero',null,'archer');
  await app.change('ascension-count',null,12);
  await app.change('hero-rank',null,1);
  await settleRankings();
  assert.deepEqual(supportRankingRows(app),baseline);
  await app.change('xp-climb-cycle',null,'current');
  await settleRankings();
  assert.equal(last().options.costMode,undefined);
  assert.match(app.elements.get('support-table').innerHTML,/Ascension count/);
  assert.match(details.innerHTML,/Ascension 12/);
  assert.match(details.innerHTML,/Total XP needed/);
  assert.notDeepEqual(supportRankingRows(app),baseline);
  await app.click('support-rankings',{supportHero:'paladin'});
  assert.match(details.innerHTML,/Ascension 3/);
  assert.match(details.innerHTML,/Paladin’s XP milestones/);
  assert.match(details.innerHTML,/Divine XP Amount/);
  assert.match(details.innerHTML,/\+50%/);
  await app.click('milestone-10k');
  await settleRankings();
  assert.equal(last().options.addedHeroLevel,10000);
  assert.doesNotMatch(details.innerHTML,/Divine XP Amount/);
  await app.change('xp-climb-level-mode',null,'suggest');
  await app.check('milestone-20k',true);
  await settleRankings();
  assert.deepEqual(last().options,{scope:'account',levelMode:'permanent',addedHeroLevel:20000});
  assert.match(details.innerHTML,/Divine XP Amount/);
  assert.match(details.innerHTML,/Skill Power/);
  await app.check('milestone-25k',true);
  await settleRankings();
  assert.equal(last().options.addedHeroLevel,25000);
  assert.match(details.innerHTML,/Divine XP Chance/);
  assert.deepEqual(app.state().settings.heroAscensionCounts,{...old.settings.heroAscensionCounts,archer:12});
  await app.change('xp-skill-fields',{xpSkillField:'experienceWave'},75000);
  assert.equal(load(await app.export()).state().settings.experienceWave,75000);
  old.settings.experienceWave=61000;
  delete old.supportRanking.xpClimbSupportLevel;
  const restored=load(old).state();
  assert.equal(restored.supportRanking.xpClimbSupportLevel,15000);
  assert.equal(restored.settings.experienceWave,61000);
});

test('whole-climb rankings show lower effort first and explain the selected hero at each earning stage', async () => {
  const saved = fixture(), xp = saved.focusTeams.experience;
  delete saved.supportRanking.xpMode;
  delete saved.supportRanking.xpClimbLevelMode;
  delete saved.supportRanking.xpClimbSupportLevel;
  saved.supportRanking.lineupOnly=true;
  xp.teams = {a:[slot('archer'),slot('veteran'),slot('ballista'),slot('ranger')],
    b:[slot('hunter'),slot('veteran'),slot('ballista'),slot('ranger')]};
  xp.levelingTargets = {a:0,b:0};
  xp.ascensionOverrides = {b:{veteran:{milestoneLevel:3}}};
  const climb = (_team, _settings, _allowed, options) => {
    const supports=['archer','veteran','ballista','ranger'].map(id=>slot(id,options.addedHeroLevel));
    const rows = ['archer','wizard'].map((id, index) => {
      const stages = [[1500,2499,1,'veteran'],[2500,4499,2,'ballista']].map(([from,to,attackerIndex,attackerId], i) => ({
        from, to, score:20+i, effort:(i+1)*10*(index+1), xpCost:200*(i+1),
        levelerIndex:0, attackerIndex, attackerId, shared:true, shareChance:1,
        styleId:'expFactory', attackerTile:'experience', levelerTile:'normal',
        supportStyles:{veteran:'grandMaster',ballista:'grandMaster',[i?'chieftain':'viking']:'tycoon'},
        changedSlot:null, team:supports.map((s,j)=>j===0?{...s,id,level:from}:
          j===3?{...s,id:i?'chieftain':'viking',tile:i?'milestone':'synergy'}:{...s}),
        synergies:[{ownerId:id,ownerIndex:0,tier:2,type:i?'Ultra Exp Amount':'Super Exp Amount',value:20,
          global:true,requires:['veteran'],candidateOwned:true,candidateEnabled:false}]
      }));
      return {id,name:index?'Wizard':'Archer',rank:index+1,relativeEffort:index+1,effort:30*(index+1),ascensionCount:index+2,stages,reason:null};
    });
    return {from:1500,to:4500,rows};
  };
  const app = load(saved, null, climb);
  await app.focus('experience');
  await settleRankings();
  assert.equal(app.elements.get('support-xp-mode').value,'climb');
  const template=fs.readFileSync(path.join(root,'index.template.html'),'utf8');
  assert.match(template,/<option value="climb">[^<]*1,500[^<]*4,500<\/option>/);
  assert.match(app.elements.get('support-context').textContent,/1,500\s*→\s*4,500/);
  assert.equal(app.elements.get('xp-climb-level-mode').value,'permanent');
  assert.equal(Number(app.elements.get('xp-climb-support-level').value),10000);
  assert.equal(app.elements.get('support-xp-base').hidden,true);
  assert.deepEqual(app.xpClimbCalls.at(-1).options,{scope:'account',levelMode:'permanent',addedHeroLevel:10000,costMode:'standard'});
  assert.equal(app.elements.get('support-lineup-controls').hidden,true);
  assert.equal(app.elements.get('support-team-field').hidden,true);
  assert.equal(app.elements.get('support-xp-team-level-field').hidden,true);
  assert.match(app.elements.get('support-table').innerHTML,/Climb effort/i);
  assert.match(app.elements.get('support-table').innerHTML,/aria-sort="ascending"/);
  assert.deepEqual(supportRankingRows(app).map(r=>[r.id,r.rank,r.score]),[['archer',1,1],['wizard',2,2]]);
  assert.equal(app.xpRankingCalls.length,0);
  assert.deepEqual(app.xpClimbCalls.at(-1).team,[]);
  const initialJobs = app.xpClimbCalls.length;
  await app.click('support-rankings',{supportHero:'wizard'});
  const details = app.elements.get('support-hero-details');
  assert.match(details.innerHTML,/support-xp-stage/);
  assert.match(details.innerHTML,/Breakdown by rank range/);
  assert.match(details.innerHTML,/1,500\s*→\s*2,500/);
  assert.match(details.innerHTML,/2,500\s*→\s*4,500/);
  assert.match(details.innerHTML,/Suggested team at rank 1,500/);
  assert.doesNotMatch(details.innerHTML,/\b1\s*→/);
  assert.match(details.innerHTML,/Ascension 3/);
  assert.match(details.innerHTML,/Super (Exp|XP) Amount/i);
  assert.match(details.innerHTML,/Viking/);
  assert.match(details.innerHTML,/Tycoon/);
  const stage = new Element('select'); stage.id = 'support-xp-stage'; stage.value = '1';
  app.elements.set(stage.id,stage);
  await details.dispatch('change',stage);
  assert.match(details.innerHTML,/Ultra (Exp|XP) Amount/i);
  assert.match(details.innerHTML,/ballista/i);
  assert.match(details.innerHTML,/Chieftain/);
  await app.check('support-lineup-only',true);
  assert.deepEqual(supportRankingRows(app).map(r=>r.id),['archer','wizard']);
  await app.check('support-lineup-only',false);
  app.elements.get('support-search').value='Wiz';
  await app.elements.get('support-search').dispatch('input');
  assert.deepEqual(supportRankingRows(app).map(r=>[r.id,r.rank]),[['wizard',2]]);
  await settleRankings();
  assert.equal(app.xpClimbCalls.length,initialJobs,'stage, hero and display filters use the same report');
  await app.change('support-team',null,'b');
  await settleRankings();
  assert.deepEqual(app.xpClimbCalls.at(-1).team,[]);
  assert.deepEqual(app.xpClimbCalls.at(-1).settings.heroAscensions,saved.settings.heroAscensions);
  assert.equal(app.xpClimbCalls.length,initialJobs);
  await app.change('xp-climb-level-mode',null,'suggest');
  await settleRankings();
  assert.equal(app.xpClimbCalls.length,initialJobs+1);
  assert.equal(app.state().supportRanking.xpClimbLevelMode,'suggest');
  assert.equal(app.xpClimbCalls.at(-1).options.levelMode,'suggest');
  await app.change('xp-climb-support-level',null,11111);
  await settleRankings();
  assert.equal(app.xpClimbCalls.length,initialJobs+2);
  assert.equal(app.xpClimbCalls.at(-1).options.addedHeroLevel,11111);
  await app.change('ascension-scope',null,'account');
  await app.change('ascension-hero',null,'wizard');
  await app.change('ascension-count',null,0);
  await settleRankings();
  assert.equal(app.xpClimbCalls.at(-1).settings.heroAscensionCounts.wizard,0);
  await app.change('ascension-count',null,'');
  assert.equal(Object.hasOwn(app.state().settings.heroAscensionCounts,'wizard'),false);
  await app.change('ascension-count',null,3);
  await app.change('ascension-count',null,-2);
  assert.equal(app.state().settings.heroAscensionCounts.wizard,3);
  await app.change('ascension-scope',null,'b');
  assert.equal(app.elements.get('ascension-count-field').hidden,true);
  await app.change('ascension-count',null,5);
  assert.equal(app.state().settings.heroAscensionCounts.wizard,3);
  const exported=await app.export(), imported=load(undefined,null,climb);
  await imported.import(exported);
  await settleRankings();
  assert.equal(imported.elements.get('support-xp-mode').value,'climb');
  assert.equal(imported.elements.get('xp-climb-level-mode').value,'suggest');
  assert.equal(Number(imported.elements.get('xp-climb-support-level').value),11111);
  assert.equal(imported.state().supportRanking.xpClimbSupportLevel,11111);
  assert.equal(imported.xpClimbCalls.at(-1).settings.heroAscensionCounts.wizard,3);
  assert.deepEqual(imported.state().focusTeams.experience.teams,xp.teams);
  for (const [stored, expected] of [['team','team'],['milestones','milestones'],['outdated','climb']]) {
    const previous=clone(exported); previous.supportRanking.xpMode=stored;
    assert.equal(load(previous,null,climb).elements.get('support-xp-mode').value,expected);
  }
  const invalid=clone(exported);invalid.supportRanking.xpClimbLevelMode='unknown';
  assert.equal(load(invalid,null,climb).state().supportRanking.xpClimbLevelMode,'permanent');
});

test('account climbs ignore team edits, locks, XP roles and trial ascensions while one-level rankings use the selected team',async()=>{
  const saved=fixture(),xp=saved.focusTeams.experience;
  saved.focus='experience';
  Object.assign(saved.supportRanking,{xpMode:'climb',team:'b',lineupOnly:true,xpClimbSupportLevel:8200});
  saved.allowed=['druid','archer','ballista','veteran','viking'];
  saved.settings.heroAscensions={veteran:{milestoneLevel:1}};
  xp.ascensionOverrides={a:{veteran:{milestoneLevel:4}},b:{veteran:{milestoneLevel:3}}};
  xp.teams.a=[slot('druid',1,true),slot('archer',2000)];
  xp.teams.b=[slot('viking',5000),slot('veteran',10000,true)];
  xp.levelingTargets={a:0,b:1};
  xp.attackers={a:null,b:null};
  xp.experienceOptions.a={style:'auto',attacker:1,supportLevel:3500,optimizeSupportStyles:false};
  xp.experienceOptions.b={style:'industrialist',attacker:'self',supportLevel:10000,optimizeSupportStyles:false};
  const app=load(saved);await settleRankings();
  const jobs=app.xpClimbCalls.length,first=app.xpClimbCalls.at(-1);
  assert.deepEqual(first.team,[]);
  assert.deepEqual(first.allowed,saved.allowed);
  assert.deepEqual(first.settings.heroAscensions,saved.settings.heroAscensions);
  assert.equal(first.settings.experienceLeveler,null);
  assert.equal(first.settings.experienceAttacker,'best');
  assert.equal(first.settings.experienceStyle,'auto');
  assert.equal(first.settings.experienceOptimizeSupportStyles,true);
  assert.equal(first.options.addedHeroLevel,8200);

  await app.click('teams',{lock:'b:1'});
  await app.change('teams',{level:'a:1'},7800);
  await app.change('teams',{levelingTarget:'b'},0);
  await app.change('teams',{xpAttacker:'b'},1);
  await app.change('teams',{xpStyle:'b'},'commander');
  await app.change('ascension-scope',null,'b');
  await app.change('ascension-hero',null,'veteran');
  await app.change('ascension-milestone',null,5);
  await settleRankings();
  assert.equal(app.state().focusTeams.experience.teams.b[1].locked,false);
  assert.equal(app.state().focusTeams.experience.ascensionOverrides.b.veteran.milestoneLevel,5);
  assert.equal(app.xpClimbCalls.length,jobs);

  await app.change('support-xp-mode',null,'team');
  await app.change('support-team',null,'b');await settleRankings();
  const one=app.xpRankingCalls.at(-1),updated=app.state().focusTeams.experience;
  assert.deepEqual(one.team,updated.teams.b);
  assert.equal(one.settings.heroAscensions.veteran.milestoneLevel,5);
  assert.equal(one.settings.experienceLeveler,0);
  assert.equal(one.settings.experienceAttacker,1);
  assert.equal(app.elements.get('support-lineup-controls').hidden,false);
  assert.equal(app.elements.get('support-team-field').hidden,false);

  const empty=clone(saved);
  Object.assign(empty.focusTeams.experience,{teams:{a:[],b:[]},levelingTargets:{a:null,b:null},showTeamB:false,teamAReady:false});
  const blank=load(empty);await settleRankings();
  assert.deepEqual(blank.xpClimbCalls.at(-1),first,'both editors may be empty without affecting the account search');
});

test('changing climb settings invalidates workers and ignores late progress and result messages',async()=>{
  const saved=fixture(),workers=[];
  saved.focus='experience';
  saved.supportRanking.xpMode='climb';
  saved.supportRanking.selectedHero='druid';
  const roster=['archer','ballista','veteran','druid','viking','wizard'];
  saved.focusTeams.experience.teams.a=roster.map(id=>slot(id));
  saved.focusTeams.experience.levelingTargets.a=3;
  class ControlledWorker {
    constructor(){this.requests=[];this.terminated=false;workers.push(this);}
    postMessage(message){this.requests.push(message);}
    terminate(){this.terminated=true;}
  }
  const reports=(team,settings)=>({from:1500,to:4500,baseTeam:team,baseLevelerIndex:settings.experienceLeveler,
    rows:roster.map((id,i)=>({id,name:id[0].toUpperCase()+id.slice(1),rank:i+1,relativeEffort:i+1,effort:i+1,
      reason:'This test candidate has no eligible slot.',stages:[]}))});
  const app=load(saved,null,reports,{WorkerClass:ControlledWorker});
  await settleRankings();
  const old=workers.slice();
  assert.ok(old.length>0 && old.length<=4);
  const first=old[0],stale=first.onmessage;
  const progress=app.elements.get('support-xp-progress');
  assert.equal(progress.hidden,false);
  assert.match(progress.textContent,/Druid · rank 1,500/);
  stale({data:{from:4000}});
  assert.match(progress.textContent,/4,?000/);
  const firstId=first.requests[0].heroId;
  assert.equal(firstId,'druid');
  const completed=reports(saved.focusTeams.experience.teams.a,{experienceLeveler:3}).rows.find(row=>row.id===firstId);
  stale({data:{row:completed}});
  assert.match(progress.textContent,/1 of 6/);
  assert.match(app.elements.get('support-context').textContent,/provisional/i);
  assert.equal(first.requests.length,2,'the live worker receives another candidate');
  await app.check('milestone-15k',true);await settleRankings();
  assert.ok(old.every(w=>w.terminated));
  const current=progress.textContent;
  stale({data:{from:3999}});
  stale({data:{row:{id:'warlock',name:'Wrong setup',rank:1,reason:'Obsolete',stages:[]}}});
  assert.equal(progress.textContent,current);
  assert.doesNotMatch(app.elements.get('support-table').innerHTML,/Wrong setup/);
  const fresh=workers.slice(old.length);
  assert.ok(fresh.length>0);
  await app.change('support-xp-mode',null,'milestones');await settleRankings();
  assert.ok(fresh.every(w=>w.terminated));
  assert.equal(progress.hidden,true);
  assert.equal(app.elements.get('support-heading').textContent,'Global support rankings');
  assert.deepEqual(app.state().focusTeams.experience.teams.a,saved.focusTeams.experience.teams.a);
});

test('the workerless climb yields between search ranges and cancels queued work when the focus changes',async()=>{
  const saved=fixture();saved.focus='experience';saved.supportRanking.xpMode='climb';
  saved.supportRanking.selectedHero='druid';
  const makeReport=team=>({from:1500,to:4500,baseTeam:team,baseLevelerIndex:0,
    rows:['archer','druid'].map(id=>({id,name:id,reason:'No eligible slot',stages:[{from:1500,to:2499},{from:2500,to:4499}]}))});
  const app=load(saved,null,makeReport,{stepThroughClimb:true}),progress=app.elements.get('support-xp-progress');
  assert.equal(progress.hidden,false);
  await app.step();
  assert.match(progress.textContent,/Druid.+2,500/);
  await app.focus('gold');
  assert.equal(progress.hidden,true);
  await app.flush();
  assert.equal(app.elements.get('support-heading').textContent,'Global support rankings');
  assert.deepEqual(app.state().focusTeams.experience.teams,saved.focusTeams.experience.teams);
});

test('Experience alone shows its saved ranking calibration and the selected hero’s XP factors', async () => {
  const app = load(), reference = {rankXp: 6.98e12, superChance: 359, ultraChance: 536, divineChance: 0};
  const legacy = app.state();
  delete legacy.supportRanking.xpReference;
  assert.deepEqual(load(legacy).state().supportRanking.xpReference, reference);

  await app.focus('experience');
  await app.change('support-xp-mode', null, 'milestones');
  await app.click('support-rankings', {supportHero: 'apprentice'});
  assert.equal(app.elements.get('support-xp-settings').hidden, false);
  assert.equal(app.elements.get('support-damage-settings').hidden, true);
  assert.equal(app.elements.get('support-rank-xp').value, '6.98T');
  assert.equal(Number(app.elements.get('support-super-xp-chance').value), 359);
  assert.equal(Number(app.elements.get('support-ultra-xp-chance').value), 536);

  const report = assertSupportRankingValues(app), rows = supportRankingRows(app);
  assert.ok(rows.find(r => r.id === 'apprentice').rank < rows.find(r => r.id === 'necromancer').rank);
  const factors = report.heroes.find(h => h.id === 'apprentice').xpFactors;
  const details = app.elements.get('support-hero-details').innerHTML;
  for (const [key, label] of Object.entries({rankXp: 'Rank XP', tierPayout: 'Expected tier payout'})) {
    const shown = details.match(new RegExp(`<tr><td>${label}</td><td>[^<]*</td><td class="numeric">×([\\d,.]+)</td></tr>`));
    assert.ok(shown && Math.abs(Number(shown[1].replaceAll(',', '')) / factors[key] - 1) < 1e-6, label);
  }
  await app.focus('gold');
  assert.equal(app.elements.get('support-xp-settings').hidden, true);
});

test('editing the XP reference updates ranking scores and round-trips without altering team settings', async () => {
  const app = load();
  await app.focus('experience');
  await app.change('support-xp-mode', null, 'milestones');
  const initial = app.state();
  const necro = () => supportRankingRows(app).find(r => r.id === 'necromancer').score;
  const before = necro();
  await app.change('support-rank-xp', null, '1.25e2');
  assert.ok(necro() > before);
  await app.change('support-rank-xp', null, '2.5T');
  await app.change('support-super-xp-chance', null, 0);
  await app.change('support-ultra-xp-chance', null, 50);
  assertSupportRankingValues(app);
  assert.deepEqual(app.state().supportRanking.xpReference, {rankXp: 2.5e12, superChance: 0, ultraChance: 50, divineChance: 0});
  assert.deepEqual(app.state().supportRanking.damageReference, initial.supportRanking.damageReference);
  assert.deepEqual(app.state().settings, initial.settings);
  assert.deepEqual(app.state().focusTeams, initial.focusTeams);

  const exported = await app.export(), imported = load();
  await imported.import(exported);
  for (const restored of [load(exported), imported]) {
    assert.equal(restored.elements.get('support-rank-xp').value, '2.5T');
    assert.deepEqual(supportRankingRows(restored), supportRankingRows(app));
  }
});

test('the two Damage focuses honor their support skill rules and reflect profile, tile and scenario edits', async () => {
  const app = load(fixture()), teams = app.state().focusTeams;
  await app.focus('damage');
  await app.click('support-rankings', {supportHero: 'druid'});
  const druid = () => supportRankingRows(app).find(r => r.id === 'druid').score;
  const baseline = druid();
  await app.focus('damageBuffSwap');
  const swapped = druid();
  assert.ok(swapped < baseline);
  await app.focus('damage');
  await app.check('damage-support-skills', false);
  assert.equal(druid(), swapped);
  await app.check('damage-support-skills', true);
  assert.equal(druid(), baseline);

  await app.change('damage-support-profile-hero', null, 'druid');
  await app.change('damage-support-profile-fields', {damageSupportField: 'damageSupportDruidDamage'}, 9000);
  await app.change('damage-support-profile-fields', {damageSupportField: 'damageSupportDruidDamagePerSecond'}, 100);
  await app.change('damage-mastery-seconds', null, 7.5);
  assertSupportRankingValues(app);
  const edited = druid();
  assert.ok(Math.abs(edited / swapped - 91 * 8.5) < 0.01);
  const detail = app.elements.get('support-hero-details').innerHTML;
  assert.ok(detail.includes('9,000') && detail.includes('750'));
  await app.change('support-tile', null, 'skill');
  assert.ok(druid() > edited);
  assert.equal(app.state().settings.mapId, 'none');
  assertSupportRankingValues(app);

  await app.focus('damageBuffSwap');
  assert.equal(druid(), swapped);
  await app.focus('damage');
  const exported = await app.export(), imported = load();
  await imported.import(exported);
  for (const restored of [load(exported), imported]) {
    assert.equal(restored.elements.get('support-tile').value, 'skill');
    assert.deepEqual(supportRankingRows(restored), supportRankingRows(app));
  }
  assert.deepEqual(app.state().focusTeams, {...teams, damage:{...teams.damage, damageSupportSeconds:7.5}});
});

test('the Damage reference recalculates the selected damage ranking independently of team and XP inputs', async () => {
  const app = load(fixture());
  await app.focus('damage');
  const initial = app.state(), reference = {critChance: 241, superChance: 258, ultraChance: 120, divineChance: 0};
  const legacy = app.state();
  delete legacy.supportRanking.damageReference;
  assert.deepEqual(load(legacy).state().supportRanking.damageReference, reference);
  assert.equal(app.elements.get('support-damage-settings').hidden, false);
  await app.click('support-rankings', {supportHero: 'battlemage'});
  const score = () => supportRankingRows(app).find(r => r.id === 'battlemage').score;
  for (const [id, value] of [['support-crit-chance', 400], ['support-super-crit-chance', 500], ['support-ultra-crit-chance', 600]]) {
    const before = score();
    await app.change(id, null, value);
    if (id === 'support-super-crit-chance') assert.equal(score(), before, 'Changing only Super chance cannot dilute this hero’s independent Crit and Ultra gains.');
    else assert.notEqual(score(), before);
    assertSupportRankingValues(app);
  }
  assert.match(app.elements.get('support-damage-context').textContent, /1,200 .*×8,736/);
  assert.match(app.elements.get('support-hero-details').innerHTML, /Ultra Crit Chance<\/td><td class="numeric">600%<\/td>/);
  assert.deepEqual(app.state().supportRanking.damageReference, {critChance: 400, superChance: 500, ultraChance: 600, divineChance: 0});
  assert.deepEqual(app.state().supportRanking.xpReference, initial.supportRanking.xpReference);
  assert.deepEqual(app.state().focusTeams, initial.focusTeams);
  assert.deepEqual(app.state().settings, initial.settings);
  const exported = await app.export(), imported = load();
  await imported.import(exported);
  for (const restored of [load(exported), imported]) assert.deepEqual(supportRankingRows(restored), supportRankingRows(app));
  await app.focus('experience');
  assert.equal(app.elements.get('support-damage-settings').hidden, true);
});

test('Immortal rankings preview the chosen slot, respect the boss priority and leave both lineups intact', async () => {
  const saved = immortalFixture(), panel = saved.immortal.teams.ranged;
  panel.teams.a = [slot('archer'), slot('hunter'), slot('wizard')];
  panel.teams.b = [slot('hunter', 985), slot('deadeye', 100), slot('wizard', 8000)];
  panel.ascensionOverrides = {b: {deadeye: {maxAttackSpeedLevel: 5}}};
  const app = load(saved);
  await app.click('immortal-modes', {immortalMode: 'ranged'});
  await app.change('support-team', null, 'b');
  await app.change('support-slot', null, 1);
  const original = clone(app.state().immortal.teams);
  assert.equal(app.elements.get('support-slot-field').hidden, false);
  for (const [priority, metric] of [['hits', 'totalHitRate'], ['damage', 'score']]) {
    await app.change('immortal-priority', null, priority);
    const state = app.state();
    const options = {...state.settings, heroAscensions: {...state.settings.heroAscensions, deadeye: {maxAttackSpeedLevel: 5}}};
    const config = state.immortal.config, source = state.immortal.teams.ranged.teams.b;
    const rows = supportRankingRows(app);
    assert.equal(rows.length, 42);
    let previous;
    for (const row of rows) {
      const candidate = source.map((slot, index) => index === 1 ? {...slot, id: row.id} : slot);
      const report = app.engine.immortal.evaluate(candidate, options, config);
      assert.ok(Math.abs(row.score - report[metric]) <= 1e-6 * Math.max(1,report[metric]), row.id + ' ' + priority);
      if (previous) assert.ok(app.engine.immortal.compareResults(previous,report,priority) >= 0, 'tiebreak order');
      previous = report;
    }
  }
  await app.check('support-lineup-only', true);
  assert.deepEqual(supportRankingRows(app).map(row => row.id).sort(), ['deadeye','hunter','wizard']);
  assert.deepEqual(app.state().immortal.teams, original);
  await app.focus('energy');
  assert.equal(app.elements.get('support-slot-field').hidden, true);
});

test('Immortal previews keep a fourth copy unranked and handle an empty side', async () => {
  const saved = immortalFixture(), panel = saved.immortal.teams.ranged;
  panel.teams.a = [slot('archer'), slot('hunter'), slot('hunter'), slot('hunter')];
  panel.teams.b = [];
  const app = load(saved);
  await app.click('immortal-modes', {immortalMode: 'ranged'});
  const hunter = () => supportRankingRows(app).find(row => row.id === 'hunter');
  assert.equal(hunter().rank, null, 'Hunter would be the fourth copy in slot one');
  await app.click('support-rankings', {supportHero: 'hunter'});
  assert.match(app.elements.get('support-hero-details').innerHTML, /three copies/i);
  await app.change('support-slot', null, 1);
  assert.ok(hunter().rank > 0, 'replacing an existing Hunter is legal');
  await app.change('support-team', null, 'b');
  assert.equal(app.elements.get('support-slot').disabled, true);
  assert.equal(supportRankingRows(app).length, 0);
  await app.check('support-lineup-only', true);
  assert.equal(supportRankingRows(app).length, 0);
  assert.equal(app.elements.get('support-hero-details').innerHTML, '');
});

test('a deployed-buff Immortal preview ranks only replacements that leave all four supports on the field', async () => {
  const saved = immortalFixture();
  saved.immortal.buffTeams.mage = 'deploy';
  saved.immortal.teams.mage.teams.a = ['hunter','warlock','titan','apprentice'].map(id => slot(id));
  const app = load(saved);
  await app.click('immortal-modes', {immortalMode: 'mage'});
  const ranked = () => supportRankingRows(app).filter(row => row.rank !== null);
  assert.deepEqual(ranked().map(row => row.id), ['wizard']);
  await app.change('support-slot', null, 1);
  assert.equal(ranked().length, 0, 'this slot cannot supply both Warlock and Wizard');
  assert.equal(app.elements.get('support-warnings').hidden, false);
  await app.change('immortal-buff-preset', null, 'warlock');
  assert.equal(ranked().length, 42, 'switching to external buffs reopens the whole roster');
  assert.equal(app.elements.get('support-warnings').hidden, true);
});

test('Power Mage suggestions require Captain and flag saved teams without replacing their heroes', async () => {
  const initial = fixture(); initial.focus = 'powerMageEnergy'; initial.allowed = [];
  initial.focusTeams.powerMageEnergy.teams = {
    a: [slot('captain', 1200)],
    b: [slot('scout', 1000, true), slot('militia', 25)]
  };
  initial.focusTeams.powerMageEnergy.attackers = {a: 0, b: 0};
  const app = load(initial), notice = app.elements.get('power-mage-required-roster');
  assert.deepEqual(app.state().focusTeams.powerMageEnergy.teams, initial.focusTeams.powerMageEnergy.teams);
  assert.equal(notice.hidden, false);
  assert.match(notice.textContent, /Team A: Captain present/);
  assert.match(notice.textContent, /Team B: missing Captain/);
  assert.match(notice.textContent, /stacking bonus is not included/);
  assert.equal(app.elements.get('gold-required-roster').hidden, true);
  for (const call of app.evaluationCalls.slice(-2)) assert.deepEqual(call.settings.requiredHeroes, ['captain']);
  const reloaded = load(await app.export());
  assert.match(reloaded.elements.get('power-mage-required-roster').textContent, /Team B: missing Captain/);
  const suggested = [slot('scout', 1000, true), slot('captain', 25)];
  app.suggest(suggested);
  await app.click('optimize'); await app.flush();
  const call = app.optimizationCalls.at(-1);
  assert.ok(call, 'mandatory Captain must remain eligible with an empty optional roster');
  assert.equal(call.focus, 'powerMageEnergy');
  assert.deepEqual(call.settings.requiredHeroes, ['captain']);
  assert.deepEqual(call.allowed, []);
  assert.deepEqual(app.state().focusTeams.powerMageEnergy.teams.b, suggested);
  assert.match(notice.textContent, /Team B: Captain present/);
  assert.match(app.elements.get('suggestion-note').textContent, /Captain included/);
  assert.equal(app.elements.get('alert').hidden, true);
  await app.focus('energy');
  assert.equal(notice.hidden, true);
  for (const call of app.evaluationCalls.slice(-2)) assert.deepEqual(call.settings.requiredHeroes, []);
  await app.focus('powerMageEnergy');
  await app.click('teams', {remove: 'a:0'});
  assert.match(notice.textContent, /Team A: missing Captain/);
});

const goldProfileFields = [
  ['gold-kill-tile', 'goldKillGoldTile', 2475],
  ['gold-rogue-bonus', 'goldRogueBonus', 8070],
  ['gold-hunter-bonus', 'goldHunterBonus', 28720],
  ['gold-sovereign-chance', 'goldSovereignChance', 325.8],
  ['gold-sovereign-amount', 'goldSovereignAmount', 1629],
  ['gold-crusader-bonus', 'goldCrusaderBonus', 6420],
  ['gold-crusader-mastery', 'goldCrusaderMastery', 20.6]
];

function goldFixture() {
  const initial = fixture(); initial.focus = 'gold'; initial.settings.mapId = 'snowFort';
  initial.focusTeams.gold.teams = {
    a: [slot('hunter', 0), slot('rogue', 0), slot('sovereign', 0)],
    b: [slot('hunter', 0), slot('rogue', 0), slot('sovereign', 0)]
  };
  initial.focusTeams.gold.attackers = {a: 0, b: 0};
  return initial;
}

test('v18 saves inherit ascensions and both Hunter presets persist through search and export', async () => {
  const saved = goldFixture();
  saved.version = 18;
  delete saved.settings.heroAscensions;
  const app = load(saved);
  assert.equal(app.state().version, 24);
  assert.deepEqual(app.state().settings.heroAscensions,{});
  assert.deepEqual(app.state().focusTeams.gold,saved.focusTeams.gold);
  const hunterScore = () => app.evaluationCalls.at(-1).result.metrics.gold;
  const legacy = hunterScore();
  await app.click('ascension-hunter-current');
  const current = {milestoneLevel:5,synergyLevel:5,killGoldLevel:7};
  assert.deepEqual(app.state().settings.heroAscensions,{hunter:current});
  assert.ok(Math.abs(hunterScore()/legacy - 78125)<1e-8);
  await app.click('ascension-hunter-gold');
  const gold = {milestoneLevel:0,synergyLevel:0,killGoldLevel:14};
  assert.deepEqual(app.state().settings.heroAscensions,{hunter:gold});
  assert.match(app.elements.get('ascension-impact').textContent,/Team A ×78,125.*Team B ×78,125/);
  await app.change('ascension-hero', null, 'rogue');
  await app.change('ascension-kill-gold', null, '2');
  const grades = app.state().settings.heroAscensions;
  assert.deepEqual(grades,{hunter:gold,rogue:{killGoldLevel:2}});
  await app.click('teams',{suggestTiles:'a'}); await app.flush();
  await app.click('optimize'); await app.flush();
  for (const call of app.optimizationCalls.slice(-2)) assert.deepEqual(call.settings.heroAscensions,grades);
  const exported = await app.export(), imported = load();
  await imported.import(exported);
  for (const restored of [imported,load(exported)]) assert.deepEqual(restored.state().settings.heroAscensions,grades);
  await app.click('ascension-inherit');
  assert.deepEqual(app.state().settings.heroAscensions,{hunter:gold});
});

test('v23 restores the old map and its measured rates without applying them to Astral', async () => {
  for (const enabled of [true,false]) {
    const initial = goldFixture();
    initial.version = 23;
    delete initial.settings.mapId;
    Object.assign(initial.settings,{snowFort:enabled, goldMimicFarming:true});
    initial.focusTeams.gold.mimicKillsPerHour = {a:20,b:0};
    const app = load(initial);
    assert.equal(app.elements.get('map-choice').value,enabled ? 'snowFort' : 'none');
    assert.equal(app.elements.get('gold-mimic-rate-a').value,20);
    await app.change('map-choice',null,'astral');
    assert.equal(app.elements.get('gold-mimic-rate-a').value,'');
    assert.equal(app.elements.get('gold-mimic-rate-b').value,'');
    assert.deepEqual(app.state().focusTeams.gold.teams,initial.focusTeams.gold.teams);
    assert.equal(app.elements.get('astral-perks').hidden,false);
    assert.equal(app.elements.get('snow-perks').hidden,true);
    assert.match(app.elements.get('map-summary').innerHTML,/Astral Battleground.*Kill Gold \+764%.*Ultra Gold Chance \+38 pp/);
    assert.match(app.elements.get('chance-reference-report').innerHTML,/Ultra from Astral/);
    assert.match(app.elements.get('gold-placement-comparison').innerHTML,/Kill Gold tile index/);
  }
});

test('Astral settings, tile bonuses and hourly comparison follow map switches, export and lineup changes', async () => {
  const initial = goldFixture();
  initial.settings.goldMimicFarming = true;
  const app = load(initial), get = id => app.elements.get(id);
  const report = () => get('gold-map-comparison').innerHTML;
  assert.match(report(),/Astral earns .* per Mimic/);
  await app.change('gold-mimic-rate-a',null,100);
  await app.click('gold-switch-map');
  assert.equal(app.state().settings.mapId,'astral');
  await app.change('astral-kill-gold',null,600);
  await app.change('gold-kill-tile',null,300);
  await app.change('gold-mimic-rate-a',null,0);
  assert.match(report(),/Snow Fort leads per hour/);
  assert.doesNotMatch(report(),/NaN|Infinity/);
  await app.change('gold-mimic-rate-a',null,20);
  assert.match(report(),/Astral earns .* per hour/);
  await app.click('gold-switch-map');
  assert.equal(get('gold-mimic-rate-a').value,100);
  assert.equal(get('gold-kill-tile').value,2475);
  await app.change('map-choice',null,'astral');
  const recovered = load(await app.export());
  assert.equal(recovered.elements.get('map-choice').value,'astral');
  assert.equal(recovered.elements.get('astral-kill-gold').value,600);
  assert.equal(recovered.elements.get('gold-kill-tile').value,300);
  assert.equal(recovered.elements.get('gold-mimic-rate-a').value,20);
  assert.equal(recovered.elements.get('gold-map-comparison').innerHTML,report());
  await recovered.change('teams',{tile:'a:0'},'killGold');
  const rates = recovered.state().focusTeams.gold.mapRates;
  assert.equal(rates.snowFort.mimicKillsPerHour.a,null);
  assert.equal(rates.astral.mimicKillsPerHour.a,null);
});

test('Mimic farming uses the observed encounter interval once and measured kills take precedence, including zero', async () => {
  assert.equal(load().state().settings.goldMimicFarming,true);
  const initial = goldFixture();
  initial.version = 18;
  delete initial.settings.goldMimicFarming;
  initial.settings.goldSkills = false;
  initial.settings.maxTier = 0;
  const app = load(initial);
  assert.equal(app.elements.get('gold-mimic-report').hidden,false);
  await app.change('gold-mimic-encounter-size',null,20);
  await app.change('gold-mimic-doubles',null,25);
  await app.change('gold-mimic-enemies-a',null,1600);
  const report = () => app.elements.get('gold-mimic-results').innerHTML;
  function rateCell(team) { return report().match(new RegExp('data-mimic-rate="'+team+'"[^>]*>([\\s\\S]*?)</td>'))?.[1] ?? ''; }
  assert.match(rateCell('a'),/\b100\b/);
  await app.change('gold-mimic-rate-a',null,0);
  assert.match(rateCell('a'),/^\s*0\b/);
  await app.change('gold-mimic-rate-a',null,7);
  assert.match(rateCell('a'),/^\s*7\b/);
  const titleValue = field => Number(report().match(new RegExp('data-mimic-'+field+'="a" title="([^"]+)"'))[1].replaceAll(',',''));
  assert.ok(Math.abs(titleValue('hourly') / titleValue('total') - 7) < .00001);
  await app.change('gold-mimic-enemies-b',null,80);
  assert.match(rateCell('b'),/^\s*5\b/);
  const exported = await app.export(), restored = load();
  await restored.import(exported);
  assert.deepEqual(restored.state().focusTeams.gold.mapRates.snowFort.enemiesPerHour,{a:1600,b:80});
  assert.deepEqual(restored.state().focusTeams.gold.mapRates.snowFort.mimicKillsPerHour,{a:7,b:null});
  await app.click('swap-teams');
  assert.deepEqual(app.state().focusTeams.gold.mapRates.snowFort.enemiesPerHour,{a:80,b:1600});
  assert.deepEqual(app.state().focusTeams.gold.mapRates.snowFort.mimicKillsPerHour,{a:null,b:7});
  await app.change('teams',{tile:'b:0'},'killGold');
  assert.equal(app.state().focusTeams.gold.mapRates.snowFort.enemiesPerHour.b,null);
  assert.equal(app.state().focusTeams.gold.mapRates.snowFort.mimicKillsPerHour.b,null);
  await app.check('gold-mimic-farming',false);
  assert.equal(app.elements.get('gold-mimic-report').hidden,true);
});

test('Gold profile defaults reproduce captured no-tile skills and migrate missing values without changing teams', () => {
  const fresh = load();
  assert.equal(fresh.state().settings.goldSkills, true);
  assert.equal(fresh.elements.get('gold-skills').checked, true);
  for (const [id, key, expected] of goldProfileFields) {
    assert.equal(fresh.state().settings[key], expected);
    assert.equal(Number(fresh.elements.get(id).value), expected);
  }
  const old = goldFixture(); old.version = 6;
  delete old.settings.goldSkills;
  for (const [, key] of goldProfileFields) delete old.settings[key];
  const migrated = load(old).state();
  assert.deepEqual(migrated.focusTeams, migratedFocusTeams(old));
  assert.equal(migrated.settings.goldSkills, true);
  for (const [, key, expected] of goldProfileFields) assert.equal(migrated.settings[key], expected);
});

test('Gold profile edits persist across focuses, reload and export/import and reach both suggestion paths', async () => {
  const app = load(goldFixture());
  for (const [index, [id, key]] of goldProfileFields.entries()) {
    await app.change(id, null, 100 + index + 0.5);
    assert.equal(app.state().settings[key], 100 + index + 0.5);
  }
  await app.check('gold-skills', false);
  const expected = clone(app.state().settings);
  await app.focus('energy'); await app.focus('gold');
  assert.equal(app.elements.get('gold-skills').checked, false);
  for (const [id, key] of goldProfileFields) assert.equal(Number(app.elements.get(id).value), expected[key]);
  await app.click('teams', {suggestTiles: 'a'}); await app.flush();
  await app.click('optimize'); await app.flush();
  for (const call of app.optimizationCalls.slice(-2)) {
    assert.equal(call.settings.goldSkills, false);
    for (const [, key] of goldProfileFields) assert.equal(call.settings[key], expected[key]);
  }
  const exported = await app.export(), reloaded = load(exported), imported = load();
  await imported.import(exported);
  for (const restored of [reloaded, imported]) {
    assert.deepEqual(restored.state(), exported);
    assert.equal(restored.elements.get('gold-skills').checked, false);
    for (const [id, key] of goldProfileFields) assert.equal(Number(restored.elements.get(id).value), expected[key]);
  }
});

test('Gold skill toggle recalculates Gold while leaving non-Gold metrics and saved rosters intact', async () => {
  const app = load(goldFixture()), beforeTeams = clone(app.state().focusTeams);
  const before = app.evaluationCalls.slice(-2).map(call => clone(call.result.metrics));
  await app.check('gold-skills', false);
  const disabled = app.evaluationCalls.slice(-2).map(call => clone(call.result.metrics));
  for (let index = 0; index < 2; index++) {
    assert.ok(before[index].gold > disabled[index].gold);
    for (const key of ['energy', 'powerMageEnergy', 'damage', 'experience']) assert.equal(disabled[index][key], before[index][key]);
  }
  await app.check('gold-skills', true);
  assert.deepEqual(app.evaluationCalls.slice(-2).map(call => clone(call.result.metrics)), before);
  assert.deepEqual(app.state().focusTeams, beforeTeams);
});

test('manual Kill Gold tile benefits only its attacker and its single-tile limit is enforced', async () => {
  const app = load(goldFixture());
  const baseline = app.evaluationCalls.at(-2).result.metrics.gold;
  await app.change('teams', {tile: 'a:0'}, 'killGold');
  assert.equal(app.state().focusTeams.gold.teams.a[0].tile, 'killGold');
  const boosted = app.evaluationCalls.at(-2).result.metrics.gold;
  assert.ok(Math.abs(boosted / baseline - 25.75) < 1e-10);
  assert.match(app.elements.get('teams').innerHTML, /Kill Gold/);
  const before = clone(app.state());
  await app.change('teams', {tile: 'a:1'}, 'killGold');
  assert.deepEqual(app.state(), before, 'a second Kill Gold tile must not replace a valid saved setup');
  assert.equal(app.elements.get('alert').hidden, false);
  await app.change('teams', {tile: 'a:0'}, 'normal');
  await app.change('teams', {tile: 'a:1'}, 'killGold');
  assert.equal(app.evaluationCalls.at(-2).result.metrics.gold, baseline, 'a support personal Kill Gold tile must not increase the selected killer payout');
});

test('Kill Gold placement survives focus switches, reload, export/import, copy and swap', async () => {
  const app = load(goldFixture());
  await app.change('teams', {tile: 'a:0'}, 'killGold');
  await app.click('copy-team');
  assert.equal(app.state().focusTeams.gold.teams.b[0].tile, 'killGold');
  await app.change('teams', {tile: 'a:0'}, 'normal');
  await app.click('swap-teams');
  assert.equal(app.state().focusTeams.gold.teams.a[0].tile, 'killGold');
  assert.equal(app.state().focusTeams.gold.teams.b[0].tile, 'normal');
  await app.focus('energy');
  assert.ok(app.state().focusTeams.energy.teams.a.every(hero => hero.tile !== 'killGold'));
  const exported = await app.export(), reloaded = load(exported), imported = load();
  await imported.import(exported);
  for (const restored of [reloaded, imported]) {
    await restored.focus('gold');
    assert.equal(restored.state().focusTeams.gold.teams.a[0].tile, 'killGold');
    assert.equal(restored.state().focusTeams.gold.teams.b[0].tile, 'normal');
  }
});

test('import rejects duplicate Kill Gold tiles even in an inactive focus without replacing the setup', async () => {
  const app = load(goldFixture()); await app.focus('energy');
  const before = app.state(), invalid = clone(before);
  invalid.focusTeams.gold.teams.a[0].tile = 'killGold';
  invalid.focusTeams.gold.teams.a[1].tile = 'killGold';
  await app.import(invalid);
  assert.equal(app.elements.get('alert').hidden, false);
  assert.match(app.elements.get('alert').textContent, /Could not import setup/);
  assert.deepEqual(app.state(), before);
});

test('Gold suggestions retain the profile and accept killer and support skill placements', async () => {
  const app = load(goldFixture());
  const proposed = [slot('hunter', 0, false, 'killGold'), slot('rogue', 0, false, 'skill'), slot('sovereign', 0, false, 'skill')];
  const reference = clone(app.state().focusTeams.gold.teams.a);
  app.suggest(proposed);
  await app.click('optimize'); await app.flush();
  assert.deepEqual(app.state().focusTeams.gold.teams.b, proposed);
  assert.deepEqual(app.state().focusTeams.gold.teams.a, reference);
  const call = app.optimizationCalls.at(-1);
  assert.equal(call.focus, 'gold');
  assert.equal(call.settings.goldHero, 0);
  assert.equal(call.settings.goldSkills, true);
  for (const [, key, expected] of goldProfileFields) assert.equal(call.settings[key], expected);
  assert.doesNotMatch(app.elements.get('suggestion-note').textContent, /unscored|proxy/i);
  app.suggest(proposed);
  await app.click('teams', {suggestTiles: 'a'}); await app.flush();
  assert.deepEqual(app.state().focusTeams.gold.teams.a, proposed);
  assert.equal(app.optimizationCalls.at(-1).method, 'optimizePlacements');
  assert.doesNotMatch(app.elements.get('suggestion-note').textContent, /unscored|proxy/i);
});

test('Gold skill tiles display and score the confirmed 20 percent increase on each active named skill', async () => {
  const app = load(goldFixture()), baseline = app.evaluationCalls.at(-2).result.metrics.gold;
  await app.change('teams', {tile: 'a:1'}, 'skill');
  const withRogue = app.evaluationCalls.at(-2).result.metrics.gold;
  assert.ok(Math.abs(withRogue / baseline - (1 + 9684 / 100) / (1 + 8070 / 100)) < 1e-10);
  await app.change('teams', {tile: 'a:0'}, 'skill');
  const withHunter = app.evaluationCalls.at(-2).result.metrics.gold;
  assert.ok(Math.abs(withHunter / withRogue - (1 + 34464 / 100) / (1 + 28720 / 100)) < 1e-10);
  await app.change('teams', {tile: 'a:2'}, 'skill');
  const withSovereign = app.evaluationCalls.at(-2).result.metrics.gold;
  const expectedSovereign = ((1 + 1954.8 / 100) / (1 + 1629 / 100))
    * ((1 + 5 * 390.96 / 100) / (1 + 5 * 325.8 / 100));
  assert.ok(Math.abs(withSovereign / withHunter - expectedSovereign) < 1e-10);
  const panel = app.elements.get('gold-skill-breakdown');
  assert.equal(panel.hidden, false);
  for (const value of ['Rogue', 'Sovereign', 'Hunter', '9,684', '34,464', '390.96', '1,954.8']) assert.ok(panel.innerHTML.includes(value), `Skill breakdown should show ${value}`);
  assert.doesNotMatch(app.elements.get('gold-required-roster').textContent, /payout amounts are not yet modeled/);
  await app.focus('energy');
  assert.equal(panel.hidden, true);
  assert.equal(app.elements.get('gold-settings').hidden, true);
  assert.equal(app.elements.get('gold-placement-comparison').hidden, true);
});

test('Gold tile comparison recommends the larger payout and applies it only to the selected team', async () => {
  const app = load(goldFixture()), panel = app.elements.get('gold-placement-comparison');
  assert.equal(panel.hidden, false);
  for (const key of ['a', 'b']) for (const tile of ['milestone', 'killGold']) assert.match(panel.innerHTML, new RegExp(`data-gold-placement="${key}:${tile}"`));
  assert.match(panel.innerHTML, /Kill Gold/);
  assert.match(panel.innerHTML, /Milestone/);
  const before = clone(app.state().focusTeams.gold), oldScore = app.evaluationCalls.at(-2).result.metrics.gold;
  await app.click('gold-placement-comparison', {goldSwap: 'a'});
  const after = app.state().focusTeams.gold;
  assert.equal(after.teams.a[after.attackers.a].tile, 'killGold', 'at level zero the Kill Gold tile wins over a tile with no unlocked milestones');
  assert.deepEqual(after.teams.b, before.teams.b);
  assert.deepEqual(after.attackers, before.attackers);
  assert.deepEqual(after.names, before.names);
  assert.ok(app.evaluationCalls.at(-2).result.metrics.gold > oldScore);
  for (const [index, hero] of after.teams.a.entries()) {
    assert.equal(hero.id, before.teams.a[index].id);
    assert.equal(hero.level, before.teams.a[index].level);
    assert.equal(hero.locked, before.teams.a[index].locked);
  }
  assert.equal(load(await app.export()).state().focusTeams.gold.teams.a[0].tile, 'killGold');
});

function damageFixture(attacker = 'praetorian') {
  const initial = fixture(); initial.focus = 'damage'; initial.settings.mapId = 'snowFort';
  initial.focusTeams.damage.teams = {
    a: [slot(attacker, 0), slot('scout', 0), slot('deadeye', 0)],
    b: [slot(attacker, 0), slot('scout', 0), slot('deadeye', 0)]
  };
  initial.focusTeams.damage.attackers = {a: 0, b: 0};
  return initial;
}

test('nine-GM comparison uses the same slot, preserves the lineup, and feeds the measured profiles to suggestions', async () => {
  const initial = damageFixture('champion');
  initial.settings.damageMilitiaSpinDamage = 777;
  initial.settings.damageWardenReferenceDistance = 17;
  initial.settings.damageWardenDistance = 3;
  initial.settings.synergyEvent = true;
  initial.settings.mapId = 'snowFort';
  const app = load(initial), panel = app.elements.get('damage-skill-breakdown');
  const teams = clone(app.state().focusTeams);
  assert.equal(app.state().settings.damageMilitiaSpinDamage, 777);
  assert.match(panel.innerHTML, /Using your saved skill values/);
  await app.click('damage-nine-gm-profiles');
  const settings = app.state().settings;
  assert.equal(settings.damageDeadeyeDamage, 6990);
  assert.equal(settings.damageMilitiaSpinDamage, 13980);
  assert.equal(settings.damageDeadeyeDuration, 20);
  assert.equal(settings.damageDeadeyeAdditionalTargets, 31);
  assert.equal(settings.damageWardenRange, 937);
  assert.equal(settings.damageWardenDuration, 20);
  assert.equal(settings.damageWardenDistance, 3);
  assert.equal(settings.damageWardenReferenceDistance.toFixed(2), '0.30');
  assert.equal(Math.round(settings.damageWardenReferenceBonus), 929);
  assert.equal(settings.damagePraetorianUltraCritDamage, 4646);
  assert.equal(settings.damageDicemasterCritMax, 927);
  assert.equal(settings.damageDicemasterMaxRollChance, 31);
  assert.equal(settings.grandMaster, true);
  assert.equal(settings.synergyEvent, undefined);
  assert.equal(settings.mapId, 'none');
  assert.equal(app.elements.has('synergy-event'), false);
  assert.equal(app.elements.get('map-choice').value, 'none');
  assert.deepEqual(app.state().focusTeams, teams);
  assert.match(panel.innerHTML, /236 strikes at 4,660% each/);
  assert.match(panel.innerHTML, /Using the nine measured attacker profiles/);
  assert.match(panel.innerHTML, /Snow Fort off · Warden at 3 m/);
  const ids = [...panel.innerHTML.matchAll(/data-compare-attacker="(\w+)"/g)].map(match => match[1]);
  const sample = app.evaluationCalls.at(-2);
  const expected = ['deadeye','champion','gladiator','assassin','militia','warlord','warden','dicemaster','praetorian'].map(id => {
    const trial = sample.team.map((member,index) => index === 0 ? {...member,id} : member);
    return {id, score:app.engine.evaluate(trial,{...sample.settings,damageHero:0}).metrics.damage};
  }).sort((a,b) => b.score-a.score);
  assert.deepEqual(ids, expected.map(result => result.id));
  await app.change('damage-profile-hero', null, 'deadeye');
  assert.match(app.elements.get('damage-profile-fields').innerHTML, /20s duration \/ 28s cooldown/);
  assert.match(panel.innerHTML,/strikes\/s · Storm deals/);
  await app.change('map-choice',null,'snowFort');
  assert.match(panel.innerHTML,/Snow Fort on \(\+33% map mastery\)/);
  assert.match(panel.innerHTML,/\+1,029.75% per prior strike/);
  await app.change('map-choice',null,'none');
  assert.match(panel.innerHTML,/\+774% per prior strike/);
  const restored = load(await app.export());
  assert.deepEqual(restored.state().settings, settings);
  await app.click('optimize'); await app.flush();
  assert.equal(app.optimizationCalls.at(-1).settings.damageDeadeyeDamage, settings.damageDeadeyeDamage);
  assert.equal(app.optimizationCalls.at(-1).settings.mapId, 'none');
  assert.equal(app.optimizationCalls.at(-1).settings.synergyEvent, undefined);
});

test('Buff swap keeps independent personal kill sliders and preserves them on export', async () => {
  const app = load(buffSwapFixture([], 'gladiator')), panel = app.elements.get('damage-skill-breakdown');
  assert.match(panel.innerHTML, /Gladiator has 20 kills and Assassin has 0 executions/);
  const atTwenty = app.evaluationCalls.at(-2).result.metrics.damage;
  await app.change('damage-attacker-kills', null, 0);
  assert.ok(app.evaluationCalls.at(-2).result.metrics.damage < atTwenty);
  await app.change('damage-assassin-executions-value', null, 250);
  assert.equal(Number(app.elements.get('damage-assassin-executions').value), 250);
  assert.ok(Number(app.elements.get('damage-assassin-executions').max) >= 250);
  assert.equal(app.state().settings.damageSupportStacks, 0);
  assert.match(panel.innerHTML, /Gladiator has 0 kills and Assassin has 250 executions/);
  await app.click('optimize'); await app.flush();
  assert.equal(app.optimizationCalls.at(-1).settings.damageAssassinExecutions, 250);
  const restored = load(await app.export());
  assert.equal(restored.state().settings.damageAttackerKills, 0);
  assert.equal(restored.state().settings.damageAssassinExecutions, 250);
  await restored.focus('immortal');
  assert.equal(restored.elements.get('attacker-kill-settings').hidden, true);
  assert.equal(restored.elements.get('damage-nine-gm-profiles').hidden, true);
});

test('version 7 migration adds Damage skill settings while preserving every saved focus team', () => {
  const initial = damageFixture(); initial.version = 7;
  for (const key of Object.keys(initial.settings)) if (/^damage/.test(key)) delete initial.settings[key];
  initial.focusTeams.damage.teams.a[0].locked = true;
  initial.focusTeams.damage.teams.a[0].level = 4321;
  const app = load(initial), migrated = app.state();
  assert.equal(migrated.version, 24);
  assert.deepEqual(migrated.focusTeams, migratedFocusTeams(initial));
  assert.equal(migrated.settings.damageSkills, true);
  assert.equal(migrated.settings.damageTile, 2475);
  assert.equal(migrated.settings.damageWardenDistance, 10.7);
  assert.equal(migrated.settings.damageWardenReferenceDistance, 10.7);
  assert.equal(migrated.settings.damageWardenReferenceBonus, 180249);
  assert.equal(migrated.settings.damageSkillTileBoost, 20);
  assert.equal(migrated.settings.damageMasteryTileBoost, 20);
  assert.equal(app.elements.get('damage-skills').checked, true);
  assert.equal(Number(app.elements.get('damage-tile').value), 2475);
  assert.equal(Number(app.elements.get('damage-warden-distance').value), 10.7);
  assert.equal(app.elements.get('migration-notice').hidden, false);
  assert.match(app.elements.get('migration-description').textContent, /Damage|damage/);
  assert.equal(load(migrated).elements.get('migration-notice').hidden, true);
});

test('Damage configuration persists and reaches both suggestion paths without changing other lineups', async () => {
  const app = load(damageFixture()), original = clone(app.state().focusTeams);
  await app.change('damage-tile', null, 3000);
  await app.change('damage-warden-distance', null, 12.5);
  await app.check('damage-skills', false);
  await app.focus('gold'); await app.focus('damage');
  assert.equal(app.elements.get('damage-skills').checked, false);
  assert.equal(Number(app.elements.get('damage-tile').value), 3000);
  assert.equal(Number(app.elements.get('damage-warden-distance').value), 12.5);
  await app.click('teams', {suggestTiles: 'a'}); await app.flush();
  await app.click('optimize'); await app.flush();
  for (const call of app.optimizationCalls.slice(-2)) {
    assert.equal(call.focus, 'damage');
    assert.equal(call.settings.damageSkills, false);
    assert.equal(call.settings.damageTile, 3000);
    assert.equal(call.settings.damageWardenDistance, 12.5);
    assert.equal(call.settings.damageHero, 0);
  }
  const exported = await app.export(), imported = load(); await imported.import(exported);
  for (const restored of [load(exported), imported]) assert.deepEqual(restored.state(), exported);
  for (const focus of focuses.filter(key => key !== 'damage')) assert.deepEqual(app.state().focusTeams[focus], original[focus]);
});

test('Damage profile editor updates captured bonuses and preserves them across profile switches and imports', async () => {
  const app = load(damageFixture()), baseline = app.evaluationCalls.at(-2).result.metrics.damage;
  await app.change('damage-profile-hero', null, 'praetorian');
  assert.match(app.elements.get('damage-profile-fields').innerHTML, /damagePraetorianSuperCritDamage/);
  await app.change('damage-profile-fields', {damageField: 'damagePraetorianSuperCritDamage'}, 2000);
  assert.equal(app.state().settings.damagePraetorianSuperCritDamage, 2000);
  assert.ok(Math.abs(app.evaluationCalls.at(-2).result.metrics.damage / baseline - 21 / 72.8) < 1e-10);
  await app.change('damage-profile-hero', null, 'dicemaster');
  assert.match(app.elements.get('damage-profile-fields').innerHTML, /damageDicemasterMaxRollChance/);
  await app.change('damage-profile-fields', {damageField: 'damageDicemasterMaxRollChance'}, 50);
  assert.equal(app.state().settings.damageDicemasterMaxRollChance, 50);
  await app.change('damage-profile-hero', null, 'praetorian');
  assert.match(app.elements.get('damage-profile-fields').innerHTML, /data-damage-field="damagePraetorianSuperCritDamage"[^>]*value="2000"|value="2000"[^>]*data-damage-field="damagePraetorianSuperCritDamage"/);
  const exported = await app.export(), imported = load(); await imported.import(exported);
  for (const restored of [load(exported), imported]) {
    assert.equal(restored.state().settings.damagePraetorianSuperCritDamage, 2000);
    assert.equal(restored.state().settings.damageDicemasterMaxRollChance, 50);
  }
  const before = clone(app.state().settings);
  await app.change('damage-profile-fields', {damageField: 'notARealField'}, 99999);
  assert.deepEqual(app.state().settings, before);
  await app.click('teams', {suggestTiles: 'a'}); await app.flush();
  await app.click('optimize'); await app.flush();
  for (const call of app.optimizationCalls.slice(-2)) {
    assert.equal(call.settings.damagePraetorianSuperCritDamage, 2000);
    assert.equal(call.settings.damageDicemasterMaxRollChance, 50);
  }
});

test('Damage skill toggle changes only Damage and skill bonuses remain personal to their owners', async () => {
  const app = load(damageFixture()), originalTeams = clone(app.state().focusTeams);
  const enabled = app.evaluationCalls.slice(-2).map(call => clone(call.result.metrics));
  await app.check('damage-skills', false);
  const disabled = app.evaluationCalls.slice(-2).map(call => clone(call.result.metrics));
  for (let index = 0; index < 2; index++) {
    assert.ok(enabled[index].damage > disabled[index].damage);
    for (const key of ['energy', 'powerMageEnergy', 'gold', 'experience']) assert.equal(disabled[index][key], enabled[index][key]);
  }
  await app.check('damage-skills', true);
  assert.deepEqual(app.evaluationCalls.slice(-2).map(call => clone(call.result.metrics)), enabled);
  assert.deepEqual(app.state().focusTeams, originalTeams);
  await app.change('teams', {attacker: 'a'}, 1); // Scout has no configured skill; Praetorian and Deadeye are supports.
  const supportSkillsOn = app.evaluationCalls.at(-2).result.metrics.damage;
  await app.check('damage-skills', false);
  assert.equal(app.evaluationCalls.at(-2).result.metrics.damage, supportSkillsOn);
});

test('Damage tile applies only to its occupant and enforces a single Damage tile per team', async () => {
  const app = load(damageFixture()), baseline = app.evaluationCalls.at(-2).result.metrics.damage;
  await app.change('teams', {tile: 'a:0'}, 'damage');
  assert.equal(app.state().focusTeams.damage.teams.a[0].tile, 'damage');
  assert.ok(Math.abs(app.evaluationCalls.at(-2).result.metrics.damage / baseline - 25.75) < 1e-10);
  const before = clone(app.state());
  await app.change('teams', {tile: 'a:1'}, 'damage');
  assert.deepEqual(app.state(), before);
  assert.equal(app.elements.get('alert').hidden, false);
  await app.change('teams', {tile: 'a:0'}, 'normal');
  await app.change('teams', {tile: 'a:1'}, 'damage');
  assert.equal(app.evaluationCalls.at(-2).result.metrics.damage, baseline);
  await app.change('teams', {tile: 'a:0'}, 'killGold');
  assert.equal(app.state().focusTeams.damage.teams.a[0].tile, 'killGold', 'Damage and Kill Gold have independent capacities');
});

test('Damage placements survive copy swap focus switching and exports and reject invalid inactive imports', async () => {
  const app = load(damageFixture());
  await app.change('teams', {tile: 'a:0'}, 'damage');
  await app.click('copy-team');
  await app.change('teams', {tile: 'a:0'}, 'normal');
  await app.click('swap-teams');
  assert.equal(app.state().focusTeams.damage.teams.a[0].tile, 'damage');
  assert.equal(app.state().focusTeams.damage.teams.b[0].tile, 'normal');
  await app.focus('energy');
  const exported = await app.export(), reloaded = load(exported), imported = load(); await imported.import(exported);
  for (const restored of [reloaded, imported]) {
    assert.deepEqual(restored.state(), exported);
    await restored.focus('damage');
    assert.equal(restored.state().focusTeams.damage.teams.a[0].tile, 'damage');
  }
  const before = app.state(), invalid = clone(before);
  invalid.focusTeams.damage.teams.a[1].tile = 'damage';
  await app.import(invalid);
  assert.match(app.elements.get('alert').textContent, /Could not import setup/);
  assert.deepEqual(app.state(), before);
});

test('Damage skill tile scales both active and mastery bonuses and Warden distance is explicit', async () => {
  const app = load(damageFixture()), baseline = app.evaluationCalls.at(-2).result.metrics.damage;
  await app.change('teams', {tile: 'a:0'}, 'skill');
  const actual = app.evaluationCalls.at(-2).result.metrics.damage / baseline;
  const expected = ((1 + 8616 / 100) / (1 + 7180 / 100))
    * ((1 + 7414.8 / 100) / (1 + 6179 / 100))
    * ((1 + 5 * 1723.2 / 100) / (1 + 5 * 1436 / 100))
    * ((1 + 5 * 148.8 / 100) / (1 + 5 * 124 / 100));
  assert.ok(Math.abs(actual - expected) < 1e-10);
  const panel = app.elements.get('damage-skill-breakdown');
  assert.equal(panel.hidden, false);
  assert.match(panel.innerHTML, /Praetorian/);
  assert.match(panel.innerHTML, /Ion Blades/);
  const warden = load(damageFixture('warden')), atReferenceDistance = warden.evaluationCalls.at(-2).result.metrics.damage;
  await warden.change('damage-warden-distance', null, 5.35);
  assert.equal(warden.state().settings.damageWardenDistance, 5.35);
  assert.ok(Math.abs(warden.evaluationCalls.at(-2).result.metrics.damage / atReferenceDistance - (1 + 180249 / 2 / 100) / (1 + 180249 / 100)) < 1e-10);
  const original = clone(warden.state().focusTeams.damage);
  await warden.focus('gold'); await warden.focus('damage');
  assert.deepEqual(warden.state().focusTeams.damage, original);
  assert.equal(Number(warden.elements.get('damage-warden-distance').value), 5.35);
});

test('Damage comparison recommends a scored tile and applies it only to the selected team', async () => {
  const app = load(damageFixture('militia')), panel = app.elements.get('damage-placement-comparison');
  assert.equal(panel.hidden, false);
  for (const key of ['a', 'b']) for (const tile of ['normal', 'milestone', 'synergy', 'skill', 'damage'])
    assert.match(panel.innerHTML, new RegExp(`data-damage-placement="${key}:${tile}"`));
  const before = clone(app.state().focusTeams.damage), oldScore = app.evaluationCalls.at(-2).result.metrics.damage;
  await app.click('damage-placement-comparison', {damageSwap: 'a'});
  const after = app.state().focusTeams.damage;
  assert.equal(after.teams.a[0].tile, 'damage', 'with no unlocked milestones or known skill, +2475% Damage wins');
  assert.deepEqual(after.teams.b, before.teams.b);
  assert.deepEqual(after.attackers, before.attackers);
  assert.deepEqual(after.names, before.names);
  assert.ok(app.evaluationCalls.at(-2).result.metrics.damage > oldScore);
  for (const [index, hero] of after.teams.a.entries()) for (const key of ['id', 'level', 'locked']) assert.equal(hero[key], before.teams.a[index][key]);
  await app.focus('energy');
  for (const id of ['damage-settings', 'damage-placement-comparison', 'damage-skill-breakdown']) assert.equal(app.elements.get(id).hidden, true);
  await app.focus('damage');
  for (const id of ['damage-settings', 'damage-placement-comparison', 'damage-skill-breakdown']) assert.equal(app.elements.get(id).hidden, false);
});

test('Damage suggestions retain skill settings and auto attacker selection uses the resulting skill score', async () => {
  const app = load(damageFixture('militia')), originalA = clone(app.state().focusTeams.damage.teams.a);
  await app.check('choose-attacker', true);
  const proposed = [slot('militia', 0, false, 'damage'), slot('deadeye', 0, false, 'skill')];
  app.suggest(proposed);
  await app.click('optimize'); await app.flush();
  assert.equal(app.optimizationCalls.at(-1).settings.damageHero, 'best');
  assert.equal(app.optimizationCalls.at(-1).settings.damageSkills, true);
  assert.equal(app.optimizationCalls.at(-1).settings.damageTile, 2475);
  assert.deepEqual(app.state().focusTeams.damage.teams.b, proposed);
  assert.equal(app.state().focusTeams.damage.attackers.b, 1, 'captured Deadeye skill outranks an unbuffed zero-level Militia');
  assert.deepEqual(app.state().focusTeams.damage.teams.a, originalA);
  assert.doesNotMatch(app.elements.get('suggestion-note').textContent, /skill DPS is not modeled|personal skill-power.*proxy/i);
  app.suggest(proposed);
  await app.click('teams', {suggestTiles: 'b'}); await app.flush();
  assert.equal(app.optimizationCalls.at(-1).settings.damageHero, 1, 'tile search keeps the selected attacker');
  assert.equal(app.optimizationCalls.at(-1).focus, 'damage');
  assert.deepEqual(app.state().focusTeams.damage.teams.b, proposed);
  assert.doesNotMatch(app.elements.get('suggestion-note').textContent, /skill DPS is not modeled|personal skill-power.*proxy/i);
});

function damageSupportFixture(supports = ['druid'], attacker = 'militia') {
  const initial = damageFixture(attacker);
  initial.settings.maxTier = 1;
  initial.focusTeams.damage.teams = Object.fromEntries(['a', 'b'].map(key => [key, [slot(attacker, 0), ...supports.map(id => slot(id, 0))]]));
  return initial;
}

function buffSwapFixture(supports = ['titan', 'witch', 'apprentice'], attacker = 'praetorian') {
  const initial = damageSupportFixture(supports, attacker);
  initial.focus = 'damageBuffSwap';
  initial.focusTeams.damageBuffSwap = clone(initial.focusTeams.damage);
  delete initial.focusTeams.damageBuffSwap.damageKillStacks;
  delete initial.focusTeams.damageBuffSwap.damageRollPercent;
  delete initial.focusTeams.damageBuffSwap.damageSupportSeconds;
  initial.focusTeams.damageBuffSwap.names = {a: 'Buff swap A', b: 'Buff swap B'};
  return initial;
}

test('version 10 adds independent buff-swap copies of Damage A/B and preserves explicit kill stacks', async () => {
  const initial = damageSupportFixture(['witch', 'apprentice', 'titan'], 'warden'); initial.version = 10;
  delete initial.focusTeams.damageBuffSwap;
  initial.settings.damageSupportStacks = 37;
  initial.focusTeams.damage.names = {a: 'My damage', b: 'My challenger'};
  initial.focusTeams.damage.chooseAttacker = true;
  initial.focusTeams.damage.teams.a[0] = slot('warden', 12000, true, 'damage');
  initial.focusTeams.damage.teams.b[0] = slot('praetorian', 14000, false, 'skill');
  const app = load(initial), migrated = app.state();
  assert.equal(migrated.version, 24);
  assert.equal(migrated.settings.damageSupportStacks, 37);
  assert.deepEqual(migrated.settings, {...legacySettingsAfterMigration(initial.settings), chanceReferences:clone(app.engine.defaultChanceReferences())});
  assert.deepEqual(migrated.focusTeams, migratedFocusTeams(initial));
  assert.deepEqual(migrated.focusTeams.damageBuffSwap.teams, migrated.focusTeams.damage.teams);
  assert.equal(app.elements.get('migration-notice').hidden, false);
  assert.match(app.elements.get('migration-description').textContent, /Buff swap starts with its own copy/);
  const imported = load(); await imported.import(initial);
  assert.deepEqual(imported.state(), migrated);
  await app.focus('damageBuffSwap');
  await app.change('teams', {level: 'a:0'}, 9876);
  await app.change('teams', {name: 'a'}, 'Separate deployed team');
  await app.change('teams', {attacker: 'b'}, 1);
  await app.check('choose-attacker', false);
  assert.deepEqual(app.state().focusTeams.damage, migrated.focusTeams.damage);
  const exported = await app.export();
  assert.deepEqual(load(exported).state(), exported);
  assert.equal(load(exported).elements.get('migration-notice').hidden, true);
});

test('buff-swap comparisons score only the chosen attacker and deployed Witch/Apprentice debuffs', async () => {
  const app = load(buffSwapFixture()), settings = clone(app.state().settings);
  assert.match(app.elements.get('focus-controls').innerHTML, /data-focus="damageBuffSwap"/);
  assert.match(app.elements.get('teams').innerHTML, /data-attacker="a"/);
  assert.equal(app.elements.get('attacker-search-option').hidden, false);
  for (const call of app.evaluationCalls.slice(-2)) {
    assert.equal(call.settings.damageSupportMode, 'debuffs');
    assertSingleAttacker(call, 0);
    assert.deepEqual(Array.from(call.result.damageSupportSkills.skills, skill => skill.id), ['witch', 'apprentice']);
    assert.ok(call.result.heroes[0].damageSkill.activeEffects.length > 0);
  }
  const buffDamage = app.evaluationCalls.at(-2).result.metrics.damage;
  const breakdown = app.elements.get('damage-support-breakdown').innerHTML;
  assert.match(breakdown, /Witch/); assert.match(breakdown, /Apprentice/);
  assert.doesNotMatch(breakdown, /data-damage-support="[ab]:titan"/);
  assert.doesNotMatch(app.elements.get('metrics').innerHTML, /NaN|undefined/);
  await app.change('teams', {attacker: 'a'}, 1);
  assertSingleAttacker(app.evaluationCalls.at(-2), 1);
  assert.equal(app.evaluationCalls.at(-2).settings.damageSupportMode, 'debuffs');
  await app.focus('damage');
  for (const call of app.evaluationCalls.slice(-2)) {
    assert.equal(call.settings.damageSupportMode, 'all');
    assert.ok(call.result.damageSupportSkills.skills.some(skill => skill.id === 'titan'));
  }
  assert.ok(app.evaluationCalls.at(-2).result.metrics.damage > buffDamage);
  assert.deepEqual(app.state().settings, settings, 'Switching modes must not rewrite shared skill settings');
  await app.focus('gold');
  assert.equal(app.evaluationCalls.at(-2).settings.damageSupportMode, 'all');
});

test('buff-swap debuff skill tiles still use the first copy and leave other support skills unscored', async () => {
  const app = load(buffSwapFixture(['witch', 'witch', 'titan'], 'militia'));
  const score = () => app.evaluationCalls.at(-2).result.metrics.damage;
  const baseline = score();
  await app.change('teams', {tile: 'a:2'}, 'skill');
  assert.equal(score(), baseline);
  await app.change('teams', {tile: 'a:3'}, 'skill');
  assert.equal(score(), baseline, 'A deployed Titan skill tile has no support skill effect in buff-swap mode');
  await app.change('teams', {tile: 'a:1'}, 'skill');
  assert.ok(score() > baseline);
  const skills = app.evaluationCalls.at(-2).result.damageSupportSkills.skills;
  assert.equal(skills.length, 1);
  assert.equal(skills[0].id, 'witch');
  assert.equal(skills[0].ownerIndex, 1);
  assert.equal(skills[0].tileBoost, 1.2);
});

test('buff-swap fixed-attacker team and placement searches use the Damage objective with debuffs only', async () => {
  const app = load(buffSwapFixture()), normalDamage = clone(app.state().focusTeams.damage);
  await app.change('teams', {attacker: 'b'}, 1);
  await app.click('teams', {suggestTiles: 'a'}); await app.flush();
  await app.click('teams', {suggestTiles: 'b'}); await app.flush();
  await app.click('optimize'); await app.flush();
  assert.deepEqual(app.optimizationCalls.map(call => [call.method, call.focus, call.settings.damageHero, call.settings.damageSupportMode]),
    [['optimizePlacements', 'damage', 0, 'debuffs'], ['optimizePlacements', 'damage', 1, 'debuffs'], ['optimizeTeam', 'damage', 1, 'debuffs']]);
  assert.deepEqual(app.state().focusTeams.damage, normalDamage);
  assert.equal(app.elements.get('alert').hidden, true);
  assert.doesNotMatch(app.elements.get('suggestion-note').textContent, /NaN|undefined|skill DPS is not modeled|personal skill-power.*proxy/i);
});

test('buff-swap best-attacker search and attacker recovery evaluate under the same debuff rules', async () => {
  const app = load(buffSwapFixture([], 'militia')), before = clone(app.state().focusTeams.damageBuffSwap);
  await app.check('choose-attacker', true);
  const proposed = [slot('militia', 0, false, 'damage'), slot('deadeye', 0, false, 'skill'), slot('titan', 0)];
  app.suggest(proposed);
  const startCalls = app.evaluationCalls.length;
  await app.click('optimize'); await app.flush();
  const search = app.optimizationCalls.at(-1);
  assert.equal(search.focus, 'damage');
  assert.equal(search.settings.damageHero, 'best');
  assert.equal(search.settings.damageSupportMode, 'debuffs');
  const result = app.state().focusTeams.damageBuffSwap;
  assert.equal(result.attackers.b, 1);
  assert.deepEqual(result.teams.a, before.teams.a);
  assert.ok(app.evaluationCalls.slice(startCalls).every(call => call.settings.damageSupportMode === 'debuffs'));
  assertSingleAttacker(app.evaluationCalls.at(-1), 1);
  assert.match(app.elements.get('suggestion-note').textContent, /Selected Deadeye/);
  await app.click('teams', {remove: 'b:1'});
  const recovery = app.evaluationCalls.slice(-3);
  assert.ok(recovery.every(call => call.settings.damageSupportMode === 'debuffs'));
  assertSingleAttacker(app.evaluationCalls.at(-1), app.state().focusTeams.damageBuffSwap.attackers.b);
});

test('buff-swap exposes attacker tools and only its eligible debuff profiles', async () => {
  const app = load(buffSwapFixture());
  const sections = ['damage-settings', 'damage-support-settings', 'damage-placement-comparison', 'damage-skill-breakdown', 'damage-support-breakdown'];
  for (const id of sections) assert.equal(app.elements.get(id).hidden, false, `${id} remains available for buff swap`);
  assert.equal(app.elements.get('damage-full-support-scenario').hidden, true);
  assert.equal(app.elements.get('damage-buff-swap-note').hidden, false);
  assert.equal(app.elements.get('damage-support-title').textContent, 'Witch & Apprentice debuffs');
  const options = () => [...app.elements.get('damage-support-profile-hero').innerHTML.matchAll(/<option value="([^"]+)"/g)].map(match => match[1]);
  assert.deepEqual(options().sort(), ['apprentice', 'witch']);
  await app.change('damage-support-profile-hero', null, 'witch');
  await app.change('damage-support-profile-fields', {damageSupportField: 'damageSupportWitchDamageTaken'}, 9000);
  await app.focus('damage');
  assert.equal(app.elements.get('damage-full-support-scenario').hidden, false);
  assert.equal(app.elements.get('damage-buff-swap-note').hidden, true);
  assert.ok(options().includes('titan'));
  await app.change('damage-support-profile-hero', null, 'titan');
  await app.focus('damageBuffSwap');
  assert.equal(app.elements.get('damage-full-support-scenario').hidden, true);
  assert.deepEqual(options().sort(), ['apprentice', 'witch']);
  assert.doesNotMatch(app.elements.get('damage-support-profile-fields').innerHTML, /damageSupportTitan/);
  assert.equal(app.state().settings.damageSupportWitchDamageTaken, 9000);
  await app.focus('energy');
  for (const id of sections) assert.equal(app.elements.get(id).hidden, true);
});

test('buff-swap attacker tile comparison applies its recommendation only to that saved pair', async () => {
  const app = load(buffSwapFixture([], 'militia')), before = clone(app.state().focusTeams);
  const panel = app.elements.get('damage-placement-comparison');
  assert.equal(panel.hidden, false);
  assert.match(panel.innerHTML, /data-damage-placement="a:damage"/);
  await app.click('damage-placement-comparison', {damageSwap: 'a'});
  assert.equal(app.state().focusTeams.damageBuffSwap.teams.a[0].tile, 'damage');
  assert.deepEqual(app.state().focusTeams.damageBuffSwap.teams.b, before.damageBuffSwap.teams.b);
  for (const focus of focuses.filter(key => key !== 'damageBuffSwap')) assert.deepEqual(app.state().focusTeams[focus], before[focus]);
});

test('version 8 migration adds Damage support profiles without changing teams or captured attacker settings', () => {
  const initial = damageSupportFixture(['druid', 'wizard']); initial.version = 8;
  for (const key of Object.keys(initial.settings)) if (/^damageSupport|^damageNecromancerRoll$/.test(key)) delete initial.settings[key];
  initial.settings.damageSkills = false;
  initial.settings.damageWardenDistance = 4.25;
  initial.settings.damageWardenReferenceDistance = 10.7;
  initial.settings.damageWardenReferenceBonus = 180249;
  initial.settings.damagePraetorianSuperCritDamage = 9000;
  initial.focusTeams.damage.teams.a[0] = slot('warden', 4321, true, 'damage');
  const app = load(initial), migrated = app.state();
  assert.equal(migrated.version, 24);
  assert.deepEqual(migrated.focusTeams, migratedFocusTeams(initial));
  for (const [key, value] of Object.entries(legacySettingsAfterMigration(initial.settings))) assert.deepEqual(migrated.settings[key], key === 'chanceReferences' ? clone(app.engine.defaultChanceReferences()) : value, `Existing setting ${key} should survive migration`);
  for (const [key, value] of Object.entries({damageSupportSkills: true, damageSupportSeconds: 20, damageSupportStacks: 0,
    damageSupportTeleports: 3, damageNecromancerRoll: 'midpoint', damageSupportDruidDamage: 7180,
    damageSupportDruidDamagePerSecond: 82.4, damageSupportWizardTripleShotChance: 206, damageSupportNecromancerDamageMax: 8070}))
    assert.equal(migrated.settings[key], value);
  assert.equal(app.elements.get('damage-support-skills').checked, true);
  assert.equal(app.elements.get('damage-necromancer-roll').value, 'midpoint');
  assert.equal(app.elements.get('migration-notice').hidden, false);
  assert.equal(load(migrated).elements.get('migration-notice').hidden, true);
});

test('Damage support settings persist across focuses reload export import and both suggestion paths', async () => {
  const app = load(damageSupportFixture()), originalTeams = clone(app.state().focusTeams);
  await app.change('damage-support-teleports', null, 4);
  await app.check('damage-support-skills', false);
  await app.focus('gold'); await app.focus('damage');
  assert.equal(app.elements.get('damage-support-skills').checked, false);
  assert.equal(Number(app.elements.get('damage-support-teleports').value), 4);
  assert.deepEqual(app.state().focusTeams, originalTeams);
  await app.click('teams', {suggestTiles: 'a'}); await app.flush();
  await app.click('optimize'); await app.flush();
  for (const call of app.optimizationCalls.slice(-2)) {
    assert.equal(call.focus, 'damage');
    assert.equal(call.settings.damageSupportSkills, false);
    assert.equal(call.settings.damageSupportTeleports, 4);
    assert.equal(call.settings.damageWardenDistance, 10.7);
    assert.equal(call.settings.damageWardenReferenceBonus, 180249);
  }
  const exported = await app.export(), imported = load(); await imported.import(exported);
  for (const restored of [load(exported), imported]) assert.deepEqual(restored.state(), exported);
});

test('pre-10 saves adopt zero kill stacks once while keeping time, teleports, profiles and every team', async () => {
  for (const previousStacks of [undefined, 0, 20, 100, 150]) {
    const initial = damageSupportFixture(['battlemage', 'spelldancer', 'druid']); initial.version = 9;
    if (previousStacks === undefined) delete initial.settings.damageSupportStacks;
    else initial.settings.damageSupportStacks = previousStacks;
    initial.settings.damageSupportSeconds = 13;
    initial.settings.damageSupportTeleports = 5;
    initial.settings.damageSupportSpelldancerCritDamagePerStack = 150;
    const app = load(initial), migrated = app.state();
    assert.equal(migrated.version, 24);
    assert.equal(migrated.settings.damageSupportStacks, 0);
    assert.deepEqual(migrated.focusTeams, migratedFocusTeams(initial));
    assert.deepEqual(migrated.supportRanking, initial.supportRanking);
    for (const [key, value] of Object.entries(legacySettingsAfterMigration(initial.settings))) if (key !== 'damageSupportStacks')
      assert.deepEqual(migrated.settings[key], key === 'chanceReferences' ? clone(app.engine.defaultChanceReferences()) : value, `${key} survives the zero-kill migration`);
    assert.equal(Number(app.elements.get('damage-support-stacks').value), 0);
    assert.equal(app.elements.get('migration-notice').hidden, false);
    for (const call of app.evaluationCalls.slice(-2)) assert.equal(call.settings.damageSupportStacks, 0);
    const imported = load(); await imported.import(initial);
    assert.deepEqual(imported.state(), migrated, 'Import uses the same one-time migration as local saves');
    await app.focus('immortal');
    await app.change('damage-support-stacks', null, 25);
    const exported = await app.export();
    assert.equal(exported.version, 24);
    assert.equal(exported.settings.damageSupportStacks, 25);
    const reloaded = load(exported); await imported.import(exported);
    for (const restored of [reloaded, imported]) {
      assert.deepEqual(restored.state(), exported, 'Explicit changes in the current format survive reload and import');
      assert.equal(restored.elements.get('migration-notice').hidden, true);
    }
  }
});

test('Damage mastery time scales all four timed supports in both teams and suggestions', async () => {
  const rates = {apprentice:41.2, druid:82.4, witch:82.4, templar:41.2};
  const app = load(damageSupportFixture(Object.keys(rates), 'scout'));
  const slider = app.elements.get('damage-mastery-seconds');
  assert.equal(Number(slider.value), 20);
  assert.equal(Number(slider.max), 60);
  const scores = [];
  for (const seconds of [0, 6.1, 60]) {
    await app.change('damage-mastery-seconds', null, seconds);
    assert.equal(Number(app.elements.get('damage-mastery-seconds-value').value), seconds);
    for (const call of app.evaluationCalls.slice(-2)) {
      const support = call.result.damageSupportSkills;
      assert.equal(support.seconds, seconds);
      for (const [id, rate] of Object.entries(rates)) {
        const skill = support.skills.find(skill => skill.id === id);
        assert.equal(skill.masteryEffects.length, seconds === 0 ? 0 : 1);
        if (seconds > 0) assert.equal(skill.masteryEffects[0].value, seconds * rate);
      }
      const score = app.engine.makeScorer(call.settings, 'damage', call.team)(call.team);
      assert.ok(Math.abs(score / call.result.metrics.damage - 1) < 1e-10);
    }
    scores.push(app.evaluationCalls.at(-1).result.metrics.damage);
  }
  assert.ok(scores[0] < scores[1] && scores[1] < scores[2]);
  await app.click('teams', {suggestTiles:'a'}); await app.flush();
  await app.click('optimize'); await app.flush();
  assert.deepEqual(app.optimizationCalls.slice(-2).map(call => call.settings.damageSupportSeconds), [60, 60]);
});

test('Damage inherits saved mastery time and stores its own exact duration independently of other controls', async () => {
  const initial = damageSupportFixture(['witch']);
  delete initial.focusTeams.damage.damageSupportSeconds;
  initial.settings.damageSupportSeconds = 93.7;
  initial.focusTeams.damage.damageKillStacks = 12;
  initial.focusTeams.damage.damageRollPercent = 37;
  const app = load(initial), slider = app.elements.get('damage-mastery-seconds');
  assert.equal(Number(slider.value), 93.7);
  assert.equal(Number(slider.max), 93.7);
  for (const [input, expected] of [[110.3, 110.3], [1000001, 1000000], [0, 0]]) {
    await app.change('damage-mastery-seconds-value', null, input);
    assert.equal(Number(slider.max), Math.max(60, expected));
    assert.equal(Number(slider.value), expected);
    assert.equal(app.state().focusTeams.damage.damageSupportSeconds, expected);
    assert.equal(app.state().settings.damageSupportSeconds, 93.7);
    assert.equal(app.evaluationCalls.at(-1).result.damageSupportSkills.seconds, expected);
    assert.equal(Number(app.elements.get('damage-kill-stacks').value), 12);
    assert.equal(Number(app.elements.get('damage-roll-percent').value), 37);
  }
  const exported = await app.export(), imported = load(); await imported.import(exported);
  for (const restored of [load(exported), imported]) assert.equal(Number(restored.elements.get('damage-mastery-seconds-value').value), 0);
  await app.focus('damageBuffSwap');
  assert.equal(app.elements.get('damage-mastery-time-settings').hidden, true);
  assert.equal(app.evaluationCalls.at(-1).result.damageSupportSkills.seconds, 93.7);
  await app.change('damage-support-seconds', null, 15);
  await app.focus('damage');
  assert.equal(app.evaluationCalls.at(-1).result.damageSupportSkills.seconds, 0);
  assert.equal(app.state().settings.damageSupportSeconds, 15);
});

test('Damage kill stacks default to one on older saves and apply to both teams, rankings and suggestions', async () => {
  const initial = damageSupportFixture(['battlemage', 'spelldancer', 'druid'], 'gladiator');
  initial.focusTeams.damage.teams.b[0].id = 'assassin';
  delete initial.focusTeams.damage.damageKillStacks;
  const app = load(initial);
  const control = app.elements.get('damage-kill-stacks');
  assert.equal(Number(control.value), 1);
  const atOne = app.evaluationCalls.slice(-2).map(call => call.result.metrics);
  for (const [count, id] of [[0, 'damage-kill-stacks'], [100, 'damage-kill-stacks-value']]) {
    await app.change(id, null, count);
    assert.equal(Number(control.value), count);
    assert.equal(Number(app.elements.get('damage-kill-stacks-value').value), count);
    for (const [index, call] of app.evaluationCalls.slice(-2).entries()) {
      assert.equal(call.result.heroes[0].damageSkill.attackerKills, count);
      assert.equal(call.result.damageSupportSkills.stacks, count);
      for (const hero of ['battlemage', 'spelldancer']) {
        const skill = call.result.damageSupportSkills.skills.find(entry => entry.id === hero);
        assert.equal(skill.masteryEffects.length, count === 0 ? 0 : 1);
        assert.ok(skill.activeEffects.length > 0);
      }
      const druid = call.result.damageSupportSkills.skills.find(skill => skill.id === 'druid');
      assert.ok(Math.abs(druid.factor - 72.8 * 17.48) < 1e-8);
      const metrics = call.result.metrics;
      assert.ok(count === 0 ? metrics.damage < atOne[index].damage : metrics.damage > atOne[index].damage);
      for (const focus of ['gold', 'experience', 'energy', 'powerMageEnergy']) assert.equal(metrics[focus], atOne[index][focus]);
    }
  }
  await app.click('support-rankings', {supportHero: 'spelldancer'});
  const report = assertSupportRankingValues(app);
  assert.equal(report.damageSupportContext.stacks, 100);
  assert.equal(report.damageSupportContext.seconds, 20);
  await app.click('teams', {suggestTiles: 'a'}); await app.flush();
  await app.click('optimize'); await app.flush();
  for (const call of app.optimizationCalls.slice(-2)) {
    assert.equal(call.focus, 'damage');
    assert.equal(call.settings.damageKillStacks, 100);
    assert.equal(call.settings.damageSupportSeconds, 20);
  }
});

test('the Damage slider preserves zero and 100 across reload, import and focus changes', async () => {
  const app = load(damageFixture());
  for (const value of [0, 100]) {
    await app.change('damage-kill-stacks', null, value);
    const exported = await app.export();
    assert.equal(exported.focusTeams.damage.damageKillStacks, value);
    const imported = load();
    await imported.import(exported);
    assert.equal(load(exported).state().focusTeams.damage.damageKillStacks, value);
    assert.equal(Number(imported.elements.get('damage-kill-stacks').value), value);
  }
  for (const focus of [...allFocuses, 'immortal']) {
    await app.focus(focus);
    assert.equal(app.elements.get('damage-kill-stack-settings').hidden, focus !== 'damage');
    assert.equal(app.elements.get('damage-mastery-time-settings').hidden, focus !== 'damage');
    if (focus !== 'immortal') {
      const settings = app.evaluationCalls.at(-1).settings;
      assert.equal(settings.damageKillStacks, focus === 'damage' ? 100 : undefined);
      assert.equal(settings.damageRollPercent, focus === 'damage' ? 50 : undefined);
    }
  }
});

test('Damage support toggle changes only Damage and remains independent of attacker skills', async () => {
  const app = load(damageSupportFixture(['druid'], 'praetorian')), originalTeams = clone(app.state().focusTeams);
  const enabled = app.evaluationCalls.slice(-2).map(call => clone(call.result.metrics));
  await app.check('damage-support-skills', false);
  const disabled = app.evaluationCalls.slice(-2).map(call => clone(call.result.metrics));
  for (let index = 0; index < 2; index++) {
    assert.ok(Math.abs(enabled[index].damage / disabled[index].damage - 72.8 * 17.48) < 1e-8);
    for (const key of ['energy', 'powerMageEnergy', 'gold', 'experience']) assert.equal(disabled[index][key], enabled[index][key]);
  }
  assert.equal(app.state().settings.damageSkills, true);
  await app.check('damage-skills', false);
  const bothOff = app.evaluationCalls.at(-2).result.metrics.damage;
  await app.check('damage-support-skills', true);
  assert.ok(Math.abs(app.evaluationCalls.at(-2).result.metrics.damage / bothOff - 72.8 * 17.48) < 1e-8);
  assert.equal(app.state().settings.damageSkills, false);
  assert.deepEqual(app.state().focusTeams, originalTeams);
});

test('Damage support skills use the first duplicate owner and only that copy receives skill tile boosts', async () => {
  const app = load(damageSupportFixture(['druid', 'druid'])), baseline = app.evaluationCalls.at(-2).result.metrics.damage;
  const support = () => app.evaluationCalls.at(-2).result.damageSupportSkills;
  assert.equal(support().skills.length, 1);
  assert.equal(support().skills[0].id, 'druid');
  assert.equal(support().skills[0].ownerIndex, 1);
  await app.change('teams', {tile: 'a:2'}, 'skill');
  assert.equal(app.evaluationCalls.at(-2).result.metrics.damage, baseline, 'A skill tile on a later duplicate must not strengthen the first caster');
  assert.equal(support().skills[0].tileBoost, 1);
  await app.change('teams', {tile: 'a:1'}, 'skill');
  assert.ok(Math.abs(app.evaluationCalls.at(-2).result.metrics.damage / baseline - (87.16 * 20.776) / (72.8 * 17.48)) < 1e-10);
  assert.equal(support().skills[0].tileBoost, 1.2);
  assert.equal(support().skills[0].masteryTileBoost, 1.2);
  assert.equal(support().skills[0].ownerIndex, 1);
  const panel = app.elements.get('damage-support-breakdown');
  assert.equal(panel.hidden, false);
  for (const key of ['a', 'b']) {
    assert.equal((panel.innerHTML.match(new RegExp(`data-damage-support="${key}:druid"`, 'g')) || []).length, 1, 'Each team should show one Druid buff owner');
    assert.match(panel.innerHTML.match(new RegExp(`<tr data-damage-support="${key}:druid">([^]*?)</tr>`))[1], /Slot 2 · first copy/);
  }
  for (const value of ['Druid', '8,616', '1,977.6']) assert.ok(panel.innerHTML.includes(value), `Support breakdown should show ${value}`);
  await app.focus('energy'); assert.equal(panel.hidden, true); assert.equal(app.elements.get('damage-support-settings').hidden, true);
  await app.focus('damage'); assert.equal(panel.hidden, false); assert.equal(app.elements.get('damage-support-settings').hidden, false);
});

test('Damage support profile edits affect the score and survive editor switches reload import and suggestions', async () => {
  const app = load(damageSupportFixture()), baseline = app.evaluationCalls.at(-2).result.metrics.damage;
  await app.change('damage-support-profile-hero', null, 'druid');
  assert.match(app.elements.get('damage-support-profile-fields').innerHTML, /damageSupportDruidDamagePerSecond/);
  await app.change('damage-support-profile-fields', {damageSupportField: 'damageSupportDruidDamage'}, 9000);
  await app.change('damage-support-profile-fields', {damageSupportField: 'damageSupportDruidDamagePerSecond'}, 100);
  assert.ok(Math.abs(app.evaluationCalls.at(-2).result.metrics.damage / baseline - (91 * 21) / (72.8 * 17.48)) < 1e-10);
  await app.change('damage-support-profile-hero', null, 'necromancer');
  assert.match(app.elements.get('damage-support-profile-fields').innerHTML, /damageSupportNecromancerDamageMax/);
  await app.change('damage-support-profile-hero', null, 'druid');
  assert.match(app.elements.get('damage-support-profile-fields').innerHTML, /data-damage-support-field="damageSupportDruidDamage"[^>]*value="9000"|value="9000"[^>]*data-damage-support-field="damageSupportDruidDamage"/);
  const before = clone(app.state().settings);
  await app.change('damage-support-profile-fields', {damageSupportField: 'unknownSupportField'}, 99999);
  assert.deepEqual(app.state().settings, before);
  const exported = await app.export(), imported = load(); await imported.import(exported);
  for (const restored of [load(exported), imported]) {
    assert.equal(restored.state().settings.damageSupportDruidDamage, 9000);
    assert.equal(restored.state().settings.damageSupportDruidDamagePerSecond, 100);
  }
  await app.click('teams', {suggestTiles: 'a'}); await app.flush();
  await app.click('optimize'); await app.flush();
  for (const call of app.optimizationCalls.slice(-2)) {
    assert.equal(call.settings.damageSupportDruidDamage, 9000);
    assert.equal(call.settings.damageSupportDruidDamagePerSecond, 100);
  }
});

test('Damage rolls default to 50%, update the Necromancer scores for both teams, and reach suggestions', async () => {
  const app = load(damageSupportFixture(['necromancer'])), midpoint = app.evaluationCalls.at(-2).result.metrics.damage;
  assert.equal(Number(app.elements.get('damage-roll-percent').value), 50);
  await app.change('damage-roll-percent', null, 100);
  const expected = (81.7 * 81.7 * 11.3 * 7.18 * 3.06) / (41.475 * 41.475 * 6.175 * 4.105 * 2.035);
  for (const call of app.evaluationCalls.slice(-2)) assert.ok(Math.abs(call.result.metrics.damage / midpoint - expected) < 1e-10);
  await app.change('damage-roll-percent-value', null, 27);
  assert.equal(Number(app.elements.get('damage-roll-percent').value), 27);
  await app.click('support-rankings', {supportHero:'necromancer'});
  assertSupportRankingValues(app);
  await app.click('teams', {suggestTiles:'a'}); await app.flush();
  await app.click('optimize'); await app.flush();
  assert.deepEqual(app.optimizationCalls.slice(-2).map(call => call.settings.damageRollPercent), [27, 27]);
});

test('Damage rolls migrate prior Necromancer choices once and preserve an explicit zero on reload and import', async () => {
  for (const [legacy, percent] of [['midpoint', 50], ['maximum', 100]]) {
    const initial = damageSupportFixture(['necromancer']);
    delete initial.focusTeams.damage.damageRollPercent;
    initial.settings.damageNecromancerRoll = legacy;
    const app = load(initial);
    assert.equal(Number(app.elements.get('damage-roll-percent').value), percent);
    await app.change('damage-roll-percent', null, 0);
    const exported = await app.export();
    assert.equal(exported.focusTeams.damage.damageRollPercent, 0);
    assert.equal(exported.settings.damageNecromancerRoll, legacy);
    const imported = load(); await imported.import(exported);
    for (const restored of [load(exported), imported]) assert.equal(Number(restored.elements.get('damage-roll-percent').value), 0);
  }
});

test('Wizard triple-shot chance caps at a three-times factor when the support gets a skill tile', async () => {
  const app = load(damageSupportFixture(['wizard'], 'scout')), baseline = app.evaluationCalls.at(-2).result.metrics.damage;
  await app.check('damage-support-skills', false);
  const withoutSupport = app.evaluationCalls.at(-2).result.metrics.damage;
  assert.ok(Math.abs(baseline / withoutSupport - 72.8 * 3) < 1e-10);
  await app.check('damage-support-skills', true);
  await app.change('teams', {tile: 'a:1'}, 'skill');
  assert.ok(Math.abs(app.evaluationCalls.at(-2).result.metrics.damage / baseline - 87.16 / 72.8) < 1e-10);
  assert.match(app.elements.get('damage-support-breakdown').innerHTML, /Wizard/);
});

function crusaderGoldFixture() {
  const initial = goldFixture();
  initial.focusTeams.gold.teams = {
    a: [slot('crusader', 0), slot('scout', 0), slot('crusader', 0)],
    b: [slot('crusader', 0), slot('scout', 0), slot('crusader', 0)]
  };
  initial.focusTeams.gold.attackers = {a: 0, b: 1};
  return initial;
}

test('current saves receive missing Crusader Gold defaults without changing any saved comparison', () => {
  const initial = crusaderGoldFixture();
  for (const key of ['goldCrusaderBonus', 'goldCrusaderMastery', 'goldCrusaderAttacks']) delete initial.settings[key];
  initial.focusTeams.gold.teams.a[0] = slot('crusader', 4321, true, 'skill');
  initial.settings.damageWardenDistance = 5.35;
  const app = load(initial), restored = app.state();
  assert.equal(restored.version, 24);
  assert.deepEqual(restored.focusTeams, initial.focusTeams);
  assert.equal(restored.settings.damageWardenDistance, 5.35);
  for (const [id, key, value] of [['gold-crusader-bonus', 'goldCrusaderBonus', 6420], ['gold-crusader-mastery', 'goldCrusaderMastery', 20.6], ['gold-crusader-attacks', 'goldCrusaderAttacks', 1]]) {
    assert.equal(restored.settings[key], value);
    assert.equal(Number(app.elements.get(id).value), value);
  }
  assert.equal(app.elements.get('migration-notice').hidden, true, 'New optional settings do not require a format migration');
});

test('Crusader attack count is normalized on input and import and skill controls follow the Gold toggle', async () => {
  const app = load(crusaderGoldFixture());
  for (const [input, expected] of [[-3, 0], [2.9, 2], [1000001, 1000000], ['not a number', 1]]) {
    await app.change('gold-crusader-attacks', null, input);
    assert.equal(app.state().settings.goldCrusaderAttacks, expected);
    assert.equal(Number(app.elements.get('gold-crusader-attacks').value), expected);
  }
  for (const [input, expected] of [[-4, 0], [8.7, 8], [2000000, 1000000]]) {
    const imported = crusaderGoldFixture(); imported.settings.goldCrusaderAttacks = input;
    await app.import(imported);
    assert.equal(app.state().settings.goldCrusaderAttacks, expected);
    assert.equal(load(imported).state().settings.goldCrusaderAttacks, expected);
  }
  await app.check('gold-skills', false);
  for (const id of ['gold-crusader-bonus', 'gold-crusader-mastery', 'gold-crusader-attacks']) assert.equal(app.elements.get(id).disabled, true);
  await app.check('gold-skills', true);
  for (const id of ['gold-crusader-bonus', 'gold-crusader-mastery', 'gold-crusader-attacks']) assert.equal(app.elements.get(id).disabled, false);
});

test('Crusader Gold settings persist across focuses reload export import and reach both suggestion paths', async () => {
  const app = load(crusaderGoldFixture()), original = clone(app.state().focusTeams);
  await app.change('gold-crusader-bonus', null, 7000);
  await app.change('gold-crusader-mastery', null, 25.5);
  await app.change('gold-crusader-attacks', null, 123);
  await app.focus('damage'); await app.focus('gold');
  assert.deepEqual(app.state().focusTeams, original);
  assert.equal(Number(app.elements.get('gold-crusader-bonus').value), 7000);
  assert.equal(Number(app.elements.get('gold-crusader-mastery').value), 25.5);
  assert.equal(Number(app.elements.get('gold-crusader-attacks').value), 123);
  await app.click('teams', {suggestTiles: 'a'}); await app.flush();
  await app.click('optimize'); await app.flush();
  for (const call of app.optimizationCalls.slice(-2)) {
    assert.equal(call.focus, 'gold');
    assert.equal(call.settings.goldCrusaderBonus, 7000);
    assert.equal(call.settings.goldCrusaderMastery, 25.5);
    assert.equal(call.settings.goldCrusaderAttacks, 123);
  }
  const exported = await app.export(), imported = load(); await imported.import(exported);
  for (const restored of [load(exported), imported]) assert.deepEqual(restored.state(), exported);
  for (const focus of focuses.filter(key => key !== 'gold')) assert.deepEqual(app.state().focusTeams[focus], original[focus]);
});

test('Golden Arrows payout belongs only to the selected Crusader copy and adds to the unchanged boss kill', async () => {
  const app = load(crusaderGoldFixture());
  const a = () => app.evaluationCalls.at(-2).result;
  const b = () => app.evaluationCalls.at(-1).result;
  const selected = () => a().heroes[app.state().focusTeams.gold.attackers.a].goldSkill;
  assert.ok(Math.abs(a().metrics.gold - 33.1) < 1e-10);
  assert.equal(selected().killScore, 1);
  assert.ok(Math.abs(selected().attackGold - 32.1) < 1e-10);
  assert.equal(b().metrics.gold, 1, 'Supporting Crusader copies do not pay out for the Scout attacker');
  await app.change('teams', {tile: 'a:2'}, 'skill');
  assert.ok(Math.abs(a().metrics.gold - 33.1) < 1e-10, 'A tile on an unselected Crusader does not boost the killer');
  await app.change('teams', {attacker: 'a'}, 2);
  assert.ok(Math.abs(a().metrics.gold - 39.52) < 1e-10);
  assert.equal(selected().tileBoost, 1.2);
  assert.equal(selected().killScore, 1);
  await app.change('gold-crusader-attacks', null, 2);
  assert.ok(Math.abs(a().metrics.gold - 87.562144) < 1e-10);
  assert.equal(selected().attacks, 2);
  assert.equal(selected().killScore, 1);
  assert.equal(b().metrics.gold, 1);
  const panel = app.elements.get('gold-attacker-skill-breakdown');
  assert.equal(panel.hidden, false);
  assert.match(panel.innerHTML, /Golden Arrows/);
  for (const key of ['attacks', 'factor', 'payout', 'base']) assert.match(panel.innerHTML, new RegExp(`data-gold-attacker-skill="a:${key}"`));
  const comparison = app.elements.get('gold-comparison');
  for (const [team, values] of Object.entries({a: {kill: 1, attacks: 86.562144, total: 87.562144}, b: {kill: 1, attacks: 0, total: 1}})) {
    for (const [key, expected] of Object.entries(values)) {
      const cell = comparison.innerHTML.match(new RegExp(`data-gold-total="${team}:${key}"[^>]*title="([^"]+)"`));
      assert.ok(cell, `Gold comparison should expose ${team}:${key}`);
      assert.ok(Math.abs(Number(cell[1].replaceAll(',', '')) - expected) < 0.00001, `Gold comparison ${team}:${key} should show the selected attacker's payout`);
    }
  }
  const before = clone(a().metrics);
  await app.check('gold-skills', false);
  assert.equal(a().metrics.gold, 1);
  for (const key of ['damage', 'energy', 'powerMageEnergy', 'experience']) assert.equal(a().metrics[key], before[key]);
  await app.check('gold-skills', true);
  assert.deepEqual(clone(a().metrics), before);
  await app.focus('energy'); assert.equal(panel.hidden, true);
  await app.focus('gold'); assert.equal(panel.hidden, false);
  assert.equal(app.state().focusTeams.gold.attackers.a, 2);
});

test('Crusader attack payout excludes Gold support kill buffs while the boss kill still responds to them', async () => {
  const initial = crusaderGoldFixture(); initial.focusTeams.gold.teams.a = [slot('crusader', 0), slot('hunter', 0), slot('rogue', 0), slot('sovereign', 0)];
  const app = load(initial), before = clone(app.evaluationCalls.at(-2).result.heroes[0].goldSkill);
  assert.ok(Math.abs(before.attackGold - 32.1) < 1e-10);
  await app.change('gold-rogue-bonus', null, 20000);
  await app.change('gold-hunter-bonus', null, 50000);
  await app.change('gold-sovereign-amount', null, 9000);
  const after = app.evaluationCalls.at(-2).result.heroes[0].goldSkill;
  assert.equal(after.attackGold, before.attackGold);
  assert.equal(after.baseKillGold, before.baseKillGold);
  assert.ok(after.killScore > before.killScore);
  assert.equal(after.totalScore, after.killScore + after.attackGold);
});

test('Crusader skill tile appears in the Gold comparison and its winning swap applies only to that team', async () => {
  const app = load(crusaderGoldFixture());
  await app.change('gold-kill-tile', null, 0);
  const panel = app.elements.get('gold-placement-comparison'), before = clone(app.state().focusTeams.gold);
  assert.match(panel.innerHTML, /data-gold-placement="a:skill"/);
  assert.match(panel.innerHTML, /Skill/);
  await app.click('gold-placement-comparison', {goldSwap: 'a'});
  const after = app.state().focusTeams.gold;
  assert.equal(after.teams.a[0].tile, 'skill', 'With no Kill Gold tile bonus or unlocked milestones, the scored Golden Arrows boost wins');
  assert.deepEqual(after.teams.b, before.teams.b);
  assert.deepEqual(after.attackers, before.attackers);
  assert.deepEqual(after.names, before.names);
  for (const [index, hero] of after.teams.a.entries()) for (const key of ['id', 'level', 'locked']) assert.equal(hero[key], before.teams.a[index][key]);
  assert.ok(Math.abs(app.evaluationCalls.at(-2).result.metrics.gold - 39.52) < 1e-10);
});

test('saved hero ranks apply across focuses and team trials inherit each field independently', async () => {
  const saved = goldFixture();
  saved.version = 19;
  saved.settings.heroAscensions = {hunter:{milestoneLevel:5,synergyLevel:5,killGoldLevel:7}};
  const app = load(saved);
  await app.change('ascension-global-kill-gold',null,1);
  const current = clone(app.state().settings.heroAscensions);
  assert.equal(current.hunter.globalKillGoldLevel,1);
  await app.change('ascension-scope',null,'b');
  await app.click('ascension-hunter-gold');
  await app.change('ascension-global-kill-gold',null,0);
  const trial = {milestoneLevel:0,synergyLevel:0,killGoldLevel:14,globalKillGoldLevel:0};
  const grades = () => app.evaluationCalls.slice(-2).map(call => call.settings.heroAscensions.hunter);
  assert.deepEqual(grades(),[current.hunter,trial]);
  assert.deepEqual(app.state().settings.heroAscensions,current);
  assert.deepEqual(app.state().focusTeams.gold.ascensionOverrides.b.hunter,trial);
  await app.change('ascension-scope',null,'account');
  await app.change('ascension-global-damage',null,2);
  assert.deepEqual(grades(),[{...current.hunter,globalDamageLevel:2},{...trial,globalDamageLevel:2}]);
  await app.click('optimize'); await app.flush();
  assert.deepEqual(app.optimizationCalls.at(-1).settings.heroAscensions.hunter,{...trial,globalDamageLevel:2});
  await app.focus('energy');
  assert.deepEqual(grades(),[{...current.hunter,globalDamageLevel:2},{...current.hunter,globalDamageLevel:2}]);
  const exported = await app.export();
  const imported = load();
  await imported.import(exported);
  await imported.focus('gold');
  assert.deepEqual(imported.evaluationCalls.slice(-2).map(call=>call.settings.heroAscensions.hunter),
    [{...current.hunter,globalDamageLevel:2},{...trial,globalDamageLevel:2}]);
  await imported.change('ascension-scope',null,'b');
  await imported.change('ascension-global-kill-gold',null,'');
  assert.equal(imported.evaluationCalls.at(-1).settings.heroAscensions.hunter.globalKillGoldLevel,1);
  await imported.click('ascension-inherit');
  assert.deepEqual(imported.evaluationCalls.at(-1).settings.heroAscensions,exported.settings.heroAscensions);
});

test('copy and swap move independent ascension trials without changing the account profile', async () => {
  const app = load(goldFixture());
  await app.change('ascension-global-rank-exp',null,8);
  await app.change('ascension-scope',null,'b');
  await app.change('ascension-damage',null,3);
  await app.click('swap-teams');
  assert.deepEqual(app.state().focusTeams.gold.ascensionOverrides,{a:{hunter:{damageLevel:3}}});
  await app.click('copy-team');
  assert.deepEqual(app.state().focusTeams.gold.ascensionOverrides,{a:{hunter:{damageLevel:3}},b:{hunter:{damageLevel:3}}});
  await app.change('ascension-scope',null,'b');
  await app.change('ascension-damage',null,1);
  assert.deepEqual(app.state().focusTeams.gold.ascensionOverrides.a,{hunter:{damageLevel:3}});
  await app.click('ascension-reset-team');
  assert.deepEqual(app.state().focusTeams.gold.ascensionOverrides,{a:{hunter:{damageLevel:3}}});
  assert.deepEqual(app.state().settings.heroAscensions,{hunter:{globalRankExpLevel:8}});
  const reloaded = load(await app.export());
  assert.deepEqual(reloaded.evaluationCalls.slice(-2).map(call=>call.settings.heroAscensions.hunter),
    [{globalRankExpLevel:8, damageLevel:3},{globalRankExpLevel:8}]);
});

(async () => {
  let failures = 0;
  for (const {name, run} of tests) {
    try { await run(); console.log(`PASS ${name}`); }
    catch (error) { failures++; console.error(`FAIL ${name}\n${error.stack}`); }
  }
  console.log(`\n${tests.length - failures}/${tests.length} app tests passed.`);
  process.exitCode = failures ? 1 : 0;
})();
