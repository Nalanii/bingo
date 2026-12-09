import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";

// Unlike storage.test.ts, this runs the real sharp pipeline so it proves the
// stored bytes really lose their metadata. Only Firebase is stubbed out.
vi.mock("firebase-admin/storage", () => ({ getStorage: () => ({ bucket: () => ({}) }) }));
vi.mock("@/lib/firebase/admin", () => ({ adminApp: {} }));

import { normalizeCompletionPhoto } from "./storage";

/** A solid-colour JPEG carrying camera EXIF (including GPS) and an orientation tag. */
async function cameraJpeg(width: number, height: number, orientation = 1): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 3, background: "#ff3366" } })
    .withExif({
      IFD0: { Make: "TestCam", Model: "Phone 9" },
      IFD3: { GPSLatitudeRef: "N", GPSLatitude: "51/1 30/1 0/1" },
    })
    .withMetadata({ orientation })
    .jpeg()
    .toBuffer();
}

describe("normalizeCompletionPhoto (real sharp)", () => {
  it("drops EXIF, including GPS, and outputs WebP", async () => {
    const input = await cameraJpeg(64, 48);
    expect((await sharp(input).metadata()).exif).toBeDefined();

    const output = await normalizeCompletionPhoto(input);
    const metadata = await sharp(output).metadata();

    expect(metadata.format).toBe("webp");
    expect(metadata.exif).toBeUndefined();
    expect(metadata.orientation).toBeUndefined();
  });

  it("bakes in EXIF orientation so the photo stays upright", async () => {
    // Orientation 6 = rotate 90° clockwise to display, so 64x48 shows as 48x64.
    const output = await normalizeCompletionPhoto(await cameraJpeg(64, 48, 6));
    const metadata = await sharp(output).metadata();

    expect([metadata.width, metadata.height]).toEqual([48, 64]);
  });

  it("caps the long edge at 2048px without cropping", async () => {
    const output = await normalizeCompletionPhoto(await cameraJpeg(4096, 1024));
    const metadata = await sharp(output).metadata();

    expect([metadata.width, metadata.height]).toEqual([2048, 512]);
  });

  it("never enlarges a small photo", async () => {
    const output = await normalizeCompletionPhoto(await cameraJpeg(100, 50));
    const metadata = await sharp(output).metadata();

    expect([metadata.width, metadata.height]).toEqual([100, 50]);
  });

  it("throws on bytes that aren't an image", async () => {
    await expect(normalizeCompletionPhoto(Buffer.from("not an image"))).rejects.toThrow();
  });
});
