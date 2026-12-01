#!/usr/bin/env node
/**
 * Deploy the API Worker and its static assets to an ordinary workers.dev URL.
 * Authentication remains entirely with the installed Cloudflare Wrangler CLI.
 * This helper never logs in, changes an account plan, or handles access tokens.
 */
import { spawn } from 'node:child_process';
import { access, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const localDirectory = path.join(root, '.local', 'cloudflare');
const configPath = path.join(localDirectory, 'wrangler.json');
const intentPath = path.join(localDirectory, 'deployment.json');
const wrangler = path.join(root, 'node_modules', 'wrangler', 'bin', 'wrangler.js');
const main = path.join(root, 'dist', 'server', 'cloudflare.js');
const staticDirectory = path.join(root, 'dist', 'static');

function argumentsOf(args) {
  const options = { dryRun: false, name: undefined, databaseName: undefined, accountId: undefined };
  for (let index = 0; index < args.length; index++) {
    const argument = args[index];
    if (argument === '--dry-run') options.dryRun = true;
    else if (argument === '--help' || argument === '-h') {
      console.log(`Usage: node scripts/deploy-cloudflare.mjs [options]

  --dry-run              Validate the built Worker locally; no account or database needed
  --name NAME            Worker name (first deployment default: tenpai-duel)
  --database-name NAME   D1 database name (first deployment default: <worker>-db)
  --account-id ID        Select one of the accounts returned by Wrangler whoami

Build with npm run build first. For publication, first sign in using Wrangler.
This command never starts login, upgrades a plan, or adds payment details.
Verified resource IDs are reused from .local/cloudflare/wrangler.json.`);
      process.exit(0);
    } else if (['--name', '--database-name', '--account-id'].includes(argument)) {
      const value = args[++index];
      if (!value || value.startsWith('--')) throw new Error(`${argument} requires a value.`);
      const key = {
        '--name': 'name',
        '--database-name': 'databaseName',
        '--account-id': 'accountId',
      }[argument];
      options[key] = value;
    } else throw new Error(`Unknown option: ${argument}. Use --help for usage.`);
  }
  return options;
}

async function readConfiguration(file = configPath) {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw new Error(
      'The saved Cloudflare configuration is unreadable. Restore it before deploying.',
    );
  }
}

async function writeConfiguration(file, configuration) {
  await mkdir(localDirectory, { recursive: true });
  const temporary = `${file}.${process.pid}.tmp`;
  await writeFile(temporary, `${JSON.stringify(configuration, null, 2)}\n`, { mode: 0o600 });
  await rename(temporary, file);
}

/** Use Node and an argument array on every platform, including Windows. */
async function cli(args, { display = false } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [wrangler, ...args], {
      cwd: root,
      shell: false,
      windowsHide: true,
      // CI plus closed stdin stops resource/account commands from opening OAuth
      // or waiting for interactive answers. Login is a separate user action.
      env: { ...process.env, CI: 'true', WRANGLER_SEND_METRICS: 'false', FORCE_COLOR: '0' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
      if (display) process.stdout.write(chunk);
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
      if (display) process.stderr.write(chunk);
    });
    child.on('error', reject);
    child.on('close', (code) => resolve({ code, stdout, stderr }));
  });
}

async function jsonCommand(args, description) {
  const result = await cli(args);
  if (result.code !== 0)
    throw new Error(
      `${description} failed. Check Wrangler login, account access, and network connection.`,
    );
  try {
    return JSON.parse(result.stdout);
  } catch {
    throw new Error(
      `${description} did not return valid JSON; stop here rather than guessing a resource ID.`,
    );
  }
}

function validName(value, description) {
  if (value.length > 63 || !/^[a-z](?:[a-z0-9-]*[a-z0-9])?$/.test(value))
    throw new Error(
      `${description} must start with a lowercase letter, end in a letter or digit, and contain at most 63 lowercase letters, digits, or hyphens.`,
    );
  return value;
}

function configuration(name, accountId, database) {
  return {
    $schema: path.join(root, 'node_modules', 'wrangler', 'config-schema.json'),
    name,
    main,
    compatibility_date: '2026-11-25',
    workers_dev: true,
    preview_urls: false,
    no_bundle: true,
    assets: {
      directory: staticDirectory,
      binding: 'ASSETS',
      run_worker_first: true,
      html_handling: 'none',
      not_found_handling: 'none',
    },
    ...(accountId ? { account_id: accountId } : {}),
    ...(database
      ? {
          d1_databases: [
            {
              binding: 'DB',
              database_name: database.name,
              database_id: database.uuid,
              migrations_dir: path.join(root, 'drizzle'),
            },
          ],
        }
      : {}),
  };
}

async function deploy() {
  const options = argumentsOf(process.argv.slice(2));
  try {
    await access(wrangler);
  } catch {
    throw new Error('Local Wrangler is missing. Run npm ci before using this deployment helper.');
  }
  try {
    await access(main);
    await access(path.join(staticDirectory, 'index.html'));
  } catch {
    throw new Error('The Cloudflare Worker or static assets are missing. Run npm run build first.');
  }

  const saved = await readConfiguration();
  const intent = await readConfiguration(intentPath);
  const savedName = saved?.name ?? intent?.name;
  const savedDatabaseName = saved?.d1_databases?.[0]?.database_name ?? intent?.databaseName;
  const savedAccountId = saved?.account_id ?? intent?.accountId;
  const name = validName(options.name ?? savedName ?? 'tenpai-duel', 'Worker name');
  const databaseName = validName(
    options.databaseName ?? savedDatabaseName ?? `${name}-db`,
    'Database name',
  );
  if (
    (options.name && savedName && options.name !== savedName) ||
    (options.databaseName && savedDatabaseName && options.databaseName !== savedDatabaseName) ||
    (options.accountId && savedAccountId && options.accountId !== savedAccountId)
  ) {
    throw new Error(
      'The saved deployment selects different resources. Reuse its names/account, or review and move the saved configuration before creating a separate deployment.',
    );
  }

  if (options.dryRun) {
    // No fake database/account identifier, no whoami, and no remote commands.
    const dryConfig = path.join(localDirectory, 'wrangler.dry-run.json');
    await writeConfiguration(dryConfig, configuration(name));
    console.log(
      'Validating the built Worker locally. No Cloudflare login or remote resources are used.',
    );
    const result = await cli(
      [
        'deploy',
        '--dry-run',
        '--config',
        dryConfig,
        '--outdir',
        path.join(localDirectory, 'dry-run'),
      ],
      { display: true },
    );
    if (result.code !== 0)
      throw new Error('Worker dry run failed. No database or deployment was created.');
    console.log('Dry run passed. Sign in to Cloudflare separately when ready to publish.');
    return;
  }

  // Never print whoami output: CLI authentication data stays in process memory.
  const identity = await cli(['whoami', '--json']);
  if (identity.code !== 0)
    throw new Error(
      'Cloudflare is not authenticated or cannot be reached. Run Wrangler login separately, then retry this same command. No database was created.',
    );
  let accountData;
  try {
    accountData = JSON.parse(identity.stdout);
  } catch {
    throw new Error(
      'Wrangler whoami returned unexpected output. Update or sign in to Wrangler before publishing.',
    );
  }
  const accounts = accountData?.accounts;
  if (!Array.isArray(accounts) || !accounts.length)
    throw new Error(
      'No accessible Cloudflare account was returned. Finish account setup and sign in with Wrangler first.',
    );
  const accountId =
    options.accountId ??
    savedAccountId ??
    process.env.CLOUDFLARE_ACCOUNT_ID ??
    (accounts.length === 1 ? accounts[0].id : undefined);
  if (!accountId)
    throw new Error(
      'Multiple Cloudflare accounts are available. Select one using --account-id with an ID shown by Wrangler whoami.',
    );
  if (!accounts.some((account) => account.id === accountId))
    throw new Error(
      'The selected account is not among the accounts returned by Wrangler whoami. Reuse the original login/account.',
    );

  // Write account selection before D1 creation so retries cannot drift accounts.
  const previousDatabase = saved?.d1_databases?.[0];
  const selected = configuration(
    name,
    accountId,
    previousDatabase
      ? {
          name: previousDatabase.database_name,
          uuid: previousDatabase.database_id,
        }
      : undefined,
  );
  // Keep intent even before a remote response is received. A timed-out create
  // must look up this exact name/account on retry, including custom names.
  await writeConfiguration(intentPath, { name, databaseName, accountId });
  await writeConfiguration(configPath, selected);
  const list = () =>
    jsonCommand(['d1', 'list', '--json', '--config', configPath], 'D1 database lookup');
  let databases = await list();
  if (!Array.isArray(databases))
    throw new Error('D1 lookup returned unexpected data. No new database was requested.');
  let database = previousDatabase
    ? databases.find((item) => item.uuid === previousDatabase.database_id)
    : databases.find((item) => item.name === databaseName);
  if (previousDatabase && (!database || database.name !== databaseName))
    throw new Error(
      'The saved D1 database was not found in this account. Resolve that account/resource mismatch before retrying; a replacement was not created.',
    );
  if (!database) {
    console.log(`Creating the single game database '${databaseName}'.`);
    const created = await cli(['d1', 'create', databaseName, '--config', configPath], {
      display: true,
    });
    // Re-list even when create was interrupted/failed: it may have succeeded
    // remotely. Never scrape human output or repeat create on an uncertain result.
    databases = await list();
    database = Array.isArray(databases)
      ? databases.find((item) => item.name === databaseName)
      : undefined;
    if (!database)
      throw new Error(
        `D1 database creation ${created.code === 0 ? 'was not confirmed' : 'did not complete'}. Retry the same command; it will look up the name before creating anything.`,
      );
  }
  if (typeof database.uuid !== 'string' || !database.uuid || database.name !== databaseName)
    throw new Error('D1 returned an incomplete identity. Stop rather than invent a database ID.');

  // Persist the actual returned ID before either migration or deploy can fail.
  await writeConfiguration(configPath, configuration(name, accountId, database));
  console.log('Applying pending database migrations; existing game data is retained.');
  const migrated = await cli(
    ['d1', 'migrations', 'apply', 'DB', '--remote', '--config', configPath],
    { display: true },
  );
  if (migrated.code !== 0)
    throw new Error(
      'Database migration failed. The verified database is saved; retry the same command after resolving the error.',
    );
  console.log('Publishing the game to workers.dev. No account plan/payment changes are requested.');
  const published = await cli(['deploy', '--config', configPath], { display: true });
  if (published.code !== 0)
    throw new Error(
      'Worker deployment failed. The verified configuration/database is saved for a safe retry.',
    );
  console.log(
    'Deployment finished. Share the workers.dev URL printed by Wrangler with your friend.',
  );
}

deploy().catch((error) => {
  console.error(`Cloudflare deployment stopped: ${error.message}`);
  process.exitCode = 1;
});
