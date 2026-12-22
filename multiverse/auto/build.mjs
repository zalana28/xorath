import { stage } from "./stage.mjs";
const [folder, receiptDir, dest] = process.argv.slice(2);
if (!dest) throw Error("node build.mjs PROJECT RECEIPTS NEW_BUNDLE");
await stage(folder, receiptDir, dest);
