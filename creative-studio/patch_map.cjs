const fs = require('fs');
const page = 'src/features/post-creator/pages/PostCreatorPage.tsx';
let pageContent = fs.readFileSync(page, 'utf8');

pageContent = pageContent.replace(
  /\{\[\.\.\.\(session\?\.\messages \|\| \[\]\)\]\.reverse\(\)\.map/,
  '{session?.messages.map'
);

fs.writeFileSync(page, pageContent, 'utf8');
