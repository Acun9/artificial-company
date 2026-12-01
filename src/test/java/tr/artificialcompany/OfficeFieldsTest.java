package tr.artificialcompany;

import static org.junit.jupiter.api.Assertions.*;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;

class OfficeFieldsTest {
    @Test
    void emailAddressesUseTheExistingCaseInsensitiveLoginNamespace() {
        String email = "  Ada+Office@Example.Org  ";
        assertEquals("ada+office@example.org", OfficeFields.accountEmail(email));
        assertEquals(OfficeFields.username(email, false), OfficeFields.accountEmail(email));
        assertThrows(ApiFailure.class, () -> OfficeFields.accountEmail("ada"));
        assertThrows(ApiFailure.class, () -> OfficeFields.accountEmail("a b@example.org"));
        assertThrows(ApiFailure.class, () -> OfficeFields.accountEmail("a@-example.org"));
    }

    @Test
    void pastedSpacesCannotServeAsTaskEvidenceOrAReviewReason() {
        var error = assertThrows(ApiFailure.class,
                () -> OfficeFields.text(" \u00a0\t\u202f ", "evidence", 4000, true));
        assertEquals(HttpStatus.BAD_REQUEST, error.status);
        assertEquals("Sonuç\u00a0hazır", OfficeFields.text("Sonuç\u00a0hazır", "evidence", 4000, true));
    }

    @Test
    void existingUsernamesKeepTheirLoginLookupEvenWhenNewRegistrationRejectsThem() {
        String legacyUsername = "\u00a0";
        assertEquals(legacyUsername, OfficeFields.username(legacyUsername, false));
        assertThrows(ApiFailure.class, () -> OfficeFields.username(legacyUsername, true));
    }
}
