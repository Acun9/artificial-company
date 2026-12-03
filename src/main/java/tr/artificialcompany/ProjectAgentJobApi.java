package tr.artificialcompany;

import static tr.artificialcompany.ProjectAgentJobs.*;

import jakarta.annotation.PreDestroy;
import jakarta.annotation.PostConstruct;
import jakarta.servlet.http.HttpSession;
import java.nio.file.Path;
import java.time.Duration;
import java.util.List;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.FutureTask;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import tr.artificialcompany.OfficeAccess.Scope;

@RestController
@RequestMapping("/api/company/projects/{projectId}/jobs")
class ProjectAgentJobApi {
    private static final int MAX_PENDING = 4;

    record Brief(String brief) {}
    record ReviewRequest(long repositoryId) {}
    record FollowUpRequest(Integer findingIndex) {}
    record Repositories(List<GitHubReviewSource.Repository> repositories) {}
    record Queued(long id) {}
    record Detail(String instruction, String expectedDelivery, String deliverable) {}
    record Result(Job job, String deliverable, String failure,
                  @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL)
                  RepositoryReviewReport report) {}
    private record Run(Project project, long id) {}

    private final OfficeAccess access;
    private final ProjectAgentJobs jobs;
    private final ProjectAgentExecution execution;
    private final GitHubReviewSource reviewSource;
    private final ConcurrentHashMap<Run, FutureTask<Void>> pending = new ConcurrentHashMap<>();
    private final ExecutorService worker = Executors.newSingleThreadExecutor(task -> daemon(task, "project-agent-jobs"));
    private final ScheduledExecutorService maintenance = Executors.newSingleThreadScheduledExecutor(
            task -> daemon(task, "project-agent-leases"));

    ProjectAgentJobApi(OfficeAccess access, ProjectAgentJobs jobs, GitHubReviewSource reviewSource) {
        this.access = access;
        this.jobs = jobs;
        this.reviewSource = reviewSource;
        this.execution = new ProjectAgentExecution(jobs, (workspace, request) -> new LocalCodexJobRunner(
                workspace, Duration.ofMinutes(2), 64 * 1024, LocalCodexJobRunner::codexCommand).run(request),
                Path.of(System.getProperty("java.io.tmpdir")));
    }

    @PostMapping
    @ResponseStatus(HttpStatus.ACCEPTED)
    synchronized Queued queue(@PathVariable long projectId, @RequestBody Brief input, HttpSession session) {
        var scope = ownerProject(projectId, session);
        requireCapacity();
        var job = jobs.requestManagerBrief(scope, input.brief());
        var project = Project.of(scope);
        return enqueue(new Run(project, job.id()), () -> execution.run(project, job.id()));
    }

    @GetMapping("/repositories")
    Repositories repositories(@PathVariable long projectId, HttpSession session) {
        var scope = ownerProject(projectId, session);
        return new Repositories(reviewSource.repositories(scope.company().id()));
    }

    @PostMapping("/repository-review")
    @ResponseStatus(HttpStatus.ACCEPTED)
    synchronized Queued queueReview(@PathVariable long projectId, @RequestBody ReviewRequest input, HttpSession session) {
        var scope = ownerProject(projectId, session);
        requireCapacity();
        var job = jobs.requestRepositoryReview(scope, input.repositoryId());
        var project = Project.of(scope);
        return enqueue(new Run(project, job.id()), () -> execution.runReview(project, job.id(),
                () -> reviewSource.snapshot(scope.company().id(), input.repositoryId())));
    }

    @PostMapping("/{id}/follow-up")
    @ResponseStatus(HttpStatus.ACCEPTED)
    synchronized Queued queueFollowUp(@PathVariable long projectId, @PathVariable long id,
                                     @RequestBody FollowUpRequest input, HttpSession session) {
        var scope = ownerProject(projectId, session);
        requireCapacity();
        var finding = jobs.reviewFinding(scope, id, input.findingIndex());
        var job = jobs.requestReviewFollowUp(scope, id, input.findingIndex());
        var project = Project.of(scope);
        return enqueue(new Run(project, job.id()), () -> execution.runVerification(project, job.id(), finding,
                () -> reviewSource.currentFile(scope.company().id(), finding.repositoryId(), finding.finding().file())));
    }

    private void requireCapacity() {
        if (pending.size() >= MAX_PENDING || worker.isShutdown()) {
            throw new ApiFailure(HttpStatus.SERVICE_UNAVAILABLE, "agentJob.busy");
        }
    }

    private Queued enqueue(Run run, Runnable executionTask) {
        var task = new FutureTask<Void>(() -> {
            try {
                if (jobs.renew(run.project(), run.id())) {
                    executionTask.run();
                    jobs.release(run.project(), run.id());
                } else {
                    jobs.interrupt(run.project(), run.id());
                }
            } finally {
                pending.remove(run);
            }
            return null;
        });
        pending.put(run, task);
        worker.execute(task);
        return new Queued(run.id());
    }

    @GetMapping("/{id}")
    Result get(@PathVariable long projectId, @PathVariable long id, HttpSession session) {
        var project = Project.of(ownerProject(projectId, session));
        var work = jobs.work(project, id);
        // The originating request remains the result handle when work continues in another job.
        while ("handed_off".equals(work.job().status()) && work.job().nextJobId() != null) {
            work = jobs.work(project, work.job().nextJobId());
        }
        String answer = "delivered".equals(work.job().status()) ? work.deliverable() : null;
        return new Result(work.job(), answer, work.failure(), work.repositoryReview() ? RepositoryReviewReport.parse(answer) : null);
    }

    @GetMapping("/{id}/detail")
    Detail detail(@PathVariable long projectId, @PathVariable long id, HttpSession session) {
        var work = jobs.work(Project.of(projectScope(projectId, session)), id);
        String expectedDelivery = work.repositoryReview() ? "repository_review"
                : work.job().sourceFile() != null ? "finding_verification" : "text";
        String delivered = "delivered".equals(work.job().status()) ? work.deliverable() : null;
        return new Detail(work.input(), expectedDelivery, delivered);
    }

    private Scope ownerProject(long projectId, HttpSession session) {
        var scope = projectScope(projectId, session);
        scope.requireOwner();
        return scope;
    }

    private Scope projectScope(long projectId, HttpSession session) {
        if (!(session.getAttribute("accountId") instanceof Long id)) throw ApiFailure.loginRequired();
        var scope = access.forUser(id);
        if (scope.project().id() != projectId) throw new ApiFailure(HttpStatus.NOT_FOUND, "agentJob.missing");
        return scope;
    }

    @PostConstruct
    void maintainLeases() {
        maintenance.scheduleWithFixedDelay(() -> {
            try {
                jobs.expireLeases();
                pending.forEach((run, task) -> {
                    if (!jobs.renew(run.project(), run.id()) && pending.remove(run, task)) task.cancel(true);
                });
            } catch (RuntimeException e) {
                LoggerFactory.getLogger(ProjectAgentJobApi.class).warn("Agent job lease check failed ({})",
                        e.getClass().getSimpleName());
            }
        }, 0, 5, TimeUnit.SECONDS);
    }

    private static Thread daemon(Runnable task, String name) {
        Thread thread = new Thread(task, name);
        thread.setDaemon(true);
        return thread;
    }

    @PreDestroy
    void stop() {
        List<Run> unfinished;
        synchronized (this) {
            maintenance.shutdownNow();
            worker.shutdownNow();
            unfinished = List.copyOf(pending.keySet());
        }
        unfinished.forEach(run -> jobs.interrupt(run.project(), run.id()));
    }
}
