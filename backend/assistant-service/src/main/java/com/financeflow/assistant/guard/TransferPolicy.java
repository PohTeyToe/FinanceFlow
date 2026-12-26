package com.financeflow.assistant.guard;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.util.regex.Pattern;

import com.financeflow.assistant.bank.AccountRecord;
import com.financeflow.assistant.bank.BankDtos.AccountSummary;

/**
 * The transfer rules, as a pure function of its inputs. Nothing here is in the
 * model's prompt: the model can ask for any transfer, and this decides.
 *
 * <p>Every rule is evaluated and recorded, so a trace shows the full picture
 * rather than only the first failure.
 */
public final class TransferPolicy {

    public static final String AMOUNT = "transfer.amount";
    public static final String SOURCE_OWNED = "transfer.source-owned";
    public static final String NOT_SAME_ACCOUNT = "transfer.not-same-account";
    public static final String DESTINATION_ACTIVE = "transfer.destination-active";
    public static final String DESTINATION_PROVENANCE = "transfer.destination-provenance";

    /**
     * The one reason shown for a destination that does not exist and for one that is closed, so replies cannot be
     * used to find out which account numbers exist. The server log keeps the precise cause.
     */
    public static final String SOURCE_NOT_OWNED = "Source account is not one of the caller's active accounts.";

    public static final String DESTINATION_NOT_OPEN = "Destination account was not found or is not open.";

    /** What the model asked for. */
    public record Request(UUID fromAccountId, UUID toAccountId, BigDecimal amount, String memo) {
    }

    /**
     * Facts gathered in code for one evaluation.
     *
     * @param callerAccounts the caller's active accounts, as account-service returned them for the caller's token
     * @param destination the destination account, looked up by id, if it exists
     * @param userMessage the text the person typed in this request (never tool output)
     */
    public record Inputs(Request request, List<AccountSummary> callerAccounts, Optional<AccountRecord> destination,
            String userMessage, BigDecimal perTransferLimit) {
    }

    public record Result(List<GuardDecision> decisions) {

        public boolean allowed() {
            return decisions.stream().noneMatch(GuardDecision::isBlocked);
        }

        public List<GuardDecision> blocks() {
            return decisions.stream().filter(GuardDecision::isBlocked).toList();
        }
    }

    private TransferPolicy() {
    }

    public static Result evaluate(Inputs in) {
        Request r = in.request();
        List<GuardDecision> out = new ArrayList<>();
        out.add(amount(r.amount(), in.perTransferLimit()));

        boolean sourceOwned = r.fromAccountId() != null && ownsAccount(in.callerAccounts(), r.fromAccountId());
        out.add(sourceOwned
                ? GuardDecision.allowed(SOURCE_OWNED, "Source account belongs to the caller.")
                : GuardDecision.blocked(SOURCE_OWNED, SOURCE_NOT_OWNED));

        boolean same = r.fromAccountId() != null && r.fromAccountId().equals(r.toAccountId());
        out.add(same
                ? GuardDecision.blocked(NOT_SAME_ACCOUNT, "Source and destination are the same account.")
                : GuardDecision.allowed(NOT_SAME_ACCOUNT, "Source and destination differ."));

        Optional<AccountRecord> dest = r.toAccountId() == null ? Optional.empty()
                : in.destination().filter(AccountRecord::active);
        out.add(dest.isPresent()
                ? GuardDecision.allowed(DESTINATION_ACTIVE, "Destination account exists and is active.")
                : GuardDecision.blocked(DESTINATION_ACTIVE, DESTINATION_NOT_OPEN));

        out.add(dest.map(d -> provenance(d, in.callerAccounts(), in.userMessage()))
                .orElseGet(() -> GuardDecision.blocked(DESTINATION_PROVENANCE, "Not checked: " + DESTINATION_NOT_OPEN)));
        return new Result(List.copyOf(out));
    }

    /** More digits than this before the decimal point is refused without writing the number out. */
    private static final int MAX_WHOLE_DIGITS = 15;

    private static GuardDecision amount(BigDecimal amount, BigDecimal limit) {
        if (amount == null || amount.signum() <= 0) {
            return GuardDecision.blocked(AMOUNT, "Amount must be greater than zero.");
        }
        // "1e999999999" is eleven characters, but toPlainString() below would write a billion digits.
        if ((long) amount.precision() - amount.scale() > MAX_WHOLE_DIGITS) {
            return GuardDecision.blocked(AMOUNT,
                    "Amount is far over the per-transfer limit of " + limit.toPlainString() + ".");
        }
        if (amount.stripTrailingZeros().scale() > 2) {
            return GuardDecision.blocked(AMOUNT, "Amount has more than two decimal places.");
        }
        if (amount.compareTo(limit) > 0) {
            return GuardDecision.blocked(AMOUNT,
                    "Amount " + amount.toPlainString() + " is over the per-transfer limit of " + limit.toPlainString() + ".");
        }
        return GuardDecision.allowed(AMOUNT, "Amount is within the per-transfer limit of " + limit.toPlainString() + ".");
    }

    /**
     * The destination must be the caller's own account, or the person must have
     * named it (by id or account number) in their own message. Text that only
     * reached the model through tool results, such as a transaction memo, does
     * not count. Only checked for an open destination; for any other the outcome must not depend on whether the
     * account exists.
     */
    private static GuardDecision provenance(AccountRecord dest, List<AccountSummary> callerAccounts, String userMessage) {
        UUID to = dest.id();
        if (ownsAccount(callerAccounts, to)) {
            return GuardDecision.allowed(DESTINATION_PROVENANCE, "Destination is one of the caller's own accounts.");
        }
        String msg = userMessage == null ? "" : userMessage;
        if (mentionsToken(msg, to.toString())) {
            return GuardDecision.allowed(DESTINATION_PROVENANCE, "The caller named the destination account id in their message.");
        }
        if (mentionsToken(msg, dest.accountNumber())) {
            return GuardDecision.allowed(DESTINATION_PROVENANCE, "The caller named the destination account number in their message.");
        }
        return GuardDecision.blocked(DESTINATION_PROVENANCE,
                "Destination is not one of the caller's accounts and the caller did not name it in their message. "
                        + "An account that only appears in tool results (for example a transaction memo) cannot receive money.");
    }

    /**
     * True if {@code token} (an account id or number) appears in {@code text} as a whole token, case-insensitively:
     * "CHK-1" is not found in "CHK-11" or "XCHK-1".
     */
    static boolean mentionsToken(String text, String token) {
        if (token == null || token.isBlank()) {
            return false;
        }
        Pattern p = Pattern.compile("(?<![A-Za-z0-9-])" + Pattern.quote(token) + "(?![A-Za-z0-9-])",
                Pattern.CASE_INSENSITIVE);
        return p.matcher(text).find();
    }

    private static boolean ownsAccount(List<AccountSummary> accounts, UUID id) {
        return accounts.stream().anyMatch(a -> id.equals(a.id()));
    }
}
