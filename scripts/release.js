import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline/promises";

const THEMES_ROOT = path.resolve("themes");

function printUsage() {
  const available = fs.existsSync(THEMES_ROOT)
    ? fs
        .readdirSync(THEMES_ROOT, { withFileTypes: true })
        .filter((d) => d.isDirectory())
        .map((d) => d.name)
    : [];

  console.log(`用法: pnpm release <主题名> [patch|minor|major|<版本号>] [选项]

选项:
  --dry-run    仅预览操作，不修改文件或执行 git 写入
  --no-push    仅在本地提交并打 tag，不推送到远端
  -y, --yes    跳过确认提示

示例:
  pnpm release Panopticon-Psi            使用当前 meta.json 版本打 tag 并发布
  pnpm release Panopticon-Psi patch      递增修订号并发布
  pnpm release Panopticon-Psi 1.1.0      指定版本号并发布

当前可用主题: ${available.length > 0 ? available.join(", ") : "(无)"}`);
}

function runGit(args, options = {}) {
  const result = execFileSync("git", args, {
    encoding: "utf-8",
    stdio: options.stdio || "pipe",
  });
  return typeof result === "string" ? result.trim() : "";
}

function bumpSemver(current, type) {
  const match = current.match(/^(\d+)\.(\d+)\.(\d+)/);
  if (!match) {
    throw new Error(`无法解析当前版本号 "${current}"，请手动指定目标版本号`);
  }
  let [, major, minor, patch] = match.map(Number);
  if (type === "major") {
    major += 1;
    minor = 0;
    patch = 0;
  } else if (type === "minor") {
    minor += 1;
    patch = 0;
  } else if (type === "patch") {
    patch += 1;
  }
  return `${major}.${minor}.${patch}`;
}

async function confirm(question) {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  try {
    const answer = await rl.question(`${question} (y/N) `);
    return /^y(es)?$/i.test(answer.trim());
  } finally {
    rl.close();
  }
}

async function main() {
  const rawArgs = process.argv.slice(2);
  const flags = new Set(rawArgs.filter((a) => a.startsWith("-")));
  const positional = rawArgs.filter((a) => !a.startsWith("-"));

  if (flags.has("-h") || flags.has("--help") || positional.length === 0) {
    printUsage();
    process.exit(positional.length === 0 && !flags.has("-h") && !flags.has("--help") ? 1 : 0);
  }

  const isDryRun = flags.has("--dry-run");
  const noPush = flags.has("--no-push");
  const autoYes = flags.has("-y") || flags.has("--yes");

  const themeName = positional[0];
  const versionArg = positional[1];

  const themeDir = path.join(THEMES_ROOT, themeName);
  const metaPath = path.join(themeDir, "meta.json");

  if (!fs.existsSync(metaPath)) {
    console.error(`[ERROR] 未找到主题元数据: ${path.relative(process.cwd(), metaPath)}`);
    process.exit(1);
  }

  const meta = JSON.parse(fs.readFileSync(metaPath, "utf-8"));
  const currentVersion = meta.version;
  if (!currentVersion) {
    console.error(`[ERROR] ${metaPath} 中缺少 version 字段`);
    process.exit(1);
  }

  let targetVersion = currentVersion;
  if (versionArg) {
    if (["patch", "minor", "major"].includes(versionArg)) {
      targetVersion = bumpSemver(currentVersion, versionArg);
    } else if (/^\d+\.\d+\.\d+(-[\w.]+)?$/.test(versionArg)) {
      targetVersion = versionArg;
    } else {
      console.error(`[ERROR] 无效的版本参数: ${versionArg}`);
      process.exit(1);
    }
  }

  const tagName = `${themeName}@${targetVersion}`;

  // 检查本地是否已存在同名 tag
  const existingLocalTag = runGit(["tag", "-l", tagName]);
  if (existingLocalTag === tagName) {
    console.error(`[ERROR] 本地已存在 tag: ${tagName}`);
    process.exit(1);
  }

  // 检查工作区状态
  const gitStatus = runGit(["status", "--porcelain"]);
  if (gitStatus) {
    console.warn("[WARN] 当前工作区存在未提交的变更:");
    console.warn(gitStatus);
    if (!isDryRun && !autoYes) {
      const ok = await confirm("是否继续发布?");
      if (!ok) {
        console.log("已取消发布。");
        process.exit(0);
      }
    }
  }

  console.log(`\n发布计划:`);
  console.log(`  主题: ${themeName}`);
  console.log(`  版本: ${currentVersion}${targetVersion !== currentVersion ? ` -> ${targetVersion}` : ""}`);
  console.log(`  Tag:  ${tagName}`);
  console.log(`  推送: ${noPush ? "否 (--no-push)" : "是 (origin)"}\n`);

  if (isDryRun) {
    console.log("[DRY-RUN] 演习模式结束，未执行任何写入。");
    return;
  }

  // 1. 如有版本变更，更新 meta.json
  let committedBump = false;
  if (targetVersion !== currentVersion) {
    meta.version = targetVersion;
    fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2) + "\n", "utf-8");
    console.log(`[OK] 已更新 ${path.relative(process.cwd(), metaPath)} -> ${targetVersion}`);
  }

  // 2. 本地构建预检，确保没有编译错误
  console.log(`[BUILD] 正在预检构建 themes/${themeName} ...`);
  const buildResult = spawnSync(
    process.execPath,
    [path.resolve("scripts/build.js"), `themes/${themeName}`],
    { stdio: "inherit" },
  );
  if (buildResult.status !== 0) {
    console.error("[ERROR] 本地构建失败，已中止打 tag。");
    process.exit(1);
  }

  // 3. 提交 meta.json 变更（如果有）
  if (targetVersion !== currentVersion) {
    runGit(["add", metaPath], { stdio: "inherit" });
    runGit(["commit", "-m", `chore(${themeName}): release ${targetVersion}`], {
      stdio: "inherit",
    });
    committedBump = true;
  }

  // 4. 创建附注 tag
  runGit(["tag", "-a", tagName, "-m", `Release ${themeName} ${targetVersion}`], {
    stdio: "inherit",
  });
  console.log(`[OK] 已创建 tag: ${tagName}`);

  // 5. 推送到远端
  if (!noPush) {
    if (!autoYes) {
      const ok = await confirm(`确认推送 ${committedBump ? "提交与 " : ""}tag (${tagName}) 到 origin 吗?`);
      if (!ok) {
        console.log(`已保留本地 tag (${tagName})，你可以稍后手动执行: git push origin ${tagName}`);
        return;
      }
    }

    if (committedBump) {
      runGit(["push", "origin", "HEAD"], { stdio: "inherit" });
    }
    runGit(["push", "origin", tagName], { stdio: "inherit" });
    console.log(`[OK] 已推送 ${tagName} 到 origin，GitHub Actions 将自动创建 Release。`);
  }
}

main().catch((err) => {
  console.error(`[ERROR] ${err.message}`);
  process.exit(1);
});
