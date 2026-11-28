import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { loadConfig } from "../../src/config/config";
import { ConfigError } from "../../src/errors";

const tempDirs: string[] = [];

function tempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jirab-config-"));
  tempDirs.push(dir);
  return dir;
}

function load(env: NodeJS.ProcessEnv, cwd = tempDir()) {
  return loadConfig({}, { env, cwd, homeDir: cwd, platform: "linux" });
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("loadConfig", () => {
  test("resolves token auth and defaults from the environment", () => {
    const config = load({
      JIRAB_BASE_URL: "http://jira.example.com:8080/",
      JIRAB_TOKEN: "secret-token",
    });

    expect(config.baseUrl).toBe("http://jira.example.com:8080");
    expect(config.auth).toEqual({ kind: "token", token: "secret-token" });
    expect(config.defaultFields).toContain("summary");
    expect(config.guard.defaultLimit).toBe(20);
    expect(config.guard.maxLimit).toBe(100);
    expect(config.guard.defaultWorklogLimit).toBe(50);
    expect(config.guard.maxWorklogLimit).toBe(100);
    expect(config.guard.requestTimeoutMs).toBe(30000);
    expect(config.configPath).toBeNull();
  });

  test("accepts the legacy JIRA_* variables", () => {
    const config = load({
      JIRA_BASE_URL: "http://jira.test",
      JIRA_USERNAME: "alice",
      JIRA_PASSWORD: "p@ss",
    });

    expect(config.auth).toEqual({ kind: "basic", username: "alice", password: "p@ss" });
  });

  test("strips quotes left by cmd set VAR=\"value\"", () => {
    const config = load({
      JIRAB_BASE_URL: '"http://jira.test"',
      JIRAB_TOKEN: '"token"',
    });

    expect(config.baseUrl).toBe("http://jira.test");
    expect(config.auth).toEqual({ kind: "token", token: "token" });
  });

  test("prefers the token when both auth styles are present", () => {
    const config = load({
      JIRAB_BASE_URL: "http://jira.test",
      JIRAB_TOKEN: "token",
      JIRAB_USERNAME: "alice",
      JIRAB_PASSWORD: "pass",
    });

    expect(config.auth.kind).toBe("token");
  });

  test("reads a flat config file and looks up tokenEnv", () => {
    const dir = tempDir();
    fs.writeFileSync(
      path.join(dir, "jirab.config.json"),
      JSON.stringify({
        baseUrl: "http://jira.test",
        tokenEnv: "MY_JIRA_TOKEN",
        guard: { defaultLimit: 5, maxLimit: 8, maxAttachmentBytes: 1024 },
        output: { format: "json", maxColWidth: 40 },
      }),
      "utf8"
    );

    const config = load({ MY_JIRA_TOKEN: "from-env" }, dir);

    expect(config.configPath).toBe(path.join(dir, "jirab.config.json"));
    expect(config.auth).toEqual({ kind: "token", token: "from-env" });
    expect(config.guard.defaultLimit).toBe(5);
    expect(config.guard.maxLimit).toBe(8);
    expect(config.guard.maxAttachmentBytes).toBe(1024);
    expect(config.output.format).toBe("json");
    expect(config.output.maxColWidth).toBe(40);
  });

  test("rejects a config file that still uses profiles", () => {
    const dir = tempDir();
    fs.writeFileSync(
      path.join(dir, "jirab.config.json"),
      JSON.stringify({ profiles: { dev: { baseUrl: "http://jira.test" } } }),
      "utf8"
    );

    expect(() => load({ JIRAB_TOKEN: "t" }, dir)).toThrow(/profiles/);
  });

  test("reports a missing passwordEnv variable", () => {
    const dir = tempDir();
    fs.writeFileSync(
      path.join(dir, "jirab.config.json"),
      JSON.stringify({
        baseUrl: "http://jira.test",
        username: "alice",
        passwordEnv: "MISSING_SECRET",
      }),
      "utf8"
    );

    expect(() => load({}, dir)).toThrow(/MISSING_SECRET/);
  });

  test("falls back to ~/.zcode/cli/config.json", () => {
    const dir = tempDir();
    fs.mkdirSync(path.join(dir, ".zcode", "cli"), { recursive: true });
    fs.writeFileSync(
      path.join(dir, ".zcode", "cli", "config.json"),
      JSON.stringify({
        mcp: {
          servers: {
            jira: {
              env: {
                JIRA_BASE_URL: "http://zcode-jira.test",
                JIRA_TOKEN: '"zcode-token"',
              },
            },
          },
        },
      }),
      "utf8"
    );

    const config = load({}, dir);

    expect(config.baseUrl).toBe("http://zcode-jira.test");
    expect(config.auth).toEqual({ kind: "token", token: "zcode-token" });
  });

  test("falls back to the dock app config for Jira credentials", () => {
    const dir = tempDir();
    const roaming = path.join(dir, "AppData", "Roaming");
    fs.mkdirSync(path.join(roaming, "dock"), { recursive: true });
    fs.writeFileSync(
      path.join(roaming, "dock", "config.json"),
      JSON.stringify({
        apps: [
          { name: "DB", group: "MCP", env: { MYSQL_HOST: "x" } },
          {
            name: "Jira",
            group: "MCP",
            cwd: "D:\\workspace\\tools\\jira",
            env: {
              JIRA_BASE_URL: "http://dock-jira.test",
              JIRA_USERNAME: "dockuser",
              JIRA_PASSWORD: "dockpass",
              GATEWAY_HTTP_PORT: "36002",
            },
          },
        ],
      }),
      "utf8"
    );

    const config = loadConfig(
      {},
      { env: { APPDATA: roaming }, cwd: dir, homeDir: dir, platform: "win32" }
    );

    expect(config.baseUrl).toBe("http://dock-jira.test");
    expect(config.auth).toEqual({ kind: "basic", username: "dockuser", password: "dockpass" });
    expect(config.authSource).toBe("dock");
  });

  test("prefers explicit environment credentials over the dock config", () => {
    const dir = tempDir();
    const roaming = path.join(dir, "AppData", "Roaming");
    fs.mkdirSync(path.join(roaming, "dock"), { recursive: true });
    fs.writeFileSync(
      path.join(roaming, "dock", "config.json"),
      JSON.stringify({
        apps: [
          {
            name: "Jira",
            group: "MCP",
            env: {
              JIRA_BASE_URL: "http://dock-jira.test",
              JIRA_USERNAME: "dockuser",
              JIRA_PASSWORD: "dockpass",
            },
          },
        ],
      }),
      "utf8"
    );

    const config = loadConfig(
      {},
      {
        env: { APPDATA: roaming, JIRAB_TOKEN: "env-token" },
        cwd: dir,
        homeDir: dir,
        platform: "win32",
      }
    );

    expect(config.auth).toEqual({ kind: "token", token: "env-token" });
    expect(config.authSource).toBe("env");
  });

  test("requires a base URL", () => {
    expect(() => load({ JIRAB_TOKEN: "t" })).toThrow(/base URL/i);
  });

  test("requires credentials", () => {
    expect(() => load({ JIRAB_BASE_URL: "http://jira.test" })).toThrow(ConfigError);
    expect(() => load({ JIRAB_BASE_URL: "http://jira.test" })).toThrow(/credentials/i);
  });

  test("rejects non-http base URLs", () => {
    expect(() => load({ JIRAB_BASE_URL: "ftp://jira.test", JIRAB_TOKEN: "t" })).toThrow(
      /http or https/
    );
  });

  test("rejects a maxLimit below defaultLimit", () => {
    expect(() =>
      load({
        JIRAB_BASE_URL: "http://jira.test",
        JIRAB_TOKEN: "t",
        JIRAB_DEFAULT_LIMIT: "50",
        JIRAB_MAX_LIMIT: "10",
      })
    ).toThrow(/maxLimit/);
  });

  test("rejects a maxWorklogLimit below defaultWorklogLimit", () => {
    expect(() =>
      load({
        JIRAB_BASE_URL: "http://jira.test",
        JIRAB_TOKEN: "t",
        JIRAB_DEFAULT_WORKLOG_LIMIT: "50",
        JIRAB_MAX_WORKLOG_LIMIT: "10",
      })
    ).toThrow(/maxWorklogLimit/);
  });
});
