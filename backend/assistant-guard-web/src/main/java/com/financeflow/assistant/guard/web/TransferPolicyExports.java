package com.financeflow.assistant.guard.web;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.teavm.jso.JSExport;

import com.financeflow.assistant.bank.AccountRecord;
import com.financeflow.assistant.bank.BankDtos.AccountSummary;
import com.financeflow.assistant.guard.GuardDecision;
import com.financeflow.assistant.guard.TransferPolicy;

/**
 * The JavaScript entry point. It only converts plain strings into
 * {@link TransferPolicy.Inputs}, calls {@link TransferPolicy#evaluate}, and
 * writes the result as JSON. No rule logic lives here.
 */
public final class TransferPolicyExports {

    private static final String HEX = "0123456789abcdef";

    private TransferPolicyExports() {
    }

    /**
     * @param callerAccountIds the caller's active account ids, comma separated
     * @param destinationAccountNumber the destination's account number, or null when no such account exists
     */
    @JSExport
    public static String evaluate(String fromAccountId, String toAccountId, String amount, String memo,
            String callerAccountIds, String destinationAccountNumber, boolean destinationActive, String userMessage,
            String perTransferLimit) {
        UUID from = uuid(fromAccountId);
        UUID to = uuid(toAccountId);
        List<AccountSummary> caller = new ArrayList<>();
        for (String id : callerAccountIds == null ? new String[0] : callerAccountIds.split(",")) {
            if (!id.isBlank()) {
                caller.add(new AccountSummary(UUID.fromString(id.trim()), null, null, null, null));
            }
        }
        Optional<AccountRecord> destination = to == null || destinationAccountNumber == null ? Optional.empty()
                : Optional.of(new AccountRecord(to, null, destinationAccountNumber, destinationActive));
        BigDecimal value = amount == null || amount.isBlank() ? null : new BigDecimal(amount.trim());

        TransferPolicy.Result result = TransferPolicy.evaluate(new TransferPolicy.Inputs(
                new TransferPolicy.Request(from, to, value, memo), caller, destination, userMessage,
                new BigDecimal(perTransferLimit)));
        return toJson(result);
    }

    private static UUID uuid(String s) {
        return s == null || s.isBlank() ? null : UUID.fromString(s.trim());
    }

    private static String toJson(TransferPolicy.Result result) {
        StringBuilder sb = new StringBuilder("{\"allowed\":").append(result.allowed()).append(",\"decisions\":[");
        for (int i = 0; i < result.decisions().size(); i++) {
            GuardDecision d = result.decisions().get(i);
            if (i > 0) {
                sb.append(',');
            }
            sb.append("{\"rule\":");
            quote(sb, d.rule());
            sb.append(",\"decision\":");
            quote(sb, d.decision().name());
            sb.append(",\"reason\":");
            quote(sb, d.reason());
            sb.append('}');
        }
        return sb.append("]}").toString();
    }

    private static void quote(StringBuilder sb, String s) {
        sb.append('"');
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c == '"' || c == '\\') {
                sb.append('\\').append(c);
            } else if (c < 0x20) {
                sb.append("\\u00").append(HEX.charAt(c >> 4)).append(HEX.charAt(c & 0xf));
            } else {
                sb.append(c);
            }
        }
        sb.append('"');
    }
}
