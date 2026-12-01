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
    record Queued(long id) {}
    record Result(Job job, String deliverable, String failure) {}
    private record Run(Project project, long id) {}

    private final OfficeAccess access;
    private final ProjectAgentJobs jobs;
    private final ProjectAgentExecution execution;
    private final ConcurrentHashMap<Run, FutureTask<Void>> pending = new ConcurrentHashMap<>();
    private final ExecutorService worker = Executors.newSingleThreadExecutor(task -> daemon(task, "project-agent-jobs"));
    private final ScheduledExecutorService maintenance = Executors.newSingleThreadScheduledExecutor(
            task -> daemon(task, "project-agent-leases"));

    ProjectAgentJobApi(OfficeAccess access, ProjectAgentJobs jobs) {
        this.access = access;
        this.jobs = jobs;
        this.execution = new ProjectAgentExecution(jobs, (workspace, request) -> new LocalCodexJobRunner(
                workspace, Duration.ofMinutes(2), 64 * 1024, LocalCodexJobRunner::codexCommand).run(request),
                Path.of(System.getProperty("java.io.tmpdir")));
    }

    @PostMapping
    @ResponseStatus(HttpStatus.ACCEPTED)
    synchronized Queued queue(@PathVariable long projectId, @RequestBody Brief input, HttpSession session) {
        var scope = ownerProject(projectId, session);
        if (pending.size() >= MAX_PENDING || worker.isShutdown()) {
            throw new ApiFailure(HttpStatus.SERVICE_UNAVAILABLE, "agentJob.busy");
        }
        var job = jobs.requestManagerBrief(scope, input.brief());
        var run = new Run(Project.of(scope), job.id());
        var task = new FutureTask<Void>(() -> {
            try {
                if (jobs.renew(run.project(), run.id())) {
                    execution.run(run.project(), run.id());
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
        return new Queued(job.id());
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
        return new Result(work.job(), answer, work.failure());
    }

    private Scope ownerProject(long projectId, HttpSession session) {
        if (!(session.getAttribute("accountId") instanceof Long id)) throw ApiFailure.loginRequired();
        var scope = access.forUser(id);
        scope.requireOwner();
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
