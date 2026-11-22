package tr.artificialcompany;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static tr.artificialcompany.WeeklySelection.*;

import java.time.Instant;
import java.time.ZoneId;
import java.util.List;
import java.util.Random;
import org.junit.jupiter.api.Test;

class WeeklySelectionTest {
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
