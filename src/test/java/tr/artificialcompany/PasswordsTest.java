package tr.artificialcompany;

import static org.junit.jupiter.api.Assertions.*;
import org.junit.jupiter.api.Test;

class PasswordsTest {
    @Test
    void eachAccountGetsItsOwnSaltAndOnlyItsExactPasswordMatches() {
        var first = Passwords.hash("pencere ğüneş");
        var second = Passwords.hash("pencere ğüneş");
        assertNotEquals(first, second);
        assertTrue(Passwords.matches("pencere ğüneş", first));
        assertFalse(Passwords.matches("pencere güneş", first));
        assertFalse(Passwords.matches("pencere ğüneş ", first));
    }
}
