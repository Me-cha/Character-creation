const fs = require('fs');

// Fix AgentEventTimeline.tsx to show real media
const timeline = 'src/features/post-creator/components/AgentEventTimeline.tsx';
let timelineContent = fs.readFileSync(timeline, 'utf8');

timelineContent = timelineContent.replace(
  /\{postPackage\.media && postPackage\.media\.length > 0 && \([\s\S]*?\}\)/,
  `{postPackage.media && postPackage.media.length > 0 && (
                <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
                    {postPackage.media.map((m, i) => {
                        const isVideo = m.url.match(/\\.(mp4|webm|mov)$/i) || m.kind === "video";
                        return (
                            <a key={i} href={m.url} target="_blank" rel="noreferrer" className="group relative aspect-square overflow-hidden rounded-xl bg-black/40 border border-white/10">
                                {isVideo ? (
                                    <video src={m.url} autoPlay loop muted playsInline className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105" />
                                ) : (
                                    <img src={m.url} alt="Media" className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105" />
                                )}
                            </a>
                        );
                    })}
                </div>
            )}`
);

fs.writeFileSync(timeline, timelineContent, 'utf8');

// Fix layout and message order in PostCreatorPage.tsx
const page = 'src/features/post-creator/pages/PostCreatorPage.tsx';
let pageContent = fs.readFileSync(page, 'utf8');

// 1. Move AgentRunPanel to the bottom, below the chat
// First, remove it from the top
pageContent = pageContent.replace(/<div className="mx-auto mb-4 w-full max-w-3xl">\s*<AgentRunPanel[^>]*\/>\s*<\/div>/, '');

// Second, insert it right before the composer area
pageContent = pageContent.replace(
  /<div ref=\{endRef\} \/>\s*<\/div>\s*<\/div>/,
  `<div ref={endRef} />
            <div className="w-full">
              <AgentRunPanel
                sessionId={session?.id ?? null}
                characterId={selectedCharacterId || null}
              />
            </div>
          </div>
        </div>`
);

// 2. Fix the flex layout so the chat is scrollable but the composer stays pinned
pageContent = pageContent.replace(
  /<div className="flex h-full min-h-0 flex-col overflow-y-auto bg-\[#090b10\] text-neutral-100">/,
  '<div className="flex h-[100dvh] w-screen flex-col bg-[#090b10] text-neutral-100 overflow-hidden">'
);

pageContent = pageContent.replace(
  /<div className="relative mx-auto flex w-full max-w-4xl flex-1 flex-col px-4 pb-4 pt-8 sm:px-6 sm:pt-10">/,
  '<div className="relative mx-auto flex w-full max-w-4xl flex-1 flex-col overflow-hidden">'
);

pageContent = pageContent.replace(
  /<div className="min-h-0 flex-1">\s*<div className="mx-auto flex w-full max-w-3xl flex-col gap-6 pb-8 pt-4 sm:pt-5">/,
  `<div className="flex-1 overflow-y-auto px-4 pt-8 pb-4 sm:px-6 sm:pt-10 scroll-smooth">
          <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 pb-8">`
);

// 3. Fix the array mapping order to put oldest messages at the top, newest at the bottom (reverse it)
pageContent = pageContent.replace(
  /\{session\?\.messages\.map\(\(message\) => \(/,
  `{[...(session?.messages || [])].reverse().map((message) => (`
);

// 4. Update the input composer to take padding appropriately so it looks good at the bottom
pageContent = pageContent.replace(
  /<div className="shrink-0 pt-4">/,
  '<div className="shrink-0 px-4 pb-4 pt-2 sm:px-6 border-t border-white/5">'
);

fs.writeFileSync(page, pageContent, 'utf8');

