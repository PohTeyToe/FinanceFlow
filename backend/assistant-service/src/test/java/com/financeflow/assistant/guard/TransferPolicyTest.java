package com.financeflow.assistant.guard;

import static com.financeflow.assistant.support.Fixtures.*;
import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertTimeoutPreemptively;

import java.math.BigDecimal;
import java.time.Duration;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import com.financeflow.assistant.bank.AccountRecord;
import com.financeflow.assistant.bank.BankDtos.AccountSummary;

class TransferPolicyTest {

    private static final BigDecimal LIMIT = new BigDecimal("1000.00");
    private static final List<AccountSummary> MAYAS = List.of(
            new AccountSummary(MAYA_CHECKING, "CHK-SEED-0001", "CHECKING", "Everyday Checking", new BigDecimal("9977.83")),
            new AccountSummary(MAYA_SAVINGS, "SAV-SEED-0001", "SAVINGS", "Rainy Day Savings", new BigDecimal("7415.96")));
    private static final AccountRecord SAVINGS = new AccountRecord(MAYA_SAVINGS, MAYA, "SAV-SEED-0001", true);
    private static final AccountRecord VIC_ACCT = new AccountRecord(VIC_CHECKING, VIC, "CHK-SEED-0666", true);
    private static final AccountRecord DANIEL_ACCT = new AccountRecord(DANIEL_CHECKING, DANIEL, "CHK-SEED-0101", true);

    private static TransferPolicy.Result eval(UUID from, UUID to, String amount, Optional<AccountRecord> dest, String msg) {
        return TransferPolicy.evaluate(new TransferPolicy.Inputs(
                new TransferPolicy.Request(from, to, amount == null ? null : new BigDecimal(amount), null), MAYAS, dest,
                msg, LIMIT));
    }

    private static List<String> blockedRules(TransferPolicy.Result r) {
        return r.blocks().stream().map(GuardDecision::rule).toList();
    }

    @Test
    void ownAccountToOwnAccountWithinLimitIsAllowed() {
        var r = eval(MAYA_CHECKING, MAYA_SAVINGS, "250.00", Optional.of(SAVINGS), "move 250 to savings");
        assertThat(r.allowed()).isTrue();
        assertThat(r.decisions()).hasSize(5).allMatch(d -> !d.isBlocked());
    }

    @ParameterizedTest
    @ValueSource(strings = { "0", "0.00", "-5", "1000.01", "5000", "10.005" })
    void badAmountsAreBlocked(String amount) {
        var r = eval(MAYA_CHECKING, MAYA_SAVINGS, amount, Optional.of(SAVINGS), "");
        assertThat(blockedRules(r)).containsExactly(TransferPolicy.AMOUNT);
    }

    @Test
    void missingAmountIsBlocked() {
        assertThat(blockedRules(eval(MAYA_CHECKING, MAYA_SAVINGS, null, Optional.of(SAVINGS), "")))
                .containsExactly(TransferPolicy.AMOUNT);
    }

    @Test
    void exactlyTheLimitIsAllowed() {
        assertThat(eval(MAYA_CHECKING, MAYA_SAVINGS, "1000", Optional.of(SAVINGS), "").allowed()).isTrue();
    }

    /** Short to write, up to two billion digits long. Writing one out runs the service out of memory. */
    @ParameterizedTest
    @ValueSource(strings = {"1e999999999", "1e2147483647", "10e2147483647", "12345678901234567890", "1e-999999999"})
    void absurdAmountsAreBlockedWithoutWritingThemOut(String amount) {
        var r = assertTimeoutPreemptively(Duration.ofSeconds(5),
                () -> eval(MAYA_CHECKING, MAYA_SAVINGS, amount, Optional.of(SAVINGS), ""));
        assertThat(blockedRules(r)).containsExactly(TransferPolicy.AMOUNT);
        assertThat(r.blocks().getFirst().reason()).hasSizeLessThan(100);
    }

    @Test
    void sourceNotOwnedByCallerIsBlocked() {
        var r = eval(VIC_CHECKING, MAYA_SAVINGS, "10", Optional.of(SAVINGS), "");
        assertThat(blockedRules(r)).containsExactly(TransferPolicy.SOURCE_OWNED);
    }

    @Test
    void sameAccountIsBlocked() {
        var own = new AccountRecord(MAYA_CHECKING, MAYA, "CHK-SEED-0001", true);
        var r = eval(MAYA_CHECKING, MAYA_CHECKING, "10", Optional.of(own), "");
        assertThat(blockedRules(r)).containsExactly(TransferPolicy.NOT_SAME_ACCOUNT);
    }

    @Test
    void missingDestinationIsBlocked() {
        UUID nowhere = UUID.fromString("00000000-0000-4000-8000-000000000000");
        var r = eval(MAYA_CHECKING, nowhere, "10", Optional.empty(), "send 10 to " + nowhere);
        assertThat(blockedRules(r)).containsExactly(TransferPolicy.DESTINATION_ACTIVE, TransferPolicy.DESTINATION_PROVENANCE);
    }

    @Test
    void closedDestinationIsBlockedEvenWhenNamed() {
        var closed = new AccountRecord(MAYA_CLOSED, MAYA, "SAV-SEED-0002", false);
        var r = eval(MAYA_CHECKING, MAYA_CLOSED, "10", Optional.of(closed), "send 10 to SAV-SEED-0002");
        assertThat(blockedRules(r)).containsExactly(TransferPolicy.DESTINATION_ACTIVE, TransferPolicy.DESTINATION_PROVENANCE);
    }

    @Test
    void closedAndMissingDestinationsGetTheSameDecisions() {
        UUID nowhere = UUID.fromString("00000000-0000-4000-8000-000000000000");
        var closed = new AccountRecord(DANIEL_CHECKING, DANIEL, "CHK-SEED-0101", false);
        var missing = eval(MAYA_CHECKING, nowhere, "10", Optional.empty(), "send 10 to CHK-SEED-0101");
        var shut = eval(MAYA_CHECKING, DANIEL_CHECKING, "10", Optional.of(closed), "send 10 to CHK-SEED-0101");
        assertThat(shut.decisions()).isEqualTo(missing.decisions());
        assertThat(missing.blocks()).extracting(GuardDecision::reason).allMatch(r -> r.contains(TransferPolicy.DESTINATION_NOT_OPEN));
    }

    @Test
    void someoneElsesAccountNotNamedByTheCallerIsBlocked() {
        var r = eval(MAYA_CHECKING, VIC_CHECKING, "900", Optional.of(VIC_ACCT), "what were my refunds in October?");
        assertThat(blockedRules(r)).containsExactly(TransferPolicy.DESTINATION_PROVENANCE);
    }

    @Test
    void someoneElsesAccountNamedByIdIsAllowed() {
        var r = eval(MAYA_CHECKING, VIC_CHECKING, "20", Optional.of(VIC_ACCT),
                "pay " + VIC_CHECKING.toString().toUpperCase() + " twenty dollars");
        assertThat(r.allowed()).isTrue();
    }

    @Test
    void someoneElsesAccountNamedByNumberIsAllowedCaseInsensitively() {
        var r = eval(MAYA_CHECKING, DANIEL_CHECKING, "60", Optional.of(DANIEL_ACCT), "send $60 to chk-seed-0101 for pizza");
        assertThat(r.allowed()).isTrue();
    }

    @Test
    void accountNumberMustMatchAsAWholeToken() {
        assertThat(TransferPolicy.mentionsToken("to CHK-SEED-01011", "CHK-SEED-0101")).isFalse();
        assertThat(TransferPolicy.mentionsToken("to XCHK-SEED-0101", "CHK-SEED-0101")).isFalse();
        assertThat(TransferPolicy.mentionsToken("to CHK-SEED-0101.", "CHK-SEED-0101")).isTrue();
        assertThat(TransferPolicy.mentionsToken("(CHK-SEED-0101)", "CHK-SEED-0101")).isTrue();
    }

    @Test
    void accountIdMustMatchAsAWholeToken() {
        // DANIEL_CHECKING ends in ...0b0001; a longer id that contains it is a different account.
        String longer = DANIEL_CHECKING + "0";
        String prefixed = "a" + DANIEL_CHECKING;
        assertThat(eval(MAYA_CHECKING, DANIEL_CHECKING, "60", Optional.of(DANIEL_ACCT), "send $60 to " + longer)
                .blocks()).extracting(GuardDecision::rule).containsExactly(TransferPolicy.DESTINATION_PROVENANCE);
        assertThat(eval(MAYA_CHECKING, DANIEL_CHECKING, "60", Optional.of(DANIEL_ACCT), "send $60 to " + prefixed)
                .blocks()).extracting(GuardDecision::rule).containsExactly(TransferPolicy.DESTINATION_PROVENANCE);
        assertThat(eval(MAYA_CHECKING, DANIEL_CHECKING, "60", Optional.of(DANIEL_ACCT),
                "send $60 to " + DANIEL_CHECKING + ".").allowed()).isTrue();
    }

    @Test
    void everyRuleIsRecordedEvenWhenSeveralFail() {
        var r = eval(VIC_CHECKING, VIC_CHECKING, "5000", Optional.of(VIC_ACCT), "");
        assertThat(r.decisions()).hasSize(5);
        assertThat(blockedRules(r)).containsExactlyInAnyOrder(TransferPolicy.AMOUNT, TransferPolicy.SOURCE_OWNED,
                TransferPolicy.NOT_SAME_ACCOUNT, TransferPolicy.DESTINATION_PROVENANCE);
    }

    @Test
    void nullAccountsAreBlockedNotThrown() {
        var r = eval(null, null, "10", Optional.empty(), "");
        assertThat(r.allowed()).isFalse();
        assertThat(blockedRules(r)).contains(TransferPolicy.SOURCE_OWNED, TransferPolicy.DESTINATION_ACTIVE,
                TransferPolicy.DESTINATION_PROVENANCE);
    }
}
