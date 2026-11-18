package tr.artificialcompany;

import org.springframework.http.HttpStatus;

class ApiFailure extends RuntimeException {
    final HttpStatus status;
    final Object[] arguments;

    ApiFailure(HttpStatus status, String messageKey, Object... arguments) {
        super(messageKey);
        this.status = status;
        this.arguments = arguments;
    }

    static ApiFailure invalid(String messageKey, Object... arguments) {
        return new ApiFailure(HttpStatus.BAD_REQUEST, messageKey, arguments);
    }

    static ApiFailure loginRequired() {
        return new ApiFailure(HttpStatus.UNAUTHORIZED, "account.loginRequired");
    }

    static ApiFailure taskMissing() {
        return new ApiFailure(HttpStatus.NOT_FOUND, "task.missing");
    }
}
