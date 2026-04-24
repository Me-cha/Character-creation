const fs = require('fs');

const path = 'src/features/post-creator/pages/PostCreatorPage.tsx';
let content = fs.readFileSync(path, 'utf8');

// Swap order so AgentRunPanel comes after messages.
// And fix layout to have scrollable middle and sticky bottom composer.
content = content.replace(
  /<div className="flex h-full min-h-0 flex-col overflow-y-auto bg-\[#090b10\] text-neutral-100">/,
  '<div className="flex h-full h-dvh flex-col bg-[#090b10] text-neutral-100 overflow-hidden">'
);

content = content.replace(
  /<div className="relative mx-auto flex w-full max-w-4xl flex-1 flex-col px-4 pb-4 pt-8 sm:px-6 sm:pt-10">[\s\S]*?<div className="mx-auto mb-4 w-full max-w-3xl">[\s\S]*?<AgentRunPanel\n[\s\S]*?onActiveChange={setAgentActive}\n\s*\/>\n\s*<\/div>\n\s*<div className="min-h-0 flex-1">\n\s*<div className="mx-auto flex w-full max-w-3xl flex-col gap-6 pb-8 pt-4 sm:pt-5">/,
  `<div className="relative mx-auto flex w-full max-w-4xl flex-1 flex-col overflow-hidden">
        <div className="flex-1 overflow-y-auto px-4 pt-8 pb-4 sm:px-6 sm:pt-10">
          <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 pb-8">`
);

content = content.replace(
  /<div ref={endRef} \/>\n\s*<\/div>\n\s*<\/div>\n\s*<div className="shrink-0 pt-4">/,
  `          <div className="w-full">
              <AgentRunPanel
                ref={agentRef}
                sessionId={session?.id ?? null}
                characterId={selectedCharacterId || null}
                onActiveChange={setAgentActive}
              />
            </div>
            
            <div ref={endRef} className="h-4" />
          </div>
        </div>

        <div className="shrink-0 px-4 pb-4 pt-2 sm:px-6">`
);

fs.writeFileSync(path, content, 'utf8');
