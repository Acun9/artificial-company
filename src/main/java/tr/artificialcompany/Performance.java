package tr.artificialcompany;

import static tr.artificialcompany.OfficeData.PerformanceEntry;

import java.util.List;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

@Component
class Performance {
    private final JdbcTemplate db;

    Performance(JdbcTemplate db) {
        this.db = db;
    }

    List<PerformanceEntry> list(OfficeAccess.Scope scope) {
        // Use the task's project and assignee for detail visibility, including for contributions.
        return db.query("""
                WITH awards AS (
                    SELECT t.id AS task_id, t.assignee_id AS member_id, 'approved-task' AS category,
                           COALESCE(correction.points, t.initial_points) AS points,
                           COALESCE(correction.reason, t.score_reason) AS reason
                    FROM ac_task t
                    LEFT JOIN LATERAL (
                        SELECT points, reason FROM ac_score_event
                        WHERE task_id = t.id AND points IS NOT NULL
                        ORDER BY phase DESC LIMIT 1
                    ) correction ON true
                    WHERE t.company_id = ? AND t.status = 'approved' AND t.initial_points IS NOT NULL
                    UNION ALL
                    SELECT c.task_id, c.helper_id, 'verified-contribution', c.points, c.reason
                    FROM ac_help_contribution c
                    WHERE c.company_id = ?
                ), visible_awards AS (
                    SELECT a.*, m.name, t.title,
                           t.project_id = ? AND (? OR t.assignee_id = ?) AS show_details
                    FROM awards a
                    JOIN ac_member m ON m.id = a.member_id
                    JOIN ac_task t ON t.id = a.task_id
                )
                SELECT member_id, name, category, points,
                       CASE WHEN show_details THEN title END AS task_title,
                       CASE WHEN show_details THEN reason END AS visible_reason
                FROM visible_awards
                ORDER BY member_id, task_id DESC, category
                """, (rs, row) -> new PerformanceEntry(rs.getLong("member_id"), rs.getString("name"),
                rs.getString("category"), rs.getInt("points"), rs.getString("task_title"),
                rs.getString("visible_reason")),
                scope.company().id(), scope.company().id(), scope.project().id(), scope.isOwner(), scope.user().id());
    }
}
