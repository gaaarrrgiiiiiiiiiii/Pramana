import { writeFileSync } from "node:fs";

const release = {
  revision: process.env.PRAMANA_REVISION || process.env.RENDER_GIT_COMMIT || "local",
  apiOrigin: (process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000").replace(/\/$/, ""),
};

writeFileSync(new URL("./out/release.json", import.meta.url), JSON.stringify(release) + "\n");
