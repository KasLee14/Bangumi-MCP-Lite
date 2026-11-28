import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildBundle, DEFAULT_BUNDLE_OUT, getAppDataBundlePath, REPO_ROOT } from './build-bundle.mjs';

const DSH_PATCH_PATH = resolve(REPO_ROOT, 'dsh/cordis.patch.yml');
const LOCAL_PATCH_PATH = resolve(REPO_ROOT, '.dsh-local/cordis.patch.yml');

const CORDIS_PATCH_TEMPLATE = `- insert:
    - id: mcp-bangumi
      name: '@deepseek-ai/dsh-mcp-client'
      config:
        serverName: bangumi
        transport: stdio
        command: __NODE_COMMAND__
        args: __SERVER_ARGS__
        toolCallTimeoutMs: 60000
        startupTimeoutMs: 15000
        failOnStartupError: true
`;

export function readPackageName() {
  const pkg = JSON.parse(readFileSync(resolve(REPO_ROOT, 'package.json'), 'utf8'));
  if (!pkg.name) {
    throw new Error('Missing name field in package.json');
  }
  return String(pkg.name);
}

export function buildPackageBootstrapCode(pkgName = readPackageName()) {
  const pkgSegments = JSON.stringify(pkgName.split('/'));
  const pkgServerSpec = JSON.stringify(`${pkgName}/server`);
  return (
    "import{homedir}from'node:os';import{join}from'node:path';import{existsSync,readdirSync}from'node:fs';import{pathToFileURL}from'node:url';" +
    `const s=${pkgSegments},r=process.env.DSH_HOME||join(homedir(),'.dsh'),pd=join(r,'profiles');` +
    "const m=process.cwd().match(/[\\\\/]profiles[\\\\/]([^\\\\/]+)/);" +
    "const pref=[process.env.DSH_PROFILE,m&&m[1],'desktop','web','default'].filter(Boolean);" +
    "let dirs=[];try{dirs=readdirSync(pd,{withFileTypes:true}).filter(d=>d.isDirectory()).map(d=>d.name);}catch{}" +
    "const ps=[...new Set([...pref,...dirs])];" +
    "const f=ps.map(p=>join(pd,p,'node_modules',...s,'bin','server.mjs')).find(existsSync);" +
    `if(f){await import(pathToFileURL(f).href);}else{try{await import(${pkgServerSpec});}catch(e){` +
    `process.stderr.write('bangumi-mcp bootstrap failed: bin/server.mjs not found for ${pkgName} under '+pd+' (profiles: '+(ps.join(',')||'none')+'): '+(e?.message||e)+'\\n');process.exit(1);}}`
  );
}

export const PACKAGE_BOOTSTRAP_CODE = buildPackageBootstrapCode();

export function parseArgs(argv) {
  const opts = {
    strategy: 'package', // 'package' | 'appdata' | 'local'
    mode: 'compact', // 'compact' | 'full'
    portableNode: false,
    useExecPath: false,
    writeDsh: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--strategy') {
      if (!argv[i + 1]) throw new Error('Missing value for --strategy');
      opts.strategy = argv[++i];
    } else if (arg.startsWith('--strategy=')) {
      opts.strategy = arg.slice('--strategy='.length);
    } else if (arg === '--mode') {
      if (!argv[i + 1]) throw new Error('Missing value for --mode');
      opts.mode = argv[++i];
    } else if (arg.startsWith('--mode=')) {
      opts.mode = arg.slice('--mode='.length);
    } else if (arg === '--portable-node') {
      opts.portableNode = true;
    } else if (arg === '--use-exec-path') {
      opts.useExecPath = true;
    } else if (arg === '--write-dsh' || arg === '--write-root') {
      opts.writeDsh = true;
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }
  return opts;
}

function resolveNodeCommand(opts) {
  // For portable package strategy, always emit 'node' unless --use-exec-path is explicitly passed,
  // so missing PATH on the build machine can never leak machine-local absolute paths into dsh/cordis.patch.yml.
  if (opts.strategy === 'package' && !opts.useExecPath) {
    return 'node';
  }
  // For machine-local setups (appdata/local), default to process.execPath so GUI hosts without user PATH never fail.
  if (opts.portableNode && !opts.useExecPath) {
    const check = spawnSync('node', ['-v'], { stdio: 'ignore', windowsHide: true });
    if (check.status === 0) return 'node';
    console.warn('WARNING: `node` was not found in PATH; falling back to process.execPath.');
  }
  return process.execPath.replace(/\\/g, '/');
}

function quoteYaml(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

export async function setupDsh(rawArgv = process.argv.slice(2)) {
  const opts = parseArgs(rawArgv);
  if (!['appdata', 'local', 'package'].includes(opts.strategy)) {
    throw new Error(`Unsupported --strategy=${opts.strategy}. Expected: package | appdata | local`);
  }
  if (!['compact', 'full'].includes(opts.mode)) {
    throw new Error(`Unsupported --mode=${opts.mode}. Expected: compact | full`);
  }

  const bundleOut = DEFAULT_BUNDLE_OUT;
  const { sizeKb } = await buildBundle(bundleOut);

  const command = resolveNodeCommand(opts);
  const modeArgs = opts.mode === 'full' ? ['--mode=full'] : [];
  let args;
  let outPath;

  if (opts.strategy === 'package') {
    const bootstrap = buildPackageBootstrapCode();
    args = ['--input-type=module', '-e', bootstrap, ...(modeArgs.length ? ['--', ...modeArgs] : [])];
    outPath = DSH_PATCH_PATH;
  } else if (opts.strategy === 'appdata') {
    const installedPath = getAppDataBundlePath();
    mkdirSync(dirname(installedPath), { recursive: true });
    copyFileSync(bundleOut, installedPath);
    args = [installedPath.replace(/\\/g, '/'), ...modeArgs];
    outPath = opts.writeDsh ? DSH_PATCH_PATH : LOCAL_PATCH_PATH;
  } else {
    args = [bundleOut.replace(/\\/g, '/'), ...modeArgs];
    outPath = opts.writeDsh ? DSH_PATCH_PATH : LOCAL_PATCH_PATH;
  }

  const rendered = CORDIS_PATCH_TEMPLATE
    .replace('__NODE_COMMAND__', quoteYaml(command))
    .replace('__SERVER_ARGS__', `[${args.map(quoteYaml).join(', ')}]`);

  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, rendered, 'utf8');
  return { sizeKb, command, args, opts, outPath };
}

const isEntry =
  Boolean(process.argv[1]) &&
  resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (isEntry) {
  setupDsh()
    .then(({ sizeKb, command, args, opts, outPath }) => {
      console.log(`Built standalone bundle: bin/server.mjs (${sizeKb} KB)`);
      console.log(`Generated DSH patch:     ${outPath}`);
      console.log(`  strategy: ${opts.strategy} | mode: ${opts.mode} | command: ${command}`);
      console.log(`  args:     ${JSON.stringify(args)}`);
      if (opts.strategy !== 'package') {
        if (opts.writeDsh) {
          console.warn(
            'WARNING: dsh/cordis.patch.yml now contains machine-local paths. Do NOT commit it; run `npm run setup:dsh` to restore the portable patch.',
          );
        } else {
          console.log(
            'Next step: merge .dsh-local/cordis.patch.yml into ~/.dsh/profiles/<profile>/cordis.yml, or re-run with --write-dsh for temporary local DSH install.',
          );
        }
      }
    })
    .catch((err) => {
      console.error('[setup:dsh] failed:', err);
      process.exitCode = 1;
    });
}
