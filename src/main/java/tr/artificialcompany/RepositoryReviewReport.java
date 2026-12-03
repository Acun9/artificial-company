package tr.artificialcompany;

import java.util.List;
import tools.jackson.databind.DeserializationFeature;
import tools.jackson.databind.json.JsonMapper;

record RepositoryReviewReport(String kind, List<Finding> findings) {
    private static final JsonMapper JSON = JsonMapper.builder()
            .enable(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES, DeserializationFeature.FAIL_ON_TRAILING_TOKENS)
            .build();

    record Finding(String file, String summary) {}

    static RepositoryReviewReport parse(String value) {
        if (value == null || !value.stripLeading().startsWith("{") || value.length() > 8_000) return null;
        try {
            var report = JSON.readValue(value, RepositoryReviewReport.class);
            if (report == null || !"repository_review".equals(report.kind()) || report.findings() == null
                    || report.findings().size() > 50 || report.findings().stream().anyMatch(finding -> !valid(finding))) {
                return null;
            }
            return report;
        } catch (RuntimeException malformed) {
            return null;
        }
    }

    private static boolean valid(Finding finding) {
        if (finding == null || finding.file() == null || finding.file().isBlank()
                || finding.file().length() > 512 || finding.file().contains("\\") || finding.file().contains(":")
                || finding.file().chars().anyMatch(Character::isISOControl)
                || finding.summary() == null || finding.summary().isBlank()
                || finding.summary().length() > 2_000 || finding.summary().indexOf(0) >= 0) return false;
        for (String part : finding.file().split("/", -1)) {
            if (part.isBlank() || ".".equals(part) || "..".equals(part)) return false;
        }
        return true;
    }
}
