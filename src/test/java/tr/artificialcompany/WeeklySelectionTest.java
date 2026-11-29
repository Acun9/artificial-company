package tr.artificialcompany;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static tr.artificialcompany.OfficeData.*;
import static tr.artificialcompany.WeeklySelection.*;

import java.time.Instant;
import java.time.ZoneId;
import java.sql.Timestamp;
import java.util.List;
import java.util.Random;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;

class WeeklySelectionTest {
    @Test
    void usesTheFirstManagersEarlierPresetUntilAnActiveManagerPublishes() {
        var start = Instant.parse("2026-11-22T21:00:00Z");
        var first = new WeeklyRole(11, 1, start, start.plusSeconds(604800), "", 20L, false);
        var second = new WeeklyRole(12, 2, start, start.plusSeconds(604800), "", 15L, false);
        var scope = new OfficeAccess.Scope(new Member(11, "Ada", "employee", null), new Named(1, "Office"),
                new Named(2, "Project"), 2, "ada", true);
        class AppearanceData extends JdbcTemplate {
            String secondPreset;
            String previousPreset = "garden";

            @Override
            public <T> List<T> queryForList(String sql, Class<T> type, Object... args) {
                if (args.length == 2) {
                    return args[0].equals(12L) && secondPreset != null ? List.of(type.cast(secondPreset)) : List.of();
                }
                assertEquals(List.of(11L, 1L, 2L, Timestamp.from(start)), List.of(args));
                return previousPreset == null ? List.of() : List.of(type.cast(previousPreset));
            }
        }
        var db = new AppearanceData();
        var selection = new WeeklySelection(db, new OfficeAccess(db, true));
        assertEquals(new WeeklyAppearance("garden", null, true), selection.appearance(scope, List.of(first, second)));
        db.secondPreset = "evening";
        assertEquals(new WeeklyAppearance("evening", null, true), selection.appearance(scope, List.of(first, second)));
        db.secondPreset = null;
        db.previousPreset = null;
        assertEquals(new WeeklyAppearance("classic", null, true), selection.appearance(scope, List.of(first, second)));
        assertEquals(new WeeklyAppearance("classic", null, false), selection.appearance(scope, List.of()));
    }

    @Test
    void thePreviousCalendarWeekClosesAtLocalMondayMidnight() {
        var zone = ZoneId.of("Europe/Istanbul");
        var monday = Instant.parse("2026-11-22T21:00:00Z");
        var period = periodAt(monday, zone);
        assertEquals(Instant.parse("2026-11-15T21:00:00Z"), period.scoreStart());
        assertEquals(monday, period.start());
        assertEquals(Instant.parse("2026-11-29T21:00:00Z"), period.end());
        assertEquals(monday, periodAt(monday.minusNanos(1), zone).end());
    }

    @Test
    void selectsTheTwoHighestParticipatingEmployeesAndDrawsAmongTiedCandidates() {
        var optedOut = new Candidate(1, 30, false);
        var first = new Candidate(2, 20, true);
        var second = new Candidate(3, 15, true);
        var tied = new Candidate(4, 15, true);
        var noScore = new Candidate(5, 0, true);
        var lottery = new Random(42);
        assertEquals(List.of(new Selection(1, first, false), new Selection(2, second, false)),
                select(List.of(optedOut, first, second, noScore), lottery));
        var drawn = select(List.of(first, second, tied), lottery);
        assertEquals(new Selection(1, first, false), drawn.get(0));
        assertEquals(2, drawn.get(1).seat());
        assertTrue(drawn.get(1).drawnByLot());
        assertTrue(List.of(second, tied).contains(drawn.get(1).candidate()));
        assertEquals(List.of(), select(List.of(noScore), lottery));
    }
}
