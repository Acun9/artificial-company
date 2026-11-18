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

    // Used for both reading private task history and changing its state.
    private static final String VISIBLE = """
            t.company_id = ? AND t.project_id = ? AND (? OR t.assignee_id = ?)
            """;

    Tasks(JdbcTemplate db, OfficeAccess access) {
        this.db = db;
        this.access = access;
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public State state(long userId) {
        Scope scope = access.forUser(userId);
        List<Member> members = db.query("""
                SELECT id, name, role FROM ac_member WHERE company_id = ? AND project_id = ? ORDER BY id
                """, (rs, row) -> new Member(rs.getLong("id"), rs.getString("name"), rs.getString("role")),
                scope.company().id(), scope.project().id());
        return new State(scope.user(), scope.company(), scope.project(), members, visibleTasks(scope, null));
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public Task get(long userId, long taskId) {
        return visibleTasks(access.forUser(userId), taskId).stream().findFirst().orElseThrow(ApiFailure::taskMissing);
    }

    private List<Task> visibleTasks(Scope scope, Long taskId) {
        String sql = """
                SELECT t.id, t.title, t.description, t.assignee_id, t.due_date, t.status, t.version,
                       e.status AS event_status, e.recorded_at, e.note, actor.name AS actor
                FROM ac_task t
                JOIN ac_event e ON e.task_id = t.id
                JOIN ac_member actor ON actor.id = e.actor_id
                WHERE
                """ + VISIBLE;
        List<Object> params = new ArrayList<>(List.of(scope.company().id(), scope.project().id(),
                scope.isOwner(), scope.user().id()));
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
                current = new Task(id, rs.getString("title"), rs.getString("description"), rs.getLong("assignee_id"),
                        rs.getObject("due_date", LocalDate.class), rs.getString("status"),
                        rs.getInt("version"), new ArrayList<>());
                tasks.add(current);
            }
            current.history().add(new Event(rs.getString("event_status"), rs.getString("actor"),
                    rs.getTimestamp("recorded_at").toInstant(), rs.getString("note")));
        }
        return tasks;
    }

    @Transactional
    public long assign(long userId, NewTask input) {
        Scope scope = access.forUser(userId);
        scope.requireOwner();
        String title = text(input.title(), "title", 200, true);
        String description = text(input.description(), "description", 4000, false);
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
        long taskId = db.queryForObject("""
                INSERT INTO ac_task (company_id, project_id, assignee_id, title, description, due_date, status, version)
                VALUES (?, ?, ?, ?, ?, ?, 'assigned', 0) RETURNING id
                """, Long.class, scope.company().id(), scope.project().id(), input.assigneeId(), title, description, input.dueDate());
        addEvent(scope, taskId, 0, "assigned", "");
        return taskId;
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
        scope.requireOwner();
        String decision = text(input.decision(), "decision", 16, true);
        String status = switch (decision) {
            case "approve" -> "approved";
            case "return" -> "returned";
            default -> throw ApiFailure.invalid("task.decision");
        };
        transition(scope, taskId, input.version(), status, text(input.reason(), "reason", 4000, true));
    }

    private void transition(Scope scope, long taskId, Integer expected, String next, String note) {
        if (expected == null || expected < 0) {
            throw ApiFailure.invalid("task.version");
        }
        record Previous(String status, int version) {}
        var before = db.query("SELECT t.status, t.version FROM ac_task t WHERE " + VISIBLE + " AND t.id = ? FOR UPDATE",
                (rs, row) -> new Previous(rs.getString("status"), rs.getInt("version")),
                scope.company().id(), scope.project().id(), scope.isOwner(), scope.user().id(), taskId)
                .stream().findFirst().orElseThrow(ApiFailure::taskMissing);
        if (expected != before.version()) {
            throw new ApiFailure(HttpStatus.CONFLICT, "task.changed");
        }
        boolean allowed = switch (next) {
            case "submitted" -> before.status().equals("assigned") || before.status().equals("returned");
            case "returned", "approved" -> before.status().equals("submitted");
            default -> false;
        };
        if (!allowed) {
            throw new ApiFailure(HttpStatus.CONFLICT, "task.invalidTransition");
        }
        db.update("UPDATE ac_task SET status = ?, version = version + 1 WHERE id = ?", next, taskId);
        addEvent(scope, taskId, before.version() + 1, next, note);
    }

    private void addEvent(Scope scope, long taskId, int version, String status, String note) {
        db.update("""
                INSERT INTO ac_event (task_id, version, company_id, project_id, actor_id, status, note)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """, taskId, version, scope.company().id(), scope.project().id(), scope.user().id(), status, note);
    }
}
