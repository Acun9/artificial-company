package tr.artificialcompany;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

// Retain only reported counts. Missing diagnostics must not imply a free call.
record ModelTokens(Long input, Long cached, Long output) {
    private static final JsonMapper JSON = JsonMapper.builder().build();
    private static final ModelTokens UNKNOWN = new ModelTokens(null, null, null);

    static ModelTokens from(LocalCodexJobRunner.Result result) {
        if (result.logsTruncated() || result.logs() == null) return UNKNOWN;
        for (String line : result.logs().lines().toList()) {
            if (!line.contains("turn.completed")) continue;
            try {
                var event = JSON.readTree(line);
                if (!"turn.completed".equals(event.path("type").asString())) continue;
                var usage = event.path("usage");
                return new ModelTokens(count(usage.path("input_tokens")), count(usage.path("cached_input_tokens")),
                        count(usage.path("output_tokens")));
            } catch (RuntimeException ignored) {
                // The runner also captures non-JSON diagnostic lines.
            }
        }
        return UNKNOWN;
    }

    private static Long count(JsonNode node) {
        return node.isIntegralNumber() && node.canConvertToLong() && node.asLong() >= 0 ? node.asLong() : null;
    }
}
