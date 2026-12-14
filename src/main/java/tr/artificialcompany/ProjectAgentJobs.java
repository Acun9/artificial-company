package tr.artificialcompany;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tr.artificialcompany.OfficeAccess.Scope;

@Service
class ProjectAgentJobs {
    private static final Set<String> FAILURE_CODES = Set.of("failed", "timed_out", "unavailable", "interrupted",
            "invalid_response", "limit_reached", "context_limit", "table_full", "review_too_large", "review_selection");
    private static final String JOBS = """
            FROM ac_project_agent_job j
            LEFT JOIN ac_project_agent_job next ON next.previous_id = j.id
            WHERE j.company_id = ? AND j.project_id = ?
            """;
    private static final String SNAPSHOT_COLUMNS = """
            j.id, j.human_caller_id, j.manager_position, j.parent_id, j.previous_id, next.id AS next_id,
            j.roster_role, j.roster_position, j.name, j.plugin_name, j.plugin_icon, j.status,
            j.created_at, j.started_at, j.completed_at, j.finished_at, j.source_file, j.text_job
            """;

    record Project(long companyId, long projectId) {
        static Project of(Scope scope) {
            return new Project(scope.company().id(), scope.project().id());
        }
    }
    record RosterRole(String role, int position) {}
    record DeskAgent(String role, int position, String name) {}
    record TableSeat(int seat, String kind, String name, Long memberId) {}
    record SeatRequest(UUID clientKey, Long memberId, String name, RosterRole agent) {}

    List<DeskAgent> deskAgents(Scope scope) {
        return db.query("""
                SELECT role, position, COALESCE(agent_name, CASE WHEN ? THEN model END)
                FROM ac_company_agent_role r
                WHERE r.company_id = ? AND active AND NOT EXISTS (
                    SELECT 1 FROM ac_company_table_seat s WHERE s.company_id = r.company_id
                    AND s.agent_role = r.role AND s.agent_position = r.position AND s.agent_project_id IS NULL
                ) ORDER BY position, role
                """, (row, index) -> new DeskAgent(row.getString(1), row.getInt(2), row.getString(3)),
                scope.isOwner(), scope.company().id());
    }

    List<TableSeat> tableSeats(long companyId) {
        return db.query("""
                SELECT s.seat, s.kind, COALESCE(m.name, s.name), s.member_id
                FROM ac_company_table_seat s
                LEFT JOIN ac_member m ON m.id = s.member_id
                WHERE s.company_id = ? ORDER BY s.seat
                """, (row, index) -> new TableSeat(row.getInt(1), row.getString(2), row.getString(3),
                row.getObject(4, Long.class)), companyId);
    }

    @Transactional
    public long requestSeat(Scope scope, SeatRequest request) {
        scope.requireOwner();
        if (request.clientKey() == null || (request.memberId() == null ? 0 : 1) +
                (request.name() == null ? 0 : 1) + (request.agent() == null ? 0 : 1) != 1
                || request.agent() != null && !("developer".equals(request.agent().role()) || "tester".equals(request.agent().role()))) {
            throw ApiFailure.invalid("agentJob.invalid");
        }
        var project = Project.of(scope);
        lock(project);
        db.queryForObject("SELECT id FROM ac_company WHERE id = ? FOR UPDATE", Long.class, project.companyId());
        var existing = db.query("""
                SELECT s.job_id, j.project_id, s.member_id, s.name, s.agent_role, s.agent_position
                FROM ac_company_table_seat s JOIN ac_project_agent_job j ON j.id = s.job_id
                WHERE s.company_id = ? AND s.client_key = ?
                """, (rs, row) -> {
            boolean sameWorker = request.memberId() != null ? request.memberId().equals(rs.getObject("member_id", Long.class))
                    : request.agent() != null ? request.agent().equals(new RosterRole(rs.getString("agent_role"), rs.getInt("agent_position")))
                    : rs.getObject("member_id") == null && rs.getString("agent_role") == null
                            && request.name().strip().equals(rs.getString("name"));
            if (rs.getLong("project_id") != project.projectId() || !sameWorker) throw conflict();
            return rs.getLong("job_id");
        }, project.companyId(), request.clientKey());
        if (!existing.isEmpty()) return existing.get(0);
        long id = requestManager(scope, "Seat a worker at the shared table", JobKind.SEATING).id();
        start(project, id);
        finishSeating(project, id, request);
        release(project, id);
        return id;
    }

    @Transactional
    public String finishSeating(Project project, long id, SeatRequest request) {
        String name = seatWorker(project, id, request.memberId(), request.name(), request.agent());
        db.update("UPDATE ac_company_table_seat SET client_key = ? WHERE company_id = ? AND job_id = ?",
                request.clientKey(), project.companyId(), id);
        String answer = name + " is seated.";
        succeed(project, id, answer);
        deliver(project, id);
        return answer;
    }

    @Transactional
    public String seatWorker(Project project, long managerJobId, Long memberId, String name, RosterRole agent) {
        lock(project);
        db.queryForObject("SELECT id FROM ac_company WHERE id = ? FOR UPDATE", Long.class, project.companyId());
        requireCurrentManager(project, managerJobId);
        if (agent != null) {
            String model = rosterModel(project, agent);
            if (db.queryForObject("""
                    SELECT EXISTS (SELECT 1 FROM ac_company_table_seat WHERE company_id = ?
                        AND agent_role = ? AND agent_position = ? AND agent_project_id IS NULL)
                    """, Boolean.class, project.companyId(), agent.role(), agent.position())) {
                throw new ApiFailure(HttpStatus.CONFLICT, "table.alreadySeated");
            }
            name = agentNames(project, agent).stream().findFirst().orElse(model);
        } else if (memberId != null) {
            name = db.queryForList("SELECT name FROM ac_member WHERE company_id = ? AND id = ?",
                    String.class, project.companyId(), memberId).stream().findFirst().orElseThrow(ProjectAgentJobs::missing);
        } else {
            name = OfficeFields.text(name, "name", 100, true);
        }
        int inserted = db.update("""
                INSERT INTO ac_company_table_seat(company_id, seat, kind, name, member_id, agent_role, agent_position, job_id)
                SELECT ?, n, ?, ?, ?, ?, ?, ? FROM generate_series(1, 8) n
                WHERE NOT EXISTS (SELECT 1 FROM ac_company_table_seat WHERE company_id = ? AND seat = n)
                ORDER BY n LIMIT 1 ON CONFLICT DO NOTHING
                """, project.companyId(), agent == null ? "human" : "agent", name, memberId,
                agent == null ? null : agent.role(), agent == null ? null : agent.position(),
                managerJobId, project.companyId());
        if (inserted != 1) throw new ApiFailure(HttpStatus.CONFLICT,
                tableSeats(project.companyId()).size() == 8 ? "table.full" : "table.alreadySeated");
        return name;
    }

    private void requireCurrentManager(Project project, long managerJobId) {
        var manager = requireStatus(project, managerJobId, "running").work();
        var slot = new RosterRole(manager.job().rosterRole(), manager.job().rosterPosition());
        if (!"manager".equals(slot.role()) || !manager.model().equals(rosterModel(project, slot))) throw missing();
    }
    record Display(String name, String pluginName, String pluginIcon, String sourceFile) {
        Display(String name, String pluginName, String pluginIcon) {
            this(name, pluginName, pluginIcon, null);
        }
    }
    record Participant(String kind, Long id, String role, Integer position) {
        Participant(String kind, long id) {
            this(kind, id, null, null);
        }
    }
    record Job(long id, Participant caller, Long parentJobId, Long previousJobId, Long nextJobId,
               String rosterRole, int rosterPosition, String name, String pluginName, String pluginIcon,
               String status, Instant createdAt, Instant startedAt, Instant completedAt, Instant finishedAt,
               Participant recipient, String sourceFile, boolean canReadDetail) {}
    record Work(Job job, String model, String input, String deliverable, String failure, boolean repositoryReview, boolean textJob) {}
    record ReviewFinding(long repositoryId, RosterRole reviewer, RepositoryReviewReport.Finding finding, String selection) {}
    private static final tools.jackson.databind.json.JsonMapper JSON = tools.jackson.databind.json.JsonMapper.builder().build();

    void saveSource(Project project, long id, GitHubReviewSource.Source source) {
        db.update("""
                UPDATE ac_project_agent_job SET review_source = ?
                WHERE company_id = ? AND project_id = ? AND id = ? AND status = 'running'
                """, JSON.writeValueAsString(source), project.companyId(), project.projectId(), id);
    }

    GitHubReviewSource.Source source(Project project, long id) {
        String json = db.queryForObject("""
                SELECT review_source FROM ac_project_agent_job WHERE company_id = ? AND project_id = ? AND id = ?
                """, String.class, project.companyId(), project.projectId(), id);
        return json == null ? null : JSON.readValue(json, GitHubReviewSource.Source.class);
    }
    record Usage(int calls, long elapsedMs, Long inputTokens, Long cachedTokens, Long outputTokens) {}

    void recordCall(long jobId, long elapsedMs, LocalCodexJobRunner.Result result) {
        var tokens = ModelTokens.from(result);
        db.update("""
                INSERT INTO ac_model_call(job_id, elapsed_ms, outcome, input_tokens, cached_tokens, output_tokens)
                VALUES (?, ?, ?, ?, ?, ?)
                """, jobId, elapsedMs, result.outcome().name(), tokens.input(), tokens.cached(), tokens.output());
    }

    Usage usage(Project project, long rootId) {
        return db.queryForObject("""
                WITH RECURSIVE tree(id) AS (
                    SELECT id FROM ac_project_agent_job WHERE id = ? AND company_id = ? AND project_id = ? AND usage_tracked
                    UNION
                    SELECT j.id FROM ac_project_agent_job j JOIN tree t ON t.id = j.parent_id OR t.id = j.previous_id
                )
                SELECT count(t.id), count(c.id), coalesce(sum(c.elapsed_ms), 0),
                    CASE WHEN count(c.id) = count(input_tokens) THEN coalesce(sum(input_tokens), 0)::bigint END,
                    CASE WHEN count(c.id) = count(cached_tokens) THEN coalesce(sum(cached_tokens), 0)::bigint END,
                    CASE WHEN count(c.id) = count(output_tokens) THEN coalesce(sum(output_tokens), 0)::bigint END
                FROM tree t LEFT JOIN ac_model_call c ON t.id = c.job_id
                """, (rs, row) -> rs.getInt(1) == 0 ? null : new Usage(rs.getInt(2), rs.getLong(3),
                        rs.getObject(4, Long.class), rs.getObject(5, Long.class), rs.getObject(6, Long.class)),
                rootId, project.companyId(), project.projectId());
    }
    private record Lease(Project project, long id) {}
    private record Origin(Long humanId, Integer managerPosition) {
        Participant participant() {
            return humanId != null ? new Participant("human", humanId)
                    : new Participant("roster", null, "manager", managerPosition);
        }
    }
    private record Record(Origin origin, Work work) {}

    private final JdbcTemplate db;

    ProjectAgentJobs(JdbcTemplate db) {
        this.db = db;
    }

    private enum Access {
        OWNER, TEXT, STATUS;

        boolean canRead(boolean textJob) {
            return this == OWNER || this == TEXT && textJob;
        }
    }

    private Access access(Scope scope) {
        if (scope.isOwner()) return Access.OWNER;
        boolean granted = db.queryForObject("""
                SELECT EXISTS (SELECT 1 FROM ac_project_text_reader
                    WHERE company_id = ? AND project_id = ? AND member_id = ?)
                """, Boolean.class, scope.company().id(), scope.project().id(), scope.user().id());
        return granted ? Access.TEXT : Access.STATUS;
    }

    List<Job> list(Scope scope) {
        var access = access(scope);
        return db.query("SELECT " + SNAPSHOT_COLUMNS + JOBS + " ORDER BY j.id",
                (rs, index) -> snapshot(rs, origin(rs), access), scope.company().id(), scope.project().id());
    }

    Work detailWork(Scope scope, long id) {
        var work = work(Project.of(scope), id);
        if (!access(scope).canRead(work.textJob())) {
            throw new ApiFailure(HttpStatus.FORBIDDEN, "agentJob.private");
        }
        return work;
    }

    Work work(Project project, long id) {
        return find(project, id).work();
    }

    Work finalWork(Project project, long id) {
        Work last = work(project, id);
        while ("handed_off".equals(last.job().status()) && last.job().nextJobId() != null) {
            last = work(project, last.job().nextJobId());
        }
        return last;
    }

    @Transactional
    public Job requestHuman(Scope scope, RosterRole target, String input, Display display) {
        var project = Project.of(scope);
        lock(project);
        return insert(project, new Origin(scope.user().id(), null), null, null, target, input, display, false);
    }

    @Transactional
    public Job requestManagerBrief(Scope scope, String brief) {
        return requestManager(scope, brief, JobKind.TEXT);
    }

    @Transactional
    public Job requestRepositoryReview(Scope scope, long repositoryId) {
        if (repositoryId <= 0) throw ApiFailure.invalid("repositoryReview.missing");
        return requestManager(scope, "Repository review #" + repositoryId, JobKind.REVIEW);
    }

    @Transactional
    public Job requestReviewFollowUp(Scope scope, long reviewId, Integer findingIndex) {
        var finding = reviewFinding(scope, reviewId, findingIndex).finding();
        return requestManager(scope, """
                Follow up on the selected finding from repository review job #%d.
                File: %s
                Finding: %s
                """.formatted(reviewId, finding.file(), finding.summary()), JobKind.FOLLOW_UP);
    }

    ReviewFinding reviewFinding(Scope scope, long reviewId, Integer findingIndex) {
        scope.requireOwner();
        var source = work(Project.of(scope), reviewId);
        var report = source.repositoryReview() && "delivered".equals(source.job().status())
                ? RepositoryReviewReport.parse(source.deliverable()) : null;
        if (report == null || findingIndex == null || findingIndex < 0 || findingIndex >= report.findings().size()) {
            throw ApiFailure.invalid("repositoryReview.findingMissing");
        }
        var origin = source(Project.of(scope), reviewId);
        // Older reviews only kept the repository ID in the server-generated brief.
        long repositoryId = origin == null ? Long.parseLong(source.input().substring("Repository review #".length()))
                : origin.repositoryId();
        var finding = report.findings().get(findingIndex);
        String selection = origin == null ? finding.file() : origin.paths().stream()
                .filter(path -> ReviewSelection.parse(path).path().equals(finding.file()))
                .findFirst().orElseThrow(ProjectAgentJobs::missing);
        return new ReviewFinding(repositoryId, new RosterRole(source.job().rosterRole(), source.job().rosterPosition()),
                finding, selection);
    }

    private enum JobKind { TEXT, SEATING, REVIEW, FOLLOW_UP }

    private Job requestManager(Scope scope, String brief, JobKind kind) {
        scope.requireOwner();
        requireContent(brief, 8_000);
        var project = Project.of(scope);
        lock(project);
        var manager = roster(project).stream().filter(role -> role.role().equals("manager"))
                .findFirst().orElseThrow(ProjectAgentJobs::missing);
        var job = insert(project, new Origin(scope.user().id(), null), null, null, manager, brief,
                new Display(rosterModel(project, manager), null, null), kind == JobKind.TEXT);
        db.update("""
                UPDATE ac_project_agent_job
                SET lease_until = clock_timestamp() + interval '30 seconds', repository_review = ?
                WHERE id = ?
                """, kind == JobKind.REVIEW, job.id());
        return job;
    }

    List<String> agentNames(Project project, RosterRole slot) {
        return db.queryForList("""
                SELECT agent_name FROM ac_company_agent_role
                WHERE company_id = ? AND active AND role = ? AND position = ? AND agent_name IS NOT NULL
                """, String.class, project.companyId(), slot.role(), slot.position());
    }

    List<RosterRole> roster(Project project) {
        return db.query("""
                SELECT role, position FROM ac_company_agent_role
                WHERE company_id = ? AND active ORDER BY sort_order, position, role
                """, (rs, index) -> new RosterRole(rs.getString("role"), rs.getInt("position")),
                project.companyId());
    }

    @Transactional
    public Job requestManager(Project project, RosterRole manager, RosterRole target, String input, Display display) {
        lock(project);
        if (manager == null || !"manager".equals(manager.role())) throw missing();
        rosterModel(project, manager);
        return insert(project, new Origin(null, manager.position()), null, null, target, input, display, false);
    }

    @Transactional
    public void createDeveloper(Project project, long managerJobId, String name, String model) {
        name = OfficeFields.text(name, "name", 100, true);
        model = LocalCodexJobRunner.validatedModel(model);
        lock(project);
        db.queryForObject("SELECT id FROM ac_company WHERE id = ? FOR UPDATE", Long.class, project.companyId());
        requireCurrentManager(project, managerJobId);
        int created = db.update("""
                INSERT INTO ac_company_agent_role (company_id, role, position, model, agent_name, sort_order)
                SELECT ?, 'developer', COALESCE(MAX(position), -1) + 1, ?, ?, COALESCE(MAX(sort_order), -1) + 1
                FROM ac_company_agent_role WHERE company_id = ?
                HAVING COUNT(*) FILTER (WHERE agent_name IS NOT NULL) < 50
                   AND COUNT(*) FILTER (WHERE LOWER(agent_name) = LOWER(?)) = 0
                """, project.companyId(), model, name, project.companyId(), name);
        if (created != 1) throw ApiFailure.invalid("roster.roles");
    }

    @Transactional
    public Job requestChild(Project project, long callerId, RosterRole expectedCaller, RosterRole target,
                            String input, Display display) {
        lock(project);
        var caller = requireStatus(project, callerId, "running");
        var job = caller.work().job();
        if (!new RosterRole(job.rosterRole(), job.rosterPosition()).equals(expectedCaller)
                || !caller.work().model().equals(rosterModel(project, expectedCaller))) throw missing();
        var child = insert(project, caller.origin(), callerId, null, target, input, display, caller.work().textJob());
        update(project, callerId, "status = 'waiting'");
        return child;
    }

    @Transactional
    public Job start(Project project, long id) {
        lock(project);
        requireStatus(project, id, "queued");
        return update(project, id, "status = 'running', started_at = clock_timestamp()");
    }

    @Transactional
    public Job succeed(Project project, long id, String deliverable) {
        lock(project);
        requireStatus(project, id, "running");
        requireContent(deliverable, 65_536);
        return update(project, id, "status = 'succeeded', deliverable = ?, completed_at = clock_timestamp()", deliverable);
    }

    @Transactional
    public Job fail(Project project, long id, String failure) {
        lock(project);
        var job = find(project, id).work().job();
        if (!List.of("queued", "running").contains(job.status())) throw conflict();
        if (failure == null || !FAILURE_CODES.contains(failure)) throw ApiFailure.invalid("agentJob.invalid");
        resumeParent(project, job.parentJobId());
        return update(project, id, """
                status = 'failed', failure = ?, completed_at = statement_timestamp(), finished_at = statement_timestamp()
                """, failure);
    }

    @Transactional
    public Job handoff(Project project, long id, RosterRole target, String input, Display display) {
        lock(project);
        var current = requireStatus(project, id, "succeeded");
        var job = current.work().job();
        if (!current.work().model().equals(rosterModel(project, new RosterRole(job.rosterRole(), job.rosterPosition())))) {
            throw missing();
        }
        var next = insert(project, current.origin(), job.parentJobId(), id, target, input, display, current.work().textJob());
        update(project, id, "status = 'handed_off', finished_at = clock_timestamp()");
        return next;
    }

    @Transactional
    public Job deliver(Project project, long id) {
        lock(project);
        var job = requireStatus(project, id, "succeeded").work().job();
        resumeParent(project, job.parentJobId());
        return update(project, id, "status = 'delivered', finished_at = clock_timestamp()");
    }

    @Transactional
    public void interrupt(Project project, long rootId) {
        lock(project);
        interruptTree(project, rootId, "interrupted");
        release(project, rootId);
    }

    @Transactional
    public void cancel(Project project, long rootId) {
        lock(project);
        if (interruptTree(project, rootId, "cancelled") == 0) throw conflict();
        release(project, rootId);
    }

    @Transactional
    public void expireLeases() {
        var expired = db.query("""
                SELECT company_id, project_id, id FROM ac_project_agent_job WHERE lease_until <= clock_timestamp()
                ORDER BY company_id, project_id, id LIMIT 100
                """, (rs, index) -> new Lease(new Project(rs.getLong("company_id"), rs.getLong("project_id")), rs.getLong("id")));
        for (var lease : expired) {
            lock(lease.project());
            if (db.update("""
                    UPDATE ac_project_agent_job SET lease_until = NULL
                    WHERE company_id = ? AND project_id = ? AND id = ? AND lease_until <= clock_timestamp()
                    """, lease.project().companyId(), lease.project().projectId(), lease.id()) == 1) {
                interruptTree(lease.project(), lease.id(), "interrupted");
            }
        }
    }

    @Transactional
    public boolean renew(Project project, long rootId) {
        lock(project);
        return db.update("""
                UPDATE ac_project_agent_job SET lease_until = clock_timestamp() + interval '30 seconds'
                WHERE company_id = ? AND project_id = ? AND id = ? AND lease_until > clock_timestamp()
                """, project.companyId(), project.projectId(), rootId) == 1;
    }

    void release(Project project, long rootId) {
        db.update("UPDATE ac_project_agent_job SET lease_until = NULL WHERE company_id = ? AND project_id = ? AND id = ?",
                project.companyId(), project.projectId(), rootId);
    }

    private int interruptTree(Project project, long rootId, String reason) {
        return db.update("""
                WITH RECURSIVE tree(id) AS (
                    SELECT id FROM ac_project_agent_job WHERE id = ? AND company_id = ? AND project_id = ?
                    UNION
                    SELECT j.id FROM ac_project_agent_job j JOIN tree t ON t.id = j.parent_id OR t.id = j.previous_id
                    WHERE j.company_id = ? AND j.project_id = ?
                )
                UPDATE ac_project_agent_job SET status = 'failed', failure = ?, deliverable = NULL,
                    completed_at = COALESCE(completed_at, statement_timestamp()), finished_at = statement_timestamp()
                WHERE id IN (SELECT id FROM tree) AND status IN ('queued', 'running', 'waiting', 'succeeded')
                """, rootId, project.companyId(), project.projectId(), project.companyId(), project.projectId(), reason);
    }

    private void resumeParent(Project project, Long parentId) {
        if (parentId != null) {
            requireStatus(project, parentId, "waiting");
            update(project, parentId, "status = 'running'");
        }
    }

    private Job insert(Project project, Origin origin, Long parentId, Long previousId, RosterRole target,
                       String input, Display display, boolean textJob) {
        String model = rosterModel(project, target);
        requireContent(input, 32_768);
        if (display == null) throw ApiFailure.invalid("agentJob.invalid");
        String name = OfficeFields.text(display.name(), "name", 100, true);
        String pluginName = OfficeFields.text(display.pluginName(), "name", 100, false);
        String pluginIcon = OfficeFields.text(display.pluginIcon(), "name", 200, false);
        long id = db.queryForObject("""
                INSERT INTO ac_project_agent_job (company_id, project_id, human_caller_id, manager_position,
                    parent_id, previous_id, roster_role, roster_position, model, input, name, plugin_name, plugin_icon, source_file, usage_tracked, text_job)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULLIF(?, ''), NULLIF(?, ''), ?, true, ?) RETURNING id
                """, Long.class, project.companyId(), project.projectId(), origin.humanId(), origin.managerPosition(),
                parentId, previousId, target.role(), target.position(), model, input, name, pluginName, pluginIcon,
                display.sourceFile(), textJob && display.sourceFile() == null);
        return work(project, id).job();
    }

    private String rosterModel(Project project, RosterRole target) {
        if (target == null) throw missing();
        return db.queryForList("""
                SELECT model FROM ac_company_agent_role
                WHERE company_id = ? AND active AND role = ? AND position = ?
                """, String.class, project.companyId(), target.role(), target.position())
                .stream().findFirst().orElseThrow(ProjectAgentJobs::missing);
    }

    private void lock(Project project) {
        if (db.queryForList("SELECT id FROM ac_project WHERE company_id = ? AND id = ? FOR UPDATE", Long.class,
                project.companyId(), project.projectId()).isEmpty()) throw missing();
    }

    private Record requireStatus(Project project, long id, String status) {
        var record = find(project, id);
        if (!record.work().job().status().equals(status)) throw conflict();
        return record;
    }

    private Record find(Project project, long id) {
        return db.query("SELECT " + SNAPSHOT_COLUMNS + ", j.model, j.input, j.deliverable, j.failure, j.repository_review "
                        + JOBS + " AND j.id = ?",
                (rs, index) -> {
                    var origin = origin(rs);
                    return new Record(origin, new Work(snapshot(rs, origin, Access.OWNER), rs.getString("model"), rs.getString("input"),
                            rs.getString("deliverable"), rs.getString("failure"), rs.getBoolean("repository_review"), rs.getBoolean("text_job")));
                }, project.companyId(), project.projectId(), id).stream().findFirst().orElseThrow(ProjectAgentJobs::missing);
    }

    private Job update(Project project, long id, String assignments, Object... values) {
        Object[] arguments = java.util.Arrays.copyOf(values, values.length + 3);
        arguments[values.length] = project.companyId();
        arguments[values.length + 1] = project.projectId();
        arguments[values.length + 2] = id;
        db.update("UPDATE ac_project_agent_job SET " + assignments + " WHERE company_id = ? AND project_id = ? AND id = ?", arguments);
        return work(project, id).job();
    }

    private static Origin origin(ResultSet rs) throws SQLException {
        return new Origin(rs.getObject("human_caller_id", Long.class), rs.getObject("manager_position", Integer.class));
    }

    private static Job snapshot(ResultSet rs, Origin origin, Access access) throws SQLException {
        boolean owner = access == Access.OWNER;
        Long parent = rs.getObject("parent_id", Long.class);
        Long previous = rs.getObject("previous_id", Long.class);
        Long next = rs.getObject("next_id", Long.class);
        String status = rs.getString("status");
        Participant parentOrOrigin = parent == null ? origin.participant() : new Participant("agent", parent);
        Participant caller = previous == null ? parentOrOrigin : new Participant("agent", previous);
        Participant recipient = switch (status) {
            case "handed_off" -> new Participant("agent", next);
            case "delivered" -> parentOrOrigin;
            default -> null;
        };
        return new Job(rs.getLong("id"), caller, parent, previous, next, rs.getString("roster_role"),
                rs.getInt("roster_position"), rs.getString("name"), owner ? rs.getString("plugin_name") : null, owner ? rs.getString("plugin_icon") : null,
                status, timestamp(rs, "created_at"), timestamp(rs, "started_at"), timestamp(rs, "completed_at"),
                timestamp(rs, "finished_at"), recipient, owner ? rs.getString("source_file") : null,
                access.canRead(rs.getBoolean("text_job")));
    }

    private static Instant timestamp(ResultSet rs, String column) throws SQLException {
        var value = rs.getObject(column, OffsetDateTime.class);
        return value == null ? null : value.toInstant();
    }

    private static void requireContent(String value, int maxLength) {
        if (value == null || value.isBlank() || value.length() > maxLength || value.indexOf(0) >= 0) {
            throw ApiFailure.invalid("agentJob.invalid");
        }
    }

    private static ApiFailure missing() {
        return new ApiFailure(HttpStatus.NOT_FOUND, "agentJob.missing");
    }

    private static ApiFailure conflict() {
        return new ApiFailure(HttpStatus.CONFLICT, "agentJob.conflict");
    }
}
