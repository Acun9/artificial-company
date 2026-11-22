package tr.artificialcompany;

import static tr.artificialcompany.OfficeData.*;
import static tr.artificialcompany.OfficeFields.text;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
class HelpBoard {
    private final JdbcTemplate db;
    private final OfficeAccess access;

    HelpBoard(JdbcTemplate db, OfficeAccess access) {
        this.db = db;
        this.access = access;
    }

    List<HelpRequest> list(OfficeAccess.Scope scope) {
        return db.query("""
                SELECT r.task_id, r.requester_id, requester.name AS requester, r.summary, t.status <> 'approved' AS open,
                       o.helper_id, helper.name AS helper, o.note, o.accepted, c.points
                FROM ac_help_request r
                JOIN ac_task t ON t.id = r.task_id
                JOIN ac_member requester ON requester.id = r.requester_id
                LEFT JOIN ac_help_offer o ON o.task_id = r.task_id
                LEFT JOIN ac_member helper ON helper.id = o.helper_id
                LEFT JOIN ac_help_contribution c ON c.task_id = o.task_id AND c.helper_id = o.helper_id
                WHERE r.company_id = ? AND r.project_id = ?
                ORDER BY r.task_id DESC, o.helper_id
                """, rows -> {
            var requests = new LinkedHashMap<Long, HelpRequest>();
            while (rows.next()) {
                long taskId = rows.getLong("task_id");
                if (!requests.containsKey(taskId)) {
                    requests.put(taskId, new HelpRequest(taskId, rows.getLong("requester_id"), rows.getString("requester"),
                            rows.getString("summary"), rows.getBoolean("open"), new ArrayList<>()));
                }
                Long helperId = rows.getObject("helper_id", Long.class);
                if (helperId != null) {
                    requests.get(taskId).offers().add(new HelpOffer(helperId, rows.getString("helper"),
                            rows.getString("note"), rows.getBoolean("accepted"), rows.getObject("points", Integer.class)));
                }
            }
            return List.copyOf(requests.values());
        }, scope.company().id(), scope.project().id());
    }

    @Transactional
    public void open(long userId, OpenHelp input) {
        var scope = access.forUser(userId);
        String summary = text(input.summary(), "helpSummary", 1000, true);
        lockOpenTask(scope, input.taskId());
        int inserted = db.update("""
                INSERT INTO ac_help_request (task_id, company_id, project_id, requester_id, summary)
                SELECT id, company_id, project_id, assignee_id, ? FROM ac_task
                WHERE id = ? AND company_id = ? AND project_id = ? AND assignee_id = ? AND status <> 'approved'
                ON CONFLICT (task_id) DO NOTHING
                """, summary, input.taskId(), scope.company().id(), scope.project().id(), userId);
        if (inserted == 0) throw unavailable();
    }

    @Transactional
    public void offer(long userId, long taskId, OfferHelp input) {
        var scope = access.forUser(userId);
        if (scope.isOwner()) throw unavailable();
        String note = text(input.note(), "helpOffer", 1000, true);
        lockOpenTask(scope, taskId);
        int inserted = db.update("""
                INSERT INTO ac_help_offer (task_id, company_id, project_id, helper_id, note)
                SELECT r.task_id, r.company_id, r.project_id, ?, ? FROM ac_help_request r
                JOIN ac_task t ON t.id = r.task_id
                WHERE r.task_id = ? AND r.company_id = ? AND r.project_id = ?
                  AND r.requester_id <> ? AND t.status <> 'approved'
                ON CONFLICT (task_id, helper_id) DO NOTHING
                """, userId, note, taskId, scope.company().id(), scope.project().id(), userId);
        if (inserted == 0) throw unavailable();
    }

    @Transactional
    public void accept(long userId, long taskId, long helperId) {
        var scope = access.forUser(userId);
        lockOpenTask(scope, taskId);
        int updated = db.update("""
                UPDATE ac_help_offer o SET accepted = true
                FROM ac_help_request r JOIN ac_task t ON t.id = r.task_id
                WHERE o.task_id = r.task_id AND r.task_id = ? AND o.helper_id = ?
                  AND r.company_id = ? AND r.project_id = ? AND r.requester_id = ? AND t.status <> 'approved'
                """, taskId, helperId, scope.company().id(), scope.project().id(), userId);
        if (updated == 0) throw unavailable();
    }

    @Transactional
    public void verify(long userId, long taskId, long helperId, VerifyHelp input) {
        var scope = access.forUser(userId);
        scope.requireOwner();
        var points = input.points();
        if (points == null || !points.isIntegralNumber() || !points.canConvertToInt() || points.intValue() < 1) {
            throw ApiFailure.invalid("help.points");
        }
        String reason = text(input.reason(), "contributionReason", 4000, true);
        access.lockCompany(scope);
        int inserted = db.update("""
                INSERT INTO ac_help_contribution (task_id, helper_id, project_id, company_id, reviewer_id, points, reason)
                SELECT o.task_id, o.helper_id, o.project_id, o.company_id, ?, ?, ?
                FROM ac_help_offer o JOIN ac_task t ON t.id = o.task_id
                WHERE o.task_id = ? AND o.helper_id = ? AND o.company_id = ? AND o.project_id = ?
                  AND o.accepted AND t.status = 'approved'
                ON CONFLICT (task_id, helper_id) DO NOTHING
                """, userId, points.intValue(), reason, taskId, helperId, scope.company().id(), scope.project().id());
        if (inserted == 0) throw unavailable();
    }

    private ApiFailure unavailable() {
        return new ApiFailure(HttpStatus.CONFLICT, "help.unavailable");
    }

    private void lockOpenTask(OfficeAccess.Scope scope, Long taskId) {
        var matched = db.query("""
                SELECT id FROM ac_task WHERE id = ? AND company_id = ? AND project_id = ?
                AND status <> 'approved' FOR UPDATE
                """, (row, index) -> row.getLong("id"), taskId, scope.company().id(), scope.project().id());
        if (matched.isEmpty()) throw unavailable();
    }
}
