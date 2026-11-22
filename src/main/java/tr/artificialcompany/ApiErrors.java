package tr.artificialcompany;

import jakarta.servlet.RequestDispatcher;
import java.util.Locale;
import java.util.Map;
import org.springframework.boot.web.error.ErrorAttributeOptions;
import org.springframework.boot.webmvc.error.DefaultErrorAttributes;
import org.springframework.context.MessageSource;
import org.springframework.context.i18n.LocaleContextHolder;
import org.springframework.context.support.DefaultMessageSourceResolvable;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.context.request.RequestAttributes;
import org.springframework.web.context.request.WebRequest;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;

@RestControllerAdvice
class ApiErrors extends DefaultErrorAttributes {
    private final MessageSource messages;

    ApiErrors(MessageSource messages) {
        this.messages = messages;
    }

    @Override
    public Map<String, Object> getErrorAttributes(WebRequest request, ErrorAttributeOptions options) {
        var attributes = super.getErrorAttributes(request, options);
        var path = request.getAttribute(RequestDispatcher.ERROR_REQUEST_URI, RequestAttributes.SCOPE_REQUEST);
        if (path instanceof String uri && uri.startsWith(request.getContextPath() + "/api/")) {
            var message = new DefaultMessageSourceResolvable(new String[]{"http." + attributes.get("status"), "http.other"});
            attributes.put("error", messages.getMessage(message, LocaleContextHolder.getLocale()));
        }
        return attributes;
    }

    @ExceptionHandler(ApiFailure.class)
    ResponseEntity<Map<String, String>> failure(ApiFailure failure, Locale locale) {
        return error(failure.status, locale, failure.getMessage(), failure.arguments);
    }

    @ExceptionHandler({HttpMessageNotReadableException.class, MethodArgumentTypeMismatchException.class})
    ResponseEntity<Map<String, String>> invalidInput(Locale locale) {
        return error(HttpStatus.BAD_REQUEST, locale, "request.invalidInput");
    }

    @ExceptionHandler(DuplicateKeyException.class)
    ResponseEntity<Map<String, String>> duplicateUsername(Locale locale) {
        return error(HttpStatus.CONFLICT, locale, "account.usernameTaken");
    }

    private ResponseEntity<Map<String, String>> error(HttpStatus status, Locale locale, String key, Object... arguments) {
        String message = messages.getMessage(key, arguments, locale);
        return ResponseEntity.status(status).header("Content-Language", locale.toLanguageTag())
                .body(Map.of("error", message, "code", key));
    }
}
