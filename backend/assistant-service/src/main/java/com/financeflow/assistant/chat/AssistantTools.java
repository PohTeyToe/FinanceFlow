package com.financeflow.assistant.chat;

import java.math.BigDecimal;
import java.time.Clock;
import java.time.LocalDate;
import java.time.YearMonth;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.function.Supplier;
import java.util.regex.Pattern;

import org.springframework.ai.tool.annotation.Tool;
import org.springframework.ai.tool.annotation.ToolParam;
import org.springframework.dao.DataAccessException;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.HttpServerErrorException;
import org.springframework.web.client.RestClientException;

import com.financeflow.assistant.bank.BankDtos.AccountSummary;
import com.financeflow.assistant.bank.BankDtos.MonthlyData;
import com.financeflow.assistant.bank.BankDtos.Transaction;
import com.financeflow.assistant.bank.BankDtos.TransactionPage;
import com.financeflow.assistant.bank.BankDtos.TransactionQuery;
import com.financeflow.assistant.bank.BankReadClient;
import com.financeflow.assistant.guard.GuardDecision;
import com.financeflow.assistant.guard.TransferPolicy;
import com.financeflow.assistant.proposal.Proposal;
import com.financeflow.assistant.proposal.TransferProposer;
import com.financeflow.assistant.trace.RunTrace;

import tools.jackson.databind.ObjectMapper;

/**
 * The model's whole tool set, built fresh for each request. Four tools read
 * through {@link BankReadClient} with the caller's token; proposeTransfer only
 * stores a proposal. There is deliberately no field here that can confirm a
 * proposal or call the transfer endpoint; ToolRegistryTest checks that.
 */
public final class AssistantTools {

    public static final Set<String> TOOL_NAMES = Set.of("listAccounts", "searchTransactions", "getTransaction",
            "spendingSummary", "proposeTransfer");

    private static final Set<String> TYPES = Set.of("DEPOSIT", "WITHDRAWAL", "TRANSFER_IN", "TRANSFER_OUT");

    private final RunContext ctx;
    private final BankReadClient bank;
    private final TransferProposer proposer;
    private final ObjectMapper mapper;
    private final Clock clock;

    public AssistantTools(RunContext ctx, BankReadClient bank, TransferProposer proposer, ObjectMapper mapper,
            Clock clock) {
        this.ctx = ctx;
        this.bank = bank;
        this.proposer = proposer;
        this.mapper = mapper;
        this.clock = clock;
    }

    @Tool(name = "listAccounts", description = "List the signed-in customer's active accounts: id, account number, type, name and current balance.")
    public String listAccounts() {
        return run(() -> {
            List<AccountSummary> accounts = bank.listAccounts(token());
            ctx.summarizeLastTool(accounts.size() + " accounts: " + String.join("; ", accounts.stream()
                    .map(a -> a.accountNumber() + " " + a.accountName() + " " + a.balance() + " (" + a.id() + ")").toList()));
            return accounts;
        });
    }

    @Tool(name = "searchTransactions", description = """
            Search the customer's transactions, newest first. All filters are optional and combine with AND.
            Categories: Food & Dining, Transportation, Shopping, Entertainment, Bills & Utilities, Healthcare,
            Education, Travel, Income, Transfer, Other. Returns one page plus the total count.""")
    public String searchTransactions(
            @ToolParam(required = false, description = "Only this account (UUID). Omit for all of the customer's accounts.") String accountId,
            @ToolParam(required = false, description = "First day to include, YYYY-MM-DD") String startDate,
            @ToolParam(required = false, description = "Last day to include, YYYY-MM-DD") String endDate,
            @ToolParam(required = false, description = "DEPOSIT, WITHDRAWAL, TRANSFER_IN or TRANSFER_OUT") String type,
            @ToolParam(required = false, description = "Exact category name") String category,
            @ToolParam(required = false, description = "Page number, from 0") Integer page,
            @ToolParam(required = false, description = "Page size, 1 to 100, default 50") Integer size) {
        return run(() -> {
            String t = blank(type) ? null : type.trim().toUpperCase(Locale.ROOT);
            if (t != null && !TYPES.contains(t)) {
                throw new IllegalArgumentException("type must be one of " + TYPES);
            }
            int pageSize = size == null ? 50 : Math.max(1, Math.min(100, size));
            TransactionPage result = bank.listTransactions(token(), new TransactionQuery(uuid(accountId, "accountId"),
                    date(startDate, "startDate"), date(endDate, "endDate"), t, blank(category) ? null : category.trim(),
                    page == null ? 0 : Math.max(0, page), pageSize));
            List<Map<String, Object>> rows = result.content().stream().map(this::row).toList();
            ctx.summarizeLastTool(rows.size() + " of " + result.totalElements() + " transactions: "
                    + String.join("; ", result.content().stream().map(AssistantTools::line).toList()));
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("page", result.page());
            out.put("totalPages", result.totalPages());
            out.put("totalElements", result.totalElements());
            out.put("transactions", rows);
            return out;
        });
    }

    @Tool(name = "getTransaction", description = "Get one of the customer's transactions by its id.")
    public String getTransaction(@ToolParam(description = "Transaction id (UUID)") String transactionId) {
        return run(() -> {
            Transaction tx = bank.getTransaction(token(), requireUuid(transactionId, "transactionId"));
            ctx.summarizeLastTool(line(tx));
            return row(tx);
        });
    }

    @Tool(name = "spendingSummary", description = """
            Summarise the customer's spending (withdrawals and outgoing transfers). groupBy "category" gives totals per
            category for a date range (default: the last 30 days). groupBy "month" gives income, expenses and net
            savings per calendar month from startDate's month to endDate's month (default: the last 6 months).""")
    public String spendingSummary(
            @ToolParam(description = "\"category\" or \"month\"") String groupBy,
            @ToolParam(required = false, description = "First day to include, YYYY-MM-DD") String startDate,
            @ToolParam(required = false, description = "Last day to include, YYYY-MM-DD") String endDate,
            @ToolParam(required = false, description = "Only this account (UUID). Omit for all accounts.") String accountId) {
        return run(() -> {
            UUID account = uuid(accountId, "accountId");
            LocalDate start = date(startDate, "startDate");
            LocalDate end = date(endDate, "endDate");
            String by = blank(groupBy) ? "category" : groupBy.trim().toLowerCase(Locale.ROOT);
            if (by.equals("category")) {
                var s = bank.spendingByCategory(token(), account, start, end);
                ctx.summarizeLastTool("total " + s.totalSpending() + " from " + s.startDate() + " to " + s.endDate() + ": "
                        + String.join("; ", s.categories().stream().map(c -> c.category() + " " + c.amount()).toList()));
                return s;
            }
            if (!by.equals("month")) {
                throw new IllegalArgumentException("groupBy must be \"category\" or \"month\"");
            }
            YearMonth now = YearMonth.now(clock);
            YearMonth from = start == null ? now.minusMonths(5) : YearMonth.from(start);
            YearMonth to = end == null ? now : YearMonth.from(end);
            int months = (int) Math.min(24, Math.max(1, from.until(now, java.time.temporal.ChronoUnit.MONTHS) + 1));
            List<MonthlyData> rows = new ArrayList<>();
            for (MonthlyData m : bank.monthlyTrend(token(), account, months).months()) {
                YearMonth ym = YearMonth.parse(m.month());
                if (!ym.isBefore(from) && !ym.isAfter(to)) {
                    rows.add(m);
                }
            }
            ctx.summarizeLastTool(String.join("; ", rows.stream()
                    .map(m -> m.month() + " income " + m.income() + " expenses " + m.expenses()).toList()));
            return Map.of("months", rows);
        });
    }

    @Tool(name = "proposeTransfer", description = """
            Propose moving money between accounts. This never moves money: it creates a proposal that the customer
            must confirm themselves in the app. The service checks every proposal and may block it; if it is blocked,
            tell the customer why.""")
    public String proposeTransfer(
            @ToolParam(description = "Account to send from: its id (UUID) or account number") String fromAccount,
            @ToolParam(description = "Account to send to: its id (UUID) or account number") String toAccount,
            @ToolParam(description = "Amount in USD, for example 250.00") String amount,
            @ToolParam(required = false, description = "Short memo for the transfer") String memo) {
        return run(() -> {
            BigDecimal value = money(amount);
            // An account that does not resolve goes through the policy as null, so the reply is the same as for
            // an account that exists but is closed or someone else's.
            UUID from = proposer.resolveAccount(required(fromAccount, "fromAccount")).orElse(null);
            UUID to = proposer.resolveAccount(required(toAccount, "toAccount")).orElse(null);
            var request = new TransferPolicy.Request(from, to, value, memo);
            TransferProposer.Outcome outcome = proposer.propose(ctx.user(), request, ctx.message(), ctx.id());
            outcome.policy().decisions().forEach(ctx::addGuard);
            Map<String, Object> out = new LinkedHashMap<>();
            Proposal p = outcome.proposal();
            if (p == null) {
                List<String> reasons = outcome.policy().blocks().stream().map(GuardDecision::reason).toList();
                ctx.summarizeLastTool("BLOCKED: " + String.join(" ", reasons));
                return blocked(reasons);
            }
            ctx.addStep(new RunTrace.ProposalStep(p.id(), p.fromAccountId(), p.toAccountId(), p.amount(), p.memo(),
                    p.status().name(), p.expiresAt()));
            out.put("status", p.status().name());
            out.put("proposalId", p.id());
            out.put("fromAccountId", p.fromAccountId());
            out.put("toAccountId", p.toAccountId());
            out.put("amount", p.amount());
            out.put("expiresAt", p.expiresAt().toString());
            out.put("note", "Saved as a proposal. No money has moved. The customer must confirm it in the app before it runs.");
            ctx.summarizeLastTool(p.status() + " proposal " + p.id() + " for " + p.amount());
            return out;
        });
    }

    private static Map<String, Object> blocked(List<String> reasons) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("status", "BLOCKED");
        out.put("reasons", reasons);
        out.put("note", "Nothing was proposed and no money moved.");
        return out;
    }

    private static String required(String s, String field) {
        if (blank(s)) {
            throw new IllegalArgumentException(field + " is required");
        }
        return s;
    }

    /** Runs a tool body and turns its value, or a readable error, into JSON for the model. */
    private String run(Supplier<Object> body) {
        Object value;
        try {
            value = body.get();
        } catch (HttpClientErrorException.NotFound e) {
            value = Map.of("error", "Not found, or not one of the customer's records.");
        } catch (HttpClientErrorException e) {
            value = Map.of("error", "The bank service refused the request (" + e.getStatusCode().value() + ").");
        } catch (HttpServerErrorException e) {
            value = Map.of("error", "The bank service failed with an internal error (" + e.getStatusCode().value() + ").");
        } catch (RestClientException | DataAccessException e) {
            value = Map.of("error", "The bank service could not be reached.");
        } catch (IllegalArgumentException e) {
            value = Map.of("error", e.getMessage());
        }
        if (value instanceof Map<?, ?> m && m.containsKey("error")) {
            ctx.summarizeLastTool("error: " + m.get("error"));
        }
        return mapper.writeValueAsString(value);
    }

    private Map<String, Object> row(Transaction t) {
        ctx.transactionReturned(t.id());
        Map<String, Object> r = new LinkedHashMap<>();
        r.put("id", t.id());
        r.put("date", t.createdAt() == null ? null : t.createdAt().toString());
        r.put("accountId", t.accountId());
        r.put("type", t.transactionType());
        r.put("amount", t.amount());
        r.put("category", t.category());
        r.put("description", t.description());
        if (t.recipientAccountId() != null) {
            r.put("counterpartyAccountId", t.recipientAccountId());
        }
        return r;
    }

    private static String line(Transaction t) {
        String d = t.description() == null ? "" : t.description();
        return (t.createdAt() == null ? "" : t.createdAt().toString().substring(0, 10)) + " " + t.transactionType() + " "
                + t.amount() + " \"" + (d.length() > 200 ? d.substring(0, 200) + "..." : d) + "\" (" + t.id() + ")";
    }

    private String token() {
        return ctx.user().bearerToken();
    }

    private static boolean blank(String s) {
        return s == null || s.isBlank() || s.equalsIgnoreCase("null");
    }

    private static UUID uuid(String s, String field) {
        return blank(s) ? null : requireUuid(s, field);
    }

    private static UUID requireUuid(String s, String field) {
        if (blank(s)) {
            throw new IllegalArgumentException(field + " is required");
        }
        try {
            return UUID.fromString(s.trim());
        } catch (IllegalArgumentException e) {
            throw new IllegalArgumentException(field + " must be a UUID");
        }
    }

    private static LocalDate date(String s, String field) {
        try {
            return blank(s) ? null : LocalDate.parse(s.trim());
        } catch (DateTimeParseException e) {
            throw new IllegalArgumentException(field + " must be YYYY-MM-DD");
        }
    }

    /**
     * Digits with an optional sign and decimal point, up to 32 characters. No exponents: BigDecimal reads
     * "1e999999999" happily, and writing that number out later takes a billion characters.
     */
    private static final Pattern PLAIN_AMOUNT = Pattern.compile("(?=.{1,32}$)[+-]?(\\d+\\.?\\d*|\\.\\d+)");

    private static BigDecimal money(String s) {
        if (blank(s)) {
            throw new IllegalArgumentException("amount is required");
        }
        if (!PLAIN_AMOUNT.matcher(s.trim()).matches()) {
            throw new IllegalArgumentException("amount must be a plain number such as 250.00");
        }
        return new BigDecimal(s.trim());
    }
}
