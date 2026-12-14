package tr.artificialcompany;

import static tr.artificialcompany.OfficeData.*;
import static tr.artificialcompany.OfficeFields.text;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import tr.artificialcompany.OfficeAccess.Scope;

@Service
class Tasks {
    private final JdbcTemplate db;
    private final OfficeAccess access;
    private final HelpBoard help;
    private final Performance performance;
    private final ScoreReviews scoreReviews;
    private final Agents agents;
    private final WeeklySelection weeklySelection;
    private final ProjectAgentJobs agentJobs;

    // Used for both reading private task history and changing its state.
    private static final String VISIBLE = """
            t.company_id = ? AND t.project_id = ? AND (? OR t.assignee_id = ?)
            """;
    private static final String QUERY_TASK_VISIBILITY = """
            t.company_id = ? AND t.project_id = ?
            AND (? OR t.assignee_id = ? OR ((? OR t.reviewer_id = ?) AND t.status = 'submitted'))
            """;

    Tasks(JdbcTemplate db, OfficeAccess access, HelpBoard help, Performance performance, ScoreReviews scoreReviews,
          Agents agents, WeeklySelection weeklySelection, ProjectAgentJobs agentJobs) {
        this.db = db;
        this.access = access;
        this.help = help;
        this.performance = performance;
        this.scoreReviews = scoreReviews;
        this.agents = agents;
        this.weeklySelection = weeklySelection;
        this.agentJobs = agentJobs;
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public State state(long userId, Long agentProjectId) {
        Scope scope = access.forUser(userId);
        Scope agentScope = access.agentProject(scope, agentProjectId);
        var visibleJobs = agentJobs.list(agentScope);
        if (!scope.isOwner() && agentScope.project().id() != scope.project().id()) {
            visibleJobs = visibleJobs.stream().filter(ProjectAgentJobs.Job::canReadDetail).toList();
        }
        List<Member> members = db.query("""
                SELECT id, name, role, default_reviewer_id FROM ac_member WHERE company_id = ? AND project_id = ? ORDER BY id
                """, (rs, row) -> new Member(rs.getLong("id"), rs.getString("name"), rs.getString("role"),
                        rs.getObject("default_reviewer_id", Long.class)),
                scope.company().id(), scope.project().id());
        List<WeeklyRole> weeklyRoles = access.weeklyRoles(scope);
        boolean weeklyReviewer = weeklyRoles.stream().anyMatch(role -> role.memberId() == userId);
        List<Task> tasks = visibleTasks(scope, null, weeklyReviewer);
        agents.loadCurrentDrafts(tasks);
        return new State(scope.user(), scope.company(), scope.project(), scope.managerDeskCount(),
                members, tasks, help.list(scope), performance.list(scope),
                scoreReviews.list(scope), agents.desks(scope), agents.ownRequests(scope), agents.controls(scope), weeklyRoles,
                access.candidacy(scope), access.weeklyRanking(scope), weeklySelection.appearance(scope, weeklyRoles),
                recentFilePickups(scope), workFiles(scope), agentScope.project(), access.textProjects(scope), visibleJobs,
                agentJobs.deskAgents(scope), agentJobs.tableSeats(scope.company().id()));
    }

    private List<WorkFiles> workFiles(Scope scope) {
        return db.query("""
                SELECT assignee_id, max(id) AS newest_task_id,
                       count(*) FILTER (WHERE status = 'assigned' OR (status = 'working' AND file_waiting)) AS waiting,
                       count(*) FILTER (WHERE status = 'working' AND NOT file_waiting) AS working,
                       count(*) FILTER (WHERE status = 'working' AND file_waiting) AS pending
                FROM ac_task WHERE company_id = ? AND project_id = ? GROUP BY assignee_id ORDER BY assignee_id
                """, (row, index) -> new WorkFiles(row.getLong("assignee_id"), row.getLong("newest_task_id"),
                        row.getInt("waiting"), row.getInt("working"), row.getInt("pending")), scope.company().id(), scope.project().id());
    }

    private List<FilePickup> recentFilePickups(Scope scope) {
        return db.query("""
                SELECT id, member_id, files FROM ac_office_file_pickup
                WHERE company_id = ? AND project_id = ? AND recorded_at >= clock_timestamp() - interval '1 minute'
                ORDER BY id
                """, (row, index) -> new FilePickup(row.getLong("id"), row.getLong("member_id"), row.getInt("files")),
                scope.company().id(), scope.project().id());
    }

    @Transactional
    public void pickUpFiles(long userId, List<Long> taskIds) {
        Scope scope = access.forUser(userId);
        if (taskIds == null || taskIds.isEmpty() || taskIds.stream().anyMatch(id -> id == null || id < 1)) {
            throw ApiFailure.invalid("office.filesUnavailable");
        }
        List<Long> pending = new ArrayList<>();
        for (Long taskId : taskIds.stream().distinct().sorted().toList()) {
            var task = db.query("""
                    SELECT file_waiting FROM ac_task
                    WHERE id = ? AND company_id = ? AND project_id = ? AND assignee_id = ? AND status = 'working'
                    FOR UPDATE
                    """, (row, index) -> row.getBoolean("file_waiting"),
                    taskId, scope.company().id(), scope.project().id(), userId);
            if (task.isEmpty()) throw ApiFailure.invalid("office.filesUnavailable");
            if (task.get(0)) pending.add(taskId);
        }
        if (pending.isEmpty()) return;
        long pickupId = db.queryForObject("""
                INSERT INTO ac_office_file_pickup (company_id, project_id, member_id, files)
                VALUES (?, ?, ?, ?) RETURNING id
                """, Long.class, scope.company().id(), scope.project().id(), userId, pending.size());
        for (Long taskId : pending) db.update("UPDATE ac_task SET file_pickup_id = ?, file_waiting = false WHERE id = ?", pickupId, taskId);
    }

    @Transactional
    public int restoreDeskFiles(long userId) {
        Scope scope = access.forUser(userId);
        return db.update("""
                UPDATE ac_task SET file_waiting = false
                WHERE company_id = ? AND project_id = ? AND assignee_id = ? AND status = 'working' AND file_waiting
                """, scope.company().id(), scope.project().id(), userId);
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public Task get(long userId, long taskId) {
        Scope scope = access.forUser(userId);
        List<Task> tasks = visibleTasks(scope, taskId, access.hasActiveWeeklyRole(scope));
        agents.loadCurrentDrafts(tasks);
        return tasks.stream().findFirst()
                .orElseThrow(ApiFailure::taskMissing);
    }

    private List<Task> visibleTasks(Scope scope, Long taskId, boolean weeklyReviewer) {
        String sql = """
                SELECT t.id, t.title, t.description, t.assignee_id, t.reviewer_id, t.due_date, t.status, t.version,
                       t.initial_points, t.score_reason, draft.id AS draft_id, draft.agent, draft.task_version AS draft_version,
                       draft.evidence_excerpt, draft.created_at AS draft_created_at, draft.current_submission,
                       e.status AS event_status, e.recorded_at, e.note, actor.name AS actor
                FROM ac_task t
                JOIN ac_event e ON e.task_id = t.id
                JOIN ac_member actor ON actor.id = e.actor_id
                LEFT JOIN LATERAL (
                    SELECT d.id, a.name AS agent, d.task_version, d.evidence_excerpt, d.created_at,
                           d.task_version >= (SELECT max(version) FROM ac_event
                               WHERE task_id = t.id AND status = 'submitted') AS current_submission
                    FROM ac_agent_draft d JOIN ac_agent a ON a.id = d.agent_id
                    WHERE d.task_id = t.id
                    ORDER BY current_submission DESC, d.id DESC LIMIT 1
                ) draft ON true
                WHERE
                """ + QUERY_TASK_VISIBILITY;
        List<Object> params = new ArrayList<>(List.of(scope.company().id(), scope.project().id(),
                scope.isOwner(), scope.user().id(), weeklyReviewer, scope.user().id()));
        if (taskId != null) {
            sql += " AND t.id = ?";
            params.add(taskId);
        }
        return db.query(sql + " ORDER BY t.id DESC, e.version", this::readTasks, params.toArray());
    }

    private List<Task> readTasks(ResultSet rs) throws SQLException {
        List<Task> tasks = new ArrayList<>();
        Task current = null;
        while (rs.next()) {
            long id = rs.getLong("id");
            if (current == null || current.id() != id) {
                Integer points = rs.getObject("initial_points", Integer.class);
                InitialScore score = points == null ? null : new InitialScore(points, rs.getString("score_reason"));
                String agent = rs.getString("agent");
                AgentDraft draft = agent == null ? null : new AgentDraft(rs.getLong("draft_id"), agent, rs.getInt("draft_version"),
                        rs.getString("evidence_excerpt"), rs.getTimestamp("draft_created_at").toInstant(),
                        rs.getBoolean("current_submission"));
                current = new Task(id, rs.getString("title"), rs.getString("description"), rs.getLong("assignee_id"),
                        rs.getObject("reviewer_id", Long.class), rs.getObject("due_date", LocalDate.class), rs.getString("status"),
                        rs.getInt("version"), score, draft, new ArrayList<>(), new ArrayList<>());
                tasks.add(current);
            }
            current.history().add(new Event(rs.getString("event_status"), rs.getString("actor"),
                    rs.getTimestamp("recorded_at").toInstant(), rs.getString("note")));
        }
        return tasks;
    }

    @Transactional
    public void draftSubmission(long userId, long taskId, NewAgentDraft input) {
        Scope scope = access.forUser(userId);
        Task task = visibleTasks(scope, taskId, false).stream().findFirst().orElseThrow(ApiFailure::taskMissing);
        record Submission(int version, String evidence) {}
        Submission submission = db.query("""
                SELECT version, note FROM ac_event
                WHERE task_id = ? AND version <= ? AND status = 'submitted'
                ORDER BY version DESC LIMIT 1
                """, (row, index) -> new Submission(row.getInt("version"), row.getString("note")),
                task.id(), task.version()).stream().findFirst()
                .orElseThrow(() -> ApiFailure.invalid("agent.noSubmission"));
        agents.saveDraft(scope, task, input.agentId(), submission.version(), submission.evidence());
    }

    @Transactional
    public long assign(long userId, NewTask input) {
        Scope scope = access.forUser(userId);
        scope.requireOwner();
        String title = text(input.title(), "title", 200, true);
        String description = text(input.description(), "description", 4000, false);
        Integer points = null;
        String reason = null;
        var requestedPoints = input.initialPoints();
        if (requestedPoints != null || input.scoreReason() != null) {
            if (requestedPoints == null || !requestedPoints.isIntegralNumber()
                    || !requestedPoints.canConvertToInt() || requestedPoints.intValue() < 1) {
                throw ApiFailure.invalid("task.initialPoints");
            }
            points = requestedPoints.intValue();
            reason = text(input.scoreReason(), "scoreReason", 4000, true);
        }
        if (input.dueDate() == null || input.dueDate().getYear() < 1 || input.dueDate().getYear() > 9999) {
            throw ApiFailure.invalid("task.dueDate");
        }
        Boolean canAssign = db.queryForObject("""
                SELECT EXISTS (SELECT 1 FROM ac_member
                    WHERE id = ? AND project_id = ? AND company_id = ? AND role = 'employee')
                """, Boolean.class, input.assigneeId(), scope.project().id(), scope.company().id());
        if (!Boolean.TRUE.equals(canAssign)) {
            throw ApiFailure.invalid("task.assignee");
        }
        validateReviewer(scope, input.reviewerId());
        long taskId = db.queryForObject("""
                INSERT INTO ac_task (company_id, project_id, assignee_id, title, description, due_date, status, version,
                                     initial_points, score_reason, reviewer_id)
                VALUES (?, ?, ?, ?, ?, ?, 'assigned', 0, ?, ?, ?) RETURNING id
                """, Long.class, scope.company().id(), scope.project().id(), input.assigneeId(), title, description,
                input.dueDate(), points, reason, input.reviewerId());
        addEvent(scope, taskId, 0, "assigned", "");
        return taskId;
    }

    @Transactional
    public void updateDefaultReviewer(long userId, long employeeId, Long reviewerId) {
        Scope scope = access.forUser(userId);
        scope.requireOwner();
        validateReviewer(scope, reviewerId);
        int updated = db.update("""
                UPDATE ac_member SET default_reviewer_id = ?
                WHERE id = ? AND company_id = ? AND project_id = ? AND role = 'employee'
                """, reviewerId, employeeId, scope.company().id(), scope.project().id());
        if (updated == 0) throw ApiFailure.invalid("task.assignee");
    }

    private void validateReviewer(Scope scope, Long reviewerId) {
        if (reviewerId == null) return;
        Boolean exists = db.queryForObject("""
                SELECT EXISTS (SELECT 1 FROM ac_member WHERE id = ? AND company_id = ? AND project_id = ?)
                """, Boolean.class, reviewerId, scope.company().id(), scope.project().id());
        if (!Boolean.TRUE.equals(exists)) throw ApiFailure.invalid("task.reviewer");
    }

    @Transactional
    public void start(long userId, long taskId, Integer expectedVersion) {
        Scope scope = access.forUser(userId);
        if (scope.isOwner()) throw new ApiFailure(HttpStatus.FORBIDDEN, "task.startAssigneeOnly");
        transition(scope, taskId, expectedVersion, "working", "");
    }

    @Transactional
    public void submit(long userId, long taskId, Submission input) {
        Scope scope = access.forUser(userId);
        if (scope.isOwner()) {
            throw new ApiFailure(HttpStatus.FORBIDDEN, "task.submitAssigneeOnly");
        }
        String evidence = text(input.evidence(), "evidence", 4000, true);
        transition(scope, taskId, input.version(), "submitted", evidence);
    }

    @Transactional
    public void review(long userId, long taskId, Review input) {
        Scope scope = access.forUser(userId);
        String decision = text(input.decision(), "decision", 16, true);
        String status = switch (decision) {
            case "approve" -> "approved";
            case "return" -> "returned";
            default -> throw ApiFailure.invalid("task.decision");
        };
        if (status.equals("approved")) access.lockCompany(scope);
        transition(scope, taskId, input.version(), status, text(input.reason(), "reason", 4000, true));
    }

    private void transition(Scope scope, long taskId, Integer expected, String next, String note) {
        if (expected == null || expected < 0) {
            throw ApiFailure.invalid("task.version");
        }
        boolean review = !scope.isOwner() && (next.equals("returned") || next.equals("approved"));
        record Previous(String status, int version, long assignee, Long reviewer) {}
        var before = db.query("SELECT t.status, t.version, t.assignee_id, t.reviewer_id FROM ac_task t WHERE " + VISIBLE
                        + " AND t.id = ? FOR UPDATE",
                (rs, row) -> new Previous(rs.getString("status"), rs.getInt("version"), rs.getLong("assignee_id"),
                        rs.getObject("reviewer_id", Long.class)),
                scope.company().id(), scope.project().id(), scope.isOwner() || review, scope.user().id(), taskId)
                .stream().findFirst().orElseThrow(() -> review
                        ? new ApiFailure(HttpStatus.FORBIDDEN, "task.reviewerOnly") : ApiFailure.taskMissing());
        if (review && (before.assignee() == scope.user().id() || !"submitted".equals(before.status())
                || (!Long.valueOf(scope.user().id()).equals(before.reviewer()) && !access.hasActiveWeeklyRole(scope)))) {
            throw new ApiFailure(HttpStatus.FORBIDDEN, "task.reviewerOnly");
        }
        if (expected != before.version()) {
            throw new ApiFailure(HttpStatus.CONFLICT, "task.changed");
        }
        boolean allowed = switch (next) {
            case "working" -> before.status().equals("assigned");
            case "submitted" -> before.status().equals("assigned") || before.status().equals("working") || before.status().equals("returned");
            case "returned", "approved" -> before.status().equals("submitted");
            default -> false;
        };
        if (!allowed) {
            throw new ApiFailure(HttpStatus.CONFLICT, "task.invalidTransition");
        }
        db.update("UPDATE ac_task SET status = ?, version = version + 1, file_waiting = ? WHERE id = ?",
                next, next.equals("working"), taskId);
        addEvent(scope, taskId, before.version() + 1, next, note);
    }

    private void addEvent(Scope scope, long taskId, int version, String status, String note) {
        db.update("""
                INSERT INTO ac_event (task_id, version, company_id, project_id, actor_id, status, note)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """, taskId, version, scope.company().id(), scope.project().id(), scope.user().id(), status, note);
    }
}
