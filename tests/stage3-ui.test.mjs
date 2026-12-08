import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();

function readSrc(relPath) {
  return fs.readFileSync(path.join(rootDir, 'src', relPath), 'utf8');
}

test('Seluruh file UI Stage 3 tersedia dan terhubung dari Index.html', () => {
  const required = [
    'Index.html',
    'Styles.html',
    'Scripts.html',
    'partials/Login.html',
    'partials/DashboardManager.html',
    'partials/DashboardOfficer.html',
    'partials/DashboardTechnician.html'
  ];
  for (const file of required) {
    assert.equal(fs.existsSync(path.join(rootDir, 'src', file)), true, `File UI hilang: src/${file}`);
  }

  const indexHtml = readSrc('Index.html');
  assert.match(indexHtml, /include\('Styles'\)/);
  assert.match(indexHtml, /include\('partials\/Login'\)/);
  assert.match(indexHtml, /include\('partials\/DashboardManager'\)/);
  assert.match(indexHtml, /include\('partials\/DashboardOfficer'\)/);
  assert.match(indexHtml, /include\('partials\/DashboardTechnician'\)/);
  assert.match(indexHtml, /include\('Scripts'\)/);
});

test('Desain konsisten Industrial Integrity (#1B263B, #F8F9FF, Inter) dan label Indonesia', () => {
  const styles = readSrc('Styles.html');
  assert.match(styles, /#1B263B/i);
  assert.match(styles, /#F8F9FF/i);
  assert.match(styles, /Inter/);
  assert.match(styles, /@media\s*\(min-width:\s*768px\)/);

  const tech = readSrc('partials/DashboardTechnician.html');
  assert.match(tech, /Kerja Saya/);

  const scripts = readSrc('Scripts.html');
  assert.match(scripts, /APA YANG HARUS SAYA KERJAKAN BERIKUTNYA\?/);
  assert.match(scripts, /Memuat data dashboard/);
  assert.match(scripts, /Gagal memuat data dari server/);
  assert.match(scripts, /Belum ada tugas atau target aktif/);
});

test('Code.gs memakai HtmlService template Index dan tidak menghubungkan CRUD Target/Task atau Telegram', () => {
  const code = readSrc('Code.gs');
  assert.match(code, /createTemplateFromFile\('Index'\)/);
  assert.match(code, /function include\s*\(/);
  assert.doesNotMatch(code, /UrlFetchApp/);
  assert.doesNotMatch(code, /createTarget|createTask|verifyTask/);
});
