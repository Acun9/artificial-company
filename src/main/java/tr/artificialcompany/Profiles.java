package tr.artificialcompany;

import jakarta.servlet.http.HttpServletRequest;
import java.util.Map;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/profile")
class Profiles {
    private final JdbcTemplate db;
    private final OfficeAccess access;

    Profiles(JdbcTemplate db, OfficeAccess access) {
        this.db = db;
        this.access = access;
    }

    record Card(String firstName, String lastName, String title, String gender, Integer age,
                String nationality, String country, String city, String communication,
                String hairStyle, String hair, String skin, String shirt, String bottomStyle,
                String bottom, String shoes) {}

    record Profile(boolean required, Card card) {}

    private OfficeAccess.Scope user(HttpServletRequest request) {
        var session = request.getSession(false);
        if (session == null || !(session.getAttribute("accountId") instanceof Long id))
            throw ApiFailure.loginRequired();
        return access.forUser(id);
    }

    @GetMapping
    Profile get(HttpServletRequest request) {
        var scope = user(request);
        Card card = db.query("SELECT * FROM ac_profile WHERE member_id = ?", (r, n) -> new Card(
                r.getString("first_name"), r.getString("last_name"), r.getString("title"), r.getString("gender"),
                r.getInt("age"), r.getString("nationality"), r.getString("country"), r.getString("city"),
                r.getString("communication"), r.getString("hair_style"), r.getString("hair"), r.getString("skin"),
                r.getString("shirt"), r.getString("bottom_style"), r.getString("bottom"), r.getString("shoes")),
                scope.user().id()).stream().findFirst().orElse(null);
        boolean required = card == null && scope.isOwner() && Boolean.TRUE.equals(db.queryForObject(
                "SELECT guided_setup FROM ac_company WHERE id = ?", Boolean.class, scope.company().id()));
        return new Profile(required, card);
    }

    @PostMapping
    @Transactional
    public Map<String, Object> save(@RequestBody Card card, HttpServletRequest request) {
        long id = user(request).user().id();
        String first = label(card.firstName(), 49), last = label(card.lastName(), 49);
        if (card.age() == null || card.age() < 1 || card.age() > 125) throw invalid();
        db.update("""
                INSERT INTO ac_profile VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT (member_id) DO UPDATE SET first_name=excluded.first_name, last_name=excluded.last_name,
                title=excluded.title, gender=excluded.gender, age=excluded.age, nationality=excluded.nationality,
                country=excluded.country, city=excluded.city, communication=excluded.communication,
                hair_style=excluded.hair_style, hair=excluded.hair, skin=excluded.skin, shirt=excluded.shirt,
                bottom_style=excluded.bottom_style, bottom=excluded.bottom, shoes=excluded.shoes
                """, id, first, last, label(card.title(), 100), label(card.gender(), 50), card.age(),
                match(card.nationality(), "[A-Z]{2}"), label(card.country(), 100), label(card.city(), 100),
                label(card.communication(), 80), match(card.hairStyle(), "short|long|bald"),
                color(card.hair()), color(card.skin()), color(card.shirt()), match(card.bottomStyle(), "pants|skirt"),
                color(card.bottom()), color(card.shoes()));
        db.update("UPDATE ac_member SET name = ? WHERE id = ?", first + " " + last, id);
        return Map.of();
    }

    private static String label(String value, int limit) {
        if (value == null || value.isBlank() || value.length() > limit || value.indexOf(0) >= 0) throw invalid();
        return value.strip();
    }

    private static String match(String value, String pattern) {
        if (value == null || !value.matches(pattern)) throw invalid();
        return value;
    }

    private static String color(String value) {
        return match(value, "#[0-9a-fA-F]{6}");
    }

    private static ApiFailure invalid() {
        return ApiFailure.invalid("request.invalidInput");
    }
}
