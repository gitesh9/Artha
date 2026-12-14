// node e2e/local/run.mjs <measure|offline|imports|advice|messages> [--skip-build] [--label=name]
import { execSync } from "node:child_process";
import { startServer } from "./server.mjs";

const [task, ...flags] = process.argv.slice(2);
const CHECKS = {
  offline: ["./offline.mjs", "checkOffline"],
  imports: ["./imports.mjs", "checkImports"],
  advice: ["./advice.mjs", "checkAdvice"],
  messages: ["./messages.mjs", "checkMessages"],
  security: ["./security.mjs", "checkSecurity"],
  load: ["./load.mjs", "checkLoad"],
  paging: ["./paging.mjs", "checkPaging"],
  visual: ["./visual.mjs", "checkVisual"],
};
if (task !== "measure" && !CHECKS[task])
  throw new Error(`Choose: measure, ${Object.keys(CHECKS).join(", ")}`);

if (!flags.includes("--skip-build")) {
  // Leaves a test build in dist/. Deploys always rebuild, so it is never published.
  execSync("npm run build", { stdio: "inherit", env: { ...process.env, ARTHA_TEST_BUILD: "1" } });
}
const stop = await startServer();
let ok = true;
try {
  if (task === "measure") {
    const label = flags.find((flag) => flag.startsWith("--label="))?.slice(8) ?? "latest";
    await (await import("./measure.mjs")).measure(label);
  } else {
    const [file, name] = CHECKS[task];
    ok = await (await import(file))[name](flags);
  }
} finally {
  stop();
}
process.exit(ok ? 0 : 1);
