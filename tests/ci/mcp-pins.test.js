'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { validateMcpPins } = require('../../scripts/ci/validate-mcp-pins');

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    console.log(`  ✓ ${name}`);
    passed += 1;
  } catch (error) {
    console.log(`  ✗ ${name}`);
    console.log(`    Error: ${error.message}`);
    failed += 1;
  }
}

function fixture(servers, dotMcp) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ecc-mcp-pins-'));
  fs.mkdirSync(path.join(root, 'mcp-configs'), { recursive: true });
  fs.writeFileSync(path.join(root, 'mcp-configs', 'mcp-servers.json'),
    JSON.stringify({ mcpServers: servers }, null, 2));
  if (dotMcp !== undefined) {
    fs.writeFileSync(path.join(root, '.mcp.json'), JSON.stringify(dotMcp, null, 2));
  }
  return root;
}

console.log('\n=== MCP package pin validation ===\n');

test('repo templates pass the validator', () => {
  const checked = validateMcpPins(path.resolve(__dirname, '../..'));
  assert.ok(checked.some((entry) => entry.includes('mcp-servers.json')));
  assert.ok(checked.some((entry) => entry.includes('.mcp.json')));
});

test('accepts exact npm and uvx pins', () => {
  const root = fixture({
    github: { command: 'npx', args: ['-y', '@modelcontextprotocol/server-github@2025.4.8'] },
    jira: { command: 'uvx', args: ['mcp-atlassian==0.21.0'] },
    mnemosyne: { command: 'npx', args: ['-y', '-p', '@mnemosyne_os/mcp@2.4.0', 'mnemosyne-mcp'] },
  });
  try {
    assert.strictEqual(validateMcpPins(root).length, 3);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('rejects floating npx specs', () => {
  for (const bad of ['some-pkg', 'some-pkg@latest', 'some-pkg@^1.2.3', '@scope/pkg@next']) {
    const root = fixture({ svc: { command: 'npx', args: ['-y', bad] } });
    try {
      assert.throws(() => validateMcpPins(root), /must be pinned|not an exact version/);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  }
});

test('rejects floating uvx specs', () => {
  for (const bad of ['omega-memory', 'omega-memory>=1.5', 'omega-memory==1.5.*']) {
    const root = fixture({ svc: { command: 'uvx', args: [bad, 'serve'] } });
    try {
      assert.throws(() => validateMcpPins(root), /must be pinned|not an exact version/);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  }
});

test('rejects npx/uvx entries without a package spec', () => {
  const root = fixture({
    bare: { command: 'npx', args: ['-y'] },
    bareuvx: { command: 'uvx', args: [] },
  });
  try {
    assert.throws(() => validateMcpPins(root), /no package spec to pin/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('validates .mcp.json too', () => {
  const root = fixture(
    { ok: { command: 'npx', args: ['-y', 'good-pkg@1.0.0'] } },
    { mcpServers: { bad: { command: 'npx', args: ['-y', 'bad-pkg'] } } }
  );
  try {
    assert.throws(() => validateMcpPins(root), /\.mcp\.json > bad/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('non-launcher commands are ignored', () => {
  const root = fixture({
    local: { command: 'node', args: ['server.js'] },
    http: { type: 'http', url: 'https://example.com/mcp' },
  });
  try {
    assert.strictEqual(validateMcpPins(root).length, 0);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

console.log(`\n${passed} passed, ${failed} failed\n`);
if (failed > 0) process.exitCode = 1;
