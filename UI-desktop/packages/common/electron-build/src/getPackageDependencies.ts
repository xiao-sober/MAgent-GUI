/**
 * The following code is modified based on
 * https://github.com/timfish/forge-externals-plugin/blob/master/index.js
 *
 * MIT License
 * Copyright (c) 2021 Tim Fish
 * https://github.com/timfish/forge-externals-plugin/blob/master/LICENSE
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { findUpSync } from './findUp';

type PackageJson = {
  cpu?: string[];
  dependencies?: Record<string, string>;
  name?: string;
  optionalDependencies?: Record<string, string>;
  os?: string[];
};

export const getModuleRoot = (cwd: string, pkgName: string): string => {
  const paths = [cwd || process.cwd()];
  const candidates = [`${pkgName}/package.json`, `${pkgName}/package`, pkgName];
  let moduleEntryPath = '';

  for (const candidate of candidates) {
    try {
      moduleEntryPath = dirname(
        require.resolve(candidate, {
          paths,
        }),
      );
      break;
    } catch {
      continue;
    }
  }

  if (!moduleEntryPath) {
    throw new Error(`Failed to resolve module root for ${pkgName}`);
  }

  let pkgPath = findUpSync('package.json', {
    cwd: moduleEntryPath,
  });

  if (!pkgPath) {
    return '';
  }

  let currentDir = dirname(pkgPath);
  let isMatched = false;

  while (pkgPath && !isMatched) {
    try {
      const pkg = require(pkgPath);
      if (pkg.name === pkgName) {
        isMatched = true;
        break;
      }

      currentDir = dirname(currentDir);
      pkgPath = findUpSync('package.json', {
        cwd: currentDir,
      });
    } catch (err) {
      console.warn('Failed to read package.json:', err);
      break;
    }
  }

  if (!isMatched || !pkgPath) {
    return '';
  }

  const moduleRoot = dirname(pkgPath);
  return moduleRoot;
};

const readPackageJson = (moduleRoot: string): PackageJson =>
  JSON.parse(readFileSync(join(moduleRoot, 'package.json'), 'utf8'));

const isSupportedOnCurrentTarget = (
  constraints: string[] | undefined,
  currentValue: string,
) => {
  if (!constraints?.length) {
    return true;
  }

  const include = constraints.filter((value) => !value.startsWith('!'));
  const exclude = constraints
    .filter((value) => value.startsWith('!'))
    .map((value) => value.slice(1));

  if (exclude.includes(currentValue)) {
    return false;
  }

  return include.length === 0 || include.includes(currentValue);
};

const isPackageCompatible = (pkg: PackageJson) =>
  isSupportedOnCurrentTarget(pkg.os, process.platform) &&
  isSupportedOnCurrentTarget(pkg.cpu, process.arch);

const resolveModuleRoot = (
  cwd: string,
  pkgName: string,
  optional: boolean,
): string => {
  try {
    return getModuleRoot(cwd, pkgName);
  } catch (error) {
    if (!optional) {
      console.warn('Failed to resolve package root:', pkgName, error);
    }
    return '';
  }
};

export function getExternalPkgsDependencies(
  pkgNames: string[],
  cwd: string = process.cwd(),
): {
  name: string;
  path: string;
}[] {
  const dependenciesMap = new Map<string, { name: string; path: string }>();
  const visited = new Set<string>();
  const pending = pkgNames.map((name) => ({
    cwd,
    name,
    optional: false,
  }));

  while (pending.length > 0) {
    const current = pending.pop()!;

    if (visited.has(current.name)) {
      continue;
    }

    visited.add(current.name);

    const moduleRoot = resolveModuleRoot(
      current.cwd,
      current.name,
      current.optional,
    );

    if (!moduleRoot) {
      continue;
    }

    const pkg = readPackageJson(moduleRoot);

    if (!isPackageCompatible(pkg)) {
      continue;
    }

    dependenciesMap.set(current.name, {
      name: current.name,
      path: moduleRoot,
    });

    Object.keys(pkg.dependencies ?? {}).forEach((dependency) => {
      pending.push({
        cwd: moduleRoot,
        name: dependency,
        optional: false,
      });
    });

    Object.keys(pkg.optionalDependencies ?? {}).forEach((dependency) => {
      pending.push({
        cwd: moduleRoot,
        name: dependency,
        optional: true,
      });
    });
  }

  return [...dependenciesMap.values()];
}
