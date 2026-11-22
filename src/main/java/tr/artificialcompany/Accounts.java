package tr.artificialcompany;

import static tr.artificialcompany.OfficeData.*;
import static tr.artificialcompany.OfficeFields.*;

import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
class Accounts {
    private final JdbcTemplate db;
    private final OfficeAccess access;
    private final String dummyHash = Passwords.hash(UUID.randomUUID().toString());

    Accounts(JdbcTemplate db, OfficeAccess access) {
        this.db = db;
        this.access = access;
    }

    @Transactional
    public long register(Registration input) {
        String company = text(input.company(), "company", 100, true);
        String project = text(input.project(), "project", 100, true);
        long companyId = db.queryForObject(
                "INSERT INTO ac_company (name) VALUES (?) RETURNING id", Long.class, company);
        long projectId = db.queryForObject(
                "INSERT INTO ac_project (company_id, name) VALUES (?, ?) RETURNING id", Long.class, companyId, project);
        return createAccount(companyId, projectId, "owner", input.name(), input.username(), input.password());
    }

    @Transactional
    public long addMember(long userId, NewMember input) {
        var scope = access.forUser(userId);
        scope.requireOwner();
        long companyId = scope.company().id();
        // Serialize seat allocation so two sessions cannot claim the sixth desk at once.
        db.queryForObject("SELECT id FROM ac_company WHERE id = ? FOR UPDATE", Long.class, companyId);
        long employees = db.queryForObject(
                "SELECT count(*) FROM ac_member WHERE company_id = ? AND role = 'employee'", Long.class, companyId);
        if (employees >= 6) {
            throw new ApiFailure(HttpStatus.CONFLICT, "office.full");
        }
        return createAccount(companyId, scope.project().id(), "employee", input.name(), input.username(), input.password());
    }

    @Transactional
    public void updateLayout(long userId, LayoutUpdate input) {
        var scope = access.forUser(userId);
        scope.requireOwner();
        db.update("UPDATE ac_company SET manager_desk_count = ? WHERE id = ?",
                input.validatedCount(), scope.company().id());
    }

    void setCandidacy(long userId, ChangeCandidacy input) {
        var scope = access.forUser(userId);
        if (!access.candidacy(scope).available()) throw new ApiFailure(HttpStatus.FORBIDDEN, "weekly.candidacy");
        if (input.optedIn() == null) throw ApiFailure.invalid("request.invalidInput");
        db.update("""
                UPDATE ac_member SET weekly_candidate = ?
                WHERE id = ? AND company_id = ? AND project_id = ? AND role = 'employee'
                """, input.optedIn(), userId, scope.company().id(), scope.project().id());
    }

    private long createAccount(long company, long project, String role, String name, String username, String password) {
        return db.queryForObject("""
                INSERT INTO ac_member (company_id, project_id, role, name, username, password_hash)
                VALUES (?, ?, ?, ?, ?, ?) RETURNING id
                """, Long.class, company, project, role, text(name, "name", 100, true),
                username(username, true), Passwords.hash(newPassword(password)));
    }

    public long login(Login input) {
        String password = input.password();
        if (password == null || password.length() > 128) {
            throw badLogin();
        }
        record Credential(long id, String hash) {}
        var account = db.query("SELECT id, password_hash FROM ac_member WHERE username = ?",
                (rs, row) -> new Credential(rs.getLong("id"), rs.getString("password_hash")),
                username(input.username(), false)).stream().findFirst();
        boolean valid = Passwords.matches(password, account.map(Credential::hash).orElse(dummyHash));
        if (!valid || account.isEmpty()) {
            throw badLogin();
        }
        return account.get().id();
    }

    private ApiFailure badLogin() {
        return new ApiFailure(HttpStatus.UNAUTHORIZED, "account.badLogin");
    }
}
