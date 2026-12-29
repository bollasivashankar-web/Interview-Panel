import { preview } from "vite";
import { promisify } from "node:util";
import { execFile } from "node:child_process";
import { resolve } from "node:path";

const server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
try {
  for (const scenario of ["candidate", "candidate:lost", "candidate:duplicate", "results", "glass"]) {
    const [suite, failure = ""] = scenario.split(":");
    console.log(scenario);
    const { stdout } = await promisify(execFile)(process.execPath, [`../tests/${suite}.browser.cjs`], {
      env: {
        ...process.env,
        ANSWER_FAILURE: failure,
        NODE_PATH: resolve("node_modules"),
        CANDIDATE_TEST_URL: server.resolvedUrls.local[0].replace(/\/$/, ""),
      },
    });
    console.log(stdout);
  }
} finally {
  await server.close();
}
