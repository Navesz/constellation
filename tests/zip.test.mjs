import assert from "node:assert/strict";
import test from "node:test";
import { crc32 } from "node:zlib";
import { zipFiles } from "../lib/zip.ts";

/** Reads an archive the way an unpacker does: from the index at its end back to each file. */
function unpack(bytes) {
  const end = bytes.length - 22;
  assert.equal(bytes.readUInt32LE(end), 0x06054b50);
  const [count, size, start] = [bytes.readUInt16LE(end + 10), bytes.readUInt32LE(end + 12), bytes.readUInt32LE(end + 16)];
  assert.equal(start + size, end);

  const files = new Map();
  let at = start;
  for (let index = 0; index < count; index += 1) {
    assert.equal(bytes.readUInt32LE(at), 0x02014b50);
    const [day, sum, length, name] = [
      bytes.readUInt16LE(at + 14), bytes.readUInt32LE(at + 16), bytes.readUInt32LE(at + 24), bytes.readUInt16LE(at + 28),
    ];
    const path = bytes.toString("utf8", at + 46, at + 46 + name);
    const local = bytes.readUInt32LE(at + 42);
    assert.equal(bytes.readUInt32LE(local), 0x04034b50);
    // The two headers of a file say the same, from the version to the length of its name.
    assert.deepEqual(bytes.subarray(local + 4, local + 28), bytes.subarray(at + 6, at + 30));
    const contents = bytes.subarray(local + 30 + name, local + 30 + name + length);
    assert.equal(crc32(contents), sum, path);
    files.set(path, { text: contents.toString("utf8"), date: `${1980 + (day >> 9)}-${(day >> 5) & 15}-${day & 31}` });
    at += 46 + name;
  }
  assert.equal(at, end);
  return files;
}

test("packs text files so that every byte comes back", async () => {
  const files = new Map([["sky/a.svg", "<svg>é ✦</svg>"], ["sky/b.svg", ""], ["c.txt", "x".repeat(70_000)]]);
  const archive = zipFiles(files, new Date("2026-12-24T03:04:05Z"));
  assert.equal(archive.type, "application/zip");
  const unpacked = unpack(Buffer.from(await archive.arrayBuffer()));
  assert.deepEqual([...unpacked].map(([path, { text }]) => [path, text]), [...files]);
  assert.equal(unpacked.get("c.txt").date, "2026-12-24");
});
