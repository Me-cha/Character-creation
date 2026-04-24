const fs = require('fs');
const path = 'src/features/post-creator/pages/PostCreatorPage.tsx';
let content = fs.readFileSync(path, 'utf8');

// Clean up entire layout to guarantee sticky footer and scrollable chat
content = content.replace(
  /<div className="flex h-full flex-col bg-\[#090b10\] text-neutral-100 overflow-hidden absolute inset-0">[\s\S]*?<div className="mx-auto flex w-full max-w-3xl flex-col gap-6 pb-8">/,
  `<div className="flex h-[100dvh] w-screen flex-col bg-[#090b10] text-neutral-100 overflow-hidden">
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-72"
        style={{
          background:
            "radial-gradient(circle at top, rgba(42, 77, 121, 0.22), transparent 60%)",
        }}
      />
      <div className="relative mx-auto flex w-full max-w-4xl flex-1 flex-col overflow-hidden">
        <div className="flex-1 overflow-y-auto px-4 sm:px-6 scroll-smooth pb-4 pt-4">
          <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">`
);

// We need to reverse the messages array if the API returns them newest-first? Or oldest-first?
content = content.replace(
  /\{session\?\.messages\.map\(\(message\) => \(/,
  `{[...(session?.messages || [])].reverse().map((message) => (`
);

fs.writeFileSync(path, content, 'utf8');
