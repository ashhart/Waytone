const { defineConfig } = require('eslint/config')
const expoConfig = require('eslint-config-expo/flat')

module.exports = defineConfig([
  expoConfig,
  {
    ignores: [
      'dist/**', 'ios/**', 'android/**', 'vendor/**', 'engine/.mobile-source/**',
      'engine/.zig-cache/**', 'engine/out/**', 'modules/*/android/build/**', 'modules/*/ios/vendor/**',
    ],
  },
  {
    files: ['plugins/**/*.cjs'],
    languageOptions: { globals: { __dirname: 'readonly' } },
  },
])
