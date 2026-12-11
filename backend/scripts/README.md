# Backend scripts

This directory is reserved for the MongoDB demonstration scripts required by
the university project. Scripts will be added during the implementation phase.

Planned scripts:

| Script | Purpose |
| --- | --- |
| `seed.js` | Generate at least 10,000 sample users, items, and claims. |
| `validate.js` | Demonstrate `$jsonSchema` validation and rejection of invalid documents. |
| `indexes.js` | Create the single-field and compound/unique indexes. |
| `explain.js` | Compare query plans with `.explain("executionStats")`. |
| `aggregation.js` | Demonstrate `$match`, `$group`, `$sort`, and `$lookup`. |
| `transactions.js` | Demonstrate commit and rollback of multi-document transactions. |
| `concurrency.js` | Demonstrate atomic conditional updates under concurrent access. |

No application or database logic is implemented yet. The local MongoDB instance
is configured as a single-node replica set (`rs0`), which supports multi-document
transactions.
