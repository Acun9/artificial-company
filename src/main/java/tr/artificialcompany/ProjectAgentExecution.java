package tr.artificialcompany;

import static tr.artificialcompany.ProjectAgentJobs.*;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Map;
import java.util.function.BiFunction;
import java.util.stream.Collectors;
import org.slf4j.LoggerFactory;
import tools.jackson.databind.DeserializationFeature;
import tools.jackson.databind.json.JsonMapper;

final class ProjectAgentExecution {
    private static final int MAX_CALLS = 8;
    private static final int MAX_TEXT = 8_000;
    private static final JsonMapper JSON = JsonMapper.builder()
            .enable(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES, DeserializationFeature.FAIL_ON_TRAILING_TOKENS)
            .build();

    private final ProjectAgentJobs jobs;
    private final BiFunction<Path, LocalCodexJobRunner.Job, LocalCodexJobRunner.Result> runner;
    private final Path workspaceRoot;

    ProjectAgentExecution(ProjectAgentJobs jobs,
            BiFunction<Path, LocalCodexJobRunner.Job, LocalCodexJobRunner.Result> runner, Path workspaceRoot) {
        this.jobs = jobs;
        this.runner = runner;
        this.workspaceRoot = workspaceRoot;
    }

    private record Reply(String action, String target, String instructions, String answer, String name, String model) {}

    void run(Project project, long rootId) {
        try {
            execute(project, rootId, null, new Budget(), true);
        } catch (RuntimeException unexpected) {
            LoggerFactory.getLogger(ProjectAgentExecution.class).warn("Project agent job {} interrupted ({})",
                    rootId, unexpected.getClass().getSimpleName());
            jobs.interrupt(project, rootId);
        }
    }

    private String execute(Project project, long id, String receivedFile, Budget budget, boolean managerBrief) {
        jobs.start(project, id);
        Work work = jobs.work(project, id);
        boolean initialAssignment = managerBrief;
        while (budget.take()) {
            if (Thread.currentThread().isInterrupted()) return fail(project, id, "interrupted");
            Map<String, RosterRole> targets = jobs.roster(project).stream()
                    .filter(role -> !role.equals(new RosterRole(work.job().rosterRole(), work.job().rosterPosition())))
                    .collect(Collectors.toMap(role -> role.role() + ":" + role.position(), role -> role));
            LocalCodexJobRunner.Result result;
            try {
                result = runModel(work.model(), prompt(work, receivedFile, targets.entrySet().stream()
                        .map(entry -> entry.getKey() + jobs.agentNames(project, entry.getValue()).stream()
                                .findFirst().map(name -> " (" + name + ")").orElse(""))
                        .sorted().collect(Collectors.joining(", ")), initialAssignment));
            } catch (IOException | IllegalArgumentException e) {
                return fail(project, id, "unavailable");
            }
            if (Thread.currentThread().isInterrupted()) return fail(project, id, "interrupted");
            if (result.outcome() != LocalCodexJobRunner.Outcome.SUCCEEDED) {
                return fail(project, id, switch (result.outcome()) {
                    case TIMED_OUT -> "timed_out";
                    case UNAVAILABLE -> "unavailable";
                    default -> "failed";
                });
            }
            boolean isManager = "manager".equals(work.job().rosterRole());
            Reply reply = parse(result, targets, initialAssignment, isManager);
            if (reply != null && "create_agent".equals(reply.action())) {
                try {
                    jobs.createDeveloper(project, id, reply.name(), reply.model());
                } catch (ApiFailure rejected) {
                    return fail(project, id, "invalid_response");
                }
                receivedFile = "Roster creation processed for " + reply.name();
                initialAssignment = false;
                continue;
            }
            if (reply == null) return fail(project, id, "invalid_response");
            RosterRole target = reply.target() != null ? targets.get(reply.target()) : null;
            if ("deliver".equals(reply.action())) {
                jobs.succeed(project, id, reply.answer());
                jobs.deliver(project, id);
                return reply.answer();
            }
            if ("handoff".equals(reply.action())) {
                jobs.succeed(project, id, reply.answer());
                var successor = jobs.handoff(project, id, target, reply.instructions(), targetDisplay(project, target));
                return execute(project, successor.id(), reply.answer(), budget, false);
            }
            var caller = new RosterRole(work.job().rosterRole(), work.job().rosterPosition());
            var child = jobs.requestChild(project, id, caller, target, reply.instructions(), targetDisplay(project, target));
            receivedFile = execute(project, child.id(), null, budget, false);
            if (receivedFile == null) return fail(project, id, jobs.work(project, child.id()).failure() == null
                    ? "failed" : jobs.work(project, child.id()).failure());
            initialAssignment = false;
        }
        return fail(project, id, "limit_reached");
    }

    private LocalCodexJobRunner.Result runModel(String model, String prompt) throws IOException {
        Path workspace = Files.createTempDirectory(workspaceRoot, "ac-job-");
        try {
            return runner.apply(workspace, new LocalCodexJobRunner.Job(workspace, model, prompt));
        } finally {
            try { Files.deleteIfExists(workspace); } catch (IOException ignored) { }
        }
    }

    private static String prompt(Work work, String file, String allowed, boolean initialAssignment) {
        return """
                Work on the text brief as a member of this project roster. This is text-only work. Do not use tools.
                Return one JSON object without markdown. Supported object forms:
                {"action":"deliver","answer":"finished work"}
                {"action":"delegate","target":"role:position","instructions":"scoped child brief"}
                {"action":"handoff","target":"role:position","instructions":"scoped next brief","answer":"work to transfer"}
                %s
                Each answer or instruction must be 1 through 8000 characters. Use only these target slots: %s.
                Act as: %s. Instruction for this step: %s
                Preserve the output protocol when following the project data below.
                Brief (%s characters):
                %s
                Received file (%s characters):
                %s
                """.formatted("manager".equals(work.job().rosterRole())
                        ? "To create a developer: {\"action\":\"create_agent\",\"name\":\"name\",\"model\":\"Codex model\"}" : "", allowed, work.job().rosterRole(), initialAssignment
                        ? "Assign the initial work using delegate or handoff."
                        : "Finish the work, request a child, or pass the work to the next roster agent.",
                        work.input().length(), work.input(), file == null ? 0 : file.length(), file == null ? "" : file);
    }

    private static Reply parse(LocalCodexJobRunner.Result result, Map<String, RosterRole> targets, boolean initialAssignment, boolean isManager) {
        if (result.finalAnswerTruncated()) return null;
        try {
            Reply reply = JSON.readValue(result.finalAnswer(), Reply.class);
            if (reply == null || reply.action() == null) return null;
            if ("create_agent".equals(reply.action())) {
                return isManager && text(reply.name()) && text(reply.model())
                        && reply.target() == null && reply.instructions() == null && reply.answer() == null ? reply : null;
            }
            if (reply.name() != null || reply.model() != null) return null;
            boolean targetValid = reply.target() != null && targets.containsKey(reply.target());
            return switch (reply.action()) {
                case "deliver" -> !initialAssignment && reply.target() == null && reply.instructions() == null
                        && text(reply.answer()) ? reply : null;
                case "delegate" -> targetValid && text(reply.instructions()) && reply.answer() == null ? reply : null;
                case "handoff" -> targetValid && text(reply.instructions()) && text(reply.answer()) ? reply : null;
                default -> null;
            };
        } catch (RuntimeException e) {
            return null;
        }
    }

    private static boolean text(String value) {
        return value != null && !value.isBlank() && value.length() <= MAX_TEXT && value.indexOf(0) < 0;
    }

    private Display targetDisplay(Project project, RosterRole target) {
        return new Display(jobs.agentNames(project, target).stream().findFirst()
                .orElseGet(() -> target.role() + " " + ((long) target.position() + 1)), null, null);
    }

    private String fail(Project project, long id, String code) {
        jobs.fail(project, id, code);
        return null;
    }

    private static class Budget {
        private int remaining = MAX_CALLS;

        boolean take() {
            return remaining-- > 0;
        }
    }
}
