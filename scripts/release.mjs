#!/usr/bin/env node
// CI 自包含发布脚本：读取 buddy-kit.config.json，生成三家 plugin 包。
// 不依赖 buddy-kit 仓库——CI 里只 checkout 本项目即可。
// 产物：dist/plugin/<target>/

import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const cfg = JSON.parse(fs.readFileSync(path.join(root, "buddy-kit.config.json"), "utf8"));
const outRoot = path.resolve(root, "dist", "plugin");

const TARGETS = {
  workbuddy: { manifestDir: ".codebuddy-plugin", skillPath: "skills" },
  "claude-code": { manifestDir: ".claude-plugin", skillPath: "skills" },
  cursor: { manifestDir: ".cursor-plugin", skillPath: "skills" },
  "agent-plugin": { manifestDir: "", skillPath: "skills" },
};

const SCENARIO_TEMPLATES = ["INDEX.md", "README.md"];

function copyDir(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, e.name);
    const d = path.join(dst, e.name);
    if (e.isDirectory()) copyDir(s, d);
    else if (e.isFile()) {
      fs.mkdirSync(path.dirname(d), { recursive: true });
      fs.copyFileSync(s, d);
    }
  }
}

// 去掉锚点标记（base 里理论上没有，但保留处理以防万一）
function stripAnchors(text) {
  return text
    .replace(/<!--\s*@overlay:[^\n]*-->\s*/g, "")
    .replace(/<!--\s*\/overlay\s*-->\s*/g, "");
}

function buildOne(target) {
  const spec = TARGETS[target];
  const outDir = path.join(outRoot, target);
  if (fs.existsSync(outDir)) fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });

  const skillName = cfg.playbook.skill;
  const skillDir = path.join(outDir, spec.skillPath, skillName);
  const baseDir = path.resolve(root, cfg.playbook.base);

  fs.mkdirSync(skillDir, { recursive: true });
  const skillMd = path.join(baseDir, "SKILL.md");
  if (!fs.existsSync(skillMd)) throw new Error(`找不到 ${skillMd}`);
  fs.writeFileSync(path.join(skillDir, "SKILL.md"), stripAnchors(fs.readFileSync(skillMd, "utf8")), "utf8");

  // references/ 等配套文件（排除 scenarios）
  for (const e of fs.readdirSync(baseDir, { withFileTypes: true })) {
    if (e.name === "SKILL.md" || e.name === "scenarios") continue;
    const s = path.join(baseDir, e.name);
    const d = path.join(skillDir, e.name);
    if (e.isDirectory()) copyDir(s, d);
    else if (e.isFile()) fs.copyFileSync(s, d);
  }

  // 场景模板（只白名单，用户私有场景不进包）
  const outScen = path.join(skillDir, "scenarios");
  fs.mkdirSync(outScen, { recursive: true });
  const baseScen = path.join(baseDir, "scenarios");
  for (const name of SCENARIO_TEMPLATES) {
    const s = path.join(baseScen, name);
    const d = path.join(outScen, name);
    if (fs.existsSync(s)) fs.copyFileSync(s, d);
    else if (name === "INDEX.md") {
      fs.writeFileSync(
        d,
        "# 本地场景索引\n\n| 触发条件 | 场景文件 | 说明 |\n|---|---|---|\n| （示例） | `example.md` | 换成你自己的场景 |\n",
        "utf8"
      );
    } else {
      fs.writeFileSync(d, "# 场景目录\n\n放你自己的场景文件。SKILL.md 是通用说明书，不要改。\n", "utf8");
    }
  }

  // CLI bundle → bin/（CI 里 npm run bundle 已生成）
  if (cfg.cli?.bundle) {
    const bundle = path.resolve(root, cfg.cli.bundle);
    if (!fs.existsSync(bundle)) throw new Error(`找不到 CLI bundle：${bundle}，先运行 npm run bundle`);
    const binDir = path.join(outDir, "bin");
    fs.mkdirSync(binDir, { recursive: true });
    fs.copyFileSync(bundle, path.join(binDir, cfg.cli.bin));
    fs.chmodSync(path.join(binDir, cfg.cli.bin), 0o755);
    fs.writeFileSync(
      path.join(binDir, `${cfg.cli.bin}.cmd`),
      `@echo off\r\nnode "%~dp0${cfg.cli.bin}" %*\r\n`,
      "utf8"
    );
  }

  // plugin.json
  const manifest = {
    name: cfg.name,
    version: cfg.version_string ?? "0.1.0",
    description: cfg.description ?? "",
    skills: [`./${spec.skillPath}`],
  };
  if (target === "agent-plugin") {
    manifest.$schema = "https://agentplugins.dev/schema/plugin.json";
  }
  const md = spec.manifestDir ? path.join(outDir, spec.manifestDir) : outDir;
  fs.mkdirSync(md, { recursive: true });
  fs.writeFileSync(path.join(md, "plugin.json"), JSON.stringify(manifest, null, 2) + "\n", "utf8");
  fs.writeFileSync(
    path.join(md, "marketplace.json"),
    JSON.stringify(
      {
        name: `${cfg.name}-marketplace`,
        description: `${cfg.name} plugin marketplace`,
        plugins: [
          { name: cfg.name, version: cfg.version_string ?? "0.1.0", description: cfg.description ?? "", source: "./" },
        ],
      },
      null,
      2
    ) + "\n",
    "utf8"
  );

  fs.writeFileSync(
    path.join(outDir, "README.md"),
    `# ${cfg.name}\n\n${cfg.description ?? ""}\n\nCLI ${cfg.cli?.bin ?? "(none)"} 随包分发于 bin/，插件启用后直接可用。\n`,
    "utf8"
  );

  return outDir;
}

const targets = cfg.targets ?? ["workbuddy", "claude-code", "cursor"];
const made = targets.map((t) => {
  if (!(t in TARGETS)) throw new Error(`未知 target：${t}`);
  return `${t} -> ${buildOne(t)}`;
});
console.log(made.join("\n"));
