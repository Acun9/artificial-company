package tr.artificialcompany;

import static tr.artificialcompany.OfficeData.*;
import static tr.artificialcompany.OfficeFields.text;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
class ScoreReviews {
    private static final String REQUEST = "request";
    private static final String DECIDE = "decide";
    private static final String APPEAL = "appeal";
    private static final String RESOLVE = "resolve";

    private final JdbcTemplate db;
    private final OfficeAccess access;
    private final String trialReviewer;

    ScoreReviews(JdbcTemplate db, OfficeAccess access, @Value("${ac.trial-appeal-reviewer:}") String trialReviewer) {
        this.db = db;
        this.access = access;
        this.trialReviewer = trialReviewer.strip();
    }

    private record ScoredTask(long id, String title, long assigneeId, InitialScore score, long originalReviewerId) {}
    private record RecordedEvent(long actorId, ScoreEvent event) {}
    private record ScoredEvent(long taskId, RecordedEvent recorded) {}

    private List<ScoredEvent> events(OfficeAccess.Scope scope, Long taskId) {
        String query = """
                SELECT e.task_id, e.phase, e.actor_id, m.name, e.reason, e.points, e.recorded_at
                FROM ac_score_event e JOIN ac_member m ON m.id = e.actor_id
                WHERE e.company_id = ? AND e.project_id = ?
                """;
        List<Object> params = new ArrayList<>(List.of(scope.company().id(), scope.project().id()));
        if (taskId != null) {
            query += " AND e.task_id = ?";
            params.add(taskId);
        }
        return db.query(query + " ORDER BY e.task_id, e.phase", (rs, row) ->
                new ScoredEvent(rs.getLong("task_id"), new RecordedEvent(rs.getLong("actor_id"),
                        new ScoreEvent(rs.getInt("phase"), rs.getString("name"), rs.getString("reason"),
                                rs.getObject("points", Integer.class), rs.getTimestamp("recorded_at").toInstant()))),
                params.toArray());
    }

    List<ScoreReview> list(OfficeAccess.Scope scope) {
        List<ScoredTask> tasks = find(scope, null);
        if (tasks.isEmpty()) return List.of();
        var histories = new HashMap<Long, List<RecordedEvent>>();
        for (ScoredEvent event : events(scope, null)) {
            histories.computeIfAbsent(event.taskId(), id -> new ArrayList<>()).add(event.recorded());
        }
        List<ScoreReview> reviews = new ArrayList<>();
        for (ScoredTask task : tasks) {
            List<RecordedEvent> history = histories.getOrDefault(task.id(), List.of());
            boolean participant = scope.isOwner() || scope.user().id() == task.assigneeId();
            boolean assignedAppeal = history.size() >= 3 && canResolve(scope, task, history);
            if ((participant && (!history.isEmpty() || !scope.isOwner())) || assignedAppeal) {
                reviews.add(new ScoreReview(task.id(), task.title(), task.score(), nextAction(scope, task, history),
                        history.stream().map(RecordedEvent::event).toList()));
            }
        }
        return reviews;
    }

    @Transactional
    public void act(long userId, long taskId, String action, ScoreAction input) {
        var scope = access.forUser(userId);
        if (DECIDE.equals(action) || RESOLVE.equals(action)) access.lockCompany(scope);
        var task = find(scope, taskId).stream().findFirst().orElseThrow(ScoreReviews::unavailable);
        var history = events(scope, taskId).stream().map(ScoredEvent::recorded).toList();
        if (!action.equals(nextAction(scope, task, history))) throw unavailable();
        var requestedPoints = input.points();
        Integer points = null;
        if (requestedPoints != null && !requestedPoints.isNull()) {
            if ((!DECIDE.equals(action) && !RESOLVE.equals(action)) || !requestedPoints.isIntegralNumber()
                    || !requestedPoints.canConvertToInt() || requestedPoints.intValue() < 1) {
                throw ApiFailure.invalid("task.initialPoints");
            }
            points = requestedPoints.intValue();
        }
        String reason = text(input.reason(), "scoreReason", 4000, true);
        db.update("""
                INSERT INTO ac_score_event (task_id, phase, project_id, company_id, actor_id, reason, points)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """, taskId, history.size(), scope.project().id(), scope.company().id(), userId, reason, points);
    }

    private List<ScoredTask> find(OfficeAccess.Scope scope, Long taskId) {
        String query = """
                SELECT t.id, t.title, t.assignee_id, t.initial_points, t.score_reason, e.actor_id
                FROM ac_task t JOIN ac_event e ON e.task_id = t.id AND e.version = 0
                WHERE t.company_id = ? AND t.project_id = ? AND t.initial_points IS NOT NULL
                  AND (? OR t.assignee_id = ? OR (? AND EXISTS (
                      SELECT 1 FROM ac_score_event appeal WHERE appeal.task_id = t.id AND appeal.phase = 2
                  )))
                """;
        List<Object> params = new ArrayList<>(List.of(scope.company().id(), scope.project().id(),
                scope.isOwner(), scope.user().id(), isTrialReviewer(scope)));
        if (taskId != null) {
            query += " AND t.id = ? FOR UPDATE OF t";
            params.add(taskId);
        } else {
            query += " ORDER BY t.id DESC";
        }
        return db.query(query, (rs, row) -> new ScoredTask(rs.getLong("id"), rs.getString("title"),
                rs.getLong("assignee_id"), new InitialScore(rs.getInt("initial_points"), rs.getString("score_reason")),
                rs.getLong("actor_id")), params.toArray());
    }

    private String nextAction(OfficeAccess.Scope scope, ScoredTask task, List<RecordedEvent> history) {
        boolean assignee = scope.user().id() == task.assigneeId();
        return switch (history.size()) {
            case 0 -> assignee ? REQUEST : null;
            case 1 -> scope.isOwner() ? DECIDE : null;
            case 2 -> assignee ? APPEAL : null;
            case 3 -> canResolve(scope, task, history) ? RESOLVE : null;
            default -> null;
        };
    }

    private boolean canResolve(OfficeAccess.Scope scope, ScoredTask task, List<RecordedEvent> history) {
        long actor = scope.user().id();
        return isTrialReviewer(scope) && actor != task.assigneeId() && actor != task.originalReviewerId()
                && actor != history.get(1).actorId();
    }

    private boolean isTrialReviewer(OfficeAccess.Scope scope) {
        return !scope.isOwner() && trialReviewer.equals(scope.username());
    }

    private static ApiFailure unavailable() {
        return new ApiFailure(HttpStatus.CONFLICT, "score.unavailable");
    }
}
