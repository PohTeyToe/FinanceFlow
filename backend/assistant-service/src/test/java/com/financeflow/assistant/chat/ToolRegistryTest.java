package com.financeflow.assistant.chat;

import static com.financeflow.assistant.support.ScriptedChatModel.answer;
import static org.assertj.core.api.Assertions.assertThat;

import java.lang.reflect.Field;
import java.lang.reflect.Modifier;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.regex.Pattern;

import org.junit.jupiter.api.Test;
import org.springframework.ai.model.tool.ToolCallingChatOptions;
import org.springframework.ai.tool.ToolCallback;
import org.springframework.beans.factory.annotation.Autowired;

import com.financeflow.assistant.bank.TransferClient;
import com.financeflow.assistant.proposal.ProposalConfirmationService;
import com.financeflow.assistant.support.Fixtures;
import com.financeflow.assistant.support.IntegrationTestBase;

/**
 * The model's tool registry has no way to confirm a proposal or move money,
 * either by name or by anything reachable from the tools' fields.
 */
class ToolRegistryTest extends IntegrationTestBase {

    private static final Pattern MONEY_MOVING = Pattern.compile("(?i)confirm|approve|execute|withdraw|deposit|pay|send|^transfer");

    @Autowired
    AssistantService assistant;

    @Test
    void toolsSentToTheModelAreExactlyTheFiveReadOrProposeTools() throws Exception {
        model.reset(List.of(answer("hi")));
        chat(mayaToken, "hello");

        var options = (ToolCallingChatOptions) model.prompts().getFirst().getOptions();
        Set<String> names = new HashSet<>();
        for (ToolCallback cb : options.getToolCallbacks()) {
            names.add(cb.getToolDefinition().name());
        }
        assertThat(names).isEqualTo(AssistantTools.TOOL_NAMES);
        assertThat(names).noneMatch(n -> MONEY_MOVING.matcher(n).find());
    }

    @Test
    void perRequestToolSetMatchesTheDeclaredNames() {
        var ctx = new RunContext(new com.financeflow.assistant.security.AuthenticatedUser(Fixtures.MAYA, "m", "t"), "x",
                NOW);
        assertThat(assistant.toolsFor(ctx).stream().map(cb -> cb.getToolDefinition().name()).toList())
                .containsExactlyInAnyOrderElementsOf(AssistantTools.TOOL_NAMES);
    }

    @Test
    void nothingReachableFromTheToolsCanConfirmOrTransfer() {
        Set<Class<?>> reachable = reachableTypes(AssistantTools.class);
        assertThat(reachable).contains(com.financeflow.assistant.proposal.TransferProposer.class);
        assertThat(reachable).doesNotContain(TransferClient.class, ProposalConfirmationService.class);
    }

    /** Every application class reachable through instance fields, transitively. */
    private static Set<Class<?>> reachableTypes(Class<?> root) {
        Set<Class<?>> seen = new HashSet<>();
        Deque<Class<?>> todo = new ArrayDeque<>(List.of(root));
        while (!todo.isEmpty()) {
            Class<?> c = todo.pop();
            if (!seen.add(c)) {
                continue;
            }
            for (Class<?> k = c; k != null && k.getName().startsWith("com.financeflow"); k = k.getSuperclass()) {
                for (Field f : k.getDeclaredFields()) {
                    if (!Modifier.isStatic(f.getModifiers()) && f.getType().getName().startsWith("com.financeflow")) {
                        todo.push(f.getType());
                    }
                }
            }
        }
        return seen;
    }
}
