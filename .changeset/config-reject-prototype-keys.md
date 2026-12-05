---
'@jrobinsonc/db-snapshots': patch
---

Reject `Object.prototype` property names (such as `__proto__`, `constructor`, `toString`, and `valueOf`) when validating `.db-snapshots.json` root and Connection fields.
