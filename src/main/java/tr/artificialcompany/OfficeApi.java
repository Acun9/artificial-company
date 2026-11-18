package tr.artificialcompany;

import static tr.artificialcompany.OfficeData.*;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpSession;
import java.util.Map;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api")
class OfficeApi {
    private static final String USER_ID = "accountId";
    private final Accounts accounts;
    private final Tasks tasks;

    OfficeApi(Accounts accounts, Tasks tasks) {
        this.accounts = accounts;
        this.tasks = tasks;
    }

    @PostMapping("/register")
    Map<String, Object> register(@RequestBody Registration input, HttpServletRequest request) {
        signIn(request, accounts.register(input));
        return Map.of();
    }

    @PostMapping("/login")
    Map<String, Object> login(@RequestBody Login input, HttpServletRequest request) {
        signIn(request, accounts.login(input));
        return Map.of();
    }

    @PostMapping("/logout")
    Map<String, Object> logout(HttpServletRequest request) {
        HttpSession old = request.getSession(false);
        if (old != null) {
            old.invalidate();
        }
        return Map.of();
    }

    @GetMapping("/state")
    State state(HttpServletRequest request) {
        return tasks.state(user(request));
    }

    @PostMapping("/members")
    Map<String, Long> addMember(@RequestBody NewMember input, HttpServletRequest request) {
        return Map.of("id", accounts.addMember(user(request), input));
    }

    @PostMapping("/tasks")
    Map<String, Long> assign(@RequestBody NewTask input, HttpServletRequest request) {
        return Map.of("id", tasks.assign(user(request), input));
    }

    @GetMapping("/tasks/{id}")
    Task get(@PathVariable long id, HttpServletRequest request) {
        return tasks.get(user(request), id);
    }

    @PostMapping("/tasks/{id}/submit")
    Map<String, Object> submit(@PathVariable long id, @RequestBody Submission input, HttpServletRequest request) {
        tasks.submit(user(request), id, input);
        return Map.of();
    }

    @PostMapping("/tasks/{id}/review")
    Map<String, Object> review(@PathVariable long id, @RequestBody Review input, HttpServletRequest request) {
        tasks.review(user(request), id, input);
        return Map.of();
    }

    private void signIn(HttpServletRequest request, long userId) {
        HttpSession session = request.getSession();
        request.changeSessionId();
        session.setAttribute(USER_ID, userId);
    }

    private long user(HttpServletRequest request) {
        HttpSession session = request.getSession(false);
        if (session == null || !(session.getAttribute(USER_ID) instanceof Long id)) {
            throw ApiFailure.loginRequired();
        }
        return id;
    }
}
