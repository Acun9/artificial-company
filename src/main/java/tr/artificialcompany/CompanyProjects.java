package tr.artificialcompany;

import jakarta.servlet.http.HttpSession;
import java.util.List;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import tr.artificialcompany.OfficeData.Named;

@RestController
@RequestMapping("/api/company/projects")
class CompanyProjects {
    private final OfficeAccess access;
    private final JdbcTemplate db;

    CompanyProjects(OfficeAccess access, JdbcTemplate db) {
        this.access = access;
        this.db = db;
    }

    record NewProject(String name) {}
    record AgentRole(String role, String model, @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL) String name, Integer position) {}
    record Roster(List<AgentRole> roles, List<Named> seatMembers) {}

    @GetMapping
    List<Named> list(HttpSession session) {
        var scope = ownerScope(session);
        return db.query("SELECT id, name FROM ac_project WHERE company_id = ? ORDER BY id",
                (row, index) -> new Named(row.getLong("id"), row.getString("name")), scope.company().id());
    }

    @PostMapping
    @Transactional
    Named create(@RequestBody NewProject input, HttpSession session) {
        var scope = ownerScope(session);
        String name = OfficeFields.text(input.name(), "project", 100, true);
        long id = db.queryForObject("INSERT INTO ac_project (company_id, name) VALUES (?, ?) RETURNING id",
                Long.class, scope.company().id(), name);
        db.update("""
                INSERT INTO ac_project_membership(member_id, project_id, company_id)
                SELECT id, ?, company_id FROM ac_member WHERE company_id = ? AND role = 'owner'
                """, id, scope.company().id());
        return new Named(id, name);
    }

    @GetMapping("/{projectId}/roster")
    Roster roster(@PathVariable long projectId, HttpSession session) {
        var scope = ownerScope(session);
        requireProject(scope, projectId, false);
        return new Roster(db.query("""
                SELECT role, model, agent_name, position FROM ac_project_agent_role
                WHERE company_id = ? AND project_id = ? ORDER BY role, position
                """, (row, index) -> new AgentRole(row.getString("role"), row.getString("model"), row.getString("agent_name"), row.getInt("position")),
                scope.company().id(), projectId), db.query(
                "SELECT id, name FROM ac_member WHERE company_id = ? ORDER BY name, id",
                (row, index) -> new Named(row.getLong("id"), row.getString("name")), scope.company().id()));
    }

    @Transactional
    @PostMapping("/{projectId}/roster")
    Roster saveRoster(@PathVariable long projectId, @RequestBody Roster input, HttpSession session) {
        var scope = ownerScope(session);
        requireProject(scope, projectId, true);
        if (input.roles() == null || input.roles().stream().anyMatch(item -> item == null || item.role() == null
                || !List.of("manager", "developer", "tester").contains(item.role()))
                || input.roles().stream().filter(item -> item.role().equals("manager")).count() > 1
                || input.roles().stream().filter(item -> item.role().equals("tester")).count() > 1) {
            throw ApiFailure.invalid("roster.roles");
        }
        var roles = input.roles().stream().map(item -> new AgentRole(item.role(),
                LocalCodexJobRunner.validatedModel(item.model()), null, null)).toList();
        db.update("DELETE FROM ac_project_agent_role WHERE company_id = ? AND project_id = ? AND agent_name IS NULL", scope.company().id(), projectId);
        for (int position = 0; position < roles.size(); position++) {
            var role = roles.get(position);
            db.update("INSERT INTO ac_project_agent_role (company_id, project_id, role, position, model) VALUES (?, ?, ?, ?, ?)",
                    scope.company().id(), projectId, role.role(), position, role.model());
        }
        return roster(projectId, session);
    }

    private void requireProject(OfficeAccess.Scope scope, long projectId, boolean lock) {
        String sql = "SELECT id FROM ac_project WHERE company_id = ? AND id = ?" + (lock ? " FOR UPDATE" : "");
        if (db.queryForList(sql, Long.class, scope.company().id(), projectId).isEmpty()) {
            throw new ApiFailure(org.springframework.http.HttpStatus.NOT_FOUND, "roster.projectMissing");
        }
    }

    private OfficeAccess.Scope ownerScope(HttpSession session) {
        if (!(session.getAttribute("accountId") instanceof Long id)) throw ApiFailure.loginRequired();
        var scope = access.forUser(id);
        scope.requireOwner();
        return scope;
    }
}
