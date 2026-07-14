import { execFileSync, spawnSync } from "node:child_process";

const npx = process.platform === "win32" ? "npx.cmd" : "npx";
const output = execFileSync(npx, ["supabase", "status", "--output", "json"], {
  cwd: new URL("../", import.meta.url),
  encoding: "utf8",
  stdio: ["ignore", "pipe", "pipe"],
});
const status = JSON.parse(output);

const required = ["API_URL", "PUBLISHABLE_KEY", "SERVICE_ROLE_KEY"];
for (const key of required) {
  if (typeof status[key] !== "string" || status[key].length === 0) {
    throw new Error(`Local Supabase ${key} is unavailable. Run npx supabase start first.`);
  }
}

const result = spawnSync(npx, ["playwright", "test", ...process.argv.slice(2)], {
  cwd: new URL("../", import.meta.url),
  stdio: "inherit",
  env: {
    ...process.env,
    E2E_SUPABASE_URL: status.API_URL,
    E2E_SUPABASE_PUBLISHABLE_KEY: status.PUBLISHABLE_KEY,
    E2E_SUPABASE_SERVICE_ROLE_KEY: status.SERVICE_ROLE_KEY,
  },
});

if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
