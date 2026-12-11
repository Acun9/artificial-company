package tr.artificialcompany;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

class LocalCodexJobRunnerTest {
    @TempDir Path root;

    @Test
    void returnsTheFinalAnswerSeparatelyFromBoundedDiagnosticLogs() {
        var runner = new LocalCodexJobRunner(root, Duration.ofSeconds(2), 32,
                (job, answerFile) -> javaChild(OutputChild.class, answerFile.toString()));

        var result = runner.run(new LocalCodexJobRunner.Job(root, "gpt-6.2-sol", "Do the scoped work"));

        assertEquals(LocalCodexJobRunner.Outcome.SUCCEEDED, result.outcome());
        assertEquals(0, result.exitCode());
        assertEquals("final answer", result.finalAnswer());
        assertEquals("01234567890123456789012345678901", result.logs());
        assertTrue(result.logsTruncated());
    }

    @Test
    void rejectsWorkOutsideTheAllowedRootBeforeStartingAnything() {
        var runner = new LocalCodexJobRunner(root, Duration.ofSeconds(2), 100,
                (job, answerFile) -> { throw new AssertionError("must not start"); });

        assertThrows(IllegalArgumentException.class,
                () -> runner.run(new LocalCodexJobRunner.Job(root.resolve("..").normalize(), "gpt-6.2-sol", "work")));
    }

    @Test
    void timesOutAndTerminatesTheLocalProcess() {
        var runner = new LocalCodexJobRunner(root, Duration.ofMillis(100), 100,
                (job, answerFile) -> javaChild(SleepingChild.class));

        var result = runner.run(new LocalCodexJobRunner.Job(root, "gpt-6.2-sol", "work"));

        assertEquals(LocalCodexJobRunner.Outcome.TIMED_OUT, result.outcome());
        assertFalse(result.logsTruncated());
    }

    @Test
    void buildsAnEphemeralReadOnlyCodexExecWithoutUserConfigurationOrTools() throws Exception {
        Path answerFile = root.resolve("answer.txt");
        var command = LocalCodexJobRunner.codexCommand(
                new LocalCodexJobRunner.Job(root, "gpt-6.2-sol", "work"), answerFile).command();

        assertEquals(java.util.List.of("codex", "exec", "--json", "--ignore-user-config", "--ignore-rules", "--ephemeral", "--skip-git-repo-check",
                "--sandbox", "read-only", "--disable", "shell_tool", "--disable", "apps", "--disable", "plugins",
                "--disable", "browser_use", "--disable", "computer_use", "--disable", "image_generation",
                "--disable", "skill_search", "--disable", "tool_suggest", "--disable", "standalone_web_search",
                "--config", "web_search=\"disabled\"", "--disable", "view_image", "--disable", "sleep_tool",
                "--disable", "hooks", "--disable", "remote_plugin",
                "--model", "gpt-6.2-sol", "--cd", root.toRealPath().toString(),
                "--output-last-message", answerFile.toString(), "-"), command);
    }

    @Test
    void removesUnneededInheritedEnvironmentVariables() {
        var runner = new LocalCodexJobRunner(root, Duration.ofSeconds(2), 100,
                (job, answerFile) -> {
                    var command = javaChild(EnvironmentChild.class);
                    command.environment().put("AC_TEST_SECRET", "must-not-leak");
                    return command;
                });

        var result = runner.run(new LocalCodexJobRunner.Job(root, "gpt-6.2-sol", "work"));

        assertEquals("missing", result.logs());
    }

    private static ProcessBuilder javaChild(Class<?> child, String... arguments) {
        var javaExecutable = Path.of(System.getProperty("java.home"), "bin", "java").toString();
        var command = new java.util.ArrayList<>(java.util.List.of(
                javaExecutable, "-cp", System.getProperty("java.class.path"), child.getName()));
        command.addAll(java.util.List.of(arguments));
        return new ProcessBuilder(command);
    }

    public static final class OutputChild {
        public static void main(String[] args) throws Exception {
            System.out.print("0123456789012345678901234567890123456789");
            Files.writeString(Path.of(args[0]), "final answer", StandardCharsets.UTF_8);
        }
    }

    public static final class SleepingChild {
        public static void main(String[] args) throws Exception {
            Thread.sleep(30_000);
        }
    }

    public static final class EnvironmentChild {
        public static void main(String[] args) {
            System.out.print(System.getenv("AC_TEST_SECRET") == null ? "missing" : "inherited");
        }
    }
}
