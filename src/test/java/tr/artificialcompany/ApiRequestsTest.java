package tr.artificialcompany;

import static org.junit.jupiter.api.Assertions.*;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

class ApiRequestsTest {
    private final ApiRequests guard = new ApiRequests();

    @Test
    void acceptsJsonWritesFromTheOfficeOrigin() {
        var request = post("application/json; charset=UTF-8");
        request.addHeader("Origin", "http://localhost:8080");
        assertTrue(guard.preHandle(request, new MockHttpServletResponse(), new Object()));
    }

    @Test
    void anotherPortIsADifferentOrigin() {
        var request = post("application/json");
        request.addHeader("Origin", "http://localhost:8081");
        assertThrows(ApiFailure.class, () -> guard.preHandle(request, new MockHttpServletResponse(), new Object()));
    }

    @Test
    void formPostsCannotChangeAccountOrTaskState() {
        var request = post("application/x-www-form-urlencoded");
        assertThrows(ApiFailure.class, () -> guard.preHandle(request, new MockHttpServletResponse(), new Object()));
    }

    private MockHttpServletRequest post(String type) {
        var request = new MockHttpServletRequest("POST", "/api/logout");
        request.setServerPort(8080);
        request.setContentType(type);
        return request;
    }
}
