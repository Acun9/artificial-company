package tr.artificialcompany;

import static org.junit.jupiter.api.Assertions.assertEquals;

import java.nio.file.Path;
import org.junit.jupiter.api.Test;

class CodexCliStatusTest {
    @Test
    void reportsOnlyAvailabilityAndNeverReturnsProcessOutput() {
        String java = Path.of(System.getProperty("java.home"), "bin", "java").toString();
        assertEquals("ready", CodexCliStatus.probe(new ProcessBuilder(java, "-version")));
        assertEquals("not-ready", CodexCliStatus.probe(new ProcessBuilder(java, "--unknown-test-option")));
        assertEquals("unavailable", CodexCliStatus.probe(new ProcessBuilder("artificial-company-missing-test-executable")));
    }
}
