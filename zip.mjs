// Packs this folder into evil-frank-tv-roku.zip (the file you upload to the Roku). Needs the `zip` command (Mac/Linux, Git Bash).
import { execSync } from 'node:child_process';
execSync('rm -f evil-frank-tv-roku.zip && zip -qr -9 evil-frank-tv-roku.zip manifest source components images', { stdio: 'inherit' });
console.log('Wrote evil-frank-tv-roku.zip');
