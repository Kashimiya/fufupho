#!/usr/bin/env node
'use strict';

const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os');
const { spawnSync } = require('node:child_process');
const repo = path.resolve(__dirname, '..');
const source = path.join(repo, 'skills', 'fufupho');

function run(exe, args, cwd) {
  const p = spawnSync(exe, args, { cwd, stdio: 'inherit', windowsHide: true });
  if (p.error) throw p.error;
  if (p.status !== 0) throw Error('Command failed with exit code ' + p.status);
}

function install(argv) {
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log('node tools/install.cjs [--parent SKILLS_DIRECTORY]');
    return;
  }
  const [major, minor] = process.versions.node.split('.').map(Number);
  if (major < 22 || (major === 22 && minor < 12)) throw Error('Use Node.js 22.12+');
  if (argv.length && (argv.length !== 2 || argv[0] !== '--parent' || !argv[1]))
    throw Error('Use --parent SKILLS_DIRECTORY or omit flags for the default location.');
  const home = process.env.CODEX_HOME || path.join(os.homedir(), '.codex');
  const parent = argv.length ? path.resolve(argv[1]) : path.join(home, 'skills');
  const target = path.join(parent, 'fufupho');
  if (fs.existsSync(target))
    throw Error(
      'Existing skill left intact. Choose a different --parent or back up the old installation first.',
    );
  fs.mkdirSync(parent, { recursive: true });
  const stage = fs.mkdtempSync(path.join(parent, '.fufupho-stage-'));
  try {
    for (const name of [
      'agents',
      'assets',
      'references',
      'scripts',
      'package.json',
      'package-lock.json',
    ]) {
      fs.cpSync(path.join(source, name), path.join(stage, name), {
        recursive: true,
        errorOnExist: true,
        force: false,
        filter: (f) => {
          if (fs.lstatSync(f).isSymbolicLink()) throw Error('Refusing symlink in skill source');
          return true;
        },
      });
    }
    fs.copyFileSync(path.join(repo, 'LICENSE'), path.join(stage, 'LICENSE'));
    // All arguments are constants. User paths are passed via cwd, never to a shell.
    const flags = ['ci', '--ignore-scripts', '--no-audit', '--no-fund', '--include=optional'];
    if (process.platform === 'win32') {
      run(
        process.env.ComSpec || 'cmd.exe',
        ['/d', '/s', '/c', 'npm.cmd ' + flags.join(' ')],
        stage,
      );
    } else run('npm', flags, stage);
    run(process.execPath, ['scripts/fufupho.cjs', 'doctor'], stage);
    fs.copyFileSync(path.join(source, 'SKILL.md'), path.join(stage, 'SKILL.md'));
    if (fs.existsSync(target)) throw Error('Another installation completed first.');
    fs.renameSync(stage, target);
  } catch (err) {
    // Only the unique directory created by this invocation can be cleaned.
    if (path.dirname(stage) === parent && path.basename(stage).startsWith('.fufupho-stage-'))
      fs.rmSync(stage, { recursive: true, force: true });
    throw err;
  }
  console.log('Installed ' + target + '\nOpen a new Codex chat and use $fufupho.');
}

try {
  install(process.argv.slice(2));
} catch (err) {
  console.error(err.message);
  process.exitCode = 1;
}
