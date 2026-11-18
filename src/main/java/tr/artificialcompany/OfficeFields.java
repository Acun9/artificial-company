package tr.artificialcompany;

import java.util.Locale;
import org.springframework.context.support.DefaultMessageSourceResolvable;

final class OfficeFields {
    private OfficeFields() {}

    static String text(String value, String field, int limit, boolean required) {
        String clean = value == null ? "" : value.strip();
        if (required && clean.codePoints().allMatch(c -> Character.isWhitespace(c) || Character.isSpaceChar(c))) {
            throw ApiFailure.invalid("validation.required", new DefaultMessageSourceResolvable("field." + field));
        }
        if (clean.length() > limit || clean.indexOf(0) >= 0) {
            throw ApiFailure.invalid("validation.text", new DefaultMessageSourceResolvable("field." + field), limit);
        }
        return clean;
    }

    static String username(String value, boolean required) {
        String normalized = value == null ? null : value.toLowerCase(Locale.ROOT);
        return text(normalized, "username", 100, required);
    }

    static String newPassword(String value) {
        if (value == null || value.isBlank() || value.length() < 8 || value.length() > 128) {
            throw ApiFailure.invalid("validation.password");
        }
        return value;
    }
}
