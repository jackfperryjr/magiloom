// Flat config (ESLint 9). The repo is CommonJS, so this file is .mjs to keep the
// ESM plugin imports working without flipping package.json's type.
//
// Scope is `src` only — that's what `npm run lint` passes and what CI checks. The
// vite configs and scripts/ are build glue that already fails loudly when broken.
//
// A handful of type-aware rules run too (projectService, below): the ones that catch
// what `tsc` can't, chiefly a promise nobody awaits or handles. They cost about two
// seconds a run, which is why only those are on rather than the whole type-checked set.
import js from '@eslint/js'
import globals from 'globals'
import tseslint from 'typescript-eslint'
import reactHooks from 'eslint-plugin-react-hooks'
import jsxA11y from 'eslint-plugin-jsx-a11y'
import eslintComments from '@eslint-community/eslint-plugin-eslint-comments'
import prettier from 'eslint-config-prettier'

export default tseslint.config(
  { ignores: ['dist/**', 'out/**', 'docs/**', 'build/**', 'src/renderer/public/**'] },

  js.configs.recommended,
  ...tseslint.configs.recommended,

  {
    files: ['**/*.{ts,tsx}'],
    // A disable that no longer suppresses anything is a stale excuse; drop it.
    linterOptions: { reportUnusedDisableDirectives: 'error' },
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      // One env for every layer: main is Node, renderer is browser, and the
      // preload bridge straddles both. Splitting them per-directory would catch
      // a `window` reference in main/, but nothing here has needed that yet.
      globals: { ...globals.browser, ...globals.node },
    },
    plugins: { 'react-hooks': reactHooks, 'jsx-a11y': jsxA11y, '@eslint-community/eslint-comments': eslintComments },
    rules: {
      ...reactHooks.configs.recommended.rules,
      // A missing effect dependency is a stale value waiting to happen. Where leaving
      // one out is the point (mount-only, read through a ref), say why in the disable.
      'react-hooks/exhaustive-deps': 'error',
      // Every eslint-disable carries its reason: `// eslint-disable-line rule -- why`.
      '@eslint-community/eslint-comments/require-description': 'error',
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

  // Type-aware rules. Picked one by one rather than the whole recommended-type-checked
  // set, which on this codebase is mostly noise about values from JSON and the bridge.
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname } },
    rules: {
      // A promise nobody awaits fails silently. Fire-and-forget is fine, and common
      // here (IPC sends, settings patches), but it's said out loud with `void`.
      '@typescript-eslint/no-floating-promises': 'error',
      // Only the checks that find real bugs: a promise used as a condition (always
      // truthy) or spread. Async handlers passed where void is expected (onClick,
      // addEventListener) are fine in React and the DOM, so those checks are off.
      '@typescript-eslint/no-misused-promises': ['error', { checksVoidReturn: false }],
      '@typescript-eslint/await-thenable': 'error',
      '@typescript-eslint/only-throw-error': 'error',
      '@typescript-eslint/prefer-promise-reject-errors': 'error',
      // A `!` or `as` that changes nothing is a stale claim about a type; drop it.
      '@typescript-eslint/no-unnecessary-type-assertion': 'error',
      '@typescript-eslint/no-base-to-string': 'error',
      '@typescript-eslint/restrict-template-expressions': 'error',
    },
  },

  // Formatting is Prettier's job (npm run format); this switches off any lint rule
  // that would argue with it. Keep it last.
  prettier,
)
