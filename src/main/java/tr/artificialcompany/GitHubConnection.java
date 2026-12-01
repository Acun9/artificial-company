package tr.artificialcompany;

import jakarta.servlet.http.HttpSession;
import java.net.URI;
import java.util.Map;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.client.RestClientException;

@RestController
@RequestMapping("/api/company/github")
class GitHubConnection {
    private final OfficeAccess access;
    private final JdbcTemplate db;
    private final GitHubOAuth oauth;

    GitHubConnection(OfficeAccess access, JdbcTemplate db, GitHubOAuth oauth) {
        this.access = access;
        this.db = db;
        this.oauth = oauth;
    }

    record Status(boolean configured, boolean connected, String login, boolean canConnect) {}
    record Start(String organization) {}
    record Returned(String code, String state) {}

    private OfficeAccess.Scope scope(HttpSession session) {
        if (!(session.getAttribute("accountId") instanceof Long id)) throw ApiFailure.loginRequired();
        return access.forUser(id);
    }

    @GetMapping
    Status status(HttpSession session) {
        var scope = scope(session);
        var login = db.query("SELECT login FROM ac_company_github WHERE company_id = ?",
                (rs, row) -> rs.getString(1), scope.company().id()).stream().findFirst();
        return new Status(oauth.configured(), login.isPresent(), login.orElse(null), scope.isOwner());
    }

    @PostMapping("/start")
    Map<String, URI> start(@RequestBody(required = false) Start input, HttpSession session) {
        var scope = scope(session);
        scope.requireOwner();
        return Map.of("url", oauth.begin(session, scope.user().id(), scope.company().id(),
                input == null ? null : input.organization()));
    }

    // GitHub returns from a different site. The existing Strict session cookie is available
    // to this page's same-origin POST. No provider input is interpolated into the page.
    @GetMapping(value = "/callback", produces = MediaType.TEXT_HTML_VALUE)
    ResponseEntity<String> callback() {
        return ResponseEntity.ok().header("Referrer-Policy", "no-referrer")
                .header("Content-Security-Policy", "default-src 'none'; script-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'")
                .body("""
                        <!doctype html><meta charset="utf-8"><title>GitHub</title>
                        <script>
                        (async () => {
                          const params = new URLSearchParams(location.search);
                          history.replaceState(null, '', location.pathname);
                          let connected = false;
                          try {
                            const response = await fetch('/api/company/github/finish', {
                              method: 'POST', headers: {'Content-Type': 'application/json'},
                              body: JSON.stringify({code: params.get('code'), state: params.get('state')})
                            });
                            connected = response.ok;
                          } finally {
                            location.replace(connected ? '/?github=connected' : '/?github=error');
                          }
                        })();
                        </script>
                        """);
    }

    @PostMapping("/finish")
    Map<String, Object> finish(@RequestBody Returned returned, HttpSession session) {
        var scope = scope(session);
        scope.requireOwner();
        var pending = oauth.consume(session, scope.user().id(), scope.company().id(), returned.state())
                .orElseThrow(() -> ApiFailure.invalid("github.failed"));
        if (returned.code() == null || returned.code().isBlank() || returned.code().length() > 1024)
            throw ApiFailure.invalid("github.failed");
        GitHubOAuth.Account account;
        try {
            account = oauth.verify(pending, returned.code());
        } catch (RestClientException | IllegalStateException e) {
            throw ApiFailure.invalid("github.failed");
        }
        db.update("""
                INSERT INTO ac_company_github(company_id, github_id, login) VALUES (?, ?, ?)
                ON CONFLICT (company_id) DO UPDATE SET github_id = excluded.github_id, login = excluded.login
                """, scope.company().id(), account.id(), account.login());
        return Map.of();
    }
}
