# Source and licensing

The [RouteLab MIT License](LICENSE) covers the new material. Copyright (c) 2026 Aadarsha Hiremath.

RouteLab incorporates work from an earlier graph project credited to aadarsha-hiremath. The [original MIT notice and disclaimer](LEGACY-LICENSE.txt) accompany that material unchanged.

| Destination | Origin |
|---|---|
| `src/min-heap.ts` | Unchanged legacy heap |
| `src/graph.ts`, `src/validation.ts` | Adapted graph construction and validation |
| `src/search.ts` | Adapted priority updates, stale-entry handling and path reconstruction |
| `tests/engine.test.ts` | Adapted priority-order test pattern |
| Oracle and benchmark files | Earlier testing and measurement methods with new implementations |

The bundled level files are synthetic. Development and verification used OpenAI Codex. Automated checks do not confer independent human sign-off.

The lockfile identifies the development packages and versions. TypeScript uses Apache-2.0. The Node and Undici type packages use MIT. This source package excludes downloaded dependencies.
