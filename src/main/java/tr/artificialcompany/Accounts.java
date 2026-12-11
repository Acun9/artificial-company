package tr.artificialcompany;

import static tr.artificialcompany.OfficeData.*;
import static tr.artificialcompany.OfficeFields.*;

import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
class Accounts {
    private final JdbcTemplate db;
    private final OfficeAccess access;
    private final boolean allowLegacyRegistration;
    private final String dummyHash = Passwords.hash(UUID.randomUUID().toString());

    Accounts(JdbcTemplate db, OfficeAccess access,
             @Value("${ac.allow-legacy-registration:false}") boolean allowLegacyRegistration) {
        this.db = db;
        this.access = access;
        this.allowLegacyRegistration = allowLegacyRegistration;
    }

    @Transactional
    public long register(Registration input) {
        String company = text(input.company(), "company", 100, true);
        String project = text(input.project(), "project", 100, true);
        boolean guidedSetup = input.email() != null;
        String identifier = accountIdentifier(input.email(), input.username(), allowLegacyRegistration);
        long companyId = db.queryForObject(
                "INSERT INTO ac_company (name, guided_setup) VALUES (?, ?) RETURNING id", Long.class, company, guidedSetup);
        long projectId = db.queryForObject(
                "INSERT INTO ac_project (company_id, name) VALUES (?, ?) RETURNING id", Long.class, companyId, project);
        return createAccount(companyId, projectId, "owner", input.name(), identifier, input.password());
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
        String identifier = accountIdentifier(input.email(), input.username(), true);
        return createAccount(companyId, scope.project().id(), "employee", input.name(), identifier, input.password());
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

    private String accountIdentifier(String email, String legacyUsername, boolean allowLegacy) {
        if (email != null && legacyUsername != null) throw ApiFailure.invalid("request.invalidInput");
        if (email == null && allowLegacy && legacyUsername != null) return username(legacyUsername, true);
        return accountEmail(email);
    }

    private long createAccount(long company, long project, String role, String name, String identifier, String password) {
        long id = db.queryForObject("""
                INSERT INTO ac_member (company_id, project_id, role, name, username, password_hash)
                VALUES (?, ?, ?, ?, ?, ?) RETURNING id
                """, Long.class, company, project, role, text(name, "name", 100, true),
                identifier, Passwords.hash(newPassword(password)));
        db.update("INSERT INTO ac_project_membership(member_id, project_id, company_id) VALUES (?, ?, ?)",
                id, project, company);
        return id;
    }

    public long login(Login input) {
        String password = input.password();
        if (password == null || password.length() > 128 || (input.email() != null && input.username() != null)) {
            throw badLogin();
        }
        record Credential(long id, String hash) {}
        var account = db.query("SELECT id, password_hash FROM ac_member WHERE username = ?",
                (rs, row) -> new Credential(rs.getLong("id"), rs.getString("password_hash")),
                username(input.email() == null ? input.username() : input.email(), false)).stream().findFirst();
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
