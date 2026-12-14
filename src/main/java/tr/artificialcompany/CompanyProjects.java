package tr.artificialcompany;

import jakarta.servlet.http.HttpSession;
import java.util.ArrayDeque;
import java.util.HashMap;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;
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
    record TextReader(long id, String name, boolean allowed) {}
    record TextAccess(Boolean allowed) {}
    record Roster(List<AgentRole> roles, List<Named> seatMembers, List<TextReader> textReaders) {}
    private record ModelRole(String role, String model) {}

    private List<AgentRole> companyRoles(long companyId) {
        return db.query("""
                SELECT role, model, agent_name, position FROM ac_company_agent_role
                WHERE company_id = ? AND active ORDER BY sort_order, position, role
                """, (row, index) -> new AgentRole(row.getString("role"), row.getString("model"),
                row.getString("agent_name"), row.getInt("position")), companyId);
    }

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
        return new Roster(companyRoles(scope.company().id()), db.query(
                "SELECT id, name FROM ac_member WHERE company_id = ? ORDER BY name, id",
                (row, index) -> new Named(row.getLong("id"), row.getString("name")), scope.company().id()), db.query("""
                SELECT m.id, m.name, r.member_id IS NOT NULL FROM ac_member m
                LEFT JOIN ac_project_text_reader r ON r.member_id = m.id AND r.company_id = m.company_id AND r.project_id = ?
                WHERE m.company_id = ? AND m.role = 'employee' ORDER BY m.name, m.id
                """, (row, index) -> new TextReader(row.getLong(1), row.getString(2), row.getBoolean(3)),
                projectId, scope.company().id()));
    }

    @Transactional
    @PostMapping("/{projectId}/text-readers/{memberId}")
    TextAccess setTextAccess(@PathVariable long projectId, @PathVariable long memberId,
                             @RequestBody TextAccess input, HttpSession session) {
        var scope = ownerScope(session);
        if (input.allowed() == null) throw ApiFailure.invalid("request.invalidInput");
        requireProject(scope, projectId, true);
        long companyId = scope.company().id();
        if (db.queryForList("SELECT id FROM ac_member WHERE company_id = ? AND id = ? AND role = 'employee'",
                Long.class, companyId, memberId).isEmpty()) {
            throw new ApiFailure(HttpStatus.NOT_FOUND, "roster.projectMissing");
        }
        if (input.allowed()) {
            db.update("""
                    INSERT INTO ac_project_text_reader(member_id, project_id, company_id) VALUES (?, ?, ?)
                    ON CONFLICT DO NOTHING
                    """, memberId, projectId, companyId);
        } else {
            db.update("DELETE FROM ac_project_text_reader WHERE member_id = ? AND project_id = ? AND company_id = ?",
                    memberId, projectId, companyId);
        }
        return input;
    }

    @Transactional
    @PostMapping("/{projectId}/roster")
    Roster saveRoster(@PathVariable long projectId, @RequestBody Roster input, HttpSession session) {
        var scope = ownerScope(session);
        requireProject(scope, projectId, true);
        if (input.roles() == null || input.roles().stream().anyMatch(item -> item == null || item.role() == null
                || !List.of("manager", "developer", "tester").contains(item.role()))) {
            throw ApiFailure.invalid("roster.roles");
        }
        var roles = input.roles().stream().map(item -> new ModelRole(item.role(),
                LocalCodexJobRunner.validatedModel(item.model()))).toList();
        access.lockCompany(scope);
        long companyId = scope.company().id();
        // Preserve the slot used by jobs and seats when a model moves in the form.
        var existing = new HashMap<ModelRole, ArrayDeque<Integer>>();
        for (var agent : companyRoles(companyId)) {
            if (agent.name() == null) existing.computeIfAbsent(new ModelRole(agent.role(), agent.model()),
                    key -> new ArrayDeque<>()).add(agent.position());
        }
        int next = db.queryForObject("SELECT COALESCE(MAX(position), -1) + 1 FROM ac_company_agent_role WHERE company_id = ?",
                Integer.class, companyId);
        for (int order = 0; order < roles.size(); order++) {
            var role = roles.get(order);
            var slots = existing.get(role);
            if (slots == null || slots.isEmpty()) {
                db.update("INSERT INTO ac_company_agent_role (company_id, role, position, model, sort_order) VALUES (?, ?, ?, ?, ?)",
                        companyId, role.role(), next++, role.model(), order);
            } else {
                db.update("UPDATE ac_company_agent_role SET sort_order = ? WHERE company_id = ? AND role = ? AND position = ?",
                        order, companyId, role.role(), slots.remove());
            }
        }
        existing.forEach((role, slots) -> slots.forEach(slot -> db.update(
                "UPDATE ac_company_agent_role SET active = false WHERE company_id = ? AND role = ? AND position = ?",
                companyId, role.role(), slot)));
        return roster(projectId, session);
    }

    private void requireProject(OfficeAccess.Scope scope, long projectId, boolean lock) {
        String sql = "SELECT id FROM ac_project WHERE company_id = ? AND id = ?" + (lock ? " FOR UPDATE" : "");
        if (db.queryForList(sql, Long.class, scope.company().id(), projectId).isEmpty()) {
            throw new ApiFailure(HttpStatus.NOT_FOUND, "roster.projectMissing");
        }
    }

    private OfficeAccess.Scope ownerScope(HttpSession session) {
        if (!(session.getAttribute("accountId") instanceof Long id)) throw ApiFailure.loginRequired();
        var scope = access.forUser(id);
        scope.requireOwner();
        return scope;
    }
}
