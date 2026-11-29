import { readFileSync, writeFileSync } from "node:fs";
import ts from "typescript";

const path = "wrangler.jsonc";
const { config, error } = ts.parseConfigFileTextToJson(path, readFileSync(path, "utf8"));
if (error) throw new Error(ts.flattenDiagnosticMessageText(error.messageText, "\n"));

const hosted = JSON.parse(readFileSync(".github/wrangler.production.json", "utf8"));
const database = config.d1_databases.find((entry: { binding: string }) => entry.binding === "DB");
if (!database) throw new Error("Missing Wrangler D1 binding DB");

// Custom routes disabled workers.dev implicitly before it was enabled for self-hosting.
delete config.workers_dev;
config.routes = hosted.routes;
Object.assign(config.vars, hosted.vars);
database.database_id = hosted.d1_database_id;
writeFileSync(path, JSON.stringify(config, null, 2) + "\n");
