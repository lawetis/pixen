// Use a single MCPorter runtime so both calls share a stdio process.
import { createRuntime } from "mcporter";
import assert from "node:assert/strict";
import { resolve } from "node:path";
const command = resolve(
  process.platform === "win32" ? ".venv/Scripts/pixen.exe" : ".venv/bin/pixen",
);
const compact = process.argv.includes("--compact");
const app = await createRuntime({
  servers: [
    {
      name: "pixen",
      command: {
        kind: "stdio",
        command,
        args: [
          "mcp",
          "--allow-dir",
          resolve("examples"),
          ...(compact ? ["--compact"] : []),
        ],
        cwd: process.cwd(),
      },
    },
  ],
});
async function call(name, args) {
  const start = performance.now();
  const reply = await app.callTool("pixen", name, { args, timeoutMs: 45000 });
  assert.equal(reply.content.length, 1);
  assert.equal(reply.content[0].type, "text");
  assert(!reply.structuredContent);
  console.log(
    name,
    Math.round(performance.now() - start) + " ms",
    reply.content[0].text,
  );
  assert(!reply.isError);
  return JSON.parse(reply.content[0].text);
}
try {
  const start = performance.now();
  const tools = await app.listTools("pixen");
  console.log(
    "Discovery",
    Math.round(performance.now() - start) + " ms",
    tools.map((t) => t.name),
  );
  assert.deepEqual(tools.map((t) => t.name).sort(), [
    "pixen_extract",
    "pixen_region",
  ]);
  const result = await call("pixen_extract", {
    path: "terminal.png",
    question: "阻塞错误和端口是什么？",
  });
  const original = compact
    ? { region_id: result.ocr[0][0], text: result.ocr[0][2] }
    : result.evidence[0];
  assert.match(original.text, /EADDRINUSE.*:4173/);
  const check = await call("pixen_region", {
    image_id: result.image_id,
    region_id: original.region_id,
    reread: true,
  });
  if (compact) {
    assert.deepEqual(check.ocr, result.ocr);
    assert.equal(check.crop[0][0], original.region_id);
  } else {
    assert.deepEqual(check.evidence[0], original);
    assert.equal(check.evidence[1].source, "ocr_crop");
  }
} finally {
  await app.close();
}
