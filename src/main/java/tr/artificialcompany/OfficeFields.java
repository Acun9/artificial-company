package tr.artificialcompany;

import java.util.Locale;
import java.util.regex.Pattern;
import org.springframework.context.support.DefaultMessageSourceResolvable;

final class OfficeFields {
    private static final String DOMAIN_LABEL = "[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?";
    private static final Pattern EMAIL = Pattern.compile(
            "[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*@"
                    + DOMAIN_LABEL + "(?:\\." + DOMAIN_LABEL + ")*");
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
        return text(normalized, "username", required ? 100 : 254, required);
    }

    static String accountEmail(String value) {
        String email = text(value == null ? null : value.toLowerCase(Locale.ROOT), "email", 254, true);
        if (email.indexOf('@') > 64 || !EMAIL.matcher(email).matches()) {
            throw ApiFailure.invalid("validation.email");
        }
        return email;
    }

    static String newPassword(String value) {
        if (value == null || value.isBlank() || value.length() < 8 || value.length() > 128) {
            throw ApiFailure.invalid("validation.password");
        }
        return value;
    }
}
