import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import { defineConfig, globalIgnores } from 'eslint/config'

export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{js,jsx}'],
    extends: [
      js.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
      parserOptions: {
        ecmaVersion: 'latest',
        ecmaFeatures: { jsx: true },
        sourceType: 'module',
      },
    },
    plugins: {
      jsx: {
        rules: {
          'mark-references': {
            create({ sourceCode }) {
              return { JSXOpeningElement(node) {
                let name = node.name;
                while (name.type === 'JSXMemberExpression') name = name.object;
                if (name !== node.name || /^[A-Z]/.test(name.name)) {
                  sourceCode.markVariableAsUsed(name.name, node);
                }
              } };
            },
          },
        },
      },
    },
    rules: {
      'jsx/mark-references': 'error',
      'no-unused-vars': ['error', { varsIgnorePattern: '^[A-Z_]' }],
    },
  },
])
