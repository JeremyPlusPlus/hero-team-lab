(() => {
  'use strict';

  // HeroId in the Windows game. The workbook lists heroes in a different order.
  const heroes = [
    'militia', 'viking', 'ninja', 'assassin', 'peacekeeper', 'samurai', 'paladin',
    'gladiator', 'berserker', 'chieftain', 'champion', 'warlord', 'apprentice', 'druid',
    'sorcerer', 'witch', 'wizard', 'elementalist', 'battlemage', 'spelldancer', 'skymage',
    'warlock', 'templar', 'necromancer', 'scout', 'hunter', 'forester', 'archer',
    'ranger', 'arbalest', 'sniper', 'rogue', 'ballista', 'crusader', 'captain', 'warden',
    'praetorian', 'titan', 'sovereign', 'dicemaster', 'deadeye', 'veteran'
  ];
  const ascensionFields = {
    ascDamageMult: 'damageLevel', ascGoldMult: 'killGoldLevel',
    ascFreeHeroLevelChance: 'freeHeroLevelChanceLevel', ascAttSpeedMax: 'maxAttackSpeedLevel',
    ascSkillCdMax: 'minSkillCooldownLevel', ascSynergyHeroReduction: 'synergyReductionLevel',
    ascSynergyBonus: 'synergyLevel', ascMilestoneBonus: 'milestoneLevel',
    ascDamageProg: 'globalDamageLevel', ascGoldProg: 'globalKillGoldLevel',
    ascRankExpPct: 'globalRankExpLevel', ascEnergyIncome: 'globalEnergyIncomeLevel'
  };
  const tiles = ['normal', 'damage', 'normal', 'normal', 'killGold', 'experience',
    'skill', 'normal', 'synergy', 'milestone', 'normal'];
  const experienceStyles = new Map([[0,'none'], [19,'commander'], [21,'tycoon'], [22,'expFactory'],
    [24,'industrialist'], [27,'magnate'], [28,'grandMaster']]);
  const experienceSkillHeroes = new Set(['archer','ballista','veteran']);
  const maxBytes = 16 * 1024 * 1024;

  function decodeText(bytes) {
    const encoding = bytes[0] === 0xff && bytes[1] === 0xfe || bytes[1] === 0 ? 'utf-16le'
      : bytes[0] === 0xfe && bytes[1] === 0xff || bytes[0] === 0 ? 'utf-16be' : 'utf-8';
    return new TextDecoder(encoding).decode(bytes);
  }

  function base64Bytes(text) {
    try {
      const packed = atob(text.trimEnd().replace(/\0+$/, ''));
      const bytes = new Uint8Array(packed.length);
      for (let i = 0; i < bytes.length; i++) bytes[i] = packed.charCodeAt(i);
      return bytes;
    } catch {
      throw new Error('The game save value has an unrecognized encoding.');
    }
  }

  function registrySaveValue(bytes) {
    const lines = decodeText(bytes).split(/\r?\n/);
    let inGameKey = false;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (line.startsWith('[')) {
        inGameKey = /^\[HKEY_CURRENT_USER\\Software\\Swell Games LLC\\IdleHeroTD\]$/i.test(line);
        continue;
      }
      if (!inGameKey) continue;
      const match = /^"NewUserData(?:_h\d+)?"=hex:(.*)$/i.exec(line);
      if (!match) continue;
      const parts = [];
      let part = match[1];
      while (part.endsWith('\\') && i + 1 < lines.length) {
        parts.push(part.slice(0, -1));
        part = lines[++i].trim();
      }
      parts.push(part);
      const hex = parts.join('').split(',');
      const ascii = new Uint8Array(hex.length);
      for (let j = 0; j < hex.length; j++) {
        if (!/^[\da-f]{2}$/i.test(hex[j])) throw new Error('The game save value is incomplete.');
        ascii[j] = parseInt(hex[j], 16);
      }
      return new TextDecoder().decode(ascii);
    }
    throw new Error('This export does not contain the Idle Hero TD game save.');
  }

  function xmlSaveValue(bytes) {
    // Apple's external plist DTD is unnecessary for reading a local preference.
    const xml = decodeText(bytes).replace(/<!DOCTYPE\s+plist\b[^<>\[\]]*>/, '');
    if (/<!DOCTYPE\b|<!ENTITY\b/i.test(xml)) throw new Error('This plist contains unsupported XML declarations.');
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    const root = doc.documentElement, dict = root?.firstElementChild;
    if (root?.tagName !== 'plist' || root.childElementCount !== 1 || dict?.tagName !== 'dict' || doc.getElementsByTagName('parsererror').length) {
      throw new Error('Choose a valid Idle Hero TD XML or binary plist file.');
    }
    let result;
    for (let key = dict.firstElementChild; key; ) {
      const value = key.nextElementSibling;
      if (key.tagName !== 'key' || key.childElementCount || !value) throw new Error('This plist has an invalid preference dictionary.');
      if (/^NewUserData(?:_h\d+)?$/i.test(key.textContent)) {
        if (result !== undefined) throw new Error('This plist contains multiple game save entries.');
        if (value.childElementCount || !['string','data'].includes(value.tagName)) throw new Error('The plist game save must be a string or data value.');
        result = value.tagName === 'data' ? base64Bytes(value.textContent) : value.textContent;
      }
      key = value.nextElementSibling;
    }
    if (result === undefined) throw new Error('This plist does not contain the Idle Hero TD game save. Choose the game’s preferences file.');
    return result;
  }

  async function unpack(compressed) {
    if (typeof DecompressionStream !== 'function') throw new Error('Open the calculator in a current browser with gzip support, such as Safari, Edge or Chrome.');
    const reader = new Blob([compressed]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
    const decoder = new TextDecoder();
    let length = 0;
    const chunks = [];
    try {
      for (;;) {
        const {done, value} = await reader.read();
        if (done) break;
        length += value.length;
        if (length > maxBytes) {
          await reader.cancel();
          throw new Error();
        }
        chunks.push(decoder.decode(value, {stream:true}));
      }
      chunks.push(decoder.decode());
      return JSON.parse(chunks.join(''));
    } catch {
      throw new Error('The compressed game save is incomplete, invalid, or too large.');
    }
  }

  function record(value) {
    try {
      const result = typeof value === 'string' ? JSON.parse(value) : value;
      return result && typeof result === 'object' && !Array.isArray(result) ? result : null;
    } catch {
      return null;
    }
  }

  function integer(value) {
    if (value && typeof value === 'object') {
      if (value.fakeValueActive === true) value = value.fakeValue;
      else if (value.inited === true && Number.isInteger(value.currentCryptoKey) && Number.isInteger(value.hiddenValue)) {
        value = value.currentCryptoKey ^ value.hiddenValue;
      }
    }
    return Number.isSafeInteger(value) && value >= 0 ? value : null;
  }

  function automationEnabled(save, functionId) {
    return save.isAutomationActive === true && [1,2,3,4,5,6,7,8]
      .some(i => integer(save['functionActive' + i]) === functionId);
  }

  // Permanent rolls before map perks, including equipped automation. Amounts exclude
  // the base ×2/×3, excess chance, heroes, ads and active spells.
  function accountGold(save) {
    const n = key => integer(save[key]) ?? 0;
    const spell = n('spellKillGold');
    const goldAutomation = automationEnabled(save, 2);
    const automationChance = goldAutomation ? Math.floor(n('functionEffectGoldLevel') / 3) * n('workshopLevelIdleGoldSuper') : 0;
    return {
      superChance: n('prestigeBonusGoldChance') + n('tournBonusGoldChance') + n('ticketSuperGoldChance') + (save.chalGoldSkillKills === true ? 5 : 0) + automationChance,
      ultraChance: n('prestigeUltraGoldChance') + n('ultimusUltraGoldChance') + n('ticketUltraGoldChance') + Math.round(n('runeUltraGoldChance') / 2) + (save.lbIconMastery4 === true ? 5 : 0),
      divineChance:n('techDivineGoldChance'),
      superAmount:(1 + 0.05*n('researchBonusGoldAmt')) * (1 + 0.05*n('tournBonusGoldAmt'))
        * (1 + 0.05*n('ticketSuperGoldAmount')) * (1 + 0.05*n('runeBonusGoldAmt'))
        * (save.chalDebuffedKills === true ? 1.5 : 1) * (save.chalBattlepassLevel3 === true ? 2 : 1)
        * (save.bgChalSuperGoldProcs === true ? 1.25 : 1) * (1 + 0.1*automationChance),
      ultraAmount:(1 + 0.1*n('ultimusUltraGoldAmount')) * (1 + n('runeUltraGoldAmt')) * (1 + 0.5*n('masteryUltraGoldAmount'))
        * (save.chalUltraGoldHoarders === true ? 2 : 1) * (save.bgChalUltraGoldProcs === true ? 1.5 : 1)
        * (save.fontColorChallengeCompleted?.[12] === true ? 3.5 : 1),
      divineAmount:(1 + 0.1*n('ticketDivineGoldAmount')) * (1 + 0.1*n('ultimusDivineGoldAmt')),
      adUltraChance: n('prestigeVideoAdUltraGoldChance'),
      spellSuperChance: 5 * Math.min(5, Math.max(0, spell - 15)),
      spellUltraChance: 2 * Math.min(5, Math.max(0, spell - 20))
    };
  }

  // Ordinary and Immortal hits share these permanent crit inputs. A live wave
  // perk also scales with the deployed lineup and is excluded here.
  function accountDamage(save) {
    const n = key => integer(save[key]) ?? 0;
    const automation = automationEnabled(save,1) ? Math.floor(n('functionEffectDamageLevel')/3)*n('workshopLevelIdleDamageSuper') : 0;
    return {
      normalChance:n('researchCritChance') + n('techCritChance') + n('runeCritChance') + n('ticketCritChance'),
      superChance:n('prestigeSuperCritChance') + n('tournSuperCritChance') + n('ticketSuperCritChance')
        + n('gemsSuperCritChance') + n('runeSuperCritChance') + automation,
      ultraChance:n('ultimusUltraCritChance') + Math.round(n('runeUltraCritChance')/2)
        + (save.lbIconMastery2 === true ? 5 : 0) + (save.chalKills25mSingleHero === true ? 10 : 0),
      divineChance:n('researchDivineCritChance'),
      normalAmount:(1 + 0.05*n('prestigeCritDmg')) * (1 + 0.05*n('techCritDmg'))
        * (1 + 0.05*n('runeCritDmg')) * (1 + 0.05*n('ticketCritDamage')),
      superAmount:(1 + 0.05*n('researchSuperCritDmg')) * (1 + 0.05*n('tournSuperCritDmg'))
        * (1 + 0.05*n('ticketSuperCritDamage')) * (1 + 0.05*n('gemsSuperCritDmg'))
        * (1 + 0.05*n('runeSuperCritDmg')) * (1 + 0.15*automation),
      ultraAmount:(1 + 0.1*n('ultimusUltraCritDamage')) * (1 + n('runeUltraCritDmg'))
        * (1 + 0.5*n('masteryUltraCritDmg')) * (save.fontColorChallengeCompleted?.[17] === true ? 3.5 : 1),
      divineAmount:(1 + 0.1*n('prestigeDivineCritDmg')) * (1 + 0.1*n('ultimusDivineCritDmg'))
    };
  }

  function accountEnergy(save, heroAttributes) {
    const n = key => integer(save[key]) ?? 0;
    const automation = automationEnabled(save,3) ? Math.floor(n('functionEffectEnergyLevel')/3)*n('workshopLevelIdleEnergySuper') : 0;
    return {
      superChance:n('prestigeBonusEnergyChance') + n('tournBonusEnergyChance') + automation,
      ultraChance:n('prestigeUltraEnergyChance') + n('ultimusUltraEnergyChance') + n('tournUltraEnergyChance')
        + Math.round(n('runeUltraEnergyChance')/2) + (save.lbIconMastery8 === true ? 5 : 0),
      divineChance:n('ultimusDivineEnergyChance') + n('masteryDivineEnergyChance'),
      superAmount:(1 + 0.05*n('tournBonusEnergyAmt')) * (1 + 0.05*n('runeBonusEnergyAmt'))
        * (save.chalEnergyFromSkills === true ? 1.5 : 1) * (save.bgChalSuperEnergyProcs === true ? 1.25 : 1)
        * (1 + 0.05*automation),
      ultraAmount:(1 + 0.1*n('ultimusUltraEnergyAmount')) * (1 + 0.5*n('masteryUltraEnergyAmount'))
        * (save.bgChalUltraEnergyProcs === true ? 1.5 : 1) * (save.fontColorChallengeCompleted?.[13] === true ? 3.5 : 1),
      divineAmount:1 + 0.1*n('ultimusDivineEnergyAmt'),
      heroAttributes
    };
  }

  // The index starts from the flat account income before deployed heroes,
  // live wave perks, style, ascension and account-wide percentage multipliers.
  function baseEnergyIncome(save) {
    const n = key => integer(save[key]) ?? 0;
    const challenges = {
      chalProducerKills:3, chalHoldEnergy1:2, chalHoldEnergy2:5, chalHoldEnergy3:8,
      chalWaveIn20Min:8, chalEnergySingleRun:10, chal_highestWave_allMaps_50k:10,
      lbIconGems2:1, lbIconGems4:1, lbIconGems6:2, lbIconGems8:3, lbIconGems10:5, lbIconGems12:10,
      lbIconTokensSupreme3:5, lbIconTokensSupreme7:10, bgChalHighestWaveMap6a:3, bgChalHighestWaveMap6b:10,
      bgChalPrestige4:5, bgChalAchievementStars2:2
    };
    const challengeBonus = Object.entries(challenges).reduce((sum,[key,value]) => sum + (save[key] === true ? value : 0), 0);
    return 1 + n('prestigeEnergyIncome') + n('prestigeEnergyIncome2') + n('techEnergyIncome')
      + 2*n('supTechEnergyIncome2') + n('tournEnergyIncome') + n('ticketEnergyIncome')
      + n('ultimusEnergyIncome') + 3*n('ultimusEnergyIncome2') + 2*n('gemsEnergyIncome')
      + n('runeEnergyIncome') + 2*n('runeEnergyIncome2') + 3*n('runeEnergyIncome3')
      + 4*n('runeMasterEnergyIncome4') + 5*n('runeMasterEnergyIncome5') + 10*n('masteryEnergyIncome')
      + n('bpEnergyIncome') + n('communityEventEnergyBonus') + n('taskMasterPermEnergy') + n('giftcodeEnergy')
      + challengeBonus + (save.fontColorChallengeCompleted?.[5] === true ? 10 : 0)
      + (save.fontStyleChallengeCompleted?.[6] === true ? 10 : 0);
  }

  // Add these Snow Fort account sources before multiplying Rank EXP.
  // The team optimizer normalizes its own flat Rank EXP gains by this base.
  function baseRankExperience(save) {
    const n = key => integer(save[key]) ?? 0;
    const progressive = key => n(key) * (n(key) + 1) / 2;
    const challenges = {chalTrainerKills:50, chalHighestRank:5, chalTotalRanks:25, chalRank20Plus:50,
      chalAllHeroRank250:250, chalRank500Hero:500, lbIconPrestige2:2, lbIconPrestige4:5,
      lbIconPrestige6:10, lbIconPrestige8:25, lbIconPrestige10:100, bgChalHighestWaveMap3a:5,
      bgChalAchievementStars1:5};
    const challengeBonus = Object.entries(challenges).reduce((sum,[key,value]) => sum + (save[key] === true ? value : 0), 0);
    const blueprints = Number.isFinite(save.bpKillExp_double) ? Math.max(0,save.bpKillExp_double) : 0;
    return 100 + blueprints + n('bpKillExp') + n('researchKillExp') + n('prestigeKillExp')
      + n('techKillExp') * (2 + 3*n('supTechExp1Bonus')) + 100*progressive('supTechProgressiveExp')
      + 2*n('tournKillExp') + 5*progressive('tournKillExpProgressive') + 2*progressive('ticketRankExp1')
      + 3*n('ultimusRankExp') + 5*progressive('gemsKillExp') + n('runeKillExp1') + 2*n('runeKillExp2')
      + 5000*n('runeMasterProgExp3') + 2*progressive('runeKillExp3') + 4*progressive('runeKillExp4') + challengeBonus;
  }

  function accountExperience(save, heroAttributes) {
    const n = key => integer(save[key]) ?? 0;
    const automation = automationEnabled(save,4) ? Math.floor(n('functionEffectExpLevel')/3)*n('workshopLevelIdleExpSuper') : 0;
    return {
      superChance:n('prestigeBonusExpChance') + n('tournBonusExpChance') + automation,
      ultraChance:n('ultimusUltraExpChance') + n('ticketUltraExpChance') + Math.round(n('runeUltraExpChance')/2)
        + (save.lbIconMastery6 === true ? 5 : 0),
      divineChance:n('gemsDivineExpChance') + n('tournDivineExpChance'),
      superAmount:(1 + 0.05*n('researchBonusExpAmt')) * (1 + 0.05*n('tournBonusExpAmt'))
        * (1 + 0.05*n('runeBonusExpAmt')) * (save.bgChalSuperExpProcs === true ? 1.25 : 1) * (1 + 0.05*automation),
      ultraAmount:(1 + 0.1*n('ultimusUltraExpAmount')) * (save.chalUltraExpTrainers === true ? 2 : 1)
        * (save.bgChalUltraExpProcs === true ? 1.5 : 1) * (save.fontColorChallengeCompleted?.[14] === true ? 3.5 : 1),
      divineAmount:1 + 0.1*n('supTechDivineExpAmount'),
      heroAttributes
    };
  }

  function attributePreset(prefab) {
    return integer(prefab.activeAttributePreset) || 1;
  }

  function attribute(prefab, key, preset) {
    // The unsuffixed fields belong to the currently selected loadout. Older
    // saves can have only that loadout. Other loadouts use their named fields.
    if (preset === attributePreset(prefab) && integer(prefab[key]) !== null) return integer(prefab[key]);
    return integer(prefab[key + '_p' + preset]) ?? 0;
  }

  function experienceAttributes(prefab, number) {
    return {superChance:attribute(prefab,'rankSuperExpChance',number), superAmount:attribute(prefab,'rankSuperExpAmount',number),
      rankFlat:attribute(prefab,'rankKillExp',number), rankProgressive:attribute(prefab,'rankKillExp2',number),
      bossExp:attribute(prefab,'rankBossExp',number)};
  }

  // Super and Ultra have the same rank requirements for chances and amounts.
  // Ascending temporarily relocks purchased ranks. Divine has no rank bonuses.
  function personalRolls(prefab, preset, gold) {
    const rank = integer(prefab.ascensionLevel) ? integer(prefab.rank) ?? 0 : Infinity;
    const get = (key, required) => rank >= required ? attribute(prefab,key,preset) : 0;
    if (gold) return {
      chances:[get('rankSuperGoldChance',100),get('rankUltraGoldChance',250)],
      amounts:{super:1+get('rankSuperGoldAmount',100)/10, ultra:1+get('rankUltraGoldAmount',250)/10}
    };
    return {
      chances:{normal:attribute(prefab,'rankCritChance',preset), super:get('rankSuperCritChance',100), ultra:get('rankUltraCritChance',250)},
      amounts:{normal:1+attribute(prefab,'rankCritDmg',preset)/20, super:1+get('rankSuperCritDmg',100)/10, ultra:1+get('rankUltraCritDmg',250)/10}
    };
  }

  function experienceSkillPowerProfile(save, prefabs, slots) {
    const n = key => integer(save[key]) ?? 0;
    // cl.bld sums permanent account upgrades before applying the owner's
    // placement, attribute loadout and style. The active spell is not saved.
    const accountFlat = n('prestigeSkillPower') + 2 * n('prestigeSkillPower2') + n('tournSkillPower')
      + 3 * n('ticketSkillPower') + n('gemsSkillPower') + 5 * n('masterySkillPower')
      + (save.chalMageKills === true ? 3 : 0) + (save.chalSkillKills === true ? 1 : 0)
      + (save.lbIconGems5 === true ? 3 : 0) + (save.bgChal_totalRanks_100k === true ? 8 : 0)
      + (save.fontColorChallengeCompleted?.[9] === true ? 10 : 0);
    const heroAttributes = {};
    for (const id of experienceSkillHeroes) {
      const index = heroes.indexOf(id), prefab = prefabs[index];
      if (!prefab) continue;
      const loadouts = slots.filter(slot => slot.heroId === index)
        .map(slot => integer(slot.activeAttributePreset) || attributePreset(prefab));
      if (!loadouts.length) loadouts.push(attributePreset(prefab));
      for (const loadout of new Set(loadouts)) {
        const primary = attribute(prefab, 'rankSkillPower', loadout);
        const secondary = attribute(prefab, 'rankSkillPower2', loadout);
        const previous = heroAttributes[id];
        if (previous && (previous.primary !== primary || previous.secondary !== secondary)) return null;
        heroAttributes[id] = {primary,secondary};
      }
    }
    return {accountFlat, runePercent:n('runeMasterSkillPowerPct'), spellLevel:n('spellHeroSkillPower'), heroAttributes};
  }

  function mapTileStrengths(save, mapNumber) {
    // ci.bje ignores the map's equipment before the wave-25,000 unlock.
    const unlocked = (integer(save.statHighestWave) ?? 0) >= 25000;
    const upgrades = {
      milestoneTilePercent:['milestoneBonus', 2], synergyTilePercent:['synergyBonus', 1],
      skillTilePercent:['skillPowerPct', 2], goldKillGoldTile:['gold', 25],
      damageTile:['damage', 25], experienceTile:['rankExpPct', 2]
    };
    const strengths = {};
    let recorded = false;
    for (const [key, [field, percent]] of Object.entries(upgrades)) {
      const rank = integer(save[`map${mapNumber}Slots_${field}`]);
      if (rank !== null) recorded = true;
      strengths[key] = unlocked ? percent * (rank ?? 0) : 0;
    }
    // Older exports can lack Astral upgrades entirely. Preserve the distinction
    // between missing data and an account with all six upgrades at rank zero.
    return recorded || mapNumber === 2 ? strengths : null;
  }

  function snowFortSettings(save) {
    const n = key => integer(save[key]) ?? 0;
    const perkScale = (1 + 0.02 * n('ultimusMapPerks')) * (1 + 0.02 * n('runeMapPerks'))
      * (1 + 0.05 * n('masteryMapPerks')) * (save.chalWave35kAllMaps === true ? 1.1 : 1)
      * (save.chal_lbIcons_unlockAll === true ? 1.1 : 1);
    const equipped = Array.isArray(save.map2Perks_equipped) ? save.map2Perks_equipped : [];
    const perk = (id, base, increment, key) => equipped.includes(id)
      ? Math.round((base + increment * n(key)) * perkScale) : 0;
    const {milestoneTilePercent, synergyTilePercent, skillTilePercent, goldKillGoldTile,
      damageTile, experienceTile} = mapTileStrengths(save, 2);
    return {
      settings:{
        baseEnergy:baseEnergyIncome(save),
        milestoneScale:(1 + n('supTechLevelMilestones') * 0.05) * (1 + n('masteryMilestoneBonus') * 0.05),
        tournamentMilestoneBonus:3*n('tournMilestoneBonus'), prestigeSynergyBonus:2*n('prestigeSynergyBonus'),
        synergyGlobalBonus1:n('researchSynergyBonus'), synergyGlobalBonus2:n('techSynergyBonus'),
        synergyGlobalBonus3:save.fontColorChallengeCompleted?.[19] === true ? 5 : 0,
        tier12Scale:(1 + 0.4 * n('masterySynergy12Bonus')) * (save.fontStyleChallengeCompleted?.[2] === true ? 1.25 : 1),
        tier34Scale:1 + 0.15 * n('masterySynergy34Bonus'),
        mapT56:perk(9, 15, 3, 'map2Perks_synergy56'), mapT7:perk(10, 10, 2, 'map2Perks_synergy78'),
        mapMastery:perk(15, 3, 1, 'map2Perks_masterySkillPower'),
        goldKillGoldTile, damageTile, damageMasteryTileBoost:skillTilePercent
      },
      experienceSettings:{
        experienceMilestoneTilePercent:milestoneTilePercent,
        experienceSynergyTilePercent:synergyTilePercent,
        experienceTile, damageSkillTileBoost:skillTilePercent
      },
      milestoneTilePercent,
      synergyTilePercent,
      skillTilePercent
    };
  }

  function readPreset(save, prefabs, name, presetNumber, slots, focus) {
    const gold = focus === 'gold';
    const preset = {name, mapIndex:1, presetNumber, team:[], attackerIndex:null, unsupportedReason:null};
    if (gold) Object.assign(preset, {personalGold:[], heroChances:{}, heroAmounts:{}});
    const fail = reason => ({...preset, unsupportedReason:reason});
    if (slots.length > 10 || slots.some(slot => !slot || !Number.isInteger(slot.heroId) || !prefabs[slot.heroId]
        || !heroes[slot.heroId] || integer(slot.placementNum) === null || slot.placementNum > 9 || integer(slot.level) === null)) {
      return fail('This preset contains a hero or placement the calculator cannot read.');
    }
    if (gold && slots.some(slot => slot.combatStyle !== 28)) return fail('Select a preset where every hero uses Grand Master.');
    if (!gold && slots.some(slot => !experienceStyles.has(slot.combatStyle))) {
      return fail('This preset uses a combat style outside the Experience calculator.');
    }
    slots.sort((a, b) => a.placementNum - b.placementNum);
    if (new Set(slots.map(slot => slot.placementNum)).size !== slots.length) return fail('This preset contains duplicate map placements.');
    const attackers = [];
    const selected = new Map();
    if (!gold) preset.experienceHeroAttributes = {};
    const tilesUnlocked = (integer(save.statHighestWave) ?? 0) >= 25000;
    const equipped = save.map2Slots_equipped;
    for (const [index, slot] of slots.entries()) {
      const tileCode = tilesUnlocked ? equipped?.[slot.placementNum] : 0;
      if (integer(tileCode) === null || !tiles[tileCode]) return fail('This preset uses an unknown map tile.');
      const id = heroes[slot.heroId], prefab = prefabs[slot.heroId];
      const entry = {id, level:integer(slot.level), tile:tiles[tileCode], locked:false, combatStyle:experienceStyles.get(slot.combatStyle)};
      const number = integer(slot.activeAttributePreset) || attributePreset(prefab);
      if (gold) {
        if (selected.has(id) && selected.get(id) !== number) return fail('Duplicate copies use different attribute loadouts for the same hero.');
        selected.set(id, number);
        const [superChance, ultraChance] = personalRolls(prefab, number, true).chances;
        preset.personalGold.push({id, attributePreset:number, combatStyle:'grandMaster', superChance, ultraChance});
      } else {
        const values = experienceAttributes(prefab,number), previous = preset.experienceHeroAttributes[id];
        if (previous && Object.keys(values).some(key => previous[key] !== values[key])) {
          return fail('Copies of the same hero have different XP payout attributes. Use account stats or select a preset with matching attributes.');
        }
        preset.experienceHeroAttributes[id] = values;
        // Run level unlocks milestones. The hero's permanent account rank unlocks synergies and styles.
        entry.rank = integer(prefab.rank);
        if (!entry.rank) return fail('This preset contains a hero without a readable permanent rank.');
      }
      preset.team.push(entry);
      if (slot.targetSkillSupport === false) attackers.push(index);
    }
    if (attackers.length === 1 && slots.every(slot => typeof slot.targetSkillSupport === 'boolean')) preset.attackerIndex = attackers[0];
    if (gold) prefabs.forEach((prefab, i) => {
      if (!prefab || !heroes[i]) return;
      const number = selected.get(heroes[i]) ?? attributePreset(prefab);
      const rolls = personalRolls(prefab, number, true);
      preset.heroChances[heroes[i]] = rolls.chances;
      preset.heroAmounts[heroes[i]] = rolls.amounts;
    });
    if (!gold) {
      prefabs.forEach((prefab,i) => {
        if (prefab && !preset.experienceHeroAttributes[heroes[i]]) {
          preset.experienceHeroAttributes[heroes[i]] = experienceAttributes(prefab,attributePreset(prefab));
        }
      });
      preset.experienceSkillPowerProfile = experienceSkillPowerProfile(save, prefabs, slots);
      if (!preset.experienceSkillPowerProfile) {
        preset.experienceSkillPowerIssue = 'Copies of an XP skill provider use different Skill Power attributes. This preset uses captured skill values.';
      }
    }
    return preset;
  }

  async function readExport(buffer, format = 'reg') {
    if (buffer.byteLength > maxBytes) throw new Error('Choose an Idle Hero TD save file under 16 MB.');
    const bytes = new Uint8Array(buffer);
    let value;
    if (format === 'plist') {
      const binary = new TextDecoder().decode(bytes.subarray(0, 6)) === 'bplist';
      value = binary ? window.IdleHeroPlist.binarySaveValue(bytes) : xmlSaveValue(bytes);
    } else {
      value = registrySaveValue(bytes);
    }
    // NSData can contain gzip directly or the same base64 text stored in PlayerPrefs strings.
    const compressed = typeof value === 'string' ? base64Bytes(value)
      : value[0] === 0x1f && value[1] === 0x8b ? value : base64Bytes(new TextDecoder().decode(value));
    const save = await unpack(compressed);
    if (!save || !Array.isArray(save.listHeroDataPrefabs)) {
      throw new Error('This game save does not contain readable hero data.');
    }
    // Prefabs are stored in HeroId order. Their serialized heroId can be zero
    // on every record. Do not read the historical preAscensionData snapshots.
    const prefabs = save.listHeroDataPrefabs.slice(0, heroes.length).map(record);
    if (!prefabs.some(prefab => prefab && [prefab.rank, prefab.numCards, prefab.ascensionLevel].some(value => integer(value) !== null))) {
      throw new Error('This game save does not contain readable hero data.');
    }
    const heroAscensions = {}, heroAscensionCounts = {}, heroRanks = {}, experienceMasteryCompletions = {};
    const heroChances = {}, heroAmounts = {}, damageCritAmounts = {}, heroCopies = {}, heroAttributes = {}, energyAttributes = {};
    const damage = accountDamage(save);
    const immortalAttributes = {baseCritChance:damage.normalChance, baseSuperChance:damage.superChance,
      baseUltraChance:damage.ultraChance, baseDivineChance:damage.divineChance,
      baseCritAmount:damage.normalAmount, baseSuperAmount:damage.superAmount,
      baseUltraAmount:damage.ultraAmount, baseDivineAmount:damage.divineAmount, heroSpeedRanks:{},heroCritRanks:{}};
    prefabs.forEach((prefab, i) => {
      if (!prefab) return;
      const copies = integer(prefab.numCards), number = attributePreset(prefab);
      if (copies !== null) heroCopies[heroes[i]] = copies;
      const gold = personalRolls(prefab,number,true), crit = personalRolls(prefab,number,false);
      heroChances[heroes[i]] = gold.chances;
      heroAmounts[heroes[i]] = gold.amounts;
      damageCritAmounts[heroes[i]] = crit.amounts;
      heroAttributes[heroes[i]] = experienceAttributes(prefab,number);
      const count = integer(prefab.ascensionLevel), rank = integer(prefab.rank);
      // Every deployed copy supplies its active Energy attributes globally.
      // After ascending, the rank requirement temporarily relocks each one.
      energyAttributes[heroes[i]] = {
        income:!count || rank>=150 ? attribute(prefab,'rankEnergyIncome',number) : 0,
        superChance:!count || rank>=1000 ? attribute(prefab,'rankSuperEnergyChance',number) : 0,
        superAmount:!count || rank>=1000 ? attribute(prefab,'rankSuperEnergyAmount',number) : 0
      };
      // These controls take effective purchased attributes at the saved rank.
      immortalAttributes.heroSpeedRanks[heroes[i]] = attribute(prefab,'rankAttSpeed',number);
      immortalAttributes.heroCritRanks[heroes[i]] = crit.chances;
      if (count !== null) heroAscensionCounts[heroes[i]] = count;
      if (rank > 0) heroRanks[heroes[i]] = rank;
      if (experienceSkillHeroes.has(heroes[i])) {
        const completions = integer(prefab.skillMasteryTotalCompletions);
        if (completions !== null) experienceMasteryCompletions[heroes[i]] = Math.min(10, completions);
      }
      const ranks = {};
      for (const [key, field] of Object.entries(ascensionFields)) {
        const value = integer(prefab[key]);
        if (value !== null) ranks[field] = value;
      }
      if (Object.keys(ranks).length) heroAscensions[heroes[i]] = ranks;
    });
    const presets = [], experiencePresets = [];
    const names = Array.isArray(save.map1PresetNames) ? save.map1PresetNames : [];
    names.forEach((value, i) => {
      const slots = save['map1Preset' + (i+1) + 'HeroData'];
      if (!Array.isArray(slots) || !slots.length) return;
      const name = typeof value === 'string' && value.trim() ? value.trim().slice(0,80) : 'Preset ' + (i+1);
      const records = slots.map(record);
      presets.push(readPreset(save, prefabs, name, i+1, records, 'gold'));
      experiencePresets.push(readPreset(save, prefabs, name, i+1, records, 'experience'));
    });
    const map = snowFortSettings(save);
    map.settings.damageCritAmounts = damageCritAmounts;
    map.experienceSettings.experienceMasteryCompletions = experienceMasteryCompletions;
    map.experienceSettings.experienceBaseRankXp = baseRankExperience(save);
    return {presets, experiencePresets, heroAscensions, heroAscensionCounts, heroRanks, heroCopies, heroChances, heroAmounts, immortalAttributes,
      accountGold:accountGold(save), accountDamage:damage, accountExperience:accountExperience(save,heroAttributes),
      accountEnergy:accountEnergy(save,energyAttributes),
      experienceSkillPowerProfile:experienceSkillPowerProfile(save,prefabs,[]), ...map,
      astralTiles:mapTileStrengths(save, 7)};
  }
  window.IdleHeroSave = Object.freeze({readExport, readGoldExport:readExport});
})();
