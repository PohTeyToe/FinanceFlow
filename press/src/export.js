import { OPENING, encode } from './tape.js'
import source from '../engine/target/source.json' with { type: 'json' }
import monthly from '../engine/target/monthly.json' with { type: 'json' }

function cashCheck() {
  return `
    private void cash(boolean deposit, int cents, boolean shortFunds, int reference,
                      Integer receiptCents, int rows, int balance) {
        var amount = BigDecimal.valueOf(cents, 2);
        var withdrawal = com.financeflow.transaction.dto.WithdrawRequest.builder()
                .accountId(ids[0]).amount(amount).build();
        if (shortFunds) {
            assertThat(deposit).isFalse();
            assertThatThrownBy(() -> service.withdraw(withdrawal, user))
                    .isInstanceOf(InsufficientFundsException.class);
        } else {
            var receipt = deposit
                    ? service.deposit(com.financeflow.transaction.dto.DepositRequest.builder()
                            .accountId(ids[0]).amount(amount).build(), user)
                    : service.withdraw(withdrawal, user);
            assertThat(receipt.getAccountId()).isEqualTo(ids[0]);
            assertThat(receipt.getTransactionType().name()).isEqualTo(deposit ? "DEPOSIT" : "WITHDRAWAL");
            assertThat(receipt.getAmount()).isEqualByComparingTo(amount);
            assertThat(receipt.getBalanceAfter()).isEqualByComparingTo(BigDecimal.valueOf(receiptCents, 2));
            assertThat(receipt.getId()).isNotNull().isNotIn(receipts);
            receipts.add(receipt.getId());
            assertThat(receipts).hasSize(reference);
        }
        assertThat(ledger.countByAccountId(ids[0])).isEqualTo(rows);
        assertThat(accounts.findById(ids[0]).orElseThrow().getBalance())
                .isEqualByComparingTo(BigDecimal.valueOf(balance, 2));
    }
`
}

function spendingCheck() {
  return `
    @Autowired org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate jdbc;

    // getMonthlyTrendForUser from ${monthly.repository}
    private void checkSpending(int expectedCents) {
        String sql = """
                ${monthly.sql.replaceAll('\n','\n                ')}
                """;
        var params = java.util.Map.of("userId", user, "startDate", new java.sql.Timestamp(0));
        BigDecimal expenses = BigDecimal.ZERO;
        for (var month : jdbc.queryForList(sql, params)) {
            assertThat((BigDecimal) month.get("income")).isZero();
            expenses = expenses.add((BigDecimal) month.get("expenses"));
        }
        assertThat(expenses).isEqualByComparingTo(BigDecimal.valueOf(expectedCents, 2));
    }
`
}

function closeCheck() {
  return `
    // Closed account: Jo pays Sam's Checking, Sam moves money to Sam's Savings.
    private void openClosing() {
        ids = new UUID[] { create(user, AccountType.CHECKING, ${OPENING}),
                create(other, AccountType.CHECKING, 0), create(other, AccountType.SAVINGS, 0) };
        entries = new int[3];
    }

    // The rule from account-service's deactivateAccount: only an account at zero closes.
    private void close(boolean closes, int rows, int... balances) {
        Account account = accounts.findById(ids[1]).orElseThrow();
        assertThat(account.getIsActive()).isTrue();
        assertThat(account.getBalance().signum() == 0).isEqualTo(closes);
        if (closes) {
            account.setIsActive(false);
            accounts.saveAndFlush(account);
        }
        check(rows, balances);
    }
`
}

function pageCheck() {
  return `
    // Statement pages: the history endpoint's service method, one account, newest first.
    private void readPage(int page, int size, long total, int... references) {
        // The query orders by created_at alone. Rows with the same time have no defined order.
        assertThat(ledger.findByAccountIdOrderByCreatedAtDesc(ids[0], org.springframework.data.domain.Pageable.unpaged())
                .map(com.financeflow.transaction.model.Transaction::getCreatedAt).getContent())
                .as("each Checking row has its own created_at").doesNotHaveDuplicates();
        var result = service.listTransactions(ids[0], user, page, size, null, null, null, null);
        assertThat(result.getTotalElements()).isEqualTo(total);
        assertThat(result.getContent().stream().map(TransactionDto::getId).toList())
                .isEqualTo(java.util.Arrays.stream(references).mapToObj(r -> receipts.get(r - 1)).toList());
    }
`
}

// The browser's observations become explicit assertions for an independent Spring run.
export function junit(runs, revision) {
  if (!/^[0-9a-f]{40}$/.test(revision)) throw Error('Missing source revision')
  const cases = runs.map((run, i) => {
    const { events, path, spent, operation } = run
    if (operation === 'closed') {
      const calls = events.map(e => e.close
        ? '        close(' + [e.status === 'closed', e.rows, e.wallet, e.till, e.savings].join(', ') + ');'
        : '        send(' + [e.amount, e.key === '_' ? null : e.key, ...e.slots, null, e.status, e.ref, null,
          e.receiptBalance, e.rows, e.wallet, e.till, e.savings].map(value => JSON.stringify(value)).join(', ') + ');')
      return `    @Test
    void closed${i + 1}() {
        // ${path}
        openClosing();
${calls.join('\n')}
    }`
    }
    if (operation === 'pages') {
      const calls = run.history.concat(run.steps).map(e => e.read !== undefined
        ? '        readPage(' + [e.page.page, run.size, e.page.total, ...e.page.rows.map(r => r.ref)].join(', ') + ');'
        : '        send(' + [e.amount, e.key === '_' ? null : e.key, 0, 1, e.note, e.status, e.ref, e.note,
          e.receiptBalance, e.rows, e.wallet, e.till].map(value => JSON.stringify(value)).join(', ') + ');')
      return `    @Test
    void pages${i + 1}() {
        // ${path}
        open(2, true);
${calls.join('\n')}
    }`
    }
    const first = events[0]
    const size = first.market !== undefined ? 4 : first.savings !== undefined ? 3 : 2
    const outside = spent !== undefined || first.from === 'Sam' || first.from === 'Jo'
    const calls = events.map(e => {
      if (operation === 'withdraw' || operation === 'deposit') {
        const args = [operation === 'deposit', e.amount, e.status === 'short', e.ref, e.receiptBalance, e.rows, e.wallet]
        return '        cash(' + args.map(value => JSON.stringify(value)).join(', ') + ');'
      }
      const debit = e.from === 'Savings' ? 2 : e.from === 'Jo' ? 1 : 0
      const credit = e.to === 'Savings' ? 2 : e.to === 'Market' ? 3 : e.to === 'Sam' ? 0 : 1
      const args = [e.amount, e.key === '_' ? null : e.key, debit, credit, e.note ?? null, e.status, e.ref, e.receiptNote ?? null,
        e.receiptBalance, e.rows, e.wallet, e.till]
      if (e.savings !== undefined) args.push(e.savings)
      if (e.market !== undefined) args.push(e.market)
      return '        send(' + args.map(value => JSON.stringify(value)).join(', ') + ');'
    })
    if (spent !== undefined) {
      calls.push('        checkSpending('+spent+');')
    }
    return `    @Test
    void ${operation || 'run'}${i + 1}() {
        // ${path || encode(events)}
        open(${size}, ${outside});
${calls.join('\n')}
    }`
  })
  return `package com.financeflow.transaction.service;

// Generated by FinanceFlow. To reproduce, use a clean clone with Docker and Java ${source.java}.
// git switch --detach ${revision}
// Put this file in backend/transaction-service/src/test/java/com/financeflow/transaction/service/
// mvn -f backend/transaction-service/pom.xml -Dtest=PressPostgresTest test
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

import com.financeflow.transaction.dto.TransactionDto;
import com.financeflow.transaction.dto.TransferRequest;
import com.financeflow.transaction.exception.AccountNotFoundException;
import com.financeflow.transaction.exception.IdempotencyKeyConflictException;
import com.financeflow.transaction.exception.InsufficientFundsException;
import com.financeflow.transaction.model.Account;
import com.financeflow.transaction.model.AccountType;
import com.financeflow.transaction.repository.AccountRepository;
import com.financeflow.transaction.repository.TransactionRepository;
import com.financeflow.transaction.support.PostgresIntegrationTest;

class PressPostgresTest extends PostgresIntegrationTest {
    @Autowired TransactionService service;
    @Autowired AccountRepository accounts;
    @Autowired TransactionRepository ledger;

    private final UUID user = UUID.randomUUID();
    private final UUID other = UUID.randomUUID();
    private final List<UUID> receipts = new ArrayList<>();
    private UUID[] ids;
    private int[] entries;

    private UUID create(UUID owner, AccountType type, int cents) {
        return accounts.save(Account.builder().userId(owner).accountType(type)
                .accountNumber(UUID.randomUUID().toString().substring(0, 19))
                .balance(BigDecimal.valueOf(cents, 2)).build()).getId();
    }

    // Sam and Jo in Two wallets. Otherwise Checking, Cafe, optional Savings and Market.
    private void open(int size, boolean separateOwners) {
        ids = new UUID[size];
        entries = new int[size];
        ids[0] = create(user, AccountType.CHECKING, ${OPENING});
        ids[1] = create(separateOwners ? other : user, AccountType.CHECKING, 0);
        if (size >= 3) ids[2] = create(user, AccountType.SAVINGS, size == 3 ? 0 : ${OPENING});
        if (size == 4) ids[3] = create(user, AccountType.CHECKING, 0);
    }

    private void send(int cents, String key, int debit, int credit, String note, String status,
                      int reference, String returnedNote, Integer receiptCents, int rows, int... balances) {
        UUID caller = debit == 1 ? other : user;
        UUID from = ids[debit], to = ids[credit];
        var request = TransferRequest.builder().fromAccountId(from).toAccountId(to)
                .amount(BigDecimal.valueOf(cents, 2)).description(note).build();
        switch (status) {
            case "conflict" -> assertThatThrownBy(() -> service.transfer(request, caller, key))
                    .isInstanceOf(IdempotencyKeyConflictException.class);
            case "short" -> assertThatThrownBy(() -> service.transfer(request, caller, key))
                    .isInstanceOf(InsufficientFundsException.class);
            case "missing" -> assertThatThrownBy(() -> service.transfer(request, caller, key))
                    .isInstanceOf(AccountNotFoundException.class);
            case "paid", "repeat" -> {
                var receipt = service.transfer(request, caller, key);
                assertThat(receipt.getAmount()).isEqualByComparingTo(request.getAmount());
                assertThat(receipt.getAccountId()).isEqualTo(from);
                assertThat(receipt.getRecipientAccountId()).isEqualTo(to);
                assertThat(receipt.getDescription()).isEqualTo(returnedNote);
                assertThat(receipt.getBalanceAfter()).isEqualByComparingTo(BigDecimal.valueOf(receiptCents, 2));
                if (status.equals("paid")) {
                    assertThat(receipt.getId()).isNotNull().isNotIn(receipts);
                    receipts.add(receipt.getId());
                    entries[debit]++;
                    entries[credit]++;
                }
                assertThat(receipt.getId()).isEqualTo(receipts.get(reference - 1));
            }
            default -> throw new AssertionError(status);
        }
        check(rows, balances);
    }

    private void check(int rows, int... balances) {
        assertThat(receipts.size() * 2).isEqualTo(rows);
        for (int i = 0; i < ids.length; i++) {
            assertThat(accounts.findById(ids[i]).orElseThrow().getBalance())
                    .isEqualByComparingTo(BigDecimal.valueOf(balances[i], 2));
            assertThat(ledger.countByAccountId(ids[i])).isEqualTo(entries[i]);
        }
    }

${runs.some(run => run.operation === 'deposit' || run.operation === 'withdraw') ? cashCheck() : ''}${runs.some(run => run.spent !== undefined) ? spendingCheck() : ''}${runs.some(run => run.operation === 'closed') ? closeCheck() : ''}${runs.some(run => run.operation === 'pages') ? pageCheck() : ''}${cases.join('\n\n')}
}
`
}
