package tr.artificialcompany;

import static org.junit.jupiter.api.Assertions.*;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;

class OfficeFieldsTest {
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
