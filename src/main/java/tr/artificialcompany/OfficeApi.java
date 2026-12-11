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
    private final HelpBoard help;
    private final ScoreReviews scoreReviews;
    private final Agents agents;
    private final WeeklySelection weeklySelection;

    OfficeApi(Accounts accounts, Tasks tasks, HelpBoard help, ScoreReviews scoreReviews, Agents agents,
              WeeklySelection weeklySelection) {
        this.accounts = accounts;
        this.tasks = tasks;
        this.help = help;
        this.scoreReviews = scoreReviews;
        this.agents = agents;
        this.weeklySelection = weeklySelection;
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
    State state(HttpServletRequest request, @RequestParam(required = false) Long agentProjectId) {
        return tasks.state(userAfterWeeklyRefresh(request), agentProjectId);
    }

    @PostMapping("/members")
    Map<String, Long> addMember(@RequestBody NewMember input, HttpServletRequest request) {
        return Map.of("id", accounts.addMember(user(request), input));
    }

    @PostMapping("/weekly-candidacy")
    Map<String, Object> setCandidacy(@RequestBody ChangeCandidacy input, HttpServletRequest request) {
        accounts.setCandidacy(userAfterWeeklyRefresh(request), input);
        return Map.of();
    }

    @PostMapping("/weekly-appearance")
    Map<String, Object> publishAppearance(@RequestBody PublishAppearance input, HttpServletRequest request) {
        weeklySelection.publish(userAfterWeeklyRefresh(request), input);
        return Map.of();
    }

    @PostMapping("/agent-requests")
    Map<String, Long> requestAgent(@RequestBody NewAgentRequest input, HttpServletRequest request) {
        return Map.of("id", agents.request(userAfterWeeklyRefresh(request), null, input));
    }

    @PostMapping("/agents/{parentId}/child-requests")
    Map<String, Long> requestChild(@PathVariable long parentId, @RequestBody NewAgentRequest input, HttpServletRequest request) {
        return Map.of("id", agents.request(user(request), parentId, input));
    }

    @PostMapping("/agent-permissions/{employeeId}")
    Map<String, Object> setAgentPermission(@PathVariable long employeeId, @RequestBody ChangeAgentPermission input,
                                            HttpServletRequest request) {
        agents.setPermission(userAfterWeeklyRefresh(request), employeeId, input);
        return Map.of();
    }

    @PostMapping("/agent-requests/{id}/review")
    Map<String, Object> reviewAgentRequest(@PathVariable long id, @RequestBody ReviewAgentRequest input,
                                          HttpServletRequest request) {
        agents.review(userAfterWeeklyRefresh(request), id, input);
        return Map.of();
    }

    @PostMapping("/office/layout")
    Map<String, Object> updateLayout(@RequestBody LayoutUpdate input, HttpServletRequest request) {
        accounts.updateLayout(user(request), input);
        return Map.of();
    }

    @PostMapping("/tasks")
    Map<String, Long> assign(@RequestBody NewTask input, HttpServletRequest request) {
        return Map.of("id", tasks.assign(user(request), input));
    }

    @PostMapping("/members/{id}/default-reviewer")
    Map<String, Object> updateDefaultReviewer(@PathVariable long id, @RequestBody ReviewerUpdate input,
                                              HttpServletRequest request) {
        tasks.updateDefaultReviewer(user(request), id, input.reviewerId());
        return Map.of();
    }

    @GetMapping("/tasks/{id}")
    Task get(@PathVariable long id, HttpServletRequest request) {
        return tasks.get(userAfterWeeklyRefresh(request), id);
    }

    @PostMapping("/help")
    Map<String, Object> openHelp(@RequestBody OpenHelp input, HttpServletRequest request) {
        help.open(user(request), input);
        return Map.of();
    }

    @PostMapping("/help/{taskId}/offers")
    Map<String, Object> offerHelp(@PathVariable long taskId, @RequestBody OfferHelp input, HttpServletRequest request) {
        help.offer(user(request), taskId, input);
        return Map.of();
    }

    @PostMapping("/help/{taskId}/offers/{helperId}/accept")
    Map<String, Object> acceptHelp(@PathVariable long taskId, @PathVariable long helperId, HttpServletRequest request) {
        help.accept(user(request), taskId, helperId);
        return Map.of();
    }

    @PostMapping("/help/{taskId}/offers/{helperId}/verify")
    Map<String, Object> verifyHelp(@PathVariable long taskId, @PathVariable long helperId,
                                   @RequestBody VerifyHelp input, HttpServletRequest request) {
        help.verify(user(request), taskId, helperId, input);
        return Map.of();
    }

    @PostMapping("/score-reviews/{taskId}/{action}")
    Map<String, Object> scoreAction(@PathVariable long taskId, @PathVariable String action,
                                    @RequestBody ScoreAction input, HttpServletRequest request) {
        scoreReviews.act(user(request), taskId, action, input);
        return Map.of();
    }

    @PostMapping("/tasks/{id}/submit")
    Map<String, Object> submit(@PathVariable long id, @RequestBody Submission input, HttpServletRequest request) {
        tasks.submit(user(request), id, input);
        return Map.of();
    }

    @PostMapping("/tasks/{id}/start")
    Map<String, Object> start(@PathVariable long id, @RequestBody StartTask input, HttpServletRequest request) {
        tasks.start(user(request), id, input.version());
        return Map.of();
    }

    @PostMapping("/office/file-pickups")
    Map<String, Object> pickUpFiles(@RequestBody PickUpFiles input, HttpServletRequest request) {
        tasks.pickUpFiles(user(request), input.taskIds());
        return Map.of();
    }

    @PostMapping("/office/desk-files/restore")
    Map<String, Integer> restoreDeskFiles(HttpServletRequest request) {
        return Map.of("restored", tasks.restoreDeskFiles(user(request)));
    }

    @PostMapping("/tasks/{id}/agent-draft")
    Map<String, Object> draftSubmission(@PathVariable long id, @RequestBody NewAgentDraft input, HttpServletRequest request) {
        tasks.draftSubmission(user(request), id, input);
        return Map.of();
    }

    @PostMapping("/tasks/{id}/review")
    Map<String, Object> review(@PathVariable long id, @RequestBody Review input, HttpServletRequest request) {
        tasks.review(userAfterWeeklyRefresh(request), id, input);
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

    private long userAfterWeeklyRefresh(HttpServletRequest request) {
        long userId = user(request);
        weeklySelection.refresh(userId);
        return userId;
    }
}
