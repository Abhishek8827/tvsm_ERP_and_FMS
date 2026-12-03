import { describe, expect, it } from "vitest";
import { imageInfo } from "./imageInfo.js";

// A real 1x1 PNG and a real 2x1 JPEG header are built by hand so the test needs no files.
const png = (w, h) => {
  const b = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
  b.writeUInt32BE(13, 8);
  b.write("IHDR", 12);
  b.writeUInt32BE(w, 16);
  b.writeUInt32BE(h, 20);
  return b;
};
const jpeg = (w, h) =>
  Buffer.concat([
    Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]),
    Buffer.alloc(14), // JFIF body (length 16 includes the 2 length bytes)
    Buffer.from([
      0xff,
      0xc0,
      0x00,
      0x11,
      0x08,
      h >> 8,
      h & 255,
      w >> 8,
      w & 255,
      0x03,
    ]),
    Buffer.alloc(12),
  ]);

describe("imageInfo", () => {
  it("reads a PNG's size", () =>
    expect(imageInfo(png(300, 300))).toEqual({
      type: "png",
      width: 300,
      height: 300,
    }));
  it("reads a JPEG's size past the JFIF block", () =>
    expect(imageInfo(jpeg(400, 200))).toEqual({
      type: "jpeg",
      width: 400,
      height: 200,
    }));
  it("refuses anything else (text, a GIF, a renamed file, too short)", () => {
    expect(imageInfo(Buffer.from("<svg></svg>".padEnd(40)))).toBeNull();
    expect(imageInfo(Buffer.from("GIF89a".padEnd(40)))).toBeNull();
    expect(imageInfo(Buffer.alloc(5))).toBeNull();
    expect(imageInfo(null)).toBeNull();
  });
});
