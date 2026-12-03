package tr.artificialcompany;

import static org.junit.jupiter.api.Assertions.*;

import org.junit.jupiter.api.Test;

class FindingVerificationReportTest {
    @Test
    void requiresConclusionAndFileEvidence() {
        assertEquals(new FindingVerificationReport(false, "The function now calls toUpperCase()."),
                FindingVerificationReport.parse("""
                        {"confirmed":false,"observation":"The function now calls toUpperCase()."}
                        """));
        assertNull(FindingVerificationReport.parse("""
                {"observation":"The function now calls toUpperCase()."}
                """));
        assertNull(FindingVerificationReport.parse("""
                {"confirmed":true,"observation":" "}
                """));
        assertNull(FindingVerificationReport.parse("""
                {"confirmed":true,"observation":"The file supports the finding.","file":"unrelated.js"}
                """));
        assertNull(FindingVerificationReport.parse("""
                {"confirmed":"false","observation":"The function now calls toUpperCase()."}
                """));
    }
}
