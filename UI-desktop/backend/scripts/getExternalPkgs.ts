import pkg from '../package.json';

export const getExternalPkgs = () => {
  const { platform } = process;
  const macOnlyPkgs = new Set(['@computer-use/node-mac-permissions']);
  const dependencies = Object.keys(pkg.dependencies).filter(
    (dependency) => platform === 'darwin' || !macOnlyPkgs.has(dependency),
  );

  return [
    ...dependencies,
    ...(platform === 'darwin'
      ? ['@computer-use/libnut-darwin']
      : platform === 'win32'
          ? ['@computer-use/libnut-win32']
        : platform === 'linux'
          ? ['@computer-use/libnut-linux']
          : []),
  ];
};
