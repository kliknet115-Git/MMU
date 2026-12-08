import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();

function readText(relPath) {
  return fs.readFileSync(path.join(rootDir, relPath), 'utf8');
}

test('Struktur file Stage 0 lengkap', () => {
  const requiredFiles = [
    'AGENTS.md',
    'README.md',
    'CHANGELOG.md',
    '.gitignore',
    '.claspignore',
    '.clasp.json.example',
    'PRD/MMU_PRD_v1_0.md',
    'PRD/MMU_ANTIGRAVITY_STAGE_PLAN_v1_0.md',
    'prompts/00_PROJECT_SETUP.md',
    'docs/technical-decisions.md',
    'src/appsscript.json',
    'src/Code.gs',
    'src/PoC_Identity.html'
  ];

  for (const relPath of requiredFiles) {
    assert.equal(
      fs.existsSync(path.join(rootDir, relPath)),
      true,
      `File wajib Stage 0 tidak ditemukan: ${relPath}`
    );
  }
});

test('.gitignore mengecualikan .clasp.json, .clasprc.json, dan secret', () => {
  const gitignore = readText('.gitignore');
  for (const pattern of ['.clasp.json', '.clasprc.json', '.env', 'credentials*.json', 'tests/exports/']) {
    assert.ok(gitignore.includes(pattern), `.gitignore harus mengecualikan ${pattern}`);
  }
  const clspIgnore = readText('.claspignore');
  assert.doesNotMatch(clspIgnore, /^\*\*\/\*\*$/m, '.claspignore tidak boleh memblokir seluruh folder src/');
});

test('src/appsscript.json valid dan memakai pengaturan aman Stage 0-2', () => {
  const manifest = JSON.parse(readText('src/appsscript.json'));
  assert.equal(manifest.timeZone, 'Asia/Jakarta');
  assert.equal(manifest.runtimeVersion, 'V8');
  assert.equal(manifest.webapp?.executeAs, 'USER_DEPLOYING');
  assert.ok(['MYSELF', 'ANYONE'].includes(manifest.webapp?.access));
  assert.ok(Array.isArray(manifest.oauthScopes) && manifest.oauthScopes.length >= 1);
});

test('src/Code.gs hanya berisi PoC Stage 0 tanpa fitur Stage 1+ atau secret hardcoded', () => {
  const code = readText('src/Code.gs');
  assert.match(code, /function doGet\s*\(/);
  assert.match(code, /function stage0AuthProbe\s*\(/);
  assert.doesNotMatch(code, /XFrameOptionsMode\.DENY/);
  assert.doesNotMatch(code, /SpreadsheetApp/);
  assert.doesNotMatch(code, /UrlFetchApp/);
  assert.doesNotMatch(code, /DriveApp/);
  assert.doesNotMatch(code, /\bbot\d{6,}:[A-Za-z0-9_-]{20,}\b/);
});
