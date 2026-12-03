package tr.artificialcompany;

import tools.jackson.databind.DeserializationFeature;
import tools.jackson.databind.json.JsonMapper;

record FindingVerificationReport(boolean confirmed, String observation) {
    private static final JsonMapper JSON = JsonMapper.builder()
            .enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS)
            .build();

    static FindingVerificationReport parse(String value) {
        if (value == null || value.length() > 8_000) return null;
        try {
            var report = JSON.readTree(value);
            if (report == null || !report.isObject() || report.size() != 2) return null;
            var confirmed = report.path("confirmed");
            var observation = report.path("observation");
            if (!confirmed.isBoolean() || !observation.isString()) return null;
            String evidence = observation.asString();
            if (evidence.isBlank() || evidence.length() > 2_000 || evidence.indexOf(0) >= 0) return null;
            return new FindingVerificationReport(confirmed.asBoolean(), evidence);
        } catch (RuntimeException malformed) {
            return null;
        }
    }
}
