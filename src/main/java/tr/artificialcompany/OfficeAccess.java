package tr.artificialcompany;

import static tr.artificialcompany.OfficeData.*;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

@Component
class OfficeAccess {
    private final JdbcTemplate db;

    OfficeAccess(JdbcTemplate db) {
        this.db = db;
    }

    record Scope(Member user, Named company, Named project) {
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
                SELECT m.id, m.name, m.role, c.id AS company_id, c.name AS company_name,
                       p.id AS project_id, p.name AS project_name
                FROM ac_member m
                JOIN ac_company c ON c.id = m.company_id
                JOIN ac_project p ON p.id = m.project_id AND p.company_id = m.company_id
                WHERE m.id = ?
                """, (rs, row) -> new Scope(
                        new Member(rs.getLong("id"), rs.getString("name"), rs.getString("role")),
                        new Named(rs.getLong("company_id"), rs.getString("company_name")),
                        new Named(rs.getLong("project_id"), rs.getString("project_name"))
                ), id).stream().findFirst().orElseThrow(ApiFailure::loginRequired);
    }
}
