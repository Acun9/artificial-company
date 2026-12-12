package tr.artificialcompany;

import static tr.artificialcompany.OfficeData.*;

import java.util.ArrayList;
import java.util.List;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

@Component
class OfficeAccess {
    private final JdbcTemplate db;
    private final boolean trialWeeklyRoles;

    OfficeAccess(JdbcTemplate db, @Value("${ac.trial-weekly-roles:false}") boolean trialWeeklyRoles) {
        this.db = db;
        this.trialWeeklyRoles = trialWeeklyRoles;
    }

    record Scope(Member user, Named company, Named project, int managerDeskCount, String username, boolean weeklyCandidate) {
        boolean isOwner() {
            return user.role().equals("owner");
        }

        void requireOwner() {
            if (!isOwner()) {
                throw new ApiFailure(HttpStatus.FORBIDDEN, "office.ownerOnly");
            }
        }
    }

    Scope forUser(long id) {
        return db.query("""
                SELECT m.id, m.name, m.role, m.username, m.weekly_candidate, m.default_reviewer_id,
                       c.id AS company_id, c.name AS company_name, c.manager_desk_count,
                       p.id AS project_id, p.name AS project_name
                FROM ac_member m
                JOIN ac_company c ON c.id = m.company_id
                JOIN ac_project p ON p.id = m.project_id AND p.company_id = m.company_id
                WHERE m.id = ?
                """, (rs, row) -> new Scope(
                        new Member(rs.getLong("id"), rs.getString("name"), rs.getString("role"),
                                rs.getObject("default_reviewer_id", Long.class)),
                        new Named(rs.getLong("company_id"), rs.getString("company_name")),
                        new Named(rs.getLong("project_id"), rs.getString("project_name")),
                        rs.getInt("manager_desk_count"), rs.getString("username"), rs.getBoolean("weekly_candidate")
                ), id).stream().findFirst().orElseThrow(ApiFailure::loginRequired);
    }

    List<Named> textProjects(Scope home) {
        if (home.isOwner()) return List.of();
        return db.query("""
                SELECT p.id, p.name FROM ac_project_text_reader r JOIN ac_project p
                ON p.id = r.project_id AND p.company_id = r.company_id
                WHERE r.company_id = ? AND r.member_id = ? ORDER BY p.id
                """, (rs, row) -> new Named(rs.getLong(1), rs.getString(2)), home.company().id(), home.user().id());
    }

    Scope agentProject(Scope home, Long projectId) {
        if (projectId == null || home.project().id() == projectId) return home;
        if (!home.isOwner()) {
            for (var project : textProjects(home)) {
                if (project.id() == projectId) return new Scope(home.user(), home.company(), project,
                        home.managerDeskCount(), home.username(), home.weeklyCandidate());
            }
        } else {
            var project = db.query("""
                    SELECT p.id, p.name FROM ac_project p JOIN ac_project_membership m
                    ON m.project_id = p.id AND m.company_id = p.company_id
                    WHERE m.member_id = ? AND p.company_id = ? AND p.id = ?
                    """, (rs, row) -> new Named(rs.getLong(1), rs.getString(2)),
                    home.user().id(), home.company().id(), projectId).stream().findFirst();
            if (project.isPresent()) return new Scope(home.user(), home.company(), project.get(),
                    home.managerDeskCount(), home.username(), home.weeklyCandidate());
        }
        throw new ApiFailure(HttpStatus.NOT_FOUND, "agentJob.missing");
    }

    List<WeeklyRole> weeklyRoles(Scope scope) {
        if (!trialWeeklyRoles) return List.of();
        List<WeeklyRole> candidates = db.query("""
                SELECT t.member_id, t.seat, t.starts_at, t.ends_at, t.reason, t.earned_points, t.drawn_by_lot
                FROM ac_weekly_trial_term t JOIN ac_member m ON m.id = t.member_id
                WHERE t.company_id = ? AND t.project_id = ? AND m.role = 'employee'
                  AND t.starts_at <= statement_timestamp() AND statement_timestamp() < t.ends_at
                ORDER BY t.seat, t.starts_at DESC, t.member_id
                """, (row, index) -> new WeeklyRole(row.getLong("member_id"), row.getInt("seat"),
                row.getTimestamp("starts_at").toInstant(), row.getTimestamp("ends_at").toInstant(),
                row.getString("reason"), row.getObject("earned_points", Long.class), row.getBoolean("drawn_by_lot")),
                scope.company().id(), scope.project().id());
        List<WeeklyRole> active = new ArrayList<>(2);
        for (WeeklyRole candidate : candidates) {
            if (active.stream().noneMatch(role -> role.seat() == candidate.seat() || role.memberId() == candidate.memberId())) {
                active.add(candidate);
            }
        }
        return List.copyOf(active);
    }

    boolean hasActiveWeeklyRole(Scope scope) {
        return !scope.isOwner() && weeklyRoles(scope).stream().anyMatch(role -> role.memberId() == scope.user().id());
    }

    WeeklyCandidacy candidacy(Scope scope) {
        boolean available = trialWeeklyRoles && !scope.isOwner();
        return new WeeklyCandidacy(available, available && scope.weeklyCandidate());
    }

    boolean weeklyTrialsEnabled() {
        return trialWeeklyRoles;
    }

    void lockCompany(Scope scope) {
        db.queryForObject("SELECT id FROM ac_company WHERE id = ? FOR UPDATE", Long.class, scope.company().id());
    }

    List<Long> weeklyRanking(Scope scope) {
        if (!trialWeeklyRoles) return List.of();
        return db.queryForList("""
                SELECT r.member_id FROM ac_weekly_trial_rank r
                JOIN ac_weekly_trial_cycle c USING (company_id, project_id, starts_at)
                WHERE r.company_id = ? AND r.project_id = ?
                  AND c.starts_at <= statement_timestamp() AND statement_timestamp() < c.ends_at
                ORDER BY r.position
                """, Long.class, scope.company().id(), scope.project().id());
    }

}
