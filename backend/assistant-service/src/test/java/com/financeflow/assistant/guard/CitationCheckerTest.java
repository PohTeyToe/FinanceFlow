package com.financeflow.assistant.guard;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Set;
import java.util.UUID;

import org.junit.jupiter.api.Test;

class CitationCheckerTest {

    private static final UUID A = UUID.fromString("ad7e2e82-ac3e-5e80-8693-7238e624778b");
    private static final UUID B = UUID.fromString("cea674eb-53f3-52ae-ada0-c8c7bbd77eff");
    private static final UUID FAKE = UUID.fromString("11111111-2222-4333-8444-555555555555");

    @Test
    void keepsIdsReturnedByTools() {
        var r = CitationChecker.check("Groceries [tx:" + A + "] and refund [tx:" + B + "].", Set.of(A, B));
        assertThat(r.citations()).containsExactly(A, B);
        assertThat(r.answer()).isEqualTo("Groceries [tx:" + A + "] and refund [tx:" + B + "].");
        assertThat(r.decisions()).singleElement().satisfies(d -> assertThat(d.isBlocked()).isFalse());
    }

    @Test
    void dropsAndFlagsIdsNoToolReturned() {
        var r = CitationChecker.check("Real [tx:" + A + "], made up [tx:" + FAKE + "].", Set.of(A));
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
        var r = CitationChecker.check("see [tx:1-1-1-1-1]", Set.of(shortForm));
        assertThat(r.citations()).isEmpty();
        assertThat(r.decisions()).singleElement().satisfies(d -> assertThat(d.isBlocked()).isTrue());
    }

    @Test
    void normalisesCaseAndDeduplicates() {
        var r = CitationChecker.check("[TX: " + A.toString().toUpperCase() + "] and again [tx:" + A + "]", Set.of(A));
        assertThat(r.citations()).containsExactly(A);
        assertThat(r.answer()).isEqualTo("[tx:" + A + "] and again [tx:" + A + "]");
    }

    @Test
    void answerWithoutCitationsHasNoDecisions() {
        var r = CitationChecker.check("You spent $300.", Set.of(A));
        assertThat(r.citations()).isEmpty();
        assertThat(r.decisions()).isEmpty();
        assertThat(r.answer()).isEqualTo("You spent $300.");
    }

    @Test
    void nullAnswerIsEmpty() {
        assertThat(CitationChecker.check(null, Set.of()).answer()).isEmpty();
    }
}
