// tsc 빌드 뒤: CLI 진입점에 실행 권한을 준다 (npm bin 은 설치 시 권한을 맞추지만, 직접 실행 대비)
import { chmodSync } from 'node:fs';
chmodSync(new URL('../dist/index.js', import.meta.url), 0o755);
