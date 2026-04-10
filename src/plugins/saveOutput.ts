import fs from "fs";
import path from "path";
import type { Plugin } from "vite";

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

        req.on("end", () => {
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

            // Save image
            const base64Match = imageDataUrl.match(
              /^data:image\/(\w+);base64,(.+)$/,
            );
            if (base64Match) {
              const ext = base64Match[1] === "jpeg" ? "jpg" : base64Match[1];
              const imgBuffer = Buffer.from(base64Match[2], "base64");
              fs.writeFileSync(
                path.join(outputDir, `generated.${ext}`),
                imgBuffer,
              );
            } else if (imageDataUrl.startsWith("http")) {
              // For URL-based results, save the URL in payload
              payload.imageUrl = imageDataUrl;
            }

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
