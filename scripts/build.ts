import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { basename, dirname, resolve } from 'node:path';

interface BuildTarget {
  readonly entry: string;
  readonly outfile: string;
  readonly target: 'browser' | 'node';
  readonly format: 'iife' | 'esm';
  readonly minify: boolean;
}

const REQUIRED_TARGETS: readonly BuildTarget[] = [
  {
    entry: 'src/panel.ts',
    outfile: 'panel/main.js',
    target: 'browser',
    format: 'iife',
    minify: true,
  },
  {
    entry: 'src/page.ts',
    outfile: 'panel/page.js',
    target: 'browser',
    format: 'iife',
    minify: true,
  },
];

const OPTIONAL_TARGETS: readonly BuildTarget[] = [
  {
    entry: 'src/service/main.ts',
    outfile: 'service/main.js',
    target: 'node',
    format: 'esm',
    minify: false,
  },
  {
    entry: 'src/plugin/index.ts',
    outfile: 'plugin/index.js',
    target: 'node',
    format: 'esm',
    minify: false,
  },
];

async function bundleTarget(spec: BuildTarget): Promise<void> {
  const entryPath = resolve(spec.entry);
  const outPath = resolve(spec.outfile);
  const outDir = dirname(outPath);
  const outName = basename(outPath);

  await mkdir(outDir, { recursive: true });

  const result = await Bun.build({
    entrypoints: [entryPath],
    outdir: outDir,
    naming: outName,
    target: spec.target,
    format: spec.format,
    minify: spec.minify,
    sourcemap: 'none',
  });

  if (!result.success) {
    const details = result.logs.map((log) => log.message).join('\n');
    throw new Error(`Build failed for ${spec.entry}:\n${details}`);
  }

  console.log(`Built ${spec.entry} -> ${spec.outfile}`);
}

async function run(): Promise<void> {
  for (const target of REQUIRED_TARGETS) {
    if (!existsSync(resolve(target.entry))) {
      throw new Error(`Missing required entrypoint: ${target.entry}`);
    }
    await bundleTarget(target);
  }

  for (const target of OPTIONAL_TARGETS) {
    if (existsSync(resolve(target.entry))) {
      await bundleTarget(target);
    }
  }
}

await run();
