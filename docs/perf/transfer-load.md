# Transfer load test: before and after the lock-order fix

Issue #15. Compares concurrent transfers on the old code (`main` at 59b2eee, before #9/#10 were fixed) and the new code (`fix/transfer-lock-order`, f22e717). The same harness and settings were used for both. Every number below was measured on 2026-12-14 on the machine described here.

## What the harness does

[`TransferLoadHarness`](../../backend/transaction-service/src/test/java/com/financeflow/transaction/service/TransferLoadHarness.java) is a JUnit class that runs against a Testcontainers `postgres:19-alpine`, the same image docker-compose uses, with default Postgres settings (so `deadlock_timeout` is 1s). Plain `mvn test` skips it because its name does not match Surefire's default test patterns.

1. Warm-up: 200 one-way transfers between two separate accounts. These are not counted.
2. It creates 4 accounts, each owned by a different user, with 1,000,000.00 each.
3. It plans 2000 transfers of 1.00. Each one picks a random source and a different random destination (seed 42), so many run in opposite directions at the same time.
4. A 16-thread pool runs all of them through `TransactionService.transfer`, starting together.
5. It counts successes, deadlock aborts (SQLSTATE `40P01`) and other failures. It times each transfer and checks that the 4 balances still add up to 4,000,000.00.

Throughput is successful transfers divided by the wall time of the measured batch. Latency percentiles cover successful transfers only, measured from the moment the call is made until it returns, commit included.

## How to run

```bash
cd backend
mvn -B -q -pl transaction-service test -Dtest=TransferLoadHarness \
    -Dload.transfers=2000 -Dload.threads=16 -Dload.accounts=4 -Dload.seed=42
```

It prints one line that starts with `LOAD RESULT`. Docker must be running.

To measure the old code with the same harness, swap in the service and its unit test from `main` before the fix, run the same command, then restore them:

```bash
SVC=transaction-service/src/main/java/com/financeflow/transaction/service/TransactionService.java
UNIT=transaction-service/src/test/java/com/financeflow/transaction/service/TransactionServiceTest.java
git show 59b2eee:backend/$SVC > $SVC
git show 59b2eee:backend/$UNIT > $UNIT   # the new unit tests call methods the old service lacks
mvn -B -q -pl transaction-service test -Dtest=TransferLoadHarness \
    -Dload.transfers=2000 -Dload.threads=16 -Dload.accounts=4 -Dload.seed=42
git checkout -- $SVC $UNIT
```

The runs alternated old, new, old, new, old, new.

## Machine

| | |
|---|---|
| CPU | AMD Ryzen 7 5700X3D, 8 cores / 16 threads, 1 socket (`lscpu`) |
| RAM | 31 GiB (`free -g`) |
| OS | Linux 7.0.0-44-generic |
| Docker | Engine 29.1.3 |
| Postgres | 15.20 (`postgres:15-alpine`, read with `SHOW server_version`) |
| JDK | Temurin 17.0.21.1, Maven 3.9.9 |

These runs were measured before the Java 25 / Spring Boot 4.2 / PostgreSQL 19 upgrade (#11), so the versions above are the old ones.

The machine was shared with other agents' work. The 1-minute load average when each run started is in the table. During old run 3, another project's docker-compose stack (15 containers) started on the same machine, and it was still running during new run 3.

## Results

2000 transfers, 16 threads, 4 accounts, seed 42.

| Run | Code | Load avg | Succeeded | Deadlock aborts | Other failures | Wall time | Throughput (succeeded/s) | p50 | p95 | Max | Money conserved |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | old | 3.85 | 382 | 1618 | 0 | 604.04 s | 0.6 | 6006.0 ms | 12010.8 ms | 18023.0 ms | yes |
| 2 | old | 2.82 | 358 | 1642 | 0 | 602.89 s | 0.6 | 6011.2 ms | 11020.9 ms | 15018.1 ms | yes |
| 3 | old | 3.11 | 387 | 1613 | 0 | 584.12 s | 0.7 | 6009.5 ms | 11023.2 ms | 22028.7 ms | yes |
| 1 | new | 1.91 | 2000 | 0 | 0 | 3.50 s | 571.5 | 10.3 ms | 84.2 ms | 210.1 ms | yes |
| 2 | new | 1.60 | 2000 | 0 | 0 | 2.92 s | 684.2 | 8.7 ms | 56.0 ms | 86.9 ms | yes |
| 3 | new | 0.55 | 2000 | 0 | 0 | 2.77 s | 723.0 | 9.9 ms | 51.9 ms | 84.0 ms | yes |

On the old code, 1613 to 1642 of the 2000 transfers (81 to 82%) were aborted as deadlocks, and the batch took about 10 minutes. Postgres checks for a deadlock only after a lock wait reaches `deadlock_timeout` (1s), so every cycle stalls the transactions queued behind it for at least that long. That is why the old p50 sits near 6 seconds. On the new code, every transfer succeeded in about 3 seconds and there were no deadlocks.

Money was conserved in every run. The aborted transfers rolled back cleanly. The bug lost transfers, not money.

These are in-process numbers, calling the service layer directly against a local container. They leave out HTTP, JWT, the gateway and network hops, so do not read them as API capacity. They measure how the locking behaves under contention.
