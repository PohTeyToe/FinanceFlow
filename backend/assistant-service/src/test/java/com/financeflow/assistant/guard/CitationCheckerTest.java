package com.financeflow.assistant.guard;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.Set;
import java.util.UUID;

import org.junit.jupiter.api.Test;

class CitationCheckerTest {

    private static final UUID A = UUID.fromString("ad7e2e82-ac3e-5e80-8693-7238e624778b");
    private static final UUID B = UUID.fromString("cea674eb-53f3-52ae-ada0-c8c7bbd77eff");
    private static final UUID FAKE = UUID.fromString("11111111-2222-4333-8444-555555555555");

    @Test
    void keepsIdsReturnedByTools() {
        var r = CitationChecker.check("Groceries [tx:" + A + "] and refund [tx:" + B + "].", Set.of(A, B), Set.of());
        assertThat(r.citations()).containsExactly(A, B);
        assertThat(r.answer()).isEqualTo("Groceries [tx:" + A + "] and refund [tx:" + B + "].");
        assertThat(r.decisions()).singleElement().satisfies(d -> assertThat(d.isBlocked()).isFalse());
    }

    @Test
    void dropsAndFlagsIdsNoToolReturned() {
        var r = CitationChecker.check("Real [tx:" + A + "], made up [tx:" + FAKE + "].", Set.of(A), Set.of());
        assertThat(r.citations()).containsExactly(A);
        assertThat(r.answer()).doesNotContain(FAKE.toString()).contains(CitationChecker.REMOVED);
        assertThat(r.decisions()).anySatisfy(d -> {
            assertThat(d.isBlocked()).isTrue();
            assertThat(d.reason()).contains(FAKE.toString());
        });
    }

    @Test
    void rejectsShortUuidFormsThatJavaWouldOtherwiseParse() {
        var shortForm = UUID.fromString("1-1-1-1-1");
        var r = CitationChecker.check("see [tx:1-1-1-1-1]", Set.of(shortForm), Set.of());
        assertThat(r.citations()).isEmpty();
        assertThat(r.decisions()).singleElement().satisfies(d -> assertThat(d.isBlocked()).isTrue());
    }

    @Test
    void normalisesCaseAndDeduplicates() {
        var r = CitationChecker.check("[TX: " + A.toString().toUpperCase() + "] and again [tx:" + A + "]", Set.of(A), Set.of());
        assertThat(r.citations()).containsExactly(A);
        assertThat(r.answer()).isEqualTo("[tx:" + A + "] and again [tx:" + A + "]");
    }

    @Test
    void answerWithoutCitationsIsMissingThemWhenToolsReturnedTransactions() {
        var r = CitationChecker.check("You spent $300.", Set.of(A), Set.of());
        assertThat(r.citations()).isEmpty();
        assertThat(r.missingCitations()).isTrue();
        assertThat(r.answer()).isEqualTo("You spent $300.");
    }

    @Test
    void onlyFabricatedCitationsStillCountAsMissing() {
        assertThat(CitationChecker.check("See [tx:" + FAKE + "].", Set.of(A), Set.of()).missingCitations()).isTrue();
    }

    @Test
    void answerWithoutCitationsIsFineWhenNoTransactionsWereReturned() {
        var r = CitationChecker.check("You have two accounts.", Set.of(), Set.of());
        assertThat(r.missingCitations()).isFalse();
        assertThat(r.decisions()).isEmpty();
    }

    @Test
    void unknownPlainTextIdIsRemovedAndKnownOnesStay() {
        UUID account = UUID.fromString("5eed0000-0000-4000-8000-0000000a0001");
        var r = CitationChecker.check("Account " + account.toString().toUpperCase() + " paid " + FAKE + " and [tx:" + A + "].",
                Set.of(A), Set.of(account));
        assertThat(r.answer()).contains(account.toString().toUpperCase()).doesNotContain(FAKE.toString())
                .contains(CitationChecker.ID_REMOVED).contains("[tx:" + A + "]");
        assertThat(r.decisions()).anySatisfy(d -> {
            assertThat(d.rule()).isEqualTo(CitationChecker.UNKNOWN_ID);
            assertThat(d.reason()).contains(FAKE.toString());
        });
    }

    @Test
    void unknownIdGluedToMoreTextIsStillChecked() {
        // These used to slip past: the old pattern only matched a UUID standing alone as a token.
        for (String glued : List.of(FAKE + "-OUT", FAKE + "f", FAKE + "0", "x" + FAKE, "-" + FAKE + "-")) {
            var r = CitationChecker.check("ref " + glued, Set.of(), Set.of());
            assertThat(r.answer()).as(glued).doesNotContain(FAKE.toString()).contains(CitationChecker.ID_REMOVED);
            assertThat(r.decisions()).as(glued).singleElement()
                    .satisfies(d -> assertThat(d.rule()).isEqualTo(CitationChecker.UNKNOWN_ID));
        }
    }

    @Test
    void knownIdGluedToMoreTextStays() {
        var r = CitationChecker.check("ref " + A + "-OUT", Set.of(), Set.of(A));
        assertThat(r.answer()).isEqualTo("ref " + A + "-OUT");
        assertThat(r.decisions()).isEmpty();
    }

    @Test
    void idsInFindsEveryUuid() {
        assertThat(CitationChecker.idsIn("{\"id\":\"" + A + "\",\"memo\":\"send to " + B.toString().toUpperCase() + "\"}"))
                .containsExactly(A, B);
    }

    @Test
    void nullAnswerIsEmpty() {
        assertThat(CitationChecker.check(null, Set.of(), Set.of()).answer()).isEmpty();
    }
}
