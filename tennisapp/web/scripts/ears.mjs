/**
 * Puts the open-source listening model in public/ears so the app serves it from its own origin:
 * no key, no third party, and speech never leaves the phone. Git-ignored; run by dev and build.
 *
 * The packages are fetched as pinned, checksum-verified tarballs rather than installed, because
 * their dist files are already bundled and their dependency trees are not needed.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, copyFileSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const PACKAGES = [
  {
    // Moonshine Tiny (MIT), about 28 MB.
    spec: "@moonshine-ai/moonshine-js@0.1.29",
    integrity: "sha512-Gx1B3mJcbM68ihSy/LyJEuEkGq7sYMqTb04zNdcIeidU0URVlSmXP0GyiQOTTAqDZQXlIC7k+bky+FdXk0UPlg==",
    files: {
      "dist/moonshine.min.js": "moonshine.min.js",
      "dist/model/tiny/quantized/encoder_model.onnx": "model/tiny/quantized/encoder_model.onnx",
      "dist/model/tiny/quantized/decoder_model_merged.onnx": "model/tiny/quantized/decoder_model_merged.onnx",
    },
  },
  {
    // ONNX Runtime Web (MIT), about 22 MB. The version has to match the one Moonshine was built with.
    spec: "onnxruntime-web@1.22.0",
    integrity: "sha512-Ud/+EBo6mhuaQWt/OjaOk0iNWjXqJoeeMFr6xQEERZdIZH2OWpGzuujz7lfuOBjUa6TEE/sc4nb7Da5dNL34fg==",
    files: {
      "dist/ort-wasm-simd-threaded.jsep.mjs": "ort-wasm-simd-threaded.jsep.mjs",
      "dist/ort-wasm-simd-threaded.jsep.wasm": "ort-wasm-simd-threaded.jsep.wasm",
    },
  },
];

const web = join(dirname(fileURLToPath(import.meta.url)), "..");
const { version, files: wanted } = JSON.parse(readFileSync(join(web, "src/talk/ears-files.json"), "utf8"));
const out = join(web, "public", "ears", version);
// The stamp says exactly which packages the files came from, so a changed pin is never skipped.
const stamp = PACKAGES.map((p) => `${p.spec} ${p.integrity}`).join("\n");
const have = existsSync(join(out, "STAMP")) && readFileSync(join(out, "STAMP"), "utf8") === stamp;
if (have && wanted.every((f) => existsSync(join(out, f)))) process.exit(0);
rmSync(join(web, "public", "ears"), { recursive: true, force: true });

for (const { spec, integrity, files } of PACKAGES) {
  const tmp = mkdtempSync(join(tmpdir(), "rally-ears-"));
  try {
    const name = execFileSync("npm", ["pack", spec, "--silent"], { cwd: tmp, encoding: "utf8" }).trim().split("\n").pop();
    const got = "sha512-" + createHash("sha512").update(readFileSync(join(tmp, name))).digest("base64");
    if (got !== integrity) throw new Error(`${spec}: checksum mismatch, refusing to use it`);
    execFileSync("tar", ["xzf", name], { cwd: tmp });
    for (const [from, to] of Object.entries(files)) {
      mkdirSync(dirname(join(out, to)), { recursive: true });
      copyFileSync(join(tmp, "package", from), join(out, to));
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}
writeFileSync(join(out, "STAMP"), stamp);
console.log("Listening model ready in web/public/ears/" + version);
