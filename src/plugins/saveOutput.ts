import fs from "fs";
import path from "path";
import type { Plugin } from "vite";

function getExtensionFromContentType(
  contentType: string | null | undefined,
): string | undefined {
  const normalizedContentType = contentType
    ?.split(";")[0]
    ?.trim()
    .toLowerCase();

  switch (normalizedContentType) {
    case "image/jpeg":
      return "jpg";
    case "image/png":
      return "png";
    case "image/webp":
      return "webp";
    case "image/gif":
      return "gif";
    case "image/avif":
      return "avif";
    default:
      return undefined;
  }
}

function getExtensionFromUrl(imageUrl: string): string | undefined {
  try {
    const urlPath = new URL(imageUrl).pathname;
    const extension = path.extname(urlPath).replace(/^\./, "").toLowerCase();
    return extension || undefined;
  } catch {
    return undefined;
  }
}

async function saveGeneratedImage(
  outputDir: string,
  imageDataUrl: string,
): Promise<string> {
  const base64Match = imageDataUrl.match(/^data:image\/(\w+);base64,(.+)$/);

  if (base64Match) {
    const extension = base64Match[1] === "jpeg" ? "jpg" : base64Match[1];
    const imageBuffer = Buffer.from(base64Match[2], "base64");
    const fileName = `generated.${extension}`;

    fs.writeFileSync(path.join(outputDir, fileName), imageBuffer);
    return fileName;
  }

  if (
    imageDataUrl.startsWith("http://") ||
    imageDataUrl.startsWith("https://")
  ) {
    const response = await fetch(imageDataUrl);

    if (!response.ok) {
      throw new Error(
        `Failed to download generated image: ${response.status} ${response.statusText}`,
      );
    }

    const extension =
      getExtensionFromContentType(response.headers.get("content-type")) ??
      getExtensionFromUrl(imageDataUrl) ??
      "jpg";
    const imageBuffer = Buffer.from(await response.arrayBuffer());
    const fileName = `generated.${extension}`;

    fs.writeFileSync(path.join(outputDir, fileName), imageBuffer);
    return fileName;
  }

  throw new Error("Unsupported image payload format.");
}

export function saveOutputPlugin(): Plugin {
  return {
    name: "save-output",
    configureServer(server) {
      server.middlewares.use("/api/save-output", (req, res) => {
        if (req.method !== "POST") {
          res.statusCode = 405;
          res.end(JSON.stringify({ error: "Method not allowed" }));
          return;
        }

        let body = "";
        req.on("data", (chunk: Buffer) => {
          body += chunk.toString();
        });

        req.on("end", async () => {
          try {
            const { imageDataUrl, payload } = JSON.parse(body);
            if (!imageDataUrl || !payload) {
              res.statusCode = 400;
              res.end(
                JSON.stringify({ error: "Missing imageDataUrl or payload" }),
              );
              return;
            }

            const now = new Date();
            const timestamp = now
              .toISOString()
              .replace(/[:.]/g, "-")
              .replace("T", "_")
              .replace("Z", "");

            const outputDir = path.resolve(process.cwd(), "output", timestamp);
            fs.mkdirSync(outputDir, { recursive: true });

            const savedImageFile = await saveGeneratedImage(
              outputDir,
              imageDataUrl,
            );

            payload.imageUrl = imageDataUrl;
            payload.savedImageFile = savedImageFile;

            // Save payload
            fs.writeFileSync(
              path.join(outputDir, "payload.json"),
              JSON.stringify(payload, null, 2),
            );

            res.statusCode = 200;
            res.setHeader("Content-Type", "application/json");
            res.end(JSON.stringify({ success: true, outputDir }));
          } catch (err) {
            res.statusCode = 500;
            res.end(
              JSON.stringify({
                error: err instanceof Error ? err.message : "Internal error",
              }),
            );
          }
        });
      });
    },
  };
}
