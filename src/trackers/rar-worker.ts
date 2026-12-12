// RAR decoding runs off the server event loop. No archive member is written to disk.
import { parentPort, workerData } from "node:worker_threads";
import { ArchiveReader, libarchiveWasm } from "libarchive-wasm";

const data: Uint8Array = workerData;
const lib = await libarchiveWasm();
const reader = new ArchiveReader(lib, new Int8Array(data.buffer, data.byteOffset, data.byteLength));
const files = [];
const names = new Set<string>();
let total = 0;
try {
  for (const entry of reader.entries()) {
    const name = entry.getPathname();
    const size = entry.getSize();
    const type = entry.getFiletype();
    total += size;
    if (
      !name ||
      name.length > 512 ||
      /(?:^|\/)\.\.(?:\/|$)|^\/|[\\:\x00-\x1f]/.test(name) ||
      names.size >= 128 ||
      names.has(name) ||
      !["Directory", "File"].includes(type) ||
      entry.isEncrypted() ||
      entry.getHardlinkTarget() ||
      entry.getSymlinkTarget() ||
      !Number.isSafeInteger(size) ||
      size < 0 ||
      size > 4 * 1024 * 1024 ||
      total > Math.min(32 * 1024 * 1024, Math.max(65536, data.length * 150))
    )
      throw new Error("Invalid archive");
    names.add(name);
    if (type === "Directory" || !size || !/\.(srt|vtt|ass|ssa|sub)$/i.test(name)) continue;
    const bytes = entry.readData();
    if (bytes?.length !== size || reader.readData(1).length) throw new Error("Invalid member");
    files.push({ entryName: name, isDirectory: false, header: { size }, bytes });
  }
  if (reader.hasEncryptedData() || !files.length) throw new Error("Empty archive");
  parentPort!.postMessage(files);
} finally {
  reader.free();
}
