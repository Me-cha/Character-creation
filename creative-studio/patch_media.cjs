const fs = require('fs');
const file = 'src/features/post-creator/components/AgentEventTimeline.tsx';
let content = fs.readFileSync(file, 'utf8');

const oldMediaBlock = `      {postPackage.media && postPackage.media.length > 0 && (
        <div className="mt-3 flex gap-2">
          {postPackage.media.map((m, i) => (
            <a
              key={i}
              href={m.url}
              target="_blank"
              rel="noreferrer"
              className="text-xs text-cyan-400 hover:underline"
            >
              Media {i + 1}
            </a>
          ))}
        </div>
      )}`;

const newMediaBlock = `      {postPackage.media && postPackage.media.length > 0 && (
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
          {postPackage.media.map((m, i) => {
            const isVideo = m.url.match(/\\.(mp4|webm|mov)$/i) || m.kind === "video";
            return (
              <a
                key={i}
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
      )}`;

content = content.replace(oldMediaBlock, newMediaBlock);
fs.writeFileSync(file, content, 'utf8');

