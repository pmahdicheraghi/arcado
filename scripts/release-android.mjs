/* global console, process */
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';

const rootDir = process.cwd();
const androidDir = path.join(rootDir, 'android');
const isWin = process.platform === 'win32';
const npmCmd = isWin ? 'npm.cmd' : 'npm';
const gradlewCmd = isWin ? 'gradlew.bat' : './gradlew';

function fail(message) {
  console.error(`\nError: ${message}`);
  process.exit(1);
}

function run(cmd, args, options = {}) {
  const result = spawnSync(cmd, args, {
    stdio: 'inherit',
    shell: isWin && cmd.endsWith('.cmd'),
    ...options,
  });
  if (result.error) fail(`${cmd} failed to start: ${result.error.message}`);
  if (result.status !== 0) process.exit(result.status ?? 1);
}

function promptHidden(question) {
  return new Promise((resolve, reject) => {
    if (!process.stdin.isTTY) {
      reject(new Error('Set RELEASE_STORE_PASSWORD environment variable in non-interactive shells.'));
      return;
    }

    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
      terminal: true,
    });
    const originalWrite = rl._writeToOutput.bind(rl);
    let muted = false;

    rl._writeToOutput = (chunk) => {
      if (!muted) originalWrite(chunk);
    };

    rl.on('SIGINT', () => {
      rl.close();
      process.stdout.write('\n');
      process.exit(130);
    });

    rl.question(question, (answer) => {
      rl.close();
      process.stdout.write('\n');
      resolve(answer);
    });
    muted = true;
  });
}

async function main() {
  const pkg = JSON.parse(readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
  const version = pkg.version;

  const storeFile = path.resolve(rootDir, process.env.RELEASE_STORE_FILE || path.join('android-twa', 'android.keystore'));
  if (!existsSync(storeFile)) {
    fail(`Keystore not found at ${storeFile}. Set RELEASE_STORE_FILE to your .keystore path.`);
  }

  let storePassword = process.env.RELEASE_STORE_PASSWORD || '';
  if (!storePassword) {
    try {
      storePassword = await promptHidden(`Keystore password for ${path.basename(storeFile)}: `);
    } catch (err) {
      fail(err.message);
    }
  }
  if (!storePassword) {
    fail('Keystore password is required to build a signed release APK.');
  }

  const keyAlias = process.env.RELEASE_KEY_ALIAS || 'android';
  const keyPassword = process.env.RELEASE_KEY_PASSWORD || storePassword;

  console.log(`\n==> Building Arcado v${version} (web + Capacitor sync)...`);
  run(npmCmd, ['run', 'cap:sync'], { cwd: rootDir });

  console.log('\n==> Assembling signed release APK...');
  run(gradlewCmd, ['assembleRelease'], {
    cwd: androidDir,
    shell: isWin,
    env: {
      ...process.env,
      RELEASE_STORE_FILE: storeFile,
      RELEASE_STORE_PASSWORD: storePassword,
      RELEASE_KEY_ALIAS: keyAlias,
      RELEASE_KEY_PASSWORD: keyPassword,
    },
  });

  const releaseDir = path.join(androidDir, 'app', 'build', 'outputs', 'apk', 'release');
  const apkPath = path.join(releaseDir, 'app-release.apk');
  if (!existsSync(apkPath)) {
    fail(`Expected signed APK was not created at ${apkPath}. Check Gradle output and keystore credentials.`);
  }

  const namedApkPath = path.join(releaseDir, `arcado-v${version}.apk`);
  copyFileSync(apkPath, namedApkPath);

  const sizeMb = (statSync(namedApkPath).size / (1024 * 1024)).toFixed(2);
  console.log(`\nSigned release APK ready:`);
  console.log(`  ${namedApkPath} (${sizeMb} MB)`);
}

main().catch((err) => fail(err.message));
