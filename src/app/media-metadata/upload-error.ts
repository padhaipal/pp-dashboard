// Turns a failed upload-static response into text Tom can act on.
//
// pp-sketch answers a rejected upload with Nest's JSON error body, e.g.
//   {"message":"WhatsApp cannot deliver 1 file(s). files[0] \"ा.jpg\": image is
//    CMYK (print colours) — WhatsApp needs RGB: convert to sRGB and re-export",
//    "error":"Bad Request","statusCode":400}
// Showing that raw JSON buried the reason; this pulls out `message` and puts
// each file's problems on its own line.
export function formatUploadError(status: number, bodyText: string): string {
  let message = bodyText.trim();
  try {
    const parsed = JSON.parse(bodyText) as { message?: unknown };
    if (typeof parsed.message === "string") message = parsed.message;
    else if (Array.isArray(parsed.message)) message = parsed.message.join("\n");
  } catch {
    // Not JSON (proxy/HTML error) — show the text as-is.
  }
  if (!message) return `Upload failed (${status}).`;
  const lines = message.split(" | ").join("\n");
  return status === 400
    ? `Upload rejected:\n${lines}`
    : `Upload failed (${status}): ${lines}`;
}
