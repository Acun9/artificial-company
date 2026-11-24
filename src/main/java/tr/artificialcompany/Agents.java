package tr.artificialcompany;

import static tr.artificialcompany.OfficeData.*;
import static tr.artificialcompany.OfficeFields.text;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

@Component
class Agents {
    private final JdbcTemplate db;
    private final NamedParameterJdbcTemplate namedDb;
    private final OfficeAccess access;

    Agents(JdbcTemplate db, OfficeAccess access) {
        this.db = db;
        this.namedDb = new NamedParameterJdbcTemplate(db);
        this.access = access;
    }

    List<AgentDesk> desks(OfficeAccess.Scope scope) {
        return db.query("""
                SELECT id, name, created_by = ? AS assigned_to_you
                FROM ac_agent WHERE company_id = ? AND project_id = ? ORDER BY id LIMIT 10
                """, (row, index) -> new AgentDesk(row.getLong("id"), row.getString("name"), row.getBoolean("assigned_to_you")),
                scope.user().id(), scope.company().id(), scope.project().id());
    }

    private List<AgentRequest> requests(OfficeAccess.Scope scope, boolean all) {
        return db.query("""
                SELECT r.id, r.name, r.status, requester.name AS requester, p.name AS parent,
                       reviewer.name AS reviewer, r.review_reason
                FROM ac_agent_request r
                JOIN ac_member requester ON requester.id = r.requester_id
                LEFT JOIN ac_agent p ON p.id = r.parent_agent_id
                LEFT JOIN ac_member reviewer ON reviewer.id = r.reviewer_id
                WHERE r.company_id = ? AND r.project_id = ? AND (? OR r.requester_id = ?) ORDER BY r.id DESC
                """, (row, index) -> new AgentRequest(row.getLong("id"), row.getString("name"), row.getString("status"),
                row.getString("requester"), row.getString("parent"), row.getString("reviewer"), row.getString("review_reason")),
                scope.company().id(), scope.project().id(), all, scope.user().id());
    }

    List<AgentRequest> ownRequests(OfficeAccess.Scope scope) {
        return requests(scope, false);
    }

    AgentControls controls(OfficeAccess.Scope scope) {
        boolean managesAgents = canManage(scope);
        List<Long> allowed = managesAgents ? db.queryForList("""
                SELECT employee_id FROM ac_agent_permission WHERE company_id = ? AND project_id = ? ORDER BY employee_id
                """, Long.class, scope.company().id(), scope.project().id()) : List.of();
        return new AgentControls(managesAgents, managesAgents, allowed, managesAgents ? requests(scope, true) : List.of());
    }

    @Transactional
    public long request(long userId, Long parentId, NewAgentRequest input) {
        var scope = access.forUser(userId);
        if (input.clientKey() == null) throw ApiFailure.invalid("request.invalidInput");
        String name = text(input.name(), "agentName", 100, true);
        access.lockCompany(scope);
        if (parentId != null) requireAssignedAgent(scope, parentId);
        List<Long> created = db.query("""
                INSERT INTO ac_agent_request (company_id, project_id, requester_id, client_key, name, parent_agent_id)
                VALUES (?, ?, ?, ?, ?, ?)
                ON CONFLICT (requester_id, client_key) DO NOTHING
                RETURNING id
                """, (row, index) -> row.getLong("id"), scope.company().id(), scope.project().id(),
                userId, input.clientKey(), name, parentId);
        if (created.isEmpty()) {
            return db.query("""
                    SELECT id FROM ac_agent_request WHERE requester_id = ? AND client_key = ?
                    AND company_id = ? AND project_id = ? AND name = ? AND parent_agent_id IS NOT DISTINCT FROM ?
                    """, (row, index) -> row.getLong("id"), userId, input.clientKey(),
                    scope.company().id(), scope.project().id(), name, parentId).stream().findFirst()
                    .orElseThrow(() -> new ApiFailure(HttpStatus.CONFLICT, "agent.requestConflict"));
        }
        long requestId = created.get(0);
        if (parentId == null && (canManage(scope) || mayCreate(scope))) approve(scope, findRequest(scope, requestId), null, null);
        return requestId;
    }

    private boolean mayCreate(OfficeAccess.Scope scope) {
        return Boolean.TRUE.equals(db.queryForObject("""
                SELECT EXISTS (SELECT 1 FROM ac_agent_permission WHERE employee_id = ? AND company_id = ? AND project_id = ?)
                """, Boolean.class, scope.user().id(), scope.company().id(), scope.project().id()));
    }

    @Transactional
    public void setPermission(long userId, long employeeId, ChangeAgentPermission input) {
        var scope = access.forUser(userId);
        if (input.allowed() == null) throw ApiFailure.invalid("request.invalidInput");
        access.lockCompany(scope);
        if (employeeId == userId || !canManage(scope)) throw forbidden("agent.authority");
        if (!Boolean.TRUE.equals(db.queryForObject("""
                SELECT EXISTS (SELECT 1 FROM ac_member
                    WHERE id = ? AND company_id = ? AND project_id = ? AND role = 'employee')
                """, Boolean.class, employeeId, scope.company().id(), scope.project().id()))) {
            throw forbidden("agent.authority");
        }
        if (input.allowed()) {
            db.update("""
                    INSERT INTO ac_agent_permission (employee_id, project_id, company_id, granted_by)
                    VALUES (?, ?, ?, ?) ON CONFLICT (employee_id) DO NOTHING
                    """, employeeId, scope.project().id(), scope.company().id(), userId);
        } else {
            db.update("DELETE FROM ac_agent_permission WHERE employee_id = ? AND company_id = ? AND project_id = ?",
                    employeeId, scope.company().id(), scope.project().id());
        }
    }

    @Transactional
    public void review(long userId, long requestId, ReviewAgentRequest input) {
        var scope = access.forUser(userId);
        String decision = input.decision();
        if (!"approve".equals(decision) && !"reject".equals(decision)) throw ApiFailure.invalid("request.invalidInput");
        String reason = text(input.reason(), "agentReviewReason", 1000, true);
        access.lockCompany(scope);
        if (!canManage(scope)) throw forbidden("agent.authority");
        Pending request = findRequest(scope, requestId);
        String outcome = decision.equals("approve") ? "approved" : "rejected";
        if (request.status().equals(outcome)) return;
        if (!request.status().equals("pending")) throw new ApiFailure(HttpStatus.CONFLICT, "agent.requestConflict");
        if (decision.equals("approve")) {
            approve(scope, request, userId, reason);
        } else {
            db.update("UPDATE ac_agent_request SET status = 'rejected', reviewer_id = ?, review_reason = ? WHERE id = ?",
                    userId, reason, request.id());
        }
    }

    private record Pending(long id, long requester, String name, Long parent, String status) {}

    private Pending findRequest(OfficeAccess.Scope scope, long requestId) {
        return db.query("""
                SELECT id, requester_id, name, parent_agent_id, status FROM ac_agent_request
                WHERE id = ? AND company_id = ? AND project_id = ?
                """, (row, index) -> new Pending(row.getLong("id"), row.getLong("requester_id"), row.getString("name"),
                row.getObject("parent_agent_id", Long.class), row.getString("status")),
                requestId, scope.company().id(), scope.project().id()).stream().findFirst()
                .orElseThrow(() -> forbidden("agent.authority"));
    }

    private void approve(OfficeAccess.Scope scope, Pending request, Long reviewer, String reason) {
        long count = db.queryForObject("SELECT count(*) FROM ac_agent WHERE company_id = ?", Long.class, scope.company().id());
        if (count >= 10) throw new ApiFailure(HttpStatus.CONFLICT, "agent.full");
        long agentId = db.queryForObject("""
                INSERT INTO ac_agent (company_id, project_id, name, created_by, parent_id)
                VALUES (?, ?, ?, ?, ?) RETURNING id
                """, Long.class, scope.company().id(), scope.project().id(), request.name(), request.requester(), request.parent());
        db.update("""
                UPDATE ac_agent_request SET status = 'approved', reviewer_id = ?, review_reason = ?, created_agent_id = ?
                WHERE id = ?
                """, reviewer, reason, agentId, request.id());
    }

    private boolean canManage(OfficeAccess.Scope scope) {
        return scope.isOwner() || access.hasActiveWeeklyRole(scope);
    }

    private void requireAssignedAgent(OfficeAccess.Scope scope, long agentId) {
        if (!Boolean.TRUE.equals(db.queryForObject("""
                SELECT EXISTS (SELECT 1 FROM ac_agent WHERE id = ? AND company_id = ? AND project_id = ? AND created_by = ?)
                """, Boolean.class, agentId, scope.company().id(), scope.project().id(), scope.user().id()))) {
            throw forbidden("agent.select");
        }
    }

    private static ApiFailure forbidden(String key) {
        return new ApiFailure(HttpStatus.FORBIDDEN, key);
    }

    void loadCurrentDrafts(List<Task> tasks) {
        Map<Long, Task> withDrafts = new HashMap<>();
        for (Task task : tasks) {
            if (task.agentDraft() != null && task.agentDraft().currentSubmission()) withDrafts.put(task.id(), task);
        }
        if (withDrafts.isEmpty()) return;
        namedDb.query("""
                SELECT * FROM (
                    SELECT DISTINCT ON (d.task_id, d.agent_id)
                           d.task_id, d.id, a.name AS agent, d.task_version, d.evidence_excerpt, d.created_at
                    FROM ac_agent_draft d JOIN ac_agent a ON a.id = d.agent_id
                    WHERE d.task_id IN (:taskIds) AND d.task_version >= (
                        SELECT max(version) FROM ac_event WHERE task_id = d.task_id AND status = 'submitted'
                    )
                    ORDER BY d.task_id, d.agent_id, d.id DESC
                ) current_drafts ORDER BY task_id, id DESC
                """, Map.of("taskIds", withDrafts.keySet()), row -> {
            AgentDraft draft = new AgentDraft(row.getLong("id"), row.getString("agent"), row.getInt("task_version"),
                    row.getString("evidence_excerpt"), row.getTimestamp("created_at").toInstant(), true);
            withDrafts.get(row.getLong("task_id")).agentDrafts().add(draft);
        });
    }

    void saveDraft(OfficeAccess.Scope scope, Task task, Long agentId, int submissionVersion, String evidence) {
        if (agentId == null) throw ApiFailure.invalid("agent.select");
        String excerpt = evidence.replaceAll("(?U)\\s+", " ").strip();
        int limit = 400;
        if (excerpt.codePointCount(0, excerpt.length()) > limit) {
            excerpt = excerpt.substring(0, excerpt.offsetByCodePoints(0, limit)).stripTrailing() + "…";
        }
        requireAssignedAgent(scope, agentId);
        db.update("""
                INSERT INTO ac_agent_draft (task_id, task_version, company_id, project_id, agent_id, requested_by,
                                            evidence_excerpt)
                SELECT ?, ?, ?, ?, ?, ?, ?
                WHERE NOT EXISTS (
                    SELECT 1 FROM ac_agent_draft
                    WHERE task_id = ? AND agent_id = ? AND task_version BETWEEN ? AND ?
                )
                ON CONFLICT (task_id, task_version, agent_id) DO NOTHING
                """, task.id(), submissionVersion, scope.company().id(), scope.project().id(), agentId, scope.user().id(), excerpt,
                task.id(), agentId, submissionVersion, task.version());
    }
}
