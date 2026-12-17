const platforms: readonly string[] = ["darwin", "linux", "win32"];
const architectures: readonly string[] = ["arm64", "x64"];

const requestedValue = (argv: readonly string[], name: string, options: readonly string[], fallback: string) => {
  const value = argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
  if (!options.includes(value)) throw new Error(`Unsupported ${name} "${value}"; use one of ${options.join(", ")}.`);
  return value;
};

export const resolveBuildPlatform = (argv: readonly string[], fallback: string) =>
  requestedValue(argv, "platform", platforms, fallback);

export const resolveBuildArchitecture = (argv: readonly string[], fallback: string) =>
  requestedValue(argv, "arch", architectures, fallback);
