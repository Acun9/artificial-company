import { copyFileSync, mkdirSync } from 'node:fs';

// Maven also packages web/dist as the office's static resources.
mkdirSync('web/dist/licenses', { recursive: true });
copyFileSync('LICENSE.md', 'web/dist/LICENSE.md');
copyFileSync('node_modules/three/LICENSE', 'web/dist/licenses/three.txt');
copyFileSync('node_modules/@fontsource-variable/dm-sans/LICENSE', 'web/dist/licenses/dm-sans.txt');
