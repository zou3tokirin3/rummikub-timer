import { copyFileSync, mkdirSync, rmSync } from 'node:fs';

rmSync('.deploy', { recursive: true, force: true });
mkdirSync('.deploy');
copyFileSync('index.html', '.deploy/index.html');
