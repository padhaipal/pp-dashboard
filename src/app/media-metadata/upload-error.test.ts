import { describe, expect, it } from "vitest";
import { formatUploadError } from "./upload-error";

describe("formatUploadError", () => {
  it("shows pp-sketch's format reasons, one file per line", () => {
    const body = JSON.stringify({
      message:
        'WhatsApp cannot deliver 2 file(s). files[0] "ा.jpg": image is CMYK (print colours) — WhatsApp needs RGB: convert to sRGB and re-export | files[1] "b.mp4": video codec is "hvc1" — WhatsApp needs H.264',
      error: "Bad Request",
      statusCode: 400,
    });
    expect(formatUploadError(400, body)).toBe(
      'Upload rejected:\nWhatsApp cannot deliver 2 file(s). files[0] "ा.jpg": image is CMYK (print colours) — WhatsApp needs RGB: convert to sRGB and re-export\nfiles[1] "b.mp4": video codec is "hvc1" — WhatsApp needs H.264',
    );
  });

  it("falls back to raw text for non-JSON errors", () => {
    expect(formatUploadError(502, "Bad Gateway")).toBe("Upload failed (502): Bad Gateway");
    expect(formatUploadError(500, "")).toBe("Upload failed (500).");
  });
});
