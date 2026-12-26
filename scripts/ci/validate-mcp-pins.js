'use strict';

// Guards the MCP config templates against supply-chain drift: every package
// launched through `npx`/`uvx` must be pinned to an exact version. Floating
// specs (`pkg`, `pkg@latest`) make every user of the template execute whatever
// the registry serves at launch time, so a single package hijack becomes RCE
// with the user's MCP credentials in env.

const fs = require('fs');
const path = require('path');

const CONFIG_PATHS = ['mcp-configs/mcp-servers.json', '.mcp.json'];

// Exact concrete versions: 1.2.3, 2025.4.8, 0.0.0-beta.1 style. No ranges,
// no dist-tags, no wildcards.
const EXACT_VERSION = /^[0-9]+(\.[0-9]+)*([-+][0-9A-Za-z.-]+)?$/;
const NPM_SPEC = /^(@[A-Za-z0-9._-]+\/)?[A-Za-z0-9._-]+@([^/]+)$/;
const UVX_SPEC = /^([A-Za-z0-9._-]+)==([^=<>!~]+)$/;

function npxPackageSpecs(args) {
  const specs = [];
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '-p' || arg === '--package') {
      if (args[i + 1]) specs.push(args[i + 1]);
      i += 1;
      continue;
    }
    if (arg.startsWith('-')) continue;
    // Without -p the first positional argument is the package spec
    // (npx [-y] <pkg> [cmd args]). With -p the positionals are the command.
    if (specs.length === 0) {
      specs.push(arg);
      break;
    }
  }
  return specs;
}

function validateSpec(label, spec, { uvx = false } = {}) {
  if (uvx) {
    const match = UVX_SPEC.exec(spec);
    if (!match) {
      throw new Error(`${label}: uvx package "${spec}" must be pinned as name==exact-version`);
    }
    if (!EXACT_VERSION.test(match[2])) {
      throw new Error(`${label}: uvx pin "${spec}" is not an exact version`);
    }
    return;
  }
  const match = NPM_SPEC.exec(spec);
  if (!match) {
    throw new Error(`${label}: npx package "${spec}" must be pinned as name@exact-version`);
  }
  if (!EXACT_VERSION.test(match[2])) {
    throw new Error(`${label}: npx pin "${spec}" is not an exact version (no @latest, ranges or dist-tags)`);
  }
}

function validateMcpPins(root = path.resolve(__dirname, '../..')) {
  const checked = [];
  let filesFound = 0;
  for (const rel of CONFIG_PATHS) {
    const file = path.join(root, rel);
    if (!fs.existsSync(file)) continue;
    filesFound += 1;
    const config = JSON.parse(fs.readFileSync(file, 'utf8'));
    const servers = (config && config.mcpServers) || {};
    for (const [name, server] of Object.entries(servers)) {
      if (!server || typeof server !== 'object') continue;
      const command = server.command;
      const args = Array.isArray(server.args) ? server.args : [];
      const label = `${rel} > ${name}`;
      if (command === 'npx') {
        const specs = npxPackageSpecs(args);
        if (specs.length === 0) {
          throw new Error(`${label}: npx invocation has no package spec to pin`);
        }
        for (const spec of specs) validateSpec(label, spec);
        checked.push(label);
      } else if (command === 'uvx') {
        const first = args.find((arg) => !arg.startsWith('-'));
        if (!first) {
          throw new Error(`${label}: uvx invocation has no package spec to pin`);
        }
        validateSpec(label, first, { uvx: true });
        checked.push(label);
      }
    }
  }
  if (filesFound === 0) {
    throw new Error('No MCP config files found to validate');
  }
  return checked;
}

if (require.main === module) {
  try {
    const checked = validateMcpPins();
    console.log(`MCP package pins OK (${checked.length} launcher entries pinned)`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = { validateMcpPins };
