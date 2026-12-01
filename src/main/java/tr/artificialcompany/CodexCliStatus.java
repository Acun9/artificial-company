package tr.artificialcompany;

import jakarta.servlet.http.HttpSession;
import java.io.IOException;
import java.util.concurrent.TimeUnit;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
class CodexCliStatus {
    private final OfficeAccess access;

    CodexCliStatus(OfficeAccess access) {
        this.access = access;
    }

    record Status(String status) {}

    @PostMapping("/api/company/codex-cli/status")
    Status status(HttpSession session) {
        if (!(session.getAttribute("accountId") instanceof Long id)) throw ApiFailure.loginRequired();
        access.forUser(id).requireOwner();
        return new Status(probe(new ProcessBuilder("codex", "login", "status")));
    }

    static String probe(ProcessBuilder command) {
        Process cli = null;
        try {
            cli = command.redirectOutput(ProcessBuilder.Redirect.DISCARD)
                    .redirectError(ProcessBuilder.Redirect.DISCARD).start();
            cli.getOutputStream().close();
            if (!cli.waitFor(5, TimeUnit.SECONDS)) return "unavailable";
            return cli.exitValue() == 0 ? "ready" : "not-ready";
        } catch (IOException ignored) {
            return "unavailable";
        } catch (InterruptedException ignored) {
            Thread.currentThread().interrupt();
            return "unavailable";
        } finally {
            if (cli != null && cli.isAlive()) cli.destroyForcibly();
        }
    }
}
