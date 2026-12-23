"""A cold source rebuild must restore active corrections and deployed-capture audits."""
import json
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path


PROJECT = Path(__file__).resolve().parent.parent


def read_data(path):
    return json.loads(path.read_text(encoding='utf-8').split('window.HERO_DATA = ', 1)[1].strip().removesuffix(';'))


class SourceRebuildTests(unittest.TestCase):
    def test_steam_milestones_and_scopes(self):
        data = read_data(PROJECT / 'data.js')
        heroes = {h['id']: h for h in data['heroes']}
        update = data['meta']['gameUpdate']
        self.assertEqual((update['version'], update['steamBuild']), ('17.10', 27529388))
        self.assertEqual((len(heroes), update['milestoneCount'], update['synergyCount']), (42, 840, 672))
        self.assertEqual(data['milestoneLevels'][-4:], [10000, 15000, 20000, 25000])
        changes = {}
        for hero_id, hero in heroes.items():
            self.assertEqual(len(hero['milestones']), 20)
            self.assertEqual([m['level'] for m in hero['milestones']], data['milestoneLevels'])
            for m in hero['milestones']:
                if 'priorValue' in m:
                    changes[hero_id, m['level']] = (m['priorValue'], m['value'])
                if m['type'].startswith('Divine '):
                    self.assertIn(m['level'], update['levelsAdded'])
                    self.assertIn(m['type'], data['stats'])
                    self.assertEqual(m['unit'], 'percent')
                    if not m['type'].startswith('Divine Crit '):
                        self.assertTrue(m['global'])
        skill_power_heroes = ('battlemage', 'spelldancer', 'forester', 'sovereign')
        self.assertEqual(changes, {(hero, 10000): (30, 25) for hero in skill_power_heroes})
        for hero in ('gladiator', *skill_power_heroes):
            row = next(m for m in heroes[hero]['milestones'] if m['level'] == 10000)
            self.assertFalse(row['global'])
            expected = ('Ultra Crit Damage', 350, 984) if hero == 'gladiator' else ('Skill Power', 25, 84)
            self.assertEqual((row['type'], row['value'], row['displayedSignedValue']), expected)
        for hero, expected in {
            'archer': [('Divine Exp Chance', 0.5, True), ('Divine Exp Amount', 60, True), ('Skill Power', 10, True)],
            'hunter': [('Divine Gold Chance', 1, True), ('Divine Gold Amount', 200, True), ('Skill Power', 10, True)],
            'militia': [('Energy Income', 20, True), ('Divine Energy Amount', 50, True), ('Divine Energy Chance', 1.5, True)],
            'dicemaster': [('Divine Crit Chance', 3, False), ('Divine Crit Damage', 450, False), ('Skill Power', 10, True)],
        }.items():
            records = heroes[hero]['milestones'][-3:]
            self.assertEqual([(m['type'], m['value'], m['global']) for m in records], expected)

    def test_cold_rebuild_restores_corrected_data_and_full_capture_audit(self):
        expected = read_data(PROJECT / 'data.js')
        with tempfile.TemporaryDirectory(prefix='.source-rebuild-', dir=PROJECT) as directory:
            isolated = Path(directory).resolve()
            self.assertTrue(isolated.is_relative_to(PROJECT.resolve()))
            shutil.copytree(PROJECT / 'source', isolated / 'source',
                            ignore=shutil.ignore_patterns('__pycache__'))
            # No active data.js or generated review is available to bootstrap from.
            (isolated / 'source' / 'milestone-review' / 'review.json').unlink(missing_ok=True)
            result = subprocess.run([sys.executable, '-X', 'utf8',
                                     str(isolated / 'source' / 'extract_data.py')],
                                    cwd=isolated, capture_output=True, text=True,
                                    encoding='utf-8', timeout=120)
            self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
            rebuilt = read_data(isolated / 'data.js')
            for key in ('heroes', 'stats', 'milestoneLevels', 'meta'):
                self.assertEqual(rebuilt[key], expected[key], key)
            review = json.loads((isolated / 'source' / 'milestone-review' / 'review.json').read_text(encoding='utf-8'))
            captures = review['additionalCalibrationEvidence']
            self.assertGreater(captures['captureCount'], 0)
            self.assertNotIn('status', captures)  # No deferred audit can escape a full rebuild.
            for capture in captures['captures']:
                self.assertEqual(capture['matchingFields'], capture['observedMilestones'])
                self.assertEqual(capture['models']['compoundedGrandMasters']['matchingMilestones'],
                                 capture['observedMilestones'])
            standalone = json.loads((isolated / 'source' / 'milestone-review' / 'calibration-captures-review.json').read_text(encoding='utf-8'))
            self.assertEqual(captures, standalone)


if __name__ == '__main__':
    unittest.main()
