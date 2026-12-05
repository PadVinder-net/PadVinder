export function localName(hostName: string): string {
  const name = hostName.toLowerCase();
  return name.endsWith(".local") ? name : `${name}.local`;
}

type DevHttpsEnvInput = {
  localName: string;
  addresses: string[];
  mobilePort: string | undefined;
  portalPort: string | undefined;
};

function requirePort(name: string, value: string | undefined): string {
  if (value === undefined || !/^\d+$/.test(value)) {
    throw new Error(
      `${name} is missing or not a number. Run scripts/setup-workspace.sh to create .env.`,
    );
  }
  return value;
}

export function devHttpsEnv(
  input: DevHttpsEnvInput,
): Record<
  "DEV_HTTPS" | "DEV_HTTPS_HOSTS" | "ALLOWED_ORIGINS" | "PUBLIC_ORIGIN" | "LOGIN_RATE_LIMITS",
  string
> {
  const mobilePort = requirePort("MOBILE_PORT", input.mobilePort);
  const portalPort = requirePort("PORTAL_PORT", input.portalPort);
  const hosts = [...new Set(["localhost", input.localName, ...input.addresses])];
  return {
    DEV_HTTPS: "1",
    DEV_HTTPS_HOSTS: hosts.join(","),
    ALLOWED_ORIGINS: hosts
      .flatMap((host) => [`https://${host}:${mobilePort}`, `https://${host}:${portalPort}`])
      .join(","),
    PUBLIC_ORIGIN: `https://${input.localName}:${mobilePort}`,
    LOGIN_RATE_LIMITS: "on",
  };
}
