const { spawnSync } = require("node:child_process");
const { existsSync } = require("node:fs");
const path = require("node:path");

const androidDir = path.resolve(__dirname, "..", "android");

if (!existsSync(androidDir)) {
  console.error(
    "Android project is missing. Run `npx expo prebuild --platform android --no-install` first.",
  );
  process.exit(1);
}

const wrapper = process.platform === "win32" ? "gradlew.bat" : "./gradlew";
const result = spawnSync(wrapper, ["assembleRelease"], {
  cwd: androidDir,
  shell: process.platform === "win32",
  stdio: "inherit",
});

if (result.error) {
  console.error(`Could not run Gradle: ${result.error.message}`);
  process.exitCode = 1;
} else {
  process.exitCode = result.status === null ? 1 : result.status;
}
