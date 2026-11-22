package tr.artificialcompany;

import static tr.artificialcompany.OfficeData.*;

import java.sql.Timestamp;
import java.security.SecureRandom;
import java.time.DayOfWeek;
import java.time.Instant;
import java.time.ZoneId;
import java.time.temporal.TemporalAdjusters;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Random;
import java.util.Set;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
class WeeklySelection {
    private static final ZoneId TRIAL_ZONE = ZoneId.of("Europe/Istanbul");
    private static final SecureRandom LOTTERY = new SecureRandom();
    private static final Set<String> PRESETS = Set.of("classic", "garden", "evening");
    private final JdbcTemplate db;
    private final OfficeAccess access;

    WeeklySelection(JdbcTemplate db, OfficeAccess access) {
        this.db = db;
        this.access = access;
    }

    record Period(Instant scoreStart, Instant start, Instant end) {}
    record Candidate(long id, long points, boolean optedIn) {}
    record Selection(int seat, Candidate candidate, boolean drawnByLot) {}

    static Period periodAt(Instant now, ZoneId zone) {
        var monday = now.atZone(zone).toLocalDate().with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY));
        return new Period(monday.minusWeeks(1).atStartOfDay(zone).toInstant(),
                monday.atStartOfDay(zone).toInstant(), monday.plusWeeks(1).atStartOfDay(zone).toInstant());
    }

    static List<Selection> select(List<Candidate> ranked, Random lottery) {
        var eligible = new ArrayList<>(ranked.stream().filter(candidate -> candidate.optedIn() && candidate.points() > 0).toList());
        var selected = new ArrayList<Selection>(2);
        for (int start = 0; start < Math.min(2, eligible.size());) {
            int end = start + 1;
            while (end < eligible.size() && eligible.get(end).points() == eligible.get(start).points()) end++;
            boolean tied = end - start > 1;
            if (tied) Collections.shuffle(eligible.subList(start, end), lottery);
            for (int i = start; i < Math.min(2, end); i++) selected.add(new Selection(i + 1, eligible.get(i), tied));
            start = end;
        }
        return List.copyOf(selected);
    }

    @Transactional
    public void refresh(long userId) {
        if (!access.weeklyTrialsEnabled()) return;
        var scope = access.forUser(userId);
        long company = scope.company().id(), project = scope.project().id();
        Period period = periodAt(Instant.now(), TRIAL_ZONE);
        if (Boolean.TRUE.equals(db.queryForObject("""
                SELECT EXISTS (SELECT 1 FROM ac_weekly_trial_cycle
                    WHERE company_id = ? AND project_id = ? AND starts_at = ?)
                """, Boolean.class, company, project, Timestamp.from(period.start())))) return;

        // Score writers take the same lock before appending timestamped awards or corrections.
        access.lockCompany(scope);
        period = periodAt(Instant.now(), TRIAL_ZONE);
        Timestamp start = Timestamp.from(period.start());
        Timestamp end = Timestamp.from(period.end());
        Timestamp scoreStart = Timestamp.from(period.scoreStart());
        int inserted = db.update("""
                INSERT INTO ac_weekly_trial_cycle(company_id, project_id, starts_at, ends_at, score_window_starts_at)
                VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING
                """, company, project, start, end, scoreStart);
        if (inserted == 0) return;

        List<Candidate> ranked = rank(company, project, scoreStart, start);
        for (int i = 0; i < ranked.size(); i++) {
            Candidate candidate = ranked.get(i);
            db.update("""
                    INSERT INTO ac_weekly_trial_rank(company_id, project_id, starts_at, member_id, position, earned_points, eligible)
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                    """, company, project, start, candidate.id(), i + 1, candidate.points(),
                    candidate.optedIn() && candidate.points() > 0);
        }
        for (Selection picked : select(ranked, LOTTERY)) {
            db.update("""
                    INSERT INTO ac_weekly_trial_term(member_id, company_id, project_id, seat, starts_at, ends_at,
                                                    reason, earned_points, drawn_by_lot)
                    VALUES (?, ?, ?, ?, ?, ?, '', ?, ?) ON CONFLICT DO NOTHING
                    """, picked.candidate().id(), company, project, picked.seat(), start, end,
                    picked.candidate().points(), picked.drawnByLot());
        }
    }

    private List<Candidate> rank(long company, long project, Timestamp scoreStart, Timestamp cutoff) {
        return db.query("""
                WITH awards AS (
                    SELECT t.assignee_id AS member_id, COALESCE(correction.points, t.initial_points) AS points
                    FROM ac_task t JOIN ac_event e ON e.task_id = t.id AND e.status = 'approved'
                    LEFT JOIN LATERAL (
                        SELECT points FROM ac_score_event
                        WHERE task_id = t.id AND points IS NOT NULL AND recorded_at < ?
                        ORDER BY phase DESC LIMIT 1
                    ) correction ON true
                    WHERE t.company_id = ? AND t.project_id = ? AND t.initial_points IS NOT NULL
                      AND e.recorded_at >= ? AND e.recorded_at < ?
                    UNION ALL
                    SELECT helper_id, points FROM ac_help_contribution
                    WHERE company_id = ? AND project_id = ? AND recorded_at >= ? AND recorded_at < ?
                ), totals AS (
                    SELECT member_id, SUM(points) AS points FROM awards GROUP BY member_id
                )
                SELECT m.id, m.weekly_candidate, COALESCE(t.points, 0) AS points
                FROM ac_member m LEFT JOIN totals t ON t.member_id = m.id
                WHERE m.company_id = ? AND m.project_id = ? AND m.role = 'employee'
                ORDER BY points DESC, m.id
                """, (row, index) -> new Candidate(row.getLong("id"), row.getLong("points"),
                row.getBoolean("weekly_candidate")), cutoff, company, project, scoreStart, cutoff,
                company, project, scoreStart, cutoff, company, project);
    }

    WeeklyAppearance appearance(OfficeAccess.Scope scope, List<WeeklyRole> roles) {
        String chosen = null;
        String own = null;
        boolean canPublish = false;
        for (WeeklyRole role : roles) {
            List<String> presets = db.queryForList("""
                    SELECT preset FROM ac_weekly_trial_appearance WHERE member_id = ? AND starts_at = ?
                    """, String.class, role.memberId(), Timestamp.from(role.startsAt()));
            String value = presets.isEmpty() ? null : presets.get(0);
            if (chosen == null && value != null) chosen = value;
            if (role.memberId() == scope.user().id()) {
                own = value;
                canPublish = true;
            }
        }
        if (chosen == null && !roles.isEmpty() && roles.get(0).seat() == 1) {
            WeeklyRole first = roles.get(0);
            chosen = db.queryForList("""
                    SELECT a.preset FROM ac_weekly_trial_appearance a
                    JOIN ac_weekly_trial_term t USING (member_id, starts_at)
                    WHERE a.member_id = ? AND t.company_id = ? AND t.project_id = ? AND a.starts_at < ?
                    ORDER BY a.published_at DESC, a.starts_at DESC
                    LIMIT 1
                    """, String.class, first.memberId(), scope.company().id(), scope.project().id(),
                    Timestamp.from(first.startsAt())).stream().findFirst().orElse(null);
        }
        return new WeeklyAppearance(chosen == null ? "classic" : chosen, own, canPublish);
    }

    @Transactional
    public void publish(long userId, PublishAppearance input) {
        var scope = access.forUser(userId);
        WeeklyRole role = access.weeklyRoles(scope).stream().filter(item -> item.memberId() == userId)
                .findFirst().orElseThrow(WeeklySelection::appearanceDenied);
        if (input.preset() == null || !PRESETS.contains(input.preset())) throw ApiFailure.invalid("weekly.appearancePreset");
        int written = db.update("""
                INSERT INTO ac_weekly_trial_appearance (member_id, starts_at, preset)
                SELECT member_id, starts_at, ? FROM ac_weekly_trial_term
                WHERE member_id = ? AND starts_at = ? AND company_id = ? AND project_id = ?
                  AND starts_at <= clock_timestamp() AND clock_timestamp() < ends_at
                ON CONFLICT (member_id, starts_at) DO UPDATE
                  SET preset = EXCLUDED.preset, published_at = clock_timestamp()
                """, input.preset(), userId, Timestamp.from(role.startsAt()), scope.company().id(), scope.project().id());
        if (written == 0) throw appearanceDenied();
    }

    private static ApiFailure appearanceDenied() {
        return new ApiFailure(HttpStatus.FORBIDDEN, "weekly.appearanceDenied");
    }
}
