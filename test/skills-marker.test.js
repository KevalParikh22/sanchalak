import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { isolateHome } from './helpers.js';

isolateHome();
const { newSkill, syncSkills, removeSkill } = await import('../src/skills.js');
const targets = ['.claude/skills', '.agents/skills'];

test('sync writes the new marker, migrates old marked copies, and leaves unmarked folders alone', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sanchalak-skill-marker-'));
  newSkill(dir, 'marker-test');
  const fresh = syncSkills(dir);
  for (const target of targets) {
    const folder = path.join(dir, target, 'marker-test');
    assert.ok(fs.existsSync(path.join(folder, '.sanchalak-skill')));
    assert.ok(!fs.existsSync(path.join(folder, '.conductor-skill')));
  }
  assert.ok(fresh.added.length >= 1);

  const old = path.join(dir, '.claude/skills/marker-test');
  fs.rmSync(path.join(old, '.sanchalak-skill'));
  fs.writeFileSync(path.join(old, '.conductor-skill'), 'legacy');
  fs.writeFileSync(path.join(old, 'extra.txt'), 'old copy');
  syncSkills(dir);
  assert.ok(fs.existsSync(path.join(old, '.sanchalak-skill')));
  assert.ok(!fs.existsSync(path.join(old, '.conductor-skill')));
  assert.ok(!fs.existsSync(path.join(old, 'extra.txt')));

  const mine = path.join(dir, '.claude/skills/mine');
  fs.mkdirSync(mine, { recursive: true });
  fs.writeFileSync(path.join(mine, 'SKILL.md'), 'user content');
  syncSkills(dir);
  assert.equal(fs.readFileSync(path.join(mine, 'SKILL.md'), 'utf8'), 'user content');
  assert.ok(fs.existsSync(path.join(mine, 'SKILL.md')));
  assert.ok(!fs.existsSync(path.join(mine, '.sanchalak-skill')));

  fs.writeFileSync(path.join(old, '.conductor-skill'), 'legacy');
  removeSkill(dir, 'marker-test');
  assert.ok(!fs.existsSync(old));
 });
