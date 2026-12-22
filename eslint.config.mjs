// Flat config (ESLint 9). The repo is CommonJS, so this file is .mjs to keep the
// ESM plugin imports working without flipping package.json's type.
//
// Scope is `src` only — that's what `npm run lint` passes and what CI checks. The
// vite configs and scripts/ are build glue that already fails loudly when broken.
//
// Type-aware linting (projectService) is deliberately off: it needs a full program
// per run, which turns a ~2s lint into a slow one, and `tsc --noEmit` already runs
// as its own check and covers the type errors those rules would find.
import js from '@eslint/js'
import globals from 'globals'
import tseslint from 'typescript-eslint'
import reactHooks from 'eslint-plugin-react-hooks'
import jsxA11y from 'eslint-plugin-jsx-a11y'

export default tseslint.config(
  { ignores: ['dist/**', 'out/**', 'docs/**', 'build/**', 'src/renderer/public/**'] },

  js.configs.recommended,
  ...tseslint.configs.recommended,

  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      // One env for every layer: main is Node, renderer is browser, and the
      // preload bridge straddles both. Splitting them per-directory would catch
      // a `window` reference in main/, but nothing here has needed that yet.
      globals: { ...globals.browser, ...globals.node },
    },
    plugins: { 'react-hooks': reactHooks, 'jsx-a11y': jsxA11y },
    rules: {
      ...reactHooks.configs.recommended.rules,
      // Accessibility: clickable things must be reachable and usable by keyboard and
      // announced as what they are. The recommended set, as errors.
      ...jsxA11y.flatConfigs.recommended.rules,
      // autoFocus is used only to move focus into a dialog or an input that just
      // appeared (new file name, search, the action-prompt reply), which is what the
      // WAI-ARIA dialog pattern asks for. Not on page load.
      'jsx-a11y/no-autofocus': 'off',
      // Our toggle rows wrap the control in a <label> with the text a level deeper
      // than the rule's default search (label > div > span).
      'jsx-a11y/label-has-associated-control': ['error', { depth: 3 }],

      // Underscore-prefixed args and caught errors are the existing convention for
      // "required by the signature, deliberately unused".
      '@typescript-eslint/no-unused-vars': ['error', {
        argsIgnorePattern: '^_',
        varsIgnorePattern: '^_',
        caughtErrorsIgnorePattern: '^_',
      }],
    },
  },
)
