// Copies the free, open-source Tesseract OCR engine + English model into /public/ocr
// so card scanning works offline and never calls an external service.
// The model is stored as base64 text (.txt) because some static hosts refuse .gz files.
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";

const out = "public/ocr";
mkdirSync(out, { recursive: true });
const files = [
  ["node_modules/tesseract.js/dist/worker.min.js", "worker.min.js"],
  ["node_modules/tesseract.js-core/tesseract-core-lstm.wasm.js", "tesseract-core-lstm.wasm.js"],
  ["node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm.js", "tesseract-core-simd-lstm.wasm.js"],
  ["node_modules/tesseract.js-core/tesseract-core-relaxedsimd-lstm.wasm.js", "tesseract-core-relaxedsimd-lstm.wasm.js"],
];
for (const [from, to] of files) {
  if (!existsSync(`${out}/${to}`)) cpSync(from, `${out}/${to}`);
}
const model = `${out}/eng.traineddata.txt`;
if (!existsSync(model)) {
  writeFileSync(model, readFileSync("node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz").toString("base64"));
}
rmSync(`${out}/eng.traineddata.gz`, { force: true });
cpSync("scripts/ocr-worker.js", `${out}/sampark-ocr-worker.js`);
console.log("OCR assets ready in public/ocr");
