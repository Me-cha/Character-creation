const fs = require('fs');
const file = 'src/features/post-creator/components/AgentRunPanel.tsx';
let content = fs.readFileSync(file, 'utf8');

const oldBlock = `          {run.result.media.length > 0 ? (
            <div className="mb-3 flex flex-wrap gap-2">
              {run.result.media.map((m, idx) => (
                <a
                  key={\`\${m.url}-\${idx}\`}
                  href={m.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center rounded-md border border-white/10 bg-black/20 px-3 py-1 text-xs text-neutral-100"
                >
                  {m.kind}
                </a>
              ))}
            </div>
          ) : null}`;

const newBlock = `          {run.result.media.length > 0 ? (
            <div className="mb-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
              {run.result.media.map((m, idx) => {
                const isVideo = m.url.match(/\\.(mp4|webm|mov)$/i) || m.kind === "video";
                return (
                  <a
                    key={\`\${m.url}-\${idx}\`}
                    href={m.url}
                    target="_blank"
                    rel="noreferrer"
                    className="group relative aspect-square overflow-hidden rounded-xl bg-black/40 border border-white/10"
                  >
                    {isVideo ? (
                      <video
                        src={m.url}
                        autoPlay
                        loop
                        muted
                        playsInline
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                      />
                    ) : (
                      <img
                        src={m.url}
                        alt="Media"
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                      />
                    )}
                  </a>
                );
              })}
            </div>
          ) : null}`;

content = content.replace(oldBlock, newBlock);
fs.writeFileSync(file, content, 'utf8');
