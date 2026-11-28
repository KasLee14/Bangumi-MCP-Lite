import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildBundle, getAppDataBundlePath } from './build-bundle.mjs';

export function readPackageName() {
  const pkg = JSON.parse(readFileSync(resolve('package.json'), 'utf8'));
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
    "const pref=[process.env.DSH_PROFILE,'desktop','web','default'].filter(Boolean);" +
    "let dirs=[];try{dirs=readdirSync(pd,{withFileTypes:true}).filter(d=>d.isDirectory()).map(d=>d.name);}catch{}" +
    "const ps=[...new Set([...pref,...dirs])];" +
    "const f=ps.map(p=>join(pd,p,'node_modules',...s,'server.mjs')).find(existsSync);" +
    `if(f){await import(pathToFileURL(f).href);}else{try{await import(${pkgServerSpec});}catch(e){` +
    `process.stderr.write('bangumi-mcp bootstrap failed: server.mjs not found for ${pkgName} under '+pd+' (profiles: '+(ps.join(',')||'none')+'): '+(e?.message||e)+'\\n');process.exit(1);}}`
  );
}

export const PACKAGE_BOOTSTRAP_CODE = buildPackageBootstrapCode();

function parseArgs(argv) {
  const opts = {
    strategy: 'package', // 'package' | 'appdata' | 'local'
    mode: 'compact', // 'compact' | 'full'
    portableNode: false,
    useExecPath: false,
    writeRoot: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--strategy' && argv[i + 1]) {
      opts.strategy = argv[++i];
    } else if (arg.startsWith('--strategy=')) {
      opts.strategy = arg.slice('--strategy='.length);
    } else if (arg === '--mode' && argv[i + 1]) {
      opts.mode = argv[++i];
    } else if (arg.startsWith('--mode=')) {
      opts.mode = arg.slice('--mode='.length);
    } else if (arg === '--portable-node') {
      opts.portableNode = true;
    } else if (arg === '--use-exec-path') {
      opts.useExecPath = true;
    } else if (arg === '--write-root') {
      opts.writeRoot = true;
    }
  }
  return opts;
}

function resolveNodeCommand(opts) {
  // For portable package strategy, default to 'node' unless --use-exec-path is passed.
  // For machine-local setups (appdata/local), default to process.execPath so GUI hosts without user PATH never fail.
  const wantPortable = opts.strategy === 'package' ? !opts.useExecPath : opts.portableNode && !opts.useExecPath;
  if (wantPortable) {
    const check = spawnSync('node', ['-v'], { stdio: 'ignore', windowsHide: true });
    if (check.status === 0) return 'node';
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

  const bundleOut = resolve('server.mjs');
  const { sizeKb } = await buildBundle(bundleOut);

  const command = resolveNodeCommand(opts);
  const modeArgs = opts.mode === 'full' ? ['--mode=full'] : [];
  let args;
  let outPath;

  if (opts.strategy === 'package') {
    const bootstrap = buildPackageBootstrapCode();
    args = ['--input-type=module', '-e', bootstrap, ...(modeArgs.length ? ['--', ...modeArgs] : [])];
    outPath = resolve('cordis.patch.yml');
  } else if (opts.strategy === 'appdata') {
    const installedPath = getAppDataBundlePath();
    mkdirSync(dirname(installedPath), { recursive: true });
    copyFileSync(bundleOut, installedPath);
    args = [installedPath.replace(/\\/g, '/'), ...modeArgs];
    outPath = opts.writeRoot ? resolve('cordis.patch.yml') : resolve('.dsh-local/cordis.patch.yml');
  } else {
    args = [bundleOut.replace(/\\/g, '/'), ...modeArgs];
    outPath = opts.writeRoot ? resolve('cordis.patch.yml') : resolve('.dsh-local/cordis.patch.yml');
  }

  const templatePath = resolve('cordis.patch.template.yml');
  const template = readFileSync(templatePath, 'utf8');
  const rendered = template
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
      console.log(`Built standalone bundle: server.mjs (${sizeKb} KB)`);
      console.log(`Generated DSH patch:     ${outPath}`);
      console.log(`  strategy: ${opts.strategy} | mode: ${opts.mode} | command: ${command}`);
      console.log(`  args:     ${JSON.stringify(args)}`);
      if (opts.strategy !== 'package') {
        if (opts.writeRoot) {
          console.warn(
            'WARNING: Root cordis.patch.yml now contains machine-local paths. Do NOT commit it; run `npm run setup:dsh` to restore the portable patch.',
          );
        } else {
          console.log(
            'Next step: merge .dsh-local/cordis.patch.yml into ~/.dsh/profiles/<profile>/cordis.yml, or re-run with --write-root for temporary local DSH install.',
          );
        }
      }
    })
    .catch((err) => {
      console.error('[setup:dsh] failed:', err);
      process.exitCode = 1;
    });
}
