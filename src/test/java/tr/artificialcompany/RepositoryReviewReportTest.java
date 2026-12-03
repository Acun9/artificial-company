package tr.artificialcompany;

import static org.junit.jupiter.api.Assertions.*;

import java.util.List;
import org.junit.jupiter.api.Test;

class RepositoryReviewReportTest {
    @Test
    void retainsBothFilesAndTheirOwnFindings() {
        var report = RepositoryReviewReport.parse("""
                {"kind":"repository_review","findings":[
                  {"file":"src/totals.js","summary":"The first item is skipped."},
                  {"file":"src/grouping.js","summary":"The last group is omitted."}
                ]}
                """);
        assertNotNull(report);
        assertEquals(List.of(
                new RepositoryReviewReport.Finding("src/totals.js", "The first item is skipped."),
                new RepositoryReviewReport.Finding("src/grouping.js", "The last group is omitted.")), report.findings());
        assertEquals(List.of(), RepositoryReviewReport.parse(
                "{\"kind\":\"repository_review\",\"findings\":[]}").findings());
    }

    @Test
    void rejectsMalformedFindingsAndLeavesOrdinaryDeliverablesAlone() {
        assertNull(RepositoryReviewReport.parse("Plain text"));
        assertNull(RepositoryReviewReport.parse("{\"kind\":\"other\",\"findings\":[]}"));
        assertNull(RepositoryReviewReport.parse("{\"kind\":\"repository_review\",\"findings\":[null]}"));
        assertNull(RepositoryReviewReport.parse("{\"kind\":\"repository_review\",\"findings\":[]} {}"));
        for (String file : List.of("../other.js", "/absolute.js", "a//b.js", "src/./file.js", "C:/outside.js")) {
            assertNull(RepositoryReviewReport.parse("""
                    {"kind":"repository_review","findings":[{"file":"%s","summary":"A finding"}]}
                    """.formatted(file)), file);
        }
    }
}
