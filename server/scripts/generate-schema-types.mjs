import { mkdir, readdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { compileFromFile } from "json-schema-to-typescript";

const serverRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const projectRoot = resolve(serverRoot, "..");
const targets = [
  { source: join(projectRoot, "schemas", "v1"), output: join(serverRoot, "src", "generated", "core") },
  { source: join(projectRoot, "ai-services", "v1"), output: join(serverRoot, "src", "generated", "ai-services") },
];

for (const target of targets) {
  await mkdir(target.output, { recursive: true });
  const files = (await readdir(target.source))
    .filter((file) => file.endsWith(".schema.json") && file !== "bundle.schema.json")
    .sort();

  for (const file of files) {
    const input = join(target.source, file);
    const output = join(target.output, file.replace(/\.schema\.json$/, ".generated.ts"));
    const source = await compileFromFile(input, {
      cwd: target.source,
      bannerComment: "/* Generated from the canonical Human Atlas JSON Schema. Do not edit by hand. */",
      style: { singleQuote: false, semi: true, tabWidth: 2, trailingComma: "all" },
      unreachableDefinitions: true,
    });
    await writeFile(output, source, "utf8");
  }
}

console.log("Generated core and AI-service TypeScript contracts in src/generated/.");
