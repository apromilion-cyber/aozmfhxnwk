// @ts-check
import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist', 'build', 'coverage', 'node_modules'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      '@typescript-eslint/consistent-type-imports': 'error',
      'no-console': 'off',
    },
  },
  {
    // 빌드 스크립트(.mjs)는 Node 전역을 쓴다
    files: ['scripts/**/*.mjs'],
    languageOptions: {
      globals: { process: 'readonly', console: 'readonly', URL: 'readonly' },
    },
  },
  {
    // 결정론 보장: 엔진/월드 로직에서 Math.random, Date.now 사용 금지 (core/rng 사용)
    files: ['src/core/**', 'src/engine/**', 'src/world/**', 'src/sim/**'],
    rules: {
      'no-restricted-properties': [
        'error',
        { object: 'Math', property: 'random', message: 'core/rng.ts 의 시드 RNG를 사용하세요.' },
        {
          object: 'Date',
          property: 'now',
          message: '게임 로직은 게임 내 시간(tick)을 사용하세요.',
        },
      ],
    },
  },
  {
    // 엔진은 UI/IO에 의존하지 않는다
    files: ['src/core/**', 'src/engine/**', 'src/world/**', 'src/content/**', 'src/sim/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/ui/**', 'node:readline*'],
              message: '엔진 레이어는 UI에 의존할 수 없습니다.',
            },
          ],
        },
      ],
    },
  },
);
