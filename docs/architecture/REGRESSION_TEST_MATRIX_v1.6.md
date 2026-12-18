# v1.6 regression test matrix

| Case | Expected behavior | Test |
|---|---|---|
| Edit source private meaning then republish | New published sense reflects the new meaning; old published sense unchanged | `integrity_smoke.sql`: Fix D |
| Edit source example then republish | New example present, old example unchanged | `integrity_smoke.sql`: Fix D |
| Retry new publication with same key | Same published deck returned; no second revision | `integrity_smoke.sql`: Fix D |
| Transfer OFFICIAL with GLOBAL content | New admin owns deck, GLOBAL sense still linked after deleting old admin | `integrity_smoke.sql`: Fix E |
| Insert admin-owned PUBLIC sense into OFFICIAL | Trigger raises exception | `integrity_smoke.sql`: Fix E |
| Complete same session twice simultaneously | One XP event, one session count | `completion_concurrency.mjs` |
| Complete two distinct sessions together | Daily XP cap and per-day count correct | `completion_concurrency.mjs` |
| Start transaction, wait on stats lock, then complete | Actual completion time follows lock release, not transaction BEGIN | `completion_concurrency.mjs` |

**Important:** Do not mark these tests PASS without actually running them against PostgreSQL.

