# Hero Team Lab

Hero Team Lab is a browser-based team calculator for **Idle Hero TD**. Use it to ask questions like “Would a different Hunter ascension earn more gold from Mimics?” or “Who should kill bosses while I level Veteran?” It builds a ten-slot lineup using your heroes, tiles and account bonuses. You can add a second lineup to compare.

## Open the calculator

[Launch Hero Team Lab in your browser](https://jeremyplusplus.github.io/hero-team-lab/).

[Browse 48 Snow Fort teams for game version 17.10](docs/teams-17.10.md). Compare heroes and tiles side by side at 10k, 15k, 20k and 25k across all 12 objectives.

If you already use the downloaded calculator, choose **Export setup** in that copy, then **Import** on the website to bring over your teams and ascension ranks.

### Use the offline copy

1. [Download the Hero Team Lab ZIP](outputs/Hero-Team-Lab.zip?raw=true).
2. Extract the ZIP and open `hero-team-lab.html` in a desktop browser. The file includes the calculator and all 42 supported heroes.
3. Open `START HERE.txt` in the same folder for the sample account settings and level-by-level examples.

### Import your game progress

From any focus, choose **Import**.

- **On Mac**, in the file picker, press **Command–Shift–G**, enter `~/Library/Preferences/`, and choose the Swell Games `.plist` file for IdleHeroTD. Team Lab reads both binary and XML plists directly. [Unity’s Mac preferences location](https://docs.unity3d.com/6000.0/Documentation/ScriptReference/PlayerPrefs.html)
- **On Windows**, double-click `Export-IdleHeroTD.cmd` in the extracted folder to create a `.reg` export.

Choose **Apply account stats** to refresh scores and rankings without changing your lineups. The import reads your Tournament milestone and Prestige synergy upgrades. New setups assume **+15% milestone strength** and **+10% synergy strength**. You can edit both under **Calculation settings**. The old event no longer applies.

### Search at your milestone level

In **Set your progression → Milestones reached**, new setups start at **10k**. Check **15k**, **20k** or **25k** to include every milestone through that level. Click **10k** to reset. The calculator includes all 840 milestones for the 42 heroes in game version 17.10.

- The preset updates unlocked heroes on both teams across all focuses, support rankings and the XP planner. Locked supports keep their levels. The XP target keeps its permanent rank and uses the selected run level for milestones by default. For a mixed team, edit individual levels after choosing a preset.
- Enable **Suggest Team A on change** to search automatically when you pick a preset. This replaces Team A only in the current focus. It starts off so you can review your own lineup first. You can always choose **Suggest team A** or **Suggest team B** directly.
- When you reopen an older setup, it keeps its saved levels. Apply a preset once to switch to one of the new thresholds.

## Build your first team

1. **Choose a focus in the top bar.** Each focus starts with Team A and remembers its own lineups.
2. **Set up your account.** New setups start every hero’s ascension ranks at zero. Enter purchased ranks under **My ascensions → My ascensions · account baseline**. Each hero’s ranks apply to all its copies. Review Calculation settings, Snow Fort and skill values separately. Those start from one recorded account.
3. **Build Team A.** Choose **Suggest team A** in the lineup header to search your enabled roster, or enter your lineup by clicking a hero name and typing part of the name, such as `bal` for Ballista. Use the arrow keys and Enter to select a match. Portraits and class labels identify Ranged heroes in green, Melee in blue and Mages in red. Match the levels, tiles and attacker you use in game. In Experience, choose the **Hero to level** and **Boss attacker** separately.
4. **Refine Team A.** Lock the heroes and levels you want to keep. Use **Suggest tiles** to search placements for that lineup. Gold and Damage keep your chosen attacker unless you enable **Choose the best attacker too**.
5. **Add a comparison when you want one.** Once you’ve edited or suggested Team A, choose **Suggest team B** in Team A’s header. It starts from A’s build and opens a second editor with its own score. Each team then has its own suggestion button in its header.

**Example — Hunter Gold build.** In Gold, select Hunter as Team A’s attacker. Choose **Suggest team B** to open the comparison, then **Copy A → B** to start your trial with identical lineups. Under **My ascensions → Team B build**, select Hunter and choose **Use Gold 14 · zero both bonuses**. Compare Gold per Mimic on the identical lineup first. Then run **Suggest team B** to see if the new build favors different supports. Global ascension ranks and any other fields you left blank still come from your baseline.

On desktop, progression and account settings are on the left, **Global support rankings** are in the middle, and your team is on the right. **Bonus breakdown** spans the first two columns beneath progression and rankings. The rankings start with all candidates for your focus. Select Team A or B and enable the lineup filter to see only heroes deployed on that team. Selecting a ranked hero shows its contribution.

### Compare Snow Fort and Astral for Gold

Choose **Gold** and load or build your team. Under **Set your progression → Map**, choose **Snow Fort**, **Astral Battleground** or **No map or tiles**. Both teams and all focuses use that choice. A game preset starts on Snow Fort. Switching maps keeps your heroes, levels and placements.

Open **Focus explanations → Mimic income** to see both payouts and the Mimic kill rate Astral needs to break even. Enter successful Mimic kills per hour for one map, switch maps in the report and enter the other rate. Team Lab saves the rates separately and clears them when the lineup, attacker or placements change. Without both rates, compare the expected Gold per Mimic.

Use Astral during its **Gold perks** rotation. Check **Map perks & placement tiles** against your map panel. The comparison assumes the same wave and active skills. Live wave perks, pathing and skill uptime can change the results. Run **Suggest tiles** on the selected map to try better placements.

### Compare the same climb for every hero

Import a game save and open **Experience → Who to level next → Climb effort · 1,500–4,500**. The default **Same XP cost** comparison gives every hero the same post-ascension XP requirements. Each candidate starts at permanent rank 1,500 and finishes at 4,500. Supports use rank 4,500, so resetting a hero leaves the comparison stable. The ranking keeps your roster, purchased upgrades, attributes and mastery completions. Refresh your save when those change. An ascension count change alone needs no update.

Choose **10k**, **15k**, **20k** or **25k** under **Milestones reached**. The preset gives the leveling hero and every support the same run level throughout the climb. At 15k, Paladin starts with its +50% base Divine XP Amount. Archer keeps its active mark and recovers wave mastery in stages from permanent rank 2,000 through 3,500. Set **Boss kill wave** under **Archer, Ballista and Veteran XP skills**. The default is 85,000. For a separate experiment, **Follow rank** limits the leveling hero’s milestones to its permanent rank. Selecting a preset restores **Use run level**.

Team Lab searches your roster for a team at each relevant unlock. Both team editors can be empty. It divides the XP needed in each range by the XP per boss, then adds the results. A score of **1.25×** means about 25% more boss kills than the fastest hero at the same kill rate. Select a hero and open **Breakdown by rank range** to inspect the XP cost, mastery, share of effort and recommended lineup.

Choose **Current ascension** to include each hero’s actual XP requirements and saved support ranks. A star in the **Asc.** column marks a missing count, which defaults to zero. You can enter counts and ranks under **My ascensions**. **Ascend rank-5,000+ heroes first** previews one extra ascension for each eligible candidate with the current upgrade allocation.

To bring a lineup into the editor as well, open your game save from **Experience**, select a Snow Fort XP preset and choose **Load XP Team A**. This also brings in the preset’s bought levels, attribute loadouts and tiles.

### Level any hero with fewer swaps

In **Experience → Leveling plan**, choose **Plan levels 1–4,500**. Each change shows the XP gain per boss compared with keeping the previous setup at the new rank. Open **Compare payouts** to see both numbers. Automatic rank bonuses count on both sides.

Set **Minimum XP gain (%)** to choose how often to switch setups. It defaults to **5**. A change must earn **more than** your setting in extra XP per boss at the same rank. Raise it for fewer switches, use a decimal such as **2.5** for smaller improvements, or enter **0** to see any positive gain. The cutoff applies to heroes, styles, attackers and tiles together. After a skipped change the planner checks again at the next unlock.

Check **Minimize lineup changes** to reduce hero swaps further. **Max XP loss (%)** defaults to **7**, keeping at least 93% of the best XP per boss found in each range. **XP loss** measures the difference from that best team. If your limit conflicts with the minimum gain, the planner flags the conflict and shows the smallest achievable peak loss.

Changing either percentage updates the plan without repeating the team search. Your browser and exported setup remember both settings. Clear the minimum gain field to restore 5%.

**XP per boss** averages the payouts for Normal, Super only, Ultra only and Divine. Gold, Energy and XP roll Super first, then Ultra on a Super success, then Divine on an Ultra success. Damage begins with an additional Crit roll. At 50% each for Super, Ultra and Divine, the XP outcomes are 50% Normal, 25% Super only, 12.5% Ultra only and 12.5% Divine. Each chance point above 100% adds 5% to that tier’s amount by default. Later successes carry the earlier amount forward. If you capture your in-game totals with a team deployed, Team Lab uses the change from that team when comparing candidates.

On a phone, use **Choose your focus** at the top, then tap **Teams**, **Rankings**, **Progression**, or **Bonuses**. Teams opens first with Team A. Once you’ve added a challenger, select **Team A** or **Team B** above the lineup to edit it. To try a new Hunter ascension, enter the trial under **Progression → My ascensions → Team B build**, then tap **Teams** to see the comparison.

### When to add another Veteran

1. In **Experience**, choose **Veteran** as the hero to level and enter the **Permanent rank**. Choose the bought level under **Milestones reached**. A rank-1,250 Veteran at run level 15,000 can use Tycoon and the level-7,500 Instant Trainee milestone. The tier IX Ultra EXP Amount synergy still needs rank 1,500 and enough partners.
2. Under **Archer, Ballista and Veteran XP skills**, keep **Recalculate for each lineup** and Exp Share enabled. In **Trainee and XP mastery**, enter your account’s **Instant Spell** chance before any hero bonuses. It starts at **20%**. If you record deployed XP totals, capture them while Trainee is inactive.
3. Run the **Leveling plan**. It compares the legal one-, two- and three-Veteran lineups at each unlock. Leave extra copies unlocked so the planner can remove them. All in-range copies share XP toward the same rank. Only one Exp Share ability applies.
4. Read the copy counts above the plan for the switch ranks. Choose **Compare payouts** on a row to compare Grand Masters, Mastery Power, instant chance, Trainee uptime and XP per boss for each available copy count at that rank.

For example, if each of three Veterans gives 32% Instant Trainee, the account’s 20% brings the reset chance to 116%, capped at 100%. A Milestone tile can then go to another hero without losing uptime. Adding a Veteran can displace a Grand Master, so the calculator also recomputes the strength of milestones, skills and mastery bonuses. The best switch depends on your roster and levels. [Trainee timing and Mastery Power assumptions](docs/calculator-reference.md#trainee-uptime-and-mastery-power)

## Pick a focus and read its score

Choose **Focus explanations** beneath the score to jump to the reports for your current focus. For Damage, use **Attacker skills**, **Support skills**, **Attacker tiles**, or **Chance reference**. Each focus remembers its last tab while the calculator is open.

| Focus | What to compare |
| --- | --- |
| Gold | Expected Gold per Mimic, including Super, Ultra and Divine chances. For an hourly comparison, enter successful Mimic kills per hour for each team, or use the encounter estimate and your enemies cleared per hour. |
| Experience | **Suggest team** compares XP per boss for the hero you are leveling. Each lineup recalculates Skill Power for Archer’s mark, Ballista’s aura and Veteran’s share. Import your XP preset to include account upgrades and hero attributes. **Best on team** compares direct and shared kills. **Plan levels 1–4,500** searches each level range. |
| Archer Experience Tag / Hunter Gold Tag | Compare Skill Power on the Archer casting the XP mark or the Hunter casting Gold Lust. Team suggestions include the named hero and search for supports and tiles that strengthen its tag. |
| Energy / Energy + Power Mages | Use Energy for wave income. Choose Energy + Power Mages to include the extra energy factors that apply to a Power Mage kill. |
| Damage / Damage · Buff swap | Under **Set your progression** in Damage, use **Enemy kill stacks** (0–100, default 1) for Gladiator, Assassin, Battlemage and Spelldancer. **Stat roll %** sets where Necromancer and Dicemaster roll within their stat ranges (default 50%). **Seconds of accumulated mastery** sets how long Apprentice, Druid, Witch and Templar have built up their bonuses (default 20 seconds). Use **Attacker skills → Attackers compared with Deadeye** to compare nine attackers in the same slot. Load the nine-GM profiles for the measured off-map skills, then enable Snow Fort to compare the same team with its mastery perk. Set Warden’s distance for your fight. Buff swap models the lineup that takes the field after a separate team supplies buffs. |
| Immortal Boss Damage | All four bosses prioritize 100% passive Ultra Crit on every attacker whose hits roll crits. If the search falls short, it returns the highest chance it found for the weakest attacker. Ties use the selected boss objective. Compare each hero’s Crit, Super, Ultra and Divine chances with its in-game sheet. |

With Snow Fort active, **the XP tile belongs on the hero making the kill** to earn its +20% bonus. Veteran’s Exp Share passes that boosted kill reward to eligible heroes. A Skill Power tile on Archer, Ballista or Veteran strengthens its active ability. Its mastery uses account Mastery Power. For example, while leveling Ballista, you can compare a Skill Power Ballista receiving Viking’s XP-tile kills against an XP-tile Ballista doing the killing.

For either Tag team, enter the hero’s Skill Power with no team deployed if you know it. The default is zero. Both lineups use that starting value and show the effective Skill Power of their strongest copy of the named hero.

Check the account and skill assumptions beside each result. Gold and XP indexes compare rewards on a common scale. A per-boss advantage can disappear if the team clears fewer bosses per hour. Team suggestions search for a strong legal lineup within your roster, levels and locks. Other lineups may score higher.

## Save or share a setup

### Apply stats from your game save

**Apply account stats** reads the file locally in your browser and works with or without a Snow Fort preset. It updates the account behind every focus and keeps your A/B lineups. Searches respect owned copies when the save records them. A required hero who is still locked is identified when you run the search. Reimporting replaces the previous account’s imported stats. Team-specific ascension trials and the optional suggestion roster remain yours to edit.

XP suggestions and **Who to level next** use the imported base Rank XP, Super, Ultra and Divine XP chances and amounts, per-hero attributes and XP Skill Power. The climb uses purchased synergy reductions. You can re-enable **Assume −1 synergy partner for every hero** for a hypothetical comparison. Under **Leveling plan**, the game-save baseline replaces the sample XP capture. You can still record your own team totals.

The import includes the permanent flat Energy income, reward chances and amounts through Divine, and personal Gold and crit amount upgrades. Energy and Damage scores compare lineups under the selected conditions. Temporary effects and the actual kill rate can change the reward per hour.

Damage, Buff swap and Immortal start from the account’s permanent crit chances and equipped automation. Immortal also reads each hero’s attack speed and crit attribute ranks. Set temporary spells, waves and stacks to match your run. Captured Gold and Damage skill tooltips, Tag base Skill Power and Immortal fight settings have their own controls. A saved Gold lineup can be loaded separately from **Gold → Import → Load Gold Team A**. Gold preset loading supports Grand Master lineups.

In **Gold → Chance reference**, the chance rows show the account contribution, the selected attacker's attributes, milestones and active synergies. Swapping a hero, changing the attacker or moving a tile recalculates those rows. Heroes in the preset use its saved attribute selections. A hero you add uses the attribute loadout active for that hero in the export. The imported settings persist on this device and in **Export setup**.

Team Lab saves your changes in the current browser when local storage is available. Use **Export setup** before moving the HTML file or switching browsers. To reproduce a comparison, send the exported JSON along with the calculator. The other player can choose **Import** to load your teams, account baseline and trial ranks.

Opening an older setup keeps a customized Team B visible and preserves your previous ascension assumptions. To use the new defaults, go to **My ascensions → Start unentered ascensions at zero**. Your recorded ranks and team-specific builds carry over.

## Contribute and learn more

For a correction, include your game version, focus, hero levels, tiles, relevant account settings, and the value you observed. An exported setup makes a discrepancy easier to reproduce. For local build and test instructions, read the [contributor guide](CONTRIBUTING.md).

The roster and initial synergy records were adapted from the community spreadsheet credited to Mana, Osto and devilkk. Player observations and game builds informed later corrections. [Community spreadsheet](https://docs.google.com/spreadsheets/d/1fhCvf0yoFYqoTic86KpcjGmAFDYv-RHGCAas8sG1B6U/edit?gid=63100333#gid=63100333) · [Calculation details and historical notes](docs/calculator-reference.md)

The hero portraits come from player-provided Idle Hero TD screenshots. Original game artwork by Swell Games LLC.
