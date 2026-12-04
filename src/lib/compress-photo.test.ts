import { describe, expect, it, vi } from "vitest";
import {
  MAX_COMPRESSED_EDGE_PX,
  QUALITY_STEPS,
  SCALE_STEPS,
  compressPhotoToFit,
  compressedPhotoType,
  fitWithinEdge,
  shouldCompressPhoto,
  type DecodedPhoto,
  type PhotoCodec,
} from "./compress-photo";

const MAX = 1000;

function makeFile(name: string, sizeBytes: number, type: string): File {
  return new File([new Uint8Array(sizeBytes)], name, { type });
}

/**
 * A fake codec whose encoded size is decided by `sizeFor`, so tests can say
 * exactly which attempt is the first to fit.
 */
function makeCodec(
  sizeFor: (width: number, height: number, quality: number) => number,
  options: { width?: number; height?: number; outputType?: (requested: string) => string } = {},
) {
  const release = vi.fn();
  const decoded: DecodedPhoto = {
    source: {} as CanvasImageSource,
    width: options.width ?? 4000,
    height: options.height ?? 3000,
    release,
  };
  const codec = {
    decode: vi.fn(async () => decoded),
    encode: vi.fn(
      async (_photo: DecodedPhoto, width: number, height: number, type: string, quality: number) =>
        new Blob([new Uint8Array(sizeFor(width, height, quality))], {
          type: options.outputType ? options.outputType(type) : type,
        }),
    ),
  } satisfies PhotoCodec;
  return { codec, release };
}

describe("shouldCompressPhoto", () => {
  it("skips files already within the limit", () => {
    expect(shouldCompressPhoto(makeFile("a.jpg", MAX, "image/jpeg"), MAX)).toBe(false);
  });

  it("skips oversized GIFs, since redrawing them would drop the animation", () => {
    expect(shouldCompressPhoto(makeFile("a.gif", MAX + 1, "image/gif"), MAX)).toBe(false);
  });

  it("skips oversized files of a type that isn't allowed", () => {
    expect(shouldCompressPhoto(makeFile("a.heic", MAX + 1, "image/heic"), MAX)).toBe(false);
  });

  it.each(["image/jpeg", "image/png", "image/webp"])("compresses an oversized %s", (type) => {
    expect(shouldCompressPhoto(makeFile("a", MAX + 1, type), MAX)).toBe(true);
  });
});

describe("compressedPhotoType", () => {
  it("re-encodes JPEGs as JPEG", () => {
    expect(compressedPhotoType("image/jpeg")).toBe("image/jpeg");
  });

  it.each(["image/png", "image/webp"])("re-encodes %s as WebP to keep transparency", (type) => {
    expect(compressedPhotoType(type)).toBe("image/webp");
  });
});

describe("fitWithinEdge", () => {
  it("caps the longest edge and keeps the aspect ratio", () => {
    expect(fitWithinEdge(4000, 3000, 2560)).toEqual({ width: 2560, height: 1920 });
    expect(fitWithinEdge(3000, 4000, 2560)).toEqual({ width: 1920, height: 2560 });
  });

  it("never upscales a small image", () => {
    expect(fitWithinEdge(800, 600, 2560)).toEqual({ width: 800, height: 600 });
  });
});

describe("compressPhotoToFit", () => {
  it("returns a file within the limit unchanged, without decoding it", async () => {
    const { codec } = makeCodec(() => 1);
    const file = makeFile("small.jpg", MAX, "image/jpeg");

    expect(await compressPhotoToFit(file, MAX, codec)).toBe(file);
    expect(codec.decode).not.toHaveBeenCalled();
  });

  it("returns null for an oversized GIF without decoding it", async () => {
    const { codec } = makeCodec(() => 1);

    expect(
      await compressPhotoToFit(makeFile("big.gif", MAX + 1, "image/gif"), MAX, codec),
    ).toBeNull();
    expect(codec.decode).not.toHaveBeenCalled();
  });

  it("re-encodes an oversized JPEG at the capped size and returns a JPEG file", async () => {
    const { codec, release } = makeCodec(() => MAX - 1);
    const file = makeFile("IMG_0001.JPG", MAX + 1, "image/jpeg");

    const result = await compressPhotoToFit(file, MAX, codec);

    expect(result).not.toBeNull();
    expect(result!.type).toBe("image/jpeg");
    expect(result!.name).toBe("IMG_0001.jpg");
    expect(result!.size).toBe(MAX - 1);
    expect(codec.encode).toHaveBeenCalledTimes(1);
    expect(codec.encode).toHaveBeenCalledWith(
      expect.anything(),
      MAX_COMPRESSED_EDGE_PX,
      1920,
      "image/jpeg",
      QUALITY_STEPS[0],
    );
    expect(release).toHaveBeenCalledTimes(1);
  });

  it("steps quality down before shrinking dimensions", async () => {
    const lastQuality = QUALITY_STEPS[QUALITY_STEPS.length - 1];
    const { codec } = makeCodec((_w, _h, quality) => (quality === lastQuality ? MAX : MAX + 1));

    const result = await compressPhotoToFit(makeFile("a.jpg", MAX + 1, "image/jpeg"), MAX, codec);

    expect(result).not.toBeNull();
    expect(codec.encode.mock.calls.map((call) => call[4])).toEqual([...QUALITY_STEPS]);
    expect(codec.encode.mock.calls.every((call) => call[1] === MAX_COMPRESSED_EDGE_PX)).toBe(true);
  });

  it("shrinks dimensions once every quality step at the current size is too big", async () => {
    const { codec } = makeCodec((width) => (width < MAX_COMPRESSED_EDGE_PX ? MAX : MAX + 1));

    const result = await compressPhotoToFit(makeFile("a.jpg", MAX + 1, "image/jpeg"), MAX, codec);

    expect(result).not.toBeNull();
    const lastCall = codec.encode.mock.calls.at(-1)!;
    expect(lastCall[1]).toBe(Math.round(MAX_COMPRESSED_EDGE_PX * SCALE_STEPS[1]));
    expect(lastCall[4]).toBe(QUALITY_STEPS[0]);
  });

  it("re-encodes a PNG as WebP so transparency survives", async () => {
    const { codec } = makeCodec(() => MAX - 1);

    const result = await compressPhotoToFit(makeFile("logo.png", MAX + 1, "image/png"), MAX, codec);

    expect(result!.type).toBe("image/webp");
    expect(result!.name).toBe("logo.webp");
  });

  it("keeps the browser's PNG fallback when it can't encode WebP, shrinking only the size", async () => {
    const { codec } = makeCodec((width) => (width < MAX_COMPRESSED_EDGE_PX ? MAX : MAX + 1), {
      outputType: () => "image/png",
    });

    const result = await compressPhotoToFit(makeFile("logo.png", MAX + 1, "image/png"), MAX, codec);

    expect(result!.type).toBe("image/png");
    expect(result!.name).toBe("logo.png");
    // PNG ignores quality, so each size is tried once rather than once per quality step.
    expect(codec.encode).toHaveBeenCalledTimes(2);
  });

  it("returns null after a bounded number of attempts when nothing fits", async () => {
    const { codec, release } = makeCodec(() => MAX + 1);

    const result = await compressPhotoToFit(makeFile("a.jpg", MAX + 1, "image/jpeg"), MAX, codec);

    expect(result).toBeNull();
    expect(codec.encode).toHaveBeenCalledTimes(QUALITY_STEPS.length * SCALE_STEPS.length);
    expect(release).toHaveBeenCalledTimes(1);
  });

  it("propagates a decode failure for the caller to handle", async () => {
    const { codec } = makeCodec(() => 1);
    codec.decode.mockRejectedValueOnce(new Error("corrupt image"));

    await expect(
      compressPhotoToFit(makeFile("a.jpg", MAX + 1, "image/jpeg"), MAX, codec),
    ).rejects.toThrow("corrupt image");
  });
});
