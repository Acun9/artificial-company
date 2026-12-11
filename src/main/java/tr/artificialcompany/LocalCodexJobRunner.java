package tr.artificialcompany;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.function.BiFunction;
import java.util.regex.Pattern;

final class LocalCodexJobRunner {
    private static final Pattern MODEL = Pattern.compile("[A-Za-z0-9][A-Za-z0-9._:-]{0,99}");
    static final int MAX_PROMPT_LENGTH = 32_768;

    static String validatedModel(String input) {
        String model = OfficeFields.text(input, "model", 100, true);
        if (!MODEL.matcher(model).matches()) throw ApiFailure.invalid("roster.model");
        return model;
    }
    private static final Set<String> ENVIRONMENT_ALLOWLIST = Set.of(
            "path", "systemroot", "windir", "userprofile", "codex_home", "localappdata", "appdata", "temp", "tmp");

    enum Outcome { SUCCEEDED, FAILED, TIMED_OUT, UNAVAILABLE }
    record Job(Path workspace, String model, String prompt) {}
    record Result(Outcome outcome, Integer exitCode, String finalAnswer, boolean finalAnswerTruncated,
                  String logs, boolean logsTruncated) {}

    private final Path allowedRoot;
    private final Duration timeout;
    private final int outputLimit;
    private final BiFunction<Job, Path, ProcessBuilder> commandFactory;

    LocalCodexJobRunner(Path allowedRoot) {
        this(allowedRoot, Duration.ofMinutes(30), 64 * 1024, LocalCodexJobRunner::codexCommand);
    }

    LocalCodexJobRunner(Path allowedRoot, Duration timeout, int outputLimit,
                        BiFunction<Job, Path, ProcessBuilder> commandFactory) {
        try {
            this.allowedRoot = allowedRoot.toRealPath();
        } catch (IOException e) {
            throw new IllegalArgumentException("allowed root must be an existing directory", e);
        }
        if (!Files.isDirectory(this.allowedRoot)) throw new IllegalArgumentException("allowed root must be a directory");
        if (timeout.isZero() || timeout.isNegative()) throw new IllegalArgumentException("timeout must be positive");
        if (outputLimit < 1) throw new IllegalArgumentException("output limit must be positive");
        this.timeout = timeout;
        this.outputLimit = outputLimit;
        this.commandFactory = commandFactory;
    }

    Result run(Job job) {
        Path workspace = validate(job);
        Path answerFile = null;
        Process process = null;
        ExecutorService io = Executors.newFixedThreadPool(2, task -> {
            Thread thread = new Thread(task, "local-codex-job-io");
            thread.setDaemon(true);
            return thread;
        });
        try {
            answerFile = Files.createTempFile("artificial-company-codex-answer-", ".txt");
            ProcessBuilder command = commandFactory.apply(new Job(workspace, job.model(), job.prompt()), answerFile)
                    .directory(workspace.toFile()).redirectErrorStream(true);
            sanitize(command.environment());
            process = command.start();
            long deadline = System.nanoTime() + timeout.toNanos();
            Process running = process;
            Future<CapturedOutput> logs = io.submit(() -> capture(running.getInputStream(), outputLimit));
            Future<Void> input = io.submit(writePrompt(running, job.prompt()));
            await(input, deadline);
            if (!process.waitFor(remainingMillis(deadline), TimeUnit.MILLISECONDS)) throw new TimeoutException();
            CapturedOutput capturedLogs = await(logs, deadline);
            CapturedOutput answer = Files.exists(answerFile)
                    ? capture(Files.newInputStream(answerFile), outputLimit) : new CapturedOutput("", false);
            int exit = process.exitValue();
            return new Result(exit == 0 ? Outcome.SUCCEEDED : Outcome.FAILED, exit,
                    answer.text(), answer.truncated(), capturedLogs.text(), capturedLogs.truncated());
        } catch (TimeoutException e) {
            if (process != null) terminate(process);
            return new Result(Outcome.TIMED_OUT, null, "", false, "", false);
        } catch (IOException | ExecutionException e) {
            if (process != null) terminate(process);
            return new Result(Outcome.UNAVAILABLE, null, "", false, "", false);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            if (process != null) terminate(process);
            return new Result(Outcome.TIMED_OUT, null, "", false, "", false);
        } finally {
            io.shutdownNow();
            if (process != null && process.isAlive()) terminate(process);
            if (answerFile != null) {
                try { Files.deleteIfExists(answerFile); } catch (IOException ignored) {}
            }
        }
    }

    static ProcessBuilder codexCommand(Job job, Path answerFile) {
        List<String> command = List.of("codex", "exec", "--json", "--ignore-user-config", "--ignore-rules", "--ephemeral", "--skip-git-repo-check",
                "--sandbox", "read-only", "--disable", "shell_tool", "--disable", "apps", "--disable", "plugins",
                "--disable", "browser_use", "--disable", "computer_use", "--disable", "image_generation",
                "--disable", "skill_search", "--disable", "tool_suggest", "--disable", "standalone_web_search",
                "--config", "web_search=\"disabled\"", "--disable", "view_image", "--disable", "sleep_tool",
                "--disable", "hooks", "--disable", "remote_plugin",
                "--model", job.model(), "--cd", realPath(job.workspace()).toString(),
                "--output-last-message", answerFile.toString(), "-");
        return new ProcessBuilder(command);
    }

    private Path validate(Job job) {
        if (job == null || job.workspace() == null || job.model() == null || job.prompt() == null) {
            throw new IllegalArgumentException("job fields are required");
        }
        Path workspace = realPath(job.workspace());
        if (!workspace.startsWith(allowedRoot) || !Files.isDirectory(workspace)) {
            throw new IllegalArgumentException("workspace must be an existing directory under the allowed root");
        }
        if (!MODEL.matcher(job.model()).matches()) throw new IllegalArgumentException("invalid model");
        if (job.prompt().isBlank() || job.prompt().length() > MAX_PROMPT_LENGTH) {
            throw new IllegalArgumentException("invalid prompt");
        }
        return workspace;
    }

    private static Path realPath(Path path) {
        try {
            return path.toRealPath();
        } catch (IOException e) {
            throw new IllegalArgumentException("workspace must exist", e);
        }
    }

    private static Callable<Void> writePrompt(Process process, String prompt) {
        return () -> {
            try (var input = process.getOutputStream()) {
                input.write(prompt.getBytes(StandardCharsets.UTF_8));
            }
            return null;
        };
    }

    private static void sanitize(Map<String, String> environment) {
        environment.keySet().removeIf(key -> !ENVIRONMENT_ALLOWLIST.contains(key.toLowerCase(Locale.ROOT)));
    }

    private static <T> T await(Future<T> future, long deadline)
            throws InterruptedException, ExecutionException, TimeoutException {
        return future.get(remainingMillis(deadline), TimeUnit.MILLISECONDS);
    }

    private static long remainingMillis(long deadline) throws TimeoutException {
        long remaining = deadline - System.nanoTime();
        if (remaining <= 0) throw new TimeoutException();
        return Math.max(1, TimeUnit.NANOSECONDS.toMillis(remaining));
    }

    private static CapturedOutput capture(InputStream stream, int limit) {
        byte[] buffer = new byte[4096];
        var kept = new ByteArrayOutputStream(Math.min(limit, buffer.length));
        boolean truncated = false;
        try (stream) {
            int count;
            while ((count = stream.read(buffer)) >= 0) {
                int remaining = limit - kept.size();
                if (remaining > 0) kept.write(buffer, 0, Math.min(count, remaining));
                if (count > remaining) truncated = true;
            }
        } catch (IOException ignored) {
            // A deadline may close the process stream while it is being drained.
        }
        return new CapturedOutput(kept.toString(StandardCharsets.UTF_8), truncated);
    }

    private static void terminate(Process process) {
        process.descendants().forEach(ProcessHandle::destroyForcibly);
        process.destroyForcibly();
        try {
            process.waitFor(1, TimeUnit.SECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }

    private record CapturedOutput(String text, boolean truncated) {}
}
